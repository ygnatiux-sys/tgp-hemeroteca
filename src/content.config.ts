import { defineCollection } from 'astro:content';
import { z } from 'astro:schema';
import { glob } from 'astro/loaders';
console.log("[CONFIG] Cargando configuración de contenido...");

const ensayos = defineCollection({
  // Astro 6 Content Layer: carga los metadatos JSON de cada post
  loader: glob({ 
    pattern: "**/index.json", 
    base: "src/content/ensayos" 
  }),
  schema: z.object({
    title: z.string().optional().catch("Sin Título"),
    volanta: z.string().optional().nullable().catch(null),
    draft: z.boolean().default(false),
    date: z.string().optional().nullable().catch(null),
    category: z.string().optional().nullable().catch("Ensayo"),
    themeColor: z.string().optional().nullable().default('british-green'),
    // Acepta ImageMetadata (local) o string URL externa (Wikimedia/IA) — resolveEssayImage() maneja ambos
    coverImage: z.any().optional().nullable().catch(null),
    videoBg: z.string().optional().nullable().catch(null),
    excerpt: z.string().optional().nullable().catch("Sin descripción disponible."),
    dek: z.string().optional().nullable().catch(null),
    sitioGeohistorico: z.string().optional().nullable().catch(null),
    publicarConImagen: z.boolean().default(true),
    generador: z.string().optional().default(''),
    generadorTexto: z.string().optional().nullable().catch(null),
    generadorImagen: z.string().optional().nullable().catch(null),
    notasInvestigador: z.string().optional().nullable().catch(null),
    spotifyLink: z.string().optional().nullable().catch(null),
    youtubeLink: z.string().optional().nullable().catch(null),
  })
});

const ensayosContent = defineCollection({
  // Cargamos los archivos .mdoc como colección de contenido nativa de Markdoc
  loader: glob({ 
    pattern: "**/content.mdoc", 
    base: "src/content/ensayos" 
  }),
});

const direccionArte = defineCollection({
  loader: glob({ 
    pattern: "**/index.json", 
    base: "src/content/estilos-visuales" 
  }),
  schema: z.object({
    nombre: z.string().optional().catch(""),
    constructorEstilo: z.object({
      conceptoBase: z.string().optional().nullable().default(""),
      sujetoIA: z.string().optional().nullable().default(""),
      lineaEditorial: z.string().optional().nullable().default("archivo-museo"),
      usarManuales: z.boolean().optional().default(false),
      overrideCamara: z.string().optional().nullable().catch(""),
      overrideIluminacion: z.string().optional().nullable().catch(""),
      overrideColor: z.string().optional().nullable().catch(""),
      imagenBase64: z.string().optional().nullable().catch(""),
      // Retrocompatibilidad con campos legacy
      camara: z.string().optional().nullable().catch(""),
      iluminacion: z.string().optional().nullable().catch(""),
      color: z.string().optional().nullable().catch(""),
      estetica: z.string().optional().nullable().catch(""),
    }).optional().catch({
      conceptoBase: "",
      sujetoIA: "",
      lineaEditorial: "archivo-museo",
      usarManuales: false,
      overrideCamara: "",
      overrideIluminacion: "",
      overrideColor: "",
      imagenBase64: ""
    })
  })
});

const georreferencias = defineCollection({
  loader: glob({ 
    pattern: "**/index.json", 
    base: "src/content/georreferencias" 
  }),
  schema: z.object({
    title: z.string().optional().catch("Sin Título"),
    sitioGeohistorico: z.string().optional().nullable().catch(null),
    volantaHook: z.string().optional().nullable().catch(null),
    saberMasDato: z.string().optional().nullable().catch(null),
    draft: z.boolean().default(false),
    date: z.string().optional().nullable().catch(null),
    category: z.string().optional().nullable().default("Arqueosemiótica"),
    publicarConImagen: z.boolean().default(true),
    // Acepta ImageMetadata (local) o string URL externa (Wikimedia/IA)
    coverImage: z.any().optional().nullable().catch(null),
    bancoImagenesWikimedia: z.string().optional().nullable().catch(null),
    excerpt: z.string().optional().nullable().catch("Sin descripción disponible."),
    dek: z.string().optional().nullable().catch(null),
    generadorGeoref: z.string().optional().nullable().catch(null),
  })
});

const georreferenciasContent = defineCollection({
  loader: glob({ 
    pattern: "**/content.mdoc", 
    base: "src/content/georreferencias" 
  }),
});

const arquetiposGlobales = defineCollection({
  loader: glob({ 
    pattern: "**/index.json", 
    base: "src/content/arquetipos-globales" 
  }),
  schema: z.object({
    title: z.string().optional().catch("Sin Título"),
    volanta: z.string().optional().nullable().catch(null),
    draft: z.boolean().default(false),
    date: z.string().optional().nullable().catch(null),
    category: z.string().optional().nullable().catch("Arquetipos Globales"),
    themeColor: z.string().optional().nullable().default('rust-orange'),
    // Acepta ImageMetadata (local) o string URL externa (Wikimedia/IA) — resolveEssayImage() maneja ambos
    coverImage: z.any().optional().nullable().catch(null),
    videoBg: z.string().optional().nullable().catch(null),
    excerpt: z.string().optional().nullable().catch("Sin descripción disponible."),
    dek: z.string().optional().nullable().catch(null),
    sitioGeohistorico: z.string().optional().nullable().catch(null),
    publicarConImagen: z.boolean().default(true),
    generador: z.string().optional().default(''),
    generadorTexto: z.string().optional().nullable().catch(null),
    bancoImagenesWikimedia: z.string().optional().nullable().catch(null),
    generadorImagen: z.string().optional().nullable().catch(null),
    notasInvestigador: z.string().optional().nullable().catch(null),
    spotifyLink: z.string().optional().nullable().catch(null),
    youtubeLink: z.string().optional().nullable().catch(null),
  })
});

