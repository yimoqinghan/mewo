import { query, withTransaction } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';

function serialize(row) {
  return {
    id: row.id,
    recipientName: row.recipient_name,
    phone: row.phone,
    province: row.province || '',
    city: row.city || '',
    district: row.district || '',
    detailAddress: row.detail_address,
    fullAddress: [row.province, row.city, row.district, row.detail_address].filter(Boolean).join(''),
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    tag: row.tag || '',
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const addressBodySchema = {
  type: 'object',
  properties: {
    recipientName: { type: 'string', minLength: 1, maxLength: 40 },
    phone: { type: 'string', minLength: 5, maxLength: 32 },
    province: { type: 'string', maxLength: 40 },
    city: { type: 'string', maxLength: 40 },
    district: { type: 'string', maxLength: 40 },
    detailAddress: { type: 'string', minLength: 1, maxLength: 240 },
    latitude: { type: ['number', 'null'] },
    longitude: { type: ['number', 'null'] },
    tag: { type: 'string', maxLength: 16 },
    isDefault: { type: 'boolean' }
  }
};

export default async function addressRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  app.get('/', async (request) => {
    const res = await query(
      `select * from user_address
       where user_id = $1
       order by is_default desc, updated_at desc`,
      [request.user.id]
    );
    return ok({ items: res.rows.map(serialize) });
  });

  app.post(
    '/',
    {
      schema: {
        body: {
          ...addressBodySchema,
          required: ['recipientName', 'phone', 'detailAddress']
        }
      }
    },
    async (request) => {
      const b = request.body;
      const row = await withTransaction(async (client) => {
        const cntRes = await client.query(
          'select count(*)::int as total from user_address where user_id = $1',
          [request.user.id]
        );
        const shouldDefault = b.isDefault === true || (cntRes.rows[0]?.total || 0) === 0;
        if (shouldDefault) {
          await client.query(
            'update user_address set is_default = false where user_id = $1 and is_default = true',
            [request.user.id]
          );
        }
        const inserted = await client.query(
          `insert into user_address (
             user_id, recipient_name, phone, province, city, district,
             detail_address, latitude, longitude, tag, is_default
           )
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           returning *`,
          [
            request.user.id,
            b.recipientName.trim(),
            b.phone.trim(),
            String(b.province || '').trim(),
            String(b.city || '').trim(),
            String(b.district || '').trim(),
            b.detailAddress.trim(),
            b.latitude ?? null,
            b.longitude ?? null,
            String(b.tag || '').trim(),
            shouldDefault
          ]
        );
        return inserted.rows[0];
      });
      return ok({ address: serialize(row) });
    }
  );

  app.patch(
    '/:id',
    { schema: { body: addressBodySchema } },
    async (request) => {
      const id = request.params.id;
      const b = request.body || {};
      const row = await withTransaction(async (client) => {
        const exists = await client.query(
          'select * from user_address where id = $1 and user_id = $2 for update',
          [id, request.user.id]
        );
        if (!exists.rows.length) throw errors.notFound('收货地址不存在');

        if (b.isDefault === true) {
          await client.query(
            'update user_address set is_default = false where user_id = $1 and is_default = true and id <> $2',
            [request.user.id, id]
          );
        }

        const sets = [];
        const values = [];
        let idx = 1;
        if (b.recipientName !== undefined) { sets.push(`recipient_name = $${idx++}`); values.push(b.recipientName.trim()); }
        if (b.phone !== undefined) { sets.push(`phone = $${idx++}`); values.push(b.phone.trim()); }
        if (b.province !== undefined) { sets.push(`province = $${idx++}`); values.push(String(b.province || '').trim()); }
        if (b.city !== undefined) { sets.push(`city = $${idx++}`); values.push(String(b.city || '').trim()); }
        if (b.district !== undefined) { sets.push(`district = $${idx++}`); values.push(String(b.district || '').trim()); }
        if (b.detailAddress !== undefined) { sets.push(`detail_address = $${idx++}`); values.push(b.detailAddress.trim()); }
        if (b.latitude !== undefined) { sets.push(`latitude = $${idx++}`); values.push(b.latitude); }
        if (b.longitude !== undefined) { sets.push(`longitude = $${idx++}`); values.push(b.longitude); }
        if (b.tag !== undefined) { sets.push(`tag = $${idx++}`); values.push(String(b.tag || '').trim()); }
        if (b.isDefault !== undefined) { sets.push(`is_default = $${idx++}`); values.push(Boolean(b.isDefault)); }

        if (!sets.length) return exists.rows[0];
        sets.push('updated_at = now()');
        values.push(id, request.user.id);
        const updated = await client.query(
          `update user_address set ${sets.join(', ')} where id = $${idx} and user_id = $${idx + 1} returning *`,
          values
        );
        return updated.rows[0];
      });
      return ok({ address: serialize(row) });
    }
  );

  app.post('/:id/default', async (request) => {
    const id = request.params.id;
    const row = await withTransaction(async (client) => {
      const exists = await client.query(
        'select id from user_address where id = $1 and user_id = $2',
        [id, request.user.id]
      );
      if (!exists.rows.length) throw errors.notFound('收货地址不存在');
      await client.query(
        'update user_address set is_default = false where user_id = $1 and is_default = true',
        [request.user.id]
      );
      const updated = await client.query(
        'update user_address set is_default = true, updated_at = now() where id = $1 and user_id = $2 returning *',
        [id, request.user.id]
      );
      return updated.rows[0];
    });
    return ok({ address: serialize(row) });
  });

  app.delete('/:id', async (request) => {
    const id = request.params.id;
    await withTransaction(async (client) => {
      const deleted = await client.query(
        'delete from user_address where id = $1 and user_id = $2 returning is_default',
        [id, request.user.id]
      );
      if (!deleted.rows.length) throw errors.notFound('收货地址不存在');
      if (deleted.rows[0].is_default) {
        await client.query(
          `update user_address set is_default = true
           where id = (
             select id from user_address where user_id = $1 order by updated_at desc limit 1
           )`,
          [request.user.id]
        );
      }
    });
    return ok({ deleted: true });
  });
}
