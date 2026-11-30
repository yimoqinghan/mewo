const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const { getActiveCats } = require('../../../utils/cat-archive');
const { decorateCat } = require('../../../utils/cat-profile');

const CATEGORIES = [
  { key: 'food', label: '猫粮主食', icon: '🥣', color: '#78B4FB', bg: '#EAF3FF', keywords: ['猫粮', '主食', '烘焙粮', '膨化粮', '冻干粮', '生骨肉', '渴望', '爱肯拿', '百利', '皇家', '鲜朗', '粮'] },
  { key: 'snack', label: '零食罐头', icon: '🐟', color: '#F66E9C', bg: '#FDEFF4', keywords: ['罐头', '猫条', '零食', '冻干', '鸡胸肉', '肉干', '营养膏', '化毛膏', '羊奶', '蛋黄', '小鱼干'] },
  { key: 'litter', label: '猫砂用品', icon: '🧺', color: '#E8A825', bg: '#FFF6D8', keywords: ['猫砂', '猫砂盆', '猫抓板', '猫窝', '饮水机', '滤芯', '项圈', '航空箱', '猫包', '碗', '除臭', '湿巾', '用品'] },
  { key: 'medical', label: '医疗体检', icon: '🩺', color: '#6E7BF2', bg: '#EEF0FF', keywords: ['疫苗', '驱虫', '体检', '绝育', '看病', '医院', '药', '耳螨', '猫藓', '打针', '挂号', '化验', '医疗'] },
  { key: 'groom', label: '洗护美容', icon: '🫧', color: '#47B8A6', bg: '#E8F8F5', keywords: ['洗澡', '洗护', '剪指甲', '梳毛', '美容', '沐浴露', '剃毛', '刷牙', '洗耳液'] },
  { key: 'toy', label: '玩具其他', icon: '🧶', color: '#B07AF2', bg: '#F5EEFF', keywords: ['玩具', '逗猫棒', '猫爬架', '毛绒', '衣服', '配饰', '激光笔', '寄养', '其他'] }
];

const CATEGORY_MAP = CATEGORIES.reduce((acc, item) => ({ ...acc, [item.key]: item }), {});

function pad2(n) {
  return String(n).padStart(2, '0');
}

function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function monthString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function formatMonthLabel(ym) {
  const [y, m] = String(ym || monthString()).split('-');
  return `${y} 年 ${Number(m)} 月`;
}

function formatMoney(num) {
  const val = Number(num) || 0;
  return val.toFixed(2);
}

function detectCategory(text) {
  const content = String(text || '');
  for (const cat of CATEGORIES) {
    if (cat.keywords.some((kw) => content.includes(kw))) {
      return cat.key;
    }
  }
  return 'toy';
}

function detectCatId(text, cats, fallbackId) {
  const content = String(text || '');
  for (const cat of cats) {
    if (cat.name && content.includes(cat.name)) {
      return cat.id;
    }
  }
  return fallbackId || '';
}

/**
 * AI 一句话智能拆单解析：支持中文自然语言一次识别多笔养猫开销。
 * 例如：「给煤球买了渴望猫粮 328 元，豆腐猫砂 59.9，驱虫 85」
 */
