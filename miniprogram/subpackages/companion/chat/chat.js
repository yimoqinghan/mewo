const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const { TOP_CHAT_MODELS, personaText } = require('../services/chat');
const { asset } = require('../../../utils/assets');
const { mergeMessages, sortMessages } = require('../utils/chat-history');
const { getActiveCats } = require('../../../utils/cat-archive');
const { decorateCat } = require('../../../utils/cat-profile');

function formatShortTime(timestamp) {
  const ts = Number(timestamp);
  if (!ts) return '';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (sameDay) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function safeMessage(text, role) {
  return {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    text,
    source: 'model-chat',
    createdAt: Date.now()
  };
}

function formatMessageTime(timestamp) {
  const date = new Date(Number(timestamp));
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}年${pad(date.getMonth() + 1)}月${pad(date.getDate())}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const THINKING_LINES = [
  '猫爪正在组织语言…',
  '我先把尾巴绕两圈，再认真回答你…',
  '正在翻找今天最合适的喵喵词…',
  '让我想一句既可爱又不敷衍的话…',
  '耳朵竖起来了，正在听你说…'
];

Page({
  data: {
    viewMode: 'list', // list | room
    conversations: [],
    cats: [],
    currentCat: null,
    messages: [],
    draft: '',
    models: TOP_CHAT_MODELS,
    selectedModelId: TOP_CHAT_MODELS[0].id,
    selectedModel: TOP_CHAT_MODELS[0],
    showModelPicker: false,
    showCatPicker: false,
    lastMessageId: '',
    locked: false,
    isVip: false,
    chatRemaining: null,
    chatDailyLimit: 30,
    assets: { fallbackCat: asset('design-webp/cat-home.webp'), brandCat: asset('brand-cat.png') }
  },

  async onLoad(options) {
    this.requestedCatId = options?.catId || '';
    await this.loadCats();
  },

  async onShow() {
    if (!this.loaded) await this.loadCats();
    else if (this.data.viewMode === 'room' && this.data.currentCat && !this.sending) {
      this.refreshChatHistory(this.data.currentCat.id);
    } else if (this.data.cats.length) {
      this.setData({ conversations: this.buildConversationList(this.data.cats) });
    }
    this.loadQuota();
  },

  buildConversationList(cats = []) {
    const fallback = asset('design-webp/cat-home-cool-stand.webp');
    const items = cats.map((cat) => {
      const decorated = decorateCat(cat);
      const displayAvatar = decorated.avatar3d || decorated.avatar || fallback;
      const is3d = Boolean(decorated.avatar3d || String(displayAvatar).includes('cat-home-cool-stand'));
      const history = sortMessages(storage.getChatMessages(cat.id) || []);
      const last = history[history.length - 1] || null;
      const lastText = last ? String(last.text || '').replace(/\s+/g, ' ') : '还没有聊过天，点我打声招呼吧～';
      const lastTs = Number(last?.createdAt) || 0;
      const pickerMeta = last ? lastText.slice(0, 18) : (decorated.personality || decorated.breed || '点击开始专属聊天');
      return {
        ...decorated,
        avatar: displayAvatar,
        displayAvatar,
        is3d,
        lastMessage: lastText,
        lastTimeText: formatShortTime(lastTs),
        lastTs,
        messageCount: history.length,
        pickerMeta
      };
    });
    return items.sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
  },

  async refreshChatHistory(catId) {
    const messages = await this.loadChatHistory(catId);
    if (this.data.currentCat?.id !== catId) return;
    this.setData({
      messages,
      lastMessageId: this.lastMessageId(messages),
      conversations: this.buildConversationList(this.data.cats)
    });
  },

  async loadQuota() {
    if (!api.isLoggedIn()) return;
    try {
      const data = await api.getQuota();
      const quota = data.quota || {};
      this.setData({
        isVip: Boolean(quota.isVip),
        chatRemaining: quota.chatRemaining,
        chatDailyLimit: quota.chatDailyLimit || 30
      });
    } catch {
      // 额度展示失败不阻塞聊天，发送时仍由服务端校验。
    }
  },

  async loadCats() {
    this.loaded = true;
    let cats = getActiveCats(storage.getCats());
    if (api.isLoggedIn()) {
      try { cats = getActiveCats(await api.syncCats()); }
      catch (error) {
        if (!api.isLoginError(error)) adapter.showToast(error.message || '喵档案加载失败');
      }
    }

    if (!cats.length) {
      this.setData({ cats: [], conversations: [], currentCat: null, locked: true });
      return;
    }

    let storedModelId = storage.getChatModel();
    const migratedKey = 'ym_chat_model_fast_v1';
    if (!adapter.storageGet(migratedKey, '')) {
      adapter.storageSet(migratedKey, '1');
      if (storedModelId === 'kimi-k3') {
        storedModelId = '';
        storage.setChatModel('');
      }
    }
    const selectedModel = TOP_CHAT_MODELS.find((model) => model.id === storedModelId) || TOP_CHAT_MODELS[0];

    const conversations = this.buildConversationList(cats);

    // 若携带指定 catId 则直达专属聊天室，否则默认先进入「喵消息列表」
    if (this.requestedCatId) {
      const target = conversations.find((c) => c.id === this.requestedCatId) || conversations[0];
      const messages = await this.loadChatHistory(target.id);
      this.setData({
        cats: conversations,
        conversations: this.buildConversationList(conversations),
        currentCat: target,
        viewMode: 'room',
        locked: false,
        messages,
        lastMessageId: this.lastMessageId(messages),
        selectedModelId: selectedModel.id,
        selectedModel
      });
      return;
    }

    this.setData({
      cats: conversations,
      conversations,
      currentCat: null,
      viewMode: 'list',
      locked: false,
      messages: [],
      lastMessageId: '',
      selectedModelId: selectedModel.id,
      selectedModel
    });
  },

  async openConversation(event) {
    const catId = event.currentTarget.dataset.id;
    if (!catId) return;
    const target = this.data.cats.find((c) => c.id === catId);
    if (!target) return;
    this.setData({
      currentCat: target,
      viewMode: 'room',
      showModelPicker: false,
      showCatPicker: false,
      messages: this.decorateMessages(sortMessages(storage.getChatMessages(catId) || []))
    });
    const messages = await this.loadChatHistory(catId);
    if (this.data.currentCat?.id !== catId) return;
    this.setData({
      messages,
      lastMessageId: this.lastMessageId(messages),
      conversations: this.buildConversationList(this.data.cats)
    });
  },

  backToList() {
    this.setData({
      viewMode: 'list',
      showModelPicker: false,
      showCatPicker: false,
      conversations: this.buildConversationList(this.data.cats)
    });
  },

  getSavedMessages(catId) {
    const saved = storage.getChatMessages(catId);
    // 清掉早期本地模拟回复，避免它们继续伪装成真实模型对话。
    const messages = Array.isArray(saved) ? saved.filter((item) => item && item.source === 'model-chat' && !item.pending) : [];
    if (messages.length !== saved.length) storage.saveChatMessages(catId, messages);
    return this.decorateMessages(sortMessages(messages));
  },

  normalizeRemoteMessage(item) {
    const rawTime = item.createdAt || item.created_at || Date.now();
    const timestamp = typeof rawTime === 'number' ? rawTime : Date.parse(rawTime);
    return {
      id: item.id || `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      clientMessageId: item.clientMessageId || item.client_message_id || '',
      role: item.role,
      text: item.text || item.content || '',
      source: 'model-chat',
      createdAt: Number.isFinite(timestamp) ? timestamp : Date.now()
    };
  },

  async loadChatHistory(catId) {
    const localMessages = this.getSavedMessages(catId);
    if (!api.isLoggedIn()) return localMessages;
    try {
      const data = await api.listChatMessages(catId, 200);
      let remoteItems = data.items || [];
      const remoteMessages = remoteItems
        .map((item) => this.normalizeRemoteMessage(item))
        .filter((item) => item.text);
      const messagesBeforeImport = mergeMessages(localMessages, remoteMessages);
      const remoteKeys = new Set(remoteMessages.flatMap((item) => [item.id, item.clientMessageId].filter(Boolean)));
      const unsyncedLocalMessages = localMessages.filter((item) => {
        const keys = [item.id, item.clientMessageId].filter(Boolean);
        return keys.length && !keys.some((key) => remoteKeys.has(key));
      });
      // 首次升级或网络中断后，把本地尚未同步的真实聊天记录补回云端。
      if (unsyncedLocalMessages.length) {
        await api.importChatMessages(catId, unsyncedLocalMessages.map((item) => ({
          id: item.id,
          role: item.role,
          text: item.text,
          createdAt: Number(item.createdAt) || Date.now()
        })));
        remoteItems = (await api.listChatMessages(catId, 200)).items || [];
      }
      const messages = this.decorateMessages(mergeMessages(
        messagesBeforeImport,
        remoteItems.map((item) => this.normalizeRemoteMessage(item)).filter((item) => item.text)
      ));
      storage.saveChatMessages(catId, messages);
      return messages;
    } catch (error) {
      if (!api.isLoginError(error)) adapter.showToast(error.message || '聊天记录加载失败，先显示本地记录');
      return localMessages;
    }
  },

  decorateMessages(messages = []) {
    let previousTimestamp = 0;
    return messages.map((item, index) => {
      const timestamp = Number(item.createdAt) || 0;
      const timeLabel = formatMessageTime(timestamp);
      const showTime = Boolean(timeLabel) && (index === 0 || timestamp - previousTimestamp > 5 * 60 * 1000);
      previousTimestamp = timestamp || previousTimestamp;
      const segments = item.role === 'assistant' && !item.pending
        ? this.parseChatSegments(item.text)
        : [{ type: 'speech', text: String(item.text || '') }];
      return { ...item, showTime, timeLabel, segments };
    });
  },

  pickActionEmoji(text = '') {
    const s = String(text || '');
    if (/罐头|冻干|猫条|吃|舔|闻|啃|吞|嘴/.test(s)) return '🐟';
    if (/蹭|抱|踩奶|贴|窝|撒娇|翻肚皮|呼噜/.test(s)) return '🤍';
    if (/睡|困|哈欠|懒腰|闭眼|打盹/.test(s)) return '💤';
    if (/哼|炸毛|瞪|生气|背过身|别过头|心虚|躲/.test(s)) return '😼';
    if (/歪头|看|盯|瞅|眨眼|耳朵|听/.test(s)) return '👀';
    return '🐾';
  },

  /**
   * 将猫咪回复拆分为「普通说话内容 (speech)」与「动作/神态/内心独白 (action)」：
   * 支持中文括号（...）、英文括号(...)、星号 *...*，并兼容流式吐字中尚未闭合的末尾括号。
   */
  parseChatSegments(rawText = '') {
    const text = String(rawText || '');
    if (!text) return [];
    const segments = [];
    const re = /（([^（）\n]{1,120})）|\(([^()\n]{1,120})\)|\*([^*\n]{1,120})\*/g;
    let lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      if (match.index > lastIndex) {
        const speech = text.slice(lastIndex, match.index);
        if (speech) segments.push({ type: 'speech', text: speech });
      }
      const actionText = (match[1] || match[2] || match[3] || '').trim();
      if (actionText) {
        segments.push({ type: 'action', text: `${this.pickActionEmoji(actionText)} ${actionText}` });
      }
      lastIndex = re.lastIndex;
    }
    if (lastIndex < text.length) {
      const tail = text.slice(lastIndex);
      // 兼容流式输出中刚刚吐出左括号尚未闭合的情况，避免先变黑再跳变
      const openIdx = Math.max(tail.lastIndexOf('（'), tail.lastIndexOf('('));
      if (openIdx >= 0 && tail.indexOf('）', openIdx) < 0 && tail.indexOf(')', openIdx) < 0) {
        const before = tail.slice(0, openIdx);
        const partialAction = tail.slice(openIdx + 1).trim();
        if (before) segments.push({ type: 'speech', text: before });
        if (partialAction) segments.push({ type: 'action', text: `${this.pickActionEmoji(partialAction)} ${partialAction}` });
      } else if (tail) {
        segments.push({ type: 'speech', text: tail });
      }
    }
    return segments.length ? segments : [{ type: 'speech', text }];
  },

  async selectCat(event) {
    const catId = event.currentTarget.dataset.id;
    const currentCat = this.data.cats.find((cat) => cat.id === catId);
    if (!currentCat) return;
    const messages = await this.loadChatHistory(catId);
    this.setData({
      currentCat,
      messages,
      lastMessageId: this.lastMessageId(messages),
      conversations: this.buildConversationList(this.data.cats)
    });
  },

  openCatPicker() {
    this.setData({
      cats: this.buildConversationList(this.data.cats),
      showCatPicker: true,
      showModelPicker: false
    });
  },

  closeCatPicker() {
    this.setData({ showCatPicker: false });
  },

  async onPickCat(event) {
    const catId = event.detail?.id;
    this.setData({ showCatPicker: false });
    if (!catId || catId === this.data.currentCat?.id) return;
    const target = this.data.cats.find((cat) => cat.id === catId);
    if (!target) return;
    // 仅切换本页聊天对象及其专属记录，绝不改动外部全局主角
    this.setData({
      currentCat: target,
      messages: this.decorateMessages(sortMessages(storage.getChatMessages(catId) || []))
    });
    const messages = await this.loadChatHistory(catId);
    if (this.data.currentCat?.id !== catId) return;
    this.setData({
      messages,
      lastMessageId: this.lastMessageId(messages),
      conversations: this.buildConversationList(this.data.cats)
    });
  },

  async selectCatFromPicker(event) {
    const index = Number(event.detail.value);
    const target = this.data.cats[index];
    if (!target) return;
    const messages = await this.loadChatHistory(target.id);
    this.setData({
      currentCat: target,
      messages,
      lastMessageId: this.lastMessageId(messages),
      conversations: this.buildConversationList(this.data.cats)
    });
  },

  lastMessageId(messages) {
    const item = messages && messages.length ? messages[messages.length - 1] : null;
    return item ? `message-${item.id}` : '';
  },

  sendQuickPrompt(event) {
    const text = String(event.currentTarget.dataset.text || '').trim();
    if (!text || this.data.sending) return;
    this.setData({ draft: text }, () => this.send());
  },

  toggleModelPicker() {
    this.setData({ showModelPicker: !this.data.showModelPicker });
  },

  selectModel(event) {
    const modelId = event.currentTarget.dataset.id;
    const selectedModel = TOP_CHAT_MODELS.find((model) => model.id === modelId);
    if (!selectedModel) return;
    storage.setChatModel(modelId);
    this.setData({ selectedModelId: modelId, selectedModel, showModelPicker: false });
  },

  onInput(event) {
    this.setData({ draft: event.detail.value });
  },

  async send() {
    const text = String(this.data.draft || '').trim();
    const cat = this.data.currentCat;
    if (!cat || !text || this.sending) return;

    this.sending = true;
    const previousMessages = this.data.messages;
    const userMessage = safeMessage(text, 'user');
    const pending = safeMessage(THINKING_LINES[0], 'assistant');
    const messages = this.decorateMessages([...this.data.messages, userMessage, { ...pending, pending: true }]);
    this.setData({ messages, draft: '', lastMessageId: this.lastMessageId(messages) });
    // 先落本地，避免用户在模型回复完成前离开页面时最后一句话丢失。
    storage.saveChatMessages(cat.id, [...previousMessages, userMessage]);
    let thinkingIndex = 0;
    this.thinkingTimer = setInterval(() => {
      if (!this.sending) return;
      thinkingIndex = (thinkingIndex + 1) % THINKING_LINES.length;
      const nextMessages = this.data.messages.map((item) => item.id === pending.id ? { ...item, text: THINKING_LINES[thinkingIndex] } : item);
      this.setData({ messages: nextMessages, lastMessageId: this.lastMessageId(nextMessages) });
    }, 2200);

    try {
      if (!api.isLoggedIn()) {
        throw Object.assign(new Error('请先登录，才能连接真实聊天模型'), { code: 'LOGIN_REQUIRED' });
      }
      const history = messages
        .filter((item) => !item.pending)
        .slice(-24)
        .map((item) => ({ role: item.role, text: item.text }));

      let targetChars = [];
      let shownCount = 0;
      let streamFinished = false;
      let resolveDrain = null;
      const drainPromise = new Promise((resolve) => { resolveDrain = resolve; });

      const stopTypewriter = () => {
        if (this.typewriterTimer) {
          clearInterval(this.typewriterTimer);
          this.typewriterTimer = null;
        }
      };

      let pauseTicks = 0;
      const startTypewriter = () => {
        if (this.typewriterTimer) return;
        this.typewriterTimer = setInterval(() => {
          if (pauseTicks > 0) {
            pauseTicks -= 1;
            return;
          }
          const backlog = targetChars.length - shownCount;
          if (backlog <= 0) {
            if (streamFinished) {
              stopTypewriter();
              if (resolveDrain) resolveDrain();
            }
            return;
          }
          // 柔和舒缓吐字（58ms/帧，常规严格 1 字，仅超长回复时轻微提速；遇标点自然微停顿更有呼吸感）
          const step = backlog > 90 ? 2 : 1;
          shownCount = Math.min(targetChars.length, shownCount + step);
          const lastChar = targetChars[shownCount - 1] || '';
          if (/[。！？…~～\n]/.test(lastChar) && backlog <= 60) {
            pauseTicks = 2;
          } else if (/[，,、]/.test(lastChar) && backlog <= 60) {
            pauseTicks = 1;
          }
          const displayText = targetChars.slice(0, shownCount).join('');
          const nextMessages = this.decorateMessages(
            messages.map((item) => item.id === pending.id ? { ...item, text: displayText, pending: false } : item)
          );
          this.setData({ messages: nextMessages, lastMessageId: this.lastMessageId(nextMessages) });
        }, 58);
      };

      const sendFn = api.sendChatStream || api.sendChat;
      const result = await sendFn(
        {
          catId: cat.id,
          model: this.data.selectedModel.id,
          messages: history,
          userMessage: { id: userMessage.id, text: userMessage.text, createdAt: userMessage.createdAt }
        },
        {
          onDelta: (piece) => {
            if (!piece) return;
            if (this.thinkingTimer) {
              clearInterval(this.thinkingTimer);
              this.thinkingTimer = null;
            }
            targetChars = targetChars.concat(Array.from(piece));
            startTypewriter();
          }
        }
      );

      const replyText = result.message?.content || result.message?.text || result.text || targetChars.join('');
      if (!replyText) throw new Error('模型没有返回有效回复，请稍后重试');

      // 若走了非流式回退或还有尾部字符未吐完，交由打字机平滑吐完再定稿
      const finalChars = Array.from(replyText);
      if (finalChars.length > targetChars.length) {
        if (this.thinkingTimer) {
          clearInterval(this.thinkingTimer);
          this.thinkingTimer = null;
        }
        targetChars = finalChars;
        startTypewriter();
      }
      streamFinished = true;
      if (shownCount < targetChars.length && this.typewriterTimer) {
        await drainPromise;
      } else {
        stopTypewriter();
      }

      const nextMessages = this.decorateMessages(messages.map((item) => item.id === pending.id ? { ...item, id: result.message?.id || item.id, text: replyText, pending: false, createdAt: result.message?.createdAt ? Date.parse(result.message.createdAt) : Date.now() } : item));
      this.setData({ messages: nextMessages, lastMessageId: this.lastMessageId(nextMessages) });
      storage.saveChatMessages(cat.id, nextMessages);
    } catch (error) {
      const nextMessages = previousMessages;
      this.setData({ messages: nextMessages, draft: text });
      storage.saveChatMessages(cat.id, nextMessages);
      if (error.code === 'UPSTREAM_ERROR' && error.details?.error?.code === 'model_not_found') {
        adapter.showToast('这个聊天模型暂时不可用，请换一个模型');
      } else if (error.code === 'NOT_FOUND' && /v1\/chats/.test(error.message || '')) {
        adapter.showToast('聊天服务尚未部署，请更新服务端');
      } else {
        adapter.showToast(error.message || '回复失败，请再试一次');
      }
    } finally {
      clearInterval(this.thinkingTimer);
      this.thinkingTimer = null;
      clearInterval(this.typewriterTimer);
      this.typewriterTimer = null;
      this.sending = false;
    }
  },

  onUnload() {
    clearInterval(this.thinkingTimer);
    this.thinkingTimer = null;
    clearInterval(this.typewriterTimer);
    this.typewriterTimer = null;
  },

  clearChat() {
    const cat = this.data.currentCat;
    if (!cat || !this.data.messages.length) return;
    adapter.showModal({
      title: `清空和${cat.name}的聊天？`,
      content: '聊天记录会一直保存在云端。清空后，云端记录和当前设备记录都会删除，且无法恢复。',
      confirmText: '清空',
      confirmColor: '#F66E9C'
    }).then((result) => {
      if (!result.confirm) return;
      (api.isLoggedIn() ? api.deleteChatMessages(cat.id) : Promise.resolve())
        .then(() => {
          storage.saveChatMessages(cat.id, []);
          this.setData({ messages: [], lastMessageId: '' });
        })
        .catch((error) => adapter.showToast(error.message || '清空失败，请稍后重试'));
    }).catch(() => {});
  },

  createCat() {
    adapter.navigateTo('/subpackages/profile/cat-edit/cat-edit');
  },

  openCats() {
    adapter.navigateTo('/subpackages/profile/cats/cats');
  },

  back() {
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
  },

  getPersonaText() {
    return personaText(this.data.currentCat || {});
  }
});
