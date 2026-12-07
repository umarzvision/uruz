import { useState } from 'preact/hooks';
import {
  IMPORTANCE_META,
  PRIORITY_META,
  SHOOT_STATUSES,
  type AttachmentLink,
  type Shoot,
  type ShootImportance,
  type ShootPriority,
  type ShootStatus,
} from '../types/domain';
import { buildMapUrl, MAP_PROVIDERS } from '../lib/maps';
import { buildTelHref, buildTelegramPhoneHref, buildWhatsAppHref } from '../lib/phone';
import {
  buildShootIcs,
  downloadTextFile,
  formatShareSummary,
  getStatusMeta,
  resolveShootEntities,
} from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { deleteAttachmentFile, uploadAttachments } from '../lib/attachments';
import { AttachmentList, AttachmentPicker } from './Attachments';
import { PersonAvatar } from './PersonAvatar';
import {
  formatDayDate,
  formatShortDateTime,
  shootLanguageLabel,
  statusLabel,
  translateChangeLine,
  useI18n,
} from '../lib/i18n';
import { useContentTranslation } from '../lib/contentTranslation';
import { formatRussianDate } from '../lib/time';
import { Dialog } from './Dialog';
import type { EntityTarget } from './EntityDrawer';
import { ShootEditModal, type ShootEditFocus } from './ShootEditModal';
import { describeShootChanges } from '../lib/shootEdit';
import { Icon, CameraIcon, MicIcon, PinIcon } from './Icons';

interface ShootDetailsProps {
  shoot: Shoot | null;
  onClose: () => void;
  onOpenEntity: (target: EntityTarget) => void;
  onJumpToDate: (dateStr: string) => void;
  onSelectShoot: (shoot: Shoot) => void;
  embedded?: boolean;
}

