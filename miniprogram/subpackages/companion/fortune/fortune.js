const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const storage = require('../../../utils/storage');
const { asset } = require('../../../utils/assets');

const QUICK_QUESTIONS = [
  '这周整体运势如何？',
  '心里期待的事会顺利吗？',
  '近期财运有没有小惊喜？',
  '适合做一个新的决定吗？'
];

const FALLBACK_FORTUNES = [
  {
    level: '上上签',
    hexagram: '䷀',
    hexName: '乾为天 · 龙跃云津',
    sign: '云开见喵',
    poem: '云散月明照高台，金铃一响福自来。',
    text: '你所问之事正从迷雾走向朗朗晴空。此刻气运已聚，不必再犹豫观望，主动迈出第一步，好消息会顺势来寻你。',
    good: '主动推进 · 表达心意 · 把握新机',
    avoid: '反复内耗 · 犹豫错失',
    luckyColor: '鎏金暖黄',
    luckyItem: '小铃铛 / 暖饮',
    pawNote: '本仙已盖爪认证，放手去办喵！'
  },
  {
    level: '上签',
    hexagram: '䷊',
    hexName: '地天泰 · 阴阳和合',
    sign: '花影入窗',
    poem: '春风拂槛花影斜，静待佳音入小家。',
    text: '天地通泰之象，今天的运气像一束温柔却坚定的光。把手头在意的事情认真做好，身边自有贵人与温柔回应。',
    good: '温柔沟通 · 整理灵感 · 约见好友',
    avoid: '把话憋在心里 · 急于求成',
    luckyColor: '星雾浅蓝',
    luckyItem: '手写便签 / 香薰',
    pawNote: '小肉垫轻点一下，好运稳稳落袋！'
  },
  {
    level: '中上签',
    hexagram: '䷍',
    hexName: '火天大有 · 锦囊藏珍',
    sign: '金铃有声',
    poem: '锦囊已藏玲珑意，轻叩玄门见真章。',
    text: '你其实已经握住了最关键的线索，只差一次冷静的确认。听听直觉与可信之人的建议，顺水推舟即可成事。',
    good: '复盘细节 · 请教前辈 · 早点入眠',
    avoid: '冲动拍板 · 同时铺开太多事',
    luckyColor: '曜夜紫金',
    luckyItem: '护身小挂件',
    pawNote: '别慌张，喵仙在星盘后替你撑腰！'
  },
  {
    level: '上签',
    hexagram: '䷞',
    hexName: '泽山咸 · 心有灵犀',
    sign: '月下相逢',
    poem: '清风徐来不须追，良缘自有月相随。',
    text: '有些人和事不必用力追赶，留出一分松弛与空间，反而最容易在转角遇见合拍的答案。今晚适合慢下来听听内心。',
    good: '夜色散步 · 轻声聊天 · 吸猫充电',
    avoid: '过度猜测 · 把沉默当拒绝',
    luckyColor: '月光糖果粉',
    luckyItem: '耳机 / 音乐',
    pawNote: '踩奶般慢下来，好缘分自己凑过来！'
  },
  {
    level: '中吉签',
    hexagram: '䷳',
    hexName: '艮为山 · 稳如磐石',
    sign: '小喵守门',
    poem: '山静松声远，稳行自无忧。',
    text: '这是一张提醒你稳住节奏的护身签。事情并未走偏，只是火候未到；给自己留一份从容和备用方案，后劲十足。',
    good: '拆解目标 · 养精蓄锐 · 留有余地',
    avoid: '临时变卦 · 给自己太大压力',
    luckyColor: '琥珀暖棕',
    luckyItem: '热茶 / 靠枕',
    pawNote: '稳稳当当，小爪子先替你护住！'
  },
  {
    level: '中上签',
    hexagram: '䷸',
    hexName: '巽为风 · 佳音随风',
    sign: '风来有信',
    poem: '好风频借力，青云信自传。',
    text: '新的转机与消息正在靠近。不必一直盯着门口焦急等待，专注做好眼下最重要的一件事，风会把好结果送到你手边。',
    good: '发出邀请 · 收尾旧事 · 保持好奇',
    avoid: '频繁刷新焦虑 · 轻信传言',
    luckyColor: '青岚天青',
    luckyItem: '晴朗窗景',
    pawNote: '风里有好消息的味道，竖起耳朵听！'
  }
];

function hashQuestion(question) {
  const seed = `${question}-${new Date().toISOString().slice(0, 10)}-${Date.now() % 7}`;
  return String(seed).split('').reduce((sum, ch, idx) => (sum + ch.charCodeAt(0) * (idx + 5)) % 100000, 19);
}

function buildYaoLines(seedNum) {
  const lines = [];
  for (let i = 0; i < 6; i++) {
    const isYang = ((seedNum >> i) & 1) === 1;
    lines.push({ index: i, type: isYang ? 'yang' : 'yin', lit: false });
  }
  return lines;
}

