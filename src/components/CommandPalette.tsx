import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Shoot, ShootFilter } from '../types/domain';
import { filterShoots } from '../lib/filters';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatRussianDate } from '../lib/time';
import { Dialog } from './Dialog';
import type { EntityTarget } from './EntityDrawer';

import type { InsightsTab } from './InsightsModal';
import { ShootRowCrew } from './ShootRowCrew';
import { Icon, type IconName } from './Icons';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenShoot: (shoot: Shoot) => void;
  onOpenEntity: (target: EntityTarget) => void;
  onOpenCreate: () => void;
  onOpenFilterView: (filter: ShootFilter) => void;
  onOpenDirectories: () => void;
  onOpenSettings: () => void;
  onOpenInsights: (tab: InsightsTab) => void;
}

export function CommandPalette({
  open,
  onClose,
  onOpenShoot,
  onOpenEntity,
  onOpenCreate,
  onOpenFilterView,
  onOpenDirectories,
  onOpenSettings,
  onOpenInsights,
}: CommandPaletteProps) {
  const { data, conflictsByShoot, currentProfile, now, canEditShoots } = useApp();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const trimmed = query.trim();

  const matchingShoots = useMemo(() => {
    if (!trimmed) return data.shoots.slice(0, 5);
    return filterShoots(
      data.shoots,
      { query: trimmed },
      data,
      conflictsByShoot,
      currentProfile,
      now
    ).slice(0, 8);
  }, [trimmed, data, conflictsByShoot, currentProfile, now]);

  const matchingClients = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    return data.clients.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 4);
  }, [trimmed, data.clients]);

  const matchingPeople = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    return data.people.filter((p) => p.full_name.toLowerCase().includes(q)).slice(0, 4);
  }, [trimmed, data.people]);

  const matchingFormats = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    return data.formats.filter((f) => f.name.toLowerCase().includes(q)).slice(0, 4);
  }, [trimmed, data.formats]);

  const totalConflicts = conflictsByShoot.size;

  const commands = [
    ...(canEditShoots
      ? [
          {
            id: 'cmd-new',
            icon: 'plus' as IconName,
            label: 'Новая съёмка (разобрать саммари)',
            action: () => {
              onClose();
              onOpenCreate();
            },
          },
        ]
      : []),
    {
      id: 'cmd-today',
      icon: 'date' as IconName,
      label: 'Съёмки сегодня',
      action: () => {
        onClose();
        onOpenFilterView({ period: 'today' });
      },
    },
    {
      id: 'cmd-week',
      icon: 'calendar' as IconName,
      label: 'Съёмки на этой неделе',
      action: () => {
        onClose();
        onOpenFilterView({ period: 'week' });
      },
    },
    {
      id: 'cmd-mine',
      icon: 'user' as IconName,
      label: 'Мои съёмки (где я назначен)',
      action: () => {
        onClose();
        onOpenFilterView({ onlyMine: true });
      },
    },
    {
      id: 'cmd-conflicts',
      icon: 'warning' as IconName,
      label: `Конфликты расписания${totalConflicts > 0 ? ` (${totalConflicts})` : ''}`,
      action: () => {
        onClose();
        onOpenFilterView({ onlyConflicts: true });
      },
    },
    {
      id: 'cmd-dirs',
      icon: 'book' as IconName,
      label: 'Справочники, чек-листы и объединение дублей',
      action: () => {
        onClose();
        onOpenDirectories();
      },
    },
    {
      id: 'cmd-deadlines',
      icon: 'clapper' as IconName,
      label: 'Дедлайны монтажа (что надо сдать)',
      action: () => {
        onClose();
        onOpenInsights('deadlines');
      },
    },
    {
      id: 'cmd-workload',
      icon: 'users' as IconName,
      label: 'Нагрузка команды и свободные дни',
      action: () => {
        onClose();
        onOpenInsights('workload');
      },
    },
    {
      id: 'cmd-stats',
      icon: 'chart' as IconName,
      label: 'Статистика съёмок',
      action: () => {
        onClose();
        onOpenInsights('stats');
      },
    },
    {
      id: 'cmd-backup',
      icon: 'download' as IconName,
      label: 'Экспорт CSV / резервная копия JSON',
      action: () => {
        onClose();
        onOpenInsights('backup');
      },
    },
    {
      id: 'cmd-trash',
      icon: 'trash' as IconName,
      label: 'Корзина (удалённые за 30 дней)',
      action: () => {
        onClose();
        onOpenInsights('trash');
      },
    },
    {
      id: 'cmd-settings',
      icon: 'settings' as IconName,
      label: 'Настройки, тема и уведомления',
      action: () => {
        onClose();
        onOpenSettings();
      },
    },
  ].filter((c) => !trimmed || c.label.toLowerCase().includes(trimmed.toLowerCase()));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Поиск и команды"
      subtitle="Поиск по всем полям · Ctrl/⌘+K"
    >
      <div class="cmd-palette">
        <div class="cmd-search-wrap">
          <label class="visually-hidden" for="cmd-search-input">
            Поиск по съёмкам, заказчикам, ведущим и командам
          </label>
          <input
            ref={inputRef}
            id="cmd-search-input"
            type="search"
            class="cmd-search-input"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            placeholder="Напр.: ЗетМобайл, съёмки Субхона на неделе, Айни…"
            enterKeyHint="search"
          />
        </div>

        {(matchingClients.length > 0 || matchingPeople.length > 0 || matchingFormats.length > 0) && (
          <div class="cmd-group">
            <div class="cmd-group-title">Сущности</div>
            <div class="cmd-chips">
              {matchingClients.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  class="entity-chip"
                  onClick={() => {
                    onClose();
                    onOpenEntity({ kind: 'client', id: c.id });
                  }}
                >
                  <Icon name="building" /> {c.name}
                </button>
              ))}
              {matchingPeople.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  class="entity-chip"
                  onClick={() => {
                    onClose();
                    onOpenEntity({ kind: 'person', id: p.id });
                  }}
                >
                  <Icon name="mic" /> {p.full_name}
                </button>
              ))}
              {matchingFormats.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class="entity-chip"
                  onClick={() => {
                    onClose();
                    onOpenEntity({ kind: 'format', id: f.id });
                  }}
                >
                  <Icon name="clapper" /> {f.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div class="cmd-group">
          <div class="cmd-group-title">
            {trimmed ? `Найденные съёмки (${matchingShoots.length})` : 'Ближайшие съёмки'}
          </div>
          {matchingShoots.length === 0 ? (
            <p class="muted-empty">По запросу «{trimmed}» съёмок не найдено.</p>
          ) : (
            <div class="day-shoots-list">
              {matchingShoots.map((s) => {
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
              })}
            </div>
          )}
        </div>

        {commands.length > 0 && (
          <div class="cmd-group">
            <div class="cmd-group-title">Быстрые команды</div>
            <div class="cmd-commands-list">
              {commands.map((cmd) => (
                <button key={cmd.id} type="button" class="cmd-command-btn" onClick={cmd.action}>
                  <Icon name={cmd.icon} />
                  <span>{cmd.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
