/**
 * 苹果风极轻量界面点击纯音效引擎
 * - 3 个极轻 WAV（tap / soft / pop，合计 < 8KB），启动后自动预缓存到本地临时文件，实现 <10ms 低延迟
 * - 每种音效使用双实例 InnerAudioContext 轮播池，连续快速点击不截断、不卡顿
 * - 强制 obeyMuteSwitch = true，严格遵守 iPhone 硬件静音键
 * - 支持在「我的」页随时开启/关闭（默认开启）
 */
const adapter = require('./adapter');
const { asset } = require('./assets');

const STORAGE_KEY = 'yanmiao_ui_sound_enabled';
const MIN_GAP_MS = 38;

const SOUND_CONFIG = {
  tap: { path: 'audio/tap.wav', volume: 0.72 },
  soft: { path: 'audio/soft.wav', volume: 0.58 },
  pop: { path: 'audio/pop.wav', volume: 0.68 }
};

const localPaths = {};
const downloading = {};
const pools = {};
const cursors = {};
let lastPlayedAt = 0;
let cachedEnabled = null;

function isEnabled() {
  if (cachedEnabled === null) {
    const stored = adapter.storageGet(STORAGE_KEY, true);
    cachedEnabled = stored !== false && stored !== 'false';
  }
  return cachedEnabled;
}

function setEnabled(enabled) {
  cachedEnabled = Boolean(enabled);
  adapter.storageSet(STORAGE_KEY, cachedEnabled);
  if (cachedEnabled) {
    warmup();
    play('tap');
  }
  return cachedEnabled;
}

function getRemoteUrl(name) {
  const cfg = SOUND_CONFIG[name];
  return cfg ? asset(cfg.path) : '';
}

function cacheOne(name) {
  if (localPaths[name] || downloading[name]) return;
  const url = getRemoteUrl(name);
  if (!url) return;
  downloading[name] = true;
  adapter.downloadFile(url, { extension: 'wav' })
    .then((tempPath) => {
      if (tempPath) {
        localPaths[name] = tempPath;
        // 若实例已创建，提前绑定本地路径，下次点击真正 0 延迟
        const pool = pools[name];
        if (Array.isArray(pool)) {
          pool.forEach((slot) => {
            if (slot && slot.src !== tempPath) {
              slot.src = tempPath;
              slot.ctx.src = tempPath;
            }
          });
        }
      }
    })
    .catch(() => {})
    .finally(() => {
      downloading[name] = false;
    });
}

function warmup() {
  if (!isEnabled()) return;
  Object.keys(SOUND_CONFIG).forEach((name) => cacheOne(name));
}

function ensurePool(name) {
  if (pools[name]) return pools[name];
  const cfg = SOUND_CONFIG[name];
  if (!cfg) return null;
  const list = [];
  for (let i = 0; i < 2; i += 1) {
    const ctx = adapter.createInnerAudioContext && adapter.createInnerAudioContext();
    if (!ctx) break;
    try {
      ctx.obeyMuteSwitch = true;
      ctx.autoplay = false;
      ctx.loop = false;
      ctx.volume = cfg.volume;
    } catch {}
    list.push({ ctx, src: '' });
  }
  pools[name] = list;
  cursors[name] = 0;
  return list;
}

function play(name = 'tap') {
  if (!isEnabled()) return;
  const now = Date.now();
  if (now - lastPlayedAt < MIN_GAP_MS) return;
  lastPlayedAt = now;

  if (!SOUND_CONFIG[name]) return;
  if (!localPaths[name]) cacheOne(name);

  const pool = ensurePool(name);
  if (!pool || !pool.length) return;

  const idx = (cursors[name] || 0) % pool.length;
  cursors[name] = (idx + 1) % pool.length;
  const slot = pool[idx];
  const targetSrc = localPaths[name] || getRemoteUrl(name);
  if (!targetSrc) return;

  try {
    if (slot.src !== targetSrc) {
      slot.src = targetSrc;
      slot.ctx.src = targetSrc;
    } else {
      try { slot.ctx.stop(); } catch {}
    }
    slot.ctx.play();
  } catch {
    // 静默忽略音频异常，永不阻塞界面交互
  }
}

module.exports = {
  warmup,
  isEnabled,
  setEnabled,
  play,
  tap: () => play('tap'),
  soft: () => play('soft'),
  pop: () => play('pop')
};
