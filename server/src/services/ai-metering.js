import { config } from '../config.js';
import { query } from '../db/pool.js';
import { fetchJson } from '../lib/http.js';

const PRICING_CACHE_TTL_MS = 60_000;
let pricingCache = { loadedAt: 0, byModel: new Map() };

export function invalidatePricingCache() {
  pricingCache = { loadedAt: 0, byModel: new Map() };
}

async function loadPricingMap() {
  const now = Date.now();
  if (pricingCache.loadedAt && now - pricingCache.loadedAt < PRICING_CACHE_TTL_MS) {
    return pricingCache.byModel;
  }
  try {
    const result = await query(
      `select provider, model, billing_mode, input_price_per_1m, output_price_per_1m, unit_price_fen
       from ai_model_pricing
       where is_active = true`
    );
    const byModel = new Map();
    for (const row of result.rows) {
      byModel.set(`${row.provider}:${row.model}`, row);
      if (!byModel.has(row.model)) byModel.set(row.model, row);
    }
    pricingCache = { loadedAt: now, byModel };
    return byModel;
  } catch {
    return pricingCache.byModel;
  }
}

export function computeEstimatedCostFen(pricing, usage) {
  if (!pricing) return 0;
  const mode = pricing.billing_mode;
  if (mode === 'token') {
    const inPrice = Number(pricing.input_price_per_1m || 0);
    const outPrice = Number(pricing.output_price_per_1m || 0);
    const inCost = ((usage.promptTokens || 0) / 1_000_000) * inPrice;
    const outCost = ((usage.completionTokens || 0) / 1_000_000) * outPrice;
    return Number((inCost + outCost).toFixed(4));
  }
  const unit = Number(pricing.unit_price_fen || 0);
  if (mode === 'per_image') return Number(((usage.imageCount || 1) * unit).toFixed(4));
  if (mode === 'per_video_sec') return Number(((usage.videoSeconds || 0) * unit).toFixed(4));
  if (mode === 'per_audio_min') return Number((((usage.audioSeconds || 0) / 60) * unit).toFixed(4));
  return Number(unit.toFixed(4));
}

/**
 * 统一 AI 调用计量落库。内部吞掉异常，确保不阻塞主业务请求。
 */
export async function recordAiUsage({
  userId = null,
  catId = null,
  productModule,
  productFeature,
  templateKey = null,
  provider = 'lk888',
  model,
  status = 'succeeded',
  promptTokens = 0,
  completionTokens = 0,
  cachedTokens = 0,
  totalTokens = null,
  imageCount = 0,
  videoSeconds = 0,
  audioSeconds = 0,
  upstreamCostFen = null,
  latencyMs = null,
  refId = null,
  providerRequestId = null,
  errorCode = null,
  meta = {}
}) {
  try {
    const pTokens = Math.max(0, Number(promptTokens || 0));
    const cTokens = Math.max(0, Number(completionTokens || 0));
    const cached = Math.max(0, Number(cachedTokens || 0));
    const tTokens = totalTokens != null ? Math.max(0, Number(totalTokens)) : pTokens + cTokens;
    const pricingMap = await loadPricingMap();
    const pricing = pricingMap.get(`${provider}:${model}`) || pricingMap.get(model) || null;
    const estimatedCostFen = status === 'succeeded'
      ? computeEstimatedCostFen(pricing, {
          promptTokens: pTokens,
          completionTokens: cTokens,
          imageCount,
          videoSeconds,
          audioSeconds
        })
      : 0;

    await query(
      `insert into ai_usage_log (
         user_id, cat_id, product_module, product_feature, template_key,
         provider, model, status,
         prompt_tokens, completion_tokens, cached_tokens, total_tokens,
         image_count, video_seconds, audio_seconds,
         estimated_cost_fen, upstream_cost_fen, latency_ms,
         ref_id, provider_request_id, error_code, meta
       )
       values (
         $1, $2, $3, $4, $5,
         $6, $7, $8,
         $9, $10, $11, $12,
         $13, $14, $15,
         $16, $17, $18,
         $19, $20, $21, $22::jsonb
       )`,
      [
        userId, catId, productModule, productFeature, templateKey,
        provider, String(model || 'unknown'), status,
        pTokens, cTokens, cached, tTokens,
        Number(imageCount || 0), Number(videoSeconds || 0), Number(audioSeconds || 0),
        estimatedCostFen, upstreamCostFen != null ? Number(upstreamCostFen) : null,
        latencyMs != null ? Math.round(Number(latencyMs)) : null,
        refId ? String(refId) : null,
        providerRequestId ? String(providerRequestId) : null,
        errorCode ? String(errorCode) : null,
        JSON.stringify(meta || {})
      ]
    );
  } catch (err) {
    console.warn('[ai-metering] 记录 AI 消耗失败:', err.message);
  }
}

