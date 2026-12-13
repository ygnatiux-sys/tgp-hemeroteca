// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Servicio RAG Real en Turso (tgp-rag-corpus: 1.514 libros + 1.216 semillas)
//
// Reemplaza la antigua lectura ciega de Firestore por búsqueda FTS5 real sobre Turso
// vía HTTPS (/v2/pipeline, cero dependencias nativas), reconstruyendo PÁRRAFOS COMPLETOS
// con ventana de 3 fragmentos contiguos (N-1 + N + N+1) para no cortar ideas por la mitad.
// ─────────────────────────────────────────────────────────────────────────────
import { getFoundationalContext } from '../storage/companion-memory.js';
import { stageRagQuoteCandidate } from '../storage/conscience-memory.js';
import { buildSilosXML } from '../ia/codice-xavier-benitez.js';

export interface TursoFullPassage {
  candidateId: string;
  bookHash: string;
  chunkIndex: number;
  title: string;
  author: string;
  pages: string;
  estatuto: string;
  fullParagraph: string;
}

export interface RAGQueryResult {
  bibliotecaAlternativa: string;
  adnAutoral: string;
  cienciaGrounded: string;
  silosXML: string;
  fuentes: string[];
  passages: TursoFullPassage[];
}

const STOPWORDS_ES = new Set([
  'sobre', 'entre', 'desde', 'hasta', 'hacia', 'donde', 'cuando', 'como', 'para',
  'este', 'esta', 'estos', 'estas', 'aquel', 'aquella', 'pero', 'sino', 'porque',
  'quien', 'cual', 'cuales', 'todo', 'toda', 'todos', 'todas', 'algo', 'nada',
  'ensayo', 'breve', 'quiero', 'hacer', 'hablar', 'relato', 'historia', 'cruzar',
  'brief', 'parrafo', 'linea', 'comparado', 'antiguo', 'antigua', 'mundo', 'tiempo',
]);

export function sanitizeTursoFtsQuery(rawQuery: string): string {
  const normalized = (rawQuery || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .toLowerCase();

  // Priorizar los términos más específicos (mayor longitud) para evitar escaneos masivos en FTS5
  const tokens = Array.from(
    new Set(
      normalized
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 5 && !STOPWORDS_ES.has(t))
    )
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 4);

  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"`).join(' OR ');
}

interface TursoStmt {
  sql: string;
  args?: Array<{ type: 'text' | 'integer'; value: string }>;
}

