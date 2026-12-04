import { describe, expect, it } from 'vitest';
import {
  NEW_FORMAT_VALUE,
  buildHistoryChanges,
  describeShootChanges,
  endFromDuration,
  planShootEdit,
  shiftEndWithStart,
  shootToEditForm,
  statusAfterDateChange,
  touchesSchedule,
  validateEditForm,
} from '../src/lib/shootEdit';
import { createSeedData } from '../src/lib/storage';
import type { Shoot } from '../src/types/domain';

const SEED = createSeedData();
const TODAY = '2026-12-04';
let n = 0;
const makeId = () => `new-${++n}`;

function baseShoot(over: Partial<Shoot> = {}): Shoot {
  const s = SEED.shoots[0];
  return {
    ...s,
    date: '2026-12-04',
    time_start: '11:00',
    time_end: '12:30',
    status: 'today',
    ...over,
  };
}

describe('Редактирование съёмки: время', () => {
  it('сдвигает окончание вместе с началом, сохраняя длительность', () => {
    expect(shiftEndWithStart('11:00', '13:00', '12:30')).toBe('14:30');
    expect(shiftEndWithStart('11:00', '13:00', '')).toBe('');
    expect(endFromDuration('22:30', 120)).toBe('23:59');
    expect(endFromDuration('09:15', 90)).toBe('10:45');
  });

  it('проверяет, что окончание позже начала и тема не пустая', () => {
    const form = shootToEditForm(baseShoot(), SEED);
    expect(validateEditForm(form)).toEqual([]);
    expect(validateEditForm({ ...form, timeEnd: '10:00' })).toContain('Окончание должно быть позже начала');
    expect(validateEditForm({ ...form, topic: '  ' })).toContain('Укажите тему съёмки');
    expect(validateEditForm({ ...form, formatId: NEW_FORMAT_VALUE })).toContain('Введите название нового формата');
  });
});

describe('Редактирование съёмки: статус при смене даты', () => {
  it('не ставит «Перенесена», если известна новая дата', () => {
    expect(statusAfterDateChange('today', '2026-12-05', false, TODAY)).toBe('confirmed');
    expect(statusAfterDateChange('confirmed', TODAY, false, TODAY)).toBe('today');
    expect(statusAfterDateChange('postponed', '2026-12-10', false, TODAY)).toBe('confirmed');
  });

  it('«Перенесена» — только когда дата неизвестна; рабочие статусы не трогаем', () => {
    expect(statusAfterDateChange('confirmed', null, true, TODAY)).toBe('postponed');
    expect(statusAfterDateChange('draft', null, true, TODAY)).toBe('draft');
    expect(statusAfterDateChange('shot', '2026-12-05', false, TODAY)).toBe('shot');
  });
});

