-- 喵广场社区作品与互动表 + 猫咪亲密关系（喵缘羁绊）表

create table if not exists community_post (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  cat_id uuid not null references cat(id) on delete cascade,
  work_id uuid references work(id) on delete set null,
  title text not null default '',
  content text not null default '',
  tags text[] not null default '{}',
  image_asset_ids uuid[] not null default '{}',
  cover_aspect_ratio real not null default 1.25,
  like_count integer not null default 0,
  favorite_count integer not null default 0,
  comment_count integer not null default 0,
  status text not null default 'published' check (status in ('published', 'hidden', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_community_post_feed
  on community_post (status, created_at desc);

create index if not exists idx_community_post_user
  on community_post (user_id, created_at desc);

create index if not exists idx_community_post_cat
  on community_post (cat_id, created_at desc);

create table if not exists community_post_like (
  post_id uuid not null references community_post(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists idx_community_like_user
  on community_post_like (user_id, created_at desc);

create table if not exists community_post_favorite (
  post_id uuid not null references community_post(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists idx_community_fav_user
  on community_post_favorite (user_id, created_at desc);

create table if not exists community_post_comment (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references community_post(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  content text not null,
  reply_to_comment_id uuid references community_post_comment(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_comment_post
  on community_post_comment (post_id, created_at asc);

create table if not exists user_follow (
  follower_id uuid not null references app_user(id) on delete cascade,
  followee_id uuid not null references app_user(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id)
);

create index if not exists idx_user_follow_follower
  on user_follow (follower_id, created_at desc);

-- 猫咪亲密关系（喵缘羁绊）
create table if not exists cat_bond (
  id uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null references app_user(id) on delete cascade,
  requester_cat_id uuid not null references cat(id) on delete cascade,
  target_user_id uuid not null references app_user(id) on delete cascade,
  target_cat_id uuid not null references cat(id) on delete cascade,
  pair_key text not null,
  relation_type text not null check (relation_type in ('cp', 'bestie', 'sibling', 'mentor', 'neighbor')),
  custom_title text not null default '',
  message text not null default '',
  source_post_id uuid references community_post(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'dissolved')),
  intimacy_score integer not null default 100,
  last_interact_date_a text,
  last_interact_date_b text,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_cat_bond_active_pair
  on cat_bond (pair_key)
  where status in ('pending', 'accepted');

create index if not exists idx_cat_bond_requester
  on cat_bond (requester_user_id, status, updated_at desc);

create index if not exists idx_cat_bond_target
  on cat_bond (target_user_id, status, updated_at desc);
