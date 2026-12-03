import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { parseWavToFloat32, resampleMono } from './cat-audio-analysis.js';

const SAMPLE_RATE = 22050;
const MAX_TOKENS = 14;
const MAX_DURATION_SEC = 4.6;
const SAMPLE_BANK_DIR = path.resolve(
  fileURLToPath(new URL('../../public/assets/cat-translator/samples/', import.meta.url))
);

let cachedSampleBank = null;

function loadRealSampleBank() {
  if (cachedSampleBank) return cachedSampleBank;
  const bank = {};
  for (const style of VOICE_STYLES) {
    bank[style] = [];
    const dir = path.join(SAMPLE_BANK_DIR, style);
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.wav')).sort();
    for (const file of files) {
      try {
        const buf = fs.readFileSync(path.join(dir, file));
        const parsed = parseWavToFloat32(buf);
        if (!parsed || !parsed.samples.length) continue;
        const pcm = resampleMono(parsed.samples, parsed.sampleRate, SAMPLE_RATE);
        bank[style].push({ id: `${style}/${file}`, samples: pcm });
      } catch {
        // 忽略损坏的单个样本文件
      }
    }
  }
  cachedSampleBank = bank;
  return bank;
}

/**
 * 简单一阶低通/高通情绪音色塑形，让温柔撒娇更柔和不刺耳、警告更低沉、催饭更清亮。
 */
function applyToneFilter(samples, { lowpassHz = 0, gain = 1.0 }) {
  const out = new Float32Array(samples.length);
  if (lowpassHz > 0 && lowpassHz < SAMPLE_RATE * 0.45) {
    const dt = 1 / SAMPLE_RATE;
    const rc = 1 / (2 * Math.PI * lowpassHz);
    const alpha = dt / (rc + dt);
    let y = samples[0] || 0;
    for (let i = 0; i < samples.length; i += 1) {
      y += alpha * (samples[i] - y);
      out[i] = y * gain;
    }
    return out;
  }
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = samples[i] * gain;
  }
  return out;
}

/**
 * 带动态音高/语速微调的线性重采样（支持尾音上扬问句滑音与更长更自然的起止淡入淡出）。
 */
function warpSample(samples, { baseRate = 1.0, risingTail = false, gain = 1.0, fadeInSec = 0.032, fadeOutSec = 0.085 }) {
  const srcLen = samples.length;
  const approxOutLen = Math.max(1, Math.floor(srcLen / Math.max(0.68, Math.min(1.38, baseRate))));
  const out = new Float32Array(approxOutLen);
  let pos = 0;
  let written = 0;

  const fadeInSamples = Math.min(Math.floor(fadeInSec * SAMPLE_RATE), Math.floor(approxOutLen * 0.25));
  const fadeOutSamples = Math.min(Math.floor(fadeOutSec * SAMPLE_RATE), Math.floor(approxOutLen * 0.35));

  for (let i = 0; i < approxOutLen && pos < srcLen - 1; i += 1) {
    const u = i / approxOutLen;
    // 疑问句在后 35% 轻轻上挑音高
    const glide = risingTail && u > 0.65 ? 1 + 0.1 * ((u - 0.65) / 0.35) : 1;
    const i0 = Math.floor(pos);
    const i1 = Math.min(srcLen - 1, i0 + 1);
    const frac = pos - i0;
    let v = (samples[i0] * (1 - frac) + samples[i1] * frac) * gain;

    if (fadeInSamples > 0 && i < fadeInSamples) {
      v *= Math.sin((i / fadeInSamples) * (Math.PI / 2));
    } else if (fadeOutSamples > 0 && i > approxOutLen - fadeOutSamples) {
      const rem = Math.max(0, (approxOutLen - i) / fadeOutSamples);
      v *= Math.sin(rem * (Math.PI / 2));
    }

    out[i] = v;
    pos += baseRate * glide;
    written = i + 1;
  }
  return written === approxOutLen ? out : out.subarray(0, written);
}

