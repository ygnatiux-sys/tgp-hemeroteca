# AGENT_RULES.md — Protocolo Editorial y Técnico de `tgp-voice-hub`

Estas reglas son obligatorias para toda nueva ficha o episodio cargado en `tgp-enigmas-db` (D1) y publicado a través de `audio.thegreatpuzzleproject.com` y `enigmas.thegreatpuzzleproject.com`.

---

## 1. Regla de Doble Formato (Una sola fila en D1)
Cada entrada nueva en `enigmas_fichas` debe incluir los tres niveles de texto sin recortar contenido a mano:
1. **`respuesta_speakable` (45 a 55 palabras):**
   - Párrafo afirmativo directo que responde al H1 (`¿Qué es [Tema]?`).
   - Optimizado para Google Search (`SpeakableSpecification`), Siri y lectura inmediata con Web Speech API.
2. **`brief_alexa` (130 a 160 palabras):**
   - Texto plano limpio (sin HTML ni Markdown) pensado para `/enigmas/alexa.xml` (Alexa Flash Briefing).
   - Alexa requiere ítems frescos en ventana de 7 días (el Worker filtra los últimos 7 días y aplica respaldo seguro del último episodio si no hay entregas dentro de la ventana).
3. **`guion_podcast` (480 a 650 palabras — 3 a 4 minutos de audio):**
   - Guion completo para sintetizar el `.mp3` alojado en Cloudflare R2 (`storage.thegreatpuzzleproject.com/enigmas-rss/`) y servir en `/enigmas/rss.xml` (y su transcripción en `/enigmas/transcript/:slug.txt`).
   - *(Excepción histórica: el episodio piloto #1 `que-es-newgrange` conserva su audio inicial de 1m 40s / `796992` bytes).*

---

## 2. Limpieza Fonética Total (Obligatoria en `respuesta_speakable`, `brief_alexa` y `guion_podcast`)
Para evitar errores de lectura en motores TTS, Siri y Alexa:
- **Cero paréntesis** `( )` ni corchetes `[ ]`.
- **Cero siglas sin desarrollar** (escribir *antes de Cristo*, no *a.C.*; escribir *Organización de las Naciones Unidas* o *Unesco* pronunciable, no acrónimos crudos con puntos).
- **Cero números romanos** (escribir *siglo diecinueve*, nunca *siglo XIX*).
- **Años y cifras en texto natural** cuando mejore la cadencia (ej.: *tres mil doscientos antes de Cristo*).

---

## 3. Protocolo de Voz y Voseo Rioplatense (The Great Puzzle Project)
- **Motor Google Cloud TTS:** `es-ES-Studio-F` (`languageCode: "es-ES"`, `speakingRate: 0.96`, `pitch: -1.0`, `audioEncoding: "MP3"`).
- **Imperativo Rioplatense Obligatorio:** Aunque el motor fonético sea `es-ES-Studio-F`, toda redacción, cierre y llamado a la acción DEBE mantener el voseo argentino (*"visitá"*, *"explorá"*, *"ingresá"*, *"comprobá"*). Prohibido castellanizar verbos al español peninsular.
- **Separación estricta de idiomas por feed:** Nunca mezclar español e inglés en el mismo feed RSS:
  - `/enigmas/rss.xml` → `es-AR` (*Enigmas del Pasado — The Great Puzzle Project*)
  - `/extranas-latitudes/rss.xml` → `es-AR` (*Extrañas Latitudes — TGP*)
  - `/strange-latitudes/rss.xml` → `en-US` (*Strange Latitudes — TGP*)

---

## 4. Transparencia Apple Podcasts (Regla 1.11 — Voz Sintética o Clonada)
- Si un episodio utiliza voz sintética (Google Cloud TTS) o voz clonada por IA, debe declararse de forma transparente en la metadata del canal/episodio y nunca suplantar identidades de terceros ni emitir afirmaciones engañosas sobre su origen, respetando la **Regla 1.11 de Apple Podcasts Content Guidelines**.
- Todos los episodios llevan atribución explícita E-E-A-T:  
  `Xavier Benítez — Profesor de historia y pensador crítico | The Great Puzzle Project`.

---

## 5. Flujo de Carga Segura a D1
1. Verificar el tamaño exacto en bytes del `.mp3` subido a R2 (`audio_bytes`) y su duración en segundos (`duracion`).
2. Confirmar que `imagen_r2` sea cuadrada `1400x1400` JPG y responda HTTP 200.
3. Insertar/actualizar la fila en `tgp-enigmas-db` con `wrangler d1 execute tgp-enigmas-db --remote`.
4. Verificar en vivo `enigmas.thegreatpuzzleproject.com/<slug>` y `audio.thegreatpuzzleproject.com/enigmas/rss.xml`.
