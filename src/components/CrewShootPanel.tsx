import { useState } from 'preact/hooks';
import type { Shoot } from '../types/domain';
import { useContentTranslation } from '../lib/contentTranslation';
import { formatDayDate, useI18n } from '../lib/i18n';
import { buildTelegramPhoneHref, buildWhatsAppHref } from '../lib/phone';
import { resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { isAssignedTo, isAttendStatus } from '../lib/upcoming';
import { useShootActions } from '../lib/useShootActions';
import { CrewAck } from './CrewAck';
import type { CrewKind } from './CrewView';
import { Dialog } from './Dialog';
import type { EntityTarget } from './EntityDrawer';
import { Icon } from './Icons';
import { AcknowledgementsBlock, ShootHistory } from './ShootDetailsModal';
import { StagePill, TaskCard } from './TaskCard';

interface CrewShootPanelProps {
  shoot: Shoot | null;
  kind: CrewKind;
  onClose: () => void;
  onOpenEntity: (target: EntityTarget) => void;
  onSelectShoot: (shoot: Shoot) => void;
  /** На компьютере карточка стоит в правой колонке, на телефоне открывается поверх экрана */
  embedded?: boolean;
}

/**
 * Открытая съёмка у оператора и автора — та же карточка, что на главной.
 * Ниже кнопки «Получил»: кто подтвердил, а чек-лист и всё редкое спрятаны под «Подробнее».
 */
export function CrewShootPanel({
  shoot,
  kind,
  onClose,
  onOpenEntity,
  onSelectShoot,
  embedded = false,
}: CrewShootPanelProps) {
  const { data, currentProfile, conflictsByShoot, isDemoMode } = useApp();
  const { lang, t } = useI18n();
  const live = shoot ? data.shoots.find((s) => s.id === shoot.id) ?? shoot : null;
  const actions = useShootActions(live);
  const tr = useContentTranslation(
    lang === 'tg' && !isDemoMode,
    live
      ? [
          live.topic,
          data.formats.find((f) => f.id === live.format_id)?.name ?? '',
          live.landmark,
          live.notes,
          data.contacts.find((c) => c.id === live.contact_id)?.role ?? '',
          ...live.checklist.map((c) => c.text),
        ]
      : []
  );

  if (!live) return null;

  // Чек-лист и примечание база даёт менять только в своих съёмках — в чужих они для чтения
  const mine = isAssignedTo(live, currentProfile?.person_id);
  // Только свои накладки: чужие решает админ
  const myConflicts = (conflictsByShoot.get(live.id) ?? []).filter((c) => c.personId === currentProfile?.person_id);

  const card = (
    <>
      {myConflicts.length > 0 && (
        <div class="conflict-banner task-conflict" role="alert">
          <strong>
            <Icon name="warning" /> {t('Конфликт расписания:')}
          </strong>
          {myConflicts.map((c) => (
            <div key={c.otherShoot.id} class="conflict-row">
              <span>
                {c.kind === 'overlap' ? t('пересечение') : t('пауза {n} мин', { n: c.gapMinutes })} {t('с')} «
                {tr(c.otherShoot.topic)}» ({c.otherShoot.time_start})
              </span>
              <button type="button" class="inline-link-pill" onClick={() => onSelectShoot(c.otherShoot)}>
                {t('Открыть')}
              </button>
            </div>
          ))}
        </div>
      )}
      <TaskCard shoot={live} kind={kind} tr={tr} onOpenPerson={(id) => onOpenEntity({ kind: 'person', id })}>
        <CrewAck shoot={live} />

        <div class="task-section">
          <AcknowledgementsBlock shoot={live} />
          {/* Обычную принятую съёмку не подписываем, об остальном (перенесена, в пути) говорим */}
          {isAttendStatus(live.status) && live.status !== 'confirmed' && <StagePill status={live.status} />}
        </div>
        <TaskMore shoot={live} canEdit={mine} tr={tr} actions={actions} />
      </TaskCard>
    </>
  );

  if (embedded) return card;

  return (
    <Dialog key={live.id} open onClose={onClose} title={tr(live.topic)} variant="card">
      {card}
    </Dialog>
  );
}

/** Редкое: переписка с контактом, примечание, чек-лист, отправка, оригинал заявки, история. */
function TaskMore({
  shoot,
  canEdit,
  tr,
  actions,
}: {
  shoot: Shoot;
  canEdit: boolean;
  tr: (text: string) => string;
  actions: ReturnType<typeof useShootActions>;
}) {
  const { data, applyFormatChecklistToShoot } = useApp();
  const { lang, t } = useI18n();
  const [newItem, setNewItem] = useState('');
  const { contact, format } = resolveShootEntities(shoot, data);

  return (
    <details class="task-more">
      <summary>
        {t('Подробнее')}
        <Icon name="chevron" size={20} />
      </summary>

      {contact?.phone && (
        <div class="task-more-block">
          <span class="bento-label">{t('Контакт')}</span>
          <span>
            {[contact.name, tr(contact.role ?? '')].filter(Boolean).join(', ')}
            <strong class="task-more-phone">{contact.phone}</strong>
          </span>
          <div class="task-more-actions">
            <a href={buildWhatsAppHref(contact.phone)} target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary">
              WhatsApp
            </a>
            <a
              href={buildTelegramPhoneHref(contact.phone)}
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-sm btn-secondary"
            >
              Telegram
            </a>
            <button
              type="button"
              class="btn btn-sm btn-secondary"
              onClick={() => actions.copyText(contact.phone, t('Номер скопирован'))}
            >
              {t('Копировать')}
            </button>
          </div>
        </div>
      )}

      {shoot.deadline_edit && (
        <div class="task-more-block">
          <span class="bento-label">{t('Дедлайн монтажа (сдачи)')}</span>
          <strong>{formatDayDate(shoot.deadline_edit, lang)}</strong>
        </div>
      )}

      {canEdit && (
        <div class="task-more-block">
          <span class="bento-label">{t('Примечания')}</span>
          <textarea
            class="notes-textarea"
            rows={3}
            aria-label={t('Примечания')}
            value={shoot.notes}
            onBlur={(e) => actions.saveNotes((e.target as HTMLTextAreaElement).value)}
            placeholder={t('Добавить заметку для команды…')}
          />
        </div>
      )}

      {(canEdit || shoot.checklist.length > 0) && (
        <div class="task-more-block">
          <span class="bento-label">
            {t('Чек-лист')}
            {shoot.checklist.length > 0 && (
              <span class="task-more-count">
                {shoot.checklist.filter((c) => c.done).length}/{shoot.checklist.length}
              </span>
            )}
          </span>
          {shoot.checklist.length > 0 && (
            <ul class="checklist-ul">
              {shoot.checklist.map((item) => (
                <li key={item.id}>
                  <label class={`checklist-item ${item.done ? 'is-done' : ''}`}>
                    <input
                      type="checkbox"
                      checked={item.done}
                      disabled={!canEdit}
                      onChange={() => actions.toggleCheckItem(item.id)}
                    />
                    <span>{tr(item.text)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <>
              <form
                class="inline-add-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  setNewItem('');
                  actions.addCheckItem(newItem);
                }}
              >
                <input
                  type="text"
                  aria-label={t('Добавить пункт чек-листа…')}
                  value={newItem}
                  onInput={(e) => setNewItem((e.target as HTMLInputElement).value)}
                  placeholder={t('Добавить пункт чек-листа…')}
                />
                <button type="submit" class="btn btn-sm btn-secondary" aria-label={t('Добавить пункт чек-листа…')}>
                  <Icon name="plus" />
                </button>
              </form>
              {format && format.default_checklist.length > 0 && shoot.checklist.length === 0 && (
                <div class="task-more-actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-secondary"
                    onClick={() => applyFormatChecklistToShoot(shoot.id, format.id)}
                  >
                    <Icon name="plus" /> {t('Шаблон')} «{tr(format.name)}»
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div class="task-more-actions">
        <button type="button" class="btn btn-sm btn-secondary" onClick={actions.shareSummary}>
          <Icon name="share" /> {t('Поделиться')}
        </button>
        <button type="button" class="btn btn-sm btn-secondary" onClick={actions.exportIcs}>
          <Icon name="calendar" /> {t('В календарь (.ics)')}
        </button>
      </div>

      {shoot.raw_text && (
        <details class="history-details">
          <summary>{t('Оригинал саммари')}</summary>
          <pre class="raw-text-box">{shoot.raw_text}</pre>
        </details>
      )}
      <ShootHistory shoot={shoot} />
      {actions.toast && <div class="inline-toast task-toast">{actions.toast}</div>}
    </details>
  );
}
