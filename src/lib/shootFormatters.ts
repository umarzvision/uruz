import {
  IMPORTANCE_META,
  PRIORITY_META,
  SHOOT_STATUSES,
  type ClientEntity,
  type ContactEntity,
  type FormatEntity,
  type PersonEntity,
  type Shoot,
} from '../types/domain';
import { addDaysToDateStr, dushanbeToEpochMs, formatRussianDate } from './time';

export interface ShootResolved {
  shoot: Shoot;
  format?: FormatEntity;
  client?: ClientEntity;
  hosts: PersonEntity[];
  contact?: ContactEntity;
}

export function resolveShootEntities(
  shoot: Shoot,
  dicts: {
    formats: FormatEntity[];
    clients: ClientEntity[];
    people: PersonEntity[];
    contacts: ContactEntity[];
  }
): ShootResolved {
  return {
    shoot,
    format: dicts.formats.find((f) => f.id === shoot.format_id),
    client: dicts.clients.find((c) => c.id === shoot.client_id),
    hosts: shoot.host_ids
      .map((id) => dicts.people.find((p) => p.id === id))
      .filter((p): p is PersonEntity => Boolean(p)),
    contact: dicts.contacts.find((c) => c.id === shoot.contact_id),
  };
}

export function getStatusMeta(statusId: Shoot['status']) {
  return SHOOT_STATUSES.find((s) => s.id === statusId) ?? SHOOT_STATUSES[0];
}

export function formatShareSummary(resolved: ShootResolved): string {
  const { shoot, format, client, hosts, contact } = resolved;
  const lines: string[] = [];
  if (format) lines.push(`🎬 Формат: ${format.name}`);
  if (client) lines.push(`🏢 Заказчик: ${client.name}`);
  if (shoot.topic) lines.push(`📌 Тема: ${shoot.topic}`);
  if (hosts.length) lines.push(`🎙 Ведущий: ${hosts.map((h) => h.full_name).join(', ')}`);
  if (shoot.address) {
    lines.push(`📍 Адрес: ${shoot.address}${shoot.landmark ? ` (ориентир ${shoot.landmark})` : ''}`);
  }
  if (shoot.date) {
    const timeStr = shoot.time_start
      ? shoot.time_end
        ? `${shoot.time_start}–${shoot.time_end}`
        : shoot.time_start
      : '';
    lines.push(`📅 Когда: ${formatRussianDate(shoot.date, { withYear: true })}${timeStr ? `, ${timeStr}` : ''}`);
  }
  if (contact) {
    lines.push(
      `📞 Контакт: ${[contact.phone, contact.name, contact.role].filter(Boolean).join(' — ')}`
    );
  }
  const status = getStatusMeta(shoot.status);
  lines.push(`Статус: ${status.label} · Приоритет: ${PRIORITY_META[shoot.priority].label} · Важность: ${IMPORTANCE_META[shoot.importance].label}`);
  if (shoot.notes) lines.push(`\n📝 ${shoot.notes}`);
  return lines.join('\n');
}

function toIcsUtc(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}

export function buildShootIcs(resolved: ShootResolved): string {
  const { shoot, format, client, hosts, contact } = resolved;
  const dateStr = shoot.date || addDaysToDateStr('2026-12-01', 0);
  const startMs = dushanbeToEpochMs(dateStr, shoot.time_start || '09:00');
  const endMs = shoot.time_end
    ? dushanbeToEpochMs(dateStr, shoot.time_end)
    : startMs + 90 * 60_000;

  const summary = [format?.name, client?.name, shoot.topic].filter(Boolean).join(' — ') || 'Съёмка';
  const location = [shoot.address, shoot.landmark ? `(ориентир ${shoot.landmark})` : '']
    .filter(Boolean)
    .join(' ');
  const desc = [
    hosts.length ? `Ведущий: ${hosts.map((h) => h.full_name).join(', ')}` : '',
    contact ? `Контакт: ${contact.name} ${contact.phone}` : '',
    shoot.notes,
  ]
    .filter(Boolean)
    .join('\\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ustokhona//Anjom//RU',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${shoot.id}@anjom.ustokhona.tj`,
    `DTSTAMP:${toIcsUtc(Date.now())}`,
    `DTSTART:${toIcsUtc(startMs)}`,
    `DTEND:${toIcsUtc(endMs)}`,
    `SUMMARY:${summary.replace(/\n/g, ' ')}`,
    location ? `LOCATION:${location.replace(/\n/g, ' ')}` : '',
    desc ? `DESCRIPTION:${desc.replace(/\n/g, '\\n')}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/calendar;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
