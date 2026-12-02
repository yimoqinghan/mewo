const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const listCache = require('../../../utils/list-cache');
const sound = require('../../../utils/sound');
const { asset } = require('../../../utils/assets');

const MAIN_TABS = [
  { key: 'recommend', label: '推荐' },
  { key: 'goodie', label: '好物' },
  { key: 'following', label: '关注' },
  { key: 'latest', label: '最新' }
];

const PERSONAL_TABS = [
  { key: 'liked', label: '赞过', icon: '♥' },
  { key: 'favorited', label: '收藏', icon: '★' },
  { key: 'mine', label: '我的笔记', icon: '✎' }
];

const GOODIE_CATEGORIES = ['', '主粮', '零食冻干', '猫砂', '玩具', '日用', '保健'];

function resolveVerdictTone(verdict = '') {
  if (verdict.includes('避坑')) return 'warn';
  if (verdict.includes('回购')) return 'buy';
  return 'love';
}

const STAGGER_RATIOS_WORK = [1.0, 1.28, 0.88, 1.18];
const STAGGER_RATIOS_NOTE = [1.26, 0.96, 1.34, 1.08];

function hashString(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function resolveCardRatio(item, index) {
  const raw = Number(item.coverAspectRatio);
  const isPureWork = Boolean(item.isPureWork || (item.workId && String(item.content || '').trim().length <= 16));
  // 若发布时写入了真实非默认比例，尊重原图比例（限制在优雅区间内）
  if (raw && Math.abs(raw - 1.25) > 0.04) {
    return Math.max(0.78, Math.min(1.42, Number(raw.toFixed(2))));
  }
  const palette = isPureWork ? STAGGER_RATIOS_WORK : STAGGER_RATIOS_NOTE;
  const seed = hashString(String(item.id || index)) + index;
  return palette[seed % palette.length];
}

function splitMasonry(items = []) {
  const left = [];
  const right = [];
  let leftWeight = 0;
  let rightWeight = 0;
  items.forEach((item, index) => {
    const isPureWork = Boolean(item.isPureWork || (item.workId && String(item.content || '').trim().length <= 16));
    const ratio = resolveCardRatio(item, index);
    // ratio = height / width，CSS aspect-ratio 为 width / height
    const mediaAspectCss = `${(1 / ratio).toFixed(3)}`;
    const primaryTag = Array.isArray(item.tags) && item.tags.length ? item.tags[0] : '';
    const isGif = Boolean(item.coverIsGif || /\.gif(\?|$)/i.test(String(item.coverUrl || '')));
    const decorated = {
      ...item,
      isPureWork,
      isGif,
      previewVideoUrl: item.coverPreviewVideoUrl || (item.images && item.images[0] && item.images[0].previewVideoUrl) || '',
      imgLoaded: isGif || Boolean(item.imgLoaded),
      primaryTag,
      mediaAspectCss: isGif ? '1' : mediaAspectCss,
      verdictTone: item.goodieMeta ? resolveVerdictTone(item.goodieMeta.verdict) : 'love'
    };
    const bodyWeight = isPureWork ? 0.24 : (item.postType === 'goodie' ? 0.68 : (primaryTag ? 0.56 : 0.46));
    if (leftWeight <= rightWeight) {
      left.push(decorated);
      leftWeight += ratio + bodyWeight;
    } else {
      right.push(decorated);
      rightWeight += ratio + bodyWeight;
    }
  });
  return { left, right };
}

Page({
  data: {
    mainTabs: MAIN_TABS,
    personalTabs: PERSONAL_TABS,
    activeTab: 'recommend',
    isPersonalTab: false,
    personalTabLabel: '我的',
    showMineMenu: false,
    goodieCategories: GOODIE_CATEGORIES,
    activeGoodieCategory: '',
    searchQuery: '',
    items: [],
    leftCol: [],
    rightCol: [],
    loading: false,
    loadingMore: false,
    hasMore: true,
    requiresLogin: false,
    playingGifMap: {},
    incomingBondsCount: 0,
    defaultAvatar: asset('design-webp/cat-home.webp'),
    planetIcon: asset('directory/meow-planet-icon.png'),
    statusBarHeight: 44,
    isIOS: false
  },

  onLoad() {
    const sys = adapter.getSystemInfoSync ? adapter.getSystemInfoSync() : {};
    const isIOS = String(sys.platform || '').toLowerCase() === 'ios' || /ios|iphone|ipad/i.test(String(sys.system || ''));
    this.setData({ statusBarHeight: sys.statusBarHeight || 44, isIOS });
    adapter.setNavigationBarColor({ frontColor: '#1F2544', backgroundColor: '#F7F8FA' }).catch(() => {});
    this.loadFeed(true);
  },

  onUnload() {
    this.disconnectGifObserver();
  },

  onHide() {
    this.disconnectGifObserver();
  },

  onShow() {
    if (this._shouldRefreshOnShow) {
      this._shouldRefreshOnShow = false;
      listCache.invalidatePrefix('plaza:');
      this.loadFeed(true, { force: true });
    } else if (this.data.items.some((x) => x.isGif)) {
      this.setupGifObserver();
    }
  },

  onPullDownRefresh() {
    listCache.invalidatePrefix('plaza:');
    this.loadFeed(true, { force: true }).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  disconnectGifObserver() {
    if (this._gifObserver) {
      try { this._gifObserver.disconnect(); } catch {}
      this._gifObserver = null;
    }
  },

  setupGifObserver() {
    this.disconnectGifObserver();
    const gifItems = (this.data.items || []).filter((x) => x.isGif);
    if (!gifItems.length || typeof this.createIntersectionObserver !== 'function') return;
    const visibleSet = new Set();
    const observer = this.createIntersectionObserver({ observeAll: true });
    this._gifObserver = observer;
    observer.relativeToViewport({ top: 120, bottom: 120 }).observe('.js-gif-card', (res) => {
      const id = res?.dataset?.id;
      if (!id) return;
      if (res.intersectionRatio > 0) visibleSet.add(id);
      else visibleSet.delete(id);
      // 同一视口最多同时激活 2 个 GIF，滑出视口切回 15KB 静态首帧，保护 iOS 内存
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

  getCacheKey() {
    const goodieCat = this.data.activeTab === 'goodie' ? this.data.activeGoodieCategory : '';
    return `plaza:${this.data.activeTab}:${goodieCat}:${String(this.data.searchQuery || '').trim()}`;
  },

  onReachBottom() {
    if (!this.data.hasMore || this.data.loading || this.data.loadingMore) return;
    this.loadFeed(false);
  },

  async refreshBondBadge() {
    if (!api.isLoggedIn || !api.isLoggedIn() || !api.listCatBonds) {
      this.setData({ incomingBondsCount: 0 });
      return;
    }
    try {
      const data = await api.listCatBonds();
      this.setData({ incomingBondsCount: Number(data?.summary?.incomingCount || 0) });
    } catch (error) {
      // 忽略静默徽标刷新错误
    }
  },

  async loadFeed(reset = true, { force = false } = {}) {
    const cacheKey = this.getCacheKey();
    if (reset && !force) {
      const cached = listCache.get(cacheKey, 60 * 1000);
      if (cached) {
        this.setData({
          items: cached.items,
          leftCol: cached.leftCol,
          rightCol: cached.rightCol,
          hasMore: cached.hasMore,
          requiresLogin: false,
          loading: false,
          loadingMore: false
        }, () => this.setupGifObserver());
        return;
      }
    }

    if (reset) {
      this.setData({ loading: true, requiresLogin: false });
    } else {
      this.setData({ loadingMore: true });
    }

    const offset = reset ? 0 : this.data.items.length;
    try {
      const res = await api.listCommunityPosts({
        tab: this.data.activeTab,
        goodieCategory: this.data.activeTab === 'goodie' ? this.data.activeGoodieCategory : '',
        q: this.data.searchQuery,
        limit: 12,
        offset
      });
      if (res?.requiresLogin) {
        this.setData({
          items: [],
          leftCol: [],
          rightCol: [],
          hasMore: false,
          requiresLogin: true
        });
        return;
      }
      const prevLoaded = new Set((this.data.items || []).filter((x) => x.imgLoaded).map((x) => x.id));
      const nextRaw = (Array.isArray(res?.items) ? res.items : []).map((x) => ({
        ...x,
        imgLoaded: prevLoaded.has(x.id)
      }));
      const merged = reset ? nextRaw : [...this.data.items, ...nextRaw];
      const { left, right } = splitMasonry(merged);
      const hasMore = Boolean(res?.hasMore);
      listCache.set(cacheKey, { items: merged, leftCol: left, rightCol: right, hasMore });
      this.setData({
        items: merged,
        leftCol: left,
        rightCol: right,
        hasMore,
        requiresLogin: false
      }, () => this.setupGifObserver());
    } catch (error) {
      adapter.showToast(error?.message || '广场加载失败，请稍后重试');
    } finally {
      this.setData({ loading: false, loadingMore: false });
    }
  },

  onSelectTab(event) {
    const key = event.currentTarget.dataset.key;
    if (!key) return;
    if (key === this.data.activeTab && !this.data.showMineMenu) return;
    sound.soft();
    this.setData({
      activeTab: key,
      isPersonalTab: false,
      personalTabLabel: '我的',
      showMineMenu: false,
      activeGoodieCategory: ''
    }, () => this.loadFeed(true));
  },

  toggleMineMenu() {
    sound.soft();
    this.setData({ showMineMenu: !this.data.showMineMenu });
  },

  closeMineMenu() {
    this.setData({ showMineMenu: false });
  },

  onSelectPersonalTab(event) {
    const key = event.currentTarget.dataset.key;
    const found = PERSONAL_TABS.find((t) => t.key === key);
    if (!found) return;
    sound.soft();
    this.setData({
      activeTab: key,
      isPersonalTab: true,
      personalTabLabel: found.label,
      showMineMenu: false,
      activeGoodieCategory: ''
    }, () => this.loadFeed(true));
  },

  noop() {},

  onSelectGoodieCategory(event) {
    const cat = String(event.currentTarget.dataset.cat || '');
    if (cat === this.data.activeGoodieCategory) return;
    sound.soft();
    this.setData({ activeGoodieCategory: cat }, () => this.loadFeed(true));
  },

  onSearchInput(event) {
    this.setData({ searchQuery: event.detail.value || '' });
  },

  onSearchConfirm() {
    this.loadFeed(true);
  },

  clearSearch() {
    this.setData({ searchQuery: '' }, () => this.loadFeed(true));
  },

  onPostImgLoad(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const leftIdx = this.data.leftCol.findIndex((i) => i.id === id);
    if (leftIdx >= 0 && !this.data.leftCol[leftIdx].imgLoaded) {
      this.setData({ [`leftCol[${leftIdx}].imgLoaded`]: true });
    }
    const rightIdx = this.data.rightCol.findIndex((i) => i.id === id);
    if (rightIdx >= 0 && !this.data.rightCol[rightIdx].imgLoaded) {
      this.setData({ [`rightCol[${rightIdx}].imgLoaded`]: true });
    }
    const item = this.data.items.find((i) => i.id === id);
    if (item) item.imgLoaded = true;
  },

  openDetail(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    sound.tap();
    this._shouldRefreshOnShow = true;
    adapter.navigateTo(`/subpackages/community/post-detail/post-detail?id=${encodeURIComponent(id)}`);
  },

  async onToggleLike(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    sound.pop();
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录后点赞');
      api.openLogin && api.openLogin();
      return;
    }
    try {
      const res = await api.toggleCommunityLike(id);
      const items = this.data.items.map((item) => (
        item.id === id
          ? { ...item, liked: res.liked, likeCount: res.likeCount }
          : item
      ));
      const { left, right } = splitMasonry(items);
      this.setData({ items, leftCol: left, rightCol: right });
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  openPublish() {
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录后发布作品');
      api.openLogin && api.openLogin();
      return;
    }
    this._shouldRefreshOnShow = true;
    const modeQuery = this.data.activeTab === 'goodie' ? '?mode=goodie' : '';
    adapter.navigateTo(`/subpackages/community/post-publish/post-publish${modeQuery}`);
  },

  openBonds() {
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录查看猫咪亲密关系');
      api.openLogin && api.openLogin();
      return;
    }
    adapter.navigateTo('/subpackages/community/bonds/bonds');
  },

  openDirectory() {
    adapter.navigateTo('/subpackages/community/cat-directory/cat-directory');
  },

  openNotices() {
    adapter.navigateTo('/subpackages/community/notices/notices');
  },

  openAdoption() {
    adapter.navigateTo('/subpackages/companion/adoption/adoption');
  },

  openLogin() {
    api.openLogin ? api.openLogin() : adapter.navigateTo('/pages/login/login');
  },

  goBack() {
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
  }
});
