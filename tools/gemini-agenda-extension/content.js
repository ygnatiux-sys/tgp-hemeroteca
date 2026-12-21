/**
 * tools/gemini-agenda-extension/content.js
 * Extracción resiliente de conversaciones en https://gemini.google.com/*
 * Prioriza selectores semánticos/atributos estables (sin clases CSS ofuscadas)
 * con respaldo sobre el contenedor principal (<main>).
 */

(() => {
  const INACTIVITY_MS = 2 * 60 * 1000; // 2 minutos de inactividad
  let inactivityTimer = null;
  let lastSentHash = null;

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  function extractChatId() {
    const match = location.pathname.match(/\/app\/([a-zA-Z0-9_-]+)/);
    if (match && match[1]) return match[1];
    return `gemini_${simpleHash(location.href)}`;
  }

  function extractTitle() {
    const cleanDocTitle = (document.title || '')
      .replace(/^Google\s+Gemini\s*[-–|·]?\s*/i, '')
      .replace(/\s*[-–|·]\s*Google\s+Gemini$/i, '')
      .trim();
    if (cleanDocTitle && cleanDocTitle.toLowerCase() !== 'gemini') {
      return cleanDocTitle;
    }
    const heading = document.querySelector('h1, [role="heading"][aria-level="1"]');
    if (heading && heading.textContent?.trim()) {
      return heading.textContent.trim().slice(0, 120);
    }
    return `Chat Gemini ${extractChatId()}`;
  }

  function cleanText(el) {
    return (el?.innerText || el?.textContent || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * Extrae turnos priorizando elementos semánticos y atributos estables:
   *  1) Custom elements estables de Gemini (`user-query`, `model-response`)
   *  2) Atributos de autor (`[data-message-author-role]`, `[data-turn-role]`)
   *  3) Bloques semánticos (`[role="article"]`, `message-content`)
   *  4) Respaldo final sobre `<main>` completo si Google cambia el DOM
   */
  function extractMessages() {
    const turns = [];

    // Estrategia 1: Custom elements semánticos de Gemini App
    const semanticNodes = document.querySelectorAll('user-query, model-response');
    if (semanticNodes.length > 0) {
      semanticNodes.forEach((node) => {
        const tag = node.tagName.toLowerCase();
        const role = tag === 'user-query' ? 'user' : 'model';
        const contentNode =
          node.querySelector('message-content, [role="document"], .query-text') || node;
        const text = cleanText(contentNode);
        if (text) turns.push({ role, text });
      });
      if (turns.length > 0) return turns;
    }

    // Estrategia 2: Atributos explícitos de rol
    const roleNodes = document.querySelectorAll('[data-message-author-role], [data-turn-role]');
    if (roleNodes.length > 0) {
      roleNodes.forEach((node) => {
        const rawRole = (
          node.getAttribute('data-message-author-role') ||
          node.getAttribute('data-turn-role') ||
          ''
        ).toLowerCase();
        const role = rawRole.includes('user') || rawRole.includes('human') ? 'user' : 'model';
        const text = cleanText(node);
        if (text) turns.push({ role, text });
      });
      if (turns.length > 0) return turns;
    }

    // Estrategia 3: Artículos o bloques `message-content` dentro de <main>
    const main = document.querySelector('main') || document.body;
    const articleNodes = main.querySelectorAll('article, [role="article"], message-content');
    if (articleNodes.length > 0) {
      articleNodes.forEach((node, idx) => {
        const text = cleanText(node);
        if (text) turns.push({ role: idx % 2 === 0 ? 'user' : 'model', text });
      });
      if (turns.length > 0) return turns;
    }

    // Estrategia 4 (Respaldo total): texto plano del contenedor <main>
    const mainText = cleanText(main);
    if (mainText.length > 40) {
      turns.push({ role: 'user', text: mainText });
    }
    return turns;
  }

  function buildPayload() {
    const messages = extractMessages();
    if (!messages.length) return null;
    const chatId = extractChatId();
    const titleRaw = extractTitle();
    const joined = messages.map((m) => `${m.role}:${m.text}`).join('\n');
    const contentHash = simpleHash(joined);

    return {
      chat_id: chatId,
      gemini_url: location.href,
      title_raw: titleRaw,
      chat_date: new Date().toISOString().slice(0, 10),
      content_hash: contentHash,
      messages,
    };
  }

  function sendToAgenda({ force = false, reason = 'auto' } = {}) {
    return new Promise((resolve) => {
      const payload = buildPayload();
      if (!payload) {
        resolve({ ok: false, skipped: true, reason: 'Sin mensajes detectados en este chat.' });
        return;
      }
      if (!force && payload.content_hash === lastSentHash) {
        resolve({ ok: true, skipped: true, reason: 'Sin cambios desde el último envío.' });
        return;
      }

      chrome.runtime.sendMessage({ type: 'AGENDA_INGEST', payload, reason }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        if (response?.ok) {
          lastSentHash = payload.content_hash;
        }
        resolve(response || { ok: false, error: 'Sin respuesta del service worker' });
      });
    });
  }

  function resetInactivityTimer() {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    inactivityTimer = setTimeout(() => {
      sendToAgenda({ force: false, reason: 'inactivity_2m' });
    }, INACTIVITY_MS);
  }

  // Observar cambios en el DOM de la conversación para reiniciar el reloj de 2 minutos
  const observer = new MutationObserver(() => resetInactivityTimer());
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // Envío silencioso al ocultar o cerrar pestaña si hubo cambios
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      sendToAgenda({ force: false, reason: 'visibility_hidden' });
    }
  });
  window.addEventListener('pagehide', () => {
    sendToAgenda({ force: false, reason: 'pagehide' });
  });

  // Escuchar botón manual 1-clic desde popup.js
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'SAVE_NOW') {
      sendToAgenda({ force: true, reason: 'manual_click' }).then(sendResponse);
      return true;
    }
  });

  resetInactivityTimer();
})();
