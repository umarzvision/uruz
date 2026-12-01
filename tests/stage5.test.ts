import { describe, expect, it } from 'vitest';
import { buildShootsCsv } from '../src/lib/exportImport';
import { filterShoots } from '../src/lib/filters';
import { parseShootSummary } from '../src/lib/parser';
import { formatShareSummary, resolveShootEntities } from '../src/lib/shootFormatters';
import { createSeedData } from '../src/lib/storage';
import { detectAllConflicts } from '../src/lib/conflicts';
import { getDushanbeParts } from '../src/lib/time';

const SEED = createSeedData();
const TODAY = getDushanbeParts().dateStr;
const REF_NOW = new Date(`${TODAY}T10:00:00+05:00`);

describe('Язык съёмки и заявки рекламного менеджера', () => {
  it('парсер распознаёт Язык на русском и таджикском и нормализует значения', () => {
    const r1 = parseShootSummary('Формат: Интервью\nЯзык: таджикский\nДата: 10.12.2026\nВремя: 10:00', {
      referenceNow: REF_NOW,
    });
    expect(r1.language).toBe('Таджикский');

    const r2 = parseShootSummary('Забон: русский и таджикский\nСана: 11.12.2026', {
      referenceNow: REF_NOW,
    });
    expect(r2.language).toBe('Таджикский / Русский');

    const r3 = parseShootSummary('Язык: русский', { referenceNow: REF_NOW });
    expect(r3.language).toBe('Русский');
  });

  it('включает Язык в поиск, текст для мессенджеров и CSV', () => {
    const conflicts = detectAllConflicts(SEED.shoots, SEED.people, 45);
    const found = filterShoots(
      SEED.shoots,
      { query: 'Таджикский' },
      SEED,
      conflicts,
      SEED.profiles[0],
      REF_NOW
    );
    expect(found.length).toBeGreaterThanOrEqual(1);

    const share = formatShareSummary(resolveShootEntities(SEED.shoots[0], SEED));
    expect(share).toContain('Язык: Таджикский');

    const csv = buildShootsCsv(SEED.shoots, SEED);
    expect(csv).toContain('Тема;Язык;Авторы;Операторы');
    expect(csv).toContain('Таджикский');
  });
});
