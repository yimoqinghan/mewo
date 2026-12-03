import crypto from 'node:crypto';
import { config } from '../../config.js';
import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { fetchBuffer } from '../../lib/http.js';
import { chatCompletion } from '../../services/ai/chat.js';
import { resolveAssetUrls } from '../../services/assets.js';
import { signGetUrl } from '../../services/storage/index.js';
import { analyzeCatAudioBuffer } from '../../services/cat-audio-analysis.js';
import { extractCatVideoFeatures } from '../../services/cat-video-analysis.js';

const VISION_MODELS = ['qwen4-max', 'kimi-k3', 'hy4-flash', 'tt-6-luna'];
const TEXT_MODELS = ['hy4-flash', 'deepseek-v4.1-flash', 'qwen4-max', 'kimi-k3', 'tt-6-luna'];

function pickModels(preferred) {
  const configured = config.ai.chat.models || [];
  const picked = [];
  for (const id of preferred) {
    if (configured.some((m) => m.id === id)) picked.push(id);
  }
  if (!picked.length && configured[0]?.id) picked.push(configured[0].id);
  return picked.length ? picked.slice(0, 2) : [preferred[0]];
}

function fallbackResult({ catName = '小猫咪', kind = 'image', clues = [], acoustic = null }) {
  const clueText = clues.length ? clues.join('、') : (kind === 'audio' ? '轻柔叫声' : '放松观察');
  if (kind === 'audio' && acoustic) {
    if (!acoustic.hasVocalization) {
      return {
        mode: 'fallback',
        source: 'fallback',
        quote: '嘘……周围有点吵或者我刚才没大声叫，凑近一点再录一次吧～',
        title: '声音偏轻待重录',
        mood: '安静观察',
        moodEmoji: '😺',
        confidence: 72,
        summary: `这段 ${acoustic.totalDurationSec} 秒录音中的有效猫叫声偏弱，${catName}此刻可能只是轻哼或处于安静观望状态。`,
        signals: [
          { label: '声学检测', value: `录音 ${acoustic.totalDurationSec} 秒 · 有效叫声较微弱` },
          { label: '当前情绪', value: '相对平静，暂未发出强烈诉求' },
          { label: '建议操作', value: '凑近猫咪一点重新录制，或勾选下方现场动作线索' }
        ],
        suggestion: '把手机靠近它 30–50 厘米再录一声清晰喵叫，配合勾选尾巴/耳朵动作线索解读会更准。',
        disclaimer: '本解读由 AI 结合生物声学特征趣味生成，不替代专业兽医诊断。'
      };
    }
    if (acoustic.hissScore >= 0.4) {
      return {
        mode: 'fallback',
        source: 'fallback',
        quote: '先别突然靠近我！让我自己待两分钟缓一缓！',
        title: '警觉防备警告',
        mood: '紧张防备',
        moodEmoji: '🙀',
        confidence: 87,
        summary: `录音中检测到明显高频气声/嘶声特征（主频约 ${acoustic.meanPitchHz || '中低'} Hz），${catName}正在通过声音提醒你保持安全距离。`,
        signals: [
          { label: '声学特征', value: `共 ${acoustic.segmentCount} 段发声 · 含高频气声/嘶声` },
          { label: '当前情绪', value: '警惕、略带压力或防备' },
          { label: '核心诉求', value: '需要安静空间与缓冲距离' }
        ],
        suggestion: '放慢动作不要直视或强行抱它，后退半步轻声安抚，等它耳朵回正后再互动。',
        disclaimer: '本解读由 AI 结合生物声学特征趣味生成，不替代专业兽医诊断。'
      };
    }
    if (acoustic.purrScore >= 0.45) {
      return {
        mode: 'fallback',
        source: 'fallback',
        quote: '呼噜呼噜～现在超舒服的，继续摸摸我下巴别停呀～',
        title: '安心呼噜享受中',
        mood: '放松惬意',
        moodEmoji: '😻',
        confidence: 90,
        summary: `录音捕捉到明显的低频呼噜震动（呼噜指数 ${Math.round(acoustic.purrScore * 100)}%），${catName}此刻非常信任你、安全感满满。`,
        signals: [
          { label: '声学特征', value: `低频呼噜韵律 · 有效发声 ${acoustic.activeDurationSec} 秒` },
          { label: '当前情绪', value: '极度放松、满足且依恋你' },
          { label: '核心诉求', value: '希望保持现在的温柔抚摸与陪伴' }
        ],
        suggestion: '顺着毛发轻挠它的下巴或耳后，并对它缓慢眨眼回应这份信任。',
        disclaimer: '本解读由 AI 结合生物声学特征趣味生成，不替代专业兽医诊断。'
      };
    }
    if (acoustic.pitchRegister === 'low') {
      return {
        mode: 'fallback',
        source: 'fallback',
        quote: '喂，我已经叫你好几声啦，快过来看看我到底想要什么嘛！',
        title: '低沉催促表达',
        mood: '有点急切',
        moodEmoji: '😾',
        confidence: 85,
        summary: `检测到 ${acoustic.segmentCount} 段偏低沉的叫声（主频约 ${acoustic.meanPitchHz} Hz），${catName}正在认真向你表达某种明确诉求或轻微不满。`,
        signals: [
          { label: '声学特征', value: `低频约 ${acoustic.meanPitchHz} Hz · 共 ${acoustic.segmentCount} 段发声` },
          { label: '当前情绪', value: '专注表达诉求，带有一点催促' },
          { label: '核心诉求', value: '检查饭碗、水盆、猫砂盆或房门是否关着' }
        ],
        suggestion: '顺着它的视线检查一下食碗、饮水或想去的地方，轻声回应它安抚情绪。',
        disclaimer: '本解读由 AI 结合生物声学特征趣味生成，不替代专业兽医诊断。'
      };
    }
    if (acoustic.pitchRegister === 'high' || acoustic.pitchContour === 'rising') {
      return {
        mode: 'fallback',
        source: 'fallback',
        quote: '咪呀～快看我快看我！是不是要开饭或者陪我玩啦？',
        title: '清亮撒娇呼唤',
        mood: '期待互动',
        moodEmoji: '😻',
        confidence: 88,
        summary: `录音捕捉到 ${acoustic.segmentCount} 段清亮${acoustic.pitchContour === 'rising' ? '且尾音上扬' : ''}的叫声（主频约 ${acoustic.meanPitchHz} Hz），${catName}正积极向你撒娇求关注。`,
        signals: [
          { label: '声学特征', value: `主频 ${acoustic.meanPitchHz} Hz · ${acoustic.segmentCount} 段发声（${acoustic.activeDurationSec} 秒）` },
          { label: '当前情绪', value: '开心、充满期待、亲近意愿高' },
          { label: '核心诉求', value: '想让你摸摸它、拿逗猫棒陪玩或给颗冻干' }
        ],
        suggestion: '立刻用轻柔偏高的声音唤它的名字回应，顺手摸摸头或给一小颗奖励零食。',
        disclaimer: '本解读由 AI 结合生物声学特征趣味生成，不替代专业兽医诊断。'
      };
    }
  }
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
      let acoustic = null;

      if (kind !== 'clues') {
        if (!assetId) throw errors.badRequest('请先上传照片、视频或录音，或选择现场行为线索');
        const asset = await query(
          `select id, object_key, mime, status from asset where id = $1 and owner_user_id = $2`,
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
        } else if (kind === 'audio') {
          try {
            const audioUrl = await signGetUrl(asset.rows[0].object_key);
            const downloaded = await fetchBuffer(audioUrl, {
              timeoutMs: 15000,
              maxBytes: 10 * 1024 * 1024
            });
            acoustic = await analyzeCatAudioBuffer(downloaded.buffer);
          } catch (err) {
            request.log.warn({ err, assetId }, '猫叫录音真实声学分析失败，降级为纯文本线索翻译');
            acoustic = null;
          }
        } else if (kind === 'video') {
          try {
            const videoUrl = await signGetUrl(asset.rows[0].object_key);
            const downloaded = await fetchBuffer(videoUrl, {
              timeoutMs: 20000,
              maxBytes: 30 * 1024 * 1024
            });
            const extracted = await extractCatVideoFeatures(downloaded.buffer);
            signedMediaUrl = extracted.frameDataUrl || null;
            acoustic = extracted.acoustic || null;
          } catch (err) {
            request.log.warn({ err, assetId }, '短视频抽帧/抽音轨失败，降级为文本线索翻译');
            signedMediaUrl = null;
            acoustic = null;
          }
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
        acoustic?.summaryLines?.length
          ? `真实录音生物声学分析结果：\n${acoustic.summaryLines.map((line) => `- ${line}`).join('\n')}`
          : '',
        cleanClues.length ? `现场观察到的动作/声音线索：${cleanClues.join('、')}` : '',
        cleanNote ? `铲屎官补充场景：${cleanNote}` : '',
        acoustic && !acoustic.hasVocalization
          ? '注意：录音中猫叫声很微弱，请在解读中诚实温和地提示声音偏轻，并优先结合现场线索判断。'
          : '',
        '请根据以上信息（以及附带的声学特征或画面，如有），翻译这只小猫咪此刻的心声，只返回 JSON。'
      ].filter(Boolean).join('\n');

      const visionCandidates = pickModels(VISION_MODELS);
      const textCandidates = pickModels(TEXT_MODELS);
      const systemPrompt = buildSystemPrompt();
      let result = null;
      let usedModel = textCandidates[0];

      // 照片或视频关键帧：优先使用支持视觉的多模态模型，单次 12s 超时 + 自动切换备用视觉模型
      if ((kind === 'image' || kind === 'video') && signedMediaUrl) {
        for (const model of visionCandidates) {
          usedModel = model;
          try {
            const visionRes = await chatCompletion({
              model,
              systemPrompt,
              maxTokens: 560,
              timeoutMs: 12000,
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
            result = parseAiResult(visionRes.content, { catName: catInfo.name, kind, clues: cleanClues, acoustic });
            break;
          } catch (err) {
            request.log.warn({ err, model, kind }, '多模态视觉猫语翻译失败，尝试备用模型');
          }
        }
      }

      if (!result) {
        for (const model of textCandidates) {
          usedModel = model;
          try {
            const textRes = await chatCompletion({
              model,
              systemPrompt,
              maxTokens: 560,
              timeoutMs: 10000,
              messages: [{ role: 'user', content: promptLines }]
            });
            result = parseAiResult(textRes.content, { catName: catInfo.name, kind, clues: cleanClues, acoustic });
            break;
          } catch (err) {
            request.log.warn({ err, model }, 'AI 文本猫语翻译失败，尝试备用模型');
          }
        }
      }

      if (!result) {
        result = fallbackResult({ catName: catInfo.name, kind, clues: cleanClues, acoustic });
      }

      if (acoustic) {
        result = {
          ...result,
          acoustic: {
            hasVocalization: acoustic.hasVocalization,
            totalDurationSec: acoustic.totalDurationSec,
            activeDurationSec: acoustic.activeDurationSec,
            segmentCount: acoustic.segmentCount,
            meanPitchHz: acoustic.meanPitchHz,
            pitchRegister: acoustic.pitchRegister,
            pitchContour: acoustic.pitchContour,
            intensity: acoustic.intensity,
            purrScore: acoustic.purrScore,
            hissScore: acoustic.hissScore
          }
        };
      }

      return ok({
        jobId: crypto.randomUUID(),
        status: 'succeeded',
        progress: 100,
        model: usedModel,
        result
      });
    }
  );
}
