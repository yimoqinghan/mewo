import React, { useEffect, useState } from 'react';
import {
  Cat, LayoutDashboard, Users, Images, Coins, Package, Settings2, Globe2,
  Moon, Sun, Command, LogOut, PanelLeftClose, PanelLeft
} from 'lucide-react';
import { adminFetch, getAdminToken, setAdminToken } from './lib/api';
import { LoginPage, type AdminUser } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { GlobalUsersPage } from './pages/GlobalUsersPage';
import { UsersPage } from './pages/UsersPage';
import { ContentPage } from './pages/ContentPage';
import { AiMeteringPage } from './pages/AiMeteringPage';
import { ProductsJobsPage } from './pages/ProductsJobsPage';
import { SystemPage } from './pages/SystemPage';

interface NavItem {
  id: string;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ title: string; scope: 'global' | 'user'; items: NavItem[] }> = [
  {
    title: '全局功能模块',
    scope: 'global',
    items: [
      { id: 'dashboard', label: '运营总览', group: '全局功能模块', icon: LayoutDashboard },
      { id: 'users-global', label: '用户全局大盘', group: '全局功能模块', icon: Globe2 },
      { id: 'ai', label: 'AI 成本与灵泉', group: '全局功能模块', icon: Coins },
      { id: 'content', label: '喵作与喵档案', group: '全局功能模块', icon: Images },
      { id: 'products', label: '喵创作工坊', group: '全局功能模块', icon: Package },
      { id: 'system', label: '全局配置与权限', group: '全局功能模块', icon: Settings2 }
    ]
  },
  {
    title: '用户维度工作台',
    scope: 'user',
    items: [
      { id: 'users', label: '铲屎官 360° 视图', group: '用户维度工作台', icon: Users }
    ]
  }
];

const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
const VALID_TABS = new Set(NAV_ITEMS.map((n) => n.id));
type ContentSection = 'works' | 'community' | 'cats' | 'shares';
const VALID_CONTENT_SECTIONS = new Set<ContentSection>(['community', 'works', 'cats', 'shares']);
const BASE_PATH = (String((import.meta as any).env?.BASE_URL || '/')).replace(/\/+$/, '');

interface RouteState {
  tab: string;
  contentSection: ContentSection;
  contentUserFilter: string;
  focusedUserId: string;
}

function parseRouteFromLocation(): RouteState {
  let path = window.location.pathname;
  if (BASE_PATH && path.startsWith(BASE_PATH)) {
    path = path.slice(BASE_PATH.length);
  }
  const seg = path.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
  const tab = VALID_TABS.has(seg) ? seg : 'dashboard';
  const params = new URLSearchParams(window.location.search);
  const rawSection = params.get('section') as ContentSection | null;
  const contentSection: ContentSection = rawSection && VALID_CONTENT_SECTIONS.has(rawSection) ? rawSection : 'community';
  const userId = params.get('userId') || '';
  return {
    tab,
    contentSection,
    contentUserFilter: tab === 'content' ? userId : '',
    focusedUserId: tab === 'users' ? userId : ''
  };
}

function buildRouteUrl(state: RouteState): string {
  const params = new URLSearchParams();
  if (state.tab === 'content') {
    params.set('section', state.contentSection);
    if (state.contentUserFilter) params.set('userId', state.contentUserFilter);
  } else if (state.tab === 'users' && state.focusedUserId) {
    params.set('userId', state.focusedUserId);
  }
  const qs = params.toString();
  return `${BASE_PATH}/${state.tab}${qs ? `?${qs}` : ''}`;
}

