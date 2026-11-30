Component({
  properties: {
    visible: { type: Boolean, value: false },
    title: { type: String, value: '分享此刻' },
    imageUrl: { type: String, value: '' },
    caption: { type: String, value: '我在言喵记录了自家小主角的可爱瞬间，快来看看吧！' },
    secondaryText: { type: String, value: '生成喵卡片' },
    showSecondary: { type: Boolean, value: true },
    privacyTip: { type: String, value: '照片与档案默认私密，仅在你主动分享时展示' }
  },

  methods: {
    stopTap() {},

    onClose() {
      this.triggerEvent('close');
    },

    onPreview() {
      if (!this.data.imageUrl) return;
      this.triggerEvent('preview', { url: this.data.imageUrl });
    },

    onSecondaryTap() {
      this.triggerEvent('secondary');
    }
  }
});
