Component({
  externalClasses: ['img-class'],
  options: {
    virtualHost: false
  },
  properties: {
    src: {
      type: String,
      value: '',
      observer(newVal, oldVal) {
        if (newVal === oldVal) return;
        this.setData({
          loaded: false,
          failed: false
        });
      }
    },
    mode: {
      type: String,
      value: 'aspectFill'
    },
    lazyLoad: {
      type: Boolean,
      value: true
    },
    showMenuByLongpress: {
      type: Boolean,
      value: false
    },
    webp: {
      type: Boolean,
      value: false
    },
    /** 占位背景色；悬浮透明立绘可传 transparent */
    bg: {
      type: String,
      value: 'linear-gradient(155deg, #f7f1ff 0%, #eef5ff 100%)'
    },
    /** 喵爪尺寸：sm | md | lg */
    pawSize: {
      type: String,
      value: 'md'
    },
    /** widthFix 模式下加载期的最小占位高度 */
    minHeight: {
      type: String,
      value: '240rpx'
    }
  },
  data: {
    loaded: false,
    failed: false
  },
  methods: {
    onLoad(e) {
      if (!this.data.loaded) {
        this.setData({ loaded: true, failed: false });
      }
      this.triggerEvent('load', e.detail || {});
    },
    onError(e) {
      this.setData({ loaded: true, failed: true });
      this.triggerEvent('error', e.detail || {});
    }
  }
});
