import { type Shoot } from '../types/domain';
import { getStatusMeta } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { TaskCard } from './TaskCard';
import { AcknowledgementsBlock } from './ShootDetailsModal';
import { getWeekBounds } from '../lib/time';
import { getActualShoots } from '../lib/upcoming';
import { Icon } from './Icons';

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
    updateShoot,
    acceptShootOrder,
    canEditShoots,
    canManageTeam,
  } = useApp();
  const weekBounds = getWeekBounds(now);

  const pendingOrders = canManageTeam
    ? data.shoots.filter((s) => !s.deleted_at && s.status === 'draft')
    : [];

  // Ближайшие актуальные съёмки: принятые и ещё не закончившиеся (без непринятых заявок и уже отснятых)
  const activeUpcoming = getActualShoots(data.shoots, now);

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
  const status = getStatusMeta(nextShoot.status);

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
              {pendingOrders[0].attachments?.length ? (
                <>
                  {' · '}
                  <Icon name="clip" /> {pendingOrders[0].attachments.length}
                </>
              ) : null}
            </button>
          </div>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            onClick={() => acceptShootOrder(pendingOrders[0].id)}
          >
            <Icon name="check" /> Принять
          </button>
        </div>
      )}

      <TaskCard shoot={nextShoot} kind="admin" onOpen={onOpenShoot}>
        <div class="admin-card-footer" onClick={(e) => e.stopPropagation()}>
          <AcknowledgementsBlock shoot={nextShoot} />
          <button
            type="button"
            class="btn btn-sm btn-secondary admin-status-btn"
            onClick={(e) => handleQuickAdvanceStatus(e, nextShoot)}
            title="Перевести на следующий этап"
          >
            <span class="status-dot" style={{ backgroundColor: status.color }} />
            {status.label} →
          </button>
        </div>
      </TaskCard>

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
