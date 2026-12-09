/**
 * Motor Off-line (0 tokens IA) de Pré-análise de PDFs Divididos em Partes (v1.1).
 * Executa ANTES dos Metadados IA:
 * 1. Agrupa todos os PDFs por (mesma pasta física + mesmo grupo/subgrupo Pessoal) e
 *    recorta apenas os subgrupos candidatos reais ANTES de abrir qualquer PDF.
 * 2. Identifica conjuntos divididos manualmente (ex.: Bíblia dividida nos livros bíblicos,
 *    dicionários/enciclopédias divididos por letras A, B, A–C..., ou obras fatiadas),
 *    onde apenas 1 arquivo-matriz carrega as informações editoriais e os demais são partes sem ficha.
 * 3. Elimina falsos positivos de letras soltas no fim de nomes com sublinhado (ex.: `_E.pdf`)
 *    e protege coleções divididas de fábrica em volumes com ficha própria (seguem fluxo normal).
 * 4. Propaga os metadados do arquivo-matriz para as demais partes acrescentando ao título
 *    o livro bíblico ou a(s) letra(s) correspondente(s), sem jamais alterar a classificação Pessoal.
 */

import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from './ai-background-controller.js';
import {
  queryLibraryBooks,
  inspectLibraryBookForAi,
  updateLibraryBookMeta
} from '../formats/library-service.js';

const STORAGE_KEY = 'estudo_biblico_split_pdf_map_v1';
const FETCH_PAGE_SIZE = 200;
const MAX_FETCH_BATCHES = 1000;

const PLACEHOLDER_AUTHOR_RE = /^(?:an[oô]nimo|anonymous|desconhecido|unknown|sem\s+autor|n[aã]o\s+informado|n\/a|none|null|-|—)$/i;
const PLACEHOLDER_PUBLISHER_RE = /^(?:sem\s+editora|desconhecida?|unknown|n[aã]o\s+informada?|n\/a|none|null|-|—)$/i;

const FRONT_MATTER_RE = /(?:^|[\s._\-–—/()[\]])(capa|cover|introdu[cç][aã]o|introduction|pref[aá]cio|preface|apresenta[cç][aã]o|[ií]ndice|sum[aá]rio|contents?|ficha\s+catalogr[aá]fica|informa[cç][oõ]es|preliminares|folha\s+de\s+rosto|pr[oó]logo)(?:$|[\s._\-–—/()[\]0-9])/i;
const BACK_MATTER_RE = /(?:^|[\s._\-–—/()[\]])(ap[eê]ndice|appendix|anexo|concord[aâ]ncia|mapas?|maps?|gloss[aá]rio|bibliografia|posf[aá]cio|notas\s+finais)(?:$|[\s._\-–—/()[\]0-9])/i;
const FACTORY_VOLUME_RE = /(?:^|[\s._\-–—/()[\]])(?:vol(?:ume|\.)?|tomo|v\.)\s*(?:0*[1-9]\d?|[ivx]{1,4})\b/i;
const DICTIONARY_HINT_RE = /\b(?:dicion[aá]rio|dictionary|enciclop[eé]dia|encyclopedia|l[eé]xico|lexicon|gloss[aá]rio|glossary|vocabul[aá]rio|concord[aâ]ncia|champlin|wycliffe|vine|strong)\b/i;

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
const jobListeners = new Set();

function createEmptySnapshot() {
  return {
    version: 2,
    lastRunAt: 0,
    totalPdfsScanned: 0,
    totalCandidatesInspected: 0,
    clustersFound: 0,
    partsLinked: 0,
    partsPropagatedOffline: 0,
    factoryMultiVolSkipped: 0,
    clusters: [],
    byBookId: {}
  };
}

function loadStoredSnapshot() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptySnapshot();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createEmptySnapshot();
    return {
      ...createEmptySnapshot(),
      ...parsed,
      clusters: Array.isArray(parsed.clusters) ? parsed.clusters : [],
      byBookId: parsed.byBookId && typeof parsed.byBookId === 'object' ? parsed.byBookId : {}
    };
  } catch (err) {
    return createEmptySnapshot();
  }
}

