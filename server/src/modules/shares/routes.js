import crypto from 'node:crypto';
import { query } from '../../db/pool.js';
import { ok } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { getUserById } from '../../services/identity.js';

export const SHARE_PLATFORMS = [
  {
    key: 'wechat_friend',
    label: '微信好友',
    icon: 'share-icons/wechat-friend.png',
    protocolMode: 'native_mp',
    badge: '原生直发'
  },
  {
    key: 'wechat_moments',
    label: '朋友圈',
    icon: 'share-icons/wechat-moments.png',
    protocolMode: 'pack_and_paste',
    badge: '存图+文案'
  },
  {
    key: 'xiaohongshu',
    label: '小红书',
    icon: 'share-icons/xiaohongshu.png',
    protocolMode: 'pack_and_paste',
    badge: '种草话题'
  },
  {
    key: 'douyin',
    label: '抖音',
    icon: 'share-icons/douyin.png',
    protocolMode: 'pack_and_paste',
    badge: '爆款标签'
  },
  {
    key: 'weibo',
    label: '微博',
    icon: 'share-icons/weibo.png',
    protocolMode: 'pack_and_paste',
    badge: '超话联动'
  },
  {
    key: 'poster',
    label: '保存原图',
    icon: 'share-icons/poster-save.png',
    protocolMode: 'save_album',
    badge: '高清无损'
  }
];

async function resolveOptionalUser(request) {
  const header = request.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  try {
    const payload = verifyAccessToken(token);
    const user = await getUserById(payload.sub);
    if (!user || user.status !== 'active') return null;
    return user;
  } catch {
    return null;
  }
}

function buildPlatformPackage({ platform, title, content, catName, catBreed, shareCode }) {
  const name = (catName || '我家小喵').trim();
  const breedTag = catBreed ? `#${catBreed.replace(/\s+/g, '')}` : '';
  const cleanTitle = (title || `给${name}拍的言喵大片`).trim();
  const cleanContent = (content || `用言喵给${name}创作的新作品，这也太可爱了吧！`).trim();

  if (platform === 'xiaohongshu') {
    const hashtags = ['#言喵', '#AI萌宠', '#吸猫日常', '#家有萌猫', breedTag].filter(Boolean);
    const headline = `✨ ${cleanTitle}｜${name}今天也萌翻了！`;
    const fullCopy = `${headline}\n\n${cleanContent}\n\n🐾 创作工具：微信小程序搜「言喵」\n${hashtags.join(' ')}`;
    return {
      protocolMode: 'pack_and_paste',
      headline,
      caption: cleanContent,
      hashtags,
      fullCopy,
      steps: [
        '高清图片已自动保存到你的手机相册',
        '小红书爆款种草文案与话题已复制到剪贴板',
        '打开「小红书」点击底部 + 号选图，直接粘贴文案即可发布'
      ],
      tip: '带 #言喵 话题发布，后续可参与言喵创作者内容激励计划'
    };
  }

  if (platform === 'douyin') {
    const hashtags = ['#言喵', '#AI猫咪', '#萌宠成精了', '#铲屎官日常', breedTag].filter(Boolean);
    const headline = `${name}这波颜值能打几分？🐾`;
    const fullCopy = `${headline} ${cleanTitle}\n${hashtags.join(' ')}（同款在微信搜「言喵」）`;
    return {
      protocolMode: 'pack_and_paste',
      headline,
      caption: cleanContent,
      hashtags,
      fullCopy,
      steps: [
        '高清作品已保存到相册',
        '抖音热门吸睛文案与话题标签已复制',
        '打开「抖音」点击 + 号选择相册图文/配乐，粘贴文案即可发布'
      ],
      tip: '搭配轻快卡点音乐发图文，互动率和完播率更高哦'
    };
  }

  if (platform === 'weibo') {
    const hashtags = ['#言喵AI萌宠#', '#晒出你的猫#', '#每日吸猫#'];
    const headline = `${hashtags[0]} ${cleanTitle}`;
    const fullCopy = `${headline}\n${cleanContent} 大家快来夸夸我家${name}～ ${hashtags.slice(1).join(' ')}`;
    return {
      protocolMode: 'pack_and_paste',
      headline,
      caption: cleanContent,
      hashtags,
      fullCopy,
      steps: [
        '高清作品已保存到相册',
        '微博超话格式文案已复制到剪贴板',
        '打开「微博」发博选图并直接粘贴即可'
      ],
      tip: '带上 #言喵AI萌宠# 超话更容易被同好发现'
    };
  }

  if (platform === 'wechat_moments') {
    const hashtags = ['#言喵', '#吸猫日常'];
    const headline = `今日份可爱由「${name}」承包 🐾`;
    const fullCopy = `${cleanTitle} ✨\n${cleanContent}`;
    return {
      protocolMode: 'pack_and_paste',
      headline,
      caption: cleanContent,
      hashtags,
      fullCopy,
      steps: [
        '高清作品已保存到相册，朋友圈文案已自动复制',
        '也可以直接点右上角「···」原生转发到朋友圈',
        '或打开朋友圈从相册选图并粘贴文案发布'
      ],
      tip: `专属分享归因码：${shareCode}`
    };
  }

  if (platform === 'wechat_friend') {
    return {
      protocolMode: 'native_mp',
      headline: cleanTitle,
      caption: cleanContent,
      hashtags: [],
      fullCopy: `${cleanTitle} - ${cleanContent}`,
      steps: ['直接选择微信好友或群聊发送言喵卡片'],
      tip: '好友点击卡片即可直接进入言喵查看'
    };
  }

  return {
    protocolMode: 'save_album',
    headline: cleanTitle,
    caption: cleanContent,
    hashtags: ['#言喵'],
    fullCopy: `${cleanTitle}\n${cleanContent} #言喵`,
    steps: ['高清作品已保存到系统相册，可自由分享到任意平台'],
    tip: `归因码：${shareCode}`
  };
}

