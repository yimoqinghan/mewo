const adapter = require('../utils/adapter');
const http = require('../utils/request');
const env = require('../config/env');
const storage = require('../utils/storage');
const { asset } = require('../utils/assets');

/**
 * 服务端 API 封装。微信与抖音小程序共用这一份，
 * 差异只体现在 adapter 里。
 *
 * 约定：所有方法返回 Promise，失败时抛出的 Error 带 code 字段，
 * 页面根据 code 决定是提示、重试还是引导登录。
 */

// ---------------- 登录 ----------------

/** 小程序登录：自动适配微信 / 抖音 */
async function login(options = {}) {
  const code = await adapter.login();
  const path = adapter.isDouyin
    ? '/v1/auth/douyin/miniprogram'
    : '/v1/auth/wechat/miniprogram';

  const data = await http.request({ path, method: 'POST', data: { code, ...options }, needAuth: false });
  http.setTokens(data);
  storage.setUser(data.user);
  syncLocalProfile(data.user);
  if (storage.hydrateRemoteState) await storage.hydrateRemoteState().catch(() => {});
  return data;
}

function syncLocalProfile(user) {
  if (!user || !storage.saveUserProfile) return;
  const previous = storage.getUserProfile ? storage.getUserProfile() : {};
  storage.saveUserProfile({
    ...previous,
    nickname: user.displayName ?? previous.nickname ?? '',
    avatar: user.avatarUrl ?? previous.avatar ?? '',
    signature: user.signature ?? previous.signature ?? '',
    city: user.city ?? previous.city ?? ''
  });
}

/** 登录态失效时重新走一次小程序登录 */
async function ensureLogin() {
  if (!http.hasSession()) throw Object.assign(new Error('请先登录'), {code:'LOGIN_REQUIRED'});
  const data=await getMe();
  storage.setUser(data.user);
  syncLocalProfile(data.user);
  if (storage.hydrateRemoteState) await storage.hydrateRemoteState().catch(() => {});
  return data;
}
async function logout() {
  const curUser = storage.getUser ? storage.getUser() : null;
  const curProfile = adapter.storageGet('ym_user_profile', null);
  const realNickname = String(curUser?.displayName || curProfile?.nickname || '').trim();
  const realAvatar = String(curUser?.avatarUrl || curProfile?.avatar || '').trim();
  if (realNickname && storage.saveLastLoginAccount) {
    storage.saveLastLoginAccount({
      id: curUser?.id || '',
      nickname: realNickname,
      avatarUrl: /^(https?:\/\/tmp\/|wxfile:\/\/|ttfile:\/\/|file:\/\/)/i.test(realAvatar) ? '' : realAvatar
    });
  }
  try { await http.request({path:'/v1/auth/logout',method:'POST',data:{refreshToken:http.getRefreshToken()},needAuth:false}); }
  finally { http.clearTokens();storage.clearUser(); }
}

// ---------------- 元信息 ----------------

const getTemplates = () => http.request({ path: '/v1/meta/templates' });
const getConfig = () => http.request({ path: '/v1/meta/config', needAuth: false });
const getQuota = () => http.request({ path: '/v1/meta/quota' });
const getMe = () => http.request({ path: '/v1/auth/me' });
const updateMe = (payload) => http.request({ path: '/v1/auth/me', method: 'PATCH', data: payload });
const getUserState = () => http.request({ path: '/v1/user-state' });
const putUserState = (stateKey, value) => http.request({
  path: `/v1/user-state/${encodeURIComponent(stateKey)}`,
  method: 'PUT',
  data: { value }
});
const deleteUserState = (stateKey) => http.request({
  path: `/v1/user-state/${encodeURIComponent(stateKey)}`,
  method: 'DELETE'
});

// ---------------- 收货地址 ----------------

const listAddresses = () => http.request({ path: '/v1/addresses' });
const createAddress = (payload) => http.request({ path: '/v1/addresses', method: 'POST', data: payload });
const updateAddress = (id, payload) =>
  http.request({ path: `/v1/addresses/${encodeURIComponent(id)}`, method: 'PATCH', data: payload });
const setDefaultAddress = (id) =>
  http.request({ path: `/v1/addresses/${encodeURIComponent(id)}/default`, method: 'POST', data: {} });
const deleteAddress = (id) =>
  http.request({ path: `/v1/addresses/${encodeURIComponent(id)}`, method: 'DELETE' });

// ---------------- 每日福利 ----------------

function getLocalDateKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function cacheWelfareState(remoteState) {
  if (!remoteState || typeof remoteState !== 'object') return null;
  const today = getLocalDateKey();
  const prev = storage.getWelfareState();
  const nextClaimedTasks = { ...(prev.claimedTasks || {}) };
  if (Array.isArray(remoteState.claimedTasks)) {
    nextClaimedTasks[today] = remoteState.claimedTasks;
  }
  return storage.saveWelfareState({
    coins: Number(remoteState.coins) || 0,
    totalEarned: Number(remoteState.totalEarned) || 0,
    streak: Number(remoteState.streak) || 0,
    lastCheckIn: remoteState.lastCheckIn || '',
    claimedTasks: nextClaimedTasks,
    claimedReferrals: prev.claimedReferrals || [],
    transactions: Array.isArray(remoteState.transactions) ? remoteState.transactions : []
  });
}

const getWelfareTasks = () => http.request({ path: '/v1/welfare/tasks', needAuth: false });

const getWelfare = async () => {
  const data = await http.request({ path: '/v1/welfare' });
  cacheWelfareState(data);
  return data;
};

