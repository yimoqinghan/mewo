import { query } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import {
  adminAuthenticate,
  ensureInitialAdmin,
  recordAdminAudit,
  signAdminAccessToken,
  verifyPassword
} from '../auth.js';

export default async function adminAuthRoutes(app) {
  app.post(
    '/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', minLength: 1, maxLength: 64 },
            password: { type: 'string', minLength: 1, maxLength: 128 }
          }
        }
      }
    },
    async (request) => {
      await ensureInitialAdmin();
      const { username, password } = request.body;
      const result = await query(
        `select id, username, display_name, email, password_hash, role_code, status
         from admin_user
         where username = $1`,
        [username.trim()]
      );
      const admin = result.rows[0];
      if (!admin || !verifyPassword(password, admin.password_hash)) {
        throw errors.unauthorized('用户名或密码错误');
      }
      if (admin.status !== 'active') {
        throw errors.forbidden('该管理员账号已被停用');
      }

      await query('update admin_user set last_login_at = now() where id = $1', [admin.id]);
      const accessToken = signAdminAccessToken(admin);
      request.admin = {
        id: admin.id,
        username: admin.username,
        displayName: admin.display_name,
        roleCode: admin.role_code
      };
      await recordAdminAudit({
        request,
        action: 'admin.login',
        targetType: 'admin_user',
        targetId: admin.id
      });

      return ok({
        accessToken,
        admin: {
          id: admin.id,
          username: admin.username,
          displayName: admin.display_name,
          email: admin.email,
          roleCode: admin.role_code
        }
      });
    }
  );

  app.get('/me', { preHandler: adminAuthenticate }, async (request) => {
    return ok({ admin: request.admin });
  });
}
