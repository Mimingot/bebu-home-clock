import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureBusyBarInstalled } from '../server/busy-bar-install.js';

import manifest from '../busy-bar/src/appmeta/manifest.json' with { type: 'json' };

const { id: appId, version: targetVersion } = manifest;
const target = { id: appId, version: targetVersion };
const previous = { id: appId, version: '1.0.0' };

function simulate(replies, options = {}) {
  const calls = [];
  const waits = [];
  const warnings = [];
  const result = ensureBusyBarInstalled({
    token: 'test-token',
    fetch: async (url, init) => {
      assert.ok(url.startsWith('https://api.busy.app/busybar/'));
      assert.equal(init.headers.Authorization, 'Bearer test-token');
      assert.equal(init.redirect, 'error');
      if (url.endsWith('/version')) return Response.json({ api_semver: '29.1.0' });
      calls.push({ path: new URL(url).pathname, body: init.body && JSON.parse(init.body) });
      assert.ok(replies.length, 'unexpected cloud request');
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : Response.json(reply);
    },
    wait: async (ms) => {
      assert.ok(waits.length < 20, 'unexpected install retry');
      waits.push(ms);
    },
    onRetry: (message) => warnings.push(message),
    ...options
  });
  return { result, calls, waits, warnings };
}

test('token is optional and newer apps are left installed at their current version', async () => {
  const disabled = simulate([], { token: '' });
  assert.equal(await disabled.result, 'disabled');
  assert.deepEqual(disabled.calls, []);
  const existing = simulate([{ result: [] }, { apps: [{ id: appId, version: '2.0.0' }] }]);
  assert.equal(await existing.result, 'installed');
  assert.ok(existing.calls.every(({ body }) => !body));
});

test('cloud upgrade queues the bundled version once and verifies the installed version', async () => {
  const item = { app_id: appId, operation: { type: 'install' }, item_id: 0 };
  const { result, calls } = simulate([
    { result: [] }, { apps: [previous] }, { result: [item] },
    { result: [item] }, { apps: [previous] },
    { result: [] }, { apps: [target] }
  ]);
  assert.equal(await result, 'installed');
  assert.deepEqual(calls.filter(({ body }) => body), [{
    path: '/busybar/apps/queue',
    body: { operations: [{ app_id: appId, operation: {
      type: 'install', version: targetVersion, url: 'http://192.168.0.12:14324/busy-bar/home-clock.tgz'
    } }] }
  }]);
});

test('cloud failures back off, existing installs are observed, and pending removals are respected', async () => {
  const pending = { app_id: appId, operation: { type: 'install' }, item_id: 5 };
  const { result, waits, warnings, calls } = simulate([
    new Response(null, { status: 503 }), new Response(null, { status: 503 }),
    { result: [pending] }, { apps: [] }, { result: [] }, { apps: [target] }
  ]);
  assert.equal(await result, 'installed');
  assert.ok(calls.every(({ body }) => !body));
  assert.ok(waits[1] > waits[0]);
  assert.equal(warnings.length, 1);
  const removing = simulate([{ result: [{ ...pending, operation: { type: 'remove' } }] }]);
  assert.equal(await removing.result, 'pending-removal');
});

test('an expired token or failed download reports a failure without leaking the credential or requeuing', async () => {
  const rejected = simulate([new Response('test-token', { status: 401 })]);
  await assert.rejects(rejected.result, { message: 'BUSY Bar apps/queue returned HTTP 401.' });
  const item = { app_id: appId, operation: { type: 'install' }, item_id: 0 };
  const failed = simulate([
    { result: [] }, { apps: [previous] }, { result: [item] },
    { result: [] }, { apps: [previous] }
  ]);
  await assert.rejects(failed.result, /without installing Home Clock/);
  assert.equal(failed.calls.filter(({ body }) => body).length, 1);
});

