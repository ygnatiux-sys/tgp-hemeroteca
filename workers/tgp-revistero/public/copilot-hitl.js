// workers/tgp-revistero/public/copilot-hitl.js
// Taller Editorial Silencioso 2027 — Lienzo Desnudo + Copiloto HITL + 40/12/3 Hero + IMAX + 5 Fuentes WOW + Selección de Lote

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
    subtitle: 'Aire de imprenta generoso + crédito lateral',
    paperBg: '#121316',
    textColor: '#E5E7EB',
    mutedColor: '#8E949E',
    cssFilter: (c) => `saturate(0.88) contrast(${(1.1 * c).toFixed(2)})`,
    defaultGrain: 0.08,
  },
};

const WOW_FONTS = [
  { id: 0, name: 'Gloock', cls: 'wow-font-0' },
  { id: 1, name: 'Cinzel', cls: 'wow-font-1' },
  { id: 2, name: 'Syne', cls: 'wow-font-2' },
  { id: 3, name: 'Oswald', cls: 'wow-font-3' },
  { id: 4, name: 'Spartan', cls: 'wow-font-4' },
];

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
  },
];

const state = {
  sourceTab: 'wiki',
  searchLimit: 40,
  items: [...DEFAULT_SEED_IMAGES],
  vaultItems: [],
  selectedIds: new Set(),
  activeIdx: 0,
  activeImage: DEFAULT_SEED_IMAGES[0],
  analysis: null,
  preset: {
    format: 'A5',
    orientation: 'portrait',
    ink: 'carbon',
    fontIdx: 0,
    contrast: 1.0,
    grain: 0.16,
    margin: 24,
  },
  adjustOpen: false,
  sidebarCollapsed: false,
  imaxOpen: false,
  busy: false,
};

const $ = (id) => document.getElementById(id);

function currentList() {
  return state.sourceTab === 'vault' ? state.vaultItems : state.items;
}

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

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStatus(msg, isError = false) {
  const el = $('copilot-status');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? '#FCA5A5' : '#A8C7FA';
}

function showEphemeralTip(msg) {
  const el = $('ephemeral-suggestion');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showEphemeralTip._t);
  showEphemeralTip._t = setTimeout(() => el.classList.add('hidden'), 6500);
}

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
        let sum = 0, minL = 255, maxL = 0;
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
      const lightLabel = meanLuma < 85 ? 'Clave baja' : meanLuma > 165 ? 'Clave alta' : 'Luz equilibrada';
      const suggestedInk =
        contrastSpan < 110 ? 'carbon' : meanLuma < 95 ? 'sepia' : orientation === 'portrait' ? 'asymmetric' : 'editorialWhite';
      resolve({ width: w, height: h, orientation, lightLabel, suggestedFormat: format, suggestedInk });
    };
    img.onerror = () => {
      const w = imgItem.width || 1600;
      const h = imgItem.height || 1200;
      const orientation = w >= h ? 'landscape' : 'portrait';
      resolve({ width: w, height: h, orientation, lightLabel: 'Luz estándar', suggestedFormat: orientation === 'landscape' ? 'A4' : 'A5', suggestedInk: 'sepia' });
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
  const counter = $('stage-counter');
  if (!sheet || !imgEl || !state.activeImage) return;

  const list = currentList();
  const profile = INK_PROFILES[state.preset.ink] || INK_PROFILES.carbon;
  const spec = FORMAT_SPECS[state.preset.format] || FORMAT_SPECS.A4;
  const font = WOW_FONTS[state.preset.fontIdx] || WOW_FONTS[0];
  const ratio = state.preset.orientation === 'landscape' ? spec.ratioLandscape : spec.ratioPortrait;

  sheet.style.setProperty('--sheet-bg', profile.paperBg);
  sheet.style.setProperty('--sheet-fg', profile.textColor);
  sheet.style.setProperty('--sheet-muted', profile.mutedColor);
  sheet.style.setProperty('--sheet-pad', `${state.preset.margin}px`);
  sheet.style.aspectRatio = String(ratio);
  sheet.dataset.ink = state.preset.ink;

  const targetSrc = proxiedUrl(state.activeImage.thumbUrl || state.activeImage.url);
  if (imgEl.dataset.src !== targetSrc) {
    imgEl.dataset.src = targetSrc;
    imgEl.src = targetSrc;
  }
  imgEl.alt = state.activeImage.cleanTitle || 'Lámina TGP';
  imgEl.style.filter = profile.cssFilter(state.preset.contrast);

  if (grainEl) grainEl.style.opacity = String(state.preset.grain);
  if (capTitle) {
    capTitle.textContent = state.activeImage.cleanTitle || 'Sin título';
    capTitle.className = `sheet-cap-title ${font.cls}`;
  }
  if (capCredit) capCredit.textContent = `${state.activeImage.author || 'Wikimedia Commons'} · ${state.activeImage.license || 'CC BY-SA'}`;
  if (capMeta) capMeta.textContent = `${state.preset.format} ${state.preset.orientation === 'landscape' ? 'Apaisado' : 'Vertical'} · ${profile.name} · ${font.name}`;
  if (counter) {
    const n = String(state.activeIdx + 1).padStart(2, '0');
    const tot = String(list.length).padStart(2, '0');
    counter.textContent = `${n} / ${tot}`;
  }

  if (state.imaxOpen) renderImaxModal();
}

