const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const { decorateCat } = require('../../../utils/cat-profile');
const { getActiveCats, getPreferredCurrentCatId } = require('../../../utils/cat-archive');

const TOOL_CONFIGS = {
  vaccine: {
    key: 'vaccine',
    title: '疫苗接种',
    shortTitle: '疫苗',
    badge: 'IMMUNITY',
    theme: 'mint',
    heroHint: '建立年度免疫护盾，按时接种更安心',
    actionText: '点亮这针免疫护盾',
    presets: [
      { label: '猫三联 · 第 1 针', cycleDays: 21, tag: '基础免疫' },
      { label: '猫三联 · 第 2 针', cycleDays: 21, tag: '基础免疫' },
      { label: '猫三联 · 第 3 针', cycleDays: 365, tag: '基础免疫' },
      { label: '狂犬疫苗', cycleDays: 365, tag: '年度防护' },
      { label: '猫三联 · 年度加强', cycleDays: 365, tag: '年度加强' }
    ]
  },
  weight: {
    key: 'weight',
    title: '体重记录',
    shortTitle: '体重',
    badge: 'WEIGHT PULSE',
    theme: 'amber',
    heroHint: '拖动标尺记录体重，自动同步至猫咪档案',
    actionText: '记录当前体重',
    presets: []
  },
  medicine: {
    key: 'medicine',
    title: '吃药记录',
    shortTitle: '吃药',
    badge: 'MEDICINE BOX',
    theme: 'lilac',
    heroHint: '一键点亮今日药盒打卡，告别漏喂重喂',
    actionText: '完成本次喂药打卡',
    presets: [
      { label: '益生菌', tag: '肠胃调理' },
      { label: '化毛膏', tag: '排毛护胃' },
      { label: '赖氨酸', tag: '鼻支防护' },
      { label: '眼药水', tag: '眼部护理' },
      { label: '耳道滴液', tag: '耳部护理' },
      { label: '维生素 B', tag: '营养补充' }
    ],
    doses: ['半片', '1 片', '1 袋', '1 管', '2 滴', '3 cm']
  },
  deworm: {
    key: 'deworm',
    title: '驱虫记录',
    shortTitle: '驱虫',
    badge: 'SHIELD CARE',
    theme: 'coral',
    heroHint: '内外驱虫周期一目了然，守护柔顺毛发',
    actionText: '点亮本次驱虫防护',
    modes: ['内外同驱', '体外驱虫', '体内驱虫'],
    presets: [
      { label: '大宠爱', cycleDays: 30, tag: '内外同驱' },
      { label: '博来恩', cycleDays: 30, tag: '内外同驱' },
      { label: '爱沃克', cycleDays: 30, tag: '内外同驱' },
      { label: '海乐妙', cycleDays: 90, tag: '体内驱虫' },
      { label: '拜宠清', cycleDays: 90, tag: '体内驱虫' },
      { label: '福来恩', cycleDays: 30, tag: '体外驱虫' }
    ]
  },
  groom: {
    key: 'groom',
    title: '洗护记录',
    shortTitle: '洗护',
    badge: 'SPA BUBBLE',
    theme: 'sky',
    heroHint: '记录每一次香香 SPA，养出蓬松小毛球',
    actionText: '记录本次香香洗护',
    presets: [
      { label: '全身洗澡吹干', tag: '香香大工程' },
      { label: '修剪小指甲', tag: '日常护理' },
      { label: '清洁小耳朵', tag: '日常护理' },
      { label: '刷牙护龈', tag: '口腔护理' },
      { label: '深度梳毛去浮毛', tag: '美毛顺滑' },
      { label: '温和擦泪痕', tag: '颜值维护' }
    ]
  },
  growth: {
    key: 'growth',
    title: '成长记录',
    shortTitle: '成长',
    badge: 'POLAROID',
    theme: 'rose',
    heroHint: '用拍立得定格它的每一个珍贵里程碑',
    actionText: '封存这张成长拍立得',
    presets: [
      { label: '第一次回家', tag: '心动初见' },
      { label: '学会踩奶啦', tag: '可爱瞬间' },
      { label: '换牙小纪念', tag: '成长阶段' },
      { label: '干饭长胖啦', tag: '圆润进化' },
      { label: '绝育毕业', tag: '勇敢宝宝' },
      { label: '生日快乐', tag: '专属节日' }
    ]
  },
  body: {
    key: 'body',
    title: '体型记录',
    shortTitle: '体型',
    badge: 'BCS SCORE',
    theme: 'peach',
    heroHint: '按国际兽医 BCS 9 分制触感评估科学身材',
    actionText: '保存本次体型评估',
    levels: [
      { score: '2', label: '偏瘦', title: '肋骨清晰可见', advice: '建议少量多餐，适当补充高蛋白主食罐头。', tone: 'thin' },
      { score: '4', label: '微瘦', title: '轻触易摸到肋骨', advice: '体型轻盈，可略微增加每日主粮 5%–10%。', tone: 'slim' },
      { score: '5', label: '理想', title: '腰线柔和 · 完美身材', advice: '标准黄金体型！继续保持当前喂食与互动量。', tone: 'ideal' },
      { score: '7', label: '偏胖', title: '肋骨较难摸到 · 有小肚腩', advice: '建议控制零食频次，每天增加 15 分钟逗猫棒运动。', tone: 'chubby' },
      { score: '8', label: '圆润', title: '无明显腰线 · 腹部丰满', advice: '建议切换低脂高纤维主粮，定时定量科学减重。', tone: 'round' }
    ]
  }
};

