// src/lib/estudio-docx.ts
// Herramienta @docx: exporta una PiezaMaestraRow a documento Word (.doc) con portada R2,
// cuerpo HTML compilado con marked y bloque íntegro de Aparato Crítico (client-side, $0 tokens).

import { marked } from 'marked';
import type { PiezaMaestraRow } from './estudio-core';

function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadPieceAsDocx(piece: PiezaMaestraRow): string {
  let fm: any = {};
  let aparato: any = {};
  try {
    fm = JSON.parse(piece.frontmatter_json || '{}');
  } catch {}
  try {
    aparato = JSON.parse(piece.aparato_critico_json || '{}');
  } catch {}

  const heroImage = String(fm.heroImage || '').trim();
  const bodyHtml = String(marked.parse(piece.cuerpo_markdown || ''));

  const anclaje = aparato?.anclajeEspacioTemporal || {};
  const etimologias: any[] = Array.isArray(aparato?.etimologias) ? aparato.etimologias : [];
  const fuentes: any[] = Array.isArray(aparato?.fuentes) ? aparato.fuentes : [];
  const lugares: any[] = Array.isArray(anclaje?.lugares) ? anclaje.lugares : [];

  const aparatoParts: string[] = [];
  if (anclaje.periodo || anclaje.datacion || lugares.length > 0) {
    aparatoParts.push(`<h3>Anclaje Espacio-Temporal</h3>`);
    aparatoParts.push(
      `<p><strong>Período:</strong> ${escHtml(anclaje.periodo || '—')} &nbsp;|&nbsp; <strong>Datación:</strong> ${escHtml(anclaje.datacion || '—')}</p>`
    );
    if (lugares.length > 0) {
      aparatoParts.push(
        `<ul>${lugares
          .map(
            (l) =>
              `<li>${escHtml(l.nombre || '')}${l.wikidataId ? ` (Wikidata: ${escHtml(l.wikidataId)})` : ''}${Array.isArray(l.coordenadas) ? ` [${l.coordenadas.join(', ')}]` : ''}</li>`
          )
          .join('')}</ul>`
      );
    }
  }

  if (etimologias.length > 0) {
    aparatoParts.push(`<h3>Etimologías</h3><ul>`);
    for (const et of etimologias) {
      aparatoParts.push(
        `<li><strong>${escHtml(et.termino || '')}</strong> (${escHtml(et.lenguaOrigen || '')}): <em>${escHtml(et.raices || '')}</em> — ${escHtml(et.sentidoEnTexto || '')}</li>`
      );
    }
    aparatoParts.push(`</ul>`);
  }

  if (fuentes.length > 0) {
    aparatoParts.push(`<h3>Fuentes Bibliográficas Verificadas</h3><ol>`);
    for (const f of fuentes) {
      aparatoParts.push(
        `<li><strong>${escHtml(f.autor || '')}</strong> (${escHtml(String(f.anio || 's/f'))}). <em>${escHtml(f.obra || '')}</em>${f.editorial ? `, ${escHtml(f.editorial)}` : ''}.${f.notaVerificacion ? ` [${escHtml(f.notaVerificacion)}]` : ''}</li>`
      );
    }
    aparatoParts.push(`</ol>`);
  }

  const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(piece.titulo)}</title>
  <style>
    body { font-family: Georgia, 'Times New Roman', serif; color: #1b1b1b; line-height: 1.65; max-width: 720px; margin: 24px auto; }
    .kicker { font-family: Arial, sans-serif; font-size: 10pt; letter-spacing: 1.5px; text-transform: uppercase; color: #555; }
    h1 { font-size: 24pt; margin: 6px 0 8px 0; color: #111; }
    .subtitle { font-size: 13pt; color: #444; font-style: italic; margin-bottom: 18px; }
    .hero { width: 100%; max-height: 360px; object-fit: cover; margin: 14px 0 20px 0; border: 1px solid #ddd; }
    h2 { font-size: 15pt; margin-top: 22px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
    h3 { font-size: 12pt; margin-top: 16px; color: #222; }
    blockquote { border-left: 3px solid #999; padding-left: 12px; color: #333; font-style: italic; }
    .aparato { margin-top: 28px; padding-top: 14px; border-top: 2px solid #222; font-size: 10.5pt; }
  </style>
</head>
<body>
  <div class="kicker">The Great Puzzle Project · ${escHtml(piece.coleccion)} · ${escHtml(fm.author || 'Xavier Benítez')}</div>
  <h1>${escHtml(piece.titulo)}</h1>
  ${piece.subtitulo ? `<div class="subtitle">${escHtml(piece.subtitulo)}</div>` : ''}
  ${heroImage ? `<img class="hero" src="${escHtml(heroImage)}" alt="${escHtml(piece.titulo)}" />` : ''}
  <div class="cuerpo">${bodyHtml}</div>
  ${aparatoParts.length ? `<div class="aparato"><h2>Aparato Crítico</h2>${aparatoParts.join('\n')}</div>` : ''}
</body>
</html>`;

  const filename = `${piece.slug || piece.id || 'pieza-tgp'}.doc`;
  const blob = new Blob(['\ufeff', wordHtml], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}
