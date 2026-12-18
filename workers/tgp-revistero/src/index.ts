/**
 * workers/tgp-revistero/src/index.ts
 * Taller Visual Aislado — TGP Imprenta & Revistero (revistero.thegreatpuzzleproject.com)
 *
 * Regla de peso Cloudflare ($0/mes):
 * - Este Worker mantiene < 12 KiB de lógica servidor:
 *   1. Búsqueda pre-escalada 1600px en Wikimedia Commons (con traducción vía Wikidata, $0 tokens)
 *   2. Proxy CORS con allowlist estricta SOLO para `upload.wikimedia.org`
 *   3. Subida binaria .webp a R2 (`tgp-storage/vault-media/revistero/`) + registro en D1 `media_assets` (IF NOT EXISTS)
 *   4. Lectura liviana de `media_assets`, `thesis_notebooks`, `bento_reports` y `thesis_compiled_chapters`
 * - Three.js, curvas Bézier, PageFlip 3D, Soma-Wiki (.docx) y `<canvas>.toBlob('image/webp', 0.82)`
 *   corren 100 % en el navegador desde `public/`. Cero referencias a Cloud Run.
 */

export interface Env {
  ASSETS: Fetcher;
  BENTO_DB: D1Database;
  TGP_STORAGE: R2Bucket;
}

const WIKI_UA =
  'TGP-Revistero-Studio/2.0 (https://thegreatpuzzleproject.com; contact@thegreatpuzzleproject.com)';
const R2_PUBLIC_BASE = 'https://storage.thegreatpuzzleproject.com';
const ALLOWED_PROXY_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXCLUDE_TITLE_RE =
  /\b(flag|bandera|coat of arms|escudo|locator|location map|blank map|icon|icono|logo|symbol|diagram|seal of|floor plan|svg|pdf|djvu|tiff?)\b/i;

function secHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
}

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: secHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    }),
  });
}

