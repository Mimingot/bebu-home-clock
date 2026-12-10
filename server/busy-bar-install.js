import { readFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const DEVICE_API = 'https://api.busy.app/busybar/';
const APP_ID = 'app.mimingot.home_clock';
const PACKAGE_URL = 'http://192.168.0.12:14324/busy-bar/home-clock.tgz';

const NO_QUEUE = Symbol('unsupported app queue');
const USB_INSTALL = 'Connect the bar over USB and install the bundled app with busy-cli app install.';

function requestSignal(signal) {
  const timeout = AbortSignal.timeout(12_000);
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}

function isPrivateAddress(address) {
  if (typeof address !== 'string' || !isIPv4(address)) return false;
  const [a, b] = address.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

async function installOverWifi(cloudRequest, fetch, signal) {
  const device = await cloudRequest('status/device');
  const wifi = await cloudRequest('wifi/status');
  const serial = device?.serial_number;
  const address = wifi?.ip_config?.address;
  if (typeof serial !== 'string' || !/^[0-9a-f]{24}$/i.test(serial) || /^(0+|f+)$/i.test(serial) ||
      wifi?.state !== 'connected' || !isPrivateAddress(address)) {
    throw new Error(`Could not identify the BUSY Bar on the local network. ${USB_INSTALL}`);
  }

  async function localRequest(path, init = {}) {
    let response;
    try {
      response = await fetch(`http://${address}/api/${path}`, {
        ...init, redirect: 'error', signal: requestSignal(signal)
      });
      if (response.ok) return await response.json();
    } catch {
      signal?.throwIfAborted();
    }
    const reason = response ? `HTTP ${response.status}` : 'connection failed';
    throw new Error(`BUSY Bar local Wi-Fi API ${path.split('?')[0]}: ${reason}. ${USB_INSTALL}`);
  }

  const local = await localRequest('status/device');
  if (typeof local?.serial_number !== 'string' || local.serial_number.toLowerCase() !== serial.toLowerCase()) {
    throw new Error(`The local device identity does not match the BUSY Bar token. ${USB_INSTALL}`);
  }
  async function isInstalled() {
    const list = await localRequest('apps/list');
    if (!Array.isArray(list?.apps)) throw new Error(`Invalid local BUSY Bar app list. ${USB_INSTALL}`);
    return list.apps.some((app) => app.id === APP_ID);
  }

  if (!await isInstalled()) {
    const archive = await readFile(new URL('../public/busy-bar/home-clock.tgz', import.meta.url));
    const stage = await localRequest('apps/stage', {
      method: 'POST', body: archive, headers: { 'Content-Type': 'application/octet-stream' }
    });
    if (stage?.staged?.id !== APP_ID || !Number.isSafeInteger(stage.install_key)) {
      throw new Error(`BUSY Bar did not stage the Home Clock package. ${USB_INSTALL}`);
    }
    // The stage response can detect an install that finished after our list request.
    if (!stage.installed) {
      await localRequest(`apps/install?install_key=${stage.install_key}`, { method: 'POST' });
    }
    if (!await isInstalled()) throw new Error(`BUSY Bar did not list Home Clock after installation. ${USB_INSTALL}`);
  }
  return 'installed';
}

class TemporaryDeviceError extends Error {}

// Keep device-token authentication confined to the fixed BUSY cloud origin.
export async function ensureBusyBarInstalled({
  token,
  signal,
  packageUrl = PACKAGE_URL,
  fetch = globalThis.fetch,
  wait = delay,
  onRetry = console.warn
}) {
  if (!token) return 'disabled';

  async function request(path, body) {
    let response;
    let data;
    try {
      response = await fetch(DEVICE_API + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body && { 'Content-Type': 'application/json' })
        },
        redirect: 'error',
        signal: requestSignal(signal),
        ...(body && { body: JSON.stringify(body) })
      });
      if (response.ok) data = await response.json();
    } catch {
      signal?.throwIfAborted();
      throw new TemporaryDeviceError('Could not read the BUSY Bar cloud response.');
    }
    if (!response.ok) {
      if (!body && path === 'apps/queue' && [404, 405].includes(response.status)) return NO_QUEUE;
      const message = `BUSY Bar ${path} returned HTTP ${response.status}.`;
      if ([408, 423, 429].includes(response.status) || response.status >= 500) {
        throw new TemporaryDeviceError(message);
      }
      throw new Error(message);
    }
    return data;
  }

  let awaitingInstallation = false;
  let retryDelay = 2_000;
  let apiVersion;
  for (;;) {
    signal?.throwIfAborted();
    try {
      // API 27 firmware exposes its app installer only on USB and Wi-Fi.
      apiVersion ??= (await request('version'))?.api_semver;
      if (Number.parseInt(apiVersion, 10) <= 27) return await installOverWifi(request, fetch, signal);
      const queue = await request('apps/queue');
      if (queue === NO_QUEUE) return await installOverWifi(request, fetch, signal);
      if (!Array.isArray(queue?.result)) throw new Error('Invalid BUSY Bar app queue.');
      const pending = queue.result.find((item) => item.app_id === APP_ID);
      if (pending?.operation?.type === 'remove') return 'pending-removal';

      const list = await request('apps/list');
      if (!Array.isArray(list?.apps)) throw new Error('Invalid BUSY Bar installed app list.');
      if (list.apps.some((app) => app.id === APP_ID)) return 'installed';

      if (!pending) {
        if (awaitingInstallation) {
          throw new Error('BUSY Bar finished the install queue without installing Home Clock. Check that the bar can download the package from the clock server and supports the app firmware API.');
        }
        const operation = { type: 'install', url: packageUrl };
        const response = await request('apps/queue', {
          operations: [{ app_id: APP_ID, operation }]
        });
        const result = response?.result?.[0];
        if (result?.error === 'queue_full' || result?.error === 'timeout') {
          throw new TemporaryDeviceError('The BUSY Bar install queue is busy.');
        }
        if (result?.app_id !== APP_ID || result.operation?.type !== 'install' || !Number.isInteger(result.item_id)) {
          throw new Error('BUSY Bar did not accept the Home Clock installation.');
        }
      }
      awaitingInstallation = true;
      retryDelay = 2_000;
    } catch (error) {
      if (!(error instanceof TemporaryDeviceError)) throw error;
      if (retryDelay === 2_000) onRetry(`${error.message} Retrying the Home Clock installation check.`);
      retryDelay = Math.min(60_000, retryDelay * 2);
    }
    await wait(retryDelay, undefined, { signal });
  }
}
