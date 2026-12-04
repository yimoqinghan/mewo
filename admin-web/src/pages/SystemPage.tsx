import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Settings2, ReceiptText, MessageSquareText, Shield, Save, Download, Plus, CheckCircle2
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Badge, Button, Card, Input, Select, Sheet, Switch } from '../components/ui';

type FieldDef =
  | { name: string; label: string; help?: string; type: 'boolean' }
  | { name: string; label: string; help?: string; type: 'number'; unit?: string; min?: number }
  | { name: string; label: string; help?: string; type: 'text'; placeholder?: string }
  | { name: string; label: string; help?: string; type: 'select'; options: Array<{ value: string; label: string }> };

const CONFIG_SCHEMAS: Record<string, { title: string; fields: FieldDef[] }> = {
  'quota.defaults': {
    title: '免费用户默认每日额度',
    fields: [
      { name: 'imageDailyFreeLimit', label: '每日免费生图次数', help: '普通用户每天可免费生成图片/贴纸的次数', type: 'number', unit: '次/天', min: 0 },
      { name: 'chatDailyFreeLimit', label: '每日免费聊天次数', help: '普通用户每天可与猫咪对话的轮次', type: 'number', unit: '次/天', min: 0 },
      { name: 'fortuneDailyFreeLimit', label: '每日喵老仙解签次数', help: '每天可免费求签解卦的上限', type: 'number', unit: '次/天', min: 0 }
    ]
  },
  'client.feature_flags': {
    title: '客户端全局开关与公告',
    fields: [
      { name: 'announcementBanner', label: '顶部公告横幅', help: '留空则不展示，填写后在小程序首页顶部提示', type: 'text', placeholder: '例如：今晚 23:00 例行升级维护 10 分钟' },
      { name: 'enableVideoCreation', label: '开放 AI 短视频创作', help: '关闭后前端隐藏短视频生成入口', type: 'boolean' },
      { name: 'enableCatTranslatorRealAi', label: '启用真实多模态猫咪翻译', help: '开启后切换为真实 AI 模型解读（产生模型费用）', type: 'boolean' },
      { name: 'reviewSafeMode', label: '小程序提审安全模式', help: '微信/抖音审核期间隐藏敏感或内测玩法', type: 'boolean' },
      { name: 'maintenanceMode', label: '全局维护模式', help: '开启后拦截非管理员写入请求并提示维护中', type: 'boolean' }
    ]
  },
  'ai.budget_guard': {
    title: 'AI 成本预算预警与降级',
    fields: [
      { name: 'dailyBudgetYuan', label: '全站每日预算告警线', help: '单日估算 AI 费用超过该值时驾驶舱高亮预警', type: 'number', unit: '元/天', min: 1 },
      { name: 'singleUserDailyAlertYuan', label: '单用户日消耗异常线', help: '单用户单日费用超标时标红提示防刷', type: 'number', unit: '元/天', min: 1 },
      { name: 'autoDowngradeOnBurst', label: '异常高频自动降级模型', help: '触发单用户异常阈值时自动切换为低成本 Flash 模型', type: 'boolean' },
      {
        name: 'fallbackChatModel',
        label: '降级兜底聊天模型',
        help: '触发自动降级或主模型抖动时优先路由的目标模型',
        type: 'select',
        options: [
          { value: 'deepseek-v4.1-flash', label: 'DS-V4.1-Flash（极低成本）' },
          { value: 'hy4-flash', label: '混元 4 Flash（极低成本）' },
          { value: 'kimi-k3', label: 'Kimi K3（均衡）' },
          { value: 'tt-6-luna', label: '混元 4（均衡）' },
          { value: 'qwen4-max', label: '千问 4 Max（高质量）' }
        ]
      }
    ]
  },
  'cat.birthday': {
    title: '猫咪生日提醒与礼金配置',
    fields: [
      { name: 'enabled', label: '启用猫咪生日祝福与礼金', help: '开启后，猫咪生日前倒计时及生日当天在小程序首页弹出年度特刊仪式', type: 'boolean' },
      { name: 'countdownDays', label: '倒计时提前提醒天数', help: '距离猫咪生日多少天内展示首页倒计时提醒胶囊（默认 7 天）', type: 'number', unit: '天', min: 1 },
      { name: 'rewardCoins', label: '生日礼金赠送喵币', help: '猫咪生日当天启封礼盒后赠送给用户的喵币数（默认 100 喵币，每只猫每年限领 1 次）', type: 'number', unit: '喵币', min: 0 }
    ]
  }
};

