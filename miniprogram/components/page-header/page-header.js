const adapter = require('../../utils/adapter');

Component({
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    showBack: { type: Boolean, value: true },
    customBack: { type: Boolean, value: false },
    theme: { type: String, value: 'light' }
  },

  data: {
    navTop: 48,
    navHeight: 36
  },

  lifetimes: {
    attached() {
      try {
        const info = adapter.getSystemInfoSync() || {};
        const statusBarHeight = Number(info.statusBarHeight) || 44;
        const menuRect = adapter.getMenuButtonBoundingClientRect
          ? adapter.getMenuButtonBoundingClientRect()
          : null;
        if (menuRect && Number(menuRect.top) > 0 && Number(menuRect.height) > 0) {
          this.setData({
            navTop: Math.round(menuRect.top),
            navHeight: Math.round(menuRect.height)
          });
        } else {
          this.setData({
            navTop: statusBarHeight + 4,
            navHeight: 40
          });
        }
      } catch (error) {
        // 使用默认高度兜底
      }
    }
  },

  methods: {
    onBack() {
      this.triggerEvent('back');
      if (this.properties.customBack) return;
      adapter.navigateBack().catch(() => adapter.reLaunch('/pages/index/index'));
    }
  }
});
