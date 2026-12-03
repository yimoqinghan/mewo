const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const { asset } = require('../../../utils/assets');

const PAW_MARKER_ICON = asset('trace-snaps/encounter-meow-icon.png');
const PAW_LOADING_ICON = asset('design-webp/ui/stray-cat-trace-marker-generated.png');
const COMMENTS_STORAGE_KEY = 'ym_trace_comments';

const QUICK_COMMENTS = [
  '我也遇见过它！',
  '太可爱了想撸',
  '已投喂小鱼干 🐟',
  '下次去这里打卡'
];

function buildDefaultCommentsMap() {
  const now = Date.now();
  const snap = (name) => asset(`trace-snaps/${name}`);
  return {
    'snap-xa-qj-1': [
      { id: 'cm-1', authorName: '阿橘镜头', authorAvatar: snap('orange-bench-2.jpg'), content: '上周去曲江池也撸到它了！超亲人还会翻肚皮', createdAt: now - 45 * 60000 },
      { id: 'cm-2', authorName: '长安猫探长', authorAvatar: snap('black-wall-1.jpg'), content: '这只大橘我带过猫条，感觉比上个月又圆了一圈哈哈', createdAt: now - 3 * HOUR }
    ],
    'snap-xa-zl-1': [
      { id: 'cm-3', authorName: '街角胶片', authorAvatar: snap('tabby-alley-2.jpg'), content: '每次路过湘子庙都在青石台阶上巡逻，气场太帅了', createdAt: now - 6 * HOUR }
    ],
    'snap-sh-ja-1': [
      { id: 'cm-4', authorName: '梧桐追猫人', authorAvatar: snap('calico-cafe-1.jpg'), content: '安福路常驻明星！拍照特别配合看镜头', createdAt: now - 14 * HOUR }
    ],
    'snap-cd-yl-1': [
      { id: 'cm-5', authorName: '玉林茶客', authorAvatar: snap('ginger-teahouse-1.jpg'), content: '喝盖碗茶必摸这位团子，呼噜声超大', createdAt: now - 20 * HOUR }
    ]
  };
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

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function pad(value) {
  return String(value).padStart(2, '0');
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

/** 真实 AI 手机街拍质感的多图社区 + 本人示例数据（已同步至 static.missmeow.net/assets/trace-snaps/） */
function buildCommunityMockSnaps(myName) {
  const now = Date.now();
  const snap = (name) => asset(`trace-snaps/${name}`);
  return [
    // ---- 西安（同城多地标，含多图街拍） ----
    {
      id: 'snap-xa-qj-1',
      isMine: true,
      authorName: myName,
      authorAvatar: snap('orange-bench-1.jpg'),
      city: '西安',
      district: '曲江片区',
      spotName: '曲江池南岸石凳',
      latitude: 34.205,
      longitude: 108.983,
      mediaType: 'image',
      photos: [snap('orange-bench-1.jpg'), snap('orange-bench-2.jpg')],
      coverIndex: 0,
      nickname: '曲江大橘',
      behavior: '晒太阳',
      note: '午后在湖边石凳上摊成橘色大饼，一挠下巴直接翻肚皮打呼噜。',
      recordedAt: now - 2 * HOUR
    },
    {
      id: 'snap-xa-zl-1',
      isMine: true,
      authorName: myName,
      authorAvatar: snap('tabby-alley-1.jpg'),
      city: '西安',
      district: '钟楼书院门',
      spotName: '湘子庙青石台阶',
      latitude: 34.254,
      longitude: 108.947,
      mediaType: 'image',
      photos: [snap('tabby-alley-1.jpg'), snap('tabby-alley-2.jpg')],
      coverIndex: 0,
      nickname: '钟楼狸花警长',
      behavior: '街头巡逻',
      note: '蹲在老巷青石台阶上审视每个路人，伸了个大懒腰才肯让摸。',
      recordedAt: now - 1 * DAY
    },
    {
      id: 'snap-xa-zl-2',
      isMine: false,
      authorName: '街角胶片',
      authorAvatar: snap('tabby-alley-2.jpg'),
      city: '西安',
      district: '钟楼书院门',
      spotName: '书院门老书店门口',
      latitude: 34.252,
      longitude: 108.955,
      mediaType: 'image',
      photos: [snap('tabby-alley-2.jpg'), snap('orange-bench-2.jpg')],
      coverIndex: 0,
      nickname: '书院门小奶牛',
      behavior: '镇店营业',
      note: '守在木门和绿植盆栽旁边，脚步一慢就喵喵叫着贴过来。',
      recordedAt: now - 2 * DAY
    },
    {
      id: 'snap-xa-yt-1',
      isMine: true,
      authorName: myName,
      authorAvatar: snap('black-wall-1.jpg'),
      city: '西安',
      district: '大雁塔片区',
      spotName: '大慈恩寺红墙竹影',
      latitude: 34.219,
      longitude: 108.964,
      mediaType: 'image',
      photos: [snap('black-wall-1.jpg')],
      coverIndex: 0,
      nickname: '雁塔黑煤球',
      behavior: '高冷路过',
      note: '夕阳下红墙翠竹配金眼睛，抓拍完这张就轻巧跳进竹林了。',
      recordedAt: now - 4 * DAY
    },
    {
      id: 'snap-xa-qj-2',
      isMine: false,
      authorName: '阿橘镜头',
      authorAvatar: snap('calico-cafe-1.jpg'),
      city: '西安',
      district: '曲江片区',
      spotName: '曲江书城外街',
      latitude: 34.212,
      longitude: 108.973,
      mediaType: 'image',
      photos: [snap('calico-cafe-1.jpg'), snap('orange-bench-2.jpg')],
      coverIndex: 0,
      nickname: '书城三花妹妹',
      behavior: '拦路碰瓷',
      note: '见人就倒地滚一圈，标准碰瓷选手。',
      recordedAt: now - 5 * DAY
    },

    // ---- 上海 ----
    {
      id: 'snap-sh-ja-1',
      isMine: true,
      authorName: myName,
      authorAvatar: snap('calico-cafe-1.jpg'),
      city: '上海',
      district: '静安安福路',
      spotName: '安福路咖啡馆窗台',
      latitude: 31.213,
      longitude: 121.441,
      mediaType: 'image',
      photos: [snap('calico-cafe-1.jpg'), snap('ginger-teahouse-1.jpg')],
      coverIndex: 0,
      nickname: '安福路三花店长',
      behavior: '镇店营业',
      note: '趴在梧桐树影下的木窗台看街拍，镜头贴脸都淡定得很。',
      recordedAt: now - 7 * DAY
    },
    {
      id: 'snap-sh-xh-1',
      isMine: false,
      authorName: '梧桐追猫人',
      authorAvatar: snap('ragdoll-hutong-1.jpg'),
      city: '上海',
      district: '徐汇武康路',
      spotName: '武康路老洋房矮墙',
      latitude: 31.206,
      longitude: 121.436,
      mediaType: 'image',
      photos: [snap('ragdoll-hutong-1.jpg')],
      coverIndex: 0,
      nickname: '武康小仙女',
      behavior: '看风景',
      note: '老洋房门口晒太阳，路过的人都在排队悄悄拍照。',
      recordedAt: now - 9 * DAY
    },

    // ---- 成都 ----
    {
      id: 'snap-cd-yl-1',
      isMine: false,
      authorName: '玉林茶客',
      authorAvatar: snap('ginger-teahouse-1.jpg'),
      city: '成都',
      district: '武侯玉林',
      spotName: '玉林西路竹椅茶馆',
      latitude: 30.631,
      longitude: 104.058,
      mediaType: 'image',
      photos: [snap('ginger-teahouse-1.jpg'), snap('orange-bench-1.jpg')],
      coverIndex: 0,
      nickname: '玉林橘白团子',
      behavior: '晒太阳',
      note: '蜷在老竹椅上打呼噜，成都慢生活代言喵。',
      recordedAt: now - 11 * DAY
    },
    {
      id: 'snap-cd-tg-1',
      isMine: false,
      authorName: '街角胶片',
      authorAvatar: snap('blue-westlake-1.jpg'),
      city: '成都',
      district: '锦江太古里',
      spotName: '大慈寺红墙下',
      latitude: 30.654,
      longitude: 104.084,
      mediaType: 'image',
      photos: [snap('blue-westlake-1.jpg')],
      coverIndex: 0,
      nickname: '大慈寺蓝胖',
      behavior: '街头巡逻',
      note: '圆脸大眼配灰毛，路过就被它稳稳拿捏。',
      recordedAt: now - 13 * DAY
    },

    // ---- 杭州 ----
    {
      id: 'snap-hz-bs-1',
      isMine: false,
      authorName: '西湖慢门',
      authorAvatar: snap('blue-westlake-1.jpg'),
      city: '杭州',
      district: '西湖北山街',
      spotName: '北山街梧桐湖岸',
      latitude: 30.264,
      longitude: 120.146,
      mediaType: 'image',
      photos: [snap('blue-westlake-1.jpg'), snap('black-wall-1.jpg')],
      coverIndex: 0,
      nickname: '北山街蓝胖子',
      behavior: '看风景',
      note: '坐在湖岸梧桐树下看游船，松弛感拉满。',
      recordedAt: now - 15 * DAY
    },

    // ---- 北京 ----
    {
      id: 'snap-bj-wd-1',
      isMine: false,
      authorName: '胡同巡逻官',
      authorAvatar: snap('ragdoll-hutong-1.jpg'),
      city: '北京',
      district: '东城五道营',
      spotName: '五道营胡同杂货铺',
      latitude: 39.948,
      longitude: 116.416,
      mediaType: 'image',
      photos: [snap('ragdoll-hutong-1.jpg'), snap('tabby-alley-1.jpg')],
      coverIndex: 0,
      nickname: '五道营小布偶',
      behavior: '蹭裤脚',
      note: '胡同杂货铺门口的镇店小仙女，尾巴毛蓬松得像云朵。',
      recordedAt: now - 19 * DAY
    }
  ];
}

function resolveScoutTitle(snaps, cities, isMe) {
  if (snaps >= 5) return '全城寻喵天花板';
  if (cities >= 2) return '跨城街拍星探';
  if (snaps >= 2) return '街角常驻星探';
  return isMe ? '新锐街头星探' : '偶遇记录者';
}

/** 严格基于地图当前真实数据 allRecords 实时聚合「寻喵星探榜」，与地图点位 100% 一致 */
function buildLeaderboard(allRecords, tabKey, myName, myAvatar, myCity) {
  const now = Date.now();
  const weekCutoff = now - 7 * DAY;
  const targetCity = normalizeCity(myCity) || '西安';

  const scopedRecords = tabKey === 'local'
    ? (allRecords || []).filter((item) => item.city === targetCity)
    : (allRecords || []);

  const bucket = new Map();
  scopedRecords.forEach((rec) => {
    const key = rec.isMine ? 'me' : `u:${rec.authorName || '言喵星探'}`;
    if (!bucket.has(key)) {
      bucket.set(key, {
        id: key,
        isMe: Boolean(rec.isMine),
        name: rec.isMine ? (myName || '我') : (rec.authorName || '言喵星探'),
        avatar: rec.isMine ? (myAvatar || rec.thumbUrl) : (rec.authorAvatar || rec.thumbUrl),
        cityCounts: new Map(),
        citiesSet: new Set(),
        snaps: 0,
        weekSnaps: 0,
        latestAt: 0
      });
    }
    const entry = bucket.get(key);
    entry.snaps += 1;
    if (Number(rec.recordedAt || 0) >= weekCutoff) entry.weekSnaps += 1;
    if (rec.city) {
      entry.citiesSet.add(rec.city);
      entry.cityCounts.set(rec.city, (entry.cityCounts.get(rec.city) || 0) + 1);
    }
    if (Number(rec.recordedAt || 0) > entry.latestAt) {
      entry.latestAt = Number(rec.recordedAt || 0);
    }
  });

  if (!bucket.has('me')) {
    bucket.set('me', {
      id: 'me',
      isMe: true,
      name: myName || '我',
      avatar: myAvatar || PAW_MARKER_ICON,
      cityCounts: new Map([[targetCity, 1]]),
      citiesSet: new Set(),
      snaps: 0,
      weekSnaps: 0,
      latestAt: 0
    });
  }

  const metricKey = tabKey === 'week' ? 'weekSnaps' : 'snaps';
  const pool = [...bucket.values()].map((entry) => {
    let primaryCity = targetCity;
    let bestCount = -1;
    entry.cityCounts.forEach((cnt, c) => {
      if (cnt > bestCount) {
        bestCount = cnt;
        primaryCity = c;
      }
    });
    const cities = entry.citiesSet.size;
    return {
      id: entry.id,
      isMe: entry.isMe,
      name: entry.name,
      city: primaryCity,
      title: resolveScoutTitle(entry.snaps, cities, entry.isMe),
      avatar: entry.avatar || PAW_MARKER_ICON,
      snaps: entry.snaps,
      weekSnaps: entry.weekSnaps,
      cities,
      latestAt: entry.latestAt
    };
  });

  // 本周飙升仅展示近 7 天有活跃或本人的记录，按本周数量 -> 总数量 -> 最近时间排序
  const list = tabKey === 'week'
    ? pool.filter((item) => item.weekSnaps > 0 || item.isMe)
    : pool;

  list.sort((a, b) => (
    (b[metricKey] - a[metricKey]) ||
    (b.snaps - a.snaps) ||
    (b.cities - a.cities) ||
    (b.latestAt - a.latestAt)
  ));

  const maxVal = Math.max(1, list[0]?.[metricKey] || 1);
  const ranked = list.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    score: item[metricKey],
    barPct: item[metricKey] > 0 ? Math.max(16, Math.round((item[metricKey] / maxVal) * 100)) : 8
  }));

  return {
    podium: ranked.slice(0, 3),
    others: ranked.slice(3),
    myRankItem: ranked.find((item) => item.isMe) || null
  };
}