function renderDockFilmstrip() {
  const strip = $('dock-filmstrip');
  const badge = $('sel-badge');
  const list = currentList();
  if (badge) badge.textContent = `Sel: ${state.selectedIds.size} / ${list.length}`;
  if (!strip) return;

  if (!list.length) {
    strip.innerHTML = `<div style="font-size:11px;color:var(--muted);padding:12px 4px;">Sin láminas cargadas.</div>`;
    return;
  }

  strip.innerHTML = list
    .map((item, idx) => {
      const isAct = state.activeImage && state.activeImage.id === item.id;
      const isSel = state.selectedIds.has(item.id);
      const src = proxiedUrl(item.thumbUrl || item.url);
      return `
        <div class="dock-item ${isAct ? 'active' : ''} ${isSel ? 'selected' : ''}" data-idx="${idx}" title="${escapeHtml(item.cleanTitle || '')}">
          <img src="${escapeHtml(src)}" alt="" loading="lazy" />
          <button type="button" class="dock-check" data-toggle-sel="${escapeHtml(item.id)}" aria-label="Seleccionar lámina">${isSel ? '✓' : ''}</button>
        </div>
      `;
    })
    .join('');

  strip.querySelectorAll('.dock-item').forEach((el) => {
    el.addEventListener('click', (e) => {
      const selBtn = e.target.closest('[data-toggle-sel]');
      if (selBtn) {
        e.stopPropagation();
        const id = selBtn.getAttribute('data-toggle-sel');
        if (state.selectedIds.has(id)) state.selectedIds.delete(id);
        else state.selectedIds.add(id);
        renderDockFilmstrip();
        if (state.imaxOpen) renderImaxModal();
        return;
      }
      const idx = Number(el.getAttribute('data-idx'));
      if (!Number.isNaN(idx) && list[idx]) selectByIndex(idx);
    });
  });
}

