import { useMemo, useState } from 'preact/hooks';
import { buildTelHref } from '../lib/phone';
import { normalizeEntityKey } from '../lib/storage';
import { useApp } from '../lib/store';
import { Dialog } from './Dialog';
import type { EntityTarget } from './EntityDrawer';
import { PersonAvatar, PersonPhotoEditor } from './PersonAvatar';
import { Icon } from './Icons';

interface DirectoriesModalProps {
  open: boolean;
  onClose: () => void;
  onOpenEntity: (target: EntityTarget) => void;
}

export function DirectoriesModal({ open, onClose, onOpenEntity }: DirectoriesModalProps) {
  const {
    data,
    canEditShoots,
    upsertClient,
    mergeClients,
    upsertFormat,
    upsertPerson,
    mergePeople,
    upsertContact,
  } = useApp();

  const [tab, setTab] = useState<'clients' | 'formats' | 'people' | 'contacts'>('clients');
  const [notice, setNotice] = useState('');

  // Client add / merge state
  const [newClientName, setNewClientName] = useState('');
  const [mergeSourceClient, setMergeSourceClient] = useState('');
  const [mergeTargetClient, setMergeTargetClient] = useState('');

  // Format edit/add state
  const [editingFormatId, setEditingFormatId] = useState<string | null>(null);
  const [fmtName, setFmtName] = useState('');
  const [fmtColor, setFmtColor] = useState('#F97316');
  const [fmtChecklist, setFmtChecklist] = useState('');

  // Person add / merge state
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonRole, setNewPersonRole] = useState('Оператор');
  const [newPersonPhone, setNewPersonPhone] = useState('');
  const [newPersonHost, setNewPersonHost] = useState(false);
  const [newPersonOperator, setNewPersonOperator] = useState(true);
  const [mergeSourcePerson, setMergeSourcePerson] = useState('');
  const [mergeTargetPerson, setMergeTargetPerson] = useState('');

  // Contact add state
  const [newContactName, setNewContactName] = useState('');
  const [newContactRole, setNewContactRole] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactClientId, setNewContactClientId] = useState('');

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2400);
  };

  // Detect potential duplicate clients automatically
  const duplicateClientPairs = useMemo(() => {
    const pairs: Array<{ a: (typeof data.clients)[number]; b: (typeof data.clients)[number] }> = [];
    for (let i = 0; i < data.clients.length; i++) {
      for (let j = i + 1; j < data.clients.length; j++) {
        const ka = data.clients[i].normalized_name || normalizeEntityKey(data.clients[i].name);
        const kb = data.clients[j].normalized_name || normalizeEntityKey(data.clients[j].name);
        if (ka && kb && (ka === kb || (ka.length >= 4 && kb.length >= 4 && (ka.includes(kb) || kb.includes(ka))))) {
          pairs.push({ a: data.clients[i], b: data.clients[j] });
        }
      }
    }
    return pairs;
  }, [data.clients]);

  const handleAddClient = async (e: Event) => {
    e.preventDefault();
    if (!newClientName.trim()) return;
    await upsertClient({ name: newClientName.trim() });
    setNewClientName('');
    flash('Заказчик добавлен');
  };

  const handleMergeClients = async () => {
    if (!mergeSourceClient || !mergeTargetClient || mergeSourceClient === mergeTargetClient) return;
    await mergeClients(mergeSourceClient, mergeTargetClient);
    setMergeSourceClient('');
    setMergeTargetClient('');
    flash('Заказчики объединены');
  };

  const handleSaveFormat = async (e: Event) => {
    e.preventDefault();
    if (!fmtName.trim()) return;
    const items = fmtChecklist
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    await upsertFormat({
      id: editingFormatId ?? undefined,
      name: fmtName.trim(),
      color: fmtColor,
      default_checklist: items,
    });
    setEditingFormatId(null);
    setFmtName('');
    setFmtColor('#F97316');
    setFmtChecklist('');
    flash('Формат и шаблон чек-листа сохранены');
  };

  const handleAddPerson = async (e: Event) => {
    e.preventDefault();
    if (!newPersonName.trim()) return;
    await upsertPerson({
      full_name: newPersonName.trim(),
      role_label: newPersonRole.trim() || (newPersonOperator ? 'Оператор' : 'Автор'),
      phone: newPersonPhone.trim(),
      is_host: newPersonHost,
      is_operator: newPersonOperator,
    });
    setNewPersonName('');
    setNewPersonPhone('');
    flash('Сотрудник добавлен');
  };

  const handleMergePeople = async () => {
    if (!mergeSourcePerson || !mergeTargetPerson || mergeSourcePerson === mergeTargetPerson) return;
    await mergePeople(mergeSourcePerson, mergeTargetPerson);
    setMergeSourcePerson('');
    setMergeTargetPerson('');
    flash('Профили сотрудников объединены');
  };

  const handleAddContact = async (e: Event) => {
    e.preventDefault();
    if (!newContactName.trim()) return;
    await upsertContact({
      name: newContactName.trim(),
      role: newContactRole.trim(),
      phone: newContactPhone.trim(),
      client_id: newContactClientId || null,
    });
    setNewContactName('');
    setNewContactRole('');
    setNewContactPhone('');
    flash('Контакт добавлен');
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Справочники и дубли"
      subtitle="Заказчики, форматы, шаблоны чек-листов, команда"
      variant="sheet"
    >
      {notice && <div class="inline-toast" style={{ marginBottom: '10px' }}>{notice}</div>}

      <div class="segmented" style={{ marginBottom: '14px' }}>
        <button type="button" class={`seg-btn ${tab === 'clients' ? 'is-active' : ''}`} onClick={() => setTab('clients')}>
          Заказчики ({data.clients.length})
        </button>
        <button type="button" class={`seg-btn ${tab === 'formats' ? 'is-active' : ''}`} onClick={() => setTab('formats')}>
          Форматы ({data.formats.length})
        </button>
        <button type="button" class={`seg-btn ${tab === 'people' ? 'is-active' : ''}`} onClick={() => setTab('people')}>
          Команда ({data.people.length})
        </button>
        <button type="button" class={`seg-btn ${tab === 'contacts' ? 'is-active' : ''}`} onClick={() => setTab('contacts')}>
          Контакты ({data.contacts.length})
        </button>
      </div>

      {tab === 'clients' && (
        <div class="settings-stack">
          {duplicateClientPairs.length > 0 && canEditShoots && (
            <div class="review-warnings">
              <strong>Похожие заказчики (возможные дубли):</strong>
              {duplicateClientPairs.map(({ a, b }) => (
                <div key={`${a.id}-${b.id}`} class="dup-pair-row">
                  <span>«{b.name}» → «{a.name}»</span>
                  <button
                    type="button"
                    class="btn btn-sm btn-secondary"
                    onClick={async () => {
                      await mergeClients(b.id, a.id);
                      flash(`Объединено в «${a.name}»`);
                    }}
                  >
                    Объединить
                  </button>
                </div>
              ))}
            </div>
          )}

          {canEditShoots && (
            <form class="inline-add-form" onSubmit={handleAddClient}>
              <input
                type="text"
                value={newClientName}
                onInput={(e) => setNewClientName((e.target as HTMLInputElement).value)}
                placeholder="Новый заказчик…"
              />
              <button type="submit" class="btn btn-sm btn-primary">＋</button>
            </form>
          )}

          <div class="entity-list">
            {data.clients.map((c) => {
              const count = data.shoots.filter((s) => s.client_id === c.id).length;
              return (
                <button
                  key={c.id}
                  type="button"
                  class="entity-row entity-row--btn"
                  onClick={() => {
                    onClose();
                    onOpenEntity({ kind: 'client', id: c.id });
                  }}
                >
                  <span>
                    <strong>{c.name}</strong>
                    <span class="meta-muted"> · съёмок: {count}</span>
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>

          {canEditShoots && data.clients.length >= 2 && (
            <div class="settings-card">
              <h3 class="entity-section-title">Объединить дубли заказчиков</h3>
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="merge-src-cli">Удалить (дубль)</label>
                  <select
                    id="merge-src-cli"
                    value={mergeSourceClient}
                    onChange={(e) => setMergeSourceClient((e.target as HTMLSelectElement).value)}
                  >
                    <option value="">Выберите…</option>
                    {data.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div class="field-box">
                  <label for="merge-tgt-cli">Перенести все съёмки в</label>
                  <select
                    id="merge-tgt-cli"
                    value={mergeTargetClient}
                    onChange={(e) => setMergeTargetClient((e.target as HTMLSelectElement).value)}
                  >
                    <option value="">Выберите…</option>
                    {data.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                style={{ marginTop: '8px' }}
                disabled={!mergeSourceClient || !mergeTargetClient || mergeSourceClient === mergeTargetClient}
                onClick={handleMergeClients}
              >
                Объединить заказчиков
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'formats' && (
        <div class="settings-stack">
          <div class="entity-list">
            {data.formats.map((f) => {
              const count = data.shoots.filter((s) => s.format_id === f.id).length;
              return (
                <div key={f.id} class="entity-row">
                  <button
                    type="button"
                    class="entity-row-link"
                    onClick={() => {
                      onClose();
                      onOpenEntity({ kind: 'format', id: f.id });
                    }}
                  >
                    <span class="status-dot" style={{ backgroundColor: f.color }} />
                    <strong>{f.name}</strong>
                    <span class="meta-muted"> · {count} съёмок · {f.default_checklist.length} п. чек-листа</span>
                  </button>
                  {canEditShoots && (
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      onClick={() => {
                        setEditingFormatId(f.id);
                        setFmtName(f.name);
                        setFmtColor(f.color);
                        setFmtChecklist(f.default_checklist.join('\n'));
                      }}
                    >
                      Править
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {canEditShoots && (
            <form class="settings-card" onSubmit={handleSaveFormat}>
              <h3 class="entity-section-title">
                {editingFormatId ? 'Редактировать формат и чек-лист' : 'Новый формат съёмки'}
              </h3>
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="fmt-name">Название формата</label>
                  <input
                    id="fmt-name"
                    type="text"
                    required
                    value={fmtName}
                    onInput={(e) => setFmtName((e.target as HTMLInputElement).value)}
                    placeholder="Напр.: Дежурный по городу"
                  />
                </div>
                <div class="field-box">
                  <label for="fmt-color">Цвет метки</label>
                  <input
                    id="fmt-color"
                    type="color"
                    value={fmtColor}
                    onInput={(e) => setFmtColor((e.target as HTMLInputElement).value)}
                    style={{ height: '42px', padding: '4px' }}
                  />
                </div>
              </div>
              <div class="field-box" style={{ marginTop: '8px' }}>
                <label for="fmt-chk">Шаблон чек-листа (каждый пункт с новой строки)</label>
                <textarea
                  id="fmt-chk"
                  rows={4}
                  value={fmtChecklist}
                  onInput={(e) => setFmtChecklist((e.target as HTMLTextAreaElement).value)}
                  placeholder={'Петлички и рекордер\nСтендап-план\nСценарий'}
                />
              </div>
              <div class="settings-row-actions" style={{ marginTop: '10px' }}>
                <button type="submit" class="btn btn-sm btn-primary">
                  {editingFormatId ? 'Сохранить формат' : 'Добавить формат'}
                </button>
                {editingFormatId && (
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onClick={() => {
                      setEditingFormatId(null);
                      setFmtName('');
                      setFmtChecklist('');
                    }}
                  >
                    Отмена
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      )}

      {tab === 'people' && (
        <div class="settings-stack">
          {canEditShoots && (
            <p class="meta-muted">Нажмите на кружок <Icon name="photo" />, чтобы загрузить фото. Нажмите на имя, чтобы изменить имя, роль, телефон или удалить тестовую запись.</p>
          )}
          <div class="entity-list">
            {data.people.map((p) => {
              const count = data.shoots.filter(
                (s) =>
                  s.host_ids.includes(p.id) ||
                  (s.operator_ids ?? []).includes(p.id) ||
                  s.crew.some((c) => c.person_id === p.id)
              ).length;
              return (
                <div key={p.id} class="entity-row entity-row--person">
                  {canEditShoots ? <PersonPhotoEditor person={p} /> : <PersonAvatar person={p} size={40} />}
                  <button
                    type="button"
                    class="entity-row-open"
                    onClick={() => {
                      onClose();
                      onOpenEntity({ kind: 'person', id: p.id });
                    }}
                  >
                    <span>
                      <strong>{p.full_name}</strong>
                      <span class="meta-muted"> · {p.role_label} · съёмок: {count}</span>
                    </span>
                    <span aria-hidden="true">›</span>
                  </button>
                </div>
              );
            })}
          </div>

          {canEditShoots && (
            <form class="settings-card" onSubmit={handleAddPerson}>
              <h3 class="entity-section-title">Добавить оператора или автора</h3>
              <div class="form-grid-3">
                <div class="field-box">
                  <label for="per-name">Имя</label>
                  <input
                    id="per-name"
                    type="text"
                    required
                    value={newPersonName}
                    onInput={(e) => setNewPersonName((e.target as HTMLInputElement).value)}
                    placeholder="Фарход Каримов"
                  />
                </div>
                <div class="field-box">
                  <label for="per-role">Роль</label>
                  <input
                    id="per-role"
                    type="text"
                    value={newPersonRole}
                    onInput={(e) => setNewPersonRole((e.target as HTMLInputElement).value)}
                    placeholder="Оператор / Автор"
                  />
                </div>
                <div class="field-box">
                  <label for="per-phone">Телефон</label>
                  <input
                    id="per-phone"
                    type="tel"
                    value={newPersonPhone}
                    onInput={(e) => setNewPersonPhone((e.target as HTMLInputElement).value)}
                    placeholder="+992 ..."
                  />
                </div>
              </div>
              <div class="settings-row-actions" style={{ marginTop: '8px' }}>
                <label class="checklist-item">
                  <input
                    type="checkbox"
                    checked={newPersonOperator}
                    onChange={(e) => setNewPersonOperator((e.target as HTMLInputElement).checked)}
                  />
                  <span>Оператор</span>
                </label>
                <label class="checklist-item">
                  <input
                    type="checkbox"
                    checked={newPersonHost}
                    onChange={(e) => setNewPersonHost((e.target as HTMLInputElement).checked)}
                  />
                  <span>Автор</span>
                </label>
              </div>
              <button type="submit" class="btn btn-sm btn-primary" style={{ marginTop: '8px' }}>
                Добавить сотрудника
              </button>
            </form>
          )}

          {canEditShoots && data.people.length >= 2 && (
            <div class="settings-card">
              <h3 class="entity-section-title">Объединить дубли сотрудников</h3>
              <div class="form-grid-2">
                <select
                  aria-label="Дубль сотрудника"
                  value={mergeSourcePerson}
                  onChange={(e) => setMergeSourcePerson((e.target as HTMLSelectElement).value)}
                >
                  <option value="">Удалить (дубль)…</option>
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </select>
                <select
                  aria-label="Основной профиль сотрудника"
                  value={mergeTargetPerson}
                  onChange={(e) => setMergeTargetPerson((e.target as HTMLSelectElement).value)}
                >
                  <option value="">Перенести в…</option>
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                style={{ marginTop: '8px' }}
                disabled={!mergeSourcePerson || !mergeTargetPerson || mergeSourcePerson === mergeTargetPerson}
                onClick={handleMergePeople}
              >
                Объединить
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'contacts' && (
        <div class="settings-stack">
          <div class="entity-list">
            {data.contacts.map((c) => {
              const cli = data.clients.find((x) => x.id === c.client_id);
              return (
                <div key={c.id} class="entity-row">
                  <div>
                    <strong>{c.name}</strong>
                    {c.role && <span class="meta-muted"> · {c.role}</span>}
                    {cli && <div class="meta-muted">{cli.name}</div>}
                  </div>
                  {c.phone && (
                    <a href={buildTelHref(c.phone)} class="btn btn-sm btn-secondary">
                      <Icon name="phone" /> {c.phone}
                    </a>
                  )}
                </div>
              );
            })}
          </div>

          {canEditShoots && (
            <form class="settings-card" onSubmit={handleAddContact}>
              <h3 class="entity-section-title">Добавить контакт заказчика</h3>
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="cnt-name">Имя</label>
                  <input
                    id="cnt-name"
                    type="text"
                    required
                    value={newContactName}
                    onInput={(e) => setNewContactName((e.target as HTMLInputElement).value)}
                    placeholder="Азиза"
                  />
                </div>
                <div class="field-box">
                  <label for="cnt-role">Должность</label>
                  <input
                    id="cnt-role"
                    type="text"
                    value={newContactRole}
                    onInput={(e) => setNewContactRole((e.target as HTMLInputElement).value)}
                    placeholder="PR-менеджер"
                  />
                </div>
                <div class="field-box">
                  <label for="cnt-phone">Телефон</label>
                  <input
                    id="cnt-phone"
                    type="tel"
                    value={newContactPhone}
                    onInput={(e) => setNewContactPhone((e.target as HTMLInputElement).value)}
                    placeholder="+992 44 444 8888"
                  />
                </div>
                <div class="field-box">
                  <label for="cnt-client">Заказчик</label>
                  <select
                    id="cnt-client"
                    value={newContactClientId}
                    onChange={(e) => setNewContactClientId((e.target as HTMLSelectElement).value)}
                  >
                    <option value="">Без привязки</option>
                    {data.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="submit" class="btn btn-sm btn-primary" style={{ marginTop: '10px' }}>
                Сохранить контакт
              </button>
            </form>
          )}
        </div>
      )}
    </Dialog>
  );
}
