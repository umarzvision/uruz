import type {
  ClientEntity,
  ContactEntity,
  FormatEntity,
  PersonEntity,
  Profile,
  Shoot,
  ShootConflict,
  ShootFilter,
} from '../types/domain';
import { resolveShootEntities } from './shootFormatters';
import { normalizeEntityKey } from './storage';
import { getDushanbeParts, getWeekBounds } from './time';

export function filterShoots(
  shoots: Shoot[],
  filter: ShootFilter,
  dicts: {
    formats: FormatEntity[];
    clients: ClientEntity[];
    people: PersonEntity[];
    contacts: ContactEntity[];
  },
  conflictsByShoot: Map<string, ShootConflict[]>,
  currentProfile: Profile | null,
  now: Date = new Date()
): Shoot[] {
  const todayStr = getDushanbeParts(now).dateStr;
  const week = getWeekBounds(now);
  const monthPrefix = todayStr.slice(0, 7);

  // Support natural-language tokens in query like "на неделе" / "сегодня"
  let q = (filter.query ?? '').trim().toLowerCase();
  let naturalPeriod: ShootFilter['period'] | null = null;
  if (q.includes('на неделе') || q.includes('этой неделе')) {
    naturalPeriod = 'week';
    q = q.replace(/на\s+неделе|этой\s+неделе/g, '').trim();
  } else if (q.includes('сегодня')) {
    naturalPeriod = 'today';
    q = q.replace(/сегодня/g, '').trim();
  }
  q = q.replace(/^съ[её]мки\s+/g, '').trim();
  const qNorm = normalizeEntityKey(q);
  const queryTokens = q
    .split(/\s+/)
    .map((t) => normalizeEntityKey(t))
    .filter((t) => t.length >= 2);

  const activePeriod = naturalPeriod ?? filter.period ?? 'all';

  return shoots.filter((s) => {
    if (s.deleted_at) return false;
    if (filter.status && filter.status !== 'all' && s.status !== filter.status) return false;
    if (filter.priority && filter.priority !== 'all' && s.priority !== filter.priority) return false;
    if (filter.importance && filter.importance !== 'all' && s.importance !== filter.importance) return false;
    if (filter.formatId && filter.formatId !== 'all' && s.format_id !== filter.formatId) return false;
    if (filter.clientId && filter.clientId !== 'all' && s.client_id !== filter.clientId) return false;

    if (filter.personId && filter.personId !== 'all') {
      const hasPerson =
        s.host_ids.includes(filter.personId) ||
        (s.operator_ids ?? []).includes(filter.personId) ||
        s.crew.some((c) => c.person_id === filter.personId);
      if (!hasPerson) return false;
    }

    if (filter.onlyMine) {
      if (!currentProfile?.person_id) return false;
      const mine =
        s.host_ids.includes(currentProfile.person_id) ||
        (s.operator_ids ?? []).includes(currentProfile.person_id) ||
        s.crew.some((c) => c.person_id === currentProfile.person_id);
      if (!mine) return false;
    }

    if (filter.onlyConflicts && !(conflictsByShoot.get(s.id)?.length)) {
      return false;
    }

    if (activePeriod === 'today' && s.date !== todayStr) return false;
    if (activePeriod === 'week' && (!s.date || s.date < week.start || s.date > week.end)) return false;
    if (activePeriod === 'month' && (!s.date || !s.date.startsWith(monthPrefix))) return false;
    if (activePeriod === 'past' && (!s.date || s.date >= todayStr)) return false;

    if (q) {
      const resolved = resolveShootEntities(s, dicts);
      const haystack = [
        s.topic,
        s.language ?? '',
        s.address,
        s.landmark,
        s.notes,
        s.raw_text,
        s.date ?? '',
        s.time_start,
        resolved.format?.name ?? '',
        resolved.client?.name ?? '',
        ...resolved.hosts.map((h) => h.full_name),
        ...resolved.operators.map((o) => o.full_name),
        ...s.crew.map((c) => `${c.role} ${c.name}`),
        resolved.contact?.name ?? '',
        resolved.contact?.phone ?? '',
        resolved.contact?.role ?? '',
      ]
        .join(' ')
        .toLowerCase();

      if (haystack.includes(q)) return true;

      const haystackNorm = normalizeEntityKey(haystack);
      if (qNorm && haystackNorm.includes(qNorm)) return true;

      // Match all query tokens fuzzily (handles inflections like "Субхона" vs "Субхон")
      if (
        queryTokens.length > 0 &&
        queryTokens.every((tok) => {
          const stem = tok.length > 4 ? tok.slice(0, -1) : tok;
          return haystackNorm.includes(stem);
        })
      ) {
        return true;
      }

      return false;
    }

    return true;
  });
}
