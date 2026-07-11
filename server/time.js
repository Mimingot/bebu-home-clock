import { badRequest } from './errors.js';

const dateFormatters = new Map();

function dateFormatter(timeZone) {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter;
}

export function dateKeyAt(instant, timeZone) {
  const parts = Object.fromEntries(
    dateFormatter(timeZone)
      .formatToParts(new Date(instant))
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function addCalendarDays(dateKey, numberOfDays) {
  const { year, month, day } = parseDateKey(dateKey);
  const date = new Date(Date.UTC(year, month - 1, day + numberOfDays));
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0'))
    .join('-');
}

export function listDateKeys(fromDate, toDate) {
  const dates = [];
  for (let date = fromDate; date <= toDate; date = addCalendarDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

export function startOfZonedDate(dateKey, timeZone) {
  const { year, month, day } = parseDateKey(dateKey);
  const desiredAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  let candidate = desiredAsUtc;

  // Iterating the offset resolves both ordinary offsets and daylight-saving boundaries.
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const parts = zonedDateTimeParts(candidate, timeZone);
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour === 24 ? 0 : parts.hour,
      parts.minute,
      parts.second
    );
    const nextCandidate = candidate + (desiredAsUtc - representedAsUtc);
    if (nextCandidate === candidate) break;
    candidate = nextCandidate;
  }

  return candidate;
}

export function parseInstant(value, fieldName = 'timestamp') {
  const explicitIsoInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
  if (typeof value !== 'string' || !explicitIsoInstant.test(value)) {
    throw badRequest('INVALID_TIMESTAMP', `${fieldName} must be an ISO 8601 timestamp.`);
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw badRequest('INVALID_TIMESTAMP', `${fieldName} must be an ISO 8601 timestamp.`);
  }
  return timestamp;
}

export function asIso(timestamp) {
  return new Date(timestamp).toISOString();
}

export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes > 0) return `${minutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
  return `${remainingSeconds}s`;
}

export function formatReceiptInstant(timestamp, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(new Date(timestamp));
}

function parseDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new Error(`Invalid calendar date: ${dateKey}`);
  const [, rawYear, rawMonth, rawDay] = match;
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() + 1 !== month ||
    candidate.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${dateKey}`);
  }
  return { year, month, day };
}

function zonedDateTimeParts(timestamp, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
      .formatToParts(new Date(timestamp))
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)])
  );
  return parts;
}
