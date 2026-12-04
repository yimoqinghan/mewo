const CITY_LANDMARKS = {
  北京: [
    { name: '故宫红墙琉璃瓦', scene: '午后斜阳洒在朱红宫墙与金黄琉璃瓦屋檐下，远处是壮丽的故宫角楼轮廓' },
    { name: '慕田峪长城烽火台', scene: '蜿蜒在苍翠山脊上的古老长城青砖城垛，远山云雾缭绕、日光澄澈' },
    { name: '颐和园十七孔桥', scene: '波光粼粼的昆明湖畔石栏杆旁，背景是优雅的十七孔桥与万寿山佛香阁' },
    { name: '天坛祈年殿', scene: '蓝天白云下宏伟的三重檐蓝瓦祈年殿与汉白玉栏杆，古典对称建筑光影' },
    { name: '什刹海胡同银杏', scene: '老北京青砖灰瓦胡同与湖畔垂柳，夕阳泛起温柔金色涟漪' }
  ],
  上海: [
    { name: '外滩与陆家嘴天际线', scene: '黄浦江畔复古石栏杆前，对岸东方明珠与陆家嘴摩天大楼在蓝调时刻亮起璀璨灯火' },
    { name: '武康大楼梧桐街角', scene: '法式浪漫梧桐树影下的红砖船型武康大楼街角，暖阳洒在复古红砖立面' },
    { name: '豫园九曲桥', scene: '飞檐翘角的江南古建与灯笼倒映在九曲桥湖面，古韵典雅' },
    { name: '安福路咖啡街景', scene: '阳光透过法桐树叶落在老洋房咖啡馆露天木桌，慵懒海派街拍氛围' }
  ],
  西安: [
    { name: '大雁塔与盛唐飞檐', scene: '夕阳余晖下的千年大雁塔古塔与红墙翠竹，广场灯笼渐次亮起，盛唐气韵十足' },
    { name: '西安古城墙永宁门', scene: '厚重沧桑的明代古城墙青砖城垛与朱红城楼，暖金落日勾勒飞檐剪影' },
    { name: '钟楼华灯夜景', scene: '夜幕降临时金碧辉煌的西安钟楼雕梁画栋，车流光轨在远景柔和虚化' },
    { name: '大唐不夜城灯火街', scene: '流光溢彩的盛唐宫灯与诗意灯牌长街，古今交融的浪漫夜色' },
    { name: '曲江池唐风湖岸', scene: '唐风亭台楼阁与湖岸垂柳石阶，午后阳光温暖静谧' }
  ],
  成都: [
    { name: '宽窄巷子青砖竹影', scene: '川西民居青砖黛瓦与翠绿修竹之间，复古木门挂着暖红灯笼，悠闲安逸' },
    { name: '锦里红灯笼古街', scene: '古色古香的木质廊檐挂满温暖红灯笼，石板路泛着柔和暖光' },
    { name: '杜甫草堂清幽竹林', scene: '红墙夹道与婆娑翠竹掩映的川西茅屋庭院，光影斑驳静谧' },
    { name: '太古里大慈寺红墙', scene: '古刹红墙与现代川西坡屋顶交织，潮流与古韵并存的成都街景' }
  ],
  杭州: [
    { name: '西湖断桥与雷峰塔', scene: '烟波浩渺的西湖断桥石阶旁，远山如黛，雷峰塔矗立在金色夕阳湖畔' },
    { name: '北山街梧桐湖岸', scene: '百年法国梧桐树荫下的西湖湖岸长椅，湖面游船轻轻划过' },
    { name: '灵隐寺禅意石阶', scene: '苍翠古木与苔藓石阶旁的黄墙飞檐，晨雾微光透出江南禅意' },
    { name: '钱塘江城市阳台', scene: '开阔江面与现代城市天际线在粉紫晚霞中熠熠生辉' }
  ],
  重庆: [
    { name: '洪崖洞吊脚楼夜景', scene: '层层叠叠金光璀璨的巴渝吊脚楼依山而建，嘉陵江面倒映千与千寻般梦幻灯火' },
    { name: '李子坝轻轨观景台', scene: '立体魔幻山城背景中，单轨列车正穿梭在青山绿树与错落楼宇之间' },
    { name: '长江索道江景', scene: '云雾轻绕的两江交汇处，复古索道缆车缓缓滑过渝中半岛天际线' },
    { name: '鹅岭二厂天台', scene: '复古工业红砖文创天台，俯瞰壮阔的山城江景与落日余晖' }
  ],
  南京: [
    { name: '夫子庙秦淮河画舫', scene: '灯火温柔的秦淮河岸与白墙黛瓦古建，游船画舫在河面划开金色涟漪' },
    { name: '明孝陵石象路', scene: '金黄银杏与火红枫叶交织的六百年神道，秋日暖阳穿过林荫' },
    { name: '鸡鸣寺樱花古道', scene: '淡粉樱花漫天飞舞，古寺明黄高墙与药师佛塔掩映在花海之中' },
    { name: '中山陵梧桐大道', scene: '参天法桐织就的金色绿荫长廊，光斑洒在静谧林荫路上' }
  ],
  苏州: [
    { name: '平江路小桥流水', scene: '粉墙黛瓦、青石板河岸与摇橹乌篷船，江南水乡温婉如画' },
    { name: '拙政园江南园林', scene: '漏窗花影、曲廊荷塘与假山亭台，步移景异的古典园林意境' },
    { name: '山塘街灯火河岸', scene: '暮色蓝调下的七里山塘红灯笼与拱桥倒影，诗意江南夜景' },
    { name: '金鸡湖东方之门', scene: '开阔湖畔栈道与现代地标东方之门在柔和日落晚霞中交相辉映' }
  ],
  厦门: [
    { name: '鼓浪屿红砖洋房海角', scene: '红砖南洋老别墅、盛放三角梅与湛蓝海天一色，海风轻拂' },
    { name: '环岛路椰林沙滩', scene: '阳光明媚的细软沙滩、摇曳椰子树与蔚蓝海浪，清新海滨度假感' },
    { name: '演武大桥海滨观景台', scene: '碧蓝大海与厦门双子塔天际线在晴朗日光下通透闪耀' }
  ],
  青岛: [
    { name: '栈桥回澜阁与海鸥', scene: '蔚蓝海面上延伸的长桥与八角回澜阁，几只洁白海鸥在海风中盘旋' },
    { name: '八大关红瓦绿树街角', scene: '欧式红瓦石墙洋房与葱郁树影，海滨老城浪漫宁静' },
    { name: '琴屿路海边礁石', scene: '红白灯塔、碧海礁石与温柔落日橘子海，氛围治愈' }
  ],
  广州: [
    { name: '广州塔珠江夜景', scene: '珠江江畔微风拂面，对岸流光溢彩的广州塔小蛮腰倒映在夜色江面' },
    { name: '永庆坊岭南骑楼', scene: '满洲窗花、青砖骑楼与月亮桥流水，地道广府岭南风情' },
    { name: '沙面欧陆风情街', scene: '参天古榕树下的复古薄荷绿欧式洋楼，阳光柔和惬意' }
  ],
  深圳: [
    { name: '深圳湾海滨长廊', scene: '宽阔海湾绿道与春笋天际线在金色落日与海风中明朗舒展' },
    { name: '人才公园璀璨夜景', scene: '倒映着现代摩天楼群灯光秀的静谧湖岸，摩登都市气息' },
    { name: '较场尾海边民宿', scene: '彩色海边小屋与清澈浅蓝海水，轻松惬意的南国海滨' }
  ],
  武汉: [
    { name: '黄鹤楼飞檐江景', scene: '金黄琉璃瓦层叠高耸的黄鹤楼与长江大桥在落日余晖中气势恢宏' },
    { name: '东湖凌波门栈道', scene: '伸入碧蓝湖面的木栈道与橘色晨光日出，清新治愈' },
    { name: '江汉路复古建筑街', scene: '百年钟楼与欧式老建筑在暖阳下散发独特老汉口文艺气质' }
  ],
  长沙: [
    { name: '橘子洲头湘江畔', scene: '湘江清风拂过绿荫江岸，对岸城市天际线在晚霞下温柔闪亮' },
    { name: '岳麓山爱晚亭', scene: '红枫簇拥的朱红飞檐古亭，山林清幽诗意' },
    { name: '太平老街烟火霓虹', scene: '青石板古街与温暖市井灯火，充满活力的星城夜色' }
  ],
  丽江: [
    { name: '丽江古城小桥与玉龙雪山', scene: '纳西族青瓦木楼、鲜花流水古巷，抬头可见圣洁壮丽的玉龙雪山雪峰' },
    { name: '束河古镇暖阳石板路', scene: '高原通透蓝天下安静的青石古镇与潺潺雪水溪流' }
  ],
  大理: [
    { name: '洱海生态廊道与苍山', scene: '湛蓝如镜的洱海湖畔公路、白色礁石与云雾缭绕的苍山十九峰' },
    { name: '大理古城洋人街花墙', scene: '白族青瓦照壁与盛放鲜花，高原阳光清澈温暖' }
  ],
  桂林: [
    { name: '漓江山水竹筏画卷', scene: '青翠喀斯特奇峰倒映在碧玉般平静的漓江水面，轻舟竹筏宛若水墨仙境' },
    { name: '象鼻山漓江畔', scene: '标志性的象鼻山奇岩与碧绿江水，阳光洒满山水之间' }
  ],
  拉萨: [
    { name: '布达拉宫红白宫墙', scene: '澄澈高原蓝天白云下庄严神圣的布达拉宫红白建筑群，阳光金辉耀眼' },
    { name: '八廓街转经古巷', scene: '藏式白墙彩窗与飘扬经幡，阳光灿烂的日光之城街景' }
  ],
  哈尔滨: [
    { name: '圣索菲亚大教堂雪景', scene: '漫天轻雪飘落在拜占庭风格墨绿穹顶与红砖教堂前，暖黄路灯充满童话浪漫' },
    { name: '中央大街面包石冬夜', scene: '欧式百年建筑挂满暖金灯串，雪后复古面包石街道如梦似幻' }
  ],
  三亚: [
    { name: '亚龙湾椰林碧海', scene: '高大椰子树、洁白细腻沙滩与果冻般澄澈蓝绿海水，热带海岛阳光明媚' },
    { name: '椰梦长廊橘子海日落', scene: '绵长海湾与绚烂粉橘晚霞倒映沙滩，海风浪漫惬意' }
  ],
  敦煌: [
    { name: '鸣沙山月牙泉大漠', scene: '金色连绵沙丘环抱一弯碧绿月牙泉与古风亭阁，大漠夕阳苍茫绝美' }
  ],
  洛阳: [
    { name: '应天门盛唐宫阙夜景', scene: '宏伟辉煌的隋唐洛阳城应天门红墙金瓦，华灯初上梦回神都' },
    { name: '龙门石窟伊水畔', scene: '伊河两岸青山石崖与历史悠久的石窟长廊，厚重壮阔' }
  ],
  香港: [
    { name: '维多利亚港霓虹天际线', scene: '海风吹拂的海滨长廊，维港摩天楼群与天星小轮在璀璨夜色中闪耀' }
  ],
  澳门: [
    { name: '大三巴牌坊石阶', scene: '暖阳下的巴洛克风情大三巴牌坊与复古葡式彩墙街巷，悠闲迷人' }
  ],
  天津: [
    { name: '天津之眼海河夜景', scene: '璀璨摩天轮横跨海河水面，欧式洋楼与桥影在夜色中流光溢彩' },
    { name: '五大道欧式洋楼街', scene: '红砖小洋楼与法桐绿荫相映，文艺典雅的近代风情街区' }
  ]
};

