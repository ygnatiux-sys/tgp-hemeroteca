/**
 * scripts/backfill-gnosticismo-soma-r2.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Backfill visual de los 25 nodos de `gnosticismo` (`node-colab-*`) en D1.
 *
 * Política estricta en 3 niveles por nodo (cero pérdida, descarga obligatoria a R2):
 *   1) PRIORIDAD 1: Imagen oficial P18 de Wikidata (usando su `wikidata_qid` exacto)
 *      con metadatos de autor y licencia desde Wikimedia Commons.
 *   2) PRIORIDAD 2: Retrato/grabado real con atribución libre vía `somaSearch()`
 *      (SOMA WIKI ENGINE v1.2 Golden Edition) con filtro anti-homonimia.
 *   3) PRIORIDAD 3 (Fallback): Imagen temática patrimonial real (códices de Nag Hammadi,
 *      sitios o manuscritos) vía `somaSearch()`.
 *
 * Optimiza cada imagen a WebP (<=800px) con sharp y la sube a Cloudflare R2
 * (`tgp-storage/bento-graph/nodes/<node_id>.webp`), generando SQL idempotente.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { somaSearch, type SomaAsset } from '../src/core/soma-engine';

dotenv.config();

const UA = 'TGP-Hemeroteca/1.2 (https://thegreatpuzzleproject.com; editorial@thegreatpuzzleproject.com)';
const R2_BUCKET = process.env.R2_BUCKET_NAME || 'tgp-storage';
const R2_PUBLIC = 'https://storage.thegreatpuzzleproject.com';

const s3 = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
});

interface GnosticTarget {
  id: string;
  label: string;
  qid: string;
  portraitQueries: string[];
  requiredTokens: string[];
  fallbackQueries: string[];
  thematicLabel: string;
}

const TARGETS: GnosticTarget[] = [
  { id: 'node-colab-filon-de-alejandria', label: 'Filón de Alejandría', qid: 'Q189597', portraitQueries: ['Philo of Alexandria'], requiredTokens: ['philo'], fallbackQueries: ['Library of Alexandria engraving'], thematicLabel: 'Alejandría helenística' },
  { id: 'node-colab-simon-el-mago', label: 'Simón el Mago', qid: 'Q294795', portraitQueries: ['Simon Magus'], requiredTokens: ['simon', 'magus'], fallbackQueries: ['Simon Magus fresco'], thematicLabel: 'Iconografía de Simón el Mago' },
  { id: 'node-colab-menandro-gnostico', label: 'Menandro', qid: 'Q10328616', portraitQueries: ['Menander Gnostic', 'Menander magician'], requiredTokens: ['menander'], fallbackQueries: ['Ancient Antioch mosaic', 'Antioch Syria ruins'], thematicLabel: 'Antioquía romana' },
  { id: 'node-colab-cerinto', label: 'Cerinto', qid: 'Q447428', portraitQueries: ['Cerinthus'], requiredTokens: ['cerinthus'], fallbackQueries: ['Ephesus ruins Turkey'], thematicLabel: 'Éfeso (Asia Menor)' },
  { id: 'node-colab-basilides', label: 'Basílides', qid: 'Q345277', portraitQueries: ['Basilides'], requiredTokens: ['basilides'], fallbackQueries: ['Abraxas gem', 'Abrasax'], thematicLabel: 'Gema de Abraxas (Basílides)' },
  { id: 'node-colab-carpocrates', label: 'Carpócrates', qid: 'Q441448', portraitQueries: ['Carpocrates'], requiredTokens: ['carpocrates'], fallbackQueries: ['Roman Alexandria catacomb', 'Alexandria Serapeum'], thematicLabel: 'Alejandría romana' },
  { id: 'node-colab-marcion-de-sinope', label: 'Marción de Sinope', qid: 'Q201346', portraitQueries: ['Marcion of Sinope', 'Marcion'], requiredTokens: ['marcion'], fallbackQueries: ['Sinope ancient', 'Early Christian manuscript Greek'], thematicLabel: 'Manuscrito bíblico griego temprano / Sinope' },
  { id: 'node-colab-valentin', label: 'Valentín', qid: 'Q309864', portraitQueries: ['Valentinus Gnostic'], requiredTokens: ['valentinus'], fallbackQueries: ['Nag Hammadi codices', 'Gospel of Truth Nag Hammadi'], thematicLabel: 'Códices de Nag Hammadi' },
  { id: 'node-colab-ptolomeo-gnostico', label: 'Ptolomeo', qid: 'Q430051', portraitQueries: ['Ptolemy Gnostic'], requiredTokens: ['ptolemy'], fallbackQueries: ['Epiphanius Panarion manuscript', 'Coptic manuscript'], thematicLabel: 'Manuscrito copto / patrístico' },
  { id: 'node-colab-heracleon', label: 'Heracleón', qid: 'Q946929', portraitQueries: ['Heracleon'], requiredTokens: ['heracleon'], fallbackQueries: ['Papyrus 66 Gospel of John', 'Papyrus John'], thematicLabel: 'Papiro antiguo del Evangelio de Juan' },
  { id: 'node-colab-numenio-de-apamea', label: 'Numenio de Apamea', qid: 'Q707344', portraitQueries: ['Numenius of Apamea'], requiredTokens: ['numenius'], fallbackQueries: ['Apamea Syria colonnade'], thematicLabel: 'Columnata de Apamea (Siria)' },
  { id: 'node-colab-bardaisan-de-edesa', label: 'Bardaisán de Edesa', qid: 'Q354342', portraitQueries: ['Bardaisan'], requiredTokens: ['bardaisan'], fallbackQueries: ['Syriac manuscript', 'Sanliurfa Edessa'], thematicLabel: 'Manuscrito siríaco / Edesa' },
  { id: 'node-colab-ireneo-de-lyon', label: 'Ireneo de Lyon', qid: 'Q182123', portraitQueries: ['Irenaeus of Lyon', 'Irenaeus'], requiredTokens: ['irenaeus'], fallbackQueries: ['Adversus Haereses'], thematicLabel: 'Ireneo de Lyon / Adversus Haereses' },
  { id: 'node-colab-clemente-de-alejandria', label: 'Clemente de Alejandría', qid: 'Q188883', portraitQueries: ['Clement of Alexandria'], requiredTokens: ['clement'], fallbackQueries: ['Stromata Clement'], thematicLabel: 'Clemente de Alejandría' },
  { id: 'node-colab-hipolito-de-roma', label: 'Hipólito de Roma', qid: 'Q207113', portraitQueries: ['Hippolytus of Rome'], requiredTokens: ['hippolytus'], fallbackQueries: ['Statue of Hippolytus Rome'], thematicLabel: 'Estatua de Hipólito de Roma' },
  { id: 'node-colab-plotino', label: 'Plotino', qid: 'Q134189', portraitQueries: ['Plotinus'], requiredTokens: ['plotinus'], fallbackQueries: ['Enneads Plotinus'], thematicLabel: 'Plotino / Enéadas' },
  { id: 'node-colab-mani', label: 'Mani', qid: 'Q203922', portraitQueries: ['Mani prophet', 'Manichaeism Mani'], requiredTokens: ['mani'], fallbackQueries: ['Manichaean manuscript'], thematicLabel: 'Manuscrito maniqueo' },
  { id: 'node-colab-porfirio-de-tiro', label: 'Porfirio de Tiro', qid: 'Q203445', portraitQueries: ['Porphyry philosopher'], requiredTokens: ['porphyry'], fallbackQueries: ['Tyre ancient ruins Lebanon'], thematicLabel: 'Tiro / tradición neoplatónica' },
  { id: 'node-colab-jamblico-de-calcis', label: 'Jámblico de Calcis', qid: 'Q310916', portraitQueries: ['Iamblichus'], requiredTokens: ['iamblichus'], fallbackQueries: ['De Mysteriis Iamblichus', 'Apamea Syria'], thematicLabel: 'Jámblico / Siria neoplatónica' },
  { id: 'node-colab-epifanio-de-salamina', label: 'Epifanio de Salamina', qid: 'Q313922', portraitQueries: ['Epiphanius of Salamis'], requiredTokens: ['epiphanius'], fallbackQueries: ['Salamis Cyprus ruins'], thematicLabel: 'Salamina (Chipre)' },
  { id: 'node-colab-bogomilo', label: 'Pop Bogomilo', qid: 'Q762468', portraitQueries: ['Bogomil priest', 'Pop Bogomil'], requiredTokens: ['bogomil'], fallbackQueries: ['Stecak medieval tombstone', 'Preslav Bulgaria'], thematicLabel: 'Estelas bogomilas / Preslav' },
  { id: 'node-colab-jakob-bohme', label: 'Jakob Böhme', qid: 'Q77017', portraitQueries: ['Jakob Böhme', 'Jacob Boehme'], requiredTokens: ['böhme'], fallbackQueries: ['Jakob Boehme engraving'], thematicLabel: 'Jakob Böhme' },
  { id: 'node-colab-carl-gustav-jung', label: 'Carl Gustav Jung', qid: 'Q41532', portraitQueries: ['Carl Jung portrait', 'Carl Gustav Jung'], requiredTokens: ['jung'], fallbackQueries: ['Nag Hammadi codex'], thematicLabel: 'Carl Gustav Jung' },
  { id: 'node-colab-hans-jonas', label: 'Hans Jonas', qid: 'Q57255', portraitQueries: ['Hans Jonas'], requiredTokens: ['jonas'], fallbackQueries: ['Gnosis manuscript'], thematicLabel: 'Hans Jonas / filosofía de la gnosis' },
  { id: 'node-colab-ioan-petru-culianu', label: 'Ioan Petru Culianu', qid: 'Q602192', portraitQueries: ['Ioan Petru Culianu'], requiredTokens: ['culianu'], fallbackQueries: ['Nag Hammadi Library'], thematicLabel: 'Biblioteca de Nag Hammadi' },
];

function stripHtml(raw = ''): string {
  return String(raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

interface MediaMatch {
  url: string;
  fallbackUrl?: string;
  title: string;
  author: string;
  license: string;
  recordUrl: string;
  kind: 'wikidata_p18' | 'retrato_soma' | 'tematica_fallback';
}

async function fetchWikidataP18(qid: string): Promise<MediaMatch | null> {
  try {
    const wdUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json`;
    const wdRes = await fetch(wdUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!wdRes.ok) return null;
    const wdData: any = await wdRes.json();
    const p18 = wdData?.entities?.[qid]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (!p18 || typeof p18 !== 'string') return null;
    if (/\.(svg|pdf|djvu|tif|tiff)$/i.test(p18)) return null;

    const fileTitle = `File:${p18}`;
    const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileTitle)}&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=800&format=json`;
    const infoRes = await fetch(infoUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!infoRes.ok) return null;
    const infoData: any = await infoRes.json();
    const pages = infoData?.query?.pages || {};
    const page: any = Object.values(pages)[0];
    const ii = page?.imageinfo?.[0];
    if (!ii) return null;

    const ext = ii.extmetadata || {};
    const author = stripHtml(ext.Artist?.value) || 'Wikimedia Commons';
    const license = stripHtml(ext.LicenseShortName?.value) || 'CC / Public Domain';
    return {
      url: ii.thumburl || ii.url,
      fallbackUrl: ii.url,
      title: p18.replace(/\.[a-z0-9]{3,4}$/i, '').replace(/_/g, ' '),
      author,
      license,
      recordUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(fileTitle)}`,
      kind: 'wikidata_p18',
    };
  } catch {
    return null;
  }
}

async function downloadAndUploadWebP(match: MediaMatch, nodeId: string): Promise<{ r2Key: string; r2Url: string; bytes: number }> {
  let res = await fetch(match.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok && match.fallbackUrl && match.fallbackUrl !== match.url) {
    res = await fetch(match.fallbackUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const webpBuf = await sharp(buf)
    .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  const r2Key = `bento-graph/nodes/${nodeId}.webp`;
  await s3.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: r2Key,
      Body: webpBuf,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return { r2Key, r2Url: `${R2_PUBLIC}/${r2Key}`, bytes: webpBuf.length };
}

function sqlEsc(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

async function main() {
  const now = new Date().toISOString();
  const usedUrls = new Set<string>();
  const sqlLines: string[] = [
    '-- scripts/migrations/d1-gnosticismo-media-backfill.sql',
    `-- Generado automáticamente el ${now} (Wikidata P18 + SOMA WIKI ENGINE v1.2 Golden Edition)`,
    '-- Descarga obligatoria a R2 en formato WebP <= 800px.',
    '',
  ];

  const stats = { wikidata_p18: 0, retrato_soma: 0, tematica_fallback: 0, fail: 0 };

  for (const t of TARGETS) {
    process.stdout.write(`🔎 [${t.id}] `);
    let match: MediaMatch | null = await fetchWikidataP18(t.qid);

    if (!match) {
      for (const pq of t.portraitQueries) {
        try {
          const res = await somaSearch(pq, { orientation: 'any', minWidth: 350, minHeight: 350, cdnThumbWidth: 800, limit: 8, overfetchPool: 20, userAgent: UA });
          const hit = res.curatedBatch.find((a: SomaAsset) => {
            if (usedUrls.has(a.rawUrl)) return false;
            const hay = norm(`${a.title} ${a.description}`);
            return t.requiredTokens.every((tok) => hay.includes(norm(tok)));
          });
          if (hit) {
            match = { url: hit.cdnUrl, fallbackUrl: hit.rawUrl, title: hit.title, author: hit.author, license: hit.license.shortName, recordUrl: hit.recordUrl, kind: 'retrato_soma' };
            break;
          }
        } catch { /* ignore */ }
      }
    }

    if (!match) {
      for (const fq of t.fallbackQueries) {
        try {
          const res = await somaSearch(fq, { orientation: 'any', minWidth: 600, minHeight: 400, cdnThumbWidth: 800, limit: 8, overfetchPool: 20, userAgent: UA });
          const hit = res.curatedBatch.find((a: SomaAsset) => !usedUrls.has(a.rawUrl));
          if (hit) {
            match = { url: hit.cdnUrl, fallbackUrl: hit.rawUrl, title: hit.title, author: hit.author, license: hit.license.shortName, recordUrl: hit.recordUrl, kind: 'tematica_fallback' };
            break;
          }
        } catch { /* ignore */ }
      }
    }

    if (!match) {
      console.log(`❌ sin resultado`);
      stats.fail++;
      continue;
    }

    usedUrls.add(match.fallbackUrl || match.url);
    try {
      const { r2Key, r2Url, bytes } = await downloadAndUploadWebP(match, t.id);
      stats[match.kind]++;
      console.log(`✅ ${match.kind} → ${match.title} (${(bytes / 1024).toFixed(1)} KB)`);

      const patchJson = JSON.stringify({
        image_kind: match.kind,
        image_engine: match.kind === 'wikidata_p18' ? 'wikidata-p18+commons' : 'soma-wiki-v1.2-golden',
        image_title: match.title,
        image_record_url: match.recordUrl,
        source_image_url: match.url,
        r2_thumb_url: r2Url,
        thematic_subject: match.kind === 'tematica_fallback' ? t.thematicLabel : null,
        media_backfilled_at: now,
      });

      sqlLines.push(
        `UPDATE bento_nodes SET primary_image_url = ${sqlEsc(r2Url)}, images_array_json = ${sqlEsc(JSON.stringify([r2Url]))}, r2_thumb_key = ${sqlEsc(r2Key)}, img_autor = ${sqlEsc(match.author)}, img_licencia = ${sqlEsc(match.license)}, actualizado_en = ${sqlEsc(now)}, enriched_data = json_patch(COALESCE(enriched_data, '{}'), ${sqlEsc(patchJson)}), enriched_at = ${sqlEsc(now)} WHERE id = ${sqlEsc(t.id)};`
      );
    } catch (err: any) {
      console.log(`❌ R2 error (${match.title}): ${err.message}`);
      stats.fail++;
    }
  }

  const outPath = path.resolve('scripts/migrations/d1-gnosticismo-media-backfill.sql');
  fs.writeFileSync(outPath, sqlLines.join('\n') + '\n', 'utf8');
  console.log(`\n📄 Migración generada: ${outPath}`);
  console.log(`📊 Resumen: wikidata_p18=${stats.wikidata_p18}, retrato_soma=${stats.retrato_soma}, tematica_fallback=${stats.tematica_fallback}, fail=${stats.fail}`);
}

main().catch((err) => {
  console.error('❌ Error fatal:', err);
  process.exit(1);
});
