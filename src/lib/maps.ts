import type { MapProvider } from '../types/domain';

const MAP_PREF_KEY = 'anjom_map_provider';

export function getSavedMapProvider(): MapProvider {
  try {
    const v = localStorage.getItem(MAP_PREF_KEY);
    if (v === '2gis' || v === 'yandex' || v === 'google') return v;
  } catch {
    // ignore storage access issues
  }
  return '2gis';
}

export function saveMapProvider(provider: MapProvider): void {
  try {
    localStorage.setItem(MAP_PREF_KEY, provider);
  } catch {
    // ignore
  }
}

export function buildMapUrl(address: string, landmark: string, provider: MapProvider): string {
  const query = encodeURIComponent(
    [address, landmark ? `ориентир ${landmark}` : 'Душанбе'].filter(Boolean).join(', ')
  );
  switch (provider) {
    case '2gis':
      return `https://2gis.tj/dushanbe/search/${query}`;
    case 'yandex':
      return `https://yandex.ru/maps/?text=${query}`;
    case 'google':
      return `https://www.google.com/maps/search/?api=1&query=${query}`;
  }
}

export const MAP_PROVIDERS: Array<{ id: MapProvider; label: string }> = [
  { id: '2gis', label: '2ГИС' },
  { id: 'yandex', label: 'Яндекс Карты' },
  { id: 'google', label: 'Google Maps' },
];
