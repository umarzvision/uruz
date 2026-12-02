import type {
  ClientEntity,
  ContactEntity,
  FormatEntity,
  PersonEntity,
  Profile,
  Shoot,
  ShootHistoryEntry,
} from '../types/domain';
import { addDaysToDateStr, getDushanbeParts } from './time';

const DATA_KEY = 'anjom_cached_state_v1';
const QUEUE_KEY = 'anjom_sync_queue_v1';

export interface CachedWorkspaceData {
  formats: FormatEntity[];
  clients: ClientEntity[];
  people: PersonEntity[];
  contacts: ContactEntity[];
  shoots: Shoot[];
  history: ShootHistoryEntry[];
  profiles: Profile[];
  lastSyncedAt: string | null;
}

export type SyncQueueItem =
  | { id: string; op: 'upsert_format'; payload: FormatEntity; createdAt: string }
  | { id: string; op: 'upsert_client'; payload: ClientEntity; createdAt: string }
  | { id: string; op: 'upsert_person'; payload: PersonEntity; createdAt: string }
  | { id: string; op: 'upsert_contact'; payload: ContactEntity; createdAt: string }
  | { id: string; op: 'upsert_shoot'; payload: Shoot; createdAt: string }
  | { id: string; op: 'update_shoot'; payload: { id: string; patch: Partial<Shoot> }; createdAt: string }
  | { id: string; op: 'add_history'; payload: ShootHistoryEntry; createdAt: string };

export function normalizeEntityKey(text: string): string {
  const cyrToLat: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
    и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ғ: 'gh', ӣ: 'i', қ: 'q', ӯ: 'u', ҳ: 'h', ҷ: 'j',
  };
  return text
    .toLowerCase()
    .trim()
    .replace(/[«»"'`\-–—_.,!?:;()]/g, '')
    .split('')
    .map((ch) => cyrToLat[ch] ?? ch)
    .join('')
    .replace(/\s+/g, '')
    .replace(/y/g, 'i')
    .replace(/mobile/g, 'mobil')
    .replace(/mobail/g, 'mobil');
}

export function createSeedData(): CachedWorkspaceData {
  const today = getDushanbeParts().dateStr;
  const tomorrow = addDaysToDateStr(today, 1);
  const inThreeDays = addDaysToDateStr(today, 3);
  const nowIso = new Date().toISOString();

  const formats: FormatEntity[] = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      name: 'Дежурный по городу',
      color: '#F97316',
      default_checklist: ['Петлички и рекордер', 'Стендап-план', 'Сценарий / вопросы', 'Запасные батарейки'],
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      name: 'Рекламный ролик',
      color: '#EAB308',
      default_checklist: ['Сценарий и раскадровка', 'Реквизит', 'Свет и стабилизатор', 'Согласование с заказчиком'],
    },
    {
      id: '11111111-1111-4111-8111-111111111103',
      name: 'Интервью',
      color: '#3B82F6',
      default_checklist: ['Две камеры', 'Петлички + пушка', 'Фон и свет', 'Список вопросов'],
    },
    {
      id: '11111111-1111-4111-8111-111111111104',
      name: 'Репортаж',
      color: '#8B5CF6',
      default_checklist: ['Широкий и телеобъектив', 'Накамерный свет', 'Аккредитация / контакты'],
    },
  ];

  const clients: ClientEntity[] = [
    {
      id: '22222222-2222-4222-8222-222222222201',
      name: 'ЗетМобайл',
      normalized_name: normalizeEntityKey('ЗетМобайл'),
      notes: 'Ключевой телеком-партнёр',
    },
    {
      id: '22222222-2222-4222-8222-222222222202',
      name: 'Алиф Банк',
      normalized_name: normalizeEntityKey('Алиф Банк'),
      notes: '',
    },
  ];

  const people: PersonEntity[] = [
    {
      id: '33333333-3333-4333-8333-333333333301',
      full_name: 'Субхон Джалилов',
      role_label: 'Автор',
      phone: '+992 90 100 2020',
      is_host: true,
      is_operator: false,
    },
    {
      id: '33333333-3333-4333-8333-333333333302',
      full_name: 'Фарход Каримов',
      role_label: 'Оператор',
      phone: '+992 93 555 1122',
      is_host: false,
      is_operator: true,
    },
    {
      id: '33333333-3333-4333-8333-333333333303',
      full_name: 'Мадина Саидова',
      role_label: 'Автор',
      phone: '+992 98 777 3344',
      is_host: true,
      is_operator: false,
    },
  ];

  const contacts: ContactEntity[] = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      client_id: clients[0].id,
      name: 'Азиза',
      role: 'PR-менеджер',
      phone: '+992 44 444 8888',
    },
    {
      id: '44444444-4444-4444-8444-444444444402',
      client_id: clients[1].id,
      name: 'Тимур',
      role: 'Маркетолог',
      phone: '+992 91 800 5050',
    },
  ];

  const shoots: Shoot[] = [
    {
      id: '55555555-5555-4555-8555-555555555501',
      format_id: formats[0].id,
      client_id: clients[0].id,
      topic: 'Акция Чархи икбол',
      host_ids: [people[0].id],
      operator_ids: [people[1].id],
      language: 'Таджикский',
      crew: [],
      address: 'Айни, 50/2, БЦ Созидание',
      landmark: 'Скорая',
      date: today,
      time_start: '21:30',
      time_end: '',
      contact_id: contacts[0].id,
      status: 'confirmed',
      priority: 'high',
      importance: 'vip',
      deadline_edit: tomorrow,
      checklist: formats[0].default_checklist.map((text, idx) => ({
        id: `chk-1-${idx}`,
        text,
        done: idx === 0,
      })),
      notes: 'Встреча у центрального входа БЦ за 15 минут до начала.',
      attachments: [],
      raw_text:
        'Формат: Дежурный по городу\nЗаказчик: ЗетМобайл\nТема: Акция Чархи икбол\nАвтор: Субхон Джалилов\nОператор: Фарход Каримов\nАдрес: Айни, 50/2, БЦ Созидание (ориентир Скорая)\nДата: 1.12\nВремя: 14:30\nКонтакт: 444448888 - Азиза пиар Менеджер',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: '55555555-5555-4555-8555-555555555502',
      format_id: formats[1].id,
      client_id: clients[1].id,
      topic: 'Кэшбэк в супермаркетах',
      host_ids: [people[2].id],
      operator_ids: [people[1].id],
      language: 'Русский / Таджикский',
      crew: [],
      address: 'Рудаки, 89, ТЦ Пайкар',
      landmark: 'ЦУМ',
      date: tomorrow,
      time_start: '11:00',
      time_end: '13:30',
      contact_id: contacts[1].id,
      status: 'confirmed',
      priority: 'normal',
      importance: 'important',
      deadline_edit: inThreeDays,
      checklist: formats[1].default_checklist.map((text, idx) => ({
        id: `chk-2-${idx}`,
        text,
        done: false,
      })),
      notes: 'Согласовано с администрацией зала.',
      attachments: [],
      raw_text: '',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: '55555555-5555-4555-8555-555555555503',
      format_id: formats[2].id,
      client_id: clients[0].id,
      topic: 'Итоги года с директором',
      host_ids: [people[0].id],
      operator_ids: [],
      language: 'Русский',
      crew: [],
      address: 'Бохтар, 37/1, офис ЗетМобайл',
      landmark: 'Театр Оперы и балета',
      date: inThreeDays,
      time_start: '15:00',
      time_end: '17:00',
      contact_id: contacts[0].id,
      status: 'draft',
      priority: 'normal',
      importance: 'vip',
      deadline_edit: null,
      checklist: formats[2].default_checklist.map((text, idx) => ({
        id: `chk-3-${idx}`,
        text,
        done: false,
      })),
      notes: '',
      attachments: [],
      raw_text: '',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const history: ShootHistoryEntry[] = [
    {
      id: '66666666-6666-4666-8666-666666666601',
      shoot_id: shoots[0].id,
      changed_by_name: 'Демо-менеджер',
      action: 'created',
      changes: { note: 'Создано из демо-набора данных' },
      created_at: nowIso,
    },
  ];

  return {
    formats,
    clients,
    people,
    contacts,
    shoots,
    history,
    profiles: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        email: 'demo@ustokhona.tj',
        full_name: 'Демо-администратор',
        role: 'admin',
        person_id: people[0].id,
      },
    ],
    lastSyncedAt: null,
  };
}

