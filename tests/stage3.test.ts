import { describe, expect, it, vi } from 'vitest';
import {
  computeBreakdownByClient,
  computeBreakdownByFormat,
  computeMonthlyStats,
  computeTeamWorkload,
  getEditingDeadlines,
} from '../src/lib/analytics';
import {
  buildShootsCsv,
  buildWorkspaceBackupJson,
  parseWorkspaceBackupJson,
} from '../src/lib/exportImport';
import { createSeedData } from '../src/lib/storage';
import { addDaysToDateStr, getDushanbeParts } from '../src/lib/time';

// Неделя считается Пн–Вс: в воскресенье «завтра» — уже следующая неделя, и тесты нагрузки падали бы
// по выходным. Поэтому «сегодня» в этих тестах — всегда среда.
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-12-09T10:00:00+05:00'));

const SEED = createSeedData();
const TODAY = getDushanbeParts().dateStr;
const REF_NOW = new Date(`${TODAY}T10:00:00+05:00`);

describe('Этап 3: статистика, нагрузка, дедлайны и экспорт/импорт', () => {
  it('считает статистику за последние 6 месяцев, по форматам и заказчикам', () => {
    const monthly = computeMonthlyStats(SEED.shoots, REF_NOW);
    expect(monthly.length).toBe(6);
    const currentMonth = monthly[monthly.length - 1];
    expect(currentMonth.monthKey).toBe(TODAY.slice(0, 7));
    expect(currentMonth.total).toBeGreaterThanOrEqual(1);

    const byFormat = computeBreakdownByFormat(SEED.shoots, SEED.formats);
    expect(byFormat.length).toBeGreaterThan(0);

    const byClient = computeBreakdownByClient(SEED.shoots, SEED.clients);
    expect(byClient[0].name).toBe('ЗетМобайл');
  });

  it('считает нагрузку команды и свободные дни за неделю', () => {
    const workload = computeTeamWorkload(SEED.shoots, SEED.people, 'week', REF_NOW);
    const subkhon = workload.find((w) => w.person.full_name === 'Субхон Джалилов');
    expect(subkhon).toBeDefined();
    expect(subkhon!.shootCount).toBeGreaterThanOrEqual(1);
    expect(subkhon!.freeDays.length).toBeGreaterThan(0);
    expect(subkhon!.freeDays).not.toContain(TODAY);
  });

  it('формирует ленту дедлайнов монтажа и помечает просрочку', () => {
    const yesterday = addDaysToDateStr(TODAY, -1);
    const overdueShoot = {
      ...SEED.shoots[0],
      id: 'overdue-1',
      status: 'editing' as const,
      deadline_edit: yesterday,
    };
    const list = getEditingDeadlines([overdueShoot, ...SEED.shoots], REF_NOW);
    expect(list[0].shoot.id).toBe('overdue-1');
    expect(list[0].isOverdue).toBe(true);
    expect(list[0].daysLeft).toBe(-1);
  });

  it('генерирует CSV с UTF-8 BOM и русскими заголовками', () => {
    const csv = buildShootsCsv(SEED.shoots, SEED);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Дата;Начало;Окончание;Статус');
    expect(csv).toContain('ЗетМобайл');
    expect(csv).toContain('+992 44 444 8888');
  });

  it('делает полный цикл резервного копирования JSON и валидирует ошибки', () => {
    const json = buildWorkspaceBackupJson(SEED);
    const restored = parseWorkspaceBackupJson(json);
    expect(restored.app).toBe('Anjom');
    expect(restored.shoots.length).toBe(SEED.shoots.length);
    expect(restored.clients.length).toBe(SEED.clients.length);

    expect(() => parseWorkspaceBackupJson('{"broken":true}')).toThrow();
  });
});