const claimWelfareCheckIn = async () => {
  const data = await http.request({ path: '/v1/welfare/check-in', method: 'POST', data: {} });
  if (data?.state) cacheWelfareState(data.state);
  return data;
};

const claimWelfareMakeup = async (date) => {
  const data = await http.request({
    path: '/v1/welfare/makeup-check-in',
    method: 'POST',
    data: { date }
  });
  if (data?.state) cacheWelfareState(data.state);
  return data;
};

const claimWelfareTask = async (taskId) => {
  const data = await http.request({
    path: '/v1/welfare/tasks/claim',
    method: 'POST',
    data: { taskId }
  });
  if (data?.state) cacheWelfareState(data.state);
  return data;
};

const claimWelfareReferral = async (referralCode) => {
  const data = await http.request({
    path: '/v1/welfare/referral/claim',
    method: 'POST',
    data: { referralCode }
  });
  if (data?.state) cacheWelfareState(data.state);
  return data;
};

const spendWelfareCoins = async (payload) => {
  const data = await http.request({
    path: '/v1/welfare/spend',
    method: 'POST',
    data: payload
  });
  if (data?.state) cacheWelfareState(data.state);
  return data;
};

const syncWelfare = async () => {
  if (!http.hasSession()) return null;
  return getWelfare();
};

// ---------------- 喵广场社区 ----------------

const listCommunityPosts = (params = {}) => {
  const qs = [];
  if (params.tab) qs.push(`tab=${encodeURIComponent(params.tab)}`);
  if (params.q) qs.push(`q=${encodeURIComponent(params.q)}`);
  if (params.catId) qs.push(`catId=${encodeURIComponent(params.catId)}`);
  if (params.postType) qs.push(`postType=${encodeURIComponent(params.postType)}`);
  if (params.goodieCategory) qs.push(`goodieCategory=${encodeURIComponent(params.goodieCategory)}`);
  if (params.seed) qs.push(`seed=${encodeURIComponent(params.seed)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  if (params.offset) qs.push(`offset=${encodeURIComponent(params.offset)}`);
  return http.request({
    path: `/v1/community/posts${qs.length ? `?${qs.join('&')}` : ''}`,
    needAuth: http.hasSession()
  });
};

const getCommunityPost = (postId) =>
  http.request({
    path: `/v1/community/posts/${encodeURIComponent(postId)}`,
    needAuth: http.hasSession()
  });

const createCommunityPost = (payload) =>
  http.request({ path: '/v1/community/posts', method: 'POST', data: payload });

const deleteCommunityPost = (postId) =>
  http.request({ path: `/v1/community/posts/${encodeURIComponent(postId)}`, method: 'DELETE' });

const toggleCommunityLike = (postId) =>
  http.request({ path: `/v1/community/posts/${encodeURIComponent(postId)}/like`, method: 'POST', data: {} });

const toggleCommunityFavorite = (postId) =>
  http.request({ path: `/v1/community/posts/${encodeURIComponent(postId)}/favorite`, method: 'POST', data: {} });

const createCommunityComment = (postId, content) =>
  http.request({
    path: `/v1/community/posts/${encodeURIComponent(postId)}/comments`,
    method: 'POST',
    data: { content }
  });

const deleteCommunityComment = (postId, commentId) =>
  http.request({
    path: `/v1/community/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
    method: 'DELETE'
  });

const toggleCommunityFollow = (userId) =>
  http.request({ path: `/v1/community/users/${encodeURIComponent(userId)}/follow`, method: 'POST', data: {} });

// ---------------- 猫咪亲密关系（喵缘羁绊） ----------------

const listCatBonds = () => http.request({ path: '/v1/bonds' });

const requestCatBond = (payload) =>
  http.request({ path: '/v1/bonds/request', method: 'POST', data: payload });

const respondCatBond = (bondId, action) =>
  http.request({
    path: `/v1/bonds/${encodeURIComponent(bondId)}/respond`,
    method: 'POST',
    data: { action }
  });

const interactCatBond = (bondId) =>
  http.request({
    path: `/v1/bonds/${encodeURIComponent(bondId)}/interact`,
    method: 'POST',
    data: {}
  });

const dissolveCatBond = (bondId) =>
  http.request({ path: `/v1/bonds/${encodeURIComponent(bondId)}`, method: 'DELETE' });

// ---------------- 喵互助公告（寄养/一起玩/求助 + 喵币托管） ----------------