export function createEmptyData(): CachedWorkspaceData {
  return {
    formats: [],
    clients: [],
    people: [],
    contacts: [],
    shoots: [],
    history: [],
    profiles: [],
    lastSyncedAt: null,
  };
}

/** Удаляет локальный кэш и очередь (при выходе из аккаунта — чтобы следующий человек на устройстве их не увидел). */
export function clearCachedData(): void {
  try {
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem(QUEUE_KEY);
  } catch {
    // ignore
  }
}

/**
 * @param useDemoSeed — true только в демо-режиме. В командном режиме без кэша
 * показываем пустое расписание, а не тестовые съёмки, которые можно принять за настоящие.
 */
export function loadCachedData(useDemoSeed = true): CachedWorkspaceData {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CachedWorkspaceData;
      if (parsed && Array.isArray(parsed.shoots) && Array.isArray(parsed.formats)) {
        return {
          ...createEmptyData(),
          ...parsed,
          shoots: parsed.shoots.map((s) => ({
            ...s,
            host_ids: Array.isArray(s.host_ids) ? s.host_ids : [],
            operator_ids: Array.isArray(s.operator_ids) ? s.operator_ids : [],
            language: typeof s.language === 'string' ? s.language : '',
            crew: Array.isArray(s.crew) ? s.crew : [],
            attachments: Array.isArray(s.attachments) ? s.attachments : [],
            acknowledgements:
              s.acknowledgements && typeof s.acknowledgements === 'object' ? s.acknowledgements : {},
            checklist: Array.isArray(s.checklist) ? s.checklist : [],
          })),
        };
      }
    }
  } catch {
    // ignore corrupted cache
  }
  return useDemoSeed ? createSeedData() : createEmptyData();
}

export function saveCachedData(data: CachedWorkspaceData): void {
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

export function loadSyncQueue(): SyncQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveSyncQueue(queue: SyncQueueItem[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
}
