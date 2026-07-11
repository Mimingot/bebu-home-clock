import { addCalendarDays, listDateKeys, startOfZonedDate } from './time.js';

export function aggregateDaily(shifts, fromDate, toDate, nowTimestamp, timeZone) {
  return listDateKeys(fromDate, toDate).map((date) => {
    const dayStart = startOfZonedDate(date, timeZone);
    const dayEnd = startOfZonedDate(addCalendarDays(date, 1), timeZone);
    let completedMilliseconds = 0;
    let activeMilliseconds = 0;
    let shiftCount = 0;

    for (const shift of shifts) {
      const shiftStart = Date.parse(shift.startedAt);
      const shiftEnd = shift.endedAt ? Date.parse(shift.endedAt) : nowTimestamp;
      const overlap = Math.max(0, Math.min(shiftEnd, dayEnd) - Math.max(shiftStart, dayStart));
      if (overlap === 0) continue;
      shiftCount += 1;
      if (shift.endedAt) completedMilliseconds += overlap;
      else activeMilliseconds += overlap;
    }

    return {
      date,
      totalSeconds: Math.floor((completedMilliseconds + activeMilliseconds) / 1_000),
      completedSeconds: Math.floor(completedMilliseconds / 1_000),
      activeSeconds: Math.floor(activeMilliseconds / 1_000),
      shiftCount
    };
  });
}

export function summarizeDays(days, uniqueShiftCount) {
  const totalSeconds = days.reduce((sum, day) => sum + day.totalSeconds, 0);
  const completedSeconds = days.reduce((sum, day) => sum + day.completedSeconds, 0);
  const activeSeconds = days.reduce((sum, day) => sum + day.activeSeconds, 0);
  const activeDays = days.filter((day) => day.totalSeconds > 0).length;
  const longestDay = days.reduce(
    (longest, day) => (day.totalSeconds > longest.totalSeconds ? day : longest),
    { date: null, totalSeconds: 0 }
  );

  let bestStreakDays = 0;
  let runningStreak = 0;
  for (const day of days) {
    runningStreak = day.totalSeconds > 0 ? runningStreak + 1 : 0;
    bestStreakDays = Math.max(bestStreakDays, runningStreak);
  }

  let currentStreakDays = 0;
  for (let index = days.length - 1; index >= 0 && days[index].totalSeconds > 0; index -= 1) {
    currentStreakDays += 1;
  }

  return {
    totalSeconds,
    completedSeconds,
    activeSeconds,
    shiftCount: uniqueShiftCount,
    activeDays,
    averagePerActiveDaySeconds: activeDays === 0 ? 0 : Math.floor(totalSeconds / activeDays),
    averagePerCalendarDaySeconds: days.length === 0 ? 0 : Math.floor(totalSeconds / days.length),
    longestDay,
    currentStreakDays,
    bestStreakDays
  };
}