async function runTursoPipeline(stmts: TursoStmt[]): Promise<any[]> {
  const rawUrl = (process.env.TURSO_DATABASE_URL || '').replace(/['"]/g, '').trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').replace(/['"]/g, '').trim();
  if (!rawUrl || !authToken) {
    throw new Error('TURSO_DATABASE_URL / TURSO_AUTH_TOKEN no configurados en el entorno.');
  }

  const httpBase = rawUrl.replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '');
  const requests = [
    ...stmts.map((s) => ({
      type: 'execute',
      stmt: { sql: s.sql, ...(s.args ? { args: s.args } : {}) },
    })),
    { type: 'close' },
  ];

  const res = await fetch(`${httpBase}/v2/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Turso HTTP ${res.status}: ${body.slice(0, 200)}`);
  }

  const json: any = await res.json();
  return json.results || [];
}

function rowsToObjects(resultObj: any): Record<string, any>[] {
  if (!resultObj || !Array.isArray(resultObj.cols) || !Array.isArray(resultObj.rows)) return [];
  const cols: string[] = resultObj.cols.map((c: any) => c.name);
  return resultObj.rows.map((row: any[]) => {
    const obj: Record<string, any> = {};
    cols.forEach((col, idx) => {
      obj[col] = row[idx]?.value ?? null;
    });
    return obj;
  });
}

/**
 * Consulta la biblioteca real de 1.514 libros (+ 1.216 semillas en Carril 2 aislado)
 * en Turso y reconstruye párrafos completos (ventana N-1, N, N+1) listos para citar o
 * guardar como Quote Virgen en la Memoria Madre (Firestore).
 */
export async function consultarSilosRAG(
  query: string,
  _options: { includeAlternativePdfs?: boolean } = {}
): Promise<RAGQueryResult> {
  const foundational = await getFoundationalContext();
  const fuentes: string[] = [];
  const passages: TursoFullPassage[] = [];
  let bibliotecaAlternativa = '';
  let cienciaGrounded = '';

  const ftsQuery = sanitizeTursoFtsQuery(query);

  if (ftsQuery) {
    try {
      // Paso 1: Subquery FTS5 interna (evita JOIN de miles de filas antes del LIMIT 3)
      const initialResults = await runTursoPipeline([
        {
          sql: `
            SELECT
              f.id,
              f.book_hash,
              f.indice_fragmento,
              f.pagina_inicio,
              f.pagina_fin,
              f.texto,
              COALESCE(l.titulo_canonico, 'Obra en catálogo TGP') AS titulo,
              COALESCE(l.autor, 'Autor s/d') AS autor,
              COALESCE(l.corpus_estatuto, l.disciplina_escuela, 'Académico/Crítico') AS estatuto,
              COALESCE(l.ejes_tgp_json, '') AS ejes
            FROM (
              SELECT rowid, rank
              FROM fragmentos_fts
              WHERE fragmentos_fts MATCH ?
              ORDER BY rank
              LIMIT 3
            ) fts
            JOIN fragmentos f ON f.id = fts.rowid
            LEFT JOIN libros l ON l.book_hash = f.book_hash
            ORDER BY fts.rank
          `,
          args: [{ type: 'text', value: ftsQuery }],
        },
        {
          sql: `
            SELECT
              s.folio,
              s.source,
              s.anio,
              s.mes,
              s.titulo,
              SUBSTR(s.ficha_md, 1, 550) AS extracto_md
            FROM (
              SELECT rowid, rank
              FROM semillas_tgp_fts
              WHERE semillas_tgp_fts MATCH ?
              ORDER BY rank
              LIMIT 2
            ) sfts
            JOIN semillas_tgp s ON s.rowid = sfts.rowid
            ORDER BY sfts.rank
          `,
          args: [{ type: 'text', value: ftsQuery }],
        },
      ]);

      const bookHits = rowsToObjects(initialResults[0]?.response?.result);
      const seedHits = rowsToObjects(initialResults[1]?.response?.result);

      // Paso 2: Expandir cada hallazgo usando PRIMARY KEY (id-1..id+1) -> < 5 ms en vez de full table scan
      if (bookHits.length > 0) {
        const windowStmts: TursoStmt[] = bookHits.map((hit) => {
          const rowId = Number(hit.id || 0);
          return {
            sql: `
              SELECT id, indice_fragmento, pagina_inicio, pagina_fin, texto
              FROM fragmentos
              WHERE id BETWEEN ? AND ? AND book_hash = ?
              ORDER BY id ASC
            `,
            args: [
              { type: 'integer', value: String(Math.max(1, rowId - 1)) },
              { type: 'integer', value: String(rowId + 1) },
              { type: 'text', value: String(hit.book_hash) },
            ],
          };
        });

        const windowRes = await runTursoPipeline(windowStmts);

        bookHits.forEach((hit, i) => {
          const neighbors = rowsToObjects(windowRes[i]?.response?.result);
          const mergedText =
            neighbors.length > 0
              ? neighbors.map((n) => String(n.texto || '').trim()).filter(Boolean).join(' ')
              : String(hit.texto || '').trim();

          // Recorte limpio por oración completa hasta ~2.200 caracteres
          const cleanParagraph =
            mergedText.length > 2200
              ? mergedText.slice(0, 2200).replace(/\s+\S*$/, '') + '…'
              : mergedText;

          const pStart = neighbors[0]?.pagina_inicio ?? hit.pagina_inicio;
          const pEnd = neighbors[neighbors.length - 1]?.pagina_fin ?? hit.pagina_fin;
          const pagesLabel = pStart ? (pEnd && pEnd !== pStart ? `pp. ${pStart}-${pEnd}` : `p. ${pStart}`) : 's/p';

          const candidateId = stageRagQuoteCandidate({
            quoteText: cleanParagraph,
            author: String(hit.autor),
            bookTitle: String(hit.titulo),
            pages: pagesLabel,
            bookHash: String(hit.book_hash),
            ejesTgp: String(hit.ejes || ''),
          });

          passages.push({
            candidateId,
            bookHash: String(hit.book_hash),
            chunkIndex: Number(hit.indice_fragmento || 0),
            title: String(hit.titulo),
            author: String(hit.autor),
            pages: pagesLabel,
            estatuto: String(hit.estatuto),
            fullParagraph: cleanParagraph,
          });

          fuentes.push(`${hit.autor} — ${hit.titulo} (${pagesLabel})`);
        });
      }

      if (passages.length > 0) {
        cienciaGrounded = passages
          .map(
            (p, idx) =>
              `[FUENTE ${idx + 1} · ${p.estatuto}] ${p.author}, "${p.title}" (${p.pages}):\n«${p.fullParagraph}»`
          )
          .join('\n\n');
      }

      if (seedHits.length > 0) {
        bibliotecaAlternativa = seedHits
          .map((s) => {
            const ym = `${s.anio || 's/f'}-${String(s.mes || '01').padStart(2, '0')}`;
            return `[SEMILLA IA PREVIA — CARRIL 2 · NO CITAR COMO FUENTE PRIMARIA | ${String(s.source || '').toUpperCase()} · ${ym} · ${s.folio}] "${s.titulo}":\n${String(s.extracto_md || '').trim()}`;
          })
          .join('\n\n');
      }
    } catch (err: any) {
      console.warn('[Turso RAG] Aviso consultando tgp-rag-corpus:', err?.message || err);
    }
  }

  if (!cienciaGrounded) {
    cienciaGrounded = `Sin coincidencias literales exactas en FTS5 para "${query}". Mantener rigor histórico-documental estricto sin inventar citas.`;
  }
  if (!bibliotecaAlternativa) {
    bibliotecaAlternativa = `Sin semillas previas en Carril 2 para "${query}". Explorar recepción cultural sin debunking ni clichés.`;
  }
  if (fuentes.length === 0) {
    fuentes.push('Turso tgp-rag-corpus (sin match léxico directo)');
  }

  const adnAutoral = `
${foundational.pensamiento_filosofico}
---
${foundational.doctrina_codice_maestro}
---
[DIRECTRICES ONTOLÓGICAS TGP]:
${foundational.manifiesto_fundacional.slice(0, 1500)}
`.trim();

  const silosXML = buildSilosXML({
    bibliotecaAlternativa,
    cienciaGrounded,
    adnAutoral,
  });

  return {
    bibliotecaAlternativa,
    adnAutoral,
    cienciaGrounded,
    silosXML,
    fuentes,
    passages,
  };
}
