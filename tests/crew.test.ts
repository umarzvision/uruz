import { describe, expect, it } from 'vitest';
import { parseShootSummary } from '../src/lib/parser';
import { createSeedData } from '../src/lib/storage';
import { formatRussianDate, getDushanbeParts } from '../src/lib/time';
import { getActualShoots, isActualShoot, isAssignedTo } from '../src/lib/upcoming';
import { buildExampleSummary } from '../src/components/SummaryInput';
import { validateAttachmentFiles } from '../src/lib/attachments';
import type { Shoot } from '../src/types/domain';

const SEED = createSeedData();
const base = SEED.shoots[0];
const mk = (over: Partial<Shoot>): Shoot => ({ ...base, id: Math.random().toString(16), ...over });

describe('getActualShoots — ближайшие актуальные задачи', () => {
  const now = new Date('2026-12-02T15:00:00+05:00');

  it('пропускает закончившиеся, отснятые, черновики и сортирует по времени', () => {
    const list = getActualShoots(
      [
        mk({ topic: 'утро', date: '2026-12-02', time_start: '09:00', time_end: '10:00', status: 'confirmed' }),
        mk({ topic: 'вечер', date: '2026-12-02', time_start: '21:30', time_end: '', status: 'confirmed' }),
        mk({ topic: 'идёт', date: '2026-12-02', time_start: '14:00', time_end: '16:00', status: 'today' }),
        mk({ topic: 'черновик', date: '2026-12-03', time_start: '10:00', status: 'draft' }),
        mk({ topic: 'отснято', date: '2026-12-03', time_start: '10:00', status: 'shot' }),
        mk({ topic: 'завтра', date: '2026-12-03', time_start: '08:00', status: 'postponed' }),
      ],
      now
    );
    expect(list.map((s) => s.topic)).toEqual(['идёт', 'вечер', 'завтра']);
  });
});

describe('Кнопка «Получил» в открытой съёмке', () => {
  const now = new Date('2026-12-02T15:00:00+05:00');

  it('нужна только на предстоящей принятой съёмке', () => {
    const day = { date: '2026-12-03', time_start: '10:00', time_end: '' };
    expect(isActualShoot(mk({ ...day, status: 'confirmed' }), now)).toBe(true);
    expect(isActualShoot(mk({ ...day, status: 'postponed' }), now)).toBe(true);
    expect(isActualShoot(mk({ ...day, status: 'cancelled' }), now)).toBe(false);
    expect(isActualShoot(mk({ ...day, status: 'draft' }), now)).toBe(false);
    expect(isActualShoot(mk({ status: 'postponed', date: null }), now)).toBe(false);
    expect(isActualShoot(mk({ status: 'confirmed', date: '2026-12-01', time_start: '10:00' }), now)).toBe(false);
  });

  it('после полуночи вчерашняя съёмка уже не актуальна', () => {
    const s = mk({ status: 'confirmed', date: '2026-12-02', time_start: '22:00', time_end: '23:59' });
    expect(isActualShoot(s, new Date('2026-12-02T23:58:00+05:00'))).toBe(true);
    expect(isActualShoot(s, new Date('2026-12-03T00:05:00+05:00'))).toBe(false);
  });

  it('своя съёмка — оператор, автор или участник группы', () => {
    const s = mk({ operator_ids: ['op'], host_ids: ['au'], crew: [{ person_id: 'light', name: 'Свет', role: 'Свет' }] });
    expect(['op', 'au', 'light'].map((id) => isAssignedTo(s, id))).toEqual([true, true, true]);
    expect([isAssignedTo(s, 'other'), isAssignedTo(s, null)]).toEqual([false, false]);
  });
});

describe('formatRussianDate для оператора/автора', () => {
  it('без relative пишет дату, а не «Сегодня»', () => {
    const today = getDushanbeParts().dateStr;
    expect(formatRussianDate(today)).toBe('Сегодня');
    expect(formatRussianDate(today, { relative: false })).not.toBe('Сегодня');
    expect(formatRussianDate('2026-12-02', { relative: false, withWeekday: true })).toMatch(/2 декабря/);
  });
});

