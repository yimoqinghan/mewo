import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';

/**
 * 将 GIF 动图无感转为极轻量 H.264 MP4（~30~60KB，yuv420p + faststart），
 * 专供 iOS 微信端 <video autoplay loop muted> 硬件解码流畅播放；
 * 原始 .gif 仍保留用于下载相册与微信分享。
 */
export async function convertGifToPreviewMp4(gifBuffer) {
  if (!Buffer.isBuffer(gifBuffer) || gifBuffer.length < 32) return null;
  const tmpId = crypto.randomUUID();
  const inPath = path.join(os.tmpdir(), `ym-gif-${tmpId}.gif`);
  const outPath = path.join(os.tmpdir(), `ym-gif-${tmpId}.mp4`);
  try {
    await fs.writeFile(inPath, gifBuffer);
    const runEncode = async (codecArgs) => {
      await execFileAsync(
        FFMPEG_BIN,
        [
          '-y',
          '-i', inPath,
          '-movflags', '+faststart',
          '-pix_fmt', 'yuv420p',
          ...codecArgs,
          '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-an',
          outPath
        ],
        { timeout: 30000 }
      );
    };
    try {
      await runEncode(['-c:v', 'libopenh264', '-b:v', '480k']);
    } catch {
      await runEncode(['-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.0', '-crf', '24']);
    }
    const mp4Buffer = await fs.readFile(outPath);
    return mp4Buffer.length > 0 ? mp4Buffer : null;
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }
}
