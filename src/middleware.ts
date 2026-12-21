import { defineMiddleware } from 'astro:middleware';

/**
 * Bots legítimos de búsqueda, citación con enlace y vistas previas sociales.
 * Tienen prioridad absoluta para no afectar SEO, GEO ni tarjetas compartidas.
 */
const ALLOWED_BOT_RE =
  /(googlebot|bingbot|oai-searchbot|perplexitybot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|slackbot|discordbot)/i;

/**
 * Scrapers comerciales agresivos, cosechadores masivos y clientes HTTP automatizados.
 */
const BLOCKED_SCRAPER_RE =
  /(bytespider|ccbot|diffbot|scrapy|python-requests|python-urllib|aiohttp|curl\/|wget\/|go-http-client|java\/|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|dataforseobot|amazonbot|applebot-extended|meta-externalagent|gptbot|claudebot)/i;

export const onRequest = defineMiddleware(async (context, next) => {
  // En dev local o rutas prerenderizadas no inspeccionar request.headers (evita WARN de Astro y falso 403 por UA vacío)
  if (context.isPrerendered || import.meta.env.DEV) {
    return next();
  }

  const method = context.request.method.toUpperCase();

  // Nunca interferir con webhooks POST (Telegram, Keystatic OAuth, formularios)
  if (method !== 'GET' && method !== 'HEAD') {
    return next();
  }

  const ua = (context.request.headers.get('user-agent') || '').trim();

  // Permitir siempre buscadores legítimos y previews sociales
  if (ALLOWED_BOT_RE.test(ua)) {
    return next();
  }

  // Bloquear User-Agent vacío o scrapers explícitos en rutas SSR/API del Worker
  if (!ua || BLOCKED_SCRAPER_RE.test(ua)) {
    return new Response('Access denied: automated scraping is not permitted.', {
      status: 403,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-TGP-Shield': 'blocked-scraper',
      },
    });
  }

  const response = await next();

  // Anti-indexación estricta sobre rutas privadas /tgp-app/* y subdominio grafo.*
  const url = new URL(context.request.url);
  if (
    url.hostname.startsWith('grafo.') ||
    url.pathname === '/tgp-app' ||
    url.pathname.startsWith('/tgp-app/')
  ) {
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return response;
});