describe('Редактирование съёмки: план изменений', () => {
  it('без правок patch пустой', () => {
    const shoot = baseShoot();
    const plan = planShootEdit(shoot, shootToEditForm(shoot, SEED), SEED, makeId, TODAY);
    expect(plan.changedFields).toEqual([]);
    expect(plan.contactUpsert).toBeNull();
  });

  it('меняет время и дату только изменёнными полями, статус пересчитывается', () => {
    const shoot = baseShoot();
    const form = { ...shootToEditForm(shoot, SEED), date: '2026-12-05', timeStart: '14:00', timeEnd: '15:30' };
    const plan = planShootEdit(shoot, form, SEED, makeId, TODAY);
    expect(plan.patch).toEqual({ date: '2026-12-05', time_start: '14:00', time_end: '15:30', status: 'confirmed' });
  });

  it('меняет формат на существующий и создаёт новый при необходимости', () => {
    const shoot = baseShoot();
    const other = SEED.formats.find((f) => f.id !== shoot.format_id)!;
    const plan1 = planShootEdit(shoot, { ...shootToEditForm(shoot, SEED), formatId: other.id }, SEED, makeId, TODAY);
    expect(plan1.patch.format_id).toBe(other.id);
    expect(plan1.newFormat).toBeNull();

    const plan2 = planShootEdit(
      shoot,
      { ...shootToEditForm(shoot, SEED), formatId: NEW_FORMAT_VALUE, newFormatName: 'Прямой эфир с площадки' },
      SEED,
      makeId,
      TODAY
    );
    expect(plan2.newFormat?.name).toBe('Прямой эфир с площадки');
    expect(plan2.patch.format_id).toBe(plan2.newFormat?.id);

    // Повторное имя существующего формата не плодит дубль
    const plan3 = planShootEdit(
      shoot,
      { ...shootToEditForm(shoot, SEED), formatId: NEW_FORMAT_VALUE, newFormatName: ` ${other.name.toUpperCase()} ` },
      SEED,
      makeId,
      TODAY
    );
    expect(plan3.newFormat).toBeNull();
    expect(plan3.patch.format_id).toBe(other.id);
  });

  it('заказчик: находит существующего по написанию, иначе создаёт', () => {
    const shoot = baseShoot({ client_id: null });
    const existing = SEED.clients[0];
    const plan1 = planShootEdit(shoot, { ...shootToEditForm(shoot, SEED), clientName: existing.name.toLowerCase() }, SEED, makeId, TODAY);
    expect(plan1.patch.client_id).toBe(existing.id);
    const plan2 = planShootEdit(shoot, { ...shootToEditForm(shoot, SEED), clientName: 'Новый Заказчик ООО' }, SEED, makeId, TODAY);
    expect(plan2.newClient?.name).toBe('Новый Заказчик ООО');
  });

  it('контакт: правка имени того же номера не создаёт новый контакт', () => {
    const contact = SEED.contacts[0];
    const shoot = baseShoot({ contact_id: contact.id });
    const form = { ...shootToEditForm(shoot, SEED), contactName: 'Новое Имя' };
    const plan = planShootEdit(shoot, form, SEED, makeId, TODAY);
    expect(plan.patch.contact_id).toBeUndefined();
    expect(plan.contactUpsert).toMatchObject({ id: contact.id, name: 'Новое Имя', phone: contact.phone });

    const cleared = planShootEdit(
      shoot,
      { ...shootToEditForm(shoot, SEED), contactPhone: '', contactName: '', contactRole: '' },
      SEED,
      makeId,
      TODAY
    );
    expect(cleared.patch.contact_id).toBeNull();

    const other = planShootEdit(
      shoot,
      { ...shootToEditForm(shoot, SEED), contactPhone: '93 555 1122', contactName: 'Фарид', contactRole: '' },
      SEED,
      makeId,
      TODAY
    );
    expect(other.contactUpsert?.phone).toBe('+992 93 555 1122');
    expect(other.patch.contact_id).toBe(other.contactUpsert?.id);
  });
});

describe('История и уведомления', () => {
  it('пишет «было → стало» и причину', () => {
    const shoot = baseShoot();
    const changes = buildHistoryChanges(shoot, { time_start: '14:00', date: '2026-12-05' }, 'просьба заказчика');
    expect(changes._from).toEqual({ time_start: '11:00', date: '2026-12-04' });
    expect(changes._reason).toBe('просьба заказчика');
    const lines = describeShootChanges(changes, SEED);
    expect(lines).toContain('Начало: 11:00 → 14:00');
    expect(lines.some((l) => l.startsWith('Дата: 4 декабря'))).toBe(true);
    expect(describeShootChanges({ status: 'shot' }, SEED)).toEqual([]);
  });

  it('уведомлять группу нужно только при смене даты, времени или адреса', () => {
    const shoot = baseShoot();
    expect(touchesSchedule({ time_start: '14:00' }, shoot)).toBe(true);
    expect(touchesSchedule({ topic: 'Другая тема' }, shoot)).toBe(false);
    expect(touchesSchedule({ address: shoot.address }, shoot)).toBe(false);
  });
});
