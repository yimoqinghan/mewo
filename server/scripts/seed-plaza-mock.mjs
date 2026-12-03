/**
 * 生产环境「喵广场」冷启动 Mock 数据生成脚本（20 条多类型图文 + AI 图片模型实时生图 + COS 私有存储）
 * - 所有 Mock 账号均打上 user_identity.provider = 'plaza_mock'、tags = ['广场Mock测试账号'] 与 admin_note 特殊标记
 * - 后台管理平台会展示「测试Mock」徽标，后期可运行 `node scripts/cleanup-plaza-mock.mjs` 一键彻底删除
 * - 幂等设计：按 mockUid / postIndex 去重，重复执行不会产生重复数据
 */
import 'dotenv/config';
import { query, pool } from '../src/db/pool.js';
import { getProvider } from '../src/services/ai/index.js';
import { putObject, buildObjectKey } from '../src/services/storage/index.js';

const MOCK_USERS = [
  { uid: 'plaza-mock-u1', nickname: '小橘子的林妹妹', cat: { name: '年糕', breed: '金渐层', gender: '小公主', age: '1岁2个月', traits: ['粘人精', '干饭王'], personality: '喜欢踩奶的软糯小甜猫', role: '唐朝御膳房试吃官' } },
  { uid: 'plaza-mock-u2', nickname: '上海徐汇铲屎官阿泽', cat: { name: '黑糖', breed: '玄猫', gender: '小王子', age: '2岁', traits: ['酷盖', '护主'], personality: '外表高冷其实每天在门口等我下班', role: '暗夜江湖大侠' } },
  { uid: 'plaza-mock-u3', nickname: '布偶麻麻桃子', cat: { name: '棉花糖', breed: '布偶猫', gender: '小公主', age: '10个月', traits: ['仙女颜', '社牛'], personality: '一抱就发出小马达呼噜声', role: '云端小仙女' } },
  { uid: 'plaza-mock-u4', nickname: '橘座饲养员老陈', cat: { name: '大橘', breed: '中华田园猫', gender: '小王子', age: '3岁', traits: ['干饭狂魔', '松弛感'], personality: '十只橘猫九只胖，还有一只压塌炕', role: '皇家御前带刀侍卫' } },
  { uid: 'plaza-mock-u5', nickname: '奶牛猫受害者小周', cat: { name: '奥利奥', breed: '奶牛猫', gender: '小王子', age: '1岁5个月', traits: ['跑酷冠军', '戏精'], personality: '凌晨三点在客厅开运动会', role: '喜剧界在逃演员' } },
  { uid: 'plaza-mock-u6', nickname: '蓝胖子家的糯米', cat: { name: '汤圆', breed: '英短蓝猫', gender: '小王子', age: '2岁3个月', traits: ['圆脸担当', '佛系'], personality: '每天睡够18小时的养生猫', role: '慢生活哲学家' } },
  { uid: 'plaza-mock-u7', nickname: '杭州西湖吸猫日记', cat: { name: '奶芙', breed: '银渐层', gender: '小公主', age: '1岁8个月', traits: ['优雅', '爱拍照'], personality: '一举起手机就自动摆好姿势', role: '复古画报女明星' } },
  { uid: 'plaza-mock-u8', nickname: '三花妹妹的铲屎官', cat: { name: '栗子', breed: '三花猫', gender: '小公主', age: '1岁', traits: ['甜妹', '好奇宝宝'], personality: '看到纸箱必须钻进去的探险家', role: '森林采蘑菇精灵' } }
];

