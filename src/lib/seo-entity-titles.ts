/**
 * src/lib/seo-entity-titles.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Motor SEO Entity-First & Jerarquía Editorial Estilo Apple TV (Ángulo Izquierdo)
 *
 * Objetivo:
 *   Garantizar que SIEMPRE aparezca en primer plano (ExtraBold / Black y color vivo)
 *   el protagonista, sitio arqueológico, autor u objeto histórico (Keyword SEO),
 *   seguido debajo a menor escala por el hook o subtítulo conceptual, sin tapar la obra.
 */

export interface SeoEntityTitleParts {
  /** Palabra clave / protagonista principal en mayúsculas (1–3 palabras ideales) */
  entity: string;
  /** Hook o bajada conceptual escalada debajo (puede ser vacío si no aplica) */
  hook: string;
  /** Título completo limpio para atributos alt / SEO title */
  cleanFullTitle: string;
  /** Href corregido opcional cuando un slide heredado apuntaba a un slug antiguo */
  hrefOverride?: string;
}

interface CuratedRule {
  match: RegExp;
  entity: string;
  hook: string;
  hrefOverride?: string;
}

const CURATED_ENTITY_RULES: CuratedRule[] = [
  {
    match: /mayday[\s-]*del[\s-]*tiempo|la-arquitectura-del-tiempo|saqqara-la-arquitectura-del-tiempo/i,
    entity: 'SAQQARA',
    hook: 'Imhotep y la arquitectura del tiempo en Egipto',
    hrefOverride: '/ensayos-cinematicos/saqqara-la-arquitectura-del-tiempo-y-el-umbral-de-la-inmortalidad/',
  },
  {
    match: /c[aá]mara[\s-]*silenciosa|pir[aá]mide[\s-]*roja.*dahshur|dahshur/i,
    entity: 'DAHSHUR',
    hook: 'La cámara silenciosa y la resonancia acústica de la Pirámide Roja',
    hrefOverride: '/ensayos-cinematicos/la-piramide-roja-geometria-sangre-y-trascendencia-en-dahshur/',
  },
  {
    match: /gunung[\s-]*padang/i,
    entity: 'GUNUNG PADANG',
    hook: 'Georradar y terrazas megalíticas en la prehistoria de Java',
  },
  {
    match: /canteras[\s-]*imperiales|yangshan/i,
    entity: 'YANGSHAN',
    hook: 'Los monolitos imperiales inconclusos de la dinastía Ming',
  },
  {
    match: /borges-y-el-porvenir|futuros-bifurcados/i,
    entity: 'BORGES',
    hook: 'El señor del laberinto y los futuros bifurcados',
  },
  {
    match: /borges-y-su-obra|laberinto-del-infinito|\bborges\b/i,
    entity: 'BORGES',
    hook: 'El señor del laberinto y la biblioteca del infinito',
  },
  {
    match: /cartograf[ií]as-de-la-sombra|\bfreud\b/i,
    entity: 'SIGMUND FREUD',
    hook: 'Cartografías de la sombra y el descubrimiento del inconsciente',
  },
  {
    match: /filo-de-la-voluntad|nudo-gordiano/i,
    entity: 'ALEJANDRO MAGNO',
    hook: 'El filo de la voluntad y la ruptura del Nudo Gordiano',
  },
  {
    match: /alejandro-magno-la-geometria|abismo-de-la-desmesura/i,
    entity: 'ALEJANDRO MAGNO',
    hook: 'La geometría del mito y el abismo de la desmesura',
  },
  {
    match: /ocaso-de-la-luz-pura|monts[eé]gur/i,
    entity: 'MONTSÉGUR',
    hook: 'El ocaso de la luz pura y el drama metafísico cátaro',
  },
  {
    match: /hemeroteca-del-porvenir|or[aá]culo-de-delfos|\bdelfos\b/i,
    entity: 'ORÁCULO DE DELFOS',
    hook: 'El templo de Apolo y el archivo de las voces perdidas',
  },
  {
    match: /ciudadela-inexpugnable|estoicismo-romano/i,
    entity: 'ESTOICISMO ROMANO',
    hook: 'La ciudadela interior frente al poder del Imperio',
  },
  {
    match: /catedral-de-la-raz[oó]n|vigencia-de-la-escol[aá]stica/i,
    entity: 'LA ESCOLÁSTICA',
    hook: 'La catedral de la razón y su arqueosemiótica medieval',
  },
  {
    match: /saber-es-recordar|teor[ií]a-de-plat[oó]n/i,
    entity: 'PLATÓN',
    hook: 'Saber es recordar: reminiscencia y mundo de las formas',
  },
  {
    match: /s[aá]tira-cl[aá]sica|\bs[oó]focles\b/i,
    entity: 'SÓFOCLES',
    hook: 'Tragedia griega, ley sagrada y tensión política',
  },
  {
    match: /sombras-de-cnosos|\bcnosos\b/i,
    entity: 'CNOSOS',
    hook: 'El laberinto minoico de Creta y el monstruo interior',
  },
  {
    match: /klerksdorp/i,
    entity: 'KLERKSDORP',
    hook: 'Esferas precámbricas, geometría mineral y artificio',
  },
  {
    match: /calendario-chino-cl[aá]sico/i,
    entity: 'CALENDARIO CHINO',
    hook: 'Ingeniería temporal, astronomía y mandato dinástico',
  },
  {
    match: /cronometr[ií]a-etrusca|\betrusc/i,
    entity: 'LOS ETRUSCOS',
    hook: 'Cronometría sagrada y anomalías en el Mediterráneo antiguo',
  },
  {
    match: /schlieman.*troya|\btroya\b/i,
    entity: 'TROYA & SCHLIEMANN',
    hook: 'La colina de Hissarlik y el hallazgo del mito homérico',
  },
  {
    match: /1984.*orwell|\borwell\b/i,
    entity: 'ORWELL · 1984',
    hook: 'Vigilancia total y profecía política contemporánea',
  },
  {
    match: /espartaco-y-la-rebeli[oó]n|\bespartaco\b/i,
    entity: 'ESPARTACO',
    hook: 'La rebelión de los gladiadores y la insurgencia ontológica',
  },
  {
    match: /assassins[\s-]*de[\s-]*alamut|\balamut\b/i,
    entity: 'ALAMUT',
    hook: 'Los Assassins: ¿sociedad iniciática o mito historiográfico?',
  },
  {
    match: /sadhguru/i,
    entity: 'SADHGURU',
    hook: 'Arqueología crítica del misticismo global hipermoderno',
  },
  {
    match: /krishnamurti/i,
    entity: 'KRISHNAMURTI',
    hook: 'La disolución del dogma y la anatomía del observador',
  },
  {
    match: /nichiren[\s-]*daishonin/i,
    entity: 'NICHIREN DAISHONIN',
    hook: 'La tempestad de la dignidad en el budismo japonés',
  },
  {
    match: /juan-sebasti[aá]n-elcano|\belcano\b/i,
    entity: 'JUAN SEBASTIÁN ELCANO',
    hook: 'La primera circunnavegación y la clausura empírica del globo',
  },
  {
    match: /darwin-y-el-evolucionismo|\bdarwin\b/i,
    entity: 'CHARLES DARWIN',
    hook: 'El evolucionismo y la demolición del diseño cósmico',
  },
  {
    match: /nan[\s-]*madol/i,
    entity: 'NAN MADOL',
    hook: 'El misterio de basalto en los arrecifes del Pacífico',
  },
  {
    match: /doggerland/i,
    entity: 'DOGGERLAND',
    hook: 'La Atlántida sumergida del Mar del Norte',
  },
  {
    match: /adam-s-bridge|rama[\s-]*setu/i,
    entity: 'PUENTE DE ADÁN',
    hook: 'Rama Setu: el istmo sumergido entre la India y Sri Lanka',
  },
  {
    match: /the-atacama-mummy|momia.*atacama/i,
    entity: 'ATACAMA',
    hook: 'Momificación arcaica y enigmas del desierto andino',
  },
  {
    match: /los-esenios-mgzn|\besenios\b/i,
    entity: 'LOS ESENIOS',
    hook: 'Comunidad del desierto y mística apocalíptica en Judea',
  },
  {
    match: /qumram-2026|\bqumr[aá]m?\b/i,
    entity: 'QUMRÁN',
    hook: 'Las cuevas de Judea y los manuscritos del Mar Muerto',
  },
  {
    match: /nag-hammadi/i,
    entity: 'NAG HAMMADI',
    hook: 'Los evangelios gnósticos ocultos en el Alto Egipto',
  },
  {
    match: /julio-cesar-y-los-galos/i,
    entity: 'JULIO CÉSAR',
    hook: 'La guerra de las Galias y el cerco de Alesia',
  },
  {
    match: /\bsocrates2\b|\bs[oó]crates\b/i,
    entity: 'SÓCRATES',
    hook: 'El tábano de Atenas y la invención de la conciencia moral',
  },
  {
    match: /pueblos-azules-los-hunza|\bhunza\b/i,
    entity: 'LOS HUNZA',
    hook: 'El valle del Karakórum y el mito de los pueblos azules',
  },
  {
    match: /5c3cbc481eb2a0a5|pakal[\s-]*de[\s-]*palenque/i,
    entity: 'PAKAL DE PALENQUE',
    hook: 'El rostro de estuco y la inmortalidad dinástica maya',
  },
  {
    match: /temple-of-the-sun|temple_of_the_sun/i,
    entity: 'PALENQUE',
    hook: 'El Templo del Sol, el Palacio y la selva sagrada maya',
  },
  {
    match: /confucio[-_]a32172d8|\bconfucio\b/i,
    entity: 'CONFUCIO',
    hook: 'Armonía celeste, rito clásico y orden del mundo',
  },
  {
    match: /consulta-manual/i,
    entity: 'ORIENTE PRÓXIMO',
    hook: 'Cuerpo, pureza ritual y enfermedad sagrada en la Antigüedad',
  },
  {
    match: /qapaq[\s-]*[nñ]an/i,
    entity: 'QHAPAQ ÑAN',
    hook: 'La gran red vial andina en las entrañas de Sudamérica',
  },
  {
    match: /carl-jung-biografia|jung-y-los-arquetipos|\bjung\b/i,
    entity: 'CARL JUNG',
    hook: 'Los arquetipos y la cartografía del inconsciente colectivo',
  },
];

