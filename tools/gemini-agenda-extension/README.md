# Extensión Local Chrome MV3 — Agenda TGP

Captura conversaciones limpias de `https://gemini.google.com/*` y las deposita en `agenda-inbox/` dentro del bucket R2 privado `tgp-agenda-private`.

## Instalación en 3 pasos (Modo Desarrollador)
1. Abrí `chrome://extensions/` en Chrome y activá **Modo de desarrollador** (arriba a la derecha).
2. Tocá **Cargar descomprimida** y seleccioná esta carpeta: `tools/gemini-agenda-extension`.
3. Fijá la extensión, abrí su popup → **Configuración** y pegá tu `X-Agenda-Token` (debe coincidir con el secreto `AGENDA_INGEST_TOKEN` en Cloudflare).

## Regla de Cloudflare Zero Trust Access (Bypass / Service Token)
- La pantalla `/agenda` y los endpoints de lectura/edición quedan protegidos detrás de Cloudflare Zero Trust Access.
- Para que la extensión y el cron nocturno no queden frenados por una redirección de login en `POST /api/agenda/ingest` y `POST /api/agenda/sweep`, configurá una de estas dos opciones en Cloudflare Zero Trust:
  - **Opción A (Bypass):** política **Bypass** únicamente para `/api/agenda/ingest` y `/api/agenda/sweep` (ambos exigen obligatoriamente la cabecera secreta `X-Agenda-Token`).
  - **Opción B (Service Token):** política **Service Auth** con un Service Token y cargar `CF-Access-Client-Id` / `CF-Access-Client-Secret` en la extensión y en `workers/tgp-agenda-cron`.
