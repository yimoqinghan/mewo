import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { adminAuthenticate, hashPassword, recordAdminAudit, requireRoles } from '../auth.js';

const DEFAULT_SYSTEM_CONFIGS = [
  {
    key: 'quota.defaults',
    description: '免费用户默认每日额度策略（生图与聊天次数）',
    value: { imageDailyFreeLimit: 3, chatDailyFreeLimit: 30, fortuneDailyFreeLimit: 5 }
  },
  {
    key: 'client.feature_flags',
    description: '小程序端全局能力开关、提审模式与维护公告',
    value: {
      maintenanceMode: false,
      announcementBanner: '',
      enableVideoCreation: true,
      enableCatTranslatorRealAi: false,
      reviewSafeMode: false
    }
  },
  {
    key: 'ai.budget_guard',
    description: 'AI 成本预算预警与高消耗自动降级策略',
    value: {
      dailyBudgetYuan: 200,
      singleUserDailyAlertYuan: 20,
      autoDowngradeOnBurst: true,
      fallbackChatModel: 'deepseek-v4.1-flash'
    }
  },
  {
    key: 'growth.tasks',
    description: '福利页与每日任务体系（签到/建档/分享/邀请奖励配置）',
    value: {
      enableDailyCheckin: true,
      checkinRewardCoins: 10,
      firstCatProfileRewardCoins: 30,
      shareWorkRewardCoins: 15,
      inviteFriendRewardCredits: 3,
      vipMonthlyPriceYuan: 19.9
    }
  },
  {
    key: 'cat.birthday',
    description: '猫咪生日提醒与生日礼金配置（倒计时天数与赠送喵币）',
    value: {
      enabled: true,
      countdownDays: 7,
      rewardCoins: 100
    }
  }
];

