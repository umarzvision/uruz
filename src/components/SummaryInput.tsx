import { useRef, useState } from 'preact/hooks';
import { addDaysToDateStr, getDushanbeParts } from '../lib/time';
import { useI18n, type Lang } from '../lib/i18n';
import { Icon } from './Icons';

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

/**
 * Слой подсказок под полем: набранные строки — прозрачной копией (чтобы совпали переносы),
 * пустые строки и ещё не начатые — полупрозрачной подсказкой своей строки.
 */
function renderGhost(value: string, placeholder: string) {
  const hints = placeholder.split('\n');
  const lines = value.split('\n');
  const total = Math.max(lines.length, hints.length);
  const out = [];
  for (let i = 0; i < total; i++) {
    const line = i < lines.length ? lines[i] : '';
    if (line.trim()) {
      out.push(
        <span key={i} class="ghost-typed">
          {line}
        </span>
      );
    } else {
      out.push(
        <span key={i} class="ghost-hint">
          {line}
          {hints[i] ?? ''}
        </span>
      );
    }
    if (i < total - 1) out.push('\n');
  }
  // Пробел в конце, чтобы последняя пустая строка тоже имела высоту
  out.push(' ');
  return out;
}

/**
 * Если человек заполнял по подсказкам и писал только значения без меток («Интервью»),
 * подставляем метку из подсказки этой строки («Формат: Интервью»), чтобы разбор понял поле.
 */
export function applyTemplateLabels(text: string, placeholder: string): string {
  const hints = placeholder.split('\n').map((h) => h.trim()).filter(Boolean);
  const lines = text.split('\n');
  const labelRe = /^\s*[A-Za-zА-Яа-яЁёҒғӢӣҚқӮӯҲҳҶҷ][^:\d]{0,30}:/;
  if (lines.length > hints.length + 1) return text;
  const labeled = lines.filter((l) => labelRe.test(l)).length;
  if (labeled >= Math.max(2, Math.ceil(lines.filter((l) => l.trim()).length / 2))) return text;
  return lines
    .map((line, i) => (line.trim() && !labelRe.test(line) && hints[i] ? `${hints[i]} ${line.trim()}` : line))
    .join('\n');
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
      'Суроға: Айнӣ, 50/2, БЦ Созидание (нишонӣ: Ёрии таъҷилӣ)',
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
  const ghostRef = useRef<HTMLDivElement>(null);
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
        <div class="segmented segmented--compact" role="tablist" aria-label={t('Режим поля')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'write'}
            class={`seg-btn ${tab === 'write' ? 'is-active' : ''}`}
            onClick={() => setTab('write')}
          >
            <Icon name="edit" /> {t('Заполнить')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'example'}
            class={`seg-btn ${tab === 'example' ? 'is-active' : ''}`}
            onClick={() => setTab('example')}
          >
            <Icon name="eye" /> {t('Пример')}
          </button>
        </div>
        {tab === 'write' && toolbarExtra}
      </div>

      {tab === 'write' ? (
        <>
          <label class="visually-hidden" for={id}>
            {t('Текст саммари')}
          </label>
          <div class="ghost-field">
            {/* Подсказки по строкам: исчезает только та, в строке которой уже есть текст */}
            <div ref={ghostRef} class={`summary-textarea ghost-overlay ${textareaClass}`} aria-hidden="true">
              {renderGhost(value, placeholder)}
            </div>
            <textarea
              id={id}
              class={`summary-textarea ghost-input ${textareaClass}`}
              rows={rows}
              value={value}
              onInput={(e) => onInput((e.target as HTMLTextAreaElement).value)}
              onScroll={(e) => {
                if (ghostRef.current) ghostRef.current.scrollTop = (e.target as HTMLTextAreaElement).scrollTop;
              }}
              aria-description={placeholder.replace(/\n/g, ', ')}
              autoFocus={autoFocus}
            />
          </div>
        </>
      ) : (
        <div class="summary-example" role="tabpanel">
          <pre id={`${id}-example`} class={`summary-example-text ${textareaClass}`}>
            {example}
          </pre>
          <div class="summary-example-actions">
            <button type="button" class="btn btn-sm btn-secondary" onClick={copyExample}>
              {copied ? (
                <><Icon name="check" /> {t('Скопировано')}</>
              ) : (
                <><Icon name="clipboard" /> {t('Копировать пример')}</>
              )}
            </button>
            <button type="button" class="btn btn-sm btn-primary" onClick={() => setTab('write')}>
              ← {t('Вернуться и заполнить')}
            </button>
          </div>
          <p class="meta-muted summary-example-note">
            {t(
              'Строки можно писать в любом порядке и без меток — uRuz разберёт сам. Ваш текст во вкладке «Заполнить» сохранён.'
            )}
          </p>
        </div>
      )}
    </div>
  );
}
