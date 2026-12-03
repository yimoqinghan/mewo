import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { analyzeCatPcm } from './cat-audio-analysis.js';

const execFileAsync = promisify(execFile);

function ffmpegBin() {
  return config.ai?.video?.hls?.ffmpegPath || 'ffmpeg';
}

/**
 * 从 MP4 视频中同时提取：
 * 1. 一帧高清关键帧（JPEG data URL），供多模态视觉模型分析猫咪姿态与表情；
 * 2. 单声道 16kHz 音轨（如存在），交给生物声学分析器检测喵叫与呼噜特征。
 */
export async function extractCatVideoFeatures(videoBuffer, timeoutMs = 15000) {
  const tempDir = os.tmpdir();
  const id = crypto.randomUUID();
  const videoPath = path.join(tempDir, `cat-tr-${id}.mp4`);
  const framePath = path.join(tempDir, `cat-tr-${id}.jpg`);
  const pcmPath = path.join(tempDir, `cat-tr-${id}.f32`);

  await fs.writeFile(videoPath, videoBuffer);
  let frameDataUrl = null;
  let acoustic = null;

  try {
    // 1. 抽取第 1 秒关键帧（若视频不足 1 秒则回退到第 0 秒）
    try {
      await execFileAsync(
        ffmpegBin(),
        ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '0.8', '-i', videoPath, '-frames:v', '1', '-vf', 'scale=min(720\\,iw):-2', '-q:v', '4', framePath],
        { timeout: timeoutMs }
      );
    } catch {
      await execFileAsync(
        ffmpegBin(),
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath, '-frames:v', '1', '-vf', 'scale=min(720\\,iw):-2', '-q:v', '4', framePath],
        { timeout: timeoutMs }
      ).catch(() => {});
    }

    try {
      const jpg = await fs.readFile(framePath);
      if (jpg.length > 200) {
        frameDataUrl = `data:image/jpeg;base64,${jpg.toString('base64')}`;
      }
    } catch {
      frameDataUrl = null;
    }

    // 2. 抽取音轨做生物声学分析（无音轨视频自动忽略）
    try {
      await execFileAsync(
        ffmpegBin(),
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', pcmPath],
        { timeout: timeoutMs }
      );
      const raw = await fs.readFile(pcmPath);
      const count = Math.floor(raw.length / 4);
      if (count > 800) {
        const samples = new Float32Array(count);
        for (let i = 0; i < count; i += 1) {
          samples[i] = raw.readFloatLE(i * 4);
        }
        acoustic = analyzeCatPcm(samples, 16000);
      }
    } catch {
      acoustic = null;
    }

    return { frameDataUrl, acoustic };
  } finally {
    await Promise.all([
      fs.unlink(videoPath).catch(() => {}),
      fs.unlink(framePath).catch(() => {}),
      fs.unlink(pcmPath).catch(() => {})
    ]);
  }
}
