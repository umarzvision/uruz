import { useState } from 'preact/hooks';
import type { PersonEntity } from '../types/domain';
import { useApp } from '../lib/store';
import { PersonPhotoEditor } from './PersonAvatar';
import { Icon } from './Icons';

type Kind = 'operator' | 'author' | 'both';

function kindOf(p: PersonEntity): Kind {
  if (p.is_operator && p.is_host) return 'both';
  return p.is_operator ? 'operator' : 'author';
}

const KIND_LABEL: Record<Kind, string> = {
  operator: 'Оператор',
  author: 'Автор',
  both: 'Оператор и автор',
};

/** Карточка редактирования сотрудника: фото, имя, роль, телефон, удаление. Только для админа. */
export function PersonEditCard({
  person,
  shootCount,
  onDeleted,
}: {
  person: PersonEntity;
  shootCount: number;
  onDeleted: () => void;
}) {
  const { upsertPerson, deletePerson, data } = useApp();
  const [name, setName] = useState(person.full_name);
  const [phone, setPhone] = useState(person.phone ?? '');
  const [kind, setKind] = useState<Kind>(kindOf(person));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const linked = data.profiles.some((p) => p.person_id === person.id);
  const dirty = name.trim() !== person.full_name || phone !== (person.phone ?? '') || kind !== kindOf(person);

  const save = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await upsertPerson({
        ...person,
        full_name: name.trim(),
        phone,
        is_operator: kind !== 'author',
        is_host: kind !== 'operator',
        role_label: KIND_LABEL[kind],
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await deletePerson(person.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить');
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  const canDelete = shootCount === 0 && !linked;

  return (
    <form class="settings-card person-edit" onSubmit={save}>
      <div class="person-edit-head">
        <PersonPhotoEditor person={person} />
        <p class="meta-muted">Нажмите на кружок <Icon name="photo" />, чтобы загрузить или заменить фото.</p>
      </div>
      <div class="form-grid-3">
        <div class="field-box">
          <label for="pe-name">Имя</label>
          <input id="pe-name" type="text" required value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </div>
        <div class="field-box">
          <label for="pe-kind">Роль</label>
          <select id="pe-kind" value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as Kind)}>
            <option value="operator">Оператор</option>
            <option value="author">Автор</option>
            <option value="both">Оператор и автор</option>
          </select>
        </div>
        <div class="field-box">
          <label for="pe-phone">Телефон</label>
          <input id="pe-phone" type="tel" value={phone} placeholder="+992 ..." onInput={(e) => setPhone((e.target as HTMLInputElement).value)} />
        </div>
      </div>
      {error && <p class="inline-warn">{error}</p>}
      <div class="settings-row-actions" style={{ marginTop: '8px' }}>
        <button type="submit" class="btn btn-sm btn-primary" disabled={busy || !dirty}>
          {saved ? (
            <>
              <Icon name="check" /> Сохранено
            </>
          ) : (
            'Сохранить'
          )}
        </button>
        {canDelete &&
          (confirmDelete ? (
            <>
              <button type="button" class="btn btn-sm btn-danger-ghost" disabled={busy} onClick={remove}>
                Да, удалить навсегда
              </button>
              <button type="button" class="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(false)}>
                Отмена
              </button>
            </>
          ) : (
            <button type="button" class="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" /> Удалить из списка
            </button>
          ))}
      </div>
      {!canDelete && (
        <p class="meta-muted" style={{ marginTop: '6px' }}>
          {linked
            ? 'Это имя привязано к аккаунту сотрудника, поэтому удалить его нельзя.'
            : 'У этого имени есть съёмки. Если это дубль — объедините его с правильным в «Справочниках».'}
        </p>
      )}
    </form>
  );
}
