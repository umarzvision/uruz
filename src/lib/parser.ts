import type {
  ClientEntity,
  ContactEntity,
  CrewMember,
  FormatEntity,
  ParsedShootDraft,
  PersonEntity,
} from '../types/domain';
import { normalizeTjPhone } from './phone';
import { normalizeEntityKey } from './storage';
import { addDaysToDateStr, getDushanbeParts } from './time';

export interface ParserDictionaries {
  formats?: FormatEntity[];
  clients?: ClientEntity[];
  people?: PersonEntity[];
  contacts?: ContactEntity[];
}

export interface ParseOptions {
  referenceNow?: Date;
  dictionaries?: ParserDictionaries;
}

type FieldKey =
  | 'format'
  | 'client'
  | 'topic'
  | 'host'
  | 'operator'
  | 'language'
  | 'crew'
  | 'address'
  | 'landmark'
  | 'date'
  | 'time'
  | 'contact'
  | 'notes';

const LABEL_MAP: Array<{ field: FieldKey; aliases: string[] }> = [
  {
    field: 'format',
    aliases: ['формат съёмки', 'формат съемки', 'формат', 'рубрика', 'тип съёмки', 'тип съемки', 'тип', 'жанр', 'намуд', 'проект'],
  },
  {
    field: 'client',
    aliases: ['заказчик', 'клиент', 'компания', 'бренд', 'организация', 'партнёр', 'партнер', 'фармоишгар', 'ширкат'],
  },
  {
    field: 'topic',
    aliases: ['тема', 'название', 'сюжет', 'повод', 'о чём', 'о чем', 'мавзӯъ', 'мавзуъ', 'описание'],
  },
  {
    field: 'host',
    aliases: ['автор текста', 'авторы', 'автор', 'муаллиф', 'ведущий', 'ведущая', 'ведущие', 'спикер', 'блогер', 'корреспондент', 'ровӣ', 'рови', 'муҷрӣ', 'мучри', 'баранда'],
  },
  {
    field: 'operator',
    aliases: ['оператор съёмки', 'оператор съемки', 'операторы', 'оператор', 'видеограф', 'камерамен', 'наворбардор'],
  },
  {
    field: 'language',
    aliases: ['язык съёмки', 'язык съемки', 'язык', 'забон'],
  },
  {
    field: 'crew',
    aliases: ['звукорежиссёр', 'звукорежиссер', 'звук', 'монтажёр', 'монтажер', 'водитель', 'съёмочная группа', 'команда', 'группа'],
  },
  {
    field: 'address',
    aliases: ['адрес', 'локация', 'место', 'точка', 'где', 'суроға', 'сурога', 'ҷой', 'чой', 'макон'],
  },
  {
    field: 'landmark',
    aliases: ['ориентир', 'ор-р', 'орр', 'рядом', 'возле', 'нишона'],
  },
  {
    field: 'date',
    aliases: ['дата', 'когда', 'день', 'число', 'сана', 'рӯз', 'руз', 'кай'],
  },
  {
    field: 'time',
    aliases: ['время начала', 'время', 'во сколько', 'начало', 'соат', 'вақт', 'вакт'],
  },
  {
    field: 'contact',
    aliases: ['контактное лицо', 'контакты', 'контакт', 'телефон', 'тел', 'связь', 'номер', 'ответственный', 'тамос', 'рақам', 'ракам', 'масъул'],
  },
  {
    field: 'notes',
    aliases: ['примечания', 'примечание', 'комментарий', 'коммент', 'дополнительно', 'детали', 'важно', 'эзоҳ', 'эзох'],
  },
];

// Build regex matching any known label at start of line or inline
const ALL_ALIASES = LABEL_MAP.flatMap((entry) =>
  entry.aliases.map((alias) => ({ alias, field: entry.field }))
).sort((a, b) => b.alias.length - a.alias.length);

const ALIAS_TO_FIELD = new Map<string, FieldKey>(ALL_ALIASES.map((a) => [a.alias.toLowerCase(), a.field]));

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const INLINE_LABEL_PATTERN = new RegExp(
  `(?:^|[\\n;|]|\\s+(?=[А-ЯЁA-ZҒӢҚӮҲҶ]))(${ALL_ALIASES.map((a) => escapeRegex(a.alias)).join('|')})\\s*[:\\-–—]\\s*`,
  'giu'
);

