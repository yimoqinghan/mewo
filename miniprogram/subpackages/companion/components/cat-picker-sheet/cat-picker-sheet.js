const { asset } = require('../../../../utils/assets');
const { decorateCat } = require('../../../../utils/cat-profile');

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    cats: {
      type: Array,
      value: [],
      observer(list) {
        this.syncDisplayCats(list);
      }
    },
    activeId: {
      type: String,
      value: ''
    },
    title: {
      type: String,
      value: '选择要查看的小猫咪'
    },
    subtitle: {
      type: String,
      value: '轻点猫咪卡片即可切换'
    }
  },

  data: {
    displayCats: []
  },

  lifetimes: {
    attached() {
      this.syncDisplayCats(this.properties.cats);
    }
  },

  methods: {
    syncDisplayCats(list) {
      const fallback = asset('design-webp/cat-home-cool-stand.webp');
      const displayCats = (Array.isArray(list) ? list : []).map((cat) => {
        const decorated = decorateCat(cat);
        const visual = cat.displayAvatar || decorated.avatar3d || decorated.avatar || fallback;
        const is3d = Boolean(
          cat.is3d ||
          decorated.avatar3d ||
          String(visual).includes('cat-home-cool-stand') ||
          !decorated.photos ||
          !decorated.photos.length
        );
        const sub = cat.pickerMeta || [decorated.breed, decorated.ageText].filter(Boolean).join(' · ') || '言喵小主角';
        return {
          id: cat.id,
          name: cat.name || '未命名喵',
          visual,
          is3d,
          sub
        };
      });
      this.setData({ displayCats });
    },

    stopTap() {},

    onClose() {
      this.triggerEvent('close');
    },

    onSelect(event) {
      const id = event.currentTarget.dataset.id;
      if (!id) return;
      this.triggerEvent('select', { id });
    }
  }
});
