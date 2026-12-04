-- 寻喵地图公共喵迹与星探榜：全服共享点位 + 偶遇留言
create table if not exists trace_record (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  city text not null default '',
  district text not null default '',
  spot_name text not null default '',
  location_label text not null default '',
  latitude double precision not null,
  longitude double precision not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  photo_asset_ids uuid[] not null default '{}',
  cover_index int not null default 0,
  nickname text not null default '',
  behavior text not null default '街头偶遇',
  note text not null default '',
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_trace_record_public_recorded
  on trace_record (recorded_at desc)
  where deleted_at is null and visibility = 'public';

create index if not exists idx_trace_record_user_recorded
  on trace_record (user_id, recorded_at desc)
  where deleted_at is null;

create index if not exists idx_trace_record_city_recorded
  on trace_record (city, recorded_at desc)
  where deleted_at is null and visibility = 'public';

create table if not exists trace_comment (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references trace_record(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_trace_comment_record_created
  on trace_comment (record_id, created_at desc)
  where deleted_at is null;
