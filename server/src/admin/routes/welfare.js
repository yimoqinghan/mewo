import crypto from 'node:crypto';
import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { adminAuthenticate, recordAdminAudit, requireRoles } from '../auth.js';

function serializeAdminTask(row) {
  return {
    id: row.id,
    title: row.title,
    desc: row.description || '',
    tag: row.tag || '',
    category: row.category || 'daily',
    theme: row.theme || 'amber',
    iconType: row.icon_type || 'spark',
    reward: Number(row.reward || 0),
    action: row.action_text || '去完成',
    actionType: row.action_type || 'navigate',
    targetUrl: row.target_url || '',
    frequency: row.frequency || 'daily',
    isFeatured: Boolean(row.is_featured),
    isEnabled: Boolean(row.is_enabled),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    sortOrder: Number(row.sort_order || 100),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export default async function adminWelfareRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  /** 列出全部福利活动任务（含已下架） */
  app.get('/tasks', async () => {
    const res = await query(
      'select * from welfare_task order by sort_order asc, created_at asc'
    );
    return ok({ items: res.rows.map(serializeAdminTask) });
  });

  /** 新增福利活动任务 */
  app.post(
    '/tasks',
    {
      preHandler: requireRoles(['super_admin', 'operator']),
      schema: {
        body: {
          type: 'object',
          required: ['title', 'reward'],
          properties: {
            id: { type: 'string', minLength: 1, maxLength: 64 },
            title: { type: 'string', minLength: 1, maxLength: 60 },
            desc: { type: 'string', maxLength: 160 },
            tag: { type: 'string', maxLength: 24 },
            category: { type: 'string', enum: ['daily', 'activity', 'growth'] },
            theme: { type: 'string', enum: ['amber', 'peach', 'mint', 'lavender'] },
            iconType: { type: 'string', enum: ['camera', 'spark', 'gift', 'paw', 'star'] },
            reward: { type: 'integer', minimum: 1, maximum: 10000 },
            action: { type: 'string', maxLength: 20 },
            actionType: { type: 'string', enum: ['navigate', 'claim', 'share'] },
            targetUrl: { type: 'string', maxLength: 240 },
            frequency: { type: 'string', enum: ['daily', 'once'] },
            isFeatured: { type: 'boolean' },
            isEnabled: { type: 'boolean' },
            startsAt: { type: ['string', 'null'] },
            endsAt: { type: ['string', 'null'] },
            sortOrder: { type: 'integer' }
          }
        }
      }
    },
    async (request) => {
      const b = request.body;
      const id = (b.id || `act_${crypto.randomBytes(4).toString('hex')}`).trim();
      const inserted = await query(
        `insert into welfare_task (
           id, title, description, tag, category, theme, icon_type,
           reward, action_text, action_type, target_url, frequency,
           is_featured, is_enabled, starts_at, ends_at, sort_order
         ) values (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12,
           $13, $14, $15, $16, $17
         )
         returning *`,
        [
          id,
          b.title.trim(),
          String(b.desc || '').trim(),
          String(b.tag || '').trim(),
          b.category || 'daily',
          b.theme || 'amber',
          b.iconType || 'spark',
          b.reward,
          String(b.action || '去完成').trim(),
          b.actionType || 'navigate',
          String(b.targetUrl || '').trim(),
          b.frequency || 'daily',
          Boolean(b.isFeatured),
          b.isEnabled !== false,
          b.startsAt || null,
          b.endsAt || null,
          Number.isFinite(b.sortOrder) ? b.sortOrder : 100
        ]
      );
      await recordAdminAudit(request, 'welfare_task.create', 'welfare_task', id, { title: b.title });
      return ok({ task: serializeAdminTask(inserted.rows[0]) });
    }
  );

  /** 编辑或上下架福利活动任务 */
  app.patch(
    '/tasks/:id',
    { preHandler: requireRoles(['super_admin', 'operator']) },
    async (request) => {
      const id = request.params.id;
      const b = request.body || {};
      const existing = await query('select * from welfare_task where id = $1', [id]);
      if (!existing.rows.length) throw errors.notFound('活动任务不存在');
      const cur = existing.rows[0];

      const updated = await query(
        `update welfare_task
         set title = $2,
             description = $3,
             tag = $4,
             category = $5,
             theme = $6,
             icon_type = $7,
             reward = $8,
             action_text = $9,
             action_type = $10,
             target_url = $11,
             frequency = $12,
             is_featured = $13,
             is_enabled = $14,
             starts_at = $15,
             ends_at = $16,
             sort_order = $17,
             updated_at = now()
         where id = $1
         returning *`,
        [
          id,
          b.title !== undefined ? String(b.title).trim() : cur.title,
          b.desc !== undefined ? String(b.desc).trim() : cur.description,
          b.tag !== undefined ? String(b.tag).trim() : cur.tag,
          b.category !== undefined ? b.category : cur.category,
          b.theme !== undefined ? b.theme : cur.theme,
          b.iconType !== undefined ? b.iconType : cur.icon_type,
          b.reward !== undefined ? Number(b.reward) : cur.reward,
          b.action !== undefined ? String(b.action).trim() : cur.action_text,
          b.actionType !== undefined ? b.actionType : cur.action_type,
          b.targetUrl !== undefined ? String(b.targetUrl).trim() : cur.target_url,
          b.frequency !== undefined ? b.frequency : cur.frequency,
          b.isFeatured !== undefined ? Boolean(b.isFeatured) : cur.is_featured,
          b.isEnabled !== undefined ? Boolean(b.isEnabled) : cur.is_enabled,
          b.startsAt !== undefined ? b.startsAt : cur.starts_at,
          b.endsAt !== undefined ? b.endsAt : cur.ends_at,
          b.sortOrder !== undefined ? Number(b.sortOrder) : cur.sort_order
        ]
      );

      await recordAdminAudit(request, 'welfare_task.update', 'welfare_task', id, {
        isEnabled: updated.rows[0].is_enabled
      });
      return ok({ task: serializeAdminTask(updated.rows[0]) });
    }
  );

  /** 删除福利活动任务 */
  app.delete(
    '/tasks/:id',
    { preHandler: requireRoles(['super_admin', 'operator']) },
    async (request) => {
      const id = request.params.id;
      const res = await query('delete from welfare_task where id = $1 returning id', [id]);
      if (!res.rows.length) throw errors.notFound('活动任务不存在');
      await recordAdminAudit(request, 'welfare_task.delete', 'welfare_task', id, {});
      return ok({ deleted: true, id });
    }
  );
}
