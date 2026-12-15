// src/pages/api/estudio/drive.ts
// Proxy seguro de @drive hacia Cloud Run (tgp-mind /api/drive/files y /api/drive/read/:fileId)
// Permite buscar y leer Google Docs, Google Sheets, CSV y Markdown sin exponer credenciales OAuth.

import type { APIRoute } from 'astro';
import { getRuntimeEnv, isEstudioAuthorized } from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const DEFAULT_CLOUD_RUN_URL = 'https://tgp-mind-uzhmxe53dq-uc.a.run.app';

export const GET: APIRoute = async ({ request, locals, cookies }) => {
  try {
    if (!isEstudioAuthorized(request, cookies)) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const env = getRuntimeEnv(locals);
    const cloudRunBase = String(env.TGP_MIND_URL || DEFAULT_CLOUD_RUN_URL).replace(/\/$/, '');
    const url = new URL(request.url);
    const fileId = (url.searchParams.get('fileId') || '').trim();
    const mimeType = (url.searchParams.get('mimeType') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();

    const target = fileId
      ? `${cloudRunBase}/api/drive/read/${encodeURIComponent(fileId)}?mimeType=${encodeURIComponent(mimeType)}`
      : `${cloudRunBase}/api/drive/files?q=${encodeURIComponent(q)}`;

    const masterKey = String(env.TGP_MIND_API_KEY || '2771').trim();
    const upstream = await fetch(target, {
      headers: {
        'x-tgp-master-key': masterKey,
        Authorization: `Bearer ${masterKey}`,
      },
    });
    const data: any = await upstream.json().catch(() => ({
      ok: false,
      error: `Cloud Run Drive respondió HTTP ${upstream.status}`,
    }));

    return new Response(JSON.stringify(data), {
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
