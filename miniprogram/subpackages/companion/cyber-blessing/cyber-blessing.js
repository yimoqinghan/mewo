const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

const INCENSE_COST = 5;
const KNOCK_INTERVAL = 1800;
const KNOCK_IMPACT_DELAY = 960;
const AUTO_BLESS_KEY = 'ym_cyber_auto_bless_enabled';
const EXTRA_MERIT_KEY = 'ym_cyber_total_merit';

let activeKnockPage = null;
let lastImpactAt = 0;

const MERIT_TEXTS = ['功德 +1', '好运 +1', '顺遂 +1', '平安 +1', '暴富 +1', '🐾 +1'];

const BLESSINGS = [
  { title: '今天有光', text: '已替你把心意放在香火旁，先把眼前的一件小事做好，日子会慢慢亮起来。', good: '整理桌面 · 回复消息', avoid: '把所有事一次做完' },
  { title: '慢慢来喵', text: '今天适合留一点空白。我已经替你敲着木鱼，你不用一直冲刺，休息也是在给好事腾位置。', good: '散步十分钟 · 多喝水', avoid: '因为着急否定自己' },
  { title: '好事靠近', text: '已把一份轻松送到你身边。有个小小的好消息正在路上，先做喜欢的事就好。', good: '记录灵感 · 拍张猫片', avoid: '反复刷新等结果' },
  { title: '稳稳接住', text: '今天的关键词是“稳”。我在这儿替你守一会儿，把步子放慢一点，你会更有把握。', good: '拆开任务 · 提前收尾', avoid: '同时开启太多计划' },
  { title: '平安顺遂', text: '你已经做得很好啦。敲响这一声木鱼，是提醒你给自己一个小奖励，再稳稳走下一步。', good: '完成小目标 · 早点睡', avoid: '拿自己和别人比较' }
];

const pageAssets = {
  cat: asset('design-webp/ui/cyber-blessing/cat-praying-generated.webp'),
  catLoop: asset('design-webp/ui/cyber-blessing/cat-praying-loop-v2.webp'),
  woodFishAudio: asset('design-webp/ui/cyber-blessing/wood-fish-hit-v2.wav'),
  temple: asset('design-webp/ui/cyber-blessing/temple-night-generated.png'),
  coin: asset('welfare/cat-coin.webp')
};

