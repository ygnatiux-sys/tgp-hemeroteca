/**
 * src/pages/api/agenda/items.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * GET    /api/agenda/items  -> lista fichas (con filtros opcionales ramo/estado/q)
 * PATCH  /api/agenda/items  -> marca HECHO/ARCHIVADO o promueve desde Rubro 00 HITL (sincroniza agenda_fts)
 * DELETE /api/agenda/items  -> descarta/elimina en cascada (agenda_fts + agenda_chunks + agenda_items)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { APIRoute } from 'astro';
import { getAgendaEnv, isAgendaUiAuthorized } from '../../../lib/agenda/auth';
import {
  deleteAgendaItemCascade,
  resolveTursoConfig,
  tursoQuery,
  updateAgendaItemStateAndSyncFts,
  type AgendaEstado,
  type RamoCode,
} from '../../../lib/agenda/turso';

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
  const ramo = (url.searchParams.get('ramo') || '').trim();
  const estado = (url.searchParams.get('estado') || '').trim();
  const includeArchived = url.searchParams.get('include_archived') === '1';

  const turso = resolveTursoConfig(env);
  const where: string[] = [];
  const args: Array<string | number> = [];

  if (ramo) {
    where.push('i.ramo_code = ?');
    args.push(ramo);
  }
  if (estado) {
    where.push('i.estado = ?');
    args.push(estado);
  } else if (!includeArchived) {
    where.push("i.estado != 'ARCHIVADO'");
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await tursoQuery(
    turso,
    `SELECT i.*, c.gemini_url, c.r2_md_key, c.title_raw
     FROM agenda_items i
     LEFT JOIN agenda_chats c ON c.chat_id = i.chat_id
     ${whereSql}
     ORDER BY
       CASE i.estado
         WHEN 'LISTO_PARA_CODEAR' THEN 1
         WHEN 'FALTA_REFINAMIENTO' THEN 2
         WHEN 'SEMILLA_RECOMENDADA' THEN 3
         WHEN 'REVISION_HITL' THEN 4
         WHEN 'HECHO' THEN 5
         ELSE 6
       END,
       i.score_total DESC,
       i.item_date DESC
     LIMIT 250`,
    args
  );

  return new Response(JSON.stringify({ ok: true, items: rows }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};

export const PATCH: APIRoute = async ({ request, locals, cookies }) => {
  const env = getAgendaEnv(locals);
  if (!isAgendaUiAuthorized(request, cookies, env)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'JSON inválido' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const id = String(body?.id || '').trim();
  if (!id) {
    return new Response(JSON.stringify({ ok: false, error: 'Falta id' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const turso = resolveTursoConfig(env);
  const updated = await updateAgendaItemStateAndSyncFts(turso, {
    id,
    estado: body.estado as AgendaEstado | undefined,
    ramo_code: body.ramo_code as RamoCode | undefined,
    sub_rama: typeof body.sub_rama === 'string' ? body.sub_rama.trim() : undefined,
    suggested_done: typeof body.suggested_done === 'number' ? body.suggested_done : undefined,
  });

  if (!updated) {
    return new Response(JSON.stringify({ ok: false, error: 'Ítem no encontrado' }), {
      status: 404,
      headers: JSON_HEADERS,
    });
  }

  return new Response(JSON.stringify({ ok: true, item: updated }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};

export const DELETE: APIRoute = async ({ request, locals, cookies }) => {
  const env = getAgendaEnv(locals);
  if (!isAgendaUiAuthorized(request, cookies, env)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const url = new URL(request.url);
  let id = (url.searchParams.get('id') || '').trim();
  if (!id) {
    const body = await request.json().catch(() => ({}));
    id = String((body as any)?.id || '').trim();
  }

  if (!id) {
    return new Response(JSON.stringify({ ok: false, error: 'Falta id' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const turso = resolveTursoConfig(env);
  await deleteAgendaItemCascade(turso, id);

  return new Response(JSON.stringify({ ok: true, deleted_id: id }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};