export function App() {
  const initialRoute = parseRouteFromLocation();
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<string>(initialRoute.tab);
  const [contentUserFilter, setContentUserFilter] = useState<string>(initialRoute.contentUserFilter);
  const [contentSection, setContentSection] = useState<ContentSection>(initialRoute.contentSection);
  const [focusedUserId, setFocusedUserId] = useState<string>(initialRoute.focusedUserId);
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('yanmiao_admin_theme') === 'dark');
  const [cmdOpen, setCmdOpen] = useState(false);

  const navigateTo = (partial: Partial<RouteState>, options?: { replace?: boolean }) => {
    const next: RouteState = {
      tab: partial.tab ?? activeTab,
      contentSection: partial.contentSection ?? contentSection,
      contentUserFilter: partial.contentUserFilter !== undefined ? partial.contentUserFilter : contentUserFilter,
      focusedUserId: partial.focusedUserId !== undefined ? partial.focusedUserId : focusedUserId
    };
    setActiveTab(next.tab);
    setContentSection(next.contentSection);
    setContentUserFilter(next.contentUserFilter);
    setFocusedUserId(next.focusedUserId);
    const nextUrl = buildRouteUrl(next);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currentUrl) {
      window.history[options?.replace ? 'replaceState' : 'pushState'](null, '', nextUrl);
    }
  };

  useEffect(() => {
    const normalized = buildRouteUrl(initialRoute);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== normalized) {
      window.history.replaceState(null, '', normalized);
    }
    const onPopState = () => {
      const parsed = parseRouteFromLocation();
      setActiveTab(parsed.tab);
      setContentSection(parsed.contentSection);
      setContentUserFilter(parsed.contentUserFilter);
      setFocusedUserId(parsed.focusedUserId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('yanmiao_admin_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if (e.key === 'Escape') setCmdOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!getAdminToken()) {
      setChecking(false);
      return;
    }
    adminFetch<{ admin: AdminUser }>('/auth/me')
      .then((res) => setAdmin(res.admin))
      .catch(() => setAdminToken(null))
      .finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-400 dark:bg-zinc-950">
        正在验证管理员身份...
      </div>
    );
  }

  if (!admin) {
    return <LoginPage onSuccess={(a) => setAdmin(a)} />;
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-[#f8fafc] text-slate-900 dark:bg-[#09090b] dark:text-zinc-100">
      {/* Slim Rail Sidebar */}
      <aside
        className={`sticky top-0 flex h-screen shrink-0 flex-col border-r border-slate-200/80 bg-white transition-all duration-200 dark:border-zinc-800 dark:bg-zinc-950 ${
          collapsed ? 'w-16' : 'w-56'
        }`}
      >
        <div className="flex h-13 items-center justify-between border-b border-slate-100 px-3.5 dark:border-zinc-800/80">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Cat className="h-4 w-4" />
            </div>
            {!collapsed && (
              <div className="truncate">
                <div className="text-sm font-semibold tracking-tight">言喵控制台</div>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800"
          >
            {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-2.5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              {!collapsed && (
                <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:text-zinc-500">
                  {group.title}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      navigateTo({
                        tab: item.id,
                        contentUserFilter: item.id === 'content' ? contentUserFilter : ''
                      });
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
                    }`}
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-100 p-2.5 dark:border-zinc-800/80">
          <div className="flex items-center justify-between rounded-lg px-2 py-1.5">
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-xs font-medium">{admin.displayName}</div>
                <div className="truncate text-[10px] text-slate-400">{admin.roleCode}</div>
              </div>
            )}
            <button
              onClick={() => {
                setAdminToken(null);
                setAdmin(null);
              }}
              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
              title="退出登录"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-13 items-center justify-between border-b border-slate-200/80 bg-white/85 px-6 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/85">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <span>{currentNav.group}</span>
            <span>/</span>
            <span className="font-medium text-slate-900 dark:text-zinc-100">{currentNav.label}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
            >
              <Command className="h-3.5 w-3.5" />
              <span>快捷跳转</span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 shadow-2xs dark:bg-zinc-800">
                ⌘K
              </kbd>
            </button>
            <button
              onClick={() => setDark((v) => !v)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
              title="切换明暗主题"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-6">
          {activeTab === 'dashboard' && <DashboardPage onNavigate={(tab) => navigateTo({ tab })} />}
          {activeTab === 'users-global' && (
            <GlobalUsersPage
              onInspectUser={(uid) => {
                navigateTo({ tab: 'users', focusedUserId: uid });
              }}
            />
          )}
          {activeTab === 'users' && (
            <UsersPage
              initialUserId={focusedUserId}
              onSelectUser={(uid) => navigateTo({ tab: 'users', focusedUserId: uid }, { replace: true })}
              onOpenUserWorks={(uid) => {
                navigateTo({ tab: 'content', contentSection: 'works', contentUserFilter: uid });
              }}
              onOpenUserCommunityPosts={(uid) => {
                navigateTo({ tab: 'content', contentSection: 'community', contentUserFilter: uid });
              }}
            />
          )}
          {activeTab === 'content' && (
            <ContentPage
              initialUserId={contentUserFilter}
              initialSection={contentSection}
              onSectionChange={(sec) => navigateTo({ tab: 'content', contentSection: sec }, { replace: true })}
              onClearUserFilter={() => navigateTo({ tab: 'content', contentUserFilter: '' }, { replace: true })}
              onInspectUser={(uid) => {
                navigateTo({ tab: 'users', focusedUserId: uid });
              }}
            />
          )}
          {activeTab === 'ai' && <AiMeteringPage />}
          {activeTab === 'products' && <ProductsJobsPage />}
          {activeTab === 'system' && <SystemPage />}
        </main>
      </div>

      {/* ⌘K 全局命令面板 */}
      {cmdOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-24">
          <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px]" onClick={() => setCmdOpen(false)} />
          <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-medium text-slate-400 dark:border-zinc-800">
              快捷导航与动作（按 Esc 关闭）
            </div>
            <div className="p-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      navigateTo({ tab: item.id });
                      setCmdOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    <Icon className="h-4 w-4 text-indigo-500" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <button
                onClick={() => {
                  setDark((v) => !v);
                  setCmdOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4 text-indigo-500" />}
                <span>切换为 {dark ? '清透浅色模式' : '曜石暗黑模式'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
