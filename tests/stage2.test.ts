import { describe, expect, it } from 'vitest';
import { detectAllConflicts, findDraftConflicts } from '../src/lib/conflicts';
import { filterShoots } from '../src/lib/filters';
import { parseShootSummary } from '../src/lib/parser';
import { buildFullCalendarIcs } from '../src/lib/shootFormatters';
import { createSeedData } from '../src/lib/storage';
import { getDushanbeParts } from '../src/lib/time';

const SEED = createSeedData();
const REF_NOW = new Date(`${getDushanbeParts().dateStr}T10:00:00+05:00`);

describe('Этап 2: конфликты, фильтры и .ics', () => {
  it('обнаруживает пересечение времени у одного ведущего', () => {
    const s1 = { ...SEED.shoots[0], id: 's1', date: '2026-12-05', time_start: '14:00', time_end: '15:30', host_ids: [SEED.people[0].id] };
    const s2 = { ...SEED.shoots[1], id: 's2', date: '2026-12-05', time_start: '15:00', time_end: '16:30', host_ids: [SEED.people[0].id] };
    const map = detectAllConflicts([s1, s2], SEED.people, 45);
    expect(map.get('s1')?.[0]?.kind).toBe('overlap');
    expect(map.get('s2')?.[0]?.personName).toBe('Субхон Джалилов');
  });

  it('предупреждает, если перерыв на дорогу меньше порога (45 мин)', () => {
    const s1 = { ...SEED.shoots[0], id: 's1', date: '2026-12-06', time_start: '10:00', time_end: '11:00', host_ids: [SEED.people[0].id] };
    const s2 = { ...SEED.shoots[1], id: 's2', date: '2026-12-06', time_start: '11:30', time_end: '12:30', host_ids: [SEED.people[0].id] };
    const tight = detectAllConflicts([s1, s2], SEED.people, 45);
    expect(tight.get('s1')?.[0]?.kind).toBe('tight_travel');
    expect(tight.get('s1')?.[0]?.gapMinutes).toBe(30);

    const relaxed = detectAllConflicts([s1, s2], SEED.people, 20);
    expect(relaxed.size).toBe(0);
  });

  it('игнорирует отменённые съёмки при проверке конфликтов', () => {
    const s1 = { ...SEED.shoots[0], id: 's1', date: '2026-12-07', time_start: '14:00', host_ids: [SEED.people[0].id] };
    const s2 = { ...SEED.shoots[1], id: 's2', date: '2026-12-07', time_start: '14:00', status: 'cancelled' as const, host_ids: [SEED.people[0].id] };
    const map = detectAllConflicts([s1, s2], SEED.people, 45);
    expect(map.size).toBe(0);
  });

  it('проверяет черновик на конфликты перед сохранением', () => {
    const existing = [{ ...SEED.shoots[0], date: '2026-12-10', time_start: '14:00', time_end: '15:30', host_ids: [SEED.people[0].id] }];
    const draft = parseShootSummary(
      'Ведущий: Субхон Джалилов\nДата: 10.12.2026\nВремя: 14:30',
      { referenceNow: REF_NOW, dictionaries: SEED }
    );
    const conflicts = findDraftConflicts(draft, draft.hosts, draft.operators, existing, SEED.people, 45);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].kind).toBe('overlap');
  });

  it('ищет по естественному запросу "съёмки Субхона на неделе"', () => {
    const conflicts = detectAllConflicts(SEED.shoots, SEED.people, 45);
    const found = filterShoots(
      SEED.shoots,
      { query: 'съёмки Субхона на неделе' },
      SEED,
      conflicts,
      SEED.profiles[0],
      REF_NOW
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((s) => s.host_ids.includes(SEED.people[0].id))).toBe(true);
  });

  it('генерирует полный .ics-календарь с напоминаниями VALARM', () => {
    const ics = buildFullCalendarIcs(SEED.shoots, SEED);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('X-WR-TIMEZONE:Asia/Dushanbe');
    expect(ics).toContain('TRIGGER:-PT2H');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).toContain('END:VCALENDAR');
  });
});
