const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const sound = require('../../../utils/sound');
const { asset } = require('../../../utils/assets');

const DEFAULT_CHECK_IN_REWARD = 20;
const DEFAULT_REFERRAL_REWARD = 30;
const TASK_COLLAPSE_LIMIT = 4;

const CATEGORY_LABELS = {
  all: '全部',
  daily: '每日任务',
  activity: '限时活动',
  growth: '成长福利'
};

function getDateKey(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatTime(timestamp) {
  const date = new Date(timestamp || Date.now());
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function sortTasksForDisplay(list) {
  return [...list].sort((a, b) => {
    if (Boolean(a.claimed) !== Boolean(b.claimed)) {
      return a.claimed ? 1 : -1;
    }
    return 0;
  });
}

Page({
  data: {
    loggedIn: false,
    isRemote: false,
    loading: false,
    checkingIn: false,
    tasksLoaded: false,
    coins: 0,
    coinIcon: asset('welfare/cat-coin.webp'),
    totalEarned: 0,
    streak: 0,
    weekCheckedCount: 0,
    makeupRemaining: 2,
    streakProgress: 0,
    todayEarned: 0,
    checkedIn: false,
    checkInReward: DEFAULT_CHECK_IN_REWARD,
    referralReward: DEFAULT_REFERRAL_REWARD,
    shareCode: '',
    checkInDays: [],
    allTasks: [],
    featuredTasks: [],
    regularTasks: [],
    categories: [],
    activeCategory: 'all',
    filteredRegularTasks: [],
    visibleRegularTasks: [],
    hiddenTasksCount: 0,
    tasksExpanded: false,
    completedTasksCount: 0,
    totalTasksCount: 0,
    transactions: [],
    visibleTransactions: [],
    historyExpanded: false,
    showCoinPop: false,
    coinPopAmount: 0,
    makeupModal: null
  },

  onLoad(options) {
    this.referralCode = String(options.ref || '').trim();
    adapter.showShareMenu().catch(() => {});
    adapter.setNavigationBarColor({ frontColor: '#3A261B', backgroundColor: '#FFF2DF' }).catch(() => {});
    this.loadWelfare().then(() => {
      if (this.referralCode) {
        this.claimReferralReward(this.referralCode);
      }
    });
  },

  onShow() {
    this.loadWelfare();
  },

  onUnload() {
    if (this._coinPopTimer) {
      clearTimeout(this._coinPopTimer);
      this._coinPopTimer = null;
    }
  },

  triggerCoinPop(amount) {
    if (!amount) return;
    if (this._coinPopTimer) clearTimeout(this._coinPopTimer);
    this.setData({ showCoinPop: false }, () => {
      this.setData({ showCoinPop: true, coinPopAmount: amount });
      this._coinPopTimer = setTimeout(() => {
        this.setData({ showCoinPop: false });
        this._coinPopTimer = null;
      }, 1450);
    });
  },

  buildTaskViewData(rawTasks = [], activeCategory = this.data.activeCategory, tasksExpanded = this.data.tasksExpanded) {
    const tasks = Array.isArray(rawTasks) ? rawTasks : [];
    const featuredTasks = sortTasksForDisplay(tasks.filter(item => item.isFeatured));
    const regularTasks = sortTasksForDisplay(tasks.filter(item => !item.isFeatured));

    const categoryKeys = [];
    regularTasks.forEach((item) => {
      const cat = item.category || 'daily';
      if (!categoryKeys.includes(cat)) categoryKeys.push(cat);
    });
    const categories = categoryKeys.length > 1
      ? [
          { key: 'all', label: CATEGORY_LABELS.all },
          ...categoryKeys.map(key => ({ key, label: CATEGORY_LABELS[key] || key }))
        ]
      : [];

    const validCategory = categories.some(c => c.key === activeCategory) ? activeCategory : 'all';
    const filteredRegularTasks = validCategory === 'all'
      ? regularTasks
      : regularTasks.filter(item => (item.category || 'daily') === validCategory);

    const visibleRegularTasks = tasksExpanded
      ? filteredRegularTasks
      : filteredRegularTasks.slice(0, TASK_COLLAPSE_LIMIT);
    const hiddenTasksCount = Math.max(0, filteredRegularTasks.length - visibleRegularTasks.length);

    const completedTasksCount = tasks.filter(item => item.claimed).length;

    return {
      allTasks: tasks,
      featuredTasks,
      regularTasks,
      categories,
      activeCategory: validCategory,
      filteredRegularTasks,
      visibleRegularTasks,
      hiddenTasksCount,
      tasksExpanded,
      completedTasksCount,
      totalTasksCount: tasks.length
    };
  },

  applyWelfareState(state, { isRemote = false, loggedIn = false, tasksLoaded = false } = {}) {
    const today = getDateKey();
    const checkedIn = typeof state.checkedIn === 'boolean'
      ? state.checkedIn
      : state.lastCheckIn === today;
    const todayEarned = typeof state.todayEarned === 'number'
      ? state.todayEarned
      : (state.transactions || [])
          .filter(item => getDateKey(new Date(item.createdAt)) === today && (Number(item.amount) || 0) > 0)
          .reduce((total, item) => total + (Number(item.amount) || 0), 0);

    const streak = Number(state.streak) || 0;
    const checkInReward = Number(state.checkInReward) || DEFAULT_CHECK_IN_REWARD;
    const referralReward = Number(state.referralReward) || DEFAULT_REFERRAL_REWARD;
    const makeupRemaining = typeof state.makeupRemaining === 'number' ? state.makeupRemaining : 2;

    let checkInDays;
    let weekCheckedCount;
    if (Array.isArray(state.weekDays) && state.weekDays.length === 7) {
      checkInDays = state.weekDays.map((d) => ({
        ...d,
        statusText: d.active
          ? '已领'
          : (d.isNext ? '今天' : (d.isMissed ? '补签' : (d.isMilestone ? '满签' : '待签')))
      }));
      weekCheckedCount = typeof state.weekCheckedCount === 'number'
        ? state.weekCheckedCount
        : checkInDays.filter((d) => d.active).length;
    } else {
      const cappedStreak = Math.min(Math.max(streak, 0), 7);
      const nextIndex = checkedIn ? -1 : Math.min(cappedStreak, 6);
      const weekdayLabels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
      checkInDays = Array.from({ length: 7 }, (_, index) => ({
        dayNum: index + 1,
        shortLabel: `D${index + 1}`,
        weekdayLabel: weekdayLabels[index],
        date: '',
        reward: checkInReward,
        active: streak > index,
        current: checkedIn && streak === index + 1,
        isNext: !checkedIn && index === nextIndex,
        isMissed: false,
        canMakeup: false,
        isMilestone: index === 6,
        statusText: streak > index ? '已领' : ((!checkedIn && index === nextIndex) ? '今天' : (index === 6 ? '满签' : '待签'))
      }));
      weekCheckedCount = cappedStreak;
    }
    const streakProgress = Math.round((Math.min(weekCheckedCount, 7) / 7) * 100);

    const taskView = Array.isArray(state.tasks)
      ? this.buildTaskViewData(state.tasks)
      : {};

    const transactions = (state.transactions || []).slice(0, 12).map(item => ({
      ...item,
      timeText: formatTime(item.createdAt)
    }));
    const visibleTransactions = this.data.historyExpanded ? transactions : transactions.slice(0, 3);

    this.setData({
      loggedIn,
      isRemote,
      tasksLoaded: tasksLoaded || this.data.tasksLoaded,
      coins: Number(state.coins) || 0,
      totalEarned: Number(state.totalEarned) || 0,
      streak,
      weekCheckedCount,
      makeupRemaining,
      streakProgress,
      todayEarned,
      checkedIn,
      checkInReward,
      referralReward,
      shareCode: state.shareCode || this.data.shareCode || '',
      checkInDays,
      transactions,
      visibleTransactions,
      ...taskView
    });
  },

  async loadWelfare() {
    const loggedIn = Boolean(api.isLoggedIn && api.isLoggedIn());
    // 先渲染缓存余额与连签避免首屏闪烁（任务列表始终以服务端下发为准，避免展示已下架活动）
    this.applyWelfareState(storage.getWelfareState(), { isRemote: false, loggedIn, tasksLoaded: false });

    this.setData({ loading: true });
    try {
      if (loggedIn && api.getWelfare) {
        const remoteState = await api.getWelfare();
        this.applyWelfareState(remoteState, { isRemote: true, loggedIn: true, tasksLoaded: true });
      } else if (api.getWelfareTasks) {
        const publicConfig = await api.getWelfareTasks();
        const taskView = this.buildTaskViewData(publicConfig?.tasks || []);
        this.setData({
          tasksLoaded: true,
          checkInReward: Number(publicConfig?.checkInReward) || DEFAULT_CHECK_IN_REWARD,
          referralReward: Number(publicConfig?.referralReward) || DEFAULT_REFERRAL_REWARD,
          ...taskView
        });
      }
    } catch (error) {
      this.setData({ tasksLoaded: true });
    } finally {
      this.setData({ loading: false });
    }
  },

  selectCategory(event) {
    const key = event.currentTarget.dataset.key || 'all';
    if (key === this.data.activeCategory) return;
    const taskView = this.buildTaskViewData(this.data.allTasks, key, false);
    this.setData(taskView);
  },

  toggleTasksExpand() {
    const nextExpanded = !this.data.tasksExpanded;
    const taskView = this.buildTaskViewData(this.data.allTasks, this.data.activeCategory, nextExpanded);
    this.setData(taskView);
  },

  openLogin() {
    if (api.openLogin) {
      api.openLogin();
    } else {
      adapter.navigateTo('/pages/login/login').catch(() => {});
    }
  },

  toggleHistory() {
    const historyExpanded = !this.data.historyExpanded;
    const visibleTransactions = historyExpanded
      ? this.data.transactions
      : this.data.transactions.slice(0, 3);
    this.setData({ historyExpanded, visibleTransactions });
  },

  async claimReferralReward(referralCode) {
    if (!referralCode) return;
    const loggedIn = Boolean(api.isLoggedIn && api.isLoggedIn());
    if (!loggedIn || !api.claimWelfareReferral) return;
    try {
      const result = await api.claimWelfareReferral(referralCode);
      if (result?.state) {
        this.applyWelfareState(result.state, { isRemote: true, loggedIn: true, tasksLoaded: true });
      }
      if (result?.claimed) {
        this.triggerCoinPop(result.reward);
        adapter.showToast(`好友分享奖励 +${result.reward} 喵币`, 'success');
      }
    } catch (error) {
      adapter.showToast(error.message || '分享奖励领取失败，请稍后重试');
    }
  },

  onShareAppMessage() {
    let referralCode = this.data.shareCode || '';
    if (!referralCode) {
      try { referralCode = storage.getWelfareShareCode(); } catch (error) { /* 由微信继续使用默认分享卡片 */ }
    }
    return {
      title: `来言喵领 ${this.data.referralReward} 喵币`,
      path: `/subpackages/profile/welfare/welfare?ref=${encodeURIComponent(referralCode)}`,
      imageUrl: this.data.coinIcon
    };
  },

  onShareTimeline() {
    let referralCode = this.data.shareCode || '';
    if (!referralCode) {
      try { referralCode = storage.getWelfareShareCode(); } catch (error) { /* 使用无邀请参数的默认分享 */ }
    }
    return {
      title: `来言喵领 ${this.data.referralReward} 喵币`,
      query: `ref=${encodeURIComponent(referralCode)}`,
      imageUrl: this.data.coinIcon
    };
  },

  async claimCheckIn() {
    if (this.data.checkingIn) return;
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      adapter.showToast('请先登录同步云端喵币');
      this.openLogin();
      return;
    }
    if (this.data.checkedIn) {
      adapter.showToast('今天已经签到啦');
      return;
    }
    this.setData({ checkingIn: true });
    try {
      const result = await api.claimWelfareCheckIn();
      if (result?.state) {
        this.applyWelfareState(result.state, { isRemote: true, loggedIn: true, tasksLoaded: true });
      }
      if (!result?.claimed) {
        adapter.showToast('今天已经签到啦');
        return;
      }
      this.triggerCoinPop(result.reward);
      adapter.showToast(`签到成功 +${result.reward} 喵币`, 'success');
    } catch (error) {
      adapter.showToast(error.message || '签到失败，请稍后重试');
    } finally {
      this.setData({ checkingIn: false });
    }
  },

  async onTapCheckInDay(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const day = (this.data.checkInDays || [])[idx];
    if (!day) return;
    if (day.isNext && !this.data.checkedIn) {
      sound.pop();
      this.claimCheckIn();
      return;
    }
    if (day.isMissed && day.date) {
      if (!api.isLoggedIn || !api.isLoggedIn()) {
        adapter.showToast('请先登录同步云端喵币');
        this.openLogin();
        return;
      }
      if (this.data.makeupRemaining <= 0) {
        adapter.showToast('本周免费补签次数已用完（每周限 2 次）');
        return;
      }
      sound.tap();
      this.setData({
        makeupModal: {
          date: day.date,
          dateShort: day.date.slice(5),
          weekdayLabel: day.weekdayLabel || day.shortLabel || '',
          reward: Number(day.reward) || this.data.checkInReward
        }
      });
    }
  },

  closeMakeupModal() {
    if (this.data.checkingIn || !this.data.makeupModal) return;
    sound.soft();
    this.setData({ makeupModal: null });
  },

  async confirmMakeupModal() {
    const target = this.data.makeupModal;
    if (!target || this.data.checkingIn) return;
    sound.tap();
    const ok = await this.claimMakeupCheckIn(target.date);
    if (ok) {
      this.setData({ makeupModal: null });
    }
  },

  async claimMakeupCheckIn(date) {
    if (this.data.checkingIn || !date) return false;
    this.setData({ checkingIn: true });
    try {
      const result = await api.claimWelfareMakeup(date);
      if (result?.state) {
        this.applyWelfareState(result.state, { isRemote: true, loggedIn: true, tasksLoaded: true });
      }
      if (!result?.claimed) {
        adapter.showToast('这一天已经签过啦');
        return true;
      }
      sound.pop();
      this.triggerCoinPop(result.reward);
      adapter.showToast(`补签成功 +${result.reward} 喵币`, 'success');
      return true;
    } catch (error) {
      adapter.showToast(error.message || '补签失败，请稍后重试');
      return false;
    } finally {
      this.setData({ checkingIn: false });
    }
  },

  async startTask(event) {
    const taskId = event.currentTarget.dataset.task;
    const task = this.data.allTasks.find(item => item.id === taskId);
    if (!task) return;
    if (task.claimed) {
      adapter.showToast('已经完成啦');
      return;
    }

    if (task.actionType === 'claim') {
      if (!api.isLoggedIn || !api.isLoggedIn()) {
        adapter.showToast('请先登录领取奖励');
        this.openLogin();
        return;
      }
      try {
        const result = await api.claimWelfareTask(task.id);
        if (result?.state) {
          this.applyWelfareState(result.state, { isRemote: true, loggedIn: true, tasksLoaded: true });
        }
        if (result?.claimed) {
          this.triggerCoinPop(result.reward);
          adapter.showToast(`领取成功 +${result.reward} 喵币`, 'success');
        } else {
          adapter.showToast('已经领取过啦');
        }
      } catch (error) {
        adapter.showToast(error.message || '领取失败，请稍后重试');
        if (error?.code === 'TASK_UNAVAILABLE') {
          this.loadWelfare();
        }
      }
      return;
    }

    if (task.actionType === 'share') return;

    const url = task.targetUrl || '';
    if (!url) {
      adapter.showToast('活动入口暂未开放');
      return;
    }
    adapter.navigateTo(url).catch(() => adapter.showToast('入口暂时不可用，请稍后重试'));
  },

  noop() {},

  goBack() {
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/mine/mine'));
  }
});
