// workers/tgp-scriptorium/public/atelier.js
// Módulo 2: Atelier de Tesinas (#ING) con Paridad 100% (Compilador de Capítulos Grounded + Puentes Trans-Tesis + Agente Crítico 3 Lentes)

(function () {
  const { el, escapeHtml, renderMarkdown, exportMarkdownToObsidianAndR2 } = window.TGP;
  const state = { activeThesisId: '', data: null };

  async function load(thesisId = '') {
    const stream = el('at-main-stream');
    const targetId = thesisId || state.activeThesisId;
    try {
      const qs = targetId ? `?thesis_id=${encodeURIComponent(targetId)}` : '';
      const res = await fetch(`/api/atelier/estado${qs}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      state.data = data;
      state.activeThesisId = data.active_thesis_id || '';
      renderNotebooks();
      renderMain();
      renderBridgesCol();
    } catch (err) {
      stream.innerHTML = `<div style="color:#fca5a5;font-family:'IBM Plex Mono',monospace;font-size:12px;">Error cargando Atelier: ${escapeHtml(err.message)}</div>`;
    }
  }

  function renderNotebooks() {
    const box = el('at-notebooks-list');
    const nbs = state.data?.notebooks || [];
    if (!nbs.length) {
      box.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Sin cuadernos todavía.</div>';
      return;
    }
    box.innerHTML = nbs
      .map(
        (nb) => `
      <button type="button" class="nb-card ${nb.thesis_id === state.activeThesisId ? 'active' : ''}" data-nb-id="${escapeHtml(nb.thesis_id)}">
        <div style="font-size:12.5px;font-weight:600;line-height:1.35;">${escapeHtml(nb.title)}</div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--text-muted);margin-top:4px;">
          ${nb.thread_count || 0} tramos #ING · ${nb.chapter_count || 0} caps
        </div>
      </button>
    `
      )
      .join('');
    box.querySelectorAll('[data-nb-id]').forEach((btn) => {
      btn.addEventListener('click', () => load(btn.dataset.nbId));
    });
  }

  function renderAlertsBlock(alerts) {
    if (!Array.isArray(alerts) || !alerts.length) return '';
    const hasLenses = alerts.some((a) => a.lens);
    return `
      <div class="ing-alerts">
        <div style="display:flex;justify-content:space-between;align-items:center;font-family:'IBM Plex Mono',monospace;font-size:10px;text-transform:uppercase;color:#9dd4ba;">
          <span>${hasLenses ? '🔬 Agente Crítico (3 Lentes) · Auditoría no destructiva' : '🛡️ Verificación Grounding D1/R2'}</span>
          ${alerts[0]?.model_used ? `<span style="color:var(--text-muted);">${escapeHtml(alerts[0].model_used)}</span>` : ''}
        </div>
        ${alerts
          .map((al) => {
            if (al.lens) {
              const sev = ['ok', 'warning', 'critical'].includes(al.severity) ? al.severity : 'warning';
              const nodesHtml =
                Array.isArray(al.suggested_nodes) && al.suggested_nodes.length
                  ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">${al.suggested_nodes
                      .map(
                        (n) =>
                          `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,0.06);color:#c8d8f0;">[[${escapeHtml(n.id || '')}]] ${escapeHtml(n.title || '')}</span>`
                      )
                      .join('')}</div>`
                  : '';
              return `
                <div class="lens-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;">
                    <strong style="color:#f4dfb6;font-family:'IBM Plex Mono',monospace;font-size:11px;">${escapeHtml(al.title || al.lens)}</strong>
                    <span class="sev-pill sev-${sev}">${escapeHtml(sev)}</span>
                  </div>
                  <div style="color:#dfe4e0;">${escapeHtml(al.claim || '')}</div>
                  <div style="color:#9dd4ba;margin-top:4px;"><strong>Sugerencia:</strong> ${escapeHtml(al.resolution || '')}</div>
                  ${al.action ? `<div style="font-family:'IBM Plex Mono',monospace;font-size:10.5px;color:#c89d54;margin-top:4px;">→ ${escapeHtml(al.action)}</div>` : ''}
                  ${nodesHtml}
                </div>
              `;
            }
            return `
              <div style="font-size:12px;line-height:1.5;">
                <div style="color:var(--text-secondary);">⚠️ <strong>Duda:</strong> ${escapeHtml(al.claim || '')}</div>
                <div style="color:#9dd4ba;">✅ <strong>Resolución D1/R2:</strong> ${escapeHtml(al.resolution || 'Verificado')}</div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderMain() {
    const stream = el('at-main-stream');
    const nb = state.data?.active_notebook;
    const threads = state.data?.threads || [];
    const chapters = state.data?.chapters || [];

    if (!nb) {
      stream.innerHTML = '<div style="color:var(--text-muted);">Seleccioná o creá una tesina a la izquierda.</div>';
      return;
    }

    const headerHtml = `
      <div style="padding-bottom:14px;border-bottom:1px solid var(--border-subtle);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;">
        <div style="max-width:680px;">
          <div class="eyebrow">Cuaderno Activo · ${escapeHtml(nb.thesis_id)}</div>
          <h2 style="font-family:'Cinzel',serif;font-size:1.22rem;margin-top:3px;color:#f4f0e8;">${escapeHtml(nb.title)}</h2>
          <p style="font-size:12.5px;color:var(--text-secondary);margin-top:5px;line-height:1.5;">${escapeHtml(nb.core_hypothesis || '')}</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="btn-copper" id="btn-compile-chapter" ${threads.length === 0 ? 'disabled' : ''}>
            📚 Compilar Capítulo con Gemini Pro
          </button>
        </div>
      </div>
    `;

    const chaptersHtml = chapters.length
      ? `
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div class="panel-label"><span style="color:var(--accent-copper);">Capítulos Compilados (Grounded con Notas al Pie)</span></div>
          ${chapters
            .map(
              (ch, cIdx) => `
            <article class="chapter-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <div>
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent-copper);">CAPÍTULO #${ch.chapter_number}</span>
                  <h3 style="font-family:'Cinzel',serif;font-size:1.02rem;color:#f5e2ba;margin-top:2px;">${escapeHtml(ch.title)}</h3>
                </div>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="btn-small" data-ch-toggle="${cIdx}">📖 Leer / Ocultar</button>
                  <button type="button" class="btn-small" data-ch-export="${cIdx}" style="color:#f5e2ba;border-color:var(--border-strong);">📥 Obsidian (.md + R2)</button>
                </div>
              </div>
              <div id="ch-prose-${cIdx}" class="msg-prose" style="display:${cIdx === 0 ? 'block' : 'none'};padding-top:10px;border-top:1px solid var(--border-subtle);font-size:14.6px;">
                ${renderMarkdown(ch.compiled_prose_markdown || '')}
              </div>
            </article>
          `
            )
            .join('')}
        </div>
      `
      : '';

    const cardsHtml = threads.length
      ? threads
          .map((t, idx) => {
            const quotes = Array.isArray(t.extracted_quotes) ? t.extracted_quotes : [];
            const alerts = Array.isArray(t.verification_alerts) ? t.verification_alerts : [];
            return `
          <article class="ing-card" data-ing-card="${t.ing_id}">
            <div class="ing-head">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span class="ing-code-pill">#${escapeHtml(t.ing_code)}</span>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,0.07);color:var(--text-secondary);">${escapeHtml(t.source_ai)}</span>
                <strong style="font-size:13.5px;color:#f3f1eb;">${escapeHtml(t.stage_title)}</strong>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${idx > 0 ? `<button type="button" class="btn-small" data-at-move="up" data-ing-id="${t.ing_id}" title="Subir">↑</button>` : ''}
                ${idx < threads.length - 1 ? `<button type="button" class="btn-small" data-at-move="down" data-ing-id="${t.ing_id}" title="Bajar">↓</button>` : ''}
                <button type="button" class="btn-small" data-at-export="${idx}" style="color:#f5e2ba;">📥 .md + R2</button>
                <button type="button" class="btn-small" data-at-audit="${t.ing_id}" style="color:#9dd4ba;border-color:rgba(127,166,147,0.4);">🔬 Auditar (3 lentes)</button>
                <button type="button" class="btn-small" data-at-edit="${t.ing_id}">✏️ Editar</button>
              </div>
            </div>
            <div class="ing-body msg-prose" id="at-body-${t.ing_id}">${renderMarkdown(t.pulpa_markdown)}</div>
            <div id="at-editor-${t.ing_id}" style="display:none;padding:12px 16px;background:var(--bg-input);border-top:1px solid var(--border-subtle);">
              <textarea id="at-ta-${t.ing_id}" rows="7" style="width:100%;background:var(--bg-base);color:var(--text-primary);border:1px solid var(--border-subtle);border-radius:8px;padding:10px;font-family:'IBM Plex Mono',monospace;font-size:12px;">${escapeHtml(t.pulpa_markdown)}</textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="btn-copper" data-at-save="${t.ing_id}" style="padding:6px 12px;font-size:11.5px;">💾 Guardar en D1</button>
              </div>
            </div>
            ${
              quotes.length
                ? `
              <div class="ing-quotes">
                <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;text-transform:uppercase;color:var(--accent-copper);">📖 Citas crudas respaldadas (${quotes.length})</div>
                ${quotes
                  .map(
                    (q) => `
                  <div class="ing-quote-item">
                    <div style="color:#f4dfb6;font-weight:600;margin-bottom:3px;">${escapeHtml(q.author || '')} — <em>${escapeHtml(q.work || '')}</em> <span style="font-family:'IBM Plex Mono',monospace;color:var(--text-muted);">(${escapeHtml(String(q.year || ''))})</span></div>
                    <div style="font-style:italic;color:#d6dcd8;">"${escapeHtml(q.quote || q.claim || '')}"</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
                : ''
            }
            ${renderAlertsBlock(alerts)}
          </article>
        `;
          })
          .join('')
      : '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:13px;">Este cuaderno aún no tiene tramos #ING. Enviá cualquier informe desde <strong>Buscador RAG</strong> con el botón <em>Enviar a Atelier (#ING)</em>.</div>';

    stream.innerHTML = headerHtml + chaptersHtml + cardsHtml;

    // Compilar Capítulo con Gemini Pro
    document.getElementById('btn-compile-chapter')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const prev = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳ Compilando Capítulo Grounded (Gemini Pro)...';
      try {
        const res = await fetch('/api/atelier/compilar-capitulo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ thesis_id: state.activeThesisId }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        await load(state.activeThesisId);
      } catch (err) {
        alert(`Error compilando capítulo: ${err.message}`);
        btn.disabled = false;
        btn.textContent = prev;
      }
    });

    stream.querySelectorAll('[data-ch-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = document.getElementById(`ch-prose-${btn.dataset.chToggle}`);
        if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
      });
    });

    stream.querySelectorAll('[data-ch-export]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ch = chapters[Number(btn.dataset.chExport)];
        if (!ch) return;
        const prev = btn.textContent;
        btn.textContent = '⏳ Guardando...';
        await exportMarkdownToObsidianAndR2({
          titulo: ch.title,
          bodyMd: ch.compiled_prose_markdown || '',
          mode: 'capitulo_compilado',
          sourceType: 'capitulo_atelier',
          thesisId: state.activeThesisId,
        });
        btn.textContent = '✓ .md + R2';
        setTimeout(() => { btn.textContent = prev; }, 2000);
      });
    });

    stream.querySelectorAll('[data-at-export]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const t = threads[Number(btn.dataset.atExport)];
        if (!t) return;
        const prev = btn.textContent;
        btn.textContent = '⏳...';
        await exportMarkdownToObsidianAndR2({
          titulo: `${t.ing_code} · ${t.stage_title}`,
          bodyMd: t.pulpa_markdown || '',
          mode: 'ficha_ing',
          sourceType: 'hilo_ing',
          thesisId: state.activeThesisId,
        });
        btn.textContent = '✓ .md + R2';
        setTimeout(() => { btn.textContent = prev; }, 2000);
      });
    });

    stream.querySelectorAll('[data-at-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ed = document.getElementById(`at-editor-${btn.dataset.atEdit}`);
        if (ed) ed.style.display = ed.style.display === 'none' ? 'block' : 'none';
      });
    });

    stream.querySelectorAll('[data-at-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ingId = Number(btn.dataset.atSave);
        const ta = document.getElementById(`at-ta-${ingId}`);
        if (!ta) return;
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        await fetch('/api/atelier/actualizar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'update-pulpa', ing_id: ingId, pulpa_markdown: ta.value }),
        });
        load(state.activeThesisId);
      });
    });

    stream.querySelectorAll('[data-at-move]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await fetch('/api/atelier/actualizar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'move', ing_id: Number(btn.dataset.ingId), direction: btn.dataset.atMove }),
        });
        load(state.activeThesisId);
      });
    });

    stream.querySelectorAll('[data-at-audit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ingId = Number(btn.dataset.atAudit);
        const orig = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ Auditando 3 lentes...';
        try {
          const res = await fetch('/api/atelier/auditar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ing_id: ingId }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
          await load(state.activeThesisId);
        } catch (err) {
          alert(`Error en Agente Crítico: ${err.message}`);
          btn.disabled = false;
          btn.textContent = orig;
        }
      });
    });
  }

  function renderBridgesCol() {
    const col = el('at-bridges-panel');
    if (!col) return;
    const bridges = state.data?.cross_thesis_bridges || [];
    const grounding = state.data?.grounding || [];

    const bridgesHtml = bridges.length
      ? bridges
          .map(
            (b) => `
        <div class="bridge-card">
          <div style="display:flex;justify-content:space-between;gap:6px;font-family:'IBM Plex Mono',monospace;font-size:9.5px;color:var(--accent-copper);margin-bottom:3px;">
            <span>${escapeHtml(b.relation_type || 'CRUCE IA')}</span>
            <span>${escapeHtml(b.type === 'SHARED_NODE' ? 'BISAGRA' : 'PUENTE')}</span>
          </div>
          <div style="font-weight:600;color:#f3f1eb;">${escapeHtml(b.source_label)} ${b.target_label && b.target_label !== b.source_label ? '↔ ' + escapeHtml(b.target_label) : ''}</div>
          <div style="color:#9dd4ba;font-size:11px;margin-top:3px;">↳ ${escapeHtml(b.other_thesis_title || '')}</div>
          ${b.explanation ? `<div style="color:var(--text-secondary);font-size:11px;margin-top:4px;">${escapeHtml(b.explanation)}</div>` : ''}
          ${
            b.other_thesis_id && b.other_thesis_id !== state.activeThesisId
              ? `<button type="button" class="btn-small" data-bridge-jump="${escapeHtml(b.other_thesis_id)}" style="margin-top:6px;font-size:9.5px;">Saltar a esa Tesina →</button>`
              : ''
          }
        </div>
      `
          )
          .join('')
      : '<div style="font-size:11.5px;color:var(--text-muted);line-height:1.5;">Cuando dos tesinas compartan nodos <code>[[node-id]]</code> o aristas <code>CRUCE_IA</code>, aparecerán acá automáticamente como bisagras sugeridas.</div>';

    const groundingHtml = grounding.length
      ? grounding
          .slice(0, 8)
          .map(
            (g) => `
        <div style="padding:8px 10px;border-radius:8px;background:var(--bg-base);border:1px solid var(--border-subtle);font-size:11px;line-height:1.45;">
          <div style="font-family:'IBM Plex Mono',monospace;font-size:9.5px;color:#9dd4ba;">${escapeHtml(g.node_id)} · ${escapeHtml(g.source_type)}</div>
          <div style="color:var(--text-secondary);margin-top:3px;">${escapeHtml(String(g.verified_excerpt || '').slice(0, 160))}...</div>
        </div>
      `
          )
          .join('')
      : '<div style="font-size:11.5px;color:var(--text-muted);">Sin nodos anclados aún en este cuaderno.</div>';

    col.innerHTML = `
      <div>
        <div class="panel-label"><span style="color:var(--accent-copper);">🌉 Puentes Sugeridos y Cruces IA (${bridges.length})</span></div>
        <div style="display:flex;flex-direction:column;gap:8px;">${bridgesHtml}</div>
      </div>
      <div style="margin-top:8px;">
        <div class="panel-label"><span>🛡️ Grounding Privado D1/R2 (${grounding.length})</span></div>
        <div style="display:flex;flex-direction:column;gap:7px;">${groundingHtml}</div>
      </div>
    `;

    col.querySelectorAll('[data-bridge-jump]').forEach((btn) => {
      btn.addEventListener('click', () => load(btn.dataset.bridgeJump));
    });
  }

  el('at-view-refresh')?.addEventListener('click', () => load(state.activeThesisId));
  el('at-btn-new-thesis')?.addEventListener('click', () => {
    const f = el('at-new-thesis-form');
    f.style.display = f.style.display === 'none' ? 'flex' : 'none';
  });
  el('at-create-save')?.addEventListener('click', async () => {
    const title = el('at-create-title').value.trim();
    if (!title) return;
    const res = await fetch('/api/atelier/actualizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create-thesis', title, core_hypothesis: el('at-create-hyp').value.trim() }),
    });
    const data = await res.json();
    if (data.ok) {
      el('at-create-title').value = '';
      el('at-create-hyp').value = '';
      el('at-new-thesis-form').style.display = 'none';
      load(data.thesis_id);
    }
  });

  window.TGP_Atelier = { load };
})();
