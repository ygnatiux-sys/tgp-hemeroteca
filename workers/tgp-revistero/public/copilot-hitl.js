// workers/tgp-revistero/public/copilot-hitl.js
// Taller Editorial Silencioso 2027 — Lienzo Desnudo + Copiloto HITL + Motor de Tintas y Formatos
// Analiza en <canvas> orientación, resolución, luminancia y contraste; sugiere A3/A4/A5 y perfiles de tinta.

const INK_PROFILES = {
  carbon: {
    id: 'carbon',
    name: 'Ink Carbon',
    subtitle: 'Monocromo alto contraste · archivo lítico',
    paperBg: '#141518',
    textColor: '#E8EAED',
    mutedColor: '#9AA0A6',
    cssFilter: (c) => `grayscale(1) contrast(${(1.22 * c).toFixed(2)}) brightness(0.96)`,
    defaultGrain: 0.16,
  },
  sepia: {
    id: 'sepia',
    name: 'Ink Sepia',
    subtitle: 'Papel algodón de archivo con grano sutil',
    paperBg: '#1A1713',
    textColor: '#EFE7D8',
    mutedColor: '#B5A892',
    cssFilter: (c) => `sepia(0.55) contrast(${(1.08 * c).toFixed(2)}) brightness(0.95) saturate(0.82)`,
    defaultGrain: 0.22,
  },
  editorialWhite: {
    id: 'editorialWhite',
    name: 'Blanco Editorial',
    subtitle: 'Color corregido y desaturado · tono documental',
    paperBg: '#F4F2EC',
    textColor: '#16171A',
    mutedColor: '#5F6368',
    cssFilter: (c) => `saturate(0.84) contrast(${(1.06 * c).toFixed(2)}) brightness(1.01)`,
    defaultGrain: 0.05,
  },
  asymmetric: {
    id: 'asymmetric',
    name: 'Recorte Asimétrico',
    subtitle: 'Aire de imprenta generoso + bloque de crédito lateral',
    paperBg: '#121316',
    textColor: '#E5E7EB',
    mutedColor: '#8E949E',
    cssFilter: (c) => `saturate(0.88) contrast(${(1.1 * c).toFixed(2)})`,
    defaultGrain: 0.08,
  },
};

const FORMAT_SPECS = {
  A3: { label: 'A3 · 297×420 mm', ratioPortrait: 297 / 420, ratioLandscape: 420 / 297 },
  A4: { label: 'A4 · 210×297 mm', ratioPortrait: 210 / 297, ratioLandscape: 297 / 210 },
  A5: { label: 'A5 · 148×210 mm', ratioPortrait: 148 / 210, ratioLandscape: 210 / 148 },
};

const DEFAULT_SEED_IMAGES = [
  {
    id: 'seed-moai-1',
    cleanTitle: 'Moai Rano Raraku',
    url: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304745000-7605b35d.webp',
    thumbUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304746461-8e655af9.webp',
    author: 'Aurbina',
    license: 'Public domain',
    width: 1944,
    height: 2592,
    source: 'r2',
  },
  {
    id: 'seed-moai-2',
    cleanTitle: 'Ahu Tongariki',
    url: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304748268-25368b4d.webp',
    thumbUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304749158-6db7cce9.webp',
    author: 'Rivi',
    license: 'CC BY-SA 3.0',
    width: 3008,
    height: 2000,
    source: 'r2',
  },
  {
    id: 'seed-moai-3',
    cleanTitle: 'Cantera de Rano Raraku',
    url: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304751138-fb571605.webp',
    thumbUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304752035-cdea0ff4.webp',
    author: 'Rivi',
    license: 'CC BY-SA 3.0',
    width: 3008,
    height: 2000,
    source: 'r2',
  },
];

const state = {
  sourceTab: 'wiki', // 'wiki' | 'vault'
  items: [...DEFAULT_SEED_IMAGES],
  vaultItems: [],
  activeImage: DEFAULT_SEED_IMAGES[0],
  analysis: null,
  preset: {
    format: 'A5',
    orientation: 'portrait',
    ink: 'carbon',
    contrast: 1.0,
    grain: 0.16,
    margin: 28,
  },
  suggestedVariantIdx: 0,
  adjustOpen: false,
  sidebarCollapsed: false,
  busy: false,
};

