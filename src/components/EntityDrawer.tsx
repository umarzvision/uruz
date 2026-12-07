import type { Shoot } from '../types/domain';
import { buildTelHref, buildWhatsAppHref } from '../lib/phone';
import { getStatusMeta } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatRussianDate, getDushanbeParts } from '../lib/time';
import { Dialog } from './Dialog';
import { PersonEditCard } from './PersonEditCard';
import { Icon } from './Icons';
import { formatFullDate, statusLabel, useI18n } from '../lib/i18n';

export type EntityTarget =
  | { kind: 'client'; id: string }
  | { kind: 'person'; id: string }
  | { kind: 'format'; id: string }
  | null;

interface EntityDrawerProps {
  target: EntityTarget;
  onClose: () => void;
  onOpenShoot: (shoot: Shoot) => void;
  onOpenDirectories?: () => void;
}

export function EntityDrawer({
  target,
  onClose,
  onOpenShoot,
  onOpenDirectories,
}: EntityDrawerProps) {
  const { data, conflictsByShoot, now, canEditShoots } = useApp();
  const { lang, t } = useI18n();
  if (!target) return null;

  const todayStr = getDushanbeParts(now).dateStr;
  let title = '';
  let subtitle = '';
  let shoots: Shoot[] = [];

  if (target.kind === 'client') {
    const client = data.clients.find((c) => c.id === target.id);
    if (!client) return null;
    title = client.name;
    shoots = data.shoots.filter((s) => s.client_id === client.id);
    const upcomingCount = shoots.filter((s) => s.date && s.date >= todayStr && s.status !== 'cancelled').length;
    const deliveredCount = shoots.filter((s) => s.status === 'delivered').length;
    subtitle = t('Заказчик · всего: {n} · предстоят: {up} · сдано: {done}', { n: shoots.length, up: upcomingCount, done: deliveredCount });
  } else if (target.kind === 'person') {
    const person = data.people.find((p) => p.id === target.id);
    if (!person) return null;
    title = person.full_name;
    shoots = data.shoots.filter(
      (s) =>
        s.host_ids.includes(person.id) ||
        (s.operator_ids ?? []).includes(person.id) ||
        s.crew.some((c) => c.person_id === person.id || c.name === person.full_name)
    );
    const upcomingCount = shoots.filter((s) => s.date && s.date >= todayStr && s.status !== 'cancelled').length;
    subtitle = `${person.role_label} · ${t('всего: {n} · в расписании: {up}', { n: shoots.length, up: upcomingCount })}`;
  } else if (target.kind === 'format') {
    const fmt = data.formats.find((f) => f.id === target.id);
    if (!fmt) return null;
    title = fmt.name;
    shoots = data.shoots.filter((s) => s.format_id === fmt.id);
    subtitle = t('Формат · съёмок: {n}', { n: shoots.length });
  }

  const clientContacts =
    target.kind === 'client'
      ? data.contacts.filter((c) => c.client_id === target.id)
      : [];

  const formatEntity =
    target.kind === 'format'
      ? data.formats.find((f) => f.id === target.id)
      : undefined;

  const personEntity =
    target.kind === 'person'
      ? data.people.find((p) => p.id === target.id)
      : undefined;

  return (
    <Dialog open={Boolean(target)} onClose={onClose} title={title} subtitle={subtitle} variant="sheet">
      {personEntity && canEditShoots && (
        <PersonEditCard key={personEntity.id} person={personEntity} shootCount={shoots.length} onDeleted={onClose} />
      )}
      {personEntity?.phone && (
        <div class="sub-action-bar" style={{ marginBottom: '14px', padding: 0 }}>
          <a href={buildTelHref(personEntity.phone)} class="btn btn-sm btn-primary">
            <Icon name="phone" /> {personEntity.phone}
          </a>
          <a
            href={buildWhatsAppHref(personEntity.phone)}
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn-sm btn-secondary"
          >
            WhatsApp
          </a>
        </div>
      )}

      {target.kind === 'client' && clientContacts.length > 0 && (
        <div class="entity-block">
          <h3 class="entity-section-title">{t('Контакты заказчика')}</h3>
          <div class="entity-list">
            {clientContacts.map((c) => (
              <div key={c.id} class="entity-row">
                <div>
                  <strong>{c.name}</strong>
                  {c.role && <span class="meta-muted"> · {c.role}</span>}
                </div>
                {c.phone && (
                  <a href={buildTelHref(c.phone)} class="btn btn-sm btn-secondary">
                    <Icon name="phone" /> {c.phone}
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {formatEntity && formatEntity.default_checklist.length > 0 && (
        <div class="entity-block">
          <h3 class="entity-section-title">{t('Шаблон чек-листа формата')}</h3>
          <ul class="entity-checklist-preview">
            {formatEntity.default_checklist.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <div class="entity-block">
        <h3 class="entity-section-title">{t('Связанные съёмки')}</h3>
        {shoots.length === 0 ? (
          <p class="muted-empty">{t('Съёмок пока нет.')}</p>
        ) : (
          <div class="day-shoots-list">
            {shoots.map((s) => {
              const st = getStatusMeta(s.status);
              const hasConflict = Boolean(conflictsByShoot.get(s.id)?.length);
              return (
                <button
                  key={s.id}
                  type="button"
                  class="shoot-row-card"
                  onClick={() => {
                    onClose();
                    onOpenShoot(s);
                  }}
                >
                  <div class="shoot-row-time">
                    <span>{s.time_start || '—:—'}</span>
                    <span class="status-dot" style={{ backgroundColor: st.color }} />
                  </div>
                  <div class="shoot-row-main">
                    <div class="shoot-row-top">
                      <span class="shoot-row-title">{s.topic}</span>
                      {hasConflict && <span title={t('Конфликт расписания')}><Icon name="warning" /></span>}
                    </div>
                    <div class="shoot-row-sub">
                      {lang === 'tg' ? formatFullDate(s.date, lang) : formatRussianDate(s.date, { withYear: true })} · {statusLabel(s.status, lang)}
                    </div>
                  </div>
                  <span class="shoot-row-chevron" aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {onOpenDirectories && (
        <div class="dialog-actions">
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            onClick={() => {
              onClose();
              onOpenDirectories();
            }}
          >
            <Icon name="book" /> {t('Открыть справочники')}
          </button>
        </div>
      )}
    </Dialog>
  );
}