function normalizeCityName(raw) {
  return String(raw || '').replace(/(省|市|特别行政区|自治区)$/, '').trim();
}

function normalizePickedCity(regionArr = []) {
  const [prov = '', city = ''] = Array.isArray(regionArr) ? regionArr : [];
  const raw = (!city || city === '市辖区' || city === '县' || city === '自治区直辖县级行政区划') ? prov : city;
  return normalizeCityName(raw) || '西安';
}

function getLandmarksForCity(city) {
  const clean = normalizeCityName(city) || '西安';
  if (CITY_LANDMARKS[clean]?.length) {
    return CITY_LANDMARKS[clean];
  }
  return [
    {
      name: `${clean}标志性人文地标`,
      scene: `${clean}最具代表性的著名城市地标与历史文化风景，当地特色建筑轮廓清晰、光影温暖通透`
    },
    {
      name: `${clean}人气风景老街`,
      scene: `${clean}充满烟火气与地方风情的著名风景古街或滨水观景步道，午后暖阳洒下迷人光斑`
    }
  ];
}

function pickRandomLandmark(city, excludeName = '') {
  const list = getLandmarksForCity(city);
  const candidates = list.length > 1 && excludeName
    ? list.filter((item) => item.name !== excludeName)
    : list;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] || list[0];
  return chosen;
}

