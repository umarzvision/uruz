import type { Profile, PushPreferences, Shoot } from '../types/domain';
import { getSupabaseClient, getSupabaseConfig } from './supabase';
import { dushanbeToEpochMs } from './time';
import { getStoredLang, translate } from './i18n';

const PUSH_PREF_KEY = 'anjom_push_prefs_v1';
const SENT_REMINDERS_KEY = 'anjom_sent_reminders_v1';

export const DEFAULT_PUSH_PREFS: PushPreferences = {
  enabled: false,
  offsets: [1440, 120, 30], // 1 day, 2 hours, 30 minutes
  onlyMyShoots: false,
};

export function loadPushPreferences(): PushPreferences {
  try {
    const raw = localStorage.getItem(PUSH_PREF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PushPreferences>;
      return {
        enabled: Boolean(parsed.enabled),
        offsets: Array.isArray(parsed.offsets) ? parsed.offsets : [1440, 120, 30],
        onlyMyShoots: Boolean(parsed.onlyMyShoots),
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_PUSH_PREFS;
}

export function savePushPreferences(prefs: PushPreferences): void {
  try {
    localStorage.setItem(PUSH_PREF_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function isPushSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function enableNotificationsAndSync(
  prefs: PushPreferences,
  userId?: string
): Promise<{ granted: boolean; pushRegistered: boolean; message: string }> {
  if (!isPushSupported()) {
    return {
      granted: false,
      pushRegistered: false,
      message: 'Уведомления не поддерживаются в этом браузере. На iPhone установите приложение на экран «Домой» (iOS 16.4+).',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      granted: false,
      pushRegistered: false,
      message: 'Разрешение на уведомления отклонено в настройках браузера.',
    };
  }

  const pushRegistered = userId ? await syncPushSubscription(prefs) : false;
  return {
    granted: true,
    pushRegistered,
    message: pushRegistered
      ? 'Уведомления включены. Они придут, даже если uRuz закрыт.'
      : 'Уведомления пока работают только при открытом uRuz. Проверьте интернет и включите ещё раз.',
  };
}

async function fetchVapidPublicKey(): Promise<string> {
  const { url } = getSupabaseConfig();
  const res = await fetch(`${url.replace(/\/$/, '')}/functions/v1/send-push`);
  if (!res.ok) throw new Error(`push key: ${res.status}`);
  return ((await res.json()) as { publicKey: string }).publicKey;
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  // ready не завершается никогда, если Service Worker не установлен (например, в dev)
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 10_000)),
  ]);
}

function sameKey(current: ArrayBuffer | null, expected: Uint8Array): boolean {
  if (!current) return false;
  const a = new Uint8Array(current);
  return a.length === expected.length && a.every((v, i) => v === expected[i]);
}

/**
 * Подписывает это устройство на push и сохраняет подписку на сервере. Вызывается и при каждом запуске:
 * браузер может сменить адрес подписки, а на общем телефоне может войти другой сотрудник.
 */
export async function syncPushSubscription(prefs: PushPreferences): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !isPushSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = await getRegistration();
    if (!reg || !('pushManager' in reg)) return false;
    const key = urlBase64ToUint8Array(await fetchVapidPublicKey());
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
    const json = sub.toJSON();
    const { error } = await supabase.rpc('register_push_subscription', {
      p_endpoint: sub.endpoint,
      p_p256dh: json.keys?.p256dh ?? '',
      p_auth: json.keys?.auth ?? '',
      p_offsets: prefs.offsets,
      p_only_my_shoots: prefs.onlyMyShoots,
      p_lang: getStoredLang(),
    });
    if (error) throw error;
    return true;
  } catch (err) {
    console.warn('uRuz push:', err);
    return false;
  }
}

/** Отключает push на этом устройстве: при выключении напоминаний и перед выходом из аккаунта. */
export async function removePushSubscription(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await getSupabaseClient()?.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe(); // даже если сервер недоступен, старый адрес перестанет принимать push
  } catch {
    // ignore
  }
}

export async function showImmediateNotification(title: string, body: string, tag?: string): Promise<void> {
  if (!isPushSupported() || Notification.permission !== 'granted') return;
  const options: NotificationOptions = {
    body,
    icon: `${import.meta.env.BASE_URL}icon-192.png`,
    ...(tag ? { tag } : {}), // тот же tag у серверного push: двойного уведомления не будет
  };
  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    if (reg) {
      await reg.showNotification(title, options);
      return;
    }
  }
  new Notification(title, options);
}

export async function sendTestNotification(): Promise<void> {
  const lang = getStoredLang();
  await showImmediateNotification(
    translate(lang, 'uRuz — напоминание работает'),
    translate(lang, 'Вы будете получать уведомления о предстоящих съёмках и заявках.')
  );
}

/**
 * Checks upcoming shoots against configured offsets and triggers browser notifications once per shoot+offset.
 */
export function checkAndFireLocalReminders(
  shoots: Shoot[],
  prefs: PushPreferences,
  currentProfile: Profile | null,
  now: Date = new Date()
): void {
  if (!prefs.enabled || !isPushSupported() || Notification.permission !== 'granted') return;

  let sentSet: Record<string, number> = {};
  try {
    sentSet = JSON.parse(localStorage.getItem(SENT_REMINDERS_KEY) || '{}');
  } catch {
    sentSet = {};
  }

  const nowMs = now.getTime();
  let changed = false;

  for (const s of shoots) {
    if (s.deleted_at || s.status === 'cancelled' || s.status === 'delivered' || !s.date) continue;
    if (prefs.onlyMyShoots && currentProfile?.person_id) {
      const assigned =
        s.host_ids.includes(currentProfile.person_id) ||
        (s.operator_ids ?? []).includes(currentProfile.person_id) ||
        s.crew.some((c) => c.person_id === currentProfile.person_id);
      if (!assigned) continue;
    }

    const startMs = dushanbeToEpochMs(s.date, s.time_start || '09:00');
    const diffMin = Math.round((startMs - nowMs) / 60_000);
    if (diffMin < 0) continue;

    for (const offset of prefs.offsets) {
      // Fire if within [offset - 5, offset] minutes
      if (diffMin <= offset && diffMin >= Math.max(0, offset - 5)) {
        const key = `${s.id}:${offset}`;
        if (!sentSet[key]) {
          sentSet[key] = nowMs;
          changed = true;
          const lang = getStoredLang();
          const title =
            offset >= 1440
              ? translate(lang, 'Съёмка завтра: {topic}', { topic: s.topic })
              : offset >= 60
                ? translate(lang, 'Съёмка через {n} ч: {topic}', { n: Math.round(offset / 60), topic: s.topic })
                : translate(lang, 'Съёмка через {n} мин: {topic}', { n: offset, topic: s.topic });
          const body = [s.time_start, s.address].filter(Boolean).join(' · ');
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready
              .then((reg) => reg.showNotification(title, { body, icon: `${import.meta.env.BASE_URL}icon-192.png`, tag: `reminder-${key}` }))
              .catch(() => new Notification(title, { body }));
          } else {
            new Notification(title, { body });
          }
        }
      }
    }
  }

  if (changed) {
    try {
      localStorage.setItem(SENT_REMINDERS_KEY, JSON.stringify(sentSet));
    } catch {
      // ignore
    }
  }
}
