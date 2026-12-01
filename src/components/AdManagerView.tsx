import { useMemo, useState } from 'preact/hooks';
import type { ParsedShootDraft, Shoot } from '../types/domain';
import { findDraftConflicts } from '../lib/conflicts';
import { parseWithClaudeFallback } from '../lib/llmParser';
import { needsLlmFallback, parseShootSummary } from '../lib/parser';
import { normalizeTjPhone } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatRussianDate } from '../lib/time';

export function AdManagerView() {
  const {
    data,
    currentProfile,
    createShootFromDraft,
    now,
    conflictThresholdMinutes,
    isDemoMode,
  } = useApp();

  const [step, setStep] = useState<'input' | 'review' | 'done'>('input');
  const [rawText, setRawText] = useState('');
  const [draft, setDraft] = useState<ParsedShootDraft | null>(null);
  const [hostsText, setHostsText] = useState('');
  const [operatorsText, setOperatorsText] = useState('');
  const [savedShoot, setSavedShoot] = useState<Shoot | null>(null);
  const [clipboardErr, setClipboardErr] = useState('');
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState('');
  const [saving, setSaving] = useState(false);

  const runParse = (text: string) => {
    setLlmError('');
    const parsed = parseShootSummary(text, {
      referenceNow: now,
      dictionaries: {
        formats: data.formats,
        clients: data.clients,
        people: data.people,
        contacts: data.contacts,
      },
    });
    setDraft(parsed);
    setHostsText(parsed.hosts.join(', '));
    setOperatorsText((parsed.operators ?? []).join(', '));
    setStep('review');
  };

  const runClaude = async () => {
    setLlmError('');
    setLlmLoading(true);
    try {
      const res = await parseWithClaudeFallback(
        draft?.rawText || rawText,
        {
          formats: data.formats,
          clients: data.clients,
          people: data.people,
          contacts: data.contacts,
        },
        now
      );
      setDraft(res.draft);
      setHostsText(res.draft.hosts.join(', '));
      setOperatorsText((res.draft.operators ?? []).join(', '));
      if (res.error) setLlmError(res.error);
      setStep('review');
    } finally {
      setLlmLoading(false);
    }
  };

  const handlePaste = async () => {
    setClipboardErr('');
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) setClipboardErr('Буфер обмена пуст');
      else setRawText(t);
    } catch {
      setClipboardErr('Вставьте текст в окно вручную');
    }
  };

  const handleManual = () => {
    setDraft({
      format: '',
      formatId: null,
      client: '',
      clientId: null,
      topic: '',
      hosts: [],
      hostIds: [],
      operators: [],
      operatorIds: [],
      crew: [],
      address: '',
      landmark: '',
      date: null,
      timeStart: '',
      timeEnd: '',
      contactPhone: '',
      contactName: '',
      contactRole: '',
      contactId: null,
      notes: '',
      rawText: rawText.trim(),
      dubiousFields: [],
      warnings: [],
    });
    setHostsText('');
    setOperatorsText('');
    setStep('review');
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    try {
      const created = await createShootFromDraft(
        {
          ...draft,
          hosts: hostsText.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean),
          operators: operatorsText.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean),
          contactPhone: normalizeTjPhone(draft.contactPhone),
        },
        { asDraft: false }
      );
      setSavedShoot(created);
      setStep('done');
    } finally {
      setSaving(false);
    }
  };

  const draftConflicts = useMemo(() => {
    if (!draft) return [];
    const hostsArr = hostsText.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean);
    const opsArr = operatorsText.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean);
    return findDraftConflicts(draft, hostsArr, opsArr, data.shoots, data.people, conflictThresholdMinutes);
  }, [draft, hostsText, operatorsText, data.shoots, data.people, conflictThresholdMinutes]);

  const myOrders = useMemo(() => {
    const mine = data.shoots.filter(
      (s) => !s.deleted_at && (!currentProfile?.id || s.created_by === currentProfile.id || isDemoMode)
    );
    return mine.slice(-6).reverse();
  }, [data.shoots, currentProfile, isDemoMode]);

  return (
    <section class="ad-manager-wrap" aria-label="Передача заказа">
      <div class="ad-manager-card">
        {step === 'input' && (
          <div class="parse-input-step">
            <div class="ad-card-head">
              <h1 class="ad-card-title">Передать заказ на съёмку</h1>
              <p class="ad-card-sub">
                Вставьте или наберите саммари — оно попадёт в расписание команды.
              </p>
            </div>

            <div class="parse-toolbar">
              <button type="button" class="btn btn-sm btn-ghost" onClick={handlePaste}>
                📋 Вставить из буфера
              </button>
              <button
                type="button"
                class="btn btn-sm btn-ghost"
                onClick={() =>
                  setRawText(
                    'Формат: Дежурный по городу\nЗаказчик: ЗетМобайл\nТема: Акция Чархи икбол\nАвтор: Субхон Джалилов\nОператор: Фарход Каримов\nАдрес: Айни, 50/2, БЦ Созидание (ориентир Скорая)\nДата: 1.12\nВремя: 14:30\nКонтакт: 444448888 - Азиза пиар Менеджер'
                  )
                }
              >
                Пример
              </button>
            </div>

            {clipboardErr && <p class="inline-warn">{clipboardErr}</p>}

            <label class="visually-hidden" for="ad-summary-input">
              Текст саммари заказа
            </label>
            <textarea
              id="ad-summary-input"
              class="summary-textarea ad-summary-textarea"
              rows={9}
              value={rawText}
              onInput={(e) => setRawText((e.target as HTMLTextAreaElement).value)}
              placeholder={'Формат:\nЗаказчик:\nТема:\nАвтор:\nОператор:\nАдрес:\nДата:\nВремя:\nКонтакт:'}
              autoFocus
            />

            <div class="dialog-actions dialog-actions--spread">
              <button type="button" class="btn btn-ghost" onClick={handleManual}>
                Вручную
              </button>
              <div class="dialog-actions-right">
                {!isDemoMode && (
                  <button
                    type="button"
                    class="btn btn-secondary"
                    disabled={!rawText.trim() || llmLoading}
                    onClick={runClaude}
                  >
                    {llmLoading ? 'Claude…' : '✨ Claude AI'}
                  </button>
                )}
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!rawText.trim() || llmLoading}
                  onClick={() => runParse(rawText)}
                >
                  Разобрать и проверить →
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 'review' && draft && (
          <form class="review-form" onSubmit={handleSubmit}>
            <div class="ad-card-head">
              <h1 class="ad-card-title">Проверка заказа</h1>
              <p class="ad-card-sub">Проверьте поля и отправьте в команду.</p>
            </div>

            {(draft.warnings.length > 0 || needsLlmFallback(draft) || llmError) && (
              <div class="review-warnings">
                {draft.warnings.map((w, i) => (
                  <p key={i}>⚠️ {w}</p>
                ))}
                {llmError && <p>ℹ️ {llmError}</p>}
                {needsLlmFallback(draft) && !draft.usedFallback && !isDemoMode && (
                  <button type="button" class="btn btn-sm btn-secondary" onClick={runClaude} disabled={llmLoading}>
                    {llmLoading ? 'Запрос…' : '✨ Уточнить через Claude AI'}
                  </button>
                )}
              </div>
            )}

            {draftConflicts.length > 0 && (
              <div class="conflict-banner" role="alert">
                <strong>⚠️ На это время уже есть съёмка:</strong>
                {draftConflicts.map((c, idx) => (
                  <div key={idx}>
                    {c.personName} занят(а): «{c.otherShoot.topic}» ({c.otherShoot.time_start})
                  </div>
                ))}
              </div>
            )}

            <div class="form-grid-2">
              <div class={`field-box ${draft.dubiousFields.includes('format') ? 'is-dubious' : ''}`}>
                <label for="ad-format">Формат</label>
                <input
                  id="ad-format"
                  type="text"
                  list="anjom-ad-formats"
                  value={draft.format}
                  onInput={(e) => setDraft({ ...draft, format: (e.target as HTMLInputElement).value, formatId: null })}
                />
                <datalist id="anjom-ad-formats">
                  {data.formats.map((f) => <option key={f.id} value={f.name} />)}
                </datalist>
              </div>

              <div class={`field-box ${draft.dubiousFields.includes('client') ? 'is-dubious' : ''}`}>
                <label for="ad-client">Заказчик</label>
                <input
                  id="ad-client"
                  type="text"
                  list="anjom-ad-clients"
                  value={draft.client}
                  onInput={(e) => setDraft({ ...draft, client: (e.target as HTMLInputElement).value, clientId: null })}
                />
                <datalist id="anjom-ad-clients">
                  {data.clients.map((c) => <option key={c.id} value={c.name} />)}
                </datalist>
              </div>
            </div>

            <div class={`field-box ${draft.dubiousFields.includes('topic') ? 'is-dubious' : ''}`}>
              <label for="ad-topic">Тема</label>
              <input
                id="ad-topic"
                type="text"
                value={draft.topic}
                onInput={(e) => setDraft({ ...draft, topic: (e.target as HTMLInputElement).value })}
              />
            </div>

            <div class="form-grid-2">
              <div class="field-box">
                <label for="ad-hosts">Автор</label>
                <input
                  id="ad-hosts"
                  type="text"
                  list="anjom-ad-people"
                  value={hostsText}
                  onInput={(e) => setHostsText((e.target as HTMLInputElement).value)}
                  placeholder="Имя автора"
                />
              </div>

              <div class="field-box">
                <label for="ad-ops">Оператор</label>
                <input
                  id="ad-ops"
                  type="text"
                  list="anjom-ad-people"
                  value={operatorsText}
                  onInput={(e) => setOperatorsText((e.target as HTMLInputElement).value)}
                  placeholder="Имя оператора"
                />
              </div>
              <datalist id="anjom-ad-people">
                {data.people.map((p) => <option key={p.id} value={p.full_name} />)}
              </datalist>
            </div>

            <div class="form-grid-3">
              <div class={`field-box ${draft.dubiousFields.includes('date') ? 'is-dubious' : ''}`}>
                <label for="ad-date">Дата</label>
                <input
                  id="ad-date"
                  type="date"
                  value={draft.date ?? ''}
                  onInput={(e) => setDraft({ ...draft, date: (e.target as HTMLInputElement).value || null })}
                />
              </div>
              <div class={`field-box ${draft.dubiousFields.includes('timeStart') ? 'is-dubious' : ''}`}>
                <label for="ad-time">Время</label>
                <input
                  id="ad-time"
                  type="time"
                  value={draft.timeStart}
                  onInput={(e) => setDraft({ ...draft, timeStart: (e.target as HTMLInputElement).value })}
                />
              </div>
              <div class="field-box">
                <label for="ad-phone">Телефон контакта</label>
                <input
                  id="ad-phone"
                  type="tel"
                  value={draft.contactPhone}
                  onInput={(e) => setDraft({ ...draft, contactPhone: (e.target as HTMLInputElement).value })}
                />
              </div>
            </div>

            <div class="form-grid-2">
              <div class={`field-box ${draft.dubiousFields.includes('address') ? 'is-dubious' : ''}`}>
                <label for="ad-addr">Адрес</label>
                <input
                  id="ad-addr"
                  type="text"
                  value={draft.address}
                  onInput={(e) => setDraft({ ...draft, address: (e.target as HTMLInputElement).value })}
                />
              </div>
              <div class="field-box">
                <label for="ad-lm">Ориентир</label>
                <input
                  id="ad-lm"
                  type="text"
                  value={draft.landmark}
                  onInput={(e) => setDraft({ ...draft, landmark: (e.target as HTMLInputElement).value })}
                />
              </div>
            </div>

            <div class="field-box">
              <label for="ad-notes">Примечания</label>
              <textarea
                id="ad-notes"
                rows={2}
                value={draft.notes}
                onInput={(e) => setDraft({ ...draft, notes: (e.target as HTMLTextAreaElement).value })}
              />
            </div>

            <div class="dialog-actions dialog-actions--spread">
              <button type="button" class="btn btn-ghost" onClick={() => setStep('input')}>
                ← Назад
              </button>
              <button type="submit" class="btn btn-primary" disabled={saving}>
                {saving ? 'Отправляем…' : 'Отправить заказ в расписание'}
              </button>
            </div>
          </form>
        )}

        {step === 'done' && savedShoot && (
          <div class="ad-done-box">
            <div class="empty-hero-badge">✓ Отправлено</div>
            <h2 class="empty-hero-title">Заказ передан команде</h2>
            <p class="empty-hero-text">
              {savedShoot.topic} · {formatRussianDate(savedShoot.date, { withYear: true })}
              {savedShoot.time_start ? ` в ${savedShoot.time_start}` : ''}
            </p>
            <button
              type="button"
              class="btn btn-primary btn-lg"
              onClick={() => {
                setRawText('');
                setDraft(null);
                setSavedShoot(null);
                setStep('input');
              }}
            >
              ＋ Передать ещё один заказ
            </button>
          </div>
        )}
      </div>

      {myOrders.length > 0 && (
        <details class="ad-history-details">
          <summary>Мои переданные заказы ({myOrders.length})</summary>
          <div class="day-shoots-list" style={{ marginTop: '10px' }}>
            {myOrders.map((s) => {
              const r = resolveShootEntities(s, data);
              const st = getStatusMeta(s.status);
              return (
                <div key={s.id} class="shoot-row-card" style={{ cursor: 'default' }}>
                  <div class="shoot-row-time">
                    <span>{s.time_start || '—:—'}</span>
                    <span class="status-dot" style={{ backgroundColor: st.color }} />
                  </div>
                  <div class="shoot-row-main">
                    <div class="shoot-row-title">{s.topic}</div>
                    <div class="shoot-row-sub">
                      {formatRussianDate(s.date, { withYear: false })} · {r.client?.name || 'Без заказчика'} · {st.label}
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