function saveStoredSnapshot(snap) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
  } catch (err) {
    appLogger.warn('SPLIT_PDF', 'Falha ao salvar mapa de PDFs divididos no localStorage', err);
  }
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
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (err) { /* noop */ }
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

  // 5. Checa padrão explícito de volume editorial (ex.: Vol. 1, Tomo 2)
  const isFactoryVolName = FACTORY_VOLUME_RE.test(normalizedStem);
  if (isFactoryVolName) {
    const volMatch = /^(.*?)(?:[\s._\-–—(]+(?:vol(?:ume|\.)?|tomo|v\.)\s*(0*[1-9]\d?|[ivx]{1,4}))(?:\s*\)|\b.*)?$/i.exec(normalizedStem);
    const pref = volMatch && volMatch[1] ? cleanBasePrefix(volMatch[1]) : cleanBasePrefix(normalizedStem);
    const vNum = volMatch && volMatch[2] ? volMatch[2].toUpperCase() : '';
    return {
      partKind: 'volume',
      partLabel: vNum ? `Vol. ${vNum}` : '',
      basePrefix: pref,
      isExplicitAlpha: false,
      isFactoryVolName: true
    };
  }

  // 6. Parte numerada explícita (ex.: "Obra X - Parte 2", "Obra X (3)")
  const partNumMatch = /^(.*?)(?:[\s._\-–—(]+(?:parte|part|pt\.?|cap[ií]tulo|cap\.?|se[cç][aã]o)\s*0*(\d+)|[\s\-–—]+0*(\d{1,3}))\s*\)?$/i.exec(normalizedStem);
  if (partNumMatch && partNumMatch[1] && cleanBasePrefix(partNumMatch[1]).length >= 5) {
    const num = partNumMatch[2] || partNumMatch[3] || '';
    return {
      partKind: 'part',
      partLabel: num ? `Parte ${num}` : '',
      basePrefix: cleanBasePrefix(partNumMatch[1]),
      isExplicitAlpha: false,
      isFactoryVolName: false
    };
  }

  return {
    partKind: 'unknown',
    partLabel: '',
    basePrefix: cleanBasePrefix(normalizedStem),
    isExplicitAlpha: false,
    isFactoryVolName: false
  };
}

/**
 * Recorta um bucket (mesma pasta + mesmo grupo Pessoal) em subgrupos candidatos REAIS
 * antes de abrir qualquer PDF — evita inspecionar centenas de livros soltos em pastas grandes.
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

  // 1. Subgrupos de livros bíblicos (agrupados pelo mesmo prefixo-base)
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

  // 3. Subgrupos por prefixo compartilhado (PDFs fatiados em Parte 1, Parte 2... ou Vol. 1, Vol. 2...)
  const byPrefix = new Map();
  for (const x of annotated) {
    if (claimedIds.has(x.book.id)) continue;
    const pKey = normalizeAscii(x.sig.basePrefix);
    if (pKey.length < 5) continue;
    if (!byPrefix.has(pKey)) byPrefix.set(pKey, []);
    byPrefix.get(pKey).push(x);
  }

  for (const [pKey, items] of byPrefix.entries()) {
    if (items.length < 2) continue;
    const hasPartOrVol = items.some(
      (x) => x.sig.partKind === 'part' || x.sig.partKind === 'volume' || x.sig.partKind === 'front_matter' || x.sig.partKind === 'back_matter'
    );
    if (!hasPartOrVol) continue;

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
 * Avalia off-line (páginas 1–2 + metadados internos do PDF) se o arquivo tem
 * informações editoriais próprias (ficha catalográfica, ISBN, copyright, editora/autor).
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
  if (/\b(?:editora|publicado\s+por|impresso\s+no\s+brasil|edi[cç][aã]o\s+brasileira|tradu[cç][aã]o\s+de|publishing|press)\b/i.test(text)) {
    score += 2;
    signals.push('Editora/Edição');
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
 * (ex.: "Bíblia de Estudo — Gênesis" + "Êxodo" -> "Bíblia de Estudo — Êxodo").
 */
