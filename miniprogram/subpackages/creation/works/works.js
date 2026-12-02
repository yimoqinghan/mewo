const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const sound = require('../../../utils/sound');
const { asset } = require('../../../utils/assets');

const CATEGORY_META = [
  { id: 'all', label: '全部' },
  { id: 'emoji', label: '表情' },
  { id: 'gif', label: 'GIF' },
  { id: 'video', label: '视频' },
  { id: 'shape', label: '异形' },
  { id: 'ai', label: 'AI 生成' },
  { id: 'other', label: '其他' }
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

function getCategoryId(work) {
  const key = String(work.templateKey || work.type || '').toLowerCase();
  if (work.outputMime === 'video/mp4' || key.includes('video')) return 'video';
  if (work.outputMime === 'image/gif') return 'gif';
  if (key === 'special-emoji' || key.includes('emoji')) return 'emoji';
  if (key === 'special-gif' || key.includes('gif')) return 'gif';
  if (key === 'pet-sticker' || key === 'shape' || key.includes('shape')) return 'shape';
  if (key === 'ai-image' || key.includes('image') || key.includes('comic') || key.includes('dress')) return 'ai';
  return 'other';
}

function decorateWork(work) {
  const categoryId = getCategoryId(work);
  const category = CATEGORY_META.find((item) => item.id === categoryId);
  const inPlaza = Boolean(work.inPlaza || work.plazaPost?.status === 'published');
  const image = work.cover?.url || work.image || asset('design-webp/cat-home.webp');
  const isGif = work.outputMime === 'image/gif' || categoryId === 'gif' || /\.gif(\?|$)/i.test(String(image || ''));
  return {
    ...work,
    categoryId,
    categoryLabel: isGif && categoryId === 'emoji' ? '动图表情' : (category ? category.label : '其他'),
    inPlaza,
    image,
    posterUrl: work.cover?.posterUrl || '',
    previewVideoUrl: work.cover?.previewVideoUrl || '',
    isVideo: work.outputMime === 'video/mp4',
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
    plazaCount: 0,
    privateCount: 0,
    togglingId: '',
    categories: CATEGORY_META.map((item) => ({ ...item, count: 0 })),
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
    assets: { menuCat: asset('design-webp/cat-menu-perched.webp') }
  },

  updateFilter(
    works,
    selectedCategory = this.data.selectedCategory,
    visibilityFilter = this.data.visibilityFilter
  ) {
    const normalized = works.map(decorateWork);
    const plazaCount = normalized.filter((w) => w.inPlaza).length;
    const privateCount = normalized.length - plazaCount;
    const byVisibility = visibilityFilter === 'plaza'
      ? normalized.filter((w) => w.inPlaza)
      : visibilityFilter === 'private'
        ? normalized.filter((w) => !w.inPlaza)
        : normalized;
    const filteredWorks = selectedCategory === 'all'
      ? byVisibility
      : byVisibility.filter((work) => work.categoryId === selectedCategory);
    const categories = CATEGORY_META.map((item) => ({
      ...item,
      count: item.id === 'all' ? byVisibility.length : byVisibility.filter((work) => work.categoryId === item.id).length
    }));
    const { leftWorks, rightWorks } = splitMasonryColumns(filteredWorks);
    this.setData({
      works: normalized,
      filteredWorks,
      leftWorks,
      rightWorks,
      categories,
      selectedCategory,
      visibilityFilter,
      plazaCount,
      privateCount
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
    this.updateFilter(this.data.works, this.data.selectedCategory, next);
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
    if (work.isVideo) {
      adapter.showToast('视频类喵作暂不支持直接发布到广场');
      return;
    }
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
      adapter.showToast(nextInPlaza ? '已发布到喵广场' : '已取消发布，仅自己可见', 'success');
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
    if (id && work?.isVideo) return adapter.navigateTo(`/subpackages/creation/video-feed/video-feed?workId=${encodeURIComponent(id)}`, { animationType: 'none', animationDuration: 0 });
    if (id) adapter.navigateTo(`/subpackages/creation/sticker-result/sticker-result?id=${encodeURIComponent(id)}`);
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
    adapter.navigateTo('/subpackages/creation/create/create');
  }
});
