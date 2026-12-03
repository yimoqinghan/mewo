const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

const NOTICE_TYPES = [
  { key: 'foster', label: '求寄养', badge: '🏠', theme: 'amber' },
  { key: 'playdate', label: '一起玩', badge: '🎾', theme: 'mint' },
  { key: 'help', label: '紧急求助', badge: '🆘', theme: 'rose' },
  { key: 'share_supply', label: '拼团换粮', badge: '🥫', theme: 'lavender' },
  { key: 'other', label: '其他互助', badge: '📢', theme: 'sky' }
];

const REWARD_PRESETS = [10, 20, 50, 100];

function normalizePickedCity(regionValue = []) {
  const [province = '', city = ''] = Array.isArray(regionValue) ? regionValue : [];
  const raw = !city || /^(市辖区|县|省直辖县级行政区划|自治区直辖县级行政区划)$/.test(city)
    ? province
    : city;
  return String(raw || '').replace(/(省|市|特别行政区|自治区)$/g, '').trim();
}

function formatDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatTimeInput(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatNoticeDate(dateValue) {
  const [year, month, day] = String(dateValue || '').split('-');
  return year && month && day ? `${year}年${Number(month)}月${Number(day)}日` : '';
}

function formatTime(ts) {
  const d = new Date(ts || Date.now());
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

Page({
  data: {
    noticeTypes: NOTICE_TYPES,
    activeType: 'all',
    onlyReward: false,
    onlyMine: false,
    items: [],
    loading: false,
    hasMore: true,
    requiresLogin: false,
    wallet: null,
    coinIcon: asset('welfare/cat-coin.webp'),
    defaultAvatar: asset('design-webp/cat-home.webp'),
    // 发布弹层
    showPublish: false,
    cats: [],
    formType: 'foster',
    formTitle: '',
    formContent: '',
    formLocation: '',
    formTimeWindow: '',
    formRegionValue: ['上海市', '上海市'],
    formDate: '',
    formTime: '',
    draftDate: '',
    draftTime: '',
    minDate: '',
    maxDate: '',
    showTimePicker: false,
    formCatId: '',
    formImages: [],
    enableReward: false,
    rewardCoins: '',
    rewardPresets: REWARD_PRESETS,
    uploading: false,
    submitting: false
  },

  onLoad() {
    const today = new Date();
    adapter.setNavigationBarColor({ frontColor: '#242942', backgroundColor: '#FFF5EB' }).catch(() => {});
    this.setData({ minDate: formatDateInput(today), maxDate: formatDateInput(addDays(today, 365)) });
    this.loadNotices(true);
  },

  onShow() {
    if (this._shouldRefresh) {
      this._shouldRefresh = false;
      this.loadNotices(true);
    }
  },

  onPullDownRefresh() {
    this.loadNotices(true).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  onReachBottom() {
    if (!this.data.hasMore || this.data.loading) return;
    this.loadNotices(false);
  },

  async loadNotices(reset = true) {
    this.setData({ loading: true, requiresLogin: false });
    const offset = reset ? 0 : this.data.items.length;
    try {
      const res = await api.listNotices({
        type: this.data.activeType === 'all' ? '' : this.data.activeType,
        onlyReward: this.data.onlyReward,
        mine: this.data.onlyMine,
        limit: 20,
        offset
      });
      if (res?.requiresLogin) {
        this.setData({ items: [], hasMore: false, requiresLogin: true });
        return;
      }
      const next = (res?.items || []).map((item) => ({
        ...item,
        timeText: formatTime(item.createdAt)
      }));
      this.setData({
        items: reset ? next : [...this.data.items, ...next],
        hasMore: Boolean(res?.hasMore),
        wallet: res?.wallet || this.data.wallet
      });
    } catch (error) {
      adapter.showToast(error?.message || '加载互助公告失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  selectType(event) {
    const key = event.currentTarget.dataset.key || 'all';
    if (key === this.data.activeType && !this.data.onlyMine) return;
    this.setData({ activeType: key, onlyMine: false }, () => this.loadNotices(true));
  },

  toggleOnlyReward() {
    this.setData({ onlyReward: !this.data.onlyReward }, () => this.loadNotices(true));
  },

  toggleOnlyMine() {
    if (!this.data.onlyMine && (!api.isLoggedIn || !api.isLoggedIn())) {
      adapter.showToast('请先登录查看我的发布');
      api.openLogin && api.openLogin();
      return;
    }
    this.setData({ onlyMine: !this.data.onlyMine, activeType: 'all' }, () => this.loadNotices(true));
  },

  openDetail(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    this._shouldRefresh = true;
    adapter.navigateTo(`/subpackages/community/notice-detail/notice-detail?id=${encodeURIComponent(id)}`);
  },

  async openPublishModal() {
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录后发布互助');
      api.openLogin && api.openLogin();
      return;
    }
    let cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
    try {
      const [welfareRes] = await Promise.all([
        api.getWelfare().catch(() => null),
        api.syncCats().catch(() => null)
      ]);
      cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
      if (welfareRes) {
        this.setData({
          wallet: {
            availableCoins: Number(welfareRes.coins || 0),
            frozenCoins: Number(welfareRes.frozenCoins || 0)
          }
        });
      }
    } catch (e) { /* 忽略 */ }

    this.setData({
      showPublish: true,
      cats,
      formCatId: cats[0]?.id || '',
      formType: this.data.activeType !== 'all' ? this.data.activeType : 'foster',
      formTitle: '',
      formContent: '',
      formLocation: '',
      formTimeWindow: '',
      formRegionValue: ['上海市', '上海市'],
      formDate: '',
      formTime: '',
      draftDate: '',
      draftTime: '',
      showTimePicker: false,
      formImages: [],
      enableReward: false,
      rewardCoins: ''
    });
  },

  closePublishModal() {
    this.setData({ showPublish: false });
  },

  selectFormType(event) {
    this.setData({ formType: event.currentTarget.dataset.key });
  },

  selectFormCat(event) {
    const id = event.currentTarget.dataset.id || '';
    this.setData({ formCatId: this.data.formCatId === id ? '' : id });
  },

  onFieldInput(event) {
    const field = event.currentTarget.dataset.field;
    if (field) this.setData({ [field]: event.detail.value || '' });
  },

  onFormRegionChange(event) {
    const regionValue = Array.isArray(event.detail?.value) ? event.detail.value : [];
    const city = normalizePickedCity(regionValue);
    if (!city) return;
    this.setData({ formRegionValue: regionValue, formLocation: city });
  },

  openFormTimePicker() {
    const now = new Date();
    this.setData({
      showTimePicker: true,
      draftDate: this.data.formDate || formatDateInput(now),
      draftTime: this.data.formTime || formatTimeInput(now)
    });
  },

  closeFormTimePicker() {
    this.setData({ showTimePicker: false });
  },

  onFormDateChange(event) {
    this.setData({ draftDate: event.detail?.value || this.data.draftDate });
  },

  onFormTimeChange(event) {
    this.setData({ draftTime: event.detail?.value || this.data.draftTime });
  },

  confirmFormTime() {
    const date = this.data.draftDate;
    const time = this.data.draftTime;
    if (!date || !time) return adapter.showToast('请选择日期和时间');
    this.setData({
      showTimePicker: false,
      formDate: date,
      formTime: time,
      formTimeWindow: `${formatNoticeDate(date)} ${time}`
    });
  },

  clearFormTime(event) {
    event?.stopPropagation?.();
    this.setData({
      showTimePicker: false,
      formDate: '',
      formTime: '',
      draftDate: '',
      draftTime: '',
      formTimeWindow: ''
    });
  },

  toggleEnableReward(event) {
    const checked = Boolean(event.detail.value);
    this.setData({ enableReward: checked, rewardCoins: checked ? this.data.rewardCoins : '' });
  },

  pickRewardPreset(event) {
    const amount = Number(event.currentTarget.dataset.amount || 0);
    const available = Number(this.data.wallet?.availableCoins || 0);
    if (amount > available) {
      adapter.showToast(`可用喵币不足（当前可用 ${available} 喵币）`);
      return;
    }
    this.setData({ enableReward: true, rewardCoins: String(amount) });
  },

  async choosePhotos() {
    const remain = 3 - this.data.formImages.length;
    if (remain <= 0) return;
    try {
      const files = await adapter.chooseImage(remain);
      if (!files || !files.length) return;
      this.setData({ uploading: true });
      const added = [];
      for (const path of files) {
        const res = await api.uploadImage(path, 'input');
        const assetId = typeof res === 'string' ? res : (res?.assetId || res?.id || '');
        if (assetId) added.push({ assetId, url: path });
      }
      this.setData({ formImages: [...this.data.formImages, ...added].slice(0, 3) });
    } catch (error) {
      if (!String(error?.errMsg || error?.message || '').includes('cancel')) {
        adapter.showToast(error?.message || '上传失败');
      }
    } finally {
      this.setData({ uploading: false });
    }
  },

  removePhoto(event) {
    const idx = Number(event.currentTarget.dataset.index);
    this.setData({ formImages: this.data.formImages.filter((_, i) => i !== idx) });
  },

  async submitNotice() {
    if (this.data.submitting || this.data.uploading) return;
    const title = this.data.formTitle.trim();
    const content = this.data.formContent.trim();
    if (title.length < 2) return adapter.showToast('标题至少填写 2 个字');
    if (content.length < 4) return adapter.showToast('请补充具体需求说明（至少 4 个字）');

    let rewardCoins = 0;
    if (this.data.enableReward) {
      rewardCoins = Math.floor(Number(this.data.rewardCoins || 0));
      if (!Number.isFinite(rewardCoins) || rewardCoins <= 0) {
        return adapter.showToast('请输入大于 0 的整数喵币奖励');
      }
      const available = Number(this.data.wallet?.availableCoins || 0);
      if (rewardCoins > available) {
        return adapter.showToast(`可用喵币不足（当前可用 ${available} 喵币）`);
      }
    }

    this.setData({ submitting: true });
    try {
      const res = await api.createNotice({
        noticeType: this.data.formType,
        title,
        content,
        catId: this.data.formCatId || null,
        locationText: this.data.formLocation.trim(),
        timeWindow: this.data.formTimeWindow.trim(),
        imageAssetIds: this.data.formImages.map((i) => i.assetId),
        rewardCoins
      });
      this.setData({
        showPublish: false,
        wallet: res?.wallet || this.data.wallet
      });
      adapter.showToast(
        rewardCoins > 0 ? `发布成功！已冻结托管 ${rewardCoins} 喵币` : '互助公告已发布',
        'success'
      );
      this.loadNotices(true);
    } catch (error) {
      adapter.showToast(error?.message || '发布失败，请稍后重试');
    } finally {
      this.setData({ submitting: false });
    }
  },

  noop() {}
});
