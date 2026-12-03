-- 清理历史误存到 app_user.avatar_url 的 COS 临时签名 URL，还原为纯对象键 u/...
update app_user
set avatar_url = regexp_replace(avatar_url, '^https?://[^/]+/(u/[^?#]+).*$', '\1')
where avatar_url ~ '^https?://[^/]+\.(myqcloud\.com|missmeow\.net)/u/';
