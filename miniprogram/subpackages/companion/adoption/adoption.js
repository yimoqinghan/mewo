const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const listCache = require('../../../utils/list-cache');
const sound = require('../../../utils/sound');
const { asset } = require('../../../utils/assets');
const { decorateCat } = require('../../../utils/cat-profile');
const { getActiveCats } = require('../../../utils/cat-archive');

const HEALTH_TAGS = ['已打疫苗', '已绝育', '已驱虫', '性格亲人', '会用猫砂', '带嫁妆用品'];
const REQUIREMENT_TAGS = ['全屋封窗', '科学喂养', '接受偶尔回访', '稳定住所', '同城自提'];

const STATUS_META = {
  open: { label: '寻有缘人', cls: 'is-open' },
  matching: { label: '🤝 交接中', cls: 'is-matching' },
  adopted: { label: '🎉 已找到新家', cls: 'is-done' },
  closed: { label: '已下架', cls: 'is-closed' }
};

function normalizePickedCity(regionArr = []) {
  const [prov = '', city = ''] = Array.isArray(regionArr) ? regionArr : [];
  const raw = (!city || city === '市辖区' || city === '县' || city === '自治区直辖县级行政区划') ? prov : city;
  return String(raw || '').replace(/(省|市|特别行政区|自治区)$/, '').trim() || '全部';
}

