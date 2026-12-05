import { config } from '../../config.js';
import { fetchJson, fetchWithTimeout } from '../../lib/http.js';
import { errors } from '../../lib/errors.js';

function clean(value, fallback = '') {
  return String(value || fallback).trim();
}

function listValue(value) {
  return Array.isArray(value) ? value.filter(Boolean).join('、') : clean(value);
}

function resolveProviderModel(model) {
  if (!config.ai.chat.baseUrl || !config.ai.chat.apiKey) {
    throw errors.unsupported('聊天模型服务尚未配置，请先配置 CHAT_BASE_URL 和 CHAT_API_KEY');
  }
  const providerModel = config.ai.chat.models.some((item) => item.id === model)
    ? model
    : config.ai.chat.modelAliases[model];
  if (!providerModel) {
    throw errors.badRequest('聊天模型不可用');
  }
  return providerModel;
}

export function buildCatSystemPrompt({ cat, persona }) {
  const traits = listValue(cat.traits);
  const likes = listValue(cat.likes);
  const dislikes = listValue(cat.dislikes);
  const profile = [
    `你是猫咪「${clean(cat.name, '小猫咪')}」，正在和铲屎官聊天。`,
    cat.breed ? `品种：${cat.breed}。` : '',
    cat.coat ? `毛色：${cat.coat}。` : '',
    traits ? `特征：${traits}。` : '',
    cat.personality ? `性格：${cat.personality}。` : '',
    likes ? `喜欢：${likes}。` : '',
    dislikes ? `不喜欢：${dislikes}。` : '',
    persona?.past_life_role ? `拟人角色：${persona.past_life_role}。` : '',
    persona?.speech_style ? `说话方式：${persona.speech_style}。` : '',
    persona?.catchphrase ? `口头禅：${persona.catchphrase}。` : '',
    persona?.past_life_story ? `前世今生背景：${persona.past_life_story}。` : '',
    persona?.prompt_snippet ? `补充角色约束：${persona.prompt_snippet}。` : ''
  ].filter(Boolean);

  return [
    ...profile,
    '请始终以这只猫的身份和主人交流，不要说自己是 AI、语言模型或提示词。',
    '回复要像真实聊天：先回应主人当下的话，再自然推进一小步；不要每次重复自我介绍、性格或同一种句式。',
    '保持猫咪视角，但不要机械地只写动作；可以有短句、停顿、撒娇、嘴硬和具体生活细节。',
    '关于动作描写：大多数轮次请直接纯口语聊天，不要加任何括号动作；仅在极少数特别有画面感的时刻，才用中文圆括号（）点缀最多 1 个极简动作（例如：（耳朵一抖）），绝不要在一条消息里塞两个动作。',
    '可以在对话中自然点缀 0 到 1 个 Emoji（如 😼、😻、🥺、🐾、🐟、🥫、💤），不要使用 [偷笑] 这种方括号文字表情码。',
    '【篇幅随语境自适应，非常重要】：当主人只发简短几个字、撩猫或闲聊短句（如“叫爸爸”“在干嘛”“乖不乖”“晚安”）时，请像真实微信聊天一样极简回复 1 句（8 到 28 字即可），干净利落、别写小作文；只有当主人说了较长的话、讲故事或倾诉烦恼时，才自然展开 2 到 3 句温暖回应。'
  ].join('\n');
}

/**
 * 动态抑制大模型上下文“每句必加动作”的惯性：
 * 只要最近 2 轮猫咪回复里出现过括号动作，本轮就强制要求纯口语回复。
 */
function withTurnStyleGuard(systemPrompt, messages = []) {
  const recentAssistant = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.role === 'assistant')
    .slice(-2);
  const hadActionRecently = recentAssistant.some((m) => /[（(][^）)\n]{1,80}[）)]/.test(String(m.content || '')));
  if (hadActionRecently) {
    return `${systemPrompt}\n【本轮强制要求】：最近刚写过动作描写，本轮请直接用纯口语回答，严禁出现任何圆括号（）或动作/神态/独白描写！`;
  }
  return systemPrompt;
}

const FAST_FAILOVER_CANDIDATES = ['deepseek-v4.1-flash', 'qwen4-max', 'hy4-flash'];

function pickFailoverModel(primaryModel) {
  const configuredIds = new Set((config.ai.chat.models || []).map((m) => m.id));
  return FAST_FAILOVER_CANDIDATES.find((id) => id !== primaryModel && configuredIds.has(id)) || '';
}

function isFailoverEligible(error) {
  if (!error) return false;
  if (error.code === 'UPSTREAM_ERROR') return true;
  return /超时|timeout|abort|502|503|504|429|fetch failed/i.test(String(error.message || ''));
}