function ConfigFormCard({
  cfg,
  onSave,
  saving
}: {
  cfg: { key: string; description: string; value: Record<string, any>; updatedByName: string; updatedAt: string | null };
  onSave: (value: Record<string, any>) => void;
  saving: boolean;
}) {
  const [draft, setDraft] = useState<Record<string, any>>(() => ({ ...(cfg.value || {}) }));
  const [dirty, setDirty] = useState(false);

  const schema = CONFIG_SCHEMAS[cfg.key];
  const fields: FieldDef[] = schema
    ? schema.fields
    : Object.entries(draft).map(([k, v]) => {
        if (typeof v === 'boolean') return { name: k, label: k, type: 'boolean' as const };
        if (typeof v === 'number') return { name: k, label: k, type: 'number' as const };
        return { name: k, label: k, type: 'text' as const };
      });

  function updateField(name: string, val: any) {
    setDraft((prev) => ({ ...prev, [name]: val }));
    setDirty(true);
  }

  return (
    <Card className="flex flex-col justify-between p-5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              {schema?.title || cfg.key}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">{cfg.description}</p>
          </div>
          <Badge variant="neutral">{cfg.updatedByName}</Badge>
        </div>

        <div className="mt-4 space-y-3.5">
          {fields.map((f) => {
            const val = draft[f.name];
            if (f.type === 'boolean') {
              return (
                <div
                  key={f.name}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-900/50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">{f.label}</div>
                    {f.help && <div className="mt-0.5 text-[11px] text-slate-400">{f.help}</div>}
                  </div>
                  <Switch checked={Boolean(val)} onChange={(v) => updateField(f.name, v)} />
                </div>
              );
            }
            if (f.type === 'number') {
              return (
                <div key={f.name}>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700 dark:text-zinc-300">{f.label}</label>
                    {f.unit && <span className="text-[11px] text-slate-400">{f.unit}</span>}
                  </div>
                  <Input
                    type="number"
                    min={f.min ?? 0}
                    value={val ?? 0}
                    onChange={(e) => updateField(f.name, Number(e.target.value))}
                  />
                  {f.help && <div className="mt-1 text-[11px] text-slate-400">{f.help}</div>}
                </div>
              );
            }
            if (f.type === 'select') {
              return (
                <div key={f.name}>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">{f.label}</label>
                  <Select
                    className="w-full"
                    value={String(val ?? f.options[0]?.value ?? '')}
                    onChange={(e) => updateField(f.name, e.target.value)}
                  >
                    {f.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </Select>
                  {f.help && <div className="mt-1 text-[11px] text-slate-400">{f.help}</div>}
                </div>
              );
            }
            return (
              <div key={f.name}>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-zinc-300">{f.label}</label>
                <Input
                  value={String(val ?? '')}
                  placeholder={f.placeholder}
                  onChange={(e) => updateField(f.name, e.target.value)}
                />
                {f.help && <div className="mt-1 text-[11px] text-slate-400">{f.help}</div>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5 text-[11px] text-slate-400 dark:border-zinc-800">
        <span>更新：{formatDateTime(cfg.updatedAt)}</span>
        <Button
          size="sm"
          variant={dirty ? 'primary' : 'secondary'}
          disabled={saving}
          onClick={() => {
            onSave(draft);
            setDirty(false);
          }}
        >
          <Save className="h-3.5 w-3.5" />
          {dirty ? '保存变更' : '已同步'}
        </Button>
      </div>
    </Card>
  );
}

export function SystemPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'configs' | 'ledger' | 'feedbacks' | 'admins'>('configs');
  const [toast, setToast] = useState('');

  // 1. 动态配置
  const configsQuery = useQuery({
    queryKey: ['admin-configs'],
    enabled: tab === 'configs',
    queryFn: () => adminFetch<{ items: any[] }>('/system/configs')
  });
  const saveConfigMutation = useMutation({
    mutationFn: ({ key, value, description }: { key: string; value: any; description: string }) =>
      adminFetch(`/system/configs/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ value, description })
      }),
    onSuccess: () => {
      setToast('系统配置已保存并写入审计日志');
      queryClient.invalidateQueries({ queryKey: ['admin-configs'] });
    },
    onError: (err: any) => setToast(`保存失败：${err.message}`)
  });

  // 2. 全局流水
  const [ledgerQ, setLedgerQ] = useState('');
  const ledgerQuery = useQuery({
    queryKey: ['admin-ledger', ledgerQ],
    enabled: tab === 'ledger',
    queryFn: () => {
      const p = new URLSearchParams({ pageSize: '50' });
      if (ledgerQ.trim()) p.set('q', ledgerQ.trim());
      return adminFetch<{ total: number; items: any[] }>(`/system/ledger?${p.toString()}`);
    }
  });

  function exportLedgerCsv() {
    const rows = ledgerQuery.data?.items || [];
    const header = ['时间', '用户', '手机号', '等级', '变动值', '原因', '变动后余额'];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [
          formatDateTime(r.createdAt),
          `"${(r.userName || '').replace(/"/g, '""')}"`,
          r.userPhone || '',
          r.accountTier,
          r.delta,
          `"${(r.reason || '').replace(/"/g, '""')}"`,
          r.balanceAfter ?? ''
        ].join(',')
      )
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yanmiao-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // 3. 反馈工单
  const [fbStatus, setFbStatus] = useState('all');
  const feedbacksQuery = useQuery({
    queryKey: ['admin-feedbacks', fbStatus],
    enabled: tab === 'feedbacks',
    queryFn: () => adminFetch<{ items: any[] }>(`/system/feedbacks?status=${fbStatus}`)
  });
  const [replyingFb, setReplyingFb] = useState<any | null>(null);
  const [fbReplyText, setFbReplyText] = useState('');
  const [fbNextStatus, setFbNextStatus] = useState('resolved');
  const handleFbMutation = useMutation({
    mutationFn: () =>
      adminFetch(`/system/feedbacks/${replyingFb.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: fbNextStatus, reply: fbReplyText })
      }),
    onSuccess: () => {
      setToast('工单状态与回复已更新');
      setReplyingFb(null);
      queryClient.invalidateQueries({ queryKey: ['admin-feedbacks'] });
    }
  });

  // 4. 管理员 RBAC
  const adminsQuery = useQuery({
    queryKey: ['admin-accounts'],
    enabled: tab === 'admins',
    queryFn: () => adminFetch<{ items: any[] }>('/system/admins')
  });
  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [newAdmin, setNewAdmin] = useState({ username: '', displayName: '', email: '', password: '', roleCode: 'operator' });
  const createAdminMutation = useMutation({
    mutationFn: () => adminFetch('/system/admins', { method: 'POST', body: JSON.stringify(newAdmin) }),
    onSuccess: () => {
      setToast('新管理员账号已创建');
      setCreateAdminOpen(false);
      setNewAdmin({ username: '', displayName: '', email: '', password: '', roleCode: 'operator' });
      queryClient.invalidateQueries({ queryKey: ['admin-accounts'] });
    },
    onError: (err: any) => setToast(`创建失败：${err.message}`)
  });
  const toggleAdminMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      adminFetch(`/system/admins/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-accounts'] }),
    onError: (err: any) => setToast(err.message)
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            全局配置与权限安全
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            可视化配置小程序全局开关、每日免费额度、额度与喵币流水对账、意见反馈及管理员权限
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs dark:bg-zinc-900">
          {[
            { id: 'configs', label: '全局配置表单', icon: Settings2 },
            { id: 'ledger', label: '额度与喵币流水', icon: ReceiptText },
            { id: 'feedbacks', label: '意见反馈', icon: MessageSquareText },
            { id: 'admins', label: '管理员权限', icon: Shield }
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

      {/* Tab 1: 动态配置（结构化可视化表单） */}
      {tab === 'configs' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {(configsQuery.data?.items || []).map((cfg) => (
            <ConfigFormCard
              key={`${cfg.key}-${cfg.updatedAt || 'default'}`}
              cfg={cfg}
              saving={saveConfigMutation.isPending}
              onSave={(value) => saveConfigMutation.mutate({ key: cfg.key, value, description: cfg.description })}
            />
          ))}
        </div>
      )}

      {/* Tab 2: 额度流水对账 */}
      {tab === 'ledger' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Input
              value={ledgerQ}
              onChange={(e) => setLedgerQ(e.target.value)}
              placeholder="按用户昵称、手机号或流水原因筛选..."
              className="max-w-xs"
            />
            <Button size="sm" variant="primary" onClick={exportLedgerCsv}>
              <Download className="h-3.5 w-3.5" /> 导出 CSV 对账单
            </Button>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">时间</th>
                    <th className="px-4 py-3">用户</th>
                    <th className="px-4 py-3">等级</th>
                    <th className="px-4 py-3">变动原因</th>
                    <th className="px-4 py-3 text-right">变动值</th>
                    <th className="px-4 py-3 text-right">变动后计数/余额</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(ledgerQuery.data?.items || []).map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2.5 text-slate-500">{formatDateTime(row.createdAt)}</td>
                      <td className="px-4 py-2.5 font-medium">{row.userName}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={row.accountTier === 'vip' ? 'vip' : 'neutral'}>{row.accountTier}</Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{row.reason}</td>
                      <td className={`tabular-nums px-4 py-2.5 text-right font-semibold ${row.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {row.delta >= 0 ? `+${row.delta}` : row.delta}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right text-slate-500">{row.balanceAfter ?? '—'}</td>
                    </tr>
                  ))}
                  {(ledgerQuery.data?.items || []).length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">暂无额度流水记录</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 3: 用户反馈工单 */}
      {tab === 'feedbacks' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Select value={fbStatus} onChange={(e) => setFbStatus(e.target.value)}>
              <option value="all">全部工单状态</option>
              <option value="open">待处理 (open)</option>
              <option value="in_progress">处理中 (in_progress)</option>
              <option value="resolved">已解决 (resolved)</option>
              <option value="closed">已关闭 (closed)</option>
            </Select>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">提交时间 / 用户</th>
                    <th className="px-4 py-3">分类</th>
                    <th className="px-4 py-3">反馈内容</th>
                    <th className="px-4 py-3">状态</th>
                    <th className="px-4 py-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(feedbacksQuery.data?.items || []).map((f) => (
                    <tr key={f.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium">{f.userName}</div>
                        <div className="text-[11px] text-slate-400">{formatDateTime(f.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3"><Badge variant="neutral">{f.category}</Badge></td>
                      <td className="max-w-md px-4 py-3">
                        <div className="text-slate-800 dark:text-zinc-200">{f.content}</div>
                        {f.reply && <div className="mt-1 text-[11px] text-indigo-600 dark:text-indigo-400">回复：{f.reply}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={f.status === 'resolved' ? 'success' : f.status === 'open' ? 'warning' : 'neutral'}>
                          {f.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setReplyingFb(f);
                            setFbReplyText(f.reply || '');
                            setFbNextStatus(f.status === 'open' ? 'resolved' : f.status);
                          }}
                        >
                          处理回复
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {(feedbacksQuery.data?.items || []).length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-12 text-center text-slate-400">暂无用户反馈工单</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 4: 管理员 RBAC */}
      {tab === 'admins' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" variant="primary" onClick={() => setCreateAdminOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> 新增管理员
            </Button>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">管理员</th>
                    <th className="px-4 py-3">角色</th>
                    <th className="px-4 py-3">状态</th>
                    <th className="px-4 py-3">最近登录</th>
                    <th className="px-4 py-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(adminsQuery.data?.items || []).map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-zinc-100">{a.displayName}</div>
                        <div className="font-mono text-[11px] text-slate-400">{a.username} {a.email ? `· ${a.email}` : ''}</div>
                      </td>
                      <td className="px-4 py-3"><Badge variant={a.roleCode === 'super_admin' ? 'vip' : 'brand'}>{a.roleCode}</Badge></td>
                      <td className="px-4 py-3">
                        <Badge variant={a.status === 'active' ? 'success' : 'danger'}>{a.status === 'active' ? '正常' : '已停用'}</Badge>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{formatDateTime(a.lastLoginAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => toggleAdminMutation.mutate({ id: a.id, status: a.status === 'active' ? 'disabled' : 'active' })}
                        >
                          {a.status === 'active' ? '停用' : '启用'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* 回复工单抽屉 */}
      {replyingFb && (
        <Sheet open onClose={() => setReplyingFb(null)} title="处理用户反馈工单" widthClass="max-w-md">
          <div className="space-y-4">
            <Card className="p-3 text-xs text-slate-700 dark:text-zinc-300">{replyingFb.content}</Card>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">工单状态</label>
              <Select className="w-full" value={fbNextStatus} onChange={(e) => setFbNextStatus(e.target.value)}>
                <option value="open">待处理</option>
                <option value="in_progress">处理中</option>
                <option value="resolved">已解决</option>
                <option value="closed">已关闭</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">处理回复</label>
              <textarea
                rows={4}
                value={fbReplyText}
                onChange={(e) => setFbReplyText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
              />
            </div>
            <Button variant="primary" onClick={() => handleFbMutation.mutate()}>保存处理结果</Button>
          </div>
        </Sheet>
      )}

      {/* 新增管理员抽屉 */}
      {createAdminOpen && (
        <Sheet open onClose={() => setCreateAdminOpen(false)} title="新增后台管理员" widthClass="max-w-md">
          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium">登录用户名</label>
              <Input value={newAdmin.username} onChange={(e) => setNewAdmin({ ...newAdmin, username: e.target.value })} placeholder="如 ops_alice" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">显示名称</label>
              <Input value={newAdmin.displayName} onChange={(e) => setNewAdmin({ ...newAdmin, displayName: e.target.value })} placeholder="如 运营小美" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">初始密码（至少 6 位）</label>
              <Input type="password" value={newAdmin.password} onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">RBAC 角色</label>
              <Select className="w-full" value={newAdmin.roleCode} onChange={(e) => setNewAdmin({ ...newAdmin, roleCode: e.target.value })}>
                <option value="operator">产品运营 (operator)</option>
                <option value="moderator">内容审核 (moderator)</option>
                <option value="support">客服专员 (support)</option>
                <option value="finance">财务对账 (finance)</option>
                <option value="super_admin">超级管理员 (super_admin)</option>
              </Select>
            </div>
            <Button variant="primary" onClick={() => createAdminMutation.mutate()} disabled={createAdminMutation.isPending}>
              创建管理员
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
