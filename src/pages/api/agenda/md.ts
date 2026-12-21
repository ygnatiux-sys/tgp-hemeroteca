/**
 * src/pages/api/agenda/md.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * GET /api/agenda/md?key=agenda-chats/YYYY/MM/archivo.md
 * Devuelve el Markdown literal resguardado en el bucket privado AGENDA_R2
 * para el modal lateral "[Ver RAG literal]" de /agenda.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { APIRoute } from 'astro';
import { getAgendaEnv, getAgendaR2Bucket, isAgendaUiAuthorized } from '../../../lib/agenda/auth';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

export const GET: APIRoute = async ({ request, locals, cookies }) => {
  const env = getAgendaEnv(locals);
  if (!isAgendaUiAuthorized(request, cookies, env)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const url = new URL(request.url);
  const key = (url.searchParams.get('key') || '').trim();
  if (!key || !key.startsWith('agenda-chats/') || key.includes('..')) {
    return new Response(JSON.stringify({ ok: false, error: 'Clave R2 inválida' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const r2 = getAgendaR2Bucket(locals);
  if (!r2) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Binding privado AGENDA_R2 no disponible en este runtime.' }),
      { status: 503, headers: JSON_HEADERS }
    );
  }

  const obj = await r2.get(key);
  if (!obj) {
    return new Response(JSON.stringify({ ok: false, error: 'Documento Markdown no encontrado en R2' }), {
      status: 404,
      headers: JSON_HEADERS,
    });
  }

  const markdown = await obj.text();
  return new Response(JSON.stringify({ ok: true, key, markdown }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};
