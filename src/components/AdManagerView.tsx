import { useMemo, useState } from 'preact/hooks';
import type { Shoot } from '../types/domain';
import { parseWithClaudeFallback } from '../lib/llmParser';
import { needsLlmFallback, parseShootSummary } from '../lib/parser';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatDayDate, shootLanguageLabel, statusLabel, useI18n, translateNotification } from '../lib/i18n';
import { uploadAttachments } from '../lib/attachments';
import { AttachmentList, AttachmentPicker } from './Attachments';
import { SummaryInput, applyTemplateLabels } from './SummaryInput';
import { Icon } from './Icons';

export function AdManagerView() {
  const {
    data,
    currentProfile,
    createShootFromDraft,
    notifications,
    markNotificationRead,
    now,
    isDemoMode,
    updateShoot,
  } = useApp();
  const { lang, t } = useI18n();
  const summaryPlaceholder =
    lang === 'tg'
      ? 'Формат:\nФармоишгар:\nМавзӯъ:\nМуаллиф:\nЗабон:\nСуроға:\nСана:\nВақт:\nТамос:'
      : 'Формат:\nЗаказчик:\nТема:\nАвтор:\nЯзык:\nАдрес:\nДата:\nВремя:\nКонтакт:';

  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentShoot, setSentShoot] = useState<Shoot | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [submitError, setSubmitError] = useState('');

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
    setSubmitError('');
    try {
      // Сначала файлы: если загрузка не удалась, заявка не отправится без них
      const folder = `orders/${crypto.randomUUID?.() ?? Date.now()}`;
      const attachments = files.length
        ? await uploadAttachments(files, { folder, uploadedBy: currentProfile?.id ?? null })
        : [];

      const dicts = {
        formats: data.formats,
        clients: data.clients,
        people: data.people,
        contacts: data.contacts,
      };
      let draft = parseShootSummary(applyTemplateLabels(text, summaryPlaceholder), {
        referenceNow: now,
        dictionaries: dicts,
      });

      // Silently refine with Claude AI if structured labels were missing and backend is available
      if (needsLlmFallback(draft) && !isDemoMode && navigator.onLine) {
        const res = await parseWithClaudeFallback(text, dicts, now).catch(() => null);
        if (res && !res.error) draft = res.draft;
      }

      const created = await createShootFromDraft(draft, {
        asDraft: true,
        isAdOrder: true,
        attachments,
      });
      setSentShoot(created);
      setRawText('');
      setFiles([]);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('Не удалось отправить заявку'));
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
    <section class="ad-manager-wrap" aria-label={t('Заявка на съёмки')}>
      {unreadAlerts.map((n) => {
        const shown = translateNotification(lang, n.title, n.body ?? '');
        return (
        <div key={n.id} class="ad-notif-banner" role="status">
          <div>
            <strong><Icon name="bell" /> {shown.title}</strong>
            {shown.body && <div class="ad-notif-body">{shown.body}</div>}
          </div>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            onClick={() => markNotificationRead(n.id)}
          >
            {t('Ок')}
          </button>
        </div>
        );
      })}

      <div class="ad-manager-card">
        {sentShoot ? (
          <div class="ad-done-box">
            <div class="empty-hero-badge"><Icon name="check" /> {t('Отправлено')}</div>
            <h2 class="empty-hero-title">{t('Заявка отправлена админу')}</h2>
            <p class="empty-hero-text">
              {sentShoot.topic}
              {sentShoot.language ? ` · ${shootLanguageLabel(sentShoot.language, lang)}` : ''}
              {sentShoot.date ? ` · ${formatDayDate(sentShoot.date, lang)}` : ''}
              {sentShoot.attachments.length ? (
                <>
                  {' · '}
                  <Icon name="clip" /> {sentShoot.attachments.length}
                </>
              ) : null}
            </p>
            <button
              type="button"
              class="btn btn-primary btn-lg"
              onClick={() => setSentShoot(null)}
            >
              {t('Новая заявка')}
            </button>
          </div>
        ) : (
          <form class="parse-input-step" onSubmit={handleSubmit}>
            <div class="ad-card-head">
              <h1 class="ad-card-title">{t('Заявка на съёмки')}</h1>
            </div>

            <SummaryInput
              id="ad-summary-input"
              value={rawText}
              onInput={setRawText}
              withOperator={false}
              textareaClass="ad-summary-textarea"
              placeholder={summaryPlaceholder}
              autoFocus
            />

            <AttachmentPicker files={files} onChange={setFiles} demo={isDemoMode} disabled={submitting} />

            {submitError && <p class="form-error" role="alert"><Icon name="warning" /> {submitError}</p>}

            <button
              type="submit"
              class="btn btn-primary btn-lg"
              disabled={!rawText.trim() || submitting}
            >
              {submitting ? t(files.length ? 'Загружаем файлы…' : 'Отправляем…') : t('Отправить')}
            </button>
          </form>
        )}
      </div>

      {myOrders.length > 0 && (
        <details class="ad-history-details">
          <summary>{t('Мои заявки')} ({myOrders.length})</summary>
          <div class="day-shoots-list" style={{ marginTop: '10px' }}>
            {myOrders.map((s) => {
              const r = resolveShootEntities(s, data);
              const st = getStatusMeta(s.status);
              const stLabel = s.status === 'draft' ? t('Ждёт подтверждения') : statusLabel(s.status, lang);
              return (
                <div key={s.id} class="shoot-row-card" style={{ cursor: 'default' }}>
                  <div class="shoot-row-time">
                    <span>{s.time_start || '—:—'}</span>
                    <span class="status-dot" style={{ backgroundColor: st.color }} />
                  </div>
                  <div class="shoot-row-main">
                    <div class="shoot-row-title">{s.topic}</div>
                    <div class="shoot-row-sub">
                      {formatDayDate(s.date, lang)}
                      {s.language ? ` · ${shootLanguageLabel(s.language, lang)}` : ''}
                      {r.client?.name ? ` · ${r.client.name}` : ''} · <strong>{stLabel}</strong>
                    </div>
                    {s.attachments.length > 0 && <AttachmentList attachments={s.attachments} compact />}
                  </div>
                  {s.status === 'draft' && (
                    <button
                      type="button"
                      class="btn btn-sm btn-danger-ghost"
                      onClick={() => {
                        if (window.confirm(`${t('Отменить')}: «${s.topic}»?`)) {
                          updateShoot(s.id, { status: 'cancelled' }, 'cancelled');
                        }
                      }}
                    >
                      {t('Отменить')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}
