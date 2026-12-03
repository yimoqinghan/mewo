const env = require('./config/env');
const adapter = require('./utils/adapter');
const sound = require('./utils/sound');
const api = require('./services/api');

App({
  globalData: { brandName: '言喵', slogan: '和猫一起，把日子过得可爱一点。', currentCatId: '', cloudEnabled: false },
  onLaunch() {
    const cloudEnabled = Boolean(env.useCloud && adapter.initCloud(env.cloudEnvId));
    this.globalData.cloudEnabled = cloudEnabled;
    if (api.isLoggedIn() && api.ensureLogin) {
      api.ensureLogin().catch(() => {});
    }
    // 延迟预热交互音效，避免冷启动首帧抢占主线程与网络并发
    setTimeout(() => sound.warmup(), 800);
  }
});
