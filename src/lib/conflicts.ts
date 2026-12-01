import type { ParsedShootDraft, PersonEntity, Shoot, ShootConflict } from '../types/domain';
import { normalizeEntityKey } from './storage';
import { dushanbeToEpochMs } from './time';

const DEFAULT_DURATION_MIN = 90;
const IGNORED_STATUSES = new Set(['cancelled', 'postponed', 'delivered']);

function getIntervalMinutes(date: string, timeStart: string, timeEnd: string): [number, number] | null {
  if (!date) return null;
  const startMs = dushanbeToEpochMs(date, timeStart || '09:00');
  const startMin = Math.floor(startMs / 60_000);
  if (timeEnd && /^\d{2}:\d{2}$/.test(timeEnd)) {
    const endMs = dushanbeToEpochMs(date, timeEnd);
    const endMin = Math.floor(endMs / 60_000);
    if (endMin > startMin) return [startMin, endMin];
  }
  return [startMin, startMin + DEFAULT_DURATION_MIN];
}

function getShootPeopleKeys(shoot: Shoot, people: PersonEntity[]): Array<{ id: string; name: string }> {
  const result = new Map<string, string>();
  for (const hid of shoot.host_ids) {
    const p = people.find((x) => x.id === hid);
    result.set(hid, p?.full_name ?? 'Автор');
  }
  for (const oid of shoot.operator_ids ?? []) {
    const p = people.find((x) => x.id === oid);
    result.set(oid, p?.full_name ?? 'Оператор');
  }
  for (const c of shoot.crew) {
    if (c.person_id) {
      const p = people.find((x) => x.id === c.person_id);
      result.set(c.person_id, p?.full_name ?? c.name);
    } else if (c.name.trim()) {
      const key = `name:${normalizeEntityKey(c.name)}`;
      result.set(key, c.name.trim());
    }
  }
  return Array.from(result.entries()).map(([id, name]) => ({ id, name }));
}

function compareIntervals(
  a: [number, number],
  b: [number, number],
  thresholdMinutes: number
): { kind: 'overlap' | 'tight_travel'; gapMinutes: number } | null {
  const overlapStart = Math.max(a[0], b[0]);
  const overlapEnd = Math.min(a[1], b[1]);
  if (overlapStart < overlapEnd) {
    return { kind: 'overlap', gapMinutes: overlapStart - overlapEnd };
  }
  const gap = a[1] <= b[0] ? b[0] - a[1] : a[0] - b[1];
  if (gap < thresholdMinutes) {
    return { kind: 'tight_travel', gapMinutes: gap };
  }
  return null;
}

/**
 * Detects overlapping shoots or insufficient travel buffers for any host or crew member.
 */
export function detectAllConflicts(
  shoots: Shoot[],
  people: PersonEntity[],
  thresholdMinutes = 45
): Map<string, ShootConflict[]> {
  const byShoot = new Map<string, ShootConflict[]>();
  const active = shoots.filter((s) => !s.deleted_at && !IGNORED_STATUSES.has(s.status) && s.date);

  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    const intA = getIntervalMinutes(a.date!, a.time_start, a.time_end);
    if (!intA) continue;
    const peopleA = getShootPeopleKeys(a, people);
    if (peopleA.length === 0) continue;

    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      if (b.date !== a.date) continue;
      const intB = getIntervalMinutes(b.date!, b.time_start, b.time_end);
      if (!intB) continue;

      const cmp = compareIntervals(intA, intB, thresholdMinutes);
      if (!cmp) continue;

      const peopleB = getShootPeopleKeys(b, people);
      for (const pa of peopleA) {
        if (peopleB.some((pb) => pb.id === pa.id)) {
          const listA = byShoot.get(a.id) ?? [];
          listA.push({
            shootAId: a.id,
            shootBId: b.id,
            otherShoot: b,
            personId: pa.id,
            personName: pa.name,
            kind: cmp.kind,
            gapMinutes: cmp.gapMinutes,
          });
          byShoot.set(a.id, listA);

          const listB = byShoot.get(b.id) ?? [];
          listB.push({
            shootAId: b.id,
            shootBId: a.id,
            otherShoot: a,
            personId: pa.id,
            personName: pa.name,
            kind: cmp.kind,
            gapMinutes: cmp.gapMinutes,
          });
          byShoot.set(b.id, listB);
        }
      }
    }
  }

  return byShoot;
}

/**
 * Checks a draft being reviewed against existing shoots before saving.
 */
export function findDraftConflicts(
  draft: ParsedShootDraft,
  hostsOverride: string[],
  operatorsOverride: string[],
  existingShoots: Shoot[],
  people: PersonEntity[],
  thresholdMinutes = 45
): ShootConflict[] {
  if (!draft.date) return [];
  const intDraft = getIntervalMinutes(draft.date, draft.timeStart, draft.timeEnd);
  if (!intDraft) return [];

  const draftPeopleKeys = new Map<string, string>();
  for (const name of [...hostsOverride, ...operatorsOverride]) {
    const clean = name.trim();
    if (!clean) continue;
    const key = normalizeEntityKey(clean);
    const match = people.find((p) => normalizeEntityKey(p.full_name) === key);
    if (match) draftPeopleKeys.set(match.id, match.full_name);
    else draftPeopleKeys.set(`name:${key}`, clean);
  }
  for (const c of draft.crew) {
    if (c.person_id) draftPeopleKeys.set(c.person_id, c.name);
    else if (c.name.trim()) draftPeopleKeys.set(`name:${normalizeEntityKey(c.name)}`, c.name.trim());
  }

  if (draftPeopleKeys.size === 0) return [];

  const conflicts: ShootConflict[] = [];
  for (const s of existingShoots) {
    if (s.deleted_at || IGNORED_STATUSES.has(s.status) || s.date !== draft.date) continue;
    const intS = getIntervalMinutes(s.date, s.time_start, s.time_end);
    if (!intS) continue;
    const cmp = compareIntervals(intDraft, intS, thresholdMinutes);
    if (!cmp) continue;

    const peopleS = getShootPeopleKeys(s, people);
    for (const [id, name] of draftPeopleKeys.entries()) {
      const matchS = peopleS.find(
        (ps) => ps.id === id || normalizeEntityKey(ps.name) === normalizeEntityKey(name)
      );
      if (matchS) {
        conflicts.push({
          shootAId: 'draft',
          shootBId: s.id,
          otherShoot: s,
          personId: id,
          personName: name,
          kind: cmp.kind,
          gapMinutes: cmp.gapMinutes,
        });
      }
    }
  }
  return conflicts;
}
