-- 服务端可动态配置与上下架的每日福利活动任务表
create table if not exists welfare_task (
  id text primary key,
  title text not null,
  description text not null default '',
  tag text not null default '',
  category text not null default 'daily', -- daily | activity | growth
  theme text not null default 'amber',    -- amber | peach | mint | lavender
  icon_type text not null default 'spark', -- camera | spark | gift | paw | star
  reward integer not null default 20,
  action_text text not null default '去完成',
  action_type text not null default 'navigate', -- navigate | claim | share
  target_url text not null default '',
  frequency text not null default 'daily', -- daily | once
  is_featured boolean not null default false,
  is_enabled boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_welfare_task_active
  on welfare_task (is_enabled, sort_order, created_at);

insert into welfare_task (
  id, title, description, tag, category, theme, icon_type,
  reward, action_text, action_type, target_url, frequency,
  is_featured, is_enabled, sort_order
) values
  (
    'create',
    '开启一次创作',
    '拍一张猫咪照片，定格今日灵感',
    'AI 创作',
    'daily',
    'peach',
    'camera',
    30,
    '去创作',
    'navigate',
    '/subpackages/creation/capture/capture?target=welfare',
    'daily',
    false,
    true,
    10
  ),
  (
    'feedback',
    '参与一次共创',
    '提个脑洞或建议，帮言喵变更好',
    '产品共创',
    'daily',
    'amber',
    'spark',
    20,
    '去共创',
    'navigate',
    '/pages/feedback/feedback?type=suggestion',
    'daily',
    false,
    true,
    20
  )
on conflict (id) do nothing;