const listNotices = (params = {}) => {
  const qs = [];
  if (params.type) qs.push(`type=${encodeURIComponent(params.type)}`);
  if (params.onlyReward) qs.push('onlyReward=true');
  if (params.mine) qs.push('mine=true');
  if (params.status) qs.push(`status=${encodeURIComponent(params.status)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  if (params.offset) qs.push(`offset=${encodeURIComponent(params.offset)}`);
  return http.request({
    path: `/v1/notices${qs.length ? `?${qs.join('&')}` : ''}`,
    needAuth: http.hasSession()
  });
};

const getNotice = (noticeId) =>
  http.request({
    path: `/v1/notices/${encodeURIComponent(noticeId)}`,
    needAuth: http.hasSession()
  });

const createNotice = (payload) =>
  http.request({ path: '/v1/notices', method: 'POST', data: payload });

const createNoticeComment = (noticeId, content) =>
  http.request({
    path: `/v1/notices/${encodeURIComponent(noticeId)}/comments`,
    method: 'POST',
    data: { content }
  });

const deleteNoticeComment = (noticeId, commentId) =>
  http.request({
    path: `/v1/notices/${encodeURIComponent(noticeId)}/comments/${encodeURIComponent(commentId)}`,
    method: 'DELETE'
  });

const completeNotice = (noticeId, winnerUserId) =>
  http.request({
    path: `/v1/notices/${encodeURIComponent(noticeId)}/complete`,
    method: 'POST',
    data: { winnerUserId: winnerUserId || null }
  });

const closeNotice = (noticeId) =>
  http.request({
    path: `/v1/notices/${encodeURIComponent(noticeId)}/close`,
    method: 'POST',
    data: {}
  });

// ---------------- 全平台社媒分发 ----------------

const prepareSocialShare = (payload) =>
  http.request({
    path: '/v1/shares/prepare',
    method: 'POST',
    data: payload,
    needAuth: http.hasSession()
  });

const getShareStats = () => http.request({ path: '/v1/shares/stats' });

// ---------------- 猫咪档案 ----------------

const listCats = (includeArchived) =>
  http.request({ path: `/v1/cats${includeArchived ? '?includeArchived=true' : ''}` });

const getCat = (catId) => http.request({ path: `/v1/cats/${catId}` });

const createCat = (payload) => http.request({ path: '/v1/cats', method: 'POST', data: payload });

const updateCat = (catId, payload) =>
  http.request({ path: `/v1/cats/${catId}`, method: 'PATCH', data: payload });

const archiveCat = (catId) => http.request({ path: `/v1/cats/${catId}`, method: 'DELETE' });

const restoreCat = (catId) =>
  http.request({ path: `/v1/cats/${catId}/restore`, method: 'POST' });

const setDefaultCat = (catId) =>
  http.request({ path: `/v1/cats/${catId}/default`, method: 'POST' });

const createCatShareQr = (catId) =>
  http.request({ path: `/v1/cats/${encodeURIComponent(catId)}/share-qr`, method: 'POST', data: {} });

const getPublicCatShare = (shareCode) =>
  http.request({
    path: `/v1/cats/public-share/${encodeURIComponent(shareCode)}`,
    needAuth: false
  });
const getUpcomingCatBirthdays = () =>
  http.request({ path: '/v1/cats/birthdays/upcoming' });
const claimCatBirthday = (catId) =>
  http.request({
    path: `/v1/cats/${encodeURIComponent(catId)}/birthday/claim`,
    method: 'POST',
    data: {}
  });

const savePersona = (catId, payload) =>
  http.request({ path: `/v1/cats/${catId}/persona`, method: 'PUT', data: payload });

const listCatLifePhotos = (catId, params = {}) => {
  const qs = [];
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  if (params.offset) qs.push(`offset=${encodeURIComponent(params.offset)}`);
  return http.request({
    path: `/v1/cats/${encodeURIComponent(catId)}/life-photos${qs.length ? `?${qs.join('&')}` : ''}`
  });
};

const addCatLifePhotos = (catId, items) =>
  http.request({
    path: `/v1/cats/${encodeURIComponent(catId)}/life-photos`,
    method: 'POST',
    data: { items }
  });

const deleteCatLifePhoto = (catId, photoId) =>
  http.request({
    path: `/v1/cats/${encodeURIComponent(catId)}/life-photos/${encodeURIComponent(photoId)}`,
    method: 'DELETE'
  });

// ---------------- 素材上传 ----------------

/**
 * 直传对象存储。三步：
 *   1. 向服务端要预签名地址
 *   2. 本地读文件后直接 PUT 到存储
 *   3. 回调服务端确认
 * 全程图片不经过业务服务器，省带宽也更快。
 */
async function uploadImage(filePath, purpose = 'input') {
  const info = await getFileInfo(filePath);

  const signed = await http.request({
    path: '/v1/uploads/sign',
    method: 'POST',
    data: { purpose, mime: info.mime, byteSize: info.size }
  });

  const buffer = await adapter.readFileAsArrayBuffer(filePath);

  const putResult = await adapter.request({
    url: signed.uploadUrl,
    method: signed.method || 'PUT',
    data: buffer,
    header: signed.headers,
    timeout: 60000
  });

  if (putResult.statusCode < 200 || putResult.statusCode >= 300) {
    const error = new Error('图片上传失败，请重试');
    error.code = 'UPLOAD_FAILED';
    throw error;
  }

  await http.request({
    path: `/v1/uploads/${signed.assetId}/complete`,
    method: 'POST',
    data: {}
  });

  return signed.assetId;
}

const importImageUrl = (sourceUrl, purpose = 'input') =>
  http.request({ path: '/v1/uploads/import-static', method: 'POST', data: { sourceUrl, purpose } });

async function uploadAudio(filePath) {
  const size = await adapter.getFileSize(filePath);
  if (size > 10 * 1024 * 1024) throw new Error('录音不能超过 10MB');
  const signed = await http.request({
    path: '/v1/uploads/sign',
    method: 'POST',
    data: { purpose: 'voice', mime: 'audio/mpeg', byteSize: size }
  });
  const buffer = await adapter.readFileAsArrayBuffer(filePath);
  const result = await adapter.request({ url: signed.uploadUrl, method: signed.method || 'PUT', data: buffer, header: signed.headers, timeout: 60000 });
  if (result.statusCode < 200 || result.statusCode >= 300) throw Object.assign(new Error('录音上传失败，请重试'), { code: 'UPLOAD_FAILED' });
  await http.request({ path: `/v1/uploads/${signed.assetId}/complete`, method: 'POST', data: {} });
  return signed.assetId;
}

async function uploadVideo(filePath) {
  const size = await adapter.getFileSize(filePath);
  if (size > 50 * 1024 * 1024) throw new Error('视频不能超过 50MB，请选择较短的视频');
  const signed = await http.request({
    path: '/v1/uploads/sign',
    method: 'POST',
    data: { purpose: 'input', mime: 'video/mp4', byteSize: size }
  });
  const buffer = await adapter.readFileAsArrayBuffer(filePath);
  const result = await adapter.request({ url: signed.uploadUrl, method: signed.method || 'PUT', data: buffer, header: signed.headers, timeout: 120000 });
  if (result.statusCode < 200 || result.statusCode >= 300) throw Object.assign(new Error('视频上传失败，请重试'), { code: 'UPLOAD_FAILED' });
  await http.request({ path: `/v1/uploads/${signed.assetId}/complete`, method: 'POST', data: {} });
  return signed.assetId;
}

const transcribeAudio = (assetId) =>
  http.request({ path: '/v1/transcriptions', method: 'POST', data: { assetId } });

const analyzeCatVideo = (payload) =>
  http.request({ path: '/v1/cat-translations', method: 'POST', data: payload });

const analyzeCatImage = (payload) =>
  http.request({ path: '/v1/cat-translations', method: 'POST', data: { ...payload, kind: 'image' } });

const analyzeCatAudio = (payload) =>
  http.request({ path: '/v1/cat-translations', method: 'POST', data: { ...payload, kind: 'audio' } });

const analyzeCatClues = (payload) =>
  http.request({ path: '/v1/cat-translations', method: 'POST', data: { ...payload, kind: 'clues' } });

const createCatSpeech = (payload) =>
  http.request({ path: '/v1/cat-speech', method: 'POST', data: payload });

/** 取文件真实大小；拿不到就返回 0，交给服务端按实际对象校验 */
async function getFileInfo(filePath) {
  const extension = String(filePath || '').match(/\.(jpg|jpeg|png|webp)(?:\?|$)/i)?.[1]?.toLowerCase() || '';
  let image = null;
  let size = 0;
  try {
    image = await adapter.getImageInfo(filePath);
  } catch (error) {
    // 某些微信开发者工具版本无法对 downloadFile 返回的 WebP 临时文件调用 getImageInfo，
    // 但文件仍然可以正常读取和直传；此时用扩展名推断 MIME，避免把可用图片误报为读取失败。
    if (!extension) {
      throw Object.assign(new Error('无法读取照片，请重新选择 JPG、PNG 或 WebP 图片'), {
        code: 'IMAGE_READ_FAILED',
        cause: error
      });
    }
  }
  try {
    size = await adapter.getFileSize(filePath);
  } catch {
    // 无法 stat 时让服务端按对象实际大小校验。
    size = 0;
  }
  const types={jpeg:'image/jpeg',jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
  const mime=types[(image?.type || extension).toLowerCase()];
  if(!mime)throw new Error('请选择 JPG、PNG 或 WebP 图片');
  if(size>10*1024*1024)throw new Error('照片不能超过 10MB，请选择较小的照片');
  return {mime,size};
}

// ---------------- 生成 ----------------

const createGeneration = (payload) =>
  http.request({ path: '/v1/generations', method: 'POST', data: payload });

const getGeneration = (jobId) => http.request({ path: `/v1/generations/${jobId}` });

const cancelGeneration = (jobId) =>
  http.request({ path: `/v1/generations/${jobId}/cancel`, method: 'POST' });

const sendChat = (payload) =>
  http.request({ path: '/v1/chats', method: 'POST', data: payload });

const sendChatStream = async (payload, { onDelta } = {}) => {
  if (typeof http.requestStream !== 'function') {
    const res = await sendChat(payload);
    const full = res?.message?.content || res?.message?.text || res?.text || '';
    if (full && typeof onDelta === 'function') onDelta(full);
    return res;
  }

  let receivedAnyDelta = false;
  let accumulated = '';
  let donePayload = null;
  let streamError = null;

  try {
    await http.requestStream({
      path: '/v1/chats/stream',
      method: 'POST',
      data: payload,
      onEvent: (evt) => {
        if (!evt || typeof evt !== 'object') return;
        if (evt.type === 'delta' && evt.text) {
          receivedAnyDelta = true;
          accumulated += evt.text;
          if (typeof onDelta === 'function') onDelta(evt.text, accumulated);
        } else if (evt.type === 'done') {
          donePayload = evt;
        } else if (evt.type === 'error') {
          const err = new Error(evt.message || '回复失败，请稍后重试');
          err.code = evt.code || 'UPSTREAM_ERROR';
          err.details = evt.details;
          streamError = err;
        }
      }
    });
  } catch (err) {
    // 若尚未吐出任何首字（如服务端暂未开放流式或网络不兼容 chunked），静默回落普通接口
    if (!receivedAnyDelta && err?.code !== 'QUOTA_EXCEEDED' && err?.statusCode !== 401 && err?.statusCode !== 403) {
      return sendChat(payload);
    }
    throw err;
  }

  if (streamError) throw streamError;
  if (donePayload?.message) return donePayload;
  if (accumulated.trim()) {
    return {
      message: { id: `chat-${Date.now()}`, role: 'assistant', content: accumulated.trim(), createdAt: new Date().toISOString() },
      model: payload.model
    };
  }
  return sendChat(payload);
};

const listChatMessages = (catId, limit = 200) =>
  http.request({ path: `/v1/chats/history?catId=${encodeURIComponent(catId)}&limit=${limit}` });

const importChatMessages = (catId, messages) =>
  http.request({ path: '/v1/chats/history', method: 'POST', data: { catId, messages } });

const deleteChatMessages = (catId) =>
  http.request({ path: `/v1/chats/history?catId=${encodeURIComponent(catId)}`, method: 'DELETE' });

/**
 * 轮询直到出结果。
 * 默认最多等 90 秒，间隔 1.5 秒起、逐步拉长，
 * 既保证出图后立刻可见，也不会把请求打爆。
 */
function waitForGeneration(jobId, options = {}) {
  const timeoutMs = options.timeoutMs || 150000;
  const onProgress = options.onProgress || (() => {});
  const deadline = Date.now() + timeoutMs;
  let interval = 1500;

  return new Promise((resolve, reject) => {
    const poll = () => {
      if(options.shouldStop && options.shouldStop())return reject(Object.assign(new Error('已暂停查询'),{code:'POLL_STOPPED'}));
      getGeneration(jobId)
        .then((data) => {
          if(options.shouldStop && options.shouldStop())throw Object.assign(new Error('已暂停查询'),{code:'POLL_STOPPED'});
          onProgress(data);
          if (data.status === 'succeeded') return resolve(data);
          if (['failed', 'canceled', 'expired'].includes(data.status)) {
            const error = new Error(data.error?.message || '生成失败，请重试');
            error.code = data.error?.code || 'GENERATION_FAILED';
            return reject(error);
          }
          if (Date.now() > deadline) {
            const error = new Error('生成时间较长，请稍后到喵作查看');
            error.code = 'GENERATION_TIMEOUT';
            return reject(error);
          }
          interval = Math.min(interval + 500, 4000);
          setTimeout(poll, interval);
        })
        .catch(reject);
    };
    poll();
  });
}

// ---------------- 作品 ----------------

const listPublicVideos = (limit = 30) => http.request({ path: `/v1/works/public-videos?limit=${encodeURIComponent(limit)}` });

const listWorks = (params = {}) => {
  const query = [];
  if (params.saved === false) query.push('saved=false');
  if (params.catId) query.push(`catId=${params.catId}`);
  if (params.before) query.push(`before=${encodeURIComponent(params.before)}`);
  if (params.limit) query.push(`limit=${params.limit}`);
  return http.request({ path: `/v1/works${query.length ? `?${query.join('&')}` : ''}` });
};

const getWork = (workId) => http.request({ path: `/v1/works/${workId}` });

const saveWork = (workId) =>
  http.request({ path: `/v1/works/${workId}/save`, method: 'POST', data: {} });

const updateWork = (workId, payload) =>
  http.request({ path: `/v1/works/${workId}`, method: 'PATCH', data: payload });

const deleteWork = (workId) =>
  http.request({ path: `/v1/works/${workId}`, method: 'DELETE' });

const toggleWorkPlaza = (workId, published, extra = {}) =>
  http.request({
    path: `/v1/works/${encodeURIComponent(workId)}/plaza`,
    method: 'POST',
    data: { published: Boolean(published), ...extra }
  });

// ---------------- 入驻喵星球（图鉴、同名喵缘、感兴趣、城市定位） ----------------
const listDirectoryCats = (params = {}) => {
  const qs = [];
  if (params.tab) qs.push(`tab=${encodeURIComponent(params.tab)}`);
  if (params.q) qs.push(`q=${encodeURIComponent(params.q)}`);
  if (params.breed) qs.push(`breed=${encodeURIComponent(params.breed)}`);
  if (params.city) qs.push(`city=${encodeURIComponent(params.city)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  if (params.offset) qs.push(`offset=${encodeURIComponent(params.offset)}`);
  return http.request({
    path: `/v1/directory/cats${qs.length ? `?${qs.join('&')}` : ''}`,
    needAuth: http.hasSession()
  });
};

const saveUserCity = (payload = {}) =>
  http.request({ path: '/v1/directory/city', method: 'POST', data: payload });

const expressCatInterest = (catId, payload = {}) =>
  http.request({
    path: `/v1/directory/cats/${encodeURIComponent(catId)}/interest`,
    method: 'POST',
    data: payload
  });

const cancelCatInterest = (catId) =>
  http.request({
    path: `/v1/directory/cats/${encodeURIComponent(catId)}/interest`,
    method: 'DELETE'
  });

const listCatInterestsInbox = () =>
  http.request({ path: '/v1/directory/interests/inbox' });

const markCatInterestsRead = () =>
  http.request({ path: '/v1/directory/interests/read-all', method: 'POST', data: {} });

// ---------------- 统一消息中心（赞评互动 / 结交好感 / 互助求助 / 官方通知） ----------------
const getUnreadNotificationCount = () =>
  http.request({ path: '/v1/notifications/unread-count' });

const listNotifications = (params = {}) => {
  const qs = [];
  if (params.category) qs.push(`category=${encodeURIComponent(params.category)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  if (params.offset) qs.push(`offset=${encodeURIComponent(params.offset)}`);
  return http.request({ path: `/v1/notifications${qs.length ? `?${qs.join('&')}` : ''}` });
};

const markNotificationRead = (id) =>
  http.request({ path: `/v1/notifications/${encodeURIComponent(id)}/read`, method: 'POST', data: {} });

const markAllNotificationsRead = (category = 'all') =>
  http.request({ path: '/v1/notifications/read-all', method: 'POST', data: { category } });

const deleteNotification = (id) =>
  http.request({ path: `/v1/notifications/${encodeURIComponent(id)}`, method: 'DELETE' });

const clearNotifications = (payload = {}) =>
  http.request({ path: '/v1/notifications/clear', method: 'POST', data: payload });

// ---------------- 爱心领养闭环（发布 / 诚意卡 / 选定 / 双向确认 / 喜报祝福） ----------------
const listAdoptions = (params = {}) => {
  const qs = [];
  if (params.city) qs.push(`city=${encodeURIComponent(params.city)}`);
  if (params.status) qs.push(`status=${encodeURIComponent(params.status)}`);
  if (params.sourceType) qs.push(`sourceType=${encodeURIComponent(params.sourceType)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  if (params.offset) qs.push(`offset=${encodeURIComponent(params.offset)}`);
  return http.request({
    path: `/v1/adoptions${qs.length ? `?${qs.join('&')}` : ''}`,
    needAuth: http.hasSession()
  });
};

const getAdoption = (id) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}`,
    needAuth: http.hasSession()
  });

const createAdoption = (payload) =>
  http.request({ path: '/v1/adoptions', method: 'POST', data: payload });

const createAdoptionComment = (id, content) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/comments`,
    method: 'POST',
    data: { content }
  });

const applyAdoption = (id, payload) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/apply`,
    method: 'POST',
    data: payload
  });

const selectAdoptionAdopter = (id, applicationId) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/select-adopter`,
    method: 'POST',
    data: { applicationId }
  });

