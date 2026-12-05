const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const router = require('../../../utils/router');
const { promptQuotaApply } = require('../../../utils/quota-guide');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');
const env = require('../../../config/env');
const { isPublicStaticPath, remoteExtension, shouldDownloadSource } = require('../../../utils/media-source');
const { decorateCat } = require('../../../utils/cat-profile');
const { getSpecialSkills, getDefaultExpressionText } = require('../services/special-creations');
const { getActiveCats } = require('../../../utils/cat-archive');

const ASPECT_RATIOS = [
  { id: '1:1', name: '1:1', desc: '头像表情', box: 'sq' },
  { id: '3:4', name: '3:4', desc: '竖版海报', box: 'p34' },
  { id: '4:3', name: '4:3', desc: '横版画册', box: 'l43' },
  { id: '9:16', name: '9:16', desc: '竖屏满幅', box: 'p916' },
  { id: '16:9', name: '16:9', desc: '横屏封面', box: 'l169' }
];

const MAX_VIDEO_DURATION = 5;

function getDurationNote(duration, model) {
  const target = Math.min(MAX_VIDEO_DURATION, Math.max(1, Number(duration) || MAX_VIDEO_DURATION));
  const min = Number(model?.minDuration || 0);
  return min > target
    ? `当前模型最低 ${min} 秒，最高 ${MAX_VIDEO_DURATION} 秒，会按 ${Math.min(MAX_VIDEO_DURATION, min)} 秒提交。`
    : `短视频最高支持 ${MAX_VIDEO_DURATION} 秒，本次目标时长 ${target} 秒。`;
}

function getPresetSubtitle(videoMode, preset) {
  if (videoMode) return '照片一键生成最高 5 秒电影级猫咪短片。';
  if (preset === 'emoji-animated') return '会动的猫咪表情包，群聊斗图更有氛围。';
  if (preset === 'gif') return '2 秒循环萌宠小剧场，一拍就动起来。';
  return '高清猫咪聊天表情，可选加字更有戏。';
}

