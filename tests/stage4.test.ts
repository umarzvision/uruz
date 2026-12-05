import { describe, expect, it, vi } from 'vitest';
import { computeTeamWorkload } from '../src/lib/analytics';
import { detectAllConflicts, findDraftConflicts } from '../src/lib/conflicts';
import { buildShootsCsv } from '../src/lib/exportImport';
import { parseShootSummary } from '../src/lib/parser';
import { createSeedData } from '../src/lib/storage';
import { getDushanbeParts } from '../src/lib/time';

// Неделя считается Пн–Вс: в воскресенье «завтра» — уже следующая неделя, и тесты нагрузки падали бы
// по выходным. Поэтому «сегодня» в этих тестах — всегда среда.
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-12-09T10:00:00+05:00'));

const SEED = createSeedData();
const TODAY = getDushanbeParts().dateStr;
const REF_NOW = new Date(`${TODAY}T10:00:00+05:00`);

describe('3 роли, Автор и Оператор', () => {
  it('парсер распознаёт явные поля Автор и Оператор и сопоставляет со справочником', () => {
    const input = `Формат: Дежурный по городу
Заказчик: ЗетМобайл
Тема: Новый тариф
Автор: Субхон Джалилов
Оператор: Фарход Каримов
Адрес: Рудаки 40
Дата: 10.12.2026
Время: 14:00`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: SEED });
    expect(res.hosts).toEqual(['Субхон Джалилов']);
    expect(res.hostIds).toEqual([SEED.people[0].id]);
    expect(res.operators).toEqual(['Фарход Каримов']);
    expect(res.operatorIds).toEqual([SEED.people[1].id]);
  });

  it('парсер также понимает таджикские синонимы Наворбардор и Муаллиф', () => {
    const input = `Муаллиф: Мадина Саидова
Наворбардор: Фарход Каримов
Сана: 11.12.2026
Соат: 11:00`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: SEED });
    expect(res.hosts).toEqual(['Мадина Саидова']);
    expect(res.operators).toEqual(['Фарход Каримов']);
    expect(res.operatorIds).toEqual([SEED.people[1].id]);
  });

  it('обнаруживает конфликт расписания, если занят один и тот же Оператор', () => {
    const opId = SEED.people[1].id; // Фарход Каримов
    const s1 = { ...SEED.shoots[0], id: 'op1', date: '2026-12-12', time_start: '10:00', time_end: '11:30', host_ids: [], operator_ids: [opId] };
    const s2 = { ...SEED.shoots[1], id: 'op2', date: '2026-12-12', time_start: '11:00', time_end: '12:30', host_ids: [], operator_ids: [opId] };
    const conflicts = detectAllConflicts([s1, s2], SEED.people, 45);
    expect(conflicts.get('op1')?.[0]?.personName).toBe('Фарход Каримов');
    expect(conflicts.get('op1')?.[0]?.kind).toBe('overlap');

    const draft = parseShootSummary('Оператор: Фарход Каримов\nДата: 12.12.2026\nВремя: 11:45', {
      referenceNow: REF_NOW,
      dictionaries: SEED,
    });
    const draftConflicts = findDraftConflicts(draft, draft.hosts, draft.operators, [s1], SEED.people, 45);
    expect(draftConflicts.length).toBe(1);
    expect(draftConflicts[0].kind).toBe('tight_travel');
  });

  it('учитывает operator_ids в нагрузке команды и экспортирует Авторы и Операторы в CSV', () => {
    const workload = computeTeamWorkload(SEED.shoots, SEED.people, 'week', REF_NOW);
    const farkhod = workload.find((w) => w.person.full_name === 'Фарход Каримов');
    expect(farkhod).toBeDefined();
    expect(farkhod!.shootCount).toBeGreaterThanOrEqual(2);

    const csv = buildShootsCsv(SEED.shoots, SEED);
    expect(csv).toContain('Авторы;Операторы');
    expect(csv).toContain('Фарход Каримов');
  });
});
