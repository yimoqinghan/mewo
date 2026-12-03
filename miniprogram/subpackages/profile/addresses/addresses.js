const api = require('../../../services/api');
const adapter = require('../../../utils/adapter');
const { parseSmartAddress, parseLocationAddress } = require('../utils/address-parser');

const EMPTY_FORM = {
  recipientName: '',
  phone: '',
  province: '',
  city: '',
  district: '',
  detailAddress: '',
  latitude: null,
  longitude: null,
  tag: '家',
  isDefault: false
};

Page({
  data: {
    loading: true,
    saving: false,
    addresses: [],
    showEditor: false,
    editingId: '',
    smartText: '',
    tagPresets: ['家', '公司', '学校', '寄养点'],
    regionValue: [],
    regionLabel: '',
    form: { ...EMPTY_FORM }
  },

  onShow() {
    this.loadAddresses();
  },

  async loadAddresses() {
    if (!api.isLoggedIn()) {
      this.setData({ loading: false, addresses: [] });
      return;
    }
    this.setData({ loading: true });
    try {
      const data = await api.listAddresses();
      this.setData({ addresses: data.items || [], loading: false });
    } catch (err) {
      this.setData({ loading: false });
      adapter.showToast(err.message || '加载收货地址失败');
    }
  },

  syncRegion(form) {
    const arr = [form.province || '', form.city || '', form.district || ''];
    const label = arr.filter(Boolean).join(' ');
    this.setData({
      regionValue: arr.every(Boolean) ? arr : [],
      regionLabel: label
    });
  },

  openCreate() {
    if (!api.isLoggedIn()) {
      adapter.showToast('请先登录后管理收货地址');
      api.openLogin();
      return;
    }
    const user = api.getUser ? api.getUser() : null;
    const form = {
      ...EMPTY_FORM,
      recipientName: user?.displayName || '',
      isDefault: this.data.addresses.length === 0
    };
    this.setData({
      showEditor: true,
      editingId: '',
      smartText: '',
      form
    });
    this.syncRegion(form);
  },

  openEdit(event) {
    const id = event.currentTarget.dataset.id;
    const item = this.data.addresses.find((a) => a.id === id);
    if (!item) return;
    const form = {
      recipientName: item.recipientName || '',
      phone: item.phone || '',
      province: item.province || '',
      city: item.city || '',
      district: item.district || '',
      detailAddress: item.detailAddress || '',
      latitude: item.latitude ?? null,
      longitude: item.longitude ?? null,
      tag: item.tag || '',
      isDefault: Boolean(item.isDefault)
    };
    this.setData({
      showEditor: true,
      editingId: id,
      smartText: '',
      form
    });
    this.syncRegion(form);
  },

  closeEditor() {
    this.setData({ showEditor: false });
  },

  stopTap() {},

  onSmartTextInput(event) {
    this.setData({ smartText: String(event.detail?.value || '') });
  },

  async pasteAndRecognize() {
    try {
      const text = await adapter.getClipboardData();
      if (!String(text || '').trim()) {
        adapter.showToast('剪贴板暂无文本内容');
        return;
      }
      this.setData({ smartText: text });
      this.applyParsedAddress(text);
    } catch (err) {
      if (!adapter.isCancel(err)) adapter.showToast('读取剪贴板失败');
    }
  },

  recognizeSmartText() {
    if (!this.data.smartText.trim()) {
      adapter.showToast('请先粘贴包含收货信息的文本');
      return;
    }
    this.applyParsedAddress(this.data.smartText);
  },

  applyParsedAddress(rawText) {
    const parsed = parseSmartAddress(rawText);
    const hitCount = [parsed.recipientName, parsed.phone, parsed.province, parsed.detailAddress].filter(Boolean).length;
    if (!hitCount) {
      adapter.showToast('未识别出有效地址信息，请手动补充');
      return;
    }
    const nextForm = {
      ...this.data.form,
      recipientName: parsed.recipientName || this.data.form.recipientName,
      phone: parsed.phone || this.data.form.phone,
      province: parsed.province || this.data.form.province,
      city: parsed.city || this.data.form.city,
      district: parsed.district || this.data.form.district,
      detailAddress: parsed.detailAddress || this.data.form.detailAddress
    };
    this.setData({ form: nextForm });
    this.syncRegion(nextForm);
    adapter.showToast('已智能识别并补全表单', 'success');
  },

  async chooseFromLocation() {
    try {
      const loc = await adapter.chooseLocation();
      const parsed = parseLocationAddress(loc.address || '', loc.name || '');
      const nextForm = {
        ...this.data.form,
        province: parsed.province || this.data.form.province,
        city: parsed.city || this.data.form.city,
        district: parsed.district || this.data.form.district,
        detailAddress: parsed.detailAddress || loc.name || loc.address || this.data.form.detailAddress,
        latitude: typeof loc.latitude === 'number' ? loc.latitude : null,
        longitude: typeof loc.longitude === 'number' ? loc.longitude : null
      };
      this.setData({ form: nextForm });
      this.syncRegion(nextForm);
      adapter.showToast('已定位并回填地址', 'success');
    } catch (err) {
      if (!adapter.isCancel(err)) {
        const msg = String(err?.errMsg || err?.message || '');
        if (/privacy|auth deny|authorize/i.test(msg)) {
          adapter.showToast('请先在小程序授权定位权限后重试');
        } else {
          adapter.showToast(msg ? `定位选址失败：${msg.slice(0, 26)}` : '定位选址失败，请检查定位权限');
        }
      }
    }
  },

  async importWechatAddress() {
    if (!api.isLoggedIn()) {
      adapter.showToast('请先登录后导入收货地址');
      api.openLogin();
      return;
    }
    try {
      const res = await adapter.chooseAddress();
      const detail = String(res?.detailInfo || res?.detailInfoNew || '').trim();
      if (!res || !detail) {
        adapter.showToast('未获取到有效详细地址');
        return;
      }
      await api.createAddress({
        recipientName: res.userName || '微信收件人',
        phone: res.telNumber || '',
        province: res.provinceName || '',
        city: res.cityName || '',
        district: res.countyName || '',
        detailAddress: detail,
        tag: '微信导入',
        isDefault: this.data.addresses.length === 0
      });
      adapter.showToast('已导入并保存到云端', 'success');
      this.loadAddresses();
    } catch (err) {
      if (!adapter.isCancel(err)) {
        const msg = String(err?.errMsg || err?.message || '');
        if (/requiredPrivateInfos/i.test(msg)) {
          adapter.showToast('请重新编译小程序以生效地址权限配置');
        } else if (/privacy|no permission|authorize/i.test(msg)) {
          adapter.showToast('请在微信后台配置用户隐私保护指引后重试');
        } else {
          adapter.showToast(msg ? `导入失败：${msg.slice(0, 26)}` : '导入微信地址失败');
        }
      }
    }
  },

  onFieldInput(event) {
    const field = event.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: String(event.detail?.value || '') });
  },

  onRegionChange(event) {
    const [province = '', city = '', district = ''] = event.detail?.value || [];
    const nextForm = { ...this.data.form, province, city, district };
    this.setData({ form: nextForm });
    this.syncRegion(nextForm);
  },

  selectTag(event) {
    const tag = event.currentTarget.dataset.tag;
    this.setData({ 'form.tag': this.data.form.tag === tag ? '' : tag });
  },

  onDefaultChange(event) {
    this.setData({ 'form.isDefault': Boolean(event.detail?.value) });
  },

  async saveAddress() {
    const f = this.data.form;
    if (!f.recipientName.trim()) return adapter.showToast('请填写收件人姓名');
    if (!f.phone.trim()) return adapter.showToast('请填写联系电话');
    if (!f.detailAddress.trim()) return adapter.showToast('请填写详细收货地址');

    this.setData({ saving: true });
    try {
      const payload = {
        recipientName: f.recipientName.trim(),
        phone: f.phone.trim(),
        province: f.province.trim(),
        city: f.city.trim(),
        district: f.district.trim(),
        detailAddress: f.detailAddress.trim(),
        latitude: f.latitude,
        longitude: f.longitude,
        tag: f.tag.trim(),
        isDefault: Boolean(f.isDefault)
      };
      if (this.data.editingId) {
        await api.updateAddress(this.data.editingId, payload);
      } else {
        await api.createAddress(payload);
      }
      this.setData({ showEditor: false });
      adapter.showToast('收货地址已保存', 'success');
      this.loadAddresses();
    } catch (err) {
      adapter.showToast(err.message || '保存失败，请重试');
    } finally {
      this.setData({ saving: false });
    }
  },

  async setDefault(event) {
    const id = event.currentTarget.dataset.id;
    try {
      await api.setDefaultAddress(id);
      adapter.showToast('已设为默认地址', 'success');
      this.loadAddresses();
    } catch (err) {
      adapter.showToast(err.message || '设置失败');
    }
  },

  async removeAddress(event) {
    const id = event.currentTarget.dataset.id;
    const modal = await adapter.showModal({
      title: '删除收货地址',
      content: '确认删除这条收货地址吗？',
      confirmText: '删除',
      cancelText: '取消'
    });
    if (!modal || !modal.confirm) return;
    try {
      await api.deleteAddress(id);
      adapter.showToast('已删除', 'success');
      this.loadAddresses();
    } catch (err) {
      adapter.showToast(err.message || '删除失败');
    }
  }
});