function formatRecord(record, myName) {
  const city = normalizeCity(record.city || (String(record.locationLabel || '').includes('·') ? String(record.locationLabel).split('·')[0] : ''));
  const district = String(record.district || '').trim() || (city ? `${city}市区` : '附近片区');
  const spotName = String(record.spotName || '').trim() || String(record.locationLabel || '街头偶遇').replace(/^[^·]+·\s*/, '');
  const isMine = record.isMine !== false;
  const photos = Array.isArray(record.photos) && record.photos.length
    ? record.photos.filter(Boolean)
    : (record.mediaPath ? [record.mediaPath] : []);
  const safeCoverIdx = Math.min(Math.max(0, Number(record.coverIndex || 0)), Math.max(0, photos.length - 1));
  const coverPhoto = photos[safeCoverIdx] || record.mediaPath || PAW_MARKER_ICON;

  return {
    ...record,
    isMine,
    photos,
    coverIndex: safeCoverIdx,
    photoCount: photos.length,
    mediaPath: coverPhoto,
    thumbUrl: record.mediaType === 'video' ? PAW_MARKER_ICON : coverPhoto,
    authorName: record.authorName || (isMine ? myName : '言喵街拍友'),
    authorAvatar: record.authorAvatar || coverPhoto,
    city,
    district,
    spotName,
    displayDate: formatSnapDate(record.recordedAt),
    behaviorLabel: record.behavior || '街头偶遇',
    locationLabel: record.locationLabel || (city ? `${city} · ${spotName}` : spotName),
    nickname: String(record.nickname || '').slice(0, 20)
  };
}

