const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const sound = require('../../../utils/sound');
const { asset } = require('../../../utils/assets');
const { getActiveCats } = require('../../../utils/cat-archive');

const VISITED_KEY = 'yanmiao_guide_visited_stations';
const ONBOARD_KEY = 'yanmiao_onboard_v2_done';

function buildStations() {
  return [
    {
      id: 'cats',
      step: '01',
      theme: 'blue',
      title: '小喵档案室',
      subtitle: '多猫管理 · 3D 换装 · 真实生活照',
      image: asset('design-webp/cat-home-cool-stand.webp'),
      desc: '为家里的每一只主子建立专属身份：生成 3D 立体立牌并随时换装，记录性格、前世今生与按月归档的真实生活照，还能生成高颜值猫咪名片分享给好友。',
      highlights: ['多猫自由切换', '3D 立牌换装', '按月生活照相册', '专属名片分享'],
      cta: '去看看我的猫',
      url: '/subpackages/profile/cats/cats'
    },
    {
      id: 'create',
      step: '02',
      theme: 'pink',
      title: 'AI 喵作工坊',
      subtitle: '创意大片 · 异形贴纸 · 动图 GIF · 喵视频',
      image: asset('submodule-icons-v2/create-camera.webp'),
      desc: '上传一张主子照片，一键解锁 AI 创意大片、透明底异形贴纸、循环动图 GIF、带配文的聊天表情包和沉浸竖屏喵视频。所有作品默认私密珍藏，满意再一键发广场。',
      highlights: ['创意大片', '透明异形贴纸', '循环 GIF/表情', '默认私密保护'],
      cta: '开始 AI 创作',
      url: '/subpackages/creation/create/create'
    },
    {
      id: 'companion',
      step: '03',
      theme: 'amber',
      title: '陪伴与懂它',
      subtitle: '人猫对话 · 猫语翻译 · 喵大仙 · 养护工具',
      image: asset('submodule-icons-v2/presence-chat.webp'),
      desc: '基于猫咪专属猫格与前世今生和它聊天撒娇；用「猫语翻译」拍视频/录音读懂它的情绪；每日找「喵大仙」求一签，还有疫苗、驱虫、记账等贴心养护工具箱。',
      highlights: ['拟人化聊天', '猫语翻译', '喵大仙每日一签', '养护日历与账本'],
      cta: '和主子聊两句',
      url: '/subpackages/companion/chat/chat'
    },
    {
      id: 'planet',
      step: '04',
      theme: 'violet',
      title: '喵星球 & 亲密关系',
      subtitle: '左右滑交友 · 3D 护照卡 · 缔结喵友羁绊',
      image: asset('directory/meow-planet-blackcat.png'),
      desc: '点首页悬浮旋转的黑猫星球出发！像探探一样左滑跳过、右滑表达好感，查看每只小喵的 3D 护照卡与真实生活照，还能与有缘小喵绑定情侣、闺蜜或干饭搭子关系。',
      highlights: ['左右滑邂逅同城喵', '3D 护照卡', '一键送出好感', '情侣/搭子羁绊'],
      cta: '出发去喵星球',
      url: '/subpackages/community/cat-directory/cat-directory'
    },
    {
      id: 'plaza',
      step: '05',
      theme: 'sky',
      title: '喵广场 & 亲测好物',
      subtitle: '萌宠瀑布流 · 铲屎官好物避坑 · 关注互动',
      image: asset('submodule-icons-v2/create-comic.webp'),
      desc: '刷全服铲屎官晒出的 AI 大片与萌宠日常，在「好物」频道看真实猫粮、猫砂与玩具的无限回购/谨慎避坑点评；支持点赞、收藏、关注与一键分发。',
      highlights: ['双列高清瀑布流', '亲测好物安利/避坑', '点赞收藏关注', '支持动图预览'],
      cta: '去逛喵广场',
      url: '/subpackages/community/plaza/plaza'
    },
    {
      id: 'adoption',
      step: '06',
      theme: 'rose',
      title: '互助公告 & 爱心领养闭环',
      subtitle: '同城互助 · 领养诚意卡 · 双向确认发全服喜报',
      image: asset('design-webp/cat-menu-perched.webp'),
      desc: '需要同城寄养、约玩或寻猫可发「喵互助公告」；在「爱心领养」区分自养喵与流浪喵，通过隐私诚意卡选定有缘人，双方线下确认交接后颁发电子纪念证书并向全服发送暖心喜报！',
      highlights: ['自养喵/流浪喵区分', '私密领养诚意卡', '双向确认颁证书', '全服喜报送祝福'],
      cta: '去爱心领养看看',
      url: '/subpackages/companion/adoption/adoption'
    }
  ];
}

