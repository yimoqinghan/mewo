import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { resolveUserAvatarUrl } from '../../services/assets.js';
import { ensureWelcomeNotification } from '../../services/notifications.js';

const VALID_CATEGORIES = new Set(['interaction', 'social', 'notice', 'system']);

async function getUnreadBreakdown(userId) {
  const res = await query(
    `select category, count(*)::int as cnt
     from user_notification
     where user_id = $1 and deleted_at is null and read_at is null
     group by category`,
    [userId]
  );
  const unread = { total: 0, interaction: 0, social: 0, notice: 0, system: 0 };
  res.rows.forEach((r) => {
    if (r.category in unread) {
      unread[r.category] = r.cnt;
      unread.total += r.cnt;
    }
  });
  return unread;
}

export default async function notificationRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  /** 未读消息数（供首页角标轻量轮询/刷新） */
  app.get('/unread-count', async (request) => {
    await ensureWelcomeNotification(request.user.id);
    const unread = await getUnreadBreakdown(request.user.id);
    return ok({ unread });
  });

  /** 分类消息列表（支持 all / interaction / social / notice / system） */
  app.get('/', async (request) => {
    const userId = request.user.id;
    await ensureWelcomeNotification(userId);

    const category = String(request.query?.category || 'all').trim();
    const limit = Math.min(Math.max(Number(request.query?.limit) || 30, 1), 60);
    const offset = Math.max(Number(request.query?.offset) || 0, 0);

    const params = [userId];
    const where = ['n.user_id = $1', 'n.deleted_at is null'];
    if (category !== 'all' && VALID_CATEGORIES.has(category)) {
      params.push(category);
      where.push(`n.category = $${params.length}`);
    }

    params.push(limit + 1);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    const [listRes, unread] = await Promise.all([
      query(
        `select n.*,
                u.display_name as actor_nickname,
                u.avatar_url as actor_avatar_url
         from user_notification n
         left join app_user u on u.id = n.actor_user_id
         where ${where.join(' and ')}
         order by n.created_at desc
         limit $${limitIdx} offset $${offsetIdx}`,
        params
      ),
      getUnreadBreakdown(userId)
    ]);

    const hasMore = listRes.rows.length > limit;
    const sliced = hasMore ? listRes.rows.slice(0, limit) : listRes.rows;
    const actorAvatars = await Promise.all(
      sliced.map((r) => resolveUserAvatarUrl(r.actor_avatar_url))
    );

    const items = sliced.map((r, idx) => ({
      id: r.id,
      category: r.category,
      type: r.type,
      title: r.title || '',
      body: r.body || '',
      refType: r.ref_type || '',
      refId: r.ref_id || null,
      meta: r.meta || {},
      isUnread: !r.read_at,
      createdAt: new Date(r.created_at).getTime(),
      actor: r.actor_user_id
        ? {
            id: r.actor_user_id,
            nickname: r.actor_nickname || '言喵铲屎官',
            avatarUrl: actorAvatars[idx] || ''
          }
        : null
    }));

    return ok({ items, hasMore, unread });
  });

  /** 单条标为已读 */
  app.post('/:id/read', async (request) => {
    const res = await query(
      `update user_notification
       set read_at = coalesce(read_at, now())
       where id = $1 and user_id = $2 and deleted_at is null
       returning id`,
      [request.params.id, request.user.id]
    );
    if (!res.rows.length) throw errors.notFound('消息不存在');
    const unread = await getUnreadBreakdown(request.user.id);
    return ok({ read: true, unread });
  });

  /** 全部标为已读（可按分类） */
  app.post('/read-all', async (request) => {
    const category = String(request.body?.category || 'all').trim();
    if (category !== 'all' && VALID_CATEGORIES.has(category)) {
      await query(
        `update user_notification set read_at = now()
         where user_id = $1 and category = $2 and deleted_at is null and read_at is null`,
        [request.user.id, category]
      );
    } else {
      await query(
        `update user_notification set read_at = now()
         where user_id = $1 and deleted_at is null and read_at is null`,
        [request.user.id]
      );
    }
    const unread = await getUnreadBreakdown(request.user.id);
    return ok({ readAll: true, unread });
  });

  /** 删除单条消息 */
  app.delete('/:id', async (request) => {
    const res = await query(
      `update user_notification set deleted_at = now()
       where id = $1 and user_id = $2 and deleted_at is null
       returning id`,
      [request.params.id, request.user.id]
    );
    if (!res.rows.length) throw errors.notFound('消息不存在或已删除');
    const unread = await getUnreadBreakdown(request.user.id);
    return ok({ deleted: true, id: request.params.id, unread });
  });

  /** 批量清理消息（支持清理已读或清空某分类） */
  app.post('/clear', async (request) => {
    const mode = request.body?.mode === 'all' ? 'all' : 'read';
    const category = String(request.body?.category || 'all').trim();
    const params = [request.user.id];
    const where = ['user_id = $1', 'deleted_at is null'];
    if (mode === 'read') where.push('read_at is not null');
    if (category !== 'all' && VALID_CATEGORIES.has(category)) {
      params.push(category);
      where.push(`category = $${params.length}`);
    }
    const res = await query(
      `update user_notification set deleted_at = now() where ${where.join(' and ')} returning id`,
      params
    );
    const unread = await getUnreadBreakdown(request.user.id);
    return ok({ clearedCount: res.rows.length, unread });
  });
}
