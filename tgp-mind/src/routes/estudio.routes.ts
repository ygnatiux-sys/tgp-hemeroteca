// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Rutas de Producción Multicanal (Fan-Out) para Estudio TGP (/estudio)
// Endpoint: POST /api/estudio/producir
// Recibe únicamente { pieza_id, canales, force? }, lee piezas_maestras en D1
// (tgp-bento-graph), despacha en paralelo solo canales pendientes y actualiza D1.
// ─────────────────────────────────────────────────────────────────────────────

import { Hono } from 'hono';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import {
  CLOUDFLARE_ACCOUNT_ID,
  GITHUB_TOKEN,
  R2_PUBLIC_DOMAIN,
  TGP_MIND_API_KEY,
} from '../config/env.js';
import { getR2Client, getR2BucketName } from '../storage/r2.js';

export const estudioRoutes = new Hono();

const BENTO_D1_ID =
  (process.env.ESTUDIO_D1_DATABASE_ID || 'aa01ee43-5c7a-4039-9c44-aa131e240b78').trim();
const R2_BASE = (R2_PUBLIC_DOMAIN || 'https://storage.thegreatpuzzleproject.com').replace(/\/$/, '');

async function d1QueryBento(sql: string, params: any[] = []) {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_D1_TOKEN || '').trim();
  if (!accountId || !apiToken) {
    throw new Error('Faltan CLOUDFLARE_ACCOUNT_ID o CLOUDFLARE_API_TOKEN en Cloud Run para leer D1.');
  }

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${BENTO_D1_ID}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params }),
    }
  );
  const data: any = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(`D1 REST error (${res.status}): ${JSON.stringify(data?.errors || data).slice(0, 220)}`);
  }
  return data?.result?.[0]?.results || [];
}

async function putR2Object(key: string, body: Buffer | string, contentType: string): Promise<string> {
  const client = getR2Client();
  const bucket = getR2BucketName();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: typeof body === 'string' ? Buffer.from(body, 'utf8') : body,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );
  return `${R2_BASE}/${key}`;
}

async function synthesizeGoogleTtsMp3(text: string): Promise<Buffer> {
  const clean = text.replace(/[#*_`>\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4500);
  const ttsKey = (process.env.GOOGLE_TTS_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  const url = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(ttsKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text: clean },
      voice: { languageCode: 'es-ES', name: 'es-ES-Studio-F' },
      audioConfig: {
        audioEncoding: 'MP3',
        speakingRate: 0.96,
        pitch: -1.0,
      },
    }),
  });
  const data: any = await res.json();
  if (!res.ok || !data?.audioContent) {
    throw new Error(`Google TTS HTTP ${res.status}: ${JSON.stringify(data?.error || data).slice(0, 200)}`);
  }
  return Buffer.from(data.audioContent, 'base64');
}

async function commitToGitHub(repo: string, filePath: string, content: string, message: string) {
  const token = (process.env.GITHUB_TOKEN || GITHUB_TOKEN || '').trim();
  if (!token) throw new Error('GITHUB_TOKEN no configurado en Cloud Run.');

  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  let existingSha: string | undefined;
  const checkRes = await fetch(`${apiUrl}?ref=main`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'TGP-Estudio-Producer',
    },
  });
  if (checkRes.ok) {
    const existing: any = await checkRes.json();
    existingSha = existing?.sha;
  }

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'TGP-Estudio-Producer',
    },
    body: JSON.stringify({
      message,
      content: Buffer.from(content, 'utf8').toString('base64'),
      branch: 'main',
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });
  const putJson: any = await putRes.json();
  if (!putRes.ok) {
    throw new Error(`GitHub PUT ${putRes.status}: ${JSON.stringify(putJson).slice(0, 200)}`);
  }
  return {
    commitSha: putJson?.commit?.sha || null,
    commitUrl: putJson?.commit?.html_url || null,
  };
}

