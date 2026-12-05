import imgPumapunku from '../assets/alternativa/pumapunku.jpg';
import imgEsfinge from '../assets/alternativa/esfinge-erosion.jpg';
import imgGunungPadang from '../assets/alternativa/gunung-padang.jpg';
import imgDerinkuyu from '../assets/alternativa/derinkuyu.jpg';
import imgNanMadol from '../assets/alternativa/nan-madol.jpg';
import { OOPART_ITEMS } from './ooparts-catalog';

export interface CuratedCollectionCard {
  id: string;
  title: string;
  axis: 'MEGALITISMO' | 'HISTORIA' | 'PENSAMIENTO' | 'NATURALEZA';
  countLabel: string;
  abstract: string;
  url: string;
  imageUrl: string;
}

const anticiteraCover =
  OOPART_ITEMS.find((i) => i.slug === 'mecanismo-de-anticitera')?.image.src ||
  OOPART_ITEMS[0]?.image.src ||
  imgPumapunku.src;

export function getCuratedHdCollections(countsByKey?: Record<string, number>): CuratedCollectionCard[] {
  const fmtCount = (key: string, fallback: number) => {
    const n = countsByKey?.[key] ?? fallback;
    return `${n} ${n === 1 ? 'DOSSIER' : 'DOSSIERS'}`;
  };

  return [
    {
      id: 'america-secrets',
      title: 'América Secrets',
      axis: 'MEGALITISMO',
      countLabel: fmtCount('america-secrets', 5),
      abstract: 'Andesita de precisión milimétrica en Pumapunku, colosos de basalto olmeca, esferas líticas del Diquís y murales de sangre en Mesoamérica.',
      url: '/colecciones/america-secrets/',
      imageUrl: imgPumapunku.src,
    },
    {
      id: 'misterios-del-africa',
      title: 'Misterios del África',
      axis: 'MEGALITISMO',
      countLabel: fmtCount('misterios-del-africa', 3),
      abstract: 'Erosión pluvial en el recinto de la Esfinge, arquitectura sumergida en el Osireion de Abidos y dinastías nubias de Meroe.',
      url: '/colecciones/misterios-del-africa/',
      imageUrl: imgEsfinge.src,
    },
    {
      id: 'asia-secrets',
      title: 'Asia Secrets',
      axis: 'MEGALITISMO',
      countLabel: fmtCount('asia-secrets', 3),
      abstract: 'Terrazas de basalto columnar en Gunung Padang, monolitos tallados en Asuka e ingeniería astronómica dinástica.',
      url: '/colecciones/asia-secrets/',
      imageUrl: imgGunungPadang.src,
    },
    {
      id: 'enigmas-subterraneos',
      title: 'Enigmas Subterráneos',
      axis: 'MEGALITISMO',
      countLabel: fmtCount('enigmas-subterraneos', 3),
      abstract: 'Ciudades excavadas dieciocho niveles bajo Capadocia en Derinkuyu, cámaras acústicas en granito espejo de Barabar y trilito de Baalbek.',
      url: '/colecciones/enigmas-subterraneos/',
      imageUrl: imgDerinkuyu.src,
    },
    {
      id: 'oceania-ancestral',
      title: 'Oceanía & Polinesia Ancestral',
      axis: 'MEGALITISMO',
      countLabel: fmtCount('oceania-ancestral', 3),
      abstract: 'Noventa y dos islotes artificiales de basalto en Nan Madol, el trilito solsticial de Tonga y la estatuaria volcánica de Rapa Nui.',
      url: '/colecciones/oceania-ancestral/',
      imageUrl: imgNanMadol.src,
    },
    {
      id: 'ooparts',
      title: 'OOPARTs & Anomalías',
      axis: 'MEGALITISMO',
      countLabel: fmtCount('ooparts', 8),
      abstract: 'Engranajes astronómicos en Anticitera, metalurgia incorruptible en Delhi y artefactos que interrogan la cronología lineal.',
      url: '/colecciones/ooparts/',
      imageUrl: anticiteraCover,
    },
    {
      id: 'arqueologia',
      title: 'Arqueología & Georreferencias',
      axis: 'HISTORIA',
      countLabel: fmtCount('arqueologia', 14),
      abstract: 'Frescos rituales de Bonampak, cronometría etrusca, estratigrafías del Mediterráneo y enclaves arqueohistóricos documentados.',
      url: '/colecciones/arqueologia/',
      imageUrl: 'https://storage.thegreatpuzzleproject.com/portadas-hd-2026/bonampak-sinfonia-cinabrio-cover.webp',
    },
    {
      id: 'historia',
      title: 'Historia Profunda',
      axis: 'HISTORIA',
      countLabel: fmtCount('historia', 18),
      abstract: 'El choque ontológico de Tenochtitlan entre Moctezuma y Cortés, dramaturgia imperial romana y giros civilizatorios.',
      url: '/colecciones/historia/',
      imageUrl: 'https://storage.thegreatpuzzleproject.com/portadas-hd-2026/moctezuma-y-cortez-cover.webp',
    },
    {
      id: 'antropologia',
      title: 'Antropología & Rito',
      axis: 'HISTORIA',
      countLabel: fmtCount('antropologia', 6),
      abstract: 'Comunidades ascéticas del desierto de Judea en Qumrán, simbolismo sagrado del Ankh egipcio y tecnologías simbólicas de supervivencia.',
      url: '/colecciones/antropologia/',
      imageUrl: 'https://storage.thegreatpuzzleproject.com/portadas-hd-2026/los-esenios-comunidad-qumran-cover.webp',
    },
    {
      id: 'filosofia',
      title: 'Filosofía & Condición Humana',
      axis: 'PENSAMIENTO',
      countLabel: fmtCount('filosofia', 12),
      abstract: 'La rebelión lúcida de Sísifo frente al absurdo, la ciudadela interior del estoicismo y la genealogía crítica de las ideas.',
      url: '/colecciones/filosofia/',
      imageUrl: 'https://storage.thegreatpuzzleproject.com/portadas-hd-2026/el-mito-de-sisifo-cover.webp',
    },
    {
      id: 'historia-religiones',
      title: 'Gnosis & Historia de las Religiones',
      axis: 'PENSAMIENTO',
      countLabel: fmtCount('historia-religiones', 9),
      abstract: 'Los códices de cuero desenterrados en Nag Hammadi, cosmologías orientales y herejías extirpadas del canon antiguo.',
      url: '/colecciones/historia-religiones/',
      imageUrl: 'https://storage.thegreatpuzzleproject.com/portadas-hd-2026/nag-hammadi-abril-2026-cover.webp',
    },
    {
      id: 'historia-natural',
      title: 'Fauna Austral & Historia Natural',
      axis: 'NATURALEZA',
      countLabel: fmtCount('historia-natural', 11),
      abstract: 'Once expedientes dedicados a las especies emblemáticas del Cono Sur: anatomía, territorio y memoria biológica.',
      url: '/colecciones/historia-natural/',
      imageUrl: 'https://storage.thegreatpuzzleproject.com/arquetipos-globales/el-puma-americano/coverImage.jpg',
    },
  ];
}
