// src/pages/api/estudio/empaquetar.ts
// Proxy seguro para despachar el paquete .zip generado en el navegador con fflate
// hacia Cloud Run (tgp-mind POST /api/estudio/empaquetar) para compilar EPUB o PDF.

import type { APIRoute } from 'astro';
import { getRuntimeEnv, isEstudioAuthorized } from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const DEFAULT_CLOUD_RUN_URL = 'https://tgp-mind-713934653057.us-central1.run.app';

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  try {
    if (!isEstudioAuthorized(request, cookies)) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const form = await request.formData();
    const zipFile = form.get('package') as File | null;
    const piezaId = String(form.get('pieza_id') || '').trim();
    const formato = String(form.get('formato') || 'epub').toLowerCase() === 'pdf' ? 'pdf' : 'epub';

    if (!zipFile) {
      return new Response(JSON.stringify({ ok: false, error: 'Falta el archivo package (.zip).' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    const env = getRuntimeEnv(locals);
    const cloudRunBase = String(env.TGP_MIND_URL || DEFAULT_CLOUD_RUN_URL).replace(/\/$/, '');
    const apiKey = String(env.TGP_MIND_API_KEY || '2771').trim();

    const outbound = new FormData();
    outbound.append('package', zipFile, zipFile.name || `relato_${piezaId || 'tgp'}.zip`);
    outbound.append('pieza_id', piezaId);
    outbound.append('formato', formato);

    const upstream = await fetch(`${cloudRunBase}/api/estudio/empaquetar`, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'x-tgp-master-key': apiKey,
      },
      body: outbound,
    });

    const data: any = await upstream.json().catch(() => ({
      ok: false,
      error: `Cloud Run respondió HTTP ${upstream.status}`,
    }));

    // Si Cloud Run generó el EPUB/PDF y tenemos D1 + piezaId, registramos el entregable en estado_canales_json
    let updatedPiece: any = null;
    if (env.BENTO_DB && data?.ok && piezaId) {
      try {
        const piece = await env.BENTO_DB
          .prepare('SELECT estado_canales_json FROM piezas_maestras WHERE id = ? LIMIT 1')
          .bind(piezaId)
          .first();
        if (piece) {
          let canales: any = {};
          try {
            canales = JSON.parse(piece.estado_canales_json || '{}');
          } catch {}
          const key = formato === 'pdf' ? 'entregablePdf' : 'entregableEpub';
          canales[key] = {
            estado: 'publicado',
            fecha: new Date().toISOString(),
            url: data.url || null,
            r2Key: data.r2Key || null,
            bytes: data.bytes || null,
            laminas: data.laminas || null,
          };
          await env.BENTO_DB
            .prepare(
              'UPDATE piezas_maestras SET estado_canales_json = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?'
            )
            .bind(JSON.stringify(canales, null, 2), piezaId)
            .run();
          updatedPiece = await env.BENTO_DB
            .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
            .bind(piezaId)
            .first();
        }
      } catch {}
    }

    return new Response(JSON.stringify({ ...data, piece: updatedPiece }), {
      status: upstream.ok ? 200 : upstream.status,
      headers: JSON_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err) }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};
