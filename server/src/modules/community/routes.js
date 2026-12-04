import { query, withTransaction } from '../../db/pool.js';
import { AppError, ok, errors } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { getUserById } from '../../services/identity.js';
import { resolveAssetUrls, resolveUserAvatarUrl, resolvePreviewVideoUrls } from '../../services/assets.js';
import { createNotification } from '../../services/notifications.js';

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

async function hydratePosts(rows, viewerUserId = null, { preview = false } = {}) {
  if (!rows.length) return [];

  const allAssetIds = [];
  const postIds = [];
  rows.forEach((r) => {
    postIds.push(r.id);
    if (Array.isArray(r.image_asset_ids)) {
      r.image_asset_ids.forEach((id) => id && allAssetIds.push(id));
    }
    if (r.cat_avatar_asset_id) allAssetIds.push(r.cat_avatar_asset_id);
  });

  const uniqueAssetIds = [...new Set(allAssetIds)];

  const [assetMap, mimeMap, userAvatars, likedSet, favSet] = await Promise.all([
    resolveAssetUrls(uniqueAssetIds, { preview }),
    uniqueAssetIds.length
      ? query('select id, mime, object_key from asset where id = any($1::uuid[])', [uniqueAssetIds])
          .then((res) => new Map(res.rows.map((x) => [x.id, { mime: x.mime || '', key: x.object_key || '' }])))
      : Promise.resolve(new Map()),
    Promise.all(rows.map((r) => resolveUserAvatarUrl(r.author_avatar_url))),
    viewerUserId
      ? query(
          'select post_id from community_post_like where user_id = $1 and post_id = any($2::uuid[])',
          [viewerUserId, postIds]
        ).then((res) => new Set(res.rows.map((x) => x.post_id)))
      : Promise.resolve(new Set()),
    viewerUserId
      ? query(
          'select post_id from community_post_favorite where user_id = $1 and post_id = any($2::uuid[])',
          [viewerUserId, postIds]
        ).then((res) => new Set(res.rows.map((x) => x.post_id)))
      : Promise.resolve(new Set())
  ]);

  const gifAssetIds = [];
  uniqueAssetIds.forEach((id) => {
    const meta = mimeMap.get(id);
    if (meta && (meta.mime === 'image/gif' || /\.gif$/i.test(meta.key || ''))) {
      gifAssetIds.push(id);
    }
  });
  const [gifPosterMap, previewVideoMap] = await Promise.all([
    gifAssetIds.length ? resolveAssetUrls(gifAssetIds, { preview: 'gif-poster' }) : Promise.resolve(new Map()),
    gifAssetIds.length ? resolvePreviewVideoUrls(gifAssetIds) : Promise.resolve(new Map())
  ]);

  return rows.map((row, idx) => {
    const imageIds = Array.isArray(row.image_asset_ids) ? row.image_asset_ids : [];
    const images = imageIds
      .map((id) => {
        const meta = mimeMap.get(id);
        const url = assetMap.get(id) || null;
        const mime = meta?.mime || '';
        const isGif = mime === 'image/gif' || /\.gif$/i.test(meta?.key || '') || /\.gif(\?|$)/i.test(url || '');
        const posterUrl = isGif ? (gifPosterMap.get(id) || '') : '';
        const previewVideoUrl = isGif ? (previewVideoMap.get(id) || '') : '';
        return { assetId: id, url, mime, isGif, posterUrl, previewVideoUrl };
      })
      .filter((img) => Boolean(img.url));
    const coverUrl = images[0]?.url || '';
    const coverIsGif = Boolean(images[0]?.isGif);
    const coverPosterUrl = images[0]?.posterUrl || '';
    const coverPreviewVideoUrl = images[0]?.previewVideoUrl || '';
    const catAvatarUrl = row.cat_avatar_asset_id ? (assetMap.get(row.cat_avatar_asset_id) || '') : '';

    return {
      id: row.id,
      workId: row.work_id || null,
      postType: row.post_type || 'normal',
      goodieMeta: row.goodie_meta || null,
      isPureWork: Boolean(row.post_type !== 'goodie' && row.work_id && String(row.content || '').trim().length <= 16),
      title: row.title || '',
      content: row.content || '',
      tags: Array.isArray(row.tags) ? row.tags : [],
      coverUrl,
      coverIsGif,
      coverPosterUrl,
      coverPreviewVideoUrl,
      images,
      coverAspectRatio: Number(row.cover_aspect_ratio || 1.25),
      likeCount: Number(row.like_count || 0),
      favoriteCount: Number(row.favorite_count || 0),
      commentCount: Number(row.comment_count || 0),
      liked: likedSet.has(row.id),
      favorited: favSet.has(row.id),
      isOwner: Boolean(viewerUserId && viewerUserId === row.user_id),
      createdAt: new Date(row.created_at).getTime(),
      author: {
        id: row.user_id,
        nickname: row.author_nickname || '言喵铲屎官',
        avatarUrl: userAvatars[idx] || ''
      },
      cat: {
        id: row.cat_id,
        name: row.cat_name || '小喵',
        breed: row.cat_breed || '',
        gender: row.cat_gender || '',
        age: row.cat_age || '',
        traits: Array.isArray(row.cat_traits) ? row.cat_traits : [],
        personality: row.cat_personality || '',
        avatarUrl: catAvatarUrl
      }
    };
  });
}

