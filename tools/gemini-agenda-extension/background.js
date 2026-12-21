/**
 * tools/gemini-agenda-extension/background.js
 * Service Worker MV3: envía el paquete crudo a POST /api/agenda/ingest
 * con X-Agenda-Token (y opcionalmente headers de Cloudflare Access Service Token).
 */

const DEFAULT_ENDPOINT = 'https://thegreatpuzzleproject.com/api/agenda/ingest';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'AGENDA_INGEST') return;

  (async () => {
    try {
      const cfg = await chrome.storage.sync.get([
        'agendaEndpoint',
        'agendaToken',
        'cfAccessClientId',
        'cfAccessClientSecret',
      ]);

      const endpoint = (cfg.agendaEndpoint || DEFAULT_ENDPOINT).trim();
      const token = (cfg.agendaToken || '').trim();
      if (!token) {
        sendResponse({ ok: false, error: 'Configurá X-Agenda-Token en el popup de la extensión.' });
        return;
      }

      const headers = {
        'Content-Type': 'application/json',
        'X-Agenda-Token': token,
      };
      if (cfg.cfAccessClientId && cfg.cfAccessClientSecret) {
        headers['CF-Access-Client-Id'] = cfg.cfAccessClientId.trim();
        headers['CF-Access-Client-Secret'] = cfg.cfAccessClientSecret.trim();
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(msg.payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        sendResponse({
          ok: false,
          status: res.status,
          error: data.error || `HTTP ${res.status}`,
        });
        return;
      }

      sendResponse({ ok: true, key: data.key, turn_count: data.turn_count });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Error de red' });
    }
  })();

  return true;
});
