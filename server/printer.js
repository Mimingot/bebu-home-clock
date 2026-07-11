import net from 'node:net';

import {
  buildClockInReceipt,
  buildClockOutReceipt,
  buildTestReceipt
} from './receipts.js';

export class ReceiptPrinter {
  constructor(config) {
    this.config = config;
    this.queue = Promise.resolve();
    this.lastResult = null;
    this.lastAttemptAt = null;
  }

  status() {
    const connection = !this.config.enabled
      ? 'disabled'
      : this.lastResult?.ok
        ? 'online'
        : this.lastResult
          ? 'offline'
          : 'configured';
    return {
      enabled: this.config.enabled,
      host: this.config.host,
      port: this.config.port,
      columns: this.config.columns,
      model: 'Epson TM-T20III',
      connection,
      ...(connection === 'online' ? { online: true } : {}),
      ...(['disabled', 'offline'].includes(connection) ? { online: false } : {}),
      ...(connection === 'disabled' ? { message: 'Receipt printing is disabled by configuration.' } : {}),
      ...(connection === 'offline' && this.lastResult?.message ? { message: this.lastResult.message } : {}),
      lastAttemptAt: this.lastAttemptAt,
      lastResult: this.lastResult
    };
  }

  clockIn(input) {
    return this.print(buildClockInReceipt({ ...input, columns: this.config.columns }));
  }

  clockOut(input) {
    return this.print(buildClockOutReceipt({ ...input, columns: this.config.columns }));
  }

  test(input) {
    return this.print(buildTestReceipt({ ...input, columns: this.config.columns }));
  }

  preview(type, input) {
    if (type === 'clock-in') return buildClockInReceipt({ ...input, columns: this.config.columns }).text;
    if (type === 'clock-out') return buildClockOutReceipt({ ...input, columns: this.config.columns }).text;
    return buildTestReceipt({ ...input, columns: this.config.columns }).text;
  }

  async print(receipt) {
    if (!this.config.enabled) {
      const result = {
        attempted: false,
        ok: false,
        online: false,
        status: 'disabled',
        message: 'Receipt printing is disabled by configuration.'
      };
      this.lastResult = result;
      return result;
    }

    const job = this.queue.then(() => sendToPrinter(receipt.buffer, this.config));
    this.queue = job.catch(() => undefined);
    this.lastAttemptAt = new Date().toISOString();
    try {
      await job;
      const result = {
        attempted: true,
        ok: true,
        online: true,
        submitted: true,
        status: 'submitted',
        bytes: receipt.buffer.length
      };
      this.lastResult = result;
      return result;
    } catch (error) {
      const result = {
        attempted: true,
        ok: false,
        online: false,
        status: 'offline',
        message: `Receipt saved, but the printer could not be reached: ${error.message}`
      };
      this.lastResult = result;
      return result;
    }
  }
}

export function sendToPrinter(buffer, { host, port, timeoutMs }, createConnection = net.createConnection) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    let settled = false;

    const settle = (error) => {
      if (settled) return;
      settled = true;
      socket.setTimeout(0);
      if (error) reject(error);
      else resolve();
    };

    socket.setTimeout(timeoutMs, () => {
      socket.destroy(new Error(`connection timed out after ${timeoutMs}ms`));
    });
    socket.once('error', settle);
    socket.once('connect', () => {
      socket.end(buffer, () => {
        settle();
        // Epson may keep its side half-open long after accepting the bytes.
        socket.destroy();
      });
    });
  });
}
