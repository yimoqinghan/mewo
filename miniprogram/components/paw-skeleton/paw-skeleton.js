Component({
  properties: {
    /** 骨架形态：translator | default */
    variant: {
      type: String,
      value: 'default'
    },
    /** 居中喵爪下方轻提示文案 */
    tip: {
      type: String,
      value: '正在加载中…'
    }
  }
});
