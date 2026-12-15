// src/lib/estudio-core.ts
// Núcleo privado del Estudio Conversacional TGP (/estudio)
// - Blindaje Zero Trust + PIN maestro (cero claves expuestas en el navegador)
// - Esquema maestro de los 7 bloques JSON (A–G) en Cloudflare D1 (tgp-bento-graph)
// - Selector de 3 marchas de modelo (Borrador / Estudio / Tratado) + fallback automático

import { env as cfEnv } from 'cloudflare:workers';

export const AUTHORIZED_ESTUDIO_EMAILS = new Set([
  'ygnatiux@gmail.com',
  'thegreatpuzzleproject@gmail.com',
  'thegreatpuzzlehistory@gmail.com',
  'contacto@thegreatpuzzleproject.com',
]);

export const ESTUDIO_MASTER_PIN = '2771';
export const R2_PUBLIC_BASE = 'https://storage.thegreatpuzzleproject.com';

export type MarchaModelo = 'borrador' | 'estudio' | 'tratado';
export type ThinkingNivel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';

export interface PiezaMaestraRow {
  id: string;
  slug: string;
  coleccion: string;
  estado: 'borrador' | 'listo_para_producir' | 'publicado' | 'archivado';
  titulo: string;
  subtitulo: string | null;
  imagen_principal_id: string | null;
  galeria_ids_json: string | null;
  cuerpo_markdown: string;
  frontmatter_json: string;
  aparato_critico_json: string | null;
  schema_jsonld: string | null;
  bloque_audio_rss_json: string | null;
  bloque_remotion_json: string | null;
  bloque_veo_flow_json: string | null;
  estado_canales_json: string;
  actualizado_en: string;
  publicado_en: string | null;
}

export interface HiloChatRow {
  id: string;
  pieza_id: string;
  rol: 'usuario' | 'asistente' | 'herramienta';
  modelo_usado: string | null;
  marcha: string | null;
  contenido: string;
  creado_en: string;
}

export function getRuntimeEnv(locals: any): Record<string, any> {
  const runtimeEnv = locals?.runtime?.env;
  const procEnv = typeof process !== 'undefined' ? process.env : undefined;
  return new Proxy({} as Record<string, any>, {
    get(_target, prop: string) {
      if (cfEnv && (cfEnv as any)[prop] !== undefined) return (cfEnv as any)[prop];
      if (runtimeEnv && runtimeEnv[prop] !== undefined) return runtimeEnv[prop];
      if (procEnv && procEnv[prop] !== undefined) return procEnv[prop];
      return undefined;
    },
  });
}

export function isEstudioAuthorized(request: Request, cookies?: any): boolean {
  if (import.meta.env.DEV) return true;

  const cfEmail = request.headers.get('cf-access-authenticated-user-email');
  if (cfEmail && AUTHORIZED_ESTUDIO_EMAILS.has(cfEmail.trim().toLowerCase())) {
    return true;
  }

  const url = new URL(request.url);
  const queryPin = url.searchParams.get('pin') || url.searchParams.get('auth') || '';
  const headerPin = request.headers.get('x-estudio-pin') || '';
  const cookiePin = cookies?.get?.('tgp_pin')?.value || '';

  return (
    queryPin === ESTUDIO_MASTER_PIN ||
    headerPin === ESTUDIO_MASTER_PIN ||
    cookiePin === ESTUDIO_MASTER_PIN
  );
}

export function slugifyTitulo(texto: string): string {
  return (
    texto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || `pieza-${Date.now().toString(36)}`
  );
}

