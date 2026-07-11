import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';

import { createApplication } from '../server/app.js';
import { ShiftStore } from '../server/database.js';
import { ReceiptPrinter, sendToPrinter } from '../server/printer.js';
import { buildMascotRaster } from '../server/mascot.js';
import { buildTestReceipt, encodeCp1252, encodeRasterGraphics } from '../server/receipts.js';
import { TimeClockService } from '../server/service.js';

const STATIC_DIRECTORY = new URL('../public', import.meta.url).pathname;

function fixture(initialTime = '2026-07-11T10:00:00.000Z') {
  let now = Date.parse(initialTime);
  const store = new ShiftStore(':memory:');
  const service = new TimeClockService({
    store,
    userName: 'Bebu',
    timeZone: 'Europe/Zurich',
    clock: () => now
  });
  return {
    store,
    service,
    setNow(value) {
      now = Date.parse(value);
    }
  };
}

test('a missing database directory and SQLite file are created automatically', (t) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'bebu-home-clock-'));
  const databasePath = path.join(temporaryDirectory, 'nested', 'timeclock.sqlite');
  t.after(() => fs.rmSync(temporaryDirectory, { recursive: true, force: true }));

  const store = new ShiftStore(databasePath);
  try {
    assert.equal(fs.existsSync(databasePath), true);
    assert.equal(store.checkHealth(), true);
  } finally {
    store.close();
  }
});