/** 各情绪对应的真实听感塑形参数：自然停顿、段数、音色柔化、目标响度、语速区间 */
const EMOTION_RENDER_CONFIG = {
  affection: { maxClips: 2, pauseMin: 0.48, pauseMax: 0.68, rateMin: 0.90, rateMax: 0.99, lowpassHz: 2900, peakTarget: 0.66, secondGain: 0.82 },
  comfort:   { maxClips: 2, pauseMin: 0.56, pauseMax: 0.78, rateMin: 0.86, rateMax: 0.95, lowpassHz: 2400, peakTarget: 0.60, secondGain: 0.78 },
  question:  { maxClips: 2, pauseMin: 0.42, pauseMax: 0.58, rateMin: 0.98, rateMax: 1.07, lowpassHz: 4200, peakTarget: 0.74, secondGain: 0.92 },
  food:      { maxClips: 3, pauseMin: 0.30, pauseMax: 0.44, rateMin: 1.02, rateMax: 1.12, lowpassHz: 5200, peakTarget: 0.80, secondGain: 0.96 },
  play:      { maxClips: 3, pauseMin: 0.28, pauseMax: 0.42, rateMin: 1.04, rateMax: 1.14, lowpassHz: 5600, peakTarget: 0.80, secondGain: 0.96 },
  warning:   { maxClips: 2, pauseMin: 0.46, pauseMax: 0.64, rateMin: 0.84, rateMax: 0.93, lowpassHz: 2600, peakTarget: 0.76, secondGain: 0.88 }
};