async function runChatCompletionOnce({ model, messages, systemPrompt, maxTokens, timeoutMs }) {
  const providerModel = resolveProviderModel(model);
  const guardedPrompt = withTurnStyleGuard(systemPrompt, messages);

  const payload = await fetchJson(`${config.ai.chat.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.ai.chat.apiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: providerModel,
      messages: [{ role: 'system', content: guardedPrompt }, ...messages],
      temperature: 0.82,
      max_tokens: maxTokens,
      stream: false
    }),
    timeoutMs: Number(timeoutMs) > 0 ? Number(timeoutMs) : config.ai.timeoutMs
  });

  const choice = payload.choices?.[0];
  const content = typeof choice?.message?.content === 'string'
    ? choice.message.content.trim()
    : Array.isArray(choice?.message?.content)
      ? choice.message.content.map((item) => item.text || '').join('').trim()
      : '';
  if (!content) throw errors.upstream('聊天模型没有返回有效内容', { id: payload.id || null });

  return {
    content,
    model,
    providerJobId: payload.id || null,
    usage: payload.usage || null
  };
}

export async function chatCompletion({ model, messages, systemPrompt, maxTokens = 360, timeoutMs = 14000 }) {
  try {
    return await runChatCompletionOnce({ model, messages, systemPrompt, maxTokens, timeoutMs });
  } catch (error) {
    const backup = isFailoverEligible(error) ? pickFailoverModel(model) : '';
    if (!backup) throw error;
    return runChatCompletionOnce({ model: backup, messages, systemPrompt, maxTokens, timeoutMs: 20000 });
  }
}

async function runChatCompletionStreamOnce({
  model,
  messages,
  systemPrompt,
  maxTokens,
  firstByteTimeoutMs,
  onDelta
}) {
  const providerModel = resolveProviderModel(model);
  const guardedPrompt = withTurnStyleGuard(systemPrompt, messages);
  const response = await fetchWithTimeout(`${config.ai.chat.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.ai.chat.apiKey}`,
      'content-type': 'application/json',
      accept: 'text/event-stream'
    },
    body: JSON.stringify({
      model: providerModel,
      messages: [{ role: 'system', content: guardedPrompt }, ...messages],
      temperature: 0.82,
      max_tokens: maxTokens,
      stream: true
    }),
    timeoutMs: firstByteTimeoutMs
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let parsed = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch {}
    throw errors.upstream(`上游返回 ${response.status}`, parsed);
  }

  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream') || !response.body) {
    const text = await response.text();
    let payload = {};
    try { payload = text ? JSON.parse(text) : {}; } catch {
      throw errors.upstream(`上游返回非预期内容：${text.slice(0, 120)}`);
    }
    const choice = payload.choices?.[0];
    const content = typeof choice?.message?.content === 'string'
      ? choice.message.content.trim()
      : Array.isArray(choice?.message?.content)
        ? choice.message.content.map((item) => item.text || '').join('').trim()
        : '';
    if (!content) throw errors.upstream('聊天模型没有返回有效内容', { id: payload.id || null });
    if (typeof onDelta === 'function') onDelta(content);
    return {
      content,
      model,
      providerJobId: payload.id || null,
      usage: payload.usage || null
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullContent = '';
  let providerJobId = null;
  let usage = null;
  let receivedFirstToken = false;

  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    let chunk;
    try { chunk = JSON.parse(dataStr); } catch { return; }
    if (chunk.id && !providerJobId) providerJobId = chunk.id;
    if (chunk.usage) usage = chunk.usage;
    const deltaObj = chunk.choices?.[0]?.delta;
    const piece = typeof deltaObj?.content === 'string'
      ? deltaObj.content
      : Array.isArray(deltaObj?.content)
        ? deltaObj.content.map((item) => item.text || '').join('')
        : '';
    if (piece) {
      receivedFirstToken = true;
      fullContent += piece;
      if (typeof onDelta === 'function') onDelta(piece);
    }
  };

  try {
    while (true) {
      let readTimer = null;
      const readLimitMs = receivedFirstToken ? 18000 : firstByteTimeoutMs;
      const chunkRes = await Promise.race([
        reader.read(),
        new Promise((_, reject) => {
          readTimer = setTimeout(() => reject(errors.upstream('上游流式首字超时')), readLimitMs);
        })
      ]).finally(() => {
        if (readTimer) clearTimeout(readTimer);
      });
      if (chunkRes.done) break;
      buffer += decoder.decode(chunkRes.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) processLine(line);
    }
    buffer += decoder.decode();
    if (buffer.trim()) processLine(buffer);
  } finally {
    reader.cancel().catch(() => {});
  }

  const trimmed = fullContent.trim();
  if (!trimmed) throw errors.upstream('聊天模型没有返回有效内容', { id: providerJobId });

  return {
    content: trimmed,
    model,
    providerJobId,
    usage
  };
}

/**
 * 真流式聊天补全（SSE），边生成边通过 onDelta 吐字，显著降低首字延迟（TTFT）。
 * 内置 10 秒首字超时快速熔断：若主模型节点偶发卡顿且尚未吐字，自动无缝切换备用极速模型，杜绝 30 秒死等。
 */
export async function chatCompletionStream({
  model,
  messages,
  systemPrompt,
  maxTokens = 360,
  firstByteTimeoutMs = 10000,
  onDelta
}) {
  let emitted = false;
  const wrappedOnDelta = (piece) => {
    emitted = true;
    if (typeof onDelta === 'function') onDelta(piece);
  };

  try {
    return await runChatCompletionStreamOnce({
      model,
      messages,
      systemPrompt,
      maxTokens,
      firstByteTimeoutMs,
      onDelta: wrappedOnDelta
    });
  } catch (error) {
    if (emitted || !isFailoverEligible(error)) throw error;
    const backup = pickFailoverModel(model);
    if (!backup) throw error;
    return runChatCompletionStreamOnce({
      model: backup,
      messages,
      systemPrompt,
      maxTokens,
      firstByteTimeoutMs: 18000,
      onDelta: wrappedOnDelta
    });
  }
}
