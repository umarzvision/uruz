import { createContext, type ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Session } from '@supabase/supabase-js';
import type {
  AppNotification,
  AttachmentLink,
  ClientEntity,
  ContactEntity,
  FormatEntity,
  InterfaceViewMode,
  MapProvider,
  ParsedShootDraft,
  PersonEntity,
  Profile,
  PushPreferences,
  SavedView,
  Shoot,
  ShootConflict,
  ShootFilter,
  ShootHistoryEntry,
  ShootImportance,
  ShootPriority,
  ShootStatus,
  ThemeMode,
} from '../types/domain';
import type { WorkspaceBackupPayload } from './exportImport';
import { detectAllConflicts } from './conflicts';
import { getSavedMapProvider, saveMapProvider } from './maps';
import {
  checkAndFireLocalReminders,
  loadPushPreferences,
  removePushSubscription,
  savePushPreferences,
  showImmediateNotification,
  syncPushSubscription,
} from './notifications';
import { getStoredLang, translateNotification } from './i18n';
import { normalizeTjPhone } from './phone';
import {
  buildHistoryChanges,
  describeShootChanges,
  previousValues,
  type ShootEditPlan,
} from './shootEdit';
import { deletePersonPhoto } from './photos';
import {
  clearCachedData,
  createEmptyData,
  createSeedData,
  loadCachedData,
  loadSyncQueue,
  normalizeEntityKey,
  saveCachedData,
  saveSyncQueue,
  type CachedWorkspaceData,
  type SyncQueueItem,
} from './storage';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { describeSyncError, runSyncItem, runSyncQueue } from './sync';
import { applyTheme, getStoredTheme } from './theme';
import { dushanbeToEpochMs, getDushanbeParts } from './time';

const SAVED_VIEWS_KEY = 'anjom_saved_views_v1';
const CONFLICT_THRESHOLD_KEY = 'anjom_conflict_threshold_min';

export interface SaveDraftOptions {
  asDraft?: boolean;
  isAdOrder?: boolean;
  mergeClientId?: string | null;
  status?: ShootStatus;
  priority?: ShootPriority;
  importance?: ShootImportance;
  attachments?: AttachmentLink[];
}

export interface UpdateShootOptions {
  /** Сообщить назначенным авторам/операторам об изменении даты, времени, адреса или отмене (по умолчанию — да). */
  notify?: boolean;
  /** Причина (перенос/отмена) — попадает в историю и в уведомление. */
  reason?: string;
}

