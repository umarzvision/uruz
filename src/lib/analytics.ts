import type { ClientEntity, FormatEntity, PersonEntity, Shoot } from '../types/domain';
import { addDaysToDateStr, DUSHANBE_TZ, dushanbeToEpochMs, getDushanbeParts, getWeekBounds } from './time';

export interface MonthlyStat {
  monthKey: string; // YYYY-MM
  label: string;
  total: number;
  delivered: number;
}

export interface CategoryStat {
  id: string;
  name: string;
  color?: string;
  count: number;
  sharePct: number;
}

export interface PersonWorkload {
  person: PersonEntity;
  shootCount: number;
  busyDates: string[];
  freeDays: string[];
}

export interface EditingDeadlineItem {
  shoot: Shoot;
  effectiveDeadline: string | null;
  isOverdue: boolean;
  daysLeft: number | null;
}

export function computeMonthlyStats(shoots: Shoot[], now: Date = new Date()): MonthlyStat[] {
  const parts = getDushanbeParts(now);
  const months: string[] = [];
  let y = parts.year;
  let m = parts.month;
  for (let i = 0; i < 6; i++) {
    months.unshift(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }

  return months.map((monthKey) => {
    const inMonth = shoots.filter(
      (s) => !s.deleted_at && s.status !== 'cancelled' && s.date?.startsWith(monthKey)
    );
    const label = new Intl.DateTimeFormat('ru-RU', {
      timeZone: DUSHANBE_TZ,
      month: 'short',
    }).format(new Date(dushanbeToEpochMs(`${monthKey}-15`, '12:00')));
    return {
      monthKey,
      label: label.replace('.', ''),
      total: inMonth.length,
      delivered: inMonth.filter((s) => s.status === 'delivered').length,
    };
  });
}

export function computeBreakdownByFormat(shoots: Shoot[], formats: FormatEntity[]): CategoryStat[] {
  const active = shoots.filter((s) => !s.deleted_at && s.status !== 'cancelled');
  const total = active.length || 1;
  const counts = new Map<string, number>();
  for (const s of active) {
    const key = s.format_id ?? '__none__';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([id, count]) => {
      const fmt = formats.find((f) => f.id === id);
      return {
        id,
        name: fmt?.name ?? 'Без формата',
        color: fmt?.color ?? '#94A3B8',
        count,
        sharePct: Math.round((count / total) * 100),
      };
    })
    .sort((a, b) => b.count - a.count);
}

export function computeBreakdownByClient(shoots: Shoot[], clients: ClientEntity[]): CategoryStat[] {
  const active = shoots.filter((s) => !s.deleted_at && s.status !== 'cancelled');
  const total = active.length || 1;
  const counts = new Map<string, number>();
  for (const s of active) {
    const key = s.client_id ?? '__none__';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([id, count]) => {
      const cli = clients.find((c) => c.id === id);
      return {
        id,
        name: cli?.name ?? 'Без заказчика',
        count,
        sharePct: Math.round((count / total) * 100),
      };
    })
    .sort((a, b) => b.count - a.count);
}

export function computeTeamWorkload(
  shoots: Shoot[],
  people: PersonEntity[],
  period: 'week' | 'month',
  now: Date = new Date()
): PersonWorkload[] {
  const todayParts = getDushanbeParts(now);
  const week = getWeekBounds(now);
  const monthPrefix = todayParts.dateStr.slice(0, 7);

  // Days in period for "free days" calculation
  const periodDays: string[] = [];
  if (period === 'week') {
    for (let i = 0; i < 7; i++) {
      periodDays.push(addDaysToDateStr(week.start, i));
    }
  } else {
    const daysInMonth = new Date(Date.UTC(todayParts.year, todayParts.month, 0)).getUTCDate();
    for (let d = 1; d <= daysInMonth; d++) {
      periodDays.push(`${monthPrefix}-${String(d).padStart(2, '0')}`);
    }
  }

  const periodShoots = shoots.filter((s) => {
    if (s.deleted_at || s.status === 'cancelled' || !s.date) return false;
    if (period === 'week') return s.date >= week.start && s.date <= week.end;
    return s.date.startsWith(monthPrefix);
  });

  return people
    .map((person) => {
      const mine = periodShoots.filter(
        (s) =>
          s.host_ids.includes(person.id) ||
          (s.operator_ids ?? []).includes(person.id) ||
          s.crew.some((c) => c.person_id === person.id || c.name === person.full_name)
      );
      const busySet = new Set(mine.map((s) => s.date!).filter(Boolean));
      const freeDays = periodDays.filter((d) => !busySet.has(d) && d >= todayParts.dateStr);
      return {
        person,
        shootCount: mine.length,
        busyDates: Array.from(busySet).sort(),
        freeDays,
      };
    })
    .sort((a, b) => b.shootCount - a.shootCount);
}

export function getEditingDeadlines(shoots: Shoot[], now: Date = new Date()): EditingDeadlineItem[] {
  const todayStr = getDushanbeParts(now).dateStr;
  const todayMs = dushanbeToEpochMs(todayStr, '12:00');

  return shoots
    .filter((s) => {
      if (s.deleted_at || s.status === 'cancelled' || s.status === 'delivered') return false;
      return s.status === 'editing' || s.status === 'shot' || Boolean(s.deadline_edit);
    })
    .map((shoot) => {
      const effectiveDeadline = shoot.deadline_edit || null;
      let daysLeft: number | null = null;
      let isOverdue = false;
      if (effectiveDeadline) {
        const dlMs = dushanbeToEpochMs(effectiveDeadline, '12:00');
        daysLeft = Math.round((dlMs - todayMs) / 86_400_000);
        isOverdue = daysLeft < 0;
      }
      return { shoot, effectiveDeadline, isOverdue, daysLeft };
    })
    .sort((a, b) => {
      if (a.effectiveDeadline && !b.effectiveDeadline) return -1;
      if (!a.effectiveDeadline && b.effectiveDeadline) return 1;
      if (a.effectiveDeadline && b.effectiveDeadline) {
        return a.effectiveDeadline.localeCompare(b.effectiveDeadline);
      }
      return (a.shoot.date ?? '').localeCompare(b.shoot.date ?? '');
    });
}
