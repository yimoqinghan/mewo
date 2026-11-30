import { query } from '../../db/pool.js';
import { ok } from '../../lib/errors.js';
import { adminAuthenticate } from '../auth.js';

export default async function adminDashboardRoutes(app) {
  app.addHook('preHandler', adminAuthenticate);

  app.get('/overview', async () => {
    const [usersRes, catsRes, worksRes, jobsRes, aiRes, trendRes, recentJobsRes] = await Promise.all([
      query(`
        select
          count(*)::int as total_users,
          count(*) filter (where created_at >= now() - interval '7 days')::int as new_users_7d,
          count(*) filter (where created_at >= current_date)::int as new_users_today,
          count(*) filter (
            where account_tier = 'vip' and (vip_expires_at is null or vip_expires_at > now())
          )::int as vip_users,
          count(*) filter (where status = 'disabled')::int as disabled_users
        from app_user u
        where not (
          coalesce(u.display_name, '') ilike '%冒烟测试%'
          or exists (
            select 1 from user_identity ui_smoke
            where ui_smoke.user_id = u.id
              and (ui_smoke.provider_uid like 'smoke-%' or ui_smoke.provider_uid like 'idtest-%')
          )
        )
      `),
      query(`
        select
          count(*)::int as total_cats,
          count(*) filter (where archived_at is null)::int as active_cats
        from cat
      `),
      query(`
        select
          count(*) filter (where deleted_at is null)::int as total_works,
          count(*) filter (where deleted_at is null and visibility = 'public')::int as public_works,
          count(*) filter (where deleted_at is null and featured = true)::int as featured_works,
          count(*) filter (where deleted_at is null and created_at >= current_date)::int as works_today
        from work
      `),
      query(`
        select
          count(*) filter (where status in ('queued', 'running'))::int as active_jobs,
          count(*) filter (where status = 'failed' and created_at >= now() - interval '24 hours')::int as failed_jobs_24h,
          count(*) filter (where status = 'succeeded' and created_at >= now() - interval '24 hours')::int as succeeded_jobs_24h
        from generation_job
      `),
      query(`
        select
          coalesce(sum(estimated_cost_fen) filter (where created_at >= current_date), 0)::float as cost_fen_today,
          coalesce(sum(estimated_cost_fen) filter (where created_at >= now() - interval '30 days'), 0)::float as cost_fen_30d,
          coalesce(sum(total_tokens) filter (where created_at >= current_date), 0)::bigint as tokens_today,
          coalesce(sum(total_tokens) filter (where created_at >= now() - interval '30 days'), 0)::bigint as tokens_30d,
          count(*) filter (where created_at >= current_date)::int as calls_today
        from ai_usage_log
      `),
      query(`
        with days as (
          select generate_series(current_date - interval '13 days', current_date, interval '1 day')::date as day
        )
        select
          to_char(d.day, 'MM-DD') as label,
          d.day::text as date,
          coalesce(u.cnt, 0)::int as new_users,
          coalesce(w.cnt, 0)::int as new_works,
          coalesce(a.cost_fen, 0)::float as ai_cost_fen,
          coalesce(a.tokens, 0)::bigint as ai_tokens
        from days d
        left join (
          select created_at::date as day, count(*) as cnt
          from app_user where created_at >= current_date - interval '13 days'
          group by 1
        ) u on u.day = d.day
        left join (
          select created_at::date as day, count(*) as cnt
          from work where deleted_at is null and created_at >= current_date - interval '13 days'
          group by 1
        ) w on w.day = d.day
        left join (
          select created_at::date as day, sum(estimated_cost_fen) as cost_fen, sum(total_tokens) as tokens
          from ai_usage_log where created_at >= current_date - interval '13 days'
          group by 1
        ) a on a.day = d.day
        order by d.day asc
      `),
      query(`
        select j.id, j.template_key, j.status, j.progress, j.provider, j.error_code, j.error_message,
               j.created_at, j.finished_at, u.display_name as user_name
        from generation_job j
        left join app_user u on u.id = j.user_id
        order by j.created_at desc
        limit 8
      `)
    ]);

    const u = usersRes.rows[0] || {};
    const c = catsRes.rows[0] || {};
    const w = worksRes.rows[0] || {};
    const j = jobsRes.rows[0] || {};
    const a = aiRes.rows[0] || {};

    return ok({
      kpis: {
        totalUsers: u.total_users || 0,
        newUsers7d: u.new_users_7d || 0,
        newUsersToday: u.new_users_today || 0,
        vipUsers: u.vip_users || 0,
        disabledUsers: u.disabled_users || 0,
        totalCats: c.total_cats || 0,
        activeCats: c.active_cats || 0,
        totalWorks: w.total_works || 0,
        publicWorks: w.public_works || 0,
        featuredWorks: w.featured_works || 0,
        worksToday: w.works_today || 0,
        activeJobs: j.active_jobs || 0,
        failedJobs24h: j.failed_jobs_24h || 0,
        succeededJobs24h: j.succeeded_jobs_24h || 0,
        costFenToday: Number(a.cost_fen_today || 0),
        costFen30d: Number(a.cost_fen_30d || 0),
        tokensToday: Number(a.tokens_today || 0),
        tokens30d: Number(a.tokens_30d || 0),
        callsToday: a.calls_today || 0
      },
      trend: trendRes.rows.map((r) => ({
        date: r.date,
        label: r.label,
        newUsers: r.new_users,
        newWorks: r.new_works,
        aiCostYuan: Number((Number(r.ai_cost_fen || 0) / 100).toFixed(4)),
        aiTokens: Number(r.ai_tokens || 0)
      })),
      recentJobs: recentJobsRes.rows.map((r) => ({
        id: r.id,
        templateKey: r.template_key,
        status: r.status,
        progress: r.progress,
        provider: r.provider,
        errorCode: r.error_code,
        errorMessage: r.error_message,
        userName: r.user_name || '未命名用户',
        createdAt: r.created_at,
        finishedAt: r.finished_at
      }))
    });
  });
}