interface AppContextValue {
  data: CachedWorkspaceData;
  session: Session | null;
  currentProfile: Profile | null;
  isDemoMode: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  isSyncing: boolean;
  authLoading: boolean;
  theme: ThemeMode;
  mapProvider: MapProvider;
  now: Date;
  conflictsByShoot: Map<string, ShootConflict[]>;
  conflictThresholdMinutes: number;
  pushPrefs: PushPreferences;
  savedViews: SavedView[];
  setTheme: (mode: ThemeMode) => void;
  setMapProvider: (provider: MapProvider) => void;
  setConflictThresholdMinutes: (minutes: number) => Promise<void>;
  setPushPrefs: (prefs: PushPreferences) => void;
  saveFilterView: (name: string, filters: ShootFilter) => Promise<void>;
  deleteFilterView: (id: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithMagicLink: (email: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshFromRemote: () => Promise<void>;
  createShootFromDraft: (draft: ParsedShootDraft, opts?: SaveDraftOptions) => Promise<Shoot>;
  updateShoot: (
    shootId: string,
    patch: Partial<Shoot>,
    historyAction?: string,
    opts?: UpdateShootOptions
  ) => Promise<void>;
  /** Сохранить правку из формы редактирования (новые формат/заказчик/контакт + изменения съёмки). */
  applyShootEdit: (shootId: string, plan: ShootEditPlan, opts?: UpdateShootOptions & { historyAction?: string }) => Promise<void>;
  /** Можно ли текущему пользователю менять поля этой съёмки (дата, время, формат…). */
  canEditShoot: (shoot: Shoot) => boolean;
  /** Оператор/автор подтверждает, что получил и прочитал задание (один раз, отменить нельзя). */
  acknowledgeShoot: (shootId: string) => Promise<void>;
  duplicateShoot: (shoot: Shoot) => Promise<Shoot>;
  deleteShoot: (shootId: string) => Promise<void>;
  upsertFormat: (fmt: Partial<FormatEntity> & { name: string }) => Promise<FormatEntity>;
  upsertClient: (cli: Partial<ClientEntity> & { name: string }) => Promise<ClientEntity>;
  mergeClients: (sourceId: string, targetId: string) => Promise<void>;
  upsertPerson: (person: Partial<PersonEntity> & { full_name: string }) => Promise<PersonEntity>;
  mergePeople: (sourceId: string, targetId: string) => Promise<void>;
  /** Удалить человека из справочника (только если у него нет съёмок и нет аккаунта). */
  deletePerson: (personId: string) => Promise<void>;
  upsertContact: (contact: Partial<ContactEntity> & { name: string }) => Promise<ContactEntity>;
  applyFormatChecklistToShoot: (shootId: string, formatId: string) => Promise<void>;
  trashedShoots: Shoot[];
  restoreShoot: (shootId: string) => Promise<void>;
  purgeShoot: (shootId: string) => Promise<void>;
  importWorkspaceBackup: (payload: WorkspaceBackupPayload) => Promise<void>;
  resetDemoData: () => void;
  canEditShoots: boolean;
  canManageTeam: boolean;
  activeViewMode: InterfaceViewMode;
  viewOverride: InterfaceViewMode | null;
  setViewOverride: (mode: InterfaceViewMode | null) => void;
  notifications: AppNotification[];
  markNotificationRead: (id: string) => Promise<void>;
  acceptShootOrder: (shootId: string) => Promise<void>;
  updateMemberRole: (profileId: string, role: Profile['role']) => Promise<void>;
  updateMemberProfile: (profileId: string, patch: { role?: Profile['role']; person_id?: string | null }) => Promise<void>;
  syncError: string | null;
  clearSyncError: () => void;
  isPendingApproval: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function triggerHaptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore
  }
}

function loadLocalSavedViews(): SavedView[] {
  try {
    const raw = localStorage.getItem(SAVED_VIEWS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [
    { id: 'preset-vip', name: 'Ключевые заказчики', filters: { importance: 'vip' } },
    { id: 'preset-high', name: 'Срочные съёмки', filters: { priority: 'high' } },
  ];
}

function loadLocalThreshold(): number {
  try {
    const v = Number(localStorage.getItem(CONFLICT_THRESHOLD_KEY));
    if (Number.isFinite(v) && v >= 0 && v <= 240) return v;
  } catch {
    // ignore
  }
  return 45;
}

export function AppProvider({ children }: { children: ComponentChildren }) {
  const [data, setData] = useState<CachedWorkspaceData>(() => loadCachedData(!isSupabaseConfigured()));
  const [syncError, setSyncError] = useState<string | null>(null);
  const [queue, setQueue] = useState<SyncQueueItem[]>(() => loadSyncQueue());
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => isSupabaseConfigured());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [theme, setThemeState] = useState<ThemeMode>(() => getStoredTheme());
  const [mapProvider, setMapProviderState] = useState<MapProvider>(() => getSavedMapProvider());
  const [now, setNow] = useState<Date>(() => new Date());
  const [conflictThresholdMinutes, setConflictThresholdState] = useState<number>(() => loadLocalThreshold());
  const [pushPrefs, setPushPrefsState] = useState<PushPreferences>(() => loadPushPreferences());
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => loadLocalSavedViews());
  const [viewOverride, setViewOverride] = useState<InterfaceViewMode | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const raw = localStorage.getItem('anjom_notifications_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('anjom_notifications_v1', JSON.stringify(notifications.slice(0, 50)));
    } catch {
      // ignore
    }
  }, [notifications]);

  const supabase = useMemo(() => getSupabaseClient(), []);
  const isDemoMode = !isSupabaseConfigured();

  // Live ticker every 30s for countdown + local reminder notifications
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Theme initialization & cross-tab sync
  useEffect(() => {
    applyTheme(theme);
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const next = getStoredTheme();
        setThemeState(next);
        applyTheme(next);
      }
    };
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      if (getStoredTheme() === 'auto') applyTheme('auto');
    };
    window.addEventListener('storage', onStorage);
    mq?.addEventListener('change', onSystemChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      mq?.removeEventListener('change', onSystemChange);
    };
  }, [theme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    applyTheme(mode);
  }, []);

  const setMapProvider = useCallback((provider: MapProvider) => {
    setMapProviderState(provider);
    saveMapProvider(provider);
  }, []);

  const setPushPrefs = useCallback((prefs: PushPreferences) => {
    setPushPrefsState(prefs);
    savePushPreferences(prefs);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(savedViews));
    } catch {
      // ignore
    }
  }, [savedViews]);

  // Persist local cache
  useEffect(() => {
    saveCachedData(data);
  }, [data]);

  useEffect(() => {
    saveSyncQueue(queue);
  }, [queue]);

  // Online/offline listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Supabase Auth session listener
  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    let mounted = true;
    // Вход по QR-коду: ссылка вида ?login_token=… — подтверждаем её прямо здесь
    // (не зависит от списка разрешённых адресов перенаправления в Supabase)
    const params = new URLSearchParams(window.location.search);
    const loginToken = params.get('login_token');
    const start = async () => {
      if (loginToken) {
        params.delete('login_token');
        const rest = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        const { error } = await supabase.auth.verifyOtp({ token_hash: loginToken, type: 'magiclink' });
        if (error) {
          window.alert('QR-код уже использован или устарел. Попросите админа показать новый.');
        }
      }
      const { data: res } = await supabase.auth.getSession();
      if (!mounted) return;
      setSession(res.session ?? null);
      setAuthLoading(false);
    };
    void start();
    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setAuthLoading(false);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  // Актуальная очередь для refresh: пока есть неотправленные правки, не перетираем их данными сервера
  const queueRef = useRef<SyncQueueItem[]>(queue);
  queueRef.current = queue;

  const refreshFromRemote = useCallback(async (force = false) => {
    if (!supabase || !session || !navigator.onLine) return;
    if (!force && queueRef.current.length > 0) return;
    setIsSyncing(true);
    try {
      const [formatsRes, clientsRes, peopleRes, contactsRes, shootsRes, historyRes, profilesRes] =
        await Promise.all([
          supabase.from('formats').select('*').order('name'),
          supabase.from('clients').select('*').order('name'),
          supabase.from('people').select('*').order('full_name'),
          supabase.from('contacts').select('*').order('name'),
          supabase.from('shoots').select('*').order('date', { ascending: true }),
          supabase.from('shoot_history').select('*').order('created_at', { ascending: false }).limit(200),
          supabase.from('profiles').select('*').order('full_name'),
        ]);

      if (shootsRes.error) throw shootsRes.error;

      setData({
        formats: (formatsRes.data ?? []) as FormatEntity[],
        clients: (clientsRes.data ?? []) as ClientEntity[],
        people: (peopleRes.data ?? []) as PersonEntity[],
        contacts: (contactsRes.data ?? []) as ContactEntity[],
        shoots: (shootsRes.data ?? []) as Shoot[],
        history: (historyRes.data ?? []) as ShootHistoryEntry[],
        profiles: (profilesRes.data ?? []) as Profile[],
        lastSyncedAt: new Date().toISOString(),
      });

      // Optionally load Stage 2/5 tables if migrations were applied
      const [{ data: viewsData }, { data: settingData }, { data: notifData }] = await Promise.all([
        supabase.from('saved_views').select('*').order('created_at'),
        supabase.from('app_settings').select('value').eq('key', 'conflict_threshold_minutes').maybeSingle(),
        supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30),
      ]);
      if (Array.isArray(viewsData) && viewsData.length > 0) {
        setSavedViews(viewsData.map((v) => ({ id: v.id, name: v.name, filters: v.filters })));
      }
      if (settingData && typeof settingData.value === 'number') {
        setConflictThresholdState(settingData.value);
      }
      if (Array.isArray(notifData)) {
        setNotifications(notifData as AppNotification[]);
      }
    } catch {
      // Keep offline cache silently
    } finally {
      setIsSyncing(false);
    }
  }, [supabase, session]);

  const reportRejected = useCallback((rejected: Array<{ error: unknown }>) => {
    if (rejected.length === 0) return;
    setSyncError(describeSyncError(rejected[rejected.length - 1].error));
  }, []);

  const flushQueue = useCallback(async () => {
    if (!supabase || !session || !navigator.onLine || queue.length === 0) return;
    setIsSyncing(true);
    const snapshot = queue;
    try {
      const { remaining, rejected } = await runSyncQueue(snapshot, (item) => runSyncItem(supabase, item));
      // Сохраняем элементы, добавленные в очередь, пока шёл прогон
      const next = [...remaining, ...queueRef.current.slice(snapshot.length)];
      queueRef.current = next;
      setQueue(next);
      reportRejected(rejected);
    } finally {
      setIsSyncing(false);
    }
    if (queueRef.current.length === 0) await refreshFromRemote(true);
  }, [supabase, session, queue, refreshFromRemote, reportRejected]);

  const flushingRef = useRef(false);
  const tryFlush = useCallback(() => {
    if (flushingRef.current) return;
    flushingRef.current = true;
    flushQueue().finally(() => {
      flushingRef.current = false;
    });
  }, [flushQueue]);

  useEffect(() => {
    if (!supabase || !session || !isOnline) return;
    if (queue.length > 0) {
      tryFlush();
    } else {
      refreshFromRemote();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, session, isOnline]);

  // Повторная попытка отправить очередь раз в 30 секунд (вместе с тиком часов)
  useEffect(() => {
    if (supabase && session && isOnline && queue.length > 0) tryFlush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  // Обновление данных при возвращении во вкладку/приложение
  useEffect(() => {
    if (!supabase || !session) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) refreshFromRemote();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [supabase, session, refreshFromRemote]);

  // Realtime: склеиваем пачку событий в одно обновление
  const refreshTimerRef = useRef<number | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      refreshFromRemote();
    }, 600);
  }, [refreshFromRemote]);

  useEffect(() => {
    if (!supabase || !session) return;
    const channel = supabase
      .channel('anjom-team-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shoots' }, () => {
        scheduleRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => {
        scheduleRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'formats' }, () => {
        scheduleRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'people' }, () => {
        scheduleRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, () => {
        scheduleRefresh();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
        const incoming = payload.new as AppNotification;
        if (incoming) {
          setNotifications((prev) => [incoming, ...prev.filter((n) => n.id !== incoming.id)]);
          const shown = translateNotification(getStoredLang(), incoming.title, incoming.body ?? '');
          showImmediateNotification(shown.title, shown.body, incoming.id);
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications' }, () => {
        scheduleRefresh();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, session, scheduleRefresh]);

  const currentProfile = useMemo<Profile | null>(() => {
    if (isDemoMode) {
      return data.profiles[0] ?? {
        id: '00000000-0000-4000-8000-000000000001',
        email: 'demo@umarz.tj',
        full_name: 'Демо-администратор',
        role: 'admin',
      };
    }
    if (!session?.user) return null;
    return (
      data.profiles.find((p) => p.id === session.user.id) ?? {
        id: session.user.id,
        email: session.user.email ?? '',
        full_name:
          (session.user.user_metadata?.full_name as string) ||
          (session.user.email?.split('@')[0] ?? 'Сотрудник'),
        // Пока профиль не загрузился — минимальные права (реальные права всё равно проверяет база)
        role: 'member',
      }
    );
  }, [isDemoMode, data.profiles, session]);

  // Check local reminders whenever `now` ticks
  useEffect(() => {
    checkAndFireLocalReminders(data.shoots, pushPrefs, currentProfile, now);
  }, [now, data.shoots, pushPrefs, currentProfile]);

  // Фоновый push: обновляем подписку устройства при входе, запуске, смене настроек и языка
  const profileId = session ? currentProfile?.id : undefined;
  const profileRole = currentProfile?.role;
  useEffect(() => {
    if (!supabase || !profileId || !pushPrefs.enabled) return;
    const timer = setTimeout(() => void syncPushSubscription(pushPrefs), 1500);
    const onLang = () => void syncPushSubscription(pushPrefs);
    window.addEventListener('uruz:lang', onLang);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('uruz:lang', onLang);
    };
  }, [supabase, profileId, profileRole, pushPrefs]);

  const enqueueAndSync = useCallback(
    async (items: SyncQueueItem[]) => {
      if (!supabase || !session) return;
      if (!navigator.onLine || queueRef.current.length > 0) {
        // Сохраняем порядок операций: если очередь не пуста, новые изменения идут после неё
        setQueue((prev) => [...prev, ...items]);
        return;
      }
      const { remaining, rejected } = await runSyncQueue(items, (item) => runSyncItem(supabase, item));
      if (remaining.length > 0) setQueue((prev) => [...prev, ...remaining]);
      if (rejected.length > 0) {
        reportRejected(rejected);
        await refreshFromRemote(true); // вернуть данные к состоянию сервера
      }
    },
    [supabase, session, reportRejected, refreshFromRemote]
  );

  /** Личное уведомление сотруднику, которого только что назначили автором или оператором. */
  const notifyNewlyAssigned = useCallback(
    async (before: Shoot, after: Shoot) => {
      if (!supabase || !session || !navigator.onLine) return;
      if (after.status === 'draft' || after.status === 'cancelled') return;
      const added = (prevIds: string[], nextIds: string[]) => nextIds.filter((id) => !prevIds.includes(id));
      const roles = [
        ...added(before.host_ids, after.host_ids).map((pid) => ({ pid, role: 'автор' })),
        ...added(before.operator_ids ?? [], after.operator_ids ?? []).map((pid) => ({ pid, role: 'оператор' })),
      ];
      const when = after.date
        ? `${after.date.split('-').reverse().slice(0, 2).join('.')}${after.time_start ? ` в ${after.time_start}` : ''}`
        : 'дата уточняется';
      const rows: AppNotification[] = [];
      for (const { pid, role } of roles) {
        for (const prof of data.profiles.filter((p) => p.person_id === pid && p.id !== currentProfile?.id)) {
          rows.push({
            id: makeUuid(),
            user_id: prof.id,
            target_role: null,
            shoot_id: after.id,
            title: `Вас назначили: ${role}`,
            body: `«${after.topic}» · ${when}${after.address ? ` · ${after.address}` : ''}`,
            read_at: null,
            created_at: new Date().toISOString(),
          });
        }
      }
      if (rows.length > 0) await supabase.from('notifications').insert(rows);
    },
    [supabase, session, data.profiles, currentProfile]
  );

  const createShootFromDraft = useCallback(
    async (draft: ParsedShootDraft, opts: SaveDraftOptions = {}): Promise<Shoot> => {
      const nowIso = new Date().toISOString();
      const syncBatch: SyncQueueItem[] = [];
      let nextFormats = data.formats;
      let nextClients = data.clients;
      let nextPeople = data.people;
      let nextContacts = data.contacts;

      let formatId = draft.formatId;
      let checklistFromFormat: string[] = [];
      if (!formatId && draft.format.trim()) {
        const existingFmt = nextFormats.find(
          (f) => normalizeEntityKey(f.name) === normalizeEntityKey(draft.format)
        );
        if (existingFmt) {
          formatId = existingFmt.id;
          checklistFromFormat = existingFmt.default_checklist;
        } else {
          const newFmt: FormatEntity = {
            id: makeUuid(),
            name: draft.format.trim(),
            color: '#F97316',
            default_checklist: [],
          };
          nextFormats = [...nextFormats, newFmt];
          formatId = newFmt.id;
          syncBatch.push({ id: makeUuid(), op: 'upsert_format', payload: newFmt, createdAt: nowIso });
        }
      } else if (formatId) {
        checklistFromFormat = nextFormats.find((f) => f.id === formatId)?.default_checklist ?? [];
      }

      let clientId = opts.mergeClientId ?? draft.clientId;
      if (!clientId && draft.client.trim()) {
        const key = normalizeEntityKey(draft.client);
        const existingCli = nextClients.find((c) => c.normalized_name === key);
        if (existingCli) {
          clientId = existingCli.id;
        } else {
          const newCli: ClientEntity = {
            id: makeUuid(),
            name: draft.client.trim(),
            normalized_name: key,
            notes: '',
          };
          nextClients = [...nextClients, newCli];
          clientId = newCli.id;
          syncBatch.push({ id: makeUuid(), op: 'upsert_client', payload: newCli, createdAt: nowIso });
        }
      }

      const resolvedHostIds: string[] = [];
      for (const hName of draft.hosts) {
        const clean = hName.trim();
        if (!clean) continue;
        const key = normalizeEntityKey(clean);
        const existingPerson = nextPeople.find((p) => normalizeEntityKey(p.full_name) === key);
        if (existingPerson) {
          if (!resolvedHostIds.includes(existingPerson.id)) resolvedHostIds.push(existingPerson.id);
        } else {
          const newPerson: PersonEntity = {
            id: makeUuid(),
            full_name: clean,
            role_label: 'Автор',
            phone: '',
            is_host: true,
            is_operator: false,
          };
          nextPeople = [...nextPeople, newPerson];
          resolvedHostIds.push(newPerson.id);
          syncBatch.push({ id: makeUuid(), op: 'upsert_person', payload: newPerson, createdAt: nowIso });
        }
      }

      const resolvedOperatorIds: string[] = [];
      for (const oName of draft.operators ?? []) {
        const clean = oName.trim();
        if (!clean) continue;
        const key = normalizeEntityKey(clean);
        const existingPerson = nextPeople.find((p) => normalizeEntityKey(p.full_name) === key);
        if (existingPerson) {
          if (!resolvedOperatorIds.includes(existingPerson.id)) resolvedOperatorIds.push(existingPerson.id);
        } else {
          const newPerson: PersonEntity = {
            id: makeUuid(),
            full_name: clean,
            role_label: 'Оператор',
            phone: '',
            is_host: false,
            is_operator: true,
          };
          nextPeople = [...nextPeople, newPerson];
          resolvedOperatorIds.push(newPerson.id);
          syncBatch.push({ id: makeUuid(), op: 'upsert_person', payload: newPerson, createdAt: nowIso });
        }
      }

      let contactId = draft.contactId;
      const normPhone = normalizeTjPhone(draft.contactPhone);
      if (!contactId && (normPhone || draft.contactName.trim())) {
        const existingContact = normPhone
          ? nextContacts.find((c) => normalizeTjPhone(c.phone) === normPhone)
          : undefined;
        if (existingContact) {
          contactId = existingContact.id;
        } else {
          const newContact: ContactEntity = {
            id: makeUuid(),
            client_id: clientId,
            name: draft.contactName.trim() || 'Контакт',
            role: draft.contactRole.trim(),
            phone: normPhone,
          };
          nextContacts = [...nextContacts, newContact];
          contactId = newContact.id;
          syncBatch.push({ id: makeUuid(), op: 'upsert_contact', payload: newContact, createdAt: nowIso });
        }
      }

      const todayStr = getDushanbeParts().dateStr;
      const defaultStatus: ShootStatus = opts.asDraft
        ? 'draft'
        : opts.status ?? (draft.date === todayStr ? 'today' : 'confirmed');

      const newShoot: Shoot = {
        id: makeUuid(),
        format_id: formatId,
        client_id: clientId,
        topic: draft.topic.trim() || 'Без темы (черновик)',
        host_ids: resolvedHostIds,
        operator_ids: resolvedOperatorIds,
        language: (draft.language ?? '').trim(),
        crew: draft.crew,
        address: draft.address.trim(),
        landmark: draft.landmark.trim(),
        date: draft.date,
        time_start: draft.timeStart,
        time_end: draft.timeEnd,
        contact_id: contactId,
        status: defaultStatus,
        priority: opts.priority ?? 'normal',
        importance: opts.importance ?? 'normal',
        deadline_edit: null,
        checklist: checklistFromFormat.map((text, idx) => ({
          id: `chk-${Date.now()}-${idx}`,
          text,
          done: false,
        })),
        notes: draft.notes.trim(),
        attachments: opts.attachments ?? [],
        raw_text: draft.rawText,
        deleted_at: null,
        created_by: currentProfile?.id ?? null,
        updated_by: currentProfile?.id ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      const historyItem: ShootHistoryEntry = {
        id: makeUuid(),
        shoot_id: newShoot.id,
        changed_by: currentProfile?.id ?? null,
        changed_by_name: currentProfile?.full_name ?? 'Команда',
        action: opts.asDraft ? 'created_draft' : 'created',
        changes: { topic: newShoot.topic, status: newShoot.status, date: newShoot.date },
        created_at: nowIso,
      };

      syncBatch.push({ id: makeUuid(), op: 'upsert_shoot', payload: newShoot, createdAt: nowIso });
      syncBatch.push({ id: makeUuid(), op: 'add_history', payload: historyItem, createdAt: nowIso });

      setData((prev) => ({
        ...prev,
        formats: nextFormats,
        clients: nextClients,
        people: nextPeople,
        contacts: nextContacts,
        shoots: [...prev.shoots, newShoot],
        history: [historyItem, ...prev.history],
      }));

      triggerHaptic(12);
      await enqueueAndSync(syncBatch);

      if (newShoot.status !== 'draft') {
        await notifyNewlyAssigned({ ...newShoot, host_ids: [], operator_ids: [] }, newShoot);
      }

      if (opts.isAdOrder) {
        const notif: AppNotification = {
          id: makeUuid(),
          user_id: null,
          target_role: 'admin',
          shoot_id: newShoot.id,
          title: 'Новая заявка на съёмки',
          body: `${newShoot.topic}${newShoot.date ? ` · ${newShoot.date}` : ''}`,
          read_at: null,
          created_at: nowIso,
        };
        setNotifications((prev) => [notif, ...prev]);
        if (supabase && session && navigator.onLine) {
          await supabase.from('notifications').insert(notif);
        }
      }

      return newShoot;
    },
    [data.formats, data.clients, data.people, data.contacts, currentProfile, enqueueAndSync, supabase, session, notifyNewlyAssigned]
  );

  const pushAcceptanceNotification = useCallback(
    async (shoot: Shoot) => {
      const nowIso = new Date().toISOString();
      const notif: AppNotification = {
        id: makeUuid(),
        user_id: shoot.created_by ?? null,
        // Личное уведомление автору заявки; без автора — всем рекламным менеджерам
        target_role: shoot.created_by ? null : 'ad_manager',
        shoot_id: shoot.id,
        title: 'Заявка принята админом ✓',
        body: `«${shoot.topic}»${shoot.date ? ` (${shoot.date}${shoot.time_start ? ` в ${shoot.time_start}` : ''})` : ''} добавлена в расписание.`,
        read_at: null,
        created_at: nowIso,
      };
      // Своё же уведомление админу показывать не нужно — его увидит автор заявки
      if (supabase && session && navigator.onLine) {
        await supabase.from('notifications').insert(notif);
      } else if (!supabase) {
        setNotifications((prev) => [notif, ...prev]);
      }
    },
    [supabase, session]
  );

  const latestDataRef = useRef(data);
  latestDataRef.current = data;

  const notifyShootChanged = useCallback(
    async (before: Shoot, after: Shoot, reason?: string) => {
      const data = latestDataRef.current;
      if (!supabase || !session || !navigator.onLine) return;
      if (before.status === 'draft' || after.status === 'draft') return;
      const cancelled = after.status === 'cancelled' && before.status !== 'cancelled';
      const deleted = Boolean(after.deleted_at) && !before.deleted_at;
      const lines = cancelled || deleted ? [] : describeShootChanges(
        { ...after, _from: previousValues(before, after) } as unknown as Record<string, unknown>,
        data
      ).filter((l) => /^(Дата|Начало|Окончание|Адрес|Ориентир)/.test(l));
      if (!cancelled && !deleted && lines.length === 0) return;
      // Получают только те, кто был назначен и остался (новых известит «Вас назначили»)
      const keep = (prev: string[] = [], next: string[] = []) => prev.filter((id) => next.includes(id));
      const personIds = new Set([
        ...keep(before.host_ids, after.host_ids),
        ...keep(before.operator_ids, after.operator_ids),
      ]);
      if (cancelled || deleted) {
        for (const id of [...before.host_ids, ...(before.operator_ids ?? [])]) personIds.add(id);
      }
      const title = deleted
        ? 'Съёмка удалена'
        : cancelled
          ? 'Съёмка отменена'
          : after.status === 'postponed' && !after.date
            ? 'Съёмка перенесена, дата уточняется'
            : 'Изменение в съёмке';
      const body = [`«${after.topic}»`, ...lines, reason ? `Причина: ${reason}` : '']
        .filter(Boolean)
        .join(' · ');
      const rows: AppNotification[] = [];
      for (const pid of personIds) {
        for (const prof of data.profiles.filter((p) => p.person_id === pid && p.id !== currentProfile?.id)) {
          rows.push({
            id: makeUuid(),
            user_id: prof.id,
            target_role: null,
            shoot_id: after.id,
            title,
            body,
            read_at: null,
            created_at: new Date().toISOString(),
          });
        }
      }
      if (rows.length > 0) {
        try {
          await supabase.from('notifications').insert(rows);
        } catch {
          // уведомление — не критично, само изменение уже сохранено
        }
      }
    },
    [supabase, session, currentProfile]
  );

  const updateShoot = useCallback(
    async (shootId: string, patch: Partial<Shoot>, historyAction = 'updated', opts: UpdateShootOptions = {}) => {
      const nowIso = new Date().toISOString();
      let updatedShoot: Shoot | null = null;
      let previousShoot: Shoot | null = null;
      let wasDraftAccepted = false;
      const syncBatch: SyncQueueItem[] = [];

      setData((prev) => {
        const target = prev.shoots.find((s) => s.id === shootId);
        if (!target) return prev;
        previousShoot = target;
        if (
          target.status === 'draft' &&
          patch.status &&
          patch.status !== 'draft' &&
          patch.status !== 'cancelled'
        ) {
          wasDraftAccepted = true;
        }
        const fullPatch: Partial<Shoot> = {
          ...patch,
          updated_by: currentProfile?.id ?? target.updated_by ?? null,
          updated_at: nowIso,
        };
        updatedShoot = { ...target, ...fullPatch };
        const historyItem: ShootHistoryEntry = {
          id: makeUuid(),
          shoot_id: shootId,
          changed_by: currentProfile?.id ?? null,
          changed_by_name: currentProfile?.full_name ?? 'Команда',
          action: historyAction,
          changes: buildHistoryChanges(target, patch, opts.reason),
          created_at: nowIso,
        };
        syncBatch.push({
          id: makeUuid(),
          op: 'update_shoot',
          payload: { id: shootId, patch: fullPatch },
          createdAt: nowIso,
        });
        syncBatch.push({ id: makeUuid(), op: 'add_history', payload: historyItem, createdAt: nowIso });
        return {
          ...prev,
          shoots: prev.shoots.map((s) => (s.id === shootId ? updatedShoot! : s)),
          history: [historyItem, ...prev.history],
        };
      });

      triggerHaptic(8);
      if (syncBatch.length > 0) {
        await enqueueAndSync(syncBatch);
      }
      if (wasDraftAccepted && updatedShoot) {
        await pushAcceptanceNotification(updatedShoot);
      }
      if (updatedShoot && previousShoot && (patch.host_ids || patch.operator_ids || wasDraftAccepted)) {
        // При принятии заявки уведомляем всех уже назначенных
        const before: Shoot = wasDraftAccepted
          ? { ...(previousShoot as Shoot), host_ids: [], operator_ids: [] }
          : previousShoot;
        await notifyNewlyAssigned(before, updatedShoot);
      }
      if (updatedShoot && previousShoot && opts.notify !== false) {
        await notifyShootChanged(previousShoot, updatedShoot, opts.reason);
      }
    },
    [currentProfile, enqueueAndSync, pushAcceptanceNotification, notifyNewlyAssigned, notifyShootChanged]
  );

  const applyShootEdit = useCallback(
    async (shootId: string, plan: ShootEditPlan, opts: UpdateShootOptions & { historyAction?: string } = {}) => {
      const nowIso = new Date().toISOString();
      const batch: SyncQueueItem[] = [];
      if (plan.newFormat) batch.push({ id: makeUuid(), op: 'upsert_format', payload: plan.newFormat, createdAt: nowIso });
      if (plan.newClient) batch.push({ id: makeUuid(), op: 'upsert_client', payload: plan.newClient, createdAt: nowIso });
      if (plan.contactUpsert) {
        batch.push({ id: makeUuid(), op: 'upsert_contact', payload: plan.contactUpsert, createdAt: nowIso });
      }
      if (batch.length > 0) {
        setData((prev) => {
          const upsert = <T extends { id: string }>(list: T[], item: T | null): T[] =>
            !item ? list : list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
          return {
            ...prev,
            formats: upsert(prev.formats, plan.newFormat),
            clients: upsert(prev.clients, plan.newClient),
            contacts: upsert(prev.contacts, plan.contactUpsert),
          };
        });
        // Справочники уходят в очередь раньше съёмки — у неё уже будут валидные ссылки
        await enqueueAndSync(batch);
      }
      if (plan.changedFields.length > 0) {
        await updateShoot(shootId, plan.patch, opts.historyAction ?? 'edited', opts);
      }
    },
    [enqueueAndSync, updateShoot]
  );

  const acceptShootOrder = useCallback(
    async (shootId: string) => {
      const target = data.shoots.find((s) => s.id === shootId);
      if (!target) return;
      const todayStr = getDushanbeParts().dateStr;
      const nextStatus: ShootStatus = target.date === todayStr ? 'today' : 'confirmed';
      await updateShoot(shootId, { status: nextStatus }, 'accepted');
    },
    [data.shoots, updateShoot]
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_at: nowIso } : n))
      );
      if (supabase && session && navigator.onLine) {
        await supabase.from('notifications').update({ read_at: nowIso }).eq('id', id);
      }
    },
    [supabase, session]
  );

  const duplicateShoot = useCallback(
    async (shoot: Shoot): Promise<Shoot> => {
      const nowIso = new Date().toISOString();
      const copy: Shoot = {
        ...shoot,
        id: makeUuid(),
        topic: `${shoot.topic} (копия)`,
        status: 'draft',
        ...(shoot.acknowledgements ? { acknowledgements: {} } : {}),
        checklist: shoot.checklist.map((item, idx) => ({ ...item, id: `chk-${Date.now()}-${idx}`, done: false })),
        created_by: currentProfile?.id ?? null,
        updated_by: currentProfile?.id ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const historyItem: ShootHistoryEntry = {
        id: makeUuid(),
        shoot_id: copy.id,
        changed_by: currentProfile?.id ?? null,
        changed_by_name: currentProfile?.full_name ?? 'Команда',
        action: 'duplicated',
        changes: { from: shoot.id },
        created_at: nowIso,
      };

      setData((prev) => ({
        ...prev,
        shoots: [...prev.shoots, copy],
        history: [historyItem, ...prev.history],
      }));
      triggerHaptic(10);
      await enqueueAndSync([
        { id: makeUuid(), op: 'upsert_shoot', payload: copy, createdAt: nowIso },
        { id: makeUuid(), op: 'add_history', payload: historyItem, createdAt: nowIso },
      ]);
      return copy;
    },
    [currentProfile, enqueueAndSync]
  );

  const deleteShoot = useCallback(
    async (shootId: string) => {
      const nowIso = new Date().toISOString();
      await updateShoot(shootId, { deleted_at: nowIso }, 'deleted');
    },
    [updateShoot]
  );

  const restoreShoot = useCallback(
    async (shootId: string) => {
      await updateShoot(shootId, { deleted_at: null }, 'restored');
    },
    [updateShoot]
  );

  const purgeShoot = useCallback(
    async (shootId: string) => {
      setData((prev) => ({
        ...prev,
        shoots: prev.shoots.filter((s) => s.id !== shootId),
      }));
      if (supabase && session) {
        const { error } = await supabase.from('shoots').delete().eq('id', shootId);
        if (error) {
          setSyncError(describeSyncError(error));
          await refreshFromRemote();
        }
      }
      triggerHaptic(8);
    },
    [supabase, session, refreshFromRemote]
  );

  const importWorkspaceBackup = useCallback(
    async (payload: WorkspaceBackupPayload) => {
      const nowIso = new Date().toISOString();
      const mergeById = <T extends { id: string }>(existing: T[], incoming: T[]): T[] => {
        const map = new Map<string, T>();
        for (const item of existing) map.set(item.id, item);
        for (const item of incoming) map.set(item.id, item);
        return Array.from(map.values());
      };

      const syncBatch: SyncQueueItem[] = [
        ...payload.formats.map((x) => ({ id: makeUuid(), op: 'upsert_format' as const, payload: x, createdAt: nowIso })),
        ...payload.clients.map((x) => ({ id: makeUuid(), op: 'upsert_client' as const, payload: x, createdAt: nowIso })),
        ...payload.people.map((x) => ({ id: makeUuid(), op: 'upsert_person' as const, payload: x, createdAt: nowIso })),
        ...payload.contacts.map((x) => ({ id: makeUuid(), op: 'upsert_contact' as const, payload: x, createdAt: nowIso })),
        ...payload.shoots.map((x) => ({ id: makeUuid(), op: 'upsert_shoot' as const, payload: x, createdAt: nowIso })),
      ];

      setData((prev) => ({
        ...prev,
        formats: mergeById(prev.formats, payload.formats),
        clients: mergeById(prev.clients, payload.clients),
        people: mergeById(prev.people, payload.people),
        contacts: mergeById(prev.contacts, payload.contacts),
        shoots: mergeById(prev.shoots, payload.shoots),
        history: mergeById(prev.history, payload.history),
      }));

      await enqueueAndSync(syncBatch);
      triggerHaptic(14);
    },
    [enqueueAndSync]
  );

  // Stage 2: Dictionary CRUD & Duplicate Merge
  const upsertFormat = useCallback(
    async (fmt: Partial<FormatEntity> & { name: string }): Promise<FormatEntity> => {
      const nowIso = new Date().toISOString();
      const item: FormatEntity = {
        id: fmt.id || makeUuid(),
        name: fmt.name.trim(),
        color: fmt.color || '#F97316',
        default_checklist: fmt.default_checklist ?? [],
      };
      setData((prev) => {
        const exists = prev.formats.some((f) => f.id === item.id);
        return {
          ...prev,
          formats: exists
            ? prev.formats.map((f) => (f.id === item.id ? item : f))
            : [...prev.formats, item],
        };
      });
      await enqueueAndSync([{ id: makeUuid(), op: 'upsert_format', payload: item, createdAt: nowIso }]);
      return item;
    },
    [enqueueAndSync]
  );

  const upsertClient = useCallback(
    async (cli: Partial<ClientEntity> & { name: string }): Promise<ClientEntity> => {
      const nowIso = new Date().toISOString();
      const item: ClientEntity = {
        id: cli.id || makeUuid(),
        name: cli.name.trim(),
        normalized_name: normalizeEntityKey(cli.name),
        notes: cli.notes ?? '',
      };
      setData((prev) => {
        const exists = prev.clients.some((c) => c.id === item.id);
        return {
          ...prev,
          clients: exists
            ? prev.clients.map((c) => (c.id === item.id ? item : c))
            : [...prev.clients, item],
        };
      });
      await enqueueAndSync([{ id: makeUuid(), op: 'upsert_client', payload: item, createdAt: nowIso }]);
      return item;
    },
    [enqueueAndSync]
  );

  const mergeClients = useCallback(
    async (sourceId: string, targetId: string) => {
      if (sourceId === targetId) return;
      const nowIso = new Date().toISOString();
      const syncBatch: SyncQueueItem[] = [];

      setData((prev) => {
        const nextShoots = prev.shoots.map((s) => {
          if (s.client_id !== sourceId) return s;
          const updated = { ...s, client_id: targetId, updated_at: nowIso };
          syncBatch.push({ id: makeUuid(), op: 'upsert_shoot', payload: updated, createdAt: nowIso });
          return updated;
        });
        const nextContacts = prev.contacts.map((c) => {
          if (c.client_id !== sourceId) return c;
          const updated = { ...c, client_id: targetId };
          syncBatch.push({ id: makeUuid(), op: 'upsert_contact', payload: updated, createdAt: nowIso });
          return updated;
        });
        return {
          ...prev,
          shoots: nextShoots,
          contacts: nextContacts,
          clients: prev.clients.filter((c) => c.id !== sourceId),
        };
      });

      await enqueueAndSync(syncBatch);
      if (supabase && session && navigator.onLine) {
        await supabase.from('clients').delete().eq('id', sourceId);
      }
      triggerHaptic(12);
    },
    [enqueueAndSync, supabase, session]
  );

  const upsertPerson = useCallback(
    async (person: Partial<PersonEntity> & { full_name: string }): Promise<PersonEntity> => {
      const nowIso = new Date().toISOString();
      const item: PersonEntity = {
        id: person.id || makeUuid(),
        full_name: person.full_name.trim(),
        role_label: person.role_label?.trim() || 'Автор',
        phone: normalizeTjPhone(person.phone ?? ''),
        is_host: person.is_host ?? true,
        is_operator: person.is_operator ?? false,
        // Поле фото отправляем, только если его задали (до миграции 008 колонки может не быть)
        ...(person.photo_path !== undefined ? { photo_path: person.photo_path } : {}),
      };
      setData((prev) => {
        const exists = prev.people.some((p) => p.id === item.id);
        return {
          ...prev,
          people: exists
            ? prev.people.map((p) => (p.id === item.id ? item : p))
            : [...prev.people, item],
        };
      });
      await enqueueAndSync([{ id: makeUuid(), op: 'upsert_person', payload: item, createdAt: nowIso }]);
      return item;
    },
    [enqueueAndSync]
  );

  const mergePeople = useCallback(
    async (sourceId: string, targetId: string) => {
      if (sourceId === targetId) return;
      const nowIso = new Date().toISOString();
      const targetPerson = data.people.find((p) => p.id === targetId);
      const syncBatch: SyncQueueItem[] = [];

      setData((prev) => {
        const nextShoots = prev.shoots.map((s) => {
          const hasHost = s.host_ids.includes(sourceId);
          const hasOperator = (s.operator_ids ?? []).includes(sourceId);
          const hasCrew = s.crew.some((c) => c.person_id === sourceId);
          if (!hasHost && !hasOperator && !hasCrew) return s;

          const host_ids = hasHost
            ? Array.from(new Set(s.host_ids.map((id) => (id === sourceId ? targetId : id))))
            : s.host_ids;
          const operator_ids = hasOperator
            ? Array.from(new Set((s.operator_ids ?? []).map((id) => (id === sourceId ? targetId : id))))
            : (s.operator_ids ?? []);
          const crew = hasCrew
            ? s.crew.map((c) =>
                c.person_id === sourceId
                  ? { ...c, person_id: targetId, name: targetPerson?.full_name || c.name }
                  : c
              )
            : s.crew;
          const updated = { ...s, host_ids, operator_ids, crew, updated_at: nowIso };
          syncBatch.push({ id: makeUuid(), op: 'upsert_shoot', payload: updated, createdAt: nowIso });
          return updated;
        });

        return {
          ...prev,
          shoots: nextShoots,
          people: prev.people.filter((p) => p.id !== sourceId),
        };
      });

      await enqueueAndSync(syncBatch);
      if (supabase && session && navigator.onLine) {
        await supabase.from('people').delete().eq('id', sourceId);
      }
      triggerHaptic(12);
    },
    [data.people, enqueueAndSync, supabase, session]
  );

  const deletePerson = useCallback(
    async (personId: string) => {
      const person = data.people.find((p) => p.id === personId);
      if (!person) return;
      const usedInShoots = data.shoots.some(
        (s) =>
          s.host_ids.includes(personId) ||
          (s.operator_ids ?? []).includes(personId) ||
          s.crew.some((c) => c.person_id === personId)
      );
      if (usedInShoots) throw new Error('У человека есть съёмки — объедините его с другим в «Справочниках».');
      if (data.profiles.some((p) => p.person_id === personId)) {
        throw new Error('К этому имени привязан аккаунт — сначала отвяжите его в «Команде».');
      }
      if (supabase && session) {
        const { error } = await supabase.from('people').delete().eq('id', personId);
        if (error) throw new Error(error.message);
      }
      setData((prev) => ({ ...prev, people: prev.people.filter((p) => p.id !== personId) }));
      if (person.photo_path && !person.photo_path.startsWith('data:')) {
        await deletePersonPhoto(person.photo_path).catch(() => undefined);
      }
      triggerHaptic(12);
    },
    [data.people, data.shoots, data.profiles, supabase, session]
  );

  const upsertContact = useCallback(
    async (contact: Partial<ContactEntity> & { name: string }): Promise<ContactEntity> => {
      const nowIso = new Date().toISOString();
      const item: ContactEntity = {
        id: contact.id || makeUuid(),
        client_id: contact.client_id ?? null,
        name: contact.name.trim(),
        role: contact.role?.trim() ?? '',
        phone: normalizeTjPhone(contact.phone ?? ''),
      };
      setData((prev) => {
        const exists = prev.contacts.some((c) => c.id === item.id);
        return {
          ...prev,
          contacts: exists
            ? prev.contacts.map((c) => (c.id === item.id ? item : c))
            : [...prev.contacts, item],
        };
      });
      await enqueueAndSync([{ id: makeUuid(), op: 'upsert_contact', payload: item, createdAt: nowIso }]);
      return item;
    },
    [enqueueAndSync]
  );

  const applyFormatChecklistToShoot = useCallback(
    async (shootId: string, formatId: string) => {
      const fmt = data.formats.find((f) => f.id === formatId);
      const shoot = data.shoots.find((s) => s.id === shootId);
      if (!fmt || !shoot || fmt.default_checklist.length === 0) return;

      const existingLower = new Set(shoot.checklist.map((c) => c.text.trim().toLowerCase()));
      const additions = fmt.default_checklist
        .filter((t) => !existingLower.has(t.trim().toLowerCase()))
        .map((text, idx) => ({ id: `chk-${Date.now()}-${idx}`, text, done: false }));
      if (additions.length === 0) return;

      await updateShoot(
        shootId,
        { checklist: [...shoot.checklist, ...additions] },
        'checklist_updated'
      );
    },
    [data.formats, data.shoots, updateShoot]
  );

  const setConflictThresholdMinutes = useCallback(
    async (minutes: number) => {
      const clamped = Math.max(0, Math.min(240, Math.round(minutes)));
      setConflictThresholdState(clamped);
      try {
        localStorage.setItem(CONFLICT_THRESHOLD_KEY, String(clamped));
      } catch {
        // ignore
      }
      if (supabase && session && navigator.onLine) {
        await supabase
          .from('app_settings')
          .upsert({ key: 'conflict_threshold_minutes', value: clamped });
      }
    },
    [supabase, session]
  );

  const saveFilterView = useCallback(
    async (name: string, filters: ShootFilter) => {
      const view: SavedView = { id: makeUuid(), name: name.trim(), filters };
      setSavedViews((prev) => [...prev, view]);
      if (supabase && session && navigator.onLine) {
        await supabase.from('saved_views').insert({
          id: view.id,
          user_id: session.user.id,
          name: view.name,
          filters: view.filters,
        });
      }
    },
    [supabase, session]
  );

  const deleteFilterView = useCallback(
    async (id: string) => {
      setSavedViews((prev) => prev.filter((v) => v.id !== id));
      if (supabase && session && navigator.onLine) {
        await supabase.from('saved_views').delete().eq('id', id);
      }
    },
    [supabase, session]
  );

  const resetDemoData = useCallback(() => {
    const fresh = createSeedData();
    setData(fresh);
    setQueue([]);
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      if (!supabase) return { error: 'Supabase не настроен' };
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      return { error: error ? error.message : null };
    },
    [supabase]
  );

  const signInWithMagicLink = useCallback(
    async (email: string) => {
      if (!supabase) return { error: 'Supabase не настроен' };
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: false,
          emailRedirectTo: window.location.origin + import.meta.env.BASE_URL,
        },
      });
      return { error: error ? error.message : null };
    },
    [supabase]
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await removePushSubscription(); // чужие уведомления не должны приходить следующему пользователю
    await supabase.auth.signOut();
    setSession(null);
    // Не оставляем расписание и контакты на устройстве для следующего пользователя
    clearCachedData();
    setQueue([]);
    setData(createEmptyData());
    setNotifications([]);
    try {
      localStorage.removeItem('anjom_notifications_v1');
    } catch {
      // ignore
    }
  }, [supabase]);

  const updateMemberProfile = useCallback(
    async (profileId: string, patch: { role?: Profile['role']; person_id?: string | null }) => {
      setData((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === profileId ? { ...p, ...patch } : p)),
      }));
      if (supabase && session) {
        const { error } = await supabase.from('profiles').update(patch).eq('id', profileId);
        if (error) {
          setSyncError(describeSyncError(error));
        }
        await refreshFromRemote();
      }
    },
    [supabase, session, refreshFromRemote]
  );

  const updateMemberRole = useCallback(
    async (profileId: string, role: Profile['role']) => {
      await updateMemberProfile(profileId, { role });
    },
    [updateMemberProfile]
  );

  const acknowledgeShoot = useCallback(
    async (shootId: string) => {
      const pid = currentProfile?.person_id;
      const shoot = data.shoots.find((x) => x.id === shootId);
      if (!pid || !shoot || shoot.acknowledgements?.[pid]) return;
      await updateShoot(
        shootId,
        { acknowledgements: { ...(shoot.acknowledgements ?? {}), [pid]: new Date().toISOString() } },
        'acknowledged'
      );
    },
    [currentProfile, data.shoots, updateShoot]
  );

  const canEditShoots =
    isDemoMode ||
    currentProfile?.role === 'admin' ||
    currentProfile?.role === 'manager' ||
    currentProfile?.role === 'ad_manager';
  const canManageTeam = isDemoMode || currentProfile?.role === 'admin';
  // Рекламный менеджер правит только свои заявки (так же решает и база — RLS shoots_update_team)
  const canEditShoot = useCallback(
    (shoot: Shoot) =>
      canEditShoots &&
      (isDemoMode || currentProfile?.role !== 'ad_manager' || shoot.created_by === currentProfile?.id),
    [canEditShoots, isDemoMode, currentProfile]
  );

  const baseRoleMode: InterfaceViewMode = (() => {
    if (isDemoMode) return 'admin';
    const role = currentProfile?.role;
    if (role === 'admin' || role === 'manager') return 'admin';
    if (role === 'ad_manager') return 'ad_manager';
    if (role === 'operator') return 'operator';
    if (role === 'author') return 'author';
    // Старая общая роль 'member': интерфейс по карточке сотрудника, к которой привязан аккаунт
    const person = data.people.find((p) => p.id === currentProfile?.person_id);
    if (person && person.is_host && !person.is_operator) return 'author';
    return 'operator';
  })();

  const activeViewMode: InterfaceViewMode =
    canManageTeam && viewOverride ? viewOverride : baseRoleMode;

  const sortedData = useMemo<CachedWorkspaceData>(() => {
    const shoots = [...data.shoots]
      .filter((s) => !s.deleted_at)
      .sort((a, b) => {
        if (!a.date && !b.date) return 0;
        if (!a.date) return 1;
        if (!b.date) return -1;
        const ta = dushanbeToEpochMs(a.date, a.time_start || '09:00');
        const tb = dushanbeToEpochMs(b.date, b.time_start || '09:00');
        return ta - tb;
      });
    return { ...data, shoots };
  }, [data]);

  const trashedShoots = useMemo(() => {
    const thirtyDaysMs = 30 * 86_400_000;
    const nowMs = now.getTime();
    return data.shoots
      .filter((s) => {
        if (!s.deleted_at) return false;
        const delMs = Date.parse(s.deleted_at);
        return Number.isNaN(delMs) ? true : nowMs - delMs <= thirtyDaysMs;
      })
      .sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''));
  }, [data.shoots, now]);

  const conflictsByShoot = useMemo(
    () => detectAllConflicts(sortedData.shoots, sortedData.people, conflictThresholdMinutes),
    [sortedData.shoots, sortedData.people, conflictThresholdMinutes]
  );

  const value: AppContextValue = {
    data: sortedData,
    session,
    currentProfile,
    isDemoMode,
    isOnline,
    pendingSyncCount: queue.length,
    isSyncing,
    authLoading,
    theme,
    mapProvider,
    now,
    conflictsByShoot,
    conflictThresholdMinutes,
    pushPrefs,
    savedViews,
    setTheme,
    setMapProvider,
    setConflictThresholdMinutes,
    setPushPrefs,
    saveFilterView,
    deleteFilterView,
    signInWithPassword,
    signInWithMagicLink,
    signOut,
    refreshFromRemote,
    createShootFromDraft,
    updateShoot,
    applyShootEdit,
    canEditShoot,
    duplicateShoot,
    deleteShoot,
    upsertFormat,
    upsertClient,
    mergeClients,
    upsertPerson,
    mergePeople,
    deletePerson,
    upsertContact,
    applyFormatChecklistToShoot,
    trashedShoots,
    restoreShoot,
    purgeShoot,
    importWorkspaceBackup,
    resetDemoData,
    canEditShoots,
    acknowledgeShoot,
    canManageTeam,
    activeViewMode,
    viewOverride,
    setViewOverride,
    notifications,
    markNotificationRead,
    acceptShootOrder,
    updateMemberRole,
    updateMemberProfile,
    syncError,
    clearSyncError: () => setSyncError(null),
    isPendingApproval: !isDemoMode && currentProfile?.role === 'pending',
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
