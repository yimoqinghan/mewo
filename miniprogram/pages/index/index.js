const storage = require('../../utils/storage');
const api = require('../../services/api');
const adapter = require('../../utils/adapter');
const { isLoggedIn, requireLogin } = require('../../utils/auth-guard');
const { asset } = require('../../utils/assets');
const { getActiveCats } = require('../../utils/cat-archive');
const { decorateCat } = require('../../utils/cat-profile');

const LIKE_STORAGE_KEY = 'ym_home_cat_likes';

const pageAssets = {
  officialLogo: asset('design-webp/official-logo.webp'),
  homeCat: asset('design-webp/cat-home-cool-stand.webp'),
  homeCatBlink: asset('design-webp/cat-home-cool-stand-blink.webp'),
  touchCat: asset('design-webp/cat-touch.webp'),
  menuCat: asset('design-webp/cat-menu-perched.webp'),
  quickCamera: asset('submodule-icons-v2/create-camera.webp'),
  quickChat: asset('submodule-icons-v2/presence-chat.webp'),
  quickWorks: asset('submodule-icons-v2/create-works.webp'),
  quickToolbox: asset('module-entries/play.webp')
};

const MORE_MENU_ITEMS = [
  { key: 'ai', title: 'AI 创意生图', subtitle: '给小猫咪生成异形/漫画大片', badge: '✦', tone: 'ink' },
  { key: 'emoji', title: '贴纸与动图', subtitle: '制作专属表情包与 GIF', badge: '☺', tone: 'cream' },
  { key: 'video', title: '喵视频短片', subtitle: '上滑刷短片或一键成片', badge: '▶', tone: 'rose' },
  { key: 'share', title: '分享此刻', subtitle: '让更多人看到它的可爱', badge: '↗', tone: 'sky' }
];

const CARE_TOOLBOX_ITEMS = [
  { key: 'vaccine', title: '疫苗接种', sub: '免疫护盾', glyph: '💉', tone: 'mint', icon: asset('care-tools/vaccine.png') },
  { key: 'cat-ledger', title: '开销记录', sub: '喵咪账本', glyph: '👛', tone: 'blue', icon: asset('care-tools/expense.png') },
  { key: 'weight', title: '体重记录', sub: '趋势曲线', glyph: '⚖️', tone: 'amber', icon: asset('care-tools/weight.png') },
  { key: 'medicine', title: '吃药记录', sub: '药盒打卡', glyph: '💊', tone: 'lilac', icon: asset('care-tools/medicine.png') },
  { key: 'deworm', title: '驱虫记录', sub: '防护周期', glyph: '🛡️', tone: 'coral', icon: asset('care-tools/deworm.png') },
  { key: 'groom', title: '洗护记录', sub: '香香SPA', glyph: '🫧', tone: 'sky', icon: asset('care-tools/groom.png') },
  { key: 'calendar', title: '日历视图', sub: '日程总览', glyph: '📅', tone: 'violet', icon: asset('care-tools/calendar.png') },
  { key: 'growth', title: '成长记录', sub: '拍立得墙', glyph: '📸', tone: 'rose', icon: asset('care-tools/growth.png') },
  { key: 'body', title: '体型记录', sub: 'BCS评估', glyph: '📏', tone: 'peach', icon: asset('care-tools/body.png') }
];

