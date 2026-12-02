import { Hono } from 'hono';

export interface Env {
  DB_ENIGMAS: D1Database;
  DB_PANLINGUA: D1Database;
  R2_STORAGE: R2Bucket;
  R2_PUBLIC_BASE: string;
  AUTOR_EEAT: string;
}

interface EnigmaRow {
  slug: string;
  canal: string;
  idioma: string;
  serie_mes: string;
  titulo_youtube_rss: string;
  pregunta_principal: string;
  respuesta_speakable: string;
  brief_alexa: string;
  guion_podcast: string;
  preguntas_frecuentes: string;
  fuentes_eeat: string;
  imagen_r2: string;
  audio_r2: string;
  audio_bytes: number;
  duracion: string;
  fecha_pub: string;
  frase_alt_imagen: string;
  url_youtube: string;
  url_spotify: string;
}

interface LexiconRow {
  Language: string;
  Glottocode: string;
  Macroarea: string;
  Latitude: number | null;
  Longitude: number | null;
  Concept: string;
  Tribal_Word: string;
}

interface ChannelConfig {
  canal: string;
  path: string;
  title: string;
  description: string;
  language: string;
  guid: string;
  cover: string;
  link: string;
  categories: string[];
}

const CHANNELS: Record<string, ChannelConfig> = {
  enigmas: {
    canal: 'enigmas',
    path: '/enigmas/rss.xml',
    title: 'Enigmas del Pasado — The Great Puzzle Project',
    description:
      'Serie documental en audio y fichas epistémicas breves sobre arqueología, solsticios, anomalías materiales y calendarios ancestrales. Producido por The Great Puzzle Project.',
    language: 'es-AR',
    guid: 'badd3d55-2e54-5b66-a5fb-dbc442be2afc',
    cover: 'https://storage.thegreatpuzzleproject.com/enigmas-rss/portada-enigmas.jpg',
    link: 'https://enigmas.thegreatpuzzleproject.com',
    categories: ['History', 'Science'],
  },
  'extranas-latitudes': {
    canal: 'extranas-latitudes',
    path: '/extranas-latitudes/rss.xml',
    title: 'Extrañas Latitudes — TGP',
    description:
      'Crónicas de geografía anómala, patrimonio remoto y fronteras de la historia material. Producido por The Great Puzzle Project.',
    language: 'es-AR',
    guid: '68654fa4-c86d-5148-9601-266caa08cddb',
    cover: 'https://storage.thegreatpuzzleproject.com/enigmas-rss/portada-enigmas.jpg',
    link: 'https://enigmas.thegreatpuzzleproject.com',
    categories: ['History', 'Society & Culture'],
  },
  'strange-latitudes': {
    canal: 'strange-latitudes',
    path: '/strange-latitudes/rss.xml',
    title: 'Strange Latitudes — TGP',
    description:
      'Audio dispatches on anomalous geography, ancient material culture, and contested historical sites. Produced by The Great Puzzle Project.',
    language: 'en-US',
    guid: '1b3c4be1-878a-5385-885d-dbda5afaeb45',
    cover: 'https://storage.thegreatpuzzleproject.com/enigmas-rss/portada-enigmas.jpg',
    link: 'https://enigmas.thegreatpuzzleproject.com',
    categories: ['History', 'Society & Culture'],
  },
  'green-puzzle': {
    canal: 'green-puzzle',
    path: '/green-puzzle/rss.xml',
    title: 'The Green Puzzle: El Gran Puzzle Natural',
    description:
      'Expediciones sonoras y fichas de fauna silvestre, biomas sudamericanos, selvas tropicales y conservación natural por The Great Puzzle Project.',
    language: 'es-AR',
    guid: '5b1dd5ac-ba85-5309-937f-0f20c8b5cad5',
    cover: 'https://storage.thegreatpuzzleproject.com/green-puzzle/portada-green-puzzle.jpg',
    link: 'https://green.thegreatpuzzleproject.com',
    categories: ['Science', 'Nature'],
  },
  ethnos: {
    canal: 'ethnos',
    path: '/ethnos/rss.xml',
    title: 'Ethnos — The Great Puzzle Project',
    description:
      'Etnografía, pueblos originarios, lenguas vivas, oficios ancestrales y memoria material del mundo por The Great Puzzle Project.',
    language: 'es-AR',
    guid: '3dd54b59-6be0-554d-9a95-693e2a1b9df8',
    cover: 'https://storage.thegreatpuzzleproject.com/ethnos/portada-ethnos.jpg',
    link: 'https://ethnos.thegreatpuzzleproject.com',
    categories: ['Society & Culture', 'History'],
  },
};

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toRfc2822(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    return new Date().toUTCString();
  }
  return d.toUTCString();
}

function resolveTargetHost(reqHost: string | undefined, queryHost: string | undefined): string {
  const cleanHost = (reqHost || '').toLowerCase().split(':')[0];
  if (
    queryHost &&
    (cleanHost === 'localhost' || cleanHost === '127.0.0.1' || cleanHost.endsWith('.workers.dev'))
  ) {
    return queryHost.toLowerCase();
  }
  return cleanHost;
}

