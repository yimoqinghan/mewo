import { query, withTransaction } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';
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
    const inPlaza = String(request.query?.inPlaza || 'all').trim();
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
    if (inPlaza === 'true') {
      conditions.push(`exists (select 1 from community_post cp where cp.work_id = w.id and cp.status = 'published')`);
    }
    if (inPlaza === 'false') {
      conditions.push(`not exists (select 1 from community_post cp where cp.work_id = w.id and cp.status = 'published')`);
    }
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
              ) as cats,
              plaza.id as plaza_post_id,
              plaza.status as plaza_status
       from work w
       left join app_user u on u.id = w.user_id
       left join generation_job j on j.id = w.job_id
       left join lateral (
         select cp.id, cp.status
         from community_post cp
         where cp.work_id = w.id
         order by (cp.status = 'published') desc, cp.updated_at desc
         limit 1
       ) plaza on true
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
        inPlaza: r.plaza_status === 'published',
        plazaPostId: r.plaza_post_id || null,
        plazaStatus: r.plaza_status || null,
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

  /** 后台切换用户喵作的广场展示状态（发布到广场 / 撤回私密） */
  app.post(
    '/works/:id/plaza',
    {
      preHandler: requireRoles('operator', 'moderator'),
      schema: {
        body: {
          type: 'object',
          required: ['published'],
          properties: {
            published: { type: 'boolean' }
          }
        }
      }
    },
    async (request) => {
      const workId = request.params.id;
      const published = Boolean(request.body.published);
      const workRes = await query(
        `select w.*, j.result->>'mime' as output_mime
         from work w
         left join generation_job j on j.id = w.job_id
         where w.id = $1 and w.deleted_at is null`,
        [workId]
      );
      const work = workRes.rows[0];
      if (!work) throw errors.notFound('作品不存在或已删除');

      if (!published) {
        await withTransaction(async (client) => {
          await client.query(
            `update community_post set status = 'hidden', updated_at = now()
             where work_id = $1 and status = 'published'`,
            [workId]
          );
          await client.query(`update work set visibility = 'private' where id = $1`, [workId]);
        });
        await recordAdminAudit({
          request,
          action: 'content.work_plaza_unpublish',
          targetType: 'work',
          targetId: workId,
          afterData: { inPlaza: false, visibility: 'private' }
        });
        return ok({ workId, inPlaza: false, visibility: 'private' });
      }

      if (!work.cover_asset_id) throw errors.badRequest('该作品缺少封面图，无法发布到广场');
      if (work.output_mime === 'video/mp4') throw errors.badRequest('暂不支持将视频作品发布到广场');

      const candidateCatIds = Array.isArray(work.cat_ids) ? work.cat_ids.filter(Boolean) : [];
      let catId = null;
      if (candidateCatIds.length) {
        const cRes = await query(
          `select id from cat where id = any($1::uuid[]) and user_id = $2 and archived_at is null limit 1`,
          [candidateCatIds, work.user_id]
        );
        catId = cRes.rows[0]?.id || null;
      }
      if (!catId) {
        const fRes = await query(
          `select id from cat where user_id = $1 and archived_at is null order by is_default desc, created_at desc limit 1`,
          [work.user_id]
        );
        catId = fRes.rows[0]?.id || null;
      }
      if (!catId) throw errors.badRequest('该用户尚未创建有效猫咪档案，无法发布到广场');

      const postId = await withTransaction(async (client) => {
        const existing = await client.query(
          `select id from community_post where work_id = $1 order by updated_at desc limit 1`,
          [workId]
        );
        let id;
        if (existing.rows.length) {
          const upd = await client.query(
            `update community_post set status = 'published', updated_at = now() where id = $1 returning id`,
            [existing.rows[0].id]
          );
          id = upd.rows[0].id;
        } else {
          const ins = await client.query(
            `insert into community_post (
               user_id, cat_id, work_id, title, content, tags,
               image_asset_ids, cover_aspect_ratio, status
             ) values ($1, $2, $3, $4, $5, array['AI喵作'], array[$6::uuid], 1.25, 'published')
             returning id`,
            [work.user_id, catId, workId, work.title || 'AI 喵作', work.body || '', work.cover_asset_id]
          );
          id = ins.rows[0].id;
        }
        await client.query(`update work set visibility = 'public' where id = $1`, [workId]);
        return id;
      });

      await recordAdminAudit({
        request,
        action: 'content.work_plaza_publish',
        targetType: 'work',
        targetId: workId,
        afterData: { inPlaza: true, visibility: 'public', plazaPostId: postId }
      });
      return ok({ workId, inPlaza: true, visibility: 'public', plazaPostId: postId });
    }
  );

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

  /** 喵广场笔记列表（支持状态/关键词/用户/猫咪筛选，带签名图片与互动指标） */
  app.get('/community-posts', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(60, Math.max(1, Number(request.query?.pageSize) || 24));
    const q = String(request.query?.q || '').trim();
    const status = String(request.query?.status || 'all').trim();
    const userId = String(request.query?.userId || '').trim();
    const catId = String(request.query?.catId || '').trim();

    const conditions = [];
    const values = [];
    let idx = 1;

    if (status !== 'all' && ['published', 'hidden', 'deleted'].includes(status)) {
      conditions.push(`p.status = $${idx++}`);
      values.push(status);
    }
    if (userId) {
      conditions.push(`p.user_id = $${idx++}`);
      values.push(userId);
    }
    if (catId) {
      conditions.push(`p.cat_id = $${idx++}`);
      values.push(catId);
    }
    if (q) {
      conditions.push(`(
        p.title ilike $${idx}
        or p.content ilike $${idx}
        or array_to_string(p.tags, ',') ilike $${idx}
        or c.name ilike $${idx}
        or u.display_name ilike $${idx}
        or u.phone ilike $${idx}
      )`);
      values.push(`%${q}%`);
      idx += 1;
    }

    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const [countRes, statsRes] = await Promise.all([
      query(
        `select count(*)::int as total
         from community_post p
         left join app_user u on u.id = p.user_id
         left join cat c on c.id = p.cat_id
         ${whereSql}`,
        values
      ),
      query(
        `select status, count(*)::int as cnt
         from community_post
         group by status`
      )
    ]);

    const stats = { published: 0, hidden: 0, deleted: 0 };
    statsRes.rows.forEach((r) => {
      if (r.status in stats) stats[r.status] = r.cnt;
    });

    values.push(pageSize, (page - 1) * pageSize);
    const listRes = await query(
      `select p.*,
              u.display_name as author_name,
              u.avatar_url as author_avatar,
              u.phone as author_phone,
              c.name as cat_name,
              c.breed as cat_breed,
              c.avatar_asset_id as cat_avatar_asset_id
       from community_post p
       left join app_user u on u.id = p.user_id
       left join cat c on c.id = p.cat_id
       ${whereSql}
       order by p.created_at desc
       limit $${idx} offset $${idx + 1}`,
      values
    );

    const allAssetIds = [];
    listRes.rows.forEach((r) => {
      if (Array.isArray(r.image_asset_ids)) {
        r.image_asset_ids.forEach((id) => id && allAssetIds.push(id));
      }
      if (r.cat_avatar_asset_id) allAssetIds.push(r.cat_avatar_asset_id);
    });

    const [urlMap, authorAvatars] = await Promise.all([
      resolveAssetUrls(allAssetIds, { preview: true }),
      Promise.all(listRes.rows.map((r) => resolveUserAvatarUrl(r.author_avatar)))
    ]);

    return ok({
      total: countRes.rows[0]?.total || 0,
      page,
      pageSize,
      stats,
      items: listRes.rows.map((r, i) => {
        const imageIds = Array.isArray(r.image_asset_ids) ? r.image_asset_ids : [];
        const images = imageIds
          .map((id) => ({ assetId: id, url: urlMap.get(id) || null }))
          .filter((img) => Boolean(img.url));
        return {
          id: r.id,
          userId: r.user_id,
          authorName: r.author_name || '未命名用户',
          authorAvatar: authorAvatars[i] || null,
          authorPhone: r.author_phone || null,
          catId: r.cat_id,
          catName: r.cat_name || '未知猫咪',
          catBreed: r.cat_breed || '',
          catAvatarUrl: r.cat_avatar_asset_id ? (urlMap.get(r.cat_avatar_asset_id) || null) : null,
          workId: r.work_id || null,
          title: r.title || '无标题笔记',
          content: r.content || '',
          tags: Array.isArray(r.tags) ? r.tags : [],
          coverUrl: images[0]?.url || null,
          images,
          coverAspectRatio: Number(r.cover_aspect_ratio || 1.25),
          likeCount: Number(r.like_count || 0),
          favoriteCount: Number(r.favorite_count || 0),
          commentCount: Number(r.comment_count || 0),
          status: r.status || 'published',
          createdAt: r.created_at,
          updatedAt: r.updated_at
        };
      })
    });
  });

  /** 喵广场笔记详情（含全部评论，供后台巡检与维护） */
  app.get('/community-posts/:id', async (request) => {
    const postId = request.params.id;
    const postRes = await query(
      `select p.*,
              u.display_name as author_name,
              u.avatar_url as author_avatar,
              u.phone as author_phone,
              c.name as cat_name,
              c.breed as cat_breed,
              c.avatar_asset_id as cat_avatar_asset_id
       from community_post p
       left join app_user u on u.id = p.user_id
       left join cat c on c.id = p.cat_id
       where p.id = $1`,
      [postId]
    );
    if (!postRes.rows.length) throw errors.notFound('广场笔记不存在');
    const r = postRes.rows[0];

    const commentsRes = await query(
      `select cm.id, cm.user_id, cm.content, cm.created_at,
              u.display_name as nickname, u.avatar_url, u.phone
       from community_post_comment cm
       left join app_user u on u.id = cm.user_id
       where cm.post_id = $1 and cm.deleted_at is null
       order by cm.created_at desc
       limit 100`,
      [postId]
    );

    const assetIds = [
      ...(Array.isArray(r.image_asset_ids) ? r.image_asset_ids : []),
      r.cat_avatar_asset_id
    ].filter(Boolean);
    const [urlMap, authorAvatar, commentAvatars] = await Promise.all([
      resolveAssetUrls(assetIds, { preview: true }),
      resolveUserAvatarUrl(r.author_avatar),
      Promise.all(commentsRes.rows.map((cm) => resolveUserAvatarUrl(cm.avatar_url)))
    ]);

    const imageIds = Array.isArray(r.image_asset_ids) ? r.image_asset_ids : [];
    const images = imageIds
      .map((id) => ({ assetId: id, url: urlMap.get(id) || null }))
      .filter((img) => Boolean(img.url));

    return ok({
      post: {
        id: r.id,
        userId: r.user_id,
        authorName: r.author_name || '未命名用户',
        authorAvatar: authorAvatar || null,
        authorPhone: r.author_phone || null,
        catId: r.cat_id,
        catName: r.cat_name || '未知猫咪',
        catBreed: r.cat_breed || '',
        catAvatarUrl: r.cat_avatar_asset_id ? (urlMap.get(r.cat_avatar_asset_id) || null) : null,
        workId: r.work_id || null,
        title: r.title || '',
        content: r.content || '',
        tags: Array.isArray(r.tags) ? r.tags : [],
        coverUrl: images[0]?.url || null,
        images,
        likeCount: Number(r.like_count || 0),
        favoriteCount: Number(r.favorite_count || 0),
        commentCount: Number(r.comment_count || 0),
        status: r.status || 'published',
        createdAt: r.created_at,
        updatedAt: r.updated_at
      },
      comments: commentsRes.rows.map((cm, idx) => ({
        id: cm.id,
        userId: cm.user_id,
        nickname: cm.nickname || '未命名用户',
        phone: cm.phone || null,
        avatarUrl: commentAvatars[idx] || null,
        content: cm.content,
        createdAt: cm.created_at
      }))
    });
  });

  /** 维护广场笔记（编辑标题/正文/标签或修改上下架状态） */
  app.patch(
    '/community-posts/:id',
    {
      preHandler: requireRoles('operator', 'moderator'),
      schema: {
        body: {
          type: 'object',
          properties: {
            title: { type: 'string', maxLength: 60 },
            content: { type: 'string', maxLength: 1000 },
            tags: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 20 } },
            status: { type: 'string', enum: ['published', 'hidden', 'deleted'] }
          }
        }
      }
    },
    async (request) => {
      const postId = request.params.id;
      const beforeRes = await query('select * from community_post where id = $1', [postId]);
      const before = beforeRes.rows[0];
      if (!before) throw errors.notFound('广场笔记不存在');

      const body = request.body || {};
      const sets = [];
      const values = [];
      let idx = 1;

      if (body.title !== undefined) {
        sets.push(`title = $${idx++}`);
        values.push(String(body.title).trim());
      }
      if (body.content !== undefined) {
        sets.push(`content = $${idx++}`);
        values.push(String(body.content).trim());
      }
      if (body.tags !== undefined) {
        const normalizedTags = body.tags
          .map((t) => String(t || '').trim().replace(/^#/, ''))
          .filter(Boolean)
          .slice(0, 6);
        sets.push(`tags = $${idx++}`);
        values.push(normalizedTags);
      }
      if (body.status !== undefined) {
        sets.push(`status = $${idx++}`);
        values.push(body.status);
      }
      if (!sets.length) throw errors.badRequest('未提供任何需要更新的字段');

      sets.push('updated_at = now()');
      values.push(postId);
      const afterRes = await query(
        `update community_post set ${sets.join(', ')} where id = $${idx} returning *`,
        values
      );
      const after = afterRes.rows[0];

      await recordAdminAudit({
        adminUserId: request.admin.id,
        action: 'community_post.update',
        targetType: 'community_post',
        targetId: postId,
        beforeData: {
          title: before.title,
          content: before.content,
          tags: before.tags,
          status: before.status
        },
        afterData: {
          title: after.title,
          content: after.content,
          tags: after.tags,
          status: after.status
        },
        request
      });

      return ok({
        post: {
          id: after.id,
          title: after.title,
          content: after.content,
          tags: after.tags || [],
          status: after.status,
          updatedAt: after.updated_at
        }
      });
    }
  );

  /** 下架删除广场笔记 */
  app.delete(
    '/community-posts/:id',
    { preHandler: requireRoles('operator', 'moderator') },
    async (request) => {
      const postId = request.params.id;
      const res = await query(
        `update community_post set status = 'deleted', updated_at = now() where id = $1 returning id, title, status`,
        [postId]
      );
      if (!res.rows.length) throw errors.notFound('广场笔记不存在');
      await recordAdminAudit({
        adminUserId: request.admin.id,
        action: 'community_post.delete',
        targetType: 'community_post',
        targetId: postId,
        afterData: { status: 'deleted' },
        request
      });
      return ok({ deleted: true, id: postId });
    }
  );

  /** 恢复上架广场笔记 */
  app.post(
    '/community-posts/:id/restore',
    { preHandler: requireRoles('operator', 'moderator') },
    async (request) => {
      const postId = request.params.id;
      const res = await query(
        `update community_post set status = 'published', updated_at = now() where id = $1 returning id, title, status`,
        [postId]
      );
      if (!res.rows.length) throw errors.notFound('广场笔记不存在');
      await recordAdminAudit({
        adminUserId: request.admin.id,
        action: 'community_post.restore',
        targetType: 'community_post',
        targetId: postId,
        afterData: { status: 'published' },
        request
      });
      return ok({ restored: true, id: postId });
    }
  );

  /** 后台删除违规评论 */
  app.delete(
    '/community-posts/:id/comments/:commentId',
    { preHandler: requireRoles('operator', 'moderator') },
    async (request) => {
      const { id: postId, commentId } = request.params;
      const result = await withTransaction(async (client) => {
        const cmRes = await client.query(
          `select id, content from community_post_comment where id = $1 and post_id = $2 and deleted_at is null`,
          [commentId, postId]
        );
        if (!cmRes.rows.length) throw errors.notFound('评论不存在或已删除');
        await client.query(
          'update community_post_comment set deleted_at = now() where id = $1',
          [commentId]
        );
        const upd = await client.query(
          'update community_post set comment_count = greatest(comment_count - 1, 0) where id = $1 returning comment_count',
          [postId]
        );
        return {
          content: cmRes.rows[0].content,
          commentCount: Number(upd.rows[0]?.comment_count || 0)
        };
      });

      await recordAdminAudit({
        adminUserId: request.admin.id,
        action: 'community_comment.delete',
        targetType: 'community_post_comment',
        targetId: commentId,
        beforeData: { postId, content: result.content },
        request
      });
      return ok({ deleted: true, commentCount: result.commentCount });
    }
  );
}
