import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Star, LayoutGrid, List, CheckCircle2, XCircle, Trash2, RotateCcw,
  Film, Eye, Share2, Cat, Save, Sparkles
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Badge, Button, Card, Input, Select, Sheet } from '../components/ui';

interface WorkItem {
  id: string;
  userId: string;
  authorName: string;
  authorAvatar: string | null;
  authorPhone: string | null;
  templateKey: string;
  title: string;
  body: string;
  cats: Array<{ id: string; name: string }>;
  coverUrl: string | null;
  outputMime: string;
  visibility: 'public' | 'private' | 'unlisted';
  featured: boolean;
  moderationStatus: 'pending' | 'approved' | 'rejected';
  moderationNote: string;
  saved: boolean;
  deletedAt: string | null;
  createdAt: string;
}

interface ShareItem {
  id: string;
  shareCode: string;
  catId: string;
  catName: string;
  breed: string | null;
  coat: string | null;
  catAvatarUrl: string | null;
  ownerName: string;
  ownerPhone: string | null;
  status: 'active' | 'expired' | 'revoked';
  expiresAt: string;
  createdAt: string;
}

const MOD_BADGE: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  approved: { label: '已通过', variant: 'success' },
  pending: { label: '待审核', variant: 'warning' },
  rejected: { label: '已驳回', variant: 'danger' }
};

