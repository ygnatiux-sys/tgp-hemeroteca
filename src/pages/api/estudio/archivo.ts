// src/pages/api/estudio/archivo.ts
// Herramienta @archivo: consulta en paralelo la Biblioteca Turso (1.514 libros + 1.216 semillas)
// y Cloudflare D1 (piezas_maestras + bento_nodes) para alimentar el Copiloto con citas reales.

import type { APIRoute } from 'astro';
import { getRuntimeEnv, isEstudioAuthorized } from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function searchTursoLibrary(env: Record<string, any>, q: string, limit = 5) {
  const rawUrl = String(env.TURSO_DATABASE_URL || '').trim();
  const token = String(env.TURSO_AUTH_TOKEN || '').trim();
  if (!rawUrl || !token || !q) return [];

  const httpUrl = rawUrl.replace(/^libsql:\/\//i, 'https://').replace(/\/$/, '') + '/v2/pipeline';
  const cleanTokens = q
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 5);

  if (!cleanTokens.length) return [];
  const ftsQuery = cleanTokens.map((t) => `"${t}"`).join(' OR ');

  try {
    const sql = `
      SELECT f.texto, l.titulo_canonico, l.autor, l.corpus_estatuto
      FROM (
        SELECT rowid FROM fragmentos_fts WHERE fragmentos_fts MATCH ? ORDER BY rank LIMIT ?
      ) m
      JOIN fragmentos f ON f.id = m.rowid
      LEFT JOIN libros l ON l.book_hash = f.book_hash
    `;
    const res = await fetch(httpUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            type: 'execute',
            stmt: {
              sql,
              args: [
                { type: 'text', value: ftsQuery },
                { type: 'integer', value: String(limit) },
              ],
            },
          },
          { type: 'close' },
        ],
      }),
    });

    if (!res.ok) return [];
    const data: any = await res.json();
    const rows = data?.results?.[0]?.response?.result?.rows || [];
    return rows.map((r: any[]) => ({
      fuente: 'turso_libros',
      titulo: String(r[1]?.value || 'Libro TGP'),
      autor: String(r[2]?.value || 'Autor no especificado'),
      estatuto: String(r[3]?.value || 'archivo'),
      extracto: String(r[0]?.value || '').slice(0, 580),
    }));
  } catch {
    return [];
  }
}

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
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      return new Response(JSON.stringify({ ok: true, query: '', tursoHits: [], d1Piezas: [], d1Nodos: [] }), {
        status: 200,
        headers: JSON_HEADERS,
      });
    }

    const likeQ = `%${q}%`;
    const [tursoHits, d1PiezasRes, d1NodosRes] = await Promise.all([
      searchTursoLibrary(env, q, 5),
      db
        ? db
            .prepare(
              'SELECT id, titulo, coleccion, estado, actualizado_en FROM piezas_maestras WHERE titulo LIKE ? OR cuerpo_markdown LIKE ? ORDER BY actualizado_en DESC LIMIT 5'
            )
            .bind(likeQ, likeQ)
            .all()
            .catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),
      db
        ? db
            .prepare(
              'SELECT id, label, epoch, summary FROM bento_nodes WHERE label LIKE ? OR summary LIKE ? LIMIT 6'
            )
            .bind(likeQ, likeQ)
            .all()
            .catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),
    ]);

    return new Response(
      JSON.stringify({
        ok: true,
        query: q,
        tursoHits,
        d1Piezas: d1PiezasRes.results || [],
        d1Nodos: d1NodosRes.results || [],
      }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};
