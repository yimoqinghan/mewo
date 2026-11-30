const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

const TABS = [
  { key: 'recommend', label: '推荐' },
  { key: 'following', label: '关注' },
  { key: 'latest', label: '最新' },
  { key: 'liked', label: '赞过' },
  { key: 'favorited', label: '收藏' },
  { key: 'mine', label: '我的笔记' }
];

function splitMasonry(items = []) {
  const left = [];
  const right = [];
  let leftWeight = 0;
  let rightWeight = 0;
  items.forEach((item) => {
    const ratio = Number(item.coverAspectRatio) || 1.2;
    if (leftWeight <= rightWeight) {
      left.push(item);
      leftWeight += ratio + 0.45;
    } else {
      right.push(item);
      rightWeight += ratio + 0.45;
    }
  });
  return { left, right };
}

Page({
  data: {
    tabs: TABS,
    activeTab: 'recommend',
    searchQuery: '',
    items: [],
    leftCol: [],
    rightCol: [],
    loading: false,
    loadingMore: false,
    hasMore: true,
    requiresLogin: false,
    incomingBondsCount: 0,
    defaultAvatar: asset('design-webp/cat-home.webp'),
    statusBarHeight: 44
  },

  onLoad() {
    const sys = adapter.getSystemInfoSync ? adapter.getSystemInfoSync() : {};
    this.setData({ statusBarHeight: sys.statusBarHeight || 44 });
    adapter.setNavigationBarColor({ frontColor: '#1F2544', backgroundColor: '#F7F8FA' }).catch(() => {});
    this.loadFeed(true);
  },

  onShow() {
    this.refreshBondBadge();
    if (this._shouldRefreshOnShow) {
      this._shouldRefreshOnShow = false;
      this.loadFeed(true);
    }
  },

  onPullDownRefresh() {
    this.loadFeed(true).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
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

  async loadFeed(reset = true) {
    if (reset) {
      this.setData({ loading: true, requiresLogin: false });
    } else {
      this.setData({ loadingMore: true });
    }

    const offset = reset ? 0 : this.data.items.length;
    try {
      const res = await api.listCommunityPosts({
        tab: this.data.activeTab,
        q: this.data.searchQuery,
        limit: 20,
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
      this.setData({
        items: merged,
        leftCol: left,
        rightCol: right,
        hasMore: Boolean(res?.hasMore),
        requiresLogin: false
      });
    } catch (error) {
      adapter.showToast(error?.message || '广场加载失败，请稍后重试');
    } finally {
      this.setData({ loading: false, loadingMore: false });
    }
  },

  onSelectTab(event) {
    const key = event.currentTarget.dataset.key;
    if (!key || key === this.data.activeTab) return;
    this.setData({ activeTab: key }, () => this.loadFeed(true));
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
    this._shouldRefreshOnShow = true;
    adapter.navigateTo(`/subpackages/community/post-detail/post-detail?id=${encodeURIComponent(id)}`);
  },

  async onToggleLike(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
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
    adapter.navigateTo('/subpackages/community/post-publish/post-publish');
  },

  openBonds() {
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录查看猫咪亲密关系');
      api.openLogin && api.openLogin();
      return;
    }
    adapter.navigateTo('/subpackages/community/bonds/bonds');
  },

  openNotices() {
    adapter.navigateTo('/subpackages/community/notices/notices');
  },

  openLogin() {
    api.openLogin ? api.openLogin() : adapter.navigateTo('/pages/login/login');
  },

  goBack() {
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
  }
});