export function ContentPage({ initialUserId = '' }: { initialUserId?: string }) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<'works' | 'cats' | 'shares'>('works');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [q, setQ] = useState('');
  const [userIdFilter, setUserIdFilter] = useState(initialUserId);
  const [visibility, setVisibility] = useState('all');
  const [moderationStatus, setModerationStatus] = useState('all');
  const [featured, setFeatured] = useState('all');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [page, setPage] = useState(1);
  const [editingWork, setEditingWork] = useState<WorkItem | null>(null);

  const worksQuery = useQuery({
    queryKey: ['admin-works', q, userIdFilter, visibility, moderationStatus, featured, includeDeleted, page],
    enabled: section === 'works',
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(page),
        pageSize: '24',
        visibility,
        moderationStatus,
        featured,
        includeDeleted: String(includeDeleted)
      });
      if (q.trim()) p.set('q', q.trim());
      if (userIdFilter.trim()) p.set('userId', userIdFilter.trim());
      return adminFetch<{ total: number; items: WorkItem[] }>(`/content/works?${p.toString()}`);
    }
  });

  const sharesQuery = useQuery({
    queryKey: ['admin-shares', q, page],
    enabled: section === 'shares',
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (q.trim()) p.set('q', q.trim());
      return adminFetch<{ total: number; items: ShareItem[] }>(`/content/shares?${p.toString()}`);
    }
  });

  const catsQuery = useQuery({
    queryKey: ['admin-cats-all', q, page],
    enabled: section === 'cats',
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (q.trim()) p.set('q', q.trim());
      return adminFetch<{ total: number; breedStats: Array<{ breed: string; cnt: number }>; items: any[] }>(`/content/cats?${p.toString()}`);
    }
  });

  const quickPatchWork = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, any> }) =>
      adminFetch(`/content/works/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-works'] })
  });

  const deleteWork = useMutation({
    mutationFn: (id: string) => adminFetch(`/content/works/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setEditingWork(null);
      queryClient.invalidateQueries({ queryKey: ['admin-works'] });
    }
  });

  const restoreWork = useMutation({
    mutationFn: (id: string) => adminFetch(`/content/works/${id}/restore`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      setEditingWork(null);
      queryClient.invalidateQueries({ queryKey: ['admin-works'] });
    }
  });

  const revokeShare = useMutation({
    mutationFn: (id: string) => adminFetch(`/content/shares/${id}/revoke`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-shares'] })
  });

  const totalPages = Math.max(
    1,
    Math.ceil(((section === 'works' ? worksQuery.data?.total : sharesQuery.data?.total) || 0) / (section === 'works' ? 24 : 20))
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            喵作与喵档案中心
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            集中展示并维护用户发布的「喵作」、全站「喵档案」以及「喵卡片」公开扫码分享
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg bg-slate-100 p-1 text-xs dark:bg-zinc-900">
            <button
              onClick={() => { setSection('works'); setPage(1); }}
              className={`rounded-md px-3 py-1 font-medium ${
                section === 'works'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              用户喵作 ({worksQuery.data?.total ?? '…'})
            </button>
            <button
              onClick={() => { setSection('cats'); setPage(1); }}
              className={`rounded-md px-3 py-1 font-medium ${
                section === 'cats'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              喵档案大盘
            </button>
            <button
              onClick={() => { setSection('shares'); setPage(1); }}
              className={`rounded-md px-3 py-1 font-medium ${
                section === 'shares'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              喵卡片扫码分享
            </button>
          </div>
        </div>
      </div>

      {/* 筛选栏 */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
              placeholder={section === 'works' ? '搜索作品标题、文案、模板 Key、作者昵称或手机号...' : '搜索分享短码、猫咪名或主人昵称...'}
              className="pl-9"
            />
          </div>

          {section === 'works' && (
            <>
              {userIdFilter && (
                <Badge variant="brand">
                  限定用户 {userIdFilter.slice(0, 8)}…
                  <button onClick={() => setUserIdFilter('')} className="ml-1 hover:text-rose-500">×</button>
                </Badge>
              )}
              <Select value={visibility} onChange={(e) => { setVisibility(e.target.value); setPage(1); }}>
                <option value="all">全部可见性</option>
                <option value="public">公开 (public)</option>
                <option value="unlisted">仅链接 (unlisted)</option>
                <option value="private">私密 (private)</option>
              </Select>
              <Select value={moderationStatus} onChange={(e) => { setModerationStatus(e.target.value); setPage(1); }}>
                <option value="all">全部审核状态</option>
                <option value="approved">已通过</option>
                <option value="pending">待审核</option>
                <option value="rejected">已驳回</option>
              </Select>
              <Select value={featured} onChange={(e) => { setFeatured(e.target.value); setPage(1); }}>
                <option value="all">精选筛选</option>
                <option value="true">仅看精选</option>
                <option value="false">非精选</option>
              </Select>
              <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                <input
                  type="checkbox"
                  checked={includeDeleted}
                  onChange={(e) => { setIncludeDeleted(e.target.checked); setPage(1); }}
                />
                含已下架
              </label>
              <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-zinc-800">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`rounded-md p-1.5 ${viewMode === 'grid' ? 'bg-slate-100 text-slate-900 dark:bg-zinc-800 dark:text-zinc-100' : 'text-slate-400'}`}
                  title="画廊卡片视图"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`rounded-md p-1.5 ${viewMode === 'table' ? 'bg-slate-100 text-slate-900 dark:bg-zinc-800 dark:text-zinc-100' : 'text-slate-400'}`}
                  title="数据表格视图"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </Card>

      {/* 作品画廊 / 表格视图 */}
      {section === 'works' && viewMode === 'grid' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {worksQuery.isLoading && (
            <div className="col-span-full py-16 text-center text-xs text-slate-400">正在加载用户作品...</div>
          )}
          {!worksQuery.isLoading && (worksQuery.data?.items || []).length === 0 && (
            <div className="col-span-full py-16 text-center text-xs text-slate-400">暂无匹配的用户发布作品</div>
          )}
          {(worksQuery.data?.items || []).map((w) => {
            const mod = MOD_BADGE[w.moderationStatus] || MOD_BADGE.approved;
            const isVideo = w.outputMime?.startsWith('video/');
            return (
              <Card
                key={w.id}
                className={`group overflow-hidden transition-all hover:border-indigo-300 dark:hover:border-indigo-500/50 ${
                  w.deletedAt ? 'opacity-60' : ''
                }`}
              >
                <div
                  onClick={() => setEditingWork(w)}
                  className="relative aspect-[4/3] cursor-pointer overflow-hidden bg-slate-100 dark:bg-zinc-900"
                >
                  {w.coverUrl ? (
                    isVideo ? (
                      <video src={w.coverUrl} muted playsInline className="h-full w-full object-cover" />
                    ) : (
                      <img
                        src={w.coverUrl}
                        alt={w.title}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    )
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">暂无预览图</div>
                  )}

                  <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                    <Badge variant={w.visibility === 'public' ? 'success' : 'neutral'}>{w.visibility}</Badge>
                    <Badge variant={mod.variant}>{mod.label}</Badge>
                    {w.featured && (
                      <Badge variant="warning">
                        <Star className="h-3 w-3 fill-current" /> 精选
                      </Badge>
                    )}
                    {isVideo && <Badge variant="brand"><Film className="h-3 w-3" />视频</Badge>}
                  </div>
                </div>

                <div className="p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3
                      onClick={() => setEditingWork(w)}
                      className="cursor-pointer truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-zinc-100"
                    >
                      {w.title}
                    </h3>
                    <span className="shrink-0 font-mono text-[10px] text-slate-400">{w.templateKey}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 min-h-[32px] text-xs text-slate-500 dark:text-zinc-400">
                    {w.body || '无配文内容'}
                  </p>

                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-zinc-800">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-slate-700 dark:text-zinc-300">{w.authorName}</span>
                      {w.cats[0] && (
                        <Badge variant="neutral">
                          <Cat className="h-2.5 w-2.5" />
                          {w.cats[0].name}
                        </Badge>
                      )}
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-400">{w.createdAt.slice(5, 16).replace('T', ' ')}</span>
                  </div>

                  {/* 快捷维护按钮 */}
                  <div className="mt-2.5 flex items-center justify-between gap-1">
                    <div className="flex gap-1">
                      <button
                        onClick={() => quickPatchWork.mutate({ id: w.id, payload: { featured: !w.featured } })}
                        className={`rounded-md p-1.5 text-xs transition-colors ${
                          w.featured
                            ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300'
                            : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
                        }`}
                        title={w.featured ? '取消精选' : '设为精选推荐'}
                      >
                        <Star className={`h-3.5 w-3.5 ${w.featured ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        onClick={() => quickPatchWork.mutate({ id: w.id, payload: { moderationStatus: 'approved' } })}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-500/15"
                        title="审核通过"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => quickPatchWork.mutate({ id: w.id, payload: { moderationStatus: 'rejected' } })}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                        title="审核驳回并转私密"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setEditingWork(w)}>
                      <Eye className="h-3.5 w-3.5" /> 详情维护
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {section === 'works' && viewMode === 'table' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-3">作品</th>
                  <th className="px-4 py-3">作者 / 猫咪</th>
                  <th className="px-4 py-3">模板</th>
                  <th className="px-4 py-3">可见性 / 审核</th>
                  <th className="px-4 py-3">发布时间</th>
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {(worksQuery.data?.items || []).map((w) => {
                  const mod = MOD_BADGE[w.moderationStatus] || MOD_BADGE.approved;
                  return (
                    <tr key={w.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {w.coverUrl ? (
                            <img src={w.coverUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                          ) : (
                            <div className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-zinc-800" />
                          )}
                          <div className="max-w-[240px]">
                            <div className="truncate font-medium text-slate-900 dark:text-zinc-100">{w.title}</div>
                            <div className="truncate text-[11px] text-slate-400">{w.body || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800 dark:text-zinc-200">{w.authorName}</div>
                        <div className="text-[11px] text-slate-400">{w.cats.map((c) => c.name).join('、') || '—'}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">{w.templateKey}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={w.visibility === 'public' ? 'success' : 'neutral'}>{w.visibility}</Badge>
                          <Badge variant={mod.variant}>{mod.label}</Badge>
                          {w.featured && <Badge variant="warning">精选</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{formatDateTime(w.createdAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="ghost" onClick={() => setEditingWork(w)}>维护</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 猫咪档案大盘 */}
      {section === 'cats' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(catsQuery.data?.breedStats || []).map((b) => (
              <Badge key={b.breed} variant="brand">
                {b.breed} · {b.cnt}
              </Badge>
            ))}
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">猫咪档案</th>
                    <th className="px-4 py-3">品种 / 毛色 / 性格</th>
                    <th className="px-4 py-3">人格设定</th>
                    <th className="px-4 py-3">归属铲屎官</th>
                    <th className="px-4 py-3 text-right">关联作品</th>
                    <th className="px-4 py-3">建档时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(catsQuery.data?.items || []).map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {c.avatarUrl ? (
                            <img src={c.avatarUrl} alt="" className="h-9 w-9 rounded-lg object-cover" />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 dark:bg-zinc-800">
                              <Cat className="h-4 w-4 text-slate-400" />
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-zinc-100">
                              <span>{c.name}</span>
                              {c.isDefault && <Badge variant="brand">主角</Badge>}
                              {c.archivedAt && <Badge variant="neutral">已归档</Badge>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-zinc-300">
                        {[c.breed, c.coat, c.personality].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {c.pastLifeRole || c.catchphrase ? (
                          <div>
                            <div className="font-medium text-slate-800 dark:text-zinc-200">{c.pastLifeRole || '未设前世'}</div>
                            {c.catchphrase && <div className="text-[11px] text-slate-400">“{c.catchphrase}”</div>}
                          </div>
                        ) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div>{c.ownerName}</div>
                        <div className="text-[11px] text-slate-400">{c.ownerPhone || '未绑手机'}</div>
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right font-medium">{c.workCount}</td>
                      <td className="px-4 py-3 text-slate-500">{formatDateTime(c.createdAt)}</td>
                    </tr>
                  ))}
                  {!catsQuery.isLoading && (catsQuery.data?.items || []).length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">暂无猫咪档案记录</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* 猫咪公开分享码列表 */}
      {section === 'shares' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-3">公开猫咪档案</th>
                  <th className="px-4 py-3">分享短码</th>
                  <th className="px-4 py-3">归属用户</th>
                  <th className="px-4 py-3">状态</th>
                  <th className="px-4 py-3">创建时间 / 过期时间</th>
                  <th className="px-4 py-3 text-right">风控操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {(sharesQuery.data?.items || []).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {s.catAvatarUrl ? (
                          <img src={s.catAvatarUrl} alt="" className="h-9 w-9 rounded-lg object-cover" />
                        ) : (
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 dark:bg-zinc-800">
                            <Cat className="h-4 w-4 text-slate-400" />
                          </div>
                        )}
                        <div>
                          <div className="font-medium text-slate-900 dark:text-zinc-100">{s.catName}</div>
                          <div className="text-[11px] text-slate-400">{[s.breed, s.coat].filter(Boolean).join(' · ') || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      <span className="inline-flex items-center gap-1"><Share2 className="h-3 w-3" />{s.shareCode}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div>{s.ownerName}</div>
                      <div className="text-[11px] text-slate-400">{s.ownerPhone || '未绑手机'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={s.status === 'active' ? 'success' : s.status === 'revoked' ? 'danger' : 'neutral'}>
                        {s.status === 'active' ? '公开生效中' : s.status === 'revoked' ? '已人工下架' : '已过期'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      <div>{formatDateTime(s.createdAt)}</div>
                      <div className="text-[11px] text-slate-400">失效 {formatDateTime(s.expiresAt)}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {s.status === 'active' && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => revokeShare.mutate(s.id)}
                          disabled={revokeShare.isPending}
                        >
                          一键下架
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {!sharesQuery.isLoading && (sharesQuery.data?.items || []).length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">暂无猫咪公开分享记录</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 分页 */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>第 {page} / {totalPages} 页</span>
        <div className="flex gap-2">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</Button>
          <Button size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>下一页</Button>
        </div>
      </div>

      {/* 作品详情与编辑抽屉 */}
      {editingWork && (
        <WorkEditSheet
          work={editingWork}
          onClose={() => setEditingWork(null)}
          onSave={async (payload) => {
            await quickPatchWork.mutateAsync({ id: editingWork.id, payload });
            setEditingWork(null);
          }}
          onDelete={() => deleteWork.mutate(editingWork.id)}
          onRestore={() => restoreWork.mutate(editingWork.id)}
        />
      )}
    </div>
  );
}

function WorkEditSheet({
  work,
  onClose,
  onSave,
  onDelete,
  onRestore
}: {
  work: WorkItem;
  onClose: () => void;
  onSave: (payload: Record<string, any>) => Promise<void>;
  onDelete: () => void;
  onRestore: () => void;
}) {
  const [title, setTitle] = useState(work.title);
  const [body, setBody] = useState(work.body);
  const [visibility, setVisibility] = useState(work.visibility);
  const [featured, setFeatured] = useState(work.featured);
  const [moderationStatus, setModerationStatus] = useState(work.moderationStatus);
  const [moderationNote, setModerationNote] = useState(work.moderationNote || '');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({ title, body, visibility, featured, moderationStatus, moderationNote });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="维护用户发布作品"
      subtitle={`作品 ID: ${work.id} · 作者: ${work.authorName}`}
      widthClass="max-w-xl"
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-zinc-800 dark:bg-zinc-900">
          {work.coverUrl ? (
            work.outputMime?.startsWith('video/') ? (
              <video src={work.coverUrl} controls className="max-h-72 w-full object-contain" />
            ) : (
              <img src={work.coverUrl} alt={work.title} className="max-h-72 w-full object-contain" />
            )
          ) : (
            <div className="flex h-48 items-center justify-center text-xs text-slate-400">无媒体预览</div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">作品标题</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">作品配文</label>
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">可见性</label>
            <Select className="w-full" value={visibility} onChange={(e) => setVisibility(e.target.value as any)}>
              <option value="public">公开 (public)</option>
              <option value="unlisted">仅链接可见 (unlisted)</option>
              <option value="private">私密 (private)</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">合规审核状态</label>
            <Select className="w-full" value={moderationStatus} onChange={(e) => setModerationStatus(e.target.value as any)}>
              <option value="approved">已通过 (approved)</option>
              <option value="pending">待复核 (pending)</option>
              <option value="rejected">已驳回 (rejected)</option>
            </Select>
          </div>
        </div>

        <label className="flex items-center gap-2 rounded-lg border border-slate-200/80 px-3 py-2.5 text-xs dark:border-zinc-800">
          <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          <span className="font-medium text-slate-800 dark:text-zinc-200">设为精选推荐作品（优先置顶展示）</span>
        </label>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">审核 / 运营备注</label>
          <Input value={moderationNote} onChange={(e) => setModerationNote(e.target.value)} placeholder="如：违规驳回原因或精选推荐理由" />
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/80 pt-4 dark:border-zinc-800">
          {work.deletedAt ? (
            <Button variant="secondary" onClick={onRestore}>
              <RotateCcw className="h-4 w-4" /> 恢复作品
            </Button>
          ) : (
            <Button variant="danger" onClick={onDelete}>
              <Trash2 className="h-4 w-4" /> 下架删除
            </Button>
          )}
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            <Save className="h-4 w-4" /> {saving ? '保存中...' : '保存变更'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
