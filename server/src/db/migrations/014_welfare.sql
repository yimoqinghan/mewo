-- 每日福利账户状态（余额统一以 app_user.meow_coins 为准）与喵币流水
create table if not exists user_welfare_account (
  user_id uuid primary key references app_user(id) on delete cascade,
  total_earned integer not null default 0,
  streak integer not null default 0,
  last_check_in_date text,
  share_code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists user_welfare_transaction (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  amount integer not null,
  label text not null,
  source text not null,
  biz_key text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_welfare_tx_user_biz
  on user_welfare_transaction (user_id, biz_key)
  where biz_key is not null;

create index if not exists idx_welfare_tx_user_time
  on user_welfare_transaction (user_id, created_at desc);