const TOOL_TABS = ['vaccine', 'weight', 'medicine', 'deworm', 'groom', 'growth', 'body'].map((key) => ({
  key,
  label: TOOL_CONFIGS[key].shortTitle
}));

function formatDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(dateStr, days) {
  const match = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const base = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date();
  base.setDate(base.getDate() + Number(days || 0));
  return formatDate(base);
}

function daysBetween(fromStr, toStr) {
  const parse = (s) => {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  };
  return Math.round((parse(toStr).getTime() - parse(fromStr).getTime()) / 86400000);
}

Page({
  data: {
    toolKey: 'vaccine',
    toolConfig: TOOL_CONFIGS.vaccine,
    toolTabs: TOOL_TABS,
    cats: [],
    currentCat: null,
    todayDate: formatDate(),
    selectedDate: formatDate(),
    records: [],
    heroStatMain: '0 次',
    heroStatSub: '开启首条守护记录',
    // 各工具专属交互状态
    selectedPresetIndex: 0,
    selectedDose: '1 片',
    selectedDewormMode: '内外同驱',
    weightValue: 4.2,
    weightText: '4.2',
    weightChartBars: [],
    weightDeltaText: '',
    growthPhoto: '',
    growthNote: '',
    selectedBodyIndex: 2,
    chestCm: 34,
    lengthCm: 42
  },

  onLoad(options) {
    const toolKey = TOOL_CONFIGS[options?.tool] ? options.tool : 'vaccine';
    this.setData({
      toolKey,
      toolConfig: TOOL_CONFIGS[toolKey],
      todayDate: formatDate(),
      selectedDate: formatDate()
    });
  },

  onShow() {
    this.loadState();
  },

  loadState() {
    const cats = getActiveCats(storage.getCats()).map((c) => {
      const decorated = decorateCat(c);
      return {
        ...decorated,
        displayVisual: decorated.avatar3d || decorated.avatar,
        is3dVisual: Boolean(decorated.avatar3d)
      };
    });
    const currentId = getPreferredCurrentCatId(cats, storage.getCurrentCatId());
    const currentCat = cats.find((c) => c.id === currentId) || cats[0] || null;
    if (currentCat) storage.setCurrentCatId(currentCat.id);

    const parsedWeight = Number(currentCat?.weight);
    const weightValue = parsedWeight >= 0.5 && parsedWeight <= 15 ? Math.round(parsedWeight * 10) / 10 : this.data.weightValue;

    this.setData({
      cats,
      currentCat,
      weightValue,
      weightText: weightValue.toFixed(1)
    });
    this.refreshRecords();
  },

  switchTool(event) {
    const key = event.currentTarget.dataset.key;
    if (!TOOL_CONFIGS[key] || key === this.data.toolKey) return;
    this.setData({
      toolKey: key,
      toolConfig: TOOL_CONFIGS[key],
      selectedPresetIndex: 0,
      selectedDate: formatDate()
    });
    this.refreshRecords();
  },

  selectCat(event) {
    const id = event.currentTarget.dataset.id;
    const cat = this.data.cats.find((c) => c.id === id);
    if (!cat) return;
    storage.setCurrentCatId(cat.id);
    const parsedWeight = Number(cat.weight);
    const weightValue = parsedWeight >= 0.5 && parsedWeight <= 15 ? Math.round(parsedWeight * 10) / 10 : this.data.weightValue;
    this.setData({
      currentCat: cat,
      weightValue,
      weightText: weightValue.toFixed(1)
    });
    this.refreshRecords();
  },

  refreshRecords() {
    const catId = this.data.currentCat?.id || 'default';
    const toolKey = this.data.toolKey;
    const records = storage.getCareRecords(catId, toolKey);
    const today = formatDate();

    let heroStatMain = `${records.length} 条`;
    let heroStatSub = '轻点下方卡片记录瞬间';
    let weightChartBars = [];
    let weightDeltaText = '';

    if (toolKey === 'vaccine') {
      heroStatMain = `${records.length} 针`;
      const latest = records[0];
      if (latest?.nextDate) {
        const diff = daysBetween(today, latest.nextDate);
        heroStatSub = diff >= 0 ? `距下次接种还有 ${diff} 天（${latest.nextDate}）` : `已超期 ${Math.abs(diff)} 天，建议尽快补种`;
      } else {
        heroStatSub = '暂未接种记录，点选下方疫苗开启护盾';
      }
    } else if (toolKey === 'weight') {
      const latest = records[0];
      heroStatMain = latest ? `${Number(latest.value).toFixed(1)} kg` : `${this.data.weightText} kg`;
      if (records.length >= 2) {
        const diff = Number((Number(records[0].value) - Number(records[1].value)).toFixed(1));
        weightDeltaText = diff === 0 ? '与上次持平' : (diff > 0 ? `较上次 +${diff} kg` : `较上次 ${diff} kg`);
        heroStatSub = `${weightDeltaText} · 共 ${records.length} 次称重`;
      } else {
        heroStatSub = latest ? `记录于 ${latest.date} · 再记一次即可查看趋势` : '拖动下方体重标尺保存首次记录';
      }
      const recent = records.slice(0, 6).reverse();
      const maxVal = Math.max(...recent.map((r) => Number(r.value) || 0), 1);
      const minVal = Math.min(...recent.map((r) => Number(r.value) || 0), maxVal);
      weightChartBars = recent.map((item, idx) => {
        const val = Number(item.value) || 0;
        const ratio = maxVal === minVal ? 0.72 : 0.34 + ((val - minVal) / (maxVal - minVal)) * 0.62;
        return {
          id: item.id,
          value: val.toFixed(1),
          dateShort: String(item.date || '').slice(5),
          heightPct: Math.round(ratio * 100),
          isLatest: idx === recent.length - 1
        };
      });
    } else if (toolKey === 'medicine') {
      const todayCount = records.filter((r) => r.date === today).length;
      heroStatMain = todayCount ? `今日 ${todayCount} 次` : `共 ${records.length} 次`;
      heroStatSub = records[0] ? `最近：${records[0].title}（${records[0].meta || records[0].date}）` : '点选药品贴纸，一键完成今日打卡';
    } else if (toolKey === 'deworm') {
      heroStatMain = records.length ? `已防护 ${records.length} 次` : '待开启防护';
      if (records[0]?.nextDate) {
        const diff = daysBetween(today, records[0].nextDate);
        heroStatSub = diff >= 0 ? `距下次驱虫还有 ${diff} 天（${records[0].nextDate}）` : `已超期 ${Math.abs(diff)} 天，建议及时驱虫`;
      } else {
        heroStatSub = '建议每月体外驱虫、每 1–3 月体内驱虫';
      }
    } else if (toolKey === 'groom') {
      heroStatMain = `${records.length} 次 SPA`;
      if (records[0]?.date) {
        const passed = Math.max(0, daysBetween(records[0].date, today));
        heroStatSub = passed === 0 ? `今天刚做完「${records[0].title}」香喷喷～` : `距上次洗护已过 ${passed} 天`;
      } else {
        heroStatSub = '记录洗澡、剪指甲与梳毛，保持蓬松柔顺';
      }
    } else if (toolKey === 'growth') {
      heroStatMain = `${records.length} 张记忆`;
      heroStatSub = records[0] ? `最新里程碑：${records[0].title}` : '选一张照片 + 里程碑贴纸，封存成长拍立得';
    } else if (toolKey === 'body') {
      const latest = records[0];
      heroStatMain = latest ? `BCS ${latest.score}/9` : '待评估';
      heroStatSub = latest ? `${latest.title} · ${latest.meta || ''}` : '点选最贴近手感与外观的猫咪体型卡片';
    }

    this.setData({
      records,
      heroStatMain,
      heroStatSub,
      weightChartBars,
      weightDeltaText
    });
  },

  pickPreset(event) {
    const index = Number(event.currentTarget.dataset.index) || 0;
    this.setData({ selectedPresetIndex: index });
  },

  pickDose(event) {
    const dose = event.currentTarget.dataset.dose;
    if (dose) this.setData({ selectedDose: dose });
  },

  pickDewormMode(event) {
    const mode = event.currentTarget.dataset.mode;
    if (mode) this.setData({ selectedDewormMode: mode });
  },

  onDateChange(event) {
    this.setData({ selectedDate: event.detail.value });
  },

  onWeightSliderChange(event) {
    const val = Math.round(Number(event.detail.value || 42)) / 10;
    this.setData({ weightValue: val, weightText: val.toFixed(1) });
  },

  stepWeight(event) {
    const delta = Number(event.currentTarget.dataset.delta) || 0;
    const next = Math.max(0.5, Math.min(15, Math.round((this.data.weightValue + delta) * 10) / 10));
    this.setData({ weightValue: next, weightText: next.toFixed(1) });
  },

  async pickGrowthPhoto() {
    try {
      const path = await adapter.chooseImage(['album', 'camera']);
      if (path) this.setData({ growthPhoto: path });
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取照片失败，请重试');
    }
  },

  onGrowthNoteInput(event) {
    this.setData({ growthNote: String(event.detail.value || '').slice(0, 60) });
  },

  pickBodyLevel(event) {
    const index = Number(event.currentTarget.dataset.index) || 0;
    this.setData({ selectedBodyIndex: index });
  },

  onChestChange(event) {
    this.setData({ chestCm: Number(event.detail.value) || 34 });
  },

  onLengthChange(event) {
    this.setData({ lengthCm: Number(event.detail.value) || 42 });
  },

  saveRecord() {
    const cat = this.data.currentCat;
    const catId = cat?.id || 'default';
    const toolKey = this.data.toolKey;
    const config = TOOL_CONFIGS[toolKey];
    const date = this.data.selectedDate || formatDate();

    let payload = null;
    if (toolKey === 'vaccine') {
      const preset = config.presets[this.data.selectedPresetIndex] || config.presets[0];
      payload = {
        title: preset.label,
        tag: preset.tag,
        date,
        nextDate: addDays(date, preset.cycleDays || 365),
        meta: `建议下次：${addDays(date, preset.cycleDays || 365)}`
      };
    } else if (toolKey === 'weight') {
      const val = Number(this.data.weightValue.toFixed(1));
      payload = {
        title: `${val.toFixed(1)} kg`,
        value: val,
        date,
        tag: val < 2.5 ? '轻盈期' : (val <= 5.5 ? '标准区间' : '敦实毛球'),
        meta: `已同步至${cat?.name || '猫咪'}档案`
      };
      if (cat?.id) {
        storage.mergeCatLocal(cat.id, { weight: String(val) });
      }
    } else if (toolKey === 'medicine') {
      const preset = config.presets[this.data.selectedPresetIndex] || config.presets[0];
      payload = {
        title: preset.label,
        tag: preset.tag,
        date,
        meta: `剂量 ${this.data.selectedDose}`
      };
    } else if (toolKey === 'deworm') {
      const preset = config.presets[this.data.selectedPresetIndex] || config.presets[0];
      const nextDate = addDays(date, preset.cycleDays || 30);
      payload = {
        title: `${preset.label} · ${this.data.selectedDewormMode}`,
        tag: this.data.selectedDewormMode,
        date,
        nextDate,
        meta: `下次防护：${nextDate}`
      };
    } else if (toolKey === 'groom') {
      const preset = config.presets[this.data.selectedPresetIndex] || config.presets[0];
      payload = {
        title: preset.label,
        tag: preset.tag,
        date,
        meta: '香喷喷护理完成'
      };
    } else if (toolKey === 'growth') {
      const preset = config.presets[this.data.selectedPresetIndex] || config.presets[0];
      payload = {
        title: preset.label,
        tag: preset.tag,
        date,
        photo: this.data.growthPhoto || cat?.displayVisual || '',
        note: this.data.growthNote.trim() || `${cat?.name || '小猫咪'}的新里程碑～`
      };
      this.setData({ growthPhoto: '', growthNote: '' });
    } else if (toolKey === 'body') {
      const level = config.levels[this.data.selectedBodyIndex] || config.levels[2];
      payload = {
        title: `${level.label}（${level.title}）`,
        score: level.score,
        tag: `BCS ${level.score}/9`,
        date,
        meta: `胸围 ${this.data.chestCm} cm · 身长 ${this.data.lengthCm} cm`,
        advice: level.advice
      };
    }

    if (!payload) return;
    storage.addCareRecord(catId, toolKey, payload);
    this.refreshRecords();
    adapter.showToast('已记录', 'success');
  },

  deleteRecord(event) {
    const id = event.currentTarget.dataset.id;
    const catId = this.data.currentCat?.id || 'default';
    if (!id) return;
    adapter.showModal({
      title: '删除这条记录？',
      content: '删除后不可恢复',
      confirmText: '删除',
      confirmColor: '#f04444'
    }).then((res) => {
      if (!res?.confirm) return;
      storage.deleteCareRecord(catId, this.data.toolKey, id);
      this.refreshRecords();
    }).catch(() => {});
  },

  previewPhoto(event) {
    const url = event.currentTarget.dataset.url;
    if (url) adapter.previewImage(url).catch(() => {});
  }
});
