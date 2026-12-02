import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Crown, Cat, Image as ImageIcon, Sliders, LogOut, Tag, Save,
  Plus, X, Coins, Star, CheckCircle2, XCircle, Trash2, Sparkles, UserCheck,
  EyeOff, RotateCcw, Heart, Bookmark, MessageSquare
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { FEATURE_LABELS, MODULE_LABELS, formatDateTime, formatFenToYuan, formatTokens } from '../lib/format';
import { Badge, Button, Card, Input, Select, Sheet } from '../components/ui';
import { CatFullDetailSheet } from '../components/CatFullDetailSheet';

interface UserListItem {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  phone: string | null;
  status: 'active' | 'disabled';
  accountTier: 'free' | 'vip';
  vipExpiresAt: string | null;
  adminNote: string;
  tags: string[];
  isMock?: boolean;
  meowCoins?: number;
  companionDays?: number;
  providers: string[];
  catCount: number;
  workCount: number;
  communityPostCount?: number;
  aiCostFen: number;
  aiTokens: number;
  quota: {
    imageDailyLimit: number;
    imageUsedToday: number;
    chatDailyLimit: number;
    chatUsedToday: number;
    paidCredits: number;
  };
  lastLoginAt: string | null;
  createdAt: string;
}

interface UserWorkItem {
  id: string;
  templateKey: string;
  title: string;
  body: string;
  coverUrl: string | null;
  outputMime: string;
  visibility: 'public' | 'private' | 'unlisted';
  inPlaza?: boolean;
  plazaPostId?: string | null;
  plazaStatus?: string | null;
  featured: boolean;
  moderationStatus: 'approved' | 'pending' | 'rejected';
  moderationNote?: string;
  saved: boolean;
  createdAt: string;
}