const $ = (id) => document.getElementById(id);

function proxiedUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.hostname === 'upload.wikimedia.org' || u.hostname === 'thumb.wikimedia.org') {
      return `/api/media-proxy?url=${encodeURIComponent(url)}`;
    }
  } catch {}
  return url;
}

/**
 * Analiza la imagen real en <canvas> (orientación, resolución, luminancia media y rango de contraste).
 */
async function analyzeImageInCanvas(imgItem) {
  const src = proxiedUrl(imgItem.thumbUrl || imgItem.url);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = imgItem.width || img.naturalWidth || 1600;
      const h = imgItem.height || img.naturalHeight || 1200;
      const ratio = w / Math.max(1, h);
      const orientation = ratio >= 1.12 ? 'landscape' : 'portrait';

      let meanLuma = 120;
      let contrastSpan = 140;
      try {
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 64;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 64, 64);
        const data = ctx.getImageData(0, 0, 64, 64).data;
        let sum = 0;
        let minL = 255;
        let maxL = 0;
        for (let i = 0; i < data.length; i += 4) {
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          sum += l;
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
        }
        meanLuma = Math.round(sum / (64 * 64));
        contrastSpan = Math.round(maxL - minL);
      } catch {}

      const format = w >= 2600 && orientation === 'landscape' ? 'A3' : w >= 1500 ? 'A4' : 'A5';
      const lightLabel =
        meanLuma < 85 ? 'Clave baja (sombras densas)' : meanLuma > 165 ? 'Clave alta (luz abierta)' : 'Luz equilibrada';
      const suggestedInk =
        contrastSpan < 110 ? 'carbon' : meanLuma < 95 ? 'sepia' : orientation === 'portrait' ? 'asymmetric' : 'editorialWhite';

      resolve({
        width: w,
        height: h,
        ratio: Number(ratio.toFixed(2)),
        orientation,
        meanLuma,
        contrastSpan,
        lightLabel,
        suggestedFormat: format,
        suggestedInk,
      });
    };
    img.onerror = () => {
      const w = imgItem.width || 1600;
      const h = imgItem.height || 1200;
      const orientation = w >= h ? 'landscape' : 'portrait';
      resolve({
        width: w,
        height: h,
        ratio: Number((w / Math.max(1, h)).toFixed(2)),
        orientation,
        meanLuma: 120,
        contrastSpan: 135,
        lightLabel: 'Luz estándar',
        suggestedFormat: orientation === 'landscape' ? 'A4' : 'A5',
        suggestedInk: 'sepia',
      });
    };
    img.src = src;
  });
}

function renderCanvasStage() {
  const sheet = $('stage-sheet');
  const imgEl = $('stage-img');
  const grainEl = $('stage-grain');
  const capTitle = $('stage-cap-title');
  const capCredit = $('stage-cap-credit');
  const capMeta = $('stage-cap-meta');
  if (!sheet || !imgEl || !state.activeImage) return;

  const profile = INK_PROFILES[state.preset.ink] || INK_PROFILES.carbon;
  const spec = FORMAT_SPECS[state.preset.format] || FORMAT_SPECS.A4;
  const ratio = state.preset.orientation === 'landscape' ? spec.ratioLandscape : spec.ratioPortrait;

  sheet.style.setProperty('--sheet-bg', profile.paperBg);
  sheet.style.setProperty('--sheet-fg', profile.textColor);
  sheet.style.setProperty('--sheet-muted', profile.mutedColor);
  sheet.style.setProperty('--sheet-pad', `${state.preset.margin}px`);
  sheet.style.aspectRatio = String(ratio);
  sheet.dataset.ink = state.preset.ink;
  sheet.dataset.orientation = state.preset.orientation;

  const targetSrc = proxiedUrl(state.activeImage.thumbUrl || state.activeImage.url);
  if (imgEl.dataset.src !== targetSrc) {
    imgEl.dataset.src = targetSrc;
    imgEl.src = targetSrc;
  }
  imgEl.alt = state.activeImage.cleanTitle || 'Lámina TGP';
  imgEl.style.filter = profile.cssFilter(state.preset.contrast);

  if (grainEl) {
    grainEl.style.opacity = String(state.preset.grain);
  }
  if (capTitle) capTitle.textContent = state.activeImage.cleanTitle || 'Sin título';
  if (capCredit) {
    capCredit.textContent = `${state.activeImage.author || 'Wikimedia Commons'} · ${state.activeImage.license || 'CC BY-SA'}`;
  }
  if (capMeta) {
    capMeta.textContent = `${state.preset.format} ${state.preset.orientation === 'landscape' ? 'Apaisado' : 'Vertical'} · ${profile.name}`;
  }
}

