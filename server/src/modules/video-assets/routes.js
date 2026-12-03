import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../../config.js';
import { query } from '../../db/pool.js';
import { signGetUrl } from '../../services/storage/index.js';
import { verifyVideoStreamToken } from '../../services/video-stream.js';

const execFileAsync = promisify(execFile);
const POSTER_CACHE_DIR = path.join(os.tmpdir(), 'yanmiao-video-posters');
const posterInFlight = new Map();

async function buildVideoPosterJpeg(assetId, objectKey) {
  const safeId = String(assetId || '').replace(/[^a-z0-9-]/gi, '');
  if (!safeId) throw new Error('无效视频 ID');
  await fs.mkdir(POSTER_CACHE_DIR, { recursive: true });
  const cachePath = path.join(POSTER_CACHE_DIR, `${safeId}.jpg`);

  try {
    const cached = await fs.readFile(cachePath);
    if (cached.length > 200) return cached;
  } catch {
    // 未命中缓存，继续抽第一帧
  }

  if (posterInFlight.has(safeId)) return posterInFlight.get(safeId);

  const task = (async () => {
    const signedUrl = await signGetUrl(objectKey, 300);
    const ffmpegBin = config.ai?.video?.hls?.ffmpegPath || 'ffmpeg';
    const tmpPath = `${cachePath}.${Date.now()}.tmp`;
    try {
      await execFileAsync(
        ffmpegBin,
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', signedUrl, '-frames:v', '1', '-vf', 'scale=min(540\\,iw):-2', '-q:v', '4', '-f', 'image2', tmpPath],
        { timeout: 15000 }
      );
      await fs.rename(tmpPath, cachePath);
      return await fs.readFile(cachePath);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  })().finally(() => {
    posterInFlight.delete(safeId);
  });

  posterInFlight.set(safeId, task);
  return task;
}

/**
 * 给小程序 video 组件返回短时有效的 HLS 播放清单与真实首帧封面图。
 * m3u8 中的每个 ts 都单独签名，避免私有 COS 只签名清单而切片 403。
 */
export default async function videoAssetRoutes(app) {
  app.get('/:assetId/poster.jpg', async (request, reply) => {
    const { assetId } = request.params;
    const { expires, token } = request.query || {};
    if (!verifyVideoStreamToken(assetId, expires, token)) {
      return reply.code(403).send({ ok: false, error: { code: 'STREAM_EXPIRED', message: '视频封面链接已过期' } });
    }
    const result = await query(
      `select id, object_key, mime, status from asset where id = $1 and status = 'ready' and mime = 'video/mp4'`,
      [assetId]
    );
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ ok: false, error: { code: 'NOT_FOUND', message: '视频不存在' } });

    try {
      const jpeg = await buildVideoPosterJpeg(row.id, row.object_key);
      return reply
        .type('image/jpeg')
        .header('cache-control', 'private, max-age=86400')
        .send(jpeg);
    } catch (err) {
      request.log.warn({ err, assetId }, '提取视频第一帧封面失败');
      return reply.code(404).send({ ok: false, error: { code: 'POSTER_FAILED', message: '封面提取失败' } });
    }
  });

  app.get('/:assetId/stream.m3u8', async (request, reply) => {
    const { assetId } = request.params;
    const { expires, token } = request.query || {};
    if (!verifyVideoStreamToken(assetId, expires, token)) {
      return reply.code(403).send({ ok: false, error: { code: 'STREAM_EXPIRED', message: '视频播放链接已过期，请重新打开' } });
    }

    const result = await query(
      `select a.id, a.status, a.mime, v.playlist, v.segment_object_keys
       from asset a
       join video_variant v on v.asset_id = a.id and v.format = 'hls' and v.status = 'ready'
       where a.id = $1 and a.status = 'ready' and a.mime = 'video/mp4'`,
      [assetId]
    );
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ ok: false, error: { code: 'NOT_FOUND', message: '视频切片不存在' } });

    const keys = Array.isArray(row.segment_object_keys) ? row.segment_object_keys : [];
    const ttl = Math.max(60, Math.min(900, Number(expires) - Math.floor(Date.now() / 1000)));
    const lines = String(row.playlist || '').split(/\r?\n/);
    let segmentIndex = 0;
    const rewritten = [];
    for (const line of lines) {
      if (line && !line.startsWith('#') && /\.ts(?:\?|$)/i.test(line)) {
        const objectKey = keys[segmentIndex++];
        rewritten.push(objectKey ? await signGetUrl(objectKey, ttl) : line);
      } else {
        rewritten.push(line);
      }
    }

    return reply
      .type('application/vnd.apple.mpegurl')
      .header('cache-control', 'private, max-age=30')
      .send(rewritten.join('\n'));
  });
}
