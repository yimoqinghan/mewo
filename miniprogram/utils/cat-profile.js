const { asset } = require('./assets');

const FALLBACK_AVATAR = asset('design-webp/cat-home.webp');

const CAT_BREED_ITEMS = [
  { name: '中华田园猫', icon: asset('cat-breeds/chinese-garden.webp') },
  { name: '橘猫', icon: asset('cat-breeds/orange-tabby.webp') },
  { name: '狸花猫', icon: asset('cat-breeds/dragon-li.webp') },
  { name: '三花猫', icon: asset('cat-breeds/calico.webp') },
  { name: '奶牛猫', icon: asset('cat-breeds/tuxedo.webp') },
  { name: '黑猫', icon: asset('cat-breeds/black-cat.webp') },
  { name: '白猫', icon: asset('cat-breeds/white-cat.webp') },
  { name: '英国短毛猫', icon: asset('cat-breeds/british-shorthair.webp') },
  { name: '金渐层', icon: asset('cat-breeds/golden-shaded.webp') },
  { name: '银渐层', icon: asset('cat-breeds/silver-shaded.webp') },
  { name: '美短虎斑', icon: asset('cat-breeds/american-shorthair.webp') },
  { name: '布偶猫', icon: asset('cat-breeds/ragdoll.webp') },
  { name: '加菲猫', icon: asset('cat-breeds/garfield.webp') },
  { name: '暹罗猫', icon: asset('cat-breeds/siamese.webp') },
  { name: '缅因猫', icon: asset('cat-breeds/maine-coon.webp') },
  { name: '矮脚曼基康', icon: asset('cat-breeds/munchkin.webp') },
  { name: '德文卷毛猫', icon: asset('cat-breeds/devon-rex.webp') },
  { name: '斯芬克斯无毛猫', icon: asset('cat-breeds/sphynx.webp') },
  { name: '其他猫咪', icon: asset('design-webp/cat-home-cool-stand.webp') }
];

const CAT_BREEDS = CAT_BREED_ITEMS.map((item) => item.name);

const CAT_PERSONALITY_PRESETS = [
  '黏人精',
  '高冷傲娇',
  '干饭王',
  '好奇宝宝',
  '社恐胆小',
  '话痨',
  '踩奶大师',
  '睡神',
  '戏精',
  '拆家选手',
  '温柔乖巧',
  '警惕性高',
  '爱玩疯跑',
  '慢热'
];

function refreshBuiltInMascotUrl(raw) {
  const url = String(raw || '');
  if (!url) return '';
  if (url.includes('design-webp/cat-home.webp')) return asset('design-webp/cat-home.webp');
  if (url.includes('design-webp/cat-home-cool-stand.webp')) return asset('design-webp/cat-home-cool-stand.webp');
  if (url.includes('brand-cat.png')) return asset('brand-cat.png');
  if (url.includes('brand-cat.webp')) return asset('brand-cat.webp');
  return url;
}

function avatarUrl(cat) {
  const avatar = cat && cat.avatar;
  const raw = avatar?.url || avatar?.path || avatar || FALLBACK_AVATAR;
  return refreshBuiltInMascotUrl(raw) || FALLBACK_AVATAR;
}

function normalizePhotos(cat) {
  const list = Array.isArray(cat?.photos) ? cat.photos : (Array.isArray(cat?.photoPaths) ? cat.photoPaths : []);
  return list.map((photo, index) => {
    const path = typeof photo === 'string' ? photo : (photo?.path || photo?.url || '');
    return path ? {
      id: photo?.id || `photo-${index}-${path}`,
      path,
      assetId: photo?.assetId || '',
      isCover: Boolean(photo?.isCover),
      is3d: Boolean(photo?.is3d),
      workId: photo?.workId || '',
      styleLabel: photo?.styleLabel || '',
      outfitLabel: photo?.outfitLabel || '',
      createdAt: photo?.createdAt || 0
    } : null;
  }).filter(Boolean);
}

const KITTEN_HUMAN_AGE_CURVE = [
  [0, 0],
  [1, 1],
  [2, 3],
  [3, 4],
  [4, 6],
  [5, 8],
  [6, 10],
  [9, 13],
  [12, 15]
];

