// workers/tgp-scriptorium/public/app-rag.js
// Módulo 1: Buscador RAG + Chat por Estratos + Panlingua D1 + Exportador .md (Obsidian + R2 + D1 scriptorium_docs)

(function () {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  const STORAGE_KEY = 'tgp_scriptorium_sessions_v3';
  const el = (id) => document.getElementById(id);

  const ESTRATO_LABELS = {
    primaria_filologica: 'Clásico / Antiguo',
    academica_secundaria: 'Académico / Crítico',
    recepcion_heterodoxa: 'Tradición Alternativa',
    clasico_antiguo: 'Clásico / Antiguo',
    academico_critico: 'Académico / Crítico',
    tradicion_alternativa: 'Tradición Alternativa',
    pensamiento_propio: 'Pensamiento Propio',
    nota_propia: 'Nota Propia',
  };

  let appMode = 'chat';
  let lenteEpistemico = 'unificado_recepcion';
  let modoSalida = 'informe';
  let sessions = [];
  let activeSessionId = '';
  let currentSources = [];
  let currentSeeds = [];
  let inspectedSource = null;
  let activeBookHash = '';
  let activeIdx = 0;
  let activeCitation = '';
  let pendingAtelierPayload = null;

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatCitation(item) {
    const author = item.autor && item.autor !== 'Desconocido' ? item.autor : 'Autor no especificado';
    const title = item.titulo_canonico || item.archivo_origen || 'Obra sin título';
    const year =
      item.anio_publicacion && item.anio_publicacion !== 'Desconocido' && item.anio_publicacion !== 's/f'
        ? ` (${item.anio_publicacion})`
        : '';
    const cap = item.capitulo_toc ? `, ${item.capitulo_toc}` : '';
    const pages =
      item.pagina_inicio === item.pagina_fin
        ? `pág. ${item.pagina_inicio}`
        : `págs. ${item.pagina_inicio}–${item.pagina_fin}`;
    return `${author}, ${title}${year}${cap}, ${pages}.`;
  }

  /**
   * Renderizador Markdown limpio (corrige asteriscos huérfanos como Critias* / Atlántida*
   * normalizando viñetas `* ` -> `- ` ANTES de emparejar cursivas).
   */
  function renderMarkdown(md) {
    let html = escapeHtml(md || '');
    // 1. Convertir viñetas con asterisco a guion antes de procesar cursivas
    html = html.replace(/^(\s*)\*\s+/gm, '$1- ');
    // 2. Encabezados y citas
    html = html.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^##\s+(.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^#\s+(.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^&gt;\s+(.+)$/gm, '<blockquote>$1</blockquote>');
    // 3. Negritas y cursivas sin cruzar saltos de línea ni dejar asteriscos colgantes
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[\s([{"'«¿¡])\*([^*\n]+?)\*(?=[\s.,;:!?)}\]"'»]|$)/gm, '$1<em>$2</em>');
    // 4. Limpiar cualquier asterisco huérfano residual pegado a palabras (ej. Critias* o *Critias)
    html = html.replace(/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9])\*(?=[\s.,;:!?)}\]]|$)/g, '$1');
    html = html.replace(/(^|[\s([{"'])(\*)([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9])/gm, '$1$3');
    // 5. Referencias interactivas [FUENTE X] y notas al pie [^X]
    html = html.replace(/\[FUENTE\s+(\d+)\]/gi, '<span class="cite-ref" data-fnum="$1">[FUENTE $1]</span>');

    return html
      .split(/\n{2,}/)
      .map((b) => {
        const t = b.trim();
        if (!t) return '';
        if (t.startsWith('<h') || t.startsWith('<blockquote')) return t;
        const lines = t.split('\n');
        if (lines.every((l) => /^-\s+/.test(l.trim()))) {
          return '<ul>' + lines.map((l) => `<li>${l.trim().replace(/^-\s+/, '')}</li>`).join('') + '</ul>';
        }
        if (lines.every((l) => /^\d+[.)]\s+/.test(l.trim()))) {
          return '<ol>' + lines.map((l) => `<li>${l.trim().replace(/^\d+[.)]\s+/, '')}</li>`).join('') + '</ol>';
        }
        return `<p>${t.replace(/\n/g, '<br/>')}</p>`;
      })
      .join('');
  }

  /**
   * Construye archivo .md con YAML frontmatter limpio para Obsidian,
   * lo descarga en el navegador y archiva respaldo en R2 + puntero en D1 scriptorium_docs.
   */
  async function exportMarkdownToObsidianAndR2(opts) {
    const titulo = String(opts.titulo || 'Nota TGP Scriptorium').trim();
    const dateIso = new Date().toISOString().slice(0, 10);
    const mode = String(opts.mode || modoSalida || 'informe');
    const sourceType = String(opts.sourceType || 'informe_rag');
    const thesisId = opts.thesisId || '';
    const sources = Array.isArray(opts.sources) ? opts.sources : [];

    const rawTags = Array.isArray(opts.tags) && opts.tags.length
      ? opts.tags
      : [
          'tgp-scriptorium',
          mode,
          ...new Set(
            sources
              .flatMap((r) => String(r.temas_clave || '').split(','))
              .map((t) =>
                t
                  .trim()
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                  .replace(/[^a-z0-9-]+/g, '-')
                  .replace(/^-+|-+$/g, '')
              )
              .filter(Boolean)
          ),
        ].slice(0, 10);

    const yamlLines = [
      '---',
      `title: "${titulo.replace(/"/g, '\\"')}"`,
      `date: "${dateIso}"`,
      `mode: "${mode}"`,
      `source_type: "${sourceType}"`,
      ...(thesisId ? [`thesis_id: "${thesisId}"`] : []),
      `tags: [${rawTags.map((t) => `"${t}"`).join(', ')}]`,
      '---',
      '',
    ];

    // Limpiar asteriscos huérfanos en el Markdown exportado también
    const cleanBody = String(opts.bodyMd || '')
      .replace(/^(\s*)\*\s+/gm, '$1- ')
      .trim();

    const sourcesSection = sources.length
      ? [
          '',
          '---',
          '## Fuentes Documentales Citadas (Turso · Carril 1)',
          ...sources.map((s, i) => `- **[FUENTE ${s.fuente_num || i + 1}]** (${s.capa_epistemica || 'academica_secundaria'}): ${formatCitation(s)} \`book_hash:${s.book_hash || ''}\``),
        ].join('\n')
      : '';

    const fullMd = yamlLines.join('\n') + `# ${titulo}\n\n` + cleanBody + sourcesSection + '\n';

    const slug =
      titulo
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64) || 'nota-tgp';
    const filename = `${dateIso}-${slug}.md`;

    // 1. Descarga inmediata en navegador para arrastrar/guardar en bóveda Obsidian
    const blob = new Blob([fullMd], { type: 'text/markdown;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

    // 2. Copia automática en R2 (scriptorium-md/) + puntero liviano en D1 (scriptorium_docs)
    const tursoRefs = sources.map((s) => ({
      book_hash: s.book_hash || '',
      chunk_id: s.chunk_id || '',
      cita_breve: formatCitation(s),
    }));

    const res = await fetch('/api/exportar-md', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titulo,
        markdown_final: fullMd,
        source_type: sourceType,
        tags: rawTags,
        turso_refs: tursoRefs,
        thesis_id: thesisId || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && data.ok), filename, r2_key: data.r2_key || '', doc_id: data.id || '' };
  }

  // Navegación entre las 3 vistas principales
  function switchMainView(viewName, focusThesisId = '') {
    document.querySelectorAll('.suite-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mainView === viewName);
    });
    el('view-rag').classList.toggle('view-hidden', viewName !== 'rag');
    el('mobile-tabs-bar').classList.toggle('view-hidden', viewName !== 'rag');
    el('view-atelier').classList.toggle('view-hidden', viewName !== 'atelier');
    el('view-cronologia').classList.toggle('view-hidden', viewName !== 'cronologia');
    if (viewName === 'atelier' && window.TGP_Atelier) {
      window.TGP_Atelier.load(focusThesisId);
    } else if (viewName === 'cronologia' && window.TGP_Cronologia) {
      window.TGP_Cronologia.load();
    }
  }

  // Exponer utilidades compartidas para atelier.js y cronologia.js
  window.TGP = {
    el,
    escapeHtml,
    renderMarkdown,
    exportMarkdownToObsidianAndR2,
    switchMainView,
  };

  document.querySelectorAll('.suite-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchMainView(btn.dataset.mainView));
  });

  // ── Visor Interactivo de Cita Cruda ──
  function openRawInspectorByNum(fnum) {
    const idx = currentSources.findIndex((s, i) => Number(s.fuente_num || i + 1) === Number(fnum));
    const item = idx >= 0 ? currentSources[idx] : null;
    if (!item) return;
    inspectedSource = item;

    if (window.innerWidth <= 1060) switchMobileCol('col-right');

    const capa = item.capa_epistemica || 'academica_secundaria';
    const pages =
      item.pagina_inicio === item.pagina_fin
        ? `pág. ${item.pagina_inicio}`
        : `págs. ${item.pagina_inicio}–${item.pagina_fin}`;

    el('ri-num').textContent = `FUENTE ${item.fuente_num || idx + 1}`;
    const badge = el('ri-estrato');
    badge.className = `estrato-badge estrato-${capa}`;
    badge.textContent = ESTRATO_LABELS[capa] || capa;
    el('ri-title').textContent = item.titulo_canonico || item.archivo_origen;
    el('ri-meta').textContent = `${item.autor || 'Autor no especificado'} · ${item.anio_publicacion || 's/f'} · ${pages}`;
    el('ri-text').textContent = item.texto_crudo || (item.extracto || '').replace(/<\/?mark>/g, '');
    el('raw-inspector').classList.add('open');

    document.querySelectorAll('.source-card').forEach((c) => c.classList.remove('active-raw'));
    const card = document.getElementById(`fuente-card-${item.fuente_num || idx + 1}`);
    if (card) {
      card.classList.add('active-raw');
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  el('ri-close').addEventListener('click', () => {
    el('raw-inspector').classList.remove('open');
    document.querySelectorAll('.source-card').forEach((c) => c.classList.remove('active-raw'));
  });
  el('ri-copy-btn').addEventListener('click', async () => {
    if (!inspectedSource) return;
    await navigator.clipboard.writeText(formatCitation(inspectedSource));
    el('ri-copy-btn').textContent = '¡Cita copiada!';
    setTimeout(() => { el('ri-copy-btn').textContent = 'Copiar cita'; }, 1500);
  });
  el('ri-context-btn').addEventListener('click', () => {
    if (inspectedSource) openContextModal(inspectedSource.book_hash, Number(inspectedSource.indice_fragmento));
  });

  // ── Lupa Léxica Panlingua D1 ($0 IA) ──
  el('lupa-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = el('lupa-input').value.trim();
    if (!q) return;
    el('lupa-btn').disabled = true;
    el('lupa-meta').style.display = 'block';
    el('lupa-meta').textContent = 'Consultando D1 panlingua_fts ($0 IA)...';
    try {
      const res = await fetch(`/api/panlingua?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      el('lupa-meta').textContent = `${(data.entries || []).length} lemas · ${data.rows_read} rows_read · ${data.ms} ms ($0 IA)`;
      el('lupa-results').innerHTML =
        (data.entries || []).length === 0
          ? `<div class="lupa-item" style="color:var(--text-muted);">Sin coincidencias en lexico_periferico.</div>`
          : data.entries
              .map(
                (e) => `
              <div class="lupa-item">
                <div class="lupa-lang">${escapeHtml(e.Language)} · ${escapeHtml(e.Macroarea || '')}</div>
                <div><span style="color:var(--text-secondary);">"${escapeHtml(e.Concept)}"</span> → <span class="lupa-word">${escapeHtml(e.Tribal_Word)}</span></div>
              </div>
            `
              )
              .join('');
    } catch (err) {
      el('lupa-meta').textContent = `Error: ${err.message}`;
    } finally {
      el('lupa-btn').disabled = false;
    }
  });

  // ── Sesiones localStorage ──
  function loadSessions() {
    try {
      sessions = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(sessions)) sessions = [];
    } catch {
      sessions = [];
    }
    if (sessions.length > 0) selectSession(sessions[0].id);
    else createNewSession(false);
  }

  function saveSessions() {
    try {
      const slim = sessions.slice(0, 30).map((s, idx) => ({
        ...s,
        sources: (s.sources || []).map((src) => (idx <= 3 ? src : { ...src, texto_crudo: undefined })),
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch {}
    renderSessionsList();
  }

  function getActiveSession() {
    return sessions.find((s) => s.id === activeSessionId) || null;
  }

  function createNewSession(shouldRender = true) {
    const empty = sessions.find((s) => (s.messages || []).length === 0);
    if (empty) {
      activeSessionId = empty.id;
    } else {
      const id = 'ses_' + Date.now();
      sessions.unshift({
        id,
        title: 'Nueva investigación',
        updatedAt: Date.now(),
        modoSalida,
        lenteEpistemico,
        messages: [],
        sources: [],
        seeds: [],
      });
      activeSessionId = id;
    }
    currentSources = [];
    currentSeeds = [];
    el('raw-inspector').classList.remove('open');
    saveSessions();
    if (shouldRender) {
      renderStream();
      renderSourcesPanel();
      renderSeedsPanel();
    }
  }

  function selectSession(id) {
    const ses = sessions.find((s) => s.id === id);
    if (!ses) return;
    activeSessionId = ses.id;
    currentSources = ses.sources || [];
    currentSeeds = ses.seeds || [];
    el('raw-inspector').classList.remove('open');
    if (ses.modoSalida) setModoSalida(ses.modoSalida);
    if (ses.lenteEpistemico) setLente(ses.lenteEpistemico);
    renderSessionsList();
    renderStream();
    renderSourcesPanel();
    renderSeedsPanel();
  }

  function renderSessionsList() {
    const box = el('sessions-list');
    const visible = sessions.filter((s) => (s.messages || []).length > 0 || s.id === activeSessionId);
    box.innerHTML = visible
      .map(
        (s) => `
      <div class="session-row ${s.id === activeSessionId ? 'active' : ''}" data-sid="${s.id}">
        <span class="session-title">${escapeHtml(s.title || 'Nueva investigación')}</span>
        <button type="button" class="session-del" data-del="${s.id}" title="Eliminar">&times;</button>
      </div>
    `
      )
      .join('');
    box.querySelectorAll('.session-row').forEach((r) => r.addEventListener('click', () => selectSession(r.dataset.sid)));
    box.querySelectorAll('.session-del').forEach((b) =>
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        sessions = sessions.filter((s) => s.id !== b.dataset.del);
        if (activeSessionId === b.dataset.del) {
          if (sessions.length > 0) selectSession(sessions[0].id);
          else createNewSession(true);
        }
        saveSessions();
      })
    );
  }

  // Botón Obsidian del footer izquierdo: exporta la última respuesta de la sesión activa (.md + R2)
  el('btn-footer-obsidian')?.addEventListener('click', async () => {
    const ses = getActiveSession();
    const msgs = ses?.messages || [];
    const lastModel = [...msgs].reverse().find((m) => m.role !== 'user');
    if (!lastModel) {
      alert('Generá primero una consulta o informe para descargarlo como nota .md de Obsidian.');
      return;
    }
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    const btn = el('btn-footer-obsidian');
    const prev = btn.textContent;
    btn.textContent = '⏳ Guardando .md...';
    await exportMarkdownToObsidianAndR2({
      titulo: lastUser ? lastUser.text.slice(0, 90) : ses?.title || 'Informe Scriptorium',
      bodyMd: lastModel.text,
      mode: lastModel.modo || modoSalida,
      sourceType: 'informe_rag',
      sources: currentSources,
    });
    btn.textContent = '✓ .md + R2 listo';
    setTimeout(() => { btn.textContent = prev; }, 2000);
  });

  // ── Renderizado Central ──
  function renderStream(loadingText = '') {
    const stream = el('chat-stream');
    const ses = getActiveSession();
    el('active-session-title').textContent =
      appMode === 'search' ? 'Buscador Literal FTS5 ($0 IA)' : ses?.title || 'Mesa de Investigación Analítica';

    if (appMode === 'search') {
      if (loadingText) {
        stream.innerHTML = `<div class="welcome-card"><p>${escapeHtml(loadingText)}</p></div>`;
        return;
      }
      if (currentSources.length === 0) {
        stream.innerHTML = `
          <div class="welcome-card">
            <div class="eyebrow">Buscador Literal · $0 IA</div>
            <h2>385.213 Fragmentos por Estrato Epistémico</h2>
            <p>Buscá términos con diacríticos o guiones (ej. <em>Mahāyāna</em>, <em>Nag-Hammadi</em>): el motor sanitiza y filtra según el lente epistémico activo.</p>
          </div>
        `;
        return;
      }
      stream.innerHTML = currentSources
        .map((item, idx) => {
          const capa = item.capa_epistemica || 'academica_secundaria';
          return `
            <article class="source-card" data-sidx="${idx}" style="padding:16px 18px;">
              <div class="source-top">
                <span class="fuente-num">FUENTE ${idx + 1}</span>
                <span class="estrato-badge estrato-${capa}">${escapeHtml(ESTRATO_LABELS[capa] || capa)}</span>
              </div>
              <div class="source-title" style="font-size:14.5px;">${escapeHtml(item.titulo_canonico || item.archivo_origen)}</div>
              <div class="source-author">${escapeHtml(item.autor || 'Autor no especificado')} · ${escapeHtml(item.anio_publicacion || 's/f')}</div>
              <div class="source-excerpt" style="font-size:14px;margin-top:9px;">${item.extracto || ''}</div>
            </article>
          `;
        })
        .join('');
      wireSourceCardEvents(stream);
      return;
    }

    const msgs = ses?.messages || [];
    if (msgs.length === 0 && !loadingText) {
      stream.innerHTML = `
        <div class="welcome-card">
          <div class="eyebrow">1.514 Libros Clasificados · 1.216 Semillas · Panlingua D1</div>
          <h2>Mesa de Cruce Documental y Recepción</h2>
          <p>Elegí a la izquierda entre <strong>Unificado (6 eruditas + 4 recepción heterodoxa)</strong> o <strong>Erudito Estricto (Top 10)</strong>, activá opcionalmente <em>Panlingua D1</em> y tocá cualquier etiqueta <code>[FUENTE X]</code> para auditar el fragmento crudo a la derecha.</p>
        </div>
      `;
      return;
    }

    let html = msgs
      .map((m, idx) => {
        if (m.role === 'user') {
          return `
            <div class="msg-user">
              <div class="msg-user-tag">Investigador · ${escapeHtml(m.lente === 'erudito_estricto' ? 'Erudito Estricto' : 'Unificado 6+4')}</div>
              <div>${escapeHtml(m.text)}</div>
            </div>
          `;
        }
        return `
          <article class="msg-assistant">
            <div class="msg-prose">${renderMarkdown(m.text)}</div>
            <div class="msg-footer">
              <span class="msg-telemetry">${escapeHtml(m.meta || 'gemini-3.8-flash')}</span>
              <div style="display:flex;gap:7px;flex-wrap:wrap;">
                <button type="button" class="btn-small" data-copy-md="${idx}">Copiar Markdown</button>
                <button type="button" class="btn-small" data-destilada-md="${idx}" style="border-color:rgba(192,132,252,0.5);color:#e9d5ff;" title="Guardar en R2 notas-investigacion/ e indexar en Turso semillas_tgp como nota_propia">💎 Guardar Nota Destilada (.md)</button>
                <button type="button" class="btn-small" data-obsidian-md="${idx}" style="border-color:var(--border-strong);color:#f5e2ba;">📥 Obsidian (.md + R2)</button>
                <button type="button" class="btn-small" data-atelier-md="${idx}" style="border-color:rgba(127,166,147,0.45);color:#b4decb;">📖 Enviar a Atelier (#ING)</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    if (loadingText) {
      html += `<article class="msg-assistant" style="opacity:0.78;"><div class="msg-prose"><em>${escapeHtml(loadingText)}</em></div></article>`;
    }

    stream.innerHTML = html;
    stream.scrollTop = stream.scrollHeight;

    stream.querySelectorAll('.cite-ref').forEach((ref) => {
      ref.addEventListener('click', () => openRawInspectorByNum(Number(ref.dataset.fnum)));
    });

    stream.querySelectorAll('[data-copy-md]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const msg = msgs[Number(btn.dataset.copyMd)];
        if (!msg) return;
        await navigator.clipboard.writeText(msg.text);
        const old = btn.textContent;
        btn.textContent = '¡Copiado!';
        setTimeout(() => { btn.textContent = old; }, 1500);
      });
    });

    stream.querySelectorAll('[data-destilada-md]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.destiladaMd);
        const msg = msgs[idx];
        const prevUser = msgs.slice(0, idx).reverse().find((x) => x.role === 'user');
        if (!msg) return;
        const old = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ Guardando en R2 + Turso...';
        try {
          const activeDisc = el('f-disciplina')?.value || '';
          const res = await fetch('/api/guardar-nota-destilada', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              titulo: prevUser ? prevUser.text.slice(0, 120) : ses?.title || 'Nota Destilada TGP',
              contenido_md: msg.text,
              rubros: activeDisc ? [activeDisc] : [],
              ejes_tgp: [msg.modo || modoSalida],
              fuentes: currentSources,
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
          btn.textContent = `✓ Destilada (${data.folio})`;
        } catch (err) {
          btn.textContent = `❌ ${err.message || 'Error'}`;
        }
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = old;
        }, 2800);
      });
    });

    stream.querySelectorAll('[data-obsidian-md]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.obsidianMd);
        const msg = msgs[idx];
        const prevUser = msgs.slice(0, idx).reverse().find((x) => x.role === 'user');
        if (!msg) return;
        const old = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ Descargando + R2...';
        const res = await exportMarkdownToObsidianAndR2({
          titulo: prevUser ? prevUser.text.slice(0, 95) : ses?.title || 'Informe TGP Scriptorium',
          bodyMd: msg.text,
          mode: msg.modo || modoSalida,
          sourceType: 'informe_rag',
          sources: currentSources,
        });
        btn.textContent = res.ok ? '✓ .md descargado + R2' : '✓ .md descargado';
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = old;
        }, 2200);
      });
    });

    stream.querySelectorAll('[data-atelier-md]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.atelierMd);
        const msg = msgs[idx];
        const prevUser = msgs.slice(0, idx).reverse().find((x) => x.role === 'user');
        if (!msg) return;
        openAtelierModal(msg, prevUser ? prevUser.text : ses?.title || 'Informe TGP');
      });
    });
  }

  function renderSourcesPanel() {
    const panel = el('sources-panel');
    const count = currentSources.length;
    const eCnt = currentSources.filter((s) => s.capa_epistemica !== 'recepcion_heterodoxa').length;
    const rCnt = currentSources.filter((s) => s.capa_epistemica === 'recepcion_heterodoxa').length;
    el('sources-count-badge').textContent = count > 0 ? `${eCnt} erud · ${rCnt} recep` : '0 pasajes';
    el('mob-sources-tab').textContent = `📚 Fuentes (${count})`;

    if (count === 0) {
      panel.innerHTML = `
        <div style="text-align:center;padding:32px 14px;color:var(--text-muted);font-size:12px;line-height:1.6;">
          Los fragmentos literales clasificados por estrato aparecerán acá. Tocá cualquier tarjeta o <code>[FUENTE X]</code> para ver su texto crudo completo arriba.
        </div>
      `;
      return;
    }

    panel.innerHTML = currentSources
      .map((item, idx) => {
        const fnum = item.fuente_num || idx + 1;
        const capa = item.capa_epistemica || 'academica_secundaria';
        const pages =
          item.pagina_inicio === item.pagina_fin
            ? `pág. ${item.pagina_inicio}`
            : `págs. ${item.pagina_inicio}–${item.pagina_fin}`;
        return `
          <article class="source-card" id="fuente-card-${fnum}" data-sidx="${idx}">
            <div class="source-top">
              <span class="fuente-num">FUENTE ${fnum}</span>
              <span class="estrato-badge estrato-${capa}">${escapeHtml(ESTRATO_LABELS[capa] || capa)}</span>
            </div>
            <div class="source-title">${escapeHtml(item.titulo_canonico || item.archivo_origen)}</div>
            <div class="source-author">${escapeHtml(item.autor || 'Autor no especificado')} · ${escapeHtml(item.anio_publicacion || 's/f')}</div>
            <div class="source-excerpt">${item.extracto || ''}</div>
            <div class="source-actions">
              <span class="page-chip">${pages}</span>
              <div style="display:flex;gap:5px;">
                <button type="button" class="btn-small" data-raw-fnum="${fnum}">Ver crudo</button>
                <button type="button" class="btn-small" data-copy-sidx="${idx}">Copiar cita</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    wireSourceCardEvents(panel);
  }

  function wireSourceCardEvents(container) {
    container.querySelectorAll('[data-raw-fnum]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openRawInspectorByNum(Number(btn.dataset.rawFnum));
      });
    });
    container.querySelectorAll('[data-copy-sidx]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const item = currentSources[Number(btn.dataset.copySidx)];
        if (!item) return;
        await navigator.clipboard.writeText(formatCitation(item));
        const old = btn.textContent;
        btn.textContent = '¡Copiada!';
        setTimeout(() => { btn.textContent = old; }, 1500);
      });
    });
    container.querySelectorAll('.source-card').forEach((card) => {
      card.addEventListener('click', () => {
        const item = currentSources[Number(card.dataset.sidx)];
        if (!item) return;
        openRawInspectorByNum(item.fuente_num || Number(card.dataset.sidx) + 1);
      });
    });
  }

  function renderSeedsPanel() {
    const tray = el('seeds-tray');
    const list = el('seeds-list');
    if (!currentSeeds || currentSeeds.length === 0) {
      tray.style.display = 'none';
      list.innerHTML = '';
      return;
    }
    tray.style.display = 'block';
    list.innerHTML = currentSeeds
      .map((s, idx) => {
        const isCgp = s.source === 'chatgpt';
        const ym = `${s.anio || 's/f'}-${String(s.mes || '01').padStart(2, '0')}`;
        const tipoCap = s.origen_tipo === 'rescatada' ? 'Rescatada' : 'Pura';
        const label = s.etiqueta_visual || `${isCgp ? 'CHATGPT' : 'GEMINI'} · ${ym} · ${tipoCap}`;
        return `
          <div class="seed-card" data-seed-idx="${idx}">
            <div class="seed-origin-row">
              <span class="${isCgp ? 'seed-badge-chatgpt' : 'seed-badge-gemini'}">${escapeHtml(label)}</span>
              <span class="seed-folio">${escapeHtml(s.folio || '')}</span>
            </div>
            <div class="seed-title">${escapeHtml(s.titulo || 'Semilla TGP')}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:6px;">
              <span style="font-size:10px;color:var(--text-muted);">${s.categoria_previa ? escapeHtml('Prev: ' + s.categoria_previa) : escapeHtml(s.fecha_original || '')}</span>
              <button type="button" class="btn-small" data-seed-atelier="${idx}" style="font-size:9.5px;border-color:rgba(127,166,147,0.4);color:#b4decb;">📖 Atelier (#ING)</button>
            </div>
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-seed-atelier]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const s = currentSeeds[Number(btn.dataset.seedAtelier)];
        if (!s) return;
        const srcUpper = s.source === 'chatgpt' ? 'CHATGPT' : 'GEMINI';
        const banner =
          `> **[SEMILLA IA PREVIA — NO CITAR COMO FUENTE PRIMARIA]**\n` +
          `> **Origen:** \`${srcUpper}\` | **Fecha original:** \`${s.fecha_original || s.anio + '-' + s.mes}\` | **Folio:** \`${s.folio}\` | **Tipo:** \`${s.origen_tipo || 'pura'}\`${s.categoria_previa ? ` (de \`${s.categoria_previa}\`)` : ''}\n\n`;
        openAtelierModal(
          { text: banner + (s.ficha_md || ''), modo: 'semilla_previa' },
          `[SEMILLA ${srcUpper} · ${s.fecha_original || s.anio}] ${s.titulo || s.folio}`
        );
        if (pendingAtelierPayload) pendingAtelierPayload.fuentes = [];
      });
    });

    list.querySelectorAll('.seed-card').forEach((card) => {
      card.addEventListener('click', () => {
        const s = currentSeeds[Number(card.dataset.seedIdx)];
        if (!s) return;
        el('rm-meta').textContent = `BORRADOR PREVIO (${s.etiqueta_visual || s.source}) · ${s.folio} · NO CITABLE COMO EVIDENCIA`;
        el('rm-title').textContent = s.titulo || s.folio;
        el('rm-author').textContent = `Origen: ${s.origen_tipo || 'pura'}${s.categoria_previa ? ' (' + s.categoria_previa + ')' : ''} · Fecha sesión: ${s.fecha_original || ''} · Modelo: ${s.modelo_curacion || 'gemini-3.1-pro-preview'}`;
        el('rm-text').textContent = s.ficha_md || '';
        el('rm-biblio').innerHTML = `<strong>Ejes TGP:</strong> ${escapeHtml(s.ejes_tgp || '—')}`;
        el('rm-nav').style.display = 'none';
        el('read-modal').classList.add('open');
      });
    });
  }

  async function openContextModal(bookHash, idx) {
    activeBookHash = bookHash;
    activeIdx = idx;
    el('rm-nav').style.display = 'flex';
    el('read-modal').classList.add('open');
    el('rm-text').textContent = 'Cargando pasaje ±1 desde Turso...';
    el('rm-biblio').innerHTML = '';
    try {
      const res = await fetch(`/api/context?book_hash=${encodeURIComponent(bookHash)}&idx=${idx}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const book = data.book || {};
      const cur = data.current || {};
      activeCitation = formatCitation({ ...book, ...cur });
      const pages = cur.pagina_inicio === cur.pagina_fin ? `Pág. ${cur.pagina_inicio}` : `Págs. ${cur.pagina_inicio}–${cur.pagina_fin}`;
      el('rm-meta').textContent = `${pages} · Fragmento #${cur.indice_fragmento} · Estrato: ${book.capa_epistemica || 'academica_secundaria'}`;
      el('rm-title').textContent = book.titulo_canonico || book.archivo_origen || 'Obra';
      el('rm-author').textContent = `${book.autor || 'Autor no especificado'} · ${book.anio_publicacion || 's/f'} · ${book.editorial || ''}`;
      el('rm-text').textContent = cur.texto || '';
      el('rm-biblio').innerHTML = `<div><strong>Disciplina:</strong> ${escapeHtml(book.disciplina_escuela || '—')} · <strong>Época:</strong> ${escapeHtml(book.epoca_estudiada || '—')}</div>`;
      el('rm-prev').disabled = !data.has_prev;
      el('rm-next').disabled = !data.has_next;
    } catch (err) {
      el('rm-text').textContent = `Error: ${err.message}`;
    }
  }

  async function handleSubmit(ev) {
    if (ev) ev.preventDefault();
    const input = el('composer-input');
    const q = input.value.trim();
    if (!q) return;

    const filters = {
      disciplina: el('f-disciplina').value,
      epoca: el('f-epoca').value,
      idioma: el('f-idioma').value,
      autor: el('f-autor').value,
      ola: el('f-ola').value,
    };
    el('composer-submit').disabled = true;

    if (appMode === 'search') {
      renderStream('Buscando pasajes literales en FTS5 ($0 IA)...');
      try {
        const params = new URLSearchParams({ q, limit: '20', lente: lenteEpistemico });
        Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
        const res = await fetch(`/api/search?${params.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        currentSources = data.results || [];
        currentSeeds = [];
        renderStream();
        renderSourcesPanel();
        renderSeedsPanel();
      } catch (err) {
        renderStream(`Error: ${err.message}`);
      } finally {
        el('composer-submit').disabled = false;
      }
      return;
    }

    let ses = getActiveSession();
    if (!ses) { createNewSession(false); ses = getActiveSession(); }
    const priorHistory = (ses.messages || []).map((m) => ({ role: m.role, text: m.text }));
    if ((ses.messages || []).length === 0) ses.title = q.slice(0, 56);
    ses.modoSalida = modoSalida;
    ses.lenteEpistemico = lenteEpistemico;
    ses.messages.push({ role: 'user', text: q, modo: modoSalida, lente: lenteEpistemico });
    input.value = '';
    saveSessions();

    const cruzarPanlingua = el('chk-panlingua').checked;
    renderStream(
      lenteEpistemico === 'erudito_estricto'
        ? 'Recuperando Top 10 erudito y redactando con gemini-3.8-flash...'
        : 'Recuperando cuotas en paralelo (Top 6 erudito + Top 4 recepción) y redactando con gemini-3.8-flash...'
    );

    try {
      const pinned = (currentSources || []).map((s) => s.chunk_id).filter(Boolean).slice(0, 10);
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          history: priorHistory,
          lente_epistemico: lenteEpistemico,
          cruzar_panlingua: cruzarPanlingua,
          ...filters,
          modo_salida: modoSalida,
          pinned_chunk_ids: pinned,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);

      currentSources = data.fuentes || [];
      currentSeeds = data.sugerencias_tgp || [];
      const cuotasTxt = data.cuotas
        ? `${data.cuotas.erudito_count} erud + ${data.cuotas.recepcion_count} recep`
        : `${currentSources.length} fuentes`;
      const panTxt = cruzarPanlingua
        ? ` · D1 ${(data.apoyo_etimologico || []).length} lemas (${data.panlingua_rows_read || 0} rows)`
        : '';
      const meta = `Turno ${data.turn || 1} · ${cuotasTxt}${panTxt} · ${data.model} · ${(data.ms / 1000).toFixed(1)}s`;

      ses.messages.push({ role: 'model', text: data.respuesta, modo: modoSalida, meta });
      ses.sources = currentSources;
      ses.seeds = currentSeeds;
      saveSessions();

      renderStream();
      renderSourcesPanel();
      renderSeedsPanel();
    } catch (err) {
      ses.messages.push({ role: 'model', text: `**Error:** ${err.message}`, meta: 'Error' });
      renderStream();
    } finally {
      el('composer-submit').disabled = false;
    }
  }

  function setLente(lente) {
    lenteEpistemico = lente;
    el('btn-lente-unificado').classList.toggle('active', lente === 'unificado_recepcion');
    el('btn-lente-erudito').classList.toggle('active', lente === 'erudito_estricto');
    updateEnginePill();
  }

  function setAppMode(mode) {
    appMode = mode;
    el('tab-mode-chat').classList.toggle('active', mode === 'chat');
    el('tab-mode-search').classList.toggle('active', mode === 'search');
    el('modo-bar').style.display = mode === 'chat' ? 'flex' : 'none';
    el('composer-submit').textContent = mode === 'chat' ? '✦ Consultar' : '⌕ Buscar ($0)';
    updateEnginePill();
    renderStream();
  }

  function updateEnginePill() {
    el('engine-pill').textContent =
      appMode === 'search'
        ? 'FTS5 Literal ($0 IA)'
        : (lenteEpistemico === 'erudito_estricto' ? 'Erudito Top 10' : 'Unificado 6+4') + ' · gemini-3.8-flash';
  }

  function setModoSalida(modo) {
    modoSalida = modo;
    document.querySelectorAll('.modo-pill').forEach((b) => b.classList.toggle('active', b.dataset.modo === modo));
  }

  function switchMobileCol(colId) {
    ['col-left', 'col-center', 'col-right'].forEach((id) => el(id).classList.toggle('mob-active', id === colId));
    document.querySelectorAll('.mob-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.mobcol === colId));
  }

  async function loadHealthAndFilters() {
    try {
      const [hRes, fRes] = await Promise.all([fetch('/api/health'), fetch('/api/filters')]);
      if (hRes.ok) {
        const h = await hRes.json();
        el('corpus-stats').textContent = `${Number(h.total_libros).toLocaleString('es-AR')} libros · ${Number(h.total_fragmentos).toLocaleString('es-AR')} frags`;
      }
      if (fRes.ok) {
        const f = await fRes.json();
        const fill = (id, arr) => {
          const sel = el(id);
          (arr || []).forEach((v) => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.textContent = v;
            sel.appendChild(opt);
          });
        };
        fill('f-disciplina', f.disciplina_escuela);
        fill('f-epoca', f.epoca_estudiada);
        fill('f-idioma', f.idioma);
        fill('f-autor', f.autor);
      }
    } catch {}
  }

  el('tab-mode-chat').addEventListener('click', () => setAppMode('chat'));
  el('tab-mode-search').addEventListener('click', () => setAppMode('search'));
  el('btn-lente-unificado').addEventListener('click', () => setLente('unificado_recepcion'));
  el('btn-lente-erudito').addEventListener('click', () => setLente('erudito_estricto'));
  el('btn-new-session').addEventListener('click', () => createNewSession(true));
  document.querySelectorAll('.modo-pill').forEach((b) => b.addEventListener('click', () => setModoSalida(b.dataset.modo)));
  document.querySelectorAll('.mob-tab-btn').forEach((b) => b.addEventListener('click', () => switchMobileCol(b.dataset.mobcol)));

  el('composer-form').addEventListener('submit', handleSubmit);
  el('composer-input').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); handleSubmit(); }
  });

  el('rm-close').addEventListener('click', () => el('read-modal').classList.remove('open'));
  el('read-modal').addEventListener('click', (ev) => { if (ev.target === el('read-modal')) el('read-modal').classList.remove('open'); });
  el('rm-prev').addEventListener('click', () => openContextModal(activeBookHash, Math.max(0, activeIdx - 1)));
  el('rm-next').addEventListener('click', () => openContextModal(activeBookHash, activeIdx + 1));
  el('rm-copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText(activeCitation);
    el('rm-copy').textContent = '¡Copiada!';
    setTimeout(() => { el('rm-copy').textContent = 'Copiar cita'; }, 1500);
  });

  // ── Cable 1: Modal Enviar a Atelier (#ING) ──
  async function openAtelierModal(msg, questionText) {
    pendingAtelierPayload = {
      pulpa_markdown: msg.text,
      question: questionText,
      modo_salida: msg.modo || modoSalida,
      lente_epistemico: lenteEpistemico,
      fuentes: currentSources || [],
    };
    el('at-stage-title').value = questionText.slice(0, 120);
    el('at-new-title').value = '';
    el('at-feedback').style.display = 'none';
    el('at-submit').disabled = false;
    el('at-submit').textContent = '📖 Guardar como #ING en D1 + R2';
    el('atelier-modal').classList.add('open');

    const sel = el('at-thesis-select');
    sel.innerHTML = `<option value="__new__">+ Crear nuevo borrador / tesina...</option>`;
    try {
      const res = await fetch('/api/atelier/tesinas');
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.tesinas)) {
        data.tesinas.forEach((t) => {
          const opt = document.createElement('option');
          opt.value = t.thesis_id;
          opt.textContent = `📁 ${t.title}`;
          sel.insertBefore(opt, sel.lastElementChild);
        });
        if (data.tesinas.length > 0) sel.value = data.tesinas[0].thesis_id;
      }
    } catch {}
    el('at-new-box').style.display = sel.value === '__new__' ? 'block' : 'none';
  }

  el('at-thesis-select').addEventListener('change', () => {
    el('at-new-box').style.display = el('at-thesis-select').value === '__new__' ? 'block' : 'none';
  });
  el('at-close').addEventListener('click', () => el('atelier-modal').classList.remove('open'));
  el('at-cancel').addEventListener('click', () => el('atelier-modal').classList.remove('open'));
  el('atelier-modal').addEventListener('click', (ev) => {
    if (ev.target === el('atelier-modal')) el('atelier-modal').classList.remove('open');
  });

  el('atelier-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!pendingAtelierPayload) return;
    const selVal = el('at-thesis-select').value;
    const newTitle = el('at-new-title').value.trim();
    if (selVal === '__new__' && !newTitle) {
      el('at-feedback').style.display = 'block';
      el('at-feedback').style.color = '#fca5a5';
      el('at-feedback').textContent = 'Escribí un título para el nuevo borrador.';
      return;
    }
    el('at-submit').disabled = true;
    el('at-submit').textContent = 'Guardando en D1 + R2...';
    el('at-feedback').style.display = 'none';
    try {
      const res = await fetch('/api/atelier/enviar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...pendingAtelierPayload,
          thesis_id: selVal === '__new__' ? '' : selVal,
          new_thesis_title: selVal === '__new__' ? newTitle : '',
          stage_title: el('at-stage-title').value.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      el('at-feedback').style.display = 'block';
      el('at-feedback').style.color = '#86efac';
      el('at-feedback').innerHTML = `✓ Guardado como <strong>#${escapeHtml(data.ing_code)}</strong> en D1 + R2 (${escapeHtml(data.r2_key)}). <button type="button" id="at-jump-native" class="btn-small" style="margin-left:6px;color:#f5e2ba;border-color:var(--border-strong);">Abrir en Atelier (#ING) →</button>`;
      el('at-submit').textContent = `✓ ${data.ing_code} listo`;
      document.getElementById('at-jump-native')?.addEventListener('click', () => {
        el('atelier-modal').classList.remove('open');
        switchMainView('atelier', data.thesis_id);
      });
    } catch (err) {
      el('at-feedback').style.display = 'block';
      el('at-feedback').style.color = '#fca5a5';
      el('at-feedback').textContent = `Error: ${err.message}`;
      el('at-submit').disabled = false;
      el('at-submit').textContent = '📖 Guardar como #ING en D1 + R2';
    }
  });

  loadSessions();
  loadHealthAndFilters();

  // Soportar ?q=... desde wikilinks de Obsidian
  const urlQ = new URLSearchParams(window.location.search).get('q');
  if (urlQ) {
    el('composer-input').value = urlQ;
  }
})();