function buildPodcastRss(cfg: ChannelConfig, items: EnigmaRow[]): string {
  const selfUrl = `https://audio.thegreatpuzzleproject.com${cfg.path}`;
  const categoriesXml = cfg.categories
    .map((cat) => `    <itunes:category text="${escapeXml(cat)}" />`)
    .join('\n');

  const itemsXml = items
    .map((row, index) => {
      const episodeNum = items.length - index;
      const itemLink = `https://enigmas.thegreatpuzzleproject.com/${encodeURIComponent(row.slug)}`;
      const transcriptUrl = `https://audio.thegreatpuzzleproject.com/enigmas/transcript/${encodeURIComponent(row.slug)}.txt`;
      const paragraphsHtml = row.guion_podcast
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p.trim())}</p>`)
        .join('');

      return `    <item>
      <title>${escapeXml(row.titulo_youtube_rss)}</title>
      <itunes:title>${escapeXml(row.titulo_youtube_rss)}</itunes:title>
      <itunes:episodeType>full</itunes:episodeType>
      <itunes:episode>${episodeNum}</itunes:episode>
      <itunes:season>1</itunes:season>
      <pubDate>${toRfc2822(row.fecha_pub)}</pubDate>
      <link>${escapeXml(itemLink)}</link>
      <guid isPermaLink="true">${escapeXml(itemLink)}</guid>
      <description>${escapeXml(row.respuesta_speakable)}</description>
      <content:encoded><![CDATA[${paragraphsHtml}]]></content:encoded>
      <enclosure url="${escapeXml(row.audio_r2)}" length="${Number(row.audio_bytes) || 0}" type="audio/mpeg" />
      <itunes:image href="${escapeXml(row.imagen_r2)}" />
      <itunes:duration>${escapeXml(row.duracion)}</itunes:duration>
      <itunes:explicit>false</itunes:explicit>
      <podcast:transcript url="${escapeXml(transcriptUrl)}" type="text/plain" language="${escapeXml(row.idioma || cfg.language)}" />
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />
    <title>${escapeXml(cfg.title)}</title>
    <link>${escapeXml(cfg.link)}</link>
    <language>${escapeXml(cfg.language)}</language>
    <copyright>© 2026 The Great Puzzle Project</copyright>
    <podcast:guid>${cfg.guid}</podcast:guid>
    <podcast:locked owner="contacto@thegreatpuzzleproject.com">no</podcast:locked>
    <itunes:author>Xavier Benítez</itunes:author>
    <description>${escapeXml(cfg.description)}</description>
    <itunes:type>episodic</itunes:type>
    <itunes:owner>
      <itunes:name>The Great Puzzle Project</itunes:name>
      <itunes:email>contacto@thegreatpuzzleproject.com</itunes:email>
    </itunes:owner>
    <itunes:image href="${escapeXml(cfg.cover)}" />
${categoriesXml}
    <itunes:explicit>false</itunes:explicit>
${itemsXml}
  </channel>
</rss>`;
}

function filterAlexaWindow(rows: EnigmaRow[]): EnigmaRow[] {
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const recent = rows.filter((r) => {
    const t = Date.parse(r.fecha_pub);
    return !Number.isNaN(t) && now - t <= sevenDaysMs && t <= now + 86400000;
  });
  // Si pasaron más de 7 días sin entrega nueva, devolver el último episodio vigente para evitar feed vacío en Alexa
  return recent.length > 0 ? recent : rows.slice(0, 1);
}

function buildAlexaXml(rows: EnigmaRow[], opts?: { selfUrl?: string; title?: string; link?: string; description?: string; urnPrefix?: string }): string {
  const selfUrl = opts?.selfUrl || 'https://audio.thegreatpuzzleproject.com/enigmas/alexa.xml';
  const title = opts?.title || 'Enigmas del Pasado — Flash Briefing';
  const linkBase = opts?.link || 'https://enigmas.thegreatpuzzleproject.com';
  const description = opts?.description || 'Resumen diario de arqueología, solsticios y enigmas históricos por The Great Puzzle Project.';
  const urnPrefix = opts?.urnPrefix || 'urn:tgp:enigmas:alexa:';
  const selected = filterAlexaWindow(rows);
  const itemsXml = selected
    .map((row) => {
      const link = `${linkBase}/${encodeURIComponent(row.slug)}`;
      return `    <item>
      <guid isPermaLink="false">${urnPrefix}${escapeXml(row.slug)}</guid>
      <title>${escapeXml(row.titulo_youtube_rss)}</title>
      <pubDate>${toRfc2822(row.fecha_pub)}</pubDate>
      <link>${escapeXml(link)}</link>
      <description>${escapeXml(row.brief_alexa)}</description>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(linkBase)}</link>
    <description>${escapeXml(description)}</description>
    <language>es-AR</language>
${itemsXml}
  </channel>
</rss>`;
}

function renderEnigmaPage(row: EnigmaRow, autorEeat: string): string {
  let faqs: Array<{ pregunta: string; respuesta: string }> = [];
  let fuentes: string[] = [];
  try {
    faqs = JSON.parse(row.preguntas_frecuentes || '[]');
  } catch {
    faqs = [];
  }
  try {
    fuentes = JSON.parse(row.fuentes_eeat || '[]');
  } catch {
    fuentes = [];
  }

  const canonical = `https://enigmas.thegreatpuzzleproject.com/${encodeURIComponent(row.slug)}`;
  const durationSec = Number(row.duracion) || 100;
  const isoDuration = `PT${Math.floor(durationSec / 60)}M${durationSec % 60}S`;

  const schemaGraph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'DefinedTerm',
        '@id': `${canonical}#term`,
        name: row.pregunta_principal.replace(/^¿Qué es\s+/i, '').replace(/\?$/, ''),
        description: row.respuesta_speakable,
        inDefinedTermSet: 'https://enigmas.thegreatpuzzleproject.com',
      },
      {
        '@type': 'WebPage',
        '@id': canonical,
        url: canonical,
        name: `${row.pregunta_principal} — Enigmas del Pasado`,
        description: row.respuesta_speakable,
        datePublished: row.fecha_pub,
        speakable: {
          '@type': 'SpeakableSpecification',
          cssSelector: ['.speakable-answer'],
        },
      },
      {
        '@type': 'AudioObject',
        name: row.titulo_youtube_rss,
        contentUrl: row.audio_r2,
        encodingFormat: 'audio/mpeg',
        duration: isoDuration,
        description: row.respuesta_speakable,
        author: { '@type': 'Person', name: 'Xavier Benítez' },
      },
      ...(faqs.length > 0
        ? [
            {
              '@type': 'FAQPage',
              mainEntity: faqs.map((f) => ({
                '@type': 'Question',
                name: f.pregunta,
                acceptedAnswer: { '@type': 'Answer', text: f.respuesta },
              })),
            },
          ]
        : []),
    ],
  };

  const bodyParagraphs = row.guion_podcast
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p.trim())}</p>`)
    .join('\n');

  const faqHtml = faqs
    .map(
      (f) => `<div class="card">
        <h3>${escapeHtml(f.pregunta)}</h3>
        <p>${escapeHtml(f.respuesta)}</p>
      </div>`
    )
    .join('\n');

  const fuentesHtml = fuentes.map((f) => `<li>${escapeHtml(f)}</li>`).join('\n');

  const ytLink = row.url_youtube
    ? `<a class="pill" href="${escapeHtml(row.url_youtube)}" target="_blank" rel="noopener">Ver en YouTube</a>`
    : '';
  const spLink = row.url_spotify
    ? `<a class="pill" href="${escapeHtml(row.url_spotify)}" target="_blank" rel="noopener">Escuchar en Spotify</a>`
    : '';

  return `<!DOCTYPE html>
