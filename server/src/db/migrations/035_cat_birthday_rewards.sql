-- 猫咪生日提醒、仪式祝福与喵币礼金领取记录（每只猫每个公历年度严格幂等领取 1 次）
create table if not exists cat_birthday_claim (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  cat_id uuid not null references cat(id) on delete cascade,
  birth_year integer not null,
  reward_coins integer not null default 100,
  blessing_title text not null default '',
  blessing_body text not null default '',
  claimed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint cat_birthday_claim_cat_year_key unique (cat_id, birth_year)
);

create index if not exists idx_cat_birthday_claim_user_year
  on cat_birthday_claim (user_id, birth_year desc);

-- 初始化后管可配置的猫咪生日祝福与礼金参数（默认提前 7 天倒计时、生日当天赠送 100 喵币）
insert into system_config (key, value_json, description, updated_at)
values (
  'cat.birthday',
  '{"enabled": true, "countdownDays": 7, "rewardCoins": 100}'::jsonb,
  '猫咪生日提醒与生日礼金配置（倒计时天数与赠送喵币）',
  now()
)
on conflict (key) do nothing;
