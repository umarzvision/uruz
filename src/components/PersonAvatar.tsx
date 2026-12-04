import { useRef, useState } from 'preact/hooks';
import type { PersonEntity } from '../types/domain';
import { deletePersonPhoto, uploadPersonPhoto, usePersonPhoto } from '../lib/photos';
import { useApp } from '../lib/store';
import { Icon } from './Icons';

const AVATAR_COLORS = ['#F25C19', '#2563EB', '#16A34A', '#9333EA', '#DB2777', '#0891B2', '#CA8A04', '#4B5563'];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function avatarColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** Фото сотрудника, а пока его нет — цветной кружок с инициалами. */
export function PersonAvatar({ person, size = 44 }: { person: PersonEntity; size?: number }) {
  const photo = usePersonPhoto(person);
  const [broken, setBroken] = useState(false);
  const style = { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.36)}px` };
  if (photo && !broken) {
    return (
      <img
        class="person-avatar person-avatar--photo"
        src={photo}
        alt=""
        aria-hidden="true"
        style={style}
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span
      class="person-avatar"
      style={{ ...style, backgroundColor: avatarColor(person.id) }}
      aria-hidden="true"
    >
      {initials(person.full_name)}
    </span>
  );
}

/** Аватар с кнопкой загрузки/замены фото — для админа в справочнике «Команда». */
export function PersonPhotoEditor({ person }: { person: PersonEntity }) {
  const { upsertPerson } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const old = person.photo_path ?? '';
      const path = await uploadPersonPhoto(person.id, file);
      await upsertPerson({ ...person, photo_path: path });
      if (old && old !== path) await deletePersonPhoto(old).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить фото');
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async () => {
    const old = person.photo_path ?? '';
    await upsertPerson({ ...person, photo_path: '' });
    await deletePersonPhoto(old).catch(() => undefined);
  };

  return (
    <span class="photo-editor" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        class="photo-editor-btn"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        title={person.photo_path ? 'Заменить фото' : 'Загрузить фото'}
        aria-label={`${person.photo_path ? 'Заменить' : 'Загрузить'} фото: ${person.full_name}`}
      >
        <PersonAvatar person={person} size={40} />
        <span class="photo-editor-badge" aria-hidden="true">
          {busy ? '…' : <Icon name="photo" />}
        </span>
      </button>
      {person.photo_path && !busy && (
        <button type="button" class="photo-editor-remove" onClick={removePhoto} title="Убрать фото">
          <Icon name="close" />
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        class="visually-hidden"
        tabIndex={-1}
        onChange={(e) => {
          const input = e.target as HTMLInputElement;
          handleFile(input.files?.[0]);
          input.value = '';
        }}
      />
      {error && <span class="inline-warn photo-editor-error">{error}</span>}
    </span>
  );
}
