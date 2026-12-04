import type {
  ClientEntity,
  ContactEntity,
  FormatEntity,
  Shoot,
  ShootStatus,
} from '../types/domain';
import { normalizeTjPhone } from './phone';
import { normalizeEntityKey, type CachedWorkspaceData } from './storage';
import { formatRussianDate, getDushanbeParts } from './time';

/** Поля формы редактирования съёмки (всё строками — так проще с инпутами). */
export interface ShootEditForm {
  formatId: string; // '' — без формата, '__new__' — новый (имя в newFormatName)
  newFormatName: string;
  clientName: string;
  topic: string;
  language: string;
  date: string; // YYYY-MM-DD или ''
  dateUnknown: boolean; // перенесена, новая дата пока неизвестна
  timeStart: string; // HH:MM или ''
  timeEnd: string; // HH:MM или ''
  hostIds: string[];
  operatorIds: string[];
  address: string;
  landmark: string;
  contactPhone: string;
  contactName: string;
  contactRole: string;
  deadlineEdit: string;
}

export const NEW_FORMAT_VALUE = '__new__';

/** Поля, которые запоминаются в истории как «было → стало». */
export const TRACKED_FIELDS = [
  'format_id',
  'client_id',
  'topic',
  'language',
  'date',
  'time_start',
  'time_end',
  'address',
  'landmark',
  'contact_id',
  'deadline_edit',
  'status',
  'priority',
  'importance',
  'host_ids',
  'operator_ids',
] as const satisfies ReadonlyArray<keyof Shoot>;

/** Поля, изменение которых важно для выезда группы — о них уведомляем назначенных. */
export const SCHEDULE_FIELDS: ReadonlyArray<keyof Shoot> = ['date', 'time_start', 'time_end', 'address', 'landmark'];

export function shootToEditForm(shoot: Shoot, data: Pick<CachedWorkspaceData, 'clients' | 'contacts'>): ShootEditForm {
  const client = data.clients.find((c) => c.id === shoot.client_id);
  const contact = data.contacts.find((c) => c.id === shoot.contact_id);
  return {
    formatId: shoot.format_id ?? '',
    newFormatName: '',
    clientName: client?.name ?? '',
    topic: shoot.topic ?? '',
    language: shoot.language ?? '',
    date: shoot.date ?? '',
    dateUnknown: !shoot.date && shoot.status === 'postponed',
    timeStart: shoot.time_start ?? '',
    timeEnd: shoot.time_end ?? '',
    hostIds: [...(shoot.host_ids ?? [])],
    operatorIds: [...(shoot.operator_ids ?? [])],
    address: shoot.address ?? '',
    landmark: shoot.landmark ?? '',
    contactPhone: contact?.phone ?? '',
    contactName: contact?.name ?? '',
    contactRole: contact?.role ?? '',
    deadlineEdit: shoot.deadline_edit ?? '',
  };
}

function toMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

/** Длительность в минутах (или null, если время окончания не задано / некорректно). */
export function durationMinutes(timeStart: string, timeEnd: string): number | null {
  const s = toMinutes(timeStart);
  const e = toMinutes(timeEnd);
  if (s === null || e === null || e <= s) return null;
  return e - s;
}

/** Окончание = начало + N минут (не позже 23:59). */
export function endFromDuration(timeStart: string, minutes: number): string {
  const s = toMinutes(timeStart);
  if (s === null) return '';
  return fromMinutes(s + minutes);
}

/**
 * Когда меняют начало, окончание сдвигается вместе с ним — длительность сохраняется.
 * Если окончание не было задано, оно остаётся пустым.
 */
