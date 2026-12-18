// scripts/rescatar-resguardo-d1.mjs
// Rescata los 16 borradores inéditos curados de resguardo_documental (tgp-vault-db)
// hacia src/content/ensayos/<slug>/ (Hemeroteca + /latest-posts), generando portadas
// .webp en R2 con gemini-3.1-flash-image-preview (versión Flash económica) cuando falta imagen.

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

// Cargar .env manualmente sin dependencias externas
const envPath = path.resolve('.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const TARGET_IDS = [
  // Grupo A: 12 con Texto + Imagen R2
  '871c76ce-6655-44bf-a533-eb151ef852d9',
  '56a2cbdd-2d37-4dce-99ba-d57ea20d9a86',
  'a0c52d25-d21e-4322-abfc-005f2b510fab',
  '241a2bd3-df65-4887-a984-8a734b3d3a77',
  '90a5ef5c-668e-481f-9abd-0392a2121fee',
  'a39d96a9-0d8b-487a-9c08-22894ad3e8a0',
  '59a19eb0-7c9c-4416-bc0b-00b6605f96c4',
  'a0e8a1f2-21b4-43e5-999d-8d82b1014201',
  '55f010f3-e7ef-48ab-976c-8ba7f74e6b72',
  '6dea4b77-6e77-4105-a21f-1cbf60013e28',
  '5472d847-b4e6-44b1-a7e1-d0d63eea5950',
  '70d1f6e9-1f73-42d3-ae77-10eb383146d2',
  // Grupo B: 4 inéditos sin imagen (Nano Banana Flash → R2 .webp)
  '5aa05486-9d05-4b98-900c-78f20017ca0e',
  'be0e09d1-b083-4201-b9d8-64cf1f0aa452',
  '4a86fc33-ccdd-4fb8-9f08-c4534407a8ae',
  'a9282282-4d01-448b-b479-650cb949f022',
];

const ENSAYOS_DIR = path.resolve('src/content/ensayos');
const R2_BASE = 'https://storage.thegreatpuzzleproject.com';

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

function extractCleanTitle(tema, body) {
  const generic = /^(ok|flash propone tema|\/hemeroteca.*|analiza esta imagen.*|realiza un informe.*)$/i;
  const h1 = body.match(/^#{1,2}\s+(.+)$/m)?.[1]?.replace(/[*_`]/g, '').trim();
  if (h1 && h1.length >= 6 && h1.length <= 120 && (!tema || generic.test(tema.trim()))) {
    return h1;
  }
  let clean = (tema || h1 || 'Ensayo de Archivo TGP')
    .replace(/^\/hemeroteca\s+flash\s+/i, '')
    .replace(/''/g, '"')
    .trim();
  if (generic.test(clean) && h1) clean = h1;
  if (clean.length > 110) clean = clean.slice(0, 107).trim() + '...';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function extractExcerpt(body) {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('>') && !l.startsWith('---') && !l.startsWith('!['))
    .map((l) => l.replace(/[*_`]/g, ''));
  const first = lines[0] || '';
  return first.length > 180 ? first.slice(0, 177).trim() + '...' : first;
}

function inferCategory(title, destino) {
  const t = title.toLowerCase();
  if (/egip|saqqara|creta|laberinto|tacito|romano|fascinum|montsegur|templario|moais|pascua/.test(t)) return 'arqueologia';
  if (/demeter|borges|assassins|lepra/.test(t)) return 'antropologia';
  return destino === 'social' ? 'cultura' : 'historia';
}

async function generateFlashImageWebp(title, excerpt) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Falta GEMINI_API_KEY en .env');

  const prompt = `Documentary editorial photograph, 35mm film grain, moody museum chiaroscuro lighting, historically grounded material realism about: "${title}". Context: ${excerpt}. No text, no watermarks, no modern fantasy clichés, no glowing neon.`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image-preview:generateContent?key=${apiKey}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['IMAGE'],
      },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini Flash Image HTTP ${res.status}: ${err.slice(0, 220)}`);
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find((p) => p.inlineData?.data);
  if (!imgPart) throw new Error('Gemini Flash Image no devolvió inlineData');

  const rawBuf = Buffer.from(imgPart.inlineData.data, 'base64');
  return sharp(rawBuf)
    .resize({ width: 1400, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

async function uploadToR2(key, buffer) {
  await s3.send(
    new PutObjectCommand({
      Bucket: 'tgp-storage',
      Key: key,
      Body: buffer,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );
  return `${R2_BASE}/${key}`;
}

async function main() {
  const idsSql = TARGET_IDS.map((id) => `'${id}'`).join(',');
  const tmpFile = path.resolve('.resguardo_16_dump.json');
  execSync(
    `npx wrangler d1 execute tgp-vault-db --remote --json --command "SELECT id, origen, destino, tema, texto_generado, imagen_r2_url, fecha_creacion FROM resguardo_documental WHERE id IN (${idsSql})" > "${tmpFile}"`,
    { stdio: 'pipe', shell: 'powershell.exe' }
  );

  const buf = fs.readFileSync(tmpFile);
  const rawTxt = buf[0] === 0xff && buf[1] === 0xfe ? buf.slice(2).toString('utf16le') : buf.toString('utf8').replace(/^\uFEFF/, '');
  fs.unlinkSync(tmpFile);

  const rows = JSON.parse(rawTxt)[0]?.results || [];
  const created = [];

  for (const r of rows) {
    const body = String(r.texto_generado || '').trim();
    const title = extractCleanTitle(r.tema, body);
    const slug = slugify(title) || `rescate-${r.id.slice(0, 8)}`;
    const targetDir = path.join(ENSAYOS_DIR, slug);

    if (fs.existsSync(targetDir)) {
      console.log(`[SKIP] Ya existe carpeta: ${slug}`);
      continue;
    }

    let coverUrl = String(r.imagen_r2_url || '').trim().replace(/\.$/, '');
    let generatedImg = false;

    if (!coverUrl || !coverUrl.startsWith('http')) {
      console.log(`[NANO BANANA FLASH] Generando portada para: ${title}`);
      const webpBuf = await generateFlashImageWebp(title, extractExcerpt(body));
      coverUrl = await uploadToR2(`rescate-d1/${slug}.webp`, webpBuf);
      generatedImg = true;
    }

    const dateStr = String(r.fecha_creacion || new Date().toISOString()).slice(0, 10);
    const excerpt = extractExcerpt(body);
    const indexJson = {
      title,
      volanta: 'Archivo Rescatado · TGP Vault',
      date: dateStr,
      category: inferCategory(title, r.destino),
      themeColor: 'british-green',
      draft: false,
      coverImage: coverUrl,
      heroUrl: coverUrl,
      dek: excerpt,
      excerpt,
      generador: generatedImg ? 'Rescate D1 + Nano Banana Flash' : 'Rescate D1 · TGP Vault',
    };

    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, 'index.json'), JSON.stringify(indexJson, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(targetDir, 'content.mdoc'), body + '\n', 'utf8');

    created.push({
      slug,
      title,
      date: dateStr,
      coverUrl,
      generatedImg,
      url: `https://thegreatpuzzleproject.com/hemeroteca/${slug}`,
    });
  }

  console.log(JSON.stringify({ totalCreated: created.length, created }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
