import fs from 'node:fs';
import path from 'node:path';
import { getCollection } from 'astro:content';
import {
  getPublishableEssays,
  formatCategory,
  formatDate,
  resolveEssayImage,
  sanitizeImageUrl,
  isValidImageSrc,
} from './content-filter';

export interface LatestPostItem {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  sourceCollection: 'hemeroteca' | 'ensayos-cinematicos';
  canonicalPath: string;
  dateIso: string;
  dateFormatted: string;
  timestamp: number;
  image: string;
}

function parseTimestamp(rawDate: unknown, fallbackPath?: string): { iso: string; ts: number } {
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    return { iso: rawDate.toISOString(), ts: rawDate.getTime() };
  }
  if (typeof rawDate === 'string' && rawDate.trim()) {
    const parsed = Date.parse(rawDate.trim());
    if (!Number.isNaN(parsed)) {
      return { iso: new Date(parsed).toISOString(), ts: parsed };
    }
  }
  if (fallbackPath && fs.existsSync(fallbackPath)) {
    try {
      const mtime = fs.statSync(fallbackPath).mtime;
      return { iso: mtime.toISOString(), ts: mtime.getTime() };
    } catch {}
  }
  return { iso: new Date(0).toISOString(), ts: 0 };
}

export async function getLatestPostsChronological(isProd = import.meta.env.PROD): Promise<LatestPostItem[]> {
  const [essaysRaw, cinematicosRaw] = await Promise.all([
    getCollection('ensayos').catch(() => []),
    getCollection('ensayosCinematicos').catch(() => []),
  ]);

  const items: LatestPostItem[] = [];
  const seenPaths = new Set<string>();

  // 1. Colección principal `ensayos` (/hemeroteca/<slug>)
  const publishableEssays = getPublishableEssays(essaysRaw, isProd);
  for (const e of publishableEssays) {
    const data = ((e as any).entry?.data || (e as any).entry || (e as any).data || {}) as any;
    const slug = String((e as any).slug || (e as any).id || '').replace(/\/index$/, '');
    if (!slug) continue;
    const canonicalPath = `/hemeroteca/${slug}`;
    if (seenPaths.has(canonicalPath)) continue;
    seenPaths.add(canonicalPath);

    const { iso, ts } = parseTimestamp(data.date);
    const resolvedImg = resolveEssayImage(e);
    const imgStr =
      typeof resolvedImg === 'string'
        ? resolvedImg
        : resolvedImg && typeof resolvedImg === 'object' && 'src' in resolvedImg
          ? String((resolvedImg as any).src)
          : '/images/favicon.TGP.webp';

    const rawExcerpt = String(data.dek || data.excerpt || '').replace(/[#*_`>\r\n]+/g, ' ').trim();
    items.push({
      slug,
      title: String(data.title || slug),
      excerpt: rawExcerpt.length > 180 ? `${rawExcerpt.slice(0, 177).trimEnd()}…` : rawExcerpt,
      category: formatCategory(data.category || 'Hemeroteca'),
      sourceCollection: 'hemeroteca',
      canonicalPath,
      dateIso: iso,
      dateFormatted: formatDate(iso),
      timestamp: ts,
      image: isValidImageSrc(imgStr) ? imgStr : '/images/favicon.TGP.webp',
    });
  }

  // 2. Colección `ensayosCinematicos` (/ensayos-cinematicos/<slug>)
  for (const item of cinematicosRaw) {
    const slug = item.id.replace(/\/index$/, '');
    const data = item.data as any;
    if (isProd && data.draft === true) continue;

    const canonicalPath = `/hemeroteca/${slug}`;
    if (seenPaths.has(canonicalPath)) continue;
    seenPaths.add(canonicalPath);

    let directCover = data.coverImage || data.image || data.portada || null;
    if (!directCover && Array.isArray(data.gallery) && data.gallery.length > 0) {
      directCover = data.gallery[0];
    }
    let aiImage: string | null = null;
    let aiText = typeof data.generadorTexto === 'string' ? data.generadorTexto : '';
    if (aiText.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(aiText);
        if (parsed?.image && typeof parsed.image === 'string' && isValidImageSrc(parsed.image)) {
          aiImage = parsed.image;
        }
        if (parsed?.text && typeof parsed.text === 'string') {
          aiText = parsed.text;
        }
      } catch {}
    }

    const coverCandidate =
      directCover && typeof directCover === 'object' && 'src' in directCover
        ? String(directCover.src)
        : typeof directCover === 'string'
          ? directCover
          : aiImage || '';

    const fallbackJson = path.join(process.cwd(), 'src', 'content', 'ensayos-cinematicos', slug, 'index.json');
    const { iso, ts } = parseTimestamp(data.date, fallbackJson);
    const rawExcerpt = String(data.dek || data.excerpt || aiText || '')
      .replace(/[#*_`>\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const resolvedCover = sanitizeImageUrl(coverCandidate);
    items.push({
      slug,
      title: String(data.title || slug),
      excerpt: rawExcerpt.length > 180 ? `${rawExcerpt.slice(0, 177).trimEnd()}…` : rawExcerpt,
      category: formatCategory(data.category || 'Ensayo Cinemático'),
      sourceCollection: 'ensayos-cinematicos',
      canonicalPath,
      dateIso: iso,
      dateFormatted: formatDate(iso),
      timestamp: ts,
      image: resolvedCover && isValidImageSrc(resolvedCover) ? resolvedCover : '/images/favicon.TGP.webp',
    });
  }

  // Orden estrictamente cronológico descendente
  items.sort((a, b) => b.timestamp - a.timestamp);
  return items;
}
