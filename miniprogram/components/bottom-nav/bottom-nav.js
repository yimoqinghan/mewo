const sound = require('../../utils/sound');
const router = require('../../utils/router');
const { requireLogin } = require('../../utils/auth-guard');
const { asset } = require('../../utils/assets');

Component({
  data: {
    assets: {
      home: asset('design-webp/ui/bottom-nav-home-generated.png'),
      plaza: asset('design-webp/ui/bottom-nav-plaza-v2.png'),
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
      if (this.properties.active === key) return;
      sound.soft();
      router.switchPrimary(key);
    },

    goHome() {
      this.switchPrimary('home');
    },

    goPlaza() {
      if (!requireLogin('请先授权登录后逛喵广场', { redirectUrl: router.PRIMARY_TABS.plaza })) return;
      this.switchPrimary('plaza');
    },

    goWorks() {
      if (!requireLogin('请先授权登录后查看喵作', { redirectUrl: router.PRIMARY_TABS.works })) return;
      this.switchPrimary('works');
    },

    goMine() {
      this.switchPrimary('mine');
    },

    goVideo() {
      const videoUrl = '/subpackages/creation/video-feed/video-feed';
      if (!requireLogin('请先授权登录后观看喵视频', { redirectUrl: videoUrl })) return;
      if (this.properties.active === 'video') return;
      sound.soft();
      router.push(videoUrl, {
        matchPathOnly: true,
        animationType: 'none',
        animationDuration: 0
      });
    }
  }
});
