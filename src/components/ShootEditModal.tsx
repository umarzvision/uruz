import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PersonEntity, Shoot } from '../types/domain';
import { detectAllConflicts } from '../lib/conflicts';
import { normalizeTjPhone } from '../lib/phone';
import {
  NEW_FORMAT_VALUE,
  buildHistoryChanges,
  describeShootChanges,
  durationMinutes,
  endFromDuration,
  formatDuration,
  planShootEdit,
  shiftEndWithStart,
  shootToEditForm,
  touchesSchedule,
  validateEditForm,
  type ShootEditForm,
} from '../lib/shootEdit';
import { useApp } from '../lib/store';
import { addDaysToDateStr, formatRussianDate, getDushanbeParts } from '../lib/time';
import { useI18n } from '../lib/i18n';
import { Dialog } from './Dialog';
import { Icon } from './Icons';

export type ShootEditFocus = 'date' | 'time' | 'format' | 'client' | 'topic' | 'people' | 'address' | 'contact';

interface ShootEditModalProps {
  open: boolean;
  shoot: Shoot;
  /** reschedule — только «Когда» + причина; edit — все поля */
  mode?: 'edit' | 'reschedule';
  focus?: ShootEditFocus;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

const DURATIONS = [30, 60, 90, 120, 180, 240];

let idCounter = 0;
function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  idCounter += 1;
  return `id-${Date.now()}-${idCounter}`;
}

