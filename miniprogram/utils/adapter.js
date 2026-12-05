/**
 * 平台适配层：把微信小程序与抖音小程序的差异收敛到这里。
 * 上层业务只调用 adapter.*，不直接出现 wx. 或 tt.。
 */

const { isRemotePath } = require('./media-source');

const isDouyin = typeof tt !== 'undefined' && typeof wx === 'undefined';
const host = isDouyin ? tt : wx;

/**
 * 客户端标识，服务端用来区分来源，写入 user_identity.meta 与生成任务。
 * 与后端 normalizeClient 的取值保持一致。
 */
const CLIENT_TAG = isDouyin ? 'mp-douyin' : 'mp-weixin';
let cloudReady = false;

function initCloud(envId) {
  if (isDouyin || !envId || !host.cloud || typeof host.cloud.init !== 'function') return false;
  if (!cloudReady) {
    host.cloud.init({ env: envId, traceUser: true });
    cloudReady = true;
  }
  return cloudReady;
}

function callCloudFunction(name, data) {
  return new Promise((resolve, reject) => {
    if (!cloudReady || !host.cloud || typeof host.cloud.callFunction !== 'function') {
      return reject(Object.assign(new Error('微信云服务尚未初始化'), { code: 'CLOUD_NOT_READY' }));
    }
    host.cloud.callFunction({ name, data: data || {}, success: resolve, fail: reject });
  });
}

function cloudUploadFile(filePath) {
  return new Promise((resolve, reject) => {
    if (!cloudReady || !host.cloud || typeof host.cloud.uploadFile !== 'function') {
      return reject(Object.assign(new Error('微信云存储尚未初始化'), { code: 'CLOUD_NOT_READY' }));
    }
    host.cloud.uploadFile({ cloudPath: `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 9)}.jpg`, filePath, success: resolve, fail: reject });
  });
}

function cloudGetTempFileURL(fileList) {
  return new Promise((resolve, reject) => {
    if (!cloudReady || !host.cloud || typeof host.cloud.getTempFileURL !== 'function') {
      return reject(Object.assign(new Error('微信云存储尚未初始化'), { code: 'CLOUD_NOT_READY' }));
    }
    host.cloud.getTempFileURL({ fileList, success: resolve, fail: reject });
  });
}

function storageGet(key, fallback) {
  try {
    const value = host.getStorageSync(key);
    return value === '' || value === undefined || value === null ? fallback : value;
  } catch (error) {
    return fallback;
  }
}

