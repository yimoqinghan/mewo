import { query, withTransaction } from '../../db/pool.js';
import { AppError, ok, errors } from '../../lib/errors.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';
import { createNotification } from '../../services/notifications.js';
import { loadLifePhotosPreviewMap } from '../../services/life-photos.js';

export const BOND_TYPES = [
  { key: 'cp', label: '喵缘 CP', badge: '💞', desc: '灵魂伴侣 · 天生一对', theme: 'rose' },
  { key: 'bestie', label: '铁瓷闺蜜', badge: '👯', desc: '贴贴搭子 · 秘密共享', theme: 'lavender' },
  { key: 'sibling', label: '结义兄妹', badge: '🐾', desc: '异父异母 · 互相罩着', theme: 'amber' },
  { key: 'mentor', label: '师徒搭档', badge: '👑', desc: '前辈带飞 · 喵界传承', theme: 'mint' },
  { key: 'neighbor', label: '干饭邻居', badge: '🏠', desc: '云端串门 · 一起炫饭', theme: 'peach' }
];

const BOND_TYPE_MAP = Object.fromEntries(BOND_TYPES.map((t) => [t.key, t]));

const INTIMACY_LEVELS = [
  { level: 1, title: '初见心动', min: 0, next: 200 },
  { level: 2, title: '默契搭子', min: 200, next: 400 },
  { level: 3, title: '形影不离', min: 400, next: 700 },
  { level: 4, title: '灵魂挚友', min: 700, next: 1200 },
  { level: 5, title: '一生挚爱', min: 1200, next: null }
];

function getShanghaiDateKey() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeIntimacy(score) {
  const s = Math.max(Number(score || 0), 0);
  let cur = INTIMACY_LEVELS[0];
  for (const item of INTIMACY_LEVELS) {
    if (s >= item.min) cur = item;
  }
  const progress = cur.next
    ? Math.min(100, Math.round(((s - cur.min) / (cur.next - cur.min)) * 100))
    : 100;
  return {
    score: s,
    level: cur.level,
    levelTitle: cur.title,
    nextScore: cur.next,
    progress
  };
}

function makePairKey(catA, catB) {
  return [String(catA), String(catB)].sort().join(':');
}

