// src/components/estudio/MesaDeLuzView.tsx
// Mesa de Luz 2027 (UI Editorial Contemporánea, cero pills ruidosas ni barras fijas):
// - Carga automática de láminas del borrador (Nivel 1: URL en D1 / Nivel 2: .WebP en R2) + búsqueda Wikimedia Commons.
// - Micro-indicadores silenciosos en esquina + Radix Tooltip al hacer hover.
// - Floating Selection Dock inferior (oculto con 0 seleccionadas) con Split Button unificado:
//   1. Curar en D1 (rápido, sin descargar binarios)
//   2. Archivar .WebP en R2 (permanente, promociona D1 sin duplicar)
//   3. Preparar Relato Local (comprime en navegador -> IndexedDB para tarjeta HITL del Copiloto).

import React, { useEffect, useMemo, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { EvidenciaItem } from './OpenSeadragonViewer';
import {
  compressUrlToWebpBytes,
  prepareLocalStoryPack,
  type LocalLaminaInput,
  type LocalStoryPack,
} from '../../lib/estudio-pack-local';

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

interface UnifiedCard {
  key: string;
  evidenciaId?: string;
  r2Key?: string;
  thumbUrl: string;
  fullUrl: string;
  titulo: string;
  autor: string;
  licencia: string;
  fuente: string;
  ancho: number | null;
  alto: number | null;
  status: 'archivada_r2' | 'curada_externa' | 'candidata_wiki';
  piezaId?: string | null;
  rawEvidencia?: EvidenciaItem;
}

type DockAction = 'curar_d1' | 'archivar_r2' | 'preparar_local';

interface Props {
  piezaId: string;
  evidencias: EvidenciaItem[];
  localPack: LocalStoryPack | null;
  showHero?: boolean;
  pieceTitle?: string;
  pieceMarkdown?: string;
  onSaveMarkdown?: (nextMarkdown: string) => Promise<void>;
  onPolishSegment?: (segmentIndex: number, segmentText: string) => void;
  onRefreshEvidencias: () => Promise<void>;
  onPackReady: (pack: LocalStoryPack) => void;
  onInspectZoom: (ev: EvidenciaItem) => void;
  onExportDocx?: () => void;
  onStatusMessage: (msg: string) => void;
}

const ACTION_META: Record<DockAction, { label: string; hint: string }> = {
  curar_d1: {
    label: 'Curar en D1',
    hint: 'Guarda URLs y metadatos en D1 sin bajar binarios',
  },
  archivar_r2: {
    label: 'Archivar .WebP en R2',
    hint: 'Archivo permanente en R2 (promociona D1 sin duplicar)',
  },
  preparar_local: {
    label: 'Preparar Relato Local',
    hint: 'Comprime a .WebP en tu navegador → IndexedDB',
  },
};

export const MesaDeLuzView: React.FC<Props> = ({
  piezaId,
  evidencias,
  localPack,
  showHero = false,
  pieceTitle = '',
  pieceMarkdown = '',
  onSaveMarkdown,
  onPolishSegment,
  onRefreshEvidencias,
  onPackReady,
  onInspectZoom,
  onExportDocx,
  onStatusMessage,
}) => {
  const [tab, setTab] = useState<'borrador' | 'wikimedia' | 'boveda'>('borrador');
  const [focusBentoMode, setFocusBentoMode] = useState(false);
  const [bentoSegments, setBentoSegments] = useState<string[]>([]);
  const [savingBento, setSavingBento] = useState(false);

  // Agrupar el relato en tramos de máximo 2 párrafos para lectura/edición Bento clara
  useEffect(() => {
    const paragraphs = String(pieceMarkdown || '')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const grouped: string[] = [];
    for (let i = 0; i < paragraphs.length; i += 2) {
      grouped.push(paragraphs.slice(i, i + 2).join('\n\n'));
    }
    setBentoSegments(grouped);
  }, [pieceMarkdown, piezaId]);

  async function persistBentoSegments(nextSegments: string[]) {
    setBentoSegments(nextSegments);
    if (!onSaveMarkdown) return;
    setSavingBento(true);
    try {
      await onSaveMarkdown(nextSegments.map((s) => s.trim()).filter(Boolean).join('\n\n'));
    } finally {
      setSavingBento(false);
    }
  }

  function moveBentoSegment(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= bentoSegments.length) return;
    const next = [...bentoSegments];
    [next[idx], next[target]] = [next[target], next[idx]];
    persistBentoSegments(next);
  }
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroAutoplay, setHeroAutoplay] = useState(true);
  const [customHeroKeys, setCustomHeroKeys] = useState<string[] | null>(null);
  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiLimit, setWikiLimit] = useState<40 | 12 | 3>(12);
  const [cardFilter, setCardFilter] = useState<'all' | 'cc0' | 'landscape'>('all');
  const [optionsPopoverOpen, setOptionsPopoverOpen] = useState(false);
  const [wikiEnglish, setWikiEnglish] = useState('');
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiItems, setWikiItems] = useState<WikiCandidate[]>([]);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [dockAction, setDockAction] = useState<DockAction>('curar_d1');
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);

  // Al cambiar de borrador, limpiamos la selección
  useEffect(() => {
    setSelectedKeys(new Set());
  }, [piezaId]);

  const draftCards = useMemo<UnifiedCard[]>(() => {
    return evidencias
      .filter((ev) => !piezaId || ev.pieza_id === piezaId)
      .map((ev) => {
        const isR2 = ev.estado !== 'curada_externa' && ev.r2_key && !ev.r2_key.startsWith('ext:');
        const previewSrc = isR2 && ev.r2_key
          ? `/api/estudio/media?key=${encodeURIComponent(ev.r2_key)}`
          : ev.url_publica;
        return {
          key: ev.id,
          evidenciaId: ev.id,
          r2Key: ev.r2_key,
          thumbUrl: previewSrc,
          fullUrl: ev.fuente_original_url || ev.url_publica,
          titulo: ev.alt_text || 'Lámina documental',
          autor: ev.atribucion || 'Archivo TGP',
          licencia: ev.licencia || 'CC0 / Archivo TGP',
          fuente: ev.origen || 'wikimedia',
          ancho: ev.ancho_px || null,
          alto: ev.alto_px || null,
          status: isR2 ? 'archivada_r2' : 'curada_externa',
          piezaId: ev.pieza_id,
          rawEvidencia: ev,
        };
      });
  }, [evidencias, piezaId]);

  const vaultCards = useMemo<UnifiedCard[]>(() => {
    return evidencias.map((ev) => {
      const isR2 = ev.estado !== 'curada_externa' && ev.r2_key && !ev.r2_key.startsWith('ext:');
      const previewSrc = isR2 && ev.r2_key
        ? `/api/estudio/media?key=${encodeURIComponent(ev.r2_key)}`
        : ev.url_publica;
      return {
        key: ev.id,
        evidenciaId: ev.id,
        r2Key: ev.r2_key,
        thumbUrl: previewSrc,
        fullUrl: ev.fuente_original_url || ev.url_publica,
        titulo: ev.alt_text || 'Lámina documental',
        autor: ev.atribucion || 'Archivo TGP',
        licencia: ev.licencia || 'CC0 / Archivo TGP',
        fuente: ev.origen || 'wikimedia',
        ancho: ev.ancho_px || null,
        alto: ev.alto_px || null,
        status: isR2 ? 'archivada_r2' : 'curada_externa',
        piezaId: ev.pieza_id,
        rawEvidencia: ev,
      };
    });
  }, [evidencias]);

  // Mapeo rápido de URLs ya guardadas en D1/R2 para reflejar su estado real incluso en resultados de Wikimedia
  const savedByUrl = useMemo(() => {
    const map = new Map<string, EvidenciaItem>();
    for (const ev of evidencias) {
      if (ev.fuente_original_url) map.set(ev.fuente_original_url, ev);
      if (ev.url_publica) map.set(ev.url_publica, ev);
    }
    return map;
  }, [evidencias]);

  const wikiCards = useMemo<UnifiedCard[]>(() => {
    return wikiItems.map((item, idx) => {
      const existing = savedByUrl.get(item.url);
      const isR2 =
        existing && existing.estado !== 'curada_externa' && existing.r2_key && !existing.r2_key.startsWith('ext:');
      return {
        key: existing?.id || `wiki_${idx}_${item.url}`,
        evidenciaId: existing?.id,
        r2Key: existing?.r2_key,
        thumbUrl: item.thumbUrl || item.url,
        fullUrl: item.url,
        titulo: item.title,
        autor: item.author || 'Wikimedia Commons',
        licencia: item.license || 'CC BY-SA / Public Domain',
        fuente: 'wikimedia',
        ancho: item.width || null,
        alto: item.height || null,
        status: isR2 ? 'archivada_r2' : existing ? 'curada_externa' : 'candidata_wiki',
        rawEvidencia: existing,
      };
    });
  }, [wikiItems, savedByUrl]);

  const rawVisibleCards = tab === 'borrador' ? draftCards : tab === 'wikimedia' ? wikiCards : vaultCards;

  const visibleCards = useMemo(() => {
    const filtered = rawVisibleCards.filter((c) => {
      if (cardFilter === 'cc0') return /\b(cc0|public domain|pd|pdm)\b/i.test(c.licencia || '');
      if (cardFilter === 'landscape') return (c.ancho || 0) > (c.alto || 0);
      return true;
    });
    return filtered.slice(0, wikiLimit);
  }, [rawVisibleCards, cardFilter, wikiLimit]);

  const heroCards = useMemo(() => {
    if (customHeroKeys && customHeroKeys.length > 0) {
      const map = new Map<string, UnifiedCard>();
      for (const c of [...draftCards, ...wikiCards, ...vaultCards]) map.set(c.key, c);
      const custom = customHeroKeys.map((k) => map.get(k)).filter((c): c is UnifiedCard => Boolean(c));
      if (custom.length > 0) return custom;
    }
    return visibleCards;
  }, [customHeroKeys, draftCards, wikiCards, vaultCards, visibleCards]);

  useEffect(() => {
    if (!showHero || !heroAutoplay || heroCards.length <= 1) return;
    const id = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % heroCards.length);
    }, 4800);
    return () => window.clearInterval(id);
  }, [showHero, heroAutoplay, heroCards.length]);

  const selectedCards = useMemo(() => {
    const all = new Map<string, UnifiedCard>();
    for (const c of [...draftCards, ...wikiCards, ...vaultCards]) {
      all.set(c.key, c);
    }
    return Array.from(selectedKeys)
      .map((k) => all.get(k))
      .filter((c): c is UnifiedCard => Boolean(c));
  }, [selectedKeys, draftCards, wikiCards, vaultCards]);

  async function runWikiSearch(e?: React.FormEvent, overrideLimit?: 40 | 12 | 3) {
    if (e) e.preventDefault();
    const q = wikiQuery.trim() || 'Saqqara pyramid';
    if (!wikiQuery.trim()) setWikiQuery(q);
    const effectiveLimit = overrideLimit ?? wikiLimit;
    setTab('wikimedia');
    setWikiLoading(true);
    setWikiEnglish('');
    setOptionsPopoverOpen(false);
    try {
      const res = await fetch(`/api/estudio/wiki?q=${encodeURIComponent(q)}&limit=${effectiveLimit}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error buscando en Wikimedia Commons');
      setWikiItems(data.items || []);
      setWikiEnglish(data.englishQuery || data.searchTermEnglish || '');
      setCustomHeroKeys(null);
      setHeroIdx(0);
    } catch (err: any) {
      onStatusMessage(`⚠️ ${err?.message || 'Error consultando Wikimedia'}`);
    } finally {
      setWikiLoading(false);
    }
  }

  function copySelectedMarkdown() {
    const target = selectedCards.length > 0 ? selectedCards : visibleCards.slice(0, 12);
    if (target.length === 0) return;
    const md = target
      .map((c) => `![${c.titulo}](${c.fullUrl})\n*${c.titulo} — ${c.autor} (${c.licencia})*`)
      .join('\n\n');
    navigator.clipboard?.writeText(md).then(
      () => onStatusMessage(`Markdown copiado (${target.length} láminas con créditos y licencias).`),
      () => onStatusMessage('⚠️ No se pudo acceder al portapapeles.')
    );
    setOptionsPopoverOpen(false);
  }

  function toggleCard(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function executeDockAction(action: DockAction) {
    if (selectedCards.length === 0 || busy) return;
    setMenuOpen(false);
    setBusy(true);

    try {
      if (action === 'curar_d1') {
        setProgressLabel(`Curando ${selectedCards.length} láminas en D1...`);
        const res = await fetch('/api/estudio/visual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'curar_d1',
            pieza_id: piezaId || null,
            items: selectedCards.map((c) => ({
              url_original: c.fullUrl,
              titulo: c.titulo,
              autor: c.autor,
              licencia: c.licencia,
              ancho: c.ancho,
              alto: c.alto,
              fuente: c.fuente,
            })),
          }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || 'Fallo al guardar curaduría en D1');
        await onRefreshEvidencias();
        setSelectedKeys(new Set());
        onStatusMessage(
          `Curaduría D1 lista: ${data.inserted} nuevas, ${data.updated} vinculadas sin duplicar.`
        );
      } else if (action === 'archivar_r2') {
        let archived = 0;
        let promoted = 0;
        for (let i = 0; i < selectedCards.length; i++) {
          const card = selectedCards[i];
          setProgressLabel(`Archivando .WebP en R2 (${i + 1}/${selectedCards.length})...`);
          try {
            // Intentamos comprimir a .WebP en el navegador; si CORS impide Canvas, cae al espejo server-side
            let uploaded = false;
            try {
              const { bytes, width, height } = await compressUrlToWebpBytes(card.fullUrl, card.r2Key);
              const form = new FormData();
              form.append(
                'file',
                new Blob([bytes.buffer as ArrayBuffer], { type: 'image/webp' }),
                `${card.titulo.slice(0, 40)}.webp`
              );
              form.append('origen', card.fuente);
              form.append('fuente_original_url', card.fullUrl);
              form.append('alt_text', card.titulo);
              form.append('caption_editorial', card.titulo);
              form.append('licencia', card.licencia);
              form.append('atribucion', card.autor);
              form.append('ancho_px', String(width));
              form.append('alto_px', String(height));
              if (piezaId) form.append('pieza_id', piezaId);
              if (card.evidenciaId) form.append('evidencia_id', card.evidenciaId);
              form.append('set_as_hero', i === 0 && draftCards.length === 0 ? 'true' : 'false');

              const res = await fetch('/api/estudio/visual', { method: 'POST', body: form });
              const data = await res.json();
              if (data.ok) {
                uploaded = true;
                archived++;
                if (data.promoted) promoted++;
              }
            } catch {}

            if (!uploaded) {
              const res = await fetch('/api/estudio/visual', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  sourceUrl: card.fullUrl,
                  fuente_original_url: card.fullUrl,
                  origen: card.fuente,
                  alt_text: card.titulo,
                  caption_editorial: card.titulo,
                  licencia: card.licencia,
                  atribucion: card.autor,
                  ancho_px: card.ancho,
                  alto_px: card.alto,
                  pieza_id: piezaId || null,
                  evidencia_id: card.evidenciaId || null,
                  set_as_hero: i === 0 && draftCards.length === 0,
                }),
              });
              const data = await res.json();
              if (data.ok) {
                archived++;
                if (data.promoted) promoted++;
              }
            }
          } catch {}
        }

        await onRefreshEvidencias();
        setSelectedKeys(new Set());
        onStatusMessage(
          `R2 actualizado: ${archived} láminas archivadas (${promoted} promocionadas desde URL D1 sin duplicados).`
        );
      } else if (action === 'preparar_local') {
        if (!piezaId) {
          throw new Error('Creá o abrí un borrador antes de preparar un relato local.');
        }
        const inputs: LocalLaminaInput[] = selectedCards.map((c) => ({
          id: c.evidenciaId || c.key,
          url: c.fullUrl,
          r2Key: c.r2Key,
          titulo: c.titulo,
          autor: c.autor,
          licencia: c.licencia,
          fuente: c.fuente,
          ancho: c.ancho,
          alto: c.alto,
        }));
        const pack = await prepareLocalStoryPack(piezaId, inputs, (done, total, title) => {
          setProgressLabel(`Comprimiendo .WebP (${done}/${total}) · ${title.slice(0, 28)}`);
        });
        onPackReady(pack);
        setSelectedKeys(new Set());
        const kb = Math.round(pack.totalBytes / 1024);
        onStatusMessage(
          `Relato local listo en IndexedDB: ${pack.laminas.length} láminas (${kb} KB). Confirmá EPUB o PDF en el Copiloto.`
        );
      }
    } catch (err: any) {
      onStatusMessage(`⚠️ ${err?.message || 'No se pudo completar la acción'}`);
    } finally {
      setBusy(false);
      setProgressLabel(null);
    }
  }

  return (
    <Tooltip.Provider delayDuration={180}>
      <div className="relative h-full flex flex-col bg-[#0E0F10] text-[#E3E3E3] overflow-hidden">
        {/* Cabecera editorial minimalista (1px border, sin barras de botones estáticas) */}
        <div className="shrink-0 px-5 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <h2 className="text-xs font-medium tracking-[0.14em] uppercase text-[#C4C7C5]">
              Mesa de Luz
            </h2>
            <nav className="flex items-center gap-1 border-l border-white/[0.08] pl-4 text-xs">
              <button
                type="button"
                onClick={() => setTab('borrador')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  tab === 'borrador'
                    ? 'bg-white/[0.08] text-white'
                    : 'text-[#8E918F] hover:text-[#E3E3E3]'
                }`}
              >
                Borrador ({draftCards.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('wikimedia')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  tab === 'wikimedia'
                    ? 'bg-white/[0.08] text-white'
                    : 'text-[#8E918F] hover:text-[#E3E3E3]'
                }`}
              >
                Wikimedia ({wikiCards.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('boveda')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  tab === 'boveda'
                    ? 'bg-white/[0.08] text-white'
                    : 'text-[#8E918F] hover:text-[#E3E3E3]'
                }`}
              >
                Bóveda ({vaultCards.length})
              </button>
            </nav>
          </div>

          <form onSubmit={(e) => runWikiSearch(e)} className="relative flex items-center gap-2 min-w-[260px] flex-1 max-w-md">
            <input
              type="text"
              value={wikiQuery}
              onChange={(e) => setWikiQuery(e.target.value)}
              placeholder="Buscar en Wikimedia Commons (Soma-Wiki Gold)..."
              className="w-full bg-transparent border border-white/[0.10] focus:border-white/[0.28] rounded-md px-3 py-1.5 text-xs text-[#E3E3E3] placeholder-[#6E7072] outline-none transition"
            />
            <button
              type="submit"
              disabled={wikiLoading}
              className="px-3 py-1.5 rounded-md border border-white/[0.12] hover:border-white/[0.28] text-xs text-[#E3E3E3] disabled:opacity-40 cursor-pointer transition shrink-0"
            >
              {wikiLoading ? '...' : `Buscar (${wikiLimit})`}
            </button>

            {/* Botón minimalista ( ? ) que despliega opciones de búsqueda (40 / 12 / 3 Hero WOW), filtros y widgets */}
            <button
              type="button"
              onClick={() => setOptionsPopoverOpen((v) => !v)}
              title="Opciones de búsqueda (40 / 12 / 3 Hero WOW), filtros y widgets"
              className={`w-7 h-7 rounded-full border text-xs font-mono flex items-center justify-center shrink-0 cursor-pointer transition ${
                optionsPopoverOpen
                  ? 'border-[#A8C7FA]/60 text-[#A8C7FA] bg-white/[0.06]'
                  : 'border-white/[0.12] text-[#8E918F] hover:text-white hover:border-white/[0.25]'
              }`}
            >
              ?
            </button>

            {optionsPopoverOpen && (
              <div className="absolute right-0 top-10 w-72 rounded-xl bg-[#18191C]/95 backdrop-blur-md border border-white/[0.12] shadow-2xl p-3.5 z-50 space-y-3 text-xs">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E918F] mb-1.5">
                    Modo de búsqueda Soma-Wiki Gold
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { n: 40 as const, label: '40 Lote' },
                      { n: 12 as const, label: '12 Top' },
                      { n: 3 as const, label: '3 Hero' },
                    ]).map((opt) => (
                      <button
                        key={opt.n}
                        type="button"
                        onClick={() => {
                          setWikiLimit(opt.n);
                          setHeroIdx(0);
                          if (wikiQuery.trim() || tab === 'wikimedia') {
                            runWikiSearch(undefined, opt.n);
                          } else {
                            setOptionsPopoverOpen(false);
                          }
                        }}
                        className={`px-2 py-1.5 rounded-md border text-[11px] cursor-pointer transition ${
                          wikiLimit === opt.n
                            ? 'border-[#A8C7FA]/60 bg-white/[0.08] text-white font-medium'
                            : 'border-white/[0.08] text-[#9AA0A6] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-white/[0.07] pt-2.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E918F] mb-1.5">
                    Filtro de grilla
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([
                      { id: 'all' as const, label: 'Todas' },
                      { id: 'cc0' as const, label: 'Solo CC0' },
                      { id: 'landscape' as const, label: 'Panorámicas' },
                    ]).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCardFilter(f.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] cursor-pointer transition ${
                          cardFilter === f.id
                            ? 'bg-white/[0.12] text-white'
                            : 'text-[#8E918F] hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-white/[0.07] pt-2.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E918F] mb-1.5">
                    Selección rápida
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedKeys(new Set(visibleCards.slice(0, 12).map((c) => c.key)));
                        setOptionsPopoverOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-md border border-white/[0.08] text-[11px] text-[#C4C7C5] hover:text-white cursor-pointer"
                    >
                      Top 12
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedKeys(new Set(visibleCards.map((c) => c.key)));
                        setOptionsPopoverOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-md border border-white/[0.08] text-[11px] text-[#C4C7C5] hover:text-white cursor-pointer"
                    >
                      Todas
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedKeys(new Set());
                        setOptionsPopoverOpen(false);
                      }}
                      className="px-2.5 py-1 rounded-md border border-white/[0.08] text-[11px] text-[#8E918F] hover:text-white cursor-pointer"
                    >
                      Limpiar
                    </button>
                  </div>
                </div>

                <div className="border-t border-white/[0.07] pt-2.5 space-y-1">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E918F] mb-1">
                    Widgets editoriales
                  </div>
                  {showHero && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedCards.length > 0) {
                          setCustomHeroKeys(selectedCards.map((c) => c.key));
                          setHeroIdx(0);
                          onStatusMessage(`Hero actualizado con ${selectedCards.length} láminas seleccionadas.`);
                        } else {
                          setCustomHeroKeys(null);
                          onStatusMessage('Hero restaurado a la vista actual.');
                        }
                        setOptionsPopoverOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-white/[0.06] text-[#E3E3E3] cursor-pointer transition"
                    >
                      Empujar selección al Hero monumental
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={copySelectedMarkdown}
                    className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-white/[0.06] text-[#E3E3E3] cursor-pointer transition"
                  >
                    Copiar Markdown con licencias
                  </button>
                  {onExportDocx && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportDocx();
                        setOptionsPopoverOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-white/[0.06] text-[#E3E3E3] cursor-pointer transition"
                    >
                      Exportar Soma-Wiki (.DOCX)
                    </button>
                  )}
                </div>

                <div className="border-t border-white/[0.07] pt-2 text-[10px] text-[#747775] flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#A8C7FA]" /> R2 permanente
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E5C158]" /> URL D1
                  </span>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* Sub-línea informativa silenciosa solo si hay búsqueda traducida o paquete IndexedDB activo */}
        {(wikiEnglish || localPack || progressLabel) && (
          <div className="shrink-0 px-5 py-1.5 border-b border-white/[0.04] flex items-center justify-between text-[11px] text-[#8E918F] font-mono">
            <span>
              {progressLabel
                ? progressLabel
                : wikiEnglish && tab === 'wikimedia'
                  ? `Consulta archivística EN: ${wikiEnglish}`
                  : ''}
            </span>
            {localPack && (
              <span className="text-[#A8C7FA]">
                Paquete local listo · {localPack.laminas.length} láminas (
                {Math.round(localPack.totalBytes / 1024)} KB)
              </span>
            )}
          </div>
        )}

        {/* Grilla editorial limpia (+ Hero monumental 82vh cuando showHero = true en Revistero Visual 2026) */}
        <div className="flex-1 overflow-y-auto pb-24">
          {showHero && heroCards.length > 0 && (() => {
            const safeIdx = heroIdx % heroCards.length;
            const activeHero = heroCards[safeIdx];
            return (
              <section className="relative w-full h-[72vh] min-h-[420px] max-h-[680px] bg-[#08090A] overflow-hidden border-b border-white/[0.06] mb-2">
                <img
                  src={activeHero.thumbUrl}
                  alt={activeHero.titulo}
                  className="w-full h-full object-cover transition duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0E0F10] via-[#0E0F10]/35 to-black/20" />

                {heroCards.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setHeroIdx((i) => (i - 1 + heroCards.length) % heroCards.length)}
                      aria-label="Lámina anterior"
                      className="absolute left-4 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 text-white text-lg flex items-center justify-center cursor-pointer transition"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroIdx((i) => (i + 1) % heroCards.length)}
                      aria-label="Lámina siguiente"
                      className="absolute right-4 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 text-white text-lg flex items-center justify-center cursor-pointer transition"
                    >
                      ›
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroAutoplay((v) => !v)}
                      title={heroAutoplay ? 'Pausar carrusel' : 'Reanudar carrusel'}
                      className="absolute top-4 right-4 px-2.5 py-1 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 text-[10px] font-mono text-white/80 cursor-pointer transition"
                    >
                      {heroAutoplay ? '⏸ Auto' : '▶ Auto'}
                    </button>
                  </>
                )}

                <div className="absolute inset-x-0 bottom-0 p-7 md:p-10 max-w-4xl">
                  <div className="font-mono text-[11px] tracking-[0.16em] uppercase text-white/70 mb-2">
                    Acervo TGP · {String(safeIdx + 1).padStart(2, '0')} / {String(heroCards.length).padStart(2, '0')}
                  </div>
                  <h1
                    className="text-3xl md:text-5xl font-bold text-white leading-[1.08] tracking-tight"
                    style={{ fontFamily: "'Fraunces', 'Newsreader', Georgia, serif" }}
                  >
                    {activeHero.titulo}
                  </h1>
                  <p className="text-xs text-white/75 mt-3 font-mono">
                    {activeHero.autor} · {activeHero.licencia}
                    {activeHero.ancho && activeHero.alto ? ` · ${activeHero.ancho}×${activeHero.alto}px` : ''}
                  </p>
                </div>
              </section>
            );
          })()}

          <div className="p-5">
          {!focusBentoMode && (visibleCards.length === 0 ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-md mx-auto">
              <p className="text-sm text-[#C4C7C5]">
                {tab === 'borrador'
                  ? 'Este borrador todavía no tiene láminas curadas.'
                  : tab === 'wikimedia'
                    ? 'Escribí un término arriba para explorar Wikimedia Commons en alta resolución.'
                    : 'La bóveda visual todavía no tiene registros.'}
              </p>
              <p className="text-xs text-[#747775] mt-1.5">
                Seleccioná una o más láminas para curar en D1, archivar en R2 o preparar el relato local.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
              {visibleCards.map((card) => {
                const isSelected = selectedKeys.has(card.key);
                const dotColor =
                  card.status === 'archivada_r2'
                    ? 'bg-[#A8C7FA]'
                    : card.status === 'curada_externa'
                      ? 'bg-[#E5C158]'
                      : 'bg-white/25';
                const statusText =
                  card.status === 'archivada_r2'
                    ? 'Archivada permanente en R2'
                    : card.status === 'curada_externa'
                      ? 'Curada por URL en D1'
                      : 'Sin guardar (Wikimedia)';

                return (
                  <article
                    key={card.key}
                    onClick={() => toggleCard(card.key)}
                    className={`group relative rounded-lg overflow-hidden border transition cursor-pointer bg-[#141517] ${
                      isSelected
                        ? 'border-[#A8C7FA] ring-1 ring-[#A8C7FA]/50'
                        : 'border-white/[0.07] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="relative aspect-[4/3] bg-[#0A0A0B] overflow-hidden">
                      <img
                        src={card.thumbUrl}
                        alt={card.titulo}
                        loading="lazy"
                        className="w-full h-full object-cover transition duration-300 group-hover:scale-[1.02]"
                      />

                      {/* Micro-indicador silencioso + Tooltip Radix (sin pills ruidosas) */}
                      <Tooltip.Root>
                        <Tooltip.Trigger asChild>
                          <span
                            onClick={(e) => e.stopPropagation()}
                            aria-label={statusText}
                            className="absolute top-2.5 left-2.5 w-4 h-4 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center border border-white/10"
                          >
                            <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                          </span>
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                          <Tooltip.Content
                            side="top"
                            sideOffset={6}
                            className="z-50 max-w-[240px] rounded-md bg-[#1B1C1E] border border-white/[0.12] px-2.5 py-2 text-[11px] text-[#E3E3E3] shadow-xl leading-relaxed"
                          >
                            <div className="font-medium text-white">{statusText}</div>
                            <div className="text-[#9AA0A6] mt-0.5">
                              {card.licencia} · {card.autor}
                            </div>
                            {card.ancho && card.alto && (
                              <div className="font-mono text-[10px] text-[#747775] mt-0.5">
                                {card.ancho} × {card.alto} px
                              </div>
                            )}
                          </Tooltip.Content>
                        </Tooltip.Portal>
                      </Tooltip.Root>

                      {/* Indicador minimalista de selección */}
                      <span
                        className={`absolute top-2.5 right-2.5 w-4 h-4 rounded-full border flex items-center justify-center text-[10px] transition ${
                          isSelected
                            ? 'bg-[#A8C7FA] border-[#A8C7FA] text-[#0A0A0B] font-bold'
                            : 'bg-black/40 border-white/25 text-transparent group-hover:border-white/50'
                        }`}
                      >
                        ✓
                      </span>

                      {/* Acción sutil de zoom profundo en hover */}
                      {card.rawEvidencia && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectZoom(card.rawEvidencia!);
                          }}
                          title="Abrir en visor de zoom profundo"
                          className="opacity-0 group-hover:opacity-100 absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/70 border border-white/15 text-[10px] text-[#E3E3E3] hover:text-white transition cursor-pointer"
                        >
                          Zoom
                        </button>
                      )}
                    </div>

                    <div className="px-3 py-2.5 flex items-baseline justify-between gap-2 border-t border-white/[0.05]">
                      <p className="text-xs text-[#E3E3E3] truncate font-normal" title={card.titulo}>
                        {card.titulo}
                      </p>
                      {card.ancho && card.alto && (
                        <span className="font-mono text-[10px] text-[#747775] shrink-0">
                          {card.ancho}×{card.alto}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ))}

          {/* SECUENCIA BENTO EDITORIAL DEL RELATO (Google Sans / Inter Thin grande · Máx. 2 párrafos por tramo) */}
          {(bentoSegments.length > 0 || localPack) && (
            <section
              id="tgp-bento-relato-section"
              className="mt-8 pt-6 border-t border-white/[0.07] space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#8E918F]">
                    Guion / Relato en Tramos · Máximo 2 párrafos por bloque
                  </div>
                  {pieceTitle && (
                    <h3 className="text-base font-light text-white mt-0.5">{pieceTitle}</h3>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  {savingBento && <span className="font-mono text-[10px] text-[#A8C7FA]">Guardando en D1...</span>}
                  <button
                    type="button"
                    onClick={() => setFocusBentoMode((v) => !v)}
                    className="px-2.5 py-1 rounded-full border border-white/[0.10] text-[11px] text-[#C4C7C5] hover:text-white cursor-pointer transition"
                  >
                    {focusBentoMode ? 'Mostrar grilla' : 'Foco de lectura'}
                  </button>
                </div>
              </div>

              {bentoSegments.length === 0 ? (
                <div className="rounded-xl bg-[#141517] border border-white/[0.07] p-6 text-sm font-light text-[#9AA0A6]">
                  Todavía no hay texto redactado para estas láminas. Tocá <strong className="text-white font-normal">Armar relato</strong> en el Copiloto derecho para generar la secuencia antes de exportar a EPUB/PDF.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {bentoSegments.map((seg, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-[#141517] border border-white/[0.08] hover:border-white/[0.16] p-6 flex flex-col gap-3 transition"
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#747775]">
                        <span>TRAMO {String(idx + 1).padStart(2, '0')}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveBentoSegment(idx, -1)}
                            disabled={idx === 0}
                            title="Subir tramo"
                            className="px-1.5 py-0.5 rounded hover:bg-white/[0.06] text-[#9AA0A6] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => moveBentoSegment(idx, 1)}
                            disabled={idx === bentoSegments.length - 1}
                            title="Bajar tramo"
                            className="px-1.5 py-0.5 rounded hover:bg-white/[0.06] text-[#9AA0A6] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            ↓
                          </button>
                          {onPolishSegment && (
                            <button
                              type="button"
                              onClick={() => onPolishSegment(idx, seg)}
                              className="px-2 py-0.5 rounded-full border border-white/[0.10] text-[#A8C7FA] hover:bg-white/[0.06] cursor-pointer transition"
                            >
                              ✦ Pulir tramo
                            </button>
                          )}
                        </div>
                      </div>

                      <textarea
                        value={seg}
                        onChange={(e) => {
                          const next = [...bentoSegments];
                          next[idx] = e.target.value;
                          setBentoSegments(next);
                        }}
                        onBlur={() => persistBentoSegments(bentoSegments)}
                        rows={Math.max(4, Math.min(10, Math.ceil(seg.length / 68)))}
                        style={{ fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif" }}
                        className="w-full bg-transparent text-[18px] md:text-[20px] font-light leading-[1.65] tracking-[-0.01em] text-[#E8EAED] outline-none resize-y"
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
          </div>
        </div>

        {/* FLOATING SELECTION DOCK (0 seleccionadas -> completamente oculto) */}
        {selectedCards.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center px-4 z-30">
            <div className="pointer-events-auto relative flex items-center gap-3 px-3.5 py-2 rounded-full bg-[#18191C]/95 backdrop-blur-md border border-white/[0.12] shadow-2xl">
              <span className="text-xs font-medium text-[#E3E3E3] tabular-nums pl-1">
                {selectedCards.length} {selectedCards.length === 1 ? 'lámina' : 'láminas'}
              </span>

              <button
                type="button"
                onClick={() => setSelectedKeys(new Set())}
                disabled={busy}
                className="text-xs text-[#8E918F] hover:text-white px-1 cursor-pointer transition"
                title="Limpiar selección"
              >
                ✕
              </button>

              <div className="h-4 w-px bg-white/[0.10]" />

              {/* Split Button inteligente */}
              <div className="relative flex items-center">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => executeDockAction(dockAction)}
                  className="px-3.5 py-1.5 rounded-l-full bg-[#E3E3E3] hover:bg-white text-[#0E0F10] text-xs font-medium disabled:opacity-50 cursor-pointer transition"
                >
                  {busy ? 'Procesando...' : ACTION_META[dockAction].label}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Cambiar acción"
                  className="px-2 py-1.5 rounded-r-full bg-[#D0D2D6] hover:bg-white text-[#0E0F10] text-xs border-l border-black/15 disabled:opacity-50 cursor-pointer transition"
                >
                  ▾
                </button>

                {menuOpen && (
                  <div className="absolute right-0 bottom-11 w-72 rounded-xl bg-[#18191C] border border-white/[0.12] shadow-2xl p-1.5 z-40">
                    {(['curar_d1', 'archivar_r2', 'preparar_local'] as DockAction[]).map((act) => (
                      <button
                        key={act}
                        type="button"
                        onClick={() => {
                          setDockAction(act);
                          setMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-lg transition cursor-pointer ${
                          dockAction === act
                            ? 'bg-white/[0.08] text-white'
                            : 'text-[#C4C7C5] hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="text-xs font-medium">{ACTION_META[act].label}</div>
                        <div className="text-[11px] text-[#8E918F] mt-0.5">
                          {ACTION_META[act].hint}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </Tooltip.Provider>
  );
};
