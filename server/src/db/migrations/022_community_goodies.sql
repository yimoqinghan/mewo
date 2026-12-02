-- 喵广场「好物推荐分享」P1 扩展字段：区分普通晒喵帖与结构化好物测评帖
alter table community_post
  add column if not exists post_type text not null default 'normal'
    check (post_type in ('normal', 'goodie')),
  add column if not exists goodie_meta jsonb;

create index if not exists idx_community_post_type_published
  on community_post (post_type, created_at desc)
  where status = 'published';
