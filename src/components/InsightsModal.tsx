import { useMemo, useRef, useState } from 'preact/hooks';
import type { Shoot } from '../types/domain';
import {
  computeBreakdownByClient,
  computeBreakdownByFormat,
  computeMonthlyStats,
  computeTeamWorkload,
  getEditingDeadlines,
} from '../lib/analytics';
import {
  buildShootsCsv,
  buildWorkspaceBackupJson,
  parseWorkspaceBackupJson,
} from '../lib/exportImport';
import { downloadTextFile, getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { formatRussianDate } from '../lib/time';
import { Dialog } from './Dialog';
import { Icon } from './Icons';

export type InsightsTab = 'deadlines' | 'workload' | 'stats' | 'backup' | 'trash';

interface InsightsModalProps {
  open: boolean;
  initialTab?: InsightsTab;
  onClose: () => void;
  onOpenShoot: (shoot: Shoot) => void;
}

export function InsightsModal({
  open,
  initialTab = 'deadlines',
  onClose,
  onOpenShoot,
}: InsightsModalProps) {
  const {
    data,
    now,
    trashedShoots,
    restoreShoot,
    purgeShoot,
    importWorkspaceBackup,
    updateShoot,
    canEditShoots,
  } = useApp();

  const [tab, setTab] = useState<InsightsTab>(initialTab);
  const [workloadPeriod, setWorkloadPeriod] = useState<'week' | 'month'>('week');
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const deadlines = useMemo(() => getEditingDeadlines(data.shoots, now), [data.shoots, now]);
  const workload = useMemo(
    () => computeTeamWorkload(data.shoots, data.people, workloadPeriod, now),
    [data.shoots, data.people, workloadPeriod, now]
  );
  const monthlyStats = useMemo(() => computeMonthlyStats(data.shoots, now), [data.shoots, now]);
  const formatStats = useMemo(
    () => computeBreakdownByFormat(data.shoots, data.formats),
    [data.shoots, data.formats]
  );
  const clientStats = useMemo(
    () => computeBreakdownByClient(data.shoots, data.clients).slice(0, 6),
    [data.shoots, data.clients]
  );

  const maxMonthly = Math.max(1, ...monthlyStats.map((m) => m.total));

  const flash = (msg: string) => {
    setErrorMsg('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 2600);
  };

  const handleExportCsv = () => {
    const csv = buildShootsCsv(data.shoots, data);
    downloadTextFile(`anjom-shoots-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
    flash('Таблица CSV скачана');
  };

  const handleExportJson = () => {
    const json = buildWorkspaceBackupJson(data);
    downloadTextFile(`anjom-backup-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json;charset=utf-8');
    flash('Резервная копия JSON скачана');
  };

  const handleImportJson = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const text = await file.text();
      const payload = parseWorkspaceBackupJson(text);
      await importWorkspaceBackup(payload);
      flash(`Восстановлено съёмок: ${payload.shoots.length}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта JSON');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Аналитика, монтаж и данные"
      variant="sheet"
    >
      {notice && <div class="inline-toast" style={{ marginBottom: '10px' }}>{notice}</div>}
      {errorMsg && <p class="form-error" style={{ marginBottom: '10px' }}><Icon name="warning" /> {errorMsg}</p>}

      <div class="pill-scroller" style={{ marginBottom: '14px' }}>
        <button
          type="button"
          class={`status-choice ${tab === 'deadlines' ? 'is-active' : ''}`}
          onClick={() => setTab('deadlines')}
        >
          <Icon name="clapper" /> Монтаж ({deadlines.length})
        </button>
        <button
          type="button"
          class={`status-choice ${tab === 'workload' ? 'is-active' : ''}`}
          onClick={() => setTab('workload')}
        >
          <Icon name="users" /> Нагрузка
        </button>
        <button
          type="button"
          class={`status-choice ${tab === 'stats' ? 'is-active' : ''}`}
          onClick={() => setTab('stats')}
        >
          <Icon name="chart" /> Статистика
        </button>
        <button
          type="button"
          class={`status-choice ${tab === 'backup' ? 'is-active' : ''}`}
          onClick={() => setTab('backup')}
        >
          <Icon name="download" /> Экспорт / Импорт
        </button>
        <button
          type="button"
          class={`status-choice ${tab === 'trash' ? 'is-active' : ''}`}
          onClick={() => setTab('trash')}
        >
          <Icon name="trash" /> Корзина ({trashedShoots.length})
        </button>
      </div>

      {tab === 'deadlines' && (
        <div class="settings-stack">
          <p class="meta-muted" style={{ margin: 0 }}>
            Лента «что надо сдать» — съёмки со статусом «Отснято», «В монтаже» или заданным дедлайном.
          </p>
          {deadlines.length === 0 ? (
            <p class="muted-empty">Все отснятые материалы сданы <Icon name="party" /></p>
          ) : (
            <div class="day-shoots-list">
              {deadlines.map(({ shoot, effectiveDeadline, isOverdue, daysLeft }) => {
                const r = resolveShootEntities(shoot, data);
                const st = getStatusMeta(shoot.status);
                return (
                  <div key={shoot.id} class="shoot-row-card shoot-row-card--split">
                    <button
                      type="button"
                      class="shoot-row-main-btn"
                      onClick={() => {
                        onClose();
                        onOpenShoot(shoot);
                      }}
                    >
                      <div class="shoot-row-top">
                        <span class="status-dot" style={{ backgroundColor: st.color }} />
                        <span class="shoot-row-title">{shoot.topic}</span>
                        {isOverdue && <span class="badge-overdue">Просрочено</span>}
                      </div>
                      <div class="shoot-row-sub">
                        {r.client?.name || 'Без заказчика'} ·{' '}
                        {effectiveDeadline
                          ? `Сдача: ${formatRussianDate(effectiveDeadline, { withYear: false })}${
                              daysLeft !== null && daysLeft >= 0 ? ` (осталось ${daysLeft} дн.)` : ''
                            }`
                          : `Снято ${formatRussianDate(shoot.date, { withYear: false })}`}
                      </div>
                    </button>
                    {canEditShoots && (
                      <button
                        type="button"
                        class="btn btn-sm btn-secondary"
                        onClick={() => updateShoot(shoot.id, { status: 'delivered' }, 'status_changed')}
                      >
                        <Icon name="check" /> Сдано
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'workload' && (
        <div class="settings-stack">
          <div class="segmented">
            <button
              type="button"
              class={`seg-btn ${workloadPeriod === 'week' ? 'is-active' : ''}`}
              onClick={() => setWorkloadPeriod('week')}
            >
              Эта неделя
            </button>
            <button
              type="button"
              class={`seg-btn ${workloadPeriod === 'month' ? 'is-active' : ''}`}
              onClick={() => setWorkloadPeriod('month')}
            >
              Этот месяц
            </button>
          </div>

          <div class="entity-list">
            {workload.map((item) => (
              <div key={item.person.id} class="settings-card">
                <div class="details-footer-links">
                  <div>
                    <strong>{item.person.full_name}</strong>
                    <span class="meta-muted"> · {item.person.role_label}</span>
                  </div>
                  <span class="countdown-pill">{item.shootCount} съёмок</span>
                </div>
                <p class="meta-muted" style={{ margin: '6px 0 0' }}>
                  {item.freeDays.length > 0
                    ? `Свободные дни: ${item.freeDays
                        .slice(0, 5)
                        .map((d) => d.slice(8, 10) + '.' + d.slice(5, 7))
                        .join(', ')}${item.freeDays.length > 5 ? ` (+${item.freeDays.length - 5})` : ''}`
                    : 'Свободных дней в периоде нет'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'stats' && (
        <div class="settings-stack">
          <div class="settings-card">
            <h3 class="entity-section-title">Съёмки по месяцам</h3>
            <div class="bar-chart">
              {monthlyStats.map((m) => (
                <div key={m.monthKey} class="bar-col">
                  <div class="bar-track">
                    <div
                      class="bar-fill"
                      style={{ height: `${Math.round((m.total / maxMonthly) * 100)}%` }}
                      title={`${m.label}: ${m.total} (сдано: ${m.delivered})`}
                    />
                  </div>
                  <span class="bar-count">{m.total}</span>
                  <span class="bar-label">{m.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">По форматам</h3>
            <div class="stats-rows">
              {formatStats.map((f) => (
                <div key={f.id} class="stats-row">
                  <div class="stats-row-top">
                    <span>{f.name}</span>
                    <strong>{f.count} ({f.sharePct}%)</strong>
                  </div>
                  <div class="stats-progress">
                    <div
                      class="stats-progress-fill"
                      style={{ width: `${f.sharePct}%`, backgroundColor: f.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div class="settings-card">
            <h3 class="entity-section-title">Топ заказчиков</h3>
            <div class="stats-rows">
              {clientStats.map((c) => (
                <div key={c.id} class="stats-row">
                  <div class="stats-row-top">
                    <span>{c.name}</span>
                    <strong>{c.count} ({c.sharePct}%)</strong>
                  </div>
                  <div class="stats-progress">
                    <div
                      class="stats-progress-fill"
                      style={{ width: `${c.sharePct}%`, backgroundColor: 'var(--accent)' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div class="settings-stack">
          <div class="settings-card">
            <h3 class="entity-section-title">Экспорт данных</h3>
            <p class="meta-muted" style={{ marginBottom: '10px' }}>
              CSV открывается в Excel и Google Таблицах. JSON сохраняет полную резервную копию базы со справочниками.
            </p>
            <div class="settings-row-actions">
              <button type="button" class="btn btn-sm btn-primary" onClick={handleExportCsv}>
                <Icon name="doc" /> Экспорт CSV
              </button>
              <button type="button" class="btn btn-sm btn-secondary" onClick={handleExportJson}>
                <Icon name="download" /> Резервная копия JSON
              </button>
            </div>
          </div>

          {canEditShoots && (
            <div class="settings-card">
              <h3 class="entity-section-title">Импорт из резервной копии JSON</h3>
              <p class="meta-muted" style={{ marginBottom: '10px' }}>
                Безопасно дополняет и обновляет существующие записи по ID, не удаляя текущие данные.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJson}
              />
            </div>
          )}
        </div>
      )}

      {tab === 'trash' && (
        <div class="settings-stack">
          <p class="meta-muted" style={{ margin: 0 }}>
            Удалённые съёмки хранятся в корзине 30 дней и могут быть восстановлены в любой момент.
          </p>
          {trashedShoots.length === 0 ? (
            <p class="muted-empty">Корзина пуста.</p>
          ) : (
            <div class="day-shoots-list">
              {trashedShoots.map((s) => (
                <div key={s.id} class="shoot-row-card shoot-row-card--split">
                  <div class="shoot-row-main">
                    <div class="shoot-row-title">{s.topic}</div>
                    <div class="shoot-row-sub">
                      {formatRussianDate(s.date, { withYear: true })} · удалено{' '}
                      {s.deleted_at ? new Date(s.deleted_at).toLocaleDateString('ru-RU') : ''}
                    </div>
                  </div>
                  {canEditShoots && (
                    <div class="dialog-actions-right">
                      <button
                        type="button"
                        class="btn btn-sm btn-secondary"
                        onClick={async () => {
                          await restoreShoot(s.id);
                          flash('Съёмка восстановлена');
                        }}
                      >
                        Восстановить
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm btn-danger-ghost"
                        onClick={async () => {
                          await purgeShoot(s.id);
                          flash('Удалено навсегда');
                        }}
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
