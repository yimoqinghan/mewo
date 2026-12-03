const adapter = require('../../../utils/adapter');
const storage = require('../../../utils/storage');
const { withEnabled, getEnabledStyleIds } = require('../utils/creator-styles');
const { asset } = require('../../../utils/assets');

const SELECTED_STYLE_KEY = 'ym_selected_creator_style';
const SELECTED_STYLE_STATE_KEY = 'selected_creator_style';

function getSelectedStyle() {
  const saved = storage.getUserState(SELECTED_STYLE_STATE_KEY, '');
  if (saved) return saved;
  const legacy = adapter.storageGet(SELECTED_STYLE_KEY, '');
  if (legacy) storage.saveUserState(SELECTED_STYLE_STATE_KEY, legacy);
  return legacy;
}

Page({
  data: {
    styles: [],
    activeStyleId: 'sticker-pop',
    assets: {
      cloudSoft: asset('design-webp/cloud-soft.webp'),
      menuCat: asset('design-webp/cat-menu-perched.webp')
    }
  },

  onLoad(options = {}) {
    const saved = getSelectedStyle();
    const activeStyleId = options.active || saved || 'sticker-pop';
    this.setData({ activeStyleId });
  },

  onShow() {
    const enabledIds = getEnabledStyleIds(storage.getCreatorSkillIds());
    const previousReady = new Map(this.data.styles.map((item) => [item.id, item.imageReady]));
    const styles = withEnabled(enabledIds).map((item) => ({
      ...item,
      imageReady: previousReady.get(item.id) === true
    }));
    const saved = getSelectedStyle();
    this.setData({
      styles,
      activeStyleId: saved || this.data.activeStyleId || (styles[0]?.id || 'sticker-pop')
    });
  },

  selectStyle(event) {
    const styleId = event.currentTarget.dataset.style;
    if (!styleId) return;
    // 确保该模板在启用列表中并持久化当前选择
    const enabledIds = new Set(getEnabledStyleIds(storage.getCreatorSkillIds()));
    enabledIds.add(styleId);
    storage.saveCreatorSkillIds([...enabledIds]);
    storage.saveUserState(SELECTED_STYLE_STATE_KEY, styleId);
    this.setData({ activeStyleId: styleId });
    adapter.navigateBack().catch(() => adapter.redirectTo('/subpackages/creation/create/create'));
  },

  previewStyle(event) {
    const style = this.data.styles.find((item) => item.id === event.currentTarget.dataset.style);
    if (style?.example) adapter.previewImage(style.example).catch(() => {});
  },

  onStyleImageLoad(event) {
    const styleId = event.currentTarget.dataset.style;
    if (!styleId) return;
    this.setData({
      styles: this.data.styles.map((item) => (item.id === styleId ? { ...item, imageReady: true } : item))
    });
  }
});
