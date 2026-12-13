// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Módulo Servicios: Publicación GitOps + Keystatic
// Extraído de index.ts. Contiene:
//   - generarSlug                    — slug limpio para URLs
//   - generarMarkdoc                 — construye el .mdoc para Keystatic
//   - publicarEntradaKeystaticGitHub — commit atómico (index.json + content.mdoc) en Keystatic
//   - publicarEnGitHub               — commit legacy para repositorios alternative
//
// Tipo de colección: 'ensayos-cinematicos' | 'ensayos' | 'georreferencias'
// ─────────────────────────────────────────────────────────────────────────────

import { Octokit } from '@octokit/rest';
import { GITHUB_TOKEN, GITHUB_REPO } from '../config/site.js';

// ── Init ─────────────────────────────────────────────────────────────────────
let _GITHUB_BRANCH = 'main';

export interface PublicacionInitConfig {
  githubBranch?: string;
}

export function initPublicacion(cfg: PublicacionInitConfig = {}) {
  _GITHUB_BRANCH = cfg.githubBranch || process.env.GITHUB_BRANCH || 'main';
}

// ── Tipos ─────────────────────────────────────────────────────────────────────
export type ColeccionKeystatic = 'ensayos-cinematicos' | 'ensayos' | 'georreferencias';

// ── Utilidades ────────────────────────────────────────────────────────────────

