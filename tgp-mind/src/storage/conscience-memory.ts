// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — "La Voz de la Conciencia" (Memoria Madre Transversal en Firestore)
//
// Compartida globalmente (sin prefijo de sitio) entre TODOS los bots actuales
// y futuros: @UXliminal_bot, @tgp_cloud_bot, Omni, Redes, Google Chat y Alternative.
//
// 3 Colecciones Globales en Firestore (con caché en memoria de respaldo):
//   1. tgp_curated_quotes   — Banco vivo de citas/párrafos completos (virgen vs usada)
//   2. tgp_mother_threads   — Hilos abiertos de investigación cross-bot (últimos 15)
//   3. tgp_conscience_seeds — Disparadores HITL hacia Grafo (Red Bento) y Podcast RSS
// ─────────────────────────────────────────────────────────────────────────────
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { GEMINI_MODEL_FAST, buildGenConfig } from '../config/models.js';

const COL_QUOTES = 'tgp_curated_quotes';
const COL_QUOTE_CANDIDATES = 'tgp_quote_candidates';
const COL_THREADS = 'tgp_mother_threads';
const COL_SEEDS = 'tgp_conscience_seeds';
const COL_LEDGER = 'tgp_published_ledger';

export interface CuratedQuote {
  id: string;
  quoteText: string;
  author: string;
  bookTitle: string;
  pages?: string;
  bookHash?: string;
  ejesTgp?: string;
  status: 'virgen' | 'usada';
  usedInSlug?: string;
  usedByBot?: string;
  createdAt: string;
  usedAt?: string;
}

export interface MotherThread {
  id: string;
  topic: string;
  summary2Lines: string;
  openQuestions: string;
  lastBot: string;
  lastChannel: 'telegram' | 'google_chat' | string;
  updatedAt: string;
}

export interface ConscienceSeed {
  id: string;
  kind: 'bento_bridge' | 'rss_opening';
  title: string;
  entityA?: string;
  entityB?: string;
  connector?: 'SITUADO_EN' | 'DERIVA_DE' | 'DESMONTA_A' | 'RESUENA_CON' | 'MUTA_EN' | 'ENCARNA_HIPOTESIS';
  layer?: 'analitica' | 'analogica';
  rssHook?: string;
  rationale: string;
  sourceBot: string;
  status: 'pending' | 'approved';
  createdAt: string;
}

export interface ConscienceButtonSuggestion {
  kind: 'quote' | 'thread' | 'bento_bridge' | 'rss_opening';
  label: string;         // Texto visible del botón inline
  callbackData: string;  // Siempre <= 60 bytes para cumplir límite estricto de Telegram
  targetId: string;
  score: number;
  previewText: string;
}

export interface PublishedLedgerEntry {
  id: string;
  title: string;
  slug: string;
  destination: 'hemeroteca' | 'alternative' | 'facebook' | 'tiktok' | 'zernio';
  directPostUrl: string;
  containerUrl: string;
  r2CoverUrl?: string;
  commitUrl?: string;
  publishedByBot: string;
  publishedAt: string;
}

// Respaldo en memoria por si Firestore no está disponible en local
const memQuotes = new Map<string, CuratedQuote>();
const memThreads = new Map<string, MotherThread>();
const memSeeds = new Map<string, ConscienceSeed>();
const memLedger = new Map<string, PublishedLedgerEntry>();
// Candidatos efímeros de una búsqueda RAG reciente para guardar con 1 clic
const ephemeralQuoteCandidates = new Map<string, Omit<CuratedQuote, 'id' | 'status' | 'createdAt'>>();

let _db: any = null;
let _dbFailed = false;

