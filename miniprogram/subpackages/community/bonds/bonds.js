const adapter = require('../../../utils/adapter');
const api = require('../../../services/api');
const { asset } = require('../../../utils/assets');

Page({
  data: {
    loading: true,
    myCats: [],
    selectedCatId: 'all',
    accepted: [],
    filteredAccepted: [],
    incomingPending: [],
    outgoingPending: [],
    summary: { acceptedCount: 0, incomingCount: 0, outgoingCount: 0 },
    activeCardBond: null,
    defaultAvatar: asset('design-webp/cat-home.webp')
  },

  onLoad(options) {
    adapter.setNavigationBarColor({ frontColor: '#3A232D', backgroundColor: '#FFF1F5' }).catch(() => {});
    if (options?.catId) {
      this.setData({ selectedCatId: decodeURIComponent(options.catId) });
    }
    if (options?.bondId) {
      this._pendingOpenBondId = decodeURIComponent(options.bondId);
    }
  },

  onShow() {
    this.loadBonds();
  },

  async loadBonds() {
    if (!api.isLoggedIn || !api.isLoggedIn()) {
      this.setData({ loading: false });
      return;
    }
    this.setData({ loading: true });
    try {
      const data = await api.listCatBonds();
      const accepted = Array.isArray(data?.accepted) ? data.accepted : [];
      const incomingPending = Array.isArray(data?.incomingPending) ? data.incomingPending : [];
      const outgoingPending = Array.isArray(data?.outgoingPending) ? data.outgoingPending : [];
      const myCats = Array.isArray(data?.myCats) ? data.myCats : [];
      let selectedCatId = this.data.selectedCatId;
      if (selectedCatId !== 'all' && !myCats.some((c) => c.id === selectedCatId)) {
        selectedCatId = 'all';
      }
      const filteredAccepted = selectedCatId === 'all'
        ? accepted
        : accepted.filter((b) => b.myCat?.id === selectedCatId);

      let activeCardBond = this.data.activeCardBond;
      if (this._pendingOpenBondId) {
        const targetId = this._pendingOpenBondId;
        this._pendingOpenBondId = '';
        activeCardBond = accepted.find((b) => b.id === targetId)
          || incomingPending.find((b) => b.id === targetId)
          || activeCardBond;
      }

      this.setData({
        myCats,
        selectedCatId,
        accepted,
        filteredAccepted,
        incomingPending,
        outgoingPending,
        activeCardBond,
        summary: data?.summary || {
          acceptedCount: accepted.length,
          incomingCount: incomingPending.length,
          outgoingCount: outgoingPending.length
        }
      });
    } catch (error) {
      adapter.showToast(error?.message || '读取亲密关系失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  selectCatFilter(event) {
    const id = event.currentTarget.dataset.id || 'all';
    const filteredAccepted = id === 'all'
      ? this.data.accepted
      : this.data.accepted.filter((b) => b.myCat?.id === id);
    this.setData({ selectedCatId: id, filteredAccepted });
  },

  async onRespond(event) {
    const id = event.currentTarget.dataset.id;
    const action = event.currentTarget.dataset.action;
    if (!id || !action) return;
    try {
      await api.respondCatBond(id, action);
      adapter.showToast(action === 'accept' ? '结伴成功！已点亮亲密关系 💞' : '已婉拒该邀请', 'success');
      this.loadBonds();
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  async onInteract(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    try {
      const res = await api.interactCatBond(id);
      if (!res?.interacted) {
        adapter.showToast('今天已经贴贴过啦，明天再来升温吧');
        return;
      }
      const updateList = (list) => list.map((b) => (
        b.id === id
          ? { ...b, interactedToday: true, intimacy: res.intimacy }
          : b
      ));
      const accepted = updateList(this.data.accepted);
      const filteredAccepted = updateList(this.data.filteredAccepted);
      const activeCardBond = this.data.activeCardBond?.id === id
        ? { ...this.data.activeCardBond, interactedToday: true, intimacy: res.intimacy }
        : this.data.activeCardBond;
      this.setData({ accepted, filteredAccepted, activeCardBond });
      adapter.showToast(`贴贴成功！亲密值 +${res.added} ✨`, 'success');
    } catch (error) {
      adapter.showToast(error?.message || '互动失败');
    }
  },

  openPartnerCard(event) {
    const id = event.currentTarget.dataset.id;
    const bond = this.data.accepted.find((b) => b.id === id)
      || this.data.incomingPending.find((b) => b.id === id);
    if (!bond) return;
    this.setData({ activeCardBond: bond });
  },

  closePartnerCard() {
    this.setData({ activeCardBond: null });
  },

  openPostDetail(event) {
    const postId = event.currentTarget.dataset.id;
    if (!postId) return;
    this.setData({ activeCardBond: null });
    adapter.navigateTo(`/subpackages/community/post-detail/post-detail?id=${encodeURIComponent(postId)}`);
  },

  async onDissolve(event) {
    const id = event.currentTarget.dataset.id;
    const isPending = event.currentTarget.dataset.pending === 'true';
    if (!id) return;
    const modal = await adapter.showModal({
      title: isPending ? '撤回结伴邀请？' : '解除这段亲密关系？',
      content: isPending ? '撤回后对方将不再看到这条邀请。' : '解除后亲密等级与羁绊记录将不再展示，确认继续吗？',
      confirmText: isPending ? '确认撤回' : '确认解除',
      cancelText: '再想想'
    }).catch(() => ({ confirm: false }));
    if (!modal?.confirm) return;
    try {
      await api.dissolveCatBond(id);
      this.setData({ activeCardBond: null });
      adapter.showToast(isPending ? '已撤回邀请' : '已解除关系');
      this.loadBonds();
    } catch (error) {
      adapter.showToast(error?.message || '操作失败');
    }
  },

  goDirectory() {
    adapter.navigateTo('/subpackages/community/cat-directory/cat-directory');
  },

  goPlaza() {
    adapter.navigateTo('/subpackages/community/plaza/plaza');
  },

  previewPartnerLifePhoto(event) {
    const url = event.currentTarget.dataset.url;
    const cat = this.data.activeCardBond?.partnerCat;
    if (!url || !cat) return;
    const urls = (cat.lifePhotos || []).map((p) => p.url).filter(Boolean);
    adapter.previewImage(url, urls).catch(() => {});
  },

  openPartnerAlbum() {
    const cat = this.data.activeCardBond?.partnerCat;
    if (!cat || !cat.id) return;
    adapter.navigateTo(
      `/subpackages/companion/cat-album/cat-album?catId=${encodeURIComponent(cat.id)}&catName=${encodeURIComponent(cat.name || '')}`
    ).catch(() => {});
  },

  noop() {}
});
