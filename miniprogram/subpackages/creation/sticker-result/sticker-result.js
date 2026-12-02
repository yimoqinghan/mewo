const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const { asset } = require('../../../utils/assets');

function detectIsIOS() {
  try {
    const sys = adapter.getSystemInfoSync ? adapter.getSystemInfoSync() : {};
    return String(sys.platform || '').toLowerCase() === 'ios' || /ios|iphone|ipad/i.test(String(sys.system || ''));
  } catch {
    return false;
  }
}

Page({
  data: { loading: true, isIOS: detectIsIOS(), work: null, error: '', saving: false, sharing: false, showShareSheet: false, assets: { cloudSoft: asset('design-webp/cloud-soft.webp') } },
  async onLoad(options) {
    adapter.showShareMenu().catch(() => {});
    this.workId = options.id || '';
    if (!this.workId) return this.setData({ loading: false, error: '找不到这张贴纸' });
    await this.loadWork();
  },
  onShareAppMessage() {
    return {
      title: this.data.work?.title || '我的喵咪创意作品',
      path: `/subpackages/creation/sticker-result/sticker-result?id=${encodeURIComponent(this.workId || '')}`,
      imageUrl: this.data.work?.cover?.url || ''
    };
  },
  onShareTimeline() {
    return {
      title: this.data.work?.title || '我的喵咪创意作品',
      query: `id=${encodeURIComponent(this.workId || '')}`,
      imageUrl: this.data.work?.cover?.url || ''
    };
  },
  async loadWork() {
    try {
      const data = await api.getWork(this.workId);
      if (!data.work?.cover?.url) throw new Error('贴纸图片暂时无法读取，请稍后重试');
      const url = data.work.cover.url;
      const isGif = data.work.outputMime === 'image/gif'
        || data.work.templateKey === 'special-gif'
        || /\.gif(\?|$)/i.test(String(url || ''));
      this.setData({ loading: false, work: { ...data.work, isGif }, error: '' });
    } catch (error) { this.setData({ loading: false, error: error.message || '贴纸加载失败' }); }
  },
  async saveWork() {
    if (!this.data.work || this.data.saving) return;
    this.setData({ saving: true });
    try {
      await api.saveWork(this.workId);
      const app = getApp();
      if (app?.globalData) app.globalData._worksLastSyncedAt = 0;
      this.setData({ 'work.saved': true });
      adapter.showToast('已保存到喵作', 'success');
    }
    catch (error) { adapter.showToast(error.message || '保存失败，请重试'); }
    finally { this.setData({ saving: false }); }
  },
  async download() {
    if (!this.data.work || this.data.saving) return;
    this.setData({ saving: true });
    try {
      const url = this.data.work.cover.url;
      const isGif = this.data.work.outputMime === 'image/gif'
        || this.data.work.templateKey === 'special-gif'
        || /\.gif(\?|$)/i.test(String(url || ''));
      await adapter.downloadImageToAlbum(url, isGif ? 'gif' : 'png');
      adapter.showToast(isGif ? 'GIF 动图已保存到相册' : '已保存到相册', 'success');
    } catch (error) {
      if (!adapter.isCancel(error) && error?.code !== 'ALBUM_PERMISSION_DENIED') {
        const msg = error?.message || error?.errMsg || '保存失败，请重试';
        adapter.showModal({
          title: '保存未成功',
          content: msg,
          showCancel: false,
          confirmText: '知道了'
        }).catch(() => adapter.showToast(msg));
      }
    } finally {
      this.setData({ saving: false });
    }
  },
  openShareSheet() {
    if (!this.data.work) return;
    this.setData({ showShareSheet: true });
  },
  closeShareSheet() {
    this.setData({ showShareSheet: false });
  },
  async share() {
    this.openShareSheet();
  },
  preview() { if (this.data.work?.cover) adapter.previewImage(this.data.work.cover.url).catch(() => {}); },
  retry() { this.setData({ loading: true, error: '' }); this.loadWork(); },
  back() { adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index')); }
});
