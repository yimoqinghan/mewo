import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Coins, Cpu, RefreshCw, Layers, Users, ExternalLink, CheckCircle2, AlertCircle, Save
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { adminFetch } from '../lib/api';
import { FEATURE_LABELS, MODULE_LABELS, formatDateTime, formatFenToYuan, formatTokens } from '../lib/format';
import { Badge, Button, Card, Input, Select } from '../components/ui';

interface AiOverview {
  days: number;
  summary: {
    totalCalls: number;
    succeededCalls: number;
    failedCalls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    totalImages: number;
    totalVideoSeconds: number;
    totalCostFen: number;
    avgLatencyMs: number;
    upstreamSpendFen: number;
    lastSyncedAt: string | null;
  };
  byProduct: Array<{
    productModule: string;
    productFeature: string;
    calls: number;
    succeededCalls: number;
    tokens: number;
    images: number;
    videoSeconds: number;
    costFen: number;
    avgLatencyMs: number;
  }>;
  byModel: Array<{
    model: string;
    provider: string;
    calls: number;
    promptTokens: number;
    completionTokens: number;
    tokens: number;
    images: number;
    videoSeconds: number;
    costFen: number;
  }>;
  topUsers: Array<{
    userId: string | null;
    userName: string;
    phone: string | null;
    accountTier: string;
    calls: number;
    tokens: number;
    images: number;
    videoSeconds: number;
    costFen: number;
  }>;
}

