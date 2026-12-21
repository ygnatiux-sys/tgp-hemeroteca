# BLUEPRINT-AGENDA-TGP.md — Agenda de Ideas, Desarrollos y RAG de Chats (2026–2027)

## 1. Propósito y Reglas de Aislamiento
Construir un sistema privado, económico y automatizado que capture conversaciones de Gemini App, las limpie de madrugada, extraiga **Unidades de Decisión** clasificadas por taxonomía fija, detecte ideas repetidas mediante búsqueda inteligente (RAG) en Turso y las muestre en una pantalla amplia privada dentro del ecosistema de `grafo.thegreatpuzzleproject.com`.

**Reglas innegociables de seguridad:**
1. **Aislamiento total de producción:** NO modificar tablas existentes de grafos públicos (como `bento_nodes`, `bento_edges` ni `historical_entities` en D1). Todo el módulo Agenda vive en tablas nuevas con prefijo `agenda_` en **Turso** y carpetas nuevas `agenda-inbox/`, `agenda-processed/` y `agenda-chats/` en un bucket privado dedicado de **Cloudflare R2** (`tgp-agenda-private`, binding `AGENDA_R2`, estrictamente sin dominio público — **nunca usar `tgp-storage`**).
2. **Privacidad estricta + Excepción de Zero Trust para automatizaciones:**
   - La pantalla `/agenda` y sus endpoints de lectura/edición (`/api/agenda/items`, `/api/agenda/search`, `/api/agenda/calendar`, `/api/agenda/md`) llevan `export const prerender = false` y se protegen con `isEstudioAuthorized` + Cloudflare Zero Trust Access.
   - Los endpoints de automatización `POST /api/agenda/ingest` y `POST /api/agenda/sweep` se autentican exclusivamente por cabecera secreta `X-Agenda-Token` (con regla de **Bypass** o **Service Token** documentada en Cloudflare Access para que ni la extensión de Chrome ni el cron queden bloqueados por una redirección de login).
3. **Cero nombres de modelos fijos en código:** el módulo Agenda usa variables propias (`AGENDA_MODEL_FILTER`, `AGENDA_MODEL_ANALYST`, `AGENDA_MODEL_FALLBACK`, `GEMINI_EMBEDDING_MODEL`), tomando como valor por defecto la capa central `src/config/models.ts` (`GEMINI_MODEL_FAST` / `GEMINI_MODEL_SMART`) con respaldo automático (*fallback*).

---

## 2. Arquitectura y Flujo de Datos (Costo objetivo < 1 USD/mes)

1. **Captura silenciosa (Extensión local Chrome Manifest V3 — selectores resilientes):**
   - Actúa únicamente en `https://gemini.google.com/*`.
   - Extrae los turnos de conversación priorizando **selectores semánticos y atributos estables** (`role`, `data-*`, etiquetas de turno/mensaje) con respaldo sobre el contenedor principal, sin depender de clases CSS ofuscadas que cambian con actualizaciones de Google. Captura texto plano limpio, título visible y URL exacta (`https://gemini.google.com/app/<id>`).
   - Dispara envío silencioso al detectar 2 minutos de inactividad o cierre de pestaña, además de ofrecer un botón manual de 1 clic (`Guardar en Agenda`).
   - Envía el paquete crudo a `POST /api/agenda/ingest` (con `X-Agenda-Token`) → guarda en `AGENDA_R2` (`tgp-agenda-private`): `agenda-inbox/YYYY-MM-DD_<chat_id>.json`.

