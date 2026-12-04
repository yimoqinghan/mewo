const storage = require('../../utils/storage');
const api = require('../../services/api');
const adapter = require('../../utils/adapter');
const router = require('../../utils/router');
const sound = require('../../utils/sound');
const { isLoggedIn, requireLogin, openLogin } = require('../../utils/auth-guard');
const { asset } = require('../../utils/assets');
const { getActiveCats } = require('../../utils/cat-archive');
const { decorateCat } = require('../../utils/cat-profile');

const ONBOARD_KEY = 'yanmiao_onboard_v2_done';
const ONBOARD_REPLAY_KEY = 'yanmiao_onboard_force_replay';

function buildOnboardSteps(hasCats) {
  const list = [];
  if (!hasCats) {
    list.push({
      selector: '.stage-add-cta',
      pad: 8,
      radius: 28,
      badge: '✨ 必做第 1 步 · 3D 专属小喵',
      title: '先创建你的第一只 3D 小喵',
      desc: '点这里上传一张主子照片，立即建立专属档案并一键生成可换装、会眨眼的 3D 立体小喵形象！',
      actionLabel: '立即创建 3D 喵',
      actionUrl: '/subpackages/profile/cat-edit/cat-edit'
    });
  }
  list.push(
    {
      selector: '.pet-ribbon',
      pad: 6,
      radius: 24,
      badge: '🐾 猫咪身份条 & 3D 换装',
      title: hasCats ? '管理主子档案与 3D 换装' : '随时切换多猫与记日程',
      desc: hasCats
        ? '点这里进入猫咪档案室，支持生成/更换 3D 立体形象、添加更多小喵与按月珍藏生活照，右侧角标可记日程。'
        : '建好猫咪后，点这里查看完整档案、随时给 3D 小喵换装或添加多只主子，右侧小胶囊可记录疫苗与洗护日程。'
    },
    {
      selector: '.hero-right-row',
      pad: 6,
      radius: 22,
      badge: '🧰 工具箱 & 快创',
      title: '养猫护理工具与快捷创作',
      desc: '「工具箱」收纳疫苗、驱虫、体重、记账等 9 项健康工具；「快创」可一键直达 AI 生图、贴纸与视频。'
    },
    {
      selector: '.home-planet-orb',
      pad: 6,
      radius: 46,
      badge: '🪐 悬浮黑猫星球',
      title: '飞去喵星球邂逅同城小喵',
      desc: '点击这颗旋转的小黑猫星球，即可左右滑结交全国同城小喵、查看 3D 护照卡并绑定亲密关系！'
    },
    {
      selector: '.shutter-hero',
      pad: 6,
      radius: 26,
      badge: '📸 AI 快门 · 拍一张',
      title: '拍一张照，解锁 AI 喵作宇宙',
      desc: '核心创作入口！上传或拍摄一张主子照片，一键生成异形大片、透明贴纸、循环 GIF 与沉浸喵视频。'
    },
    {
      selector: '.bento-bar',
      pad: 6,
      radius: 22,
      badge: '🧭 喵玩法库',
      title: '全部特色玩法一键展开',
      desc: '点这里随时打开全部玩法抽屉，AI 喵画、表情动图、AI 喵影、喵大仙与爱心领养一网打尽。'
    },
    {
      componentId: '#homeBottomNav',
      selector: '.js-nav-plaza',
      pad: 8,
      radius: 22,
      badge: '🎡 喵广场',
      title: '刷全服萌宠大片与亲测好物',
      desc: '逛全服铲屎官晒出的 AI 喵作与萌宠日常，看猫粮/猫砂亲测避坑点评，顶部还可直达喵互助与爱心领养！'
    },
    {
      componentId: '#homeBottomNav',
      selector: '.js-nav-video',
      pad: 8,
      radius: 42,
      badge: '🎬 喵视频 · 短视频流',
      title: '上滑沉浸刷爆款喵视频',
      desc: '点击底部热播小爪进入全屏竖屏短视频流：上滑秒切下一条、双击爆爱心，还能一键拍同款！'
    }
  );
  const total = list.length;
  return list.map((item, idx) => ({ ...item, step: `${idx + 1} / ${total}` }));
}

