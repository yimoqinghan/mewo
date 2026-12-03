const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const sound = require('../../../utils/sound');
const { asset } = require('../../../utils/assets');
const {
  WORK_CATEGORIES,
  isVideoWork,
  isGifWork,
  getWorkCategoryId,
  getWorkTagLabel
} = require('../utils/work-category');

const CATEGORY_META = WORK_CATEGORIES;

const CREATE_OPTIONS = [
  {
    key: 'ai',
    categoryId: 'ai',
    title: 'AI 喵画',
    desc: '波普、绘本、水墨等多元风格美图',
    badge: '热门',
    tone: 'sky',
    icon: asset('submodule-icons-v2/create-comic.webp'),
    url: '/subpackages/creation/create/create'
  },
  {
    key: 'emoji-gif',
    categoryId: 'emoji-gif',
    title: '表情动图',
    desc: '循环动图、动图表情与聊天静态表情',
    badge: '斗图',
    tone: 'cream',
    icon: asset('submodule-icons-v2/create-emoji.webp'),
    url: '/subpackages/creation/special-create/special-create?type=gif'
  },
  {
    key: 'video',
    categoryId: 'video',
    title: 'AI 喵影',
    desc: '上传照片一键生成 5 秒电影级短片',
    badge: '电影感',
    tone: 'rose',
    icon: asset('submodule-icons-v2/create-ai-video.webp'),
    url: '/subpackages/creation/special-create/special-create?type=gif&video=1'
  },
  {
    key: 'capture',
    categoryId: '',
    title: '现拍一张',
    desc: '打开萌宠滤镜相机，拍完直接去创作',
    badge: '相机',
    tone: 'lilac',
    icon: asset('submodule-icons-v2/create-camera.webp'),
    url: '/subpackages/creation/capture/capture'
  }
];

function formatWorkTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '生成时间未知';
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}年${pad(date.getMonth() + 1)}月${pad(date.getDate())}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatShortWorkTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function splitMasonryColumns(items = []) {
  const left = [];
  const right = [];
  items.forEach((item, index) => {
    if (index % 2 === 0) left.push(item);
    else right.push(item);
  });
  return { leftWorks: left, rightWorks: right };
}

function decorateWork(work) {
  const inPlaza = Boolean(work.inPlaza || work.plazaPost?.status === 'published');
  const image = work.cover?.url || work.image || asset('design-webp/cat-home.webp');
  const isVideo = isVideoWork(work);
  const isGif = !isVideo && isGifWork(work, image);
  const categoryId = getWorkCategoryId(work, image);
  const categoryLabel = getWorkTagLabel(work, image);
  return {
    ...work,
    categoryId,
    categoryLabel,
    inPlaza,
    image,
    posterUrl: work.media?.posterUrl || work.cover?.posterUrl || '',
    videoUrl: work.media?.hlsUrl || work.media?.url || work.cover?.url || '',
    downloadVideoUrl: work.media?.downloadUrl || work.media?.url || work.cover?.url || '',
    previewVideoUrl: work.cover?.previewVideoUrl || '',
    isVideo,
    isGif,
    imageReady: isGif || Boolean(work.imageReady),
    imageError: Boolean(work.imageError),
    templateName: work.templateName || work.title || '宠物创作',
    catName: work.catName || (work.cats || []).map((cat) => cat.name).join('、') || '小猫咪',
    text: work.text || work.body || '把今天的可爱留住。',
    createdAtLabel: formatWorkTime(work.createdAt || work.created_at),
    shortTimeLabel: formatShortWorkTime(work.createdAt || work.created_at)
  };
}