async function getDb(): Promise<any> {
  if (_dbFailed) return null;
  if (_db) return _db;
  try {
    // @ts-ignore
    const { Firestore } = await import('@google-cloud/firestore');
    const projectId = process.env.DIALOGFLOW_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'tgp-mind';
    _db = new Firestore({ projectId });
    return _db;
  } catch (err: any) {
    console.warn('[Conscience Memory] Firestore no disponible en local, usando memoria:', err?.message || err);
    _dbFailed = true;
    return null;
  }
}

function shortId(prefix: string, seed: string): string {
  const h = crypto.createHash('sha1').update(seed).digest('hex').slice(0, 10);
  return `${prefix}_${h}`;
}

// ── 0. Candidatos tras búsqueda en Turso (persistidos en Firestore contra cold-starts) ──
export function stageRagQuoteCandidate(candidate: Omit<CuratedQuote, 'id' | 'status' | 'createdAt'>): string {
  const cid = shortId('cand', `${candidate.bookTitle}:${candidate.quoteText.slice(0, 120)}`);
  ephemeralQuoteCandidates.set(cid, candidate);
  if (ephemeralQuoteCandidates.size > 200) {
    const oldest = ephemeralQuoteCandidates.keys().next().value;
    if (oldest) ephemeralQuoteCandidates.delete(oldest);
  }
  // Persistir asíncronamente en Firestore para sobrevivir reinicios en frío de Cloud Run
  getDb()
    .then((db) => {
      if (db) {
        return db
          .collection(COL_QUOTE_CANDIDATES)
          .doc(cid)
          .set({ ...candidate, cid, createdAt: new Date().toISOString() }, { merge: true });
      }
    })
    .catch((e: any) => console.warn('[Conscience Memory] Aviso guardando candidato RAG:', e?.message));
  return cid;
}

export async function promoteCandidateToCuratedQuote(candidateId: string): Promise<CuratedQuote | null> {
  let cand = ephemeralQuoteCandidates.get(candidateId) || null;
  if (!cand) {
    const db = await getDb();
    if (db) {
      try {
        const snap = await db.collection(COL_QUOTE_CANDIDATES).doc(candidateId).get();
        if (snap.exists) {
          const d = snap.data() as any;
          cand = {
            quoteText: String(d.quoteText || ''),
            author: String(d.author || 'Autor en estudio'),
            bookTitle: String(d.bookTitle || 'Biblioteca TGP'),
            pages: d.pages,
            bookHash: d.bookHash,
            ejesTgp: d.ejesTgp,
          };
          ephemeralQuoteCandidates.set(candidateId, cand);
        }
      } catch (e: any) {
        console.warn('[Conscience Memory] Aviso leyendo candidato RAG de Firestore:', e?.message);
      }
    }
  }
  if (!cand || !cand.quoteText) return null;
  return saveCuratedQuote(cand);
}

// ── 1. Banco Vivo de Quotes Completas (virgen vs usada) ──────────────────────
export async function saveCuratedQuote(
  input: Omit<CuratedQuote, 'id' | 'status' | 'createdAt'>
): Promise<CuratedQuote> {
  const id = shortId('q', `${input.author}:${input.bookTitle}:${input.quoteText.slice(0, 160)}`);
  const now = new Date().toISOString();
  const existing = await getCuratedQuoteById(id);
  if (existing) return existing;

  const doc: CuratedQuote = {
    id,
    quoteText: input.quoteText.trim(),
    author: input.author.trim() || 'Autor en estudio',
    bookTitle: input.bookTitle.trim() || 'Biblioteca TGP',
    pages: input.pages,
    bookHash: input.bookHash,
    ejesTgp: input.ejesTgp,
    status: 'virgen',
    createdAt: now,
  };

  memQuotes.set(id, doc);
  const db = await getDb();
  if (db) {
    try {
      await db.collection(COL_QUOTES).doc(id).set(doc, { merge: true });
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso guardando quote en Firestore:', e?.message);
    }
  }
  return doc;
}

