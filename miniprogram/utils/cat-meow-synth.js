/**
 * 客户端本地猫语 WAV 合成器（供游客模式 / 离线兜底 / 远端音频加载失败回退使用）。
 * 与服务端 server/src/services/cat-speech-audio.js 保持同一套声道共振峰算法，
 * 确保每句翻译出来的猫语都对应独一无二的拟真喵声，不再复用单一 demo 音频。
 */

const SAMPLE_RATE = 22050;
const MAX_TOKENS = 12;
const MAX_DURATION_SEC = 4.2;

const STYLE_PROFILES = {
  affection: { basePitch: 520, pitchSpan: 1.18, speed: 1.0, brightness: 0.95, vibratoDepth: 0.022, purrMix: 0.12 },
  food:      { basePitch: 610, pitchSpan: 1.32, speed: 1.12, brightness: 1.12, vibratoDepth: 0.018, purrMix: 0.04 },
  play:      { basePitch: 660, pitchSpan: 1.38, speed: 1.22, brightness: 1.18, vibratoDepth: 0.026, purrMix: 0.08 },
  question:  { basePitch: 560, pitchSpan: 1.35, speed: 1.08, brightness: 1.06, vibratoDepth: 0.016, purrMix: 0.05 },
  warning:   { basePitch: 360, pitchSpan: 0.92, speed: 0.96, brightness: 0.85, vibratoDepth: 0.012, purrMix: 0.0 },
  comfort:   { basePitch: 430, pitchSpan: 1.06, speed: 0.86, brightness: 0.88, vibratoDepth: 0.02, purrMix: 0.22 }
};

function normalizeVoiceStyle(style, fallbackText) {
  const clean = String(style || '').trim().toLowerCase();
  if (STYLE_PROFILES[clean]) return clean;
  const text = String(fallbackText || '');
  if (/生气|气死|臭猫|坏猫|讨厌|滚|走开|不理你|烦死|打你|罚|哼|不可以|别|不要|禁止|不许|抓沙发|停下|坏|咬|危险/.test(text)) return 'warning';
  if (/饭|饿|罐头|零食|冻干|吃|水|加餐|开饭/.test(text)) return 'food';
  if (/玩|逗猫|跑|球|抓|游戏|跳/.test(text)) return 'play';
  if (/出门|晚安|睡|别怕|乖乖等|回来|休息|安心|没关系/.test(text)) return 'comfort';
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

function parseMeowTokens(meowText, style) {
  const raw = String(meowText || '').trim();
  const tokens = [];
  const pushSound = (kind, baseDur) => {
    if (tokens.filter((t) => t.kind !== 'pause').length >= MAX_TOKENS) return;
    tokens.push({ kind, dur: baseDur, elongate: 1, rising: false, emphatic: false });
  };
  const lastSound = () => {
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      if (tokens[i].kind !== 'pause') return tokens[i];
    }
    return null;
  };

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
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

  if (!tokens.some((t) => t.kind !== 'pause')) {
    tokens.push({ kind: 'meow', dur: 0.36, elongate: 1.15, rising: style === 'question', emphatic: false });
    tokens.push({ kind: 'pause', dur: 0.12 });
    tokens.push({ kind: 'mi', dur: 0.24, elongate: 1, rising: style === 'food' || style === 'play', emphatic: true });
  }
  while (tokens.length && tokens[tokens.length - 1].kind === 'pause') tokens.pop();
  return tokens;
}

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
    return { f1: lerp(360, 520, u), f2: lerp(2150 * bright, 2450 * bright, Math.sin(Math.PI * u)), q1: 5.0, q2: 6.2 };
  }
  if (kind === 'wu') {
    return { f1: lerp(460, 340, u), f2: lerp(1080 * bright, 780 * bright, u), q1: 4.4, q2: 4.8 };
  }
  if (kind === 'ya') {
    return { f1: lerp(540, 920, Math.min(1, u * 1.4)), f2: lerp(2050 * bright, 1420 * bright, u), q1: 4.8, q2: 5.5 };
  }
  if (kind === 'purr') {
    return { f1: lerp(280, 340, Math.sin(Math.PI * u)), f2: lerp(860, 1080, Math.sin(Math.PI * u)), q1: 3.4, q2: 3.8 };
  }
  return { f1: 2600, f2: 4600, q1: 2.2, q2: 2.0 };
}

