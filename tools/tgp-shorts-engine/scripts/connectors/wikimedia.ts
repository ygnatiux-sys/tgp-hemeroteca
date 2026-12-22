/**
 * tools/tgp-shorts-engine/scripts/connectors/wikimedia.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Descarga imágenes en alta resolución desde Wikimedia Commons API con User-Agent
 * institucional TGP y registra autor, URL de origen y licencia en credits.json.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';

const TGP_USER_AGENT = 'TheGreatPuzzleProject-ShortsEngine/1.0 (https://thegreatpuzzleproject.com; contacto@thegreatpuzzleproject.com)';

export interface WikimediaCredit {
  sceneId: string;
  title: string;
  sourceUrl: string;
  imageUrl: string;
  author: string;
  license: string;
  localFile: string;
}

function stripHtml(raw: string): string {
  return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function fetchWikimediaScenePhoto(params: {
  sceneId: string;
  query: string;
  exactUrl?: string;
  fallbackAuthor?: string;
  fallbackLicense?: string;
  cacheDir: string;
}): Promise<WikimediaCredit> {
  const { sceneId, query, exactUrl, fallbackAuthor, fallbackLicense, cacheDir } = params;

  let imageUrl = exactUrl || '';
  let pageTitle = query;
  let sourceUrl = exactUrl || 'https://commons.wikimedia.org/';
  let author = fallbackAuthor || 'Wikimedia Commons';
  let license = fallbackLicense || 'CC BY-SA';

  if (!imageUrl) {
    const queryVariants = [
      `${query} filetype:bitmap`,
      query,
      query.replace(/\b(museum|peru|photo|ancient)\b/gi, '').replace(/\s+/g, ' ').trim(),
      query.split(/\s+/).slice(0, 2).join(' '),
      query.split(/\s+/)[0],
    ].filter((q, idx, arr) => q.length >= 3 && arr.indexOf(q) === idx);

    let candidate: any = null;
    for (const q of queryVariants) {
      const apiUrl = new URL('https://commons.wikimedia.org/w/api.php');
      apiUrl.searchParams.set('action', 'query');
      apiUrl.searchParams.set('generator', 'search');
      apiUrl.searchParams.set('gsrnamespace', '6'); // File:
      apiUrl.searchParams.set('gsrsearch', q);
      apiUrl.searchParams.set('gsrlimit', '10');
      apiUrl.searchParams.set('prop', 'imageinfo');
      apiUrl.searchParams.set('iiprop', 'url|size|mime|extmetadata');
      apiUrl.searchParams.set('iiurlwidth', '1600');
      apiUrl.searchParams.set('format', 'json');

      const res = await fetch(apiUrl.toString(), {
        headers: { 'User-Agent': TGP_USER_AGENT },
      });
      if (!res.ok) continue;

      const data = (await res.json()) as any;
      const pages = Object.values(data?.query?.pages || {}) as any[];
      candidate = pages
        .filter((p) => {
          const info = p.imageinfo?.[0];
          const mime = String(info?.mime || '');
          return info?.url && /^image\/(jpeg|png|webp)$/i.test(mime);
        })
        .sort((a, b) => (b.imageinfo[0].width || 0) - (a.imageinfo[0].width || 0))[0];

      if (candidate) break;
    }

    if (!candidate) {
      throw new Error(`[Wikimedia] Sin resultados de imagen para "${query}"`);
    }

    const info = candidate.imageinfo[0];
    const meta = info.extmetadata || {};
    imageUrl = info.thumburl || info.url;
    pageTitle = String(candidate.title || query);
    sourceUrl = info.descriptionurl || sourceUrl;
    author = stripHtml(meta.Artist?.value || '') || author;
    license = stripHtml(meta.LicenseShortName?.value || '') || license;
  }

  const extMatch = imageUrl.match(/\.(jpe?g|png|webp)(?:\?|$)/i);
  const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  const localFileName = `${sceneId}.${ext}`;
  const outPath = path.join(cacheDir, localFileName);

  const imgRes = await fetch(imageUrl, {
    headers: { 'User-Agent': TGP_USER_AGENT },
  });
  if (!imgRes.ok) {
    throw new Error(`[Wikimedia] Falló descarga de ${imageUrl} (HTTP ${imgRes.status})`);
  }

  const buf = Buffer.from(await imgRes.arrayBuffer());
  fs.writeFileSync(outPath, buf);

  return {
    sceneId,
    title: pageTitle,
    sourceUrl,
    imageUrl,
    author: author.slice(0, 120),
    license: license.slice(0, 60),
    localFile: localFileName,
  };
}
