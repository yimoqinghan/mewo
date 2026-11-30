export function formatFenToYuan(fen: number | null | undefined, digits = 2): string {
  const yuan = (Number(fen || 0) / 100);
  return `¥${yuan.toFixed(digits)}`;
}

export function formatTokens(n: number | null | undefined): string {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

export const MODULE_LABELS: Record<string, string> = {
  creation: '喵创作',
  companion: '有喵在',
  play: '来玩喵',
  knowledge: '喵有料'
};

export const FEATURE_LABELS: Record<string, string> = {
  ai_image: 'AI 生图',
  special_create: '异形/专项模板',
  pet_sticker: '宠物贴纸',
  ai_video: 'AI 短视频',
  voice_to_prompt: '语音转文字',
  cat_chat: '人猫聊天',
  fortune: '喵老仙解签',
  cat_translation: '猫咪翻译'
};