test('home-screen metadata and icon assets are served with install-friendly values', async (t) => {
  const config = {
    port: 0,
    databasePath: ':memory:',
    staticDirectory: STATIC_DIRECTORY,
    userName: 'Bebu',
    timeZone: 'Europe/Zurich',
    printer: { enabled: false, host: '192.168.0.16', port: 9100, timeoutMs: 100, columns: 48 }
  };
  const application = createApplication({ config });
  t.after(() => application.close());

  const page = await dispatch(application.server, { url: '/' });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /<meta name="theme-color" content="#34735a" \/>/);
  assert.match(page.body, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  assert.match(page.body, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/);

  const manifestResponse = await dispatch(application.server, { url: '/manifest.webmanifest' });
  assert.equal(manifestResponse.statusCode, 200);
  assert.equal(manifestResponse.headers['Content-Type'], 'application/manifest+json; charset=utf-8');

  const manifest = JSON.parse(manifestResponse.body);
  assert.equal(manifest.short_name, 'Bebu Clock');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#34735a');
  assert.equal(manifest.background_color, '#f7f2e7');
  assert.deepEqual(
    manifest.icons.map(({ sizes, purpose }) => ({ sizes, purpose })),
    [
      { sizes: '192x192', purpose: 'any' },
      { sizes: '512x512', purpose: 'any' },
      { sizes: '192x192', purpose: 'maskable' },
      { sizes: '512x512', purpose: 'maskable' }
    ]
  );
  for (const icon of manifest.icons) {
    assert.equal(fs.existsSync(path.join(STATIC_DIRECTORY, icon.src.replace(/^\//, ''))), true);
  }

  const favicon = await dispatch(application.server, { url: '/favicon.svg' });
  assert.equal(favicon.headers['Content-Type'], 'image/svg+xml');
  const legacyFavicon = await dispatch(application.server, { url: '/favicon.ico' });
  assert.equal(legacyFavicon.headers['Content-Type'], 'image/x-icon');
});

test('only one active shift is allowed and status includes its live duration', () => {
  const { store, service, setNow } = fixture();
  try {
    const started = service.clockIn();
    assert.equal(started.shift.isActive, true);
    assert.throws(() => service.clockIn(), (error) => error.code === 'ALREADY_CLOCKED_IN');

    setNow('2026-07-11T10:42:09.000Z');
    const status = service.status();
    assert.equal(status.activeShift.durationSeconds, 42 * 60 + 9);
    assert.equal(status.today.activeSeconds, 42 * 60 + 9);
    assert.equal(status.today.totalSeconds, 42 * 60 + 9);
  } finally {
    store.close();
  }
});

test('retroactive clock-out is validated and recorded without losing the action', () => {
  const { store, service, setNow } = fixture();
  try {
    service.clockIn();
    setNow('2026-07-11T12:00:00.000Z');

    assert.throws(
      () => service.clockOut('2026-07-11T09:59:59.000Z'),
      (error) => error.code === 'CLOCK_OUT_BEFORE_CLOCK_IN'
    );
    assert.throws(
      () => service.clockOut('2026-07-11T12:00:01.000Z'),
      (error) => error.code === 'CLOCK_OUT_IN_FUTURE'
    );
    assert.throws(
      () => service.clockOut('2026-07-11T11:15'),
      (error) => error.code === 'INVALID_TIMESTAMP'
    );
    assert.ok(service.status().activeShift, 'invalid attempts must leave the shift active');

    const result = service.clockOut('2026-07-11T11:15:00.000Z');
    assert.equal(result.adjusted, true);
    assert.equal(result.shift.adjusted, true);
    assert.equal(result.shift.durationSeconds, 75 * 60);
    assert.equal(result.shift.clockedOutAt, '2026-07-11T11:15:00.000Z');
    assert.equal(result.recordedAt, '2026-07-11T12:00:00.000Z');
    assert.equal(result.status.activeShift, null);
    assert.equal(service.history(1).shifts[0].adjusted, true);
  } finally {
    store.close();
  }
});

test('a live shift crossing Zurich midnight is split between calendar days', () => {
  const { store, service, setNow } = fixture('2026-07-10T21:30:00.000Z'); // 23:30 in Zurich
  try {
    service.clockIn();
    setNow('2026-07-11T00:30:00.000Z'); // 02:30 in Zurich
    const statistics = service.statistics(2);

    assert.deepEqual(
      statistics.days.map(({ date, totalSeconds, activeSeconds }) => ({ date, totalSeconds, activeSeconds })),
      [
        { date: '2026-07-10', totalSeconds: 30 * 60, activeSeconds: 30 * 60 },
        { date: '2026-07-11', totalSeconds: 150 * 60, activeSeconds: 150 * 60 }
      ]
    );
    assert.equal(statistics.summary.totalSeconds, 3 * 60 * 60);
    assert.equal(service.status().today.totalSeconds, 150 * 60);
  } finally {
    store.close();
  }
});

test('printer failure is reported separately after a successful clock action', async (t) => {
  const printer = {
    status: () => ({ enabled: true, connection: 'offline' }),
    clockIn: async () => {
      throw new Error('simulated LAN outage');
    }
  };
  const config = {
    port: 0,
    databasePath: ':memory:',
    staticDirectory: STATIC_DIRECTORY,
    userName: 'Bebu',
    timeZone: 'Europe/Zurich',
    printer: { enabled: false, host: '192.168.0.16', port: 9100, timeoutMs: 100, columns: 48 }
  };
  const application = createApplication({ config, printer, clock: () => Date.parse('2026-07-11T10:00:00Z') });
  t.after(() => application.close());

  const response = await dispatch(application.server, {
    url: '/api/clock-in',
    method: 'POST',
    body: '{}'
  });
  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 201);
  assert.equal(body.shift.isActive, true);
  assert.equal(body.printer.ok, false);
  assert.match(body.printer.message, /simulated LAN outage/);

  const statusResponse = await dispatch(application.server, { url: '/api/status' });
  const status = JSON.parse(statusResponse.body);
  assert.equal(status.activeShift.id, body.shift.id, 'clock-in must remain persisted');
});

test('disabled test printing is explicit and ESC/POS receipt ends with partial cut', async () => {
  const printer = new ReceiptPrinter({
    enabled: false,
    host: '192.168.0.16',
    port: 9100,
    timeoutMs: 100,
    columns: 48
  });
  const result = await printer.test({ userName: 'Bebu', timeZone: 'Europe/Zurich', now: Date.now() });
  assert.deepEqual(
    { attempted: result.attempted, ok: result.ok, status: result.status },
    { attempted: false, ok: false, status: 'disabled' }
  );

  const receipt = buildTestReceipt({
    userName: 'Bebu',
    timeZone: 'Europe/Zurich',
    now: Date.parse('2026-07-11T10:00:00Z'),
    columns: 48
  });
  assert.deepEqual([...receipt.buffer.subarray(-4)], [0x1d, 0x56, 0x42, 0x00]);
  assert.notEqual(receipt.buffer.indexOf(Buffer.from([0x1b, 0x74, 0x10])), -1);
  assert.notEqual(receipt.buffer.indexOf(Buffer.from([0x1b, 0x4d, 0x00])), -1);
  assert.notEqual(
    receipt.buffer.indexOf(Buffer.from([0x1d, 0x28, 0x4c, 0x04, 0x00, 0x30, 0x31, 0x32, 0x32])),
    -1,
    'receipt selects the 180dpi graphics reference density'
  );
  assert.equal(encodeCp1252('\u20ac')[0], 0x80);
  assert.equal(encodeCp1252('\u001b')[0], 0x3f, 'control bytes cannot inject ESC/POS commands');
  assert.match(receipt.text, /123456789012345678901234567890123456789012345678/);

  const sanitized = buildTestReceipt({
    userName: 'Be\u001bbu\ud83d\ude42',
    timeZone: 'Europe/Zurich',
    now: Date.parse('2026-07-11T10:00:00Z'),
    columns: 48
  });
  assert.match(sanitized.text, /Hello Be bu\? - printer ready/);
});

test('mascot is encoded as a sparse 192 by 128 Epson graphics raster', () => {
  const mascot = buildMascotRaster();
  assert.equal(mascot.width, 192);
  assert.equal(mascot.height, 128);
  assert.equal(mascot.bytesPerRow, 24);
  assert.equal(mascot.data.length, 3_072);

  const blackPixels = mascot.data.reduce((total, byte) => total + popcount(byte), 0);
  assert.ok(blackPixels > 800, 'mascot should have enough ink to remain legible');
  assert.ok(blackPixels < mascot.width * mascot.height * 0.2, 'mascot should remain thermally sparse');

  const command = encodeRasterGraphics(mascot);
  assert.deepEqual(
    [...command.subarray(0, 15)],
    [0x1d, 0x28, 0x4c, 0x0a, 0x0c, 0x30, 0x70, 0x30, 0x01, 0x01, 0x31, 0xc0, 0x00, 0x80, 0x00]
  );
  assert.deepEqual(
    [...command.subarray(-7)],
    [0x1d, 0x28, 0x4c, 0x02, 0x00, 0x30, 0x32]
  );
});

test('printer submission resolves on write completion without waiting for peer close', async () => {
  class HalfOpenSocket extends EventEmitter {
    setTimeout(value, callback) {
      this.timeout = value;
      this.timeoutCallback = callback;
    }

    end(buffer, callback) {
      this.buffer = buffer;
      queueMicrotask(callback);
    }

    destroy(error) {
      this.destroyed = true;
      if (error) this.emit('error', error);
    }
  }

  const socket = new HalfOpenSocket();
  const submission = sendToPrinter(
    Buffer.from('receipt'),
    { host: '192.168.0.16', port: 9100, timeoutMs: 3_000 },
    () => {
      queueMicrotask(() => socket.emit('connect'));
      return socket;
    }
  );

  await submission;
  assert.equal(socket.buffer.toString(), 'receipt');
  assert.equal(socket.destroyed, true);
  assert.equal(socket.timeout, 0);
});

function dispatch(server, { url, method = 'GET', body = '' }) {
  return new Promise((resolve, reject) => {
    const request = Readable.from(body ? [Buffer.from(body)] : []);
    request.url = url;
    request.method = method;
    request.headers = body ? { 'content-type': 'application/json' } : {};

    const responseChunks = [];
    const response = new Writable({
      write(chunk, _encoding, callback) {
        responseChunks.push(Buffer.from(chunk));
        callback();
      },
      final(callback) {
        resolve({
          statusCode: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(responseChunks).toString('utf8')
        });
        callback();
      }
    });
    response.headersSent = false;
    response.writeHead = function writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      this.headers = headers;
      this.headersSent = true;
    };
    response.on('error', reject);

    server.emit('request', request, response);
  });
}

function popcount(value) {
  let count = 0;
  for (let byte = value; byte > 0; byte >>>= 1) count += byte & 1;
  return count;
}