export default async function shareRoutes(app) {
  /** 获取支持的社媒平台配置 */
  app.get('/platforms', async () => ok({ platforms: SHARE_PLATFORMS }));

  /** 准备平台专属分发包（生成平台适配文案、话题与推广归因码并落库） */
  app.post(
    '/prepare',
    {
      schema: {
        body: {
          type: 'object',
          required: ['targetType', 'targetId', 'platform'],
          properties: {
            targetType: { type: 'string', enum: ['work', 'post', 'cat', 'notice'] },
            targetId: { type: 'string', minLength: 1, maxLength: 80 },
            catId: { type: ['string', 'null'] },
            platform: {
              type: 'string',
              enum: ['wechat_friend', 'wechat_moments', 'xiaohongshu', 'douyin', 'weibo', 'poster']
            },
            title: { type: 'string', maxLength: 100 },
            content: { type: 'string', maxLength: 600 },
            catName: { type: 'string', maxLength: 40 },
            catBreed: { type: 'string', maxLength: 40 }
          }
        }
      }
    },
    async (request) => {
      const viewer = await resolveOptionalUser(request);
      const b = request.body;
      const shareCode = `sh_${crypto.randomBytes(5).toString('hex')}`;
      const pkg = buildPlatformPackage({
        platform: b.platform,
        title: b.title,
        content: b.content,
        catName: b.catName,
        catBreed: b.catBreed,
        shareCode
      });

      await query(
        `insert into social_share_record (
           share_code, user_id, target_type, target_id, cat_id,
           platform, generated_caption, hashtags, protocol_mode
         ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          shareCode,
          viewer?.id || null,
          b.targetType,
          b.targetId,
          b.catId || null,
          b.platform,
          pkg.fullCopy,
          pkg.hashtags,
          pkg.protocolMode
        ]
      );

      return ok({
        shareCode,
        platform: b.platform,
        ...pkg
      });
    }
  );

  /** 归因点击回流统计（公开） */
  app.post('/track/:shareCode', async (request) => {
    await query(
      'update social_share_record set clicks = clicks + 1 where share_code = $1',
      [request.params.shareCode]
    );
    return ok({ tracked: true });
  });

  /** 我的传播统计（需登录，为内容变现与达人激励提供数据） */
  app.get('/stats', { preHandler: app.authenticate }, async (request) => {
    const res = await query(
      `select platform, count(*)::int as shares, coalesce(sum(clicks), 0)::int as clicks
       from social_share_record
       where user_id = $1
       group by platform`,
      [request.user.id]
    );
    const totalShares = res.rows.reduce((s, r) => s + r.shares, 0);
    const totalClicks = res.rows.reduce((s, r) => s + r.clicks, 0);
    return ok({ totalShares, totalClicks, byPlatform: res.rows });
  });
}
