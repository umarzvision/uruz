import { useMemo, useState } from 'preact/hooks';
import type { Shoot } from '../types/domain';
import { buildMapUrl } from '../lib/maps';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import { formatCountdown, formatRussianDate, getDushanbeParts } from '../lib/time';

interface OperatorViewProps {
  onOpenShoot: (shoot: Shoot) => void;
}

export function OperatorView({ onOpenShoot }: OperatorViewProps) {
  const { data, currentProfile, now, mapProvider, updateShoot, updateMemberProfile } = useApp();
  const todayStr = getDushanbeParts(now).dateStr;

  const [scope, setScope] = useState<'mine' | 'all'>(() =>
    currentProfile?.person_id ? 'mine' : 'all'
  );

  const myPersonId = currentProfile?.person_id ?? null;

  const upcomingShoots = useMemo(() => {
    return data.shoots.filter((s) => {
      // Черновики — это ещё не принятые админом заявки, операторам их не показываем
      if (s.deleted_at || s.status === 'cancelled' || s.status === 'delivered' || s.status === 'draft') return false;
      if (s.date && s.date < todayStr) return false;
      if (scope === 'mine' && myPersonId) {
        return (
          s.host_ids.includes(myPersonId) ||
          (s.operator_ids ?? []).includes(myPersonId) ||
          s.crew.some((c) => c.person_id === myPersonId)
        );
      }
      return true;
    });
  }, [data.shoots, todayStr, scope, myPersonId]);

  const handleCycleStatus = async (e: Event, shoot: Shoot) => {
    e.stopPropagation();
    const order: Shoot['status'][] = ['confirmed', 'today', 'shot', 'editing', 'delivered'];
    const idx = order.indexOf(shoot.status);
    if (idx === order.length - 1) return;
    const next = idx >= 0 ? order[idx + 1] : 'today';
    triggerHaptic(12);
    await updateShoot(shoot.id, { status: next }, 'status_changed');
  };

  return (
    <section class="operator-view" aria-label="Смены оператора и автора">
      <div class="operator-top-row">
        <div class="segmented" style={{ flex: 1 }}>
          <button
            type="button"
            class={`seg-btn ${scope === 'mine' ? 'is-active' : ''}`}
            onClick={() => setScope('mine')}
            disabled={!myPersonId}
          >
            Мои смены
          </button>
          <button
            type="button"
            class={`seg-btn ${scope === 'all' ? 'is-active' : ''}`}
            onClick={() => setScope('all')}
          >
            Все съёмки ({data.shoots.filter((s) => !s.deleted_at && s.status !== 'cancelled' && s.status !== 'delivered' && s.status !== 'draft' && (!s.date || s.date >= todayStr)).length})
          </button>
        </div>
      </div>

      {!myPersonId && currentProfile && (
        <div class="operator-bind-bar">
          <label for="op-self-bind">Выберите себя, чтобы видеть только свои смены:</label>
          <select
            id="op-self-bind"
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
            {data.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.role_label})
              </option>
            ))}
          </select>
        </div>
      )}

      {upcomingShoots.length === 0 ? (
        <div class="empty-hero-card">
          <div class="empty-hero-badge">Свободно</div>
          <h2 class="empty-hero-title">Ближайших смен нет</h2>
          <p class="empty-hero-text">
            {scope === 'mine'
              ? 'На вас пока не назначено предстоящих съёмок.'
              : 'Предстоящих съёмок в расписании пока нет.'}
          </p>
        </div>
      ) : (
        <div class="operator-cards-list">
          {upcomingShoots.map((shoot) => {
            const r = resolveShootEntities(shoot, data);
            const status = getStatusMeta(shoot.status);
            const cd = formatCountdown(shoot.date, shoot.time_start, now);
            const telHref = r.contact?.phone ? buildTelHref(r.contact.phone) : '';
            const mapHref = shoot.address
              ? buildMapUrl(shoot.address, shoot.landmark, mapProvider)
              : '';

            return (
              <article
                key={shoot.id}
                class="operator-card"
                onClick={() => onOpenShoot(shoot)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenShoot(shoot);
                  }
                }}
              >
                {/* 1. FIRST: DATE & TIME */}
                <div class="op-datetime-row">
                  <div class="op-datetime-main">
                    <span class="op-date">{formatRussianDate(shoot.date, { withWeekday: true })}</span>
                    <span class="op-time">
                      {shoot.time_start || 'Время уточняется'}
                      {shoot.time_end ? `–${shoot.time_end}` : ''}
                    </span>
                  </div>
                  <div class="op-right-badges">
                    <span class={`countdown-pill ${cd.isLive ? 'is-live' : ''}`}>{cd.label}</span>
                  </div>
                </div>

                {/* 2. SECOND: THEIR NAME (OPERATOR / AUTHOR) */}
                <div class="op-names-block">
                  {r.operators.length > 0 && (
                    <div class="op-name-row">
                      <span class="op-role-label">🎥 Оператор:</span>
                      <span class="op-person-chips">
                        {r.operators.map((op) => (
                          <span
                            key={op.id}
                            class={`op-person-name ${op.id === myPersonId ? 'is-me' : ''}`}
                          >
                            {op.id === myPersonId ? `Вы (${op.full_name})` : op.full_name}
                          </span>
                        ))}
                      </span>
                    </div>
                  )}

                  {r.hosts.length > 0 && (
                    <div class="op-name-row">
                      <span class="op-role-label">✍️ Автор:</span>
                      <span class="op-person-chips">
                        {r.hosts.map((au) => (
                          <span
                            key={au.id}
                            class={`op-person-name ${au.id === myPersonId ? 'is-me' : ''}`}
                          >
                            {au.id === myPersonId ? `Вы (${au.full_name})` : au.full_name}
                          </span>
                        ))}
                      </span>
                    </div>
                  )}

                  {r.operators.length === 0 && r.hosts.length === 0 && (
                    <div class="op-name-row">
                      <span class="meta-muted">Оператор и автор пока не назначены</span>
                    </div>
                  )}
                </div>

                {/* 3. SECONDARY: EVERYTHING ELSE */}
                <div class="op-secondary">
                  <div class="op-secondary-title">
                    <span class="status-dot" style={{ backgroundColor: status.color }} />
                    <span>{shoot.topic}</span>
                    {r.client && <span class="meta-muted"> · {r.client.name}</span>}
                    {shoot.language && <span class="lang-badge">🗣 {shoot.language}</span>}
                  </div>
                  {shoot.address && (
                    <div class="op-secondary-meta">
                      📍 {shoot.address}
                      {shoot.landmark ? ` (${shoot.landmark})` : ''}
                    </div>
                  )}
                </div>

                <div class="op-actions" onClick={(e) => e.stopPropagation()}>
                  {telHref && (
                    <a href={telHref} class="btn btn-sm btn-secondary">
                      📞 {r.contact?.name || 'Контакт'}
                    </a>
                  )}
                  {mapHref && (
                    <a
                      href={mapHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="btn btn-sm btn-secondary"
                    >
                      🗺 Маршрут
                    </a>
                  )}
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onClick={(e) => handleCycleStatus(e, shoot)}
                    title="Перевести на следующий этап"
                  >
                    ✓ {status.label} →
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
