import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  IMPORTANCE_META,
  PRIORITY_META,
  SHOOT_STATUSES,
  type ParsedShootDraft,
  type Shoot,
  type ShootImportance,
  type ShootPriority,
  type ShootStatus,
} from '../types/domain';
import { findDraftConflicts } from '../lib/conflicts';
import { parseWithClaudeFallback } from '../lib/llmParser';
import { needsLlmFallback, parseShootSummary } from '../lib/parser';
import { normalizeTjPhone } from '../lib/phone';
import { useApp } from '../lib/store';
import { Dialog } from './Dialog';

interface ParseModalProps {
  open: boolean;
  initialText?: string;
  onClose: () => void;
  onSaved: (shoot: Shoot) => void;
}

export function ParseModal({ open, initialText = '', onClose, onSaved }: ParseModalProps) {
  const { data, createShootFromDraft, now, conflictThresholdMinutes, isDemoMode } = useApp();
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [rawText, setRawText] = useState('');
  const [draft, setDraft] = useState<ParsedShootDraft | null>(null);
  const [hostsText, setHostsText] = useState('');
  const [operatorsText, setOperatorsText] = useState('');
  const [status, setStatus] = useState<ShootStatus>('confirmed');
  const [priority, setPriority] = useState<ShootPriority>('normal');
  const [importance, setImportance] = useState<ShootImportance>('normal');
  const [mergeClientId, setMergeClientId] = useState<string | null>(null);
  const [clipboardError, setClipboardError] = useState('');
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState('');
  const [saving, setSaving] = useState(false);

  const runParse = (text: string) => {
    setLlmError('');
    try {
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
      setMergeClientId(null);
      setStatus(needsLlmFallback(parsed) ? 'draft' : 'confirmed');
      setPriority('normal');
      setImportance('normal');
      setStep('review');
    } catch {
      const fallback: ParsedShootDraft = {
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
        language: '',
        notes: text,
        rawText: text,
        dubiousFields: ['format', 'client', 'topic', 'date', 'timeStart', 'address'],
        warnings: ['Не удалось автоматически разобрать текст — сохранён оригинал для ручной правки'],
      };
      setDraft(fallback);
      setHostsText('');
      setOperatorsText('');
      setStatus('draft');
      setStep('review');
    }
  };

  const runClaudeParse = async (textToParse: string) => {
    setLlmError('');
    setLlmLoading(true);
    try {
      const res = await parseWithClaudeFallback(
        textToParse,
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
      setMergeClientId(null);
      setStatus(needsLlmFallback(res.draft) ? 'draft' : 'confirmed');
      if (res.error) setLlmError(res.error);
      setStep('review');
    } finally {
      setLlmLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setClipboardError('');
    setLlmError('');
    if (initialText.trim()) {
      setRawText(initialText);
      runParse(initialText);
    } else {
      setStep('input');
      setRawText('');
      setDraft(null);
    }
  }, [open, initialText]);

  const handlePasteClipboard = async () => {
    setClipboardError('');
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardError('Буфер обмена пуст');
        return;
      }
      setRawText(text);
    } catch {
      setClipboardError('Браузер не разрешил чтение буфера — вставьте текст вручную');
    }
  };

  const handleManualEmpty = () => {
    const empty: ParsedShootDraft = {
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
      language: '',
      notes: '',
      rawText: rawText.trim(),
      dubiousFields: [],
      warnings: [],
    };
    setDraft(empty);
    setHostsText('');
    setOperatorsText('');
    setStatus('confirmed');
    setPriority('normal');
    setImportance('normal');
    setMergeClientId(null);
    setStep('review');
  };

  const handleSave = async (asDraft: boolean) => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const updatedDraft: ParsedShootDraft = {
        ...draft,
        hosts: hostsText
          .split(/[,;/]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        operators: operatorsText
          .split(/[,;/]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        contactPhone: normalizeTjPhone(draft.contactPhone),
      };
      const shoot = await createShootFromDraft(updatedDraft, {
        asDraft,
        mergeClientId,
        status,
        priority,
        importance,
      });
      onSaved(shoot);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const draftConflicts = useMemo(() => {
    if (!draft) return [];
    const hostsArr = hostsText
      .split(/[,;/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const opsArr = operatorsText
      .split(/[,;/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return findDraftConflicts(draft, hostsArr, opsArr, data.shoots, data.people, conflictThresholdMinutes);
  }, [draft, hostsText, operatorsText, data.shoots, data.people, conflictThresholdMinutes]);

  const isDubious = (field: string) => Boolean(draft?.dubiousFields.includes(field));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={step === 'input' ? 'Новая съёмка' : 'Проверка перед сохранением'}
      subtitle={
        step === 'input'
          ? 'Вставьте текстовое саммари — поля заполнятся автоматически'
          : 'Проверьте распознанные данные и нажмите «Сохранить»'
      }
    >
      {step === 'input' && (
        <div class="parse-input-step">
          <div class="parse-toolbar">
            <button type="button" class="btn btn-sm btn-ghost" onClick={handlePasteClipboard}>
              📋 Вставить из буфера
            </button>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              onClick={() =>
                setRawText(
                  'Формат: Дежурный по городу\nЗаказчик: ЗетМобайл\nТема: Акция Чархи икбол\nАвтор: Субхон Джалилов\nОператор: Фарход Каримов\nЯзык: Таджикский\nАдрес: Айни, 50/2, БЦ Созидание (ориентир Скорая)\nДата: 1.12\nВремя: 14:30\nКонтакт: 444448888 - Азиза пиар Менеджер'
                )
              }
            >
              Пример
            </button>
          </div>

          {clipboardError && <p class="inline-warn">{clipboardError}</p>}

          <label class="visually-hidden" for="summary-textarea">
            Текст саммари
          </label>
          <textarea
            id="summary-textarea"
            class="summary-textarea"
            rows={9}
            value={rawText}
            onInput={(e) => setRawText((e.target as HTMLTextAreaElement).value)}
            placeholder={'Формат: ...\nЗаказчик: ...\nТема: ...\nАвтор: ...\nОператор: ...\nЯзык: ...\nАдрес: ...\nДата: ...\nВремя: ...\nКонтакт: ...'}
            autoFocus
          />

          <div class="dialog-actions dialog-actions--spread">
            <button type="button" class="btn btn-ghost" onClick={handleManualEmpty}>
              Вручную
            </button>
            <div class="dialog-actions-right">
              {!isDemoMode && (
                <button
                  type="button"
                  class="btn btn-secondary"
                  disabled={!rawText.trim() || llmLoading}
                  onClick={() => runClaudeParse(rawText)}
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
                Разобрать →
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 'review' && draft && (
        <form
          class="review-form"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave(false);
          }}
        >
          {(draft.warnings.length > 0 || needsLlmFallback(draft) || llmError) && (
            <div class="review-warnings">
              {draft.warnings.map((w, idx) => (
                <p key={idx}>⚠️ {w}</p>
              ))}
              {llmError && <p>ℹ️ {llmError}</p>}
              {needsLlmFallback(draft) && !draft.usedFallback && (
                <div class="settings-row-actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-secondary"
                    disabled={llmLoading}
                    onClick={() => runClaudeParse(draft.rawText || rawText)}
                  >
                    {llmLoading ? 'Запрашиваем Claude AI…' : '✨ Уточнить через Claude AI'}
                  </button>
                </div>
              )}
              {draft.clientMatchSuggestion && !mergeClientId && (
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    setMergeClientId(draft.clientMatchSuggestion!.id);
                    setDraft({
                      ...draft,
                      client: draft.clientMatchSuggestion!.name,
                      clientId: draft.clientMatchSuggestion!.id,
                      dubiousFields: draft.dubiousFields.filter((f) => f !== 'client'),
                    });
                  }}
                >
                  Объединить с «{draft.clientMatchSuggestion.name}»
                </button>
              )}
            </div>
          )}

          {draftConflicts.length > 0 && (
            <div class="conflict-banner" role="alert">
              <strong>⚠️ Конфликт расписания:</strong>
              {draftConflicts.map((c, idx) => (
                <div key={idx}>
                  {c.personName}: {c.kind === 'overlap' ? 'пересечение по времени' : `перерыв всего ${c.gapMinutes} мин`} с «{c.otherShoot.topic}» ({c.otherShoot.time_start})
                </div>
              ))}
            </div>
          )}

          <div class="form-grid-2">
            <div class={`field-box ${isDubious('format') ? 'is-dubious' : ''}`}>
              <label for="rev-format">Формат</label>
              <input
                id="rev-format"
                type="text"
                list="anjom-formats-list"
                value={draft.format}
                onInput={(e) =>
                  setDraft({ ...draft, format: (e.target as HTMLInputElement).value, formatId: null })
                }
                placeholder="Напр.: Дежурный по городу"
              />
              <datalist id="anjom-formats-list">
                {data.formats.map((f) => (
                  <option key={f.id} value={f.name} />
                ))}
              </datalist>
            </div>

            <div class={`field-box ${isDubious('client') ? 'is-dubious' : ''}`}>
              <label for="rev-client">Заказчик</label>
              <input
                id="rev-client"
                type="text"
                list="anjom-clients-list"
                value={draft.client}
                onInput={(e) => {
                  setMergeClientId(null);
                  setDraft({ ...draft, client: (e.target as HTMLInputElement).value, clientId: null });
                }}
                placeholder="Напр.: ЗетМобайл"
              />
              <datalist id="anjom-clients-list">
                {data.clients.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </div>
          </div>

          <div class="form-grid-2">
            <div class={`field-box ${isDubious('topic') ? 'is-dubious' : ''}`}>
              <label for="rev-topic">Тема съёмки</label>
              <input
                id="rev-topic"
                type="text"
                value={draft.topic}
                onInput={(e) => setDraft({ ...draft, topic: (e.target as HTMLInputElement).value })}
                placeholder="О чём снимаем"
              />
            </div>

            <div class="field-box">
              <label for="rev-language">Язык</label>
              <input
                id="rev-language"
                type="text"
                list="anjom-languages-list"
                value={draft.language}
                onInput={(e) => setDraft({ ...draft, language: (e.target as HTMLInputElement).value })}
                placeholder="Таджикский / Русский"
              />
              <datalist id="anjom-languages-list">
                <option value="Таджикский" />
                <option value="Русский" />
                <option value="Русский / Таджикский" />
                <option value="Английский" />
                <option value="Узбекский" />
              </datalist>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field-box">
              <label for="rev-hosts">Автор / авторы</label>
              <input
                id="rev-hosts"
                type="text"
                list="anjom-people-list"
                value={hostsText}
                onInput={(e) => setHostsText((e.target as HTMLInputElement).value)}
                placeholder="Имя Фамилия (через запятую)"
              />
            </div>

            <div class="field-box">
              <label for="rev-operators">Оператор / операторы</label>
              <input
                id="rev-operators"
                type="text"
                list="anjom-people-list"
                value={operatorsText}
                onInput={(e) => setOperatorsText((e.target as HTMLInputElement).value)}
                placeholder="Имя Фамилия (через запятую)"
              />
            </div>
            <datalist id="anjom-people-list">
              {data.people.map((p) => (
                <option key={p.id} value={p.full_name} />
              ))}
            </datalist>
          </div>

          <div class="form-grid-3">
            <div class={`field-box ${isDubious('date') ? 'is-dubious' : ''}`}>
              <label for="rev-date">Дата</label>
              <input
                id="rev-date"
                type="date"
                value={draft.date ?? ''}
                onInput={(e) =>
                  setDraft({ ...draft, date: (e.target as HTMLInputElement).value || null })
                }
              />
            </div>

            <div class={`field-box ${isDubious('timeStart') ? 'is-dubious' : ''}`}>
              <label for="rev-time-start">Начало</label>
              <input
                id="rev-time-start"
                type="time"
                value={draft.timeStart}
                onInput={(e) =>
                  setDraft({ ...draft, timeStart: (e.target as HTMLInputElement).value })
                }
              />
            </div>

            <div class="field-box">
              <label for="rev-time-end">Окончание</label>
              <input
                id="rev-time-end"
                type="time"
                value={draft.timeEnd}
                onInput={(e) =>
                  setDraft({ ...draft, timeEnd: (e.target as HTMLInputElement).value })
                }
              />
            </div>
          </div>

          <div class="form-grid-2">
            <div class={`field-box ${isDubious('address') ? 'is-dubious' : ''}`}>
              <label for="rev-address">Адрес</label>
              <input
                id="rev-address"
                type="text"
                value={draft.address}
                onInput={(e) =>
                  setDraft({ ...draft, address: (e.target as HTMLInputElement).value })
                }
                placeholder="Улица, дом, объект"
              />
            </div>

            <div class="field-box">
              <label for="rev-landmark">Ориентир</label>
              <input
                id="rev-landmark"
                type="text"
                value={draft.landmark}
                onInput={(e) =>
                  setDraft({ ...draft, landmark: (e.target as HTMLInputElement).value })
                }
                placeholder="Рядом с..."
              />
            </div>
          </div>

          <div class="form-grid-3">
            <div class="field-box">
              <label for="rev-phone">Телефон</label>
              <input
                id="rev-phone"
                type="tel"
                value={draft.contactPhone}
                onInput={(e) =>
                  setDraft({
                    ...draft,
                    contactPhone: (e.target as HTMLInputElement).value,
                    contactId: null,
                  })
                }
                onBlur={() =>
                  setDraft((prev) =>
                    prev ? { ...prev, contactPhone: normalizeTjPhone(prev.contactPhone) } : prev
                  )
                }
                placeholder="+992 XX XXX XXXX"
              />
            </div>

            <div class="field-box">
              <label for="rev-cname">Имя контакта</label>
              <input
                id="rev-cname"
                type="text"
                value={draft.contactName}
                onInput={(e) =>
                  setDraft({
                    ...draft,
                    contactName: (e.target as HTMLInputElement).value,
                    contactId: null,
                  })
                }
                placeholder="Азиза"
              />
            </div>

            <div class="field-box">
              <label for="rev-crole">Роль</label>
              <input
                id="rev-crole"
                type="text"
                value={draft.contactRole}
                onInput={(e) =>
                  setDraft({
                    ...draft,
                    contactRole: (e.target as HTMLInputElement).value,
                    contactId: null,
                  })
                }
                placeholder="PR-менеджер"
              />
            </div>
          </div>

          <div class="form-grid-3">
            <div class="field-box">
              <label for="rev-status">Статус</label>
              <select
                id="rev-status"
                value={status}
                onChange={(e) => setStatus((e.target as HTMLSelectElement).value as ShootStatus)}
              >
                {SHOOT_STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div class="field-box">
              <label for="rev-prio">Приоритет</label>
              <select
                id="rev-prio"
                value={priority}
                onChange={(e) => setPriority((e.target as HTMLSelectElement).value as ShootPriority)}
              >
                {(Object.keys(PRIORITY_META) as ShootPriority[]).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_META[p].label}
                  </option>
                ))}
              </select>
            </div>

            <div class="field-box">
              <label for="rev-imp">Важность</label>
              <select
                id="rev-imp"
                value={importance}
                onChange={(e) =>
                  setImportance((e.target as HTMLSelectElement).value as ShootImportance)
                }
              >
                {(Object.keys(IMPORTANCE_META) as ShootImportance[]).map((imp) => (
                  <option key={imp} value={imp}>
                    {IMPORTANCE_META[imp].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div class="field-box">
            <label for="rev-notes">Примечания</label>
            <textarea
              id="rev-notes"
              rows={3}
              value={draft.notes}
              onInput={(e) => setDraft({ ...draft, notes: (e.target as HTMLTextAreaElement).value })}
              placeholder="Детали, реквизит, доп. контакты"
            />
          </div>

          <div class="dialog-actions dialog-actions--spread">
            <button type="button" class="btn btn-ghost" onClick={() => setStep('input')}>
              ← Назад
            </button>
            <div class="dialog-actions-right">
              <button
                type="button"
                class="btn btn-secondary"
                disabled={saving}
                onClick={() => handleSave(true)}
              >
                В черновик
              </button>
              <button type="submit" class="btn btn-primary" disabled={saving}>
                {saving ? 'Сохраняем…' : 'Сохранить'}
              </button>
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}