export function buildInitialPiece(params: {
  titulo?: string;
  subtitulo?: string;
  coleccion?: string;
}) {
  const id = `pz_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const titulo = (params.titulo || 'Nuevo borrador en Estudio TGP').trim();
  const subtitulo = (params.subtitulo || '').trim();
  const coleccion = (params.coleccion || 'ensayos-cinematicos').trim();
  const slug = `${slugifyTitulo(titulo)}-${id.slice(-4)}`;
  const today = new Date().toISOString().slice(0, 10);

  const frontmatter = {
    title: titulo,
    subtitle: subtitulo,
    collection: coleccion,
    publishDate: today,
    author: 'Xavier Benítez',
    heroImage: '',
    bentoHub: {
      era: '',
      rangoAnios: [0, 0],
      ejeTematico: '',
      prioridadVisual: 'estandar',
    },
    readingTimeMin: 5,
    syncKeystatic: true,
  };

  const aparatoCritico = {
    anclajeEspacioTemporal: {
      periodo: '',
      datacion: '',
      lugares: [],
    },
    etimologias: [],
    fuentes: [],
  };

  const schemaJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ScholarlyArticle',
        '@id': `https://thegreatpuzzleproject.com/${coleccion}/${slug}#article`,
        headline: titulo,
        inLanguage: 'es-AR',
        datePublished: today,
        author: {
          '@type': 'Person',
          '@id': 'https://thegreatpuzzleproject.com/#xavier-benitez',
          name: 'Xavier Benítez',
          jobTitle: 'Historiador de las ideas y profesor',
        },
        publisher: {
          '@type': 'Organization',
          '@id': 'https://thegreatpuzzleproject.com/#tgp',
          name: 'The Great Puzzle Project',
        },
        about: [],
        citation: [],
      },
    ],
  };

  const bloqueAudioRss = {
    estadoAudio: 'pendiente',
    guionOral: '',
    pausasYEnfasis: 'Tono documental sobrio, voseo rioplatense, pausa tras apertura.',
    proveedorVoz: 'google_tts',
    voiceId: 'es-ES-Studio-F',
    ttsConfig: { speakingRate: 0.96, pitch: -1.0, format: 'MP3' },
    rssMetadata: {
      tituloEpisodio: titulo,
      r2AudioUrl: '',
      mimeType: 'audio/mpeg',
      duracionSegundos: 0,
      tamanoBytes: 0,
      capitulos: [],
    },
  };

  const bloqueRemotion = {
    composicion: 'TgpEnsayoVertical',
    formato: '9:16',
    fps: 30,
    pistaAudioR2: '',
    escenas: [],
    renderResultadoR2: null,
  };

  const bloqueVeoFlow = {
    estiloGlobal:
      'Fotografía documental 35mm, luz natural, grano fino, realismo arqueológico sobrio, sin efectos fantásticos ni estética New Age',
    planos: [],
  };

  const estadoCanales = {
    webAstro: { estado: 'pendiente', fecha: null },
    rssAudio: { estado: 'pendiente', fecha: null },
    remotion: { estado: 'pendiente', jobId: null },
    veoFlow: { estado: 'pendiente', fecha: null },
    keystaticRespaldo: { estado: 'pendiente', commitSha: null },
  };

  return {
    id,
    slug,
    coleccion,
    estado: 'borrador' as const,
    titulo,
    subtitulo,
    imagen_principal_id: null,
    galeria_ids_json: '[]',
    cuerpo_markdown: `# ${titulo}\n\n*Comenzá a pelotear en el copiloto derecho o escribí /estructurar para armar la apertura por anomalía material.*`,
    frontmatter_json: JSON.stringify(frontmatter, null, 2),
    aparato_critico_json: JSON.stringify(aparatoCritico, null, 2),
    schema_jsonld: JSON.stringify(schemaJsonLd, null, 2),
    bloque_audio_rss_json: JSON.stringify(bloqueAudioRss, null, 2),
    bloque_remotion_json: JSON.stringify(bloqueRemotion, null, 2),
    bloque_veo_flow_json: JSON.stringify(bloqueVeoFlow, null, 2),
    estado_canales_json: JSON.stringify(estadoCanales, null, 2),
  };
}

export function resolveMarchaConfig(
  env: Record<string, any>,
  marcha: MarchaModelo,
  estudioThinking: 'MEDIUM' | 'HIGH' = 'MEDIUM'
) {
  const mBorrador = (env.MODEL_BORRADOR || 'gemini-3.5-flash-lite').trim();
  const mEstudio = (env.MODEL_ESTUDIO || 'gemini-4-hydrogen').trim();
  const mTratado = (env.MODEL_TRATADO || 'gemini-4-neon').trim();

  if (marcha === 'borrador') {
    return {
      primary: mBorrador,
      thinkingLevel: 'minimal' as const,
      fallbacks: [mBorrador],
    };
  }
  if (marcha === 'tratado') {
    return {
      primary: mTratado,
      thinkingLevel: 'high' as const,
      fallbacks: [mTratado, 'gemini-3.1-pro-preview', mBorrador],
    };
  }
  return {
    primary: mEstudio,
    thinkingLevel: estudioThinking === 'HIGH' ? ('high' as const) : ('medium' as const),
    fallbacks: [mEstudio, 'gemini-3.1-pro-preview', mBorrador],
  };
}

export async function callGeminiEstudioProxy(
  env: Record<string, any>,
  marcha: MarchaModelo,
  estudioThinking: 'MEDIUM' | 'HIGH',
  systemInstruction: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  expectJson = false
) {
  const apiKey = (env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no configurada en el entorno del Worker.');
  }

  const cfg = resolveMarchaConfig(env, marcha, estudioThinking);
  const tried: string[] = [];
  let lastErr = '';

  for (const model of cfg.fallbacks) {
    const isLite = /flash-lite/i.test(model);
    const thinkingLevel = cfg.thinkingLevel === 'minimal' && !isLite ? 'low' : cfg.thinkingLevel;

    const generationConfig: Record<string, any> = {
      thinkingConfig: { thinkingLevel },
    };
    if (expectJson) {
      generationConfig.responseMimeType = 'application/json';
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig,
      }),
    });

    if (res.ok) {
      const data: any = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return {
        text,
        modelUsed: model,
        fallbackUsed: tried.length > 0,
        triedFailed: tried,
      };
    }

    lastErr = await res.text().catch(() => `HTTP ${res.status}`);
    if (res.status === 404 || /not_found|not found|deprecated/i.test(lastErr)) {
      tried.push(model);
      continue;
    }
    throw new Error(`Gemini (${model}) HTTP ${res.status}: ${lastErr.slice(0, 240)}`);
  }

  throw new Error(`Modelos agotados (${tried.join(', ')}): ${lastErr.slice(0, 240)}`);
}
