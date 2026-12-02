// 离线中国主要城市经纬度表（仅解析到城市级，不依赖外部付费地理编码 API，保护用户隐私）
export const CHINA_CITIES = [
  { city: '北京', province: '北京', lat: 39.9042, lng: 116.4074 },
  { city: '上海', province: '上海', lat: 31.2304, lng: 121.4737 },
  { city: '广州', province: '广东', lat: 23.1291, lng: 113.2644 },
  { city: '深圳', province: '广东', lat: 22.5431, lng: 114.0579 },
  { city: '杭州', province: '浙江', lat: 30.2741, lng: 120.1551 },
  { city: '成都', province: '四川', lat: 30.5728, lng: 104.0668 },
  { city: '重庆', province: '重庆', lat: 29.5630, lng: 106.5516 },
  { city: '武汉', province: '湖北', lat: 30.5928, lng: 114.3055 },
  { city: '南京', province: '江苏', lat: 32.0603, lng: 118.7969 },
  { city: '苏州', province: '江苏', lat: 31.2989, lng: 120.5853 },
  { city: '西安', province: '陕西', lat: 34.3416, lng: 108.9398 },
  { city: '天津', province: '天津', lat: 39.0842, lng: 117.2010 },
  { city: '长沙', province: '湖南', lat: 28.2282, lng: 112.9388 },
  { city: '郑州', province: '河南', lat: 34.7466, lng: 113.6253 },
  { city: '青岛', province: '山东', lat: 36.0671, lng: 120.3826 },
  { city: '济南', province: '山东', lat: 36.6512, lng: 117.1201 },
  { city: '厦门', province: '福建', lat: 24.4798, lng: 118.0894 },
  { city: '福州', province: '福建', lat: 26.0745, lng: 119.2965 },
  { city: '宁波', province: '浙江', lat: 29.8683, lng: 121.5440 },
  { city: '温州', province: '浙江', lat: 27.9938, lng: 120.6994 },
  { city: '无锡', province: '江苏', lat: 31.4912, lng: 120.3119 },
  { city: '常州', province: '江苏', lat: 31.8112, lng: 119.9741 },
  { city: '合肥', province: '安徽', lat: 31.8206, lng: 117.2272 },
  { city: '昆明', province: '云南', lat: 25.0389, lng: 102.7183 },
  { city: '大连', province: '辽宁', lat: 38.9140, lng: 121.6147 },
  { city: '沈阳', province: '辽宁', lat: 41.8057, lng: 123.4315 },
  { city: '哈尔滨', province: '黑龙江', lat: 45.8038, lng: 126.5350 },
  { city: '长春', province: '吉林', lat: 43.8171, lng: 125.3235 },
  { city: '石家庄', province: '河北', lat: 38.0428, lng: 114.5149 },
  { city: '太原', province: '山西', lat: 37.8706, lng: 112.5489 },
  { city: '南昌', province: '江西', lat: 28.6829, lng: 115.8582 },
  { city: '南宁', province: '广西', lat: 22.8170, lng: 108.3665 },
  { city: '贵阳', province: '贵州', lat: 26.6470, lng: 106.6302 },
  { city: '海口', province: '海南', lat: 20.0440, lng: 110.1999 },
  { city: '三亚', province: '海南', lat: 18.2528, lng: 109.5119 },
  { city: '兰州', province: '甘肃', lat: 36.0611, lng: 103.8343 },
  { city: '银川', province: '宁夏', lat: 38.4872, lng: 106.2309 },
  { city: '西宁', province: '青海', lat: 36.6171, lng: 101.7782 },
  { city: '呼和浩特', province: '内蒙古', lat: 40.8426, lng: 111.7492 },
  { city: '乌鲁木齐', province: '新疆', lat: 43.8256, lng: 87.6168 },
  { city: '拉萨', province: '西藏', lat: 29.6500, lng: 91.1000 },
  { city: '东莞', province: '广东', lat: 23.0207, lng: 113.7518 },
  { city: '佛山', province: '广东', lat: 23.0215, lng: 113.1214 },
  { city: '珠海', province: '广东', lat: 22.2707, lng: 113.5767 },
  { city: '惠州', province: '广东', lat: 23.1115, lng: 114.4162 },
  { city: '中山', province: '广东', lat: 22.5176, lng: 113.3928 },
  { city: '泉州', province: '福建', lat: 24.8741, lng: 118.6757 },
  { city: '嘉兴', province: '浙江', lat: 30.7468, lng: 120.7555 },
  { city: '绍兴', province: '浙江', lat: 30.0024, lng: 120.5821 },
  { city: '金华', province: '浙江', lat: 29.0789, lng: 119.6474 },
  { city: '台州', province: '浙江', lat: 28.6564, lng: 121.4208 },
  { city: '南通', province: '江苏', lat: 31.9802, lng: 120.8943 },
  { city: '徐州', province: '江苏', lat: 34.2044, lng: 117.2859 },
  { city: '扬州', province: '江苏', lat: 32.3942, lng: 119.4129 },
  { city: '烟台', province: '山东', lat: 37.4638, lng: 121.4479 },
  { city: '潍坊', province: '山东', lat: 36.7069, lng: 119.1618 },
  { city: '洛阳', province: '河南', lat: 34.6197, lng: 112.4540 },
  { city: '保定', province: '河北', lat: 38.8739, lng: 115.4648 },
  { city: '唐山', province: '河北', lat: 39.6309, lng: 118.1802 },
  { city: '香港', province: '香港', lat: 22.3193, lng: 114.1694 },
  { city: '澳门', province: '澳门', lat: 22.1987, lng: 113.5439 },
  { city: '台北', province: '台湾', lat: 25.0330, lng: 121.5654 }
];

export const HOT_CITIES = [
  '上海', '北京', '深圳', '广州', '杭州', '成都', '重庆', '南京',
  '苏州', '武汉', '西安', '长沙', '天津', '厦门', '青岛', '宁波'
];

export function normalizeCityName(raw) {
  return String(raw || '')
    .trim()
    .replace(/特别行政区$|自治区$|自治州$|地区$|市$/, '')
    .slice(0, 16);
}

export function resolveCityFromCoords(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const item of CHINA_CITIES) {
    const dLat = (la - item.lat) * Math.PI / 180;
    const dLng = (ln - item.lng) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(la * Math.PI / 180) * Math.cos(item.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    const distKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    if (distKm < bestDist) {
      bestDist = distKm;
      best = item;
    }
  }
  // 距离中国城市中心超过 600km 时视为海外/未知
  if (!best || bestDist > 600) return { city: '海外', province: '' };
  return { city: best.city, province: best.province };
}
