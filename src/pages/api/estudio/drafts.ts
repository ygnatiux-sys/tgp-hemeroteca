// src/pages/api/estudio/drafts.ts
// CRUD seguro sobre piezas_maestras y hilos_chat en Cloudflare D1 (tgp-bento-graph)

import type { APIRoute } from 'astro';
import {
  buildInitialPiece,
  getRuntimeEnv,
  isEstudioAuthorized,
} from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const GET: APIRoute = async ({ request, locals, cookies }) => {
  try {
    if (!isEstudioAuthorized(request, cookies)) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const env = getRuntimeEnv(locals);
    const db = env.BENTO_DB;
    if (!db) {
      return new Response(JSON.stringify({ ok: false, error: 'Binding BENTO_DB no disponible en este runtime.' }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    const url = new URL(request.url);
    const id = url.searchParams.get('id')?.trim();

    if (id) {
      const piece = await db
        .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
        .bind(id)
        .first();

      if (!piece) {
        return new Response(JSON.stringify({ ok: false, error: 'Borrador no encontrado' }), {
          status: 404,
          headers: JSON_HEADERS,
        });
      }

      const hilosRes = await db
        .prepare(
          'SELECT id, pieza_id, rol, modelo_usado, marcha, contenido, creado_en FROM hilos_chat WHERE pieza_id = ? ORDER BY creado_en ASC LIMIT 80'
        )
        .bind(id)
        .all();

      return new Response(
        JSON.stringify({
          ok: true,
          piece,
          messages: hilosRes.results || [],
        }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    const listRes = await db
      .prepare(
        'SELECT id, slug, coleccion, estado, titulo, subtitulo, piel_editorial, estado_canales_json, actualizado_en, publicado_en FROM piezas_maestras ORDER BY actualizado_en DESC LIMIT 40'
      )
      .all();

    return new Response(
      JSON.stringify({ ok: true, drafts: listRes.results || [] }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  if (!isEstudioAuthorized(request, cookies)) {
    return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const env = getRuntimeEnv(locals);
  const db = env.BENTO_DB;
  if (!db) {
    return new Response(JSON.stringify({ ok: false, error: 'Binding BENTO_DB no disponible.' }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }

  const body = await request.json().catch(() => ({}));
  const p = buildInitialPiece({
    titulo: body.titulo,
    subtitulo: body.subtitulo,
    coleccion: body.coleccion,
  });

  await db
    .prepare(
      `INSERT INTO piezas_maestras (
        id, slug, coleccion, estado, titulo, subtitulo,
        imagen_principal_id, galeria_ids_json, cuerpo_markdown,
        frontmatter_json, aparato_critico_json, schema_jsonld,
        bloque_audio_rss_json, bloque_remotion_json, bloque_veo_flow_json,
        estado_canales_json, piel_editorial
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      p.id,
      p.slug,
      p.coleccion,
      p.estado,
      p.titulo,
      p.subtitulo,
      p.imagen_principal_id,
      p.galeria_ids_json,
      p.cuerpo_markdown,
      p.frontmatter_json,
      p.aparato_critico_json,
      p.schema_jsonld,
      p.bloque_audio_rss_json,
      p.bloque_remotion_json,
      p.bloque_veo_flow_json,
      p.estado_canales_json,
      p.piel_editorial || 'dark-academia'
    )
    .run();

  return new Response(JSON.stringify({ ok: true, piece: p, messages: [] }), {
    status: 201,
    headers: JSON_HEADERS,
  });
};

export const PATCH: APIRoute = async ({ request, locals, cookies }) => {
  if (!isEstudioAuthorized(request, cookies)) {
    return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const env = getRuntimeEnv(locals);
  const db = env.BENTO_DB;
  if (!db) {
    return new Response(JSON.stringify({ ok: false, error: 'Binding BENTO_DB no disponible.' }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }

  const body = await request.json().catch(() => ({}));
  const id = String(body.id || '').trim();
  if (!id) {
    return new Response(JSON.stringify({ ok: false, error: 'Falta id de pieza.' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const allowedFields = [
    'titulo',
    'subtitulo',
    'coleccion',
    'estado',
    'imagen_principal_id',
    'galeria_ids_json',
    'cuerpo_markdown',
    'frontmatter_json',
    'aparato_critico_json',
    'schema_jsonld',
    'bloque_audio_rss_json',
    'bloque_remotion_json',
    'bloque_veo_flow_json',
    'estado_canales_json',
    'piel_editorial',
  ] as const;

  const sets: string[] = [];
  const values: any[] = [];

  for (const field of allowedFields) {
    if (body[field] !== undefined) {
      const val =
        typeof body[field] === 'object' && body[field] !== null
          ? JSON.stringify(body[field], null, 2)
          : body[field];
      sets.push(`${field} = ?`);
      values.push(val);
    }
  }

  if (!sets.length) {
    return new Response(JSON.stringify({ ok: false, error: 'Nada para actualizar.' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  sets.push('actualizado_en = CURRENT_TIMESTAMP');
  values.push(id);

  await db
    .prepare(`UPDATE piezas_maestras SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  const updated = await db
    .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
    .bind(id)
    .first();

  return new Response(JSON.stringify({ ok: true, piece: updated }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};
