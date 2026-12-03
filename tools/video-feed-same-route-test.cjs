const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const feedSource = fs.readFileSync(
  path.join(root, 'miniprogram/subpackages/creation/video-feed/video-feed.js'),
  'utf8'
);
const specialCreateSource = fs.readFileSync(
  path.join(root, 'miniprogram/subpackages/creation/special-create/special-create.js'),
  'utf8'
);

const routeMatch = feedSource.match(
  /openCreateSame\(\)\s*\{[\s\S]*?navigateTo\(['"]([^'"]+)['"]\)/
);
assert.ok(routeMatch, '视频页必须提供拍同款跳转路由');

const route = routeMatch[1];
const query = new URLSearchParams(route.split('?')[1] || '');
assert.equal(query.get('type'), 'gif', '拍同款应进入特殊创作页的 gif 模式');
assert.equal(query.get('video'), '1', '拍同款应显式开启视频创作模式');

assert.match(
  specialCreateSource,
  /const videoMode = options\?\.video === ['"]1['"] && type === ['"]gif['"];/,
  '特殊创作页的视频模式契约发生变化时，应同步更新拍同款路由'
);

console.log('video-feed same-route contract: ok');