export function AiMeteringPage() {
  const queryClient = useQueryClient();
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<'product' | 'user' | 'upstream' | 'logs'>('product');
  const [syncMessage, setSyncMessage] = useState('');

  const overviewQuery = useQuery({
    queryKey: ['admin-ai-overview', days],
    queryFn: () => adminFetch<AiOverview>(`/ai/overview?days=${days}`)
  });

  const upstreamQuery = useQuery({
    queryKey: ['admin-ai-upstream', days],
    enabled: tab === 'upstream',
    queryFn: () => adminFetch<{ items: any[] }>(`/ai/upstream-rankings?days=${days}`)
  });

  const pricingQuery = useQuery({
    queryKey: ['admin-ai-pricing'],
    enabled: tab === 'upstream',
    queryFn: () => adminFetch<{ items: any[] }>('/ai/pricing')
  });

  const logsQuery = useQuery({
    queryKey: ['admin-ai-logs'],
    enabled: tab === 'logs',
    queryFn: () => adminFetch<{ total: number; items: any[] }>('/ai/logs?page=1&pageSize=50')
  });

  const syncMutation = useMutation({
    mutationFn: () => adminFetch<{ syncedCount: number; statDate: string }>('/ai/sync-rankings', {
      method: 'POST',
      body: JSON.stringify({})
    }),
    onSuccess: (res) => {
      setSyncMessage(`已从 may.lk888.ai/api/rankings 同步 ${res.syncedCount} 条模型消耗记录（${res.statDate}）`);
      queryClient.invalidateQueries({ queryKey: ['admin-ai-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-ai-upstream'] });
    },
    onError: (err: any) => setSyncMessage(`同步提示：${err.message}`)
  });

  const s = overviewQuery.data?.summary;
  const totalCost = Math.max(1, s?.totalCostFen || 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            AI Token 与成本计量中心
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            按「产品维度 × 用户维度 × 模型维度」精细归因，并对接{' '}
            <a
              href="https://may.lk888.ai/api/rankings"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline dark:text-indigo-400"
            >
              may.lk888.ai/api/rankings <ExternalLink className="h-3 w-3" />
            </a>{' '}
            完成上游金额与模型消耗对账
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>今日</option>
            <option value={7}>近 7 天</option>
            <option value={14}>近 14 天</option>
            <option value={30}>近 30 天</option>
            <option value={90}>近 90 天</option>
          </Select>
          <Button variant="primary" size="sm" onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            同步灵泉上游账单
          </Button>
        </div>
      </div>

      {syncMessage && (
        <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-zinc-400">本地估算总金额（近 {days} 天）</div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {formatFenToYuan(s?.totalCostFen)}
          </div>
          <div className="tabular-nums mt-1 text-[11px] text-slate-400">
            灵泉上游已同步实扣：{formatFenToYuan(s?.upstreamSpendFen)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-zinc-400">总 Token 消耗（输入 / 输出）</div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {formatTokens(s?.totalTokens)}
          </div>
          <div className="tabular-nums mt-1 text-[11px] text-slate-400">
            In {formatTokens(s?.promptTokens)} · Out {formatTokens(s?.completionTokens)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-zinc-400">多模态媒体产出</div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {s?.totalImages ?? 0} <span className="text-xs font-normal text-slate-400">张图</span>
          </div>
          <div className="tabular-nums mt-1 text-[11px] text-slate-400">
            短视频生成累计 {(s?.totalVideoSeconds ?? 0).toFixed(1)} 秒
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-zinc-400">调用成功率与平均延迟</div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {s?.totalCalls ? `${((s.succeededCalls / s.totalCalls) * 100).toFixed(1)}%` : '100%'}
          </div>
          <div className="tabular-nums mt-1 text-[11px] text-slate-400">
            总调用 {s?.totalCalls ?? 0} 次 · 平均 {s?.avgLatencyMs ?? 0}ms
          </div>
        </Card>
      </div>

      {/* 维度切换 */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-zinc-900">
        {[
          { id: 'product', label: '产品维度消耗', icon: Layers },
          { id: 'user', label: '用户维度消耗', icon: Users },
          { id: 'upstream', label: '灵泉上游对账 & 定价', icon: Coins },
          { id: 'logs', label: '调用明细账本', icon: Cpu }
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-medium transition-colors ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: 产品维度 */}
      {tab === 'product' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card className="p-5 xl:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-zinc-100">按产品功能消耗明细</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 text-[11px] text-slate-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2.5 pr-3">一级模块 / 产品功能</th>
                    <th className="py-2.5 px-3 text-right">调用次数</th>
                    <th className="py-2.5 px-3 text-right">Tokens</th>
                    <th className="py-2.5 px-3 text-right">生图 / 视频</th>
                    <th className="py-2.5 px-3 text-right">平均耗时</th>
                    <th className="py-2.5 pl-3 text-right">估算费用与占比</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(overviewQuery.data?.byProduct || []).map((row, idx) => {
                    const ratio = Math.min(100, (row.costFen / totalCost) * 100);
                    return (
                      <tr key={idx}>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900 dark:text-zinc-100">
                            {FEATURE_LABELS[row.productFeature] || row.productFeature}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {MODULE_LABELS[row.productModule] || row.productModule}
                          </div>
                        </td>
                        <td className="tabular-nums py-3 px-3 text-right">{row.calls}</td>
                        <td className="tabular-nums py-3 px-3 text-right">{formatTokens(row.tokens)}</td>
                        <td className="tabular-nums py-3 px-3 text-right text-slate-500">
                          {row.images > 0 ? `${row.images} 张` : row.videoSeconds > 0 ? `${row.videoSeconds.toFixed(1)}s` : '—'}
                        </td>
                        <td className="tabular-nums py-3 px-3 text-right text-slate-500">{row.avgLatencyMs}ms</td>
                        <td className="tabular-nums py-3 pl-3 text-right">
                          <div className="font-semibold text-slate-900 dark:text-zinc-100">{formatFenToYuan(row.costFen)}</div>
                          <div className="mt-1 ml-auto h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${ratio}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {(overviewQuery.data?.byProduct || []).length === 0 && (
                    <tr><td colSpan={6} className="py-10 text-center text-slate-400">暂无产品维度消耗数据</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-zinc-100">按模型费用 Top 分布</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(overviewQuery.data?.byModel || []).slice(0, 8).map((m) => ({
                    model: m.model.length > 14 ? `${m.model.slice(0, 14)}…` : m.model,
                    yuan: Number((m.costFen / 100).toFixed(4))
                  }))}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <YAxis type="category" dataKey="model" width={100} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <Tooltip />
                  <Bar dataKey="yuan" name="费用(元)" fill="#4f6ef7" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 2: 用户维度 */}
      {tab === 'user' && (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5 dark:border-zinc-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">用户消耗排行榜（Top 15）</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-3">用户</th>
                  <th className="px-4 py-3">等级</th>
                  <th className="px-4 py-3 text-right">总调用</th>
                  <th className="px-4 py-3 text-right">总 Tokens</th>
                  <th className="px-4 py-3 text-right">生图 / 视频</th>
                  <th className="px-4 py-3 text-right">估算消耗金额</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {(overviewQuery.data?.topUsers || []).map((u, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-zinc-100">{u.userName}</div>
                      <div className="font-mono text-[10px] text-slate-400">{u.phone || u.userId?.slice(0, 8) || '匿名'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.accountTier === 'vip' ? 'vip' : 'neutral'}>
                        {u.accountTier === 'vip' ? 'VIP' : 'Free'}
                      </Badge>
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right">{u.calls}</td>
                    <td className="tabular-nums px-4 py-3 text-right">{formatTokens(u.tokens)}</td>
                    <td className="tabular-nums px-4 py-3 text-right text-slate-500">
                      {u.images} 图 / {u.videoSeconds.toFixed(1)}s
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900 dark:text-zinc-100">
                      {formatFenToYuan(u.costFen)}
                    </td>
                  </tr>
                ))}
                {(overviewQuery.data?.topUsers || []).length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">暂无用户维度消耗数据</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Tab 3: 灵泉上游对账与模型定价 */}
      {tab === 'upstream' && (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  灵泉上游快照对账（may.lk888.ai/api/rankings）
                </h2>
                <p className="text-[11px] text-slate-400">
                  最近同步：{formatDateTime(s?.lastSyncedAt)}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-2.5">统计日期</th>
                    <th className="px-4 py-2.5">模型</th>
                    <th className="px-4 py-2.5 text-right">上游次数</th>
                    <th className="px-4 py-2.5 text-right">上游 Tokens</th>
                    <th className="px-4 py-2.5 text-right">上游实扣金额</th>
                    <th className="px-4 py-2.5 text-right">本地估算金额</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(upstreamQuery.data?.items || []).map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5">{String(r.statDate).slice(0, 10)}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{r.model}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right">{r.requestCount}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right">{formatTokens(r.totalTokens)}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold">{formatFenToYuan(r.upstreamSpendFen)}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right text-slate-500">{formatFenToYuan(r.localEstimatedFen)}</td>
                    </tr>
                  ))}
                  {(upstreamQuery.data?.items || []).length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">尚未同步上游记录，点击右上角「同步灵泉上游账单」即可拉取</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <PricingTable items={pricingQuery.data?.items || []} onSaved={() => queryClient.invalidateQueries({ queryKey: ['admin-ai-pricing'] })} />
        </div>
      )}

      {/* Tab 4: 原始日志 */}
      {tab === 'logs' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-3">时间</th>
                  <th className="px-4 py-3">用户</th>
                  <th className="px-4 py-3">产品功能</th>
                  <th className="px-4 py-3">模型</th>
                  <th className="px-4 py-3 text-right">Tokens / 媒体</th>
                  <th className="px-4 py-3 text-right">估算费用</th>
                  <th className="px-4 py-3">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {(logsQuery.data?.items || []).map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(log.createdAt)}</td>
                    <td className="px-4 py-2.5 font-medium">{log.userName}</td>
                    <td className="px-4 py-2.5">{FEATURE_LABELS[log.productFeature] || log.productFeature}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{log.model}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right">
                      {log.totalTokens > 0 ? `${formatTokens(log.totalTokens)} tok` : log.imageCount > 0 ? `${log.imageCount} 图` : `${log.videoSeconds}s`}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-medium">{formatFenToYuan(log.estimatedCostFen, 4)}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant={log.status === 'succeeded' ? 'success' : 'danger'}>{log.status}</Badge>
                    </td>
                  </tr>
                ))}
                {(logsQuery.data?.items || []).length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-400">暂无 AI 调用流水</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function PricingTable({ items, onSaved }: { items: any[]; onSaved: () => void }) {
  const [editing, setEditing] = useState<any | null>(null);
  const saveMutation = useMutation({
    mutationFn: (payload: any) => adminFetch('/ai/pricing', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setEditing(null);
      onSaved();
    }
  });

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">本地模型计费单价表（人民币分）</h2>
        <span className="text-[11px] text-slate-400">修改后实时生效，用于本地单用户/单产品精细估算</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
            <tr>
              <th className="px-4 py-2.5">模型 ID / 名称</th>
              <th className="px-4 py-2.5">计费口径</th>
              <th className="px-4 py-2.5 text-right">输入/1M(分)</th>
              <th className="px-4 py-2.5 text-right">输出/1M(分)</th>
              <th className="px-4 py-2.5 text-right">按次/张/秒(分)</th>
              <th className="px-4 py-2.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
            {items.map((item) => {
              const isEdit = editing?.model === item.model;
              return (
                <tr key={item.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-mono text-[11px] font-medium">{item.model}</div>
                    <div className="text-[10px] text-slate-400">{item.displayName}</div>
                  </td>
                  <td className="px-4 py-2.5"><Badge variant="neutral">{item.billingMode}</Badge></td>
                  <td className="tabular-nums px-4 py-2.5 text-right">
                    {isEdit ? (
                      <Input
                        type="number"
                        className="ml-auto h-7 w-24 text-right"
                        value={editing.inputPricePer1m}
                        onChange={(e) => setEditing({ ...editing, inputPricePer1m: Number(e.target.value) })}
                      />
                    ) : item.inputPricePer1m}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right">
                    {isEdit ? (
                      <Input
                        type="number"
                        className="ml-auto h-7 w-24 text-right"
                        value={editing.outputPricePer1m}
                        onChange={(e) => setEditing({ ...editing, outputPricePer1m: Number(e.target.value) })}
                      />
                    ) : item.outputPricePer1m}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right">
                    {isEdit ? (
                      <Input
                        type="number"
                        className="ml-auto h-7 w-24 text-right"
                        value={editing.unitPriceFen}
                        onChange={(e) => setEditing({ ...editing, unitPriceFen: Number(e.target.value) })}
                      />
                    ) : item.unitPriceFen}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {isEdit ? (
                      <Button size="sm" variant="primary" onClick={() => saveMutation.mutate(editing)}>
                        <Save className="h-3 w-3" /> 保存
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setEditing({ ...item })}>调价</Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
