import crypto from 'node:crypto';
import COS from 'cos-nodejs-sdk-v5';
import { config } from '../config.js';
import { errors } from '../lib/errors.js';

let client = null;

function getClient() {
  if (!config.cos.enabled) {
    throw errors.unsupported('未配置 COS，无法读写媒体文件');
  }
  if (!client) {
    client = new COS({ SecretId: config.cos.secretId, SecretKey: config.cos.secretKey });
  }
  return client;
}

function commonParams(extra = {}) {
  return {
    Bucket: config.cos.bucket,
    Region: config.cos.region,
    ...extra
  };
}

/**
 * 客户端直传的预签名 PUT 地址。
 * 这样图片不经过 2C2G 的服务器，既省带宽（月流量只有 200GB），
 * 也避免 Node 进程做大文件转发。
 */
export function signPutUrl({ objectKey, contentType, expires = config.cos.signTtl }) {
  return new Promise((resolve, reject) => {
    getClient().getObjectUrl(
      commonParams({
        Key: objectKey,
        Method: 'PUT',
        Sign: true,
        Expires: expires,
        Headers: { 'Content-Type': contentType }
      }),
      (error, data) => {
        if (error) return reject(errors.upstream(`COS 签名失败：${error.message}`));
        resolve(data.Url);
      }
    );
  });
}

/**
 * 私有桶的临时读取地址。COS 返回的是 http，小程序要求 https，
 * 这里统一强制改写协议，避免真机上图片加载失败。
 */
export function cdnUrl(objectKey) {
  if (!config.cos.cdnDomain) return null;
  return `${config.cos.cdnDomain.replace(/\/$/, '')}/${objectKey}`;
}

// 签名 URL 时间窗缓存：同一 30 分钟窗口内为同一对象 + 同一处理参数返回完全一致的签名 URL，
// 使客户端（微信磁盘/内存缓存）在切 Tab、返回页面时直接命中缓存，避免反复重新下载。
const SIGN_BUCKET_SECONDS = 1800; // 30 分钟稳定窗口
const MIN_CACHED_SIGN_TTL = 7200; // 至少 2 小时有效，确保跨窗后旧 URL 仍有 >= 90 分钟余量
const MAX_SIGN_CACHE_SIZE = 4000;
const signedUrlCache = new Map();

function canonicalQueryKey(query) {
  if (!query || typeof query !== 'object') return '';
  return Object.keys(query)
    .sort()
    .map((k) => `${k}=${query[k] ?? ''}`)
    .join('&');
}

export function signGetUrl(objectKey, expires = config.cos.signTtl, query = null) {
  const effectiveExpires = Math.max(Number(expires) || config.cos.signTtl || 3600, MIN_CACHED_SIGN_TTL);
  const bucket = Math.floor(Date.now() / 1000 / SIGN_BUCKET_SECONDS);
  const cacheKey = `${bucket}|${objectKey}|${canonicalQueryKey(query)}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve, reject) => {
    getClient().getObjectUrl(
      commonParams({
        Key: objectKey,
        Sign: true,
        Expires: effectiveExpires,
        ...(query ? { Query: query } : {})
      }),
      (error, data) => {
        if (error) return reject(errors.upstream(`COS 签名失败：${error.message}`));
        const url = data.Url.replace(/^http:\/\//, 'https://');
        if (signedUrlCache.size >= MAX_SIGN_CACHE_SIZE) {
          // 清理最旧的一批缓存，避免常驻内存膨胀
          const prefix = `${bucket}|`;
          for (const key of signedUrlCache.keys()) {
            if (!key.startsWith(prefix) || signedUrlCache.size > MAX_SIGN_CACHE_SIZE * 0.75) {
              signedUrlCache.delete(key);
            }
            if (signedUrlCache.size <= MAX_SIGN_CACHE_SIZE * 0.75) break;
          }
        }
        signedUrlCache.set(cacheKey, url);
        resolve(url);
      }
    );
  });
}

export async function putObject({ objectKey, buffer, contentType }) {
  return new Promise((resolve, reject) => {
    getClient().putObject(
      commonParams({ Key: objectKey, Body: buffer, ContentType: contentType }),
      (error, data) => {
        if (error) return reject(errors.upstream(`COS 上传失败：${error.message}`));
        resolve(data);
      }
    );
  });
}

export async function headObject(objectKey) {
  return new Promise((resolve, reject) => {
    getClient().headObject(commonParams({ Key: objectKey }), (error, data) => {
      if (error) return reject(error);
      resolve(data);
    });
  });
}

export async function deleteObject(objectKey) {
  return new Promise((resolve, reject) => {
    getClient().deleteObject(commonParams({ Key: objectKey }), (error, data) => {
      if (error) return reject(errors.upstream(`COS 删除失败：${error.message}`));
      resolve(data);
    });
  });
}
