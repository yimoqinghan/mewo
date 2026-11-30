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

/**
 * 将 3D 猫咪角色图抠成真透明背景 PNG：
 * 1. 若服务器已配置 rembg（u2net），优先走深度学习精细抠图；
 * 2. 否则使用 sharp 在内存中直接解码 RGBA 并执行四边 Flood-Fill 漫水去背 + 边缘柔和羽化 + 自动居中裁切，
 *    零外部系统命令依赖，确保最差也必定输出真透明背景 PNG（保留猫身内部白毛与白色服饰）。
 */
export async function removeWhiteBackground(inputBuffer, { tolerance = 38 } = {}) {
  try {
    const rembgPng = await runRembgCutout(inputBuffer);
    if (rembgPng && rembgPng.length > 0) return rembgPng;
  } catch {
    // 自动使用 sharp 内存 Flood-Fill 抠图引擎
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

  // 采样四角均值作为背景基准色；若四角已透明则直接输出 PNG
  const corners = [
    0,
    (width - 1) * 4,
    ((height - 1) * width) * 4,
    ((height - 1) * width + (width - 1)) * 4
  ];
  let transparentCorners = 0;
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const o of corners) {
    if (rgba[o + 3] < 200) transparentCorners += 1;
    bgR += rgba[o];
    bgG += rgba[o + 1];
    bgB += rgba[o + 2];
  }
  if (transparentCorners >= 2) {
    return sharp(rgba, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 7 }).toBuffer();
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  const total = width * height;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const closeToBg = (idx) => {
    const o = idx * 4;
    if (rgba[o + 3] < 20) return true;
    const dr = Math.abs(rgba[o] - bgR);
    const dg = Math.abs(rgba[o + 1] - bgG);
    const db = Math.abs(rgba[o + 2] - bgB);
    return Math.max(dr, dg, db) <= tolerance;
  };

  const enqueue = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (closeToBg(idx)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }

  // 背景像素置全透明，紧邻背景的边缘做 1~2px 柔和抗锯齿羽化，消除白边锯齿
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let idx = 0; idx < total; idx += 1) {
    const o = idx * 4;
    if (isBg[idx]) {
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
      const dist = Math.max(
        Math.abs(rgba[o] - bgR),
        Math.abs(rgba[o + 1] - bgG),
        Math.abs(rgba[o + 2] - bgB)
      );
      if (dist < tolerance + 34) {
        const alpha = Math.max(0, Math.min(255, Math.round(((dist - tolerance * 0.45) / 42) * 255)));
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
          background: { r: 0, g: 0, b: 0, alpha: 0 }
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
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png({ compressionLevel: 7 })
    .toBuffer();
}
