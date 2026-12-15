// src/pages/api/estudio/media.ts
// Proxy same-origin liviano hacia Cloudflare R2 (TGP_STORAGE) para OpenSeadragon / Canvas
// Elimina por completo errores de CORS tanto en dominio de producción como en URLs preview (*.workers.dev).

import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../lib/estudio-core';

export const prerender = false;

export const GET: APIRoute = async ({ request, locals }) => {
  try {
    const url = new URL(request.url);
    const rawKey = (url.searchParams.get('key') || '').trim().replace(/^\/+/, '');
    if (!rawKey || rawKey.includes('..')) {
      return new Response('Missing or invalid key', { status: 400 });
    }

    const env = getRuntimeEnv(locals);
    const bucket = env.TGP_STORAGE;
    if (!bucket) {
      return new Response('R2 binding TGP_STORAGE unavailable', { status: 500 });
    }

    const obj = await bucket.get(rawKey);
    if (!obj) {
      return new Response('Not found in R2', { status: 404 });
    }

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    if (!headers.get('Content-Type')) {
      headers.set(
        'Content-Type',
        rawKey.endsWith('.webp') ? 'image/webp' : rawKey.endsWith('.png') ? 'image/png' : 'image/jpeg'
      );
    }
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cache-Control', 'public, max-age=86400');

    return new Response(obj.body, { status: 200, headers });
  } catch (err: any) {
    return new Response(err?.message || 'R2 proxy error', { status: 500 });
  }
};
