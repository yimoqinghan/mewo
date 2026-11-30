import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Users, Crown, Flame, Coins, Gift, ArrowUpRight, Search, Save, CheckCircle2, Sparkles
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatDateTime, formatFenToYuan, formatTokens } from '../lib/format';
import { Badge, Button, Card, Input, Select, Switch } from '../components/ui';

interface GlobalUserRow {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  phone: string | null;
  status: 'active' | 'disabled';
  accountTier: 'free' | 'vip';
  vipExpiresAt: string | null;
  tags: string[];
  isMock?: boolean;
  catCount: number;
  workCount: number;
  aiCostFen: number;
  aiTokens: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export function GlobalUsersPage({ onInspectUser }: { onInspectUser: (userId: string) => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'ranking' | 'vip' | 'tasks'>('ranking');
  const [sortBy, setSortBy] = useState<'recent_active' | 'ai_cost' | 'works' | 'cats' | 'created_at'>('recent_active');
  const [q, setQ] = useState('');
  const [toast, setToast] = useState('');

  const usersQuery = useQuery({
    queryKey: ['admin-global-users', sortBy, q, tab],
    enabled: tab === 'ranking' || tab === 'vip',
    queryFn: () => {
      const p = new URLSearchParams({
        page: '1',
        pageSize: '50',
        sortBy: tab === 'vip' ? 'ai_cost' : sortBy
      });
      if (q.trim()) p.set('q', q.trim());
      if (tab === 'vip') p.set('accountTier', 'vip');
      return adminFetch<{ total: number; items: GlobalUserRow[] }>(`/users?${p.toString()}`);
    }
  });

  const configsQuery = useQuery({
    queryKey: ['admin-configs'],
    enabled: tab === 'tasks',
    queryFn: () => adminFetch<{ items: any[] }>('/system/configs')
  });

  const toggleVipMutation = useMutation({
    mutationFn: ({ id, nextTier }: { id: string; nextTier: 'vip' | 'free' }) =>
      adminFetch(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          accountTier: nextTier,
          vipExpiresAt: nextTier === 'vip' ? new Date(Date.now() + 30 * 86400_000).toISOString() : null,
          reason: nextTier === 'vip' ? '全局大盘快捷开通30天VIP' : '全局大盘取消VIP身份'
        })
      }),
    onSuccess: () => {
      setToast('VIP 身份状态已更新并记录审计日志');
      queryClient.invalidateQueries({ queryKey: ['admin-global-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    }
  });

  const rows = usersQuery.data?.items || [];
  const totalAiCostFen = rows.reduce((acc, r) => acc + r.aiCostFen, 0);
  const vipCount = rows.filter((r) => r.accountTier === 'vip').length;
  const activeCount = rows.filter((r) => Boolean(r.lastLoginAt)).length;
  const totalWorks = rows.reduce((acc, r) => acc + r.workCount, 0);

  const taskConfig = (configsQuery.data?.items || []).find((c) => c.key === 'growth.tasks');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            用户全局大盘
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            全局视角洞察所有铲屎官的活跃度、AI 消耗排名、VIP 会员体系与成长任务激励；点击任意用户直达 360° 视图
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs dark:bg-zinc-900">
          {[
            { id: 'ranking', label: '活跃度与消耗排行', icon: Flame },
            { id: 'vip', label: 'VIP 身份体系', icon: Crown },
            { id: 'tasks', label: '福利与任务系统', icon: Gift }
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => { setTab(item.id as any); setToast(''); }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                  tab === item.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {toast && (
        <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 4 个全局用户 KPI 卡片 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>真实用户 / 有登录活跃</span>
            <Users className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {usersQuery.data?.total ?? 0}
            <span className="ml-2 text-xs font-normal text-emerald-600 dark:text-emerald-400">
              活跃 {activeCount}
            </span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>VIP 身份用户</span>
            <Crown className="h-4 w-4 text-violet-500" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {vipCount}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>当前列表累计 AI 消耗</span>
            <Coins className="h-4 w-4 text-amber-500" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {formatFenToYuan(totalAiCostFen)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>用户累计发布喵作</span>
            <Sparkles className="h-4 w-4 text-sky-500" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {totalWorks}
          </div>
        </Card>
      </div>

      {/* Tab 1 & Tab 2: 排行榜 / VIP 身份 */}
      {(tab === 'ranking' || tab === 'vip') && (
        <div className="space-y-3">
          <Card className="p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="搜索用户昵称、手机号、标签..."
                  className="pl-9"
                />
              </div>
              {tab === 'ranking' && (
                <Select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
                  <option value="recent_active">按最近活跃度排序</option>
                  <option value="ai_cost">按 AI 消耗金额排行</option>
                  <option value="works">按发布喵作数量排行</option>
                  <option value="cats">按名下猫咪数量排行</option>
                  <option value="created_at">按最新注册时间排序</option>
                </Select>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">排名 / 铲屎官</th>
                    <th className="px-4 py-3">VIP 身份</th>
                    <th className="px-4 py-3">最近活跃</th>
                    <th className="px-4 py-3 text-right">猫咪 / 喵作</th>
                    <th className="px-4 py-3 text-right">累计 AI 消耗</th>
                    <th className="px-4 py-3 text-right">快捷操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {rows.map((u, idx) => (
                    <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="tabular-nums w-5 text-center font-mono text-[11px] font-semibold text-slate-400">
                            {idx + 1}
                          </span>
                          {u.avatarUrl ? (
                            <img src={u.avatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200 dark:ring-zinc-700" />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                              {(u.displayName || '喵').slice(0, 1)}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-slate-900 dark:text-zinc-100">{u.displayName}</span>
                              {u.isMock && <Badge variant="warning">测试Mock</Badge>}
                            </div>
                            <div className="text-[11px] text-slate-400">{u.phone || `${u.id.slice(0, 8)}…`}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {u.accountTier === 'vip' ? (
                          <div>
                            <Badge variant="vip"><Crown className="h-3 w-3" />VIP</Badge>
                            {u.vipExpiresAt && (
                              <div className="mt-0.5 text-[10px] text-slate-400">至 {u.vipExpiresAt.slice(0, 10)}</div>
                            )}
                          </div>
                        ) : (
                          <Badge variant="neutral">普通用户</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{formatDateTime(u.lastLoginAt || u.createdAt)}</td>
                      <td className="tabular-nums px-4 py-3 text-right">
                        {u.catCount} 猫 · {u.workCount} 喵作
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right">
                        <div className="font-semibold text-slate-900 dark:text-zinc-100">{formatFenToYuan(u.aiCostFen)}</div>
                        <div className="text-[10px] text-slate-400">{formatTokens(u.aiTokens)} tok</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              toggleVipMutation.mutate({
                                id: u.id,
                                nextTier: u.accountTier === 'vip' ? 'free' : 'vip'
                              })
                            }
                          >
                            {u.accountTier === 'vip' ? '降为普通' : '赠30天VIP'}
                          </Button>
                          <Button size="sm" variant="primary" onClick={() => onInspectUser(u.id)}>
                            360° 视图 <ArrowUpRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!usersQuery.isLoading && rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                        {tab === 'vip' ? '当前暂无 VIP 会员，可在「活跃度与消耗排行」中快捷赠送' : '暂无用户数据'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 3: 福利与任务系统配置表单 */}
      {tab === 'tasks' && (
        <TaskSystemConfigCard
          initialValue={taskConfig?.value}
          updatedAt={taskConfig?.updatedAt}
          onSaved={() => {
            setToast('福利与任务体系规则已保存并写入审计日志');
            queryClient.invalidateQueries({ queryKey: ['admin-configs'] });
          }}
        />
      )}
    </div>
  );
}

function TaskSystemConfigCard({
  initialValue,
  updatedAt,
  onSaved
}: {
  initialValue?: Record<string, any>;
  updatedAt?: string | null;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState({
    enableDailyCheckin: initialValue?.enableDailyCheckin ?? true,
    checkinRewardCoins: initialValue?.checkinRewardCoins ?? 10,
    firstCatProfileRewardCoins: initialValue?.firstCatProfileRewardCoins ?? 30,
    shareWorkRewardCoins: initialValue?.shareWorkRewardCoins ?? 15,
    inviteFriendRewardCredits: initialValue?.inviteFriendRewardCredits ?? 3,
    vipMonthlyPriceYuan: initialValue?.vipMonthlyPriceYuan ?? 19.9
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      adminFetch('/system/configs/growth.tasks', {
        method: 'PUT',
        body: JSON.stringify({
          value: draft,
          description: '福利页与每日任务体系（签到/建档/分享/邀请奖励配置）'
        })
      }),
    onSuccess: onSaved
  });

  return (
    <Card className="max-w-2xl space-y-4 p-6">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
          C 端福利页 & 每日任务奖励配置
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
          对应小程序「福利」页及赛博祈福喵币获取/消耗激励规则，实时生效
        </p>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div>
          <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">开启每日签到领喵币</div>
          <div className="text-[11px] text-slate-400">关闭后福利页隐藏每日签到任务卡片</div>
        </div>
        <Switch
          checked={Boolean(draft.enableDailyCheckin)}
          onChange={(v) => setDraft({ ...draft, enableDailyCheckin: v })}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">每日签到奖励（喵币）</label>
          <Input type="number" min={0} value={draft.checkinRewardCoins} onChange={(e) => setDraft({ ...draft, checkinRewardCoins: Number(e.target.value) })} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">首次创建喵档案奖励（喵币）</label>
          <Input type="number" min={0} value={draft.firstCatProfileRewardCoins} onChange={(e) => setDraft({ ...draft, firstCatProfileRewardCoins: Number(e.target.value) })} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">分享喵作/喵卡片奖励（喵币）</label>
          <Input type="number" min={0} value={draft.shareWorkRewardCoins} onChange={(e) => setDraft({ ...draft, shareWorkRewardCoins: Number(e.target.value) })} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">邀请好友奖励（生图次数）</label>
          <Input type="number" min={0} value={draft.inviteFriendRewardCredits} onChange={(e) => setDraft({ ...draft, inviteFriendRewardCredits: Number(e.target.value) })} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">VIP 月卡参考定价（元）</label>
          <Input type="number" step="0.1" min={0} value={draft.vipMonthlyPriceYuan} onChange={(e) => setDraft({ ...draft, vipMonthlyPriceYuan: Number(e.target.value) })} />
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-[11px] text-slate-400 dark:border-zinc-800">
        <span>最近更新：{formatDateTime(updatedAt)}</span>
        <Button variant="primary" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
          <Save className="h-4 w-4" /> 保存任务规则
        </Button>
      </div>
    </Card>
  );
}
