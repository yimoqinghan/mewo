-- 为 GIF 动图资源增加极轻量 H.264 MP4 预览键，解决 iOS 微信 WebView <image> 动图静止问题
-- 原始 .gif 仍完整保存在 object_key 中，用于保存相册、分享与大图预览
alter table asset
  add column if not exists preview_mp4_key text;