function renderCopilotCard() {
  const host = $('copilot-card-host');
  if (!host || !state.activeImage) return;

  const a = state.analysis;
  const profile = INK_PROFILES[state.preset.ink] || INK_PROFILES.carbon;
  const fmt = FORMAT_SPECS[state.preset.format] || FORMAT_SPECS.A4;
  const diagLine = a ? `${a.width}×${a.height}px · ${a.orientation === 'landscape' ? 'Apaisada' : 'Vertical'} · ${a.lightLabel}` : 'Analizando…';

  host.innerHTML = `
    <div class="hitl-card">
      <div class="hitl-card-head">
        <span class="hitl-eyebrow">Propuesta del Copiloto</span>
        <span class="hitl-tag">${state.preset.format} · ${profile.name}</span>
      </div>
      <p class="hitl-summary">
        Para <strong>${escapeHtml(state.activeImage.cleanTitle || 'esta lámina')}</strong> (${diagLine}),
        sugiero <strong>${fmt.label}</strong> con revelado <strong>${profile.name}</strong>.
      </p>
      <div class="hitl-actions">
        <button type="button" id="btn-hitl-apply" class="btn-hairline btn-hairline-primary">Aplicar</button>
        <button type="button" id="btn-hitl-variant" class="btn-hairline">Ver otra variante</button>
        <button type="button" id="btn-hitl-adjust" class="btn-hairline ${state.adjustOpen ? 'is-open' : ''}">${state.adjustOpen ? 'Plegar' : 'Ajustar'}</button>
      </div>
      ${
        state.adjustOpen
          ? `
        <div class="hitl-adjust-drawer">
          <div class="adj-row">
            <label>Formato</label>
            <div class="seg-group">
              ${['A3', 'A4', 'A5'].map((f) => `<button type="button" data-set-fmt="${f}" class="seg-btn ${state.preset.format === f ? 'active' : ''}">${f}</button>`).join('')}
              <button type="button" id="btn-toggle-orient" class="seg-btn">${state.preset.orientation === 'landscape' ? 'Apaisado' : 'Vertical'}</button>
            </div>
          </div>
          <div class="adj-row">
            <label>Perfil de tinta</label>
            <div class="seg-group seg-wrap">
              ${Object.values(INK_PROFILES).map((p) => `<button type="button" data-set-ink="${p.id}" class="seg-btn ${state.preset.ink === p.id ? 'active' : ''}">${p.name}</button>`).join('')}
            </div>
          </div>
          <div class="adj-row">
            <label>Fuente WOW</label>
            <div class="seg-group seg-wrap">
              ${WOW_FONTS.map((wf) => `<button type="button" data-set-font="${wf.id}" class="seg-btn ${state.preset.fontIdx === wf.id ? 'active' : ''}">${wf.name}</button>`).join('')}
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
            <input id="sl-margin" type="range" min="12" max="52" step="2" value="${state.preset.margin}" />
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
    setStatus(`Aplicado ($0 Local): ${state.preset.format} · ${INK_PROFILES[state.preset.ink].name}`);
  });
  $('btn-hitl-variant')?.addEventListener('click', () => {
    const keys = Object.keys(INK_PROFILES);
    const nextInk = keys[(keys.indexOf(state.preset.ink) + 1) % keys.length];
    state.preset.ink = nextInk;
    state.preset.grain = INK_PROFILES[nextInk].defaultGrain;
    state.preset.fontIdx = (state.preset.fontIdx + 1) % WOW_FONTS.length;
    renderCanvasStage();
    renderCopilotCard();
    setStatus(`Variante ($0 Local): ${INK_PROFILES[nextInk].name} · ${WOW_FONTS[state.preset.fontIdx].name}`);
  });
  $('btn-hitl-adjust')?.addEventListener('click', () => {
    state.adjustOpen = !state.adjustOpen;
    renderCopilotCard();
  });
  host.querySelectorAll('[data-set-fmt]').forEach((b) =>
    b.addEventListener('click', () => {
      state.preset.format = b.getAttribute('data-set-fmt');
      renderCanvasStage();
      renderCopilotCard();
    })
  );
  $('btn-toggle-orient')?.addEventListener('click', () => {
    state.preset.orientation = state.preset.orientation === 'landscape' ? 'portrait' : 'landscape';
    renderCanvasStage();
    renderCopilotCard();
  });
  host.querySelectorAll('[data-set-ink]').forEach((b) =>
    b.addEventListener('click', () => {
      const ink = b.getAttribute('data-set-ink');
      state.preset.ink = ink;
      state.preset.grain = INK_PROFILES[ink].defaultGrain;
      renderCanvasStage();
      renderCopilotCard();
    })
  );
  host.querySelectorAll('[data-set-font]').forEach((b) =>
    b.addEventListener('click', () => {
      state.preset.fontIdx = Number(b.getAttribute('data-set-font'));
      renderCanvasStage();
      renderCopilotCard();
    })
  );
  $('sl-contrast')?.addEventListener('input', (e) => { state.preset.contrast = Number(e.target.value); renderCanvasStage(); });
  $('sl-grain')?.addEventListener('input', (e) => { state.preset.grain = Number(e.target.value); renderCanvasStage(); });
  $('sl-margin')?.addEventListener('input', (e) => { state.preset.margin = Number(e.target.value); renderCanvasStage(); });
}

