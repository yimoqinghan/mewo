const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const listCache = require('../../../utils/list-cache');
const router = require('../../../utils/router');
const { asset } = require('../../../utils/assets');

const QUICK_TAGS = ['晒出我的萌宠', 'AI喵作', '求组CP', '干饭搭子', '今日份可爱', '喵星人日常'];
const GOODIE_TAGS = ['养猫好物', '无限回购', '实测种草', '养猫避坑', '干饭必入', '铲屎官省心'];
const GOODIE_CATEGORIES = ['主粮', '零食冻干', '猫砂', '玩具', '日用', '保健'];
const GOODIE_VERDICTS = [
  { key: '无限回购', label: '♾️ 无限回购', tone: 'buy' },
  { key: '强烈安利', label: '✨ 强烈安利', tone: 'love' },
  { key: '谨慎避坑', label: '⚠️ 谨慎避坑', tone: 'warn' }
];

Page({
  data: {
    postType: 'normal', // normal | goodie
    goodieName: '',
    goodieCategory: '零食冻干',
    goodieVerdict: '无限回购',
    goodiePrice: '',
    goodieSuitable: '',
    goodieCategories: GOODIE_CATEGORIES,
    goodieVerdicts: GOODIE_VERDICTS,
    cats: [],
    selectedCatId: '',
    images: [], // [{ assetId, url, workId }]
    title: '',
    content: '',
    selectedTags: [],
    selectedTagMap: {},
    quickTags: QUICK_TAGS,
    showWorkPicker: false,
    works: [],
    loadingWorks: false,
    uploading: false,
    submitting: false,
    defaultAvatar: asset('design-webp/cat-home.webp')
  },

  onLoad(options) {
    adapter.setNavigationBarColor({ frontColor: '#20243C', backgroundColor: '#F7F8FA' }).catch(() => {});
    if (options?.mode === 'goodie') {
      this.setData({ postType: 'goodie', quickTags: GOODIE_TAGS });
    }
    this.loadCats();
  },

  selectPostType(event) {
    const type = event.currentTarget.dataset.type === 'goodie' ? 'goodie' : 'normal';
    if (type === this.data.postType) return;
    this.setData({
      postType: type,
      quickTags: type === 'goodie' ? GOODIE_TAGS : QUICK_TAGS
    });
  },

  onGoodieInput(event) {
    const key = event.currentTarget.dataset.key;
    if (!key) return;
    this.setData({ [key]: event.detail.value || '' });
  },

  selectGoodieCategory(event) {
    const val = event.currentTarget.dataset.val;
    if (val) this.setData({ goodieCategory: val });
  },

  selectGoodieVerdict(event) {
    const val = event.currentTarget.dataset.val;
    if (val) this.setData({ goodieVerdict: val });
  },

  async loadCats() {
    let cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
    if (api.isLoggedIn && api.isLoggedIn()) {
      try {
        await api.syncCats();
        cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
      } catch (e) { /* 使用本地缓存 */ }
    }
    const currentId = storage.getCurrentCatId();
    const selectedCatId = cats.some((c) => c.id === currentId) ? currentId : (cats[0]?.id || '');
    this.setData({ cats, selectedCatId });
  },

  selectCat(event) {
    const id = event.currentTarget.dataset.id;
    if (id) this.setData({ selectedCatId: id });
  },

  onTitleInput(event) {
    this.setData({ title: event.detail.value || '' });
  },

  onContentInput(event) {
    this.setData({ content: event.detail.value || '' });
  },

  toggleTag(event) {
    const tag = event.currentTarget.dataset.tag;
    if (!tag) return;
    const exists = this.data.selectedTags.includes(tag);
    let next;
    if (exists) {
      next = this.data.selectedTags.filter((t) => t !== tag);
    } else {
      if (this.data.selectedTags.length >= 4) {
        adapter.showToast('最多选择 4 个话题标签');
        return;
      }
      next = [...this.data.selectedTags, tag];
    }
    const selectedTagMap = {};
    next.forEach((t) => { selectedTagMap[t] = true; });
    this.setData({ selectedTags: next, selectedTagMap });
  },

  ensureLoggedIn(tip = '请先登录后发布作品') {
    if (api.isLoggedIn && api.isLoggedIn()) return true;
    adapter.showToast(tip);
    if (api.openLogin) api.openLogin();
    else adapter.navigateTo('/pages/login/login');
    return false;
  },

  async resolveImageAspectRatio(filePath) {
    try {
      const info = await adapter.getImageInfo(filePath);
      const w = Number(info?.width) || 0;
      const h = Number(info?.height) || 0;
      if (w > 0 && h > 0) {
        return Math.max(0.6, Math.min(2.2, Number((h / w).toFixed(2))));
      }
    } catch (e) { /* 回退默认比例 */ }
    return 1.25;
  },

  async chooseLocalPhotos() {
    if (this.data.uploading) return;
    if (!this.ensureLoggedIn('请先登录后上传图片')) return;
    const remain = 4 - this.data.images.length;
    if (remain <= 0) {
      adapter.showToast('最多添加 4 张图片');
      return;
    }
    try {
      const picked = await adapter.chooseImages(['album', 'camera'], remain);
      const files = Array.isArray(picked) ? picked.filter(Boolean) : (picked ? [picked] : []);
      if (!files.length) return;
      this.setData({ uploading: true });
      const added = [];
      for (const filePath of files) {
        const [res, aspectRatio] = await Promise.all([
          api.uploadImage(filePath, 'input'),
          this.resolveImageAspectRatio(filePath)
        ]);
        const assetId = typeof res === 'string' ? res : (res?.assetId || res?.id || '');
        if (assetId) {
          added.push({ assetId, url: filePath, workId: null, aspectRatio });
        }
      }
      if (!added.length) {
        adapter.showToast('上传图片失败，请重试');
        return;
      }
      this.setData({ images: [...this.data.images, ...added].slice(0, 4) });
    } catch (error) {
      if (!adapter.isCancel(error)) {
        adapter.showToast(error?.message || '上传图片失败，请重试');
      }
    } finally {
      this.setData({ uploading: false });
    }
  },

  async openWorkPicker() {
    if (!this.ensureLoggedIn('请先登录后导入 AI 喵作')) return;
    if (this.data.images.length >= 4) {
      adapter.showToast('最多添加 4 张图片');
      return;
    }
    this.setData({ showWorkPicker: true, loadingWorks: true });
    try {
      const [savedRes, recentRes] = await Promise.all([
        api.listWorks({ limit: 24 }).catch(() => ({ items: [] })),
        api.listWorks({ saved: false, limit: 24 }).catch(() => ({ items: [] }))
      ]);
      const seen = new Set();
      const works = [...(savedRes?.items || []), ...(recentRes?.items || [])].filter((w) => {
        if (!w?.id || seen.has(w.id)) return false;
        if (!w?.cover?.assetId || !w?.cover?.url) return false;
        if (w?.outputMime === 'video/mp4') return false;
        seen.add(w.id);
        return true;
      });
      this.setData({ works });
    } catch (error) {
      adapter.showToast(error?.message || '读取 AI 喵作失败');
    } finally {
      this.setData({ loadingWorks: false });
    }
  },

  closeWorkPicker() {
    this.setData({ showWorkPicker: false });
  },

  noop() {},

  pickWork(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const work = this.data.works[idx];
    if (!work || !work.cover?.assetId) return;
    if (this.data.images.some((img) => img.assetId === work.cover.assetId)) {
      adapter.showToast('已经添加过这张作品啦');
      return;
    }
    const next = [
      ...this.data.images,
      { assetId: work.cover.assetId, url: work.cover.url, workId: work.id }
    ].slice(0, 4);
    this.setData({ images: next, showWorkPicker: false });
  },

  removeImage(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const next = this.data.images.filter((_, i) => i !== idx);
    this.setData({ images: next });
  },

  goAddCat() {
    adapter.navigateTo('/subpackages/profile/cat-edit/cat-edit');
  },

  async submitPost() {
    if (this.data.submitting || this.data.uploading) return;
    if (!this.ensureLoggedIn('请先登录后发布作品')) return;
    if (!this.data.selectedCatId) {
      adapter.showToast('请先选择一只猫咪档案');
      return;
    }
    if (!this.data.images.length) {
      adapter.showToast('请至少上传一张照片或导入一张 AI 喵作');
      return;
    }
    const isGoodie = this.data.postType === 'goodie';
    const goodieName = this.data.goodieName.trim();
    if (isGoodie && !goodieName) {
      adapter.showToast('请填写好物名称');
      return;
    }
    const title = this.data.title.trim();
    const content = this.data.content.trim();
    if (!title && !content && !isGoodie) {
      adapter.showToast('写个标题或配文再发布吧');
      return;
    }

    this.setData({ submitting: true });
    try {
      const firstWorkId = this.data.images.find((i) => i.workId)?.workId || null;
      const coverAspectRatio = Number(this.data.images[0]?.aspectRatio) || 1.25;
      await api.createCommunityPost({
        catId: this.data.selectedCatId,
        workId: firstWorkId,
        postType: this.data.postType,
        goodieMeta: isGoodie ? {
          name: goodieName,
          category: this.data.goodieCategory,
          verdict: this.data.goodieVerdict,
          priceRange: this.data.goodiePrice.trim(),
          suitableFor: this.data.goodieSuitable.trim()
        } : null,
        title: title || (isGoodie ? goodieName : content.slice(0, 24)),
        content,
        tags: this.data.selectedTags,
        imageAssetIds: this.data.images.map((i) => i.assetId),
        coverAspectRatio
      });
      listCache.markDirty('plaza:');
      adapter.showToast('发布成功！已展示到喵广场', 'success');
      setTimeout(() => {
        router.backOrHome({ fallbackUrl: router.PRIMARY_TABS.plaza });
      }, 650);
    } catch (error) {
      adapter.showToast(error?.message || '发布失败，请稍后重试');
    } finally {
      this.setData({ submitting: false });
    }
  }
});
