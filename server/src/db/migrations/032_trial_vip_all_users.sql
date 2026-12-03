-- 试运行阶段：将现有所有用户统一升级为 VIP（无限使用），不删除任何额度与次数限制逻辑，便于后续随时切回。
update app_user
set account_tier = 'vip',
    vip_expires_at = null,
    updated_at = now()
where account_tier <> 'vip'
   or vip_expires_at is not null;
