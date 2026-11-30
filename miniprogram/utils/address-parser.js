/**
 * 中文收货地址智能解析工具：
 * 1) parseSmartAddress(text)：支持从粘贴的整段文本中自动识别收件人、手机号、省/市/区与详细地址
 * 2) parseLocationAddress(address, name)：把微信地图选点返回的 address + POI 名称拆分为省/市/区 + 详细地址
 */

const MUNICIPALITIES = ['北京', '上海', '天津', '重庆'];
const PROVINCES = [
  '北京市', '上海市', '天津市', '重庆市',
  '河北省', '山西省', '辽宁省', '吉林省', '黑龙江省',
  '江苏省', '浙江省', '安徽省', '福建省', '江西省', '山东省',
  '河南省', '湖北省', '湖南省', '广东省', '海南省',
  '四川省', '贵州省', '云南省', '陕西省', '甘肃省', '青海省', '台湾省',
  '内蒙古自治区', '广西壮族自治区', '西藏自治区', '宁夏回族自治区', '新疆维吾尔自治区',
  '香港特别行政区', '澳门特别行政区'
];

const SHORT_PROVINCE_MAP = {
  北京: '北京市', 上海: '上海市', 天津: '天津市', 重庆: '重庆市',
  河北: '河北省', 山西: '山西省', 辽宁: '辽宁省', 吉林: '吉林省', 黑龙江: '黑龙江省',
  江苏: '江苏省', 浙江: '浙江省', 安徽: '安徽省', 福建: '福建省', 江西: '江西省', 山东: '山东省',
  河南: '河南省', 湖北: '湖北省', 湖南: '湖南省', 广东: '广东省', 海南: '海南省',
  四川: '四川省', 贵州: '贵州省', 云南: '云南省', 陕西: '陕西省', 甘肃: '甘肃省', 青海: '青海省',
  内蒙古: '内蒙古自治区', 广西: '广西壮族自治区', 西藏: '西藏自治区', 宁夏: '宁夏回族自治区', 新疆: '新疆维吾尔自治区',
  香港: '香港特别行政区', 澳门: '澳门特别行政区', 台湾: '台湾省'
};

function extractRegion(rawText) {
  let text = String(rawText || '').trim();
  let province = '';
  let city = '';
  let district = '';

  // 1. 匹配完整省/直辖市/自治区名
  for (const p of PROVINCES) {
    const idx = text.indexOf(p);
    if (idx !== -1) {
      province = p;
      text = `${text.slice(0, idx)} ${text.slice(idx + p.length)}`.trim();
      break;
    }
  }
  // 若未带“省/市”后缀，按简称匹配
  if (!province) {
    for (const [shortName, fullName] of Object.entries(SHORT_PROVINCE_MAP)) {
      const reg = new RegExp(`(^|[\\s,，;；:：])${shortName}(?=[\\u4e00-\\u9fa5])`);
      const m = text.match(reg);
      if (m) {
        province = fullName;
        const pos = m.index + m[1].length;
        text = `${text.slice(0, pos)} ${text.slice(pos + shortName.length)}`.trim();
        break;
      }
    }
  }

  // 直辖市直接把 city 设为直辖市名
  if (province && MUNICIPALITIES.some((m) => province.startsWith(m))) {
    city = province;
    // 去掉重复的“北京市北京市”
    if (text.startsWith(city)) text = text.slice(city.length).trim();
  } else {
    const cityMatch = text.match(/([\u4e00-\u9fa5]{2,8}(?:市|自治州|地区|盟))/);
    if (cityMatch) {
      city = cityMatch[1];
      text = text.replace(cityMatch[0], ' ').trim();
    }
  }

  // 3. 匹配区/县/旗（非贪婪，避免把“南山区科技园南区”连在一起吃掉）
  const distMatch = text.match(/([\u4e00-\u9fa5]{2,5}?(?:新区|区|县|旗))/);
  if (distMatch) {
    district = distMatch[1];
    text = text.replace(distMatch[0], ' ').trim();
  }

  return { province, city, district, rest: text.replace(/\s+/g, ' ').trim() };
}

function parseLocationAddress(addressStr = '', poiName = '') {
  const { province, city, district, rest } = extractRegion(addressStr);
  const cleanPoi = String(poiName || '').trim();
  let detailAddress = rest;
  if (cleanPoi && !detailAddress.includes(cleanPoi)) {
    detailAddress = detailAddress ? `${detailAddress} ${cleanPoi}` : cleanPoi;
  }
  return {
    province,
    city,
    district,
    detailAddress: detailAddress.trim()
  };
}

function parseSmartAddress(rawInput = '') {
  let text = String(rawInput || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[，、；;]/g, ' ')
    .trim();

  if (!text) {
    return { recipientName: '', phone: '', province: '', city: '', district: '', detailAddress: '' };
  }

  // 1. 尝试提取显式标注的收件人姓名
  let recipientName = '';
  const explicitName = text.match(/(?:收件人|收货人|联系人|姓名)\s*[:：]?\s*([\u4e00-\u9fa5A-Za-z·]{2,12})/);
  if (explicitName) {
    recipientName = explicitName[1].trim();
    text = text.replace(explicitName[0], ' ');
  }

  // 去除常见标签前缀
  text = text.replace(/(?:收件人|收货人|联系人|姓名|手机号|联系电话|电话|手机|所在地区|收货地址|详细地址|地址)\s*[:：]/g, ' ');

  // 2. 提取手机号（兼容带空格或横杠的 11 位手机号，如 138-0013-8000）
  let phone = '';
  const phoneMatch = text.match(/(?:\+?86[\s-]?)?(1[3-9]\d[\s-]?\d{4}[\s-]?\d{4})/);
  if (phoneMatch) {
    phone = phoneMatch[1].replace(/[\s-]/g, '');
    text = text.replace(phoneMatch[0], ' ');
  } else {
    const telMatch = text.match(/0\d{2,3}-?\d{7,8}/);
    if (telMatch) {
      phone = telMatch[0];
      text = text.replace(telMatch[0], ' ');
    }
  }

  // 3. 提取省市区
  const { province, city, district, rest } = extractRegion(text);

  // 4. 若尚未识别出姓名，从剩余片段中找短的人名片段（2~4个汉字且不含常见地址词）
  const tokens = rest.split(/\s+/).filter(Boolean);
  const addrKeyword = /(路|街|道|巷|弄|号|栋|幢|楼|单元|室|层|村|镇|乡|小区|大厦|广场|中心|花园|公寓|园区|工业园|科技园|大学|医院|学校|府|苑|城|里|坊)/;
  const detailTokens = [];

  for (const tok of tokens) {
    if (!recipientName && /^[\u4e00-\u9fa5·]{2,4}$/.test(tok) && !addrKeyword.test(tok)) {
      recipientName = tok;
    } else {
      detailTokens.push(tok);
    }
  }

  return {
    recipientName,
    phone,
    province,
    city,
    district,
    detailAddress: detailTokens.join(' ').trim()
  };
}

module.exports = {
  parseSmartAddress,
  parseLocationAddress
};
