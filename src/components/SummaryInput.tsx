import { useState } from 'preact/hooks';
import { addDaysToDateStr, getDushanbeParts } from '../lib/time';
import { useI18n, type Lang } from '../lib/i18n';

interface SummaryInputProps {
  id: string;
  value: string;
  onInput: (value: string) => void;
  placeholder: string;
  /** Показывать строку «Оператор» в примере (у админа есть, у рекламного менеджера — нет) */
  withOperator?: boolean;
  rows?: number;
  autoFocus?: boolean;
  textareaClass?: string;
  toolbarExtra?: preact.ComponentChildren;
}

export function buildExampleSummary(withOperator: boolean, lang: Lang = 'ru'): string {
  const tomorrow = addDaysToDateStr(getDushanbeParts().dateStr, 1);
  const [, m, d] = tomorrow.split('-');
  if (lang === 'tg') {
    return [
      'Формат: Дежурный по городу',
      'Фармоишгар: ЗетМобайл',
      'Мавзӯъ: Аксияи «Чархи иқбол»',
      'Муаллиф: Субхон Джалилов',
      ...(withOperator ? ['Оператор: Фарход Каримов'] : []),
      'Забон: Тоҷикӣ',
      'Суроға: Айнӣ, 50/2, БЦ Созидание (ориентир Ёрии таъҷилӣ)',
      `Сана: ${Number(d)}.${m}`,
      'Вақт: 14:30',
      'Тамос: 444448888 - Азиза пиар-менеҷер',
    ].join('\n');
  }
  return [
    'Формат: Дежурный по городу',
    'Заказчик: ЗетМобайл',
    'Тема: Акция «Чархи иқбол»',
    'Автор: Субхон Джалилов',
    ...(withOperator ? ['Оператор: Фарход Каримов'] : []),
    'Язык: Таджикский',
    'Адрес: Айни, 50/2, БЦ Созидание (ориентир Скорая)',
    `Дата: ${Number(d)}.${m}`,
    'Время: 14:30',
    'Контакт: 444448888 - Азиза пиар-менеджер',
  ].join('\n');
}

/**
 * Поле для саммари с вкладками «Заполнить» / «Пример».
 * Пример открывается отдельно и не затирает то, что человек уже написал;
 * его можно скопировать и вставить, если удобнее править готовый текст.
 */
export function SummaryInput({
  id,
  value,
  onInput,
  placeholder,
  withOperator = true,
  rows = 9,
  autoFocus,
  textareaClass = '',
  toolbarExtra,
}: SummaryInputProps) {
  const [tab, setTab] = useState<'write' | 'example'>('write');
  const [copied, setCopied] = useState(false);
  const { lang, t } = useI18n();
  const example = buildExampleSummary(withOperator, lang);

  const copyExample = async () => {
    try {
      await navigator.clipboard.writeText(example);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Буфер обмена недоступен — пример всё равно можно выделить и скопировать вручную
      const el = document.getElementById(`${id}-example`);
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
  };

  return (
    <div class="summary-input">
      <div class="summary-input-bar">
        <div class="segmented segmented--compact" role="tablist" aria-label="Режим поля">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'write'}
            class={`seg-btn ${tab === 'write' ? 'is-active' : ''}`}
            onClick={() => setTab('write')}
          >
            ✏️ {t('Заполнить')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'example'}
            class={`seg-btn ${tab === 'example' ? 'is-active' : ''}`}
            onClick={() => setTab('example')}
          >
            👀 {t('Пример')}
          </button>
        </div>
        {tab === 'write' && toolbarExtra}
      </div>

      {tab === 'write' ? (
        <>
          <label class="visually-hidden" for={id}>
            Текст саммари
          </label>
          <textarea
            id={id}
            class={`summary-textarea ${textareaClass}`}
            rows={rows}
            value={value}
            onInput={(e) => onInput((e.target as HTMLTextAreaElement).value)}
            placeholder={placeholder}
            autoFocus={autoFocus}
          />
        </>
      ) : (
        <div class="summary-example" role="tabpanel">
          <pre id={`${id}-example`} class={`summary-example-text ${textareaClass}`}>
            {example}
          </pre>
          <div class="summary-example-actions">
            <button type="button" class="btn btn-sm btn-secondary" onClick={copyExample}>
              {copied ? `✓ ${t('Скопировано')}` : `📋 ${t('Копировать пример')}`}
            </button>
            <button type="button" class="btn btn-sm btn-primary" onClick={() => setTab('write')}>
              ← {t('Вернуться и заполнить')}
            </button>
          </div>
          <p class="meta-muted summary-example-note">
            {t(
              'Строки можно писать в любом порядке и без меток — Anjom разберёт сам. Ваш текст во вкладке «Заполнить» сохранён.'
            )}
          </p>
        </div>
      )}
    </div>
  );
}
