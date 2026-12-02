import { query } from '../db/pool.js';

/**
 * 写入一条用户消息通知（静默容错，绝不阻塞主业务流程）。
 * 若触发者与接收者为同一人，则自动跳过。
 */
export async function createNotification({
  userId,
  category = 'system',
  type = 'system_notice',
  actorUserId = null,
  title = '',
  body = '',
  refType = '',
  refId = null,
  meta = {}
}) {
  if (!userId) return null;
  if (actorUserId && String(actorUserId) === String(userId)) return null;
  try {
    const res = await query(
      `insert into user_notification (
         user_id, category, type, actor_user_id, title, body, ref_type, ref_id, meta
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       returning id`,
      [
        userId,
        category,
        type,
        actorUserId || null,
        String(title || '').slice(0, 80),
        String(body || '').slice(0, 240),
        String(refType || '').slice(0, 32),
        refId || null,
        JSON.stringify(meta || {})
      ]
    );
    return res.rows[0]?.id || null;
  } catch (error) {
    return null;
  }
}

/** 首次进入消息中心时确保有一条官方欢迎通知 */
export async function ensureWelcomeNotification(userId) {
  if (!userId) return;
  try {
    const existing = await query(
      `select 1 from user_notification where user_id = $1 and type = 'system_welcome' limit 1`,
      [userId]
    );
    if (existing.rows.length) return;
    await query(
      `insert into user_notification (
         user_id, category, type, title, body, ref_type, meta
       ) values ($1, 'system', 'system_welcome', $2, $3, 'system', '{"badge":"官方"}'::jsonb)`,
      [
        userId,
        '欢迎来到言喵消息中心 🐾',
        '你的作品获赞与评论、猫咪结伴申请、喵星球好感、互助公告留言以及官方通知都会汇总在这里，方便随时查看与管理。'
      ]
    );
  } catch {
    // 忽略并发重复或异常
  }
}