function storageSet(key, value) {
  try {
    host.setStorageSync(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

function storageRemove(key) {
  try {
    host.removeStorageSync(key);
  } catch (error) {
    // 忽略
  }
}

/** 统一的网络请求，回调风格转 Promise */
function request(options) {
  return new Promise((resolve, reject) => {
    host.request({
      url: options.url,
      method: options.method || 'GET',
      data: options.data,
      header: options.header || {},
      timeout: options.timeout || 20000,
      success: (res) => resolve(res),
      fail: (error) => reject(error)
    });
  });
}

/**
 * 兼容 iOS/Android 微信小程序的流式 UTF-8 解码器（支持多字节中文/Emoji 跨 chunk 拼接）。
 */
function createUtf8StreamDecoder() {
  let pending = new Uint8Array(0);
  return function decode(arrayBuffer, flush = false) {
    const incoming = arrayBuffer ? new Uint8Array(arrayBuffer) : new Uint8Array(0);
    const bytes = new Uint8Array(pending.length + incoming.length);
    if (pending.length) bytes.set(pending, 0);
    if (incoming.length) bytes.set(incoming, pending.length);

    let out = '';
    let i = 0;
    const len = bytes.length;
    while (i < len) {
      const b0 = bytes[i];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
        i += 1;
      } else if ((b0 & 0xe0) === 0xc0) {
        if (i + 1 >= len) break;
        const cp = ((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f);
        out += String.fromCharCode(cp);
        i += 2;
      } else if ((b0 & 0xf0) === 0xe0) {
        if (i + 2 >= len) break;
        const cp = ((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
        out += String.fromCharCode(cp);
        i += 3;
      } else if ((b0 & 0xf8) === 0xf0) {
        if (i + 3 >= len) break;
        let cp = ((b0 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
        cp -= 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        i += 4;
      } else {
        i += 1;
      }
    }
    pending = flush ? new Uint8Array(0) : bytes.slice(i);
    return out;
  };
}

/** 分块流式请求（用于 SSE 聊天逐字输出）；若宿主不支持 onChunkReceived 则自动回落。 */
function requestStream(options) {
  return new Promise((resolve, reject) => {
    const decode = createUtf8StreamDecoder();
    let settled = false;
    const task = host.request({
      url: options.url,
      method: options.method || 'POST',
      data: options.data,
      header: options.header || {},
      timeout: options.timeout || 65000,
      enableChunked: true,
      success: (res) => {
        if (settled) return;
        settled = true;
        const tail = decode(null, true);
        if (tail && typeof options.onChunk === 'function') options.onChunk(tail);
        resolve(res);
      },
      fail: (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      }
    });
    if (task && typeof task.onChunkReceived === 'function') {
      task.onChunkReceived((res) => {
        if (!res || !res.data || typeof options.onChunk !== 'function') return;
        const text = decode(res.data, false);
        if (text) options.onChunk(text);
      });
    }
  });
}

/** 小程序登录，返回 code */
function login() {
  return new Promise((resolve, reject) => {
    host.login({
      success: (res) => resolve(res.code),
      fail: (error) => reject(error)
    });
  });
}

/** 选图，返回本地临时路径 */
function chooseImage(sourceType) {
  return chooseImages(sourceType, 1).then((paths) => paths[0] || '');
}

/** 选图，返回本地临时路径数组。相册可多选，相机始终只返回一张。 */
function chooseImages(sourceType, count = 9) {
  return new Promise((resolve, reject) => {
    host.chooseImage({
      count: Math.max(1, Math.min(Number(count) || 1, 9)),
      sizeType: ['compressed'],
      sourceType: sourceType || ['camera', 'album'],
      success: (res) => resolve(res.tempFilePaths || []),
      fail: (error) => reject(error)
    });
  });
}

/** 选择一段短视频，页面层不直接依赖 wx.chooseMedia / wx.chooseVideo。 */
function chooseVideo(options = {}) {
  return new Promise((resolve, reject) => {
    const sourceType = options.sourceType || ['camera', 'album'];
    const maxDuration = Math.max(3, Math.min(Number(options.maxDuration) || 30, 60));
    if (typeof host.chooseMedia === 'function') {
      host.chooseMedia({
        count: 1,
        mediaType: ['video'],
        sourceType,
        maxDuration,
        camera: options.camera || 'back',
        success: (res) => {
          const file = res.tempFiles?.[0];
          if (!file?.tempFilePath) return reject(Object.assign(new Error('没有读取到视频'), { code: 'VIDEO_EMPTY' }));
          resolve({ path: file.tempFilePath, duration: Number(file.duration) || 0, size: Number(file.size) || 0 });
        },
        fail: reject
      });
      return;
    }
    if (typeof host.chooseVideo === 'function') {
      host.chooseVideo({
        sourceType,
        maxDuration,
        camera: options.camera || 'back',
        success: (res) => resolve({ path: res.tempFilePath, duration: Number(res.duration) || 0, size: Number(res.size) || 0 }),
        fail: reject
      });
      return;
    }
    reject(Object.assign(new Error('当前版本暂不支持视频选择'), { code: 'NOT_SUPPORTED' }));
  });
}

/** 获取当前位置，页面层不直接依赖 wx.getLocation / tt.getLocation。 */
function getLocation(options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof host.getLocation !== 'function') {
      reject(Object.assign(new Error('当前版本暂不支持定位'), { code: 'NOT_SUPPORTED' }));
      return;
    }
    host.getLocation({
      type: options.type || 'gcj02',
      isHighAccuracy: false,
      success: resolve,
      fail: reject
    });
  });
}

/** 相机/画布上下文统一封装，页面层不直接依赖 wx/tt。 */
function createCameraContext(id) {
  if (typeof host.createCameraContext !== 'function') return null;
  return host.createCameraContext(id || 'capture-camera');
}

function createCanvasContext(id, page) {
  if (typeof host.createCanvasContext !== 'function') return null;
  return host.createCanvasContext(id, page);
}

function getMenuButtonBoundingClientRect() {
  if (typeof host.getMenuButtonBoundingClientRect !== 'function') return null;
  try {
    return host.getMenuButtonBoundingClientRect();
  } catch (error) {
    return null;
  }
}

let recorderManager = null;
let recorderPromise = null;

function recordAudio(options = {}) {
  if (typeof host.getRecorderManager !== 'function') {
    return Promise.reject(Object.assign(new Error('当前版本不支持录音'), { code: 'NOT_SUPPORTED' }));
  }
  if (recorderPromise) return Promise.reject(Object.assign(new Error('正在录音，请先结束当前录音'), { code: 'RECORDING' }));
  recorderManager = host.getRecorderManager();
  recorderPromise = new Promise((resolve, reject) => {
    const cleanup = () => {
      recorderManager?.offStop?.(handleStop);
      recorderManager?.offError?.(handleError);
      recorderPromise = null;
    };
    const handleStop = (result) => { cleanup(); resolve(result?.tempFilePath || ''); };
    const handleError = (error) => { cleanup(); reject(error); };
    recorderManager.onStop(handleStop);
    recorderManager.onError(handleError);
    recorderManager.start({ duration: options.duration || 60000, format: options.format || 'mp3', sampleRate: 16000, numberOfChannels: 1 });
  });
  return recorderPromise;
}

function stopRecording() {
  if (recorderManager && recorderPromise) recorderManager.stop();
}

/** 读取本地文件为 ArrayBuffer，用于直传对象存储 */
function readFileAsArrayBuffer(filePath) {
  return new Promise((resolve, reject) => {
    if (isDouyin) {
      // 抖音的 readFile 需要显式 encoding
      host.getFileSystemManager().readFile({
        filePath,
        success: (res) => resolve(res.data),
        fail: reject
      });
      return;
    }
    host.getFileSystemManager().readFile({
      filePath,
      success: (res) => resolve(res.data),
      fail: reject
    });
  });
}

/** 读取已下载的文本资源，例如可缓存的拍摄模板配置。 */
function readFileAsText(filePath) {
  return new Promise((resolve, reject) => {
    host.getFileSystemManager().readFile({
      filePath,
      encoding: 'utf8',
      success: (res) => resolve(String(res.data || '')),
      fail: reject
    });
  });
}

/** 把服务端返回的 base64 图片写入小程序用户目录，供 Canvas drawImage 使用。 */
function writeBase64File(data, extension = 'png') {
  const userDataPath = host.env?.USER_DATA_PATH;
  const fileManager = host.getFileSystemManager?.();
  if (!userDataPath || !fileManager?.writeFile) {
    return Promise.reject(Object.assign(new Error('当前版本暂不支持写入临时图片'), { code: 'NOT_SUPPORTED' }));
  }
  const raw = String(data || '').replace(/^data:[^;]+;base64,/, '');
  if (!raw) return Promise.reject(Object.assign(new Error('图片数据为空'), { code: 'IMAGE_EMPTY' }));
  const safeExtension = String(extension || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  const filePath = `${userDataPath}/yanmiao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExtension}`;
  return new Promise((resolve, reject) => {
    fileManager.writeFile({
      filePath,
      data: raw,
      encoding: 'base64',
      success: () => resolve(filePath),
      fail: reject
    });
  });
}

/** 把 ArrayBuffer（如本地合成的 WAV 音频）写入小程序用户目录。 */
function writeArrayBufferFile(buffer, extension = 'wav') {
  const userDataPath = host.env?.USER_DATA_PATH;
  const fileManager = host.getFileSystemManager?.();
  if (!userDataPath || !fileManager?.writeFile) {
    return Promise.reject(Object.assign(new Error('当前版本暂不支持写入临时文件'), { code: 'NOT_SUPPORTED' }));
  }
  if (!buffer || !buffer.byteLength) {
    return Promise.reject(Object.assign(new Error('文件数据为空'), { code: 'FILE_EMPTY' }));
  }
  const safeExtension = String(extension || 'wav').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
  const filePath = `${userDataPath}/yanmiao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExtension}`;
  return new Promise((resolve, reject) => {
    fileManager.writeFile({
      filePath,
      data: buffer,
      success: () => resolve(filePath),
      fail: reject
    });
  });
}

/** 清理小程序用户目录下的临时文件，忽略不存在错误。 */
function removeFile(filePath) {
  const fileManager = host.getFileSystemManager?.();
  if (!filePath || !fileManager?.unlink) return Promise.resolve();
  return new Promise((resolve) => {
    fileManager.unlink({
      filePath,
      success: () => resolve(),
      fail: () => resolve()
    });
  });
}

function showToast(title, icon) {
  host.showToast({ title, icon: icon || 'none' });
}

module.exports = {
  isDouyin,
  clientTag: CLIENT_TAG,
  storageGet,
  storageSet,
  storageRemove,
  request,
  requestStream,
  login,
  chooseImage,
  chooseImages,
  chooseVideo,
  getLocation,
  createCameraContext,
  createCanvasContext,
  getMenuButtonBoundingClientRect,
  recordAudio,
  stopRecording,
  readFileAsArrayBuffer,
  readFileAsText,
  writeBase64File,
  writeArrayBufferFile,
  removeFile,
  showToast
};

Object.assign(module.exports, { initCloud, callCloudFunction, cloudUploadFile, cloudGetTempFileURL });

// 媒体与界面能力统一封装；不支持的端明确报错，由页面给出替代操作。
function invoke(method, options) {
  return new Promise((resolve, reject) => {
    if (typeof host[method] !== 'function') return reject(Object.assign(new Error('当前版本暂不支持此功能'), { code: 'NOT_SUPPORTED' }));
    host[method]({ ...(options || {}), success: resolve, fail: reject });
  });
}
// 兼容历史主包路径迁入 subpackages/profile 后的旧路由与服务端下发 targetUrl
const LEGACY_PROFILE_ROUTE_RE = /^(\/?)pages\/(cats|cat-edit|cat-profile|addresses|feedback|welfare)\//;
function resolveRouteUrl(url) {
  if (typeof url !== 'string' || !url) return url;
  return url.replace(LEGACY_PROFILE_ROUTE_RE, '$1subpackages/profile/$2/');
}

Object.assign(module.exports, {
  resolveRouteUrl,
  navigateTo: (url, options = {}) => invoke('navigateTo', { url: resolveRouteUrl(url), ...options }),
  redirectTo: (url, options = {}) => invoke('redirectTo', { url: resolveRouteUrl(url), ...options }),
  navigateBack: (options = {}) => invoke('navigateBack', { delta: 1, ...options }),
  reLaunch: (url) => invoke('reLaunch', { url: resolveRouteUrl(url) }),
  previewImage: (url) => invoke('previewImage', { current: url, urls: [url] }),
  getImageInfo: (src) => invoke('getImageInfo', { src }),
  canvasToTempFilePath: (options = {}) => invoke('canvasToTempFilePath', options),
  getSetting: () => invoke('getSetting'),
  openSetting: () => invoke('openSetting'),
  showModal: (options) => invoke('showModal', options),
  showActionSheet: (itemList) => invoke('showActionSheet', { itemList }),
  showShareMenu: (options = {}) => invoke('showShareMenu', { withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'], ...options }),
  setNavigationBarColor: (options = {}) => invoke('setNavigationBarColor', options),
  saveImageToAlbum: (filePath) => invoke('saveImageToPhotosAlbum', { filePath }),
  saveVideoToAlbum: (filePath) => invoke('saveVideoToPhotosAlbum', { filePath }),
  downloadImageForLocal: async (url, fallbackExt = 'png') => {
    if (!url) throw new Error('图片地址为空');
    if (!isRemotePath(url)) return url;
    try {
      return await module.exports.downloadFile(url, { extension: fallbackExt });
    } catch (downloadErr) {
      const dlMsg = String(downloadErr?.errMsg || downloadErr?.message || '');
      if (/not in domain/i.test(dlMsg)) {
        throw new Error('下载域名尚未刷新生效，请在微信开发者工具点「详情-项目配置-刷新」后重试');
      }
      if (typeof host.getImageInfo === 'function') {
        try {
          const info = await invoke('getImageInfo', { src: url });
          if (info?.path) return info.path;
        } catch {}
      }
      throw new Error(dlMsg || '图片下载失败，请稍后重试');
    }
  },
  downloadImageToAlbum: async (url, fallbackExt = 'png') => {
    const localPath = await module.exports.downloadImageForLocal(url, fallbackExt);
    try {
      await invoke('saveImageToPhotosAlbum', { filePath: localPath });
      return localPath;
    } catch (saveErr) {
      const msg = String(saveErr?.errMsg || saveErr?.message || '');
      console.error('[adapter.downloadImageToAlbum] save failed:', msg, localPath);
      if (!module.exports.isCancel(saveErr) && /privacy/i.test(msg)) {
        throw new Error('微信隐私指引尚未开启「相册(仅写入)」权限，请在微信公众平台补充并等待审核通过');
      }
      if (!module.exports.isCancel(saveErr) && /auth|permission|denied/i.test(msg)) {
        const setting = await module.exports.showModal({
          title: '需要相册权限',
          content: '允许言喵将高清作品保存到你的手机相册吗？',
          confirmText: '去开启',
          cancelText: '暂不'
        }).catch(() => null);
        if (setting?.confirm) {
          await module.exports.openSetting().catch(() => {});
        }
        throw Object.assign(new Error('请开启相册权限后再试'), { code: 'ALBUM_PERMISSION_DENIED' });
      }
      // 某些端对临时文件扩展名敏感，回退一次 getImageInfo 路径重试保存（GIF 不走 getImageInfo，避免被转成静态 PNG）
      if (fallbackExt !== 'gif' && isRemotePath(url) && typeof host.getImageInfo === 'function') {
        const info = await invoke('getImageInfo', { src: url }).catch(() => null);
        if (info?.path && info.path !== localPath) {
          await invoke('saveImageToPhotosAlbum', { filePath: info.path });
          return info.path;
        }
      }
      throw new Error(msg ? `保存失败(${msg.slice(0, 60)})` : '保存失败，请重试');
    }
  },
  shareImage: (path) => invoke('showShareImageMenu', { path }),
  shareVideo: (path) => invoke('showShareVideoMenu', { path }),
  canShareImage: () => typeof host.showShareImageMenu === 'function',
  canShareVideo: () => typeof host.showShareVideoMenu === 'function',
  downloadFile: async (url, options = {}) => {
    if (!isRemotePath(url)) {
      throw Object.assign(new Error('下载资源地址无效，请重新生成后重试。'), { code: 'INVALID_DOWNLOAD_URL' });
    }
    const result = await new Promise((resolve, reject) => {
      if (typeof host.downloadFile !== 'function') {
        reject(Object.assign(new Error('当前版本暂不支持文件下载'), { code: 'NOT_SUPPORTED' }));
        return;
      }
      const task = host.downloadFile({ url, timeout: 60000, success: resolve, fail: reject });
      if (typeof options.onProgressUpdate === 'function' && task && typeof task.onProgressUpdate === 'function') {
        task.onProgressUpdate(options.onProgressUpdate);
      }
    });
    if (result.statusCode !== 200) throw new Error('媒体下载失败，请重试');
    let extension = String(options.extension || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const isMediaExt = ['wav', 'mp3', 'm4a', 'aac', 'amr', 'ogg', 'mp4'].includes(extension);
    if (extension && extension !== 'gif' && !isMediaExt && typeof host.getImageInfo === 'function') {
      try {
        const info = await invoke('getImageInfo', { src: result.tempFilePath });
        const detectedExtension = String(info.type || '').toLowerCase();
        if (['gif', 'png', 'jpg', 'jpeg', 'webp'].includes(detectedExtension)) extension = detectedExtension;
      } catch {
        // 某些端无法识别 GIF 的临时文件，继续使用页面给出的预期扩展名。
      }
    }
    const userDataPath = host.env?.USER_DATA_PATH;
    const fileManager = host.getFileSystemManager?.();
    const rawTemp = String(result.tempFilePath || '');
    if (extension === 'gif' && /\.gif$/i.test(rawTemp)) return rawTemp;
    if (extension && new RegExp(`\\.${extension}$`, 'i').test(rawTemp)) return rawTemp;
    if (extension !== 'gif' && !isMediaExt && /\.(png|jpg|jpeg|gif|mp4)$/i.test(rawTemp)) {
      return rawTemp;
    }
    if (!extension || !userDataPath || !fileManager?.copyFile) return result.tempFilePath;
    const target = `${userDataPath}/yanmiao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    await new Promise((resolve, reject) => fileManager.copyFile({
      srcPath: result.tempFilePath,
      destPath: target,
      success: resolve,
      fail: reject
    }));
    return target;
  },
  getFileSize: (path) => new Promise((resolve, reject) => host.getFileSystemManager().stat({ path, success: r => resolve(r.stats.size), fail: reject })),
  createSelectorQuery: () => host.createSelectorQuery(),
  createMapContext: (id, ctx) => typeof host.createMapContext === 'function' ? host.createMapContext(id, ctx) : null,
  createVideoContext: (id) => typeof host.createVideoContext === 'function' ? host.createVideoContext(id) : null,
  createInnerAudioContext: () => typeof host.createInnerAudioContext === 'function' ? host.createInnerAudioContext() : null,
  setInnerAudioOption: (options = {}) => {
    if (typeof host.setInnerAudioOption !== 'function') return Promise.resolve();
    return new Promise((resolve) => {
      try {
        host.setInnerAudioOption({
          ...options,
          success: () => resolve(),
          fail: () => resolve()
        });
      } catch {
        resolve();
      }
    });
  },
  getSystemInfoSync: () => host.getSystemInfoSync(),
  chooseLocation: () => invoke('chooseLocation', {}),
  chooseAddress: () => invoke('chooseAddress', {}),
  getClipboardData: () => invoke('getClipboardData', {}).then((res) => (res && res.data) || ''),
  setClipboardData: (data) => invoke('setClipboardData', { data: String(data || '') }),
  isCancel: (error) => /cancel/i.test(error && (error.errMsg || error.message) || '')
});
