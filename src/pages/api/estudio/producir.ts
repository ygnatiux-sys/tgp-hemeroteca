// src/pages/api/estudio/producir.ts
// Proxy seguro del botón CTA "Crear / Producir" hacia Cloud Run (tgp-mind POST /api/estudio/producir)
// Envía únicamente { pieza_id, canales, force } — 0 claves expuestas al navegador.

import type { APIRoute } from 'astro';
import { getRuntimeEnv, isEstudioAuthorized } from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const DEFAULT_CLOUD_RUN_URL = 'https://tgp-mind-uzhmxe53dq-uc.a.run.app';

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  try {
    if (!isEstudioAuthorized(request, cookies)) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const body = await request.json().catch(() => ({}));
    const piezaId = String(body.pieza_id || '').trim();
    const canales = Array.isArray(body.canales) ? body.canales : [];
    const force = body.force === true;

    if (!piezaId) {
      return new Response(JSON.stringify({ ok: false, error: 'Falta pieza_id.' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    const env = getRuntimeEnv(locals);
    const cloudRunBase = String(env.TGP_MIND_URL || DEFAULT_CLOUD_RUN_URL).replace(/\/$/, '');
    const apiKey = String(env.TGP_MIND_API_KEY || '2771').trim();

    const upstream = await fetch(`${cloudRunBase}/api/estudio/producir`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({ pieza_id: piezaId, canales, force }),
    });

    const data: any = await upstream.json().catch(() => ({
      ok: false,
      error: `Cloud Run respondió HTTP ${upstream.status}`,
    }));

    // Refrescar pieza actualizada desde D1 para devolver el estado fresco al IDE
    let piece: any = null;
    if (env.BENTO_DB && data?.ok) {
      piece = await env.BENTO_DB
        .prepare('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1')
        .bind(piezaId)
        .first()
        .catch(() => null);
    }

    return new Response(JSON.stringify({ ...data, piece }), {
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
