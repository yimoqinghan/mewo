import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { config } from '../config.js';
import { stickerRuntime } from './sticker/index.js';

const cutoutScript = fileURLToPath(new URL('./sticker/cutout.py', import.meta.url));

// 与首页内置黑猫 cat-home-cool-stand.webp 保持完全一致的标准舞台比例
const HOME_AVATAR_CANVAS_SIZE = 800;
const HOME_AVATAR_SUBJECT_MAX_WIDTH = 720;
const HOME_AVATAR_SUBJECT_MAX_HEIGHT = 740; // 92.5% 身高占比
const HOME_AVATAR_BOTTOM_MARGIN = 30;       // 3.75% 脚底留白，所有猫脚底齐平

function runRembgCutout(inputBuffer) {
  const runtime = stickerRuntime();
  if (!runtime.ready) return Promise.reject(new Error('rembg 未就绪'));
  return new Promise((resolve, reject) => {
    const child = spawn(runtime.python, [cutoutScript], {
      env: {
        ...process.env,
        U2NET_HOME: runtime.modelDir,
        STICKER_MODEL: config.sticker.model,
        OMP_NUM_THREADS: '2',
        NUMBA_NUM_THREADS: '2'
      },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const out = [];
    const err = [];
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      child.kill('SIGKILL');
    }, Math.max(config.sticker.timeoutMs || 30000, 35000));
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (expired) return reject(new Error('rembg 抠图超时'));
      if (code === 0 && out.length) return resolve(Buffer.concat(out));
      reject(new Error(Buffer.concat(err).toString() || `rembg exit ${code}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(inputBuffer);
  });
}

function median(values) {
  if (!values.length) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 采样图像四边共 ~64 个边界像素，取中位数作为背景基准色，
 * 避免单个角落偶发噪点或猫尾触边影响背景色估计。
 */
function sampleBorderBackground(rgba, width, height) {
  const rs = [];
  const gs = [];
  const bs = [];
  let transparentCount = 0;
  let totalSamples = 0;

  const sampleAt = (x, y) => {
    const o = (y * width + x) * 4;
    totalSamples += 1;
    if (rgba[o + 3] < 200) {
      transparentCount += 1;
      return;
    }
    rs.push(rgba[o]);
    gs.push(rgba[o + 1]);
    bs.push(rgba[o + 2]);
  };

  const stepX = Math.max(1, Math.floor(width / 16));
  const stepY = Math.max(1, Math.floor(height / 16));
  for (let x = 0; x < width; x += stepX) {
    sampleAt(x, 0);
    sampleAt(x, height - 1);
  }
  for (let y = stepY; y < height - stepY; y += stepY) {
    sampleAt(0, y);
    sampleAt(width - 1, y);
  }

  const bgR = median(rs);
  const bgG = median(gs);
  const bgB = median(bs);
  const devs = rs.map((r, i) => Math.max(Math.abs(r - bgR), Math.abs(gs[i] - bgG), Math.abs(bs[i] - bgB)));
  const bgSpread = median(devs);
  const bgSat = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);
  const bgMin = Math.min(bgR, bgG, bgB);

  return {
    alreadyTransparent: totalSamples > 0 && transparentCount >= totalSamples * 0.4,
    bgR,
    bgG,
    bgB,
    bgSpread,
    bgSat,
    isNearWhiteBg: bgMin >= 230 && bgSat <= 14
  };
}

/**
 * 形态学轻度闭运算（dilate -> erode），用于修补前景边缘因反光/高光白毛造成的狭缝渗漏。
 */
function closeForegroundMask(isBg, width, height, radius = 2) {
  const total = width * height;
  const fg = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) fg[i] = isBg[i] ? 0 : 1;

  // 1. 膨胀前景（只填补细小凹槽与狭缝）
  const dilated = new Uint8Array(fg);
  for (let y = radius; y < height - radius; y += 1) {
    const rowOffset = y * width;
    for (let x = radius; x < width - radius; x += 1) {
      const idx = rowOffset + x;
      if (fg[idx]) continue;
      let fgNeighbors = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const nr = (y + dy) * width;
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (fg[nr + x + dx]) fgNeighbors += 1;
        }
      }
      // 周围超过一半是前景时才回填，避免无脑扩张外轮廓
      const area = (radius * 2 + 1) * (radius * 2 + 1);
      if (fgNeighbors >= Math.ceil(area * 0.55)) {
        dilated[idx] = 1;
      }
    }
  }

  // 2. 从四边重新连通外部背景，确保所有被前景完全包围的内部空洞全部封堵（零像素丢失）
  const exteriorBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const markExt = (x, y) => {
    const idx = y * width + x;
    if (exteriorBg[idx] || dilated[idx]) return;
    exteriorBg[idx] = 1;
    queue[tail++] = idx;
  };
  for (let x = 0; x < width; x += 1) {
    markExt(x, 0);
    markExt(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    markExt(0, y);
    markExt(width - 1, y);
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) markExt(x - 1, y);
    if (x + 1 < width) markExt(x + 1, y);
    if (y > 0) markExt(x, y - 1);
    if (y + 1 < height) markExt(x, y + 1);
  }

  return exteriorBg;
}

/**
 * 将 3D 猫咪角色图抠成真透明背景 PNG：
 * 1. 若服务器已配置 rembg（u2net），优先走深度学习精细抠图（含内部空洞回填）；
 * 2. 否则使用 sharp 内存防渗漏去背引擎：
 *    - 四边中位数背景采样 + 自适应严苛白底容差（避免把白猫/布偶猫浅毛当背景）
 *    - 饱和度/暖色护栏（拦截奶油色、米白色猫毛）
 *    - 像素级局部梯度防渗漏防火墙（遇毛发边缘阴影/纹理步长立即止步）
 *    - 形态学闭运算 + 封闭内部空洞 100% 回填（杜绝猫身像素丢失）
 *    - 边缘柔和 1px 抗锯齿羽化 + 标准舞台居中对齐
 */
export async function removeWhiteBackground(inputBuffer, { tolerance } = {}) {
  try {
    const rembgPng = await runRembgCutout(inputBuffer);
    if (rembgPng && rembgPng.length > 0) return rembgPng;
  } catch {
    // 自动使用 sharp 内存防渗漏抠图引擎
  }

  const { data, info } = await sharp(inputBuffer)
    .rotate()
    .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  if (!width || !height) throw new Error('无法读取图片尺寸');

  const rgba = Buffer.from(data);
  const bg = sampleBorderBackground(rgba, width, height);

  if (bg.alreadyTransparent) {
    return sharp(rgba, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 7 }).toBuffer();
  }

  // 纯白/近白影棚背景采用严苛容差，杜绝吞噬布偶猫/白猫浅色毛发；非白纯色背景适当放宽
  const maxDist = Number.isFinite(tolerance)
    ? tolerance
    : (bg.isNearWhiteBg
      ? Math.min(20, Math.max(12, Math.round(bg.bgSpread * 2.5 + 11)))
      : Math.min(28, Math.max(18, Math.round(bg.bgSpread * 2.5 + 16))));
  const maxStepDiff = bg.isNearWhiteBg ? 7 : 11;
  const maxPixelSat = bg.isNearWhiteBg ? Math.max(10, bg.bgSat + 7) : 255;

  const total = width * height;
  const visited = new Uint8Array(total);
  const rawBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const matchesBgColor = (idx) => {
    const o = idx * 4;
    if (rgba[o + 3] < 20) return true;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const dist = Math.max(Math.abs(r - bg.bgR), Math.abs(g - bg.bgG), Math.abs(b - bg.bgB));
    if (dist > maxDist) return false;
    if (bg.isNearWhiteBg) {
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (sat > maxPixelSat) return false;
    }
    return true;
  };

  const canStep = (fromIdx, toIdx) => {
    const o1 = fromIdx * 4;
    const o2 = toIdx * 4;
    const stepDiff = Math.max(
      Math.abs(rgba[o2] - rgba[o1]),
      Math.abs(rgba[o2 + 1] - rgba[o1 + 1]),
      Math.abs(rgba[o2 + 2] - rgba[o1 + 2])
    );
    return stepDiff <= maxStepDiff;
  };

  const seedBorder = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (matchesBgColor(idx)) {
      rawBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  const tryExpand = (fromIdx, x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (!matchesBgColor(idx)) return;
    if (!canStep(fromIdx, idx)) return;
    visited[idx] = 1;
    rawBg[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x += 1) {
    seedBorder(x, 0);
    seedBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    seedBorder(0, y);
    seedBorder(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tryExpand(idx, x - 1, y);
    if (x + 1 < width) tryExpand(idx, x + 1, y);
    if (y > 0) tryExpand(idx, x, y - 1);
    if (y + 1 < height) tryExpand(idx, x, y + 1);
  }

  // 形态学狭缝修补 + 封闭空洞回填，彻底杜绝猫身白毛内部出现透明空洞
  const isBg = closeForegroundMask(rawBg, width, height, 2);

  // 背景像素置全透明，紧邻背景的 1px 轮廓边缘做克制柔和抗锯齿羽化
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const featherRange = 18;

  for (let idx = 0; idx < total; idx += 1) {
    const o = idx * 4;
    if (isBg[idx]) {
      rgba[o] = 255;
      rgba[o + 1] = 255;
      rgba[o + 2] = 255;
      rgba[o + 3] = 0;
      continue;
    }
    const x = idx % width;
    const y = (idx - x) / width;
    const touchesBg =
      (x > 0 && isBg[idx - 1]) ||
      (x + 1 < width && isBg[idx + 1]) ||
      (y > 0 && isBg[idx - width]) ||
      (y + 1 < height && isBg[idx + width]);
    if (touchesBg) {
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      const dist = Math.max(Math.abs(r - bg.bgR), Math.abs(g - bg.bgG), Math.abs(b - bg.bgB));
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      // 仅对确实贴近背景色的纯边界像素做轻微羽化，保护暖白毛发保持不透明
      if (dist < maxDist + featherRange && (!bg.isNearWhiteBg || sat <= maxPixelSat + 6)) {
        const ratio = Math.max(0, Math.min(1, (dist - maxDist * 0.5) / (featherRange + maxDist * 0.5)));
        const alpha = Math.max(96, Math.min(255, Math.round(96 + ratio * 159)));
        rgba[o + 3] = Math.min(rgba[o + 3], alpha);
      }
    }
    if (rgba[o + 3] > 24) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // 自动裁切多余透明留白，并严格按首页内置黑猫标准（800×800，身高 92.5%，脚底距底 30px）对齐居中
  if (maxX > minX && maxY > minY) {
    const pad = 8;
    const left = Math.max(0, minX - pad);
    const top = Math.max(0, minY - pad);
    const cropW = Math.min(width - left, maxX - minX + 1 + pad * 2);
    const cropH = Math.min(height - top, maxY - minY + 1 + pad * 2);
    if (cropW >= 32 && cropH >= 32) {
      const scale = Math.min(
        HOME_AVATAR_SUBJECT_MAX_WIDTH / cropW,
        HOME_AVATAR_SUBJECT_MAX_HEIGHT / cropH
      );
      const targetW = Math.max(1, Math.round(cropW * scale));
      const targetH = Math.max(1, Math.round(cropH * scale));
      const subjectBuf = await sharp(rgba, { raw: { width, height, channels: 4 } })
        .extract({ left, top, width: cropW, height: cropH })
        .resize({ width: targetW, height: targetH, fit: 'fill' })
        .png()
        .toBuffer();

      const offsetX = Math.max(0, Math.round((HOME_AVATAR_CANVAS_SIZE - targetW) / 2));
      const offsetY = Math.max(0, HOME_AVATAR_CANVAS_SIZE - HOME_AVATAR_BOTTOM_MARGIN - targetH);

      return sharp({
        create: {
          width: HOME_AVATAR_CANVAS_SIZE,
          height: HOME_AVATAR_CANVAS_SIZE,
          channels: 4,
          background: { r: 255, g: 255, b: 255, alpha: 0 }
        }
      })
        .composite([{ input: subjectBuf, left: offsetX, top: offsetY }])
        .png({ compressionLevel: 7 })
        .toBuffer();
    }
  }

  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .resize({
      width: HOME_AVATAR_CANVAS_SIZE,
      height: HOME_AVATAR_CANVAS_SIZE,
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 0 }
    })
    .png({ compressionLevel: 7 })
    .toBuffer();
}