/**
 * 智能分层聚合（喵爪聚合 -> 照片缩略图）：
 * - scale < 10：按城市聚合成「纯喵爪 + 数量」图钉（不冗余显示城市名）
 * - 10 <= scale < 11.5 且视口内超过 12 只：按片区聚合成「纯喵爪 + 数量」图钉
 * - scale >= 11.5（或城市内数量 <= 12 时点一下直接到达）：展示拍立得照片缩略图定位
 */
function buildLayeredMarkers(records, scale, bounds, pawIconPath) {
  if (scale < 10) {
    const cityGroups = new Map();
    records.forEach((item) => {
      const key = item.city || '其他';
      if (!cityGroups.has(key)) cityGroups.set(key, []);
      cityGroups.get(key).push(item);
    });
    const markers = [];
    let id = 1;
    cityGroups.forEach((list, city) => {
      const lat = list.reduce((s, r) => s + Number(r.latitude), 0) / list.length;
      const lng = list.reduce((s, r) => s + Number(r.longitude), 0) / list.length;
      markers.push({
        id: id++,
        clusterLevel: 'city',
        clusterCity: city,
        clusterCount: list.length,
        clusterRecords: list,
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
    return { level: 'cluster', markers, visibleRecords: records };
  }

  // 视口裁剪，防止大流量时卡顿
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

  // 仅当超密集（> 12 只）且未放大到街道级时，才显示片区喵爪聚合
  if (scale < 11.5 && scoped.length > 12) {
    const distGroups = new Map();
    scoped.forEach((item) => {
      const key = `${item.city}|${item.district}`;
      if (!distGroups.has(key)) distGroups.set(key, []);
      distGroups.get(key).push(item);
    });
    const markers = [];
    let id = 1;
    distGroups.forEach((list) => {
      const lat = list.reduce((s, r) => s + Number(r.latitude), 0) / list.length;
      const lng = list.reduce((s, r) => s + Number(r.longitude), 0) / list.length;
      markers.push({
        id: id++,
        clusterLevel: 'district',
        clusterCount: list.length,
        clusterRecords: list,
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
    return { level: 'cluster', markers, visibleRecords: scoped };
  }

  // 街拍照片缩略图层（单屏上限 30 只，丝滑流畅）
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
  return { level: 'photo', markers, visibleRecords: capped };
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
    zoomLevel: 'cluster', // 'cluster' | 'photo'
    zoomHint: '点击喵爪气泡，一键放大看街拍照片',
    markers: [],
    polyline: [],
    markerIconPath: PAW_MARKER_ICON,
    pawLoadingIconPath: PAW_LOADING_ICON,
    mapCenter: { latitude: 34.232, longitude: 108.960 },
    mapScale: 5,
    hasLocation: false,
    myCoords: null,
    isMapLoading: false,
    isLocating: false,
    selectedRecordId: '',
    selectedRecord: null,
    detailSwiperIdx: 0,
    pinLoadedMap: {},
    // 抽屉 1：喵迹图鉴（与地图联动）
    showAtlasDrawer: false,
    // 抽屉 2：寻喵星探榜
    showRankModal: false,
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
    this.syncProfile();
    this.preloadMarkerIcon();
    this.loadRecords({ initialFit: true });
    this.locate({ silent: true });
  },

  onShow() {
    this.syncProfile();
    this.loadRecords();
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
    try {
      const [clusterLocal, pawLocal] = await Promise.all([
        adapter.downloadFile(PAW_MARKER_ICON, { extension: 'png' }).catch(() => ''),
        adapter.downloadFile(PAW_LOADING_ICON, { extension: 'png' }).catch(() => '')
      ]);
      const patch = {};
      if (clusterLocal) patch.markerIconPath = clusterLocal;
      if (pawLocal) patch.pawLoadingIconPath = pawLocal;
      if (Object.keys(patch).length) {
        this.setData(patch);
        this.renderMapLayer({ showLoading: false });
      }
    } catch (error) {
      // 保留 CDN 地址
    }
  },

  loadRecords(options = {}) {
    const myName = this.data.myName || '言喵星探';
    const userSaved = (storage.getTraceRecords() || [])
      .filter((r) => r && !String(r.id || '').startsWith('mock-snap-') && Number.isFinite(Number(r.latitude)) && Number.isFinite(Number(r.longitude)))
      .map((r) => formatRecord({ ...r, isMine: true }, myName));

    // 用户编辑过 mock 记录的补丁（如修改封面或补拍）也可通过同 id 覆盖
    const savedIdSet = new Set(userSaved.map((r) => r.id));
    const communityMocks = buildCommunityMockSnaps(myName)
      .filter((r) => !savedIdSet.has(r.id))
      .map((r) => formatRecord(r, myName));

    const commentStore = adapter.storageGet(COMMENTS_STORAGE_KEY, {}) || {};
    const defaultCommentsMap = buildDefaultCommentsMap();

    const allRecords = [...userSaved, ...communityMocks]
      .sort((a, b) => Number(b.recordedAt || 0) - Number(a.recordedAt || 0))
      .map((item) => {
        const savedList = Array.isArray(commentStore[item.id]) ? commentStore[item.id] : [];
        const baseList = Array.isArray(defaultCommentsMap[item.id]) ? defaultCommentsMap[item.id] : [];
        const comments = [...savedList, ...baseList].map((c) => ({
          ...c,
          timeLabel: formatCommentTime(c.createdAt)
        }));
        return { ...item, comments, commentCount: comments.length };
      });

    const myRecords = allRecords.filter((r) => r.isMine);
    const filteredRecords = this.data.viewScope === 'mine' ? myRecords : allRecords;
    const selectedRecord = this.data.selectedRecord
      ? (allRecords.find((r) => r.id === this.data.selectedRecord.id) || this.data.selectedRecord)
      : null;

    this.setData({
      allRecords,
      filteredRecords,
      selectedRecord,
      allTotalCount: allRecords.length,
      myTotalCount: myRecords.length
    }, () => {
      this.renderMapLayer({ showLoading: false });
      if (options.initialFit) {
        this.fitAllCities();
      }
    });
  },

  switchViewScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!scope || scope === this.data.viewScope) return;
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
      const { level, markers, visibleRecords } = buildLayeredMarkers(
        records,
        scale,
        this._currentBounds,
        this.data.markerIconPath
      );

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

      const zoomHint = level === 'cluster'
        ? `记录城市街角的每一次喵影相逢 · 点击图标放大`
        : `当前视野发现 ${visibleRecords.length} 只喵星人 · 点照片看详情与留言`;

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

  /** 点击喵爪聚合：一键直达街拍照片层级（无需反复点多次！） */
  onMarkerTap(event) {
    const markerId = Number(event?.detail?.markerId);
    const marker = (this.data.markers || []).find((m) => m.id === markerId);
    if (!marker) return;

    if (marker.clusterLevel === 'city' || marker.clusterLevel === 'district') {
      const list = marker.clusterRecords || [];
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
    this.setData({ showAtlasDrawer: true });
  },

  closeAtlasDrawer() {
    this.setData({ showAtlasDrawer: false });
  },

  openRecordFromAtlas(event) {
    const recordId = event.currentTarget.dataset.id;
    const record = this.data.allRecords.find((item) => item.id === recordId);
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

  /* ==================== 寻喵星探榜 ==================== */

  openRankModal() {
    this.refreshLeaderboard(this.data.rankTab);
    this.setData({ showRankModal: true });
  },

  closeRankModal() {
    this.setData({ showRankModal: false });
  },

  switchRankTab(event) {
    const tab = event.currentTarget.dataset.tab;
    if (!tab || tab === this.data.rankTab) return;
    this.refreshLeaderboard(tab);
  },

  refreshLeaderboard(tabKey = 'all') {
    const { podium, others, myRankItem } = buildLeaderboard(
      this.data.allRecords,
      tabKey,
      this.data.myName,
      this.data.myAvatar,
      this.data.homeCity
    );
    this.setData({ rankTab: tabKey, rankPodium: podium, rankOthers: others, myRankItem });
  },

  snapFromRank() {
    this.setData({ showRankModal: false });
    this.startSnap();
  },

  /* ==================== 多图随手街拍 + 自选地图标记封面 ==================== */

  async startSnap() {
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

  saveSnapRecord() {
    const photos = this.data.draftPhotos || [];
    if (!photos.length) return;
    if (!this.data.draftCoords) {
      this.showToast('请先在地图上选择偶遇位置');
      this.chooseSnapLocation();
      return;
    }
    const coords = this.data.draftCoords;
    const city = this.data.draftCity || this.data.homeCity || '西安';
    const district = this.data.draftDistrict || `${city}市区`;
    const spotName = String(this.data.draftSpotName || '').trim() || '街头偶遇点';
    const nickname = String(this.data.draftNickname || '').trim().slice(0, 20);
    const note = String(this.data.draftNote || '').trim().slice(0, 80);
    const now = Date.now();
    const coverIndex = Math.min(Math.max(0, this.data.draftCoverIndex), photos.length - 1);

    const record = {
      id: `trace-${now}-${Math.random().toString(36).slice(2, 8)}`,
      isMine: true,
      authorName: this.data.myName,
      authorAvatar: this.data.myAvatar,
      city,
      district,
      spotName,
      locationLabel: `${city} · ${spotName}`,
      latitude: blurCoordinate(coords.latitude),
      longitude: blurCoordinate(coords.longitude),
      mediaType: 'image',
      photos,
      coverIndex,
      mediaPath: photos[coverIndex],
      nickname,
      behavior: this.data.draftMood || '晒太阳',
      note,
      visibility: 'public',
      recordedAt: now,
      createdAt: now
    };

    const existing = (storage.getTraceRecords() || []).filter((r) => !String(r?.id || '').startsWith('mock-snap-'));
    storage.saveTraceRecords([record, ...existing].slice(0, 200));

    this._currentScale = 14.5;
    this._currentBounds = null;
    this._ignoreRegionUntil = Date.now() + 700;
    this.setData({
      showSnapComposer: false,
      selectedRecordId: record.id,
      mapCenter: { latitude: record.latitude, longitude: record.longitude },
      mapScale: 14.5
    });
    this.loadRecords();
    this.showToast(`已钉在地图上（${photos.length}张）· 星探榜 +1`);
  },

  /* ==================== 明信片多图浏览、切换封面与补拍 ==================== */

  onDetailSwiperChange(event) {
    this.setData({ detailSwiperIdx: Number(event?.detail?.current || 0) });
  },

  jumpDetailPhoto(event) {
    const idx = Number(event.currentTarget.dataset.index);
    if (Number.isFinite(idx)) this.setData({ detailSwiperIdx: idx });
  },

  persistRecordPatch(record, patch) {
    const merged = { ...record, ...patch };
    const existing = (storage.getTraceRecords() || []).filter((r) => r.id !== record.id && !String(r?.id || '').startsWith('mock-snap-'));
    storage.saveTraceRecords([merged, ...existing].slice(0, 200));
    const formatted = formatRecord(merged, this.data.myName);
    this.setData({ selectedRecord: formatted });
    this.loadRecords();
  },

  setCurrentPhotoAsMapCover() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine) return;
    const idx = this.data.detailSwiperIdx;
    if (idx === record.coverIndex) return;
    this.persistRecordPatch(record, { coverIndex: idx, mediaPath: record.photos[idx] });
    this.showToast('已更新为地图标记封面');
  },

  async appendPhotosToRecord() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine) return;
    const remain = Math.max(0, 9 - (record.photos?.length || 0));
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
      const nextPhotos = [...(record.photos || []), ...valid].slice(0, 9);
      this.persistRecordPatch(record, { photos: nextPhotos });
      this.setData({ detailSwiperIdx: nextPhotos.length - 1 });
      this.showToast(`已补充 ${valid.length} 张照片`);
    } catch (error) {
      if (!adapter.isCancel(error)) this.showToast('未获取到照片，请重试');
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

  submitComment() {
    const record = this.data.selectedRecord;
    const content = String(this.data.commentInput || '').trim();
    if (!record || !content) {
      this.showToast('写一句偶遇留言再发送吧');
      return;
    }
    const store = adapter.storageGet(COMMENTS_STORAGE_KEY, {}) || {};
    const prev = Array.isArray(store[record.id]) ? store[record.id] : [];
    const nextComment = {
      id: `cm-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isMine: true,
      authorName: this.data.myName || '言喵星探',
      authorAvatar: this.data.myAvatar || PAW_MARKER_ICON,
      content,
      createdAt: Date.now()
    };
    store[record.id] = [nextComment, ...prev].slice(0, 60);
    adapter.storageSet(COMMENTS_STORAGE_KEY, store);
    this.setData({ commentInput: '' });
    this.loadRecords();
    this.showToast('留言已发布');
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

  saveNickname() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine) return;
    const nickname = String(this.data.nicknameInput || '').trim().slice(0, 20);
    this.persistRecordPatch(record, { nickname });
    this.setData({ showNicknameEditor: false });
    this.showToast(nickname ? `已记住「${nickname}」` : '已清除昵称');
  },

  async deleteRecord() {
    const record = this.data.selectedRecord;
    if (!record || !record.isMine) return;
    const result = await adapter.showModal({
      title: '移除这条喵迹？',
      content: '移除后，这张照片坐标会从地图上消失。',
      confirmText: '移除',
      cancelText: '保留'
    }).catch(() => null);
    if (!result?.confirm) return;
    storage.saveTraceRecords((storage.getTraceRecords() || []).filter((item) => item.id !== record.id));
    this.setData({ selectedRecord: null, selectedRecordId: '', showNicknameEditor: false });
    this.loadRecords();
    this.showToast('已移除这条喵迹');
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
  }
});
