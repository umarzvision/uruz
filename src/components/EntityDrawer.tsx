import type { Shoot } from '../types/domain';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatRussianDate } from '../lib/time';
import { Dialog } from './Dialog';

export type EntityTarget =
  | { kind: 'client'; id: string }
  | { kind: 'person'; id: string }
  | { kind: 'format'; id: string }
  | null;

interface EntityDrawerProps {
  target: EntityTarget;
  onClose: () => void;
  onOpenShoot: (shoot: Shoot) => void;
}

export function EntityDrawer({ target, onClose, onOpenShoot }: EntityDrawerProps) {
  const { data } = useApp();
  if (!target) return null;

  let title = '';
  let subtitle = '';
  let shoots: Shoot[] = [];

  if (target.kind === 'client') {
    const client = data.clients.find((c) => c.id === target.id);
    if (!client) return null;
    title = client.name;
    shoots = data.shoots.filter((s) => s.client_id === client.id);
    subtitle = `Заказчик · съёмок: ${shoots.length}`;
  } else if (target.kind === 'person') {
    const person = data.people.find((p) => p.id === target.id);
    if (!person) return null;
    title = person.full_name;
    shoots = data.shoots.filter(
      (s) =>
        s.host_ids.includes(person.id) ||
        s.crew.some((c) => c.person_id === person.id || c.name === person.full_name)
    );
    subtitle = `${person.role_label} · назначено съёмок: ${shoots.length}`;
  } else if (target.kind === 'format') {
    const fmt = data.formats.find((f) => f.id === target.id);
    if (!fmt) return null;
    title = fmt.name;
    shoots = data.shoots.filter((s) => s.format_id === fmt.id);
    subtitle = `Формат · съёмок: ${shoots.length}`;
  }

  const clientContacts =
    target.kind === 'client'
      ? data.contacts.filter((c) => c.client_id === target.id)
      : [];

  const formatEntity =
    target.kind === 'format'
      ? data.formats.find((f) => f.id === target.id)
      : undefined;

  return (
    <Dialog open={Boolean(target)} onClose={onClose} title={title} subtitle={subtitle} variant="sheet">
      {target.kind === 'client' && clientContacts.length > 0 && (
        <div class="entity-block">
          <h3 class="entity-section-title">Контакты заказчика</h3>
          <div class="entity-list">
            {clientContacts.map((c) => (
              <div key={c.id} class="entity-row">
                <div>
                  <strong>{c.name}</strong>
                  {c.role && <span class="meta-muted"> · {c.role}</span>}
                </div>
                {c.phone && (
                  <a href={buildTelHref(c.phone)} class="btn btn-sm btn-secondary">
                    📞 {c.phone}
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {formatEntity && formatEntity.default_checklist.length > 0 && (
        <div class="entity-block">
          <h3 class="entity-section-title">Шаблон чек-листа формата</h3>
          <ul class="entity-checklist-preview">
            {formatEntity.default_checklist.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <div class="entity-block">
        <h3 class="entity-section-title">Связанные съёмки</h3>
        {shoots.length === 0 ? (
          <p class="muted-empty">Съёмок пока нет.</p>
        ) : (
          <div class="day-shoots-list">
            {shoots.map((s) => {
              const st = getStatusMeta(s.status);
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
                    <div class="shoot-row-title">{s.topic}</div>
                    <div class="shoot-row-sub">
                      {formatRussianDate(s.date, { withYear: true })} · {st.label}
                    </div>
                  </div>
                  <span class="shoot-row-chevron" aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}
