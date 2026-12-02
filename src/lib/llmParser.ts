import type { ParsedShootDraft } from '../types/domain';
import { parseShootSummary, type ParserDictionaries } from './parser';
import { normalizeTjPhone } from './phone';
import { normalizeEntityKey } from './storage';
import { getSupabaseClient } from './supabase';
import { getDushanbeParts } from './time';

interface LlmParsedPayload {
  format?: string;
  client?: string;
  topic?: string;
  hosts?: string[];
  operators?: string[];
  language?: string;
  crew?: Array<{ name: string; role: string }>;
  address?: string;
  landmark?: string;
  date?: string | null;
  time_start?: string;
  time_end?: string;
  contact_phone?: string;
  contact_name?: string;
  contact_role?: string;
  notes?: string;
}

export async function parseWithClaudeFallback(
  rawText: string,
  dictionaries: ParserDictionaries,
  referenceNow: Date = new Date()
): Promise<{ draft: ParsedShootDraft; error: string | null }> {
  const baseDraft = parseShootSummary(rawText, { referenceNow, dictionaries });
  const supabase = getSupabaseClient();

  if (!supabase) {
    return {
      draft: baseDraft,
      error: 'Подключите Supabase и Edge Function parse-summary для разбора через Claude API',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      draft: baseDraft,
      error: 'Нет сети — используется локальный разбор по правилам',
    };
  }

  try {
    const referenceDate = getDushanbeParts(referenceNow).dateStr;
    const { data, error } = await supabase.functions.invoke('parse-summary', {
      body: {
        rawText,
        referenceDate,
        existingFormats: (dictionaries.formats ?? []).map((f) => f.name),
        existingClients: (dictionaries.clients ?? []).map((c) => c.name),
        existingPeople: (dictionaries.people ?? []).map((p) => p.full_name),
      },
    });

    if (error) {
      // У FunctionsHttpError тело ответа лежит в error.context — достаём понятный текст ошибки
      let message = '';
      const ctx = (error as { context?: unknown }).context;
      if (ctx && typeof (ctx as Response).json === 'function') {
        try {
          const body = (await (ctx as Response).clone().json()) as { error?: string };
          message = body?.error ?? '';
        } catch {
          // ответ не JSON
        }
      }
      return {
        draft: baseDraft,
        error: `ИИ-разбор недоступен: ${message || error.message || 'ошибка сервера'}. Поля заполнены локальным разбором — проверьте их.`,
      };
    }

    const parsed = (data as { parsed?: LlmParsedPayload; error?: string })?.parsed;
    if (!parsed) {
      return {
        draft: baseDraft,
        error: (data as { error?: string })?.error || 'Пустой ответ от ИИ-парсера',
      };
    }

    const formatText = (parsed.format || baseDraft.format || '').trim();
    const matchedFormat = (dictionaries.formats ?? []).find(
      (f) => normalizeEntityKey(f.name) === normalizeEntityKey(formatText)
    );

    const clientText = (parsed.client || baseDraft.client || '').trim();
    const matchedClient = (dictionaries.clients ?? []).find(
      (c) => (c.normalized_name || normalizeEntityKey(c.name)) === normalizeEntityKey(clientText)
    );

    const hosts = Array.isArray(parsed.hosts) && parsed.hosts.length > 0
      ? parsed.hosts.map((h) => h.trim()).filter(Boolean)
      : baseDraft.hosts;
    const hostIds = hosts
      .map((name) =>
        (dictionaries.people ?? []).find(
          (p) => normalizeEntityKey(p.full_name) === normalizeEntityKey(name)
        )?.id
      )
      .filter((id): id is string => Boolean(id));

    const operators = Array.isArray(parsed.operators) && parsed.operators.length > 0
      ? parsed.operators.map((o) => o.trim()).filter(Boolean)
      : baseDraft.operators;
    const operatorIds = operators
      .map((name) =>
        (dictionaries.people ?? []).find(
          (p) => normalizeEntityKey(p.full_name) === normalizeEntityKey(name)
        )?.id
      )
      .filter((id): id is string => Boolean(id));

    const contactPhone = normalizeTjPhone(parsed.contact_phone || baseDraft.contactPhone || '');
    const matchedContact = contactPhone
      ? (dictionaries.contacts ?? []).find((c) => normalizeTjPhone(c.phone) === contactPhone)
      : undefined;

    const merged: ParsedShootDraft = {
      format: matchedFormat?.name ?? formatText,
      formatId: matchedFormat?.id ?? null,
      client: matchedClient?.name ?? clientText,
      clientId: matchedClient?.id ?? null,
      clientMatchSuggestion: null,
      topic: (parsed.topic || baseDraft.topic || '').trim(),
      hosts,
      hostIds,
      operators,
      operatorIds,
      language: (parsed.language || baseDraft.language || '').trim(),
      crew:
        Array.isArray(parsed.crew) && parsed.crew.length > 0
          ? parsed.crew
          : baseDraft.crew,
      address: (parsed.address || baseDraft.address || '').trim(),
      landmark: (parsed.landmark || baseDraft.landmark || '').trim(),
      date: parsed.date || baseDraft.date,
      timeStart: parsed.time_start || baseDraft.timeStart,
      timeEnd: parsed.time_end || baseDraft.timeEnd,
      contactPhone,
      contactName: (parsed.contact_name || baseDraft.contactName || '').trim(),
      contactRole: (parsed.contact_role || baseDraft.contactRole || '').trim(),
      contactId: matchedContact?.id ?? null,
      notes: (parsed.notes || baseDraft.notes || '').trim(),
      rawText,
      dubiousFields: [],
      warnings: ['Распознано с помощью Claude AI — проверьте поля перед сохранением'],
      usedFallback: true,
    };

    if (!merged.date) merged.dubiousFields.push('date');
    if (!merged.timeStart) merged.dubiousFields.push('timeStart');
    if (!merged.topic) merged.dubiousFields.push('topic');

    return { draft: merged, error: null };
  } catch (err) {
    return {
      draft: baseDraft,
      error: err instanceof Error ? err.message : 'Не удалось связаться с Claude API',
    };
  }
}
