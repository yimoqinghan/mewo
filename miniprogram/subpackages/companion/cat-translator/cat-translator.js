const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');
const { normalizeVoiceStyle } = require('../../../utils/cat-meow-synth');

const REAL_SAMPLE_COUNTS = {
  affection: 10,
  food: 6,
  play: 4,
  question: 6,
  warning: 7,
  comfort: 6
};

function pickRealSampleAssetUrl(speech, seedText = '') {
  const style = normalizeVoiceStyle(speech?.voiceStyle, `${seedText} ${speech?.text || ''}`);
  const count = REAL_SAMPLE_COUNTS[style] || 3;
  const raw = `${style}|${seedText}|${speech?.text || ''}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const index = (h % count) + 1;
  return asset(`cat-translator/samples/${style}/${style}-${index}.wav`);
}

const LIVE_CLUES = [
  '尾巴竖起', '呼噜噜', '踩奶中', '蹭来蹭去',
  '盯着饭碗', '飞机耳', '突然跑酷', '慢眨眼'
];

const QUICK_SCENES = [
  { id: 'cuddle', emoji: '🥰', title: '过来贴贴', vibe: '撒娇呼唤', text: '过来贴贴抱抱呀' },
  { id: 'food', emoji: '🥫', title: '开饭啦！', vibe: '催饭召唤', text: '开饭饭啦，快过来！' },
  { id: 'praise', emoji: '✨', title: '怎么这么乖', vibe: '温柔夸夸', text: '今天怎么这么乖呀' },
  { id: 'warn', emoji: '⚡', title: '不可以哦！', vibe: '低沉制止', text: '不可以抓沙发哦' },
  { id: 'play', emoji: '🧶', title: '来玩呀！', vibe: '雀跃邀玩', text: '快来一起玩逗猫棒呀！' },
  { id: 'bye', emoji: '🌙', title: '乖乖等我', vibe: '安抚告别', text: '我出门一会儿，乖乖等我' }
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
  const voiceStyle = normalizeVoiceStyle('', clean);
  const presets = {
    food: {
      text: '咪！咪呀～喵呜！喵呜～',
      toneGuide: '轻快明亮两连音 · 尾音上扬带期待',
      bodyAction: `轻敲一下饭碗或拿出一颗冻干，笑着唤${catName}过来`,
      meaning: `已把「${clean || '开饭啦'}」转化为猫咪最敏感的轻快召唤节奏，立刻吸引它跑向饭碗。`
    },
    warning: {
      text: '唔——喵！唔、喵。',
      toneGuide: '声调偏低平稳 · 短促有力不吼叫',
      bodyAction: `动作放慢，轻轻把${catName}抱离现场并递上猫抓板转移注意力`,
      meaning: `已把「${clean || '不可以哦'}」转为低沉克制的提醒音，让它知道界限同时不产生恐惧。`
    },
    play: {
      text: '咪呀！咕噜～咪！喵呜！',
      toneGuide: '清脆雀跃颤音 · 节奏活泼有弹性',
      bodyAction: `轻轻晃动逗猫棒或玩具，蹲下向${catName}发出玩耍邀请`,
      meaning: `已把「${clean || '一起来玩'}」转成充满趣味的轻快颤音，迅速点燃它的互动兴致。`
    },
    question: {
      text: '咪呀？喵呜～？咪？',
      toneGuide: '短促清亮两三声 · 尾音明显上扬',
      bodyAction: `歪头轻唤${catName}的名字，配合缓慢眨眼等待它的回应`,
      meaning: `已把「${clean || '在干嘛呢'}」化作温柔好奇的问候语调，引导它主动回应你。`
    },
    comfort: {
      text: '呼噜噜～呜——喵呜～',
      toneGuide: '舒缓低柔拉长 · 带有安抚呼噜震动',
      bodyAction: `放低身姿，对${catName}缓慢眨眼 3 次，轻抚头顶后安静离开`,
      meaning: `已把「${clean || '乖乖等我'}」转成稳定安心的低柔呼噜韵律，减少它的分离焦虑。`
    },
    affection: {
      text: '喵呜～咕噜噜～咪呀～',
      toneGuide: '声调轻柔偏高 · 尾音温柔拖长 2 秒',
      bodyAction: `蹲低身姿，对${catName}缓慢眨眼 2 次并伸出手背示意友好`,
      meaning: `已把「${clean || '想和你贴贴'}」转化为猫咪更容易感到安心与亲近的柔和语调。`
    }
  };
  const chosen = presets[voiceStyle] || presets.affection;
  return {
    source: 'local',
    voiceStyle,
    ...chosen,
    audioUrl: '',
    disclaimer: '猫咪对语调与肢体动作更敏感，配合温柔神态效果更好哦。'
  };
}

Page({
  data: {
    pageReady: false,
    mode: 'cat-to-human', // cat-to-human | human-to-cat
    // 猫→人 状态
    mediaKind: '', // '' | 'image' | 'video' | 'audio'
    imagePath: '',
    videoPath: '',
    videoDuration: 0,
    audioPath: '',
    recordingMeow: false,
    previewingRecording: false,
    clueOptions: LIVE_CLUES,
    selectedClues: [],
    selectedClueMap: {},
    showNoteInput: false,
    sceneNote: '',
    status: 'idle', // idle | analyzing | success | error
    error: '',
    result: null,
    // 人→猫 状态
    quickScenes: QUICK_SCENES,
    activeSceneId: '',
    humanText: '',
    recordingHuman: false,
    speechStatus: 'idle', // idle | creating | success | error
    speechError: '',
    speech: null,
    lastHumanText: '',
    isPlaying: false,
    // 独立结果 / 历史浮层
    showResultSheet: false,
    resultSheetType: '', // 'cat-to-human' | 'human-to-cat'
    showHistorySheet: false,
    // 科技解码等待动效阶段文案
    loadingTitle: '',
    loadingStepText: '',
    // 历史记录
    history: [],
    assets: {
      meowAudio: asset('cat-translator/meow-demo.wav')
    }
  },

  onLoad() {
    const history = storage.getUserState('translator_history', []);
    this.setData({
      history: Array.isArray(history) ? history.slice(0, 6) : []
    });
  },

  onReady() {
    this.setData({ pageReady: true });
  },

  switchMode(event) {
    const mode = event.currentTarget.dataset.mode === 'human-to-cat' ? 'human-to-cat' : 'cat-to-human';
    if (mode === this.data.mode) return;
    this.stopSpeechPlayback();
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

  toggleNoteInput() {
    this.setData({ showNoteInput: !this.data.showNoteInput });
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
      const file = await adapter.chooseVideo({ sourceType: ['camera', 'album'], maxDuration: 15 });
      if (!file?.path) return;
      if (file.size > 20 * 1024 * 1024) throw new Error('视频不能超过 20MB，请录制 15 秒内的短视频');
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
    this.stopPreviewRecording();
    this.setData({ recordingMeow: true, error: '' });
    try {
      const audioPath = await adapter.recordAudio({ duration: 15, format: 'mp3' });
      this.setData({ recordingMeow: false });
      if (!audioPath) return;
      // 录完后先进入就绪确认态（支持试听/重录/补线索），由用户主动点击「确认开始翻译」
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
    } catch (error) {
      this.setData({ recordingMeow: false });
      if (!adapter.isCancel(error)) this.setData({ error: error.message || '录音失败，请重试' });
    }
  },

  stopPreviewRecording() {
    if (this.previewAudioContext && this.data.previewingRecording) {
      try {
        this.previewAudioContext.stop?.();
      } catch {}
    }
    if (this.data.previewingRecording) this.setData({ previewingRecording: false });
  },

  async togglePreviewRecording() {
    const audioPath = this.data.audioPath;
    if (!audioPath) return;
    if (this.data.previewingRecording) {
      this.stopPreviewRecording();
      return;
    }
    if (this.previewAudioContext) {
      const oldCtx = this.previewAudioContext;
      this.previewAudioContext = null;
      try { oldCtx.stop?.(); } catch {}
      try { oldCtx.destroy?.(); } catch {}
    }
    await adapter.setInnerAudioOption({ obeyMuteSwitch: false });
    const ctx = adapter.createInnerAudioContext();
    if (!ctx) return adapter.showToast('当前环境暂不支持试听');
    this.previewAudioContext = ctx;
    try { ctx.obeyMuteSwitch = false; } catch {}
    ctx.onEnded?.(() => {
      if (this.previewAudioContext === ctx) this.setData({ previewingRecording: false });
    });
    ctx.onStop?.(() => {
      if (this.previewAudioContext === ctx) this.setData({ previewingRecording: false });
    });
    ctx.onError?.(() => {
      if (this.previewAudioContext === ctx) this.setData({ previewingRecording: false });
    });
    ctx.src = audioPath;
    ctx.play?.();
    this.setData({ previewingRecording: true });
  },

  clearMedia() {
    if (this.data.status === 'analyzing') return;
    this.stopPreviewRecording();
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
    storage.saveUserState('translator_history', next);
    this.setData({ history: next });
  },

  startLoadingTicker(mode) {
    this.stopLoadingTicker();
    const steps = mode === 'human-to-cat'
      ? ['01 · 提炼核心沟通意图', '02 · 匹配情绪猫语声线', '03 · 塑形真实猫叫波形']
      : ['01 · 采集声纹与基频轮廓', '02 · 解析猫咪情绪频段', '03 · 生成心声译文与建议'];
    const title = mode === 'human-to-cat' ? '正在生成真猫原声' : 'AI 声纹情绪解码中';
    let idx = 0;
    this.setData({ loadingTitle: title, loadingStepText: steps[0] });
    this._loadingTimer = setInterval(() => {
      idx = (idx + 1) % steps.length;
      this.setData({ loadingStepText: steps[idx] });
    }, 850);
  },

  stopLoadingTicker() {
    if (this._loadingTimer) {
      clearInterval(this._loadingTimer);
      this._loadingTimer = null;
    }
  },

  async analyze() {
    const { imagePath, videoPath, audioPath, selectedClues, sceneNote } = this.data;
    const hasMedia = Boolean(imagePath || videoPath || audioPath);
    const hasClues = selectedClues.length > 0 || Boolean(sceneNote.trim());

    if (!hasMedia && !hasClues) {
      adapter.showToast('先录一声喵、拍照或点选线索再翻译');
      return;
    }
    if (this.data.status === 'analyzing') return;

    this.stopPreviewRecording();
    this.startLoadingTicker('cat-to-human');
    this.setData({ status: 'analyzing', error: '', result: null });
    const kind = imagePath ? 'image' : videoPath ? 'video' : audioPath ? 'audio' : 'clues';

    try {
      let result = null;
      if (api.isLoggedIn()) {
        try {
          if (kind === 'image' && typeof api.uploadImage === 'function' && typeof api.analyzeCatImage === 'function') {
            const assetId = await api.uploadImage(imagePath);
            const res = await api.analyzeCatImage({ assetId, clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          } else if (kind === 'video' && typeof api.uploadVideo === 'function' && typeof api.analyzeCatVideo === 'function') {
            const assetId = await api.uploadVideo(videoPath);
            const res = await api.analyzeCatVideo({ assetId, clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          } else if (kind === 'audio' && typeof api.uploadAudio === 'function' && typeof api.analyzeCatAudio === 'function') {
            const assetId = await api.uploadAudio(audioPath);
            const res = await api.analyzeCatAudio({ assetId, clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          } else if (kind === 'clues' && typeof api.analyzeCatClues === 'function') {
            const res = await api.analyzeCatClues({ clues: selectedClues, note: sceneNote });
            result = res?.result || null;
          }
        } catch (err) {
          result = null;
        }
      }

      if (!result) {
        await new Promise((r) => setTimeout(r, 750));
        result = buildSmartLocalResult({ catName: '小猫咪', kind, clues: selectedClues, note: sceneNote });
      }

      this.stopLoadingTicker();
      this.setData({
        status: 'success',
        result,
        showResultSheet: true,
        resultSheetType: 'cat-to-human'
      });
      this.saveHistoryItem({
        id: `tr-${Date.now()}`,
        direction: 'cat-to-human',
        tag: result.title || '猫语解码',
        text: result.quote || result.summary,
        emoji: result.moodEmoji || '😻',
        time: new Date().toTimeString().slice(0, 5)
      });
    } catch (error) {
      this.stopLoadingTicker();
      this.setData({ status: 'error', error: error.message || '翻译失败，请稍后重试' });
    }
  },

  // ---------- 人 → 猫 ----------
  onHumanInput(event) {
    this.setData({
      humanText: String(event.detail?.value || '').slice(0, 120),
      activeSceneId: '',
      speechError: ''
    });
  },

  pickQuickScene(event) {
    const id = event.currentTarget.dataset.id || '';
    const text = event.currentTarget.dataset.text || '';
    if (!text) return;
    // 点击场景仅先回填预览，方便用户自由修改或换选后再确认生成
    this.setData({ activeSceneId: id, humanText: text, speechError: '' });
  },

  clearHumanText() {
    this.setData({ humanText: '', activeSceneId: '', speechError: '' });
  },

  async recordHuman() {
    if (this.data.recordingHuman) return adapter.stopRecording();
    if (!api.isLoggedIn() || typeof api.uploadAudio !== 'function' || typeof api.transcribeAudio !== 'function') {
      adapter.showToast('点选下方场景或直接输入一句吧');
      return;
    }
    this.stopSpeechPlayback();
    this.setData({ recordingHuman: true, activeSceneId: '', speechError: '' });
    try {
      const audioPath = await adapter.recordAudio({ duration: 15, format: 'mp3' });
      const assetId = await api.uploadAudio(audioPath);
      const result = await api.transcribeAudio(assetId);
      const text = String(result.text || '').trim().slice(0, 120);
      // 识别完成后仅回填文字供核对修改，由用户主动点击「确认翻译成真猫语」
      this.setData({ humanText: text, recordingHuman: false });
    } catch (error) {
      this.setData({ recordingHuman: false });
      if (!adapter.isCancel(error)) this.setData({ speechError: error.message || '语音识别失败，请重试' });
    }
  },

  destroySpeechAudio() {
    if (this.audioContext) {
      const oldCtx = this.audioContext;
      this.audioContext = null;
      try {
        oldCtx.stop?.();
      } catch {}
      try {
        oldCtx.destroy?.();
      } catch {}
    }
  },

  stopSpeechPlayback() {
    this._playToken = (this._playToken || 0) + 1;
    this.destroySpeechAudio();
    if (this.data.isPlaying) this.setData({ isPlaying: false });
  },

  async resolveLocalAudioFile(url) {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) return '';
    if (!/^https?:\/\//i.test(cleanUrl)) return cleanUrl;
    if (!this._audioLocalCache) this._audioLocalCache = {};
    if (this._audioLocalCache[cleanUrl]) return this._audioLocalCache[cleanUrl];
    const extMatch = cleanUrl.split('?')[0].match(/\.(wav|mp3|m4a|aac|ogg)$/i);
    const extension = extMatch ? extMatch[1].toLowerCase() : 'wav';
    const localPath = await adapter.downloadFile(cleanUrl, { extension });
    if (localPath) this._audioLocalCache[cleanUrl] = localPath;
    return localPath;
  },

  buildCandidateAudioUrls(speech) {
    const list = [];
    const pushUnique = (u) => {
      const s = String(u || '').trim();
      if (s && !list.includes(s)) list.push(s);
    };
    if (!this._remoteAudioFailed) pushUnique(speech?.audioUrl);
    pushUnique(speech?.fallbackAudioUrl);
    pushUnique(pickRealSampleAssetUrl(speech, this._lastSpeechSeedText));
    pushUnique(this.data.assets?.meowAudio);
    return list;
  },

  async createSpeech() {
    const text = String(this.data.humanText || '').trim();
    if (!text) {
      adapter.showToast('先说话、选场景或输入一句想说的话');
      return;
    }
    if (this.data.speechStatus === 'creating') return;

    this.stopSpeechPlayback();
    this._remoteAudioFailed = false;
    this._lastSpeechSeedText = text;
    this.startLoadingTicker('human-to-cat');
    this.setData({ speechStatus: 'creating', speechError: '', speech: null });
    let speech = null;
    try {
      if (api.isLoggedIn() && typeof api.createCatSpeech === 'function') {
        try {
          const res = await api.createCatSpeech({ text });
          speech = res?.result || null;
        } catch (e) {
          speech = null;
        }
      }
      if (!speech) {
        await new Promise((r) => setTimeout(r, 450));
        speech = buildLocalCatSpeech(text, '小猫咪');
      }
      if (!speech.fallbackAudioUrl) {
        speech = { ...speech, fallbackAudioUrl: pickRealSampleAssetUrl(speech, text) };
      }
      this.stopLoadingTicker();
      this.setData({
        speechStatus: 'success',
        speech,
        lastHumanText: text,
        showResultSheet: true,
        resultSheetType: 'human-to-cat'
      });
      // 静默预下载音频到本地临时文件，点击播放时真机秒播且避免动态流兼容问题
      const preloadUrl = speech.audioUrl || speech.fallbackAudioUrl;
      if (preloadUrl) {
        this.resolveLocalAudioFile(preloadUrl).catch(() => {});
      }
      this.saveHistoryItem({
        id: `sp-${Date.now()}`,
        direction: 'human-to-cat',
        tag: '说给它听',
        text: `${text} → ${speech.text}`,
        emoji: '🗣️',
        time: new Date().toTimeString().slice(0, 5)
      });
    } catch (error) {
      this.stopLoadingTicker();
      this.setData({ speechStatus: 'error', speechError: error.message || '喵语生成失败，请重试' });
    }
  },

  async playCandidateAt(candidates, idx, playToken) {
    if (playToken !== this._playToken) return;
    if (idx >= candidates.length) {
      this.destroySpeechAudio();
      this.setData({ isPlaying: false, speechError: '喵声播放失败，请检查音量后重试' });
      adapter.showToast('喵声播放失败，请重试');
      return;
    }

    const rawUrl = candidates[idx];
    let playSrc = rawUrl;
    try {
      const localPath = await this.resolveLocalAudioFile(rawUrl);
      if (localPath) playSrc = localPath;
    } catch {
      // 下载失败（如域名或临时波动）则尝试下一个候选源；最后一个源则回退直连播放
      if (idx + 1 < candidates.length) {
        if (idx === 0) this._remoteAudioFailed = true;
        return this.playCandidateAt(candidates, idx + 1, playToken);
      }
    }

    if (playToken !== this._playToken) return;

    this.destroySpeechAudio();
    const ctx = adapter.createInnerAudioContext();
    if (!ctx) {
      this.setData({ isPlaying: false, speechError: '当前环境暂不支持音频播放' });
      return;
    }

    this.audioContext = ctx;
    // 真机 iOS 必须关闭静音键跟随，否则拨动静音键后点击播放完全无声
    try {
      ctx.obeyMuteSwitch = false;
    } catch {}
    ctx.autoplay = false;

    const isCurrent = () => playToken === this._playToken && this.audioContext === ctx;

    ctx.onEnded?.(() => {
      if (!isCurrent()) return;
      this.setData({ isPlaying: false });
    });
    ctx.onStop?.(() => {
      if (!isCurrent()) return;
      this.setData({ isPlaying: false });
    });
    ctx.onError?.(() => {
      if (!isCurrent()) return;
      if (idx === 0) this._remoteAudioFailed = true;
      this.playCandidateAt(candidates, idx + 1, playToken);
    });

    ctx.src = playSrc;
    ctx.play?.();
    this.setData({ isPlaying: true, speechError: '' });
  },

  async toggleSpeech() {
    const speech = this.data.speech;
    if (!speech) return;
    if (this.data.isPlaying) {
      this.stopSpeechPlayback();
      return;
    }
    const playToken = (this._playToken || 0) + 1;
    this._playToken = playToken;
    this.setData({ speechError: '', isPlaying: true });
    await adapter.setInnerAudioOption({ obeyMuteSwitch: false });
    if (playToken !== this._playToken) return;
    const candidates = this.buildCandidateAudioUrls(speech);
    await this.playCandidateAt(candidates, 0, playToken);
  },

  noop() {},

  closeResultSheet() {
    this.stopSpeechPlayback();
    this.setData({ showResultSheet: false });
  },

  openHistorySheet() {
    this.setData({ showHistorySheet: true });
  },

  closeHistorySheet() {
    this.setData({ showHistorySheet: false });
  },

  clearHistory() {
    storage.removeUserState('translator_history');
    this.setData({ history: [] });
  },

  onUnload() {
    this.stopLoadingTicker();
    this.audioContext?.destroy?.();
    this.audioContext = null;
    this.previewAudioContext?.destroy?.();
    this.previewAudioContext = null;
  }
});
