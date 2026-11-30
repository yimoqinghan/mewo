const api = require('../services/api');
const adapter = require('./adapter');

function isLoggedIn() {
  return Boolean(api.isLoggedIn && api.isLoggedIn());
}

function requireLogin(message = '请先授权登录后使用') {
  if (isLoggedIn()) return true;
  adapter.showToast(message);
  if (api.openLogin) {
    api.openLogin();
  } else {
    adapter.navigateTo('/pages/login/login').catch(() => {});
  }
  return false;
}

module.exports = {
  isLoggedIn,
  requireLogin
};
