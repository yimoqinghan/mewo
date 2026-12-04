const api = require('../../services/api');
const adapter = require('../../utils/adapter');
const router = require('../../utils/router');
const { setPendingRedirect, consumePendingRedirect, clearPendingRedirect } = require('../../utils/auth-guard');
const storage = require('../../utils/storage');
const { asset } = require('../../utils/assets');

function isLocalTempUrl(url) {
  return /^(https?:\/\/tmp\/|wxfile:\/\/|ttfile:\/\/|file:\/\/)/i.test(String(url || '').trim());
}

Page({
  data: {
    step: 'auth', // 'auth' | 'profile'
    agreed: true,
    busy: false,
    error: '',
    configured: true,
    returningProfile: null,
    nickname: '',
    avatarUrl: '',
    assets: {
      cloudSoft: asset('design-webp/cloud-soft.webp'),
      homeCat: asset('design-webp/cat-home.webp'),
      brandCat: asset('brand-cat.png')
    }
  },

  onLoad(options = {}) {
    if (options && options.redirect) {
      try {
        setPendingRedirect(decodeURIComponent(options.redirect));
      } catch (e) {
        setPendingRedirect(options.redirect);
      }
    }
    const lastAccount = storage.getLastLoginAccount ? storage.getLastLoginAccount() : null;
    const savedName = String(lastAccount?.nickname || '').trim();
    const rawAvatar = String(lastAccount?.avatarUrl || '').trim();
    const usableAvatar = rawAvatar && !isLocalTempUrl(rawAvatar) ? rawAvatar : '';
    const hasReturning = Boolean(savedName);

    this.setData({
      returningProfile: hasReturning ? { nickname: savedName, avatar: usableAvatar } : null,
      nickname: savedName,
      avatarUrl: usableAvatar
    });

    api.getConfig()
      .then((config) => this.setData({ configured: config.features.wechatLogin !== false }))
      .catch(() => {});
  },

  async syncUserCityAfterLogin() {
    if (!adapter.getLocation || !api.saveUserCity) return;
    try {
      const loc = await adapter.getLocation({ type: 'gcj02' });
      if (loc && Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude))) {
        await api.saveUserCity({
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude)
        });
      }
    } catch (error) {
      // 用户未授权定位时不阻塞登录，后续仍可在喵星球内手动设置城市
    }
  },

  toggleAgreement() {
    if (!this.data.busy) this.setData({ agreed: !this.data.agreed, error: '' });
  },

  onChooseAvatar(event) {
    const avatarUrl = event.detail?.avatarUrl || '';
    if (avatarUrl) {
      this.setData({ avatarUrl });
    }
  },

  onNicknameInput(event) {
    this.setData({ nickname: String(event.detail?.value || '').slice(0, 20) });
  },

  onNicknameBlur(event) {
    const val = String(event.detail?.value || '').trim().slice(0, 20);
    if (val) this.setData({ nickname: val });
  },

  async onPhoneLogin(event) {
    if (this.data.busy) return;
    if (!this.data.agreed) return this.setData({ error: '请先阅读并同意下方账号与隐私说明' });
    const phoneCode = event.detail?.code || '';
    const errMsg = String(event.detail?.errMsg || '');
    if (!phoneCode) {
      if (/no permission|not support|quota|fail\s*$/i.test(errMsg) || !/deny|cancel/i.test(errMsg)) {
        await this.performLogin({ fallbackFromPhone: true });
        return;
      }
      this.setData({ error: '你取消了手机号授权，可点击下方「微信快捷登录」继续' });
      return;
    }
    await this.performLogin({ phoneCode });
  },

  async loginWithoutPhone() {
    if (this.data.busy) return;
    if (!this.data.agreed) return this.setData({ error: '请先阅读并同意下方账号与隐私说明' });
    await this.performLogin({});
  },

  async performLogin({ phoneCode } = {}) {
    if (!this.data.configured) return this.setData({ error: '微信登录服务尚在配置中，请稍后重试' });
    this.setData({ busy: true, error: '' });
    try {
      const loginOptions = {};
      if (phoneCode) loginOptions.phoneCode = phoneCode;

      const authData = await api.login(loginOptions);
      const user = authData?.user || {};

      // 用服务端云端资料覆盖本地缓存并更新“上次登录账号”快照
      if (user.displayName || user.avatarUrl) {
        if (storage.saveUserProfile) {
          const prev = storage.getUserProfile ? storage.getUserProfile() : {};
          storage.saveUserProfile({
            ...prev,
            nickname: user.displayName || prev.nickname || '',
            avatar: user.avatarUrl || '',
            signature: user.signature ?? prev.signature ?? ''
          });
        }
        if (storage.saveLastLoginAccount && user.displayName) {
          storage.saveLastLoginAccount({
            id: user.id || '',
            nickname: user.displayName,
            avatarUrl: user.avatarUrl || ''
          });
        }
      }

      await api.syncCats().catch(() => {});
      // 登录成功后请求一次位置授权，仅解析并保存城市信息作为猫咪的城市归属（拒绝不阻塞登录）
      this.syncUserCityAfterLogin().catch(() => {});

      // 方案三核心：服务端判定老用户直接秒进；仅新用户/资料为空才进入第 2 步完善名片
      const needsProfile = Boolean(authData?.account?.needsProfile);
      if (needsProfile) {
        this.setData({
          step: 'profile',
          nickname: user.displayName || '',
          avatarUrl: user.avatarUrl || '',
          error: ''
        });
        return;
      }

      adapter.showToast(
        user.displayName ? `欢迎回来，${user.displayName}` : '登录成功',
        'success'
      );
      await this.finishLogin();
    } catch (error) {
      this.setData({ error: error.message || error.errMsg || '登录失败，请重试' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async saveNewUserProfile() {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      const nickname = String(this.data.nickname || '').trim();
      const localAvatar = String(this.data.avatarUrl || '').trim();
      const isLocalTemp = isLocalTempUrl(localAvatar);
      const remoteAvatar = /^https?:\/\//i.test(localAvatar) && !isLocalTemp ? localAvatar : undefined;

      let avatarAssetId = '';
      if (localAvatar && !remoteAvatar && api.uploadImage) {
        const uploaded = await api.uploadImage(localAvatar, 'avatar');
        avatarAssetId = typeof uploaded === 'string' ? uploaded : (uploaded?.assetId || uploaded?.id || '');
      }

      if ((nickname || avatarAssetId || remoteAvatar) && api.updateMe) {
        const meRes = await api.updateMe({
          ...(nickname ? { displayName: nickname } : {}),
          ...(avatarAssetId ? { avatarAssetId } : remoteAvatar ? { avatarUrl: remoteAvatar } : {})
        });
        if (meRes?.user) {
          storage.setUser(meRes.user);
          if (storage.saveUserProfile) {
            storage.saveUserProfile({
              nickname: meRes.user.displayName || nickname || '',
              avatar: meRes.user.avatarUrl || ''
            });
          }
        }
      }

      adapter.showToast('名片已保存，欢迎来到言喵', 'success');
      await this.finishLogin();
    } catch (error) {
      this.setData({ error: error.message || '保存资料失败，请重试' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async skipProfileSetup() {
    if (this.data.busy) return;
    adapter.showToast('登录成功', 'success');
    await this.finishLogin();
  },

  async finishLogin() {
    const redirectUrl = consumePendingRedirect();
    if (redirectUrl) {
      if (router.isPrimaryRoute(redirectUrl)) {
        await router.switchPrimary(redirectUrl);
        return;
      }
      await router.replace(redirectUrl);
      return;
    }
    await router.backOrHome();
  },

  back() {
    clearPendingRedirect();
    router.backOrHome();
  }
});