const LINE_LABEL_PATTERN = new RegExp(
  `^\\s*(?:[•\\-*–—👉📍📅⏰📞👤🎬🏢📝✅🔹🔸▪️▫️]+\\s*)*(${ALL_ALIASES.map((a) => escapeRegex(a.alias)).join('|')})\\s*(?:[:\\-–—]|\\s+(?=\\S))\\s*(.+)$`,
  'iu'
);

const MONTHS: Array<{ stems: string[]; month: number }> = [
  { stems: ['январ', 'jan'], month: 1 },
  { stems: ['феврал', 'feb'], month: 2 },
  { stems: ['март', 'мар', 'mar'], month: 3 },
  { stems: ['апрел', 'apr'], month: 4 },
  { stems: ['май', 'мая', 'мае', 'may'], month: 5 },
  { stems: ['июн', 'jun'], month: 6 },
  { stems: ['июл', 'jul'], month: 7 },
  { stems: ['август', 'авг', 'aug'], month: 8 },
  { stems: ['сентябр', 'сен', 'sep'], month: 9 },
  { stems: ['октябр', 'окт', 'oct'], month: 10 },
  { stems: ['ноябр', 'ноя', 'nov'], month: 11 },
  { stems: ['декабр', 'дек', 'dec'], month: 12 },
];

const WEEKDAYS: Array<{ stems: string[]; weekday: number }> = [
  { stems: ['воскресень', 'вс', 'якшанбе'], weekday: 0 },
  { stems: ['понедельник', 'пн', 'душанбе'], weekday: 1 },
  { stems: ['вторник', 'вт', 'сешанбе'], weekday: 2 },
  { stems: ['сред', 'ср', 'чоршанбе'], weekday: 3 },
  { stems: ['четверг', 'чт', 'панҷшанбе', 'панчшанбе'], weekday: 4 },
  { stems: ['пятниц', 'пт', 'ҷумъа', 'чумъа', 'жума'], weekday: 5 },
  { stems: ['суббот', 'сб', 'шанбе'], weekday: 6 },
];

function stripDecorations(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\uFE0F/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function segmentInputText(rawText: string): string[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const segments: string[] = [];
  for (const line of lines) {
    // Check if a single line contains multiple labeled fields (e.g. "Формат: ... Заказчик: ... Тема: ...")
    const matches: Array<{ index: number; labelStart: number }> = [];
    INLINE_LABEL_PATTERN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INLINE_LABEL_PATTERN.exec(line)) !== null) {
      const fullMatch = m[0];
      const alias = m[1];
      const offsetInMatch = fullMatch.toLowerCase().indexOf(alias.toLowerCase());
      const labelStart = m.index + (offsetInMatch >= 0 ? offsetInMatch : 0);
      matches.push({ index: m.index, labelStart });
    }

    if (matches.length > 1) {
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].labelStart;
        const end = i + 1 < matches.length ? matches[i + 1].index : line.length;
        const part = line.slice(start, end).replace(/[;|]+$/, '').trim();
        if (part) segments.push(part);
      }
    } else {
      segments.push(line);
    }
  }
  return segments;
}

function resolveMonthFromWord(word: string): number | null {
  const clean = word.toLowerCase().replace(/[^a-zа-яёғӣқӯҳҷ]/gi, '');
  if (!clean) return null;
  for (const entry of MONTHS) {
    if (entry.stems.some((s) => clean.startsWith(s))) {
      return entry.month;
    }
  }
  return null;
}

function pastDateWarning(raw: string, date: string, todayStr: string): string {
  return date < todayStr
    ? `Дата «${raw.trim()}» уже прошла — проверьте число`
    : `Дата «${raw.trim()}» в этом году уже прошла — подставлен ${date.slice(0, 4)} год`;
}