const TIPS = [
  { icon: '🔒', title: '隐私默认保护', desc: '你的猫咪照片、档案与 AI 作品默认仅自己可见，主动点击「发到广场」或分享才会公开。' },
  { icon: '🎬', title: '视频流手势', desc: '竖屏喵视频支持上滑切换（已预加载下一条实现秒播）、双击屏幕爆爱心、单击暂停。' },
  { icon: '🔊', title: '苹果风点击音效', desc: '在「我的」页可随时开关界面点击音效，开启后自动遵循手机侧边静音键。' },
  { icon: '💬', title: '统一消息中心', desc: '首页右上角「🔔 消息」汇总赞评互动、喵星球好感、互助留言与全服领养喜报，支持左滑删除。' }
];

function buildPlayGroups() {
  return [
    {
      key: 'create',
      title: '🎨 AI 创作宇宙',
      sub: '拍一张照片，解锁多种创意形态',
      items: [
        { key: 'camera', title: '喵喵相机', desc: '滤镜美颜实拍，存相册或直达创作', icon: asset('submodule-icons-v2/create-camera.webp'), url: '/subpackages/creation/capture/capture?target=create' },
        { key: 'ai', title: 'AI 喵画', desc: '波普贴纸/绘本/水墨等多元画风', icon: asset('submodule-icons-v2/create-comic.webp'), url: '/subpackages/creation/create/create' },
        { key: 'emoji', title: '表情动图', desc: '循环动图与聊天配文表情', icon: asset('submodule-icons-v2/create-emoji.webp'), url: '/subpackages/creation/special-create/special-create?type=gif' },
        { key: 'video-create', title: 'AI 喵影', desc: '照片一键生成 5 秒电影短片', icon: asset('submodule-icons-v2/create-ai-video.webp'), url: '/subpackages/creation/special-create/special-create?type=gif&video=1' },
        { key: 'video', title: '沉浸喵视频', desc: '上滑刷全服热门喵视频流', icon: asset('submodule-icons-v2/create-video.webp'), url: '/subpackages/creation/video-feed/video-feed' },
        { key: 'works', title: '喵作集', desc: '私密管理作品与一键发广场', icon: asset('submodule-icons-v2/create-works.webp'), url: '/subpackages/creation/works/works' }
      ]
    },
    {
      key: 'care',
      title: '🐾 陪伴与养猫工具',
      sub: '懂它情绪，守护健康成长每一天',
      items: [
        { key: 'cats', title: '猫咪档案室', desc: '多猫 3D 换装与生活照相册', icon: asset('design-webp/cat-home-cool-stand.webp'), url: '/subpackages/profile/cats/cats' },
        { key: 'chat', title: '和喵聊聊', desc: '基于专属猫格拟人对话', icon: asset('submodule-icons-v2/presence-chat.webp'), url: '/subpackages/companion/chat/chat' },
        { key: 'translator', title: '猫咪翻译', desc: '拍视频/录音读懂它的情绪', icon: asset('submodule-icons-v2/content-cat-translator.webp'), url: '/subpackages/companion/cat-translator/cat-translator' },
        { key: 'calendar', title: '喵日历', desc: '疫苗/驱虫/洗护日程提醒', icon: asset('submodule-icons-v2/presence-calendar.webp'), url: '/subpackages/companion/calendar/calendar' },
        { key: 'ledger', title: '喵记账', desc: '养猫月度开销分类账本', icon: asset('care-tools-v2/expense.webp'), url: '/subpackages/companion/cat-ledger/cat-ledger' },
        { key: 'care', title: '健康记录', desc: '疫苗/体重/吃药/体型评估', icon: asset('care-tools-v2/vaccine.webp'), url: '/subpackages/companion/care-tool/care-tool?tool=vaccine' }
      ]
    },
    {
      key: 'community',
      title: '🪐 社区与交友',
      sub: '同城遇有缘喵，互助与爱心传递',
      items: [
        { key: 'planet', title: '喵星球', desc: '左右滑交友 + 3D 护照卡', icon: asset('directory/meow-planet-blackcat.png'), url: '/subpackages/community/cat-directory/cat-directory' },
        { key: 'plaza', title: '喵广场 & 好物', desc: '萌宠瀑布流与亲测好物避坑', icon: asset('submodule-icons-v2/create-works.webp'), url: '/subpackages/community/plaza/plaza' },
        { key: 'bonds', title: '亲密关系', desc: '绑定情侣/闺蜜/干饭搭子', icon: asset('submodule-icons-v2/presence-chat.webp'), url: '/subpackages/community/bonds/bonds' },
        { key: 'notices', title: '喵互助公告', desc: '同城寄养、约玩与寻猫悬赏', icon: asset('submodule-icons-v2/play-shop.webp'), url: '/subpackages/community/notices/notices' },
        { key: 'adoption', title: '爱心领养闭环', desc: '诚意卡 + 双向确认颁证书', icon: asset('design-webp/cat-menu-perched.webp'), url: '/subpackages/companion/adoption/adoption' }
      ]
    },
    {
      key: 'fun',
      title: '🔮 趣味与福利',
      sub: '每天来言喵的小确幸',
      items: [
        { key: 'fortune', title: '喵大仙求签', desc: '每日运势与猫咪吉签', icon: asset('submodule-icons-v2/play-fortune.webp'), url: '/subpackages/companion/fortune/fortune' },
        { key: 'blessing', title: '赛博祈福', desc: '电子木鱼为小喵攒福气', icon: asset('design-webp/ui/cyber-blessing/wood-fish-generated.png'), url: '/subpackages/companion/cyber-blessing/cyber-blessing' },
        { key: 'trace', title: '喵迹地图', desc: '记录身边偶遇的小流浪喵', icon: asset('design-webp/ui/stray-cat-trace-marker-generated.png'), url: '/subpackages/companion/trace-map/trace-map' },
        { key: 'welfare', title: '每日福利', desc: '签到领喵币解锁更多玩法', icon: asset('welfare/cat-coin.webp'), url: '/subpackages/profile/welfare/welfare' },
        { key: 'messages', title: '统一消息中心', desc: '赞评/好感/互助与领养喜报', icon: asset('design-webp/official-logo.webp'), url: '/subpackages/community/messages/messages' }
      ]
    }
  ];
}