Page({
  data: {
    assets: {
      cat: `${asset('fortune/fortune-cat.webp')}?v=20261129b`
    },
    quickQuestions: QUICK_QUESTIONS,
    status: 'ask',
    question: '',
    questionLength: 0,
    castingStep: 0,
    castingHint: '凝神默念心中所问…',
    coinFaces: ['阳', '阴', '阳'],
    coinSpinning: false,
    yaoLines: [],
    result: null,
    resultSource: '',
    resultModel: '',
    error: ''
  },

  onQuestionInput(event) {
    const question = String(event.detail?.value || '').slice(0, 60);
    this.setData({ question, questionLength: question.length, error: '' });
  },

  pickQuickQuestion(event) {
    const q = event.currentTarget.dataset.q || '';
    if (!q) return;
    this.setData({ question: q, questionLength: q.length, error: '' });
  },

  async askFortune() {
    const question = String(this.data.question || '').trim();
    if (!question) {
      this.setData({ error: '先写下心里想问的事，或轻点上方灵感问题' });
      adapter.showToast('先写下你的心事');
      return;
    }
    if (this.data.status === 'casting') return;

    this.clearCastingTimers();
    const castToken = Date.now();
    this._castToken = castToken;

    const seed = hashQuestion(question);
    const yaoLines = buildYaoLines(seed);
    const yaoPattern = yaoLines.map((l) => (l.type === 'yang' ? '阳' : '阴')).join('');
    const currentCat = storage.getCurrentCat ? storage.getCurrentCat() : null;

    this.setData({
      status: 'casting',
      castingStep: 0,
      castingHint: '星盘启阵，凝神默念所问…',
      coinSpinning: true,
      yaoLines,
      result: null,
      resultSource: '',
      resultModel: '',
      error: ''
    });

    const lightYao = (count, step, hint, faces) => {
      if (this._castToken !== castToken) return;
      const nextLines = yaoLines.map((line, i) => ({ ...line, lit: i < count }));
      this.setData({
        castingStep: step,
        castingHint: hint,
        coinFaces: faces,
        yaoLines: nextLines
      });
    };

    const ritualPromise = new Promise((resolve) => {
      this.castingTimers = [
        setTimeout(() => lightYao(2, 1, '初掷铜钱 · 定下卦根基…', ['阳', '阳', '阴']), 600),
        setTimeout(() => lightYao(4, 2, '再掷铜钱 · 星轨推演流年…', ['阴', '阳', '阳']), 1300),
        setTimeout(() => lightYao(6, 3, '三掷成卦 · 喵老仙正在批签…', ['阳', '阴', '阳']), 2000),
        setTimeout(resolve, 2500)
      ];
    });

    const aiPromise = (typeof api.castFortune === 'function'
      ? api.castFortune({
          question,
          catName: currentCat?.name || '',
          yaoPattern
        })
      : Promise.reject(new Error('NO_REMOTE_API'))
    )
      .then((res) => ({
        fortune: res?.fortune || null,
        model: res?.model || '',
        source: res?.source || 'ai'
      }))
      .catch(() => null);

    const [, aiOutcome] = await Promise.all([ritualPromise, aiPromise]);
    if (this._castToken !== castToken) return;

    const fallback = FALLBACK_FORTUNES[seed % FALLBACK_FORTUNES.length];
    const finalFortune = aiOutcome && aiOutcome.fortune ? aiOutcome.fortune : fallback;
    const finalSource = aiOutcome && aiOutcome.fortune ? (aiOutcome.source || 'ai') : 'local';
    const finalModel = aiOutcome && aiOutcome.model ? aiOutcome.model : '';

    this.setData({
      status: 'result',
      coinSpinning: false,
      castingStep: 4,
      result: finalFortune,
      resultSource: finalSource,
      resultModel: finalModel
    });
  },

  resetFortune() {
    this._castToken = 0;
    this.clearCastingTimers();
    this.setData({
      status: 'ask',
      castingStep: 0,
      coinSpinning: false,
      yaoLines: [],
      result: null,
      resultSource: '',
      resultModel: '',
      error: ''
    });
  },

  clearCastingTimers() {
    (this.castingTimers || []).forEach((timer) => clearTimeout(timer));
    this.castingTimers = [];
  },

  onShareAppMessage() {
    const r = this.data.result;
    return {
      title: r ? `我在言喵求得【${r.level} · ${r.sign}】，你也来问一卦！` : '喵老仙在线卜卦，来测测你的今日喵运！',
      path: '/subpackages/companion/fortune/fortune'
    };
  },

  onUnload() {
    this._castToken = 0;
    this.clearCastingTimers();
  }
});
