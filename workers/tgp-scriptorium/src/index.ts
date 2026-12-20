interface Env {
  ASSETS: Fetcher;
  PANLINGUA_DB?: D1Database;
  BENTO_DB?: D1Database;
  TGP_STORAGE?: R2Bucket;
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  GEMINI_API_KEY: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL_SMART?: string;
  GEMINI_MODEL_PRO?: string;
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
type LenteEpistemico = 'erudito_estricto' | 'unificado_recepcion';
type CapaEpistemica = 'primaria_filologica' | 'academica_secundaria' | 'recepcion_heterodoxa';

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
  'informe', 'acerca', 'relacion', 'existe', 'dice', 'dicen', 'autores', 'libros',
  'fuente', 'fuentes', 'cita', 'citas', 'profundiza', 'contrasta', 'resumen', 'sintesis',
  'comparacion', 'compara', 'cruce', 'diferencia', 'diferencias',
]);

// Puente léxico español -> glosa comparativa inglesa / raíz clásica para tgp-panlingua (Concept está en inglés e IPA)
const PANLINGUA_BRIDGE: Record<string, string[]> = {
  mundo: ['world', 'kosmos'],
  cosmos: ['kosmos', 'world', 'ornament'],
  tierra: ['earth', 'land', 'soil', 'khthon'],
  alma: ['soul', 'spirit', 'breath', 'anima'],
  espiritu: ['spirit', 'breath', 'wind'],
  mente: ['mind', 'think', 'thought'],
  palabra: ['word', 'speech', 'speak', 'logos'],
  logos: ['word', 'speech', 'logos'],
  fuego: ['fire', 'burn'],
  agua: ['water', 'river', 'sea', 'ocean'],
  cielo: ['sky', 'heaven'],
  sol: ['sun', 'light'],
  luna: ['moon', 'month'],
  dios: ['god', 'deity'],
  sagrado: ['sacred', 'holy'],
  ley: ['law', 'custom', 'dharma', 'nomos'],
  dharma: ['dharma', 'law', 'truth'],
  verdad: ['truth', 'true'],
  tiempo: ['time', 'year', 'age'],
  muerte: ['death', 'die'],
  vida: ['life', 'live'],
  piedra: ['stone', 'rock'],
  sangre: ['blood'],
  sombra: ['shadow', 'shade'],
  nombre: ['name'],
  rey: ['king', 'chief', 'ruler'],
};

const RUBROS_CERRADOS = [
  'Historia',
  'Filosofia',
  'Arqueologia',
  'Antropologia',
  'Ciencia_Astronomia_y_Epistemologia',
  'Geografia_Geologia_y_Paleociencias',
  'Mitologia_y_Religiones',
  'Esoterismo_y_Hermetismo',
  'Tradicion_Alternativa',
  'Literatura_y_Arte',
] as const;

const RUBROS_SET = new Set<string>(RUBROS_CERRADOS);

async function embedQuery768(env: Env, text: string): Promise<string | null> {
  if (!env.GEMINI_API_KEY || !text.trim()) return null;
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text: text.slice(0, 1200) }] },
          taskType: 'RETRIEVAL_QUERY',
          outputDimensionality: 768,
        }),
      }
    );
    if (!r.ok) return null;
    const d = (await r.json()) as { embedding?: { values?: number[] } };
    const vals = d?.embedding?.values;
    if (!Array.isArray(vals) || vals.length !== 768) return null;
    return JSON.stringify(vals);
  } catch {
    return null;
  }
}

/**
 * Mapeo exhaustivo y no peyorativo sobre `libros` en Turso:
 * Prioriza `l.corpus_estatuto` (Fase 2) y mantiene el fallback heurístico solo si alguna fila no estuviera etiquetada.
 */
const STRATUM_CASE_SQL = `
CASE
  WHEN l.corpus_estatuto = 'clasico_antiguo' THEN 'primaria_filologica'
  WHEN l.corpus_estatuto = 'tradicion_alternativa' THEN 'recepcion_heterodoxa'
  WHEN l.corpus_estatuto = 'academico_critico' THEN 'academica_secundaria'
  WHEN l.disciplina_escuela IS NULL OR TRIM(l.disciplina_escuela) = '' OR LOWER(TRIM(l.disciplina_escuela)) = 'desconocido'
    THEN 'academica_secundaria'
  WHEN LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*filolog*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*historiografía grecorromana*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*historiografía clásica*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*geografía clásica*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*literatura clásica*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*literatura griega*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*literatura latina*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*literatura sánscrita*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*literatura medieval*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*filosofía antigua*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*patrística*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*papirolog*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*epigraf*'
    OR LOWER(COALESCE(l.disciplina_escuela,'')) GLOB '*fuentes primarias*'
    OR LOWER(COALESCE(l.archivo_origen,'')) GLOB '*04_canonicos_religiosos*'
    OR LOWER(COALESCE(l.editorial,'')) GLOB '*gredos*'
    OR LOWER(COALESCE(l.editorial,'')) GLOB '*loeb*'
    OR LOWER(COALESCE(l.editorial,'')) GLOB '*belles lettres*'
    OR LOWER(COALESCE(l.anio_publicacion,'')) GLOB '*a.c.*'
    OR LOWER(COALESCE(l.anio_publicacion,'')) GLOB '*a. c.*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*sutra *'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*dhammapada*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*upanishad*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*bhagavad*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*evangelio*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*apócrifo*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*códice*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*enéadas*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*anábasis*'
    OR LOWER(COALESCE(l.titulo_canonico,'')) GLOB '*corpus hermeticum*'
    THEN 'primaria_filologica'
  WHEN LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*pseudoarqueolog*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*alternativ*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*ocultism*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*teosof*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*esoteri*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*new age*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*canalizaci*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*autoayuda*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*magia*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*masoner*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*francmason*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*rosacruz*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*astrolog*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*parapsicolog*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*ufolog*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*paleocontacto*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*tradicionalismo*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*perenn*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*neotantra*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*cuarto camino*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*hermetism*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*alquimi*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*revisionismo*'
    OR LOWER(COALESCE(l.disciplina_escuela,'') || ' ' || COALESCE(l.archivo_origen,'')) GLOB '*difusionismo*'
    THEN 'recepcion_heterodoxa'
  ELSE 'academica_secundaria'
END
`;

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

/**
 * Normaliza macrones/diacríticos (ej. Mahāyāna -> Mahayana), preserva compuestos con guion
 * como frases ("Nag-Hammadi" -> `"Nag Hammadi"`) y elimina todo carácter especial que rompa FTS5.
 */
function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ʰʼˈˌːʔ]/g, '');
}

function buildSafeFtsQueries(raw: string): { strictAndQ: string; safeOrQ: string; cleanTerms: string[] } {
  const base = stripDiacritics(raw.trim().slice(0, 420));

  // 1. Detectar compuestos unidos por guion (ej. Nag-Hammadi -> frase "Nag Hammadi")
  const hyphenPhrases: string[] = [];
  const withoutHyphens = base.replace(/\b([A-Za-z0-9]{2,})(?:[-–—]([A-Za-z0-9]{2,}))+\b/g, (full) => {
    const parts = full
      .split(/[-–—]+/)
      .map((p) => p.replace(/[^A-Za-z0-9]/g, ''))
      .filter((p) => p.length >= 2);
    if (parts.length >= 2) {
      hyphenPhrases.push(`"${parts.join(' ')}"`);
    }
    return ' ';
  });

  // 2. Sanitizar cualquier carácter que rompa la gramática FTS5 de SQLite (-, ', ", :, *, paréntesis, etc.)
  const cleaned = withoutHyphens.replace(/[^A-Za-z0-9\s]/g, ' ');
  const rawTokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const keywords = rawTokens.filter((t) => t.length >= 3 && !SPANISH_STOPWORDS.has(t.toLowerCase()));
  const chosen = (keywords.length > 0 ? keywords : rawTokens).slice(0, 9);

  const quotedTokens = chosen.map((t) => `"${t}"`);
  const allClauses = [...new Set([...hyphenPhrases, ...quotedTokens])].slice(0, 10);

  if (allClauses.length === 0) {
    return { strictAndQ: '', safeOrQ: '', cleanTerms: [] };
  }

  const strictAndQ = allClauses.slice(0, 5).join(' ');
  const safeOrQ = allClauses.join(' OR ');
  return { strictAndQ, safeOrQ, cleanTerms: chosen };
}

