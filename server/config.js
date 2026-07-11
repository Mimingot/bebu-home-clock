import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));

function integerFromEnvironment(value, fallback, { minimum, maximum }) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`Expected an integer between ${minimum} and ${maximum}, received "${value}".`);
  }
  return parsed;
}

function booleanFromEnvironment(value, fallback) {
  if (value === undefined || value === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value.toLowerCase())) return true;
  if (['0', 'false', 'no', 'off'].includes(value.toLowerCase())) return false;
  throw new Error(`Expected a boolean value, received "${value}".`);
}

function assertTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format(new Date());
  } catch {
    throw new Error(`APP_TIMEZONE is not a valid IANA time zone: "${timeZone}".`);
  }
  return timeZone;
}

export function loadConfig(environment = process.env) {
  const isTest = environment.NODE_ENV === 'test';

  return {
    port: integerFromEnvironment(environment.PORT, 3000, { minimum: 1, maximum: 65_535 }),
    databasePath: environment.DB_PATH || path.resolve(serverDirectory, '../data/timeclock.sqlite'),
    staticDirectory: environment.STATIC_DIR || path.resolve(serverDirectory, '../public'),
    userName: environment.USER_NAME || 'Bebu',
    timeZone: assertTimeZone(environment.APP_TIMEZONE || 'Europe/Zurich'),
    printer: {
      enabled: booleanFromEnvironment(environment.PRINTER_ENABLED, !isTest && environment.NODE_ENV === 'production'),
      host: environment.PRINTER_HOST || '192.168.0.16',
      port: integerFromEnvironment(environment.PRINTER_PORT, 9100, { minimum: 1, maximum: 65_535 }),
      timeoutMs: integerFromEnvironment(environment.PRINTER_TIMEOUT_MS, 3_000, {
        minimum: 2_000,
        maximum: 5_000
      }),
      columns: integerFromEnvironment(environment.RECEIPT_COLUMNS || environment.PRINTER_COLUMNS, 48, {
        minimum: 32,
        maximum: 48
      })
    }
  };
}
