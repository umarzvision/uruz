// Supabase Edge Function: ics-feed
// Live iCalendar (.ics) subscription endpoint for Apple Calendar & Google Calendar.
// Protected by ICS_FEED_TOKEN secret (?token=...).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function toIcsUtc(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

// RFC 5545: строки длиннее 75 байт переносятся (кириллица — 2 байта на символ)
const encoder = new TextEncoder();
function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const len = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // продолжение начинается с пробела
    if (bytes + len > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += len;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const expectedToken = Deno.env.get('ICS_FEED_TOKEN') ?? '';
  const providedToken = url.searchParams.get('token') ?? '';

  // Без настроенного токена фид закрыт: функция читает базу с service-ключом,
  // и открытый фид отдал бы всё расписание и контакты кому угодно.
  if (expectedToken.length < 16) {
    return new Response('ICS_FEED_TOKEN is not configured', { status: 503 });
  }
  if (!safeEqual(providedToken, expectedToken)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) {
    return new Response('Missing Supabase env', { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const [{ data: shoots }, { data: formats }, { data: clients }, { data: people }] = await Promise.all([
    supabase
      .from('shoots')
      .select('*')
      .is('deleted_at', null)
      .not('status', 'in', '(cancelled,draft)'),
    supabase.from('formats').select('id,name'),
    supabase.from('clients').select('id,name'),
    supabase.from('people').select('id,full_name'),
  ]);

  const formatMap = new Map((formats ?? []).map((f) => [f.id, f.name]));
  const clientMap = new Map((clients ?? []).map((c) => [c.id, c.name]));
  const peopleMap = new Map((people ?? []).map((p) => [p.id, p.full_name]));

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//uMarz//uRuz//RU',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:uRuz — съёмки команды',
    'X-WR-TIMEZONE:Asia/Dushanbe',
  ];

  for (const s of shoots ?? []) {
    if (!s.date) continue;
    const startTime = /^\d{2}:\d{2}$/.test(s.time_start) ? s.time_start : '09:00';
    const startMs = Date.parse(`${s.date}T${startTime}:00+05:00`);
    const parsedEnd = /^\d{2}:\d{2}$/.test(s.time_end)
      ? Date.parse(`${s.date}T${s.time_end}:00+05:00`)
      : NaN;
    const endMs = Number.isFinite(parsedEnd) && parsedEnd > startMs ? parsedEnd : startMs + 90 * 60_000;
    if (!Number.isFinite(startMs)) continue;

    const summary = [formatMap.get(s.format_id), clientMap.get(s.client_id), s.topic]
      .filter(Boolean)
      .join(' — ');
    const location = [s.address, s.landmark ? `(ориентир ${s.landmark})` : '']
      .filter(Boolean)
      .join(' ');
    const hosts = (s.host_ids ?? []).map((id: string) => peopleMap.get(id)).filter(Boolean);
    const operators = (s.operator_ids ?? []).map((id: string) => peopleMap.get(id)).filter(Boolean);
    const desc = [
      hosts.length ? `Автор: ${hosts.join(', ')}` : '',
      operators.length ? `Оператор: ${operators.join(', ')}` : '',
      s.language ? `Язык: ${s.language}` : '',
      s.notes || '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      // UID не меняем: по нему календари узнают уже добавленные съёмки
      `UID:${s.id}@anjom.ustokhona.tj`,
      `DTSTAMP:${toIcsUtc(Date.now())}`,
      `DTSTART:${toIcsUtc(startMs)}`,
      `DTEND:${toIcsUtc(endMs)}`,
      `SUMMARY:${escapeIcsText(summary || 'Съёмка')}`,
      ...(location ? [`LOCATION:${escapeIcsText(location)}`] : []),
      ...(desc ? [`DESCRIPTION:${escapeIcsText(desc)}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT2H',
      `DESCRIPTION:${escapeIcsText(`Съёмка через 2 часа: ${s.topic}`)}`,
      'END:VALARM',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT30M',
      `DESCRIPTION:${escapeIcsText(`Съёмка через 30 минут: ${s.topic}`)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');

  return new Response(lines.map(foldIcsLine).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="uruz-schedule.ics"',
      'Cache-Control': 'private, max-age=300',
    },
  });
});