2. **Barrido nocturno automático por tandas cortas (03:00 AM -03 / `0 6 * * *` UTC, mini-worker satélite `workers/tgp-agenda-cron`):**
   - `POST /api/agenda/sweep` (autenticado por `X-Agenda-Token`) procesa **máximo 2 chats por invocación** y devuelve `{ processed, remaining }`.
   - El mini-worker `workers/tgp-agenda-cron` invoca `/api/agenda/sweep` en bucle acotado hasta que `remaining === 0` (**máximo 10 iteraciones por noche**) para no superar límites de CPU ni subrequests de Cloudflare.
   - **Paso A (Limpieza física):** genera un archivo limpio en Markdown con cabecera de metadatos (YAML *frontmatter*) en `AGENDA_R2`: `agenda-chats/YYYY/MM/<fecha>_<slug>.md`. Nunca borra el contenido literal del diálogo; solo elimina elementos de interfaz. Mueve el crudo a `agenda-processed/`.
   - **Paso B (Filtro rápido — `AGENDA_MODEL_FILTER` → fallback `GEMINI_MODEL_FAST`):** clasifica si el chat tiene sustancia para los Ramos 1–7 o si pertenece al `00 · COTIDIANO & SERENDIPIA`.
   - **Paso C (Analista de precisión — `AGENDA_MODEL_ANALYST` → fallback `AGENDA_MODEL_FALLBACK` / `GEMINI_MODEL_SMART`):** lee el Markdown limpio y extrae **0 a N Unidades de Decisión** en formato JSON estricto (un chat largo puede generar varias tarjetas independientes).
   - **Paso D (Vectores y duplicados — `GEMINI_EMBEDDING_MODEL`, 768 dimensiones):** vectoriza las Unidades de Decisión y fragmentos clave (*chunks*) en Turso. Calcula similitud contra fichas previas:
     - Si la similitud es **>= 0.80**, vincula la tarjeta al hilo previo (`parent_item_id`) registrando el `similarity_score` (ej. `86%`).
     - Si detecta que el usuario menciona haber completado una ficha anterior abierta, crea una sugerencia de cierre (`suggested_done = 1`) sin marcarla hecha automáticamente.

3. **Integración Google Calendar (Opción B — Cuenta de Servicio, sin vencimiento OAuth):**
   - Un calendario secundario llamado `Agenda TGP` se comparte con el correo de una Cuenta de Servicio de GCP (permiso: realizar cambios en eventos).
   - El servidor usa la clave privada de la cuenta de servicio (guardada en secretos, firmada con Web Crypto RS256 nativa en Workers) para crear eventos en 1 clic desde el botón `[📅 Agendar en Calendar]` de cada tarjeta, incluyendo título, resumen ejecutivo y enlace a `/agenda` y a Gemini App.

---

## 3. Taxonomía Jerárquica Cerrada (Nivel 1 > Nivel 2 > Nivel 3)

Cada Unidad de Decisión debe clasificarse estrictamente en **uno** de estos 7 Ramos Troncales o en el **Rubro 0**:

| Código | Nivel 1: Ramo Troncal (CERRADO) | Nivel 2: Sub-ramas guía (semi-abierto, 2–3 palabras) |
| :--- | :--- | :--- |
| `01` | `DEV · Web & Grafo` | `Puzzles & Grafo`, `Astro / Scrollytelling`, `Hemeroteca & Alternative UI`, `Scriptorium & RAG` |
| `02` | `DEV · Bots & Automatización` | `Bots (Telegram / WhatsApp / Meta)`, `Flujos GCP / Cloudflare / Colab`, `Audio / Voz / Video` |
| `03` | `TGP · Historia & Editorial` | `Arqueosemiótica y Ensayos`, `Libros y Monografías`, `Fuentes, Archivo y Citas` |
| `04` | `TGP · Alternative & Media` | `Alternative / Teorías Marginales`, `Podcasts y Guiones`, `Crónicas Visuales` |
| `05` | `NEGOCIO · Cursos & Ventas` | `Conferencias (R2 / Schoolify / Kit)`, `Ebooks Internacionales`, `Distribución y Pagos` |
| `06` | `YGNATIUX · Apps & Juegos` | `Apps Android / Play Console`, `Edutainment y Prototipos`, `Juegos Contemplativos` |
| `07` | `SEMILLAS · Radar 2027` | `Ideas Crudas (Alto Potencial)`, `Nuevas Herramientas IA`, `Taller / Experimentos` |
| `00` | `COTIDIANO & SERENDIPIA` | `Compras & Taller`, `Idiomas & Música`, `Consultas Varias`, `Serendipia TGP` |