function renderCopilotCard() {
  const host = $('copilot-card-host');
  if (!host || !state.activeImage) return;

  const a = state.analysis;
  const profile = INK_PROFILES[state.preset.ink] || INK_PROFILES.carbon;
  const fmt = FORMAT_SPECS[state.preset.format] || FORMAT_SPECS.A4;

  const diagLine = a
    ? `${a.width}×${a.height}px · ${a.orientation === 'landscape' ? 'Apaisada' : 'Vertical'} · ${a.lightLabel}`
    : 'Analizando resolución y rango tonal…';

  host.innerHTML = `
    <div class="hitl-card">
      <div class="hitl-card-head">
        <span class="hitl-eyebrow">Propuesta del Copiloto</span>
        <span class="hitl-tag">${state.preset.format} · ${profile.name}</span>
      </div>

      <p class="hitl-summary">
        Para <strong>${escapeHtml(state.activeImage.cleanTitle || 'esta lámina')}</strong> (${diagLine}),
        sugiero pliego <strong>${fmt.label}</strong> (${state.preset.orientation === 'landscape' ? 'apaisado' : 'vertical'})
        con revelado <strong>${profile.name}</strong> — ${profile.subtitle}.
      </p>

      <div class="hitl-actions">
        <button type="button" id="btn-hitl-apply" class="btn-hairline btn-hairline-primary">Aplicar</button>
        <button type="button" id="btn-hitl-variant" class="btn-hairline">Ver otra variante</button>
        <button type="button" id="btn-hitl-adjust" class="btn-hairline ${state.adjustOpen ? 'is-open' : ''}">
          ${state.adjustOpen ? 'Plegar ajustes' : 'Ajustar'}
        </button>
      </div>

      ${
        state.adjustOpen
          ? `
        <div class="hitl-adjust-drawer">
          <div class="adj-row">
            <label>Formato</label>
            <div class="seg-group">
              ${['A3', 'A4', 'A5']
                .map(
                  (f) =>
                    `<button type="button" data-set-fmt="${f}" class="seg-btn ${state.preset.format === f ? 'active' : ''}">${f}</button>`
                )
                .join('')}
              <button type="button" id="btn-toggle-orient" class="seg-btn">
                ${state.preset.orientation === 'landscape' ? 'Apaisado' : 'Vertical'}
              </button>
            </div>
          </div>

          <div class="adj-row">
            <label>Perfil de tinta</label>
            <div class="seg-group seg-wrap">
              ${Object.values(INK_PROFILES)
                .map(
                  (p) =>
                    `<button type="button" data-set-ink="${p.id}" class="seg-btn ${state.preset.ink === p.id ? 'active' : ''}">${p.name}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="adj-slider">
            <div class="adj-slider-head"><span>Contraste</span><span>${Math.round(state.preset.contrast * 100)}%</span></div>
            <input id="sl-contrast" type="range" min="0.75" max="1.45" step="0.02" value="${state.preset.contrast}" />
          </div>

          <div class="adj-slider">
            <div class="adj-slider-head"><span>Grano de papel</span><span>${Math.round(state.preset.grain * 100)}%</span></div>
            <input id="sl-grain" type="range" min="0" max="0.4" step="0.02" value="${state.preset.grain}" />
          </div>

          <div class="adj-slider">
            <div class="adj-slider-head"><span>Aire de imprenta</span><span>${state.preset.margin}px</span></div>
            <input id="sl-margin" type="range" min="12" max="56" step="2" value="${state.preset.margin}" />
          </div>
        </div>
      `
          : ''
      }
    </div>
  `;

  $('btn-hitl-apply')?.addEventListener('click', () => {
    state.adjustOpen = false;
    renderCanvasStage();
    renderCopilotCard();
    setStatus(`Aplicado: ${state.preset.format} · ${INK_PROFILES[state.preset.ink].name}`);
  });

  $('btn-hitl-variant')?.addEventListener('click', () => {
    const keys = Object.keys(INK_PROFILES);
    const nextIdx = (keys.indexOf(state.preset.ink) + 1) % keys.length;
    const nextInk = keys[nextIdx];
    state.preset.ink = nextInk;
    state.preset.grain = INK_PROFILES[nextInk].defaultGrain;
    renderCanvasStage();
    renderCopilotCard();
    setStatus(`Variante activa: ${INK_PROFILES[nextInk].name}`);
  });

  $('btn-hitl-adjust')?.addEventListener('click', () => {
    state.adjustOpen = !state.adjustOpen;
    renderCopilotCard();
  });

  host.querySelectorAll('[data-set-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.preset.format = btn.getAttribute('data-set-fmt');
      renderCanvasStage();
      renderCopilotCard();
    });
  });

  $('btn-toggle-orient')?.addEventListener('click', () => {
    state.preset.orientation = state.preset.orientation === 'landscape' ? 'portrait' : 'landscape';
    renderCanvasStage();
    renderCopilotCard();
  });

  host.querySelectorAll('[data-set-ink]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ink = btn.getAttribute('data-set-ink');
      state.preset.ink = ink;
      state.preset.grain = INK_PROFILES[ink].defaultGrain;
      renderCanvasStage();
      renderCopilotCard();
    });
  });

  $('sl-contrast')?.addEventListener('input', (e) => {
    state.preset.contrast = Number(e.target.value);
    renderCanvasStage();
  });
  $('sl-grain')?.addEventListener('input', (e) => {
    state.preset.grain = Number(e.target.value);
    renderCanvasStage();
  });
  $('sl-margin')?.addEventListener('input', (e) => {
    state.preset.margin = Number(e.target.value);
    renderCanvasStage();
  });
}

function renderThumbStrip() {
  const strip = $('thumb-strip');
  if (!strip) return;
  const list = state.sourceTab === 'vault' ? state.vaultItems : state.items;
  if (!list.length) {
    strip.innerHTML = `<div class="thumb-empty">Sin láminas en esta vista. Probá otra búsqueda.</div>`;
    return;
  }
  strip.innerHTML = list
    .slice(0, 24)
    .map((item) => {
      const isAct = state.activeImage && state.activeImage.id === item.id;
      const src = proxiedUrl(item.thumbUrl || item.url);
      return `
        <button type="button" class="thumb-btn ${isAct ? 'active' : ''}" data-img-id="${escapeHtml(item.id)}" title="${escapeHtml(item.cleanTitle || '')}">
          <img src="${escapeHtml(src)}" alt="" loading="lazy" />
        </button>
      `;
    })
    .join('');

  strip.querySelectorAll('.thumb-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-img-id');
      const found = list.find((x) => String(x.id) === String(id));
      if (found) await selectImage(found);
    });
  });
}

async function selectImage(item) {
  state.activeImage = item;
  state.analysis = null;
  renderThumbStrip();
  renderCanvasStage();
  renderCopilotCard();

  const analysis = await analyzeImageInCanvas(item);
  state.analysis = analysis;
  state.preset.format = analysis.suggestedFormat;
  state.preset.orientation = analysis.orientation;
  state.preset.ink = analysis.suggestedInk;
  state.preset.grain = INK_PROFILES[analysis.suggestedInk].defaultGrain;
  renderCanvasStage();
  renderCopilotCard();
}

/**
 * Hornea la lámina revelada en <canvas> (con perfil de tinta, aire de imprenta y bloque de crédito)
 * y devuelve un Blob .webp listo para subir a R2 o descargar para carrusel.
 */
async function bakeEditorialWebp({ verticalCarousel = false } = {}) {
  const item = state.activeImage;
  if (!item) throw new Error('No hay lámina activa.');
  const profile = INK_PROFILES[state.preset.ink] || INK_PROFILES.carbon;

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('No se pudo cargar la imagen para revelado.'));
    el.src = proxiedUrl(item.thumbUrl || item.url);
  });

  const outW = verticalCarousel ? 1080 : state.preset.orientation === 'landscape' ? 1600 : 1200;
  const outH = verticalCarousel ? 1350 : state.preset.orientation === 'landscape' ? 1130 : 1696;
  const pad = Math.round((state.preset.margin / 28) * 64);
  const footerH = 92;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');

  // Fondo de papel
  ctx.fillStyle = profile.paperBg;
  ctx.fillRect(0, 0, outW, outH);

  // Área de fotografía (object-cover centrado)
  const boxX = pad;
  const boxY = pad;
  const boxW = outW - pad * 2;
  const boxH = outH - pad * 2 - footerH;

  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = boxW / Math.max(1, boxH);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  ctx.save();
  ctx.filter = profile.cssFilter(state.preset.contrast);
  ctx.drawImage(img, sx, sy, sw, sh, boxX, boxY, boxW, boxH);
  ctx.restore();

  // Pie tipográfico editorial con crédito legal
  ctx.fillStyle = profile.textColor;
  ctx.font = '600 22px Georgia, serif';
  ctx.fillText((item.cleanTitle || 'Archivo TGP').slice(0, 58), boxX, outH - pad - 34);

  ctx.fillStyle = profile.mutedColor;
  ctx.font = '400 14px monospace';
  const creditLine = `${item.author || 'Wikimedia Commons'} · ${item.license || 'CC BY-SA'} · ${state.preset.format} ${profile.name}`;
  ctx.fillText(creditLine.slice(0, 86), boxX, outH - pad - 10);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve({ blob, width: outW, height: outH }) : reject(new Error('Fallo al exportar WebP'))),
      'image/webp',
      0.86
    );
  });
}

function setStatus(msg, isError = false) {
  const el = $('copilot-status');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? '#FCA5A5' : '#A8C7FA';
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function runWikiSearch(query) {
  const q = (query || '').trim();
  if (!q) return;
  setStatus(`Buscando "${q}" en Wikimedia Commons…`);
  try {
    const res = await fetch(`/api/wiki-search?q=${encodeURIComponent(q)}&limit=40`);
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.images) || data.images.length === 0) {
      setStatus(`Sin resultados para "${q}". Probá otro término.`, true);
      state.items = [];
      renderThumbStrip();
      return;
    }
    state.sourceTab = 'wiki';
    state.items = data.images;
    setStatus(`${data.images.length} láminas (${data.searchTermEnglish || q})`);
    await selectImage(data.images[0]);
  } catch (err) {
    setStatus(`Error en búsqueda: ${err.message}`, true);
  }
}

async function loadVaultAssets() {
  setStatus('Cargando Bóveda R2…');
  try {
    const res = await fetch('/api/media-assets?limit=40');
    const data = await res.json();
    state.vaultItems = (data.assets || []).map((a) => ({
      id: a.id,
      cleanTitle: a.title,
      url: a.r2_url,
      thumbUrl: a.r2_url,
      author: a.author || 'Archivo TGP',
      license: a.license || 'R2 Verificado',
      width: a.width || 1600,
      height: a.height || 1200,
      source: 'r2',
    }));
    state.sourceTab = 'vault';
    setStatus(`Bóveda R2: ${state.vaultItems.length} activos`);
    renderThumbStrip();
    if (state.vaultItems[0]) await selectImage(state.vaultItems[0]);
  } catch (err) {
    setStatus(`Error cargando Bóveda: ${err.message}`, true);
  }
}

function initRevisteroCopilot() {
  // Búsqueda Wikimedia
  $('copilot-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    runWikiSearch($('copilot-query')?.value || '');
  });

  // Conmutador Wikimedia / Bóveda R2
  $('tab-src-wiki')?.addEventListener('click', () => {
    state.sourceTab = 'wiki';
    $('tab-src-wiki')?.classList.add('active');
    $('tab-src-vault')?.classList.remove('active');
    renderThumbStrip();
  });
  $('tab-src-vault')?.addEventListener('click', () => {
    $('tab-src-vault')?.classList.add('active');
    $('tab-src-wiki')?.classList.remove('active');
    loadVaultAssets();
  });

  // Popover (?) Carta de Tintas y Formatos
  $('btn-help-popover')?.addEventListener('click', (e) => {
    e.stopPropagation();
    $('help-popover')?.classList.toggle('open');
  });
  document.addEventListener('click', (e) => {
    const pop = $('help-popover');
    if (pop && pop.classList.contains('open') && !pop.contains(e.target) && e.target !== $('btn-help-popover')) {
      pop.classList.remove('open');
    }
  });

  // Colapsar / expandir sidebar
  $('btn-toggle-sidebar')?.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    document.body.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  });
  $('btn-reopen-sidebar')?.addEventListener('click', () => {
    state.sidebarCollapsed = false;
    document.body.classList.remove('sidebar-collapsed');
  });

  // Salida 1: Archivar .WebP revelado → R2 + D1 (con confirmación explícita HITL)
  $('btn-export-r2')?.addEventListener('click', async () => {
    if (state.busy || !state.activeImage) return;
    const ok = window.confirm(
      `¿Guardar "${state.activeImage.cleanTitle}" en tu Bóveda Cloudflare R2 + D1?\n\nCosto: $0 IA (sin Cloud Run; solo escritura en tu bucket R2).`
    );
    if (!ok) return;
    state.busy = true;
    setStatus('Revelando y comprimiendo .WebP en navegador…');
    try {
      const { blob, width, height } = await bakeEditorialWebp({ verticalCarousel: false });
      const fd = new FormData();
      fd.append('file', blob, 'lamina-revelada.webp');
      fd.append('title', `${state.activeImage.cleanTitle} (${INK_PROFILES[state.preset.ink].name})`);
      fd.append('author', state.activeImage.author || 'Wikimedia Commons');
      fd.append('license', state.activeImage.license || 'CC BY-SA');
      fd.append('source_url', state.activeImage.url || '');
      fd.append('width', String(width));
      fd.append('height', String(height));

      const res = await fetch('/api/media-upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error subiendo a R2');
      setStatus(`Archivado en R2 (${Math.round(data.size_bytes / 1024)} KB)`);
      const outLink = $('last-r2-link');
      if (outLink) {
        outLink.href = data.r2_url;
        outLink.textContent = 'Abrir .WebP en R2 ↗';
        outLink.style.display = 'inline-flex';
      }
    } catch (err) {
      setStatus(`Error R2: ${err.message}`, true);
    } finally {
      state.busy = false;
    }
  });

  // Salida 2: Lámina vertical 4:5 para carrusel
  $('btn-export-carousel')?.addEventListener('click', async () => {
    if (state.busy || !state.activeImage) return;
    state.busy = true;
    setStatus('Generando lámina vertical 4:5 (1080×1350)…');
    try {
      const { blob } = await bakeEditorialWebp({ verticalCarousel: true });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(state.activeImage.cleanTitle || 'lamina').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-4x5.webp`;
      a.click();
      setStatus('Lámina vertical 4:5 descargada.');
    } catch (err) {
      setStatus(`Error descarga: ${err.message}`, true);
    } finally {
      state.busy = false;
    }
  });

  // Salida 3: Imprimir / PDF A5–A4
  $('btn-export-pdf')?.addEventListener('click', () => {
    window.print();
  });

  // Motores heredados bajo demanda (Flipbook 3D / Soma-Wiki .DOCX / Laboratorio Bézier ?lab=bezier)
  $('btn-open-flipbook')?.addEventListener('click', () => {
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-flipbook')?.classList.add('active');
    $('legacy-panel-soma')?.classList.remove('active');
  });
  $('btn-open-soma')?.addEventListener('click', () => {
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-soma')?.classList.add('active');
    $('legacy-panel-flipbook')?.classList.remove('active');
  });
  $('btn-close-legacy')?.addEventListener('click', () => {
    $('legacy-drawer')?.classList.remove('open');
  });

  // Flag oculto ?lab=bezier para inspección de Three.js Bézier fuera de la vista principal
  if (new URLSearchParams(window.location.search).get('lab') === 'bezier') {
    $('bezier-lab-block')?.classList.remove('hidden');
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-flipbook')?.classList.add('active');
  }

  // Inicializar con la lámina semilla
  selectImage(DEFAULT_SEED_IMAGES[0]);
}

document.addEventListener('DOMContentLoaded', initRevisteroCopilot);
