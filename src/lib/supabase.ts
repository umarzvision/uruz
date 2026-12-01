import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const URL_KEY = 'anjom_supabase_url';
const ANON_KEY = 'anjom_supabase_anon_key';

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getSupabaseConfig(): { url: string; anonKey: string; fromEnv: boolean } {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (envUrl && envKey && !envUrl.includes('your-project-id')) {
    return { url: envUrl, anonKey: envKey, fromEnv: true };
  }
  try {
    const localUrl = (localStorage.getItem(URL_KEY) ?? '').trim();
    const localKey = (localStorage.getItem(ANON_KEY) ?? '').trim();
    if (localUrl && localKey) {
      return { url: localUrl, anonKey: localKey, fromEnv: false };
    }
  } catch {
    // ignore storage errors
  }
  return { url: '', anonKey: '', fromEnv: false };
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getSupabaseConfig();
  return Boolean(url && anonKey);
}

export function saveRuntimeSupabaseConfig(url: string, anonKey: string): void {
  try {
    if (url.trim() && anonKey.trim()) {
      localStorage.setItem(URL_KEY, url.trim());
      localStorage.setItem(ANON_KEY, anonKey.trim());
    } else {
      localStorage.removeItem(URL_KEY);
      localStorage.removeItem(ANON_KEY);
    }
    cachedClient = null;
    cachedSignature = '';
  } catch {
    // ignore
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) return null;
  const sig = `${url}|${anonKey}`;
  if (cachedClient && cachedSignature === sig) return cachedClient;

  cachedClient = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 5,
      },
    },
  });
  cachedSignature = sig;
  return cachedClient;
}
