import { useMemo, useState } from 'preact/hooks';
import type { PersonEntity, Shoot } from '../types/domain';
import { buildMapUrl } from '../lib/maps';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { formatCountdown, formatRussianDate } from '../lib/time';
import { getActualShoots } from '../lib/upcoming';
import { AttachmentList } from './Attachments';

export type CrewKind = 'operator' | 'author';

interface CrewViewProps {
  kind: CrewKind;
  onOpenShoot: (shoot: Shoot) => void;
}

const KIND_META: Record<CrewKind, { icon: string; label: string; otherIcon: string; otherLabel: string }> = {
  operator: { icon: '🎥', label: 'Оператор', otherIcon: '✍️', otherLabel: 'Автор' },
  author: { icon: '✍️', label: 'Автор', otherIcon: '🎥', otherLabel: 'Оператор' },
};

/** Дата всегда числом («Ср, 2 декабря»), без «Сегодня/Завтра» — так актуальность понятна сразу. */
function bigDate(dateStr: string | null): string {
  const text = formatRussianDate(dateStr, { withWeekday: true, relative: false });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function timeRange(s: Shoot): string {
  if (!s.time_start) return 'Время уточняется';
  return s.time_end ? `${s.time_start}–${s.time_end}` : s.time_start;
}

/** Этапы, которые отмечает сам сотрудник: оператор — до «Отснято», автор — до «Сдано». */
const STATUS_FLOW: Record<CrewKind, Shoot['status'][]> = {
  operator: ['confirmed', 'today', 'shot'],
  author: ['confirmed', 'today', 'shot', 'editing', 'delivered'],
};

function nextStatus(kind: CrewKind, current: Shoot['status']): Shoot['status'] | null {
  const flow = STATUS_FLOW[kind];
  if (current === 'postponed') return 'today';
  const idx = flow.indexOf(current);
  if (idx < 0 || idx === flow.length - 1) return null;
  return flow[idx + 1];
}

export function CrewView({ kind, onOpenShoot }: CrewViewProps) {
  const {
    data,
    currentProfile,
    now,
    mapProvider,
    updateShoot,
    updateMemberProfile,
    notifications,
    markNotificationRead,
  } = useApp();
  const meta = KIND_META[kind];
  const myPersonId = currentProfile?.person_id ?? null;
  const [scope, setScope] = useState<'mine' | 'all'>(() => (myPersonId ? 'mine' : 'all'));

  const mainIds = (s: Shoot) => (kind === 'operator' ? s.operator_ids ?? [] : s.host_ids);
  const otherIds = (s: Shoot) => (kind === 'operator' ? s.host_ids : s.operator_ids ?? []);

  const isMine = (s: Shoot) =>
    Boolean(myPersonId) &&
    (s.host_ids.includes(myPersonId!) ||
      (s.operator_ids ?? []).includes(myPersonId!) ||
      s.crew.some((c) => c.person_id === myPersonId));

  const actual = useMemo(() => getActualShoots(data.shoots, now), [data.shoots, now]);
  const visible = scope === 'mine' && myPersonId ? actual.filter(isMine) : actual;
  const hero = visible[0] ?? null;
  const rest = visible.slice(1);

  const myAlerts = notifications.filter(
    (n) => !n.read_at && currentProfile?.id && n.user_id === currentProfile.id
  );

  // Для привязки «кто вы» сначала показываем людей своей профессии
  const bindCandidates = useMemo(() => {
    const fits = (p: PersonEntity) => (kind === 'operator' ? p.is_operator : p.is_host);
    return [...data.people].sort((a, b) => Number(fits(b)) - Number(fits(a)) || a.full_name.localeCompare(b.full_name));
  }, [data.people, kind]);

  const advanceStatus = async (e: Event, shoot: Shoot) => {
    e.stopPropagation();
    const next = nextStatus(kind, shoot.status);
    if (!next) return;
    triggerHaptic(12);
    await updateShoot(shoot.id, { status: next }, 'status_changed');
  };

  const peopleNames = (ids: string[]) =>
    ids
      .map((id) => data.people.find((p) => p.id === id))
      .filter((p): p is PersonEntity => Boolean(p));

  const renderNames = (people: PersonEntity[], big: boolean) =>
    people.length === 0 ? (
      <span class="crew-name-missing">не назначен</span>
    ) : (
      people.map((p) => (
        <span key={p.id} class={`crew-name ${big ? 'crew-name--big' : ''} ${p.id === myPersonId ? 'is-me' : ''}`}>
          {p.id === myPersonId ? `Вы · ${p.full_name}` : p.full_name}
        </span>
      ))
    );

  return (
    <section class="crew-view" aria-label={kind === 'operator' ? 'Смены оператора' : 'Задачи автора'}>
      {myAlerts.map((n) => (
        <div key={n.id} class="ad-notif-banner" role="status">
          <div>
            <strong>🔔 {n.title}</strong>
            {n.body && <div class="ad-notif-body">{n.body}</div>}
          </div>
          <button type="button" class="btn btn-sm btn-secondary" onClick={() => markNotificationRead(n.id)}>
            Ок
          </button>
        </div>
      ))}

      <div class="segmented">
        <button
          type="button"
          class={`seg-btn ${scope === 'mine' ? 'is-active' : ''}`}
          onClick={() => setScope('mine')}
          disabled={!myPersonId}
        >
          Мои {kind === 'operator' ? 'смены' : 'задачи'}
        </button>
        <button type="button" class={`seg-btn ${scope === 'all' ? 'is-active' : ''}`} onClick={() => setScope('all')}>
          Все съёмки ({actual.length})
        </button>
      </div>

      {!myPersonId && currentProfile && (
        <div class="operator-bind-bar">
          <label for="crew-self-bind">Кто вы? Выберите себя, чтобы видеть свои {kind === 'operator' ? 'смены' : 'задачи'}:</label>
          <select
            id="crew-self-bind"
            value=""
            onChange={(e) => {
              const pid = (e.target as HTMLSelectElement).value || null;
              if (pid) {
                updateMemberProfile(currentProfile.id, { person_id: pid });
                setScope('mine');
              }
            }}
          >
            <option value="">Выбрать имя…</option>
            {bindCandidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.role_label})
              </option>
            ))}
          </select>
        </div>
      )}

      {!hero ? (
        <div class="empty-hero-card">
          <div class="empty-hero-badge">Свободно</div>
          <h2 class="empty-hero-title">Ближайших {kind === 'operator' ? 'смен' : 'задач'} нет</h2>
          <p class="empty-hero-text">
            {scope === 'mine'
              ? 'На вас пока не назначено предстоящих съёмок.'
              : 'Предстоящих съёмок в расписании пока нет.'}
          </p>
        </div>
      ) : (
        (() => {
          const r = resolveShootEntities(hero, data);
          const status = getStatusMeta(hero.status);
          const cd = formatCountdown(hero.date, hero.time_start, now);
          const telHref = r.contact?.phone ? buildTelHref(r.contact.phone) : '';
          const mapHref = hero.address ? buildMapUrl(hero.address, hero.landmark, mapProvider) : '';
          const doneCount = hero.checklist.filter((c) => c.done).length;
          return (
            <article
              class={`crew-hero ${cd.isLive ? 'is-soon' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => onOpenShoot(hero)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenShoot(hero);
                }
              }}
            >
              <div class="crew-hero-kicker">
                <span>Ближайшая {kind === 'operator' ? 'смена' : 'задача'}</span>
                <span class={`countdown-pill ${cd.isLive ? 'is-live' : ''}`}>{cd.label}</span>
              </div>

              {/* 1. Крупно: дата и время */}
              <div class="crew-when">
                <div class="crew-date">{bigDate(hero.date)}</div>
                <div class="crew-time">{timeRange(hero)}</div>
              </div>

              {/* 2. Крупно: имя оператора (или автора) */}
              <div class="crew-main-person">
                <span class="crew-role-label">
                  {meta.icon} {meta.label}
                </span>
                <div class="crew-names">{renderNames(peopleNames(mainIds(hero)), true)}</div>
              </div>

              {/* 3. Всё остальное */}
              <div class="crew-details">
                <div class="crew-other-person">
                  {meta.otherIcon} {meta.otherLabel}: {renderNames(peopleNames(otherIds(hero)), false)}
                </div>
                <div class="crew-topic">
                  <span>{hero.topic}</span>
                  <span class="crew-status" style={{ '--pill-color': status.color } as Record<string, string>}>
                    <span class="status-dot" style={{ backgroundColor: status.color }} />
                    {status.label}
                  </span>
                </div>
                <div class="crew-meta">
                  {[r.format?.name, r.client?.name].filter(Boolean).join(' · ')}
                  {hero.language && <span class="lang-badge">🗣 {hero.language}</span>}
                </div>
                {hero.address && (
                  <div class="crew-meta">
                    📍 {hero.address}
                    {hero.landmark ? ` (ориентир ${hero.landmark})` : ''}
                  </div>
                )}
                {r.contact && (
                  <div class="crew-meta">
                    📞 {[r.contact.name, r.contact.role].filter(Boolean).join(', ')}
                    {r.contact.phone ? ` · ${r.contact.phone}` : ''}
                  </div>
                )}
                {kind === 'operator' && hero.checklist.length > 0 && (
                  <div class="crew-meta">
                    🎒 Чек-лист: {doneCount} из {hero.checklist.length}
                  </div>
                )}
                {kind === 'author' && hero.notes && <div class="crew-notes">📝 {hero.notes}</div>}
                {hero.attachments.length > 0 && (
                  <div class="crew-attachments" onClick={(e) => e.stopPropagation()}>
                    <span class="crew-meta">Материалы от заказчика:</span>
                    <AttachmentList attachments={hero.attachments} compact />
                  </div>
                )}
              </div>

              <div class="op-actions" onClick={(e) => e.stopPropagation()}>
                {telHref && (
                  <a href={telHref} class="btn btn-secondary">
                    📞 {r.contact?.name || 'Позвонить'}
                  </a>
                )}
                {mapHref && (
                  <a href={mapHref} target="_blank" rel="noopener noreferrer" class="btn btn-secondary">
                    🗺 Маршрут
                  </a>
                )}
                {(() => {
                  const next = nextStatus(kind, hero.status);
                  return next ? (
                    <button
                      type="button"
                      class="btn btn-primary"
                      onClick={(e) => advanceStatus(e, hero)}
                      title={`Сейчас: ${status.label}`}
                    >
                      ✓ Отметить: {getStatusMeta(next).shortLabel}
                    </button>
                  ) : null;
                })()}
              </div>
            </article>
          );
        })()
      )}

      {rest.length > 0 && (
        <div class="crew-rest">
          <h3 class="hero-kicker">Дальше</h3>
          {rest.map((s) => {
            const main = peopleNames(mainIds(s));
            const st = getStatusMeta(s.status);
            return (
              <button key={s.id} type="button" class="crew-row" onClick={() => onOpenShoot(s)}>
                <div class="crew-row-when">
                  <span class="crew-row-date">{bigDate(s.date)}</span>
                  <span class="crew-row-time">{timeRange(s)}</span>
                </div>
                <div class="crew-row-main">
                  <span class="crew-row-person">
                    {meta.icon}{' '}
                    {main.length
                      ? main.map((p) => (p.id === myPersonId ? `Вы · ${p.full_name}` : p.full_name)).join(', ')
                      : 'не назначен'}
                  </span>
                  <span class="crew-row-topic">
                    <span class="status-dot" style={{ backgroundColor: st.color }} />
                    {s.topic}
                    {s.attachments.length > 0 ? ' · 📎' : ''}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
