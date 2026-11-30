import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { refundQuota } from '../../services/quota.js';
import { adminAuthenticate, recordAdminAudit, requireRoles } from '../auth.js';

export default async function adminProductRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  /** 创作模板列表 */
  app.get('/templates', async () => {
    const res = await query(
      `select t.*,
              coalesce((select count(*)::int from work w where w.template_key = t.key and w.deleted_at is null), 0) as work_count
       from generation_template t
       order by t.sort_order asc, t.created_at asc`
    );
    return ok({
      items: res.rows.map((r) => ({
        key: r.key,
        name: r.name,
        category: r.category,
        description: r.description || '',
        config: r.config || {},
        creditsCost: r.credits_cost,
        minCats: r.min_cats,
        maxCats: r.max_cats,
        enabled: r.enabled,
        sortOrder: r.sort_order,
        workCount: r.work_count || 0,
        createdAt: r.created_at
      }))
    });
  });

  /** 新增或更新创作模板 */
  app.put(
    '/templates/:key',
    {
      preHandler: requireRoles('operator'),
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 64 },
            category: { type: 'string', maxLength: 32 },
            description: { type: 'string', maxLength: 300 },
            creditsCost: { type: 'integer', minimum: 0, maximum: 100 },
            minCats: { type: 'integer', minimum: 0, maximum: 10 },
            maxCats: { type: 'integer', minimum: 1, maximum: 10 },
            enabled: { type: 'boolean' },
            sortOrder: { type: 'integer', minimum: 0, maximum: 9999 },
            config: { type: 'object' }
          }
        }
      }
    },
    async (request) => {
      const key = request.params.key.trim();
      const b = request.body;
      const beforeRes = await query('select * from generation_template where key = $1', [key]);
      const before = beforeRes.rows[0] || null;

      const updated = await query(
        `insert into generation_template (
           key, name, category, description, config, credits_cost, min_cats, max_cats, enabled, sort_order
         )
         values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)
         on conflict (key) do update set
           name = excluded.name,
           category = excluded.category,
           description = excluded.description,
           config = excluded.config,
           credits_cost = excluded.credits_cost,
           min_cats = excluded.min_cats,
           max_cats = excluded.max_cats,
           enabled = excluded.enabled,
           sort_order = excluded.sort_order
         returning *`,
        [
          key,
          b.name.trim(),
          b.category || 'image',
          b.description ?? '',
          JSON.stringify(b.config || before?.config || {}),
          b.creditsCost ?? before?.credits_cost ?? 1,
          b.minCats ?? before?.min_cats ?? 1,
          b.maxCats ?? before?.max_cats ?? 1,
          b.enabled ?? before?.enabled ?? true,
          b.sortOrder ?? before?.sort_order ?? 100
        ]
      );

      await recordAdminAudit({
        request,
        action: before ? 'product.update_template' : 'product.create_template',
        targetType: 'generation_template',
        targetId: key,
        before,
        after: updated.rows[0]
      });

      return ok({ template: updated.rows[0] });
    }
  );

  /** 生成任务监控队列 */
  app.get('/jobs', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 30));
    const status = String(request.query?.status || 'all').trim();
    const q = String(request.query?.q || '').trim();

    const conditions = [];
    const values = [];
    let idx = 1;
    if (status !== 'all') {
      conditions.push(`j.status = $${idx++}`);
      values.push(status);
    }
    if (q) {
      conditions.push(`(j.id::text ilike $${idx} or j.template_key ilike $${idx} or u.display_name ilike $${idx})`);
      values.push(`%${q}%`);
      idx += 1;
    }
    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await query(
      `select count(*)::int as total from generation_job j left join app_user u on u.id = j.user_id ${whereSql}`,
      values
    );

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select j.*, u.display_name as user_name
       from generation_job j
       left join app_user u on u.id = j.user_id
       ${whereSql}
       order by j.created_at desc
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
        templateKey: r.template_key,
        status: r.status,
        progress: r.progress,
        provider: r.provider,
        providerJobId: r.provider_job_id,
        attempt: r.attempt,
        maxAttempts: r.max_attempts,
        creditsCost: r.credits_cost,
        errorCode: r.error_code,
        errorMessage: r.error_message,
        params: r.params || {},
        createdAt: r.created_at,
        startedAt: r.started_at,
        finishedAt: r.finished_at
      }))
    });
  });

  /** 失败任务一键重新入队 */
  app.post('/jobs/:id/retry', { preHandler: requireRoles('operator') }, async (request) => {
    const jobId = request.params.id;
    const res = await query(
      `update generation_job
       set status = 'queued', progress = 0, error_code = null, error_message = null,
           attempt = 0, locked_at = null, locked_by = null, scheduled_at = now(), finished_at = null
       where id = $1 and status in ('failed', 'canceled', 'expired')
       returning id, status`,
      [jobId]
    );
    if (!res.rows.length) throw errors.badRequest('仅支持重试失败、取消或已过期的任务');
    await recordAdminAudit({
      request,
      action: 'job.retry',
      targetType: 'generation_job',
      targetId: jobId
    });
    return ok({ retried: true });
  });

  /** 强制取消排队/卡死任务并自动退还额度 */
  app.post('/jobs/:id/cancel', { preHandler: requireRoles('operator') }, async (request) => {
    const jobId = request.params.id;
    const res = await query(
      `update generation_job
       set status = 'canceled', error_code = 'ADMIN_CANCELED', error_message = '管理员手动终止',
           locked_at = null, locked_by = null, finished_at = now()
       where id = $1 and status in ('queued', 'running')
       returning id, user_id, credits_cost`,
      [jobId]
    );
    if (!res.rows.length) throw errors.badRequest('任务已结束，无法取消');
    const job = res.rows[0];
    if (job.credits_cost > 0) {
      await refundQuota(job.user_id, job.credits_cost, job.id);
    }
    await recordAdminAudit({
      request,
      action: 'job.cancel',
      targetType: 'generation_job',
      targetId: jobId,
      after: { refundedCredits: job.credits_cost }
    });
    return ok({ canceled: true, refundedCredits: job.credits_cost });
  });

  /** 系统操作审计日志 */
  app.get('/audit-logs', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 30));
    const countRes = await query('select count(*)::int as total from admin_audit_log');
    const listRes = await query(
      `select * from admin_audit_log order by created_at desc limit $1 offset $2`,
      [pageSize, (page - 1) * pageSize]
    );
    return ok({
      total: countRes.rows[0]?.total || 0,
      page,
      pageSize,
      items: listRes.rows
    });
  });
}
