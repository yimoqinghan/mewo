import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { resolveAssetUrls } from '../../services/assets.js';
import { adminAuthenticate, recordAdminAudit, requireRoles } from '../auth.js';

export default async function adminContentRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  /** 用户发布的内容/作品列表（支持公开/私密/精选/审核状态/关键词筛选，带签名预览图） */
  app.get('/works', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(60, Math.max(1, Number(request.query?.pageSize) || 24));
    const q = String(request.query?.q || '').trim();
    const visibility = String(request.query?.visibility || 'all').trim();
    const moderationStatus = String(request.query?.moderationStatus || 'all').trim();
    const featured = String(request.query?.featured || 'all').trim();
    const templateKey = String(request.query?.templateKey || '').trim();
    const userId = String(request.query?.userId || '').trim();
    const includeDeleted = request.query?.includeDeleted === 'true';

    const conditions = [];
    const values = [];
    let idx = 1;

    if (!includeDeleted) conditions.push('w.deleted_at is null');
    if (visibility !== 'all' && ['public', 'private', 'unlisted'].includes(visibility)) {
      conditions.push(`w.visibility = $${idx++}`);
      values.push(visibility);
    }
    if (moderationStatus !== 'all' && ['pending', 'approved', 'rejected'].includes(moderationStatus)) {
      conditions.push(`w.moderation_status = $${idx++}`);
      values.push(moderationStatus);
    }
    if (featured === 'true') conditions.push('w.featured = true');
    if (featured === 'false') conditions.push('w.featured = false');
    if (templateKey) {
      conditions.push(`w.template_key = $${idx++}`);
      values.push(templateKey);
    }
    if (userId) {
      conditions.push(`w.user_id = $${idx++}`);
      values.push(userId);
    }
    if (q) {
      conditions.push(`(
        w.title ilike $${idx}
        or w.body ilike $${idx}
        or w.template_key ilike $${idx}
        or u.display_name ilike $${idx}
        or u.phone ilike $${idx}
      )`);
      values.push(`%${q}%`);
      idx += 1;
    }

    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await query(
      `select count(*)::int as total
       from work w
       left join app_user u on u.id = w.user_id
       ${whereSql}`,
      values
    );
    const total = countRes.rows[0]?.total || 0;

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select w.*,
              u.display_name as author_name,
              u.avatar_url as author_avatar,
              u.phone as author_phone,
              j.result->>'mime' as output_mime,
              coalesce(
                (select json_agg(json_build_object('id', c.id, 'name', c.name) order by c.created_at)
                 from cat c where c.id = any(w.cat_ids)),
                '[]'::json
              ) as cats
       from work w
       left join app_user u on u.id = w.user_id
       left join generation_job j on j.id = w.job_id
       ${whereSql}
       order by w.featured desc, w.created_at desc
       limit $${idx} offset $${idx + 1}`,
      values
    );

    const urlMap = await resolveAssetUrls(
      listRes.rows.map((r) => r.cover_asset_id).filter(Boolean),
      { preview: true }
    );

    return ok({
      total,
      page,
      pageSize,
      items: listRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        authorName: r.author_name || '未命名用户',
        authorAvatar: r.author_avatar || null,
        authorPhone: r.author_phone || null,
        jobId: r.job_id,
        templateKey: r.template_key,
        title: r.title || '未命名作品',
        body: r.body || '',
        cats: r.cats || [],
        coverAssetId: r.cover_asset_id,
        coverUrl: r.cover_asset_id ? urlMap.get(r.cover_asset_id) || null : null,
        outputMime: r.output_mime || 'image/png',
        visibility: r.visibility,
        featured: Boolean(r.featured),
        moderationStatus: r.moderation_status || 'approved',
        moderationNote: r.moderation_note || '',
        saved: Boolean(r.saved_at),
        deletedAt: r.deleted_at,
        createdAt: r.created_at
      }))
    });
  });

  /** 维护用户发布内容：标题、文案、可见性、精选推荐、审核状态与备注 */
  app.patch(
    '/works/:id',
    {
      preHandler: requireRoles('operator', 'moderator'),
      schema: {
        body: {
          type: 'object',
          properties: {
            title: { type: 'string', maxLength: 120 },
            body: { type: 'string', maxLength: 1000 },
            visibility: { type: 'string', enum: ['private', 'unlisted', 'public'] },
            featured: { type: 'boolean' },
            moderationStatus: { type: 'string', enum: ['pending', 'approved', 'rejected'] },
            moderationNote: { type: ['string', 'null'], maxLength: 300 },
            reason: { type: 'string', maxLength: 200 }
          }
        }
      }
    },
    async (request) => {
      const workId = request.params.id;
      const beforeRes = await query(
        `select id, title, body, visibility, featured, moderation_status, moderation_note
         from work where id = $1`,
        [workId]
      );
      const before = beforeRes.rows[0];
      if (!before) throw errors.notFound('作品不存在');

      const body = request.body || {};
      const sets = [];
      const values = [];
      let idx = 1;

      if (body.title !== undefined) {
        sets.push(`title = $${idx++}`);
        values.push(body.title.trim());
      }
      if (body.body !== undefined) {
        sets.push(`body = $${idx++}`);
        values.push(body.body.trim());
      }
      if (body.visibility !== undefined) {
        sets.push(`visibility = $${idx++}`);
        values.push(body.visibility);
      }
      if (body.featured !== undefined) {
        sets.push(`featured = $${idx++}`);
        values.push(Boolean(body.featured));
      }
      if (body.moderationStatus !== undefined) {
        sets.push(`moderation_status = $${idx++}`);
        values.push(body.moderationStatus);
        // 审核驳回自动转为私密，避免继续公开传播
        if (body.moderationStatus === 'rejected' && body.visibility === undefined) {
          sets.push(`visibility = 'private'`);
        }
      }
      if (body.moderationNote !== undefined) {
        sets.push(`moderation_note = $${idx++}`);
        values.push(body.moderationNote || null);
      }

      if (!sets.length) throw errors.badRequest('没有需要更新的字段');
      values.push(workId);

      const updated = await query(
        `update work set ${sets.join(', ')} where id = $${idx}
         returning id, title, body, visibility, featured, moderation_status, moderation_note`,
        values
      );

      await recordAdminAudit({
        request,
        action: 'content.update_work',
        targetType: 'work',
        targetId: workId,
        before,
        after: updated.rows[0],
        reason: body.reason || '后台维护发布内容'
      });

      return ok({ work: updated.rows[0] });
    }
  );

  /** 下架/软删除作品 */
  app.delete('/works/:id', { preHandler: requireRoles('operator', 'moderator') }, async (request) => {
    const workId = request.params.id;
    const res = await query(
      `update work set deleted_at = now(), visibility = 'private', featured = false
       where id = $1 and deleted_at is null
       returning id`,
      [workId]
    );
    if (!res.rows.length) throw errors.notFound('作品不存在或已删除');
    await recordAdminAudit({
      request,
      action: 'content.delete_work',
      targetType: 'work',
      targetId: workId,
      reason: request.query?.reason || '后台下架作品'
    });
    return ok({ deleted: true });
  });

  /** 恢复已软删作品 */
  app.post('/works/:id/restore', { preHandler: requireRoles('operator', 'moderator') }, async (request) => {
    const workId = request.params.id;
    const res = await query(
      `update work set deleted_at = null where id = $1 returning id`,
      [workId]
    );
    if (!res.rows.length) throw errors.notFound('作品不存在');
    await recordAdminAudit({
      request,
      action: 'content.restore_work',
      targetType: 'work',
      targetId: workId
    });
    return ok({ restored: true });
  });

  /** 用户公开分享的猫咪档案短码列表 */
  app.get('/shares', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 20));
    const q = String(request.query?.q || '').trim();

    const conditions = [];
    const values = [];
    let idx = 1;
    if (q) {
      conditions.push(`(s.share_code ilike $${idx} or c.name ilike $${idx} or u.display_name ilike $${idx})`);
      values.push(`%${q}%`);
      idx += 1;
    }
    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await query(
      `select count(*)::int as total
       from cat_share s
       join cat c on c.id = s.cat_id
       join app_user u on u.id = s.owner_user_id
       ${whereSql}`,
      values
    );

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select s.*, c.name as cat_name, c.breed, c.coat, c.avatar_asset_id,
              u.display_name as owner_name, u.phone as owner_phone
       from cat_share s
       join cat c on c.id = s.cat_id
       join app_user u on u.id = s.owner_user_id
       ${whereSql}
       order by s.created_at desc
       limit $${idx} offset $${idx + 1}`,
      values
    );

    const urlMap = await resolveAssetUrls(
      listRes.rows.map((r) => r.avatar_asset_id).filter(Boolean),
      { preview: true }
    );

    return ok({
      total: countRes.rows[0]?.total || 0,
      page,
      pageSize,
      items: listRes.rows.map((r) => {
        const now = Date.now();
        const status = r.revoked_at
          ? 'revoked'
          : new Date(r.expires_at).getTime() < now
            ? 'expired'
            : 'active';
        return {
          id: r.id,
          shareCode: r.share_code,
          catId: r.cat_id,
          catName: r.cat_name,
          breed: r.breed,
          coat: r.coat,
          catAvatarUrl: r.avatar_asset_id ? urlMap.get(r.avatar_asset_id) || null : null,
          ownerUserId: r.owner_user_id,
          ownerName: r.owner_name || '未命名用户',
          ownerPhone: r.owner_phone || null,
          status,
          expiresAt: r.expires_at,
          revokedAt: r.revoked_at,
          createdAt: r.created_at
        };
      })
    });
  });

  /** 一键吊销公开猫咪分享码 */
  app.post('/shares/:id/revoke', { preHandler: requireRoles('operator', 'moderator') }, async (request) => {
    const shareId = request.params.id;
    const res = await query(
      `update cat_share set revoked_at = now()
       where id = $1 and revoked_at is null
       returning id, share_code`,
      [shareId]
    );
    if (!res.rows.length) throw errors.notFound('分享记录不存在或已失效');
    await recordAdminAudit({
      request,
      action: 'content.revoke_share',
      targetType: 'cat_share',
      targetId: shareId,
      after: res.rows[0],
      reason: request.body?.reason || '后台下架公开分享码'
    });
    return ok({ revoked: true, shareCode: res.rows[0].share_code });
  });

  /** 猫咪档案大盘（含品种分布、人格设定与归属用户） */
  app.get('/cats', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 20));
    const q = String(request.query?.q || '').trim();

    const conditions = [];
    const values = [];
    let idx = 1;
    if (q) {
      conditions.push(`(c.name ilike $${idx} or c.breed ilike $${idx} or u.display_name ilike $${idx})`);
      values.push(`%${q}%`);
      idx += 1;
    }
    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const [countRes, breedRes] = await Promise.all([
      query(`select count(*)::int as total from cat c join app_user u on u.id = c.user_id ${whereSql}`, values),
      query(`
        select coalesce(nullif(trim(breed), ''), '未填写品种') as breed, count(*)::int as cnt
        from cat where archived_at is null
        group by 1 order by cnt desc limit 8
      `)
    ]);

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select c.*, u.display_name as owner_name, u.phone as owner_phone,
              p.past_life_role, p.catchphrase,
              coalesce((select count(*)::int from work w where c.id = any(w.cat_ids) and w.deleted_at is null), 0) as work_count
       from cat c
       join app_user u on u.id = c.user_id
       left join cat_persona p on p.cat_id = c.id
       ${whereSql}
       order by c.created_at desc
       limit $${idx} offset $${idx + 1}`,
      values
    );

    const urlMap = await resolveAssetUrls(
      listRes.rows.map((r) => r.avatar_asset_id).filter(Boolean),
      { preview: true }
    );

    return ok({
      total: countRes.rows[0]?.total || 0,
      page,
      pageSize,
      breedStats: breedRes.rows,
      items: listRes.rows.map((r) => ({
        id: r.id,
        name: r.name,
        breed: r.breed || '',
        coat: r.coat || '',
        gender: r.gender || '',
        personality: r.personality || '',
        pastLifeRole: r.past_life_role || '',
        catchphrase: r.catchphrase || '',
        avatarUrl: r.avatar_asset_id ? urlMap.get(r.avatar_asset_id) || null : null,
        ownerUserId: r.user_id,
        ownerName: r.owner_name || '未命名用户',
        ownerPhone: r.owner_phone || null,
        workCount: r.work_count || 0,
        isDefault: r.is_default,
        archivedAt: r.archived_at,
        createdAt: r.created_at
      }))
    });
  });
}
