-- 爱心领养完整闭环：领养帖 + 诚意申请单 + 公开留言 + 全服祝福
create table if not exists adoption_post (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  cat_id uuid references cat(id) on delete set null,
  cat_name text not null,
  breed text not null default '可爱小猫咪',
  gender text not null default '小公主',
  age_text text not null default '年龄待沟通',
  city text not null default '上海',
  photo_asset_ids uuid[] not null default '{}',
  health_tags text[] not null default '{}',
  requirements text[] not null default '{}',
  reason text not null,
  contact_hint text not null default '请在评论区留言联系',
  status text not null default 'open' check (status in ('open', 'matching', 'adopted', 'closed')),
  matched_application_id uuid,
  adopter_user_id uuid references app_user(id) on delete set null,
  owner_confirmed_at timestamptz,
  adopter_confirmed_at timestamptz,
  adopted_at timestamptz,
  certificate_no text,
  blessing_count int not null default 0,
  comment_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_adoption_post_status_created
  on adoption_post (status, created_at desc)
  where deleted_at is null;

create index if not exists idx_adoption_post_city
  on adoption_post (city, created_at desc)
  where deleted_at is null;

create table if not exists adoption_application (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references adoption_post(id) on delete cascade,
  applicant_user_id uuid not null references app_user(id) on delete cascade,
  city text not null default '',
  housing_info text not null default '',
  experience text not null default '',
  contact_info text not null default '',
  message text not null default '',
  status text not null default 'pending' check (status in ('pending', 'selected', 'rejected', 'canceled', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, applicant_user_id)
);

create index if not exists idx_adoption_app_post
  on adoption_application (post_id, created_at desc);

create table if not exists adoption_comment (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references adoption_post(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_adoption_comment_post
  on adoption_comment (post_id, created_at asc)
  where deleted_at is null;

create table if not exists adoption_blessing (
  post_id uuid not null references adoption_post(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
