import { spawn } from 'node:child_process';
import { config } from '../config.js';

const TARGET_SR = 16000;

/**
 * 解析标准 PCM WAV（8/16/24/32-bit）并重采样到目标单声道 Float32Array。
 */
export function parseWavToFloat32(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 1;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (id === 'fmt ' && bodyStart + 16 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(bodyStart);
      channels = buffer.readUInt16LE(bodyStart + 2);
      sampleRate = buffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
    } else if (id === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(size, buffer.length - bodyStart);
      break;
    }
    offset = bodyStart + size + (size % 2);
  }

  if (dataOffset < 0 || !sampleRate || !channels) return null;
  if (audioFormat !== 1 && audioFormat !== 3) return null;

  const bytesPerSample = bitsPerSample / 8;
  const frameStride = bytesPerSample * channels;
  if (!frameStride) return null;
  const frameCount = Math.floor(dataSize / frameStride);
  const mono = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      const pos = dataOffset + i * frameStride + ch * bytesPerSample;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sum += buffer.readFloatLE(pos);
      } else if (bitsPerSample === 16) {
        sum += buffer.readInt16LE(pos) / 32768;
      } else if (bitsPerSample === 24) {
        const b0 = buffer[pos];
        const b1 = buffer[pos + 1];
        const b2 = buffer[pos + 2];
        let val = b0 | (b1 << 8) | (b2 << 16);
        if (val & 0x800000) val |= ~0xffffff;
        sum += val / 8388608;
      } else if (bitsPerSample === 8) {
        sum += (buffer[pos] - 128) / 128;
      }
    }
    mono[i] = sum / channels;
  }

  return { samples: mono, sampleRate };
}

export function resampleMono(samples, fromSr, toSr = TARGET_SR) {
  if (!samples?.length || fromSr === toSr) return samples;
  const ratio = fromSr / toSr;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return out;
}

/**
 * 通过 ffmpeg 将任意格式（mp3 / m4a / aac / ogg / wav 等）解码为 16kHz 单声道 Float32 PCM。
 */
export function decodeAudioWithFfmpeg(buffer, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const ffmpegBin = config.ai?.video?.hls?.ffmpegPath || 'ffmpeg';
    const child = spawn(
      ffmpegBin,
      ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', String(TARGET_SR), '-f', 'f32le', 'pipe:1'],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    );

    const chunks = [];
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error('ffmpeg 音频解码超时'));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`ffmpeg 解码失败 (${code}): ${stderr.slice(0, 160)}`));
        return;
      }
      const raw = Buffer.concat(chunks);
      const count = Math.floor(raw.length / 4);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i += 1) {
        samples[i] = raw.readFloatLE(i * 4);
      }
      resolve({ samples, sampleRate: TARGET_SR });
    });

    child.stdin.on('error', () => {});
    child.stdin.end(buffer);
  });
}

export async function decodeAudioToMonoPcm(buffer) {
  const wav = parseWavToFloat32(buffer);
  if (wav) {
    return {
      samples: resampleMono(wav.samples, wav.sampleRate, TARGET_SR),
      sampleRate: TARGET_SR
    };
  }
  return decodeAudioWithFfmpeg(buffer);
}

