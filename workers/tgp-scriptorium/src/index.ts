interface Env {
  ASSETS: Fetcher;
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  GEMINI_API_KEY: string;
  X_TGP_INTERNAL_KEY: string;
  TGP_RAG_API_KEY?: string;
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

type ModoSalida = 'informe' | 'guion_rss' | 'dossier_alternative' | 'ficha_libro';

const ALLOWED_EMAILS = new Set([
  'ygnatiux@gmail.com',
  'thegreatpuzzleproject@gmail.com',
]);

const SPANISH_STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en',
  'con', 'por', 'para', 'sin', 'sobre', 'entre', 'hacia', 'desde', 'hasta', 'segun',
  'que', 'cual', 'cuales', 'quien', 'quienes', 'como', 'cuando', 'donde', 'porque',
  'es', 'son', 'fue', 'fueron', 'era', 'eran', 'ser', 'estar', 'hay', 'tiene', 'tienen',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'esos', 'esas', 'aquel', 'aquella',
  'mi', 'tu', 'su', 'sus', 'mis', 'tus', 'nos', 'les', 'me', 'te', 'se', 'lo', 'le',
  'mas', 'menos', 'muy', 'tambien', 'pero', 'sino', 'aunque', 'solo', 'todo', 'toda',
  'todos', 'todas', 'otro', 'otra', 'otros', 'otras', 'mismo', 'misma', 'cada',
  'dime', 'contame', 'hablame', 'explica', 'explicame', 'analiza', 'redacta', 'hacer',
  'informe', 'sobre', 'acerca', 'relacion', 'existe', 'dice', 'dicen', 'autores', 'libros',
  'fuente', 'fuentes', 'cita', 'citas', 'profundiza', 'contrasta', 'resumen', 'sintesis',
]);

// Mapeo de las 5 capas epistémicas sobre disciplina_escuela de la tabla libros (1.514 obras)
const EPISTEMIC_LAYER_PATTERNS: Record<string, { label: string; likes: string[] }> = {
  fuentes_primarias: {
    label: 'Fuentes primarias',
    likes: ['%Clásic%', '%Fuente%', '%Códice%', '%Antig%', '%Medieval%', '%Filolog%', '%Papiro%', '%Cuneiforme%', '%Crónic%', '%Textos%'],
  },
  historiografia_ciencia: {
    label: 'Historiografía y ciencia',
    likes: ['%Histori%', '%Arqueo%', '%Antropolog%', '%Ciencia%', '%Astronom%', '%Geolog%', '%Físic%', '%Biolog%', '%Neuro%', '%Lingüíst%'],
  },
  filosofia_critica: {
    label: 'Filosofía y teoría crítica',
    likes: ['%Filosof%', '%Semiótic%', '%Sociolog%', '%Psicolog%', '%Epistem%', '%Estétic%', '%Polític%', '%Hermenéut%', '%Crític%'],
  },
  teorias_alternativas: {
    label: 'Teorías alternativas',
    likes: ['%Alternativ%', '%Esoteri%', '%Ocultis%', '%Hermet%', '%Alquimi%', '%Astrolog%', '%Gnostic%', '%Teosof%', '%Mistic%', '%Heterodox%', '%Parapsic%'],
  },
  mitologia_simbolismo: {
    label: 'Mitología comparada',
    likes: ['%Mitolog%', '%Religi%', '%Simbol%', '%Símbol%', '%Teolog%', '%Sagrado%', '%Folclor%', '%Oriental%', '%Ritual%'],
  },
};

function classifyEpistemicLayer(disciplinaRaw: string | null | undefined): string {
  const d = (disciplinaRaw || '').toLowerCase();
  if (!d || d === 'desconocido') return 'Historiografía y ciencia';
  if (/esoteri|ocult|hermet|alquimi|astrolog|gnostic|teosof|alternativ|heterodox|mistic/.test(d)) {
    return 'Teorías alternativas';
  }
  if (/mitolog|religi|simbol|símbol|teolog|sagrad|folclor|oriental|ritual/.test(d)) {
    return 'Mitología comparada';
  }
  if (/clásic|clasic|fuente|códice|codice|filolog|papiro|cuneiforme|crónic|cronic/.test(d)) {
    return 'Fuentes primarias';
  }
  if (/filosof|semiótic|semiotic|sociolog|psicolog|epistem|estétic|estetic|hermenéut/.test(d)) {
    return 'Filosofía y teoría crítica';
  }
  return 'Historiografía y ciencia';
}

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
 * 2. O cabecera secreta interna X-TGP-INTERNAL-KEY / X-TGP-API-KEY contra Cloudflare Secrets.
 */
