import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { loadConfig } from './config.js';
import { ShiftStore } from './database.js';
import { HttpError, badRequest } from './errors.js';
import { ReceiptPrinter } from './printer.js';
import { TimeClockService, parseBoundedInteger } from './service.js';

const JSON_LIMIT_BYTES = 16 * 1_024;

export function createApplication(options = {}) {
  const config = options.config || loadConfig();
  const store = options.store || new ShiftStore(config.databasePath);
  const printer = options.printer || new ReceiptPrinter(config.printer);
  const service = options.service || new TimeClockService({
    store,
    userName: config.userName,
    timeZone: config.timeZone,
    clock: options.clock
  });

  const server = http.createServer((request, response) => {
    routeRequest({ request, response, config, store, printer, service }).catch((error) => {
      handleError(response, error);
    });
  });

  return {
    server,
    config,
    store,
    printer,
    service,
    close() {
      store.close();
    }
  };
}

async function routeRequest(context) {
  const { request, response, store, printer, service, config } = context;
  const url = new URL(request.url, 'http://localhost');

  if (request.method === 'OPTIONS') {
    response.writeHead(204, commonHeaders());
    response.end();
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/health') {
    sendJson(response, 200, {
      ok: true,
      database: store.checkHealth() ? 'ready' : 'unavailable',
      printer: printer.status()
    });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/status') {
    sendJson(response, 200, { ...service.status(), printer: printer.status() });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/clock-in') {
    await readJson(request);
    const result = service.clockIn();
    const printResult = await safePrinterCall(() => printer.clockIn(receiptInput(result, service)));
    sendJson(response, 201, { ...result, printer: printResult });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/clock-out') {
    const body = await readJson(request);
    let clockOutAt;
    if (Object.hasOwn(body, 'clockOutAt')) clockOutAt = body.clockOutAt;
    else if (Object.hasOwn(body, 'endedAt')) clockOutAt = body.endedAt;

    const result = service.clockOut(clockOutAt, body.expectedShiftId);
    const printResult = await safePrinterCall(() => printer.clockOut(receiptInput(result, service)));
    sendJson(response, 200, { ...result, printer: printResult });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/history') {
    const limit = parseBoundedInteger(url.searchParams.get('limit'), 50, {
      minimum: 1,
      maximum: 500,
      fieldName: 'limit'
    });
    sendJson(response, 200, service.history(limit));
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/stats') {
    const days = parseBoundedInteger(url.searchParams.get('days'), 30, {
      minimum: 1,
      maximum: 3_660,
      fieldName: 'days'
    });
    sendJson(response, 200, service.statistics(days));
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/printer/status') {
    sendJson(response, 200, printer.status());
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/printer/preview') {
    const type = url.searchParams.get('type') || 'test';
    if (!['clock-in', 'clock-out', 'test'].includes(type)) {
      throw badRequest('INVALID_RECEIPT_TYPE', 'type must be clock-in, clock-out, or test.');
    }
    const preview = printer.preview(type, sampleReceiptInput(service));
    response.writeHead(200, {
      ...commonHeaders(),
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': Buffer.byteLength(preview)
    });
    response.end(preview);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/printer/test') {
    await readJson(request);
    const now = service.now();
    const result = await safePrinterCall(() => printer.test({
      userName: service.userName,
      timeZone: service.timeZone,
      now
    }));
    sendJson(response, 200, { printer: result, status: printer.status() });
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    throw new HttpError(404, 'NOT_FOUND', 'API endpoint not found.');
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }
  serveStatic(response, url.pathname, config.staticDirectory, request.method === 'HEAD');
}

function receiptInput(result, service) {
  return {
    userName: service.userName,
    timeZone: service.timeZone,
    shift: result.shift,
    today: result.status.today,
    recordedAt: result.recordedAt,
    adjusted: result.adjusted
  };
}

function sampleReceiptInput(service) {
  const now = service.now();
  const clockedIn = now - 52 * 60 * 1_000;
  return {
    userName: service.userName,
    timeZone: service.timeZone,
    now,
    recordedAt: new Date(now).toISOString(),
    adjusted: true,
    shift: {
      id: 42,
      clockedInAt: new Date(clockedIn).toISOString(),
      clockedOutAt: new Date(now - 7 * 60 * 1_000).toISOString(),
      durationSeconds: 45 * 60
    },
    today: { totalSeconds: 91 * 60 }
  };
}

async function safePrinterCall(callback) {
  try {
    return await callback();
  } catch (error) {
    return {
      attempted: true,
      ok: false,
      status: 'error',
      message: `The shift was saved, but receipt printing failed: ${error.message}`
    };
  }
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > JSON_LIMIT_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'JSON request body is too large.');
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value === null || Array.isArray(value) || typeof value !== 'object') {
      throw new Error('not an object');
    }
    return value;
  } catch {
    throw badRequest('INVALID_JSON', 'Request body must be a valid JSON object.');
  }
}

function serveStatic(response, rawPathname, staticDirectory, headOnly) {
  let pathname;
  try {
    pathname = decodeURIComponent(rawPathname);
  } catch {
    throw badRequest('INVALID_PATH', 'The URL path is not valid.');
  }

  const root = path.resolve(staticDirectory);
  const requestedPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(root, requestedPath);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    throw new HttpError(404, 'NOT_FOUND', 'File not found.');
  }

  let stats;
  try {
    stats = fs.statSync(filePath);
    if (stats.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      stats = fs.statSync(filePath);
    }
  } catch {
    // Client-side routes fall back to the app shell; asset-looking paths remain true 404s.
    if (!path.extname(requestedPath)) {
      filePath = path.join(root, 'index.html');
      try {
        stats = fs.statSync(filePath);
      } catch {
        throw new HttpError(404, 'NOT_FOUND', 'Web app not found.');
      }
    } else {
      throw new HttpError(404, 'NOT_FOUND', 'File not found.');
    }
  }

  response.writeHead(200, {
    ...commonHeaders(),
    'Content-Type': contentType(filePath),
    'Content-Length': stats.size,
    'Cache-Control': filePath.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600'
  });
  if (headOnly) response.end();
  else fs.createReadStream(filePath).pipe(response);
}

function contentType(filePath) {
  return {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.webp': 'image/webp'
  }[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function sendJson(response, statusCode, body) {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, {
    ...commonHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store'
  });
  response.end(payload);
}

function commonHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer'
  };
}

function handleError(response, error) {
  if (response.headersSent) {
    response.destroy(error);
    return;
  }
  const knownError = error instanceof HttpError;
  const statusCode = knownError ? error.statusCode : 500;
  if (!knownError) console.error(error);
  sendJson(response, statusCode, {
    error: {
      code: knownError ? error.code : 'INTERNAL_ERROR',
      message: knownError ? error.message : 'Something went wrong.',
      ...(knownError && error.details ? { details: error.details } : {})
    }
  });
}
