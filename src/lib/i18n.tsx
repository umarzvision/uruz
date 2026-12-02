import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import type { ShootStatus } from '../types/domain';
import { SHOOT_STATUSES } from '../types/domain';
import { formatCountdown } from './time';

export type Lang = 'ru' | 'tg';

const LANG_KEY = 'anjom_lang_v1';

/** Словарь интерфейса. Ключ — русский текст по смыслу, значение — таджикский перевод. */
const TG: Record<string, string> = {
  // Общее
  'Оператор': 'Оператор',
  'Операторы': 'Операторон',
  'Автор': 'Муаллиф',
  'Авторы': 'Муаллифон',
  'Рекламный менеджер': 'Менеҷери реклама',
  'Админ': 'Админ',
  'Вы': 'Шумо',
  'не назначен': 'таъин нашудааст',
  'Время уточняется': 'Вақт аниқ мешавад',
  'Дата уточняется': 'Сана аниқ мешавад',
  'Режим предпросмотра:': 'Реҷаи пешнамоиш:',
  'Вернуться в Админ': 'Бозгашт ба Админ',
  'Язык интерфейса': 'Забони барнома',
  'Ок': 'Хуб',
  'Отмена': 'Бекор',
  'Нет сети': 'Интернет нест',

  // Оператор / автор
  'Мои смены': 'Вазифаҳои ман',
  'Мои задачи': 'Вазифаҳои ман',
  'Все съёмки': 'Ҳама вазифаҳо',
  'Получил, ознакомился': 'Гирифтам, шинос шудам',
  'Вы подтвердили': 'Шумо тасдиқ кардед',
  'Получили задание': 'Супоришро гирифтанд',
  'ещё не подтвердил': 'ҳанӯз тасдиқ накардааст',
  'Новое': 'Нав',
  'Формат': 'Формат',
  'С кем': 'Бо кӣ',
  'Ближайших смен нет': 'Вазифаи наздик нест',
  'Ближайших задач нет': 'Вазифаи наздик нест',
  'На вас пока не назначено предстоящих съёмок.': 'Ҳоло ба шумо наворбардорӣ таъин нашудааст.',
  'Предстоящих съёмок в расписании пока нет.': 'Дар ҷадвал ҳоло наворбардорӣ нест.',
  'Свободно': 'Озод',
  'Дальше': 'Баъдтар',
  'Кто вы? Выберите своё имя:': 'Шумо кистед? Номи худро интихоб кунед:',
  'Выбрать имя…': 'Интихоби ном…',
  'Позвонить': 'Занг задан',
  'Маршрут': 'Масир',
  'Отметить': 'Қайд кардан',
  'Чек-лист': 'Рӯйхати тайёрӣ',
  'Материалы от заказчика': 'Маводи фармоишгар',
  'Заметка': 'Эзоҳ',
  'ориентир': 'нишонӣ',
  'Тема': 'Мавзӯъ',
  'Где': 'Дар куҷо',
  'Контакт': 'Тамос',
  'Перевод на таджикский': 'Тарҷума ба тоҷикӣ',
  'Дата и время': 'Сана ва вақт',
  'Календарь': 'Тақвим',
  'Адрес': 'Суроға',
  'Карты': 'Харита',
  'Язык съёмки': 'Забони наворбардорӣ',
  'Не указан': 'Нишон дода нашудааст',
  'Связаться': 'Тамос гирифтан',
  'Статус': 'Ҳолат',
  'Примечания': 'Эзоҳҳо',
  'Показать оригинал': 'Нусхаи аслӣ',

  // Рекламный менеджер
  'Заявка на съёмки': 'Дархост барои наворбардорӣ',
  'Заполнить': 'Пур кардан',
  'Пример': 'Намуна',
  'Копировать пример': 'Нусхаи намуна',
  'Скопировано': 'Нусха гирифта шуд',
  'Вернуться и заполнить': 'Бозгашт ва пур кардан',
  'Строки можно писать в любом порядке и без меток — Anjom разберёт сам. Ваш текст во вкладке «Заполнить» сохранён.':
    'Сатрҳоро бо ҳар тартиб ва бе нишона навиштан мумкин аст — Anjom худаш ҷудо мекунад. Матни шумо дар қисми «Пур кардан» нигоҳ дошта шуд.',
  'Прикрепить файлы': 'Замима кардани файл',
  'Пресс-релиз, инфо, логотипы от заказчика': 'Пресс-релиз, маълумот, логотипи фармоишгар',
  'Отправить': 'Фиристодан',
  'Отправляем…': 'Фиристода истодаем…',
  'Загружаем файлы…': 'Файлҳо бор мешаванд…',
  'Заявка отправлена админу': 'Дархост ба админ фиристода шуд',
  'Отправлено': 'Фиристода шуд',
  'Новая заявка': 'Дархости нав',
  'Мои заявки': 'Дархостҳои ман',
  'Отменить': 'Бекор кардан',
  'Ждёт подтверждения': 'Интизори тасдиқ',
  'Заявка принята': 'Дархост қабул шуд',
  'Вставьте или напишите саммари съёмки': 'Маълумоти наворбардориро нависед ё гузоред',

  // Вход
  'Командный планировщик съёмок': 'Банақшагирии наворбардорӣ барои даста',
  'Логин и пароль': 'Логин ва парол',
  'Ссылка на почту': 'Пайванд ба почта',
  'Пароль': 'Парол',
  'Логин или email': 'Логин ё email',
  'Показать': 'Нишон додан',
  'Скрыть': 'Пинҳон кардан',
  'Войти в команду': 'Ворид шудан',
  'Вход…': 'Ворид шуда истодааст…',
  'Ожидает доступа': 'Интизори дастрасӣ',
  'Проверить снова': 'Аз нав санҷидан',
  'Выйти': 'Баромадан',
  'Отправить ссылку': 'Фиристодани пайванд',
  'Неверный email или пароль.': 'Email ё парол нодуруст аст.',
  'Нет связи с сервером. Проверьте интернет.': 'Бо сервер алоқа нест. Интернетро санҷед.',
  'Слишком много попыток. Подождите минуту и попробуйте снова.': 'Кӯшишҳо зиёд шуданд. Як дақиқа сабр карда, аз нав кӯшиш кунед.',
  'Такого пользователя нет в команде. Попросите админа пригласить вас.': 'Чунин корбар дар даста нест. Аз админ хоҳиш кунед, ки шуморо даъват кунад.',
  'Публичная регистрация отключена — доступ выдаёт администратор команды.':
    'Сабти ном баста аст — дастрасиро админи даста медиҳад.',
  'Аккаунт создан, но администратор команды ещё не выдал вам роль. Как только это произойдёт, расписание откроется автоматически.':
    'Ҳисоб сохта шуд, вале админ ҳоло ба шумо нақш надодааст. Баъди ин ҷадвал худкор кушода мешавад.',
};

