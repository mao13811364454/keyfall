import { CHECKIN_DISPLAY_DAYS, type CheckInCell } from '../contracts';

export function formatLocalDate(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return [y, m, d].join('-');
}

export function localDayOffset(date: string, offset: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const local = new Date(2000, 0, 1, 12);
  local.setFullYear(year!, month! - 1, day! + offset);
  return formatLocalDate(local);
}

export function getRecentCheckIns(checkInDates: readonly string[], todayDate: string,
  days = CHECKIN_DISPLAY_DAYS): CheckInCell[] {
  const done = new Set(checkInDates);
  return Array.from({ length: days }, (_, i) => {
    const date = localDayOffset(todayDate, i + 1 - days);
    return { date, done: done.has(date), isToday: date === todayDate };
  });
}
