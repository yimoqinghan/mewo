const assert = require('node:assert/strict');
const Module = require('node:module');

const values = new Map();
const calls = [];
const adapter = {
  storageGet(key, fallback) {
    return values.has(key) ? values.get(key) : fallback;
  },
  storageSet(key, value) {
    values.set(key, value);
    return true;
  },
  storageRemove(key) {
    values.delete(key);
  }
};
const http = {
  hasSession: () => true,
  async request(options) {
    calls.push(options);
    if ((!options.method || options.method === 'GET') && options.path === '/v1/user-state') {
      return { states: { calendar_events: [{ id: 'remote-event' }] }, updatedAt: {} };
    }
    return { ok: true };
  }
};

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  const normalized = String(request).replaceAll('\\\\', '/');
  if (normalized === './adapter' || normalized.endsWith('/utils/adapter')) return adapter;
  if (normalized === './request' || normalized.endsWith('/utils/request')) return http;
  return originalLoad.call(this, request, parent, isMain);
};

const storage = require('../miniprogram/utils/storage');
Module._load = originalLoad;

(async () => {
  storage.setUser({ id: 'user-sync-test' });
  await storage.hydrateRemoteState();
  assert.deepEqual(storage.getUserState('calendar_events', []), [{ id: 'remote-event' }]);

  storage.saveUserState('calendar_events', [{ id: 'local-event' }]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const put = calls.find((item) => item.method === 'PUT' && item.path.endsWith('/calendar_events'));
  assert.ok(put, '本地业务状态没有发送到 /v1/user-state');
  assert.deepEqual(put.data.value, [{ id: 'local-event' }]);
  console.log('user-state sync contract: PASS');
})().catch((error) => {
  console.error(`user-state sync contract: FAIL - ${error.message}`);
  process.exitCode = 1;
});
