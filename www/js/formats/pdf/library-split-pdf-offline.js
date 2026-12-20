/**
 * Motor Off-line (0 tokens IA) de Pré-análise de PDFs Divididos em Partes (v2.0).
 * Executa ANTES dos Metadados IA (manualmente no Passo 1 ou automaticamente ao iniciar o lote):
 * 1. Agrupa PDFs exclusivamente pela MESMA PASTA FÍSICA (nunca cruza pastas diferentes).
 * 2. Identifica obras divididas artificialmente em partes (ex.: Parte 1/2/3, págs. 1-150,
 *    Bíblia dividida nos livros bíblicos, dicionários/enciclopédias divididos por letras A–Z),
 *    onde apenas 1 arquivo-matriz tem a capa/primeiras páginas com informações editoriais.
 * 3. Protege rigorosamente livros divididos de fábrica (Volumes, Tomos, Livros 1/2, Cadernos,
 *    Fascículos, Séries ou obras com ficha catalográfica própria em 2+ arquivos): estes seguem
 *    como livros individuais para a IA ler as informações dentro de cada um.
 * 4. Usa extração real de texto PDF (PdfBox digital + fallback OCR local) nas páginas 1–4 e,
 *    como exceção quando não há ficha no início, verifica também as últimas 2 páginas (colofão).
 * 5. Propaga os metadados do arquivo-matriz para as partes filhas acrescentando apenas o
 *    diferenciador da parte no título, sem gastar tokens extras e sem alterar Pessoal.
 */

import { appLogger } from '../../core/logger.js';
import { eventBus, EVENTS } from '../../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from '../../ai/ai-background-controller.js';
import {
  queryLibraryBooks,
  inspectLibraryBookForAi,
  updateLibraryBookMeta
} from '../library-service.js';
import {
  isPdfOfflineOcrAvailable,
  extractPdfTextPages
} from '../library-pdf-ocr-service.js';

const STORAGE_KEY = 'estudo_biblico_split_pdf_map_v1';
const FETCH_PAGE_SIZE = 200;
const MAX_FETCH_BATCHES = 1000;

const PLACEHOLDER_AUTHOR_RE = /^(?:an[oô]nimo|anonymous|desconhecido|unknown|sem\s+autor|n[aã]o\s+informado|n\/a|none|null|-|—)$/i;
const PLACEHOLDER_PUBLISHER_RE = /^(?:sem\s+editora|desconhecida?|unknown|n[aã]o\s+informada?|n\/a|none|null|-|—)$/i;

const FRONT_MATTER_RE = /(?:^|[\s._\-–—/()[\]])(capa|cover|introdu[cç][aã]o|introduction|pref[aá]cio|preface|apresenta[cç][aã]o|[ií]ndice|sum[aá]rio|contents?|ficha\s+catalogr[aá]fica|informa[cç][oõ]es|preliminares|folha\s+de\s+rosto|pr[oó]logo)(?:$|[\s._\-–—/()[\]0-9])/i;
const BACK_MATTER_RE = /(?:^|[\s._\-–—/()[\]])(ap[eê]ndice|appendix|anexo|concord[aâ]ncia|mapas?|maps?|gloss[aá]rio|bibliografia|posf[aá]cio|notas\s+finais)(?:$|[\s._\-–—/()[\]0-9])/i;
// Padrões editoriais de fábrica (NUNCA confundir com divisão artificial em partes)
const FACTORY_VOLUME_RE = /(?:^|[\s._\-–—/()[\]])(?:vol(?:ume|s?\.?)?|tomo|t\.|v\.|livro|book|caderno|fasc[ií]culo|s[eé]rie|cole[cç][aã]o)\s*(?:n[º°.]?\s*)?(?:0*[1-9]\d?|[ivx]{1,5})\b|(?:^|[\s._\-–—/()[\]])v0*[1-9]\d?(?:$|[\s._\-–—/()[\]])/i;
const DICTIONARY_HINT_RE = /\b(?:dicion[aá]rio|dictionary|enciclop[eé]dia|encyclopedia|l[eé]xico|lexicon|gloss[aá]rio|glossary|vocabul[aá]rio|concord[aâ]ncia|champlin|wycliffe|vine|strong)\b/i;
const EDITORIAL_TEXT_HINT_RE = /\b(?:isbn|ficha\s+catalogr[aá]fica|dados\s+internacionais\s+de\s+cataloga|cataloging[-\s]in[-\s]publication|copyright|todos\s+os\s+direitos|direitos\s+autorais|all\s+rights\s+reserved|editora|publicado\s+por|impresso\s+no\s+brasil|impresso\s+em|colof[aã]o|acabou[-\s]se\s+de\s+imprimir|edi[cç][aã]o\s+brasileira|tradu[cç][aã]o\s+de|cdd|cdu|publishing|press)\b|©/i;

// Tabela canônica de livros bíblicos: [Nome canônico, regex nomes completos, regex abreviações curtas]
const BIBLE_BOOK_PATTERNS = [
  ['Gênesis', /^(?:g[eê]nesis|genesis)$/i, /^(?:gn|gen)$/i],
  ['Êxodo', /^(?:[eê]xodo|exodus)$/i, /^(?:ex|exo)$/i],
  ['Levítico', /^(?:lev[ií]tico|leviticus)$/i, /^(?:lv|lev)$/i],
  ['Números', /^(?:n[uú]meros|numbers)$/i, /^(?:nm|num)$/i],
  ['Deuteronômio', /^(?:deuteron[oô]mio|deuteronomy)$/i, /^(?:dt|deut)$/i],
  ['Josué', /^(?:josu[eé]|joshua)$/i, /^(?:js|jos|josh)$/i],
  ['Juízes', /^(?:ju[ií]zes|judges|jueces)$/i, /^(?:jz|jdg|judg)$/i],
  ['Rute', /^(?:rute|ruth)$/i, /^(?:rt|rut)$/i],
  ['1 Samuel', /^(?:1\s*samuel|i\s*samuel)$/i, /^(?:1sm|1sam|1\s*sm|1\s*sam)$/i],
  ['2 Samuel', /^(?:2\s*samuel|ii\s*samuel)$/i, /^(?:2sm|2sam|2\s*sm|2\s*sam)$/i],
  ['1 Reis', /^(?:1\s*reis|1\s*kings|1\s*reyes|i\s*reis)$/i, /^(?:1rs|1kgs|1ki|1\s*rs)$/i],
  ['2 Reis', /^(?:2\s*reis|2\s*kings|2\s*reyes|ii\s*reis)$/i, /^(?:2rs|2kgs|2ki|2\s*rs)$/i],
  ['1 Crônicas', /^(?:1\s*cr[oô]nicas|1\s*chronicles|1\s*cr[oó]nicas|i\s*cr[oô]nicas)$/i, /^(?:1cr|1chr|1\s*cr)$/i],
  ['2 Crônicas', /^(?:2\s*cr[oô]nicas|2\s*chronicles|2\s*cr[oó]nicas|ii\s*cr[oô]nicas)$/i, /^(?:2cr|2chr|2\s*cr)$/i],
  ['Esdras', /^(?:esdras|ezra)$/i, /^(?:ed|ezr)$/i],
  ['Neemias', /^(?:neemias|nehemiah|nehem[ií]as)$/i, /^(?:ne|neh)$/i],
  ['Ester', /^(?:ester|esther)$/i, /^(?:et|est)$/i],
  ['Jó', /^(?:j[oó]|job)$/i, null],
  ['Salmos', /^(?:salmos?|psalms?)$/i, /^(?:sl|ps|psa)$/i],
  ['Provérbios', /^(?:prov[eé]rbios|proverbs)$/i, /^(?:pv|pr|prov)$/i],
  ['Eclesiastes', /^(?:eclesiastes|ecclesiastes)$/i, /^(?:ec|ecc|eccl)$/i],
  ['Cânticos', /^(?:c[aâ]nticos?(?:\s+dos\s+c[aâ]nticos)?|cantares|song\s+of\s+(?:songs|solomon))$/i, /^(?:ct|cant|sng|sos)$/i],
  ['Isaías', /^(?:isa[ií]as|isaiah)$/i, /^(?:is|isa)$/i],
  ['Jeremias', /^(?:jeremias|jeremiah|jerem[ií]as)$/i, /^(?:jr|jer)$/i],
  ['Lamentações', /^(?:lamenta[cç][oõ]es(?:\s+de\s+jeremias)?|lamentations|lamentaciones)$/i, /^(?:lm|lam)$/i],
  ['Ezequiel', /^(?:ezequiel|ezekiel)$/i, /^(?:ez|ezek)$/i],
  ['Daniel', /^(?:daniel)$/i, /^(?:dn|dan)$/i],
  ['Oséias', /^(?:os[eé]ias|hosea|oseas)$/i, /^(?:os|hos)$/i],
  ['Joel', /^(?:joel)$/i, /^(?:jl)$/i],
  ['Amós', /^(?:am[oó]s|amos)$/i, /^(?:am)$/i],
  ['Obadias', /^(?:obadias|obadiah|abd[ií]as)$/i, /^(?:ob|oba|obad)$/i],
  ['Jonas', /^(?:jonas|jonah|jon[aá]s)$/i, /^(?:jn|jon)$/i],
  ['Miquéias', /^(?:miqu[eé]ias|micah|miqueas)$/i, /^(?:mq|mic)$/i],
  ['Naum', /^(?:naum|nahum|nah[uú]m)$/i, /^(?:na|nah)$/i],
  ['Habacuque', /^(?:habacuque|habakkuk|habacuc)$/i, /^(?:hc|hab)$/i],
  ['Sofonias', /^(?:sofonias|zephaniah|sofon[ií]as)$/i, /^(?:sf|zep|zeph)$/i],
  ['Ageu', /^(?:ageu|haggai|hageo)$/i, /^(?:ag|hag)$/i],
  ['Zacarias', /^(?:zacarias|zechariah|zacar[ií]as)$/i, /^(?:zc|zec|zech)$/i],
  ['Malaquias', /^(?:malaquias|malachi|malaqu[ií]as)$/i, /^(?:ml|mal)$/i],
  ['Tobias', /^(?:tobias|tobit)$/i, /^(?:tb|tob)$/i],
  ['Judite', /^(?:judite|judith)$/i, /^(?:jdt)$/i],
  ['Sabedoria', /^(?:sabedoria(?:\s+de\s+salom[aã]o)?|wisdom)$/i, /^(?:sb|wis)$/i],
  ['Eclesiástico', /^(?:eclesi[aá]stico|sir[aá]cida|sirach)$/i, /^(?:eclo|sir)$/i],
  ['Baruc', /^(?:baruc|baruque|baruch)$/i, /^(?:br|bar)$/i],
  ['1 Macabeus', /^(?:1\s*macabeus|1\s*maccabees)$/i, /^(?:1mc|1macc|1\s*mc)$/i],
  ['2 Macabeus', /^(?:2\s*macabeus|2\s*maccabees)$/i, /^(?:2mc|2macc|2\s*mc)$/i],
  ['Mateus', /^(?:mateus|matthew|mateo)$/i, /^(?:mt|mat|matt)$/i],
  ['Marcos', /^(?:marcos|mark)$/i, /^(?:mc|mk|mrk)$/i],
  ['Lucas', /^(?:lucas|luke)$/i, /^(?:lc|lk|luk)$/i],
  ['João', /^(?:jo[aã]o|john|juan)$/i, /^(?:jo|jn|jhn)$/i],
  ['Atos', /^(?:atos(?:\s+dos\s+ap[oó]stolos)?|acts|hechos)$/i, /^(?:at|act)$/i],
  ['Romanos', /^(?:romanos|romans)$/i, /^(?:rm|rom)$/i],
  ['1 Coríntios', /^(?:1\s*cor[ií]ntios|1\s*corinthians|i\s*cor[ií]ntios)$/i, /^(?:1co|1cor|1\s*co|1\s*cor)$/i],
  ['2 Coríntios', /^(?:2\s*cor[ií]ntios|2\s*corinthians|ii\s*cor[ií]ntios)$/i, /^(?:2co|2cor|2\s*co|2\s*cor)$/i],
  ['Gálatas', /^(?:g[aá]latas|galatians)$/i, /^(?:gl|gal)$/i],
  ['Efésios', /^(?:ef[eé]sios|ephesians)$/i, /^(?:ef|eph)$/i],
  ['Filipenses', /^(?:filipenses|philippians)$/i, /^(?:fp|php|phil)$/i],
  ['Colossenses', /^(?:colossenses|colossians|colosenses)$/i, /^(?:cl|col)$/i],
  ['1 Tessalonicenses', /^(?:1\s*tessalonicenses|1\s*thessalonians|1\s*tesalonicenses)$/i, /^(?:1ts|1th|1thess|1\s*ts)$/i],
  ['2 Tessalonicenses', /^(?:2\s*tessalonicenses|2\s*thessalonians|2\s*tesalonicenses)$/i, /^(?:2ts|2th|2thess|2\s*ts)$/i],
  ['1 Timóteo', /^(?:1\s*tim[oó]teo|1\s*timothy)$/i, /^(?:1tm|1ti|1tim|1\s*tm)$/i],
  ['2 Timóteo', /^(?:2\s*tim[oó]teo|2\s*timothy)$/i, /^(?:2tm|2ti|2tim|2\s*tm)$/i],
  ['Tito', /^(?:tito|titus)$/i, /^(?:tt|tit)$/i],
  ['Filemom', /^(?:filemom|filemon|philemon)$/i, /^(?:fm|flm|phm|phlm)$/i],
  ['Hebreus', /^(?:hebreus|hebrews|hebreos)$/i, /^(?:hb|heb)$/i],
  ['Tiago', /^(?:tiago|james|santiago)$/i, /^(?:tg|jas)$/i],
  ['1 Pedro', /^(?:1\s*pedro|1\s*peter)$/i, /^(?:1pe|1pt|1pet|1\s*pe)$/i],
  ['2 Pedro', /^(?:2\s*pedro|2\s*peter)$/i, /^(?:2pe|2pt|2pet|2\s*pe)$/i],
  ['1 João', /^(?:1\s*jo[aã]o|1\s*john|1\s*juan)$/i, /^(?:1jo|1jn|1\s*jo)$/i],
  ['2 João', /^(?:2\s*jo[aã]o|2\s*john|2\s*juan)$/i, /^(?:2jo|2jn|2\s*jo)$/i],
  ['3 João', /^(?:3\s*jo[aã]o|3\s*john|3\s*juan)$/i, /^(?:3jo|3jn|3\s*jo)$/i],
  ['Judas', /^(?:judas|jude)$/i, /^(?:jd|jud)$/i],
  ['Apocalipse', /^(?:apocalipse|revelation|apocalipsis)$/i, /^(?:ap|rev)$/i]
];

