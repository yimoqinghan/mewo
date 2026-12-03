const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

function formatTime(ts) {
  const d = new Date(ts || Date.now());
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

Page({
  data: {
    noticeId: '',
    loading: true,
    notice: null,
    comments: [],
    commentText: '',
    sending: false,
    coinIcon: asset('welfare/cat-coin.webp'),
    defaultAvatar: asset('design-webp/cat-home.webp'),
    modal: {
      show: false,
      action: '',
      payload: null,
      title: '',
      content: '',
      highlight: '',
      iconUrl: '',
      tone: 'navy',
      confirmText: '确认',
      cancelText: '取消',
      loading: false
    }
  },

  onLoad(options) {
    this.setData({ noticeId: options.id || '' });
    adapter.setNavigationBarColor({ frontColor: '#242942', backgroundColor: '#FFF5EB' }).catch(() => {});
    this.loadDetail();
  },

  async loadDetail() {
    if (!this.data.noticeId) return;
    this.setData({ loading: true });
    try {
      const res = await api.getNotice(this.data.noticeId);
      const notice = res?.notice ? {
        ...res.notice,
        timeText: formatTime(res.notice.createdAt)
      } : null;
      const comments = (res?.comments || []).map((c) => ({
        ...c,
        timeText: formatTime(c.createdAt)
      }));
      this.setData({ notice, comments });
    } catch (error) {
      adapter.showToast(error?.message || '加载失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  previewImage(event) {
    const urls = (this.data.notice?.images || []).map((i) => i.url).filter(Boolean);
    const current = event.currentTarget.dataset.url || urls[0];
    if (urls.length && adapter.previewImage) {
      adapter.previewImage({ current, urls });
    }
  },

  onCommentInput(event) {
    this.setData({ commentText: event.detail.value || '' });
  },

  async submitComment() {
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录后留言');
      api.openLogin && api.openLogin();
      return;
    }
    const text = this.data.commentText.trim();
    if (!text || this.data.sending) return;
    this.setData({ sending: true });
    try {
      const res = await api.createNoticeComment(this.data.noticeId, text);
      const added = {
        ...res.comment,
        timeText: formatTime(res.comment.createdAt)
      };
      this.setData({
        commentText: '',
        comments: [...this.data.comments, added],
        'notice.commentCount': res.commentCount
      });
    } catch (error) {
      adapter.showToast(error?.message || '留言失败');
    } finally {
      this.setData({ sending: false });
    }
  },

  async onDeleteComment(event) {
    const commentId = event.currentTarget.dataset.id;
    if (!commentId) return;
    try {
      const res = await api.deleteNoticeComment(this.data.noticeId, commentId);
      this.setData({
        comments: this.data.comments.filter((c) => c.id !== commentId),
        'notice.commentCount': res.commentCount
      });
      adapter.showToast('已删除留言');
    } catch (error) {
      adapter.showToast(error?.message || '删除失败');
    }
  },

  onAwardComment(event) {
    const userId = event.currentTarget.dataset.userId;
    const nickname = event.currentTarget.dataset.nickname || '这位铲屎官';
    const reward = Number(this.data.notice?.rewardCoins || 0);
    this.setData({
      modal: {
        show: true,
        action: 'award',
        payload: { userId, reward },
        title: reward > 0 ? '采纳并发放悬赏喵币' : '确认完成该互助',
        content: reward > 0
          ? `将冻结托管的 ${reward} 喵币发放给「${nickname}」并完成任务？`
          : `确认标记该互助已完成，感谢「${nickname}」的帮助？`,
        highlight: reward > 0 ? `悬赏 ${reward} 喵币` : '',
        iconUrl: reward > 0 ? this.data.coinIcon : '',
        tone: reward > 0 ? 'gold' : 'navy',
        confirmText: reward > 0 ? '确认发放' : '确认完成',
        cancelText: '取消',
        loading: false
      }
    });
  },

  onCloseNotice() {
    const reward = Number(this.data.notice?.rewardCoins || 0);
    this.setData({
      modal: {
        show: true,
        action: 'close',
        payload: { reward },
        title: reward > 0 ? '结束任务并释放喵币' : '结束这条互助公告',
        content: reward > 0
          ? `结束后，冻结托管的 ${reward} 喵币将全额退回你的可用余额，任务不再接受悬赏结算。`
          : '结束后该互助将标记为「已结束」。',
        highlight: reward > 0 ? `退回 ${reward} 喵币` : '',
        iconUrl: reward > 0 ? this.data.coinIcon : '',
        tone: 'navy',
        confirmText: reward > 0 ? '结束并释放' : '确认结束',
        cancelText: '再等等',
        loading: false
      }
    });
  },

  onModalCancel() {
    this.setData({ 'modal.show': false });
  },

  async onModalConfirm() {
    const { action, payload, loading } = this.data.modal || {};
    if (!action || loading) return;
    this.setData({ 'modal.loading': true });
    try {
      if (action === 'award') {
        const reward = Number(payload?.reward || 0);
        await api.completeNotice(this.data.noticeId, payload?.userId);
        this.setData({ 'modal.show': false, 'modal.loading': false });
        adapter.showToast(reward > 0 ? `已发放 ${reward} 喵币悬赏 🎉` : '已标记完成', 'success');
        this.loadDetail();
      } else if (action === 'close') {
        const res = await api.closeNotice(this.data.noticeId);
        this.setData({ 'modal.show': false, 'modal.loading': false });
        adapter.showToast(
          res?.refundedCoins > 0
            ? `任务已结束，${res.refundedCoins} 喵币已释放回余额`
            : '任务已结束',
          'success'
        );
        this.loadDetail();
      }
    } catch (error) {
      this.setData({ 'modal.loading': false });
      adapter.showToast(error?.message || '操作失败');
    }
  }
});
