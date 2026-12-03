import { query, withTransaction } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { resolveAssetUrls, resolveVideoAssetRefs, resolvePreviewVideoUrls } from '../../services/assets.js';

const SERIALIZE_SQL = `
  select w.*,
         j.result->>'mime' as output_mime,
         coalesce(
           (select json_agg(json_build_object('id', c.id, 'name', c.name) order by c.created_at)
            from cat c where c.id = any(w.cat_ids)),
           '[]'::json
         ) as cats,
         plaza.id as plaza_post_id,
         plaza.status as plaza_status,
         plaza.like_count as plaza_like_count,
         plaza.favorite_count as plaza_favorite_count,
         plaza.comment_count as plaza_comment_count
  from work w
  left join generation_job j on j.id = w.job_id
  left join lateral (
    select cp.id, cp.status, cp.like_count, cp.favorite_count, cp.comment_count
    from community_post cp
    where cp.work_id = w.id
    order by (cp.status = 'published') desc, cp.updated_at desc
    limit 1
  ) plaza on true
  where w.user_id = $1 and w.deleted_at is null
`;

function serialize(row, urlMap, videoMap = new Map(), gifPosterMap = new Map(), previewVideoMap = new Map()) {
  const video = row.output_mime === 'video/mp4' ? videoMap.get(row.cover_asset_id) : null;
  const inPlaza = row.output_mime === 'video/mp4' ? row.visibility === 'public' : row.plaza_status === 'published';
  return {
    id: row.id,
    jobId: row.job_id,
    templateKey: row.template_key,
    title: row.title,
    body: row.body,
    cats: row.cats || [],
    catIds: row.cat_ids || [],
    cover: row.cover_asset_id
      ? {
          assetId: row.cover_asset_id,
          url: urlMap.get(row.cover_asset_id) || null,
          posterUrl: video?.posterUrl || gifPosterMap.get(row.cover_asset_id) || null,
          previewVideoUrl: previewVideoMap.get(row.cover_asset_id) || null
        }
      : null,
    media: video,
    visibility: row.visibility,
    inPlaza,
    plazaPost: row.plaza_post_id
      ? {
          id: row.plaza_post_id,
          status: row.plaza_status,
          likeCount: Number(row.plaza_like_count || 0),
          favoriteCount: Number(row.plaza_favorite_count || 0),
          commentCount: Number(row.plaza_comment_count || 0)
        }
      : null,
    outputMime: row.output_mime || null,
    saved: Boolean(row.saved_at),
    createdAt: row.created_at
  };
}

