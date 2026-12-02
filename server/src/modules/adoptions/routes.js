import { query, withTransaction } from '../../db/pool.js';
import { AppError, ok, errors } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { getUserById } from '../../services/identity.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';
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
  const assetIds = [];
  const postIds = rows.map((r) => r.id);
  rows.forEach((r) => {
    if (Array.isArray(r.photo_asset_ids)) {
      r.photo_asset_ids.forEach((id) => id && assetIds.push(id));
    }
  });

  const [urlMap, authorAvatars, adopterAvatars, blessedSet] = await Promise.all([
    resolveAssetUrls(assetIds, { preview }),
    Promise.all(rows.map((r) => resolveUserAvatarUrl(r.author_avatar_url))),
    Promise.all(rows.map((r) => (r.adopter_avatar_url ? resolveUserAvatarUrl(r.adopter_avatar_url) : Promise.resolve('')))),
    viewerUserId
      ? query(
          `select post_id from adoption_blessing where user_id = $1 and post_id = any($2::uuid[])`,
          [viewerUserId, postIds]
        ).then((res) => new Set(res.rows.map((x) => x.post_id)))
      : Promise.resolve(new Set())
  ]);

  return rows.map((r, idx) => {
    const photos = (Array.isArray(r.photo_asset_ids) ? r.photo_asset_ids : [])
      .map((id) => urlMap.get(id) || '')
      .filter(Boolean);
    return {
      id: r.id,
      catId: r.cat_id || null,
      catName: r.cat_name || '小喵',
      breed: r.breed || '可爱小猫咪',
      gender: r.gender || '小公主',
      ageText: r.age_text || '年龄待沟通',
      city: r.city || '上海',
      sourceType: r.source_type === 'stray' ? 'stray' : 'home',
      photo: photos[0] || '',
      photos,
      healthTags: Array.isArray(r.health_tags) ? r.health_tags : [],
      requirements: Array.isArray(r.requirements) ? r.requirements : [],
      reason: r.reason || '',
      contactHint: r.contact_hint || '请在评论区留言联系',
      status: r.status || 'open',
      matchedApplicationId: r.matched_application_id || null,
      ownerConfirmed: Boolean(r.owner_confirmed_at),
      adopterConfirmed: Boolean(r.adopter_confirmed_at),
      adoptedAt: r.adopted_at ? new Date(r.adopted_at).getTime() : null,
      certificateNo: r.certificate_no || '',
      blessingCount: Number(r.blessing_count || 0),
      commentCount: Number(r.comment_count || 0),
      hasBlessed: blessedSet.has(r.id),
      isMine: Boolean(viewerUserId && viewerUserId === r.user_id),
      isSelectedAdopter: Boolean(viewerUserId && r.adopter_user_id && viewerUserId === r.adopter_user_id),
      createdAt: new Date(r.created_at).getTime(),
      author: {
        id: r.user_id,
        nickname: r.author_nickname || '言喵铲屎官',
        avatarUrl: authorAvatars[idx] || ''
      },
      adopter: r.adopter_user_id
        ? {
            id: r.adopter_user_id,
            nickname: r.adopter_nickname || '温暖新家长',
            avatarUrl: adopterAvatars[idx] || ''
          }
        : null
    };
  });
}

async function broadcastAdoptionCelebration(postRow, ownerName, adopterName) {
  // 7 天防刷冷却：同一送养人 7 天内最多触发 1 次全服喜报
  const recentBroadcast = await query(
    `select 1 from user_notification
     where type = 'adoption_celebration'
       and actor_user_id = $1
       and created_at >= now() - interval '7 days'
     limit 1`,
    [postRow.user_id]
  );
  if (recentBroadcast.rows.length) return 0;

  const title = `🎉 暖心喜报！${postRow.city}的「${postRow.cat_name}」今天找到温暖新家啦`;
  const body = `感谢 ${ownerName} 与新家长 ${adopterName} 的双向奔赴，小喵「${postRow.cat_name}」已正式入住新家（证书编号 ${postRow.certificate_no}），快来为它送上祝福吧 💗`;

  const res = await query(
    `insert into user_notification (user_id, category, type, actor_user_id, title, body, ref_type, ref_id)
     select u.id, 'system', 'adoption_celebration', $1, $2, $3, 'adoption', $4
     from app_user u
     where u.status = 'active'`,
    [postRow.user_id, title, body, postRow.id]
  );
  return res.rowCount || 0;
}

