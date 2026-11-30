const adapter = require('../../utils/adapter');
const api = require('../../services/api');
const { asset } = require('../../utils/assets');

const PLATFORMS = [
  { key: 'wechat_friend', label: '微信好友', badge: '原生直发', icon: asset('share-icons/wechat-friend.png') },
  { key: 'wechat_moments', label: '朋友圈', badge: '存图+文案', icon: asset('share-icons/wechat-moments.png') },
  { key: 'xiaohongshu', label: '小红书', badge: '种草话题', icon: asset('share-icons/xiaohongshu.png') },
  { key: 'douyin', label: '抖音', badge: '爆款标签', icon: asset('share-icons/douyin.png') },
  { key: 'weibo', label: '微博', badge: '超话联动', icon: asset('share-icons/weibo.png') },
  { key: 'poster', label: '保存原图', badge: '高清无损', icon: asset('share-icons/poster-save.png') }
];

Component({
  properties: {
    visible: { type: Boolean, value: false },
    targetType: { type: String, value: 'work' },
    targetId: { type: String, value: '' },
    catId: { type: String, value: '' },
    title: { type: String, value: '' },
    content: { type: String, value: '' },
    catName: { type: String, value: '' },
    catBreed: { type: String, value: '' },
    imageUrl: { type: String, value: '' }
  },

  data: {
    platforms: PLATFORMS,
    preparing: false,
    activePlatform: null,
    preparedPkg: null,
    imageSaved: false
  },

  observers: {
    visible(val) {
      if (!val) {
        this.setData({ activePlatform: null, preparedPkg: null, imageSaved: false, preparing: false });
      }
    }
  },

  methods: {
    close() {
      this.triggerEvent('close');
    },

    noop() {},

    backToGrid() {
      this.setData({ activePlatform: null, preparedPkg: null, imageSaved: false });
    },

    onWechatFriendTap() {
      if (api.prepareSocialShare && this.properties.targetId) {
        api.prepareSocialShare({
          targetType: this.properties.targetType || 'work',
          targetId: this.properties.targetId,
          catId: this.properties.catId || null,
          platform: 'wechat_friend',
          title: this.properties.title || '',
          content: this.properties.content || '',
          catName: this.properties.catName || '',
          catBreed: this.properties.catBreed || ''
        }).catch(() => {});
      }
      setTimeout(() => this.close(), 300);
    },

    async saveMediaToAlbum(url) {
      if (!url) return false;
      try {
        const ext = /\.gif(\?|$)/i.test(String(url)) ? 'gif' : 'png';
        await adapter.downloadImageToAlbum(url, ext);
        return true;
      } catch (error) {
        return false;
      }
    },

    async onSelectPlatform(event) {
      const key = event.currentTarget.dataset.key;
      if (!key || key === 'wechat_friend' || this.data.preparing) return;
      const platform = PLATFORMS.find((p) => p.key === key);
      if (!platform) return;

      this.setData({ preparing: true, activePlatform: platform });

      try {
        const [pkg, saved] = await Promise.all([
          api.prepareSocialShare({
            targetType: this.properties.targetType || 'work',
            targetId: this.properties.targetId || 'preview',
            catId: this.properties.catId || null,
            platform: key,
            title: this.properties.title || '',
            content: this.properties.content || '',
            catName: this.properties.catName || '',
            catBreed: this.properties.catBreed || ''
          }).catch(() => ({
            shareCode: 'local',
            platform: key,
            headline: this.properties.title || '言喵 AI 创作',
            fullCopy: `${this.properties.title || '晒出我家小喵'} ${this.properties.content || ''} #言喵`,
            steps: ['作品已保存到相册，文案已复制到剪贴板', `打开「${platform.label}」选图并粘贴发布即可`],
            tip: '带上 #言喵 话题让更多铲屎官看到'
          })),
          this.saveMediaToAlbum(this.properties.imageUrl)
        ]);

        if (pkg?.fullCopy && adapter.setClipboardData) {
          await adapter.setClipboardData(pkg.fullCopy).catch(() => {});
        }

        this.setData({
          preparedPkg: pkg,
          imageSaved: saved
        });

        adapter.showToast(
          saved ? `已存相册并复制${platform.label}文案` : `已复制${platform.label}专属文案`,
          'success'
        );
      } finally {
        this.setData({ preparing: false });
      }
    },

    async copyAgain() {
      const text = this.data.preparedPkg?.fullCopy;
      if (!text) return;
      try {
        await adapter.setClipboardData(text);
        adapter.showToast('文案已重新复制', 'success');
      } catch (e) {
        adapter.showToast('复制失败，请重试');
      }
    },

    async saveAgain() {
      const saved = await this.saveMediaToAlbum(this.properties.imageUrl);
      if (saved) {
        this.setData({ imageSaved: true });
        adapter.showToast('高清图已保存到相册', 'success');
      } else {
        adapter.showToast('请在微信设置中开启相册权限后重试');
      }
    }
  }
});
