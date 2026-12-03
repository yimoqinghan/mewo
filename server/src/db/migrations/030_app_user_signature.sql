alter table app_user
  add column if not exists signature text not null default '';
