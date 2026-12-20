interface Env {
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  RAG_API_KEY?: string;
}

interface TursoArg {
  type: 'text' | 'integer' | 'null';
  value?: string;
}

interface TursoCell {
  type: string;
  value?: string | null;
}

interface TursoPipelineResponse {
  results: Array<{
    type: 'ok' | 'error';
    response?: {
      type: string;
      result?: {
        cols: Array<{ name: string }>;
        rows: TursoCell[][];
      };
    };
    error?: { message: string; code?: string };
  }>;
}

const ALLOWED_ORIGINS = new Set([
  'https://thegreatpuzzleproject.com',
  'https://www.thegreatpuzzleproject.com',
  'http://localhost:4321',
  'http://127.0.0.1:4321',
]);

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data: unknown, request: Request, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request),
    },
  });
}

function sanitizeFtsQuery(raw: string): string {
  // Conserva letras (incluyendo acentos), números y espacios; envuelve cada término en comillas dobles
  // para evitar errores de sintaxis FTS5 con guiones, paréntesis o signos de puntuación.
  const tokens = raw
    .trim()
    .slice(0, 200)
    .replace(/["'`*():^~{}[\]\\/]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 12);

  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"`).join(' ');
}

async function tursoQuery(
  env: Env,
  statements: Array<{ sql: string; args?: TursoArg[] }>
): Promise<TursoPipelineResponse['results']> {
  if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
    throw new Error('Turso secrets are not configured on this Worker.');
  }

  const endpoint =
    env.TURSO_DATABASE_URL.trim().replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '') +
    '/v2/pipeline';

  const body = {
    requests: [
      ...statements.map((stmt) => ({ type: 'execute', stmt })),
      { type: 'close' },
    ],
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.TURSO_AUTH_TOKEN.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Turso HTTP ${res.status}: ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as TursoPipelineResponse;
  for (const item of data.results) {
    if (item.type === 'error') {
      throw new Error(`Turso SQL error: ${item.error?.message || 'unknown'}`);
    }
  }
  return data.results;
}

function rowsToObjects(result?: {
  cols: Array<{ name: string }>;
  rows: TursoCell[][];
}): Array<Record<string, string | null>> {
  if (!result) return [];
  const colNames = result.cols.map((c) => c.name);
  return result.rows.map((row) => {
    const obj: Record<string, string | null> = {};
    for (let i = 0; i < colNames.length; i++) {
      obj[colNames[i]] = row[i]?.value ?? null;
    }
    return obj;
  });
}

function checkApiKey(request: Request, env: Env): boolean {
  if (!env.RAG_API_KEY) return true;
  const auth = request.headers.get('Authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const headerKey = (request.headers.get('x-api-key') || '').trim();
  return bearer === env.RAG_API_KEY || headerKey === env.RAG_API_KEY;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (!checkApiKey(request, env)) {
      return jsonResponse({ ok: false, error: 'Unauthorized' }, request, 401);
    }

    try {
      // ── GET / o /health ────────────────────────────────────────────────────
      if (path === '/' || path === '/health') {
        const t0 = Date.now();
        const res = await tursoQuery(env, [
          { sql: 'SELECT COUNT(*) AS total_libros FROM libros' },
          // Lee 1 fila del contador interno en vez de escanear las ~385.213 filas de fragmentos
          { sql: "SELECT COALESCE(seq, 0) AS total_fragmentos FROM sqlite_sequence WHERE name = 'fragmentos' LIMIT 1" },
        ]);
        const totalLibros = Number(res[0].response?.result?.rows?.[0]?.[0]?.value ?? 0);
        const totalFragmentos = Number(res[1].response?.result?.rows?.[0]?.[0]?.value ?? 0);
        return jsonResponse(
          {
            ok: true,
            service: 'tgp-rag-search',
            database: 'tgp-rag-corpus',
            total_libros: totalLibros,
            total_fragmentos: totalFragmentos,
            ms: Date.now() - t0,
            endpoints: [
              'GET /health',
              'GET /search?q=astronomia&limit=10&ola=all',
              'POST /search  {"q":"astronomia","limit":10,"ola":"all"}',
              'GET /book?hash=<book_hash>',
            ],
          },
          request
        );
      }

      // ── GET o POST /search ─────────────────────────────────────────────────
      if (path === '/search') {
        let rawQuery = '';
        let limit = 10;
        let ola = 'all';
        let includeFullText = false;

        if (request.method === 'POST') {
          const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          rawQuery = String(payload.q ?? '');
          limit = Number(payload.limit ?? 10);
          ola = String(payload.ola ?? 'all').toLowerCase();
          includeFullText = Boolean(payload.full ?? false);
        } else {
          rawQuery = url.searchParams.get('q') || '';
          limit = Number(url.searchParams.get('limit') || 10);
          ola = (url.searchParams.get('ola') || 'all').toLowerCase();
          includeFullText = url.searchParams.get('full') === '1' || url.searchParams.get('full') === 'true';
        }

        const ftsQuery = sanitizeFtsQuery(rawQuery);
        if (!ftsQuery) {
          return jsonResponse(
            { ok: false, error: 'Parámetro "q" requerido (ej. /search?q=astronomia)' },
            request,
            400
          );
        }

        const safeLimit = Math.max(1, Math.min(30, Number.isFinite(limit) ? Math.floor(limit) : 10));
        const filterByOla = ola === 'ola1' || ola === 'ola2';

        const sql = `
          SELECT
            f.chunk_id,
            f.book_hash,
            f.archivo_origen,
            l.titulo_canonico,
            l.autor,
            l.anio_publicacion,
            l.disciplina_escuela,
            l.ola,
            f.capitulo_toc,
            f.pagina_inicio,
            f.pagina_fin,
            f.indice_fragmento,
            snippet(fragmentos_fts, 0, '[', ']', '...', 28) AS extracto
            ${includeFullText ? ', f.texto' : ''}
          FROM fragmentos_fts
          JOIN fragmentos f ON f.id = fragmentos_fts.rowid
          LEFT JOIN libros l ON l.book_hash = f.book_hash
          WHERE fragmentos_fts MATCH ?
            ${filterByOla ? 'AND l.ola = ?' : ''}
          ORDER BY bm25(fragmentos_fts)
          LIMIT ?
        `;

        const args: TursoArg[] = [{ type: 'text', value: ftsQuery }];
        if (filterByOla) {
          args.push({ type: 'text', value: ola });
        }
        args.push({ type: 'integer', value: String(safeLimit) });

        const t0 = Date.now();
        const res = await tursoQuery(env, [{ sql, args }]);
        const items = rowsToObjects(res[0].response?.result);

        return jsonResponse(
          {
            ok: true,
            query: rawQuery.trim(),
            fts_query: ftsQuery,
            ola: filterByOla ? ola : 'all',
            total_returned: items.length,
            ms: Date.now() - t0,
            results: items,
          },
          request
        );
      }

      // ── GET /book?hash=<book_hash> ─────────────────────────────────────────
      if (path === '/book') {
        const bookHash = (url.searchParams.get('hash') || '').trim();
        if (!bookHash) {
          return jsonResponse({ ok: false, error: 'Parámetro "hash" requerido' }, request, 400);
        }
        const t0 = Date.now();
        const res = await tursoQuery(env, [
          {
            sql: 'SELECT * FROM libros WHERE book_hash = ? LIMIT 1',
            args: [{ type: 'text', value: bookHash }],
          },
          {
            sql: 'SELECT COUNT(*) AS total_fragmentos FROM fragmentos WHERE book_hash = ?',
            args: [{ type: 'text', value: bookHash }],
          },
          {
            sql: 'SELECT DISTINCT capitulo_toc FROM fragmentos WHERE book_hash = ? AND capitulo_toc != "" LIMIT 40',
            args: [{ type: 'text', value: bookHash }],
          },
        ]);

        const book = rowsToObjects(res[0].response?.result)[0] || null;
        if (!book) {
          return jsonResponse({ ok: false, error: 'Libro no encontrado' }, request, 404);
        }

        const totalFragmentos = Number(res[1].response?.result?.rows?.[0]?.[0]?.value ?? 0);
        const capitulos = rowsToObjects(res[2].response?.result).map((r) => r.capitulo_toc);

        return jsonResponse(
          {
            ok: true,
            ms: Date.now() - t0,
            book,
            total_fragmentos: totalFragmentos,
            capitulos,
          },
          request
        );
      }

      return jsonResponse({ ok: false, error: 'Not Found' }, request, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonResponse({ ok: false, error: message }, request, 500);
    }
  },
} satisfies ExportedHandler<Env>;
