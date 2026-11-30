import React, { useState } from 'react';
import { Cat, Lock, User, ArrowRight, Sparkles } from 'lucide-react';
import { adminFetch, setAdminToken } from '../lib/api';
import { Button, Input } from '../components/ui';

export interface AdminUser {
  id: string;
  username: string;
  displayName: string;
  email?: string | null;
  roleCode: string;
}

export function LoginPage({ onSuccess }: { onSuccess: (admin: AdminUser) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await adminFetch<{ accessToken: string; admin: AdminUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      setAdminToken(data.accessToken);
      onSuccess(data.admin);
    } catch (err: any) {
      setError(err?.message || '登录失败，请检查账号密码');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 px-4 dark:bg-zinc-950">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[680px] -translate-x-1/2 rounded-full bg-indigo-500/10 blur-3xl dark:bg-indigo-500/15" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/25">
            <Cat className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            言喵控制台
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Yanmiao Console · 用户、内容与 AI 成本运营中枢
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200/90 bg-white/90 p-6 shadow-sm backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/80"
        >
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-zinc-300">
                管理员账号
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入管理员用户名"
                  className="pl-9"
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-zinc-300">
                密码
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  className="pl-9"
                  autoComplete="current-password"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" className="w-full" disabled={loading}>
              {loading ? '正在验证...' : '登录控制台'}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          <div className="mt-5 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:bg-zinc-800/60 dark:text-zinc-400">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span>开发环境首次登录自动初始化账号：admin / yanmiao123</span>
          </div>
        </form>
      </div>
    </div>
  );
}
