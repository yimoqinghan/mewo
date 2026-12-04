const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

const PAW_MARKER_ICON = asset('trace-snaps/encounter-meow-icon.png');
const PAW_LOADING_ICON = asset('design-webp/ui/stray-cat-trace-marker-generated.png');

// 进程级缓存：避免每次进页面重复下载近 1MB 的标记图标，也实现二次进入秒开
let cachedMarkerIconLocal = '';
let cachedPawLoadingLocal = '';
let cachedTracesSnapshot = null;

const QUICK_COMMENTS = [
  '我也遇见过它！',
  '太可爱了想撸',
  '已投喂小鱼干 🐟',
  '下次去这里打卡'
];

const SNAP_MOODS = [
  { key: 'sun', label: '晒太阳' },
  { key: 'patrol', label: '街头巡逻' },
  { key: 'bump', label: '拦路碰瓷' },
  { key: 'eat', label: '干饭中' },
  { key: 'rub', label: '蹭裤脚' },
  { key: 'cool', label: '高冷路过' },
  { key: 'shop', label: '镇店营业' },
  { key: 'view', label: '看风景' }
];

function pad(value) {
  return String(value).padStart(2, '0');
}

function formatCommentTime(ts) {
  const diff = Math.max(0, Date.now() - Number(ts || 0));
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min}分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}小时前`;
  const day = Math.floor(hr / 24);
  return `${day}天前`;
}

function formatSnapDate(timestamp) {
  const date = new Date(timestamp || Date.now());
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const md = `${date.getMonth() + 1}月${date.getDate()}日`;
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return sameYear ? `${md} ${hm}` : `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

function blurCoordinate(value) {
  return Number((Math.round(Number(value) * 1000) / 1000).toFixed(3));
}

function normalizeCity(raw) {
  return String(raw || '').trim().replace(/市$/, '');
}

function normalizePickedCity(regionArr = []) {
  const [prov = '', city = ''] = Array.isArray(regionArr) ? regionArr : [];
  const raw = (!city || city === '市辖区' || city === '县' || city === '自治区直辖县级行政区划') ? prov : city;
  return String(raw || '').replace(/(省|市|特别行政区|自治区)$/, '').trim() || '全部';
}

function parseCityFromAddress(address, fallbackCity) {
  const raw = String(address || '');
  const m = raw.match(/(北京|上海|天津|重庆)市?|([^省自治区]+?市)/);
  if (m) return normalizeCity(m[1] || m[2] || '');
  return normalizeCity(fallbackCity || '');
}

function parseDistrictFromAddress(address, city) {
  const raw = String(address || '');
  const m = raw.match(/([^市县省]+?(?:区|县))/);
  if (m && m[1]) return m[1];
  return city ? `${city}市区` : '附近片区';
}

function formatRecord(record) {
  const city = normalizeCity(record.city || (String(record.locationLabel || '').includes('·') ? String(record.locationLabel).split('·')[0] : ''));
  const district = String(record.district || '').trim() || (city ? `${city}市区` : '附近片区');
  const spotName = String(record.spotName || '').trim() || String(record.locationLabel || '街头偶遇').replace(/^[^·]+·\s*/, '');
  const isMine = Boolean(record.isMine);
  const photos = Array.isArray(record.photos) && record.photos.length
    ? record.photos.filter(Boolean)
    : (record.mediaPath ? [record.mediaPath] : []);
  const safeCoverIdx = Math.min(Math.max(0, Number(record.coverIndex || 0)), Math.max(0, photos.length - 1));
  const coverPhoto = photos[safeCoverIdx] || record.mediaPath || PAW_MARKER_ICON;
  const comments = (Array.isArray(record.comments) ? record.comments : []).map((c) => ({
    ...c,
    authorAvatar: c.authorAvatar || PAW_MARKER_ICON,
    timeLabel: formatCommentTime(c.createdAt)
  }));

  return {
    ...record,
    isMine,
    photos,
    photoAssetIds: Array.isArray(record.photoAssetIds) ? record.photoAssetIds : [],
    coverIndex: safeCoverIdx,
    photoCount: photos.length,
    mediaPath: coverPhoto,
    thumbUrl: record.mediaType === 'video' ? PAW_MARKER_ICON : coverPhoto,
    authorName: record.authorName || '言喵星探',
    authorAvatar: record.authorAvatar || PAW_MARKER_ICON,
    city,
    district,
    spotName,
    displayDate: formatSnapDate(record.recordedAt),
    behaviorLabel: record.behavior || '街头偶遇',
    locationLabel: record.locationLabel || (city ? `${city} · ${spotName}` : spotName),
    nickname: String(record.nickname || '').slice(0, 20),
    comments,
    commentCount: comments.length
  };
}

function formatRankItem(item) {
  if (!item) return null;
  return {
    ...item,
    avatar: item.avatar || PAW_MARKER_ICON,
    name: item.name || '言喵星探',
    city: item.city || '西安',
    score: Number(item.score || 0),
    snaps: Number(item.snaps || 0),
    weekSnaps: Number(item.weekSnaps || 0),
    cities: Number(item.cities || 0),
    barPct: Number(item.barPct || 8)
  };
}

