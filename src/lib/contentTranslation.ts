import { useEffect, useState } from 'preact/hooks';
import { getSupabaseClient } from './supabase';

/**
 * Перевод содержимого заявок (тема, формат, примечания, должность контакта) на таджикский.
 * Переводит Claude через Edge Function parse-summary (mode: 'translate'), результаты кэшируются
 * на устройстве, чтобы один и тот же текст переводился только один раз.
 */

const CACHE_KEY = 'anjom_tg_translations_v1';
const MAX_CACHE = 500;

let cache: Record<string, string> | null = null;
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function loadCache(): Record<string, string> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Record<string, string>;
  } catch {
    cache = {};
  }
  return cache!;
}

function saveCache() {
  if (!cache) return;
  const keys = Object.keys(cache);
  if (keys.length > MAX_CACHE) {
    for (const k of keys.slice(0, keys.length - MAX_CACHE)) delete cache[k];
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // переполнение хранилища — просто не кэшируем
  }
}

/** Похоже ли на текст, который вообще стоит переводить (не номер, не пусто, уже не таджикский). */
function needsTranslation(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return false;
  if (!/[а-яё]/i.test(t)) return false; // нет кириллицы — бренд/латиница/цифры
  if (/[ғӣқӯҳҷ]/i.test(t)) return false; // уже по-таджикски
  return true;
}

async function requestTranslations(texts: string[]): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase || !navigator.onLine) return;
  const key = texts.join('\u0001');
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke('parse-summary', {
        body: { mode: 'translate', texts, target: 'tg' },
      });
      if (error) return;
      const out = (data as { translations?: string[] })?.translations;
      if (!Array.isArray(out) || out.length !== texts.length) return;
      const c = loadCache();
      texts.forEach((src, i) => {
        if (typeof out[i] === 'string' && out[i].trim()) c[src] = out[i].trim();
      });
      saveCache();
      listeners.forEach((fn) => fn());
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

/**
 * Возвращает функцию tr(text): перевод на таджикский, если он уже есть, иначе оригинал.
 * Недостающие переводы запрашиваются одним пакетом в фоне.
 */
export function useContentTranslation(enabled: boolean, texts: string[]): (text: string) => string {
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  const unique = Array.from(new Set(texts.map((t) => (t ?? '').trim()).filter(needsTranslation)));
  const signature = unique.join('\u0001');

  useEffect(() => {
    if (!enabled || unique.length === 0) return;
    const c = loadCache();
    const missing = unique.filter((t) => !c[t]).slice(0, 30);
    if (missing.length > 0) void requestTranslations(missing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, signature]);

  return (text: string) => {
    if (!enabled || !text) return text;
    return loadCache()[text.trim()] ?? text;
  };
}
