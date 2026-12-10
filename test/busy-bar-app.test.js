import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';

import { createApplication } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const appId = 'app.mimingot.home_clock';

async function setup(t) {
  let now = Date.parse('2026-07-11T08:00:00Z');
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
  const archive = await fetch(origin + '/busy-bar/home-clock.tgz');
  assert.equal(archive.status, 200);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const extract = (path) => execFileSync('tar', ['-xzOf', '-', appId + '/' + path], { input: bytes });
  const script = extract('scripts/main.js').toString();
  const saved = new Map();
  const commands = [];
  const fixture = {
    app, origin, commands, extract, dropNextReply: false,
    advance(seconds) { now += seconds * 1000; },
    launch() {
      const timers = new Map();
      const draws = [];
      const elements = {};
      let press;
      async function deviceFetch(url, options) {
        if (url === 'http://localhost/api/display/draw') {
          const draw = JSON.parse(options.body);
          assert.equal(draw.application_name, appId);
          for (const element of draw.elements) elements[element.id] = element;
          draws.push(draw.elements);
          return Response.json({ success: true });
        }
        assert.equal(new URL(url).origin, 'http://192.168.0.12:14324');
        const path = new URL(url).pathname;
        const response = await fetch(origin + path, options);
        if (options.method === 'POST') {
          commands.push(path);
          if (fixture.dropNextReply) {
            fixture.dropNextReply = false;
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
        localStorage: {
          getItem: (key) => saved.get(key) ?? null,
          setItem: (key, value) => saved.set(key, value)
        },
        console: { error() {} },
        listen(name, callback) {
          assert.equal(name, 'input');
          press = callback;
          return () => { press = undefined; };
        }
      });
      return {
        elements, draws, timers,
        input(key, action) { press({ key, action }); },
        turn(delta) {
          press({ key: 'encoder', action: delta > 0 ? 'clockwise' : 'counterclockwise', delta });
        },
        async until(check) {
          for (let attempt = 0; attempt < 100; attempt++) {
            await timers.get(1000)();
            if (check(elements)) return;
            await delay(10);
          }
          assert.fail('Unexpected BUSY Bar screen: ' + JSON.stringify(elements));
        }
      };
    }
  };
  return fixture;
}

function scene(theme, state) {
  return (elements) => elements.scene?.path === 'animations/' + theme + '-' + state + '.anim';
}

// Read the silhouettes of the first line of XPM2 text. Comparing glyphs across
// times checks the actual front pixels without prescribing a font or palette.
function timerGlyphs(data) {
  const [signature, header, ...lines] = data.split('\n');
  assert.equal(signature, '! XPM2');
  const [width, height, colors, charsPerPixel] = header.split(' ').map(Number);
  assert.equal(charsPerPixel, 1);
  const background = lines.slice(0, colors).find(color => /\snone$/i.test(color))[0];
  const rows = lines.slice(colors, colors + height);
  const firstLine = rows.slice(0, rows.findIndex(row => [...row].every(pixel => pixel === background)));
  const glyphs = [];
  let glyph = '';
  for (let x = 0; x <= width; x++) {
    const column = firstLine.map(row => row[x] && row[x] !== background ? '1' : '0').join('');
    if (column.includes('1')) glyph += column + '/';
    else if (glyph) { glyphs.push(glyph); glyph = ''; }
  }
  return glyphs;
}

test('all nine scenes are packaged as multi-frame BUSY Bar animations', async (t) => {
  const { extract } = await setup(t);
  for (const theme of ['clock', 'ember', 'garden']) {
    for (const state of ['idle', 'total', 'active']) {
      const bytes = extract('animations/' + theme + '-' + state + '.anim');
      assert.equal(bytes.toString('ascii', 0, 8), 'bicycle1');
      // Dimensions, FPS and frame count in the device's packed AnimFileHeader.
      assert.equal(bytes[9], state === 'idle' ? 72 : 24);
      assert.equal(bytes[10], 16);
      assert.ok(bytes[16] > 0 && bytes.readUInt32LE(30) > 1);
    }
  }
});

test('the packaged clock cycles all animated themes and remembers the final wheel selection', async (t) => {
  const clock = await setup(t);
  let bar = clock.launch();
  await bar.until(scene('clock', 'idle'));
  for (const [delta, expected] of [[1, 'ember'], [1, 'garden'], [1, 'clock'], [-1, 'garden']]) {
    bar.turn(delta);
    await bar.until(scene(expected, 'idle'));
  }
  // Three consecutive events arrive before a display reply can be processed.
  bar.turn(-1);
  bar.turn(-1);
  bar.turn(1);
  await bar.until(scene('ember', 'idle'));
  bar.turn(2);
  await bar.until(scene('clock', 'idle'));
  bar.turn(-2);
  await bar.until(scene('ember', 'idle'));
  bar.input('back', 'short');
  assert.equal(bar.timers.size, 0);
  bar = clock.launch();
  await bar.until(scene('ember', 'idle'));
  assert.deepEqual(clock.commands, []);
  assert.equal(clock.app.service.history().shifts.length, 0);
  bar.input('back', 'short');
});

test('the packaged BUSY Bar updates the session timer through an hour and records both button presses', async (t) => {
  const clock = await setup(t);
  clock.app.service.clockIn();
  clock.advance(20 * 60);
  clock.app.service.clockOut();
  const bar = clock.launch();
  await bar.until(elements => scene('clock', 'total')(elements) && /0:20/.test(elements.total?.text));

  bar.input('start', 'press');
  bar.input('start', 'release');
  assert.deepEqual(clock.commands, []);
  bar.input('start', 'short');
  bar.input('start', 'short');
  await bar.until(scene('clock', 'active'));
  bar.turn(1);
  await bar.until(scene('ember', 'active'));
  const afterThemeChange = bar.draws.length;
  assert.equal(bar.elements.scene.loop, true);
  const initial = timerGlyphs(bar.elements.digits.data);
  const [zero, , colon] = initial;
  assert.deepEqual(initial, [zero, zero, colon, zero, zero]);
  clock.advance(1);
  await bar.until(({ session }) => session?.text.includes('00:01'));
  const one = timerGlyphs(bar.elements.digits.data).at(-1);
  assert.notEqual(one, zero);
  clock.advance(3598);
  await bar.until(({ session }) => session?.text.includes('59:59'));
  clock.advance(1);
  await bar.until(({ session }) => /1:00:00/.test(session?.text));
  assert.match(bar.elements.total.text, /1:20/);
  assert.deepEqual(timerGlyphs(bar.elements.digits.data), [one, colon, zero, zero, colon, zero, zero]);
  assert.ok(bar.draws.slice(afterThemeChange).every(draw => !draw.some(e => e.type === 'animation')),
    'redrawing the timer must let the current animation keep playing');
  assert.equal(clock.commands.length, 1);

  clock.dropNextReply = true;
  bar.input('start', 'short');
  await bar.until(scene('ember', 'total'));
  assert.match(bar.elements.total.text, /1:20/);
  assert.deepEqual(clock.commands, ['/api/clock-in', '/api/clock-out']);
  const [shift] = clock.app.service.history().shifts;
  assert.equal(shift.isActive, false);
  assert.equal(shift.durationSeconds, 3600);

  const webClockIn = await fetch(clock.origin + '/api/clock-in', { method: 'POST' });
  assert.equal(webClockIn.status, 201);
  const next = await webClockIn.json();
  bar.timers.get(5000)();
  await bar.until(scene('ember', 'active'));
  const stale = await fetch(clock.origin + '/api/clock-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedShiftId: shift.id })
  });
  assert.equal(stale.status, 409);
  assert.equal(clock.app.service.status().activeShift.id, next.shift.id);
  bar.input('back', 'short');
  assert.equal(bar.timers.size, 0);
  assert.equal(clock.app.service.status().activeShift.id, next.shift.id);
});
