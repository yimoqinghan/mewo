import { query } from '../../db/pool.js';
import { AppError, ok, errors } from '../../lib/errors.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { getUserById } from '../../services/identity.js';
import { resolveAssetUrls, resolveUserAvatarUrl } from '../../services/assets.js';
import { createNotification } from '../../services/notifications.js';
import { loadLifePhotosPreviewMap } from '../../services/life-photos.js';
import { HOT_CITIES, normalizeCityName, resolveCityFromCoords } from './china-cities.js';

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

function formatAgeFromBirthday(birthday, fallbackAge) {
  if (fallbackAge && String(fallbackAge).trim()) return String(fallbackAge).trim();
  if (!birthday) return '';
  const birth = new Date(birthday);
  if (Number.isNaN(birth.getTime())) return '';
  const now = new Date();
  const months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  if (months < 1) return '不到1个月';
  if (months < 12) return `${months}个月`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem ? `${years}岁${rem}个月` : `${years}岁`;
}

// 喵星球自动收录条件：创建超过 1 天 + 拥有 3D 形象 + 基础资料完整（昵称、品种/性别、年龄/生日）
const PLANET_BASE_JOIN = `
  from cat c
  join app_user u on u.id = c.user_id
  join lateral (
    select w.cover_asset_id as avatar_3d_asset_id
    from generation_job j
    join work w on w.job_id = j.id
    where j.user_id = c.user_id
      and j.request_key like ('cat3d-' || c.id::text || '-%')
      and w.deleted_at is null
      and w.cover_asset_id is not null
    order by w.created_at desc
    limit 1
  ) cat3d on true
`;

const PLANET_ELIGIBLE_WHERE = [
  `c.archived_at is null`,
  `u.status = 'active'`,
  `c.created_at <= now() - interval '1 day'`,
  `trim(coalesce(c.name, '')) <> ''`,
  `(trim(coalesce(c.breed, '')) <> '' or trim(coalesce(c.gender, '')) <> '')`,
  `(trim(coalesce(c.age, '')) <> '' or c.birthday is not null)`
];

