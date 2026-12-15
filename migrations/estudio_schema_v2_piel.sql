-- migrations/estudio_schema_v2_piel.sql
-- Agrega la columna piel_editorial a piezas_maestras en tgp-bento-graph
ALTER TABLE piezas_maestras ADD COLUMN piel_editorial TEXT NOT NULL DEFAULT 'dark-academia';
