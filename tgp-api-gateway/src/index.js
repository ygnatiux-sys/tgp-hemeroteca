// tgp-api-gateway/src/index.js
// Puerta de datos estructurados de The Great Puzzle Project (api.thegreatpuzzleproject.com/v1/*)
// - Lectura humana (thegreatpuzzleproject.com, alternative.*, grafo.*, storage.*): SIEMPRE GRATIS, fuera de este Worker.
// - Datos estructurados para agentes/bots (/v1/grafo/*, /v1/lexico/*, /v1/export/*): preparados para Cloudflare Monetization Gateway (x402 / PAYMENT-CONTEXT JWT).

let jwksCache = { keys: null, fetchedAt: 0 };
const JWKS_TTL_MS = 10 * 60 * 1000;

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, PAYMENT-SIGNATURE, PAYMENT-CONTEXT',
      ...extraHeaders
    }
  });
}

function base64UrlToUint8Array(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getCloudflareJwks(jwksUrl) {
  const now = Date.now();
  if (jwksCache.keys && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(jwksUrl, { cf: { cacheTtl: 600 } });
  if (!res.ok) throw new Error(`No se pudo obtener JWKS (${res.status})`);
  const data = await res.json();
  jwksCache = { keys: data.keys || [], fetchedAt: now };
  return jwksCache.keys;
}

/**
 * Valida criptográficamente el JWT inyectado por Cloudflare Monetization Gateway en `PAYMENT-CONTEXT`.
 */
async function verifyPaymentContextJwt(token, jwksUrl) {
  if (!token || typeof token !== 'string') return { valid: false, reason: 'missing_header' };
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, reason: 'malformed_jwt' };

  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1])));

    if (payload.exp && Date.now() / 1000 > payload.exp) {
      return { valid: false, reason: 'expired' };
    }

    const keys = await getCloudflareJwks(jwksUrl);
    const jwk = keys.find((k) => !header.kid || k.kid === header.kid) || keys[0];
    if (!jwk) return { valid: false, reason: 'jwk_not_found' };

    const alg =
      header.alg === 'ES256'
        ? { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }
        : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

    const cryptoKey = await crypto.subtle.importKey('jwk', jwk, alg, false, ['verify']);
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = base64UrlToUint8Array(parts[2]);

    const ok = await crypto.subtle.verify(alg, cryptoKey, sig, data);
    return ok ? { valid: true, payload } : { valid: false, reason: 'invalid_signature' };
  } catch (err) {
    return { valid: false, reason: String(err?.message || err) };
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, PAYMENT-SIGNATURE, PAYMENT-CONTEXT'
        }
      });
    }

    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Solo lectura (GET) permitida en api.thegreatpuzzleproject.com' }, 405);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const monetizationEnabled = env.MONETIZATION_ENABLED === 'true';

    // 1. CARRIL SIEMPRE GRATIS: Salud, Raíz y Catálogo legible por máquinas
    if (path === '/' || path === '/v1/health' || path === '/v1/catalog') {
      return jsonResponse({
        service: 'tgp-api-gateway',
        project: 'The Great Puzzle Project',
        version: 'v1',
        monetization_mode: monetizationEnabled ? 'enforced_x402' : 'simulation_free_waitlist',
        policy: {
          human_reading_sites: [
            'https://thegreatpuzzleproject.com (Hemeroteca - Siempre GRATIS)',
            'https://alternative.thegreatpuzzleproject.com (Historia Alternativa - Siempre GRATIS)',
            'https://grafo.thegreatpuzzleproject.com (Vista visual Grafo - Siempre GRATIS)',
            'https://storage.thegreatpuzzleproject.com (Imágenes R2 - Siempre GRATIS)'
          ],
          metered_agent_endpoints: [
            'GET /v1/grafo/nodos?q=&limit=50',
            'GET /v1/grafo/conexiones?nodeId=&onlyRuptures=false&limit=100',
            'GET /v1/lexico/buscar?q=&macroarea=&limit=25',
            'GET /v1/export/grafo'
          ]
        }
      });
    }

    // 2. VERIFICACIÓN DE PAGO x402 (CLOUDFLARE MONETIZATION GATEWAY) PARA RUTAS /v1/*
    const extraHeaders = {
      'X-TGP-Monetization-Mode': monetizationEnabled ? 'enforced' : 'simulation'
    };

    if (!monetizationEnabled) {
      console.log(`[SIMULACIÓN x402] Ruta futura monetizable: ${url.hostname}${path}${url.search}`);
    } else {
      const paymentJwt = request.headers.get('PAYMENT-CONTEXT');
      const check = await verifyPaymentContextJwt(
        paymentJwt,
        env.PAYMENT_JWKS_URL || 'https://monetization.cloudflare.com/.well-known/jwks.json'
      );
      if (!check.valid) {
        return jsonResponse(
          {
            error: 'Payment Required',
            protocol: 'x402 / Cloudflare Monetization Gateway',
            detail: `Comprobante PAYMENT-CONTEXT inválido o ausente (${check.reason}).`,
            free_human_sites: 'https://thegreatpuzzleproject.com'
          },
          402,
          extraHeaders
        );
      }
    }

    // 3. RUTAS DE DATOS ESTRUCTURADOS (/v1/*) — SOLO LECTURA
    try {
      // A. Grafo Ontológico: Nodos
      if (path === '/v1/grafo/nodos') {
        const q = (url.searchParams.get('q') || '').trim();
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '50') || 50, 1), 200);
        let stmt;
        if (q) {
          const like = `%${q}%`;
          stmt = env.BENTO_DB.prepare(
            `SELECT id, label, type, epoch, year_start, year_end, region, city_name, wikidata_qid, summary, primary_image_url
             FROM bento_nodes
             WHERE label LIKE ? OR summary LIKE ? OR epoch LIKE ? OR city_name LIKE ?
             ORDER BY label ASC LIMIT ?`
          ).bind(like, like, like, like, limit);
        } else {
          stmt = env.BENTO_DB.prepare(
            `SELECT id, label, type, epoch, year_start, year_end, region, city_name, wikidata_qid, summary, primary_image_url
             FROM bento_nodes
             ORDER BY label ASC LIMIT ?`
          ).bind(limit);
        }
        const { results } = await stmt.all();
        return jsonResponse({ count: results.length, query: q || null, nodes: results }, 200, extraHeaders);
      }

      // B. Grafo Ontológico: Conexiones (con filtro de rupturas DESMONTA_A)
      if (path === '/v1/grafo/conexiones') {
        const nodeId = (url.searchParams.get('nodeId') || '').trim();
        const onlyRuptures = url.searchParams.get('onlyRuptures') === 'true';
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '100') || 100, 1), 300);

        const clauses = [];
        const binds = [];
        if (nodeId) {
          clauses.push('(source_id = ? OR target_id = ?)');
          binds.push(nodeId, nodeId);
        }
        if (onlyRuptures) {
          clauses.push(
            "(UPPER(relation_type) LIKE '%DESMONTA%' OR UPPER(category) LIKE '%TENSION%' OR UPPER(relation_label) LIKE '%REFUTA%')"
          );
        }
        const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
        binds.push(limit);

        const { results } = await env.BENTO_DB.prepare(
          `SELECT id, source_id, target_id, relation_type, category, relation_label, weight, book_or_source_title, evidence_note, layer, evidence_count
           FROM bento_edges ${where}
           ORDER BY weight DESC LIMIT ?`
        )
          .bind(...binds)
          .all();

        return jsonResponse(
          { count: results.length, nodeId: nodeId || null, onlyRuptures, edges: results },
          200,
          extraHeaders
        );
      }

      // C. Diccionario Panlingua (tgp-panlingua)
      if (path === '/v1/lexico/buscar') {
        const q = (url.searchParams.get('q') || '').trim();
        const macroarea = (url.searchParams.get('macroarea') || '').trim();
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '25') || 25, 1), 100);

        if (!q) {
          return jsonResponse(
            { error: 'Parámetro ?q= requerido (ej. ?q=water o ?q=sun)' },
            400,
            extraHeaders
          );
        }

        const like = `%${q}%`;
        let stmt;
        if (macroarea) {
          stmt = env.PANLINGUA_DB.prepare(
            `SELECT Language, Glottocode, Macroarea, Latitude, Longitude, Concept, Tribal_Word
             FROM lexico_periferico
             WHERE (Concept LIKE ? OR Tribal_Word LIKE ? OR Language LIKE ?) AND Macroarea = ?
             LIMIT ?`
          ).bind(like, like, like, macroarea, limit);
        } else {
          stmt = env.PANLINGUA_DB.prepare(
            `SELECT Language, Glottocode, Macroarea, Latitude, Longitude, Concept, Tribal_Word
             FROM lexico_periferico
             WHERE Concept LIKE ? OR Tribal_Word LIKE ? OR Language LIKE ?
             LIMIT ?`
          ).bind(like, like, like, limit);
        }
        const { results } = await stmt.all();
        return jsonResponse({ count: results.length, query: q, results }, 200, extraHeaders);
      }

      // D. Exportación completa del Grafo estructurado para agentes
      if (path === '/v1/export/grafo') {
        const [nodesRes, edgesRes] = await Promise.all([
          env.BENTO_DB.prepare(
            `SELECT id, label, type, epoch, year_start, year_end, region, city_name, wikidata_qid, summary FROM bento_nodes`
          ).all(),
          env.BENTO_DB.prepare(
            `SELECT id, source_id, target_id, relation_type, category, relation_label, weight, book_or_source_title, evidence_note, layer FROM bento_edges`
          ).all()
        ]);
        return jsonResponse(
          {
            '@context': 'https://schema.org',
            '@type': 'Dataset',
            name: 'The Great Puzzle Project — Ontological History Graph',
            creator: 'Xavier Benítez',
            exported_at: new Date().toISOString(),
            stats: {
              nodes: nodesRes.results.length,
              edges: edgesRes.results.length
            },
            nodes: nodesRes.results,
            edges: edgesRes.results
          },
          200,
          extraHeaders
        );
      }

      return jsonResponse(
        { error: 'Ruta no encontrada en api.thegreatpuzzleproject.com', catalog: '/v1/catalog' },
        404,
        extraHeaders
      );
    } catch (err) {
      return jsonResponse({ error: 'Error consultando base D1', detail: String(err?.message || err) }, 500);
    }
  }
};
