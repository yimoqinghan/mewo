const adapter = require('../../../utils/adapter');
const router = require('../../../utils/router');
const api = require('../../../services/api');

const SWIPE_DEL_WIDTH = 78; // px，滑动拉出红色删除按钮的宽度
const SWIPE_THRESHOLD = 32; // px，超过该距离自动吸附展开

const CATEGORY_META = {
  interaction: { label: '赞评互动', emoji: '♥' },
  social: { label: '结交好感', emoji: '💞' },
  notice: { label: '互助求助', emoji: '📢' },
  system: { label: '官方通知', emoji: '✦' }
};

function buildTabs(unread = {}) {
  return [
    { key: 'all', label: '全部', unread: Number(unread.total || 0) },
    { key: 'interaction', label: '赞评互动', unread: Number(unread.interaction || 0) },
    { key: 'social', label: '结交好感', unread: Number(unread.social || 0) },
    { key: 'notice', label: '互助求助', unread: Number(unread.notice || 0) },
    { key: 'system', label: '官方通知', unread: Number(unread.system || 0) }
  ];
}

function formatRelativeTime(ts) {
  const diff = Math.max(0, Date.now() - Number(ts || 0));
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatFullTime(ts) {
  const d = new Date(Number(ts || Date.now()));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function resolveTarget(item) {
  if (item.refType === 'post' && item.refId) {
    return {
      targetUrl: `/subpackages/community/post-detail/post-detail?id=${encodeURIComponent(item.refId)}`,
      actionLabel: '查看作品详情'
    };
  }
  if (item.refType === 'bond') {
    return {
      targetUrl: '/subpackages/community/bonds/bonds',
      actionLabel: '去处理结交'
    };
  }
  if (item.refType === 'cat') {
    return {
      targetUrl: '/subpackages/community/cat-directory/cat-directory',
      actionLabel: '去喵星球查看'
    };
  }
  if (item.refType === 'notice' && item.refId) {
    return {
      targetUrl: `/subpackages/community/notice-detail/notice-detail?id=${encodeURIComponent(item.refId)}`,
      actionLabel: '查看互助详情'
    };
  }
  if (item.refType === 'adoption' && item.refId) {
    return {
      targetUrl: `/subpackages/companion/adoption/adoption?id=${encodeURIComponent(item.refId)}`,
      actionLabel: item.type === 'adoption_celebration' ? '查看领养喜报 & 送祝福' : '查看领养详情'
    };
  }
  if (item.refType === 'work' && item.refId) {
    const isVideo = item.meta?.templateKey === 'special-video';
    return {
      targetUrl: isVideo
        ? `/subpackages/creation/video-feed/video-feed?workId=${encodeURIComponent(item.refId)}`
        : `/subpackages/creation/sticker-result/sticker-result?id=${encodeURIComponent(item.refId)}`,
      actionLabel: isVideo ? '立即观看喵视频' : '查看高清作品'
    };
  }
  return { targetUrl: '', actionLabel: '' };
}

function decorateMessage(item) {
  const meta = CATEGORY_META[item.category] || CATEGORY_META.system;
  const target = resolveTarget(item);
  return {
    ...item,
    categoryLabel: meta.label,
    iconEmoji: meta.emoji,
    timeLabel: formatRelativeTime(item.createdAt),
    fullTimeLabel: formatFullTime(item.createdAt),
    targetUrl: target.targetUrl,
    actionLabel: target.actionLabel,
    swipeOffset: 0,
    isSwiping: false
  };
}

Page({
  data: {
    loggedIn: false,
    activeCategory: 'all',
    tabs: buildTabs(),
    unread: { total: 0, interaction: 0, social: 0, notice: 0, system: 0 },
    items: [],
    loading: false,
    loadingMore: false,
    hasMore: false,
    detailMessage: null
  },

  onLoad(options) {
    adapter.setNavigationBarColor({ frontColor: '#20243C', backgroundColor: '#EAF3FF' }).catch(() => {});
    if (options?.category && ['all', 'interaction', 'social', 'notice', 'system'].includes(options.category)) {
      this.setData({ activeCategory: options.category });
    }
  },

  onShow() {
    const loggedIn = Boolean(api.isLoggedIn && api.isLoggedIn());
    this.setData({ loggedIn });
    if (loggedIn) {
      this.loadMessages(true);
    }
  },

  onPullDownRefresh() {
    if (!this.data.loggedIn) {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
      return;
    }
    this.loadMessages(true).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  onReachBottom() {
    if (!this.data.hasMore || this.data.loading || this.data.loadingMore) return;
    this.loadMessages(false);
  },

  noop() {},

  closeAllSwipes(exceptId = '') {
    const hasOpen = this.data.items.some((x) => x.id !== exceptId && (x.swipeOffset || 0) !== 0);
    if (!hasOpen) return;
    const items = this.data.items.map((x) => (
      x.id === exceptId ? x : { ...x, swipeOffset: 0, isSwiping: false }
    ));
    this.setData({ items });
  },

  onPageTap() {
    this.closeAllSwipes();
  },

  onCardTouchStart(event) {
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    const id = event.currentTarget.dataset.id;
    const item = this.data.items.find((x) => x.id === id);
    if (!item) return;

    this.closeAllSwipes(id);
    this._swipe = {
      id,
      startX: touch.clientX,
      startY: touch.clientY,
      startOffset: Number(item.swipeOffset || 0),
      lastOffset: Number(item.swipeOffset || 0),
      locked: null,
      moved: false
    };
  },

  onCardTouchMove(event) {
    if (!this._swipe) return;
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - this._swipe.startX;
    const dy = touch.clientY - this._swipe.startY;

    if (!this._swipe.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      this._swipe.locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (this._swipe.locked !== 'x') return;

    this._swipe.moved = true;
    const nextOffset = Math.max(-SWIPE_DEL_WIDTH, Math.min(SWIPE_DEL_WIDTH, this._swipe.startOffset + dx));
    this._swipe.lastOffset = nextOffset;

    const index = this.data.items.findIndex((x) => x.id === this._swipe.id);
    if (index < 0) return;
    this.setData({
      [`items[${index}].swipeOffset`]: Math.round(nextOffset),
      [`items[${index}].isSwiping`]: true
    });
  },

  onCardTouchEnd() {
    const swipe = this._swipe;
    this._swipe = null;
    if (!swipe || swipe.locked !== 'x') return;

    const index = this.data.items.findIndex((x) => x.id === swipe.id);
    if (index < 0) return;

    let finalOffset = 0;
    if (swipe.lastOffset >= SWIPE_THRESHOLD) {
      finalOffset = SWIPE_DEL_WIDTH;
    } else if (swipe.lastOffset <= -SWIPE_THRESHOLD) {
      finalOffset = -SWIPE_DEL_WIDTH;
    }

    if (swipe.moved) {
      this._justSwiped = true;
      clearTimeout(this._swipeResetTimer);
      this._swipeResetTimer = setTimeout(() => {
        this._justSwiped = false;
      }, 160);
    }

    this.setData({
      [`items[${index}].swipeOffset`]: finalOffset,
      [`items[${index}].isSwiping`]: false
    });
  },

  async loadMessages(reset = true) {
    if (reset) this.setData({ loading: true });
    else this.setData({ loadingMore: true });

    const offset = reset ? 0 : this.data.items.length;
    try {
      const res = await api.listNotifications({
        category: this.data.activeCategory,
        limit: 30,
        offset
      });
      const unread = res?.unread || this.data.unread;
      const incoming = (Array.isArray(res?.items) ? res.items : []).map(decorateMessage);
      const merged = reset ? incoming : [...this.data.items, ...incoming];
      this.setData({
        items: merged,
        hasMore: Boolean(res?.hasMore),
        unread,
        tabs: buildTabs(unread)
      });
    } catch (error) {
      adapter.showToast(error?.message || '加载消息失败');
    } finally {
      this.setData({ loading: false, loadingMore: false });
    }
  },

  onSelectCategory(event) {
    const key = event.currentTarget.dataset.key;
    if (!key || key === this.data.activeCategory) return;
    this.setData({ activeCategory: key, detailMessage: null }, () => this.loadMessages(true));
  },

  async onTapMessage(event) {
    if (this._justSwiped) return;
    const id = event.currentTarget.dataset.id;
    const msg = this.data.items.find((x) => x.id === id);
    if (!msg) return;

    // 若当前消息或其它消息处于滑开状态，点击优先收起
    if ((msg.swipeOffset || 0) !== 0) {
      this.closeAllSwipes();
      return;
    }
    this.closeAllSwipes();

    const readMsg = { ...msg, isUnread: false };
    this.setData({ detailMessage: readMsg });

    if (msg.isUnread) {
      api.markNotificationRead(id)
        .then((res) => {
          const unread = res?.unread || this.data.unread;
          const items = this.data.items.map((x) => (x.id === id ? { ...x, isUnread: false } : x));
          this.setData({ items, unread, tabs: buildTabs(unread) });
        })
        .catch(() => {});
    }
  },

  closeDetailModal() {
    this.setData({ detailMessage: null });
  },

  onJumpFromDetail() {
    const msg = this.data.detailMessage;
    if (!msg || !msg.targetUrl) {
      this.closeDetailModal();
      return;
    }
    const url = msg.targetUrl;
    this.setData({ detailMessage: null });
    router.push(url);
  },

  async onDeleteFromDetail(event) {
    const id = event.currentTarget.dataset.id || this.data.detailMessage?.id;
    if (!id) return;
    this.setData({ detailMessage: null });
    await this.deleteMessageById(id);
  },

  async onReadAll() {
    try {
      const res = await api.markAllNotificationsRead(this.data.activeCategory);
      const unread = res?.unread || { total: 0, interaction: 0, social: 0, notice: 0, system: 0 };
      const items = this.data.items.map((x) => ({ ...x, isUnread: false }));
      this.setData({ items, unread, tabs: buildTabs(unread) });
      adapter.showToast('已全部标为已读', 'success');
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  async deleteMessageById(id) {
    try {
      const res = await api.deleteNotification(id);
      const unread = res?.unread || this.data.unread;
      const items = this.data.items.filter((x) => x.id !== id);
      this.setData({ items, unread, tabs: buildTabs(unread) });
      adapter.showToast('已删除');
    } catch (error) {
      adapter.showToast(error?.message || '删除失败');
    }
  },

  async onDeleteMessage(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    await this.deleteMessageById(id);
  },

  async onClearRead() {
    const modal = await adapter.showModal({
      title: '清理已读消息？',
      content: '将删除当前分类下所有已读消息，未读消息会被保留。',
      confirmText: '确认清理',
      cancelText: '取消'
    }).catch(() => ({ confirm: false }));
    if (!modal?.confirm) return;
    try {
      const res = await api.clearNotifications({ mode: 'read', category: this.data.activeCategory });
      adapter.showToast(`已清理 ${res?.clearedCount || 0} 条已读消息`);
      this.loadMessages(true);
    } catch (error) {
      adapter.showToast(error?.message || '清理失败');
    }
  },

  openLogin() {
    if (api.openLogin) api.openLogin();
    else adapter.navigateTo('/pages/login/login');
  }
});
