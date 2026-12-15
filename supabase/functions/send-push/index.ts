// Supabase Edge Function: send-push
// GET  — публичный VAPID-ключ для подписки телефона (не секрет).
// POST — отправка push. Вызывает только база (триггер на notifications и pg_cron) с секретом x-push-secret.
// Ключ VAPID создаётся сам при первом обращении и хранится в Supabase Vault.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { reminderTitle, translateNotificationText, type PushLang } from './text.ts';
import { generateVapidJwk, isPushServiceUrl, sendWebPush, vapidPublicKey } from './webpush.ts';

const SUBJECT = 'https://ustokhona.github.io/anjom/';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type',
};

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

interface Config {
  hookSecret: string;
  jwk: JsonWebKey;
}
let cached: Config | null = null;

async function loadConfig(): Promise<Config> {
  if (cached) return cached;
  let { data, error } = await db.rpc('push_config');
  if (error) throw error;
  if (!data.vapid_jwk) {
    // Если два запроса придут одновременно, база оставит первый ключ и вернёт его обоим
    const res = await db.rpc('push_config', { p_new_jwk: JSON.stringify(await generateVapidJwk()) });
    if (res.error) throw res.error;
    data = res.data;
  }
  cached = { hookSecret: data.hook_secret, jwk: JSON.parse(data.vapid_jwk) };
  return cached;
}

interface Sub {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: PushLang;
}
const SUB_FIELDS = 'id, endpoint, p256dh, auth, lang';

async function deliver(sub: Sub, msg: { title: string; body: string; tag: string }, ttl: number, jwk: JsonWebKey) {
  if (!isPushServiceUrl(sub.endpoint)) return 'skipped';
  // Предел push-сообщения около 4 КБ, кириллица — по 2 байта
  const payload = JSON.stringify({ ...msg, title: msg.title.slice(0, 200), body: msg.body.slice(0, 600) });
  const status = await sendWebPush(sub, payload, jwk, SUBJECT, ttl);
  if (status === 404 || status === 410) {
    await db.from('push_subscriptions').delete().eq('id', sub.id); // приложение удалено или подписка отозвана
  } else if (status < 200 || status >= 300) {
    console.error('push failed', sub.id, status);
  }
  return status;
}

async function sendNotification(id: string, jwk: JsonWebKey) {
  const { data: n, error } = await db.from('notifications').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!n) return [];
  let userIds: string[] = n.user_id ? [n.user_id] : [];
  if (!n.user_id && n.target_role) {
    const { data } = await db.from('profiles').select('id').eq('role', n.target_role);
    userIds = (data ?? []).map((p) => p.id);
  }
  const { data: subs } = await db
    .from('push_subscriptions')
    .select(SUB_FIELDS)
    .eq('enabled', true)
    .in('user_id', userIds);
  return Promise.all(
    ((subs ?? []) as Sub[]).map((sub) =>
      deliver(sub, { ...translateNotificationText(sub.lang, n.title, n.body ?? ''), tag: n.id }, 48 * 3600, jwk)
    )
  );
}

interface Reminder {
  subscription_id: string;
  shoot_id: string;
  offset: number;
}

async function sendReminders(items: Reminder[], jwk: JsonWebKey) {
  const ids = (key: 'subscription_id' | 'shoot_id') => [...new Set(items.map((i) => i[key]))];
  const [{ data: subs }, { data: shoots }] = await Promise.all([
    db.from('push_subscriptions').select(SUB_FIELDS).in('id', ids('subscription_id')),
    db.from('shoots').select('id, topic, time_start, address').in('id', ids('shoot_id')),
  ]);
  return Promise.all(
    items.map((item) => {
      const sub = (subs as Sub[] | null)?.find((s) => s.id === item.subscription_id);
      const shoot = shoots?.find((s) => s.id === item.shoot_id);
      if (!sub || !shoot) return 'skipped';
      const msg = {
        title: reminderTitle(sub.lang, item.offset, shoot.topic),
        body: [shoot.time_start, shoot.address].filter(Boolean).join(' · '),
        tag: `reminder-${shoot.id}:${item.offset}`,
      };
      return deliver(sub, msg, item.offset * 60, jwk); // после начала съёмки напоминание не нужно
    })
  );
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', ...headers } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const { hookSecret, jwk } = await loadConfig();
    if (req.method === 'GET') return json({ publicKey: vapidPublicKey(jwk) });
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!hookSecret || req.headers.get('x-push-secret') !== hookSecret) return json({ error: 'forbidden' }, 403);

    const body = await req.json();
    const results = body.notification_id
      ? await sendNotification(body.notification_id, jwk)
      : await sendReminders(body.reminders ?? [], jwk);
    return json({ results });
  } catch (err) {
    console.error(err);
    return json({ error: 'internal' }, 500);
  }
});
