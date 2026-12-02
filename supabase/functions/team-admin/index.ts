// Supabase Edge Function: team-admin
// Управление доступом сотрудников без почты (только для админа):
//  - create_member  — создать аккаунт по логину (без настоящей почты), привязать к сотруднику и роли
//  - login_link     — одноразовая ссылка для входа (для QR-кода)
//  - reset_password — выдать новый простой пароль
//  - set_disabled   — отключить / включить доступ
//  - list           — способ входа, последний вход и блокировка по каждому аккаунту
// Сервисный ключ остаётся на сервере; функция проверяет, что вызывает админ команды.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/** Домен-заглушка для аккаунтов без почты: логин «mahmadnazar» → mahmadnazar@team.anjom.app. Письма туда не отправляются. */
const LOGIN_DOMAIN = 'team.anjom.app';
const ROLES = ['admin', 'ad_manager', 'manager', 'operator', 'author', 'member'];
const WORDS = ['chinor', 'bodom', 'anor', 'sitora', 'daryo', 'bahor', 'zarrin', 'lola', 'sabza', 'kuhsor', 'nilufar', 'gulob', 'oftob', 'osmon'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

function randomInt(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

/** Простой пароль: слово + цифры, не короче 8 символов, буквы и цифры (под политику паролей проекта). */
function simplePassword(): string {
  const word = WORDS[randomInt(WORDS.length)];
  let digits = String(10 + randomInt(90));
  while (word.length + digits.length < 8) digits += String(randomInt(10));
  return word + digits;
}

function strongPassword(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') + 'A1';
}

function normalizeLogin(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 32);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Требуется авторизация' }, 401);

    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    const asUser = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userRes, error: userErr } = await asUser.auth.getUser();
    if (userErr || !userRes?.user) return json({ error: 'Недействительная сессия' }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: me } = await admin.from('profiles').select('role').eq('id', userRes.user.id).maybeSingle();
    if (me?.role !== 'admin') return json({ error: 'Только админ может управлять доступом' }, 403);

    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const redirectTo = typeof body.redirect_to === 'string' ? body.redirect_to : undefined;

    if (action === 'create_member') {
      const fullName = String(body.full_name ?? '').trim().slice(0, 120);
      const role = String(body.role ?? 'operator');
      const personId = body.person_id ? String(body.person_id) : null;
      const method = body.method === 'password' ? 'password' : 'qr';
      const login = normalizeLogin(String(body.login ?? ''));
      if (!fullName) return json({ error: 'Укажите имя' }, 400);
      if (!ROLES.includes(role)) return json({ error: 'Неизвестная роль' }, 400);
      if (login.length < 3) return json({ error: 'Логин — минимум 3 латинские буквы или цифры' }, 400);

      const email = `${login}@${LOGIN_DOMAIN}`;
      const password = method === 'password' ? simplePassword() : strongPassword();
      const { data: created, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role, login_method: method },
        user_metadata: { full_name: fullName, login },
      });
      if (error || !created?.user) {
        const msg = /already|registered|exists/i.test(error?.message ?? '')
          ? `Логин «${login}» уже занят — выберите другой`
          : error?.message || 'Не удалось создать аккаунт';
        return json({ error: msg }, 400);
      }
      const userId = created.user.id;
      // Профиль создаёт триггер; дополняем ролью, именем и привязкой к карточке сотрудника
      await admin.from('profiles').update({ role, full_name: fullName, person_id: personId }).eq('id', userId);

      const result: Record<string, unknown> = { user_id: userId, login };
      if (method === 'password') {
        result.password = password;
      } else {
        const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
          type: 'magiclink',
          email,
          options: redirectTo ? { redirectTo } : undefined,
        });
        if (linkErr) return json({ error: linkErr.message }, 500);
        result.link = link?.properties?.action_link ?? null;
        result.token_hash = link?.properties?.hashed_token ?? null;
      }
      return json(result);
    }

    const userId = String(body.user_id ?? '');
    if (action !== 'list' && !/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'Не указан сотрудник' }, 400);

    if (action === 'login_link') {
      const { data: u, error } = await admin.auth.admin.getUserById(userId);
      if (error || !u?.user?.email) return json({ error: 'Аккаунт не найден' }, 404);
      const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
        type: 'magiclink',
        email: u.user.email,
        options: redirectTo ? { redirectTo } : undefined,
      });
      if (linkErr) return json({ error: linkErr.message }, 500);
      return json({ link: link?.properties?.action_link ?? null, token_hash: link?.properties?.hashed_token ?? null });
    }

    if (action === 'reset_password') {
      const password = simplePassword();
      const { data: before } = await admin.auth.admin.getUserById(userId);
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password,
        app_metadata: { ...(before?.user?.app_metadata ?? {}), login_method: 'password' },
      });
      if (error) return json({ error: error.message }, 500);
      const { data: u } = await admin.auth.admin.getUserById(userId);
      const email = u?.user?.email ?? '';
      const login = email.endsWith(`@${LOGIN_DOMAIN}`) ? email.split('@')[0] : email;
      return json({ password, login });
    }

    if (action === 'set_disabled') {
      if (userId === userRes.user.id) return json({ error: 'Нельзя отключить самого себя' }, 400);
      const disabled = Boolean(body.disabled);
      const { error } = await admin.auth.admin.updateUserById(userId, {
        ban_duration: disabled ? '876000h' : 'none',
      });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, disabled });
    }

    if (action === 'list') {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      if (error) return json({ error: error.message }, 500);
      const now = Date.now();
      return json({
        users: (data?.users ?? []).map((u) => {
          const email = u.email ?? '';
          const isLogin = email.endsWith(`@${LOGIN_DOMAIN}`);
          const bannedUntil = (u as { banned_until?: string | null }).banned_until;
          return {
            id: u.id,
            login: isLogin ? email.split('@')[0] : null,
            email: isLogin ? null : email,
            method: isLogin ? (u.app_metadata?.login_method === 'password' ? 'password' : 'qr') : 'email',
            last_sign_in_at: u.last_sign_in_at ?? null,
            disabled: Boolean(bannedUntil && Date.parse(bannedUntil) > now),
          };
        }),
      });
    }

    return json({ error: 'Неизвестное действие' }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Ошибка сервера' }, 500);
  }
});
