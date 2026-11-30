import crypto from 'node:crypto';
import { query, withTransaction } from '../../db/pool.js';
import { AppError, ok } from '../../lib/errors.js';

const CHECK_IN_REWARD = 20;
const REFERRAL_REWARD = 30;

function getShanghaiDateKey(offsetDays = 0) {
  const now = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 86400 * 1000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function generateShareCode() {
  return `ym_${crypto.randomBytes(5).toString('hex')}`;
}

function serializeTask(row, claimed = false) {
  return {
    id: row.id,
    title: row.title,
    desc: row.description || '',
    tag: row.tag || '',
    category: row.category || 'daily',
    theme: row.theme || 'amber',
    iconType: row.icon_type || 'spark',
    reward: Number(row.reward || 0),
    action: row.action_text || '去完成',
    actionType: row.action_type || 'navigate',
    targetUrl: row.target_url || '',
    frequency: row.frequency || 'daily',
    isFeatured: Boolean(row.is_featured),
    endsAt: row.ends_at ? new Date(row.ends_at).getTime() : null,
    claimed: Boolean(claimed)
  };
}

async function listActiveTasks(db) {
  const res = await db.query(
    `select * from welfare_task
     where is_enabled = true
       and (starts_at is null or starts_at <= now())
       and (ends_at is null or ends_at > now())
     order by is_featured desc, sort_order asc, created_at asc`
  );
  return res.rows;
}

async function ensureWelfareAccount(db, userId) {
  const existing = await db.query(
    'select * from user_welfare_account where user_id = $1',
    [userId]
  );
  if (existing.rows.length) return existing.rows[0];

  const shareCode = generateShareCode();
  const inserted = await db.query(
    `insert into user_welfare_account (user_id, share_code)
     values ($1, $2)
     on conflict (user_id) do update set updated_at = user_welfare_account.updated_at
     returning *`,
    [userId, shareCode]
  );
  return inserted.rows[0];
}

async function buildWelfareState(db, userId) {
  const account = await ensureWelfareAccount(db, userId);
  const today = getShanghaiDateKey(0);

  const [userRes, txRes, todayEarnedRes, claimedBizRes, activeTaskRows] = await Promise.all([
    db.query('select meow_coins, frozen_meow_coins from app_user where id = $1', [userId]),
    db.query(
      `select id, amount, label, source, created_at
       from user_welfare_transaction
       where user_id = $1
       order by created_at desc
       limit 20`,
      [userId]
    ),
    db.query(
      `select coalesce(sum(amount), 0)::int as total
       from user_welfare_transaction
       where user_id = $1
         and amount > 0
         and (created_at at time zone 'Asia/Shanghai')::date = $2::date`,
      [userId, today]
    ),
    db.query(
      `select biz_key
       from user_welfare_transaction
       where user_id = $1
         and (biz_key like $2 or biz_key like 'task:%:once')`,
      [userId, `task:%:${today}`]
    ),
    listActiveTasks(db)
  ]);

  const claimedBizSet = new Set(claimedBizRes.rows.map((r) => r.biz_key));
  const tasks = activeTaskRows.map((row) => {
    const key = row.frequency === 'once' ? `task:${row.id}:once` : `task:${row.id}:${today}`;
    return serializeTask(row, claimedBizSet.has(key));
  });
  const claimedTasks = tasks.filter((t) => t.claimed).map((t) => t.id);

  const coins = Number(userRes.rows[0]?.meow_coins || 0);
  const frozenCoins = Number(userRes.rows[0]?.frozen_meow_coins || 0);
  const checkedIn = account.last_check_in_date === today;

  return {
    coins,
    frozenCoins,
    totalEarned: Number(account.total_earned || 0),
    todayEarned: Number(todayEarnedRes.rows[0]?.total || 0),
    streak: Number(account.streak || 0),
    checkedIn,
    lastCheckIn: account.last_check_in_date || '',
    shareCode: account.share_code,
    claimedTasks,
    tasks,
    checkInReward: CHECK_IN_REWARD,
    referralReward: REFERRAL_REWARD,
    transactions: txRes.rows.map((row) => ({
      id: row.id,
      amount: Number(row.amount || 0),
      label: row.label,
      source: row.source,
      createdAt: new Date(row.created_at).getTime()
    }))
  };
}

export default async function welfareRoutes(app) {
  // 公开接口：未登录态也从服务端获取当前上架中的任务，确保下架任务绝不展示
  app.get('/tasks', async () => {
    const rows = await listActiveTasks({ query });
    return ok({
      tasks: rows.map((row) => serializeTask(row, false)),
      checkInReward: CHECK_IN_REWARD,
      referralReward: REFERRAL_REWARD
    });
  });

  // 以下均需登录态
  app.register(async function protectedWelfareRoutes(protectedApp) {
    protectedApp.addHook('preHandler', app.authenticate);

    protectedApp.get('/', async (request) => {
      const state = await buildWelfareState({ query }, request.user.id);
      return ok(state);
    });

    protectedApp.post('/check-in', async (request) => {
      const userId = request.user.id;
      const today = getShanghaiDateKey(0);
      const yesterday = getShanghaiDateKey(-1);

      const result = await withTransaction(async (client) => {
        await client.query('select id from app_user where id = $1 for update', [userId]);
        const account = await ensureWelfareAccount(client, userId);

        if (account.last_check_in_date === today) {
          const state = await buildWelfareState(client, userId);
          return { claimed: false, reward: 0, state };
        }

        const nextStreak = account.last_check_in_date === yesterday ? Number(account.streak || 0) + 1 : 1;
        const inserted = await client.query(
          `insert into user_welfare_transaction (user_id, amount, label, source, biz_key)
           values ($1, $2, '每日签到', 'check-in', $3)
           on conflict (user_id, biz_key) where biz_key is not null do nothing
           returning id`,
          [userId, CHECK_IN_REWARD, `checkin:${today}`]
        );

        if (!inserted.rows.length) {
          const state = await buildWelfareState(client, userId);
          return { claimed: false, reward: 0, state };
        }

        await client.query(
          'update app_user set meow_coins = meow_coins + $1 where id = $2',
          [CHECK_IN_REWARD, userId]
        );
        await client.query(
          `update user_welfare_account
           set total_earned = total_earned + $1,
               streak = $2,
               last_check_in_date = $3,
               updated_at = now()
           where user_id = $4`,
          [CHECK_IN_REWARD, nextStreak, today, userId]
        );

        const state = await buildWelfareState(client, userId);
        return { claimed: true, reward: CHECK_IN_REWARD, state };
      });

      return ok(result);
    });

    protectedApp.post(
      '/tasks/claim',
      {
        schema: {
          body: {
            type: 'object',
            required: ['taskId'],
            properties: {
              taskId: { type: 'string', minLength: 1, maxLength: 64 }
            }
          }
        }
      },
      async (request) => {
        const userId = request.user.id;
        const taskId = request.body.taskId.trim();
        const today = getShanghaiDateKey(0);

        const result = await withTransaction(async (client) => {
          const taskRes = await client.query(
            `select * from welfare_task
             where id = $1
               and is_enabled = true
               and (starts_at is null or starts_at <= now())
               and (ends_at is null or ends_at > now())`,
            [taskId]
          );
          const task = taskRes.rows[0];
          if (!task) {
            throw new AppError('TASK_UNAVAILABLE', '该活动任务已下架或已结束', 400);
          }

          await client.query('select id from app_user where id = $1 for update', [userId]);
          await ensureWelfareAccount(client, userId);

          const reward = Number(task.reward || 0);
          const bizKey = task.frequency === 'once' ? `task:${task.id}:once` : `task:${task.id}:${today}`;
          const inserted = await client.query(
            `insert into user_welfare_transaction (user_id, amount, label, source, biz_key)
             values ($1, $2, $3, $4, $5)
             on conflict (user_id, biz_key) where biz_key is not null do nothing
             returning id`,
            [userId, reward, task.title, task.id, bizKey]
          );

          if (!inserted.rows.length) {
            const state = await buildWelfareState(client, userId);
            return { claimed: false, reward: 0, state };
          }

          await client.query(
            'update app_user set meow_coins = meow_coins + $1 where id = $2',
            [reward, userId]
          );
          await client.query(
            `update user_welfare_account
             set total_earned = total_earned + $1,
                 updated_at = now()
             where user_id = $2`,
            [reward, userId]
          );

          const state = await buildWelfareState(client, userId);
          return { claimed: true, reward, state };
        });

        return ok(result);
      }
    );

    protectedApp.post(
      '/referral/claim',
      {
        schema: {
          body: {
            type: 'object',
            required: ['referralCode'],
            properties: {
              referralCode: { type: 'string', minLength: 2, maxLength: 64 }
            }
          }
        }
      },
      async (request) => {
        const userId = request.user.id;
        const referralCode = request.body.referralCode.trim();

        const result = await withTransaction(async (client) => {
          await client.query('select id from app_user where id = $1 for update', [userId]);
          const account = await ensureWelfareAccount(client, userId);

          if (account.share_code === referralCode) {
            const state = await buildWelfareState(client, userId);
            return { claimed: false, reward: 0, reason: 'self', state };
          }

          const inserted = await client.query(
            `insert into user_welfare_transaction (user_id, amount, label, source, biz_key)
             values ($1, $2, '好友打开分享', 'referral', $3)
             on conflict (user_id, biz_key) where biz_key is not null do nothing
             returning id`,
            [userId, REFERRAL_REWARD, `referral:${referralCode}`]
          );

          if (!inserted.rows.length) {
            const state = await buildWelfareState(client, userId);
            return { claimed: false, reward: 0, reason: 'duplicate', state };
          }

          await client.query(
            'update app_user set meow_coins = meow_coins + $1 where id = $2',
            [REFERRAL_REWARD, userId]
          );
          await client.query(
            `update user_welfare_account
             set total_earned = total_earned + $1,
                 updated_at = now()
             where user_id = $2`,
            [REFERRAL_REWARD, userId]
          );

          const state = await buildWelfareState(client, userId);
          return { claimed: true, reward: REFERRAL_REWARD, reason: '', state };
        });

        return ok(result);
      }
    );

    protectedApp.post(
      '/spend',
      {
        schema: {
          body: {
            type: 'object',
            required: ['amount', 'label'],
            properties: {
              amount: { type: 'integer', minimum: 1, maximum: 10000 },
              label: { type: 'string', minLength: 1, maxLength: 60 },
              source: { type: 'string', maxLength: 40 }
            }
          }
        }
      },
      async (request) => {
        const userId = request.user.id;
        const amount = request.body.amount;
        const label = request.body.label.trim();
        const source = String(request.body.source || 'spend').trim();

        const result = await withTransaction(async (client) => {
          const userRes = await client.query(
            'select meow_coins from app_user where id = $1 for update',
            [userId]
          );
          const currentCoins = Number(userRes.rows[0]?.meow_coins || 0);
          if (currentCoins < amount) {
            throw new AppError('INSUFFICIENT_COINS', '喵币余额不足', 400);
          }

          await ensureWelfareAccount(client, userId);
          await client.query(
            'update app_user set meow_coins = meow_coins - $1 where id = $2',
            [amount, userId]
          );
          await client.query(
            `insert into user_welfare_transaction (user_id, amount, label, source)
             values ($1, $2, $3, $4)`,
            [userId, -amount, label, source]
          );

          const state = await buildWelfareState(client, userId);
          return { spent: amount, state };
        });

        return ok(result);
      }
    );
  });
}
