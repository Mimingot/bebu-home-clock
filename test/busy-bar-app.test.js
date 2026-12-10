import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';

import { createApplication } from '../server/app.js';
import { loadConfig } from '../server/config.js';

test('the installable BUSY Bar app starts and ends a shift on the LAN clock', async (t) => {
  let now = Date.parse('2026-07-11T10:00:00Z');
  const app = createApplication({
    config: loadConfig({ DB_PATH: ':memory:', PRINTER_ENABLED: 'false' }),
    clock: () => now
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.close();
  });
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  app.service.clockIn();
  now += 20 * 60_000;
  app.service.clockOut();
  const archive = await fetch(origin + '/busy-bar/home-clock.tgz');
  assert.equal(archive.status, 200);
  const script = execFileSync('tar', ['-xzOf', '-', 'app.mimingot.home_clock/scripts/main.js'], {
    input: Buffer.from(await archive.arrayBuffer()), encoding: 'utf8'
  });

  const timers = new Map();
  const commands = [];
  let screen;
  let press;
  let dropReply = false;
  async function deviceFetch(url, options) {
    if (url === 'http://localhost/api/display/draw') {
      const { application_name, elements } = JSON.parse(options.body);
      assert.equal(application_name, 'app.mimingot.home_clock');
      screen = Object.fromEntries(elements.map(({ id, text }) => [id, text]));
      return Response.json({ success: true });
    }
    assert.equal(new URL(url).origin, 'http://192.168.0.12:14324');
    const path = new URL(url).pathname;
    const response = await fetch(origin + path, options);
    if (options.method === 'POST') {
      commands.push(path);
      if (dropReply) {
        await response.text();
        throw new Error('Device lost the response after the server saved the shift');
      }
    }
    return response;
  }
  vm.runInNewContext(script, {
    fetch: deviceFetch,
    Date: class extends Date { static now() { return now; } },
    setInterval(callback, ms) { timers.set(ms, callback); return ms; },
    clearInterval(id) { timers.delete(id); },
    setTimeout,
    console: { error() {} },
    listen(name, callback) {
      assert.equal(name, 'input');
      press = callback;
      return () => { press = undefined; };
    }
  });

  async function waitForScreen(predicate) {
    for (let attempt = 0; attempt < 100; attempt++) {
      await timers.get(1000)();
      if (predicate(screen)) return;
      await delay(10);
    }
    assert.fail('Unexpected BUSY Bar screen: ' + JSON.stringify(screen));
  }
  await waitForScreen((frame) => frame?.state === 'Clocked out' && frame.today === 'TODAY 00:20');
  press({ key: 'start', action: 'press' });
  press({ key: 'start', action: 'release' });
  assert.deepEqual(commands, []);
  press({ key: 'start', action: 'short' });
  press({ key: 'start', action: 'short' });
  await waitForScreen((frame) => frame?.state === 'Clocked in');
  now += 65 * 60_000;
  timers.get(5000)();
  await waitForScreen((frame) => frame?.shift === 'SHIFT 01:05' && frame.today === 'TODAY 01:25');

  dropReply = true;
  press({ key: 'start', action: 'short' });
  await waitForScreen((frame) => frame?.state === 'Clocked out' && frame.today === 'TODAY 01:25');
  assert.deepEqual(commands, ['/api/clock-in', '/api/clock-out']);
  const [shift] = app.service.history().shifts;
  assert.equal(shift.isActive, false);
  assert.equal(shift.durationSeconds, 3900);

  const next = app.service.clockIn();
  const stale = await fetch(origin + '/api/clock-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedShiftId: shift.id })
  });
  assert.equal(stale.status, 409);
  assert.equal(app.service.status().activeShift.id, next.shift.id);
  press({ key: 'back', action: 'short' });
  assert.equal(timers.size, 0);
});