/**
 * 智能分层聚合（喵爪聚合 -> 照片缩略图）：
 * - scale < 10：按城市聚合成「纯喵爪 + 数量」图钉（不冗余显示城市名）
 * - 10 <= scale < 11.5 且视口内超过 12 只：按片区聚合成「纯喵爪 + 数量」图钉
 * - scale >= 11.5（或城市内数量 <= 12 时点一下直接到达）：展示拍立得照片缩略图定位
 */
function buildLayeredMarkers(records, scale, bounds, pawIconPath) {
  if (!records.length) {
    return { level: 'cluster', markers: [], visibleRecords: [], clusterMap: {} };
  }

  if (scale < 10) {
    const cityGroups = new Map();
    records.forEach((item) => {
      const key = item.city || '其他';
      if (!cityGroups.has(key)) cityGroups.set(key, []);
      cityGroups.get(key).push(item);
    });
    const markers = [];
    const clusterMap = {};
    let id = 1;
    cityGroups.forEach((list, city) => {
      const lat = list.reduce((s, r) => s + Number(r.latitude), 0) / list.length;
      const lng = list.reduce((s, r) => s + Number(r.longitude), 0) / list.length;
      const markerId = id++;
      clusterMap[markerId] = list;
      markers.push({
        id: markerId,
        clusterLevel: 'city',
        clusterCity: city,
        clusterCount: list.length,
        pawIcon: pawIconPath,
        latitude: Number(lat.toFixed(4)),
        longitude: Number(lng.toFixed(4)),
        iconPath: pawIconPath,
        width: 10,
        height: 10,
        alpha: 0.01,
        anchor: { x: 0.5, y: 0.5 },
        customCallout: { anchorX: 0, anchorY: 0, display: 'ALWAYS' }
      });
    });
    return { level: 'cluster', markers, visibleRecords: records, clusterMap };
  }

  let scoped = records;
  if (bounds && bounds.northeast && bounds.southwest) {
    const latPad = Math.max(0.06, (bounds.northeast.latitude - bounds.southwest.latitude) * 0.28);
    const lngPad = Math.max(0.06, (bounds.northeast.longitude - bounds.southwest.longitude) * 0.28);
    const inView = records.filter((item) => (
      Number(item.latitude) >= bounds.southwest.latitude - latPad &&
      Number(item.latitude) <= bounds.northeast.latitude + latPad &&
      Number(item.longitude) >= bounds.southwest.longitude - lngPad &&
      Number(item.longitude) <= bounds.northeast.longitude + lngPad
    ));
    if (inView.length > 0) scoped = inView;
  }

  if (scale < 11.5 && scoped.length > 12) {
    const distGroups = new Map();
    scoped.forEach((item) => {
      const key = `${item.city}|${item.district}`;
      if (!distGroups.has(key)) distGroups.set(key, []);
      distGroups.get(key).push(item);
    });
    const markers = [];
    const clusterMap = {};
    let id = 1;
    distGroups.forEach((list) => {
      const lat = list.reduce((s, r) => s + Number(r.latitude), 0) / list.length;
      const lng = list.reduce((s, r) => s + Number(r.longitude), 0) / list.length;
      const markerId = id++;
      clusterMap[markerId] = list;
      markers.push({
        id: markerId,
        clusterLevel: 'district',
        clusterCount: list.length,
        pawIcon: pawIconPath,
        latitude: Number(lat.toFixed(4)),
        longitude: Number(lng.toFixed(4)),
        iconPath: pawIconPath,
        width: 10,
        height: 10,
        alpha: 0.01,
        anchor: { x: 0.5, y: 0.5 },
        customCallout: { anchorX: 0, anchorY: 0, display: 'ALWAYS' }
      });
    });
    return { level: 'cluster', markers, visibleRecords: scoped, clusterMap };
  }

  const capped = scoped.slice(0, 30);
  const markers = capped.map((record, idx) => ({
    id: idx + 1,
    clusterLevel: 'photo',
    recordId: record.id,
    isMine: record.isMine,
    thumbUrl: record.thumbUrl,
    photoCount: record.photoCount,
    latitude: Number(record.latitude),
    longitude: Number(record.longitude),
    iconPath: pawIconPath,
    width: 12,
    height: 12,
    alpha: 0.01,
    anchor: { x: 0.5, y: 0.5 },
    customCallout: { anchorX: 0, anchorY: -4, display: 'ALWAYS' }
  }));
  return { level: 'photo', markers, visibleRecords: capped, clusterMap: {} };
}