const TRAVEL_ACCESSORIES = [
  '不佩戴额外服饰与道具，保持猫咪最自然松弛的原生毛发状态出镜',
  '脖子上随意挂着一枚小巧复古胶片相机，轻盈不遮挡胸毛',
  '系着一条低饱和度棉麻旅行小方巾，增添随性度假感',
  '身旁放着一只迷你复古帆布旅行小包，与猫咪自然同框',
  '头顶轻巧歪戴一顶迷你编织小草帽，不遮挡耳朵和眼睛',
  '佩戴一条轻薄柔软的条纹小围巾，衬托出悠闲旅拍氛围'
];

const TRAVEL_POSES = [
  '惬意趴在前景石栏或木桌边，回眸看向镜头轻轻眨眼',
  '优雅端坐在前景开阔处，微微侧头远眺背后的风景，神态从容',
  '漫步走在前景石板路或观景步道上，被低机位自然抓拍到回头瞬间',
  '好奇伸出一只小爪子轻触前景花枝或栏杆，眼神灵动专注',
  '蜷卧在当地特色的复古木椅或石阶上享受微风，姿态松弛治愈',
  '从前景门廊或街角探出小脑袋俏皮望向镜头，极具故事感'
];

const TRAVEL_LIGHTING = [
  '清晨柔和微光与淡雅空气感，画面通透清新',
  '午后明朗自然光穿过树影洒下斑驳光斑，温暖松弛',
  '黄金落日时刻的暖橘侧逆光，在猫咪绒毛边缘勾勒出细腻金边',
  '暮色蓝调时刻，建筑暖黄灯火刚刚点亮，浪漫富有电影层次',
  '微风晴朗的柔和漫射天光，色彩真实干净、质地细腻'
];