test('server shutdown aborts an outstanding device request without a retry', async () => {
  const stop = new AbortController();
  let calls = 0;
  const result = ensureBusyBarInstalled({
    token: 'test-token',
    signal: stop.signal,
    fetch: (_url, init) => {
      calls++;
      return new Promise((_resolve, reject) =>
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    }
  });
  stop.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(calls, 1);
});

const deviceSerial = '203638485431500400123456';

function simulateStableFirmware(localReplies, address = '192.168.0.55') {
  let waits = 0;
  const calls = [];
  const result = ensureBusyBarInstalled({
    token: 'test-token',
    fetch: async (url, init) => {
      const { hostname, pathname, search } = new URL(url);
      if (hostname === 'api.busy.app') {
        assert.equal(init.headers.Authorization, 'Bearer test-token');
        if (pathname.endsWith('/version')) return Response.json({ api_semver: '27.16.0' });
        if (pathname.endsWith('/status/device')) return Response.json({ serial_number: deviceSerial });
        if (pathname.endsWith('/wifi/status')) return Response.json({ state: 'connected', ip_config: { address } });
        assert.fail('unexpected cloud request');
      }
      assert.equal(hostname, address);
      assert.equal(init.headers?.Authorization, undefined);
      assert.equal(init.redirect, 'error');
      calls.push({ path: pathname + search, init });
      const reply = localReplies.shift();
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : Response.json(reply);
    },
    wait: async () => { assert.ok(++waits < 10, 'unexpected local install retry'); },
    onRetry: () => {}
  });
  return { result, calls };
}

test('without a cloud queue the verified local bar receives the bundled app and no token', async () => {
  const { result, calls } = simulateStableFirmware([
    { serial_number: deviceSerial }, { apps: [] },
    { result: 'OK', staged: target, install_key: 42 }, { result: 'OK' },
    { apps: [target] }
  ]);
  assert.equal(await result, 'installed');
  assert.deepEqual(calls.map(({ path }) => path), [
    '/api/status/device', '/api/apps/list', '/api/apps/stage',
    '/api/apps/install?install_key=42', '/api/apps/list'
  ]);
  const stage = calls[2].init;
  assert.equal(stage.method, 'POST');
  assert.equal(stage.headers['Content-Type'], 'application/octet-stream');
  assert.deepEqual([...stage.body.subarray(0, 2)], [0x1f, 0x8b]);
});

test('local fallback stops before staging when the device is unverified or protected', async () => {
  const changed = simulateStableFirmware([{ serial_number: '222222222222222222222222' }]);
  await assert.rejects(changed.result, /identity does not match/);
  assert.equal(changed.calls.length, 1);
  const password = simulateStableFirmware([new Response(null, { status: 401 })]);
  await assert.rejects(password.result, /HTTP 401.*USB/);
  assert.equal(password.calls.length, 1);
  const external = simulateStableFirmware([], '203.0.113.42');
  await assert.rejects(external.result, /local network/);
  assert.equal(external.calls.length, 0);
  const existing = simulateStableFirmware([{ serial_number: deviceSerial }, { apps: [target] }]);
  assert.equal(await existing.result, 'installed');
  assert.equal(existing.calls.length, 2);
});

test('Wi-Fi upgrades old versions and reconciles an install reply lost after commit', async () => {
  const { result, calls } = simulateStableFirmware([
    { serial_number: deviceSerial }, { apps: [previous] },
    { result: 'OK', staged: target, installed: previous, install_key: 9 },
    new Response('{'), // Install succeeded but the JSON response was truncated.
    { serial_number: deviceSerial }, { apps: [target] }
  ]);
  assert.equal(await result, 'installed');
  assert.deepEqual(calls.map(({ path }) => path), [
    '/api/status/device', '/api/apps/list', '/api/apps/stage', '/api/apps/install?install_key=9',
    '/api/status/device', '/api/apps/list'
  ]);
});

test('Wi-Fi respects newer concurrent installs and rejects an archive of the wrong version', async () => {
  const newer = { id: appId, version: '1.10.0' };
  const concurrent = simulateStableFirmware([
    { serial_number: deviceSerial }, { apps: [previous] },
    { result: 'OK', staged: target, installed: newer, install_key: 2 }, { apps: [newer] }
  ]);
  assert.equal(await concurrent.result, 'installed');
  assert.ok(!concurrent.calls.some(({ path }) => path.includes('/apps/install')));
  const stale = simulateStableFirmware([
    { serial_number: deviceSerial }, { apps: [previous] },
    { result: 'OK', staged: previous, installed: previous, install_key: 2 }
  ]);
  await assert.rejects(stale.result, /did not stage/);
  assert.ok(!stale.calls.some(({ path }) => path.includes('/apps/install')));
});

test('cloud waits for an earlier queued version and reconciles a lost upgrade response', async () => {
  const pendingOld = { app_id: appId, operation: { type: 'install', version: previous.version } };
  const pendingNew = { app_id: appId, operation: { type: 'install', version: targetVersion } };
  const { result, calls } = simulate([
    { result: [pendingOld] }, { apps: [] },
    { result: [] }, { apps: [previous] }, new Error('lost queue response'),
    { result: [pendingNew] }, { apps: [previous] },
    { result: [] }, { apps: [target] }
  ]);
  assert.equal(await result, 'installed');
  assert.equal(calls.filter(({ body }) => body).length, 1);
});

test('an unrecognized installed version is preserved and reported', async () => {
  const unknown = simulate([{ result: [] }, { apps: [{ id: appId, version: 'local-build' }] }]);
  await assert.rejects(unknown.result, /Cannot verify the installed Home Clock version/);
  assert.ok(unknown.calls.every(({ body }) => !body));
});