const MONTHS: Record<Lang, string[]> = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  tg: ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'],
};

/** Короткие дни недели, начиная с воскресенья (как Date.getUTCDay). */
const WEEKDAYS: Record<Lang, string[]> = {
  ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
  tg: ['Яш', 'Дш', 'Сш', 'Чш', 'Пш', 'Ҷм', 'Шб'],
};

const STATUS_TG: Record<ShootStatus, { label: string; short: string }> = {
  draft: { label: 'Сиёҳнавис', short: 'Сиёҳнавис' },
  confirmed: { label: 'Тасдиқ шуд', short: 'Тасдиқ' },
  today: { label: 'Имрӯз / Дар роҳ', short: 'Дар роҳ' },
  shot: { label: 'Сабт шуд', short: 'Сабт шуд' },
  editing: { label: 'Дар монтаж', short: 'Монтаж' },
  delivered: { label: 'Супорида шуд', short: 'Супорида' },
  cancelled: { label: 'Бекор шуд', short: 'Бекор' },
  postponed: { label: 'Ба таъхир монд', short: 'Таъхир' },
};

const SHOOT_LANG_TG: Record<string, string> = {
  таджикский: 'Тоҷикӣ',
  русский: 'Русӣ',
  английский: 'Англисӣ',
  узбекский: 'Ӯзбекӣ',
  персидский: 'Форсӣ',
};

