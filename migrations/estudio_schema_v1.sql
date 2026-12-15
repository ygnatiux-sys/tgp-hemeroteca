-- migrations/estudio_schema_v1.sql
-- Estudio Conversacional TGP (/estudio) — Fuente única de verdad en Cloudflare D1 (tgp-bento-graph)
-- Migración 100% idempotente: no altera ni elimina ninguna tabla existente.

-- 1. CATÁLOGO DE EVIDENCIA VISUAL (Cloudflare R2 + OpenCV)
CREATE TABLE IF NOT EXISTS evidencia_visual (
  id TEXT PRIMARY KEY,               -- ej: "img_gobekli_pilar43"
  r2_key TEXT NOT NULL UNIQUE,       -- ruta exacta en el bucket R2
  url_publica TEXT NOT NULL,         -- dirección HTTPS pública en https://storage.thegreatpuzzleproject.com/...
  origen TEXT NOT NULL,              -- 'local' | 'drive' | 'fotos' | 'wikimedia'
  fuente_original_url TEXT,
  licencia TEXT,
  atribucion TEXT,
  ancho_px INTEGER,
  alto_px INTEGER,
  opencv_json TEXT,                  -- paleta, focos de interés y recortes seguros
  alt_text TEXT NOT NULL,
  caption_editorial TEXT,
  creado_en TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 2. REGISTRO MAESTRO EDITORIAL
CREATE TABLE IF NOT EXISTS piezas_maestras (
  id TEXT PRIMARY KEY,               -- identificador único (también usado en ?draft=...)
  slug TEXT UNIQUE NOT NULL,         -- nombre limpio para la URL
  coleccion TEXT NOT NULL,           -- 'ensayos-cinematicos' | 'arquetipos-globales' | 'hemeroteca' | 'tgp-alternative'
  estado TEXT NOT NULL DEFAULT 'borrador', -- 'borrador' | 'listo_para_producir' | 'publicado' | 'archivado'
  titulo TEXT NOT NULL,
  subtitulo TEXT,
  imagen_principal_id TEXT REFERENCES evidencia_visual(id),
  galeria_ids_json TEXT,
  cuerpo_markdown TEXT NOT NULL,
  frontmatter_json TEXT NOT NULL,    -- metadatos para Astro, BentoCards y respaldo Keystatic
  aparato_critico_json TEXT,         -- datación, coordenadas, etimologías completas y bibliografía
  schema_jsonld TEXT,                -- grafo semántico completo (@graph) para buscadores e IA
  bloque_audio_rss_json TEXT,        -- guion oral + metadatos técnicos de audio (duración y bytes) para podcast RSS
  bloque_remotion_json TEXT,         -- escenas, tiempos, movimientos de cámara e imágenes R2 para video programático
  bloque_veo_flow_json TEXT,         -- planos, estilo documental e imagen semilla R2 para video generativo
  estado_canales_json TEXT NOT NULL, -- registro de qué canales ya fueron publicados o están en cola
  actualizado_en TEXT DEFAULT CURRENT_TIMESTAMP,
  publicado_en TEXT
);

-- 3. MEMORIA DEL COPILOTO (Separada de la pieza para mantener consultas rápidas)
CREATE TABLE IF NOT EXISTS hilos_chat (
  id TEXT PRIMARY KEY,
  pieza_id TEXT NOT NULL REFERENCES piezas_maestras(id) ON DELETE CASCADE,
  rol TEXT NOT NULL,                 -- 'usuario' | 'asistente' | 'herramienta'
  modelo_usado TEXT,
  marcha TEXT,                       -- 'borrador' | 'estudio' | 'tratado'
  contenido TEXT NOT NULL,
  creado_en TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_piezas_estado ON piezas_maestras(estado);
CREATE INDEX IF NOT EXISTS idx_piezas_actualizado ON piezas_maestras(actualizado_en DESC);
CREATE INDEX IF NOT EXISTS idx_hilos_pieza ON hilos_chat(pieza_id, creado_en ASC);
