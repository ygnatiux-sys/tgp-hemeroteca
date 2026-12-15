// src/components/estudio/pieles-config.ts
// Catálogo cerrado de las 7 Pieles Editoriales del Estudio TGP (/estudio)
// Cero nombres .html, cero "v3.0", cero "Copiar Código", sin Blogger Gold.

export type PielEditorialId =
  | 'vitrina-bento'
  | 'dark-academia'
  | 'cinematic-dark'
  | 'broken-editorial'
  | 'papel-archivo'
  | 'scrollytelling-cartografico'
  | 'dossier-museografico';

export interface PielEditorialMeta {
  id: PielEditorialId;
  nombre: string;
  grupo: 'clasica' | 'nueva';
  resumen: string;
}

export const PIELES_EDITORIALES: PielEditorialMeta[] = [
  {
    id: 'vitrina-bento',
    nombre: 'Vitrina Modular (Bento)',
    grupo: 'clasica',
    resumen: 'Grilla modular oscura con portada, anclaje temporal y etimologías en bloques',
  },
  {
    id: 'dark-academia',
    nombre: 'Dark Academia',
    grupo: 'clasica',
    resumen: 'Carbón reposado, oro viejo y tipografía serif de archivo',
  },
  {
    id: 'cinematic-dark',
    nombre: 'Cinematic Dark',
    grupo: 'clasica',
    resumen: 'Hero full-bleed monumental y ritmo amplio de dossier',
  },
  {
    id: 'broken-editorial',
    nombre: 'Broken Editorial',
    grupo: 'clasica',
    resumen: 'Composición asimétrica con contraste tipográfico Fraunces + Mono',
  },
  {
    id: 'papel-archivo',
    nombre: 'Papel de Archivo (E-Ink)',
    grupo: 'nueva',
    resumen: 'Lectura diurna cálida papel algodón y tinta carbón',
  },
  {
    id: 'scrollytelling-cartografico',
    nombre: 'Scrollytelling Cartográfico',
    grupo: 'nueva',
    resumen: 'Mapa MapLibre GL sincronizado con Lenis + GSAP ScrollTrigger',
  },
  {
    id: 'dossier-museografico',
    nombre: 'Dossier Museográfico (Swiss Grid)',
    grupo: 'nueva',
    resumen: 'Retícula suiza 12 columnas con ficha técnica de museo en Mono',
  },
];

export function normalizePielEditorial(raw?: string | null): PielEditorialId {
  const found = PIELES_EDITORIALES.find((p) => p.id === raw);
  return found ? found.id : 'dark-academia';
}