function renderFromRealSampleBank({ text, style, rand, tokens, humanLen = 0 }) {
  const bank = loadRealSampleBank();
  const primaryPool = bank[style] || [];
  if (!primaryPool.length) return null;

  const cfg = EMOTION_RENDER_CONFIG[style] || EMOTION_RENDER_CONFIG.affection;
  const fallbackPool = bank.affection?.length ? bank.affection : primaryPool;
  const soundTokens = tokens.filter((t) => t.kind !== 'pause');
  const hasQuestion = soundTokens.some((t) => t.rising) || /[?？]/.test(String(text || ''));
  const hasExclaim = soundTokens.some((t) => t.emphatic) || /[!！]/.test(String(text || ''));

  // 短句（<= 12 字）只播 1 段完整纯净的真猫原声，干净自然、零停顿割裂与复读感；
  // 较长多意句子（> 12 字）才自然拼接第 2 段轻声呼应。
  const effectiveLen = humanLen > 0 ? humanLen : soundTokens.length * 2;
  const desiredClips = effectiveLen <= 12 ? 1 : Math.min(2, cfg.maxClips);
  const pool = primaryPool.length >= desiredClips ? primaryPool : [...primaryPool, ...fallbackPool];

  // 单次发声始终锁定同一只猫的原始录音，避免拼入两只不同猫导致前后音色与环境声割裂；
  // 通过多段自然呼吸停顿 + 轻重/微音高/时长差异，呈现出同一只猫自然连续发声的听感。
  const primaryIdx = Math.floor(rand() * pool.length);
  const clip = pool[primaryIdx];
  const baseSamples = clip.samples;

  const lead = new Float32Array(Math.floor(0.08 * SAMPLE_RATE));
  const tail = new Float32Array(Math.floor(0.22 * SAMPLE_RATE));
  const segments = [lead];
  let totalSamples = lead.length + tail.length;
  const maxSamples = Math.floor(MAX_DURATION_SEC * SAMPLE_RATE);

  const baseRate = cfg.rateMin + rand() * (cfg.rateMax - cfg.rateMin);

  for (let i = 0; i < desiredClips; i += 1) {
    const isLast = i === desiredClips - 1;
    let rate = baseRate;
    let sourceSlice = baseSamples;

    if (i === 0) {
      if (hasExclaim && (style === 'food' || style === 'play')) {
        rate *= 1.03;
      }
    } else {
      // 同一只猫的后续叫声：微调音高（±4%~6%），并略微收短时长让第二/三声像自然尾音回应
      const pitchShift = style === 'question'
        ? 1.05
        : style === 'warning'
          ? 0.94
          : style === 'food' || style === 'play'
            ? (i === 1 ? 1.04 : 0.97)
            : 0.96;
      rate = baseRate * pitchShift;
      const trimRatio = isLast ? 0.78 + rand() * 0.14 : 0.84 + rand() * 0.1;
      const trimLen = Math.max(Math.floor(0.22 * SAMPLE_RATE), Math.floor(baseSamples.length * trimRatio));
      sourceSlice = baseSamples.subarray(0, Math.min(baseSamples.length, trimLen));
    }

    const rawWarped = warpSample(sourceSlice, {
      baseRate: rate,
      risingTail: (hasQuestion || style === 'question') && isLast,
      gain: i === 0 ? 1.0 : cfg.secondGain,
      fadeInSec: style === 'affection' || style === 'comfort' ? 0.045 : 0.025,
      fadeOutSec: style === 'affection' || style === 'comfort' ? 0.12 : 0.08
    });
    const shaped = applyToneFilter(rawWarped, { lowpassHz: cfg.lowpassHz, gain: 1.0 });

    if (totalSamples + shaped.length > maxSamples) break;
    segments.push(shaped);
    totalSamples += shaped.length;

    if (!isLast) {
      const pauseSec = cfg.pauseMin + rand() * (cfg.pauseMax - cfg.pauseMin);
      const pauseBuf = new Float32Array(Math.floor(pauseSec * SAMPLE_RATE));
      if (totalSamples + pauseBuf.length <= maxSamples) {
        segments.push(pauseBuf);
        totalSamples += pauseBuf.length;
      }
    }
  }
  segments.push(tail);

  const mixed = new Float32Array(totalSamples);
  let offset = 0;
  for (const seg of segments) {
    mixed.set(seg, offset);
    offset += seg.length;
  }

  // 按情绪目标响度归一化（温柔类克制柔和，催饭/邀玩清亮饱满）
  let peak = 0.001;
  for (let i = 0; i < mixed.length; i += 1) {
    const v = Math.tanh(mixed[i] * 1.02);
    mixed[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }
  const norm = cfg.peakTarget / peak;
  for (let i = 0; i < mixed.length; i += 1) {
    mixed[i] *= norm;
  }

  return mixed;
}

export const VOICE_STYLES = ['affection', 'food', 'play', 'question', 'warning', 'comfort'];

const STYLE_PROFILES = {
  affection: { basePitch: 520, pitchSpan: 1.18, speed: 1.0, brightness: 0.95, vibratoDepth: 0.022, purrMix: 0.12 },
  food:      { basePitch: 610, pitchSpan: 1.32, speed: 1.12, brightness: 1.12, vibratoDepth: 0.018, purrMix: 0.04 },
  play:      { basePitch: 660, pitchSpan: 1.38, speed: 1.22, brightness: 1.18, vibratoDepth: 0.026, purrMix: 0.08 },
  question:  { basePitch: 560, pitchSpan: 1.35, speed: 1.08, brightness: 1.06, vibratoDepth: 0.016, purrMix: 0.05 },
  warning:   { basePitch: 360, pitchSpan: 0.92, speed: 0.96, brightness: 0.85, vibratoDepth: 0.012, purrMix: 0.0 },
  comfort:   { basePitch: 430, pitchSpan: 1.06, speed: 0.86, brightness: 0.88, vibratoDepth: 0.02, purrMix: 0.22 }
};

export function normalizeVoiceStyle(style, fallbackText = '') {
  const clean = String(style || '').trim().toLowerCase();
  if (VOICE_STYLES.includes(clean)) return clean;
  const text = String(fallbackText || '');
  if (/生气|气死|臭猫|坏猫|讨厌|滚|走开|不理你|烦死|打你|罚|哼|不可以|别|不要|禁止|不许|抓沙发|停下|坏|咬|危险/.test(text)) return 'warning';
  if (/饭|饿|罐头|零食|冻干|吃|水|加餐|开饭/.test(text)) return 'food';
  if (/玩|逗猫|跑|球|抓|游戏|跳/.test(text)) return 'play';
  if (/出门|晚安|睡|别怕|乖乖等|回来|休息|安心|没关系/.test(text)) return 'comfort';
  // 亲昵撒娇式反问（如“今天想爸爸了么？”“怎么这么乖呀？”）归为 affection，而非质问型 question
  if (/想爸爸|想妈妈|想我|想你|想念|爱|喜欢|宝贝|乖|贴贴|抱抱|亲亲|么么|可爱/.test(text)) return 'affection';
  if (/[?？]|吗|么|呢|怎么|哪里|谁|为什么/.test(text)) return 'question';
  return 'affection';
}

function hashSeed(input) {
  let h = 2166136261 >>> 0;
  const str = String(input || 'meow');
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

function createPrng(seed) {
  let state = (Number(seed) >>> 0) || 1337;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 把拟声喵语文本解析成可发声的音节与停顿序列。
 * 每个音节包含：类型（meow / mi / wu / ya / purr / hiss）、时长倍率、升调/强调标记。
 */
export function parseMeowTokens(meowText, style = 'affection') {
  const raw = String(meowText || '').trim();
  const tokens = [];
  const pushSound = (kind, baseDur) => {
    if (tokens.filter((t) => t.kind !== 'pause').length >= MAX_TOKENS) return;
    tokens.push({
      kind,
      dur: baseDur,
      elongate: 1,
      rising: false,
      emphatic: false
    });
  };
  const lastSound = () => {
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      if (tokens[i].kind !== 'pause') return tokens[i];
    }
    return null;
  };

  for (const ch of raw) {
    if (ch === '喵' || ch === '猫') {
      pushSound('meow', 0.34);
    } else if (ch === '咪' || ch === '米' || ch === '咩') {
      pushSound('mi', 0.22);
    } else if (ch === '呜' || ch === '唔' || ch === '嗯' || ch === '嗷') {
      pushSound('wu', 0.28);
    } else if (ch === '呀' || ch === '啊' || ch === '哇' || ch === '哈') {
      pushSound('ya', 0.24);
    } else if (ch === '咕' || ch === '噜' || ch === '呼') {
      const prev = lastSound();
      if (prev && prev.kind === 'purr' && tokens[tokens.length - 1] === prev) {
        prev.elongate = Math.min(2.1, prev.elongate + 0.42);
      } else {
        pushSound('purr', 0.32);
      }
    } else if (ch === '嘶' || ch === '嘘') {
      pushSound('hiss', 0.22);
    } else if (ch === '～' || ch === '~' || ch === '—' || ch === '-' || ch === '…') {
      const prev = lastSound();
      if (prev) prev.elongate = Math.min(2.0, prev.elongate + 0.35);
    } else if (ch === '？' || ch === '?') {
      const prev = lastSound();
      if (prev) prev.rising = true;
      tokens.push({ kind: 'pause', dur: 0.16 });
    } else if (ch === '！' || ch === '!') {
      const prev = lastSound();
      if (prev) prev.emphatic = true;
      tokens.push({ kind: 'pause', dur: 0.13 });
    } else if (/[，,、。.;；·\s]/.test(ch)) {
      if (tokens.length && tokens[tokens.length - 1].kind !== 'pause') {
        tokens.push({ kind: 'pause', dur: /[。.;；]/.test(ch) ? 0.2 : 0.11 });
      }
    }
  }

  // 若文本里没有识别到常见拟声字，按语气风格生成默认音节序列
  if (!tokens.some((t) => t.kind !== 'pause')) {
    if (style === 'warning') {
      tokens.push({ kind: 'wu', dur: 0.26, elongate: 1, rising: false, emphatic: true });
      tokens.push({ kind: 'pause', dur: 0.12 });
      tokens.push({ kind: 'meow', dur: 0.24, elongate: 1, rising: false, emphatic: true });
    } else if (style === 'comfort') {
      tokens.push({ kind: 'purr', dur: 0.42, elongate: 1.2, rising: false, emphatic: false });
      tokens.push({ kind: 'pause', dur: 0.12 });
      tokens.push({ kind: 'meow', dur: 0.38, elongate: 1.2, rising: false, emphatic: false });
    } else if (style === 'question') {
      tokens.push({ kind: 'mi', dur: 0.2, elongate: 1, rising: false, emphatic: false });
      tokens.push({ kind: 'meow', dur: 0.32, elongate: 1.1, rising: true, emphatic: false });
    } else {
      tokens.push({ kind: 'meow', dur: 0.36, elongate: 1.15, rising: false, emphatic: false });
      tokens.push({ kind: 'pause', dur: 0.12 });
      tokens.push({ kind: 'mi', dur: 0.24, elongate: 1, rising: style === 'food' || style === 'play', emphatic: true });
    }
  }

  while (tokens.length && tokens[tokens.length - 1].kind === 'pause') {
    tokens.pop();
  }
  return tokens;
}

/** 简单的二阶带通共振峰滤波器 */
function createResonator() {
  let y1 = 0;
  let y2 = 0;
  let x1 = 0;
  let x2 = 0;
  return {
    process(x, freq, q) {
      const clampedFreq = Math.max(120, Math.min(SAMPLE_RATE * 0.44, freq));
      const w0 = (2 * Math.PI * clampedFreq) / SAMPLE_RATE;
      const alpha = Math.sin(w0) / (2 * Math.max(0.8, q));
      const b0 = alpha;
      const b2 = -alpha;
      const a0 = 1 + alpha;
      const a1 = -2 * Math.cos(w0);
      const a2 = 1 - alpha;
      const y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      return y;
    }
  };
}

function lerp(a, b, t) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function syllableFormants(kind, u, bright) {
  if (kind === 'meow') {
    // /m/ -> /i/ -> /a/ -> /o-u/ 经典猫叫共振峰滑移
    if (u < 0.18) {
      const t = u / 0.18;
      return { f1: lerp(320, 440, t), f2: lerp(1100, 2150 * bright, t), q1: 4.2, q2: 5.2 };
    }
    if (u < 0.56) {
      const t = (u - 0.18) / 0.38;
      return { f1: lerp(440, 880, t), f2: lerp(2150 * bright, 1480 * bright, t), q1: 4.8, q2: 5.8 };
    }
    const t = (u - 0.56) / 0.44;
    return { f1: lerp(880, 430, t), f2: lerp(1480 * bright, 920 * bright, t), q1: 4.5, q2: 4.6 };
  }
  if (kind === 'mi') {
    return {
      f1: lerp(360, 520, u),
      f2: lerp(2150 * bright, 2450 * bright, Math.sin(Math.PI * u)),
      q1: 5.0,
      q2: 6.2
    };
  }
  if (kind === 'wu') {
    return {
      f1: lerp(460, 340, u),
      f2: lerp(1080 * bright, 780 * bright, u),
      q1: 4.4,
      q2: 4.8
    };
  }
  if (kind === 'ya') {
    return {
      f1: lerp(540, 920, Math.min(1, u * 1.4)),
      f2: lerp(2050 * bright, 1420 * bright, u),
      q1: 4.8,
      q2: 5.5
    };
  }
  if (kind === 'purr') {
    return {
      f1: lerp(280, 340, Math.sin(Math.PI * u)),
      f2: lerp(860, 1080, Math.sin(Math.PI * u)),
      q1: 3.4,
      q2: 3.8
    };
  }
  // hiss
  return { f1: 2600, f2: 4600, q1: 2.2, q2: 2.0 };
}

function syllablePitchFactor(token, u, styleProfile) {
  const { kind, rising, emphatic } = token;
  let contour = 1.0;
  if (kind === 'meow') {
    // 猫叫典型弧形：起音略低，中段扬起，尾音回落或上挑
    contour = 0.84 + 0.34 * Math.sin(Math.PI * Math.pow(u, 0.78));
    if (rising) contour += 0.32 * Math.pow(u, 1.8);
    else contour -= 0.14 * Math.pow(u, 1.6);
  } else if (kind === 'mi') {
    contour = 1.16 + 0.22 * Math.sin(Math.PI * u) + (rising ? 0.28 * u : -0.05 * u);
  } else if (kind === 'wu') {
    contour = 0.78 + 0.12 * Math.sin(Math.PI * u) - (rising ? -0.22 * u : 0.14 * u);
  } else if (kind === 'ya') {
    contour = 1.04 + 0.26 * Math.sin(Math.PI * Math.pow(u, 0.7)) + (rising ? 0.24 * u : -0.1 * u);
  } else if (kind === 'purr') {
    contour = 0.36 + 0.05 * Math.sin(Math.PI * u);
  } else {
    contour = 0.72;
  }
  if (emphatic) contour *= 1.08;
  return Math.max(0.28, contour * styleProfile.pitchSpan * 0.88);
}

function renderSyllable(token, styleProfile, rand, pitchOffset, phrasePos) {
  const dur = Math.max(0.11, Math.min(0.85, (token.dur * token.elongate) / styleProfile.speed));
  const length = Math.floor(dur * SAMPLE_RATE);
  const out = new Float32Array(length);
  if (token.kind === 'pause') return out;

  const r1 = createResonator();
  const r2 = createResonator();
  const r3 = createResonator();

  const localPitch = styleProfile.basePitch * pitchOffset * (0.95 + rand() * 0.1) * (1 + (phrasePos - 0.5) * 0.06);
  const vibRate = 5.2 + rand() * 2.2;
  const vibDepth = styleProfile.vibratoDepth * (token.elongate > 1.15 ? 1.35 : 1.0);
  const purrRate = 25 + rand() * 3.5;

  let phase = 0;
  let noiseLP = 0;

  for (let i = 0; i < length; i += 1) {
    const u = i / length;
    const t = i / SAMPLE_RATE;

    // 柔和起音与收尾包络，避免爆音
    const attack = token.kind === 'mi' ? 0.08 : token.kind === 'hiss' ? 0.06 : 0.12;
    const release = token.kind === 'purr' ? 0.18 : 0.22;
    let env = 1;
    if (u < attack) env = Math.sin((u / attack) * (Math.PI / 2));
    else if (u > 1 - release) env = Math.sin(((1 - u) / release) * (Math.PI / 2));

    const white = rand() * 2 - 1;
    noiseLP = noiseLP * 0.72 + white * 0.28;

    let sample = 0;
    if (token.kind === 'hiss') {
      const h1 = r1.process(white, 2700 + 600 * u, 1.8);
      const h2 = r2.process(white, 4800 - 500 * u, 2.0);
      sample = (h1 * 0.55 + h2 * 0.45) * 0.45;
    } else {
      const pitchMul = syllablePitchFactor(token, u, styleProfile);
      const vib = 1 + Math.sin(2 * Math.PI * vibRate * t) * vibDepth * Math.min(1, u * 3);
      const f0 = Math.max(115, Math.min(1350, localPitch * pitchMul * vib));

      phase += (2 * Math.PI * f0) / SAMPLE_RATE;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;

      // 拟真声门脉冲谐波源（自然高频滚降）
      let glottal =
        Math.sin(phase) * 0.52 +
        Math.sin(2 * phase) * 0.32 +
        Math.sin(3 * phase) * 0.2 +
        Math.sin(4 * phase) * 0.12 +
        Math.sin(5 * phase) * 0.07 +
        Math.sin(6 * phase) * 0.04;

      // 呼噜/颤音调制
      if (token.kind === 'purr') {
        const purrMod = 0.55 + 0.45 * Math.sin(2 * Math.PI * purrRate * t);
        glottal = (glottal * 0.7 + noiseLP * 0.28) * purrMod;
      } else {
        const trill = styleProfile.purrMix > 0 && u < 0.28
          ? 1 - styleProfile.purrMix * 0.65 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 26 * t))
          : 1;
        glottal = (glottal + noiseLP * 0.075) * trill;
      }

      const fmt = syllableFormants(token.kind, u, styleProfile.brightness);
      const y1 = r1.process(glottal, fmt.f1, fmt.q1);
      const y2 = r2.process(glottal, fmt.f2, fmt.q2);
      const y3 = r3.process(glottal, Math.min(3600, fmt.f2 * 1.45), 6.0);

      // 共振峰加权混合 + 少量基频直通增加胸腔温暖感
      sample = y1 * 0.62 + y2 * 0.46 + y3 * 0.14 + Math.sin(phase) * 0.09;
    }

    const gain = token.emphatic ? 1.12 : token.kind === 'purr' ? 0.78 : 1.0;
    out[i] = sample * env * gain;
  }

  return out;
}