export function shiftEndWithStart(prevStart: string, nextStart: string, end: string): string {
  const dur = durationMinutes(prevStart, end);
  if (dur === null) return end;
  const ns = toMinutes(nextStart);
  if (ns === null) return end;
  return fromMinutes(ns + dur);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h} ч ${m} мин`;
  if (h) return `${h} ч`;
  return `${m} мин`;
}

export function validateEditForm(form: ShootEditForm): string[] {
  const errors: string[] = [];
  if (!form.topic.trim()) errors.push('Укажите тему съёмки');
  if (form.formatId === NEW_FORMAT_VALUE && !form.newFormatName.trim()) {
    errors.push('Введите название нового формата');
  }
  if (form.timeEnd && !form.timeStart) errors.push('Укажите время начала');
  if (form.timeStart && form.timeEnd) {
    const s = toMinutes(form.timeStart);
    const e = toMinutes(form.timeEnd);
    if (s !== null && e !== null && e <= s) errors.push('Окончание должно быть позже начала');
  }
  return errors;
}

/**
 * Статус после смены даты: «Перенесена» — только если новая дата неизвестна.
 * Иначе статусы расписания пересчитываются (сегодня → «Сегодня / В пути», другой день → «Подтверждена»),
 * а рабочие статусы (черновик, отснято, монтаж…) не трогаем.
 */
export function statusAfterDateChange(
  current: ShootStatus,
  nextDate: string | null,
  dateUnknown: boolean,
  todayStr: string = getDushanbeParts().dateStr
): ShootStatus {
  if (dateUnknown) return current === 'draft' ? 'draft' : 'postponed';
  if (current === 'postponed' || current === 'confirmed' || current === 'today') {
    if (!nextDate) return current === 'postponed' ? 'confirmed' : current;
    return nextDate === todayStr ? 'today' : 'confirmed';
  }
  return current;
}

export interface ShootEditPlan {
  patch: Partial<Shoot>;
  newFormat: FormatEntity | null;
  newClient: ClientEntity | null;
  /** Новый контакт или обновлённое имя/роль текущего */
  contactUpsert: ContactEntity | null;
  changedFields: Array<keyof Shoot>;
}

function sameArray(a: string[] = [], b: string[] = []): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Превращает форму в минимальный patch для съёмки + новые записи справочников.
 * Ничего не сохраняет — только считает, поэтому легко тестируется.
 */
export function planShootEdit(
  shoot: Shoot,
  form: ShootEditForm,
  data: Pick<CachedWorkspaceData, 'formats' | 'clients' | 'contacts'>,
  makeId: () => string,
  todayStr: string = getDushanbeParts().dateStr
): ShootEditPlan {
  const patch: Partial<Shoot> = {};
  let newFormat: FormatEntity | null = null;
  let newClient: ClientEntity | null = null;
  let contactUpsert: ContactEntity | null = null;

  // Формат
  let formatId: string | null = form.formatId || null;
  if (form.formatId === NEW_FORMAT_VALUE) {
    const name = form.newFormatName.trim();
    const existing = data.formats.find((f) => normalizeEntityKey(f.name) === normalizeEntityKey(name));
    if (existing) {
      formatId = existing.id;
    } else {
      newFormat = { id: makeId(), name, color: '#F97316', default_checklist: [] };
      formatId = newFormat.id;
    }
  }
  if (formatId !== (shoot.format_id ?? null)) patch.format_id = formatId;

  // Заказчик
  const clientName = form.clientName.trim();
  let clientId: string | null = null;
  if (clientName) {
    const key = normalizeEntityKey(clientName);
    const existing = data.clients.find((c) => c.normalized_name === key || normalizeEntityKey(c.name) === key);
    if (existing) {
      clientId = existing.id;
    } else {
      newClient = { id: makeId(), name: clientName, normalized_name: key, notes: '' };
      clientId = newClient.id;
    }
  }
  if (clientId !== (shoot.client_id ?? null)) patch.client_id = clientId;

  // Текстовые поля
  const text = (key: 'topic' | 'language' | 'address' | 'landmark', value: string) => {
    const v = value.trim();
    if (v !== (shoot[key] ?? '')) patch[key] = v;
  };
  text('topic', form.topic);
  text('language', form.language);
  text('address', form.address);
  text('landmark', form.landmark);

  // Когда
  const nextDate = form.dateUnknown ? null : form.date || null;
  if (nextDate !== (shoot.date ?? null)) patch.date = nextDate;
  if (form.timeStart !== (shoot.time_start ?? '')) patch.time_start = form.timeStart;
  if (form.timeEnd !== (shoot.time_end ?? '')) patch.time_end = form.timeEnd;
  const dateChanged = 'date' in patch || form.dateUnknown !== (!shoot.date && shoot.status === 'postponed');
  if (dateChanged) {
    const nextStatus = statusAfterDateChange(shoot.status, nextDate, form.dateUnknown, todayStr);
    if (nextStatus !== shoot.status) patch.status = nextStatus;
  }

  const deadline = form.deadlineEdit || null;
  if (deadline !== (shoot.deadline_edit ?? null)) patch.deadline_edit = deadline;

  // Кто
  if (!sameArray(form.hostIds, shoot.host_ids)) patch.host_ids = [...form.hostIds];
  if (!sameArray(form.operatorIds, shoot.operator_ids ?? [])) patch.operator_ids = [...form.operatorIds];

  // Контакт: тот же номер — правим имя/роль у этого контакта; другой номер — ищем в справочнике или создаём.
  const phone = normalizeTjPhone(form.contactPhone);
  const cName = form.contactName.trim();
  const cRole = form.contactRole.trim();
  const current = data.contacts.find((c) => c.id === shoot.contact_id) ?? null;
  let contactId: string | null = null;
  if (phone || cName) {
    const samePhone = current && normalizeTjPhone(current.phone) === phone;
    const sameNameNoPhone = current && !phone && !current.phone && current.name.trim() === cName;
    if (current && (samePhone || sameNameNoPhone)) {
      contactId = current.id;
      if ((cName || current.name) !== current.name || cRole !== (current.role ?? '')) {
        contactUpsert = { ...current, name: cName || current.name, role: cRole };
      }
    } else {
      const byPhone = phone ? data.contacts.find((c) => normalizeTjPhone(c.phone) === phone) : undefined;
      if (byPhone) {
        contactId = byPhone.id;
        if ((cName && cName !== byPhone.name) || (cRole && cRole !== byPhone.role)) {
          contactUpsert = { ...byPhone, name: cName || byPhone.name, role: cRole || byPhone.role };
        }
      } else {
        contactUpsert = {
          id: makeId(),
          client_id: clientId,
          name: cName || 'Контакт',
          role: cRole,
          phone,
        };
        contactId = contactUpsert.id;
      }
    }
  }
  if (contactId !== (shoot.contact_id ?? null)) patch.contact_id = contactId;

  const changedFields = Object.keys(patch) as Array<keyof Shoot>;
  return { patch, newFormat, newClient, contactUpsert, changedFields };
}

/** Есть ли в изменениях что-то, о чём нужно сообщить выезжающей группе. */
export function touchesSchedule(patch: Partial<Shoot>, before: Shoot): boolean {
  return SCHEDULE_FIELDS.some((f) => f in patch && (patch[f] ?? '') !== (before[f] ?? ''));
}

/** Значения «было» для изменённых полей — кладутся в историю. */
export function previousValues(before: Shoot, patch: Partial<Shoot>): Record<string, unknown> {
  const from: Record<string, unknown> = {};
  for (const f of TRACKED_FIELDS) {
    if (!(f in patch)) continue;
    const prev = before[f];
    const next = patch[f];
    const equal = Array.isArray(prev) && Array.isArray(next) ? sameArray(prev as string[], next as string[]) : prev === next;
    if (!equal) from[f] = prev ?? null;
  }
  return from;
}

/** Запись для shoot_history: сам patch + «было» для отслеживаемых полей + причина. */
export function buildHistoryChanges(before: Shoot, patch: Partial<Shoot>, reason?: string): Record<string, unknown> {
  const changes: Record<string, unknown> = { ...patch };
  const from = previousValues(before, patch);
  if (Object.keys(from).length > 0) changes._from = from;
  if (reason && reason.trim()) changes._reason = reason.trim();
  return changes;
}

const FIELD_LABELS: Record<string, string> = {
  format_id: 'Формат',
  client_id: 'Заказчик',
  topic: 'Тема',
  language: 'Язык',
  date: 'Дата',
  time_start: 'Начало',
  time_end: 'Окончание',
  address: 'Адрес',
  landmark: 'Ориентир',
  contact_id: 'Контакт',
  deadline_edit: 'Дедлайн',
  status: 'Статус',
  priority: 'Приоритет',
  importance: 'Важность',
  host_ids: 'Авторы',
  operator_ids: 'Операторы',
};

const STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  confirmed: 'Подтверждена',
  today: 'Сегодня',
  shot: 'Отснято',
  editing: 'В монтаже',
  delivered: 'Сдано',
  cancelled: 'Отменена',
  postponed: 'Перенесена',
};

function shortDate(d: unknown): string {
  if (typeof d !== 'string' || !d) return 'не указана';
  return formatRussianDate(d, { relative: false });
}

/**
 * Человеческие строки «Поле: было → стало» для истории и уведомлений.
 * Работает и со старыми записями (без _from) — тогда возвращает пустой список.
 */
export function describeShootChanges(
  changes: Record<string, unknown>,
  data: Pick<CachedWorkspaceData, 'formats' | 'clients' | 'contacts' | 'people'>
): string[] {
  const from = (changes._from ?? null) as Record<string, unknown> | null;
  if (!from) return [];
  const show = (field: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return '—';
    switch (field) {
      case 'format_id':
        return data.formats.find((f) => f.id === v)?.name ?? '—';
      case 'client_id':
        return data.clients.find((c) => c.id === v)?.name ?? '—';
      case 'contact_id': {
        const c = data.contacts.find((x) => x.id === v);
        return c ? [c.name, c.phone].filter(Boolean).join(' ') : '—';
      }
      case 'date':
      case 'deadline_edit':
        return shortDate(v);
      case 'status':
        return STATUS_LABELS[String(v)] ?? String(v);
      case 'host_ids':
      case 'operator_ids':
        return Array.isArray(v) && v.length
          ? v.map((id) => data.people.find((p) => p.id === id)?.full_name ?? '?').join(', ')
          : '—';
      default:
        return String(v);
    }
  };
  const lines: string[] = [];
  for (const field of Object.keys(from)) {
    if (!(field in changes)) continue;
    lines.push(`${FIELD_LABELS[field] ?? field}: ${show(field, from[field])} → ${show(field, changes[field])}`);
  }
  return lines;
}