const jobState = {
  running: false,
  paused: false,
  done: 0,
  target: 0,
  totalPdfsInScope: 0,
  bucketsAnalyzed: 0,
  clustersFound: 0,
  partsLinked: 0,
  partsPropagatedOffline: 0,
  factoryMultiVolSkipped: 0,
  currentTitle: '',
  statusMsg: '',
  recentLogs: []
};

let activeBgTask = null;
let memorySnapshot = null;
const jobListeners = new Set();

function createEmptySnapshot() {
  return {
    version: 3,
    lastRunAt: 0,
    totalPdfsScanned: 0,
    totalCandidatesInspected: 0,
    clustersFound: 0,
    partsLinked: 0,
    partsPropagatedOffline: 0,
    factoryMultiVolSkipped: 0,
    analyzedFolders: {},
    clusters: [],
    byBookId: {}
  };
}

// Persistência no IndexedDB (o mapa de 24 mil livros não cabe bem no
// localStorage e o JSON.stringify a cada cluster travava a WebView).
// A API síncrona em memória continua a mesma; a gravação é agrupada
// (debounce) e a leitura antiga do localStorage migra uma única vez.
const SPLIT_IDB_NAME = 'gobible_split_pdf_map_v1';
const SPLIT_IDB_STORE = 'snapshot';
let splitIdbPromise = null;
let splitHydrationPromise = null;
let splitSaveTimer = null;
let splitSavePending = null;
let splitDirtySinceHydration = false;

function openSplitIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (splitIdbPromise) return splitIdbPromise;
  splitIdbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(SPLIT_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SPLIT_IDB_STORE)) {
          db.createObjectStore(SPLIT_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Fecha se outra instância (tela dividida) pedir upgrade de versão.
        db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } splitIdbPromise = null; };
        resolve(db);
      };
      req.onblocked = () => { splitIdbPromise = null; resolve(null); };
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
  return splitIdbPromise;
}

async function idbReadSnapshot() {
  const db = await openSplitIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(SPLIT_IDB_STORE, 'readonly')
        .objectStore(SPLIT_IDB_STORE).get('current');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

async function idbWriteSnapshot(snap) {
  const db = await openSplitIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SPLIT_IDB_STORE, 'readwrite');
      tx.objectStore(SPLIT_IDB_STORE).put(snap, 'current');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });
}

async function idbClearSnapshot() {
  const db = await openSplitIdb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(SPLIT_IDB_STORE, 'readwrite');
      tx.objectStore(SPLIT_IDB_STORE).delete('current');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch (err) {
      resolve();
    }
  });
}

function normalizeSnapshot(parsed) {
  if (!parsed || typeof parsed !== 'object') return createEmptySnapshot();
  return {
    ...createEmptySnapshot(),
    ...parsed,
    analyzedFolders: parsed.analyzedFolders && typeof parsed.analyzedFolders === 'object' ? parsed.analyzedFolders : {},
    clusters: Array.isArray(parsed.clusters) ? parsed.clusters : [],
    byBookId: parsed.byBookId && typeof parsed.byBookId === 'object' ? parsed.byBookId : {}
  };
}

function ensureSplitSnapshotHydrated() {
  if (splitHydrationPromise) return splitHydrationPromise;
  splitHydrationPromise = (async () => {
    const stored = await idbReadSnapshot();
    if (stored && !splitDirtySinceHydration) {
      memorySnapshot = normalizeSnapshot(stored);
      notifyJobListeners();
    }
  })().catch(() => {});
  return splitHydrationPromise;
}

function loadStoredSnapshot() {
  if (memorySnapshot && typeof memorySnapshot === 'object') {
    return memorySnapshot;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      // Migração única: lê o mapa antigo, grava no IndexedDB e só
      // apaga o localStorage depois da gravação confirmada.
      memorySnapshot = normalizeSnapshot(JSON.parse(raw));
      const toMigrate = memorySnapshot;
      idbWriteSnapshot(toMigrate).then((ok) => {
        if (ok) {
          try { window.localStorage.removeItem(STORAGE_KEY); } catch (err) { /* noop */ }
        }
      }).catch(() => {});
      splitHydrationPromise = Promise.resolve();
      return memorySnapshot;
    }
  } catch (err) {
    // localStorage ilegível: segue para o IndexedDB.
  }
  memorySnapshot = createEmptySnapshot();
  ensureSplitSnapshotHydrated();
  return memorySnapshot;
}

function saveStoredSnapshot(snap) {
  memorySnapshot = snap;
  splitDirtySinceHydration = true;
  splitSavePending = snap;
  // Agrupa gravações do laço de clusters: uma escrita por pausa/fim,
  // nunca um JSON.stringify do mapa inteiro a cada cluster.
  if (splitSaveTimer !== null) return;
  splitSaveTimer = window.setTimeout(() => {
    splitSaveTimer = null;
    const pending = splitSavePending;
    splitSavePending = null;
    if (!pending) return;
    idbWriteSnapshot(pending).then((ok) => {
      if (!ok) {
        appLogger.warn('SPLIT_PDF',
          'Falha ao salvar mapa de PDFs divididos no IndexedDB (mantido em memória)');
      }
    }).catch(() => {});
  }, 800);
}

export function getSplitPdfAnalysisSnapshot() {
  return loadStoredSnapshot();
}

export function getSplitInfoForBook(bookId) {
  const idStr = String(Number(bookId) || 0);
  if (idStr === '0') return null;
  const snap = loadStoredSnapshot();
  const entry = snap.byBookId && snap.byBookId[idStr];
  return entry ? { ...entry } : null;
}

export function getSplitClusterById(clusterId) {
  const cid = String(clusterId || '').trim();
  if (!cid) return null;
  const snap = loadStoredSnapshot();
  const found = (snap.clusters || []).find((c) => c && c.id === cid);
  return found ? { ...found, parts: Array.isArray(found.parts) ? found.parts.slice() : [] } : null;
}

export function clearSplitPdfAnalysisCache() {
  memorySnapshot = createEmptySnapshot();
  splitDirtySinceHydration = true;
  splitSavePending = null;
  if (splitSaveTimer !== null) {
    window.clearTimeout(splitSaveTimer);
    splitSaveTimer = null;
  }
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (err) { /* noop */ }
  idbClearSnapshot().catch(() => {});
}

