const WORK_CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'ai', label: 'AI 喵画' },
  { id: 'emoji-gif', label: '表情动图' },
  { id: 'video', label: 'AI 喵影' }
];

function isVideoWork(work = {}) {
  const key = String(work.templateKey || work.type || '').toLowerCase();
  return work.outputMime === 'video/mp4'
    || key === 'special-video'
    || key.includes('video');
}

function isGifWork(work = {}, imageUrl = '') {
  const key = String(work.templateKey || work.type || '').toLowerCase();
  const url = String(imageUrl || work.cover?.url || work.image || '');
  return work.outputMime === 'image/gif'
    || key === 'special-gif'
    || /\.gif(\?|$)/i.test(url);
}

function getWorkCategoryId(work = {}, imageUrl = '') {
  if (isVideoWork(work)) return 'video';
  const key = String(work.templateKey || work.type || '').toLowerCase();
  if (
    isGifWork(work, imageUrl)
    || key === 'special-emoji'
    || key.includes('emoji')
    || key.includes('gif')
  ) {
    return 'emoji-gif';
  }
  return 'ai';
}

function getWorkTagLabel(work = {}, imageUrl = '') {
  const categoryId = getWorkCategoryId(work, imageUrl);
  if (categoryId === 'video') return 'AI 喵影';
  if (categoryId === 'emoji-gif') {
    return isGifWork(work, imageUrl) ? 'AI 动图' : 'AI 表情';
  }
  return 'AI 喵画';
}

module.exports = {
  WORK_CATEGORIES,
  isVideoWork,
  isGifWork,
  getWorkCategoryId,
  getWorkTagLabel
};