const arquetiposGlobalesContent = defineCollection({
  loader: glob({ 
    pattern: "**/content.mdoc", 
    base: "src/content/arquetipos-globales" 
  }),
});

const ensayosCinematicos = defineCollection({
  loader: glob({ 
    pattern: "**/index.json", 
    base: "src/content/ensayos-cinematicos" 
  }),
  schema: z.object({
    title: z.string().optional().catch("Sin Título"),
    atmosfera: z.any().optional().default('obsidiana'),
    // Acepta ImageMetadata (local) o string URL externa (Wikimedia/IA)
    coverImage: z.any().optional().nullable().catch(null),
    gallery: z.array(z.any()).optional().default([]),
    generadorTexto: z.string().optional().nullable().catch(null),
    excerpt: z.string().optional().nullable().catch(null),
    dek: z.string().optional().nullable().catch(null),
    date: z.string().optional().nullable().catch(null),
  })
});

const ensayosCinematicosContent = defineCollection({
  loader: glob({ 
    pattern: "**/content.mdoc", 
    base: "src/content/ensayos-cinematicos" 
  }),
});

const notas = defineCollection({
  loader: glob({ 
    pattern: "**/*.{md,mdx}", 
    base: "src/content/notas" 
  }),
  schema: z.object({
    title: z.string().optional().catch("Sin Título"),
    image: z.string().optional().nullable().catch(null),
    date: z.coerce.date().optional().nullable().catch(null),
    category: z.string().optional().default("Notas de Cuaderno"),
    excerpt: z.string().optional().catch("Nota y registro de cuaderno de campo."),
  }),
});

const ediciones = defineCollection({
  // Fichas livianas Zero-Bloat (.json o .md ~1 KB) sin binarios en Git; soporta informes/ o ediciones/
  loader: glob({
    pattern: "{ediciones/**/*.{json,md},informes/edicion-*.{json,md}}",
    base: "src/content",
  }),
  schema: z.object({
    title: z.string(),
    subtitle: z.string().optional().nullable().default(""),
    issueNumber: z.number().int().nonnegative().default(1),
    editorialLine: z.enum(["official", "alternative"]).default("alternative"),
    coverUrl: z.string(),
    pdfA4Url: z.string().optional().nullable().default(null),
    pdfA5Url: z.string().optional().nullable().default(null),
    epubUrl: z.string().optional().nullable().default(null),
    pages: z.number().int().positive().optional().default(24),
    publishedAt: z.string(),
  }),
});

const hemerotecaMd = defineCollection({
  // Formato editorial 2027 en Markdown puro (.md), 100 % retrocompatible con Keystatic y Pandoc/Typst
  loader: glob({
    pattern: "**/*.md",
    base: "src/content/hemeroteca",
  }),
  schema: z.object({
    titulo: z.string().optional(),
    title: z.string().optional(),
    subtitulo: z.string().optional().nullable().default(null),
    subtitle: z.string().optional().nullable().default(null),
    fecha: z.coerce.string().optional().nullable().default(null),
    date: z.coerce.string().optional().nullable().default(null),
    campo_semantico: z.string().optional().nullable().default(null),
    formato: z.string().optional().nullable().default(null),
    tiempo_lectura: z.string().optional().nullable().default(null),
    ficha: z
      .object({
        epoca: z.string().optional().nullable(),
        lugar: z.string().optional().nullable(),
        coordenadas: z.string().optional().nullable(),
        objeto_central: z.string().optional().nullable(),
      })
      .optional()
      .nullable(),
    audio: z
      .object({
        url: z.string(),
        duracion: z.string().optional().nullable(),
        voz: z.string().optional().nullable(),
      })
      .optional()
      .nullable(),
    escenas: z
      .array(
        z.object({
          fig: z.string(),
          imagen: z.string(),
          alt: z.string().optional().default(""),
          foco: z.string().optional().default("50% 50%"),
          zoom: z.number().optional().default(1.12),
          tiempo_audio: z.number().optional().nullable(),
          titulo_corto: z.string(),
          cartela: z.string(),
        })
      )
      .optional()
      .default([]),
    tension: z
      .object({
        consenso: z.string(),
        hipotesis_tgp: z.string(),
      })
      .optional()
      .nullable(),
    hitos: z
      .array(
        z.object({
          fecha: z.string(),
          etiqueta: z.string(),
        })
      )
      .optional()
      .default([]),
  }),
});

export const collections = {
  ensayos,
  ensayosContent,
  direccionArte,
  georreferencias,
  georreferenciasContent,
  arquetiposGlobales,
  arquetiposGlobalesContent,
  ensayosCinematicos,
  ensayosCinematicosContent,
  notas,
  ediciones,
  hemerotecaMd,
};