function formatTimeLabel(ts) {
  if (!ts) return '刚刚';
  const diffMin = Math.max(0, Math.floor((Date.now() - Number(ts)) / 60000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const d = new Date(Number(ts));
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatDateYMD(ts) {
  const d = new Date(Number(ts || Date.now()));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function decoratePost(item) {
  const photos = Array.isArray(item.photos) && item.photos.length
    ? item.photos.filter(Boolean)
    : (item.photo ? [item.photo] : [asset('cat-breeds/orange-tabby.webp')]);
  const st = STATUS_META[item.status] || STATUS_META.open;
  const sourceType = item.sourceType === 'stray' ? 'stray' : 'home';
  return {
    ...item,
    photo: photos[0],
    photos,
    sourceType,
    sourceLabel: sourceType === 'stray' ? '🌿 流浪喵' : '🏠 自养喵',
    imgLoaded: Boolean(item.imgLoaded),
    statusLabel: st.label,
    statusCls: st.cls,
    authorName: item.author?.nickname || item.authorName || '言喵铲屎官',
    adopterName: item.adopter?.nickname || '温暖新家长',
    dateText: formatTimeLabel(item.createdAt),
    adoptedDateText: item.adoptedAt ? formatDateYMD(item.adoptedAt) : ''
  };
}

Page({
  data: {
    activeTab: 'feed',
    selectedCity: '全部',
    selectedSource: 'all', // all | home | stray
    regionValue: ['上海市', '上海市'],
    draftRegionValue: ['上海市', '上海市'],
    healthTagOptions: HEALTH_TAGS,
    requirementOptions: REQUIREMENT_TAGS,
    loading: false,
    loadingMore: false,
    hasMore: false,
    submitting: false,
    posts: [],
    celebrations: [],
    myCats: [],
    // 详情抽屉态
    activePost: null,
    detailImgLoaded: false,
    activeComments: [],
    activeApplications: [],
    myApplication: null,
    detailLoading: false,
    commentText: '',
    // 领养诚意卡弹窗态
    showApplyModal: false,
    applySubmitting: false,
    applyDraft: {
      city: '',
      housingInfo: '自有住房 · 全屋已封窗',
      experience: '有科学养猫经验',
      contactInfo: '',
      message: ''
    },
    // 发布态
    draft: {
      catId: '',
      catName: '',
      breed: '',
      ageText: '',
      gender: '小公主',
      sourceType: 'home',
      city: '上海',
      photo: '',
      photos: [],
      reason: '',
      contactHint: '',
      healthTags: ['已打疫苗', '性格亲人'],
      requirements: ['全屋封窗', '科学喂养']
    },
    healthTagMap: { '已打疫苗': true, '性格亲人': true },
    requirementMap: { '全屋封窗': true, '科学喂养': true },
    showHealthTagInput: false,
    customHealthTag: '',
    showReqTagInput: false,
    customReqTag: ''
  },

  onLoad(options) {
    if (options?.tab === 'publish') {
      this.setData({ activeTab: 'publish' });
    }
    if (options?.id) {
      this._pendingOpenId = decodeURIComponent(options.id);
    }
  },

  onShow() {
    this.loadMyCats();
    this.loadFeed(true, { force: false });
  },

  onPullDownRefresh() {
    listCache.invalidatePrefix('adoption:');
    this.loadFeed(true, { force: true }).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  onReachBottom() {
    if (this.data.activeTab !== 'feed') return;
    if (!this.data.hasMore || this.data.loading || this.data.loadingMore) return;
    this.loadFeed(false);
  },

  getFeedCacheKey() {
    return `adoption:${this.data.selectedCity || '全部'}:${this.data.selectedSource || 'all'}`;
  },

  refreshFeedFresh() {
    listCache.invalidatePrefix('adoption:');
    return this.loadFeed(true, { force: true });
  },

  loadMyCats() {
    const myCats = getActiveCats(storage.getCats()).map((c) => {
      const decorated = decorateCat(c);
      return {
        ...decorated,
        displayVisual: decorated.avatar3d || decorated.avatar
      };
    });
    this.setData({ myCats });
  },

  async loadFeed(reset = true, { force = false } = {}) {
    const cacheKey = this.getFeedCacheKey();
    if (reset && !force) {
      const cached = listCache.get(cacheKey, 60 * 1000);
      if (cached) {
        this.setData({
          posts: cached.posts,
          celebrations: cached.celebrations,
          hasMore: cached.hasMore,
          loading: false,
          loadingMore: false
        });
        if (this._pendingOpenId) {
          const targetId = this._pendingOpenId;
          this._pendingOpenId = '';
          this.openPostById(targetId);
        }
        return;
      }
    }

    if (reset) this.setData({ loading: true });
    else this.setData({ loadingMore: true });

    try {
      const city = this.data.selectedCity === '全部' ? '' : this.data.selectedCity;
      const sourceType = this.data.selectedSource === 'all' ? '' : this.data.selectedSource;
      const offset = reset ? 0 : (this.data.posts || []).length;
      const prevLoaded = new Set((this.data.posts || []).filter((p) => p.imgLoaded).map((p) => p.id));
      const res = await api.listAdoptions({ city, sourceType, limit: 12, offset });
      const incoming = (res?.items || []).map((item) => decoratePost({ ...item, imgLoaded: prevLoaded.has(item.id) }));
      const posts = reset ? incoming : [...this.data.posts, ...incoming];
      const celebrations = Array.isArray(res?.celebrations) ? res.celebrations : this.data.celebrations;
      const hasMore = Boolean(res?.hasMore);
      listCache.set(cacheKey, { posts, celebrations, hasMore });
      this.setData({ posts, celebrations, hasMore, loading: false, loadingMore: false });

      if (this._pendingOpenId) {
        const targetId = this._pendingOpenId;
        this._pendingOpenId = '';
        this.openPostById(targetId);
      }
    } catch (error) {
      this.setData({ loading: false, loadingMore: false });
      adapter.showToast(error?.message || '加载领养专栏失败，请稍后重试');
    }
  },

  selectSourceFilter(event) {
    const src = event.currentTarget.dataset.source || 'all';
    if (src === this.data.selectedSource) return;
    sound.soft();
    this.setData({ selectedSource: src });
    this.loadFeed();
  },

  onCardImgLoad(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const idx = (this.data.posts || []).findIndex((p) => p.id === id);
    if (idx < 0 || this.data.posts[idx].imgLoaded) return;
    this.setData({ [`posts[${idx}].imgLoaded`]: true });
  },

  onDetailImgLoad() {
    if (!this.data.detailImgLoaded) this.setData({ detailImgLoaded: true });
  },

  onRegionFilterChange(event) {
    const val = event?.detail?.value || [];
    const city = normalizePickedCity(val);
    this.setData({ regionValue: val, selectedCity: city });
    this.loadFeed();
  },

  resetCityFilter() {
    this.setData({ selectedCity: '全部' });
    this.loadFeed();
  },

  onDraftRegionChange(event) {
    const val = event?.detail?.value || [];
    const city = normalizePickedCity(val);
    if (city && city !== '全部') {
      this.setData({ draftRegionValue: val, 'draft.city': city });
    }
  },

  switchTab(event) {
    const tab = event.currentTarget.dataset.tab;
    if (tab && tab !== this.data.activeTab) {
      sound.soft();
      this.setData({ activeTab: tab });
    }
  },

  openPostDetail(event) {
    const id = event.currentTarget.dataset.id;
    if (id) {
      sound.tap();
      this.openPostById(id);
    }
  },

  async openPostById(id) {
    const cached = this.data.posts.find((p) => p.id === id) || null;
    this.setData({
      activePost: cached,
      detailImgLoaded: Boolean(cached?.imgLoaded),
      activeComments: [],
      activeApplications: [],
      myApplication: null,
      detailLoading: true,
      commentText: ''
    });
    try {
      const res = await api.getAdoption(id);
      if (!res?.post) {
        this.setData({ activePost: null, detailLoading: false });
        adapter.showToast('领养信息不存在或已下架');
        return;
      }
      const decorated = decoratePost(res.post);
      const activeComments = (res.comments || []).map((c) => ({
        ...c,
        authorName: c.author?.nickname || '言喵有缘人',
        timeText: formatTimeLabel(c.createdAt)
      }));
      const activeApplications = (res.applications || []).map((a) => ({
        ...a,
        applicantName: a.applicant?.nickname || '爱心申请者',
        timeText: formatTimeLabel(a.createdAt)
      }));
      this.setData({
        activePost: decorated,
        activeComments,
        activeApplications,
        myApplication: res.myApplication || null,
        detailLoading: false
      });
    } catch (error) {
      this.setData({ detailLoading: false });
      adapter.showToast(error?.message || '读取领养详情失败');
    }
  },

  closePostDetail() {
    this.setData({
      activePost: null,
      activeComments: [],
      activeApplications: [],
      myApplication: null,
      commentText: '',
      showApplyModal: false
    });
  },

  stopTap() {},

  requireLogin() {
    if (api.isLoggedIn && api.isLoggedIn()) return true;
    adapter.showToast('请先登录后再操作');
    setTimeout(() => api.openLogin && api.openLogin(), 400);
    return false;
  },

  // ---------------- 评论交流 ----------------
  onCommentInput(event) {
    this.setData({ commentText: String(event.detail.value || '').slice(0, 150) });
  },

  async submitComment() {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    const text = String(this.data.commentText || '').trim();
    if (!post) return;
    if (!text) {
      adapter.showToast('写一句温暖的话再发送吧');
      return;
    }
    try {
      await api.createAdoptionComment(post.id, text);
      this.setData({ commentText: '' });
      adapter.showToast('留言已发布', 'success');
      await this.openPostById(post.id);
      this.refreshFeedFresh();
    } catch (error) {
      adapter.showToast(error?.message || '发送留言失败');
    }
  },

  // ---------------- 申请领养（领养诚意卡） ----------------
  openApplyModal() {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    if (!post) return;
    this.setData({
      showApplyModal: true,
      'applyDraft.city': this.data.applyDraft.city || post.city || '上海'
    });
  },

  closeApplyModal() {
    this.setData({ showApplyModal: false });
  },

  onApplyInput(event) {
    const field = event.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [`applyDraft.${field}`]: event.detail.value });
  },

  async submitApplication() {
    if (!this.requireLogin() || this.data.applySubmitting) return;
    const post = this.data.activePost;
    const d = this.data.applyDraft;
    if (!post) return;
    if (!String(d.contactInfo || '').trim()) {
      adapter.showToast('请留下微信号或手机号，仅送养人可见');
      return;
    }
    if (String(d.message || '').trim().length < 2) {
      adapter.showToast('请写几句给送养人的诚意留言');
      return;
    }
    this.setData({ applySubmitting: true });
    try {
      await api.applyAdoption(post.id, {
        city: String(d.city || post.city || '').trim(),
        housingInfo: String(d.housingInfo || '').trim(),
        experience: String(d.experience || '').trim(),
        contactInfo: String(d.contactInfo || '').trim(),
        message: String(d.message || '').trim()
      });
      this.setData({
        showApplyModal: false,
        applySubmitting: false,
        'applyDraft.message': ''
      });
      adapter.showToast('已提交领养诚意卡 ♡', 'success');
      await this.openPostById(post.id);
    } catch (error) {
      this.setData({ applySubmitting: false });
      adapter.showToast(error?.message || '提交申请失败');
    }
  },

  // ---------------- 送养人：选定 / 取消锁定 / 下架 ----------------
  async onSelectAdopter(event) {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    const appId = event.currentTarget.dataset.appid;
    const name = event.currentTarget.dataset.name || '该申请者';
    if (!post || !appId) return;

    const modal = await adapter.showModal({
      title: '选定有缘人',
      content: `确定选定「${name}」进入线下交接吗？选定后将通知对方，待双方线下交接完成并双向确认后即颁发领养证书。`,
      confirmText: '确认选定'
    }).catch(() => null);
    if (!modal?.confirm) return;

    try {
      await api.selectAdoptionAdopter(post.id, appId);
      adapter.showToast('已选定有缘人，快去联系交接吧', 'success');
      await this.openPostById(post.id);
      this.refreshFeedFresh();
    } catch (error) {
      adapter.showToast(error?.message || '选定失败');
    }
  },

  async onUnlockAdoption() {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    if (!post) return;
    const modal = await adapter.showModal({
      title: '重新开放领养',
      content: '若本次线下未达成领养意向，可取消锁定并重新向所有有缘人开放。',
      confirmText: '重新开放'
    }).catch(() => null);
    if (!modal?.confirm) return;
    try {
      await api.unlockAdoption(post.id);
      adapter.showToast('已重新开放领养', 'success');
      await this.openPostById(post.id);
      this.refreshFeedFresh();
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  async onConfirmHandover() {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    if (!post) return;
    const isOwner = Boolean(post.isMine);
    const modal = await adapter.showModal({
      title: isOwner ? '确认已交付新家' : '确认已接到小喵',
      content: isOwner
        ? `请确认「${post.catName}」已安全交付给新家长。双方都确认后，系统将颁发电子纪念证书并向全服发送暖心喜报！`
        : `请确认你已安全接到「${post.catName}」。双方都确认后，系统将颁发电子纪念证书并向全服发送暖心喜报！`,
      confirmText: '确认交接'
    }).catch(() => null);
    if (!modal?.confirm) return;

    try {
      const res = await api.confirmAdoptionHandover(post.id);
      if (res?.status === 'adopted') {
        adapter.showToast('🎉 领养成功！全服暖心喜报已发出', 'success');
      } else {
        adapter.showToast('已确认！等待另一方确认后生效', 'success');
      }
      await this.openPostById(post.id);
      this.refreshFeedFresh();
    } catch (error) {
      adapter.showToast(error?.message || '确认失败');
    }
  },

  async onCloseAdoption() {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    if (!post) return;
    const modal = await adapter.showModal({
      title: '下架送养信息',
      content: `确定要下架「${post.catName}」的送养信息吗？下架后将不再对外展示。`,
      confirmText: '确认下架'
    }).catch(() => null);
    if (!modal?.confirm) return;
    try {
      await api.closeAdoption(post.id);
      adapter.showToast('已下架', 'success');
      this.closePostDetail();
      this.refreshFeedFresh();
    } catch (error) {
      adapter.showToast(error?.message || '下架失败');
    }
  },

  // ---------------- 全服喵友送祝福 ----------------
  async onBlessAdoption() {
    if (!this.requireLogin()) return;
    const post = this.data.activePost;
    if (!post || post.status !== 'adopted') return;
    if (post.hasBlessed) {
      adapter.showToast('已经送过祝福啦，小喵收到了 ♡');
      return;
    }
    sound.pop();
    try {
      const res = await api.blessAdoption(post.id);
      this.setData({
        'activePost.hasBlessed': true,
        'activePost.blessingCount': Number(res?.blessingCount ?? (post.blessingCount + 1))
      });
      adapter.showToast('祝福已送达小喵新家 🐾', 'success');
      this.refreshFeedFresh();
    } catch (error) {
      adapter.showToast(error?.message || '送祝福失败');
    }
  },

  copyContactInfo(event) {
    const text = event.currentTarget.dataset.text;
    if (!text) return;
    adapter.setClipboardData(text).then(() => {
      adapter.showToast('联系方式已复制', 'success');
    }).catch(() => {});
  },

  // ---------------- 发布送养 ----------------
  importFromMyCat(event) {
    const id = event.currentTarget.dataset.id;
    const cat = this.data.myCats.find((c) => c.id === id);
    if (!cat) return;
    const importedPhotos = [];
    if (Array.isArray(cat.lifePhotos)) {
      cat.lifePhotos.forEach((p) => { if (p?.url && !importedPhotos.includes(p.url)) importedPhotos.push(p.url); });
    }
    if (Array.isArray(cat.photos)) {
      cat.photos.forEach((p) => { if (p?.path && !p.is3d && !importedPhotos.includes(p.path)) importedPhotos.push(p.path); });
    }
    if (!importedPhotos.length && cat.displayVisual) importedPhotos.push(cat.displayVisual);
    const sliced = importedPhotos.slice(0, 6);
    this.setData({
      'draft.catId': cat.id || '',
      'draft.catName': cat.name || '',
      'draft.breed': cat.breed || '',
      'draft.ageText': cat.ageText || '',
      'draft.gender': cat.genderText !== '未记录' ? cat.genderText : '小公主',
      'draft.photo': sliced[0] || '',
      'draft.photos': sliced
    });
    adapter.showToast(`已带入「${cat.name}」的资料与 ${sliced.length} 张照片`);
  },

  async pickDraftPhotos() {
    const current = Array.isArray(this.data.draft.photos) ? [...this.data.draft.photos] : [];
    const remain = Math.max(0, 6 - current.length);
    if (!remain) {
      adapter.showToast('最多上传 6 张生活照');
      return;
    }
    try {
      const paths = await adapter.chooseImages(['album', 'camera'], remain);
      if (!paths || !paths.length) return;
      const merged = [...current, ...paths].slice(0, 6);
      this.setData({
        'draft.photos': merged,
        'draft.photo': merged[0] || ''
      });
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取照片失败，请重试');
    }
  },

  removeDraftPhoto(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const next = (this.data.draft.photos || []).filter((_, i) => i !== idx);
    this.setData({
      'draft.photos': next,
      'draft.photo': next[0] || ''
    });
  },

  previewDraftPhoto(event) {
    const url = event.currentTarget.dataset.url;
    const urls = this.data.draft.photos || [];
    if (url) adapter.previewImage(url, urls).catch(() => {});
  },

  previewPostPhotos(event) {
    const url = event.currentTarget.dataset.url;
    const urls = this.data.activePost?.photos || (url ? [url] : []);
    if (url) adapter.previewImage(url, urls).catch(() => {});
  },

  onDraftInput(event) {
    const field = event.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [`draft.${field}`]: event.detail.value });
  },

  pickDraftGender(event) {
    const gender = event.currentTarget.dataset.gender;
    if (gender) this.setData({ 'draft.gender': gender });
  },

  pickDraftSource(event) {
    const sourceType = event.currentTarget.dataset.source;
    if (sourceType) this.setData({ 'draft.sourceType': sourceType });
  },

  openCustomHealthTag() {
    this.setData({ showHealthTagInput: true, customHealthTag: '' });
  },

  closeCustomHealthTag() {
    this.setData({ showHealthTagInput: false, customHealthTag: '' });
  },

  onCustomHealthInput(event) {
    this.setData({ customHealthTag: String(event.detail.value || '').slice(0, 6) });
  },

  confirmCustomHealthTag() {
    const tag = String(this.data.customHealthTag || '').trim().slice(0, 6);
    if (!tag) {
      adapter.showToast('请输入 1~6 字标签');
      return;
    }
    const options = this.data.healthTagOptions.includes(tag)
      ? this.data.healthTagOptions
      : [...this.data.healthTagOptions, tag];
    const current = this.data.draft.healthTags.includes(tag)
      ? this.data.draft.healthTags
      : [...this.data.draft.healthTags, tag];
    const map = {};
    current.forEach((t) => { map[t] = true; });
    this.setData({
      healthTagOptions: options,
      'draft.healthTags': current,
      healthTagMap: map,
      showHealthTagInput: false,
      customHealthTag: ''
    });
  },

  openCustomReqTag() {
    this.setData({ showReqTagInput: true, customReqTag: '' });
  },

  closeCustomReqTag() {
    this.setData({ showReqTagInput: false, customReqTag: '' });
  },

  onCustomReqInput(event) {
    this.setData({ customReqTag: String(event.detail.value || '').slice(0, 6) });
  },

  confirmCustomReqTag() {
    const tag = String(this.data.customReqTag || '').trim().slice(0, 6);
    if (!tag) {
      adapter.showToast('请输入 1~6 字标签');
      return;
    }
    const options = this.data.requirementOptions.includes(tag)
      ? this.data.requirementOptions
      : [...this.data.requirementOptions, tag];
    const current = this.data.draft.requirements.includes(tag)
      ? this.data.draft.requirements
      : [...this.data.draft.requirements, tag];
    const map = {};
    current.forEach((t) => { map[t] = true; });
    this.setData({
      requirementOptions: options,
      'draft.requirements': current,
      requirementMap: map,
      showReqTagInput: false,
      customReqTag: ''
    });
  },

  toggleHealthTag(event) {
    const tag = event.currentTarget.dataset.tag;
    const current = [...this.data.draft.healthTags];
    const idx = current.indexOf(tag);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(tag);
    const map = current.reduce((acc, item) => ({ ...acc, [item]: true }), {});
    this.setData({ 'draft.healthTags': current, healthTagMap: map });
  },

  toggleRequirement(event) {
    const tag = event.currentTarget.dataset.tag;
    const current = [...this.data.draft.requirements];
    const idx = current.indexOf(tag);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(tag);
    const map = current.reduce((acc, item) => ({ ...acc, [item]: true }), {});
    this.setData({ 'draft.requirements': current, requirementMap: map });
  },

  async uploadDraftPhoto(path) {
    if (/^https?:\/\//i.test(path)) {
      const tempPath = await adapter.downloadFile(path);
      return api.uploadImage(tempPath, 'input');
    }
    return api.uploadImage(path, 'input');
  },

  async publishAdoption() {
    if (!this.requireLogin() || this.data.submitting) return;
    const d = this.data.draft;
    if (!String(d.catName || '').trim()) {
      adapter.showToast('请先填写小猫咪的名字');
      return;
    }
    if (!String(d.reason || '').trim()) {
      adapter.showToast('请简述送养原因，让有缘人更了解它');
      return;
    }

    this.setData({ submitting: true });
    try {
      const rawPhotos = Array.isArray(d.photos) ? d.photos.filter(Boolean).slice(0, 6) : [];
      const photoAssetIds = [];
      for (const p of rawPhotos) {
        try {
          const assetId = await this.uploadDraftPhoto(p);
          if (assetId) photoAssetIds.push(assetId);
        } catch (err) {
          // 单张失败跳过，不阻断整体发布
        }
      }

      await api.createAdoption({
        catId: d.catId || null,
        catName: d.catName.trim(),
        breed: String(d.breed || '').trim() || '可爱小猫咪',
        ageText: String(d.ageText || '').trim() || '年龄待沟通',
        gender: d.gender || '小公主',
        sourceType: d.sourceType === 'stray' ? 'stray' : 'home',
        city: d.city || '上海',
        photoAssetIds,
        healthTags: d.healthTags || [],
        requirements: d.requirements || [],
        reason: d.reason.trim(),
        contactHint: String(d.contactHint || '').trim() || '提交领养诚意卡后沟通见面'
      });

      this.setData({
        submitting: false,
        activeTab: 'feed',
        selectedCity: '全部',
        selectedSource: 'all',
        draft: {
          catId: '',
          catName: '',
          breed: '',
          ageText: '',
          gender: '小公主',
          sourceType: 'home',
          city: '上海',
          photo: '',
          photos: [],
          reason: '',
          contactHint: '',
          healthTags: ['已打疫苗', '性格亲人'],
          requirements: ['全屋封窗', '科学喂养']
        },
        healthTagMap: { '已打疫苗': true, '性格亲人': true },
        requirementMap: { '全屋封窗': true, '科学喂养': true }
      });
      adapter.showToast('已发布到爱心领养专栏 ♡', 'success');
      this.refreshFeedFresh();
    } catch (error) {
      this.setData({ submitting: false });
      adapter.showToast(error?.message || '发布失败，请稍后重试');
    }
  }
});