const unlockAdoption = (id) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/unlock`,
    method: 'POST',
    data: {}
  });

const confirmAdoptionHandover = (id) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/confirm-handover`,
    method: 'POST',
    data: {}
  });

const blessAdoption = (id) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/bless`,
    method: 'POST',
    data: {}
  });

const closeAdoption = (id) =>
  http.request({
    path: `/v1/adoptions/${encodeURIComponent(id)}/close`,
    method: 'POST',
    data: {}
  });

const listTraces = (params = {}) => {
  const qs = [];
  if (params.scope) qs.push(`scope=${encodeURIComponent(params.scope)}`);
  if (params.city) qs.push(`city=${encodeURIComponent(params.city)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  return http.request({
    path: `/v1/traces${qs.length ? `?${qs.join('&')}` : ''}`,
    needAuth: http.hasSession()
  });
};

const getTraceLeaderboard = (params = {}) => {
  const qs = [];
  if (params.tab) qs.push(`tab=${encodeURIComponent(params.tab)}`);
  if (params.city) qs.push(`city=${encodeURIComponent(params.city)}`);
  if (params.limit) qs.push(`limit=${encodeURIComponent(params.limit)}`);
  return http.request({
    path: `/v1/traces/leaderboard${qs.length ? `?${qs.join('&')}` : ''}`,
    needAuth: http.hasSession()
  });
};