export function translate(lang: Lang, text: string): string {
  if (lang === 'ru') return text;
  return TG[text] ?? text;
}

/** «7 декабря (Пн)» / «7 декабр (Дш)» — дата числом, день недели в скобках. */
export function formatDayDate(dateStr: string | null, lang: Lang): string {
  if (!dateStr) return translate(lang, 'Дата уточняется');
  const [y, m, d] = dateStr.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${d} ${MONTHS[lang][m - 1]} (${WEEKDAYS[lang][weekday]})`;
}

export function statusLabel(status: ShootStatus, lang: Lang, short = false): string {
  if (lang === 'tg') return short ? STATUS_TG[status].short : STATUS_TG[status].label;
  const meta = SHOOT_STATUSES.find((s) => s.id === status);
  return short ? meta?.shortLabel ?? status : meta?.label ?? status;
}

export function shootLanguageLabel(value: string, lang: Lang): string {
  if (lang === 'ru' || !value) return value;
  return value
    .split(/\s*\/\s*|\s*,\s*/)
    .map((part) => SHOOT_LANG_TG[part.trim().toLowerCase()] ?? part)
    .join(' / ');
}

/** Обратный отсчёт на нужном языке. */
export function countdownLabel(date: string | null, time: string, now: Date, lang: Lang) {
  const cd = formatCountdown(date, time, now);
  if (lang === 'ru') return cd;
  let label = cd.label
    .replace('Идёт сейчас', 'Ҳозир идома дорад')
    .replace('Без даты', 'Бе сана')
    .replace(/^через (\d+) мин$/, 'баъди $1 дақиқа')
    .replace(/^через (\d+) ч (\d+) мин$/, 'баъди $1 соату $2 дақ.')
    .replace(/^через (\d+) ч$/, 'баъди $1 соат')
    .replace(/^через 1 д (\d+) ч$/, 'баъди 1 рӯзу $1 соат')
    .replace(/^через (\d+) дн\.$/, 'баъди $1 рӯз')
    .replace(/^Прошла (\d+) дн\. назад$/, '$1 рӯз пеш гузашт')
    .replace(/^Прошла (\d+) ч назад$/, '$1 соат пеш гузашт');
  return { ...cd, label };
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (text: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'ru',
  setLang: () => undefined,
  t: (text) => text,
});

function loadLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'tg' || saved === 'ru') return saved;
  } catch {
    // ignore
  }
  return 'ru';
}

export function I18nProvider({ children }: { children: ComponentChildren }) {
  const [lang, setLangState] = useState<Lang>(loadLang);

  useEffect(() => {
    document.documentElement.lang = lang === 'tg' ? 'tg' : 'ru';
  }, [lang]);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang: (next) => {
        setLangState(next);
        try {
          localStorage.setItem(LANG_KEY, next);
        } catch {
          // ignore
        }
      },
      t: (text) => translate(lang, text),
    }),
    [lang]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/** Переключатель языка — живёт в подвале, чтобы не загромождать экран. */
export function LanguageFooter() {
  const { lang, setLang } = useI18n();
  return (
    <footer class="app-footer">
      <span class="app-footer-label">{lang === 'tg' ? 'Забони барнома' : 'Язык интерфейса'}</span>
      <div class="segmented segmented--compact app-footer-switch" role="group" aria-label="Язык / Забон">
        <button
          type="button"
          class={`seg-btn ${lang === 'ru' ? 'is-active' : ''}`}
          aria-pressed={lang === 'ru'}
          onClick={() => setLang('ru')}
        >
          Русский
        </button>
        <button
          type="button"
          class={`seg-btn ${lang === 'tg' ? 'is-active' : ''}`}
          aria-pressed={lang === 'tg'}
          onClick={() => setLang('tg')}
        >
          Тоҷикӣ
        </button>
      </div>
      <span class="app-footer-brand">Anjom · Ustokhona</span>
    </footer>
  );
}