export function ShootEditModal({ open, shoot, mode = 'edit', focus, onClose, onSaved }: ShootEditModalProps) {
  const { data, applyShootEdit, conflictThresholdMinutes } = useApp();
  const { t } = useI18n();
  const [form, setForm] = useState<ShootEditForm>(() => shootToEditForm(shoot, data));
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [showAllPeople, setShowAllPeople] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Каждый раз при открытии — свежие значения из съёмки
  useEffect(() => {
    if (!open) return;
    setForm(shootToEditForm(shoot, data));
    setReason('');
    setNotify(true);
    setShowAllPeople(false);
    setError('');
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, shoot.id]);

  // Фокус на нужном поле (нажали ✎ у даты, формата и т.д.)
  useEffect(() => {
    if (!open) return;
    const target = focus ?? (mode === 'reschedule' ? 'date' : undefined);
    if (!target) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`edit-${target}`);
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        (el as HTMLElement).focus?.({ preventScroll: true });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, focus, mode]);

  const set = <K extends keyof ShootEditForm>(key: K, value: ShootEditForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const today = getDushanbeParts().dateStr;
  const errors = validateEditForm(form);
  const plan = useMemo(() => planShootEdit(shoot, form, data, makeId), [shoot, form, data]);
  const hasChanges = plan.changedFields.length > 0 || Boolean(plan.contactUpsert);

  const preview = useMemo(
    () => describeShootChanges(buildHistoryChanges(shoot, plan.patch), {
      ...data,
      formats: plan.newFormat ? [...data.formats, plan.newFormat] : data.formats,
      clients: plan.newClient ? [...data.clients, plan.newClient] : data.clients,
      contacts: plan.contactUpsert
        ? [...data.contacts.filter((c) => c.id !== plan.contactUpsert!.id), plan.contactUpsert]
        : data.contacts,
    }),
    [shoot, plan, data]
  );

  // Живая проверка конфликтов с учётом новых даты/времени/людей
  const conflicts = useMemo(() => {
    if (!hasChanges) return [];
    const next: Shoot = { ...shoot, ...plan.patch };
    const shoots = data.shoots.map((s) => (s.id === shoot.id ? next : s));
    return detectAllConflicts(shoots, data.people, conflictThresholdMinutes).get(shoot.id) ?? [];
  }, [hasChanges, shoot, plan, data.shoots, data.people, conflictThresholdMinutes]);

  const assignedCount = new Set([...shoot.host_ids, ...(shoot.operator_ids ?? [])]).size;
  const willNotifyOption =
    shoot.status !== 'draft' && assignedCount > 0 && (touchesSchedule(plan.patch, shoot) || plan.patch.status === 'postponed');

  const duration = durationMinutes(form.timeStart, form.timeEnd);
  const isReschedule = mode === 'reschedule';

  const handleSave = async (e?: Event) => {
    e?.preventDefault();
    if (errors.length > 0 || saving) return;
    if (!hasChanges) {
      onClose();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await applyShootEdit(shoot.id, plan, {
        historyAction: isReschedule || ('date' in plan.patch && plan.changedFields.every((f) => ['date', 'time_start', 'time_end', 'status'].includes(f)))
          ? 'rescheduled'
          : 'edited',
        notify: willNotifyOption ? notify : false,
        reason: reason.trim() || undefined,
      });
      onSaved?.(isReschedule ? 'Перенос сохранён' : 'Изменения сохранены');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  const changeStart = (value: string) =>
    setForm((prev) => ({ ...prev, timeStart: value, timeEnd: shiftEndWithStart(prev.timeStart, value, prev.timeEnd) }));

  const sortedPeople = (flag: (p: PersonEntity) => boolean, selected: string[]) => {
    const relevant = data.people.filter((p) => flag(p) || selected.includes(p.id));
    const list = showAllPeople ? data.people : relevant.length > 0 ? relevant : data.people;
    return [...list].sort((a, b) => Number(flag(b)) - Number(flag(a)) || a.full_name.localeCompare(b.full_name, 'ru'));
  };

  const toggle = (key: 'hostIds' | 'operatorIds', id: string) =>
    setForm((prev) => ({
      ...prev,
      [key]: prev[key].includes(id) ? prev[key].filter((x) => x !== id) : [...prev[key], id],
    }));

  const peopleChips = (key: 'hostIds' | 'operatorIds', flag: (p: PersonEntity) => boolean) => (
    <div class="toggle-chips">
      {sortedPeople(flag, form[key]).map((p) => {
        const on = form[key].includes(p.id);
        return (
          <button
            key={p.id}
            type="button"
            class={`toggle-chip ${on ? 'is-on' : ''}`}
            aria-pressed={on}
            onClick={() => toggle(key, p.id)}
          >
            {on && <Icon name="check" />}{on ? ' ' : ''}
            {p.full_name}
          </button>
        );
      })}
    </div>
  );

  const whenSection = (
    <section class="edit-section">
      <h3 class="edit-section-title"><Icon name="clock" /> {t('Когда')}</h3>
      <div class="edit-when-grid">
        <div class="field-box edit-when-date">
          <label for="edit-date">{t('Дата')}</label>
          <input
            id="edit-date"
            type="date"
            value={form.dateUnknown ? '' : form.date}
            disabled={form.dateUnknown}
            onInput={(e) => set('date', (e.target as HTMLInputElement).value)}
          />
        </div>
        <div class="field-box">
          <label for="edit-time">{t('Начало')}</label>
          <input
            id="edit-time"
            type="time"
            step={300}
            value={form.timeStart}
            onInput={(e) => changeStart((e.target as HTMLInputElement).value)}
          />
        </div>
        <div class="field-box">
          <label for="edit-time-end">{t('Окончание')}</label>
          <input
            id="edit-time-end"
            type="time"
            step={300}
            value={form.timeEnd}
            onInput={(e) => set('timeEnd', (e.target as HTMLInputElement).value)}
          />
        </div>
      </div>

      {!form.dateUnknown && (
        <div class="quick-chips" role="group" aria-label="Быстрый выбор даты">
          <button type="button" class={`quick-chip ${form.date === today ? 'is-on' : ''}`} onClick={() => set('date', today)}>
            Сегодня
          </button>
          <button
            type="button"
            class={`quick-chip ${form.date === addDaysToDateStr(today, 1) ? 'is-on' : ''}`}
            onClick={() => set('date', addDaysToDateStr(today, 1))}
          >
            Завтра
          </button>
          <button
            type="button"
            class={`quick-chip ${form.date === addDaysToDateStr(today, 2) ? 'is-on' : ''}`}
            onClick={() => set('date', addDaysToDateStr(today, 2))}
          >
            Послезавтра
          </button>
          {form.date && (
            <>
              <button type="button" class="quick-chip" onClick={() => set('date', addDaysToDateStr(form.date, -1))}>
                −1 день
              </button>
              <button type="button" class="quick-chip" onClick={() => set('date', addDaysToDateStr(form.date, 1))}>
                +1 день
              </button>
              <button type="button" class="quick-chip" onClick={() => set('date', addDaysToDateStr(form.date, 7))}>
                +неделя
              </button>
            </>
          )}
        </div>
      )}

      {form.date && !form.dateUnknown && 'date' in plan.patch && (
        <p class="meta-muted edit-hint">
          Новая дата: {formatRussianDate(form.date, { withWeekday: true, relative: false })}
        </p>
      )}

      {form.timeStart && (
        <div class="quick-chips" role="group" aria-label="Длительность">
          <span class="quick-chips-label">Длительность:</span>
          {DURATIONS.map((m) => (
            <button
              key={m}
              type="button"
              class={`quick-chip ${duration === m ? 'is-on' : ''}`}
              onClick={() => set('timeEnd', endFromDuration(form.timeStart, m))}
            >
              {formatDuration(m)}
            </button>
          ))}
          {form.timeEnd && (
            <button type="button" class="quick-chip quick-chip--ghost" onClick={() => set('timeEnd', '')}>
              Без окончания
            </button>
          )}
        </div>
      )}
      {duration !== null && !DURATIONS.includes(duration) && (
        <p class="meta-muted edit-hint">Длительность: {formatDuration(duration)}</p>
      )}

      <label class="check-row">
        <input
          type="checkbox"
          checked={form.dateUnknown}
          onChange={(e) => set('dateUnknown', (e.target as HTMLInputElement).checked)}
        />
        <span>Перенесена, новая дата пока неизвестна</span>
      </label>

      {isReschedule && (
        <div class="field-box">
          <label for="edit-reason">Причина переноса (необязательно)</label>
          <input
            id="edit-reason"
            type="text"
            value={reason}
            onInput={(e) => setReason((e.target as HTMLInputElement).value)}
            placeholder="Напр.: заказчик попросил, погода"
          />
        </div>
      )}
    </section>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isReschedule ? 'Перенос съёмки' : 'Редактирование съёмки'}
      subtitle={shoot.topic}
    >
      <form class="review-form edit-form" onSubmit={handleSave}>
        {whenSection}

        {!isReschedule && (
          <>
            <section class="edit-section">
              <h3 class="edit-section-title"><Icon name="clapper" /> {t('Что снимаем')}</h3>
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="edit-format">{t('Формат')}</label>
                  <select
                    id="edit-format"
                    value={form.formatId}
                    onChange={(e) => set('formatId', (e.target as HTMLSelectElement).value)}
                  >
                    <option value="">— Без формата —</option>
                    {data.formats.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                    <option value={NEW_FORMAT_VALUE}>＋ Новый формат…</option>
                  </select>
                  {form.formatId === NEW_FORMAT_VALUE && (
                    <input
                      type="text"
                      aria-label="Название нового формата"
                      value={form.newFormatName}
                      onInput={(e) => set('newFormatName', (e.target as HTMLInputElement).value)}
                      placeholder="Название формата"
                      autoFocus
                    />
                  )}
                </div>
                <div class="field-box">
                  <label for="edit-client">{t('Заказчик')}</label>
                  <input
                    id="edit-client"
                    type="text"
                    list="anjom-edit-clients"
                    value={form.clientName}
                    onInput={(e) => set('clientName', (e.target as HTMLInputElement).value)}
                    placeholder="Начните вводить или выберите"
                  />
                  <datalist id="anjom-edit-clients">
                    {data.clients.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="edit-topic">{t('Тема съёмки')}</label>
                  <input
                    id="edit-topic"
                    type="text"
                    required
                    value={form.topic}
                    onInput={(e) => set('topic', (e.target as HTMLInputElement).value)}
                  />
                </div>
                <div class="field-box">
                  <label for="edit-language">{t('Язык съёмки')}</label>
                  <input
                    id="edit-language"
                    type="text"
                    list="anjom-edit-languages"
                    value={form.language}
                    onInput={(e) => set('language', (e.target as HTMLInputElement).value)}
                    placeholder="Таджикский / Русский…"
                  />
                  <datalist id="anjom-edit-languages">
                    <option value="Таджикский" />
                    <option value="Русский" />
                    <option value="Русский / Таджикский" />
                    <option value="Английский" />
                    <option value="Узбекский" />
                  </datalist>
                </div>
              </div>
            </section>

            <section class="edit-section" id="edit-people" tabIndex={-1}>
              <h3 class="edit-section-title"><Icon name="users" /> {t('Кто')}</h3>
              <span class="control-label">{t('Авторы')}</span>
              {peopleChips('hostIds', (p) => p.is_host)}
              <span class="control-label">{t('Операторы')}</span>
              {peopleChips('operatorIds', (p) => Boolean(p.is_operator))}
              {data.people.length === 0 ? (
                <p class="meta-muted">Справочник людей пуст — добавьте их в «Команде».</p>
              ) : (
                <button type="button" class="btn btn-sm btn-ghost edit-more-btn" onClick={() => setShowAllPeople((v) => !v)}>
                  {showAllPeople ? 'Только подходящие по роли' : 'Показать всех людей'}
                </button>
              )}
            </section>

            <section class="edit-section">
              <h3 class="edit-section-title"><Icon name="pin" /> {t('Где')}</h3>
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="edit-address">{t('Адрес')}</label>
                  <input
                    id="edit-address"
                    type="text"
                    value={form.address}
                    onInput={(e) => set('address', (e.target as HTMLInputElement).value)}
                    placeholder="Улица, дом, объект"
                  />
                </div>
                <div class="field-box">
                  <label for="edit-landmark">Ориентир</label>
                  <input
                    id="edit-landmark"
                    type="text"
                    value={form.landmark}
                    onInput={(e) => set('landmark', (e.target as HTMLInputElement).value)}
                    placeholder="Рядом с…"
                  />
                </div>
              </div>
            </section>

            <section class="edit-section">
              <h3 class="edit-section-title"><Icon name="phone" /> {t('Контакт')}</h3>
              <div class="form-grid-3 edit-contact-grid">
                <div class="field-box">
                  <label for="edit-contact">Телефон</label>
                  <input
                    id="edit-contact"
                    type="tel"
                    list="anjom-edit-contacts"
                    value={form.contactPhone}
                    onInput={(e) => {
                      const value = (e.target as HTMLInputElement).value;
                      const norm = normalizeTjPhone(value);
                      const known = norm ? data.contacts.find((c) => normalizeTjPhone(c.phone) === norm) : undefined;
                      setForm((prev) => ({
                        ...prev,
                        contactPhone: value,
                        ...(known ? { contactName: known.name, contactRole: known.role } : {}),
                      }));
                    }}
                    onBlur={() => set('contactPhone', normalizeTjPhone(form.contactPhone))}
                    placeholder="+992 XX XXX XXXX"
                  />
                  <datalist id="anjom-edit-contacts">
                    {data.contacts
                      .filter((c) => c.phone)
                      .map((c) => (
                        <option key={c.id} value={c.phone}>
                          {[c.name, c.role].filter(Boolean).join(', ')}
                        </option>
                      ))}
                  </datalist>
                </div>
                <div class="field-box">
                  <label for="edit-contact-name">Имя</label>
                  <input
                    id="edit-contact-name"
                    type="text"
                    value={form.contactName}
                    onInput={(e) => set('contactName', (e.target as HTMLInputElement).value)}
                  />
                </div>
                <div class="field-box">
                  <label for="edit-contact-role">Роль</label>
                  <input
                    id="edit-contact-role"
                    type="text"
                    value={form.contactRole}
                    onInput={(e) => set('contactRole', (e.target as HTMLInputElement).value)}
                    placeholder="PR-менеджер"
                  />
                </div>
              </div>
              {(form.contactPhone || form.contactName) && (
                <button
                  type="button"
                  class="btn btn-sm btn-ghost edit-more-btn"
                  onClick={() => setForm((prev) => ({ ...prev, contactPhone: '', contactName: '', contactRole: '' }))}
                >
                  Убрать контакт из съёмки
                </button>
              )}
            </section>

            <section class="edit-section">
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="edit-deadline">Дедлайн монтажа (сдачи)</label>
                  <input
                    id="edit-deadline"
                    type="date"
                    value={form.deadlineEdit}
                    onInput={(e) => set('deadlineEdit', (e.target as HTMLInputElement).value)}
                  />
                </div>
              </div>
            </section>
          </>
        )}

        {conflicts.length > 0 && (
          <div class="conflict-banner" role="alert">
            <strong><Icon name="warning" /> После изменения будет конфликт:</strong>
            {conflicts.map((c, idx) => (
              <div key={idx}>
                {c.personName}: {c.kind === 'overlap' ? 'пересечение по времени' : `перерыв всего ${c.gapMinutes} мин`} с «
                {c.otherShoot.topic}» ({c.otherShoot.time_start})
              </div>
            ))}
            <span class="meta-muted">Сохранить всё равно можно.</span>
          </div>
        )}

        {hasChanges && (
          <div class="edit-changes">
            <strong>Будет изменено:</strong>
            <ul>
              {preview.map((line) => (
                <li key={line}>{line}</li>
              ))}
              {plan.contactUpsert && !('contact_id' in plan.patch) && (
                <li>
                  Контакт: {plan.contactUpsert.name}
                  {plan.contactUpsert.role ? `, ${plan.contactUpsert.role}` : ''}
                </li>
              )}
              {plan.newFormat && <li>Новый формат в справочнике: «{plan.newFormat.name}»</li>}
              {plan.newClient && <li>Новый заказчик в справочнике: «{plan.newClient.name}»</li>}
            </ul>
          </div>
        )}

        {willNotifyOption && (
          <label class="check-row">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify((e.target as HTMLInputElement).checked)} />
            <span>
              Уведомить группу об изменении ({assignedCount} {assignedCount === 1 ? 'человек' : 'чел.'})
            </span>
          </label>
        )}

        {(errors.length > 0 || error) && (
          <div class="form-error">
            {[...errors, error].filter(Boolean).map((msg) => (
              <div key={msg}><Icon name="warning" /> {msg}</div>
            ))}
          </div>
        )}

        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" onClick={onClose}>
            {t('Отмена')}
          </button>
          <button type="submit" class="btn btn-primary" disabled={saving || errors.length > 0 || !hasChanges}>
            {saving ? 'Сохраняем…' : hasChanges ? 'Сохранить' : 'Нет изменений'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
