/**
 * scripts/backfill-bloque6-soma-r2.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Backfill visual de los 10 nodos de Bloque 6 (9 sin miniatura + reemplazo del
 * falso positivo de Randall Carlson) reutilizando SOMA WIKI ENGINE v1.2 (Golden Edition).
 *
 * Política estricta en 2 fases por nodo:
 *   1) PRIORIDAD 1: Retrato real con atribución libre de la persona en Wikimedia Commons
 *      vía `somaSearch()` con filtro anti-homonimia.
 *   2) PRIORIDAD 2 (Fallback): Solo si no existe retrato real libre, foto temática real
 *      (sitio/artefacto emblemático) vía `somaSearch()`.
 *   3) DESCARGA OBLIGATORIA A R2: optimización a WebP <= 800px y subida a
 *      `tgp-storage/bento-graph/nodes/<node_id>.webp` + SQL de actualización D1.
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

interface BackfillTarget {
  id: string;
  label: string;
  portraitQueries: string[];
  requiredNameTokens: string[];
  excludeRegex?: RegExp;
  fallbackQueries: string[];
  thematicLabel: string;
}

const TARGETS: BackfillTarget[] = [
  {
    id: 'node-christopher-dunn',
    label: 'Christopher Dunn',
    portraitQueries: ['"Christopher Dunn" pyramid', '"Christopher Dunn" Giza'],
    requiredNameTokens: ['christopher', 'dunn'],
    fallbackQueries: ['Great Pyramid Giza', 'Khufu Pyramid'],
    thematicLabel: 'Gran Pirámide de Giza / Ingeniería lítica',
  },
  {
    id: 'node-andrew-collins',
    label: 'Andrew Collins',
    portraitQueries: ['"Andrew Collins" Gobekli', '"Andrew Collins" Cygnus'],
    requiredNameTokens: ['andrew', 'collins'],
    fallbackQueries: ['Göbekli Tepe', 'Gobekli Tepe'],
    thematicLabel: 'Recinto megalítico de Göbekli Tepe',
  },
  {
    id: 'node-freddy-silva',
    label: 'Freddy Silva',
    portraitQueries: ['"Freddy Silva"'],
    requiredNameTokens: ['freddy', 'silva'],
    fallbackQueries: ['Avebury', 'Rosslyn Chapel'],
    thematicLabel: 'Círculo megalítico de Avebury',
  },
  {
    id: 'node-mauro-biglino',
    label: 'Mauro Biglino',
    portraitQueries: ['"Mauro Biglino"', 'Mauro Biglino'],
    requiredNameTokens: ['mauro', 'biglino'],
    fallbackQueries: ['Aleppo Codex', 'Leningrad Codex', 'Dead Sea Scrolls'],
    thematicLabel: 'Códice de Alepo (texto masorético hebreo)',
  },
  {
    id: 'node-richard-cassaro',
    label: 'Richard Cassaro',
    portraitQueries: ['"Richard Cassaro"'],
    requiredNameTokens: ['richard', 'cassaro'],
    fallbackQueries: ['Gate of the Sun Tiwanaku', 'Tiwanaku'],
    thematicLabel: 'Puerta del Sol de Tiahuanaco (motivo tríptico)',
  },
  {
    id: 'node-martin-sweatman',
    label: 'Martin Sweatman',
    portraitQueries: ['"Martin Sweatman"'],
    requiredNameTokens: ['martin', 'sweatman'],
    fallbackQueries: ['Göbekli Tepe vulture', 'Göbekli Tepe pillar', 'Göbekli Tepe'],
    thematicLabel: 'Pilar 43 (Piedra del Buitre) de Göbekli Tepe',
  },
  {
    id: 'node-brien-foerster',
    label: 'Brien Foerster',
    portraitQueries: ['"Brien Foerster"', 'Brien Foerster'],
    requiredNameTokens: ['brien', 'foerster'],
    fallbackQueries: ['Sacsayhuamán', 'Paracas'],
    thematicLabel: 'Puma Punku / Sacsayhuamán / Paracas (Andes)',
  },
  {
    id: 'node-randall-carlson',
    label: 'Randall Carlson',
    portraitQueries: ['"Randall Carlson" Kosmographia', '"Randall Carlson" geology'],
    requiredNameTokens: ['randall', 'carlson'],
    fallbackQueries: ['Dry Falls Washington', 'Channeled Scablands'],
    thematicLabel: 'Channeled Scablands / Dry Falls (inundaciones de Missoula)',
  },
  {
    id: 'node-jimmy-corsetti',
    label: 'Jimmy Corsetti (Bright Insight)',
    portraitQueries: ['"Jimmy Corsetti"', '"Bright Insight"'],
    requiredNameTokens: ['jimmy', 'corsetti'],
    fallbackQueries: ['Richat Structure', 'Guelb er Richat'],
    thematicLabel: 'Estructura de Richat (Ojo del Sahara, Mauritania)',
  },
  {
    id: 'node-ben-van-kerkwyk',
    label: 'Ben van Kerkwyk (UnchartedX)',
    portraitQueries: ['"Ben van Kerkwyk"', '"UnchartedX"'],
    requiredNameTokens: ['kerkwyk'],
    fallbackQueries: ['Naqada vessel', 'Predynastic Egypt', 'Serapeum Saqqara'],
    thematicLabel: 'Vasijas predinásticas / Serapeum de Saqqara (mecanizado lítico)',
  },
];

function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const GLOBAL_HOMONYM_EXCLUDE =
  /\b(air force|space force|usaf|ussf|incirlik|buckley|staff sgt|tech\.? sgt|sergeant|colonel|general|navy|army|marines|pentagon|dvidshub|basketball|nba|football|soccer|baseball|rugby|cricket|hockey|politician|senator|congressman|governor|mayor|bishop|broadcaster|bbc)\b/i;

function isValidPortraitCandidate(asset: SomaAsset, target: BackfillTarget): boolean {
  const haystack = normalizeText(`${asset.title} ${asset.description} ${asset.author} ${asset.recordUrl}`);
  if (GLOBAL_HOMONYM_EXCLUDE.test(haystack)) {
    return false;
  }
  if (target.excludeRegex && target.excludeRegex.test(haystack)) {
    return false;
  }
  return target.requiredNameTokens.every((tok) => haystack.includes(normalizeText(tok)));
}

async function downloadAndUploadWebP(url: string, fallbackUrl: string, nodeId: string): Promise<{ r2Key: string; r2Url: string; bytes: number }> {
  let res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok && fallbackUrl && fallbackUrl !== url) {
    res = await fetch(fallbackUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  }
  if (!res.ok) {
    throw new Error(`Descarga fallida HTTP ${res.status} para ${url}`);
  }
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
  const onlyArg = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1];
  const activeTargets = onlyArg ? TARGETS.filter((t) => t.id === onlyArg) : TARGETS;
  const now = new Date().toISOString();
  const usedUrls = new Set<string>();
  const sqlLines: string[] = onlyArg
    ? []
    : [
        '-- scripts/migrations/d1-bloque6-media-backfill.sql',
        `-- Generado automáticamente el ${now} usando SOMA WIKI ENGINE v1.2 (Golden Edition)`,
        '-- Prioridad 1: Retrato real con atribución. Prioridad 2: Fallback temático real en Wikimedia Commons.',
        '-- Todas las imágenes fueron descargadas, optimizadas a WebP (<=800px) y resguardadas en R2.',
        '',
      ];

  const report: Array<{
    id: string;
    label: string;
    kind: 'retrato_real' | 'tematica_fallback' | 'sin_resultado';
    title: string;
    author: string;
    license: string;
    r2Url: string;
    bytes: number;
  }> = [];

  for (const target of activeTargets) {
    console.log(`\n🔎 [${target.id}] Fase A — Buscando retrato real de "${target.label}" vía Soma Wiki Gold...`);
    let chosen: SomaAsset | null = null;
    let kind: 'retrato_real' | 'tematica_fallback' = 'retrato_real';

    for (const q of target.portraitQueries) {
      try {
        const res = await somaSearch(q, {
          orientation: 'any',
          minWidth: 350,
          minHeight: 350,
          cdnThumbWidth: 800,
          limit: 10,
          overfetchPool: 25,
          userAgent: UA,
          timeoutMs: 12000,
        });
        const match = res.curatedBatch.find(
          (a) => !usedUrls.has(a.rawUrl) && isValidPortraitCandidate(a, target)
        );
        if (match) {
          chosen = match;
          kind = 'retrato_real';
          console.log(`   ✅ Retrato real encontrado: "${match.title}" (${match.author} · ${match.license.shortName})`);
          break;
        }
      } catch (err: any) {
        console.warn(`   ⚠️ Error en búsqueda de retrato "${q}": ${err.message}`);
      }
    }

    if (!chosen) {
      console.log(`   ℹ️ Sin retrato real libre en Wikimedia Commons. Pasando a Fase B (temática: ${target.thematicLabel})...`);
      for (const fq of target.fallbackQueries) {
        try {
          const res = await somaSearch(fq, {
            orientation: 'any',
            minWidth: 700,
            minHeight: 450,
            cdnThumbWidth: 800,
            limit: 8,
            overfetchPool: 25,
            userAgent: UA,
            timeoutMs: 12000,
          });
          const match = res.curatedBatch.find((a) => !usedUrls.has(a.rawUrl));
          if (match) {
            chosen = match;
            kind = 'tematica_fallback';
            console.log(`   🏛️ Fallback temático encontrado: "${match.title}" (${match.author} · ${match.license.shortName})`);
            break;
          }
        } catch (err: any) {
          console.warn(`   ⚠️ Error en búsqueda temática "${fq}": ${err.message}`);
        }
      }
    }

    if (!chosen) {
      console.error(`   ❌ Sin resultados para ${target.id}`);
      report.push({
        id: target.id,
        label: target.label,
        kind: 'sin_resultado',
        title: '',
        author: '',
        license: '',
        r2Url: '',
        bytes: 0,
      });
      continue;
    }

    usedUrls.add(chosen.rawUrl);
    try {
      const { r2Key, r2Url, bytes } = await downloadAndUploadWebP(chosen.cdnUrl, chosen.rawUrl, target.id);
      console.log(`   ☁️ Subido a R2: ${r2Url} (${(bytes / 1024).toFixed(1)} KB)`);

      const patchJson = JSON.stringify({
        image_kind: kind,
        image_engine: 'soma-wiki-v1.2-golden',
        image_title: chosen.title,
        image_record_url: chosen.recordUrl,
        source_image_url: chosen.cdnUrl,
        r2_thumb_url: r2Url,
        thematic_subject: kind === 'tematica_fallback' ? target.thematicLabel : null,
        media_backfilled_at: now,
      });

      sqlLines.push(
        `UPDATE bento_nodes SET primary_image_url = ${sqlEsc(r2Url)}, images_array_json = ${sqlEsc(JSON.stringify([r2Url]))}, r2_thumb_key = ${sqlEsc(r2Key)}, img_autor = ${sqlEsc(chosen.author)}, img_licencia = ${sqlEsc(chosen.license.shortName)}, actualizado_en = ${sqlEsc(now)}, enriched_data = json_patch(COALESCE(enriched_data, '{}'), ${sqlEsc(patchJson)}), enriched_at = ${sqlEsc(now)} WHERE id = ${sqlEsc(target.id)};`
      );

      report.push({
        id: target.id,
        label: target.label,
        kind,
        title: chosen.title,
        author: chosen.author,
        license: chosen.license.shortName,
        r2Url,
        bytes,
      });
    } catch (err: any) {
      console.error(`   ❌ Falló descarga/subida R2 para ${target.id}: ${err.message}`);
    }
  }

  const outPath = path.resolve('scripts/migrations/d1-bloque6-media-backfill.sql');
  if (onlyArg) {
    fs.appendFileSync(outPath, sqlLines.join('\n') + '\n', 'utf8');
  } else {
    fs.writeFileSync(outPath, sqlLines.join('\n') + '\n', 'utf8');
  }
  console.log(`\n📄 Migración ${onlyArg ? 'actualizada' : 'generada'}: ${outPath} (${report.filter((r) => r.kind !== 'sin_resultado').length}/${activeTargets.length} nodos resueltos)`);
  console.log('\n── RESUMEN FINAL ──');
  for (const r of report) {
    console.log(` - ${r.id} | ${r.kind} | ${r.title} | ${r.author} (${r.license}) | ${(r.bytes / 1024).toFixed(1)} KB`);
  }
}

main().catch((err) => {
  console.error('❌ Error fatal en backfill-bloque6-soma-r2:', err);
  process.exit(1);
});
