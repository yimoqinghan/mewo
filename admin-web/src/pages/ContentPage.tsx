import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Star, LayoutGrid, List, CheckCircle2, XCircle, Trash2, RotateCcw,
  Film, Eye, EyeOff, Share2, Cat, Save, Sparkles, Heart, Bookmark, MessageSquare, Images as ImagesIcon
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
  inPlaza?: boolean;
  plazaPostId?: string | null;
  plazaStatus?: string | null;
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

interface CommunityPostItem {
  id: string;
  userId: string;
  authorName: string;
  authorAvatar: string | null;
  authorPhone: string | null;
  catId: string;
  catName: string;
  catBreed: string;
  catAvatarUrl: string | null;
  workId: string | null;
  title: string;
  content: string;
  tags: string[];
  coverUrl: string | null;
  images: Array<{ assetId: string; url: string }>;
  likeCount: number;
  favoriteCount: number;
  commentCount: number;
  status: 'published' | 'hidden' | 'deleted';
  createdAt: string;
  updatedAt: string;
}

const MOD_BADGE: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  approved: { label: '已通过', variant: 'success' },
  pending: { label: '待审核', variant: 'warning' },
  rejected: { label: '已驳回', variant: 'danger' }
};

const POST_STATUS_BADGE: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  published: { label: '已发布', variant: 'success' },
  hidden: { label: '已隐藏', variant: 'warning' },
  deleted: { label: '已删除', variant: 'danger' }
};