interface UserCommunityPostItem {
  id: string;
  catId: string;
  catName: string;
  catBreed: string;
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

interface UserDetailResponse {
  user: UserListItem;
  identities: Array<{ id: string; provider: string; providerUid: string; unionId: string | null; lastLoginAt: string | null }>;
  cats: Array<{
    id: string;
    name: string;
    breed: string | null;
    coat: string | null;
    gender: string | null;
    age?: string;
    birthday?: string | null;
    traits?: string[];
    likes?: string[];
    dislikes?: string[];
    personality: string | null;
    pastLifeRole: string | null;
    pastLifeStory?: string;
    catchphrase: string | null;
    workCount?: number;
    chatCount?: number;
    activeShareCount?: number;
    avatarUrl: string | null;
    isDefault: boolean;
    archivedAt: string | null;
  }>;
  works: UserWorkItem[];
  communityPosts?: UserCommunityPostItem[];
  aiUsageBreakdown: Array<{
    productModule: string;
    productFeature: string;
    model: string;
    calls: number;
    tokens: number;
    images: number;
    videoSeconds: number;
    costFen: number;
  }>;
  ledger: Array<{
    id: string;
    delta: number;
    reason: string;
    balance_after: number | null;
    created_at: string;
  }>;
  addresses?: Array<{
    id: string;
    recipientName: string;
    phone: string;
    province: string;
    city: string;
    district: string;
    detailAddress: string;
    fullAddress: string;
    latitude: number | null;
    longitude: number | null;
    tag: string;
    isDefault: boolean;
    updatedAt: string;
  }>;
}

export function UsersPage({
  initialUserId = '',
  onSelectUser,
  onOpenUserWorks,
  onOpenUserCommunityPosts
}: {
  initialUserId?: string;
  onSelectUser?: (userId: string) => void;
  onOpenUserWorks?: (userId: string) => void;
  onOpenUserCommunityPosts?: (userId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [accountTier, setAccountTier] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>(initialUserId || '');

  const listQuery = useQuery({
    queryKey: ['admin-users', q, status, accountTier],
    queryFn: () => {
      const params = new URLSearchParams({ page: '1', pageSize: '50' });
      if (q.trim()) params.set('q', q.trim());
      if (status) params.set('status', status);
      if (accountTier) params.set('accountTier', accountTier);
      return adminFetch<{ total: number; items: UserListItem[] }>(`/users?${params.toString()}`);
    }
  });

  const users = listQuery.data?.items || [];

  useEffect(() => {
    if (initialUserId) {
      setSelectedUserId(initialUserId);
    }
  }, [initialUserId]);

  useEffect(() => {
    if (!selectedUserId && users.length > 0) {
      setSelectedUserId(users[0].id);
    }
  }, [users, selectedUserId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            铲屎官 360° 工作台
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            左侧切换任意铲屎官，右侧一站式联动查看并维护该用户的资料、喵作、喵档案、AI 消耗与额度流水
          </p>
        </div>
        <Badge variant="brand">
          <UserCheck className="h-3 w-3" />
          真实用户共 {listQuery.data?.total ?? 0} 位
        </Badge>
      </div>

      {/* Master-Detail 双栏布局：左切换用户，右 360° 全景 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左侧：常驻用户切换列表 */}
        <Card className="flex h-[calc(100vh-175px)] min-h-[560px] flex-col overflow-hidden lg:col-span-4 xl:col-span-3">
          <div className="space-y-2 border-b border-slate-100 p-3 dark:border-zinc-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜昵称 / 手机 / 标签 / 备注..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Select className="h-8 text-xs" value={accountTier} onChange={(e) => setAccountTier(e.target.value)}>
                <option value="">全部等级</option>
                <option value="vip">仅 VIP</option>
                <option value="free">普通用户</option>
              </Select>
              <Select className="h-8 text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">全部状态</option>
                <option value="active">正常</option>
                <option value="disabled">已停用</option>
              </Select>
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-zinc-800/80">
            {listQuery.isLoading && (
              <div className="py-12 text-center text-xs text-slate-400">正在加载铲屎官列表...</div>
            )}
            {!listQuery.isLoading && users.length === 0 && (
              <div className="py-12 text-center text-xs text-slate-400">暂无匹配用户</div>
            )}
            {users.map((u) => {
              const active = u.id === selectedUserId;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => { setSelectedUserId(u.id); onSelectUser?.(u.id); }}
                  className={`flex w-full items-start gap-2.5 px-3 py-3 text-left transition-colors ${
                    active
                      ? 'bg-indigo-50/80 dark:bg-indigo-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-zinc-900/60'
                  }`}
                >
                  {u.avatarUrl ? (
                    <img src={u.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-slate-200 dark:ring-zinc-700" />
                  ) : (
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {(u.displayName || '喵').slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className={`truncate text-xs font-semibold ${active ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-900 dark:text-zinc-100'}`}>
                        {u.displayName}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {u.isMock && (
                          <Badge variant="warning">测试Mock</Badge>
                        )}
                        {u.accountTier === 'vip' && (
                          <Badge variant="vip"><Crown className="h-2.5 w-2.5" />VIP</Badge>
                        )}
                      </div>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-400">
                      {u.phone || `${u.id.slice(0, 8)}…`}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500 dark:text-zinc-400">
                      <span className="tabular-nums">
                        {u.catCount} 猫 · {u.workCount} 喵作 · {u.communityPostCount ?? 0} 广场
                      </span>
                      <span className="tabular-nums font-medium text-slate-700 dark:text-zinc-300">
                        {formatFenToYuan(u.aiCostFen)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* 右侧：当前选中用户的 360° 全景工作区 */}
        <div className="lg:col-span-8 xl:col-span-9">
          {selectedUserId ? (
            <UserWorkspacePanel
              key={selectedUserId}
              userId={selectedUserId}
              onUpdated={() => queryClient.invalidateQueries({ queryKey: ['admin-users'] })}
              onOpenUserWorks={onOpenUserWorks}
              onOpenUserCommunityPosts={onOpenUserCommunityPosts}
            />
          ) : (
            <Card className="flex h-[560px] items-center justify-center text-xs text-slate-400">
              请在左侧选择一位铲屎官查看全部内容
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function UserWorkspacePanel({
  userId,
  onUpdated,
  onOpenUserWorks,
  onOpenUserCommunityPosts
}: {
  userId: string;
  onUpdated: () => void;
  onOpenUserWorks?: (userId: string) => void;
  onOpenUserCommunityPosts?: (userId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'profile' | 'works' | 'community' | 'cats' | 'ai' | 'quota'>('profile');
  const [toast, setToast] = useState('');
  const [editingWork, setEditingWork] = useState<UserWorkItem | null>(null);
  const [inspectingCatId, setInspectingCatId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-user-detail', userId],
    queryFn: () => adminFetch<UserDetailResponse>(`/users/${userId}`)
  });

  const user = data?.user;

  // 资料编辑表单状态
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [accountTier, setAccountTier] = useState<'free' | 'vip'>('free');
  const [vipExpiresAt, setVipExpiresAt] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [meowCoins, setMeowCoins] = useState(0);
  const [companionDays, setCompanionDays] = useState(1);
  const [initializedId, setInitializedId] = useState('');

  // 额度调整表单
  const [imgLimit, setImgLimit] = useState(3);
  const [chatLimit, setChatLimit] = useState(30);
  const [paidDelta, setPaidDelta] = useState(0);
  const [resetToday, setResetToday] = useState(false);
  const [quotaReason, setQuotaReason] = useState('运营人工调整');

  if (user && initializedId !== user.id) {
    setInitializedId(user.id);
    setDisplayName(user.displayName || '');
    setPhone(user.phone || '');
    setStatus(user.status);
    setAccountTier(user.accountTier);
    setVipExpiresAt(user.vipExpiresAt ? user.vipExpiresAt.slice(0, 10) : '');
    setAdminNote(user.adminNote || '');
    setTags(user.tags || []);
    setMeowCoins(user.meowCoins ?? 0);
    setCompanionDays(user.companionDays ?? 1);
    setImgLimit(user.quota.imageDailyLimit);
    setChatLimit(user.quota.chatDailyLimit);
  }

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      adminFetch(`/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          phone: phone.trim() || null,
          status,
          accountTier,
          vipExpiresAt: vipExpiresAt ? new Date(`${vipExpiresAt}T23:59:59+08:00`).toISOString() : null,
          adminNote,
          tags,
          meowCoins: Number(meowCoins),
          companionDays: Number(companionDays),
          reason: '后台维护用户资料'
        })
      }),
    onSuccess: () => {
      setToast('铲屎官资料已保存并写入审计日志');
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      onUpdated();
    },
    onError: (err: any) => setToast(`保存失败：${err.message}`)
  });

  const adjustQuotaMutation = useMutation({
    mutationFn: () =>
      adminFetch(`/users/${userId}/quota`, {
        method: 'POST',
        body: JSON.stringify({
          imageDailyLimit: Number(imgLimit),
          chatDailyLimit: Number(chatLimit),
          paidCreditsDelta: Number(paidDelta),
          resetTodayUsage: resetToday,
          reason: quotaReason.trim() || '运营调整'
        })
      }),
    onSuccess: () => {
      setToast('额度与付费积分已更新');
      setPaidDelta(0);
      setResetToday(false);
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      onUpdated();
    },
    onError: (err: any) => setToast(`调整失败：${err.message}`)
  });

  const revokeMutation = useMutation({
    mutationFn: () => adminFetch(`/users/${userId}/revoke-sessions`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => setToast('已强制吊销该用户全部端登录态')
  });

  const patchWorkMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, any> }) =>
      adminFetch(`/content/works/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setToast('该用户的喵作状态已更新');
      setEditingWork(null);
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
    }
  });

  const deleteWorkMutation = useMutation({
    mutationFn: (id: string) => adminFetch(`/content/works/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setToast('该喵作已下架删除');
      setEditingWork(null);
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      onUpdated();
    }
  });

  const toggleWorkPlazaMutation = useMutation({
    mutationFn: ({ id, published }: { id: string; published: boolean }) =>
      adminFetch(`/content/works/${id}/plaza`, { method: 'POST', body: JSON.stringify({ published }) }),
    onSuccess: (_data, vars) => {
      setToast(vars.published ? '已将该喵作发布到喵广场' : '已将该喵作从广场撤回为私密');
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-works'] });
      onUpdated();
    },
    onError: (err: any) => setToast(`广场状态切换失败：${err.message}`)
  });

  const patchCommunityPostMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, any> }) =>
      adminFetch(`/content/community-posts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setToast('广场笔记状态已更新');
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      onUpdated();
    }
  });

  const deleteCommunityPostMutation = useMutation({
    mutationFn: (id: string) => adminFetch(`/content/community-posts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setToast('广场笔记已下架删除');
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      onUpdated();
    }
  });

  const restoreCommunityPostMutation = useMutation({
    mutationFn: (id: string) =>
      adminFetch(`/content/community-posts/${id}/restore`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      setToast('广场笔记已恢复上架');
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] });
      queryClient.invalidateQueries({ queryKey: ['admin-community-posts'] });
      onUpdated();
    }
  });

  function addTag() {
    const t = tagInput.trim();
    if (!t || tags.includes(t)) return;
    setTags([...tags, t]);
    setTagInput('');
  }

  if (isLoading || !user || !data) {
    return (
      <Card className="flex h-[560px] items-center justify-center text-xs text-slate-400">
        正在加载该铲屎官的 360° 全景资料...
      </Card>
    );
  }

  const totalCostFen = data.aiUsageBreakdown.reduce((acc, r) => acc + r.costFen, 0);
  const totalTokens = data.aiUsageBreakdown.reduce((acc, r) => acc + r.tokens, 0);

  return (
    <div className="space-y-4">
      {/* 顶部用户上下文头卡 */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="" className="h-12 w-12 rounded-2xl object-cover ring-1 ring-slate-200 dark:ring-zinc-700" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-base font-semibold text-white">
                {(user.displayName || '喵').slice(0, 1)}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-50">
                  {user.displayName || '未命名用户'}
                </h2>
                {(user.tags || []).includes('广场Mock测试账号') && (
                  <Badge variant="warning">🧪 测试Mock账号（后期可删）</Badge>
                )}
                {user.accountTier === 'vip' ? (
                  <Badge variant="vip"><Crown className="h-3 w-3" />VIP 会员</Badge>
                ) : (
                  <Badge variant="neutral">普通用户</Badge>
                )}
                <Badge variant={user.status === 'active' ? 'success' : 'danger'}>
                  {user.status === 'active' ? '正常' : '已停用'}
                </Badge>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                <span className="font-mono text-[11px]">{user.id}</span>
                <span>·</span>
                <span>{user.phone || '未绑定手机'}</span>
                <span>·</span>
                <span>注册于 {formatDateTime(user.createdAt)}</span>
              </div>
            </div>
          </div>

          <Button variant="ghost" size="sm" onClick={() => revokeMutation.mutate()} disabled={revokeMutation.isPending}>
            <LogOut className="h-3.5 w-3.5 text-rose-500" />
            强制踢下线
          </Button>
        </div>

        {/* 4 个单用户核心微指标 */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4 dark:border-zinc-800">
          <div>
            <div className="text-[11px] text-slate-400">名下喵档案</div>
            <div className="tabular-nums mt-0.5 text-base font-semibold text-slate-900 dark:text-zinc-100">
              {data.cats.length} <span className="text-xs font-normal text-slate-400">只</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">发布喵作 / 广场笔记</div>
            <div className="tabular-nums mt-0.5 text-base font-semibold text-slate-900 dark:text-zinc-100">
              {data.works.length} <span className="text-xs font-normal text-slate-400">作</span>
              <span className="mx-1 text-xs font-normal text-slate-400">·</span>
              {(data.communityPosts || []).length} <span className="text-xs font-normal text-slate-400">笔记</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">今日生图 / 聊天</div>
            <div className="tabular-nums mt-0.5 text-base font-semibold text-slate-900 dark:text-zinc-100">
              {user.quota.imageUsedToday}/{user.quota.imageDailyLimit}
              <span className="mx-1 text-xs font-normal text-slate-400">·</span>
              {user.quota.chatUsedToday}/{user.quota.chatDailyLimit}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">累计 AI 消耗</div>
            <div className="tabular-nums mt-0.5 text-base font-semibold text-indigo-600 dark:text-indigo-400">
              {formatFenToYuan(totalCostFen)}
              <span className="ml-1.5 text-[11px] font-normal text-slate-400">{formatTokens(totalTokens)} tok</span>
            </div>
          </div>
        </div>
      </Card>

      {toast && (
        <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
          <span>{toast}</span>
          <button onClick={() => setToast('')} className="text-indigo-400 hover:text-indigo-600">×</button>
        </div>
      )}

      {/* 6 个用户专属功能 Tab */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-zinc-900">
        {[
          { id: 'profile', label: '基础资料与权益' },
          { id: 'works', label: `Ta 的喵作 (${data.works.length})` },
          { id: 'community', label: `Ta 的广场笔记 (${(data.communityPosts || []).length})` },
          { id: 'cats', label: `Ta 的喵档案 (${data.cats.length})` },
          { id: 'ai', label: 'Ta 的 AI 消耗' },
          { id: 'quota', label: '额度调整与流水' }
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id as any)}
            className={`rounded-lg px-3.5 py-1.5 font-medium transition-colors ${
              tab === item.id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab 1: 基础资料与权益 */}
      {tab === 'profile' && (
        <Card className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">用户昵称</label>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">绑定手机号（跨端合并键）</label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="未绑定" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">账号状态</label>
              <Select className="w-full" value={status} onChange={(e) => setStatus(e.target.value as any)}>
                <option value="active">正常使用 (active)</option>
                <option value="disabled">停用封禁 (disabled)</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">会员等级</label>
              <Select className="w-full" value={accountTier} onChange={(e) => setAccountTier(e.target.value as any)}>
                <option value="free">普通用户 (Free)</option>
                <option value="vip">VIP 会员（无限基础额度）</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">喵币余额</label>
              <Input type="number" min={0} value={meowCoins} onChange={(e) => setMeowCoins(Number(e.target.value))} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">连续陪伴天数</label>
              <Input type="number" min={0} value={companionDays} onChange={(e) => setCompanionDays(Number(e.target.value))} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">
                VIP 到期日期（留空表示永久有效）
              </label>
              <Input type="date" value={vipExpiresAt} onChange={(e) => setVipExpiresAt(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-zinc-400">
              <Tag className="h-3.5 w-3.5" /> 运营标签
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <Badge key={t} variant="brand">
                  {t}
                  <button onClick={() => setTags(tags.filter((item) => item !== t))} className="ml-0.5 hover:text-rose-500">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              {tags.length === 0 && <span className="text-xs text-slate-400">暂无标签</span>}
            </div>
            <div className="flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTag())}
                placeholder="输入标签如：内测种子用户 / 高活跃 / 客诉关注，回车添加"
              />
              <Button type="button" onClick={addTag}><Plus className="h-4 w-4" />添加</Button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">运营备注</label>
            <textarea
              rows={3}
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder="记录客诉背景、VIP 赠送原因、风控说明等..."
              className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-slate-600 dark:text-zinc-400">已绑定平台身份</div>
            <div className="space-y-1.5">
              {data.identities.map((idn) => (
                <div key={idn.id} className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs dark:border-zinc-800">
                  <div>
                    <Badge variant="neutral">{idn.provider}</Badge>
                    <span className="ml-2 font-mono text-[11px] text-slate-600 dark:text-zinc-400">{idn.providerUid}</span>
                  </div>
                  <span className="text-[11px] text-slate-400">最近登录 {formatDateTime(idn.lastLoginAt)}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-slate-600 dark:text-zinc-400">
              云端收货地址（{(data.addresses || []).length} 条 · 周边寄送履约）
            </div>
            <div className="space-y-1.5">
              {(data.addresses || []).map((addr) => (
                <div key={addr.id} className="rounded-lg border border-slate-200/80 px-3 py-2 text-xs dark:border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">{addr.recipientName}</span>
                      <span className="tabular-nums text-slate-500">{addr.phone}</span>
                      {addr.isDefault && <Badge variant="brand">默认</Badge>}
                      {addr.tag && <Badge variant="neutral">{addr.tag}</Badge>}
                    </div>
                    {addr.latitude && addr.longitude && (
                      <Badge variant="success">已绑定定位</Badge>
                    )}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-zinc-300">{addr.fullAddress}</div>
                </div>
              ))}
              {(data.addresses || []).length === 0 && (
                <div className="text-xs text-slate-400">该用户暂未添加收货地址</div>
              )}
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-zinc-800">
            <Button variant="primary" onClick={() => saveProfileMutation.mutate()} disabled={saveProfileMutation.isPending}>
              <Save className="h-4 w-4" />
              {saveProfileMutation.isPending ? '保存中...' : '保存用户资料'}
            </Button>
          </div>
        </Card>
      )}

      {/* Tab 2: Ta 的喵作（就地画廊展示与维护） */}
      {tab === 'works' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">该铲屎官发布的全部喵作（可直接精选、审核或编辑）</span>
            {onOpenUserWorks && (
              <button
                onClick={() => onOpenUserWorks(userId)}
                className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              >
                在全站喵作中心打开 →
              </button>
            )}
          </div>
          {data.works.length === 0 ? (
            <Card className="py-16 text-center text-xs text-slate-400">该用户暂未发布喵作</Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.works.map((w) => (
                <Card key={w.id} className="overflow-hidden">
                  <div
                    onClick={() => setEditingWork(w)}
                    className="relative aspect-[4/3] cursor-pointer bg-slate-100 dark:bg-zinc-900"
                  >
                    {w.coverUrl ? (
                      <img src={w.coverUrl} alt={w.title} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-slate-400">暂无预览图</div>
                    )}
                    <div className="absolute top-2 left-2 flex gap-1">
                      <Badge variant={w.inPlaza ? 'brand' : 'neutral'}>{w.inPlaza ? '✦ 已在广场' : '仅私有'}</Badge>
                      {w.featured && <Badge variant="warning"><Star className="h-3 w-3 fill-current" />精选</Badge>}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">{w.title}</span>
                      <span className="font-mono text-[10px] text-slate-400">{w.templateKey}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-zinc-400">{w.body || '无配文'}</p>
                    <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-zinc-800">
                      <div className="flex gap-1">
                        <button
                          onClick={() => patchWorkMutation.mutate({ id: w.id, payload: { featured: !w.featured } })}
                          className={`rounded p-1 ${w.featured ? 'text-amber-500' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800'}`}
                          title="切换精选"
                        >
                          <Star className={`h-3.5 w-3.5 ${w.featured ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          onClick={() => patchWorkMutation.mutate({ id: w.id, payload: { moderationStatus: 'approved' } })}
                          className="rounded p-1 text-slate-400 hover:text-emerald-600"
                          title="审核通过"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => patchWorkMutation.mutate({ id: w.id, payload: { moderationStatus: 'rejected' } })}
                          className="rounded p-1 text-slate-400 hover:text-rose-600"
                          title="驳回并转私密"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                        {!w.outputMime?.startsWith('video/') && (
                          <button
                            onClick={() => toggleWorkPlazaMutation.mutate({ id: w.id, published: !w.inPlaza })}
                            disabled={toggleWorkPlazaMutation.isPending}
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                              w.inPlaza
                                ? 'bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:bg-zinc-800 dark:text-zinc-300'
                                : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300'
                            }`}
                            title={w.inPlaza ? '从广场撤回为私密' : '发布到广场'}
                          >
                            {w.inPlaza ? '撤出广场' : '发广场'}
                          </button>
                        )}
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => setEditingWork(w)}>维护</Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2.5: Ta 的广场笔记 */}
      {tab === 'community' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">该铲屎官在喵广场发布的全部笔记（可直接隐藏、恢复上架或下架删除）</span>
            {onOpenUserCommunityPosts && (
              <button
                onClick={() => onOpenUserCommunityPosts(userId)}
                className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              >
                在全站广场笔记中管理 →
              </button>
            )}
          </div>
          {(data.communityPosts || []).length === 0 ? (
            <Card className="py-16 text-center text-xs text-slate-400">该用户暂未发布广场笔记</Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {(data.communityPosts || []).map((p) => {
                const statusBadge =
                  p.status === 'published'
                    ? { label: '已发布', variant: 'success' as const }
                    : p.status === 'hidden'
                      ? { label: '已隐藏', variant: 'warning' as const }
                      : { label: '已删除', variant: 'danger' as const };
                return (
                  <Card key={p.id} className="flex flex-col overflow-hidden">
                    <div className="relative aspect-[4/3] bg-slate-100 dark:bg-zinc-900">
                      {p.coverUrl ? (
                        <img src={p.coverUrl} alt={p.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-slate-400">暂无图片</div>
                      )}
                      <div className="absolute top-2 left-2 flex gap-1">
                        <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                        {p.images.length > 1 && <Badge variant="neutral">{p.images.length}图</Badge>}
                      </div>
                    </div>
                    <div className="flex flex-1 flex-col p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">{p.title}</span>
                        <Badge variant="neutral">{p.catName}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 flex-1 text-[11px] text-slate-500 dark:text-zinc-400">
                        {p.content || '无配文'}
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
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span>{formatDateTime(p.createdAt)}</span>
                        <span className="tabular-nums flex items-center gap-2">
                          <span className="inline-flex items-center gap-0.5"><Heart className="h-3 w-3" />{p.likeCount}</span>
                          <span className="inline-flex items-center gap-0.5"><Bookmark className="h-3 w-3" />{p.favoriteCount}</span>
                          <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3 w-3" />{p.commentCount}</span>
                        </span>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-zinc-800">
                        <div className="flex gap-1">
                          {p.status === 'published' ? (
                            <button
                              onClick={() => patchCommunityPostMutation.mutate({ id: p.id, payload: { status: 'hidden' } })}
                              className="rounded p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-500/15"
                              title="隐藏（广场不可见）"
                            >
                              <EyeOff className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              onClick={() => restoreCommunityPostMutation.mutate(p.id)}
                              className="rounded p-1 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-500/15"
                              title="恢复上架"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {p.status !== 'deleted' && (
                            <button
                              onClick={() => deleteCommunityPostMutation.mutate(p.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                              title="下架删除"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {onOpenUserCommunityPosts && (
                          <Button size="sm" variant="ghost" onClick={() => onOpenUserCommunityPosts(userId)}>
                            详情/评论
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Ta 的喵档案（完整图文卡片 + 一键展开 360° 工具箱全景） */}
      {tab === 'cats' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {data.cats.map((c) => (
            <Card key={c.id} className="flex flex-col justify-between p-4 transition-colors hover:border-indigo-300 dark:hover:border-indigo-500/40">
              <div className="flex items-start gap-3.5">
                {c.avatarUrl ? (
                  <img src={c.avatarUrl} alt={c.name} className="h-16 w-16 shrink-0 rounded-2xl object-cover ring-1 ring-slate-200 dark:ring-zinc-700" />
                ) : (
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800">
                    <Cat className="h-7 w-7" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{c.name}</span>
                    {c.isDefault && <Badge variant="brand">默认主角</Badge>}
                    {c.pastLifeRole && <Badge variant="vip">{c.pastLifeRole}</Badge>}
                    {c.archivedAt && <Badge variant="neutral">已归档</Badge>}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                    {[c.breed, c.coat, c.gender, c.age, c.birthday ? `生日 ${c.birthday.slice(0, 10)}` : ''].filter(Boolean).join(' · ') || '基础档案'}
                  </div>
                  {c.personality && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-zinc-300">{c.personality}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(c.traits || []).map((t) => <Badge key={t} variant="neutral">{t}</Badge>)}
                    {(c.likes || []).slice(0, 3).map((l) => <Badge key={`l-${l}`} variant="success">爱 {l}</Badge>)}
                    {(c.dislikes || []).slice(0, 2).map((d) => <Badge key={`d-${d}`} variant="danger">怕 {d}</Badge>)}
                  </div>
                  {(c.pastLifeStory || c.catchphrase) && (
                    <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:bg-zinc-900 dark:text-zinc-300">
                      {c.catchphrase && <div className="font-medium">口头禅：“{c.catchphrase}”</div>}
                      {c.pastLifeStory && <div className="mt-0.5 line-clamp-2 text-slate-400">{c.pastLifeStory}</div>}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-zinc-800">
                <div className="tabular-nums flex items-center gap-3">
                  <span>喵作 <strong>{c.workCount ?? 0}</strong></span>
                  <span>聊天 <strong>{c.chatCount ?? 0}</strong></span>
                  <span>分享码 <strong>{c.activeShareCount ?? 0}</strong></span>
                </div>
                <Button size="sm" variant="primary" onClick={() => setInspectingCatId(c.id)}>
                  查看全部图文与工具箱
                </Button>
              </div>
            </Card>
          ))}
          {data.cats.length === 0 && (
            <Card className="col-span-full py-16 text-center text-xs text-slate-400">该用户暂未创建喵档案</Card>
          )}
        </div>
      )}

      {/* Tab 4: Ta 的 AI 消耗 */}
      {tab === 'ai' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 text-sm font-semibold">
              <Coins className="h-4 w-4 text-amber-500" />
              该用户 AI 消耗拆解（按产品功能 × 模型）
            </div>
            <span className="tabular-nums text-xs text-slate-500">
              合计 {formatFenToYuan(totalCostFen)} · {formatTokens(totalTokens)} tokens
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-2.5">产品功能</th>
                  <th className="px-4 py-2.5">模型</th>
                  <th className="px-4 py-2.5 text-right">调用次数</th>
                  <th className="px-4 py-2.5 text-right">Token</th>
                  <th className="px-4 py-2.5 text-right">生图 / 视频</th>
                  <th className="px-4 py-2.5 text-right">估算费用</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {data.aiUsageBreakdown.map((r, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{FEATURE_LABELS[r.productFeature] || r.productFeature}</span>
                      <span className="ml-1 text-[10px] text-slate-400">({MODULE_LABELS[r.productModule] || r.productModule})</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{r.model}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right">{r.calls}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right">{formatTokens(r.tokens)}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right text-slate-500">
                      {r.images > 0 ? `${r.images} 张` : r.videoSeconds > 0 ? `${r.videoSeconds.toFixed(1)}s` : '—'}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-semibold">{formatFenToYuan(r.costFen)}</td>
                  </tr>
                ))}
                {data.aiUsageBreakdown.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">该用户暂无 AI 消耗记录</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Tab 5: 额度调整与流水 */}
      {tab === 'quota' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card className="space-y-4 p-5">
            <h3 className="text-sm font-semibold">人工调整额度与付费积分</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">每日生图上限</label>
                <Input type="number" min={0} value={imgLimit} onChange={(e) => setImgLimit(Number(e.target.value))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">每日聊天上限</label>
                <Input type="number" min={0} value={chatLimit} onChange={(e) => setChatLimit(Number(e.target.value))} />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">增减付费积分（正数赠送，负数扣减）</label>
                <Input type="number" value={paidDelta} onChange={(e) => setPaidDelta(Number(e.target.value))} />
              </div>
              <div className="col-span-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300">
                  <input type="checkbox" checked={resetToday} onChange={(e) => setResetToday(e.target.checked)} />
                  同时清零今日已用次数（生图 & 聊天）
                </label>
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">调整原因（必填）</label>
                <Input value={quotaReason} onChange={(e) => setQuotaReason(e.target.value)} />
              </div>
            </div>
            <Button variant="primary" onClick={() => adjustQuotaMutation.mutate()} disabled={adjustQuotaMutation.isPending}>
              <Sliders className="h-4 w-4" /> 提交额度调整
            </Button>
          </Card>

          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold">该用户的额度与喵币流水</h3>
            <div className="space-y-2">
              {data.ledger.map((l) => (
                <div key={l.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-zinc-800">
                  <div>
                    <div className="font-medium text-slate-800 dark:text-zinc-200">{l.reason}</div>
                    <div className="text-[10px] text-slate-400">{formatDateTime(l.created_at)}</div>
                  </div>
                  <span className={`tabular-nums font-semibold ${l.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {l.delta >= 0 ? `+${l.delta}` : l.delta}
                  </span>
                </div>
              ))}
              {data.ledger.length === 0 && <div className="py-10 text-center text-xs text-slate-400">暂无流水记录</div>}
            </div>
          </Card>
        </div>
      )}

      {/* 单只猫咪 360° 完整图文与工具箱全景抽屉 */}
      {inspectingCatId && (
        <CatFullDetailSheet
          userId={userId}
          catId={inspectingCatId}
          onClose={() => setInspectingCatId(null)}
          onUpdated={() => queryClient.invalidateQueries({ queryKey: ['admin-user-detail', userId] })}
        />
      )}

      {/* 就地维护单个喵作的抽屉 */}
      {editingWork && (
        <InlineWorkEditSheet
          work={editingWork}
          onClose={() => setEditingWork(null)}
          onSave={(payload) => patchWorkMutation.mutate({ id: editingWork.id, payload })}
          onDelete={() => deleteWorkMutation.mutate(editingWork.id)}
        />
      )}
    </div>
  );
}

function InlineWorkEditSheet({
  work,
  onClose,
  onSave,
  onDelete
}: {
  work: UserWorkItem;
  onClose: () => void;
  onSave: (payload: Record<string, any>) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(work.title);
  const [body, setBody] = useState(work.body || '');
  const [visibility, setVisibility] = useState(work.visibility);
  const [featured, setFeatured] = useState(work.featured);
  const [moderationStatus, setModerationStatus] = useState(work.moderationStatus);
  const [moderationNote, setModerationNote] = useState(work.moderationNote || '');

  return (
    <Sheet open onClose={onClose} title="维护该用户的喵作" subtitle={`ID: ${work.id}`} widthClass="max-w-lg">
      <div className="space-y-4">
        {work.coverUrl && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-zinc-800 dark:bg-zinc-900">
            <img src={work.coverUrl} alt={work.title} className="max-h-64 w-full object-contain" />
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">喵作标题</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">配文内容</label>
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">可见性</label>
            <Select className="w-full" value={visibility} onChange={(e) => setVisibility(e.target.value as any)}>
              <option value="public">公开 (public)</option>
              <option value="unlisted">仅链接 (unlisted)</option>
              <option value="private">私密 (private)</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">审核状态</label>
            <Select className="w-full" value={moderationStatus} onChange={(e) => setModerationStatus(e.target.value as any)}>
              <option value="approved">已通过</option>
              <option value="pending">待审核</option>
              <option value="rejected">已驳回</option>
            </Select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
          <Sparkles className="h-3.5 w-3.5 text-amber-500" /> 设为精选推荐
        </label>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">审核备注</label>
          <Input value={moderationNote} onChange={(e) => setModerationNote(e.target.value)} />
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-zinc-800">
          <Button variant="danger" onClick={onDelete}><Trash2 className="h-4 w-4" /> 下架删除</Button>
          <Button variant="primary" onClick={() => onSave({ title, body, visibility, featured, moderationStatus, moderationNote })}>
            <Save className="h-4 w-4" /> 保存变更
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
