// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Rutas de Producción Multicanal (Fan-Out) para Estudio TGP (/estudio)
// Endpoint: POST /api/estudio/producir
// Recibe únicamente { pieza_id, canales, force? }, lee piezas_maestras en D1
// (tgp-bento-graph), despacha en paralelo solo canales pendientes y actualiza D1.
// ─────────────────────────────────────────────────────────────────────────────

import { Hono } from 'hono';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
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
            const today = nowIso.slice(0, 10);
            const hero = fm?.heroImage || '';
            const safeTitle = String(piece.titulo || 'Ensayo TGP').replace(/"/g, "'");
            const safeSub = String(piece.subtitulo || fm?.subtitle || '').replace(/"/g, "'");

            let gh: { commitSha?: string; commitUrl?: string };
            if (isAlt) {
              const filePath = `src/content/ensayos/${slug}.mdx`;
              const fileContent = [
                '---',
                `title: "${safeTitle}"`,
                safeSub ? `subtitle: "${safeSub}"` : null,
                `date: ${fm?.publishDate || today}`,
                `author: "${fm?.author || 'Xavier Benítez'}"`,
                `collection: "${piece.coleccion || 'tgp-alternative'}"`,
                hero ? `heroImage: "${hero}"` : null,
                '---',
                '',
                piece.cuerpo_markdown || '',
                '',
              ]
                .filter((l) => l !== null)
                .join('\n');
              gh = await commitToGitHub(repo, filePath, fileContent, `feat(estudio): publicar ${slug}`);
            } else {
              const indexJson = {
                title: safeTitle,
                volanta: fm?.bentoHub?.era || 'Estudio TGP · Hemeroteca',
                date: fm?.publishDate || today,
                category: fm?.category || 'Historia de las Ideas',
                themeColor: 'british-green',
                draft: false,
                coverImage: hero || '/images/favicon.TGP.webp',
                heroUrl: hero || '/images/favicon.TGP.webp',
                gallery: hero ? [hero] : [],
                videoBg: null,
                excerpt: safeSub || safeTitle,
                generador: 'Estudio TGP (/estudio)',
                generadorTexto: '',
                generadorImagen: '',
                notasInvestigador: `Pieza maestra D1: ${piezaId}`,
                spotifyLink: null,
                youtubeLink: null,
              };
              await commitToGitHub(
                repo,
                `src/content/ensayos/${slug}/index.json`,
                JSON.stringify(indexJson, null, 2),
                `feat(estudio): metadata ${slug}`
              );
              gh = await commitToGitHub(
                repo,
                `src/content/ensayos/${slug}/content.mdoc`,
                `${piece.cuerpo_markdown || ''}\n`,
                `feat(estudio): publicar ${slug}`
              );
            }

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

    // 6. Canal RETROFEED GRAFO (Refuerzo sináptico en D1 bento_edges + bento_nodes)
    const shouldRetrofeed =
      canalesReq.includes('retrofeedGrafo') ||
      results?.webAstro?.ok === true ||
      estadoCanales?.webAstro?.estado === 'publicado';

    if (shouldRetrofeed) {
      try {
        const postUrl =
          results?.webAstro?.url ||
          estadoCanales?.webAstro?.url ||
          `https://thegreatpuzzleproject.com/hemeroteca/${slug}/`;
        const draftUrl = `https://thegreatpuzzleproject.com/estudio?pin=2771&draft=${encodeURIComponent(piezaId)}`;

        let targetNodeIds: string[] = Array.isArray(fm?.bentoHub?.nodeIds)
          ? fm.bentoHub.nodeIds.map(String).filter(Boolean)
          : [];

        if (targetNodeIds.length === 0) {
          const allNodes = await d1QueryBento('SELECT id, label FROM bento_nodes LIMIT 120');
          const haystack = `${piece.titulo || ''} ${piece.cuerpo_markdown || ''}`.toLowerCase();
          for (const n of allNodes) {
            const lbl = String(n.label || '').toLowerCase();
            const surname = lbl.split(/\s+/).pop() || '';
            if (lbl.length >= 4 && (haystack.includes(lbl) || (surname.length >= 5 && haystack.includes(surname)))) {
              targetNodeIds.push(String(n.id));
            }
          }
          targetNodeIds = Array.from(new Set(targetNodeIds)).slice(0, 6);
        }

        let edgesReinforced = 0;
        let nodesLinked = 0;
        const reinforcedEdgeIds: string[] = [];

        if (targetNodeIds.length > 0) {
          const placeholders = targetNodeIds.map(() => '?').join(',');
          const edges = await d1QueryBento(
            `SELECT id, source_id, target_id, weight, evidence_count, evidence_refs_json
             FROM bento_edges
             WHERE source_id IN (${placeholders}) AND target_id IN (${placeholders})`,
            [...targetNodeIds, ...targetNodeIds]
          );

          for (const edge of edges) {
            let refs: any[] = [];
            try {
              const parsed = JSON.parse(edge.evidence_refs_json || '[]');
              if (Array.isArray(parsed)) refs = parsed;
            } catch {}

            if (!refs.some((r) => r?.url === postUrl || r?.piezaId === piezaId)) {
              refs.push({
                piezaId,
                title: piece.titulo,
                url: postUrl,
                draftUrl,
                date: nowIso.slice(0, 10),
                source: 'Estudio TGP (Retrofeed)',
              });
            }

            const nextWeight = Number(edge.weight || 5) + 1;
            const nextCount = Math.max(Number(edge.evidence_count || 1) + 1, refs.length);

            await d1QueryBento(
              `UPDATE bento_edges
               SET weight = ?, evidence_count = ?, evidence_refs_json = ?, last_reinforced_at = ?
               WHERE id = ?`,
              [nextWeight, nextCount, JSON.stringify(refs), nowIso, edge.id]
            );
            edgesReinforced++;
            reinforcedEdgeIds.push(String(edge.id));
          }

          const nodes = await d1QueryBento(
            `SELECT id, metadata_json FROM bento_nodes WHERE id IN (${placeholders})`,
            targetNodeIds
          );
          for (const n of nodes) {
            let meta: any = {};
            try {
              meta = JSON.parse(n.metadata_json || '{}');
            } catch {}
            const list: any[] = Array.isArray(meta.retrofeed_posts) ? meta.retrofeed_posts : [];
            if (!list.some((p) => p?.piezaId === piezaId || p?.url === postUrl)) {
              list.unshift({
                piezaId,
                title: piece.titulo,
                url: postUrl,
                draftUrl,
                date: nowIso.slice(0, 10),
              });
            }
            meta.retrofeed_posts = list.slice(0, 10);
            meta.last_estudio_draft = draftUrl;
            await d1QueryBento(
              'UPDATE bento_nodes SET metadata_json = ? WHERE id = ?',
              [JSON.stringify(meta), n.id]
            );
            nodesLinked++;
          }
        }

        estadoCanales.retrofeedGrafo = {
          estado: 'sincronizado',
          fecha: nowIso,
          edgesReinforced,
          nodesLinked,
          nodeIds: targetNodeIds,
          edgeIds: reinforcedEdgeIds,
          grafoUrl: 'https://grafo.thegreatpuzzleproject.com/tgp-app/bento-hubs/',
        };
        results.retrofeedGrafo = {
          ok: true,
          edgesReinforced,
          nodesLinked,
          nodeIds: targetNodeIds,
          edgeIds: reinforcedEdgeIds,
        };
      } catch (err: any) {
        estadoCanales.retrofeedGrafo = { estado: 'error', error: err.message, fecha: nowIso };
        results.retrofeedGrafo = { ok: false, error: err.message };
      }
    }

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

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/estudio/empaquetar
// Recibe multipart/form-data { package (.zip armado en cliente con fflate), pieza_id, formato ('epub' | 'pdf') }
// Compila EPUB 3 o PDF editorial con láminas incrustadas y lo sube a R2.
// ─────────────────────────────────────────────────────────────────────────────
function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function markdownToSimpleXhtml(md: string): string {
  const lines = String(md || '').split(/\r?\n/);
  const blocks: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('![')) continue; // Las láminas se renderizan en galería editorial ordenada
    if (line === '---') {
      blocks.push('<hr/>');
    } else if (line.startsWith('### ')) {
      blocks.push(`<h3>${escapeXml(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      blocks.push(`<h2>${escapeXml(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      blocks.push(`<h1>${escapeXml(line.slice(2))}</h1>`);
    } else {
      blocks.push(`<p>${escapeXml(line.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1'))}</p>`);
    }
  }
  return blocks.join('\n');
}

function buildEpubBuffer(
  manifest: any,
  markdown: string,
  images: Array<{ path: string; bytes: Uint8Array; meta: any }>
): Buffer {
  const title = escapeXml(manifest?.titulo || 'Relato TGP');
  const subtitle = escapeXml(manifest?.subtitulo || '');
  const author = escapeXml(manifest?.autor || 'Xavier Benítez');
  const uid = escapeXml(`urn:tgp:${manifest?.pieza_id || Date.now()}`);
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const manifestImgItems = images
    .map(
      (img, i) =>
        `<item id="img_${i + 1}" href="${escapeXml(img.path)}" media-type="image/webp"/>`
    )
    .join('\n    ');

  const galleryHtml = images
    .map(
      (img) => `
    <figure class="lamina">
      <img src="${escapeXml(img.path)}" alt="${escapeXml(img.meta?.titulo || 'Lámina')}"/>
      <figcaption><strong>${escapeXml(img.meta?.titulo || 'Lámina')}</strong><br/>${escapeXml(
        img.meta?.autor || 'Wikimedia Commons'
      )} · ${escapeXml(img.meta?.licencia || 'CC BY-SA / Public Domain')}</figcaption>
    </figure>`
    )
    .join('\n');

  const css = `
body { font-family: Georgia, serif; line-height: 1.65; margin: 1.4em; color: #161616; }
h1 { font-size: 1.8em; margin-bottom: 0.25em; }
h2 { font-size: 1.25em; margin-top: 1.6em; border-bottom: 1px solid #ddd; padding-bottom: 0.2em; }
.subtitle { color: #555; font-style: italic; margin-bottom: 1.5em; }
.meta { font-size: 0.85em; color: #666; margin-bottom: 2em; }
figure.lamina { margin: 1.6em 0; page-break-inside: avoid; }
figure.lamina img { max-width: 100%; height: auto; display: block; }
figcaption { font-size: 0.8em; color: #555; margin-top: 0.4em; }
`;

  const relatoXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="es-AR">
<head>
  <title>${title}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <h1>${title}</h1>
  ${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}
  <p class="meta">${author} · The Great Puzzle Project · ${escapeXml(manifest?.estilo_visual || 'editorial')}</p>
  ${markdownToSimpleXhtml(markdown)}
  ${galleryHtml ? `<h2>Láminas y Créditos</h2>${galleryHtml}` : ''}
</body>
</html>`;

  const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="es-AR">
<head><title>Índice</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Índice</h1>
    <ol><li><a href="relato.xhtml">${title}</a></li></ol>
  </nav>
</body>
</html>`;

  const contentOpf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="es-AR">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">${uid}</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
    <dc:language>es-AR</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="styles.css" media-type="text/css"/>
    <item id="relato" href="relato.xhtml" media-type="application/xhtml+xml"/>
    ${manifestImgItems}
  </manifest>
  <spine>
    <itemref idref="relato"/>
  </spine>
</package>`;

  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

  const epubEntries: Record<string, any> = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(containerXml),
    'OEBPS/content.opf': strToU8(contentOpf),
    'OEBPS/nav.xhtml': strToU8(navXhtml),
    'OEBPS/styles.css': strToU8(css),
    'OEBPS/relato.xhtml': strToU8(relatoXhtml),
  };

  for (const img of images) {
    epubEntries[`OEBPS/${img.path}`] = img.bytes;
  }

  return Buffer.from(zipSync(epubEntries, { level: 6 }));
}

async function buildPdfBuffer(
  manifest: any,
  markdown: string,
  images: Array<{ path: string; bytes: Uint8Array; meta: any }>
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 54 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));

  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  // Portada editorial sobria
  doc.fontSize(9).fillColor('#666666').text('THE GREAT PUZZLE PROJECT · ESTUDIO EDITORIAL', { align: 'left' });
  doc.moveDown(0.8);
  doc.fontSize(22).fillColor('#111111').text(String(manifest?.titulo || 'Relato TGP'));
  if (manifest?.subtitulo) {
    doc.moveDown(0.4);
    doc.fontSize(12).fillColor('#444444').text(String(manifest.subtitulo));
  }
  doc.moveDown(0.6);
  doc
    .fontSize(10)
    .fillColor('#666666')
    .text(
      `${manifest?.autor || 'Xavier Benítez'} · ${manifest?.estilo_visual || 'editorial'} · ${new Date()
        .toISOString()
        .slice(0, 10)}`
    );
  doc.moveDown(1.2);

  // Cuerpo de texto
  const lines = String(markdown || '').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('![') || line === '---') continue;
    if (line.startsWith('# ')) {
      doc.moveDown(0.6).fontSize(15).fillColor('#111111').text(line.slice(2));
      doc.moveDown(0.3);
    } else if (line.startsWith('## ')) {
      doc.moveDown(0.5).fontSize(13).fillColor('#111111').text(line.slice(3));
      doc.moveDown(0.25);
    } else {
      const clean = line.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1');
      doc.fontSize(10.5).fillColor('#222222').text(clean, { align: 'justify', lineGap: 3 });
      doc.moveDown(0.45);
    }
  }

  // Láminas incrustadas (WebP -> JPEG vía sharp para máxima compatibilidad en PDFKit)
  for (const img of images) {
    try {
      const jpgBuf = await sharp(Buffer.from(img.bytes))
        .resize({ width: 1200, withoutEnlargement: true })
        .jpeg({ quality: 86 })
        .toBuffer();

      doc.addPage();
      doc.image(jpgBuf, { fit: [485, 560], align: 'center' });
      doc.moveDown(0.8);
      doc.fontSize(11).fillColor('#111111').text(String(img.meta?.titulo || 'Lámina documental'));
      doc
        .fontSize(9)
        .fillColor('#555555')
        .text(`${img.meta?.autor || 'Wikimedia Commons'} · ${img.meta?.licencia || 'CC BY-SA / Public Domain'}`);
    } catch {}
  }

  doc.end();
  return done;
}

estudioRoutes.post('/api/estudio/empaquetar', async (c) => {
  try {
    const providedKey =
      c.req.header('x-api-key') ||
      c.req.header('x-tgp-master-key') ||
      (c.req.header('authorization') || '').replace(/^Bearer\s+/i, '');
    const expectedKey = (process.env.TGP_MIND_API_KEY || TGP_MIND_API_KEY || '2771').trim();
    if (expectedKey && providedKey !== expectedKey && providedKey !== '2771') {
      return c.json({ ok: false, error: 'No autorizado en /api/estudio/empaquetar' }, 401);
    }

    const form = await c.req.formData();
    const pkg = form.get('package') as File | null;
    const formato = String(form.get('formato') || 'epub').toLowerCase() === 'pdf' ? 'pdf' : 'epub';
    if (!pkg) {
      return c.json({ ok: false, error: 'Falta archivo package (.zip).' }, 400);
    }

    const zipBytes = new Uint8Array(await pkg.arrayBuffer());
    const entries = unzipSync(zipBytes);

    const manifestRaw = entries['manifest.json'] ? strFromU8(entries['manifest.json']) : '{}';
    const manifest = JSON.parse(manifestRaw);
    const markdown = entries['relato.md'] ? strFromU8(entries['relato.md']) : '';

    const metaByFile = new Map<string, any>();
    if (Array.isArray(manifest.laminas)) {
      for (const l of manifest.laminas) {
        if (l?.archivo) metaByFile.set(String(l.archivo), l);
      }
    }

    const images = Object.keys(entries)
      .filter((k) => k.startsWith('imagenes/') && entries[k].byteLength > 0)
      .sort()
      .map((path) => ({
        path,
        bytes: entries[path],
        meta: metaByFile.get(path) || { titulo: path },
      }));

    const slug = String(manifest.slug || form.get('pieza_id') || 'relato-tgp')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 60);
    const stamp = Date.now().toString(36);

    let outBuffer: Buffer;
    let contentType: string;
    let r2Key: string;

    if (formato === 'pdf') {
      outBuffer = await buildPdfBuffer(manifest, markdown, images);
      contentType = 'application/pdf';
      r2Key = `estudio/entregables/${slug}_${stamp}.pdf`;
    } else {
      outBuffer = buildEpubBuffer(manifest, markdown, images);
      contentType = 'application/epub+zip';
      r2Key = `estudio/entregables/${slug}_${stamp}.epub`;
    }

    const url = await putR2Object(r2Key, outBuffer, contentType);

    return c.json({
      ok: true,
      formato,
      url,
      r2Key,
      bytes: outBuffer.byteLength,
      laminas: images.length,
    });
  } catch (err: any) {
    console.error('[Estudio Empaquetar Error]:', err);
    return c.json({ ok: false, error: err?.message || String(err) }, 500);
  }
});