export async function getCuratedQuoteById(id: string): Promise<CuratedQuote | null> {
  if (memQuotes.has(id)) return memQuotes.get(id)!;
  const db = await getDb();
  if (!db) return null;
  try {
    const snap = await db.collection(COL_QUOTES).doc(id).get();
    if (snap.exists) {
      const data = snap.data() as CuratedQuote;
      memQuotes.set(id, data);
      return data;
    }
  } catch {}
  return null;
}

export async function listVirginQuotes(limit = 60): Promise<CuratedQuote[]> {
  const db = await getDb();
  if (db) {
    try {
      const snap = await db
        .collection(COL_QUOTES)
        .where('status', '==', 'virgen')
        .limit(Math.min(limit, 150))
        .get();
      const out: CuratedQuote[] = [];
      snap.forEach((d: any) => {
        const q = d.data() as CuratedQuote;
        memQuotes.set(q.id, q);
        out.push(q);
      });
      out.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      return out.slice(0, limit);
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso listando quotes vírgenes:', e?.message);
    }
  }
  return Array.from(memQuotes.values())
    .filter((q) => q.status === 'virgen')
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);
}

export async function markQuoteAsUsed(
  id: string,
  usedInSlug: string,
  usedByBot: string
): Promise<CuratedQuote | null> {
  const quote = await getCuratedQuoteById(id);
  if (!quote) return null;
  const updated: CuratedQuote = {
    ...quote,
    status: 'usada',
    usedInSlug,
    usedByBot,
    usedAt: new Date().toISOString(),
  };
  memQuotes.set(id, updated);
  const db = await getDb();
  if (db) {
    try {
      await db.collection(COL_QUOTES).doc(id).set(updated, { merge: true });
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso marcando quote usada:', e?.message);
    }
  }
  return updated;
}

// ── 2. Memoria Madre Transversal (Hilos Cross-Bot) ───────────────────────────
export async function upsertMotherThread(params: {
  topic: string;
  summary2Lines: string;
  openQuestions?: string;
  botId: string;
  channel: 'telegram' | 'google_chat' | string;
}): Promise<MotherThread> {
  const cleanTopic = params.topic.trim().slice(0, 110);
  const slugKey = cleanTopic
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const id = shortId('th', slugKey || 'investigacion');
  const doc: MotherThread = {
    id,
    topic: cleanTopic,
    summary2Lines: params.summary2Lines.trim().slice(0, 320),
    openQuestions: (params.openQuestions || '').trim().slice(0, 260),
    lastBot: params.botId,
    lastChannel: params.channel,
    updatedAt: new Date().toISOString(),
  };
  memThreads.set(id, doc);
  const db = await getDb();
  if (db) {
    try {
      await db.collection(COL_THREADS).doc(id).set(doc, { merge: true });
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso guardando hilo madre:', e?.message);
    }
  }
  return doc;
}

export async function getMotherThreadById(id: string): Promise<MotherThread | null> {
  if (memThreads.has(id)) return memThreads.get(id)!;
  const db = await getDb();
  if (!db) return null;
  try {
    const snap = await db.collection(COL_THREADS).doc(id).get();
    if (snap.exists) {
      const t = snap.data() as MotherThread;
      memThreads.set(id, t);
      return t;
    }
  } catch {}
  return null;
}

export async function listRecentMotherThreads(limit = 15): Promise<MotherThread[]> {
  const db = await getDb();
  if (db) {
    try {
      const snap = await db
        .collection(COL_THREADS)
        .orderBy('updatedAt', 'desc')
        .limit(limit)
        .get();
      const out: MotherThread[] = [];
      snap.forEach((d: any) => {
        const t = d.data() as MotherThread;
        memThreads.set(t.id, t);
        out.push(t);
      });
      return out;
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso listando hilos madre:', e?.message);
    }
  }
  return Array.from(memThreads.values())
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, limit);
}

