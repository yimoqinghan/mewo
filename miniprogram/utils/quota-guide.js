const adapter = require('./adapter');

async function promptQuotaApply(customMessage) {
  const modal = await adapter.showModal({
    title: 'AI 创作次数已用完',
    content: customMessage || '普通用户当前限定免费体验 2 次 AI 创作。如需更多创作次数，可联系管理员填写申请。',
    confirmText: '联系管理员申请',
    cancelText: '稍后再说'
  }).catch(() => ({ confirm: false }));
  if (modal && modal.confirm) {
    adapter.navigateTo('/subpackages/profile/feedback/feedback?type=quota_apply').catch(() => {});
  }
}

module.exports = {
  promptQuotaApply
};
