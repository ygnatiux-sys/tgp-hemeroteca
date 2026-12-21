/**
 * src/pages/api/agenda/calendar.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * POST /api/agenda/calendar (prerender = false)
 * Integración Google Calendar Opción B (Cuenta de Servicio, sin vencimiento OAuth).
 * Firma el JWT RS256 con Web Crypto API nativa (0 dependencias externas, ideal Workers).
 *
 * Soporta `{ dry_run: true }` para validar credenciales y acceso al calendario
 * antes de crear el primer evento real.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { APIRoute } from 'astro';
import { getAgendaEnv, isAgendaUiAuthorized } from '../../../lib/agenda/auth';
import { resolveTursoConfig, tursoQuery, updateAgendaItemStateAndSyncFts } from '../../../lib/agenda/turso';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('-----'))
    .join('')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getGoogleServiceAccountToken(saJsonRaw: string): Promise<string> {
  const sa = JSON.parse(saJsonRaw);
  const clientEmail = String(sa.client_email || '').trim();
  const privateKeyPem = String(sa.private_key || '').trim();
  if (!clientEmail || !privateKeyPem) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON incompleto (falta client_email o private_key).');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );

  const unsignedJwt = `${header}.${claim}`;
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const jwt = `${unsignedJwt}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as any;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(`Google OAuth2 error (${tokenRes.status}): ${tokenData.error_description || tokenData.error || 'sin token'}`);
  }
  return String(tokenData.access_token);
}

export const POST: APIRoute = async ({ request, locals, cookies }) => {
  const env = getAgendaEnv(locals);
  if (!isAgendaUiAuthorized(request, cookies, env)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const calendarId = String(env.GOOGLE_CALENDAR_ID || '').trim();
  const saJsonRaw = String(env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!calendarId || !saJsonRaw) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Faltan GOOGLE_CALENDAR_ID o GOOGLE_SERVICE_ACCOUNT_JSON en secretos de Cloudflare.',
      }),
      { status: 503, headers: JSON_HEADERS }
    );
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const accessToken = await getGoogleServiceAccountToken(saJsonRaw);

    // Modo validación de credenciales sin crear evento
    if (body?.dry_run === true) {
      const checkRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const calMeta = (await checkRes.json().catch(() => ({}))) as any;
      if (!checkRes.ok) {
        return new Response(
          JSON.stringify({ ok: false, error: calMeta?.error?.message || `HTTP ${checkRes.status}` }),
          { status: checkRes.status, headers: JSON_HEADERS }
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          dry_run: true,
          calendar_summary: calMeta.summary || calendarId,
          timeZone: calMeta.timeZone || 'America/Argentina/Buenos_Aires',
        }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    const itemId = String(body?.item_id || '').trim();
    if (!itemId) {
      return new Response(JSON.stringify({ ok: false, error: 'Falta item_id' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    const turso = resolveTursoConfig(env);
    const rows = await tursoQuery(
      turso,
      `SELECT i.*, c.gemini_url
       FROM agenda_items i
       LEFT JOIN agenda_chats c ON c.chat_id = i.chat_id
       WHERE i.id = ? LIMIT 1`,
      [itemId]
    );
    const item = rows[0];
    if (!item) {
      return new Response(JSON.stringify({ ok: false, error: 'Ítem no encontrado en Agenda' }), {
        status: 404,
        headers: JSON_HEADERS,
      });
    }

    // Por defecto agendar mañana a las 10:00 ART (1 hora) o fecha/hora custom si se envía
    const startIso =
      typeof body.start_iso === 'string' && body.start_iso
        ? body.start_iso
        : (() => {
            const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
            return `${d.toISOString().slice(0, 10)}T10:00:00-03:00`;
          })();
    const endIso =
      typeof body.end_iso === 'string' && body.end_iso
        ? body.end_iso
        : startIso.replace('T10:00:00', 'T11:00:00');

    const eventPayload = {
      summary: `[TGP ${item.ramo_code}] ${item.titulo}`,
      description: [
        item.resumen_ejecutivo,
        '',
        item.detalles_tecnicos ? `Detalles técnicos: ${item.detalles_tecnicos}` : '',
        `Puntaje: ${item.score_total}/10 · Estado: ${item.estado}`,
        `Agenda TGP: https://thegreatpuzzleproject.com/agenda`,
        item.gemini_url ? `Chat original Gemini: ${item.gemini_url}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      start: { dateTime: startIso, timeZone: 'America/Argentina/Buenos_Aires' },
      end: { dateTime: endIso, timeZone: 'America/Argentina/Buenos_Aires' },
    };

    const createRes = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventPayload),
      }
    );

    const created = (await createRes.json().catch(() => ({}))) as any;
    if (!createRes.ok || !created.id) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: created?.error?.message || `Calendar HTTP ${createRes.status}`,
        }),
        { status: createRes.status, headers: JSON_HEADERS }
      );
    }

    await updateAgendaItemStateAndSyncFts(turso, {
      id: itemId,
      calendar_event_id: String(created.id),
    });

    return new Response(
      JSON.stringify({
        ok: true,
        event_id: created.id,
        html_link: created.htmlLink || null,
      }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Error conectando con Google Calendar' }),
      { status: 500, headers: JSON_HEADERS }
    );
  }
};
