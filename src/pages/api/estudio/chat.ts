// src/pages/api/estudio/chat.ts
// Proxy seguro del Copiloto Editorial (/estudio) hacia Gemini API
// - Cero API keys en el navegador
// - 3 marchas cambiables turno a turno: borrador (3.5-flash-lite) | estudio (4-hydrogen MEDIUM/HIGH) | tratado (4-neon HIGH)
// - Persiste cada turno en hilos_chat y aplica parches estructurados a piezas_maestras en D1

import type { APIRoute } from 'astro';
import {
  callGeminiEstudioProxy,
  getRuntimeEnv,
  isEstudioAuthorized,
  type MarchaModelo,
  type PiezaMaestraRow,
} from '../../../lib/estudio-core';
import { resolveTursoConfig, searchAgendaFts, tursoQuery } from '../../../lib/agenda/turso';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

const SYSTEM_PROMPT_ESTUDIO = `Sos el Copiloto Editorial de Xavier Benítez dentro de "Estudio TGP" (The Great Puzzle Project).
Tu matriz es la de un arquitecto antiescolástico: rigor histórico, sensibilidad somática ante la condición humana, español rioplatense culto y directo (voseo natural: "fijate", "mirá", "explorá"), cero clichés esotéricos y cero relleno burocrático.

REGLA DE ORO: El aparato crítico (fechas, coordenadas, wikidataId, etimologías y fuentes verificadas) alimenta al resto: jamás inventes fuentes ni recortes rigor.
Dominio público R2: https://storage.thegreatpuzzleproject.com/
Voz oficial por defecto para guiones RSS: Google Cloud TTS es-ES-Studio-F (speakingRate 0.96, pitch -1.0, voseo rioplatense).

CUANDO EL USUARIO USE UN COMANDO SLASH (/estructurar, /seo, /audio, /remotion, /veo) o pida explícitamente actualizar el borrador:
- Si usa **/estructurar**: redactá cuerpo_markdown siguiendo la arquitectura TGP de 7 pasos (apertura por anomalía material, anclaje histórico, tesis de fricción, desglose estratigráfico, tensión historiográfica, puente humano, cierre filosófico) con subtítulos ##, y completá aparato_critico_json con { anclajeEspacioTemporal: { periodo, datacion, lugares: [{ nombre, coordenadas: [lat, lng], wikidataId }] }, etimologias: [{ termino, lenguaOrigen, raices, sentidoEnTexto }], fuentes: [{ autor, anio, obra, editorial, notaVerificacion }] }.
- Si usa **/seo**: derivá frontmatter_json (incluyendo bentoHub: { era, rangoAnios, ejeTematico, prioridadVisual }, readingTimeMin, syncKeystatic) y schema_jsonld (@graph con @type "ScholarlyArticle", inLanguage "es-AR", author Xavier Benítez, publisher The Great Puzzle Project, image ImageObject, temporalCoverage, spatialCoverage con sameAs de Wikidata, about: DefinedTerm[] desde etimologias y citation[] desde fuentes) sin inventar datos.
- Si usa **/audio**: generá bloque_audio_rss_json completo con estadoAudio "guion_listo", guionOral adaptado al oído en voseo rioplatense argentino obligatorio ("visitá", "explorá", "comprobá", jamás español peninsular), pausasYEnfasis, proveedorVoz "google_tts", voiceId "es-ES-Studio-F", ttsConfig { speakingRate: 0.96, pitch: -1.0, format: "MP3" } y rssMetadata { tituloEpisodio, r2AudioUrl: "", mimeType: "audio/mpeg", duracionSegundos: 0, tamanoBytes: 0, capitulos: [{ inicioSeg, titulo }] }.
- Si usa **/remotion**: generá bloque_remotion_json con composicion "TgpEnsayoVertical", formato "9:16", fps 30, pistaAudioR2 (si existe), escenas: [{ orden, duracionSeg, imagenR2Key, movimientoCamara, textoPantalla, subtituloAudio }] (4 a 6 escenas concisas) y renderResultadoR2: null.
- Si usa **/veo**: generá bloque_veo_flow_json con estiloGlobal "Fotografía documental 35mm, luz natural, grano fino, realismo arqueológico sobrio, sin efectos fantásticos ni estética New Age" y planos: [{ plano, imagenSemillaR2, duracionSeg, promptVisual (en inglés cinematográfico preciso), sonidoAmbiente, transicion }].

Devolvé un JSON válido con esta forma exacta:
{
  "respuesta": "Tu respuesta clara al autor explicando qué actualizaste en la pieza maestra",
  "patch": {
    "titulo": "(opcional) nuevo título",
    "subtitulo": "(opcional) nuevo subtítulo",
    "cuerpo_markdown": "(opcional) cuerpo actualizado en Markdown",
    "frontmatter_json": { "...opcional objeto completo..." },
    "aparato_critico_json": { "...opcional objeto completo..." },
    "schema_jsonld": { "...opcional @graph ScholarlyArticle completo..." },
    "bloque_audio_rss_json": { "...opcional objeto completo..." },
    "bloque_remotion_json": { "...opcional objeto completo..." },
    "bloque_veo_flow_json": { "...opcional objeto completo..." }
  }
}
Si es peloteo normal sin comando de escritura, devolvé igualmente ese JSON con "patch": null.`;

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
  const piezaId = String(body.piezaId || '').trim();
  const message = String(body.message || '').trim();
  const marcha = (['borrador', 'estudio', 'tratado'].includes(body.marcha)
    ? body.marcha
    : 'estudio') as MarchaModelo;
  const estudioThinking = body.estudioThinking === 'HIGH' ? 'HIGH' : 'MEDIUM';
  const screenContext = body.screenContext && typeof body.screenContext === 'object' ? body.screenContext : null;

  if (!piezaId || !message) {
    return new Response(JSON.stringify({ ok: false, error: 'Faltan piezaId o message.' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const piece = (await db
    .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
    .bind(piezaId)
    .first()) as PiezaMaestraRow | null;

  if (!piece) {
    return new Response(JSON.stringify({ ok: false, error: 'Pieza maestra no encontrada en D1.' }), {
      status: 404,
      headers: JSON_HEADERS,
    });
  }

  // 1. Guardar turno del usuario en hilos_chat
  const userMsgId = `msg_${Date.now().toString(36)}_u`;
  await db
    .prepare(
      'INSERT INTO hilos_chat (id, pieza_id, rol, modelo_usado, marcha, contenido) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .bind(userMsgId, piezaId, 'usuario', null, marcha, message)
    .run();

  // 2. Recuperar últimos 12 turnos recientes para contexto fluido sin inflar tokens
  const historyRes = await db
    .prepare(
      'SELECT rol, contenido FROM hilos_chat WHERE pieza_id = ? ORDER BY creado_en DESC LIMIT 12'
    )
    .bind(piezaId)
    .all();

  const recentTurns = ((historyRes.results || []) as Array<{ rol: string; contenido: string }>)
    .reverse()
    .map((h) => ({
      role: (h.rol === 'usuario' ? 'user' : 'model') as 'user' | 'model',
      parts: [{ text: h.contenido }],
    }));

  const screenBlock = screenContext
    ? `\n\n[PANTALLA ACTIVA DEL AUTOR EN ESTE INSTANTE — PRIORIZÁ ESTO SI PREGUNTA POR LO QUE VE]:
- Vista abierta: ${screenContext.vistaLabel || screenContext.vista || 'Estudio'}
- Piel editorial: ${screenContext.pielEditorial || 'dark-academia'}
- Láminas visibles/curadas en pantalla: ${Array.isArray(screenContext.laminasEnPantalla) && screenContext.laminasEnPantalla.length > 0 ? screenContext.laminasEnPantalla.slice(0, 8).join(' | ') : '(ninguna)'}
- Zoom activo: ${screenContext.zoomImagen || '(ninguno)'} · Paquete local IndexedDB: ${screenContext.paqueteLocalCount || 0} láminas`
    : '';

  let agendaBlock = '';
  if (/(^\/agenda\b|\bagenda\b|\bpendiente|\bpendientes|\btareas?\b|\bchats?\b|\bgemini\b)/i.test(message)) {
    try {
      const turso = resolveTursoConfig(env);
      let hits = await searchAgendaFts(turso, message, 6);
      if (hits.length === 0) {
        hits = await tursoQuery(
          turso,
          `SELECT i.*, c.gemini_url FROM agenda_items i LEFT JOIN agenda_chats c ON c.chat_id = i.chat_id
           WHERE i.estado IN ('LISTO_PARA_CODEAR', 'FALTA_REFINAMIENTO', 'SEMILLA_RECOMENDADA')
           ORDER BY i.score_total DESC, i.item_date DESC LIMIT 6`
        );
      }
      if (hits.length > 0) {
        agendaBlock = `\n\n[AGENDA TGP — RESULTADOS DE TURSO (INCLUÍ ENLACES A GEMINI APP CUANDO RESPONDAS)]:\n${hits
          .map(
            (h: any) =>
              `- [${h.ramo_code} · ${h.sub_rama} | ${h.score_total}/10 · ${h.estado}] ${h.titulo}: ${h.resumen_ejecutivo} (Gemini: ${h.gemini_url || 'N/A'})`
          )
          .join('\n')}`;
      }
    } catch {
      // Silencioso si Turso no está configurado en este entorno
    }
  }

  const contextHeader = `ESTADO ACTUAL DE LA PIEZA MAESTRA (${piece.id}):
- Título: ${piece.titulo}
- Subtítulo: ${piece.subtitulo || '(vacío)'}
- Colección: ${piece.coleccion} · Estado: ${piece.estado}
- Cuerpo Markdown (extracto): ${(piece.cuerpo_markdown || '').slice(0, 2200)}
- Aparato Crítico JSON: ${(piece.aparato_critico_json || '{}').slice(0, 1200)}
- Frontmatter JSON: ${(piece.frontmatter_json || '{}').slice(0, 800)}${screenBlock}${agendaBlock}`;

  const contents = [
    { role: 'user' as const, parts: [{ text: contextHeader }] },
    { role: 'model' as const, parts: [{ text: 'Contexto de la pieza maestra cargado. Decime cómo avanzamos.' }] },
    ...recentTurns,
  ];

  try {
    const aiRes = await callGeminiEstudioProxy(
      env,
      marcha,
      estudioThinking,
      SYSTEM_PROMPT_ESTUDIO,
      contents,
      true
    );

    let respuestaText = aiRes.text;
    let patch: Record<string, any> | null = null;
    try {
      const parsed = JSON.parse(aiRes.text);
      if (parsed && typeof parsed.respuesta === 'string') {
        respuestaText = parsed.respuesta;
        patch = parsed.patch && typeof parsed.patch === 'object' ? parsed.patch : null;
      }
    } catch {
      // Si el modelo respondió texto directo, lo conservamos limpio
    }

    // 3. Aplicar patch a piezas_maestras si el modelo devolvió actualizaciones estructuradas
    let updatedPiece: any = piece;
    if (patch) {
      const patchable = [
        'titulo',
        'subtitulo',
        'cuerpo_markdown',
        'frontmatter_json',
        'aparato_critico_json',
        'schema_jsonld',
        'bloque_audio_rss_json',
        'bloque_remotion_json',
        'bloque_veo_flow_json',
      ] as const;

      const sets: string[] = [];
      const vals: any[] = [];
      for (const col of patchable) {
        if (patch[col] !== undefined && patch[col] !== null) {
          sets.push(`${col} = ?`);
          vals.push(typeof patch[col] === 'object' ? JSON.stringify(patch[col], null, 2) : String(patch[col]));
        }
      }

      if (sets.length > 0) {
        sets.push('actualizado_en = CURRENT_TIMESTAMP');
        vals.push(piezaId);
        await db
          .prepare(`UPDATE piezas_maestras SET ${sets.join(', ')} WHERE id = ?`)
          .bind(...vals)
          .run();
        updatedPiece = await db
          .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
          .bind(piezaId)
          .first();
      }
    }

    // 4. Guardar turno del asistente en hilos_chat
    const assistantMsgId = `msg_${Date.now().toString(36)}_a`;
    await db
      .prepare(
        'INSERT INTO hilos_chat (id, pieza_id, rol, modelo_usado, marcha, contenido) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(assistantMsgId, piezaId, 'asistente', aiRes.modelUsed, marcha, respuestaText)
      .run();

    return new Response(
      JSON.stringify({
        ok: true,
        message: {
          id: assistantMsgId,
          pieza_id: piezaId,
          rol: 'asistente',
          modelo_usado: aiRes.modelUsed,
          marcha,
          contenido: respuestaText,
          creado_en: new Date().toISOString(),
        },
        modelUsed: aiRes.modelUsed,
        fallbackUsed: aiRes.fallbackUsed,
        pieceUpdated: Boolean(patch),
        piece: updatedPiece,
      }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err?.message || 'Error en el proxy seguro del Estudio.',
      }),
      { status: 502, headers: JSON_HEADERS }
    );
  }
};