const TRAVEL_CAMERA_STYLES = [
  '35mm 纪实人文旅行街拍，自然景深与真实生活抓拍感',
  '85mm 大光圈人像电影特写，柔和奶油虚化背景与细腻毛发质感',
  '低机位广角旅行打卡构图，兼顾猫咪主体与宏伟地标建筑气势',
  '日系富士胶片旅拍色调，色彩清澈柔和、富有情绪氛围',
  '高端旅行杂志特辑摄影构图，光影克制高级、画面呼吸感强'
];

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)] || list[0];
}

function buildCityTravelPrompt(city, landmark) {
  const cleanCity = normalizeCityName(city) || '西安';
  const spot = landmark || pickRandomLandmark(cleanCity);
  const accessory = pickOne(TRAVEL_ACCESSORIES);
  const pose = pickOne(TRAVEL_POSES);
  const lighting = pickOne(TRAVEL_LIGHTING);
  const cameraStyle = pickOne(TRAVEL_CAMERA_STYLES);

  const promptText = `以参考图中的猫咪为主角，拍摄一张在「${cleanCity} · ${spot.name}」旅行打卡的实景照片：严格保留参考图猫咪原本的品种、毛色、花纹、耳型与五官特征；${accessory}；猫咪${pose}；背景真实呈现${spot.scene}；整体采用${lighting}，${cameraStyle}，真实户外光影融合、毛发细节清晰自然，不出现乱码文字、路人抢镜或水印。`;
  const skillPrompt = `猫咪城市旅行实景打卡摄影，严格保留参考图原猫品种花色与五官，地点：${cleanCity}${spot.name}，装扮：${accessory}，姿态：${pose}，光线：${lighting}，镜头：${cameraStyle}，无文字水印`;
  return {
    city: cleanCity,
    landmarkName: spot.name,
    promptText,
    skillPrompt
  };
}

module.exports = {
  CITY_LANDMARKS,
  normalizeCityName,
  normalizePickedCity,
  getLandmarksForCity,
  pickRandomLandmark,
  buildCityTravelPrompt
};
