import { query, withTransaction } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { invalidateAuthUserCache } from '../../plugins/auth.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';
import { adminAuthenticate, recordAdminAudit, requireRoles } from '../auth.js';

function computeCatAge(birthday, storedAge) {
  if (birthday) {
    const d = new Date(birthday);
    if (!Number.isNaN(d.getTime())) {
      const now = new Date();
      let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
      if (now.getDate() < d.getDate()) months -= 1;
      if (months < 0) return '刚出生';
      if (months === 0) return '未满1个月';
      const years = Math.floor(months / 12);
      const remMonths = months % 12;
      if (years === 0) return `${remMonths}个月`;
      return remMonths > 0 ? `${years}岁${remMonths}个月` : `${years}岁`;
    }
  }
  return storedAge || '';
}

function formatFallbackUserName(displayName, providers = [], id = '') {
  if (displayName && String(displayName).trim()) return String(displayName).trim();
  const suffix = String(id || '').slice(-4).toUpperCase();
  if (providers.includes('wechat_mp')) return `微信用户·${suffix}`;
  if (providers.includes('douyin_mp')) return `抖音用户·${suffix}`;
  return `言喵用户·${suffix}`;
}

export default async function adminUserRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  /** 分页检索用户列表，含多端身份、猫咪数、作品数、AI 消耗与今日额度 */
  app.get('/', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 20));
    const q = String(request.query?.q || '').trim();
    const status = String(request.query?.status || '').trim();
    const accountTier = String(request.query?.accountTier || '').trim();
    const sortBy = String(request.query?.sortBy || 'created_at').trim();

    const ORDER_MAP = {
      created_at: 'u.created_at desc',
      recent_active: 'last_login_at desc nulls last, u.created_at desc',
      ai_cost: 'ai_cost_fen desc, ai_tokens desc, u.created_at desc',
      works: 'work_count desc, u.created_at desc',
      cats: 'cat_count desc, u.created_at desc'
    };
    const orderSql = ORDER_MAP[sortBy] || ORDER_MAP.created_at;

    const conditions = [
      `not (
        coalesce(u.display_name, '') ilike '%冒烟测试%'
        or exists (
          select 1 from user_identity ui_smoke
          where ui_smoke.user_id = u.id
            and (ui_smoke.provider_uid like 'smoke-%' or ui_smoke.provider_uid like 'idtest-%')
        )
      )`
    ];
    const values = [];
    let idx = 1;

    if (q) {
      conditions.push(`(
        u.display_name ilike $${idx}
        or u.phone ilike $${idx}
        or u.id::text ilike $${idx}
        or u.admin_note ilike $${idx}
        or exists (select 1 from unnest(u.tags) t where t ilike $${idx})
      )`);
      values.push(`%${q}%`);
      idx += 1;
    }
    if (status && ['active', 'disabled'].includes(status)) {
      conditions.push(`u.status = $${idx}`);
      values.push(status);
      idx += 1;
    }
    if (accountTier && ['free', 'vip'].includes(accountTier)) {
      conditions.push(`u.account_tier = $${idx}`);
      values.push(accountTier);
      idx += 1;
    }

    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await query(`select count(*)::int as total from app_user u ${whereSql}`, values);
    const total = countRes.rows[0]?.total || 0;

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select
         u.id, u.display_name, u.avatar_url, u.phone, u.status,
         u.account_tier, u.vip_expires_at, u.admin_note, u.tags,
         u.meow_coins, u.companion_days,
         u.created_at, u.updated_at,
         q.image_daily_limit, q.image_used_today, q.chat_daily_limit, q.chat_used_today,
         q.paid_credits, q.quota_date,
         coalesce((select count(*)::int from cat c where c.user_id = u.id and c.archived_at is null), 0) as cat_count,
         coalesce((select count(*)::int from work w where w.user_id = u.id and w.deleted_at is null), 0) as work_count,
         coalesce((select count(*)::int from community_post cp where cp.user_id = u.id and cp.status <> 'deleted'), 0) as community_post_count,
         coalesce((select array_agg(distinct ui.provider) from user_identity ui where ui.user_id = u.id), '{}') as providers,
         (select max(ui.last_login_at) from user_identity ui where ui.user_id = u.id) as last_login_at,
         coalesce((select sum(a.estimated_cost_fen)::float from ai_usage_log a where a.user_id = u.id), 0) as ai_cost_fen,
         coalesce((select sum(a.total_tokens)::bigint from ai_usage_log a where a.user_id = u.id), 0) as ai_tokens
       from app_user u
       left join user_quota q on q.user_id = u.id
       ${whereSql}
       order by ${orderSql}
       limit $${idx} offset $${idx + 1}`,
      values
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const items = await Promise.all(
      listRes.rows.map(async (r) => {
        const isToday = r.quota_date && new Date(r.quota_date).toISOString().slice(0, 10) === todayStr;
        return {
          id: r.id,
          displayName: formatFallbackUserName(r.display_name, r.providers || [], r.id),
          avatarUrl: await resolveUserAvatarUrl(r.avatar_url),
          phone: r.phone || null,
          status: r.status,
          accountTier: r.account_tier || 'free',
          vipExpiresAt: r.vip_expires_at || null,
          adminNote: r.admin_note || '',
          tags: r.tags || [],
          isMock: (r.providers || []).includes('plaza_mock') || (r.tags || []).includes('广场Mock测试账号'),
          meowCoins: r.meow_coins ?? 0,
          companionDays: r.companion_days ?? 1,
          providers: r.providers || [],
          catCount: r.cat_count || 0,
          workCount: r.work_count || 0,
          communityPostCount: r.community_post_count || 0,
          aiCostFen: Number(r.ai_cost_fen || 0),
          aiTokens: Number(r.ai_tokens || 0),
          quota: {
            imageDailyLimit: r.image_daily_limit ?? 3,
            imageUsedToday: isToday ? (r.image_used_today || 0) : 0,
            chatDailyLimit: r.chat_daily_limit ?? 30,
            chatUsedToday: isToday ? (r.chat_used_today || 0) : 0,
            paidCredits: r.paid_credits || 0
          },
          lastLoginAt: r.last_login_at,
          createdAt: r.created_at,
          updatedAt: r.updated_at
        };
      })
    );
    return ok({ total, page, pageSize, items });
  });

  /** 完整用户资料详情：基础档案、身份、猫咪列表、发布作品、AI 分产品消耗、额度流水 */
  app.get('/:id', async (request) => {
    const userId = request.params.id;
    const userRes = await query(
      `select u.*, q.image_daily_limit, q.image_used_today, q.chat_daily_limit, q.chat_used_today,
              q.paid_credits, q.quota_date
       from app_user u
       left join user_quota q on q.user_id = u.id
       where u.id = $1`,
      [userId]
    );
    const u = userRes.rows[0];
    if (!u) throw errors.notFound('用户不存在');

    const [identitiesRes, catsRes, worksRes, communityPostsRes, aiByProductRes, ledgerRes, addressesRes] = await Promise.all([
      query(
        `select id, provider, provider_uid, union_id, last_login_at, created_at
         from user_identity where user_id = $1 order by created_at asc`,
        [userId]
      ),
      query(
        `select c.id, c.name, c.breed, c.coat, c.gender, c.age, c.birthday::text as birthday,
                c.traits, c.personality, c.likes, c.dislikes,
                c.avatar_asset_id, c.is_default, c.archived_at, c.created_at, c.updated_at,
                p.past_life_role, p.past_life_story, p.speech_style, p.catchphrase,
                p.prompt_snippet, p.voice_id, p.status as persona_status,
                coalesce((select count(*)::int from work w where c.id = any(w.cat_ids) and w.deleted_at is null), 0) as work_count,
                coalesce((select count(*)::int from chat_message m where m.cat_id = c.id), 0) as chat_count,
                coalesce((select count(*)::int from cat_share s where s.cat_id = c.id and s.revoked_at is null and s.expires_at > now()), 0) as active_share_count
         from cat c
         left join cat_persona p on p.cat_id = c.id
         where c.user_id = $1
         order by c.is_default desc, c.created_at desc`,
        [userId]
      ),
      query(
        `select w.id, w.template_key, w.title, w.body, w.cover_asset_id, w.visibility,
                w.featured, w.moderation_status, w.moderation_note, w.saved_at, w.created_at,
                j.result->>'mime' as output_mime,
                plaza.id as plaza_post_id,
                plaza.status as plaza_status
         from work w
         left join generation_job j on j.id = w.job_id
         left join lateral (
           select cp.id, cp.status
           from community_post cp
           where cp.work_id = w.id
           order by (cp.status = 'published') desc, cp.updated_at desc
           limit 1
         ) plaza on true
         where w.user_id = $1 and w.deleted_at is null
         order by w.featured desc, w.created_at desc
         limit 60`,
        [userId]
      ),
      query(
        `select p.id, p.cat_id, p.work_id, p.title, p.content, p.tags,
                p.image_asset_ids, p.like_count, p.favorite_count, p.comment_count,
                p.status, p.created_at, p.updated_at,
                c.name as cat_name, c.breed as cat_breed
         from community_post p
         left join cat c on c.id = p.cat_id
         where p.user_id = $1
         order by p.created_at desc
         limit 60`,
        [userId]
      ),
      query(
        `select product_module, product_feature, model,
                count(*)::int as calls,
                coalesce(sum(total_tokens), 0)::bigint as tokens,
                coalesce(sum(image_count), 0)::int as images,
                coalesce(sum(video_seconds), 0)::float as video_seconds,
                coalesce(sum(estimated_cost_fen), 0)::float as cost_fen
         from ai_usage_log
         where user_id = $1
         group by product_module, product_feature, model
         order by cost_fen desc`,
        [userId]
      ),
      query(
        `select id, delta, reason, ref_id, balance_after, created_at
         from credit_ledger
         where user_id = $1
         order by created_at desc
         limit 30`,
        [userId]
      ),
      query(
        `select id, recipient_name, phone, province, city, district, detail_address,
                latitude, longitude, tag, is_default, created_at, updated_at
         from user_address
         where user_id = $1
         order by is_default desc, updated_at desc`,
        [userId]
      )
    ]);

    const assetIds = [
      ...catsRes.rows.map((c) => c.avatar_asset_id),
      ...worksRes.rows.map((w) => w.cover_asset_id),
      ...communityPostsRes.rows.flatMap((p) => (Array.isArray(p.image_asset_ids) ? p.image_asset_ids : []))
    ].filter(Boolean);
    const [urlMap, userAvatarUrl] = await Promise.all([
      resolveAssetUrls(assetIds, { preview: true }),
      resolveUserAvatarUrl(u.avatar_url)
    ]);

    return ok({
      user: {
        id: u.id,
        displayName: formatFallbackUserName(u.display_name, identitiesRes.rows.map((i) => i.provider), u.id),
        avatarUrl: userAvatarUrl,
        phone: u.phone || null,
        status: u.status,
        accountTier: u.account_tier || 'free',
        vipExpiresAt: u.vip_expires_at || null,
        adminNote: u.admin_note || '',
        tags: u.tags || [],
        meowCoins: u.meow_coins ?? 0,
        companionDays: u.companion_days ?? 1,
        createdAt: u.created_at,
        updatedAt: u.updated_at,
        quota: {
          imageDailyLimit: u.image_daily_limit ?? 3,
          imageUsedToday: u.image_used_today ?? 0,
          chatDailyLimit: u.chat_daily_limit ?? 30,
          chatUsedToday: u.chat_used_today ?? 0,
          paidCredits: u.paid_credits ?? 0
        }
      },
      identities: identitiesRes.rows.map((i) => ({
        id: i.id,
        provider: i.provider,
        providerUid: i.provider_uid,
        unionId: i.union_id,
        lastLoginAt: i.last_login_at,
        createdAt: i.created_at
      })),
      cats: catsRes.rows.map((c) => ({
        id: c.id,
        name: c.name,
        breed: c.breed || '',
        coat: c.coat || '',
        gender: c.gender || '',
        age: computeCatAge(c.birthday, c.age),
        birthday: c.birthday || null,
        traits: c.traits || [],
        personality: c.personality || '',
        likes: c.likes || [],
        dislikes: c.dislikes || [],
        pastLifeRole: c.past_life_role || '',
        pastLifeStory: c.past_life_story || '',
        speechStyle: c.speech_style || '',
        catchphrase: c.catchphrase || '',
        promptSnippet: c.prompt_snippet || '',
        voiceId: c.voice_id || '',
        personaStatus: c.persona_status || 'draft',
        workCount: c.work_count || 0,
        chatCount: c.chat_count || 0,
        activeShareCount: c.active_share_count || 0,
        avatarUrl: c.avatar_asset_id ? urlMap.get(c.avatar_asset_id) || null : null,
        isDefault: c.is_default,
        archivedAt: c.archived_at,
        createdAt: c.created_at,
        updatedAt: c.updated_at
      })),
      works: worksRes.rows.map((w) => ({
        id: w.id,
        templateKey: w.template_key,
        title: w.title,
        body: w.body,
        coverUrl: w.cover_asset_id ? urlMap.get(w.cover_asset_id) || null : null,
        outputMime: w.output_mime || 'image/png',
        visibility: w.visibility,
        inPlaza: w.plaza_status === 'published',
        plazaPostId: w.plaza_post_id || null,
        plazaStatus: w.plaza_status || null,
        featured: Boolean(w.featured),
        moderationStatus: w.moderation_status || 'approved',
        moderationNote: w.moderation_note || '',
        saved: Boolean(w.saved_at),
        createdAt: w.created_at
      })),
      communityPosts: communityPostsRes.rows.map((p) => {
        const imageIds = Array.isArray(p.image_asset_ids) ? p.image_asset_ids : [];
        const images = imageIds
          .map((id) => ({ assetId: id, url: urlMap.get(id) || null }))
          .filter((img) => Boolean(img.url));
        return {
          id: p.id,
          catId: p.cat_id,
          catName: p.cat_name || '未知猫咪',
          catBreed: p.cat_breed || '',
          workId: p.work_id || null,
          title: p.title || '无标题笔记',
          content: p.content || '',
          tags: Array.isArray(p.tags) ? p.tags : [],
          coverUrl: images[0]?.url || null,
          images,
          likeCount: Number(p.like_count || 0),
          favoriteCount: Number(p.favorite_count || 0),
          commentCount: Number(p.comment_count || 0),
          status: p.status || 'published',
          createdAt: p.created_at,
          updatedAt: p.updated_at
        };
      }),
      aiUsageBreakdown: aiByProductRes.rows.map((r) => ({
        productModule: r.product_module,
        productFeature: r.product_feature,
        model: r.model,
        calls: r.calls,
        tokens: Number(r.tokens || 0),
        images: r.images || 0,
        videoSeconds: Number(r.video_seconds || 0),
        costFen: Number(r.cost_fen || 0)
      })),
      ledger: ledgerRes.rows,
      addresses: addressesRes.rows.map((a) => ({
        id: a.id,
        recipientName: a.recipient_name,
        phone: a.phone,
        province: a.province || '',
        city: a.city || '',
        district: a.district || '',
        detailAddress: a.detail_address,
        fullAddress: [a.province, a.city, a.district, a.detail_address].filter(Boolean).join(''),
        latitude: a.latitude ?? null,
        longitude: a.longitude ?? null,
        tag: a.tag || '',
        isDefault: Boolean(a.is_default),
        updatedAt: a.updated_at
      }))
    });
  });

  /** 维护用户资料：昵称、手机号、状态、VIP等级/到期日、运营备注、标签 */
  app.patch(
    '/:id',
    {
      preHandler: requireRoles('operator', 'support'),
      schema: {
        body: {
          type: 'object',
          properties: {
            displayName: { type: 'string', maxLength: 80 },
            phone: { type: ['string', 'null'], maxLength: 32 },
            status: { type: 'string', enum: ['active', 'disabled'] },
            accountTier: { type: 'string', enum: ['free', 'vip'] },
            vipExpiresAt: { type: ['string', 'null'] },
            adminNote: { type: ['string', 'null'], maxLength: 1000 },
            tags: { type: 'array', items: { type: 'string', maxLength: 32 }, maxItems: 20 },
            meowCoins: { type: 'integer', minimum: 0, maximum: 10000000 },
            companionDays: { type: 'integer', minimum: 0, maximum: 100000 },
            reason: { type: 'string', maxLength: 200 }
          }
        }
      }
    },
    async (request) => {
      const userId = request.params.id;
      const beforeRes = await query(
        `select id, display_name, phone, status, account_tier, vip_expires_at, admin_note, tags
         from app_user where id = $1`,
        [userId]
      );
      const before = beforeRes.rows[0];
      if (!before) throw errors.notFound('用户不存在');

      const body = request.body || {};
      const sets = [];
      const values = [];
      let idx = 1;

      if (body.displayName !== undefined) {
        sets.push(`display_name = $${idx++}`);
        values.push(body.displayName.trim() || null);
      }
      if (body.phone !== undefined) {
        sets.push(`phone = $${idx++}`);
        values.push(body.phone ? body.phone.trim() : null);
      }
      if (body.status !== undefined) {
        sets.push(`status = $${idx++}`);
        values.push(body.status);
      }
      if (body.accountTier !== undefined) {
        sets.push(`account_tier = $${idx++}`);
        values.push(body.accountTier);
      }
      if (body.vipExpiresAt !== undefined) {
        sets.push(`vip_expires_at = $${idx++}`);
        values.push(body.vipExpiresAt ? new Date(body.vipExpiresAt) : null);
      }
      if (body.adminNote !== undefined) {
        sets.push(`admin_note = $${idx++}`);
        values.push(body.adminNote ?? null);
      }
      if (body.tags !== undefined) {
        sets.push(`tags = $${idx++}::text[]`);
        values.push(body.tags.map((t) => t.trim()).filter(Boolean));
      }
      if (body.meowCoins !== undefined) {
        sets.push(`meow_coins = $${idx++}`);
        values.push(Number(body.meowCoins));
      }
      if (body.companionDays !== undefined) {
        sets.push(`companion_days = $${idx++}`);
        values.push(Number(body.companionDays));
      }

      if (!sets.length) throw errors.badRequest('没有需要更新的字段');
      sets.push('updated_at = now()');
      values.push(userId);

      let after;
      try {
        const updated = await query(
          `update app_user set ${sets.join(', ')} where id = $${idx}
           returning id, display_name, phone, status, account_tier, vip_expires_at, admin_note, tags, updated_at`,
          values
        );
        after = updated.rows[0];
      } catch (err) {
        if (err.code === '23505') throw errors.conflict('该手机号已被其他账号占用');
        throw err;
      }

      invalidateAuthUserCache(userId);
      await recordAdminAudit({
        request,
        action: 'user.update_profile',
        targetType: 'app_user',
        targetId: userId,
        before,
        after,
        reason: body.reason || '后台维护用户资料'
      });

      return ok({ user: after });
    }
  );

  /** 调整用户额度与付费积分 */
  app.post(
    '/:id/quota',
    {
      preHandler: requireRoles('operator', 'support', 'finance'),
      schema: {
        body: {
          type: 'object',
          properties: {
            imageDailyLimit: { type: 'integer', minimum: 0, maximum: 9999 },
            chatDailyLimit: { type: 'integer', minimum: 0, maximum: 9999 },
            paidCreditsDelta: { type: 'integer', minimum: -10000, maximum: 10000 },
            resetTodayUsage: { type: 'boolean' },
            reason: { type: 'string', minLength: 1, maxLength: 200 }
          },
          required: ['reason']
        }
      }
    },
    async (request) => {
      const userId = request.params.id;
      const { imageDailyLimit, chatDailyLimit, paidCreditsDelta = 0, resetTodayUsage = false, reason } = request.body;

      const result = await withTransaction(async (client) => {
        const userCheck = await client.query('select id from app_user where id = $1', [userId]);
        if (!userCheck.rows.length) throw errors.notFound('用户不存在');

        await client.query(
          `insert into user_quota (user_id, image_daily_limit, chat_daily_limit, quota_date)
           values ($1, 3, 30, current_date)
           on conflict (user_id) do nothing`,
          [userId]
        );

        const beforeQ = (await client.query('select * from user_quota where user_id = $1 for update', [userId])).rows[0];
        const nextImgLimit = imageDailyLimit !== undefined ? imageDailyLimit : beforeQ.image_daily_limit;
        const nextChatLimit = chatDailyLimit !== undefined ? chatDailyLimit : beforeQ.chat_daily_limit;
        const nextPaid = Math.max(0, Number(beforeQ.paid_credits || 0) + Number(paidCreditsDelta || 0));

        const updated = await client.query(
          `update user_quota
           set image_daily_limit = $2,
               chat_daily_limit = $3,
               paid_credits = $4,
               image_used_today = case when $5 then 0 else image_used_today end,
               chat_used_today = case when $5 then 0 else chat_used_today end,
               updated_at = now()
           where user_id = $1
           returning *`,
          [userId, nextImgLimit, nextChatLimit, nextPaid, Boolean(resetTodayUsage)]
        );

        await client.query(
          `insert into credit_ledger (user_id, delta, reason, balance_after)
           values ($1, $2, $3, $4)`,
          [userId, Number(paidCreditsDelta || 0), `admin_adjust:${reason}`, nextPaid]
        );

        return { before: beforeQ, after: updated.rows[0] };
      });

      await recordAdminAudit({
        request,
        action: 'user.adjust_quota',
        targetType: 'user_quota',
        targetId: userId,
        before: result.before,
        after: result.after,
        reason
      });

      return ok({ quota: result.after });
    }
  );

  /** 强制吊销用户全端登录态 */
  app.post('/:id/revoke-sessions', { preHandler: requireRoles('operator', 'support') }, async (request) => {
    const userId = request.params.id;
    const res = await query(
      `update refresh_token set revoked_at = now()
       where user_id = $1 and revoked_at is null`,
      [userId]
    );
    invalidateAuthUserCache(userId);
    await recordAdminAudit({
      request,
      action: 'user.revoke_sessions',
      targetType: 'app_user',
      targetId: userId,
      after: { revokedCount: res.rowCount || 0 },
      reason: request.body?.reason || '管理员强制踢下线'
    });
    return ok({ revokedCount: res.rowCount || 0 });
  });

  /** 单只猫咪的 360° 完整图文资料 + C 端工具箱全量内容汇总 */
  app.get('/:userId/cats/:catId/full', async (request) => {
    const { userId, catId } = request.params;
    const catRes = await query(
      `select c.id, c.user_id, c.name, c.gender, c.age, c.birthday::text as birthday,
              c.breed, c.coat, c.traits, c.personality, c.likes, c.dislikes,
              c.avatar_asset_id, c.is_default, c.archived_at, c.created_at, c.updated_at,
              p.past_life_role, p.past_life_story, p.speech_style, p.catchphrase,
              p.prompt_snippet, p.voice_id, p.status as persona_status
       from cat c
       left join cat_persona p on p.cat_id = c.id
       where c.id = $1 and c.user_id = $2`,
      [catId, userId]
    );
    const cat = catRes.rows[0];
    if (!cat) throw errors.notFound('猫咪档案不存在');

    const [worksRes, jobsRes, avatar3dRes, chatsRes, chatCountRes, sharesRes, aiStatsRes] = await Promise.all([
      query(
        `select w.id, w.template_key, w.title, w.body, w.cover_asset_id, w.visibility,
                w.featured, w.moderation_status, w.saved_at, w.created_at,
                j.result->>'mime' as output_mime
         from work w
         left join generation_job j on j.id = w.job_id
         where w.user_id = $1 and $2 = any(w.cat_ids) and w.deleted_at is null
         order by w.created_at desc
         limit 60`,
        [userId, catId]
      ),
      query(
        `select id, template_key, status, input_asset_ids, params, created_at
         from generation_job
         where user_id = $1 and $2 = any(cat_ids)
         order by created_at desc
         limit 60`,
        [userId, catId]
      ),
      query(
        `select w.id as work_id, w.cover_asset_id as asset_id, w.created_at
         from generation_job j
         join work w on w.job_id = j.id
         where j.user_id = $1
           and j.request_key like $2
           and w.deleted_at is null
           and w.cover_asset_id is not null
         order by w.created_at desc
         limit 12`,
        [userId, `cat3d-${catId}-%`]
      ),
      query(
        `select id, role, content, model, created_at
         from chat_message
         where user_id = $1 and cat_id = $2
         order by created_at desc
         limit 30`,
        [userId, catId]
      ),
      query(
        `select count(*)::int as total from chat_message where user_id = $1 and cat_id = $2`,
        [userId, catId]
      ),
      query(
        `select id, share_code, expires_at, revoked_at, created_at
         from cat_share
         where owner_user_id = $1 and cat_id = $2
         order by created_at desc`,
        [userId, catId]
      ),
      query(
        `select product_module, product_feature,
                count(*)::int as calls,
                coalesce(sum(total_tokens), 0)::bigint as tokens,
                coalesce(sum(image_count), 0)::int as images,
                coalesce(sum(video_seconds), 0)::float as video_seconds,
                coalesce(sum(estimated_cost_fen), 0)::float as cost_fen
         from ai_usage_log
         where user_id = $1 and cat_id = $2
         group by product_module, product_feature`,
        [userId, catId]
      )
    ]);

    const inputAssetIds = [...new Set(jobsRes.rows.flatMap((j) => j.input_asset_ids || []).filter(Boolean))];
    const allAssetIds = [
      cat.avatar_asset_id,
      ...worksRes.rows.map((w) => w.cover_asset_id),
      ...avatar3dRes.rows.map((a) => a.asset_id),
      ...inputAssetIds
    ].filter(Boolean);

    const urlMap = await resolveAssetUrls(allAssetIds, { preview: true });

    const aiMap = new Map(aiStatsRes.rows.map((r) => [r.product_feature, r]));
    const countWorksBy = (pred) => worksRes.rows.filter(pred).length;

    const toolboxModules = [
      {
        key: 'ai_image',
        module: '喵创作',
        name: 'AI 自由生图 / 风格模板',
        storage: 'cloud',
        count: countWorksBy((w) => !String(w.template_key).startsWith('special-') && w.template_key !== 'pet-sticker'),
        calls: aiMap.get('ai_image')?.calls || 0,
        costFen: Number(aiMap.get('ai_image')?.cost_fen || 0)
      },
      {
        key: 'pet_sticker',
        module: '喵创作',
        name: '宠物贴纸 / 透明抠图',
        storage: 'cloud',
        count: countWorksBy((w) => w.template_key === 'pet-sticker'),
        calls: aiMap.get('pet_sticker')?.calls || 0,
        costFen: Number(aiMap.get('pet_sticker')?.cost_fen || 0)
      },
      {
        key: 'special_create',
        module: '喵创作',
        name: '异形 / 专项创意模板',
        storage: 'cloud',
        count: countWorksBy((w) => String(w.template_key).startsWith('special-') && w.template_key !== 'special-video'),
        calls: aiMap.get('special_create')?.calls || 0,
        costFen: Number(aiMap.get('special_create')?.cost_fen || 0)
      },
      {
        key: 'ai_video',
        module: '喵创作',
        name: 'AI 短视频（HLS）',
        storage: 'cloud',
        count: countWorksBy((w) => w.template_key === 'special-video'),
        calls: aiMap.get('ai_video')?.calls || 0,
        costFen: Number(aiMap.get('ai_video')?.cost_fen || 0)
      },
      {
        key: 'cat_chat',
        module: '有喵在',
        name: '人猫聊天陪伴',
        storage: 'cloud',
        count: chatCountRes.rows[0]?.total || 0,
        calls: aiMap.get('cat_chat')?.calls || 0,
        costFen: Number(aiMap.get('cat_chat')?.cost_fen || 0)
      },
      {
        key: 'cat_share',
        module: '有喵在',
        name: '喵卡片扫码分享',
        storage: 'cloud',
        count: sharesRes.rows.length,
        calls: sharesRes.rows.filter((s) => !s.revoked_at && new Date(s.expires_at).getTime() > Date.now()).length,
        costFen: 0
      },
      {
        key: 'fortune',
        module: '来玩喵',
        name: '喵老仙解签',
        storage: 'cloud',
        count: aiMap.get('fortune')?.calls || 0,
        calls: aiMap.get('fortune')?.calls || 0,
        costFen: Number(aiMap.get('fortune')?.cost_fen || 0)
      },
      {
        key: 'cat_translation',
        module: '喵有料',
        name: '猫咪翻译 / 人话转喵语',
        storage: 'preview_mock',
        count: aiMap.get('cat_translation')?.calls || 0,
        calls: aiMap.get('cat_translation')?.calls || 0,
        costFen: Number(aiMap.get('cat_translation')?.cost_fen || 0)
      },
      {
        key: 'local_toolbox',
        module: '工具箱（本地隐私）',
        name: '日历 / 养猫账本 / 养护工具 / 喵迹地图 / 赛博祈福',
        storage: 'local_device',
        count: 0,
        calls: 0,
        costFen: 0
      }
    ];

    return ok({
      cat: {
        id: cat.id,
        name: cat.name,
        gender: cat.gender || '',
        age: computeCatAge(cat.birthday, cat.age),
        birthday: cat.birthday || '',
        breed: cat.breed || '',
        coat: cat.coat || '',
        traits: cat.traits || [],
        personality: cat.personality || '',
        likes: cat.likes || [],
        dislikes: cat.dislikes || [],
        avatarUrl: cat.avatar_asset_id ? urlMap.get(cat.avatar_asset_id) || null : null,
        isDefault: cat.is_default,
        archivedAt: cat.archived_at,
        createdAt: cat.created_at,
        updatedAt: cat.updated_at
      },
      persona: {
        pastLifeRole: cat.past_life_role || '',
        pastLifeStory: cat.past_life_story || '',
        speechStyle: cat.speech_style || '',
        catchphrase: cat.catchphrase || '',
        promptSnippet: cat.prompt_snippet || '',
        voiceId: cat.voice_id || '',
        status: cat.persona_status || 'draft'
      },
      avatar3dHistory: avatar3dRes.rows
        .map((a) => ({ workId: a.work_id, assetId: a.asset_id, url: urlMap.get(a.asset_id) || null, createdAt: a.created_at }))
        .filter((a) => Boolean(a.url)),
      inputAssets: inputAssetIds
        .map((id) => ({ assetId: id, url: urlMap.get(id) || null }))
        .filter((a) => Boolean(a.url)),
      works: worksRes.rows.map((w) => ({
        id: w.id,
        templateKey: w.template_key,
        title: w.title || '未命名喵作',
        body: w.body || '',
        coverUrl: w.cover_asset_id ? urlMap.get(w.cover_asset_id) || null : null,
        outputMime: w.output_mime || 'image/png',
        visibility: w.visibility,
        inPlaza: w.plaza_status === 'published',
        plazaPostId: w.plaza_post_id || null,
        plazaStatus: w.plaza_status || null,
        featured: Boolean(w.featured),
        moderationStatus: w.moderation_status || 'approved',
        createdAt: w.created_at
      })),
      recentChats: chatsRes.rows.reverse(),
      totalChats: chatCountRes.rows[0]?.total || 0,
      shares: sharesRes.rows.map((s) => ({
        id: s.id,
        shareCode: s.share_code,
        status: s.revoked_at ? 'revoked' : new Date(s.expires_at).getTime() < Date.now() ? 'expired' : 'active',
        expiresAt: s.expires_at,
        createdAt: s.created_at
      })),
      toolboxModules
    });
  });
}
