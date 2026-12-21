<script lang="ts">
  // src/components/estudio/EstudioIDE.svelte
  // Estudio Conversacional TGP (/estudio) — Layout IDE 3 Zonas (Dark Material You)
  // Fase 1: Riel izquierdo fino + Lienzo vivo con Inspector deslizable + Copiloto derecho (3 marchas, @ y /, D1 ?draft=)

  import { onMount } from 'svelte';
  import { marked } from 'marked';
  import type { HiloChatRow, MarchaModelo, PiezaMaestraRow } from '../../lib/estudio-core';
  import VisualIngestDrawer from './VisualIngestDrawer.svelte';

  type VistaLienzo = 'hemeroteca' | 'borradores' | 'grafo' | 'revista' | 'cytoscape';
  type InspectorTab =
    | 'frontmatter_json'
    | 'aparato_critico_json'
    | 'schema_jsonld'
    | 'bloque_audio_rss_json'
    | 'bloque_remotion_json'
    | 'bloque_veo_flow_json'
    | 'estado_canales_json';

  let vista: VistaLienzo = 'hemeroteca';
  let margenPx: 0 | 14 | 24 = 14;
  let inspectorOpen = false;
  let inspectorTab: InspectorTab = 'frontmatter_json';
  let inspectorDraftText = '';
  let inspectorError: string | null = null;
  let visualDrawerOpen = false;
  let ctaModalOpen = false;
  let selectedCanales: Record<string, boolean> = {
    webAstro: true,
    rssAudio: false,
    remotion: false,
    veoFlow: false,
    keystaticRespaldo: true,
  };
  let producing = false;
  let produceReport: any = null;

  async function runProductionFanOut() {
    if (!activePiece || producing) return;
    const canales = Object.entries(selectedCanales)
      .filter(([, on]) => on)
      .map(([k]) => k);
    if (!canales.length) return;

    producing = true;
    produceReport = null;
    try {
      const res = await fetch('/api/estudio/producir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pieza_id: activePiece.id,
          canales,
          force: false,
        }),
      });
      const data = await res.json();
      produceReport = data;
      if (data.ok && data.piece) {
        activePiece = data.piece;
        await loadDraftList();
      }
    } catch (err: any) {
      produceReport = { ok: false, error: err?.message || 'Fallo al despachar a Cloud Run' };
    } finally {
      producing = false;
    }
  }

  // Estado D1 (piezas_maestras + hilos_chat)
  let drafts: Partial<PiezaMaestraRow>[] = [];
  let activePiece: PiezaMaestraRow | null = null;
  let messages: HiloChatRow[] = [];
  let loadingDraft = false;
  let savingPiece = false;
  let statusBanner: string | null = null;

  // Copiloto derecho (3 marchas + autocompletado @ y /)
  let chatInput = '';
  let marcha: MarchaModelo = 'estudio';
  let estudioThinking: 'MEDIUM' | 'HIGH' = 'MEDIUM';
  let sendingChat = false;
  let lastModelUsed = '';
  let feedEl: HTMLDivElement;

  const AT_COMMANDS = [
    { token: '@visual', label: '@visual', desc: 'Ingerir imagen (Local / Drive / Fotos / Wikimedia -> R2 + D1)' },
    { token: '@archivo ', label: '@archivo', desc: 'Consultar Biblioteca Turso (1.514 libros) y notas/nodos D1' },
  ];

  const SLASH_COMMANDS = [
    { token: '/estructurar ', label: '/estructurar', desc: 'Armar ensayo en 7 pasos + aparato crítico inicial en D1' },
    { token: '/seo ', label: '/seo', desc: 'Generar frontmatter_json + Schema JSON-LD (@graph ScholarlyArticle)' },
    { token: '/audio ', label: '/audio', desc: 'Adaptar guion oral rioplatense + bloque_audio_rss_json' },
    { token: '/remotion ', label: '/remotion', desc: 'Armar escenas 9:16 en bloque_remotion_json' },
    { token: '/veo ', label: '/veo', desc: 'Redactar storyboard documental 35mm en bloque_veo_flow_json' },
    { token: '/publicar', label: '/publicar', desc: 'Marcar pieza lista y abrir panel CTA de despacho Cloud Run' },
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

  $: autocompleteMode = (() => {
    const trimmed = chatInput.trimStart();
    if (trimmed.endsWith('@') || /(?:^|\s)@[a-z]*$/i.test(chatInput)) return 'at';
    if (trimmed.startsWith('/') && !trimmed.includes(' ')) return 'slash';
    return null;
  })();

  $: autocompleteItems = (() => {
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
  })();

  $: renderedPreviewHtml = activePiece?.cuerpo_markdown
    ? String(marked.parse(activePiece.cuerpo_markdown))
    : '';

  $: parsedFrontmatter = (() => {
    try {
      return JSON.parse(activePiece?.frontmatter_json || '{}');
    } catch {
      return {};
    }
  })();

  $: parsedAparato = (() => {
    try {
      return JSON.parse(activePiece?.aparato_critico_json || '{}');
    } catch {
      return {};
    }
  })();

  $: parsedCanales = (() => {
    try {
      return JSON.parse(activePiece?.estado_canales_json || '{}');
    } catch {
      return {};
    }
  })();

  $: if (activePiece && inspectorOpen) {
    inspectorDraftText = activePiece[inspectorTab] || '{}';
    inspectorError = null;
  }

  function applyAutocomplete(token: string) {
    if (token === '@visual') {
      chatInput = chatInput.replace(/@[a-z]*$/i, '').trim();
      visualDrawerOpen = true;
      return;
    }
    if (autocompleteMode === 'at') {
      chatInput = chatInput.replace(/@[a-z]*$/i, token);
    } else if (autocompleteMode === 'slash') {
      chatInput = token;
    }
  }

  async function saveInspectorBlock() {
    if (!activePiece) return;
    inspectorError = null;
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
      if (!data.ok) throw new Error(data.error || 'Error guardando bloque JSON');
      activePiece = data.piece;
      statusBanner = `✅ Bloque ${inspectorTab} guardado en D1.`;
    } catch (err: any) {
      inspectorError = `JSON inválido o error de guardado: ${err?.message || err}`;
    }
  }

  async function handleInsertVisualMarkdown(ev: any) {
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
      activePiece = data.piece;
      visualDrawerOpen = false;
      statusBanner = `✅ Evidencia ${ev.id} insertada en el ensayo.`;
    }
  }

  function syncDraftUrl(id: string) {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('draft', id);
    window.history.replaceState({}, '', url.toString());
  }

  async function loadDraftList() {
    const res = await fetch('/api/estudio/drafts');
    const data = await res.json();
    if (data.ok) drafts = data.drafts || [];
  }

  async function openDraft(id: string) {
    loadingDraft = true;
    statusBanner = null;
    try {
      const res = await fetch(`/api/estudio/drafts?id=${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'No se pudo cargar el borrador');
      activePiece = data.piece;
      messages = data.messages || [];
      syncDraftUrl(id);
      if (vista === 'borradores') vista = 'hemeroteca';
    } catch (err: any) {
      statusBanner = `⚠️ ${err?.message || 'Error cargando borrador'}`;
    } finally {
      loadingDraft = false;
    }
  }

  async function createNewDraft() {
    loadingDraft = true;
    statusBanner = null;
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
      activePiece = data.piece;
      messages = [];
      syncDraftUrl(data.piece.id);
      await loadDraftList();
      vista = 'hemeroteca';
    } catch (err: any) {
      statusBanner = `⚠️ ${err?.message || 'Error creando borrador'}`;
    } finally {
      loadingDraft = false;
    }
  }

  async function saveTitleOrCollection() {
    if (!activePiece || savingPiece) return;
    savingPiece = true;
    try {
      const res = await fetch('/api/estudio/drafts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activePiece.id,
          titulo: activePiece.titulo,
          subtitulo: activePiece.subtitulo,
          coleccion: activePiece.coleccion,
        }),
      });
      const data = await res.json();
      if (data.ok && data.piece) {
        activePiece = data.piece;
        await loadDraftList();
      }
    } finally {
      savingPiece = false;
    }
  }

  async function sendChat() {
    const text = chatInput.trim();
    if (!text || sendingChat) return;

    if (text === '/publicar') {
      chatInput = '';
      ctaModalOpen = true;
      return;
    }

    if (text === '@visual') {
      chatInput = '';
      visualDrawerOpen = true;
      return;
    }

    if (!activePiece) {
      await createNewDraft();
    }
    if (!activePiece) return;

    chatInput = '';
    sendingChat = true;
    statusBanner = null;

    // Si incluye @archivo <consulta>, primero buscamos citas reales en Turso (1.514 libros) + D1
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
            statusBanner = `📚 @archivo recuperó ${(aData.tursoHits || []).length} citas Turso + ${(aData.d1Nodos || []).length} nodos del Grafo.`;
          }
        }
      } catch {}
    }

    const optimistic: HiloChatRow = {
      id: `tmp_${Date.now()}`,
      pieza_id: activePiece.id,
      rol: 'usuario',
      modelo_usado: null,
      marcha,
      contenido: text,
      creado_en: new Date().toISOString(),
    };
    messages = [...messages, optimistic];
    scrollFeed();

    try {
      const res = await fetch('/api/estudio/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          piezaId: activePiece.id,
          message: enrichedMessage,
          marcha,
          estudioThinking,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error en el copiloto');

      messages = [...messages, data.message];
      lastModelUsed = data.modelUsed || '';
      if (data.piece) {
        activePiece = data.piece;
        if (data.pieceUpdated) {
          await loadDraftList();
        }
      }
      scrollFeed();
    } catch (err: any) {
      statusBanner = `⚠️ ${err?.message || 'Fallo al consultar el proxy Gemini'}`;
    } finally {
      sendingChat = false;
    }
  }

  function scrollFeed() {
    setTimeout(() => {
      if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;
    }, 30);
  }

  function cycleMargin() {
    const order: Array<0 | 14 | 24> = [14, 24, 0];
    margenPx = order[(order.indexOf(margenPx) + 1) % order.length];
  }

  onMount(async () => {
    await loadDraftList();
    const draftId = new URLSearchParams(window.location.search).get('draft');
    if (draftId) {
      await openDraft(draftId);
    } else if (drafts.length > 0 && drafts[0].id) {
      await openDraft(drafts[0].id);
    } else {
      await createNewDraft();
    }
  });
</script>

<div class="h-screen w-screen flex bg-[#131314] text-[#E3E3E3] overflow-hidden select-none">
  <!-- ZONA 1: RIEL IZQUIERDO FINO (54px) ESTILO ANTIGRAVITY -->
  <aside class="w-[54px] shrink-0 h-full bg-[#131314] border-r border-white/[0.07] flex flex-col items-center justify-between py-2.5 z-30">
    <div class="flex flex-col items-center gap-1.5 w-full px-1.5">
      <a
        href="/tgp-app"
        title="Centralita TGP"
        class="w-9 h-9 rounded-xl flex items-center justify-center text-[11px] font-semibold tracking-wider text-[#C4C7C5] hover:bg-[#282A2C] hover:text-white transition mb-1"
      >
        TGP
      </a>
      <div class="w-6 h-px bg-white/[0.08] mb-1"></div>

      {#each [
        { id: 'borradores', label: 'Borradores D1', icon: 'M4 5h16M4 12h16M4 19h10' },
        { id: 'hemeroteca', label: 'Vista Hemeroteca', icon: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14l-5-3-5 3-6-3V5z' },
        { id: 'grafo', label: 'Grafo BentoCards', icon: 'M6 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm12 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm-6 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7.8 6.5l3 8M16.2 6.5l-3 8' },
        { id: 'revista', label: 'Revistero Visual', icon: 'M3 5h8v14H3zM13 5h8v14h-8z' },
        { id: 'cytoscape', label: 'TGP Grapher (+1.514)', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z' }
      ] as item}
        <button
          type="button"
          on:click={() => (vista = item.id as VistaLienzo)}
          title={item.label}
          class="relative w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer {vista === item.id
            ? 'bg-[#282A2C] text-[#A8C7FA]'
            : 'text-[#9AA0A6] hover:bg-white/[0.06] hover:text-[#E3E3E3]'}"
        >
          {#if vista === item.id}
            <span class="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full bg-[#A8C7FA]"></span>
          {/if}
          <svg class="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
            <path d={item.icon} />
          </svg>
        </button>
      {/each}
    </div>

    <div class="flex flex-col items-center gap-1.5 w-full px-1.5">
      <div class="w-6 h-px bg-white/[0.08] mb-0.5"></div>
      <button
        type="button"
        on:click={() => (inspectorOpen = !inspectorOpen)}
        title="Inspector Técnico (Frontmatter · Aparato Crítico · JSON-LD · Guiones)"
        class="w-10 h-10 rounded-xl flex items-center justify-center text-xs font-mono transition cursor-pointer {inspectorOpen
          ? 'bg-[#004A77] text-[#C2E7FF]'
          : 'text-[#9AA0A6] hover:bg-white/[0.06] hover:text-white'}"
      >
        {'{}'}
      </button>
      <button
        type="button"
        on:click={cycleMargin}
        title="Ajustar margen del lienzo ({margenPx}px)"
        class="w-10 h-10 rounded-xl flex items-center justify-center text-[#9AA0A6] hover:bg-white/[0.06] hover:text-white transition cursor-pointer"
      >
        <svg class="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65">
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <rect x="7" y="7" width="10" height="10" rx="1.5" />
        </svg>
      </button>
    </div>
  </aside>

  <!-- ZONA 2: LIENZO VIVO CENTRAL + INSPECTOR DESLIZABLE -->
  <div class="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
    <!-- Barra superior minimalista 48px -->
    <header class="h-12 shrink-0 px-4 bg-[#131314] border-b border-white/[0.06] flex items-center justify-between gap-3">
      <div class="flex items-center gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          on:click={createNewDraft}
          title="Crear nueva pieza maestra en D1"
          class="px-2.5 py-1 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.08] text-xs text-[#E3E3E3] shrink-0 cursor-pointer transition"
        >
          + Nuevo
        </button>

        {#if activePiece}
          <input
            type="text"
            bind:value={activePiece.titulo}
            on:blur={saveTitleOrCollection}
            class="bg-transparent text-sm font-medium text-white outline-none border-b border-transparent focus:border-[#A8C7FA]/50 truncate min-w-[140px] flex-1 max-w-md"
          />
          <select
            bind:value={activePiece.coleccion}
            on:change={saveTitleOrCollection}
            class="hidden md:block bg-[#1E1F20] border border-white/[0.08] rounded-full px-2.5 py-1 text-[11px] text-[#C4C7C5] outline-none cursor-pointer"
          >
            <option value="ensayos-cinematicos">ensayos-cinematicos</option>
            <option value="arquetipos-globales">arquetipos-globales</option>
            <option value="hemeroteca">hemeroteca</option>
            <option value="tgp-alternative">tgp-alternative</option>
          </select>
          <span class="hidden xl:inline-block font-mono text-[10px] text-[#9AA0A6] px-2 py-0.5 rounded-full bg-[#1E1F20]">
            ?draft={activePiece.id}
          </span>
        {/if}
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          on:click={() => (inspectorOpen = !inspectorOpen)}
          class="px-3 py-1.5 rounded-full text-xs border transition cursor-pointer {inspectorOpen
            ? 'bg-[#282A2C] border-[#A8C7FA]/40 text-[#A8C7FA]'
            : 'bg-[#1E1F20] border-white/[0.08] text-[#C4C7C5] hover:text-white'}"
        >
          Inspector
        </button>

        <a
          href="/agenda"
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir Agenda TGP (Ideas, Desarrollos y RAG de Chats)"
          class="px-3 py-1.5 rounded-full text-xs border bg-[#1E1F20] border-[#d4af37]/35 text-[#e6c77a] hover:bg-[#282A2C] hover:text-white transition"
        >
          Agenda
        </a>

        <!-- BOTÓN CTA GRANDE (ÚNICO DISPARADOR CLOUD RUN EN FASE 3) -->
        <button
          type="button"
          on:click={() => (ctaModalOpen = true)}
          class="px-4 py-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold tracking-wide cursor-pointer transition shadow-sm"
        >
          Crear / Producir
        </button>
      </div>
    </header>

    {#if statusBanner}
      <div class="px-4 py-1.5 bg-amber-950/40 border-b border-amber-500/20 text-xs text-amber-200 flex items-center justify-between">
        <span>{statusBanner}</span>
        <button type="button" on:click={() => (statusBanner = null)} class="text-amber-300 cursor-pointer">✕</button>
      </div>
    {/if}

    <!-- ÁREA PROTAGONISTA CON MARGEN GENEROSO EDITABLE -->
    <div
      class="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#131314] transition-all duration-200"
      style="padding: {margenPx}px;"
    >
      <main
        class="flex-1 min-h-0 overflow-hidden bg-[#18191B] flex flex-col {margenPx > 0
          ? 'rounded-2xl border border-white/[0.08]'
          : ''}"
      >
        {#if vista === 'borradores'}
          <div class="p-6 overflow-y-auto space-y-4 select-text">
            <div class="flex items-center justify-between">
              <h2 class="text-sm font-medium text-white">Borradores en Cloudflare D1 (`piezas_maestras`)</h2>
              <span class="text-xs text-[#9AA0A6]">{drafts.length} registros</span>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              {#each drafts as d}
                <button
                  type="button"
                  on:click={() => d.id && openDraft(d.id)}
                  class="text-left p-4 rounded-2xl bg-[#1E1F20] hover:bg-[#282A2C] border transition cursor-pointer {activePiece?.id === d.id
                    ? 'border-[#A8C7FA]/50'
                    : 'border-white/[0.06]'}"
                >
                  <div class="flex items-center justify-between text-[10px] font-mono text-[#9AA0A6]">
                    <span>{d.coleccion}</span>
                    <span class="px-2 py-0.5 rounded-full bg-white/[0.06] text-[#A8C7FA]">{d.estado}</span>
                  </div>
                  <div class="text-sm font-medium text-white mt-1.5">{d.titulo}</div>
                  <div class="text-[11px] font-mono text-[#9AA0A6] mt-1">{d.id}</div>
                </button>
              {/each}
            </div>
          </div>
        {:else if vista === 'grafo'}
          <iframe
            title="Grafo BentoCards"
            src="https://grafo.thegreatpuzzleproject.com/tgp-app/bento-hubs/"
            class="w-full h-full border-0 bg-[#131314]"
          ></iframe>
        {:else if vista === 'revista'}
          <iframe
            title="Revistero Visual"
            src="https://revistero.thegreatpuzzleproject.com/"
            class="w-full h-full border-0 bg-[#131314]"
          ></iframe>
        {:else if vista === 'cytoscape'}
          <iframe
            title="TGP Grapher"
            src="/tgp-app/laboratorio-ontologico"
            class="w-full h-full border-0 bg-[#131314]"
          ></iframe>
        {:else}
          <!-- VISTA HEMEROTECA EN VIVO (PREVIEW EDITORIAL DE LA PIEZA MAESTRA) -->
          <div class="flex-1 overflow-y-auto px-8 py-8 select-text">
            {#if loadingDraft}
              <div class="text-xs text-[#9AA0A6]">Cargando pieza maestra desde D1...</div>
            {:else if activePiece}
              <article class="max-w-3xl mx-auto space-y-6">
                {#if parsedFrontmatter?.heroImage}
                  <figure class="rounded-2xl overflow-hidden border border-white/[0.08] bg-black">
                    <img
                      src={parsedFrontmatter.heroImage}
                      alt={activePiece.titulo}
                      class="w-full max-h-[380px] object-cover"
                    />
                  </figure>
                {/if}

                <div class="space-y-2 border-b border-white/[0.08] pb-5">
                  <div class="flex items-center gap-2 text-[11px] font-mono text-[#A8C7FA] uppercase tracking-wider">
                    <span>{activePiece.coleccion}</span>
                    <span class="text-[#9AA0A6]">·</span>
                    <span class="text-[#9AA0A6]">{activePiece.estado}</span>
                  </div>
                  <h1 class="text-3xl sm:text-4xl font-bold text-white leading-tight" style="font-family: 'Fraunces', serif;">
                    {activePiece.titulo}
                  </h1>
                  {#if activePiece.subtitulo}
                    <p class="text-base text-[#C4C7C5]">{activePiece.subtitulo}</p>
                  {/if}
                </div>

                <div class="prose prose-invert prose-stone max-w-none text-[#E3E3E3] leading-relaxed">
                  {@html renderedPreviewHtml}
                </div>

                <!-- APARATO CRÍTICO VIVO (Anclaje · Etimologías · Fuentes) -->
                {#if parsedAparato?.anclajeEspacioTemporal?.periodo || (parsedAparato?.etimologias?.length > 0) || (parsedAparato?.fuentes?.length > 0)}
                  <section class="mt-8 pt-6 border-t border-white/[0.08] space-y-4">
                    <div class="text-[11px] font-mono uppercase tracking-wider text-[#A8C7FA]">Aparato Crítico Verificado</div>
                    {#if parsedAparato?.anclajeEspacioTemporal?.periodo}
                      <div class="p-3.5 rounded-xl bg-[#1E1F20] border border-white/[0.06] text-xs text-[#E3E3E3] flex flex-wrap gap-3">
                        <span><strong>Período:</strong> {parsedAparato.anclajeEspacioTemporal.periodo}</span>
                        {#if parsedAparato.anclajeEspacioTemporal.datacion}
                          <span>· <strong>Datación:</strong> {parsedAparato.anclajeEspacioTemporal.datacion}</span>
                        {/if}
                      </div>
                    {/if}
                    {#if parsedAparato?.etimologias?.length > 0}
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {#each parsedAparato.etimologias as et}
                          <div class="p-3 rounded-xl bg-[#1E1F20] border border-white/[0.06] text-xs space-y-1">
                            <div class="font-medium text-white">{et.termino} <span class="text-[#9AA0A6] font-normal">({et.lenguaOrigen})</span></div>
                            <div class="font-mono text-[11px] text-[#A8C7FA]">{et.raices}</div>
                            <div class="text-[#C4C7C5]">{et.sentidoEnTexto}</div>
                          </div>
                        {/each}
                      </div>
                    {/if}
                    {#if parsedAparato?.fuentes?.length > 0}
                      <ul class="space-y-1.5 text-xs text-[#C4C7C5]">
                        {#each parsedAparato.fuentes as f}
                          <li class="p-2.5 rounded-xl bg-[#1E1F20] border border-white/[0.06]">
                            <strong class="text-white">{f.autor}</strong> ({f.anio || 's/f'}). <em>{f.obra}</em>{f.editorial ? `, ${f.editorial}` : ''}.
                          </li>
                        {/each}
                      </ul>
                    {/if}
                  </section>
                {/if}
              </article>
            {/if}
          </div>
        {/if}

        <!-- INSPECTOR TÉCNICO DESLIZABLE (OCULTO POR DEFECTO) -->
        {#if inspectorOpen && activePiece}
          <div class="h-64 shrink-0 border-t border-white/[0.08] bg-[#131314] flex flex-col select-text">
            <div class="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.06] overflow-x-auto gap-1">
              <div class="flex items-center gap-1">
                {#each INSPECTOR_TABS as tab}
                  <button
                    type="button"
                    on:click={() => (inspectorTab = tab.id)}
                    class="px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap cursor-pointer transition {inspectorTab === tab.id
                      ? 'bg-[#282A2C] text-[#A8C7FA] font-medium'
                      : 'text-[#9AA0A6] hover:text-white'}"
                  >
                    {tab.label}
                  </button>
                {/each}
              </div>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  on:click={saveInspectorBlock}
                  class="px-2.5 py-1 rounded-full bg-[#004A77] hover:bg-[#005B94] text-[#C2E7FF] text-[10px] font-medium cursor-pointer"
                >
                  Guardar JSON
                </button>
                <button
                  type="button"
                  on:click={() => (inspectorOpen = false)}
                  class="text-xs text-[#9AA0A6] hover:text-white px-2 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>
            {#if inspectorError}
              <div class="px-3 py-1 bg-red-950/50 text-[11px] text-red-200">{inspectorError}</div>
            {/if}
            <textarea
              bind:value={inspectorDraftText}
              spellcheck="false"
              class="flex-1 w-full bg-transparent p-3 text-[11px] font-mono text-[#C4C7C5] leading-relaxed outline-none resize-none"
            ></textarea>
          </div>
        {/if}
      </main>
    </div>
  </div>

  <!-- ZONA 3: COPILOTO EDITORIAL DERECHO (ESTILO GEMINI APP · 3 MARCHAS · @ y /) -->
  <aside class="w-full sm:w-[390px] xl:w-[410px] shrink-0 h-full bg-[#131314] border-l border-white/[0.08] flex flex-col z-30 select-text">
    <div class="h-12 shrink-0 px-4 flex items-center justify-between border-b border-white/[0.06]">
      <div class="flex items-center gap-2">
        <svg class="w-4 h-4 text-[#A8C7FA]" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2c.4 4.8 3.2 7.6 8 8-4.8.4-7.6 3.2-8 8-.4-4.8-3.2-7.6-8-8 4.8-.4 7.6-3.2 8-8Z" />
        </svg>
        <span class="text-sm font-medium text-[#E3E3E3]">Copiloto Editorial</span>
      </div>
      {#if lastModelUsed}
        <span class="text-[10px] font-mono text-[#9AA0A6] px-2 py-0.5 rounded-full bg-[#1E1F20]">
          {lastModelUsed}
        </span>
      {/if}
    </div>

    <!-- Feed de conversación persistido en hilos_chat -->
    <div bind:this={feedEl} class="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
      {#if messages.length === 0}
        <div class="space-y-3 pt-2">
          <p class="text-[13px] text-[#C4C7C5] leading-relaxed">
            Peloteá tu pieza acá sin gastar créditos de Cloud Run. Escribí <code class="px-1.5 py-0.5 rounded bg-[#282A2C] text-[#A8C7FA] text-[11px]">/</code> para transmutar bloques en D1 o <code class="px-1.5 py-0.5 rounded bg-[#282A2C] text-[#A8C7FA] text-[11px]">@</code> para invocar insumos.
          </p>
          <div class="grid grid-cols-2 gap-2">
            {#each ['/estructurar ', '/seo ', '/audio ', '/veo '] as cmd}
              <button
                type="button"
                on:click={() => (chatInput = cmd)}
                class="text-left p-3 rounded-2xl bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.06] text-xs text-[#E3E3E3] cursor-pointer transition"
              >
                <div class="font-mono text-[#A8C7FA]">{cmd.trim()}</div>
                <div class="text-[11px] text-[#9AA0A6] mt-1">Aplicar al borrador ↳</div>
              </button>
            {/each}
          </div>
        </div>
      {:else}
        {#each messages as msg}
          <div class="space-y-1 {msg.rol === 'usuario' ? 'flex flex-col items-end' : ''}">
            {#if msg.rol === 'usuario'}
              <div class="max-w-[88%] px-3.5 py-2.5 rounded-2xl rounded-tr-sm bg-[#282A2C] text-[13px] text-[#E3E3E3]">
                {msg.contenido}
              </div>
            {:else}
              <div class="space-y-1.5 text-[13px] text-[#E3E3E3] leading-relaxed">
                <div class="flex items-center gap-1.5 text-[10px] font-mono text-[#9AA0A6]">
                  <span class="px-2 py-0.5 rounded-full bg-[#1E1F20] text-[#A8C7FA]">{msg.marcha || 'estudio'}</span>
                  {#if msg.modelo_usado}
                    <span>· {msg.modelo_usado}</span>
                  {/if}
                </div>
                <div class="whitespace-pre-wrap">{msg.contenido}</div>
              </div>
            {/if}
          </div>
        {/each}
      {/if}

      {#if sendingChat}
        <div class="flex items-center gap-2 text-xs text-[#9AA0A6]">
          <span class="w-2 h-2 rounded-full bg-[#A8C7FA] animate-pulse"></span>
          <span>Pensando en marcha <strong>{marcha}</strong>...</span>
        </div>
      {/if}
    </div>

    <!-- Compositor inferior estilo Gemini App + Menú @ y / + Selector 3 Marchas -->
    <div class="p-3 pt-2 bg-[#131314] border-t border-white/[0.06] relative">
      {#if autocompleteMode && autocompleteItems.length > 0}
        <div class="absolute left-3 right-3 bottom-full mb-2 rounded-2xl bg-[#1E1F20] border border-white/10 p-1.5 shadow-2xl z-50 space-y-0.5">
          {#each autocompleteItems as item}
            <button
              type="button"
              on:click={() => applyAutocomplete(item.token)}
              class="w-full text-left px-3 py-2 rounded-xl hover:bg-[#282A2C] flex flex-col cursor-pointer transition"
            >
              <span class="text-xs font-mono text-[#A8C7FA]">{item.label}</span>
              <span class="text-[11px] text-[#9AA0A6]">{item.desc}</span>
            </button>
          {/each}
        </div>
      {/if}

      <div class="rounded-2xl bg-[#1E1F20] border border-white/[0.08] focus-within:border-[#A8C7FA]/50 p-2.5 space-y-2 transition">
        <textarea
          rows="2"
          bind:value={chatInput}
          on:keydown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendChat();
            }
          }}
          placeholder="Escribí @ para insumos, / para comandos o peloteá ideas..."
          class="w-full bg-transparent text-xs text-[#E3E3E3] placeholder-[#9AA0A6] outline-none resize-none leading-relaxed"
        ></textarea>

        <div class="flex items-center justify-between gap-2 pt-1">
          <!-- Botón rápido @visual + Selector de 3 marchas -->
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              on:click={() => (visualDrawerOpen = true)}
              title="Abrir @visual (Local / Drive / Fotos / Wikimedia -> R2 + D1)"
              class="w-7 h-7 rounded-full bg-[#131314] hover:bg-[#282A2C] border border-white/[0.06] text-[#A8C7FA] flex items-center justify-center cursor-pointer transition"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <circle cx="8.5" cy="9.5" r="1.5" />
                <path d="m21 15-5-5-6 6-3-3-4 4" />
              </svg>
            </button>
            <div class="flex items-center gap-1 bg-[#131314] p-0.5 rounded-full border border-white/[0.06]">
            {#each [
              { id: 'borrador', label: 'Borrador' },
              { id: 'estudio', label: 'Estudio' },
              { id: 'tratado', label: 'Tratado' }
            ] as m}
              <button
                type="button"
                on:click={() => (marcha = m.id as MarchaModelo)}
                class="px-2.5 py-1 rounded-full text-[11px] cursor-pointer transition {marcha === m.id
                  ? 'bg-[#282A2C] text-[#A8C7FA] font-medium'
                  : 'text-[#9AA0A6] hover:text-white'}"
              >
                {m.label}
              </button>
            {/each}
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            {#if marcha === 'estudio'}
              <button
                type="button"
                on:click={() => (estudioThinking = estudioThinking === 'MEDIUM' ? 'HIGH' : 'MEDIUM')}
                title="Nivel de razonamiento en marcha Estudio"
                class="px-2 py-1 rounded-full bg-[#282A2C] text-[10px] font-mono text-[#C4C7C5] hover:text-white cursor-pointer"
              >
                {estudioThinking}
              </button>
            {/if}

            <button
              type="button"
              disabled={sendingChat || !chatInput.trim()}
              on:click={sendChat}
              class="w-7 h-7 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] flex items-center justify-center disabled:opacity-35 cursor-pointer transition"
              title="Enviar"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <path d="M5 12h14M13 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </aside>

  <!-- DRAWER @VISUAL (LOCAL / DRIVE / FOTOS / WIKIMEDIA -> R2 + D1) -->
  <VisualIngestDrawer
    open={visualDrawerOpen}
    piezaId={activePiece?.id || ''}
    onClose={() => (visualDrawerOpen = false)}
    onUploaded={(ev, updatedPiece) => {
      if (updatedPiece) activePiece = updatedPiece;
      statusBanner = `✅ Imagen guardada en R2 (${ev.id}) y registrada en evidencia_visual.`;
    }}
    onInsertMarkdown={handleInsertVisualMarkdown}
  />

  <!-- MODAL CTA "CREAR / PRODUCIR" (FAN-OUT CLOUD RUN EN PARALELO) -->
  {#if ctaModalOpen && activePiece}
    <div class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="w-full max-w-lg rounded-2xl bg-[#1E1F20] border border-white/10 p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-[10px] font-mono uppercase tracking-wider text-[#A8C7FA]">Despacho Multicanal · Cloud Run</div>
            <h3 class="text-base font-medium text-white mt-0.5">Crear / Producir desde D1</h3>
          </div>
          <button type="button" on:click={() => (ctaModalOpen = false)} class="text-[#9AA0A6] hover:text-white cursor-pointer">✕</button>
        </div>

        <p class="text-xs text-[#9AA0A6] leading-relaxed">
          Envía únicamente <code class="text-[#E3E3E3]">{activePiece.id}</code> a Cloud Run (<code class="text-[#A8C7FA]">/api/estudio/producir</code>). Los canales ya producidos se omiten automáticamente para cuidar tus créditos.
        </p>

        <div class="space-y-2 text-xs">
          {#each [
            { id: 'webAstro', label: 'Web Astro (Hemeroteca / Alternative)' },
            { id: 'keystaticRespaldo', label: 'Respaldo marginal Keystatic' },
            { id: 'rssAudio', label: 'Audio Podcast RSS (es-ES-Studio-F -> R2)' },
            { id: 'remotion', label: 'Manifiesto Video Remotion 9:16 (R2)' },
            { id: 'veoFlow', label: 'Storyboard Documental Veo / Flow (R2)' }
          ] as ch}
            <label class="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#131314] border border-white/[0.06] cursor-pointer hover:border-white/15 transition">
              <span class="flex items-center gap-2.5">
                <input type="checkbox" bind:checked={selectedCanales[ch.id]} class="accent-[#A8C7FA]" />
                <span class="text-[#E3E3E3]">{ch.label}</span>
              </span>
              <span class="px-2 py-0.5 rounded-full bg-[#282A2C] font-mono text-[10px] text-[#A8C7FA]">
                {parsedCanales?.[ch.id]?.estado || 'pendiente'}
              </span>
            </label>
          {/each}
        </div>

        {#if produceReport}
          <div class="p-3 rounded-xl text-xs border {produceReport.ok ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200' : 'bg-red-950/30 border-red-500/30 text-red-200'} space-y-1.5">
            <div class="font-medium">{produceReport.ok ? '✅ Producción ejecutada en Cloud Run' : `⚠️ ${produceReport.error || 'Error'}`}</div>
            {#if produceReport.results}
              {#each Object.entries(produceReport.results) as [k, r]}
                <div class="font-mono text-[11px] flex items-center justify-between gap-2">
                  <span>{k}: {(r as any)?.skipped ? 'omitido (ya listo)' : (r as any)?.ok ? 'OK' : (r as any)?.error}</span>
                  {#if (r as any)?.directUrl}
                    <a href={(r as any).directUrl} target="_blank" class="text-[#A8C7FA] underline">Abrir ↗</a>
                  {:else if (r as any)?.r2AudioUrl}
                    <a href={(r as any).r2AudioUrl} target="_blank" class="text-[#A8C7FA] underline">MP3 ↗</a>
                  {:else if (r as any)?.manifestUrl}
                    <a href={(r as any).manifestUrl} target="_blank" class="text-[#A8C7FA] underline">JSON ↗</a>
                  {/if}
                </div>
              {/each}
            {/if}
          </div>
        {/if}

        <div class="flex justify-end gap-2 pt-2">
          <button
            type="button"
            on:click={() => (ctaModalOpen = false)}
            class="px-4 py-1.5 rounded-full bg-[#282A2C] text-xs text-[#E3E3E3] hover:bg-[#33363A] cursor-pointer"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={producing}
            on:click={runProductionFanOut}
            class="px-5 py-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold cursor-pointer transition disabled:opacity-50"
          >
            {producing ? 'Produciendo en Cloud Run...' : 'Ejecutar Fan-Out'}
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
