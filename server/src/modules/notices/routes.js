import crypto from 'node:crypto';
import { query, withTransaction } from '../../db/pool.js';
import { AppError, ok, errors } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { getUserById } from '../../services/identity.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';
import { createNotification } from '../../services/notifications.js';

export const NOTICE_TYPES = [
  { key: 'foster', label: '求寄养', badge: '🏠', theme: 'amber', desc: '短期出差/旅行寻找靠谱寄养家庭' },
  { key: 'playdate', label: '一起玩', badge: '🎾', theme: 'mint', desc: '同城约猫聚会、带猫晒太阳交朋友' },
  { key: 'help', label: '紧急求助', badge: '🆘', theme: 'rose', desc: '喂药经验、突发状况、寻猫互助' },
  { key: 'share_supply', label: '拼团换粮', badge: '🥫', theme: 'lavender', desc: '猫粮试吃交换、猫砂玩具拼单' },
  { key: 'other', label: '其他互助', badge: '📢', theme: 'sky', desc: '养猫日常互助与公告信息' }
];

const NOTICE_TYPE_MAP = Object.fromEntries(NOTICE_TYPES.map((t) => [t.key, t]));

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

async function ensureWelfareAccount(db, userId) {
  const existing = await db.query('select user_id from user_welfare_account where user_id = $1', [userId]);
  if (existing.rows.length) return;
  const shareCode = `ym_${crypto.randomBytes(5).toString('hex')}`;
  await db.query(
    `insert into user_welfare_account (user_id, share_code)
     values ($1, $2)
     on conflict (user_id) do nothing`,
    [userId, shareCode]
  );
}

async function hydrateNotices(rows, viewerUserId = null, { preview = false } = {}) {
  if (!rows.length) return [];

  const assetIds = [];
  rows.forEach((r) => {
    if (Array.isArray(r.image_asset_ids)) {
      r.image_asset_ids.forEach((id) => id && assetIds.push(id));
    }
    if (r.cat_avatar_asset_id) assetIds.push(r.cat_avatar_asset_id);
  });

  const [assetMap, authorAvatars] = await Promise.all([
    resolveAssetUrls(assetIds, { preview }),
    Promise.all(rows.map((r) => resolveUserAvatarUrl(r.author_avatar_url)))
  ]);

  return rows.map((row, idx) => {
    const typeMeta = NOTICE_TYPE_MAP[row.notice_type] || NOTICE_TYPES[4];
    const images = (Array.isArray(row.image_asset_ids) ? row.image_asset_ids : [])
      .map((id) => ({ assetId: id, url: assetMap.get(id) || null }))
      .filter((img) => Boolean(img.url));

    return {
      id: row.id,
      noticeType: row.notice_type,
      typeLabel: typeMeta.label,
      typeBadge: typeMeta.badge,
      typeTheme: typeMeta.theme,
      title: row.title,
      content: row.content,
      locationText: row.location_text || '',
      timeWindow: row.time_window || '',
      images,
      rewardCoins: Number(row.reward_coins || 0),
      escrowStatus: row.escrow_status || 'none',
      winnerUserId: row.winner_user_id || null,
      winnerNickname: row.winner_nickname || '',
      commentCount: Number(row.comment_count || 0),
      status: row.status || 'open',
      isOwner: Boolean(viewerUserId && viewerUserId === row.user_id),
      closedAt: row.closed_at ? new Date(row.closed_at).getTime() : null,
      createdAt: new Date(row.created_at).getTime(),
      author: {
        id: row.user_id,
        nickname: row.author_nickname || '言喵铲屎官',
        avatarUrl: authorAvatars[idx] || ''
      },
      cat: row.cat_id
        ? {
            id: row.cat_id,
            name: row.cat_name || '小喵',
            breed: row.cat_breed || '',
            avatarUrl: row.cat_avatar_asset_id ? (assetMap.get(row.cat_avatar_asset_id) || '') : ''
          }
        : null
    };
  });
}

