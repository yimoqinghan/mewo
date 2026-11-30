import crypto from 'node:crypto';
import { config } from '../../config.js';
import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { chatCompletion } from '../../services/ai/chat.js';

const PREFERRED_MODELS = ['deepseek-v4.1-flash', 'qwen4-max', 'kimi-k3', 'hy4-flash', 'tt-6-luna'];

function pickSpeechModel() {
  const configured = config.ai.chat.models || [];
  for (const id of PREFERRED_MODELS) {
    if (configured.some((m) => m.id === id)) return id;
  }
  return configured[0]?.id || 'deepseek-v4.1-flash';
}

function fallbackCatSpeech(text, catName = '小猫咪') {
  const clean = String(text || '').trim().slice(0, 240);
  const isAsk = /[?？]$/.test(clean);
  return {
    mode: 'fallback',
    source: 'fallback',
    text: isAsk ? '喵呜～？咪呀——喵？' : '喵呜～咕噜噜～咪呀！',
    toneGuide: isAsk ? '短促两声，尾音轻轻上扬' : '声调柔和，前轻后拖长约 2 秒',
    bodyAction: `放低身姿，对着${catName}缓慢眨眼 2 次并轻声唤它`,
    meaning: `把「${clean || '想和你贴贴'}」转化为猫咪更容易感到亲近与安心的柔和韵律。`,
    audioUrl: null,
    disclaimer: '猫咪对语调与肢体语言更敏感，配合温柔神态效果更好哦。'
  };
}

function buildSpeechSystemPrompt() {
  return [
    '你是「言喵」App 的人话转猫语 AI 教练。你要帮铲屎官把想说的话，翻译成最容易让猫咪听懂、产生亲近感的喵语拟声 + 语调与肢体配合。',
    '必须只返回一个合法 JSON 对象，不要输出 Markdown 代码块或任何多余文字：',
    '{',
    '  "text": "拟声喵语（10到28字，包含喵呜、咪呀、咕噜、颤音等节奏感符号，如：喵呜～咪呀、咕噜噜～）",',
    '  "toneGuide": "语调与发声节奏提示（10到24字，如：声调偏高轻柔 · 尾音微微上扬）",',
    '  "bodyAction": "配合的肢体动作建议（14到32字，如：配合缓慢眨眼 3 次，轻轻拍一下膝盖）",',
    '  "meaning": "猫咪视角的理解解析（24到52字，说明这样发声与动作会传递什么友好信号）"',
    '}',
    '注意：不得称呼猫为“主子”，语气温暖有趣。'
  ].join('\n');
}

function parseSpeechJson(raw, text, catName) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const jsonText = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
  const parsed = JSON.parse(jsonText);
  const fb = fallbackCatSpeech(text, catName);
  const pick = (k, fallback, max = 100) => {
    const val = String(parsed?.[k] || '').trim().replace(/\s+/g, ' ');
    return (val || fallback).slice(0, max);
  };
  return {
    mode: 'ai',
    source: 'ai',
    text: pick('text', fb.text, 48),
    toneGuide: pick('toneGuide', fb.toneGuide, 40),
    bodyAction: pick('bodyAction', fb.bodyAction, 60),
    meaning: pick('meaning', fb.meaning, 100),
    audioUrl: null,
    disclaimer: '猫咪对语调与肢体语言更敏感，配合温柔神态效果更好哦。'
  };
}

export default async function catSpeechRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  app.post(
    '/',
    {
      config: {
        rateLimit: { max: 25, timeWindow: '1 minute' }
      },
      schema: {
        body: {
          type: 'object',
          required: ['text'],
          additionalProperties: false,
          properties: {
            catId: { type: 'string', format: 'uuid' },
            text: { type: 'string', minLength: 1, maxLength: 240 }
          }
        }
      }
    },
    async (request) => {
      let catName = '小猫咪';
      let personality = '';
      if (request.body.catId) {
        const cat = await query(
          `select name, personality from cat where id = $1 and user_id = $2 and archived_at is null`,
          [request.body.catId, request.user.id]
        );
        if (!cat.rows.length) throw errors.notFound('猫咪档案不存在');
        catName = cat.rows[0].name || '小猫咪';
        personality = cat.rows[0].personality || '';
      }

      const model = pickSpeechModel();
      const userPrompt = [
        `铲屎官想对「${catName}」说的话：${request.body.text}`,
        personality ? `小猫咪平时的性格：${personality}` : '',
        '请只返回 JSON。'
      ].filter(Boolean).join('\n');

      let result;
      try {
        const res = await chatCompletion({
          model,
          systemPrompt: buildSpeechSystemPrompt(),
          maxTokens: 1200,
          messages: [{ role: 'user', content: userPrompt }]
        });
        result = parseSpeechJson(res.content, request.body.text, catName);
      } catch (err) {
        request.log.warn({ err }, 'AI 人话转喵语失败，返回兜底结果');
        result = fallbackCatSpeech(request.body.text, catName);
      }

      return ok({
        jobId: crypto.randomUUID(),
        status: 'succeeded',
        progress: 100,
        model,
        result
      });
    }
  );
}