**Reglas obligatorias de clasificación:**
- **Nivel 3 (Propuesta específica):** título concreto y dominante (ej.: `Subdirectorio grafo.tgp.com/puzzle-erotica — Literatura persa a victoriana`).
- **Cruce opcional (`cruce_ramo`):** permite etiquetar un segundo ramo cuando una idea une dos mundos (ej.: Troncal `02` + cruce `05`).
- **Regla estricta para Rubro `00`:** toda ficha en `00` debe incluir el campo `propuesta_ia` (indicando si es *"Solo registro personal"* o proponiendo un puente concreto hacia uno de los ramos `01–07`) y nace obligatoriamente en estado `REVISION_HITL`.

---

## 4. Rúbrica de Puntaje (Anti-Inflación) y Estados

El agente NO asigna puntajes arbitrarios. Calcula el `score_total` (0.0 a 10.0) sumando tres sub-puntajes justificados:
- **Impacto en TGP / Ygnatiux (0 a 4 pts)**
- **Viabilidad técnica con la infraestructura actual (0 a 3 pts)**
- **Nivel de definición / claridad ejecutable (0 a 3 pts)**

**Estados permitidos:**
- `LISTO_PARA_CODEAR` (8.0–10.0): arquitectura, rutas o pasos definidos; listo para ejecutar.
- `FALTA_REFINAMIENTO` (4.0–7.9): buena idea con cabos sueltos o decisiones pendientes.
- `SEMILLA_RECOMENDADA` (0.0–3.9): chispa temprana recomendada por potencial, sin urgencia.
- `REVISION_HITL`: exclusivo de `00 · COTIDIANO & SERENDIPIA` o sugerencias de nueva sub-rama esperando decisión humana.
- `HECHO` / `ARCHIVADO`: oculto de la vista activa, disponible en historial y RAG.

**Formato obligatorio del Resumen Ejecutivo (lenguaje natural llano, 3 a 4 líneas):**
> *"En este chat definimos [qué se hizo o propuso en llano]. Detalles técnicos: [rutas, aristas, archivos o herramientas exactas]. **Estado real:** [ej. Se decidió hacerlo pero aún no está ejecutado / Quedó pendiente definir X]."*

---

## 5. Esquema de Base de Datos (Turso / libSQL)

```sql
CREATE TABLE IF NOT EXISTS agenda_chats (
  chat_id TEXT PRIMARY KEY,              -- ID de Gemini App o hash estable
  gemini_url TEXT NOT NULL,
  title_raw TEXT,
  chat_date TEXT NOT NULL,               -- YYYY-MM-DD
  chat_month TEXT NOT NULL,              -- YYYY-MM
  r2_md_key TEXT NOT NULL,               -- agenda-chats/YYYY/MM/archivo.md
  processed_at TEXT NOT NULL,
  model_used TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agenda_items (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES agenda_chats(chat_id),
  ramo_code TEXT NOT NULL,               -- '00'..'07'
  sub_rama TEXT NOT NULL,
  cruce_ramo TEXT,                       -- opcional '01'..'07'
  titulo TEXT NOT NULL,                  -- Nivel 3 dominante
  resumen_ejecutivo TEXT NOT NULL,       -- 3-4 líneas llanas + detalles técnicos + veredicto
  detalles_tecnicos TEXT,                -- JSON o lista breve (rutas, código propuesto, aristas)
  propuesta_ia TEXT,                     -- obligatorio para ramo '00'
  score_impacto REAL NOT NULL,
  score_viabilidad REAL NOT NULL,
  score_claridad REAL NOT NULL,
  score_total REAL NOT NULL,
  estado TEXT NOT NULL,                  -- LISTO_PARA_CODEAR | FALTA_REFINAMIENTO | SEMILLA_RECOMENDADA | REVISION_HITL | HECHO | ARCHIVADO
  parent_item_id TEXT,                   -- si es repetido (>=0.80)
  similarity_score REAL,                 -- ej. 0.86
  suggested_done INTEGER DEFAULT 0,      -- 1 si un chat posterior sugiere que ya se completó
  calendar_event_id TEXT,                -- ID devuelto por Google Calendar Opción B
  item_date TEXT NOT NULL,               -- YYYY-MM-DD
  item_month TEXT NOT NULL,              -- YYYY-MM
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agenda_chunks (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES agenda_chats(chat_id),
  item_id TEXT REFERENCES agenda_items(id),
  chunk_text TEXT NOT NULL,
  embedding F32_BLOB(768)                -- vectores de 768 dimensiones
);

CREATE VIRTUAL TABLE IF NOT EXISTS agenda_fts USING fts5(
  item_id UNINDEXED,
  titulo,
  resumen_ejecutivo,
  detalles_tecnicos,
  sub_rama
);
```