export default async function workRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  /**
   * 作品列表。默认只返回用户保存过的作品；
   * saved=false 时返回「最近生成」，对应 P0 里轻量的最近记录。
   */
  app.get('/', async (request) => {
    const limit = Math.min(Number(request.query?.limit) || 20, 50);
    const savedOnly = request.query?.saved !== 'false';
    const catId = request.query?.catId;
    const before = request.query?.before;

    const conditions = [];
    const values = [request.user.id];
    let index = 2;

    if (savedOnly) conditions.push('w.saved_at is not null');
    if (catId) {
      conditions.push(`$${index} = any(w.cat_ids)`);
      values.push(catId);
      index += 1;
    }
    if (before) {
      conditions.push(`w.created_at < $${index}`);
      values.push(before);
      index += 1;
    }

    values.push(limit);
    const sql = `
      ${SERIALIZE_SQL}
      ${conditions.length ? `and ${conditions.join(' and ')}` : ''}
      order by w.created_at desc
      limit $${index}
    `;

    const result = await query(sql, values);
    const gifAssetIds = result.rows
      .filter((row) => row.output_mime === 'image/gif' || row.template_key === 'special-gif')
      .map((row) => row.cover_asset_id);
    const [urlMap, videoMap, gifPosterMap, previewVideoMap] = await Promise.all([
      resolveAssetUrls(result.rows.map((row) => row.cover_asset_id), { preview: true }),
      resolveVideoAssetRefs(result.rows.filter((row) => row.output_mime === 'video/mp4').map((row) => row.cover_asset_id)),
      gifAssetIds.length ? resolveAssetUrls(gifAssetIds, { preview: 'gif-poster' }) : Promise.resolve(new Map()),
      gifAssetIds.length ? resolvePreviewVideoUrls(gifAssetIds) : Promise.resolve(new Map())
    ]);

    return ok({
      items: result.rows.map((row) => serialize(row, urlMap, videoMap, gifPosterMap, previewVideoMap)),
      // 简单游标：拿最后一条的 createdAt 作为下一页 before
      nextCursor: result.rows.length === limit ? result.rows[result.rows.length - 1].created_at : null
    });
  });

  /** 喵视频公开流：仅返回用户已主动发布（visibility = 'public'）的 MP4 喵影 */
  app.get('/public-videos', async (request) => {
    const limit = Math.min(Number(request.query?.limit) || 30, 50);
    const result = await query(
      `select w.*,
              j.result->>'mime' as output_mime,
              coalesce(
                (select json_agg(json_build_object('id', c.id, 'name', c.name) order by c.created_at)
                 from cat c where c.id = any(w.cat_ids)),
                '[]'::json
              ) as cats
       from work w
       join generation_job j on j.id = w.job_id
       where j.result->>'mime' = 'video/mp4'
         and w.visibility = 'public'
         and w.deleted_at is null
         and w.cover_asset_id is not null
       order by w.created_at desc
       limit $1`,
      [limit]
    );
    const assetIds = result.rows.map((row) => row.cover_asset_id);
    const [urlMap, videoMap] = await Promise.all([
      resolveAssetUrls(assetIds),
      resolveVideoAssetRefs(assetIds)
    ]);
    return ok({
      items: result.rows
        .map((row) => serialize(row, urlMap, videoMap))
        .filter((item) => item.media?.hlsUrl || item.media?.url)
    });
  });

  app.get('/:id', async (request) => {
    const result = await query(`${SERIALIZE_SQL} and w.id = $2`, [request.user.id, request.params.id]);
    const row = result.rows[0];
    if (!row) throw errors.notFound('作品不存在');
    const isGif = row.output_mime === 'image/gif' || row.template_key === 'special-gif';
    const [urlMap, videoMap, gifPosterMap, previewVideoMap] = await Promise.all([
      resolveAssetUrls([row.cover_asset_id]),
      resolveVideoAssetRefs(row.output_mime === 'video/mp4' ? [row.cover_asset_id] : []),
      isGif ? resolveAssetUrls([row.cover_asset_id], { preview: 'gif-poster' }) : Promise.resolve(new Map()),
      isGif ? resolvePreviewVideoUrls([row.cover_asset_id]) : Promise.resolve(new Map())
    ]);
    return ok({ work: serialize(row, urlMap, videoMap, gifPosterMap, previewVideoMap) });
  });

  /** 用户主动保存：进入作品库，不再受「最近生成」清理影响 */
  app.post('/:id/save', async (request) => {
    const result = await query(
      `update work set saved_at = now()
       where id = $1 and user_id = $2 and deleted_at is null
       returning saved_at`,
      [request.params.id, request.user.id]
    );
    if (!result.rows.length) throw errors.notFound('作品不存在');
    return ok({ saved: true, savedAt: result.rows[0].saved_at });
  });

  app.patch(
    '/:id',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            visibility: { type: 'string', enum: ['private', 'unlisted', 'public'] },
            title: { type: 'string', maxLength: 100 }
          }
        }
      }
    },
    async (request) => {
      const sets = [];
      const values = [request.params.id, request.user.id];
      let index = 3;

      if (request.body.visibility) {
        sets.push(`visibility = $${index}`);
        values.push(request.body.visibility);
        index += 1;
      }
      if (request.body.title !== undefined) {
        sets.push(`title = $${index}`);
        values.push(request.body.title);
        index += 1;
      }
      if (!sets.length) throw errors.badRequest('没有需要更新的字段');

      const result = await query(
        `update work set ${sets.join(', ')}
         where id = $1 and user_id = $2 and deleted_at is null
         returning id, visibility, title`,
        values
      );
      if (!result.rows.length) throw errors.notFound('作品不存在');
      return ok({ work: result.rows[0] });
    }
  );

  /** 一键发布喵作到广场 / 随时从广场撤回为私密 */
  app.post(
    '/:id/plaza',
    {
      schema: {
        body: {
          type: 'object',
          required: ['published'],
          properties: {
            published: { type: 'boolean' },
            title: { type: 'string', maxLength: 60 },
            content: { type: 'string', maxLength: 1000 },
            tags: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 20 } }
          }
        }
      }
    },
    async (request) => {
      const workId = request.params.id;
      const userId = request.user.id;
      const { published, title, content, tags } = request.body;

      const workRes = await query(
        `select w.*, j.result->>'mime' as output_mime
         from work w
         left join generation_job j on j.id = w.job_id
         where w.id = $1 and w.user_id = $2 and w.deleted_at is null`,
        [workId, userId]
      );
      const work = workRes.rows[0];
      if (!work) throw errors.notFound('作品不存在');

      if (!published) {
        const result = await withTransaction(async (client) => {
          const postRes = await client.query(
            `update community_post
             set status = 'hidden', updated_at = now()
             where work_id = $1 and user_id = $2 and status = 'published'
             returning id, status`,
            [workId, userId]
          );
          await client.query(
            `update work set visibility = 'private' where id = $1 and user_id = $2`,
            [workId, userId]
          );
          return postRes.rows[0] || null;
        });
        return ok({
          workId,
          inPlaza: false,
          visibility: 'private',
          plazaPost: result ? { id: result.id, status: result.status } : null
        });
      }

      if (!work.cover_asset_id) {
        throw errors.badRequest('该作品缺少封面图片，暂不支持发布到广场');
      }
      if (work.output_mime === 'video/mp4') {
        await query(
          `update work set visibility = 'public' where id = $1 and user_id = $2`,
          [workId, userId]
        );
        return ok({
          workId,
          inPlaza: true,
          visibility: 'public',
          plazaPost: null
        });
      }

      const candidateCatIds = Array.isArray(work.cat_ids) ? work.cat_ids.filter(Boolean) : [];
      let resolvedCatId = null;
      if (candidateCatIds.length) {
        const catCheck = await query(
          `select id from cat where id = any($1::uuid[]) and user_id = $2 and archived_at is null limit 1`,
          [candidateCatIds, userId]
        );
        resolvedCatId = catCheck.rows[0]?.id || null;
      }
      if (!resolvedCatId) {
        const fallbackCat = await query(
          `select id from cat where user_id = $1 and archived_at is null order by is_default desc, created_at desc limit 1`,
          [userId]
        );
        resolvedCatId = fallbackCat.rows[0]?.id || null;
      }
      if (!resolvedCatId) {
        throw errors.badRequest('请先创建一只猫咪档案后再发布到广场');
      }

      const postTitle = String(title ?? work.title ?? '我的 AI 喵作').trim().slice(0, 60) || '我的 AI 喵作';
      const postContent = String(content ?? work.body ?? '').trim().slice(0, 1000);
      const postTags = Array.isArray(tags) && tags.length
        ? tags.map((t) => String(t || '').trim().replace(/^#/, '')).filter(Boolean).slice(0, 6)
        : ['AI喵作'];

      const plazaPost = await withTransaction(async (client) => {
        const existingRes = await client.query(
          `select id from community_post where work_id = $1 and user_id = $2 order by updated_at desc limit 1`,
          [workId, userId]
        );
        let postRow;
        if (existingRes.rows.length) {
          const upd = await client.query(
            `update community_post
             set status = 'published',
                 cat_id = $2,
                 title = case when $3 <> '' then $3 else title end,
                 content = case when $4 <> '' then $4 else content end,
                 image_asset_ids = case when array_length(image_asset_ids, 1) is null then array[$5::uuid] else image_asset_ids end,
                 updated_at = now()
             where id = $1
             returning id, status, like_count, favorite_count, comment_count`,
            [existingRes.rows[0].id, resolvedCatId, postTitle, postContent, work.cover_asset_id]
          );
          postRow = upd.rows[0];
        } else {
          const ins = await client.query(
            `insert into community_post (
               user_id, cat_id, work_id, title, content, tags,
               image_asset_ids, cover_aspect_ratio, status
             ) values ($1, $2, $3, $4, $5, $6, array[$7::uuid], 1.25, 'published')
             returning id, status, like_count, favorite_count, comment_count`,
            [userId, resolvedCatId, workId, postTitle, postContent, postTags, work.cover_asset_id]
          );
          postRow = ins.rows[0];
        }
        await client.query(
          `update work set visibility = 'public', saved_at = coalesce(saved_at, now()) where id = $1 and user_id = $2`,
          [workId, userId]
        );
        return postRow;
      });

      return ok({
        workId,
        inPlaza: true,
        visibility: 'public',
        plazaPost: {
          id: plazaPost.id,
          status: plazaPost.status,
          likeCount: Number(plazaPost.like_count || 0),
          favoriteCount: Number(plazaPost.favorite_count || 0),
          commentCount: Number(plazaPost.comment_count || 0)
        }
      });
    }
  );

  /** 软删除。保留 30 天，便于用户误删后找回 */
  app.delete('/:id', async (request) => {
    const result = await withTransaction(async (client) => {
      const del = await client.query(
        `update work set deleted_at = now(), visibility = 'private'
         where id = $1 and user_id = $2 and deleted_at is null
         returning id`,
        [request.params.id, request.user.id]
      );
      if (!del.rows.length) return null;
      await client.query(
        `update community_post set status = 'deleted', updated_at = now()
         where work_id = $1 and user_id = $2 and status <> 'deleted'`,
        [request.params.id, request.user.id]
      );
      return del.rows[0];
    });
    if (!result) throw errors.notFound('作品不存在');
    return ok({ deleted: true });
  });
}