export function getSplitPdfJobState() {
  return {
    ...jobState,
    recentLogs: jobState.recentLogs.slice()
  };
}

export function subscribeSplitPdfJob(fn) {
  if (typeof fn !== 'function') return () => {};
  jobListeners.add(fn);
  try { fn(getSplitPdfJobState()); } catch (err) { /* noop */ }
  return () => jobListeners.delete(fn);
}

function notifyJobListeners() {
  const snap = getSplitPdfJobState();
  for (const fn of jobListeners) {
    try { fn(snap); } catch (err) { /* noop */ }
  }
}

function pushJobLog({ ok = true, title = '', detail = '' } = {}) {
  const prefix = ok ? '✓' : '•';
  jobState.recentLogs.unshift({
    ok: Boolean(ok),
    err: !ok,
    title: String(title || ''),
    detail: String(detail || ''),
    text: `${prefix} ${title}${detail ? `: ${detail}` : ''}`
  });
  if (jobState.recentLogs.length > 25) {
    jobState.recentLogs.length = 25;
  }
}

export function pauseSplitPdfJob() {
  if (!jobState.running || !activeBgTask) return false;
  return pauseBackgroundTask();
}

export function resumeSplitPdfJob() {
  if (!jobState.running || !activeBgTask) return false;
  return resumeBackgroundTask();
}

export function stopSplitPdfJob() {
  if (!activeBgTask) return false;
  return stopBackgroundTask();
}

// ============================================================================
// UTILITÁRIOS DE NOME DE ARQUIVO, LIVRO BÍBLICO E FAIXAS ALFABÉTICAS
// ============================================================================

function getParentFolderPath(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/').trim();
  const idx = clean.lastIndexOf('/');
  return idx > 0 ? clean.slice(0, idx) : '';
}

function getFolderDisplayName(folderPath) {
  const clean = String(folderPath || '').replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  return idx >= 0 ? clean.slice(idx + 1).trim() : clean.trim();
}

