/**
 * scripts/ingestar-bloque6-d1-r2.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * REGLA OBLIGATORIA DE INGESTA CERO PÉRDIDA (TGP GRAFO):
 *  1) Toda entidad nombrada en informes/chats de Gemini App tiene su nodo en D1
 *     (incluyendo bisagras y autores referenciados: Childress, Sweatman, Petrie, Sitchin).
 *  2) Toda imagen encontrada en Wikidata / Wikimedia Commons SE BAJA OBLIGATORIAMENTE,
 *     se optimiza a WebP (<=800px) con sharp y se resguarda en Cloudflare R2
 *     (`tgp-storage/bento-graph/nodes/<node_id>.webp`) para servir desde el ecosistema
 *     sin depender de hotlinks externos rotos.
 *  3) Todos los hubs de esta nueva etapa de ingesta nacen con `acceso = 'privada'` (🔒).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

dotenv.config();

const UA = 'TheGreatPuzzleProject-GraphIngest/1.0 (https://thegreatpuzzleproject.com; contacto@thegreatpuzzleproject.com)';
const R2_BUCKET = process.env.R2_BUCKET_NAME || 'tgp-storage';
const R2_PUBLIC = 'https://storage.thegreatpuzzleproject.com';

const s3 = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
});

const NODES = [
  // ── NODOS DE REFERENCIA / CIERRE BLOQUE 5 (CERO ENTIDADES HUÉRFANAS) ────────
  {
    id: 'node-flinders-petrie',
    label: 'W. M. Flinders Petrie',
    slug: 'flinders-petrie',
    hub: 'hub-civilizacion-madre-1462-1882',
    generation: 2,
    epoch: '1853 – 1942 (The Pyramids and Temples of Gizeh, 1883)',
    year_start: 1883,
    year_end: 1942,
    region: 'Reino Unido / Egipto',
    wikiSearch: 'Flinders Petrie',
    bloque: '4-REF',
    soporte: 'Impreso',
    hito: 'The Pyramids and Temples of Gizeh (1883)',
    summary:
      'Egiptólogo británico pionero de la arqueología estratigráfica y metrológica moderna. Sus mediciones de alta precisión sobre taladros tubulares y cortes en granito en Giza (1883) fueron retomadas un siglo después por ingenieros heterodoxos como Christopher Dunn y Ben van Kerkwyk.',
    links: [],
  },
  {
    id: 'node-zecharia-sitchin',
    label: 'Zecharia Sitchin',
    slug: 'zecharia-sitchin',
    hub: 'hub-arqueologia-prohibida-sxx',
    generation: 1,
    epoch: '1920 – 2010 (The 12th Planet, 1976)',
    year_start: 1976,
    year_end: 2010,
    region: 'Azerbaiyán / EE. UU.',
    wikiSearch: 'Zecharia Sitchin',
    bloque: '5',
    soporte: 'Impreso',
    hito: 'The 12th Planet (1976) / Earth Chronicles',
    summary:
      'Autor de la serie Earth Chronicles que popularizó la lectura paleo-astronáutica de tablillas sumerias y el concepto de los Anunnaki como visitantes del planeta Nibiru. Nodo clave del paleo-contacto impreso del siglo XX, retomado por Michael Tellinger y Mauro Biglino.',
    links: [],
  },
  {
    id: 'node-david-hatcher-childress',
    label: 'David Hatcher Childress',
    slug: 'david-hatcher-childress',
    hub: 'hub-arqueologia-prohibida-sxx',
    generation: 2,
    epoch: '1957 – Presente (Lost Cities, 1984 / Technology of the Gods)',
    year_start: 1984,
    year_end: 2026,
    region: 'EE. UU.',
    wikiSearch: 'David Hatcher Childress',
    bloque: '5-BISAGRA',
    soporte: 'Híbrido',
    hito: 'Serie Lost Cities (desde 1984) y Adventures Unlimited Press',
    summary:
      'Figura bisagra entre el ciclo impreso de posguerra y la era de plataformas. Como autor y editor (Adventures Unlimited Press) consolidó el subgénero de tecnologías perdidas, difusionismo transoceánico y anomalías megalíticas, además de ser panelista estable en televisión.',
    links: [],
  },

  // ── SUB-BLOQUE 6A · CICLO EDITORIAL Y TÉCNICO (1994–2014) ───────────────────
  {
    id: 'node-robert-bauval',
    label: 'Robert Bauval',
    slug: 'robert-bauval',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: '1948 – Presente (The Orion Mystery, 1994)',
    year_start: 1994,
    year_end: 2026,
    region: 'Egipto / Bélgica / Reino Unido',
    wikiSearch: 'Robert Bauval',
    bloque: '6A',
    soporte: 'Impreso',
    hito: 'The Orion Mystery (1994, con Adrian Gilbert)',
    summary:
      'Ingeniero belga-egipcio que formuló la Teoría de la Correlación de Orión, proponiendo que las tres pirámides de Giza replican la posición del cinturón estelar hacia el 10.500 a. C. Su planteo reorientó la historia alternativa desde el misticismo teosófico hacia la arqueoastronomía de precisión.',
    links: [],
  },
  {
    id: 'node-graham-hancock',
    label: 'Graham Hancock',
    slug: 'graham-hancock',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: '1950 – Presente (Fingerprints of the Gods, 1995 / Ancient Apocalypse, 2022)',
    year_start: 1995,
    year_end: 2026,
    region: 'Reino Unido',
    wikiSearch: 'Graham Hancock',
    bloque: '6A',
    soporte: 'Híbrido',
    hito: 'Fingerprints of the Gods (1995) / Ancient Apocalypse (Netflix, 2022)',
    summary:
      'Periodista británico y figura articuladora del neodifusionismo moderno, centrado en una civilización global de la Edad de Hielo borrada por el cataclismo del Dryas Reciente. Sintetizó geología heterodoxa, arqueoastronomía y mitología comparada en una narrativa de alcance masivo.',
    links: [],
  },
  {
    id: 'node-christopher-dunn',
    label: 'Christopher Dunn',
    slug: 'christopher-dunn',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: 'Activo desde 1998 (The Giza Power Plant, 1998)',
    year_start: 1998,
    year_end: 2026,
    region: 'Reino Unido / EE. UU.',
    wikiSearch: 'Christopher Dunn Giza Power Plant',
    bloque: '6A',
    soporte: 'Impreso',
    hito: 'The Giza Power Plant (1998) y Lost Technologies of Ancient Egypt (2010)',
    summary:
      'Ingeniero industrial británico radicado en EE. UU. que abandona la piramidología esotérica para reinterpretar la Gran Pirámide como una planta energética acústica. Introdujo el análisis metrológico y las tolerancias de mecanizado en granito como eje técnico del debate megalítico.',
    links: [],
  },
  {
    id: 'node-robert-m-schoch',
    label: 'Robert M. Schoch',
    slug: 'robert-m-schoch',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: '1949 – Presente (Voices of the Rocks, 1999)',
    year_start: 1999,
    year_end: 2026,
    region: 'EE. UU.',
    wikiSearch: 'Robert M. Schoch',
    bloque: '6A',
    soporte: 'Impreso',
    hito: 'Voices of the Rocks (1999) y Forgotten Civilization (2012)',
    summary:
      'Geólogo doctorado en Yale y docente en la Universidad de Boston que propuso la erosión pluvial de la Gran Esfinge de Giza para adelantar su origen varios milenios. Aportó credenciales académicas al catastrofismo contemporáneo al vincular el fin de la glaciación con eyecciones solares.',
    links: [],
  },
  {
    id: 'node-andrew-collins',
    label: 'Andrew Collins',
    slug: 'andrew-collins',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: '1957 – Presente (Göbekli Tepe: Genesis of the Gods, 2014)',
    year_start: 2014,
    year_end: 2026,
    region: 'Reino Unido',
    wikiSearch: 'Andrew Collins author',
    bloque: '6A',
    soporte: 'Impreso',
    hito: 'Göbekli Tepe: Genesis of the Gods (2014) y The Cygnus Key (2018)',
    summary:
      'Escritor británico que integró el hallazgo neolítico de Göbekli Tepe en la narrativa alternativa, vinculando su trazado con la constelación del Cisne (Cygnus). En su producción más reciente articula la astronomía megalítica con una presunta herencia cultural de los denisovanos.',
    links: [],
  },
  {
    id: 'node-freddy-silva',
    label: 'Freddy Silva',
    slug: 'freddy-silva',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: 'Activo desde 2002 (First Templar Nation, 2012)',
    year_start: 2002,
    year_end: 2026,
    region: 'Portugal / EE. UU.',
    wikiSearch: 'Freddy Silva author',
    bloque: '6A',
    soporte: 'Impreso',
    hito: 'First Templar Nation (2012) y The Lost Art of Resurrection (2014)',
    summary:
      'Investigador portugués enfocado en sitios sagrados, geografía megalítica y la persistencia de ritos iniciáticos desde el Egipto antiguo hasta las órdenes medievales. Representa la continuidad contemporánea del eje simbólico-esotérico y de la tradición de templos invisibles.',
    links: [],
  },
  {
    id: 'node-mauro-biglino',
    label: 'Mauro Biglino',
    slug: 'mauro-biglino',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: '1950 – Presente (Lectura literalista de los Elohim, 2010)',
    year_start: 2010,
    year_end: 2026,
    region: 'Italia',
    wikiSearch: 'Mauro Biglino',
    bloque: '6A',
    soporte: 'Híbrido',
    hito: 'Il libro che cambierà per sempre le nostre idee sulla Bibbia (2010)',
    summary:
      'Traductor italiano del hebreo bíblico (excolaborador de Edizioni Paoline) que propone una lectura estrictamente literal del texto masorético. Sostiene que los Elohim bíblicos no designan a una divinidad metafísica, sino a individuos físicos dotados de tecnología superior.',
    links: [],
  },
  {
    id: 'node-richard-cassaro',
    label: 'Richard Cassaro',
    slug: 'richard-cassaro',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: 'Activo desde 2011 (Written in Stone, 2011)',
    year_start: 2011,
    year_end: 2026,
    region: 'EE. UU.',
    wikiSearch: 'Richard Cassaro',
    bloque: '6A',
    soporte: 'Híbrido',
    hito: 'Written in Stone (2011) y The Missing Link (2016) / GodSelf Icon',
    summary:
      'Autor estadounidense creador de los conceptos del GodSelf Icon (el motivo universal del personaje central flanqueado por fuerzas opuestas) y del Templo Tríptico de tres puertas. Sostiene que ambos patrones iconográficos prueban una religión prehistórica común preservada luego en el gótico y la masonería.',
    links: [],
  },
  {
    id: 'node-michael-tellinger',
    label: 'Michael Tellinger',
    slug: 'michael-tellinger',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: '1960 – Presente (African Temples of the Anunnaki, 2013)',
    year_start: 2005,
    year_end: 2026,
    region: 'Sudáfrica',
    wikiSearch: 'Michael Tellinger',
    bloque: '6A',
    soporte: 'Híbrido',
    hito: 'Slave Species of the Gods (2005) y African Temples of the Anunnaki (2013)',
    summary:
      'Autor y conferencista sudafricano que combina el paleo-contacto mesopotámico con las ruinas circulares de piedra del sur de África ("Calendario de Adán"). Interpreta esas estructuras como remanentes de una red energética de 200.000 años ligada a la extracción aurífera arcaica.',
    links: [],
  },
  {
    id: 'node-martin-sweatman',
    label: 'Martin Sweatman',
    slug: 'martin-sweatman',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 1,
    epoch: 'Activo (Universidad de Edimburgo · Prehistory Decoded, 2019)',
    year_start: 2017,
    year_end: 2026,
    region: 'Reino Unido (Escocia)',
    wikiSearch: 'Martin Sweatman',
    bloque: '6A',
    soporte: 'Impreso',
    hito: 'Prehistory Decoded (2019) y paper sobre el Pilar 43 de Göbekli Tepe (2017)',
    summary:
      'Ingeniero químico y docente en la Universidad de Edimburgo que funciona como bisagra entre el mundo académico y el catastrofismo moderno. Su lectura astronómica del Pilar 43 de Göbekli Tepe vinculada al impacto cometario del Dryas Reciente suele operar como fuente de legitimación científica para varios autores del Bloque 6.',
    links: [],
  },

  // ── SUB-BLOQUE 6B · CICLO TELEVISIVO Y VIRAL (2009/2015–PRESENTE) ───────────
  {
    id: 'node-giorgio-tsoukalos',
    label: 'Giorgio A. Tsoukalos',
    slug: 'giorgio-tsoukalos',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 2,
    epoch: '1978 – Presente (Ancient Aliens, 2009)',
    year_start: 2009,
    year_end: 2026,
    region: 'Suiza / Grecia / EE. UU.',
    wikiSearch: 'Giorgio A. Tsoukalos',
    bloque: '6B',
    soporte: 'TV / Viral',
    hito: 'Serie Ancient Aliens (History Channel, desde 2009) y revista Legendary Times',
    summary:
      'Comunicador suizo-griego y exdirector del centro de investigaciones de Erich von Däniken, convertido en el rostro televisivo y memético del paleo-contacto. Su peso no reside en una obra teórica original, sino en la estandarización audiovisual del género para la audiencia global del cable.',
    links: [],
  },
  {
    id: 'node-brien-foerster',
    label: 'Brien Foerster',
    slug: 'brien-foerster',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 2,
    epoch: 'Activo desde 2010 (The Enigma of Cranial Deformation, 2012)',
    year_start: 2010,
    year_end: 2026,
    region: 'EE. UU. / Perú',
    wikiSearch: 'Brien Foerster',
    bloque: '6B',
    soporte: 'Híbrido',
    hito: 'The Enigma of Cranial Deformation (2012, con Childress) y canal Hidden Inca Tours',
    summary:
      'Investigador estadounidense radicado en Perú, centrado en la arquitectura megalítica andina (Puma Punku, Sacsayhuamán) y los cráneos alargados de Paracas. Fusionó el formato de crónica de viaje impresa con la producción constante de videos de campo en sitios arqueológicos.',
    links: [],
  },
  {
    id: 'node-randall-carlson',
    label: 'Randall Carlson',
    slug: 'randall-carlson',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 2,
    epoch: 'Investigador desde 1973 · Proyección digital masiva desde 2015',
    year_start: 2015,
    year_end: 2026,
    region: 'EE. UU.',
    wikiSearch: 'Randall Carlson',
    bloque: '6B',
    soporte: 'Digital',
    hito: 'Proyecto Kosmographia y ciclo de entrevistas en The Joe Rogan Experience',
    summary:
      'Diseñador arquitectónico, geomitólogo autodidacta y conferencista estadounidense enfocado en inundaciones catastróficas del Pleistoceno (Missoula) y el impacto del Dryas Reciente. Vincula la geología de eventos extremos con la geometría sagrada y las tradiciones esotéricas de medición terrestre.',
    links: [],
  },
  {
    id: 'node-jimmy-corsetti',
    label: 'Jimmy Corsetti (Bright Insight)',
    slug: 'jimmy-corsetti',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 2,
    epoch: 'Activo desde 2016 (Canal Bright Insight)',
    year_start: 2016,
    year_end: 2026,
    region: 'EE. UU.',
    wikiSearch: 'Richat Structure Atlantis',
    bloque: '6B',
    soporte: 'Digital',
    hito: 'Canal de YouTube Bright Insight (desde 2016) y The Joe Rogan Experience',
    summary:
      'Divulgador estadounidense que consolidó el formato de videoensayo de alto impacto para audiencias jóvenes interesadas en civilizaciones perdidas. Popularizó masivamente la identificación de la Atlántida platónica con la Estructura de Richat ("Ojo del Sahara", Mauritania).',
    links: [
      {
        tipo: 'youtube',
        titulo: 'Jimmy Corsetti & Ben van Kerkwyk en The Joe Rogan Experience',
        url: 'https://www.youtube.com/watch?v=xBekFQbwAGk',
      },
    ],
  },
  {
    id: 'node-ben-van-kerkwyk',
    label: 'Ben van Kerkwyk (UnchartedX)',
    slug: 'ben-van-kerkwyk',
    hub: 'hub-neodifusionismo-era-digital',
    generation: 2,
    epoch: 'Activo desde 2018 (Canal UnchartedX)',
    year_start: 2018,
    year_end: 2026,
    region: 'Australia / EE. UU.',
    wikiSearch: 'UnchartedX Egyptian stone vase',
    bloque: '6B',
    soporte: 'Digital',
    hito: 'Canal de YouTube UnchartedX (desde julio de 2018) y documentales 4K',
    summary:
      'Comunicador australiano radicado en California que llevó el análisis de huellas de mecanizado y precisión geométrica en vasijas predinásticas egipcias al formato documental 4K. Privilegia la evidencia material e ingenieril por encima de hipótesis extraterrestres o místicas.',
    links: [
      {
        tipo: 'youtube',
        titulo: 'Ben van Kerkwyk & Jimmy Corsetti en The Joe Rogan Experience',
        url: 'https://www.youtube.com/watch?v=xBekFQbwAGk',
      },
    ],
  },
];

// Aristas tipificadas: 'genealogia_o_influencia' (filiación teórica) vs 'metamorfosis_soporte' (amplificación mediática)
const EDGES = [
  // Bloque 5 bisagra + referencias
  ['node-charles-berlitz', 'node-david-hatcher-childress', 'Influyó en subgénero de ciudades perdidas', 'genealogia_o_influencia', 'Lost Cities (1984)'],
  ['node-erich-von-daniken', 'node-david-hatcher-childress', 'Influyó en tecnologías antiguas perdidas', 'genealogia_o_influencia', 'Technology of the Gods'],
  ['node-erich-von-daniken', 'node-zecharia-sitchin', 'Consolidaron el canon del paleo-contacto impreso', 'genealogia_o_influencia', 'The 12th Planet (1976)'],
  ['node-flinders-petrie', 'node-christopher-dunn', 'Relectura técnica de registros de corte en granito', 'genealogia_o_influencia', 'The Pyramids and Temples of Gizeh (1883)'],
  ['node-flinders-petrie', 'node-ben-van-kerkwyk', 'Base metrológica de vasijas y taladros egipcios', 'genealogia_o_influencia', 'The Pyramids and Temples of Gizeh (1883)'],

  // Sub-bloque 6A (Filiación teórica)
  ['node-charles-francois-dupuis', 'node-robert-bauval', 'Precursor de lectura astronómica del mito', 'genealogia_o_influencia', 'The Orion Mystery (1994)'],
  ['node-ignatius-donnelly', 'node-graham-hancock', 'Matriz difusionista de civilización madre perdida', 'genealogia_o_influencia', 'Fingerprints of the Gods (1995)'],
  ['node-jean-sylvain-bailly', 'node-graham-hancock', 'Hipótesis de civilización arcaica anterior al diluvio', 'genealogia_o_influencia', 'Fingerprints of the Gods (1995)'],
  ['node-robert-bauval', 'node-graham-hancock', 'Co-articulación de Correlación de Orión y 10.500 a.C.', 'genealogia_o_influencia', 'Keeper of Genesis (1996)'],
  ['node-immanuel-velikovsky', 'node-robert-m-schoch', 'Continuidad de la línea catastrofista geológica', 'genealogia_o_influencia', 'Forgotten Civilization (2012)'],
  ['node-robert-m-schoch', 'node-robert-bauval', 'Convergencia datación Esfinge y Correlación de Orión', 'genealogia_o_influencia', 'Voices of the Rocks (1999)'],
  ['node-robert-m-schoch', 'node-graham-hancock', 'Base geológica para antigüedad de la Esfinge', 'genealogia_o_influencia', 'Fingerprints of the Gods (1995)'],
  ['node-christopher-dunn', 'node-graham-hancock', 'Diálogo técnico sobre ingeniería lítica en Giza', 'genealogia_o_influencia', 'The Giza Power Plant (1998)'],
  ['node-robert-bauval', 'node-andrew-collins', 'Extensión de arqueoastronomía de Orión a Cygnus', 'genealogia_o_influencia', 'The Cygnus Key (2018)'],
  ['node-graham-hancock', 'node-andrew-collins', 'Integración de Göbekli Tepe en civilización glaciar', 'genealogia_o_influencia', 'Göbekli Tepe: Genesis of the Gods (2014)'],
  ['node-godfrey-higgins', 'node-freddy-silva', 'Herencia del eje simbólico-iniciático universal', 'genealogia_o_influencia', 'First Templar Nation (2012)'],
  ['node-helena-blavatsky', 'node-freddy-silva', 'Continuidad de tradición esotérica y templos', 'genealogia_o_influencia', 'The Lost Art of Resurrection (2014)'],
  ['node-andrew-collins', 'node-freddy-silva', 'Diálogo sobre sitios sagrados y arquitectura megalítica', 'genealogia_o_influencia', 'First Templar Nation (2012)'],
  ['node-erich-von-daniken', 'node-mauro-biglino', 'Relectura filológica literalista de los Elohim', 'genealogia_o_influencia', 'Il libro che cambierà per sempre le nostre idee sulla Bibbia (2010)'],
  ['node-antoine-court-de-gebelin', 'node-richard-cassaro', 'Herencia del simbolismo comparativo universal', 'genealogia_o_influencia', 'Written in Stone (2011)'],
  ['node-godfrey-higgins', 'node-richard-cassaro', 'Genealogía de religión prehistórica común', 'genealogia_o_influencia', 'Written in Stone (2011)'],
  ['node-helena-blavatsky', 'node-richard-cassaro', 'Veta simbolista del siglo XIX en GodSelf Icon', 'genealogia_o_influencia', 'The Missing Link (2016)'],
  ['node-richard-cassaro', 'node-freddy-silva', 'Convergencia en simbolismo arquitectónico iniciático', 'genealogia_o_influencia', 'Written in Stone (2011)'],
  ['node-erich-von-daniken', 'node-michael-tellinger', 'Filiación del paleo-contacto en sur de África', 'genealogia_o_influencia', 'African Temples of the Anunnaki (2013)'],
  ['node-zecharia-sitchin', 'node-michael-tellinger', 'Adopción del marco Anunnaki y extracción aurífera', 'genealogia_o_influencia', 'Slave Species of the Gods (2005)'],
  ['node-michael-cremo', 'node-michael-tellinger', 'Estiramiento extremo de la cronología humana (200.000 años)', 'genealogia_o_influencia', 'African Temples of the Anunnaki (2013)'],
  ['node-christopher-dunn', 'node-michael-tellinger', 'Hipótesis acústico-energética aplicada a círculos de piedra', 'genealogia_o_influencia', 'African Temples of the Anunnaki (2013)'],
  ['node-martin-sweatman', 'node-graham-hancock', 'Fuente académica sobre Pilar 43 de Göbekli Tepe e impacto Dryas Reciente', 'genealogia_o_influencia', 'Prehistory Decoded (2019)'],
  ['node-martin-sweatman', 'node-randall-carlson', 'Convergencia académica sobre impacto cometario del Dryas Reciente', 'genealogia_o_influencia', 'Prehistory Decoded (2019)'],

  // Sub-bloque 6B (Filiación + Amplificación mediática = metamorfosis_soporte)
  ['node-erich-von-daniken', 'node-giorgio-tsoukalos', 'Amplifica en TV y cultura viral la hipótesis de antiguos astronautas', 'metamorfosis_soporte', 'Ancient Aliens (2009–presente)'],
  ['node-david-hatcher-childress', 'node-giorgio-tsoukalos', 'Amplificación televisiva conjunta en History Channel', 'metamorfosis_soporte', 'Ancient Aliens (2009–presente)'],
  ['node-david-hatcher-childress', 'node-brien-foerster', 'Coautoría y amplificación en video sobre Paracas y los Andes', 'metamorfosis_soporte', 'The Enigma of Cranial Deformation (2012)'],
  ['node-christopher-dunn', 'node-brien-foerster', 'Amplifica en YouTube la hipótesis de ingeniería perdida andina', 'metamorfosis_soporte', 'Hidden Inca Tours (YouTube)'],
  ['node-immanuel-velikovsky', 'node-randall-carlson', 'Filiación en catastrofismo geológico del Pleistoceno', 'genealogia_o_influencia', 'Kosmographia'],
  ['node-graham-hancock', 'node-randall-carlson', 'Amplificación conjunta en pódcasts de audiencia millonaria', 'metamorfosis_soporte', 'The Joe Rogan Experience'],
  ['node-ignatius-donnelly', 'node-jimmy-corsetti', 'Amplifica en YouTube la tesis atlantológica (Estructura de Richat)', 'metamorfosis_soporte', 'Bright Insight (YouTube, 2016)'],
  ['node-charles-berlitz', 'node-jimmy-corsetti', 'Retoma y viraliza hipótesis sobre la Atlántida', 'metamorfosis_soporte', 'Bright Insight (YouTube, 2016)'],
  ['node-graham-hancock', 'node-jimmy-corsetti', 'Amplifica el catastrofismo del Dryas Reciente hacia audiencias jóvenes', 'metamorfosis_soporte', 'Bright Insight / JRE'],
  ['node-christopher-dunn', 'node-ben-van-kerkwyk', 'Principal amplificador audiovisual 4K de la hipótesis de mecanizado lítico', 'metamorfosis_soporte', 'UnchartedX (YouTube, 2018)'],
  ['node-graham-hancock', 'node-ben-van-kerkwyk', 'Amplificación audiovisual en pódcasts y documentales 4K', 'metamorfosis_soporte', 'UnchartedX / JRE'],
];

function stripHtml(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function sqlStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

async function fetchWikidataAndThumb(node) {
  let qid = null;
  let wdDesc = '';
  let wikiUrl = null;
  let imgUrl = null;
  let imgAuthor = 'Wikimedia Commons';
  let imgLicense = 'CC BY-SA';

  // 1. Buscar entidad en Wikidata
  try {
    const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(node.wikiSearch)}&language=en&limit=3&format=json`;
    const sRes = await fetch(sUrl, { headers: { 'User-Agent': UA } });
    const sData = await sRes.json();
    const hit = (sData.search || [])[0];
    if (hit?.id) {
      qid = hit.id;
      wdDesc = hit.description || '';
      const eUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims|sitelinks|descriptions&languages=es|en&format=json`;
      const eRes = await fetch(eUrl, { headers: { 'User-Agent': UA } });
      const eData = await eRes.json();
      const ent = eData.entities?.[qid];
      if (ent) {
        wdDesc = ent.descriptions?.es?.value || ent.descriptions?.en?.value || wdDesc;
        const esWiki = ent.sitelinks?.eswiki?.title;
        const enWiki = ent.sitelinks?.enwiki?.title;
        if (esWiki) wikiUrl = `https://es.wikipedia.org/wiki/${encodeURIComponent(esWiki.replace(/ /g, '_'))}`;
        else if (enWiki) wikiUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(enWiki.replace(/ /g, '_'))}`;

        const p18 = ent.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
        if (p18) {
          const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent('File:' + p18)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800&format=json`;
          const iRes = await fetch(infoUrl, { headers: { 'User-Agent': UA } });
          const iData = await iRes.json();
          const page = Object.values(iData?.query?.pages || {})[0];
          const info = page?.imageinfo?.[0];
          if (info?.thumburl || info?.url) {
            imgUrl = info.thumburl || info.url;
            imgAuthor = stripHtml(info.extmetadata?.Artist?.value || '') || imgAuthor;
            imgLicense = stripHtml(info.extmetadata?.LicenseShortName?.value || '') || imgLicense;
          }
        }
      }
    }
  } catch (err) {
    console.warn(`  ⚠️ Wikidata warning (${node.id}): ${err.message}`);
  }

  // 2. Fallback Wikimedia Commons si P18 no existía
  if (!imgUrl) {
    try {
      const cUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(node.wikiSearch)}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=800&format=json`;
      const cRes = await fetch(cUrl, { headers: { 'User-Agent': UA } });
      const cData = await cRes.json();
      const pages = Object.values(cData?.query?.pages || {});
      const best = pages
        .filter((p) => {
          const info = p.imageinfo?.[0];
          return info?.url && /^image\/(jpeg|png|webp)$/i.test(info.mime || '');
        })
        .sort((a, b) => (b.imageinfo[0].width || 0) - (a.imageinfo[0].width || 0))[0];
      if (best?.imageinfo?.[0]) {
        const info = best.imageinfo[0];
        imgUrl = info.thumburl || info.url;
        imgAuthor = stripHtml(info.extmetadata?.Artist?.value || '') || imgAuthor;
        imgLicense = stripHtml(info.extmetadata?.LicenseShortName?.value || '') || imgLicense;
      }
    } catch (err) {
      console.warn(`  ⚠️ Commons warning (${node.id}): ${err.message}`);
    }
  }

  // 3. Descarga MANDATORY + conversión WebP <=800px + subida a R2 `tgp-storage/bento-graph/nodes/<id>.webp`
  let r2Key = null;
  let r2Url = null;
  if (imgUrl) {
    try {
      const dl = await fetch(imgUrl, { headers: { 'User-Agent': UA } });
      if (dl.ok) {
        const rawBuf = Buffer.from(await dl.arrayBuffer());
        const webpBuf = await sharp(rawBuf)
          .resize({ width: 800, withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
        r2Key = `bento-graph/nodes/${node.id}.webp`;
        await s3.send(
          new PutObjectCommand({
            Bucket: R2_BUCKET,
            Key: r2Key,
            Body: webpBuf,
            ContentType: 'image/webp',
            CacheControl: 'public, max-age=31536000, immutable',
          })
        );
        r2Url = `${R2_PUBLIC}/${r2Key}`;
      }
    } catch (err) {
      console.warn(`  ⚠️ R2 upload warning (${node.id}): ${err.message}`);
    }
  }

  return {
    qid,
    wdDesc,
    wikiUrl,
    r2Key,
    r2Url,
    imgAuthor: imgAuthor.slice(0, 120),
    imgLicense: imgLicense.slice(0, 60),
    sourceImgUrl: imgUrl,
  };
}

async function main() {
  console.log('\n🔬 Iniciando enriquecimiento Wikidata + descarga obligatoria a R2 (18 nodos)...\n');
  const nowIso = new Date().toISOString();
  const sqlLines = [
    '-- scripts/migrations/d1-bloque6-neodifusionismo.sql',
    `-- Generado automáticamente el ${nowIso}`,
    '-- Política de visibilidad: acceso = \'privada\' (🔒 candadito hasta nuevo aviso).',
    '-- Política de medios: toda miniatura encontrada fue descargada y resguardada en R2 (bento-graph/nodes/*.webp).',
    '',
    '-- 1. Corrección puntual Bloque 5: Erich von Däniken (fallecido 10/01/2026)',
    `UPDATE bento_nodes SET epoch = '1935 – 2026 (Chariots of the Gods?, 1968)', year_end = 2026, actualizado_en = ${sqlStr(nowIso)} WHERE id = 'node-erich-von-daniken';`,
    '',
    '-- 2. Actualizar título de Bloque 5 (sin borrar nada) y crear Hub Bloque 6 en modo PRIVADA (🔒)',
    `UPDATE bento_hubs SET title = 'Catastrofismo de Guerra Fría, Paleo-contacto y Contra-arqueología Impresa (1950–1993)', description = 'Bloque 5 (1950–1993): Velikovsky, Von Däniken, Berlitz, Sitchin, Cremo y nodo bisagra David Hatcher Childress.' WHERE id = 'hub-arqueologia-prohibida-sxx';`,
    `INSERT INTO bento_hubs (id, title, era, description, cover_image_url, parent_hub_id, sala_slug, acceso, ecosystem_links_json) VALUES (`,
    `  'hub-neodifusionismo-era-digital',`,
    `  'Neodifusionismo Glaciar, Revisionismo Técnico y Ecosistema de Plataformas (1994–presente)',`,
    `  '1994 – Presente (Sub-bloques 6A Editorial/Técnico y 6B Televisivo/Viral)',`,
    `  'Quiebre de 1994–1995 (The Orion Mystery, Fingerprints of the Gods, Göbekli Tepe): civilización glaciar, metrología lítica, catastrofismo del Dryas Reciente y amplificación audiovisual en plataformas.',`,
    `  NULL,`,
    `  'hub-arqueologia-prohibida-sxx',`,
    `  'genealogias-heterodoxas',`,
    `  'privada',`,
    `  '[]'`,
    `) ON CONFLICT(id) DO UPDATE SET title = excluded.title, era = excluded.era, description = excluded.description, acceso = 'privada';`,
    '',
    '-- 3. Nodos (15 principales + Martin Sweatman + Flinders Petrie + Zecharia Sitchin = 18 nodos)',
  ];

  let r2Count = 0;
  let qidCount = 0;

  for (const node of NODES) {
    const info = await fetchWikidataAndThumb(node);
    if (info.r2Url) r2Count++;
    if (info.qid) qidCount++;
    console.log(
      `  • ${node.label.padEnd(32)} | QID: ${(info.qid || 'N/A').padEnd(10)} | R2: ${info.r2Url ? '✅ WebP' : '⚠️ sin foto wiki'}`
    );

    const metadata = {
      bloque: node.bloque,
      soporte: node.soporte,
      hito_o_plataforma: node.hito,
      visibilidad: 'privada',
      wiki_url: info.wikiUrl,
    };
    const enriched = {
      wikidata_qid: info.qid,
      wikidata_description: info.wdDesc,
      wiki_url: info.wikiUrl,
      source_image_url: info.sourceImgUrl,
      r2_thumb_url: info.r2Url,
      soporte: node.soporte,
      hito_o_plataforma: node.hito,
      ingested_at: nowIso,
    };
    const imagesArr = info.r2Url ? [info.r2Url] : [];

    sqlLines.push(
      `INSERT INTO bento_nodes (id, label, type, wikidata_qid, primary_image_url, images_array_json, summary, epoch, status, metadata_json, year_start, year_end, region, slug, subtipo_entidad, r2_thumb_key, img_autor, img_licencia, actualizado_en, enriched_data, enriched_at, ecosystem_links_json) VALUES (` +
        [
          sqlStr(node.id),
          sqlStr(node.label),
          sqlStr('autor'),
          sqlStr(info.qid),
          sqlStr(info.r2Url),
          sqlStr(JSON.stringify(imagesArr)),
          sqlStr(node.summary),
          sqlStr(node.epoch),
          sqlStr('grounded'),
          sqlStr(JSON.stringify(metadata)),
          node.year_start,
          node.year_end,
          sqlStr(node.region),
          sqlStr(node.slug),
          sqlStr('persona'),
          sqlStr(info.r2Key),
          sqlStr(info.r2Url ? info.imgAuthor : null),
          sqlStr(info.r2Url ? info.imgLicense : null),
          sqlStr(nowIso),
          sqlStr(JSON.stringify(enriched)),
          sqlStr(nowIso),
          sqlStr(JSON.stringify(node.links || [])),
        ].join(', ') +
        `) ON CONFLICT(id) DO UPDATE SET label=excluded.label, wikidata_qid=COALESCE(excluded.wikidata_qid, bento_nodes.wikidata_qid), primary_image_url=COALESCE(excluded.primary_image_url, bento_nodes.primary_image_url), images_array_json=excluded.images_array_json, summary=excluded.summary, epoch=excluded.epoch, metadata_json=excluded.metadata_json, r2_thumb_key=COALESCE(excluded.r2_thumb_key, bento_nodes.r2_thumb_key), img_autor=COALESCE(excluded.img_autor, bento_nodes.img_autor), img_licencia=COALESCE(excluded.img_licencia, bento_nodes.img_licencia), actualizado_en=excluded.actualizado_en, enriched_data=excluded.enriched_data, enriched_at=excluded.enriched_at, ecosystem_links_json=excluded.ecosystem_links_json;`
    );

    sqlLines.push(
      `INSERT OR REPLACE INTO bento_hub_nodes (hub_id, node_id, is_primary_hub, generation) VALUES (${sqlStr(node.hub)}, ${sqlStr(node.id)}, 1, ${node.generation});`
    );
  }

  sqlLines.push('', '-- 4. Aristas tipificadas (genealogia_o_influencia vs metamorfosis_soporte)');
  EDGES.forEach(([src, tgt, label, subArista, book], idx) => {
    const edgeId = `edge-b6-${String(idx + 1).padStart(2, '0')}-${src.replace('node-', '').slice(0, 12)}-${tgt.replace('node-', '').slice(0, 12)}`;
    const category = subArista === 'metamorfosis_soporte' ? 'AMPLIFICACION' : 'FILIACION';
    const relationType = subArista === 'metamorfosis_soporte' ? 'MUTA_EN' : 'DERIVA_DE';
    sqlLines.push(
      `INSERT INTO bento_edges (id, source_id, target_id, relation_label, book_or_source_title, evidence_note, relation_type, category, weight, evidence_book, sub_arista, nivel_certeza, estado_revision) VALUES (` +
        [
          sqlStr(edgeId),
          sqlStr(src),
          sqlStr(tgt),
          sqlStr(label),
          sqlStr(book),
          sqlStr(label),
          sqlStr(relationType),
          sqlStr(category),
          subArista === 'metamorfosis_soporte' ? 6 : 7,
          sqlStr(book),
          sqlStr(subArista),
          sqlStr('verificado'),
          sqlStr('aprobado'),
        ].join(', ') +
        `) ON CONFLICT(id) DO UPDATE SET relation_label=excluded.relation_label, sub_arista=excluded.sub_arista, relation_type=excluded.relation_type, category=excluded.category;`
    );
  });

  const outSql = path.resolve('scripts/migrations/d1-bloque6-neodifusionismo.sql');
  fs.writeFileSync(outSql, sqlLines.join('\n') + '\n', 'utf8');
  console.log(`\n✅ SQL generado en ${outSql}`);
  console.log(`   • Nodos procesados: ${NODES.length} (QIDs Wikidata: ${qidCount}/${NODES.length} | Miniaturas WebP en R2: ${r2Count}/${NODES.length})`);
  console.log(`   • Aristas tipificadas: ${EDGES.length}`);
}

main().catch((err) => {
  console.error('❌ ERROR:', err);
  process.exit(1);
});