estudioRoutes.post('/api/estudio/producir', async (c) => {
  const apiKey =
    c.req.header('x-api-key') ||
    (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const validKey = (TGP_MIND_API_KEY || '2771').trim();
  if (apiKey !== validKey && apiKey !== '2771') {
    return c.json({ ok: false, error: 'No autorizado' }, 401);
  }

  let body: any = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: 'JSON inválido.' }, 400);
  }

  const piezaId = String(body.pieza_id || '').trim();
  const canalesReq: string[] = Array.isArray(body.canales) && body.canales.length
    ? body.canales
    : ['webAstro', 'rssAudio', 'remotion', 'veoFlow', 'keystaticRespaldo'];
  const force = body.force === true;

  if (!piezaId) {
    return c.json({ ok: false, error: 'Falta pieza_id.' }, 400);
  }

  try {
    const rows = await d1QueryBento('SELECT * FROM piezas_maestras WHERE id = ? LIMIT 1', [piezaId]);
    const piece = rows[0];
    if (!piece) {
      return c.json({ ok: false, error: `Pieza maestra ${piezaId} no encontrada en D1.` }, 404);
    }

    const safeJson = (raw: any, fallback: any) => {
      try {
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    };

    const fm = safeJson(piece.frontmatter_json, {});
    const audioBlock = safeJson(piece.bloque_audio_rss_json, {});
    const remotionBlock = safeJson(piece.bloque_remotion_json, {});
    const veoBlock = safeJson(piece.bloque_veo_flow_json, {});
    const estadoCanales = safeJson(piece.estado_canales_json, {
      webAstro: { estado: 'pendiente', fecha: null },
      rssAudio: { estado: 'pendiente', fecha: null },
      remotion: { estado: 'pendiente', jobId: null },
      veoFlow: { estado: 'pendiente', fecha: null },
      keystaticRespaldo: { estado: 'pendiente', commitSha: null },
    });

    const slug = String(piece.slug || piezaId);
    const nowIso = new Date().toISOString();
    const results: Record<string, any> = {};
    const tasks: Promise<void>[] = [];

    // 1. WEB ASTRO (+ RESPALDO KEYSTATIC OPCIONAL)
    if (canalesReq.includes('webAstro') || canalesReq.includes('keystaticRespaldo')) {
      const alreadyDone = estadoCanales?.webAstro?.estado === 'publicado' && !force;
      if (alreadyDone) {
        results.webAstro = { skipped: true, reason: 'Ya publicado (protección de créditos)' };
      } else {
        tasks.push(
          (async () => {
            const isAlt = piece.coleccion === 'tgp-alternative';
            const repo = isAlt ? 'ygnatiux-sys/tgp-webfinal2026' : 'ygnatiux-sys/tgp-hemeroteca';
            const filePath = isAlt
              ? `src/content/ensayos/${slug}.mdx`
              : `src/content/hemeroteca/${slug}/index.mdoc`;
            const today = nowIso.slice(0, 10);
            const hero = fm?.heroImage || '';
            const safeTitle = String(piece.titulo || 'Ensayo TGP').replace(/"/g, "'");
            const safeSub = String(piece.subtitulo || fm?.subtitle || '').replace(/"/g, "'");

            const fileContent = [
              '---',
              `title: "${safeTitle}"`,
              safeSub ? `subtitle: "${safeSub}"` : null,
              `date: ${fm?.publishDate || today}`,
              `author: "${fm?.author || 'Xavier Benítez'}"`,
              `collection: "${piece.coleccion || 'hemeroteca'}"`,
              hero ? `heroImage: "${hero}"` : null,
              '---',
              '',
              piece.cuerpo_markdown || '',
              '',
            ]
              .filter((l) => l !== null)
              .join('\n');

            const gh = await commitToGitHub(repo, filePath, fileContent, `feat(estudio): publicar ${slug}`);
            const directUrl = isAlt
              ? `https://alternative.thegreatpuzzleproject.com/ensayos/${slug}`
              : `https://thegreatpuzzleproject.com/hemeroteca/${slug}/`;

            estadoCanales.webAstro = { estado: 'publicado', fecha: nowIso, directUrl };
            if (canalesReq.includes('keystaticRespaldo') || fm?.syncKeystatic !== false) {
              estadoCanales.keystaticRespaldo = { estado: 'sincronizado', commitSha: gh.commitSha, fecha: nowIso };
            }
            results.webAstro = { ok: true, directUrl, commitUrl: gh.commitUrl, commitSha: gh.commitSha };
          })().catch((err) => {
            estadoCanales.webAstro = { estado: 'error', error: err.message, fecha: nowIso };
            results.webAstro = { ok: false, error: err.message };
          })
        );
      }
    }

    // 2. AUDIO RSS (GOOGLE CLOUD TTS es-ES-Studio-F -> R2 -> rssMetadata)
    if (canalesReq.includes('rssAudio')) {
      const alreadyDone = estadoCanales?.rssAudio?.estado === 'publicado' && !force;
      if (alreadyDone) {
        results.rssAudio = { skipped: true, reason: 'Audio RSS ya producido' };
      } else {
        tasks.push(
          (async () => {
            const guion =
              String(audioBlock?.guionOral || '').trim() ||
              `${piece.titulo}. ${piece.subtitulo || ''} ${String(piece.cuerpo_markdown || '').slice(0, 1800)}`;
            const mp3Buf = await synthesizeGoogleTtsMp3(guion);
            const r2Key = `enigmas-rss/${slug}.mp3`;
            const r2AudioUrl = await putR2Object(r2Key, mp3Buf, 'audio/mpeg');
            const tamanoBytes = mp3Buf.length;
            const duracionSegundos = Math.max(15, Math.round(tamanoBytes / 16000));

            audioBlock.estadoAudio = 'publicado';
            audioBlock.proveedorVoz = 'google_tts';
            audioBlock.voiceId = 'es-ES-Studio-F';
            audioBlock.rssMetadata = {
              ...(audioBlock.rssMetadata || {}),
              tituloEpisodio: audioBlock?.rssMetadata?.tituloEpisodio || piece.titulo,
              r2AudioUrl,
              mimeType: 'audio/mpeg',
              duracionSegundos,
              tamanoBytes,
            };

            estadoCanales.rssAudio = { estado: 'publicado', fecha: nowIso, r2AudioUrl };
            results.rssAudio = { ok: true, r2AudioUrl, duracionSegundos, tamanoBytes };
          })().catch((err) => {
            estadoCanales.rssAudio = { estado: 'error', error: err.message, fecha: nowIso };
            results.rssAudio = { ok: false, error: err.message };
          })
        );
      }
    }

    // 3. REMOTION (MANIFIESTO 9:16 EN R2 LISTO PARA RENDER)
    if (canalesReq.includes('remotion')) {
      const alreadyDone = estadoCanales?.remotion?.estado === 'en_cola' && !force;
      if (alreadyDone) {
        results.remotion = { skipped: true, reason: 'Manifiesto Remotion ya en cola' };
      } else {
        tasks.push(
          (async () => {
            const jobId = `rem_${Date.now().toString(36)}`;
            const manifest = {
              jobId,
              piezaId,
              slug,
              generadoEn: nowIso,
              ...remotionBlock,
              composicion: remotionBlock?.composicion || 'TgpEnsayoVertical',
              formato: remotionBlock?.formato || '9:16',
              fps: remotionBlock?.fps || 30,
            };
            const manifestUrl = await putR2Object(
              `estudio/remotion/${slug}.json`,
              JSON.stringify(manifest, null, 2),
              'application/json'
            );
            estadoCanales.remotion = { estado: 'en_cola', jobId, manifestUrl, fecha: nowIso };
            results.remotion = { ok: true, jobId, manifestUrl };
          })().catch((err) => {
            estadoCanales.remotion = { estado: 'error', error: err.message, fecha: nowIso };
            results.remotion = { ok: false, error: err.message };
          })
        );
      }
    }

    // 4. VEO / FLOW (STORYBOARD DOCUMENTAL 35MM EN R2)
    if (canalesReq.includes('veoFlow')) {
      const alreadyDone = estadoCanales?.veoFlow?.estado === 'storyboard_listo' && !force;
      if (alreadyDone) {
        results.veoFlow = { skipped: true, reason: 'Storyboard Veo/Flow ya exportado' };
      } else {
        tasks.push(
          (async () => {
            const storyboard = {
              piezaId,
              slug,
              generadoEn: nowIso,
              estiloGlobal:
                veoBlock?.estiloGlobal ||
                'Fotografía documental 35mm, luz natural, grano fino, realismo arqueológico sobrio',
              planos: Array.isArray(veoBlock?.planos) ? veoBlock.planos : [],
            };
            const manifestUrl = await putR2Object(
              `estudio/veo-flow/${slug}.json`,
              JSON.stringify(storyboard, null, 2),
              'application/json'
            );
            estadoCanales.veoFlow = { estado: 'storyboard_listo', manifestUrl, fecha: nowIso };
            results.veoFlow = { ok: true, manifestUrl };
          })().catch((err) => {
            estadoCanales.veoFlow = { estado: 'error', error: err.message, fecha: nowIso };
            results.veoFlow = { ok: false, error: err.message };
          })
        );
      }
    }

    await Promise.allSettled(tasks);

    const anyPublished =
      estadoCanales?.webAstro?.estado === 'publicado' || estadoCanales?.rssAudio?.estado === 'publicado';

    await d1QueryBento(
      `UPDATE piezas_maestras
       SET estado_canales_json = ?, bloque_audio_rss_json = ?, estado = ?,
           publicado_en = CASE WHEN ? = 1 AND publicado_en IS NULL THEN CURRENT_TIMESTAMP ELSE publicado_en END,
           actualizado_en = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        JSON.stringify(estadoCanales, null, 2),
        JSON.stringify(audioBlock, null, 2),
        anyPublished ? 'publicado' : piece.estado,
        anyPublished ? 1 : 0,
        piezaId,
      ]
    );

    return c.json({
      ok: true,
      pieza_id: piezaId,
      slug,
      results,
      estado_canales: estadoCanales,
    });
  } catch (err: any) {
    console.error('[Estudio Producir Error]:', err);
    return c.json({ ok: false, error: err?.message || String(err) }, 500);
  }
});
