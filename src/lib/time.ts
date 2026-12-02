export const DUSHANBE_TZ = 'Asia/Dushanbe';

export interface DushanbeParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number;
  minute: number;
  second: number;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  weekday: number; // 0=Sun..6=Sat (1=Mon..5=Fri)
}

const dushanbeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: DUSHANBE_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: DUSHANBE_TZ,
  weekday: 'short',
});

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getDushanbeParts(now: Date = new Date()): DushanbeParts {
  const parts = dushanbeFormatter.formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hourRaw = get('hour');
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = get('minute');
  const second = get('second');
  const wd = weekdayFormatter.format(now);
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    weekday: WEEKDAY_MAP[wd] ?? 0,
  };
}

/**
 * Convert a Dushanbe wall-clock date + time to an exact UTC epoch timestamp (ms).
 * Asia/Dushanbe is permanently UTC+05:00 (no DST).
 */
export function dushanbeToEpochMs(dateStr: string, timeStr: string = '09:00'): number {
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '09:00';
  return Date.parse(`${dateStr}T${safeTime}:00+05:00`);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const ms = dushanbeToEpochMs(dateStr, '12:00') + days * 86_400_000;
  return getDushanbeParts(new Date(ms)).dateStr;
}

export function formatRussianDate(
  dateStr: string | null,
  opts: { withYear?: boolean; withWeekday?: boolean; relative?: boolean } = {}
): string {
  if (!dateStr) return 'Дата не указана';
  const ms = dushanbeToEpochMs(dateStr, '12:00');
  if (Number.isNaN(ms)) return dateStr;
  const date = new Date(ms);
  const today = getDushanbeParts().dateStr;
  const tomorrow = addDaysToDateStr(today, 1);

  const relative = opts.relative !== false && !opts.withYear;
  if (dateStr === today && relative) return 'Сегодня';
  if (dateStr === tomorrow && relative) return 'Завтра';

  const formatOpts: Intl.DateTimeFormatOptions = {
    timeZone: DUSHANBE_TZ,
    day: 'numeric',
    month: 'long',
    ...(opts.withYear ? { year: 'numeric' } : {}),
    ...(opts.withWeekday ? { weekday: 'short' } : {}),
  };
  return new Intl.DateTimeFormat('ru-RU', formatOpts).format(date);
}

export function formatCountdown(dateStr: string | null, timeStr: string, now: Date = new Date()): {
  label: string;
  isLive: boolean;
  isPast: boolean;
  diffMinutes: number;
} {
  if (!dateStr) {
    return { label: 'Без даты', isLive: false, isPast: false, diffMinutes: Infinity };
  }
  const targetMs = dushanbeToEpochMs(dateStr, timeStr || '09:00');
  const diffMs = targetMs - now.getTime();
  const diffMinutes = Math.round(diffMs / 60_000);

  if (diffMinutes < -60) {
    const hoursAgo = Math.floor(Math.abs(diffMinutes) / 60);
    return {
      label: hoursAgo >= 24 ? `Прошла ${Math.floor(hoursAgo / 24)} дн. назад` : `Прошла ${hoursAgo} ч назад`,
      isLive: false,
      isPast: true,
      diffMinutes,
    };
  }
  if (diffMinutes <= 0 && diffMinutes >= -60) {
    return { label: 'Идёт сейчас', isLive: true, isPast: false, diffMinutes };
  }
  if (diffMinutes < 60) {
    return { label: `через ${diffMinutes} мин`, isLive: true, isPast: false, diffMinutes };
  }
  const totalHours = Math.floor(diffMinutes / 60);
  const remMins = diffMinutes % 60;
  if (totalHours < 24) {
    return {
      label: remMins > 0 ? `через ${totalHours} ч ${remMins} мин` : `через ${totalHours} ч`,
      isLive: totalHours <= 3,
      isPast: false,
      diffMinutes,
    };
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return {
    label: days === 1 && remHours > 0 ? `через 1 д ${remHours} ч` : `через ${days} дн.`,
    isLive: false,
    isPast: false,
    diffMinutes,
  };
}

export function getWeekBounds(now: Date = new Date()): { start: string; end: string } {
  const parts = getDushanbeParts(now);
  // Monday as start of week (weekday 0=Sun -> offset 6, else weekday-1)
  const diffToMon = parts.weekday === 0 ? 6 : parts.weekday - 1;
  const start = addDaysToDateStr(parts.dateStr, -diffToMon);
  const end = addDaysToDateStr(start, 6);
  return { start, end };
}

export function getMonthMatrix(year: number, month: number): Array<{ dateStr: string; day: number; inMonth: boolean }> {
  const firstDayStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const firstMs = dushanbeToEpochMs(firstDayStr, '12:00');
  const firstParts = getDushanbeParts(new Date(firstMs));
  const leadingEmpty = firstParts.weekday === 0 ? 6 : firstParts.weekday - 1;

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((leadingEmpty + daysInMonth) / 7) * 7;

  const cells: Array<{ dateStr: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < totalCells; i++) {
    const offset = i - leadingEmpty;
    const dateStr = addDaysToDateStr(firstDayStr, offset);
    const dayNum = Number(dateStr.slice(8, 10));
    const inMonth = offset >= 0 && offset < daysInMonth;
    cells.push({ dateStr, day: dayNum, inMonth });
  }
  return cells;
}

export function formatMonthTitle(year: number, month: number): string {
  const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-15`;
  const formatted = new Intl.DateTimeFormat('ru-RU', {
    timeZone: DUSHANBE_TZ,
    month: 'long',
    year: 'numeric',
  }).format(new Date(dushanbeToEpochMs(dateStr, '12:00')));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}
