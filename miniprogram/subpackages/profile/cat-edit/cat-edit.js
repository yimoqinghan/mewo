const storage = require('../../../utils/storage');
const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const { promptQuotaApply } = require('../../../utils/quota-guide');
const { asset } = require('../../../utils/assets');
const {
  CAT_BREED_ITEMS,
  CAT_PERSONALITY_PRESETS,
  calculateAge,
  calculateCatAgeInfo,
  decorateCat,
  splitTags,
  validateWeight
} = require('../../../utils/cat-profile');
const { createLocalCat, getActiveCats } = require('../../../utils/cat-archive');

function getTodayDateString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const TOTAL_STEPS = 5;
const NAME_SUGGESTIONS = ['布丁', '芝麻', '奶糖', '年糕', '煤球', '橘子'];
const AVATAR_STYLE_IDEAS = ['戴蓝色棒球帽', '背黄色小相机', '穿粉色毛衣', '手持奶茶', '戴酷酷墨镜'];

const GEN_STEPS = [
  { key: 'analyze', label: '提取花色与神态' },
  { key: 'pose', label: '塑形专属猫咪姿态' },
  { key: 'style', label: '渲染轻 3D 杂志质感' },
  { key: 'finish', label: '定格专属主页形象' }
];

function buildGenStepStates(progress) {
  const activeIdx = progress < 28 ? 0 : (progress < 56 ? 1 : (progress < 84 ? 2 : 3));
  return GEN_STEPS.map((item, index) => ({
    ...item,
    state: index < activeIdx ? 'done' : (index === activeIdx ? 'active' : 'pending')
  }));
}

const AVATAR_POSES = [
  {
    id: 'sit',
    icon: '🐾',
    label: '乖巧端坐',
    desc: '经典四足自然坐姿',
    prompt: '真实猫咪自然端坐姿态（四足真实猫咪形态，非拟人双腿直立）：后腿稳稳坐地、两只前爪并拢轻轻踩地、胸背微微挺起、尾巴优雅绕在身侧、微微歪头圆眼看向镜头，体型圆润可爱且全身居中完整'
  },
  {
    id: 'lie',
    icon: '🛋️',
    label: '软萌趴着',
    desc: '慵懒舒展前爪垫下巴',
    prompt: '真实猫咪自然趴卧姿态（四足真实猫咪形态，非拟人双腿直立）：身体放松舒展地趴在地面、两只前爪向前自然伸出或轻轻交叠垫在下巴下、耳朵竖起、眼神亮晶晶望向镜头、尾巴在身后轻弯，全身居中完整'
  },
  {
    id: 'loaf',
    icon: '🍞',
    label: '揣手猫条',
    desc: '圆滚滚小面包窝卧',
    prompt: '可爱真实的猫咪揣手窝卧姿态（cat loaf，四足真实猫咪形态，非拟人直立）：圆滚滚像小面包一样安静趴窝，两只前爪温柔收在胸口下方、尾巴贴身卷好、神态松弛惬意看向镜头，全身居中完整'
  },
  {
    id: 'wave',
    icon: '👋',
    label: '招财挥爪',
    desc: '坐姿抬爪萌萌打招呼',
    prompt: '真实猫咪坐姿抬爪打招呼姿态（真实猫咪形态，非拟人双腿站立）：后腿稳稳坐地、一只前爪萌萌抬起朝镜头挥爪打招呼、另一只前爪自然撑地、眼神灵动可爱，全身居中完整'
  },
  {
    id: 'stretch',
    icon: '✨',
    label: '伸懒腰',
    desc: '前爪伸展翘尾卖萌',
    prompt: '真实猫咪伸懒腰撒娇姿态（四足真实猫咪形态，非拟人直立）：前腿向前伸展压低前胸、圆润屁股微微翘起、尾巴高高竖起末端轻勾、抬头望向镜头，俏皮灵动且全身居中完整'
  },
  {
    id: 'stand',
    icon: '🧸',
    label: '潮玩站立',
    desc: '2.5 头身拟人潮玩风',
    prompt: '双腿直立、正面站立拟人姿势的全身猫咪潮玩形象（严格固定 2.5 头身比，头部圆润可爱、前爪自然轻摆或微叉腰、双脚完整落地，竖直高度占画面约 88%）'
  }
];

const AVATAR_OUTFITS = [
  { id: 'none', icon: '🐱', label: '纯毛绒原貌', desc: '保留天然毛色不穿衣', prompt: '' },
  { id: 'hoodie', icon: '🧥', label: '街头卫衣', desc: '潮酷撞色连帽卫衣', prompt: '身穿潮酷撞色连帽卫衣' },
  { id: 'overalls', icon: '👖', label: '学院背带裤', desc: '牛仔背带裤配白 T', prompt: '身穿牛仔学院风背带裤配白T恤' },
  { id: 'tweed', icon: '🎀', label: '小香风外套', desc: '奶油色编织短外套', prompt: '身穿精致奶油色小香风编织短外套' },
  { id: 'guochao', icon: '🏮', label: '国风小马褂', desc: '新中式祥云盘扣', prompt: '身穿喜庆精致的新中式祥云盘扣小马褂' },
  { id: 'jacket', icon: '🖤', label: '甜酷皮衣', desc: '利落机车小皮衣', prompt: '身穿利落甜酷机车小皮衣' },
  { id: 'robe', icon: '🧸', label: '软萌睡袍', desc: '蓬松奶油小熊浴袍', prompt: '身穿蓬松软萌的奶油色小熊浴袍' },
  { id: 'astronaut', icon: '🚀', label: '太空宇航服', desc: 'Q 版白色宇航服', prompt: '身穿轻盈可爱的 Q 版白色太空宇航服' }
];