function parseRankingsRows(payload) {
  const candidates = [
    payload,
    payload?.data,
    payload?.rankings,
    payload?.items,
    payload?.models,
    payload?.data?.rankings,
    payload?.data?.items,
    payload?.data?.models,
    payload?.data?.list
  ];
  const arr = candidates.find((item) => Array.isArray(item)) || [];
  return arr
    .map((item) => {
      const model = String(item?.model || item?.model_name || item?.name || item?.id || '').trim();
      if (!model) return null;
      const spendYuan = Number(
        item?.cost ?? item?.amount ?? item?.spend ?? item?.total_cost ?? item?.quota_used ?? 0
      );
      const spendFen = Number.isFinite(spendYuan) ? Number((spendYuan * 100).toFixed(4)) : 0;
      const tokens = Number(item?.total_tokens ?? item?.tokens ?? item?.token_count ?? 0) || 0;
      const requests = Number(item?.requests ?? item?.request_count ?? item?.count ?? item?.calls ?? 0) || 0;
      return { model, spendFen, tokens, requests, raw: item };
    })
    .filter(Boolean);
}

/**
 * 同步上游灵泉网关 https://may.lk888.ai/api/rankings 的金额与模型消耗数据，
 * 并与当日/近30日本地 ai_usage_log 做对账落库。
 */
export async function syncLk888Rankings({ url, token, statDate } = {}) {
  const targetUrl = url || config.admin?.lk888RankingsUrl || 'https://may.lk888.ai/api/rankings';
  const authToken = token || config.admin?.lk888AdminToken || config.ai.openai.apiKey || '';
  const dateStr = statDate || new Date().toISOString().slice(0, 10);

  const headers = { accept: 'application/json' };
  if (authToken) headers.authorization = `Bearer ${authToken}`;

  const payload = await fetchJson(targetUrl, {
    method: 'GET',
    headers,
    timeoutMs: 20000
  });

  const rows = parseRankingsRows(payload);
  const localByModelRes = await query(
    `select model, coalesce(sum(estimated_cost_fen), 0) as local_fen
     from ai_usage_log
     where created_at::date = $1::date
     group by model`,
    [dateStr]
  );
  const localMap = new Map(localByModelRes.rows.map((r) => [r.model, Number(r.local_fen || 0)]));

  let synced = 0;
  for (const item of rows) {
    const localFen = localMap.get(item.model) || 0;
    await query(
      `insert into upstream_billing_snapshot (
         provider, stat_date, model, request_count, total_tokens,
         upstream_spend_fen, local_estimated_fen, raw_payload, synced_at
       )
       values ('lk888', $1::date, $2, $3, $4, $5, $6, $7::jsonb, now())
       on conflict (provider, stat_date, model) do update set
         request_count = excluded.request_count,
         total_tokens = excluded.total_tokens,
         upstream_spend_fen = excluded.upstream_spend_fen,
         local_estimated_fen = excluded.local_estimated_fen,
         raw_payload = excluded.raw_payload,
         synced_at = now()`,
      [dateStr, item.model, item.requests, item.tokens, item.spendFen, localFen, JSON.stringify(item.raw)]
    );
    synced += 1;
  }

  return {
    sourceUrl: targetUrl,
    statDate: dateStr,
    syncedCount: synced,
    items: rows.map((r) => ({
      model: r.model,
      requests: r.requests,
      tokens: r.tokens,
      upstreamSpendFen: r.spendFen,
      localEstimatedFen: localMap.get(r.model) || 0
    }))
  };
}
