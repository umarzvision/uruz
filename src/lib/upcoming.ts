import type { Shoot } from '../types/domain';
import { dushanbeToEpochMs, getDushanbeParts } from './time';

/** Статусы, при которых на съёмку ещё нужно выезжать. */
const ATTEND_STATUSES: Shoot['status'][] = ['confirmed', 'today', 'postponed'];

/** Съёмка принята, и на неё ещё нужно ехать (не черновик, не отменена и не отснята). */
export function isAttendStatus(status: Shoot['status']): boolean {
  return ATTEND_STATUSES.includes(status);
}

/** Когда съёмка считается закончившейся (мс). Без времени — конец дня. */
export function shootEndMs(shoot: Shoot): number {
  if (!shoot.date) return Infinity;
  if (/^\d{2}:\d{2}$/.test(shoot.time_end)) return dushanbeToEpochMs(shoot.date, shoot.time_end);
  if (/^\d{2}:\d{2}$/.test(shoot.time_start)) return dushanbeToEpochMs(shoot.date, shoot.time_start) + 2 * 3600_000;
  return dushanbeToEpochMs(shoot.date, '23:59');
}

/** Съёмка принята и ещё не закончилась (с запасом 30 минут) — на неё нужно выезжать. */
export function isActualShoot(shoot: Shoot, now: Date = new Date()): boolean {
  if (shoot.deleted_at || !shoot.date) return false;
  if (!isAttendStatus(shoot.status)) return false;
  if (shootEndMs(shoot) + 30 * 60_000 <= now.getTime()) return false;
  return shoot.date >= getDushanbeParts(now).dateStr;
}

/** Человек участвует в съёмке: оператор, автор или в съёмочной группе. */
export function isAssignedTo(shoot: Shoot, personId: string | null | undefined): boolean {
  if (!personId) return false;
  return (
    shoot.host_ids.includes(personId) ||
    (shoot.operator_ids ?? []).includes(personId) ||
    shoot.crew.some((c) => c.person_id === personId)
  );
}

/**
 * Актуальные задачи: принятые съёмки, которые ещё не закончились,
 * отсортированные по времени начала. Черновики (непринятые заявки), отменённые, отснятые и сданные не входят.
 */
export function getActualShoots(shoots: Shoot[], now: Date = new Date()): Shoot[] {
  return shoots
    .filter((s) => isActualShoot(s, now))
    .sort(
      (a, b) =>
        dushanbeToEpochMs(a.date!, a.time_start || '09:00') - dushanbeToEpochMs(b.date!, b.time_start || '09:00')
    );
}
