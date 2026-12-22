/**
 * src/lib/agenda/turso.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Cliente HTTP nativo (/v2/pipeline) para el módulo privado Agenda TGP en Turso.
 * 100% compatible con Cloudflare Workers (sin dependencias nativas de Node).
 * Garantiza sincronización explícita de `agenda_fts` en cada mutación de `agenda_items`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type RamoCode = '00' | '01' | '02' | '03' | '04' | '05' | '06' | '07';

export type AgendaEstado =
  | 'LISTO_PARA_CODEAR'
  | 'FALTA_REFINAMIENTO'
  | 'SEMILLA_RECOMENDADA'
  | 'REVISION_HITL'
  | 'HECHO'
  | 'ARCHIVADO';

export interface TursoConfig {
  httpUrl: string;
  authToken: string;
}

export interface AgendaChatRecord {
  chat_id: string;
  gemini_url: string;
  title_raw?: string | null;
  chat_date: string;
  chat_month: string;
  r2_md_key: string;
  processed_at: string;
  model_used: string;
}

export interface AgendaItemRecord {
  id: string;
  chat_id: string;
  ramo_code: RamoCode;
  sub_rama: string;
  cruce_ramo?: RamoCode | null;
  titulo: string;
  resumen_ejecutivo: string;
  detalles_tecnicos?: string | null;
  propuesta_ia?: string | null;
  score_impacto: number;
  score_viabilidad: number;
  score_claridad: number;
  score_total: number;
  estado: AgendaEstado;
  parent_item_id?: string | null;
  similarity_score?: number | null;
  suggested_done?: number;
  calendar_event_id?: string | null;
  item_date: string;
  item_month: string;
  updated_at: string;
}

export interface TursoStatement {
  sql: string;
  args?: Array<string | number | null | undefined>;
}

interface TursoArgEncoded {
  type: 'text' | 'integer' | 'float' | 'null';
  value?: string | number;
}

function encodeArg(val: string | number | null | undefined): TursoArgEncoded {
  if (val === null || val === undefined) {
    return { type: 'null' };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { type: 'null' };
    return Number.isInteger(val)
      ? { type: 'integer', value: String(val) }
      : { type: 'float', value: val };
  }
  return { type: 'text', value: String(val) };
}

function decodeCell(cell: any): string | number | null {
  if (!cell || cell.type === 'null') return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'float') return Number(cell.value);
  return cell.value ?? null;
}

export function resolveTursoConfig(env?: Record<string, any>): TursoConfig {
  const source = env || (typeof process !== 'undefined' ? process.env : {});
  let rawUrl = String(source.TURSO_DATABASE_URL || '').trim();
  let authToken = String(source.TURSO_AUTH_TOKEN || '').trim();

  // Fallback automático en desarrollo local: leer workers/tgp-scriptorium/.dev.vars si no está en .env raíz
  if ((!rawUrl || !authToken) && typeof process !== 'undefined' && typeof (process as any).getBuiltinModule === 'function') {
    try {
      const fs = (process as any).getBuiltinModule('node:fs');
      const path = (process as any).getBuiltinModule('node:path');
      const devVarsPath = path.resolve('workers/tgp-scriptorium/.dev.vars');
      if (fs?.existsSync(devVarsPath)) {
        const lines = String(fs.readFileSync(devVarsPath, 'utf8')).split(/\r?\n/);
        for (const line of lines) {
          const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
          if (!m) continue;
          const val = m[2].replace(/^["']|["']$/g, '').trim();
          if (m[1] === 'TURSO_DATABASE_URL' && !rawUrl) rawUrl = val;
          if (m[1] === 'TURSO_AUTH_TOKEN' && !authToken) authToken = val;
        }
      }
    } catch {
      // Ignorar en entornos sin FS
    }
  }

  if (!rawUrl || !authToken) {
    throw new Error('[Agenda Turso] Faltan TURSO_DATABASE_URL o TURSO_AUTH_TOKEN.');
  }

  const httpUrl = rawUrl.replace(/^libsql:\/\//i, 'https://').replace(/\/$/, '') + '/v2/pipeline';
  return { httpUrl, authToken };
}

export async function tursoPipeline(
  config: TursoConfig,
  statements: TursoStatement[]
): Promise<Array<Record<string, any>[]>> {
  const requests = [
    ...statements.map((stmt) => ({
      type: 'execute',
      stmt: {
        sql: stmt.sql,
        ...(stmt.args && stmt.args.length > 0
          ? { args: stmt.args.map(encodeArg) }
          : {}),
      },
    })),
    { type: 'close' },
  ];

  const res = await fetch(config.httpUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`[Agenda Turso] HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as any;
  const results = Array.isArray(data?.results) ? data.results : [];

  const parsed: Array<Record<string, any>[]> = [];
  for (let i = 0; i < statements.length; i++) {
    const entry = results[i];
    if (!entry || entry.type === 'error') {
      const msg = entry?.error?.message || 'Error desconocido en Turso pipeline';
      throw new Error(`[Agenda Turso] Error en sentencia #${i + 1}: ${msg}`);
    }
    const result = entry?.response?.result;
    const cols: string[] = (result?.cols || []).map((c: any) => String(c.name));
    const rows: any[][] = result?.rows || [];
    parsed.push(
      rows.map((row) => {
        const obj: Record<string, any> = {};
        cols.forEach((col, idx) => {
          obj[col] = decodeCell(row[idx]);
        });
        return obj;
      })
    );
  }

  return parsed;
}

export async function tursoQuery(
  config: TursoConfig,
  sql: string,
  args?: Array<string | number | null | undefined>
): Promise<Record<string, any>[]> {
  const [rows] = await tursoPipeline(config, [{ sql, args }]);
  return rows || [];
}

/**
 * Construye las sentencias para mantener sincronizada la tabla virtual `agenda_fts`
 * tras cualquier alta, edición, promoción HITL o cambio de estado en `agenda_items`.
 */
