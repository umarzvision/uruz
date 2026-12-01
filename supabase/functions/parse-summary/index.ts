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

    const body = (await req.json()) as ParseRequest;
    const rawText = (body.rawText ?? '').trim();
    if (!rawText) {
      return new Response(JSON.stringify({ error: 'Пустой текст' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userPrompt = [
      `Сегодня (Asia/Dushanbe): ${body.referenceDate}`,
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
      const model = Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-4-20250514';
      const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model,
          max_tokens: 700,
          temperature: 0,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });

      if (!claudeRes.ok) {
        const errBody = await claudeRes.text();
        throw new Error(`Claude API error (${claudeRes.status}): ${errBody}`);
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