describe('Пример саммари', () => {
  it('разбирается парсером без ошибок', () => {
    const res = parseShootSummary(buildExampleSummary(true), {
      dictionaries: { formats: SEED.formats, clients: SEED.clients, people: SEED.people, contacts: SEED.contacts },
    });
    expect(res.format).toBe('Дежурный по городу');
    expect(res.client).toBe('ЗетМобайл');
    expect(res.hosts).toContain('Субхон Джалилов');
    expect(res.operators).toContain('Фарход Каримов');
    expect(res.timeStart).toBe('14:30');
    expect(res.contactPhone).toMatch(/^\+992/);
    expect(res.date).not.toBeNull();
  });
});

describe('validateAttachmentFiles', () => {
  const file = (name: string, size: number) => ({ name, size }) as File;
  it('пропускает документы и отклоняет исполняемые и слишком большие', () => {
    expect(validateAttachmentFiles([file('press-release.pdf', 1000)], 0, false)).toBeNull();
    expect(validateAttachmentFiles([file('virus.exe', 1000)], 0, false)).toMatch(/нельзя/);
    expect(validateAttachmentFiles([file('big.pdf', 30 * 1024 * 1024)], 0, false)).toMatch(/больше/);
    expect(validateAttachmentFiles([file('a.pdf', 3 * 1024 * 1024)], 0, true)).toMatch(/демо/);
    expect(validateAttachmentFiles([file('a.pdf', 10)], 10, false)).toMatch(/не больше/);
  });
});

describe('Таджикский пример и даты', () => {
  it('таджикский пример разбирается', async () => {
    const { formatDayDate, statusLabel } = await import('../src/lib/i18n');
    const res = parseShootSummary(buildExampleSummary(true, 'tg'), {
      dictionaries: { formats: SEED.formats, clients: SEED.clients, people: SEED.people, contacts: SEED.contacts },
    });
    expect(res.client).toBe('ЗетМобайл');
    expect(res.hosts).toContain('Субхон Джалилов');
    expect(res.timeStart).toBe('14:30');
    expect(res.address).toMatch(/Айнӣ/);
    expect(res.contactPhone).toMatch(/^\+992/);
    expect(formatDayDate('2026-12-07', 'ru')).toBe('7 декабря (Пн)');
    expect(formatDayDate('2026-12-07', 'tg')).toBe('7 декабр (Дш)');
    expect(statusLabel('today', 'tg', true)).toBe('Дар роҳ');
  });
});

describe('Логины без почты', () => {
  it('предлагает логин из имени и превращает логин в служебный email', async () => {
    const { suggestLogin, loginToEmail, displayLogin } = await import('../src/lib/teamAdmin');
    expect(suggestLogin('Махмадназар Шарипов')).toBe('mahmadnazar.sh');
    expect(suggestLogin('Ҷамшед')).toBe('jamshed');
    expect(loginToEmail(' Mahmadnazar ')).toBe('mahmadnazar@team.anjom.app');
    expect(loginToEmail('a@b.tj')).toBe('a@b.tj');
    expect(displayLogin('mahmadnazar@team.anjom.app')).toBe('mahmadnazar');
  });
});

describe('Построчные подсказки', () => {
  it('подставляет метки к значениям без меток', async () => {
    const { applyTemplateLabels } = await import('../src/components/SummaryInput');
    const ph = 'Формат:\nЗаказчик:\nТема:\nАвтор:\nЯзык:\nАдрес:\nДата:\nВремя:\nКонтакт:';
    expect(applyTemplateLabels('Интервью\nАлиф\nКредиты', ph)).toBe('Формат: Интервью\nЗаказчик: Алиф\nТема: Кредиты');
    expect(applyTemplateLabels('Формат: Интервью\nАлиф\n\nДжалилов\n\n\n12.12\n14:30', ph)).toBe(
      'Формат: Интервью\nЗаказчик: Алиф\n\nАвтор: Джалилов\n\n\nДата: 12.12\nВремя: 14:30'
    );
    const labeled = 'Формат: А\nЗаказчик: Б\nТема: В';
    expect(applyTemplateLabels(labeled, ph)).toBe(labeled);
  });
});
