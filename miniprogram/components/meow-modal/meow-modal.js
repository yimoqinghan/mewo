Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    content: { type: String, value: '' },
    /** 可选高亮小标签，如 "20 喵币" */
    highlight: { type: String, value: '' },
    /** 可选图标 URL（如喵币图标） */
    iconUrl: { type: String, value: '' },
    /** 按钮主题：navy | gold | rose */
    tone: { type: String, value: 'navy' },
    confirmText: { type: String, value: '确认' },
    cancelText: { type: String, value: '取消' },
    showCancel: { type: Boolean, value: true },
    loading: { type: Boolean, value: false }
  },
  methods: {
    noop() {},
    onCancel() {
      if (this.data.loading) return;
      this.triggerEvent('cancel');
    },
    onConfirm() {
      if (this.data.loading) return;
      this.triggerEvent('confirm');
    }
  }
});