const createTrace = (payload) =>
  http.request({ path: '/v1/traces', method: 'POST', data: payload });

const updateTrace = (id, payload) =>
  http.request({
    path: `/v1/traces/${encodeURIComponent(id)}`,
    method: 'PATCH',
    data: payload
  });

const deleteTrace = (id) =>
  http.request({
    path: `/v1/traces/${encodeURIComponent(id)}`,
    method: 'DELETE'
  });

const createTraceComment = (id, content) =>
  http.request({
    path: `/v1/traces/${encodeURIComponent(id)}/comments`,
    method: 'POST',
    data: { content }
  });

async function castFortune(payload) {
  return http.request({
    path: '/v1/fortune',
    method: 'POST',
    data: payload,
    auth: false
  });
}

const remoteApi = {
  env,
  login,
  ensureLogin,
  logout,
  getTemplates,
  getConfig,
  getQuota,
  getMe,
  updateMe,
  getUserState,
  putUserState,
  deleteUserState,
  listAddresses,
  createAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
  getWelfareTasks,
  getWelfare,
  syncWelfare,
  cacheWelfareState,
  claimWelfareCheckIn,
  claimWelfareMakeup,
  claimWelfareTask,
  claimWelfareReferral,
  spendWelfareCoins,
  listCommunityPosts,
  getCommunityPost,
  createCommunityPost,
  deleteCommunityPost,
  toggleCommunityLike,
  toggleCommunityFavorite,
  createCommunityComment,
  deleteCommunityComment,
  toggleCommunityFollow,
  listCatBonds,
  requestCatBond,
  respondCatBond,
  interactCatBond,
  dissolveCatBond,
  listNotices,
  getNotice,
  createNotice,
  createNoticeComment,
  deleteNoticeComment,
  completeNotice,
  closeNotice,
  prepareSocialShare,
  getShareStats,
  listCats,
  getCat,
  createCat,
  updateCat,
  archiveCat,
  restoreCat,
  setDefaultCat,
  createCatShareQr,
  getPublicCatShare,
  getUpcomingCatBirthdays,
  claimCatBirthday,
  savePersona,
  uploadImage,
  importImageUrl,
  uploadAudio,
  uploadVideo,
  transcribeAudio,
  analyzeCatVideo,
  analyzeCatImage,
  analyzeCatAudio,
  analyzeCatClues,
  createCatSpeech,
  createGeneration,
  getGeneration,
  cancelGeneration,
  sendChat,
  sendChatStream,
  castFortune,
  listChatMessages,
  importChatMessages,
  deleteChatMessages,
  waitForGeneration,
  listWorks,
  listPublicVideos,
  getWork,
  saveWork,
  updateWork,
  deleteWork,
  toggleWorkPlaza,
  listDirectoryCats,
  saveUserCity,
  expressCatInterest,
  cancelCatInterest,
  listCatInterestsInbox,
  markCatInterestsRead,
  getUnreadNotificationCount,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  clearNotifications,
  listCatLifePhotos,
  addCatLifePhotos,
  deleteCatLifePhoto,
  listAdoptions,
  getAdoption,
  createAdoption,
  createAdoptionComment,
  applyAdoption,
  selectAdoptionAdopter,
  unlockAdoption,
  confirmAdoptionHandover,
  blessAdoption,
  closeAdoption,
  listTraces,
  getTraceLeaderboard,
  createTrace,
  updateTrace,
  deleteTrace,
  createTraceComment
};


