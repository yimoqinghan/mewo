import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Package, Activity, ShieldCheck, RefreshCw, RotateCcw, XCircle, Save, Edit3, Plus
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Badge, Button, Card, Input, Select, Sheet, Switch } from '../components/ui';

export function ProductsJobsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'templates' | 'jobs' | 'audit'>('templates');
  const [jobStatus, setJobStatus] = useState('all');
  const [editingTpl, setEditingTpl] = useState<any | null>(null);

  const templatesQuery = useQuery({
    queryKey: ['admin-templates'],
    enabled: tab === 'templates',
    queryFn: () => adminFetch<{ items: any[] }>('/products/templates')
  });

  const jobsQuery = useQuery({
    queryKey: ['admin-jobs', jobStatus],
    enabled: tab === 'jobs',
    refetchInterval: tab === 'jobs' ? 5000 : false,
    queryFn: () => adminFetch<{ total: number; items: any[] }>(`/products/jobs?status=${jobStatus}&pageSize=40`)
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit'],
    enabled: tab === 'audit',
    queryFn: () => adminFetch<{ total: number; items: any[] }>('/products/audit-logs?pageSize=50')
  });

  const saveTemplate = useMutation({
    mutationFn: (tpl: any) =>
      adminFetch(`/products/templates/${encodeURIComponent(tpl.key)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: tpl.name,
          category: tpl.category,
          description: tpl.description,
          creditsCost: Number(tpl.creditsCost),
          enabled: Boolean(tpl.enabled),
          sortOrder: Number(tpl.sortOrder),
          config: tpl.config
        })
      }),
    onSuccess: () => {
      setEditingTpl(null);
      queryClient.invalidateQueries({ queryKey: ['admin-templates'] });
    }
  });

  const retryJob = useMutation({
    mutationFn: (id: string) => adminFetch(`/products/jobs/${id}/retry`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-jobs'] })
  });

  const cancelJob = useMutation({
    mutationFn: (id: string) => adminFetch(`/products/jobs/${id}/cancel`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-jobs'] })
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            喵创作工坊与运维
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            管理「喵创作」生图/贴纸/短视频模板、实时运维异步生成队列，并回溯操作审计日志
          </p>
        </div>

        <div className="flex rounded-xl bg-slate-100 p-1 text-xs dark:bg-zinc-900">
          {[
            { id: 'templates', label: '喵创作模板', icon: Package },
            { id: 'jobs', label: '生成任务队列', icon: Activity },
            { id: 'audit', label: '操作审计日志', icon: ShieldCheck }
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as any)}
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

      {/* 创作模板 */}
      {tab === 'templates' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                setEditingTpl({
                  isNew: true,
                  key: '',
                  name: '',
                  category: 'image',
                  description: '',
                  creditsCost: 1,
                  sortOrder: 100,
                  enabled: true,
                  config: {},
                  configText: '{}'
                })
              }
            >
              <Plus className="h-3.5 w-3.5" /> 新建创作模板
            </Button>
          </div>
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-3">模板名称 / Key</th>
                  <th className="px-4 py-3">分类</th>
                  <th className="px-4 py-3 text-right">消耗额度</th>
                  <th className="px-4 py-3 text-right">排序</th>
                  <th className="px-4 py-3 text-right">累计作品</th>
                  <th className="px-4 py-3">状态</th>
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {(templatesQuery.data?.items || []).map((t) => (
                  <tr key={t.key} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-zinc-100">{t.name}</div>
                      <div className="font-mono text-[10px] text-slate-400">{t.key}</div>
                    </td>
                    <td className="px-4 py-3"><Badge variant="neutral">{t.category}</Badge></td>
                    <td className="tabular-nums px-4 py-3 text-right">{t.creditsCost}</td>
                    <td className="tabular-nums px-4 py-3 text-right">{t.sortOrder}</td>
                    <td className="tabular-nums px-4 py-3 text-right font-medium">{t.workCount}</td>
                    <td className="px-4 py-3">
                      <Badge variant={t.enabled ? 'success' : 'neutral'}>{t.enabled ? '已上架' : '已下架'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEditingTpl({
                            ...t,
                            isNew: false,
                            configText: JSON.stringify(t.config || {}, null, 2)
                          })
                        }
                      >
                        <Edit3 className="h-3.5 w-3.5" /> 编辑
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

      {/* AI 任务队列 */}
      {tab === 'jobs' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Select value={jobStatus} onChange={(e) => setJobStatus(e.target.value)}>
              <option value="all">全部状态</option>
              <option value="queued">排队中 (queued)</option>
              <option value="running">生成中 (running)</option>
              <option value="succeeded">已完成 (succeeded)</option>
              <option value="failed">失败 (failed)</option>
              <option value="canceled">已取消 (canceled)</option>
            </Select>
            <Button size="sm" onClick={() => jobsQuery.refetch()}>
              <RefreshCw className={`h-3.5 w-3.5 ${jobsQuery.isFetching ? 'animate-spin' : ''}`} />
              每 5 秒自动刷新
            </Button>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">任务 ID / 模板</th>
                    <th className="px-4 py-3">用户</th>
                    <th className="px-4 py-3">状态 / 进度</th>
                    <th className="px-4 py-3">重试 / 错误信息</th>
                    <th className="px-4 py-3">创建时间</th>
                    <th className="px-4 py-3 text-right">干预</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(jobsQuery.data?.items || []).map((j) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-zinc-100">{j.templateKey}</div>
                        <div className="font-mono text-[10px] text-slate-400">{j.id.slice(0, 12)}…</div>
                      </td>
                      <td className="px-4 py-2.5">{j.userName}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={j.status === 'succeeded' ? 'success' : j.status === 'failed' ? 'danger' : j.status === 'running' ? 'brand' : 'warning'}>
                          {j.status} ({j.progress}%)
                        </Badge>
                      </td>
                      <td className="max-w-[260px] px-4 py-2.5 text-[11px] text-slate-500">
                        <div className="truncate">{j.errorMessage || `尝试 ${j.attempt}/${j.maxAttempts}`}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">{formatDateTime(j.createdAt)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          {['failed', 'canceled', 'expired'].includes(j.status) && (
                            <Button size="sm" variant="secondary" onClick={() => retryJob.mutate(j.id)}>
                              <RotateCcw className="h-3 w-3" /> 重试
                            </Button>
                          )}
                          {['queued', 'running'].includes(j.status) && (
                            <Button size="sm" variant="danger" onClick={() => cancelJob.mutate(j.id)}>
                              <XCircle className="h-3 w-3" /> 强退退款
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* 审计日志 */}
      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-3">操作时间</th>
                  <th className="px-4 py-3">操作人</th>
                  <th className="px-4 py-3">动作</th>
                  <th className="px-4 py-3">目标对象</th>
                  <th className="px-4 py-3">原因 / IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {(auditQuery.data?.items || []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(a.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{a.admin_name || 'system'}</td>
                    <td className="px-4 py-2.5"><Badge variant="brand">{a.action}</Badge></td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{a.target_type} / {a.target_id?.slice(0, 12) || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{a.reason || '—'} · <span className="font-mono text-[10px]">{a.ip || ''}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 模板编辑抽屉 */}
      {editingTpl && (
        <Sheet
          open
          onClose={() => setEditingTpl(null)}
          title={editingTpl.isNew ? '新建创作模板' : `编辑创作模板 · ${editingTpl.name}`}
          subtitle={editingTpl.isNew ? '配置唯一 Key 与 Prompt 参数' : `Key: ${editingTpl.key}`}
          widthClass="max-w-lg"
        >
          <div className="space-y-4">
            {editingTpl.isNew && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">模板唯一 Key（英文/短横线）</label>
                <Input
                  value={editingTpl.key}
                  onChange={(e) => setEditingTpl({ ...editingTpl, key: e.target.value })}
                  placeholder="如 cyberpunk-cat"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">模板名称</label>
              <Input value={editingTpl.name} onChange={(e) => setEditingTpl({ ...editingTpl, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">分类</label>
                <Input value={editingTpl.category} onChange={(e) => setEditingTpl({ ...editingTpl, category: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">消耗额度</label>
                <Input type="number" value={editingTpl.creditsCost} onChange={(e) => setEditingTpl({ ...editingTpl, creditsCost: Number(e.target.value) })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">排序权重</label>
                <Input type="number" value={editingTpl.sortOrder} onChange={(e) => setEditingTpl({ ...editingTpl, sortOrder: Number(e.target.value) })} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">模板描述</label>
              <Input value={editingTpl.description} onChange={(e) => setEditingTpl({ ...editingTpl, description: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">提示词骨架（Prompt）</label>
              <textarea
                rows={4}
                value={editingTpl.config?.prompt ?? editingTpl.config?.promptTemplate ?? ''}
                onChange={(e) =>
                  setEditingTpl({
                    ...editingTpl,
                    config: { ...(editingTpl.config || {}), prompt: e.target.value }
                  })
                }
                placeholder="输入该模板的画面风格与核心创意提示词..."
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">默认画幅比例</label>
                <Select
                  className="w-full"
                  value={editingTpl.config?.aspectRatio || '1:1'}
                  onChange={(e) =>
                    setEditingTpl({
                      ...editingTpl,
                      config: { ...(editingTpl.config || {}), aspectRatio: e.target.value }
                    })
                  }
                >
                  <option value="1:1">1:1（正方）</option>
                  <option value="3:4">3:4（竖版海报）</option>
                  <option value="4:3">4:3（横版画幅）</option>
                  <option value="9:16">9:16（手机壁纸/竖屏）</option>
                  <option value="16:9">16:9（宽屏）</option>
                  <option value="auto">自动适配</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">默认生图质量</label>
                <Select
                  className="w-full"
                  value={editingTpl.config?.quality || 'medium'}
                  onChange={(e) =>
                    setEditingTpl({
                      ...editingTpl,
                      config: { ...(editingTpl.config || {}), quality: e.target.value }
                    })
                  }
                >
                  <option value="auto">自动</option>
                  <option value="low">轻量快速</option>
                  <option value="medium">标准清晰</option>
                  <option value="high">高清精绘</option>
                </Select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">负向提示词（不希望出现的元素）</label>
              <Input
                value={editingTpl.config?.negativePrompt || ''}
                onChange={(e) =>
                  setEditingTpl({
                    ...editingTpl,
                    config: { ...(editingTpl.config || {}), negativePrompt: e.target.value }
                  })
                }
                placeholder="如：模糊、多余肢体、水印文字"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
              <div>
                <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">自动透明背景抠图</div>
                <div className="text-[11px] text-slate-400">开启后生成结果自动去除白底（适合贴纸/立绘）</div>
              </div>
              <Switch
                checked={Boolean(editingTpl.config?.transparentBackground)}
                onChange={(v) =>
                  setEditingTpl({
                    ...editingTpl,
                    config: { ...(editingTpl.config || {}), transparentBackground: v }
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
              <div>
                <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">启用上架</div>
                <div className="text-[11px] text-slate-400">开启后客户端模板列表立即展示</div>
              </div>
              <Switch
                checked={Boolean(editingTpl.enabled)}
                onChange={(v) => setEditingTpl({ ...editingTpl, enabled: v })}
              />
            </div>
            <Button
              variant="primary"
              onClick={() => {
                if (!editingTpl.key?.trim() || !editingTpl.name?.trim()) return;
                saveTemplate.mutate({ ...editingTpl, config: editingTpl.config || {} });
              }}
              disabled={saveTemplate.isPending}
            >
              <Save className="h-4 w-4" /> 保存模板
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
