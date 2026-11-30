# PLAN DE APERTURA — ENIGMAS DEL PASADO (TGP PROJECT)

**Subdominio:** `glosario.thegreatpuzzleproject.com`  
**Almacenamiento de archivos (R2):** `storage.thegreatpuzzleproject.com/enigmas-rss/`  
**Autor E-E-A-T:** Xavier Benítez — Profesor de historia y pensador crítico  
**Episodio piloto (Mes 1, Cap. 1):** Newgrange y el solsticio de invierno (1 dic 2026)  

---

## FASE 1 — PREPARACIÓN (HOY)
- [ ] **1.1** Activar "Crawler Hints" en Cloudflare para `thegreatpuzzleproject.com`.
- [ ] **1.2** Descargar 1 foto de dominio público de Newgrange (Wikimedia Commons), recortarla a 1400x1400 JPG (`001-newgrange.jpg`) y armar la portada general cuadrada de la serie (`portada-enigmas.jpg`).
- [ ] **1.3** Generar el audio MP3 de 2 minutos (`001-newgrange.mp3`) con el campo `guion_audio_rss` usando Google Cloud TTS (voz Neural2/Chirp) o tu voz clonada.
- [ ] **1.4** Subir los 3 archivos a Cloudflare R2 (carpeta `enigmas-rss`) y comprobar que abran en el navegador.

---

## FASE 2 — PUBLICACIÓN EN ANTIGRAVITY IDE
- [ ] **2.1** Pedir a tus agentes en Antigravity IDE levantar el subdominio `glosario.thegreatpuzzleproject.com` en Cloudflare (Pages/Worker + base D1 gratuita).
- [ ] **2.2** Publicar la página `/que-es-newgrange` con: pregunta H1 ("¿Qué es Newgrange?"), bloque Speakable + DefinedTerm (Schema.org), botón de lectura por voz gratuita del navegador (Web Speech API) y pie de autor E-E-A-T.
- [ ] **2.3** Publicar `/rss.xml` (con el tamaño real en bytes de `001-newgrange.mp3`) y `/sitemap.xml`.
- [ ] **2.4** Validar `/rss.xml` en un validador gratuito de podcasts (Podba.se o Cast Feed Validator) antes de enviar a plataformas.

---

## FASE 3 — APERTURA ÚNICA DE LAS 5 PLATAFORMAS
- [ ] **3.1** YouTube Studio (@thegreatpuzzleproject): Contenido → Podcasts → Nuevo podcast → "Enviar un feed RSS" → pegar `https://glosario.thegreatpuzzleproject.com/rss.xml`. (Crear ahí la colección "Enigmas del Pasado — Temporada 1: Cielos, Solsticios y Calendarios").
- [ ] **3.2** Spotify for Creators: Añadir podcast existente → pegar el mismo `/rss.xml`.
- [ ] **3.3** Apple Podcasts Connect: Nuevo programa → Añadir con canal RSS → pegar el mismo `/rss.xml` (esto habilita a Siri).
- [ ] **3.4** Alexa Developer Console: Crear Skill tipo Flash Briefing llamada "Enigmas del Pasado" → apuntar al mismo `/rss.xml`.
- [ ] **3.5** Google Search Console: Agregar propiedad `glosario.thegreatpuzzleproject.com` y enviar `/sitemap.xml`.

---

## FASE 4 — PILOTO AUTOMÁTICO (SEMANA 2)
- [ ] **4.1** Cargar los otros 3 temas de diciembre en Notion (Estrella de Belén, Anticitera, Calendario Maya).
- [ ] **4.2** Conectar tu Cloud Run + Cloud Scheduler nocturno con el Prompt Maestro para que genere 1 ficha por semana sin intervención manual.
