import crypto from 'node:crypto';
import { config } from '../../config.js';
import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { chatCompletion } from '../../services/ai/chat.js';
import {
  VOICE_STYLES,
  normalizeVoiceStyle,
  createCatSpeechAudioUrl,
  verifyCatSpeechAudioQuery,
  synthesizeCatMeowWav
} from '../../services/cat-speech-audio.js';

const PREFERRED_MODELS = ['hy4-flash', 'deepseek-v4.1-flash', 'qwen4-max', 'kimi-k3', 'tt-6-luna'];

function pickSpeechModels() {
  const configured = config.ai.chat.models || [];
  const picked = [];
  for (const id of PREFERRED_MODELS) {
    if (configured.some((m) => m.id === id)) picked.push(id);
  }
  if (!picked.length && configured[0]?.id) picked.push(configured[0].id);
  return picked.length ? picked.slice(0, 2) : ['hy4-flash'];
}

function attachAudioFields(result, seedText) {
  const voiceStyle = normalizeVoiceStyle(result.voiceStyle, `${seedText} ${result.text} ${result.toneGuide}`);
  const audioUrl = createCatSpeechAudioUrl({
    text: result.text,
    voiceStyle,
    seedText
  });
  return {
    ...result,
    voiceStyle,
    audioUrl
  };
}

function fallbackCatSpeech(text, catName = '小猫咪') {
  const clean = String(text || '').trim().slice(0, 240);
  const voiceStyle = normalizeVoiceStyle('', clean);

  const presets = {
    food: {
      text: '咪！咪呀～喵呜！喵呜～',
      toneGuide: '轻快明亮两连音 · 尾音上扬带期待',
      bodyAction: `轻敲一下饭碗或拿出一颗冻干，笑着唤${catName}过来`,
      meaning: `把「${clean || '开饭啦'}」转化为猫咪最敏感的轻快召唤节奏，立刻吸引它跑向饭碗。`
    },
    warning: {
      text: '唔——喵！唔、喵。',
      toneGuide: '声调偏低平稳 · 短促有力不吼叫',
      bodyAction: `动作放慢，轻轻把${catName}抱离现场并递上猫抓板转移注意力`,
      meaning: `把「${clean || '不可以哦'}」转为低沉克制的提醒音，让它知道界限同时不产生恐惧。`
    },
    play: {
      text: '咪呀！咕噜～咪！喵呜！',
      toneGuide: '清脆雀跃颤音 · 节奏活泼有弹性',
      bodyAction: `轻轻晃动逗猫棒或玩具，蹲下向${catName}发出玩耍邀请`,
      meaning: `把「${clean || '一起来玩'}」转成充满狩猎趣味的轻快颤音，迅速点燃它的互动兴致。`
    },
    question: {
      text: '咪呀？喵呜～？咪？',
      toneGuide: '短促清亮两三声 · 尾音明显上扬',
      bodyAction: `歪头轻唤${catName}的名字，配合缓慢眨眼等待它的回应`,
      meaning: `把「${clean || '在干嘛呢'}」化作温柔好奇的问候语调，引导它主动回应你。`
    },
    comfort: {
      text: '呼噜噜～呜——喵呜～',
      toneGuide: '舒缓低柔拉长 · 带有安抚呼噜震动',
      bodyAction: `放低身姿，对${catName}缓慢眨眼 3 次，轻抚头顶后安静离开`,
      meaning: `把「${clean || '乖乖等我'}」转成稳定安心的低柔呼噜韵律，减少它的分离焦虑。`
    },
    affection: {
      text: '喵呜～咕噜噜～咪呀～',
      toneGuide: '声调轻柔偏高 · 尾音温柔拖长 2 秒',
      bodyAction: `蹲低身姿，对${catName}缓慢眨眼 2 次并伸出手背示意贴贴`,
      meaning: `把「${clean || '想和你贴贴'}」转化为猫咪更容易感到亲近与安心的柔和韵律。`
    }
  };

  const chosen = presets[voiceStyle] || presets.affection;
  return attachAudioFields(
    {
      mode: 'fallback',
      source: 'fallback',
      ...chosen,
      voiceStyle,
      disclaimer: '猫咪对语调与肢体语言更敏感，配合温柔神态效果更好哦。'
    },
    clean
  );
}

