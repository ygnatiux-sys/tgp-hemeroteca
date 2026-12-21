/**
 * src/pages/api/agenda/search.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * GET /api/agenda/search?q=...&limit=8
 * Búsqueda RAG en Turso (`agenda_fts` + respaldo `agenda_items`) para /agenda
 * y para la herramienta del Copiloto de /estudio.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { APIRoute } from 'astro';
import { getAgendaEnv, isAgendaUiAuthorized } from '../../../lib/agenda/auth';
import { resolveTursoConfig, searchAgendaFts, tursoQuery } from '../../../lib/agenda/turso';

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
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.min(25, Math.max(1, Number(url.searchParams.get('limit') || 8)));
  const turso = resolveTursoConfig(env);

  let results = q ? await searchAgendaFts(turso, q, limit) : [];

  // Si FTS no arroja resultados o la consulta es vacía ("¿qué quedó pendiente?"), devolver pendientes recientes
  if (results.length === 0) {
    results = await tursoQuery(
      turso,
      `SELECT i.*, c.gemini_url, c.r2_md_key
       FROM agenda_items i
       LEFT JOIN agenda_chats c ON c.chat_id = i.chat_id
       WHERE i.estado IN ('LISTO_PARA_CODEAR', 'FALTA_REFINAMIENTO', 'SEMILLA_RECOMENDADA')
       ORDER BY i.score_total DESC, i.item_date DESC
       LIMIT ?`,
      [limit]
    );
  }

  return new Response(JSON.stringify({ ok: true, query: q, results }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};
