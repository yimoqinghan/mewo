import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import Fastify from 'fastify';
import {
  createCatSpeechAudioUrl,
  verifyCatSpeechAudioQuery,
  synthesizeCatMeowWav
} from '../src/services/cat-speech-audio.js';
import { analyzeCatAudioBuffer } from '../src/services/cat-audio-analysis.js';
import catSpeechRoutes from '../src/modules/cat-speech/routes.js';

const require = createRequire(import.meta.url);
const clientSynth = require('../../miniprogram/utils/cat-meow-synth.js');

const TEST_PHRASES = [
  { human: '过来贴贴抱抱呀', meow: '喵呜～咕噜噜～咪呀～', style: 'affection' },
  { human: '开饭饭啦，快过来！', meow: '咪！咪呀～喵呜！喵呜～', style: 'food' },
  { human: '今天怎么这么乖呀', meow: '咪呀？喵呜～？咪？', style: 'question' },
  { human: '不可以抓沙发哦', meow: '唔——喵！唔、喵。', style: 'warning' },
  { human: '我出门一会儿，乖乖等我', meow: '呼噜噜～呜——喵呜～', style: 'comfort' }
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function assertValidWav(buf, label) {
  assert.ok(buf.length > 44, `${label}: WAV 太短`);
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF', `${label}: 缺少 RIFF 头`);
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE', `${label}: 缺少 WAVE 标识`);
  assert.equal(buf.readUInt16LE(20), 1, `${label}: 应为 PCM 格式`);
  assert.equal(buf.readUInt16LE(22), 1, `${label}: 应为单声道`);
  assert.equal(buf.readUInt32LE(24), 22050, `${label}: 采样率应为 22050`);
  assert.equal(buf.readUInt16LE(34), 16, `${label}: 位深应为 16bit`);
  const dataSize = buf.readUInt32LE(40);
  assert.equal(dataSize, buf.length - 44, `${label}: data 块长度不匹配`);
  const durationSec = dataSize / (22050 * 2);
  assert.ok(durationSec >= 0.5 && durationSec <= 4.8, `${label}: 时长异常 ${durationSec.toFixed(2)}s`);
  // 校验音频非静音
  let maxAbs = 0;
  for (let i = 44; i < buf.length; i += 2) {
    const v = Math.abs(buf.readInt16LE(i));
    if (v > maxAbs) maxAbs = v;
  }
  assert.ok(maxAbs > 10000, `${label}: 音频能量过低 (${maxAbs})`);
  return durationSec;
}

async function run() {
  // 1. 后端合成：每条短语必须生成合法且互不相同的 WAV
  const serverHashes = new Set();
  const signedUrls = [];
  for (const item of TEST_PHRASES) {
    const urlStr = createCatSpeechAudioUrl({
      text: item.meow,
      voiceStyle: item.style,
      seedText: item.human
    });
    signedUrls.push(urlStr);
    const parsedUrl = new URL(urlStr);
    const verified = verifyCatSpeechAudioQuery({
      p: parsedUrl.searchParams.get('p'),
      expires: parsedUrl.searchParams.get('expires'),
      token: parsedUrl.searchParams.get('token')
    });
    assert.ok(verified, `签名校验失败: ${item.human}`);
    const { buffer, durationMs, engine } = synthesizeCatMeowWav(verified);
    assert.equal(engine, 'sample-bank', `应优先使用真实猫叫样本库拼接: ${item.human}`);
    const dur = assertValidWav(buffer, `server:${item.human}`);
    const hash = sha256(buffer);
    assert.ok(!serverHashes.has(hash), `发现重复音频哈希: ${item.human}`);
    serverHashes.add(hash);
    console.log(`[server/${engine}] ${item.human} -> ${item.style} | ${dur.toFixed(2)}s (${durationMs}ms) | ${buffer.length} bytes | ${hash.slice(0, 12)}`);
  }
  assert.equal(serverHashes.size, TEST_PHRASES.length);

  // 2. 小程序本地合成器：同样生成合法且互不相同的 WAV
  const clientHashes = new Set();
  for (const item of TEST_PHRASES) {
    const ab = clientSynth.synthesizeCatMeowArrayBuffer({
      text: item.meow,
      voiceStyle: item.style,
      seedText: item.human
    });
    const buf = Buffer.from(ab);
    const dur = assertValidWav(buf, `client:${item.human}`);
    const hash = sha256(buf);
    assert.ok(!clientHashes.has(hash), `客户端发现重复音频哈希: ${item.human}`);
    clientHashes.add(hash);
    console.log(`[client] ${item.human} -> ${dur.toFixed(2)}s | ${buf.length} bytes | ${hash.slice(0, 12)}`);
  }
  assert.equal(clientHashes.size, TEST_PHRASES.length);

  // 3. Fastify 路由集成测试：200 全量、206 Range 分片、403 无效签名
  const app = Fastify();
  app.decorate('authenticate', async () => {});
  await app.register(catSpeechRoutes, { prefix: '/v1/cat-speech' });

  const firstUrl = new URL(signedUrls[0]);
  const pathWithQuery = `${firstUrl.pathname}${firstUrl.search}`;

  const fullRes = await app.inject({ method: 'GET', url: pathWithQuery });
  assert.equal(fullRes.statusCode, 200);
  assert.equal(fullRes.headers['content-type'], 'audio/wav');
  assert.equal(fullRes.headers['accept-ranges'], 'bytes');
  assertValidWav(fullRes.rawPayload, 'http:200');

  const rangeRes = await app.inject({
    method: 'GET',
    url: pathWithQuery,
    headers: { range: 'bytes=0-1023' }
  });
  assert.equal(rangeRes.statusCode, 206);
  assert.equal(rangeRes.rawPayload.length, 1024);
  assert.equal(rangeRes.headers['content-range'], `bytes 0-1023/${fullRes.rawPayload.length}`);

  const badRes = await app.inject({
    method: 'GET',
    url: '/v1/cat-speech/audio.wav?p=abc&expires=9999999999&token=bad'
  });
  assert.equal(badRes.statusCode, 403);

  await app.close();

  // 4. P1 真实猫叫声学特征分析器测试（高音样本、低音样本、MP3 转码、纯静音）
  const sampleRoot = path.resolve('server/public/assets/cat-translator/samples');
  const highWav = fs.readFileSync(path.join(sampleRoot, 'play/play-1.wav'));
  const lowWav = fs.readFileSync(path.join(sampleRoot, 'warning/warning-1.wav'));
  const highInfo = await analyzeCatAudioBuffer(highWav);
  const lowInfo = await analyzeCatAudioBuffer(lowWav);
  assert.equal(highInfo.hasVocalization, true, '高音真猫样本应识别出有效发声');
  assert.equal(lowInfo.hasVocalization, true, '低音真猫样本应识别出有效发声');
  assert.ok(highInfo.meanPitchHz > lowInfo.meanPitchHz, `高音主频 (${highInfo.meanPitchHz}Hz) 应大于低音主频 (${lowInfo.meanPitchHz}Hz)`);
  assert.ok(highInfo.summaryLines.length >= 2, '应输出中文声学摘要');
  console.log(`[p1/wav] high=${highInfo.meanPitchHz}Hz (${highInfo.pitchRegister}) vs low=${lowInfo.meanPitchHz}Hz (${lowInfo.pitchRegister})`);

  // MP3 格式（微信小程序 recorderManager 默认格式）解码与分析测试
  const mp3Buf = execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-i', path.join(sampleRoot, 'question/question-1.wav'),
    '-f', 'mp3', 'pipe:1'
  ]);
  const mp3Info = await analyzeCatAudioBuffer(mp3Buf);
  assert.equal(mp3Info.hasVocalization, true, 'MP3 录音应通过 ffmpeg 成功解码并识别出有效猫叫');
  assert.ok(mp3Info.meanPitchHz > 200, `MP3 应提取出真实基频 (${mp3Info.meanPitchHz}Hz)`);
  console.log(`[p1/mp3] pitch=${mp3Info.meanPitchHz}Hz | segs=${mp3Info.segmentCount} | contour=${mp3Info.pitchContour}`);

  // 纯静音检测测试
  const silentWav = Buffer.alloc(44 + 16000 * 2);
  silentWav.write('RIFF', 0);
  silentWav.writeUInt32LE(36 + 32000, 4);
  silentWav.write('WAVE', 8);
  silentWav.write('fmt ', 12);
  silentWav.writeUInt32LE(16, 16);
  silentWav.writeUInt16LE(1, 20);
  silentWav.writeUInt16LE(1, 22);
  silentWav.writeUInt32LE(16000, 24);
  silentWav.writeUInt32LE(32000, 28);
  silentWav.writeUInt16LE(2, 32);
  silentWav.writeUInt16LE(16, 34);
  silentWav.write('data', 36);
  silentWav.writeUInt32LE(32000, 40);
  const silentInfo = await analyzeCatAudioBuffer(silentWav);
  assert.equal(silentInfo.hasVocalization, false, '纯静音录音应标记 hasVocalization=false');
  console.log('[p1/silence] hasVocalization=false (passed)');

  console.log('\nALL P0 + P1 CAT-TRANSLATOR AUDIO TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
