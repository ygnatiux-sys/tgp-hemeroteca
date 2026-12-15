import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../lib/estudio-core';

export const prerender = false;

function escapeXml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = async ({ locals }) => {
  let dynamicItemsXml = '';

  try {
    const env = getRuntimeEnv(locals);
    const db = env.BENTO_DB;
    if (db) {
      const res = await db
        .prepare(
          `SELECT id, slug, coleccion, titulo, subtitulo, cuerpo_markdown, frontmatter_json, bloque_audio_rss_json, publicado_en
           FROM piezas_maestras
           WHERE bloque_audio_rss_json LIKE '%"r2AudioUrl":"https://%'
           ORDER BY COALESCE(publicado_en, actualizado_en) DESC
           LIMIT 30`
        )
        .all();

      const rows = (res.results || []) as any[];
      dynamicItemsXml = rows
        .map((row, idx) => {
          let audio: any = {};
          let fm: any = {};
          try {
            audio = JSON.parse(row.bloque_audio_rss_json || '{}');
          } catch {}
          try {
            fm = JSON.parse(row.frontmatter_json || '{}');
          } catch {}

          const meta = audio?.rssMetadata || {};
          if (!meta.r2AudioUrl) return '';
          const epNum = rows.length - idx + 1;
          const title = escapeXml(meta.tituloEpisodio || row.titulo || 'Episodio TGP');
          const link = `https://thegreatpuzzleproject.com/hemeroteca/${encodeURIComponent(row.slug)}/`;
          const pubDate = new Date(row.publicado_en || Date.now()).toUTCString();
          const desc = escapeXml(row.subtitulo || fm.subtitle || String(row.cuerpo_markdown || '').slice(0, 260));
          const cover = escapeXml(fm.heroImage || 'https://storage.thegreatpuzzleproject.com/enigmas-rss/portada-enigmas.jpg');
          const length = Number(meta.tamanoBytes) || 512000;
          const duration = Number(meta.duracionSegundos) || 120;

          return `
    <item>
      <title>${title}</title>
      <itunes:title>${title}</itunes:title>
      <itunes:episodeType>full</itunes:episodeType>
      <itunes:episode>${epNum}</itunes:episode>
      <itunes:season>1</itunes:season>
      <pubDate>${pubDate}</pubDate>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <description>${desc}</description>
      <enclosure url="${escapeXml(meta.r2AudioUrl)}" length="${length}" type="${escapeXml(meta.mimeType || 'audio/mpeg')}" />
      <itunes:image href="${cover}" />
      <itunes:duration>${duration}</itunes:duration>
      <itunes:explicit>false</itunes:explicit>
    </item>`;
        })
        .filter(Boolean)
        .join('\n');
    }
  } catch {
    // Si D1 no responde momentáneamente, servimos el episodio fundacional intacto
  }

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <atom:link href="https://thegreatpuzzleproject.com/rss.xml" rel="self" type="application/rss+xml" />
    <title>Enigmas del Pasado</title>
    <link>https://thegreatpuzzleproject.com</link>
    <language>es-AR</language>
    <copyright>© 2026 The Great Puzzle Project</copyright>
    <podcast:guid>e8da89ac-c98f-5c63-a1f3-0e5910b988b2</podcast:guid>
    <podcast:locked owner="contact@thegreatpuzzleproject.com">no</podcast:locked>
    <itunes:author>Xavier Benítez</itunes:author>
    <description>Serie documental en audio y fichas epistémicas breves sobre arqueología, solsticios, anomalías materiales y calendarios ancestrales. Producido por The Great Puzzle Project.</description>
    <itunes:type>episodic</itunes:type>
    <itunes:owner>
      <itunes:name>The Great Puzzle Project</itunes:name>
      <itunes:email>contact@thegreatpuzzleproject.com</itunes:email>
    </itunes:owner>
    <itunes:image href="https://storage.thegreatpuzzleproject.com/enigmas-rss/portada-enigmas.jpg" />
    <itunes:category text="History" />
    <itunes:category text="Science" />
    <itunes:explicit>false</itunes:explicit>
${dynamicItemsXml}
    <!-- Episodio 1 Fundacional: Newgrange -->
    <item>
      <title>Newgrange y el solsticio de invierno: el corredor neolítico de Irlanda</title>
      <itunes:title>Newgrange y el solsticio de invierno: el corredor neolítico de Irlanda</itunes:title>
      <itunes:episodeType>full</itunes:episodeType>
      <itunes:episode>1</itunes:episode>
      <itunes:season>1</itunes:season>
      <pubDate>Tue, 01 Dec 2026 00:00:00 GMT</pubDate>
      <link>https://thegreatpuzzleproject.com/que-es-newgrange</link>
      <guid isPermaLink="true">https://thegreatpuzzleproject.com/que-es-newgrange</guid>
      <description>Newgrange es un monumento funerario neolítico ubicado en el condado de Meath, en Irlanda, construido alrededor del año tres mil doscientos antes de Cristo. Es célebre porque su corredor de piedra fue alineado con precisión para que el sol del solsticio de invierno ilumine su cámara interior durante diecisiete minutos.</description>
      <content:encoded><![CDATA[<p>Newgrange es un monumento funerario neolítico ubicado en el condado de Meath, en Irlanda, construido alrededor del año 3200 a.C. Es célebre porque su corredor de piedra fue alineado con precisión para que el sol del solsticio de invierno ilumine su cámara interior durante 17 minutos.</p><p>Durante siglos, la colina cubierta de hierba alimentó leyendas e hipótesis de todo tipo. La mitología irlandesa medieval la llamó la morada de los Tuatha Dé Danann. Las excavaciones dirigidas por Michael O'Kelly entre 1962 y 1975 demostraron que las primeras comunidades agrícolas ya organizaban el calendario, la muerte y el poder a través de la arquitectura.</p>]]></content:encoded>
      <enclosure url="https://storage.thegreatpuzzleproject.com/enigmas-rss/001-newgrange.mp3" length="796992" type="audio/mpeg" />
      <itunes:image href="https://storage.thegreatpuzzleproject.com/enigmas-rss/001-newgrange.jpg" />
      <itunes:duration>100</itunes:duration>
      <itunes:explicit>false</itunes:explicit>
    </item>
  </channel>
</rss>`;

  return new Response(rssXml.trim(), {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=600, s-maxage=3600',
    },
  });
};
