// src/pages/api/estudio/wiki.ts
// Herramienta @wiki: buscador patrimonial Wikimedia Commons a 1600px ($0 tokens de IA)
// Incluye traducción automática vía Wikidata y filtros de calidad curatorial.

import type { APIRoute } from 'astro';
import { isEstudioAuthorized } from '../../../lib/estudio-core';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const WIKI_UA =
  'TGP-Estudio-Studio/2.0 (https://thegreatpuzzleproject.com; contact@thegreatpuzzleproject.com)';
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXCLUDE_TITLE_RE =
  /\b(flag|bandera|coat of arms|escudo|locator|location map|blank map|icon|icono|logo|symbol|diagram|seal of|floor plan|svg|pdf|djvu|tiff?|universitesi|university|ferry|cruise|yacht|vessel|hotel|restaurant|cafe|metro station|airport|parking|graffiti|selfie)\b/i;

const MODERN_NOISE_RE =
  /\b(ferry|ship|boat|vessel|university|universitesi|campus|faculty|hotel|hostel|restaurant|cafe|bistro|shopping|mall|airport|highway|traffic|bus stop|subway|football|soccer|concert|festival|wedding|selfie)\b/i;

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

export const GET: APIRoute = async ({ request, cookies }) => {
  try {
    if (!isEstudioAuthorized(request, cookies)) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const url = new URL(request.url);
    const query = (url.searchParams.get('q') || '').trim();
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '24'), 1), 40);
    if (!query) {
      return new Response(JSON.stringify({ ok: true, query: '', searchTermEnglish: '', items: [] }), {
        status: 200,
        headers: JSON_HEADERS,
      });
    }

    // Traducción semántica liviana vía Wikidata ($0 tokens)
    let searchTermEnglish = query;
    try {
      const wdRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=es&format=json&limit=1`,
        { headers: { 'User-Agent': WIKI_UA } }
      );
      if (wdRes.ok) {
        const wdData: any = await wdRes.json();
        const qid = wdData?.search?.[0]?.id;
        if (qid) {
          const entRes = await fetch(
            `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=labels&languages=en&format=json`,
            { headers: { 'User-Agent': WIKI_UA } }
          );
          if (entRes.ok) {
            const entData: any = await entRes.json();
            const enLabel = entData?.entities?.[qid]?.labels?.en?.value;
            if (enLabel) searchTermEnglish = String(enLabel);
          }
        }
      }
    } catch {}

    const isMapQuery = /\b(piri reis|map|mapa|portolan|atlas|chart|cartograf)\b/i.test(
      `${query} ${searchTermEnglish}`
    );
    const mapExclusion = isMapQuery ? '-intitle:"blank map" -intitle:"locator map"' : '-intitle:map';
    const cirrus = `${searchTermEnglish} filetype:bitmap fileres:>800 ${mapExclusion} -intitle:svg -intitle:flag`;
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      generator: 'search',
      gsrnamespace: '6',
      gsrsearch: cirrus,
      gsrlimit: '50',
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|size|mime',
      iiurlwidth: '1600',
    });

    const wikiRes = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: { 'User-Agent': WIKI_UA, 'Api-User-Agent': WIKI_UA },
    });

    if (!wikiRes.ok) {
      return new Response(
        JSON.stringify({ ok: false, error: `Wikimedia HTTP ${wikiRes.status}`, items: [] }),
        { status: 502, headers: JSON_HEADERS }
      );
    }

    const wikiJson: any = await wikiRes.json();
    const pages = Object.values(wikiJson?.query?.pages || {}) as any[];
    const items: any[] = [];

    const queryTokens = Array.from(
      new Set(
        `${query} ${searchTermEnglish}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 3)
      )
    );

    for (const page of pages) {
      const info = page?.imageinfo?.[0];
      if (!info) continue;
      const rawTitle = String(page.title || '');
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
      const cleanTitle = rawTitle
        .replace(/^File:/i, '')
        .replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/[_-]+/g, ' ')
        .trim();

      const haystack = `${cleanTitle} ${description}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      // Excluir ruido moderno (barcos, universidades, hoteles, etc.) salvo que el usuario lo pida
      if (MODERN_NOISE_RE.test(haystack) && !MODERN_NOISE_RE.test(query.toLowerCase())) {
        continue;
      }

      const thumbUrl = String(info.thumburl || info.url || '');
      const ratio = width / Math.max(1, height);
      const isCC0 = /\b(cc0|public domain|pd|pdm)\b/i.test(license);
      const isLandscape = ratio >= 1.15;

      let score = 40;
      const titleNorm = cleanTitle
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const titleHits = queryTokens.filter((t) => titleNorm.includes(t)).length;
      const bodyHits = queryTokens.filter((t) => haystack.includes(t)).length;
      score += titleHits * 18 + bodyHits * 7;

      if (width >= 1600) score += 16;
      if (ratio >= 1.25 && ratio <= 2.35) score += 14;
      if (description.length > 35) score += 8;
      if (isCC0) score += 6;

      // Modo Hero (limit <= 3): priorizar formato panorámico de alta resolución
      if (limit <= 3 && (!isLandscape || width < 1200)) {
        score -= 25;
      }

      items.push({
        title: cleanTitle,
        url: thumbUrl,
        thumbUrl,
        originalUrl: String(info.url || thumbUrl),
        descriptionUrl: String(info.descriptionurl || ''),
        author,
        license,
        isCC0,
        isLandscape,
        description,
        width,
        height,
        score,
      });
    }

    items.sort((a, b) => b.score - a.score);

    return new Response(
      JSON.stringify({
        ok: true,
        query,
        searchTermEnglish,
        englishQuery: searchTermEnglish,
        totalFound: items.length,
        items: items.slice(0, limit).map(({ score: _s, ...rest }) => rest),
      }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || String(err), items: [] }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
};