const pageAssets = {
  officialLogo: asset('design-webp/official-logo.webp'),
  homeCat: asset('design-webp/cat-home-cool-stand.webp'),
  homeCatBlink: asset('design-webp/cat-home-cool-stand-blink.webp'),
  touchCat: asset('design-webp/cat-touch.webp'),
  menuCat: asset('design-webp/cat-menu-perched.webp'),
  quickCamera: asset('submodule-icons-v2/create-camera.webp'),
  quickChat: asset('submodule-icons-v2/presence-chat.webp'),
  quickWorks: asset('submodule-icons-v2/create-works.webp'),
  quickFortune: asset('submodule-icons-v2/play-fortune.webp'),
  quickTranslator: asset('submodule-icons-v2/content-cat-translator.webp'),
  quickToolbox: asset('module-entries/play.webp'),
  meowPlanetIcon: asset('directory/meow-planet-blackcat.png'),
  encounterMeowIcon: asset('trace-snaps/encounter-meow-icon.png')
};

const MORE_MENU_ITEMS = [
  { key: 'ai', title: 'AI 喵画', subtitle: '给小猫咪生成多种风格美图', badge: '✦', tone: 'ink' },
  { key: 'emoji', title: '表情动图', subtitle: '制作循环动图与聊天表情', badge: '☺', tone: 'cream' },
  { key: 'video-create', title: 'AI 喵影', subtitle: '照片一键生成 5 秒电影短片', badge: '▶', tone: 'rose' },
  { key: 'share', title: '分享此刻', subtitle: '让更多人看到它的可爱', badge: '↗', tone: 'sky' }
];

const CARE_TOOLBOX_ITEMS = [
  { key: 'vaccine', title: '疫苗接种', sub: '免疫护盾', glyph: '💉', tone: 'mint', icon: asset('care-tools-v2/vaccine.webp') },
  { key: 'cat-ledger', title: '开销记录', sub: '喵咪账本', glyph: '👛', tone: 'blue', icon: asset('care-tools-v2/expense.webp') },
  { key: 'weight', title: '体重记录', sub: '趋势曲线', glyph: '⚖️', tone: 'amber', icon: asset('care-tools-v2/weight.webp') },
  { key: 'medicine', title: '吃药记录', sub: '药盒打卡', glyph: '💊', tone: 'lilac', icon: asset('care-tools-v2/medicine.webp') },
  { key: 'deworm', title: '驱虫记录', sub: '防护周期', glyph: '🛡️', tone: 'coral', icon: asset('care-tools-v2/deworm.webp') },
  { key: 'groom', title: '洗护记录', sub: '香香SPA', glyph: '🫧', tone: 'sky', icon: asset('care-tools-v2/groom.webp') },
  { key: 'calendar', title: '日历视图', sub: '日程总览', glyph: '📅', tone: 'violet', icon: asset('care-tools-v2/calendar.webp') },
  { key: 'growth', title: '成长记录', sub: '拍立得墙', glyph: '📸', tone: 'rose', icon: asset('care-tools-v2/growth.webp') },
  { key: 'body', title: '体型记录', sub: 'BCS评估', glyph: '📏', tone: 'peach', icon: asset('care-tools-v2/body.webp') }
];