**Regla de sincronización de `agenda_fts`:** cada vez que se inserte, promueva desde Rubro `00` HITL, edite o marque como `HECHO`/`ARCHIVADO` un ítem en `agenda_items`, debe sincronizarse `agenda_fts` en la misma transacción/pipeline (vía helper explícito `syncAgendaFts` en `src/lib/agenda/turso.ts` o triggers SQLite).

---

## 6. Variables de Entorno Requeridas

```env
# Modelos Gemini propios de Agenda (fallback automático a src/config/models.ts)
GEMINI_API_KEY=...
AGENDA_MODEL_FILTER=gemini-3.5-flash-lite
AGENDA_MODEL_ANALYST=gemini-3.8-flash
AGENDA_MODEL_FALLBACK=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-001

# Seguridad e Infraestructura
AGENDA_INGEST_TOKEN=<token_largo_compartido_con_extension_y_cron>
TURSO_DATABASE_URL=...
TURSO_AUTH_TOKEN=...
# Binding R2 privado en wrangler.toml: AGENDA_R2 -> tgp-agenda-private (sin dominio público)

# Google Calendar Opción B (Cuenta de Servicio, firmado RS256 con Web Crypto)
GOOGLE_CALENDAR_ID=<id_del_calendario_secundario_Agenda_TGP>
GOOGLE_SERVICE_ACCOUNT_JSON=<json_minificado_en_secreto>
```

---

## 7. Contrato de Interfaz (`/agenda`) e Integración Copiloto

* **Estética:** modo oscuro mineral (`#121413` / `#161513`, acentos ámbar/cobre), tipografía legible de alto contraste, ancho completo para monitor de escritorio.
* **Horizonte temporal:**
  1. **Bloque Principal (abierto por defecto):** Mes corriente (`YYYY-MM`), ordenado por estado prioritario y puntaje descendente.
  2. **Bloque Secundario (plegable):** Dos meses previos (`MM-1` y `MM-2`), visualmente atenuados.
  3. **Bandeja HITL (plegable al pie, con contador):** Ítems en `00 · COTIDIANO & SERENDIPIA` con botones `[↗ Promover a Ramo 1–7]`, `[📁 Archivar Personal]` y `[✕ Descartar]`.
* **Anatomía de cada Bento Lineal:**
  * **Fila superior (dominante):** Título grande + pastilla de Ramo (`01 · DEV > Puzzles & Grafo`) + insignia de puntaje y estado (`8.5/10 · LISTO PARA CODEAR`) + alerta de repetición si existe (`86% similar a hilo previo`).
  * **Cuerpo inmediato:** Resumen ejecutivo llano con detalles técnicos y estado real.
  * **Barra de acciones (1 clic):** `[✓ Marcar listo]` · `[📄 Ver RAG literal]` (abre modal lateral con el `.md` de R2) · `[💬 Abrir en Gemini]` · `[📅 Agendar en Calendar]`.
* **Integración con el Copiloto de `/estudio` (`src/pages/api/estudio/chat.ts`):**
  * Agregar un único enlace/insignia discreta (`Agenda`) en la cabecera de `EstudioIDE.svelte` que abre `/agenda` en una pestaña amplia (más adelante se sumará acceso directo desde `grafo`).
  * Conectar una herramienta de consulta (`/api/agenda/search`) para que al preguntar en el copiloto *"¿qué quedó pendiente del grafo esta semana?"*, consulte `agenda_fts` + `agenda_chunks` y devuelva resúmenes con enlace directo a Gemini App.
