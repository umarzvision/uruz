import { useMemo, useState } from 'preact/hooks';
import {
  IMPORTANCE_META,
  PRIORITY_META,
  SHOOT_STATUSES,
  type InterfaceViewMode,
  type MapProvider,
  type Shoot,
  type ShootFilter,
  type ShootImportance,
  type ShootPriority,
  type ShootStatus,
  type ThemeMode,
  type UserRole,
} from '../types/domain';
import { filterShoots } from '../lib/filters';
import { MAP_PROVIDERS } from '../lib/maps';
import { enableNotificationsAndSync, sendTestNotification } from '../lib/notifications';
import {
  buildFullCalendarIcs,
  downloadTextFile,
  getStatusMeta,
  resolveShootEntities,
} from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { getSupabaseConfig, saveRuntimeSupabaseConfig } from '../lib/supabase';
import { formatRussianDate } from '../lib/time';
import { Dialog } from './Dialog';

import type { InsightsTab } from './InsightsModal';
import { AddMemberCard, ChangePasswordCard, MemberAccessActions, MissingPersonFix, useTeamAccounts } from './TeamAccess';
import { displayLogin } from '../lib/teamAdmin';
import { PersonPhotoEditor } from './PersonAvatar';
import { ShootRowCrew } from './ShootRowCrew';
import { Icon } from './Icons';

interface MoreSheetProps {
  open: boolean;
  initialTab?: 'upcoming' | 'settings';
  initialFilter?: ShootFilter;
  onClose: () => void;
  onOpenShoot: (shoot: Shoot) => void;
  onOpenDirectories: () => void;
  onOpenInsights: (tab: InsightsTab) => void;
}


const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Админ',
  ad_manager: 'Рекламный менеджер',
  manager: 'Координатор',
  operator: 'Оператор',
  author: 'Автор',
  member: 'Оператор / Автор (старая роль)',
  pending: 'Ожидает доступа',
};