export function ShootDetailsPanel({
  shoot,
  onClose,
  onOpenEntity,
  onJumpToDate,
  onSelectShoot,
  embedded = false,
}: ShootDetailsProps) {
  const {
    data,
    mapProvider,
    setMapProvider,
    updateShoot,
    duplicateShoot,
    deleteShoot,
    acceptShootOrder,
    applyFormatChecklistToShoot,
    conflictsByShoot,
    canEditShoot,
    canManageTeam,
    isDemoMode,
  } = useApp();
  const { lang, t } = useI18n();
  const liveForTr = shoot ? data.shoots.find((s) => s.id === shoot.id) ?? shoot : null;
  const tr = useContentTranslation(
    lang === 'tg' && !isDemoMode,
    liveForTr
      ? [
          liveForTr.topic,
          data.formats.find((f) => f.id === liveForTr.format_id)?.name ?? '',
          liveForTr.landmark,
          liveForTr.notes,
          data.contacts.find((c) => c.id === liveForTr.contact_id)?.role ?? '',
          ...liveForTr.checklist.map((c) => c.text),
        ]
      : []
  );

  const [showRaw, setShowRaw] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [showPhoneActions, setShowPhoneActions] = useState(false);
  const [editState, setEditState] = useState<{ mode: 'edit' | 'reschedule'; focus?: ShootEditFocus } | null>(null);
  const [newCheckItem, setNewCheckItem] = useState('');
  const [toast, setToast] = useState('');

  if (!shoot) return null;

  const liveShoot = data.shoots.find((s) => s.id === shoot.id) ?? shoot;
  const resolved = resolveShootEntities(liveShoot, data);
  const status = getStatusMeta(liveShoot.status);
  const history = data.history.filter((h) => h.shoot_id === liveShoot.id);
  const shootConflicts = conflictsByShoot.get(liveShoot.id) ?? [];
  const canEditShoots = canEditShoot(liveShoot);
  const openEdit = (focus?: ShootEditFocus) => setEditState({ mode: 'edit', focus });
  const editBtn = (focus: ShootEditFocus, label: string) =>
    canEditShoots ? (
      <button
        type="button"
        class="de-edit-btn"
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          openEdit(focus);
        }}
      >
        <Icon name="edit" />
      </button>
    ) : null;

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2200);
  };

  const copyText = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      triggerHaptic(8);
      flashToast(msg);
    } catch {
      flashToast(t('Не удалось скопировать'));
    }
  };

  const handleShareSummary = async () => {
    const summaryText = formatShareSummary(resolved);
    if (navigator.share) {
      try {
        await navigator.share({ title: liveShoot.topic, text: summaryText });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await copyText(summaryText, t('Саммари скопировано'));
  };

  const handleExportIcs = () => {
    const ics = buildShootIcs(resolved);
    downloadTextFile(`shoot-${liveShoot.date || 'uruz'}.ics`, ics);
    flashToast(t('Файл .ics скачан'));
  };

  const handleToggleChecklist = async (itemId: string) => {
    const updated = liveShoot.checklist.map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item
    );
    await updateShoot(liveShoot.id, { checklist: updated }, 'checklist_updated');
  };

  const handleAddCheckItem = async (e: Event) => {
    e.preventDefault();
    if (!newCheckItem.trim()) return;
    const updated = [
      ...liveShoot.checklist,
      { id: `chk-${Date.now()}`, text: newCheckItem.trim(), done: false },
    ];
    setNewCheckItem('');
    await updateShoot(liveShoot.id, { checklist: updated }, 'checklist_updated');
  };

  const body = (
    <div class="details-wrap">
      {toast && <div class="inline-toast">{toast}</div>}

      {liveShoot.status === 'draft' && canManageTeam && (
        <div class="accept-order-banner">
          <span>{t('Заявка ожидает подтверждения')}</span>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            onClick={async () => {
              await acceptShootOrder(liveShoot.id);
              flashToast(t('Заявка принята, менеджеру отправлено уведомление'));
            }}
          >
            <Icon name="check" /> {t('Принять заявку')}
          </button>
        </div>
      )}

      {shootConflicts.length > 0 && (
        <div class="conflict-banner" role="alert">
          <strong><Icon name="warning" /> {t('Конфликт расписания:')}</strong>
          {shootConflicts.map((c, idx) => (
            <div key={idx} class="conflict-row">
              <span>
                {c.personName}:{' '}
                {c.kind === 'overlap' ? t('пересечение') : t('пауза {n} мин', { n: c.gapMinutes })}{' '}
                {t('с')} «{tr(c.otherShoot.topic)}» ({c.otherShoot.time_start})
              </span>
              <button
                type="button"
                class="inline-link-pill"
                onClick={() => onSelectShoot(c.otherShoot)}
              >
                {t('Открыть')}
              </button>
            </div>
          ))}
          {canEditShoots && (
            <div class="conflict-actions">
              <button type="button" class="btn btn-sm btn-secondary" onClick={() => openEdit('time')}>
                <Icon name="clock" /> {t('Изменить время')}
              </button>
              <button type="button" class="btn btn-sm btn-ghost" onClick={() => openEdit('people')}>
                <Icon name="users" /> {t('Сменить людей')}
              </button>
            </div>
          )}
        </div>
      )}

      <div class="details-top-badges">
        {resolved.format ? (
          <button
            type="button"
            class="entity-chip"
            style={{ '--pill-color': resolved.format.color } as Record<string, string>}
            onClick={() => onOpenEntity({ kind: 'format', id: resolved.format!.id })}
          >
            <Icon name="clapper" /> {tr(resolved.format.name)}
          </button>
        ) : canEditShoots ? (
          <button type="button" class="entity-chip entity-chip--add" onClick={() => openEdit('format')}>
            ＋ {t('Формат')}
          </button>
        ) : (
          <span class="entity-chip entity-chip--muted">{t('Формат не указан')}</span>
        )}

        {resolved.client ? (
          <button
            type="button"
            class="entity-chip"
            onClick={() => onOpenEntity({ kind: 'client', id: resolved.client!.id })}
          >
            <Icon name="building" /> {resolved.client.name}
          </button>
        ) : (
          canEditShoots && (
            <button type="button" class="entity-chip entity-chip--add" onClick={() => openEdit('client')}>
              ＋ {t('Заказчик')}
            </button>
          )
        )}

        {canEditShoots && (
          <button type="button" class="entity-chip entity-chip--edit" onClick={() => openEdit()}>
            <Icon name="edit" /> {t('Изменить')}
          </button>
        )}
      </div>

      {embedded && (
        <h2 class="details-embedded-title">
          {tr(liveShoot.topic)}
          {editBtn('topic', t('Изменить тему'))}
        </h2>
      )}

      {/* Clickable core entities */}
      <div class="details-entities">
        <div class="detail-row-with-edit">
        <button
          type="button"
          class="detail-entity-row"
          onClick={() => {
            if (liveShoot.date) {
              onJumpToDate(liveShoot.date);
              if (!embedded) onClose();
            }
          }}
        >
          <span class="de-icon" aria-hidden="true"><Icon name="date" /></span>
          <span class="de-content">
            <span class="de-label">{t('Дата и время')}</span>
            <span class="de-value">
              {lang === 'tg'
                ? formatDayDate(liveShoot.date, lang)
                : formatRussianDate(liveShoot.date, { withYear: true, withWeekday: true })}
              {liveShoot.time_start ? ` · ${liveShoot.time_start}` : ''}
              {liveShoot.time_end ? `–${liveShoot.time_end}` : ''}
            </span>
          </span>
          {liveShoot.date && <span class="de-arrow" aria-hidden="true">{t('Календарь')} ›</span>}
        </button>
        {editBtn('date', t('Изменить дату и время'))}
        </div>

        {!liveShoot.address && canEditShoots && (
          <button type="button" class="detail-entity-row detail-entity-row--add" onClick={() => openEdit('address')}>
            <span class="de-icon"><PinIcon size={20} /></span>
            <span class="de-content">
              <span class="de-value">＋ {t('Адрес')}</span>
            </span>
          </button>
        )}

        {liveShoot.address && (
          <div class="detail-entity-group">
            <div class="detail-row-with-edit">
            <button
              type="button"
              class="detail-entity-row"
              onClick={() => setShowMapPicker((v) => !v)}
            >
              <span class="de-icon"><PinIcon size={20} /></span>
              <span class="de-content">
                <span class="de-label">{t('Адрес')}</span>
                <span class="de-value">
                  {liveShoot.address}
                  {liveShoot.landmark && <span class="meta-muted"> ({tr(liveShoot.landmark)})</span>}
                </span>
              </span>
              <span class="de-arrow" aria-hidden="true">{t('Карты')} ›</span>
            </button>
            {editBtn('address', t('Изменить адрес'))}
            </div>
            {showMapPicker && (
              <div class="sub-action-bar">
                {MAP_PROVIDERS.map((p) => (
                  <a
                    key={p.id}
                    href={buildMapUrl(liveShoot.address, liveShoot.landmark, p.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    class={`btn btn-sm ${mapProvider === p.id ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setMapProvider(p.id)}
                  >
                    {p.label}
                  </a>
                ))}
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  onClick={() =>
                    copyText(
                      [liveShoot.address, liveShoot.landmark ? `(${liveShoot.landmark})` : '']
                        .filter(Boolean)
                        .join(' '),
                      t('Адрес скопирован')
                    )
                  }
                >
                  {t('Копировать')}
                </button>
              </div>
            )}
          </div>
        )}

        <div class="detail-entity-row detail-entity-row--static">
          <span class="de-icon" aria-hidden="true"><Icon name="speaker" /></span>
          <span class="de-content">
            <span class="de-label">{t('Язык съёмки')}</span>
            {canEditShoots ? (
              <input
                aria-label={t('Язык съёмки')}
                type="text"
                list="anjom-det-languages"
                class="inline-lang-input"
                value={liveShoot.language ?? ''}
                placeholder="Таджикский / Русский…"
                onBlur={(e) => {
                  const val = (e.target as HTMLInputElement).value.trim();
                  if (val !== (liveShoot.language ?? '')) {
                    updateShoot(liveShoot.id, { language: val }, 'updated');
                  }
                }}
              />
            ) : (
              <span class="de-value">{shootLanguageLabel(liveShoot.language, lang) || t('Не указан')}</span>
            )}
            <datalist id="anjom-det-languages">
              <option value="Таджикский" />
              <option value="Русский" />
              <option value="Русский / Таджикский" />
              <option value="Английский" />
              <option value="Узбекский" />
            </datalist>
          </span>
        </div>

        <div class="detail-entity-row detail-entity-row--static">
          <span class="de-icon"><MicIcon size={20} /></span>
          <span class="de-content">
            <span class="de-label">{t('Авторы')}</span>
            <span class="de-chips">
              {resolved.hosts.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  class="inline-link-pill"
                  onClick={() => onOpenEntity({ kind: 'person', id: h.id })}
                >
                  {h.full_name}
                </button>
              ))}
              {resolved.hosts.length === 0 && <span class="meta-muted">{t('не назначен')}</span>}
            </span>
          </span>
          {canEditShoots && data.people.length > 0 && (
            <select
              aria-label="Добавить автора"
              class="inline-assign-select"
              value=""
              onChange={(e) => {
                const pid = (e.target as HTMLSelectElement).value;
                if (!pid) return;
                const next = liveShoot.host_ids.includes(pid)
                  ? liveShoot.host_ids.filter((id) => id !== pid)
                  : [...liveShoot.host_ids, pid];
                updateShoot(liveShoot.id, { host_ids: next }, 'updated');
              }}
            >
              <option value="">± Автор</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {liveShoot.host_ids.includes(p.id) && <Icon name="check" />} {p.full_name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div class="detail-entity-row detail-entity-row--static">
          <span class="de-icon"><CameraIcon size={20} /></span>
          <span class="de-content">
            <span class="de-label">{t('Операторы')}</span>
            <span class="de-chips">
              {resolved.operators.map((op) => (
                <button
                  key={op.id}
                  type="button"
                  class="inline-link-pill"
                  onClick={() => onOpenEntity({ kind: 'person', id: op.id })}
                >
                  {op.full_name}
                </button>
              ))}
              {resolved.operators.length === 0 && <span class="meta-muted">{t('не назначен')}</span>}
            </span>
          </span>
          {canEditShoots && data.people.length > 0 && (
            <select
              aria-label="Добавить или убрать оператора"
              class="inline-assign-select"
              value=""
              onChange={(e) => {
                const pid = (e.target as HTMLSelectElement).value;
                if (!pid) return;
                const cur = liveShoot.operator_ids ?? [];
                const next = cur.includes(pid)
                  ? cur.filter((id) => id !== pid)
                  : [...cur, pid];
                updateShoot(liveShoot.id, { operator_ids: next }, 'updated');
              }}
            >
              <option value="">± Оператор</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {(liveShoot.operator_ids ?? []).includes(p.id) && <Icon name="check" />} {p.full_name}
                </option>
              ))}
            </select>
          )}
        </div>

        {liveShoot.crew.length > 0 && (
          <div class="detail-entity-row detail-entity-row--static">
            <span class="de-icon"><CameraIcon size={20} /></span>
            <span class="de-content">
              <span class="de-label">{t('Съёмочная группа')}</span>
              <span class="de-value">
                {liveShoot.crew.map((c) => `${c.role}: ${c.name}`).join(' · ')}
              </span>
            </span>
          </div>
        )}

        {!resolved.contact && canEditShoots && (
          <button type="button" class="detail-entity-row detail-entity-row--add" onClick={() => openEdit('contact')}>
            <span class="de-icon" aria-hidden="true"><Icon name="phone" /></span>
            <span class="de-content">
              <span class="de-value">＋ {t('Контакт')}</span>
            </span>
          </button>
        )}

        {resolved.contact && (
          <div class="detail-entity-group">
            <div class="detail-row-with-edit">
            <button
              type="button"
              class="detail-entity-row"
              onClick={() => setShowPhoneActions((v) => !v)}
            >
              <span class="de-icon" aria-hidden="true"><Icon name="phone" /></span>
              <span class="de-content">
                <span class="de-label">
                  {t('Контакт')} · {[resolved.contact.name, tr(resolved.contact.role ?? '')].filter(Boolean).join(', ')}
                </span>
                <span class="de-value">{resolved.contact.phone || t('Без номера')}</span>
              </span>
              <span class="de-arrow" aria-hidden="true">{t('Связаться')} ›</span>
            </button>
            {editBtn('contact', t('Изменить контакт'))}
            </div>
            {showPhoneActions && resolved.contact.phone && (
              <div class="sub-action-bar">
                <a href={buildTelHref(resolved.contact.phone)} class="btn btn-sm btn-primary">
                  {t('Позвонить')}
                </a>
                <a
                  href={buildWhatsAppHref(resolved.contact.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-sm btn-secondary"
                >
                  WhatsApp
                </a>
                <a
                  href={buildTelegramPhoneHref(resolved.contact.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-sm btn-secondary"
                >
                  Telegram
                </a>
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  onClick={() => copyText(resolved.contact!.phone, t('Номер скопирован'))}
                >
                  {t('Копировать')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <AcknowledgementsBlock shoot={liveShoot} />

      {/* Status, Priority, Importance */}
      <div class="details-controls-card">
        <div class="control-group">
          <span class="control-label">{t('Статус')}</span>
          <div class="pill-scroller">
            {SHOOT_STATUSES.map((st) => (
              <button
                key={st.id}
                type="button"
                class={`status-choice ${liveShoot.status === st.id ? 'is-active' : ''}`}
                style={{ '--pill-color': st.color } as Record<string, string>}
                disabled={!canEditShoots}
                onClick={() => updateShoot(liveShoot.id, { status: st.id as ShootStatus }, 'status_changed')}
              >
                <span class="status-dot" />
                {statusLabel(st.id as ShootStatus, lang)}
              </button>
            ))}
          </div>
        </div>

        <div class="form-grid-2">
          <div class="control-group">
            <span class="control-label">{t('Приоритет')}</span>
            <div class="segmented">
              {(Object.keys(PRIORITY_META) as ShootPriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={!canEditShoots}
                  class={`seg-btn ${liveShoot.priority === p ? 'is-active' : ''}`}
                  onClick={() => updateShoot(liveShoot.id, { priority: p }, 'priority_changed')}
                >
                  <span class="matrix-dot" style={{ backgroundColor: PRIORITY_META[p].color }} />
                  {t(PRIORITY_META[p].label)}
                </button>
              ))}
            </div>
          </div>

          <div class="control-group">
            <span class="control-label">{t('Важность')}</span>
            <div class="segmented">
              {(Object.keys(IMPORTANCE_META) as ShootImportance[]).map((imp) => (
                <button
                  key={imp}
                  type="button"
                  disabled={!canEditShoots}
                  class={`seg-btn ${liveShoot.importance === imp ? 'is-active' : ''}`}
                  onClick={() => updateShoot(liveShoot.id, { importance: imp }, 'importance_changed')}
                >
                  {IMPORTANCE_META[imp].star ? (
                    <>
                      <Icon name="star" /> VIP
                    </>
                  ) : (
                    t(IMPORTANCE_META[imp].label)
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Checklist */}
      <div class="details-block">
        <div class="details-footer-links" style={{ marginBottom: '8px' }}>
          <h3 class="entity-section-title" style={{ margin: 0 }}>{t('Чек-лист')}</h3>
          {resolved.format && resolved.format.default_checklist.length > 0 && (
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              onClick={() => applyFormatChecklistToShoot(liveShoot.id, resolved.format!.id)}
            >
              + {t('Шаблон')} «{tr(resolved.format.name)}»
            </button>
          )}
        </div>
        {liveShoot.checklist.length > 0 && (
          <ul class="checklist-ul">
            {liveShoot.checklist.map((item) => (
              <li key={item.id}>
                <label class={`checklist-item ${item.done ? 'is-done' : ''}`}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => handleToggleChecklist(item.id)}
                  />
                  <span>{tr(item.text)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <form class="inline-add-form" onSubmit={handleAddCheckItem}>
          <input
            type="text"
            value={newCheckItem}
            onInput={(e) => setNewCheckItem((e.target as HTMLInputElement).value)}
            placeholder={t('Добавить пункт чек-листа…')}
          />
          <button type="submit" class="btn btn-sm btn-secondary">
            ＋
          </button>
        </form>
      </div>

      <ShootAttachmentsBlock shoot={liveShoot} canEdit={canEditShoots} />

      {/* Notes & Editing Deadline */}
      <div class="details-block">
        <div class="form-grid-2" style={{ marginBottom: '10px' }}>
          <div class="field-box">
            <label for="det-deadline">{t('Дедлайн монтажа (сдачи)')}</label>
            <input
              id="det-deadline"
              type="date"
              disabled={!canEditShoots}
              value={liveShoot.deadline_edit ?? ''}
              onChange={(e) =>
                updateShoot(
                  liveShoot.id,
                  { deadline_edit: (e.target as HTMLInputElement).value || null },
                  'updated'
                )
              }
            />
          </div>
        </div>
        <h3 class="entity-section-title">{t('Примечания')}</h3>
        <textarea
          class="notes-textarea"
          rows={3}
          value={liveShoot.notes}
          onBlur={(e) => {
            const val = (e.target as HTMLTextAreaElement).value;
            if (val !== liveShoot.notes) {
              updateShoot(liveShoot.id, { notes: val }, 'notes_updated');
            }
          }}
          placeholder={t('Добавить заметку для команды…')}
        />
      </div>

      {/* Actions */}
      <div class="details-actions-grid">
        <button type="button" class="btn btn-sm btn-secondary" onClick={handleShareSummary}>
          <Icon name="share" /> {t('Поделиться')}
        </button>
        <button type="button" class="btn btn-sm btn-secondary" onClick={handleExportIcs}>
          <Icon name="calendar" /> {t('В календарь (.ics)')}
        </button>
        {canEditShoots && (
          <>
            <button
              type="button"
              class="btn btn-sm btn-secondary"
              onClick={async () => {
                const copy = await duplicateShoot(liveShoot);
                onSelectShoot(copy);
                flashToast(t('Создан черновик-копия'));
              }}
            >
              ⧉ {t('Дублировать')}
            </button>
            <button type="button" class="btn btn-sm btn-secondary" onClick={() => openEdit()}>
              <Icon name="edit" /> {t('Редактировать')}
            </button>
            <button
              type="button"
              class="btn btn-sm btn-secondary"
              onClick={() => setEditState({ mode: 'reschedule' })}
            >
              <Icon name="clock" /> {t('Перенести')}
            </button>
            {liveShoot.status !== 'cancelled' && (
              <button
                type="button"
                class="btn btn-sm btn-danger-ghost"
                onClick={async () => {
                  const reason = window.prompt(t('Отменить съёмку? Группа получит уведомление.\nПричина (необязательно):'), '');
                  if (reason === null) return;
                  await updateShoot(liveShoot.id, { status: 'cancelled' }, 'cancelled', {
                    reason: reason.trim() || undefined,
                  });
                  flashToast(t('Съёмка отменена'));
                }}
              >
                {t('Отменить')}
              </button>
            )}
            <button
              type="button"
              class="btn btn-sm btn-danger-ghost"
              onClick={async () => {
                if (!window.confirm(t('Удалить «{topic}»? Её можно будет восстановить из корзины в течение 30 дней.', { topic: liveShoot.topic }))) return;
                await deleteShoot(liveShoot.id);
                onClose();
              }}
            >
              {t('Удалить')}
            </button>
          </>
        )}
      </div>

      {/* Raw text & History */}
      <div class="details-footer-links">
        {liveShoot.raw_text && (
          <button type="button" class="btn btn-sm btn-ghost" onClick={() => setShowRaw((v) => !v)}>
            {t(showRaw ? 'Скрыть оригинал' : 'Оригинал саммари')}
          </button>
        )}
        <span class="meta-muted">{t('Статус')}: {statusLabel(liveShoot.status, lang)}</span>
      </div>

      {showRaw && liveShoot.raw_text && (
        <pre class="raw-text-box">{liveShoot.raw_text}</pre>
      )}

      {history.length > 0 && (
        <details class="history-details">
          <summary>{t('История изменений')} ({history.length})</summary>
          <ul class="history-list">
            {history.slice(0, 20).map((h) => {
              const lines = describeShootChanges(h.changes ?? {}, data);
              const reason = typeof h.changes?._reason === 'string' ? h.changes._reason : '';
              return (
                <li key={h.id}>
                  <strong>{h.changed_by_name}</strong> · {t(formatHistoryAction(h.action))} ·{' '}
                  <span class="meta-muted">
                    {formatShortDateTime(h.created_at, lang)}
                  </span>
                  {(lines.length > 0 || reason) && (
                    <ul class="history-changes">
                      {lines.map((l) => (
                        <li key={l}>{translateChangeLine(lang, l)}</li>
                      ))}
                      {reason && <li>{t('Причина')}: {reason}</li>}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );

  const editModal = editState && (
    <ShootEditModal
      open
      shoot={liveShoot}
      mode={editState.mode}
      focus={editState.focus}
      onClose={() => setEditState(null)}
      onSaved={flashToast}
    />
  );

  if (embedded) {
    return (
      <div class="details-embedded-card">
        {body}
        {editModal}
      </div>
    );
  }

  return (
    <>
      <Dialog
        open={Boolean(shoot)}
        onClose={onClose}
        title={tr(liveShoot.topic)}
        subtitle={[resolved.format?.name ? tr(resolved.format.name) : '', resolved.client?.name].filter(Boolean).join(' · ')}
      >
        {body}
      </Dialog>
      {editModal}
    </>
  );
}

function formatHistoryAction(action: string): string {
  const map: Record<string, string> = {
    created: 'создал(а) съёмку',
    created_draft: 'создал(а) черновик',
    status_changed: 'изменил(а) статус',
    priority_changed: 'изменил(а) приоритет',
    importance_changed: 'изменил(а) важность',
    checklist_updated: 'обновил(а) чек-лист',
    notes_updated: 'обновил(а) примечания',
    rescheduled: 'перенёс(ла) съёмку',
    edited: 'отредактировал(а) съёмку',
    updated: 'обновил(а) съёмку',
    accepted: 'принял(а) заявку',
    acknowledged: 'подтвердил(а) получение задания',
    attachments_added: 'добавил(а) файлы',
    attachments_removed: 'удалил(а) файл',
    restored: 'восстановил(а) съёмку',
    cancelled: 'отменил(а) съёмку',
    duplicated: 'дублировал(а) съёмку',
    deleted: 'удалил(а) съёмку',
  };
  return map[action] ?? 'обновил(а)';
}

function ShootAttachmentsBlock({ shoot, canEdit }: { shoot: Shoot; canEdit: boolean }) {
  const { updateShoot, currentProfile, isDemoMode } = useApp();
  const { t } = useI18n();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attachments = shoot.attachments ?? [];

  if (!canEdit && attachments.length === 0) return null;

  const handleUpload = async () => {
    if (files.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const uploaded = await uploadAttachments(files, {
        folder: `shoots/${shoot.id}`,
        uploadedBy: currentProfile?.id ?? null,
      });
      await updateShoot(shoot.id, { attachments: [...attachments, ...uploaded] }, 'attachments_added');
      setFiles([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Не удалось загрузить файлы'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (att: AttachmentLink) => {
    if (!window.confirm(t('Удалить файл «{name}»?', { name: att.label }))) return;
    await updateShoot(
      shoot.id,
      { attachments: attachments.filter((a) => (a.id || a.label) !== (att.id || att.label)) },
      'attachments_removed'
    );
    await deleteAttachmentFile(att).catch(() => undefined);
  };

  return (
    <div class="details-block">
      <h3 class="entity-section-title">{t('Материалы от заказчика')}</h3>
      {attachments.length === 0 && <p class="meta-muted">{t('Пресс-релизы, инфо и другие файлы пока не прикреплены.')}</p>}
      <AttachmentList attachments={attachments} onRemove={canEdit ? handleRemove : undefined} />
      {canEdit && (
        <>
          <AttachmentPicker
            files={files}
            onChange={setFiles}
            demo={isDemoMode}
            disabled={busy}
            existingCount={attachments.length}
          />
          {files.length > 0 && (
            <button type="button" class="btn btn-sm btn-primary" disabled={busy} onClick={handleUpload}>
              {busy ? t('Загружаем…') : t('Загрузить ({n})', { n: files.length })}
            </button>
          )}
          {error && <p class="form-error"><Icon name="warning" /> {error}</p>}
        </>
      )}
    </div>
  );
}

/** Кто из группы подтвердил, что получил задание (видно всем; админу — для контроля). */
export function AcknowledgementsBlock({ shoot }: { shoot: Shoot }) {
  const { data } = useApp();
  const { lang, t } = useI18n();
  const ids = Array.from(new Set([...(shoot.operator_ids ?? []), ...shoot.host_ids]));
  if (ids.length === 0 || shoot.status === 'draft') return null;
  const acks = shoot.acknowledgements ?? {};
  return (
    <div class="ack-block">
      <span class="control-label">{t('Получили задание')}</span>
      <div class="ack-list">
        {ids.map((id) => {
          const person = data.people.find((p) => p.id === id);
          if (!person) return null;
          const at = acks[id];
          const time = at ? formatShortDateTime(at, lang) : '';
          return (
            <span key={id} class={`ack-chip ${at ? 'is-done' : ''}`}>
              <PersonAvatar person={person} size={22} />
              {person.full_name.split(' ')[0]}
              <span class="ack-state">{at ? (
                  <>
                    <Icon name="check" /> {time}
                  </>
                ) : (
                  t('ещё не подтвердил')
                )}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
