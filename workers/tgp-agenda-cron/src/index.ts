/**
 * workers/tgp-agenda-cron/src/index.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Mini-worker satélite con Cron Trigger diario a las 03:00 AM ART (-03 = 06:00 UTC).
 * Invoca POST /api/agenda/sweep en bucle acotado (máx 10 iteraciones × 2 chats)
 * hasta que `remaining === 0`, evitando timeouts y límites de subrequests.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface Env {
  AGENDA_SWEEP_URL: string;
  AGENDA_INGEST_TOKEN: string;
  MAX_ITERATIONS?: string;
  CF_ACCESS_CLIENT_ID?: string;
  CF_ACCESS_CLIENT_SECRET?: string;
}

async function runSweepLoop(env: Env): Promise<{ iterations: number; totalProcessed: number; remaining: number }> {
  const maxIterations = Math.min(20, Math.max(1, Number(env.MAX_ITERATIONS || 10)));
  const url = String(env.AGENDA_SWEEP_URL || '').trim();
  const token = String(env.AGENDA_INGEST_TOKEN || '').trim();

  if (!url || !token) {
    throw new Error('Faltan AGENDA_SWEEP_URL o AGENDA_INGEST_TOKEN en tgp-agenda-cron.');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Agenda-Token': token,
  };
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    headers['CF-Access-Client-Id'] = env.CF_ACCESS_CLIENT_ID;
    headers['CF-Access-Client-Secret'] = env.CF_ACCESS_CLIENT_SECRET;
  }

  let iterations = 0;
  let totalProcessed = 0;
  let remaining = 0;

  for (let i = 0; i < maxIterations; i++) {
    iterations++;
    const res = await fetch(url, { method: 'POST', headers });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Sweep HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
    const data = (await res.json()) as { processed?: number; remaining?: number };
    const processed = Number(data.processed || 0);
    remaining = Number(data.remaining || 0);
    totalProcessed += processed;

    if (remaining === 0 || processed === 0) {
      break;
    }
  }

  return { iterations, totalProcessed, remaining };
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const summary = await runSweepLoop(env);
    console.log('[tgp-agenda-cron] Barrido nocturno completado:', JSON.stringify(summary));
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, worker: 'tgp-agenda-cron' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (request.method === 'POST' && url.pathname === '/run') {
      const provided = String(request.headers.get('x-agenda-token') || '').trim();
      if (!env.AGENDA_INGEST_TOKEN || provided !== env.AGENDA_INGEST_TOKEN) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const summary = await runSweepLoop(env);
      return new Response(JSON.stringify({ ok: true, ...summary }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};
