/**
 * 清洗上游 AI 模型注入的非标准 C2PA_GIF 扩展块：
 * 部分上游模型会在 GIF89a 调色板（偏移 781）与 NETSCAPE2.0 循环头之间插入 ~23KB 的 C2PA_GIF 凭证块，
 * 且内部包含 0x00 字节，导致 Apple iOS ImageIO / WebKit 严格解析器中止多帧解码（真机静态首帧）。
 * 本函数无损剥离该非标准扩展块，把 NETSCAPE2.0 归位到标准偏移，不重新编码、0 画质损失。
 */
const C2PA_PREFIX = Buffer.from([0x21, 0xff, 0x0b, 0x43, 0x32, 0x50, 0x41, 0x5f, 0x47, 0x49, 0x46]); // !ÿ\x0bC2PA_GIF
const NETSCAPE_BLOCK = Buffer.from([
  0x21, 0xff, 0x0b,
  0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30
]); // !ÿ\x0bNETSCAPE2.0
const GCE_PREFIX = Buffer.from([0x21, 0xf9, 0x04]);

export function sanitizeGifForIos(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32) return buffer;
  const header = buffer.subarray(0, 6).toString('ascii');
  if (header !== 'GIF89a' && header !== 'GIF87a') return buffer;

  const packed = buffer[10];
  const hasGct = (packed & 0x80) !== 0;
  const gctSize = hasGct ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
  const gctEnd = 13 + gctSize;
  if (gctEnd >= buffer.length) return buffer;

  // 若调色板后直接是 C2PA_GIF（或 NETSCAPE2.0 被推后了超过 64 字节）
  const startsWithC2pa = buffer.subarray(gctEnd, gctEnd + C2PA_PREFIX.length).equals(C2PA_PREFIX);
  const netStart = buffer.indexOf(NETSCAPE_BLOCK, gctEnd);
  if (!startsWithC2pa && !(netStart > gctEnd + 64)) {
    return buffer;
  }

  let resumeAt = netStart;
  if (resumeAt < 0) {
    resumeAt = buffer.indexOf(GCE_PREFIX, gctEnd);
  }
  if (resumeAt <= gctEnd) return buffer;

  return Buffer.concat([buffer.subarray(0, gctEnd), buffer.subarray(resumeAt)]);
}