Page({
  data: {
    myName: '言喵星探',
    myAvatar: '',
    homeCity: '西安',
    viewScope: 'all', // 'all' 全服喵迹 | 'mine' 我的足迹
    allRecords: [],
    filteredRecords: [],
    visibleRecords: [],
    myTotalCount: 0,
    allTotalCount: 0,
    // 抽屉 1（喵迹图鉴）独立筛选状态，不影响地图主视图
    atlasScope: 'all',
    atlasCity: '全部',
    atlasRegionValue: ['陕西省', '西安市'],
    atlasRecords: [],
    atlasAllCount: 0,
    atlasMineCount: 0,
    isAtlasLoading: false,
    zoomLevel: 'cluster',
    zoomHint: '记录城市街角的每一次喵影相逢 · 点击图标放大',
    markers: [],
    polyline: [],
    markerIconPath: PAW_MARKER_ICON,
    pawLoadingIconPath: PAW_LOADING_ICON,
    mapCenter: { latitude: 34.232, longitude: 108.960 },
    mapScale: 5,
    hasLocation: false,
    myCoords: null,
    mapReady: false,
    isMapLoading: false,
    isLocating: false,
    isSubmitting: false,
    selectedRecordId: '',
    selectedRecord: null,
    detailSwiperIdx: 0,
    pinLoadedMap: {},
    // 抽屉 1：喵迹图鉴（与地图联动）
    showAtlasDrawer: false,
    // 抽屉 2：寻喵星探榜
    showRankModal: false,
    isRankLoading: false,
    rankTab: 'all',
    rankPodium: [],
    rankOthers: [],
    myRankItem: null,
    // 抽屉 3：多图随手街拍快编
    showSnapComposer: false,
    snapMoods: SNAP_MOODS,
    draftPhotos: [],
    draftCoverIndex: 0,
    draftMood: '晒太阳',
    draftNickname: '',
    draftSpotName: '',
    draftAddress: '',
    draftCity: '',
    draftDistrict: '',
    draftCoords: null,
    draftNote: '',
    // 快捷改昵称 & 偶遇评论
    showNicknameEditor: false,
    nicknameInput: '',
    quickComments: QUICK_COMMENTS,
    commentInput: '',
    toastText: ''
  },

  onLoad() {
    this.mapCtx = adapter.createMapContext('traceMap', this);
    this._currentScale = 5;
    this._currentBounds = null;
    this._ignoreRegionUntil = 0;
    this._recordsReqSeq = 0;
    this._rankReqSeq = 0;
    this._clusterMap = {};
    this._skipNextShowReload = true;
    this.syncProfile();

    // 若已有进程内图标或数据缓存，首帧直接回填，减少等待与重绘
    const initPatch = {};
    if (cachedMarkerIconLocal) initPatch.markerIconPath = cachedMarkerIconLocal;
    if (cachedPawLoadingLocal) initPatch.pawLoadingIconPath = cachedPawLoadingLocal;
    if (Object.keys(initPatch).length) this.setData(initPatch);

    // 兜底超时，避免某些机型不触发 map bindupdated 导致蒙层常驻
    this._mapReadyTimer = setTimeout(() => {
      if (!this.data.mapReady) this.setData({ mapReady: true });
    }, 2200);

    if (Array.isArray(cachedTracesSnapshot) && cachedTracesSnapshot.length) {
      this.applyRecords(cachedTracesSnapshot);
    }

    this.loadRecords();
    this.preloadMarkerIcon();
    this.locate({ silent: true });
  },

  onMapUpdated() {
    if (!this.data.mapReady) {
      clearTimeout(this._mapReadyTimer);
      this.setData({ mapReady: true });
    }
  },

  onShow() {
    this.syncProfile();
    if (this._skipNextShowReload) {
      this._skipNextShowReload = false;
      return;
    }
    this.loadRecords();
    if (this.data.showRankModal) {
      this.refreshLeaderboard(this.data.rankTab);
    }
  },

  requireLogin() {
    if (api.isLoggedIn && api.isLoggedIn()) return true;
    this.showToast('请先登录后再操作');
    setTimeout(() => api.openLogin && api.openLogin(), 400);
    return false;
  },

  syncProfile() {
    const profile = storage.getUserProfile ? storage.getUserProfile() : {};
    this.setData({
      myName: profile?.nickname || '言喵星探',
      myAvatar: profile?.avatar || '',
      homeCity: normalizeCity(profile?.city) || '西安'
    });
  },

  async preloadMarkerIcon() {
    if (cachedMarkerIconLocal && cachedPawLoadingLocal) return;
    try {
      const [clusterLocal, pawLocal] = await Promise.all([
        cachedMarkerIconLocal
          ? Promise.resolve(cachedMarkerIconLocal)
          : adapter.downloadFile(PAW_MARKER_ICON, { extension: 'png' }).catch(() => ''),
        cachedPawLoadingLocal
          ? Promise.resolve(cachedPawLoadingLocal)
          : adapter.downloadFile(PAW_LOADING_ICON, { extension: 'png' }).catch(() => '')
      ]);
      const patch = {};
      if (clusterLocal) {
        cachedMarkerIconLocal = clusterLocal;
        patch.markerIconPath = clusterLocal;
      }
      if (pawLocal) {
        cachedPawLoadingLocal = pawLocal;
        patch.pawLoadingIconPath = pawLocal;
      }
      if (Object.keys(patch).length) {
        this.setData(patch);
      }
    } catch (error) {
      // 保留 CDN 地址
    }
  },

  applyRecords(allRecords, options = {}) {
    const myRecords = allRecords.filter((r) => r.isMine);
    const filteredRecords = this.data.viewScope === 'mine' ? myRecords : allRecords;
    const selectedRecord = this.data.selectedRecord
      ? (allRecords.find((r) => r.id === this.data.selectedRecord.id) || null)
      : null;

    this.setData({
      allRecords,
      filteredRecords,
      selectedRecord,
      allTotalCount: allRecords.length,
      myTotalCount: myRecords.length
    }, () => {
      if (options.initialFit) {
        this.fitAllCities();
      } else {
        this.renderMapLayer({ showLoading: false });
      }
      if (this.data.showAtlasDrawer) {
        this.loadAtlasRecords();
      }
    });
  },

  async loadRecords(options = {}) {
    const reqSeq = ++this._recordsReqSeq;
    try {
      const res = await api.listTraces({
        scope: 'all',
        limit: 150
      });
      if (reqSeq !== this._recordsReqSeq) return;
      const rawItems = Array.isArray(res?.items) ? res.items : [];
      const allRecords = rawItems
        .filter((r) => r && Number.isFinite(Number(r.latitude)) && Number.isFinite(Number(r.longitude)))
        .map((r) => formatRecord(r))
        .sort((a, b) => Number(b.recordedAt || 0) - Number(a.recordedAt || 0));

      cachedTracesSnapshot = allRecords;
      this.applyRecords(allRecords, options);
    } catch (error) {
      if (reqSeq !== this._recordsReqSeq) return;
      this.showToast(error?.message || '加载全服喵迹失败，请稍后重试');
    }
  },

  async loadAtlasRecords() {
    const reqSeq = (this._atlasReqSeq || 0) + 1;
    this._atlasReqSeq = reqSeq;
    const city = this.data.atlasCity && this.data.atlasCity !== '全部' ? this.data.atlasCity : '';
    const scope = this.data.atlasScope === 'mine' ? 'mine' : 'all';

    // 未选城市时可直接复用地图已拉取的完整服务端数据，选了具体城市时实时请求服务端按城市过滤
    if (!city && this.data.allRecords.length) {
      const allList = this.data.allRecords;
      const mineList = allList.filter((r) => r.isMine);
      this.setData({
        atlasAllCount: allList.length,
        atlasMineCount: mineList.length,
        atlasRecords: scope === 'mine' ? mineList : allList,
        isAtlasLoading: false
      });
      return;
    }

    this.setData({ isAtlasLoading: true });
    try {
      const res = await api.listTraces({ scope: 'all', city, limit: 150 });
      if (reqSeq !== this._atlasReqSeq) return;
      const allList = (Array.isArray(res?.items) ? res.items : [])
        .filter((r) => r && Number.isFinite(Number(r.latitude)) && Number.isFinite(Number(r.longitude)))
        .map((r) => formatRecord(r))
        .sort((a, b) => Number(b.recordedAt || 0) - Number(a.recordedAt || 0));
      const mineList = allList.filter((r) => r.isMine);
      this.setData({
        atlasAllCount: allList.length,
        atlasMineCount: mineList.length,
        atlasRecords: scope === 'mine' ? mineList : allList,
        isAtlasLoading: false
      });
    } catch (error) {
      if (reqSeq !== this._atlasReqSeq) return;
      this.setData({ isAtlasLoading: false });
      this.showToast(error?.message || '图鉴加载失败，请重试');
    }
  },

  switchAtlasScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!scope || scope === this.data.atlasScope) return;
    if (scope === 'mine' && !this.requireLogin()) return;
    this.setData({ atlasScope: scope }, () => this.loadAtlasRecords());
  },

  onAtlasCityChange(event) {
    const val = event?.detail?.value || [];
    const city = normalizePickedCity(val);
    this.setData({
      atlasRegionValue: val,
      atlasCity: city
    }, () => this.loadAtlasRecords());
  },

  resetAtlasCity() {
    if (this.data.atlasCity === '全部') return;
    this.setData({ atlasCity: '全部' }, () => this.loadAtlasRecords());
  },

  switchViewScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!scope || scope === this.data.viewScope) return;
    if (scope === 'mine' && !this.requireLogin()) return;
    const filteredRecords = scope === 'mine'
      ? this.data.allRecords.filter((r) => r.isMine)
      : this.data.allRecords;
    this.setData({
      viewScope: scope,
      filteredRecords,
      selectedRecordId: ''
    }, () => {
      this.renderMapLayer({ showLoading: true });
      this.showToast(scope === 'mine' ? `仅看我的足迹 · ${filteredRecords.length} 只` : `全服喵迹 · ${filteredRecords.length} 只`);
    });
  },

  renderMapLayer(options = {}) {
    const showLoading = options.showLoading !== false;
    const scale = Number(this._currentScale || this.data.mapScale || 5);
    const records = this.data.filteredRecords || [];

    const run = () => {
      const { level, markers, visibleRecords, clusterMap } = buildLayeredMarkers(
        records,
        scale,
        this._currentBounds,
        this.data.markerIconPath
      );
      this._clusterMap = clusterMap || {};

      let polyline = [];
      if (this.data.viewScope === 'mine' && markers.length >= 2 && level === 'cluster') {
        polyline = [{
          points: markers.map((m) => ({ latitude: m.latitude, longitude: m.longitude })),
          color: '#F66E9CAA',
          width: 3,
          dottedLine: true,
          arrowLine: true
        }];
      }

      const zoomHint = !records.length
        ? '暂无喵迹点位 · 点击底部相机拍下第一只街角小喵'
        : (level === 'cluster'
          ? '记录城市街角的每一次喵影相逢 · 点击图标放大'
          : `当前视野发现 ${visibleRecords.length} 只喵星人 · 点照片看详情与留言`);

      this.setData({
        zoomLevel: level,
        zoomHint,
        markers,
        polyline,
        visibleRecords,
        isMapLoading: false
      });
    };

    clearTimeout(this._layerTimer);
    if (showLoading) {
      this.setData({ isMapLoading: true });
      this._layerTimer = setTimeout(run, 140);
    } else {
      run();
    }
  },

  onRegionChange(event) {
    if (event?.type !== 'end') return;
    if (Date.now() < this._ignoreRegionUntil) return;
    if (!this.mapCtx) {
      this.renderMapLayer({ showLoading: true });
      return;
    }
    this.mapCtx.getScale({
      success: (scaleRes) => {
        const nextScale = Number(scaleRes?.scale || this._currentScale || 5);
        this._currentScale = nextScale;
        this.mapCtx.getRegion({
          success: (regionRes) => {
            this._currentBounds = regionRes || null;
            this.renderMapLayer({ showLoading: true });
          },
          fail: () => this.renderMapLayer({ showLoading: true })
        });
      },
      fail: () => this.renderMapLayer({ showLoading: true })
    });
  },

  zoomIn() {
    const cur = Number(this._currentScale || this.data.mapScale || 5);
    const next = cur < 11.5 ? 12.8 : Math.min(18, cur + 1.8);
    this._currentScale = next;
    this._ignoreRegionUntil = Date.now() + 650;
    this.setData({ mapScale: next }, () => this.renderMapLayer({ showLoading: true }));
  },

  zoomOut() {
    const cur = Number(this._currentScale || this.data.mapScale || 5);
    const next = cur >= 11.5 ? 5.5 : Math.max(4, cur - 1.5);
    this._currentScale = next;
    this._ignoreRegionUntil = Date.now() + 650;
    if (next < 10) this._currentBounds = null;
    this.setData({ mapScale: next }, () => this.renderMapLayer({ showLoading: true }));
  },

  fitAllCities() {
    this._currentScale = 5;
    this._currentBounds = null;
    this._ignoreRegionUntil = Date.now() + 650;
    this.setData({
      mapCenter: { latitude: 34.232, longitude: 108.960 },
      mapScale: 5
    }, () => this.renderMapLayer({ showLoading: false }));
  },

  onMarkerTap(event) {
    const markerId = Number(event?.detail?.markerId);
    const marker = (this.data.markers || []).find((m) => m.id === markerId);
    if (!marker) return;

    if (marker.clusterLevel === 'city' || marker.clusterLevel === 'district') {
      const list = (this._clusterMap && this._clusterMap[marker.id]) || [];
      const targetScale = marker.clusterLevel === 'city' && list.length > 12 ? 10.8 : 12.8;
      this._currentScale = targetScale;
      this._currentBounds = null;
      this._ignoreRegionUntil = Date.now() + 700;

      this.setData({
        mapCenter: { latitude: marker.latitude, longitude: marker.longitude },
        mapScale: targetScale
      }, () => {
        this.renderMapLayer({ showLoading: true });
        if (this.mapCtx && list.length >= 2 && targetScale >= 12) {
          try {
            this.mapCtx.includePoints({
              points: list.map((r) => ({ latitude: Number(r.latitude), longitude: Number(r.longitude) })),
              padding: [130, 70, 180, 70]
            });
          } catch (e) { /* 忽略 */ }
        }
      });
      return;
    }

    const record = this.data.allRecords.find((item) => item.id === marker.recordId);
    if (record) {
      this.setData({
        selectedRecordId: record.id,
        selectedRecord: record,
        detailSwiperIdx: record.coverIndex || 0,
        mapCenter: { latitude: Number(record.latitude), longitude: Number(record.longitude) }
      });
    }
  },

  async locate(options = {}) {
    const silent = Boolean(options.silent);
    if (this.data.isLocating) return;
    this.setData({ isLocating: true });
    try {
      const location = await adapter.getLocation({ type: 'gcj02' });
      const coords = { latitude: Number(location.latitude), longitude: Number(location.longitude) };
      this.setData({ hasLocation: true, myCoords: coords });
      if (!silent) {
        this._currentScale = 13.5;
        this._currentBounds = null;
        this._ignoreRegionUntil = Date.now() + 700;
        this.setData({ mapCenter: coords, mapScale: 13.5 }, () => this.renderMapLayer({ showLoading: true }));
        this.showToast('已定位到附近街拍视角');
      }
    } catch (error) {
      if (silent) return;
      const homeRecord = this.data.allRecords.find((r) => r.city === this.data.homeCity) || this.data.allRecords[0];
      if (homeRecord) {
        this._currentScale = 12.8;
        this._currentBounds = null;
        this._ignoreRegionUntil = Date.now() + 700;
        this.setData({
          mapCenter: { latitude: Number(homeRecord.latitude), longitude: Number(homeRecord.longitude) },
          mapScale: 12.8
        }, () => this.renderMapLayer({ showLoading: true }));
        this.showToast(`已切至「${this.data.homeCity}」附近街拍`);
      }
    } finally {
      this.setData({ isLocating: false });
    }
  },

  /* ==================== 喵迹图鉴（地图联动抽屉） ==================== */

  openAtlasDrawer() {
    this.setData({
      showAtlasDrawer: true,
      atlasScope: this.data.viewScope
    }, () => this.loadAtlasRecords());
  },

  closeAtlasDrawer() {
    this.setData({ showAtlasDrawer: false });
  },

  snapFromAtlas() {
    this.setData({ showAtlasDrawer: false });
    this.startSnap();
  },

  openRecordFromAtlas(event) {
    const recordId = event.currentTarget.dataset.id;
    const record = this.data.atlasRecords.find((item) => item.id === recordId)
      || this.data.allRecords.find((item) => item.id === recordId);
    if (!record) return;
    this._currentScale = 14.5;
    this._currentBounds = null;
    this._ignoreRegionUntil = Date.now() + 700;
    this.setData({
      showAtlasDrawer: false,
      selectedRecordId: record.id,
      selectedRecord: record,
      detailSwiperIdx: record.coverIndex || 0,
      mapCenter: { latitude: Number(record.latitude), longitude: Number(record.longitude) },
      mapScale: 14.5
    }, () => this.renderMapLayer({ showLoading: false }));
  },

  /* ==================== 寻喵星探榜（真实全服聚合） ==================== */

  openRankModal() {
    this.setData({ showRankModal: true });
    this.refreshLeaderboard(this.data.rankTab);
  },

  closeRankModal() {
    this.setData({ showRankModal: false });
  },

  switchRankTab(event) {
    const tab = event.currentTarget.dataset.tab;
    if (!tab || tab === this.data.rankTab) return;
    this.refreshLeaderboard(tab);
  },

  async refreshLeaderboard(tabKey = 'all') {
    const reqSeq = ++this._rankReqSeq;
    this.setData({ rankTab: tabKey, isRankLoading: true });
    try {
      const res = await api.getTraceLeaderboard({
        tab: tabKey,
        city: this.data.homeCity,
        limit: 50
      });
      if (reqSeq !== this._rankReqSeq) return;
      const podium = (Array.isArray(res?.podium) ? res.podium : []).map(formatRankItem);
      const others = (Array.isArray(res?.others) ? res.others : []).map(formatRankItem);
      const myRankItem = formatRankItem(res?.myRankItem || null);
      this.setData({
        rankTab: tabKey,
        rankPodium: podium,
        rankOthers: others,
        myRankItem,
        isRankLoading: false
      });
    } catch (error) {
      if (reqSeq !== this._rankReqSeq) return;
      this.setData({ isRankLoading: false });
      this.showToast(error?.message || '星探榜加载失败，请稍后重试');
    }
  },

  snapFromRank() {
    this.setData({ showRankModal: false });
    this.startSnap();
  },

  /* ==================== 多图随手街拍 + 自选地图标记封面 ==================== */

  async startSnap() {
    if (!this.requireLogin()) return;
    const result = await adapter.showActionSheet([
      '现场拍一张（可连拍多张）',
      '从相册多选街拍照片'
    ]).catch(() => null);
    if (!result) return;
    if (result.tapIndex === 0) return this.pickSnapImages('camera', 1, true);
    if (result.tapIndex === 1) return this.pickSnapImages('album', 9, true);
  },

  async pickSnapImages(sourceType, count, isNewComposer) {
    try {
      const files = adapter.chooseImages
        ? await adapter.chooseImages([sourceType], count)
        : [await adapter.chooseImage([sourceType])];
      const valid = (Array.isArray(files) ? files : [files]).filter(Boolean);
      if (!valid.length) return;

      if (isNewComposer) {
        if (!this.data.hasLocation && !this.data.isLocating) this.locate({ silent: true });
        this.setData({
          showSnapComposer: true,
          draftPhotos: valid.slice(0, 9),
          draftCoverIndex: 0,
          draftMood: '晒太阳',
          draftNickname: '',
          draftSpotName: '',
          draftAddress: '',
          draftCity: '',
          draftDistrict: '',
          draftCoords: null,
          draftNote: ''
        });
      } else {
        const merged = [...this.data.draftPhotos, ...valid].slice(0, 9);
        this.setData({ draftPhotos: merged });
      }
    } catch (error) {
      if (!adapter.isCancel(error)) this.showToast('未获取到照片，请重试');
    }
  },

  async addMoreDraftPhotos() {
    const remain = Math.max(0, 9 - this.data.draftPhotos.length);
    if (remain <= 0) {
      this.showToast('每只喵最多添加 9 张街拍照片');
      return;
    }
    const result = await adapter.showActionSheet(['继续拍一张', '从相册补充']).catch(() => null);
    if (!result) return;
    if (result.tapIndex === 0) return this.pickSnapImages('camera', 1, false);
    if (result.tapIndex === 1) return this.pickSnapImages('album', remain, false);
  },

  selectDraftCover(event) {
    const idx = Number(event.currentTarget.dataset.index);
    if (Number.isFinite(idx) && idx >= 0 && idx < this.data.draftPhotos.length) {
      this.setData({ draftCoverIndex: idx });
      this.showToast('已设为地图标记封面');
    }
  },

  removeDraftPhoto(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const next = this.data.draftPhotos.filter((_, i) => i !== idx);
    if (!next.length) {
      this.setData({ showSnapComposer: false, draftPhotos: [], draftCoverIndex: 0 });
      return;
    }
    const nextCover = Math.min(this.data.draftCoverIndex, next.length - 1);
    this.setData({ draftPhotos: next, draftCoverIndex: nextCover });
  },

  closeSnapComposer() {
    if (this.data.isSubmitting) return;
    this.setData({ showSnapComposer: false });
  },

  selectDraftMood(event) {
    const mood = event.currentTarget.dataset.label;
    if (mood) this.setData({ draftMood: mood });
  },

  onDraftInput(event) {
    const field = event.currentTarget.dataset.field;
    if (field) this.setData({ [field]: event.detail.value || '' });
  },

  async chooseSnapLocation() {
    try {
      const res = await adapter.chooseLocation();
      if (!res || !Number.isFinite(Number(res.latitude)) || !Number.isFinite(Number(res.longitude))) return;
      const city = parseCityFromAddress(res.address, this.data.homeCity);
      const district = parseDistrictFromAddress(res.address, city);
      const spotName = String(res.name || res.address || '').trim() || '街头偶遇点';
      this.setData({
        draftSpotName: spotName,
        draftAddress: String(res.address || '').trim(),
        draftCity: city,
        draftDistrict: district,
        draftCoords: {
          latitude: Number(res.latitude),
          longitude: Number(res.longitude)
        }
      });
    } catch (error) {
      if (adapter.isCancel(error)) return;
      const modal = await adapter.showModal({
        title: '需要位置权限',
        content: '开启位置权限后，才能在地图上精准标记偶遇地点。',
        confirmText: '去开启',
        cancelText: '取消'
      }).catch(() => null);
      if (modal?.confirm) adapter.openSetting().catch(() => {});
    }
  },

  async uploadSnapPhoto(path) {
    if (/^https?:\/\//i.test(path)) {
      const tempPath = await adapter.downloadFile(path);
      return api.uploadImage(tempPath, 'input');
    }
    return api.uploadImage(path, 'input');
  },

  async saveSnapRecord() {
    if (!this.requireLogin() || this.data.isSubmitting) return;
    const photos = this.data.draftPhotos || [];
    if (!photos.length) return;
    if (!this.data.draftCoords) {
      this.showToast('请先在地图上选择偶遇位置');
      this.chooseSnapLocation();
      return;
    }

    this.setData({ isSubmitting: true });
    adapter.showLoading && adapter.showLoading('正在上传街拍照片...');
    try {
      const photoAssetIds = [];
      for (const path of photos.slice(0, 9)) {
        const assetId = await this.uploadSnapPhoto(path);
        if (assetId) photoAssetIds.push(assetId);
      }
      if (!photoAssetIds.length) {
        throw new Error('照片上传失败，请重试');
      }

      const coords = this.data.draftCoords;
      const city = this.data.draftCity || this.data.homeCity || '西安';
      const district = this.data.draftDistrict || `${city}市区`;
      const spotName = String(this.data.draftSpotName || '').trim() || '街头偶遇点';
      const nickname = String(this.data.draftNickname || '').trim().slice(0, 20);
      const note = String(this.data.draftNote || '').trim().slice(0, 80);
      const coverIndex = Math.min(Math.max(0, this.data.draftCoverIndex), photoAssetIds.length - 1);

      const res = await api.createTrace({
        city,
        district,
        spotName,
        locationLabel: `${city} · ${spotName}`,
        latitude: blurCoordinate(coords.latitude),
        longitude: blurCoordinate(coords.longitude),
        photoAssetIds,
        coverIndex,
        nickname,
        behavior: this.data.draftMood || '晒太阳',
        note,
        visibility: 'public'
      });

      const created = res?.item ? formatRecord(res.item) : null;
      this._currentScale = 14.5;
      this._currentBounds = null;
      this._ignoreRegionUntil = Date.now() + 700;
      this.setData({
        showSnapComposer: false,
        selectedRecordId: created?.id || '',
        mapCenter: {
          latitude: created?.latitude ?? blurCoordinate(coords.latitude),
          longitude: created?.longitude ?? blurCoordinate(coords.longitude)
        },
        mapScale: 14.5
      });
      await this.loadRecords();
      if (this.data.showRankModal) {
        this.refreshLeaderboard(this.data.rankTab);
      }
      this.showToast(`已钉在地图上（${photoAssetIds.length}张）· 星探榜 +1`);
    } catch (error) {
      this.showToast(error?.message || '发布失败，请稍后重试');
    } finally {
      adapter.hideLoading && adapter.hideLoading();
      this.setData({ isSubmitting: false });
    }
  },

  /* ==================== 明信片多图浏览、切换封面与补拍 ==================== */

  onDetailSwiperChange(event) {
    this.setData({ detailSwiperIdx: Number(event?.detail?.current || 0) });
  },

  jumpDetailPhoto(event) {
    const idx = Number(event.currentTarget.dataset.index);
    if (Number.isFinite(idx)) this.setData({ detailSwiperIdx: idx });
  },

  async setCurrentPhotoAsMapCover() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine || !this.requireLogin()) return;
    const idx = this.data.detailSwiperIdx;
    if (idx === record.coverIndex) return;
    try {
      const res = await api.updateTrace(record.id, { coverIndex: idx });
      if (res?.item) {
        this.setData({ selectedRecord: formatRecord(res.item) });
      }
      await this.loadRecords();
      this.showToast('已更新为地图标记封面');
    } catch (error) {
      this.showToast(error?.message || '更新封面失败');
    }
  },

  async appendPhotosToRecord() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine || !this.requireLogin()) return;
    const existingIds = Array.isArray(record.photoAssetIds) ? record.photoAssetIds : [];
    const remain = Math.max(0, 9 - existingIds.length);
    if (remain <= 0) {
      this.showToast('最多保存 9 张街拍照片');
      return;
    }
    const result = await adapter.showActionSheet(['再拍一张', '从相册补充']).catch(() => null);
    if (!result) return;
    try {
      const sourceType = result.tapIndex === 0 ? 'camera' : 'album';
      const files = adapter.chooseImages
        ? await adapter.chooseImages([sourceType], result.tapIndex === 0 ? 1 : remain)
        : [await adapter.chooseImage([sourceType])];
      const valid = (Array.isArray(files) ? files : [files]).filter(Boolean);
      if (!valid.length) return;

      adapter.showLoading && adapter.showLoading('正在上传照片...');
      const newIds = [];
      for (const path of valid.slice(0, remain)) {
        const assetId = await this.uploadSnapPhoto(path);
        if (assetId) newIds.push(assetId);
      }
      if (!newIds.length) throw new Error('上传失败，请重试');

      const mergedIds = [...existingIds, ...newIds].slice(0, 9);
      const res = await api.updateTrace(record.id, { photoAssetIds: mergedIds });
      if (res?.item) {
        const formatted = formatRecord(res.item);
        this.setData({
          selectedRecord: formatted,
          detailSwiperIdx: Math.max(0, formatted.photos.length - 1)
        });
      }
      await this.loadRecords();
      this.showToast(`已补充 ${newIds.length} 张照片`);
    } catch (error) {
      if (!adapter.isCancel(error)) this.showToast(error?.message || '补充照片失败');
    } finally {
      adapter.hideLoading && adapter.hideLoading();
    }
  },

  focusSelectedOnMap() {
    const record = this.data.selectedRecord;
    if (!record) return;
    this._currentScale = 15.5;
    this._currentBounds = null;
    this._ignoreRegionUntil = Date.now() + 700;
    this.setData({
      selectedRecord: null,
      showNicknameEditor: false,
      mapCenter: { latitude: Number(record.latitude), longitude: Number(record.longitude) },
      mapScale: 15.5
    }, () => this.renderMapLayer({ showLoading: false }));
    this.showToast(`已聚焦「${record.spotName}」`);
  },

  closeDetail() {
    this.setData({ selectedRecord: null, showNicknameEditor: false, commentInput: '' });
  },

  onCommentInput(event) {
    this.setData({ commentInput: String(event.detail.value || '').slice(0, 80) });
  },

  pickQuickComment(event) {
    const text = event.currentTarget.dataset.text || '';
    if (!text) return;
    this.setData({ commentInput: text }, () => this.submitComment());
  },

  async submitComment() {
    if (!this.requireLogin()) return;
    const record = this.data.selectedRecord;
    const content = String(this.data.commentInput || '').trim();
    if (!record || !content) {
      this.showToast('写一句偶遇留言再发送吧');
      return;
    }
    try {
      await api.createTraceComment(record.id, content);
      this.setData({ commentInput: '' });
      await this.loadRecords();
      this.showToast('留言已发布');
    } catch (error) {
      this.showToast(error?.message || '发送留言失败');
    }
  },

  previewRecordMedia() {
    const record = this.data.selectedRecord;
    if (!record?.photos?.length) return;
    const current = record.photos[this.data.detailSwiperIdx] || record.photos[0];
    adapter.previewImage(current, record.photos).catch(() => {});
  },

  openNicknameEditor() {
    if (!this.data.selectedRecord?.isMine) return;
    this.setData({
      showNicknameEditor: true,
      nicknameInput: this.data.selectedRecord?.nickname || ''
    });
  },

  closeNicknameEditor() {
    this.setData({ showNicknameEditor: false });
  },

  onNicknameInput(event) {
    this.setData({ nicknameInput: String(event.detail.value || '').slice(0, 20) });
  },

  async saveNickname() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine || !this.requireLogin()) return;
    const nickname = String(this.data.nicknameInput || '').trim().slice(0, 20);
    try {
      const res = await api.updateTrace(record.id, { nickname });
      if (res?.item) {
        this.setData({ selectedRecord: formatRecord(res.item), showNicknameEditor: false });
      } else {
        this.setData({ showNicknameEditor: false });
      }
      await this.loadRecords();
      this.showToast(nickname ? `已记住「${nickname}」` : '已清除昵称');
    } catch (error) {
      this.showToast(error?.message || '保存昵称失败');
    }
  },

  async deleteRecord() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine || !this.requireLogin()) return;
    const result = await adapter.showModal({
      title: '移除这条喵迹？',
      content: '移除后，这张照片坐标会从地图上消失。',
      confirmText: '移除',
      cancelText: '保留'
    }).catch(() => null);
    if (!result?.confirm) return;
    try {
      await api.deleteTrace(record.id);
      this.setData({ selectedRecord: null, selectedRecordId: '', showNicknameEditor: false });
      await this.loadRecords();
      if (this.data.showRankModal) {
        this.refreshLeaderboard(this.data.rankTab);
      }
      this.showToast('已移除这条喵迹');
    } catch (error) {
      this.showToast(error?.message || '移除失败');
    }
  },

  onPinImgLoad(event) {
    const id = event?.currentTarget?.dataset?.id;
    if (!id || this.data.pinLoadedMap[id]) return;
    this.setData({ [`pinLoadedMap.${id}`]: true });
  },

  stopTap() {},

  showToast(text) {
    clearTimeout(this.toastTimer);
    this.setData({ toastText: text });
    this.toastTimer = setTimeout(() => this.setData({ toastText: '' }), 2200);
  },

  onUnload() {
    clearTimeout(this.toastTimer);
    clearTimeout(this._layerTimer);
    clearTimeout(this._mapReadyTimer);
  }
});