function estimateFramePitch(frame, sr) {
  const n = frame.length;
  const minLag = Math.floor(sr / 1350); // 1350 Hz
  const maxLag = Math.min(n - 2, Math.floor(sr / 115)); // 115 Hz
  if (maxLag <= minLag) return null;

  let energy = 0;
  for (let i = 0; i < n; i += 1) energy += frame[i] * frame[i];
  if (energy < 1e-6) return null;

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let num = 0;
    let d1 = 0;
    let d2 = 0;
    for (let i = 0; i < n - lag; i += 1) {
      const a = frame[i];
      const b = frame[i + lag];
      num += a * b;
      d1 += a * a;
      d2 += b * b;
    }
    const denom = Math.sqrt(d1 * d2);
    if (denom > 1e-8) {
      const corr = num / denom;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
  }

  if (bestLag < 0 || bestCorr < 0.45) return null;
  return { hz: sr / bestLag, clarity: bestCorr };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 提取猫叫录音的真实生物声学特征：
 * - 发声段数与每段起止时间
 * - 基频（F0）均值/范围/高低音区
 * - 音调轮廓（上扬 / 下滑 / 弧形 / 平稳）
 * - 音量强度（轻柔 / 适中 / 响亮）
 * - 呼噜震动（20–32 Hz 包络调制）与哈气/嘶声特征
 */
export function analyzeCatPcm(samples, sampleRate = TARGET_SR) {
  const totalDurationSec = Number((samples.length / sampleRate).toFixed(2));
  const frameSize = Math.floor(sampleRate * 0.03); // 30ms
  const hopSize = Math.floor(sampleRate * 0.015);  // 15ms
  const frameCount = Math.max(0, Math.floor((samples.length - frameSize) / hopSize) + 1);

  if (frameCount < 3) {
    return {
      hasVocalization: false,
      totalDurationSec,
      activeDurationSec: 0,
      segmentCount: 0,
      segments: [],
      meanPitchHz: 0,
      minPitchHz: 0,
      maxPitchHz: 0,
      pitchRegister: 'unknown',
      pitchContour: 'unknown',
      intensity: 'silent',
      peakDb: -96,
      rmsDb: -96,
      purrScore: 0,
      hissScore: 0,
      summaryLines: ['录音时长过短，未能捕捉到完整猫叫声']
    };
  }

  const frameRms = new Float32Array(frameCount);
  const frameZcr = new Float32Array(frameCount);
  let peakAbs = 0;

  for (let f = 0; f < frameCount; f += 1) {
    const start = f * hopSize;
    let sumSq = 0;
    let zc = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const v = samples[start + i];
      const abs = Math.abs(v);
      if (abs > peakAbs) peakAbs = abs;
      sumSq += v * v;
      if (i > 0 && ((v >= 0 && samples[start + i - 1] < 0) || (v < 0 && samples[start + i - 1] >= 0))) {
        zc += 1;
      }
    }
    frameRms[f] = Math.sqrt(sumSq / frameSize);
    frameZcr[f] = zc / frameSize;
  }

  const sortedRms = Array.from(frameRms).sort((a, b) => a - b);
  const noiseFloor = sortedRms[Math.floor(sortedRms.length * 0.15)] || 0.002;
  const peakRms = sortedRms[sortedRms.length - 1] || 0;
  // 当短录音几乎全程都在发声时，底噪分位数可能落在叫声内，因此需对底噪放大项做峰值上限约束
  const activeThreshold = Math.max(0.012, Math.min(noiseFloor * 2.4, peakRms * 0.32), peakRms * 0.16);

  // 分割活跃发声段（合并 < 140ms 的短间隙，忽略 < 80ms 的瞬态点击）
  const rawActive = [];
  let inSeg = false;
  let segStart = 0;
  for (let f = 0; f < frameCount; f += 1) {
    const active = frameRms[f] >= activeThreshold;
    if (active && !inSeg) {
      inSeg = true;
      segStart = f;
    } else if (!active && inSeg) {
      inSeg = false;
      rawActive.push([segStart, f]);
    }
  }
  if (inSeg) rawActive.push([segStart, frameCount]);

  const mergeGapFrames = Math.round(0.14 / (hopSize / sampleRate));
  const minSegFrames = Math.round(0.08 / (hopSize / sampleRate));
  const merged = [];
  for (const seg of rawActive) {
    if (merged.length && seg[0] - merged[merged.length - 1][1] <= mergeGapFrames) {
      merged[merged.length - 1][1] = seg[1];
    } else {
      merged.push([...seg]);
    }
  }
  const validSegs = merged.filter(([s, e]) => e - s >= minSegFrames);

  const segments = validSegs.map(([s, e]) => {
    const startSec = Number(((s * hopSize) / sampleRate).toFixed(2));
    const endSec = Number(((e * hopSize + frameSize) / sampleRate).toFixed(2));
    let segSq = 0;
    for (let f = s; f < e; f += 1) segSq += frameRms[f] * frameRms[f];
    const segRms = Math.sqrt(segSq / Math.max(1, e - s));
    return {
      startSec,
      endSec: Math.min(totalDurationSec, endSec),
      durationSec: Number(Math.max(0.05, Math.min(totalDurationSec, endSec) - startSec).toFixed(2)),
      rmsDb: Number((20 * Math.log10(Math.max(1e-5, segRms))).toFixed(1))
    };
  });

  // 在活跃发声段内逐帧提取基频、哈气特征、呼噜包络特征
  const pitches = [];
  const pitchTimeline = [];
  let unvoicedHighZcr = 0;
  let activeFrames = 0;

  for (const [s, e] of validSegs) {
    for (let f = s; f < e; f += 1) {
      activeFrames += 1;
      const slice = samples.subarray(f * hopSize, f * hopSize + frameSize);
      const p = estimateFramePitch(slice, sampleRate);
      if (p) {
        pitches.push(p.hz);
        pitchTimeline.push(p.hz);
      } else if (frameZcr[f] > 0.26) {
        unvoicedHighZcr += 1;
      }
    }
  }

  // 检测 20–32 Hz 呼噜调制能量（对 RMS 包络做相关性扫描）
  let purrScore = 0;
  if (activeFrames >= 12) {
    const envRate = sampleRate / hopSize; // ~66.7 Hz
    const rmsVals = [];
    for (const [s, e] of validSegs) {
      for (let f = s; f < e; f += 1) rmsVals.push(frameRms[f]);
    }
    const meanEnv = rmsVals.reduce((a, b) => a + b, 0) / rmsVals.length;
    const centered = rmsVals.map((v) => v - meanEnv);
    let bestMod = 0;
    for (let freq = 20; freq <= 30; freq += 2) {
      let re = 0;
      let im = 0;
      let norm = 0;
      for (let i = 0; i < centered.length; i += 1) {
        const ang = (2 * Math.PI * freq * i) / envRate;
        re += centered[i] * Math.cos(ang);
        im += centered[i] * Math.sin(ang);
        norm += centered[i] * centered[i];
      }
      if (norm > 1e-8) {
        const score = Math.sqrt(re * re + im * im) / (Math.sqrt(norm * centered.length) + 1e-8);
        if (score > bestMod) bestMod = score;
      }
    }
    const medPitch = median(pitches);
    purrScore = Number(Math.min(1, bestMod * (medPitch > 0 && medPitch < 380 ? 1.8 : 0.7)).toFixed(2));
  }

  const hissScore = activeFrames > 0 ? Number(Math.min(1, unvoicedHighZcr / activeFrames).toFixed(2)) : 0;

  const activeDurationSec = Number(segments.reduce((acc, s) => acc + s.durationSec, 0).toFixed(2));
  const peakDb = Number((20 * Math.log10(Math.max(1e-5, peakAbs))).toFixed(1));
  const rmsDb = Number((20 * Math.log10(Math.max(1e-5, peakRms * 0.7))).toFixed(1));

  const meanPitchHz = pitches.length ? Math.round(median(pitches)) : 0;
  const sortedPitches = [...pitches].sort((a, b) => a - b);
  const minPitchHz = sortedPitches.length ? Math.round(sortedPitches[Math.floor(sortedPitches.length * 0.1)]) : 0;
  const maxPitchHz = sortedPitches.length ? Math.round(sortedPitches[Math.floor(sortedPitches.length * 0.9)]) : 0;

  let pitchRegister = 'unknown';
  if (meanPitchHz >= 650) pitchRegister = 'high';
  else if (meanPitchHz >= 380) pitchRegister = 'mid';
  else if (meanPitchHz > 0) pitchRegister = 'low';

  let pitchContour = 'unknown';
  if (pitchTimeline.length >= 6) {
    const t1 = Math.floor(pitchTimeline.length / 3);
    const t2 = Math.floor((pitchTimeline.length * 2) / 3);
    const pStart = median(pitchTimeline.slice(0, t1));
    const pMid = median(pitchTimeline.slice(t1, t2));
    const pEnd = median(pitchTimeline.slice(t2));
    const delta = (pEnd - pStart) / Math.max(1, pStart);
    const arch = (pMid - (pStart + pEnd) / 2) / Math.max(1, pStart);
    if (delta > 0.12) pitchContour = 'rising';
    else if (delta < -0.12) pitchContour = 'falling';
    else if (arch > 0.1) pitchContour = 'arched';
    else pitchContour = 'flat';
  }

  let intensity = 'silent';
  if (peakDb >= -10) intensity = 'loud';
  else if (peakDb >= -24) intensity = 'moderate';
  else if (peakDb >= -38) intensity = 'soft';

  const hasVocalization = validSegs.length > 0 && peakDb > -38 && (pitches.length >= 3 || hissScore > 0.35);

  const registerLabel = {
    high: '偏高清亮（常见于撒娇、幼态呼唤或急切讨食）',
    mid: '中频自然（常见于日常打招呼、互动求关注）',
    low: '低沉浑厚（常见于抱怨、不满或保持警觉）',
    unknown: '音高不够清晰'
  }[pitchRegister];

  const contourLabel = {
    rising: '尾音上扬（带有疑问、期待或主动呼唤）',
    falling: '尾音下滑（偏向委屈、催促或轻度抱怨）',
    arched: '先扬后落呈弧形（经典友好“喵呜”打招呼）',
    flat: '音高平稳持续（专注表达诉求或稳定状态）',
    unknown: '轮廓较短促'
  }[pitchContour];

  const intensityLabel = {
    loud: '响亮有力',
    moderate: '适中清晰',
    soft: '轻柔细小',
    silent: '非常微弱'
  }[intensity];

  const summaryLines = [];
  if (!hasVocalization) {
    summaryLines.push(`录音总长 ${totalDurationSec} 秒，但有效猫叫声非常微弱或以环境底噪为主（峰值 ${peakDb} dB）。`);
  } else {
    summaryLines.push(
      `录音总长 ${totalDurationSec} 秒，检测到 ${segments.length} 段清晰发声（累计 ${activeDurationSec} 秒），音量${intensityLabel}。`
    );
    if (meanPitchHz > 0) {
      summaryLines.push(`主基频约 ${meanPitchHz} Hz（范围 ${minPitchHz}–${maxPitchHz} Hz），音区${registerLabel}。`);
      summaryLines.push(`语调走势：${contourLabel}。`);
    }
    if (purrScore >= 0.45) {
      summaryLines.push(`检测到较明显的低频呼噜/颤音震动特征（呼噜指数 ${Math.round(purrScore * 100)}%），通常表示放松、安心或亲近。`);
    }
    if (hissScore >= 0.4) {
      summaryLines.push(`检测到高频气声/嘶声成分（占比 ${Math.round(hissScore * 100)}%），可能存在紧张、警告或防备情绪。`);
    }
  }

  return {
    hasVocalization,
    totalDurationSec,
    activeDurationSec,
    segmentCount: segments.length,
    segments,
    meanPitchHz,
    minPitchHz,
    maxPitchHz,
    pitchRegister,
    pitchContour,
    intensity,
    peakDb,
    rmsDb,
    purrScore,
    hissScore,
    summaryLines
  };
}

export async function analyzeCatAudioBuffer(buffer) {
  const { samples, sampleRate } = await decodeAudioToMonoPcm(buffer);
  return analyzeCatPcm(samples, sampleRate);
}
