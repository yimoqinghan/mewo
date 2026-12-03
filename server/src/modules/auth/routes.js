import { ok, errors } from '../../lib/errors.js';
import { query } from '../../db/pool.js';
import { hashToken } from '../../lib/tokens.js';
import { code2Session as wxCode2Session, getPhoneByCode as wxPhoneByCode } from '../../services/wechat.js';
import { code2Session as dyCode2Session } from '../../services/douyin.js';
import {
  resolveIdentity,
  bindVerifiedPhone,
  issueTokens,
  getUserById,
  listIdentities,
  publicUser
} from '../../services/identity.js';
import { getQuota } from '../../services/quota.js';
import { invalidateAuthUserCache } from '../../plugins/auth.js';
import { normalizeAvatarStorageValue, resolveUserAvatarUrl } from '../../services/assets.js';

const loginResponse = async (userId, client, loginMeta = {}) => {
  const user = await getUserById(userId);
  const tokens = await issueTokens(userId, client);
  const resolvedAvatar = await resolveUserAvatarUrl(user.avatar_url);
  const isNewUser = Boolean(loginMeta.created);
  const needsProfile = isNewUser || (!user.display_name && !resolvedAvatar);
  return ok({
    ...tokens,
    user: { ...publicUser(user), avatarUrl: resolvedAvatar },
    account: {
      ...loginMeta,
      isNewUser,
      needsProfile
    }
  });
};

const normalizeClient = (request) => String(request.headers['x-client'] || 'unknown').slice(0, 32);

