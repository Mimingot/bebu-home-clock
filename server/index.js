import { createApplication } from './app.js';

const application = createApplication();

application.server.listen(application.config.port, '0.0.0.0', () => {
  console.log(`Bebu's Home Clock is ready on http://0.0.0.0:${application.config.port}`);
  console.log(
    application.config.printer.enabled
      ? `Receipts will print to ${application.config.printer.host}:${application.config.printer.port}.`
      : 'Receipt printing is disabled. Set PRINTER_ENABLED=true to enable it.'
  );
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    application.server.close(() => {
      application.close();
      process.exit(0);
    });
  });
}
