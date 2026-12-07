import { useRef, useState } from 'preact/hooks';
import type { AttachmentLink } from '../types/domain';
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_MB,
  MAX_DEMO_ATTACHMENT_MB,
  fileIcon,
  formatFileSize,
  getAttachmentUrl,
  validateAttachmentFiles,
} from '../lib/attachments';
import { useI18n } from '../lib/i18n';
import { Icon } from './Icons';

interface PickerProps {
  files: File[];
  onChange: (files: File[]) => void;
  demo: boolean;
  disabled?: boolean;
  existingCount?: number;
}

/** Выбор файлов до отправки: кнопка + перетаскивание, список с удалением. */
export function AttachmentPicker({ files, onChange, demo, disabled, existingCount = 0 }: PickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const { lang, t } = useI18n();

  const addFiles = (list: FileList | File[] | null) => {
    if (!list) return;
    const incoming = Array.from(list).filter(
      (f) => !files.some((x) => x.name === f.name && x.size === f.size)
    );
    const err = validateAttachmentFiles(incoming, existingCount + files.length, demo, lang);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    onChange([...files, ...incoming]);
  };

  return (
    <div
      class={`attach-picker ${dragOver ? 'is-dragover' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (!disabled) addFiles(e.dataTransfer?.files ?? null);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        class="visually-hidden"
        tabIndex={-1}
        onChange={(e) => {
          const input = e.target as HTMLInputElement;
          addFiles(input.files);
          input.value = '';
        }}
      />
      <button
        type="button"
        class="btn btn-sm btn-secondary"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <Icon name="clip" /> {t('Прикрепить файлы')}
      </button>
      <span class="attach-hint">
        {t('Пресс-релиз, инфо, логотипы от заказчика')} · {t('до {mb} МБ', { mb: demo ? MAX_DEMO_ATTACHMENT_MB : MAX_ATTACHMENT_MB })}
      </span>

      {files.length > 0 && (
        <ul class="attach-list">
          {files.map((f, idx) => (
            <li key={`${f.name}-${f.size}`} class="attach-item">
              <span class="attach-icon" aria-hidden="true">
                <Icon name={fileIcon(f.name)} />
              </span>
              <span class="attach-name">{f.name}</span>
              <span class="attach-size">{formatFileSize(f.size)}</span>
              <button
                type="button"
                class="attach-remove"
                aria-label={`${t('Убрать')} ${f.name}`}
                disabled={disabled}
                onClick={() => onChange(files.filter((_, i) => i !== idx))}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p class="inline-warn">{error}</p>}
    </div>
  );
}

interface ListProps {
  attachments: AttachmentLink[];
  onRemove?: (att: AttachmentLink) => void;
  compact?: boolean;
}

/** Сохранённые вложения съёмки: открыть / скачать (подписанная ссылка на 1 час). */
export function AttachmentList({ attachments, onRemove, compact }: ListProps) {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  if (attachments.length === 0) return null;

  const open = async (att: AttachmentLink, download: boolean) => {
    const key = att.id || att.label;
    setBusyId(key);
    setError('');
    // Окно открываем сразу (иначе Safari блокирует всплывающее окно после await)
    const win = download ? null : window.open('', '_blank');
    try {
      const url = await getAttachmentUrl(att, download);
      if (download) {
        const a = document.createElement('a');
        a.href = url;
        a.download = att.label;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch (e) {
      win?.close();
      setError(t(e instanceof Error ? e.message : 'Не удалось открыть файл'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div class={`attach-saved ${compact ? 'is-compact' : ''}`}>
      <ul class="attach-list">
        {attachments.map((att) => {
          const key = att.id || att.label;
          return (
            <li key={key} class="attach-item" onClick={(e) => e.stopPropagation()}>
              <span class="attach-icon" aria-hidden="true">
                <Icon name={fileIcon(att.label)} />
              </span>
              <button
                type="button"
                class="attach-name attach-name--link"
                onClick={() => open(att, false)}
                disabled={busyId === key}
                title={t('Открыть')}
              >
                {att.label}
              </button>
              {!compact && att.size ? <span class="attach-size">{formatFileSize(att.size)}</span> : null}
              <button
                type="button"
                class="attach-remove"
                aria-label={`${t('Скачать')} ${att.label}`}
                title={t('Скачать')}
                onClick={() => open(att, true)}
                disabled={busyId === key}
              >
                ⬇
              </button>
              {onRemove && (
                <button
                  type="button"
                  class="attach-remove"
                  aria-label={`${t('Удалить')} ${att.label}`}
                  title={t('Удалить')}
                  onClick={() => onRemove(att)}
                >
                  <Icon name="close" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p class="inline-warn">{error}</p>}
    </div>
  );
}
