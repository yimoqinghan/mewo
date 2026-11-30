import { config } from '../../config.js';
import { ok, errors } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { chatCompletion } from '../../services/ai/chat.js';
import { recordAiUsage } from '../../services/ai-metering.js';

const PREFERRED_FORTUNE_MODELS = [
  'deepseek-v4.1-flash',
  'kimi-k3',
  'qwen4-max',
  'hy4-flash',
  'tt-6-luna',
  'kimi-k3.1-pro'
];

const HEXAGRAMS = ['䷀', '䷊', '䷍', '䷞', '䷳', '䷸', '䷁', '䷌', '䷖', '䷡', '䷢', '䷱'];

function pickFortuneModel(requestedModel) {
  const configured = config.ai.chat.models || [];
  if (requestedModel && configured.some((m) => m.id === requestedModel)) {
    return requestedModel;
  }
  for (const id of PREFERRED_FORTUNE_MODELS) {
    if (configured.some((m) => m.id === id)) return id;
  }
  return configured[0]?.id || 'kimi-k3';
}

function buildFortuneSystemPrompt() {
  return [
    '你是「言喵」App 里的中式玄黄道观黑猫道长「喵老仙」，身着杏黄八卦道袍、手持拂尘，神秘笃定又温柔可爱。',
    '用户摇出了六爻铜钱并写下心事，请你根据用户所问的内容，认真推演一则专属灵签。',
    '必须只返回一个合法 JSON 对象，不要输出任何额外说明或 Markdown 代码块。JSON 字段如下：',
    '{',
    '  "level": "上上签 | 上签 | 中上签 | 中吉签 之一",',
    '  "hexagram": "易经六十四卦 Unicode 卦符之一，如 ䷀ ䷊ ䷍ ䷞ ䷳ ䷸ ䷌ ䷱",',
    '  "hexName": "卦名与四字意象，例如：乾为天 · 龙跃云津",',
    '  "sign": "四字签题，例如：云开见喵",',
    '  "poem": "两句押韵古风签诗，每句7字，用逗号和句号隔开，例如：云散月明照高台，金铃一响福自来。",',
    '  "text": "65到105字的解签正文：必须直接紧扣用户的具体问题，语气神秘笃定又温柔治愈，可自然带出一两处猫咪意象，不要空泛套话",',
    '  "good": "3个宜做事项，用 · 连接，例如：主动推进 · 表达心意 · 吸猫充电",',
    '  "avoid": "2个忌做事项，用 · 连接，例如：反复内耗 · 犹豫错失",',
    '  "luckyColor": "开运色（4字以内），例如：曜夜紫金",',
    '  "luckyItem": "开运吉物（8字以内），例如：小铃铛 / 暖茶",',
    '  "pawNote": "喵老仙落爪批注（16字以内俏皮短句），例如：本仙已盖爪认证，放手去办喵！"',
    '}',
    '注意：不得称呼猫为“主子”，不得出现迷信恐吓或消极诅咒，整体温暖鼓舞又有仪式感。'
  ].join('\n');
}

function parseFortuneJson(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const jsonText = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
  const parsed = JSON.parse(jsonText);

  const pick = (key, fallback, maxLen = 120) => {
    const val = String(parsed?.[key] || '').trim().replace(/\s+/g, ' ');
    return (val || fallback).slice(0, maxLen);
  };

  const levelRaw = pick('level', '上签', 10);
  const level = ['上上签', '上签', '中上签', '中吉签'].includes(levelRaw) ? levelRaw : '上签';
  const hexRaw = pick('hexagram', '', 4);
  const hexagram = hexRaw || HEXAGRAMS[Math.floor(Math.random() * HEXAGRAMS.length)];

  return {
    level,
    hexagram,
    hexName: pick('hexName', '地天泰 · 星轨和合', 24),
    sign: pick('sign', '星月映喵', 12),
    poem: pick('poem', '星河初转照心台，一爪轻落好梦来。', 48),
    text: pick('text', '所问之事正悄然转向明朗，不妨顺着直觉稳步向前，好消息正在路上。', 180),
    good: pick('good', '顺势推进 · 温柔表达 · 吸猫充电', 40),
    avoid: pick('avoid', '反复内耗 · 急于求成', 32),
    luckyColor: pick('luckyColor', '星雾浅蓝', 16),
    luckyItem: pick('luckyItem', '小铃铛 / 热茶', 20),
    pawNote: pick('pawNote', '本仙已盖爪认证，放手去办喵！', 28)
  };
}

export default async function fortuneRoutes(app) {
  app.post(
    '/',
    {
      config: {
        rateLimit: { max: 20, timeWindow: '1 minute' }
      },
      schema: {
        body: {
          type: 'object',
          required: ['question'],
          properties: {
            question: { type: 'string', minLength: 1, maxLength: 120 },
            catName: { type: 'string', maxLength: 40 },
            yaoPattern: { type: 'string', maxLength: 32 },
            model: { type: 'string', maxLength: 64 }
          }
        }
      }
    },
    async (request) => {
      const question = String(request.body.question || '').trim();
      if (!question) throw errors.badRequest('请先写下心中所问');

      const catName = String(request.body.catName || '').trim();
      const yaoPattern = String(request.body.yaoPattern || '').trim();
      const model = pickFortuneModel(request.body.model);

      const userPrompt = [
        `求签者心事：${question}`,
        catName ? `身旁陪伴的小猫咪叫「${catName}」` : '',
        yaoPattern ? `刚刚三掷铜钱所得六爻：${yaoPattern}` : '',
        `今日日期：${new Date().toISOString().slice(0, 10)}`,
        '请只返回 JSON。'
      ].filter(Boolean).join('\n');

      let userId = null;
      const authHeader = request.headers.authorization || '';
      if (authHeader.startsWith('Bearer ')) {
        try {
          userId = verifyAccessToken(authHeader.slice(7).trim())?.sub || null;
        } catch {
          userId = null;
        }
      }

      const startedAt = Date.now();
      let completion;
      try {
        completion = await chatCompletion({
          model,
          systemPrompt: buildFortuneSystemPrompt(),
          messages: [{ role: 'user', content: userPrompt }],
          maxTokens: 1600
        });
      } catch (error) {
        recordAiUsage({
          userId,
          productModule: 'play',
          productFeature: 'fortune',
          provider: 'lk888',
          model,
          status: 'failed',
          latencyMs: Date.now() - startedAt,
          errorCode: error?.code || 'UPSTREAM_ERROR'
        });
        throw error;
      }

      recordAiUsage({
        userId,
        productModule: 'play',
        productFeature: 'fortune',
        provider: 'lk888',
        model,
        status: 'succeeded',
        promptTokens: completion.usage?.prompt_tokens || 0,
        completionTokens: completion.usage?.completion_tokens || 0,
        cachedTokens: completion.usage?.prompt_tokens_details?.cached_tokens || 0,
        totalTokens: completion.usage?.total_tokens ?? null,
        latencyMs: Date.now() - startedAt,
        providerRequestId: completion.providerJobId
      });

      let fortune;
      try {
        fortune = parseFortuneJson(completion.content);
      } catch (err) {
        request.log.warn({ err, content: completion.content }, '喵老仙 AI 返回 JSON 解析失败');
        throw errors.upstream('喵老仙刚才走神了，请再摇一次');
      }

      return ok({
        fortune,
        model,
        source: 'ai'
      });
    }
  );
}
