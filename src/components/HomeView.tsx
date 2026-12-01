import { IMPORTANCE_META, PRIORITY_META, type Shoot } from '../types/domain';
import { buildMapUrl } from '../lib/maps';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { formatCountdown, formatRussianDate, getDushanbeParts, getWeekBounds } from '../lib/time';

interface HomeViewProps {
  onOpenShoot: (shoot: Shoot) => void;
  onOpenUpcoming: () => void;
  onOpenCalendar: () => void;
  onOpenCreate: () => void;
}

export function HomeView({
  onOpenShoot,
  onOpenUpcoming,
  onOpenCalendar,
  onOpenCreate,
}: HomeViewProps) {
  const {
    data,
    now,
    mapProvider,
    updateShoot,
    acceptShootOrder,
    canEditShoots,
    canManageTeam,
  } = useApp();
  const todayStr = getDushanbeParts(now).dateStr;
  const weekBounds = getWeekBounds(now);

  const pendingOrders = canManageTeam
    ? data.shoots.filter((s) => !s.deleted_at && s.status === 'draft')
    : [];

  // Active shoots that haven't been cancelled or delivered yet
  const activeUpcoming = data.shoots.filter((s) => {
    if (s.status === 'cancelled' || s.status === 'delivered') return false;
    if (!s.date) return false;
    // Include today's shoots even if time started recently, plus all future shoots
    return s.date >= todayStr;
  });

  const nextShoot = activeUpcoming[0] ?? null;
  const thisWeekRest = activeUpcoming.slice(1).filter((s) => s.date && s.date <= weekBounds.end);
  const remainingTotal = Math.max(0, activeUpcoming.length - 1);

  const handleQuickAdvanceStatus = async (e: Event, shoot: Shoot) => {
    e.stopPropagation();
    const order: Shoot['status'][] = ['draft', 'confirmed', 'today', 'shot', 'editing', 'delivered'];
    const idx = order.indexOf(shoot.status);
    const nextStatus = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : 'delivered';
    triggerHaptic(14);
    await updateShoot(shoot.id, { status: nextStatus }, 'status_changed');
  };

  if (!nextShoot) {
    return (
      <section class="home-section" aria-label="Ближайшая съёмка">
        <div class="empty-hero-card">
          <div class="empty-hero-badge">Спокойный день</div>
          <h1 class="empty-hero-title">Сегодня съёмок нет</h1>
          <p class="empty-hero-text">
            В расписании пока нет предстоящих съёмок. Вставьте текстовое саммари от заказчика — Anjom сам
            разберёт его по полям.
          </p>
          <div class="empty-hero-actions">
            {canEditShoots && (
              <button type="button" class="btn btn-primary btn-lg" onClick={onOpenCreate}>
                ＋ Новая съёмка
              </button>
            )}
            <button type="button" class="btn btn-ghost btn-lg mobile-only" onClick={onOpenCalendar}>
              Открыть календарь
            </button>
          </div>
        </div>
      </section>
    );
  }

  const resolved = resolveShootEntities(nextShoot, data);
  const status = getStatusMeta(nextShoot.status);
  const countdown = formatCountdown(nextShoot.date, nextShoot.time_start, now);
  const prio = PRIORITY_META[nextShoot.priority];
  const imp = IMPORTANCE_META[nextShoot.importance];
  const telHref = resolved.contact?.phone ? buildTelHref(resolved.contact.phone) : '';
  const mapHref = nextShoot.address
    ? buildMapUrl(nextShoot.address, nextShoot.landmark, mapProvider)
    : '';
  const isToday = nextShoot.date === todayStr;

  return (
    <section class="home-section" aria-label="Ближайшая съёмка">
      {pendingOrders.length > 0 && (
        <div class="incoming-orders-strip">
          <div class="incoming-order-info">
            <span class="status-banner is-syncing">Заявка ({pendingOrders.length})</span>
            <button
              type="button"
              class="incoming-order-link"
              onClick={() => onOpenShoot(pendingOrders[0])}
            >
              {pendingOrders[0].topic}
            </button>
          </div>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            onClick={() => acceptShootOrder(pendingOrders[0].id)}
          >
            ✓ Принять
          </button>
        </div>
      )}

      <div class="hero-kicker-row">
        <span class="hero-kicker">{isToday ? 'Ближайшая съёмка' : 'Следующая съёмка'}</span>
        <span class={`countdown-pill ${countdown.isLive ? 'is-live' : ''}`}>{countdown.label}</span>
      </div>

      <article
        class="hero-card"
        onClick={() => onOpenShoot(nextShoot)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenShoot(nextShoot);
          }
        }}
      >
        <div class="hero-card-top">
          <div class="hero-badges">
            {resolved.format && (
              <span
                class="format-pill"
                style={{ '--pill-color': resolved.format.color } as Record<string, string>}
              >
                {resolved.format.name}
              </span>
            )}
            <span
              class="status-pill"
              style={{ '--pill-color': status.color } as Record<string, string>}
            >
              <span class="status-dot" />
              {status.label}
            </span>
          </div>

          <div class="matrix-indicators" title={`Приоритет: ${prio.label} · Важность: ${imp.label}`}>
            {nextShoot.priority !== 'normal' && (
              <span
                class="matrix-dot"
                style={{ backgroundColor: prio.color }}
                aria-label={`Приоритет: ${prio.label}`}
              />
            )}
            {imp.star && (
              <span class="vip-star" aria-label="Ключевой заказчик">
                ★
              </span>
            )}
            {nextShoot.importance === 'important' && (
              <span class="importance-tag">Важная</span>
            )}
          </div>
        </div>

        <h1 class="hero-topic">{nextShoot.topic}</h1>
        {resolved.client && <p class="hero-client">{resolved.client.name}</p>}

        <div class="hero-meta-grid">
          <div class="hero-meta-row">
            <span class="meta-icon" aria-hidden="true">🕒</span>
            <span>
              <strong>{formatRussianDate(nextShoot.date, { withWeekday: true })}</strong>
              {nextShoot.time_start ? ` · ${nextShoot.time_start}` : ''}
              {nextShoot.time_end ? `–${nextShoot.time_end}` : ''}
            </span>
          </div>

          {nextShoot.address && (
            <div class="hero-meta-row">
              <span class="meta-icon" aria-hidden="true">📍</span>
              <span>
                {nextShoot.address}
                {nextShoot.landmark && <span class="meta-muted"> ({nextShoot.landmark})</span>}
              </span>
            </div>
          )}

          {resolved.hosts.length > 0 && (
            <div class="hero-meta-row">
              <span class="meta-icon" aria-hidden="true">✍️</span>
              <span>
                <span class="meta-muted">Автор: </span>
                {resolved.hosts.map((h) => h.full_name).join(', ')}
              </span>
            </div>
          )}

          {resolved.operators.length > 0 && (
            <div class="hero-meta-row">
              <span class="meta-icon" aria-hidden="true">🎥</span>
              <span>
                <span class="meta-muted">Оператор: </span>
                {resolved.operators.map((o) => o.full_name).join(', ')}
              </span>
            </div>
          )}

          {nextShoot.language && (
            <div class="hero-meta-row">
              <span class="meta-icon" aria-hidden="true">🗣</span>
              <span>
                <span class="meta-muted">Язык: </span>
                {nextShoot.language}
              </span>
            </div>
          )}
        </div>

        <div class="hero-quick-actions" onClick={(e) => e.stopPropagation()}>
          {telHref ? (
            <a
              href={telHref}
              class="quick-action-btn"
              aria-label={`Позвонить ${resolved.contact?.name || 'контакту'}`}
              onClick={() => triggerHaptic(10)}
            >
              <span class="qa-icon" aria-hidden="true">📞</span>
              <span class="qa-label">{resolved.contact?.name || 'Контакт'}</span>
            </a>
          ) : (
            <button
              type="button"
              class="quick-action-btn"
              onClick={() => onOpenShoot(nextShoot)}
              aria-label="Открыть контакт"
            >
              <span class="qa-icon" aria-hidden="true">📞</span>
              <span class="qa-label">Контакт</span>
            </button>
          )}

          {mapHref ? (
            <a
              href={mapHref}
              target="_blank"
              rel="noopener noreferrer"
              class="quick-action-btn"
              aria-label="Открыть маршрут на карте"
              onClick={() => triggerHaptic(10)}
            >
              <span class="qa-icon" aria-hidden="true">🗺</span>
              <span class="qa-label">Маршрут</span>
            </a>
          ) : (
            <button
              type="button"
              class="quick-action-btn"
              onClick={() => onOpenShoot(nextShoot)}
            >
              <span class="qa-icon" aria-hidden="true">🗺</span>
              <span class="qa-label">Адрес</span>
            </button>
          )}

          <button
            type="button"
            class="quick-action-btn quick-action-btn--accent"
            onClick={(e) => handleQuickAdvanceStatus(e, nextShoot)}
            aria-label="Переключить статус съёмки"
          >
            <span class="qa-icon" aria-hidden="true">✓</span>
            <span class="qa-label">Статус</span>
          </button>
        </div>
      </article>

      {remainingTotal > 0 ? (
        <button type="button" class="upcoming-strip" onClick={onOpenUpcoming}>
          <span>
            {thisWeekRest.length > 0
              ? `Дальше: ещё ${thisWeekRest.length} ${pluralizeShoots(thisWeekRest.length)} на этой неделе`
              : `Дальше: ещё ${remainingTotal} ${pluralizeShoots(remainingTotal)} в плане`}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      ) : (
        <p class="upcoming-strip upcoming-strip--quiet">Больше съёмок на этой неделе нет</p>
      )}
    </section>
  );
}

function pluralizeShoots(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'съёмка';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'съёмки';
  return 'съёмок';
}