function stripPdfExt(name) {
  return String(name || '').replace(/\.pdf$/i, '').trim();
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isRealAuthor(val) {
  const s = String(val || '').trim();
  return Boolean(s && !PLACEHOLDER_AUTHOR_RE.test(s));
}

function isRealPublisher(val) {
  const s = String(val || '').trim();
  return Boolean(s && !PLACEHOLDER_PUBLISHER_RE.test(s));
}

function cleanYearValue(val) {
  if (val === null || val === undefined) return 0;
  const m = String(val).match(/\b(1[4-9]\d{2}|20[0-3]\d)\b/);
  if (!m) return 0;
  const yr = Number(m[1]);
  return (yr >= 1450 && yr <= 2035) ? yr : 0;
}

function cleanBasePrefix(rawPrefix) {
  let s = String(rawPrefix || '')
    .replace(/_/g, ' ')
    .replace(/^\d{1,3}\s*[-–—._)\]]+\s*/, '')
    .replace(/\s*[-–—._([]+\d{1,3}\s*\)?$/, '')
    .replace(/[\s\-–—|:_]+$/g, '')
    .replace(/^[\s\-–—|:_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^\d{1,3}$/.test(s)) return '';
  return s;
}

function matchBibleBookToken(rawToken, { allowShortAbbr = true } = {}) {
  const clean = String(rawToken || '')
    .replace(/_/g, ' ')
    .replace(/^\d{1,3}\s*[-–—._)\]]+\s*/, '')
    .replace(/^livro\s+de\s+/i, '')
    .replace(/^evangelho\s+(?:de|segundo)\s+/i, '')
    .replace(/^ep[ií]stola\s+(?:de|aos?)\s+/i, '')
    .replace(/^carta\s+(?:de|aos?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';

  for (const [canonName, fullRe, abbrRe] of BIBLE_BOOK_PATTERNS) {
    if (fullRe.test(clean)) return canonName;
    if (allowShortAbbr && abbrRe && abbrRe.test(clean)) return canonName;
  }
  return '';
}

/**
 * Reconhece faixas alfabéticas (A–C, Letras D–F, Letra A) ou letra isolada.
 * Retorna `{ label, isExplicit }` para distinguir faixas/rótulos explícitos de letras soltas.
 */
function matchAlphaSliceToken(rawToken, { allowBareSingle = true } = {}) {
  const raw = String(rawToken || '')
    .replace(/^\d{1,3}\s*[-–—._)\]]+\s*/, '')
    .replace(/[()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return null;

  const explicitPrefixRe = /^(?:letras?|verbetes?|se[cç][aã]o|parte|tomo)\s*[:.\-_]?\s*/i;
  const hasExplicitKeyword = explicitPrefixRe.test(raw);
  const clean = raw.replace(explicitPrefixRe, '').trim();
  if (!clean) return null;

  // Faixa de letras: A-C, A - C, A a C, A até C, A_D, D–F
  const rangeMatch = /^([A-Z])\s*(?:[-–—_]|a|ate|até|to)\s*([A-Z])$/i.exec(clean);
  if (rangeMatch) {
    const a = rangeMatch[1].toUpperCase();
    const b = rangeMatch[2].toUpperCase();
    if (a < b) {
      return { label: `Letras ${a}–${b}`, isExplicit: true };
    }
  }

  // Lista explícita curta (ex.: "A, B, C" ou "W/X/Y/Z")
  const listMatch = /^([A-Z](?:\s*[,/&]\s*[A-Z]){1,4})$/i.exec(clean);
  if (listMatch) {
    const letters = listMatch[1].toUpperCase().split(/\s*[,/&]\s*/).filter(Boolean);
    if (letters.length >= 2) {
      return { label: `Letras ${letters[0]}–${letters[letters.length - 1]}`, isExplicit: true };
    }
  }

  // Letra isolada: se tiver "Letra A", é explícita; se for só "A", exige allowBareSingle
  const singleMatch = /^([A-Z])$/i.exec(clean);
  if (singleMatch && (hasExplicitKeyword || allowBareSingle)) {
    return {
      label: `Letra ${singleMatch[1].toUpperCase()}`,
      isExplicit: hasExplicitKeyword
    };
  }

  return null;
}

/**
 * Classifica o nome do arquivo sem confundir sublinhados usados como espaços
 * (ex.: `Criando_filhos_para_o_amanha_..._E.pdf`) com delimitadores de parte.
 */
function parseFilePartSignature(book) {
  const stem = stripPdfExt(book.fileName || book.title || '');
  const underscoreCount = (stem.match(/_/g) || []).length;
  const hasSpaces = /\s/.test(stem);
  const underscoresAsSpaces = !hasSpaces && underscoreCount >= 3;

  // Divide somente em delimitadores reais de seção (nunca em `_` solto de frases longas sem espaço)
  let segments = stem
    .split(/\s+[-–—|]\s+|\s*[:|]\s*|\s*[–—]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 1 && !underscoresAsSpaces && underscoreCount >= 1) {
    const uSegs = stem.split('_').map((s) => s.trim()).filter(Boolean);
    if (uSegs.length >= 2) segments = uSegs;
  } else if (segments.length === 1 && !hasSpaces && stem.includes('-')) {
    const dSegs = stem.split('-').map((s) => s.trim()).filter(Boolean);
    if (dSegs.length >= 2) segments = dSegs;
  }

  const normalizedStem = underscoresAsSpaces ? stem.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : stem;
  const lastSeg = segments.length ? segments[segments.length - 1] : normalizedStem;
  const secondLastSeg = segments.length >= 2 ? segments[segments.length - 2] : '';

  // 1. Checa livro bíblico (inteiro ou no último segmento)
  let bibleBook = '';
  let basePrefix = '';

  if (segments.length >= 2) {
    bibleBook = matchBibleBookToken(lastSeg, { allowShortAbbr: true });
    if (bibleBook) {
      basePrefix = cleanBasePrefix(segments.slice(0, -1).join(' - '));
    } else if (secondLastSeg) {
      bibleBook = matchBibleBookToken(`${secondLastSeg} ${lastSeg}`, { allowShortAbbr: true });
      if (bibleBook) {
        basePrefix = cleanBasePrefix(segments.slice(0, -2).join(' - '));
      }
    }
  }

  if (!bibleBook) {
    bibleBook = matchBibleBookToken(normalizedStem, { allowShortAbbr: true });
    if (bibleBook) {
      basePrefix = '';
    }
  }

  // Fallback para nomes com sublinhado como `Biblia_Sagrada_01_Genesis` (somente nomes completos, sem abreviação curta)
  if (!bibleBook && underscoresAsSpaces) {
    const words = normalizedStem.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const lastTwo = words.slice(-2).join(' ');
      const lastOne = words[words.length - 1];
      const hitTwo = matchBibleBookToken(lastTwo, { allowShortAbbr: false });
      const hitOne = !hitTwo ? matchBibleBookToken(lastOne, { allowShortAbbr: false }) : '';
      if (hitTwo) {
        bibleBook = hitTwo;
        basePrefix = cleanBasePrefix(words.slice(0, -2).join(' '));
      } else if (hitOne) {
        bibleBook = hitOne;
        basePrefix = cleanBasePrefix(words.slice(0, -1).join(' '));
      }
    }
  }

  if (bibleBook) {
    return {
      partKind: 'bible_book',
      partLabel: bibleBook,
      basePrefix,
      isExplicitAlpha: false,
      isFactoryVolName: false
    };
  }

  // 2. Checa faixa alfabética (dicionários / enciclopédias)
  let alphaHit = null;
  if (segments.length >= 2) {
    alphaHit = matchAlphaSliceToken(lastSeg, { allowBareSingle: !underscoresAsSpaces });
    if (alphaHit) {
      basePrefix = cleanBasePrefix(segments.slice(0, -1).join(' - '));
    }
  }
  if (!alphaHit) {
    alphaHit = matchAlphaSliceToken(normalizedStem, { allowBareSingle: true });
    if (alphaHit) {
      basePrefix = '';
    }
  }
  // Em nomes longos com sublinhado (`Dicionario_Biblico_A` ou `Enciclopedia_A-C`), captura sufixo explícito ou letra final preservando o prefixo completo
  if (!alphaHit && underscoresAsSpaces) {
    const tailExplicit = /^(.*?)[\s]+((?:letras?\s+)?[A-Z]\s*(?:[-–—]|a|ate|até|to)\s*[A-Z]|letras?\s+[A-Z])$/i.exec(normalizedStem);
    if (tailExplicit && tailExplicit[1] && tailExplicit[2]) {
      const parsedTail = matchAlphaSliceToken(tailExplicit[2], { allowBareSingle: false });
      if (parsedTail) {
        alphaHit = parsedTail;
        basePrefix = cleanBasePrefix(tailExplicit[1]);
      }
    } else {
      const tailSingle = /^(.*?)[\s]+([A-Z])$/i.exec(normalizedStem);
      if (tailSingle && tailSingle[1] && tailSingle[2]) {
        alphaHit = { label: `Letra ${tailSingle[2].toUpperCase()}`, isExplicit: false };
        basePrefix = cleanBasePrefix(tailSingle[1]);
      }
    }
  }

  if (alphaHit) {
    return {
      partKind: 'alpha_range',
      partLabel: alphaHit.label,
      basePrefix,
      isExplicitAlpha: Boolean(alphaHit.isExplicit),
      isFactoryVolName: false
    };
  }

  // 3. Checa capa / introdução / prefácio / índice
  if (FRONT_MATTER_RE.test(normalizedStem)) {
    const m = FRONT_MATTER_RE.exec(normalizedStem);
    const lbl = m && m[1] ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()) : 'Introdução';
    const pref = segments.length >= 2 ? cleanBasePrefix(segments.slice(0, -1).join(' - ')) : '';
    return {
      partKind: 'front_matter',
      partLabel: lbl,
      basePrefix: pref,
      isExplicitAlpha: false,
      isFactoryVolName: false
    };
  }

  // 4. Checa apêndice / mapas / concordância
  if (BACK_MATTER_RE.test(normalizedStem)) {
    const m = BACK_MATTER_RE.exec(normalizedStem);
    const lbl = m && m[1] ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()) : 'Apêndice';
    const pref = segments.length >= 2 ? cleanBasePrefix(segments.slice(0, -1).join(' - ')) : '';
    return {
      partKind: 'back_matter',
      partLabel: lbl,
      basePrefix: pref,
      isExplicitAlpha: false,
      isFactoryVolName: false
    };
  }

  // 5. Checa padrão explícito de volume/tomo editorial de fábrica (SEMPRE tratados como livros individuais)
  const isFactoryVolName = FACTORY_VOLUME_RE.test(normalizedStem);
  if (isFactoryVolName) {
    const volMatch = /^(.*?)(?:[\s._\-–—(]+(?:vol(?:ume|s?\.?)?|tomo|t\.|v\.|livro|book|caderno|fasc[ií]culo|s[eé]rie|cole[cç][aã]o)\s*(?:n[º°.]?\s*)?(0*[1-9]\d?|[ivx]{1,5})|[\s._\-–—(]+v0*([1-9]\d?))(?:\s*\)|\b.*)?$/i.exec(normalizedStem);
    const pref = volMatch && volMatch[1] ? cleanBasePrefix(volMatch[1]) : cleanBasePrefix(normalizedStem);
    const vNum = volMatch && (volMatch[2] || volMatch[3]) ? String(volMatch[2] || volMatch[3]).toUpperCase() : '';
    return {
      partKind: 'volume',
      partLabel: vNum ? `Vol. ${vNum}` : '',
      partOrder: 0,
      basePrefix: pref,
      isExplicitAlpha: false,
      isFactoryVolName: true
    };
  }

  // 6. Faixa de páginas (ex.: "Obra X - p. 1-150", "Obra X (págs 151-300)", "Obra X pp 1-200")
  const pageRangeMatch = /^(.*?)[\s._\-–—([]+(?:p[aá]gs?\.?|pp\.?|p\.)\s*0*(\d{1,4})\s*(?:[-–—]|a|at[eé]|to)\s*0*(\d{1,4})\s*[)\]]?$/i.exec(normalizedStem);
  if (pageRangeMatch && pageRangeMatch[1] && cleanBasePrefix(pageRangeMatch[1]).length >= 4) {
    const p1 = Number(pageRangeMatch[2]) || 0;
    const p2 = Number(pageRangeMatch[3]) || 0;
    if (p1 > 0 && p2 > p1) {
      return {
        partKind: 'part',
        partLabel: `Págs. ${p1}–${p2}`,
        partOrder: p1,
        basePrefix: cleanBasePrefix(pageRangeMatch[1]),
        isExplicitAlpha: false,
        isFactoryVolName: false
      };
    }
  }

  // 7. Parte numerada explícita (ex.: "Obra X - Parte 2", "Obra X Pt 1", "Obra X_P2", "Obra X (2)", "Obra X [1]", "Obra X 1 de 4")
  const partNumMatch = /^(.*?)(?:[\s._\-–—([]+(?:parte|part|pt\.?|split|div(?:is[aã]o)?|cap[ií]tulo|cap\.?|se[cç][aã]o)\s*0*(\d{1,3})(?:\s*(?:de|of|\/)\s*\d{1,3})?|[\s._\-–—]+p0*(\d{1,2})|[\s._\-–—]+0*(\d{1,2})\s*(?:de|of)\s*(\d{1,2})|\s*[([#]\s*0*(\d{1,3})\s*[)\]]|[\s\-–—]+0*(\d{1,2}))\s*[)\]]?$/i.exec(normalizedStem);
  if (partNumMatch && partNumMatch[1] && cleanBasePrefix(partNumMatch[1]).length >= 4) {
    const rawNum = partNumMatch[2] || partNumMatch[3] || partNumMatch[4] || partNumMatch[6] || partNumMatch[7] || '';
    const num = Number(rawNum) || 0;
    const totalOf = Number(partNumMatch[5]) || 0;
    // Evita confundir ano (ex.: 2019) ou código grande com parte artificial
    if (num >= 1 && num <= 99) {
      return {
        partKind: 'part',
        partLabel: totalOf > 1 ? `Parte ${num} de ${totalOf}` : `Parte ${num}`,
        partOrder: num,
        basePrefix: cleanBasePrefix(partNumMatch[1]),
        isExplicitAlpha: false,
        isFactoryVolName: false
      };
    }
  }

  return {
    partKind: 'unknown',
    partLabel: '',
    partOrder: 0,
    basePrefix: cleanBasePrefix(normalizedStem),
    isExplicitAlpha: false,
    isFactoryVolName: false
  };
}

/**
 * Recorta um bucket (EXCLUSIVAMENTE mesma pasta física) em subgrupos candidatos REAIS
 * antes de abrir qualquer PDF — evita inspecionar centenas de livros soltos e protege
 * imediatamente coleções divididas de fábrica em volumes/tomos.
 */
function buildCandidateSubgroupsFromBucket(bucket) {
  const annotated = bucket.books.map((book) => ({
    book,
    sig: parseFilePartSignature(book)
  }));

  const subgroups = [];
  const claimedIds = new Set();
  const folderHintText = `${bucket.categoryPath || ''} ${getFolderDisplayName(bucket.folderPath)}`;
  const folderHasDictHint = DICTIONARY_HINT_RE.test(folderHintText);

  const frontBackItems = annotated.filter(
    (x) => x.sig.partKind === 'front_matter' || x.sig.partKind === 'back_matter'
  );

  // 1. Subgrupos de livros bíblicos (agrupados pelo mesmo prefixo-base na mesma pasta)
  const bibleByPrefix = new Map();
  for (const x of annotated) {
    if (x.sig.partKind !== 'bible_book') continue;
    const pKey = normalizeAscii(x.sig.basePrefix);
    if (!bibleByPrefix.has(pKey)) bibleByPrefix.set(pKey, []);
    bibleByPrefix.get(pKey).push(x);
  }

  const validBibleSubgroups = [];
  for (const [pKey, items] of bibleByPrefix.entries()) {
    const distinctBooks = new Set(items.map((x) => x.sig.partLabel));
    if (distinctBooks.size < 2) continue;
    const members = items.slice();
    for (const m of members) claimedIds.add(m.book.id);
    validBibleSubgroups.push({
      folderPath: bucket.folderPath,
      categoryPath: bucket.categoryPath,
      kind: 'bible_book',
      prefixKey: pKey,
      members
    });
  }

  // Anexa capas/introduções/apêndices que pertencem ao mesmo prefixo bíblico
  for (const sg of validBibleSubgroups) {
    for (const fb of frontBackItems) {
      if (claimedIds.has(fb.book.id)) continue;
      const fbKey = normalizeAscii(fb.sig.basePrefix);
      if ((sg.prefixKey && fbKey === sg.prefixKey) || (!fbKey && validBibleSubgroups.length === 1)) {
        sg.members.push(fb);
        claimedIds.add(fb.book.id);
      }
    }
    subgroups.push(sg);
  }

  // 2. Subgrupos alfabéticos A–Z (dicionários / enciclopédias) — sempre agrupados por prefixo-base + letras distintas
  const alphaByPrefix = new Map();
  for (const x of annotated) {
    if (claimedIds.has(x.book.id) || x.sig.partKind !== 'alpha_range') continue;
    const pKey = normalizeAscii(x.sig.basePrefix);
    if (!alphaByPrefix.has(pKey)) alphaByPrefix.set(pKey, []);
    alphaByPrefix.get(pKey).push(x);
  }

  const validAlphaSubgroups = [];
  for (const [pKey, items] of alphaByPrefix.entries()) {
    const distinctLabels = new Set(items.map((x) => x.sig.partLabel));
    if (distinctLabels.size < 2) continue;

    const hasExplicit = items.some((x) => x.sig.isExplicitAlpha);
    const hasDictHint = folderHasDictHint || DICTIONARY_HINT_RE.test(pKey);
    const startsAB = distinctLabels.has('Letra A') && distinctLabels.has('Letra B');

    // Evita falsos positivos como `_E.pdf` ou `_P.pdf` em livros comuns
    const isValidAlpha =
      hasExplicit ||
      distinctLabels.size >= 3 ||
      (distinctLabels.size >= 2 && (hasDictHint || startsAB));

    if (!isValidAlpha) continue;

    const members = items.slice();
    for (const m of members) claimedIds.add(m.book.id);
    validAlphaSubgroups.push({
      folderPath: bucket.folderPath,
      categoryPath: bucket.categoryPath,
      kind: 'alpha_range',
      prefixKey: pKey,
      members
    });
  }

  for (const sg of validAlphaSubgroups) {
    for (const fb of frontBackItems) {
      if (claimedIds.has(fb.book.id)) continue;
      const fbKey = normalizeAscii(fb.sig.basePrefix);
      if ((sg.prefixKey && fbKey === sg.prefixKey) || (!fbKey && validAlphaSubgroups.length === 1 && !validBibleSubgroups.length)) {
        sg.members.push(fb);
        claimedIds.add(fb.book.id);
      }
    }
    subgroups.push(sg);
  }

  // 3. Subgrupos por prefixo compartilhado (PDFs fatiados artificialmente em Parte 1, Parte 2, Págs. 1-150...)
  //    IMPORTANTE: volumes/tomos de fábrica (Vol. 1, Tomo II, Livro 1...) são excluídos aqui
  //    para seguirem SEMPRE como livros individuais!
  const byPrefix = new Map();
  for (const x of annotated) {
    if (claimedIds.has(x.book.id)) continue;
    if (x.sig.isFactoryVolName || x.sig.partKind === 'volume') continue;
    const pKey = normalizeAscii(x.sig.basePrefix);
    if (pKey.length < 4) continue;
    if (!byPrefix.has(pKey)) byPrefix.set(pKey, []);
    byPrefix.get(pKey).push(x);
  }

  for (const [pKey, items] of byPrefix.entries()) {
    if (items.length < 2) continue;
    const hasArtificialPart = items.some(
      (x) => x.sig.partKind === 'part' || x.sig.partKind === 'front_matter' || x.sig.partKind === 'back_matter'
    );
    if (!hasArtificialPart) continue;

    // Se algum membro ficou sem rótulo (ex.: "Obra.pdf" junto com "Obra - Parte 2.pdf"), marca como Parte 1 / Principal
    for (const it of items) {
      if (it.sig.partKind === 'unknown' && !it.sig.partLabel) {
        it.sig = {
          ...it.sig,
          partKind: 'part',
          partLabel: 'Parte 1',
          partOrder: 1,
          isBaseUnsuffixed: true
        };
      }
    }

    for (const m of items) claimedIds.add(m.book.id);
    subgroups.push({
      folderPath: bucket.folderPath,
      categoryPath: bucket.categoryPath,
      kind: 'shared_prefix',
      prefixKey: pKey,
      members: items
    });
  }

  return subgroups;
}

/**
 * Inspeciona um PDF off-line (0 tokens IA) extraindo TEXTO REAL das páginas 1–4
 * (via PdfBox digital ultra-rápido, com fallback OCR local apenas se for escaneado),
 * e — como exceção — verifica também as últimas 2 páginas se não houver ficha no início.
 */
async function inspectPdfEditorialOffline(book) {
  const path = String((book && book.path) || '').trim();
  if (!path) return null;

  let textExcerpt = '';
  let tailExcerpt = '';
  let pageCount = Math.max(0, Number(book && book.totalPages) || 0);
  let metaTitle = '';
  let metaAuthor = '';
  let metaPublisher = '';
  let metaDate = '';
  let usedTailFallback = false;

  if (isPdfOfflineOcrAvailable()) {
    try {
      // 1) Leitura digital rápida (sem OCR, sem renderizar imagem) das páginas 1–4
      const headRes = await extractPdfTextPages(path, {
        startPage: 1,
        endPage: 4,
        useOcrFallback: false,
        ocrMaxWidth: 1024
      });
      if (headRes && Number(headRes.pageCount) > 0) {
        pageCount = Number(headRes.pageCount);
      }
      textExcerpt = String((headRes && headRes.text) || '').trim();

      // 2) Se PDF escaneado (sem texto digital nas 4 primeiras páginas), 1 tentativa rápida com OCR local nas págs. 1–3
      if (textExcerpt.replace(/\s+/g, '').length < 40) {
        const ocrRes = await extractPdfTextPages(path, {
          startPage: 1,
          endPage: 3,
          useOcrFallback: true,
          ocrMaxWidth: 1024
        });
        const ocrText = String((ocrRes && ocrRes.text) || '').trim();
        if (ocrText.length > textExcerpt.length) {
          textExcerpt = ocrText;
        }
        if (ocrRes && Number(ocrRes.pageCount) > 0) {
          pageCount = Number(ocrRes.pageCount);
        }
      }

      // 3) Exceção: se ainda não há pistas editoriais nas primeiras páginas e o PDF tem >= 8 páginas,
      //    checa as últimas 2 páginas (colofão / ficha catalográfica no final do livro)
      if (!EDITORIAL_TEXT_HINT_RE.test(textExcerpt) && pageCount >= 8) {
        try {
          const tailRes = await extractPdfTextPages(path, {
            startPage: Math.max(5, pageCount - 1),
            endPage: pageCount,
            useOcrFallback: false,
            ocrMaxWidth: 1024
          });
          const t = String((tailRes && tailRes.text) || '').trim();
          if (t && EDITORIAL_TEXT_HINT_RE.test(t)) {
            tailExcerpt = t;
            usedTailFallback = true;
          }
        } catch (err) { /* ignora falha no colofão */ }
      }
    } catch (err) {
      // Cai para fallback de metadados internos abaixo
    }
  }

  // Fallback para metadados internos do cabeçalho do PDF caso o texto ainda esteja muito curto
  if (textExcerpt.replace(/\s+/g, '').length < 40 && !tailExcerpt) {
    try {
      const legacy = await inspectLibraryBookForAi(path, 'pdf', { startPage: 1, endPage: 1 });
      if (legacy) {
        metaTitle = String(legacy.metaTitle || '').trim();
        metaAuthor = String(legacy.metaAuthor || '').trim();
        metaPublisher = String(legacy.metaPublisher || '').trim();
        metaDate = String(legacy.metaDate || '').trim();
        if (!pageCount && Number(legacy.pageCount) > 0) pageCount = Number(legacy.pageCount);
      }
    } catch (err) { /* noop */ }
  }

  return {
    textExcerpt: tailExcerpt ? `${textExcerpt}\n\n[FINAL DO LIVRO]\n${tailExcerpt}` : textExcerpt,
    usedTailFallback,
    pageCount,
    metaTitle,
    metaAuthor,
    metaPublisher,
    metaDate
  };
}

/**
 * Avalia off-line (texto real das páginas 1–4 + colofão final como exceção + metadados do PDF)
 * se o arquivo tem capa/informações editoriais próprias (ficha catalográfica, ISBN, copyright, editora/autor).
 */
function evaluateEditorialPresence(book, inspected) {
  const text = String((inspected && inspected.textExcerpt) || '');
  const metaAuthor = String((inspected && inspected.metaAuthor) || '').trim();
  const metaPublisher = String((inspected && inspected.metaPublisher) || '').trim();
  const metaDate = String((inspected && inspected.metaDate) || '').trim();
  const metaTitle = String((inspected && inspected.metaTitle) || '').trim();

  let score = 0;
  const signals = [];

  if (/\bISBN(?:[-–—:\s]*1[03])?[:\s]*[\dX\-–—]{9,}/i.test(text) || /\bISBN\b/i.test(text)) {
    score += 4;
    signals.push('ISBN');
  }
  if (/(?:dados\s+internacionais\s+de\s+cataloga|ficha\s+catalogr[aá]fica|cataloging[-\s]in[-\s]publication|\b(?:cdd|cdu)\s*[-:]?\s*\d{2,3})/i.test(text)) {
    score += 4;
    signals.push('Ficha catalográfica');
  }
  if (/(?:©|copyright|todos\s+os\s+direitos\s+reservados|direitos\s+autorais|all\s+rights\s+reserved)/i.test(text)) {
    score += 2;
    signals.push('Copyright');
  }
  if (/\b(?:editora|publicado\s+por|impresso\s+no\s+brasil|impresso\s+em|colof[aã]o|acabou[-\s]se\s+de\s+imprimir|edi[cç][aã]o\s+brasileira|tradu[cç][aã]o\s+de|publishing|press)\b/i.test(text)) {
    score += 2;
    signals.push('Editora/Edição');
  }
  if (/\b(?:sum[aá]rio|[ií]ndice\s+geral|pref[aá]cio|apresenta[cç][aã]o|dedicat[óo]ria)\b/i.test(text)) {
    score += 1;
    signals.push('Pré-texto/Sumário');
  }
  if (isRealAuthor(metaAuthor)) {
    score += 1;
    signals.push('Autor PDF');
  }
  if (isRealPublisher(metaPublisher)) {
    score += 1;
    signals.push('Editora PDF');
  }
  if (cleanYearValue(metaDate) > 0) {
    score += 1;
    signals.push('Data PDF');
  }

  let catalogScore = 0;
  if (isRealAuthor(book.author)) catalogScore += 3;
  if (isRealPublisher(book.publisher)) catalogScore += 2;
  if (Number(book.pubYear) > 0) catalogScore += 2;
  if (book.bookGenre) catalogScore += 1;
  if (book.subject) catalogScore += 1;
  if (book.metaSource === 'human') catalogScore += 3;

  const hasOwnEditorialInfo = score >= 4;
  const hasReadableText = text.replace(/\s+/g, '').length >= 40;

  return {
    editorialScore: score,
    catalogScore,
    hasOwnEditorialInfo,
    hasReadableText,
    usedTailFallback: Boolean(inspected && inspected.usedTailFallback),
    signals,
    internalMeta: {
      title: metaTitle,
      author: isRealAuthor(metaAuthor) ? metaAuthor : '',
      publisher: isRealPublisher(metaPublisher) ? metaPublisher : '',
      pubYear: cleanYearValue(metaDate)
    }
  };
}

/**
 * Remove o sufixo da própria parte do título-base da obra e acrescenta a parte correta
 * (ex.: "Bíblia de Estudo — Gênesis" + "Êxodo" -> "Bíblia de Estudo — Êxodo";
 *  "Teologia — Parte 1" + "Parte 2" -> "Teologia — Parte 2").
 */
export function buildSplitPartTitle(rawBaseTitle, partLabel, partKind = '') {
  let base = String(rawBaseTitle || '').replace(/\s+/g, ' ').trim();
  const label = String(partLabel || '').trim();
  if (!label) return base;

  base = base
    .replace(/\s*[-–—:|]\s*(?:capa|introdu[cç][aã]o|pref[aá]cio|apresenta[cç][aã]o|[ií]ndice|sum[aá]rio|(?:parte|part|pt\.?)\s*\d+(?:\s*(?:de|of|\/)\s*\d+)?|p[aá]gs?\.?\s*\d+\s*[-–—]\s*\d+|letras?\s+[a-z](?:\s*[-–—]\s*[a-z])?)$/i, '')
    .replace(/\s*[([#]\s*(?:parte\s*)?\d+\s*[)\]]$/i, '')
    .trim();

  const dashSplit = /^(.*?)\s*[-–—:|]\s*([^-–—:|]+)$/.exec(base);
  if (dashSplit && dashSplit[1] && dashSplit[2]) {
    if (matchBibleBookToken(dashSplit[2], { allowShortAbbr: true }) || matchAlphaSliceToken(dashSplit[2], { allowBareSingle: true })) {
      base = dashSplit[1].trim();
    }
  }

  if (!base) return label;

  const normBase = normalizeAscii(base);
  const normLabel = normalizeAscii(label);
  if (normBase.endsWith(normLabel)) {
    return base;
  }

  if (partKind === 'bible_book' || partKind === 'alpha_range' || partKind === 'front_matter' || partKind === 'back_matter' || partKind === 'part') {
    return `${base} — ${label}`;
  }
  return `${base} — ${label}`;
}

function chooseBaseTitleHint(masterBook, clusterKind, folderPath, partSignatures) {
  const mTitle = String((masterBook && masterBook.title) || '').trim();
  if (
    mTitle &&
    !matchBibleBookToken(mTitle, { allowShortAbbr: true }) &&
    !matchAlphaSliceToken(mTitle, { allowBareSingle: true }) &&
    !FRONT_MATTER_RE.test(mTitle)
  ) {
    const stripped = buildSplitPartTitle(mTitle, '___TMP___', clusterKind).replace(/\s*—\s*___TMP___$/, '').trim();
    if (stripped.length >= 4) return stripped;
  }

  const prefixes = partSignatures
    .map((ps) => ps.basePrefix)
    .filter((p) => p && p.length >= 4);
  if (prefixes.length >= 2) {
    const freq = new Map();
    for (const p of prefixes) {
      const k = p.toLowerCase();
      freq.set(k, { raw: p, count: (freq.get(k)?.count || 0) + 1 });
    }
    const best = Array.from(freq.values()).sort((a, b) => b.count - a.count)[0];
    if (best && best.count >= 2) return best.raw;
  }

  const cat = String((masterBook && masterBook.categoryPath) || '').trim();
  if (cat) {
    const segs = cat.split('/').map((s) => s.trim()).filter(Boolean);
    if (segs.length) return segs[segs.length - 1];
  }
  return getFolderDisplayName(folderPath) || mTitle || 'Obra Dividida';
}

function resolveRichMetadataFromBook(book, internalMeta = null) {
  const author = isRealAuthor(book.author)
    ? book.author
    : (internalMeta && isRealAuthor(internalMeta.author) ? internalMeta.author : '');
  const publisher = isRealPublisher(book.publisher)
    ? book.publisher
    : (internalMeta && isRealPublisher(internalMeta.publisher) ? internalMeta.publisher : '');
  const pubYear = Number(book.pubYear) > 0
    ? Number(book.pubYear)
    : (internalMeta && Number(internalMeta.pubYear) > 0 ? Number(internalMeta.pubYear) : 0);
  const bookGenre = String(book.bookGenre || '').trim();
  const subject = String(book.subject || '').trim();

  const hasEnough = Boolean(
    (author && (bookGenre || publisher || pubYear > 0)) ||
    (bookGenre && subject && (publisher || pubYear > 0)) ||
    (book.metaSource === 'human' && (author || bookGenre || publisher))
  );

  return {
    hasEnough,
    title: String(book.title || '').trim(),
    author,
    bookGenre,
    subject,
    publisher,
    pubYear
  };
}

/**
 * Propaga os metadados do livro-matriz para todas as partes dependentes de um cluster
 * de PDF dividido, acrescentando automaticamente o livro bíblico ou letra(s) no título.
 */
export async function propagateMasterMetadataToParts(masterBook, masterMeta = {}, {
  overwriteAiParts = true,
  overwriteHumanParts = false
} = {}) {
  if (!masterBook || !masterBook.id) return { propagated: 0, skipped: 0 };

  const info = getSplitInfoForBook(masterBook.id);
  if (!info || info.role !== 'master' || !info.clusterId) {
    return { propagated: 0, skipped: 0 };
  }

  const cluster = getSplitClusterById(info.clusterId);
  if (!cluster || !Array.isArray(cluster.parts) || !cluster.parts.length) {
    return { propagated: 0, skipped: 0 };
  }

  const baseTitle = String(masterMeta.title || masterBook.title || cluster.baseTitleHint || '').trim();
  const author = String(masterMeta.author || masterBook.author || '').trim();
  const bookGenre = String(masterMeta.bookGenre || masterBook.bookGenre || '').trim();
  const subject = String(masterMeta.subject || masterBook.subject || '').trim();
  const publisher = String(masterMeta.publisher || masterBook.publisher || '').trim();
  const pubYear = masterMeta.pubYear !== undefined ? Number(masterMeta.pubYear) : Number(masterBook.pubYear || 0);

  let propagated = 0;
  let skipped = 0;

  for (const part of cluster.parts) {
    if (!part || !part.bookId || part.bookId === masterBook.id) continue;
    if (part.metaSource === 'human' && !overwriteHumanParts) {
      skipped++;
      continue;
    }
    if (part.metaSource === 'ai' && !overwriteAiParts) {
      skipped++;
      continue;
    }

    const nextTitle = buildSplitPartTitle(baseTitle, part.partLabel, part.partKind);
    const partNote = `PDF dividido (off-line) • Herdado de "${masterBook.fileName || masterBook.title || 'matriz'}" • Parte: ${part.partLabel || part.fileName}`;

    try {
      await updateLibraryBookMeta(part.bookId, {
        title: nextTitle,
        author: isRealAuthor(author) ? author : (author || 'Anônimo'),
        bookGenre,
        subject,
        publisher: isRealPublisher(publisher) ? publisher : (publisher || 'Sem editora'),
        pubYear: pubYear > 0 ? pubYear : (pubYear === -1 ? -1 : 0),
        metaSource: 'ai',
        metaAiNote: partNote
      });
      propagated++;
    } catch (err) {
      skipped++;
      appLogger.warn('SPLIT_PDF', `Falha ao propagar metadados para parte #${part.bookId}`, err);
    }
  }

  return { propagated, skipped };
}

async function fetchAllLibraryPdfs({ personalFilter = '', searchQuery = '' } = {}) {
  const all = [];
  let offset = 0;
  let guard = 0;

  while (guard++ < MAX_FETCH_BATCHES) {
    const res = await queryLibraryBooks({
      tab: 'all',
      categoryPath: String(personalFilter || '').trim(),
      includeSubgroups: true,
      format: 'pdf',
      query: String(searchQuery || '').trim(),
      sortBy: 'title',
      metaStatus: 'all',
      limit: FETCH_PAGE_SIZE,
      offset
    });
    const items = Array.isArray(res && res.items) ? res.items : [];
    if (!items.length) break;
    for (const it of items) all.push(it);
    offset += items.length;
    const total = Number(res && res.total) || 0;
    if (total > 0 && all.length >= total) break;
  }
  return all;
}

/**
 * Analisa off-line um único subgrupo candidato (todos na mesma pasta física) e decide:
 * - Se são volumes/tomos de fábrica (individuais -> skippedFactory: true)
 * - Ou se é uma obra dividida artificialmente (identifica a matriz com capa/ficha + partes filhas).
 */
async function analyzeSubgroupOffline(sg, {
  signal = null,
  waitIfPaused = null,
  onInspectBook = null
} = {}) {
  const inspectedItems = [];
  for (let fIdx = 0; fIdx < sg.members.length; fIdx++) {
    if (typeof waitIfPaused === 'function') await waitIfPaused();
    if (signal && signal.aborted) {
      const abortErr = new Error('Pré-análise interrompida.');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }

    const { book, sig } = sg.members[fIdx];
    if (typeof onInspectBook === 'function') {
      onInspectBook(book, fIdx, sg.members.length);
    }

    let inspected = null;
    try {
      inspected = await inspectPdfEditorialOffline(book);
    } catch (err) {
      inspected = null;
    }

    const evalInfo = evaluateEditorialPresence(book, inspected);
    inspectedItems.push({ book, sig, evalInfo });
  }

  if (inspectedItems.length < 2) {
    return { status: 'ignored', reason: 'menos de 2 arquivos' };
  }

  const withOwnInfo = inspectedItems.filter((x) => x.evalInfo.hasOwnEditorialInfo);
  const withoutOwnInfo = inspectedItems.filter((x) => !x.evalInfo.hasOwnEditorialInfo);
  const factoryVolNamedCount = inspectedItems.filter((x) => x.sig.isFactoryVolName).length;
  const readableCount = inspectedItems.filter((x) => x.evalInfo.hasReadableText).length;

  // PROTEÇÃO RIGOROSA CONTRA VOLUMES / TOMOS DE FÁBRICA:
  // 1) Se >= 2 arquivos têm ficha catalográfica / informações editoriais próprias (>= 40% do conjunto)
  // 2) Ou se foram nomeados como volumes/tomos editoriais de fábrica
  const hasMultipleOwnEditorial = withOwnInfo.length >= 2 && (withOwnInfo.length / inspectedItems.length) >= 0.4;
  const isFactoryNamed = factoryVolNamedCount >= 2;

  if (hasMultipleOwnEditorial || isFactoryNamed) {
    const reason = hasMultipleOwnEditorial
      ? `volumes de fábrica com ficha própria (${withOwnInfo.length}/${inspectedItems.length})`
      : `coleção editorial em volumes/tomos (${factoryVolNamedCount}/${inspectedItems.length})`;
    return { status: 'factory_skip', reason };
  }

  // Para prefixo compartilhado (ex.: "Obra - Parte 1", "Obra - Parte 2"):
  // - Se houver texto legível e NENHUM arquivo tiver ficha/sinais editoriais, mas forem partes explícitas
  //   (Parte 1, Parte 2...), ainda permite agrupar escolhendo Parte 1 como matriz (pois a capa pode ser imagem!).
  // - Mas se todos os arquivos tiverem ficha própria (withoutOwnInfo === 0), ignora (são livros individuais).
  if (sg.kind === 'shared_prefix') {
    if (withoutOwnInfo.length === 0) {
      return { status: 'factory_skip', reason: 'todos possuem informações editoriais próprias' };
    }
    const explicitPartsCount = inspectedItems.filter(
      (x) => x.sig.partKind === 'part' || x.sig.partKind === 'front_matter'
    ).length;
    if (withOwnInfo.length === 0 && explicitPartsCount < 2 && readableCount > 0) {
      return { status: 'ignored', reason: 'sem confirmação de divisão artificial' };
    }
  }

  // Escolhe o arquivo-matriz (quem tem a capa e as primeiras páginas com informações editoriais)
  const rankedMaster = inspectedItems.slice().sort((a, b) => {
    const scoreOf = (item) => (
      (item.evalInfo.hasOwnEditorialInfo ? 45 : 0) +
      (item.evalInfo.editorialScore * 4) +
      (item.evalInfo.catalogScore * 3) +
      (item.sig.partKind === 'front_matter' ? 22 : 0) +
      (item.sig.isBaseUnsuffixed ? 16 : 0) +
      (item.sig.partOrder === 1 ? 14 : 0) +
      (item.sig.partLabel === 'Gênesis' ? 10 : 0) +
      (item.sig.partLabel.startsWith('Letra A') || item.sig.partLabel.startsWith('Letras A') ? 10 : 0) -
      (item.sig.partKind === 'back_matter' ? 20 : 0)
    );
    const diff = scoreOf(b) - scoreOf(a);
    if (diff !== 0) return diff;
    if (a.sig.partOrder > 0 && b.sig.partOrder > 0 && a.sig.partOrder !== b.sig.partOrder) {
      return a.sig.partOrder - b.sig.partOrder;
    }
    return String(a.book.fileName || '').localeCompare(String(b.book.fileName || ''), 'pt-BR');
  });

  const masterItem = rankedMaster[0];
  const dependentItems = rankedMaster.slice(1);
  const baseTitleHint = chooseBaseTitleHint(
    masterItem.book,
    sg.kind,
    sg.folderPath,
    inspectedItems.map((x) => x.sig)
  );

  return {
    status: 'cluster',
    masterItem,
    dependentItems,
    baseTitleHint
  };
}

function buildFolderSignature(books) {
  const count = books.length;
  let maxId = 0;
  for (const b of books) {
    const id = Number(b && b.id) || 0;
    if (id > maxId) maxId = id;
  }
  return `${count}:${maxId}`;
}

/**
 * Executa a pré-análise off-line automaticamente (0 tokens IA) APENAS nas pastas físicas
 * que contêm os livros prestes a serem catalogados e ainda não foram verificadas (ou mudaram).
 * Garante que a IA nunca leia partes artificiais sem capa mesmo se o usuário não rodar o Passo 1 manual.
 */
export async function ensureSplitPdfMapForBooks(candidateBooks = [], {
  signal = null,
  waitIfPaused = null,
  overwriteAiParts = false,
  onStatus = null
} = {}) {
  const pdfBooks = (Array.isArray(candidateBooks) ? candidateBooks : []).filter(
    (b) => b && b.path && String(b.format || '').toLowerCase() === 'pdf'
  );
  if (!pdfBooks.length) return { checkedFolders: 0, clustersFound: 0, propagated: 0 };

  const uniqueFolders = new Map();
  for (const b of pdfBooks) {
    const fp = getParentFolderPath(b.path);
    if (!fp) continue;
    const key = fp.toLowerCase();
    if (!uniqueFolders.has(key)) uniqueFolders.set(key, fp);
  }
  if (!uniqueFolders.size) return { checkedFolders: 0, clustersFound: 0, propagated: 0 };

  await ensureSplitSnapshotHydrated();
  const snap = loadStoredSnapshot();
  const analyzedFolders = { ...(snap.analyzedFolders || {}) };
  const clustersList = (snap.clusters || []).slice();
  const byBookId = { ...(snap.byBookId || {}) };

  let checkedFolders = 0;
  let newClusters = 0;
  let propagatedTotal = 0;
  let factorySkipped = Number(snap.factoryMultiVolSkipped) || 0;

  for (const [folderKey, folderPath] of uniqueFolders.entries()) {
    if (typeof waitIfPaused === 'function') await waitIfPaused();
    if (signal && signal.aborted) break;

    let folderPdfs = [];
    try {
      const res = await queryLibraryBooks({
        tab: 'all',
        folderPath,
        includeSubgroups: false,
        format: 'pdf',
        metaStatus: 'all',
        limit: 400,
        offset: 0
      });
      folderPdfs = (Array.isArray(res && res.items) ? res.items : []).filter(
        (it) => it && it.path && getParentFolderPath(it.path).toLowerCase() === folderKey
      );
    } catch (err) {
      continue;
    }

    const sigStr = buildFolderSignature(folderPdfs);
    if (analyzedFolders[folderKey] === sigStr) {
      continue;
    }

    checkedFolders++;
    if (folderPdfs.length < 2) {
      analyzedFolders[folderKey] = sigStr;
      continue;
    }

    const primaryCat = String((folderPdfs[0] && folderPdfs[0].categoryPath) || '').trim();
    const subgroups = buildCandidateSubgroupsFromBucket({
      folderPath,
      categoryPath: primaryCat,
      books: folderPdfs
    });

    // Remove clusters antigos desta pasta antes de gravar os atualizados
    for (let i = clustersList.length - 1; i >= 0; i--) {
      const cl = clustersList[i];
      if (String((cl && cl.folderPath) || '').toLowerCase() === folderKey) {
        if (Array.isArray(cl.parts)) {
          for (const p of cl.parts) delete byBookId[String(p.bookId)];
        }
        delete byBookId[String(cl.masterBookId)];
        clustersList.splice(i, 1);
      }
    }

    for (let sIdx = 0; sIdx < subgroups.length; sIdx++) {
      const sg = subgroups[sIdx];
      if (typeof onStatus === 'function') {
        onStatus(`Verificando partes divididas em "${getFolderDisplayName(folderPath)}" (${sIdx + 1}/${subgroups.length})...`);
      }

      const res = await analyzeSubgroupOffline(sg, { signal, waitIfPaused });
      if (res.status === 'factory_skip') {
        factorySkipped++;
        continue;
      }
      if (res.status !== 'cluster') continue;

      const { masterItem, dependentItems, baseTitleHint } = res;
      const clusterId = `split_${Date.now().toString(36)}_${checkedFolders}_${sIdx}`;
      const clusterRecord = {
        id: clusterId,
        kind: sg.kind,
        folderPath: sg.folderPath,
        categoryPath: String(masterItem.book.categoryPath || sg.categoryPath || '').trim(),
        baseTitleHint,
        masterBookId: masterItem.book.id,
        masterPath: masterItem.book.path,
        masterFileName: masterItem.book.fileName || masterItem.book.title || '',
        masterPartLabel: masterItem.sig.partLabel || '',
        masterHasEditorialInfo: masterItem.evalInfo.hasOwnEditorialInfo,
        partsCount: dependentItems.length,
        analyzedAt: Date.now(),
        parts: dependentItems.map((dep) => ({
          bookId: dep.book.id,
          path: dep.book.path,
          fileName: dep.book.fileName || dep.book.title || '',
          partKind: dep.sig.partKind,
          partLabel: dep.sig.partLabel || stripPdfExt(dep.book.fileName || dep.book.title || ''),
          metaSource: dep.book.metaSource || ''
        }))
      };

      clustersList.push(clusterRecord);
      newClusters++;

      byBookId[String(masterItem.book.id)] = {
        clusterId,
        role: 'master',
        kind: sg.kind,
        masterBookId: masterItem.book.id,
        masterPath: masterItem.book.path,
        partKind: masterItem.sig.partKind,
        partLabel: masterItem.sig.partLabel || '',
        baseTitleHint,
        folderPath: sg.folderPath,
        categoryPath: clusterRecord.categoryPath,
        partsCount: dependentItems.length
      };

      for (const dep of clusterRecord.parts) {
        byBookId[String(dep.bookId)] = {
          clusterId,
          role: 'part',
          kind: sg.kind,
          masterBookId: masterItem.book.id,
          masterPath: masterItem.book.path,
          partKind: dep.partKind,
          partLabel: dep.partLabel,
          baseTitleHint,
          folderPath: sg.folderPath,
          categoryPath: clusterRecord.categoryPath
        };
      }

      // Se a matriz já tem metadados confiáveis, já propaga off-line agora mesmo (0 tokens)
      const masterMeta = resolveRichMetadataFromBook(masterItem.book, masterItem.evalInfo.internalMeta);
      if (masterMeta.hasEnough) {
        // Salva snapshot antes de propagar para que propagateMasterMetadataToParts encontre o cluster
        saveStoredSnapshot({
          ...snap,
          version: 3,
          lastRunAt: Date.now(),
          clustersFound: clustersList.length,
          partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
          factoryMultiVolSkipped: factorySkipped,
          analyzedFolders,
          clusters: clustersList,
          byBookId
        });
        const propRes = await propagateMasterMetadataToParts(masterItem.book, masterMeta, {
          overwriteAiParts,
          overwriteHumanParts: false
        });
        propagatedTotal += Number(propRes && propRes.propagated) || 0;
      }
    }

    analyzedFolders[folderKey] = sigStr;
  }

  if (checkedFolders > 0) {
    saveStoredSnapshot({
      ...snap,
      version: 3,
      lastRunAt: Date.now(),
      clustersFound: clustersList.length,
      partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
      partsPropagatedOffline: (Number(snap.partsPropagatedOffline) || 0) + propagatedTotal,
      factoryMultiVolSkipped: factorySkipped,
      analyzedFolders,
      clusters: clustersList,
      byBookId
    });
  }

  return { checkedFolders, clustersFound: newClusters, propagated: propagatedTotal };
}

/**
 * Executa a pré-análise off-line (0 tokens IA) em todos os PDFs da Biblioteca,
 * agrupando EXCLUSIVAMENTE pela mesma pasta física e inspecionando apenas candidatos reais.
 */
export async function startOfflineSplitPdfPreAnalysis({
  personalFilter = '',
  searchQuery = '',
  overwriteAiParts = true,
  onFinished = null
} = {}) {
  if (jobState.running) return false;

  const allPdfs = await fetchAllLibraryPdfs({ personalFilter, searchQuery });
  if (!allPdfs.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF encontrado neste filtro para pré-análise.');
    return false;
  }

  // 1. Agrupa EXCLUSIVAMENTE pela mesma pasta física (regra: livros divididos artificialmente estão sempre na mesma pasta)
  const bucketsMap = new Map();
  for (const book of allPdfs) {
    if (!book || !book.path) continue;
    const folderPath = getParentFolderPath(book.path);
    if (!folderPath) continue;
    const key = folderPath.toLowerCase();
    if (!bucketsMap.has(key)) {
      bucketsMap.set(key, {
        folderPath,
        categoryPath: String(book.categoryPath || '').trim(),
        books: []
      });
    }
    bucketsMap.get(key).books.push(book);
  }

  // 2. Recorta APENAS os subgrupos candidatos reais antes de abrir qualquer arquivo
  const candidateSubgroups = [];
  const analyzedFolders = {};
  for (const [folderKey, bucket] of bucketsMap.entries()) {
    analyzedFolders[folderKey] = buildFolderSignature(bucket.books);
    if (bucket.books.length < 2) continue;
    const found = buildCandidateSubgroupsFromBucket(bucket);
    for (const sg of found) {
      candidateSubgroups.push(sg);
    }
  }

  if (!candidateSubgroups.length) {
    const emptySnap = {
      ...createEmptySnapshot(),
      lastRunAt: Date.now(),
      totalPdfsScanned: allPdfs.length,
      totalCandidatesInspected: 0,
      analyzedFolders
    };
    saveStoredSnapshot(emptySnap);
    eventBus.emit(EVENTS.TOAST, `Pré-análise concluída (${allPdfs.length} PDFs verificados): nenhum conjunto de PDF dividido em partes foi detectado.`);
    if (typeof onFinished === 'function') onFinished(emptySnap);
    return true;
  }

  const totalFilesToInspect = candidateSubgroups.reduce((acc, sg) => acc + sg.members.length, 0);

  jobState.running = true;
  jobState.paused = false;
  jobState.done = 0;
  jobState.target = totalFilesToInspect;
  jobState.totalPdfsInScope = allPdfs.length;
  jobState.bucketsAnalyzed = 0;
  jobState.clustersFound = 0;
  jobState.partsLinked = 0;
  jobState.partsPropagatedOffline = 0;
  jobState.factoryMultiVolSkipped = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = `Verificando ${candidateSubgroups.length} ${Number(candidateSubgroups.length)===1?'conjunto':'conjuntos'} candidato(s) (${totalFilesToInspect} de ${allPdfs.length} PDFs • 0 tokens)...`;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'Pré-análise Off-line (PDFs Divididos)',
    kind: 'library_split_pdf_offline',
    instance: 'free',
    total: totalFilesToInspect,
    detail: `Inspecionando ${totalFilesToInspect} ${Number(totalFilesToInspect)===1?'PDF':'PDFs'} candidatos de ${allPdfs.length} (0 tokens IA)...`,
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Pré-análise off-line pausada.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando pré-análise off-line...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Pré-análise parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });

  if (bgTask.blocked) {
    jobState.running = false;
    jobState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}").`;
    notifyJobListeners();
    return false;
  }
  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    await ensureSplitSnapshotHydrated();
    const prevSnap = loadStoredSnapshot();
    const isFilteredRun = Boolean(String(personalFilter || '').trim() || String(searchQuery || '').trim());
    const clustersList = isFilteredRun ? (prevSnap.clusters || []).slice() : [];
    const byBookId = isFilteredRun ? { ...(prevSnap.byBookId || {}) } : {};
    const mergedFolders = isFilteredRun
      ? { ...(prevSnap.analyzedFolders || {}), ...analyzedFolders }
      : { ...analyzedFolders };

    if (isFilteredRun) {
      const targetFolders = new Set(candidateSubgroups.map((sg) => String(sg.folderPath || '').toLowerCase()));
      for (let i = clustersList.length - 1; i >= 0; i--) {
        const cl = clustersList[i];
        const fk = String(cl.folderPath || '').toLowerCase();
        if (targetFolders.has(fk)) {
          if (Array.isArray(cl.parts)) {
            for (const p of cl.parts) delete byBookId[String(p.bookId)];
          }
          delete byBookId[String(cl.masterBookId)];
          clustersList.splice(i, 1);
        }
      }
    }

    try {
      for (let sIdx = 0; sIdx < candidateSubgroups.length; sIdx++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const sg = candidateSubgroups[sIdx];
        const sgLabel = sg.prefixKey
          ? (sg.members[0]?.sig?.basePrefix || sg.categoryPath || getFolderDisplayName(sg.folderPath))
          : (sg.categoryPath || getFolderDisplayName(sg.folderPath) || `Conjunto ${sIdx + 1}`);

        const result = await analyzeSubgroupOffline(sg, {
          signal: bgTask.signal,
          waitIfPaused: () => bgTask.waitIfPaused(),
          onInspectBook: (book, fIdx, totalInGroup) => {
            jobState.currentTitle = book.title || book.fileName || '';
            jobState.statusMsg = `Conjunto ${sIdx + 1}/${candidateSubgroups.length}: "${sgLabel}" (${fIdx + 1}/${totalInGroup})...`;
            bgTask.update({
              done: jobState.done,
              total: totalFilesToInspect,
              currentItem: jobState.currentTitle,
              detail: jobState.statusMsg
            });
            notifyJobListeners();
            jobState.done++;
          }
        });

        if (bgTask.isStopped()) break;
        jobState.bucketsAnalyzed++;

        if (result.status === 'factory_skip') {
          jobState.factoryMultiVolSkipped++;
          pushJobLog({
            ok: true,
            title: sgLabel,
            detail: `Individuais (${result.reason}) — IA lerá cada volume`
          });
          notifyJobListeners();
          continue;
        }

        if (result.status !== 'cluster') continue;

        const { masterItem, dependentItems, baseTitleHint } = result;
        const clusterId = `split_${Date.now().toString(36)}_${sIdx}`;

        const clusterRecord = {
          id: clusterId,
          kind: sg.kind,
          folderPath: sg.folderPath,
          categoryPath: String(masterItem.book.categoryPath || sg.categoryPath || '').trim(),
          baseTitleHint,
          masterBookId: masterItem.book.id,
          masterPath: masterItem.book.path,
          masterFileName: masterItem.book.fileName || masterItem.book.title || '',
          masterPartLabel: masterItem.sig.partLabel || '',
          masterHasEditorialInfo: masterItem.evalInfo.hasOwnEditorialInfo,
          partsCount: dependentItems.length,
          analyzedAt: Date.now(),
          parts: dependentItems.map((dep) => ({
            bookId: dep.book.id,
            path: dep.book.path,
            fileName: dep.book.fileName || dep.book.title || '',
            partKind: dep.sig.partKind,
            partLabel: dep.sig.partLabel || stripPdfExt(dep.book.fileName || dep.book.title || ''),
            metaSource: dep.book.metaSource || ''
          }))
        };

        clustersList.push(clusterRecord);

        byBookId[String(masterItem.book.id)] = {
          clusterId,
          role: 'master',
          kind: sg.kind,
          masterBookId: masterItem.book.id,
          masterPath: masterItem.book.path,
          partKind: masterItem.sig.partKind,
          partLabel: masterItem.sig.partLabel || '',
          baseTitleHint,
          folderPath: sg.folderPath,
          categoryPath: clusterRecord.categoryPath,
          partsCount: dependentItems.length
        };

        for (const dep of clusterRecord.parts) {
          byBookId[String(dep.bookId)] = {
            clusterId,
            role: 'part',
            kind: sg.kind,
            masterBookId: masterItem.book.id,
            masterPath: masterItem.book.path,
            partKind: dep.partKind,
            partLabel: dep.partLabel,
            baseTitleHint,
            folderPath: sg.folderPath,
            categoryPath: clusterRecord.categoryPath
          };
        }

        const partialSnap = {
          version: 3,
          lastRunAt: Date.now(),
          totalPdfsScanned: allPdfs.length,
          totalCandidatesInspected: jobState.done,
          clustersFound: clustersList.length,
          partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
          partsPropagatedOffline: jobState.partsPropagatedOffline,
          factoryMultiVolSkipped: jobState.factoryMultiVolSkipped,
          analyzedFolders: mergedFolders,
          clusters: clustersList,
          byBookId
        };
        saveStoredSnapshot(partialSnap);

        const masterMeta = resolveRichMetadataFromBook(masterItem.book, masterItem.evalInfo.internalMeta);
        let propagatedNow = 0;
        if (masterMeta.hasEnough) {
          const propRes = await propagateMasterMetadataToParts(masterItem.book, masterMeta, {
            overwriteAiParts,
            overwriteHumanParts: false
          });
          propagatedNow = propRes.propagated || 0;
          jobState.partsPropagatedOffline += propagatedNow;
        }

        jobState.clustersFound++;
        jobState.partsLinked += dependentItems.length;

        const kindText = sg.kind === 'bible_book'
          ? 'Livros bíblicos'
          : (sg.kind === 'alpha_range' ? 'Dicionário/Enciclopédia (A–Z)' : 'PDF fatiado');
        pushJobLog({
          ok: true,
          title: `${baseTitleHint} (${kindText})`,
          detail: propagatedNow > 0
            ? `Matriz: ${masterItem.book.fileName} → ${propagatedNow}/${dependentItems.length} partes preenchidas off-line`
            : `Matriz: ${masterItem.book.fileName} + ${dependentItems.length} partes mapeadas (aguardando IA na matriz)`
        });
        notifyJobListeners();
      }

      const finalSnap = {
        version: 3,
        lastRunAt: Date.now(),
        totalPdfsScanned: allPdfs.length,
        totalCandidatesInspected: jobState.done,
        clustersFound: clustersList.length,
        partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
        partsPropagatedOffline: jobState.partsPropagatedOffline,
        factoryMultiVolSkipped: jobState.factoryMultiVolSkipped,
        analyzedFolders: mergedFolders,
        clusters: clustersList,
        byBookId
      };
      saveStoredSnapshot(finalSnap);

      if (!bgTask.isStopped()) {
        const msg = `Pré-análise concluída (${allPdfs.length} PDFs, ${jobState.done} candidatos inspecionados): ${jobState.clustersFound} ${Number(jobState.clustersFound)===1?'obra':'obras'} dividida(s), ${jobState.partsLinked} partes, ${jobState.partsPropagatedOffline} preenchidas off-line, ${jobState.factoryMultiVolSkipped} coleções de fábrica preservadas.`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
        if (typeof onFinished === 'function') onFinished(finalSnap);
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Pré-análise parada em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = (err && err.message) || 'Erro na pré-análise off-line de PDFs divididos.';
      appLogger.warn('SPLIT_PDF', msg, err);
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}

// FIM library-split-pdf-offline.js
