import crypto from 'node:crypto';
import { config } from '../../config.js';
import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { chatCompletion } from '../../services/ai/chat.js';
import { resolveAssetUrls } from '../../services/assets.js';

const PREFERRED_MODELS = ['deepseek-v4.1-flash', 'qwen4-max', 'kimi-k3', 'hy4-flash', 'tt-6-luna'];

function pickTranslationModel() {
  const configured = config.ai.chat.models || [];
  for (const id of PREFERRED_MODELS) {
    if (configured.some((m) => m.id === id)) return id;
  }
  return configured[0]?.id || 'deepseek-v4.1-flash';
}

function fallbackResult({ catName = '小猫咪', kind = 'image', clues = [] }) {
  const clueText = clues.length ? clues.join('、') : (kind === 'audio' ? '轻柔叫声' : '放松观察');
  return {
    mode: 'fallback',
    source: 'fallback',
    quote: kind === 'audio'
      ? '喵呜～快看我一眼嘛，我有件很重要的事想和你贴贴！'
      : '我正盯着你呢，手里的活先放一放，来摸摸我头顶吧～',
    title: kind === 'audio' ? '主动呼唤你' : '求关注贴贴中',
    mood: '期待互动',
    moodEmoji: '😻',
    confidence: 84,
    summary: `结合「${clueText}」的表现，${catName}此刻更像是在主动向你发出互动信号，状态放松且带着一点期待。`,
    signals: [
      { label: kind === 'audio' ? '声调特征' : '动作姿态', value: clues[0] || (kind === 'audio' ? '短促清亮、带有上扬尾音' : '身体舒展、目光锁定你的方向') },
      { label: '当前情绪', value: '偏积极、信赖感高，想要得到回应' },
      { label: '可能诉求', value: clues[1] || '想让你陪玩一会儿、摸摸下巴或给点小零食' }
    ],
    suggestion: '先轻声叫它的名字并缓慢眨眼回应，再蹲下伸出手背让它主动蹭你。',
    disclaimer: '本解读由 AI 结合猫咪行为学趣味生成，不替代专业兽医诊断。'
  };
}

function buildSystemPrompt() {
  return [
    '你是「言喵」App 的资深猫咪行为学与人猫翻译 AI。你的任务是帮铲屎官读懂小猫咪此刻的内心潜台词。',
    '必须只返回一个合法 JSON 对象，不要输出 Markdown 代码块或任何多余解释。JSON 结构如下：',
    '{',
    '  "quote": "猫咪第一人称内心独白（16到42字），生动、可爱、带一点小傲娇或撒娇，贴合当下线索",',
    '  "title": "4到6字核心情绪标题，如：求贴贴撒娇中 / 好奇侦察中 / 肚子饿催饭中",',
    '  "mood": "4字情绪标签，如：开心粘人 / 放松惬意 / 略带警觉 / 撒娇催饭",',
    '  "moodEmoji": "1个最贴切的 emoji，如 😻 😼 🥺 😺 🙀 😴",',
    '  "confidence": 85,',
    '  "summary": "45到85字的行为学解读：结合画面/声音/动作线索与猫咪性格说明为什么它这样想",',
    '  "signals": [',
    '    { "label": "动作/声音", "value": "12到24字具体线索解读" },',
    '    { "label": "情绪状态", "value": "12到24字情绪分析" },',
    '    { "label": "核心诉求", "value": "12到24字它此刻最想要什么" }',
    '  ],',
    '  "suggestion": "28到55字给铲屎官的实操回应建议（具体、温柔、易做）"',
    '}',
    '注意：绝对不要把猫称为“主子”，请称呼其名字或“小猫咪/它”；confidence 为 72 到 96 的整数。'
  ].join('\n');
}

function parseAiResult(raw, fallbackCtx) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const jsonText = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
  const parsed = JSON.parse(jsonText);

  const pick = (k, fb, max = 140) => {
    const val = String(parsed?.[k] || '').trim().replace(/\s+/g, ' ');
    return (val || fb).slice(0, max);
  };
  const fb = fallbackResult(fallbackCtx);
  const rawSignals = Array.isArray(parsed?.signals) ? parsed.signals : [];
  const signals = rawSignals
    .slice(0, 3)
    .map((item, idx) => ({
      label: String(item?.label || fb.signals[idx]?.label || '线索').trim().slice(0, 12),
      value: String(item?.value || fb.signals[idx]?.value || '').trim().slice(0, 48)
    }))
    .filter((item) => item.value);

  const conf = Number(parsed?.confidence);
  return {
    mode: 'ai',
    source: 'ai',
    quote: pick('quote', fb.quote, 80),
    title: pick('title', fb.title, 18),
    mood: pick('mood', fb.mood, 12),
    moodEmoji: pick('moodEmoji', fb.moodEmoji, 4),
    confidence: Number.isFinite(conf) ? Math.max(70, Math.min(98, Math.round(conf))) : fb.confidence,
    summary: pick('summary', fb.summary, 160),
    signals: signals.length ? signals : fb.signals,
    suggestion: pick('suggestion', fb.suggestion, 120),
    disclaimer: '本解读由 AI 结合猫咪行为学趣味生成，不替代专业兽医诊断。'
  };
}

