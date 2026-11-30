const storage = require('../../utils/storage');
const api = require('../../services/api');
const adapter = require('../../utils/adapter');
const {
  CAT_BREEDS,
  calculateAge,
  calculateCatAgeInfo,
  decorateCat,
  avatarUrl,
  validateWeight
} = require('../../utils/cat-profile');
const { getActiveCats } = require('../../utils/cat-archive');

function getTodayDateString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

Page({
  data: {
    cat: null,
    photos: [],
    heroImage: '',
    is3dHero: false,
    ageText: '',
    humanAgeText: '',
    lifeStage: '',
    quickBirthdayPreview: '',
    todayDate: getTodayDateString(),
    traitList: [],
    primaryTrait: '',
    likesText: '',
    dislikesText: '',
    profileReady: false,
    isPublicShare: false,
    error: '',
    showShareSheet: false,
    shareCaption: '',
    quickEditField: '',
    quickEditTitle: '',
    quickEditValue: '',
    breedKeyword: '',
    filteredBreeds: CAT_BREEDS
  },

  onLoad(options) {
    let scene = '';
    try { scene = options?.scene ? decodeURIComponent(options.scene) : ''; } catch { scene = options?.scene || ''; }
    this.shareCode = String(options?.shareCode || scene || '').trim();
    this.catId = options?.id || storage.getCurrentCatId();
    this.setData({ isPublicShare: Boolean(this.shareCode) });
  },

  async onShow() {
    if (this.shareCode) {
      try {
        const result = await api.getPublicCatShare(this.shareCode);
        const shared = result.cat || {};
        const cat = decorateCat({
          ...shared,
          humanRole: shared.persona?.pastLifeRole || '',
          speechStyle: shared.persona?.speechStyle || '',
          catchphrase: shared.persona?.catchphrase || ''
        });
        this.applyCatData(cat, true);
      } catch (error) {
        this.setData({ profileReady: false, error: error.message || '喵档案分享已失效' });
        adapter.showToast(error.message || '喵档案分享已失效');
      }
      return;
    }
    let cats = getActiveCats(storage.getCats());
    if (api.isLoggedIn()) {
      try { cats = getActiveCats(await api.syncCats()); } catch (error) { if (!api.isLoginError(error)) adapter.showToast(error.message || '喵档案加载失败'); }
    }
    const rawCat = cats.find((cat) => cat.id === this.catId) || cats[0];
    if (!rawCat) return adapter.navigateTo('/pages/cat-edit/cat-edit');
    const cat = decorateCat(rawCat);
    storage.setCurrentCatId(cat.id);
    this.applyCatData(cat, false);
    if (cat.avatar3d && api.isCosUrlExpired?.(cat.avatar3d) && api.refreshCatAvatar3d) {
      api.refreshCatAvatar3d(cat).then((freshUrl) => {
        if (!freshUrl) return;
        const refreshed = decorateCat({ ...rawCat, avatar3d: freshUrl });
        this.applyCatData(refreshed, false);
      }).catch(() => {});
    }
  },

  applyCatData(cat, isShared) {
    const fallbackPhoto = { id: isShared ? 'shared-avatar' : 'avatar', path: avatarUrl(cat), isCover: true };
    const rawPhotos = cat.photos.length ? [...cat.photos] : [fallbackPhoto];
    const currentRemote3d = cat.avatar3dRemote || cat.avatar3d || '';
    if (currentRemote3d && !rawPhotos.some((p) => p && (p.path === currentRemote3d || p.path === cat.avatar3d))) {
      rawPhotos.unshift({
        id: `avatar3d-current-${cat.id}`,
        path: currentRemote3d,
        isCover: false,
        is3d: true,
        workId: cat.avatar3dWorkId || '',
        createdAt: Date.now()
      });
    }
    const photos = rawPhotos.map((photo) => ({
      ...photo,
      isCurrentHome3d: Boolean(photo.is3d && currentRemote3d && (photo.path === currentRemote3d || photo.path === cat.avatar3d))
    }));
    const is3dHero = Boolean(cat.avatar3d);
    const heroImage = cat.avatar3d || photos[0]?.path || avatarUrl(cat);
    const traitList = String(cat.traits || '').split(' · ').filter(Boolean);
    const caption = `我家「${cat.name}」的言喵档案来啦！${cat.humanProfile?.role ? `它是${cat.humanProfile.role}，` : ''}快来看看有多可爱～`;
    this.heroRefreshedId = '';
    this.setData({
      cat,
      photos,
      heroImage,
      is3dHero,
      ageText: cat.ageText,
      humanAgeText: cat.humanAgeText || '',
      lifeStage: cat.lifeStage || '',
      traitList,
      primaryTrait: traitList[0] || '点击补充',
      likesText: cat.likes?.length ? cat.likes.join('、') : '还没有记录',
      dislikesText: cat.dislikes?.length ? cat.dislikes.join('、') : '还没有记录',
      shareCaption: caption,
      profileReady: true,
      error: ''
    });
  },

  stopTap() {},

  openQuickEdit(event) {
    if (this.data.isPublicShare || !this.data.cat) return;
    const field = event.currentTarget.dataset.field;
    const cat = this.data.cat;
    const titles = {
      breed: '编辑品种',
      gender: '选择性别',
      weight: '编辑体重',
      birthday: '编辑出生日期',
      traits: '编辑毛色与特征'
    };
    const initialValues = {
      breed: cat.breed || '',
      gender: cat.gender || '',
      weight: cat.weight || '',
      birthday: cat.birthday || '',
      traits: String(cat.traits || '').replace(/ · /g, '、')
    };
    const quickValue = initialValues[field] || '';
    const quickBirthdayPreview = field === 'birthday' && quickValue
      ? calculateCatAgeInfo(quickValue, cat.age).ageSummary
      : '';
    this.setData({
      quickEditField: field,
      quickEditTitle: titles[field] || '快捷编辑',
      quickEditValue: quickValue,
      quickBirthdayPreview,
      todayDate: getTodayDateString(),
      breedKeyword: '',
      filteredBreeds: CAT_BREEDS
    });
  },

  closeQuickEdit() {
    this.setData({ quickEditField: '', quickEditValue: '' });
  },

  onQuickInput(event) {
    this.setData({ quickEditValue: event.detail.value });
  },

  onBreedSearch(event) {
    const keyword = String(event.detail.value || '').trim();
    const filtered = keyword ? CAT_BREEDS.filter((item) => item.includes(keyword)) : CAT_BREEDS;
    this.setData({ breedKeyword: keyword, filteredBreeds: filtered });
  },

  pickQuickBreed(event) {
    const breed = event.currentTarget.dataset.breed;
    this.saveQuickPatch({ breed }, '已更新品种');
  },

  pickQuickGender(event) {
    const gender = event.currentTarget.dataset.gender;
    this.saveQuickPatch({ gender }, '已更新性别');
  },

  onQuickBirthdayChange(event) {
    const birthday = event.detail.value;
    const ageInfo = calculateCatAgeInfo(birthday, this.data.cat?.age);
    this.setData({
      quickEditValue: birthday,
      quickBirthdayPreview: ageInfo.ageSummary
    });
  },

  confirmQuickEdit() {
    const { quickEditField, quickEditValue } = this.data;
    if (quickEditField === 'weight') {
      const check = validateWeight(quickEditValue);
      if (!check.ok) {
        adapter.showToast(check.message);
        return;
      }
      this.saveQuickPatch({ weight: check.value }, '已更新体重');
      return;
    }
    if (quickEditField === 'birthday') {
      const ageText = calculateAge(quickEditValue, this.data.cat?.age);
      this.saveQuickPatch({ birthday: quickEditValue, ageText }, '已更新出生日期');
      return;
    }
    if (quickEditField === 'traits') {
      const traits = String(quickEditValue || '').split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean);
      this.saveQuickPatch({ traits }, '已更新特征');
    }
  },

  async saveQuickPatch(patch, toastMsg) {
    const cat = this.data.cat;
    if (!cat) return;
    try {
      if (api.isLoggedIn() && (patch.birthday !== undefined || patch.traits !== undefined)) {
        const apiPayload = {};
        if (patch.birthday !== undefined) apiPayload.birthday = patch.birthday || undefined;
        if (patch.traits !== undefined) apiPayload.traits = patch.traits;
        await api.updateCat(cat.id, apiPayload).catch(() => {});
      }
      storage.mergeCatLocal(cat.id, patch);
      const nextRaw = { ...cat, ...patch };
      const decorated = decorateCat(nextRaw);
      this.applyCatData(decorated, false);
      this.closeQuickEdit();
      adapter.showToast(toastMsg || '已更新', 'success');
    } catch (error) {
      adapter.showToast(error.message || '保存失败，请重试');
    }
  },

  openShareSheet() {
    this.setData({ showShareSheet: true });
  },

  closeShareSheet() {
    this.setData({ showShareSheet: false });
  },

  onSharePreview(event) {
    const url = event.detail?.url || this.data.photos[0]?.path;
    if (url) adapter.previewImage(url).catch(() => {});
  },

  edit() { if (this.data.cat) adapter.navigateTo(`/pages/cat-edit/cat-edit?id=${this.data.cat.id}`); },

  generateOrRedress3d() {
    if (this.data.isPublicShare || !this.data.cat) return;
    adapter.navigateTo(`/pages/cat-edit/cat-edit?id=${encodeURIComponent(this.data.cat.id)}&regen3d=1`);
  },

  createCard() {
    this.setData({ showShareSheet: false });
    if (this.data.cat) adapter.navigateTo(`/subpackages/companion/cat-card/cat-card?id=${encodeURIComponent(this.data.cat.id)}`);
  },

  previewHero() {
    const url = this.data.heroImage || this.data.photos[0]?.path;
    if (url) adapter.previewImage(url).catch(() => {});
  },

  async onHeroImageError() {
    const cat = this.data.cat;
    if (!this.data.is3dHero || !cat) return;
    if (this.heroRefreshedId !== cat.id && api.refreshCatAvatar3d) {
      this.heroRefreshedId = cat.id;
      try {
        const freshUrl = await api.refreshCatAvatar3d(cat);
        if (freshUrl) {
          this.setData({
            'cat.avatar3d': freshUrl,
            heroImage: freshUrl,
            is3dHero: true
          });
          return;
        }
      } catch (error) {
        // 刷新失败后降级展示原照片
      }
    }
    const fallback = this.data.photos[0]?.path || avatarUrl(cat);
    this.setData({ heroImage: fallback, is3dHero: false });
  },

  use3dPhotoAsHome(event) {
    if (this.data.isPublicShare || !this.data.cat) return;
    const index = Number(event.currentTarget.dataset.index);
    const photo = this.data.photos[index];
    if (!photo || !photo.path) return;
    const cat = this.data.cat;
    const patch = {
      avatar3d: photo.path,
      avatar3dWorkId: photo.workId || cat.avatar3dWorkId || ''
    };
    storage.mergeCatLocal(cat.id, patch);
    storage.setCurrentCatId(cat.id);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = cat.id;
    const nextCat = decorateCat({ ...cat, ...patch });
    this.applyCatData(nextCat, false);
    adapter.showToast('已切换为首页 3D 形象', 'success');
  },

  previewPhoto(event) {
    const index = Number(event.currentTarget.dataset.index);
    const urls = this.data.photos.map((photo) => photo.path);
    adapter.previewImage(urls[index] || urls[0]).catch(() => {});
  },

  back() { adapter.navigateBack().catch(() => adapter.navigateTo('/pages/cats/cats')); },

  onShareAppMessage() {
    const cat = this.data.cat;
    return {
      title: this.data.shareCaption || (cat ? `来看看我家「${cat.name}」的言喵档案` : '和猫一起，把日子过得可爱一点'),
      path: '/pages/index/index',
      imageUrl: this.data.photos[0]?.path || ''
    };
  },

  onShareTimeline() {
    const cat = this.data.cat;
    return {
      title: this.data.shareCaption || (cat ? `我家「${cat.name}」在言喵营业中` : '言喵 · 和猫一起把日子过得可爱一点'),
      imageUrl: this.data.photos[0]?.path || ''
    };
  }
});
