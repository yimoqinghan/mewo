const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const {
  CAT_BREEDS,
  CAT_PERSONALITY_PRESETS,
  calculateAge,
  calculateCatAgeInfo,
  decorateCat,
  avatarUrl,
  splitTags,
  validateWeight
} = require('../../../utils/cat-profile');
const { getActiveCats } = require('../../../utils/cat-archive');

function getTodayDateString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

Page({
  data: {
    cat: null,
    photos: [],
    lifePhotos: [],
    lifePhotoCount: 0,
    uploadingLifePhotos: false,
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
    quickPersonalityMap: {},
    personalityPresets: CAT_PERSONALITY_PRESETS,
    quickPersonaRole: '',
    quickPersonaSpeech: '',
    quickPersonaCatchphrase: '',
    quickLikes: '',
    quickDislikes: '',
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
    if (!rawCat) return adapter.navigateTo('/subpackages/profile/cat-edit/cat-edit');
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
    const lifePhotos = Array.isArray(cat.lifePhotos) ? cat.lifePhotos : [];
    const lifePhotoCount = Number(cat.lifePhotoCount || lifePhotos.length || 0);
    this.heroRefreshedId = '';
    this.setData({
      cat,
      photos,
      lifePhotos,
      lifePhotoCount,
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
      traits: '编辑毛色与特征',
      personality: '编辑它的猫格',
      persona: '编辑拟人化设定',
      preferences: '编辑偏好小档案'
    };
    const initialValues = {
      breed: cat.breed || '',
      gender: cat.gender || '',
      weight: cat.weight || '',
      birthday: cat.birthday || '',
      traits: String(cat.traits || '').replace(/ · /g, '、'),
      personality: cat.personality || ''
    };
    const quickValue = initialValues[field] || '';
    const quickBirthdayPreview = field === 'birthday' && quickValue
      ? calculateCatAgeInfo(quickValue, cat.age).ageSummary
      : '';
    const quickPersonalityMap = {};
    if (field === 'personality') {
      splitTags(quickValue).forEach((tag) => { quickPersonalityMap[tag] = true; });
    }
    const savedCustomTags = storage.getCustomTags ? storage.getCustomTags() : [];
    const personalityPresets = [...CAT_PERSONALITY_PRESETS];
    savedCustomTags.forEach((tag) => {
      if (!personalityPresets.includes(tag)) personalityPresets.push(tag);
    });
    this.setData({
      quickEditField: field,
      quickEditTitle: titles[field] || '快捷编辑',
      quickEditValue: quickValue,
      quickBirthdayPreview,
      quickPersonalityMap,
      personalityPresets,
      quickPersonaRole: cat.humanRole || cat.humanProfile?.role || '',
      quickPersonaSpeech: cat.speechStyle || cat.humanProfile?.speechStyle || '',
      quickPersonaCatchphrase: cat.catchphrase || cat.humanProfile?.catchphrase || '',
      quickLikes: Array.isArray(cat.likes) ? cat.likes.join('、') : (cat.likes || ''),
      quickDislikes: Array.isArray(cat.dislikes) ? cat.dislikes.join('、') : (cat.dislikes || ''),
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

  onQuickSubInput(event) {
    const key = event.currentTarget.dataset.key;
    if (!key) return;
    this.setData({ [key]: event.detail.value });
  },

  onQuickPersonalityInput(event) {
    const value = event.detail.value || '';
    const map = {};
    splitTags(value).forEach((tag) => { map[tag] = true; });
    this.setData({ quickEditValue: value, quickPersonalityMap: map });
  },

  toggleQuickPersonalityTag(event) {
    const tag = event.currentTarget.dataset.tag;
    if (!tag) return;
    const current = splitTags(this.data.quickEditValue);
    const exists = current.includes(tag);
    const next = exists ? current.filter((t) => t !== tag) : [...current, tag];
    const map = {};
    next.forEach((t) => { map[t] = true; });
    this.setData({
      quickEditValue: next.join('、'),
      quickPersonalityMap: map
    });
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
    const {
      quickEditField,
      quickEditValue,
      quickPersonaRole,
      quickPersonaSpeech,
      quickPersonaCatchphrase,
      quickLikes,
      quickDislikes
    } = this.data;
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
      return;
    }
    if (quickEditField === 'personality') {
      const personality = String(quickEditValue || '').trim();
      this.saveQuickPatch({ personality }, '已更新它的猫格');
      return;
    }
    if (quickEditField === 'persona') {
      this.saveQuickPatch({
        humanRole: String(quickPersonaRole || '').trim(),
        speechStyle: String(quickPersonaSpeech || '').trim(),
        catchphrase: String(quickPersonaCatchphrase || '').trim()
      }, '已更新拟人化设定');
      return;
    }
    if (quickEditField === 'preferences') {
      this.saveQuickPatch({
        likes: splitTags(quickLikes),
        dislikes: splitTags(quickDislikes)
      }, '已更新偏好小档案');
    }
  },

  async saveQuickPatch(patch, toastMsg) {
    const cat = this.data.cat;
    if (!cat) return;
    try {
      if (api.isLoggedIn()) {
        const apiPayload = {};
        if (patch.breed !== undefined) apiPayload.breed = patch.breed || undefined;
        if (patch.gender !== undefined) apiPayload.gender = patch.gender || undefined;
        if (patch.birthday !== undefined) apiPayload.birthday = patch.birthday || undefined;
        if (patch.traits !== undefined) apiPayload.traits = patch.traits;
        if (patch.personality !== undefined) apiPayload.personality = patch.personality;
        if (patch.likes !== undefined) apiPayload.likes = patch.likes;
        if (patch.dislikes !== undefined) apiPayload.dislikes = patch.dislikes;
        if (Object.keys(apiPayload).length) {
          await api.updateCat(cat.id, apiPayload).catch(() => {});
        }
        if (
          (patch.humanRole !== undefined || patch.speechStyle !== undefined || patch.catchphrase !== undefined)
          && typeof api.savePersona === 'function'
        ) {
          await api.savePersona(cat.id, {
            pastLifeRole: patch.humanRole ?? (cat.humanRole || cat.humanProfile?.role || ''),
            speechStyle: patch.speechStyle ?? (cat.speechStyle || cat.humanProfile?.speechStyle || ''),
            catchphrase: patch.catchphrase ?? (cat.catchphrase || cat.humanProfile?.catchphrase || ''),
            promptSnippet: patch.humanRole ?? (cat.humanRole || cat.humanProfile?.role || ''),
            status: 'confirmed'
          }).catch(() => {});
        }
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

  edit() { if (this.data.cat) adapter.navigateTo(`/subpackages/profile/cat-edit/cat-edit?id=${this.data.cat.id}`); },

  generateOrRedress3d() {
    if (this.data.isPublicShare || !this.data.cat) return;
    adapter.navigateTo(`/subpackages/profile/cat-edit/cat-edit?id=${encodeURIComponent(this.data.cat.id)}&regen3d=1`);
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

  previewLifePhoto(event) {
    const url = event.currentTarget.dataset.url;
    if (!url) return;
    const urls = (this.data.lifePhotos || []).map((p) => p.url).filter(Boolean);
    adapter.previewImage(url, urls).catch(() => {});
  },

  openLifeAlbum() {
    const cat = this.data.cat;
    if (!cat || !cat.id) return;
    adapter.navigateTo(
      `/subpackages/companion/cat-album/cat-album?catId=${encodeURIComponent(cat.id)}&catName=${encodeURIComponent(cat.name || '')}`
    ).catch(() => {});
  },

  async uploadLifePhotos() {
    if (this.data.isPublicShare || this.data.uploadingLifePhotos || !this.data.cat) return;
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录后上传生活照');
      return;
    }
    try {
      const paths = await adapter.chooseImages(['album', 'camera'], 9);
      if (!paths || !paths.length) return;
      this.setData({ uploadingLifePhotos: true });
      const uploadedItems = [];
      for (let i = 0; i < paths.length; i += 1) {
        const assetId = await api.uploadImage(paths[i], 'input');
        if (assetId) uploadedItems.push({ assetId });
      }
      if (!uploadedItems.length) {
        adapter.showToast('未成功上传照片，请重试');
        return;
      }
      const res = await api.addCatLifePhotos(this.data.cat.id, uploadedItems);
      const added = Array.isArray(res?.items) ? res.items : [];
      const nextList = [...added, ...(this.data.lifePhotos || [])].slice(0, 6);
      const nextCount = Number(res?.total || nextList.length);
      storage.mergeCatLocal(this.data.cat.id, { lifePhotos: nextList, lifePhotoCount: nextCount });
      this.setData({ lifePhotos: nextList, lifePhotoCount: nextCount });
      adapter.showToast(`已添加 ${added.length} 张真实生活照`, 'success');
    } catch (error) {
      if (error && /cancel/i.test(String(error.errMsg || error.message || ''))) return;
      adapter.showToast(error?.message || '上传失败，请重试');
    } finally {
      this.setData({ uploadingLifePhotos: false });
    }
  },

  back() { adapter.navigateBack().catch(() => adapter.navigateTo('/subpackages/profile/cats/cats')); },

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
