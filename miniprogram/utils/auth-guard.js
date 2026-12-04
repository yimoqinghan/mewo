const api = require('../services/api');
const adapter = require('./adapter');
const router = require('./router');

let _pendingRedirectUrl = '';

function isLoggedIn() {
  return Boolean(api.isLoggedIn && api.isLoggedIn());
}

function setPendingRedirect(url = '') {
  const clean = String(url || '').trim();
  _pendingRedirectUrl = clean;
}

function consumePendingRedirect() {
  const url = _pendingRedirectUrl;
  _pendingRedirectUrl = '';
  return url;
}

function clearPendingRedirect() {
  _pendingRedirectUrl = '';
}

function openLogin(redirectUrl = '') {
  if (redirectUrl) {
    setPendingRedirect(redirectUrl);
  }
  const query = redirectUrl ? `?redirect=${encodeURIComponent(redirectUrl)}` : '';
  return router.push(`/pages/login/login${query}`, { matchPathOnly: true });
}

/**
 * 统一登录拦截守卫
 * 支持两种调用形式：
 * - requireLogin('请先登录后使用', { redirectUrl: '/subpackages/...' })
 * - requireLogin({ toastText: '请先登录后使用', redirectUrl: '/subpackages/...' })
 */
function requireLogin(messageOrOptions = '请先授权登录后使用', maybeOptions = {}) {
  if (isLoggedIn()) return true;

  let message = '请先授权登录后使用';
  let redirectUrl = '';

  if (typeof messageOrOptions === 'string') {
    message = messageOrOptions || message;
    redirectUrl = String(maybeOptions?.redirectUrl || '').trim();
  } else if (messageOrOptions && typeof messageOrOptions === 'object') {
    message = String(messageOrOptions.toastText || messageOrOptions.message || message);
    redirectUrl = String(messageOrOptions.redirectUrl || maybeOptions?.redirectUrl || '').trim();
  }

  adapter.showToast(message);
  openLogin(redirectUrl);
  return false;
}

module.exports = {
  isLoggedIn,
  requireLogin,
  openLogin,
  setPendingRedirect,
  consumePendingRedirect,
  clearPendingRedirect
};