function parseBirthdayDate(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
      return date;
    }
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function parseFallbackAgeMonths(fallbackAge) {
  const text = String(fallbackAge || '').trim();
  if (!text) return null;
  const yearMonthMatch = text.match(/(\d+(?:\.\d+)?)\s*岁\s*(\d+(?:\.\d+)?)\s*个?月/);
  if (yearMonthMatch) return Number(yearMonthMatch[1]) * 12 + Number(yearMonthMatch[2]);
  const halfYearMatch = text.match(/(\d+)\s*岁半/);
  if (halfYearMatch) return Number(halfYearMatch[1]) * 12 + 6;
  const yearMatch = text.match(/(\d+(?:\.\d+)?)\s*岁/);
  if (yearMatch) return Number(yearMatch[1]) * 12;
  const monthMatch = text.match(/(\d+(?:\.\d+)?)\s*个?月/);
  if (monthMatch) return Number(monthMatch[1]);
  const weekMatch = text.match(/(\d+(?:\.\d+)?)\s*周/);
  if (weekMatch) return (Number(weekMatch[1]) * 7) / 30.4375;
  const dayMatch = text.match(/(\d+(?:\.\d+)?)\s*天/);
  if (dayMatch) return Number(dayMatch[1]) / 30.4375;
  return null;
}

/**
 * 按 AAHA / AAFP / ISFM 国际猫科标准将猫月龄换算为人类等效年龄：
 * - 第 1 年（0–12 个月）：幼猫快速发育期，12 个月 ≈ 人类 15 岁
 * - 第 2 年（12–24 个月）：15 岁 → 24 岁
 * - 2 岁以后（>24 个月）：每增加 1 猫岁 ≈ 人类 +4 岁
 */
function catMonthsToHumanYears(totalMonths) {
  if (totalMonths === null || totalMonths === undefined || Number.isNaN(totalMonths) || totalMonths < 0) {
    return null;
  }
  if (totalMonths <= 12) {
    for (let i = 1; i < KITTEN_HUMAN_AGE_CURVE.length; i += 1) {
      const [m0, h0] = KITTEN_HUMAN_AGE_CURVE[i - 1];
      const [m1, h1] = KITTEN_HUMAN_AGE_CURVE[i];
      if (totalMonths <= m1) {
        const ratio = m1 === m0 ? 0 : (totalMonths - m0) / (m1 - m0);
        return Math.round(h0 + ratio * (h1 - h0));
      }
    }
    return 15;
  }
  if (totalMonths <= 24) {
    return Math.round(15 + ((totalMonths - 12) / 12) * 9);
  }
  return Math.round(24 + ((totalMonths - 24) / 12) * 4);
}

/**
 * 按 AAHA / AAFP 猫咪生命阶段划分
 */
function getCatLifeStage(totalMonths) {
  if (totalMonths === null || totalMonths === undefined || Number.isNaN(totalMonths) || totalMonths < 0) return '';
  if (totalMonths < 1) return '奶猫期';
  if (totalMonths < 12) return '幼猫期';
  if (totalMonths < 84) return '青年期';
  if (totalMonths < 132) return '熟龄期';
  return '老年期';
}

function buildHumanAgeMeta(totalMonths, ageText) {
  if (totalMonths === null || totalMonths === undefined || Number.isNaN(totalMonths) || totalMonths < 0) {
    return { ageText, humanAge: null, humanAgeText: '', lifeStage: '', ageSummary: ageText };
  }
  const humanAge = catMonthsToHumanYears(totalMonths);
  const lifeStage = getCatLifeStage(totalMonths);
  const humanAgeText = humanAge < 1 ? '≈ 人类 <1 岁' : `≈ 人类 ${humanAge} 岁`;
  const ageSummary = lifeStage ? `${ageText} · ${humanAgeText}（${lifeStage}）` : `${ageText} · ${humanAgeText}`;
  return { ageText, humanAge, humanAgeText, lifeStage, ageSummary };
}

