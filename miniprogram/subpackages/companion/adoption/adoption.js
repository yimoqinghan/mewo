const storage = require('../../../utils/storage');
const adapter = require('../../../utils/adapter');
const { asset } = require('../../../utils/assets');
const { decorateCat } = require('../../../utils/cat-profile');
const { getActiveCats } = require('../../../utils/cat-archive');

const CITY_FILTERS = ['全部', '上海', '北京', '广州', '深圳', '杭州', '其他'];
const HEALTH_TAGS = ['已打疫苗', '已绝育', '已驱虫', '性格亲人', '会用猫砂', '带嫁妆用品'];
const REQUIREMENT_TAGS = ['全屋封窗', '科学喂养', '接受偶尔回访', '稳定住所', '同城自提'];

function buildSeedPosts() {
  return [
    {
      id: 'seed-adopt-1',
      catName: '奶糖',
      breed: '橘白田园猫',
      ageText: '8 个月',
      gender: '小公主',
      city: '上海',
      photo: asset('cat-breeds/orange-tabby.webp'),
      healthTags: ['已打疫苗', '已驱虫', '性格亲人', '带嫁妆用品'],
      requirements: ['全屋封窗', '科学喂养', '接受偶尔回访'],
      reason: '因工作调动需长驻海外，忍痛为奶糖寻找一位稳定温柔的新家长。它特别黏人爱踩奶，连同猫砂盆、饮水机和一袋猫粮一起送出。',
      contactHint: '评论区留言或私信约定同城见面',
      authorName: '橘座小跟班·2048',
      isMine: false,
      status: 'open',
      dateText: '今天',
      comments: [
        {
          id: 'seed-cmt-1',
          author: '软垫投喂官·5190',
          content: '奶糖好乖呀！我在上海浦东，家里已封窗，有养猫经验，请问周末可以约看看吗？',
          timeText: '12 分钟前'
        }
      ]
    },
    {
      id: 'seed-adopt-2',
      catName: '团子',
      breed: '英短蓝白',
      ageText: '1 岁 2 个月',
      gender: '小王子',
      city: '杭州',
      photo: asset('cat-breeds/british-shorthair.webp'),
      healthTags: ['已打疫苗', '已绝育', '已驱虫', '会用猫砂'],
      requirements: ['全屋封窗', '稳定住所', '同城自提'],
      reason: '家人突发严重猫毛过敏，尝试多种办法后实在无法继续饲养，希望能给团子找个不离不弃的温暖小家。',
      contactHint: '支持视频看猫，同城优先',
      authorName: '奶盖铲屎官·8812',
      isMine: false,
      status: 'open',
      dateText: '昨天',
      comments: []
    }
  ];
}