function renderImaxModal() {
  const modal = $('imax-modal');
  if (!modal || !state.activeImage) return;
  const list = currentList();
  const profile = INK_PROFILES[state.preset.ink] || INK_PROFILES.carbon;
  const font = WOW_FONTS[state.preset.fontIdx] || WOW_FONTS[0];
  $('imax-counter').textContent = `${String(state.activeIdx + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`;
  const titleEl = $('imax-title');
  titleEl.textContent = state.activeImage.cleanTitle || 'Lámina TGP';
  titleEl.className = `imax-title ${font.cls}`;
  const img = $('imax-img');
  img.src = proxiedUrl(state.activeImage.thumbUrl || state.activeImage.url);
  img.style.filter = profile.cssFilter(state.preset.contrast);
  $('imax-credit').textContent = `${state.activeImage.author || 'Wikimedia Commons'} · ${state.activeImage.license || 'CC BY-SA'} · ${state.preset.format} ${profile.name}`;
  const selBtn = $('imax-toggle-sel');
  if (selBtn) {
    const isSel = state.selectedIds.has(state.activeImage.id);
    selBtn.textContent = isSel ? '✓ Seleccionada' : '+ Seleccionar';
  }
}

async function selectByIndex(idx) {
  const list = currentList();
  if (!list.length) return;
  const safeIdx = ((idx % list.length) + list.length) % list.length;
  state.activeIdx = safeIdx;
  state.activeImage = list[safeIdx];
  state.analysis = null;
  renderDockFilmstrip();
  renderCanvasStage();
  renderCopilotCard();

  const analysis = await analyzeImageInCanvas(state.activeImage);
  state.analysis = analysis;
  state.preset.format = analysis.suggestedFormat;
  state.preset.orientation = analysis.orientation;
  state.preset.ink = analysis.suggestedInk;
  state.preset.grain = INK_PROFILES[analysis.suggestedInk].defaultGrain;
  renderCanvasStage();
  renderCopilotCard();
}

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
  const pad = Math.round((state.preset.margin / 24) * 56);
  const footerH = 92;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = profile.paperBg;
  ctx.fillRect(0, 0, outW, outH);

  const boxX = pad, boxY = pad, boxW = outW - pad * 2, boxH = outH - pad * 2 - footerH;
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = boxW / Math.max(1, boxH);
  let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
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

  ctx.fillStyle = profile.textColor;
  ctx.font = '600 22px Georgia, serif';
  ctx.fillText((item.cleanTitle || 'Archivo TGP').slice(0, 58), boxX, outH - pad - 34);
  ctx.fillStyle = profile.mutedColor;
  ctx.font = '400 14px monospace';
  ctx.fillText(`${item.author || 'Wikimedia Commons'} · ${item.license || 'CC BY-SA'} · ${state.preset.format} ${profile.name}`.slice(0, 86), boxX, outH - pad - 10);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve({ blob, width: outW, height: outH }) : reject(new Error('Fallo al exportar WebP'))), 'image/webp', 0.86);
  });
}

async function runWikiSearch(query, overrideLimit) {
  const q = (query || '').trim();
  if (!q) return;
  if (overrideLimit) {
    state.searchLimit = overrideLimit;
    updateLimitButtons();
  }
  setStatus(`Buscando "${q}" (lote ${state.searchLimit}) en Wikimedia…`);
  try {
    const res = await fetch(`/api/wiki-search?q=${encodeURIComponent(q)}&limit=${state.searchLimit}`);
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.images) || data.images.length === 0) {
      setStatus(`Sin resultados para "${q}". Probá otro término.`, true);
      state.items = [];
      state.selectedIds.clear();
      renderDockFilmstrip();
      return;
    }
    state.sourceTab = 'wiki';
    state.items = data.images;
    state.selectedIds.clear();
    setStatus(`${data.images.length} láminas (${data.searchTermEnglish || q}) · $0 Local`);
    showEphemeralTip(`Lote de ${data.images.length} listo · ¿Te quedás con Top 3 Hero o Top 12?`);
    await selectByIndex(0);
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
    }));
    state.sourceTab = 'vault';
    state.selectedIds.clear();
    setStatus(`Bóveda R2: ${state.vaultItems.length} activos`);
    renderDockFilmstrip();
    if (state.vaultItems[0]) await selectByIndex(0);
  } catch (err) {
    setStatus(`Error Bóveda: ${err.message}`, true);
  }
}

