-- 用户收货地址表（用于周边文创寄送与本地生活履约）
create table if not exists user_address (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references app_user(id) on delete cascade,
  recipient_name  text not null,
  phone           text not null,
  province        text not null default '',
  city            text not null default '',
  district        text not null default '',
  detail_address  text not null,
  latitude        double precision,
  longitude       double precision,
  tag             text not null default '',
  is_default      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists user_address_user_idx
  on user_address (user_id, is_default desc, updated_at desc);

create unique index if not exists user_address_one_default_idx
  on user_address (user_id) where is_default = true;