async function hydrateBonds(rows, viewerUserId) {
  if (!rows.length) return [];

  const today = getShanghaiDateKey();
  const assetIds = [];
  const partnerCatIds = [];
  rows.forEach((r) => {
    if (r.req_cat_avatar_id) assetIds.push(r.req_cat_avatar_id);
    if (r.tgt_cat_avatar_id) assetIds.push(r.tgt_cat_avatar_id);
    const isRequester = r.requester_user_id === viewerUserId;
    partnerCatIds.push(isRequester ? r.target_cat_id : r.requester_cat_id);
  });

  // 查询每个亲密伙伴猫咪最近的 3 篇广场公开作品
  const uniquePartnerCatIds = [...new Set(partnerCatIds)];
  const recentPostsRes = uniquePartnerCatIds.length
    ? await query(
        `select id, cat_id, title, image_asset_ids, like_count, created_at
         from (
           select id, cat_id, title, image_asset_ids, like_count, created_at,
                  row_number() over (partition by cat_id order by created_at desc) as rn
           from community_post
           where status = 'published' and cat_id = any($1::uuid[])
         ) t
         where rn <= 3`,
        [uniquePartnerCatIds]
      )
    : { rows: [] };

  recentPostsRes.rows.forEach((p) => {
    if (Array.isArray(p.image_asset_ids) && p.image_asset_ids[0]) {
      assetIds.push(p.image_asset_ids[0]);
    }
  });

  const [assetMap, reqAvatars, tgtAvatars, lifePhotoMap] = await Promise.all([
    resolveAssetUrls(assetIds, { preview: true }),
    Promise.all(rows.map((r) => resolveUserAvatarUrl(r.req_user_avatar))),
    Promise.all(rows.map((r) => resolveUserAvatarUrl(r.tgt_user_avatar))),
    loadLifePhotosPreviewMap(uniquePartnerCatIds, { perCat: 6 })
  ]);

  const postsByCat = new Map();
  recentPostsRes.rows.forEach((p) => {
    const coverId = Array.isArray(p.image_asset_ids) ? p.image_asset_ids[0] : null;
    const list = postsByCat.get(p.cat_id) || [];
    list.push({
      id: p.id,
      title: p.title || '',
      coverUrl: coverId ? (assetMap.get(coverId) || '') : '',
      likeCount: Number(p.like_count || 0)
    });
    postsByCat.set(p.cat_id, list);
  });

  return rows.map((r, idx) => {
    const isRequester = r.requester_user_id === viewerUserId;
    const typeMeta = BOND_TYPE_MAP[r.relation_type] || BOND_TYPES[0];
    const intimacy = computeIntimacy(r.intimacy_score);

    const myCat = isRequester
      ? {
          id: r.requester_cat_id,
          name: r.req_cat_name || '小喵',
          breed: r.req_cat_breed || '',
          avatarUrl: r.req_cat_avatar_id ? (assetMap.get(r.req_cat_avatar_id) || '') : ''
        }
      : {
          id: r.target_cat_id,
          name: r.tgt_cat_name || '小喵',
          breed: r.tgt_cat_breed || '',
          avatarUrl: r.tgt_cat_avatar_id ? (assetMap.get(r.tgt_cat_avatar_id) || '') : ''
        };

    const partnerCatId = isRequester ? r.target_cat_id : r.requester_cat_id;
    const partnerLife = lifePhotoMap.get(partnerCatId) || { total: 0, items: [] };
    const partnerCat = isRequester
      ? {
          id: r.target_cat_id,
          name: r.tgt_cat_name || '小喵',
          breed: r.tgt_cat_breed || '',
          gender: r.tgt_cat_gender || '',
          age: r.tgt_cat_age || '',
          coat: r.tgt_cat_coat || '',
          traits: Array.isArray(r.tgt_cat_traits) ? r.tgt_cat_traits : [],
          personality: r.tgt_cat_personality || '',
          pastLifeRole: r.tgt_past_life_role || '',
          catchphrase: r.tgt_catchphrase || '',
          avatarUrl: r.tgt_cat_avatar_id ? (assetMap.get(r.tgt_cat_avatar_id) || '') : '',
          lifePhotoCount: partnerLife.total,
          lifePhotos: partnerLife.items,
          owner: {
            id: r.target_user_id,
            nickname: r.tgt_user_nickname || '言喵铲屎官',
            avatarUrl: tgtAvatars[idx] || ''
          },
          recentPosts: postsByCat.get(partnerCatId) || []
        }
      : {
          id: r.requester_cat_id,
          name: r.req_cat_name || '小喵',
          breed: r.req_cat_breed || '',
          gender: r.req_cat_gender || '',
          age: r.req_cat_age || '',
          coat: r.req_cat_coat || '',
          traits: Array.isArray(r.req_cat_traits) ? r.req_cat_traits : [],
          personality: r.req_cat_personality || '',
          pastLifeRole: r.req_past_life_role || '',
          catchphrase: r.req_catchphrase || '',
          avatarUrl: r.req_cat_avatar_id ? (assetMap.get(r.req_cat_avatar_id) || '') : '',
          lifePhotoCount: partnerLife.total,
          lifePhotos: partnerLife.items,
          owner: {
            id: r.requester_user_id,
            nickname: r.req_user_nickname || '言喵铲屎官',
            avatarUrl: reqAvatars[idx] || ''
          },
          recentPosts: postsByCat.get(partnerCatId) || []
        };

    const bondedDays = r.accepted_at
      ? Math.max(1, Math.floor((Date.now() - new Date(r.accepted_at).getTime()) / 86400000) + 1)
      : 0;
    const myLastInteractDate = isRequester ? r.last_interact_date_a : r.last_interact_date_b;

    return {
      id: r.id,
      status: r.status,
      direction: isRequester ? 'outgoing' : 'incoming',
      relationType: r.relation_type,
      relationLabel: typeMeta.label,
      relationBadge: typeMeta.badge,
      relationTheme: typeMeta.theme,
      customTitle: r.custom_title || '',
      message: r.message || '',
      sourcePostId: r.source_post_id || null,
      intimacy,
      bondedDays,
      interactedToday: myLastInteractDate === today,
      acceptedAt: r.accepted_at ? new Date(r.accepted_at).getTime() : null,
      createdAt: new Date(r.created_at).getTime(),
      myCat,
      partnerCat
    };
  });
}

