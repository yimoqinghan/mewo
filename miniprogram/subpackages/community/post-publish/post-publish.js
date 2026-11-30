const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

const QUICK_TAGS = ['晒出我的萌宠', 'AI喵作', '求组CP', '干饭搭子', '今日份可爱', '喵星人日常'];

Page({
  data: {
    cats: [],
    selectedCatId: '',
    images: [], // [{ assetId, url, workId }]
    title: '',
    content: '',
    selectedTags: [],
    quickTags: QUICK_TAGS,
    showWorkPicker: false,
    works: [],
    loadingWorks: false,
    uploading: false,
    submitting: false,
    defaultAvatar: asset('design-webp/cat-home.webp')
  },

  onLoad() {
    adapter.setNavigationBarColor({ frontColor: '#20243C', backgroundColor: '#F7F8FA' }).catch(() => {});
    this.loadCats();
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
    this.setData({ selectedTags: next });
  },

  async chooseLocalPhotos() {
    const remain = 4 - this.data.images.length;
    if (remain <= 0) {
      adapter.showToast('最多添加 4 张图片');
      return;
    }
    try {
      const files = await adapter.chooseImage(remain);
      if (!files || !files.length) return;
      this.setData({ uploading: true });
      const added = [];
      for (const filePath of files) {
        const res = await api.uploadImage(filePath, 'input');
        const assetId = typeof res === 'string' ? res : (res?.assetId || res?.id || '');
        if (assetId) {
          added.push({ assetId, url: filePath, workId: null });
        }
      }
      this.setData({ images: [...this.data.images, ...added].slice(0, 4) });
    } catch (error) {
      if (!String(error?.errMsg || error?.message || '').includes('cancel')) {
        adapter.showToast(error?.message || '上传图片失败，请重试');
      }
    } finally {
      this.setData({ uploading: false });
    }
  },

  async openWorkPicker() {
    if (this.data.images.length >= 4) {
      adapter.showToast('最多添加 4 张图片');
      return;
    }
    this.setData({ showWorkPicker: true, loadingWorks: true });
    try {
      const res = await api.listWorks({ limit: 24 });
      const works = (res?.items || []).filter((w) => w?.cover?.assetId && w?.cover?.url);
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
    adapter.navigateTo('/pages/cat-edit/cat-edit');
  },

  async submitPost() {
    if (this.data.submitting || this.data.uploading) return;
    if (!this.data.selectedCatId) {
      adapter.showToast('请先选择一只猫咪档案');
      return;
    }
    if (!this.data.images.length) {
      adapter.showToast('请至少上传一张照片或导入一张 AI 喵作');
      return;
    }
    const title = this.data.title.trim();
    const content = this.data.content.trim();
    if (!title && !content) {
      adapter.showToast('写个标题或配文再发布吧');
      return;
    }

    this.setData({ submitting: true });
    try {
      const firstWorkId = this.data.images.find((i) => i.workId)?.workId || null;
      await api.createCommunityPost({
        catId: this.data.selectedCatId,
        workId: firstWorkId,
        title: title || content.slice(0, 24),
        content,
        tags: this.data.selectedTags,
        imageAssetIds: this.data.images.map((i) => i.assetId),
        coverAspectRatio: 1.25
      });
      adapter.showToast('发布成功！已展示到喵广场', 'success');
      setTimeout(() => {
        adapter.navigateBack().catch(() => adapter.redirectTo('/subpackages/community/plaza/plaza'));
      }, 650);
    } catch (error) {
      adapter.showToast(error?.message || '发布失败，请稍后重试');
    } finally {
      this.setData({ submitting: false });
    }
  }
});