function normalizeCat(cat) {
  const remote3d = cat.avatar3d && typeof cat.avatar3d === 'object' ? cat.avatar3d : null;
  const avatar3dUrl = remote3d?.url || (typeof cat.avatar3d === 'string' ? cat.avatar3d : '');
  return {
    ...cat,
    avatarAssetId: cat.avatar?.assetId || cat.avatarAssetId || '',
    avatar: cat.avatar && cat.avatar.url || asset('design-webp/cat-home.webp'),
    avatar3d: avatar3dUrl,
    avatar3dWorkId: remote3d?.workId || cat.avatar3dWorkId || '',
    avatar3dAssetId: remote3d?.assetId || cat.avatar3dAssetId || '',
    avatar3dHistory: Array.isArray(cat.avatar3dHistory) ? cat.avatar3dHistory : [],
    lifePhotoCount: Number(cat.lifePhotoCount || 0),
    lifePhotos: Array.isArray(cat.lifePhotos) ? cat.lifePhotos : [],
    traits: Array.isArray(cat.traits) ? cat.traits.join(' · ') : (cat.traits || '')
  };
}
function merge3dPhotos(localPhotos = [], remoteHistory = []) {
  const list = Array.isArray(localPhotos) ? [...localPhotos] : [];
  if (!Array.isArray(remoteHistory) || !remoteHistory.length) return list;

  const byFile = new Map();
  remoteHistory.forEach((item) => {
    if (!item?.url) return;
    const file = extractUrlFilename(item.url);
    if (file) byFile.set(file, item);
  });

  // 先刷新已有 3D 相册项的签名 URL
  const refreshed = list.map((p) => {
    if (!p?.is3d) return p;
    const matched = byFile.get(extractUrlFilename(p.path));
    if (!matched) return p;
    return { ...p, path: matched.url, workId: matched.workId || p.workId || '' };
  });

  // 补充远端存在但本地缺失的 3D 历史形象（例如清缓存后恢复）
  const existingFiles = new Set(refreshed.filter((p) => p?.is3d).map((p) => extractUrlFilename(p.path)));
  const additions = [];
  remoteHistory.forEach((item, idx) => {
    if (!item?.url) return;
    const file = extractUrlFilename(item.url);
    if (file && existingFiles.has(file)) return;
    existingFiles.add(file);
    additions.push({
      id: `avatar3d-remote-${item.workId || idx}`,
      path: item.url,
      isCover: false,
      is3d: true,
      workId: item.workId || '',
      createdAt: item.createdAt ? Date.parse(item.createdAt) || Date.now() : Date.now()
    });
  });

  return [...additions, ...refreshed];
}
function mergeLocalCatFields(remoteCat, localCat) {
  const mergedPhotos = merge3dPhotos(localCat?.photos || [], remoteCat.avatar3dHistory || []);
  if (!localCat) {
    return {
      ...remoteCat,
      photos: mergedPhotos,
      humanRole: '',
      speechStyle: '',
      catchphrase: ''
    };
  }
  // 优先使用远端现签的有效 3D 形象；若本地选中了另一张未过期的历史 3D 图则保留本地选择
  let resolvedAvatar3d = remoteCat.avatar3d || localCat.avatar3d || '';
  let resolvedAvatar3dWorkId = remoteCat.avatar3dWorkId || localCat.avatar3dWorkId || '';
  if (localCat.avatar3d && remoteCat.avatar3d) {
    const localFile = extractUrlFilename(localCat.avatar3d);
    const matchedRemote = (remoteCat.avatar3dHistory || []).find(
      (item) => item?.url && localFile && extractUrlFilename(item.url) === localFile
    );
    if (matchedRemote?.url) {
      resolvedAvatar3d = matchedRemote.url;
      resolvedAvatar3dWorkId = matchedRemote.workId || localCat.avatar3dWorkId || resolvedAvatar3dWorkId;
    } else if (!isCosUrlExpired(localCat.avatar3d)) {
      resolvedAvatar3d = localCat.avatar3d;
      resolvedAvatar3dWorkId = localCat.avatar3dWorkId || resolvedAvatar3dWorkId;
    }
  }
  return {
    ...remoteCat,
    photos: mergedPhotos,
    breed: remoteCat.breed || localCat.breed || '',
    gender: remoteCat.gender || localCat.gender || '',
    weight: remoteCat.weight || localCat.weight || '',
    ageText: localCat.ageText || '',
    humanRole: localCat.humanRole || '',
    speechStyle: localCat.speechStyle || '',
    catchphrase: localCat.catchphrase || '',
    avatar3d: resolvedAvatar3d,
    avatar3dWorkId: resolvedAvatar3dWorkId,
    avatarPrompt: localCat.avatarPrompt || '',
    avatarStyleId: localCat.avatarStyleId || '',
    avatarOutfitId: localCat.avatarOutfitId || '',
    avatarPropIds: Array.isArray(localCat.avatarPropIds) ? localCat.avatarPropIds : []
  };
}
remoteApi.syncCats = async function () {
  await ensureLogin();
  const localCats = storage.getCats();
  const localById = new Map(localCats.map((cat) => [cat.id, cat]));
  const data = await listCats();
  const cats = data.items.map((cat) => mergeLocalCatFields(normalizeCat(cat), localById.get(cat.id)));
  storage.saveCats(cats);
  if(!cats.some(c=>c.id===storage.getCurrentCatId()))storage.setCurrentCatId((cats.find(c=>c.isDefault)||cats[0]||{}).id||'');
  return cats;
};
remoteApi.normalizeCat=normalizeCat;
remoteApi.isLoggedIn=()=>http.hasSession() && Boolean(storage.getUser() && storage.getUser().id);
remoteApi.isLoginError=e=>['LOGIN_REQUIRED','PHONE_REQUIRED','UNAUTHORIZED'].includes(e.code);
remoteApi.openLogin=(redirectUrl='')=>{
  const clean = String(redirectUrl || '').trim();
  const query = clean ? `?redirect=${encodeURIComponent(clean)}` : '';
  return adapter.navigateTo(`/pages/login/login${query}`).catch(() => adapter.redirectTo(`/pages/login/login${query}`).catch(() => {}));
};
function extractUrlFilename(rawUrl) {
  const clean = String(rawUrl || '').split('?')[0];
  const parts = clean.split('/');
  return parts[parts.length - 1] || '';
}