function syllablePitchFactor(token, u, styleProfile) {
  let contour = 1.0;
  if (token.kind === 'meow') {
    contour = 0.84 + 0.34 * Math.sin(Math.PI * Math.pow(u, 0.78));
    contour += token.rising ? 0.32 * Math.pow(u, 1.8) : -0.14 * Math.pow(u, 1.6);
  } else if (token.kind === 'mi') {
    contour = 1.16 + 0.22 * Math.sin(Math.PI * u) + (token.rising ? 0.28 * u : -0.05 * u);
  } else if (token.kind === 'wu') {
    contour = 0.78 + 0.12 * Math.sin(Math.PI * u) - (token.rising ? -0.22 * u : 0.14 * u);
  } else if (token.kind === 'ya') {
    contour = 1.04 + 0.26 * Math.sin(Math.PI * Math.pow(u, 0.7)) + (token.rising ? 0.24 * u : -0.1 * u);
  } else if (token.kind === 'purr') {
    contour = 0.36 + 0.05 * Math.sin(Math.PI * u);
  } else {
    contour = 0.72;
  }
  if (token.emphatic) contour *= 1.08;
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
    const attack = token.kind === 'mi' ? 0.08 : token.kind === 'hiss' ? 0.06 : 0.12;
    const release = token.kind === 'purr' ? 0.18 : 0.22;
    let env = 1;
    if (u < attack) env = Math.sin((u / attack) * (Math.PI / 2));
    else if (u > 1 - release) env = Math.sin(((1 - u) / release) * (Math.PI / 2));

    const white = rand() * 2 - 1;
    noiseLP = noiseLP * 0.72 + white * 0.28;

    let sample = 0;
    if (token.kind === 'hiss') {
      sample = (r1.process(white, 2700 + 600 * u, 1.8) * 0.55 + r2.process(white, 4800 - 500 * u, 2.0) * 0.45) * 0.45;
    } else {
      const pitchMul = syllablePitchFactor(token, u, styleProfile);
      const vib = 1 + Math.sin(2 * Math.PI * vibRate * t) * vibDepth * Math.min(1, u * 3);
      const f0 = Math.max(115, Math.min(1350, localPitch * pitchMul * vib));
      phase += (2 * Math.PI * f0) / SAMPLE_RATE;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;

      let glottal =
        Math.sin(phase) * 0.52 +
        Math.sin(2 * phase) * 0.32 +
        Math.sin(3 * phase) * 0.2 +
        Math.sin(4 * phase) * 0.12 +
        Math.sin(5 * phase) * 0.07 +
        Math.sin(6 * phase) * 0.04;

      if (token.kind === 'purr') {
        glottal = (glottal * 0.7 + noiseLP * 0.28) * (0.55 + 0.45 * Math.sin(2 * Math.PI * purrRate * t));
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
      sample = y1 * 0.62 + y2 * 0.46 + y3 * 0.14 + Math.sin(phase) * 0.09;
    }
    out[i] = sample * env * (token.emphatic ? 1.12 : token.kind === 'purr' ? 0.78 : 1.0);
  }
  return out;
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeWavArrayBuffer(samples) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }
  return arrayBuffer;
}

function synthesizeCatMeowArrayBuffer({ text, voiceStyle, seedText }) {
  const style = normalizeVoiceStyle(voiceStyle, `${seedText || ''} ${text || ''}`);
  const profile = STYLE_PROFILES[style] || STYLE_PROFILES.affection;
  const rand = createPrng(hashSeed(`${style}|${seedText || ''}|${text || ''}`));
  const tokens = parseMeowTokens(text, style);

  const voicePitchOffset = 0.92 + rand() * 0.16;
  const lead = new Float32Array(Math.floor(0.04 * SAMPLE_RATE));
  const tail = new Float32Array(Math.floor(0.14 * SAMPLE_RATE));
  const segments = [lead];
  let total = lead.length + tail.length;
  const maxSamples = Math.floor(MAX_DURATION_SEC * SAMPLE_RATE);

  for (let i = 0; i < tokens.length; i += 1) {
    const seg = renderSyllable(tokens[i], profile, rand, voicePitchOffset, tokens.length > 1 ? i / (tokens.length - 1) : 0.5);
    if (total + seg.length > maxSamples) break;
    segments.push(seg);
    total += seg.length;
  }
  segments.push(tail);

  const mixed = new Float32Array(total);
  let offset = 0;
  for (let i = 0; i < segments.length; i += 1) {
    mixed.set(segments[i], offset);
    offset += segments[i].length;
  }

  const delaySamples = Math.floor(0.022 * SAMPLE_RATE);
  for (let i = delaySamples; i < mixed.length; i += 1) {
    mixed[i] += mixed[i - delaySamples] * 0.14;
  }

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

  return encodeWavArrayBuffer(mixed);
}

module.exports = {
  normalizeVoiceStyle,
  synthesizeCatMeowArrayBuffer
};
