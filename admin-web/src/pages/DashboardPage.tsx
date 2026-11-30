import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Users, Crown, Image as ImageIcon, Coins, Activity, AlertTriangle, RefreshCw, Sparkles
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid
} from 'recharts';
import { adminFetch } from '../lib/api';
import { formatDateTime, formatFenToYuan, formatTokens } from '../lib/format';
import { Badge, Button, Card } from '../components/ui';

interface OverviewData {
  kpis: {
    totalUsers: number;
    newUsers7d: number;
    newUsersToday: number;
    vipUsers: number;
    disabledUsers: number;
    totalCats: number;
    activeCats: number;
    totalWorks: number;
    publicWorks: number;
    featuredWorks: number;
    worksToday: number;
    activeJobs: number;
    failedJobs24h: number;
    succeededJobs24h: number;
    costFenToday: number;
    costFen30d: number;
    tokensToday: number;
    tokens30d: number;
    callsToday: number;
  };
  trend: Array<{
    date: string;
    label: string;
    newUsers: number;
    newWorks: number;
    aiCostYuan: number;
    aiTokens: number;
  }>;
  recentJobs: Array<{
    id: string;
    templateKey: string;
    status: string;
    progress: number;
    provider: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    userName: string;
    createdAt: string;
  }>;
}

const JOB_BADGE: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' | 'brand' }> = {
  succeeded: { label: '已完成', variant: 'success' },
  running: { label: '生成中', variant: 'brand' },
  queued: { label: '排队中', variant: 'warning' },
  failed: { label: '失败', variant: 'danger' },
  canceled: { label: '已取消', variant: 'neutral' },
  expired: { label: '已过期', variant: 'neutral' }
};

export function DashboardPage({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: () => adminFetch<OverviewData>('/dashboard/overview'),
    refetchInterval: 30_000
  });

  const k = data?.kpis;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            运营驾驶舱
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            实时观测言喵用户增长、公开作品生态、灵泉 AI 成本与生成任务健康度
          </p>
        </div>
        <Button size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          刷新数据
        </Button>
      </div>

      {/* Bento Grid KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">总用户 / VIP 会员</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="tabular-nums text-2xl font-semibold text-slate-900 dark:text-zinc-50">
              {isLoading ? '—' : k?.totalUsers ?? 0}
            </span>
            <Badge variant="vip">
              <Crown className="h-3 w-3" />
              VIP {k?.vipUsers ?? 0}
            </Badge>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span>今日新增 +{k?.newUsersToday ?? 0} · 近7日 +{k?.newUsers7d ?? 0}</span>
            <button onClick={() => onNavigate('users')} className="text-indigo-600 hover:underline dark:text-indigo-400">
              管理
            </button>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">AI 成本（今日 / 30日）</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
              <Coins className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="tabular-nums text-2xl font-semibold text-slate-900 dark:text-zinc-50">
              {isLoading ? '—' : formatFenToYuan(k?.costFenToday)}
            </span>
            <span className="tabular-nums text-xs text-slate-400">
              / 30日 {formatFenToYuan(k?.costFen30d)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span className="tabular-nums">今日 Token {formatTokens(k?.tokensToday)} · {k?.callsToday ?? 0} 次</span>
            <button onClick={() => onNavigate('ai')} className="text-indigo-600 hover:underline dark:text-indigo-400">
              明细
            </button>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">用户发布作品 / 精选</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <ImageIcon className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="tabular-nums text-2xl font-semibold text-slate-900 dark:text-zinc-50">
              {isLoading ? '—' : k?.totalWorks ?? 0}
            </span>
            <Badge variant="success">公开 {k?.publicWorks ?? 0}</Badge>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span>今日产出 +{k?.worksToday ?? 0} · 精选 {k?.featuredWorks ?? 0}</span>
            <button onClick={() => onNavigate('content')} className="text-indigo-600 hover:underline dark:text-indigo-400">
              画廊
            </button>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">异步任务队列健康度</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="tabular-nums text-2xl font-semibold text-slate-900 dark:text-zinc-50">
              {isLoading ? '—' : k?.activeJobs ?? 0}
            </span>
            <span className="text-xs text-slate-400">进行中</span>
            {(k?.failedJobs24h ?? 0) > 0 && (
              <Badge variant="danger">
                <AlertTriangle className="h-3 w-3" />
                24h 失败 {k?.failedJobs24h}
              </Badge>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span>24h 成功 {k?.succeededJobs24h ?? 0} · 活跃猫 {k?.activeCats ?? 0}</span>
            <button onClick={() => onNavigate('products')} className="text-indigo-600 hover:underline dark:text-indigo-400">
              队列
            </button>
          </div>
        </Card>
      </div>

      {/* Bento 2-Col: 14-day Trend + Recent Jobs */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">近 14 日作品产出与 AI 成本趋势</h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">每日新增作品数与估算 AI 费用（元）联动观测</p>
            </div>
            <Badge variant="brand">
              <Sparkles className="h-3 w-3" />
              实时聚合
            </Badge>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.trend || []} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="worksGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f6ef7" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#4f6ef7" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="costGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.45} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 10,
                    border: '1px solid #e2e8f0',
                    fontSize: 12
                  }}
                />
                <Area type="monotone" dataKey="newWorks" name="新增作品" stroke="#4f6ef7" strokeWidth={2} fill="url(#worksGrad)" />
                <Area type="monotone" dataKey="aiCostYuan" name="AI 费用(元)" stroke="#f59e0b" strokeWidth={2} fill="url(#costGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">最近生成任务</h2>
            <button onClick={() => onNavigate('products')} className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
              全部任务
            </button>
          </div>
          <div className="space-y-2.5">
            {(data?.recentJobs || []).length === 0 && (
              <div className="py-12 text-center text-xs text-slate-400">暂无生成任务记录</div>
            )}
            {(data?.recentJobs || []).map((job) => {
              const badge = JOB_BADGE[job.status] || { label: job.status, variant: 'neutral' as const };
              return (
                <div
                  key={job.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-zinc-800/80"
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-slate-800 dark:text-zinc-200">{job.templateKey}</span>
                      <span className="text-slate-400">·</span>
                      <span className="truncate text-slate-500 dark:text-zinc-400">{job.userName}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{formatDateTime(job.createdAt)}</div>
                  </div>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
