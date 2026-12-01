import type { ThemeMode } from '../types/domain';

const STORAGE_KEY = 'color-scheme';

export function getStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // ignore
  }
  return 'auto';
}

export function applyTheme(mode: ThemeMode): void {
  try {
    if (mode === 'auto') {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, mode);
    }
  } catch {
    // ignore
  }

  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = mode === 'auto' ? 'light dark' : mode;
  }

  // Update theme-color meta for mobile browser chrome
  const resolvedDark =
    mode === 'dark' ||
    (mode === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.content = resolvedDark ? '#111113' : '#FFFFFF';
  }
}

export function getSystemPrefersDark(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}