function buildSpeechSystemPrompt() {
  return [
    '你是「言喵」App 的人话转猫语 AI 教练。你要帮铲屎官把想说的话，翻译成最容易让猫咪听懂的喵语拟声 + 语调与肢体配合。',
    '核心原则：',
    '1. 猫咪每次只能接收 1 个当下最清晰的信号。如果用户输入较长或夹杂多种情绪，请先提炼「当下最强烈、最核心的 1 个沟通意图」来决定 voiceStyle，不要面面俱到地和稀泥。',
    '2. 情绪必须忠实于用户原意：如果用户在生气、责备或制止（如“很生气、臭猫、不可以、别抓”），voiceStyle 必须选 warning，拟声词保持低沉简短克制；如果是亲昵撒娇式反问（如“今天想爸爸了么？”“怎么这么乖呀？”），属于温柔互动，voiceStyle 应选 affection 而非质问型 question；只有真正好奇寻找或询问状况（如“你在哪呢？”“怎么了？”）才选 question。',
    '3. 你的输出会直接驱动后端的真实猫叫样本拼接引擎，请用简洁自然的拟声词组合（6到22字，灵活使用 喵、咪、呜、呀、咕噜、呼噜 以及 ～、？、！、， 控制节奏）。',
    '必须只返回一个合法 JSON 对象，不要输出 Markdown 代码块或任何多余文字：',
    '{',
    '  "text": "拟声喵语（6到22字，不同情绪的节奏与用词应明显区分）",',
    `  "voiceStyle": "从 ${VOICE_STYLES.join(' / ')} 中选 1 个最贴合核心意图的英文标签",`,
    '  "toneGuide": "语调与发声节奏提示（10到24字，如：声调偏低平稳 · 短促有力）",',
    '  "bodyAction": "配合的肢体动作建议（14到32字，具体易执行）",',
    '  "meaning": "对铲屎官说明猫咪会如何理解这句话（24到52字，统一称用户为“你”、称猫为“它”，人称清晰不混淆）"',
    '}',
    '注意：不得称呼猫为“主子”，不要暴力恐吓猫咪。'
  ].join('\n');
}

function trimCleanly(value, max) {
  const str = String(value || '').trim().replace(/\s+/g, ' ');
  if (str.length <= max) return str;
  const sliced = str.slice(0, max);
  const lastPunct = Math.max(
    sliced.lastIndexOf('。'),
    sliced.lastIndexOf('！'),
    sliced.lastIndexOf('？'),
    sliced.lastIndexOf('，'),
    sliced.lastIndexOf('、'),
    sliced.lastIndexOf('；')
  );
  if (lastPunct >= Math.floor(max * 0.55)) {
    return sliced.slice(0, lastPunct + 1);
  }
  return `${sliced.slice(0, Math.max(1, max - 1))}…`;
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
    return trimCleanly(val || fallback, max);
  };
  const voiceStyle = normalizeVoiceStyle(parsed?.voiceStyle, `${text} ${parsed?.text || ''}`);
  return attachAudioFields(
    {
      mode: 'ai',
      source: 'ai',
      text: pick('text', fb.text, 48),
      voiceStyle,
      toneGuide: pick('toneGuide', fb.toneGuide, 40),
      bodyAction: pick('bodyAction', fb.bodyAction, 60),
      meaning: pick('meaning', fb.meaning, 100),
      disclaimer: '猫咪对语调与肢体语言更敏感，配合温柔神态效果更好哦。'
    },
    text
  );
}

export default async function catSpeechRoutes(app) {
  /**
   * 供小程序 InnerAudioContext 直接播放的签名猫语 WAV 流式接口。
   * 使用 HMAC 签名校验（小程序音频播放器无法携带 Authorization 请求头），
   * 同时支持 HTTP Range 请求以兼容 iOS AVPlayer。
   */
  app.get('/audio.wav', async (request, reply) => {
    const verified = verifyCatSpeechAudioQuery(request.query || {});
    if (!verified) {
      return reply.code(403).send({
        ok: false,
        error: { code: 'AUDIO_EXPIRED', message: '喵语音频链接已过期，请重新翻译' }
      });
    }

    const { buffer } = synthesizeCatMeowWav(verified);
    const total = buffer.length;
    const rangeHeader = String(request.headers.range || '');

    reply
      .header('content-type', 'audio/wav')
      .header('accept-ranges', 'bytes')
      .header('cache-control', 'private, max-age=3600');

    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
    if (match) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : total - 1;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= total) {
        return reply.code(416).header('content-range', `bytes */${total}`).send();
      }
      end = Math.min(end, total - 1);
      const chunk = buffer.subarray(start, end + 1);
      return reply
        .code(206)
        .header('content-range', `bytes ${start}-${end}/${total}`)
        .header('content-length', String(chunk.length))
        .send(chunk);
    }

    return reply
      .header('content-length', String(total))
      .send(buffer);
  });

  app.post(
    '/',
    {
      preHandler: app.authenticate,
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

      const candidateModels = pickSpeechModels();
      const userPrompt = [
        `铲屎官想对「${catName}」说的话：${request.body.text}`,
        personality ? `小猫咪平时的性格：${personality}` : '',
        '请只返回 JSON。'
      ].filter(Boolean).join('\n');

      let result = null;
      let usedModel = candidateModels[0];
      for (const model of candidateModels) {
        usedModel = model;
        try {
          const res = await chatCompletion({
            model,
            systemPrompt: buildSpeechSystemPrompt(),
            maxTokens: 360,
            timeoutMs: 8000,
            messages: [{ role: 'user', content: userPrompt }]
          });
          result = parseSpeechJson(res.content, request.body.text, catName);
          break;
        } catch (err) {
          request.log.warn({ err, model }, 'AI 人话转喵语超时或失败，尝试切换备用模型');
        }
      }

      if (!result) {
        result = fallbackCatSpeech(request.body.text, catName);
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