function stripHtml(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(raw: string): string {
  return (
    String(raw || 'lamina-tgp')
      .replace(/^File:/i, '')
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || 'lamina-tgp'
  );
}

/**
 * Valida la tabla dedicada `media_assets` con CREATE TABLE IF NOT EXISTS
 * (reutilizando la tabla ya creada en tgp-bento-graph, sin tocar jamás node_grounding_corpus).
 */
async function ensureMediaAssetsTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        r2_url TEXT NOT NULL,
        r2_key TEXT NOT NULL,
        source_url TEXT,
        title TEXT NOT NULL,
        author TEXT,
        license TEXT,
        thesis_id TEXT,
        width INTEGER,
        height INTEGER,
        size_bytes INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', {
        status: 200,
        headers: secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }),
      });
    }

    if (path.startsWith('/api/')) {
      try {
        // 1. GET /api/health
        if (path === '/api/health') {
          await ensureMediaAssetsTable(env.BENTO_DB);
          const cnt = await env.BENTO_DB.prepare(`SELECT COUNT(*) AS cnt FROM media_assets`).first<{
            cnt: number;
          }>();
          return jsonRes({
            ok: true,
            service: 'tgp-revistero',
            media_assets_count: Number(cnt?.cnt ?? 0),
          });
        }

        // 2. GET /api/wiki-search?q=...&limit=40 (iiurlwidth=1600 obligatorio antes de <canvas>)
        if (path === '/api/wiki-search' && request.method === 'GET') {
          const query = (url.searchParams.get('q') || '').trim();
          const limit = Math.min(Number(url.searchParams.get('limit') || '40'), 40);
          if (!query) return jsonRes({ ok: true, query: '', searchTermEnglish: '', images: [] });

          let searchTermEnglish = query;
          try {
            const wdRes = await fetch(
              `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=es&format=json&limit=1`,
              { headers: { 'User-Agent': WIKI_UA } }
            );
            if (wdRes.ok) {
              const wdData = (await wdRes.json()) as any;
              const qid = wdData?.search?.[0]?.id;
              if (qid) {
                const entRes = await fetch(
                  `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=labels&languages=en&format=json`,
                  { headers: { 'User-Agent': WIKI_UA } }
                );
                if (entRes.ok) {
                  const entData = (await entRes.json()) as any;
                  const enLabel = entData?.entities?.[qid]?.labels?.en?.value;
                  if (enLabel) searchTermEnglish = String(enLabel);
                }
              }
            }
          } catch {}

          const runCommonsSearch = async (gsrsearch: string) => {
            const params = new URLSearchParams({
              action: 'query',
              format: 'json',
              generator: 'search',
              gsrnamespace: '6',
              gsrsearch,
              gsrlimit: '50',
              prop: 'imageinfo',
              iiprop: 'url|size|mime|extmetadata',
              iiurlwidth: '1600',
            });
            const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
              headers: { 'User-Agent': WIKI_UA, 'Api-User-Agent': WIKI_UA },
            });
            if (!res.ok) return { ok: false as const, status: res.status, pages: [] as any[] };
            const json = (await res.json()) as any;
            return {
              ok: true as const,
              status: 200,
              pages: Object.values(json?.query?.pages || {}) as any[],
            };
          };

          const cirrus = `${searchTermEnglish} filetype:bitmap fileres:>900 -intitle:map -intitle:svg -intitle:flag`;
          let searchRes = await runCommonsSearch(cirrus);
          // Fallback automático si el filtro estricto fileres:>900 devuelve 0 resultados
          if (!searchRes.ok || searchRes.pages.length === 0) {
            searchRes = await runCommonsSearch(`${searchTermEnglish} filetype:bitmap`);
          }
          if (!searchRes.ok || searchRes.pages.length === 0) {
            searchRes = await runCommonsSearch(searchTermEnglish);
          }
          if (!searchRes.ok) {
            return jsonRes({ ok: false, error: `Wikimedia HTTP ${searchRes.status}`, images: [] }, 502);
          }

          const pages = searchRes.pages;
          const candidates: any[] = [];

          for (const page of pages) {
            const info = page?.imageinfo?.[0];
            if (!info) continue;
            const rawTitle = String(page.title || '');
            const cleanTitle = rawTitle
              .replace(/^File:/i, '')
              .replace(/\.[a-z0-9]{2,5}$/i, '')
              .replace(/[_-]+/g, ' ')
              .trim();
            const mime = String(info.mime || '').toLowerCase();
            if (!ALLOWED_MIMES.has(mime)) continue;
            if (EXCLUDE_TITLE_RE.test(rawTitle)) continue;

            const width = Number(info.width || 0);
            const height = Number(info.height || 0);
            if (width < 600 || height < 400) continue;

            const ext = info.extmetadata || {};
            const license = stripHtml(ext.LicenseShortName?.value) || 'CC BY-SA';
            const author = stripHtml(ext.Artist?.value) || 'Wikimedia Commons';
            const description = stripHtml(ext.ImageDescription?.value) || '';
            const isCC0 = /\b(cc0|public domain|pd|pdm)\b/i.test(license);
            // thumburl viene pre-escalada a 1600px por iiurlwidth=1600
            const url1600 = String(info.thumburl || info.url || '');
            const ratio = width / Math.max(1, height);

            let score = 50;
            if (width >= 2200) score += 20;
            else if (width >= 1600) score += 14;
            if (ratio >= 1.28 && ratio <= 2.35) score += 14;
            if (description.length > 35) score += 8;
            if (isCC0) score += 5;

            candidates.push({
              id: `wiki-${page.pageid}`,
              title: rawTitle,
              cleanTitle,
              url: String(info.url || ''),
              exportUrl: url1600,
              thumbUrl: url1600,
              descriptionUrl: String(info.descriptionurl || ''),
              width,
              height,
              aspectRatio: Number(ratio.toFixed(3)),
              isLandscape: ratio >= 1.28,
              license,
              isCC0,
              author,
              description,
              score,
            });
          }

          candidates.sort((a, b) => b.score - a.score);
          return jsonRes({
            ok: true,
            query,
            searchTermEnglish,
            images: candidates.slice(0, limit),
          });
        }

        // 3. GET /api/media-proxy?url=... (Allowlist estricta SOLO upload.wikimedia.org)
        if (path === '/api/media-proxy' && request.method === 'GET') {
          const targetRaw = (url.searchParams.get('url') || '').trim();
          if (!targetRaw) return jsonRes({ ok: false, error: 'Parámetro url requerido.' }, 400);

          let targetUrl: URL;
          try {
            targetUrl = new URL(targetRaw);
          } catch {
            return jsonRes({ ok: false, error: 'URL inválida.' }, 400);
          }

          if (
            targetUrl.protocol !== 'https:' ||
            !ALLOWED_PROXY_HOSTS.has(targetUrl.hostname.toLowerCase())
          ) {
            return jsonRes(
              {
                ok: false,
                error: `Host bloqueado por allowlist (${targetUrl.hostname}). Solo se permite upload.wikimedia.org.`,
              },
              403
            );
          }

          const upstream = await fetch(targetUrl.toString(), {
            headers: {
              'User-Agent': WIKI_UA,
              Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8',
            },
          });

          if (!upstream.ok) {
            return jsonRes(
              { ok: false, error: `Wikimedia devolvió HTTP ${upstream.status}` },
              502
            );
          }

          const ct = upstream.headers.get('Content-Type') || 'image/jpeg';
          if (!ct.startsWith('image/')) {
            return jsonRes({ ok: false, error: 'El recurso remoto no es una imagen.' }, 415);
          }

          return new Response(upstream.body, {
            status: 200,
            headers: secHeaders({
              'Content-Type': ct,
              'Cache-Control': 'public, max-age=86400',
            }),
          });
        }

        // 4. CABLE 3: POST /api/media-upload (Sube .webp a R2 vault-media/revistero/ y registra en media_assets)
        if (path === '/api/media-upload' && request.method === 'POST') {
          await ensureMediaAssetsTable(env.BENTO_DB);

          const ct = request.headers.get('Content-Type') || '';
          if (!ct.includes('multipart/form-data')) {
            return jsonRes({ ok: false, error: 'Se requiere multipart/form-data con campo file.' }, 400);
          }

          const form = await request.formData();
          const file = form.get('file');
          if (!file || typeof file === 'string') {
            return jsonRes({ ok: false, error: 'Archivo .webp faltante.' }, 400);
          }

          const bytes = await (file as File).arrayBuffer();
          if (bytes.byteLength === 0 || bytes.byteLength > 8 * 1024 * 1024) {
            return jsonRes({ ok: false, error: 'Tamaño fuera de rango (máx. 8 MB).' }, 413);
          }

          const title = String(form.get('title') || 'Lámina Curada TGP').trim().slice(0, 200);
          const author = String(form.get('author') || 'Wikimedia Commons').trim().slice(0, 160);
          const license = String(form.get('license') || 'CC BY-SA').trim().slice(0, 100);
          const sourceUrl = String(form.get('source_url') || '').trim().slice(0, 500);
          const thesisId = String(form.get('thesis_id') || '').trim().slice(0, 80) || null;
          const width = Number(form.get('width') || 0) || null;
          const height = Number(form.get('height') || 0) || null;

          const ts = Date.now();
          const rand = Math.random().toString(36).slice(2, 7);
          const slug = slugify(title);
          const assetId = `media-${ts.toString(36)}-${rand}`;
          const r2Key = `vault-media/revistero/${ts}-${slug}.webp`;
          const r2Url = `${R2_PUBLIC_BASE}/${r2Key}`;

          await env.TGP_STORAGE.put(r2Key, bytes, {
            httpMetadata: {
              contentType: 'image/webp',
              cacheControl: 'public, max-age=31536000, immutable',
            },
            customMetadata: {
              title,
              author,
              license,
              source_url: sourceUrl,
            },
          });

          await env.BENTO_DB.prepare(
            `INSERT INTO media_assets (id, r2_url, r2_key, source_url, title, author, license, thesis_id, width, height, size_bytes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
          )
            .bind(
              assetId,
              r2Url,
              r2Key,
              sourceUrl,
              title,
              author,
              license,
              thesisId,
              width,
              height,
              bytes.byteLength
            )
            .run();

          return jsonRes({
            ok: true,
            id: assetId,
            r2_url: r2Url,
            r2_key: r2Key,
            size_bytes: bytes.byteLength,
            title,
            author,
            license,
            thesis_id: thesisId,
            width,
            height,
          });
        }

        // 5. GET /api/media-assets (Lista activos guardados en media_assets + cuadernos de tesinas)
        if (path === '/api/media-assets' && request.method === 'GET') {
          await ensureMediaAssetsTable(env.BENTO_DB);
          const thesisId = (url.searchParams.get('thesis_id') || '').trim();
          const limit = Math.min(Number(url.searchParams.get('limit') || '60'), 120);

          const [assetsRes, nbRes] = await Promise.all([
            thesisId
              ? env.BENTO_DB.prepare(
                  `SELECT * FROM media_assets WHERE thesis_id = ?1 ORDER BY created_at DESC LIMIT ?2`
                )
                  .bind(thesisId, limit)
                  .all()
              : env.BENTO_DB.prepare(
                  `SELECT * FROM media_assets ORDER BY created_at DESC LIMIT ?1`
                )
                  .bind(limit)
                  .all(),
            env.BENTO_DB.prepare(
              `SELECT thesis_id, title FROM thesis_notebooks ORDER BY created_at DESC LIMIT 40`
            ).all(),
          ]);

          return jsonRes({
            ok: true,
            assets: assetsRes.results || [],
            tesinas: nbRes.results || [],
          });
        }

        // 6. GET /api/soma-dossiers (Insumos desde D1 para el exportador Word .docx 100% cliente)
        if (path === '/api/soma-dossiers' && request.method === 'GET') {
          const [repRes, chapRes] = await Promise.all([
            env.BENTO_DB.prepare(
              `SELECT id, title, prompt, report_markdown, created_at FROM bento_reports ORDER BY created_at DESC LIMIT 25`
            )
              .all()
              .catch(() => ({ results: [] })),
            env.BENTO_DB.prepare(
              `SELECT chapter_id, thesis_id, chapter_number, title, compiled_prose_markdown, created_at
               FROM thesis_compiled_chapters ORDER BY created_at DESC LIMIT 25`
            )
              .all()
              .catch(() => ({ results: [] })),
          ]);

          return jsonRes({
            ok: true,
            soma_reports: repRes.results || [],
            compiled_chapters: chapRes.results || [],
          });
        }

        return jsonRes({ ok: false, error: 'Endpoint no encontrado' }, 404);
      } catch (err) {
        return jsonRes(
          { ok: false, error: err instanceof Error ? err.message : String(err) },
          500
        );
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    const headers = new Headers(assetRes.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    return new Response(assetRes.body, {
      status: assetRes.status,
      headers,
    });
  },
} satisfies ExportedHandler<Env>;
