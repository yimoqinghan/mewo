const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const wxml = fs.readFileSync(
  path.join(root, 'miniprogram/subpackages/community/notices/notices.wxml'),
  'utf8'
);
const js = fs.readFileSync(
  path.join(root, 'miniprogram/subpackages/community/notices/notices.js'),
  'utf8'
);

assert.match(
  wxml,
  /<picker\s+mode="region"[\s\S]*?bindchange="onFormRegionChange"/,
  '公告城市必须使用 region picker'
);
assert.match(wxml, /bindtap="openFormTimePicker"/, '公告时间必须打开日期时间选择面板');
assert.match(wxml, /<picker\s+mode="date"[\s\S]*?bindchange="onFormDateChange"/, '公告时间必须支持日期选择');
assert.match(wxml, /<picker\s+mode="time"[\s\S]*?bindchange="onFormTimeChange"/, '公告时间必须支持时间点选择');
assert.doesNotMatch(
  wxml,
  /<input[^>]*(?:data-field="formLocation"|data-field="formTimeWindow")/,
  '公告城市和时间不应允许手动输入'
);
assert.match(js, /onFormRegionChange\s*\(/, '公告城市必须有选择回填事件');
assert.match(js, /onFormDateChange\s*\(/, '公告日期必须有选择回填事件');
assert.match(js, /onFormTimeChange\s*\(/, '公告时间点必须有选择回填事件');
assert.match(js, /formTimeWindow: `\$\{formatNoticeDate\(date\)\} \$\{time\}`/, '公告提交值必须包含具体日期和时间点');

console.log('notices selector contract: ok');
