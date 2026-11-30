-- 全平台社媒一键分发记录与推广归因表（支撑传播统计与内容变现分润底座）

create table if not exists social_share_record (
  id uuid primary key default gen_random_uuid(),
  share_code text not null unique,
  user_id uuid references app_user(id) on delete set null,
  target_type text not null check (target_type in ('work', 'post', 'cat', 'notice')),
  target_id text not null,
  cat_id uuid references cat(id) on delete set null,
  platform text not null check (platform in ('wechat_friend', 'wechat_moments', 'xiaohongshu', 'douyin', 'weibo', 'poster')),
  generated_caption text not null default '',
  hashtags text[] not null default '{}',
  protocol_mode text not null default 'pack_and_paste',
  clicks integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_social_share_user
  on social_share_record (user_id, created_at desc);

create index if not exists idx_social_share_platform
  on social_share_record (platform, created_at desc);
