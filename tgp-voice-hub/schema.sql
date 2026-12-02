-- =============================================================================
-- TGP VOICE & AUDIO HUB — Esquema D1 (tgp-enigmas-db)
-- Soporta doble formato (Alexa Flash Briefing + Podcast RSS) + Fichas Speakable
-- =============================================================================

CREATE TABLE IF NOT EXISTS enigmas_fichas (
  slug TEXT PRIMARY KEY,
  canal TEXT NOT NULL DEFAULT 'enigmas', -- 'enigmas' | 'extranas-latitudes' | 'strange-latitudes'
  idioma TEXT NOT NULL DEFAULT 'es-AR',  -- 'es-AR' | 'en-US'
  serie_mes TEXT NOT NULL,
  titulo_youtube_rss TEXT NOT NULL,
  pregunta_principal TEXT NOT NULL,
  respuesta_speakable TEXT NOT NULL,     -- 45-55 palabras, limpieza fonetica total
  brief_alexa TEXT NOT NULL,             -- 130-160 palabras en texto plano para /enigmas/alexa.xml
  guion_podcast TEXT NOT NULL,           -- 480-650 palabras para audio 3-4 min en /enigmas/rss.xml
  preguntas_frecuentes TEXT NOT NULL DEFAULT '[]', -- JSON: [{ "pregunta": "...", "respuesta": "..." }]
  fuentes_eeat TEXT NOT NULL DEFAULT '[]',         -- JSON: ["Fuente 1", "Fuente 2"]
  imagen_r2 TEXT NOT NULL,
  audio_r2 TEXT NOT NULL,
  audio_bytes INTEGER NOT NULL,
  duracion TEXT NOT NULL,                -- Segundos (ej. "100" o "215")
  fecha_pub TEXT NOT NULL,               -- ISO 8601 UTC (ej. "2026-12-01T00:00:00Z")
  frase_alt_imagen TEXT NOT NULL DEFAULT '',
  url_youtube TEXT NOT NULL DEFAULT '',
  url_spotify TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_enigmas_canal_fecha
  ON enigmas_fichas (canal, fecha_pub DESC);

-- =============================================================================
-- FICHA PILOTO #1: Newgrange (1 dic 2026)
-- =============================================================================
INSERT OR REPLACE INTO enigmas_fichas (
  slug,
  canal,
  idioma,
  serie_mes,
  titulo_youtube_rss,
  pregunta_principal,
  respuesta_speakable,
  brief_alexa,
  guion_podcast,
  preguntas_frecuentes,
  fuentes_eeat,
  imagen_r2,
  audio_r2,
  audio_bytes,
  duracion,
  fecha_pub,
  frase_alt_imagen,
  url_youtube,
  url_spotify
) VALUES (
  'que-es-newgrange',
  'enigmas',
  'es-AR',
  'Mes 1 - Cielos, Solsticios y Calendarios',
  'Newgrange y el solsticio de invierno: el corredor neolítico de Irlanda',
  '¿Qué es Newgrange?',
  'Newgrange es un monumento funerario neolítico ubicado en el condado de Meath, en Irlanda, construido alrededor del año tres mil doscientos antes de Cristo. Es célebre porque su corredor de piedra fue alineado con precisión para que el sol del solsticio de invierno ilumine su cámara interior durante diecisiete minutos.',
  'Newgrange es un monumento funerario neolítico ubicado en el condado de Meath, en Irlanda, levantado alrededor del año tres mil doscientos antes de Cristo, cinco siglos antes que la Gran Pirámide de Guiza. Su corredor de piedra fue orientado con precisión hacia el horizonte para que, al amanecer del solsticio de invierno, un haz de luz entre por una abertura rectangular sobre la puerta e ilumine la cámara interior durante diecisiete minutos. Durante siglos la mitología irlandesa llamó a esta colina la morada de los antiguos dioses. Entre mil novecientos sesenta y dos y mil novecientos setenta y cinco, las excavaciones del arqueólogo Michael O''Kelly comprobaron en persona esa alineación solar, demostrando que las primeras sociedades agrícolas ya articulaban calendario, muerte y poder a través de la arquitectura. Para leer las fuentes completas, visitá The Great Puzzle Project.',
  'Newgrange es un monumento funerario neolítico ubicado en el condado de Meath, en Irlanda, construido alrededor del año tres mil doscientos antes de Cristo. Es célebre porque su corredor de piedra fue alineado con precisión para que el sol del solsticio de invierno ilumine su cámara interior durante diecisiete minutos.

Durante siglos, la colina cubierta de hierba alimentó leyendas e hipótesis de todo tipo. La mitología irlandesa medieval la llamó la morada de los Tuatha Dé Danann, los antiguos dioses de la isla, un umbral fuera del tiempo mortal. Más tarde, entre el siglo diecinueve y el veinte, distintos autores alternativos especularon con conocimientos astronómicos perdidos o técnicas olvidadas capaces de mover bloques de cuarenta toneladas sin herramientas metálicas. Esa fascinación revela una constante humana: buscar en la piedra antigua la huella de una sabiduría desaparecida.

Las excavaciones dirigidas por el arqueólogo irlandés Michael O''Kelly entre mil novecientos sesenta y dos y mil novecientos setenta y cinco revelaron una historia todavía más notable. En diciembre de mil novecientos sesenta y siete, O''Kelly comprobó en persona cómo un haz de luz entraba por una pequeña abertura rectangular sobre la puerta, diseñada exclusivamente para ese amanecer. Newgrange es cinco siglos más antiguo que la Gran Pirámide de Guiza y demuestra que las primeras comunidades agrícolas ya organizaban el calendario, la muerte y el poder a través de la arquitectura. Para seguir explorando las fuentes y el análisis completo de este sitio, visitá The Great Puzzle Project.',
  '[{"pregunta":"¿Cuándo se construyó Newgrange?","respuesta":"Newgrange se construyó alrededor del año tres mil doscientos antes de Cristo, durante el Neolítico irlandés. Es aproximadamente quinientos años más antiguo que la Gran Pirámide de Guiza en Egipto y que las grandes piedras de Stonehenge."},{"pregunta":"¿Por qué sigue siendo un enigma Newgrange?","respuesta":"A pesar de que se encontró material funerario en su cámara interna, los arqueólogos aún debaten si su función principal era ser una tumba para una élite, un templo calendárico o un observatorio ritual que legitimaba el poder comunitario."}]',
  '["Michael J. O''Kelly, Newgrange: Archaeology, Art and Legend (1982).","Conjunto Arqueológico del Valle del Boyne (Brú na Bóinne), declarado Patrimonio Mundial por la UNESCO en 1993."]',
  'https://storage.thegreatpuzzleproject.com/enigmas-rss/001-newgrange.jpg',
  'https://storage.thegreatpuzzleproject.com/enigmas-rss/001-newgrange.mp3',
  796992,
  '100',
  '2026-12-01T00:00:00Z',
  'Fachada de cuarzo blanco y piedra grabada con espirales en la entrada del monumento neolítico de Newgrange en Irlanda.',
  'https://www.youtube.com/@thegreatpuzzleproject',
  'https://creators.spotify.com'
);