<html lang="${escapeHtml(row.idioma || 'es-AR')}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(row.pregunta_principal)} — Enigmas del Pasado | TGP</title>
  <meta name="description" content="${escapeHtml(row.respuesta_speakable)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${escapeHtml(row.pregunta_principal)}" />
  <meta property="og:description" content="${escapeHtml(row.respuesta_speakable)}" />
  <meta property="og:image" content="${escapeHtml(row.imagen_r2)}" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  <link rel="alternate" type="application/rss+xml" title="Enigmas del Pasado RSS" href="https://audio.thegreatpuzzleproject.com/enigmas/rss.xml" />
  <script type="application/ld+json">${JSON.stringify(schemaGraph)}</script>
  <style>
    :root { --bg:#060a08; --surface:#0e1411; --border:#1f2e26; --text:#e2eae5; --muted:#95a89e; --accent:#34d399; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; line-height:1.65; }
    main { max-width:740px; margin:0 auto; padding:2.5rem 1.25rem 4rem; }
    .kicker { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:0.75rem; letter-spacing:0.12em; text-transform:uppercase; color:var(--accent); }
    h1 { font-size:clamp(2rem,5vw,2.9rem); line-height:1.15; margin:0.6rem 0 0.4rem; color:#fff; }
    .subtitle { color:var(--muted); margin:0 0 1.75rem; font-size:0.95rem; }
    .cover { width:100%; border-radius:14px; border:1px solid var(--border); aspect-ratio:16/10; object-fit:cover; display:block; margin-bottom:1.75rem; }
    .speakable-box { background:#0b1a14; border:1px solid #1c4736; border-radius:12px; padding:1.25rem 1.35rem; margin-bottom:1.5rem; }
    .speakable-head { display:flex; justify-content:space-between; align-items:center; gap:0.75rem; margin-bottom:0.75rem; flex-wrap:wrap; }
    .speakable-answer { margin:0; font-size:1.08rem; color:#f4faf6; font-weight:500; }
    button.btn-voice { background:#133829; color:#a7f3d0; border:1px solid #23634a; border-radius:8px; padding:0.45rem 0.85rem; font-size:0.82rem; font-family:ui-monospace,monospace; cursor:pointer; }
    button.btn-voice:hover { background:#184a36; }
    .player-box { background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:1.15rem 1.35rem; margin-bottom:2rem; }
    audio { width:100%; margin-top:0.65rem; }
    .links { display:flex; gap:0.6rem; flex-wrap:wrap; margin-top:0.85rem; }
    .pill { display:inline-block; text-decoration:none; font-size:0.8rem; font-family:ui-monospace,monospace; color:var(--text); background:#131d18; border:1px solid var(--border); padding:0.35rem 0.75rem; border-radius:999px; }
    .pill:hover { border-color:var(--accent); color:#fff; }
    article p { color:#ced9d2; margin:0 0 1.15rem; }
    h2 { font-size:1.3rem; color:#fff; margin:2.2rem 0 1rem; border-top:1px solid var(--border); padding-top:1.5rem; }
    .card { background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:1rem 1.15rem; margin-bottom:0.85rem; }
    .card h3 { margin:0 0 0.4rem; font-size:1rem; color:#fff; }
    .card p { margin:0; font-size:0.93rem; color:var(--muted); }
    footer.eeat { margin-top:2.5rem; padding:1.25rem; background:#090d0b; border:1px solid var(--border); border-radius:12px; font-size:0.83rem; color:var(--muted); }
    footer.eeat strong { color:var(--accent); display:block; margin-bottom:0.25rem; font-family:ui-monospace,monospace; text-transform:uppercase; font-size:0.75rem; letter-spacing:0.08em; }
    footer.eeat ul { margin:0.5rem 0 0; padding-left:1.1rem; }
    a.back { color:var(--muted); text-decoration:none; font-size:0.82rem; font-family:ui-monospace,monospace; }
    a.back:hover { color:var(--accent); }
  </style>
</head>
<body>
  <main>
    <p><a class="back" href="/">← Enigmas del Pasado</a></p>
    <div class="kicker">${escapeHtml(row.serie_mes)}</div>
    <h1>${escapeHtml(row.pregunta_principal)}</h1>
    <p class="subtitle">${escapeHtml(row.titulo_youtube_rss)}</p>

    <img class="cover" src="${escapeHtml(row.imagen_r2)}" alt="${escapeHtml(row.frase_alt_imagen || row.titulo_youtube_rss)}" loading="eager" />

    <section class="speakable-box">
      <div class="speakable-head">
        <span class="kicker">Respuesta Rápida · Speakable</span>
        <button id="btn-speak" class="btn-voice" type="button">🔊 Escuchar</button>
      </div>
      <p class="speakable-answer">${escapeHtml(row.respuesta_speakable)}</p>
    </section>

    <section class="player-box">
      <div class="kicker">Episodio en Audio (RSS)</div>
      <audio controls preload="metadata">
        <source src="${escapeHtml(row.audio_r2)}" type="audio/mpeg" />
      </audio>
      <div class="links">
        ${ytLink}
        ${spLink}
        <a class="pill" href="https://audio.thegreatpuzzleproject.com/enigmas/rss.xml">Feed RSS</a>
        <a class="pill" href="https://thegreatpuzzleproject.com">The Great Puzzle Project</a>
      </div>
    </section>

    <article>
      ${bodyParagraphs}
    </article>

    ${faqs.length > 0 ? `<section><h2>Preguntas frecuentes</h2>${faqHtml}</section>` : ''}

    <footer class="eeat">
      <strong>Autoría E-E-A-T</strong>
      <div>${escapeHtml(autorEeat)}</div>
      ${fuentes.length > 0 ? `<strong style="margin-top:1rem;">Fuentes y Referencias</strong><ul>${fuentesHtml}</ul>` : ''}
    </footer>
  </main>

  <script>
    (function(){
      var btn = document.getElementById('btn-speak');
      var txt = ${JSON.stringify(row.respuesta_speakable)};
      var speaking = false;
      if (!btn || !('speechSynthesis' in window)) {
        if (btn) btn.style.display = 'none';
        return;
      }
      btn.addEventListener('click', function(){
        if (speaking) {
          window.speechSynthesis.cancel();
          speaking = false;
          btn.textContent = '🔊 Escuchar';
          return;
        }
        var u = new SpeechSynthesisUtterance(txt);
        u.lang = '${escapeHtml(row.idioma || 'es-AR')}';
        u.rate = 0.96;
        u.onend = u.onerror = function(){ speaking = false; btn.textContent = '🔊 Escuchar'; };
        window.speechSynthesis.speak(u);
        speaking = true;
        btn.textContent = '⏹ Detener';
      });
    })();
  </script>
</body>
</html>`;
}

function renderEnigmasIndex(rows: EnigmaRow[], autorEeat: string): string {
  const listHtml = rows
    .map(
      (r) => `<a class="item" href="/${encodeURIComponent(r.slug)}">
        <span class="kicker">${escapeHtml(r.serie_mes)}</span>
        <h2>${escapeHtml(r.pregunta_principal)}</h2>
        <p>${escapeHtml(r.respuesta_speakable)}</p>
      </a>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Enigmas del Pasado — Fichas Speakable | The Great Puzzle Project</title>
  <meta name="description" content="Fichas rápidas de arqueología, solsticios y enigmas históricos optimizadas para lectura y voz por The Great Puzzle Project." />
  <link rel="alternate" type="application/rss+xml" title="Enigmas del Pasado RSS" href="https://audio.thegreatpuzzleproject.com/enigmas/rss.xml" />
  <style>
    body { margin:0; background:#060a08; color:#e2eae5; font-family:system-ui,-apple-system,sans-serif; line-height:1.6; }
    main { max-width:760px; margin:0 auto; padding:2.5rem 1.25rem 4rem; }
    .kicker { font-family:ui-monospace,monospace; font-size:0.74rem; letter-spacing:0.12em; text-transform:uppercase; color:#34d399; }
    h1 { color:#fff; font-size:2.2rem; margin:0.5rem 0 0.5rem; }
    .lead { color:#95a89e; margin-bottom:2rem; }
    .item { display:block; text-decoration:none; background:#0e1411; border:1px solid #1f2e26; border-radius:12px; padding:1.25rem; margin-bottom:1rem; }
    .item:hover { border-color:#34d399; }
    .item h2 { margin:0.35rem 0 0.5rem; color:#fff; font-size:1.3rem; }
    .item p { margin:0; color:#b8c7be; font-size:0.95rem; }
    footer { margin-top:2.5rem; font-size:0.82rem; color:#7c9186; border-top:1px solid #1f2e26; padding-top:1rem; }
  </style>
</head>
<body>
  <main>
    <div class="kicker">The Great Puzzle Project · Voice &amp; Audio Hub</div>
    <h1>Enigmas del Pasado</h1>
    <p class="lead">Fichas breves verificadas para lectura rápida, búsqueda por voz y podcast RSS.</p>
    ${listHtml || '<p>No hay fichas publicadas todavía.</p>'}
    <footer>${escapeHtml(autorEeat)} · <a style="color:#34d399" href="https://audio.thegreatpuzzleproject.com/enigmas/rss.xml">RSS del Podcast</a></footer>
  </main>
</body>
</html>`;
}

function renderLexiconPage(q: string, macroarea: string, rows: LexiconRow[]): string {
  const rowsHtml = rows
    .map(
      (r) => `<tr>
        <td><strong>${escapeHtml(r.Tribal_Word)}</strong></td>
        <td>${escapeHtml(r.Concept)}</td>
        <td>${escapeHtml(r.Language)}</td>
        <td><code>${escapeHtml(r.Glottocode)}</code></td>
        <td>${escapeHtml(r.Macroarea)}</td>
      </tr>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lexicon Panlingua — The Great Puzzle Project</title>
  <meta name="description" content="Consulta rápida de léxico comparado en lenguas del mundo sobre Cloudflare D1 (tgp-panlingua)." />
  <style>
    body { margin:0; background:#060a08; color:#e2eae5; font-family:system-ui,-apple-system,sans-serif; line-height:1.5; }
    main { max-width:960px; margin:0 auto; padding:2.5rem 1.25rem 4rem; }
    .kicker { font-family:ui-monospace,monospace; font-size:0.75rem; letter-spacing:0.12em; text-transform:uppercase; color:#34d399; }
    h1 { color:#fff; margin:0.4rem 0 0.5rem; }
    form { display:flex; gap:0.6rem; flex-wrap:wrap; margin:1.25rem 0 1.5rem; }
    input { flex:1; min-width:200px; background:#0e1411; color:#fff; border:1px solid #1f2e26; border-radius:8px; padding:0.6rem 0.85rem; }
    button { background:#133829; color:#a7f3d0; border:1px solid #23634a; border-radius:8px; padding:0.6rem 1.1rem; cursor:pointer; font-weight:600; }
    table { width:100%; border-collapse:collapse; font-size:0.9rem; }
    th, td { text-align:left; padding:0.6rem 0.7rem; border-bottom:1px solid #1a2620; }
    th { color:#95a89e; font-family:ui-monospace,monospace; font-size:0.75rem; text-transform:uppercase; }
    code { color:#34d399; font-size:0.82rem; }
  </style>
</head>
<body>
  <main>
    <div class="kicker">The Great Puzzle Project · Base D1 tgp-panlingua</div>
    <h1>Lexicon Panlingua</h1>
    <form method="get" action="/">
      <input type="search" name="q" value="${escapeHtml(q)}" placeholder="Buscar concepto, palabra, lengua o glottocode..." />
      <input type="text" name="macroarea" value="${escapeHtml(macroarea)}" placeholder="Macroárea (opcional, ej. South America)" style="max-width:260px" />
      <button type="submit">Consultar</button>
    </form>
    <table>
      <thead>
        <tr><th>Palabra</th><th>Concepto</th><th>Lengua</th><th>Glottocode</th><th>Macroárea</th></tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="5">Sin resultados para esa búsqueda.</td></tr>'}
      </tbody>
    </table>
  </main>
</body>
</html>`;
}

function renderGreenPuzzleIndex(rows: EnigmaRow[], autorEeat: string): string {
  const listHtml = rows
    .map(
      (r) => `<a class="field-card" href="/${encodeURIComponent(r.slug)}">
        <span class="tag">${escapeHtml(r.serie_mes)}</span>
        <h3>${escapeHtml(r.pregunta_principal)}</h3>
        <p>${escapeHtml(r.respuesta_speakable)}</p>
      </a>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>The Green Puzzle — El Gran Puzzle Natural | TGP</title>
  <meta name="description" content="Expediciones editoriales, fauna silvestre, selvas sudamericanas y crónicas sonoras de naturaleza por The Great Puzzle Project." />
  <link rel="alternate" type="application/rss+xml" title="The Green Puzzle RSS" href="https://audio.thegreatpuzzleproject.com/green-puzzle/rss.xml" />
  <style>
    :root {
      --canopy:#0d281c; --forest:#174731; --jungle:#246b46; --fern:#3c8f5c;
      --paper:#f4efe2; --khaki:#e6dcc4; --sand:#cbb991;
      --mango:#f2a900; --ochre:#df7c12; --ink:#1b241c; --muted:#4b5a4c;
    }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--paper); color:var(--ink); font-family:Georgia,'Times New Roman',serif; line-height:1.65; }
    .topbar { background:var(--canopy); color:var(--paper); border-bottom:4px solid var(--mango); padding:0.9rem 1.25rem; }
    .topbar-inner { max-width:980px; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
    .brand { display:flex; align-items:center; gap:0.75rem; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:0.82rem; letter-spacing:0.14em; text-transform:uppercase; font-weight:700; color:#fff; }
    .ng-frame { width:18px; height:24px; border:3px solid var(--mango); display:inline-block; flex-shrink:0; }
    .nav-links { display:flex; gap:0.6rem; flex-wrap:wrap; }
    .nav-links a { color:var(--khaki); text-decoration:none; font-family:ui-monospace,monospace; font-size:0.75rem; padding:0.3rem 0.65rem; border:1px solid rgba(242,169,0,0.4); border-radius:4px; }
    .nav-links a:hover { background:var(--mango); color:var(--canopy); font-weight:700; }
    .hero { background:linear-gradient(180deg, var(--canopy) 0%, var(--forest) 65%, var(--jungle) 100%); color:var(--paper); padding:2.5rem 1.25rem 3rem; }
    .hero-inner { max-width:980px; margin:0 auto; display:grid; grid-template-columns:1.15fr 1fr; gap:2rem; align-items:center; }
    @media (max-width:780px) { .hero-inner { grid-template-columns:1fr; } }
    .expedition-kicker { display:inline-block; background:var(--mango); color:var(--canopy); font-family:ui-monospace,monospace; font-size:0.72rem; font-weight:800; letter-spacing:0.12em; text-transform:uppercase; padding:0.25rem 0.6rem; border-radius:3px; margin-bottom:0.85rem; }
    h1 { margin:0 0 0.75rem; font-size:clamp(2.1rem,4.5vw,3.1rem); line-height:1.1; color:#fff; }
    .hero p { margin:0 0 1.25rem; color:var(--khaki); font-size:1.05rem; }
    .cta-row { display:flex; gap:0.75rem; flex-wrap:wrap; }
    .btn-mango { background:var(--mango); color:var(--canopy); text-decoration:none; font-family:ui-monospace,monospace; font-weight:800; font-size:0.82rem; padding:0.65rem 1.1rem; border-radius:4px; text-transform:uppercase; letter-spacing:0.06em; }
    .btn-mango:hover { background:#ffbe26; }
    .btn-ghost { border:1.5px solid var(--sand); color:var(--paper); text-decoration:none; font-family:ui-monospace,monospace; font-size:0.82rem; padding:0.62rem 1rem; border-radius:4px; }
    .btn-ghost:hover { border-color:var(--mango); color:var(--mango); }
    .photo-box { border:4px solid var(--mango); border-radius:6px; overflow:hidden; box-shadow:0 20px 45px rgba(0,0,0,0.45); background:#081710; }
    .photo-box img { width:100%; height:auto; display:block; aspect-ratio:16/10; object-fit:cover; }
    .photo-cap { background:rgba(13,40,28,0.95); padding:0.65rem 0.9rem; font-family:ui-monospace,monospace; font-size:0.72rem; color:var(--khaki); border-top:1px solid rgba(242,169,0,0.35); }
    main { max-width:980px; margin:0 auto; padding:2.5rem 1.25rem 4rem; }
    .section-head { display:flex; align-items:baseline; justify-content:space-between; border-bottom:2px solid var(--jungle); padding-bottom:0.5rem; margin-bottom:1.5rem; gap:1rem; flex-wrap:wrap; }
    .section-head h2 { margin:0; font-size:1.45rem; color:var(--canopy); }
    .section-head span { font-family:ui-monospace,monospace; font-size:0.76rem; color:var(--ochre); font-weight:700; text-transform:uppercase; letter-spacing:0.1em; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:1.15rem; }
    .field-card { display:block; text-decoration:none; background:var(--khaki); border:1px solid var(--sand); border-left:5px solid var(--jungle); border-radius:6px; padding:1.25rem; color:var(--ink); transition:transform 0.15s ease, border-color 0.15s ease; }
    .field-card:hover { transform:translateY(-2px); border-left-color:var(--ochre); }
    .field-card .tag { font-family:ui-monospace,monospace; font-size:0.72rem; text-transform:uppercase; letter-spacing:0.08em; color:var(--forest); font-weight:700; }
    .field-card h3 { margin:0.4rem 0 0.45rem; font-size:1.2rem; color:var(--canopy); }
    .field-card p { margin:0; font-size:0.93rem; color:var(--muted); }
    .swatch-strip { display:flex; height:8px; margin-top:2.5rem; border-radius:4px; overflow:hidden; }
    .swatch-strip div { flex:1; }
    footer { margin-top:1.75rem; font-family:ui-monospace,monospace; font-size:0.78rem; color:var(--muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.75rem; }
    footer a { color:var(--forest); font-weight:700; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand"><span class="ng-frame"></span> THE GREEN PUZZLE · EXPEDICIÓN NATURAL</div>
      <nav class="nav-links">
        <a href="https://audio.thegreatpuzzleproject.com/green-puzzle/rss.xml">RSS Podcast</a>
        <a href="https://audio.thegreatpuzzleproject.com/green-puzzle/alexa.xml">Alexa Briefing</a>
        <a href="https://thegreatpuzzleproject.com">Hemeroteca TGP</a>
      </nav>
    </div>
  </header>

  <section class="hero">
    <div class="hero-inner">
      <div>
        <span class="expedition-kicker">Edición de Campo · Selva &amp; Biomas Sudamericanos</span>
        <h1>El Gran Puzzle Natural</h1>
        <p>Fauna icónica, ecosistemas en tensión, historia natural y crónicas sonoras de aventura científica. Desde el <em>Chrysocyon brachyurus</em> de los esteros hasta las selvas tropicales del continente.</p>
        <div class="cta-row">
          <a class="btn-mango" href="https://audio.thegreatpuzzleproject.com/green-puzzle/rss.xml">Suscribirse por RSS</a>
          <a class="btn-ghost" href="https://thegreatpuzzleproject.com/ensayos-cinematicos/el-aguara-guazu-sudamericano">Leer Dossier Aguará Guazú</a>
        </div>
      </div>
      <figure class="photo-box" style="margin:0;">
        <img src="https://storage.thegreatpuzzleproject.com/green-puzzle/hero-aguara-guazu.jpg" alt="Aguará Guazú sudamericano en pastizal dorado" loading="eager" />
        <figcaption class="photo-cap">ESPECIE INSIGNIA · Chrysocyon brachyurus · Gran Chaco y Esteros del Iberá · Archivo HD R2</figcaption>
      </figure>
    </div>
  </section>

  <main>
    <div class="section-head">
      <h2>Bitácoras y Fichas de Naturaleza</h2>
      <span>D1 Live · Canal green-puzzle</span>
    </div>

    <div class="grid">
      ${
        listHtml ||
        `<article class="field-card">
          <span class="tag">Próximo Episodio Piloto · Fauna Sudamericana</span>
          <h3>Aguará Guazú: el espectro de los pastizales</h3>
          <p>Portada oficial 1400×1400, canal RSS PSP-1 y feed Alexa listos en Cloudflare Workers + R2. Próximamente el primer audio documental completo.</p>
        </article>
        <article class="field-card">
          <span class="tag">Expedición Selva Tropical</span>
          <h3>Corredores biológicos y memoria vegetal</h3>
          <p>Fichas breves Speakable para búsqueda por voz, Google, Siri y Alexa sobre biomas, botánica y conservación.</p>
        </article>`
      }
    </div>

    <div class="swatch-strip" aria-hidden="true">
      <div style="background:#0d281c"></div>
      <div style="background:#174731"></div>
      <div style="background:#246b46"></div>
      <div style="background:#3c8f5c"></div>
      <div style="background:#cbb991"></div>
      <div style="background:#f2a900"></div>
      <div style="background:#df7c12"></div>
    </div>

    <footer>
      <span>${escapeHtml(autorEeat)}</span>
      <span><a href="https://thegreenpuzzleproject.pages.dev">thegreenpuzzleproject.pages.dev</a> · <a href="https://storage.thegreatpuzzleproject.com/green-puzzle/portada-green-puzzle.jpg">Portada 1400×1400</a></span>
    </footer>
  </main>
</body>
</html>`;
}

function renderEthnosIndex(rows: EnigmaRow[], autorEeat: string): string {
  const listHtml = rows
    .map(
      (r) => `<a class="item" href="/${encodeURIComponent(r.slug)}">
        <span class="kicker">${escapeHtml(r.serie_mes)}</span>
        <h3>${escapeHtml(r.pregunta_principal)}</h3>
        <p>${escapeHtml(r.respuesta_speakable)}</p>
      </a>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ethnos — Culturas, Pueblos y Memoria Material | TGP</title>
  <meta name="description" content="Etnografía, pueblos originarios, lenguas vivas, textiles y oficios ancestrales por The Great Puzzle Project." />
  <link rel="alternate" type="application/rss+xml" title="Ethnos — TGP RSS" href="https://audio.thegreatpuzzleproject.com/ethnos/rss.xml" />
  <style>
    :root { --bg:#0d0a08; --surface:#17120e; --border:#33261d; --text:#f0e6d8; --muted:#b7a592; --terra:#c95c34; --gold:#dca646; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font-family:Georgia,'Times New Roman',serif; line-height:1.65; }
    main { max-width:920px; margin:0 auto; padding:2.5rem 1.25rem 4rem; }
    .hero { display:grid; grid-template-columns:1.1fr 0.9fr; gap:2rem; align-items:center; border-bottom:1px solid var(--border); padding-bottom:2.25rem; margin-bottom:2.25rem; }
    @media (max-width:760px) { .hero { grid-template-columns:1fr; } }
    .kicker { font-family:ui-monospace,monospace; font-size:0.75rem; letter-spacing:0.14em; text-transform:uppercase; color:var(--gold); }
    h1 { font-size:clamp(2.2rem,5vw,3.1rem); color:#fff; margin:0.5rem 0 0.65rem; line-height:1.1; }
    .lead { color:var(--muted); margin:0 0 1.25rem; }
    .cover { width:100%; border-radius:10px; border:2px solid var(--gold); aspect-ratio:1/1; object-fit:cover; display:block; box-shadow:0 18px 40px rgba(0,0,0,0.5); }
    .pills { display:flex; gap:0.65rem; flex-wrap:wrap; }
    .pill { text-decoration:none; font-family:ui-monospace,monospace; font-size:0.78rem; padding:0.48rem 0.9rem; border-radius:5px; border:1px solid var(--border); color:var(--text); background:var(--surface); }
    .pill.primary { background:var(--terra); border-color:var(--terra); color:#fff; font-weight:700; }
    .pill:hover { border-color:var(--gold); }
    .item { display:block; text-decoration:none; background:var(--surface); border:1px solid var(--border); border-left:4px solid var(--terra); border-radius:10px; padding:1.25rem; margin-bottom:1rem; }
    .item h3 { margin:0.35rem 0 0.4rem; color:#fff; }
    .item p { margin:0; color:var(--muted); font-size:0.95rem; }
    footer { margin-top:2.5rem; font-family:ui-monospace,monospace; font-size:0.8rem; color:var(--muted); border-top:1px solid var(--border); padding-top:1rem; }
    footer a { color:var(--gold); }
  </style>
</head>
<body>
  <main>
    <section class="hero">
      <div>
        <div class="kicker">The Great Puzzle Project · Etnografía &amp; Patrimonio</div>
        <h1>Ethnos</h1>
        <p class="lead">Pueblos del mundo, lenguas vivas, textiles, oficios ancestrales y memoria material. Conectado en tiempo real a nuestro hub de audio RSS y léxico comparado.</p>
        <div class="pills">
          <a class="pill primary" href="https://audio.thegreatpuzzleproject.com/ethnos/rss.xml">Feed RSS Podcast</a>
          <a class="pill" href="https://audio.thegreatpuzzleproject.com/ethnos/alexa.xml">Alexa Briefing</a>
          <a class="pill" href="https://lexicon.thegreatpuzzleproject.com">Lexicon Panlingua</a>
        </div>
      </div>
      <img class="cover" src="https://storage.thegreatpuzzleproject.com/ethnos/portada-ethnos.jpg" alt="Textiles andinos tejidos a mano, piedra volcánica tallada y cerámica antigua" loading="eager" />
    </section>

    <section>
      ${
        listHtml ||
        `<div class="item">
          <span class="kicker">Canal Inicializado · D1 + R2 Activos</span>
          <h3>Archivo Etnográfico en Preparación</h3>
          <p>Portada oficial 1400×1400, canal RSS PSP-1 y espacio R2 (<code>tgp-storage/ethnos/</code>) operativos. Listo para publicar las primeras crónicas sonoras y fichas Speakable.</p>
        </div>`
      }
    </section>

    <footer>${escapeHtml(autorEeat)} · <a href="https://thegreatpuzzleproject.com">Hemeroteca TGP</a></footer>
  </main>
</body>
</html>`;
}

const app = new Hono<{ Bindings: Env }>();

app.all('*', async (c) => {
  const url = new URL(c.req.url);
  const path = url.pathname;
  const host = resolveTargetHost(c.req.header('host'), url.searchParams.get('host') || undefined);
  const autorEeat =
    c.env.AUTOR_EEAT ||
    'Xavier Benítez — Profesor de historia y pensador crítico | The Great Puzzle Project';

  // ===========================================================================
  // 1. AUDIO HUB: audio.thegreatpuzzleproject.com
  // ===========================================================================
  if (host === 'audio.thegreatpuzzleproject.com' || host === 'audio') {
    if (path === '/enigmas/rss.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'enigmas' ORDER BY fecha_pub DESC LIMIT 100`
      ).all<EnigmaRow>();
      return c.body(buildPodcastRss(CHANNELS.enigmas, results || []), 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }

    if (path === '/extranas-latitudes/rss.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'extranas-latitudes' ORDER BY fecha_pub DESC LIMIT 100`
      ).all<EnigmaRow>();
      return c.body(buildPodcastRss(CHANNELS['extranas-latitudes'], results || []), 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }

    if (path === '/strange-latitudes/rss.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'strange-latitudes' ORDER BY fecha_pub DESC LIMIT 100`
      ).all<EnigmaRow>();
      return c.body(buildPodcastRss(CHANNELS['strange-latitudes'], results || []), 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }

    if (path === '/green-puzzle/rss.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'green-puzzle' ORDER BY fecha_pub DESC LIMIT 100`
      ).all<EnigmaRow>();
      return c.body(buildPodcastRss(CHANNELS['green-puzzle'], results || []), 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }

    if (path === '/ethnos/rss.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'ethnos' ORDER BY fecha_pub DESC LIMIT 100`
      ).all<EnigmaRow>();
      return c.body(buildPodcastRss(CHANNELS.ethnos, results || []), 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }

    if (path === '/green-puzzle/alexa.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'green-puzzle' ORDER BY fecha_pub DESC LIMIT 10`
      ).all<EnigmaRow>();
      return c.body(
        buildAlexaXml(results || [], {
          selfUrl: 'https://audio.thegreatpuzzleproject.com/green-puzzle/alexa.xml',
          title: 'The Green Puzzle — Flash Briefing',
          link: 'https://green.thegreatpuzzleproject.com',
          description: 'Cápsulas breves de naturaleza, selvas y fauna sudamericana por The Great Puzzle Project.',
          urnPrefix: 'urn:tgp:green-puzzle:alexa:',
        }),
        200,
        {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=600, s-maxage=900',
        }
      );
    }

    if (path === '/ethnos/alexa.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'ethnos' ORDER BY fecha_pub DESC LIMIT 10`
      ).all<EnigmaRow>();
      return c.body(
        buildAlexaXml(results || [], {
          selfUrl: 'https://audio.thegreatpuzzleproject.com/ethnos/alexa.xml',
          title: 'Ethnos — Flash Briefing',
          link: 'https://ethnos.thegreatpuzzleproject.com',
          description: 'Crónicas breves de etnografía y culturas humanas por The Great Puzzle Project.',
          urnPrefix: 'urn:tgp:ethnos:alexa:',
        }),
        200,
        {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=600, s-maxage=900',
        }
      );
    }

    if (path === '/enigmas/alexa.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'enigmas' ORDER BY fecha_pub DESC LIMIT 10`
      ).all<EnigmaRow>();
      return c.body(buildAlexaXml(results || []), 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=600, s-maxage=900',
      });
    }

    if (path === '/enigmas/alexa.json') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'enigmas' ORDER BY fecha_pub DESC LIMIT 10`
      ).all<EnigmaRow>();
      const selected = filterAlexaWindow(results || []).map((row) => ({
        uid: `urn:tgp:enigmas:alexa:${row.slug}`,
        updateDate: new Date(row.fecha_pub).toISOString(),
        titleText: row.titulo_youtube_rss,
        mainText: row.brief_alexa,
        redirectionUrl: `https://enigmas.thegreatpuzzleproject.com/${encodeURIComponent(row.slug)}`,
      }));
      return c.json(selected, 200, {
        'Cache-Control': 'public, max-age=600, s-maxage=900',
      });
    }

    if (path.startsWith('/enigmas/transcript/') && path.endsWith('.txt')) {
      const slug = decodeURIComponent(
        path.slice('/enigmas/transcript/'.length, -'.txt'.length)
      );
      const row = await c.env.DB_ENIGMAS.prepare(
        `SELECT guion_podcast FROM enigmas_fichas WHERE slug = ? LIMIT 1`
      )
        .bind(slug)
        .first<{ guion_podcast: string }>();

      if (!row) {
        return c.text('Transcript not found', 404);
      }
      return c.text(row.guion_podcast, 200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      });
    }

    return c.json({
      service: 'TGP Audio Hub',
      feeds: [
        'https://audio.thegreatpuzzleproject.com/enigmas/rss.xml',
        'https://audio.thegreatpuzzleproject.com/extranas-latitudes/rss.xml',
        'https://audio.thegreatpuzzleproject.com/strange-latitudes/rss.xml',
        'https://audio.thegreatpuzzleproject.com/green-puzzle/rss.xml',
        'https://audio.thegreatpuzzleproject.com/green-puzzle/alexa.xml',
        'https://audio.thegreatpuzzleproject.com/ethnos/rss.xml',
        'https://audio.thegreatpuzzleproject.com/ethnos/alexa.xml',
        'https://audio.thegreatpuzzleproject.com/enigmas/alexa.xml',
        'https://audio.thegreatpuzzleproject.com/enigmas/alexa.json',
      ],
    });
  }

  // ===========================================================================
  // 1B. THE GREEN PUZZLE: green.thegreatpuzzleproject.com
  // ===========================================================================
  if (host === 'green.thegreatpuzzleproject.com' || host === 'green') {
    if (path === '/robots.txt') {
      return c.text(
        `User-agent: Googlebot\nAllow: /\n\nUser-agent: Applebot\nAllow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: https://green.thegreatpuzzleproject.com/sitemap.xml\n`,
        200,
        { 'Content-Type': 'text/plain; charset=utf-8' }
      );
    }
    if (path === '/sitemap.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT slug, fecha_pub FROM enigmas_fichas WHERE canal = 'green-puzzle' ORDER BY fecha_pub DESC`
      ).all<{ slug: string; fecha_pub: string }>();
      const urls = (results || [])
        .map(
          (r) => `  <url><loc>https://green.thegreatpuzzleproject.com/${encodeURIComponent(r.slug)}</loc><lastmod>${escapeXml(r.fecha_pub.slice(0, 10))}</lastmod></url>`
        )
        .join('\n');
      return c.body(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://green.thegreatpuzzleproject.com/</loc></url>\n${urls}\n</urlset>`,
        200,
        { 'Content-Type': 'application/xml; charset=utf-8' }
      );
    }
    if (path === '/' || path === '') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'green-puzzle' ORDER BY fecha_pub DESC LIMIT 50`
      ).all<EnigmaRow>();
      return c.html(renderGreenPuzzleIndex(results || [], autorEeat), 200, {
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }
    const slug = decodeURIComponent(path.replace(/^\/+|\/+$/g, ''));
    const row = await c.env.DB_ENIGMAS.prepare(
      `SELECT * FROM enigmas_fichas WHERE slug = ? AND canal = 'green-puzzle' LIMIT 1`
    )
      .bind(slug)
      .first<EnigmaRow>();
    if (!row) {
      return c.html(renderGreenPuzzleIndex([], autorEeat), 404);
    }
    return c.html(renderEnigmaPage(row, autorEeat), 200, {
      'Cache-Control': 'public, max-age=1800, s-maxage=3600',
    });
  }

  // ===========================================================================
  // 1C. ETHNOS: ethnos.thegreatpuzzleproject.com
  // ===========================================================================
  if (host === 'ethnos.thegreatpuzzleproject.com' || host === 'ethnos') {
    if (path === '/robots.txt') {
      return c.text(
        `User-agent: Googlebot\nAllow: /\n\nUser-agent: Applebot\nAllow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: https://ethnos.thegreatpuzzleproject.com/sitemap.xml\n`,
        200,
        { 'Content-Type': 'text/plain; charset=utf-8' }
      );
    }
    if (path === '/sitemap.xml') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT slug, fecha_pub FROM enigmas_fichas WHERE canal = 'ethnos' ORDER BY fecha_pub DESC`
      ).all<{ slug: string; fecha_pub: string }>();
      const urls = (results || [])
        .map(
          (r) => `  <url><loc>https://ethnos.thegreatpuzzleproject.com/${encodeURIComponent(r.slug)}</loc><lastmod>${escapeXml(r.fecha_pub.slice(0, 10))}</lastmod></url>`
        )
        .join('\n');
      return c.body(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://ethnos.thegreatpuzzleproject.com/</loc></url>\n${urls}\n</urlset>`,
        200,
        { 'Content-Type': 'application/xml; charset=utf-8' }
      );
    }
    if (path === '/' || path === '') {
      const { results } = await c.env.DB_ENIGMAS.prepare(
        `SELECT * FROM enigmas_fichas WHERE canal = 'ethnos' ORDER BY fecha_pub DESC LIMIT 50`
      ).all<EnigmaRow>();
      return c.html(renderEthnosIndex(results || [], autorEeat), 200, {
        'Cache-Control': 'public, max-age=900, s-maxage=1800',
      });
    }
    const slug = decodeURIComponent(path.replace(/^\/+|\/+$/g, ''));
    const row = await c.env.DB_ENIGMAS.prepare(
      `SELECT * FROM enigmas_fichas WHERE slug = ? AND canal = 'ethnos' LIMIT 1`
    )
      .bind(slug)
      .first<EnigmaRow>();
    if (!row) {
      return c.html(renderEthnosIndex([], autorEeat), 404);
    }
    return c.html(renderEnigmaPage(row, autorEeat), 200, {
      'Cache-Control': 'public, max-age=1800, s-maxage=3600',
    });
  }

  // ===========================================================================
  // 2. LEXICON HUB: lexicon.thegreatpuzzleproject.com (D1: tgp-panlingua)
  // ===========================================================================
  if (host === 'lexicon.thegreatpuzzleproject.com' || host === 'lexicon') {
    if (path === '/robots.txt') {
      return c.text(
        `User-agent: Googlebot\nAllow: /\n\nUser-agent: Applebot\nAllow: /\n\nUser-agent: *\nAllow: /\n`,
        200,
        { 'Content-Type': 'text/plain; charset=utf-8' }
      );
    }

    const q = (url.searchParams.get('q') || '').trim();
    const macroarea = (url.searchParams.get('macroarea') || '').trim();
    const rawLimit = Number(url.searchParams.get('limit') || '25');
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 25, 1), 50);

    let rows: LexiconRow[] = [];
    if (q && macroarea) {
      const like = `%${q}%`;
      const res = await c.env.DB_PANLINGUA.prepare(
        `SELECT Language, Glottocode, Macroarea, Latitude, Longitude, Concept, Tribal_Word
         FROM lexico_periferico
         WHERE Macroarea LIKE ? AND (Concept LIKE ? OR Tribal_Word LIKE ? OR Language LIKE ? OR Glottocode LIKE ?)
         LIMIT ?`
      )
        .bind(`%${macroarea}%`, like, like, like, like, limit)
        .all<LexiconRow>();
      rows = res.results || [];
    } else if (q) {
      const like = `%${q}%`;
      const res = await c.env.DB_PANLINGUA.prepare(
        `SELECT Language, Glottocode, Macroarea, Latitude, Longitude, Concept, Tribal_Word
         FROM lexico_periferico
         WHERE Concept LIKE ? OR Tribal_Word LIKE ? OR Language LIKE ? OR Glottocode LIKE ?
         LIMIT ?`
      )
        .bind(like, like, like, like, limit)
        .all<LexiconRow>();
      rows = res.results || [];
    } else if (macroarea) {
      const res = await c.env.DB_PANLINGUA.prepare(
        `SELECT Language, Glottocode, Macroarea, Latitude, Longitude, Concept, Tribal_Word
         FROM lexico_periferico
         WHERE Macroarea LIKE ?
         LIMIT ?`
      )
        .bind(`%${macroarea}%`, limit)
        .all<LexiconRow>();
      rows = res.results || [];
    } else {
      const res = await c.env.DB_PANLINGUA.prepare(
        `SELECT Language, Glottocode, Macroarea, Latitude, Longitude, Concept, Tribal_Word
         FROM lexico_periferico
         LIMIT ?`
      )
        .bind(limit)
        .all<LexiconRow>();
      rows = res.results || [];
    }

    if (path === '/api/search') {
      return c.json(
        { count: rows.length, limit, q, macroarea, results: rows },
        200,
        { 'Cache-Control': 'public, max-age=1800, s-maxage=3600' }
      );
    }

    return c.html(renderLexiconPage(q, macroarea, rows), 200, {
      'Cache-Control': 'public, max-age=1800, s-maxage=3600',
    });
  }

  // ===========================================================================
  // 3. ENIGMAS HUB (default): enigmas.thegreatpuzzleproject.com
  // ===========================================================================
  if (path === '/robots.txt') {
    const robots = [
      'User-agent: Googlebot',
      'Allow: /',
      '',
      'User-agent: Applebot',
      'Allow: /',
      '',
      'User-agent: *',
      'Allow: /',
      '',
      'Sitemap: https://enigmas.thegreatpuzzleproject.com/sitemap.xml',
    ].join('\n');
    return c.text(robots, 200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    });
  }

  if (path === '/sitemap.xml') {
    const { results } = await c.env.DB_ENIGMAS.prepare(
      `SELECT slug, fecha_pub FROM enigmas_fichas ORDER BY fecha_pub DESC`
    ).all<{ slug: string; fecha_pub: string }>();

    const urls = (results || [])
      .map(
        (r) => `  <url>
    <loc>https://enigmas.thegreatpuzzleproject.com/${encodeURIComponent(r.slug)}</loc>
    <lastmod>${escapeXml(r.fecha_pub.slice(0, 10))}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
  </url>`
      )
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://enigmas.thegreatpuzzleproject.com/</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
${urls}
</urlset>`;

    return c.body(xml, 200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    });
  }

  if (path === '/' || path === '') {
    const { results } = await c.env.DB_ENIGMAS.prepare(
      `SELECT * FROM enigmas_fichas ORDER BY fecha_pub DESC LIMIT 50`
    ).all<EnigmaRow>();
    return c.html(renderEnigmasIndex(results || [], autorEeat), 200, {
      'Cache-Control': 'public, max-age=900, s-maxage=1800',
    });
  }

  const slug = decodeURIComponent(path.replace(/^\/+|\/+$/g, ''));
  const row = await c.env.DB_ENIGMAS.prepare(
    `SELECT * FROM enigmas_fichas WHERE slug = ? LIMIT 1`
  )
    .bind(slug)
    .first<EnigmaRow>();

  if (!row) {
    return c.html(
      `<!DOCTYPE html><html lang="es-AR"><head><meta charset="UTF-8"><title>Ficha no encontrada</title></head><body style="background:#060a08;color:#e2eae5;font-family:system-ui;padding:3rem;text-align:center;"><h1>404 · Ficha no encontrada</h1><p><a style="color:#34d399" href="/">Volver a Enigmas del Pasado</a></p></body></html>`,
      404
    );
  }

  return c.html(renderEnigmaPage(row, autorEeat), 200, {
    'Cache-Control': 'public, max-age=1800, s-maxage=3600',
  });
});

export default app;
