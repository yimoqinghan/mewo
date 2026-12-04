/**
 * 全局统一路由调度器
 * - 统一一级页（首页 / 喵广场 / 喵作 / 我的）切换策略，禁止业务页混用 reLaunch
 * - 二级页跳转自动做栈深保护（栈深 >= 8 自动降级 redirectTo，避免撞上微信 10 层页面栈上限）
 * - 自动检测同路径同参数环形跳转，优先 navigateBack 复用栈内既有页面
 * - 提供统一的 isRootPage / backOrHome / goHome 供导航栏与分享落地页兜底
 */
const adapter = require('./adapter');

const PRIMARY_TABS = {
  home: '/pages/index/index',
  plaza: '/subpackages/community/plaza/plaza',
  works: '/subpackages/creation/works/works',
  mine: '/pages/mine/mine'
};

const PRIMARY_ROUTE_SET = new Set(Object.values(PRIMARY_TABS).map((p) => p.replace(/^\//, '')));
const MAX_SAFE_STACK_DEPTH = 8;

let _switchingPrimary = false;
let _switchingTimer = null;

function getStack() {
  try {
    return typeof getCurrentPages === 'function' ? (getCurrentPages() || []) : [];
  } catch (error) {
    return [];
  }
}

function splitUrl(rawUrl = '') {
  const resolved = String(adapter.resolveRouteUrl ? adapter.resolveRouteUrl(rawUrl) : rawUrl).trim();
  if (!resolved) return { fullUrl: '', path: '', query: '' };
  const normalized = resolved.startsWith('/') ? resolved : `/${resolved}`;
  const qIndex = normalized.indexOf('?');
  const path = (qIndex >= 0 ? normalized.slice(0, qIndex) : normalized).replace(/^\//, '');
  const query = qIndex >= 0 ? normalized.slice(qIndex + 1) : '';
  return { fullUrl: normalized, path, query };
}

function serializeOptions(options = {}) {
  if (!options || typeof options !== 'object') return '';
  const keys = Object.keys(options).filter((k) => options[k] !== undefined && options[k] !== null && options[k] !== '').sort();
  return keys.map((k) => `${k}=${encodeURIComponent(String(options[k]))}`).join('&');
}

function normalizeQueryString(query = '') {
  if (!query) return '';
  const pairs = String(query)
    .split('&')
    .filter(Boolean)
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx < 0) return [part, ''];
      return [part.slice(0, idx), part.slice(idx + 1)];
    })
    .filter(([k]) => Boolean(k))
    .sort((a, b) => a[0].localeCompare(b[0]));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

function isPrimaryRoute(urlOrKey = '') {
  if (!urlOrKey) return false;
  if (PRIMARY_TABS[urlOrKey]) return true;
  const { path } = splitUrl(urlOrKey);
  return PRIMARY_ROUTE_SET.has(path);
}

function isRootPage() {
  return getStack().length <= 1;
}

function getCurrentUrl() {
  const stack = getStack();
  const top = stack[stack.length - 1];
  if (!top || !top.route) return PRIMARY_TABS.home;
  const qs = serializeOptions(top.options);
  return qs ? `/${top.route}?${qs}` : `/${top.route}`;
}

function releasePrimaryLock() {
  if (_switchingTimer) {
    clearTimeout(_switchingTimer);
    _switchingTimer = null;
  }
  _switchingPrimary = false;
}

/**
 * 切换四大一级主页面（首页 / 喵广场 / 喵作 / 我的）
 * 默认使用 redirectTo，失败时才兜底 reLaunch，避免整栈销毁闪白。
 */
function switchPrimary(targetOrKey) {
  const rawUrl = PRIMARY_TABS[targetOrKey] || targetOrKey;
  const { fullUrl, path } = splitUrl(rawUrl);
  if (!fullUrl) return Promise.resolve();

  const stack = getStack();
  const top = stack[stack.length - 1];
  if (top && top.route === path && stack.length === 1) {
    return Promise.resolve();
  }

  if (_switchingPrimary) return Promise.resolve();
  _switchingPrimary = true;
  _switchingTimer = setTimeout(releasePrimaryLock, 1200);

  return adapter.redirectTo(fullUrl)
    .catch(() => adapter.reLaunch(fullUrl).catch(() => {}))
    .finally(releasePrimaryLock);
}

/**
 * 统一二级页压栈跳转：
 * 1. 目标为一级主页面且无参数时，自动走 switchPrimary，防止环形压栈；
 * 2. 若页面栈中已存在完全相同的页面（同路径 + 同参数，或显式 matchPathOnly），直接 navigateBack 复用；
 * 3. 若页面栈深度已达 MAX_SAFE_STACK_DEPTH (8)，自动降级为 redirectTo，防止触发微信 10 层上限。
 */
function push(url, options = {}) {
  const { fullUrl, path, query } = splitUrl(url);
  if (!fullUrl) return Promise.resolve();

  const {
    reuseExisting = true,
    matchPathOnly = false,
    ...navOptions
  } = options || {};

  if (PRIMARY_ROUTE_SET.has(path) && !query) {
    return switchPrimary(fullUrl);
  }

  const stack = getStack();
  const targetQueryNorm = normalizeQueryString(query);

  if (reuseExisting && stack.length > 0) {
    const top = stack[stack.length - 1];
    if (top && top.route === path) {
      const topQueryNorm = normalizeQueryString(serializeOptions(top.options));
      if (matchPathOnly || topQueryNorm === targetQueryNorm) {
        return Promise.resolve();
      }
    }

    for (let i = stack.length - 2; i >= 0; i -= 1) {
      const page = stack[i];
      if (!page || page.route !== path) continue;
      const pageQueryNorm = normalizeQueryString(serializeOptions(page.options));
      if (matchPathOnly || pageQueryNorm === targetQueryNorm) {
        const delta = stack.length - 1 - i;
        return adapter.navigateBack({ delta, ...navOptions })
          .catch(() => adapter.redirectTo(fullUrl, navOptions).catch(() => {}));
      }
    }
  }

  if (stack.length >= MAX_SAFE_STACK_DEPTH) {
    return adapter.redirectTo(fullUrl, navOptions)
      .catch(() => adapter.reLaunch(fullUrl).catch(() => {}));
  }

  return adapter.navigateTo(fullUrl, navOptions)
    .catch(() => adapter.redirectTo(fullUrl, navOptions).catch(() => {}));
}

function replace(url, options = {}) {
  const { fullUrl } = splitUrl(url);
  if (!fullUrl) return Promise.resolve();
  return adapter.redirectTo(fullUrl, options)
    .catch(() => adapter.reLaunch(fullUrl).catch(() => {}));
}

/**
 * 统一返回：栈深 > 1 时正常返回上一页；栈深 === 1（如分享卡片直接落地）时回首页或指定兜底页。
 */
function backOrHome(options = {}) {
  const {
    fallbackUrl = PRIMARY_TABS.home,
    delta = 1,
    ...navOptions
  } = options || {};

  const stack = getStack();
  if (stack.length > 1) {
    return adapter.navigateBack({ delta, ...navOptions })
      .catch(() => switchPrimary(fallbackUrl));
  }
  return switchPrimary(fallbackUrl);
}

function goHome() {
  return switchPrimary(PRIMARY_TABS.home);
}

module.exports = {
  PRIMARY_TABS,
  MAX_SAFE_STACK_DEPTH,
  getStack,
  isRootPage,
  isPrimaryRoute,
  getCurrentUrl,
  switchPrimary,
  push,
  replace,
  backOrHome,
  goHome
};
