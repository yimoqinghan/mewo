const adapter = require('../../utils/adapter');
const { asset } = require('../../utils/assets');

const TAB_ROUTES = {
  home: '/pages/index/index',
  cats: '/pages/cats/cats',
  works: '/subpackages/creation/works/works',
  mine: '/pages/mine/mine'
};

Component({
  data: {
    assets: {
      home: asset('design-webp/ui/bottom-nav-home-generated.png'),
      archive: asset('design-webp/ui/bottom-nav-archive-generated.png'),
      video: asset('design-webp/ui/bottom-nav-video-paw-v2.png'),
      works: asset('design-webp/ui/bottom-nav-works-generated.png'),
      mine: asset('design-webp/ui/bottom-nav-mine-generated.png')
    }
  },

  properties: {
    active: {
      type: String,
      value: 'home'
    }
  },

  methods: {
    switchPrimary(key) {
      if (this.properties.active === key || this._switching) return;
      const url = TAB_ROUTES[key];
      if (!url) return;
      this._switching = true;
      // 使用 redirectTo 替代 reLaunch，避免销毁整个页面栈导致白屏闪烁
      adapter.redirectTo(url)
        .catch(() => adapter.reLaunch(url).catch(() => {}))
        .finally(() => {
          this._switching = false;
        });
    },

    goHome() {
      this.switchPrimary('home');
    },

    goCats() {
      this.switchPrimary('cats');
    },

    goWorks() {
      this.switchPrimary('works');
    },

    goMine() {
      this.switchPrimary('mine');
    },

    goVideo() {
      if (this.properties.active === 'video') return;
      adapter.navigateTo('/subpackages/creation/video-feed/video-feed', {
        animationType: 'none',
        animationDuration: 0
      }).catch(() => {});
    }
  }
});
