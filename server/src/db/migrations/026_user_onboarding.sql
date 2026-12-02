-- 云端持久化记录用户是否已完成/跳过首页新手引导，避免清缓存或换设备后重复弹出
alter table app_user
  add column if not exists onboarding_completed_at timestamptz;

-- 历史已建过猫咪档案的老用户自动标记为已完成新手引导
update app_user u
set onboarding_completed_at = now()
where onboarding_completed_at is null
  and exists (select 1 from cat c where c.user_id = u.id);
