interface Env {
  ASSETS: Fetcher;
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  GEMINI_API_KEY: string;
  X_TGP_INTERNAL_KEY: string;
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

const ALLOWED_EMAILS = new Set([
  'ygnatiux@gmail.com',
  'thegreatpuzzleproject@gmail.com',
]);

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}

/**
 * Validación de acceso estricto para /api/*:
 * 1. Header de Cloudflare Zero Trust Access (Cf-Access-Authenticated-User-Email) en lista blanca.
 * 2. O cabecera secreta interna X-TGP-INTERNAL-KEY (para pruebas CLI / automatizaciones privadas).
 * Cualquier otro request directo recibe 401/403.
 */
function authorizeApi(request: Request, env: Env): { ok: boolean; status: number; user?: string } {
  const cfEmail = (request.headers.get('Cf-Access-Authenticated-User-Email') || '').trim().toLowerCase();
  if (cfEmail) {
    if (ALLOWED_EMAILS.has(cfEmail)) {
      return { ok: true, status: 200, user: cfEmail };
    }
    return { ok: false, status: 403 };
  }

  const internalKey = (request.headers.get('X-TGP-INTERNAL-KEY') || '').trim();
  if (env.X_TGP_INTERNAL_KEY && internalKey && internalKey === env.X_TGP_INTERNAL_KEY) {
    return { ok: true, status: 200, user: 'internal-key' };
  }

  return { ok: false, status: 401 };
}

