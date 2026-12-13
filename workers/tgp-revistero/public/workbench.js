// workers/tgp-revistero/public/workbench.js
// Mesa de Luz Wikimedia (1600px) + Compresor <canvas>.toBlob('image/webp', 0.82) -> R2 + D1 media_assets (100% navegador, $0 Cloud Run)

(function () {
  const DEFAULT_BATCH = [
    {
      id: 'moai-1',
      title: 'File:Moai_Rano_raraku.jpg',
      cleanTitle: 'Moai Rano Raraku',
      url: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304745000-7605b35d.webp',
      exportUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304745000-7605b35d.webp',
      thumbUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304746461-8e655af9.webp',
      author: 'Aurbina',
      license: 'Public domain',
      isCC0: true,
      isLandscape: false,
      width: 1944,
      height: 2592,
      description: 'Monolitos de toba volcánica en las laderas de Rano Raraku, Rapa Nui.',
    },
    {
      id: 'moai-2',
      title: 'File:Ahu_Tongariki.jpg',
      cleanTitle: 'Ahu Tongariki · Quince Vigías',
      url: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304748268-25368b4d.webp',
      exportUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304748268-25368b4d.webp',
      thumbUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304749158-6db7cce9.webp',
      author: 'Rivi',
      license: 'CC BY-SA 3.0',
      isCC0: false,
      isLandscape: true,
      width: 3008,
      height: 2000,
      description: 'Plataforma ceremonial Ahu Tongariki frente al Pacífico Sur.',
    },
    {
      id: 'moai-3',
      title: 'File:Rano_Raraku_quarry.jpg',
      cleanTitle: 'Cantera de Rano Raraku',
      url: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304751138-fb571605.webp',
      exportUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304751138-fb571605.webp',
      thumbUrl: 'https://storage.thegreatpuzzleproject.com/vault-media/1795304752035-cdea0ff4.webp',
      author: 'Rivi',
      license: 'CC BY-SA 3.0',
      isCC0: false,
      isLandscape: true,
      width: 3008,
      height: 2000,
      description: 'Vista panorámica de la cantera volcánica de Rapa Nui.',
    },
  ];

  const el = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  let batch = [...DEFAULT_BATCH];
  let selectedIds = new Set(batch.map((x) => x.id));
  let activeFilter = 'all';
  let heroIndex = 0;
  let heroTimer = null;
  const uploadedR2Map = new Map();

  // Exponer estado compartido para Flipbook 3D / Bézier y Soma-Wiki .DOCX
  window.TGP_Revistero = {
    getSelectedImages: () =>
      batch
        .filter((img) => selectedIds.has(img.id))
        .map((img) => {
          const up = uploadedR2Map.get(img.id);
          return up ? { ...img, r2_url: up.r2_url, thumbUrl: up.r2_url, exportUrl: up.r2_url } : img;
        }),
    getQueryTitle: () => el('wb-query')?.value.trim() || 'Acervo Curado TGP',
    compressToWebpBlob,
  };

  // Tabs principales
  document.querySelectorAll('.st-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      document.querySelectorAll('.st-tab').forEach((t) => t.classList.toggle('active', t === tab));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${target}`));
      if (target === 'flipbook') {
        window.dispatchEvent(new CustomEvent('tgp:mount-flipbook'));
      } else if (target === 'vault') {
        loadVaultAssets();
      } else if (target === 'soma') {
        window.dispatchEvent(new CustomEvent('tgp:load-soma'));
      }
    });
  });

  let heroList = [...DEFAULT_BATCH];
  let modalIndex = 0;
  let modalAutoTimer = null;

  function renderHeroSlide(idx) {
    if (!heroList.length) return;
    heroIndex = (idx + heroList.length) % heroList.length;
    const img = heroList[heroIndex];
    if (!img) return;
    const imgEl = el('hero-img');
    if (imgEl) {
      imgEl.style.opacity = '0.25';
      imgEl.src = img.exportUrl || img.thumbUrl || img.url;
      imgEl.onload = () => { imgEl.style.opacity = '1'; };
    }
    const titleEl = el('hero-title');
    if (titleEl) {
      titleEl.className = `hero-title wow-font-${heroIndex % 5}`;
      titleEl.textContent = img.cleanTitle || img.title;
    }
    const descEl = el('hero-desc');
    if (descEl) {
      descEl.textContent = img.description || 'Registro histórico y arqueológico preservado en el acervo digital de The Great Puzzle Project.';
    }
    const metaEl = el('hero-meta');
    if (metaEl) {
      metaEl.textContent = `${img.author || 'Wikimedia'} · ${img.license || 'CC'} · ${img.width}×${img.height}px`;
    }
    const ctrEl = el('hero-counter');
    if (ctrEl) {
      ctrEl.textContent = `${String(heroIndex + 1).padStart(2, '0')} / ${String(heroList.length).padStart(2, '0')}`;
    }
    const prog = el('hero-progress');
    if (prog) {
      prog.style.transition = 'none';
      prog.style.width = '0%';
      requestAnimationFrame(() => {
        prog.style.transition = 'width 4.8s linear';
        prog.style.width = '100%';
      });
    }
  }

  function updateHero(items) {
    heroList = items && items.length ? items : batch;
    if (!heroList.length) return;
    renderHeroSlide(0);
    if (heroTimer) clearInterval(heroTimer);
    if (heroList.length > 1) {
      heroTimer = setInterval(() => renderHeroSlide(heroIndex + 1), 4800);
    }
  }

  el('hero-prev')?.addEventListener('click', () => renderHeroSlide(heroIndex - 1));
  el('hero-next')?.addEventListener('click', () => renderHeroSlide(heroIndex + 1));

  // Selector de 5 Estilos de Revista Originales
  document.querySelectorAll('[data-estilo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-estilo]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const url = btn.dataset.estilo;
      if (el('estilo-frame')) el('estilo-frame').src = url;
      if (el('estilo-full-link')) el('estilo-full-link').href = url;
    });
  });

  function getFilteredBatch() {
    return batch.filter((img) => {
      if (activeFilter === 'cc0') return Boolean(img.isCC0);
      if (activeFilter === 'landscape') return Boolean(img.isLandscape);
      return true;
    });
  }

  function renderGrid() {
    const grid = el('wb-grid');
    const visible = getFilteredBatch();
    el('count-all').textContent = String(batch.length);
    el('wb-sel-count').textContent = String(selectedIds.size);

    if (!visible.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:36px;color:var(--muted);">Sin imágenes para este filtro. Probá otra consulta arriba.</div>`;
      return;
    }

    grid.innerHTML = visible
      .map((img, idx) => {
        const checked = selectedIds.has(img.id) ? 'checked' : '';
        const up = uploadedR2Map.get(img.id);
        return `
        <article class="p-card" data-id="${esc(img.id)}">
          <div class="p-thumb">
            <img src="${esc(up?.r2_url || img.thumbUrl || img.url)}" alt="${esc(img.cleanTitle)}" loading="lazy" data-inspect="${esc(img.id)}" />
            <span class="p-num">#${String(idx + 1).padStart(2, '0')}${up ? ' · R2' : ''}</span>
            <label class="p-chk-wrap">
              <input type="checkbox" class="p-chk" data-chk="${esc(img.id)}" ${checked} />
            </label>
          </div>
          <div class="p-meta">
            <div class="p-title" title="${esc(img.cleanTitle)}">${esc(img.cleanTitle)}</div>
            <div class="p-sub">
              <span class="lic-pill ${img.isCC0 ? 'lic-cc0' : 'lic-by'}">${esc(img.license)}</span>
              <span>${img.width}×${img.height}</span>
            </div>
          </div>
        </article>
      `;
      })
      .join('');

    grid.querySelectorAll('.p-chk').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.chk;
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        el('wb-sel-count').textContent = String(selectedIds.size);
      });
    });

    function renderModalAt(idx) {
      const vis = getFilteredBatch();
      if (!vis.length) return;
      modalIndex = (idx + vis.length) % vis.length;
      const item = vis[modalIndex];
      const imgEl = el('md-img');
      imgEl.style.opacity = '0.2';
      imgEl.src = item.exportUrl || item.url;
      imgEl.onload = () => { imgEl.style.opacity = '1'; };
      el('md-title').textContent = item.cleanTitle;
      el('md-author').textContent = `${item.author} · ${item.license} · ${item.width}×${item.height} px`;
      el('md-desc').textContent = item.description || 'Registro patrimonial de Wikimedia Commons.';
      if (el('md-counter')) {
        el('md-counter').textContent = `${String(modalIndex + 1).padStart(2, '0')} / ${String(vis.length).padStart(2, '0')}`;
      }
    }

    grid.querySelectorAll('[data-inspect]').forEach((imgEl) => {
      imgEl.addEventListener('click', () => {
        const vis = getFilteredBatch();
        const found = vis.findIndex((x) => x.id === imgEl.dataset.inspect);
        renderModalAt(found >= 0 ? found : 0);
        el('hd-modal').classList.add('open');
      });
    });

    el('md-prev').onclick = () => renderModalAt(modalIndex - 1);
    el('md-next').onclick = () => renderModalAt(modalIndex + 1);
    el('md-autoplay').onclick = () => {
      if (modalAutoTimer) {
        clearInterval(modalAutoTimer);
        modalAutoTimer = null;
        el('md-autoplay').textContent = '▶ Auto (4.5s)';
      } else {
        modalAutoTimer = setInterval(() => renderModalAt(modalIndex + 1), 4500);
        el('md-autoplay').textContent = '⏸ Pausar Auto';
      }
    };
  }

  function closeHdModal() {
    el('hd-modal')?.classList.remove('open');
    if (modalAutoTimer) {
      clearInterval(modalAutoTimer);
      modalAutoTimer = null;
      if (el('md-autoplay')) el('md-autoplay').textContent = '▶ Auto (4.5s)';
    }
  }
  el('md-close')?.addEventListener('click', closeHdModal);
  el('hd-modal')?.addEventListener('click', (e) => {
    if (e.target === el('hd-modal')) closeHdModal();
  });
  window.addEventListener('keydown', (e) => {
    if (!el('hd-modal')?.classList.contains('open')) return;
    if (e.key === 'Escape') closeHdModal();
    if (e.key === 'ArrowLeft') el('md-prev')?.click();
    if (e.key === 'ArrowRight') el('md-next')?.click();
  });

  // Buscar 40 en Wikimedia (pre-escaladas a 1600px)
  async function runSearch(q) {
    const btn = el('btn-search');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = '↻ Buscando 40 (1600px)...';
    try {
      const res = await fetch(`/api/wiki-search?q=${encodeURIComponent(q)}&limit=40`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.searchTermEnglish) {
        el('en-pill').textContent = `EN: ${data.searchTermEnglish}`;
      }
      batch = data.images || [];
      selectedIds = new Set(batch.slice(0, 12).map((x) => x.id));
      renderGrid();
      updateHero(batch.slice(0, 8));
    } catch (err) {
      alert(`Error buscando en Wikimedia: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  el('search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = el('wb-query').value.trim();
    if (q) runSearch(q);
  });

  // Filtros y selección
  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      renderGrid();
    });
  });

  el('btn-top12')?.addEventListener('click', () => {
    selectedIds = new Set(getFilteredBatch().slice(0, 12).map((x) => x.id));
    renderGrid();
  });
  el('btn-all')?.addEventListener('click', () => {
    selectedIds = new Set(getFilteredBatch().map((x) => x.id));
    renderGrid();
  });
  el('btn-none')?.addEventListener('click', () => {
    selectedIds.clear();
    renderGrid();
  });

  // Enviar a Hero & Flipbook 3D
  el('btn-push-hero')?.addEventListener('click', () => {
    const sel = window.TGP_Revistero.getSelectedImages();
    if (!sel.length) return alert('Seleccioná al menos 1 imagen.');
    updateHero(sel);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Compresión <canvas>.toBlob('image/webp', 0.82) en navegador vía /api/media-proxy (allowlist upload.wikimedia.org)
  async function compressToWebpBlob(sourceUrl) {
    const isAlreadyR2 = sourceUrl.startsWith('https://storage.thegreatpuzzleproject.com/');
    const fetchUrl = isAlreadyR2 ? sourceUrl : `/api/media-proxy?url=${encodeURIComponent(sourceUrl)}`;
    const res = await fetch(fetchUrl);
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `Proxy HTTP ${res.status}`);
    }
    const rawBlob = await res.blob();
    const bitmap = await createImageBitmap(rawBlob);
    const maxW = 1600;
    const scale = bitmap.width > maxW ? maxW / bitmap.width : 1;
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falló canvas.toBlob WebP'))), 'image/webp', 0.82);
    });
    return { blob, width: targetW, height: targetH };
  }

  // Cable 3: Subir selección comprimida .webp a R2 + D1 media_assets
  el('btn-upload-r2')?.addEventListener('click', async () => {
    const selected = batch.filter((x) => selectedIds.has(x.id));
    if (!selected.length) return alert('Seleccioná al menos 1 imagen para comprimir y subir a R2.');

    const thesisSelect = el('sel-thesis');
    const thesisId = thesisSelect?.value || '';
    const thesisLabel = thesisId
      ? thesisSelect.options[thesisSelect.selectedIndex]?.text || thesisId
      : 'Sin vincular a tesina';

    const okConfirm = window.confirm(
      `☁️ CONFIRMAR SUBIDA A LA NUBE (R2 + D1)\n\n` +
        `• Imágenes seleccionadas: ${selected.length}\n` +
        `• Destino: tgp-storage/vault-media/revistero/ (.WebP 1600px)\n` +
        `• Vinculación: ${thesisLabel}\n` +
        `• Costo IA: $0 (compresión 100% en tu navegador)\n\n` +
        `¿Confirmás comprimir y subir estas ${selected.length} láminas a R2?`
    );
    if (!okConfirm) return;

    const panel = el('r2-panel');
    const status = el('r2-status');
    const log = el('r2-log');

    panel.classList.add('open');
    log.innerHTML = '';
    let okCount = 0;
    let totalBytes = 0;

    for (let i = 0; i < selected.length; i++) {
      const item = selected[i];
      const src = item.exportUrl || item.thumbUrl || item.url;
      status.textContent = `⏳ [${i + 1}/${selected.length}] Comprimiendo .WebP (q=0.82, máx 1600px): ${item.cleanTitle}...`;
      try {
        const { blob, width, height } = await compressToWebpBlob(src);
        const form = new FormData();
        form.append('file', blob, 'lamina.webp');
        form.append('title', item.cleanTitle || item.title);
        form.append('author', item.author || 'Wikimedia Commons');
        form.append('license', item.license || 'CC BY-SA');
        form.append('source_url', item.url || src);
        if (thesisId) form.append('thesis_id', thesisId);
        form.append('width', String(width));
        form.append('height', String(height));

        const upRes = await fetch('/api/media-upload', { method: 'POST', body: form });
        const upData = await upRes.json();
        if (!upRes.ok || !upData.ok) throw new Error(upData.error || `HTTP ${upRes.status}`);

        uploadedR2Map.set(item.id, upData);
        okCount++;
        totalBytes += Number(upData.size_bytes || blob.size);
        const kb = ((upData.size_bytes || blob.size) / 1024).toFixed(1);
        log.innerHTML += `<div style="display:flex;justify-content:space-between;gap:8px;color:#6ee7b7;"><span>✓ ${esc(item.cleanTitle)} (${kb} KB · ${width}×${height})</span><a href="${esc(upData.r2_url)}" target="_blank" rel="noopener" style="color:#7dd3fc;">Abrir R2 ↗</a></div>`;
      } catch (err) {
        log.innerHTML += `<div style="color:#fca5a5;">✗ ${esc(item.cleanTitle)}: ${esc(err.message)}</div>`;
      }
    }

    const mb = (totalBytes / (1024 * 1024)).toFixed(2);
    status.textContent = `✅ ${okCount}/${selected.length} láminas guardadas en tgp-storage/vault-media/revistero/ y D1 media_assets (${mb} MB reales).`;
    renderGrid();
  });

  el('btn-copy-md')?.addEventListener('click', async () => {
    const sel = window.TGP_Revistero.getSelectedImages();
    if (!sel.length) return alert('Seleccioná al menos 1 imagen.');
    const md = sel
      .map((it) => `![${it.cleanTitle}](${it.r2_url || it.exportUrl || it.url})\n*Crédito: ${it.author} · Licencia: ${it.license}*`)
      .join('\n\n');
    await navigator.clipboard.writeText(md);
    const b = el('btn-copy-md');
    const prev = b.textContent;
    b.textContent = '✓ Markdown copiado';
    setTimeout(() => { b.textContent = prev; }, 1800);
  });

  async function loadVaultAssets() {
    try {
      const res = await fetch('/api/media-assets');
      const data = await res.json();
      if (!res.ok || !data.ok) return;

      const sel = el('sel-thesis');
      if (sel && sel.options.length <= 1 && Array.isArray(data.tesinas)) {
        data.tesinas.forEach((t) => {
          const opt = document.createElement('option');
          opt.value = t.thesis_id;
          opt.textContent = `Tesina: ${t.title.slice(0, 42)}`;
          sel.appendChild(opt);
        });
      }

      const grid = el('vault-grid');
      if (!grid) return;
      const assets = data.assets || [];
      el('vault-count').textContent = `${assets.length} activos .WebP en D1 media_assets`;
      if (!assets.length) {
        grid.innerHTML = `<div style="grid-column:1/-1;padding:32px;text-align:center;color:var(--muted);">Todavía no subiste láminas a media_assets. Seleccioná fotos en Mesa de Luz y pulsá "Comprimir .WebP y Subir a R2".</div>`;
        return;
      }
      grid.innerHTML = assets
        .map((a) => {
          const kb = a.size_bytes ? `${(Number(a.size_bytes) / 1024).toFixed(1)} KB` : '';
          return `
          <article class="p-card">
            <div class="p-thumb">
              <a href="${esc(a.r2_url)}" target="_blank" rel="noopener">
                <img src="${esc(a.r2_url)}" alt="${esc(a.title)}" loading="lazy" />
              </a>
            </div>
            <div class="p-meta">
              <div class="p-title" title="${esc(a.title)}">${esc(a.title)}</div>
              <div class="p-sub"><span>${esc(a.license || 'CC')}</span><span>${kb}</span></div>
              <button type="button" class="btn-ghost" data-copy-r2="![${esc(a.title)}](${esc(a.r2_url)})" style="margin-top:4px;font-size:10.5px;">📋 Copiar Markdown</button>
            </div>
          </article>
        `;
        })
        .join('');
      grid.querySelectorAll('[data-copy-r2]').forEach((b) => {
        b.addEventListener('click', async () => {
          await navigator.clipboard.writeText(b.dataset.copyR2);
          b.textContent = '✓ Copiado';
          setTimeout(() => { b.textContent = '📋 Copiar Markdown'; }, 1500);
        });
      });
    } catch {}
  }

  renderGrid();
  updateHero(batch);
  loadVaultAssets();
  runSearch('Saqqara pyramid');
})();
