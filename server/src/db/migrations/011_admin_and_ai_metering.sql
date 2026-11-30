-- ============================================================
-- 011: 后台管理平台（Yanmiao Console）与 AI 多模态计量底座
-- ============================================================

-- ---------- 1. 扩展用户与作品运营字段（向后兼容） ----------
alter table app_user
  add column if not exists admin_note text,
  add column if not exists tags text[] not null default '{}';

alter table work
  add column if not exists featured boolean not null default false,
  add column if not exists moderation_status text not null default 'approved',
  add column if not exists moderation_note text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'work_moderation_status_check'
  ) then
    alter table work
      add constraint work_moderation_status_check
      check (moderation_status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

create index if not exists work_visibility_created_idx
  on work (visibility, created_at desc) where deleted_at is null;

-- ---------- 2. 独立管理员体系与操作审计 ----------
create table if not exists admin_user (
  id             uuid primary key default gen_random_uuid(),
  username       text not null unique,
  display_name   text not null,
  email          text,
  password_hash  text not null,
  role_code      text not null default 'operator'
                 check (role_code in ('super_admin', 'operator', 'moderator', 'support', 'finance')),
  status         text not null default 'active' check (status in ('active', 'disabled')),
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists admin_refresh_token (
  id          uuid primary key default gen_random_uuid(),
  admin_id    uuid not null references admin_user(id) on delete cascade,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists admin_refresh_token_admin_idx on admin_refresh_token (admin_id);

create table if not exists admin_audit_log (
  id           uuid primary key default gen_random_uuid(),
  admin_id     uuid references admin_user(id) on delete set null,
  admin_name   text,
  action       text not null,
  target_type  text not null,
  target_id    text,
  before_json  jsonb,
  after_json   jsonb,
  reason       text,
  ip           text,
  created_at   timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx on admin_audit_log (created_at desc);
create index if not exists admin_audit_log_target_idx on admin_audit_log (target_type, target_id);

-- ---------- 3. AI 多模态消耗计量账本（用户 × 产品 × 模型） ----------
create table if not exists ai_usage_log (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid references app_user(id) on delete set null,
  cat_id               uuid references cat(id) on delete set null,
  product_module       text not null,          -- creation | companion | play | knowledge
  product_feature      text not null,          -- ai_image | special_create | pet_sticker | ai_video | voice_to_prompt | cat_chat | fortune | cat_translation
  template_key         text,
  provider             text not null,          -- lk888 | ark | openai | local_rembg
  model                text not null,
  status               text not null default 'succeeded'
                       check (status in ('succeeded', 'failed', 'blocked')),
  prompt_tokens        integer not null default 0,
  completion_tokens    integer not null default 0,
  cached_tokens        integer not null default 0,
  total_tokens         integer not null default 0,
  image_count          integer not null default 0,
  video_seconds        numeric(8,2) not null default 0,
  audio_seconds        numeric(8,2) not null default 0,
  estimated_cost_fen   numeric(12,4) not null default 0,
  upstream_cost_fen    numeric(12,4),
  latency_ms           integer,
  ref_id               text,
  provider_request_id  text,
  error_code           text,
  meta                 jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now()
);

create index if not exists idx_ai_usage_created on ai_usage_log (created_at desc);
create index if not exists idx_ai_usage_user_created on ai_usage_log (user_id, created_at desc);
create index if not exists idx_ai_usage_product on ai_usage_log (product_module, product_feature, created_at desc);
create index if not exists idx_ai_usage_model on ai_usage_log (model, created_at desc);

-- ---------- 4. AI 模型版本化定价表 ----------
create table if not exists ai_model_pricing (
  id                  uuid primary key default gen_random_uuid(),
  provider            text not null default 'lk888',
  model               text not null,
  display_name        text,
  billing_mode        text not null default 'token'
                      check (billing_mode in ('token', 'per_image', 'per_video_sec', 'per_audio_min', 'per_call')),
  input_price_per_1m  numeric(12,4) not null default 0, -- 每百万输入 Token（人民币分）
  output_price_per_1m numeric(12,4) not null default 0, -- 每百万输出 Token（人民币分）
  unit_price_fen      numeric(12,4) not null default 0, -- 每张/每秒/每分钟/每次（人民币分）
  effective_from      timestamptz not null default now(),
  is_active           boolean not null default true,
  note                text,
  updated_at          timestamptz not null default now()
);

create unique index if not exists ai_model_pricing_unique_active
  on ai_model_pricing (provider, model) where is_active = true;

-- 预置常用灵泉模型参考定价（可在后台随时调整）
insert into ai_model_pricing (provider, model, display_name, billing_mode, input_price_per_1m, output_price_per_1m, unit_price_fen, note)
values
  ('lk888', 'kimi-k3', 'Kimi K3', 'token', 400, 1600, 0, '参考价：¥4/¥16 每百万 Token'),
  ('lk888', 'tt-6-luna', '混元 4', 'token', 300, 1200, 0, '参考价：¥3/¥12 每百万 Token'),
  ('lk888', 'qwen4-max', '千问 4 Max', 'token', 400, 1600, 0, '参考价：¥4/¥16 每百万 Token'),
  ('lk888', 'hy4-flash', '混元 4 Flash', 'token', 50, 200, 0, '参考价：¥0.5/¥2 每百万 Token'),
  ('lk888', 'kimi-k3.1-pro', 'Kimi K3.1 Pro', 'token', 600, 2400, 0, '参考价：¥6/¥24 每百万 Token'),
  ('lk888', 'deepseek-v4.1-flash', 'DS-V4.1-Flash', 'token', 100, 300, 0, '参考价：¥1/¥3 每百万 Token'),
  ('lk888', 'gpt-image-2.5-sunburst', 'GPT Image 2.5', 'per_image', 0, 0, 25, '参考价：¥0.25/张'),
  ('lk888', 'tt-image-2.6', 'TT Image 2.6', 'per_image', 0, 0, 18, '参考价：¥0.18/张'),
  ('lk888', 'doubao-seedream-4-0-250828', '即梦 Seedream 4.0', 'per_image', 0, 0, 20, '参考价：¥0.20/张'),
  ('lk888', 'minimax-h3', 'MiniMax H3 视频', 'per_video_sec', 0, 0, 35, '参考价：¥0.35/秒'),
  ('lk888', 'hailuo-h3-cankaosheng', '海螺 H3 参考生', 'per_video_sec', 0, 0, 35, '参考价：¥0.35/秒'),
  ('lk888', 'seedance-2.5-guanfang-anmiao', 'SD 2.5 满血版按秒', 'per_video_sec', 0, 0, 50, '参考价：¥0.50/秒'),
  ('lk888', 'hailuo-h3-quannengcankao', '海螺 H3 全能参考', 'per_video_sec', 0, 0, 40, '参考价：¥0.40/秒'),
  ('lk888', 'gpt-4o-mini-transcribe', '语音转写 ASR', 'per_audio_min', 0, 0, 5, '参考价：¥0.05/分钟')
on conflict do nothing;

-- ---------- 5. 上游网关（may.lk888.ai/api/rankings）账单与模型消耗快照 ----------
create table if not exists upstream_billing_snapshot (
  id                  uuid primary key default gen_random_uuid(),
  provider            text not null default 'lk888',
  stat_date           date not null default current_date,
  model               text not null,
  request_count       integer not null default 0,
  total_tokens        bigint not null default 0,
  upstream_spend_fen  numeric(14,4) not null default 0,
  local_estimated_fen numeric(14,4) not null default 0,
  raw_payload         jsonb not null default '{}'::jsonb,
  synced_at           timestamptz not null default now(),
  constraint upstream_billing_snapshot_unique unique (provider, stat_date, model)
);

create index if not exists idx_upstream_billing_date on upstream_billing_snapshot (stat_date desc);

-- ---------- 6. 动态配置中心与用户反馈 ----------
create table if not exists system_config (
  key          text primary key,
  value_json   jsonb not null default '{}'::jsonb,
  description  text,
  updated_by   uuid references admin_user(id) on delete set null,
  updated_at   timestamptz not null default now()
);

create table if not exists user_feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references app_user(id) on delete set null,
  category    text not null default 'suggestion',
  content     text not null,
  contact     text,
  status      text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  reply       text,
  handled_by  uuid references admin_user(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_user_feedback_status on user_feedback (status, created_at desc);
