import { useEffect, useState } from 'preact/hooks';
import type { Shoot } from './types/domain';
import { AppProvider, useApp } from './lib/store';
import { getDushanbeParts } from './lib/time';
import { AuthScreen } from './components/AuthModal';
import { CalendarView } from './components/CalendarView';
import { EntityDrawer, type EntityTarget } from './components/EntityDrawer';
import { HomeView } from './components/HomeView';
import { MoreSheet } from './components/MoreSheet';
import { ParseModal } from './components/ParseModal';
import { ShootDetailsPanel } from './components/ShootDetailsModal';

function AppShell() {
  const {
    session,
    isDemoMode,
    authLoading,
    isOnline,
    pendingSyncCount,
    isSyncing,
    canEditShoots,
    now,
  } = useApp();

  const [mobileTab, setMobileTab] = useState<'home' | 'calendar'>('home');
  const [selectedDate, setSelectedDate] = useState<string | null>(() => getDushanbeParts(now).dateStr);
  const [activeShoot, setActiveShoot] = useState<Shoot | null>(null);
  const [desktopRightMode, setDesktopRightMode] = useState<'calendar' | 'details'>('calendar');
  const [parseOpen, setParseOpen] = useState(false);
  const [sharedText, setSharedText] = useState('');
  const [moreState, setMoreState] = useState<{ open: boolean; tab: 'upcoming' | 'settings' }>({
    open: false,
    tab: 'upcoming',
  });
  const [entityTarget, setEntityTarget] = useState<EntityTarget>(null);

  // Handle Web Share Target (?share=1&text=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const text = [params.get('title'), params.get('text'), params.get('url')]
      .filter(Boolean)
      .join('\n')
      .trim();
    if (params.has('share') || text) {
      if (text) {
        setSharedText(text);
        setParseOpen(true);
      }
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  if (authLoading) {
    return (
      <main class="loading-screen">
        <div class="brand-badge">A</div>
        <p class="meta-muted">Загрузка Anjom…</p>
      </main>
    );
  }

  if (!isDemoMode && !session) {
    return <AuthScreen />;
  }

  const handleOpenShoot = (shoot: Shoot) => {
    setActiveShoot(shoot);
    setDesktopRightMode('details');
  };

  const handleJumpToDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    setMobileTab('calendar');
    setDesktopRightMode('calendar');
  };

  return (
    <div class="app-shell">
      <header class="top-bar">
        <div class="top-bar-left">
          <button
            type="button"
            class="brand-button"
            onClick={() => {
              setMobileTab('home');
              setDesktopRightMode('calendar');
            }}
          >
            <span class="brand-badge brand-badge--sm">A</span>
            <span class="brand-name">Anjom</span>
          </button>

          {!isOnline && (
            <span class="status-banner is-offline" title="Работает локальный кэш">
              Офлайн
            </span>
          )}
          {isOnline && pendingSyncCount > 0 && (
            <span class="status-banner is-syncing">
              Синхр. ({pendingSyncCount})
            </span>
          )}
          {isOnline && isSyncing && pendingSyncCount === 0 && (
            <span class="status-banner is-syncing">Обновление…</span>
          )}
        </div>

        <div class="top-bar-actions">
          <button
            type="button"
            class={`icon-btn mobile-only ${mobileTab === 'calendar' ? 'is-active' : ''}`}
            onClick={() => setMobileTab((t) => (t === 'home' ? 'calendar' : 'home'))}
            aria-label={mobileTab === 'calendar' ? 'На главный экран' : 'Открыть календарь'}
            title="Календарь"
          >
            {mobileTab === 'calendar' ? '⌂' : '📅'}
          </button>

          <button
            type="button"
            class="icon-btn"
            onClick={() => setMoreState({ open: true, tab: 'settings' })}
            aria-label="Ещё и настройки"
            title="Ещё"
          >
            •••
          </button>

          {canEditShoots && (
            <button
              type="button"
              class="fab-inline"
              onClick={() => {
                setSharedText('');
                setParseOpen(true);
              }}
              aria-label="Новая съёмка"
              title="Добавить съёмку"
            >
              ＋
            </button>
          )}
        </div>
      </header>

      <main class="main-layout">
        <div class={`pane-left ${mobileTab === 'calendar' ? 'mobile-hidden' : ''}`}>
          <HomeView
            onOpenShoot={handleOpenShoot}
            onOpenUpcoming={() => setMoreState({ open: true, tab: 'upcoming' })}
            onOpenCalendar={() => setMobileTab('calendar')}
            onOpenCreate={() => {
              setSharedText('');
              setParseOpen(true);
            }}
          />
        </div>

        <div class={`pane-right ${mobileTab === 'home' ? 'mobile-hidden' : ''}`}>
          {desktopRightMode === 'details' && activeShoot ? (
            <div class="desktop-details-shell">
              <div class="desktop-details-nav">
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  onClick={() => setDesktopRightMode('calendar')}
                >
                  ← Календарь
                </button>
              </div>
              <ShootDetailsPanel
                shoot={activeShoot}
                embedded
                onClose={() => setDesktopRightMode('calendar')}
                onOpenEntity={setEntityTarget}
                onJumpToDate={handleJumpToDate}
                onSelectShoot={handleOpenShoot}
              />
            </div>
          ) : (
            <CalendarView
              key={selectedDate || 'cal'}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onOpenShoot={handleOpenShoot}
              embedded={typeof window !== 'undefined' && window.innerWidth >= 900}
            />
          )}
        </div>
      </main>

      {/* Mobile Details Modal (on desktop it renders in right pane!) */}
      <div class="mobile-only-dialog">
        {typeof window !== 'undefined' && window.innerWidth < 900 && (
          <ShootDetailsPanel
            shoot={activeShoot}
            onClose={() => setActiveShoot(null)}
            onOpenEntity={setEntityTarget}
            onJumpToDate={handleJumpToDate}
            onSelectShoot={handleOpenShoot}
          />
        )}
      </div>

      <ParseModal
        open={parseOpen}
        initialText={sharedText}
        onClose={() => {
          setParseOpen(false);
          setSharedText('');
        }}
        onSaved={(shoot) => {
          handleOpenShoot(shoot);
        }}
      />

      <EntityDrawer
        target={entityTarget}
        onClose={() => setEntityTarget(null)}
        onOpenShoot={handleOpenShoot}
      />

      <MoreSheet
        key={moreState.open ? moreState.tab : 'closed'}
        open={moreState.open}
        initialTab={moreState.tab}
        onClose={() => setMoreState((prev) => ({ ...prev, open: false }))}
        onOpenShoot={handleOpenShoot}
      />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
