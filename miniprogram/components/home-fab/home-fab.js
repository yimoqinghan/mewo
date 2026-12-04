const router = require('../../utils/router');

Component({
  properties: {
    bottom: {
      type: String,
      value: '220rpx'
    },
    theme: {
      type: String,
      value: 'light'
    }
  },

  data: {
    visible: false
  },

  lifetimes: {
    attached() {
      this.syncVisible();
    }
  },

  pageLifetimes: {
    show() {
      this.syncVisible();
    }
  },

  methods: {
    syncVisible() {
      const visible = router.isRootPage();
      if (visible !== this.data.visible) {
        this.setData({ visible });
      }
    },

    goHome() {
      router.goHome();
    }
  }
});
