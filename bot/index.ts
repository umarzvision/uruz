/**
 * Anjom Telegram Bot (для запуска на офисном сервере).
 * Пересылаете боту текстовое саммари — он разбирает его локальным парсером
 * (и при необходимости Claude API / Ollama) и присылает карточку с кнопками:
 * «Сохранить», «В черновик», «Править в Anjom», «Отмена».
 */

import { createClient } from '@supabase/supabase-js';
import { needsLlmFallback, parseShootSummary } from '../src/lib/parser';
import { normalizeTjPhone } from '../src/lib/phone';
import { normalizeEntityKey } from '../src/lib/storage';
import { getDushanbeParts } from '../src/lib/time';
import type { ParsedShootDraft } from '../src/types/domain';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
const APP_URL = (process.env.APP_URL?.trim() || 'https://ustokhona.github.io/anjom/').replace(/\/$/, '');
const ALLOWED_IDS = new Set(
  (process.env.ALLOWED_TELEGRAM_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

if (!BOT_TOKEN || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Ошибка: задайте TELEGRAM_BOT_TOKEN, SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY в .env');
  process.exit(1);
}

if (ALLOWED_IDS.size === 0) {
  console.warn(
    'Внимание: ALLOWED_TELEGRAM_IDS пуст — бот никому не даст сохранять съёмки (он пишет в базу с service-ключом). ' +
      'Каждому, кто напишет боту, он покажет его Telegram ID для добавления в список.'
  );
}

function isAllowed(userId: string): boolean {
  return ALLOWED_IDS.has(userId);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
const pendingDrafts = new Map<string, ParsedShootDraft>();

async function tg(method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function fetchDictionaries() {
  const [{ data: formats }, { data: clients }, { data: people }, { data: contacts }] = await Promise.all([
    supabase.from('formats').select('*'),
    supabase.from('clients').select('*'),
    supabase.from('people').select('*'),
    supabase.from('contacts').select('*'),
  ]);
  return {
    formats: formats ?? [],
    clients: clients ?? [],
    people: people ?? [],
    contacts: contacts ?? [],
  };
}

async function refineWithLlmIfNeeded(
  rawText: string,
  draft: ParsedShootDraft,
  dicts: Awaited<ReturnType<typeof fetchDictionaries>>
): Promise<ParsedShootDraft> {
  if (!needsLlmFallback(draft)) return draft;
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const ollamaUrl = process.env.OLLAMA_URL?.trim();
  if (!anthropicKey && !ollamaUrl) return draft;

  const today = getDushanbeParts().dateStr;
  const prompt = `Сегодня (Asia/Dushanbe): ${today}
Форматы: ${dicts.formats.map((f) => f.name).join(', ')}
Заказчики: ${dicts.clients.map((c) => c.name).join(', ')}
Ведущие: ${dicts.people.map((p) => p.full_name).join(', ')}

Верни СТРОГО JSON с полями format, client, topic, hosts (array авторы), operators (array операторы), language (строка: Таджикский/Русский/...), address, landmark, date (YYYY-MM-DD), time_start (HH:MM), contact_phone (+992 XX XXX XXXX), contact_name, contact_role, notes:\n${rawText}`;

  try {
    let rawJson = '';
    if (anthropicKey) {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
          max_tokens: 1200,
          temperature: 0,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      const j = await r.json();
      rawJson = j?.content?.[0]?.text || '';
    } else if (ollamaUrl) {
      const r = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || 'qwen2.5:7b',
          stream: false,
          format: 'json',
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      const j = await r.json();
      rawJson = j?.message?.content || '';
    }

    const match = rawJson.match(/\{[\s\S]*\}/);
    if (!match) return draft;
    const p = JSON.parse(match[0]);
    return {
      ...draft,
      format: p.format || draft.format,
      client: p.client || draft.client,
      topic: p.topic || draft.topic,
      hosts: Array.isArray(p.hosts) && p.hosts.length ? p.hosts : draft.hosts,
      operators: Array.isArray(p.operators) && p.operators.length ? p.operators : draft.operators,
      language: p.language || draft.language,
      address: p.address || draft.address,
      landmark: p.landmark || draft.landmark,
      date: p.date || draft.date,
      timeStart: p.time_start || draft.timeStart,
      contactPhone: normalizeTjPhone(p.contact_phone || draft.contactPhone),
      contactName: p.contact_name || draft.contactName,
      contactRole: p.contact_role || draft.contactRole,
      notes: p.notes || draft.notes,
      usedFallback: true,
    };
  } catch {
    return draft;
  }
}

function formatPreviewCard(d: ParsedShootDraft): string {
  const lines = [
    `🎬 <b>Формат:</b> ${escapeHtml(d.format || '—')}`,
    `🏢 <b>Заказчик:</b> ${escapeHtml(d.client || '—')}`,
    `📌 <b>Тема:</b> ${escapeHtml(d.topic || '—')}`,
    `✍️ <b>Автор:</b> ${escapeHtml(d.hosts.join(', ') || '—')}`,
    `🎥 <b>Оператор:</b> ${escapeHtml((d.operators ?? []).join(', ') || '—')}`,
    `🗣 <b>Язык:</b> ${escapeHtml(d.language || '—')}`,
    `📍 <b>Адрес:</b> ${escapeHtml(d.address || '—')}${d.landmark ? ` (ориентир ${escapeHtml(d.landmark)})` : ''}`,
    `📅 <b>Дата:</b> ${d.date || '—'} ${d.timeStart ? `в ${d.timeStart}` : ''}`,
    `📞 <b>Контакт:</b> ${escapeHtml([d.contactPhone, d.contactName, d.contactRole].filter(Boolean).join(' — ') || '—')}`,
  ];
  if (d.notes) lines.push(`📝 <b>Примечания:</b> ${escapeHtml(d.notes)}`);
  if (d.warnings.length) lines.push(`\n⚠️ ${d.warnings.join('; ')}`);
  return lines.join('\n');
}

async function saveDraftToSupabase(d: ParsedShootDraft, asDraft: boolean) {
  const dicts = await fetchDictionaries();

  // Format
  let formatId = d.formatId;
  let checklist: string[] = [];
  if (!formatId && d.format) {
    const found = dicts.formats.find((f) => normalizeEntityKey(f.name) === normalizeEntityKey(d.format));
    if (found) {
      formatId = found.id;
      checklist = found.default_checklist ?? [];
    } else {
      const { data: ins } = await supabase
        .from('formats')
        .insert({ name: d.format, color: '#F97316', default_checklist: [] })
        .select()
        .single();
      formatId = ins?.id ?? null;
    }
  } else if (formatId) {
    checklist = dicts.formats.find((f) => f.id === formatId)?.default_checklist ?? [];
  }

  // Client
  let clientId = d.clientId;
  if (!clientId && d.client) {
    const key = normalizeEntityKey(d.client);
    const found = dicts.clients.find((c) => c.normalized_name === key);
    if (found) {
      clientId = found.id;
    } else {
      const { data: ins } = await supabase
        .from('clients')
        .insert({ name: d.client, normalized_name: key })
        .select()
        .single();
      clientId = ins?.id ?? null;
    }
  }

  // Authors (host_ids)
  const hostIds: string[] = [];
  for (const hName of d.hosts) {
    const key = normalizeEntityKey(hName);
    const found = dicts.people.find((p) => normalizeEntityKey(p.full_name) === key);
    if (found) {
      hostIds.push(found.id);
    } else {
      const { data: ins } = await supabase
        .from('people')
        .insert({ full_name: hName, role_label: 'Автор', is_host: true, is_operator: false })
        .select()
        .single();
      if (ins?.id) hostIds.push(ins.id);
    }
  }

  // Operators (operator_ids)
  const operatorIds: string[] = [];
  for (const oName of d.operators ?? []) {
    const key = normalizeEntityKey(oName);
    const found = dicts.people.find((p) => normalizeEntityKey(p.full_name) === key);
    if (found) {
      operatorIds.push(found.id);
    } else {
      const { data: ins } = await supabase
        .from('people')
        .insert({ full_name: oName, role_label: 'Оператор', is_host: false, is_operator: true })
        .select()
        .single();
      if (ins?.id) operatorIds.push(ins.id);
    }
  }

  // Contact
  let contactId = d.contactId;
  if (!contactId && (d.contactPhone || d.contactName)) {
    const phone = normalizeTjPhone(d.contactPhone);
    const found = phone ? dicts.contacts.find((c) => normalizeTjPhone(c.phone) === phone) : null;
    if (found) {
      contactId = found.id;
    } else {
      const { data: ins } = await supabase
        .from('contacts')
        .insert({
          client_id: clientId,
          name: d.contactName || 'Контакт',
          role: d.contactRole || '',
          phone,
        })
        .select()
        .single();
      contactId = ins?.id ?? null;
    }
  }

  const today = getDushanbeParts().dateStr;
  const status = asDraft ? 'draft' : d.date === today ? 'today' : 'confirmed';

  const { data: shoot, error } = await supabase
    .from('shoots')
    .insert({
      format_id: formatId,
      client_id: clientId,
      topic: d.topic || 'Без темы (из Telegram)',
      host_ids: hostIds,
      operator_ids: operatorIds,
      language: d.language || '',
      crew: d.crew,
      address: d.address,
      landmark: d.landmark,
      date: d.date,
      time_start: d.timeStart,
      time_end: d.timeEnd,
      contact_id: contactId,
      status,
      priority: 'normal',
      importance: 'normal',
      checklist: checklist.map((text, idx) => ({ id: `chk-${Date.now()}-${idx}`, text, done: false })),
      notes: d.notes,
      raw_text: d.rawText,
    })
    .select()
    .single();

  if (error) throw error;

  await supabase.from('shoot_history').insert({
    shoot_id: shoot.id,
    changed_by_name: 'Telegram-бот',
    action: asDraft ? 'created_draft' : 'created',
    changes: { source: 'telegram' },
  });

  return shoot;
}

async function poll() {
  let offset = 0;
  console.log('Anjom Telegram Bot запущен (long polling)…');
  while (true) {
    try {
      const data = await tg('getUpdates', { offset, timeout: 25 });
      if (!data.ok || !Array.isArray(data.result)) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }

      for (const update of data.result) {
        offset = update.update_id + 1;

        if (update.message?.text) {
          const msg = update.message;
          const userId = String(msg.from?.id || '');
          if (!isAllowed(userId)) {
            await tg('sendMessage', {
              chat_id: msg.chat.id,
              text: `Доступ ограничен. Ваш Telegram ID: ${userId}. Попросите админа добавить его в ALLOWED_TELEGRAM_IDS.`,
            });
            continue;
          }

          if (msg.text === '/start') {
            await tg('sendMessage', {
              chat_id: msg.chat.id,
              text: 'Привет! Перешлите мне саммари съёмки — я разберу его и покажу карточку для сохранения в Anjom.',
            });
            continue;
          }

          const dicts = await fetchDictionaries();
          let draft = parseShootSummary(msg.text, { dictionaries: dicts });
          draft = await refineWithLlmIfNeeded(msg.text, draft, dicts);

          const draftId = `${msg.chat.id}_${msg.message_id}`;
          pendingDrafts.set(draftId, draft);

          const editUrl = `${APP_URL}/?share=1&text=${encodeURIComponent(msg.text)}`;
          await tg('sendMessage', {
            chat_id: msg.chat.id,
            text: formatPreviewCard(draft),
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ Сохранить', callback_data: `save:${draftId}` },
                  { text: '📝 В черновик', callback_data: `draft:${draftId}` },
                ],
                [
                  { text: '✏️ Править в Anjom', url: editUrl },
                  { text: '🗑 Отмена', callback_data: `cancel:${draftId}` },
                ],
              ],
            },
          });
        } else if (update.callback_query) {
          const cb = update.callback_query;
          if (!isAllowed(String(cb.from?.id || ''))) {
            await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Доступ ограничен' });
            continue;
          }
          const [action, draftId] = String(cb.data || '').split(':');
          const draft = pendingDrafts.get(draftId);

          if (action === 'cancel') {
            pendingDrafts.delete(draftId);
            await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Отменено' });
            await tg('editMessageReplyMarkup', {
              chat_id: cb.message.chat.id,
              message_id: cb.message.message_id,
              reply_markup: { inline_keyboard: [] },
            });
            continue;
          }

          if (!draft) {
            await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Черновик устарел' });
            continue;
          }

          try {
            const shoot = await saveDraftToSupabase(draft, action === 'draft');
            pendingDrafts.delete(draftId);
            await tg('answerCallbackQuery', {
              callback_query_id: cb.id,
              text: action === 'draft' ? 'Сохранено как черновик' : 'Съёмка сохранена!',
            });
            await tg('editMessageText', {
              chat_id: cb.message.chat.id,
              message_id: cb.message.message_id,
              text: `${formatPreviewCard(draft)}\n\n✅ <b>${
                action === 'draft' ? 'Сохранено как черновик' : 'Добавлено в Anjom'
              }</b>`,
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [[{ text: 'Открыть Anjom', url: APP_URL }]],
              },
            });
            console.log('Saved shoot from Telegram:', shoot.id);
          } catch (err) {
            await tg('answerCallbackQuery', {
              callback_query_id: cb.id,
              text: 'Ошибка сохранения',
              show_alert: true,
            });
            console.error(err);
          }
        }
      }
    } catch (err) {
      console.error('Polling error:', err);
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}

poll();
