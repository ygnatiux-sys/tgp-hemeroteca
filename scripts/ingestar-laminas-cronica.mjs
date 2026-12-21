/**
 * scripts/ingestar-laminas-cronica.mjs
 * Busca imágenes reales en Wikimedia Commons, las convierte a WebP optimizado (<=1200px) con sharp,
 * las sube a Cloudflare R2 (`tgp-storage`) y registra sus créditos en `media_assets` (D1 `tgp-bento-graph`).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import sharp from "sharp";

const USER_AGENT = "TGP-Hemeroteca-Media/1.0 (https://thegreatpuzzleproject.com; contact@thegreatpuzzleproject.com)";
const R2_BUCKET = "tgp-storage";
const R2_PUBLIC_BASE = "https://storage.thegreatpuzzleproject.com";
const D1_NAME = "tgp-bento-graph";

const BATCH = [
  {
    id: "media-cronica-isis-01-templo",
    query: "Temple of Isis Pompeii",
    r2Key: "vault-media/cronicas/isis-pompeya/01-templo.webp",
    title: "Templo de Isis en Pompeya (Regio VIII)",
    thesisId: "piloto-cronica-2027",
  },
  {
    id: "media-cronica-isis-02-sistro",
    query: "Sistrum bronze",
    r2Key: "vault-media/cronicas/isis-pompeya/02-sistro.webp",
    title: "Sistro ritual de bronce (culto de Isis)",
    thesisId: "piloto-cronica-2027",
  },
  {
    id: "media-cronica-isis-03-fresco",
    query: "Isis fresco Pompeii",
    r2Key: "vault-media/cronicas/isis-pompeya/03-fresco.webp",
    title: "Fresco ritual del culto de Isis en Pompeya",
    thesisId: "piloto-cronica-2027",
  },
];

function stripHtml(html) {
  return String(html || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function sqlStr(v) {
  if (v === null || v === undefined) return "NULL";
  return `'${String(v).replace(/'/g, "''")}'`;
}

async function searchCommonsPhoto(query) {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(query + " filetype:bitmap")}&gsrlimit=8` +
    `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1400&format=json`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`Commons HTTP ${res.status}`);
  const data = await res.json();
  const pages = Object.values(data?.query?.pages || {});

  for (const p of pages) {
    const ii = p?.imageinfo?.[0];
    if (!ii) continue;
    const mime = String(ii.mime || "").toLowerCase();
    if (!mime.startsWith("image/") || mime.includes("svg") || mime.includes("tiff")) continue;
    if ((ii.width || 0) < 600) continue;
    const ext = ii.extmetadata || {};
    return {
      sourceUrl: ii.thumburl || ii.url,
      pageTitle: p.title,
      author: stripHtml(ext.Artist?.value).slice(0, 140) || "Wikimedia Commons",
      license: stripHtml(ext.LicenseShortName?.value).slice(0, 80) || "Public domain / CC",
    };
  }
  throw new Error(`No se encontró foto bitmap válida en Commons para: ${query}`);
}

async function main() {
  const results = [];
  const sqlStmts = [];

  for (const item of BATCH) {
    console.log(`\nBuscando en Wikimedia Commons: "${item.query}"...`);
    const photo = await searchCommonsPhoto(item.query);
    console.log(`  -> Encontrado: ${photo.pageTitle} (${photo.license})`);

    const imgRes = await fetch(photo.sourceUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "image/webp,image/jpeg,image/png,image/*;q=0.8" },
      redirect: "follow",
    });
    if (!imgRes.ok) throw new Error(`HTTP ${imgRes.status} descargando ${photo.sourceUrl}`);
    const rawBuf = Buffer.from(await imgRes.arrayBuffer());

    const webpBuf = await sharp(rawBuf)
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    const meta = await sharp(webpBuf).metadata();

    const tmpFile = path.join(os.tmpdir(), `tgp-cronica-${Date.now()}-${Math.random().toString(36).slice(2)}.webp`);
    fs.writeFileSync(tmpFile, webpBuf);
    try {
      execSync(
        `npx wrangler r2 object put "${R2_BUCKET}/${item.r2Key}" --remote --file "${tmpFile}" --content-type "image/webp" --cache-control "public, max-age=31536000, immutable"`,
        { stdio: ["ignore", "pipe", "pipe"] }
      );
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }

    const r2Url = `${R2_PUBLIC_BASE}/${item.r2Key}`;
    console.log(`  -> Subido a R2: ${r2Url} (${Math.round(webpBuf.byteLength / 1024)} KB · ${meta.width}x${meta.height})`);

    sqlStmts.push(
      `INSERT INTO media_assets (id, r2_url, r2_key, source_url, title, author, license, thesis_id, width, height, size_bytes)
       VALUES (${sqlStr(item.id)}, ${sqlStr(r2Url)}, ${sqlStr(item.r2Key)}, ${sqlStr(photo.sourceUrl)}, ${sqlStr(item.title)}, ${sqlStr(photo.author)}, ${sqlStr(photo.license)}, ${sqlStr(item.thesisId)}, ${meta.width || 0}, ${meta.height || 0}, ${webpBuf.byteLength})
       ON CONFLICT(id) DO UPDATE SET
         r2_url = excluded.r2_url,
         r2_key = excluded.r2_key,
         source_url = excluded.source_url,
         author = excluded.author,
         license = excluded.license,
         width = excluded.width,
         height = excluded.height,
         size_bytes = excluded.size_bytes;`
    );

    results.push({ id: item.id, r2Url, r2Key: item.r2Key, author: photo.author, license: photo.license, kb: Math.round(webpBuf.byteLength / 1024) });
  }

  const tmpSql = path.join(os.tmpdir(), `tgp-media-assets-${Date.now()}.sql`);
  fs.writeFileSync(tmpSql, sqlStmts.join("\n") + "\n", "utf8");
  try {
    console.log(`\nRegistrando ${sqlStmts.length} láminas en media_assets (${D1_NAME})...`);
    execSync(`npx wrangler d1 execute ${D1_NAME} --remote --yes --file "${tmpSql}"`, { stdio: "inherit" });
  } finally {
    if (fs.existsSync(tmpSql)) fs.unlinkSync(tmpSql);
  }

  console.log("\nRESUMEN LÁMINAS R2 + D1:");
  console.table(results);
}

main().catch((err) => {
  console.error("Error ingestar-laminas-cronica:", err);
  process.exit(1);
});
