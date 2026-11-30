import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { invalidatePricingCache, syncLk888Rankings } from '../../services/ai-metering.js';
import { adminAuthenticate, recordAdminAudit, requireRoles } from '../auth.js';

function rangeDays(raw) {
  const n = Number(raw);
  if ([1, 7, 14, 30, 90].includes(n)) return n;
  return 30;
}

export default async function adminAiMeteringRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  /** AI 计量总览：总体 KPI + 每日趋势 + 产品维度分布 + 模型维度分布 + Top 用户 */
  app.get('/overview', async (request) => {
    const days = rangeDays(request.query?.days);

    const [summaryRes, trendRes, byProductRes, byModelRes, topUsersRes, upstreamRes] = await Promise.all([
      query(
        `select
           count(*)::int as total_calls,
           count(*) filter (where status = 'succeeded')::int as succeeded_calls,
           count(*) filter (where status = 'failed')::int as failed_calls,
           coalesce(sum(prompt_tokens), 0)::bigint as prompt_tokens,
           coalesce(sum(completion_tokens), 0)::bigint as completion_tokens,
           coalesce(sum(total_tokens), 0)::bigint as total_tokens,
           coalesce(sum(image_count), 0)::int as total_images,
           coalesce(sum(video_seconds), 0)::float as total_video_seconds,
           coalesce(sum(estimated_cost_fen), 0)::float as total_cost_fen,
           coalesce(avg(latency_ms), 0)::int as avg_latency_ms
         from ai_usage_log
         where created_at >= now() - ($1 || ' days')::interval`,
        [days]
      ),
      query(
        `with series as (
           select generate_series(current_date - ($1 - 1) * interval '1 day', current_date, interval '1 day')::date as day
         )
         select
           to_char(s.day, 'MM-DD') as label,
           s.day::text as date,
           coalesce(sum(a.estimated_cost_fen), 0)::float as cost_fen,
           coalesce(sum(a.total_tokens), 0)::bigint as tokens,
           count(a.id)::int as calls
         from series s
         left join ai_usage_log a on a.created_at::date = s.day
         group by s.day
         order by s.day asc`,
        [days]
      ),
      query(
        `select
           product_module,
           product_feature,
           count(*)::int as calls,
           count(*) filter (where status = 'succeeded')::int as succeeded_calls,
           coalesce(sum(total_tokens), 0)::bigint as tokens,
           coalesce(sum(image_count), 0)::int as images,
           coalesce(sum(video_seconds), 0)::float as video_seconds,
           coalesce(sum(estimated_cost_fen), 0)::float as cost_fen,
           coalesce(avg(latency_ms), 0)::int as avg_latency_ms
         from ai_usage_log
         where created_at >= now() - ($1 || ' days')::interval
         group by product_module, product_feature
         order by cost_fen desc, calls desc`,
        [days]
      ),
      query(
        `select
           model,
           provider,
           count(*)::int as calls,
           coalesce(sum(prompt_tokens), 0)::bigint as prompt_tokens,
           coalesce(sum(completion_tokens), 0)::bigint as completion_tokens,
           coalesce(sum(total_tokens), 0)::bigint as tokens,
           coalesce(sum(image_count), 0)::int as images,
           coalesce(sum(video_seconds), 0)::float as video_seconds,
           coalesce(sum(estimated_cost_fen), 0)::float as cost_fen
         from ai_usage_log
         where created_at >= now() - ($1 || ' days')::interval
         group by model, provider
         order by cost_fen desc, calls desc`,
        [days]
      ),
      query(
        `select
           a.user_id,
           coalesce(u.display_name, '匿名/游客') as user_name,
           u.phone,
           coalesce(u.account_tier, 'free') as account_tier,
           count(*)::int as calls,
           coalesce(sum(a.total_tokens), 0)::bigint as tokens,
           coalesce(sum(a.image_count), 0)::int as images,
           coalesce(sum(a.video_seconds), 0)::float as video_seconds,
           coalesce(sum(a.estimated_cost_fen), 0)::float as cost_fen
         from ai_usage_log a
         left join app_user u on u.id = a.user_id
         where a.created_at >= now() - ($1 || ' days')::interval
         group by a.user_id, u.display_name, u.phone, u.account_tier
         order by cost_fen desc, calls desc
         limit 15`,
        [days]
      ),
      query(
        `select
           coalesce(sum(upstream_spend_fen), 0)::float as upstream_spend_fen,
           coalesce(sum(local_estimated_fen), 0)::float as local_estimated_fen,
           max(synced_at) as last_synced_at
         from upstream_billing_snapshot
         where stat_date >= current_date - ($1 - 1) * interval '1 day'`,
        [days]
      )
    ]);

    const s = summaryRes.rows[0] || {};
    const up = upstreamRes.rows[0] || {};
    return ok({
      days,
      summary: {
        totalCalls: s.total_calls || 0,
        succeededCalls: s.succeeded_calls || 0,
        failedCalls: s.failed_calls || 0,
        promptTokens: Number(s.prompt_tokens || 0),
        completionTokens: Number(s.completion_tokens || 0),
        totalTokens: Number(s.total_tokens || 0),
        totalImages: s.total_images || 0,
        totalVideoSeconds: Number(s.total_video_seconds || 0),
        totalCostFen: Number(s.total_cost_fen || 0),
        avgLatencyMs: s.avg_latency_ms || 0,
        upstreamSpendFen: Number(up.upstream_spend_fen || 0),
        lastSyncedAt: up.last_synced_at || null
      },
      trend: trendRes.rows.map((r) => ({
        date: r.date,
        label: r.label,
        costYuan: Number((Number(r.cost_fen || 0) / 100).toFixed(4)),
        tokens: Number(r.tokens || 0),
        calls: r.calls
      })),
      byProduct: byProductRes.rows.map((r) => ({
        productModule: r.product_module,
        productFeature: r.product_feature,
        calls: r.calls,
        succeededCalls: r.succeeded_calls,
        tokens: Number(r.tokens || 0),
        images: r.images || 0,
        videoSeconds: Number(r.video_seconds || 0),
        costFen: Number(r.cost_fen || 0),
        avgLatencyMs: r.avg_latency_ms || 0
      })),
      byModel: byModelRes.rows.map((r) => ({
        model: r.model,
        provider: r.provider,
        calls: r.calls,
        promptTokens: Number(r.prompt_tokens || 0),
        completionTokens: Number(r.completion_tokens || 0),
        tokens: Number(r.tokens || 0),
        images: r.images || 0,
        videoSeconds: Number(r.video_seconds || 0),
        costFen: Number(r.cost_fen || 0)
      })),
      topUsers: topUsersRes.rows.map((r) => ({
        userId: r.user_id,
        userName: r.user_name,
        phone: r.phone,
        accountTier: r.account_tier,
        calls: r.calls,
        tokens: Number(r.tokens || 0),
        images: r.images || 0,
        videoSeconds: Number(r.video_seconds || 0),
        costFen: Number(r.cost_fen || 0)
      }))
    });
  });

  /** 原始 AI 调用明细账本 */
  app.get('/logs', async (request) => {
    const page = Math.max(1, Number(request.query?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize) || 30));
    const userId = String(request.query?.userId || '').trim();
    const productModule = String(request.query?.productModule || '').trim();
    const productFeature = String(request.query?.productFeature || '').trim();
    const model = String(request.query?.model || '').trim();

    const conditions = [];
    const values = [];
    let idx = 1;
    if (userId) { conditions.push(`a.user_id = $${idx++}`); values.push(userId); }
    if (productModule) { conditions.push(`a.product_module = $${idx++}`); values.push(productModule); }
    if (productFeature) { conditions.push(`a.product_feature = $${idx++}`); values.push(productFeature); }
    if (model) { conditions.push(`a.model = $${idx++}`); values.push(model); }

    const whereSql = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await query(`select count(*)::int as total from ai_usage_log a ${whereSql}`, values);
    values.push(pageSize, (page - 1) * pageSize);

    const listRes = await query(
      `select a.*, u.display_name as user_name, u.account_tier
       from ai_usage_log a
       left join app_user u on u.id = a.user_id
       ${whereSql}
       order by a.created_at desc
       limit $${idx} offset $${idx + 1}`,
      values
    );

    return ok({
      total: countRes.rows[0]?.total || 0,
      page,
      pageSize,
      items: listRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name || '匿名/游客',
        accountTier: r.account_tier || 'free',
        productModule: r.product_module,
        productFeature: r.product_feature,
        templateKey: r.template_key,
        provider: r.provider,
        model: r.model,
        status: r.status,
        promptTokens: r.prompt_tokens,
        completionTokens: r.completion_tokens,
        totalTokens: r.total_tokens,
        imageCount: r.image_count,
        videoSeconds: Number(r.video_seconds || 0),
        estimatedCostFen: Number(r.estimated_cost_fen || 0),
        latencyMs: r.latency_ms,
        errorCode: r.error_code,
        createdAt: r.created_at
      }))
    });
  });

  /** 模型定价列表与维护 */
  app.get('/pricing', async () => {
    const res = await query(
      `select * from ai_model_pricing where is_active = true order by billing_mode asc, model asc`
    );
    return ok({
      items: res.rows.map((r) => ({
        id: r.id,
        provider: r.provider,
        model: r.model,
        displayName: r.display_name || r.model,
        billingMode: r.billing_mode,
        inputPricePer1m: Number(r.input_price_per_1m || 0),
        outputPricePer1m: Number(r.output_price_per_1m || 0),
        unitPriceFen: Number(r.unit_price_fen || 0),
        note: r.note || '',
        updatedAt: r.updated_at
      }))
    });
  });

  app.put(
    '/pricing',
    {
      preHandler: requireRoles('operator', 'finance'),
      schema: {
        body: {
          type: 'object',
          required: ['model', 'billingMode'],
          properties: {
            provider: { type: 'string', maxLength: 32 },
            model: { type: 'string', minLength: 1, maxLength: 128 },
            displayName: { type: 'string', maxLength: 128 },
            billingMode: { type: 'string', enum: ['token', 'per_image', 'per_video_sec', 'per_audio_min', 'per_call'] },
            inputPricePer1m: { type: 'number', minimum: 0 },
            outputPricePer1m: { type: 'number', minimum: 0 },
            unitPriceFen: { type: 'number', minimum: 0 },
            note: { type: 'string', maxLength: 300 }
          }
        }
      }
    },
    async (request) => {
      const b = request.body;
      const provider = b.provider || 'lk888';
      const updated = await query(
        `insert into ai_model_pricing (
           provider, model, display_name, billing_mode,
           input_price_per_1m, output_price_per_1m, unit_price_fen, note, is_active, updated_at
         )
         values ($1, $2, $3, $4, $5, $6, $7, $8, true, now())
         on conflict (provider, model) where is_active = true do update set
           display_name = excluded.display_name,
           billing_mode = excluded.billing_mode,
           input_price_per_1m = excluded.input_price_per_1m,
           output_price_per_1m = excluded.output_price_per_1m,
           unit_price_fen = excluded.unit_price_fen,
           note = excluded.note,
           updated_at = now()
         returning *`,
        [
          provider, b.model.trim(), b.displayName || b.model.trim(), b.billingMode,
          Number(b.inputPricePer1m || 0), Number(b.outputPricePer1m || 0),
          Number(b.unitPriceFen || 0), b.note || null
        ]
      );
      invalidatePricingCache();
      await recordAdminAudit({
        request,
        action: 'ai.upsert_pricing',
        targetType: 'ai_model_pricing',
        targetId: `${provider}:${b.model}`,
        after: updated.rows[0]
      });
      return ok({ pricing: updated.rows[0] });
    }
  );

  /** 灵泉上游 may.lk888.ai/api/rankings 快照查询与手动触发同步 */
  app.get('/upstream-rankings', async (request) => {
    const days = rangeDays(request.query?.days);
    const res = await query(
      `select * from upstream_billing_snapshot
       where stat_date >= current_date - ($1 - 1) * interval '1 day'
       order by stat_date desc, upstream_spend_fen desc
       limit 200`,
      [days]
    );
    return ok({
      items: res.rows.map((r) => ({
        id: r.id,
        provider: r.provider,
        statDate: r.stat_date,
        model: r.model,
        requestCount: r.request_count,
        totalTokens: Number(r.total_tokens || 0),
        upstreamSpendFen: Number(r.upstream_spend_fen || 0),
        localEstimatedFen: Number(r.local_estimated_fen || 0),
        syncedAt: r.synced_at
      }))
    });
  });

  app.post('/sync-rankings', { preHandler: requireRoles('operator', 'finance') }, async (request) => {
    try {
      const result = await syncLk888Rankings({
        url: request.body?.url,
        token: request.body?.token,
        statDate: request.body?.statDate
      });
      await recordAdminAudit({
        request,
        action: 'ai.sync_upstream_rankings',
        targetType: 'upstream_billing_snapshot',
        targetId: result.statDate,
        after: { syncedCount: result.syncedCount, sourceUrl: result.sourceUrl }
      });
      return ok(result);
    } catch (err) {
      throw errors.upstream(`同步灵泉上游账单失败：${err.message}`);
    }
  });
}
