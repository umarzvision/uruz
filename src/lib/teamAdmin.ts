import { getSupabaseClient } from './supabase';

/** Домен-заглушка для аккаунтов без почты (должен совпадать с функцией team-admin). */
export const LOGIN_DOMAIN = 'team.anjom.app';

export interface TeamAccount {
  id: string;
  login: string | null;
  email: string | null;
  method: 'email' | 'qr' | 'password';
  last_sign_in_at: string | null;
  disabled: boolean;
}

/** «mahmadnazar» → «mahmadnazar@team.anjom.app»; почту оставляет как есть. */
export function loginToEmail(value: string): string {
  const v = value.trim().toLowerCase();
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN}`;
}

export function isLoginEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase().endsWith(`@${LOGIN_DOMAIN}`));
}

export function displayLogin(email: string | null | undefined): string {
  if (!email) return '';
  return isLoginEmail(email) ? email.split('@')[0] : email;
}

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ғ: 'gh', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', ӣ: 'i', й: 'y',
  к: 'k', қ: 'q', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ӯ: 'u', ф: 'f',
  х: 'h', ҳ: 'h', ц: 'ts', ч: 'ch', ҷ: 'j', ш: 'sh', щ: 'sh', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** Предлагает логин из имени: «Махмадназар Шарипов» → «mahmadnazar.sh». */
export function suggestLogin(fullName: string): string {
  const parts = fullName.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tr = (w: string) =>
    Array.from(w)
      .map((c) => TRANSLIT[c] ?? (/[a-z0-9]/.test(c) ? c : ''))
      .join('');
  const first = tr(parts[0] ?? '');
  const second = tr(parts[1] ?? '').slice(0, 2);
  return (second ? `${first}.${second}` : first).slice(0, 32);
}

export function appUrl(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}

/** Своя короткая ссылка для QR: приложение само подтверждает вход по токену. */
export function qrLoginUrl(tokenHash: string): string {
  return `${appUrl()}?login_token=${encodeURIComponent(tokenHash)}`;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Работает только в командном режиме (нужен Supabase)');
  const { data, error } = await supabase.functions.invoke('team-admin', {
    body: { ...body, redirect_to: appUrl() },
  });
  if (error) {
    let message = error.message;
    const ctx = (error as { context?: unknown }).context;
    if (ctx && typeof (ctx as Response).json === 'function') {
      try {
        const b = (await (ctx as Response).clone().json()) as { error?: string };
        if (b?.error) message = b.error;
      } catch {
        // ignore
      }
    }
    if (/not found|404/i.test(message)) message = 'Функция team-admin ещё не выложена на сервер';
    throw new Error(message);
  }
  const d = data as T & { error?: string };
  if (d?.error) throw new Error(d.error);
  return d;
}

export const teamAdmin = {
  createMember: (p: {
    full_name: string;
    role: string;
    person_id: string | null;
    login: string;
    method: 'qr' | 'password';
  }) =>
    call<{ user_id: string; login: string; link?: string; token_hash?: string; password?: string }>({
      action: 'create_member',
      ...p,
    }).then((r) => ({ ...r, link: r.token_hash ? qrLoginUrl(r.token_hash) : r.link })),
  loginLink: (userId: string) =>
    call<{ link: string; token_hash?: string }>({ action: 'login_link', user_id: userId }).then((r) => ({
      link: r.token_hash ? qrLoginUrl(r.token_hash) : r.link,
    })),
  resetPassword: (userId: string) => call<{ password: string; login: string }>({ action: 'reset_password', user_id: userId }),
  setDisabled: (userId: string, disabled: boolean) =>
    call<{ ok: boolean }>({ action: 'set_disabled', user_id: userId, disabled }),
  list: () => call<{ users: TeamAccount[] }>({ action: 'list' }),
};