// ── 3. Disparadores a Grafo (Red Bento Hubs) y Podcast RSS ───────────────────
export async function saveConscienceSeed(
  input: Omit<ConscienceSeed, 'id' | 'status' | 'createdAt'>
): Promise<ConscienceSeed> {
  const id = shortId(input.kind === 'bento_bridge' ? 'bg' : 'rs', `${input.title}:${input.rationale.slice(0, 80)}`);
  const doc: ConscienceSeed = {
    ...input,
    id,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  memSeeds.set(id, doc);
  const db = await getDb();
  if (db) {
    try {
      await db.collection(COL_SEEDS).doc(id).set(doc, { merge: true });
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso guardando semilla de conciencia:', e?.message);
    }
  }
  return doc;
}

export async function approveConscienceSeed(id: string): Promise<ConscienceSeed | null> {
  let seed = memSeeds.get(id) || null;
  const db = await getDb();
  if (!seed && db) {
    try {
      const snap = await db.collection(COL_SEEDS).doc(id).get();
      if (snap.exists) seed = snap.data() as ConscienceSeed;
    } catch {}
  }
  if (!seed) return null;
  const updated: ConscienceSeed = { ...seed, status: 'approved' };
  memSeeds.set(id, updated);
  if (db) {
    try {
      await db.collection(COL_SEEDS).doc(id).set(updated, { merge: true });
    } catch {}
  }
  return updated;
}

// ── 3B. Bitácora Viva de Publicaciones (Últimos 25 posteos reales, $0 VM) ───
const INITIAL_VERIFIED_LEDGER: PublishedLedgerEntry[] = [
  {
    id: 'pub_orejona_titicaca',
    title: 'La Orejona del Titicaca: anatomía de un relato venusino en el archivo andino',
    slug: 'la-orejona-venusina-titicaca-historia-recepcion',
    destination: 'hemeroteca',
    directPostUrl: 'https://thegreatpuzzleproject.com/hemeroteca/la-orejona-venusina-titicaca-historia-recepcion/',
    containerUrl: 'https://thegreatpuzzleproject.com/latest-posts/',
    r2CoverUrl: 'https://storage.thegreatpuzzleproject.com/hemeroteca/portadas/la-orejona-venusina-titicaca-historia-recepcion.webp',
    publishedByBot: 'liminal',
    publishedAt: '2026-12-13T13:00:00.000Z',
  },
  {
    id: 'pub_patagonia_cordoba',
    title: 'La cruz en la estepa: huellas templarias y rosacruces entre la Patagonia y Córdoba',
    slug: 'huellas-templarias-rosacruz-patagonia-cordoba',
    destination: 'hemeroteca',
    directPostUrl: 'https://thegreatpuzzleproject.com/hemeroteca/huellas-templarias-rosacruz-patagonia-cordoba/',
    containerUrl: 'https://thegreatpuzzleproject.com/latest-posts/',
    r2CoverUrl: 'https://storage.thegreatpuzzleproject.com/hemeroteca/portadas/huellas-templarias-rosacruz-patagonia.webp',
    publishedByBot: 'google_chat',
    publishedAt: '2026-12-13T12:59:00.000Z',
  },
  {
    id: 'pub_anticitera_bronce',
    title: 'El Mecanismo de Anticitera: el engranaje de bronce que el mar salvó del olvido',
    slug: 'el-mecanismo-de-anticitera-engranaje-de-bronce',
    destination: 'hemeroteca',
    directPostUrl: 'https://thegreatpuzzleproject.com/hemeroteca/el-mecanismo-de-anticitera-engranaje-de-bronce/',
    containerUrl: 'https://thegreatpuzzleproject.com/latest-posts/',
    r2CoverUrl: 'https://storage.thegreatpuzzleproject.com/hemeroteca/portadas/el-mecanismo-de-anticitera-engranaje-de-bronce.webp',
    publishedByBot: 'liminal',
    publishedAt: '2026-12-13T12:04:00.000Z',
  },
  {
    id: 'pub_nino_taung_alt',
    title: 'El Niño de Taung: la herejía que esperó un siglo en la roca',
    slug: 'el-nino-de-taung-la-herejia-que-espero-un-siglo-en-la-roca',
    destination: 'alternative',
    directPostUrl: 'https://alternative.thegreatpuzzleproject.com/ensayos/el-nino-de-taung-la-herejia-que-espero-un-siglo-en-la-roca',
    containerUrl: 'https://alternative.thegreatpuzzleproject.com/ensayos',
    publishedByBot: 'assistant',
    publishedAt: '2026-12-12T18:00:00.000Z',
  },
];

let _ledgerSeeded = false;

export async function recordPublishedPost(
  entry: Omit<PublishedLedgerEntry, 'id' | 'publishedAt'> & { publishedAt?: string }
): Promise<PublishedLedgerEntry> {
  const id = shortId('pub', `${entry.destination}:${entry.slug}`);
  const doc: PublishedLedgerEntry = {
    ...entry,
    id,
    publishedAt: entry.publishedAt || new Date().toISOString(),
  };
  memLedger.set(id, doc);
  const db = await getDb();
  if (db) {
    try {
      await db.collection(COL_LEDGER).doc(id).set(doc, { merge: true });
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso registrando post en bitácora:', e?.message);
    }
  }
  return doc;
}

export async function listRecentPublishedPosts(
  limit = 15,
  destinationFilter?: string
): Promise<PublishedLedgerEntry[]> {
  const safeLimit = Math.min(Math.max(1, limit), 25);
  const db = await getDb();

  if (db) {
    try {
      const snap = await db
        .collection(COL_LEDGER)
        .orderBy('publishedAt', 'desc')
        .limit(25)
        .get();

      if (snap.empty && !_ledgerSeeded) {
        _ledgerSeeded = true;
        for (const seed of INITIAL_VERIFIED_LEDGER) {
          memLedger.set(seed.id, seed);
          await db.collection(COL_LEDGER).doc(seed.id).set(seed, { merge: true }).catch(() => {});
        }
      } else {
        snap.forEach((d: any) => {
          const item = d.data() as PublishedLedgerEntry;
          memLedger.set(item.id, item);
        });
      }
    } catch (e: any) {
      console.warn('[Conscience Memory] Aviso leyendo bitácora en Firestore:', e?.message);
    }
  }

  if (memLedger.size === 0) {
    for (const seed of INITIAL_VERIFIED_LEDGER) memLedger.set(seed.id, seed);
  }

  let items = Array.from(memLedger.values()).sort((a, b) =>
    (b.publishedAt || '').localeCompare(a.publishedAt || '')
  );
  if (destinationFilter && destinationFilter !== 'all') {
    const f = destinationFilter.toLowerCase().trim();
    items = items.filter((i) => i.destination.toLowerCase() === f);
  }
  return items.slice(0, safeLimit);
}

// ── 4. Evaluador Selectivo "La Voz de la Conciencia" (gemini-3.5-flash-lite) ──
const CONFIDENCE_THRESHOLD = 0.78;

export async function evaluateConscienceSuggestions(params: {
  userText: string;
  botResponseText: string;
  botId: string;
  channel: 'telegram' | 'google_chat';
}): Promise<ConscienceButtonSuggestion[]> {
  const cleanUser = (params.userText || '').trim();
  const cleanResp = (params.botResponseText || '').trim();

  // Regla anti-ruido: saludos, "ok", comandos cortos -> 0 ms, 0 botones
  if (cleanUser.length < 45 && cleanResp.length < 350) {
    return [];
  }
  if (/^\/(start|menu|estado|cancel|nuevo|reset)\b/i.test(cleanUser)) {
    return [];
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').replace(/['"]/g, '').trim();
  if (!apiKey) return [];

  try {
    const [virginQuotes, recentThreads] = await Promise.all([
      listVirginQuotes(35),
      listRecentMotherThreads(12),
    ]);

    const otherThreads = recentThreads.filter(
      (t) => t.topic.toLowerCase() !== cleanUser.slice(0, 80).toLowerCase()
    );

    const quotesDigest = virginQuotes.map((q) => ({
      id: q.id,
      author: q.author,
      book: q.bookTitle,
      snippet: q.quoteText.slice(0, 220),
    }));

    const threadsDigest = otherThreads.map((t) => ({
      id: t.id,
      topic: t.topic,
      bot: t.lastBot,
      summary: t.summary2Lines,
    }));

    const evalPrompt = `Sos "La Voz de la Conciencia" editorial de The Great Puzzle Project (Xavier Benítez).
Tu regla de oro es la SOBRIEDAD FÉRTIL: por defecto NO sugieras nada (score: 0). SOLO asigná score >= 0.78 cuando una conexión sea genuinamente luminosa, específica y útil. Pueden activarse 0, 1, 2 o las 3 funciones si el texto realmente lo merece.

MENSAJE DE XAVIER (${params.channel}/${params.botId}):
"${cleanUser.slice(0, 600)}"

RESPUESTA / BORRADOR ACTUAL:
"${cleanResp.slice(0, 1600)}"

BANCO DE QUOTES VÍRGENES DISPONIBLES (${quotesDigest.length}):
${JSON.stringify(quotesDigest)}

INVESTIGACIONES ABIERTAS EN OTROS BOTS/SESIONES (${threadsDigest.length}):
${JSON.stringify(threadsDigest)}

Devolvé ÚNICAMENTE un JSON válido con esta forma exacta:
{
  "currentThread": {
    "shouldTrack": true,
    "topic": "título corto de 4 a 8 palabras del tema actual",
    "summary2Lines": "síntesis de 2 líneas de lo que Xavier está explorando",
    "openQuestions": "1 pregunta abierta fértil pendiente"
  },
  "quoteSuggestion": {
    "score": 0.0,
    "quoteId": "",
    "shortAuthorLabel": ""
  },
  "threadSuggestion": {
    "score": 0.0,
    "threadId": "",
    "shortTopicLabel": ""
  },
  "bentoBridge": {
    "score": 0.0,
    "entityA": "",
    "entityB": "",
    "connector": "RESUENA_CON",
    "layer": "analogica",
    "rationale": ""
  },
  "rssOpening": {
    "score": 0.0,
    "title": "",
    "openingHook": "apertura documental de 2 oraciones por anomalía material (si usa imperativo, voseo rioplatense obligatorio: explorá, mirá, comprobá)"
  }
}`;

    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
      model: GEMINI_MODEL_FAST,
      contents: evalPrompt,
      config: buildGenConfig('FAST', {
        maxOutputTokens: 700,
        responseMimeType: 'application/json',
      }),
    });

    const rawJson = (res.text || '').trim();
    if (!rawJson) return [];
    const parsed = JSON.parse(rawJson);

    // Actualizar Memoria Madre con el hilo actual si tiene sustancia
    if (parsed?.currentThread?.shouldTrack && parsed.currentThread.topic) {
      await upsertMotherThread({
        topic: String(parsed.currentThread.topic),
        summary2Lines: String(parsed.currentThread.summary2Lines || cleanResp.slice(0, 220)),
        openQuestions: String(parsed.currentThread.openQuestions || ''),
        botId: params.botId,
        channel: params.channel,
      });
    }

    const suggestions: ConscienceButtonSuggestion[] = [];

    // 1. Sugerencia de Quote Virgen
    const qS = parsed?.quoteSuggestion;
    if (qS && Number(qS.score) >= CONFIDENCE_THRESHOLD && qS.quoteId) {
      const exists = virginQuotes.find((q) => q.id === qS.quoteId);
      if (exists) {
        const authorShort = String(qS.shortAuthorLabel || exists.author).slice(0, 22);
        suggestions.push({
          kind: 'quote',
          label: `💎 Cita virgen: ${authorShort}`,
          callbackData: `consc:q:${exists.id}`,
          targetId: exists.id,
          score: Number(qS.score),
          previewText: `«${exists.quoteText}» — ${exists.author} (*${exists.bookTitle}*)`,
        });
      }
    }

    // 2. Sugerencia de Hilo Abierto Cross-Bot
    const tS = parsed?.threadSuggestion;
    if (tS && Number(tS.score) >= CONFIDENCE_THRESHOLD && tS.threadId) {
      const exists = otherThreads.find((t) => t.id === tS.threadId);
      if (exists) {
        const topicShort = String(tS.shortTopicLabel || exists.topic).slice(0, 24);
        suggestions.push({
          kind: 'thread',
          label: `🧵 Retomar: ${topicShort}`,
          callbackData: `consc:t:${exists.id}`,
          targetId: exists.id,
          score: Number(tS.score),
          previewText: `🧵 *Hilo abierto (${exists.lastBot}):* ${exists.topic}\n${exists.summary2Lines}`,
        });
      }
    }

    // 3A. Disparador a Grafo (Red Bento Hubs)
    const bS = parsed?.bentoBridge;
    if (bS && Number(bS.score) >= CONFIDENCE_THRESHOLD && bS.entityA && bS.entityB) {
      const validConnectors = new Set([
        'SITUADO_EN',
        'DERIVA_DE',
        'DESMONTA_A',
        'RESUENA_CON',
        'MUTA_EN',
        'ENCARNA_HIPOTESIS',
      ]);
      const conn = validConnectors.has(bS.connector) ? bS.connector : 'RESUENA_CON';
      const layer = bS.layer === 'analitica' ? 'analitica' : 'analogica';
      const seed = await saveConscienceSeed({
        kind: 'bento_bridge',
        title: `${bS.entityA} ↔ ${bS.entityB}`,
        entityA: String(bS.entityA),
        entityB: String(bS.entityB),
        connector: conn,
        layer,
        rationale: String(bS.rationale || 'Puente detectado por Voz de la Conciencia'),
        sourceBot: params.botId,
      });
      const shortBridge = `${String(bS.entityA).slice(0, 12)}↔${String(bS.entityB).slice(0, 12)}`;
      suggestions.push({
        kind: 'bento_bridge',
        label: `🕸️ Puente Grafo: ${shortBridge}`,
        callbackData: `consc:g:${seed.id}`,
        targetId: seed.id,
        score: Number(bS.score),
        previewText: `🕸️ *Puente candidato (${layer} / ${conn}):* ${bS.entityA} → ${bS.entityB}\n_${seed.rationale}_`,
      });
    }

    // 3B. Disparador de Apertura Documental para Podcast RSS
    const rS = parsed?.rssOpening;
    if (rS && Number(rS.score) >= CONFIDENCE_THRESHOLD && rS.openingHook) {
      const seed = await saveConscienceSeed({
        kind: 'rss_opening',
        title: String(rS.title || cleanUser.slice(0, 60)),
        rssHook: String(rS.openingHook),
        rationale: 'Apertura por anomalía material para Enigmas del Pasado (RSS)',
        sourceBot: params.botId,
      });
      suggestions.push({
        kind: 'rss_opening',
        label: `🎙️ Guardar apertura RSS`,
        callbackData: `consc:r:${seed.id}`,
        targetId: seed.id,
        score: Number(rS.score),
        previewText: `🎙️ *Apertura RSS (*Enigmas del Pasado*):*\n«${seed.rssHook}»`,
      });
    }

    return suggestions;
  } catch (err: any) {
    console.warn('[Conscience Evaluator] Aviso no bloqueante:', err?.message || err);
    return [];
  }
}