function getDateKey(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function makeTransaction(amount, label = '小喵每日主动上香祈福') {
  return {
    id: `coin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    source: 'cyber-blessing',
    amount,
    createdAt: Date.now()
  };
}

function pickBlessing(today, seedOffset = 0) {
  const seed = String(today).split('').reduce((sum, char) => sum + char.charCodeAt(0), seedOffset * 7);
  return BLESSINGS[seed % BLESSINGS.length];
}

Page({
  data: {
    assets: pageAssets,
    catName: '小喵',
    status: 'idle',
    autoBlessEnabled: true,
    autoTriggeredToday: false,
    coins: 0,
    woodFishCount: 0,
    totalMerit: 0,
    totalBlessings: 0,
    incenseCost: INCENSE_COST,
    incenseStep: 0,
    knockAnimationReady: false,
    tapPulse: false,
    floatingMerits: [],
    blessing: null
  },

  onLoad() {
    if (activeKnockPage && activeKnockPage !== this) activeKnockPage.stopAutoKnock();
    activeKnockPage = this;
    this._meritSeq = 0;
    this._lastManualTapAt = 0;
    adapter.setNavigationBarColor({ frontColor: '#FFF7E4', backgroundColor: '#1B254B' }).catch(() => {});
    this.prepareWoodFishAudio();
    this.loadState({ allowAutoBless: true });
  },

  onShow() {
    this.loadState({ allowAutoBless: false });
    if (this.pageReady) this.restartKnockClock();
  },

  onReady() {
    this.pageReady = true;
    this.restartKnockClock();
  },

  onHide() {
    this.knockClockVersion = Number(this.knockClockVersion || 0) + 1;
    this.stopAutoKnock();
    if (this.pageReady) this.setData({ knockAnimationReady: false });
  },

  loadState({ allowAutoBless = false } = {}) {
    const today = getDateKey();
    const saved = storage.getCyberBlessingState();
    const state = saved.date === today ? saved : { ...saved, date: today, woodFishCount: 0, blessing: null };
    const welfare = storage.getWelfareState();
    const currentCat = storage.getCurrentCat ? storage.getCurrentCat() : null;
    const catName = (currentCat && currentCat.name) ? currentCat.name : '小喵';
    const autoBlessEnabled = adapter.storageGet(AUTO_BLESS_KEY, true) !== false;
    const savedTotalMerit = Number(adapter.storageGet(EXTRA_MERIT_KEY, 0)) || 0;
    const totalMerit = Math.max(savedTotalMerit, Number(state.woodFishCount) || 0);

    this.today = today;
    this.cyberState = state;

    if (saved.date !== today) storage.saveCyberBlessingState(state);
    if (totalMerit !== savedTotalMerit) adapter.storageSet(EXTRA_MERIT_KEY, totalMerit);

    this.setData({
      catName,
      autoBlessEnabled,
      coins: welfare.coins,
      woodFishCount: state.woodFishCount || 0,
      totalMerit,
      totalBlessings: Number(state.totalBlessings) || (state.blessing ? 1 : 0),
      blessing: state.blessing,
      status: state.blessing ? 'result' : 'idle',
      incenseStep: state.blessing ? 3 : 0
    });

    if (api.isLoggedIn && api.isLoggedIn() && api.syncWelfare) {
      api.syncWelfare().then((remote) => {
        if (remote && typeof remote.coins === 'number') {
          this.setData({ coins: remote.coins });
        }
      }).catch(() => {});
    }

    // 本质体验：每日首次进入且开启自动祈福、喵币足够时，由小喵主动花喵币替你燃香积德
    if (allowAutoBless && autoBlessEnabled && !state.blessing && welfare.coins >= INCENSE_COST) {
      this._autoBlessTimer = setTimeout(() => {
        this.performIncense({ isAuto: true, isExtra: false });
      }, 450);
    }
  },

  toggleAutoBless() {
    const next = !this.data.autoBlessEnabled;
    adapter.storageSet(AUTO_BLESS_KEY, next);
    this.setData({ autoBlessEnabled: next });
    adapter.showToast(next ? `${this.data.catName}会每日自动替你上香` : '已改为手动上香祈福');
    if (next && !this.data.blessing && this.data.status === 'idle' && this.data.coins >= INCENSE_COST) {
      this.performIncense({ isAuto: true, isExtra: false });
    }
  },

  spawnFloatingMerit(text, isManual = false) {
    const id = ++this._meritSeq;
    const offsetX = isManual ? Math.floor(Math.random() * 140 - 70) : Math.floor(Math.random() * 80 - 40);
    const item = { id, text, offsetX, isManual };
    const next = [...this.data.floatingMerits.slice(-7), item];
    this.setData({ floatingMerits: next });
    setTimeout(() => {
      const current = (this.data.floatingMerits || []).filter(p => p.id !== id);
      this.setData({ floatingMerits: current });
    }, 950);
  },

  addMerit(delta = 1) {
    const nextTotal = (Number(this.data.totalMerit) || 0) + delta;
    adapter.storageSet(EXTRA_MERIT_KEY, nextTotal);
    return nextTotal;
  },

  // 轻点小喵/木鱼：陪小喵一起敲木鱼积德
  tapKnock() {
    const now = Date.now();
    if (now - this._lastManualTapAt < 220) return;
    this._lastManualTapAt = now;

    const today = this.today || getDateKey();
    const nextCount = (Number(this.data.woodFishCount) || 0) + 1;
    const nextTotalMerit = this.addMerit(1);
    const nextState = {
      ...(this.cyberState || storage.getCyberBlessingState()),
      date: today,
      woodFishCount: nextCount,
      lastKnockAt: now
    };
    this.cyberState = nextState;
    storage.saveCyberBlessingState(nextState);

    const text = MERIT_TEXTS[nextCount % MERIT_TEXTS.length];
    this.setData({
      woodFishCount: nextCount,
      totalMerit: nextTotalMerit,
      tapPulse: true
    });
    this.spawnFloatingMerit(text, true);
    this.playWoodFishSound();
    clearTimeout(this._tapPulseTimer);
    this._tapPulseTimer = setTimeout(() => this.setData({ tapPulse: false }), 220);
  },

  restartKnockClock() {
    const clockVersion = Number(this.knockClockVersion || 0) + 1;
    this.knockClockVersion = clockVersion;
    this.stopAutoKnock();
    activeKnockPage = this;
    this.setData({ knockAnimationReady: false }, () => {
      if (this.knockClockVersion !== clockVersion || !this.pageReady) return;
      this.setData({ knockAnimationReady: true }, () => {
        if (this.knockClockVersion === clockVersion) this.startAutoKnock(clockVersion);
      });
    });
  },

  startAutoKnock(clockVersion = this.knockClockVersion) {
    if (activeKnockPage !== this || this.knockRunning || !this.today || !this.cyberState || this.knockClockVersion !== clockVersion) return;
    this.knockRunning = true;
    this.autoKnock(clockVersion);
    this.knockTimer = setInterval(() => {
      if (this.knockClockVersion !== clockVersion) {
        this.stopAutoKnock();
        return;
      }
      this.autoKnock(clockVersion);
    }, KNOCK_INTERVAL);
  },

  stopAutoKnock() {
    clearInterval(this.knockTimer);
    this.knockTimer = null;
    clearTimeout(this.impactTimer);
    clearTimeout(this._autoBlessTimer);
    clearTimeout(this._tapPulseTimer);
    this.knockRunning = false;
    this.knockBusy = false;
    if (activeKnockPage === this) activeKnockPage = null;
  },

  autoKnock(clockVersion = this.knockClockVersion) {
    if (!this.today || !this.cyberState || this.knockBusy || this.knockClockVersion !== clockVersion) return;
    this.knockBusy = true;
    this.impactTimer = setTimeout(() => {
      this.impactTimer = null;
      if (this.knockClockVersion !== clockVersion) return;
      const impactAt = Date.now();
      if (impactAt - lastImpactAt < KNOCK_INTERVAL - 120) {
        this.knockBusy = false;
        return;
      }
      lastImpactAt = impactAt;
      const result = storage.claimCyberBlessingKnock(this.today, impactAt, KNOCK_INTERVAL - 120);
      if (!result.claimed) {
        this.knockBusy = false;
        return;
      }
      const nextState = result.state;
      const nextCount = nextState.woodFishCount;
      const nextTotalMerit = this.addMerit(1);
      this.cyberState = nextState;
      storage.saveCyberBlessingState(nextState);
      this.setData({ woodFishCount: nextCount, totalMerit: nextTotalMerit });
      this.spawnFloatingMerit('功德 +1', false);
      this.playWoodFishSound();
      this.knockBusy = false;
    }, KNOCK_IMPACT_DELAY);
  },

  prepareWoodFishAudio() {
    if (this.woodFishAudio) return this.woodFishAudio;
    this.woodFishAudio = adapter.createInnerAudioContext();
    if (!this.woodFishAudio) return null;
    this.woodFishAudio.volume = 0.52;
    this.woodFishAudio.obeyMuteSwitch = false;
    this.woodFishAudio.src = this.data.assets.woodFishAudio;
    this.woodFishAudio.onError?.(() => {});
    return this.woodFishAudio;
  },

  playWoodFishSound() {
    const audio = this.prepareWoodFishAudio();
    if (!audio) return;
    audio.stop?.();
    audio.seek?.(0);
    audio.play?.();
  },

  startIncense() {
    const isExtra = Boolean(this.data.blessing);
    this.performIncense({ isAuto: false, isExtra });
  },

  async performIncense({ isAuto = false, isExtra = false } = {}) {
    if (this.data.status === 'burning') return;
    const welfare = storage.getWelfareState();
    if (welfare.coins < INCENSE_COST) {
      if (isAuto) return;
      const modal = await adapter.showModal({
        title: '小喵钱包空空啦',
        content: `让${this.data.catName}替你燃香祈福需要 ${INCENSE_COST} 喵币，去每日福利免费领一点吧。`,
        confirmText: '去领喵币',
        cancelText: '先陪喵敲木鱼'
      }).catch(() => ({ confirm: false }));
      if (modal?.confirm) this.goWelfare();
      return;
    }

    const prevTotalBlessings = Number(this.cyberState?.totalBlessings || 0);
    const totalBlessings = isExtra ? Math.max(1, prevTotalBlessings) : prevTotalBlessings + 1;
    const spendLabel = isExtra ? `${this.data.catName}加添一炷香祈福` : `${this.data.catName}每日主动上香祈福`;

    let nextCoins = welfare.coins - INCENSE_COST;
    if (api.isLoggedIn && api.isLoggedIn() && api.spendWelfareCoins) {
      try {
        const res = await api.spendWelfareCoins({
          amount: INCENSE_COST,
          label: spendLabel,
          source: 'cyber-blessing'
        });
        if (res?.state && typeof res.state.coins === 'number') {
          nextCoins = res.state.coins;
        }
      } catch (error) {
        if (error?.code === 'INSUFFICIENT_COINS') {
          this.setData({ coins: 0 });
          if (!isAuto) adapter.showToast('喵币余额不足，去每日福利领一点吧');
          return;
        }
        if (!isAuto) adapter.showToast(error?.message || '扣除喵币失败，请稍后重试');
        return;
      }
    } else {
      const nextWelfare = {
        ...welfare,
        coins: nextCoins,
        transactions: [
          makeTransaction(-INCENSE_COST, spendLabel),
          ...welfare.transactions
        ].slice(0, 30)
      };
      storage.saveWelfareState(nextWelfare);
    }

    const blessing = pickBlessing(this.today || getDateKey(), totalBlessings + (isExtra ? Date.now() % 5 : 0));
    const nextTotalMerit = this.addMerit(10);
    const nextCyberState = {
      ...(this.cyberState || storage.getCyberBlessingState()),
      date: this.today || getDateKey(),
      blessing,
      totalBlessings
    };

    storage.saveCyberBlessingState(nextCyberState);
    this.cyberState = nextCyberState;
    this.clearIncenseTimers();

    if (isAuto) {
      adapter.showToast(`${this.data.catName}已花 ${INCENSE_COST} 喵币替你燃香`);
    }

    this.setData({
      status: 'burning',
      incenseStep: 0,
      autoTriggeredToday: isAuto || this.data.autoTriggeredToday,
      coins: nextCoins,
      totalBlessings,
      totalMerit: nextTotalMerit
    });

    this.incenseTimers = [
      setTimeout(() => this.setData({ incenseStep: 1 }), 550),
      setTimeout(() => this.setData({ incenseStep: 2 }), 1150),
      setTimeout(() => {
        this.setData({ incenseStep: 3, status: 'result', blessing });
        this.spawnFloatingMerit('香火功德 +10', true);
      }, 1950)
    ];
  },

  clearIncenseTimers() {
    (this.incenseTimers || []).forEach(timer => clearTimeout(timer));
    this.incenseTimers = [];
  },

  goWelfare() {
    adapter.navigateTo('/pages/welfare/welfare').catch(() => adapter.showToast('福利入口暂时不可用，请稍后重试'));
  },

  goBack() {
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
  },

  onShareAppMessage() {
    return {
      title: `${this.data.catName}今天已经替我敲了 ${this.data.woodFishCount} 下木鱼积德，你也来看看！`,
      path: '/subpackages/companion/cyber-blessing/cyber-blessing'
    };
  },

  onUnload() {
    this.stopAutoKnock();
    this.clearIncenseTimers();
    this.woodFishAudio?.destroy?.();
    this.woodFishAudio = null;
  }
});
