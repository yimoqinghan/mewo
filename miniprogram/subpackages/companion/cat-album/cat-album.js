const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');

function groupByMonth(items) {
  const map = new Map();
  (items || []).forEach((item) => {
    const rawDate = item.takenAt ? new Date(item.takenAt) : new Date(Number(item.createdAt || Date.now()));
    const valid = !Number.isNaN(rawDate.getTime());
    const y = valid ? rawDate.getFullYear() : new Date().getFullYear();
    const m = valid ? rawDate.getMonth() + 1 : new Date().getMonth() + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const label = `${y}年${m}月`;
    if (!map.has(key)) {
      map.set(key, { monthKey: key, monthLabel: label, photos: [] });
    }
    map.get(key).photos.push(item);
  });
  return Array.from(map.values());
}

Page({
  data: {
    catId: '',
    catName: '',
    pageTitle: '真实生活照',
    isOwner: false,
    total: 0,
    items: [],
    groups: [],
    loading: false,
    loadingMore: false,
    hasMore: false,
    manageMode: false,
    uploading: false,
    uploadProgressText: '正在上传…'
  },

  onLoad(options) {
    adapter.setNavigationBarColor({ frontColor: '#20243C', backgroundColor: '#EAF3FF' }).catch(() => {});
    const catId = decodeURIComponent(options?.catId || '');
    const catName = decodeURIComponent(options?.catName || '');
    this.setData({
      catId,
      catName,
      pageTitle: catName ? `${catName}的生活照` : '真实生活照'
    });
    if (catId) {
      this.loadPhotos(true);
    }
  },

  onPullDownRefresh() {
    this.loadPhotos(true).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  onReachBottom() {
    if (!this.data.hasMore || this.data.loading || this.data.loadingMore) return;
    this.loadPhotos(false);
  },

  async loadPhotos(reset = true) {
    if (!this.data.catId) return;
    if (reset) this.setData({ loading: true });
    else this.setData({ loadingMore: true });

    const offset = reset ? 0 : this.data.items.length;
    try {
      const res = await api.listCatLifePhotos(this.data.catId, { limit: 30, offset });
      const incoming = Array.isArray(res?.items) ? res.items : [];
      const merged = reset ? incoming : [...this.data.items, ...incoming];
      const catName = res?.cat?.name || this.data.catName;
      this.setData({
        catName,
        pageTitle: catName ? `${catName}的生活照` : '真实生活照',
        isOwner: Boolean(res?.isOwner),
        total: Number(res?.total || merged.length),
        hasMore: Boolean(res?.hasMore),
        items: merged,
        groups: groupByMonth(merged)
      });
    } catch (error) {
      adapter.showToast(error?.message || '加载相册失败');
    } finally {
      this.setData({ loading: false, loadingMore: false });
    }
  },

  toggleManageMode() {
    this.setData({ manageMode: !this.data.manageMode });
  },

  onPreviewPhoto(event) {
    if (this.data.manageMode) return;
    const url = event.currentTarget.dataset.url;
    if (!url) return;
    const urls = this.data.items.map((x) => x.url).filter(Boolean);
    adapter.previewImage(url, urls).catch(() => {});
  },

  async onUploadPhotos() {
    if (this.data.uploading || !this.data.catId) return;
    try {
      const paths = await adapter.chooseImages(['album', 'camera'], 9);
      if (!paths || !paths.length) return;

      this.setData({ uploading: true, uploadProgressText: `上传中 1/${paths.length}…` });
      const uploadedItems = [];
      for (let i = 0; i < paths.length; i += 1) {
        this.setData({ uploadProgressText: `上传中 ${i + 1}/${paths.length}…` });
        const assetId = await api.uploadImage(paths[i], 'input');
        if (assetId) uploadedItems.push({ assetId });
      }
      if (!uploadedItems.length) {
        adapter.showToast('未成功上传照片，请重试');
        return;
      }

      const res = await api.addCatLifePhotos(this.data.catId, uploadedItems);
      const added = Array.isArray(res?.items) ? res.items : [];
      const merged = [...added, ...this.data.items];
      this.setData({
        items: merged,
        groups: groupByMonth(merged),
        total: Number(res?.total || merged.length)
      });
      adapter.showToast(`已添加 ${added.length} 张生活照`, 'success');
    } catch (error) {
      if (error && /cancel/i.test(String(error.errMsg || error.message || ''))) return;
      adapter.showToast(error?.message || '上传失败，请重试');
    } finally {
      this.setData({ uploading: false, uploadProgressText: '正在上传…' });
    }
  },

  async onDeletePhoto(event) {
    const photoId = event.currentTarget.dataset.id;
    if (!photoId) return;
    const modal = await adapter.showModal({
      title: '删除这张生活照？',
      content: '删除后将不再展示在猫咪档案与喵星球相册中。',
      confirmText: '确认删除',
      cancelText: '取消'
    }).catch(() => ({ confirm: false }));
    if (!modal?.confirm) return;

    try {
      const res = await api.deleteCatLifePhoto(this.data.catId, photoId);
      const nextItems = this.data.items.filter((x) => x.id !== photoId);
      this.setData({
        items: nextItems,
        groups: groupByMonth(nextItems),
        total: Number(res?.total ?? nextItems.length),
        manageMode: nextItems.length ? this.data.manageMode : false
      });
      adapter.showToast('已删除');
    } catch (error) {
      adapter.showToast(error?.message || '删除失败');
    }
  }
});
