import { createApplication } from './app.js';
import { ensureBusyBarInstalled } from './busy-bar-install.js';

const application = createApplication();
const shutdown = new AbortController();

application.server.listen(application.config.port, '0.0.0.0', () => {
  console.log(`Bebu's Home Clock is ready on http://0.0.0.0:${application.config.port}`);
  console.log(
    application.config.printer.enabled
      ? `Receipts will print to ${application.config.printer.host}:${application.config.printer.port}.`
      : 'Receipt printing is disabled. Set PRINTER_ENABLED=true to enable it.'
  );
  const token = process.env.BUSY_BAR_API_TOKEN?.trim();
  if (token) {
    ensureBusyBarInstalled({ token, signal: shutdown.signal })
      .then((result) => {
        if (!shutdown.signal.aborted) console.log(`BUSY Bar app: ${result}`);
      })
      .catch((error) => {
        if (!shutdown.signal.aborted) console.warn('BUSY Bar installation:', error.message);
      });
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    shutdown.abort();
    application.server.close(() => {
      application.close();
      process.exit(0);
    });
  });
}
