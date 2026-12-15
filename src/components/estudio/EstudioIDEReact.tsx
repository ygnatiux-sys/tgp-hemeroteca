// src/components/estudio/EstudioIDEReact.tsx
// Estudio Conversacional TGP (/estudio) — React 19 + Radix UI + Tailwind v4 + OpenSeadragon
// Layout IDE de 3 Zonas (Dark Material You):
// 1. Riel izquierdo fino (54px) con Radix Tooltip (Borradores D1, Hemeroteca, OpenSeadragon, Grafo, Revista, Cytoscape)
// 2. Lienzo vivo central con barra 48px + Inspector técnico editable (Radix Tabs)
// 3. Copiloto Editorial derecho (3 marchas, @visual/@archivo/@wiki/@docx, comandos /, D1 hilos_chat)

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as Tabs from '@radix-ui/react-tabs';
import * as Dialog from '@radix-ui/react-dialog';
import { Group as PanelGroup, Panel, Separator as PanelResizeHandle } from 'react-resizable-panels';
import type { HiloChatRow, MarchaModelo, PiezaMaestraRow } from '../../lib/estudio-core';
import { downloadPieceAsDocx } from '../../lib/estudio-docx';
import { OpenSeadragonViewer, type EvidenciaItem } from './OpenSeadragonViewer';
import { VisualIngestModalReact } from './VisualIngestModalReact';
import { DrivePickerModalReact } from './DrivePickerModalReact';
import {
  PIELES_EDITORIALES,
  normalizePielEditorial,
  type PielEditorialId,
} from './pieles-config';
import { LienzoPielEditorial } from './LienzoPielEditorial';
import { MesaDeLuzView } from './MesaDeLuzView';
import {
  buildStoryZipBlob,
  deleteLocalPack,
  loadLocalPack,
  prepareLocalStoryPack,
  type LocalStoryPack,
} from '../../lib/estudio-pack-local';

type VistaLienzo = 'hemeroteca' | 'zoom' | 'borradores' | 'grafo' | 'revista' | 'revistero2026' | 'cytoscape';
type InspectorTab =
  | 'frontmatter_json'
  | 'aparato_critico_json'
  | 'schema_jsonld'
  | 'bloque_audio_rss_json'
  | 'bloque_remotion_json'
  | 'bloque_veo_flow_json'
  | 'estado_canales_json';

const AT_COMMANDS = [
  { token: '@visual', label: '@visual', desc: 'Subir local (.WebP), Drive/Fotos o ver catálogo R2 -> evidencia_visual' },
  { token: '@wiki ', label: '@wiki', desc: 'Buscar láminas patrimoniales 1600px en Wikimedia Commons ($0 tokens)' },
  { token: '@drive', label: '@drive', desc: 'Buscar e inyectar Google Docs, Sheets o CSVs desde tu Google Drive' },
  { token: '@archivo ', label: '@archivo', desc: 'Consultar Biblioteca Turso (1.514 libros) y nodos/piezas D1' },
  { token: '@docx', label: '@docx', desc: 'Exportar pieza actual + portada R2 + Aparato Crítico a Word (.doc)' },
];

const SLASH_COMMANDS = [
  { token: '/estructurar ', label: '/estructurar', desc: 'Armar ensayo en 7 pasos + aparato crítico inicial en D1' },
  { token: '/seo ', label: '/seo', desc: 'Generar frontmatter_json + Schema JSON-LD (@graph ScholarlyArticle)' },
  { token: '/audio ', label: '/audio', desc: 'Adaptar guion oral rioplatense + bloque_audio_rss_json' },
  { token: '/remotion ', label: '/remotion', desc: 'Armar escenas 9:16 en bloque_remotion_json' },
  { token: '/veo ', label: '/veo', desc: 'Redactar storyboard documental 35mm en bloque_veo_flow_json' },
  { token: '/publicar', label: '/publicar', desc: 'Abrir tablero CTA "Crear / Producir" hacia Cloud Run' },
];

const INSPECTOR_TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: 'frontmatter_json', label: 'Frontmatter' },
  { id: 'aparato_critico_json', label: 'Aparato Crítico' },
  { id: 'schema_jsonld', label: 'JSON-LD' },
  { id: 'bloque_audio_rss_json', label: 'Audio RSS' },
  { id: 'bloque_remotion_json', label: 'Remotion' },
  { id: 'bloque_veo_flow_json', label: 'Veo / Flow' },
  { id: 'estado_canales_json', label: 'Canales' },
];

