const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const router = require('../../../utils/router');
const { asset } = require('../../../utils/assets');
const { CAT_BREED_ITEMS } = require('../../../utils/cat-profile');

const RELATION_TYPES = [
  { key: 'cp', badge: '💞', label: '官宣 CP' },
  { key: 'bestie', badge: '🎀', label: '贴贴闺蜜' },
  { key: 'sibling', badge: '🐾', label: '兄妹搭子' },
  { key: 'mentor', badge: '🎓', label: '喵界师徒' },
  { key: 'neighbor', badge: '🍲', label: '干饭邻居' }
];

const QUICK_GREETINGS = [
  '3D 形象好可爱！想认识一下~',
  '同城喵友来打个招呼 🐾',
  '咱家小喵居然同名耶 ✨',
  '好想和主子交个朋友'
];

const DEFAULT_HOT_CITIES = [
  '上海', '北京', '深圳', '广州', '杭州', '成都', '重庆', '南京',
  '苏州', '武汉', '西安', '长沙', '天津', '厦门', '青岛', '宁波'
];

const BREED_OPTIONS = [
  '', '布偶猫', '银渐层', '金渐层', '英短蓝猫', '中华田园猫',
  '狸花猫', '玄猫', '三花猫', '奶牛猫', '美短', '加菲猫', '无毛猫'
];

const SWIPE_THRESHOLD = 56; // px
const SWIPE_FLICK_MIN_DX = 26; // px
const SWIPE_FLICK_VELOCITY = 0.28; // px/ms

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

function decorateCat(item) {
  const g = String(item.gender || '').trim();
  const lower = g.toLowerCase();
  const isFemale = g.includes('公主') || g.includes('母') || g.includes('女') || lower === 'female';
  const isMale = !isFemale && (g.includes('王子') || g.includes('公') || g.includes('男') || lower === 'male');
  const likesArr = Array.isArray(item.likes) ? item.likes.filter(Boolean) : [];
  const dislikesArr = Array.isArray(item.dislikes) ? item.dislikes.filter(Boolean) : [];
  return {
    ...item,
    genderSymbol: isFemale ? '♀' : (isMale ? '♂' : ''),
    genderClass: isFemale ? 'is-female' : (isMale ? 'is-male' : ''),
    genderText: isFemale ? '小公主' : (isMale ? '小王子' : '保密'),
    likesText: likesArr.length ? likesArr.join('、') : '暂未记录',
    dislikesText: dislikesArr.length ? dislikesArr.join('、') : '暂未记录'
  };
}

