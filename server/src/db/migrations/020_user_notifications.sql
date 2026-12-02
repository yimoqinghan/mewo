-- 020: 统一用户消息通知中心（赞评互动 / 结交与好感 / 互助求助 / 官方通知）

create table if not exists user_notification (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  category text not null check (category in ('interaction', 'social', 'notice', 'system')),
  type text not null,
  actor_user_id uuid references app_user(id) on delete set null,
  title text not null default '',
  body text not null default '',
  ref_type text not null default '',
  ref_id uuid,
  meta jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_notification_list
  on user_notification (user_id, created_at desc)
  where deleted_at is null;

create index if not exists idx_user_notification_unread
  on user_notification (user_id, category)
  where deleted_at is null and read_at is null;
