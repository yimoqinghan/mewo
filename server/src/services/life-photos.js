import { query } from '../db/pool.js';
import { resolveAssetUrls } from './assets.js';

/**
 * 批量查询多只猫咪的精选真实生活照预览与总数，避免各列表接口出现 N+1 查询。
 * 返回 Map<catId, { total: number, items: Array<{ id, url, caption, takenAt, createdAt }> }>
 */
export async function loadLifePhotosPreviewMap(catIds, { perCat = 6, includePrivateForUserId = null } = {}) {
  const uniqueIds = [...new Set((catIds || []).filter(Boolean))];
  const result = new Map();
  if (!uniqueIds.length) return result;

  const visClause = includePrivateForUserId
    ? `(visibility = 'public' or user_id = $3)`
    : `visibility = 'public'`;
  const countParams = includePrivateForUserId ? [uniqueIds, includePrivateForUserId] : [uniqueIds];
  const countVis = includePrivateForUserId ? `(visibility = 'public' or user_id = $2)` : `visibility = 'public'`;

  const [countRes, previewRes] = await Promise.all([
    query(
      `select cat_id, count(*)::int as total
       from cat_life_photo
       where cat_id = any($1::uuid[]) and deleted_at is null and ${countVis}
       group by cat_id`,
      countParams
    ),
    query(
      `select id, cat_id, asset_id, caption, taken_at, created_at
       from (
         select id, cat_id, asset_id, caption, taken_at, created_at,
                row_number() over (partition by cat_id order by created_at desc) as rn
         from cat_life_photo
         where cat_id = any($1::uuid[]) and deleted_at is null and ${visClause}
       ) t
       where rn <= $2
       order by cat_id, created_at desc`,
      includePrivateForUserId ? [uniqueIds, perCat, includePrivateForUserId] : [uniqueIds, perCat]
    )
  ]);

  const assetIds = previewRes.rows.map((r) => r.asset_id).filter(Boolean);
  const urlMap = await resolveAssetUrls(assetIds);

  const countMap = new Map();
  countRes.rows.forEach((r) => {
    countMap.set(r.cat_id, Number(r.total || 0));
  });

  const itemsMap = new Map();
  previewRes.rows.forEach((r) => {
    const url = urlMap.get(r.asset_id) || '';
    if (!url) return;
    const list = itemsMap.get(r.cat_id) || [];
    list.push({
      id: r.id,
      assetId: r.asset_id,
      url,
      caption: r.caption || '',
      takenAt: r.taken_at ? new Date(r.taken_at).toISOString().slice(0, 10) : '',
      createdAt: new Date(r.created_at).getTime()
    });
    itemsMap.set(r.cat_id, list);
  });

  uniqueIds.forEach((id) => {
    const items = itemsMap.get(id) || [];
    result.set(id, {
      total: countMap.get(id) || items.length,
      items
    });
  });

  return result;
}