function isCosUrlExpired(rawUrl, bufferSeconds = 90) {
  const url = String(rawUrl || '');
  if (!url || !url.includes('q-sign-time=')) return false;
  const match = url.match(/q-sign-time=(\d+)(?:;|%3B)(\d+)/i);
  if (!match) return false;
  const endSec = Number(match[2]) || 0;
  if (!endSec) return false;
  return Date.now() / 1000 >= endSec - bufferSeconds;
}

const avatar3dRefreshInFlight = new Map();

remoteApi.isCosUrlExpired = isCosUrlExpired;

remoteApi.refreshCatAvatar3d = async function (cat) {
  if (!cat || !cat.id || !cat.avatar3d) return '';
  if (avatar3dRefreshInFlight.has(cat.id)) return avatar3dRefreshInFlight.get(cat.id);

  const task = (async () => {
    try {
      await ensureLogin();
    } catch (error) {
      return '';
    }
    if (!remoteApi.isLoggedIn()) return '';

    let freshUrl = '';
    let resolvedWorkId = cat.avatar3dWorkId || '';

    if (resolvedWorkId) {
      try {
        freshUrl = await remoteApi.freshWorkImage(resolvedWorkId);
      } catch (error) {
        freshUrl = '';
      }
    }

    if (!freshUrl) {
      const targetFile = extractUrlFilename(cat.avatar3d);
      const lists = await Promise.all([
        listWorks({ saved: false, limit: 50 }).catch(() => ({ items: [] })),
        listWorks({ saved: true, limit: 50 }).catch(() => ({ items: [] }))
      ]);
      const allWorks = [...(lists[0]?.items || []), ...(lists[1]?.items || [])];
      const matched = allWorks.find((w) => {
        const coverUrl = w?.cover?.url || '';
        return coverUrl && targetFile && extractUrlFilename(coverUrl) === targetFile;
      });
      if (matched?.id) {
        resolvedWorkId = matched.id;
        freshUrl = await remoteApi.freshWorkImage(matched.id).catch(() => matched.cover?.url || '');
      } else if (matched?.cover?.url) {
        freshUrl = matched.cover.url;
      }
    }

    if (!freshUrl) return '';

    const storedCat = (storage.getCats() || []).find((c) => c.id === cat.id) || cat;
    const oldFile = extractUrlFilename(cat.avatar3d);
    const nextPhotos = Array.isArray(storedCat.photos)
      ? storedCat.photos.map((p) => {
          if (p && p.is3d && (p.path === cat.avatar3d || (oldFile && extractUrlFilename(p.path) === oldFile))) {
            return { ...p, path: freshUrl, workId: resolvedWorkId || p.workId || '' };
          }
          return p;
        })
      : [];
    storage.mergeCatLocal(cat.id, {
      avatar3d: freshUrl,
      avatar3dWorkId: resolvedWorkId,
      ...(nextPhotos.length ? { photos: nextPhotos } : {})
    });
    return freshUrl;
  })().finally(() => {
    avatar3dRefreshInFlight.delete(cat.id);
  });

  avatar3dRefreshInFlight.set(cat.id, task);
  return task;
};

remoteApi.refreshExpiredCatAvatars = async function (cats = []) {
  const targets = (Array.isArray(cats) ? cats : []).filter(
    (c) => c && c.avatar3d && isCosUrlExpired(c.avatar3d)
  );
  if (!targets.length) return false;
  const results = await Promise.all(
    targets.map((c) => remoteApi.refreshCatAvatar3d(c).catch(() => ''))
  );
  return results.some(Boolean);
};

remoteApi.freshWorkImage=async id=>{const data=await getWork(id);if(!data.work.cover || !data.work.cover.url)throw new Error('图片暂时无法读取');return data.work.cover.url;};

module.exports = remoteApi;
