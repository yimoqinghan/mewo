import { query, withTransaction } from '../../db/pool.js';
import { ok, errors } from '../../lib/errors.js';
import { resolveAssetUrls } from '../../services/assets.js';
import { createNotification } from '../../services/notifications.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_BIRTHDAY_CONFIG = {
  enabled: true,
  countdownDays: 7,
  rewardCoins: 100
};

const COUNTDOWN_SUBTITLES = {
  7: '胶片已上卷，7 天后出版年度特刊',
  6: '冻干礼炮装填中，请提前备好小罐头',
  5: '本喵正在排练寿星定妆照表情',
  4: '火漆印章加热中，专属特刊即将付印',
  3: '距离年度主角登场只剩最后 3 天',
  2: '明后天请务必留出摸头与贴贴档期',
  1: '明早零点启封！神秘生日盲盒已封口就位'
};

/** 始终以服务端东八区（Asia/Shanghai）日历日期为准，避免客户端改时区/时间刷币 */
function getShanghaiTodayParts(now = new Date()) {
  const shanghaiMs = now.getTime() + 8 * 3600 * 1000;
  const d = new Date(shanghaiMs);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate()
  };
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function effectiveDayInYear(year, month, day) {
  if (month === 2 && day === 29 && !isLeapYear(year)) return 28;
  return day;
}