Page({
  data: {
    heroBanner: asset('directory/meow-planet-hero.webp'),
    defaultAvatar: asset('design-webp/cat-home.webp'),
    activeTab: 'all', // all | same-city
    searchQuery: '',
    selectedBreed: '',
    showBreedSheet: false,
    breedKeyword: '',
    filteredBreedItems: CAT_BREED_ITEMS,
    items: [],
    activeIndex: 0,
    deckStack: [],
    deckCurrent: null,
    loadedImgMap: {},
    // 探探拖拽状态
    isDragging: false,
    dragX: 0,
    dragY: 0,
    dragRotate: 0,
    likeOpacity: 0,
    passOpacity: 0,
    nextProgress: 0,
    flyDir: '',
    loading: false,
    hasMore: false,
    requiresLogin: false,
    needsCity: false,
    summary: {
      totalCats: 0,
      sameNameCount: 0,
      sameCityCount: 0,
      unreadInterestsCount: 0,
      myCity: '',
      myCatNames: []
    },
    hotCities: DEFAULT_HOT_CITIES,
    activeCat: null,
    cardPanel: 'profile', // profile | favor
    favorType: 'interest', // interest | bond
    myCats: [],
    selectedMyCatId: '',
    relationTypes: RELATION_TYPES,
    selectedRelation: 'cp',
    bondMessage: '',
    submittingBond: false,
    interestMsg: '',
    quickGreetings: QUICK_GREETINGS,
    sendingInterest: false,
    showInbox: false,
    loadingInbox: false,
    inboxItems: [],
    showCitySheet: false,
    locatingCity: false,
    customCityInput: ''
  },

  onLoad(options) {
    adapter.setNavigationBarColor({ frontColor: '#20243C', backgroundColor: '#E8F2FF' }).catch(() => {});
    if (options?.tab && ['all', 'same-city'].includes(options.tab)) {
      this.setData({ activeTab: options.tab });
    }
    this.loadList(true);
  },

  onPullDownRefresh() {
    this.loadList(true).finally(() => {
      if (adapter.stopPullDownRefresh) adapter.stopPullDownRefresh();
    });
  },

  onImgLoaded(event) {
    const key = event?.currentTarget?.dataset?.key;
    if (!key || this.data.loadedImgMap[key]) return;
    this.setData({ [`loadedImgMap.${key}`]: true });
  },

  syncDeckSlots(items, activeIndex) {
    // 逆序放入 [第3张, 第2张, 第1张]，配合 wx:key="id" 让第 2 张原位无缝晋升为顶卡
    const deckStack = [];
    for (let slot = 2; slot >= 0; slot -= 1) {
      const cat = items[activeIndex + slot];
      if (cat) {
        deckStack.push({ ...cat, _slot: slot });
      }
    }
    this.setData({
      items,
      activeIndex,
      deckStack,
      deckCurrent: items[activeIndex] || null,
      isDragging: false,
      dragX: 0,
      dragY: 0,
      dragRotate: 0,
      likeOpacity: 0,
      passOpacity: 0,
      nextProgress: 0,
      flyDir: ''
    });
  },

  async loadList(reset = true) {
    if (reset) {
      this.setData({ loading: true, requiresLogin: false, needsCity: false });
    }
    const offset = reset ? 0 : this.data.items.length;
    try {
      const res = await api.listDirectoryCats({
        tab: this.data.activeTab,
        breed: this.data.selectedBreed,
        limit: 30,
        offset
      });
      const summary = res?.summary || this.data.summary;
      const hotCities = Array.isArray(res?.hotCities) && res.hotCities.length ? res.hotCities : this.data.hotCities;

      if (res?.requiresLogin) {
        this.setData({ hasMore: false, requiresLogin: true, needsCity: false, summary, hotCities });
        this.syncDeckSlots([], 0);
        return;
      }
      if (res?.needsCity) {
        this.setData({ hasMore: false, requiresLogin: false, needsCity: true, summary, hotCities, showCitySheet: true });
        this.syncDeckSlots([], 0);
        return;
      }
      const next = (Array.isArray(res?.items) ? res.items : []).map(decorateCat);
      const merged = reset ? next : [...this.data.items, ...next];
      const nextIndex = reset ? 0 : Math.min(this.data.activeIndex, merged.length);
      this.setData({
        hasMore: Boolean(res?.hasMore),
        requiresLogin: false,
        needsCity: false,
        summary,
        hotCities
      });
      this.syncDeckSlots(merged, nextIndex);
    } catch (error) {
      adapter.showToast(error?.message || '读取喵星球居民失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  /* ==================== 探探式堆叠滑卡物理手势 ==================== */

  onDeckTouchStart(event) {
    if (this._flying) return;
    const slot = Number(event?.currentTarget?.dataset?.slot);
    if (slot !== 0) return;
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    this._drag = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      dx: 0,
      dy: 0,
      moved: false
    };
    this.setData({ isDragging: true });
  },

  onDeckTouchMove(event) {
    if (!this._drag || this._flying) return;
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - this._drag.startX;
    const dy = touch.clientY - this._drag.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      this._drag.moved = true;
    }
    this._drag.dx = dx;
    this._drag.dy = dy;

    const dragRotate = Math.max(-18, Math.min(18, dx * 0.055));
    const likeOpacity = dx > 14 ? Math.min(1, (dx - 14) / 70) : 0;
    const passOpacity = dx < -14 ? Math.min(1, (-dx - 14) / 70) : 0;
    const nextProgress = Math.min(1, Math.abs(dx) / 110);

    this.setData({
      dragX: Math.round(dx),
      dragY: Math.round(dy * 0.22),
      dragRotate: Number(dragRotate.toFixed(2)),
      likeOpacity: Number(likeOpacity.toFixed(2)),
      passOpacity: Number(passOpacity.toFixed(2)),
      nextProgress: Number(nextProgress.toFixed(2))
    });
  },

  onDeckTouchEnd() {
    const drag = this._drag;
    this._drag = null;
    if (!drag || this._flying) return;

    if (drag.moved) {
      this._justDragged = true;
      clearTimeout(this._dragResetTimer);
      this._dragResetTimer = setTimeout(() => {
        this._justDragged = false;
      }, 150);
    }

    const elapsed = Math.max(16, Date.now() - drag.startTime);
    const velocity = Math.abs(drag.dx) / elapsed;
    const shouldRight = drag.dx >= SWIPE_THRESHOLD || (drag.dx >= SWIPE_FLICK_MIN_DX && velocity >= SWIPE_FLICK_VELOCITY);
    const shouldLeft = drag.dx <= -SWIPE_THRESHOLD || (drag.dx <= -SWIPE_FLICK_MIN_DX && velocity >= SWIPE_FLICK_VELOCITY);

    if (shouldRight) {
      this.commitSwipe('right');
    } else if (shouldLeft) {
      this.commitSwipe('left');
    } else {
      this.setData({
        isDragging: false,
        dragX: 0,
        dragY: 0,
        dragRotate: 0,
        likeOpacity: 0,
        passOpacity: 0,
        nextProgress: 0
      });
    }
  },

  commitSwipe(direction) {
    const current = this.data.deckCurrent;
    if (!current || this._flying) return;
    this._flying = true;

    this.setData({
      isDragging: false,
      flyDir: direction,
      likeOpacity: direction === 'right' ? 1 : 0,
      passOpacity: direction === 'left' ? 1 : 0,
      nextProgress: 1
    });

    // 右滑时顺手给非自己的小喵送出一次轻心动；已发送过则直接轻提示但不阻断切换
    if (direction === 'right') {
      if (current.isMine) {
        adapter.showToast('这是你自己家的小主角哦 ✨');
      } else if (current.interested) {
        adapter.showToast(`已经对「${current.name}」发送过心动啦 💗`);
      } else if (api.isLoggedIn && api.isLoggedIn()) {
        api.expressCatInterest(current.id, { message: '在喵星球右滑心动了 💗' })
          .then((res) => {
            this.updateCatInterestLocal(current.id, true, res?.interestCount ?? (current.interestCount + 1));
            if (res?.alreadyInterested) {
              adapter.showToast(`已经对「${current.name}」发送过心动啦 💗`);
            } else {
              adapter.showToast(`已向「${current.name}」送出心动 💗`);
            }
          })
          .catch(() => {});
      }
    }

    setTimeout(() => {
      const nextIndex = this.data.activeIndex + 1;
      this._flying = false;
      this.syncDeckSlots(this.data.items, nextIndex);
      if (this.data.hasMore && !this.data.loading && nextIndex >= this.data.items.length - 3) {
        this.loadList(false);
      }
    }, 240);
  },

  triggerPass() {
    if (!this.data.deckCurrent || this._flying) return;
    this.commitSwipe('left');
  },

  triggerLike() {
    if (!this.data.deckCurrent || this._flying) return;
    this.commitSwipe('right');
  },

  undoSwipe() {
    if (this._flying || this.data.activeIndex <= 0) return;
    this.syncDeckSlots(this.data.items, this.data.activeIndex - 1);
  },

  restartDeck() {
    if (!this.data.items.length) return;
    this.syncDeckSlots(this.data.items, 0);
  },

  onTapTopCard() {
    if (this._justDragged || this._flying) return;
    this.openCurrentDetail();
  },

  openCurrentDetail() {
    const cat = this.data.deckCurrent;
    if (!cat) return;
    const defaultMsg = cat.isSameName ? '咱家小喵居然同名耶 ✨' : '';
    this.setData({
      activeCat: cat,
      cardPanel: 'profile',
      favorType: 'interest',
      interestMsg: defaultMsg,
      bondMessage: ''
    });
  },

  /* ==================== 筛选与搜索 ==================== */

  onSelectTab(event) {
    const tab = event.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    this.setData({ activeTab: tab }, () => this.loadList(true));
  },

  openBreedSheet() {
    this.setData({
      showBreedSheet: true,
      breedKeyword: '',
      filteredBreedItems: CAT_BREED_ITEMS
    });
  },

  closeBreedSheet() {
    this.setData({ showBreedSheet: false });
  },

  onBreedSearchInput(event) {
    const keyword = String(event.detail.value || '').trim();
    const filtered = keyword
      ? CAT_BREED_ITEMS.filter((item) => item.name.includes(keyword))
      : CAT_BREED_ITEMS;
    this.setData({ breedKeyword: keyword, filteredBreedItems: filtered });
  },

  clearBreedSearch() {
    this.setData({ breedKeyword: '', filteredBreedItems: CAT_BREED_ITEMS });
  },

  clearBreedFilter() {
    if (!this.data.selectedBreed) return;
    this.setData({ selectedBreed: '', showBreedSheet: false }, () => this.loadList(true));
  },

  onSelectBreed(event) {
    const breed = String(event.currentTarget.dataset.breed || '');
    const changed = breed !== this.data.selectedBreed;
    this.setData({ selectedBreed: breed, showBreedSheet: false }, () => {
      if (changed) this.loadList(true);
    });
  },

  onSearchInput(event) {
    this.setData({ searchQuery: event.detail.value || '' });
  },

  onSearchConfirm() {
    this.loadList(true);
  },

  clearSearch() {
    this.setData({ searchQuery: '' }, () => this.loadList(true));
  },

  openLogin() {
    if (api.openLogin) api.openLogin();
    else adapter.navigateTo('/pages/login/login');
  },

  ensureLoggedIn(tip = '请先登录后操作') {
    if (api.isLoggedIn && api.isLoggedIn()) return true;
    adapter.showToast(tip);
    this.openLogin();
    return false;
  },

  closeCenterCard() {
    this.setData({ activeCat: null, cardPanel: 'profile', interestMsg: '', bondMessage: '' });
  },

  async openFavorPanelWithType(event) {
    const type = event?.currentTarget?.dataset?.type || 'interest';
    if (type === 'interest' && this.data.activeCat?.interested) {
      adapter.showToast(`已经对「${this.data.activeCat.name}」发送过心动啦 💗`);
      return;
    }
    if (!this.ensureLoggedIn('请先登录后发送好感')) return;
    let cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
    if (!cats.length && api.syncCats) {
      try {
        await api.syncCats();
        cats = (storage.getCats() || []).filter((c) => !c.archivedAt);
      } catch (e) { /* 忽略同步失败 */ }
    }
    if (type === 'bond' && !cats.length) {
      adapter.showToast('请先创建一只自己的猫咪档案再申请结伴');
      return;
    }
    const prefId = storage.getCurrentCatId();
    const selectedMyCatId = cats.some((c) => c.id === prefId) ? prefId : (cats[0]?.id || '');
    this.setData({
      cardPanel: 'favor',
      favorType: type,
      myCats: cats,
      selectedMyCatId
    });
  },

  backToProfilePanel() {
    this.setData({ cardPanel: 'profile' });
  },

  selectFavorType(event) {
    const type = event.currentTarget.dataset.type || 'interest';
    if (type === 'bond' && !this.data.myCats.length) {
      adapter.showToast('请先创建一只自己的猫咪档案再申请结伴');
      return;
    }
    this.setData({ favorType: type });
  },

  pickGreeting(event) {
    const msg = event.currentTarget.dataset.msg || '';
    this.setData({ interestMsg: msg });
  },

  onInterestMsgInput(event) {
    this.setData({ interestMsg: event.detail.value || '' });
  },

  selectBondMyCat(event) {
    const id = event.currentTarget.dataset.id;
    if (id) this.setData({ selectedMyCatId: id });
  },

  selectBondRelation(event) {
    const key = event.currentTarget.dataset.key;
    if (key) this.setData({ selectedRelation: key });
  },

  onBondMessageInput(event) {
    this.setData({ bondMessage: event.detail.value || '' });
  },

  updateCatInterestLocal(catId, interested, interestCount) {
    const items = this.data.items.map((x) => (
      x.id === catId ? { ...x, interested, interestCount } : x
    ));
    const deckStack = (this.data.deckStack || []).map((x) => (
      x.id === catId ? { ...x, interested, interestCount } : x
    ));
    const activeCat = this.data.activeCat && this.data.activeCat.id === catId
      ? { ...this.data.activeCat, interested, interestCount }
      : this.data.activeCat;
    const deckCurrent = this.data.deckCurrent && this.data.deckCurrent.id === catId
      ? { ...this.data.deckCurrent, interested, interestCount }
      : this.data.deckCurrent;
    this.setData({ items, deckStack, activeCat, deckCurrent });
  },

  async submitActiveInterest() {
    const cat = this.data.activeCat;
    if (!cat || this.data.sendingInterest) return;
    if (cat.interested) {
      adapter.showToast(`已经对「${cat.name}」发送过心动啦 💗`);
      return;
    }
    if (!this.ensureLoggedIn('请先登录后发送好感')) return;
    this.setData({ sendingInterest: true });
    try {
      const res = await api.expressCatInterest(cat.id, { message: this.data.interestMsg.trim() });
      this.updateCatInterestLocal(cat.id, true, res.interestCount);
      adapter.showToast(
        res?.alreadyInterested ? `已经对「${cat.name}」发送过心动啦 💗` : '心动已送达给喵主人 💌',
        res?.alreadyInterested ? 'none' : 'success'
      );
      this.setData({ activeCat: null, cardPanel: 'profile', interestMsg: '' });
    } catch (error) {
      adapter.showToast(error?.message || '发送失败');
    } finally {
      this.setData({ sendingInterest: false });
    }
  },

  async cancelActiveInterest() {
    const cat = this.data.activeCat;
    if (!cat || this.data.sendingInterest) return;
    this.setData({ sendingInterest: true });
    try {
      const res = await api.cancelCatInterest(cat.id);
      this.updateCatInterestLocal(cat.id, false, res.interestCount);
      adapter.showToast('已取消感兴趣');
      this.setData({ activeCat: null, cardPanel: 'profile', interestMsg: '' });
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    } finally {
      this.setData({ sendingInterest: false });
    }
  },

  async submitBondRequest() {
    const targetCatId = this.data.activeCat?.id;
    if (!targetCatId || !this.data.selectedMyCatId || this.data.submittingBond) return;
    this.setData({ submittingBond: true });
    try {
      const res = await api.requestCatBond({
        myCatId: this.data.selectedMyCatId,
        targetCatId,
        relationType: this.data.selectedRelation,
        message: this.data.bondMessage.trim()
      });
      this.setData({ activeCat: null, cardPanel: 'profile', bondMessage: '' });
      adapter.showToast(
        res?.autoAccepted ? '结伴成功！已在亲密关系中生效 💞' : '亲密关系申请已发送，等对方同意哦 💞',
        'success'
      );
    } catch (error) {
      adapter.showToast(error?.message || '发送亲密关系申请失败');
    } finally {
      this.setData({ submittingBond: false });
    }
  },

  previewActiveLifePhoto(event) {
    const url = event.currentTarget.dataset.url;
    if (!url || !this.data.activeCat) return;
    const urls = (this.data.activeCat.lifePhotos || []).map((p) => p.url).filter(Boolean);
    adapter.previewImage(url, urls).catch(() => {});
  },

  openActiveCatAlbum() {
    const cat = this.data.activeCat;
    if (!cat || !cat.id) return;
    if (!this.ensureLoggedIn('请先登录后查看完整相册')) return;
    router.push(
      `/subpackages/companion/cat-album/cat-album?catId=${encodeURIComponent(cat.id)}&catName=${encodeURIComponent(cat.name || '')}`
    );
  },

  async openInbox() {
    if (!this.ensureLoggedIn('请先登录查看收到的好感消息')) return;
    this.setData({ showInbox: true, loadingInbox: true });
    try {
      const res = await api.listCatInterestsInbox();
      const inboxItems = (Array.isArray(res?.items) ? res.items : []).map((x) => ({
        ...x,
        timeLabel: formatRelativeTime(x.createdAt)
      }));
      this.setData({ inboxItems });
      if (this.data.summary.unreadInterestsCount > 0 || res?.unreadCount > 0) {
        api.markCatInterestsRead().catch(() => {});
        this.setData({ 'summary.unreadInterestsCount': 0 });
      }
    } catch (error) {
      adapter.showToast(error?.message || '读取消息失败');
    } finally {
      this.setData({ loadingInbox: false });
    }
  },

  closeInbox() {
    this.setData({ showInbox: false });
  },

  openCitySheet() {
    if (!this.ensureLoggedIn('请先登录后设置城市')) return;
    this.setData({ showCitySheet: true, customCityInput: '' });
  },

  closeCitySheet() {
    this.setData({ showCitySheet: false });
  },

  onCustomCityInput(event) {
    this.setData({ customCityInput: event.detail.value || '' });
  },

  async applyCity(payload) {
    try {
      const res = await api.saveUserCity(payload);
      const city = res?.city || '';
      if (city) {
        // 同步更新到本地个人信息与 ym_user，确保「我的言喵」城市信息一致
        if (storage.saveUserProfile) {
          const prevProfile = storage.getUserProfile ? storage.getUserProfile() : {};
          storage.saveUserProfile({ ...prevProfile, city });
        }
        this.setData({
          'summary.myCity': city,
          showCitySheet: false,
          customCityInput: ''
        });
        adapter.showToast(`已更新城市为「${city}」并同步至个人资料`, 'success');
        this.loadList(true);
      }
    } catch (error) {
      adapter.showToast(error?.message || '保存城市失败');
    }
  },

  async locateMyCity() {
    if (this.data.locatingCity) return;
    this.setData({ locatingCity: true });
    try {
      const loc = await adapter.getLocation({ type: 'gcj02' });
      if (loc && Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude))) {
        await this.applyCity({ latitude: Number(loc.latitude), longitude: Number(loc.longitude) });
      } else {
        adapter.showToast('未获取到定位，请手动选择城市');
      }
    } catch (error) {
      adapter.showToast('定位未授权，可直接点击下方热门城市');
    } finally {
      this.setData({ locatingCity: false });
    }
  },

  pickHotCity(event) {
    const city = event.currentTarget.dataset.city;
    if (city) this.applyCity({ city });
  },

  saveCustomCity() {
    const city = this.data.customCityInput.trim();
    if (!city) {
      adapter.showToast('请输入城市名');
      return;
    }
    this.applyCity({ city });
  },

  noop() {}
});
