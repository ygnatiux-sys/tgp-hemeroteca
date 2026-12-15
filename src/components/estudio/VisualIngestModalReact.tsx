// src/components/estudio/VisualIngestModalReact.tsx
// Modal unificado @visual y @wiki con Radix UI Dialog + Tabs
// - Pestaña 1: Subir Local (.WebP client-side) + Google Drive/Photos
// - Pestaña 2: Motor @wiki (Wikimedia Commons 1600px, $0 tokens) + Espejar a R2 + D1
// - Pestaña 3: Catálogo R2 (evidencia_visual) + Abrir en OpenSeadragon / Insertar / Portada

import React, { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { openGooglePicker } from '../../lib/google-picker';
import type { EvidenciaItem } from './OpenSeadragonViewer';

interface WikiCandidate {
  title: string;
  url: string;
  thumbUrl: string;
  descriptionUrl: string;
  author: string;
  license: string;
  description: string;
  width: number;
  height: number;
}

interface Props {
  open: boolean;
  initialTab?: 'upload' | 'wiki' | 'catalog';
  initialWikiQuery?: string;
  piezaId: string;
  evidencias: EvidenciaItem[];
  onRefreshEvidencias: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
  onUploaded: (evidencia: EvidenciaItem, updatedPiece: any) => void;
  onInsertMarkdown: (evidencia: EvidenciaItem) => void;
  onInspectZoom: (evidencia: EvidenciaItem) => void;
}

async function compressToWebp(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = imgUrl;
    });
    const maxW = 1920;
    const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Fallo conversión WebP'))), 'image/webp', 0.86);
    });
    return { blob, width: w, height: h };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export const VisualIngestModalReact: React.FC<Props> = ({
  open,
  initialTab = 'upload',
  initialWikiQuery = '',
  piezaId,
  evidencias,
  onRefreshEvidencias,
  onOpenChange,
  onUploaded,
  onInsertMarkdown,
  onInspectZoom,
}) => {
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [setAsHero, setSetAsHero] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estado Motor @wiki
  const [wikiQuery, setWikiQuery] = useState(initialWikiQuery || 'Gobekli Tepe');
  const [wikiEnglish, setWikiEnglish] = useState('');
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiItems, setWikiItems] = useState<WikiCandidate[]>([]);
  const [mirroringUrl, setMirroringUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      if (initialWikiQuery) {
        setWikiQuery(initialWikiQuery);
        runWikiSearch(initialWikiQuery);
      }
      onRefreshEvidencias();
    }
  }, [open, initialTab, initialWikiQuery]);

  async function uploadFile(file: File, origen: 'local' | 'fotos' | 'drive' = 'local') {
    setUploading(true);
    setErrorMsg(null);
    try {
      let uploadBlob: Blob = file;
      let width = 0;
      let height = 0;
      let fileName = file.name;
      if (file.type.startsWith('image/') && !file.type.includes('svg')) {
        try {
          const conv = await compressToWebp(file);
          uploadBlob = conv.blob;
          width = conv.width;
          height = conv.height;
          fileName = file.name.replace(/\.[^.]+$/, '') + '.webp';
        } catch {}
      }

      const fd = new FormData();
      fd.append('file', uploadBlob, fileName);
      fd.append('origen', origen);
      fd.append('alt_text', file.name.replace(/\.[^.]+$/, ''));
      fd.append('pieza_id', piezaId);
      fd.append('set_as_hero', String(setAsHero));
      if (width) fd.append('ancho_px', String(width));
      if (height) fd.append('alto_px', String(height));

      const res = await fetch('/api/estudio/visual', { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Fallo al subir a R2');
      await onRefreshEvidencias();
      onUploaded(data.evidencia, data.piece);
      setActiveTab('catalog');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error subiendo evidencia visual.');
    } finally {
      setUploading(false);
    }
  }

  function handleGooglePicker() {
    setPickerLoading(true);
    setErrorMsg(null);
    openGooglePicker({
      onSelect: (file: File) => {
        setPickerLoading(false);
        uploadFile(file, 'fotos');
      },
      onError: (err) => {
        setPickerLoading(false);
        if (!['PICKER_RENDERED', 'PICKER_CLOSED', 'PICKER_TIMEOUT'].includes(err.message)) {
          setErrorMsg(`Google Picker: ${err.message}`);
        }
      },
    });
  }

  async function runWikiSearch(overrideQuery?: string) {
    const q = (overrideQuery ?? wikiQuery).trim();
    if (!q || wikiLoading) return;
    setWikiLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/estudio/wiki?q=${encodeURIComponent(q)}&limit=18`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error consultando Wikimedia Commons');
      setWikiEnglish(data.searchTermEnglish || q);
      setWikiItems(data.items || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Fallo en búsqueda @wiki.');
    } finally {
      setWikiLoading(false);
    }
  }

  async function mirrorWikiToR2(item: WikiCandidate) {
    if (mirroringUrl) return;
    setMirroringUrl(item.url);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/estudio/visual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceUrl: item.url,
          origen: 'wikimedia',
          fuente_original_url: item.descriptionUrl || item.url,
          licencia: item.license || 'Wikimedia Commons CC',
          atribucion: item.author || 'Wikimedia Commons',
          alt_text: item.title || 'Imagen patrimonial Wikimedia',
          caption_editorial: item.description || item.title || '',
          ancho_px: item.width,
          alto_px: item.height,
          pieza_id: piezaId,
          set_as_hero: setAsHero,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error espejando imagen a R2');
      await onRefreshEvidencias();
      onUploaded(data.evidencia, data.piece);
      setActiveTab('catalog');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Fallo espejando imagen Wikimedia.');
    } finally {
      setMirroringUrl(null);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-3xl max-h-[86vh] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-[#1E1F20] border border-white/10 shadow-2xl flex flex-col overflow-hidden text-[#E3E3E3] outline-none">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#A8C7FA]">
                @visual · @wiki · Cloudflare R2 + evidencia_visual
              </div>
              <Dialog.Title className="text-sm font-medium text-white">
                Ingesta Visual y Archivo Patrimonial
              </Dialog.Title>
            </div>
            <Dialog.Close className="w-8 h-8 rounded-full hover:bg-[#282A2C] text-[#9AA0A6] hover:text-white flex items-center justify-center cursor-pointer">
              ✕
            </Dialog.Close>
          </div>

          <Tabs.Root value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
            <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
              <Tabs.List className="flex items-center gap-1.5 bg-[#131314] p-1 rounded-full border border-white/[0.06]">
                <Tabs.Trigger
                  value="upload"
                  className="px-3 py-1 rounded-full text-xs cursor-pointer transition data-[state=active]:bg-[#282A2C] data-[state=active]:text-[#A8C7FA] text-[#9AA0A6]"
                >
                  Subir / Drive
                </Tabs.Trigger>
                <Tabs.Trigger
                  value="wiki"
                  className="px-3 py-1 rounded-full text-xs cursor-pointer transition data-[state=active]:bg-[#282A2C] data-[state=active]:text-[#A8C7FA] text-[#9AA0A6]"
                >
                  @wiki 1600px ($0)
                </Tabs.Trigger>
                <Tabs.Trigger
                  value="catalog"
                  className="px-3 py-1 rounded-full text-xs cursor-pointer transition data-[state=active]:bg-[#282A2C] data-[state=active]:text-[#A8C7FA] text-[#9AA0A6]"
                >
                  Catálogo D1 ({evidencias.length})
                </Tabs.Trigger>
              </Tabs.List>

              <label className="inline-flex items-center gap-2 text-[11px] text-[#C4C7C5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={setAsHero}
                  onChange={(e) => setSetAsHero(e.target.checked)}
                  className="accent-[#A8C7FA]"
                />
                <span>Fijar como portada (`heroImage`)</span>
              </label>
            </div>

            {errorMsg && (
              <div className="mx-5 mt-3 p-2.5 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5">
              {/* TAB 1: SUBIR LOCAL + GOOGLE DRIVE/FOTOS */}
              <Tabs.Content value="upload" className="space-y-4 outline-none">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadFile(f, 'local');
                  }}
                />
                <div className="p-6 rounded-2xl border border-dashed border-white/15 bg-[#131314] text-center space-y-3">
                  <div className="text-xs text-[#C4C7C5]">
                    Las imágenes locales se convierten a <strong>.WebP</strong> (máx. 1920px) en tu navegador antes de subir a R2.
                  </div>
                  <div className="flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold cursor-pointer transition disabled:opacity-50"
                    >
                      {uploading ? 'Subiendo a R2...' : 'Seleccionar archivo local'}
                    </button>
                    <button
                      type="button"
                      disabled={uploading || pickerLoading}
                      onClick={handleGooglePicker}
                      className="px-4 py-2 rounded-full bg-[#282A2C] hover:bg-[#33363A] border border-white/10 text-xs text-white cursor-pointer transition disabled:opacity-50"
                    >
                      {pickerLoading ? 'Abriendo Google Photos...' : 'Google Drive / Photos'}
                    </button>
                  </div>
                </div>
              </Tabs.Content>

              {/* TAB 2: MOTOR @WIKI 1600PX */}
              <Tabs.Content value="wiki" className="space-y-4 outline-none">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runWikiSearch();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={wikiQuery}
                    onChange={(e) => setWikiQuery(e.target.value)}
                    placeholder="Buscar patrimonio en Wikimedia Commons (ej: Göbekli Tepe, Saqqara, Tiwanaku)..."
                    className="flex-1 px-3.5 py-2 rounded-full bg-[#131314] border border-white/10 text-xs text-white outline-none focus:border-[#A8C7FA]/50"
                  />
                  <button
                    type="submit"
                    disabled={wikiLoading}
                    className="px-4 py-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold cursor-pointer transition disabled:opacity-50"
                  >
                    {wikiLoading ? 'Buscando...' : 'Buscar 1600px'}
                  </button>
                </form>

                {wikiEnglish && (
                  <div className="text-[11px] font-mono text-[#9AA0A6]">
                    Wikidata query: <span className="text-[#A8C7FA]">{wikiEnglish}</span> · {wikiItems.length} láminas aptas
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {wikiItems.map((item) => (
                    <div
                      key={item.url}
                      className="rounded-xl bg-[#131314] border border-white/[0.08] overflow-hidden flex flex-col"
                    >
                      <div className="aspect-[4/3] bg-black overflow-hidden">
                        <img src={item.thumbUrl} alt={item.title} loading="lazy" className="w-full h-full object-cover" />
                      </div>
                      <div className="p-2.5 space-y-1.5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="text-[11px] font-medium text-white line-clamp-1">{item.title}</div>
                          <div className="text-[10px] font-mono text-[#9AA0A6] truncate">
                            {item.width}×{item.height} · {item.license}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(mirroringUrl)}
                          onClick={() => mirrorWikiToR2(item)}
                          className="w-full py-1.5 rounded-lg bg-[#004A77] hover:bg-[#005B94] text-[10px] text-[#C2E7FF] font-medium cursor-pointer transition disabled:opacity-50"
                        >
                          {mirroringUrl === item.url ? 'Espejando a R2...' : 'Espejar a R2 + D1'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </Tabs.Content>

              {/* TAB 3: CATÁLOGO D1 evidencia_visual */}
              <Tabs.Content value="catalog" className="space-y-3 outline-none">
                {evidencias.length === 0 ? (
                  <div className="text-xs text-[#9AA0A6] py-8 text-center">
                    Todavía no hay láminas en `evidencia_visual`. Subí una imagen o buscá en `@wiki`.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {evidencias.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl bg-[#131314] border border-white/[0.08] overflow-hidden flex flex-col"
                      >
                        <div className="aspect-[4/3] bg-black overflow-hidden">
                          <img src={ev.url_publica} alt={ev.alt_text} loading="lazy" className="w-full h-full object-cover" />
                        </div>
                        <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between">
                          <div>
                            <div className="text-[11px] font-medium text-white truncate">{ev.alt_text}</div>
                            <div className="text-[10px] font-mono text-[#9AA0A6] truncate">
                              {ev.origen} · {ev.licencia || 'R2'}
                            </div>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInsertMarkdown(ev)}
                              className="flex-1 py-1 rounded-lg bg-[#282A2C] hover:bg-[#34373B] text-[10px] text-[#A8C7FA] cursor-pointer"
                            >
                              Insertar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onInspectZoom(ev);
                                onOpenChange(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#004A77] hover:bg-[#005B94] text-[10px] text-[#C2E7FF] cursor-pointer"
                              title="Abrir en zoom profundo OpenSeadragon"
                            >
                              Zoom
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Tabs.Content>
            </div>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
