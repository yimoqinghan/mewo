const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');
const { getActiveCats } = require('../../../utils/cat-archive');

const HISTORY_KEY = 'ym_cat_translator_history';

const LIVE_CLUES = [
  '尾巴竖起', '呼噜噜', '踩奶中', '蹭来蹭去',
  '盯着饭碗', '飞机耳', '突然跑酷', '慢眨眼'
];

const QUICK_HUMAN_PHRASES = [
  '过来贴贴抱抱呀',
  '开饭饭啦，快过来！',
  '今天怎么这么乖呀',
  '不可以抓沙发哦',
  '我出门一会儿，乖乖等我'
];

function isServerCatId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function currentServerCatId() {
  const cats = getActiveCats(storage.getCats());
  const catId = storage.getCurrentCatId() || cats[0]?.id || '';
  return isServerCatId(catId) ? catId : '';
}

function buildSmartLocalResult({ catName = '小猫咪', kind = 'clues', clues = [], note = '' }) {
  const joined = `${clues.join(' ')} ${note}`;
  if (/饭|饿|碗|零食|罐头/.test(joined)) {
    return {
      source: 'local',
      quote: '喂喂，饭碗都快能照出我的脸啦，今天有没有加餐小罐头喵？',
      title: '撒娇催饭中',
      mood: '期待开饭',
      moodEmoji: '🥺',
      confidence: 91,
      summary: `${catName}正用执着的目光和动作提醒你到点开饭了，语气里带着撒娇和一点小委屈。`,
      signals: [
        { label: '核心线索', value: clues.join(' · ') || '围着饭碗打转并频频看你' },
        { label: '当前情绪', value: '充满期待、轻微催促，信赖感很高' },
        { label: '最想得到', value: '一份香喷喷的猫粮或奖励冻干' }
      ],
      suggestion: '先摸摸它的头回应它，再带它去饭碗边添一点粮或冻干，它会开心得尾巴直翘。',
      disclaimer: '本解读结合猫咪行为学趣味生成，不替代专业兽医诊断。'
    };
  }
  if (/飞机耳|哈气|炸毛|紧张/.test(joined)) {
    return {
      source: 'local',
      quote: '等等，那边刚才好像有动静！先别突然抱我，让我观察三秒钟！',
      title: '警觉观察中',
      mood: '略带紧张',
      moodEmoji: '🙀',
      confidence: 88,
      summary: `${catName}此刻对外界声音或动作保持戒备，正通过压低耳朵保护自己并评估环境安全。`,
      signals: [
        { label: '核心线索', value: clues.join(' · ') || '耳朵后压、身体微微紧绷' },
        { label: '当前情绪', value: '警惕防备，需要一点安全距离' },
        { label: '最想得到', value: '安静不被打扰的观察空间' }
      ],
      suggestion: '放慢动作不要直视它，轻声安抚并留出退路，等它耳朵回正后再温柔互动。',
      disclaimer: '本解读结合猫咪行为学趣味生成，不替代专业兽医诊断。'
    };
  }
  if (/跑酷|疯跑|抓/.test(joined)) {
    return {
      source: 'local',
      quote: '电量 100% 满格！快拿出逗猫棒陪我决战三百回合喵！',
      title: '精力爆棚求玩',
      mood: '兴奋亢奋',
      moodEmoji: '😼',
      confidence: 89,
      summary: `${catName}体内的狩猎小马达启动了，正在通过奔跑跳跃释放多余精力，顺便邀请你加入游戏。`,
      signals: [
        { label: '核心线索', value: clues.join(' · ') || '动作敏捷、眼神发亮锁定目标' },
        { label: '当前情绪', value: '极度兴奋，急需消耗体力' },
        { label: '最想得到', value: '10 分钟酣畅淋漓的逗猫棒追逐赛' }
      ],
      suggestion: '拿逗猫棒陪它玩 10 分钟模拟捕猎，最后让它“抓到”一次再给颗零食，晚上会睡得超香。',
      disclaimer: '本解读结合猫咪行为学趣味生成，不替代专业兽医诊断。'
    };
  }
  return {
    source: 'local',
    quote: kind === 'audio'
      ? '喵呜～快看我一眼嘛，我有件很重要的事想和你贴贴！'
      : '我正看着你呢，手里的事放一放，来摸摸我下巴和头顶吧～',
    title: '求贴贴撒娇中',
    mood: '开心粘人',
    moodEmoji: '😻',
    confidence: 86,
    summary: `结合「${clues.join('、') || (kind === 'audio' ? '轻柔叫声' : '放松观察')}」，${catName}此刻非常信任你，正主动发出亲近与互动的信号。`,
    signals: [
      { label: kind === 'audio' ? '声音特征' : '动作姿态', value: clues.join(' · ') || '姿态舒展，目光温柔追随你' },
      { label: '当前情绪', value: '放松安心、好感度满满' },
      { label: '最想得到', value: '你的轻声回应、摸头杀或温柔陪伴' }
    ],
    suggestion: '对着它缓慢眨眼 2 次，再伸出手背让它主动蹭你脸颊，顺势挠挠下巴。',
    disclaimer: '本解读结合猫咪行为学趣味生成，不替代专业兽医诊断。'
  };
}

