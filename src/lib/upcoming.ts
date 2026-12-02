import type { Shoot } from '../types/domain';
import { dushanbeToEpochMs, getDushanbeParts } from './time';

/** Статусы, при которых на съёмку ещё нужно выезжать. */
const ATTEND_STATUSES: Shoot['status'][] = ['confirmed', 'today', 'postponed'];

/** Когда съёмка считается закончившейся (мс). Без времени — конец дня. */
export function shootEndMs(shoot: Shoot): number {
  if (!shoot.date) return Infinity;
  if (/^\d{2}:\d{2}$/.test(shoot.time_end)) return dushanbeToEpochMs(shoot.date, shoot.time_end);
  if (/^\d{2}:\d{2}$/.test(shoot.time_start)) return dushanbeToEpochMs(shoot.date, shoot.time_start) + 2 * 3600_000;
  return dushanbeToEpochMs(shoot.date, '23:59');
}

/**
 * Актуальные задачи: принятые съёмки, которые ещё не закончились (с запасом 30 минут),
 * отсортированные по времени начала. Черновики (непринятые заявки), отменённые, отснятые и сданные не входят.
 */
export function getActualShoots(shoots: Shoot[], now: Date = new Date()): Shoot[] {
  const nowMs = now.getTime();
  const todayStr = getDushanbeParts(now).dateStr;
  return shoots
    .filter((s) => {
      if (s.deleted_at || !s.date) return false;
      if (!ATTEND_STATUSES.includes(s.status)) return false;
      if (s.date < todayStr) return false;
      return shootEndMs(s) + 30 * 60_000 > nowMs;
    })
    .sort(
      (a, b) =>
        dushanbeToEpochMs(a.date!, a.time_start || '09:00') - dushanbeToEpochMs(b.date!, b.time_start || '09:00')
    );
}
