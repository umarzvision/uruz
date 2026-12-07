import type { Profile, PushPreferences, Shoot } from '../types/domain';
import { getSupabaseClient } from './supabase';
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

  let pushRegistered = false;
  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();
  const supabase = getSupabaseClient();

  if ('serviceWorker' in navigator && vapidPublicKey && supabase && userId) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if ('pushManager' in reg) {
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
          }));
        const json = sub.toJSON();
        await supabase.from('push_subscriptions').upsert({
          user_id: userId,
          endpoint: sub.endpoint,
          p256dh: json.keys?.p256dh ?? '',
          auth: json.keys?.auth ?? '',
          remind_offsets: prefs.offsets,
          only_my_shoots: prefs.onlyMyShoots,
          enabled: prefs.enabled,
        });
        pushRegistered = true;
      }
    } catch {
      // Fallback to local notifications if VAPID push unavailable
    }
  }

  return {
    granted: true,
    pushRegistered,
    message: pushRegistered
      ? 'Web Push и локальные напоминания включены!'
      : 'Локальные напоминания включены (для фонового Web Push на сервере добавьте VITE_VAPID_PUBLIC_KEY).',
  };
}

export async function showImmediateNotification(title: string, body: string): Promise<void> {
  if (!isPushSupported() || Notification.permission !== 'granted') return;
  const options: NotificationOptions = {
    body,
    icon: `${import.meta.env.BASE_URL}icon-192.png`,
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
              .then((reg) => reg.showNotification(title, { body, icon: `${import.meta.env.BASE_URL}icon-192.png` }))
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