function formatTimeLabel(ts) {
  if (!ts) return '刚刚';
  const diffMin = Math.max(0, Math.floor((Date.now() - Number(ts)) / 60000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const d = new Date(Number(ts));
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

Page({
  data: {
    activeTab: 'feed',
    cityFilters: CITY_FILTERS,
    selectedCity: '全部',
    healthTagOptions: HEALTH_TAGS,
    requirementOptions: REQUIREMENT_TAGS,
    posts: [],
    filteredPosts: [],
    myCats: [],
    activePost: null,
    commentText: '',
    // 发布态
    draft: {
      catName: '',
      breed: '',
      ageText: '',
      gender: '小公主',
      city: '上海',
      photo: '',
      reason: '',
      contactHint: '',
      healthTags: ['已打疫苗', '性格亲人'],
      requirements: ['全屋封窗', '科学喂养']
    },
    healthTagMap: { '已打疫苗': true, '性格亲人': true },
    requirementMap: { '全屋封窗': true, '科学喂养': true }
  },

  onLoad(options) {
    if (options?.tab === 'publish') {
      this.setData({ activeTab: 'publish' });
    }
  },

  onShow() {
    this.loadData();
  },

  loadData() {
    let saved = storage.getAdoptionPosts();
    if (!saved.length) {
      saved = buildSeedPosts();
      try { storage.saveAdoptionPosts(saved); } catch (error) { /* ignore */ }
    }
    const myCats = getActiveCats(storage.getCats()).map((c) => {
      const decorated = decorateCat(c);
      return {
        ...decorated,
        displayVisual: decorated.avatar3d || decorated.avatar
      };
    });
    const normalized = saved.map((item) => ({
      ...item,
      dateText: item.dateText || formatTimeLabel(item.createdAt),
      comments: (Array.isArray(item.comments) ? item.comments : []).map((cmt) => ({
        ...cmt,
        timeText: cmt.timeText || formatTimeLabel(cmt.createdAt)
      }))
    }));
    this.setData({ posts: normalized, myCats });
    this.applyCityFilter(this.data.selectedCity, normalized);
  },

  applyCityFilter(city, list = this.data.posts) {
    const filtered = city === '全部'
      ? list
      : (city === '其他'
        ? list.filter((p) => !CITY_FILTERS.slice(1, -1).includes(p.city))
        : list.filter((p) => p.city === city));
    this.setData({ selectedCity: city, filteredPosts: filtered });
  },

  switchTab(event) {
    const tab = event.currentTarget.dataset.tab;
    if (tab) this.setData({ activeTab: tab });
  },

  pickCityFilter(event) {
    const city = event.currentTarget.dataset.city || '全部';
    this.applyCityFilter(city);
  },

  openPostDetail(event) {
    const id = event.currentTarget.dataset.id;
    const post = this.data.posts.find((p) => p.id === id);
    if (!post) return;
    this.setData({ activePost: post, commentText: '' });
  },

  closePostDetail() {
    this.setData({ activePost: null, commentText: '' });
  },

  stopTap() {},

  onCommentInput(event) {
    this.setData({ commentText: String(event.detail.value || '').slice(0, 120) });
  },

  submitComment() {
    const post = this.data.activePost;
    const text = String(this.data.commentText || '').trim();
    if (!post) return;
    if (!text) {
      adapter.showToast('写一句温暖的话再发送吧');
      return;
    }
    const profile = storage.getUserProfile();
    storage.addAdoptionComment(post.id, {
      author: profile.nickname || '言喵有缘人',
      content: text
    });
    this.loadData();
    const updated = this.data.posts.find((p) => p.id === post.id) || null;
    this.setData({ activePost: updated, commentText: '' });
    adapter.showToast('留言已发布', 'success');
  },

  markAdopted() {
    const post = this.data.activePost;
    if (!post) return;
    const nextStatus = post.status === 'adopted' ? 'open' : 'adopted';
    storage.updateAdoptionPostStatus(post.id, nextStatus);
    this.loadData();
    const updated = this.data.posts.find((p) => p.id === post.id) || null;
    this.setData({ activePost: updated });
    adapter.showToast(nextStatus === 'adopted' ? '已标记找到新家 ♡' : '已重新开放领养', 'success');
  },

  importFromMyCat(event) {
    const id = event.currentTarget.dataset.id;
    const cat = this.data.myCats.find((c) => c.id === id);
    if (!cat) return;
    this.setData({
      'draft.catName': cat.name || '',
      'draft.breed': cat.breed || '',
      'draft.ageText': cat.ageText || '',
      'draft.gender': cat.genderText !== '未记录' ? cat.genderText : '小公主',
      'draft.photo': cat.photos?.find((p) => !p.is3d)?.path || cat.displayVisual || ''
    });
    adapter.showToast(`已带入「${cat.name}」的资料`);
  },

  async pickDraftPhoto() {
    try {
      const path = await adapter.chooseImage(['album', 'camera']);
      if (path) this.setData({ 'draft.photo': path });
    } catch (error) {
      if (!adapter.isCancel(error)) adapter.showToast('读取照片失败，请重试');
    }
  },

  onDraftInput(event) {
    const field = event.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [`draft.${field}`]: event.detail.value });
  },

  pickDraftGender(event) {
    const gender = event.currentTarget.dataset.gender;
    if (gender) this.setData({ 'draft.gender': gender });
  },

  pickDraftCity(event) {
    const city = event.currentTarget.dataset.city;
    if (city) this.setData({ 'draft.city': city });
  },

  toggleHealthTag(event) {
    const tag = event.currentTarget.dataset.tag;
    const current = [...this.data.draft.healthTags];
    const idx = current.indexOf(tag);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(tag);
    const map = current.reduce((acc, item) => ({ ...acc, [item]: true }), {});
    this.setData({ 'draft.healthTags': current, healthTagMap: map });
  },

  toggleRequirement(event) {
    const tag = event.currentTarget.dataset.tag;
    const current = [...this.data.draft.requirements];
    const idx = current.indexOf(tag);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(tag);
    const map = current.reduce((acc, item) => ({ ...acc, [item]: true }), {});
    this.setData({ 'draft.requirements': current, requirementMap: map });
  },

  publishAdoption() {
    const d = this.data.draft;
    if (!String(d.catName || '').trim()) {
      adapter.showToast('请先填写小猫咪的名字');
      return;
    }
    if (!String(d.reason || '').trim()) {
      adapter.showToast('请简述送养原因，让有缘人更了解它');
      return;
    }
    const profile = storage.getUserProfile();
    storage.addAdoptionPost({
      catName: d.catName.trim(),
      breed: String(d.breed || '').trim() || '可爱小猫咪',
      ageText: String(d.ageText || '').trim() || '年龄待沟通',
      gender: d.gender || '小公主',
      city: d.city || '上海',
      photo: d.photo || asset('design-webp/cat-home-cool-stand.webp'),
      healthTags: d.healthTags || [],
      requirements: d.requirements || [],
      reason: d.reason.trim(),
      contactHint: String(d.contactHint || '').trim() || '请在评论区留言联系',
      authorName: profile.nickname || '言喵铲屎官',
      isMine: true
    });
    this.setData({
      activeTab: 'feed',
      selectedCity: '全部',
      draft: {
        catName: '',
        breed: '',
        ageText: '',
        gender: '小公主',
        city: '上海',
        photo: '',
        reason: '',
        contactHint: '',
        healthTags: ['已打疫苗', '性格亲人'],
        requirements: ['全屋封窗', '科学喂养']
      },
      healthTagMap: { '已打疫苗': true, '性格亲人': true },
      requirementMap: { '全屋封窗': true, '科学喂养': true }
    });
    this.loadData();
    adapter.showToast('已发布至爱心专栏 ♡', 'success');
  }
});
