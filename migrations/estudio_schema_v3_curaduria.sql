-- migrations/estudio_schema_v3_curaduria.sql
-- Curaduría visual en 2 niveles (Nivel 1: URL en D1 / Nivel 2: .WebP permanente en R2)
-- Migración aditiva: preserva intactas todas las filas existentes (default 'archivada_r2').

ALTER TABLE evidencia_visual ADD COLUMN estado TEXT NOT NULL DEFAULT 'archivada_r2';
ALTER TABLE evidencia_visual ADD COLUMN pieza_id TEXT;
ALTER TABLE evidencia_visual ADD COLUMN tesina_id TEXT;

CREATE INDEX IF NOT EXISTS idx_evidencia_pieza ON evidencia_visual(pieza_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_evidencia_fuente ON evidencia_visual(fuente_original_url);
CREATE INDEX IF NOT EXISTS idx_evidencia_estado ON evidencia_visual(estado);