export default async function directoryRoutes(app) {
  /** 喵星球列表（自动收录创建超 1 天且资料完整含 3D 形象的猫咪） */
  app.get('/cats', async (request) => {
    const viewer = await resolveOptionalUser(request);
    const tab = String(request.query?.tab || 'all').trim(); // all | same-name | same-city
    const q = String(request.query?.q || '').trim();
    const breedFilter = String(request.query?.breed || '').trim();
    const cityFilter = normalizeCityName(request.query?.city || '');
    const limit = Math.min(Math.max(Number(request.query?.limit) || 24, 1), 50);
    const offset = Math.max(Number(request.query?.offset) || 0, 0);

    let myCats = [];
    let myCity = '';
    let unreadInterestsCount = 0;
    if (viewer) {
      const [myCatsRes, userCityRes, unreadRes] = await Promise.all([
        query(
          `select id, name from cat where user_id = $1 and archived_at is null order by is_default desc, created_at asc`,
          [viewer.id]
        ),
        query(`select city, province from app_user where id = $1`, [viewer.id]),
        query(`select count(*)::int as cnt from cat_interest where target_user_id = $1 and read_at is null`, [viewer.id])
      ]);
      myCats = myCatsRes.rows;
      myCity = normalizeCityName(userCityRes.rows[0]?.city || '');
      unreadInterestsCount = Number(unreadRes.rows[0]?.cnt || 0);
    }

    const myCatNamesLower = [...new Set(myCats.map((c) => String(c.name || '').trim().toLowerCase()).filter(Boolean))];
    const myCatNamesDisplay = [...new Set(myCats.map((c) => String(c.name || '').trim()).filter(Boolean))];

    const [totalRes, sameNameRes, sameCityRes] = await Promise.all([
      query(`select count(*)::int as cnt ${PLANET_BASE_JOIN} where ${PLANET_ELIGIBLE_WHERE.join(' and ')}`),
      viewer && myCatNamesLower.length
        ? query(
            `select count(*)::int as cnt ${PLANET_BASE_JOIN}
             where ${PLANET_ELIGIBLE_WHERE.join(' and ')} and c.user_id <> $1 and lower(trim(c.name)) = any($2::text[])`,
            [viewer.id, myCatNamesLower]
          )
        : Promise.resolve({ rows: [{ cnt: 0 }] }),
      viewer && myCity
        ? query(
            `select count(*)::int as cnt ${PLANET_BASE_JOIN}
             where ${PLANET_ELIGIBLE_WHERE.join(' and ')} and u.city = $1`,
            [myCity]
          )
        : Promise.resolve({ rows: [{ cnt: 0 }] })
    ]);

    const summary = {
      totalCats: Number(totalRes.rows[0]?.cnt || 0),
      sameNameCount: Number(sameNameRes.rows[0]?.cnt || 0),
      sameCityCount: Number(sameCityRes.rows[0]?.cnt || 0),
      unreadInterestsCount,
      myCity,
      myCatNames: myCatNamesDisplay
    };

    if (tab === 'same-name' && (!viewer || !myCatNamesLower.length)) {
      return ok({
        items: [],
        hasMore: false,
        requiresLogin: !viewer,
        summary,
        hotCities: HOT_CITIES
      });
    }

    if (tab === 'same-city' && (!viewer || !myCity)) {
      return ok({
        items: [],
        hasMore: false,
        requiresLogin: !viewer,
        needsCity: Boolean(viewer && !myCity),
        summary,
        hotCities: HOT_CITIES
      });
    }

    const params = [];
    const where = [...PLANET_ELIGIBLE_WHERE];

    if (tab === 'same-name') {
      params.push(myCatNamesLower);
      where.push(`lower(trim(c.name)) = any($${params.length}::text[])`);
      params.push(viewer.id);
      where.push(`c.user_id <> $${params.length}`);
    } else if (tab === 'same-city') {
      params.push(myCity);
      where.push(`u.city = $${params.length}`);
    }

    if (cityFilter) {
      params.push(cityFilter);
      where.push(`u.city = $${params.length}`);
    }

    if (breedFilter) {
      params.push(breedFilter);
      where.push(`trim(coalesce(c.breed, '')) = $${params.length}`);
    }

    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      where.push(`(c.name ilike $${idx} or c.breed ilike $${idx} or u.city ilike $${idx} or u.display_name ilike $${idx})`);
    }

    params.push(limit + 1);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    const listRes = await query(
      `select c.id, c.user_id, c.name, c.breed, c.coat, c.gender, c.age, c.birthday::text as birthday,
              c.traits, c.personality, c.likes, c.dislikes,
              c.avatar_asset_id, c.created_at,
              cat3d.avatar_3d_asset_id,
              cp.past_life_role, cp.speech_style, cp.catchphrase,
              u.display_name as owner_nickname,
              u.avatar_url as owner_avatar_url,
              u.city as owner_city,
              coalesce((select count(*)::int from cat_interest ci where ci.target_cat_id = c.id), 0) as interest_count
       ${PLANET_BASE_JOIN}
       left join cat_persona cp on cp.cat_id = c.id
       where ${where.join(' and ')}
       order by interest_count desc, c.created_at desc
       limit $${limitIdx} offset $${offsetIdx}`,
      params
    );

    const hasMore = listRes.rows.length > limit;
    const sliced = hasMore ? listRes.rows.slice(0, limit) : listRes.rows;
    const catIds = sliced.map((r) => r.id);

    const allAssetIds = [];
    sliced.forEach((r) => {
      if (r.avatar_3d_asset_id) allAssetIds.push(r.avatar_3d_asset_id);
      if (r.avatar_asset_id) allAssetIds.push(r.avatar_asset_id);
    });

    const [assetMap, ownerAvatars, interestedSet, lifePhotoMap] = await Promise.all([
      resolveAssetUrls(allAssetIds, { preview: true }),
      Promise.all(sliced.map((r) => resolveUserAvatarUrl(r.owner_avatar_url))),
      viewer && catIds.length
        ? query(
            `select target_cat_id from cat_interest where from_user_id = $1 and target_cat_id = any($2::uuid[])`,
            [viewer.id, catIds]
          ).then((res) => new Set(res.rows.map((x) => x.target_cat_id)))
        : Promise.resolve(new Set()),
      loadLifePhotosPreviewMap(catIds, { perCat: 6 })
    ]);

    const items = sliced.map((row, idx) => {
      const catNameLower = String(row.name || '').trim().toLowerCase();
      const isMine = Boolean(viewer && viewer.id === row.user_id);
      const isSameName = Boolean(!isMine && myCatNamesLower.includes(catNameLower));
      const avatar3dUrl = row.avatar_3d_asset_id ? (assetMap.get(row.avatar_3d_asset_id) || '') : '';
      const coverUrl = row.avatar_asset_id ? (assetMap.get(row.avatar_asset_id) || '') : '';
      const lifeEntry = lifePhotoMap.get(row.id) || { total: 0, items: [] };
      return {
        id: row.id,
        name: row.name || '小喵',
        breed: row.breed || '',
        coat: row.coat || '',
        gender: row.gender || '',
        age: formatAgeFromBirthday(row.birthday, row.age),
        birthday: row.birthday || '',
        traits: Array.isArray(row.traits) ? row.traits.slice(0, 8) : [],
        personality: String(row.personality || ''),
        likes: Array.isArray(row.likes) ? row.likes.slice(0, 8) : [],
        dislikes: Array.isArray(row.dislikes) ? row.dislikes.slice(0, 8) : [],
        pastLifeRole: row.past_life_role || '',
        speechStyle: row.speech_style || '',
        catchphrase: row.catchphrase || '',
        avatar3dUrl,
        avatarUrl: avatar3dUrl || coverUrl,
        lifePhotoCount: lifeEntry.total,
        lifePhotos: lifeEntry.items,
        interestCount: Number(row.interest_count || 0),
        interested: interestedSet.has(row.id),
        isMine,
        isSameName,
        owner: {
          id: row.user_id,
          nickname: row.owner_nickname || '言喵铲屎官',
          avatarUrl: ownerAvatars[idx] || '',
          city: normalizeCityName(row.owner_city || '')
        },
        createdAt: new Date(row.created_at).getTime()
      };
    });

    return ok({
      items,
      hasMore,
      requiresLogin: false,
      summary,
      hotCities: HOT_CITIES
    });
  });

  // 以下均需登录
  app.register(async function protectedDirectoryRoutes(protectedApp) {
    protectedApp.addHook('preHandler', app.authenticate);

    /** 记录或更新用户城市信息（仅存城市级，保护隐私） */
    protectedApp.post(
      '/city',
      {
        schema: {
          body: {
            type: 'object',
            properties: {
              city: { type: 'string', maxLength: 32 },
              province: { type: 'string', maxLength: 32 },
              latitude: { type: 'number', minimum: -90, maximum: 90 },
              longitude: { type: 'number', minimum: -180, maximum: 180 }
            }
          }
        }
      },
      async (request) => {
        const { city: rawCity, province: rawProvince, latitude, longitude } = request.body || {};
        let city = normalizeCityName(rawCity || '');
        let province = normalizeCityName(rawProvince || '');

        if (!city && latitude !== undefined && longitude !== undefined) {
          const resolved = resolveCityFromCoords(latitude, longitude);
          if (resolved) {
            city = resolved.city;
            province = resolved.province || province;
          }
        }
        if (!city) {
          throw errors.badRequest('请提供城市名称或开启定位授权');
        }

        await query(
          `update app_user set city = $2, province = $3, city_updated_at = now(), updated_at = now() where id = $1`,
          [request.user.id, city, province]
        );
        return ok({ city, province });
      }
    );

    /** 对某只入驻猫咪发起「感兴趣」并通知喵主人 */
    protectedApp.post(
      '/cats/:catId/interest',
      {
        schema: {
          body: {
            type: 'object',
            properties: {
              fromCatId: { type: ['string', 'null'] },
              message: { type: 'string', maxLength: 120 }
            }
          }
        }
      },
      async (request) => {
        const fromUserId = request.user.id;
        const targetCatId = request.params.catId;
        const message = String(request.body?.message || '').trim().slice(0, 120);
        let fromCatId = request.body?.fromCatId || null;

        const targetRes = await query(
          `select id, user_id, name from cat where id = $1 and archived_at is null`,
          [targetCatId]
        );
        const targetCat = targetRes.rows[0];
        if (!targetCat) throw errors.notFound('这只小猫咪不存在或已离开');
        if (targetCat.user_id === fromUserId) {
          throw new AppError('CANNOT_INTEREST_OWN_CAT', '这是你自己家的主子哦~', 400);
        }

        const myCatsRes = await query(
          `select id, name from cat where user_id = $1 and archived_at is null order by is_default desc, created_at asc`,
          [fromUserId]
        );
        const myCats = myCatsRes.rows;
        if (fromCatId && !myCats.some((c) => c.id === fromCatId)) {
          fromCatId = null;
        }
        if (!fromCatId && myCats.length) {
          fromCatId = myCats[0].id;
        }
        const targetLower = String(targetCat.name || '').trim().toLowerCase();
        const isSameName = myCats.some((c) => String(c.name || '').trim().toLowerCase() === targetLower);

        const insertRes = await query(
          `insert into cat_interest (from_user_id, from_cat_id, target_cat_id, target_user_id, message, is_same_name)
           values ($1, $2, $3, $4, $5, $6)
           on conflict (from_user_id, target_cat_id) do nothing
           returning id`,
          [fromUserId, fromCatId, targetCatId, targetCat.user_id, message, isSameName]
        );

        const cntRes = await query(
          `select count(*)::int as cnt from cat_interest where target_cat_id = $1`,
          [targetCatId]
        );
        const interestCount = Number(cntRes.rows[0]?.cnt || 0);
        const alreadyInterested = insertRes.rows.length === 0;

        if (!alreadyInterested) {
          const actorName = request.user.display_name || '一位喵友';
          createNotification({
            userId: targetCat.user_id,
            category: 'social',
            type: 'cat_interest',
            actorUserId: fromUserId,
            title: `${actorName} 对你家「${targetCat.name}」表达了心动 💗`,
            body: message || (isSameName ? '咱家小喵居然同名耶 ✨' : '在喵星球发现你家可爱主子，想打个招呼~'),
            refType: 'cat',
            refId: targetCatId
          });
        }
        return ok({
          interested: true,
          alreadyInterested,
          isSameName,
          interestCount
        });
      }
    );

    /** 取消感兴趣 */
    protectedApp.delete('/cats/:catId/interest', async (request) => {
      const targetCatId = request.params.catId;
      await query(
        `delete from cat_interest where from_user_id = $1 and target_cat_id = $2`,
        [request.user.id, targetCatId]
      );
      const cntRes = await query(
        `select count(*)::int as cnt from cat_interest where target_cat_id = $1`,
        [targetCatId]
      );
      return ok({
        interested: false,
        interestCount: Number(cntRes.rows[0]?.cnt || 0)
      });
    });

    /** 喵主人消息箱：查看谁对我家猫咪表达了感兴趣 */
    protectedApp.get('/interests/inbox', async (request) => {
      const userId = request.user.id;
      const res = await query(
        `select ci.id, ci.message, ci.is_same_name, ci.read_at, ci.created_at, ci.updated_at,
                fu.id as from_user_id, fu.display_name as from_nickname, fu.avatar_url as from_avatar_url, fu.city as from_city,
                fc.id as from_cat_id, fc.name as from_cat_name, fc.breed as from_cat_breed, fc.avatar_asset_id as from_cat_avatar_id,
                tc.id as target_cat_id, tc.name as target_cat_name, tc.avatar_asset_id as target_cat_avatar_id
         from cat_interest ci
         join app_user fu on fu.id = ci.from_user_id
         left join cat fc on fc.id = ci.from_cat_id
         join cat tc on tc.id = ci.target_cat_id
         where ci.target_user_id = $1
         order by ci.updated_at desc
         limit 60`,
        [userId]
      );

      const assetIds = [];
      res.rows.forEach((r) => {
        if (r.from_cat_avatar_id) assetIds.push(r.from_cat_avatar_id);
        if (r.target_cat_avatar_id) assetIds.push(r.target_cat_avatar_id);
      });
      const [assetMap, senderAvatars] = await Promise.all([
        resolveAssetUrls(assetIds, { preview: true }),
        Promise.all(res.rows.map((r) => resolveUserAvatarUrl(r.from_avatar_url)))
      ]);

      const items = res.rows.map((r, idx) => ({
        id: r.id,
        message: r.message || '',
        isSameName: Boolean(r.is_same_name),
        isUnread: !r.read_at,
        createdAt: new Date(r.updated_at || r.created_at).getTime(),
        fromUser: {
          id: r.from_user_id,
          nickname: r.from_nickname || '言喵铲屎官',
          avatarUrl: senderAvatars[idx] || '',
          city: normalizeCityName(r.from_city || '')
        },
        fromCat: r.from_cat_id
          ? {
              id: r.from_cat_id,
              name: r.from_cat_name || '小喵',
              breed: r.from_cat_breed || '',
              avatarUrl: r.from_cat_avatar_id ? (assetMap.get(r.from_cat_avatar_id) || '') : ''
            }
          : null,
        targetCat: {
          id: r.target_cat_id,
          name: r.target_cat_name || '我家主子',
          avatarUrl: r.target_cat_avatar_id ? (assetMap.get(r.target_cat_avatar_id) || '') : ''
        }
      }));

      const unreadCount = items.filter((i) => i.isUnread).length;
      return ok({ items, unreadCount });
    });

    /** 全部标为已读 */
    protectedApp.post('/interests/read-all', async (request) => {
      await query(
        `update cat_interest set read_at = now() where target_user_id = $1 and read_at is null`,
        [request.user.id]
      );
      return ok({ read: true });
    });
  });
}
