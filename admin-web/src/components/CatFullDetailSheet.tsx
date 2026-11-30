import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Cat, Sparkles, Image as ImageIcon, MessageCircle, Share2, Wrench,
  Cloud, Smartphone, Heart, ThumbsDown, Lock
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatDateTime, formatFenToYuan } from '../lib/format';
import { Badge, Card, Sheet } from './ui';

interface CatFullResponse {
  cat: {
    id: string;
    name: string;
    gender: string;
    age: string;
    birthday: string;
    breed: string;
    coat: string;
    traits: string[];
    personality: string;
    likes: string[];
    dislikes: string[];
    avatarUrl: string | null;
    isDefault: boolean;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  persona: {
    pastLifeRole: string;
    pastLifeStory: string;
    speechStyle: string;
    catchphrase: string;
    promptSnippet: string;
    voiceId: string;
    status: string;
  };
  avatar3dHistory: Array<{ workId: string; assetId: string; url: string; createdAt: string }>;
  inputAssets: Array<{ assetId: string; url: string }>;
  works: Array<{
    id: string;
    templateKey: string;
    title: string;
    body: string;
    coverUrl: string | null;
    outputMime: string;
    visibility: string;
    featured: boolean;
    moderationStatus: string;
    createdAt: string;
  }>;
  recentChats: Array<{ id: string; role: 'user' | 'assistant'; content: string; model: string | null; created_at: string }>;
  totalChats: number;
  shares: Array<{ id: string; shareCode: string; status: string; expiresAt: string; createdAt: string }>;
  toolboxModules: Array<{
    key: string;
    module: string;
    name: string;
    storage: 'cloud' | 'preview_mock' | 'local_device';
    count: number;
    calls: number;
    costFen: number;
  }>;
}

function ReadonlyField({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-900/50">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-1 text-xs font-medium text-slate-800 dark:text-zinc-200">
        {value && String(value).trim() ? value : '未填写'}
      </div>
    </div>
  );
}

export function CatFullDetailSheet({
  userId,
  catId,
  onClose
}: {
  userId: string;
  catId: string;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const [tab, setTab] = useState<'profile' | 'toolbox' | 'works' | 'gallery' | 'chats'>('profile');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-cat-full', userId, catId],
    queryFn: () => adminFetch<CatFullResponse>(`/users/${userId}/cats/${catId}/full`)
  });

  const displayBreed = data?.cat.breed || (data?.cat.traits?.[0] ? `${data.cat.traits[0]}（特征）` : '');