const TOOLBOX_ITEMS = [
  { key: 'camera', title: '喵喵相机', icon: asset('submodule-icons-v2/create-camera.webp') },
  { key: 'ai', title: 'AI 漫画', icon: asset('submodule-icons-v2/create-comic.webp') },
  { key: 'emoji', title: '喵表情', icon: asset('submodule-icons-v2/create-emoji.webp') },
  { key: 'gif', title: 'GIF 动图', icon: asset('submodule-icons-v2/create-gif.webp') },
  { key: 'video', title: '喵视频', icon: asset('submodule-icons-v2/create-video.webp') },
  { key: 'plaza', title: '喵广场', icon: asset('submodule-icons-v2/create-works.webp') },
  { key: 'notices', title: '喵互助', icon: asset('submodule-icons-v2/play-shop.webp') },
  { key: 'bonds', title: '亲密关系', icon: asset('submodule-icons-v2/presence-chat.webp') },
  { key: 'calendar', title: '喵日历', icon: asset('submodule-icons-v2/presence-calendar.webp') },
  { key: 'cat-ledger', title: '喵记账', icon: asset('welfare/cat-coin.webp') },
  { key: 'cat-translator', title: '猫咪翻译', icon: asset('submodule-icons-v2/content-cat-translator.webp') },
  { key: 'trace-map', title: '喵迹地图', icon: asset('design-webp/ui/stray-cat-trace-marker-generated.png') },
  { key: 'fortune', title: '喵老仙', icon: asset('submodule-icons-v2/play-fortune.webp') },
  { key: 'cyber-blessing', title: '赛博祈福', icon: asset('design-webp/ui/cyber-blessing/wood-fish-generated.png') },
  { key: 'adoption', title: '爱心领养', icon: asset('design-webp/cat-home-cool-stand.webp') },
  { key: 'welfare', title: '每日福利', icon: asset('submodule-icons-v2/play-shop.webp') }
];

const PET_REPLIES = [
  '喵～好舒服！',
  '再摸一下嘛 ♡',
  '咕噜咕噜～',
  '今天也要开心呀！'
];

function isCustomVisual(cat) {
  if (!cat) return false;
  if (cat.avatar3d) return true;
  if (Array.isArray(cat.photos) && cat.photos.length > 0) return true;
  const avatar = String(cat.avatar || '');
  return Boolean(avatar) && !avatar.includes('cat-home.webp');
}

function buildCatMeta(cat) {
  if (!cat) return '添加你的第一只喵';
  const parts = [];
  if (cat.breed) parts.push(cat.breed);
  if (cat.ageText && cat.ageText !== '年龄未记录') parts.push(cat.ageText);
  if (cat.weightText && cat.weightText !== '未记录') parts.push(cat.weightText);
  return parts.length ? parts.join(' · ') : '点此完善它的档案';
}

function buildGenderSymbol(gender) {
  if (gender === 'male' || gender === '小王子' || gender === '公') return '♂';
  if (gender === 'female' || gender === '小公主' || gender === '母') return '♀';
  return '';
}

