import { useEffect, useRef, useState } from 'preact/hooks';
import type { InterfaceViewMode, Shoot, ShootFilter } from './types/domain';
import { AppProvider, useApp } from './lib/store';
import { getDushanbeParts } from './lib/time';
import { AdManagerView } from './components/AdManagerView';
import { AuthScreen, PendingApprovalScreen } from './components/AuthModal';
import { BrandMark } from './components/BrandMark';
import { I18nProvider, LanguageFooter, useI18n } from './lib/i18n';
import { CalendarView } from './components/CalendarView';
import { CommandPalette } from './components/CommandPalette';
import { DirectoriesModal } from './components/DirectoriesModal';
import { EntityDrawer, type EntityTarget } from './components/EntityDrawer';
import { HomeView } from './components/HomeView';
import { InsightsModal, type InsightsTab } from './components/InsightsModal';
import { MoreSheet } from './components/MoreSheet';
import { CrewShootPanel } from './components/CrewShootPanel';
import { CrewView, type CrewKind } from './components/CrewView';
import { ParseModal } from './components/ParseModal';
import { ShootDetailsPanel } from './components/ShootDetailsModal';
import { Icon } from './components/Icons';

const VIEW_LABELS: Record<InterfaceViewMode, string> = {
  admin: 'Админ',
  operator: 'Оператор',
  author: 'Автор',
  ad_manager: 'Рекламный менеджер',
};

