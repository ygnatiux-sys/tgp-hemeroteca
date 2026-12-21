-- scripts/migrations/agenda-turso.sql
-- Migración idempotente del módulo privado Agenda TGP en Turso (libSQL).
-- Aislamiento estricto: únicamente tablas con prefijo agenda_. No toca tablas previas ni D1.

CREATE TABLE IF NOT EXISTS agenda_chats (
  chat_id TEXT PRIMARY KEY,
  gemini_url TEXT NOT NULL,
  title_raw TEXT,
  chat_date TEXT NOT NULL,
  chat_month TEXT NOT NULL,
  r2_md_key TEXT NOT NULL,
  processed_at TEXT NOT NULL,
  model_used TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agenda_items (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES agenda_chats(chat_id),
  ramo_code TEXT NOT NULL,
  sub_rama TEXT NOT NULL,
  cruce_ramo TEXT,
  titulo TEXT NOT NULL,
  resumen_ejecutivo TEXT NOT NULL,
  detalles_tecnicos TEXT,
  propuesta_ia TEXT,
  score_impacto REAL NOT NULL,
  score_viabilidad REAL NOT NULL,
  score_claridad REAL NOT NULL,
  score_total REAL NOT NULL,
  estado TEXT NOT NULL,
  parent_item_id TEXT,
  similarity_score REAL,
  suggested_done INTEGER DEFAULT 0,
  calendar_event_id TEXT,
  item_date TEXT NOT NULL,
  item_month TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agenda_chunks (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES agenda_chats(chat_id),
  item_id TEXT REFERENCES agenda_items(id),
  chunk_text TEXT NOT NULL,
  embedding F32_BLOB(768)
);

CREATE VIRTUAL TABLE IF NOT EXISTS agenda_fts USING fts5(
  item_id UNINDEXED,
  titulo,
  resumen_ejecutivo,
  detalles_tecnicos,
  sub_rama
);

CREATE INDEX IF NOT EXISTS idx_agenda_items_month_estado_score
  ON agenda_items (item_month, estado, score_total DESC);

CREATE INDEX IF NOT EXISTS idx_agenda_items_chat_id
  ON agenda_items (chat_id);

CREATE INDEX IF NOT EXISTS idx_agenda_chunks_item_id
  ON agenda_chunks (item_id);
