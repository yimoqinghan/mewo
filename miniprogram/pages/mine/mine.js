const api = require('../../services/api');
const storage = require('../../utils/storage');
const adapter = require('../../utils/adapter');
const router = require('../../utils/router');
const sound = require('../../utils/sound');
const { isLoggedIn, requireLogin } = require('../../utils/auth-guard');
const { asset } = require('../../utils/assets');
const { decorateCat } = require('../../utils/cat-profile');
const { getActiveCats, getPreferredCurrentCatId } = require('../../utils/cat-archive');

function formatMineCat(cat) {
  const decorated = decorateCat(cat);
  const displayVisual = decorated.avatar3d || decorated.avatar;
  const is3dVisual = Boolean(
    decorated.avatar3d ||
    String(displayVisual || '').includes('cat-home-cool-stand') ||
    !decorated.photos ||
    !decorated.photos.length
  );
  return { ...decorated, displayVisual, is3dVisual };
}

const PROFILE_CITY_REGIONS = {
  上海: ['上海市', '上海市'],
  北京: ['北京市', '北京市'],
  深圳: ['广东省', '深圳市'],
  广州: ['广东省', '广州市'],
  杭州: ['浙江省', '杭州市'],
  成都: ['四川省', '成都市'],
  南京: ['江苏省', '南京市'],
  武汉: ['湖北省', '武汉市'],
  西安: ['陕西省', '西安市']
};