const RAIL_VIEWS: Array<{ id: VistaLienzo; label: string; path: string }> = [
  { id: 'borradores', label: 'Borradores D1', path: 'M4 5h16M4 12h16M4 19h10' },
  { id: 'hemeroteca', label: 'Lienzo Hemeroteca', path: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14l-5-3-5 3-6-3V5z' },
  { id: 'zoom', label: 'Zoom OpenSeadragon (Láminas)', path: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.35-4.35M11 8v6M8 11h6' },
  { id: 'grafo', label: 'Grafo BentoCards', path: 'M6 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm12 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm-6 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7.8 6.5l3 8M16.2 6.5l-3 8' },
  { id: 'revista', label: 'Mesa de Luz (D1 + R2)', path: 'M3 5h8v14H3zM13 5h8v14h-8z' },
  { id: 'revistero2026', label: 'Revistero Visual 2026', path: 'M3 4h18v10H3zM3 17h7v3H3zM14 17h7v3h-7z' },
  { id: 'cytoscape', label: 'TGP Grapher (+1.514)', path: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z' },
];

export const EstudioIDEReact: React.FC = () => {
  const [vista, setVista] = useState<VistaLienzo>('hemeroteca');
  const [margenPx, setMargenPx] = useState<0 | 14 | 24>(14);
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveInitialQuery, setDriveInitialQuery] = useState('');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('frontmatter_json');
  const [inspectorDraftText, setInspectorDraftText] = useState('{}');
  const [inspectorError, setInspectorError] = useState<string | null>(null);

  // Estado D1
  const [drafts, setDrafts] = useState<Partial<PiezaMaestraRow>[]>([]);
  const [activePiece, setActivePiece] = useState<PiezaMaestraRow | null>(null);
  const [messages, setMessages] = useState<HiloChatRow[]>([]);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Estado @visual / @wiki / OpenSeadragon / Mesa de Luz 2027 (IndexedDB + fflate)
  const [evidencias, setEvidencias] = useState<EvidenciaItem[]>([]);
  const [visualModalOpen, setVisualModalOpen] = useState(false);
  const [visualModalTab, setVisualModalTab] = useState<'upload' | 'wiki' | 'catalog'>('upload');
  const [visualWikiQuery, setVisualWikiQuery] = useState('');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | undefined>(undefined);
  const [localPack, setLocalPack] = useState<LocalStoryPack | null>(null);
  const [packFormat, setPackFormat] = useState<'epub' | 'pdf'>('epub');
  const [dispatchingPack, setDispatchingPack] = useState(false);
  const [packResult, setPackResult] = useState<{ formato: string; url?: string; bytes?: number } | null>(null);
  const [dismissedHitlDraft, setDismissedHitlDraft] = useState<string | null>(null);

  // Copiloto derecho (3 marchas + @ y / + contexto vivo en pantalla estilo Gemini)
  const [chatInput, setChatInput] = useState('');
  const [marcha, setMarcha] = useState<MarchaModelo>('estudio');
  const [estudioThinking, setEstudioThinking] = useState<'MEDIUM' | 'HIGH'>('MEDIUM');
  const [sendingChat, setSendingChat] = useState(false);
  const [lastModelUsed, setLastModelUsed] = useState('');
  const [shareScreenContext, setShareScreenContext] = useState(true);
  const feedRef = useRef<HTMLDivElement | null>(null);

  // Modal CTA "Crear / Producir"
  const [ctaModalOpen, setCtaModalOpen] = useState(false);
  const [forceRegen, setForceRegen] = useState(false);
  const [selectedCanales, setSelectedCanales] = useState<Record<string, boolean>>({
    webAstro: true,
    keystaticRespaldo: true,
    rssAudio: false,
    remotion: false,
    veoFlow: false,
  });
  const [producing, setProducing] = useState(false);
  const [produceReport, setProduceReport] = useState<any>(null);

  function openCtaModal() {
    const doneStates = new Set(['publicado', 'sincronizado', 'en_cola', 'storyboard_listo']);
    setSelectedCanales({
      webAstro: !doneStates.has(parsedCanales?.webAstro?.estado),
      keystaticRespaldo: !doneStates.has(parsedCanales?.keystaticRespaldo?.estado),
      rssAudio: !doneStates.has(parsedCanales?.rssAudio?.estado),
      remotion: !doneStates.has(parsedCanales?.remotion?.estado),
      veoFlow: !doneStates.has(parsedCanales?.veoFlow?.estado),
    });
    setForceRegen(false);
    setProduceReport(null);
    setCtaModalOpen(true);
  }

  const parsedFrontmatter = useMemo(() => {
    try {
      return JSON.parse(activePiece?.frontmatter_json || '{}');
    } catch {
      return {};
    }
  }, [activePiece?.frontmatter_json]);

  const parsedAparato = useMemo(() => {
    try {
      return JSON.parse(activePiece?.aparato_critico_json || '{}');
    } catch {
      return {};
    }
  }, [activePiece?.aparato_critico_json]);

  const parsedCanales = useMemo(() => {
    try {
      return JSON.parse(activePiece?.estado_canales_json || '{}');
    } catch {
      return {};
    }
  }, [activePiece?.estado_canales_json]);

  const renderedPreviewHtml = useMemo(() => {
    return activePiece?.cuerpo_markdown ? String(marked.parse(activePiece.cuerpo_markdown)) : '';
  }, [activePiece?.cuerpo_markdown]);

  const autocompleteMode = useMemo(() => {
    const trimmed = chatInput.trimStart();
    if (trimmed.endsWith('@') || /(?:^|\s)@[a-z]*$/i.test(chatInput)) return 'at';
    if (trimmed.startsWith('/') && !trimmed.includes(' ')) return 'slash';
    return null;
  }, [chatInput]);

  const autocompleteItems = useMemo(() => {
    if (autocompleteMode === 'at') {
      const m = chatInput.match(/@([a-z]*)$/i);
      const q = (m?.[1] || '').toLowerCase();
      return AT_COMMANDS.filter((c) => c.label.toLowerCase().includes(q));
    }
    if (autocompleteMode === 'slash') {
      const q = chatInput.trim().toLowerCase();
      return SLASH_COMMANDS.filter((c) => c.label.toLowerCase().startsWith(q));
    }
    return [];
  }, [autocompleteMode, chatInput]);

  useEffect(() => {
    if (activePiece && inspectorOpen) {
      setInspectorDraftText((activePiece as any)[inspectorTab] || '{}');
      setInspectorError(null);
    }
  }, [activePiece, inspectorTab, inspectorOpen]);

  function scrollFeed() {
    setTimeout(() => {
      if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }, 30);
  }

  function syncDraftUrl(id: string) {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('draft', id);
    window.history.replaceState({}, '', url.toString());
  }

  async function loadEvidencias(targetPiezaId?: string) {
    try {
      const pid = targetPiezaId ?? activePiece?.id ?? '';
      const qs = pid ? `?pieza_id=${encodeURIComponent(pid)}` : '';
      const res = await fetch(`/api/estudio/visual${qs}`);
      const data = await res.json();
      if (data.ok) setEvidencias(data.items || []);
    } catch {}
  }

  useEffect(() => {
    const pid = activePiece?.id;
    if (!pid) {
      setLocalPack(null);
      return;
    }
    loadEvidencias(pid);
    loadLocalPack(pid).then((p) => setLocalPack(p));
    setPackResult(null);
  }, [activePiece?.id]);

  const draftEvidencias = useMemo(
    () => (activePiece?.id ? evidencias.filter((e) => e.pieza_id === activePiece.id) : []),
    [evidencias, activePiece?.id]
  );

  async function dispatchLocalPackToCloudRun() {
    if (!activePiece || dispatchingPack) return;
    setDispatchingPack(true);
    setPackResult(null);
    try {
      let packToSend = localPack;
      if (!packToSend || packToSend.laminas.length === 0) {
        if (draftEvidencias.length === 0) {
          throw new Error('No hay láminas preparadas ni curadas en este borrador.');
        }
        setStatusBanner(`Comprimiendo ${draftEvidencias.length} láminas curadas en el navegador...`);
        packToSend = await prepareLocalStoryPack(
          activePiece.id,
          draftEvidencias.map((ev) => ({
            id: ev.id,
            url: ev.fuente_original_url || ev.url_publica,
            r2Key: ev.r2_key,
            titulo: ev.alt_text || 'Lámina documental',
            autor: ev.atribucion || 'Wikimedia Commons',
            licencia: ev.licencia || 'CC BY-SA / Public Domain',
            fuente: ev.origen || 'wikimedia',
            ancho: ev.ancho_px,
            alto: ev.alto_px,
          }))
        );
        setLocalPack(packToSend);
      }

      setStatusBanner(`Empaquetando .zip con fflate (${packToSend.laminas.length} láminas) → Cloud Run (${packFormat.toUpperCase()})...`);
      const zipBlob = buildStoryZipBlob({
        piece: activePiece,
        pielEditorial: activePiel,
        formato: packFormat,
        pack: packToSend,
      });

      const form = new FormData();
      form.append('package', zipBlob, `${activePiece.slug || activePiece.id}.zip`);
      form.append('pieza_id', activePiece.id);
      form.append('formato', packFormat);

      const res = await fetch('/api/estudio/empaquetar', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Error HTTP ${res.status} en Cloud Run`);
      }

      if (data.piece) setActivePiece(data.piece);
      setPackResult({
        formato: packFormat.toUpperCase(),
        url: data.url,
        bytes: data.bytes,
      });
      await deleteLocalPack(activePiece.id);
      setLocalPack(null);
      setStatusBanner(`Entregable ${packFormat.toUpperCase()} generado en Cloud Run y archivado en R2.`);
    } catch (err: any) {
      setStatusBanner(`⚠️ ${err?.message || 'Error despachando paquete a Cloud Run'}`);
    } finally {
      setDispatchingPack(false);
    }
  }

  async function loadDraftList(): Promise<Partial<PiezaMaestraRow>[]> {
    const res = await fetch('/api/estudio/drafts');
    const data = await res.json();
    if (data.ok) {
      const list = data.drafts || [];
      setDrafts(list);
      return list;
    }
    return [];
  }

  async function openDraft(id: string) {
    setLoadingDraft(true);
    setStatusBanner(null);
    try {
      const res = await fetch(`/api/estudio/drafts?id=${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'No se pudo cargar el borrador');
      setActivePiece(data.piece);
      setMessages(data.messages || []);
      syncDraftUrl(id);
      if (vista === 'borradores') setVista('hemeroteca');
      scrollFeed();
    } catch (err: any) {
      setStatusBanner(`⚠️ ${err?.message || 'Error cargando borrador'}`);
    } finally {
      setLoadingDraft(false);
    }
  }

  async function createNewDraft() {
    setLoadingDraft(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/estudio/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titulo: 'Nuevo borrador en Estudio TGP',
          coleccion: 'ensayos-cinematicos',
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'No se pudo crear el borrador');
      setActivePiece(data.piece);
      setMessages([]);
      syncDraftUrl(data.piece.id);
      await loadDraftList();
      setVista('hemeroteca');
    } catch (err: any) {
      setStatusBanner(`⚠️ ${err?.message || 'Error creando borrador'}`);
    } finally {
      setLoadingDraft(false);
    }
  }

  const activePiel: PielEditorialId = useMemo(
    () => normalizePielEditorial(activePiece?.piel_editorial),
    [activePiece?.piel_editorial]
  );

  async function savePielEditorial(nextPiel: PielEditorialId) {
    if (!activePiece) return;
    setActivePiece({ ...activePiece, piel_editorial: nextPiel });
    try {
      const res = await fetch('/api/estudio/drafts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: activePiece.id, piel_editorial: nextPiel }),
      });
      const data = await res.json();
      if (data.ok && data.piece) {
        setActivePiece(data.piece);
      }
    } catch {}
  }

  async function saveTitleOrCollection(titulo: string, coleccion: string) {
    if (!activePiece) return;
    try {
      const res = await fetch('/api/estudio/drafts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activePiece.id,
          titulo,
          subtitulo: activePiece.subtitulo,
          coleccion,
        }),
      });
      const data = await res.json();
      if (data.ok && data.piece) {
        setActivePiece(data.piece);
        await loadDraftList();
      }
    } catch {}
  }

  async function saveInspectorBlock() {
    if (!activePiece) return;
    setInspectorError(null);
    try {
      const parsed = JSON.parse(inspectorDraftText);
      const res = await fetch('/api/estudio/drafts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activePiece.id,
          [inspectorTab]: parsed,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error guardando JSON');
      setActivePiece(data.piece);
      setStatusBanner(`✅ Bloque ${inspectorTab} guardado en D1.`);
    } catch (err: any) {
      setInspectorError(`JSON inválido o error de guardado: ${err?.message || err}`);
    }
  }

  async function handleInsertVisualMarkdown(ev: EvidenciaItem) {
    if (!activePiece) return;
    const snippet = `\n\n![${ev.alt_text || 'Evidencia visual'}](${ev.url_publica})\n*${ev.caption_editorial || ev.atribucion || 'Archivo TGP'}*\n`;
    const newMd = (activePiece.cuerpo_markdown || '') + snippet;
    const res = await fetch('/api/estudio/drafts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: activePiece.id, cuerpo_markdown: newMd }),
    });
    const data = await res.json();
    if (data.ok && data.piece) {
      setActivePiece(data.piece);
      setVisualModalOpen(false);
      setStatusBanner(`✅ Evidencia ${ev.id} insertada en el ensayo.`);
    }
  }

  function openVisualModal(tab: 'upload' | 'wiki' | 'catalog', wikiQ = '') {
    setVisualModalTab(tab);
    if (wikiQ) setVisualWikiQuery(wikiQ);
    setVisualModalOpen(true);
  }

  function applyAutocomplete(token: string) {
    if (token === '@visual') {
      setChatInput((prev) => prev.replace(/@[a-z]*$/i, '').trim());
      openVisualModal('upload');
      return;
    }
    if (token === '@drive') {
      setChatInput((prev) => prev.replace(/@[a-z]*$/i, '').trim());
      setDriveInitialQuery('');
      setDriveModalOpen(true);
      return;
    }
    if (token === '@docx') {
      setChatInput((prev) => prev.replace(/@[a-z]*$/i, '').trim());
      if (activePiece) {
        const fname = downloadPieceAsDocx(activePiece);
        setStatusBanner(`📄 Exportado a Word (.doc): ${fname}`);
      }
      return;
    }
    if (autocompleteMode === 'at') {
      setChatInput((prev) => prev.replace(/@[a-z]*$/i, token));
    } else if (autocompleteMode === 'slash') {
      setChatInput(token);
    }
  }

  async function sendChat() {
    const text = chatInput.trim();
    if (!text || sendingChat) return;

    if (text === '/publicar') {
      setChatInput('');
      openCtaModal();
      return;
    }

    if (text === '@visual') {
      setChatInput('');
      openVisualModal('upload');
      return;
    }

    if (text === '@docx') {
      setChatInput('');
      if (activePiece) {
        const fname = downloadPieceAsDocx(activePiece);
        setStatusBanner(`📄 Exportado a Word (.doc): ${fname}`);
      }
      return;
    }

    const wikiMatch = text.match(/^@wiki(?:\s+(.*))?$/i);
    if (wikiMatch) {
      setChatInput('');
      openVisualModal('wiki', (wikiMatch[1] || '').trim());
      return;
    }

    const driveMatch = text.match(/^@drive(?:\s+(.*))?$/i);
    if (driveMatch) {
      setChatInput('');
      setDriveInitialQuery((driveMatch[1] || '').trim());
      setDriveModalOpen(true);
      return;
    }

    let piece = activePiece;
    if (!piece) {
      await createNewDraft();
      return;
    }

    setChatInput('');
    setSendingChat(true);
    setStatusBanner(null);

    let enrichedMessage = text;
    const archivoMatch = text.match(/@archivo\s+(.+)/i);
    if (archivoMatch && archivoMatch[1]) {
      try {
        const q = archivoMatch[1].trim();
        const aRes = await fetch(`/api/estudio/archivo?q=${encodeURIComponent(q)}`);
        const aData = await aRes.json();
        if (aData.ok) {
          const hits = (aData.tursoHits || [])
            .map((h: any, idx: number) => `[TURSO ${idx + 1}] ${h.autor} — "${h.titulo}": ${h.extracto}`)
            .join('\n');
          const nodos = (aData.d1Nodos || [])
            .map((n: any) => `[GRAFO D1] ${n.label} (${n.epoch || ''}): ${n.summary || ''}`)
            .join('\n');
          if (hits || nodos) {
            enrichedMessage = `${text}\n\n[RESULTADOS REALES DE @archivo PARA "${q}"]:\n${hits}\n${nodos}`;
            setStatusBanner(
              `📚 @archivo recuperó ${(aData.tursoHits || []).length} citas Turso + ${(aData.d1Nodos || []).length} nodos D1.`
            );
          }
        }
      } catch {}
    }

    const optimistic: HiloChatRow = {
      id: `tmp_${Date.now()}`,
      pieza_id: piece.id,
      rol: 'usuario',
      modelo_usado: null,
      marcha,
      contenido: text,
      creado_en: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    scrollFeed();

    try {
      const vistaMeta = RAIL_VIEWS.find((v) => v.id === vista);
      const liveScreenPayload = shareScreenContext
        ? {
            vista,
            vistaLabel: vistaMeta?.label || vista,
            pielEditorial: activePiel,
            borradorTitulo: piece.titulo,
            laminasEnPantalla: draftEvidencias.slice(0, 8).map((e) => `${e.alt_text} (${e.estado || 'R2'})`),
            zoomImagen: zoomImageUrl || null,
            paqueteLocalCount: localPack?.laminas.length || 0,
          }
        : null;

      const res = await fetch('/api/estudio/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          piezaId: piece.id,
          message: enrichedMessage,
          marcha,
          estudioThinking,
          screenContext: liveScreenPayload,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error en el copiloto');

      setMessages((prev) => [...prev, data.message]);
      setLastModelUsed(data.modelUsed || '');
      if (data.piece) {
        setActivePiece(data.piece);
        if (data.pieceUpdated) await loadDraftList();
      }
      scrollFeed();
    } catch (err: any) {
      setStatusBanner(`⚠️ ${err?.message || 'Fallo al consultar el proxy Gemini'}`);
    } finally {
      setSendingChat(false);
    }
  }

  async function runProductionFanOut() {
    if (!activePiece || producing) return;
    const canales = Object.entries(selectedCanales)
      .filter(([, on]) => on)
      .map(([k]) => k);
    if (!canales.length) return;

    setProducing(true);
    setProduceReport(null);
    try {
      const res = await fetch('/api/estudio/producir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pieza_id: activePiece.id,
          canales,
          force: forceRegen,
        }),
      });
      const data = await res.json();
      setProduceReport(data);
      if (data.ok && data.piece) {
        setActivePiece(data.piece);
        await loadDraftList();
      }
    } catch (err: any) {
      setProduceReport({ ok: false, error: err?.message || 'Fallo al despachar a Cloud Run' });
    } finally {
      setProducing(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setCopilotOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    (async () => {
      await loadEvidencias();
      const list = await loadDraftList();
      const draftId = new URLSearchParams(window.location.search).get('draft');
      if (draftId) {
        await openDraft(draftId);
      } else if (list.length > 0 && list[0].id) {
        await openDraft(list[0].id);
      } else {
        await createNewDraft();
      }
    })();
  }, []);

  const cycleMargin = () => {
    const order: Array<0 | 14 | 24> = [14, 24, 0];
    setMargenPx((prev) => order[(order.indexOf(prev) + 1) % order.length]);
  };

  return (
    <Tooltip.Provider delayDuration={220}>
      <div className="h-screen w-screen flex bg-[#131314] text-[#E3E3E3] overflow-hidden select-none">
        {/* ZONA 1: RIEL IZQUIERDO FINO (54px) ESTILO ANTIGRAVITY */}
        <aside className="w-[54px] shrink-0 h-full bg-[#131314] border-r border-white/[0.07] flex flex-col items-center justify-between py-2.5 z-30">
          <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
            <a
              href="/tgp-app"
              title="Centralita TGP"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[11px] font-semibold tracking-wider text-[#C4C7C5] hover:bg-[#282A2C] hover:text-white transition mb-1"
            >
              TGP
            </a>
            <div className="w-6 h-px bg-white/[0.08] mb-1" />

            {RAIL_VIEWS.map((item) => {
              const isActive = vista === item.id;
              return (
                <Tooltip.Root key={item.id}>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={() => setVista(item.id)}
                      className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
                        isActive
                          ? 'bg-[#282A2C] text-[#A8C7FA]'
                          : 'text-[#9AA0A6] hover:bg-white/[0.06] hover:text-[#E3E3E3]'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full bg-[#A8C7FA]" />
                      )}
                      <svg
                        className="w-[18px] h-[18px]"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.65"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d={item.path} />
                      </svg>
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="right"
                      sideOffset={8}
                      className="z-50 px-2.5 py-1.5 rounded-lg bg-[#282A2C] border border-white/10 text-xs text-white shadow-xl"
                    >
                      {item.label}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
            <div className="w-6 h-px bg-white/[0.08] mb-0.5" />
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={() => setCopilotOpen((v) => !v)}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    copilotOpen
                      ? 'bg-[#004A77] text-[#C2E7FF]'
                      : 'text-[#A8C7FA] hover:bg-white/[0.06]'
                  }`}
                >
                  <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2c.4 4.8 3.2 7.6 8 8-4.8.4-7.6 3.2-8 8-.4-4.8-3.2-7.6-8-8 4.8-.4 7.6-3.2 8-8Z" />
                  </svg>
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="right"
                  sideOffset={8}
                  className="z-50 px-2.5 py-1.5 rounded-lg bg-[#282A2C] border border-white/10 text-xs text-white shadow-xl"
                >
                  {copilotOpen ? 'Ocultar Copiloto (Ctrl+B)' : 'Abrir Copiloto Editorial (Ctrl+B)'}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={() => setInspectorOpen((v) => !v)}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-mono transition cursor-pointer ${
                    inspectorOpen
                      ? 'bg-[#004A77] text-[#C2E7FF]'
                      : 'text-[#9AA0A6] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {'{}'}
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="right"
                  sideOffset={8}
                  className="z-50 px-2.5 py-1.5 rounded-lg bg-[#282A2C] border border-white/10 text-xs text-white shadow-xl"
                >
                  Inspector Técnico (Frontmatter · JSON-LD · Guiones)
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={cycleMargin}
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-[#9AA0A6] hover:bg-white/[0.06] hover:text-white transition cursor-pointer"
                >
                  <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65">
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <rect x="7" y="7" width="10" height="10" rx="1.5" />
                  </svg>
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="right"
                  sideOffset={8}
                  className="z-50 px-2.5 py-1.5 rounded-lg bg-[#282A2C] border border-white/10 text-xs text-white shadow-xl"
                >
                  Margen del lienzo ({margenPx}px)
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          </div>
        </aside>

        {/* ZONA 2 + ZONA 3 EN PANELES REDIMENSIONABLES IDE (react-resizable-panels v4) */}
        <PanelGroup orientation="horizontal" className="flex-1 min-w-0 h-full overflow-hidden">
          <Panel defaultSize={copilotOpen ? '70%' : '100%'} minSize="35%" className="flex flex-col min-w-0 h-full overflow-hidden">
          <header className="h-12 shrink-0 px-3 bg-[#131314] border-b border-white/[0.06] flex items-center justify-between gap-2 overflow-hidden">
            <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
              <button
                type="button"
                onClick={createNewDraft}
                className="px-2.5 py-1 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.08] text-xs text-[#E3E3E3] shrink-0 cursor-pointer transition"
              >
                + Nuevo
              </button>

              {activePiece && (
                <>
                  <input
                    type="text"
                    value={activePiece.titulo}
                    onChange={(e) => setActivePiece({ ...activePiece, titulo: e.target.value })}
                    onBlur={() => saveTitleOrCollection(activePiece.titulo, activePiece.coleccion)}
                    className="bg-transparent text-sm font-medium text-white outline-none border-b border-transparent focus:border-[#A8C7FA]/50 truncate min-w-[90px] flex-1 max-w-[240px]"
                  />
                  <select
                    aria-label="Piel Editorial"
                    value={activePiel}
                    onChange={(e) => {
                      savePielEditorial(e.target.value as PielEditorialId);
                      if (vista !== 'hemeroteca') setVista('hemeroteca');
                    }}
                    title="Piel Editorial del lienzo (7 estilos modernos)"
                    className="bg-[#1E1F20] border border-[#A8C7FA]/25 rounded-full px-2.5 py-1 text-[11px] text-[#E3E3E3] outline-none cursor-pointer max-w-[165px] shrink-0 truncate"
                  >
                    {PIELES_EDITORIALES.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#1E1F20] text-[#E3E3E3]">
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                  <select
                    value={activePiece.coleccion}
                    onChange={(e) => {
                      const nextCol = e.target.value;
                      setActivePiece({ ...activePiece, coleccion: nextCol });
                      saveTitleOrCollection(activePiece.titulo, nextCol);
                    }}
                    className="hidden 2xl:block bg-[#1E1F20] border border-white/[0.08] rounded-full px-2.5 py-1 text-[11px] text-[#C4C7C5] outline-none cursor-pointer shrink-0"
                  >
                    <option value="ensayos-cinematicos">ensayos-cinematicos</option>
                    <option value="arquetipos-globales">arquetipos-globales</option>
                    <option value="hemeroteca">hemeroteca</option>
                    <option value="tgp-alternative">tgp-alternative</option>
                  </select>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openVisualModal('wiki')}
                className="hidden xl:inline-flex px-2.5 py-1.5 rounded-full text-xs border border-white/[0.08] bg-[#1E1F20] hover:bg-[#282A2C] text-[#C4C7C5] hover:text-white cursor-pointer transition"
                title="Buscador Wikimedia Commons 1600px (@wiki)"
              >
                @wiki
              </button>
              <button
                type="button"
                onClick={() => activePiece && downloadPieceAsDocx(activePiece)}
                className="hidden xl:inline-flex px-2.5 py-1.5 rounded-full text-xs border border-white/[0.08] bg-[#1E1F20] hover:bg-[#282A2C] text-[#C4C7C5] hover:text-white cursor-pointer transition"
                title="Descargar borrador + Aparato Crítico en Word (.doc)"
              >
                @docx
              </button>
              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                className={`px-2.5 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                  inspectorOpen
                    ? 'bg-[#282A2C] border-[#A8C7FA]/40 text-[#A8C7FA]'
                    : 'bg-[#1E1F20] border-white/[0.08] text-[#C4C7C5] hover:text-white'
                }`}
              >
                Inspector
              </button>
              <button
                type="button"
                onClick={openCtaModal}
                className="px-3.5 py-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold tracking-wide cursor-pointer transition shadow-xs whitespace-nowrap"
              >
                Crear / Producir
              </button>
              {!copilotOpen && (
                <button
                  type="button"
                  onClick={() => setCopilotOpen(true)}
                  className="px-2.5 py-1.5 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-[#A8C7FA]/35 text-xs text-[#A8C7FA] cursor-pointer transition whitespace-nowrap"
                  title="Abrir Copiloto Editorial (Ctrl+B)"
                >
                  ✦ Copiloto
                </button>
              )}
            </div>
          </header>

          {statusBanner && (
            <div className="px-4 py-1.5 bg-[#1E1F20] border-b border-[#A8C7FA]/25 text-xs text-[#C2E7FF] flex items-center justify-between">
              <span>{statusBanner}</span>
              <button type="button" onClick={() => setStatusBanner(null)} className="text-[#9AA0A6] hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
          )}

          {/* ÁREA PROTAGONISTA CON MARGEN GENEROSO EDITABLE */}
          <div
            className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#131314] transition-all duration-200"
            style={{ padding: `${margenPx}px` }}
          >
            <main
              className={`flex-1 min-h-0 overflow-hidden bg-[#18191B] flex flex-col ${
                margenPx > 0 ? 'rounded-2xl border border-white/[0.08]' : ''
              }`}
            >
              <PanelGroup orientation="vertical" className="flex-1 min-h-0 flex flex-col">
                <Panel defaultSize={inspectorOpen ? '68%' : '100%'} minSize="25%" className="flex flex-col min-h-0 overflow-hidden">
              {vista === 'borradores' ? (
                <div className="p-6 overflow-y-auto space-y-4 select-text">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-medium text-white">Borradores en Cloudflare D1 (`piezas_maestras`)</h2>
                    <span className="text-xs text-[#9AA0A6]">{drafts.length} registros</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {drafts.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => d.id && openDraft(d.id)}
                        className={`text-left p-4 rounded-2xl bg-[#1E1F20] hover:bg-[#282A2C] border transition cursor-pointer ${
                          activePiece?.id === d.id ? 'border-[#A8C7FA]/50' : 'border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono text-[#9AA0A6]">
                          <span>{d.coleccion}</span>
                          <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[#A8C7FA]">{d.estado}</span>
                        </div>
                        <div className="text-sm font-medium text-white mt-1.5">{d.titulo}</div>
                        <div className="text-[11px] font-mono text-[#9AA0A6] mt-1">{d.id}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : vista === 'zoom' ? (
                <OpenSeadragonViewer
                  heroImage={parsedFrontmatter?.heroImage}
                  evidencias={evidencias}
                  activeImageUrl={zoomImageUrl}
                  onSelectImage={(url) => setZoomImageUrl(url)}
                  onOpenVisualModal={() => openVisualModal('catalog')}
                />
              ) : vista === 'grafo' ? (
                <iframe
                  title="Grafo BentoCards"
                  src="https://grafo.thegreatpuzzleproject.com/tgp-app/bento-hubs/"
                  className="w-full h-full border-0 bg-[#131314]"
                />
              ) : vista === 'revista' || vista === 'revistero2026' ? (
                <MesaDeLuzView
                  piezaId={activePiece?.id || ''}
                  evidencias={evidencias}
                  localPack={localPack}
                  showHero={vista === 'revistero2026'}
                  pieceTitle={activePiece?.titulo || ''}
                  pieceMarkdown={activePiece?.cuerpo_markdown || ''}
                  onSaveMarkdown={async (nextMd) => {
                    if (!activePiece) return;
                    setActivePiece({ ...activePiece, cuerpo_markdown: nextMd });
                    await fetch('/api/estudio/drafts', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ id: activePiece.id, cuerpo_markdown: nextMd }),
                    });
                    setStatusBanner('Tramo Bento guardado en D1.');
                  }}
                  onPolishSegment={(idx, text) => {
                    setCopilotOpen(true);
                    setMarcha('borrador');
                    setChatInput(
                      `Pulí y mejorá con claridad editorial (manteniendo máximo 2 párrafos) el Tramo ${idx + 1} de mi borrador:\n\n${text}`
                    );
                  }}
                  onRefreshEvidencias={() => loadEvidencias(activePiece?.id)}
                  onPackReady={(pack) => {
                    setLocalPack(pack);
                    setDismissedHitlDraft(null);
                    setCopilotOpen(true);
                  }}
                  onInspectZoom={(ev) => {
                    const src =
                      ev.estado !== 'curada_externa' && ev.r2_key && !ev.r2_key.startsWith('ext:')
                        ? `/api/estudio/media?key=${encodeURIComponent(ev.r2_key)}`
                        : ev.url_publica;
                    setZoomImageUrl(src);
                    setVista('zoom');
                  }}
                  onExportDocx={() => {
                    if (activePiece) {
                      const fname = downloadPieceAsDocx(activePiece);
                      setStatusBanner(`📄 Exportado a Word (.doc): ${fname}`);
                    }
                  }}
                  onStatusMessage={(msg) => setStatusBanner(msg)}
                />
              ) : vista === 'cytoscape' ? (
                <iframe
                  title="TGP Grapher"
                  src="/tgp-app/laboratorio-ontologico"
                  className="w-full h-full border-0 bg-[#131314]"
                />
              ) : (
                loadingDraft ? (
                  <div className="flex-1 flex items-center justify-center text-xs text-[#9AA0A6]">
                    Cargando pieza maestra desde D1...
                  </div>
                ) : activePiece ? (
                  <LienzoPielEditorial
                    piece={activePiece}
                    piel={activePiel}
                    frontmatter={parsedFrontmatter}
                    aparato={parsedAparato}
                    renderedHtml={renderedPreviewHtml}
                    onOpenZoom={(url) => {
                      setZoomImageUrl(url);
                      setVista('zoom');
                    }}
                  />
                ) : null
              )}

                </Panel>

              {/* INSPECTOR TÉCNICO DESLIZABLE REDIMENSIONABLE CON RADIX TABS */}
              {inspectorOpen && activePiece && (
                <>
                  <PanelResizeHandle className="h-1.5 bg-white/[0.04] hover:bg-[#A8C7FA]/45 active:bg-[#A8C7FA] transition-colors cursor-row-resize shrink-0" />
                  <Panel defaultSize="32%" minSize="18%" maxSize="65%" className="flex flex-col min-h-0 overflow-hidden">
                <Tabs.Root
                  value={inspectorTab}
                  onValueChange={(v) => setInspectorTab(v as InspectorTab)}
                  className="h-full border-t border-white/[0.08] bg-[#131314] flex flex-col select-text"
                >
                  <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.06] gap-2 overflow-x-auto">
                    <Tabs.List className="flex items-center gap-1">
                      {INSPECTOR_TABS.map((tab) => (
                        <Tabs.Trigger
                          key={tab.id}
                          value={tab.id}
                          className="px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap cursor-pointer transition data-[state=active]:bg-[#282A2C] data-[state=active]:text-[#A8C7FA] data-[state=active]:font-medium text-[#9AA0A6] hover:text-white"
                        >
                          {tab.label}
                        </Tabs.Trigger>
                      ))}
                    </Tabs.List>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={saveInspectorBlock}
                        className="px-2.5 py-1 rounded-full bg-[#004A77] hover:bg-[#005B94] text-[#C2E7FF] text-[10px] font-medium cursor-pointer"
                      >
                        Guardar JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectorOpen(false)}
                        className="text-xs text-[#9AA0A6] hover:text-white px-2 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  {inspectorError && (
                    <div className="px-3 py-1 bg-red-950/50 text-[11px] text-red-200">{inspectorError}</div>
                  )}
                  <textarea
                    value={inspectorDraftText}
                    onChange={(e) => setInspectorDraftText(e.target.value)}
                    spellCheck={false}
                    className="flex-1 w-full bg-transparent p-3 text-[11px] font-mono text-[#C4C7C5] leading-relaxed outline-none resize-none"
                  />
                </Tabs.Root>
                  </Panel>
                </>
              )}
              </PanelGroup>
            </main>
          </div>
          </Panel>

        {/* DIVISOR ARRASTRABLE VERTICAL + ZONA 3: COPILOTO EDITORIAL COLAPSABLE */}
        {copilotOpen && (
          <>
            <PanelResizeHandle className="w-1.5 bg-white/[0.04] hover:bg-[#A8C7FA]/45 active:bg-[#A8C7FA] transition-colors cursor-col-resize shrink-0" />
            <Panel defaultSize="30%" minSize="20%" maxSize="55%" className="h-full overflow-hidden">
        <aside className="w-full h-full bg-[#131314] flex flex-col z-30 select-text">
          <div className="h-12 shrink-0 px-4 flex items-center justify-between border-b border-white/[0.06]">
            <div className="flex items-center gap-2 min-w-0">
              <svg className="w-4 h-4 text-[#A8C7FA] shrink-0" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2c.4 4.8 3.2 7.6 8 8-4.8.4-7.6 3.2-8 8-.4-4.8-3.2-7.6-8-8 4.8-.4 7.6-3.2 8-8Z" />
              </svg>
              <span className="text-sm font-medium text-[#E3E3E3] truncate">Copiloto Editorial</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {lastModelUsed && (
                <span className="hidden xl:inline-block text-[10px] font-mono text-[#9AA0A6] px-2 py-0.5 rounded-full bg-[#1E1F20]">
                  {lastModelUsed}
                </span>
              )}
              <button
                type="button"
                onClick={() => setCopilotOpen(false)}
                title="Cerrar Copiloto Editorial (Ctrl+B)"
                className="w-7 h-7 rounded-full hover:bg-[#282A2C] text-[#9AA0A6] hover:text-white flex items-center justify-center cursor-pointer transition"
              >
                ✕
              </button>
            </div>
          </div>

          <div ref={feedRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
            {messages.length === 0 ? (
              <div className="space-y-3 pt-2">
                <p className="text-[13px] text-[#C4C7C5] leading-relaxed">
                  Peloteá tu pieza acá vía proxy seguro. Escribí{' '}
                  <code className="px-1.5 py-0.5 rounded bg-[#282A2C] text-[#A8C7FA] text-[11px]">@</code> para
                  invocar <code className="text-[#E3E3E3]">@visual</code>,{' '}
                  <code className="text-[#E3E3E3]">@wiki</code>,{' '}
                  <code className="text-[#E3E3E3]">@archivo</code> o{' '}
                  <code className="text-[#E3E3E3]">@docx</code>, o{' '}
                  <code className="px-1.5 py-0.5 rounded bg-[#282A2C] text-[#A8C7FA] text-[11px]">/</code> para
                  transmutar bloques en D1.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { cmd: '@wiki Gobekli Tepe', sub: 'Láminas Wikimedia 1600px' },
                    { cmd: '@archivo ', sub: 'Citas de 1.514 libros Turso' },
                    { cmd: '/estructurar ', sub: 'Ensayo 7 pasos + aparato' },
                    { cmd: '/seo ', sub: 'Frontmatter + JSON-LD' },
                  ].map((b) => (
                    <button
                      key={b.cmd}
                      type="button"
                      onClick={() => setChatInput(b.cmd)}
                      className="text-left p-3 rounded-2xl bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.06] text-xs text-[#E3E3E3] cursor-pointer transition"
                    >
                      <div className="font-mono text-[#A8C7FA] truncate">{b.cmd.trim()}</div>
                      <div className="text-[11px] text-[#9AA0A6] mt-1">{b.sub}</div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`space-y-1 ${msg.rol === 'usuario' ? 'flex flex-col items-end' : ''}`}>
                  {msg.rol === 'usuario' ? (
                    <div className="max-w-[88%] px-3.5 py-2.5 rounded-2xl rounded-tr-sm bg-[#282A2C] text-[13px] text-[#E3E3E3]">
                      {msg.contenido}
                    </div>
                  ) : (
                    <div className="space-y-1.5 text-[13px] text-[#E3E3E3] leading-relaxed">
                      <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#9AA0A6]">
                        <span className="px-2 py-0.5 rounded-full bg-[#1E1F20] text-[#A8C7FA]">
                          {msg.marcha || 'estudio'}
                        </span>
                        {msg.modelo_usado && <span>· {msg.modelo_usado}</span>}
                      </div>
                      <div className="whitespace-pre-wrap">{msg.contenido}</div>
                    </div>
                  )}
                </div>
              ))
            )}

            {sendingChat && (
              <div className="flex items-center gap-2 text-xs text-[#9AA0A6]">
                <span className="w-2 h-2 rounded-full bg-[#A8C7FA] animate-pulse" />
                <span>
                  Pensando en marcha <strong>{marcha}</strong>...
                </span>
              </div>
            )}

            {/* TARJETA CONTEXTUAL INLINE (HITL) PARA DESPACHO EPUB / PDF A CLOUD RUN */}
            {activePiece &&
              dismissedHitlDraft !== activePiece.id &&
              ((localPack && localPack.laminas.length > 0) ||
                (draftEvidencias.length > 0 && !parsedCanales?.entregableEpub && !parsedCanales?.entregablePdf) ||
                packResult) && (
                <div className="rounded-xl bg-[#18191C] border border-white/[0.10] p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-[#E3E3E3] leading-relaxed">
                      {packResult ? (
                        <>
                          Entregable <strong>{packResult.formato}</strong> generado en Cloud Run
                          {packResult.bytes ? ` (${Math.round(packResult.bytes / 1024)} KB)` : ''}.
                        </>
                      ) : localPack && localPack.laminas.length > 0 ? (
                        <>
                          Tenés <strong>{localPack.laminas.length} láminas comprimidas</strong> listas para este
                          borrador ({Math.round(localPack.totalBytes / 1024)} KB). ¿Armamos la secuencia del relato y
                          enviamos a Cloud Run?
                        </>
                      ) : (
                        <>
                          Tenés <strong>{draftEvidencias.length} láminas curadas</strong> en este borrador sin
                          producir. ¿Comprimimos localmente y enviamos el paquete a Cloud Run?
                        </>
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setPackResult(null);
                        setDismissedHitlDraft(activePiece.id);
                      }}
                      className="text-[11px] text-[#747775] hover:text-white cursor-pointer shrink-0"
                      title="Ocultar sugerencia"
                    >
                      ✕
                    </button>
                  </div>

                  {packResult?.url ? (
                    <a
                      href={packResult.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-[#A8C7FA] hover:underline font-medium"
                    >
                      Descargar {packResult.formato} desde R2 →
                    </a>
                  ) : (
                    <div className="space-y-2.5 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (vista !== 'revista' && vista !== 'revistero2026') setVista('revista');
                            setTimeout(() => {
                              document
                                .getElementById('tgp-bento-relato-section')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, 80);
                            if (!activePiece?.cuerpo_markdown || activePiece.cuerpo_markdown.trim().length < 60) {
                              setChatInput(
                                '/estructurar Armá el relato/guion en tramos cortos de máximo 2 párrafos para las láminas seleccionadas antes de exportar a EPUB/PDF.'
                              );
                            }
                          }}
                          className="px-2.5 py-1 rounded-md border border-[#A8C7FA]/40 bg-[#A8C7FA]/10 text-[#A8C7FA] hover:bg-[#A8C7FA]/20 text-[11px] font-medium cursor-pointer transition"
                        >
                          1. Ver / Armar relato antes
                        </button>
                        <a
                          href="/keystatic"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-md border border-white/[0.10] text-[#9AA0A6] hover:text-white text-[11px] transition"
                        >
                          Seguir en Keystatic →
                        </a>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex rounded-md border border-white/[0.10] overflow-hidden text-[11px]">
                          <button
                            type="button"
                            onClick={() => setPackFormat('epub')}
                            className={`px-2.5 py-1 cursor-pointer transition ${
                              packFormat === 'epub'
                                ? 'bg-white/[0.12] text-white font-medium'
                                : 'text-[#8E918F] hover:text-white'
                            }`}
                          >
                            EPUB
                          </button>
                          <button
                            type="button"
                            onClick={() => setPackFormat('pdf')}
                            className={`px-2.5 py-1 border-l border-white/[0.10] cursor-pointer transition ${
                              packFormat === 'pdf'
                                ? 'bg-white/[0.12] text-white font-medium'
                                : 'text-[#8E918F] hover:text-white'
                            }`}
                          >
                            PDF
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={dispatchingPack}
                          onClick={dispatchLocalPackToCloudRun}
                          className="px-3 py-1.5 rounded-md bg-[#E3E3E3] hover:bg-white text-[#0E0F10] text-xs font-medium disabled:opacity-50 cursor-pointer transition"
                        >
                          {dispatchingPack ? 'Empaquetando...' : `2. Enviar ${packFormat.toUpperCase()}`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* Compositor estilo Gemini App */}
          <div className="p-3 pt-2 bg-[#131314] border-t border-white/[0.06] relative">
            {autocompleteMode && autocompleteItems.length > 0 && (
              <div className="absolute left-3 right-3 bottom-full mb-2 rounded-2xl bg-[#1E1F20] border border-white/10 p-1.5 shadow-2xl z-50 space-y-0.5">
                {autocompleteItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => applyAutocomplete(item.token)}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#282A2C] flex flex-col cursor-pointer transition"
                  >
                    <span className="text-xs font-mono text-[#A8C7FA]">{item.label}</span>
                    <span className="text-[11px] text-[#9AA0A6]">{item.desc}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-2xl bg-[#1E1F20] border border-white/[0.08] focus-within:border-[#A8C7FA]/50 p-2.5 space-y-2 transition">
              {/* Indicador vivo de pantalla compartida estilo Gemini (~120 tokens, $0 extra) */}
              <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-white/[0.06] text-[11px]">
                {shareScreenContext ? (
                  <>
                    <span className="flex items-center gap-1.5 text-[#C4C7C5] truncate">
                      <span className="text-[#A8C7FA]">✦</span>
                      <span className="truncate">
                        Compartiendo «{RAIL_VIEWS.find((v) => v.id === vista)?.label || vista}
                        {draftEvidencias.length > 0 ? ` · ${draftEvidencias.length} láminas` : ''}»
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShareScreenContext(false)}
                      title="Pausar lectura de pantalla activa"
                      className="text-[#8E918F] hover:text-white cursor-pointer shrink-0 px-1"
                    >
                      ✕
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShareScreenContext(true)}
                    className="text-[#8E918F] hover:text-[#A8C7FA] cursor-pointer transition"
                  >
                    + Compartir vista actual con el Copiloto
                  </button>
                )}
              </div>

              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendChat();
                  }
                }}
                placeholder="Escribí @visual, @wiki, @archivo, @docx o /comandos..."
                className="w-full bg-transparent text-xs text-[#E3E3E3] placeholder-[#9AA0A6] outline-none resize-none leading-relaxed"
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openVisualModal('upload')}
                    title="Abrir @visual / @wiki"
                    className="w-7 h-7 rounded-full bg-[#131314] hover:bg-[#282A2C] border border-white/[0.06] text-[#A8C7FA] flex items-center justify-center cursor-pointer transition"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <rect x="3" y="4" width="18" height="16" rx="2.5" />
                      <circle cx="8.5" cy="9.5" r="1.5" />
                      <path d="m21 15-5-5-6 6-3-3-4 4" />
                    </svg>
                  </button>

                  <div className="flex items-center gap-1 bg-[#131314] p-0.5 rounded-full border border-white/[0.06]">
                    {(['borrador', 'estudio', 'tratado'] as MarchaModelo[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMarcha(m)}
                        className={`px-2.5 py-1 rounded-full text-[11px] capitalize cursor-pointer transition ${
                          marcha === m ? 'bg-[#282A2C] text-[#A8C7FA] font-medium' : 'text-[#9AA0A6] hover:text-white'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {marcha === 'estudio' && (
                    <button
                      type="button"
                      onClick={() => setEstudioThinking((t) => (t === 'MEDIUM' ? 'HIGH' : 'MEDIUM'))}
                      title="Nivel de razonamiento en marcha Estudio"
                      className="px-2 py-1 rounded-full bg-[#282A2C] text-[10px] font-mono text-[#C4C7C5] hover:text-white cursor-pointer"
                    >
                      {estudioThinking}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={sendingChat || !chatInput.trim()}
                    onClick={sendChat}
                    className="w-7 h-7 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] flex items-center justify-center disabled:opacity-35 cursor-pointer transition"
                    title="Enviar"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M5 12h14M13 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>
            </Panel>
          </>
        )}
        </PanelGroup>

        {/* MODAL @DRIVE (GOOGLE DOCS / SHEETS / CSV) */}
        <DrivePickerModalReact
          open={driveModalOpen}
          initialQuery={driveInitialQuery}
          onOpenChange={setDriveModalOpen}
          onImportContent={(title, content, sourceLabel) => {
            setCopilotOpen(true);
            setChatInput(
              `Analizá e integrá este documento de ${sourceLabel} ("${title}") en mi pieza actual:\n\n${content.slice(0, 6000)}`
            );
            setStatusBanner(`📄 Cargado desde ${sourceLabel}: "${title}" listo en el Copiloto.`);
          }}
        />

        {/* MODAL @VISUAL + @WIKI (RADIX DIALOG + TABS) */}
        <VisualIngestModalReact
          open={visualModalOpen}
          initialTab={visualModalTab}
          initialWikiQuery={visualWikiQuery}
          piezaId={activePiece?.id || ''}
          evidencias={evidencias}
          onRefreshEvidencias={loadEvidencias}
          onOpenChange={setVisualModalOpen}
          onUploaded={(ev, updatedPiece) => {
            if (updatedPiece) setActivePiece(updatedPiece);
            setZoomImageUrl(ev.url_publica);
            setStatusBanner(`✅ Lámina guardada en R2 (${ev.id}) y registrada en evidencia_visual.`);
          }}
          onInsertMarkdown={handleInsertVisualMarkdown}
          onInspectZoom={(ev) => {
            setZoomImageUrl(ev.url_publica);
            setVista('zoom');
          }}
        />

        {/* MODAL CTA "CREAR / PRODUCIR" (RADIX DIALOG) */}
        <Dialog.Root open={ctaModalOpen} onOpenChange={setCtaModalOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-[#1E1F20] border border-white/10 p-5 space-y-4 shadow-2xl text-[#E3E3E3] outline-none">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#A8C7FA]">
                    Despacho Multicanal · Cloud Run
                  </div>
                  <Dialog.Title className="text-base font-medium text-white mt-0.5">
                    Crear / Producir desde D1
                  </Dialog.Title>
                </div>
                <Dialog.Close className="text-[#9AA0A6] hover:text-white cursor-pointer px-2">✕</Dialog.Close>
              </div>

              {activePiece && (
                <>
                  <p className="text-xs text-[#9AA0A6] leading-relaxed">
                    Envía únicamente <code className="text-[#E3E3E3]">{activePiece.id}</code> a Cloud Run (
                    <code className="text-[#A8C7FA]">/api/estudio/producir</code>). Los canales ya producidos se omiten automáticamente.
                  </p>

                  <div className="space-y-2 text-xs">
                    {[
                      { id: 'webAstro', label: 'Web Astro (Hemeroteca / Alternative)' },
                      { id: 'keystaticRespaldo', label: 'Respaldo marginal Keystatic' },
                      { id: 'rssAudio', label: 'Audio Podcast RSS (es-ES-Studio-F -> R2)' },
                    { id: 'remotion', label: 'Manifiesto Video Remotion 9:16 (R2)' },
                    { id: 'veoFlow', label: 'Storyboard Documental Veo / Flow (R2)' },
                  ].map((ch) => {
                      const info = parsedCanales?.[ch.id];
                      const estado = info?.estado || 'pendiente';
                      const link = info?.directUrl || info?.r2AudioUrl || info?.manifestUrl || null;
                      return (
                        <label
                          key={ch.id}
                          className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#131314] border border-white/[0.06] cursor-pointer hover:border-white/15 transition"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedCanales[ch.id])}
                              onChange={(e) =>
                                setSelectedCanales((prev) => ({ ...prev, [ch.id]: e.target.checked }))
                              }
                              className="accent-[#A8C7FA]"
                            />
                            <span className="text-[#E3E3E3] truncate">{ch.label}</span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            {link && (
                              <a
                                href={link}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-[10px] font-mono text-[#A8C7FA] underline"
                              >
                                Ver ↗
                              </a>
                            )}
                            <span className="px-2 py-0.5 rounded-full bg-[#282A2C] font-mono text-[10px] text-[#A8C7FA]">
                              {estado}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <label className="inline-flex items-center gap-2 text-[11px] text-[#9AA0A6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={forceRegen}
                      onChange={(e) => setForceRegen(e.target.checked)}
                      className="accent-[#A8C7FA]"
                    />
                    <span>Forzar regeneración incluso en canales ya listos</span>
                  </label>

                  {produceReport && (
                    <div
                      className={`p-3 rounded-xl text-xs border space-y-1.5 ${
                        produceReport.ok
                          ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                          : 'bg-red-950/30 border-red-500/30 text-red-200'
                      }`}
                    >
                      <div className="font-medium">
                        {produceReport.ok
                          ? '✅ Producción ejecutada en Cloud Run'
                          : `⚠️ ${produceReport.error || 'Error'}`}
                      </div>
                      {produceReport.results &&
                        Object.entries(produceReport.results).map(([k, r]: [string, any]) => (
                          <div key={k} className="font-mono text-[11px] flex items-center justify-between gap-2">
                            <span>
                              {k}: {r?.skipped ? 'omitido (ya listo)' : r?.ok ? 'OK' : r?.error}
                            </span>
                            {r?.directUrl && (
                              <a href={r.directUrl} target="_blank" rel="noopener noreferrer" className="text-[#A8C7FA] underline">
                                Abrir ↗
                              </a>
                            )}
                            {r?.r2AudioUrl && (
                              <a href={r.r2AudioUrl} target="_blank" rel="noopener noreferrer" className="text-[#A8C7FA] underline">
                                MP3 ↗
                              </a>
                            )}
                            {r?.manifestUrl && (
                              <a href={r.manifestUrl} target="_blank" rel="noopener noreferrer" className="text-[#A8C7FA] underline">
                                JSON ↗
                              </a>
                            )}
                          </div>
                        ))}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <Dialog.Close className="px-4 py-1.5 rounded-full bg-[#282A2C] text-xs text-[#E3E3E3] hover:bg-[#33363A] cursor-pointer">
                      Cerrar
                    </Dialog.Close>
                    <button
                      type="button"
                      disabled={producing}
                      onClick={runProductionFanOut}
                      className="px-5 py-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold cursor-pointer transition disabled:opacity-50"
                    >
                      {producing ? 'Produciendo en Cloud Run...' : 'Ejecutar Fan-Out'}
                    </button>
                  </div>
                </>
              )}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </Tooltip.Provider>
  );
};

export default EstudioIDEReact;