export default async function noticeRoutes(app) {
  /** 互助公告列表 */
  app.get('/', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const type = String(request.query.type || '').trim();
    const onlyReward = request.query.onlyReward === 'true';
    const mine = request.query.mine === 'true';
    const status = String(request.query.status || '').trim();
    const limit = Math.min(Math.max(Number(request.query.limit) || 20, 1), 40);
    const offset = Math.max(Number(request.query.offset) || 0, 0);

    if (mine && !viewer) {
      return ok({ noticeTypes: NOTICE_TYPES, items: [], hasMore: false, requiresLogin: true, wallet: null });
    }

    const params = [];
    const where = ['1 = 1'];

    if (type && NOTICE_TYPE_MAP[type]) {
      params.push(type);
      where.push(`n.notice_type = $${params.length}`);
    }
    if (onlyReward) {
      where.push(`n.reward_coins > 0`);
    }
    if (mine) {
      params.push(viewer.id);
      where.push(`n.user_id = $${params.length}`);
    } else if (status && ['open', 'completed', 'closed'].includes(status)) {
      params.push(status);
      where.push(`n.status = $${params.length}`);
    }

    params.push(limit + 1);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    const [res, walletRes] = await Promise.all([
      query(
        `select n.*,
                u.display_name as author_nickname,
                u.avatar_url as author_avatar_url,
                wu.display_name as winner_nickname,
                c.name as cat_name,
                c.breed as cat_breed,
                c.avatar_asset_id as cat_avatar_asset_id
         from community_notice n
         join app_user u on u.id = n.user_id
         left join app_user wu on wu.id = n.winner_user_id
         left join cat c on c.id = n.cat_id
         where ${where.join(' and ')}
         order by (case when n.status = 'open' then 0 else 1 end) asc, n.created_at desc
         limit $${limitIdx} offset $${offsetIdx}`,
        params
      ),
      viewer
        ? query('select meow_coins, frozen_meow_coins from app_user where id = $1', [viewer.id])
        : Promise.resolve({ rows: [] })
    ]);

    const hasMore = res.rows.length > limit;
    const sliced = hasMore ? res.rows.slice(0, limit) : res.rows;
    const items = await hydrateNotices(sliced, viewer?.id || null, { preview: 'large' });

    const wallet = walletRes.rows.length
      ? {
          availableCoins: Number(walletRes.rows[0].meow_coins || 0),
          frozenCoins: Number(walletRes.rows[0].frozen_meow_coins || 0)
        }
      : null;

    return ok({ noticeTypes: NOTICE_TYPES, items, hasMore, requiresLogin: false, wallet });
  });

  /** 互助详情 + 留言列表 */
  app.get('/:id', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const noticeId = request.params.id;

    const res = await query(
      `select n.*,
              u.display_name as author_nickname,
              u.avatar_url as author_avatar_url,
              wu.display_name as winner_nickname,
              c.name as cat_name,
              c.breed as cat_breed,
              c.avatar_asset_id as cat_avatar_asset_id
       from community_notice n
       join app_user u on u.id = n.user_id
       left join app_user wu on wu.id = n.winner_user_id
       left join cat c on c.id = n.cat_id
       where n.id = $1`,
      [noticeId]
    );
    if (!res.rows.length) throw errors.notFound('互助公告不存在');

    const row = res.rows[0];
    const [notice] = await hydrateNotices([row], viewer?.id || null);

    const commentsRes = await query(
      `select cm.id, cm.user_id, cm.content, cm.created_at,
              u.display_name as nickname, u.avatar_url
       from community_notice_comment cm
       join app_user u on u.id = cm.user_id
       where cm.notice_id = $1 and cm.deleted_at is null
       order by cm.created_at asc
       limit 120`,
      [noticeId]
    );
    const avatars = await Promise.all(
      commentsRes.rows.map((cm) => resolveUserAvatarUrl(cm.avatar_url))
    );

    const comments = commentsRes.rows.map((cm, idx) => ({
      id: cm.id,
      content: cm.content,
      createdAt: new Date(cm.created_at).getTime(),
      canDelete: Boolean(viewer && (viewer.id === cm.user_id || viewer.id === row.user_id)),
      canAward: Boolean(
        viewer &&
        viewer.id === row.user_id &&
        row.status === 'open' &&
        cm.user_id !== row.user_id
      ),
      isWinner: Boolean(row.winner_user_id && row.winner_user_id === cm.user_id),
      author: {
        id: cm.user_id,
        nickname: cm.nickname || '言喵铲屎官',
        avatarUrl: avatars[idx] || ''
      }
    }));

    return ok({ notice, comments });
  });

  // 以下均需登录
  app.register(async function protectedNoticeRoutes(protectedApp) {
    protectedApp.addHook('preHandler', app.authenticate);

    /** 发布互助公告（若设置喵币奖励，原子校验并冻结托管） */
    protectedApp.post(
      '/',
      {
        schema: {
          body: {
            type: 'object',
            required: ['noticeType', 'title', 'content'],
            properties: {
              noticeType: { type: 'string', enum: NOTICE_TYPES.map((t) => t.key) },
              title: { type: 'string', minLength: 2, maxLength: 60 },
              content: { type: 'string', minLength: 4, maxLength: 1000 },
              catId: { type: ['string', 'null'] },
              locationText: { type: 'string', maxLength: 60 },
              timeWindow: { type: 'string', maxLength: 40 },
              imageAssetIds: { type: 'array', maxItems: 4, items: { type: 'string', format: 'uuid' } },
              rewardCoins: { type: 'integer', minimum: 0, maximum: 100000 }
            }
          }
        }
      },
      async (request) => {
        const userId = request.user.id;
        const b = request.body;
        const rewardCoins = Number(b.rewardCoins || 0);
        const title = b.title.trim();
        const content = b.content.trim();

        const result = await withTransaction(async (client) => {
          // 校验关联猫咪归属（可选）
          let validCatId = null;
          if (b.catId) {
            const catRes = await client.query(
              'select id from cat where id = $1 and user_id = $2 and archived_at is null',
              [b.catId, userId]
            );
            if (catRes.rows.length) validCatId = b.catId;
          }

          // 锁用户余额行
          const userRes = await client.query(
            'select meow_coins, frozen_meow_coins from app_user where id = $1 for update',
            [userId]
          );
          const available = Number(userRes.rows[0]?.meow_coins || 0);
          let nextAvailable = available;
          let nextFrozen = Number(userRes.rows[0]?.frozen_meow_coins || 0);
          let escrowStatus = 'none';

          if (rewardCoins > 0) {
            if (available < rewardCoins) {
              throw new AppError(
                'INSUFFICIENT_COINS',
                `可用喵币不足，当前可用 ${available} 喵币，无法设置 ${rewardCoins} 喵币悬赏`,
                400
              );
            }
            nextAvailable = available - rewardCoins;
            nextFrozen = nextFrozen + rewardCoins;
            escrowStatus = 'frozen';

            await client.query(
              `update app_user
               set meow_coins = $1, frozen_meow_coins = $2
               where id = $3`,
              [nextAvailable, nextFrozen, userId]
            );
            await ensureWelfareAccount(client, userId);
            await client.query(
              `insert into user_welfare_transaction (user_id, amount, label, source)
               values ($1, $2, $3, 'notice_escrow')`,
              [userId, -rewardCoins, `互助悬赏冻结：${title.slice(0, 24)}`]
            );
          }

          const inserted = await client.query(
            `insert into community_notice (
               user_id, cat_id, notice_type, title, content,
               location_text, time_window, image_asset_ids,
               reward_coins, escrow_status, status
             ) values (
               $1, $2, $3, $4, $5,
               $6, $7, $8::uuid[],
               $9, $10, 'open'
             )
             returning id`,
            [
              userId,
              validCatId,
              b.noticeType,
              title,
              content,
              String(b.locationText || '').trim(),
              String(b.timeWindow || '').trim(),
              Array.isArray(b.imageAssetIds) ? b.imageAssetIds : [],
              rewardCoins,
              escrowStatus
            ]
          );

          return {
            id: inserted.rows[0].id,
            rewardCoins,
            escrowStatus,
            wallet: { availableCoins: nextAvailable, frozenCoins: nextFrozen }
          };
        });

        return ok(result);
      }
    );

    /** 发表留言/评论 */
    protectedApp.post(
      '/:id/comments',
      {
        schema: {
          body: {
            type: 'object',
            required: ['content'],
            properties: {
              content: { type: 'string', minLength: 1, maxLength: 400 }
            }
          }
        }
      },
      async (request) => {
        const noticeId = request.params.id;
        const userId = request.user.id;
        const content = request.body.content.trim();
        if (!content) throw errors.badRequest('留言内容不能为空');

        const result = await withTransaction(async (client) => {
          const nRes = await client.query(
            'select id, user_id, title, status from community_notice where id = $1 for update',
            [noticeId]
          );
          if (!nRes.rows.length) throw errors.notFound('互助公告不存在');

          const inserted = await client.query(
            `insert into community_notice_comment (notice_id, user_id, content)
             values ($1, $2, $3)
             returning id, content, created_at`,
            [noticeId, userId, content]
          );
          const upd = await client.query(
            'update community_notice set comment_count = comment_count + 1 where id = $1 returning comment_count',
            [noticeId]
          );
          return {
            comment: inserted.rows[0],
            commentCount: Number(upd.rows[0].comment_count || 0),
            noticeOwnerId: nRes.rows[0].user_id,
            noticeTitle: nRes.rows[0].title || '你的互助公告',
            noticeStatus: nRes.rows[0].status
          };
        });

        const actorName = request.user.display_name || '一位喵友';
        createNotification({
          userId: result.noticeOwnerId,
          category: 'notice',
          type: 'notice_comment',
          actorUserId: userId,
          title: `${actorName} 留言响应了你的互助公告`,
          body: `「${result.noticeTitle}」：${content}`,
          refType: 'notice',
          refId: noticeId
        });

        const avatarUrl = await resolveUserAvatarUrl(request.user.avatar_url);
        return ok({
          commentCount: result.commentCount,
          comment: {
            id: result.comment.id,
            content: result.comment.content,
            createdAt: new Date(result.comment.created_at).getTime(),
            canDelete: true,
            canAward: false,
            isWinner: false,
            author: {
              id: userId,
              nickname: request.user.display_name || '言喵铲屎官',
              avatarUrl: avatarUrl || ''
            }
          }
        });
      }
    );

    /** 删除留言 */
    protectedApp.delete('/:id/comments/:commentId', async (request) => {
      const { id: noticeId, commentId } = request.params;
      const userId = request.user.id;
      const result = await withTransaction(async (client) => {
        const cmRes = await client.query(
          `select cm.id, cm.user_id, n.user_id as notice_owner_id
           from community_notice_comment cm
           join community_notice n on n.id = cm.notice_id
           where cm.id = $1 and cm.notice_id = $2 and cm.deleted_at is null`,
          [commentId, noticeId]
        );
        if (!cmRes.rows.length) throw errors.notFound('留言不存在');
        const cm = cmRes.rows[0];
        if (cm.user_id !== userId && cm.notice_owner_id !== userId) {
          throw errors.forbidden('无权删除该留言');
        }
        await client.query('update community_notice_comment set deleted_at = now() where id = $1', [commentId]);
        const upd = await client.query(
          'update community_notice set comment_count = greatest(comment_count - 1, 0) where id = $1 returning comment_count',
          [noticeId]
        );
        return { commentCount: Number(upd.rows[0]?.comment_count || 0) };
      });
      return ok({ deleted: true, ...result });
    });

    /** 采纳帮助者并结算发放冻结悬赏喵币 */
    protectedApp.post(
      '/:id/complete',
      {
        schema: {
          body: {
            type: 'object',
            properties: {
              winnerUserId: { type: ['string', 'null'] }
            }
          }
        }
      },
      async (request) => {
        const noticeId = request.params.id;
        const ownerId = request.user.id;
        const winnerUserId = request.body?.winnerUserId || null;

        const result = await withTransaction(async (client) => {
          const nRes = await client.query(
            'select * from community_notice where id = $1 and user_id = $2 for update',
            [noticeId, ownerId]
          );
          if (!nRes.rows.length) throw errors.notFound('互助公告不存在或无权操作');
          const notice = nRes.rows[0];
          if (notice.status !== 'open') {
            throw new AppError('NOTICE_ALREADY_CLOSED', '该互助任务已经结束了', 400);
          }

          const reward = Number(notice.reward_coins || 0);
          if (reward > 0 && notice.escrow_status === 'frozen') {
            if (!winnerUserId || winnerUserId === ownerId) {
              throw errors.badRequest('请选择一位留言帮助你的铲屎官来领取悬赏喵币');
            }
            // 按确定顺序锁两个用户，避免死锁
            const lockIds = [ownerId, winnerUserId].sort();
            for (const uid of lockIds) {
              await client.query('select id from app_user where id = $1 for update', [uid]);
            }
            const winnerCheck = await client.query('select id from app_user where id = $1', [winnerUserId]);
            if (!winnerCheck.rows.length) throw errors.notFound('目标用户不存在');

            await client.query(
              'update app_user set frozen_meow_coins = greatest(frozen_meow_coins - $1, 0) where id = $2',
              [reward, ownerId]
            );
            await client.query(
              'update app_user set meow_coins = meow_coins + $1 where id = $2',
              [reward, winnerUserId]
            );
            await ensureWelfareAccount(client, winnerUserId);
            await client.query(
              `update user_welfare_account
               set total_earned = total_earned + $1, updated_at = now()
               where user_id = $2`,
              [reward, winnerUserId]
            );
            await client.query(
              `insert into user_welfare_transaction (user_id, amount, label, source)
               values ($1, $2, $3, 'notice_reward')`,
              [winnerUserId, reward, `获得互助悬赏：${notice.title.slice(0, 24)}`]
            );
            await client.query(
              `update community_notice
               set status = 'completed', escrow_status = 'paid',
                   winner_user_id = $1, closed_at = now(), updated_at = now()
               where id = $2`,
              [winnerUserId, noticeId]
            );
            return { status: 'completed', escrowStatus: 'paid', paidCoins: reward };
          }

          await client.query(
            `update community_notice
             set status = 'completed', winner_user_id = $1, closed_at = now(), updated_at = now()
             where id = $2`,
            [winnerUserId, noticeId]
          );
          return { status: 'completed', escrowStatus: notice.escrow_status, paidCoins: 0 };
        });

        return ok(result);
      }
    );

    /** 发布者自定义结束任务并释放冻结喵币回可用余额 */
    protectedApp.post('/:id/close', async (request) => {
      const noticeId = request.params.id;
      const ownerId = request.user.id;

      const result = await withTransaction(async (client) => {
        const nRes = await client.query(
          'select * from community_notice where id = $1 and user_id = $2 for update',
          [noticeId, ownerId]
        );
        if (!nRes.rows.length) throw errors.notFound('互助公告不存在或无权操作');
        const notice = nRes.rows[0];
        if (notice.status !== 'open') {
          throw new AppError('NOTICE_ALREADY_CLOSED', '该互助任务已经结束了', 400);
        }

        const reward = Number(notice.reward_coins || 0);
        let refundedCoins = 0;

        if (reward > 0 && notice.escrow_status === 'frozen') {
          await client.query('select id from app_user where id = $1 for update', [ownerId]);
          await client.query(
            `update app_user
             set meow_coins = meow_coins + $1,
                 frozen_meow_coins = greatest(frozen_meow_coins - $1, 0)
             where id = $2`,
            [reward, ownerId]
          );
          await ensureWelfareAccount(client, ownerId);
          await client.query(
            `insert into user_welfare_transaction (user_id, amount, label, source)
             values ($1, $2, $3, 'notice_refund')`,
            [ownerId, reward, `结束互助释放喵币：${notice.title.slice(0, 24)}`]
          );
          refundedCoins = reward;
          await client.query(
            `update community_notice
             set status = 'closed', escrow_status = 'released', closed_at = now(), updated_at = now()
             where id = $1`,
            [noticeId]
          );
        } else {
          await client.query(
            `update community_notice
             set status = 'closed', closed_at = now(), updated_at = now()
             where id = $1`,
            [noticeId]
          );
        }

        const walletRes = await client.query(
          'select meow_coins, frozen_meow_coins from app_user where id = $1',
          [ownerId]
        );
        return {
          status: 'closed',
          escrowStatus: refundedCoins > 0 ? 'released' : notice.escrow_status,
          refundedCoins,
          wallet: {
            availableCoins: Number(walletRes.rows[0]?.meow_coins || 0),
            frozenCoins: Number(walletRes.rows[0]?.frozen_meow_coins || 0)
          }
        };
      });

      return ok(result);
    });
  });
}