export function buildSyncAgendaFtsStatements(item: {
  id: string;
  titulo: string;
  resumen_ejecutivo: string;
  detalles_tecnicos?: string | null;
  sub_rama: string;
}): TursoStatement[] {
  return [
    {
      sql: 'DELETE FROM agenda_fts WHERE item_id = ?',
      args: [item.id],
    },
    {
      sql: `INSERT INTO agenda_fts (item_id, titulo, resumen_ejecutivo, detalles_tecnicos, sub_rama)
            VALUES (?, ?, ?, ?, ?)`,
      args: [
        item.id,
        item.titulo,
        item.resumen_ejecutivo,
        item.detalles_tecnicos || '',
        item.sub_rama,
      ],
    },
  ];
}

export async function syncAgendaFts(
  config: TursoConfig,
  item: {
    id: string;
    titulo: string;
    resumen_ejecutivo: string;
    detalles_tecnicos?: string | null;
    sub_rama: string;
  }
): Promise<void> {
  await tursoPipeline(config, buildSyncAgendaFtsStatements(item));
}

export async function upsertAgendaChat(
  config: TursoConfig,
  chat: AgendaChatRecord
): Promise<void> {
  await tursoPipeline(config, [
    {
      sql: `INSERT INTO agenda_chats (
              chat_id, gemini_url, title_raw, chat_date, chat_month, r2_md_key, processed_at, model_used
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(chat_id) DO UPDATE SET
              gemini_url = excluded.gemini_url,
              title_raw = excluded.title_raw,
              chat_date = excluded.chat_date,
              chat_month = excluded.chat_month,
              r2_md_key = excluded.r2_md_key,
              processed_at = excluded.processed_at,
              model_used = excluded.model_used`,
      args: [
        chat.chat_id,
        chat.gemini_url,
        chat.title_raw ?? null,
        chat.chat_date,
        chat.chat_month,
        chat.r2_md_key,
        chat.processed_at,
        chat.model_used,
      ],
    },
  ]);
}

