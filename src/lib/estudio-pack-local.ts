// src/lib/estudio-pack-local.ts
// Compresión client-side a .WebP (Canvas nativo, 0 KB extra) + almacenamiento temporal en IndexedDB
// + empaquetado ligero .zip con fflate para despachar a Cloud Run (EPUB / PDF).

import { strToU8, zipSync } from 'fflate';

export interface LocalLaminaInput {
  id: string;
  url: string;
  r2Key?: string;
  titulo: string;
  autor: string;
  licencia: string;
  fuente: string;
  ancho?: number | null;
  alto?: number | null;
}

export interface LocalLaminaPacked {
  index: number;
  filename: string; // ej: 01_lamina.webp
  id: string;
  titulo: string;
  autor: string;
  licencia: string;
  fuente: string;
  url_original: string;
  width: number;
  height: number;
  sizeBytes: number;
  bytes: Uint8Array;
}

export interface LocalStoryPack {
  draftId: string;
  createdAt: string;
  totalBytes: number;
  laminas: LocalLaminaPacked[];
}

const DB_NAME = 'tgp_estudio_local_packs';
const STORE_NAME = 'packs';
const DB_VERSION = 1;

function openPackDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'draftId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
  });
}

export async function saveLocalPack(pack: LocalStoryPack): Promise<void> {
  const db = await openPackDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(pack);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Error guardando paquete en IndexedDB'));
  });
}

export async function loadLocalPack(draftId: string): Promise<LocalStoryPack | null> {
  if (!draftId || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openPackDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(draftId);
      req.onsuccess = () => resolve((req.result as LocalStoryPack) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalPack(draftId: string): Promise<void> {
  if (!draftId || typeof indexedDB === 'undefined') return;
  try {
    const db = await openPackDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(draftId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export async function compressUrlToWebpBytes(
  url: string,
  r2Key?: string,
  maxWidth = 1600,
  quality = 0.84
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const fetchUrl =
    r2Key && !r2Key.startsWith('ext:')
      ? `/api/estudio/media?key=${encodeURIComponent(r2Key)}`
      : url;

  const res = await fetch(fetchUrl, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status} al leer imagen`);
  const srcBlob = await res.blob();
  const objUrl = URL.createObjectURL(srcBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Error decodificando imagen en Canvas'));
      el.src = objUrl;
    });

    const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D no disponible');
    ctx.drawImage(img, 0, 0, width, height);

    const webpBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Fallo conversión WebP'))),
        'image/webp',
        quality
      );
    });

    const buf = await webpBlob.arrayBuffer();
    return { bytes: new Uint8Array(buf), width, height };
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function prepareLocalStoryPack(
  draftId: string,
  items: LocalLaminaInput[],
  onProgress?: (done: number, total: number, currentTitle: string) => void
): Promise<LocalStoryPack> {
  const packed: LocalLaminaPacked[] = [];
  let totalBytes = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i, items.length, item.titulo);
    try {
      const { bytes, width, height } = await compressUrlToWebpBytes(item.url, item.r2Key);
      const num = String(packed.length + 1).padStart(2, '0');
      const filename = `${num}_lamina.webp`;
      packed.push({
        index: packed.length + 1,
        filename,
        id: item.id,
        titulo: item.titulo,
        autor: item.autor,
        licencia: item.licencia,
        fuente: item.fuente,
        url_original: item.url,
        width,
        height,
        sizeBytes: bytes.byteLength,
        bytes,
      });
      totalBytes += bytes.byteLength;
    } catch {
      // Si una imagen remota puntual falla por CORS o 404, seguimos con el resto sin frenar el lote
    }
  }

  onProgress?.(items.length, items.length, 'Guardando en IndexedDB...');

  if (packed.length === 0) {
    throw new Error('No se pudo comprimir ninguna lámina en el navegador.');
  }

  const pack: LocalStoryPack = {
    draftId,
    createdAt: new Date().toISOString(),
    totalBytes,
    laminas: packed,
  };

  await saveLocalPack(pack);
  return pack;
}

export function buildStoryZipBlob(params: {
  piece: {
    id: string;
    slug: string;
    titulo: string;
    subtitulo?: string | null;
    coleccion: string;
    cuerpo_markdown: string;
    aparato_critico_json?: string | null;
  };
  pielEditorial: string;
  formato: 'epub' | 'pdf';
  pack: LocalStoryPack;
}): Blob {
  const { piece, pielEditorial, formato, pack } = params;

  const laminasSection = pack.laminas
    .map(
      (l) =>
        `![${l.titulo}](imagenes/${l.filename})\n*${l.titulo} — ${l.autor} (${l.licencia})*`
    )
    .join('\n\n');

  const markdownFinal = `${piece.cuerpo_markdown.trim()}\n\n---\n\n## Láminas Curadas\n\n${laminasSection}\n`;

  let aparatoCritico: any = null;
  try {
    aparatoCritico = piece.aparato_critico_json ? JSON.parse(piece.aparato_critico_json) : null;
  } catch {}

  const manifest = {
    version: '1.0',
    pieza_id: piece.id,
    slug: piece.slug,
    titulo: piece.titulo,
    subtitulo: piece.subtitulo || '',
    coleccion: piece.coleccion,
    autor: 'Xavier Benítez',
    editorial: 'The Great Puzzle Project',
    estilo_visual: pielEditorial,
    formato,
    generado_en: new Date().toISOString(),
    laminas: pack.laminas.map((l) => ({
      orden: l.index,
      archivo: `imagenes/${l.filename}`,
      titulo: l.titulo,
      autor: l.autor,
      licencia: l.licencia,
      fuente: l.fuente,
      url_original: l.url_original,
      ancho: l.width,
      alto: l.height,
      bytes: l.sizeBytes,
    })),
  };

  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'relato.md': strToU8(markdownFinal),
    'relato.json': strToU8(
      JSON.stringify(
        {
          id: piece.id,
          slug: piece.slug,
          titulo: piece.titulo,
          subtitulo: piece.subtitulo || '',
          coleccion: piece.coleccion,
          cuerpo_markdown: markdownFinal,
          aparato_critico: aparatoCritico,
        },
        null,
        2
      )
    ),
  };

  for (const lam of pack.laminas) {
    files[`imagenes/${lam.filename}`] = lam.bytes;
  }

  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' });
}
