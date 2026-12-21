/**
 * src/pages/api/agenda/ingest.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * POST /api/agenda/ingest (prerender = false)
 * Recibe un chat capturado desde la extensión Chrome MV3 (gemini.google.com)
 * autenticado por cabecera `X-Agenda-Token` y guarda el paquete crudo en el
 * bucket R2 privado `AGENDA_R2` (`tgp-agenda-private`) bajo `agenda-inbox/`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { APIRoute } from 'astro';
import {
  AGENDA_CORS_HEADERS,
  getAgendaEnv,
  getAgendaR2Bucket,
  isAgendaTokenAuthorized,
} from '../../../lib/agenda/auth';

export const prerender = false;

export const OPTIONS: APIRoute = async () => {
  return new Response(null, { status: 204, headers: AGENDA_CORS_HEADERS });
};

function sanitizeChatId(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  return clean || `chat_${Date.now()}`;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = getAgendaEnv(locals);

  if (!isAgendaTokenAuthorized(request, env)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized: X-Agenda-Token inválido' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...AGENDA_CORS_HEADERS },
    });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'JSON inválido' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...AGENDA_CORS_HEADERS },
    });
  }

  const messages = Array.isArray(body?.messages)
    ? body.messages
        .map((m: any) => ({
          role: m?.role === 'user' ? 'user' : 'model',
          text: String(m?.text || '').trim(),
        }))
        .filter((m: any) => m.text.length > 0)
    : [];

  if (messages.length === 0) {
    return new Response(JSON.stringify({ ok: false, error: 'El chat no contiene mensajes válidos' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...AGENDA_CORS_HEADERS },
    });
  }

  const capturedAt = new Date().toISOString();
  const chatDate =
    typeof body.chat_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.chat_date)
      ? body.chat_date
      : capturedAt.slice(0, 10);

  const chatId = sanitizeChatId(body.chat_id || '');
  const geminiUrl = String(body.gemini_url || `https://gemini.google.com/app/${chatId}`).trim();
  const titleRaw = String(body.title_raw || '').trim() || `Chat Gemini ${chatId}`;

  const payload = {
    chat_id: chatId,
    gemini_url: geminiUrl,
    title_raw: titleRaw,
    chat_date: chatDate,
    captured_at: capturedAt,
    content_hash: body.content_hash ? String(body.content_hash) : undefined,
    messages,
  };

  const r2Key = `agenda-inbox/${chatDate}_${chatId}.json`;
  const r2 = getAgendaR2Bucket(locals);

  if (!r2) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Binding privado AGENDA_R2 (tgp-agenda-private) no disponible en este runtime.',
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json', ...AGENDA_CORS_HEADERS },
      }
    );
  }

  await r2.put(r2Key, JSON.stringify(payload, null, 2), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });

  return new Response(
    JSON.stringify({
      ok: true,
      key: r2Key,
      chat_id: chatId,
      turn_count: messages.length,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...AGENDA_CORS_HEADERS },
    }
  );
};