const AVATAR_ART_STYLES = [
  { id: 'pop3d', icon: '✦', label: '轻 3D 潮玩', desc: '柔和哑光潮玩立体感', prompt: '时尚海报杂志风与轻 3D 潮玩插画质感（semi-3D editorial pop vinyl style），柔和哑光立体感' },
  { id: 'plush', icon: '☁️', label: '盲盒毛绒', desc: '毛茸茸柔光搪胶公仔', prompt: 'Pop Mart 盲盒毛绒搪胶公仔质感，毛茸茸柔光触感，圆润精致' },
  { id: 'anime', icon: '🌸', label: '日系治愈', desc: '清透奶油绘本光影', prompt: '日系清透绘本插画风，柔和奶油色光影与细腻笔触' },
  { id: 'editorial', icon: '📸', label: '杂志大片', desc: '明快高级封面质感', prompt: '高级时尚潮流杂志封面插画质感，配色明快高级、构图利落' },
  { id: 'pixar', icon: '🎬', label: '皮克斯映画', desc: '电影级灵动棚拍光', prompt: '皮克斯 3D 动画电影级质感，灵动大眼睛与温暖棚拍轮廓光' }
];

const AVATAR_PROPS = [
  { id: 'headphones', icon: '🎧', label: '头戴耳机', desc: '糖果粉颈挂耳机', prompt: '脖颈挂着糖果粉头戴式耳机' },
  { id: 'sunglasses', icon: '🕶️', label: '复古墨镜', desc: '头顶复古小墨镜', prompt: '头顶架着一副时尚复古小墨镜' },
  { id: 'bag', icon: '👜', label: '斜挎小包', desc: '迷你潮玩邮差包', prompt: '身侧斜挎一个迷你潮玩小邮差包' },
  { id: 'bowtie', icon: '🎀', label: '蝴蝶结领结', desc: '胸前丝绒小领结', prompt: '胸前系着精致丝绒蝴蝶结领结' },
  { id: 'crown', icon: '👑', label: '迷你小皇冠', desc: '耳间闪亮小金冠', prompt: '耳间戴着闪亮迷你金色小皇冠' },
  { id: 'fish', icon: '🐟', label: '抱小鱼干', desc: '怀抱小鱼干玩偶', prompt: '怀里抱着一条可爱的小鱼干玩偶' },
  { id: 'skateboard', icon: '🛹', label: '酷炫滑板', desc: '迷你街头涂鸦板', prompt: '一只爪子扶着迷你街头涂鸦滑板' },
  { id: 'coffee', icon: '☕', label: '手捧咖啡', desc: '外带拿铁小咖啡', prompt: '爪子里捧着一杯迷你外带拿铁咖啡' }
];

function build3dPrompt(cat) {
  const details = [cat.breed, cat.traits, cat.personality].filter(Boolean).join('，');
  const desc = details ? `特征参考：${details}。` : '';
  const poseObj = AVATAR_POSES.find((p) => p.id === cat.avatarPoseId) || AVATAR_POSES[0];
  const outfitObj = AVATAR_OUTFITS.find((o) => o.id === cat.avatarOutfitId);
  const styleObj = AVATAR_ART_STYLES.find((s) => s.id === cat.avatarStyleId) || AVATAR_ART_STYLES[0];
  const propPrompts = (Array.isArray(cat.avatarPropIds) ? cat.avatarPropIds : [])
    .map((id) => AVATAR_PROPS.find((p) => p.id === id)?.prompt)
    .filter(Boolean);
  const dressParts = [outfitObj?.prompt, ...propPrompts].filter(Boolean).join('，');
  const dressSection = dressParts ? `服装与随身道具搭配：${dressParts}，请自然贴合身体、细节精致且不遮挡猫脸和耳朵。` : '';
  const customReq = String(cat.avatarPrompt || '').trim();
  const customPart = customReq ? `用户特别补充的要求：${customReq}。` : '';
  return `根据参考照片中猫咪的真实毛色花纹、耳型与眼色，创作一只全身猫咪 3D 形象。姿态与形态要求：${poseObj.prompt}。${desc}${dressSection}${customPart}视觉风格采用${styleObj.prompt}，造型简洁利落、色彩明快通透；猫咪全身外轮廓清晰完整，浅色与白色毛发边缘带有自然柔和的立体轮廓光影，与纯白背景（#FFFFFF）保持清晰边界分离（不融进背景），无文字无边框无水印，全身居中完整，适合作为 App 首页主角展示。`;
}

function extractWorkImageUrl(workData) {
  const work = workData?.work || workData || {};
  return work.cover?.url || work.imageUrl || work.resultUrl || work.outputUrl || work.url || work.assetUrl || work.media?.url || '';
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
}

