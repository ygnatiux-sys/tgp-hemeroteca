// workers/tgp-scriptorium/public/cronologia.js
// Módulo 3: Vista liviana de Cronología Histórica y Árbol Jerárquico Vertical (HTML/CSS/SVG puro, 0 librerías pesadas)

(function () {
  const { el, escapeHtml, switchMainView } = window.TGP;
  const state = { mode: 'tree', data: null };

  async function load() {
    const stage = el('crono-stage');
    try {
      const res = await fetch('/api/atelier/cronologia');
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      state.data = data;
      render();
    } catch (err) {
      stage.innerHTML = `<div style="color:#fca5a5;font-family:'IBM Plex Mono',monospace;font-size:12px;">Error cargando cronología: ${escapeHtml(err.message)}</div>`;
    }
  }

  function render() {
    const stage = el('crono-stage');
    const data = state.data;
    if (!data) return;

    if (state.mode === 'tree') {
      const nbs = data.notebooks || [];
      const threads = data.threads || [];
      const chapters = data.chapters || [];
      stage.innerHTML = nbs
        .map((nb) => {
          const nbThreads = threads.filter((t) => t.thesis_id === nb.thesis_id);
          const nbChaps = chapters.filter((c) => c.thesis_id === nb.thesis_id);
          return `
          <div class="tree-root">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <div class="eyebrow">Tesina · ${escapeHtml(nb.thesis_id)}</div>
                <div style="font-family:'Cinzel',serif;font-size:1.05rem;color:#f4f0e8;margin-top:2px;">${escapeHtml(nb.title)}</div>
              </div>
              <button type="button" class="btn-small" data-jump-thesis="${escapeHtml(nb.thesis_id)}" style="color:#f4dfb6;">Abrir en Atelier →</button>
            </div>
            <div class="tree-children">
              ${
                nbThreads.length
                  ? nbThreads
                      .map(
                        (t) => `
                <div class="tree-leaf">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="ing-code-pill">#${escapeHtml(t.ing_code)}</span>
                    <strong style="font-size:12.8px;color:#eceee9;">${escapeHtml(t.stage_title)}</strong>
                  </div>
                  <div style="font-family:'IBM Plex Mono',monospace;font-size:10.5px;color:var(--text-muted);margin-top:5px;">
                    Fuente: ${escapeHtml(t.source_ai)} · ${t.quotes_count} citas · ${t.alerts_count} alertas/lentes · ${t.linked_nodes.length} nodos
                  </div>
                </div>
              `
                      )
                      .join('')
                  : '<div style="font-size:12px;color:var(--text-muted);">Sin tramos #ING aún.</div>'
              }
              ${nbChaps
                .map(
                  (c) => `
                <div class="tree-leaf" style="border-color:var(--border-strong);">
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent-copper);">CAPÍTULO COMPILADO #${c.chapter_number}</span>
                  <div style="font-size:12.5px;color:#f4dfb6;margin-top:2px;">${escapeHtml(c.title)}</div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `;
        })
        .join('');
      stage.querySelectorAll('[data-jump-thesis]').forEach((b) => {
        b.addEventListener('click', () => switchMainView('atelier', b.dataset.jumpThesis));
      });
    } else {
      const nodes = (data.timeline_nodes || []).filter((n) => n.year_start !== null && n.year_start !== undefined);
      const undated = (data.timeline_nodes || []).filter((n) => n.year_start === null || n.year_start === undefined);
      stage.innerHTML = `
        <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--text-muted);margin-bottom:12px;">
          ${nodes.length} nodos fechados cronológicamente (D1 bento_nodes) · ${undated.length} conceptos atemporales
        </div>
        <div class="timeline-rail">
          ${nodes
            .map(
              (n) => `
            <div class="tl-node">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:11.5px;font-weight:600;color:var(--accent-copper);">${escapeHtml(String(n.year_start))}</span>
                  <strong style="font-size:13.5px;color:#f3f1eb;">${escapeHtml(n.label)}</strong>
                </div>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--text-muted);">${escapeHtml(n.type || 'nodo')}${n.city_name ? ' · ' + escapeHtml(n.city_name) : ''}</span>
              </div>
              ${n.summary ? `<p style="font-size:12.2px;color:var(--text-secondary);margin-top:5px;line-height:1.5;">${escapeHtml(String(n.summary).slice(0, 220))}</p>` : ''}
            </div>
          `
            )
            .join('')}
        </div>
      `;
    }
  }

  el('btn-crono-tree')?.addEventListener('click', () => {
    state.mode = 'tree';
    el('btn-crono-tree').classList.add('active');
    el('btn-crono-timeline').classList.remove('active');
    render();
  });
  el('btn-crono-timeline')?.addEventListener('click', () => {
    state.mode = 'timeline';
    el('btn-crono-timeline').classList.add('active');
    el('btn-crono-tree').classList.remove('active');
    render();
  });
  el('btn-crono-reload')?.addEventListener('click', load);

  window.TGP_Cronologia = { load };

  if (window.location.hash === '#atelier') switchMainView('atelier');
  else if (window.location.hash === '#cronologia') switchMainView('cronologia');
})();
