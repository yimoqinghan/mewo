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
    statusBarHeight: 44
  },

  lifetimes: {
    attached() {
      try {
        const info = adapter.getSystemInfoSync();
        if (info && info.statusBarHeight) {
          this.setData({ statusBarHeight: info.statusBarHeight });
        }
      } catch (error) {
        // 使用默认状态栏高度兜底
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
