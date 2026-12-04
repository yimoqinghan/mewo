import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { getUserById } from '../../services/identity.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeCity(raw) {
  return String(raw || '').trim().replace(/市$/, '');
}

function blurCoordinate(value) {
  return Number((Math.round(Number(value) * 1000) / 1000).toFixed(3));
}

function resolveScoutTitle(snaps, cities, isMe) {
  if (snaps >= 5) return '全城寻喵天花板';
  if (cities >= 2) return '跨城街拍星探';
  if (snaps >= 2) return '街角常驻星探';
  return isMe ? '新锐街头星探' : '偶遇记录者';
}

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

async function assertOwnedReadyAssets(userId, assetIds) {
  const uniqueIds = [...new Set((assetIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) throw errors.badRequest('至少需要上传一张街拍照片');
  if (uniqueIds.length > 9) throw errors.badRequest('每条喵迹最多上传 9 张照片');
  if (uniqueIds.some((id) => !UUID_RE.test(id))) throw errors.badRequest('照片素材 ID 格式不正确');

  const res = await query(
    `select id from asset
     where owner_user_id = $1
       and id = any($2::uuid[])
       and status = 'ready'`,
    [userId, uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw errors.badRequest('部分照片素材不存在或尚未完成上传');
  }
  return uniqueIds;
}

async function hydrateTraceRecords(rows, viewerUserId = null) {
  if (!rows.length) return [];

  const assetIds = [];
  const recordIds = rows.map((r) => r.id);
  rows.forEach((r) => {
    if (Array.isArray(r.photo_asset_ids)) {
      r.photo_asset_ids.forEach((id) => id && assetIds.push(id));
    }
  });

  const [urlMap, authorAvatars, commentsRes] = await Promise.all([
    resolveAssetUrls(assetIds, { preview: 'large' }),
    Promise.all(rows.map((r) => resolveUserAvatarUrl(r.author_avatar_url))),
    query(
      `select c.id, c.record_id, c.user_id, c.content, c.created_at,
              u.display_name as author_nickname,
              u.avatar_url as author_avatar_url
       from trace_comment c
       join app_user u on u.id = c.user_id
       where c.record_id = any($1::uuid[])
         and c.deleted_at is null
       order by c.created_at desc`,
      [recordIds]
    )
  ]);

  const commentAvatars = await Promise.all(
    commentsRes.rows.map((c) => resolveUserAvatarUrl(c.author_avatar_url))
  );
  const commentsByRecord = new Map();
  commentsRes.rows.forEach((c, idx) => {
    const list = commentsByRecord.get(c.record_id) || [];
    if (list.length < 30) {
      list.push({
        id: c.id,
        userId: c.user_id,
        isMine: Boolean(viewerUserId && viewerUserId === c.user_id),
        authorName: c.author_nickname || '言喵星探',
        authorAvatar: commentAvatars[idx] || '',
        content: c.content,
        createdAt: new Date(c.created_at).getTime()
      });
      commentsByRecord.set(c.record_id, list);
    }
  });

  return rows.map((r, idx) => {
    const rawAssetIds = Array.isArray(r.photo_asset_ids) ? r.photo_asset_ids : [];
    const photos = rawAssetIds.map((id) => urlMap.get(id) || '').filter(Boolean);
    const coverIndex = Math.min(Math.max(0, Number(r.cover_index || 0)), Math.max(0, photos.length - 1));
    const comments = commentsByRecord.get(r.id) || [];
    const city = normalizeCity(r.city);
    const spotName = r.spot_name || '街头偶遇点';
    return {
      id: r.id,
      userId: r.user_id,
      isMine: Boolean(viewerUserId && viewerUserId === r.user_id),
      authorName: r.author_nickname || '言喵星探',
      authorAvatar: authorAvatars[idx] || '',
      city,
      district: r.district || (city ? `${city}市区` : '附近片区'),
      spotName,
      locationLabel: r.location_label || (city ? `${city} · ${spotName}` : spotName),
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      mediaType: r.media_type || 'image',
      photoAssetIds: rawAssetIds,
      photos,
      coverIndex,
      mediaPath: photos[coverIndex] || photos[0] || '',
      nickname: r.nickname || '',
      behavior: r.behavior || '街头偶遇',
      note: r.note || '',
      visibility: r.visibility || 'public',
      recordedAt: new Date(r.recorded_at).getTime(),
      createdAt: new Date(r.created_at).getTime(),
      comments,
      commentCount: comments.length
    };
  });
}

export default async function traceRoutes(app) {
  /** 全服/本人喵迹点位列表 */
  app.get('/', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const scope = request.query?.scope === 'mine' ? 'mine' : 'all';
    const city = normalizeCity(request.query?.city || '');
    const limit = Math.min(Math.max(Number(request.query?.limit) || 120, 1), 200);

    if (scope === 'mine' && !viewer) {
      return ok({ items: [], totalCount: 0, myCount: 0 });
    }

    const params = [];
    const where = ['r.deleted_at is null'];

    if (scope === 'mine') {
      params.push(viewer.id);
      where.push(`r.user_id = $${params.length}`);
    } else if (viewer) {
      params.push(viewer.id);
      where.push(`(r.visibility = 'public' or r.user_id = $${params.length})`);
    } else {
      where.push(`r.visibility = 'public'`);
    }

    if (city && city !== '全部') {
      params.push(city);
      where.push(`regexp_replace(trim(r.city), '市$', '') = $${params.length}`);
    }

    params.push(limit);
    const limitIdx = params.length;

    const listRes = await query(
      `select r.*,
              u.display_name as author_nickname,
              u.avatar_url as author_avatar_url
       from trace_record r
       join app_user u on u.id = r.user_id
       where ${where.join(' and ')}
       order by r.recorded_at desc
       limit $${limitIdx}`,
      params
    );

    const items = await hydrateTraceRecords(listRes.rows, viewer?.id || null);
    const myCount = viewer
      ? items.filter((item) => item.isMine).length
      : 0;

    return ok({
      items,
      totalCount: items.length,
      myCount
    });
  });

  /** 寻喵星探榜：严格按 app_user.id 聚合真实公开喵迹 */
  app.get('/leaderboard', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const tab = ['all', 'local', 'week'].includes(request.query?.tab) ? request.query.tab : 'all';
    const targetCity = normalizeCity(request.query?.city || viewer?.city || '') || '西安';
    const limit = Math.min(Math.max(Number(request.query?.limit) || 50, 1), 100);

    const params = [];
    const where = [
      'r.deleted_at is null',
      `r.visibility = 'public'`,
      `u.status = 'active'`
    ];

    if (tab === 'local') {
      params.push(targetCity);
      where.push(`regexp_replace(trim(r.city), '市$', '') = $${params.length}`);
    }

    const havingClause = tab === 'week'
      ? `having count(*) filter (where b.recorded_at >= now() - interval '7 days') > 0`
      : '';

    const orderBy = tab === 'week'
      ? 's.week_snaps desc, s.snaps desc, s.cities desc, s.latest_at desc, u.id asc'
      : 's.snaps desc, s.cities desc, s.latest_at desc, u.id asc';

    params.push(limit);
    const limitIdx = params.length;
    params.push(viewer?.id || null);
    const viewerIdx = params.length;

    const aggRes = await query(
      `with base as (
         select r.user_id,
                regexp_replace(trim(r.city), '市$', '') as norm_city,
                r.recorded_at
         from trace_record r
         join app_user u on u.id = r.user_id
         where ${where.join(' and ')}
       ),
       city_rank as (
         select user_id,
                norm_city,
                count(*) as cnt,
                row_number() over (partition by user_id order by count(*) desc, max(recorded_at) desc) as rn
         from base
         where norm_city <> ''
         group by user_id, norm_city
       ),
       scored as (
         select b.user_id,
                count(*)::int as snaps,
                count(*) filter (where b.recorded_at >= now() - interval '7 days')::int as week_snaps,
                count(distinct nullif(b.norm_city, ''))::int as cities,
                max(b.recorded_at) as latest_at
         from base b
         group by b.user_id
         ${havingClause}
       ),
       ranked_all as (
         select s.user_id,
                s.snaps,
                s.week_snaps,
                s.cities,
                s.latest_at,
                coalesce(cr.norm_city, '') as primary_city,
                u.display_name,
                u.avatar_url,
                row_number() over (order by ${orderBy})::int as rank,
                count(*) over ()::int as total_scouts
         from scored s
         join app_user u on u.id = s.user_id
         left join city_rank cr on cr.user_id = s.user_id and cr.rn = 1
       )
       select *
       from ranked_all
       where rank <= $${limitIdx}
          or ($${viewerIdx}::uuid is not null and user_id = $${viewerIdx}::uuid)
       order by rank asc`,
      params
    );

    const avatars = await Promise.all(
      aggRes.rows.map((row) => resolveUserAvatarUrl(row.avatar_url))
    );

    const metricKey = tab === 'week' ? 'weekSnaps' : 'snaps';
    const allRows = aggRes.rows.map((row, idx) => {
      const isMe = Boolean(viewer && viewer.id === row.user_id);
      const snaps = Number(row.snaps || 0);
      const weekSnaps = Number(row.week_snaps || 0);
      const cities = Number(row.cities || 0);
      return {
        id: row.user_id,
        userId: row.user_id,
        isMe,
        rank: Number(row.rank || 0),
        name: row.display_name || '言喵星探',
        avatar: avatars[idx] || '',
        city: row.primary_city || targetCity,
        title: resolveScoutTitle(snaps, cities, isMe),
        snaps,
        weekSnaps,
        cities,
        latestAt: row.latest_at ? new Date(row.latest_at).getTime() : 0
      };
    });

    const totalScouts = Number(aggRes.rows[0]?.total_scouts || 0);
    const topRows = allRows.filter((item) => item.rank <= limit);
    const maxVal = Math.max(1, topRows[0]?.[metricKey] || 1);
    const ranked = topRows.map((item) => ({
      ...item,
      score: item[metricKey],
      barPct: item[metricKey] > 0 ? Math.max(16, Math.round((item[metricKey] / maxVal) * 100)) : 8
    }));

    const myMatched = allRows.find((item) => item.isMe) || null;
    let myRankItem = myMatched
      ? {
          ...myMatched,
          score: myMatched[metricKey],
          barPct: myMatched[metricKey] > 0 ? Math.max(16, Math.round((myMatched[metricKey] / maxVal) * 100)) : 8
        }
      : null;
    if (!myRankItem && viewer) {
      const myAvatar = await resolveUserAvatarUrl(viewer.avatar_url);
      myRankItem = {
        id: viewer.id,
        userId: viewer.id,
        isMe: true,
        rank: null,
        name: viewer.display_name || '言喵星探',
        avatar: myAvatar || '',
        city: normalizeCity(viewer.city) || targetCity,
        title: '新锐街头星探',
        snaps: 0,
        weekSnaps: 0,
        score: 0,
        cities: 0,
        barPct: 0,
        latestAt: 0
      };
    }

    return ok({
      tab,
      targetCity,
      podium: ranked.slice(0, 3),
      others: ranked.slice(3),
      myRankItem,
      totalScouts
    });
  });

  /** 发布一条新喵迹 */
  app.post(
    '/',
    {
      preHandler: app.authenticate,
      schema: {
        body: {
          type: 'object',
          required: ['latitude', 'longitude', 'photoAssetIds'],
          properties: {
            city: { type: 'string', maxLength: 40 },
            district: { type: 'string', maxLength: 60 },
            spotName: { type: 'string', maxLength: 100 },
            locationLabel: { type: 'string', maxLength: 140 },
            latitude: { type: 'number', minimum: -90, maximum: 90 },
            longitude: { type: 'number', minimum: -180, maximum: 180 },
            photoAssetIds: { type: 'array', minItems: 1, maxItems: 9, items: { type: 'string' } },
            coverIndex: { type: 'integer', minimum: 0, maximum: 8 },
            nickname: { type: 'string', maxLength: 20 },
            behavior: { type: 'string', maxLength: 30 },
            note: { type: 'string', maxLength: 120 },
            visibility: { type: 'string', enum: ['public', 'private'] }
          }
        }
      }
    },
    async (request) => {
      const body = request.body;
      const photoAssetIds = await assertOwnedReadyAssets(request.user.id, body.photoAssetIds);
      const coverIndex = Math.min(Math.max(0, Number(body.coverIndex || 0)), photoAssetIds.length - 1);
      const city = normalizeCity(body.city || request.user.city || '') || '西安';
      const district = String(body.district || '').trim() || `${city}市区`;
      const spotName = String(body.spotName || '').trim() || '街头偶遇点';
      const locationLabel = String(body.locationLabel || '').trim() || `${city} · ${spotName}`;

      const inserted = await query(
        `insert into trace_record (
           user_id, city, district, spot_name, location_label,
           latitude, longitude, media_type, photo_asset_ids, cover_index,
           nickname, behavior, note, visibility
         )
         values ($1, $2, $3, $4, $5, $6, $7, 'image', $8::uuid[], $9, $10, $11, $12, $13)
         returning *`,
        [
          request.user.id,
          city,
          district,
          spotName,
          locationLabel,
          blurCoordinate(body.latitude),
          blurCoordinate(body.longitude),
          photoAssetIds,
          coverIndex,
          String(body.nickname || '').trim().slice(0, 20),
          String(body.behavior || '街头偶遇').trim().slice(0, 30) || '街头偶遇',
          String(body.note || '').trim().slice(0, 120),
          body.visibility || 'public'
        ]
      );

      const row = {
        ...inserted.rows[0],
        author_nickname: request.user.display_name,
        author_avatar_url: request.user.avatar_url
      };
      const [item] = await hydrateTraceRecords([row], request.user.id);
      return ok({ item });
    }
  );

  /** 更新本人喵迹（改昵称、改地图封面、补拍照片） */
  app.patch(
    '/:id',
    {
      preHandler: app.authenticate,
      schema: {
        body: {
          type: 'object',
          properties: {
            nickname: { type: 'string', maxLength: 20 },
            coverIndex: { type: 'integer', minimum: 0, maximum: 8 },
            photoAssetIds: { type: 'array', minItems: 1, maxItems: 9, items: { type: 'string' } },
            behavior: { type: 'string', maxLength: 30 },
            note: { type: 'string', maxLength: 120 },
            visibility: { type: 'string', enum: ['public', 'private'] }
          }
        }
      }
    },
    async (request) => {
      const recordId = request.params.id;
      if (!UUID_RE.test(recordId)) throw errors.notFound('喵迹记录不存在');

      const existingRes = await query(
        `select * from trace_record where id = $1 and deleted_at is null`,
        [recordId]
      );
      const existing = existingRes.rows[0];
      if (!existing) throw errors.notFound('喵迹记录不存在');
      if (existing.user_id !== request.user.id) throw errors.forbidden('只能编辑自己发布的喵迹');

      const body = request.body || {};
      let nextAssetIds = existing.photo_asset_ids || [];
      if (Array.isArray(body.photoAssetIds)) {
        nextAssetIds = await assertOwnedReadyAssets(request.user.id, body.photoAssetIds);
      }

      const nextCoverIndex = body.coverIndex !== undefined
        ? Math.min(Math.max(0, Number(body.coverIndex)), Math.max(0, nextAssetIds.length - 1))
        : Math.min(Number(existing.cover_index || 0), Math.max(0, nextAssetIds.length - 1));

      const updated = await query(
        `update trace_record
         set nickname = $1,
             cover_index = $2,
             photo_asset_ids = $3::uuid[],
             behavior = $4,
             note = $5,
             visibility = $6,
             updated_at = now()
         where id = $7
         returning *`,
        [
          body.nickname !== undefined ? String(body.nickname).trim().slice(0, 20) : existing.nickname,
          nextCoverIndex,
          nextAssetIds,
          body.behavior !== undefined ? String(body.behavior).trim().slice(0, 30) : existing.behavior,
          body.note !== undefined ? String(body.note).trim().slice(0, 120) : existing.note,
          body.visibility || existing.visibility,
          recordId
        ]
      );

      const row = {
        ...updated.rows[0],
        author_nickname: request.user.display_name,
        author_avatar_url: request.user.avatar_url
      };
      const [item] = await hydrateTraceRecords([row], request.user.id);
      return ok({ item });
    }
  );

  /** 删除本人喵迹（软删除） */
  app.delete(
    '/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const recordId = request.params.id;
      if (!UUID_RE.test(recordId)) throw errors.notFound('喵迹记录不存在');

      const res = await query(
        `update trace_record
         set deleted_at = now(), updated_at = now()
         where id = $1 and user_id = $2 and deleted_at is null
         returning id`,
        [recordId, request.user.id]
      );
      if (!res.rows.length) throw errors.notFound('喵迹记录不存在或无权限删除');
      return ok({ deletedId: recordId });
    }
  );

  /** 对喵迹发表偶遇留言 */
  app.post(
    '/:id/comments',
    {
      preHandler: app.authenticate,
      schema: {
        body: {
          type: 'object',
          required: ['content'],
          properties: {
            content: { type: 'string', minLength: 1, maxLength: 80 }
          }
        }
      }
    },
    async (request) => {
      const recordId = request.params.id;
      if (!UUID_RE.test(recordId)) throw errors.notFound('喵迹记录不存在');

      const content = String(request.body.content || '').trim().slice(0, 80);
      if (!content) throw errors.badRequest('留言内容不能为空');

      const recRes = await query(
        `select id, user_id, visibility from trace_record where id = $1 and deleted_at is null`,
        [recordId]
      );
      const rec = recRes.rows[0];
      if (!rec) throw errors.notFound('喵迹记录不存在');
      if (rec.visibility !== 'public' && rec.user_id !== request.user.id) {
        throw errors.forbidden('该喵迹暂不可留言');
      }

      const inserted = await query(
        `insert into trace_comment (record_id, user_id, content)
         values ($1, $2, $3)
         returning id, record_id, user_id, content, created_at`,
        [recordId, request.user.id, content]
      );
      const c = inserted.rows[0];
      const avatar = await resolveUserAvatarUrl(request.user.avatar_url);

      return ok({
        comment: {
          id: c.id,
          userId: c.user_id,
          isMine: true,
          authorName: request.user.display_name || '言喵星探',
          authorAvatar: avatar || '',
          content: c.content,
          createdAt: new Date(c.created_at).getTime()
        }
      });
    }
  );
}
