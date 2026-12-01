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
  return val.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const expectedToken = Deno.env.get('ICS_FEED_TOKEN');
  const providedToken = url.searchParams.get('token');

  if (expectedToken && providedToken !== expectedToken) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) {
    return new Response('Missing Supabase env', { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const [{ data: shoots }, { data: formats }, { data: clients }, { data: people }] = await Promise.all([
    supabase.from('shoots').select('*').is('deleted_at', null).neq('status', 'cancelled'),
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
    'PRODID:-//Ustokhona//Anjom//RU',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Anjom — съёмки команды',
    'X-WR-TIMEZONE:Asia/Dushanbe',
  ];

  for (const s of shoots ?? []) {
    if (!s.date) continue;
    const startTime = /^\d{2}:\d{2}$/.test(s.time_start) ? s.time_start : '09:00';
    const startMs = Date.parse(`${s.date}T${startTime}:00+05:00`);
    const endMs = /^\d{2}:\d{2}$/.test(s.time_end)
      ? Date.parse(`${s.date}T${s.time_end}:00+05:00`)
      : startMs + 90 * 60_000;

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

  return new Response(lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="anjom-schedule.ics"',
      'Cache-Control': 'public, max-age=300',
    },
  });
});
