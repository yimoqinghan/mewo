const api = require('../../services/api');
const adapter = require('../../utils/adapter');
const storage = require('../../utils/storage');
const sound = require('../../utils/sound');
const { asset } = require('../../utils/assets');

Component({
  properties: {
    visible: { type: Boolean, value: false },
    items: { type: Array, value: [] },
    initialIndex: { type: Number, value: 0 }
  },

  data: {
    activeIdx: 0,
    current: null,
    claiming: false,
    // 'idle' 未撕封 | 'tearing' 沿虚线撕裂剥离中 | 'opened' 已撕开揭晓
    tearStage: 'idle',
    tearProgress: 0,
    burstActive: false,
    errorText: '',
    fallbackAvatar: asset('design-webp/cat-home.webp')
  },

  observers: {
    'visible, items, initialIndex': function (visible, items, initialIndex) {
      if (!visible) {
        clearTimeout(this._openTimer);
        clearTimeout(this._vibeTimer);
        this.setData({ burstActive: false, errorText: '', claiming: false, tearStage: 'idle', tearProgress: 0 });
        return;
      }
      const list = Array.isArray(items) ? items : [];
      const safeIdx = Math.min(Math.max(0, Number(initialIndex || 0)), Math.max(0, list.length - 1));
      const target = list[safeIdx] || null;
      this.setData({
        activeIdx: safeIdx,
        current: target,
        errorText: '',
        burstActive: false,
        tearProgress: 0,
        tearStage: target?.claimed ? 'opened' : 'idle'
      });
    }
  },

  lifetimes: {
    detached() {
      clearTimeout(this._openTimer);
      clearTimeout(this._vibeTimer);
    }
  },

  methods: {
    noop() {},

    onClose() {
      if (this.data.claiming) return;
      this.triggerEvent('close');
    },

    switchCat(event) {
      if (this.data.claiming) return;
      const idx = Number(event.currentTarget.dataset.index);
      const list = Array.isArray(this.properties.items) ? this.properties.items : [];
      if (!Number.isFinite(idx) || idx < 0 || idx >= list.length) return;
      const target = list[idx];
      this.setData({
        activeIdx: idx,
        current: target,
        errorText: '',
        burstActive: false,
        tearProgress: 0,
        tearStage: target?.claimed ? 'opened' : 'idle'
      });
    },

    onTearTouchStart(event) {
      if (!this.data.current?.canClaim || this.data.claiming || this.data.tearStage !== 'idle') return;
      const touch = event?.touches?.[0];
      if (!touch) return;
      this._tearStartX = touch.clientX;
      this._tearMoved = false;
    },

    onTearTouchMove(event) {
      if (!this.data.current?.canClaim || this.data.claiming || this.data.tearStage !== 'idle') return;
      const touch = event?.touches?.[0];
      if (!touch || !Number.isFinite(this._tearStartX)) return;
      const dx = Math.max(0, touch.clientX - this._tearStartX);
      if (dx > 8) this._tearMoved = true;
      const pct = Math.min(100, Math.round((dx / 150) * 100));
      if (pct !== this.data.tearProgress) {
        this.setData({ tearProgress: pct });
      }
      if (pct >= 55) {
        this._tearStartX = NaN;
        this.onClaimGift();
      }
    },

    onTearTouchEnd() {
      if (this.data.tearStage === 'idle' && this.data.tearProgress > 0 && this.data.tearProgress < 55) {
        this.setData({ tearProgress: 0 });
      }
      this._tearStartX = NaN;
    },

    async onClaimGift() {
      const item = this.data.current;
      if (!item || !item.canClaim || this.data.claiming) return;

      // 阶段 1：沿虚线极速撕裂封口条 + 连续细腻触感震动，模拟真实“嘶啦”撕裂手感
      this.setData({ claiming: true, errorText: '', tearStage: 'tearing', tearProgress: 100, burstActive: false });
      try { adapter.vibrateShort && adapter.vibrateShort('light'); } catch {}
      clearTimeout(this._vibeTimer);
      this._vibeTimer = setTimeout(() => {
        try { adapter.vibrateShort && adapter.vibrateShort('light'); } catch {}
      }, 220);

      const startedAt = Date.now();
      try {
        const res = await api.claimCatBirthday(item.catId);
        const rewardCoins = Number(res?.rewardCoins ?? item.rewardCoins ?? 100);

        // 保证至少 620ms 的完整撕裂剥离节奏
        const elapsed = Date.now() - startedAt;
        if (elapsed < 620) {
          await new Promise((resolve) => {
            this._openTimer = setTimeout(resolve, 620 - elapsed);
          });
        }

        // 阶段 2：封口条彻底撕离 + 礼花绽放 + 典藏礼金卡从撕口弹出揭晓
        try { adapter.vibrateShort && adapter.vibrateShort('medium'); } catch {}
        try { sound.pop && sound.pop(); } catch {}

        if (Number.isFinite(Number(res?.meowCoins))) {
          const curUser = storage.getUser ? storage.getUser() : null;
          if (curUser) {
            storage.saveUser && storage.saveUser({ ...curUser, meowCoins: Number(res.meowCoins) });
          }
        }

        const updatedItem = {
          ...item,
          claimed: true,
          canClaim: false,
          rewardCoins
        };
        this.setData({
          claiming: false,
          current: updatedItem,
          tearStage: 'opened',
          burstActive: true
        });
        this.triggerEvent('claimed', {
          catId: item.catId,
          rewardCoins,
          meowCoins: Number(res?.meowCoins || 0),
          alreadyClaimed: Boolean(res?.alreadyClaimed)
        });
      } catch (error) {
        this.setData({
          claiming: false,
          tearStage: 'idle',
          tearProgress: 0,
          errorText: error?.message || '盲盒启封失败，请稍后重试'
        });
      }
    },

    onGoCreate() {
      const item = this.data.current;
      if (!item) return;
      this.triggerEvent('create', { catId: item.catId, catName: item.catName });
    }
  }
});
