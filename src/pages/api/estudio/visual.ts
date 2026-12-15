// src/pages/api/estudio/visual.ts
// Herramienta @visual: ingesta imágenes desde local, Google Drive/Photos o Wikimedia Commons
// hacia Cloudflare R2 (TGP_STORAGE) y registra la ficha en evidencia_visual (D1 tgp-bento-graph).

import type { APIRoute } from 'astro';
import {
  getRuntimeEnv,
  isEstudioAuthorized,
  R2_PUBLIC_BASE,
  slugifyTitulo,
} from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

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

    const res = await db
      .prepare(
        'SELECT id, r2_key, url_publica, origen, fuente_original_url, licencia, atribucion, ancho_px, alto_px, alt_text, caption_editorial, creado_en FROM evidencia_visual ORDER BY creado_en DESC LIMIT 40'
      )
      .all();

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
    if (!db || !bucket) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Bindings BENTO_DB o TGP_STORAGE no disponibles.' }),
        { status: 500, headers: JSON_HEADERS }
      );
    }

    const contentType = request.headers.get('content-type') || '';
    let buffer: ArrayBuffer;
    let mimeType = 'image/webp';
    let ext = 'webp';
    let origen = 'local';
    let fuenteOriginalUrl = '';
    let licencia = 'Archivo TGP';
    let atribucion = 'The Great Puzzle Project';
    let altText = 'Evidencia visual TGP';
    let captionEditorial = '';
    let anchoPx: number | null = null;
    let altoPx: number | null = null;
    let piezaId = '';
    let setAsHero = false;
    let baseName = 'evidencia';

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file') as File | null;
      if (!file) {
        return new Response(JSON.stringify({ ok: false, error: 'Falta el archivo de imagen.' }), {
          status: 400,
          headers: JSON_HEADERS,
        });
      }
      buffer = await file.arrayBuffer();
      mimeType = file.type || 'image/webp';
      ext = mimeType.includes('png') ? 'png' : mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'webp';
      baseName = slugifyTitulo(file.name.replace(/\.[^.]+$/, '') || 'evidencia');
      origen = String(form.get('origen') || 'local');
      altText = String(form.get('alt_text') || baseName).trim();
      captionEditorial = String(form.get('caption_editorial') || '').trim();
      licencia = String(form.get('licencia') || 'Archivo TGP').trim();
      atribucion = String(form.get('atribucion') || 'The Great Puzzle Project').trim();
      anchoPx = Number(form.get('ancho_px')) || null;
      altoPx = Number(form.get('alto_px')) || null;
      piezaId = String(form.get('pieza_id') || '').trim();
      setAsHero = String(form.get('set_as_hero') || 'true') === 'true';
    } else {
      // Ingesta remota (Wikimedia Commons / URL externa -> espejo seguro en R2)
      const body = await request.json().catch(() => ({}));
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

      buffer = await imgRes.arrayBuffer();
      mimeType = imgRes.headers.get('content-type') || 'image/jpeg';
      ext = mimeType.includes('webp') ? 'webp' : mimeType.includes('png') ? 'png' : 'jpg';
      origen = String(body.origen || 'wikimedia');
      fuenteOriginalUrl = String(body.fuente_original_url || sourceUrl);
      licencia = String(body.licencia || 'CC BY-SA / Public Domain');
      atribucion = String(body.atribucion || 'Wikimedia Commons');
      altText = String(body.alt_text || body.title || 'Imagen patrimonial').trim();
      captionEditorial = String(body.caption_editorial || altText).trim();
      anchoPx = Number(body.ancho_px) || null;
      altoPx = Number(body.alto_px) || null;
      piezaId = String(body.pieza_id || '').trim();
      setAsHero = body.set_as_hero !== false;
      baseName = slugifyTitulo(altText).slice(0, 40);
    }

    const stamp = Date.now().toString(36);
    const id = `img_${baseName.slice(0, 24)}_${stamp}`;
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

    await db
      .prepare(
        `INSERT INTO evidencia_visual (
          id, r2_key, url_publica, origen, fuente_original_url,
          licencia, atribucion, ancho_px, alto_px, alt_text, caption_editorial
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        captionEditorial || null
      )
      .run();

    let updatedPiece: any = null;
    if (piezaId && setAsHero) {
      await attachHeroToPiece(db, piezaId, id, urlPublica, captionEditorial || altText);
      updatedPiece = await db
        .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
        .bind(piezaId)
        .first();
    }

    return new Response(
      JSON.stringify({
        ok: true,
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
        },
        piece: updatedPiece,
      }),
      { status: 201, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};
