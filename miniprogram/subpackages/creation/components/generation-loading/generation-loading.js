const { asset } = require('../../../../utils/assets');

const DEFAULT_STEPS = [
  { key: 'analyze', label: '识别猫咪外貌特征', doneAt: 28 },
  { key: 'style', label: '匹配言喵专属风格', doneAt: 56 },
  { key: 'detail', label: '绘制毛发与光影细节', doneAt: 84 },
  { key: 'finish', label: '润色成片并打包', doneAt: 99 }
];

function buildSteps(progress) {
  const value = Math.max(0, Math.min(100, Number(progress) || 0));
  let activeAssigned = false;
  return DEFAULT_STEPS.map((step) => {
    if (value >= step.doneAt) {
      return { ...step, state: 'done' };
    }
    if (!activeAssigned) {
      activeAssigned = true;
      return { ...step, state: 'active' };
    }
    return { ...step, state: 'pending' };
  });
}

function buildEtaText(progress) {
  const value = Math.max(0, Math.min(100, Number(progress) || 0));
  if (value >= 95) return '即将完成，请稍候';
  const remain = Math.max(4, Math.round(((100 - value) / 100) * 45));
  return `预计还需约 ${remain} 秒`;
}

Component({
  properties: {
    statusText: { type: String, value: 'AI 正在创作…' },
    subtitle: { type: String, value: '你可以先离开，回来继续查看' },
    stageLabel: { type: String, value: '创作准备中' },
    progressHint: { type: String, value: '模型完成后会自动展示结果' },
    progress: { type: Number, value: 0 },
    variant: { type: String, value: 'card' },
    showSteps: { type: Boolean, value: true }
  },
  data: {
    catRunLoading: asset('design/cat-run-loading.gif'),
    steps: buildSteps(0),
    etaText: buildEtaText(0)
  },
  observers: {
    progress(value) {
      this.setData({
        steps: buildSteps(value),
        etaText: buildEtaText(value)
      });
    }
  }
});
