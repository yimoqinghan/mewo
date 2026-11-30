import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { errors } from '../lib/errors.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const [, salt, hashHex] = storedHash.split('$');
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function adminJwtSecret() {
  if (!config.admin.jwtSecret) {
    throw errors.internal('管理端 ADMIN_JWT_SECRET 尚未配置');
  }
  return config.admin.jwtSecret;
}

export function signAdminAccessToken(admin) {
  return jwt.sign(
    { sub: admin.id, role: admin.role_code, username: admin.username, typ: 'admin_access' },
    adminJwtSecret(),
    { expiresIn: config.admin.accessTtl, issuer: 'yanmiao-admin' }
  );
}

export function verifyAdminAccessToken(token) {
  try {
    const payload = jwt.verify(token, adminJwtSecret(), { issuer: 'yanmiao-admin' });
    if (payload.typ !== 'admin_access') throw new Error('invalid typ');
    return payload;
  } catch {
    throw errors.unauthorized('管理员登录状态已失效，请重新登录');
  }
}

/** 若管理员表为空，自动初始化一个超级管理员（开发环境默认 admin / yanmiao123） */
export async function ensureInitialAdmin() {
  const existing = await query('select count(*)::int as cnt from admin_user');
  if ((existing.rows[0]?.cnt || 0) > 0) return;

  const username = config.admin.initUsername || 'admin';
  const password = config.admin.initPassword || (config.isProd ? '' : 'yanmiao123');
  if (!password) return;

  await query(
    `insert into admin_user (username, display_name, password_hash, role_code, status)
     values ($1, '超级管理员', $2, 'super_admin', 'active')
     on conflict (username) do nothing`,
    [username, hashPassword(password)]
  );
}

export async function recordAdminAudit({
  request,
  action,
  targetType,
  targetId = null,
  before = null,
  after = null,
  reason = null
}) {
  try {
    await query(
      `insert into admin_audit_log (
         admin_id, admin_name, action, target_type, target_id,
         before_json, after_json, reason, ip
       )
       values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
      [
        request.admin?.id || null,
        request.admin?.displayName || request.admin?.username || 'system',
        action,
        targetType,
        targetId ? String(targetId) : null,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
        reason || null,
        request.ip || null
      ]
    );
  } catch (err) {
    request.log?.warn({ err }, '写入管理员审计日志失败');
  }
}

export async function adminAuthenticate(request) {
  const header = request.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw errors.unauthorized('请先登录管理后台');

  const payload = verifyAdminAccessToken(token);
  const result = await query(
    `select id, username, display_name, email, role_code, status
     from admin_user
     where id = $1`,
    [payload.sub]
  );
  const row = result.rows[0];
  if (!row) throw errors.unauthorized('管理员账号不存在');
  if (row.status !== 'active') throw errors.forbidden('管理员账号已被停用');

  request.admin = {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    roleCode: row.role_code
  };
}

export function requireRoles(...roles) {
  return async function checkRole(request) {
    await adminAuthenticate(request);
    if (request.admin.roleCode === 'super_admin') return;
    if (!roles.includes(request.admin.roleCode)) {
      throw errors.forbidden('当前角色无权执行此操作');
    }
  };
}