export default async function bondRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  /** 获取我的猫咪亲密关系总览（已结伴 / 收到的邀请 / 发出的申请） */
  app.get('/', async (request) => {
    const userId = request.user.id;

    const [bondsRes, myCatsRes] = await Promise.all([
      query(
        `select b.*,
                rc.name as req_cat_name, rc.breed as req_cat_breed, rc.gender as req_cat_gender,
                rc.age as req_cat_age, rc.coat as req_cat_coat, rc.traits as req_cat_traits,
                rc.personality as req_cat_personality, rc.avatar_asset_id as req_cat_avatar_id,
                rcp.past_life_role as req_past_life_role, rcp.catchphrase as req_catchphrase,
                ru.display_name as req_user_nickname, ru.avatar_url as req_user_avatar,
                tc.name as tgt_cat_name, tc.breed as tgt_cat_breed, tc.gender as tgt_cat_gender,
                tc.age as tgt_cat_age, tc.coat as tgt_cat_coat, tc.traits as tgt_cat_traits,
                tc.personality as tgt_cat_personality, tc.avatar_asset_id as tgt_cat_avatar_id,
                tcp.past_life_role as tgt_past_life_role, tcp.catchphrase as tgt_catchphrase,
                tu.display_name as tgt_user_nickname, tu.avatar_url as tgt_user_avatar
         from cat_bond b
         join cat rc on rc.id = b.requester_cat_id
         join app_user ru on ru.id = b.requester_user_id
         left join cat_persona rcp on rcp.cat_id = rc.id
         join cat tc on tc.id = b.target_cat_id
         join app_user tu on tu.id = b.target_user_id
         left join cat_persona tcp on tcp.cat_id = tc.id
         where (b.requester_user_id = $1 or b.target_user_id = $1)
           and b.status in ('pending', 'accepted')
         order by b.updated_at desc`,
        [userId]
      ),
      query(
        `select id, name, breed, avatar_asset_id
         from cat
         where user_id = $1 and archived_at is null
         order by is_default desc, created_at asc`,
        [userId]
      )
    ]);

    const myCatAssetMap = await resolveAssetUrls(myCatsRes.rows.map((c) => c.avatar_asset_id));
    const myCats = myCatsRes.rows.map((c) => ({
      id: c.id,
      name: c.name,
      breed: c.breed || '',
      avatarUrl: c.avatar_asset_id ? (myCatAssetMap.get(c.avatar_asset_id) || '') : ''
    }));

    const hydrated = await hydrateBonds(bondsRes.rows, userId);
    const accepted = hydrated.filter((b) => b.status === 'accepted');
    const incomingPending = hydrated.filter((b) => b.status === 'pending' && b.direction === 'incoming');
    const outgoingPending = hydrated.filter((b) => b.status === 'pending' && b.direction === 'outgoing');

    return ok({
      relationTypes: BOND_TYPES,
      myCats,
      accepted,
      incomingPending,
      outgoingPending,
      summary: {
        acceptedCount: accepted.length,
        incomingCount: incomingPending.length,
        outgoingCount: outgoingPending.length
      }
    });
  });

  /** 发起亲密关系绑定邀请 */
  app.post(
    '/request',
    {
      schema: {
        body: {
          type: 'object',
          required: ['myCatId', 'targetCatId', 'relationType'],
          properties: {
            myCatId: { type: 'string', format: 'uuid' },
            targetCatId: { type: 'string', format: 'uuid' },
            relationType: { type: 'string', enum: BOND_TYPES.map((t) => t.key) },
            customTitle: { type: 'string', maxLength: 16 },
            message: { type: 'string', maxLength: 120 },
            sourcePostId: { type: ['string', 'null'] }
          }
        }
      }
    },
    async (request) => {
      const userId = request.user.id;
      const { myCatId, targetCatId, relationType, customTitle = '', message = '', sourcePostId = null } = request.body;

      if (myCatId === targetCatId) {
        throw new AppError('SAME_CAT', '不能让同一只喵和自己绑定关系哦', 400);
      }

      const [myCatRes, targetCatRes] = await Promise.all([
        query('select id, user_id from cat where id = $1 and user_id = $2 and archived_at is null', [myCatId, userId]),
        query('select id, user_id from cat where id = $1 and archived_at is null', [targetCatId])
      ]);

      if (!myCatRes.rows.length) throw errors.badRequest('请先选择你自己的猫咪');
      if (!targetCatRes.rows.length) throw errors.notFound('对方的猫咪档案不存在');

      const targetUserId = targetCatRes.rows[0].user_id;
      const pairKey = makePairKey(myCatId, targetCatId);

      // 如果两只猫都是自己的，直接生效；否则进入待对方确认
      const autoAccept = targetUserId === userId;
      const status = autoAccept ? 'accepted' : 'pending';

      try {
        const inserted = await query(
          `insert into cat_bond (
             requester_user_id, requester_cat_id, target_user_id, target_cat_id,
             pair_key, relation_type, custom_title, message, source_post_id,
             status, accepted_at
           ) values (
             $1, $2, $3, $4,
             $5, $6, $7, $8, $9,
             $10, $11
           )
           returning id, status`,
          [
            userId,
            myCatId,
            targetUserId,
            targetCatId,
            pairKey,
            relationType,
            customTitle.trim(),
            message.trim(),
            sourcePostId || null,
            status,
            autoAccept ? new Date() : null
          ]
        );
        if (!autoAccept) {
          const actorName = request.user.display_name || '一位铲屎官';
          createNotification({
            userId: targetUserId,
            category: 'social',
            type: 'bond_request',
            actorUserId: userId,
            title: `${actorName} 发来亲密关系结伴申请 💞`,
            body: message.trim() || `想与你家主子缔结专属亲密关系，快去查看确认吧~`,
            refType: 'bond',
            refId: inserted.rows[0].id
          });
        }
        return ok({
          id: inserted.rows[0].id,
          status: inserted.rows[0].status,
          autoAccepted: autoAccept
        });
      } catch (err) {
        if (err?.code === '23505') {
          throw new AppError('BOND_ALREADY_EXISTS', '这两只喵已经有待确认或已生效的亲密关系啦', 409);
        }
        throw err;
      }
    }
  );

  /** 同意或婉拒亲密关系邀请 */
  app.post(
    '/:id/respond',
    {
      schema: {
        body: {
          type: 'object',
          required: ['action'],
          properties: {
            action: { type: 'string', enum: ['accept', 'reject'] }
          }
        }
      }
    },
    async (request) => {
      const bondId = request.params.id;
      const userId = request.user.id;
      const { action } = request.body;

      const res = await query(
        `select * from cat_bond where id = $1 and target_user_id = $2 and status = 'pending'`,
        [bondId, userId]
      );
      if (!res.rows.length) {
        throw errors.notFound('邀请不存在或已处理');
      }

      if (action === 'accept') {
        await query(
          `update cat_bond
           set status = 'accepted', accepted_at = now(), updated_at = now()
           where id = $1`,
          [bondId]
        );
        const actorName = request.user.display_name || '对方铲屎官';
        createNotification({
          userId: res.rows[0].requester_user_id,
          category: 'social',
          type: 'bond_accepted',
          actorUserId: userId,
          title: `${actorName} 同意了你的结伴邀请 🎉`,
          body: '亲密关系已正式生效，快去每日贴贴提升亲密等级吧~',
          refType: 'bond',
          refId: bondId
        });
        return ok({ id: bondId, status: 'accepted' });
      }

      await query(
        `update cat_bond
         set status = 'rejected', updated_at = now()
         where id = $1`,
        [bondId]
      );
      return ok({ id: bondId, status: 'rejected' });
    }
  );

  /** 每日贴贴互动（+10 亲密值） */
  app.post('/:id/interact', async (request) => {
    const bondId = request.params.id;
    const userId = request.user.id;
    const today = getShanghaiDateKey();

    const result = await withTransaction(async (client) => {
      const res = await client.query(
        `select * from cat_bond
         where id = $1
           and (requester_user_id = $2 or target_user_id = $2)
           and status = 'accepted'
         for update`,
        [bondId, userId]
      );
      if (!res.rows.length) throw errors.notFound('亲密关系不存在');

      const bond = res.rows[0];
      const isRequester = bond.requester_user_id === userId;
      const lastDate = isRequester ? bond.last_interact_date_a : bond.last_interact_date_b;

      if (lastDate === today) {
        return {
          interacted: false,
          added: 0,
          intimacy: computeIntimacy(bond.intimacy_score)
        };
      }

      const nextScore = Number(bond.intimacy_score || 100) + 10;
      const col = isRequester ? 'last_interact_date_a' : 'last_interact_date_b';
      await client.query(
        `update cat_bond
         set intimacy_score = $1, ${col} = $2, updated_at = now()
         where id = $3`,
        [nextScore, today, bondId]
      );

      return {
        interacted: true,
        added: 10,
        intimacy: computeIntimacy(nextScore)
      };
    });

    return ok(result);
  });

  /** 撤回申请或解除亲密关系 */
  app.delete('/:id', async (request) => {
    const bondId = request.params.id;
    const userId = request.user.id;
    const res = await query(
      `update cat_bond
       set status = 'dissolved', updated_at = now()
       where id = $1
         and (requester_user_id = $2 or target_user_id = $2)
         and status in ('pending', 'accepted')
       returning id`,
      [bondId, userId]
    );
    if (!res.rows.length) throw errors.notFound('亲密关系不存在或已解除');
    return ok({ dissolved: true, id: bondId });
  });
}