  return (
    <Sheet
      open
      onClose={onClose}
      title={data ? `喵档案全景 · ${data.cat.name}` : '加载猫咪全景档案...'}
      subtitle={
        data
          ? `${[displayBreed, data.cat.coat, data.cat.gender, data.cat.age].filter(Boolean).join(' · ') || '基础档案'} · 建档于 ${formatDateTime(data.cat.createdAt)}`
          : undefined
      }
      widthClass="max-w-4xl"
    >
      {isLoading || !data ? (
        <div className="py-16 text-center text-xs text-slate-400">正在加载该猫咪的全部图文与工具箱数据...</div>
      ) : (
        <div className="space-y-5">
          {/* 顶部猫咪视觉头卡（只读展示） */}
          <Card className="flex flex-wrap items-center gap-4 p-4">
            {data.cat.avatarUrl ? (
              <img src={data.cat.avatarUrl} alt={data.cat.name} className="h-20 w-20 rounded-2xl object-cover ring-1 ring-slate-200 dark:ring-zinc-700" />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800">
                <Cat className="h-8 w-8" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-slate-900 dark:text-zinc-50">{data.cat.name}</span>
                {data.cat.isDefault && <Badge variant="brand">默认主角</Badge>}
                {data.persona.pastLifeRole && <Badge variant="vip">前世：{data.persona.pastLifeRole}</Badge>}
                {data.cat.archivedAt && <Badge variant="neutral">已归档</Badge>}
                <Badge variant="neutral"><Lock className="h-2.5 w-2.5" /> 仅只读查看</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(data.cat.traits || []).map((t) => <Badge key={t} variant="neutral">{t}</Badge>)}
                {(data.cat.likes || []).map((l) => (
                  <Badge key={`like-${l}`} variant="success"><Heart className="h-2.5 w-2.5" />爱 {l}</Badge>
                ))}
                {(data.cat.dislikes || []).map((d) => (
                  <Badge key={`dis-${d}`} variant="danger"><ThumbsDown className="h-2.5 w-2.5" />怕 {d}</Badge>
                ))}
              </div>
              {data.persona.catchphrase && (
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  口头禅：“{data.persona.catchphrase}”
                </div>
              )}
            </div>
            {data.avatar3dHistory[0] && (
              <div className="text-center">
                <img
                  src={data.avatar3dHistory[0].url}
                  alt="数字猫形象"
                  className="h-20 w-20 rounded-2xl border border-indigo-200 bg-indigo-50/40 object-contain p-1 dark:border-indigo-500/30"
                />
                <div className="mt-1 text-[10px] text-slate-400">当前数字形象</div>
              </div>
            )}
          </Card>

          {/* 5 个猫咪维度子 Tab */}
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-zinc-900">
            {[
              { id: 'profile', label: '完整图文资料与人设', icon: Cat },
              { id: 'toolbox', label: 'C 端工具箱全景', icon: Wrench },
              { id: 'works', label: `该猫喵作 (${data.works.length})`, icon: Sparkles },
              { id: 'gallery', label: `原图与形象库 (${data.inputAssets.length + data.avatar3dHistory.length})`, icon: ImageIcon },
              { id: 'chats', label: `聊天(${data.totalChats}) & 分享(${data.shares.length})`, icon: MessageCircle }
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

          {/* Tab 1: 完整图文资料（严格只读，不可在后台篡改用户猫咪资料） */}
          {tab === 'profile' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <ReadonlyField label="猫咪名字" value={data.cat.name} />
                <ReadonlyField label="品种" value={data.cat.breed} />
                <ReadonlyField label="毛色" value={data.cat.coat} />
                <ReadonlyField label="性别" value={data.cat.gender} />
                <ReadonlyField label="年龄（按出生日期自动计算）" value={data.cat.age} />
                <ReadonlyField label="出生日期" value={data.cat.birthday ? data.cat.birthday.slice(0, 10) : ''} />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <ReadonlyField label="外貌 / 特征标签" value={(data.cat.traits || []).join('、')} />
                <ReadonlyField label="喜欢的事物" value={(data.cat.likes || []).join('、')} />
                <ReadonlyField label="讨厌的事物" value={(data.cat.dislikes || []).join('、')} />
              </div>

              <ReadonlyField label="性格特点" value={data.cat.personality} />

              <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4 dark:border-indigo-500/20 dark:bg-indigo-500/5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">前世今生与人格底座</span>
                  <Badge variant="neutral">{data.persona.status === 'confirmed' ? '已确认' : '草稿'}</Badge>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <ReadonlyField label="拟人 / 前世角色" value={data.persona.pastLifeRole} />
                  <ReadonlyField label="说话风格" value={data.persona.speechStyle} />
                  <ReadonlyField label="专属口头禅" value={data.persona.catchphrase} />
                </div>
                <ReadonlyField label="前世今生故事" value={data.persona.pastLifeStory} />
                <ReadonlyField label="补充角色约束（Prompt Snippet）" value={data.persona.promptSnippet} />
              </div>
            </div>
          )}

          {/* Tab 2: C 端工具箱全景 */}
          {tab === 'toolbox' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.toolboxModules.map((m) => (
                <Card key={m.key} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="brand">{m.module}</Badge>
                    {m.storage === 'cloud' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                        <Cloud className="h-3 w-3" /> 云端同步
                      </span>
                    ) : m.storage === 'preview_mock' ? (
                      <span className="text-[10px] text-amber-500">预览模式</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                        <Smartphone className="h-3 w-3" /> 仅存用户本地设备
                      </span>
                    )}
                  </div>
                  <div className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-zinc-100">{m.name}</div>
                  {m.storage === 'local_device' ? (
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                      按隐私保护原则，日历、养猫账本、养护提醒、喵迹地图与赛博祈福当前仅保存在用户小程序本地存储，未上传云端。
                    </p>
                  ) : (
                    <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-2.5 text-xs dark:border-zinc-800">
                      <span className="tabular-nums text-slate-600 dark:text-zinc-300">
                        产出/记录 <strong className="text-slate-900 dark:text-zinc-100">{m.count}</strong> 条
                      </span>
                      <span className="tabular-nums font-medium text-indigo-600 dark:text-indigo-400">
                        {formatFenToYuan(m.costFen)}
                      </span>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}

          {/* Tab 3: 该猫全部喵作 */}
          {tab === 'works' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.works.map((w) => (
                <Card key={w.id} className="overflow-hidden">
                  <div className="aspect-[4/3] bg-slate-100 dark:bg-zinc-900">
                    {w.coverUrl ? (
                      <img src={w.coverUrl} alt={w.title} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-slate-400">无预览图</div>
                    )}
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">{w.title}</span>
                      <Badge variant={w.visibility === 'public' ? 'success' : 'neutral'}>{w.visibility}</Badge>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-zinc-400">
                      {w.body || '无配文内容'}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                      <span className="font-mono">{w.templateKey}</span>
                      <span>{formatDateTime(w.createdAt)}</span>
                    </div>
                  </div>
                </Card>
              ))}
              {data.works.length === 0 && (
                <Card className="col-span-full py-12 text-center text-xs text-slate-400">这只猫咪暂无生成的喵作</Card>
              )}
            </div>
          )}

          {/* Tab 4: 上传原图与 3D 形象图集 */}
          {tab === 'gallery' && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  数字猫 / 3D 立绘形象历史 ({data.avatar3dHistory.length})
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {data.avatar3dHistory.map((item) => (
                    <Card key={item.assetId} className="overflow-hidden p-2">
                      <img src={item.url} alt="" className="aspect-square w-full rounded-lg bg-slate-50 object-contain dark:bg-zinc-900" />
                      <div className="mt-1 text-center text-[10px] text-slate-400">{formatDateTime(item.createdAt)}</div>
                    </Card>
                  ))}
                  {data.avatar3dHistory.length === 0 && (
                    <div className="col-span-full text-xs text-slate-400">暂未生成数字猫 3D 立绘形象</div>
                  )}
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  上传的猫咪原图与创作参考图 ({data.inputAssets.length})
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {data.inputAssets.map((item) => (
                    <Card key={item.assetId} className="overflow-hidden p-1.5">
                      <img src={item.url} alt="" className="aspect-square w-full rounded-lg object-cover" />
                    </Card>
                  ))}
                  {data.inputAssets.length === 0 && (
                    <div className="col-span-full text-xs text-slate-400">暂无关联的上传参考原图</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab 5: 人猫聊天图文 & 分享码 */}
          {tab === 'chats' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Card className="p-4 lg:col-span-2">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold">云端人猫对话记录（最近 30 条 / 共 {data.totalChats} 条）</span>
                </div>
                <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                  {data.recentChats.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl px-3.5 py-2.5 text-xs ${
                        m.role === 'user'
                          ? 'ml-8 bg-indigo-50 text-slate-800 dark:bg-indigo-500/15 dark:text-zinc-100'
                          : 'mr-8 border border-slate-100 bg-slate-50 text-slate-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                        <span>{m.role === 'user' ? '铲屎官' : `猫咪 · ${data.cat.name}`}</span>
                        <span>{m.model ? `${m.model} · ` : ''}{formatDateTime(m.created_at)}</span>
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                    </div>
                  ))}
                  {data.recentChats.length === 0 && (
                    <div className="py-12 text-center text-xs text-slate-400">暂无云端聊天记录</div>
                  )}
                </div>
              </Card>

              <Card className="p-4">
                <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold">
                  <Share2 className="h-3.5 w-3.5 text-indigo-500" />
                  喵卡片扫码分享 ({data.shares.length})
                </div>
                <div className="space-y-2">
                  {data.shares.map((s) => (
                    <div key={s.id} className="rounded-lg border border-slate-100 p-2.5 text-xs dark:border-zinc-800">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">{s.shareCode}</span>
                        <Badge variant={s.status === 'active' ? 'success' : 'neutral'}>{s.status}</Badge>
                      </div>
                      <div className="mt-1 text-[10px] text-slate-400">
                        创建 {formatDateTime(s.createdAt)} · 失效 {formatDateTime(s.expiresAt)}
                      </div>
                    </div>
                  ))}
                  {data.shares.length === 0 && (
                    <div className="py-10 text-center text-xs text-slate-400">暂未生成公开分享码</div>
                  )}
                </div>
              </Card>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
