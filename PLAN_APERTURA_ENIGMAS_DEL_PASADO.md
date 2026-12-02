# PLAN MAESTRO — TGP VOICE & AUDIO HUB + ENIGMAS DEL PASADO

**Arquitectura definitiva (Plan Gratuito Cloudflare):** Worker independiente `tgp-voice-hub` (TypeScript + Hono + D1 + R2), sin tocar la web principal de Astro (`thegreatpuzzleproject.com`).  
**Almacenamiento (R2):** `storage.thegreatpuzzleproject.com/enigmas-rss/`  
**Bases D1:** `tgp-enigmas-db` (`832b19b1-7b0d-46aa-8d5c-68445aa1b82b`) + `tgp-panlingua` (`a4c11340-cec3-4273-b6d0-5691a100f09a`)  
**Autor E-E-A-T:** Xavier Benítez — Profesor de historia y pensador crítico | The Great Puzzle Project  
**Episodio piloto (Mes 1, Cap. 1):** Newgrange y el solsticio de invierno (1 dic 2026)

---

## FASE 1 — PREPARACIÓN DE ASSETS Y AUDIO (COMPLETADA)
- [ ] **1.1** Activar "Crawler Hints" en Cloudflare para `thegreatpuzzleproject.com` (Dashboard Cloudflare → Caching → Configuration → Crawler Hints).
- [x] **1.2** Portadas 1400x1400 JPG generadas y verificadas: `001-newgrange.jpg` y `portada-enigmas.jpg`.
- [x] **1.3** Audio piloto `001-newgrange.mp3` generado con Google Cloud TTS (`es-ES-Studio-F`, 0.96x, tono -1.0, voseo rioplatense).
- [x] **1.4** Los 3 archivos subidos a Cloudflare R2 (`tgp-storage/enigmas-rss/`) y respondiendo HTTP 200.

---

## FASE 2 — CONSTRUCCIÓN DE `tgp-voice-hub` (SUBDOMINIOS + D1)
- [x] **2.1** Verificar DNS sin conflictos para `audio.`, `enigmas.`, `lexicon.` y `atlas.` (`NO_RECORD`).
- [x] **2.2** Crear base D1 `tgp-enigmas-db` (`832b19b1-7b0d-46aa-8d5c-68445aa1b82b`) y cargar `tgp-voice-hub/schema.sql` con la ficha piloto `#1` (`que-es-newgrange`, `796992` bytes).
- [x] **2.3** Inicializar proyecto independiente `./tgp-voice-hub/` (TypeScript + Hono + `wrangler.toml` con `audio.`, `enigmas.`, `lexicon.` y `atlas.` comentado + `AGENT_RULES.md`).
- [x] **2.4** **Confirmación explícita y deploy:** `npx wrangler deploy` ejecutado (`Version ID: 72176297-9ac9-4bb9-b002-f97a92e44b08`, 23.40 KiB gzip, 6 ms startup).
- [x] **2.5** Verificación en vivo tras el deploy (todos HTTP 200 OK):
  - `https://audio.thegreatpuzzleproject.com/enigmas/rss.xml` (4556 bytes, PSP-1 + `podcast:transcript`, correo `contacto@thegreatpuzzleproject.com`).
  - `https://audio.thegreatpuzzleproject.com/enigmas/alexa.xml` (1773 bytes, Flash Briefing).
  - `https://enigmas.thegreatpuzzleproject.com/que-es-newgrange` (13070 bytes, H1, Speakable, DefinedTerm, Web Speech API, `/sitemap.xml` y `/robots.txt`).
  - `https://lexicon.thegreatpuzzleproject.com` (consultas paginadas a `tgp-panlingua`).
