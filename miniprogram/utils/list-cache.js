/**
 * 轻量内存级列表 SWR 缓存（按页面 + Tab/筛选键分桶）
 * - 切 Tab 或从详情返回列表时 0ms 瞬时恢复，不清空闪白、不重复请求
 * - 超过 TTL 或发生发布/删除/下拉刷新时自动失效，并通过 dirtyPrefixes 通知列表页下次 onShow 静默刷新
 */
const DEFAULT_TTL_MS = 60 * 1000;
const store = new Map();
const dirtyPrefixes = new Set();

function get(key, ttlMs = DEFAULT_TTL_MS) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ttlMs) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function set(key, value) {
  store.set(key, { value, ts: Date.now() });
}

function invalidate(key) {
  store.delete(key);
}

function invalidatePrefix(prefix) {
  for (const key of store.keys()) {
    if (String(key).startsWith(prefix)) {
      store.delete(key);
    }
  }
}

function markDirty(prefix) {
  if (!prefix) return;
  dirtyPrefixes.add(String(prefix));
  invalidatePrefix(prefix);
}

function consumeDirty(prefix) {
  const key = String(prefix || '');
  if (!key || !dirtyPrefixes.has(key)) return false;
  dirtyPrefixes.delete(key);
  return true;
}

module.exports = {
  get,
  set,
  invalidate,
  invalidatePrefix,
  markDirty,
  consumeDirty
};
