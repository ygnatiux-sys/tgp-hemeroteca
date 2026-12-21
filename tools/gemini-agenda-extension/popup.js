const DEFAULT_ENDPOINT = 'https://thegreatpuzzleproject.com/api/agenda/ingest';

const btnSave = document.getElementById('btn-save');
const btnSaveCfg = document.getElementById('btn-save-cfg');
const statusEl = document.getElementById('status');
const endpointInput = document.getElementById('endpoint');
const tokenInput = document.getElementById('token');
const cfIdInput = document.getElementById('cf-id');
const cfSecretInput = document.getElementById('cf-secret');

chrome.storage.sync.get(
  ['agendaEndpoint', 'agendaToken', 'cfAccessClientId', 'cfAccessClientSecret'],
  (cfg) => {
    endpointInput.value = cfg.agendaEndpoint || DEFAULT_ENDPOINT;
    tokenInput.value = cfg.agendaToken || '';
    cfIdInput.value = cfg.cfAccessClientId || '';
    cfSecretInput.value = cfg.cfAccessClientSecret || '';
  }
);

btnSaveCfg.addEventListener('click', () => {
  chrome.storage.sync.set(
    {
      agendaEndpoint: endpointInput.value.trim() || DEFAULT_ENDPOINT,
      agendaToken: tokenInput.value.trim(),
      cfAccessClientId: cfIdInput.value.trim(),
      cfAccessClientSecret: cfSecretInput.value.trim(),
    },
    () => {
      statusEl.textContent = 'Configuración guardada.';
    }
  );
});

btnSave.addEventListener('click', async () => {
  btnSave.disabled = true;
  statusEl.textContent = 'Capturando conversación...';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith('https://gemini.google.com/')) {
      statusEl.textContent = 'Abrí una conversación en gemini.google.com primero.';
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: 'SAVE_NOW' }, (res) => {
      if (chrome.runtime.lastError) {
        statusEl.textContent = 'Recargá la pestaña de Gemini e intentá de nuevo.';
        return;
      }
      if (res?.ok) {
        statusEl.textContent = res.skipped
          ? res.reason
          : `Guardado en inbox (${res.turn_count || '?'} turnos).`;
      } else {
        statusEl.textContent = `Error: ${res?.error || res?.reason || 'falló el envío'}`;
      }
    });
  } finally {
    btnSave.disabled = false;
  }
});
