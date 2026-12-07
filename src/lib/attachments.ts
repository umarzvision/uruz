import { translate, type Lang } from './i18n';
import type { IconName } from '../components/Icons';
import type { AttachmentLink } from '../types/domain';
import { getSupabaseClient } from './supabase';

export const ATTACHMENTS_BUCKET = 'attachments';
export const MAX_ATTACHMENT_MB = 25;
/** В демо-режиме файлы хранятся прямо в браузере, поэтому лимит меньше. */
export const MAX_DEMO_ATTACHMENT_MB = 2;
export const MAX_ATTACHMENTS_PER_SHOOT = 10;

/** Что можно прикрепить: документы, таблицы, презентации, картинки, архивы, аудио/видео-фрагменты. */
export const ATTACHMENT_ACCEPT = [
  '.pdf', '.doc', '.docx', '.rtf', '.odt', '.txt', '.md',
  '.xls', '.xlsx', '.csv', '.ods',
  '.ppt', '.pptx', '.key', '.odp',
  '.jpg', '.jpeg', '.png', '.webp', '.heic', '.gif', '.svg',
  '.zip', '.rar', '.7z',
  '.mp3', '.m4a', '.wav', '.mp4', '.mov',
].join(',');

const BLOCKED_EXT = /\.(exe|bat|cmd|com|msi|scr|js|vbs|ps1|sh|apk|dmg|pkg|jar|html?)$/i;

export function formatFileSize(bytes = 0): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.0', '')} МБ`;
}

export function fileIcon(name: string): IconName {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['pdf'].includes(ext)) return 'doc';
  if (['doc', 'docx', 'rtf', 'odt', 'txt', 'md'].includes(ext)) return 'doc';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'sheet';
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext)) return 'doc';
  if (['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif', 'svg'].includes(ext)) return 'image';
  if (['zip', 'rar', '7z'].includes(ext)) return 'archive';
  if (['mp3', 'm4a', 'wav'].includes(ext)) return 'audio';
  if (['mp4', 'mov'].includes(ext)) return 'video';
  return 'clip';
}

/** Проверяет файлы перед загрузкой. Возвращает текст ошибки или null. */
export function validateAttachmentFiles(
  files: File[],
  existingCount: number,
  demo: boolean,
  lang: Lang = 'ru'
): string | null {
  if (existingCount + files.length > MAX_ATTACHMENTS_PER_SHOOT) {
    return translate(lang, 'Можно прикрепить не больше {n} файлов к одной съёмке.', { n: MAX_ATTACHMENTS_PER_SHOOT });
  }
  const limitMb = demo ? MAX_DEMO_ATTACHMENT_MB : MAX_ATTACHMENT_MB;
  for (const f of files) {
    if (BLOCKED_EXT.test(f.name)) return translate(lang, 'Файл «{name}» нельзя прикрепить (исполняемый файл).', { name: f.name });
    if (f.size > limitMb * 1024 * 1024) {
      return translate(lang, demo ? 'Файл «{name}» больше {mb} МБ (лимит демо-режима).' : 'Файл «{name}» больше {mb} МБ.', {
        name: f.name,
        mb: limitMb,
      });
    }
    if (f.size === 0) return translate(lang, 'Файл «{name}» пустой.', { name: f.name });
  }
  return null;
}

function randomId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Загружает файлы. В командном режиме — в приватный бакет Supabase Storage
 * (путь из UUID: кириллица в ключах Storage не поддерживается, оригинальное имя хранится в метаданных).
 * В демо-режиме — data:-ссылки в локальном хранилище.
 */
export async function uploadAttachments(
  files: File[],
  opts: { folder: string; uploadedBy: string | null }
): Promise<AttachmentLink[]> {
  const supabase = getSupabaseClient();
  const nowIso = new Date().toISOString();
  const results: AttachmentLink[] = [];
  for (const file of files) {
    const id = randomId();
    const ext = (file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const base: AttachmentLink = {
      id,
      label: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
      uploaded_at: nowIso,
      uploaded_by: opts.uploadedBy,
    };
    if (supabase) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('Нет интернета — файлы можно прикрепить только онлайн.');
      }
      const path = `${opts.folder}/${id}${ext ? `.${ext}` : ''}`;
      const { error } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file, {
        contentType: base.type,
        upsert: false,
      });
      if (error) {
        throw new Error(
          /bucket not found/i.test(error.message)
            ? 'Хранилище файлов ещё не настроено (нужна миграция 007).'
            : `Не удалось загрузить «${file.name}»: ${error.message}`
        );
      }
      results.push({ ...base, path });
    } else {
      results.push({ ...base, url: await readAsDataUrl(file) });
    }
  }
  return results;
}

/** Ссылка для открытия/скачивания: временная подписанная ссылка на 1 час. */
export async function getAttachmentUrl(att: AttachmentLink, download = false): Promise<string> {
  if (att.path) {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase не подключён');
    const { data, error } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .createSignedUrl(att.path, 3600, download ? { download: att.label } : undefined);
    if (error || !data?.signedUrl) throw new Error(error?.message || 'Файл недоступен');
    return data.signedUrl;
  }
  if (att.url) return att.url;
  throw new Error('У вложения нет ссылки');
}

export async function deleteAttachmentFile(att: AttachmentLink): Promise<void> {
  if (!att.path) return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.storage.from(ATTACHMENTS_BUCKET).remove([att.path]);
}