function buildLocalCatSpeech(text, catName = '小猫咪') {
  const clean = String(text || '').trim();
  const isAsk = /[?？]$/.test(clean);
  return {
    source: 'local',
    text: isAsk ? '喵呜～？咪呀——喵？' : '喵呜～咕噜噜～咪呀！',
    toneGuide: isAsk ? '短促清亮两声 · 尾音轻轻上扬' : '声调轻柔偏高 · 尾音温柔拖长 2 秒',
    bodyAction: `蹲低身姿，对${catName}缓慢眨眼 2 次并伸出手背示意友好`,
    meaning: `已把「${clean || '想和你贴贴'}」转化为猫咪更容易感到安心与亲近的柔和语调。`,
    audioUrl: '',
    disclaimer: '猫咪对语调与肢体动作更敏感，配合温柔神态效果更好哦。'
  };
}

Page({
  data: {
    mode: 'cat-to-human', // cat-to-human | human-to-cat
    catName: '小猫咪',
    catAvatar: '',
    // 猫→人 状态
    mediaKind: '', // '' | 'image' | 'video' | 'audio'
    imagePath: '',
    videoPath: '',
    videoDuration: 0,
    audioPath: '',
    recordingMeow: false,
    clueOptions: LIVE_CLUES,
    selectedClues: [],
    selectedClueMap: {},
    sceneNote: '',
    status: 'idle', // idle | analyzing | success | error
    error: '',
    result: null,
    // 人→猫 状态
    quickPhrases: QUICK_HUMAN_PHRASES,
    humanText: '',
    recordingHuman: false,
    speechStatus: 'idle', // idle | creating | success | error
    speechError: '',
    speech: null,
    isPlaying: false,
    // 历史记录
    history: [],
    assets: {
      translator: asset('submodule-icons-v2/content-cat-translator.webp'),
      meowAudio: asset('cat-translator/meow-demo.wav'),
      fallbackCat: asset('design-webp/cat-home-cool-stand.webp')
    }
  },

  onLoad() {
    const cats = getActiveCats(storage.getCats());
    const currentId = storage.getCurrentCatId() || cats[0]?.id;
    const currentCat = cats.find((cat) => cat.id === currentId) || cats[0];
    const history = adapter.storageGet(HISTORY_KEY, []);
    this.setData({
      catName: currentCat?.name || '小猫咪',
      catAvatar: currentCat?.avatar3d || currentCat?.avatar || this.data.assets.fallbackCat,
      history: Array.isArray(history) ? history.slice(0, 6) : []
    });
  },

  switchMode(event) {
    const mode = event.currentTarget.dataset.mode === 'human-to-cat' ? 'human-to-cat' : 'cat-to-human';
    if (mode === this.data.mode) return;
    this.setData({ mode, error: '', speechError: '' });
  },

  toggleClue(event) {
    const clue = event.currentTarget.dataset.clue;
    if (!clue) return;
    const exists = Boolean(this.data.selectedClueMap[clue]);
    const nextList = exists
      ? this.data.selectedClues.filter((c) => c !== clue)
      : [...this.data.selectedClues, clue].slice(0, 4);
    const nextMap = {};
    nextList.forEach((c) => { nextMap[c] = true; });
    this.setData({ selectedClues: nextList, selectedClueMap: nextMap, error: '' });
  },

  onNoteInput(event) {
    this.setData({ sceneNote: String(event.detail?.value || '').slice(0, 80), error: '' });
  },

  async pickImage() {
    if (this.data.status === 'analyzing') return;
    try {
      const imagePath = await adapter.chooseImage(['camera', 'album']);
      if (!imagePath) return;
      this.setData({
        mediaKind: 'image',
        imagePath,
        videoPath: '',
        videoDuration: 0,
        audioPath: '',
        status: 'idle',
        result: null,
        error: ''
      });
    } catch (error) {
      if (!adapter.isCancel(error)) this.setData({ error: error.message || '照片读取失败，请重试' });
    }
  },

  async pickVideo() {
    if (this.data.status === 'analyzing') return;
    try {
      const file = await adapter.chooseVideo({ sourceType: ['camera', 'album'], maxDuration: 30 });
      if (!file?.path) return;
      if (file.size > 50 * 1024 * 1024) throw new Error('视频不能超过 50MB，请选择较短的视频');
      this.setData({
        mediaKind: 'video',
        videoPath: file.path,
        videoDuration: Math.round(file.duration || 0),
        imagePath: '',
        audioPath: '',
        status: 'idle',
        result: null,
        error: ''
      });
    } catch (error) {
      if (!adapter.isCancel(error)) this.setData({ error: error.message || '视频读取失败，请重试' });
    }
  },

  async toggleRecordMeow() {
    if (this.data.status === 'analyzing') return;
    if (this.data.recordingMeow) return adapter.stopRecording();
    this.setData({ recordingMeow: true, error: '' });
    try {
      const audioPath = await adapter.recordAudio({ duration: 15, format: 'mp3' });
      this.setData({ recordingMeow: false });
      if (!audioPath) return;
      this.setData({
        mediaKind: 'audio',
        audioPath,
        imagePath: '',
        videoPath: '',
        videoDuration: 0,
        status: 'idle',
        result: null,
        error: ''
      });
      // 录完喵声自动立刻开始 AI 翻译，减少一次点击
      this.analyze();
    } catch (error) {
      this.setData({ recordingMeow: false });
      if (!adapter.isCancel(error)) this.setData({ error: error.message || '录音失败，请重试' });
    }
  },

  clearMedia() {
    if (this.data.status === 'analyzing') return;
    this.setData({
      mediaKind: '',
      imagePath: '',
      videoPath: '',
      videoDuration: 0,
      audioPath: '',
      error: ''
    });
  },

  saveHistoryItem(entry) {
    const next = [entry, ...(this.data.history || [])].slice(0, 6);
    adapter.storageSet(HISTORY_KEY, next);
    this.setData({ history: next });
  },

  async analyze() {
    const { mediaKind, imagePath, videoPath, audioPath, selectedClues, sceneNote, catName } = this.data;
    const hasMedia = Boolean(imagePath || videoPath || audioPath);
    const hasClues = selectedClues.length > 0 || Boolean(sceneNote.trim());

    if (!hasMedia && !hasClues) {
      adapter.showToast('拍张照、录声喵或点几个线索就能翻译');
      this.setData({ error: '拍张照、录段视频/喵声，或直接点选下方现场线索即可开始 AI 翻译' });
      return;
    }
    if (this.data.status === 'analyzing') return;

    this.setData({ status: 'analyzing', error: '', result: null });
    const kind = imagePath ? 'image' : videoPath ? 'video' : audioPath ? 'audio' : 'clues';
    const catId = currentServerCatId();

    try {
      let result = null;
      if (api.isLoggedIn()) {
        try {
          if (kind === 'image' && typeof api.uploadImage === 'function' && typeof api.analyzeCatImage === 'function') {
            const assetId = await api.uploadImage(imagePath);
            const res = await api.analyzeCatImage({ assetId, ...(catId ? { catId } : {}), clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          } else if (kind === 'video' && typeof api.uploadVideo === 'function' && typeof api.analyzeCatVideo === 'function') {
            const assetId = await api.uploadVideo(videoPath);
            const res = await api.analyzeCatVideo({ assetId, ...(catId ? { catId } : {}), clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          } else if (kind === 'audio' && typeof api.uploadAudio === 'function' && typeof api.analyzeCatAudio === 'function') {
            const assetId = await api.uploadAudio(audioPath);
            const res = await api.analyzeCatAudio({ assetId, ...(catId ? { catId } : {}), clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          } else if (kind === 'clues' && typeof api.analyzeCatClues === 'function') {
            const res = await api.analyzeCatClues({ ...(catId ? { catId } : {}), clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          }
        } catch (err) {
          // 远端接口尚未部署新参数或网络波动时，平滑回退到本地智能行为学解读
          result = null;
        }
      }

      if (!result) {
        await new Promise((r) => setTimeout(r, 900));
        result = buildSmartLocalResult({ catName, kind, clues: selectedClues, note: sceneNote });
      }

      this.setData({ status: 'success', result });
      this.saveHistoryItem({
        id: `tr-${Date.now()}`,
        direction: 'cat-to-human',
        tag: result.title || '猫语解码',
        text: result.quote || result.summary,
        emoji: result.moodEmoji || '😻',
        time: new Date().toTimeString().slice(0, 5)
      });
    } catch (error) {
      this.setData({ status: 'error', error: error.message || '翻译失败，请稍后重试' });
    }
  },

  // ---------- 人 → 猫 ----------
  onHumanInput(event) {
    this.setData({ humanText: String(event.detail?.value || '').slice(0, 120), speechError: '' });
  },

  pickQuickPhrase(event) {
    const text = event.currentTarget.dataset.text || '';
    if (!text) return;
    this.setData({ humanText: text, speechError: '' });
  },

  async recordHuman() {
    if (this.data.recordingHuman) return adapter.stopRecording();
    if (!api.isLoggedIn() || typeof api.uploadAudio !== 'function' || typeof api.transcribeAudio !== 'function') {
      adapter.showToast('请直接输入或点选常用语');
      return;
    }
    this.setData({ recordingHuman: true, speechError: '' });
    try {
      const audioPath = await adapter.recordAudio({ duration: 15, format: 'mp3' });
      const assetId = await api.uploadAudio(audioPath);
      const result = await api.transcribeAudio(assetId);
      this.setData({ humanText: String(result.text || '').trim() });
    } catch (error) {
      if (!adapter.isCancel(error)) this.setData({ speechError: error.message || '语音识别失败，请重试' });
    } finally {
      this.setData({ recordingHuman: false });
    }
  },

  async createSpeech() {
    const text = String(this.data.humanText || '').trim();
    if (!text) {
      adapter.showToast('先写一句想对它说的话吧');
      return;
    }
    if (this.data.speechStatus === 'creating') return;

    this.setData({ speechStatus: 'creating', speechError: '', speech: null });
    let speech = null;
    try {
      if (api.isLoggedIn() && typeof api.createCatSpeech === 'function') {
        try {
          const catId = currentServerCatId();
          const res = await api.createCatSpeech({ text, ...(catId ? { catId } : {}) });
          speech = res?.result || null;
        } catch (e) {
          speech = null;
        }
      }
      if (!speech) {
        await new Promise((r) => setTimeout(r, 650));
        speech = buildLocalCatSpeech(text, this.data.catName);
      }
      this.setData({ speechStatus: 'success', speech });
      this.saveHistoryItem({
        id: `sp-${Date.now()}`,
        direction: 'human-to-cat',
        tag: '说给它听',
        text: `${text} → ${speech.text}`,
        emoji: '🗣️',
        time: new Date().toTimeString().slice(0, 5)
      });
    } catch (error) {
      this.setData({ speechStatus: 'error', speechError: error.message || '喵语生成失败，请重试' });
    }
  },

  toggleSpeech() {
    if (!this.data.speech) return;
    if (!this.audioContext) {
      this.audioContext = adapter.createInnerAudioContext();
      if (!this.audioContext) return this.setData({ speechError: '当前环境暂不支持音频播放' });
      this.audioContext.onEnded?.(() => this.setData({ isPlaying: false }));
      this.audioContext.onError?.(() => this.setData({ isPlaying: false, speechError: '喵声播放失败，请重试' }));
    }
    if (this.data.isPlaying) {
      this.audioContext.pause?.();
      this.setData({ isPlaying: false });
      return;
    }
    this.audioContext.src = this.data.speech.audioUrl || this.data.assets.meowAudio;
    this.audioContext.play?.();
    this.setData({ isPlaying: true });
  },

  clearHistory() {
    adapter.storageRemove(HISTORY_KEY);
    this.setData({ history: [] });
  },

  onUnload() {
    this.audioContext?.destroy?.();
    this.audioContext = null;
  }
});
