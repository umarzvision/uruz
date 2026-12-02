import { useMemo, useState } from 'preact/hooks';
import type { PersonEntity, Shoot } from '../types/domain';
import { buildMapUrl } from '../lib/maps';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { getActualShoots } from '../lib/upcoming';
import { countdownLabel, formatDayDate, useI18n } from '../lib/i18n';
import { useContentTranslation } from '../lib/contentTranslation';
import { AttachmentList } from './Attachments';
import { PersonAvatar } from './PersonAvatar';

export type CrewKind = 'operator' | 'author';

interface CrewViewProps {
  kind: CrewKind;
  onOpenShoot: (shoot: Shoot) => void;
}

function timeRange(s: Shoot, fallback: string): string {
  if (!s.time_start) return fallback;
  return s.time_end ? `${s.time_start}–${s.time_end}` : s.time_start;
}

export function CrewView({ kind, onOpenShoot }: CrewViewProps) {
  const {
    data,
    currentProfile,
    now,
    mapProvider,
    acknowledgeShoot,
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
    return [s.topic, r.format?.name ?? '', r.contact?.role ?? '', s.landmark];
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

  const ackTime = (shoot: Shoot): string | null => {
    const at = myPersonId ? shoot.acknowledgements?.[myPersonId] : undefined;
    if (!at) return null;
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Asia/Dushanbe',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(at));
  };

  const handleAcknowledge = async (e: Event, shoot: Shoot) => {
    e.stopPropagation();
    triggerHaptic(12);
    await acknowledgeShoot(shoot.id);
  };

  /** Плитка «кто едет»: фото (или инициалы) + имя. Своя роль подсвечена, вторая — такого же размера. */
  const renderTile = (role: 'operator' | 'author', ids: string[], main: boolean) => {
    const list = people(ids);
    return (
      <div key={role} class={`bento bento--person ${main ? 'is-main' : ''}`}>
        <span class="bento-label">
          {role === 'operator' ? '🎥' : '✍️'} {t(role === 'operator' ? 'Оператор' : 'Автор')}
        </span>
        {list.length === 0 ? (
          <span class="crew-name-missing">{t('не назначен')}</span>
        ) : (
          list.map((p) => (
            <div key={p.id} class="bento-person">
              <PersonAvatar person={p} size={list.length > 1 ? 34 : 40} />
              <span class="bento-person-text">
                <span class="bento-person-name">{p.full_name}</span>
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
          const cd = countdownLabel(hero.date, hero.time_start, now, lang);
          const telHref = r.contact?.phone ? buildTelHref(r.contact.phone) : '';
          const mapHref = hero.address ? buildMapUrl(hero.address, hero.landmark, mapProvider) : '';
          const assigned = isMine(hero);
          const acked = ackTime(hero);
          return (
            <article
              class={`crew-card ${cd.isLive ? 'is-soon' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={tr(hero.topic)}
              onClick={() => onOpenShoot(hero)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onOpenShoot(hero);
                }
              }}
            >
              {/* 1. Когда — дата слева, отсчёт справа на одном уровне, ниже крупное время */}
              <div class="bento bento--when">
                <div class="bento-when-top">
                  <span class="crew-date">{formatDayDate(hero.date, lang)}</span>
                  <span class={`countdown-pill ${cd.isLive ? 'is-live' : ''}`}>{cd.label}</span>
                </div>
                <div class="crew-time">{timeRange(hero, t('Время уточняется'))}</div>
              </div>

              {/* 2. С кем — оператор и автор, две равные плитки */}
              <div class="bento-grid-2">
                {order.map((role) =>
                  renderTile(role, role === 'operator' ? hero.operator_ids ?? [] : hero.host_ids, role === kind)
                )}
              </div>

              {/* 3. Формат, тема и адрес */}
              <div class="bento bento--topic">
                {(r.format || r.client) && (
                  <span class="bento-format">
                    {[r.format ? tr(r.format.name) : '', r.client?.name].filter(Boolean).join(' · ')}
                  </span>
                )}
                <span class="bento-topic-text">{tr(hero.topic)}</span>
                {hero.address && (
                  <span class="crew-address">
                    <span class="crew-address-icon" aria-hidden="true">
                      📍
                    </span>
                    <span>
                      <strong>{hero.address}</strong>
                      {hero.landmark && (
                        <span class="crew-landmark">
                          ({t('ориентир')}: {tr(hero.landmark)})
                        </span>
                      )}
                    </span>
                  </span>
                )}
                <span class="bento-chevron" aria-hidden="true">
                  ›
                </span>
              </div>

              {/* 4. Действия: позвонить и адрес */}
              {(telHref || mapHref) && (
                <div
                  class={`bento-grid-2 ${telHref && mapHref ? '' : 'is-single'}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {telHref && (
                    <a href={telHref} class="bento bento--action">
                      <span class="bento-action-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
                        </svg>
                      </span>
                      <span class="bento-action-body">
                        <span class="bento-action-title">{r.contact?.name || t('Позвонить')}</span>
                        <span class="bento-action-sub">{r.contact?.role ? tr(r.contact.role) : r.contact?.phone}</span>
                      </span>
                    </a>
                  )}
                  {mapHref && (
                    <a href={mapHref} target="_blank" rel="noopener noreferrer" class="bento bento--action">
                      <span class="bento-action-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z" />
                          <path d="M9 4v13.5M15 6.5V20" />
                        </svg>
                      </span>
                      <span class="bento-action-body">
                        <span class="bento-action-title">{t('Адрес')}</span>
                      </span>
                    </a>
                  )}
                </div>
              )}

              {hero.attachments.length > 0 && (
                <div class="bento bento--files" onClick={(e) => e.stopPropagation()}>
                  <span class="bento-label">📎 {t('Материалы от заказчика')}</span>
                  <AttachmentList attachments={hero.attachments} compact />
                </div>
              )}

              {/* 5. Подтверждение получения — один раз, без возможности случайно «сбросить» задание */}
              {assigned &&
                (acked ? (
                  <div class="crew-ack is-done" role="status">
                    ✓ {t('Вы подтвердили')} · {acked}
                  </div>
                ) : (
                  <button type="button" class="btn btn-primary crew-ack" onClick={(e) => handleAcknowledge(e, hero)}>
                    👍 {t('Получил, ознакомился')}
                  </button>
                ))}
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
                    {isMine(s) && !ackTime(s) ? (
                      <span class="crew-new-badge">{t('Новое')}</span>
                    ) : (
                      <span class="status-dot" style={{ backgroundColor: st.color }} />
                    )}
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
