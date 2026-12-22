import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { IMPORTANCE_META, PRIORITY_META, type Shoot } from '../types/domain';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { triggerHaptic, useApp } from '../lib/store';
import {
  formatRussianDate,
  getDushanbeParts,
  getMonthMatrix,
} from '../lib/time';
import { Dialog } from './Dialog';
import { Icon } from './Icons';
import { ShootRowCrew } from './ShootRowCrew';
import { formatFullDate, monthTitle, statusLabel, useI18n, weekdayHeaders } from '../lib/i18n';
import { useContentTranslation } from '../lib/contentTranslation';

interface CalendarViewProps {
  selectedDate: string | null;
  onSelectDate: (dateStr: string) => void;
  onOpenShoot: (shoot: Shoot) => void;
  embedded?: boolean;
}

export function CalendarView({
  selectedDate,
  onSelectDate,
  onOpenShoot,
  embedded = false,
}: CalendarViewProps) {
  const { data, now, isDemoMode } = useApp();
  const { lang, t } = useI18n();
  const todayParts = getDushanbeParts(now);

  const [cursor, setCursor] = useState<{ year: number; month: number }>(() => {
    if (selectedDate) {
      return {
        year: Number(selectedDate.slice(0, 4)),
        month: Number(selectedDate.slice(5, 7)),
      };
    }
    return { year: todayParts.year, month: todayParts.month };
  });

  const [sheetOpen, setSheetOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);

  // Дату выбрали здесь или пришли из карточки съёмки — показываем её месяц
  useEffect(() => {
    if (!selectedDate) return;
    setCursor({ year: Number(selectedDate.slice(0, 4)), month: Number(selectedDate.slice(5, 7)) });
  }, [selectedDate]);

  const effectiveYear = cursor.year;
  const effectiveMonth = cursor.month;

  const shootsByDate = useMemo(() => {
    const map = new Map<string, Shoot[]>();
    for (const s of data.shoots) {
      if (!s.date) continue;
      const list = map.get(s.date) ?? [];
      list.push(s);
      map.set(s.date, list);
    }
    return map;
  }, [data.shoots]);

  const cells = useMemo(
    () => getMonthMatrix(effectiveYear, effectiveMonth),
    [effectiveYear, effectiveMonth]
  );

  const shiftMonth = (delta: number) => {
    triggerHaptic(6);
    setCursor((prev) => {
      let m = prev.month + delta;
      let y = prev.year;
      if (m > 12) {
        m = 1;
        y += 1;
      } else if (m < 1) {
        m = 12;
        y -= 1;
      }
      return { year: y, month: m };
    });
  };

  const jumpToday = () => {
    triggerHaptic(8);
    setCursor({ year: todayParts.year, month: todayParts.month });
    onSelectDate(todayParts.dateStr);
    if (!embedded) setSheetOpen(true);
  };

  const activeDate = selectedDate ?? todayParts.dateStr;
  const dayShoots = shootsByDate.get(activeDate) ?? [];
  // Тема и формат — на таджикский (через тот же перевод содержимого, что и в карточке)
  const tr = useContentTranslation(
    lang === 'tg' && !isDemoMode,
    dayShoots.flatMap((s) => [s.topic, data.formats.find((f) => f.id === s.format_id)?.name ?? ''])
  );
  const dayTitle = (d: string) =>
    lang === 'tg' ? formatFullDate(d, lang) : formatRussianDate(d, { withYear: true, withWeekday: true });

  const handleDayClick = (dateStr: string) => {
    triggerHaptic(6);
    onSelectDate(dateStr);
    if (!embedded) {
      setSheetOpen(true);
    }
  };

  const renderDayList = (shoots: Shoot[], dateStr: string) => {
    if (shoots.length === 0) {
      return (
        <p class="muted-empty">
          {lang === 'tg'
            ? t('На {date} съёмок нет.', { date: formatFullDate(dateStr, lang) })
            : `На ${formatRussianDate(dateStr, { withYear: true })} съёмок нет.`}
        </p>
      );
    }
    return (
      <div class="day-shoots-list">
        {shoots.map((shoot) => {
          const resolved = resolveShootEntities(shoot, data);
          const status = getStatusMeta(shoot.status);
          const prio = PRIORITY_META[shoot.priority];
          const imp = IMPORTANCE_META[shoot.importance];
          return (
            <button
              key={shoot.id}
              type="button"
              class="shoot-row-card"
              onClick={() => onOpenShoot(shoot)}
            >
              <div class="shoot-row-time">
                <span>{shoot.time_start || '—:—'}</span>
                <span
                  class="status-dot"
                  style={{ backgroundColor: status.color }}
                  title={statusLabel(shoot.status, lang)}
                />
              </div>
              <div class="shoot-row-main">
                {resolved.format?.name && <div class="shoot-row-format">{tr(resolved.format.name)}</div>}
                <div class="shoot-row-top">
                  <span class="shoot-row-title">{tr(shoot.topic)}</span>
                  {imp.star && <span class="vip-star"><Icon name="star" /></span>}
                  {shoot.priority === 'high' && (
                    <span class="matrix-dot" style={{ backgroundColor: prio.color }} />
                  )}
                </div>
                <ShootRowCrew resolved={resolved} />
              </div>
              <span class="shoot-row-chevron" aria-hidden="true">›</span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <section
      class={`calendar-section ${embedded ? 'calendar-section--embedded' : ''}`}
      aria-label={t('Календарь съёмок')}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        const dx = endX - touchStartX.current;
        touchStartX.current = null;
        if (Math.abs(dx) > 48) {
          shiftMonth(dx < 0 ? 1 : -1);
        }
      }}
    >
      <div class="calendar-header">
        <h2 class="calendar-title">{monthTitle(effectiveYear, effectiveMonth, lang)}</h2>
        <div class="calendar-nav">
          <button type="button" class="btn btn-sm btn-ghost" onClick={jumpToday}>
            {t('Сегодня')}
          </button>
          <button
            type="button"
            class="icon-btn"
            onClick={() => shiftMonth(-1)}
            aria-label={t('Предыдущий месяц')}
          >
            ‹
          </button>
          <button
            type="button"
            class="icon-btn"
            onClick={() => shiftMonth(1)}
            aria-label={t('Следующий месяц')}
          >
            ›
          </button>
        </div>
      </div>

      <div class="calendar-weekdays" aria-hidden="true">
        {weekdayHeaders(lang).map((wd) => (
          <div key={wd} class="calendar-weekday">
            {wd}
          </div>
        ))}
      </div>

      <div class="calendar-grid" role="grid">
        {cells.map((cell) => {
          const list = shootsByDate.get(cell.dateStr) ?? [];
          const isToday = cell.dateStr === todayParts.dateStr;
          const isSelected = cell.dateStr === activeDate;
          const visibleDots = list.slice(0, 3);
          const extraCount = list.length > 3;

          return (
            <button
              key={cell.dateStr}
              type="button"
              role="gridcell"
              aria-selected={isSelected}
              class={`calendar-cell ${cell.inMonth ? '' : 'is-outside'} ${isToday ? 'is-today' : ''} ${
                isSelected ? 'is-selected' : ''
              }`}
              onClick={() => handleDayClick(cell.dateStr)}
            >
              <span class="calendar-day-num">{cell.day}</span>
              <span class="calendar-dots" aria-hidden="true">
                {visibleDots.map((s) => {
                  const color =
                    s.importance === 'vip'
                      ? '#EAB308'
                      : getStatusMeta(s.status).color;
                  return <span key={s.id} class="cal-dot" style={{ backgroundColor: color }} />;
                })}
                {extraCount && <span class="cal-plus">3+</span>}
              </span>
            </button>
          );
        })}
      </div>

      {embedded && (
        <div class="calendar-embedded-list">
          <h3 class="embedded-day-title">
            {dayTitle(activeDate)}
          </h3>
          {renderDayList(dayShoots, activeDate)}
        </div>
      )}

      {!embedded && (
        <Dialog
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={dayTitle(activeDate)}
          subtitle={
            dayShoots.length > 0 ? t('Съёмок: {n}', { n: dayShoots.length }) : undefined
          }
          variant="sheet"
        >
          {renderDayList(dayShoots, activeDate)}
        </Dialog>
      )}
    </section>
  );
}
