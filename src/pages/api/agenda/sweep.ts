/**
 * src/pages/api/agenda/sweep.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * POST /api/agenda/sweep (prerender = false)
 * Barrido nocturno por tandas cortas (anti-timeout):
 *  - Autenticado por `X-Agenda-Token` (invocado por `workers/tgp-agenda-cron` a las 03:00 AM -03).
 *  - Procesa un máximo de 2 chats pendientes en `agenda-inbox/` por invocación.
 *  - Devuelve `{ ok, processed, remaining, details }`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { APIRoute } from 'astro';
import { getAgendaEnv, getAgendaR2Bucket, isAgendaTokenAuthorized } from '../../../lib/agenda/auth';
import { cleanRawChatToMarkdown, chunkMarkdownForRag, type RawGeminiChat } from '../../../lib/agenda/cleaner';
import { analyzeChatToDecisionUnits } from '../../../lib/agenda/analyst';
import {
  AGENDA_DUPLICATE_THRESHOLD,
  detectDuplicateParent,
  embedText768,
  toLibsqlVectorLiteral,
  type IndexedItemVector,
} from '../../../lib/agenda/embeddings';
import {
  resolveTursoConfig,
  tursoPipeline,
  tursoQuery,
  upsertAgendaChat,
  upsertAgendaItem,
} from '../../../lib/agenda/turso';

export const prerender = false;

const MAX_CHATS_PER_SWEEP = 2;
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

async function loadRecentItemVectors(config: ReturnType<typeof resolveTursoConfig>): Promise<IndexedItemVector[]> {
  try {
    const rows = await tursoQuery(
      config,
      `SELECT c.item_id, i.titulo, vector_extract(c.embedding) AS emb_json
       FROM agenda_chunks c
       JOIN agenda_items i ON i.id = c.item_id
       WHERE c.item_id IS NOT NULL AND c.id LIKE '%_item_vec'
       ORDER BY i.updated_at DESC
       LIMIT 200`
    );

    const vectors: IndexedItemVector[] = [];
    for (const r of rows) {
      if (!r.item_id || !r.emb_json) continue;
      try {
        const arr = JSON.parse(String(r.emb_json));
        if (Array.isArray(arr) && arr.length === 768) {
          vectors.push({
            item_id: String(r.item_id),
            titulo: String(r.titulo || ''),
            embedding: arr.map(Number),
          });
        }
      } catch {
        // Ignorar vector malformado
      }
    }
    return vectors;
  } catch {
    return [];
  }
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = getAgendaEnv(locals);

  if (!isAgendaTokenAuthorized(request, env)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized: X-Agenda-Token inválido' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const r2 = getAgendaR2Bucket(locals);
  if (!r2) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Binding privado AGENDA_R2 (tgp-agenda-private) no disponible.' }),
      { status: 503, headers: JSON_HEADERS }
    );
  }

  const turso = resolveTursoConfig(env);
  const listed = await r2.list({ prefix: 'agenda-inbox/', limit: 50 });
  const inboxKeys = (listed.objects || [])
    .map((o) => o.key)
    .filter((k) => k.endsWith('.json'))
    .sort();

  if (inboxKeys.length === 0) {
    return new Response(JSON.stringify({ ok: true, processed: 0, remaining: 0, details: [] }), {
      status: 200,
      headers: JSON_HEADERS,
    });
  }

  const batch = inboxKeys.slice(0, MAX_CHATS_PER_SWEEP);
  const existingVectors = await loadRecentItemVectors(turso);
  const details: Array<Record<string, any>> = [];
  let processed = 0;

  for (const inboxKey of batch) {
    const obj = await r2.get(inboxKey);
    if (!obj) continue;

    const rawText = await obj.text();
    const rawChat = JSON.parse(rawText) as RawGeminiChat;
    const nowIso = new Date().toISOString();

    // Paso A: Limpieza física a Markdown + frontmatter en AGENDA_R2
    const cleaned = cleanRawChatToMarkdown(rawChat);
    await r2.put(cleaned.r2_md_key, cleaned.markdown, {
      httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
    });

    // Pasos B + C: Filtro rápido + Analista JSON estricto
    const analysis = await analyzeChatToDecisionUnits(cleaned.title, cleaned.markdown, env);

    // Registrar chat en Turso
    await upsertAgendaChat(turso, {
      chat_id: cleaned.chat_id,
      gemini_url: cleaned.gemini_url,
      title_raw: cleaned.title,
      chat_date: cleaned.chat_date,
      chat_month: cleaned.chat_month,
      r2_md_key: cleaned.r2_md_key,
      processed_at: nowIso,
      model_used: analysis.model_used,
    });

    // Paso D: Embeddings 768d + duplicados >= 0.80 + agenda_items (+ sync agenda_fts) + agenda_chunks
    const savedItemIds: string[] = [];
    for (let i = 0; i < analysis.items.length; i++) {
      const it = analysis.items[i];
      const itemId = `${cleaned.chat_id}_u${i + 1}`;
      const embedSource = `${it.titulo}\n${it.resumen_ejecutivo}\n${it.detalles_tecnicos}`;
      const vec = await embedText768(embedSource, env);
      const dup = detectDuplicateParent(vec, existingVectors, AGENDA_DUPLICATE_THRESHOLD);

      await upsertAgendaItem(turso, {
        id: itemId,
        chat_id: cleaned.chat_id,
        ramo_code: it.ramo_code,
        sub_rama: it.sub_rama,
        cruce_ramo: it.cruce_ramo,
        titulo: it.titulo,
        resumen_ejecutivo: it.resumen_ejecutivo,
        detalles_tecnicos: it.detalles_tecnicos,
        propuesta_ia: it.propuesta_ia,
        score_impacto: it.score_impacto,
        score_viabilidad: it.score_viabilidad,
        score_claridad: it.score_claridad,
        score_total: it.score_total,
        estado: it.estado,
        parent_item_id: dup ? dup.parent_item_id : null,
        similarity_score: dup ? dup.similarity_score : null,
        suggested_done: it.suggested_done_hint ? 1 : 0,
        calendar_event_id: null,
        item_date: cleaned.chat_date,
        item_month: cleaned.chat_month,
        updated_at: nowIso,
      });

      // Guardar vector principal de la Unidad de Decisión en agenda_chunks
      await tursoPipeline(turso, [
        {
          sql: `INSERT OR REPLACE INTO agenda_chunks (id, chat_id, item_id, chunk_text, embedding)
                VALUES (?, ?, ?, ?, vector32(?))`,
          args: [`${itemId}_item_vec`, cleaned.chat_id, itemId, embedSource, toLibsqlVectorLiteral(vec)],
        },
      ]);

      existingVectors.push({ item_id: itemId, titulo: it.titulo, embedding: vec });
      savedItemIds.push(itemId);
    }

    // Guardar chunks clave del diálogo limpio (máx 6 chunks por chat para mantener subrequests acotados)
    const dialogueChunks = chunkMarkdownForRag(cleaned.plain_dialogue).slice(0, 6);
    for (let cIdx = 0; cIdx < dialogueChunks.length; cIdx++) {
      const chunkText = dialogueChunks[cIdx];
      const chunkVec = await embedText768(chunkText, env);
      await tursoPipeline(turso, [
        {
          sql: `INSERT OR REPLACE INTO agenda_chunks (id, chat_id, item_id, chunk_text, embedding)
                VALUES (?, ?, ?, ?, vector32(?))`,
          args: [
            `${cleaned.chat_id}_c${cIdx + 1}`,
            cleaned.chat_id,
            savedItemIds[0] || null,
            chunkText,
            toLibsqlVectorLiteral(chunkVec),
          ],
        },
      ]);
    }

    // Mover crudo de agenda-inbox/ a agenda-processed/
    const processedKey = inboxKey.replace(/^agenda-inbox\//, 'agenda-processed/');
    await r2.put(processedKey, rawText, {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });
    await r2.delete(inboxKey);

    processed++;
    details.push({
      chat_id: cleaned.chat_id,
      r2_md_key: cleaned.r2_md_key,
      processed_key: processedKey,
      items_created: savedItemIds.length,
      model_used: analysis.model_used,
    });
  }

  const remaining = Math.max(0, inboxKeys.length - processed);

  return new Response(
    JSON.stringify({
      ok: true,
      processed,
      remaining,
      details,
    }),
    { status: 200, headers: JSON_HEADERS }
  );
};
