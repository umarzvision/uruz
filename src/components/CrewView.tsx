import { useMemo, useState } from 'preact/hooks';
import type { PersonEntity, Shoot } from '../types/domain';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { getActualShoots } from '../lib/upcoming';
import { formatDayDate, translateNotification, useI18n } from '../lib/i18n';
import { useContentTranslation } from '../lib/contentTranslation';
import { TaskCard } from './TaskCard';
import { Icon } from './Icons';
import { enableNotificationsAndSync } from '../lib/notifications';

export type CrewKind = 'operator' | 'author';

interface CrewViewProps {
  kind: CrewKind;
  onOpenShoot: (shoot: Shoot) => void;
}


export function CrewView({ kind, onOpenShoot }: CrewViewProps) {
  const {
    data,
    currentProfile,
    now,
    acknowledgeShoot,
    updateMemberProfile,
    notifications,
    markNotificationRead,
    isDemoMode,
    pushPrefs,
    setPushPrefs,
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
  const myAlerts = notifications.filter(
    (n) => !n.read_at && currentProfile?.id && n.user_id === currentProfile.id
  );
  // Темы из уведомлений тоже переводим
  const alertTopics = myAlerts.flatMap((n) => [...(n.body ?? '').matchAll(/«([^»]+)»/g)].map((m) => m[1]));
  const tr = useContentTranslation(lang === 'tg' && !isDemoMode, [...textsToTranslate, ...alertTopics]);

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

  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const pushOn =
    pushPrefs.enabled && typeof Notification !== 'undefined' && Notification.permission === 'granted';

  const handleEnablePush = async () => {
    setPushBusy(true);
    // Оператору и автору — напоминания только о своих съёмках
    const next = { ...pushPrefs, enabled: true, onlyMyShoots: true };
    const res = await enableNotificationsAndSync(next, currentProfile?.id);
    setPushMsg(t(res.message));
    if (res.granted) setPushPrefs(next);
    setPushBusy(false);
  };

  return (
    <section class="crew-view" aria-label={t(kind === 'operator' ? 'Мои смены' : 'Мои задачи')}>
      {!pushOn && !isDemoMode && (
        <button type="button" class="btn btn-secondary crew-push" disabled={pushBusy} onClick={handleEnablePush}>
          <Icon name="bell" /> {t(pushBusy ? 'Включаем…' : 'Включить уведомления')}
        </button>
      )}
      {pushMsg && <p class="inline-warn" role="status">{pushMsg}</p>}

      {myAlerts.map((n) => {
        const shown = translateNotification(lang, n.title, n.body ?? '', tr);
        return (
        <div key={n.id} class="ad-notif-banner" role="status">
          <div>
            <strong><Icon name="bell" /> {shown.title}</strong>
            {shown.body && <div class="ad-notif-body">{shown.body}</div>}
          </div>
          <button type="button" class="btn btn-sm btn-secondary" onClick={() => markNotificationRead(n.id)}>
            {t('Ок')}
          </button>
        </div>
        );
      })}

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
                {p.full_name} ({tr(p.role_label)})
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
          const assigned = isMine(hero);
          const acked = ackTime(hero);
          return (
            <TaskCard shoot={hero} kind={kind} onOpen={onOpenShoot} tr={tr}>
              {/* Подтверждение получения — один раз, без возможности случайно «сбросить» задание */}
              {assigned &&
                (acked ? (
                  <div class="crew-ack is-done" role="status">
                    <Icon name="check" /> {t('Вы подтвердили')} · {acked}
                  </div>
                ) : (
                  <button type="button" class="btn btn-primary crew-ack" onClick={(e) => handleAcknowledge(e, hero)}>
                    <Icon name="check" /> {t('Получил, ознакомился')}
                  </button>
                ))}
            </TaskCard>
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
                    <Icon name="camera" /> {ops.length ? ops.map(nameOf).join(', ') : '—'} · <Icon name="mic" />{' '}
                    {hosts.length ? hosts.map(nameOf).join(', ') : '—'}
                  </span>
                  <span class="crew-row-topic">
                    {isMine(s) && !ackTime(s) ? (
                      <span class="crew-new-badge">{t('Новое')}</span>
                    ) : (
                      <span class="status-dot" style={{ backgroundColor: st.color }} />
                    )}
                    {tr(s.topic)}
                    {s.attachments.length > 0 && (
                      <>
                        {' · '}
                        <Icon name="clip" />
                      </>
                    )}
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
