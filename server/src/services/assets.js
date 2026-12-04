import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { cdnUrl, signGetUrl } from './storage/index.js';
import { createVideoStreamUrl, createVideoPosterUrl } from './video-stream.js';

const LOCAL_STORAGE_ROOT = path.resolve(process.cwd(), '.storage');

function hasLocalDevFile(objectKey) {
  if (config.isProd || !objectKey) return false;
  const full = path.resolve(LOCAL_STORAGE_ROOT, objectKey);
  if (!full.startsWith(LOCAL_STORAGE_ROOT)) return false;
  return fs.existsSync(full);
}

/**
 * 把媒体对象键批量转成可访问地址。
 * 生成结果默认私有；启用 COS_CDN_PUBLIC_MEDIA 后，所有已就绪媒体都通过
 * CDN 地址返回，由 CDN/业务侧保护策略负责访问控制。
 */
/**
 * 根据展示场景生成高清缩略图参数（原文件在 COS 上始终保持无损原图，详情/下载不传 preview）：
 * - 'card' / true：双列瀑布流、相册网格（480px 宽 + 85 质量，兼顾 iPhone 3x 屏清晰度）
 * - 'large'：单列大图卡片如爱心领养、互助公告（900px 宽 + 85 质量）
 * - 'gif-poster'：GIF 静态首帧封面（480px JPG 约 15KB，用于列表首屏秒开）
 */
export function imagePreviewQuery(mime, objectKey = '', mode = 'card') {
  const m = String(mime || '').toLowerCase();
  if (!m.startsWith('image/')) return null;
  const isGif = m === 'image/gif' || /\.gif$/i.test(String(objectKey || ''));
  if (mode === 'gif-poster') {
    if (!isGif) return null;
    return { 'imageMogr2/thumbnail/480x/format/jpg/quality/82': '' };
  }
  if (isGif) {
    // 列表页直接返回已清洗过的标准 GIF89a 原流（不走 COS cgif 重编码，避免破坏 iOS 列表播放）
    return null;
  }
  const width = mode === 'large' ? 900 : 480;
  // 保留 PNG 透明通道（贴纸等透明底素材不转 JPG）
  if (m === 'image/png' || /\.png$/i.test(String(objectKey || ''))) {
    return { [`imageMogr2/thumbnail/${width}x/`]: '' };
  }
  return { [`imageMogr2/thumbnail/${width}x/quality/85`]: '' };
}

export async function resolveAssetUrls(assetIds = [], options = {}) {
  const ids = [...new Set(assetIds.filter(Boolean))];
  if (!ids.length) return new Map();

  const result = await query(
    `select id, object_key, mime, visibility, status from asset where id = any($1::uuid[])`,
    [ids]
  );

  const map = new Map();
  await Promise.all(
    result.rows.map(async (row) => {
      if (row.status !== 'ready') {
        map.set(row.id, null);
        return;
      }
      // 开发环境兼容：历史本地生成的媒体文件若存在于 .storage/，优先走 /dev-storage 读取，避免 COS 404
      if (hasLocalDevFile(row.object_key)) {
        map.set(row.id, `/dev-storage/${row.object_key}`);
        return;
      }
      // 用户媒体统一保持私有，必须使用带时效的 COS 签名地址。
      // CDN 的 /u/ 路径当前没有配置私有桶回源授权，直接返回 CDN URL 会得到 403；
      // CDN 只用于 server/modules/assets/routes.js 中的公开 static/ 品牌素材。
      const isUserMedia = row.object_key.startsWith('u/');
      const isStaticAsset = row.object_key.startsWith('static/');
      if ((config.cos.cdnPublicMedia || isStaticAsset) && !isUserMedia) {
        const url = cdnUrl(row.object_key);
        if (url) {
          map.set(row.id, url);
          return;
        }
        if (isStaticAsset) {
          const rel = row.object_key.slice('static/'.length);
          map.set(row.id, `${config.publicBaseUrl.replace(/\/$/, '')}/assets/${rel}`);
          return;
        }
      }
      try {
        const previewMode = options.preview === true ? 'card' : (options.preview || '');
        const query = previewMode ? imagePreviewQuery(row.mime, row.object_key, previewMode) : null;
        map.set(row.id, await signGetUrl(row.object_key, config.cos.signTtl, query));
      } catch {
        map.set(row.id, null);
      }
    })
  );
  return map;
}

