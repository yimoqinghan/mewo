-- 用户私有业务状态：用于承接已有页面的非媒体结构化数据，服务端为唯一持久化来源。
create table if not exists user_private_state (
  user_id    uuid not null references app_user(id) on delete cascade,
  state_key  text not null,
  value_json jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, state_key),
  constraint user_private_state_key_check check (state_key ~ '^[a-z0-9][a-z0-9._-]{0,63}$')
);

create index if not exists user_private_state_updated_idx
  on user_private_state (user_id, updated_at desc);