function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .slice(0, 220)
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
  const endpoint =
    env.TURSO_DATABASE_URL.trim().replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '') +
    '/v2/pipeline';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.TURSO_AUTH_TOKEN.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: [...statements.map((stmt) => ({ type: 'execute', stmt })), { type: 'close' }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Turso HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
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
  const cols = result.cols.map((c) => c.name);
  return result.rows.map((row) => {
    const obj: Record<string, string | null> = {};
    for (let i = 0; i < cols.length; i++) {
      obj[cols[i]] = row[i]?.value ?? null;
    }
    return obj;
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    // ── Rutas protegidas /api/* ─────────────────────────────────────────────
    if (path.startsWith('/api/')) {
      const auth = authorizeApi(request, env);
      if (!auth.ok) {
        return jsonRes(
          {
            ok: false,
            error:
              auth.status === 403
                ? 'Forbidden: cuenta no autorizada en TGP Scriptorium.'
                : 'Unauthorized: requiere sesión Cloudflare Zero Trust Access.',
          },
          auth.status
        );
      }

      try {
        // 1. GET /api/health
        if (path === '/api/health') {
          const t0 = Date.now();
          const res = await tursoQuery(env, [
            { sql: 'SELECT COUNT(*) FROM libros' },
            { sql: 'SELECT COUNT(*) FROM fragmentos' },
            { sql: "SELECT COUNT(*) FROM libros WHERE titulo_canonico IS NOT NULL AND titulo_canonico != ''" },
          ]);
          return jsonRes({
            ok: true,
            user: auth.user,
            total_libros: Number(res[0].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            total_fragmentos: Number(res[1].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            libros_catalogados: Number(res[2].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            ms: Date.now() - t0,
          });
        }

        // 2. GET /api/filters
        if (path === '/api/filters') {
          const res = await tursoQuery(env, [
            { sql: "SELECT DISTINCT disciplina_escuela AS v FROM libros WHERE disciplina_escuela IS NOT NULL AND disciplina_escuela != '' AND disciplina_escuela != 'Desconocido' ORDER BY v LIMIT 120" },
            { sql: "SELECT DISTINCT epoca_estudiada AS v FROM libros WHERE epoca_estudiada IS NOT NULL AND epoca_estudiada != '' AND epoca_estudiada != 'Desconocido' ORDER BY v LIMIT 120" },
            { sql: "SELECT DISTINCT idioma AS v FROM libros WHERE idioma IS NOT NULL AND idioma != '' AND idioma != 'Desconocido' ORDER BY v LIMIT 40" },
            { sql: "SELECT autor AS v, COUNT(*) AS c FROM libros WHERE autor IS NOT NULL AND autor != '' AND autor != 'Desconocido' GROUP BY autor ORDER BY c DESC, autor ASC LIMIT 160" },
            { sql: "SELECT DISTINCT ola AS v FROM libros WHERE ola IS NOT NULL ORDER BY v" },
          ]);
          const extract = (idx: number) =>
            rowsToObjects(res[idx].response?.result)
              .map((r) => r.v)
              .filter(Boolean);
          return jsonRes({
            ok: true,
            disciplina_escuela: extract(0),
            epoca_estudiada: extract(1),
            idioma: extract(2),
            autor: extract(3),
            ola: extract(4),
          });
        }

        // 3. GET /api/search
        if (path === '/api/search') {
          const rawQ = url.searchParams.get('q') || '';
          const ftsQ = sanitizeFtsQuery(rawQ);
          if (!ftsQ) {
            return jsonRes({ ok: false, error: 'Ingresá al menos una palabra de búsqueda.' }, 400);
          }

          const limit = Math.max(1, Math.min(30, Number(url.searchParams.get('limit') || 15)));
          const disciplina = (url.searchParams.get('disciplina') || '').trim();
          const epoca = (url.searchParams.get('epoca') || '').trim();
          const idioma = (url.searchParams.get('idioma') || '').trim();
          const autor = (url.searchParams.get('autor') || '').trim();
          const ola = (url.searchParams.get('ola') || '').trim();

          const wheres: string[] = ['fragmentos_fts MATCH ?'];
          const args: TursoArg[] = [{ type: 'text', value: ftsQ }];

          if (disciplina) {
            wheres.push('l.disciplina_escuela = ?');
            args.push({ type: 'text', value: disciplina });
          }
          if (epoca) {
            wheres.push('l.epoca_estudiada = ?');
            args.push({ type: 'text', value: epoca });
          }
          if (idioma) {
            wheres.push('l.idioma = ?');
            args.push({ type: 'text', value: idioma });
          }
          if (autor) {
            wheres.push('l.autor = ?');
            args.push({ type: 'text', value: autor });
          }
          if (ola === 'ola1' || ola === 'ola2') {
            wheres.push('l.ola = ?');
            args.push({ type: 'text', value: ola });
          }

          args.push({ type: 'integer', value: String(limit) });

          const sql = `
            SELECT
              f.chunk_id,
              f.book_hash,
              f.archivo_origen,
              f.capitulo_toc,
              f.pagina_inicio,
              f.pagina_fin,
              f.indice_fragmento,
              l.titulo_canonico,
              l.autor,
              l.anio_publicacion,
              l.editorial,
              l.idioma,
              l.disciplina_escuela,
              l.epoca_estudiada,
              l.temas_clave,
              l.resumen_2_lineas,
              l.ola,
              snippet(fragmentos_fts, 0, '<mark>', '</mark>', '...', 32) AS extracto
            FROM fragmentos_fts
            JOIN fragmentos f ON f.id = fragmentos_fts.rowid
            LEFT JOIN libros l ON l.book_hash = f.book_hash
            WHERE ${wheres.join(' AND ')}
            ORDER BY bm25(fragmentos_fts)
            LIMIT ?
          `;

          const t0 = Date.now();
          const res = await tursoQuery(env, [{ sql, args }]);
          const items = rowsToObjects(res[0].response?.result);
          return jsonRes({
            ok: true,
            query: rawQ.trim(),
            ms: Date.now() - t0,
            total_returned: items.length,
            results: items,
          });
        }

        // 4. GET /api/context?book_hash=...&idx=...
        if (path === '/api/context') {
          const bookHash = (url.searchParams.get('book_hash') || '').trim();
          const idx = Number(url.searchParams.get('idx') || 0);
          if (!bookHash || !Number.isFinite(idx)) {
            return jsonRes({ ok: false, error: 'Parámetros book_hash e idx requeridos.' }, 400);
          }

          const t0 = Date.now();
          const res = await tursoQuery(env, [
            {
              sql: 'SELECT * FROM libros WHERE book_hash = ? LIMIT 1',
              args: [{ type: 'text', value: bookHash }],
            },
            {
              sql: `
                SELECT chunk_id, indice_fragmento, pagina_inicio, pagina_fin, capitulo_toc, texto
                FROM fragmentos
                WHERE book_hash = ? AND indice_fragmento BETWEEN ? AND ?
                ORDER BY indice_fragmento ASC
              `,
              args: [
                { type: 'text', value: bookHash },
                { type: 'integer', value: String(Math.max(0, idx - 1)) },
                { type: 'integer', value: String(idx + 1) },
              ],
            },
          ]);

          const book = rowsToObjects(res[0].response?.result)[0] || null;
          const fragments = rowsToObjects(res[1].response?.result);
          const current = fragments.find((f) => Number(f.indice_fragmento) === idx) || fragments[0] || null;
          const prev = fragments.find((f) => Number(f.indice_fragmento) === idx - 1) || null;
          const next = fragments.find((f) => Number(f.indice_fragmento) === idx + 1) || null;

          return jsonRes({
            ok: true,
            ms: Date.now() - t0,
            book,
            current,
            has_prev: Boolean(prev),
            has_next: Boolean(next),
          });
        }

        // 5. POST /api/synthesize (Gemini 2.5 Flash conversacional con System Prompt, temp 0.35, 8192 tokens e hilo)
        if (path === '/api/synthesize' && request.method === 'POST') {
          if (!env.GEMINI_API_KEY) {
            return jsonRes({ ok: false, error: 'GEMINI_API_KEY no configurada en el Worker.' }, 500);
          }
          const body = (await request.json().catch(() => ({}))) as {
            question?: string;
            chunk_ids?: string[];
            history?: Array<{ role?: string; text?: string }>;
          };
          const question = String(body.question || '').trim().slice(0, 1500);
          const chunkIds = Array.isArray(body.chunk_ids) ? body.chunk_ids.slice(0, 12) : [];
          const history = Array.isArray(body.history)
            ? body.history
                .filter((m) => (m?.role === 'user' || m?.role === 'model') && typeof m?.text === 'string' && m.text.trim())
                .slice(-12)
                .map((m) => ({
                  role: m.role === 'model' ? 'model' : 'user',
                  text: String(m.text).trim().slice(0, 12000),
                }))
            : [];

          if (!question || chunkIds.length === 0) {
            return jsonRes(
              { ok: false, error: 'Enviá una pregunta y al menos 1 fragmento de contexto.' },
              400
            );
          }

          const placeholders = chunkIds.map(() => '?').join(',');
          const dbRes = await tursoQuery(env, [
            {
              sql: `
                SELECT f.chunk_id, f.archivo_origen, f.pagina_inicio, f.pagina_fin, f.capitulo_toc, f.texto,
                       l.titulo_canonico, l.autor, l.anio_publicacion, l.disciplina_escuela, l.epoca_estudiada
                FROM fragmentos f
                LEFT JOIN libros l ON l.book_hash = f.book_hash
                WHERE f.chunk_id IN (${placeholders})
              `,
              args: chunkIds.map((id) => ({ type: 'text', value: String(id) })),
            },
          ]);

          const passages = rowsToObjects(dbRes[0].response?.result);
          if (passages.length === 0) {
            return jsonRes({ ok: false, error: 'No se encontraron los fragmentos solicitados.' }, 404);
          }

          const contextBlock = passages
            .map((p, i) => {
              const title = p.titulo_canonico || p.archivo_origen || 'Obra sin título';
              const author = p.autor && p.autor !== 'Desconocido' ? p.autor : 'Autor no especificado';
              const year = p.anio_publicacion && p.anio_publicacion !== 'Desconocido' ? p.anio_publicacion : 's/f';
              const disc = p.disciplina_escuela && p.disciplina_escuela !== 'Desconocido' ? ` · ${p.disciplina_escuela}` : '';
              const pages =
                p.pagina_inicio === p.pagina_fin
                  ? `pág. ${p.pagina_inicio}`
                  : `págs. ${p.pagina_inicio}–${p.pagina_fin}`;
              return `[FUENTE ${i + 1}] (${author}, "${title}", ${year}, ${pages}${disc})\n${(p.texto || '').slice(0, 2800)}`;
            })
            .join('\n\n---\n\n');

          const systemInstructionText =
            `Sos el investigador analítico senior del archivo privado de Xavier Benítez (The Great Puzzle Project), ` +
            `operando exclusivamente sobre fragmentos reales extraídos de su biblioteca de 1.514 libros.\n\n` +
            `REGLAS DE REDACCIÓN Y RIGOR:\n` +
            `1. PROHIBIDO responder con listas telegráficas secas o resúmenes esquemáticos tipo ficha. Redactá un informe analítico fluido, articulado en prosa ensayística clara y densa, en español rioplatense culto (directo, sin clichés esotéricos ni tibieza burocrática como "en conclusión" o "cabe destacar").\n` +
            `2. CRUZÁ LAS FUENTES ACTIVAMENTE: no resumas los fragmentos uno por uno en fila. Tejé los argumentos señalando convergencias, matices, tensiones historiográficas o contradicciones entre los autores recuperados.\n` +
            `3. CITACIÓN OBLIGATORIA EN CADA AFIRMACIÓN: respaldá cada dato, tesis o cita con el formato inline (Autor, Título, pág. X) y referenciá [FUENTE N] cuando ayude al lector a verificar el pasaje exacto.\n` +
            `4. RIGOR DOCUMENTAL ABSOLUTO: apoyate exclusivamente en los fragmentos provistos en el expediente del archivo. Si la consulta pide algo que los fragmentos no cubren, declaralo con honestidad y sugerí qué autor o término conviene buscar a continuación en el archivo.\n` +
            `5. DIÁLOGO CONTINUO: cuando el investigador haga repreguntas en el hilo ("profundizá en la fuente 3", "contrastá esto con tal autor", "armá una hipótesis"), respondé con el mismo nivel de profundidad apoyándote tanto en la conversación previa como en las fuentes originales del expediente.`;

          const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

          if (history.length === 0) {
            contents.push({
              role: 'user',
              parts: [
                {
                  text:
                    `EXPEDIENTE DE FRAGMENTOS RECUPERADOS DEL ARCHIVO (${passages.length} fuentes):\n\n` +
                    `${contextBlock}\n\n` +
                    `========================================\n` +
                    `CONSULTA DE INVESTIGACIÓN:\n${question}`,
                },
              ],
            });
          } else {
            // Inyectamos el expediente al principio del primer turno del usuario para que toda la charla quede anclada en las fuentes reales
            contents.push({
              role: 'user',
              parts: [
                {
                  text:
                    `EXPEDIENTE DE FRAGMENTOS RECUPERADOS DEL ARCHIVO (${passages.length} fuentes):\n\n` +
                    `${contextBlock}\n\n` +
                    `========================================\n` +
                    `CONSULTA INICIAL:\n${history[0].text}`,
                },
              ],
            });
            for (let i = 1; i < history.length; i++) {
              contents.push({
                role: history[i].role as 'user' | 'model',
                parts: [{ text: history[i].text }],
              });
            }
            contents.push({
              role: 'user',
              parts: [{ text: question }],
            });
          }

          const t0 = Date.now();
          const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`;
          const gRes = await fetch(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: systemInstructionText }],
              },
              contents,
              generationConfig: {
                temperature: 0.35,
                maxOutputTokens: 8192,
              },
            }),
          });

          if (!gRes.ok) {
            const errTxt = await gRes.text();
            throw new Error(`Gemini API HTTP ${gRes.status}: ${errTxt.slice(0, 220)}`);
          }
          const gData = (await gRes.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const answer =
            gData.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ||
            'No se pudo generar una síntesis.';

          return jsonRes({
            ok: true,
            ms: Date.now() - t0,
            sources_used: passages.length,
            turn: Math.floor(history.length / 2) + 1,
            answer,
          });
        }

        // 6. POST /api/guardar-nota (Guarda cita o síntesis IA en notas_investigacion de Turso)
        if (path === '/api/guardar-nota' && request.method === 'POST') {
          const body = (await request.json().catch(() => ({}))) as {
            titulo?: string;
            contenido_md?: string;
            book_hash_origen?: string;
            autor_link?: string;
            libro_link?: string;
            temas?: string[];
            fuente?: string;
          };

          const titulo = String(body.titulo || '').trim().slice(0, 220);
          const contenidoMd = String(body.contenido_md || '').trim().slice(0, 12000);
          const bookHash = String(body.book_hash_origen || '').trim().slice(0, 64);
          const autorLink = String(body.autor_link || '').trim().slice(0, 220);
          const libroLink = String(body.libro_link || '').trim().slice(0, 220);
          const temasArr = Array.isArray(body.temas)
            ? body.temas.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
            : [];
          const fuente = body.fuente === 'sintesis_ia' ? 'sintesis_ia' : 'cita';

          if (!titulo || !contenidoMd) {
            return jsonRes({ ok: false, error: 'Título y contenido_md requeridos.' }, 400);
          }

          const res = await tursoQuery(env, [
            {
              sql: `
                INSERT INTO notas_investigacion
                  (titulo, contenido_md, book_hash_origen, autor_link, libro_link, temas_json, fuente)
                VALUES (?, ?, ?, ?, ?, ?, ?)
              `,
              args: [
                { type: 'text', value: titulo },
                { type: 'text', value: contenidoMd },
                { type: 'text', value: bookHash },
                { type: 'text', value: autorLink },
                { type: 'text', value: libroLink },
                { type: 'text', value: JSON.stringify(temasArr) },
                { type: 'text', value: fuente },
              ],
            },
            { sql: 'SELECT last_insert_rowid() AS id' },
          ]);

          const newId = Number(res[1].response?.result?.rows?.[0]?.[0]?.value ?? 0);
          return jsonRes({
            ok: true,
            id: newId,
            message: 'Guardado para sincronizar con Grafos',
          });
        }

        return jsonRes({ ok: false, error: 'Endpoint no encontrado' }, 404);
      } catch (err) {
        return jsonRes(
          { ok: false, error: err instanceof Error ? err.message : String(err) },
          500
        );
      }
    }

    // ── Archivos estáticos PWA (servidos por ASSETS binding) ────────────────
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
