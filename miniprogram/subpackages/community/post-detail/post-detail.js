const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const listCache = require('../../../utils/list-cache');
const router = require('../../../utils/router');
const { asset } = require('../../../utils/assets');

const RELATION_TYPES = [
  { key: 'cp', label: '喵缘 CP', badge: '💞', desc: '灵魂伴侣 · 天生一对' },
  { key: 'bestie', label: '铁瓷闺蜜', badge: '👯', desc: '贴贴搭子 · 秘密共享' },
  { key: 'sibling', label: '结义兄妹', badge: '🐾', desc: '异父异母 · 互相罩着' },
  { key: 'mentor', label: '师徒搭档', badge: '👑', desc: '前辈带飞 · 喵界传承' },
  { key: 'neighbor', label: '干饭邻居', badge: '🏠', desc: '云端串门 · 一起炫饭' }
];

function formatTime(ts) {
  const d = new Date(ts || Date.now());
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

Page({
  data: {
    postId: '',
    loading: true,
    post: null,
    comments: [],
    currentImageIndex: 0,
    commentText: '',
    sendingComment: false,
    defaultAvatar: asset('design-webp/cat-home.webp'),
    statusBarHeight: 44,
    isIOS: false,
    isRootPage: false,
    showShareSheet: false,
    // 亲密关系绑定弹窗状态
    showBondModal: false,
    myCats: [],
    selectedMyCatId: '',
    relationTypes: RELATION_TYPES,
    selectedRelation: 'cp',
    customTitle: '',
    bondMessage: '',
    submittingBond: false
  },

  onLoad(options) {
    adapter.showShareMenu().catch(() => {});
    const sys = adapter.getSystemInfoSync ? adapter.getSystemInfoSync() : {};
    const isIOS = String(sys.platform || '').toLowerCase() === 'ios' || /ios|iphone|ipad/i.test(String(sys.system || ''));
    this.setData({
      postId: options.id || '',
      statusBarHeight: sys.statusBarHeight || 44,
      isIOS,
      isRootPage: router.isRootPage()
    });
    adapter.setNavigationBarColor({ frontColor: '#20243C', backgroundColor: '#FFFFFF' }).catch(() => {});
    this.loadDetail();
  },

  async loadDetail() {
    if (!this.data.postId) return;
    this.setData({ loading: true });
    try {
      const res = await api.getCommunityPost(this.data.postId);
      const post = res?.post ? {
        ...res.post,
        timeText: formatTime(res.post.createdAt)
      } : null;
      const comments = (res?.comments || []).map((c) => ({
        ...c,
        timeText: formatTime(c.createdAt)
      }));
      this.setData({ post, comments });
    } catch (error) {
      adapter.showToast(error?.message || '加载作品失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  onSwiperChange(event) {
    this.setData({ currentImageIndex: event.detail.current || 0 });
  },

  previewImages(event) {
    const urls = (this.data.post?.images || []).map((img) => img.url).filter(Boolean);
    const current = event.currentTarget.dataset.url || urls[0];
    if (urls.length && adapter.previewImage) {
      adapter.previewImage({ current, urls });
    }
  },

  ensureLoggedIn(tip = '请先登录') {
    if (api.isLoggedIn && api.isLoggedIn()) return true;
    adapter.showToast(tip);
    api.openLogin && api.openLogin();
    return false;
  },

  async onToggleFollow() {
    if (!this.ensureLoggedIn('请先登录后关注')) return;
    const post = this.data.post;
    if (!post || post.isOwner) return;
    try {
      const res = await api.toggleCommunityFollow(post.author.id);
      this.setData({ 'post.isFollowingAuthor': Boolean(res?.following) });
      adapter.showToast(res?.following ? '已关注' : '已取消关注');
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  async onToggleLike() {
    if (!this.ensureLoggedIn('请先登录后点赞')) return;
    try {
      const res = await api.toggleCommunityLike(this.data.postId);
      this.setData({
        'post.liked': res.liked,
        'post.likeCount': res.likeCount
      });
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  async onToggleFavorite() {
    if (!this.ensureLoggedIn('请先登录后收藏')) return;
    try {
      const res = await api.toggleCommunityFavorite(this.data.postId);
      this.setData({
        'post.favorited': res.favorited,
        'post.favoriteCount': res.favoriteCount
      });
      adapter.showToast(res.favorited ? '已收藏' : '已取消收藏');
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  onCommentInput(event) {
    this.setData({ commentText: event.detail.value || '' });
  },

  async submitComment() {
    if (!this.ensureLoggedIn('请先登录后发表评论')) return;
    const text = this.data.commentText.trim();
    if (!text || this.data.sendingComment) return;
    this.setData({ sendingComment: true });
    try {
      const res = await api.createCommunityComment(this.data.postId, text);
      const added = {
        ...res.comment,
        timeText: formatTime(res.comment.createdAt)
      };
      this.setData({
        commentText: '',
        comments: [...this.data.comments, added],
        'post.commentCount': res.commentCount
      });
    } catch (error) {
      adapter.showToast(error?.message || '评论失败');
    } finally {
      this.setData({ sendingComment: false });
    }
  },

  async onDeleteComment(event) {
    const commentId = event.currentTarget.dataset.id;
    if (!commentId) return;
    try {
      const res = await api.deleteCommunityComment(this.data.postId, commentId);
      this.setData({
        comments: this.data.comments.filter((c) => c.id !== commentId),
        'post.commentCount': res.commentCount
      });
      adapter.showToast('评论已删除');
    } catch (error) {
      adapter.showToast(error?.message || '删除失败');
    }
  },

  async onDeletePost() {
    const modal = await adapter.showModal({
      title: '删除这篇作品？',
      content: '删除后将从喵广场下架，不可恢复。',
      confirmText: '确认删除',
      cancelText: '取消'
    }).catch(() => ({ confirm: false }));
    if (!modal?.confirm) return;
    try {
      await api.deleteCommunityPost(this.data.postId);
      listCache.markDirty('plaza:');
      adapter.showToast('已删除');
      setTimeout(() => router.backOrHome({ fallbackUrl: router.PRIMARY_TABS.plaza }), 450);
    } catch (error) {
      adapter.showToast(error?.message || '删除失败');
    }
  },

  // ==================== 发起亲密关系绑定 ====================
  async openBondModal() {
    if (!this.ensureLoggedIn('请先登录后绑定亲密关系')) return;
    const targetCat = this.data.post?.cat;
    if (!targetCat?.id) return;

    let cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
    try {
      await api.syncCats();
      cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
    } catch (e) { /* 使用缓存 */ }

    const eligibleCats = cats.filter((c) => c.id !== targetCat.id);
    if (!eligibleCats.length) {
      adapter.showToast('请先添加一只属于你的猫咪档案');
      return;
    }

    this.setData({
      showBondModal: true,
      myCats: eligibleCats,
      selectedMyCatId: eligibleCats[0].id,
      selectedRelation: 'cp',
      customTitle: '',
      bondMessage: `超喜欢你家的${targetCat.name}，想和它绑定亲密关系～`
    });
  },

  closeBondModal() {
    this.setData({ showBondModal: false });
  },

  selectMyCat(event) {
    this.setData({ selectedMyCatId: event.currentTarget.dataset.id });
  },

  selectRelation(event) {
    this.setData({ selectedRelation: event.currentTarget.dataset.key });
  },

  onCustomTitleInput(event) {
    this.setData({ customTitle: event.detail.value || '' });
  },

  onBondMessageInput(event) {
    this.setData({ bondMessage: event.detail.value || '' });
  },

  async submitBondRequest() {
    if (this.data.submittingBond) return;
    const targetCatId = this.data.post?.cat?.id;
    if (!this.data.selectedMyCatId || !targetCatId) return;

    this.setData({ submittingBond: true });
    try {
      const res = await api.requestCatBond({
        myCatId: this.data.selectedMyCatId,
        targetCatId,
        relationType: this.data.selectedRelation,
        customTitle: this.data.customTitle.trim(),
        message: this.data.bondMessage.trim(),
        sourcePostId: this.data.postId
      });
      this.setData({ showBondModal: false });
      adapter.showToast(
        res?.autoAccepted ? '绑定成功！已在亲密关系中生效' : '结伴邀请已发送，等对方同意哦 💞',
        'success'
      );
    } catch (error) {
      adapter.showToast(error?.message || '发起绑定失败');
    } finally {
      this.setData({ submittingBond: false });
    }
  },

  openShareSheet() {
    this.setData({ showShareSheet: true });
  },

  closeShareSheet() {
    this.setData({ showShareSheet: false });
  },

  onShareAppMessage() {
    const post = this.data.post;
    return {
      title: post?.title || '来看看言喵广场的可爱喵作',
      path: `/subpackages/community/post-detail/post-detail?id=${encodeURIComponent(this.data.postId)}`,
      imageUrl: post?.coverUrl || ''
    };
  },

  onShareTimeline() {
    const post = this.data.post;
    return {
      title: post?.title || '言喵广场 · 晒出我的萌宠',
      query: `id=${encodeURIComponent(this.data.postId)}`,
      imageUrl: post?.coverUrl || ''
    };
  },

  noop() {},

  goBack() {
    router.backOrHome();
  }
});
