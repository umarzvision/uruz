import {
  IMPORTANCE_META,
  PRIORITY_META,
  type ClientEntity,
  type ContactEntity,
  type FormatEntity,
  type PersonEntity,
  type Shoot,
  type ShootHistoryEntry,
} from '../types/domain';
import { getStatusMeta, resolveShootEntities } from './shootFormatters';
import type { CachedWorkspaceData } from './storage';

export interface WorkspaceBackupPayload {
  version: 1;
  app: 'Anjom';
  exportedAt: string;
  formats: FormatEntity[];
  clients: ClientEntity[];
  people: PersonEntity[];
  contacts: ContactEntity[];
  shoots: Shoot[];
  history: ShootHistoryEntry[];
}

function csvCell(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildShootsCsv(
  shoots: Shoot[],
  dicts: {
    formats: FormatEntity[];
    clients: ClientEntity[];
    people: PersonEntity[];
    contacts: ContactEntity[];
  }
): string {
  const header = [
    'Дата',
    'Начало',
    'Окончание',
    'Статус',
    'Приоритет',
    'Важность',
    'Формат',
    'Заказчик',
    'Тема',
    'Язык',
    'Авторы',
    'Операторы',
    'Адрес',
    'Ориентир',
    'Контакт',
    'Телефон',
    'Дедлайн монтажа',
    'Примечания',
  ];

  const rows = shoots
    .filter((s) => !s.deleted_at)
    .map((s) => {
      const r = resolveShootEntities(s, dicts);
      return [
        s.date ?? '',
        s.time_start,
        s.time_end,
        getStatusMeta(s.status).label,
        PRIORITY_META[s.priority].label,
        IMPORTANCE_META[s.importance].label,
        r.format?.name ?? '',
        r.client?.name ?? '',
        s.topic,
        s.language || '',
        r.hosts.map((h) => h.full_name).join(', '),
        r.operators.map((o) => o.full_name).join(', '),
        s.address,
        s.landmark,
        r.contact ? [r.contact.name, r.contact.role].filter(Boolean).join(' ') : '',
        r.contact?.phone ?? '',
        s.deadline_edit ?? '',
        s.notes,
      ]
        .map(csvCell)
        .join(';');
    });

  // UTF-8 BOM for Microsoft Excel compatibility with Russian Cyrillic
  return '\uFEFF' + [header.map(csvCell).join(';'), ...rows].join('\r\n');
}

export function buildWorkspaceBackupJson(data: CachedWorkspaceData): string {
  const payload: WorkspaceBackupPayload = {
    version: 1,
    app: 'Anjom',
    exportedAt: new Date().toISOString(),
    formats: data.formats,
    clients: data.clients,
    people: data.people,
    contacts: data.contacts,
    shoots: data.shoots,
    history: data.history,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseWorkspaceBackupJson(rawText: string): WorkspaceBackupPayload {
  const parsed = JSON.parse(rawText) as Partial<WorkspaceBackupPayload>;
  if (
    !parsed ||
    !Array.isArray(parsed.shoots) ||
    !Array.isArray(parsed.formats) ||
    !Array.isArray(parsed.clients)
  ) {
    throw new Error('Неверный формат резервной копии uRuz (Anjom) JSON');
  }
  return {
    version: 1,
    app: 'Anjom',
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    formats: parsed.formats,
    clients: parsed.clients,
    people: Array.isArray(parsed.people) ? parsed.people : [],
    contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
    shoots: parsed.shoots,
    history: Array.isArray(parsed.history) ? parsed.history : [],
  };
}
