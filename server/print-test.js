import { loadConfig } from './config.js';
import { ReceiptPrinter } from './printer.js';

const mode = process.argv[2] || '--preview';
if (!['--preview', '--print'].includes(mode)) {
  console.error('Usage: node server/print-test.js [--preview|--print]');
  process.exit(2);
}

const config = loadConfig();
const printer = new ReceiptPrinter({
  ...config.printer,
  enabled: mode === '--print'
});
const input = { userName: config.userName, timeZone: config.timeZone, now: Date.now() };

if (mode === '--preview') {
  console.log(printer.preview('test', input));
} else {
  console.log(`Sending a cut test receipt to ${config.printer.host}:${config.printer.port}...`);
  const result = await printer.test(input);
  console.log(result.message || `Submitted ${result.bytes} bytes to the printer successfully.`);
  if (!result.ok) process.exitCode = 1;
}
