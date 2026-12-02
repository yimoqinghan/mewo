-- 爱心领养增加猫咪来源区分：home（自养喵转送） / stray（救助流浪猫）
alter table adoption_post
  add column if not exists source_type text not null default 'home';

create index if not exists idx_adoption_post_source_type
  on adoption_post(source_type, status, created_at desc);