function parseAiSentence(rawText, cats, defaultCatId) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const segments = text
    .split(/[，,。；;\n+＋、]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const results = [];
  const globalCatId = detectCatId(text, cats, defaultCatId);
  const today = todayString();

  segments.forEach((seg, idx) => {
    const amountMatch = seg.match(/(?:¥|￥|花了|花费|用了|共|合计)?\s*(\d+(?:\.\d{1,2})?)\s*(?:元|块|rmb|RMB)?/);
    if (!amountMatch) return;
    const amount = Number(amountMatch[1]);
    if (!amount || amount <= 0 || amount > 99999) return;

    const categoryKey = detectCategory(seg);
    const catId = detectCatId(seg, cats, globalCatId);
    const matchedCat = cats.find((c) => c.id === catId);
    let title = seg
      .replace(/(?:¥|￥)?\s*\d+(?:\.\d{1,2})?\s*(?:元|块|rmb|RMB)?/g, '')
      .replace(/^(今天|昨天|刚才|刚|给|帮|为|买了|买|花了|花费|用了)+/g, '')
      .replace(/^(?:给|为)?/g, '')
      .trim();
    if (matchedCat?.name) {
      title = title.replace(new RegExp(`^${matchedCat.name}(?:的)?`), '').trim();
    }
    if (!title) title = CATEGORY_MAP[categoryKey]?.label || '养喵开销';

    results.push({
      tempId: `ai-${Date.now()}-${idx}`,
      title: title.slice(0, 24),
      amount,
      amountText: formatMoney(amount),
      category: categoryKey,
      categoryLabel: CATEGORY_MAP[categoryKey]?.label || '玩具其他',
      categoryIcon: CATEGORY_MAP[categoryKey]?.icon || '🧶',
      catId: matchedCat ? matchedCat.id : '',
      catName: matchedCat ? matchedCat.name : '全部吾家喵',
      date: today,
      note: seg.slice(0, 60)
    });
  });

  return results;
}