function AppShell() {
  const {
    session,
    isDemoMode,
    authLoading,
    isOnline,
    pendingSyncCount,
    isSyncing,
    canEditShoots,
    activeViewMode,
    viewOverride,
    setViewOverride,
    now,
    syncError,
    clearSyncError,
    isPendingApproval,
  } = useApp();

  const isDesktop = useIsDesktop();
  const { t } = useI18n();

  const [mobileTab, setMobileTab] = useState<'home' | 'calendar'>('home');
  const [selectedDate, setSelectedDate] = useState<string | null>(() => getDushanbeParts(now).dateStr);
  const [activeShoot, setActiveShoot] = useState<Shoot | null>(null);
  const [desktopRightMode, setDesktopRightMode] = useState<'calendar' | 'details'>('calendar');
  const [parseOpen, setParseOpen] = useState(false);
  const [sharedText, setSharedText] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [dirsOpen, setDirsOpen] = useState(false);
  const [insightsState, setInsightsState] = useState<{ open: boolean; tab: InsightsTab }>({
    open: false,
    tab: 'deadlines',
  });
  const [moreState, setMoreState] = useState<{
    open: boolean;
    tab: 'upcoming' | 'settings';
    filter?: ShootFilter;
  }>({
    open: false,
    tab: 'upcoming',
  });
  const [entityTarget, setEntityTarget] = useState<EntityTarget>(null);
  const touchStartY = useRef<number | null>(null);

  // Global Ctrl/Cmd+K shortcut (Admin mode)
  useEffect(() => {
    if (activeViewMode !== 'admin') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeViewMode]);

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
        if (activeViewMode === 'admin') {
          setParseOpen(true);
        }
      }
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [activeViewMode]);

  if (authLoading) {
    return (
      <main class="loading-screen">
        <BrandMark size={56} />
        <p class="meta-muted">{t('Загрузка uRuz…')}</p>
      </main>
    );
  }

  if (!isDemoMode && !session) {
    return <AuthScreen />;
  }

  if (isPendingApproval) {
    return <PendingApprovalScreen />;
  }

  const handleOpenShoot = (shoot: Shoot) => {
    setActiveShoot(shoot);
    setDesktopRightMode('details');
  };

  // Оператор и автор открывают съёмку той же карточкой, что на главной; админ — с инструментами управления
  const crewKind: CrewKind | null =
    activeViewMode === 'operator' || activeViewMode === 'author' ? activeViewMode : null;

  const handleJumpToDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    setMobileTab('calendar');
    setDesktopRightMode('calendar');
  };

  return (
    <div
      class="app-shell"
      onTouchStart={(e) => {
        if (activeViewMode === 'admin' && window.scrollY <= 4) {
          touchStartY.current = e.touches[0]?.clientY ?? null;
        } else {
          touchStartY.current = null;
        }
      }}
      onTouchEnd={(e) => {
        if (touchStartY.current === null) return;
        const endY = e.changedTouches[0]?.clientY ?? touchStartY.current;
        const dy = endY - touchStartY.current;
        touchStartY.current = null;
        if (dy > 90 && window.scrollY <= 4) {
          setCmdOpen(true);
        }
      }}
    >
      {viewOverride && (
        <div class="preview-mode-bar">
          <span>
            {t('Режим предпросмотра:')}{' '}
            <strong>{t(VIEW_LABELS[viewOverride])}</strong>
          </span>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            onClick={() => setViewOverride(null)}
          >
            {t('Вернуться в Админ')}
          </button>
        </div>
      )}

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
            <BrandMark size={32} />
            <span class="brand-name">
              <span class="brand-word">
                <span class="brand-u">u</span>Ruz
              </span>
              <span class="brand-tagline">
                <span class="brand-dash"> — </span>
                {t('план работы')}
              </span>
            </span>
          </button>

          {activeViewMode !== 'admin' && <span class="status-banner">{t(VIEW_LABELS[activeViewMode])}</span>}

          {!isOnline && (
            <span class="status-banner is-offline" title={t('Работает без интернета, данные сохранены на устройстве')}>
              {t('Офлайн')}
            </span>
          )}
          {isOnline && pendingSyncCount > 0 && (
            <span class="status-banner is-syncing">
              {t('Синхр. ({n})', { n: pendingSyncCount })}
            </span>
          )}
          {isOnline && isSyncing && pendingSyncCount === 0 && (
            <span class="status-banner is-syncing">{t('Обновление…')}</span>
          )}
          {syncError && (
            <button
              type="button"
              class="status-banner is-offline status-banner--btn"
              onClick={clearSyncError}
              title={`${syncError} ${t('Нажмите, чтобы скрыть.')}`}
            >
              <Icon name="warning" /> {t('Не сохранено')}
            </button>
          )}
        </div>

        <div class="top-bar-actions">
          {activeViewMode === 'admin' && (
            <button
              type="button"
              class="icon-btn"
              onClick={() => setCmdOpen(true)}
              aria-label="Поиск и команды (Ctrl/Cmd+K)"
              title="Поиск (⌘K)"
            >
              <Icon name="search" />
            </button>
          )}

          {activeViewMode !== 'ad_manager' && (
            <button
              type="button"
              class={`icon-btn mobile-only ${mobileTab === 'calendar' ? 'is-active' : ''}`}
              onClick={() => setMobileTab((t) => (t === 'home' ? 'calendar' : 'home'))}
              aria-label={t(mobileTab === 'calendar' ? 'На главный экран' : 'Открыть календарь')}
              title={t('Календарь')}
            >
              <Icon name={mobileTab === 'calendar' ? 'home' : 'date'} />
            </button>
          )}

          <button
            type="button"
            class="icon-btn"
            onClick={() => setMoreState({ open: true, tab: 'settings' })}
            aria-label={t('Настройки')}
            title={t('Настройки')}
          >
            •••
          </button>

          {activeViewMode === 'admin' && canEditShoots && (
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

      {/* INTERFACE 3: AD MANAGER (Ultra-minimalist summary intake only) */}
      {activeViewMode === 'ad_manager' && (
        <main>
          <AdManagerView />
        </main>
      )}

      {/* INTERFACE 1 & 2: ADMIN OR OPERATOR / AUTHOR */}
      {activeViewMode !== 'ad_manager' && (
        <main class="main-layout">
          <div class={`pane-left ${mobileTab === 'calendar' ? 'mobile-hidden' : ''}`}>
            {crewKind ? (
              <CrewView key={crewKind} kind={crewKind} onOpenShoot={handleOpenShoot} />
            ) : (
              <HomeView
                onOpenShoot={handleOpenShoot}
                onOpenUpcoming={() => setMoreState({ open: true, tab: 'upcoming', filter: {} })}
                onOpenCalendar={() => setMobileTab('calendar')}
                onOpenCreate={() => {
                  setSharedText('');
                  setParseOpen(true);
                }}
              />
            )}
          </div>

          <div class={`pane-right ${mobileTab === 'home' ? 'mobile-hidden' : ''}`}>
            {isDesktop && desktopRightMode === 'details' && activeShoot ? (
              <div class="desktop-details-shell">
                <div class="desktop-details-nav">
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    onClick={() => setDesktopRightMode('calendar')}
                  >
                    ← {t('Календарь')}
                  </button>
                </div>
                {crewKind ? (
                  <CrewShootPanel
                    shoot={activeShoot}
                    kind={crewKind}
                    embedded
                    onClose={() => setDesktopRightMode('calendar')}
                    onOpenEntity={setEntityTarget}
                    onSelectShoot={handleOpenShoot}
                  />
                ) : (
                  <ShootDetailsPanel
                    shoot={activeShoot}
                    embedded
                    onClose={() => setDesktopRightMode('calendar')}
                    onOpenEntity={setEntityTarget}
                    onJumpToDate={handleJumpToDate}
                    onSelectShoot={handleOpenShoot}
                  />
                )}
              </div>
            ) : (
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                onOpenShoot={handleOpenShoot}
                embedded={isDesktop}
              />
            )}
          </div>
        </main>
      )}

      <LanguageFooter />

      {activeViewMode !== 'ad_manager' && (
        <div class="mobile-only-dialog">
          {!isDesktop &&
            (crewKind ? (
              <CrewShootPanel
                shoot={activeShoot}
                kind={crewKind}
                onClose={() => setActiveShoot(null)}
                onOpenEntity={setEntityTarget}
                onSelectShoot={handleOpenShoot}
              />
            ) : (
              <ShootDetailsPanel
                shoot={activeShoot}
                onClose={() => setActiveShoot(null)}
                onOpenEntity={setEntityTarget}
                onJumpToDate={handleJumpToDate}
                onSelectShoot={handleOpenShoot}
              />
            ))}
        </div>
      )}

      {activeViewMode === 'admin' && (
        <>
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

          <CommandPalette
            open={cmdOpen}
            onClose={() => setCmdOpen(false)}
            onOpenShoot={handleOpenShoot}
            onOpenEntity={setEntityTarget}
            onOpenCreate={() => {
              setSharedText('');
              setParseOpen(true);
            }}
            onOpenFilterView={(filter) =>
              setMoreState({ open: true, tab: 'upcoming', filter })
            }
            onOpenDirectories={() => setDirsOpen(true)}
            onOpenSettings={() => setMoreState({ open: true, tab: 'settings' })}
            onOpenInsights={(tab) => setInsightsState({ open: true, tab })}
          />

          <DirectoriesModal
            open={dirsOpen}
            onClose={() => setDirsOpen(false)}
            onOpenEntity={setEntityTarget}
          />

          <InsightsModal
            key={insightsState.open ? insightsState.tab : 'insights-closed'}
            open={insightsState.open}
            initialTab={insightsState.tab}
            onClose={() => setInsightsState((prev) => ({ ...prev, open: false }))}
            onOpenShoot={handleOpenShoot}
          />
        </>
      )}

      <EntityDrawer
        target={entityTarget}
        onClose={() => setEntityTarget(null)}
        onOpenShoot={handleOpenShoot}
        onOpenDirectories={activeViewMode === 'admin' ? () => setDirsOpen(true) : undefined}
      />

      <MoreSheet
        key={moreState.open ? `${moreState.tab}-${JSON.stringify(moreState.filter ?? {})}` : 'closed'}
        open={moreState.open}
        initialTab={activeViewMode === 'admin' ? moreState.tab : 'settings'}
        initialFilter={moreState.filter}
        onClose={() => setMoreState((prev) => ({ ...prev, open: false }))}
        onOpenShoot={handleOpenShoot}
        onOpenDirectories={() => setDirsOpen(true)}
        onOpenInsights={(tab) => setInsightsState({ open: true, tab })}
      />
    </div>
  );
}

function useIsDesktop(): boolean {
  const query = '(min-width: 900px)';
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : true
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return matches;
}

export function App() {
  return (
    <I18nProvider>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </I18nProvider>
  );
}
