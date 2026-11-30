const adapter = require('./adapter');
let photoDraft = '';
const currentUser = () => adapter.storageGet('ym_user', null);
const key = (name) => `ym_${currentUser() ? currentUser().id : 'guest'}_${name}`;
const getDateKey = (date = new Date()) => {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const normalizeWelfareState = (value) => ({
  coins: Math.max(0, Number(value?.coins) || 0),
  totalEarned: Math.max(0, Number(value?.totalEarned) || 0),
  streak: Math.max(0, Number(value?.streak) || 0),
  lastCheckIn: value?.lastCheckIn || '',
  lastCheckInReward: Math.max(0, Number(value?.lastCheckInReward) || 0),
  claimedTasks: value?.claimedTasks && typeof value.claimedTasks === 'object' ? value.claimedTasks : {},
  claimedReferrals: Array.isArray(value?.claimedReferrals) ? value.claimedReferrals.filter(Boolean).slice(0, 50) : [],
  transactions: Array.isArray(value?.transactions) ? value.transactions.slice(0, 30) : []
});

const normalizeCyberBlessingState = (value) => ({
  date: value?.date || '',
  woodFishCount: Math.max(0, Number(value?.woodFishCount) || 0),
  lastKnockAt: Math.max(0, Number(value?.lastKnockAt) || 0),
  blessing: value?.blessing && typeof value.blessing === 'object' ? value.blessing : null,
  totalBlessings: Math.max(0, Number(value?.totalBlessings) || 0)
});

function addWelfareReward(state, amount, label, source) {
  const reward = Math.max(0, Number(amount) || 0);
  return {
    ...state,
    coins: state.coins + reward,
    totalEarned: state.totalEarned + reward,
    transactions: [{ id: `coin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, label, source, amount: reward, createdAt: Date.now() }, ...state.transactions].slice(0, 30)
  };
}

const RANDOM_NICKNAME_PREFIXES = [
  '奶盖铲屎官',
  '肉垫收藏家',
  '橘座小跟班',
  '踩奶观察员',
  '罐头调度师',
  '呼噜记录员',
  '喵星信号员',
  '软垫投喂官',
  '小鱼干大王',
  '午睡陪护员'
];

function generateRandomNickname() {
  const prefix = RANDOM_NICKNAME_PREFIXES[Math.floor(Math.random() * RANDOM_NICKNAME_PREFIXES.length)];
  const code = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}·${code}`;
}

function write(name, value) {
  if (!adapter.storageSet(key(name), value)) throw new Error('设备存储空间不足，请清理后重试');
}
module.exports = {
  getUser: currentUser,
  setUser(user) { if (!adapter.storageSet('ym_user', user)) throw new Error('登录信息保存失败'); },
  clearUser() { adapter.storageRemove('ym_user'); photoDraft = ''; },
  generateRandomNickname,
  getUserProfile() {
    const saved = adapter.storageGet(key('user_profile'), null);
    if (saved && typeof saved === 'object' && saved.nickname) {
      return {
        nickname: String(saved.nickname || '').trim(),
        avatar: String(saved.avatar || '').trim(),
        signature: String(saved.signature || '').trim()
      };
    }
    const user = currentUser();
    const rawName = String(user?.displayName || '').trim();
    const isGeneric = !rawName || rawName === '言喵用户' || rawName === '微信用户';
    const initial = {
      nickname: isGeneric ? generateRandomNickname() : rawName,
      avatar: String(user?.avatarUrl || saved?.avatar || '').trim(),
      signature: String(saved?.signature || '').trim()
    };
    try { write('user_profile', initial); } catch (error) { /* 忽略存储异常 */ }
    return initial;
  },
  saveUserProfile(patch = {}) {
    const prev = module.exports.getUserProfile();
    const next = {
      nickname: String(patch.nickname !== undefined ? patch.nickname : prev.nickname).trim() || generateRandomNickname(),
      avatar: String(patch.avatar !== undefined ? patch.avatar : prev.avatar).trim(),
      signature: String(patch.signature !== undefined ? patch.signature : prev.signature).trim().slice(0, 40)
    };
    write('user_profile', next);
    const user = currentUser();
    if (user && typeof user === 'object') {
      adapter.storageSet('ym_user', { ...user, displayName: next.nickname, avatarUrl: next.avatar || user.avatarUrl || '' });
    }
    return next;
  },
  getCats: () => adapter.storageGet(key('cats'), []),
  saveCats: cats => write('cats', cats),
  mergeCatLocal(catId, patch) {
    const cats = module.exports.getCats();
    const index = cats.findIndex((cat) => cat.id === catId);
    if (index < 0) cats.push({ id: catId, ...patch });
    else cats[index] = { ...cats[index], ...patch };
    write('cats', cats);
    return cats;
  },
  getCurrentCatId: () => adapter.storageGet(key('current_cat'), ''),
  setCurrentCatId: id => write('current_cat', id),
  getWorks: () => adapter.storageGet(key('works'), []),
  saveWorks: works => write('works', works),
  getPendingGeneration: () => adapter.storageGet(key('pending_sticker'), null),
  setPendingGeneration: job => write('pending_sticker', job),
  clearPendingGeneration: () => adapter.storageRemove(key('pending_sticker')),
  getPendingSpecialTemplate: () => adapter.storageGet(key('pending_special_template'), null),
  setPendingSpecialTemplate: selection => write('pending_special_template', selection),
  clearPendingSpecialTemplate: () => adapter.storageRemove(key('pending_special_template')),
  getCreatorSkillIds: () => adapter.storageGet(key('creator_skill_ids'), []),
  saveCreatorSkillIds: ids => write('creator_skill_ids', ids),
  getCameraTemplates: () => adapter.storageGet(key('camera_templates'), {}),
  saveCameraTemplates: templates => write('camera_templates', templates),
  getFeedbackRecords: () => adapter.storageGet(key('feedback_records'), []),
  saveFeedbackRecords: records => write('feedback_records', records),
  getCalendarEvents: () => adapter.storageGet(key('calendar_events'), []),
  saveCalendarEvents: events => write('calendar_events', Array.isArray(events) ? events : []),
  getLedgerEntries: () => adapter.storageGet(key('cat_ledger_entries'), []),
  saveLedgerEntries: entries => write('cat_ledger_entries', Array.isArray(entries) ? entries : []),
  getCareRecords(catId, tool) {
    const all = adapter.storageGet(key('cat_care_records'), {});
    const bucket = all && typeof all === 'object' ? all[`${catId || 'default'}_${tool || 'vaccine'}`] : [];
    return Array.isArray(bucket) ? bucket : [];
  },
  addCareRecord(catId, tool, record) {
    const all = adapter.storageGet(key('cat_care_records'), {});
    const safeAll = all && typeof all === 'object' ? { ...all } : {};
    const bucketKey = `${catId || 'default'}_${tool || 'vaccine'}`;
    const prev = Array.isArray(safeAll[bucketKey]) ? safeAll[bucketKey] : [];
    const entry = {
      id: `care-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      ...record
    };
    const next = [entry, ...prev].slice(0, 60);
    safeAll[bucketKey] = next;
    write('cat_care_records', safeAll);
    return next;
  },
  deleteCareRecord(catId, tool, recordId) {
    const all = adapter.storageGet(key('cat_care_records'), {});
    const safeAll = all && typeof all === 'object' ? { ...all } : {};
    const bucketKey = `${catId || 'default'}_${tool || 'vaccine'}`;
    const prev = Array.isArray(safeAll[bucketKey]) ? safeAll[bucketKey] : [];
    const next = prev.filter((item) => item.id !== recordId);
    safeAll[bucketKey] = next;
    write('cat_care_records', safeAll);
    return next;
  },
  getAdoptionPosts() {
    const list = adapter.storageGet('ym_community_adoption_posts', []);
    return Array.isArray(list) ? list : [];
  },
  saveAdoptionPosts(posts) {
    if (!adapter.storageSet('ym_community_adoption_posts', Array.isArray(posts) ? posts : [])) {
      throw new Error('保存领养信息失败');
    }
  },
  addAdoptionPost(post) {
    const list = module.exports.getAdoptionPosts();
    const entry = {
      id: `adopt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: 'open',
      comments: [],
      createdAt: Date.now(),
      ...post
    };
    const next = [entry, ...list].slice(0, 60);
    module.exports.saveAdoptionPosts(next);
    return next;
  },
  addAdoptionComment(postId, comment) {
    const list = module.exports.getAdoptionPosts();
    const next = list.map((item) => {
      if (item.id !== postId) return item;
      const comments = Array.isArray(item.comments) ? item.comments : [];
      return {
        ...item,
        comments: [
          {
            id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            createdAt: Date.now(),
            ...comment
          },
          ...comments
        ].slice(0, 50)
      };
    });
    module.exports.saveAdoptionPosts(next);
    return next;
  },
  updateAdoptionPostStatus(postId, status) {
    const list = module.exports.getAdoptionPosts();
    const next = list.map((item) => (item.id === postId ? { ...item, status } : item));
    module.exports.saveAdoptionPosts(next);
    return next;
  },
  getTraceRecords: () => adapter.storageGet(key('trace_records'), []),
  saveTraceRecords: records => write('trace_records', Array.isArray(records) ? records : []),
  getWelfareState: () => normalizeWelfareState(adapter.storageGet(key('welfare_state'), null)),
  saveWelfareState: state => write('welfare_state', normalizeWelfareState(state)),
  getCyberBlessingState: () => normalizeCyberBlessingState(adapter.storageGet(key('cyber_blessing_state'), null)),
  saveCyberBlessingState: state => write('cyber_blessing_state', normalizeCyberBlessingState(state)),
  claimCyberBlessingKnock(date, impactAt, interval = 1800) {
    const now = Number(impactAt) || Date.now();
    const current = module.exports.getCyberBlessingState();
    const lockKey = key('cyber_blessing_knock_lock');
    const lock = adapter.storageGet(lockKey, null);
    const lastAt = Math.max(Number(current.date === date ? current.lastKnockAt : 0) || 0, Number(lock?.date === date ? lock.at : 0) || 0);
    if (now - lastAt < Math.max(0, Number(interval) || 0)) return { claimed: false, state: current };
    const nextState = { ...current, date, woodFishCount: current.date === date ? current.woodFishCount + 1 : 1, lastKnockAt: now };
    if (!adapter.storageSet(lockKey, { date, at: now })) return { claimed: false, state: current };
    module.exports.saveCyberBlessingState(nextState);
    return { claimed: true, state: nextState };
  },
  getWelfareShareCode() {
    const storageKey = key('welfare_share_code');
    const existing = adapter.storageGet(storageKey, '');
    if (existing) return existing;
    const code = `ym-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    if (!adapter.storageSet(storageKey, code)) throw new Error('分享码保存失败，请稍后重试');
    return code;
  },
  claimWelfareReferral(referralCode, amount = 30) {
    const state = module.exports.getWelfareState();
    const code = String(referralCode || '').trim();
    if (!code) return { state, claimed: false, reward: 0, reason: 'missing' };
    if (code === module.exports.getWelfareShareCode()) return { state, claimed: false, reward: 0, reason: 'self' };
    if (state.claimedReferrals.includes(code)) return { state, claimed: false, reward: 0, reason: 'duplicate' };
    const reward = Math.max(0, Number(amount) || 0);
    const nextState = addWelfareReward(state, reward, '好友打开分享', 'referral');
    nextState.claimedReferrals = [code, ...state.claimedReferrals].slice(0, 50);
    module.exports.saveWelfareState(nextState);
    return { state: nextState, claimed: true, reward };
  },
  claimWelfareCheckIn() {
    const state = module.exports.getWelfareState();
    const today = getDateKey();
    if (state.lastCheckIn === today) return { state, claimed: false, reward: 0 };
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const nextState = addWelfareReward(state, 20, '每日签到', 'check-in');
    nextState.lastCheckIn = today;
    nextState.lastCheckInReward = 20;
    nextState.streak = state.lastCheckIn === getDateKey(yesterday) ? state.streak + 1 : 1;
    module.exports.saveWelfareState(nextState);
    return { state: nextState, claimed: true, reward: 20 };
  },
  claimWelfareTask(taskId, label, amount) {
    const state = module.exports.getWelfareState();
    const today = getDateKey();
    const claimedToday = Array.isArray(state.claimedTasks[today]) ? state.claimedTasks[today] : [];
    if (claimedToday.includes(taskId)) return { state, claimed: false, reward: 0 };
    const nextState = addWelfareReward(state, amount, label, taskId);
    nextState.claimedTasks = { ...state.claimedTasks, [today]: [...claimedToday, taskId] };
    const taskDates = Object.keys(nextState.claimedTasks).sort().slice(-14);
    nextState.claimedTasks = taskDates.reduce((result, date) => ({ ...result, [date]: nextState.claimedTasks[date] }), {});
    module.exports.saveWelfareState(nextState);
    return { state: nextState, claimed: true, reward: Math.max(0, Number(amount) || 0) };
  },
  getChatMessages: catId => adapter.storageGet(key(`chat_messages_${catId}`), []),
  saveChatMessages: (catId, messages) => write(`chat_messages_${catId}`, messages),
  getChatModel: () => adapter.storageGet(key('chat_model'), ''),
  setChatModel: modelId => write('chat_model', modelId),
  getCustomBreeds: () => {
    const list = adapter.storageGet(key('custom_breeds'), []);
    return Array.isArray(list) ? list.filter((item) => item && item.name) : [];
  },
  addCustomBreed(name, icon = '') {
    const cleanName = String(name || '').trim().slice(0, 20);
    if (!cleanName) return module.exports.getCustomBreeds();
    const existing = module.exports.getCustomBreeds().filter((item) => item.name !== cleanName);
    const next = [{ name: cleanName, icon: icon || '', custom: true, createdAt: Date.now() }, ...existing].slice(0, 30);
    write('custom_breeds', next);
    return next;
  },
  getCustomTags: () => {
    const list = adapter.storageGet(key('custom_personality_tags'), []);
    return Array.isArray(list) ? list.filter((item) => typeof item === 'string' && item.trim()) : [];
  },
  addCustomTag(tag) {
    const clean = String(tag || '').trim().slice(0, 8);
    if (!clean) return module.exports.getCustomTags();
    const existing = module.exports.getCustomTags().filter((item) => item !== clean);
    const next = [clean, ...existing].slice(0, 20);
    write('custom_personality_tags', next);
    return next;
  },
  setPhotoDraft(path) { photoDraft = path || ''; },
  takePhotoDraft() { const path = photoDraft; photoDraft = ''; return path; },
  getLastLoginAccount() {
    const raw = adapter.storageGet('ym_last_login_account', null);
    if (!raw || typeof raw !== 'object' || !raw.nickname) return null;
    return {
      id: raw.id || '',
      nickname: String(raw.nickname || '').trim(),
      avatarUrl: String(raw.avatarUrl || '').trim()
    };
  },
  saveLastLoginAccount(account) {
    if (!account || !account.nickname) return null;
    const val = {
      id: account.id || '',
      nickname: String(account.nickname || '').trim(),
      avatarUrl: String(account.avatarUrl || '').trim()
    };
    adapter.storageSet('ym_last_login_account', val);
    return val;
  }
};
