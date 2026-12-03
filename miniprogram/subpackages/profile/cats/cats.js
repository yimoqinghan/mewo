const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const { decorateCat, splitTags } = require('../../../utils/cat-profile');
const { getActiveCats, getPreferredCurrentCatId } = require('../../../utils/cat-archive');

Page({
  data: {
    cats: [],
    currentCatId: '',
    heroCat: null,
    otherCats: []
  },

  async onShow() {
    await this.loadCats();
  },

  async loadCats() {
    let cats = getActiveCats(storage.getCats());
    if (api.isLoggedIn()) {
      try { cats = await api.syncCats(); }
      catch (error) {
        if (!api.isLoginError(error)) adapter.showToast(error.message || '猫咪档案加载失败');
      }
    }
    const activeCats = getActiveCats(cats).map((cat) => {
      const decorated = decorateCat(cat);
      const displayVisual = decorated.avatar3d || decorated.avatar;
      const personalityClean = decorated.personality && decorated.personality !== 'null' ? decorated.personality : '';
      const tagList = splitTags(personalityClean || decorated.traits).slice(0, 3);
      const isBuiltInMascot = typeof displayVisual === 'string' && displayVisual.includes('cat-home-cool-stand');
      return {
        ...decorated,
        displayVisual,
        is3dVisual: Boolean(decorated.avatar3d || isBuiltInMascot || !decorated.photos || !decorated.photos.length),
        personalityClean,
        tagList
      };
    });
    const currentCatId = getPreferredCurrentCatId(activeCats, storage.getCurrentCatId());
    if (currentCatId) storage.setCurrentCatId(currentCatId);
    const heroCat = activeCats.find((c) => c.id === currentCatId) || activeCats[0] || null;
    const otherCats = heroCat ? activeCats.filter((c) => c.id !== heroCat.id) : [];

    this.setData({
      cats: activeCats,
      currentCatId: heroCat ? heroCat.id : '',
      heroCat,
      otherCats
    });
  },

  selectCat(event) {
    const catId = event.currentTarget.dataset.id;
    if (!catId || catId === this.data.currentCatId) return;
    storage.setCurrentCatId(catId);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = catId;
    if (api.isLoggedIn() && api.setDefaultCat) api.setDefaultCat(catId).catch(() => {});
    const heroCat = this.data.cats.find((c) => c.id === catId) || null;
    const otherCats = heroCat ? this.data.cats.filter((c) => c.id !== heroCat.id) : [];
    this.setData({ currentCatId: catId, heroCat, otherCats });
  },

  addCat() {
    adapter.navigateTo('/subpackages/profile/cat-edit/cat-edit');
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
      this.loadCats();
    }
  },

  editCat(event) {
    const catId = event.currentTarget.dataset.id;
    adapter.navigateTo(`/subpackages/profile/cat-edit/cat-edit?id=${catId}`);
  },

  redressCat(event) {
    const catId = event.currentTarget.dataset.id || this.data.currentCatId;
    if (!catId) return;
    storage.setCurrentCatId(catId);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = catId;
    adapter.navigateTo(`/subpackages/profile/cat-edit/cat-edit?id=${encodeURIComponent(catId)}&regen3d=1`);
  },

  viewCat(event) {
    const catId = event.currentTarget.dataset.id;
    adapter.navigateTo(`/subpackages/profile/cat-profile/cat-profile?id=${catId}`);
  },

  manageCat(event) {
    const catId = event.currentTarget.dataset.id;
    const cat = this.data.cats.find((item) => item.id === catId);
    if (!cat) return;
    const dressLabel = cat.avatar3d ? '换装 / 重绘 3D 形象' : '生成专属 3D 形象';
    adapter.showActionSheet(['查看完整档案', dressLabel, '编辑资料', '归档这只喵']).then((result) => {
      if (result.tapIndex === 0) return this.viewCat(event);
      if (result.tapIndex === 1) return this.redressCat(event);
      if (result.tapIndex === 2) return this.editCat(event);
      if (result.tapIndex === 3) return this.archiveCat(cat);
    }).catch((error) => {
      if (!adapter.isCancel(error)) adapter.showToast(error.message || '操作失败，请稍后重试');
    });
  },

  async archiveCat(cat) {
    const result = await adapter.showModal({
      title: `归档${cat.name}？`,
      content: '归档后不会出现在当前猫咪列表里，已生成的作品不会被删除。',
      confirmText: '归档',
      cancelText: '再想想'
    }).catch(() => null);
    if (!result?.confirm) return;
    try {
      const isLocalOnly = String(cat.id).startsWith('cat-');
      if (api.isLoggedIn() && api.archiveCat && !isLocalOnly) {
        await api.archiveCat(cat.id);
      } else {
        const cats = storage.getCats().map((item) => item.id === cat.id ? { ...item, archived: true, archivedAt: new Date().toISOString() } : item);
        storage.saveCats(cats);
      }
      if (storage.getCurrentCatId() === cat.id) storage.setCurrentCatId('');
      await this.loadCats();
      adapter.showToast('已归档这只喵');
    } catch (error) {
      adapter.showToast(error.message || '归档失败，请稍后重试');
    }
  }
});