async function queryPanlinguaD1(
  db: D1Database | undefined,
  rawInput: string
): Promise<{ entries: Array<Record<string, unknown>>; rows_read: number; fts_query: string; ms: number }> {
  const t0 = Date.now();
  if (!db) {
    return { entries: [], rows_read: 0, fts_query: '', ms: 0 };
  }
  const { cleanTerms } = buildSafeFtsQueries(rawInput);
  if (cleanTerms.length === 0) {
    return { entries: [], rows_read: 0, fts_query: '', ms: 0 };
  }

  const directTerms = cleanTerms
    .slice(0, 6)
    .map((w) => w.toLowerCase().replace(/[^a-z0-9]/gi, ''))
    .filter((w) => w.length >= 2);

  const bridgeOnly = new Set<string>();
  for (const term of directTerms) {
    const bridged = PANLINGUA_BRIDGE[term];
    if (bridged) {
      for (const b of bridged) {
        const cleanB = b.toLowerCase().replace(/[^a-z0-9]/gi, '');
        if (cleanB && !directTerms.includes(cleanB)) bridgeOnly.add(cleanB);
      }
    }
  }

  if (directTerms.length === 0 && bridgeOnly.size === 0) {
    return { entries: [], rows_read: 0, fts_query: '', ms: 0 };
  }

  const sql = `
    SELECT DISTINCT Language, Macroarea, Concept, Tribal_Word
    FROM lexico_periferico
    WHERE rowid IN (
      SELECT rowid FROM panlingua_fts WHERE panlingua_fts MATCH ?1 LIMIT 18
    )
    ORDER BY CASE
      WHEN Language IN ('Ancient Greek', 'Latin', 'Sanskrit', 'Old High German', 'Old English', 'Proto Polynesian', 'Guaraní') THEN 0
      ELSE 1
    END
    LIMIT 5
  `;

  let entries: Array<Record<string, unknown>> = [];
  let totalRowsRead = 0;
  let usedQuery = '';

  if (directTerms.length > 0) {
    usedQuery = directTerms.map((t) => `"${t}"`).join(' OR ');
    const r1 = await db.prepare(sql).bind(usedQuery).all();
    entries = (r1.results || []) as Array<Record<string, unknown>>;
    totalRowsRead += Number(r1.meta?.rows_read ?? 0);
  }

  if (entries.length === 0 && bridgeOnly.size > 0) {
    const bridgeQ = Array.from(bridgeOnly).slice(0, 8).map((t) => `"${t}"`).join(' OR ');
    usedQuery = bridgeQ;
    const r2 = await db.prepare(sql).bind(bridgeQ).all();
    entries = (r2.results || []) as Array<Record<string, unknown>>;
    totalRowsRead += Number(r2.meta?.rows_read ?? 0);
  }

  return {
    entries,
    rows_read: totalRowsRead,
    fts_query: usedQuery,
    ms: Date.now() - t0,
  };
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
    signal: AbortSignal.timeout(15000),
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
        `- Presentá con máxima seriedad técnica el contraste entre el estrato erudito/académico y las lecturas de recepción heterodoxa, SIN tono de debunking condescendiente ni credulidad acrítica.`
      );
    case 'ficha_libro':
      return (
        `MODO DE SALIDA ACTIVO: FICHA CONCEPTUAL Y BIBLIOGRÁFICA PARA CAPÍTULO DE LIBRO / BÓVEDA OBSIDIAN.\n` +
        `- Estructurá con precisión quirúrgica: 1) Tesis nuclear que emerge de los pasajes, 2) Mapa de conceptos y raíces clave, 3) Cruce comparativo de autores recuperados con citas exactas (Autor, Título, pág. X) indicando su estrato, 4) Citas textuales breves de alto valor probatorio, 5) Líneas abiertas.`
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
            // Lee 1 fila del contador interno en vez de escanear las ~385.213 filas de fragmentos
            { sql: "SELECT COALESCE(seq, 0) FROM sqlite_sequence WHERE name = 'fragmentos' LIMIT 1" },
            { sql: `SELECT (${STRATUM_CASE_SQL}) AS estrato, COUNT(*) AS cnt FROM libros l GROUP BY estrato` },
          ]);
          let totalSemillas = 0;
          try {
            const sRes = await tursoQuery(env, [{ sql: 'SELECT COUNT(*) FROM semillas_tgp' }]);
            totalSemillas = Number(sRes[0].response?.result?.rows?.[0]?.[0]?.value ?? 0);
          } catch {
            totalSemillas = 0;
          }
          const estratos: Record<string, number> = {};
          for (const r of rowsToObjects(res[2].response?.result)) {
            if (r.estrato) estratos[r.estrato] = Number(r.cnt || 0);
          }
          return jsonRes({
            ok: true,
            user: auth.user,
            model: 'gemini-3.8-flash',
            panlingua_bound: Boolean(env.PANLINGUA_DB),
            total_libros: Number(res[0].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            total_fragmentos: Number(res[1].response?.result?.rows?.[0]?.[0]?.value ?? 0),
            estratos_libros: estratos,
            total_semillas_tgp: totalSemillas,
            ms: Date.now() - t0,
          });
        }

        // 2. GET /api/panlingua?q=... (Lupa Léxica Rápida $0 IA sobre Cloudflare D1 tgp-panlingua)
        if (path === '/api/panlingua') {
          const rawQ = (url.searchParams.get('q') || '').trim();
          if (!rawQ) {
            return jsonRes({ ok: false, error: 'Ingresá un término o raíz para buscar en Panlingua.' }, 400);
          }
          if (!env.PANLINGUA_DB) {
            return jsonRes({ ok: false, error: 'Binding PANLINGUA_DB no disponible en este entorno.' }, 503);
          }
          const lex = await queryPanlinguaD1(env.PANLINGUA_DB, rawQ);
          return jsonRes({
            ok: true,
            query: rawQ,
            fts_query: lex.fts_query,
            rows_read: lex.rows_read,
            ms: lex.ms,
            entries: lex.entries,
          });
        }

        // 3. GET /api/filters (Desplegable único Todas las disciplinas -> Catálogo cerrado de 10 Rubros)
        if (path === '/api/filters') {
          const res = await tursoQuery(env, [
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
            disciplina_escuela: [...RUBROS_CERRADOS],
            epoca_estudiada: extract(0),
            idioma: extract(1),
            autor: extract(2),
            ola: extract(3),
          });
        }

        // 4. GET /api/search (Modo "Solo Buscador ($0 IA)")
        if (path === '/api/search') {
          const rawQ = url.searchParams.get('q') || '';
          const { strictAndQ, safeOrQ } = buildSafeFtsQueries(rawQ);
          const ftsQ = strictAndQ || safeOrQ;
          if (!ftsQ) {
            return jsonRes({ ok: false, error: 'Ingresá al menos una palabra válida de búsqueda.' }, 400);
          }

          const limit = Math.max(1, Math.min(30, Number(url.searchParams.get('limit') || 15)));
          const disciplina = (url.searchParams.get('disciplina') || '').trim();
          const epoca = (url.searchParams.get('epoca') || '').trim();
          const idioma = (url.searchParams.get('idioma') || '').trim();
          const autor = (url.searchParams.get('autor') || '').trim();
          const ola = (url.searchParams.get('ola') || '').trim();
          const lente = (url.searchParams.get('lente') || '').trim() as LenteEpistemico;
          const estratosParam = (url.searchParams.get('estratos') || '').trim();
          const estratos = estratosParam
            ? estratosParam.split(',').map((s) => s.trim()).filter((s): s is CapaEpistemica =>
                s === 'primaria_filologica' || s === 'academica_secundaria' || s === 'recepcion_heterodoxa'
              )
            : [];

          const wheres: string[] = ['fragmentos_fts MATCH ?'];
          const args: TursoArg[] = [{ type: 'text', value: ftsQ }];

          if (lente === 'erudito_estricto') {
            wheres.push(`(${STRATUM_CASE_SQL}) IN ('primaria_filologica', 'academica_secundaria')`);
          } else if (estratos.length > 0 && estratos.length < 3) {
            const ph = estratos.map(() => '?').join(',');
            wheres.push(`(${STRATUM_CASE_SQL}) IN (${ph})`);
            for (const e of estratos) args.push({ type: 'text', value: e });
          }

          if (disciplina) {
            if (RUBROS_SET.has(disciplina)) {
              wheres.push("COALESCE(l.rubros_json, '') LIKE ?");
              args.push({ type: 'text', value: `%"${disciplina}"%` });
            } else {
              wheres.push('l.disciplina_escuela = ?');
              args.push({ type: 'text', value: disciplina });
            }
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
              f.texto AS texto_crudo,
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
              (${STRATUM_CASE_SQL}) AS capa_epistemica,
              snippet(fragmentos_fts, 0, '<mark>', '</mark>', '...', 34) AS extracto
            FROM fragmentos_fts
            JOIN fragmentos f ON f.id = fragmentos_fts.rowid
            LEFT JOIN libros l ON l.book_hash = f.book_hash
            WHERE ${wheres.join(' AND ')}
            ORDER BY bm25(fragmentos_fts)
            LIMIT ?
          `;

          const t0 = Date.now();
          let res = await tursoQuery(env, [{ sql, args }]);
          let items = rowsToObjects(res[0].response?.result);
          if (items.length === 0 && safeOrQ && safeOrQ !== ftsQ) {
            const fallbackArgs = [...args];
            fallbackArgs[0] = { type: 'text', value: safeOrQ };
            res = await tursoQuery(env, [{ sql, args: fallbackArgs }]);
            items = rowsToObjects(res[0].response?.result);
          }

          return jsonRes({
            ok: true,
            query: rawQ.trim(),
            ms: Date.now() - t0,
            total_returned: items.length,
            results: items,
          });
        }

        // 5. GET /api/context?book_hash=...&idx=...
        if (path === '/api/context') {
          const bookHash = (url.searchParams.get('book_hash') || '').trim();
          const idx = Number(url.searchParams.get('idx') || 0);
          if (!bookHash || !Number.isFinite(idx)) {
            return jsonRes({ ok: false, error: 'Parámetros book_hash e idx requeridos.' }, 400);
          }

          const t0 = Date.now();
          const res = await tursoQuery(env, [
            {
              sql: `SELECT l.*, (${STRATUM_CASE_SQL}) AS capa_epistemica FROM libros l WHERE l.book_hash = ? LIMIT 1`,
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

        // 6. POST /api/chat (Cuotas por Estrato: Erudito Top 10 vs Unificado 6+4 + Panlingua D1 opcional + Semillas TGP)
        if ((path === '/api/chat' || path === '/chat') && request.method === 'POST') {
          if (!env.GEMINI_API_KEY) {
            return jsonRes({ ok: false, error: 'GEMINI_API_KEY no configurada en el Worker.' }, 500);
          }
          const body = (await request.json().catch(() => ({}))) as {
            question?: string;
            history?: Array<{ role?: string; text?: string }>;
            lente_epistemico?: string;
            cruzar_panlingua?: boolean;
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

          const lente: LenteEpistemico =
            body.lente_epistemico === 'erudito_estricto' ? 'erudito_estricto' : 'unificado_recepcion';
          const cruzarPanlingua = Boolean(body.cruzar_panlingua);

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
          const searchSeedText =
            history.length > 0 && question.split(/\s+/).length <= 7
              ? `${history[0].text} ${question}`
              : question;
          const { strictAndQ, safeOrQ } = buildSafeFtsQueries(searchSeedText);

          const buildStratumStmt = (
            ftsMatch: string,
            stratumCondition: string,
            limitNum: number
          ) => {
            const wheres: string[] = ['fragmentos_fts MATCH ?', stratumCondition];
            const args: TursoArg[] = [{ type: 'text', value: ftsMatch }];

            const disciplina = String(body.disciplina || '').trim();
            const epoca = String(body.epoca || '').trim();
            const idioma = String(body.idioma || '').trim();
            const autor = String(body.autor || '').trim();
            const ola = String(body.ola || '').trim();

            if (disciplina) {
              if (RUBROS_SET.has(disciplina)) {
                wheres.push("COALESCE(l.rubros_json, '') LIKE ?");
                args.push({ type: 'text', value: `%"${disciplina}"%` });
              } else {
                wheres.push('l.disciplina_escuela = ?');
                args.push({ type: 'text', value: disciplina });
              }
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
            args.push({ type: 'integer', value: String(limitNum) });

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
                (${STRATUM_CASE_SQL}) AS capa_epistemica,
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

          const COND_ERUDITO = `(${STRATUM_CASE_SQL}) IN ('primaria_filologica', 'academica_secundaria')`;
          const COND_RECEPCION = `(${STRATUM_CASE_SQL}) = 'recepcion_heterodoxa'`;

          let passages: Array<Record<string, string | null>> = [];

          // ── CARRIL 1: Búsqueda por Cuotas según Lente Epistémico ──
          if (lente === 'erudito_estricto') {
            if (strictAndQ) {
              const rStrict = await tursoQuery(env, [buildStratumStmt(strictAndQ, COND_ERUDITO, 10)]);
              passages = rowsToObjects(rStrict[0].response?.result);
            }
            if (passages.length < 5 && safeOrQ && safeOrQ !== strictAndQ) {
              const rOr = await tursoQuery(env, [buildStratumStmt(safeOrQ, COND_ERUDITO, 10)]);
              const seen = new Set(passages.map((p) => p.chunk_id));
              for (const row of rowsToObjects(rOr[0].response?.result)) {
                if (!seen.has(row.chunk_id)) {
                  passages.push(row);
                  seen.add(row.chunk_id);
                  if (passages.length >= 10) break;
                }
              }
            }
          } else {
            // Modo Unificado (Cruce Cultural): Cuotas en paralelo -> Top 6 Erudito + Top 4 Recepción Heterodoxa
            let eruditoRows: Array<Record<string, string | null>> = [];
            let recepcionRows: Array<Record<string, string | null>> = [];

            if (strictAndQ) {
              const rBoth = await tursoQuery(env, [
                buildStratumStmt(strictAndQ, COND_ERUDITO, 6),
                buildStratumStmt(strictAndQ, COND_RECEPCION, 4),
              ]);
              eruditoRows = rowsToObjects(rBoth[0].response?.result);
              recepcionRows = rowsToObjects(rBoth[1].response?.result);
            }
            if ((eruditoRows.length < 6 || recepcionRows.length < 4) && safeOrQ && safeOrQ !== strictAndQ) {
              const rBothOr = await tursoQuery(env, [
                buildStratumStmt(safeOrQ, COND_ERUDITO, 6),
                buildStratumStmt(safeOrQ, COND_RECEPCION, 4),
              ]);
              const seenE = new Set(eruditoRows.map((p) => p.chunk_id));
              for (const row of rowsToObjects(rBothOr[0].response?.result)) {
                if (!seenE.has(row.chunk_id) && eruditoRows.length < 6) {
                  eruditoRows.push(row);
                  seenE.add(row.chunk_id);
                }
              }
              const seenR = new Set(recepcionRows.map((p) => p.chunk_id));
              for (const row of rowsToObjects(rBothOr[1].response?.result)) {
                if (!seenR.has(row.chunk_id) && recepcionRows.length < 4) {
                  recepcionRows.push(row);
                  seenR.add(row.chunk_id);
                }
              }
            }
            passages = [...eruditoRows, ...recepcionRows];
          }

          if (passages.length === 0 && pinnedChunkIds.length > 0) {
            const ph = pinnedChunkIds.map(() => '?').join(',');
            const resPin = await tursoQuery(env, [
              {
                sql: `
                  SELECT
                    f.chunk_id, f.book_hash, f.archivo_origen, f.capitulo_toc,
                    f.pagina_inicio, f.pagina_fin, f.indice_fragmento, f.texto,
                    l.titulo_canonico, l.autor, l.anio_publicacion, l.editorial,
                    l.idioma, l.disciplina_escuela, l.epoca_estudiada, l.temas_clave, l.ola,
                    (${STRATUM_CASE_SQL}) AS capa_epistemica
                  FROM fragmentos f
                  LEFT JOIN libros l ON l.book_hash = f.book_hash
                  WHERE f.chunk_id IN (${ph})
                `,
                args: pinnedChunkIds.map((id) => ({ type: 'text', value: id })),
              },
            ]);
            passages = rowsToObjects(resPin[0].response?.result);
          }

          // ── APOYO LÉXICO OPCIONAL (Cloudflare D1 tgp-panlingua en solo lectura) ──
          const panlinguaResult = cruzarPanlingua
            ? await queryPanlinguaD1(env.PANLINGUA_DB, searchSeedText).catch(() => ({
                entries: [],
                rows_read: 0,
                fts_query: '',
                ms: 0,
              }))
            : { entries: [], rows_read: 0, fts_query: '', ms: 0 };

          // ── BÚSQUEDA HÍBRIDA (FTS5 + Vector 768d sobre catálogo libros y semillas_tgp) ──
          const queryVec768 = await embedQuery768(env, searchSeedText);
          const activeRubro = String(body.disciplina || '').trim();
          const hasRubroFilter = RUBROS_SET.has(activeRubro);

          // Recomendación semántica en Carril 1 (`libros` via índice ANN vector_top_k('idx_libros_emb', ...)) + refuerzo si FTS5 devolvió < 6 pasajes
          let librosSemantica: Array<Record<string, unknown>> = [];
          if (queryVec768) {
            try {
              const vecBookWhere = hasRubroFilter
                ? "WHERE COALESCE(l.rubros_json, '') LIKE ?"
                : '';
              const vecBookArgs: TursoArg[] = [{ type: 'text', value: queryVec768 }];
              vecBookArgs.push({ type: 'integer', value: hasRubroFilter ? '25' : '5' });
              if (hasRubroFilter) vecBookArgs.push({ type: 'text', value: `%"${activeRubro}"%` });
              const vbRes = await tursoQuery(env, [
                {
                  sql: `
                    SELECT l.book_hash, l.titulo_canonico, l.autor, l.anio_publicacion, l.corpus_estatuto, l.rubros_json
                    FROM vector_top_k('idx_libros_emb', vector32(?), ?) vt
                    JOIN libros l ON l.rowid = vt.id
                    ${vecBookWhere}
                    LIMIT 5
                  `,
                  args: vecBookArgs,
                },
              ]);
              librosSemantica = rowsToObjects(vbRes[0].response?.result);

              if (passages.length < 6 && librosSemantica.length > 0) {
                const existingHashes = new Set(passages.map((p) => p.book_hash));
                const missingHashes = librosSemantica
                  .map((b) => String(b.book_hash || ''))
                  .filter((h) => h && !existingHashes.has(h))
                  .slice(0, 3);
                if (missingHashes.length > 0) {
                  const ph = missingHashes.map(() => '?').join(',');
                  const extraRes = await tursoQuery(env, [
                    {
                      sql: `
                        SELECT
                          f.chunk_id, f.book_hash, f.archivo_origen, f.capitulo_toc,
                          f.pagina_inicio, f.pagina_fin, f.indice_fragmento, f.texto,
                          l.titulo_canonico, l.autor, l.anio_publicacion, l.editorial,
                          l.idioma, l.disciplina_escuela, l.epoca_estudiada, l.temas_clave, l.ola,
                          (${STRATUM_CASE_SQL}) AS capa_epistemica
                        FROM fragmentos f
                        JOIN libros l ON l.book_hash = f.book_hash
                        WHERE f.book_hash IN (${ph}) AND f.indice_fragmento IN (0, 1, 2)
                        GROUP BY f.book_hash
                        LIMIT 3
                      `,
                      args: missingHashes.map((h) => ({ type: 'text', value: h })),
                    },
                  ]);
                  const seenChunks = new Set(passages.map((p) => p.chunk_id));
                  for (const row of rowsToObjects(extraRes[0].response?.result)) {
                    if (lente === 'erudito_estricto' && row.capa_epistemica === 'recepcion_heterodoxa') continue;
                    if (!seenChunks.has(row.chunk_id)) {
                      passages.push(row);
                      seenChunks.add(row.chunk_id);
                    }
                  }
                }
              }
            } catch {
              librosSemantica = [];
            }
          }

          // ── CARRIL 2 (AISLADO): Híbrido FTS5 + Vector 768d (RRF) sobre semillas_tgp ──
          let sugerenciasTgp: Array<Record<string, unknown>> = [];
          const seedQ = safeOrQ || strictAndQ;
          if (seedQ || queryVec768) {
            try {
              const stmts: Array<{ sql: string; args?: TursoArg[] }> = [];
              const seedRubroClause = hasRubroFilter ? " AND COALESCE(s.rubros_json, '') LIKE ?" : '';

              if (seedQ) {
                const ftsArgs: TursoArg[] = [{ type: 'text', value: seedQ }];
                if (hasRubroFilter) ftsArgs.push({ type: 'text', value: `%"${activeRubro}"%` });
                stmts.push({
                  sql: `
                    SELECT
                      s.folio, s.source, s.anio, s.mes, s.fecha_original,
                      s.origen_tipo, s.categoria_previa, s.titulo, s.ejes_tgp, s.ficha_md, s.modelo_curacion,
                      s.rubros_json, s.corpus_estatuto
                    FROM semillas_tgp_fts
                    JOIN semillas_tgp s ON s.folio = semillas_tgp_fts.folio
                    WHERE semillas_tgp_fts MATCH ?${seedRubroClause}
                    ORDER BY bm25(semillas_tgp_fts)
                    LIMIT 6
                  `,
                  args: ftsArgs,
                });
              }

              if (queryVec768) {
                const vecWhere = hasRubroFilter
                  ? "WHERE s.emb IS NOT NULL AND COALESCE(s.rubros_json, '') LIKE ?"
                  : 'WHERE s.emb IS NOT NULL';
                const vecArgs: TursoArg[] = [];
                if (hasRubroFilter) vecArgs.push({ type: 'text', value: `%"${activeRubro}"%` });
                vecArgs.push({ type: 'text', value: queryVec768 });
                stmts.push({
                  sql: `
                    SELECT
                      s.folio, s.source, s.anio, s.mes, s.fecha_original,
                      s.origen_tipo, s.categoria_previa, s.titulo, s.ejes_tgp, s.ficha_md, s.modelo_curacion,
                      s.rubros_json, s.corpus_estatuto
                    FROM semillas_tgp s
                    ${vecWhere}
                    ORDER BY vector_distance_cos(s.emb, vector32(?)) ASC
                    LIMIT 6
                  `,
                  args: vecArgs,
                });
              }

              const sRes = await tursoQuery(env, stmts);
              const ftsRows = seedQ ? rowsToObjects(sRes[0]?.response?.result) : [];
              const vecRows = queryVec768 ? rowsToObjects(sRes[seedQ ? 1 : 0]?.response?.result) : [];

              const rrfMap = new Map<string, { row: Record<string, string | null>; score: number; fromFts: boolean; fromVec: boolean }>();
              ftsRows.forEach((row, idx) => {
                const k = String(row.folio || '');
                if (!k) return;
                const cur = rrfMap.get(k) || { row, score: 0, fromFts: false, fromVec: false };
                cur.score += 1 / (60 + idx + 1);
                cur.fromFts = true;
                rrfMap.set(k, cur);
              });
              vecRows.forEach((row, idx) => {
                const k = String(row.folio || '');
                if (!k) return;
                const cur = rrfMap.get(k) || { row, score: 0, fromFts: false, fromVec: false };
                cur.score += 1.15 / (60 + idx + 1);
                cur.fromVec = true;
                rrfMap.set(k, cur);
              });

              const ranked = Array.from(rrfMap.values())
                .sort((a, b) => b.score - a.score)
                .slice(0, 4);

              sugerenciasTgp = ranked.map(({ row: s, fromFts, fromVec }) => {
                const srcUpper = s.source === 'chatgpt' ? 'CHATGPT' : 'GEMINI';
                const tipoCap = s.origen_tipo === 'rescatada' ? 'Rescatada' : 'Pura';
                const ym = `${s.anio}-${String(s.mes || '01').padStart(2, '0')}`;
                const matchMode = fromFts && fromVec ? 'Híbrido' : fromVec ? 'Vector 768d' : 'FTS5';
                return {
                  folio: s.folio,
                  source: s.source,
                  anio: Number(s.anio || 0),
                  mes: Number(s.mes || 0),
                  fecha_original: s.fecha_original,
                  origen_tipo: s.origen_tipo,
                  categoria_previa: s.categoria_previa || '',
                  titulo: s.titulo,
                  ejes_tgp: s.ejes_tgp,
                  ficha_md: s.ficha_md,
                  modelo_curacion: s.modelo_curacion,
                  rubros_json: s.rubros_json || '[]',
                  corpus_estatuto: s.corpus_estatuto || 'pensamiento_propio',
                  match_mode: matchMode,
                  etiqueta_visual: `${srcUpper} · ${ym} · ${tipoCap} · ${matchMode}`,
                };
              });
            } catch {
              sugerenciasTgp = [];
            }
          }

          const fuentes = passages.map((p, idx) => ({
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
            capa_epistemica: (p.capa_epistemica || 'academica_secundaria') as CapaEpistemica,
            epoca_estudiada: p.epoca_estudiada || '',
            temas_clave: p.temas_clave || '',
            capitulo_toc: p.capitulo_toc || '',
            pagina_inicio: p.pagina_inicio,
            pagina_fin: p.pagina_fin,
            indice_fragmento: p.indice_fragmento,
            ola: p.ola || 'ola1',
            extracto: p.extracto || (p.texto || '').slice(0, 340) + '...',
            texto_crudo: (p.texto || '').slice(0, 4200),
          }));

          const cuotasResumen = {
            erudito_count: fuentes.filter((f) => f.capa_epistemica !== 'recepcion_heterodoxa').length,
            recepcion_count: fuentes.filter((f) => f.capa_epistemica === 'recepcion_heterodoxa').length,
          };

          if (fuentes.length === 0) {
            return jsonRes({
              ok: true,
              ms: Date.now() - t0,
              lente_epistemico: lente,
              cuotas: cuotasResumen,
              modo_salida: modoSalida,
              turn: Math.floor(history.length / 2) + 1,
              respuesta:
                'No se hallaron fragmentos literales en los 1.514 libros para esa combinación de términos y estrato epistémico. Probá reformular con sustantivos clave o nombres propios.',
              fuentes: [],
              apoyo_etimologico: panlinguaResult.entries,
              panlingua_rows_read: panlinguaResult.rows_read,
              sugerencias_tgp: sugerenciasTgp,
            });
          }

          const contextBlock = fuentes
            .map((p) => {
              const disc = p.disciplina_escuela && p.disciplina_escuela !== 'Desconocido' ? ` · ${p.disciplina_escuela}` : '';
              const pages =
                p.pagina_inicio === p.pagina_fin
                  ? `pág. ${p.pagina_inicio}`
                  : `págs. ${p.pagina_inicio}–${p.pagina_fin}`;
              return `[FUENTE ${p.fuente_num}] [Estrato: ${p.capa_epistemica}] (${p.autor}, "${p.titulo_canonico}", ${p.anio_publicacion}, ${pages}${disc})\n${p.texto_crudo.slice(0, 2800)}`;
            })
            .join('\n\n---\n\n');

          const panlinguaBlock =
            panlinguaResult.entries.length > 0
              ? `\n\n========================================\n` +
                `APOYO ETIMOLÓGICO Y LÉXICO COMPARADO (tgp-panlingua D1 — solo lectura, ${panlinguaResult.entries.length} lemas):\n` +
                panlinguaResult.entries
                  .map(
                    (e, i) =>
                      `[LEMA D1-${i + 1}] Idioma: ${e.Language} (${e.Macroarea}) | Concepto: "${e.Concept}" -> Forma/Raíz: ${e.Tribal_Word}`
                  )
                  .join('\n')
              : '';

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

          const lenteRule =
            lente === 'erudito_estricto'
              ? `4. LENTE ACTIVO — MODO ERUDITO ESTRICTO: Trabajás exclusivamente con fuentes de estrato "primaria_filologica" y "academica_secundaria". Articulá el análisis diferenciando la evidencia textual primaria del comentario historiográfico universitario.`
              : `4. LENTE ACTIVO — MODO UNIFICADO (CRUCE CULTURAL RESPETUOSO): En el expediente conviven ${cuotasResumen.erudito_count} fuentes eruditas ("primaria_filologica" / "academica_secundaria") y ${cuotasResumen.recepcion_count} fuentes de "recepcion_heterodoxa".\n` +
                `   - Presentá PRIMERO el Estrato 1 (Base documental, filológica y consenso historiográfico).\n` +
                `   - Luego, si hay fuentes de "recepcion_heterodoxa" pertinentes, integralas en su PROPIO bloque diferenciado ("Estrato 2: Historia de la recepción y lecturas simbólicas/heterodoxas"), redactado en clave de *historia de la recepción cultural* (como testimonio legítimo de cómo el motivo sobrevive, se reinterpreta y muta en el imaginario moderno). PROHIBIDO el tono de debunking soberbio y PROHIBIDO mezclarlas dentro de las fuentes primarias.`;

          const etimologiaRule = cruzarPanlingua
            ? `5. VERIFICACIÓN FILOLÓGICA Y ETIMOLÓGICA (PANLINGUA D1 ACTIVO): Cuando un concepto clave aparezca en lengua clásica u original, verificá su raíz/etimología precisa apoyándote en el bloque APOYO ETIMOLÓGICO (sin inventar raíces falsas) y señalá con rigor si alguna fuente recuperada usa una traducción libre, anacrónica o imprecisa.\n`
            : '';

          const systemInstructionText =
            `Sos el investigador analítico senior del archivo privado de Xavier Benítez (The Great Puzzle Project), ` +
            `redactando informes sobre fragmentos reales extraídos de su biblioteca de 1.514 libros.\n\n` +
            `REGLAS OBLIGATORIAS DE ESTILO Y EVIDENCIA:\n` +
            `1. TONO Y PROSA: Redactá en español rioplatense claro, tono editorial serio y analítico (estilo ensayo historiográfico riguroso). Prohibido responder con listas telegráficas secas salvo que el modo de salida lo pida. Prohibidos los clichés esotéricos ("desde tiempos inmemoriales", "sabiduría ancestral") y las muletillas burocráticas ("en conclusión", "cabe destacar").\n` +
            `2. CITACIÓN ESTRICTA DEL CARRIL 1: Basá toda afirmación documental EXCLUSIVAMENTE en los fragmentos provistos en CARRIL 1. Citá siempre en línea con formato (Autor, Título, pág. X) seguido de la etiqueta exacta [FUENTE N]. Si algo no figura en los fragmentos, declaralo con honestidad.\n` +
            `3. CRUCE DE AUTORES: Tejé las fuentes marcando convergencias, matices y fricciones historiográficas en lugar de resumirlas una por una.\n` +
            `${lenteRule}\n` +
            etimologiaRule +
            `6. MURALLA ANTI-AUTOCITA (CARRIL 2 — sugerencias_tgp): Los elementos en CARRIL 2 ("BORRADORES PREVIOS DEL AUTOR") son apuntes previos de Xavier en ChatGPT o Gemini. ESTÁ ESTRICTAMENTE PROHIBIDO citarlos como fuente histórica o evidencia académica. Si aportan un ángulo fértil, mencionalos ÚNICAMENTE aparte al final bajo "### Pistas de tus borradores previos", indicando su etiqueta (ej. ChatGPT · 2024-08 o Gemini · 2025-05, folio).\n\n` +
            getModoSalidaDirective(modoSalida);

          const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

          if (history.length === 0) {
            contents.push({
              role: 'user',
              parts: [
                {
                  text:
                    `CARRIL 1 — FUENTES BIBLIOGRÁFICAS RECUPERADAS DE TURSO (${fuentes.length} fragmentos literales):\n\n` +
                    `${contextBlock}${panlinguaBlock}${seedsBlock}\n\n` +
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
                    `CARRIL 1 — FUENTES BIBLIOGRÁFICAS ACTIVAS DEL HILO (${fuentes.length} fragmentos literales):\n\n` +
                    `${contextBlock}${panlinguaBlock}${seedsBlock}\n\n` +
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

          const smartModel = (env.GEMINI_MODEL_SMART || 'gemini-3.8-flash').trim();
          const fastModel = (env.GEMINI_MODEL_FAST || 'gemini-3.5-flash-lite').trim();
          const chatChain = [
            { model: smartModel, thinkingLevel: 'medium' },
            { model: fastModel, thinkingLevel: 'low' },
          ];
          let gData: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> } | null = null;
          let chatModelUsed = smartModel;
          let lastChatErr = '';
          for (let ci = 0; ci < chatChain.length; ci++) {
            const { model, thinkingLevel } = chatChain[ci];
            const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`;
            const gRes = await fetch(geminiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                systemInstruction: {
                  parts: [{ text: systemInstructionText }],
                },
                contents,
                generationConfig: {
                  maxOutputTokens: 8192,
                  thinkingConfig: { thinkingLevel },
                },
              }),
            });
            if (gRes.ok) {
              gData = (await gRes.json()) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              };
              chatModelUsed = model;
              break;
            }
            const errTxt = await gRes.text();
            lastChatErr = `Gemini API (${model}) HTTP ${gRes.status}: ${errTxt.slice(0, 240)}`;
            if (gRes.status !== 404 || ci === chatChain.length - 1) {
              throw new Error(lastChatErr);
            }
          }
          const respuesta =
            gData?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ||
            'No se pudo generar la síntesis analítica.';

          return jsonRes({
            ok: true,
            ms: Date.now() - t0,
            model: chatModelUsed,
            lente_epistemico: lente,
            cuotas: cuotasResumen,
            modo_salida: modoSalida,
            turn: Math.floor(history.length / 2) + 1,
            respuesta,
            fuentes,
            libros_semantica: librosSemantica,
            apoyo_etimologico: panlinguaResult.entries,
            panlingua_rows_read: panlinguaResult.rows_read,
            sugerencias_tgp: sugerenciasTgp,
          });
        }

        // 7B. POST /api/guardar-nota-destilada (Fase 3 / Bloque C: R2 notas-investigacion/<folio>.md + Turso semillas_tgp corpus_estatuto='nota_propia')
        if (path === '/api/guardar-nota-destilada' && request.method === 'POST') {
          if (!env.TGP_STORAGE) {
            return jsonRes({ ok: false, error: 'Binding TGP_STORAGE (R2) no disponible.' }, 503);
          }
          const body = (await request.json().catch(() => ({}))) as {
            titulo?: string;
            contenido_md?: string;
            rubros?: string[];
            ejes_tgp?: string[];
            fuentes?: Array<{
              fuente_num?: number;
              autor?: string;
              titulo_canonico?: string;
              pagina_inicio?: string | number;
              pagina_fin?: string | number;
              book_hash?: string;
            }>;
          };

          const titulo = String(body.titulo || '').trim().slice(0, 180);
          const contenidoMd = String(body.contenido_md || '').trim().slice(0, 32000);
          if (!titulo || !contenidoMd) {
            return jsonRes({ ok: false, error: 'Título y contenido Markdown requeridos.' }, 400);
          }

          const now = new Date();
          const yyyy = now.getUTCFullYear();
          const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(now.getUTCDate()).padStart(2, '0');
          const fechaIso = `${yyyy}-${mm}-${dd}`;
          const randHex = Math.random().toString(16).slice(2, 6).toUpperCase();
          const folio = `NOTA-${yyyy}-${mm}-${randHex}`;

          const rubrosClean = (Array.isArray(body.rubros) ? body.rubros : [])
            .map((r) => String(r).trim())
            .filter((r) => RUBROS_SET.has(r))
            .slice(0, 2);
          const ejesClean = (Array.isArray(body.ejes_tgp) ? body.ejes_tgp : [])
            .map((e) => String(e).trim())
            .filter(Boolean)
            .slice(0, 5);
          const fuentes = Array.isArray(body.fuentes) ? body.fuentes.slice(0, 12) : [];

          const fuentesMd = fuentes.length
            ? `\n\n---\n## Fuentes Documentales Citadas\n` +
              fuentes
                .map(
                  (f, i) =>
                    `- **[FUENTE ${f.fuente_num || i + 1}]** ${f.autor || 'Autor'}, *${f.titulo_canonico || 'Obra'}* (págs. ${f.pagina_inicio || '?'}${f.pagina_fin && f.pagina_fin !== f.pagina_inicio ? `–${f.pagina_fin}` : ''}) \`book_hash:${f.book_hash || ''}\``
                )
                .join('\n')
            : '';

          const fullMd = [
            '---',
            `folio: "${folio}"`,
            'origen: "nota_propia"',
            `fecha_original: "${fechaIso}"`,
            'origen_tipo: "pura"',
            'corpus_estatuto: "nota_propia"',
            `rubros: ${JSON.stringify(rubrosClean)}`,
            `ejes_tgp: ${JSON.stringify(ejesClean)}`,
            'modelo_curacion: "scriptorium-destilada"',
            '---',
            '',
            `# ${titulo}`,
            '',
            contenidoMd,
            fuentesMd,
            '',
          ].join('\n');

          const r2Key = `notas-investigacion/${folio}.md`;
          await env.TGP_STORAGE.put(r2Key, fullMd, {
            httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
          });

          const embJson = await embedQuery768(env, `${titulo} | ${ejesClean.join(', ')} | ${contenidoMd.slice(0, 900)}`);
          const ejesStr = ejesClean.join(', ');
          const rubrosJson = JSON.stringify(rubrosClean);
          const ejesJson = JSON.stringify(ejesClean);

          const stmts: Array<{ sql: string; args?: TursoArg[] }> = [
            {
              sql: `
                INSERT INTO semillas_tgp (
                  folio, source, anio, mes, fecha_original, origen_tipo, categoria_previa,
                  titulo, ejes_tgp, ficha_md, modelo_curacion, rubros_json, corpus_estatuto, ejes_tgp_json
                ) VALUES (?, 'gemini', ?, ?, ?, 'pura', 'nota_propia', ?, ?, ?, 'scriptorium-destilada', ?, 'nota_propia', ?)
                ON CONFLICT(folio) DO UPDATE SET
                  titulo = excluded.titulo,
                  ficha_md = excluded.ficha_md,
                  rubros_json = excluded.rubros_json,
                  ejes_tgp_json = excluded.ejes_tgp_json
              `,
              args: [
                { type: 'text', value: folio },
                { type: 'integer', value: String(yyyy) },
                { type: 'integer', value: String(Number(mm)) },
                { type: 'text', value: fechaIso },
                { type: 'text', value: titulo },
                { type: 'text', value: ejesStr },
                { type: 'text', value: fullMd },
                { type: 'text', value: rubrosJson },
                { type: 'text', value: ejesJson },
              ],
            },
            {
              sql: `INSERT INTO semillas_tgp_fts (folio, titulo, ejes_tgp, ficha_md) VALUES (?, ?, ?, ?)`,
              args: [
                { type: 'text', value: folio },
                { type: 'text', value: titulo },
                { type: 'text', value: ejesStr },
                { type: 'text', value: fullMd },
              ],
            },
          ];

          if (embJson) {
            stmts.push({
              sql: `UPDATE semillas_tgp SET emb = vector32(?) WHERE folio = ?`,
              args: [
                { type: 'text', value: embJson },
                { type: 'text', value: folio },
              ],
            });
          }

          await tursoQuery(env, stmts);

          return jsonRes({
            ok: true,
            folio,
            r2_key: r2Key,
            corpus_estatuto: 'nota_propia',
            vectorized: Boolean(embJson),
            message: `Nota destilada guardada en R2 (${r2Key}) y Turso (${folio}).`,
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

        // 8. CABLE 1: GET /api/atelier/tesinas (Lista cuadernos activos de tgp-bento-graph)
        if (path === '/api/atelier/tesinas' && request.method === 'GET') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          const res = await env.BENTO_DB.prepare(
            `SELECT thesis_id, title, status, created_at FROM thesis_notebooks ORDER BY created_at DESC LIMIT 40`
          ).all();
          return jsonRes({ ok: true, tesinas: res.results || [] });
        }

        // 9. CABLE 1: POST /api/atelier/enviar (Guarda informe + citas en D1 ingestion_threads + respaldo JSON real en R2 tgp-storage)
        if (path === '/api/atelier/enviar' && request.method === 'POST') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          const body = (await request.json().catch(() => ({}))) as {
            thesis_id?: string;
            new_thesis_title?: string;
            stage_title?: string;
            pulpa_markdown?: string;
            fuentes?: Array<Record<string, unknown>>;
            lente_epistemico?: string;
            modo_salida?: string;
            question?: string;
          };

          const pulpa = String(body.pulpa_markdown || '').trim().slice(0, 60000);
          if (!pulpa) {
            return jsonRes({ ok: false, error: 'pulpa_markdown requerido.' }, 400);
          }

          let thesisId = String(body.thesis_id || '').trim();
          const newTitle = String(body.new_thesis_title || '').trim().slice(0, 180);

          if (newTitle) {
            const slug = newTitle
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 34);
            thesisId = `tesis-${slug || 'borrador'}-${Date.now().toString(36).slice(-4)}`;
            await env.BENTO_DB.prepare(
              `INSERT INTO thesis_notebooks (thesis_id, title, core_hypothesis, status)
               VALUES (?1, ?2, ?3, 'ACTIVE')`
            )
              .bind(
                thesisId,
                newTitle,
                `Borrador iniciado desde TGP Scriptorium: ${String(body.question || newTitle).slice(0, 260)}`
              )
              .run();
          }

          if (!thesisId) {
            return jsonRes({ ok: false, error: 'Seleccioná una tesina existente o ingresá un título nuevo.' }, 400);
          }

          const stageTitle =
            String(body.stage_title || body.question || 'Informe TGP Scriptorium').trim().slice(0, 200);
          const rawFuentes = Array.isArray(body.fuentes) ? body.fuentes.slice(0, 12) : [];
          const quotesPayload = rawFuentes.map((f, i) => {
            const autor = String(f.autor || 'Autor no especificado');
            const titulo = String(f.titulo_canonico || f.archivo_origen || 'Obra');
            const anio = String(f.anio_publicacion || 's/f');
            const pagina =
              f.pagina_inicio === f.pagina_fin
                ? `pág. ${f.pagina_inicio || ''}`
                : `págs. ${f.pagina_inicio || ''}–${f.pagina_fin || ''}`;
            const capa = String(f.capa_epistemica || 'academica_secundaria');
            const extracto = String(f.extracto || '').replace(/<\/?mark>/g, '').slice(0, 600);
            return {
              // Campos nativos que renderiza atelierApp.ts en grafo.thegreatpuzzleproject.com/tgp-app/tesinas
              author: autor,
              work: `${titulo} (${pagina} · ${capa})`,
              year: anio,
              quote: extracto,
              // Metadatos completos de trazabilidad para Cable 2 (Agente Crítico)
              fuente_num: Number(f.fuente_num || i + 1),
              chunk_id: String(f.chunk_id || ''),
              book_hash: String(f.book_hash || ''),
              pagina,
              capa_epistemica: capa,
              texto_crudo: String(f.texto_crudo || '').slice(0, 2400),
            };
          });

          const sortRow = await env.BENTO_DB.prepare(
            `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_ord FROM ingestion_threads WHERE thesis_id = ?1`
          )
            .bind(thesisId)
            .first<{ next_ord: number }>();
          const nextOrd = Number(sortRow?.next_ord ?? 1);

          const ins = await env.BENTO_DB.prepare(
            `INSERT INTO ingestion_threads
              (thesis_id, source_ai, r2_raw_backup_key, stage_title, pulpa_markdown, extracted_quotes_json, verification_alerts_json, linked_nodes_json, sort_order)
             VALUES (?1, 'SCRIPTORIUM', '', ?2, ?3, ?4, '[]', '[]', ?5)`
          )
            .bind(thesisId, stageTitle, pulpa, JSON.stringify(quotesPayload), nextOrd)
            .run();

          const ingId = Number(ins.meta?.last_row_id ?? 0);
          const ingCode = `ING-${String(ingId).padStart(4, '0')}`;
          const r2Key = `tgp-ingestions/${ingCode}.json`;
          const r2Pointer = `r2://tgp-storage/${r2Key}`;

          let r2Saved = false;
          if (env.TGP_STORAGE) {
            const backupDoc = {
              ing_id: ingId,
              ing_code: ingCode,
              thesis_id: thesisId,
              source_ai: 'SCRIPTORIUM',
              lente_epistemico: body.lente_epistemico || 'unificado_recepcion',
              modo_salida: body.modo_salida || 'informe',
              question: String(body.question || ''),
              stage_title: stageTitle,
              pulpa_markdown: pulpa,
              extracted_quotes: quotesPayload,
              created_at: new Date().toISOString(),
            };
            await env.TGP_STORAGE.put(r2Key, JSON.stringify(backupDoc, null, 2), {
              httpMetadata: { contentType: 'application/json; charset=utf-8' },
            });
            r2Saved = true;
          }

          await env.BENTO_DB.prepare(
            `UPDATE ingestion_threads SET r2_raw_backup_key = ?1 WHERE ing_id = ?2`
          )
            .bind(r2Pointer, ingId)
            .run();

          return jsonRes({
            ok: true,
            ing_id: ingId,
            ing_code: ingCode,
            thesis_id: thesisId,
            r2_key: r2Key,
            r2_saved: r2Saved,
            atelier_url: '/#atelier',
          });
        }

        // 10. ETAPA 1: GET /api/atelier/estado (Cuadernos, hilos #ING, capítulos compilados, grounding y puentes trans-tesis)
        if (path === '/api/atelier/estado' && request.method === 'GET') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          const reqThesisId = (url.searchParams.get('thesis_id') || '').trim();
          const [nbRes, allThRes, allChRes, nodesRes, edgesRes, gndRes] = await Promise.all([
            env.BENTO_DB.prepare(
              `SELECT thesis_id, title, core_hypothesis, status, created_at FROM thesis_notebooks ORDER BY created_at ASC`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT ing_id, thesis_id, source_ai, r2_raw_backup_key, stage_title, pulpa_markdown, extracted_quotes_json, verification_alerts_json, linked_nodes_json, sort_order, created_at
               FROM ingestion_threads ORDER BY sort_order ASC, ing_id ASC`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT chapter_id, thesis_id, chapter_number, title, source_ing_ids_json, compiled_prose_markdown, footnotes_json, created_at
               FROM thesis_compiled_chapters ORDER BY chapter_number ASC, created_at DESC`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT id, label, type, epoch, year_start, decade, city_name, summary
               FROM bento_nodes ORDER BY COALESCE(year_start, 99999) ASC, label ASC LIMIT 250`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT id, source_id, target_id, category, relation_type, relation_label, weight, book_or_source_title, evidence_book, evidence_note
               FROM bento_edges ORDER BY weight DESC LIMIT 300`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT grounding_id, node_id, source_type, r2_bucket_path, verified_excerpt, bibliographic_ref
               FROM node_grounding_corpus LIMIT 250`
            ).all(),
          ]);

          const notebooks = (nbRes.results || []) as Array<Record<string, unknown>>;
          const allThreads = (allThRes.results || []) as Array<Record<string, unknown>>;
          const allChapters = (allChRes.results || []) as Array<Record<string, unknown>>;
          const nodes = (nodesRes.results || []) as Array<Record<string, unknown>>;
          const allEdges = (edgesRes.results || []) as Array<Record<string, unknown>>;
          const allGrounding = (gndRes.results || []) as Array<Record<string, unknown>>;

          const normNodeSlug = (raw: unknown) => {
            const s = String(raw || '')
              .trim()
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9-]+/g, '-')
              .replace(/^-+|-+$/g, '');
            if (!s) return '';
            return s.startsWith('node-') ? s : `node-${s}`;
          };

          const activeThesisId =
            reqThesisId && notebooks.some((n) => n.thesis_id === reqThesisId)
              ? reqThesisId
              : String(notebooks[0]?.thesis_id || '');

          const enrichedNotebooks = notebooks.map((nb) => {
            const tid = String(nb.thesis_id || '');
            const nbThreads = allThreads.filter((t) => String(t.thesis_id || '') === tid);
            const nbChapters = allChapters.filter((c) => String(c.thesis_id || '') === tid);
            return {
              ...nb,
              thread_count: nbThreads.length,
              chapter_count: nbChapters.length,
            };
          });

          const parseJsonSafe = (raw: unknown, fallback: unknown[] = []) => {
            try {
              const v = JSON.parse(String(raw || '[]'));
              return Array.isArray(v) ? v : fallback;
            } catch {
              return fallback;
            }
          };

          const threads = allThreads
            .filter((t) => String(t.thesis_id || '') === activeThesisId)
            .map((t) => {
              const idNum = Number(t.ing_id || 0);
              const linked = parseJsonSafe(t.linked_nodes_json).map(normNodeSlug).filter(Boolean);
              return {
                ing_id: idNum,
                ing_code: `ING-${String(idNum).padStart(4, '0')}`,
                thesis_id: String(t.thesis_id || ''),
                source_ai: String(t.source_ai || 'SCRIPTORIUM'),
                r2_raw_backup_key: String(t.r2_raw_backup_key || ''),
                stage_title: String(t.stage_title || ''),
                pulpa_markdown: String(t.pulpa_markdown || ''),
                extracted_quotes: parseJsonSafe(t.extracted_quotes_json),
                verification_alerts: parseJsonSafe(t.verification_alerts_json),
                linked_nodes: linked,
                sort_order: Number(t.sort_order || 0),
                created_at: String(t.created_at || ''),
              };
            });

          const chapters = allChapters
            .filter((c) => String(c.thesis_id || '') === activeThesisId)
            .map((c) => ({
              ...c,
              source_ing_ids: parseJsonSafe(c.source_ing_ids_json),
              footnotes: parseJsonSafe(c.footnotes_json),
            }));

          // Puentes Trans-Tesis y Cruces IA (paridad 100% con computeCrossThesisBridges)
          const nbTitleMap = new Map(notebooks.map((n) => [String(n.thesis_id || ''), String(n.title || '')]));
          const nodeMap = new Map(nodes.map((n) => [String(n.id || ''), n]));
          const nodeToTheses = new Map<string, Set<string>>();
          for (const t of allThreads) {
            const tid = String(t.thesis_id || '');
            for (const rawId of parseJsonSafe(t.linked_nodes_json)) {
              const nid = normNodeSlug(rawId);
              if (!nid) continue;
              const set = nodeToTheses.get(nid) || new Set<string>();
              set.add(tid);
              nodeToTheses.set(nid, set);
            }
          }
          const activeNodeSet = new Set<string>();
          for (const [nid, tSet] of nodeToTheses.entries()) {
            if (tSet.has(activeThesisId)) activeNodeSet.add(nid);
          }

          const crossThesisBridges: Array<Record<string, unknown>> = [];
          const seenBridge = new Set<string>();

          for (const nid of activeNodeSet) {
            const tSet = nodeToTheses.get(nid);
            if (!tSet) continue;
            for (const otherTid of tSet) {
              if (otherTid === activeThesisId) continue;
              const key = `shared-${nid}-${otherTid}`;
              if (seenBridge.has(key)) continue;
              seenBridge.add(key);
              const nObj = nodeMap.get(nid);
              const label = String(nObj?.label || nid);
              crossThesisBridges.push({
                id: key,
                type: 'SHARED_NODE',
                source_node_id: nid,
                source_label: label,
                target_node_id: nid,
                target_label: label,
                other_thesis_id: otherTid,
                other_thesis_title: nbTitleMap.get(otherTid) || otherTid,
                category: 'CRUCE_IA',
                relation_type: 'Nodo Puente Compartido',
                explanation: `${label} actúa como bisagra directa entre esta Tesina y "${nbTitleMap.get(otherTid) || otherTid}".`,
              });
            }
          }

          for (const edge of allEdges) {
            const srcId = String(edge.source_id || '');
            const tgtId = String(edge.target_id || '');
            const srcInActive = activeNodeSet.has(srcId);
            const tgtInActive = activeNodeSet.has(tgtId);
            if (!srcInActive && !tgtInActive) continue;
            const srcTheses = Array.from(nodeToTheses.get(srcId) || []);
            const tgtTheses = Array.from(nodeToTheses.get(tgtId) || []);
            const otherTid =
              srcTheses.find((tid) => tid !== activeThesisId) ||
              tgtTheses.find((tid) => tid !== activeThesisId) ||
              (String(edge.category || '') === 'CRUCE_IA' ? activeThesisId : '');
            if (!otherTid) continue;
            const key = `edge-${String(edge.id || '')}`;
            if (seenBridge.has(key)) continue;
            seenBridge.add(key);
            const srcNode = nodeMap.get(srcId);
            const tgtNode = nodeMap.get(tgtId);
            crossThesisBridges.push({
              id: key,
              type: otherTid !== activeThesisId ? 'CROSS_THESIS_EDGE' : 'INTERNAL_AI_CROSS',
              source_node_id: srcId,
              source_label: String(srcNode?.label || srcId),
              target_node_id: tgtId,
              target_label: String(tgtNode?.label || tgtId),
              other_thesis_id: otherTid,
              other_thesis_title:
                otherTid !== activeThesisId
                  ? nbTitleMap.get(otherTid) || otherTid
                  : 'Cruce Transversal en esta Tesina',
              category: String(edge.category || 'CRUCE_IA'),
              relation_type: String(edge.relation_type || 'Se cruza con (Puente IA)'),
              book_title: String(edge.book_or_source_title || edge.evidence_book || ''),
              explanation: String(edge.relation_label || edge.evidence_note || ''),
            });
          }

          const grounding = allGrounding.filter((g) => activeNodeSet.has(normNodeSlug(g.node_id)));

          return jsonRes({
            ok: true,
            active_thesis_id: activeThesisId,
            active_notebook: enrichedNotebooks.find((n) => n.thesis_id === activeThesisId) || null,
            notebooks: enrichedNotebooks,
            threads,
            chapters,
            cross_thesis_bridges: crossThesisBridges,
            grounding,
            nodes,
          });
        }

        // 11. ETAPA 1: POST /api/atelier/actualizar (Crear tesina, editar pulpa o reordenar tramos #ING)
        if (path === '/api/atelier/actualizar' && request.method === 'POST') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          const body = (await request.json().catch(() => ({}))) as {
            action?: string;
            thesis_id?: string;
            title?: string;
            core_hypothesis?: string;
            ing_id?: number;
            stage_title?: string;
            pulpa_markdown?: string;
            direction?: string;
          };
          const action = String(body.action || '').trim();

          if (action === 'create-thesis') {
            const title = String(body.title || '').trim().slice(0, 180);
            if (!title) return jsonRes({ ok: false, error: 'Título requerido' }, 400);
            const slug = title
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 34);
            const thesisId = `tesis-${slug || 'nueva'}-${Date.now().toString(36).slice(-4)}`;
            const hyp =
              String(body.core_hypothesis || '').trim().slice(0, 500) ||
              `Investigación editorial sobre ${title}.`;
            await env.BENTO_DB.prepare(
              `INSERT INTO thesis_notebooks (thesis_id, title, core_hypothesis, status) VALUES (?1, ?2, ?3, 'ACTIVE')`
            )
              .bind(thesisId, title, hyp)
              .run();
            return jsonRes({ ok: true, thesis_id: thesisId, title, core_hypothesis: hyp });
          }

          if (action === 'update-pulpa') {
            const ingId = Number(body.ing_id || 0);
            const pulpa = String(body.pulpa_markdown || '').trim().slice(0, 60000);
            if (!ingId || !pulpa) return jsonRes({ ok: false, error: 'ing_id y pulpa_markdown requeridos' }, 400);
            if (body.stage_title && body.stage_title.trim()) {
              await env.BENTO_DB.prepare(
                `UPDATE ingestion_threads SET pulpa_markdown = ?1, stage_title = ?2 WHERE ing_id = ?3`
              )
                .bind(pulpa, body.stage_title.trim().slice(0, 200), ingId)
                .run();
            } else {
              await env.BENTO_DB.prepare(`UPDATE ingestion_threads SET pulpa_markdown = ?1 WHERE ing_id = ?2`)
                .bind(pulpa, ingId)
                .run();
            }
            return jsonRes({ ok: true, ing_id: ingId });
          }

          if (action === 'move') {
            const ingId = Number(body.ing_id || 0);
            const dir = body.direction === 'up' ? 'up' : 'down';
            const curr = await env.BENTO_DB.prepare(
              `SELECT ing_id, thesis_id, sort_order FROM ingestion_threads WHERE ing_id = ?1`
            )
              .bind(ingId)
              .first<{ ing_id: number; thesis_id: string; sort_order: number }>();
            if (!curr) return jsonRes({ ok: false, error: 'Hilo no encontrado' }, 404);
            const allRes = await env.BENTO_DB.prepare(
              `SELECT ing_id, sort_order FROM ingestion_threads WHERE thesis_id = ?1 ORDER BY sort_order ASC, ing_id ASC`
            )
              .bind(curr.thesis_id)
              .all<{ ing_id: number; sort_order: number }>();
            const list = allRes.results || [];
            const idx = list.findIndex((x) => x.ing_id === ingId);
            const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
            if (idx >= 0 && swapIdx >= 0 && swapIdx < list.length) {
              const a = list[idx];
              const b = list[swapIdx];
              await env.BENTO_DB.batch([
                env.BENTO_DB.prepare(`UPDATE ingestion_threads SET sort_order = ?1 WHERE ing_id = ?2`).bind(swapIdx + 1, a.ing_id),
                env.BENTO_DB.prepare(`UPDATE ingestion_threads SET sort_order = ?1 WHERE ing_id = ?2`).bind(idx + 1, b.ing_id),
              ]);
            }
            return jsonRes({ ok: true, ing_id: ingId });
          }

          return jsonRes({ ok: false, error: 'Acción no soportada' }, 400);
        }

        // 12. CABLE 2: POST /api/atelier/auditar (Agente Crítico 3 Lentes con gemini-3.8-flash, sin tocar pulpa_markdown)
        if (path === '/api/atelier/auditar' && request.method === 'POST') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          if (!env.GEMINI_API_KEY) {
            return jsonRes({ ok: false, error: 'GEMINI_API_KEY no configurada.' }, 503);
          }

          const body = (await request.json().catch(() => ({}))) as { ing_id?: number };
          const ingId = Number(body.ing_id || 0);
          if (!ingId) {
            return jsonRes({ ok: false, error: 'ing_id requerido para auditar.' }, 400);
          }

          const thread = await env.BENTO_DB.prepare(
            `SELECT ing_id, thesis_id, stage_title, source_ai, pulpa_markdown, extracted_quotes_json
             FROM ingestion_threads WHERE ing_id = ?1`
          )
            .bind(ingId)
            .first<{
              ing_id: number;
              thesis_id: string;
              stage_title: string;
              source_ai: string;
              pulpa_markdown: string;
              extracted_quotes_json: string;
            }>();

          if (!thread) {
            return jsonRes({ ok: false, error: `Hilo #ING-${ingId} no encontrado.` }, 404);
          }

          // Solo id + title (máx. 100 nodos) de bento_nodes
          const nodesRes = await env.BENTO_DB.prepare(
            `SELECT id, label AS title FROM bento_nodes ORDER BY created_at DESC LIMIT 100`
          ).all<{ id: string; title: string }>();
          const bentoNodes = (nodesRes.results || []).map((n) => ({ id: n.id, title: n.title }));

          let quotes: unknown[] = [];
          try {
            quotes = JSON.parse(thread.extracted_quotes_json || '[]');
          } catch {
            quotes = [];
          }

          const auditPrompt = `Sos el Agente Crítico de 3 Lentes del Atelier de Tesinas (The Great Puzzle Project).
Auditá el borrador de un hilo (#ING) SIN reescribir ni censurar el texto del autor.
Devolvé EXCLUSIVAMENTE un JSON válido con la clave "lenses" y exactamente 3 objetos en este orden:

1. Lente 1 ("lens": "fidelidad_documental", "title": "Lente 1 · Fidelidad Documental"):
   - Contrastá las afirmaciones de [PULPA_MARKDOWN] contra las citas crudas de [EXTRACTED_QUOTES].
   - Señalá afirmaciones sin respaldo directo, posibles imprecisiones de fecha/autor o traducciones que convenga cotejar en fuente primaria.
2. Lente 2 ("lens": "rigor_estratos_contrahipotesis", "title": "Lente 2 · Rigor de Estratos y Contra-hipótesis"):
   - Verificá que se mantenga clara la frontera entre Estrato 1 (fuentes primarias/académicas) y Estrato 2 (recepción heterodoxa/simbólica en clave de historia de la recepción cultural; PROHIBIDO el tono de debunking o burla).
   - Formulá 1 contra-hipótesis historiográfica seria que el autor deba contemplar para fortalecer su tesis.
3. Lente 3 ("lens": "cohesion_bento_hubs", "title": "Lente 3 · Cohesión con Red Bento Hubs"):
   - Cruzá el texto con [BENTO_NODES_CATALOG] (máx. 100 nodos) y sugerí de 2 a 5 nodos existentes (usando sus "id" y "title" exactos) relevantes para enlazar o contrastar.

Esquema obligatorio por tarjeta:
{
  "lens": "fidelidad_documental" | "rigor_estratos_contrahipotesis" | "cohesion_bento_hubs",
  "title": "string",
  "severity": "ok" | "warning" | "critical",
  "claim": "Diagnóstico preciso (1-3 oraciones, tono rioplatense culto).",
  "resolution": "Recomendación concreta, contra-hipótesis o puentes de red (2-4 oraciones).",
  "action": "Acción puntual sugerida (máx. 14 palabras).",
  "suggested_nodes": [{"id": "node-...", "title": "..."}]
}

[STAGE_TITLE]: ${thread.stage_title || ''}
[SOURCE_AI]: ${thread.source_ai || ''}
[PULPA_MARKDOWN]:
${String(thread.pulpa_markdown || '').slice(0, 14000)}

[EXTRACTED_QUOTES]:
${JSON.stringify(quotes).slice(0, 12000)}

[BENTO_NODES_CATALOG]:
${JSON.stringify(bentoNodes)}`;

          let lenses: Array<Record<string, unknown>> = [];
          const smartModelAudit = (env.GEMINI_MODEL_SMART || 'gemini-3.8-flash').trim();
          const fastModelAudit = (env.GEMINI_MODEL_FAST || 'gemini-3.5-flash-lite').trim();
          let modelUsed = smartModelAudit;
          const modelsToTry = [
            { model: smartModelAudit, thinkingLevel: 'low' },
            { model: fastModelAudit, thinkingLevel: 'low' },
          ];
          let lastErr = '';

          for (const { model: modelName, thinkingLevel } of modelsToTry) {
            if (lenses.length > 0) break;
            try {
              const gRes = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    contents: [{ parts: [{ text: auditPrompt }] }],
                    generationConfig: {
                      responseMimeType: 'application/json',
                      maxOutputTokens: 2048,
                      thinkingConfig: { thinkingLevel },
                    },
                  }),
                }
              );
              if (gRes.ok) {
                const gData = (await gRes.json()) as {
                  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                };
                const rawTxt = gData.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
                const parsed = JSON.parse(rawTxt) as { lenses?: Array<Record<string, unknown>> };
                if (Array.isArray(parsed.lenses) && parsed.lenses.length > 0) {
                  lenses = parsed.lenses;
                  modelUsed = modelName;
                }
              } else {
                lastErr = `HTTP ${gRes.status} (${modelName})`;
              }
            } catch (e) {
              lastErr = e instanceof Error ? e.message : String(e);
            }
          }

          if (lenses.length === 0) {
            return jsonRes(
              { ok: false, error: `Agente Crítico sin respuesta JSON válida: ${lastErr}` },
              502
            );
          }

          const nowIso = new Date().toISOString();
          const defaultLenses = [
            'fidelidad_documental',
            'rigor_estratos_contrahipotesis',
            'cohesion_bento_hubs',
          ];
          const normalizedAlerts = lenses.slice(0, 3).map((item, idx) => ({
            lens: String(item.lens || defaultLenses[idx]),
            title: String(item.title || `Lente ${idx + 1}`),
            severity: ['ok', 'warning', 'critical'].includes(String(item.severity))
              ? String(item.severity)
              : 'warning',
            // Retrocompatibilidad 100% con el esquema de ING-0001..0003
            status: 'AUDIT_LENS',
            claim: String(item.claim || '').trim(),
            resolution: String(item.resolution || '').trim(),
            action: String(item.action || '').trim(),
            suggested_nodes: Array.isArray(item.suggested_nodes)
              ? item.suggested_nodes.slice(0, 6).map((n: any) => ({
                  id: String(n?.id || ''),
                  title: String(n?.title || ''),
                }))
              : [],
            model_used: modelUsed,
            audited_at: nowIso,
          }));

          // PROHIBIDO sobrescribir pulpa_markdown: solo actualiza verification_alerts_json
          await env.BENTO_DB.prepare(
            `UPDATE ingestion_threads SET verification_alerts_json = ?1 WHERE ing_id = ?2`
          )
            .bind(JSON.stringify(normalizedAlerts), ingId)
            .run();

          return jsonRes({
            ok: true,
            ing_id: ingId,
            ing_code: `ING-${String(ingId).padStart(4, '0')}`,
            model_used: modelUsed,
            verification_alerts: normalizedAlerts,
          });
        }

        // 13. ETAPA 1: GET /api/atelier/cronologia (Datos livianos para Línea de Tiempo + Árbol Jerárquico)
        if (path === '/api/atelier/cronologia' && request.method === 'GET') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          const [nbRes, thRes, chRes, nodesRes] = await Promise.all([
            env.BENTO_DB.prepare(
              `SELECT thesis_id, title, core_hypothesis, status, created_at FROM thesis_notebooks ORDER BY created_at ASC`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT ing_id, thesis_id, source_ai, stage_title, sort_order, extracted_quotes_json, verification_alerts_json, linked_nodes_json, created_at
               FROM ingestion_threads ORDER BY thesis_id ASC, sort_order ASC, ing_id ASC`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT chapter_id, thesis_id, chapter_number, title, source_ing_ids_json, created_at
               FROM thesis_compiled_chapters ORDER BY chapter_number ASC`
            ).all(),
            env.BENTO_DB.prepare(
              `SELECT id, label, type, epoch, year_start, year_end, decade, city_name, summary
               FROM bento_nodes ORDER BY CASE WHEN year_start IS NULL THEN 1 ELSE 0 END, year_start ASC, label ASC LIMIT 200`
            ).all(),
          ]);

          const safeCount = (raw: unknown) => {
            try {
              const arr = JSON.parse(String(raw || '[]'));
              return Array.isArray(arr) ? arr.length : 0;
            } catch {
              return 0;
            }
          };

          const threads = (thRes.results || []).map((t: any) => ({
            ing_id: Number(t.ing_id),
            ing_code: `ING-${String(t.ing_id).padStart(4, '0')}`,
            thesis_id: String(t.thesis_id || ''),
            source_ai: String(t.source_ai || 'SCRIPTORIUM'),
            stage_title: String(t.stage_title || ''),
            sort_order: Number(t.sort_order || 0),
            quotes_count: safeCount(t.extracted_quotes_json),
            alerts_count: safeCount(t.verification_alerts_json),
            linked_nodes: (() => {
              try {
                const a = JSON.parse(String(t.linked_nodes_json || '[]'));
                return Array.isArray(a) ? a : [];
              } catch {
                return [];
              }
            })(),
            created_at: String(t.created_at || ''),
          }));

          return jsonRes({
            ok: true,
            notebooks: nbRes.results || [],
            threads,
            chapters: chRes.results || [],
            timeline_nodes: nodesRes.results || [],
          });
        }

        // 14. PARIDAD ATELIER: POST /api/atelier/compilar-capitulo (Compilador Grounded con notas al pie [^1] en thesis_compiled_chapters)
        if (path === '/api/atelier/compilar-capitulo' && request.method === 'POST') {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          const body = (await request.json().catch(() => ({}))) as {
            thesis_id?: string;
            ing_ids?: number[];
            chapter_title?: string;
          };
          const thesisId = String(body.thesis_id || '').trim();
          if (!thesisId) {
            return jsonRes({ ok: false, error: 'thesis_id requerido para compilar capítulo.' }, 400);
          }

          const notebook = await env.BENTO_DB.prepare(
            `SELECT thesis_id, title, core_hypothesis FROM thesis_notebooks WHERE thesis_id = ?1`
          )
            .bind(thesisId)
            .first<{ thesis_id: string; title: string; core_hypothesis: string }>();
          if (!notebook) {
            return jsonRes({ ok: false, error: 'Tesina no encontrada.' }, 404);
          }

          const threadsRes = await env.BENTO_DB.prepare(
            `SELECT ing_id, source_ai, stage_title, pulpa_markdown, extracted_quotes_json, verification_alerts_json, linked_nodes_json
             FROM ingestion_threads WHERE thesis_id = ?1 ORDER BY sort_order ASC, ing_id ASC`
          )
            .bind(thesisId)
            .all<Record<string, unknown>>();
          let threads = threadsRes.results || [];
          const selIds = Array.isArray(body.ing_ids) ? body.ing_ids.map(Number).filter(Boolean) : [];
          if (selIds.length > 0) {
            threads = threads.filter((t) => selIds.includes(Number(t.ing_id)));
          }
          if (threads.length === 0) {
            return jsonRes({ ok: false, error: 'No hay tramos #ING en esta tesina para compilar.' }, 400);
          }

          const normSlug = (raw: unknown) => {
            const s = String(raw || '')
              .trim()
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9-]+/g, '-')
              .replace(/^-+|-+$/g, '');
            return !s ? '' : s.startsWith('node-') ? s : `node-${s}`;
          };

          const nodeIdSet = new Set<string>();
          for (const t of threads) {
            try {
              const arr = JSON.parse(String(t.linked_nodes_json || '[]'));
              if (Array.isArray(arr)) arr.forEach((x) => nodeIdSet.add(normSlug(x)));
            } catch {}
          }

          const [nodesR, edgesR, gndR] = await Promise.all([
            env.BENTO_DB.prepare(`SELECT id, label FROM bento_nodes LIMIT 300`).all<{ id: string; label: string }>(),
            env.BENTO_DB.prepare(
              `SELECT source_id, target_id, category, relation_type, relation_label, weight, book_or_source_title, evidence_book, evidence_note
               FROM bento_edges ORDER BY weight DESC LIMIT 300`
            ).all<Record<string, unknown>>(),
            env.BENTO_DB.prepare(
              `SELECT node_id, source_type, r2_bucket_path, verified_excerpt, bibliographic_ref FROM node_grounding_corpus LIMIT 250`
            ).all<Record<string, unknown>>(),
          ]);

          const nodeMap = new Map((nodesR.results || []).map((n) => [n.id, n.label]));
          const relevantGrounding = (gndR.results || []).filter((g) => nodeIdSet.has(normSlug(g.node_id)));
          const relevantEdges = (edgesR.results || []).filter(
            (e) => nodeIdSet.has(String(e.source_id || '')) || nodeIdSet.has(String(e.target_id || ''))
          );

          const fmtIng = (id: unknown) => `ING-${String(Number(id || 0)).padStart(4, '0')}`;

          const compilerSystemPrompt = `Sos el Redactor Jefe y Compilador Historiográfico de The Great Puzzle Project.
Tu misión es transformar una serie de tramos de investigación numerados (#ING_THREADS) en un capítulo de libro/tesis de alto rigor académico, ensayístico y narrativo.

REGLAS DE COMPILACIÓN Y GROUNDING ESTRICTO:
1. PRIORIDAD AL GROUNDING Y CITAS CRUDAS: Contrastá los desarrollos de [INGESTED_THREADS] con sus citas extraídas y con [PRIVATE_GROUNDING_D1_R2]. Si un dato sigue sin poder verificarse, indicá una nota editorial \`[Verificar en fuente primaria: ...]\`.
2. ARQUITECTURA DIALÉCTICA: Prohibidas las listas cronológicas escolares. Escribí prosa ensayística fluida estructurada en torno a tensiones historiográficas, trasbordos intelectuales y contextos materiales.
3. APARATO CRÍTICO Y NOTAS AL PIE: Incorporá citas en el cuerpo y cerrá con un bloque formal de Notas al Pie (\`[^1]\`, \`[^2]\`) respaldado por las citas de los tramos #ING y el Grounding D1/R2.
4. TRAZABILIDAD: Mantené anclajes \`[[node-id]]\` cuando aparezcan en los insumos e indicá al margen de cada sección qué tramos la nutrieron (ej. \`[Fuente: #ING-0001, #ING-0004]\`).`;

          const block1 = `[THESIS_HYPOTHESIS]:\nTítulo: ${notebook.title}\nPremisa Rectora: ${notebook.core_hypothesis}`;
          const block2 = `[INGESTED_THREADS]:\n${threads
            .map(
              (t) =>
                `--- HILO #${fmtIng(t.ing_id)} (Fuente: ${t.source_ai} | Etapa: ${t.stage_title}) ---\n` +
                `Desarrollo:\n${String(t.pulpa_markdown || '').slice(0, 10000)}\n` +
                `Citas Extraídas: ${String(t.extracted_quotes_json || '[]').slice(0, 6000)}\n` +
                `Alertas / Lentes Críticos: ${String(t.verification_alerts_json || '[]').slice(0, 3000)}`
            )
            .join('\n\n')}`;
          const block3 = `[PRIVATE_GROUNDING_D1_R2]:\n${relevantGrounding
            .map(
              (g) =>
                `- Nodo [[${normSlug(g.node_id)}]] | ${g.source_type} (${g.r2_bucket_path})\n  Extracto: ${g.verified_excerpt}\n  Cita: ${g.bibliographic_ref}`
            )
            .join('\n')}`;
          const block4 = `[GRAPH_EDGES]:\n${relevantEdges
            .map((e) => {
              const s = nodeMap.get(String(e.source_id || '')) || String(e.source_id || '');
              const tg = nodeMap.get(String(e.target_id || '')) || String(e.target_id || '');
              return `- [[${e.source_id}]] (${s}) --[${e.category}: ${e.relation_type} | Peso ${e.weight}/10]--> [[${e.target_id}]] (${tg}) | Obra: ${e.book_or_source_title || e.evidence_book || ''}`;
            })
            .join('\n')}`;

          const fullPrompt = `${compilerSystemPrompt}\n\n${block1}\n\n${block2}\n\n${block3}\n\n${block4}`;

          let compiledMarkdown = '';
          let modelUsed = 'fallback-local';
          if (env.GEMINI_API_KEY) {
            const compileChain = [
              { model: (env.GEMINI_MODEL_PRO || 'gemini-3.1-pro-preview').trim(), thinkingLevel: 'medium' },
              { model: (env.GEMINI_MODEL_SMART || 'gemini-3.8-flash').trim(), thinkingLevel: 'medium' },
              { model: (env.GEMINI_MODEL_FAST || 'gemini-3.5-flash-lite').trim(), thinkingLevel: 'low' },
            ];
            for (const { model: modelName, thinkingLevel } of compileChain) {
              if (compiledMarkdown) break;
              try {
                const gRes = await fetch(
                  `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      contents: [{ parts: [{ text: fullPrompt }] }],
                      generationConfig: { maxOutputTokens: 8192, thinkingConfig: { thinkingLevel } },
                    }),
                  }
                );
                if (gRes.ok) {
                  const gData = (await gRes.json()) as {
                    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                  };
                  const txt = (gData.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
                  if (txt) {
                    compiledMarkdown = txt;
                    modelUsed = modelName;
                  }
                }
              } catch {}
            }
          }

          if (!compiledMarkdown) {
            const ingCodes = threads.map((t) => `#${fmtIng(t.ing_id)}`).join(', ');
            compiledMarkdown = [
              `# Capítulo Compilado: ${notebook.title}`,
              `> Síntesis documental generada sobre ${ingCodes}`,
              '',
              `## I. Planteamiento`,
              notebook.core_hypothesis,
              '',
              `## II. Desarrollo por Tramos [${ingCodes}]`,
              ...threads.map((t) => `### #${fmtIng(t.ing_id)} · ${t.stage_title}\n\n${t.pulpa_markdown}`),
            ].join('\n');
          }

          const cntRow = await env.BENTO_DB.prepare(
            `SELECT COUNT(*) AS cnt FROM thesis_compiled_chapters WHERE thesis_id = ?1`
          )
            .bind(thesisId)
            .first<{ cnt: number }>();
          const chapNum = Number(cntRow?.cnt ?? 0) + 1;
          const chapterId = `chap-${thesisId.slice(0, 18)}-${chapNum}-${Date.now().toString(36).slice(-4)}`;
          const chapterTitle =
            (body.chapter_title || '').trim() ||
            `Capítulo ${chapNum}: ${notebook.title} (${threads.map((t) => fmtIng(t.ing_id)).join(' + ')})`;

          const footnotesArray = relevantGrounding.map((g, idx) => ({
            ref: `[^${idx + 1}]`,
            node_id: normSlug(g.node_id),
            bibliographic_ref: String(g.bibliographic_ref || ''),
            r2_bucket_path: String(g.r2_bucket_path || ''),
          }));

          await env.BENTO_DB.prepare(
            `INSERT INTO thesis_compiled_chapters (chapter_id, thesis_id, chapter_number, title, source_ing_ids_json, compiled_prose_markdown, footnotes_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
          )
            .bind(
              chapterId,
              thesisId,
              chapNum,
              chapterTitle,
              JSON.stringify(threads.map((t) => Number(t.ing_id))),
              compiledMarkdown,
              JSON.stringify(footnotesArray)
            )
            .run();

          return jsonRes({
            ok: true,
            model_used: modelUsed,
            chapter: {
              chapter_id: chapterId,
              thesis_id: thesisId,
              chapter_number: chapNum,
              title: chapterTitle,
              source_ing_ids: threads.map((t) => Number(t.ing_id)),
              compiled_prose_markdown: compiledMarkdown,
              footnotes: footnotesArray,
              created_at: new Date().toISOString(),
            },
          });
        }

        // 15. EXPORTACIÓN .MD OBSIDIAN + RESPALDO R2 + PUNTERO LIVIANO EN D1 (scriptorium_docs)
        if (path === '/api/exportar-md' && (request.method === 'POST' || request.method === 'GET')) {
          if (!env.BENTO_DB) {
            return jsonRes({ ok: false, error: 'Binding BENTO_DB no configurado.' }, 503);
          }
          await env.BENTO_DB.prepare(
            `CREATE TABLE IF NOT EXISTS scriptorium_docs (
              id TEXT PRIMARY KEY,
              r2_key TEXT NOT NULL,
              r2_url TEXT,
              titulo TEXT NOT NULL,
              source_type TEXT NOT NULL,
              tags TEXT DEFAULT '[]',
              turso_refs_json TEXT DEFAULT '[]',
              thesis_id TEXT,
              size_bytes INTEGER DEFAULT 0,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`
          ).run();

          if (request.method === 'GET') {
            const list = await env.BENTO_DB.prepare(
              `SELECT id, r2_key, r2_url, titulo, source_type, tags, thesis_id, size_bytes, created_at
               FROM scriptorium_docs ORDER BY created_at DESC LIMIT 40`
            ).all();
            return jsonRes({ ok: true, docs: list.results || [] });
          }

          const body = (await request.json().catch(() => ({}))) as {
            titulo?: string;
            markdown_final?: string;
            source_type?: string;
            tags?: string[];
            turso_refs?: Array<Record<string, unknown>>;
            thesis_id?: string;
          };

          const titulo = String(body.titulo || 'Nota TGP Scriptorium').trim().slice(0, 180);
          const mdContent = String(body.markdown_final || '').trim();
          if (!mdContent) {
            return jsonRes({ ok: false, error: 'markdown_final requerido.' }, 400);
          }

          const slug =
            titulo
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 64) || 'nota-scriptorium';

          const ts = Date.now();
          const docId = `sdoc-${ts.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          const r2Key = `scriptorium-md/${ts}-${slug}.md`;
          const r2Url = `r2://tgp-storage/${r2Key}`;
          const encoded = new TextEncoder().encode(mdContent);

          let r2Saved = false;
          if (env.TGP_STORAGE) {
            await env.TGP_STORAGE.put(r2Key, encoded, {
              httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
              customMetadata: {
                titulo,
                source_type: String(body.source_type || 'informe_rag'),
              },
            });
            r2Saved = true;
          }

          const tagsJson = JSON.stringify(Array.isArray(body.tags) ? body.tags.slice(0, 16) : []);
          // Solo punteros livianos a Turso (book_hash, chunk_id, folio), JAMÁS espejar fragmentos en D1
          const refsJson = JSON.stringify(
            Array.isArray(body.turso_refs)
              ? body.turso_refs.slice(0, 20).map((r) => ({
                  book_hash: String(r.book_hash || ''),
                  chunk_id: String(r.chunk_id || ''),
                  folio: String(r.folio || ''),
                  cita_breve: String(r.cita_breve || '').slice(0, 180),
                }))
              : []
          );

          await env.BENTO_DB.prepare(
            `INSERT INTO scriptorium_docs (id, r2_key, r2_url, titulo, source_type, tags, turso_refs_json, thesis_id, size_bytes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
          )
            .bind(
              docId,
              r2Key,
              r2Url,
              titulo,
              String(body.source_type || 'informe_rag').slice(0, 40),
              tagsJson,
              refsJson,
              body.thesis_id ? String(body.thesis_id).slice(0, 80) : null,
              encoded.byteLength
            )
            .run();

          return jsonRes({
            ok: true,
            id: docId,
            r2_key: r2Key,
            r2_url: r2Url,
            r2_saved: r2Saved,
            filename: `${slug}.md`,
            size_bytes: encoded.byteLength,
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

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