const TOOLBOX_ITEMS = [
  { key: 'camera', title: '喵喵相机', icon: asset('submodule-icons-v2/create-camera.webp') },
  { key: 'ai', title: 'AI 喵画', icon: asset('submodule-icons-v2/create-comic.webp') },
  { key: 'emoji', title: '表情动图', icon: asset('submodule-icons-v2/create-emoji.webp') },
  { key: 'video-create', title: 'AI 喵影', icon: asset('submodule-icons-v2/create-ai-video.webp') },
  { key: 'cat-directory', title: '喵星球', icon: asset('directory/meow-planet-blackcat.png') },
  { key: 'notices', title: '喵互助', icon: asset('submodule-icons-v2/play-shop.webp') },
  { key: 'bonds', title: '亲密关系', icon: asset('submodule-icons-v2/presence-chat.webp') },
  { key: 'cat-ledger', title: '喵记账', icon: asset('welfare/cat-coin.webp') },
  { key: 'cat-translator', title: '猫咪翻译', icon: asset('submodule-icons-v2/content-cat-translator.webp') },
  { key: 'trace-map', title: '偶遇喵星人', icon: asset('trace-snaps/encounter-meow-icon.png') },
  { key: 'fortune', title: '喵大仙', icon: asset('submodule-icons-v2/play-fortune.webp') },
  { key: 'cyber-blessing', title: '赛博祈福', icon: asset('design-webp/ui/cyber-blessing/wood-fish-generated.png') },
  { key: 'adoption', title: '爱心领养', icon: asset('design-webp/cat-home-cool-stand.webp') }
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
    unreadMsgCount: 0,
    upcomingBirthdays: [],
    birthdayBanner: null,
    showBirthdayModal: false,
    birthdayModalIndex: 0,
    showPlanetTip: false,
    showOnboarding: false,
    onboardStep: 0,
    onboardSteps: [],
    spotlightRect: null,
    tooltipPos: { top: 220, place: 'below', arrowLeft: 120 },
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
      ...(authed ? {} : { unreadMsgCount: 0, upcomingBirthdays: [], birthdayBanner: null, showBirthdayModal: false, showMoreMenu: false, showToolbox: false, showCareToolbox: false, showShareSheet: false })
    });
    if (!authed) {
      this.stopTimers();
      return;
    }
    const forceReplay = Boolean(adapter.storageGet(ONBOARD_REPLAY_KEY, false));
    if (forceReplay) {
      adapter.storageRemove(ONBOARD_REPLAY_KEY);
      clearTimeout(this._onboardTimer);
      this._onboardTimer = setTimeout(() => {
        if (!isLoggedIn()) return;
        const steps = buildOnboardSteps((this.data.cats || []).length > 0);
        this.setData({ onboardSteps: steps }, () => this.startSpotlightStep(0));
      }, 320);
    } else if (!adapter.storageGet(ONBOARD_KEY, false) && !this.data.showOnboarding) {
      this.checkAndStartOnboarding();
    }
    this._refreshedAvatarIds = new Set();
    this.syncHomeData();
    this.refreshUnreadMessages();
    this.refreshCatBirthdays();
    this.maybeShowPlanetTip();
    this.startBlinkLoop();
    api.syncCats().then(() => {
      this.syncHomeData();
    }).catch(() => {});
  },

  refreshCatBirthdays() {
    if (!isLoggedIn() || typeof api.getUpcomingCatBirthdays !== 'function') return;
    api.getUpcomingCatBirthdays().then((res) => {
      const items = Array.isArray(res?.items) ? res.items : [];
      const todayDate = String(res?.todayDate || '');
      const banner = items[0] || null;
      this.setData({
        upcomingBirthdays: items,
        birthdayBanner: banner
      });

      // 生日当天且尚未领取时，自动弹出法式特刊仪式（每只猫当天自动弹出 1 次，不与新手引导冲突）
      const todayUnclaimedIdx = items.findIndex((it) => it.status === 'today' && !it.claimed);
      if (todayUnclaimedIdx >= 0 && !this.data.showOnboarding && !this.data.showBirthdayModal) {
        const target = items[todayUnclaimedIdx];
        const seenKey = `ym_bday_popup_${target.catId}_${todayDate}`;
        if (!adapter.storageGet(seenKey, false)) {
          adapter.storageSet(seenKey, true);
          this.setData({
            birthdayModalIndex: todayUnclaimedIdx,
            showBirthdayModal: true
          });
        }
      }
    }).catch(() => {});
  },

  openBirthdayModal() {
    if (!this.data.upcomingBirthdays.length) return;
    this.setData({
      birthdayModalIndex: 0,
      showBirthdayModal: true
    });
  },

  closeBirthdayModal() {
    this.setData({ showBirthdayModal: false });
  },

  onBirthdayClaimed(event) {
    const { catId, rewardCoins } = event?.detail || {};
    const nextList = (this.data.upcomingBirthdays || []).map((item) => (
      item.catId === catId
        ? { ...item, claimed: true, canClaim: false, rewardCoins: rewardCoins ?? item.rewardCoins }
        : item
    ));
    this.setData({
      upcomingBirthdays: nextList,
      birthdayBanner: nextList[0] || null
    });
    this.refreshUnreadMessages();
  },

  async onBirthdayGoCreate(event) {
    const catId = event?.detail?.catId;
    if (catId && storage.setCurrentCatId) {
      storage.setCurrentCatId(catId);
    }
    const res = await adapter.showActionSheet([
      '🎨 生日大片（AI 生图 · 生日特刊模板）',
      '✨ 生日表情（贴纸 · 生日快乐模板）',
      '🎞️ 生日动图（GIF · 生日派对模板）',
      '🎬 生日短视频（AI 喵影 · 生日大片模板）'
    ]).catch(() => null);
    if (!res) return;

    this.setData({ showBirthdayModal: false });
    if (res.tapIndex === 0) {
      this.safeNavigate('/subpackages/creation/create/create?skillId=birthday-editorial');
    } else if (res.tapIndex === 1) {
      storage.setPendingSpecialTemplate({ type: 'emoji', videoMode: false, skillId: 'birthday-wish' });
      this.safeNavigate('/subpackages/creation/special-create/special-create?type=emoji');
    } else if (res.tapIndex === 2) {
      storage.setPendingSpecialTemplate({ type: 'gif', videoMode: false, skillId: 'birthday-party' });
      this.safeNavigate('/subpackages/creation/special-create/special-create?type=gif');
    } else if (res.tapIndex === 3) {
      storage.setPendingSpecialTemplate({ type: 'gif', videoMode: true, skillId: 'video-birthday-gala' });
      this.safeNavigate('/subpackages/creation/special-create/special-create?type=gif&video=1');
    }
  },

  refreshUnreadMessages() {
    if (!isLoggedIn() || typeof api.getUnreadNotificationCount !== 'function') return;
    api.getUnreadNotificationCount().then((res) => {
      const total = Number((res && res.unread && res.unread.total) || 0);
      this.setData({ unreadMsgCount: total });
    }).catch(() => {});
  },

  openMessages() {
    const url = '/subpackages/community/messages/messages';
    if (!requireLogin({ toastText: '请先登录后查看消息', redirectUrl: url })) return;
    router.push(url);
  },

  maybeShowPlanetTip() {
    const TIP_KEY = 'ym_planet_tip_seen_v1';
    try {
      if (adapter.getStorageSync(TIP_KEY)) return;
      adapter.setStorageSync(TIP_KEY, '1');
    } catch (e) {
      return;
    }
    this.setData({ showPlanetTip: true });
    clearTimeout(this.planetTipTimer);
    this.planetTipTimer = setTimeout(() => {
      this.setData({ showPlanetTip: false });
    }, 3200);
  },

  openMeowPlanet() {
    if (this.data.showPlanetTip) {
      clearTimeout(this.planetTipTimer);
      this.setData({ showPlanetTip: false });
    }
    router.push('/subpackages/community/cat-directory/cat-directory');
  },

  openEncounterMeow() {
    router.push('/subpackages/companion/trace-map/trace-map');
  },

  openFortune() {
    const url = '/subpackages/companion/fortune/fortune';
    if (!requireLogin({ toastText: '请先登录后找喵大仙', redirectUrl: url })) return;
    router.push(url);
  },

  openCatTranslator() {
    const url = '/subpackages/companion/cat-translator/cat-translator';
    if (!requireLogin({ toastText: '请先登录后使用猫咪翻译', redirectUrl: url })) return;
    router.push(url);
  },

  openLogin() {
    openLogin();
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
    clearTimeout(this.planetTipTimer);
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
    const map = storage.getUserState('home_likes', {});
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
    storage.saveUserState('home_likes', map);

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
    const id = this.data.currentCat?.id;
    const url = id ? `/subpackages/profile/cat-profile/cat-profile?id=${encodeURIComponent(id)}` : '/subpackages/profile/cat-edit/cat-edit';
    if (!requireLogin('请先授权登录后查看猫咪档案', { redirectUrl: url })) return;
    if (!id) return this.openAddCat();
    router.push(url);
  },

  onStatusBadgeTap() {
    const url = this.data.currentCat ? '/subpackages/companion/calendar/calendar' : '/subpackages/profile/cat-edit/cat-edit';
    if (!requireLogin('请先授权登录后记录日程', { redirectUrl: url })) return;
    if (!this.data.currentCat) {
      return this.openAddCat();
    }
    router.push('/subpackages/companion/calendar/calendar');
  },

  openAddCat() {
    const url = '/subpackages/profile/cat-edit/cat-edit';
    if (!requireLogin('请先授权登录后添加猫咪', { redirectUrl: url })) return;
    router.push(url);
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
    if (!url) return;
    if (!requireLogin('请先授权登录后使用', { redirectUrl: url })) return;
    return router.push(url, options);
  },

  onMoreMenuTap(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({ showMoreMenu: false });
    if (key === 'ai') return this.safeNavigate('/subpackages/creation/create/create');
    if (key === 'emoji') return this.safeNavigate('/subpackages/creation/special-create/special-create?type=gif');
    if (key === 'video-create') return this.safeNavigate('/subpackages/creation/special-create/special-create?type=gif&video=1');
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
    if (key === 'emoji') return this.safeNavigate('/subpackages/creation/special-create/special-create?type=gif');
    if (key === 'video-create') return this.safeNavigate('/subpackages/creation/special-create/special-create?type=gif&video=1');
    if (key === 'cat-directory') return this.safeNavigate('/subpackages/community/cat-directory/cat-directory');
    if (key === 'notices') return this.safeNavigate('/subpackages/community/notices/notices');
    if (key === 'bonds') return this.safeNavigate('/subpackages/community/bonds/bonds');
    if (key === 'cat-ledger') return this.safeNavigate('/subpackages/companion/cat-ledger/cat-ledger');
    if (key === 'cat-translator') return this.safeNavigate('/subpackages/companion/cat-translator/cat-translator');
    if (key === 'trace-map') return this.safeNavigate('/subpackages/companion/trace-map/trace-map');
    if (key === 'fortune') return this.safeNavigate('/subpackages/companion/fortune/fortune');
    if (key === 'cyber-blessing') return this.safeNavigate('/subpackages/companion/cyber-blessing/cyber-blessing');
    if (key === 'adoption') return this.safeNavigate('/subpackages/companion/adoption/adoption');
  },

  startSpotlightStep(stepIndex) {
    const steps = this.data.onboardSteps || [];
    const step = steps[stepIndex];
    if (!step) {
      this.finishOnboarding();
      return;
    }
    const sys = adapter.getSystemInfoSync ? adapter.getSystemInfoSync() : {};
    const winW = Number(sys.windowWidth) || 375;
    const winH = Number(sys.windowHeight) || 667;
    const targetComp = step.componentId ? this.selectComponent(step.componentId) : null;
    const query = targetComp ? adapter.createSelectorQuery().in(targetComp) : adapter.createSelectorQuery();
    query.select(step.selector).boundingClientRect((rect) => {
      if (!rect || !rect.width || !rect.height) {
        // 若当前节点未渲染（极少数情况），自动跳至下一步
        if (stepIndex + 1 < steps.length) {
          this.startSpotlightStep(stepIndex + 1);
        } else {
          this.finishOnboarding();
        }
        return;
      }
      const pad = Number(step.pad) || 6;
      const holeLeft = Math.max(4, Math.round(rect.left - pad));
      const holeTop = Math.max(4, Math.round(rect.top - pad));
      const holeW = Math.min(winW - holeLeft - 4, Math.round(rect.width + pad * 2));
      const holeH = Math.round(rect.height + pad * 2);
      const holeCenterX = holeLeft + holeW / 2;
      const holeCenterY = holeTop + holeH / 2;

      const cardMargin = 18;
      const cardW = winW - cardMargin * 2;
      const arrowLeft = Math.max(26, Math.min(cardW - 38, Math.round(holeCenterX - cardMargin - 8)));
      const place = holeCenterY < winH * 0.54 ? 'below' : 'above';
      const tooltipTop = place === 'below'
        ? Math.min(winH - 220, holeTop + holeH + 16)
        : Math.max(88, holeTop - 16);

      this.setData({
        showOnboarding: true,
        onboardStep: stepIndex,
        spotlightRect: {
          left: holeLeft,
          top: holeTop,
          width: holeW,
          height: holeH,
          radius: step.radius || 20
        },
        tooltipPos: {
          place,
          top: tooltipTop,
          bottom: place === 'above' ? Math.max(24, winH - holeTop + 16) : 0,
          arrowLeft
        }
      });
    }).exec();
  },

  async checkAndStartOnboarding() {
    if (this._checkingOnboarding) return;
    const cachedUser = storage.getUser ? storage.getUser() : null;
    this._checkingOnboarding = true;
    try {
      const me = api.getMe ? await api.getMe().catch(() => null) : null;
      const done = Boolean(me?.user?.onboardingCompleted);
      if (cachedUser && storage.saveUser && Boolean(cachedUser.onboardingCompleted) !== done) {
        storage.saveUser({ ...cachedUser, onboardingCompleted: done });
      }
      if (done) {
        adapter.storageSet(ONBOARD_KEY, true);
        return;
      }
      if (!isLoggedIn() || this.data.showOnboarding || adapter.storageGet(ONBOARD_KEY, false)) return;
      clearTimeout(this._onboardTimer);
      this._onboardTimer = setTimeout(() => {
        if (!isLoggedIn() || adapter.storageGet(ONBOARD_KEY, false)) return;
        const steps = buildOnboardSteps((this.data.cats || []).length > 0);
        this.setData({ onboardSteps: steps }, () => this.startSpotlightStep(0));
      }, 260);
    } finally {
      this._checkingOnboarding = false;
    }
  },

  persistOnboardingCompleted() {
    adapter.storageSet(ONBOARD_KEY, true);
    const cachedUser = storage.getUser ? storage.getUser() : null;
    if (cachedUser && !cachedUser.onboardingCompleted && storage.saveUser) {
      storage.saveUser({ ...cachedUser, onboardingCompleted: true });
    }
    if (!this._syncedOnboardToCloud && api.isLoggedIn && api.isLoggedIn() && api.updateMe) {
      this._syncedOnboardToCloud = true;
      api.updateMe({ onboardingCompleted: true }).catch(() => {
        this._syncedOnboardToCloud = false;
      });
    }
  },

  nextOnboardStep() {
    // 只要用户点击推进过引导，立即写入本地 + 云端永久标记，清缓存或换手机也不会再弹出
    this.persistOnboardingCompleted();
    const steps = this.data.onboardSteps || [];
    const next = this.data.onboardStep + 1;
    if (next < steps.length) {
      sound.soft();
      this.startSpotlightStep(next);
    } else {
      this.finishOnboarding();
    }
  },

  onOnboardStepAction() {
    const steps = this.data.onboardSteps || [];
    const cur = steps[this.data.onboardStep];
    if (!cur?.actionUrl) return;
    sound.tap();
    this.persistOnboardingCompleted();
    this.setData({ showOnboarding: false, spotlightRect: null });
    this.safeNavigate(cur.actionUrl);
  },

  skipOnboarding() {
    sound.soft();
    this.persistOnboardingCompleted();
    this.setData({ showOnboarding: false, spotlightRect: null });
  },

  finishOnboarding() {
    sound.pop();
    this.persistOnboardingCompleted();
    this.setData({ showOnboarding: false, spotlightRect: null });
  },

  openFullGuideFromOnboard() {
    sound.tap();
    this.persistOnboardingCompleted();
    this.setData({ showOnboarding: false, spotlightRect: null });
    this.safeNavigate('/subpackages/companion/guide/guide');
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
      return this.safeNavigate('/subpackages/profile/cat-edit/cat-edit');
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
    router.push(`/subpackages/companion/cat-card/cat-card?id=${encodeURIComponent(id)}`);
  },

  goNavHome() {
    this.setData({ showMoreMenu: false, showToolbox: false });
  },

  goNavCats() {
    router.push('/subpackages/profile/cats/cats');
  },

  goNavWorks() {
    router.switchPrimary('works');
  },

  goNavMine() {
    router.switchPrimary('mine');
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