function encodeWavMono16(samples, sampleRate = SAMPLE_RATE) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(1, 22);  // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32);  // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), 44 + i * 2);
  }
  return buffer;
}

/**
 * 根据翻译后的喵语文本、语气风格与种子，动态生成独一无二的猫语 WAV 音频：
 * - 优先使用真实猫叫样本库（Sample Bank）动态拼接 + 变调/语速微调（真猫有真实反应）；
 * - 若样本目录缺失，自动平滑降级到声道共振峰合成器。
 */
export function synthesizeCatMeowWav({ text, voiceStyle = 'affection', seed, humanLen = 0 }) {
  const style = normalizeVoiceStyle(voiceStyle, text);
  const profile = STYLE_PROFILES[style] || STYLE_PROFILES.affection;
  const numericSeed = typeof seed === 'number' && Number.isFinite(seed)
    ? seed
    : hashSeed(`${style}|${text || ''}`);
  const rand = createPrng(numericSeed);
  const tokens = parseMeowTokens(text, style);

  const realMixed = renderFromRealSampleBank({ text, style, rand, tokens, humanLen });
  if (realMixed && realMixed.length > SAMPLE_RATE * 0.25) {
    const buffer = encodeWavMono16(realMixed, SAMPLE_RATE);
    const durationMs = Math.round((realMixed.length / SAMPLE_RATE) * 1000);
    return { buffer, durationMs, voiceStyle: style, engine: 'sample-bank' };
  }

  // 降级方案：声道共振峰动态合成
  const voicePitchOffset = 0.92 + rand() * 0.16;
  const segments = [];
  const leadSilence = new Float32Array(Math.floor(0.04 * SAMPLE_RATE));
  const tailSilence = new Float32Array(Math.floor(0.14 * SAMPLE_RATE));
  segments.push(leadSilence);

  let totalSamples = leadSilence.length + tailSilence.length;
  const maxSamples = Math.floor(MAX_DURATION_SEC * SAMPLE_RATE);

  for (let idx = 0; idx < tokens.length; idx += 1) {
    const phrasePos = tokens.length > 1 ? idx / (tokens.length - 1) : 0.5;
    const seg = renderSyllable(tokens[idx], profile, rand, voicePitchOffset, phrasePos);
    if (totalSamples + seg.length > maxSamples) break;
    segments.push(seg);
    totalSamples += seg.length;
  }
  segments.push(tailSilence);

  const mixed = new Float32Array(totalSamples);
  let offset = 0;
  for (const seg of segments) {
    mixed.set(seg, offset);
    offset += seg.length;
  }

  // 轻微室内早反射，让声音更自然柔和
  const delaySamples = Math.floor(0.022 * SAMPLE_RATE);
  for (let i = delaySamples; i < mixed.length; i += 1) {
    mixed[i] += mixed[i - delaySamples] * 0.14;
  }

  // 软削波 + 峰值归一化（-1.5 dBFS 左右，手机外放清晰不刺耳）
  let peak = 0.001;
  for (let i = 0; i < mixed.length; i += 1) {
    const v = Math.tanh(mixed[i] * 1.15);
    mixed[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }
  const norm = 0.84 / peak;
  for (let i = 0; i < mixed.length; i += 1) {
    mixed[i] *= norm;
  }

  const buffer = encodeWavMono16(mixed, SAMPLE_RATE);
  const durationMs = Math.round((mixed.length / SAMPLE_RATE) * 1000);
  return { buffer, durationMs, voiceStyle: style, engine: 'formant-synth' };
}

function signPayload(encodedPayload, expiresAt) {
  return crypto
    .createHmac('sha256', config.jwt.secret)
    .update(`cat-speech.${encodedPayload}.${expiresAt}`)
    .digest('base64url');
}

export function createCatSpeechAudioUrl({ text, voiceStyle, seedText = '' }, ttlSeconds = 3600) {
  const style = normalizeVoiceStyle(voiceStyle, `${seedText} ${text}`);
  const cleanSeed = String(seedText || '').trim();
  const payload = {
    t: String(text || '喵呜～').slice(0, 48),
    s: style,
    d: hashSeed(`${style}|${cleanSeed}|${text}`),
    l: cleanSeed.length
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const expiresAt = Math.floor(Date.now() / 1000) + Math.max(60, ttlSeconds);
  const token = signPayload(encoded, expiresAt);
  const base = config.publicBaseUrl.replace(/\/$/, '');
  return `${base}/v1/cat-speech/audio.wav?p=${encodeURIComponent(encoded)}&expires=${expiresAt}&token=${encodeURIComponent(token)}`;
}

export function verifyCatSpeechAudioQuery({ p, expires, token }) {
  const exp = Number(expires);
  if (!p || !token || !Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  const encoded = String(p);
  if (encoded.length > 512) return null;
  const expected = signPayload(encoded, exp);
  const actualBuf = Buffer.from(String(token));
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return {
      text: String(parsed?.t || '喵呜～').slice(0, 48),
      voiceStyle: normalizeVoiceStyle(parsed?.s, parsed?.t),
      seed: Number(parsed?.d) || hashSeed(parsed?.t),
      humanLen: Number(parsed?.l) || 0
    };
  } catch {
    return null;
  }
}