- [x] **2.6** Expansión Workers + R2 (`The Green Puzzle` y `Ethnos`):
  - `https://green.thegreatpuzzleproject.com` y `https://thegreenpuzzleproject.ygnatiux.workers.dev` (paleta selva tropical Nat Geo 90s/2000s + foto HD Aguará Guazú).
  - `https://ethnos.thegreatpuzzleproject.com` (paleta terracota/oro/obsidiana + portada HD textiles andinos).
  - `https://audio.thegreatpuzzleproject.com/green-puzzle/rss.xml` y `/alexa.xml` + `https://audio.thegreatpuzzleproject.com/ethnos/rss.xml` y `/alexa.xml`.
  - Carpetas pobladas en R2 `tgp-storage` (cero carpetas vacías): `green-puzzle/` y `ethnos/`.

---

## FASE 3 — APERTURA ÚNICA DE LAS 5 PLATAFORMAS (CON URL DEFINITIVA DE `audio.`)
> **URL única definitiva de RSS para todas las plataformas:** `https://audio.thegreatpuzzleproject.com/enigmas/rss.xml`  
> **URL Flash Briefing Alexa:** `https://audio.thegreatpuzzleproject.com/enigmas/alexa.xml`

- [ ] **3.1 YouTube Studio (`@thegreatpuzzleproject`) — CREAR y CONECTAR:**
  1. Entrar a YouTube Studio → **Contenido → Podcasts → Nuevo podcast**.
  2. Crear el podcast **"Enigmas del Pasado — Temporada 1: Cielos, Solsticios y Calendarios"** (portada `portada-enigmas.jpg`).
  3. Elegir **"Enviar un feed RSS"** → pegar `https://audio.thegreatpuzzleproject.com/enigmas/rss.xml` y verificar el código por correo.
- [ ] **3.2 Spotify for Creators — CREAR PROGRAMA NUEVO:**
  1. En Spotify for Creators, clic arriba a la izquierda en el nombre del programa actual → **"Añadir un programa"** (sin tocar tu programa histórico de 333 reproducciones).
  2. Elegir **"Ya tengo un feed RSS"** → pegar `https://audio.thegreatpuzzleproject.com/enigmas/rss.xml` y confirmar.
- [ ] **3.3 Apple Podcasts Connect (habilita a Siri):**
  1. Nuevo programa → **"Añadir con canal RSS"** → pegar `https://audio.thegreatpuzzleproject.com/enigmas/rss.xml`.
  2. Confirmar transparencia de voz (Regla 1.11 en `AGENT_RULES.md`).
- [ ] **3.4 Alexa Developer Console:**
  1. Crear Skill tipo **Flash Briefing** llamada **"Enigmas del Pasado"**.
  2. Apuntar el feed a `https://audio.thegreatpuzzleproject.com/enigmas/alexa.xml` (o `/enigmas/alexa.json`).
- [ ] **3.5 Google Search Console:**
  1. Agregar propiedad `enigmas.thegreatpuzzleproject.com`.
  2. Enviar `https://enigmas.thegreatpuzzleproject.com/sitemap.xml` y solicitar indexación de `/que-es-newgrange`.
- [ ] **3.6 (Opcional post-alta) Limpieza de duplicados en la Hemeroteca:**
  - Redirigir (301) `thegreatpuzzleproject.com/rss.xml` y `/que-es-newgrange` hacia `audio.` y `enigmas.` para cero contenido duplicado en Google.

---

## FASE 4 — PILOTO AUTOMÁTICO Y EXPANSIÓN (SEMANA 2+)
- [ ] **4.1** Cargar los otros 3 temas de diciembre (Estrella de Belén, Anticitera, Calendario Maya) cumpliendo `AGENT_RULES.md` (Alexa 130–160 palabras + Podcast 480–650 palabras + limpieza fonética + voseo rioplatense).
- [ ] **4.2** Conectar Cloud Run + Cloud Scheduler nocturno para generar e insertar 1 ficha semanal directo en D1 `tgp-enigmas-db`.
- [ ] **4.3** Activar canales adicionales en `audio.` (`/extranas-latitudes/rss.xml` en español y `/strange-latitudes/rss.xml` en inglés) cuando haya episodios listos.
- [ ] **4.4** Activar `atlas.thegreatpuzzleproject.com` (*Culture & Heritage*) cuando esté listo el primer diorama interactivo.