Page({
  data: {
    type: 'gif',
    outputPreset: 'gif',
    videoMode: false,
    title: '表情动图',
    subtitle: '2 秒循环萌宠小剧场，一拍就动起来。',
    tplScrollIntoView: '',
    cats: [],
    currentCat: null,
    catPhotos: [],
    sourcePath: '',
    sourceLabel: '还没有选择照片',
    skills: [],
    selectedSkillId: '',
    selectedSkill: null,
    videoModels: [],
    selectableVideoModels: [],
    selectedVideoModelId: 'minimax-h3',
    selectedVideoModel: null,
    selectedVideoModelIndex: 0,
    durationOptions: [4, 5],
    duration: 5,
    durationNote: '短视频最高支持 5 秒，本次目标时长 5 秒。',
    aspectRatios: ASPECT_RATIOS,
    aspectRatio: '1:1',
    creationMode: 'template',
    showAllSkills: false,
    visibleSkills: [],
    includeText: false,
    caption: '',
    captionCount: 0,
    captionTouched: false,
    customPrompt: '',
    customPromptCount: 0,
    emojiMode: 'static',
    phase: 'idle',
    statusText: '',
    progressStage: '创作准备中',
    progressHint: '先准备参考图，随后会进入模型创作。',
    error: '',
    resultPath: '',
    resultDownloadPath: '',
    resultMedia: null,
    resultWorkId: '',
    progress: 0,
    jobId: '',
    modelReady: true,
    availabilityNote: '',
    saved: false,
    saving: false,
    actionBusy: false,
    assets: {
      menuCat: asset('design-webp/cat-menu-perched.webp'),
      fallbackCat: asset('design-webp/cat-home.webp'),
      albumIcon: asset('design-webp/ui/album-icon-generated.webp'),
      cameraIcon: asset('design-webp/ui/camera-icon-generated.webp')
    }
  },

  onLoad(options) {
    adapter.showShareMenu().catch(() => {});
    const type = options?.type === 'emoji' ? 'emoji' : 'gif';
    const videoMode = options?.video === '1' && type === 'gif';
    const emojiMode = options?.mode === 'animated' ? 'animated' : 'static';
    const outputPreset = type === 'gif' ? 'gif' : (emojiMode === 'animated' ? 'emoji-animated' : 'emoji-static');
    const skills = getSpecialSkills(type, videoMode ? 'short-video' : '');
    const defaultSkill = skills[0] || null;
    this.initialDraftPath = storage.takePhotoDraft();
    this.setData({
      type,
      emojiMode,
      outputPreset,
      videoMode,
      title: videoMode ? 'AI 喵影' : '表情动图',
      subtitle: getPresetSubtitle(videoMode, outputPreset),
      skills,
      selectedSkillId: defaultSkill ? defaultSkill.id : '',
      selectedSkill: defaultSkill,
      tplScrollIntoView: '',
      videoModels: [],
      selectableVideoModels: [],
      selectedVideoModelId: 'minimax-h3',
      selectedVideoModel: null,
      selectedVideoModelIndex: 0,
      duration: MAX_VIDEO_DURATION,
      durationNote: `短视频最高支持 ${MAX_VIDEO_DURATION} 秒，本次目标时长 ${Math.min(MAX_VIDEO_DURATION, Number(defaultSkill?.duration) || MAX_VIDEO_DURATION)} 秒。`,
      aspectRatio: videoMode ? '9:16' : '1:1',
      creationMode: 'template',
      showAllSkills: false,
      visibleSkills: [],
      includeText: false,
      caption: '',
      captionCount: 0,
      captionTouched: false,
      customPrompt: '',
      customPromptCount: 0
    });
    this.loadModelAvailability(type);
    this.loadCats();
  },

  onShareAppMessage() {
    const workId = this.data.resultWorkId;
    const path = workId
      ? (this.data.videoMode ? `/subpackages/creation/video-feed/video-feed?workId=${encodeURIComponent(workId)}` : `/subpackages/creation/sticker-result/sticker-result?id=${encodeURIComponent(workId)}`)
      : `/subpackages/creation/special-create/special-create?type=${this.data.type}${this.data.videoMode ? '&video=1' : ''}`;
    const imageUrl = this.data.videoMode
      ? (this.data.resultMedia?.posterUrl || this.data.resultMedia?.coverUrl || this.data.assets.fallbackCat)
      : (this.data.resultPath || this.data.assets.fallbackCat);
    return { title: this.data.statusText || `${this.data.title}，和喵一起玩`, path, imageUrl };
  },

  onShareTimeline() {
    const workId = this.data.resultWorkId;
    const query = workId
      ? (this.data.videoMode ? `workId=${encodeURIComponent(workId)}` : `id=${encodeURIComponent(workId)}`)
      : `type=${this.data.type}${this.data.videoMode ? '&video=1' : ''}`;
    const imageUrl = this.data.videoMode
      ? (this.data.resultMedia?.posterUrl || this.data.resultMedia?.coverUrl || this.data.assets.fallbackCat)
      : (this.data.resultPath || this.data.assets.fallbackCat);
    return { title: this.data.statusText || `${this.data.title}，和喵一起玩`, query, imageUrl };
  },

  onShow() {
    const pending = storage.getPendingSpecialTemplate();
    if (!pending || pending.type !== this.data.type || Boolean(pending.videoMode) !== Boolean(this.data.videoMode)) return;
    storage.clearPendingSpecialTemplate();
    const selectedSkill = this.data.skills.find((skill) => skill.id === pending.skillId);
    if (!selectedSkill) return;
    const next = {
      creationMode: 'template',
      selectedSkillId: selectedSkill.id,
      selectedSkill,
      tplScrollIntoView: `tpl-card-${selectedSkill.id}`,
      error: ''
    };
    if (this.data.videoMode) next.duration = MAX_VIDEO_DURATION;
    if (this.data.videoMode && selectedSkill.model) {
      const idx = this.data.selectableVideoModels.findIndex((item) => item.id === selectedSkill.model);
      if (idx >= 0) {
        next.selectedVideoModelId = selectedSkill.model;
        next.selectedVideoModel = this.data.selectableVideoModels[idx];
        next.selectedVideoModelIndex = idx;
      }
    }
    if (this.data.videoMode) next.durationNote = getDurationNote(next.duration, next.selectedVideoModel);
    if (this.data.includeText && this.data.type === 'emoji' && !this.data.captionTouched) {
      const caption = getDefaultExpressionText(selectedSkill);
      next.caption = caption;
      next.captionCount = caption.length;
    }
    this.setData(next);
  },

  async loadModelAvailability(type) {
    try {
      const config = await api.getConfig();
      if (this.data.videoMode) {
        const videoModels = config.videoModels || [];
        const selectableVideoModels = videoModels.filter((item) => !item.requiresVideoInput && item.supportsImageReference);
        const preferredVideoModelId = this.data.selectedSkill?.model || this.data.selectedVideoModelId;
        const matchedIdx = selectableVideoModels.findIndex((item) => item.id === preferredVideoModelId);
        const selectedVideoModelIndex = matchedIdx >= 0 ? matchedIdx : 0;
        const selectedVideoModel = selectableVideoModels[selectedVideoModelIndex] || null;
        const selectedVideoModelId = selectedVideoModel?.id || '';
        return this.setData({
          videoModels,
          selectableVideoModels,
          selectedVideoModelId,
          selectedVideoModel,
          selectedVideoModelIndex,
          modelReady: config.features?.specialVideo !== false && Boolean(selectedVideoModel),
          availabilityNote: config.features?.specialVideo === false ? '短视频模型暂时不可用，请稍后再试。' : ''
        });
      }
      const ready = type === 'gif' ? config.features?.specialGif : config.features?.specialEmoji;
      if (this.data.type !== type) return;
      if (ready === false) {
        this.setData({ modelReady: false, availabilityNote: type === 'gif' ? '动图服务暂时不可用，请稍后再试。' : '表情服务暂时不可用，请稍后再试。' });
      } else {
        this.setData({ modelReady: true, availabilityNote: '' });
      }
    } catch {
      // 配置读取失败时保留可提交状态，服务端会返回明确错误。
    }
  },

  selectOutputPreset(event) {
    if (this.data.videoMode) return;
    if (this.data.phase === 'generating') {
      adapter.showToast('正在生成中，请稍候再切换');
      return;
    }
    const preset = event.currentTarget.dataset.preset;
    if (!preset || preset === this.data.outputPreset) return;
    const nextType = preset === 'gif' ? 'gif' : 'emoji';
    const nextEmojiMode = preset === 'emoji-animated' ? 'animated' : 'static';

    // 静态表情 <-> 动态表情同属 emoji 模板库，秒切且不重置当前选择与输入
    if (nextType === this.data.type && nextType === 'emoji') {
      this.setData({
        outputPreset: preset,
        emojiMode: nextEmojiMode,
        subtitle: getPresetSubtitle(false, preset),
        error: ''
      });
      return;
    }

    const skills = getSpecialSkills(nextType, '');
    const defaultSkill = skills[0] || null;
    const defaultCaption = this.data.includeText && nextType === 'emoji' && defaultSkill
      ? getDefaultExpressionText(defaultSkill)
      : '';
    const keepCaption = this.data.captionTouched ? this.data.caption : defaultCaption;
    this.setData({
      type: nextType,
      emojiMode: nextEmojiMode,
      outputPreset: preset,
      subtitle: getPresetSubtitle(false, preset),
      skills,
      selectedSkillId: defaultSkill ? defaultSkill.id : '',
      selectedSkill: defaultSkill,
      tplScrollIntoView: this.data.creationMode === 'custom' ? 'tpl-card-custom' : '',
      caption: keepCaption,
      captionCount: keepCaption.length,
      phase: 'idle',
      resultPath: '',
      resultDownloadPath: '',
      resultMedia: null,
      resultWorkId: '',
      saved: false,
      error: '',
      modelReady: true,
      availabilityNote: ''
    });
    this.loadModelAvailability(nextType);
  },

  onUnload() { this.stopProgressTicker(); clearTimeout(this.generateTimer); },

  startProgressTicker() {
    this.stopProgressTicker();
    this.progressTicker = setInterval(() => {
      if (this.data.phase !== 'generating' || this.data.progress >= 78) return;
      const nextProgress = Math.min(78, this.data.progress + (this.data.progress < 45 ? 3 : 2));
      const stage = nextProgress < 40 ? '正在分析参考图' : (nextProgress < 65 ? '正在生成动作帧' : '正在合成循环效果');
      const hint = nextProgress < 40 ? '模型正在理解喵的姿态和画面关系。' : (nextProgress < 65 ? '动作生成需要一点时间，进度会持续更新。' : '正在把画面整理成可下载、可分享的成品。');
      this.setData({ progress: nextProgress, progressStage: stage, progressHint: hint, statusText: stage });
    }, 1800);
  },

  stopProgressTicker() {
    if (this.progressTicker) clearInterval(this.progressTicker);
    this.progressTicker = null;
  },

  loadCats() {
    const draftPath = this.initialDraftPath || '';
    this.initialDraftPath = '';
    const cats = getActiveCats(storage.getCats()).map(decorateCat);
    if (!cats.length) {
      return this.setData(
        draftPath
          ? { cats: [], sourcePath: draftPath, sourceLabel: '来自喵喵相机的照片', error: '' }
          : { cats: [] }
      );
    }
    const currentId = storage.getCurrentCatId() || cats[0].id;
    const currentCat = cats.find((cat) => cat.id === currentId) || cats[0];
    storage.setCurrentCatId(currentCat.id);
    const catPhotos = currentCat.photos.length ? currentCat.photos : [{ id: 'avatar', path: currentCat.avatar, assetId: currentCat.avatarAssetId, isCover: true }];
    this.setData({
      cats,
      currentCat,
      catPhotos,
      sourcePath: draftPath || catPhotos[0].path,
      sourceLabel: draftPath ? '来自喵喵相机的照片' : `${currentCat.name} 的档案照片`,
      error: '',
      resultPath: '',
      resultDownloadPath: '',
      resultMedia: null
    });
  },

  async chooseFromAlbum() { await this.chooseNewPhoto(['album']); },
  async takePhoto() { await this.chooseNewPhoto(['camera']); },

  async chooseNewPhoto(sourceType) {
    try {
      const path = await adapter.chooseImage(sourceType);
      this.setData({ sourcePath: path, sourceLabel: '刚刚选的照片', error: '' });
    } catch (error) {
      if (!adapter.isCancel(error)) this.setData({ error: '读取照片失败，请检查相册或相机权限后重试。' });
    }
  },

  selectCustomCreation() {
    this.setData({ creationMode: 'custom', error: '' });
  },

  selectSkill(event) {
    const selectedSkill = this.data.skills.find((skill) => skill.id === event.currentTarget.dataset.id);
    if (!selectedSkill) return;
    const next = { creationMode: 'template', selectedSkillId: selectedSkill.id, selectedSkill, error: '' };
    if (this.data.videoMode) next.duration = MAX_VIDEO_DURATION;
    if (this.data.videoMode && selectedSkill.model) {
      const idx = this.data.selectableVideoModels.findIndex((item) => item.id === selectedSkill.model);
      if (idx >= 0) {
        next.selectedVideoModelId = selectedSkill.model;
        next.selectedVideoModel = this.data.selectableVideoModels[idx];
        next.selectedVideoModelIndex = idx;
      }
    }
    if (this.data.videoMode) next.durationNote = getDurationNote(next.duration, next.selectedVideoModel);
    if (this.data.includeText && this.data.type === 'emoji' && !this.data.captionTouched) {
      const caption = getDefaultExpressionText(selectedSkill);
      next.caption = caption;
      next.captionCount = caption.length;
    }
    this.setData(next);
  },

  onVideoModelPickerChange(event) {
    const idx = Number(event?.detail?.value);
    const selectedVideoModel = this.data.selectableVideoModels[idx];
    if (!selectedVideoModel) return;
    this.setData({
      selectedVideoModelIndex: idx,
      selectedVideoModelId: selectedVideoModel.id,
      selectedVideoModel,
      error: ''
    });
  },

  selectVideoModel(event) {
    const modelId = event.currentTarget.dataset.id;
    const selectedVideoModel = this.data.videoModels.find((item) => item.id === modelId);
    if (!selectedVideoModel || selectedVideoModel.requiresVideoInput || !selectedVideoModel.supportsImageReference) {
      return this.setData({ error: '这个模型需要视频输入，当前短视频流程先使用猫咪照片生成。' });
    }
    const durationNote = getDurationNote(this.data.duration, selectedVideoModel);
    this.setData({ selectedVideoModelId: modelId, selectedVideoModel, durationNote, error: '' });
  },

  selectDuration(event) {
    const duration = Math.min(MAX_VIDEO_DURATION, Math.max(1, Number(event.currentTarget.dataset.duration) || MAX_VIDEO_DURATION));
    const durationNote = getDurationNote(duration, this.data.selectedVideoModel);
    this.setData({
      duration,
      durationNote,
      error: ''
    });
  },

  openTemplatePicker() {
    const video = this.data.videoMode ? '&video=1' : '';
    const selected = this.data.selectedSkillId ? `&selected=${encodeURIComponent(this.data.selectedSkillId)}` : '';
    adapter.navigateTo(`/subpackages/creation/special-templates/special-templates?type=${this.data.type}${video}${selected}`).catch(() => {
      this.setData({ error: '模板列表暂时打不开，请稍后重试。' });
    });
  },

  previewSkill(event) {
    const selectedSkill = this.data.skills.find((skill) => skill.id === event.currentTarget.dataset.id);
    if (!selectedSkill?.example) return;
    if (this.data.videoMode) return router.push('/subpackages/creation/video-feed/video-feed', { matchPathOnly: true, animationType: 'none', animationDuration: 0 });
    adapter.previewImage(selectedSkill.example).catch(() => {});
  },

  selectCreationMode(event) {
    const creationMode = event.currentTarget.dataset.mode === 'custom' ? 'custom' : 'template';
    this.setData({ creationMode, error: '' });
  },

  toggleAllSkills() {
    const showAllSkills = !this.data.showAllSkills;
    this.setData({ showAllSkills, visibleSkills: showAllSkills ? this.data.skills : this.data.skills.slice(0, 6) });
  },

  toggleIncludeText(event) {
    const includeText = Boolean(event?.detail?.value);
    const next = { includeText, error: '' };
    if (includeText && !this.data.caption.trim() && this.data.type === 'emoji' && this.data.creationMode === 'template' && this.data.selectedSkill) {
      const preset = getDefaultExpressionText(this.data.selectedSkill);
      if (preset) {
        next.caption = preset;
        next.captionCount = preset.length;
      }
    }
    this.setData(next);
  },

  onCustomPromptInput(event) {
    const customPrompt = String(event.detail.value || '');
    this.setData({ customPrompt, customPromptCount: customPrompt.length, error: '' });
  },

  onCaptionInput(event) {
    const caption = String(event.detail.value || '');
    this.setData({ caption, captionCount: caption.length, captionTouched: true, error: '' });
  },

  useSkillText() {
    const caption = getDefaultExpressionText(this.data.selectedSkill) || this.data.selectedSkill?.desc || '';
    this.setData({ caption, captionCount: caption.length, captionTouched: true, error: '' });
  },

  selectEmojiMode(event) {
    const emojiMode = event.currentTarget.dataset.mode === 'animated' ? 'animated' : 'static';
    this.setData({ emojiMode, error: '' });
  },

  selectAspectRatio(event) {
    const aspectRatio = event.currentTarget.dataset.ratio;
    if (!aspectRatio || this.data.phase === 'generating') return;
    this.setData({ aspectRatio, error: '' });
  },

  selectedAssetId() {
    const photo = this.data.catPhotos.find((item) => item.path === this.data.sourcePath);
    if (photo?.assetId) return photo.assetId;
    if (this.data.currentCat && this.data.sourcePath === this.data.currentCat.avatar) return this.data.currentCat.avatarAssetId || '';
    return '';
  },

  async generate() {
    if (this.data.phase === 'generating') return;
    if (!this.data.sourcePath) return this.setData({ error: '先选一张照片，才能开始创作。' });
    if (this.data.creationMode === 'template' && !this.data.selectedSkill) return this.setData({ error: '先去选择一个模板，再开始创作。' });
    const customPromptText = this.data.creationMode === 'custom' ? this.data.customPrompt.trim() : '';
    if (this.data.creationMode === 'custom' && !customPromptText) return this.setData({ error: '请先描述想让猫咪做的动作或画面。' });
    const wantsText = !this.data.videoMode && Boolean(this.data.includeText);
    const overlayText = wantsText ? this.data.caption.trim() : '';
    if (wantsText && !overlayText) return this.setData({ error: '已开启画面文字，请填写要加入的文字，或关闭开关。' });
    if (!this.data.modelReady) return this.setData({ error: this.data.availabilityNote || '当前服务暂时不可用。' });
    if (!api.isLoggedIn()) return this.setData({ error: '请先登录，真实模型创作需要账户。' });

    this.setData({
      phase: 'generating',
      statusText: this.data.videoMode ? '正在围绕喵创作短视频…' : (this.data.type === 'gif' ? '喵正在准备动起来…' : '喵正在把这句话变成表情…'),
      progressStage: '正在准备素材',
      progressHint: '先完成参考图准备，再交给模型创作。',
      progress: 5,
      resultPath: '',
      resultDownloadPath: '',
      resultMedia: null,
      resultWorkId: '',
      saved: false,
      saving: false,
      error: ''
    });
    try {
      let assetId = this.selectedAssetId();
      if (!assetId) {
        let uploadPath = this.data.sourcePath;
        if (isPublicStaticPath(uploadPath, env.assetBaseUrl)) {
          this.setData({ statusText: '正在准备这张档案照片…', progressStage: '正在准备参考图', progressHint: '正在把参考图安全交给创作服务。', progress: 10 });
          // 公开静态素材由服务端导入 COS，避免小程序开发者工具对远程 WebP
          // 临时文件支持不完整；用户照片和档案照片走下载后客户端直传。
          const imported = await api.importImageUrl(uploadPath, 'input');
          assetId = imported.assetId;
        }
        if (!assetId) {
          if (shouldDownloadSource(uploadPath, env.assetBaseUrl)) {
            uploadPath = await adapter.downloadFile(uploadPath, { extension: remoteExtension(uploadPath) });
          }
          this.setData({ statusText: '正在上传这张照片…', progressStage: '正在上传参考图', progressHint: '图片只用于这次创作，上传完成后马上开始生成。', progress: 12 });
          assetId = await api.uploadImage(uploadPath, 'input');
        }
      }
      const catId = this.data.currentCat?.id || '';
      const job = await api.createGeneration({
        templateKey: this.data.videoMode ? 'special-video' : (this.data.type === 'gif' ? 'special-gif' : 'special-emoji'),
        catIds: catId ? [catId] : [],
        assetIds: [assetId],
        requestKey: `special-${this.data.type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        options: {
          includeText: wantsText,
          text: overlayText,
          mediaMode: this.data.type === 'emoji' ? this.data.emojiMode : 'animated',
          prompt: customPromptText,
          skillId: this.data.creationMode === 'template' ? this.data.selectedSkill.id : '',
          skillPrompt: this.data.creationMode === 'template' ? this.data.selectedSkill.prompt : '',
          aspectRatio: this.data.videoMode ? '9:16' : (this.data.aspectRatio || '1:1'),
          duration: this.data.videoMode ? MAX_VIDEO_DURATION : undefined,
          model: this.data.videoMode ? this.data.selectedVideoModelId : undefined,
          negativePrompt: '水印、乱码、错误的猫咪肢体、重复主体、过度复杂背景'
        }
      });
      this.setData({ jobId: job.jobId, statusText: '已提交，模型正在生成视频…', progressStage: '模型创作中', progressHint: this.data.videoMode ? '视频模型通常需要几分钟，期间可以离开页面，稍后到喵作查看。' : '这一阶段通常需要 10–30 秒，进度会持续变化。', progress: 20 });
      this.startProgressTicker();
      const result = await api.waitForGeneration(job.jobId, {
        timeoutMs: this.data.videoMode ? 3600000 : 150000,
        onProgress: (snapshot) => {
          if (snapshot.status === 'queued') {
            return this.setData({ progressStage: '排队中', progressHint: '创作任务已提交，前面还有少量任务正在处理。', statusText: '已经排上队了，马上开始…' });
          }
          if ((snapshot.progress || 0) >= 85) {
            this.stopProgressTicker();
            return this.setData({ progress: 85, progressStage: '正在整理成品', progressHint: '模型已完成，正在整理文件和作品记录。', statusText: '正在整理最后的画面细节…' });
          }
          this.setData({ progress: Math.max(this.data.progress, snapshot.progress || 20), progressStage: '模型创作中', progressHint: '模型正在生成动作帧，完成后会自动展示结果。', statusText: '正在生成动作帧…' });
        }
      });
      const resultMedia = result.result?.media || null;
      const resultPath = resultMedia?.url || result.result?.image?.url || '';
      const resultDownloadPath = resultMedia?.downloadUrl || resultPath;
      if (!resultPath) throw new Error('模型已完成，但暂时拿不到生成文件');
      const resultWorkId = result.workId || result.result?.workId || '';
      this.stopProgressTicker();
      const effectiveDuration = result.result?.effectiveDuration || result.result?.requestedDuration || this.data.duration;
      this.setData({ phase: 'success', resultPath, resultDownloadPath, resultMedia, resultWorkId, durationNote: this.data.videoMode ? `已生成约 ${effectiveDuration} 秒 · 默认目标 3 秒` : this.data.durationNote, statusText: this.data.videoMode ? '喵视频已生成' : (this.data.type === 'gif' || this.data.emojiMode === 'animated' ? '动图已生成' : '表情已生成'), progressStage: '创作完成', progressHint: '作品已经准备好，可以预览、下载或分享。', progress: 100 });
      if (resultWorkId) this.saveGeneratedWork(resultWorkId, true);
    } catch (error) {
      this.stopProgressTicker();
      const message = error?.message || error?.errMsg || '';
      if (error?.code === 'QUOTA_EXCEEDED') {
        this.setData({
          phase: 'idle',
          statusText: '',
          progressStage: '',
          progressHint: '',
          error: '普通用户 AI 创作免费次数已达上限（2次），可联系管理员申请更多额度。'
        });
        promptQuotaApply(message);
        return;
      }
      this.setData({
        phase: 'error',
        statusText: '',
        progressStage: '生成未完成',
        progressHint: '',
        error: message || '参考图准备失败，请重新选择照片后重试。'
      });
    }
  },

  async saveGeneratedWork(workId, silent = false) {
    if (!workId || this.data.saving || this.data.saved) return;
    this.setData({ saving: true });
    try {
      await api.saveWork(workId);
      this.setData({ saved: true, saving: false });
      if (!silent) adapter.showToast('已保存到喵作');
    } catch (error) {
      this.setData({ saving: false });
      if (!silent) this.setData({ error: error.message || '保存失败，请稍后重试。' });
    }
  },

  async saveResult() {
    if (this.data.resultWorkId) return this.saveGeneratedWork(this.data.resultWorkId, false);
    this.setData({ error: '当前结果还没有作品记录，请重新生成后再试。' });
  },

  previewResult() {
    if (this.data.resultPath && !this.data.videoMode) adapter.previewImage(this.data.resultPath).catch(() => {});
  },

  async downloadResult() {
    if (!this.data.resultPath || this.data.actionBusy) return;
    this.setData({ actionBusy: true, error: '' });
    try {
      const extension = this.data.videoMode ? 'mp4' : (this.data.type === 'gif' || this.data.emojiMode === 'animated' ? 'gif' : 'png');
      if (this.data.videoMode) {
        const localPath = await adapter.downloadFile(this.data.resultDownloadPath || this.data.resultPath, { extension });
        await adapter.saveVideoToAlbum(localPath);
      } else {
        await adapter.downloadImageToAlbum(this.data.resultDownloadPath || this.data.resultPath, extension || 'png');
      }
      adapter.showToast(this.data.videoMode ? '已保存到手机相册' : '已保存到手机相册');
    } catch (error) {
      this.setData({ error: error.message || '保存到手机失败，请检查相册权限。' });
    } finally {
      this.setData({ actionBusy: false });
    }
  },

  async shareResult() {
    if (!this.data.resultPath || this.data.actionBusy) return;
    if (this.data.videoMode && !adapter.canShareVideo()) return this.setData({ error: '当前微信版本暂不支持视频分享，请先保存到相册。' });
    if (!this.data.videoMode && !adapter.canShareImage()) return this.setData({ error: '当前微信版本暂不支持图片分享。' });
    this.setData({ actionBusy: true, error: '' });
    try {
      const extension = this.data.videoMode ? 'mp4' : (this.data.type === 'gif' || this.data.emojiMode === 'animated' ? 'gif' : 'png');
      const localPath = this.data.videoMode
        ? await adapter.downloadFile(this.data.resultDownloadPath || this.data.resultPath, { extension })
        : await adapter.downloadImageForLocal(this.data.resultDownloadPath || this.data.resultPath, extension || 'png');
      if (this.data.videoMode) await adapter.shareVideo(localPath);
      else await adapter.shareImage(localPath);
    } catch (error) {
      this.setData({ error: error.message || '分享失败，请稍后重试。' });
    } finally {
      this.setData({ actionBusy: false });
    }
  },

  openVideoFeed() {
    if (!this.data.videoMode) return;
    const url = `/subpackages/creation/video-feed/video-feed${this.data.resultWorkId ? `?workId=${encodeURIComponent(this.data.resultWorkId)}` : ''}`;
    router.push(url, { matchPathOnly: !this.data.resultWorkId, animationType: 'none', animationDuration: 0 }).catch(() => {
      this.setData({ error: '全屏播放器暂时打不开，请稍后重试。' });
    });
  },

  leaveForBackground() {
    this.stopProgressTicker();
    adapter.showToast('已转入后台制作，完成后会在消息提醒你');
    setTimeout(() => router.backOrHome(), 450);
  },

  retry() { this.stopProgressTicker(); this.setData({ phase: 'idle', statusText: '', progressStage: '创作准备中', progressHint: '先准备参考图，随后会进入模型创作。', error: '', resultPath: '', resultDownloadPath: '', resultMedia: null, resultWorkId: '', progress: 0, jobId: '', saved: false, saving: false }); },
  back() { router.backOrHome(); }
});