export function generarSlug(titulo: string): string {
  return titulo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function sanitizeYamlSingleLine(raw: string, maxLen = 200): string {
  const clean = String(raw || '')
    .replace(/^#+\s+[^\r\n]*[\r\n]+/gm, ' ')
    .replace(/[*_`>#]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const clipped = clean.length > maxLen ? `${clean.slice(0, maxLen).trimEnd()}...` : clean;
  return clipped.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildPublicPostUrl(
  silo: 'alternative' | 'hemeroteca' | 'magazine' | string,
  slug: string,
  coleccion?: ColeccionKeystatic | string
): string {
  const cleanSlug = String(slug || 'post-reciente').replace(/^\/+|\/+$/g, '');
  if (String(silo).toLowerCase() === 'alternative') {
    return `https://alternative.thegreatpuzzleproject.com/ensayos/${cleanSlug}`;
  }
  if (coleccion === 'ensayos-cinematicos') {
    return `https://thegreatpuzzleproject.com/ensayos-cinematicos/${cleanSlug}`;
  }
  return `https://thegreatpuzzleproject.com/hemeroteca/${cleanSlug}`;
}

export async function verifyUrlOnline(
  url: string,
  opts: { timeoutMs?: number; maxAttempts?: number; delayMs?: number } = {}
): Promise<{ verified: boolean; status: number; protectedByZeroTrust: boolean; finalUrl: string; note: string }> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const maxAttempts = opts.maxAttempts ?? 1;
  const delayMs = opts.delayMs ?? 2000;

  let lastStatus = 0;
  let lastNote = 'Sin respuesta';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      lastStatus = res.status;
      const loc = res.headers.get('location') || '';
      if (res.status === 200) {
        return { verified: true, status: 200, protectedByZeroTrust: false, finalUrl: url, note: 'HTTP 200 OK' };
      }
      if (res.status === 301 || res.status === 308) {
        const nextUrl = loc.startsWith('http') ? loc : new URL(loc, url).toString();
        const follow = await fetch(nextUrl, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
        if (follow.status === 200) {
          return { verified: true, status: 200, protectedByZeroTrust: false, finalUrl: nextUrl, note: 'HTTP 200 OK (trailing slash)' };
        }
        lastStatus = follow.status;
      }
      if (res.status === 302 && loc.includes('cloudflareaccess.com')) {
        return {
          verified: true,
          status: 302,
          protectedByZeroTrust: true,
          finalUrl: url,
          note: 'Protegido por Cloudflare Zero Trust (302 Access)',
        };
      }
      lastNote = `HTTP ${lastStatus}`;
    } catch (err: any) {
      lastNote = err?.message || 'Error de red';
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return { verified: false, status: lastStatus, protectedByZeroTrust: false, finalUrl: url, note: lastNote };
}

export function generarMarkdoc(ensayo: {
  titulo: string;
  secciones: Array<{ busqueda_wikimedia?: string; imagen_url?: string; parrafo: string }>;
}): { slug: string; contenidoMdoc: string } {
  const slug       = generarSlug(ensayo.titulo || 'ensayo-cinematico');
  const fechaHoy   = new Date().toISOString().split('T')[0];
  const coverImage = ensayo.secciones?.[0]?.imagen_url?.startsWith('http') ? ensayo.secciones[0].imagen_url : '';
  const primerParrafo = ensayo.secciones?.[0]?.parrafo || '';
  const safeTitle  = sanitizeYamlSingleLine(ensayo.titulo || 'Ensayo TGP', 160);
  const safeExcerpt = sanitizeYamlSingleLine(primerParrafo, 180);

  let mdoc = `---
title: "${safeTitle}"
date: "${fechaHoy}"
atmosfera: "obsidiana"
coverImage: "${coverImage}"
heroUrl: "${coverImage}"
${coverImage ? `gallery:\n  - "${coverImage}"\n` : ''}excerpt: "${safeExcerpt}"
generador: "TGP Mind (Gemini + R2 + GitOps)"
---

`;

  if (Array.isArray(ensayo.secciones)) {
    ensayo.secciones.forEach((seccion, idx) => {
      if (seccion.imagen_url && seccion.imagen_url.startsWith('http')) {
        mdoc += `![${ensayo.titulo} -- Sección ${idx + 1}](${seccion.imagen_url})\n\n`;
      }
      if (seccion.parrafo) mdoc += `${seccion.parrafo.trim()}\n\n`;
    });
  }

  return { slug, contenidoMdoc: mdoc.trim() + '\n' };
}

// ── Publicación Atómica en GitHub (Keystatic) ─────────────────────────────────

export async function publicarEntradaKeystaticGitHub({
  coleccion = 'ensayos-cinematicos',
  slug,
  indexJson,
  contentMdoc,
  token,
  repoFull,
  mensajeCommit,
}: {
  coleccion?: ColeccionKeystatic;
  slug: string;
  indexJson: Record<string, any>;
  contentMdoc: string;
  token: string;
  repoFull: string;
  mensajeCommit?: string;
}): Promise<string> {
  const octokitDynamic = new Octokit({ auth: token });
  const parts  = repoFull.includes('/') ? repoFull.split('/') : ['ygnatiux-sys', repoFull];
  const owner  = parts[0] || 'ygnatiux-sys';
  const repo   = parts[1];
  const branch = _GITHUB_BRANCH;

  // 1. Obtener SHA del commit actual en la rama
  const refRes         = await octokitDynamic.git.getRef({ owner, repo, ref: `heads/${branch}` });
  const latestCommitSha = refRes.data.object.sha;
  const latestCommit   = await octokitDynamic.git.getCommit({ owner, repo, commit_sha: latestCommitSha });
  const baseTreeSha    = latestCommit.data.tree.sha;

  // 2. Ruta exacta según el sistema de colecciones Keystatic
  const basePath = `src/content/${coleccion}/${slug}`;

  // 3. Crear árbol atómico con index.json y content.mdoc (+ .mdx para Alternative)
  const treeEntries: any[] = [
    {
      path:    `${basePath}/index.json`,
      mode:    '100644' as const,
      type:    'blob' as const,
      content: JSON.stringify(indexJson, null, 2),
    },
    {
      path:    `${basePath}/content.mdoc`,
      mode:    '100644' as const,
      type:    'blob' as const,
      content: contentMdoc,
    },
  ];

  if (repo.includes('tgp-webfinal2026') || repo.includes('alternative')) {
    treeEntries.push({
      path:    `src/content/${coleccion}/${slug}.mdx`,
      mode:    '100644' as const,
      type:    'blob' as const,
      content: contentMdoc,
    });
  }

  const newTree = await octokitDynamic.git.createTree({
    owner, repo,
    base_tree: baseTreeSha,
    tree: treeEntries,
  });

  // 4. Crear commit
  const commitMsg = mensajeCommit || `TGP Mind: Entrada Keystatic [${coleccion}] -- ${slug}`;
  const newCommit = await octokitDynamic.git.createCommit({
    owner, repo,
    message: commitMsg,
    tree:    newTree.data.sha,
    parents: [latestCommitSha],
  });

  // 5. Actualizar la rama principal
  await octokitDynamic.git.updateRef({
    owner, repo,
    ref: `heads/${branch}`,
    sha: newCommit.data.sha,
  });

  const commitUrl = `https://github.com/${owner}/${repo}/commit/${newCommit.data.sha}`;
  console.log(`[GitHub Keystatic Commit] ${basePath} publicado exitosamente: ${commitUrl}`);
  return commitUrl;
}

// ── Compatibilidad retroactiva (repositorios Alternative legacy) ──────────────

export async function publicarEnGitHub(
  slug: string,
  contenidoMdoc: string,
  token: string,
  repoFull: string
): Promise<string> {
  const octokitDynamic = new Octokit({ auth: token });
  const parts  = repoFull.includes('/') ? repoFull.split('/') : ['ygnatiux-sys', repoFull];
  const owner  = parts[0] || 'ygnatiux-sys';
  const repo   = parts[1];
  const branch = _GITHUB_BRANCH;
  const path   = `src/content/ensayosCinematicos/${slug}.mdoc`;

  let sha: string | undefined;
  try {
    const existing = await octokitDynamic.repos.getContent({ owner, repo, path, ref: branch });
    if ('sha' in existing.data) sha = existing.data.sha;
  } catch (err: any) {
    if (err.status !== 404) console.warn(`[GitHub] Consulta (${path}): ${err.message}`);
  }

  const contentBase64 = Buffer.from(contenidoMdoc, 'utf-8').toString('base64');
  const commitRes = await octokitDynamic.repos.createOrUpdateFileContents({
    owner, repo, path,
    message: `TGP Mind: Ensayo cinematico -- ${slug}`,
    content: contentBase64,
    branch,
    sha,
  });

  console.log(`[GitHub Commit Legacy] ${path} -> commit ${commitRes.data.commit?.sha}`);
  return commitRes.data.content?.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${path}`;
}

// ── Verificación de Existencia de Entrada en Keystatic ────────────────────────
export async function existeEntradaKeystaticGitHub({
  coleccion = 'ensayos',
  slug,
  token,
  repoFull,
}: {
  coleccion?: ColeccionKeystatic;
  slug: string;
  token?: string;
  repoFull?: string;
}): Promise<{ exists: boolean; path: string; url?: string; title?: string }> {
  const ghToken = token || GITHUB_TOKEN;
  const repo = repoFull || GITHUB_REPO;
  const octokitDynamic = new Octokit({ auth: ghToken });
  const parts = repo.includes('/') ? repo.split('/') : ['ygnatiux-sys', repo];
  const owner = parts[0] || 'ygnatiux-sys';
  const repoName = parts[1];
  const branch = _GITHUB_BRANCH || 'main';
  const path = `src/content/${coleccion}/${slug}/index.json`;

  try {
    const res: any = await octokitDynamic.repos.getContent({ owner, repo: repoName, path, ref: branch });
    if (res.status === 200 && res.data) {
      let title = '';
      if (res.data.content) {
        try {
          const raw = Buffer.from(res.data.content, 'base64').toString('utf-8');
          const parsed = JSON.parse(raw);
          title = parsed.title || parsed.titulo || '';
        } catch {}
      }
      return {
        exists: true,
        path,
        title,
        url: `https://github.com/${owner}/${repoName}/tree/${branch}/src/content/${coleccion}/${slug}`,
      };
    }
  } catch (err: any) {
    if (err.status !== 404) {
      console.warn(`[GitHub Check] Consulta (${path}):`, err?.message || err);
    }
  }
  return { exists: false, path };
}

