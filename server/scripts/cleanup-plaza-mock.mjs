/**
 * 一键清理所有广场 Mock 测试账号及其关联猫咪、作品、点赞、评论与 COS 资产记录
 * 仅删除 user_identity.provider = 'plaza_mock' 的测试账号，绝不影响真实用户
 */
import 'dotenv/config';
import { query, pool } from '../src/db/pool.js';

async function main() {
  const res = await query(
    `delete from app_user
     where id in (
       select user_id from user_identity where provider = 'plaza_mock'
     )
     returning id, display_name`
  );
  console.log(`[cleanup-plaza-mock] 已清理 ${res.rows.length} 个广场 Mock 测试账号（关联猫咪、帖子、评论已级联删除）`);
  res.rows.forEach((r) => console.log(`  - ${r.display_name} (${r.id})`));
}

main()
  .catch((err) => {
    console.error('[cleanup-plaza-mock] 失败:', err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
