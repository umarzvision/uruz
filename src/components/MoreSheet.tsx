import { useState } from 'preact/hooks';
import type { MapProvider, Shoot, ThemeMode, UserRole } from '../types/domain';
import { MAP_PROVIDERS } from '../lib/maps';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { getSupabaseConfig, saveRuntimeSupabaseConfig } from '../lib/supabase';
import { formatRussianDate } from '../lib/time';
import { Dialog } from './Dialog';

interface MoreSheetProps {
  open: boolean;
  initialTab?: 'upcoming' | 'settings';
  onClose: () => void;
  onOpenShoot: (shoot: Shoot) => void;
}

export function MoreSheet({
  open,
  initialTab = 'upcoming',
  onClose,
  onOpenShoot,
}: MoreSheetProps) {
  const {
    data,
    currentProfile,
    isDemoMode,
    theme,
    setTheme,
    mapProvider,
    setMapProvider,
    signOut,
    resetDemoData,
    canManageTeam,
    updateMemberRole,
    refreshFromRemote,
  } = useApp();

  const [tab, setTab] = useState<'upcoming' | 'settings'>(initialTab);
  const currentCfg = getSupabaseConfig();
  const [sbUrl, setSbUrl] = useState(currentCfg.url);
  const [sbKey, setSbKey] = useState(currentCfg.anonKey);
  const [savedMsg, setSavedMsg] = useState('');

  const handleSaveSupabase = (e: Event) => {
    e.preventDefault();
    saveRuntimeSupabaseConfig(sbUrl, sbKey);
    setSavedMsg('Сохранено! Перезагрузите страницу для применения.');
    setTimeout(() => window.location.reload(), 600);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={tab === 'upcoming' ? 'Все съёмки' : 'Настройки и команда'}
      variant="sheet"
    >
      <div class="segmented" style={{ marginBottom: '16px' }}>
        <button
          type="button"
          class={`seg-btn ${tab === 'upcoming' ? 'is-active' : ''}`}
          onClick={() => setTab('upcoming')}
        >
          Список съёмок ({data.shoots.length})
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
        <div class="day-shoots-list">
          {data.shoots.length === 0 ? (
            <p class="muted-empty">Список съёмок пуст.</p>
          ) : (
            data.shoots.map((s) => {
              const resolved = resolveShootEntities(s, data);
              const st = getStatusMeta(s.status);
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
                      {s.importance === 'vip' && <span class="vip-star">★</span>}
                    </div>
                    <div class="shoot-row-sub">
                      {formatRussianDate(s.date, { withYear: false })} ·{' '}
                      {[resolved.format?.name, resolved.client?.name].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <span class="shoot-row-chevron" aria-hidden="true">›</span>
                </button>
              );
            })
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div class="settings-stack">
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
                : `Вы вошли как ${currentProfile?.full_name} (${currentProfile?.email}), роль: ${currentProfile?.role}`}
            </p>

            {!isDemoMode && (
              <div class="settings-row-actions">
                <button type="button" class="btn btn-sm btn-secondary" onClick={refreshFromRemote}>
                  ↻ Синхронизировать
                </button>
                <button type="button" class="btn btn-sm btn-danger-ghost" onClick={signOut}>
                  Выйти
                </button>
              </div>
            )}

            {canManageTeam && data.profiles.length > 0 && !isDemoMode && (
              <div class="team-roles-list">
                {data.profiles.map((prof) => (
                  <div key={prof.id} class="team-role-row">
                    <div>
                      <strong>{prof.full_name || prof.email}</strong>
                      <div class="meta-muted">{prof.email}</div>
                    </div>
                    <select
                      aria-label={`Роль для ${prof.email}`}
                      value={prof.role}
                      onChange={(e) =>
                        updateMemberRole(prof.id, (e.target as HTMLSelectElement).value as UserRole)
                      }
                    >
                      <option value="admin">Админ</option>
                      <option value="manager">Менеджер</option>
                      <option value="member">Участник</option>
                    </select>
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
                Для работы в команде вставьте Project URL и anon public key из Supabase (или задайте их в секретах GitHub).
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

          <div class="settings-card">
            <h3 class="entity-section-title">Установка как приложение (PWA)</h3>
            <p class="meta-muted">
              • <strong>iPhone (Safari):</strong> нажмите «Поделиться» → «На экран «Домой»».
              <br />• <strong>Android / Windows / macOS (Chrome/Edge):</strong> нажмите значок «Установить» в адресной строке.
            </p>
          </div>
        </div>
      )}
    </Dialog>
  );
}