function updateLimitButtons() {
  document.querySelectorAll('[data-limit]').forEach((b) => {
    b.classList.toggle('active', Number(b.getAttribute('data-limit')) === state.searchLimit);
  });
  const btn = $('btn-run-search');
  if (btn) btn.textContent = state.searchLimit === 3 ? 'Buscar (3 Hero)' : `Buscar (${state.searchLimit})`;
}

function initRevisteroCopilot() {
  // Saludo / sugerencias rápidas
  $('btn-dismiss-greeting')?.addEventListener('click', () => $('copilot-greeting')?.classList.add('hidden'));
  document.querySelectorAll('[data-quick-search]').forEach((b) => {
    b.addEventListener('click', () => {
      const q = b.getAttribute('data-quick-search');
      const lim = Number(b.getAttribute('data-quick-limit') || '12');
      if ($('copilot-query')) $('copilot-query').value = q;
      runWikiSearch(q, lim);
    });
  });

  // Modos 40 / 12 / 3 Hero (renueva automáticamente si ya hay término escrito)
  document.querySelectorAll('[data-limit]').forEach((b) => {
    b.addEventListener('click', () => {
      state.searchLimit = Number(b.getAttribute('data-limit'));
      updateLimitButtons();
      const q = ($('copilot-query')?.value || '').trim();
      if (q) runWikiSearch(q);
    });
  });

  $('copilot-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    runWikiSearch($('copilot-query')?.value || '');
  });

  $('tab-src-wiki')?.addEventListener('click', () => {
    state.sourceTab = 'wiki';
    $('tab-src-wiki')?.classList.add('active');
    $('tab-src-vault')?.classList.remove('active');
    renderDockFilmstrip();
    if (state.items[0]) selectByIndex(0);
  });
  $('tab-src-vault')?.addEventListener('click', () => {
    $('tab-src-vault')?.classList.add('active');
    $('tab-src-wiki')?.classList.remove('active');
    loadVaultAssets();
  });

  // Flechas del lienzo + IMAX
  $('stage-prev')?.addEventListener('click', () => selectByIndex(state.activeIdx - 1));
  $('stage-next')?.addEventListener('click', () => selectByIndex(state.activeIdx + 1));
  $('btn-open-imax')?.addEventListener('click', () => {
    state.imaxOpen = true;
    $('imax-modal')?.classList.add('open');
    renderImaxModal();
  });
  $('imax-close')?.addEventListener('click', () => {
    state.imaxOpen = false;
    $('imax-modal')?.classList.remove('open');
  });
  $('imax-prev')?.addEventListener('click', () => selectByIndex(state.activeIdx - 1));
  $('imax-next')?.addEventListener('click', () => selectByIndex(state.activeIdx + 1));
  $('imax-toggle-sel')?.addEventListener('click', () => {
    if (!state.activeImage) return;
    if (state.selectedIds.has(state.activeImage.id)) state.selectedIds.delete(state.activeImage.id);
    else state.selectedIds.add(state.activeImage.id);
    renderDockFilmstrip();
    renderImaxModal();
  });

  // Selección masiva en el dock inferior
  $('btn-sel-top3')?.addEventListener('click', () => {
    state.selectedIds = new Set(currentList().slice(0, 3).map((x) => x.id));
    renderDockFilmstrip();
    setStatus('Seleccionadas Top 3 Hero ($0 Local).');
  });
  $('btn-sel-top12')?.addEventListener('click', () => {
    state.selectedIds = new Set(currentList().slice(0, 12).map((x) => x.id));
    renderDockFilmstrip();
    setStatus('Seleccionadas Top 12 ($0 Local).');
  });
  $('btn-sel-all')?.addEventListener('click', () => {
    state.selectedIds = new Set(currentList().map((x) => x.id));
    renderDockFilmstrip();
  });
  $('btn-sel-clear')?.addEventListener('click', () => {
    state.selectedIds.clear();
    renderDockFilmstrip();
  });

  // Popover (?) + colapsar sidebar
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
  $('btn-toggle-sidebar')?.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    document.body.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  });
  $('btn-reopen-sidebar')?.addEventListener('click', () => {
    state.sidebarCollapsed = false;
    document.body.classList.remove('sidebar-collapsed');
  });

  // Atajos de teclado (← → Esc F)
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'ArrowRight') selectByIndex(state.activeIdx + 1);
    else if (e.key === 'ArrowLeft') selectByIndex(state.activeIdx - 1);
    else if (e.key === 'Escape') {
      state.imaxOpen = false;
      $('imax-modal')?.classList.remove('open');
      $('legacy-drawer')?.classList.remove('open');
    } else if (e.key.toLowerCase() === 'f') {
      state.imaxOpen = !state.imaxOpen;
      $('imax-modal')?.classList.toggle('open', state.imaxOpen);
      if (state.imaxOpen) renderImaxModal();
    }
  });

  // Salidas reales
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

  $('btn-export-carousel')?.addEventListener('click', async () => {
    if (state.busy || !state.activeImage) return;
    state.busy = true;
    setStatus('Generando lámina vertical 4:5 (1080×1350 · $0 Local)…');
    try {
      const { blob } = await bakeEditorialWebp({ verticalCarousel: true });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(state.activeImage.cleanTitle || 'lamina').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-4x5.webp`;
      a.click();
      setStatus('Lámina vertical 4:5 descargada ($0 Local).');
    } catch (err) {
      setStatus(`Error descarga: ${err.message}`, true);
    } finally {
      state.busy = false;
    }
  });

  $('btn-export-pdf')?.addEventListener('click', () => window.print());

  $('btn-open-flipbook')?.addEventListener('click', () => {
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-flipbook')?.classList.add('active');
    $('legacy-panel-estilos')?.classList.remove('active');
    $('legacy-panel-soma')?.classList.remove('active');
    window.dispatchEvent(new CustomEvent('tgp:mount-flipbook'));
  });
  $('btn-open-estilos')?.addEventListener('click', () => {
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-estilos')?.classList.add('active');
    $('legacy-panel-flipbook')?.classList.remove('active');
    $('legacy-panel-soma')?.classList.remove('active');
  });
  $('estilo-select')?.addEventListener('change', (e) => {
    const src = e.target.value;
    const frame = $('estilo-frame');
    const link = $('estilo-full-link');
    if (frame) frame.src = src;
    if (link) link.href = src;
  });
  $('btn-open-soma')?.addEventListener('click', () => {
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-soma')?.classList.add('active');
    $('legacy-panel-flipbook')?.classList.remove('active');
    $('legacy-panel-estilos')?.classList.remove('active');
  });
  $('btn-close-legacy')?.addEventListener('click', () => $('legacy-drawer')?.classList.remove('open'));

  window.TGP_Revistero = {
    getSelectedImages: () => {
      const list = currentList();
      const picked = list.filter((x) => state.selectedIds.has(x.id));
      return picked.length ? picked : list.slice(0, 12);
    },
    getQueryTitle: () => state.query || state.activeImage?.cleanTitle || 'Monografía Visual TGP',
  };

  if (new URLSearchParams(window.location.search).get('lab') === 'bezier') {
    $('bezier-lab-block')?.classList.remove('hidden');
    $('legacy-drawer')?.classList.add('open');
    $('legacy-panel-flipbook')?.classList.add('active');
    setTimeout(() => window.dispatchEvent(new CustomEvent('tgp:mount-flipbook')), 150);
  }

  selectByIndex(0);
}

document.addEventListener('DOMContentLoaded', initRevisteroCopilot);