function cleanRawText(str?: string): string {
  if (!str) return '';
  return str
    .replace(/^Captura\s+[^—–·-]+[—–·-]\s*/i, '')
    .replace(/_[a-f0-9]{8,}.*$/i, '')
    .replace(/\.(?:webp|jpg|jpeg|png)$/i, '')
    .replace(/\bmgzn\b/gi, '')
    .replace(/\b2026\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function capitalizeSentence(str: string): string {
  const trimmed = str.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Separa o reordena cualquier título en:
 *  - entity: Keyword SEO principal en mayúsculas (corta, potente, ExtraBold)
 *  - hook: Subtítulo conceptual escalado debajo
 */
export function splitSeoEntityTitle(
  rawTitle?: string,
  slugOrHref?: string,
  fallbackSubtitle?: string
): SeoEntityTitleParts {
  const cleaned = cleanRawText(rawTitle) || 'INVESTIGACIÓN TGP';
  const probe = `${slugOrHref || ''} ${cleaned}`;

  for (const rule of CURATED_ENTITY_RULES) {
    if (rule.match.test(probe)) {
      return {
        entity: rule.entity,
        hook: rule.hook,
        cleanFullTitle: `${rule.entity}: ${rule.hook}`,
        hrefOverride: rule.hrefOverride,
      };
    }
  }

  // Separadores explícitos (: / — / – / ·)
  const sepMatch = cleaned.match(/^([^:—–·]{2,55}?)\s*[:—–·]\s*(.+)$/);
  if (sepMatch) {
    let left = sepMatch[1].trim();
    let right = sepMatch[2].trim();

    // Si la izquierda es larga pero empieza con "X y el/la/los..." (ej. "Moctezuma y Cortés")
    if (left.length > 26) {
      const ySplit = left.match(/^([A-ZÁÉÍÓÚÑa-záéíóúñ\s]{3,22}?)\s+y\s+(la|el|los|las|su)\s+(.+)$/i);
      if (ySplit) {
        const protagonist = ySplit[1].trim();
        const remainder = `${ySplit[2]} ${ySplit[3]}: ${right}`;
        return {
          entity: protagonist.toUpperCase(),
          hook: capitalizeSentence(remainder),
          cleanFullTitle: `${protagonist}: ${capitalizeSentence(remainder)}`,
        };
      }
    }

    return {
      entity: left.toUpperCase(),
      hook: capitalizeSentence(right),
      cleanFullTitle: `${capitalizeSentence(left)}: ${capitalizeSentence(right)}`,
    };
  }

  // Separación suave por coma cuando hay nombre propio + aposición ("Homero, el poeta ciego")
  const commaMatch = cleaned.match(/^([^,]{3,26}),\s*(.+)$/);
  if (commaMatch) {
    const left = commaMatch[1].trim();
    const right = commaMatch[2].trim();
    return {
      entity: left.toUpperCase(),
      hook: capitalizeSentence(right),
      cleanFullTitle: `${capitalizeSentence(left)}: ${capitalizeSentence(right)}`,
    };
  }

  // Si es "X y la/el/los..." sin dos puntos ("Ulyses y las Sirenas" es corto ≤24 chars, queda entero;
  // si supera 26 chars separamos el protagonista)
  if (cleaned.length > 26) {
    const yMatch = cleaned.match(/^(.{3,22}?)\s+y\s+(la|el|los|las)\s+(.+)$/i);
    if (yMatch) {
      return {
        entity: yMatch[1].trim().toUpperCase(),
        hook: capitalizeSentence(`${yMatch[2]} ${yMatch[3]}`),
        cleanFullTitle: cleaned,
      };
    }
  }

  const fb = cleanRawText(fallbackSubtitle);
  const safeHook =
    fb && fb.toLowerCase() !== cleaned.toLowerCase() && fb.length <= 115
      ? fb
      : '';

  return {
    entity: cleaned.toUpperCase(),
    hook: safeHook,
    cleanFullTitle: cleaned,
  };
}
