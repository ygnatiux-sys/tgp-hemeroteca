/**
 * src/lib/agenda/auth.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Autenticación y acceso a R2 privado (`AGENDA_R2` -> `tgp-agenda-private`)
 * para el módulo Agenda TGP.
 *
 * - Rutas de UI/lectura/edición (`/agenda`, `/api/agenda/{items,search,calendar,md}`):
 *   Cloudflare Zero Trust Access (`isEstudioAuthorized`) o `X-Agenda-Token`.
 * - Rutas de automatización (`POST /api/agenda/ingest`, `POST /api/agenda/sweep`):
 *   exclusivamente `X-Agenda-Token` (con bypass / Service Token en CF Access).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { getRuntimeEnv, isEstudioAuthorized } from '../estudio-core';

export interface AgendaR2Object {
  key: string;
  text(): Promise<string>;
}

export interface AgendaR2BucketLike {
  get(key: string): Promise<AgendaR2Object | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<any>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number }): Promise<{ objects: Array<{ key: string }> }>;
}

export function getAgendaEnv(locals: any): Record<string, any> {
  return getRuntimeEnv(locals);
}

export function isAgendaTokenAuthorized(request: Request, env: Record<string, any>): boolean {
  const expected = String(env.AGENDA_INGEST_TOKEN || '').trim();
  const provided = String(request.headers.get('x-agenda-token') || '').trim();
  if (!expected) {
    // En desarrollo local sin token configurado, permitir solo loopback explícito
    const host = new URL(request.url).hostname;
    return (host === '127.0.0.1' || host === 'localhost') && provided.length > 0;
  }
  if (!provided || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

export function isAgendaUiAuthorized(
  request: Request,
  cookies: any,
  env: Record<string, any>
): boolean {
  if (isAgendaTokenAuthorized(request, env)) return true;
  return isEstudioAuthorized(request, cookies);
}

/**
 * Obtiene el binding privado `AGENDA_R2` (`tgp-agenda-private`).
 * Nunca cae a `TGP_STORAGE` (bucket público).
 */
export function getAgendaR2Bucket(locals: any): AgendaR2BucketLike | null {
  const env = getRuntimeEnv(locals);
  if (env?.AGENDA_R2) {
    return env.AGENDA_R2 as AgendaR2BucketLike;
  }
  return null;
}

export function getAgendaCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('origin') || '';
  const allowOrigin =
    origin === 'https://gemini.google.com' || origin.startsWith('chrome-extension://')
      ? origin
      : 'https://gemini.google.com';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Agenda-Token, CF-Access-Client-Id, CF-Access-Client-Secret',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };
}
