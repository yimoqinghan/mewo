const { asset } = require('../../../utils/assets');

const CREATOR_STYLES = [
  { id: 'city-travel', name: '城市漫游', shortName: '旅游', desc: '选一座城 · 随机打卡著名地标', needsCity: true, promptText: '以参考图中的猫咪为主角，拍摄一张在所选城市著名地标旅行打卡的实景照片：严格保留原猫原本的品种、毛色、花纹与五官特征，装扮、姿态与光线随场景自然变化，35mm 电影感旅拍实景，无文字水印。', prompt: '猫咪城市旅行实景打卡摄影，严格保留参考图原猫品种花色与五官，装扮与姿态自然不雷同，真实户外光影与浅景深，无文字水印', example: asset('style-examples/city-travel.webp') },
  { id: 'birthday-editorial', name: '生日特刊', shortName: '生日', desc: '法式寿星大片 · 烛光蛋糕', promptText: '以参考图中的猫咪为主角，拍一张法式胶片杂志风格的年度生日限定大片：严格保留原猫原本的品种、毛色、花纹与五官特征；可根据猫咪气质自然搭配迷你皇冠、小领结或无配饰原生出镜；猫咪灵动地与温暖烛光小蛋糕互动（端坐、好奇轻嗅、歪头或挥爪），暖调胶片光影与香槟金星尘氛围，高级杂志封面构图，不千篇一律，无乱码文字。', prompt: '法式胶片杂志猫咪生日大片，严格保留参考图原猫品种花色与五官，按猫咪气质自然搭配轻生日配饰或原生出镜，温暖烛光与精致小蛋糕，浅景深电影暖光与高级留白排版构图', example: asset('style-examples/birthday-editorial.webp') },
  { id: 'sticker-pop', name: '贴纸潮玩', shortName: '贴纸', desc: '适合头像、贴纸和周边', promptText: '以参考图中的猫咪为主角，设计一张可直接分享的潮玩手账贴纸：严格保留原猫原本的品种、毛色、花纹与五官神态，主体完整轮廓清晰，按猫咪气质搭配少量俏皮小元素（不遮挡脸部），构图生动不呆板。', prompt: '潮玩贴纸视觉，严格保留参考图原猫毛色花纹与五官，主体轮廓清晰、边缘干净，留出适合裁切的安全边距', example: asset('style-examples/sticker-pop.webp') },
  { id: 'editorial', name: '杂志大片', shortName: '杂志', desc: '高级感封面构图', promptText: '以参考图中的猫咪为主角，拍一张时尚杂志封面大片：严格保留原猫原本的品种、毛色、花纹与气质，按它的性格定制匹配的大片布光、姿态与高级留白构图，像一位独一无二的猫咪明星。', prompt: '时尚杂志大片，严格保留参考图原猫毛色花纹与五官，视觉中心明确、留白排版高级，光影与姿态自然有个性', example: asset('style-examples/editorial.webp') },
  { id: 'orange-red-lab', name: '橙红实验', shortName: '橙红', desc: '高对比情绪海报', promptText: '以参考图中的猫咪为主角，拍一张橙红色情绪实验海报：严格保留原猫原本的毛色、花纹、瞳色与胡须细节；用高对比红橙逆光与浓郁暗部勾勒立体轮廓，带一点速度感与实验摄影的轻微拖影，主体突出，底部留出简洁构图空间。', prompt: '橙红实验摄影，严格保留参考图原猫毛色花纹与五官，高对比红橙逆光勾边，浓郁暗部光影，细腻毛发与眼睛高光，轻微运动拖影，电影海报构图，底部留白', example: asset('style-examples/orange-red-lab.webp') },
  { id: 'storybook', name: '童话绘本', shortName: '绘本', desc: '柔和、温暖、有故事', promptText: '以参考图中的猫咪为主角，放进一个温暖有故事感的童话绘本场景：严格保留原猫原本的毛色花纹与神态，让它自然置身于柔和自然光与手绘小道具中，像绘本里独一无二的一页。', prompt: '温暖的童话绘本插画，严格保留参考图原猫毛色花纹与五官，柔和自然光，细腻纸张纹理，富有故事感', example: asset('style-examples/storybook.webp') },
  { id: 'cinema', name: '电影海报', shortName: '海报', desc: '强氛围、强叙事', promptText: '以参考图中的猫咪为主角，设计一张有剧情张力的电影海报：严格保留原猫原本的品种、毛色与眼神气质，结合前景线索与戏剧光影营造沉浸氛围，让画面一眼充满故事感。', prompt: '电影海报构图，严格保留参考图原猫毛色花纹与五官，戏剧性光影，主体突出，色彩层次丰富，具有叙事张力', example: asset('style-examples/cinema.webp') },
  { id: 'social-avatar', name: '社交头像', shortName: '头像', desc: '适合头像与个人主页', promptText: '以参考图中的猫咪为主角，做成一张一眼认得出的高颜值社交头像：严格保留原猫原本的毛色花纹、瞳色与招牌表情，背景简洁协调并带一个小记忆点，缩小后依然清晰醒目。', prompt: '社交头像构图，严格保留参考图原猫毛色花纹与五官，主体居中清晰，背景简洁协调，缩小后依然醒目', example: asset('style-examples/social-avatar.webp') },
  { id: 'ink-style', name: '东方水墨', shortName: '水墨', desc: '留白与东方气韵', promptText: '以参考图中的猫咪为主角，融入一幅有呼吸感的东方水墨画面：严格保留原猫原本的毛色花纹与神韵，用克制留白、风影、宣纸肌理与一件雅致小物件衬托它的气质，不堆叠多余装饰。', prompt: '东方水墨与现代平面设计结合，严格保留参考图原猫毛色花纹与神态，克制留白，墨色层次丰富，画面雅致', example: asset('style-examples/ink-style.webp') },
  { id: 'dopamine-rainbow', name: '七彩多巴胺', shortName: '多巴胺', desc: '高饱和糖果色 · 快乐溢屏', promptText: '以参考图中的猫咪为主角，放进高饱和七彩多巴胺糖果世界：严格保留原猫原本的毛色花纹与灵动大眼（不遮挡眼睛），用明快的樱花粉、柠檬黄、薄荷绿、电光蓝和香芋紫碰撞出元气波普视觉，搭配彩虹云朵与趣味涂鸦贴纸，快乐溢屏。', prompt: '七彩多巴胺波普潮玩风格，严格保留参考图原猫花色与灵动五官（不遮挡眼睛），高饱和马卡龙与霓虹撞色背景，俏皮彩虹贴纸与柔光渐变，质感细腻高级', example: asset('style-examples/dopamine-rainbow.webp') },
  { id: 'cube-fluff', name: '方方吐司喵', shortName: '方块喵', desc: '爆火立方体毛绒方块造型', promptText: '以参考图中的猫咪为主角，做成爆火的超萌“毛绒立方体方块造型”：整只猫咪蓬松柔软的毛发被精致修剪塑形成圆润规整的正方体吐司块，严格保留原猫原本的毛色花纹、瞳色、鼻色与胡须，安静乖巧地趴在真实桌面或宠物美容台中央，写实摄影质感、自然棚拍柔光，反差萌拉满。', prompt: '写实宠物摄影，将参考图猫咪完整塑形成蓬松毛绒的正方体吐司方块造型，棱角圆润毛茸茸，严格保留原猫真实毛色花纹、瞳色与鼻色，自然室内柔光与浅景深，呆萌可爱', example: asset('style-examples/cube-fluff.webp') }
];

function getEnabledStyleIds(savedIds) {
  const ids = Array.isArray(savedIds) ? savedIds : [];
  return ids.length ? ids : CREATOR_STYLES.map((item) => item.id);
}

function withEnabled(savedIds) {
  const enabled = new Set(getEnabledStyleIds(savedIds));
  return CREATOR_STYLES.map((item) => ({ ...item, enabled: enabled.has(item.id) }));
}

module.exports = { CREATOR_STYLES, getEnabledStyleIds, withEnabled };