function authorizeApi(request: Request, env: Env): { ok: boolean; status: number; user?: string } {
  const cfEmail = (request.headers.get('Cf-Access-Authenticated-User-Email') || '').trim().toLowerCase();
  if (cfEmail) {
    if (ALLOWED_EMAILS.has(cfEmail)) {
      return { ok: true, status: 200, user: cfEmail };
    }
    return { ok: false, status: 403 };
  }

  const providedKey = (
    request.headers.get('X-TGP-INTERNAL-KEY') ||
    request.headers.get('X-TGP-API-KEY') ||
    ''
  ).trim();
  const expectedPrimary = (env.X_TGP_INTERNAL_KEY || '').trim();
  const expectedAlias = (env.TGP_RAG_API_KEY || '').trim();

  if (
    providedKey &&
    ((expectedPrimary && providedKey === expectedPrimary) ||
      (expectedAlias && providedKey === expectedAlias))
  ) {
    return { ok: true, status: 200, user: 'internal-key' };
  }

  return { ok: false, status: 401 };
}

function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .slice(0, 220)
    .replace(/["'`*():^~{}[\]\\/¿?¡!,.;:]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"`).join(' ');
}

function buildSmartChatFtsQueries(raw: string): { strictQ: string; broadQ: string } {
  const normalized = raw
    .trim()
    .slice(0, 400)
    .replace(/["'`*():^~{}[\]\\/¿?¡!,.;:—\-]+/g, ' ');
  const rawTokens = normalized
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  const keywords = rawTokens.filter((t) => {
    const clean = t
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return !SPANISH_STOPWORDS.has(clean);
  });

  const chosen = (keywords.length > 0 ? keywords : rawTokens).slice(0, 9);
  if (chosen.length === 0) return { strictQ: '', broadQ: '' };
  const strictQ = chosen.slice(0, 5).map((t) => `"${t}"`).join(' ');
  const broadQ = chosen.map((t) => `"${t}"`).join(' OR ');
  return { strictQ, broadQ };
}