function buildCalendarBadge(catId) {
  const events = storage.getCalendarEvents();
  if (!Array.isArray(events) || !events.length) {
    return { text: '记日程', hasPending: false };
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  const relevant = events.filter((item) => {
    const matchCat = !catId || !item.catId || item.catId === catId;
    const isUpcoming = !item.date || item.date >= todayStr;
    return matchCat && isUpcoming;
  });
  if (relevant.length) {
    const next = relevant[0];
    const label = next.title ? String(next.title).slice(0, 5) : `${relevant.length}项待办`;
    return { text: label, hasPending: true };
  }
  return { text: '喵日历', hasPending: false };
}

Page({
  data: {
    loggedIn: isLoggedIn(),
    assets: pageAssets,
    statusBarHeight: 44,
    cats: [],
    currentCat: null,
    currentCatIndex: 0,
    catMeta: '添加你的第一只喵',
    catGenderSymbol: '',
    calendarBadgeText: '去建档',
    likeCount: 0,
    likePulse: false,
    likeCombo: 0,
    likeParticles: [],
    blink: false,
    isTouchingCat: false,
    speechText: '',
    showMoreMenu: false,
    showToolbox: false,
    showCareToolbox: false,
    showShareSheet: false,
    homeShareCaption: '和喵一起，把生活过的可爱一些。',
    moreMenuItems: MORE_MENU_ITEMS,
    toolboxItems: TOOLBOX_ITEMS,
    careToolboxItems: CARE_TOOLBOX_ITEMS
  },

  onLoad() {
    const authed = isLoggedIn();
    const patch = { loggedIn: authed };
    try {
      const info = adapter.getSystemInfoSync();
      if (info && info.statusBarHeight) {
        patch.statusBarHeight = info.statusBarHeight;
      }
    } catch (error) {
      // 使用默认安全区高度兜底
    }
    this.setData(patch);
  },

  onShow() {
    const authed = isLoggedIn();
    this.setData({
      loggedIn: authed,
      ...(authed ? {} : { showMoreMenu: false, showToolbox: false, showCareToolbox: false, showShareSheet: false })
    });
    if (!authed) {
      this.stopTimers();
      return;
    }
    this._refreshedAvatarIds = new Set();
    this.syncHomeData();
    this.startBlinkLoop();
    api.syncCats().then(() => {
      this.syncHomeData();
    }).catch(() => {});
  },

  openLogin() {
    api.openLogin ? api.openLogin() : adapter.navigateTo('/pages/login/login').catch(() => {});
  },

  onHide() {
    this.stopTimers();
  },

  onUnload() {
    this.stopTimers();
  },

  stopTimers() {
    clearInterval(this.blinkTimer);
    clearTimeout(this.blinkOffTimer);
    clearTimeout(this.touchTimer);
    clearTimeout(this.likePulseTimer);
    clearTimeout(this.likeComboTimer);
    clearTimeout(this.particleCleanTimer);
  },

  syncHomeData() {
    const rawCats = getActiveCats(storage.getCats()).map((cat) => {
      const decorated = decorateCat(cat);
      const displayVisual = decorated.avatar3d || decorated.avatar;
      return {
        ...decorated,
        hasCustomVisual: isCustomVisual(decorated),
        is3dVisual: Boolean(decorated.avatar3d),
        displayVisual,
        metaText: buildCatMeta(decorated),
        genderSymbol: buildGenderSymbol(decorated.gender)
      };
    });

    if (!rawCats.length) {
      this.setData({
        cats: [],
        currentCat: null,
        currentCatIndex: 0,
        catMeta: '添加你的第一只喵',
        catGenderSymbol: '',
        calendarBadgeText: '去建档',
        likeCount: this.getLikeCount('mascot'),
        homeShareCaption: '和喵一起，把生活过的可爱一些。'
      });
      return;
    }

    const storedId = storage.getCurrentCatId();
    let idx = rawCats.findIndex((c) => c.id === storedId);
    if (idx < 0) idx = 0;
    const currentCat = rawCats[idx];
    storage.setCurrentCatId(currentCat.id);
    const badge = buildCalendarBadge(currentCat.id);

    this.setData({
      cats: rawCats,
      currentCat,
      currentCatIndex: idx,
      catMeta: currentCat.metaText,
      catGenderSymbol: currentCat.genderSymbol,
      calendarBadgeText: badge.text,
      likeCount: this.getLikeCount(currentCat.id),
      homeShareCaption: `我家「${currentCat.name}」正在言喵营业中，快来看看它的可爱瞬间！`
    });
  },

  async onCatVisualError(event) {
    const catId = event.currentTarget.dataset.id;
    const cat = this.data.cats.find((c) => c.id === catId);
    if (!cat || !cat.avatar3d || !api.refreshCatAvatar3d) return;
    if (!this._refreshedAvatarIds) this._refreshedAvatarIds = new Set();
    if (this._refreshedAvatarIds.has(catId)) return;
    const freshUrl = await api.refreshCatAvatar3d(cat).catch(() => '');
    if (freshUrl) {
      this._refreshedAvatarIds.add(catId);
      this.syncHomeData();
    }
  },

  getLikeMap() {
    const map = adapter.storageGet(LIKE_STORAGE_KEY, {});
    return map && typeof map === 'object' ? map : {};
  },

  getLikeCount(key) {
    const map = this.getLikeMap();
    return Math.max(0, Number(map[key]) || 0);
  },

  incrementLike() {
    const key = this.data.currentCat ? this.data.currentCat.id : 'mascot';
    const map = this.getLikeMap();
    const next = Math.max(0, Number(map[key]) || 0) + 1;
    map[key] = next;
    adapter.storageSet(LIKE_STORAGE_KEY, map);

    // 抖音直播间连点飘心粒子 + 连击计数
    const now = Date.now();
    const nextCombo = (this.lastLikeAt && now - this.lastLikeAt < 1300) ? this.data.likeCombo + 1 : 1;
    this.lastLikeAt = now;

    const symbols = ['♥', '✦', '🐾', '♡', '♥'];
    const colors = ['#f66e9c', '#ff5c8a', '#ffe27a', '#78b4fb', '#ff8fb8'];
    const tracks = ['a', 'b', 'c'];
    const burstCount = nextCombo >= 3 ? 3 : 2;
    const newParticles = [];
    for (let i = 0; i < burstCount; i++) {
      const seed = (next + i + Math.floor(Math.random() * 10));
      newParticles.push({
        id: `p-${now}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        symbol: symbols[seed % symbols.length],
        color: colors[(seed + i) % colors.length],
        track: tracks[(seed + i) % tracks.length],
        size: 30 + (seed % 3) * 10,
        offsetX: (i - 1) * 18
      });
    }
    const mergedParticles = [...this.data.likeParticles, ...newParticles].slice(-16);

    clearTimeout(this.likePulseTimer);
    clearTimeout(this.likeComboTimer);
    clearTimeout(this.particleCleanTimer);

    this.setData({
      likeCount: next,
      likePulse: true,
      likeCombo: nextCombo,
      likeParticles: mergedParticles
    });

    this.likePulseTimer = setTimeout(() => {
      this.setData({ likePulse: false });
    }, 260);
    this.likeComboTimer = setTimeout(() => {
      this.setData({ likeCombo: 0 });
    }, 1400);
    this.particleCleanTimer = setTimeout(() => {
      this.setData({ likeParticles: [] });
    }, 1250);
  },

  startBlinkLoop() {
    clearInterval(this.blinkTimer);
    this.blinkTimer = setInterval(() => {
      if (this.data.isTouchingCat) return;
      this.setData({ blink: true });
      clearTimeout(this.blinkOffTimer);
      this.blinkOffTimer = setTimeout(() => {
        this.setData({ blink: false });
      }, 240);
    }, 5200);
  },

  onStageSwiperChange(event) {
    const index = Number(event.detail?.current);
    if (Number.isNaN(index) || index === this.data.currentCatIndex) return;
    this.switchToCatIndex(index);
  },

  onSlideTap(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isNaN(index) && index !== this.data.currentCatIndex) {
      this.switchToCatIndex(index);
      return;
    }
    this.onCatTap();
  },

  selectCatByIndex(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (Number.isNaN(index)) return;
    this.switchToCatIndex(index);
  },

  switchToCatIndex(index) {
    const cats = this.data.cats;
    if (!cats.length || index < 0 || index >= cats.length) return;
    const nextCat = cats[index];
    storage.setCurrentCatId(nextCat.id);
    const app = getApp();
    if (app?.globalData) app.globalData.currentCatId = nextCat.id;
    const badge = buildCalendarBadge(nextCat.id);
    this.setData({
      currentCat: nextCat,
      currentCatIndex: index,
      catMeta: nextCat.metaText,
      catGenderSymbol: nextCat.genderSymbol,
      calendarBadgeText: badge.text,
      likeCount: this.getLikeCount(nextCat.id),
      speechText: '',
      isTouchingCat: false,
      homeShareCaption: `我家「${nextCat.name}」正在言喵营业中，快来看看它的可爱瞬间！`
    });
  },

  onCatTap() {
    if (!requireLogin()) return;
    if (this.data.showMoreMenu) {
      this.setData({ showMoreMenu: false });
      return;
    }
    this.triggerPetInteraction();
  },

  onLikeTap() {
    if (!requireLogin()) return;
    this.triggerPetInteraction();
  },

  triggerPetInteraction() {
    this.incrementLike();
    const cat = this.data.currentCat;
    const reply = cat && cat.catchphrase && this.data.likeCount % 2 === 1
      ? cat.catchphrase
      : PET_REPLIES[this.data.likeCount % PET_REPLIES.length];
    clearTimeout(this.touchTimer);
    this.setData({
      isTouchingCat: true,
      blink: false,
      speechText: reply
    });
    this.touchTimer = setTimeout(() => {
      this.setData({
        isTouchingCat: false,
        speechText: ''
      });
    }, 1700);
  },

  openCurrentCatProfile() {
    if (!requireLogin()) return;
    const id = this.data.currentCat?.id;
    if (!id) return this.openAddCat();
    adapter.navigateTo(`/pages/cat-profile/cat-profile?id=${encodeURIComponent(id)}`);
  },

  onStatusBadgeTap() {
    if (!requireLogin()) return;
    if (!this.data.currentCat) {
      return this.openAddCat();
    }
    adapter.navigateTo('/subpackages/companion/calendar/calendar');
  },

  openAddCat() {
    if (!requireLogin()) return;
    adapter.navigateTo('/pages/cat-edit/cat-edit');
  },

  toggleMoreMenu() {
    if (!requireLogin()) return;
    this.setData({
      showMoreMenu: !this.data.showMoreMenu,
      showToolbox: false
    });
  },

  closeMoreMenu() {
    if (this.data.showMoreMenu) {
      this.setData({ showMoreMenu: false });
    }
  },

  safeNavigate(url, options = {}) {
    if (!requireLogin()) return;
    if (!url) return;
    return adapter.navigateTo(url, options).catch(() => adapter.redirectTo(url).catch(() => {}));
  },

  onMoreMenuTap(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({ showMoreMenu: false });
    if (key === 'ai') return this.safeNavigate('/subpackages/creation/create/create');
    if (key === 'emoji') return this.safeNavigate('/subpackages/creation/special-create/special-create?type=emoji');
    if (key === 'video') return this.safeNavigate('/subpackages/creation/video-feed/video-feed', { animationType: 'none', animationDuration: 0 });
    if (key === 'share') this.openHomeShare();
  },

  openCapture() {
    this.closeMoreMenu();
    this.safeNavigate('/subpackages/creation/capture/capture?target=create');
  },

  openWorks() {
    this.closeMoreMenu();
    this.safeNavigate('/subpackages/creation/works/works');
  },

  openToolbox() {
    if (!requireLogin()) return;
    this.closeMoreMenu();
    this.setData({ showToolbox: true, showCareToolbox: false });
  },

  closeToolbox() {
    this.setData({ showToolbox: false });
  },

  openCareToolbox() {
    if (!requireLogin()) return;
    this.closeMoreMenu();
    this.setData({ showCareToolbox: true, showToolbox: false });
  },

  closeCareToolbox() {
    this.setData({ showCareToolbox: false });
  },

  onCareToolboxItemTap(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({ showCareToolbox: false });
    if (!key) return;
    if (key === 'cat-ledger') return this.safeNavigate('/subpackages/companion/cat-ledger/cat-ledger');
    if (key === 'calendar') return this.safeNavigate('/subpackages/companion/calendar/calendar');
    return this.safeNavigate(`/subpackages/companion/care-tool/care-tool?tool=${encodeURIComponent(key)}`);
  },

  onCareToolIconLoad(event) {
    const key = event.currentTarget.dataset.key;
    const idx = this.data.careToolboxItems.findIndex((item) => item.key === key);
    if (idx < 0 || this.data.careToolboxItems[idx].iconLoaded) return;
    this.setData({ [`careToolboxItems[${idx}].iconLoaded`]: true });
  },

  onCareToolIconError(event) {
    const key = event.currentTarget.dataset.key;
    const careToolboxItems = this.data.careToolboxItems.map((item) => (
      item.key === key ? { ...item, iconFailed: true, iconLoaded: true } : item
    ));
    this.setData({ careToolboxItems });
  },

  onToolboxItemTap(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({ showToolbox: false });
    if (key === 'camera') return this.safeNavigate('/subpackages/creation/capture/capture?target=create');
    if (key === 'ai') return this.safeNavigate('/subpackages/creation/create/create');
    if (key === 'emoji' || key === 'gif') return this.safeNavigate(`/subpackages/creation/special-create/special-create?type=${key}`);
    if (key === 'video') return this.safeNavigate('/subpackages/creation/video-feed/video-feed', { animationType: 'none', animationDuration: 0 });
    if (key === 'plaza') return this.safeNavigate('/subpackages/community/plaza/plaza');
    if (key === 'notices') return this.safeNavigate('/subpackages/community/notices/notices');
    if (key === 'bonds') return this.safeNavigate('/subpackages/community/bonds/bonds');
    if (key === 'calendar') return this.safeNavigate('/subpackages/companion/calendar/calendar');
    if (key === 'cat-ledger') return this.safeNavigate('/subpackages/companion/cat-ledger/cat-ledger');
    if (key === 'cat-translator') return this.safeNavigate('/subpackages/companion/cat-translator/cat-translator');
    if (key === 'trace-map') return this.safeNavigate('/subpackages/companion/trace-map/trace-map');
    if (key === 'fortune') return this.safeNavigate('/subpackages/companion/fortune/fortune');
    if (key === 'cyber-blessing') return this.safeNavigate('/subpackages/companion/cyber-blessing/cyber-blessing');
    if (key === 'adoption') return this.safeNavigate('/subpackages/companion/adoption/adoption');
    if (key === 'welfare') return this.safeNavigate('/pages/welfare/welfare');
  },

  onToolboxIconLoad(event) {
    const key = event.currentTarget.dataset.key;
    const idx = this.data.toolboxItems.findIndex((item) => item.key === key);
    if (idx < 0 || this.data.toolboxItems[idx].iconLoaded) return;
    this.setData({ [`toolboxItems[${idx}].iconLoaded`]: true });
  },

  onToolboxIconError(event) {
    const key = event.currentTarget.dataset.key;
    const toolboxItems = this.data.toolboxItems.map((item) => (
      item.key === key ? { ...item, iconFailed: true, iconLoaded: true } : item
    ));
    this.setData({ toolboxItems });
  },

  showChat() {
    this.closeMoreMenu();
    const cats = getActiveCats(storage.getCats());
    if (!cats.length) {
      adapter.showToast('先创建喵档案，才能和喵聊天');
      return this.safeNavigate('/pages/cat-edit/cat-edit');
    }
    return this.safeNavigate('/subpackages/companion/chat/chat');
  },

  openHomeShare() {
    this.setData({ showShareSheet: true });
  },

  closeHomeShare() {
    this.setData({ showShareSheet: false });
  },

  openCurrentCatCard() {
    this.setData({ showShareSheet: false });
    const id = this.data.currentCat?.id;
    if (!id) return;
    adapter.navigateTo(`/subpackages/companion/cat-card/cat-card?id=${encodeURIComponent(id)}`);
  },

  goNavHome() {
    this.setData({ showMoreMenu: false, showToolbox: false });
  },

  goNavCats() {
    adapter.reLaunch('/pages/cats/cats').catch(() => {});
  },

  goNavWorks() {
    adapter.reLaunch('/subpackages/creation/works/works').catch(() => {});
  },

  goNavMine() {
    adapter.reLaunch('/pages/mine/mine').catch(() => {});
  },

  stopTap() {},

  onShareAppMessage() {
    const cat = this.data.currentCat;
    return {
      title: this.data.homeShareCaption || '和喵一起，把生活过的可爱一些。',
      path: '/pages/index/index',
      imageUrl: cat?.displayVisual || cat?.avatar || ''
    };
  },

  onShareTimeline() {
    const cat = this.data.currentCat;
    return {
      title: this.data.homeShareCaption || '言喵 · 和喵一起，把生活过的可爱一些。',
      imageUrl: cat?.displayVisual || cat?.avatar || ''
    };
  }
});