export function ContentPage({
  initialUserId = '',
  initialSection = 'works',
  onSectionChange,
  onClearUserFilter,
  onInspectUser
}: {
  initialUserId?: string;
  initialSection?: 'works' | 'community' | 'cats' | 'shares';
  onSectionChange?: (section: 'works' | 'community' | 'cats' | 'shares') => void;
  onClearUserFilter?: () => void;
  onInspectUser?: (userId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<'works' | 'community' | 'cats' | 'shares'>(initialSection);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [q, setQ] = useState('');
  const [userIdFilter, setUserIdFilter] = useState(initialUserId);
  const [visibility, setVisibility] = useState('all');
  const [moderationStatus, setModerationStatus] = useState('all');
  const [featured, setFeatured] = useState('all');
  const [inPlazaFilter, setInPlazaFilter] = useState('all');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [postStatus, setPostStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [editingWork, setEditingWork] = useState<WorkItem | null>(null);
  const [editingPost, setEditingPost] = useState<CommunityPostItem | null>(null);

  useEffect(() => {
    setUserIdFilter(initialUserId);
    setPage(1);
  }, [initialUserId]);

  useEffect(() => {
    setSection(initialSection);
    setPage(1);
  }, [initialSection]);

  const communityQuery = useQuery({
    queryKey: ['admin-community-posts', q, userIdFilter, postStatus, page],
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(page),
        pageSize: '24',
        status: postStatus
      });
      if (q.trim()) p.set('q', q.trim());
      if (userIdFilter.trim()) p.set('userId', userIdFilter.trim());
      return adminFetch<{
        total: number;
        stats: { published: number; hidden: number; deleted: number };
        items: CommunityPostItem[];
      }>(`/content/community-posts?${p.toString()}`);
    }
  });

  const worksQuery = useQuery({
    queryKey: ['admin-works', q, userIdFilter, visibility, moderationStatus, featured, inPlazaFilter, includeDeleted, page],
    enabled: section === 'works',
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(page),
        pageSize: '24',
        visibility,
        moderationStatus,
        featured,
        inPlaza: inPlazaFilter,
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

  const toggleWorkPlaza = useMutation({
    mutationFn: ({ id, published }: { id: string; published: boolean }) =>
      adminFetch(`/content/works/${id}/plaza`, { method: 'POST', body: JSON.stringify({ published }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-works'] });
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail'] });
    }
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

  const patchCommunityPost = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, any> }) =>
      adminFetch(`/content/community-posts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail'] });
    }
  });

  const deleteCommunityPost = useMutation({
    mutationFn: (id: string) => adminFetch(`/content/community-posts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setEditingPost(null);
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail'] });
    }
  });

  const restoreCommunityPost = useMutation({
    mutationFn: (id: string) =>
      adminFetch(`/content/community-posts/${id}/restore`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      setEditingPost(null);
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail'] });
    }
  });

  const currentTotal =
    section === 'works'
      ? worksQuery.data?.total
      : section === 'community'
        ? communityQuery.data?.total
        : section === 'cats'
          ? catsQuery.data?.total
          : sharesQuery.data?.total;
  const currentPageSize = section === 'works' || section === 'community' ? 24 : 20;
  const totalPages = Math.max(1, Math.ceil((currentTotal || 0) / currentPageSize));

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
          <div className="flex flex-wrap rounded-lg bg-slate-100 p-1 text-xs dark:bg-zinc-900">
            <button
              onClick={() => { setSection('community'); setPage(1); onSectionChange?.('community'); }}
              className={`rounded-md px-3 py-1 font-medium ${
                section === 'community'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              广场笔记 ({communityQuery.data?.total ?? '…'})
            </button>
            <button
              onClick={() => { setSection('works'); setPage(1); onSectionChange?.('works'); }}
              className={`rounded-md px-3 py-1 font-medium ${
                section === 'works'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              用户喵作 ({worksQuery.data?.total ?? '…'})
            </button>
            <button
              onClick={() => { setSection('cats'); setPage(1); onSectionChange?.('cats'); }}
              className={`rounded-md px-3 py-1 font-medium ${
                section === 'cats'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              喵档案大盘
            </button>
            <button
              onClick={() => { setSection('shares'); setPage(1); onSectionChange?.('shares'); }}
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
              placeholder={
                section === 'community'
                  ? '搜索广场标题、正文、话题标签、猫咪名、作者昵称或手机号...'
                  : section === 'works'
                    ? '搜索作品标题、文案、模板 Key、作者昵称或手机号...'
                    : '搜索分享短码、猫咪名或主人昵称...'
              }
              className="pl-9"
            />
          </div>

          {section === 'community' && (
            <>
              {userIdFilter && (
                <Badge variant="brand">
                  限定用户 {userIdFilter.slice(0, 8)}…
                  <button onClick={() => { setUserIdFilter(''); onClearUserFilter?.(); }} className="ml-1 hover:text-rose-500">×</button>
                </Badge>
              )}
              <Select value={postStatus} onChange={(e) => { setPostStatus(e.target.value); setPage(1); }}>
                <option value="all">全部状态</option>
                <option value="published">已发布 ({communityQuery.data?.stats?.published ?? 0})</option>
                <option value="hidden">已隐藏 ({communityQuery.data?.stats?.hidden ?? 0})</option>
                <option value="deleted">已删除 ({communityQuery.data?.stats?.deleted ?? 0})</option>
              </Select>
              <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-zinc-800">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`rounded-md p-1.5 ${viewMode === 'grid' ? 'bg-slate-100 text-slate-900 dark:bg-zinc-800 dark:text-zinc-50' : 'text-slate-400'}`}
                  title="卡片视图"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`rounded-md p-1.5 ${viewMode === 'table' ? 'bg-slate-100 text-slate-900 dark:bg-zinc-800 dark:text-zinc-50' : 'text-slate-400'}`}
                  title="列表视图"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}

          {section === 'works' && (
            <>
              {userIdFilter && (
                <Badge variant="brand">
                  限定用户 {userIdFilter.slice(0, 8)}…
                  <button onClick={() => { setUserIdFilter(''); onClearUserFilter?.(); }} className="ml-1 hover:text-rose-500">×</button>
                </Badge>
              )}
              <Select value={inPlazaFilter} onChange={(e) => { setInPlazaFilter(e.target.value); setPage(1); }}>
                <option value="all">全部广场状态</option>
                <option value="true">已发广场</option>
                <option value="false">仅私有</option>
              </Select>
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
                    <Badge variant={w.inPlaza ? 'brand' : 'neutral'}>{w.inPlaza ? '✦ 已在广场' : '仅私有'}</Badge>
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
                      {!isVideo && !w.deletedAt && (
                        <button
                          onClick={() => toggleWorkPlaza.mutate({ id: w.id, published: !w.inPlaza })}
                          disabled={toggleWorkPlaza.isPending}
                          className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                            w.inPlaza
                              ? 'bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:bg-zinc-800 dark:text-zinc-300'
                              : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300'
                          }`}
                          title={w.inPlaza ? '从广场撤回为私密' : '发布该喵作到广场'}
                        >
                          {w.inPlaza ? '撤出广场' : '发广场'}
                        </button>
                      )}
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

      {/* 喵广场笔记管理 */}
      {section === 'community' && (
        viewMode === 'grid' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(communityQuery.data?.items || []).map((p) => {
              const st = POST_STATUS_BADGE[p.status] || POST_STATUS_BADGE.published;
              return (
                <Card key={p.id} className="group flex flex-col overflow-hidden">
                  <div
                    onClick={() => setEditingPost(p)}
                    className="relative aspect-[4/3] cursor-pointer overflow-hidden bg-slate-100 dark:bg-zinc-900"
                  >
                    {p.coverUrl ? (
                      <img
                        src={p.coverUrl}
                        alt={p.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-slate-400">暂无预览图</div>
                    )}
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                      <Badge variant={st.variant}>{st.label}</Badge>
                      {p.images.length > 1 && (
                        <Badge variant="neutral">
                          <ImagesIcon className="h-3 w-3" /> {p.images.length}图
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => setEditingPost(p)}
                        className="line-clamp-1 text-left text-xs font-semibold text-slate-900 hover:text-indigo-600 dark:text-zinc-100"
                      >
                        {p.title}
                      </button>
                      <Badge variant="neutral">{p.catName}</Badge>
                    </div>
                    <p className="mt-1 line-clamp-2 flex-1 text-[11px] text-slate-500 dark:text-zinc-400">
                      {p.content || '暂无配文'}
                    </p>
                    {p.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                      <button
                        onClick={() => onInspectUser?.(p.userId)}
                        className="truncate hover:text-indigo-600 hover:underline"
                        title="点击进入该用户 360° 视图"
                      >
                        {p.authorName}
                      </button>
                      <span className="tabular-nums flex items-center gap-2">
                        <span className="inline-flex items-center gap-0.5"><Heart className="h-3 w-3" />{p.likeCount}</span>
                        <span className="inline-flex items-center gap-0.5"><Bookmark className="h-3 w-3" />{p.favoriteCount}</span>
                        <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3 w-3" />{p.commentCount}</span>
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-zinc-800">
                      <span className="text-[10px] text-slate-400">{formatDateTime(p.createdAt)}</span>
                      <div className="flex items-center gap-1">
                        {p.status === 'published' ? (
                          <button
                            onClick={() => patchCommunityPost.mutate({ id: p.id, payload: { status: 'hidden' } })}
                            className="rounded p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-500/15"
                            title="隐藏（广场不可见）"
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={() => restoreCommunityPost.mutate(p.id)}
                            className="rounded p-1 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-500/15"
                            title="恢复上架"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {p.status !== 'deleted' && (
                          <button
                            onClick={() => deleteCommunityPost.mutate(p.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                            title="下架删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setEditingPost(p)}>管理</Button>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
            {!communityQuery.isLoading && (communityQuery.data?.items || []).length === 0 && (
              <Card className="col-span-full py-16 text-center text-xs text-slate-400">
                暂无符合条件的广场笔记
              </Card>
            )}
          </div>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <tr>
                    <th className="px-4 py-3">笔记内容</th>
                    <th className="px-4 py-3">发布用户</th>
                    <th className="px-4 py-3">关联猫咪</th>
                    <th className="px-4 py-3">互动数据</th>
                    <th className="px-4 py-3">状态</th>
                    <th className="px-4 py-3">发布时间</th>
                    <th className="px-4 py-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {(communityQuery.data?.items || []).map((p) => {
                    const st = POST_STATUS_BADGE[p.status] || POST_STATUS_BADGE.published;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/60">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {p.coverUrl ? (
                              <img src={p.coverUrl} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                            ) : (
                              <div className="h-11 w-11 shrink-0 rounded-lg bg-slate-100 dark:bg-zinc-800" />
                            )}
                            <div className="max-w-xs">
                              <div className="truncate font-medium text-slate-900 dark:text-zinc-100">{p.title}</div>
                              <div className="truncate text-[11px] text-slate-400">{p.content || '—'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => onInspectUser?.(p.userId)}
                            className="text-left font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            {p.authorName}
                          </button>
                          <div className="text-[11px] text-slate-400">{p.authorPhone || '未绑手机'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{p.catName}</div>
                          <div className="text-[11px] text-slate-400">{p.catBreed || '—'}</div>
                        </td>
                        <td className="tabular-nums px-4 py-3 text-slate-500">
                          赞 {p.likeCount} · 藏 {p.favoriteCount} · 评 {p.commentCount}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-500">{formatDateTime(p.createdAt)}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-1">
                            {p.status === 'published' ? (
                              <Button size="sm" variant="ghost" onClick={() => patchCommunityPost.mutate({ id: p.id, payload: { status: 'hidden' } })}>
                                隐藏
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost" onClick={() => restoreCommunityPost.mutate(p.id)}>
                                上架
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => setEditingPost(p)}>详情</Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!communityQuery.isLoading && (communityQuery.data?.items || []).length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-400">暂无符合条件的广场笔记</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )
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

      {/* 广场笔记详情、编辑与评论管理抽屉 */}
      {editingPost && (
        <CommunityPostEditSheet
          post={editingPost}
          onClose={() => setEditingPost(null)}
          onInspectUser={onInspectUser}
          onSave={async (payload) => {
            await patchCommunityPost.mutateAsync({ id: editingPost.id, payload });
            setEditingPost(null);
          }}
          onDelete={() => deleteCommunityPost.mutate(editingPost.id)}
          onRestore={() => restoreCommunityPost.mutate(editingPost.id)}
        />
      )}
    </div>
  );
}

function CommunityPostEditSheet({
  post,
  onClose,
  onInspectUser,
  onSave,
  onDelete,
  onRestore
}: {
  post: CommunityPostItem;
  onClose: () => void;
  onInspectUser?: (userId: string) => void;
  onSave: (payload: Record<string, any>) => Promise<void>;
  onDelete: () => void;
  onRestore: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(post.title);
  const [content, setContent] = useState(post.content);
  const [tagsText, setTagsText] = useState((post.tags || []).join(' '));
  const [status, setStatus] = useState<'published' | 'hidden' | 'deleted'>(post.status);
  const [saving, setSaving] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin-community-post-detail', post.id],
    queryFn: () =>
      adminFetch<{
        post: CommunityPostItem;
        comments: Array<{ id: string; userId: string; nickname: string; phone: string | null; content: string; createdAt: string }>;
      }>(`/content/community-posts/${post.id}`)
  });

  const deleteComment = useMutation({
    mutationFn: (commentId: string) =>
      adminFetch(`/content/community-posts/${post.id}/comments/${commentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-community-post-detail', post.id] });
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
    }
  });

  async function handleSave() {
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[\s,，#]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 6);
      await onSave({ title, content, tags, status });
    } finally {
      setSaving(false);
    }
  }

  const images = detailQuery.data?.post?.images || post.images || [];
  const comments = detailQuery.data?.comments || [];

  return (
    <Sheet
      open
      onClose={onClose}
      title="维护喵广场笔记"
      subtitle={`笔记 ID: ${post.id} · 作者: ${post.authorName} · 猫咪: ${post.catName}`}
      widthClass="max-w-xl"
    >
      <div className="space-y-4">
        {/* 多图预览 */}
        <div className="grid grid-cols-2 gap-2">
          {images.length > 0 ? (
            images.map((img) => (
              <a
                key={img.assetId}
                href={img.url}
                target="_blank"
                rel="noreferrer"
                className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <img src={img.url} alt="" className="aspect-[4/3] w-full object-cover" />
              </a>
            ))
          ) : (
            <div className="col-span-2 flex h-36 items-center justify-center rounded-xl border border-slate-200 text-xs text-slate-400 dark:border-zinc-800">
              暂无图片
            </div>
          )}
        </div>

        {/* 作者与互动概览 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-zinc-900">
          <div className="flex items-center gap-2">
            <span className="text-slate-500">作者：</span>
            <button
              onClick={() => {
                onClose();
                onInspectUser?.(post.userId);
              }}
              className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {post.authorName}
            </button>
            <span className="text-slate-400">· 猫咪：{post.catName}</span>
          </div>
          <div className="tabular-nums text-slate-500">
            赞 {post.likeCount} · 藏 {post.favoriteCount} · 评 {comments.length || post.commentCount}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">笔记标题</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">笔记正文</label>
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">话题标签（空格分隔）</label>
            <Input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="如：AI喵作 晒出我的萌宠" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">展示状态</label>
            <Select className="w-full" value={status} onChange={(e) => setStatus(e.target.value as any)}>
              <option value="published">已发布（广场展示）</option>
              <option value="hidden">已隐藏（广场不可见）</option>
              <option value="deleted">已删除（下架）</option>
            </Select>
          </div>
        </div>

        {/* 评论列表与删除 */}
        <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-zinc-800">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
              笔记评论 ({comments.length})
            </span>
          </div>
          {detailQuery.isLoading ? (
            <div className="py-4 text-center text-xs text-slate-400">加载评论中...</div>
          ) : comments.length === 0 ? (
            <div className="rounded-lg bg-slate-50 py-4 text-center text-xs text-slate-400 dark:bg-zinc-900">
              暂无评论
            </div>
          ) : (
            <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
              {comments.map((cm) => (
                <div
                  key={cm.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-zinc-200">{cm.nickname}</span>
                      <span className="text-[10px] text-slate-400">{formatDateTime(cm.createdAt)}</span>
                    </div>
                    <p className="mt-1 break-words text-slate-600 dark:text-zinc-300">{cm.content}</p>
                  </div>
                  <button
                    onClick={() => deleteComment.mutate(cm.id)}
                    className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                    title="删除评论"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/80 pt-4 dark:border-zinc-800">
          {post.status !== 'published' ? (
            <Button variant="secondary" onClick={onRestore}>
              <RotateCcw className="h-4 w-4" /> 恢复上架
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