function appendLayerFilter(
  capas: string[] | undefined,
  wheres: string[],
  args: TursoArg[]
): void {
  if (!Array.isArray(capas) || capas.length === 0) return;
  const validKeys = capas.filter((k) => Boolean(EPISTEMIC_LAYER_PATTERNS[k]));
  if (validKeys.length === 0 || validKeys.length >= Object.keys(EPISTEMIC_LAYER_PATTERNS).length) {
    return;
  }
  const subClauses: string[] = [];
  for (const key of validKeys) {
    for (const pat of EPISTEMIC_LAYER_PATTERNS[key].likes) {
      subClauses.push('l.disciplina_escuela LIKE ?');
      args.push({ type: 'text', value: pat });
    }
  }
  if (subClauses.length > 0) {
    wheres.push(`(${subClauses.join(' OR ')})`);
  }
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

function getModoSalidaDirective(modo: ModoSalida): string {
  switch (modo) {
    case 'guion_rss':
      return (
        `MODO DE SALIDA ACTIVO: GUION DOCUMENTAL HABLADO (PODCAST / RSS — "Enigmas del Pasado" / "Strange Latitudes").\n` +
        `- Estructurá el texto listo para locución documental con ritmo respirable: 1) Apertura por anomalía material o escena concreta, 2) Desarrollo narrativo citando oralmente a los autores y obras del archivo ("como documenta X en su obra Y, página Z..."), 3) Puente reflexivo TGP sobre la condición humana y la memoria, 4) Cierre con destilación filosófica y llamada a la acción.\n` +
        `- REGLA INNEGOCIABLE DE VOSEO RIOPLATENSE: Todos los verbos en imperativo o trato al oyente DEBEN usar voseo argentino ("explorá", "visitá", "comprobá", "pensá"; prohibido usar "explora" o "visita").`
      );
    case 'dossier_alternative':
      return (
        `MODO DE SALIDA ACTIVO: DOSSIER DE CONTRASTE RIGUROSO (TGP ALTERNATIVE — ARQUITECTO ANTIESCOLÁSTICO).\n` +
        `- Presentá con máxima seriedad técnica el choque entre la explicación académica/escolástica y las lecturas alternativas o anomalías materiales presentes en los fragmentos, SIN tono de debunking condescendiente ni credulidad acrítica.\n` +
        `- Explicitá: 1) Evidencia material y datos duros verificables, 2) Explicación del consenso historiográfico y sus puntos ciegos, 3) Hipótesis alternativa/heterodoxa y sus límites empíricos, 4) Síntesis de fricción epistémica.`
      );
    case 'ficha_libro':
      return (
        `MODO DE SALIDA ACTIVO: FICHA CONCEPTUAL Y BIBLIOGRÁFICA PARA CAPÍTULO DE LIBRO / BÓVEDA OBSIDIAN.\n` +
        `- Estructurá con precisión quirúrgica: 1) Tesis nuclear que emerge de los pasajes, 2) Mapa de conceptos y términos clave, 3) Cruce comparativo de autores recuperados con citas exactas (Autor, Título, pág. X), 4) Citas textuales breves de alto valor probatorio, 5) Líneas abiertas para investigación ulterior.`
      );
    case 'informe':
    default:
      return (
        `MODO DE SALIDA ACTIVO: INFORME ANALÍTICO EXTENSO (PROSA ENSAYÍSTICA HISTORIOGRÁFICA).\n` +
        `- Redactá un ensayo analítico articulado y profundo en prosa corrida (prohibidas las listas telegráficas secas), tejiendo coincidencias, matices y tensiones entre los fragmentos recuperados.`
      );
  }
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
                : 'Unauthorized: requiere sesión Cloudflare Zero Trust Access o X-TGP-API-KEY.',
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
          let totalSemillas = 0;
          try {
            const sRes = await tursoQuery(env, [{ sql: 'SELECT COUNT(*) FROM semillas_tgp' }]);
            totalSemillas = Number(sRes[0].response?.result?.rows?.[0]?.[0]?.value ?? 0);
          } catch {
            totalSemillas = 0;
          }
          return jsonRes({
            ok: true,
            user: auth.user,
            model: 'gemini-3.8-flash',
            total_libros: Number(res[0].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            total_fragmentos: Number(res[1].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            libros_catalogados: Number(res[2].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            total_semillas_tgp: totalSemillas,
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

        // 3. GET /api/search (Modo "Solo Buscador ($0 IA)")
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
          const capasParam = (url.searchParams.get('capas') || '').trim();
          const capas = capasParam ? capasParam.split(',').map((s) => s.trim()).filter(Boolean) : [];

          const wheres: string[] = ['fragmentos_fts MATCH ?'];
          const args: TursoArg[] = [{ type: 'text', value: ftsQ }];

          appendLayerFilter(capas, wheres, args);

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
              snippet(fragmentos_fts, 0, '<mark>', '</mark>', '...', 34) AS extracto
            FROM fragmentos_fts
            JOIN fragmentos f ON f.id = fragmentos_fts.rowid
            LEFT JOIN libros l ON l.book_hash = f.book_hash
            WHERE ${wheres.join(' AND ')}
            ORDER BY bm25(fragmentos_fts)
            LIMIT ?
          `;

          const t0 = Date.now();
          const res = await tursoQuery(env, [{ sql, args }]);
          const items = rowsToObjects(res[0].response?.result).map((r) => ({
            ...r,
            categoria_epistemica: classifyEpistemicLayer(r.disciplina_escuela),
          }));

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

        // 5. POST /api/chat (Doble Carril: Top 10 Libros Citable + Top 3 Semillas TGP No-Citable + gemini-3.8-flash)
        if ((path === '/api/chat' || path === '/chat') && request.method === 'POST') {
          if (!env.GEMINI_API_KEY) {
            return jsonRes({ ok: false, error: 'GEMINI_API_KEY no configurada en el Worker.' }, 500);
          }
          const body = (await request.json().catch(() => ({}))) as {
            question?: string;
            history?: Array<{ role?: string; text?: string }>;
            capas_epistemicas?: string[];
            disciplina?: string;
            epoca?: string;
            idioma?: string;
            autor?: string;
            ola?: string;
            modo_salida?: string;
            pinned_chunk_ids?: string[];
          };

          const question = String(body.question || '').trim().slice(0, 1800);
          if (!question) {
            return jsonRes({ ok: false, error: 'Escribí una pregunta de investigación.' }, 400);
          }

          const allowedModos: ModoSalida[] = ['informe', 'guion_rss', 'dossier_alternative', 'ficha_libro'];
          const modoSalida: ModoSalida = allowedModos.includes(body.modo_salida as ModoSalida)
            ? (body.modo_salida as ModoSalida)
            : 'informe';

          const history = Array.isArray(body.history)
            ? body.history
                .filter((m) => (m?.role === 'user' || m?.role === 'model') && typeof m?.text === 'string' && m.text.trim())
                .slice(-12)
                .map((m) => ({
                  role: m.role === 'model' ? 'model' : 'user',
                  text: String(m.text).trim().slice(0, 12000),
                }))
            : [];

          const pinnedChunkIds = Array.isArray(body.pinned_chunk_ids)
            ? body.pinned_chunk_ids.map((id) => String(id).trim()).filter(Boolean).slice(0, 10)
            : [];

          const t0 = Date.now();

          // Construcción de consulta FTS5 (combina pregunta actual o pregunta raíz del hilo si es repregunta corta)
          const searchSeedText =
            history.length > 0 && question.split(/\s+/).length <= 7
              ? `${history[0].text} ${question}`
              : question;
          const { strictQ, broadQ } = buildSmartChatFtsQueries(searchSeedText);

          const buildBookSearchStmt = (ftsMatch: string) => {
            const wheres: string[] = ['fragmentos_fts MATCH ?'];
            const args: TursoArg[] = [{ type: 'text', value: ftsMatch }];

            appendLayerFilter(body.capas_epistemicas, wheres, args);

            const disciplina = String(body.disciplina || '').trim();
            const epoca = String(body.epoca || '').trim();
            const idioma = String(body.idioma || '').trim();
            const autor = String(body.autor || '').trim();
            const ola = String(body.ola || '').trim();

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
            args.push({ type: 'integer', value: '10' });

            const sql = `
              SELECT
                f.chunk_id,
                f.book_hash,
                f.archivo_origen,
                f.capitulo_toc,
                f.pagina_inicio,
                f.pagina_fin,
                f.indice_fragmento,
                f.texto,
                l.titulo_canonico,
                l.autor,
                l.anio_publicacion,
                l.editorial,
                l.idioma,
                l.disciplina_escuela,
                l.epoca_estudiada,
                l.temas_clave,
                l.ola,
                snippet(fragmentos_fts, 0, '<mark>', '</mark>', '...', 32) AS extracto
              FROM fragmentos_fts
              JOIN fragmentos f ON f.id = fragmentos_fts.rowid
              LEFT JOIN libros l ON l.book_hash = f.book_hash
              WHERE ${wheres.join(' AND ')}
              ORDER BY bm25(fragmentos_fts)
              LIMIT ?
            `;
            return { sql, args };
          };

          // ── CARRIL 1: Top 10 fragmentos literales de los 1.514 libros ──
          let passages: Array<Record<string, string | null>> = [];
          if (strictQ) {
            const resStrict = await tursoQuery(env, [buildBookSearchStmt(strictQ)]);
            passages = rowsToObjects(resStrict[0].response?.result);
          }
          if (passages.length < 4 && broadQ && broadQ !== strictQ) {
            const resBroad = await tursoQuery(env, [buildBookSearchStmt(broadQ)]);
            const more = rowsToObjects(resBroad[0].response?.result);
            const seen = new Set(passages.map((p) => p.chunk_id));
            for (const m of more) {
              if (!seen.has(m.chunk_id)) {
                passages.push(m);
                seen.add(m.chunk_id);
                if (passages.length >= 10) break;
              }
            }
          }
          // Si es repregunta sobre fragmentos fijados y la búsqueda nueva dio vacío, reutilizar los fragmentos activos del hilo
          if (passages.length === 0 && pinnedChunkIds.length > 0) {
            const ph = pinnedChunkIds.map(() => '?').join(',');
            const resPin = await tursoQuery(env, [
              {
                sql: `
                  SELECT
                    f.chunk_id, f.book_hash, f.archivo_origen, f.capitulo_toc,
                    f.pagina_inicio, f.pagina_fin, f.indice_fragmento, f.texto,
                    l.titulo_canonico, l.autor, l.anio_publicacion, l.editorial,
                    l.idioma, l.disciplina_escuela, l.epoca_estudiada, l.temas_clave, l.ola
                  FROM fragmentos f
                  LEFT JOIN libros l ON l.book_hash = f.book_hash
                  WHERE f.chunk_id IN (${ph})
                `,
                args: pinnedChunkIds.map((id) => ({ type: 'text', value: id })),
              },
            ]);
            passages = rowsToObjects(resPin[0].response?.result);
          }

          // ── CARRIL 2 (AISLADO): Top 3 semillas propias de semillas_tgp (si existe la tabla) ──
          let sugerenciasTgp: Array<Record<string, unknown>> = [];
          if (broadQ || strictQ) {
            try {
              const seedQuery = broadQ || strictQ;
              const sRes = await tursoQuery(env, [
                {
                  sql: `
                    SELECT
                      s.folio,
                      s.source,
                      s.anio,
                      s.mes,
                      s.fecha_original,
                      s.origen_tipo,
                      s.titulo,
                      s.ejes_tgp,
                      s.ficha_md,
                      s.modelo_curacion
                    FROM semillas_tgp_fts
                    JOIN semillas_tgp s ON s.folio = semillas_tgp_fts.folio
                    WHERE semillas_tgp_fts MATCH ?
                    ORDER BY bm25(semillas_tgp_fts)
                    LIMIT 3
                  `,
                  args: [{ type: 'text', value: seedQuery }],
                },
              ]);
              sugerenciasTgp = rowsToObjects(sRes[0].response?.result).map((s) => ({
                folio: s.folio,
                source: s.source,
                anio: Number(s.anio || 0),
                mes: Number(s.mes || 0),
                fecha_original: s.fecha_original,
                origen_tipo: s.origen_tipo,
                titulo: s.titulo,
                ejes_tgp: s.ejes_tgp,
                ficha_md: s.ficha_md,
                modelo_curacion: s.modelo_curacion,
                etiqueta_visual: `${s.source === 'chatgpt' ? 'ChatGPT' : 'Gemini'} · ${s.anio}-${String(s.mes || '01').padStart(2, '0')}`,
              }));
            } catch {
              // Tabla semillas_tgp aún no ingestada o vacía: degradación limpia a []
              sugerenciasTgp = [];
            }
          }

          const fuentes = passages.map((p, idx) => {
            const cat = classifyEpistemicLayer(p.disciplina_escuela);
            return {
              fuente_num: idx + 1,
              chunk_id: p.chunk_id,
              book_hash: p.book_hash,
              archivo_origen: p.archivo_origen,
              titulo_canonico: p.titulo_canonico || p.archivo_origen || 'Obra sin título',
              autor: p.autor && p.autor !== 'Desconocido' ? p.autor : 'Autor no especificado',
              anio_publicacion: p.anio_publicacion && p.anio_publicacion !== 'Desconocido' ? p.anio_publicacion : 's/f',
              editorial: p.editorial || '',
              idioma: p.idioma || '',
              disciplina_escuela: p.disciplina_escuela || 'General',
              categoria_epistemica: cat,
              epoca_estudiada: p.epoca_estudiada || '',
              temas_clave: p.temas_clave || '',
              capitulo_toc: p.capitulo_toc || '',
              pagina_inicio: p.pagina_inicio,
              pagina_fin: p.pagina_fin,
              indice_fragmento: p.indice_fragmento,
              ola: p.ola || 'ola1',
              extracto: p.extracto || (p.texto || '').slice(0, 340) + '...',
            };
          });

          if (fuentes.length === 0) {
            return jsonRes({
              ok: true,
              ms: Date.now() - t0,
              modo_salida: modoSalida,
              turn: Math.floor(history.length / 2) + 1,
              respuesta:
                'No se hallaron fragmentos literales en los 1.514 libros para esa combinación exacta de términos y filtros epistémicos. Probá destildar alguna capa epistémica a la izquierda o reformular con términos clave del tema/autor.',
              fuentes: [],
              sugerencias_tgp: sugerenciasTgp,
            });
          }

          const contextBlock = passages
            .map((p, i) => {
              const title = p.titulo_canonico || p.archivo_origen || 'Obra sin título';
              const author = p.autor && p.autor !== 'Desconocido' ? p.autor : 'Autor no especificado';
              const year = p.anio_publicacion && p.anio_publicacion !== 'Desconocido' ? p.anio_publicacion : 's/f';
              const cat = classifyEpistemicLayer(p.disciplina_escuela);
              const disc = p.disciplina_escuela && p.disciplina_escuela !== 'Desconocido' ? ` · ${p.disciplina_escuela}` : '';
              const pages =
                p.pagina_inicio === p.pagina_fin
                  ? `pág. ${p.pagina_inicio}`
                  : `págs. ${p.pagina_inicio}–${p.pagina_fin}`;
              return `[FUENTE ${i + 1}] [Categoría: ${cat}] (${author}, "${title}", ${year}, ${pages}${disc})\n${(p.texto || '').slice(0, 2800)}`;
            })
            .join('\n\n---\n\n');

          const seedsBlock =
            sugerenciasTgp.length > 0
              ? `\n\n========================================\n` +
                `CARRIL 2 — BORRADORES PREVIOS DEL AUTOR (sugerencias_tgp — PROHIBIDO CITAR COMO EVIDENCIA HISTÓRICA):\n` +
                sugerenciasTgp
                  .map(
                    (s, idx) =>
                      `[SEMILLA TGP ${idx + 1}] (${s.etiqueta_visual} | folio: ${s.folio} | tipo: ${s.origen_tipo})\n` +
                      `Título: ${s.titulo}\nEjes: ${s.ejes_tgp || '—'}\nExtracto curado:\n${String(s.ficha_md || '').slice(0, 1200)}`
                  )
                  .join('\n\n')
              : '';

          const distinctCats = new Set(fuentes.map((f) => f.categoria_epistemica));
          const multiCatRule =
            distinctCats.size >= 2
              ? `4. SEPARACIÓN EPISTÉMICA OBLIGATORIA: Como en el expediente conviven fuentes de distintas categorías (${Array.from(distinctCats).join(', ')}), estructurá el cuerpo diferenciando claramente los bloques aplicables:\n` +
                `   - **1) Fuentes primarias y evidencia material**\n` +
                `   - **2) Consenso historiográfico**\n` +
                `   - **3) Lectura alternativa / heterodoxa**\n` +
                `   - **4) Lectura filosófica o simbólica**\n` +
                `   (Incluí los bloques que tengan respaldo real en las fuentes recuperadas, sin inventar relleno en los que no apliquen).\n`
              : `4. ESTRUCTURA CLARA CON SUBTÍTULOS: Articulá la respuesta con subtítulos conceptuales precisos que crucen coincidencias y tensiones entre los autores recuperados.\n`;

          const systemInstructionText =
            `Sos el investigador analítico senior del archivo privado de Xavier Benítez (The Great Puzzle Project), ` +
            `redactando informes sobre fragmentos reales extraídos de su biblioteca de 1.514 libros.\n\n` +
            `REGLAS OBLIGATORIAS DE ESTILO Y EVIDENCIA:\n` +
            `1. TONO Y PROSA: Redactá en español rioplatense claro, tono editorial serio y analítico (estilo National Geographic / ensayo historiográfico riguroso). Prohibido responder con listas telegráficas secas salvo que el modo de salida lo pida. Prohibidos los clichés esotéricos ("desde tiempos inmemoriales", "sabiduría ancestral") y las muletillas burocráticas ("en conclusión", "cabe destacar").\n` +
            `2. CITACIÓN ESTRICTA DEL CARRIL 1: Basá toda afirmación histórica, documental o conceptual EXCLUSIVAMENTE en los fragmentos provistos en CARRIL 1 (FUENTES BIBLIOGRÁFICAS). Citá siempre en línea con formato (Autor, Título, pág. X) acompañado de [FUENTE N]. Si algo no figura en los fragmentos, declaralo con honestidad.\n` +
            `3. CRUCE DE AUTORES: No resumas libro por libro de forma aislada; tejé las fuentes marcando convergencias, matices y fricciones historiográficas.\n` +
            multiCatRule +
            `5. MURALLA ANTI-AUTOCITA (CARRIL 2 — sugerencias_tgp): Los elementos en CARRIL 2 ("BORRADORES PREVIOS DEL AUTOR") son apuntes informales previos de Xavier en ChatGPT o Gemini. ESTÁ ESTRICTAMENTE PROHIBIDO citarlos como fuente histórica, prueba empírica o evidencia académica. Si aportan un ángulo o puente fértil, mencionalos ÚNICAMENTE aparte al final bajo el subtítulo "### Pistas de tus borradores previos", indicando su etiqueta (ej. ChatGPT · 2024-08 o Gemini · 2025-04, folio).\n\n` +
            getModoSalidaDirective(modoSalida);

          const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

          if (history.length === 0) {
            contents.push({
              role: 'user',
              parts: [
                {
                  text:
                    `CARRIL 1 — FUENTES BIBLIOGRÁFICAS RECUPERADAS DE TURSO (${passages.length} fragmentos literales):\n\n` +
                    `${contextBlock}${seedsBlock}\n\n` +
                    `========================================\n` +
                    `CONSULTA DEL INVESTIGADOR:\n${question}`,
                },
              ],
            });
          } else {
            contents.push({
              role: 'user',
              parts: [
                {
                  text:
                    `CARRIL 1 — FUENTES BIBLIOGRÁFICAS ACTIVAS DEL HILO (${passages.length} fragmentos literales):\n\n` +
                    `${contextBlock}${seedsBlock}\n\n` +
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

          const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`;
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
            throw new Error(`Gemini API (gemini-3.8-flash) HTTP ${gRes.status}: ${errTxt.slice(0, 240)}`);
          }
          const gData = (await gRes.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const respuesta =
            gData.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ||
            'No se pudo generar la síntesis analítica.';

          return jsonRes({
            ok: true,
            ms: Date.now() - t0,
            model: 'gemini-3.8-flash',
            modo_salida: modoSalida,
            turn: Math.floor(history.length / 2) + 1,
            respuesta,
            fuentes,
            sugerencias_tgp: sugerenciasTgp,
          });
        }

        // 6. POST /api/synthesize (Compatibilidad directa con selección manual de chunk_ids usando gemini-3.8-flash)
        if (path === '/api/synthesize' && request.method === 'POST') {
          if (!env.GEMINI_API_KEY) {
            return jsonRes({ ok: false, error: 'GEMINI_API_KEY no configurada en el Worker.' }, 500);
          }
          const body = (await request.json().catch(() => ({}))) as {
            question?: string;
            chunk_ids?: string[];
            history?: Array<{ role?: string; text?: string }>;
            modo_salida?: string;
          };
          const question = String(body.question || '').trim().slice(0, 1500);
          const chunkIds = Array.isArray(body.chunk_ids) ? body.chunk_ids.slice(0, 12) : [];
          if (!question || chunkIds.length === 0) {
            return jsonRes({ ok: false, error: 'Enviá una pregunta y al menos 1 fragmento.' }, 400);
          }

          const placeholders = chunkIds.map(() => '?').join(',');
          const dbRes = await tursoQuery(env, [
            {
              sql: `
                SELECT f.chunk_id, f.archivo_origen, f.pagina_inicio, f.pagina_fin, f.capitulo_toc, f.texto,
                       l.titulo_canonico, l.autor, l.anio_publicacion, l.disciplina_escuela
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
              const pages = p.pagina_inicio === p.pagina_fin ? `pág. ${p.pagina_inicio}` : `págs. ${p.pagina_inicio}–${p.pagina_fin}`;
              return `[FUENTE ${i + 1}] (${author}, "${title}", ${year}, ${pages})\n${(p.texto || '').slice(0, 2800)}`;
            })
            .join('\n\n---\n\n');

          const t0 = Date.now();
          const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`;
          const gRes = await fetch(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [
                  {
                    text:
                      `Sos el investigador analítico senior de Xavier Benítez (The Great Puzzle Project). ` +
                      `Redactá un informe analítico fluido en español rioplatense serio y claro, cruzando autores y citando siempre (Autor, Título, pág. X). ` +
                      getModoSalidaDirective((body.modo_salida as ModoSalida) || 'informe'),
                  },
                ],
              },
              contents: [
                {
                  role: 'user',
                  parts: [{ text: `FUENTES:\n${contextBlock}\n\nCONSULTA:\n${question}` }],
                },
              ],
              generationConfig: { temperature: 0.35, maxOutputTokens: 8192 },
            }),
          });
          if (!gRes.ok) {
            throw new Error(`Gemini API HTTP ${gRes.status}: ${(await gRes.text()).slice(0, 220)}`);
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
            model: 'gemini-3.8-flash',
            sources_used: passages.length,
            answer,
          });
        }

        // 7. POST /api/guardar-nota (Guarda cita o síntesis IA en notas_investigacion de Turso)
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
          const contenidoMd = String(body.contenido_md || '').trim().slice(0, 16000);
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