function resolveNearestFutureDate(year: number | null, month: number, day: number, todayStr: string): {
  date: string;
  yearInferredPastWarning: boolean;
} {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { date: '', yearInferredPastWarning: false };
  }
  const todayYear = Number(todayStr.slice(0, 4));
  if (year !== null) {
    const fullYear = year < 100 ? 2000 + year : year;
    return {
      date: `${String(fullYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      yearInferredPastWarning: false,
    };
  }
  const candidateThisYear = `${String(todayYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (candidateThisYear < todayStr) {
    // Недавно прошедшая дата (до 60 дней) — почти всегда опечатка или заявка «задним числом»,
    // а не съёмка через год: оставляем текущий год и помечаем для проверки.
    const daysPast = (Date.parse(todayStr) - Date.parse(candidateThisYear)) / 86_400_000;
    if (daysPast <= 60) {
      return { date: candidateThisYear, yearInferredPastWarning: true };
    }
    const nextYear = `${String(todayYear + 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { date: nextYear, yearInferredPastWarning: true };
  }
  return { date: candidateThisYear, yearInferredPastWarning: false };
}

export function parseDateExpression(
  input: string,
  referenceNow: Date = new Date()
): { date: string | null; warning: string | null; leftover: string } {
  const todayParts = getDushanbeParts(referenceNow);
  const todayStr = todayParts.dateStr;
  const text = stripDecorations(input);
  const lower = text.toLowerCase();

  // 1. ISO YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const res = resolveNearestFutureDate(y, m, d, todayStr);
    if (res.date) {
      return { date: res.date, warning: null, leftover: text.replace(isoMatch[0], '').trim() };
    }
  }

  // 2. Numeric DD.MM.YYYY or DD.MM or DD/MM/YYYY or DD/MM
  const numMatch = text.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/);
  if (numMatch) {
    const d = Number(numMatch[1]);
    const m = Number(numMatch[2]);
    const y = numMatch[3] ? Number(numMatch[3]) : null;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const res = resolveNearestFutureDate(y, m, d, todayStr);
      return {
        date: res.date,
        warning: res.yearInferredPastWarning
          ? pastDateWarning(numMatch[0], res.date, todayStr)
          : null,
        leftover: text.replace(numMatch[0], '').trim(),
      };
    }
  }

  // 3. Named month: "1 декабря", "1 декабр", "15 января 2027"
  const namedMatch = lower.match(/\b(\d{1,2})\s+([а-яёғӣқӯҳҷa-z]+)(?:\s+(20\d{2}))?/iu);
  if (namedMatch) {
    const d = Number(namedMatch[1]);
    const m = resolveMonthFromWord(namedMatch[2]);
    const y = namedMatch[3] ? Number(namedMatch[3]) : null;
    if (m && d >= 1 && d <= 31) {
      const res = resolveNearestFutureDate(y, m, d, todayStr);
      return {
        date: res.date,
        warning: res.yearInferredPastWarning
          ? pastDateWarning(namedMatch[0], res.date, todayStr)
          : null,
        leftover: text.replace(new RegExp(escapeRegex(namedMatch[0]), 'i'), '').trim(),
      };
    }
  }

  // 4. Relative days (RU + TJ) — use Unicode boundaries (not \b, which only works for ASCII)
  const UB_START = '(?<![\\p{L}\\p{N}])';
  const UB_END = '(?![\\p{L}\\p{N}])';
  const afterTomorrowRe = new RegExp(`${UB_START}(послезавтра|пасфардо)${UB_END}`, 'iu');
  if (afterTomorrowRe.test(lower)) {
    return {
      date: addDaysToDateStr(todayStr, 2),
      warning: null,
      leftover: text.replace(afterTomorrowRe, '').trim(),
    };
  }
  const tomorrowRe = new RegExp(`${UB_START}(завтра|фардо)${UB_END}`, 'iu');
  if (tomorrowRe.test(lower)) {
    return {
      date: addDaysToDateStr(todayStr, 1),
      warning: null,
      leftover: text.replace(tomorrowRe, '').trim(),
    };
  }
  const todayRe = new RegExp(`${UB_START}(сегодня|имрӯз|имруз)${UB_END}`, 'iu');
  if (todayRe.test(lower)) {
    return {
      date: todayStr,
      warning: null,
      leftover: text.replace(todayRe, '').trim(),
    };
  }

  // 5. Weekdays ("в пятницу", "пятница", "ҷумъа")
  for (const wd of WEEKDAYS) {
    const pattern = new RegExp(
      `(?:${UB_START}(?:в|во)\\s+)?${UB_START}(${wd.stems.map(escapeRegex).join('|')})[а-яёғӣқӯҳҷ]*${UB_END}`,
      'iu'
    );
    const wm = text.match(pattern);
    if (wm) {
      let delta = (wd.weekday - todayParts.weekday + 7) % 7;
      if (delta === 0) delta = 7; // "в пятницу" on Friday usually means next Friday unless "сегодня"
      return {
        date: addDaysToDateStr(todayStr, delta),
        warning: null,
        leftover: text.replace(wm[0], '').trim(),
      };
    }
  }

  return { date: null, warning: null, leftover: text };
}

function formatHm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function parseTimeExpression(input: string): {
  timeStart: string;
  timeEnd: string;
  dubious: boolean;
  leftover: string;
} {
  const text = stripDecorations(input);
  const UB_START = '(?<![\\p{L}\\p{N}])';
  const UB_END = '(?![\\p{L}\\p{N}])';

  // 1. Range "с 14 до 16" or "с 14:00 до 16:30" or "14:00-16:00"
  const rangeColon = text.match(
    new RegExp(`${UB_START}(?:(?:с|аз)\\s*)?(\\d{1,2})[:.](\\d{2})\\s*(?:до|то|[-–—])\\s*(\\d{1,2})[:.](\\d{2})${UB_END}`, 'iu')
  );
  if (rangeColon) {
    const h1 = Number(rangeColon[1]);
    const m1 = Number(rangeColon[2]);
    const h2 = Number(rangeColon[3]);
    const m2 = Number(rangeColon[4]);
    if (h1 <= 23 && m1 <= 59 && h2 <= 23 && m2 <= 59) {
      return {
        timeStart: formatHm(h1, m1),
        timeEnd: formatHm(h2, m2),
        dubious: false,
        leftover: text.replace(rangeColon[0], '').trim(),
      };
    }
  }

  const rangeHours = text.match(
    new RegExp(`${UB_START}(?:с|аз)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:до|то|[-–—])\\s*(\\d{1,2})(?:[:.](\\d{2}))?${UB_END}`, 'iu')
  );
  if (rangeHours) {
    const h1 = Number(rangeHours[1]);
    const m1 = Number(rangeHours[2] ?? 0);
    const h2 = Number(rangeHours[3]);
    const m2 = Number(rangeHours[4] ?? 0);
    if (h1 <= 23 && m1 <= 59 && h2 <= 23 && m2 <= 59) {
      return {
        timeStart: formatHm(h1, m1),
        timeEnd: formatHm(h2, m2),
        dubious: false,
        leftover: text.replace(rangeHours[0], '').trim(),
      };
    }
  }

  // 2. Explicit HH:MM or HH.MM
  const colonMatch = text.match(new RegExp(`(?:${UB_START}(?:в|соати)\\s+)?(\\d{1,2}):(\\d{2})${UB_END}`, 'iu'));
  if (colonMatch) {
    const h = Number(colonMatch[1]);
    const m = Number(colonMatch[2]);
    if (h <= 23 && m <= 59) {
      return {
        timeStart: formatHm(h, m),
        timeEnd: '',
        dubious: false,
        leftover: text.replace(colonMatch[0], '').trim(),
      };
    }
  }

  const dotMatch = text.match(/(?:^|\s|в\s+|соати\s+)(\d{1,2})\.(\d{2})(?:\s|$|ч)/iu);
  if (dotMatch) {
    const h = Number(dotMatch[1]);
    const m = Number(dotMatch[2]);
    if (h <= 23 && m <= 59) {
      return {
        timeStart: formatHm(h, m),
        timeEnd: '',
        dubious: false,
        leftover: text.replace(dotMatch[0], '').trim(),
      };
    }
  }

  // 3. Spoken time: "в 2 часа дня", "в 3", "в 10 утра", "в 6 вечера"
  const spokenMatch = text.match(
    new RegExp(
      `${UB_START}(?:в|соати)\\s*(\\d{1,2})(?:\\s*(?:час(?:а|ов)?|ч\\.?))?(?:\\s*(утра|дня|вечера|ночи|субҳ|рӯз|бегоҳ))?${UB_END}`,
      'iu'
    )
  );
  if (spokenMatch) {
    let h = Number(spokenMatch[1]);
    const period = (spokenMatch[2] || '').toLowerCase();
    let dubious = false;
    if (h >= 1 && h <= 23) {
      if (period === 'дня' || period === 'вечера' || period === 'рӯз' || period === 'бегоҳ') {
        if (h < 12) h += 12;
      } else if (period === 'утра' || period === 'ночи' || period === 'субҳ') {
        if (h === 12) h = 0;
      } else if (h >= 1 && h <= 7) {
        // Heuristic for shoots: "в 3" usually means 15:00
        h += 12;
        dubious = true;
      }
      return {
        timeStart: formatHm(h, 0),
        timeEnd: '',
        dubious,
        leftover: text.replace(spokenMatch[0], '').trim(),
      };
    }
  }

  return { timeStart: '', timeEnd: '', dubious: false, leftover: text };
}

function normalizeContactRole(rawRole: string): string {
  const cleaned = rawRole.trim().replace(/^[,.\-–—\s]+|[,.\-–—\s]+$/g, '');
  if (!cleaned) return '';
  if (/^(?:пиар|pr)[\s\-–—]*(?:менеджер|мэнэджер|manager)$/iu.test(cleaned)) {
    return 'PR-менеджер';
  }
  if (/^(?:пиар|pr)$/iu.test(cleaned)) {
    return 'PR-менеджер';
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

const ROLE_KEYWORDS = [
  'пиар менеджер',
  'пиар-менеджер',
  'pr менеджер',
  'pr-менеджер',
  'маркетолог',
  'менеджер',
  'директор',
  'руководитель',
  'администратор',
  'организатор',
  'координатор',
  'представитель',
  'продюсер',
  'пиарщик',
  'пиар',
  'pr',
  'smm',
  'смм',
];

function extractPhoneMatches(text: string): Array<{ raw: string; normalized: string }> {
  const phoneRegex = /(?:8[\s\-()]*)?(?:\+?992[\s\-()]*)?(?:\(?\d{2}\)?[\s\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}|\d{9,13})/g;
  const results: Array<{ raw: string; normalized: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = phoneRegex.exec(text)) !== null) {
    const normalized = normalizeTjPhone(m[0]);
    if (normalized.startsWith('+992 ')) {
      results.push({ raw: m[0], normalized });
    }
  }
  return results;
}

function parseContactSegment(text: string): {
  phone: string;
  extraPhones: string[];
  name: string;
  role: string;
} {
  const cleaned = stripDecorations(text);
  const phones = extractPhoneMatches(cleaned);
  const primaryPhone = phones[0]?.normalized ?? '';
  const extraPhones = phones.slice(1).map((p) => p.normalized);

  let remainder = cleaned;
  for (const p of phones) {
    remainder = remainder.replace(p.raw, ' ');
  }
  remainder = remainder
    .replace(/[,;|]+/g, ' ')
    .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!remainder) {
    return { phone: primaryPhone, extraPhones, name: '', role: '' };
  }

  // Split by explicit dash or comma if present inside remainder (e.g. "Азиза - PR-менеджер")
  const dashSplit = remainder.split(/\s*[-–—]\s*/);
  if (dashSplit.length >= 2) {
    return {
      phone: primaryPhone,
      extraPhones,
      name: dashSplit[0].trim(),
      role: normalizeContactRole(dashSplit.slice(1).join(' ')),
    };
  }

  // Otherwise check known role keywords at the end (e.g. "Азиза пиар Менеджер")
  const lowerRem = remainder.toLowerCase();
  for (const kw of ROLE_KEYWORDS) {
    const idx = lowerRem.indexOf(kw);
    if (idx > 0) {
      const namePart = remainder.slice(0, idx).trim();
      const rolePart = remainder.slice(idx).trim();
      return {
        phone: primaryPhone,
        extraPhones,
        name: namePart,
        role: normalizeContactRole(rolePart),
      };
    }
  }

  return { phone: primaryPhone, extraPhones, name: remainder, role: '' };
}

function extractAddressAndLandmark(rawAddr: string): { address: string; landmark: string } {
  let addr = stripDecorations(rawAddr);
  let landmark = '';

  // Match parenthetical landmark: "(ориентир Скорая)", "(ор-р: ЦУМ)", "(рӯ ба рӯи ...)"
  const parenMatch = addr.match(/\(([^)]*)\)/);
  if (parenMatch) {
    const inside = parenMatch[1].trim();
    const lmMatch = inside.match(/^(?:ориентир|ор-р|орр|нишона|напротив|рӯ ба рӯи)\s*[:\-–—]?\s*(.+)$/iu);
    if (lmMatch) {
      landmark = lmMatch[1].trim();
      addr = addr.replace(parenMatch[0], '').trim();
    } else if (!/\d/.test(inside)) {
      // Non-numeric parenthetical in address is usually landmark
      landmark = inside;
      addr = addr.replace(parenMatch[0], '').trim();
    }
  }

  // Also check inline ", ориентир ..." without parentheses
  if (!landmark) {
    const inlineLm = addr.match(/[,;]\s*(?:ориентир|ор-р|нишона)\s*[:\-–—]?\s*(.+)$/iu);
    if (inlineLm) {
      landmark = inlineLm[1].trim();
      addr = addr.slice(0, inlineLm.index).trim();
    }
  }

  return {
    address: addr.replace(/[,;\s]+$/, '').trim(),
    landmark,
  };
}

function matchClientFromDictionary(
  rawClient: string,
  clients: ClientEntity[] = []
): { clientId: string | null; canonicalName: string; suggestion: { id: string; name: string } | null } {
  const trimmed = rawClient.trim();
  if (!trimmed) return { clientId: null, canonicalName: '', suggestion: null };
  const key = normalizeEntityKey(trimmed);

  // Exact normalized match (handles "Зет Мобайл" == "ЗетМобайл" == "ZetMobile")
  const exact = clients.find((c) => (c.normalized_name || normalizeEntityKey(c.name)) === key);
  if (exact) {
    return { clientId: exact.id, canonicalName: exact.name, suggestion: null };
  }

  // Fuzzy prefix/substring match to suggest merge
  if (key.length >= 4) {
    const near = clients.find((c) => {
      const ck = c.normalized_name || normalizeEntityKey(c.name);
      return ck.includes(key) || key.includes(ck);
    });
    if (near) {
      return { clientId: null, canonicalName: trimmed, suggestion: { id: near.id, name: near.name } };
    }
  }

  return { clientId: null, canonicalName: trimmed, suggestion: null };
}

function matchFormatFromDictionary(rawFormat: string, formats: FormatEntity[] = []): { formatId: string | null; name: string } {
  const trimmed = rawFormat.trim();
  if (!trimmed) return { formatId: null, name: '' };
  const key = normalizeEntityKey(trimmed);
  const exact = formats.find((f) => normalizeEntityKey(f.name) === key);
  if (exact) return { formatId: exact.id, name: exact.name };
  const partial = formats.find((f) => {
    const fk = normalizeEntityKey(f.name);
    return fk.includes(key) || key.includes(fk);
  });
  if (partial) return { formatId: partial.id, name: partial.name };
  return { formatId: null, name: trimmed };
}

function matchHostsFromDictionary(
  hostNames: string[],
  people: PersonEntity[] = []
): { hosts: string[]; hostIds: string[] } {
  const hosts: string[] = [];
  const hostIds: string[] = [];

  for (const name of hostNames) {
    const clean = name.trim();
    if (!clean) continue;
    const key = normalizeEntityKey(clean);
    const match = people.find((p) => {
      const pk = normalizeEntityKey(p.full_name);
      return pk === key || (key.length >= 4 && pk.includes(key));
    });
    if (match) {
      hosts.push(match.full_name);
      if (!hostIds.includes(match.id)) hostIds.push(match.id);
    } else {
      hosts.push(clean);
    }
  }
  return { hosts, hostIds };
}

function normalizeLanguageValue(raw: string): string {
  const cleaned = stripDecorations(raw).trim();
  if (!cleaned) return '';
  const low = cleaned.toLowerCase();
  const hasTj = /(тадж|тоҷик|точик|tajik|\btj\b)/i.test(low);
  const hasRu = /(рус|russian|\bru\b)/i.test(low);
  const hasEn = /(англ|english|\ben\b)/i.test(low);
  const hasUz = /(узб|ӯзбек|узбеч|\buz\b)/i.test(low);

  const langs: string[] = [];
  if (hasTj) langs.push('Таджикский');
  if (hasRu) langs.push('Русский');
  if (hasUz) langs.push('Узбекский');
  if (hasEn) langs.push('Английский');
  if (langs.length > 0) return langs.join(' / ');
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Deterministic rule-based summary parser (Level 1).
 * Handles Russian, Tajik, mixed text, single-line & multi-line summaries, emojis, typos.
 */
export function parseShootSummary(rawText: string, options: ParseOptions = {}): ParsedShootDraft {
  const referenceNow = options.referenceNow ?? new Date();
  const dicts = options.dictionaries ?? {};
  const segments = segmentInputText(rawText);

  let formatRaw = '';
  let clientRaw = '';
  let topic = '';
  const hostNames: string[] = [];
  const operatorNames: string[] = [];
  let languageRaw = '';
  const crew: CrewMember[] = [];
  let addressRaw = '';
  let landmarkRaw = '';
  let dateRaw = '';
  let timeRaw = '';
  let contactRaw = '';
  const notesLines: string[] = [];
  const warnings: string[] = [];
  const dubiousFields = new Set<string>();

  let matchedLabeledLines = 0;

  for (const seg of segments) {
    const cleanedSeg = stripDecorations(seg);
    if (!cleanedSeg) continue;

    const lineMatch = cleanedSeg.match(LINE_LABEL_PATTERN);
    if (lineMatch) {
      const alias = lineMatch[1].toLowerCase();
      const value = lineMatch[2].trim();
      const field = ALIAS_TO_FIELD.get(alias);

      if (field) {
        matchedLabeledLines++;
        switch (field) {
          case 'format':
            formatRaw = formatRaw ? `${formatRaw}, ${value}` : value;
            break;
          case 'client':
            clientRaw = clientRaw ? `${clientRaw}, ${value}` : value;
            break;
          case 'topic':
            topic = topic ? `${topic} — ${value}` : value;
            break;
          case 'host':
            hostNames.push(...value.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean));
            break;
          case 'operator':
            operatorNames.push(...value.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean));
            break;
          case 'language':
            languageRaw = languageRaw ? `${languageRaw} / ${value}` : value;
            break;
          case 'crew': {
            const roleTitle = alias.charAt(0).toUpperCase() + alias.slice(1);
            for (const personName of value.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean)) {
              crew.push({ name: personName, role: roleTitle });
            }
            break;
          }
          case 'address':
            addressRaw = addressRaw ? `${addressRaw}, ${value}` : value;
            break;
          case 'landmark':
            landmarkRaw = landmarkRaw ? `${landmarkRaw}, ${value}` : value;
            break;
          case 'date':
            dateRaw = dateRaw ? `${dateRaw} ${value}` : value;
            break;
          case 'time':
            timeRaw = timeRaw ? `${timeRaw} ${value}` : value;
            break;
          case 'contact':
            contactRaw = contactRaw ? `${contactRaw}; ${value}` : value;
            break;
          case 'notes':
            notesLines.push(value);
            break;
        }
        continue;
      }
    }

    // Unlabeled line — try inline extraction of phone / date / time / landmark before putting in notes
    let leftover = cleanedSeg;
    let extractedSomething = false;

    const phones = extractPhoneMatches(leftover);
    if (phones.length > 0 && !contactRaw) {
      contactRaw = leftover;
      extractedSomething = true;
    }

    if (!dateRaw) {
      const dt = parseDateExpression(leftover, referenceNow);
      if (dt.date) {
        dateRaw = leftover;
        extractedSomething = true;
      }
    }

    if (!timeRaw) {
      const tm = parseTimeExpression(leftover);
      if (tm.timeStart) {
        timeRaw = leftover;
        extractedSomething = true;
      }
    }

    if (!extractedSomething) {
      notesLines.push(cleanedSeg);
    } else if (phones.length === 0 && leftover.length > 0) {
      // Keep original context in notes if the line had unlabeled mixed prose
      if (matchedLabeledLines === 0) {
        notesLines.push(cleanedSeg);
      }
    }
  }

  // Parse Date
  const dateResult = dateRaw ? parseDateExpression(dateRaw, referenceNow) : { date: null, warning: null, leftover: '' };
  if (dateResult.warning) {
    warnings.push(dateResult.warning);
    dubiousFields.add('date');
  }
  if (!dateResult.date) {
    dubiousFields.add('date');
  }

  // Parse Time (also check if dateRaw accidentally carried "завтра в 3")
  const timeInput = timeRaw || dateResult.leftover;
  const timeResult = timeInput
    ? parseTimeExpression(timeInput)
    : { timeStart: '', timeEnd: '', dubious: false, leftover: '' };
  if (timeResult.dubious || !timeResult.timeStart) {
    dubiousFields.add('timeStart');
    if (timeResult.dubious) {
      warnings.push('Уточните время (утро/день): распознано как дневное время');
    }
  }

  // Parse Address + Landmark
  const addrRes = extractAddressAndLandmark(addressRaw);
  const landmark = landmarkRaw || addrRes.landmark;

  // Parse Contact
  const contactRes = contactRaw
    ? parseContactSegment(contactRaw)
    : { phone: '', extraPhones: [], name: '', role: '' };
  if (contactRes.extraPhones.length > 0) {
    notesLines.push(`Доп. телефон: ${contactRes.extraPhones.join(', ')}`);
  }

  // Dictionary matching
  const formatMatch = matchFormatFromDictionary(formatRaw, dicts.formats);
  const clientMatch = matchClientFromDictionary(clientRaw, dicts.clients);
  if (clientMatch.suggestion) {
    warnings.push(`Заказчик похож на «${clientMatch.suggestion.name}» — можно объединить`);
    dubiousFields.add('client');
  }

  const hostMatch = matchHostsFromDictionary(hostNames, dicts.people);
  const operatorMatch = matchHostsFromDictionary(operatorNames, dicts.people);

  // Match contact against dictionary by phone
  let contactId: string | null = null;
  if (contactRes.phone && dicts.contacts) {
    const existingContact = dicts.contacts.find((c) => normalizeTjPhone(c.phone) === contactRes.phone);
    if (existingContact) contactId = existingContact.id;
  }

  if (!formatMatch.name) dubiousFields.add('format');
  if (!clientMatch.canonicalName) dubiousFields.add('client');
  if (!topic) dubiousFields.add('topic');
  if (!addrRes.address) dubiousFields.add('address');

  return {
    format: formatMatch.name,
    formatId: formatMatch.formatId,
    client: clientMatch.canonicalName,
    clientId: clientMatch.clientId,
    clientMatchSuggestion: clientMatch.suggestion,
    topic,
    hosts: hostMatch.hosts,
    hostIds: hostMatch.hostIds,
    operators: operatorMatch.hosts,
    operatorIds: operatorMatch.hostIds,
    language: normalizeLanguageValue(languageRaw),
    crew,
    address: addrRes.address,
    landmark,
    date: dateResult.date,
    timeStart: timeResult.timeStart,
    timeEnd: timeResult.timeEnd,
    contactPhone: contactRes.phone,
    contactName: contactRes.name,
    contactRole: contactRes.role,
    contactId,
    notes: notesLines.join('\n'),
    rawText,
    dubiousFields: Array.from(dubiousFields),
    warnings,
    usedFallback: false,
  };
}

/**
 * Checks whether rules-based parsing missed key fields and would benefit from Stage 2 LLM fallback.
 */
export function needsLlmFallback(draft: ParsedShootDraft): boolean {
  const missingCore = [!draft.format, !draft.client, !draft.topic, !draft.date, !draft.timeStart].filter(Boolean).length;
  return missingCore >= 3;
}