export default async function authRoutes(app) {
  /**
   * 微信小程序登录：wx.login() 拿 code，换 openid。
   * 若同一次请求带上 phoneCode，会顺带绑定手机号，用于跨端合并账号。
   */
  app.post(
    '/wechat/miniprogram',
    {
      schema: {
        body: {
          type: 'object',
          required: ['code'],
          properties: {
            code: { type: 'string', minLength: 1, maxLength: 256 },
            phoneCode: { type: 'string', maxLength: 256 },
            expectedPhone: { type: 'string', pattern: '^1[3-9][0-9]{9}$' },
            profile: {
              type: 'object',
              properties: {
                nickname: { type: 'string', maxLength: 64 },
                avatarUrl: { type: 'string', maxLength: 512 }
              }
            }
          }
        }
      }
    },
    async (request) => {
      const { code, phoneCode, profile, expectedPhone } = request.body;
      const session = await wxCode2Session(code);

      let phone = null;
      if (phoneCode) {
        const phoneInfo = await wxPhoneByCode(phoneCode);
        phone = phoneInfo.phone;
        if(expectedPhone && expectedPhone!==phone)throw errors.badRequest('填写的手机号与微信验证的号码不一致，请重新确认');
      }

      const result = await resolveIdentity({
        provider: 'wechat_mp',
        providerUid: session.openid,
        unionId: session.unionid,
        phone,
        profile,
        meta: { client: normalizeClient(request) }
      });

      return loginResponse(result.userId, normalizeClient(request), {
        merged: result.merged,
        created: result.created
      });
    }
  );

  /** 抖音小程序登录，账号体系与微信共用 user 表 */
  app.post(
    '/douyin/miniprogram',
    {
      schema: {
        body: {
          type: 'object',
          required: ['code'],
          properties: {
            code: { type: 'string', minLength: 1, maxLength: 256 },

            profile: {
              type: 'object',
              properties: {
                nickname: { type: 'string', maxLength: 64 },
                avatarUrl: { type: 'string', maxLength: 512 }
              }
            }
          }
        }
      }
    },
    async (request) => {
      const { code, profile } = request.body;
      const session = await dyCode2Session(code);

      const result = await resolveIdentity({
        provider: 'douyin_mp',
        providerUid: session.openid,
        unionId: session.unionid,
        phone: null, // 抖音不得信任客户端直接提交的手机号；等待平台验证适配器。
        profile,
        meta: { client: normalizeClient(request) }
      });

      return loginResponse(result.userId, normalizeClient(request), {
        merged: result.merged,
        created: result.created
      });
    }
  );

  /**
   * 刷新令牌。refresh token 一次性使用，换新后旧的立即作废，
   * 防止 token 泄露后被长期复用。
   */
  app.post(
    '/refresh',
    {
      schema: {
        body: {
          type: 'object',
          required: ['refreshToken'],
          properties: { refreshToken: { type: 'string', minLength: 20 } }
        }
      }
    },
    async (request) => {
      const hash = hashToken(request.body.refreshToken);
      const revoked = await query(
        `update refresh_token set revoked_at = now()
         where token_hash = $1 and revoked_at is null and expires_at > now()
         returning user_id, client`,
        [hash]
      );
      if (!revoked.rows.length) {
        throw errors.unauthorized('登录已过期，请重新登录');
      }
      const { user_id: userId, client } = revoked.rows[0];
      return loginResponse(userId, client || normalizeClient(request));
    }
  );

  /** 绑定手机号（微信 getPhoneNumber 返回的 code），用于多端账号合并 */
  app.post(
    '/phone/bind',
    {
      preHandler: app.authenticate,
      schema: {
        body: {
          type: 'object',
          required: ['phoneCode'],
          properties: { phoneCode: { type: 'string', minLength: 1 } }
        }
      }
    },
    async (request) => {
      const { phone } = await wxPhoneByCode(request.body.phoneCode);

      const userId=await bindVerifiedPhone(request.user.id,phone);
      return loginResponse(userId,normalizeClient(request),{merged:userId!==request.user.id});
    }
  );

  app.get('/me', { preHandler: app.authenticate }, async (request) => {
    const [quota, identities, resolvedAvatar] = await Promise.all([
      getQuota(request.user.id),
      listIdentities(request.user.id),
      resolveUserAvatarUrl(request.user.avatar_url)
    ]);
    return ok({
      user: { ...publicUser(request.user), avatarUrl: resolvedAvatar },
      quota,
      identities: identities.map((item) => ({
        provider: item.provider,
        createdAt: item.created_at,
        lastLoginAt: item.last_login_at
      }))
    });
  });

  /** 更新当前用户昵称与头像（支持 COS avatarAssetId 对象键或外链 URL） */
  app.patch(
    '/me',
    {
      preHandler: app.authenticate,
      schema: {
        body: {
          type: 'object',
          properties: {
            displayName: { type: 'string', minLength: 1, maxLength: 64 },
            signature: { type: 'string', maxLength: 40 },
            avatarUrl: { type: 'string', maxLength: 512 },
            avatarAssetId: { type: 'string', format: 'uuid' },
            onboardingCompleted: { type: 'boolean' }
          }
        }
      }
    },
    async (request) => {
      const sets = [];
      const values = [];
      let idx = 1;
      if (request.body?.displayName !== undefined) {
        sets.push(`display_name = $${idx++}`);
        values.push(request.body.displayName.trim());
      }
      if (request.body?.signature !== undefined) {
        sets.push(`signature = $${idx++}`);
        values.push(String(request.body.signature || '').trim().slice(0, 40));
      }
      if (request.body?.avatarAssetId) {
        const assetRes = await query(
          `select object_key from asset where id = $1 and owner_user_id = $2 and status = 'ready'`,
          [request.body.avatarAssetId, request.user.id]
        );
        if (assetRes.rows.length) {
          sets.push(`avatar_url = $${idx++}`);
          values.push(assetRes.rows[0].object_key);
        }
      } else if (request.body?.avatarUrl !== undefined) {
        const cleaned = normalizeAvatarStorageValue(request.body.avatarUrl);
        if (!/^(https?:\/\/tmp\/|wxfile:\/\/|ttfile:\/\/|file:\/\/)/i.test(cleaned)) {
          sets.push(`avatar_url = $${idx++}`);
          values.push(cleaned || null);
        }
      }
      if (request.body?.onboardingCompleted === true) {
        sets.push('onboarding_completed_at = coalesce(onboarding_completed_at, now())');
      }
      if (!sets.length) throw errors.badRequest('没有需要更新的资料字段');
      sets.push('updated_at = now()');
      values.push(request.user.id);

      const updated = await query(
        `update app_user set ${sets.join(', ')} where id = $${idx} returning *`,
        values
      );
      invalidateAuthUserCache(request.user.id);
      const resolvedAvatar = await resolveUserAvatarUrl(updated.rows[0].avatar_url);
      return ok({ user: { ...publicUser(updated.rows[0]), avatarUrl: resolvedAvatar } });
    }
  );

  /** 注销当前设备，不影响其他端登录状态 */
  app.post(
    '/logout',
    {
      schema: {
        body: {
          type: 'object',
          required: ['refreshToken'],
          properties: { refreshToken: { type: 'string', minLength: 20 } }
        }
      }
    },
    async (request) => {
      await query('update refresh_token set revoked_at = now() where token_hash = $1 and revoked_at is null', [
        hashToken(request.body.refreshToken)
      ]);
      return ok({ loggedOut: true });
    }
  );

  /** 注销全部设备，用于「账号安全」场景 */
  app.post('/logout-all', { preHandler: app.authenticate }, async (request) => {
    await query('update refresh_token set revoked_at = now() where user_id = $1 and revoked_at is null', [
      request.user.id
    ]);
    return ok({ loggedOut: true });
  });
}