export default async function adminSystemRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  // ---------- 1. 动态全局配置中心 (system_config) ----------
  app.get('/configs', async () => {
    const res = await query(
      `select c.key, c.value_json, c.description, c.updated_at, a.display_name as updated_by_name
       from system_config c
       left join admin_user a on a.id = c.updated_by
       order by c.key asc`
    );
    const map = new Map(res.rows.map((r) => [r.key, r]));
    const items = DEFAULT_SYSTEM_CONFIGS.map((def) => {
      const existing = map.get(def.key);
      map.delete(def.key);
      return {
        key: def.key,
        description: existing?.description || def.description,
        value: existing?.value_json || def.value,
        updatedByName: existing?.updated_by_name || '系统默认',
        updatedAt: existing?.updated_at || null
      };
    });
    for (const extra of map.values()) {
      items.push({
        key: extra.key,
        description: extra.description || '',
        value: extra.value_json || {},
        updatedByName: extra.updated_by_name || '管理员',
        updatedAt: extra.updated_at
      });
    }
    return ok({ items });
  });

  app.put(
    '/configs/:key',
    {
      preHandler: requireRoles('operator'),
      schema: {
        body: {
          type: 'object',
          required: ['value'],
          properties: {
            value: { type: 'object' },
            description: { type: 'string', maxLength: 300 }
          }
        }
      }
    },
    async (request) => {
      const key = request.params.key.trim();
      const { value, description } = request.body;
      const beforeRes = await query('select value_json from system_config where key = $1', [key]);
      const before = beforeRes.rows[0]?.value_json || null;

      const updated = await query(
        `insert into system_config (key, value_json, description, updated_by, updated_at)
         values ($1, $2::jsonb, $3, $4, now())
         on conflict (key) do update set
           value_json = excluded.value_json,
           description = coalesce(excluded.description, system_config.description),
           updated_by = excluded.updated_by,
           updated_at = now()
         returning *`,
        [key, JSON.stringify(value), description || null, request.admin.id]
      );

      await recordAdminAudit({
        request,
        action: 'system.update_config',
        targetType: 'system_config',
        targetId: key,
        before,
        after: value
      });
      return ok({ config: updated.rows[0] });
    }
  );

  // ---------- 2. 全局额度与喵币流水对账 (credit_ledger) ----------
  app.get('/ledger', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 30));
    const q = String(request.query?.q || '').trim();
    const reason = String(request.query?.reason || '').trim();

    const conditions = [];
    const values = [];
    let idx = 1;
    if (q) {
      conditions.push(`(u.display_name ilike $${idx} or u.phone ilike $${idx} or l.reason ilike $${idx})`);
      values.push(`%${q}%`);
      idx += 1;
    }
    if (reason) {
      conditions.push(`l.reason ilike $${idx++}`);
      values.push(`%${reason}%`);
    }
    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await query(
      `select count(*)::int as total from credit_ledger l left join app_user u on u.id = l.user_id ${whereSql}`,
      values
    );

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select l.*, u.display_name as user_name, u.phone as user_phone, u.account_tier
       from credit_ledger l
       left join app_user u on u.id = l.user_id
       ${whereSql}
       order by l.created_at desc
       limit $${idx} offset $${idx + 1}`,
      values
    );

    return ok({
      total: countRes.rows[0]?.total || 0,
      page,
      pageSize,
      items: listRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name || '未命名用户',
        userPhone: r.user_phone || null,
        accountTier: r.account_tier || 'free',
        delta: r.delta,
        reason: r.reason,
        refId: r.ref_id,
        balanceAfter: r.balance_after,
        createdAt: r.created_at
      }))
    });
  });

  // ---------- 3. 用户反馈与客诉工单 (user_feedback) ----------
  app.get('/feedbacks', async (request) => {
    const status = String(request.query?.status || 'all').trim();
    const conditions = [];
    const values = [];
    if (status !== 'all' && ['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
      conditions.push('f.status = $1');
      values.push(status);
    }
    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const res = await query(
      `select f.*, u.display_name as user_name, u.phone as user_phone, a.display_name as handler_name
       from user_feedback f
       left join app_user u on u.id = f.user_id
       left join admin_user a on a.id = f.handled_by
       ${whereSql}
       order by f.created_at desc
       limit 100`,
      values
    );
    return ok({
      items: res.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name || '游客/匿名',
        userPhone: r.user_phone || null,
        category: r.category,
        content: r.content,
        contact: r.contact || '',
        status: r.status,
        reply: r.reply || '',
        handlerName: r.handler_name || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }))
    });
  });

  app.post(
    '/feedbacks',
    {
      preHandler: requireRoles('operator', 'support'),
      schema: {
        body: {
          type: 'object',
          required: ['content'],
          properties: {
            category: { type: 'string', maxLength: 32 },
            content: { type: 'string', minLength: 1, maxLength: 1000 },
            contact: { type: 'string', maxLength: 100 }
          }
        }
      }
    },
    async (request) => {
      const { category = 'suggestion', content, contact = '' } = request.body;
      const inserted = await query(
        `insert into user_feedback (category, content, contact, status)
         values ($1, $2, $3, 'open') returning *`,
        [category, content.trim(), contact.trim() || null]
      );
      return ok({ feedback: inserted.rows[0] });
    }
  );

  app.patch(
    '/feedbacks/:id',
    {
      preHandler: requireRoles('operator', 'support'),
      schema: {
        body: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['open', 'in_progress', 'resolved', 'closed'] },
            reply: { type: 'string', maxLength: 1000 }
          }
        }
      }
    },
    async (request) => {
      const id = request.params.id;
      const { status, reply } = request.body || {};
      const updated = await query(
        `update user_feedback
         set status = coalesce($2, status),
             reply = coalesce($3, reply),
             handled_by = $4,
             updated_at = now()
         where id = $1
         returning *`,
        [id, status || null, reply !== undefined ? reply : null, request.admin.id]
      );
      if (!updated.rows.length) throw errors.notFound('工单不存在');
      await recordAdminAudit({
        request,
        action: 'feedback.handle',
        targetType: 'user_feedback',
        targetId: id,
        after: { status: updated.rows[0].status, reply: updated.rows[0].reply }
      });
      return ok({ feedback: updated.rows[0] });
    }
  );

  // ---------- 4. 管理员账号与 RBAC 权限管理 (admin_user) ----------
  app.get('/admins', { preHandler: requireRoles('super_admin') }, async () => {
    const res = await query(
      `select id, username, display_name, email, role_code, status, last_login_at, created_at
       from admin_user order by created_at asc`
    );
    return ok({
      items: res.rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        email: r.email || '',
        roleCode: r.role_code,
        status: r.status,
        lastLoginAt: r.last_login_at,
        createdAt: r.created_at
      }))
    });
  });

  app.post(
    '/admins',
    {
      preHandler: requireRoles('super_admin'),
      schema: {
        body: {
          type: 'object',
          required: ['username', 'displayName', 'password', 'roleCode'],
          properties: {
            username: { type: 'string', minLength: 2, maxLength: 40 },
            displayName: { type: 'string', minLength: 1, maxLength: 64 },
            email: { type: 'string', maxLength: 120 },
            password: { type: 'string', minLength: 6, maxLength: 128 },
            roleCode: { type: 'string', enum: ['super_admin', 'operator', 'moderator', 'support', 'finance'] }
          }
        }
      }
    },
    async (request) => {
      const { username, displayName, email = '', password, roleCode } = request.body;
      try {
        const res = await query(
          `insert into admin_user (username, display_name, email, password_hash, role_code, status)
           values ($1, $2, $3, $4, $5, 'active')
           returning id, username, display_name, email, role_code, status, created_at`,
          [username.trim(), displayName.trim(), email.trim() || null, hashPassword(password), roleCode]
        );
        await recordAdminAudit({
          request,
          action: 'admin.create',
          targetType: 'admin_user',
          targetId: res.rows[0].id,
          after: { username: res.rows[0].username, roleCode }
        });
        return ok({ admin: res.rows[0] });
      } catch (err) {
        if (err.code === '23505') throw errors.conflict('管理员用户名已存在');
        throw err;
      }
    }
  );

  app.patch(
    '/admins/:id',
    {
      preHandler: requireRoles('super_admin'),
      schema: {
        body: {
          type: 'object',
          properties: {
            displayName: { type: 'string', maxLength: 64 },
            roleCode: { type: 'string', enum: ['super_admin', 'operator', 'moderator', 'support', 'finance'] },
            status: { type: 'string', enum: ['active', 'disabled'] },
            password: { type: 'string', minLength: 6, maxLength: 128 }
          }
        }
      }
    },
    async (request) => {
      const id = request.params.id;
      if (id === request.admin.id && request.body?.status === 'disabled') {
        throw errors.badRequest('不能停用当前登录的超级管理员账号');
      }
      const sets = [];
      const values = [];
      let idx = 1;
      if (request.body?.displayName) { sets.push(`display_name = $${idx++}`); values.push(request.body.displayName.trim()); }
      if (request.body?.roleCode) { sets.push(`role_code = $${idx++}`); values.push(request.body.roleCode); }
      if (request.body?.status) { sets.push(`status = $${idx++}`); values.push(request.body.status); }
      if (request.body?.password) { sets.push(`password_hash = $${idx++}`); values.push(hashPassword(request.body.password)); }
      if (!sets.length) throw errors.badRequest('没有需要更新的字段');
      sets.push('updated_at = now()');
      values.push(id);

      const updated = await query(
        `update admin_user set ${sets.join(', ')} where id = $${idx}
         returning id, username, display_name, role_code, status`,
        values
      );
      if (!updated.rows.length) throw errors.notFound('管理员不存在');
      await recordAdminAudit({
        request,
        action: 'admin.update',
        targetType: 'admin_user',
        targetId: id,
        after: updated.rows[0]
      });
      return ok({ admin: updated.rows[0] });
    }
  );
}
