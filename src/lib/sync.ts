import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncQueueItem } from './storage';

/**
 * Ошибка сети (нет связи, таймаут) — запрос стоит повторить позже.
 * Ошибка сервера (RLS, ограничение БД, неверные данные) — повтор ничего не даст:
 * такой элемент нужно убрать из очереди, иначе он навсегда заблокирует синхронизацию.
 */
export function isTransientSyncError(err: unknown): boolean {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const e = err as { code?: unknown; status?: unknown; message?: unknown; name?: unknown };
  const message = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  if (e.name === 'TypeError' || e.name === 'AbortError') return true;
  if (/failed to fetch|networkerror|network request failed|load failed|timeout|fetch failed/.test(message)) {
    return true;
  }
  const status = typeof e.status === 'number' ? e.status : 0;
  if (status === 0 && !e.code) return true;
  if (status === 408 || status === 429 || status >= 500) return true;
  // У PostgREST-ошибок есть код ('42501', '23505', 'PGRST116' …) — это постоянные ошибки
  return false;
}

export function describeSyncError(err: unknown): string {
  const e = err as { code?: string; message?: string };
  if (e?.code === '42501' || /row-level security/i.test(e?.message ?? '')) {
    return 'Недостаточно прав для этого изменения — оно отменено.';
  }
  if (e?.message) return e.message;
  return 'Не удалось сохранить изменение на сервере.';
}

/** Выполняет один элемент очереди. Бросает ошибку, если сервер её вернул. */
export async function runSyncItem(supabase: SupabaseClient, item: SyncQueueItem): Promise<void> {
  let res: { error: unknown } | null = null;
  switch (item.op) {
    case 'upsert_format':
      res = await supabase.from('formats').upsert(item.payload);
      break;
    case 'upsert_client':
      res = await supabase.from('clients').upsert(item.payload);
      break;
    case 'upsert_person':
      res = await supabase.from('people').upsert(item.payload);
      break;
    case 'upsert_contact':
      res = await supabase.from('contacts').upsert(item.payload);
      break;
    case 'upsert_shoot':
      res = await supabase.from('shoots').upsert(item.payload);
      break;
    case 'update_shoot':
      // Частичное обновление: не перетирает чужие параллельные правки
      // и работает для ролей без права INSERT (оператор/автор).
      res = await supabase.from('shoots').update(item.payload.patch).eq('id', item.payload.id);
      break;
    case 'add_history':
      res = await supabase.from('shoot_history').insert(item.payload);
      break;
  }
  if (res?.error) throw res.error;
}

export interface QueueRunResult {
  remaining: SyncQueueItem[];
  rejected: Array<{ item: SyncQueueItem; error: unknown }>;
}

/** Прогоняет очередь по порядку: сетевые ошибки останавливают прогон, серверные — отбрасывают элемент. */
export async function runSyncQueue(
  items: SyncQueueItem[],
  run: (item: SyncQueueItem) => Promise<void>
): Promise<QueueRunResult> {
  const rejected: QueueRunResult['rejected'] = [];
  for (let i = 0; i < items.length; i++) {
    try {
      await run(items[i]);
    } catch (error) {
      if (isTransientSyncError(error)) {
        return { remaining: items.slice(i), rejected };
      }
      rejected.push({ item: items[i], error });
    }
  }
  return { remaining: [], rejected };
}