/**
 * 同一页内按作者打散：避免同一位铲屎官的多条帖子在瀑布流里紧挨刷屏。
 * 仅微调本页内部顺序，不影响跨页 offset 的确定性（零重复、零漏帖）。
 */
function diversifyByAuthor(rows = []) {
  if (rows.length <= 2) return rows;
  const pool = [...rows];
  const result = [];
  while (pool.length) {
    const prevAuthor = result[result.length - 1]?.user_id;
    const prev2Author = result[result.length - 2]?.user_id;
    let pickIdx = pool.findIndex((r) => r.user_id !== prevAuthor && r.user_id !== prev2Author);
    if (pickIdx < 0) pickIdx = pool.findIndex((r) => r.user_id !== prevAuthor);
    if (pickIdx < 0) pickIdx = 0;
    result.push(pool.splice(pickIdx, 1)[0]);
  }
  return result;
}

export default async function communityRoutes(app) {
  /** 社区广场瀑布流列表 */
  app.get('/posts', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const tab = String(request.query.tab || 'recommend').trim();
    const q = String(request.query.q || '').trim();
    const catIdFilter = String(request.query.catId || '').trim();
    const postTypeFilter = String(request.query.postType || '').trim();
    const goodieCategory = String(request.query.goodieCategory || '').trim();
    const rawSeed = String(request.query.seed || '').trim().slice(0, 48);
    const limit = Math.min(Math.max(Number(request.query.limit) || 20, 1), 40);
    const offset = Math.max(Number(request.query.offset) || 0, 0);

    const authTabs = ['following', 'liked', 'favorited', 'mine'];
    if (authTabs.includes(tab) && !viewer) {
      return ok({ items: [], hasMore: false, requiresLogin: true });
    }

    const params = [];
    const where = [`p.status = 'published'`];
    let joinExtra = '';
    const useSmartRank = (tab === 'recommend' || tab === 'goodie') && !catIdFilter;
    let orderBy = 'p.created_at desc';

    if (tab === 'latest') {
      orderBy = 'p.created_at desc';
    } else if (tab === 'goodie') {
      where.push(`p.post_type = 'goodie'`);
    } else if (tab === 'following') {
      params.push(viewer.id);
      joinExtra = `join user_follow uf on uf.followee_id = p.user_id and uf.follower_id = $${params.length}`;
      orderBy = 'p.created_at desc';
    } else if (tab === 'liked') {
      params.push(viewer.id);
      joinExtra = `join community_post_like pl on pl.post_id = p.id and pl.user_id = $${params.length}`;
      orderBy = 'pl.created_at desc';
    } else if (tab === 'favorited') {
      params.push(viewer.id);
      joinExtra = `join community_post_favorite pf on pf.post_id = p.id and pf.user_id = $${params.length}`;
      orderBy = 'pf.created_at desc';
    } else if (tab === 'mine') {
      params.push(viewer.id);
      where.push(`p.user_id = $${params.length}`);
      orderBy = 'p.created_at desc';
    }

    if (postTypeFilter === 'goodie' || postTypeFilter === 'normal') {
      params.push(postTypeFilter);
      where.push(`p.post_type = $${params.length}`);
    }

    if (goodieCategory) {
      params.push(goodieCategory);
      where.push(`p.post_type = 'goodie' and coalesce(p.goodie_meta->>'category', '') = $${params.length}`);
    }

    if (catIdFilter) {
      params.push(catIdFilter);
      where.push(`p.cat_id = $${params.length}`);
      orderBy = 'p.created_at desc';
    }

    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      where.push(`(p.title ilike $${idx} or p.content ilike $${idx} or c.name ilike $${idx} or u.display_name ilike $${idx} or coalesce(p.goodie_meta->>'name', '') ilike $${idx})`);
    }

    if (useSmartRank) {
      // 4 层混合推荐排序：时间重力衰减 + 新帖冷启动流量池 + 会话种子扰动 + 轻个性化（同城加权/已赞降权/本人刚发必见）
      const halfHourBucket = Math.floor(Date.now() / (30 * 60 * 1000));
      const rankSeed = rawSeed || `${viewer?.id || 'guest'}:${halfHourBucket}`;
      params.push(rankSeed);
      const seedIdx = params.length;
      params.push(viewer?.id || null);
      const viewerIdx = params.length;
      const viewerCity = String(viewer?.city || '').trim().replace(/市$/, '');
      params.push(viewerCity);
      const cityIdx = params.length;

      orderBy = `
        (
          case
            when $${viewerIdx}::uuid is not null
                 and p.user_id = $${viewerIdx}::uuid
                 and p.created_at >= now() - interval '10 minutes'
            then 100.0
            else 0.0
          end
          +
          (
            (
              1.0
              + p.like_count * 2.0
              + p.comment_count * 3.0
              + p.favorite_count * 4.0
              + case
                  when p.created_at >= now() - interval '3 hours' then 20.0
                  when p.created_at >= now() - interval '24 hours' then 10.0
                  when p.created_at >= now() - interval '72 hours' then 4.0
                  else 0.0
                end
            )
            / power(greatest(0.0, extract(epoch from (now() - p.created_at)) / 3600.0) + 2.0, 1.35)
          )
          * (0.78 + ((abs(hashtext(p.id::text || $${seedIdx}::text)) % 47) / 100.0))
          * case
              when $${cityIdx}::text <> ''
                   and regexp_replace(trim(coalesce(u.city, '')), '市$', '') = $${cityIdx}::text
              then 1.15
              else 1.0
            end
          * case
              when $${viewerIdx}::uuid is not null
                   and p.created_at < now() - interval '6 hours'
                   and exists (
                     select 1 from community_post_like vl
                     where vl.post_id = p.id and vl.user_id = $${viewerIdx}::uuid
                   )
              then 0.68
              else 1.0
            end
        ) desc,
        p.created_at desc
      `;
    }

    params.push(limit + 1);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    const sql = `
      select p.*,
             u.display_name as author_nickname,
             u.avatar_url as author_avatar_url,
             c.name as cat_name,
             c.breed as cat_breed,
             c.gender as cat_gender,
             c.age as cat_age,
             c.traits as cat_traits,
             c.personality as cat_personality,
             c.avatar_asset_id as cat_avatar_asset_id
      from community_post p
      join app_user u on u.id = p.user_id
      join cat c on c.id = p.cat_id
      ${joinExtra}
      where ${where.join(' and ')}
      order by ${orderBy}
      limit $${limitIdx} offset $${offsetIdx}
    `;

    const res = await query(sql, params);
    const hasMore = res.rows.length > limit;
    const rawSliced = hasMore ? res.rows.slice(0, limit) : res.rows;
    const sliced = useSmartRank ? diversifyByAuthor(rawSliced) : rawSliced;
    const items = await hydratePosts(sliced, viewer?.id || null, { preview: true });

    return ok({ items, hasMore, requiresLogin: false });
  });

  /** 作品详情 + 评论 + 猫咪名片 + 关注态 */
  app.get('/posts/:id', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const postId = request.params.id;

    const res = await query(
      `select p.*,
              u.display_name as author_nickname,
              u.avatar_url as author_avatar_url,
              c.name as cat_name,
              c.breed as cat_breed,
              c.gender as cat_gender,
              c.age as cat_age,
              c.traits as cat_traits,
              c.personality as cat_personality,
              c.avatar_asset_id as cat_avatar_asset_id,
              cp.past_life_role as cat_past_life_role,
              cp.catchphrase as cat_catchphrase
       from community_post p
       join app_user u on u.id = p.user_id
       join cat c on c.id = p.cat_id
       left join cat_persona cp on cp.cat_id = c.id
       where p.id = $1 and p.status = 'published'`,
      [postId]
    );
    if (!res.rows.length) throw errors.notFound('作品不存在或已删除');

    const row = res.rows[0];
    const [hydrated] = await hydratePosts([row], viewer?.id || null);
    hydrated.cat.pastLifeRole = row.cat_past_life_role || '';
    hydrated.cat.catchphrase = row.cat_catchphrase || '';

    const [followRes, commentsRes] = await Promise.all([
      viewer && viewer.id !== row.user_id
        ? query(
            'select 1 from user_follow where follower_id = $1 and followee_id = $2',
            [viewer.id, row.user_id]
          )
        : Promise.resolve({ rows: [] }),
      query(
        `select cm.id, cm.user_id, cm.content, cm.created_at,
                u.display_name as nickname, u.avatar_url
         from community_post_comment cm
         join app_user u on u.id = cm.user_id
         where cm.post_id = $1 and cm.deleted_at is null
         order by cm.created_at asc
         limit 100`,
        [postId]
      )
    ]);

    const commentAvatars = await Promise.all(
      commentsRes.rows.map((cm) => resolveUserAvatarUrl(cm.avatar_url))
    );

    const comments = commentsRes.rows.map((cm, idx) => ({
      id: cm.id,
      content: cm.content,
      createdAt: new Date(cm.created_at).getTime(),
      canDelete: Boolean(viewer && (viewer.id === cm.user_id || viewer.id === row.user_id)),
      author: {
        id: cm.user_id,
        nickname: cm.nickname || '言喵铲屎官',
        avatarUrl: commentAvatars[idx] || ''
      }
    }));

    return ok({
      post: {
        ...hydrated,
        isFollowingAuthor: followRes.rows.length > 0
      },
      comments
    });
  });

  // 以下均需登录
  app.register(async function protectedCommunityRoutes(protectedApp) {
    protectedApp.addHook('preHandler', app.authenticate);

    /** 发布广场作品 */
    protectedApp.post(
      '/posts',
      {
        schema: {
          body: {
            type: 'object',
            required: ['catId'],
            properties: {
              catId: { type: 'string', format: 'uuid' },
              workId: { type: ['string', 'null'] },
              postType: { type: 'string', enum: ['normal', 'goodie'] },
              goodieMeta: {
                type: ['object', 'null'],
                properties: {
                  name: { type: 'string', maxLength: 48 },
                  category: { type: 'string', maxLength: 20 },
                  verdict: { type: 'string', maxLength: 20 },
                  priceRange: { type: 'string', maxLength: 24 },
                  suitableFor: { type: 'string', maxLength: 48 }
                }
              },
              title: { type: 'string', maxLength: 60 },
              content: { type: 'string', maxLength: 1000 },
              tags: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 20 } },
              imageAssetIds: { type: 'array', maxItems: 6, items: { type: 'string', format: 'uuid' } },
              coverAspectRatio: { type: 'number', minimum: 0.6, maximum: 2.2 }
            }
          }
        }
      },
      async (request) => {
        const userId = request.user.id;
        const b = request.body;

        const catRes = await query(
          'select id from cat where id = $1 and user_id = $2 and archived_at is null',
          [b.catId, userId]
        );
        if (!catRes.rows.length) {
          throw errors.badRequest('请选择属于你的有效猫咪档案');
        }

        let imageAssetIds = Array.isArray(b.imageAssetIds) ? [...b.imageAssetIds] : [];
        let workId = b.workId || null;
        if (workId) {
          const workRes = await query(
            'select id, cover_asset_id from work where id = $1 and user_id = $2 and deleted_at is null',
            [workId, userId]
          );
          if (!workRes.rows.length) {
            workId = null;
          } else if (!imageAssetIds.length && workRes.rows[0].cover_asset_id) {
            imageAssetIds = [workRes.rows[0].cover_asset_id];
          }
        }

        if (!imageAssetIds.length) {
          throw errors.badRequest('请至少选择一张创作作品或猫咪照片');
        }

        const uniqueAssetIds = [...new Set(imageAssetIds)];
        const assetRes = await query(
          `select id from asset where id = any($1::uuid[]) and owner_user_id = $2 and status = 'ready'`,
          [uniqueAssetIds, userId]
        );
        if (assetRes.rows.length !== uniqueAssetIds.length) {
          throw errors.badRequest('部分图片尚未上传完成或无权使用，请重新选择');
        }

        const postType = b.postType === 'goodie' ? 'goodie' : 'normal';
        let goodieMeta = null;
        if (postType === 'goodie') {
          const gm = b.goodieMeta || {};
          const gName = String(gm.name || '').trim().slice(0, 48);
          if (!gName) {
            throw errors.badRequest('请填写好物名称');
          }
          const validCats = ['主粮', '零食冻干', '猫砂', '玩具', '日用', '保健'];
          const validVerdicts = ['无限回购', '强烈安利', '谨慎避坑'];
          goodieMeta = {
            name: gName,
            category: validCats.includes(gm.category) ? gm.category : '日用',
            verdict: validVerdicts.includes(gm.verdict) ? gm.verdict : '强烈安利',
            priceRange: String(gm.priceRange || '').trim().slice(0, 24),
            suitableFor: String(gm.suitableFor || '').trim().slice(0, 48)
          };
        }

        const title = String(b.title || '').trim();
        const content = String(b.content || '').trim();
        if (!title && !content && !goodieMeta) {
          throw errors.badRequest('请填写作品标题或配文');
        }

        const tags = (b.tags || [])
          .map((t) => String(t || '').trim().replace(/^#/, ''))
          .filter(Boolean)
          .slice(0, 6);

        const inserted = await query(
          `insert into community_post (
             user_id, cat_id, work_id, post_type, goodie_meta, title, content, tags,
             image_asset_ids, cover_aspect_ratio
           ) values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9::uuid[], $10)
           returning id`,
          [
            userId,
            b.catId,
            workId,
            postType,
            goodieMeta ? JSON.stringify(goodieMeta) : null,
            title || (goodieMeta ? goodieMeta.name : content.slice(0, 24)),
            content,
            tags,
            imageAssetIds,
            b.coverAspectRatio || 1.25
          ]
        );

        if (workId) {
          await query(
            `update work set visibility = 'public', saved_at = coalesce(saved_at, now()) where id = $1 and user_id = $2`,
            [workId, userId]
          );
        }

        return ok({ id: inserted.rows[0].id });
      }
    );

    /** 删除自己发布的作品 */
    protectedApp.delete('/posts/:id', async (request) => {
      const res = await query(
        `update community_post
         set status = 'deleted', updated_at = now()
         where id = $1 and user_id = $2 and status <> 'deleted'
         returning id, work_id`,
        [request.params.id, request.user.id]
      );
      if (!res.rows.length) throw errors.notFound('作品不存在或无权删除');
      const linkedWorkId = res.rows[0].work_id;
      if (linkedWorkId) {
        await query(
          `update work set visibility = 'private'
           where id = $1 and user_id = $2
             and not exists (
               select 1 from community_post where work_id = $1 and status = 'published'
             )`,
          [linkedWorkId, request.user.id]
        );
      }
      return ok({ deleted: true, id: request.params.id });
    });

    /** 点赞 / 取消点赞 */
    protectedApp.post('/posts/:id/like', async (request) => {
      const postId = request.params.id;
      const userId = request.user.id;
      const result = await withTransaction(async (client) => {
        const postRes = await client.query(
          `select id, user_id, title, like_count from community_post where id = $1 and status = 'published' for update`,
          [postId]
        );
        if (!postRes.rows.length) throw errors.notFound('作品不存在');
        const postOwnerId = postRes.rows[0].user_id;
        const postTitle = postRes.rows[0].title || '你的广场笔记';

        const existing = await client.query(
          'select 1 from community_post_like where post_id = $1 and user_id = $2',
          [postId, userId]
        );
        let liked;
        let likeCount;
        if (existing.rows.length) {
          await client.query(
            'delete from community_post_like where post_id = $1 and user_id = $2',
            [postId, userId]
          );
          const upd = await client.query(
            'update community_post set like_count = greatest(like_count - 1, 0) where id = $1 returning like_count',
            [postId]
          );
          liked = false;
          likeCount = Number(upd.rows[0].like_count || 0);
        } else {
          await client.query(
            'insert into community_post_like (post_id, user_id) values ($1, $2)',
            [postId, userId]
          );
          const upd = await client.query(
            'update community_post set like_count = like_count + 1 where id = $1 returning like_count',
            [postId]
          );
          liked = true;
          likeCount = Number(upd.rows[0].like_count || 0);
        }
        return { liked, likeCount, postOwnerId, postTitle };
      });
      if (result.liked) {
        const actorName = request.user.display_name || '一位喵友';
        createNotification({
          userId: result.postOwnerId,
          category: 'interaction',
          type: 'post_like',
          actorUserId: userId,
          title: `${actorName} 赞了你的广场笔记`,
          body: `「${result.postTitle}」收获了一个新赞 ♥`,
          refType: 'post',
          refId: postId
        });
      }
      return ok({ liked: result.liked, likeCount: result.likeCount });
    });

    /** 收藏 / 取消收藏 */
    protectedApp.post('/posts/:id/favorite', async (request) => {
      const postId = request.params.id;
      const userId = request.user.id;
      const result = await withTransaction(async (client) => {
        const postRes = await client.query(
          `select id, user_id, title, favorite_count from community_post where id = $1 and status = 'published' for update`,
          [postId]
        );
        if (!postRes.rows.length) throw errors.notFound('作品不存在');
        const postOwnerId = postRes.rows[0].user_id;
        const postTitle = postRes.rows[0].title || '你的广场笔记';

        const existing = await client.query(
          'select 1 from community_post_favorite where post_id = $1 and user_id = $2',
          [postId, userId]
        );
        let favorited;
        let favoriteCount;
        if (existing.rows.length) {
          await client.query(
            'delete from community_post_favorite where post_id = $1 and user_id = $2',
            [postId, userId]
          );
          const upd = await client.query(
            'update community_post set favorite_count = greatest(favorite_count - 1, 0) where id = $1 returning favorite_count',
            [postId]
          );
          favorited = false;
          favoriteCount = Number(upd.rows[0].favorite_count || 0);
        } else {
          await client.query(
            'insert into community_post_favorite (post_id, user_id) values ($1, $2)',
            [postId, userId]
          );
          const upd = await client.query(
            'update community_post set favorite_count = favorite_count + 1 where id = $1 returning favorite_count',
            [postId]
          );
          favorited = true;
          favoriteCount = Number(upd.rows[0].favorite_count || 0);
        }
        return { favorited, favoriteCount, postOwnerId, postTitle };
      });
      if (result.favorited) {
        const actorName = request.user.display_name || '一位喵友';
        createNotification({
          userId: result.postOwnerId,
          category: 'interaction',
          type: 'post_favorite',
          actorUserId: userId,
          title: `${actorName} 收藏了你的广场笔记`,
          body: `「${result.postTitle}」被加入收藏夹 ★`,
          refType: 'post',
          refId: postId
        });
      }
      return ok({ favorited: result.favorited, favoriteCount: result.favoriteCount });
    });

    /** 发表评论 */
    protectedApp.post(
      '/posts/:id/comments',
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
        const postId = request.params.id;
        const userId = request.user.id;
        const content = request.body.content.trim();
        if (!content) throw errors.badRequest('评论内容不能为空');

        const result = await withTransaction(async (client) => {
          const postRes = await client.query(
            `select id, user_id, title from community_post where id = $1 and status = 'published' for update`,
            [postId]
          );
          if (!postRes.rows.length) throw errors.notFound('作品不存在');

          const inserted = await client.query(
            `insert into community_post_comment (post_id, user_id, content)
             values ($1, $2, $3)
             returning id, content, created_at`,
            [postId, userId, content]
          );
          const upd = await client.query(
            'update community_post set comment_count = comment_count + 1 where id = $1 returning comment_count',
            [postId]
          );
          return {
            comment: inserted.rows[0],
            commentCount: Number(upd.rows[0].comment_count || 0),
            postOwnerId: postRes.rows[0].user_id,
            postTitle: postRes.rows[0].title || '你的广场笔记'
          };
        });

        const actorName = request.user.display_name || request.user.nickname || '言喵铲屎官';
        createNotification({
          userId: result.postOwnerId,
          category: 'interaction',
          type: 'post_comment',
          actorUserId: userId,
          title: `${actorName} 评论了你的笔记`,
          body: `「${result.postTitle}」：${content}`,
          refType: 'post',
          refId: postId
        });

        const avatarUrl = await resolveUserAvatarUrl(request.user.avatar_url);
        return ok({
          commentCount: result.commentCount,
          comment: {
            id: result.comment.id,
            content: result.comment.content,
            createdAt: new Date(result.comment.created_at).getTime(),
            canDelete: true,
            author: {
              id: userId,
              nickname: request.user.display_name || request.user.nickname || '言喵铲屎官',
              avatarUrl: avatarUrl || ''
            }
          }
        });
      }
    );

    /** 删除评论 */
    protectedApp.delete('/posts/:id/comments/:commentId', async (request) => {
      const { id: postId, commentId } = request.params;
      const userId = request.user.id;
      const result = await withTransaction(async (client) => {
        const cmRes = await client.query(
          `select cm.id, cm.user_id, p.user_id as post_owner_id
           from community_post_comment cm
           join community_post p on p.id = cm.post_id
           where cm.id = $1 and cm.post_id = $2 and cm.deleted_at is null`,
          [commentId, postId]
        );
        if (!cmRes.rows.length) throw errors.notFound('评论不存在');
        const cm = cmRes.rows[0];
        if (cm.user_id !== userId && cm.post_owner_id !== userId) {
          throw errors.forbidden('无权删除该评论');
        }
        await client.query(
          'update community_post_comment set deleted_at = now() where id = $1',
          [commentId]
        );
        const upd = await client.query(
          'update community_post set comment_count = greatest(comment_count - 1, 0) where id = $1 returning comment_count',
          [postId]
        );
        return { commentCount: Number(upd.rows[0]?.comment_count || 0) };
      });
      return ok({ deleted: true, ...result });
    });

    /** 关注 / 取消关注作者 */
    protectedApp.post('/users/:userId/follow', async (request) => {
      const followerId = request.user.id;
      const followeeId = request.params.userId;
      if (followerId === followeeId) {
        throw new AppError('CANNOT_FOLLOW_SELF', '不能关注自己哦', 400);
      }
      const existing = await query(
        'select 1 from user_follow where follower_id = $1 and followee_id = $2',
        [followerId, followeeId]
      );
      if (existing.rows.length) {
        await query(
          'delete from user_follow where follower_id = $1 and followee_id = $2',
          [followerId, followeeId]
        );
        return ok({ following: false });
      }
      await query(
        'insert into user_follow (follower_id, followee_id) values ($1, $2) on conflict do nothing',
        [followerId, followeeId]
      );
      return ok({ following: true });
    });
  });
}
