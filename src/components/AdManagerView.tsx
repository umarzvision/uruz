import { useMemo, useState } from 'preact/hooks';
import type { Shoot } from '../types/domain';
import { parseWithClaudeFallback } from '../lib/llmParser';
import { needsLlmFallback, parseShootSummary } from '../lib/parser';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatRussianDate } from '../lib/time';

export function AdManagerView() {
  const {
    data,
    currentProfile,
    createShootFromDraft,
    notifications,
    markNotificationRead,
    now,
    isDemoMode,
  } = useApp();

  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentShoot, setSentShoot] = useState<Shoot | null>(null);

  const unreadAlerts = useMemo(
    () =>
      notifications.filter(
        (n) =>
          !n.read_at &&
          ((currentProfile?.id && n.user_id === currentProfile.id) ||
            n.target_role === 'ad_manager')
      ),
    [notifications, currentProfile]
  );

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    const text = rawText.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    try {
      const dicts = {
        formats: data.formats,
        clients: data.clients,
        people: data.people,
        contacts: data.contacts,
      };
      let draft = parseShootSummary(text, { referenceNow: now, dictionaries: dicts });

      // Silently refine with Claude AI if structured labels were missing and backend is available
      if (needsLlmFallback(draft) && !isDemoMode && navigator.onLine) {
        const res = await parseWithClaudeFallback(text, dicts, now).catch(() => null);
        if (res && !res.error) draft = res.draft;
      }

      const created = await createShootFromDraft(draft, {
        asDraft: true,
        isAdOrder: true,
      });
      setSentShoot(created);
      setRawText('');
    } finally {
      setSubmitting(false);
    }
  };

  const myOrders = useMemo(() => {
    const mine = data.shoots.filter(
      (s) => !s.deleted_at && (!currentProfile?.id || s.created_by === currentProfile.id || isDemoMode)
    );
    return mine.slice(-8).reverse();
  }, [data.shoots, currentProfile, isDemoMode]);

  return (
    <section class="ad-manager-wrap" aria-label="Заявка на съёмки">
      {unreadAlerts.map((n) => (
        <div key={n.id} class="ad-notif-banner" role="status">
          <div>
            <strong>🔔 {n.title}</strong>
            {n.body && <div class="ad-notif-body">{n.body}</div>}
          </div>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            onClick={() => markNotificationRead(n.id)}
          >
            Ок
          </button>
        </div>
      ))}

      <div class="ad-manager-card">
        {sentShoot ? (
          <div class="ad-done-box">
            <div class="empty-hero-badge">✓ Отправлено</div>
            <h2 class="empty-hero-title">Заявка отправлена админу</h2>
            <p class="empty-hero-text">
              {sentShoot.topic}
              {sentShoot.language ? ` · ${sentShoot.language}` : ''}
              {sentShoot.date ? ` · ${formatRussianDate(sentShoot.date, { withYear: true })}` : ''}
            </p>
            <button
              type="button"
              class="btn btn-primary btn-lg"
              onClick={() => setSentShoot(null)}
            >
              Новая заявка
            </button>
          </div>
        ) : (
          <form class="parse-input-step" onSubmit={handleSubmit}>
            <div class="ad-card-head ad-card-head--row">
              <h1 class="ad-card-title">Заявка на съёмки</h1>
              <button
                type="button"
                class="btn btn-sm btn-ghost"
                onClick={() =>
                  setRawText(
                    'Формат: Дежурный по городу\nЗаказчик: ЗетМобайл\nТема: Акция Чархи икбол\nАвтор: Субхон Джалилов\nЯзык: Таджикский\nАдрес: Айни, 50/2, БЦ Созидание (ориентир Скорая)\nДата: 1.12\nВремя: 14:30\nКонтакт: 444448888 - Азиза пиар Менеджер'
                  )
                }
              >
                Пример
              </button>
            </div>

            <label class="visually-hidden" for="ad-summary-input">
              Заявка на съёмки
            </label>
            <textarea
              id="ad-summary-input"
              class="summary-textarea ad-summary-textarea"
              rows={9}
              value={rawText}
              onInput={(e) => setRawText((e.target as HTMLTextAreaElement).value)}
              placeholder={'Формат:\nЗаказчик:\nТема:\nАвтор:\nЯзык:\nАдрес:\nДата:\nВремя:\nКонтакт:'}
              autoFocus
            />

            <button
              type="submit"
              class="btn btn-primary btn-lg"
              disabled={!rawText.trim() || submitting}
            >
              {submitting ? 'Отправляем…' : 'Отправить'}
            </button>
          </form>
        )}
      </div>

      {myOrders.length > 0 && (
        <details class="ad-history-details">
          <summary>Мои заявки ({myOrders.length})</summary>
          <div class="day-shoots-list" style={{ marginTop: '10px' }}>
            {myOrders.map((s) => {
              const r = resolveShootEntities(s, data);
              const st = getStatusMeta(s.status);
              const statusLabel = s.status === 'draft' ? 'Ожидает принятия' : st.label;
              return (
                <div key={s.id} class="shoot-row-card" style={{ cursor: 'default' }}>
                  <div class="shoot-row-time">
                    <span>{s.time_start || '—:—'}</span>
                    <span class="status-dot" style={{ backgroundColor: st.color }} />
                  </div>
                  <div class="shoot-row-main">
                    <div class="shoot-row-title">{s.topic}</div>
                    <div class="shoot-row-sub">
                      {formatRussianDate(s.date, { withYear: false })}
                      {s.language ? ` · ${s.language}` : ''} · {r.client?.name || 'Без заказчика'} ·{' '}
                      <strong>{statusLabel}</strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}