Page({
  data: {
    works: [],
    filteredWorks: [],
    leftWorks: [],
    rightWorks: [],
    selectedCategory: 'all',
    visibilityFilter: 'all', // all | plaza | private
    togglingId: '',
    categories: CATEGORY_META.map((item) => ({ ...item })),
    loadingMore: false,
    hasMore: false,
    isIOS: (() => {
      try {
        const sys = adapter.getSystemInfoSync ? adapter.getSystemInfoSync() : {};
        return String(sys.platform || '').toLowerCase() === 'ios' || /ios|iphone|ipad/i.test(String(sys.system || ''));
      } catch {
        return false;
      }
    })(),
    playingGifMap: {},
    showCreateSheet: false,
    previewVideo: null,
    savingVideo: false,
    createOptions: CREATE_OPTIONS,
    assets: { menuCat: asset('design-webp/cat-menu-perched.webp') }
  },

  updateFilter(
    works,
    selectedCategory = this.data.selectedCategory,
    visibilityFilter = this.data.visibilityFilter
  ) {
    const normalized = works.map(decorateWork);
    const byVisibility = visibilityFilter === 'plaza'
      ? normalized.filter((w) => w.inPlaza)
      : visibilityFilter === 'private'
        ? normalized.filter((w) => !w.inPlaza)
        : normalized;
    const filteredWorks = selectedCategory === 'all'
      ? byVisibility
      : byVisibility.filter((work) => work.categoryId === selectedCategory);
    const categories = CATEGORY_META.map((item) => ({ ...item }));
    const { leftWorks, rightWorks } = splitMasonryColumns(filteredWorks);
    this.setData({
      works: normalized,
      filteredWorks,
      leftWorks,
      rightWorks,
      categories,
      selectedCategory,
      visibilityFilter
    }, () => this.setupGifObserver());
  },

  disconnectGifObserver() {
    if (this._gifObserver) {
      try { this._gifObserver.disconnect(); } catch {}
      this._gifObserver = null;
    }
  },

  setupGifObserver() {
    this.disconnectGifObserver();
    if (!(this.data.filteredWorks || []).some((w) => w.isGif)) return;
    if (typeof this.createIntersectionObserver !== 'function') return;
    const visibleSet = new Set();
    const observer = this.createIntersectionObserver({ observeAll: true });
    this._gifObserver = observer;
    observer.relativeToViewport({ top: 120, bottom: 120 }).observe('.js-gif-work', (res) => {
      const id = res?.dataset?.id;
      if (!id) return;
      if (res.intersectionRatio > 0) visibleSet.add(id);
      else visibleSet.delete(id);
      const nextMap = {};
      let count = 0;
      for (const gid of visibleSet) {
        if (count >= 2) break;
        nextMap[gid] = true;
        count += 1;
      }
      this.setData({ playingGifMap: nextMap });
    });
  },

  onHide() {
    this.disconnectGifObserver();
    if (this.data.showCreateSheet) {
      this.setData({ showCreateSheet: false });
    }
  },

  onUnload() {
    this.disconnectGifObserver();
  },

  selectCategory(event) {
    sound.soft();
    this.updateFilter(this.data.works, event.currentTarget.dataset.category || 'all', this.data.visibilityFilter);
  },

  selectVisibility(event) {
    sound.soft();
    const next = event.currentTarget.dataset.vis || 'all';
    this.updateFilter(this.data.works, 'all', next);
  },

  async togglePlaza(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || this.data.togglingId) return;
    sound.tap();
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录后管理广场展示');
      return api.openLogin && api.openLogin();
    }
    const work = this.data.works.find((item) => item.id === id);
    if (!work) return;
    const targetPublished = !work.inPlaza;
    this.setData({ togglingId: id });
    try {
      const res = await api.toggleWorkPlaza(id, targetPublished);
      const nextInPlaza = Boolean(res?.inPlaza);
      const nextWorks = this.data.works.map((item) => (
        item.id === id
          ? {
              ...item,
              inPlaza: nextInPlaza,
              visibility: res?.visibility || (nextInPlaza ? 'public' : 'private'),
              plazaPost: res?.plazaPost || item.plazaPost || null
            }
          : item
      ));
      storage.saveWorks(nextWorks);
      this.updateFilter(nextWorks, this.data.selectedCategory, this.data.visibilityFilter);
      adapter.showToast(
        nextInPlaza
          ? (work.isVideo ? '已发布到喵视频' : '已发布到喵广场')
          : '已取消发布，仅自己可见',
        'success'
      );
    } catch (error) {
      adapter.showToast(error?.message || '操作失败，请稍后重试');
    } finally {
      this.setData({ togglingId: '' });
    }
  },

  openWork(event) {
    const id = event.currentTarget.dataset.id;
    const work = this.data.works.find((item) => item.id === id);
    if (id) sound.tap();
    if (id && work?.isVideo) {
      const url = work.videoUrl || work.media?.hlsUrl || work.media?.url || work.image;
      if (!url) {
        adapter.showToast('视频地址不可用，请刷新重试');
        return;
      }
      this.setData({
        previewVideo: {
          id: work.id,
          title: work.templateName || 'AI 喵影',
          catName: work.catName || '小猫咪',
          url,
          downloadUrl: work.downloadVideoUrl || url,
          poster: work.posterUrl || ''
        }
      });
      return;
    }
    if (id) adapter.navigateTo(`/subpackages/creation/sticker-result/sticker-result?id=${encodeURIComponent(id)}`);
  },

  closeVideoPreview() {
    const ctx = adapter.createVideoContext('worksPreviewVideo');
    ctx?.pause?.();
    this.setData({ previewVideo: null, savingVideo: false });
  },

  async savePreviewVideo() {
    const target = this.data.previewVideo;
    if (!target?.downloadUrl || this.data.savingVideo) return;
    this.setData({ savingVideo: true });
    try {
      if (typeof adapter.saveVideoToPhotosAlbum === 'function') {
        const localPath = await adapter.downloadFile(target.downloadUrl, { extension: 'mp4' });
        await adapter.saveVideoToPhotosAlbum(localPath);
        adapter.showToast('视频已保存到相册', 'success');
      } else {
        await adapter.downloadFile(target.downloadUrl, { extension: 'mp4' });
        adapter.showToast('视频已下载', 'success');
      }
    } catch (error) {
      if (!adapter.isCancel(error)) {
        adapter.showToast(error?.message || '保存失败，请重试');
      }
    } finally {
      this.setData({ savingVideo: false });
    }
  },

  updateWorkImageState(event, state) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const isLoaded = state === 'loaded';
    const isError = state === 'error';
    const patch = {};
    const leftIdx = (this.data.leftWorks || []).findIndex((item) => item.id === id);
    if (leftIdx >= 0) {
      patch[`leftWorks[${leftIdx}].imageReady`] = isLoaded;
      patch[`leftWorks[${leftIdx}].imageError`] = isError;
    }
    const rightIdx = (this.data.rightWorks || []).findIndex((item) => item.id === id);
    if (rightIdx >= 0) {
      patch[`rightWorks[${rightIdx}].imageReady`] = isLoaded;
      patch[`rightWorks[${rightIdx}].imageError`] = isError;
    }
    const workIdx = (this.data.works || []).findIndex((item) => item.id === id);
    if (workIdx >= 0) {
      this.data.works[workIdx].imageReady = isLoaded;
      this.data.works[workIdx].imageError = isError;
    }
    if (Object.keys(patch).length) {
      this.setData(patch);
    }
  },

  handleWorkImageLoad(event) {
    this.updateWorkImageState(event, 'loaded');
  },

  handleWorkImageError(event) {
    this.updateWorkImageState(event, 'error');
  },

  onLoad() {
    if (api.isLoggedIn()) {
      const cached = storage.getWorks() || [];
      if (cached.length) {
        this.updateFilter(cached);
      }
    }
  },

  async onShow() {
    if (!api.isLoggedIn()) {
      this.updateFilter([]);
      this.nextCursor = '';
      this.setData({ loadingMore: false, hasMore: false });
      return;
    }
    const cached = storage.getWorks() || [];
    if (cached.length && !this.data.works.length) {
      this.updateFilter(cached);
    }
    const app = getApp();
    const lastSync = Number(app?.globalData?._worksLastSyncedAt || 0);
    const isFresh = cached.length > 0 && Date.now() - lastSync < 30000;
    if (!isFresh) {
      await this.loadWorks(true, { silent: cached.length > 0 });
    }
  },

  onPullDownRefresh() {
    this.loadWorks(true, { silent: false }).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  async loadWorks(reset = false, { silent = false } = {}) {
    if (this.data.loadingMore) return;
    if (!reset && !this.nextCursor) return;
    if (!silent) this.setData({ loadingMore: true });
    try {
      const data = await api.listWorks({ saved: true, limit: 16, before: reset ? '' : this.nextCursor });
      const prevReadyIds = new Set(
        (this.data.works || []).filter((w) => w.imageReady && !w.imageError).map((w) => w.id)
      );
      const incoming = (data.items || []).map((item) => ({
        ...item,
        imageReady: prevReadyIds.has(item.id)
      }));
      const works = reset ? incoming : [...this.data.works, ...incoming];
      this.nextCursor = data.nextCursor || '';
      storage.saveWorks(works);
      const app = getApp();
      if (app?.globalData) app.globalData._worksLastSyncedAt = Date.now();
      this.updateFilter(works);
      this.setData({ loadingMore: false, hasMore: Boolean(this.nextCursor) });
    } catch (error) {
      this.setData({ loadingMore: false });
      if (api.isLoginError(error)) {
        this.updateFilter([]);
        return;
      }
      if (reset) {
        this.nextCursor = '';
        this.updateFilter(storage.getWorks());
      }
      adapter.showToast(error.message || '作品加载失败，请重试');
    }
  },

  onReachBottom() {
    if (api.isLoggedIn() && this.nextCursor) this.loadWorks(false);
  },

  goCreate() {
    if (!api.isLoggedIn()) return api.openLogin();
    sound.tap();
    this.setData({ showCreateSheet: true });
  },

  closeCreateSheet() {
    if (!this.data.showCreateSheet) return;
    sound.soft();
    this.setData({ showCreateSheet: false });
  },

  selectCreateOption(event) {
    const key = event.currentTarget.dataset.key;
    const option = CREATE_OPTIONS.find((item) => item.key === key);
    if (!option) return;
    sound.tap();
    this.setData({ showCreateSheet: false });
    adapter.navigateTo(option.url);
  },

  stopTap() {}
});
