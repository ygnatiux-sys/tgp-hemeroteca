// src/pages/api/estudio/visual.ts
// Herramienta @visual + Mesa de Luz (2 niveles Cloudflare D1 + R2):
// - Nivel 1 (action: "curar_d1"): guarda URLs + metadatos en D1 (estado = 'curada_externa') sin bajar binarios ni tocar R2.
// - Nivel 2 (archivo .WebP permanente en R2): sube binario a R2 (TGP_STORAGE) y hace UPSERT en D1
//   (si ya existía como 'curada_externa', actualiza r2_key, url_publica y pasa a 'archivada_r2' sin duplicados).

import type { APIRoute } from 'astro';
import {
  getRuntimeEnv,
  isEstudioAuthorized,
  R2_PUBLIC_BASE,
  slugifyTitulo,
} from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

async function attachHeroToPiece(
  db: any,
  piezaId: string,
  evidenciaId: string,
  urlPublica: string,
  caption: string
) {
  const piece = await db
    .prepare('SELECT frontmatter_json, schema_jsonld FROM piezas_maestras WHERE id = ? LIMIT 1')
    .bind(piezaId)
    .first();
  if (!piece) return;

  let fm: any = {};
  try {
    fm = JSON.parse(piece.frontmatter_json || '{}');
  } catch {}
  fm.heroImage = urlPublica;

  let ld: any = null;
  try {
    ld = JSON.parse(piece.schema_jsonld || 'null');
    if (ld && Array.isArray(ld['@graph']) && ld['@graph'][0]) {
      ld['@graph'][0].image = {
        '@type': 'ImageObject',
        url: urlPublica,
        caption: caption || fm.title || 'Imagen documental TGP',
      };
    }
  } catch {}

  await db
    .prepare(
      `UPDATE piezas_maestras
       SET imagen_principal_id = ?, frontmatter_json = ?, schema_jsonld = ?, actualizado_en = CURRENT_TIMESTAMP
       WHERE id = ?`
    )
    .bind(
      evidenciaId,
      JSON.stringify(fm, null, 2),
      ld ? JSON.stringify(ld, null, 2) : piece.schema_jsonld,
      piezaId
    )
    .run();
}