Page({
  data: {
    statusBarHeight: 44,
    editingId: '',
    stepMode: true,
    step: 1,
    totalSteps: TOTAL_STEPS,
    stepSegments: [1, 2, 3, 4, 5],
    nameSuggestions: NAME_SUGGESTIONS,
    avatarStyleIdeas: AVATAR_STYLE_IDEAS,
    avatarPoses: AVATAR_POSES,
    avatarOutfits: AVATAR_OUTFITS,
    avatarArtStyles: AVATAR_ART_STYLES,
    avatarProps: AVATAR_PROPS,
    selectedPoseId: 'sit',
    selectedOutfitId: 'none',
    selectedArtStyleId: 'pop3d',
    selectedPropIds: [],
    selectedPropMap: {},
    showDressSheet: false,
    dressTab: 'pose', // 'pose' | 'style' | 'outfit' | 'prop'
    dressSummary: '乖巧端坐 · 轻 3D 潮玩 · 纯毛绒原貌',
    dressTags: [
      { label: '乖巧端坐', kind: 'pose' },
      { label: '轻 3D 潮玩', kind: 'style' },
      { label: '纯毛绒原貌', kind: 'outfit' }
    ],
    dressCustomized: false,
    regen3dMode: false,
    showAdvanced: false,
    showBreedSheet: false,
    breedKeyword: '',
    filteredBreedItems: CAT_BREED_ITEMS,
    personalityPresets: CAT_PERSONALITY_PRESETS,
    showCustomTagInput: false,
    customTagText: '',
    selectedPersonalities: [],
    personalityMap: {},
    saving: false,
    // AI 形象生成状态（全幅杂志风等待）
    generating3d: false,
    gen3dProgress: 10,
    gen3dStatusText: '正在定制专属杂志风形象',
    gen3dStage: '提取花色与神态',
    gen3dHint: '自由定制姿态 · 轻 3D 海报杂志质感',
    gen3dSteps: buildGenStepStates(10),
    gen3dError: '',
    pendingCatRecord: null,
    createdCat: null,
    slideProgress: 0,
    assets: {
      officialLogo: asset('design-webp/official-logo.webp'),
      welcomeCat: asset('design-webp/cat-home-cool-stand.webp'),
      catRunLoading: asset('design/cat-run-loading.gif'),
      brandCat: asset('brand-cat.png')
    },
    photos: [],
    coverPhoto: '',
    todayDate: getTodayDateString(),
    birthdayAgePreview: '',
    form: {
      name: '',
      breed: '',
      gender: '',
      weight: '',
      age: '',
      birthday: '',
      traits: '',
      personality: '',
      likes: '',
      dislikes: '',
      humanRole: '',
      speechStyle: '',
      catchphrase: '',
      avatarPrompt: ''
    }
  },

  applyLoadedCat(cat, isRegen3d) {
    const decorated = decorateCat(cat);
    const validPresets = this.data.personalityPresets || CAT_PERSONALITY_PRESETS;
    const selectedPersonalities = splitTags(cat.personality).filter((tag) => validPresets.includes(tag));
    const personalityMap = selectedPersonalities.reduce((acc, tag) => ({ ...acc, [tag]: true }), {});
    const avatarPrompt = cat.avatarPrompt || '';
    const selectedArtStyleId = cat.avatarStyleId || this.data.selectedArtStyleId;
    const selectedOutfitId = cat.avatarOutfitId || this.data.selectedOutfitId;
    const selectedPropIds = Array.isArray(cat.avatarPropIds) ? cat.avatarPropIds : this.data.selectedPropIds;
    const selectedPropMap = selectedPropIds.reduce((acc, id) => ({ ...acc, [id]: true }), {});
    const dressState = this.buildDressState(
      selectedArtStyleId,
      selectedOutfitId,
      selectedPropIds,
      avatarPrompt
    );
    const birthdayAgePreview = cat.birthday ? calculateCatAgeInfo(cat.birthday, cat.age).ageSummary : '';
    const realPhotos = decorated.photos.filter((p) => !p.is3d);
    const preferredCover = realPhotos.find((p) => p.isCover)?.path
      || realPhotos[0]?.path
      || decorated.photos.find((p) => p.isCover)?.path
      || decorated.photos[0]?.path
      || cat.avatar
      || '';
    this.regenCatRecord = { ...cat, ...decorated };
    this.setData({
      editingId: cat.id,
      regen3dMode: isRegen3d,
      stepMode: isRegen3d,
      step: isRegen3d ? 5 : 1,
      showDressSheet: isRegen3d,
      selectedArtStyleId,
      selectedOutfitId,
      selectedPropIds,
      selectedPropMap,
      photos: decorated.photos,
      coverPhoto: preferredCover,
      selectedPersonalities,
      personalityMap,
      birthdayAgePreview,
      ...dressState,
      form: {
        name: cat.name || '',
        breed: cat.breed || '',
        gender: cat.gender || '',
        weight: cat.weight || '',
        age: cat.age || '',
        birthday: cat.birthday || '',
        traits: Array.isArray(cat.traits) ? cat.traits.join('、') : (cat.traits || ''),
        personality: cat.personality || '',
        likes: Array.isArray(cat.likes) ? cat.likes.join('、') : (cat.likes || ''),
        dislikes: Array.isArray(cat.dislikes) ? cat.dislikes.join('、') : (cat.dislikes || ''),
        humanRole: cat.humanRole || decorated.humanProfile.role || '',
        speechStyle: cat.speechStyle || decorated.humanProfile.speechStyle || '',
        catchphrase: cat.catchphrase || decorated.humanProfile.catchphrase || '',
        avatarPrompt
      }
    });
  },

  async onLoad(options) {
    this.visible = true;
    this.genEpoch = 0;
    const isRegen3d = options?.regen3d === '1';
    const initialPatch = { todayDate: getTodayDateString() };
    try {
      const info = adapter.getSystemInfoSync();
      if (info && info.statusBarHeight) {
        initialPatch.statusBarHeight = info.statusBarHeight;
      }
    } catch (error) {
      // 使用默认安全区高度兜底
    }

    const savedCustomTags = storage.getCustomTags();
    if (savedCustomTags.length) {
      const mergedPresets = [...CAT_PERSONALITY_PRESETS];
      savedCustomTags.forEach((tag) => {
        if (!mergedPresets.includes(tag)) mergedPresets.push(tag);
      });
      initialPatch.personalityPresets = mergedPresets;
    }

    if (options?.id) {
      initialPatch.editingId = options.id;
      initialPatch.regen3dMode = isRegen3d;
      initialPatch.stepMode = isRegen3d;
      initialPatch.step = isRegen3d ? 5 : 1;
      initialPatch.showDressSheet = isRegen3d;
    }
    this.setData(initialPatch);

    if (!options?.id) return;
    const localCats = getActiveCats(storage.getCats());
    const localCat = localCats.find((item) => item.id === options.id);
    if (localCat) {
      this.applyLoadedCat(localCat, isRegen3d);
    }

    if (api.isLoggedIn() && (!localCat || !isRegen3d)) {
      try {
        const syncedCats = getActiveCats(await api.syncCats());
        const syncedCat = syncedCats.find((item) => item.id === options.id);
        if (syncedCat && this.visible) {
          this.applyLoadedCat(syncedCat, isRegen3d);
        }
      } catch (error) {
        if (!localCat && !api.isLoginError(error)) {
          adapter.showToast(error.message || '猫咪档案加载失败');
        }
      }
    }
  },

  onShow() {
    this.visible = true;
  },

  onHide() {
    this.visible = false;
    this.genEpoch++;
    this.stopGenTicker();
  },

  onUnload() {
    this.visible = false;
    this.genEpoch++;
    this.stopGenTicker();
  },

  stopGenTicker() {
    if (this.genTicker) clearInterval(this.genTicker);
    this.genTicker = null;
  },

  startGenTicker() {
    this.stopGenTicker();
    this.genStartedAt = Date.now();
    this.genTicker = setInterval(() => {
      if (!this.data.generating3d) return;
      const elapsedSec = Math.floor((Date.now() - this.genStartedAt) / 1000);
      const next = this.data.gen3dProgress < 88
        ? Math.min(88, this.data.gen3dProgress + (this.data.gen3dProgress < 50 ? 5 : 2))
        : this.data.gen3dProgress;
      const stage = next < 28 ? '提取花色与神态' : (next < 56 ? '塑形专属猫咪姿态' : (next < 82 ? '渲染轻 3D 杂志质感' : '等待画师交稿'));
      const hint = elapsedSec >= 35
        ? `已等待 ${elapsedSec} 秒，当前画师较忙，可随时点下方先用原图进入`
        : `已等待 ${elapsedSec} 秒 · 自由定制姿态 · 轻 3D 杂志质感`;
      this.setData({
        gen3dProgress: next,
        gen3dStage: stage,
        gen3dHint: hint,
        gen3dSteps: buildGenStepStates(next)
      });
    }, 1000);
  },

  stopTap() {},

  onNavBack() {
    if (this.data.generating3d) {
      this.skip3dAndReveal();
      return;
    }
    if (this.data.regen3dMode) {
      adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
      return;
    }
    if (this.data.stepMode && this.data.step > 1 && !this.data.createdCat) {
      this.setData({ step: this.data.step - 1 });
      return;
    }
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
  },

  toggleFormMode() {
    this.setData({ stepMode: !this.data.stepMode });
  },

  toggleAdvanced() {
    this.setData({ showAdvanced: !this.data.showAdvanced });
  },

  prevStep() {
    if (this.data.step <= 1) return;
    this.setData({ step: this.data.step - 1 });
  },

  nextStep() {
    const { step, form } = this.data;
    if (step === 3 && !form.name.trim()) {
      adapter.showToast('先给它起个可爱的名字吧');
      return;
    }
    if (step === 4) {
      if (!form.breed.trim()) {
        adapter.showToast('请先选择猫咪品种');
        return;
      }
      if (!form.gender) {
        adapter.showToast('请先选择猫咪性别');
        return;
      }
      if (form.weight) {
        const check = validateWeight(form.weight);
        if (!check.ok) {
          adapter.showToast(check.message);
          return;
        }
      }
    }
    if (step < TOTAL_STEPS) {
      this.setData({ step: step + 1 });
    }
  },

  jumpStep(event) {
    if (this.data.regen3dMode) return;
    const target = Number(event.currentTarget.dataset.step);
    if (!target || target > this.data.step) return;
    this.setData({ step: target });
  },

  async chooseRefPhotoFor3d() {
    try {
      const path = await adapter.chooseImage(['album', 'camera']);
      if (!path) return;
      const existing = (this.data.photos || []).map((p) => ({ ...p, isCover: false }));
      const nextPhotos = [{ id: `photo-${Date.now()}`, path, isCover: true, createdAt: Date.now() }, ...existing].slice(0, 9);
      this.syncCover(nextPhotos);
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取照片失败，请检查相册权限后重试');
    }
  },

  async startRegen3d() {
    if (this.data.saving) return;
    const photoPath = this.data.coverPhoto;
    if (!photoPath) {
      adapter.showToast('请先选择一张猫咪参考照');
      return;
    }
    if (!api.isLoggedIn()) {
      api.openLogin();
      return;
    }
    const baseRecord = this.regenCatRecord
      || getActiveCats(storage.getCats()).find((c) => c.id === this.data.editingId)
      || { id: this.data.editingId, name: this.data.form.name || '小猫咪' };
    const avatarPrompt = String(this.data.form.avatarPrompt || '').trim();
    const fullRecord = {
      ...baseRecord,
      photos: this.data.photos && this.data.photos.length ? this.data.photos : (baseRecord.photos || []),
      avatarPrompt
    };
    storage.mergeCatLocal(fullRecord.id, {
      photos: fullRecord.photos,
      avatarPrompt
    });
    this.setData({ pendingCatRecord: fullRecord });
    this.generate3dAvatar(fullRecord, photoPath);
  },

  pickSuggestedName(event) {
    const name = event.currentTarget.dataset.name;
    if (!name) return;
    this.setData({ 'form.name': name });
  },

  buildDressState(styleId, outfitId, propIds, avatarPrompt, poseId = this.data.selectedPoseId) {
    const poseLabel = AVATAR_POSES.find((p) => p.id === poseId)?.label || '乖巧端坐';
    const styleLabel = AVATAR_ART_STYLES.find((s) => s.id === styleId)?.label || '轻 3D 潮玩';
    const outfitLabel = AVATAR_OUTFITS.find((o) => o.id === outfitId)?.label || '纯毛绒原貌';
    const propLabels = (propIds || []).map((id) => AVATAR_PROPS.find((p) => p.id === id)?.label).filter(Boolean);
    const note = String(avatarPrompt || '').trim();
    const dressTags = [
      { label: poseLabel, kind: 'pose' },
      { label: styleLabel, kind: 'style' },
      { label: outfitLabel, kind: outfitId && outfitId !== 'none' ? 'outfit' : 'muted' },
      ...propLabels.map((label) => ({ label, kind: 'prop' }))
    ];
    if (note) {
      dressTags.push({ label: note.length > 12 ? `${note.slice(0, 12)}…` : note, kind: 'note' });
    }
    const dressCustomized = (poseId && poseId !== 'sit')
      || (styleId && styleId !== 'pop3d')
      || (outfitId && outfitId !== 'none')
      || propLabels.length > 0
      || Boolean(note);
    return {
      dressSummary: [poseLabel, styleLabel, outfitLabel, ...propLabels, note].filter(Boolean).join(' · '),
      dressTags,
      dressCustomized
    };
  },

  selectAvatarPose(event) {
    const id = event.currentTarget.dataset.id || 'sit';
    this.setData({
      selectedPoseId: id,
      ...this.buildDressState(this.data.selectedArtStyleId, this.data.selectedOutfitId, this.data.selectedPropIds, this.data.form.avatarPrompt, id)
    });
  },

  openDressSheet() {
    this.setData({ showDressSheet: true });
  },

  switchDressTab(event) {
    const tab = event.currentTarget.dataset.tab || 'pose';
    if (tab === this.data.dressTab) return;
    this.setData({ dressTab: tab });
  },

  closeDressSheet() {
    this.setData({ showDressSheet: false });
  },

  selectAvatarOutfit(event) {
    const id = event.currentTarget.dataset.id || 'none';
    this.setData({
      selectedOutfitId: id,
      ...this.buildDressState(this.data.selectedArtStyleId, id, this.data.selectedPropIds, this.data.form.avatarPrompt)
    });
  },

  selectAvatarArtStyle(event) {
    const id = event.currentTarget.dataset.id || 'pop3d';
    this.setData({
      selectedArtStyleId: id,
      ...this.buildDressState(id, this.data.selectedOutfitId, this.data.selectedPropIds, this.data.form.avatarPrompt)
    });
  },

  toggleAvatarProp(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const exists = Boolean(this.data.selectedPropMap[id]);
    let next = exists
      ? this.data.selectedPropIds.filter((item) => item !== id)
      : [...this.data.selectedPropIds, id];
    if (!exists && next.length > 2) {
      adapter.showToast('道具最多搭配 2 项哦');
      next = next.slice(-2);
    }
    const nextMap = {};
    next.forEach((item) => { nextMap[item] = true; });
    this.setData({
      selectedPropIds: next,
      selectedPropMap: nextMap,
      ...this.buildDressState(this.data.selectedArtStyleId, this.data.selectedOutfitId, next, this.data.form.avatarPrompt)
    });
  },

  appendAvatarIdea(event) {
    const idea = event.currentTarget.dataset.idea;
    if (!idea) return;
    const current = String(this.data.form.avatarPrompt || '').trim();
    if (current.includes(idea)) return;
    const next = current ? `${current}、${idea}` : idea;
    const clipped = next.slice(0, 80);
    this.setData({
      'form.avatarPrompt': clipped,
      ...this.buildDressState(this.data.selectedArtStyleId, this.data.selectedOutfitId, this.data.selectedPropIds, clipped)
    });
  },

  onInput(event) {
    const field = event.currentTarget.dataset.field;
    const value = event.detail.value;
    const patch = { [`form.${field}`]: value };
    if (field === 'avatarPrompt') {
      Object.assign(patch, this.buildDressState(this.data.selectedArtStyleId, this.data.selectedOutfitId, this.data.selectedPropIds, value));
    }
    this.setData(patch);
  },

  selectGender(event) {
    const gender = event.currentTarget.dataset.gender;
    this.setData({ 'form.gender': this.data.form.gender === gender ? '' : gender });
  },

  onBirthdayChange(event) {
    const birthday = event.detail.value;
    const ageInfo = calculateCatAgeInfo(birthday, this.data.form.age);
    this.setData({
      'form.birthday': birthday,
      birthdayAgePreview: ageInfo.ageSummary
    });
  },

  getAllBreedItems() {
    const fallbackIcon = this.data.assets.welcomeCat;
    const custom = storage.getCustomBreeds().map((item) => ({
      name: item.name,
      icon: item.icon || fallbackIcon,
      custom: true
    }));
    const customNames = new Set(custom.map((item) => item.name));
    const defaults = CAT_BREED_ITEMS.filter((item) => !customNames.has(item.name));
    return [...custom, ...defaults];
  },

  openBreedSheet() {
    this.setData({ showBreedSheet: true, breedKeyword: '', filteredBreedItems: this.getAllBreedItems() });
  },

  closeBreedSheet() {
    this.setData({ showBreedSheet: false });
  },

  clearBreedSearch() {
    this.setData({ breedKeyword: '', filteredBreedItems: this.getAllBreedItems() });
  },

  onBreedSearch(event) {
    const keyword = String(event.detail.value || '').trim();
    const all = this.getAllBreedItems();
    const filtered = keyword ? all.filter((item) => item.name.includes(keyword)) : all;
    this.setData({ breedKeyword: keyword, filteredBreedItems: filtered });
  },

  addCustomBreedFromSearch() {
    const name = String(this.data.breedKeyword || '').trim().slice(0, 20);
    if (!name) return;
    storage.addCustomBreed(name, this.data.coverPhoto || '');
    const currentTraits = this.data.form.traits.trim();
    const nextTraits = currentTraits ? currentTraits : name;
    this.setData({
      'form.breed': name,
      'form.traits': nextTraits,
      breedKeyword: '',
      filteredBreedItems: this.getAllBreedItems(),
      showBreedSheet: false
    });
    adapter.showToast(`已添加「${name}」到我的品种库`);
  },

  selectBreed(event) {
    const breed = event.currentTarget.dataset.breed;
    const currentTraits = this.data.form.traits.trim();
    const nextTraits = currentTraits ? currentTraits : breed;
    this.setData({
      'form.breed': breed,
      'form.traits': nextTraits,
      showBreedSheet: false
    });
  },

  togglePersonality(event) {
    const tag = event.currentTarget.dataset.tag;
    const current = [...this.data.selectedPersonalities];
    const index = current.indexOf(tag);
    if (index >= 0) current.splice(index, 1);
    else if (current.length < 5) current.push(tag);
    else {
      adapter.showToast('最多选择 5 个猫格标签');
      return;
    }
    const personalityMap = current.reduce((acc, item) => ({ ...acc, [item]: true }), {});
    this.setData({
      selectedPersonalities: current,
      personalityMap,
      'form.personality': current.join('、')
    });
  },

  openCustomTagInput() {
    this.setData({ showCustomTagInput: true, customTagText: '' });
  },

  onCustomTagInput(event) {
    this.setData({ customTagText: event.detail.value });
  },

  cancelCustomTag() {
    this.setData({ showCustomTagInput: false, customTagText: '' });
  },

  confirmCustomTag() {
    const tag = String(this.data.customTagText || '').trim().slice(0, 8);
    if (!tag) {
      adapter.showToast('请输入自定义标签');
      return;
    }
    storage.addCustomTag(tag);
    const presets = this.data.personalityPresets.includes(tag)
      ? this.data.personalityPresets
      : [...this.data.personalityPresets, tag];
    const current = [...this.data.selectedPersonalities];
    if (!current.includes(tag)) {
      if (current.length < 5) {
        current.push(tag);
      } else {
        adapter.showToast('已添加到标签库，最多可选 5 个');
      }
    }
    const personalityMap = current.reduce((acc, item) => ({ ...acc, [item]: true }), {});
    this.setData({
      personalityPresets: presets,
      selectedPersonalities: current,
      personalityMap,
      'form.personality': current.join('、'),
      showCustomTagInput: false,
      customTagText: ''
    });
  },

  syncCover(photos) {
    const cover = photos.find((p) => p.isCover) || photos[0];
    this.setData({ photos, coverPhoto: cover ? cover.path : '' });
  },

  async choosePhotos() {
    try {
      const paths = await adapter.chooseImages(['album'], 9);
      const existing = this.data.photos || [];
      const additions = paths.map((path, index) => ({ id: `photo-${Date.now()}-${index}`, path, isCover: !existing.length && index === 0, createdAt: Date.now() + index }));
      this.syncCover([...existing, ...additions].slice(0, 9));
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取照片失败，请检查相册权限后重试');
    }
  },

  async takePhoto() {
    try {
      const path = await adapter.chooseImage(['camera']);
      const existing = this.data.photos || [];
      this.syncCover([...existing, { id: `photo-${Date.now()}`, path, isCover: !existing.length, createdAt: Date.now() }].slice(0, 9));
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('无法打开相机，请检查相机权限后重试');
    }
  },

  removePhoto(event) {
    const index = Number(event.currentTarget.dataset.index);
    const photos = (this.data.photos || []).filter((_, itemIndex) => itemIndex !== index);
    if (photos.length && !photos.some((photo) => photo.isCover)) photos[0].isCover = true;
    this.syncCover(photos);
  },

  setCoverPhoto(event) {
    const index = Number(event.currentTarget.dataset.index);
    const photos = (this.data.photos || []).map((photo, itemIndex) => ({ ...photo, isCover: itemIndex === index }));
    this.syncCover(photos);
  },

  async save() {
    if (this.data.saving) return;
    const form = this.data.form;
    if (!form.name.trim()) {
      adapter.showToast('请先填写猫咪名字');
      return;
    }
    if (!form.breed.trim()) {
      adapter.showToast('请先选择猫咪品种');
      return;
    }
    if (!form.gender) {
      adapter.showToast('请先选择猫咪性别');
      return;
    }
    const weightCheck = validateWeight(form.weight);
    if (!weightCheck.ok) {
      adapter.showToast(weightCheck.message);
      return;
    }
    this.setData({ saving: true });
    const rawTraits = form.traits.trim();
    const computedAge = calculateAge(form.birthday, form.age) || form.age.trim();
    const payload = {
      name: form.name.trim(),
      breed: form.breed.trim() || undefined,
      gender: form.gender || undefined,
      age: computedAge || undefined,
      birthday: form.birthday || undefined,
      traits: rawTraits ? rawTraits.split(/[、,，\s]+/).map((item) => item.trim()).filter(Boolean) : [],
      personality: form.personality.trim() || undefined,
      likes: splitTags(form.likes),
      dislikes: splitTags(form.dislikes)
    };
    try {
      let savedCat;
      if (api.isLoggedIn()) {
        const data = this.data.editingId
          ? await api.updateCat(this.data.editingId, payload)
          : await api.createCat(payload);
        savedCat = api.normalizeCat(data.cat);
      } else {
        const existing = getActiveCats(storage.getCats()).find((cat) => cat.id === this.data.editingId);
        savedCat = createLocalCat({ ...form, ...payload, traits: payload.traits.join('、'), likes: payload.likes.join('、'), dislikes: payload.dislikes.join('、') }, this.data.photos || [], existing);
      }
      const localPatch = {
        photos: this.data.photos || [],
        breed: form.breed.trim(),
        gender: form.gender || '',
        weight: weightCheck.value,
        birthday: form.birthday || '',
        ageText: calculateAge(form.birthday, form.age),
        humanRole: form.humanRole.trim(),
        speechStyle: form.speechStyle.trim(),
        catchphrase: form.catchphrase.trim(),
        avatarPrompt: String(form.avatarPrompt || '').trim()
      };
      storage.mergeCatLocal(savedCat.id, { ...savedCat, ...localPatch });
      if (api.isLoggedIn() && (localPatch.humanRole || localPatch.speechStyle || localPatch.catchphrase) && api.savePersona) {
        await api.savePersona(savedCat.id, { pastLifeRole: localPatch.humanRole, speechStyle: localPatch.speechStyle, catchphrase: localPatch.catchphrase, promptSnippet: localPatch.humanRole, status: 'confirmed' }).catch(() => {});
      }
      const cats = api.isLoggedIn() ? getActiveCats(await api.syncCats()) : getActiveCats(storage.getCats());
      const mergedCats = cats.map((cat) => cat.id === savedCat.id ? { ...cat, ...savedCat, ...localPatch } : cat);
      if (!storage.getCurrentCatId() || !this.data.editingId) storage.setCurrentCatId(savedCat.id);
      storage.saveCats(mergedCats);

      if (this.data.editingId && !this.data.regen3dMode) {
        adapter.showToast('已保存', 'success');
        setTimeout(() => adapter.navigateBack().catch(() => {}), 450);
        return;
      }

      const fullRecord = { ...savedCat, ...localPatch };
      this.setData({ pendingCatRecord: fullRecord });

      // 若上传了照片且已登录，立即通过 AI 生图模型生成专属 3D 形象
      if (this.data.coverPhoto && api.isLoggedIn()) {
        this.generate3dAvatar(fullRecord, this.data.coverPhoto);
      } else {
        this.finishReveal(fullRecord);
      }
    } catch (error) {
      if (api.isLoginError(error)) return api.openLogin();
      adapter.showToast(error.message || '保存失败，请重试');
    } finally {
      this.setData({ saving: false });
    }
  },

  async generate3dAvatar(catRecord, photoPath) {
    this.visible = true;
    const epoch = ++this.genEpoch;
    this.setData({
      generating3d: true,
      gen3dError: '',
      gen3dProgress: 10,
      gen3dStatusText: `正在为「${catRecord.name}」打造专属形象`,
      gen3dStage: '提取花色与神态',
      gen3dHint: '自由定制姿态 · 轻 3D 海报杂志质感',
      gen3dSteps: buildGenStepStates(10)
    });
    this.startGenTicker();

    try {
      await api.ensureLogin();
      const assetId = await api.uploadImage(photoPath);
      if (!this.visible || epoch !== this.genEpoch) {
        this.stopGenTicker();
        return;
      }

      this.setData({
        gen3dProgress: 28,
        gen3dStage: '塑形专属猫咪姿态',
        gen3dSteps: buildGenStepStates(28)
      });
      const config = await api.getConfig().catch(() => ({}));
      const defaultModel = config?.imageModels?.[0]?.id || '';
      const prompt = build3dPrompt({
        ...catRecord,
        avatarPoseId: this.data.selectedPoseId,
        avatarOutfitId: this.data.selectedOutfitId,
        avatarStyleId: this.data.selectedArtStyleId,
        avatarPropIds: this.data.selectedPropIds
      });
      const options = {
        mode: 'ai',
        prompt,
        aspectRatio: '1:1',
        transparentBackground: true
      };
      if (defaultModel) options.model = defaultModel;

      const task = await api.createGeneration({
        templateKey: 'ai-image',
        catIds: [],
        assetIds: [assetId],
        requestKey: `cat3d-${catRecord.id}-${Date.now()}`,
        options
      });
      if (!this.visible || epoch !== this.genEpoch) return;

      const job = await api.waitForGeneration(task.jobId, {
        timeoutMs: 65000,
        shouldStop: () => !this.visible || epoch !== this.genEpoch,
        onProgress: (item) => {
          if (item.status === 'queued') {
            this.setData({ gen3dStage: '排队等待画师接单中' });
          } else if ((item.progress || 0) >= 85) {
            this.setData({
              gen3dProgress: Math.max(this.data.gen3dProgress, 92),
              gen3dStage: '定格专属主页形象',
              gen3dSteps: buildGenStepStates(92)
            });
          } else if (item.progress) {
            const p = Math.max(this.data.gen3dProgress, item.progress);
            this.setData({ gen3dProgress: p, gen3dSteps: buildGenStepStates(p) });
          }
        }
      });
      if (!this.visible || epoch !== this.genEpoch) return;

      const workId = job.workId || job.result?.workId;
      let avatar3d = job.result?.cover?.url || job.result?.imageUrl || job.result?.url || '';
      if (!avatar3d && workId) {
        const workData = await api.getWork(workId);
        avatar3d = extractWorkImageUrl(workData);
      }

      this.stopGenTicker();
      if (!avatar3d) {
        throw new Error('专属形象已生成但暂时无法加载，请点击重试或先用原照片进入');
      }

      const styleLabel = AVATAR_ART_STYLES.find((s) => s.id === this.data.selectedArtStyleId)?.label || '轻 3D 潮玩';
      const outfitLabel = AVATAR_OUTFITS.find((o) => o.id === this.data.selectedOutfitId)?.label || '纯毛绒原貌';
      const storedCat = (storage.getCats() || []).find((c) => c.id === catRecord.id) || {};
      const existingPhotos = Array.isArray(storedCat.photos) && storedCat.photos.length
        ? storedCat.photos
        : (Array.isArray(catRecord.photos) ? catRecord.photos : []);
      const prevAvatar3d = storedCat.avatar3d || catRecord.avatar3d || '';
      const prevAvatar3dWorkId = storedCat.avatar3dWorkId || catRecord.avatar3dWorkId || '';
      const nextPhotos = [...existingPhotos];

      // 保留之前已生成的 3D 形象到当前猫的相册中
      if (prevAvatar3d && prevAvatar3d !== avatar3d && !nextPhotos.some((p) => p && p.path === prevAvatar3d)) {
        nextPhotos.unshift({
          id: `avatar3d-prev-${Date.now() - 1}`,
          path: prevAvatar3d,
          isCover: false,
          is3d: true,
          workId: prevAvatar3dWorkId,
          styleLabel: storedCat.avatarStyleId
            ? (AVATAR_ART_STYLES.find((s) => s.id === storedCat.avatarStyleId)?.label || '3D 形象')
            : '3D 形象',
          outfitLabel: storedCat.avatarOutfitId
            ? (AVATAR_OUTFITS.find((o) => o.id === storedCat.avatarOutfitId)?.label || '')
            : '',
          createdAt: Date.now() - 1000
        });
      }

      // 将本次新生成的 3D 形象同步加入相册（去重）
      const dedupedPhotos = nextPhotos.filter((p) => p && p.path !== avatar3d);
      dedupedPhotos.unshift({
        id: `avatar3d-${Date.now()}`,
        path: avatar3d,
        isCover: false,
        is3d: true,
        workId: workId || '',
        styleLabel,
        outfitLabel,
        createdAt: Date.now()
      });

      const avatar3dPatch = {
        avatar3d,
        avatar3dWorkId: workId || catRecord.avatar3dWorkId || '',
        avatarStyleId: this.data.selectedArtStyleId,
        avatarOutfitId: this.data.selectedOutfitId,
        avatarPropIds: this.data.selectedPropIds,
        photos: dedupedPhotos
      };
      const updated = { ...catRecord, ...avatar3dPatch };
      storage.mergeCatLocal(catRecord.id, avatar3dPatch);
      const allCats = (storage.getCats() || []).map((c) => (c.id === catRecord.id ? { ...c, ...avatar3dPatch } : c));
      storage.saveCats(allCats);

      this.setData({ generating3d: false, gen3dProgress: 100 });
      this.finishReveal(updated);
    } catch (error) {
      this.stopGenTicker();
      if (error.code === 'POLL_STOPPED' || !this.visible || epoch !== this.genEpoch) return;
      let msg = '专属形象生成暂时失败，你可以重试或先用原照片进入言喵';
      if (error.code === 'QUOTA_EXCEEDED') {
        msg = '普通用户 AI 创作免费次数已达上限（2次），可联系管理员申请更多额度';
        promptQuotaApply(error.message);
      } else if (error.code === 'GENERATION_TIMEOUT') {
        msg = 'AI 画师当前排队较久，已为你保存好猫咪档案，可先用原照片进入，稍后在「喵作」查看或重新生成';
      } else if (error.message) {
        msg = error.message;
      }
      this.setData({ gen3dError: msg });
    }
  },

  retryGenerate3d() {
    const record = this.data.pendingCatRecord;
    if (!record || !this.data.coverPhoto) {
      return this.skip3dAndReveal();
    }
    this.generate3dAvatar(record, this.data.coverPhoto);
  },

  skip3dAndReveal() {
    this.genEpoch++;
    this.stopGenTicker();
    const record = this.data.pendingCatRecord;
    this.setData({ generating3d: false, gen3dError: '' });
    if (record) this.finishReveal(record);
  },

  finishReveal(record) {
    const createdCat = decorateCat(record);
    createdCat.tagList = splitTags(createdCat.personality).slice(0, 3);
    createdCat.displayVisual = createdCat.avatar3d || createdCat.avatar;
    this.setData({ createdCat, slideProgress: 0 });
  },

  onSlideStart(event) {
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    this.slideStartX = touch.clientX;
  },

  onSlideMove(event) {
    const touch = event.touches && event.touches[0];
    if (!touch || typeof this.slideStartX !== 'number') return;
    const delta = Math.max(0, touch.clientX - this.slideStartX);
    const progress = Math.min(100, Math.round((delta / 220) * 100));
    this.setData({ slideProgress: progress });
  },

  onSlideEnd() {
    if (this.data.slideProgress >= 65) {
      this.enterHomeAfterCreate();
    } else {
      this.setData({ slideProgress: 0 });
    }
    this.slideStartX = null;
  },

  enterHomeAfterCreate() {
    adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
  },

  openCreatedCard() {
    const id = this.data.createdCat?.id;
    if (!id) return this.enterHomeAfterCreate();
    adapter.redirectTo(`/subpackages/companion/cat-card/cat-card?id=${encodeURIComponent(id)}`);
  }
});
