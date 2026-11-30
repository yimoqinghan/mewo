-- 服务端维护用户的喵币余额与连续陪伴天数
alter table app_user
  add column if not exists meow_coins integer not null default 0,
  add column if not exists companion_days integer not null default 1;