Page({
  data: {
    stations: [],
    playGroups: buildPlayGroups(),
    tips: TIPS,
    unlockedCount: 0,
    totalCount: 6,
    progressPercent: 0,
    heroLogo: asset('design-webp/official-logo.webp')
  },

  onShow() {
    this.refreshProgress();
  },

  refreshProgress() {
    const visited = new Set(Array.isArray(adapter.storageGet(VISITED_KEY, [])) ? adapter.storageGet(VISITED_KEY, []) : []);
    const cats = getActiveCats(storage.getCats() || []);
    const works = storage.getWorks ? (storage.getWorks() || []) : [];
    if (cats.length > 0) visited.add('cats');
    if (works.length > 0) visited.add('create');

    const stations = buildStations().map((s) => ({
      ...s,
      unlocked: visited.has(s.id)
    }));
    const unlockedCount = stations.filter((s) => s.unlocked).length;
    const progressPercent = Math.round((unlockedCount / stations.length) * 100);
    this.setData({ stations, unlockedCount, totalCount: stations.length, progressPercent });
  },

  markVisited(id) {
    const prev = Array.isArray(adapter.storageGet(VISITED_KEY, [])) ? adapter.storageGet(VISITED_KEY, []) : [];
    if (!prev.includes(id)) {
      adapter.storageSet(VISITED_KEY, [...prev, id]);
    }
  },

  onStationTap(event) {
    const id = event.currentTarget.dataset.id;
    const url = event.currentTarget.dataset.url;
    if (!url) return;
    sound.tap();
    if (id) this.markVisited(id);
    adapter.navigateTo(url).catch(() => adapter.redirectTo(url).catch(() => {}));
  },

  replayOnboarding() {
    sound.soft();
    adapter.storageSet('yanmiao_onboard_force_replay', true);
    adapter.showToast('返回首页即可重看聚光灯引导');
    setTimeout(() => {
      adapter.reLaunch('/pages/index/index').catch(() => {});
    }, 450);
  },

  onPlayItemTap(event) {
    const url = event.currentTarget.dataset.url;
    if (!url) return;
    sound.tap();
    adapter.navigateTo(url).catch(() => adapter.redirectTo(url).catch(() => {}));
  }
});
