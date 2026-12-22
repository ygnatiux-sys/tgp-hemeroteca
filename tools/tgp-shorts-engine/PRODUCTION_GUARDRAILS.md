# PRODUCTION_GUARDRAILS.md — Manual y Reglas de Producción (`tgp-shorts-engine`)

> **Propósito:** Regla permanente de operación y control de costos para producir YouTube Shorts documentales de The Great Puzzle Project (`9:16`, `1080×1920`, `30 fps`) sin desperdiciar créditos ni tocar el código del motor.

---

## 1. Ranking Crítico de Costos por Asset (No Repetir Gastos)

| Prioridad | Asset / API | Impacto de costo | Regla obligatoria |
| :--- | :--- | :--- | :--- |
| **1. 🔴 Crítico** | **Vertex AI Veo (`veo_video`)** | `~USD $0.35–$0.75` por clip (5–8s) | **Bloqueado por defecto (`--allow-veo`).** Priorizar siempre `flow_overrides/scene_XX.mp4` (`$0`) o caché local. |
| **2. 🟡 Moderado** | **Google Map Tiles 3D (`map_3d`)** | Por sesión de tiles (cuota gratis mensual) | Grabar 1 sola vez en `cache/scene_XX.mp4` y reutilizar. No re-grabar para ajustar subtítulos o audio. |
| **3. 🟢 Bajo** | **Voz IVC (`gemini-3.8-flash-tts`)** | Unos pocos centavos por Short entero (~60–70s) | Guardar cada `scene_XX.wav` en caché; nunca regenerar audios para cambios visuales/layout. |
| **4. ⚪ Gratis (`$0`)** | **Wikimedia Commons, FFmpeg drone y Remotion local** | `$0` | Renderizar, mezclar drones y ajustar previews siempre en escritorio local (`$0` de cómputo en Cloud Run). |

---

## 2. Jerarquía Estricta de Costos (De `$0` a APIs Pagas)

Toda producción nueva DEBE seguir este orden estricto de prioridad:

1. **Nivel 0 — Gratis y Prioritario (`$0`):**
   - **Fotografía documental:** `wikimedia_photo` (Wikimedia Commons API en alta resolución + atribución automática en `cache/credits.json`).
   - **Placas editoriales:** `text_card` (nativas en Remotion, estética mineral `#121413` + `#C88A4B`).
   - **Reemplazo manual Google Flow:** cualquier clip `.mp4` colocado en `episodes/<slug>/flow_overrides/scene_XX.mp4` tiene **prioridad absoluta** y anula la llamada a Veo con costo `$0`.
   - **Caché local (`episodes/<slug>/cache/`):** todo audio, foto o clip ya descargado/generado se reutiliza indefinidamente. Editar subtítulos, transiciones o estilos en Remotion cuesta `$0`.
2. **Nivel 1 — APIs Económicas con Caché Obligatorio:**
   - **Voz Clonada IVC (`TGP_CUSTOM_VOICE_ID`):** un `.wav` por escena leyendo `narration` (texto fonético sin símbolos). Los subtítulos (`timings.json`) se calculan gratis sobre `subtitleDisplay` reiniciando el reloj escena por escena.
   - **Vuelo Satelital 3D (`map_3d`):** CesiumJS + Google Photorealistic 3D Tiles (`GOOGLE_MAPS_TILE_API_KEY`), esperando `allTilesLoaded` y exportando a 30 fps constantes. Se graba una sola vez en `cache/scene_XX.mp4`.
3. **Nivel 2 — Candado Económico Estricto para Veo (`--allow-veo`):**
   - **Nunca se llama a Vertex AI Veo automáticamente.**
   - Si falta `flow_overrides/scene_XX.mp4` y no existe `cache/scene_XX.mp4`, el motor emite un **aviso suave (soft warning)** indicando el costo estimado (`~USD $0.35–$0.75/clip`) y saltea Veo sin romper el pipeline.
   - Solo se invoca Veo cuando el usuario lo autoriza explícitamente pasando `--allow-veo`.

---

## 2. Regla Obligatoria de `--dry-run` Previo

Antes de correr cualquier descarga o generación paga para un episodio nuevo, es obligatorio ejecutar:

```bash
npm --prefix tools/tgp-shorts-engine run fetch:dry -- <slug>
```

Confirmar en la tabla resultante:
- Esquema `EpisodeSchema` válido (`narration` fonético separado de `subtitleDisplay` editorial).
- Archivos ya detectados en `cache/` y `flow_overrides/`.
- Conteo exacto de llamadas a APIs pagas y confirmación de que Veo está bloqueado (`LOCKED ($0)`) salvo autorización explícita.

---

## 3. Flujo Estándar para Crear Futuros Episodios (Ej. Cerro Colorado)

**No hay que modificar ni una línea de Remotion (`src/TgpShort.tsx`) ni de `/boveda` (`BovedaShortsShelf.astro`).**

1. **Duplicar plantilla de datos:**
   - Copiar `episodes/paracas-craneos/` → `episodes/cerro-colorado/`.
   - Vaciar `episodes/cerro-colorado/cache/` (dejar `.gitkeep`).
   - Editar únicamente `episodes/cerro-colorado/episode.json` (coordenadas, guion en `narration` + `subtitleDisplay`, consultas de Wikimedia y prompts opcionales).
2. **Opcional (clips manuales de Flow a `$0`):**
   - Soltar `scene_03.mp4` en `episodes/cerro-colorado/flow_overrides/`.
3. **Validar, obtener insumos, previsualizar y publicar:**
   ```bash
   # 1. Simulacro sin costo
   npm --prefix tools/tgp-shorts-engine run fetch:dry -- cerro-colorado

   # 2. Bajar insumos en modo económico (sin Veo)
   npm --prefix tools/tgp-shorts-engine run fetch -- cerro-colorado

   # 3. Previsualizar en vivo en Remotion Studio
   npm --prefix tools/tgp-shorts-engine run preview -- cerro-colorado

   # 4. Renderizar MP4 1080x1920 30fps + descripción con créditos
   npm --prefix tools/tgp-shorts-engine run render:short -- cerro-colorado

   # 5. Subir a R2 (`tgp-storage/shorts/cerro-colorado/`) y sumar al catálogo de /boveda
   npm --prefix tools/tgp-shorts-engine run publish:short -- cerro-colorado
   ```
   `BovedaShortsShelf.astro` lee dinámicamente `src/data/tgp-shorts-catalog.json` con `preload="none"` y `poster.webp` ligero, por lo que el nuevo Short aparece automáticamente en la Sección 0 de `/boveda`.

---

## 4. Aislamiento de Infraestructura y Cloud Run

- `tools/tgp-shorts-engine/` tiene su propio `package.json` aislado del sitio Cloudflare Workers (`tgp-hemeroteca`).
- En producción Cloud Run (`remotion-engine` en `tgp-mind`), cualquier integración futura se agrega como **composición aditiva** (`TgpShort`) usando `--update-secrets`, **sin sobrescribir ni alterar** las composiciones previas existentes.