export default async function adoptionRoutes(app) {
  /** 爱心领养列表 + 顶部全服暖心喜报飘条 */
  app.get('/', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const city = String(request.query?.city || '').trim();
    const status = String(request.query?.status || '').trim();
    const sourceType = String(request.query?.sourceType || '').trim();
    const limit = Math.min(Math.max(Number(request.query?.limit) || 24, 1), 50);
    const offset = Math.max(Number(request.query?.offset) || 0, 0);

    const params = [];
    const where = [`p.deleted_at is null`, `p.status <> 'closed'`];

    if (city && city !== '全部') {
      params.push(`%${city}%`);
      where.push(`p.city ilike $${params.length}`);
    }
    if (['open', 'matching', 'adopted'].includes(status)) {
      params.push(status);
      where.push(`p.status = $${params.length}`);
    }
    if (['home', 'stray'].includes(sourceType)) {
      params.push(sourceType);
      where.push(`p.source_type = $${params.length}`);
    }

    params.push(limit + 1);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    const [listRes, celebRes] = await Promise.all([
      query(
        `select p.*,
                u.display_name as author_nickname,
                u.avatar_url as author_avatar_url,
                au.display_name as adopter_nickname,
                au.avatar_url as adopter_avatar_url
         from adoption_post p
         join app_user u on u.id = p.user_id
         left join app_user au on au.id = p.adopter_user_id
         where ${where.join(' and ')}
         order by case p.status when 'open' then 0 when 'matching' then 1 else 2 end, p.created_at desc
         limit $${limitIdx} offset $${offsetIdx}`,
        params
      ),
      query(
        `select p.id, p.cat_name, p.city, p.certificate_no, p.blessing_count, p.adopted_at,
                au.display_name as adopter_nickname
         from adoption_post p
         left join app_user au on au.id = p.adopter_user_id
         where p.deleted_at is null and p.status = 'adopted'
         order by p.adopted_at desc nulls last, p.updated_at desc
         limit 5`
      )
    ]);

    const hasMore = listRes.rows.length > limit;
    const sliced = hasMore ? listRes.rows.slice(0, limit) : listRes.rows;
    const items = await hydratePosts(sliced, viewer?.id || null, { preview: 'large' });

    const celebrations = celebRes.rows.map((c) => ({
      id: c.id,
      catName: c.cat_name,
      city: c.city,
      certificateNo: c.certificate_no || '',
      blessingCount: Number(c.blessing_count || 0),
      adopterNickname: c.adopter_nickname || '温暖新家长',
      adoptedAt: c.adopted_at ? new Date(c.adopted_at).getTime() : Date.now()
    }));

    return ok({ items, celebrations, hasMore });
  });

  /** 领养详情 + 评论 + 申请单（隐私保护：仅送养人可见全部申请联系方式） */
  app.get('/:id', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const postId = request.params.id;

    const postRes = await query(
      `select p.*,
              u.display_name as author_nickname,
              u.avatar_url as author_avatar_url,
              au.display_name as adopter_nickname,
              au.avatar_url as adopter_avatar_url
       from adoption_post p
       join app_user u on u.id = p.user_id
       left join app_user au on au.id = p.adopter_user_id
       where p.id = $1 and p.deleted_at is null`,
      [postId]
    );
    if (!postRes.rows.length) throw errors.notFound('领养信息不存在或已下架');

    const row = postRes.rows[0];
    const [post] = await hydratePosts([row], viewer?.id || null);

    const isOwner = Boolean(viewer && viewer.id === row.user_id);

    const [commentsRes, appsRes, myAppRes] = await Promise.all([
      query(
        `select c.id, c.user_id, c.content, c.created_at,
                u.display_name as nickname, u.avatar_url
         from adoption_comment c
         join app_user u on u.id = c.user_id
         where c.post_id = $1 and c.deleted_at is null
         order by c.created_at asc
         limit 100`,
        [postId]
      ),
      isOwner
        ? query(
            `select a.*, u.display_name as applicant_nickname, u.avatar_url as applicant_avatar
             from adoption_application a
             join app_user u on u.id = a.applicant_user_id
             where a.post_id = $1 and a.status <> 'canceled'
             order by case a.status when 'selected' then 0 when 'completed' then 0 when 'pending' then 1 else 2 end, a.created_at desc`,
            [postId]
          )
        : Promise.resolve({ rows: [] }),
      viewer && !isOwner
        ? query(
            `select * from adoption_application where post_id = $1 and applicant_user_id = $2`,
            [postId, viewer.id]
          )
        : Promise.resolve({ rows: [] })
    ]);

    const [commentAvatars, appAvatars] = await Promise.all([
      Promise.all(commentsRes.rows.map((c) => resolveUserAvatarUrl(c.avatar_url))),
      Promise.all(appsRes.rows.map((a) => resolveUserAvatarUrl(a.applicant_avatar)))
    ]);

    const comments = commentsRes.rows.map((c, idx) => ({
      id: c.id,
      content: c.content,
      createdAt: new Date(c.created_at).getTime(),
      author: {
        id: c.user_id,
        nickname: c.nickname || '言喵有缘人',
        avatarUrl: commentAvatars[idx] || ''
      }
    }));

    const applications = appsRes.rows.map((a, idx) => ({
      id: a.id,
      applicantUserId: a.applicant_user_id,
      city: a.city || '',
      housingInfo: a.housing_info || '',
      experience: a.experience || '',
      // 领养结束后自动脱敏联系方式
      contactInfo: row.status === 'adopted' ? '已完成交接（隐私已自动隐藏）' : (a.contact_info || ''),
      message: a.message || '',
      status: a.status,
      createdAt: new Date(a.created_at).getTime(),
      applicant: {
        id: a.applicant_user_id,
        nickname: a.applicant_nickname || '爱心申请者',
        avatarUrl: appAvatars[idx] || ''
      }
    }));

    const myAppRow = myAppRes.rows[0] || null;
    const myApplication = myAppRow
      ? {
          id: myAppRow.id,
          city: myAppRow.city || '',
          housingInfo: myAppRow.housing_info || '',
          experience: myAppRow.experience || '',
          contactInfo: myAppRow.contact_info || '',
          message: myAppRow.message || '',
          status: myAppRow.status,
          createdAt: new Date(myAppRow.created_at).getTime()
        }
      : null;

    return ok({
      post,
      comments,
      applications,
      myApplication,
      applicationCount: isOwner ? applications.length : undefined
    });
  });

  // 以下操作需登录
  app.register(async function protectedAdoptionRoutes(protectedApp) {
    protectedApp.addHook('preHandler', protectedApp.authenticate);

    /** 发布送养 */
    protectedApp.post(
      '/',
      {
        schema: {
          body: {
            type: 'object',
            required: ['catName', 'reason'],
            properties: {
              catId: { type: ['string', 'null'] },
              catName: { type: 'string', minLength: 1, maxLength: 32 },
              breed: { type: 'string', maxLength: 32 },
              gender: { type: 'string', maxLength: 16 },
              ageText: { type: 'string', maxLength: 32 },
              city: { type: 'string', maxLength: 24 },
              sourceType: { type: 'string', enum: ['home', 'stray'] },
              photoAssetIds: { type: 'array', maxItems: 6, items: { type: 'string', format: 'uuid' } },
              healthTags: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 12 } },
              requirements: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 12 } },
              reason: { type: 'string', minLength: 1, maxLength: 300 },
              contactHint: { type: 'string', maxLength: 120 }
            }
          }
        }
      },
      async (request) => {
        const userId = request.user.id;
        const b = request.body;
        const photoAssetIds = Array.isArray(b.photoAssetIds) ? [...new Set(b.photoAssetIds)].slice(0, 6) : [];
        if (photoAssetIds.length) {
          const owned = await query(
            `select id from asset where id = any($1::uuid[]) and owner_user_id = $2 and status = 'ready'`,
            [photoAssetIds, userId]
          );
          if (owned.rows.length !== photoAssetIds.length) {
            throw errors.badRequest('部分生活照尚未上传完成或无权使用');
          }
        }

        const inserted = await query(
          `insert into adoption_post (
             user_id, cat_id, cat_name, breed, gender, age_text, city, source_type,
             photo_asset_ids, health_tags, requirements, reason, contact_hint
           ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::uuid[], $10, $11, $12, $13)
           returning id`,
          [
            userId,
            b.catId || null,
            b.catName.trim(),
            String(b.breed || '').trim() || '可爱小猫咪',
            String(b.gender || '').trim() || '小公主',
            String(b.ageText || '').trim() || '年龄待沟通',
            String(b.city || '').trim() || '上海',
            b.sourceType === 'stray' ? 'stray' : 'home',
            photoAssetIds,
            (b.healthTags || []).map((s) => String(s || '').trim().slice(0, 12)).filter(Boolean),
            (b.requirements || []).map((s) => String(s || '').trim().slice(0, 12)).filter(Boolean),
            b.reason.trim(),
            String(b.contactHint || '').trim() || '提交领养诚意卡后沟通见面'
          ]
        );
        return ok({ id: inserted.rows[0].id });
      }
    );

    /** 公开留言咨询 */
    protectedApp.post(
      '/:id/comments',
      {
        schema: {
          body: {
            type: 'object',
            required: ['content'],
            properties: {
              content: { type: 'string', minLength: 1, maxLength: 200 }
            }
          }
        }
      },
      async (request) => {
        const postId = request.params.id;
        const content = request.body.content.trim();
        const postRes = await query(
          `select id, user_id, cat_name from adoption_post where id = $1 and deleted_at is null`,
          [postId]
        );
        const post = postRes.rows[0];
        if (!post) throw errors.notFound('领养信息不存在');

        const inserted = await withTransaction(async (client) => {
          const cm = await client.query(
            `insert into adoption_comment (post_id, user_id, content) values ($1, $2, $3) returning id, created_at`,
            [postId, request.user.id, content]
          );
          await client.query(
            `update adoption_post set comment_count = comment_count + 1, updated_at = now() where id = $1`,
            [postId]
          );
          return cm.rows[0];
        });

        if (post.user_id !== request.user.id) {
          const actorName = request.user.display_name || '一位有缘人';
          createNotification({
            userId: post.user_id,
            category: 'notice',
            type: 'adoption_comment',
            actorUserId: request.user.id,
            title: `${actorName} 咨询了「${post.cat_name}」的领养信息`,
            body: content,
            refType: 'adoption',
            refId: postId
          });
        }

        return ok({ id: inserted.id, createdAt: new Date(inserted.created_at).getTime() });
      }
    );

    /** 提交领养诚意卡（联系方式仅送养人可见） */
    protectedApp.post(
      '/:id/apply',
      {
        schema: {
          body: {
            type: 'object',
            required: ['contactInfo', 'message'],
            properties: {
              city: { type: 'string', maxLength: 24 },
              housingInfo: { type: 'string', maxLength: 60 },
              experience: { type: 'string', maxLength: 60 },
              contactInfo: { type: 'string', minLength: 2, maxLength: 60 },
              message: { type: 'string', minLength: 2, maxLength: 200 }
            }
          }
        }
      },
      async (request) => {
        const postId = request.params.id;
        const userId = request.user.id;
        const b = request.body;

        const postRes = await query(
          `select id, user_id, cat_name, status from adoption_post where id = $1 and deleted_at is null`,
          [postId]
        );
        const post = postRes.rows[0];
        if (!post) throw errors.notFound('领养信息不存在');
        if (post.user_id === userId) {
          throw new AppError('CANNOT_APPLY_OWN', '不能申请领养自己发布的小喵哦', 400);
        }
        if (post.status !== 'open') {
          throw new AppError('POST_NOT_OPEN', '这只小喵目前已有交接意向或已找到新家啦', 400);
        }

        const appRes = await query(
          `insert into adoption_application (
             post_id, applicant_user_id, city, housing_info, experience, contact_info, message, status
           ) values ($1, $2, $3, $4, $5, $6, $7, 'pending')
           on conflict (post_id, applicant_user_id) do update set
             city = excluded.city,
             housing_info = excluded.housing_info,
             experience = excluded.experience,
             contact_info = excluded.contact_info,
             message = excluded.message,
             status = 'pending',
             updated_at = now()
           returning id`,
          [
            postId,
            userId,
            String(b.city || '').trim(),
            String(b.housingInfo || '').trim(),
            String(b.experience || '').trim(),
            b.contactInfo.trim(),
            b.message.trim()
          ]
        );

        const actorName = request.user.display_name || '一位有缘人';
        createNotification({
          userId: post.user_id,
          category: 'notice',
          type: 'adoption_apply',
          actorUserId: userId,
          title: `💗 ${actorName} 提交了领养「${post.cat_name}」的诚意申请`,
          body: `${b.city ? `[${b.city}] ` : ''}${b.message.trim()}`,
          refType: 'adoption',
          refId: postId
        });

        return ok({ applicationId: appRes.rows[0].id });
      }
    );

    /** 送养人选定一位有缘人进入「线下交接中」 */
    protectedApp.post(
      '/:id/select-adopter',
      {
        schema: {
          body: {
            type: 'object',
            required: ['applicationId'],
            properties: {
              applicationId: { type: 'string', format: 'uuid' }
            }
          }
        }
      },
      async (request) => {
        const postId = request.params.id;
        const { applicationId } = request.body;

        const postRes = await query(
          `select id, user_id, cat_name, status from adoption_post where id = $1 and deleted_at is null`,
          [postId]
        );
        const post = postRes.rows[0];
        if (!post) throw errors.notFound('领养信息不存在');
        if (post.user_id !== request.user.id) throw errors.forbidden('只有送养人可以选定领养人');
        if (post.status === 'adopted') throw errors.badRequest('该领养已完成');

        const appRes = await query(
          `select id, applicant_user_id from adoption_application where id = $1 and post_id = $2`,
          [applicationId, postId]
        );
        const targetApp = appRes.rows[0];
        if (!targetApp) throw errors.notFound('领养申请不存在');

        await withTransaction(async (client) => {
          await client.query(
            `update adoption_application set status = case when id = $2 then 'selected' else 'pending' end, updated_at = now() where post_id = $1`,
            [postId, applicationId]
          );
          await client.query(
            `update adoption_post
             set status = 'matching',
                 matched_application_id = $2,
                 adopter_user_id = $3,
                 owner_confirmed_at = null,
                 adopter_confirmed_at = null,
                 updated_at = now()
             where id = $1`,
            [postId, applicationId, targetApp.applicant_user_id]
          );
        });

        createNotification({
          userId: targetApp.applicant_user_id,
          category: 'notice',
          type: 'adoption_selected',
          actorUserId: request.user.id,
          title: `🤝 恭喜！你已被选定为「${post.cat_name}」的意向领养人`,
          body: '送养人已锁定交接意向，请尽快线下沟通见面；接到小喵后记得在领养详情页完成双向确认哦~',
          refType: 'adoption',
          refId: postId
        });

        return ok({ status: 'matching', adopterUserId: targetApp.applicant_user_id });
      }
    );

    /** 送养人取消锁定、重新开放寻家 */
    protectedApp.post('/:id/unlock', async (request) => {
      const postId = request.params.id;
      const postRes = await query(
        `select id, user_id, cat_name, status, adopter_user_id from adoption_post where id = $1 and deleted_at is null`,
        [postId]
      );
      const post = postRes.rows[0];
      if (!post) throw errors.notFound('领养信息不存在');
      if (post.user_id !== request.user.id) throw errors.forbidden('只有送养人可以操作');
      if (post.status !== 'matching') throw errors.badRequest('当前不在交接锁定状态');

      await withTransaction(async (client) => {
        await client.query(
          `update adoption_application set status = 'pending', updated_at = now() where post_id = $1 and status = 'selected'`,
          [postId]
        );
        await client.query(
          `update adoption_post
           set status = 'open',
               matched_application_id = null,
               adopter_user_id = null,
               owner_confirmed_at = null,
               adopter_confirmed_at = null,
               updated_at = now()
           where id = $1`,
          [postId]
        );
      });

      return ok({ status: 'open' });
    });

    /** 双向确认完成领养（双方都确认后正式颁发证书并触发全服暖心喜报！） */
    protectedApp.post('/:id/confirm-handover', async (request) => {
      const postId = request.params.id;
      const userId = request.user.id;

      const postRes = await query(
        `select p.*, u.display_name as owner_name, au.display_name as adopter_name
         from adoption_post p
         join app_user u on u.id = p.user_id
         left join app_user au on au.id = p.adopter_user_id
         where p.id = $1 and p.deleted_at is null`,
        [postId]
      );
      const post = postRes.rows[0];
      if (!post) throw errors.notFound('领养信息不存在');
      if (post.status === 'adopted') {
        return ok({ status: 'adopted', certificateNo: post.certificate_no, completed: true });
      }
      if (post.status !== 'matching' || !post.adopter_user_id) {
        throw errors.badRequest('请先选定意向领养人进入交接流程');
      }

      const isOwner = userId === post.user_id;
      const isAdopter = userId === post.adopter_user_id;
      if (!isOwner && !isAdopter) {
        throw errors.forbidden('仅送养人与选定的领养人可进行交接确认');
      }

      const nextOwnerConfirmed = isOwner || Boolean(post.owner_confirmed_at);
      const nextAdopterConfirmed = isAdopter || Boolean(post.adopter_confirmed_at);
      const bothConfirmed = nextOwnerConfirmed && nextAdopterConfirmed;

      if (!bothConfirmed) {
        await query(
          `update adoption_post
           set ${isOwner ? 'owner_confirmed_at = now()' : 'adopter_confirmed_at = now()'},
               updated_at = now()
           where id = $1`,
          [postId]
        );
        const peerId = isOwner ? post.adopter_user_id : post.user_id;
        createNotification({
          userId: peerId,
          category: 'notice',
          type: 'adoption_confirm_pending',
          actorUserId: userId,
          title: isOwner
            ? `🐾 送养人已确认将「${post.cat_name}」交付给你，请点击确认接到小喵`
            : `🐾 领养人已确认接到「${post.cat_name}」，请点击确认交付完成闭环`,
          body: '双方确认完成后，将自动生成专属《言喵爱心领养证书》并向全服发送暖心喜报 💗',
          refType: 'adoption',
          refId: postId
        });
        return ok({
          status: 'matching',
          ownerConfirmed: nextOwnerConfirmed,
          adopterConfirmed: nextAdopterConfirmed,
          completed: false
        });
      }

      // 双方均已确认 -> 正式完结 + 颁发证书 + 触发全服喜报
      const seqRes = await query(`select count(*)::int as cnt from adoption_post where status = 'adopted'`);
      const seqNum = String(Number(seqRes.rows[0]?.cnt || 0) + 1).padStart(4, '0');
      const certificateNo = `MEOW-LOVE-${seqNum}`;

      await withTransaction(async (client) => {
        await client.query(
          `update adoption_post
           set status = 'adopted',
               owner_confirmed_at = coalesce(owner_confirmed_at, now()),
               adopter_confirmed_at = coalesce(adopter_confirmed_at, now()),
               adopted_at = now(),
               certificate_no = $2,
               updated_at = now()
           where id = $1`,
          [postId, certificateNo]
        );
        if (post.matched_application_id) {
          await client.query(
            `update adoption_application set status = 'completed', updated_at = now() where id = $1`,
            [post.matched_application_id]
          );
        }
      });

      const broadcastCount = await broadcastAdoptionCelebration(
        { ...post, certificate_no: certificateNo },
        post.owner_name || '原铲屎官',
        post.adopter_name || '温暖新家长'
      ).catch(() => 0);

      return ok({
        status: 'adopted',
        certificateNo,
        completed: true,
        broadcastCount
      });
    });

    /** 全服喵友一键送祝福（幂等防刷） */
    protectedApp.post('/:id/bless', async (request) => {
      const postId = request.params.id;
      const postRes = await query(
        `select id, status, blessing_count from adoption_post where id = $1 and deleted_at is null`,
        [postId]
      );
      const post = postRes.rows[0];
      if (!post) throw errors.notFound('领养信息不存在');

      const ins = await query(
        `insert into adoption_blessing (post_id, user_id) values ($1, $2) on conflict do nothing returning post_id`,
        [postId, request.user.id]
      );
      let blessingCount = Number(post.blessing_count || 0);
      if (ins.rows.length) {
        const upd = await query(
          `update adoption_post set blessing_count = blessing_count + 1 where id = $1 returning blessing_count`,
          [postId]
        );
        blessingCount = Number(upd.rows[0]?.blessing_count || blessingCount + 1);
      }
      return ok({
        blessed: true,
        alreadyBlessed: ins.rows.length === 0,
        blessingCount
      });
    });

    /** 送养人下架帖子 */
    protectedApp.post('/:id/close', async (request) => {
      const postId = request.params.id;
      const res = await query(
        `update adoption_post set status = 'closed', updated_at = now() where id = $1 and user_id = $2 and deleted_at is null returning id`,
        [postId, request.user.id]
      );
      if (!res.rows.length) throw errors.notFound('领养信息不存在或无权操作');
      return ok({ closed: true });
    });
  });
}