export async function upsertAgendaItem(
  config: TursoConfig,
  item: AgendaItemRecord
): Promise<void> {
  const upsertStmt: TursoStatement = {
    sql: `INSERT INTO agenda_items (
            id, chat_id, ramo_code, sub_rama, cruce_ramo, titulo, resumen_ejecutivo,
            detalles_tecnicos, propuesta_ia, score_impacto, score_viabilidad, score_claridad,
            score_total, estado, parent_item_id, similarity_score, suggested_done,
            calendar_event_id, item_date, item_month, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            ramo_code = excluded.ramo_code,
            sub_rama = excluded.sub_rama,
            cruce_ramo = excluded.cruce_ramo,
            titulo = excluded.titulo,
            resumen_ejecutivo = excluded.resumen_ejecutivo,
            detalles_tecnicos = excluded.detalles_tecnicos,
            propuesta_ia = excluded.propuesta_ia,
            score_impacto = excluded.score_impacto,
            score_viabilidad = excluded.score_viabilidad,
            score_claridad = excluded.score_claridad,
            score_total = excluded.score_total,
            estado = excluded.estado,
            parent_item_id = excluded.parent_item_id,
            similarity_score = excluded.similarity_score,
            suggested_done = excluded.suggested_done,
            calendar_event_id = COALESCE(excluded.calendar_event_id, agenda_items.calendar_event_id),
            updated_at = excluded.updated_at`,
    args: [
      item.id,
      item.chat_id,
      item.ramo_code,
      item.sub_rama,
      item.cruce_ramo ?? null,
      item.titulo,
      item.resumen_ejecutivo,
      item.detalles_tecnicos ?? null,
      item.propuesta_ia ?? null,
      item.score_impacto,
      item.score_viabilidad,
      item.score_claridad,
      item.score_total,
      item.estado,
      item.parent_item_id ?? null,
      item.similarity_score ?? null,
      item.suggested_done ?? 0,
      item.calendar_event_id ?? null,
      item.item_date,
      item.item_month,
      item.updated_at,
    ],
  };

  await tursoPipeline(config, [upsertStmt, ...buildSyncAgendaFtsStatements(item)]);
}

export async function updateAgendaItemStateAndSyncFts(
  config: TursoConfig,
  params: {
    id: string;
    estado?: AgendaEstado;
    ramo_code?: RamoCode;
    sub_rama?: string;
    calendar_event_id?: string | null;
    suggested_done?: number;
  }
): Promise<Record<string, any> | null> {
  const existingRows = await tursoQuery(
    config,
    'SELECT * FROM agenda_items WHERE id = ? LIMIT 1',
    [params.id]
  );
  const existing = existingRows[0];
  if (!existing) return null;

  const nextEstado = params.estado ?? existing.estado;
  const nextRamo = params.ramo_code ?? existing.ramo_code;
  const nextSubRama = params.sub_rama ?? existing.sub_rama;
  const nextCalId =
    params.calendar_event_id !== undefined
      ? params.calendar_event_id
      : existing.calendar_event_id;
  const nextSuggestedDone =
    params.suggested_done !== undefined
      ? params.suggested_done
      : existing.suggested_done;
  const nowIso = new Date().toISOString();

  await tursoPipeline(config, [
    {
      sql: `UPDATE agenda_items
            SET estado = ?, ramo_code = ?, sub_rama = ?, calendar_event_id = ?, suggested_done = ?, updated_at = ?
            WHERE id = ?`,
      args: [
        nextEstado,
        nextRamo,
        nextSubRama,
        nextCalId ?? null,
        nextSuggestedDone ?? 0,
        nowIso,
        params.id,
      ],
    },
    ...buildSyncAgendaFtsStatements({
      id: params.id,
      titulo: String(existing.titulo || ''),
      resumen_ejecutivo: String(existing.resumen_ejecutivo || ''),
      detalles_tecnicos: existing.detalles_tecnicos ? String(existing.detalles_tecnicos) : '',
      sub_rama: String(nextSubRama || ''),
    }),
  ]);

  return {
    ...existing,
    estado: nextEstado,
    ramo_code: nextRamo,
    sub_rama: nextSubRama,
    calendar_event_id: nextCalId,
    suggested_done: nextSuggestedDone,
    updated_at: nowIso,
  };
}

export async function searchAgendaFts(
  config: TursoConfig,
  query: string,
  limit = 10
): Promise<Record<string, any>[]> {
  const cleanTokens = query
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 6);

  if (!cleanTokens.length) return [];
  const ftsQuery = cleanTokens.map((t) => `"${t}"`).join(' OR ');

  return tursoQuery(
    config,
    `SELECT i.*, c.gemini_url, c.r2_md_key
     FROM agenda_fts f
     JOIN agenda_items i ON i.id = f.item_id
     LEFT JOIN agenda_chats c ON c.chat_id = i.chat_id
     WHERE agenda_fts MATCH ?
     ORDER BY bm25(agenda_fts)
     LIMIT ?`,
    [ftsQuery, limit]
  );
}

export async function deleteAgendaItemCascade(
  config: TursoConfig,
  itemId: string
): Promise<void> {
  await tursoPipeline(config, [
    { sql: 'DELETE FROM agenda_fts WHERE item_id = ?', args: [itemId] },
    { sql: 'DELETE FROM agenda_chunks WHERE item_id = ?', args: [itemId] },
    { sql: 'DELETE FROM agenda_items WHERE id = ?', args: [itemId] },
  ]);
}
