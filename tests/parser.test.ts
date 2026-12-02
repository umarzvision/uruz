import { describe, expect, it } from 'vitest';
import { needsLlmFallback, parseShootSummary } from '../src/lib/parser';
import { createSeedData } from '../src/lib/storage';
import { formatCountdown } from '../src/lib/time';

// Fixed reference moment: 2026-12-01 10:00:00+05:00 (Tuesday in Asia/Dushanbe)
const REF_NOW = new Date('2026-12-01T10:00:00+05:00');
const SEED = createSeedData();
const DICTS = {
  formats: SEED.formats,
  clients: SEED.clients,
  people: SEED.people,
  contacts: SEED.contacts,
};

describe('parseShootSummary — умный парсер саммари', () => {
  it('1. Разбирает эталонный пример из п. 3.1 в поля п. 3.2 без правок', () => {
    const input = `Формат: Дежурный по городу 
Заказчик: ЗетМобайл
Тема: Акция Чархи икбол 
Ведущий: Субхон Джалилов
Адрес: Айни, 50/2, БЦ Созидание (ориентир Скорая)
Дата: 1.12
Время: 14:30
Контакт: 444448888 - Азиза пиар Менеджер`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });

    expect(res.format).toBe('Дежурный по городу');
    expect(res.client).toBe('ЗетМобайл');
    expect(res.topic).toBe('Акция Чархи икбол');
    expect(res.hosts).toEqual(['Субхон Джалилов']);
    expect(res.address).toBe('Айни, 50/2, БЦ Созидание');
    expect(res.landmark).toBe('Скорая');
    expect(res.date).toBe('2026-12-01');
    expect(res.timeStart).toBe('14:30');
    expect(res.contactPhone).toBe('+992 44 444 8888');
    expect(res.contactName).toBe('Азиза');
    expect(res.contactRole).toBe('PR-менеджер');
    expect(res.rawText).toBe(input);
    expect(res.dubiousFields).toEqual([]);
  });

  it('2. Работает при другом порядке строк', () => {
    const input = `Контакт: +992901112233 - Рустам маркетолог
Время: 11:00
Дата: 05.12.2026
Адрес: Рудаки, 100
Ведущий: Мадина Саидова
Тема: Новый тариф
Заказчик: Алиф Банк
Формат: Интервью`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.format).toBe('Интервью');
    expect(res.client).toBe('Алиф Банк');
    expect(res.topic).toBe('Новый тариф');
    expect(res.hosts).toEqual(['Мадина Саидова']);
    expect(res.address).toBe('Рудаки, 100');
    expect(res.date).toBe('2026-12-05');
    expect(res.timeStart).toBe('11:00');
    expect(res.contactPhone).toBe('+992 90 111 2233');
    expect(res.contactName).toBe('Рустам');
    expect(res.contactRole).toBe('Маркетолог');
  });

  it('3. Поддерживает синонимы меток (Клиент, Локация, Когда, Тел, Ведущая)', () => {
    const input = `Рубрика: Репортаж
Клиент: Сомон Эйр
Сюжет: Открытие рейса
Ведущая: Мадина Саидова
Локация: Аэропорт Душанбе (ор-р Старый терминал)
Когда: 10.12
Во сколько: 09:15
Связь: 93-555-66-77 Парвиз`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.format).toBe('Репортаж');
    expect(res.client).toBe('Сомон Эйр');
    expect(res.topic).toBe('Открытие рейса');
    expect(res.hosts).toEqual(['Мадина Саидова']);
    expect(res.address).toBe('Аэропорт Душанбе');
    expect(res.landmark).toBe('Старый терминал');
    expect(res.date).toBe('2026-12-10');
    expect(res.timeStart).toBe('09:15');
    expect(res.contactPhone).toBe('+992 93 555 6677');
    expect(res.contactName).toBe('Парвиз');
  });

  it('4. Разбирает текст, записанный в одну строку через пробелы', () => {
    const input =
      'Формат: Интервью Заказчик: Алиф Банк Тема: Ипотека Ведущий: Субхон Джалилов Адрес: Рудаки 10 Дата: 5.12 Время: 10:00 Тел: 918005050 - Тимур';

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.format).toBe('Интервью');
    expect(res.client).toBe('Алиф Банк');
    expect(res.topic).toBe('Ипотека');
    expect(res.address).toBe('Рудаки 10');
    expect(res.date).toBe('2026-12-05');
    expect(res.timeStart).toBe('10:00');
    expect(res.contactPhone).toBe('+992 91 800 5050');
    expect(res.contactName).toBe('Тимур');
  });

  it('5. Разбирает одну строку с разделителями ; и |', () => {
    const input = 'Формат: Репортаж; Компания: Барки Точик; Тема: Подстанция; Место: Гиссар; Дата: 12.12; Время: 13:00';
    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.format).toBe('Репортаж');
    expect(res.client).toBe('Барки Точик');
    expect(res.topic).toBe('Подстанция');
    expect(res.address).toBe('Гиссар');
    expect(res.date).toBe('2026-12-12');
    expect(res.timeStart).toBe('13:00');
  });

  it('6. Игнорирует эмодзи, маркеры списка и лишние пробелы', () => {
    const input = `🎬   Формат:   Дежурный по городу  
• 🏢 Компания:   ЗетМобайл
👉 Тема:   Бонус 5G
📍 Место:   Исмоили Сомони, 12   (ориентир   Овир)
📅 Дата: 03.12
⏰ Время: 16:45
📞 Контакт:   444448888 - Азиза`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.format).toBe('Дежурный по городу');
    expect(res.client).toBe('ЗетМобайл');
    expect(res.topic).toBe('Бонус 5G');
    expect(res.address).toBe('Исмоили Сомони, 12');
    expect(res.landmark).toBe('Овир');
    expect(res.date).toBe('2026-12-03');
    expect(res.timeStart).toBe('16:45');
    expect(res.contactPhone).toBe('+992 44 444 8888');
  });

  it('7. Понимает текстовые месяцы на русском ("15 декабря")', () => {
    const input = `Формат: Рекламный ролик
Заказчик: Tcell
Тема: Зима
Адрес: Рудаки 34
Дата: 15 декабря
Время: 12:00`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.date).toBe('2026-12-15');
  });

  it('8. Понимает таджикские метки, месяцы и относительные слова', () => {
    const input = `Намуд: Репортаж
Фармоишгар: Душанбе Сити
Мавзӯъ: Пардохти QR
Баранда: Субхон Джалилов
Суроға: Бозор Меҳргон (нишона Дарвозаи шарқӣ)
Сана: 8 декабр
Соат: 10:30
Тамос: 987654321 - Шаҳром`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.format).toBe('Репортаж');
    expect(res.client).toBe('Душанбе Сити');
    expect(res.topic).toBe('Пардохти QR');
    expect(res.hosts).toEqual(['Субхон Джалилов']);
    expect(res.address).toBe('Бозор Меҳргон');
    expect(res.landmark).toBe('Дарвозаи шарқӣ');
    expect(res.date).toBe('2026-12-08');
    expect(res.timeStart).toBe('10:30');
    expect(res.contactPhone).toBe('+992 98 765 4321');
    expect(res.contactName).toBe('Шаҳром');
  });

  it('9. Распознаёт "сегодня" и "имрӯз"', () => {
    const res1 = parseShootSummary('Дата: сегодня\nВремя: 18:00', { referenceNow: REF_NOW });
    const res2 = parseShootSummary('Сана: имрӯз\nСоат: 19:00', { referenceNow: REF_NOW });
    expect(res1.date).toBe('2026-12-01');
    expect(res2.date).toBe('2026-12-01');
  });

  it('10. Распознаёт "завтра" и "фардо"', () => {
    const res1 = parseShootSummary('Дата: завтра\nВремя: 12:00', { referenceNow: REF_NOW });
    const res2 = parseShootSummary('Сана: фардо\nСоат: 12:00', { referenceNow: REF_NOW });
    expect(res1.date).toBe('2026-12-02');
    expect(res2.date).toBe('2026-12-02');
  });

  it('11. Распознаёт "послезавтра"', () => {
    const res = parseShootSummary('Когда: послезавтра\nВремя: 15:00', { referenceNow: REF_NOW });
    expect(res.date).toBe('2026-12-03');
  });

  it('12. Распознаёт день недели ("в пятницу", "ҷумъа") от вторника 1.12.2026 -> 4.12.2026', () => {
    const res1 = parseShootSummary('Когда: в пятницу\nВремя: 14:00', { referenceNow: REF_NOW });
    const res2 = parseShootSummary('Сана: ҷумъа\nСоат: 14:00', { referenceNow: REF_NOW });
    expect(res1.date).toBe('2026-12-04');
    expect(res2.date).toBe('2026-12-04');
  });

  it('13. Недавно прошедшая дата остаётся в этом году с предупреждением, давняя — уходит на следующий год', () => {
    const recent = parseShootSummary('Дата: 15.11\nВремя: 10:00', { referenceNow: REF_NOW });
    expect(recent.date).toBe('2026-11-15');
    expect(recent.dubiousFields).toContain('date');
    expect(recent.warnings.some((w) => w.includes('уже прошла'))).toBe(true);

    const far = parseShootSummary('Дата: 5.01\nВремя: 10:00', { referenceNow: REF_NOW });
    expect(far.date).toBe('2027-01-05');
    expect(far.warnings.some((w) => w.includes('2027'))).toBe(true);
  });

  it('14. Разбирает "завтра в 3" без двоеточия как завтра 15:00 с пометкой для проверки', () => {
    const res = parseShootSummary('Когда: завтра в 3\nЗаказчик: Алиф\nФормат: Интервью\nТема: Кредит\nАдрес: Рудаки 1', {
      referenceNow: REF_NOW,
    });
    expect(res.date).toBe('2026-12-02');
    expect(res.timeStart).toBe('15:00');
    expect(res.dubiousFields).toContain('timeStart');
  });

  it('15. Разбирает время через точку ("14.30") и "в 2 часа дня"', () => {
    const r1 = parseShootSummary('Время: 14.30', { referenceNow: REF_NOW });
    const r2 = parseShootSummary('Время: в 2 часа дня', { referenceNow: REF_NOW });
    expect(r1.timeStart).toBe('14:30');
    expect(r2.timeStart).toBe('14:00');
    expect(r2.dubiousFields).not.toContain('timeStart');
  });

  it('16. Разбирает диапазон времени ("с 14 до 16" и "14:00 - 16:30")', () => {
    const r1 = parseShootSummary('Время: с 14 до 16', { referenceNow: REF_NOW });
    const r2 = parseShootSummary('Время: 14:00 - 16:30', { referenceNow: REF_NOW });
    expect(r1.timeStart).toBe('14:00');
    expect(r1.timeEnd).toBe('16:00');
    expect(r2.timeStart).toBe('14:00');
    expect(r2.timeEnd).toBe('16:30');
  });

  it('17. Нормализует все форматы телефонов Таджикистана в +992 XX XXX XXXX', () => {
    const r1 = parseShootSummary('Тел: 992901234567', { referenceNow: REF_NOW });
    const r2 = parseShootSummary('Тел: 8992935551122', { referenceNow: REF_NOW });
    const r3 = parseShootSummary('Тел: +992 (88) 777-66-55', { referenceNow: REF_NOW });
    expect(r1.contactPhone).toBe('+992 90 123 4567');
    expect(r2.contactPhone).toBe('+992 93 555 1122');
    expect(r3.contactPhone).toBe('+992 88 777 6655');
  });

  it('18. Если в контакте два телефона — первый в contactPhone, второй в Примечания', () => {
    const res = parseShootSummary('Контакт: 444448888, 901234567 - Азиза PR', { referenceNow: REF_NOW });
    expect(res.contactPhone).toBe('+992 44 444 8888');
    expect(res.contactName).toBe('Азиза');
    expect(res.contactRole).toBe('PR-менеджер');
    expect(res.notes).toContain('+992 90 123 4567');
  });

  it('19. Неизвестные строки не теряются, а попадают в Примечания', () => {
    const input = `Формат: Репортаж
Заказчик: МегаФон
Тема: Новая вышка
Нужно взять дрон и разрешение на въезд
Пропуск оформлен на КПП-2`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW });
    expect(res.notes).toContain('Нужно взять дрон и разрешение на въезд');
    expect(res.notes).toContain('Пропуск оформлен на КПП-2');
  });

  it('20. Справочник объединяет "Зет Мобайл", "ZetMobile" и "ЗетМобайл" в одного заказчика', () => {
    const r1 = parseShootSummary('Заказчик: Зет Мобайл', { referenceNow: REF_NOW, dictionaries: DICTS });
    const r2 = parseShootSummary('Заказчик: ZetMobile', { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(r1.clientId).toBe(SEED.clients[0].id);
    expect(r1.client).toBe('ЗетМобайл');
    expect(r2.clientId).toBe(SEED.clients[0].id);
    expect(r2.client).toBe('ЗетМобайл');
  });

  it('21. Распознаёт нескольких авторов, оператора и съёмочную группу (Звук)', () => {
    const input = `Авторы: Субхон Джалилов, Мадина Саидова
Оператор: Фарход Каримов
Звук: Бахтиёр`;

    const res = parseShootSummary(input, { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.hosts).toEqual(['Субхон Джалилов', 'Мадина Саидова']);
    expect(res.hostIds).toEqual([SEED.people[0].id, SEED.people[2].id]);
    expect(res.operators).toEqual(['Фарход Каримов']);
    expect(res.operatorIds).toEqual([SEED.people[1].id]);
    expect(res.crew).toEqual([
      { name: 'Бахтиёр', role: 'Звук' },
    ]);
  });

  it('22. Выделяет ориентир после запятой и из отдельной строки', () => {
    const r1 = parseShootSummary('Адрес: Айни 12, ориентир: Сирк', { referenceNow: REF_NOW });
    const r2 = parseShootSummary('Адрес: Айни 12\nОриентир: Парк Рудаки', { referenceNow: REF_NOW });
    expect(r1.address).toBe('Айни 12');
    expect(r1.landmark).toBe('Сирк');
    expect(r2.address).toBe('Айни 12');
    expect(r2.landmark).toBe('Парк Рудаки');
  });

  it('23. Распознаёт нечёткое совпадение заказчика и предлагает объединение', () => {
    const res = parseShootSummary('Заказчик: ЗетМобайл Таджикистан', { referenceNow: REF_NOW, dictionaries: DICTS });
    expect(res.clientId).toBeNull();
    expect(res.clientMatchSuggestion?.name).toBe('ЗетМобайл');
    expect(res.dubiousFields).toContain('client');
  });

  it('24. При отсутствии обязательных полей подсвечивает сомнительные поля и помечает needsLlmFallback', () => {
    const input = 'Ребята, завтра в 3 снимаем какой-то ролик в центре, наберите 901234567';
    const res = parseShootSummary(input, { referenceNow: REF_NOW });
    expect(res.date).toBe('2026-12-02');
    expect(res.timeStart).toBe('15:00');
    expect(res.contactPhone).toBe('+992 90 123 4567');
    expect(res.rawText).toBe(input);
    expect(needsLlmFallback(res)).toBe(true);
    expect(res.dubiousFields).toEqual(expect.arrayContaining(['format', 'client', 'topic', 'address']));
  });

  it('25. Учитывает часовой пояс Asia/Dushanbe (UTC+5) для расчёта обратного отсчёта', () => {
    // 2026-12-01 12:15 UTC+5 -> to 14:30 UTC+5 = 2 h 15 min
    const noonDushanbe = new Date('2026-12-01T12:15:00+05:00');
    const cd = formatCountdown('2026-12-01', '14:30', noonDushanbe);
    expect(cd.label).toBe('через 2 ч 15 мин');
    expect(cd.diffMinutes).toBe(135);
  });

  it('26. Сохраняет пустой вход безопасно без падений', () => {
    const res = parseShootSummary('   ', { referenceNow: REF_NOW });
    expect(res.topic).toBe('');
    expect(res.date).toBeNull();
    expect(res.timeStart).toBe('');
    expect(needsLlmFallback(res)).toBe(true);
  });
});