const MOCK_POSTS = [
  {
    userIdx: 0,
    title: '用言喵给年糕拍的宇航员大片！这也太可爱了吧🚀',
    content: '本来只是随手拍了一张年糕趴在沙发上的照片，结果生成出来的太空宇航员质感直接封神，毛发细节都还在！准备打印出来贴在工位上天天看～',
    tags: ['AI喵作', '晒出我的萌宠', '金渐层'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'A photorealistic studio portrait of a chubby golden British Shorthair cat wearing a detailed miniature white astronaut spacesuit with a tiny red bowtie, floating gently in a pastel dreamy starry studio background, crisp fur texture, warm soft lighting, adorable round eyes, high quality photography'
  },
  {
    userIdx: 1,
    postType: 'goodie',
    goodieMeta: { name: '黑糖的静音感应猫砂铲', category: '日用', verdict: '强烈安利', priceRange: '¥39–59', suitableFor: '夜里清理猫砂、怕吵醒主子的家庭' },
    title: '黑糖试了三天的静音感应猫砂铲，半夜铲屎终于不手忙脚乱🖤',
    content: '加班晚回来半小时，黑糖已经端端正正蹲在玄关等我。顺手把新买的感应猫砂铲也测了三晚：灯光不刺眼，开合声音比旧铲轻很多，最重要的是不会为了找角度把猫砂带得到处都是。小缺点是手柄对大手略短，但对租房党和夜猫子真的很友好。',
    tags: ['好物实测', '日用', '玄猫'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Use case: product-mockup. Asset type: authentic pet-owner product review photo. A sleek fluffy black cat with bright golden eyes sits beside a simple unbranded ergonomic cat-litter scoop and a tidy covered litter area in a real apartment entryway. Slightly imperfect smartphone composition, natural mixed evening light, believable everyday home texture, no staged advertising polish, no logos, no readable text, no watermark.'
  },
  {
    userIdx: 2,
    title: '棉花糖的法式油画风定妆照，像不像贵族小公主👑',
    content: '被闺蜜安利来玩言喵，给棉花糖试了复古油画风格，蓝色大眼睛配蕾丝小领结简直美到失语！顺便给棉花糖招个帅气布偶或者金渐层 CP～',
    tags: ['AI喵作', '求组CP', '布偶猫'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Classical Renaissance oil painting style portrait of a fluffy blue-eyed seal bicolor Ragdoll cat wearing a delicate cream lace collar and tiny pearl tiara, soft warm window light, rich painterly brushstrokes, royal museum aesthetic, ultra charming'
  },
  {
    userIdx: 3,
    postType: 'goodie',
    goodieMeta: { name: '松木豆腐猫砂体验装', category: '猫砂', verdict: '谨慎避坑', priceRange: '¥29–49', suitableFor: '想换低尘猫砂、家里通风较好的猫家庭' },
    title: '大橘帮我测了两周豆腐猫砂：结团不错，但别被“零粉尘”骗了☀️',
    content: '冬天下午三点，大橘照旧摊在飘窗上当一张发面馒头。我趁它睡觉把新猫砂换上，优点是结团快、脚感不硌，清理起来确实省事；但倒砂那一刻还是会有细粉，香味也比想象中明显。大橘本人没有抗议，所以给合租房和预算有限的家庭留一个“可以买小包装试试”的结论。',
    tags: ['好物实测', '猫砂', '避坑记录'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Use case: product-mockup. Asset type: candid cat-litter review scene. A plump orange tabby cat sleeps on a linen window cushion beside a clean open litter tray with pale natural wood-pellet cat litter, a small opened sample pouch with no branding, and a simple dust-catching mat. Warm afternoon sunbeams, real lived-in apartment, mildly imperfect iPhone photo, honest review mood, no logos, no readable text, no watermark.'
  },
  {
    userIdx: 4,
    title: '给奥利奥做了个赛博朋克机车大片，霸气侧漏🏍️',
    content: '平时在家傻乎乎拆家，没想到穿上小皮衣戴上护目镜这么帅！奶牛猫果然自带反差萌体质哈哈哈。',
    tags: ['AI喵作', '奶牛猫', '今日份可爱'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Stylish cinematic portrait of a tuxedo black-and-white cat wearing miniature cool aviator goggles on its forehead and a tiny vintage leather jacket, neon pastel Tokyo street bokeh at dusk, crisp realistic fur, playful hero pose'
  },
  {
    userIdx: 5,
    postType: 'goodie',
    goodieMeta: { name: '鸡胸肉冻干小方块', category: '零食冻干', verdict: '无限回购', priceRange: '¥25–45', suitableFor: '训练奖励、挑嘴但爱吃肉的猫咪' },
    title: '汤圆的周末试吃报告：这包鸡胸肉冻干，连纸箱都愿意从里面出来🍡',
    content: '刚买的新猫窝它不睡，偏偏挤在快递纸箱里把脸压成大饼。后来拿鸡胸肉冻干做召回训练，第一天只肯闻，第二天已经听到袋子声就主动从箱子里探头。颗粒偏大，我会掰成小块再喂；配料表干净、没有浓重腥味，汤圆连续吃了十天也没有软便，暂时列入无限回购。',
    tags: ['好物实测', '零食冻干', '英短蓝猫'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Use case: product-mockup. Asset type: casual pet treat review photo. A round-cheeked blue British Shorthair cat peeks out of a cardboard box toward a small ceramic plate holding plain chicken breast freeze-dried treats, with a simple unbranded resealable pouch blurred in the background. Bright natural daylight, candid smartphone framing, crumbs and small everyday imperfections, warm believable home texture, no logos, no readable text, no watermark.'
  },
  {
    userIdx: 6,
    title: '日系胶片感奶芙｜窗边发呆的小甜豆🎞️',
    content: '今天杭州出太阳了，给奶芙拍了一组日系奶油胶片感照片，银渐层的绿色眼睛在阳光下像两颗小翡翠！',
    tags: ['晒出我的萌宠', '今日份可爱', '银渐层'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Soft Japanese film photography portrait of a fluffy silver shaded chinchilla cat with sparkling emerald green eyes sitting near sheer white curtains, gentle morning light, dreamy pastel cream tones, Fuji Portra aesthetic, authentic photo'
  },
  {
    userIdx: 7,
    title: '栗子的春日野餐记🌸 带小三花解锁花海大片',
    content: '用言喵生成了樱花季野餐主题，栗子挎着迷你小草篮坐在花瓣里，连我妈看了都问我是不是带猫去公园拍的哈哈哈。',
    tags: ['AI喵作', '晒出我的萌宠', '三花猫'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Whimsical sunlit spring outdoor portrait of a cute calico cat sitting on a gingham picnic blanket surrounded by blooming pink cherry blossoms and a tiny woven basket of strawberries, dreamy bokeh, ultra detailed realistic fur'
  },
  {
    userIdx: 0,
    title: '年糕今天学会了击掌！奖励两根猫条🍖',
    content: '训练了一周终于会伸小肉垫和我击掌了，虽然每次都要先闻闻我手里有没有藏零食，但还是好有成就感！有同城干饭搭子吗？',
    tags: ['干饭搭子', '喵星人日常'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Close-up heartwarming photo of a cute golden British Shorthair cat raising one fluffy paw for a high-five with a human hand on a cozy beige sofa, bright happy eyes, warm indoor home lighting, realistic candid shot'
  },
  {
    userIdx: 1,
    title: '魔法学院院长黑糖上线✨ 谁要来上魔药课',
    content: '玄猫天生就和魔法师皮肤 100% 适配！戴上尖顶巫师帽、身边飘着暖金色小星光，直接当手机壁纸了。',
    tags: ['AI喵作', '玄猫'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Magical fantasy portrait of an adorable fluffy black cat wearing a miniature midnight-blue velvet wizard hat with tiny golden stars and a cozy scarf, sitting next to glowing amber potion bottles in a warm wooden library, cinematic Pixar-meets-photo style'
  },
  {
    userIdx: 2,
    title: '给棉花糖梳毛梳出一只“二胎”☁️',
    content: '换毛季的布偶麻麻谁懂啊，每天梳下来一团白花花的毛，随手搓了个小毛球戴在它头顶，它居然一脸享受。',
    tags: ['喵星人日常', '布偶猫'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Funny adorable home photo of a fluffy white and cream Ragdoll cat sitting calmly on a bed with a neat little round ball of brushed white cat fur balanced playfully on top of its head, soft bright daylight, realistic candid shot'
  },
  {
    userIdx: 3,
    title: '如果大橘开一家深夜食堂，菜单第一行一定写着“加大份”🍜',
    content: '这组图不是把猫硬塞进一张过分精致的海报里，而是保留了大橘那种“刚睡醒但已经准备开饭”的表情：白头巾有一点歪，爪子压着菜单，后面的拉面摊还冒着热气。它本人看完没有发表意见，只在我打开零食柜时迅速恢复了营业状态。',
    tags: ['AI喵作', '日系插画', '干饭搭子'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Use case: illustration-story. Asset type: playful editorial illustration. A chubby orange tabby cat with a sleepy just-woke-up expression runs a tiny late-night ramen stall, wearing a slightly crooked white chef headband and navy apron, one paw resting on a handwritten-looking menu with no legible text. Warm paper lanterns, steam, wood grain, loose ink outlines and gouache texture, intentionally imperfect charming composition, no logo, no watermark.'
  },
  {
    userIdx: 4,
    title: '抓拍到奥利奥伸懒腰变成液体的瞬间😂',
    content: '从猫爬架最顶层一路滑到沙发扶手，身体拉长了一米多，奶牛猫的骨头是不是都是橡皮泥捏的？',
    tags: ['喵星人日常', '今日份可爱'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Playful candid home photo of a black-and-white tuxedo cat doing a big long stretch across a soft cream fabric sofa, front paws extended far forward, cute pink nose, bright living room sunlight, natural authentic pet photography'
  },
  {
    userIdx: 5,
    postType: 'goodie',
    goodieMeta: { name: '奶油红手织猫咪围巾', category: '日用', verdict: '强烈安利', priceRange: '¥49–79', suitableFor: '怕冷、愿意接受穿戴的短毛猫' },
    title: '汤圆的冬日围巾测评：好看是真的，戴稳要靠一点耐心🧣',
    content: '给汤圆织了一条奶油红小围巾，第一次戴上它像年画娃娃，第二次就学会用爪子把结拨开。后来我把围巾改成更宽的魔术贴结构，终于能稳定十分钟拍完照。面料不扎、没有掉毛，适合短时间保暖和出镜；如果主子很抗拒穿戴，建议先从闻味道和奖励零食开始，别为了好看强行套。',
    tags: ['好物实测', '日用', '英短蓝猫'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Use case: product-mockup. Asset type: honest winter pet accessory review photo. A plump blue-grey British Shorthair cat wears a soft cream-red hand-knitted scarf with a simple practical closure, sitting near a window with warm fairy lights in the background. The scarf is slightly off-center as if just adjusted by hand, authentic fur and fabric texture, cozy but not glossy, casual home photography, no logo, no readable text, no watermark.'
  },
  {
    userIdx: 6,
    postType: 'goodie',
    goodieMeta: { name: '低敏鸡肉主粮小袋装', category: '主粮', verdict: '谨慎避坑', priceRange: '¥35–55', suitableFor: '换粮期、想先试吃的小体型猫' },
    title: '奶芙帮我试吃低敏鸡肉粮：先买小袋，别一上来就囤大包☕️',
    content: '奶芙平时像个很有原则的美食评论家，换粮第一天只在碗边坐着看。我用七天把新粮一点点混进旧粮，第三天它开始主动吃，便便状态也还稳定；不过颗粒比宣传图看起来更小，家里两只吃饭很快的猫可能会噎得慌。建议先买小袋观察适口性，别因为包装好看就直接囤半年。',
    tags: ['好物实测', '主粮', '换粮记录'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Use case: product-mockup. Asset type: natural pet food trial photo. A fluffy silver chinchilla cat sits beside a plain ceramic bowl containing small dry cat food pieces, with a small unbranded sample pouch and a kitchen scale softly out of focus. Sunlit home kitchen, neutral warm colors, slightly uneven casual phone framing, real-life texture rather than commercial advertising, no logos, no readable text, no watermark.'
  },
  {
    userIdx: 7,
    title: '栗子第一次看窗外下雪❄️ 小脑袋跟着雪花转',
    content: '南方小猫第一次见到飘雪，两只小爪子扒在玻璃窗上看了整整二十分钟，背影圆滚滚的像一颗焦糖布丁。',
    tags: ['晒出我的萌宠', '今日份可爱'],
    aspectRatio: 1.5,
    size: '1024x1536',
    prompt: 'Heartwarming candid photo of a cute calico cat standing on its hind legs with front paws pressed gently against a window pane watching soft white snowflakes falling outside, warm indoor room contrast, realistic natural photography'
  },
  {
    userIdx: 0,
    title: '年糕的 3D 盲盒手办风！好像真能摆在桌子上✨',
    content: '把年糕生成了软陶 3D 盲盒风格，圆乎乎的小短腿配上小铃铛项圈，真希望以后能直接定制成实体手办摆件！',
    tags: ['AI喵作', '今日份可爱'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Cute 3D blind-box collectible vinyl toy figurine of a chubby golden British Shorthair cat wearing a pastel mint collar with a golden bell, standing on a round cream display base, soft studio lighting, smooth matte clay texture, clean pastel backdrop'
  },
  {
    userIdx: 2,
    title: '晚上关灯后被窝里长出了一只小布偶🌙',
    content: '每天晚上刚钻进被窝，棉花糖就悄悄踩着猫步钻到我枕头边，把毛茸茸的大尾巴搭在我手腕上睡觉，幸福感拉满。',
    tags: ['喵星人日常', '布偶猫'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Intimate warm bedtime candid photo of a fluffy blue-eyed Ragdoll cat snuggled happily under a soft cream cotton duvet with only its cute head and fluffy paws peeking out, gentle bedside lamp glow, cozy realistic photography'
  },
  {
    userIdx: 4,
    postType: 'goodie',
    goodieMeta: { name: '会自己滚回来的薄荷球玩具', category: '玩具', verdict: '无限回购', priceRange: '¥19–35', suitableFor: '喜欢追逐、对薄荷味有反应的猫咪' },
    title: '奥利奥的玩具测评：会自己滚回来的薄荷球，真的能让它消停八分钟🌴',
    content: '打工人还没休年假，先让奥利奥替我测试新玩具。它一开始把会滚动的薄荷球当成入侵物种，绕着观察了五分钟，后来直接叼着满屋跑。优点是声音不算大、撞到墙会随机换方向；缺点是毛毡外壳容易沾灰，家里地板缝多的话要勤清理。对精力旺盛的猫，八分钟已经算很高的评价。',
    tags: ['好物实测', '玩具', '奶牛猫'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Use case: product-mockup. Asset type: playful but believable toy review photo. A tuxedo black-and-white cat investigates a small mint-colored rolling cat toy on a textured apartment floor, with a little catnip pouch blurred in the background. The cat is caught mid-pounce, motion slightly imperfect, late afternoon window light, candid smartphone photography, no beach, no sunglasses, no logos, no readable text, no watermark.'
  },
  {
    userIdx: 6,
    postType: 'goodie',
    goodieMeta: { name: '软包猫窝回购记录', category: '保健', verdict: '强烈安利', priceRange: '¥89–129', suitableFor: '关节敏感、喜欢蜷睡的成年猫' },
    title: '奶芙睡了一个月的软包猫窝：不治挑床，但至少愿意睡进去💤',
    content: '工作累了就抬头看旁边打呼噜的小家伙，顺便记录一下这只软包猫窝的真实使用感。奶芙以前只睡我的衣服堆，换成有支撑边的窝以后，前三天仍然嫌弃，第四天开始把它当午睡专属席位。底垫可以拆洗，边缘不容易塌；如果主子喜欢摊平睡，尺寸一定要买大一档。',
    tags: ['好物实测', '保健', '银渐层'],
    aspectRatio: 1.0,
    size: '1024x1024',
    prompt: 'Use case: product-mockup. Asset type: cozy home product review photo. A fluffy white-silver chinchilla cat curls into a sleeping ball inside a soft-sided washable cat bed, paws covering its nose, on a lived-in sofa with a folded blanket nearby. Gentle afternoon daylight, overhead candid phone photo with natural asymmetry, visible fabric texture, quiet and reassuring mood, no logo, no readable text, no watermark.'
  }
];

const SAMPLE_COMMENTS = [
  '啊啊啊这也太可爱了吧！想云吸一口🥹',
  '毛发质感好真实，求问是用哪个模板生成的呀？',
  '我家小猫想和它绑定亲密 CP！已经发邀请啦💞',
  '这个眼神谁顶得住，直接给主子加十根猫条！',
  '太治愈了，打工人的续命良药✨',
  '同款品种来打卡，简直一模一样哈哈哈',
  '颜值天花板！已点赞收藏，蹲更多更新～',
  '松弛感拉满，下辈子我也想当一只幸福的小猫🐾'
];

async function generateAndStoreImage(userId, prompt, size) {
  const provider = getProvider();
  const gen = await provider.generateImage({
    prompt,
    negativePrompt: '模糊、畸形肢体、多余的腿、文字水印、低画质',
    size: size || '1024x1024'
  });

  let buffer;
  let mime = gen.contentType || gen.mime || 'image/png';
  const remoteUrl = gen.url || (Array.isArray(gen.imageUrls) ? gen.imageUrls[0] : '');
  if (gen.buffer) {
    buffer = gen.buffer;
  } else if (gen.imageBase64) {
    buffer = Buffer.from(gen.imageBase64, 'base64');
  } else if (remoteUrl) {
    const resp = await fetch(remoteUrl);
    if (!resp.ok) throw new Error(`下载生成图失败: HTTP ${resp.status}`);
    const contentType = resp.headers.get('content-type');
    if (contentType && contentType.startsWith('image/')) mime = contentType.split(';')[0];
    buffer = Buffer.from(await resp.arrayBuffer());
  } else {
    throw new Error(`图片模型未返回有效图片数据: ${JSON.stringify(Object.keys(gen || {}))}`);
  }

  const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  const objectKey = buildObjectKey({ userId, purpose: 'output', ext });
  await putObject({ objectKey, buffer, contentType: mime });

  const assetRes = await query(
    `insert into asset (owner_user_id, storage, object_key, mime, byte_size, purpose, visibility, status)
     values ($1, 'cos', $2, $3, $4, 'output', 'private', 'ready')
     returning id`,
    [userId, objectKey, mime, buffer.length]
  );
  return { assetId: assetRes.rows[0].id, objectKey };
}

async function generateAndStoreImageWithRetry(userId, prompt, size, title) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await generateAndStoreImage(userId, prompt, size);
    } catch (error) {
      lastError = error;
      if (attempt >= 3) break;
      const waitMs = attempt * 4000;
      console.warn(`  ! 生图暂时失败（${attempt}/3）：${title}；${waitMs}ms 后重试：${error?.message || error}`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

async function ensureMockUser(spec) {
  const existing = await query(
    `select user_id from user_identity where provider = 'plaza_mock' and provider_uid = $1`,
    [spec.uid]
  );
  let userId;
  if (existing.rows.length) {
    userId = existing.rows[0].user_id;
    await query(
      `update app_user
       set display_name = $2,
           tags = array['广场Mock测试账号'],
           admin_note = '【测试Mock账号】用于喵广场前期冷启动展示，后期可一键清理',
           updated_at = now()
       where id = $1`,
      [userId, spec.nickname]
    );
  } else {
    const uRes = await query(
      `insert into app_user (display_name, status, account_tier, tags, admin_note, meow_coins, companion_days)
       values ($1, 'active', 'free', array['广场Mock测试账号'], '【测试Mock账号】用于喵广场前期冷启动展示，后期可一键清理', 80, 7)
       returning id`,
      [spec.nickname]
    );
    userId = uRes.rows[0].id;
    await query(
      `insert into user_identity (user_id, provider, provider_uid, meta)
       values ($1, 'plaza_mock', $2, '{"mock":true}'::jsonb)`,
      [userId, spec.uid]
    );
  }

  // 确保猫咪档案存在
  const catRes = await query(
    'select id, avatar_asset_id from cat where user_id = $1 and name = $2 and archived_at is null',
    [userId, spec.cat.name]
  );
  let catId;
  let hasAvatar = false;
  if (catRes.rows.length) {
    catId = catRes.rows[0].id;
    hasAvatar = Boolean(catRes.rows[0].avatar_asset_id);
  } else {
    const insertedCat = await query(
      `insert into cat (user_id, name, breed, gender, age, traits, personality, is_default)
       values ($1, $2, $3, $4, $5, $6, $7, true)
       returning id`,
      [userId, spec.cat.name, spec.cat.breed, spec.cat.gender, spec.cat.age, spec.cat.traits, spec.cat.personality]
    );
    catId = insertedCat.rows[0].id;
    await query(
      `insert into cat_persona (cat_id, past_life_role, status)
       values ($1, $2, 'confirmed')
       on conflict (cat_id) do nothing`,
      [catId, spec.cat.role]
    );
  }

  return { userId, catId, hasAvatar, spec };
}

async function main() {
  console.log('[seed-plaza-mock] 开始初始化 8 个测试Mock账户与猫咪档案...');
  const users = [];
  for (const spec of MOCK_USERS) {
    users.push(await ensureMockUser(spec));
  }

  console.log(`[seed-plaza-mock] 开始调用图片模型生成 ${MOCK_POSTS.length} 条广场多类型图文...`);
  let createdCount = 0;

  for (let i = 0; i < MOCK_POSTS.length; i++) {
    const postSpec = MOCK_POSTS[i];
    const owner = users[postSpec.userIdx];

    // 幂等检查：同用户同标题不重复生成
    const dup = await query(
      `select id from community_post where user_id = $1 and title = $2 and status = 'published'`,
      [owner.userId, postSpec.title]
    );
    if (dup.rows.length) {
      console.log(`  [${i + 1}/${MOCK_POSTS.length}] 已存在，跳过：${postSpec.title}`);
      continue;
    }

    console.log(`  [${i + 1}/${MOCK_POSTS.length}] 正在调用 ${getProvider().name} 生图：${postSpec.title}`);
    const { assetId, objectKey } = await generateAndStoreImageWithRetry(
      owner.userId,
      postSpec.prompt,
      postSpec.size,
      postSpec.title
    );

    // 顺手把第一张图设为该猫和该用户的头像，保证头像也是真实高清图
    if (!owner.hasAvatar) {
      await query('update cat set avatar_asset_id = $1 where id = $2', [assetId, owner.catId]);
      await query('update app_user set avatar_url = $1 where id = $2 and avatar_url is null', [objectKey, owner.userId]);
      owner.hasAvatar = true;
    }

    // 错峰发布时间（过去 7 天内随机分布，让广场时间线看起来自然真实）
    const hoursAgo = Math.floor(2 + i * 7.5 + (i % 3) * 2);
    const createdAt = new Date(Date.now() - hoursAgo * 3600 * 1000);

    const postType = postSpec.postType === 'goodie' ? 'goodie' : 'normal';
    const goodieMeta = postType === 'goodie' && postSpec.goodieMeta
      ? JSON.stringify(postSpec.goodieMeta)
      : null;

    const inserted = await query(
      `insert into community_post (
         user_id, cat_id, title, content, tags, post_type, goodie_meta, image_asset_ids,
         cover_aspect_ratio, like_count, favorite_count, comment_count, status, created_at, updated_at
       ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, array[$8]::uuid[], $9, 0, 0, 0, 'published', $10, $10)
       returning id`,
      [owner.userId, owner.catId, postSpec.title, postSpec.content, postSpec.tags, postType, goodieMeta, assetId, postSpec.aspectRatio, createdAt]
    );
    const postId = inserted.rows[0].id;

    // 真实互动：由其他 mock 账号互相点赞、收藏和留言
    const likerCount = 2 + (i % 5);
    let actualLikes = 0;
    for (let k = 1; k <= likerCount; k++) {
      const liker = users[(postSpec.userIdx + k) % users.length];
      if (liker.userId === owner.userId) continue;
      await query(
        'insert into community_post_like (post_id, user_id) values ($1, $2) on conflict do nothing',
        [postId, liker.userId]
      );
      actualLikes++;
      if (k <= 2) {
        await query(
          'insert into community_post_favorite (post_id, user_id) values ($1, $2) on conflict do nothing',
          [postId, liker.userId]
        );
      }
    }

    const commentCount = 1 + (i % 3);
    for (let c = 0; c < commentCount; c++) {
      const commenter = users[(postSpec.userIdx + c + 2) % users.length];
      const text = SAMPLE_COMMENTS[(i + c * 3) % SAMPLE_COMMENTS.length];
      const cmTime = new Date(createdAt.getTime() + (c + 1) * 18 * 60 * 1000);
      await query(
        `insert into community_post_comment (post_id, user_id, content, created_at)
         values ($1, $2, $3, $4)`,
        [postId, commenter.userId, text, cmTime]
      );
    }

    await query(
      `update community_post
       set like_count = $2,
           favorite_count = $3,
           comment_count = $4
       where id = $1`,
      [postId, actualLikes, Math.min(2, actualLikes), commentCount]
    );

    createdCount++;
    console.log(`  ✓ [${i + 1}/${MOCK_POSTS.length}] 完成 type=${postType} postId=${postId} likes=${actualLikes} comments=${commentCount}`);
  }

  console.log(`[seed-plaza-mock] 全部完成！本次新生成 ${createdCount} 条广场图文。`);
}

main()
  .catch((err) => {
    console.error('[seed-plaza-mock] 失败:', err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
