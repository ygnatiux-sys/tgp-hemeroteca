<script lang="ts">
  // src/components/estudio/VisualIngestDrawer.svelte
  // Herramienta @visual: Local (WebP client-side) · Google Drive/Photos · Wikimedia Commons -> R2 + D1 (evidencia_visual)

  import { onMount } from 'svelte';
  import { openGooglePicker } from '../../lib/google-picker';
  import WikimediaGalleryInbox from '../WikimediaGalleryInbox.svelte';

  export let open = false;
  export let piezaId = '';
  export let onClose: () => void = () => {};
  export let onUploaded: (evidencia: any, updatedPiece: any) => void = () => {};
  export let onInsertMarkdown: (evidencia: any) => void = () => {};

  let items: any[] = [];
  let loadingList = false;
  let uploading = false;
  let errorMsg: string | null = null;
  let pickerLoading = false;
  let isWikiInboxOpen = false;
  let setAsHero = true;
  let fileInputEl: HTMLInputElement;

  async function loadEvidencias() {
    loadingList = true;
    try {
      const res = await fetch('/api/estudio/visual');
      const data = await res.json();
      if (data.ok) items = data.items || [];
    } catch {}
    loadingList = false;
  }

  $: if (open) {
    loadEvidencias();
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

  async function uploadFile(file: File, origen: 'local' | 'fotos' | 'drive' = 'local') {
    uploading = true;
    errorMsg = null;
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
      await loadEvidencias();
      onUploaded(data.evidencia, data.piece);
    } catch (err: any) {
      errorMsg = err?.message || 'Error subiendo evidencia visual';
    } finally {
      uploading = false;
    }
  }

  function handleLocalChange(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) uploadFile(file, 'local');
  }

  function handleGooglePicker() {
    pickerLoading = true;
    errorMsg = null;
    openGooglePicker({
      onSelect: (file: File) => {
        pickerLoading = false;
        uploadFile(file, 'fotos');
      },
      onError: (err) => {
        pickerLoading = false;
        if (!['PICKER_RENDERED', 'PICKER_CLOSED', 'PICKER_TIMEOUT'].includes(err.message)) {
          errorMsg = `Google Picker: ${err.message}`;
        }
      },
    });
  }

  async function handleWikiSelect(detail: any) {
    isWikiInboxOpen = false;
    const url = detail?.url || detail?.imageUrl || detail?.thumbUrl;
    if (!url) return;
    uploading = true;
    errorMsg = null;
    try {
      const res = await fetch('/api/estudio/visual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceUrl: url,
          origen: 'wikimedia',
          fuente_original_url: detail?.descriptionUrl || url,
          licencia: detail?.license || 'Wikimedia Commons CC',
          atribucion: detail?.author || detail?.artist || 'Wikimedia Commons',
          alt_text: detail?.title || 'Imagen patrimonial Wikimedia',
          caption_editorial: detail?.description || detail?.title || '',
          pieza_id: piezaId,
          set_as_hero: setAsHero,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error espejando imagen Wikimedia en R2');
      await loadEvidencias();
      onUploaded(data.evidencia, data.piece);
    } catch (err: any) {
      errorMsg = err?.message || 'Error importando Wikimedia';
    } finally {
      uploading = false;
    }
  }

  onMount(() => {
    if (open) loadEvidencias();
  });
</script>

{#if open}
  <div class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
    <div class="w-full max-w-2xl max-h-[85vh] rounded-2xl bg-[#1E1F20] border border-white/10 shadow-2xl flex flex-col overflow-hidden">
      <div class="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
        <div>
          <div class="text-[10px] font-mono uppercase tracking-wider text-[#A8C7FA]">@visual · R2 + D1 (evidencia_visual)</div>
          <h3 class="text-sm font-medium text-white">Ingesta y Catálogo Visual</h3>
        </div>
        <button type="button" on:click={onClose} class="text-[#9AA0A6] hover:text-white cursor-pointer px-2">✕</button>
      </div>

      <div class="p-5 overflow-y-auto space-y-4">
        <!-- 3 fuentes de ingesta -->
        <div class="flex flex-wrap items-center gap-2">
          <input bind:this={fileInputEl} type="file" accept="image/*" class="hidden" on:change={handleLocalChange} />
          <button
            type="button"
            disabled={uploading}
            on:click={() => fileInputEl?.click()}
            class="px-3.5 py-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-medium cursor-pointer transition disabled:opacity-50"
          >
            Subir archivo local (.WebP)
          </button>
          <button
            type="button"
            disabled={uploading || pickerLoading}
            on:click={handleGooglePicker}
            class="px-3.5 py-2 rounded-full bg-[#282A2C] hover:bg-[#33363A] text-[#E3E3E3] border border-white/10 text-xs cursor-pointer transition disabled:opacity-50"
          >
            {pickerLoading ? 'Abriendo Picker...' : 'Google Drive / Fotos'}
          </button>
          <button
            type="button"
            disabled={uploading}
            on:click={() => (isWikiInboxOpen = true)}
            class="px-3.5 py-2 rounded-full bg-[#282A2C] hover:bg-[#33363A] text-[#A8C7FA] border border-white/10 text-xs cursor-pointer transition disabled:opacity-50"
          >
            Wikimedia Commons (CC0)
          </button>
        </div>

        <label class="inline-flex items-center gap-2 text-xs text-[#C4C7C5] cursor-pointer">
          <input type="checkbox" bind:checked={setAsHero} class="accent-[#A8C7FA]" />
          <span>Vincular automáticamente como portada principal (`heroImage` + `ImageObject` en JSON-LD)</span>
        </label>

        {#if uploading}
          <div class="text-xs text-[#A8C7FA] flex items-center gap-2">
            <span class="w-2 h-2 rounded-full bg-[#A8C7FA] animate-pulse"></span>
            <span>Subiendo a Cloudflare R2 y registrando en `evidencia_visual`...</span>
          </div>
        {/if}

        {#if errorMsg}
          <div class="p-2.5 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200">{errorMsg}</div>
        {/if}

        <!-- Catálogo reciente en D1 -->
        <div class="space-y-2 pt-2 border-t border-white/[0.08]">
          <div class="flex items-center justify-between text-xs text-[#9AA0A6]">
            <span>Evidencia ya registrada en R2 / D1</span>
            <span>{items.length} imágenes</span>
          </div>

          {#if loadingList}
            <div class="text-xs text-[#9AA0A6]">Cargando catálogo...</div>
          {:else if items.length === 0}
            <div class="text-xs text-[#9AA0A6] py-4 text-center">Todavía no hay imágenes en `evidencia_visual`. Subí la primera arriba.</div>
          {:else}
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {#each items as ev}
                <div class="rounded-xl bg-[#131314] border border-white/[0.07] overflow-hidden flex flex-col">
                  <div class="aspect-[4/3] bg-black overflow-hidden">
                    <img src={ev.url_publica} alt={ev.alt_text} loading="lazy" class="w-full h-full object-cover" />
                  </div>
                  <div class="p-2.5 space-y-1.5 flex-1 flex flex-col justify-between">
                    <div>
                      <div class="text-[11px] text-white truncate font-medium">{ev.alt_text}</div>
                      <div class="text-[10px] font-mono text-[#9AA0A6] truncate">{ev.origen} · {ev.licencia || 'R2'}</div>
                    </div>
                    <button
                      type="button"
                      on:click={() => onInsertMarkdown(ev)}
                      class="w-full py-1 rounded-lg bg-[#282A2C] hover:bg-[#33363A] text-[10px] text-[#A8C7FA] cursor-pointer transition"
                    >
                      Insertar en ensayo
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

{#if isWikiInboxOpen}
  <WikimediaGalleryInbox
    isOpen={isWikiInboxOpen}
    on:close={() => (isWikiInboxOpen = false)}
    on:select={(e) => handleWikiSelect(e.detail)}
  />
{/if}
