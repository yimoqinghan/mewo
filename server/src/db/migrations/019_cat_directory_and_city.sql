-- 019: 入驻喵图鉴（基础公开名片）、感兴趣互动消息、用户城市位置（仅存城市级，不暴露精确位置）

alter table app_user
  add column if not exists city text not null default '',
  add column if not exists province text not null default '',
  add column if not exists city_updated_at timestamptz;

create index if not exists idx_app_user_city on app_user (city) where city <> '';

-- 猫咪被表达「感兴趣」记录（含留言、已读态，供喵主人在消息箱查看）
create table if not exists cat_interest (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references app_user(id) on delete cascade,
  from_cat_id uuid references cat(id) on delete set null,
  target_cat_id uuid not null references cat(id) on delete cascade,
  target_user_id uuid not null references app_user(id) on delete cascade,
  message text not null default '',
  is_same_name boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (from_user_id, target_cat_id)
);

create index if not exists idx_cat_interest_target_user
  on cat_interest (target_user_id, created_at desc);

create index if not exists idx_cat_interest_target_cat
  on cat_interest (target_cat_id, created_at desc);

create index if not exists idx_cat_interest_unread
  on cat_interest (target_user_id, read_at)
  where read_at is null;