Page({
  data: {
    user: null,
    userProfile: {
      nickname: '',
      avatar: '',
      signature: '',
      city: ''
    },
    showProfileEditor: false,
    showSettingsSheet: false,
    editProfile: {
      nickname: '',
      avatar: '',
      signature: '',
      city: ''
    },
    regionPickerValue: ['上海市', '上海市'],
    hotCities: ['上海', '北京', '深圳', '广州', '杭州', '成都', '南京', '武汉'],
    locatingCity: false,
    loggedIn: isLoggedIn(),
    soundEnabled: sound.isEnabled(),
    coinIcon: asset('welfare/cat-coin.webp'),
    defaultCatAvatar: asset('design-webp/cat-home.webp'),
    welfare: { coins: 0, streak: 0, checkedIn: false },
    bondSummary: { acceptedCount: 0, incomingCount: 0 },
    allBonds: [],
    incomingBonds: [],
    currentCatBonds: [],
    currentCatIncomingCount: 0,
    cats: [],
    activeCatIndex: 0,
    currentCatId: '',
    currentCat: null,
    deletingCatId: '',
    stats: {
      worksCount: 0,
      photosCount: 0
    },
    sections: [
      { key: 'privacy', title: '隐私与素材', desc: '照片、声音和家庭空间默认私密' },
      { key: 'works', title: '生成记录', desc: '查看你的创作与额度使用情况' },
      { key: 'about', title: '关于言喵', desc: '和猫一起，把日子过得可爱一点' }
    ]
  },

  onLoad() {
    this.setData({ loggedIn: isLoggedIn(), soundEnabled: sound.isEnabled() });
  },

  onToggleSound(event) {
    const enabled = Boolean(event?.detail?.value);
    sound.setEnabled(enabled);
    this.setData({ soundEnabled: enabled });
  },

  openGuide() {
    sound.tap();
    adapter.navigateTo('/subpackages/companion/guide/guide').catch(() => {});
  },

  onShow() {
    this.renderMineState();
    if (api.isLoggedIn()) {
      Promise.all([
        api.syncCats().catch(() => {}),
        api.syncWelfare ? api.syncWelfare().catch(() => {}) : Promise.resolve(),
        api.listWorks
          ? api.listWorks({ saved: true, limit: 100 }).then((res) => {
              if (Array.isArray(res?.items)) storage.saveWorks(res.items);
            }).catch(() => {})
          : Promise.resolve(),
        api.listDirectoryCats
          ? api.listDirectoryCats({ limit: 1 }).then((res) => {
              const city = res?.summary?.myCity || '';
              if (city) {
                const prev = storage.getUserProfile ? storage.getUserProfile() : {};
                const nextProfile = { ...prev, city };
                if (prev.city !== city && storage.saveUserProfile) {
                  storage.saveUserProfile(nextProfile);
                }
                if (this.data.userProfile?.city !== city) {
                  this.setData({ 'userProfile.city': city });
                }
              } else {
                this.trySilentLocateCity();
              }
            }).catch(() => {})
          : Promise.resolve(),
        api.listCatBonds
          ? api.listCatBonds().then((res) => {
              const allBonds = Array.isArray(res?.accepted) ? res.accepted : [];
              const incomingBonds = Array.isArray(res?.incomingPending) ? res.incomingPending : [];
              const catId = this.data.currentCatId;
              const currentCatBonds = catId ? allBonds.filter((b) => b.myCat?.id === catId) : allBonds;
              const currentCatIncomingCount = catId
                ? incomingBonds.filter((b) => b.myCat?.id === catId).length
                : incomingBonds.length;
              this.setData({
                bondSummary: res?.summary || { acceptedCount: allBonds.length, incomingCount: incomingBonds.length },
                allBonds,
                incomingBonds,
                currentCatBonds,
                currentCatIncomingCount
              });
            }).catch(() => {})
          : Promise.resolve()
      ]).then(() => {
        this.renderMineState();
      });
    }
  },

  renderMineState() {
    const welfare = storage.getWelfareState();
    const date = new Date();
    const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const prevLoadedMap = new Map(
      (this.data.cats || [])
        .filter((c) => c && c.visualLoaded && c.displayVisual)
        .map((c) => [c.id, c.displayVisual])
    );
    const cats = getActiveCats(storage.getCats()).map((raw) => {
      const formatted = formatMineCat(raw);
      return {
        ...formatted,
        visualLoaded: prevLoadedMap.get(formatted.id) === formatted.displayVisual
      };
    });
    const currentCatId = getPreferredCurrentCatId(cats, storage.getCurrentCatId());
    const activeCatIndex = Math.max(0, cats.findIndex((c) => c.id === currentCatId));
    const currentCat = cats[activeCatIndex] || cats[0] || null;
    if (currentCat) storage.setCurrentCatId(currentCat.id);
    const works = storage.getWorks() || [];
    const catWorks = currentCat
      ? works.filter((w) => w.catId === currentCat.id || (Array.isArray(w.catIds) && w.catIds.includes(currentCat.id)))
      : works;
    const userProfile = storage.getUserProfile();
    const resolvedCatId = currentCat ? currentCat.id : '';
    const allBonds = this.data.allBonds || [];
    const incomingBonds = this.data.incomingBonds || [];
    const currentCatBonds = resolvedCatId ? allBonds.filter((b) => b.myCat?.id === resolvedCatId) : allBonds;
    const currentCatIncomingCount = resolvedCatId
      ? incomingBonds.filter((b) => b.myCat?.id === resolvedCatId).length
      : incomingBonds.length;
    this.setData({
      user: storage.getUser(),
      userProfile,
      loggedIn: api.isLoggedIn(),
      cats,
      activeCatIndex,
      currentCatId: resolvedCatId,
      currentCat,
      currentCatBonds,
      currentCatIncomingCount,
      deletingCatId: '',
      stats: {
        worksCount: catWorks.length,
        photosCount: currentCat ? (currentCat.photos?.length || 0) : 0
      },
      welfare: {
        coins: welfare.coins,
        streak: welfare.streak,
        checkedIn: welfare.lastCheckIn === today
      }
    });
  },

  onUserAvatarError() {
    if (this.data.userProfile?.avatar) {
      this.setData({ 'userProfile.avatar': '' });
    }
  },

  login() { api.openLogin(); },

  addCat() {
    if (!requireLogin()) return;
    this.exitCatEditMode();
    adapter.navigateTo('/subpackages/profile/cat-edit/cat-edit');
  },

  onCatVisualLoad(event) {
    const catId = event.currentTarget.dataset.id;
    const idx = (this.data.cats || []).findIndex((c) => c.id === catId);
    if (idx < 0 || this.data.cats[idx].visualLoaded) return;
    this.setData({ [`cats[${idx}].visualLoaded`]: true });
  },

  async onCatVisualError(event) {
    const catId = event.currentTarget.dataset.id;
    const cat = this.data.cats.find((c) => c.id === catId);
    if (!cat || !cat.avatar3d || !api.refreshCatAvatar3d) return;
    if (!this._refreshedAvatarIds) this._refreshedAvatarIds = new Set();
    if (this._refreshedAvatarIds.has(catId)) return;
    this._refreshedAvatarIds.add(catId);
    const freshUrl = await api.refreshCatAvatar3d(cat).catch(() => '');
    if (freshUrl) {
      this.onShow();
    }
  },

  redressCat(event) {
    this.exitCatEditMode();
    const catId = event.currentTarget.dataset.id || this.data.currentCatId;
    if (!catId) return;
    storage.setCurrentCatId(catId);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = catId;
    adapter.navigateTo(`/subpackages/profile/cat-edit/cat-edit?id=${encodeURIComponent(catId)}&regen3d=1`);
  },

  enterCatEditMode(event) {
    const catId = event.currentTarget.dataset.id;
    if (!catId) return;
    this.setData({ deletingCatId: catId });
  },

  exitCatEditMode() {
    if (this.data.deletingCatId) {
      this.setData({ deletingCatId: '' });
    }
  },

  async deleteCatInEditMode(event) {
    const catId = event.currentTarget.dataset.id;
    const catName = event.currentTarget.dataset.name || '这只猫咪';
    if (!catId) return;
    try {
      const res = await adapter.showModal({
        title: '删除猫咪',
        content: `确定要删除「${catName}」吗？`,
        confirmText: '删除',
        confirmColor: '#F04444'
      });
      if (!res || !res.confirm) return;
    } catch (error) {
      return;
    }

    try {
      const isLocalOnly = String(catId).startsWith('cat-');
      if (api.isLoggedIn() && api.archiveCat && !isLocalOnly) {
        await api.archiveCat(catId);
      }
      const nextRaw = (storage.getCats() || []).filter((item) => item.id !== catId);
      storage.saveCats(nextRaw);
      const cats = getActiveCats(nextRaw).map(formatMineCat);
      const nextCurrentId = getPreferredCurrentCatId(cats, this.data.currentCatId === catId ? '' : this.data.currentCatId);
      const currentCat = cats.find((c) => c.id === nextCurrentId) || cats[0] || null;
      storage.setCurrentCatId(currentCat ? currentCat.id : '');
      const app = getApp();
      if (app?.globalData) app.globalData.currentCatId = currentCat ? currentCat.id : '';
      const works = storage.getWorks() || [];
      const catWorks = currentCat
        ? works.filter((w) => w.catId === currentCat.id || (Array.isArray(w.catIds) && w.catIds.includes(currentCat.id)))
        : works;
      this.setData({
        cats,
        currentCatId: currentCat ? currentCat.id : '',
        currentCat,
        deletingCatId: '',
        stats: {
          worksCount: catWorks.length,
          photosCount: currentCat ? (currentCat.photos?.length || 0) : 0
        }
      });
      adapter.showToast(`已删除 ${catName}`);
    } catch (error) {
      if (api.isLoginError(error)) return api.openLogin();
      adapter.showToast(error.message || '删除失败，请稍后重试');
    }
  },

  onCatSwiperChange(event) {
    const index = Number(event.detail?.current) || 0;
    const currentCat = this.data.cats[index];
    if (!currentCat || currentCat.id === this.data.currentCatId) return;
    storage.setCurrentCatId(currentCat.id);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = currentCat.id;
    if (api.isLoggedIn() && api.setDefaultCat) api.setDefaultCat(currentCat.id).catch(() => {});
    const works = storage.getWorks() || [];
    const catWorks = works.filter((w) => w.catId === currentCat.id || (Array.isArray(w.catIds) && w.catIds.includes(currentCat.id)));
    const currentCatBonds = (this.data.allBonds || []).filter((b) => b.myCat?.id === currentCat.id);
    const currentCatIncomingCount = (this.data.incomingBonds || []).filter((b) => b.myCat?.id === currentCat.id).length;
    this.setData({
      activeCatIndex: index,
      currentCatId: currentCat.id,
      currentCat,
      currentCatBonds,
      currentCatIncomingCount,
      deletingCatId: '',
      stats: {
        worksCount: catWorks.length,
        photosCount: currentCat.photos?.length || 0
      }
    });
  },

  onCatCardTap(event) {
    if (this.data.deletingCatId) {
      this.setData({ deletingCatId: '' });
      return;
    }
    const catId = event.currentTarget.dataset.id;
    if (!catId) return;
    if (catId === this.data.currentCatId) {
      adapter.navigateTo(`/subpackages/profile/cat-profile/cat-profile?id=${encodeURIComponent(catId)}`);
      return;
    }
    const index = Math.max(0, this.data.cats.findIndex((c) => c.id === catId));
    storage.setCurrentCatId(catId);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = catId;
    if (api.isLoggedIn() && api.setDefaultCat) api.setDefaultCat(catId).catch(() => {});
    const currentCat = this.data.cats[index] || null;
    const works = storage.getWorks() || [];
    const catWorks = currentCat
      ? works.filter((w) => w.catId === currentCat.id || (Array.isArray(w.catIds) && w.catIds.includes(currentCat.id)))
      : works;
    const currentCatBonds = (this.data.allBonds || []).filter((b) => b.myCat?.id === catId);
    const currentCatIncomingCount = (this.data.incomingBonds || []).filter((b) => b.myCat?.id === catId).length;
    this.setData({
      activeCatIndex: index,
      currentCatId: catId,
      currentCat,
      currentCatBonds,
      currentCatIncomingCount,
      stats: {
        worksCount: catWorks.length,
        photosCount: currentCat ? (currentCat.photos?.length || 0) : 0
      }
    });
  },

  openCurrentProfile() {
    if (this.data.currentCatId) {
      router.push(`/subpackages/profile/cat-profile/cat-profile?id=${encodeURIComponent(this.data.currentCatId)}`);
    } else {
      router.push('/subpackages/profile/cats/cats');
    }
  },

  openWorks() {
    router.switchPrimary('works');
  },

  onSectionTap(event) {
    const key = event.currentTarget.dataset.key;
    if (key === 'works') return this.openWorks();
    if (key === 'privacy') {
      adapter.showModal({
        title: '隐私与素材保护',
        content: '猫咪照片、声音、档案资料与 AI 作品默认仅对你本人可见，不会自动公开到社区或信息流。',
        showCancel: false,
        confirmText: '我知道了'
      }).catch(() => {});
      return;
    }
    if (key === 'about') {
      adapter.showModal({
        title: '关于言喵 MISS MEOW',
        content: '和猫一起，把日子过得可爱一点。记录每只小主角的身份与创意瞬间。',
        showCancel: false,
        confirmText: '好的'
      }).catch(() => {});
    }
  },

  openFeedback(event) {
    const type = event.currentTarget.dataset.type || 'feedback';
    const url = `/subpackages/profile/feedback/feedback?type=${type}`;
    if (!requireLogin('请先授权登录后提交反馈', { redirectUrl: url })) return;
    router.push(url);
  },

  openWelfare() {
    const url = '/subpackages/profile/welfare/welfare';
    if (!requireLogin('请先授权登录后查看喵币福利', { redirectUrl: url })) return;
    router.push(url);
  },

  openAdoption() {
    const url = '/subpackages/companion/adoption/adoption';
    if (!requireLogin('请先授权登录后查看爱心领养', { redirectUrl: url })) return;
    router.push(url);
  },

  openAddresses() {
    const url = '/subpackages/profile/addresses/addresses';
    if (!requireLogin('请先授权登录后管理收货地址', { redirectUrl: url })) return;
    router.push(url);
  },

  openBonds() {
    const catId = this.data.currentCatId;
    const qs = catId ? `?catId=${encodeURIComponent(catId)}` : '';
    const url = `/subpackages/community/bonds/bonds${qs}`;
    if (!requireLogin('请先授权登录后查看亲密羁绊', { redirectUrl: url })) return;
    router.push(url);
  },

  openBondPartner(event) {
    const bondId = event.currentTarget.dataset.id;
    const catId = this.data.currentCatId;
    const params = [];
    if (catId) params.push(`catId=${encodeURIComponent(catId)}`);
    if (bondId) params.push(`bondId=${encodeURIComponent(bondId)}`);
    const url = `/subpackages/community/bonds/bonds${params.length ? '?' + params.join('&') : ''}`;
    if (!requireLogin('请先授权登录后查看亲密羁绊', { redirectUrl: url })) return;
    router.push(url);
  },

  openDirectory() {
    router.push('/subpackages/community/cat-directory/cat-directory');
  },

  openPlaza() {
    if (!requireLogin('请先授权登录后逛喵广场', { redirectUrl: router.PRIMARY_TABS.plaza })) return;
    router.switchPrimary('plaza');
  },

  openNotices() {
    const url = '/subpackages/community/notices/notices';
    if (!requireLogin('请先授权登录后查看喵互助', { redirectUrl: url })) return;
    router.push(url);
  },

  openProfileEditor() {
    if (!requireLogin()) return;
    this.exitCatEditMode();
    const profile = this.data.userProfile || storage.getUserProfile();
    const city = profile.city || '';
    this.setData({
      showProfileEditor: true,
      regionPickerValue: PROFILE_CITY_REGIONS[city] || this.data.regionPickerValue,
      editProfile: {
        nickname: profile.nickname || '',
        avatar: profile.avatar || '',
        signature: profile.signature || '',
        city
      }
    });
  },

  closeProfileEditor() {
    this.setData({ showProfileEditor: false });
  },

  stopTap() {},

  onChooseAvatar(event) {
    const avatarUrl = event.detail?.avatarUrl;
    if (!avatarUrl) return;
    this.setData({ 'editProfile.avatar': avatarUrl });
  },

  async chooseAvatarFromAlbum() {
    try {
      const path = await adapter.chooseImage(['album', 'camera']);
      if (path) this.setData({ 'editProfile.avatar': path });
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取图片失败，请重试');
    }
  },

  onProfileNicknameInput(event) {
    this.setData({ 'editProfile.nickname': String(event.detail?.value || '').slice(0, 20) });
  },

  onProfileSignatureInput(event) {
    this.setData({ 'editProfile.signature': String(event.detail?.value || '').slice(0, 40) });
  },

  onProfileRegionChange(event) {
    const raw = Array.isArray(event.detail?.value) ? event.detail.value : [];
    const province = String(raw[0] || '').trim();
    const city = String(raw[1] || '').trim();
    let picked = city;
    if (!picked || /^(市辖区|县|省直辖县级行政区划|自治区直辖县级行政区划)$/i.test(picked)) {
      picked = province;
    }
    picked = picked.replace(/(市|特别行政区)$/g, '').trim().slice(0, 16);
    if (!picked) return;
    sound.tap();
    this.setData({
      regionPickerValue: raw.length ? raw : this.data.regionPickerValue,
      'editProfile.city': picked
    });
  },

  pickProfileHotCity(event) {
    const city = event.currentTarget.dataset.city || '';
    if (city) {
      sound.tap();
      this.setData({
        regionPickerValue: PROFILE_CITY_REGIONS[city] || this.data.regionPickerValue,
        'editProfile.city': city
      });
    }
  },

  async trySilentLocateCity() {
    if (this._silentLocatingCity || this.data.userProfile?.city) return;
    this._silentLocatingCity = true;
    try {
      const setting = await adapter.getSetting().catch(() => null);
      if (!setting?.authSetting?.['scope.userLocation']) return;
      const loc = await adapter.getLocation({ type: 'gcj02' }).catch(() => null);
      if (!loc || !Number.isFinite(Number(loc.latitude)) || !Number.isFinite(Number(loc.longitude))) return;
      const res = await api.saveUserCity({ latitude: Number(loc.latitude), longitude: Number(loc.longitude) }).catch(() => null);
      const city = res?.city || '';
      if (!city) return;
      const prev = storage.getUserProfile ? storage.getUserProfile() : {};
      if (storage.saveUserProfile) storage.saveUserProfile({ ...prev, city });
      this.setData({ 'userProfile.city': city, 'editProfile.city': city });
    } finally {
      this._silentLocatingCity = false;
    }
  },

  async locateProfileCity() {
    if (this.data.locatingCity) return;
    this.setData({ locatingCity: true });
    try {
      const loc = await adapter.getLocation({ type: 'gcj02' });
      if (loc && Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude))) {
        const res = await api.saveUserCity({ latitude: Number(loc.latitude), longitude: Number(loc.longitude) });
        if (res?.city) {
          const prev = storage.getUserProfile ? storage.getUserProfile() : {};
          if (storage.saveUserProfile) storage.saveUserProfile({ ...prev, city: res.city });
          this.setData({ 'editProfile.city': res.city, 'userProfile.city': res.city });
          adapter.showToast(`已定位到「${res.city}」`, 'success');
        }
      }
    } catch (error) {
      adapter.showToast('未获得定位授权，请点选全部城市或热门城市');
    } finally {
      this.setData({ locatingCity: false });
    }
  },

  randomizeNickname() {
    this.setData({ 'editProfile.nickname': storage.generateRandomNickname() });
  },

  async saveProfileEditor() {
    const { nickname, avatar, signature, city } = this.data.editProfile;
    const finalNickname = String(nickname || '').trim() || storage.generateRandomNickname();
    const finalSignature = String(signature || '').trim().slice(0, 40);
    const finalCity = String(city || '').trim().replace(/市$/, '').slice(0, 16);
    if (api.isLoggedIn() && finalCity && api.saveUserCity) {
      await api.saveUserCity({ city: finalCity }).catch(() => {});
    }

    let savedUser = null;
    if (api.isLoggedIn() && api.updateMe) {
      const isLocalTemp = /^(https?:\/\/tmp\/|wxfile:\/\/|ttfile:\/\/|file:\/\/)/i.test(avatar || '');
      let remoteAvatarUrl = /^https?:\/\//i.test(avatar || '') && !isLocalTemp ? avatar : undefined;
      let avatarAssetId;
      if (avatar && !remoteAvatarUrl && api.uploadImage) {
        try {
          const uploaded = await api.uploadImage(avatar, 'avatar');
          const resolvedId = typeof uploaded === 'string' ? uploaded : (uploaded?.assetId || uploaded?.id || '');
          if (resolvedId) avatarAssetId = resolvedId;
          else if (uploaded?.url) remoteAvatarUrl = uploaded.url;
        } catch (e) { /* 上传失败不影响昵称保存 */ }
      }
      let meRes;
      try {
        meRes = await api.updateMe({
          displayName: finalNickname,
          signature: finalSignature,
          ...(avatarAssetId ? { avatarAssetId } : remoteAvatarUrl ? { avatarUrl: remoteAvatarUrl } : {})
        });
      } catch (error) {
        adapter.showToast(error.message || '个人资料保存失败，请稍后重试');
        return;
      }
      if (!meRes?.user) {
        adapter.showToast('个人资料保存失败，请稍后重试');
        return;
      }
      savedUser = meRes.user;
      storage.setUser(savedUser);
    }

    const saved = storage.saveUserProfile({
      nickname: savedUser?.displayName || finalNickname,
      avatar: savedUser?.avatarUrl || avatar || '',
      signature: savedUser?.signature ?? finalSignature,
      city: finalCity
    });
    if (savedUser?.avatarUrl) {
      storage.saveUserProfile({ ...saved, avatar: savedUser.avatarUrl });
    }
    if (savedUser && storage.saveLastLoginAccount) {
      storage.saveLastLoginAccount({
        id: savedUser.id || '',
        nickname: savedUser.displayName || finalNickname,
        avatarUrl: savedUser.avatarUrl || ''
      });
    }
    this.setData({
      user: storage.getUser(),
      userProfile: saved,
      showProfileEditor: false
    });
    adapter.showToast('个人资料已更新', 'success');
  },

  openSettingsSheet() {
    sound.tap();
    this.exitCatEditMode();
    this.setData({ showSettingsSheet: true });
  },

  closeSettingsSheet() {
    this.setData({ showSettingsSheet: false });
  },

  openAddressesFromSettings() {
    this.setData({ showSettingsSheet: false });
    this.openAddresses();
  },

  onSectionTapFromSettings(event) {
    const key = event.currentTarget.dataset.key;
    if (key === 'works') {
      this.setData({ showSettingsSheet: false });
    }
    this.onSectionTap(event);
  },

  switchAccountFromSettings() {
    this.setData({ showSettingsSheet: false });
    this.switchAccount();
  },

  logoutFromSettings() {
    this.setData({ showSettingsSheet: false });
    this.logout();
  },

  openAccountMenu() {
    this.exitCatEditMode();
    adapter.showActionSheet(['切换其他账号', '编辑个人资料', '退出当前登录']).then((res) => {
      if (res.tapIndex === 0) return this.switchAccount();
      if (res.tapIndex === 1) return this.openProfileEditor();
      if (res.tapIndex === 2) return this.logout();
    }).catch((error) => {
      if (!adapter.isCancel(error)) adapter.showToast(error.message || '操作失败');
    });
  },

  async switchAccount() {
    try {
      const res = await adapter.showModal({
        title: '切换账号',
        content: '将先退出当前账号，再前往登录页重新授权或切换其他账号。',
        confirmText: '去切换',
        cancelText: '取消'
      });
      if (!res || !res.confirm) return;
      await api.logout().catch(() => {});
      this.renderMineState();
      api.openLogin();
    } catch (error) {
      adapter.showToast(error.message || '切换账号失败，请重试');
    }
  },

  async logout() {
    try {
      await api.logout();
      this.renderMineState();
      adapter.showToast('已退出登录');
    } catch (error) {
      adapter.showToast(error.message || '退出失败');
    }
  }
});