export function MoreSheet({
  open,
  initialTab = 'upcoming',
  initialFilter = {},
  onClose,
  onOpenShoot,
  onOpenDirectories,
  onOpenInsights,
}: MoreSheetProps) {
  const {
    data,
    currentProfile,
    isDemoMode,
    theme,
    setTheme,
    mapProvider,
    setMapProvider,
    conflictsByShoot,
    conflictThresholdMinutes,
    setConflictThresholdMinutes,
    pushPrefs,
    setPushPrefs,
    savedViews,
    saveFilterView,
    deleteFilterView,
    signOut,
    resetDemoData,
    canManageTeam,
    activeViewMode,
    setViewOverride,
    updateMemberProfile,
    refreshFromRemote,
    now,
  } = useApp();
  const teamAccounts = useTeamAccounts(canManageTeam && !isDemoMode);

  const [tab, setTab] = useState<'upcoming' | 'settings'>(initialTab);
  const [filter, setFilter] = useState<ShootFilter>(initialFilter);
  const [showFilterBar, setShowFilterBar] = useState<boolean>(
    Boolean(Object.keys(initialFilter).length > 0)
  );
  const [newViewName, setNewViewName] = useState('');
  const [pushMsg, setPushMsg] = useState('');

  const currentCfg = getSupabaseConfig();
  const [sbUrl, setSbUrl] = useState(currentCfg.url);
  const [sbKey, setSbKey] = useState(currentCfg.anonKey);
  const [savedMsg, setSavedMsg] = useState('');

  const filteredShoots = useMemo(
    () => filterShoots(data.shoots, filter, data, conflictsByShoot, currentProfile, now),
    [data, filter, conflictsByShoot, currentProfile, now]
  );

  const handleSaveSupabase = (e: Event) => {
    e.preventDefault();
    saveRuntimeSupabaseConfig(sbUrl, sbKey);
    setSavedMsg('Сохранено! Перезагрузите страницу для применения.');
    setTimeout(() => window.location.reload(), 600);
  };

  const handleTogglePush = async (checked: boolean) => {
    const next = { ...pushPrefs, enabled: checked };
    setPushPrefs(next);
    if (checked) {
      const res = await enableNotificationsAndSync(next, currentProfile?.id);
      setPushMsg(res.message);
      if (!res.granted) {
        setPushPrefs({ ...next, enabled: false });
      }
    } else {
      setPushMsg('Напоминания отключены');
    }
  };

  const toggleOffset = (min: number) => {
    const has = pushPrefs.offsets.includes(min);
    const offsets = has
      ? pushPrefs.offsets.filter((o) => o !== min)
      : [...pushPrefs.offsets, min].sort((a, b) => b - a);
    setPushPrefs({ ...pushPrefs, offsets });
  };

  const handleExportAllIcs = () => {
    const ics = buildFullCalendarIcs(data.shoots, data);
    downloadTextFile('uruz-schedule.ics', ics);
  };

  const icsSubscribeUrl =
    !isDemoMode && currentCfg.url
      ? `${currentCfg.url.replace(/\/$/, '')}/functions/v1/ics-feed`
      : '';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={tab === 'upcoming' ? 'Съёмки и фильтры' : 'Настройки и команда'}
      variant="sheet"
    >
      <div class="segmented" style={{ marginBottom: '12px' }}>
        <button
          type="button"
          class={`seg-btn ${tab === 'upcoming' ? 'is-active' : ''}`}
          onClick={() => setTab('upcoming')}
        >
          Съёмки ({filteredShoots.length})
        </button>
        <button
          type="button"
          class={`seg-btn ${tab === 'settings' ? 'is-active' : ''}`}
          onClick={() => setTab('settings')}
        >
          Настройки
        </button>
      </div>

      {tab === 'upcoming' && (
        <div class="settings-stack">
          {/* Saved views */}
          {savedViews.length > 0 && (
            <div class="pill-scroller">
              <button
                type="button"
                class={`status-choice ${Object.keys(filter).length === 0 ? 'is-active' : ''}`}
                onClick={() => setFilter({})}
              >
                Все
              </button>
              {savedViews.map((v) => (
                <span key={v.id} class="saved-view-chip">
                  <button
                    type="button"
                    class="status-choice"
                    onClick={() => setFilter(v.filters)}
                  >
                    {v.name}
                  </button>
                  {!v.id.startsWith('preset-') && (
                    <button
                      type="button"
                      class="chip-x"
                      aria-label={`Удалить вид ${v.name}`}
                      onClick={() => deleteFilterView(v.id)}
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
              <button
                type="button"
                class={`status-choice ${showFilterBar ? 'is-active' : ''}`}
                onClick={() => setShowFilterBar((v) => !v)}
              >
                <Icon name="settings" /> Фильтры
              </button>
            </div>
          )}

          {showFilterBar && (
            <div class="settings-card">
              <div class="form-grid-2">
                <div class="field-box">
                  <label for="flt-period">Период</label>
                  <select
                    id="flt-period"
                    value={filter.period ?? 'all'}
                    onChange={(e) =>
                      setFilter({ ...filter, period: (e.target as HTMLSelectElement).value as ShootFilter['period'] })
                    }
                  >
                    <option value="all">Все даты</option>
                    <option value="today">Сегодня</option>
                    <option value="week">Эта неделя</option>
                    <option value="month">Этот месяц</option>
                    <option value="past">Прошедшие</option>
                  </select>
                </div>

                <div class="field-box">
                  <label for="flt-status">Статус</label>
                  <select
                    id="flt-status"
                    value={filter.status ?? 'all'}
                    onChange={(e) =>
                      setFilter({ ...filter, status: (e.target as HTMLSelectElement).value as ShootStatus | 'all' })
                    }
                  >
                    <option value="all">Любой</option>
                    {SHOOT_STATUSES.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </div>

                <div class="field-box">
                  <label for="flt-client">Заказчик</label>
                  <select
                    id="flt-client"
                    value={filter.clientId ?? 'all'}
                    onChange={(e) =>
                      setFilter({ ...filter, clientId: (e.target as HTMLSelectElement).value })
                    }
                  >
                    <option value="all">Все заказчики</option>
                    {data.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div class="field-box">
                  <label for="flt-person">Автор / оператор</label>
                  <select
                    id="flt-person"
                    value={filter.personId ?? 'all'}
                    onChange={(e) =>
                      setFilter({ ...filter, personId: (e.target as HTMLSelectElement).value })
                    }
                  >
                    <option value="all">Все</option>
                    {data.people.map((p) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                  </select>
                </div>

                <div class="field-box">
                  <label for="flt-prio">Приоритет</label>
                  <select
                    id="flt-prio"
                    value={filter.priority ?? 'all'}
                    onChange={(e) =>
                      setFilter({ ...filter, priority: (e.target as HTMLSelectElement).value as ShootPriority | 'all' })
                    }
                  >
                    <option value="all">Любой</option>
                    {(Object.keys(PRIORITY_META) as ShootPriority[]).map((p) => (
                      <option key={p} value={p}>{PRIORITY_META[p].label}</option>
                    ))}
                  </select>
                </div>

                <div class="field-box">
                  <label for="flt-imp">Важность</label>
                  <select
                    id="flt-imp"
                    value={filter.importance ?? 'all'}
                    onChange={(e) =>
                      setFilter({ ...filter, importance: (e.target as HTMLSelectElement).value as ShootImportance | 'all' })
                    }
                  >
                    <option value="all">Любая</option>
                    {(Object.keys(IMPORTANCE_META) as ShootImportance[]).map((imp) => (
                      <option key={imp} value={imp}>{IMPORTANCE_META[imp].label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div class="settings-row-actions" style={{ marginTop: '10px' }}>
                <label class="checklist-item">
                  <input
                    type="checkbox"
                    checked={Boolean(filter.onlyMine)}
                    onChange={(e) => setFilter({ ...filter, onlyMine: (e.target as HTMLInputElement).checked })}
                  />
                  <span>Мои съёмки</span>
                </label>
                <label class="checklist-item">
                  <input
                    type="checkbox"
                    checked={Boolean(filter.onlyConflicts)}
                    onChange={(e) =>
                      setFilter({ ...filter, onlyConflicts: (e.target as HTMLInputElement).checked })
                    }
                  />
                  <span>Только с конфликтами ({conflictsByShoot.size})</span>
                </label>
              </div>

              <form
                class="inline-add-form"
                style={{ marginTop: '10px' }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newViewName.trim()) return;
                  await saveFilterView(newViewName.trim(), filter);
                  setNewViewName('');
                }}
              >
                <input
                  type="text"
                  value={newViewName}
                  onInput={(e) => setNewViewName((e.target as HTMLInputElement).value)}
                  placeholder="Сохранить текущий вид как…"
                />
                <button type="submit" class="btn btn-sm btn-secondary">Сохранить</button>
              </form>
            </div>
          )}

          <div class="day-shoots-list">
            {filteredShoots.length === 0 ? (
              <p class="muted-empty">По выбранным фильтрам съёмок не найдено.</p>
            ) : (
              filteredShoots.map((s) => {
                const resolved = resolveShootEntities(s, data);
                const st = getStatusMeta(s.status);
                const hasConflict = Boolean(conflictsByShoot.get(s.id)?.length);
                return (
                  <button
                    key={s.id}
                    type="button"
                    class="shoot-row-card"
                    onClick={() => {
                      onClose();
                      onOpenShoot(s);
                    }}
                  >
                    <div class="shoot-row-time">
                      <span>{s.time_start || '—:—'}</span>
                      <span class="status-dot" style={{ backgroundColor: st.color }} />
                    </div>
                    <div class="shoot-row-main">
                      <div class="shoot-row-top">
                        <span class="shoot-row-title">{s.topic}</span>
                        {s.importance === 'vip' && <span class="vip-star"><Icon name="star" /></span>}
                        {hasConflict && <span title="Конфликт расписания"><Icon name="warning" /></span>}
                      </div>
                      <div class="shoot-row-sub">
                        {[formatRussianDate(s.date, { withYear: false }), resolved.format?.name].filter(Boolean).join(' · ')}
                      </div>
                      <ShootRowCrew resolved={resolved} />
                    </div>
                    <span class="shoot-row-chevron" aria-hidden="true">›</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div class="settings-stack">
          {canManageTeam && (
            <div class="settings-card">
              <h3 class="entity-section-title">Режим интерфейса (предпросмотр)</h3>
              <p class="meta-muted" style={{ marginBottom: '8px' }}>
                Проверьте, как приложение выглядит для каждой роли:
              </p>
              <div class="segmented">
                {(
                  [
                    { id: 'admin', label: 'Админ' },
                    { id: 'operator', label: 'Оператор' },
                    { id: 'author', label: 'Автор' },
                    { id: 'ad_manager', label: 'Рекл. менеджер' },
                  ] as Array<{ id: InterfaceViewMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    class={`seg-btn ${activeViewMode === m.id ? 'is-active' : ''}`}
                    onClick={() => {
                      setViewOverride(m.id === 'admin' ? null : m.id);
                      onClose();
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeViewMode === 'admin' && (
            <div class="settings-card">
              <h3 class="entity-section-title">Инструменты команды</h3>
              <div class="settings-row-actions">
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenDirectories();
                  }}
                >
                  <Icon name="book" /> Справочники
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenInsights('deadlines');
                  }}
                >
                  <Icon name="clapper" /> Монтаж
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenInsights('workload');
                  }}
                >
                  <Icon name="users" /> Нагрузка
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenInsights('stats');
                  }}
                >
                  <Icon name="chart" /> Статистика
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenInsights('backup');
                  }}
                >
                  <Icon name="download" /> Экспорт / Импорт
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenInsights('trash');
                  }}
                >
                  <Icon name="trash" /> Корзина
                </button>
              </div>
            </div>
          )}

          <div class="settings-card">
            <h3 class="entity-section-title">Напоминания (Push / браузер)</h3>
            <label class="checklist-item" style={{ marginBottom: '8px' }}>
              <input
                type="checkbox"
                checked={pushPrefs.enabled}
                onChange={(e) => handleTogglePush((e.target as HTMLInputElement).checked)}
              />
              <span>Включить напоминания о съёмках</span>
            </label>

            <div class="pill-scroller" style={{ marginBottom: '8px' }}>
              {[
                { min: 1440, label: 'За 1 день' },
                { min: 120, label: 'За 2 часа' },
                { min: 30, label: 'За 30 мин' },
              ].map((opt) => (
                <button
                  key={opt.min}
                  type="button"
                  class={`status-choice ${pushPrefs.offsets.includes(opt.min) ? 'is-active' : ''}`}
                  onClick={() => toggleOffset(opt.min)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label class="checklist-item" style={{ marginBottom: '8px' }}>
              <input
                type="checkbox"
                checked={pushPrefs.onlyMyShoots}
                onChange={(e) =>
                  setPushPrefs({ ...pushPrefs, onlyMyShoots: (e.target as HTMLInputElement).checked })
                }
              />
              <span>Напоминать только о моих съёмках</span>
            </label>

            {pushMsg && <p class="inline-warn" style={{ marginBottom: '8px' }}>{pushMsg}</p>}
            {pushPrefs.enabled && (
              <button type="button" class="btn btn-sm btn-ghost" onClick={sendTestNotification}>
                Проверить уведомление
              </button>
            )}
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">Конфликты и дорога</h3>
            <p class="meta-muted" style={{ marginBottom: '8px' }}>
              Предупреждать, если между съёмками у ведущего или оператора меньше:
            </p>
            <div class="segmented">
              {[30, 45, 60, 90].map((m) => (
                <button
                  key={m}
                  type="button"
                  class={`seg-btn ${conflictThresholdMinutes === m ? 'is-active' : ''}`}
                  onClick={() => setConflictThresholdMinutes(m)}
                >
                  {m} мин
                </button>
              ))}
            </div>
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">Календарь .ics (Apple / Google Calendar)</h3>
            <div class="settings-row-actions">
              <button type="button" class="btn btn-sm btn-secondary" onClick={handleExportAllIcs}>
                <Icon name="calendar" /> Скачать все съёмки (.ics)
              </button>
            </div>
            {icsSubscribeUrl && (
              <p class="meta-muted" style={{ marginTop: '8px', wordBreak: 'break-all' }}>
                Адрес подписки (Edge Function): <code>{icsSubscribeUrl}?token=...</code>
              </p>
            )}
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">Оформление</h3>
            <div class="segmented">
              {(
                [
                  { id: 'auto', label: 'Как в системе' },
                  { id: 'light', label: 'Светлая' },
                  { id: 'dark', label: 'Тёмная' },
                ] as Array<{ id: ThemeMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  class={`seg-btn ${theme === opt.id ? 'is-active' : ''}`}
                  onClick={() => setTheme(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">Карта по умолчанию</h3>
            <div class="segmented">
              {MAP_PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  class={`seg-btn ${mapProvider === p.id ? 'is-active' : ''}`}
                  onClick={() => setMapProvider(p.id as MapProvider)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">Аккаунт и команда</h3>
            <p class="meta-muted" style={{ marginBottom: '10px' }}>
              {isDemoMode
                ? 'Сейчас работает локальный демо-режим (данные хранятся на этом устройстве).'
                : `Вы вошли как ${currentProfile?.full_name} (${displayLogin(currentProfile?.email)}), роль: ${ROLE_LABELS[currentProfile?.role ?? 'member']}`}
            </p>

            {!isDemoMode && (
              <div class="settings-row-actions">
                <button type="button" class="btn btn-sm btn-secondary" onClick={refreshFromRemote}>
                  <Icon name="refresh" /> Синхронизировать
                </button>
                <ChangePasswordCard />
                <button type="button" class="btn btn-sm btn-danger-ghost" onClick={signOut}>
                  Выйти
                </button>
              </div>
            )}

            {canManageTeam && !isDemoMode && <AddMemberCard onCreated={teamAccounts.reload} />}
            {canManageTeam && !isDemoMode && teamAccounts.error && (
              <p class="inline-warn">Способы входа: {teamAccounts.error}</p>
            )}

            {canManageTeam && data.profiles.length > 0 && (
              <div class="team-roles-list">
                {data.profiles.map((prof) => (
                  <div key={prof.id} class="team-role-row team-role-row--col">
                    <div class="team-role-info team-role-info--avatar">
                      {(() => {
                        const linkedPerson = data.people.find((p) => p.id === prof.person_id);
                        return linkedPerson ? <PersonPhotoEditor person={linkedPerson} /> : null;
                      })()}
                      <strong>{prof.full_name || prof.email}</strong>
                      {prof.role === 'pending' && <span class="pending-badge">новый — выдайте роль</span>}
                      <span class="meta-muted"> · {displayLogin(prof.email)}</span>
                    </div>
                    <div class="team-role-controls">
                      <select
                        aria-label={`Роль для ${prof.email}`}
                        value={prof.role}
                        onChange={(e) =>
                          updateMemberProfile(prof.id, {
                            role: (e.target as HTMLSelectElement).value as UserRole,
                          })
                        }
                      >
                        {prof.role === 'pending' && <option value="pending">Ожидает доступа</option>}
                        <option value="admin">Админ</option>
                        <option value="ad_manager">Рекламный менеджер</option>
                        <option value="operator">Оператор</option>
                        <option value="author">Автор</option>
                        {prof.role === 'member' && <option value="member">Оператор / Автор (старая)</option>}
                        {prof.role === 'manager' && <option value="manager">Координатор</option>}
                      </select>

                      <select
                        aria-label={`Сотрудник для ${prof.email}`}
                        value={prof.person_id ?? ''}
                        onChange={(e) =>
                          updateMemberProfile(prof.id, {
                            person_id: (e.target as HTMLSelectElement).value || null,
                          })
                        }
                      >
                        <option value="">Привязать к имени…</option>
                        {data.people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <MissingPersonFix profile={prof} />
                    {!isDemoMode && (
                      <MemberAccessActions
                        profile={prof}
                        account={teamAccounts.accounts.find((a) => a.id === prof.id)}
                        onChanged={teamAccounts.reload}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {isDemoMode && (
              <button type="button" class="btn btn-sm btn-ghost" onClick={resetDemoData}>
                Сбросить демо-данные
              </button>
            )}
          </div>

          {!currentCfg.fromEnv && (
            <form class="settings-card" onSubmit={handleSaveSupabase}>
              <h3 class="entity-section-title">Подключение к Supabase</h3>
              <p class="meta-muted" style={{ marginBottom: '10px' }}>
                Для работы в команде вставьте Project URL и anon public key из Supabase.
              </p>
              <div class="field-box">
                <label for="sb-url">Supabase URL</label>
                <input
                  id="sb-url"
                  type="url"
                  value={sbUrl}
                  onInput={(e) => setSbUrl((e.target as HTMLInputElement).value)}
                  placeholder="https://xxxxx.supabase.co"
                />
              </div>
              <div class="field-box" style={{ marginTop: '8px' }}>
                <label for="sb-key">Anon Public Key</label>
                <input
                  id="sb-key"
                  type="text"
                  value={sbKey}
                  onInput={(e) => setSbKey((e.target as HTMLInputElement).value)}
                  placeholder="eyJ..."
                />
              </div>
              {savedMsg && <p class="form-success">{savedMsg}</p>}
              <button type="submit" class="btn btn-sm btn-primary" style={{ marginTop: '10px' }}>
                Подключить команду
              </button>
            </form>
          )}
        </div>
      )}
    </Dialog>
  );
}