Page({
  data: {
    categories: CATEGORIES,
    cats: [],
    selectedCatId: '',
    currentMonth: monthString(),
    monthLabel: formatMonthLabel(monthString()),
    totalAmountText: '0.00',
    entryCount: 0,
    categorySummary: [],
    groupedEntries: [],
    // AI 记账（一句话 / 扫单）
    showAiSheet: false,
    aiInputText: '',
    aiReceiptImage: '',
    aiAnalyzing: false,
    aiParsedItems: [],
    aiSamplePrompts: [
      '买了猫粮 268 元，猫砂 45 元',
      '疫苗体检 180 元，零食罐头 66',
      '新猫窝 89 元，逗猫棒 19.9'
    ],
    // 手动记账抽屉
    showManualSheet: false,
    manualForm: {
      category: 'food',
      title: '',
      amount: '',
      catId: '',
      date: todayString(),
      note: '',
      receiptImage: ''
    }
  },

  onShow() {
    this.loadData();
  },

  loadData() {
    const cats = getActiveCats(storage.getCats()).map(decorateCat);
    const currentCatId = storage.getCurrentCatId();
    const validSelected = this.data.selectedCatId && cats.some((c) => c.id === this.data.selectedCatId)
      ? this.data.selectedCatId
      : '';
    this.setData({
      cats,
      selectedCatId: validSelected,
      'manualForm.catId': this.data.manualForm.catId || currentCatId || (cats[0]?.id || '')
    }, () => this.computeView());
  },

  computeView() {
    const allEntries = storage.getLedgerEntries();
    const { currentMonth, selectedCatId, cats } = this.data;
    const catMap = cats.reduce((acc, c) => ({ ...acc, [c.id]: c }), {});

    const filtered = allEntries
      .filter((item) => {
        const matchMonth = String(item.date || '').startsWith(currentMonth);
        const matchCat = !selectedCatId || item.catId === selectedCatId;
        return matchMonth && matchCat;
      })
      .sort((a, b) => {
        if (b.date !== a.date) return String(b.date).localeCompare(String(a.date));
        return (b.createdAt || 0) - (a.createdAt || 0);
      });

    let total = 0;
    const byCat = {};
    const groupMap = {};

    filtered.forEach((item) => {
      const amount = Number(item.amount) || 0;
      total += amount;
      const catKey = CATEGORY_MAP[item.category] ? item.category : 'toy';
      byCat[catKey] = (byCat[catKey] || 0) + amount;

      const dateKey = item.date || todayString();
      if (!groupMap[dateKey]) {
        groupMap[dateKey] = { date: dateKey, subtotal: 0, items: [] };
      }
      groupMap[dateKey].subtotal += amount;
      const meta = CATEGORY_MAP[catKey];
      const boundCat = item.catId ? catMap[item.catId] : null;
      groupMap[dateKey].items.push({
        ...item,
        amountText: formatMoney(amount),
        categoryLabel: meta.label,
        categoryIcon: meta.icon,
        categoryBg: meta.bg,
        catName: boundCat ? boundCat.name : (item.catName || '全员共享')
      });
    });

    const categorySummary = CATEGORIES
      .map((meta) => {
        const sum = byCat[meta.key] || 0;
        const percent = total > 0 ? Math.round((sum / total) * 100) : 0;
        return {
          ...meta,
          sum,
          sumText: formatMoney(sum),
          percent
        };
      })
      .filter((item) => item.sum > 0)
      .sort((a, b) => b.sum - a.sum);

    const groupedEntries = Object.values(groupMap)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .map((g) => ({
        ...g,
        subtotalText: formatMoney(g.subtotal)
      }));

    this.setData({
      monthLabel: formatMonthLabel(currentMonth),
      totalAmountText: formatMoney(total),
      entryCount: filtered.length,
      categorySummary,
      groupedEntries
    });
  },

  shiftMonth(event) {
    const delta = Number(event.currentTarget.dataset.delta) || 0;
    const [y, m] = this.data.currentMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    this.setData({ currentMonth: monthString(d) }, () => this.computeView());
  },

  selectFilterCat(event) {
    const id = event.currentTarget.dataset.id || '';
    this.setData({ selectedCatId: id }, () => this.computeView());
  },

  // ---------- AI 扫单 / 一句话记账 ----------
  openAiSheet() {
    this.setData({
      showAiSheet: true,
      aiInputText: '',
      aiReceiptImage: '',
      aiAnalyzing: false,
      aiParsedItems: []
    });
  },

  closeAiSheet() {
    this.setData({ showAiSheet: false });
  },

  onAiTextInput(event) {
    this.setData({ aiInputText: event.detail.value });
  },

  useAiSample(event) {
    const sample = event.currentTarget.dataset.text || '';
    this.setData({ aiInputText: sample }, () => this.runAiParse());
  },

  async scanReceiptBill() {
    try {
      const path = await adapter.chooseImage(['camera', 'album']);
      if (!path) return;
      this.setData({
        showAiSheet: true,
        aiReceiptImage: path,
        aiAnalyzing: true,
        aiParsedItems: []
      });
      // 短暂展示扫描动效后，引导用户核对/语音或一句话补充金额快速入账
      setTimeout(() => {
        this.setData({ aiAnalyzing: false });
        adapter.showToast('账单图已保存，可补充金额或点下方手动核对入账');
      }, 700);
    } catch (error) {
      if (!adapter.isCancel(error)) {
        adapter.showToast('未能读取账单图片，请检查相机或相册权限');
      }
    }
  },

  runAiParse() {
    const text = String(this.data.aiInputText || '').trim();
    if (!text) {
      adapter.showToast('请输入消费描述，如：猫粮 268 元，猫砂 45 元');
      return;
    }
    const defaultCatId = this.data.selectedCatId || storage.getCurrentCatId() || (this.data.cats[0]?.id || '');
    const items = parseAiSentence(text, this.data.cats, defaultCatId);
    if (!items.length) {
      adapter.showToast('未识别到金额数字，请加上如「128元」再试试');
      return;
    }
    this.setData({ aiParsedItems: items });
  },

  removeAiParsedItem(event) {
    const index = Number(event.currentTarget.dataset.index);
    const next = this.data.aiParsedItems.filter((_, i) => i !== index);
    this.setData({ aiParsedItems: next });
  },

  confirmAiParsedItems() {
    const items = this.data.aiParsedItems;
    if (!items.length) {
      return this.runAiParse();
    }
    const receipt = this.data.aiReceiptImage || '';
    const existing = storage.getLedgerEntries();
    const now = Date.now();
    const additions = items.map((item, idx) => ({
      id: `ledger-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      category: item.category,
      title: item.title,
      amount: item.amount,
      catId: item.catId,
      catName: item.catName,
      date: item.date,
      note: item.note,
      receiptImage: receipt,
      source: receipt ? 'ai-scan' : 'ai-text',
      createdAt: now + idx
    }));
    storage.saveLedgerEntries([...additions, ...existing]);
    this.setData({ showAiSheet: false, aiParsedItems: [], aiInputText: '', aiReceiptImage: '' });
    this.computeView();
    adapter.showToast(`已成功记入 ${additions.length} 笔开销`, 'success');
  },

  convertReceiptToManual() {
    const receipt = this.data.aiReceiptImage;
    this.setData({
      showAiSheet: false,
      showManualSheet: true,
      manualForm: {
        category: 'food',
        title: '',
        amount: '',
        catId: this.data.selectedCatId || storage.getCurrentCatId() || (this.data.cats[0]?.id || ''),
        date: todayString(),
        note: '账单扫描记录',
        receiptImage: receipt
      }
    });
  },

  // ---------- 手动记一笔 ----------
  openManualSheet() {
    this.setData({
      showManualSheet: true,
      manualForm: {
        category: 'food',
        title: '',
        amount: '',
        catId: this.data.selectedCatId || storage.getCurrentCatId() || (this.data.cats[0]?.id || ''),
        date: todayString(),
        note: '',
        receiptImage: ''
      }
    });
  },

  closeManualSheet() {
    this.setData({ showManualSheet: false });
  },

  selectManualCategory(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({ 'manualForm.category': key });
  },

  selectManualCat(event) {
    const id = event.currentTarget.dataset.id || '';
    this.setData({ 'manualForm.catId': id });
  },

  onManualInput(event) {
    const field = event.currentTarget.dataset.field;
    this.setData({ [`manualForm.${field}`]: event.detail.value });
  },

  onManualDateChange(event) {
    this.setData({ 'manualForm.date': event.detail.value });
  },

  async pickManualReceipt() {
    try {
      const path = await adapter.chooseImage(['camera', 'album']);
      if (path) this.setData({ 'manualForm.receiptImage': path });
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取图片失败');
    }
  },

  saveManualEntry() {
    const form = this.data.manualForm;
    const amount = Number(form.amount);
    if (!amount || Number.isNaN(amount) || amount <= 0) {
      adapter.showToast('请输入大于 0 的金额');
      return;
    }
    const meta = CATEGORY_MAP[form.category] || CATEGORIES[0];
    const boundCat = this.data.cats.find((c) => c.id === form.catId);
    const entry = {
      id: `ledger-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: meta.key,
      title: String(form.title || '').trim() || meta.label,
      amount: Math.round(amount * 100) / 100,
      catId: boundCat ? boundCat.id : '',
      catName: boundCat ? boundCat.name : '全员共享',
      date: form.date || todayString(),
      note: String(form.note || '').trim(),
      receiptImage: form.receiptImage || '',
      source: 'manual',
      createdAt: Date.now()
    };
    const existing = storage.getLedgerEntries();
    storage.saveLedgerEntries([entry, ...existing]);
    this.setData({
      showManualSheet: false,
      currentMonth: String(entry.date).slice(0, 7)
    }, () => this.computeView());
    adapter.showToast('已记一笔', 'success');
  },

  previewReceipt(event) {
    const url = event.currentTarget.dataset.url;
    if (url) adapter.previewImage(url).catch(() => {});
  },

  async deleteEntry(event) {
    const id = event.currentTarget.dataset.id;
    const title = event.currentTarget.dataset.title || '这笔记录';
    if (!id) return;
    try {
      const res = await adapter.showModal({
        title: '删除账单记录',
        content: `确定删除「${title}」吗？`,
        confirmText: '删除',
        confirmColor: '#F04444'
      });
      if (!res?.confirm) return;
      const next = storage.getLedgerEntries().filter((item) => item.id !== id);
      storage.saveLedgerEntries(next);
      this.computeView();
      adapter.showToast('已删除');
    } catch (error) {
      // 忽略取消
    }
  },

  stopTap() {}
});
