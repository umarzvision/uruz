// Supabase Edge Function: parse-summary
// Level-2 LLM fallback parser using Anthropic Claude API (key stays server-side in Secrets).
// Optional alternative: set OLLAMA_URL + OLLAMA_MODEL for self-hosted office server.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface ParseRequest {
  rawText: string;
  referenceDate: string; // YYYY-MM-DD in Asia/Dushanbe
  existingFormats?: string[];
  existingClients?: string[];
  existingPeople?: string[];
}

const SYSTEM_PROMPT = `Ты парсер текстовых саммари видеосъёмок для команды в Душанбе (часовой пояс Asia/Dushanbe, UTC+5).
Извлеки данные из произвольного текста (русский, таджикский или смешанный) и верни СТРОГО один JSON-объект без markdown и без пояснений:
{
  "format": string,
  "client": string,
  "topic": string,
  "hosts": string[],            // авторы
  "operators": string[],        // операторы
  "language": string,           // язык съёмки (напр. "Таджикский", "Русский")
  "crew": [{"name": string, "role": string}],
  "address": string,
  "landmark": string,
  "date": string | null,        // YYYY-MM-DD, ближайшая будущая дата от referenceDate
  "time_start": string,         // HH:MM (24ч) или ""
  "time_end": string,           // HH:MM (24ч) или ""
  "contact_phone": string,      // формат "+992 XX XXX XXXX" или ""
  "contact_name": string,
  "contact_role": string,
  "notes": string               // всё остальное, что не подошло к полям
}
Правила:
- Если имя клиента/формата/ведущего похоже на один из переданных справочников (например, "Зет Мобайл" / "ZetMobile" -> "ЗетМобайл"), используй каноническое написание из справочника.
- Ориентир в скобках отделяй от адреса в поле landmark.
- Ничего не выдумывай: если поля нет в тексте, оставь "" (или null для date, [] для массивов).`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // Verify authenticated team member
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Требуется авторизация' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userRes, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userRes?.user) {
      return new Response(JSON.stringify({ error: 'Недействительная сессия' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Разбор через платный API — только для участников команды, которые создают заявки
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userRes.user.id)
      .maybeSingle();
    if (!profile || !['admin', 'ad_manager', 'manager'].includes(profile.role)) {
      return new Response(JSON.stringify({ error: 'Недостаточно прав' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as ParseRequest;
    const rawText = String(body.rawText ?? '').trim();
    if (rawText.length > 6000) {
      return new Response(JSON.stringify({ error: 'Слишком длинный текст (максимум 6000 символов)' }), {
        status: 413,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const limitList = (list?: string[]) => (Array.isArray(list) ? list.slice(0, 150).map(String) : []);
    body.existingFormats = limitList(body.existingFormats);
    body.existingClients = limitList(body.existingClients);
    body.existingPeople = limitList(body.existingPeople);
    const referenceDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.referenceDate ?? ''))
      ? body.referenceDate
      : new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
    if (!rawText) {
      return new Response(JSON.stringify({ error: 'Пустой текст' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userPrompt = [
      `Сегодня (Asia/Dushanbe): ${referenceDate}`,
      body.existingFormats?.length ? `Известные форматы: ${body.existingFormats.join(', ')}` : '',
      body.existingClients?.length ? `Известные заказчики: ${body.existingClients.join(', ')}` : '',
      body.existingPeople?.length ? `Известные ведущие/сотрудники: ${body.existingPeople.join(', ')}` : '',
      `\nТекст саммари:\n${rawText}`,
    ]
      .filter(Boolean)
      .join('\n');

    const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');
    const ollamaUrl = Deno.env.get('OLLAMA_URL');

    let jsonText = '';
    let provider = 'claude';

    if (anthropicKey) {
      // Для извлечения полей хватает быстрой и дешёвой модели; переопределяется секретом ANTHROPIC_MODEL
      const model = Deno.env.get('ANTHROPIC_MODEL') || 'claude-haiku-5-5';
      const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1200,
          temperature: 0,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });

      if (!claudeRes.ok) {
        const errBody = await claudeRes.text();
        console.error('Claude API error', claudeRes.status, errBody);
        throw new Error(`Claude API недоступен (код ${claudeRes.status})`);
      }

      const claudeJson = await claudeRes.json();
      jsonText = claudeJson?.content?.[0]?.text ?? '';
    } else if (ollamaUrl) {
      provider = 'ollama';
      const model = Deno.env.get('OLLAMA_MODEL') || 'qwen2.5:7b';
      const ollamaRes = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          format: 'json',
          options: { temperature: 0 },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!ollamaRes.ok) {
        throw new Error(`Ollama error (${ollamaRes.status})`);
      }
      const ollamaJson = await ollamaRes.json();
      jsonText = ollamaJson?.message?.content ?? '';
    } else {
      return new Response(
        JSON.stringify({
          error: 'На сервере не настроен ANTHROPIC_API_KEY (или OLLAMA_URL)',
        }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Extract JSON safely even if wrapped in code fences
    const match = jsonText.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('LLM не вернул корректный JSON');
    }
    const parsed = JSON.parse(match[0]);

    return new Response(JSON.stringify({ parsed, provider }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Ошибка разбора ИИ' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