function calculateCatAgeInfo(birthday, fallbackAge = '') {
  const birth = parseBirthdayDate(birthday);
  if (!birth) {
    const cleanFallback = String(fallbackAge || '').trim();
    if (!cleanFallback) {
      return { ageText: '年龄未记录', humanAge: null, humanAgeText: '', lifeStage: '', ageSummary: '年龄未记录' };
    }
    const parsedMonths = parseFallbackAgeMonths(cleanFallback);
    return buildHumanAgeMeta(parsedMonths, cleanFallback);
  }
  const nowRaw = new Date();
  const today = new Date(nowRaw.getFullYear(), nowRaw.getMonth(), nowRaw.getDate());
  if (birth > today) {
    return { ageText: '出生日期待确认', humanAge: null, humanAgeText: '', lifeStage: '', ageSummary: '出生日期待确认' };
  }
  const diffDays = Math.floor((today.getTime() - birth.getTime()) / 86400000);
  let years = today.getFullYear() - birth.getFullYear();
  let months = today.getMonth() - birth.getMonth();
  let remDays = today.getDate() - birth.getDate();
  if (remDays < 0) {
    months -= 1;
    const prevMonthDays = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
    remDays += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalMonths = years * 12 + months + remDays / 30.4375;
  let ageText = '';
  if (years <= 0 && months <= 0) {
    ageText = diffDays <= 0 ? '刚出生' : `${diffDays} 天`;
  } else if (years <= 0) {
    ageText = `${months} 个月`;
  } else {
    ageText = months ? `${years} 岁 ${months} 个月` : `${years} 岁`;
  }
  return buildHumanAgeMeta(totalMonths, ageText);
}

function calculateAge(birthday, fallbackAge = '') {
  return calculateCatAgeInfo(birthday, fallbackAge).ageText;
}

function genderLabel(gender) {
  if (gender === 'male' || gender === '小王子' || gender === '公') return '小王子';
  if (gender === 'female' || gender === '小公主' || gender === '母') return '小公主';
  return '未记录';
}

function validateWeight(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: true, value: '' };
  const num = Number(text);
  if (Number.isNaN(num) || !Number.isFinite(num)) {
    return { ok: false, message: '请输入正确的体重数字（单位 kg）' };
  }
  if (num < 0.1 || num > 20) {
    return { ok: false, message: '猫咪体重通常在 0.1 ~ 20 kg 之间，请确认后重试' };
  }
  return { ok: true, value: String(Math.round(num * 10) / 10) };
}

function formatWeight(weight) {
  const text = String(weight ?? '').trim();
  if (!text) return '未记录';
  return text.endsWith('kg') ? text : `${text} kg`;
}

function defaultHumanProfile(cat) {
  const firstTrait = String(cat?.traits || '').split(/[·、,，\s]+/).filter(Boolean)[0] || cat?.breed || '家中';
  const name = cat?.name || '喵';
  return {
    role: cat?.humanRole || `${firstTrait}小管家`,
    speechStyle: cat?.speechStyle || (cat?.personality ? `${cat.personality}，偶尔嘴硬` : '软糯又有一点傲娇'),
    catchphrase: cat?.catchphrase || `朕的${name}，过来。`
  };
}

function decorateCat(cat = {}) {
  const photos = normalizePhotos(cat);
  const realPhotos = photos.filter((photo) => !photo.is3d);
  const cover = realPhotos.find((photo) => photo.isCover) || realPhotos[0] || photos.find((photo) => photo.isCover) || photos[0];
  const traitText = Array.isArray(cat.traits) ? cat.traits.join(' · ') : (cat.traits || '');
  const ageInfo = calculateCatAgeInfo(cat.birthday, cat.age);
  return {
    ...cat,
    traits: traitText,
    breed: cat.breed || '',
    breedText: cat.breed || '点击补充品种',
    gender: cat.gender || '',
    genderText: genderLabel(cat.gender),
    weight: cat.weight || '',
    weightText: formatWeight(cat.weight),
    avatar: cover?.path || avatarUrl(cat),
    avatar3d: cat.avatar3d || '',
    avatarAssetId: cat.avatar?.assetId || cat.avatarAssetId || '',
    photos,
    ageText: ageInfo.ageText,
    humanAge: ageInfo.humanAge,
    humanAgeText: ageInfo.humanAgeText,
    lifeStage: ageInfo.lifeStage,
    ageSummary: ageInfo.ageSummary,
    humanProfile: defaultHumanProfile(cat)
  };
}

function splitTags(value) {
  return String(value || '').split(/[、,，\s]+/).map((item) => item.trim()).filter(Boolean);
}

module.exports = {
  FALLBACK_AVATAR,
  CAT_BREEDS,
  CAT_BREED_ITEMS,
  CAT_PERSONALITY_PRESETS,
  avatarUrl,
  normalizePhotos,
  calculateAge,
  calculateCatAgeInfo,
  catMonthsToHumanYears,
  getCatLifeStage,
  genderLabel,
  validateWeight,
  formatWeight,
  defaultHumanProfile,
  decorateCat,
  splitTags
};
