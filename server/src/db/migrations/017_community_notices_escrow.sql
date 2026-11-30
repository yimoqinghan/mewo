-- 喵互助公共公告（求寄养 / 一起玩 / 求助 / 拼团换粮等）与喵币冻结托管

alter table app_user
  add column if not exists frozen_meow_coins integer not null default 0;

create table if not exists community_notice (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  cat_id uuid references cat(id) on delete set null,
  notice_type text not null check (notice_type in ('foster', 'playdate', 'help', 'share_supply', 'other')),
  title text not null,
  content text not null,
  location_text text not null default '',
  time_window text not null default '',
  image_asset_ids uuid[] not null default '{}',
  reward_coins integer not null default 0 check (reward_coins >= 0),
  escrow_status text not null default 'none' check (escrow_status in ('none', 'frozen', 'paid', 'released')),
  winner_user_id uuid references app_user(id) on delete set null,
  comment_count integer not null default 0,
  status text not null default 'open' check (status in ('open', 'completed', 'closed')),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_community_notice_feed
  on community_notice (status, created_at desc);

create index if not exists idx_community_notice_type
  on community_notice (notice_type, status, created_at desc);

create index if not exists idx_community_notice_user
  on community_notice (user_id, created_at desc);

create table if not exists community_notice_comment (
  id uuid primary key default gen_random_uuid(),
  notice_id uuid not null references community_notice(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  content text not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_notice_comment_list
  on community_notice_comment (notice_id, created_at asc);
