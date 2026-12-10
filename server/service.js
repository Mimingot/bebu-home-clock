import { badRequest, conflict } from './errors.js';
import { aggregateDaily, summarizeDays } from './reporting.js';
import {
  addCalendarDays,
  asIso,
  dateKeyAt,
  parseInstant,
  startOfZonedDate
} from './time.js';

export class TimeClockService {
  constructor({ store, userName, timeZone, clock = () => Date.now() }) {
    this.store = store;
    this.userName = userName;
    this.timeZone = timeZone;
    this.clock = clock;
  }

  status() {
    return this.statusAt(this.now());
  }

  statusAt(nowTimestamp) {
    const active = this.store.activeShift(this.userName);
    const todayDate = dateKeyAt(nowTimestamp, this.timeZone);
    const shifts = this.shiftsForDates(todayDate, todayDate, nowTimestamp);
    const [today] = aggregateDaily(shifts, todayDate, todayDate, nowTimestamp, this.timeZone);

    return {
      user: { name: this.userName },
      now: asIso(nowTimestamp),
      timeZone: this.timeZone,
      activeShift: active ? presentShift(active, nowTimestamp) : null,
      today
    };
  }

  clockIn() {
    const recordedTimestamp = this.now();
    const shift = this.store.clockIn(this.userName, asIso(recordedTimestamp));
    return {
      shift: presentShift(shift, recordedTimestamp),
      status: this.statusAt(recordedTimestamp),
      recordedAt: asIso(recordedTimestamp)
    };
  }

  clockOut(requestedClockOutAt, expectedShiftId) {
    const recordedTimestamp = this.now();
    const active = this.store.activeShift(this.userName);
    if (!active) throw conflict('NOT_CLOCKED_IN', `${this.userName} is not clocked in.`);
    if (expectedShiftId !== undefined && expectedShiftId !== active.id) {
      throw conflict('SHIFT_CHANGED', 'The active shift has changed. Refresh before clocking out.');
    }

    const effectiveTimestamp = requestedClockOutAt === undefined
      ? recordedTimestamp
      : parseInstant(requestedClockOutAt, 'clockOutAt');
    const startedTimestamp = Date.parse(active.startedAt);

    if (effectiveTimestamp < startedTimestamp) {
      throw badRequest(
        'CLOCK_OUT_BEFORE_CLOCK_IN',
        'clockOutAt cannot be before the current shift started.',
        { clockedInAt: active.startedAt }
      );
    }
    if (effectiveTimestamp > recordedTimestamp) {
      throw badRequest(
        'CLOCK_OUT_IN_FUTURE',
        'clockOutAt cannot be in the future.',
        { now: asIso(recordedTimestamp) }
      );
    }

    const shift = this.store.clockOut(
      this.userName,
      active.id,
      asIso(effectiveTimestamp),
      asIso(recordedTimestamp)
    );
    return {
      shift: presentShift(shift, recordedTimestamp),
      status: this.statusAt(recordedTimestamp),
      recordedAt: asIso(recordedTimestamp),
      adjusted: requestedClockOutAt !== undefined && effectiveTimestamp !== recordedTimestamp
    };
  }

  history(limit = 50) {
    const nowTimestamp = this.now();
    const shifts = this.store.recentShifts(this.userName, limit).map((shift) => presentShift(shift, nowTimestamp));
    return {
      user: { name: this.userName },
      now: asIso(nowTimestamp),
      timeZone: this.timeZone,
      shifts
    };
  }

  statistics(numberOfDays = 30) {
    const nowTimestamp = this.now();
    const toDate = dateKeyAt(nowTimestamp, this.timeZone);
    const fromDate = addCalendarDays(toDate, -(numberOfDays - 1));
    const shifts = this.shiftsForDates(fromDate, toDate, nowTimestamp);
    const days = aggregateDaily(shifts, fromDate, toDate, nowTimestamp, this.timeZone);

    return {
      user: { name: this.userName },
      now: asIso(nowTimestamp),
      timeZone: this.timeZone,
      range: { from: fromDate, to: toDate, days: numberOfDays },
      summary: summarizeDays(days, shifts.length),
      days
    };
  }

  shiftsForDates(fromDate, toDate, nowTimestamp) {
    const rangeStart = startOfZonedDate(fromDate, this.timeZone);
    const rangeEnd = startOfZonedDate(addCalendarDays(toDate, 1), this.timeZone);
    return this.store.overlappingShifts(
      this.userName,
      asIso(rangeStart),
      asIso(Math.min(rangeEnd, Math.max(nowTimestamp, rangeStart)))
    );
  }

  now() {
    const value = this.clock();
    const timestamp = value instanceof Date ? value.getTime() : Number(value);
    if (!Number.isFinite(timestamp)) throw new Error('The application clock returned an invalid time.');
    return timestamp;
  }
}

export function presentShift(shift, nowTimestamp) {
  const endTimestamp = shift.endedAt ? Date.parse(shift.endedAt) : nowTimestamp;
  return {
    id: shift.id,
    userName: shift.userName,
    clockedInAt: shift.startedAt,
    clockedOutAt: shift.endedAt,
    durationSeconds: Math.max(0, Math.floor((endTimestamp - Date.parse(shift.startedAt)) / 1_000)),
    isActive: shift.endedAt === null,
    adjusted: shift.endedAt !== null && shift.endedAt !== shift.updatedAt,
    recordedAt: shift.updatedAt
  };
}

export function parseBoundedInteger(value, fallback, { minimum, maximum, fieldName }) {
  if (value === null || value === undefined || value === '') return fallback;
  if (!/^\d+$/.test(String(value))) {
    throw badRequest('INVALID_QUERY', `${fieldName} must be an integer between ${minimum} and ${maximum}.`);
  }
  const parsed = Number.parseInt(value, 10);
  if (parsed < minimum || parsed > maximum) {
    throw badRequest('INVALID_QUERY', `${fieldName} must be an integer between ${minimum} and ${maximum}.`);
  }
  return parsed;
}
