-- 将现有已生成的视频类喵作统一初始化为已发布（public）状态，以便在「喵视频」中展示；后续新视频默认私有，由用户主动发布。
update work w
set visibility = 'public'
from generation_job j
where j.id = w.job_id
  and j.result->>'mime' = 'video/mp4'
  and w.deleted_at is null
  and w.visibility <> 'public';