function parseBirthdayParts(birthdayStr) {
  const m = String(birthdayStr || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function calcUpcomingBirthday(birthdayStr, today) {
  const parsed = parseBirthdayParts(birthdayStr);
  if (!parsed) return null;

  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
  const thisYearDay = effectiveDayInYear(today.year, parsed.month, parsed.day);
  let targetYear = today.year;
  let targetUtc = Date.UTC(today.year, parsed.month - 1, thisYearDay);

  if (targetUtc < todayUtc) {
    targetYear = today.year + 1;
    const nextYearDay = effectiveDayInYear(targetYear, parsed.month, parsed.day);
    targetUtc = Date.UTC(targetYear, parsed.month - 1, nextYearDay);
  }

  const daysLeft = Math.round((targetUtc - todayUtc) / (24 * 3600 * 1000));
  const turningAge = Math.max(1, targetYear - parsed.year);

  return {
    birthYear: targetYear,
    daysLeft,
    turningAge,
    birthMonthDay: `${String(parsed.month).padStart(2, '0')}.${String(parsed.day).padStart(2, '0')}`,
    birthdayLabel: `${parsed.month}月${parsed.day}日`
  };
}

async function loadBirthdayConfig() {
  try {
    const res = await query(`select value_json from system_config where key = 'cat.birthday' limit 1`);
    const raw = res.rows[0]?.value_json || {};
    const enabled = raw.enabled !== false;
    const countdownDays = Math.min(Math.max(Number(raw.countdownDays ?? DEFAULT_BIRTHDAY_CONFIG.countdownDays) || 7, 1), 30);
    const rewardCoins = Math.min(Math.max(Math.round(Number(raw.rewardCoins ?? DEFAULT_BIRTHDAY_CONFIG.rewardCoins) || 0), 0), 9999);
    return { enabled, countdownDays, rewardCoins };
  } catch {
    return { ...DEFAULT_BIRTHDAY_CONFIG };
  }
}

function buildEditorialBlessing(cat, info, rewardCoins) {
  const name = cat.name || '小猫咪';
  const role = String(cat.past_life_role || '').trim();
  const personality = String(cat.personality || '').trim();
  const catchphrase = String(cat.catchphrase || '').trim();
  const age = info.turningAge;

  const issueNo = `NO.${String(age).padStart(2, '0')}`;
  const editionTag = role ? `${role} · 年度限定特刊` : `${cat.breed || '言喵缪斯'} · 年度限定特刊`;
  const headline = `致 ${name} 的第 ${age} 岁胶片特刊`;

  let blessingLetter = '';
  if (role && personality) {
    blessingLetter = `前世「${role}」、今生自带「${personality}」滤镜的 ${name}，今日正式翻开第 ${age} 岁的新一页。谢谢你用呼噜声、慢眨眼和每一次蹭裤脚，把平凡的日子拍成了最温柔的电影。`;
  } else if (role) {
    blessingLetter = `前世「${role}」${name}，今生第 ${age} 圈绕日巡游圆满达成！愿新的一岁永远有晒不完的太阳、吃不完的冻干，和随时为你偏爱的两脚兽。`;
  } else if (personality) {
    blessingLetter = `拥有「${personality}」独特灵魂的 ${name}，祝你 ${age} 岁生日快乐！愿你新的一岁继续做家里最被偏爱的头号主角，每天睡得香、玩得疯、永远健康自在。`;
  } else {
    blessingLetter = `今天是 ${name} 来到地球的第 ${age} 个诞辰日。谢谢你把毛茸茸的治愈带进生活里，愿新的一岁罐头满仓、阳光常暖，每一帧日常都值得被珍藏。`;
  }

  const meowQuote = catchphrase
    ? `「${catchphrase}——今天本喵 ${age} 岁啦，快拆开本喵亲手封口的生日盲盒，看看里面藏着什么惊喜！」`
    : `「本喵今日正式满 ${age} 岁！快亲手拆开这份火漆封印的生日盲盒，看看本喵给你准备了什么年度惊喜吧～」`;

  const countdownSubtitle = info.daysLeft === 0
    ? `今日限定 · ${name} 满 ${age} 岁，点亮礼花拆开神秘生日盲盒`
    : (COUNTDOWN_SUBTITLES[info.daysLeft] || `距离 ${name} ${age} 岁诞辰还有 ${info.daysLeft} 天`);

  return {
    issueNo,
    editionTag,
    headline,
    blessingLetter,
    meowQuote,
    countdownSubtitle
  };
}

export default async function catBirthdayRoutes(app) {
  app.addHook('preHandler', app.authenticate);

  /** 查询当前用户 7 天内即将过生日 / 今日过生日的猫咪及专属特刊祝福 */
  app.get('/birthdays/upcoming', async (request) => {
    const cfg = await loadBirthdayConfig();
    const today = getShanghaiTodayParts();
    const todayDate = `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;

    if (!cfg.enabled) {
      return ok({
        enabled: false,
        countdownDays: cfg.countdownDays,
        rewardCoins: cfg.rewardCoins,
        todayDate,
        items: []
      });
    }

    const catsRes = await query(
      `select c.id, c.name, c.breed, c.gender, c.birthday::text as birthday,
              c.avatar_asset_id, c.is_default, c.created_at,
              p.past_life_role, p.catchphrase, coalesce(c.personality, '') as personality
       from cat c
       left join cat_persona p on p.cat_id = c.id
       where c.user_id = $1
         and c.archived_at is null
         and c.birthday is not null
       order by c.is_default desc, c.created_at asc`,
      [request.user.id]
    );

    const matched = [];
    for (const row of catsRes.rows) {
      const info = calcUpcomingBirthday(row.birthday, today);
      if (!info) continue;
      if (info.daysLeft >= 0 && info.daysLeft <= cfg.countdownDays) {
        matched.push({ row, info });
      }
    }

    if (!matched.length) {
      return ok({
        enabled: true,
        countdownDays: cfg.countdownDays,
        rewardCoins: cfg.rewardCoins,
        todayDate,
        items: []
      });
    }

    const catIds = matched.map((m) => m.row.id);
    const assetIds = matched.map((m) => m.row.avatar_asset_id).filter(Boolean);

    const [urlMap, claimsRes] = await Promise.all([
      resolveAssetUrls(assetIds, { preview: 'large' }),
      query(
        `select cat_id, birth_year, reward_coins, claimed_at
         from cat_birthday_claim
         where user_id = $1 and cat_id = any($2::uuid[])`,
        [request.user.id, catIds]
      )
    ]);

    const claimMap = new Map();
    for (const c of claimsRes.rows) {
      claimMap.set(`${c.cat_id}:${c.birth_year}`, c);
    }

    const items = matched
      .map(({ row, info }) => {
        const claim = claimMap.get(`${row.id}:${info.birthYear}`) || null;
        const status = info.daysLeft === 0 ? 'today' : 'countdown';
        const claimed = Boolean(claim);
        const rewardCoins = claim ? Number(claim.reward_coins || cfg.rewardCoins) : cfg.rewardCoins;
        const editorial = buildEditorialBlessing(row, info, rewardCoins);

        return {
          catId: row.id,
          catName: row.name,
          breed: row.breed || '可爱小猫咪',
          gender: row.gender || '',
          avatarUrl: row.avatar_asset_id ? (urlMap.get(row.avatar_asset_id) || '') : '',
          birthday: row.birthday,
          birthdayLabel: info.birthdayLabel,
          birthMonthDay: info.birthMonthDay,
          birthYear: info.birthYear,
          daysLeft: info.daysLeft,
          turningAge: info.turningAge,
          status,
          rewardCoins,
          claimed,
          claimedAt: claim?.claimed_at ? new Date(claim.claimed_at).getTime() : null,
          canClaim: status === 'today' && !claimed && cfg.enabled,
          ...editorial
        };
      })
      .sort((a, b) => (a.daysLeft - b.daysLeft) || (Number(a.claimed) - Number(b.claimed)));

    return ok({
      enabled: true,
      countdownDays: cfg.countdownDays,
      rewardCoins: cfg.rewardCoins,
      todayDate,
      items
    });
  });

  /** 生日当天领取猫咪生日礼金（严格按服务端日期 + cat_id/birth_year 事务幂等） */
  app.post('/:id/birthday/claim', async (request) => {
    const catId = request.params.id;
    if (!UUID_RE.test(catId)) throw errors.notFound('猫咪档案不存在');

    const cfg = await loadBirthdayConfig();
    if (!cfg.enabled) {
      throw errors.badRequest('猫咪生日礼金活动暂未开启');
    }

    const today = getShanghaiTodayParts();
    const catRes = await query(
      `select c.id, c.name, c.breed, c.birthday::text as birthday,
              coalesce(c.personality, '') as personality,
              p.past_life_role, p.catchphrase
       from cat c
       left join cat_persona p on p.cat_id = c.id
       where c.id = $1 and c.user_id = $2 and c.archived_at is null`,
      [catId, request.user.id]
    );
    const cat = catRes.rows[0];
    if (!cat) throw errors.notFound('猫咪档案不存在');
    if (!cat.birthday) throw errors.badRequest('请先为猫咪完善生日日期');

    const info = calcUpcomingBirthday(cat.birthday, today);
    if (!info || info.daysLeft !== 0) {
      throw errors.badRequest('生日礼金仅限猫咪生日当天启封领取哦');
    }

    const editorial = buildEditorialBlessing(cat, info, cfg.rewardCoins);

    const outcome = await withTransaction(async (client) => {
      const inserted = await client.query(
        `insert into cat_birthday_claim (
           user_id, cat_id, birth_year, reward_coins, blessing_title, blessing_body
         )
         values ($1, $2, $3, $4, $5, $6)
         on conflict (cat_id, birth_year) do nothing
         returning *`,
        [
          request.user.id,
          cat.id,
          info.birthYear,
          cfg.rewardCoins,
          editorial.headline,
          editorial.blessingLetter
        ]
      );

      if (!inserted.rows.length) {
        const existingRes = await client.query(
          `select reward_coins, claimed_at from cat_birthday_claim where cat_id = $1 and birth_year = $2`,
          [cat.id, info.birthYear]
        );
        const userRes = await client.query(
          `select meow_coins from app_user where id = $1`,
          [request.user.id]
        );
        return {
          alreadyClaimed: true,
          rewardCoins: Number(existingRes.rows[0]?.reward_coins ?? cfg.rewardCoins),
          claimedAt: existingRes.rows[0]?.claimed_at
            ? new Date(existingRes.rows[0].claimed_at).getTime()
            : Date.now(),
          meowCoins: Number(userRes.rows[0]?.meow_coins || 0)
        };
      }

      const claimRow = inserted.rows[0];
      let nextCoins = 0;

      if (cfg.rewardCoins > 0) {
        const userUpdate = await client.query(
          `update app_user
           set meow_coins = meow_coins + $1, updated_at = now()
           where id = $2
           returning meow_coins`,
          [cfg.rewardCoins, request.user.id]
        );
        nextCoins = Number(userUpdate.rows[0]?.meow_coins || 0);

        await client.query(
          `update user_welfare_account
           set total_earned = total_earned + $1, updated_at = now()
           where user_id = $2`,
          [cfg.rewardCoins, request.user.id]
        );

        await client.query(
          `insert into user_welfare_transaction (user_id, amount, label, source, biz_key)
           values ($1, $2, $3, 'cat_birthday', $4)
           on conflict (user_id, biz_key) where biz_key is not null do nothing`,
          [
            request.user.id,
            cfg.rewardCoins,
            `🎂「${cat.name}」${info.turningAge}岁生日礼金`,
            `cat_birthday:${cat.id}:${info.birthYear}`
          ]
        );
      } else {
        const userRes = await client.query(`select meow_coins from app_user where id = $1`, [request.user.id]);
        nextCoins = Number(userRes.rows[0]?.meow_coins || 0);
      }

      return {
        alreadyClaimed: false,
        rewardCoins: cfg.rewardCoins,
        claimedAt: new Date(claimRow.claimed_at).getTime(),
        meowCoins: nextCoins
      };
    });

    if (!outcome.alreadyClaimed) {
      createNotification({
        userId: request.user.id,
        category: 'system',
        type: 'cat_birthday',
        title: `🎂 祝「${cat.name}」${info.turningAge}岁生日快乐！`,
        body: `已为寿星「${cat.name}」启封年度限定特刊，并送上 ${outcome.rewardCoins} 喵币生日礼金，祝它新的一岁永远健康自在！`,
        refType: 'cat',
        refId: cat.id
      }).catch(() => {});
    }

    return ok({
      catId: cat.id,
      catName: cat.name,
      turningAge: info.turningAge,
      birthYear: info.birthYear,
      ...outcome
    });
  });
}
