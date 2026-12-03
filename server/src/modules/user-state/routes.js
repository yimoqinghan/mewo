import { query } from '../../db/pool.js';
import { errors, ok } from '../../lib/errors.js';

const STATE_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_STATE_BYTES = 256 * 1024;
const ALLOWED_STATE_KEYS = new Set([
  'calendar_events',
  'cat_ledger_entries',
  'cat_care_records',
  'trace_records',
  'cyber_blessing_state',
  'cyber_total_merit',
  'custom_breeds',
  'custom_personality_tags',
  'feedback_records',
  'adoption_posts',
  'translator_history',
  'home_likes',
  'welfare_share_code',
  'creator_skill_ids',
  'camera_templates',
  'chat_model',
  'current_cat',
  'selected_creator_style'
]);

function assertStateKey(value) {
  const key = String(value || '').trim();
  if (!STATE_KEY_PATTERN.test(key) || !ALLOWED_STATE_KEYS.has(key)) {
    throw errors.badRequest('不支持的状态键');
  }
  return key;
}

function assertStateValue(value) {
  let encoded;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw errors.badRequest('状态数据不是有效 JSON');
  }
  if (encoded === undefined || Buffer.byteLength(encoded, 'utf8') > MAX_STATE_BYTES) {
    throw errors.badRequest('状态数据过大');
  }
  return value;
}

export default async function userStateRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  app.get('/', async (request) => {
    const result = await query(
      `select state_key, value_json, updated_at
       from user_private_state
       where user_id = $1
       order by updated_at desc`,
      [request.user.id]
    );
    const states = {};
    const updatedAt = {};
    result.rows.forEach((row) => {
      states[row.state_key] = row.value_json;
      updatedAt[row.state_key] = row.updated_at;
    });
    return ok({ states, updatedAt });
  });

  app.put(
    '/:key',
    {
      schema: {
        params: {
          type: 'object',
          required: ['key'],
          properties: { key: { type: 'string', minLength: 1, maxLength: 64 } }
        },
        body: {
          type: 'object',
          required: ['value'],
          properties: { value: {} }
        }
      }
    },
    async (request) => {
      const key = assertStateKey(request.params.key);
      const value = assertStateValue(request.body.value);
      const result = await query(
        `insert into user_private_state (user_id, state_key, value_json, updated_at)
         values ($1, $2, $3::jsonb, now())
         on conflict (user_id, state_key) do update set
           value_json = excluded.value_json,
           updated_at = now()
         returning state_key, value_json, updated_at`,
        [request.user.id, key, JSON.stringify(value)]
      );
      return ok({
        key: result.rows[0].state_key,
        value: result.rows[0].value_json,
        updatedAt: result.rows[0].updated_at
      });
    }
  );

  app.delete('/:key', async (request) => {
    const key = assertStateKey(request.params.key);
    const result = await query(
      'delete from user_private_state where user_id = $1 and state_key = $2 returning state_key',
      [request.user.id, key]
    );
    if (!result.rows.length) throw errors.notFound('状态数据不存在');
    return ok({ deleted: true, key });
  });
}
