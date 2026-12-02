-- 猫咪真实生活照相册表：独立于 AI 创作作品，持久化记录猫咪真实日常
create table if not exists cat_life_photo (
  id uuid primary key default gen_random_uuid(),
  cat_id uuid not null references cat(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  asset_id uuid not null references asset(id) on delete cascade,
  caption text not null default '',
  taken_at date,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_cat_life_photo_cat
  on cat_life_photo (cat_id, created_at desc)
  where deleted_at is null;

create index if not exists idx_cat_life_photo_user
  on cat_life_photo (user_id, created_at desc)
  where deleted_at is null;