export function assetRef(assetId, url) {
  if (!assetId) return null;
  return { assetId, url: url || null };
}

/** 批量解析 GIF 动图对应的轻量 H.264 预览 MP4 地址（专供 iOS 硬件解码流畅播放） */
export async function resolvePreviewVideoUrls(assetIds = []) {
  const ids = [...new Set(assetIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const result = await query(
    `select id, preview_mp4_key from asset where id = any($1::uuid[]) and status = 'ready' and preview_mp4_key is not null`,
    [ids]
  );
  const map = new Map();
  await Promise.all(
    result.rows.map(async (row) => {
      if (!row.preview_mp4_key) return;
      try {
        map.set(row.id, await signGetUrl(row.preview_mp4_key, config.cos.signTtl));
      } catch {
        map.set(row.id, null);
      }
    })
  );
  return map;
}

/**
 * 解析用户头像地址：
 * - 若数据库存的是 COS 对象键（u/...），动态生成短时签名 URL（本地开发优先 .storage/）
 * - 若是历史外链（https://...），直接透传
 */
export function isLocalTempMediaUrl(raw) {
  const val = String(raw || '').trim();
  return /^(https?:\/\/tmp\/|wxfile:\/\/|ttfile:\/\/|file:\/\/)/i.test(val);
}

/**
 * 若前端回传了 COS 临时签名 URL（含过期 q-sign-time），提取出纯对象键 u/...，
 * 避免过期签名 URL 被写入数据库或在读取时透传导致 403。
 */
export function normalizeAvatarStorageValue(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  const cosMatch = val.match(/^https?:\/\/[^/]+\.(?:myqcloud\.com|missmeow\.net)\/(u\/[^?#]+)/i);
  if (cosMatch && cosMatch[1]) {
    try {
      return decodeURIComponent(cosMatch[1]);
    } catch {
      return cosMatch[1];
    }
  }
  return val;
}

export async function resolveUserAvatarUrl(raw) {
  const val = normalizeAvatarStorageValue(raw);
  if (!val || isLocalTempMediaUrl(val)) return null;
  if (val.startsWith('u/')) {
    if (hasLocalDevFile(val)) return `/dev-storage/${val}`;
    try {
      return await signGetUrl(val, config.cos.signTtl, { 'imageMogr2/thumbnail/240x/': '' });
    } catch {
      return null;
    }
  }
  if (val.startsWith('static/')) {
    const url = cdnUrl(val);
    if (url) return url;
    const rel = val.slice('static/'.length);
    return `${config.publicBaseUrl.replace(/\/$/, '')}/assets/${rel}`;
  }
  if (/^https?:\/\//i.test(val) || val.startsWith('/dev-storage/')) return val;
  return null;
}

/**
 * 视频同时返回三种能力：
 * - url：可直接下载/保存/分享的 MP4
 * - downloadUrl：带附件响应头的 MP4 下载地址
 * - hlsUrl：全屏播放器使用的 m3u8 地址
 */
export async function resolveVideoAssetRefs(assetIds = []) {
  const ids = [...new Set(assetIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const result = await query(
    `select a.id, a.object_key, a.mime, a.status, v.asset_id as hls_asset_id
     from asset a
     left join video_variant v on v.asset_id = a.id and v.format = 'hls' and v.status = 'ready'
     where a.id = any($1::uuid[])`,
    [ids]
  );
  const map = new Map();
  await Promise.all(result.rows.map(async (row) => {
    if (row.status !== 'ready' || row.mime !== 'video/mp4') {
      map.set(row.id, null);
      return;
    }
    try {
      const url = await signGetUrl(row.object_key, config.cos.signTtl);
      const downloadUrl = await signGetUrl(row.object_key, config.cos.signTtl, {
        'response-content-disposition': 'attachment; filename="yanmiao-video.mp4"'
      });
      map.set(row.id, {
        assetId: row.id,
        mime: row.mime,
        url,
        downloadUrl,
        posterUrl: createVideoPosterUrl(row.id),
        hlsUrl: row.hls_asset_id ? createVideoStreamUrl(row.id) : null
      });
    } catch {
      map.set(row.id, null);
    }
  }));
  return map;
}