async function appendToPieceGallery(db: any, piezaId: string, newIds: string[]) {
  if (!piezaId || newIds.length === 0) return;
  const piece = await db
    .prepare('SELECT galeria_ids_json FROM piezas_maestras WHERE id = ? LIMIT 1')
    .bind(piezaId)
    .first();
  if (!piece) return;

  let current: string[] = [];
  try {
    const parsed = JSON.parse(piece.galeria_ids_json || '[]');
    if (Array.isArray(parsed)) current = parsed.map(String);
  } catch {}

  const merged = Array.from(new Set([...current, ...newIds]));
  await db
    .prepare(
      `UPDATE piezas_maestras SET galeria_ids_json = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`
    )
    .bind(JSON.stringify(merged), piezaId)
    .run();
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
    if (!db) {
      return new Response(JSON.stringify({ ok: false, error: 'Binding BENTO_DB no disponible.' }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    const url = new URL(request.url);
    const piezaId = (url.searchParams.get('pieza_id') || '').trim();
    const tesinaId = (url.searchParams.get('tesina_id') || '').trim();
    const scope = (url.searchParams.get('scope') || 'all').trim();

    let res: any;
    if (scope === 'draft' && (piezaId || tesinaId)) {
      if (piezaId && tesinaId) {
        res = await db
          .prepare(
            `SELECT id, r2_key, url_publica, origen, fuente_original_url, licencia, atribucion,
                    ancho_px, alto_px, alt_text, caption_editorial, estado, pieza_id, tesina_id, creado_en
             FROM evidencia_visual
             WHERE pieza_id = ? OR tesina_id = ?
             ORDER BY creado_en DESC LIMIT 100`
          )
          .bind(piezaId, tesinaId)
          .all();
      } else if (piezaId) {
        res = await db
          .prepare(
            `SELECT id, r2_key, url_publica, origen, fuente_original_url, licencia, atribucion,
                    ancho_px, alto_px, alt_text, caption_editorial, estado, pieza_id, tesina_id, creado_en
             FROM evidencia_visual
             WHERE pieza_id = ?
             ORDER BY creado_en DESC LIMIT 100`
          )
          .bind(piezaId)
          .all();
      } else {
        res = await db
          .prepare(
            `SELECT id, r2_key, url_publica, origen, fuente_original_url, licencia, atribucion,
                    ancho_px, alto_px, alt_text, caption_editorial, estado, pieza_id, tesina_id, creado_en
             FROM evidencia_visual
             WHERE tesina_id = ?
             ORDER BY creado_en DESC LIMIT 100`
          )
          .bind(tesinaId)
          .all();
      }
    } else if (piezaId) {
      res = await db
        .prepare(
          `SELECT id, r2_key, url_publica, origen, fuente_original_url, licencia, atribucion,
                  ancho_px, alto_px, alt_text, caption_editorial, estado, pieza_id, tesina_id, creado_en
           FROM evidencia_visual
           ORDER BY CASE WHEN pieza_id = ? THEN 0 ELSE 1 END, creado_en DESC
           LIMIT 80`
        )
        .bind(piezaId)
        .all();
    } else {
      res = await db
        .prepare(
          `SELECT id, r2_key, url_publica, origen, fuente_original_url, licencia, atribucion,
                  ancho_px, alto_px, alt_text, caption_editorial, estado, pieza_id, tesina_id, creado_en
           FROM evidencia_visual
           ORDER BY creado_en DESC LIMIT 80`
        )
        .all();
    }

    return new Response(JSON.stringify({ ok: true, items: res.results || [] }), {
      status: 200,
      headers: JSON_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  try {
    if (!isEstudioAuthorized(request, cookies)) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const env = getRuntimeEnv(locals);
    const db = env.BENTO_DB;
    const bucket = env.TGP_STORAGE;
    if (!db) {
      return new Response(JSON.stringify({ ok: false, error: 'Binding BENTO_DB no disponible.' }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    const contentType = request.headers.get('content-type') || '';

    // -------------------------------------------------------------------------
    // NIVEL 1: CURADURÍA LIGERA SOLO EN D1 (URL + METADATOS, SIN TOCAR R2)
    // -------------------------------------------------------------------------
    if (!contentType.includes('multipart/form-data')) {
      const body = await request.json().catch(() => ({}));

      if (body.action === 'curar_d1') {
        const items = Array.isArray(body.items) ? body.items : [];
        const piezaId = String(body.pieza_id || body.draft_id || '').trim() || null;
        const tesinaId = String(body.tesina_id || '').trim() || null;

        if (items.length === 0) {
          return new Response(JSON.stringify({ ok: false, error: 'Falta array de imágenes para curar en D1.' }), {
            status: 400,
            headers: JSON_HEADERS,
          });
        }

        const savedItems: any[] = [];
        let inserted = 0;
        let updated = 0;

        for (const raw of items) {
          const urlOriginal = String(raw.url_original || raw.url || '').trim();
          if (!urlOriginal) continue;

          const titulo = String(raw.titulo || raw.title || raw.alt_text || 'Lámina documental').trim();
          const autor = String(raw.autor || raw.author || 'Wikimedia Commons').trim();
          const licencia = String(raw.licencia || raw.license || 'CC BY-SA / Public Domain').trim();
          const fuente = String(raw.fuente || raw.origen || 'wikimedia').trim();
          const ancho = Number(raw.ancho || raw.width || raw.ancho_px) || null;
          const alto = Number(raw.alto || raw.height || raw.alto_px) || null;
          const caption = String(raw.caption_editorial || raw.description || titulo).trim();

          const existing = await db
            .prepare(
              `SELECT id, r2_key, url_publica, estado, pieza_id, tesina_id
               FROM evidencia_visual
               WHERE fuente_original_url = ? OR url_publica = ?
               LIMIT 1`
            )
            .bind(urlOriginal, urlOriginal)
            .first();

          if (existing) {
            // Si ya existe (como 'curada_externa' o ya promocionada a 'archivada_r2'), actualizamos vínculo sin duplicar
            await db
              .prepare(
                `UPDATE evidencia_visual
                 SET pieza_id = COALESCE(?, pieza_id),
                     tesina_id = COALESCE(?, tesina_id),
                     alt_text = COALESCE(NULLIF(?, ''), alt_text),
                     licencia = COALESCE(NULLIF(?, ''), licencia),
                     atribucion = COALESCE(NULLIF(?, ''), atribucion),
                     ancho_px = COALESCE(?, ancho_px),
                     alto_px = COALESCE(?, alto_px)
                 WHERE id = ?`
              )
              .bind(piezaId, tesinaId, titulo, licencia, autor, ancho, alto, existing.id)
              .run();

            updated++;
            savedItems.push({
              id: existing.id,
              r2_key: existing.r2_key,
              url_publica: existing.url_publica,
              origen: fuente,
              fuente_original_url: urlOriginal,
              licencia,
              atribucion: autor,
              ancho_px: ancho,
              alto_px: alto,
              alt_text: titulo,
              caption_editorial: caption,
              estado: existing.estado || 'curada_externa',
              pieza_id: piezaId || existing.pieza_id,
              tesina_id: tesinaId || existing.tesina_id,
            });
          } else {
            const urlHash = hashString(urlOriginal);
            const slug = slugifyTitulo(titulo).slice(0, 22) || 'lamina';
            const id = `cur_${slug}_${urlHash}`;
            const extKey = `ext:${urlHash}:${Date.now().toString(36)}`;

            await db
              .prepare(
                `INSERT INTO evidencia_visual (
                  id, r2_key, url_publica, origen, fuente_original_url,
                  licencia, atribucion, ancho_px, alto_px, alt_text, caption_editorial,
                  estado, pieza_id, tesina_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'curada_externa', ?, ?)`
              )
              .bind(
                id,
                extKey,
                urlOriginal,
                fuente,
                urlOriginal,
                licencia,
                autor,
                ancho,
                alto,
                titulo,
                caption,
                piezaId,
                tesinaId
              )
              .run();

            inserted++;
            savedItems.push({
              id,
              r2_key: extKey,
              url_publica: urlOriginal,
              origen: fuente,
              fuente_original_url: urlOriginal,
              licencia,
              atribucion: autor,
              ancho_px: ancho,
              alto_px: alto,
              alt_text: titulo,
              caption_editorial: caption,
              estado: 'curada_externa',
              pieza_id: piezaId,
              tesina_id: tesinaId,
            });
          }
        }

        if (piezaId && savedItems.length > 0) {
          await appendToPieceGallery(
            db,
            piezaId,
            savedItems.map((i) => i.id)
          );
        }

        return new Response(
          JSON.stringify({
            ok: true,
            mode: 'curar_d1',
            inserted,
            updated,
            items: savedItems,
          }),
          { status: 200, headers: JSON_HEADERS }
        );
      }

      // -----------------------------------------------------------------------
      // NIVEL 2A (JSON): INGESTA REMOTA -> ESPEJO PERMANENTE EN R2 + UPSERT D1
      // -----------------------------------------------------------------------
      if (!bucket) {
        return new Response(JSON.stringify({ ok: false, error: 'Binding TGP_STORAGE no disponible.' }), {
          status: 500,
          headers: JSON_HEADERS,
        });
      }

      const sourceUrl = String(body.sourceUrl || body.url || '').trim();
      if (!sourceUrl) {
        return new Response(JSON.stringify({ ok: false, error: 'Falta sourceUrl para ingesta remota.' }), {
          status: 400,
          headers: JSON_HEADERS,
        });
      }

      const imgRes = await fetch(sourceUrl, {
        headers: {
          'User-Agent': 'TheGreatPuzzleProject/1.0 (https://thegreatpuzzleproject.com; contact@thegreatpuzzleproject.com)',
        },
      });
      if (!imgRes.ok) {
        return new Response(
          JSON.stringify({ ok: false, error: `No se pudo descargar la imagen remota (HTTP ${imgRes.status}).` }),
          { status: 502, headers: JSON_HEADERS }
        );
      }

      const buffer = await imgRes.arrayBuffer();
      const mimeType = imgRes.headers.get('content-type') || 'image/jpeg';
      const ext = mimeType.includes('webp') ? 'webp' : mimeType.includes('png') ? 'png' : 'jpg';
      const origen = String(body.origen || 'wikimedia');
      const fuenteOriginalUrl = String(body.fuente_original_url || sourceUrl);
      const licencia = String(body.licencia || 'CC BY-SA / Public Domain');
      const atribucion = String(body.atribucion || 'Wikimedia Commons');
      const altText = String(body.alt_text || body.title || 'Imagen patrimonial').trim();
      const captionEditorial = String(body.caption_editorial || altText).trim();
      const anchoPx = Number(body.ancho_px) || null;
      const altoPx = Number(body.alto_px) || null;
      const piezaId = String(body.pieza_id || '').trim() || null;
      const tesinaId = String(body.tesina_id || '').trim() || null;
      const existingIdHint = String(body.evidencia_id || '').trim() || null;
      const setAsHero = body.set_as_hero !== false;
      const baseName = slugifyTitulo(altText).slice(0, 40);

      return await persistToR2AndUpsertD1({
        db,
        bucket,
        buffer,
        mimeType,
        ext,
        baseName,
        origen,
        fuenteOriginalUrl,
        licencia,
        atribucion,
        altText,
        captionEditorial,
        anchoPx,
        altoPx,
        piezaId,
        tesinaId,
        existingIdHint,
        setAsHero,
      });
    }

    // -------------------------------------------------------------------------
    // NIVEL 2B (MULTIPART): SUBIDA .WEBP DESDE NAVEGADOR -> R2 + UPSERT D1
    // -------------------------------------------------------------------------
    if (!bucket) {
      return new Response(JSON.stringify({ ok: false, error: 'Binding TGP_STORAGE no disponible.' }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    const form = await request.formData();
    const file = form.get('file') as File | null;
    if (!file) {
      return new Response(JSON.stringify({ ok: false, error: 'Falta el archivo de imagen.' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    const buffer = await file.arrayBuffer();
    const mimeType = file.type || 'image/webp';
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'webp';
    const baseName = slugifyTitulo(file.name.replace(/\.[^.]+$/, '') || 'evidencia');
    const origen = String(form.get('origen') || 'local');
    const fuenteOriginalUrl = String(form.get('fuente_original_url') || '').trim();
    const altText = String(form.get('alt_text') || baseName).trim();
    const captionEditorial = String(form.get('caption_editorial') || '').trim();
    const licencia = String(form.get('licencia') || 'Archivo TGP').trim();
    const atribucion = String(form.get('atribucion') || 'The Great Puzzle Project').trim();
    const anchoPx = Number(form.get('ancho_px')) || null;
    const altoPx = Number(form.get('alto_px')) || null;
    const piezaId = String(form.get('pieza_id') || '').trim() || null;
    const tesinaId = String(form.get('tesina_id') || '').trim() || null;
    const existingIdHint = String(form.get('evidencia_id') || '').trim() || null;
    const setAsHero = String(form.get('set_as_hero') || 'false') === 'true';

    return await persistToR2AndUpsertD1({
      db,
      bucket,
      buffer,
      mimeType,
      ext,
      baseName,
      origen,
      fuenteOriginalUrl,
      licencia,
      atribucion,
      altText,
      captionEditorial,
      anchoPx,
      altoPx,
      piezaId,
      tesinaId,
      existingIdHint,
      setAsHero,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};

async function persistToR2AndUpsertD1(params: {
  db: any;
  bucket: any;
  buffer: ArrayBuffer;
  mimeType: string;
  ext: string;
  baseName: string;
  origen: string;
  fuenteOriginalUrl: string;
  licencia: string;
  atribucion: string;
  altText: string;
  captionEditorial: string;
  anchoPx: number | null;
  altoPx: number | null;
  piezaId: string | null;
  tesinaId: string | null;
  existingIdHint: string | null;
  setAsHero: boolean;
}) {
  const {
    db,
    bucket,
    buffer,
    mimeType,
    ext,
    baseName,
    origen,
    fuenteOriginalUrl,
    licencia,
    atribucion,
    altText,
    captionEditorial,
    anchoPx,
    altoPx,
    piezaId,
    tesinaId,
    existingIdHint,
    setAsHero,
  } = params;

  // Buscar registro existente para promocionar sin duplicar (curada_externa -> archivada_r2)
  let existingRow: any = null;
  if (existingIdHint) {
    existingRow = await db
      .prepare('SELECT id, r2_key, estado, pieza_id, tesina_id FROM evidencia_visual WHERE id = ? LIMIT 1')
      .bind(existingIdHint)
      .first();
  }
  if (!existingRow && fuenteOriginalUrl) {
    existingRow = await db
      .prepare(
        `SELECT id, r2_key, estado, pieza_id, tesina_id
         FROM evidencia_visual
         WHERE fuente_original_url = ? OR url_publica = ?
         LIMIT 1`
      )
      .bind(fuenteOriginalUrl, fuenteOriginalUrl)
      .first();
  }

  const stamp = Date.now().toString(36);
  const id = existingRow?.id || `img_${baseName.slice(0, 24)}_${stamp}`;
  const r2Key = `estudio/evidencia/${id}.${ext}`;
  const urlPublica = `${R2_PUBLIC_BASE}/${r2Key}`;

  await bucket.put(r2Key, buffer, {
    httpMetadata: {
      contentType: mimeType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
    customMetadata: {
      evidenciaId: id,
      origen,
      licencia,
    },
  });

  let promoted = false;
  if (existingRow) {
    promoted = existingRow.estado === 'curada_externa';
    await db
      .prepare(
        `UPDATE evidencia_visual
         SET r2_key = ?,
             url_publica = ?,
             estado = 'archivada_r2',
             origen = COALESCE(NULLIF(?, ''), origen),
             fuente_original_url = COALESCE(NULLIF(?, ''), fuente_original_url),
             licencia = COALESCE(NULLIF(?, ''), licencia),
             atribucion = COALESCE(NULLIF(?, ''), atribucion),
             ancho_px = COALESCE(?, ancho_px),
             alto_px = COALESCE(?, alto_px),
             alt_text = COALESCE(NULLIF(?, ''), alt_text),
             caption_editorial = COALESCE(NULLIF(?, ''), caption_editorial),
             pieza_id = COALESCE(?, pieza_id),
             tesina_id = COALESCE(?, tesina_id)
         WHERE id = ?`
      )
      .bind(
        r2Key,
        urlPublica,
        origen,
        fuenteOriginalUrl || null,
        licencia,
        atribucion,
        anchoPx,
        altoPx,
        altText,
        captionEditorial || null,
        piezaId,
        tesinaId,
        id
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO evidencia_visual (
          id, r2_key, url_publica, origen, fuente_original_url,
          licencia, atribucion, ancho_px, alto_px, alt_text, caption_editorial,
          estado, pieza_id, tesina_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'archivada_r2', ?, ?)`
      )
      .bind(
        id,
        r2Key,
        urlPublica,
        origen,
        fuenteOriginalUrl || null,
        licencia,
        atribucion,
        anchoPx,
        altoPx,
        altText,
        captionEditorial || null,
        piezaId,
        tesinaId
      )
      .run();
  }

  let updatedPiece: any = null;
  if (piezaId) {
    await appendToPieceGallery(db, piezaId, [id]);
    if (setAsHero) {
      await attachHeroToPiece(db, piezaId, id, urlPublica, captionEditorial || altText);
    }
    updatedPiece = await db
      .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
      .bind(piezaId)
      .first();
  }

  return new Response(
    JSON.stringify({
      ok: true,
      promoted,
      evidencia: {
        id,
        r2_key: r2Key,
        url_publica: urlPublica,
        origen,
        fuente_original_url: fuenteOriginalUrl,
        licencia,
        atribucion,
        ancho_px: anchoPx,
        alto_px: altoPx,
        alt_text: altText,
        caption_editorial: captionEditorial,
        estado: 'archivada_r2',
        pieza_id: piezaId || existingRow?.pieza_id || null,
        tesina_id: tesinaId || existingRow?.tesina_id || null,
      },
      piece: updatedPiece,
    }),
    { status: existingRow ? 200 : 201, headers: JSON_HEADERS }
  );
}
