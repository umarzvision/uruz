export type UserRole = 'admin' | 'ad_manager' | 'manager' | 'operator' | 'author' | 'member' | 'pending';
/** Роли съёмочной группы (видят расписание, меняют статус/чек-лист/примечания своих съёмок). 'member' — старая общая роль. */
export const CREW_ROLES: UserRole[] = ['operator', 'author', 'member'];
export type InterfaceViewMode = 'admin' | 'operator' | 'author' | 'ad_manager';

export type ShootStatus =
  | 'draft'
  | 'confirmed'
  | 'today'
  | 'shot'
  | 'editing'
  | 'delivered'
  | 'cancelled'
  | 'postponed';

export type ShootPriority = 'high' | 'normal' | 'low';
export type ShootImportance = 'normal' | 'important' | 'vip';

export interface StatusMeta {
  id: ShootStatus;
  label: string;
  color: string;
  shortLabel: string;
}

export const SHOOT_STATUSES: StatusMeta[] = [
  { id: 'draft', label: 'Черновик', shortLabel: 'Черновик', color: '#94A3B8' },
  { id: 'confirmed', label: 'Подтверждена', shortLabel: 'Подтв.', color: '#3B82F6' },
  { id: 'today', label: 'Сегодня / В пути', shortLabel: 'В пути', color: '#F97316' },
  { id: 'shot', label: 'Отснято', shortLabel: 'Отснято', color: '#8B5CF6' },
  { id: 'editing', label: 'В монтаже', shortLabel: 'Монтаж', color: '#EAB308' },
  { id: 'delivered', label: 'Сдано', shortLabel: 'Сдано', color: '#22C55E' },
  { id: 'cancelled', label: 'Отменена', shortLabel: 'Отмена', color: '#EF4444' },
  { id: 'postponed', label: 'Перенесена', shortLabel: 'Перенос', color: '#64748B' },
];

export const PRIORITY_META: Record<ShootPriority, { label: string; color: string }> = {
  high: { label: 'Высокий', color: '#EF4444' },
  normal: { label: 'Обычный', color: '#94A3B8' },
  low: { label: 'Низкий', color: '#3B82F6' },
};

export const IMPORTANCE_META: Record<ShootImportance, { label: string; color: string; star: boolean }> = {
  normal: { label: 'Обычная', color: '#94A3B8', star: false },
  important: { label: 'Важная', color: '#F97316', star: false },
  vip: { label: 'Ключевой заказчик', color: '#EAB308', star: true },
};

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  person_id?: string | null;
}

export interface FormatEntity {
  id: string;
  name: string;
  color: string;
  default_checklist: string[];
}

export interface ClientEntity {
  id: string;
  name: string;
  normalized_name: string;
  notes: string;
}

export interface PersonEntity {
  id: string;
  full_name: string;
  role_label: string;
  phone: string;
  is_host: boolean; // Автор
  is_operator?: boolean; // Оператор
  /** Фото: путь в бакете avatars (или data:-ссылка в демо-режиме). Пусто — показываются инициалы. */
  photo_path?: string;
}

export interface ContactEntity {
  id: string;
  client_id: string | null;
  name: string;
  role: string;
  phone: string;
}

export interface CrewMember {
  person_id?: string | null;
  name: string;
  role: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface AttachmentLink {
  /** Имя файла для показа (оригинальное) */
  label: string;
  /** Прямая ссылка (внешняя ссылка или data: в демо-режиме) */
  url?: string;
  /** Путь в Supabase Storage (бакет attachments) */
  path?: string;
  id?: string;
  size?: number;
  type?: string;
  uploaded_at?: string;
  uploaded_by?: string | null;
}

export interface ShootHistoryEntry {
  id: string;
  shoot_id: string;
  changed_by?: string | null;
  changed_by_name: string;
  action: string;
  changes: Record<string, unknown>;
  created_at: string;
}

export interface Shoot {
  id: string;
  format_id: string | null;
  client_id: string | null;
  topic: string;
  host_ids: string[]; // Авторы
  operator_ids: string[]; // Операторы
  language: string; // Язык съёмки (Таджикский, Русский...)
  crew: CrewMember[];
  address: string;
  landmark: string;
  geo?: { lat: number; lng: number } | null;
  date: string | null; // YYYY-MM-DD in Asia/Dushanbe
  time_start: string; // HH:MM
  time_end: string; // HH:MM or ''
  contact_id: string | null;
  status: ShootStatus;
  priority: ShootPriority;
  importance: ShootImportance;
  deadline_edit: string | null;
  checklist: ChecklistItem[];
  notes: string;
  attachments: AttachmentLink[];
  /** Кто из съёмочной группы подтвердил, что получил и прочитал задание: person_id → время */
  acknowledgements?: Record<string, string>;
  raw_text: string;
  deleted_at?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParsedShootDraft {
  format: string;
  formatId: string | null;
  client: string;
  clientId: string | null;
  clientMatchSuggestion?: { id: string; name: string } | null;
  topic: string;
  hosts: string[]; // Авторы
  hostIds: string[];
  operators: string[]; // Операторы
  operatorIds: string[];
  language: string;
  crew: CrewMember[];
  address: string;
  landmark: string;
  date: string | null; // YYYY-MM-DD
  timeStart: string; // HH:MM
  timeEnd: string; // HH:MM
  contactPhone: string; // +992 XX XXX XXXX
  contactName: string;
  contactRole: string;
  contactId: string | null;
  notes: string;
  rawText: string;
  dubiousFields: string[];
  warnings: string[];
  usedFallback?: boolean;
}

export type MapProvider = '2gis' | 'yandex' | 'google';
export type ThemeMode = 'auto' | 'light' | 'dark';

export interface ShootFilter {
  query?: string;
  status?: ShootStatus | 'all';
  priority?: ShootPriority | 'all';
  importance?: ShootImportance | 'all';
  formatId?: string | 'all';
  clientId?: string | 'all';
  personId?: string | 'all';
  period?: 'all' | 'today' | 'week' | 'month' | 'past';
  onlyMine?: boolean;
  onlyConflicts?: boolean;
}

export interface SavedView {
  id: string;
  name: string;
  filters: ShootFilter;
}

export interface ShootConflict {
  shootAId: string;
  shootBId: string;
  otherShoot: Shoot;
  personId: string;
  personName: string;
  kind: 'overlap' | 'tight_travel';
  gapMinutes: number;
}

export interface PushPreferences {
  enabled: boolean;
  offsets: number[]; // minutes before shoot: 1440 (1d), 120 (2h), 30 (30m)
  onlyMyShoots: boolean;
}

export interface AppNotification {
  id: string;
  user_id: string | null;
  target_role: UserRole | null;
  shoot_id: string | null;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