export function buildSplitPartTitle(rawBaseTitle, partLabel, partKind = '') {
  let base = String(rawBaseTitle || '').replace(/\s+/g, ' ').trim();
  const label = String(partLabel || '').trim();
  if (!label) return base;

  base = base
    .replace(/\s*[-–—:|]\s*(?:capa|introdu[cç][aã]o|pref[aá]cio|apresenta[cç][aã]o|[ií]ndice|sum[aá]rio|parte\s*\d+|letras?\s+[a-z](?:\s*[-–—]\s*[a-z])?)$/i, '')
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

  if (partKind === 'bible_book' || partKind === 'alpha_range' || partKind === 'front_matter' || partKind === 'back_matter') {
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
 * Executa a pré-análise off-line (0 tokens IA) em todos os PDFs da Biblioteca,
 * inspecionando APENAS os subgrupos candidatos reais dentro de cada (pasta + grupo Pessoal).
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

  // 1. Agrupa por (mesma pasta física + mesmo grupo Pessoal)
  const bucketsMap = new Map();
  for (const book of allPdfs) {
    if (!book || !book.path) continue;
    const folderPath = getParentFolderPath(book.path);
    const catPath = String(book.categoryPath || '').trim();
    const key = `${folderPath.toLowerCase()}||${catPath.toLowerCase()}`;
    if (!bucketsMap.has(key)) {
      bucketsMap.set(key, { folderPath, categoryPath: catPath, books: [] });
    }
    bucketsMap.get(key).books.push(book);
  }

  // 2. Recorta APENAS os subgrupos candidatos reais antes de abrir qualquer arquivo
  const candidateSubgroups = [];
  for (const bucket of bucketsMap.values()) {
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
      totalCandidatesInspected: 0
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
  jobState.statusMsg = `Verificando ${candidateSubgroups.length} conjunto(s) candidato(s) (${totalFilesToInspect} de ${allPdfs.length} PDFs • 0 tokens)...`;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'Pré-análise Off-line (PDFs Divididos)',
    kind: 'library_split_pdf_offline',
    instance: 'free',
    total: totalFilesToInspect,
    detail: `Inspecionando ${totalFilesToInspect} PDF(s) candidatos de ${allPdfs.length} (0 tokens IA)...`,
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

  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    const prevSnap = loadStoredSnapshot();
    const isFilteredRun = Boolean(String(personalFilter || '').trim() || String(searchQuery || '').trim());
    const clustersList = isFilteredRun ? (prevSnap.clusters || []).slice() : [];
    const byBookId = isFilteredRun ? { ...(prevSnap.byBookId || {}) } : {};

    if (isFilteredRun) {
      const targetKeys = new Set(candidateSubgroups.map((sg) => `${sg.folderPath.toLowerCase()}||${sg.categoryPath.toLowerCase()}`));
      for (let i = clustersList.length - 1; i >= 0; i--) {
        const cl = clustersList[i];
        const k = `${String(cl.folderPath || '').toLowerCase()}||${String(cl.categoryPath || '').toLowerCase()}`;
        if (targetKeys.has(k)) {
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

        const inspectedItems = [];
        for (let fIdx = 0; fIdx < sg.members.length; fIdx++) {
          await bgTask.waitIfPaused();
          if (bgTask.isStopped()) break;

          const { book, sig } = sg.members[fIdx];
          jobState.currentTitle = book.title || book.fileName || '';
          jobState.statusMsg = `Conjunto ${sIdx + 1}/${candidateSubgroups.length}: "${sgLabel}" (${fIdx + 1}/${sg.members.length})...`;
          bgTask.update({
            done: jobState.done,
            total: totalFilesToInspect,
            currentItem: jobState.currentTitle,
            detail: jobState.statusMsg
          });
          notifyJobListeners();

          let inspected = null;
          try {
            inspected = await inspectLibraryBookForAi(book.path, 'pdf', { startPage: 1, endPage: 2 });
          } catch (err) {
            inspected = null;
          }

          const evalInfo = evaluateEditorialPresence(book, inspected);
          inspectedItems.push({ book, sig, evalInfo });
          jobState.done++;
        }

        if (bgTask.isStopped()) break;
        jobState.bucketsAnalyzed++;

        if (inspectedItems.length < 2) continue;

        const withOwnInfo = inspectedItems.filter((x) => x.evalInfo.hasOwnEditorialInfo);
        const withoutOwnInfo = inspectedItems.filter((x) => !x.evalInfo.hasOwnEditorialInfo);
        const factoryVolNamedCount = inspectedItems.filter((x) => x.sig.isFactoryVolName).length;
        const readableCount = inspectedItems.filter((x) => x.evalInfo.hasReadableText).length;

        // PROTEÇÃO CONTRA VOLUMES DE FÁBRICA:
        // 1) Se >= 2 arquivos têm ficha catalográfica / informações editoriais próprias (>= 45% do conjunto)
        // 2) Ou se são explicitamente nomeados Vol. 1, Vol. 2... sem texto extraível (escaneados)
        const hasMultipleOwnEditorial = withOwnInfo.length >= 2 && (withOwnInfo.length / inspectedItems.length) >= 0.45;
        const isScannedFactorySeries = sg.kind === 'shared_prefix' && factoryVolNamedCount >= 2 && readableCount === 0;

        if (hasMultipleOwnEditorial || isScannedFactorySeries) {
          jobState.factoryMultiVolSkipped++;
          const reason = hasMultipleOwnEditorial
            ? `volumes de fábrica com ficha própria (${withOwnInfo.length}/${inspectedItems.length})`
            : `coleção editorial em volumes (${factoryVolNamedCount}/${inspectedItems.length})`;
          pushJobLog({
            ok: true,
            title: sgLabel,
            detail: `Ignorado (${reason}) — segue fluxo normal`
          });
          notifyJobListeners();
          continue;
        }

        // Para prefixo genérico (não bíblico / não A-Z), exige confirmação de que há matriz com ficha e partes sem ficha
        if (sg.kind === 'shared_prefix' && (withOwnInfo.length === 0 || withoutOwnInfo.length === 0)) {
          continue;
        }

        // Escolhe o arquivo-matriz (quem carrega as informações editoriais da obra)
        const rankedMaster = inspectedItems.slice().sort((a, b) => {
          const scoreA =
            (a.evalInfo.hasOwnEditorialInfo ? 40 : 0) +
            (a.evalInfo.editorialScore * 4) +
            (a.evalInfo.catalogScore * 3) +
            (a.sig.partKind === 'front_matter' ? 18 : 0) +
            (a.sig.partLabel === 'Gênesis' ? 8 : 0) +
            (a.sig.partLabel.startsWith('Letra A') || a.sig.partLabel.startsWith('Letras A') ? 8 : 0);
          const scoreB =
            (b.evalInfo.hasOwnEditorialInfo ? 40 : 0) +
            (b.evalInfo.editorialScore * 4) +
            (b.evalInfo.catalogScore * 3) +
            (b.sig.partKind === 'front_matter' ? 18 : 0) +
            (b.sig.partLabel === 'Gênesis' ? 8 : 0) +
            (b.sig.partLabel.startsWith('Letra A') || b.sig.partLabel.startsWith('Letras A') ? 8 : 0);
          if (scoreB !== scoreA) return scoreB - scoreA;
          return String(a.book.fileName || '').localeCompare(String(b.book.fileName || ''), 'pt-BR');
        });

        const masterItem = rankedMaster[0];
        const dependentItems = rankedMaster.slice(1);
        const clusterId = `split_${Date.now().toString(36)}_${sIdx}`;
        const baseTitleHint = chooseBaseTitleHint(
          masterItem.book,
          sg.kind,
          sg.folderPath,
          inspectedItems.map((x) => x.sig)
        );

        const clusterRecord = {
          id: clusterId,
          kind: sg.kind,
          folderPath: sg.folderPath,
          categoryPath: sg.categoryPath,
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
          categoryPath: sg.categoryPath,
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
            categoryPath: sg.categoryPath
          };
        }

        const partialSnap = {
          version: 2,
          lastRunAt: Date.now(),
          totalPdfsScanned: allPdfs.length,
          totalCandidatesInspected: jobState.done,
          clustersFound: clustersList.length,
          partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
          partsPropagatedOffline: jobState.partsPropagatedOffline,
          factoryMultiVolSkipped: jobState.factoryMultiVolSkipped,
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
        version: 2,
        lastRunAt: Date.now(),
        totalPdfsScanned: allPdfs.length,
        totalCandidatesInspected: jobState.done,
        clustersFound: clustersList.length,
        partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
        partsPropagatedOffline: jobState.partsPropagatedOffline,
        factoryMultiVolSkipped: jobState.factoryMultiVolSkipped,
        clusters: clustersList,
        byBookId
      };
      saveStoredSnapshot(finalSnap);

      if (!bgTask.isStopped()) {
        const msg = `Pré-análise concluída (${allPdfs.length} PDFs, ${jobState.done} candidatos inspecionados): ${jobState.clustersFound} obra(s) dividida(s), ${jobState.partsLinked} partes, ${jobState.partsPropagatedOffline} preenchidas off-line, ${jobState.factoryMultiVolSkipped} coleções de fábrica preservadas.`;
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
