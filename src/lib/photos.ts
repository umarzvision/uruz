import { useEffect, useState } from 'preact/hooks';
import type { PersonEntity } from '../types/domain';
import { getSupabaseClient } from './supabase';

export const AVATARS_BUCKET = 'avatars';
const SIZE = 320;

/** Квадратная обрезка по центру и сжатие до 320×320 JPEG — фото весит ~20–40 КБ. */
export async function resizePhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Нужна картинка (JPG, PNG или WEBP)');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось открыть фото (HEIC сначала сохраните как JPG)'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не поддерживает обработку фото');
    ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не удалось сжать фото'))), 'image/jpeg', 0.85)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Загружает фото сотрудника и возвращает значение для person.photo_path. */
export async function uploadPersonPhoto(personId: string, file: File): Promise<string> {
  const blob = await resizePhoto(file);
  const supabase = getSupabaseClient();
  if (!supabase) return blobToDataUrl(blob); // демо-режим
  const path = `people/${personId}-${Date.now().toString(36)}.jpg`;
  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) {
    throw new Error(
      /bucket not found/i.test(error.message)
        ? 'Хранилище фото ещё не настроено (нужна миграция 008).'
        : `Не удалось загрузить фото: ${error.message}`
    );
  }
  urlCache.delete(path);
  return path;
}

export async function deletePersonPhoto(path: string): Promise<void> {
  if (!path || path.startsWith('data:')) return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.storage.from(AVATARS_BUCKET).remove([path]);
}

// Подписанные ссылки на фото (бакет приватный): одна пачка на всех, кэш на 50 минут
const urlCache = new Map<string, { url: string; expires: number }>();
const listeners = new Set<() => void>();
let pending: Set<string> = new Set();
let timer: number | null = null;

function flush() {
  timer = null;
  const paths = Array.from(pending);
  pending = new Set();
  const supabase = getSupabaseClient();
  if (!supabase || paths.length === 0) return;
  supabase.storage
    .from(AVATARS_BUCKET)
    .createSignedUrls(paths, 3600)
    .then(({ data }) => {
      const expires = Date.now() + 50 * 60_000;
      for (const item of data ?? []) {
        if (item.path && item.signedUrl) urlCache.set(item.path, { url: item.signedUrl, expires });
      }
      listeners.forEach((fn) => fn());
    })
    .catch(() => undefined);
}

function request(path: string) {
  pending.add(path);
  if (timer === null) timer = window.setTimeout(flush, 30);
}

/** Ссылка на фото сотрудника или null (тогда показываем инициалы). */
export function usePersonPhoto(person: PersonEntity | null | undefined): string | null {
  const [, setTick] = useState(0);
  const path = person?.photo_path ?? '';

  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  const cached = path && !path.startsWith('data:') ? urlCache.get(path) : undefined;
  const fresh = cached && cached.expires > Date.now();

  useEffect(() => {
    if (path && !path.startsWith('data:') && !fresh) request(path);
  }, [path, fresh]);

  if (!path) return null;
  if (path.startsWith('data:')) return path;
  return fresh ? cached!.url : null;
}
