-- 新版首页聚光灯引导（v2）上线：重置历史自动回填的完成标记，让老用户升级后也能完整体验一次
update app_user
set onboarding_completed_at = null
where onboarding_completed_at is not null;
