import { useMemo, useState } from 'preact/hooks';
import type { PersonEntity, Shoot } from '../types/domain';
import { buildMapUrl } from '../lib/maps';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { getActualShoots } from '../lib/upcoming';
import { countdownLabel, formatDayDate, shootLanguageLabel, statusLabel, useI18n } from '../lib/i18n';
import { useContentTranslation } from '../lib/contentTranslation';
import { AttachmentList } from './Attachments';

export type CrewKind = 'operator' | 'author';

interface CrewViewProps {
  kind: CrewKind;
  onOpenShoot: (shoot: Shoot) => void;
}

function timeRange(s: Shoot, fallback: string): string {
  if (!s.time_start) return fallback;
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

const AVATAR_COLORS = ['#F25C19', '#2563EB', '#16A34A', '#9333EA', '#DB2777', '#0891B2', '#CA8A04', '#4B5563'];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function avatarColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function Avatar({ person, size = 40 }: { person: PersonEntity; size?: number }) {
  return (
    <span
      class="crew-avatar"
      style={{ width: `${size}px`, height: `${size}px`, backgroundColor: avatarColor(person.id) }}
      aria-hidden="true"
    >
      {initials(person.full_name)}
    </span>
  );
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
    isDemoMode,
  } = useApp();
  const { lang, t } = useI18n();
  const myPersonId = currentProfile?.person_id ?? null;
  const [scope, setScope] = useState<'mine' | 'all'>(() => (myPersonId ? 'mine' : 'all'));

  const isMine = (s: Shoot) =>
    Boolean(myPersonId) &&
    (s.host_ids.includes(myPersonId!) ||
      (s.operator_ids ?? []).includes(myPersonId!) ||
      s.crew.some((c) => c.person_id === myPersonId));

  const actual = useMemo(() => getActualShoots(data.shoots, now), [data.shoots, now]);
  const visible = scope === 'mine' && myPersonId ? actual.filter(isMine) : actual;
  const hero = visible[0] ?? null;
  const rest = visible.slice(1);

  // Перевод содержимого заявок на таджикский (тема, формат, примечания, должность контакта, ориентир)
  const textsToTranslate = visible.slice(0, 8).flatMap((s) => {
    const r = resolveShootEntities(s, data);
    return [s.topic, s.notes, r.format?.name ?? '', r.contact?.role ?? '', s.landmark];
  });
  const tr = useContentTranslation(lang === 'tg' && !isDemoMode, textsToTranslate);

  const myAlerts = notifications.filter(
    (n) => !n.read_at && currentProfile?.id && n.user_id === currentProfile.id
  );

  const bindCandidates = useMemo(() => {
    const fits = (p: PersonEntity) => (kind === 'operator' ? p.is_operator : p.is_host);
    return [...data.people].sort(
      (a, b) => Number(fits(b)) - Number(fits(a)) || a.full_name.localeCompare(b.full_name)
    );
  }, [data.people, kind]);

  const people = (ids: string[]) =>
    ids.map((id) => data.people.find((p) => p.id === id)).filter((p): p is PersonEntity => Boolean(p));

  const advanceStatus = async (e: Event, shoot: Shoot) => {
    e.stopPropagation();
    const next = nextStatus(kind, shoot.status);
    if (!next) return;
    triggerHaptic(12);
    await updateShoot(shoot.id, { status: next }, 'status_changed');
  };

  /** Плитка «кто едет»: аватар с инициалами + имя. Своя роль подсвечена, вторая — того же размера. */
  const renderTile = (role: 'operator' | 'author', ids: string[], main: boolean) => {
    const list = people(ids);
    return (
      <div key={role} class={`crew-tile ${main ? 'crew-tile--main' : ''}`}>
        <span class="crew-tile-role">
          {role === 'operator' ? '🎥' : '✍️'} {t(role === 'operator' ? 'Оператор' : 'Автор')}
        </span>
        {list.length === 0 ? (
          <span class="crew-name-missing">{t('не назначен')}</span>
        ) : (
          list.map((p) => (
            <div key={p.id} class={`crew-tile-person ${p.id === myPersonId ? 'is-me' : ''}`}>
              <Avatar person={p} size={34} />
              <span class="crew-tile-name">
                {p.full_name}
                {p.id === myPersonId && <span class="crew-me-badge">{t('Вы')}</span>}
              </span>
            </div>
          ))
        )}
      </div>
    );
  };

  const order: Array<'operator' | 'author'> = kind === 'operator' ? ['operator', 'author'] : ['author', 'operator'];

  return (
    <section class="crew-view" aria-label={t(kind === 'operator' ? 'Мои смены' : 'Мои задачи')}>
      {myAlerts.map((n) => (
        <div key={n.id} class="ad-notif-banner" role="status">
          <div>
            <strong>🔔 {n.title}</strong>
            {n.body && <div class="ad-notif-body">{n.body}</div>}
          </div>
          <button type="button" class="btn btn-sm btn-secondary" onClick={() => markNotificationRead(n.id)}>
            {t('Ок')}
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
          {t(kind === 'operator' ? 'Мои смены' : 'Мои задачи')}
        </button>
        <button type="button" class={`seg-btn ${scope === 'all' ? 'is-active' : ''}`} onClick={() => setScope('all')}>
          {t('Все съёмки')} ({actual.length})
        </button>
      </div>

      {!myPersonId && currentProfile && (
        <div class="operator-bind-bar">
          <label for="crew-self-bind">{t('Кто вы? Выберите своё имя:')}</label>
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
            <option value="">{t('Выбрать имя…')}</option>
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
          <div class="empty-hero-badge">{t('Свободно')}</div>
          <h2 class="empty-hero-title">{t(kind === 'operator' ? 'Ближайших смен нет' : 'Ближайших задач нет')}</h2>
          <p class="empty-hero-text">
            {t(
              scope === 'mine'
                ? 'На вас пока не назначено предстоящих съёмок.'
                : 'Предстоящих съёмок в расписании пока нет.'
            )}
          </p>
        </div>
      ) : (
        (() => {
          const r = resolveShootEntities(hero, data);
          const status = getStatusMeta(hero.status);
          const cd = countdownLabel(hero.date, hero.time_start, now, lang);
          const telHref = r.contact?.phone ? buildTelHref(r.contact.phone) : '';
          const mapHref = hero.address ? buildMapUrl(hero.address, hero.landmark, mapProvider) : '';
          const doneCount = hero.checklist.filter((c) => c.done).length;
          const next = nextStatus(kind, hero.status);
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
              {/* 1. Когда: дата (день недели в скобках) и время — крупнее всего */}
              <div class="crew-when">
                <div class="crew-date">{formatDayDate(hero.date, lang)}</div>
                <div class="crew-time-row">
                  <span class="crew-time">{timeRange(hero, t('Время уточняется'))}</span>
                  <span class={`countdown-pill ${cd.isLive ? 'is-live' : ''}`}>{cd.label}</span>
                </div>
              </div>

              {/* 2. С кем: оператор и автор — две равные плитки, своя роль подсвечена */}
              <div class="crew-team">
                {order.map((role) =>
                  renderTile(role, role === 'operator' ? hero.operator_ids ?? [] : hero.host_ids, role === kind)
                )}
              </div>

              {/* 3. Что за съёмка */}
              <div class="crew-what">
                <div class="crew-topic">{tr(hero.topic)}</div>
                <div class="crew-chips">
                  <span class="crew-status">
                    <span class="status-dot" style={{ backgroundColor: status.color }} />
                    {statusLabel(hero.status, lang)}
                  </span>
                  {hero.language && <span class="lang-badge">🗣 {shootLanguageLabel(hero.language, lang)}</span>}
                </div>
                {(r.format || r.client) && (
                  <div class="crew-meta">
                    {[r.format ? tr(r.format.name) : '', r.client?.name].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>

              {/* 4. Где */}
              {hero.address && (
                <div class="crew-where">
                  <span class="crew-where-icon" aria-hidden="true">
                    📍
                  </span>
                  <span>
                    {hero.address}
                    {hero.landmark ? (
                      <span class="crew-landmark">
                        {' '}
                        ({t('ориентир')}: {tr(hero.landmark)})
                      </span>
                    ) : null}
                  </span>
                </div>
              )}

              {kind === 'operator' && hero.checklist.length > 0 && (
                <div class="crew-meta">
                  🎒 {t('Чек-лист')}: {doneCount} / {hero.checklist.length}
                </div>
              )}
              {hero.notes && <div class="crew-notes">📝 {tr(hero.notes)}</div>}
              {hero.attachments.length > 0 && (
                <div class="crew-attachments" onClick={(e) => e.stopPropagation()}>
                  <span class="crew-meta">📎 {t('Материалы от заказчика')}</span>
                  <AttachmentList attachments={hero.attachments} compact />
                </div>
              )}

              {/* 5. Большие кнопки действий */}
              {(telHref || mapHref) && (
                <div class="crew-actions" onClick={(e) => e.stopPropagation()}>
                  {telHref && (
                    <a href={telHref} class="crew-action">
                      <span class="crew-action-icon" aria-hidden="true">
                        📞
                      </span>
                      <span class="crew-action-text">
                        <strong>{r.contact?.name || t('Позвонить')}</strong>
                        <small>{r.contact?.role ? tr(r.contact.role) : r.contact?.phone}</small>
                      </span>
                    </a>
                  )}
                  {mapHref && (
                    <a href={mapHref} target="_blank" rel="noopener noreferrer" class="crew-action">
                      <span class="crew-action-icon" aria-hidden="true">
                        🗺
                      </span>
                      <span class="crew-action-text">
                        <strong>{t('Маршрут')}</strong>
                      </span>
                    </a>
                  )}
                </div>
              )}
              {next && (
                <button type="button" class="btn btn-primary crew-next-btn" onClick={(e) => advanceStatus(e, hero)}>
                  ✓ {t('Отметить')}: {statusLabel(next, lang, true)}
                </button>
              )}
            </article>
          );
        })()
      )}

      {rest.length > 0 && (
        <div class="crew-rest">
          <h3 class="hero-kicker">{t('Дальше')}</h3>
          {rest.map((s) => {
            const st = getStatusMeta(s.status);
            const ops = people(s.operator_ids ?? []);
            const hosts = people(s.host_ids);
            const nameOf = (p: PersonEntity) => (p.id === myPersonId ? t('Вы') : p.full_name.split(' ')[0]);
            return (
              <button key={s.id} type="button" class="crew-row" onClick={() => onOpenShoot(s)}>
                <div class="crew-row-when">
                  <span class="crew-row-date">{formatDayDate(s.date, lang)}</span>
                  <span class="crew-row-time">{s.time_start || '—'}</span>
                </div>
                <div class="crew-row-main">
                  <span class="crew-row-person">
                    🎥 {ops.length ? ops.map(nameOf).join(', ') : '—'} · ✍️{' '}
                    {hosts.length ? hosts.map(nameOf).join(', ') : '—'}
                  </span>
                  <span class="crew-row-topic">
                    <span class="status-dot" style={{ backgroundColor: st.color }} />
                    {tr(s.topic)}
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