export default async function catTranslationRoutes(app) {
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
          additionalProperties: false,
          properties: {
            catId: { type: 'string', format: 'uuid' },
            assetId: { type: 'string', format: 'uuid' },
            kind: { type: 'string', enum: ['video', 'image', 'audio', 'clues'] },
            clues: {
              type: 'array',
              maxItems: 8,
              items: { type: 'string', maxLength: 24 }
            },
            note: { type: 'string', maxLength: 160 }
          }
        }
      }
    },
    async (request) => {
      const { catId, assetId, kind = 'video', clues = [], note = '' } = request.body;
      let signedMediaUrl = null;

      if (kind !== 'clues') {
        if (!assetId) throw errors.badRequest('请先上传照片、视频或录音，或选择现场行为线索');
        const asset = await query(
          `select id, mime, status from asset where id = $1 and owner_user_id = $2`,
          [assetId, request.user.id]
        );
        if (!asset.rows.length || asset.rows[0].status !== 'ready') {
          throw errors.badRequest(kind === 'audio' ? '录音尚未上传完成，请重试' : '素材尚未上传完成，请重试');
        }
        const mime = asset.rows[0].mime;
        const validAudio = mime.startsWith('audio/');
        const validImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mime);
        if (kind === 'audio' ? !validAudio : kind === 'image' ? !validImage : mime !== 'video/mp4') {
          throw errors.badRequest(
            kind === 'audio' ? '暂时只支持音频录音' : kind === 'image' ? '暂时只支持 JPG、PNG 或 WebP 图片' : '暂时只支持 MP4 视频'
          );
        }
        if (kind === 'image') {
          const urlMap = await resolveAssetUrls([assetId]);
          signedMediaUrl = urlMap.get(assetId) || null;
        }
      }

      let catInfo = { name: '小猫咪', breed: '', personality: '', traits: [] };
      if (catId) {
        const cat = await query(
          `select name, breed, personality, traits from cat where id = $1 and user_id = $2 and archived_at is null`,
          [catId, request.user.id]
        );
        if (!cat.rows.length) throw errors.notFound('猫咪档案不存在');
        catInfo = {
          name: cat.rows[0].name || '小猫咪',
          breed: cat.rows[0].breed || '',
          personality: cat.rows[0].personality || '',
          traits: Array.isArray(cat.rows[0].traits) ? cat.rows[0].traits : []
        };
      }

      const cleanClues = (Array.isArray(clues) ? clues : []).map((s) => String(s || '').trim()).filter(Boolean);
      const cleanNote = String(note || '').trim();
      const kindLabel = kind === 'image' ? '拍摄的照片' : kind === 'video' ? '拍摄的短视频' : kind === 'audio' ? '录制的喵叫声音' : '现场行为线索';

      const promptLines = [
        `翻译类型：${kindLabel}`,
        `猫咪名字：${catInfo.name}`,
        catInfo.breed ? `品种：${catInfo.breed}` : '',
        catInfo.personality ? `平时性格：${catInfo.personality}` : '',
        catInfo.traits.length ? `性格标签：${catInfo.traits.join('、')}` : '',
        cleanClues.length ? `现场观察到的动作/声音线索：${cleanClues.join('、')}` : '',
        cleanNote ? `铲屎官补充场景：${cleanNote}` : '',
        '请根据以上信息（以及附带的画面，如有），翻译这只小猫咪此刻的心声，只返回 JSON。'
      ].filter(Boolean).join('\n');

      const model = pickTranslationModel();
      const systemPrompt = buildSystemPrompt();
      let result = null;

      // 如果是照片且拿到签名地址，先尝试多模态视觉输入；若上游模型不支持图片则自动降级为纯文本推演
      if (kind === 'image' && signedMediaUrl) {
        try {
          const visionRes = await chatCompletion({
            model,
            systemPrompt,
            maxTokens: 1400,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: promptLines },
                  { type: 'image_url', image_url: { url: signedMediaUrl } }
                ]
              }
            ]
          });
          result = parseAiResult(visionRes.content, { catName: catInfo.name, kind, clues: cleanClues });
        } catch (err) {
          request.log.warn({ err }, '多模态视觉猫语翻译降级为文本推演');
        }
      }

      if (!result) {
        try {
          const textRes = await chatCompletion({
            model,
            systemPrompt,
            maxTokens: 1400,
            messages: [{ role: 'user', content: promptLines }]
          });
          result = parseAiResult(textRes.content, { catName: catInfo.name, kind, clues: cleanClues });
        } catch (err) {
          request.log.warn({ err }, 'AI 猫语翻译失败，返回兜底结果');
          result = fallbackResult({ catName: catInfo.name, kind, clues: cleanClues });
        }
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
