/**
 * Motor Off-line (0 tokens IA) de Pré-análise de PDFs Divididos em Partes (v1.0).
 * Executa ANTES dos Metadados IA:
 * 1. Agrupa todos os PDFs por (mesma pasta física + mesmo grupo/subgrupo Pessoal).
 * 2. Identifica conjuntos divididos manualmente (ex.: Bíblia dividida nos livros bíblicos,
 *    dicionários/enciclopédias divididos por letras A, B, A–C..., ou obras fatiadas),
 *    onde apenas 1 arquivo-matriz carrega as informações editoriais e os demais são partes sem ficha.
 * 3. Ignora automaticamente coleções divididas de fábrica em volumes onde cada volume já
 *    possui informações editoriais/ficha catalográfica própria (estes seguem o fluxo normal).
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

// Tabela canônica de livros bíblicos (66 canônicos + deuterocanônicos comuns)
const BIBLE_BOOK_PATTERNS = [
  ['Gênesis', /^(?:g[eê]nesis|genesis|gn|gen)$/i],
  ['Êxodo', /^(?:[eê]xodo|exodus|ex|exo)$/i],
  ['Levítico', /^(?:lev[ií]tico|leviticus|lv|lev)$/i],
  ['Números', /^(?:n[uú]meros|numbers|nm|num)$/i],
  ['Deuteronômio', /^(?:deuteron[oô]mio|deuteronomy|dt|deut)$/i],
  ['Josué', /^(?:josu[eé]|joshua|js|jos|josh)$/i],
  ['Juízes', /^(?:ju[ií]zes|judges|jueces|jz|jdg|judg)$/i],
  ['Rute', /^(?:rute|ruth|rt|rut)$/i],
  ['1 Samuel', /^(?:1\s*samuel|i\s*samuel|1sm|1sam|1\s*sm|1\s*sam)$/i],
  ['2 Samuel', /^(?:2\s*samuel|ii\s*samuel|2sm|2sam|2\s*sm|2\s*sam)$/i],
  ['1 Reis', /^(?:1\s*reis|1\s*kings|1\s*reyes|i\s*reis|1rs|1kgs|1ki|1\s*rs)$/i],
  ['2 Reis', /^(?:2\s*reis|2\s*kings|2\s*reyes|ii\s*reis|2rs|2kgs|2ki|2\s*rs)$/i],
  ['1 Crônicas', /^(?:1\s*cr[oô]nicas|1\s*chronicles|1\s*cr[oó]nicas|i\s*cr[oô]nicas|1cr|1chr|1\s*cr)$/i],
  ['2 Crônicas', /^(?:2\s*cr[oô]nicas|2\s*chronicles|2\s*cr[oó]nicas|ii\s*cr[oô]nicas|2cr|2chr|2\s*cr)$/i],
  ['Esdras', /^(?:esdras|ezra|ed|ezr)$/i],
  ['Neemias', /^(?:neemias|nehemiah|nehem[ií]as|ne|neh)$/i],
  ['Ester', /^(?:ester|esther|et|est)$/i],
  ['Jó', /^(?:j[oó]|job)$/i],
  ['Salmos', /^(?:salmos?|psalms?|sl|ps|psa)$/i],
  ['Provérbios', /^(?:prov[eé]rbios|proverbs|pv|pr|prov)$/i],
  ['Eclesiastes', /^(?:eclesiastes|ecclesiastes|ec|ecc|eccl)$/i],
  ['Cânticos', /^(?:c[aâ]nticos?(?:\s+dos\s+c[aâ]nticos)?|cantares|song\s+of\s+(?:songs|solomon)|ct|cant|sng|sos)$/i],
  ['Isaías', /^(?:isa[ií]as|isaiah|is|isa)$/i],
  ['Jeremias', /^(?:jeremias|jeremiah|jerem[ií]as|jr|jer)$/i],
  ['Lamentações', /^(?:lamenta[cç][oõ]es(?:\s+de\s+jeremias)?|lamentations|lamentaciones|lm|lam)$/i],
  ['Ezequiel', /^(?:ezequiel|ezekiel|ez|ezek)$/i],
  ['Daniel', /^(?:daniel|dn|dan)$/i],
  ['Oséias', /^(?:os[eé]ias|hosea|oseas|os|hos)$/i],
  ['Joel', /^(?:joel|jl)$/i],
  ['Amós', /^(?:am[oó]s|amos|am)$/i],
  ['Obadias', /^(?:obadias|obadiah|abd[ií]as|ob|oba|obad)$/i],
  ['Jonas', /^(?:jonas|jonah|jon[aá]s|jn|jon)$/i],
  ['Miquéias', /^(?:miqu[eé]ias|micah|miqueas|mq|mic)$/i],
  ['Naum', /^(?:naum|nahum|nah[uú]m|na|nah)$/i],
  ['Habacuque', /^(?:habacuque|habakkuk|habacuc|hc|hab)$/i],
  ['Sofonias', /^(?:sofonias|zephaniah|sofon[ií]as|sf|zep|zeph)$/i],
  ['Ageu', /^(?:ageu|haggai|hageo|ag|hag)$/i],
  ['Zacarias', /^(?:zacarias|zechariah|zacar[ií]as|zc|zec|zech)$/i],
  ['Malaquias', /^(?:malaquias|malachi|malaqu[ií]as|ml|mal)$/i],
  ['Tobias', /^(?:tobias|tobit|tb|tob)$/i],
  ['Judite', /^(?:judite|judith|jdt)$/i],
  ['Sabedoria', /^(?:sabedoria(?:\s+de\s+salom[aã]o)?|wisdom|sb|wis)$/i],
  ['Eclesiástico', /^(?:eclesi[aá]stico|sir[aá]cida|sirach|eclo|sir)$/i],
  ['Baruc', /^(?:baruc|baruque|baruch|br|bar)$/i],
  ['1 Macabeus', /^(?:1\s*macabeus|1\s*maccabees|1mc|1macc|1\s*mc)$/i],
  ['2 Macabeus', /^(?:2\s*macabeus|2\s*maccabees|2mc|2macc|2\s*mc)$/i],
  ['Mateus', /^(?:mateus|matthew|mateo|mt|mat|matt)$/i],
  ['Marcos', /^(?:marcos|mark|mc|mk|mrk)$/i],
  ['Lucas', /^(?:lucas|luke|lc|lk|luk)$/i],
  ['João', /^(?:jo[aã]o|john|juan|jo|jn|jhn)$/i],
  ['Atos', /^(?:atos(?:\s+dos\s+ap[oó]stolos)?|acts|hechos|at|act)$/i],
  ['Romanos', /^(?:romanos|romans|rm|rom)$/i],
  ['1 Coríntios', /^(?:1\s*cor[ií]ntios|1\s*corinthians|i\s*cor[ií]ntios|1co|1cor|1\s*co|1\s*cor)$/i],
  ['2 Coríntios', /^(?:2\s*cor[ií]ntios|2\s*corinthians|ii\s*cor[ií]ntios|2co|2cor|2\s*co|2\s*cor)$/i],
  ['Gálatas', /^(?:g[aá]latas|galatians|gl|gal)$/i],
  ['Efésios', /^(?:ef[eé]sios|ephesians|ef|eph)$/i],
  ['Filipenses', /^(?:filipenses|philippians|fp|php|phil)$/i],
  ['Colossenses', /^(?:colossenses|colossians|colosenses|cl|col)$/i],
  ['1 Tessalonicenses', /^(?:1\s*tessalonicenses|1\s*thessalonians|1\s*tesalonicenses|1ts|1th|1thess|1\s*ts)$/i],
  ['2 Tessalonicenses', /^(?:2\s*tessalonicenses|2\s*thessalonians|2\s*tesalonicenses|2ts|2th|2thess|2\s*ts)$/i],
  ['1 Timóteo', /^(?:1\s*tim[oó]teo|1\s*timothy|1tm|1ti|1tim|1\s*tm)$/i],
  ['2 Timóteo', /^(?:2\s*tim[oó]teo|2\s*timothy|2tm|2ti|2tim|2\s*tm)$/i],
  ['Tito', /^(?:tito|titus|tt|tit)$/i],
  ['Filemom', /^(?:filemom|filemon|philemon|fm|flm|phm|phlm)$/i],
  ['Hebreus', /^(?:hebreus|hebrews|hebreos|hb|heb)$/i],
  ['Tiago', /^(?:tiago|james|santiago|tg|jas)$/i],
  ['1 Pedro', /^(?:1\s*pedro|1\s*peter|1pe|1pt|1pet|1\s*pe)$/i],
  ['2 Pedro', /^(?:2\s*pedro|2\s*peter|2pe|2pt|2pet|2\s*pe)$/i],
  ['1 João', /^(?:1\s*jo[aã]o|1\s*john|1\s*juan|1jo|1jn|1\s*jo)$/i],
  ['2 João', /^(?:2\s*jo[aã]o|2\s*john|2\s*juan|2jo|2jn|2\s*jo)$/i],
  ['3 João', /^(?:3\s*jo[aã]o|3\s*john|3\s*juan|3jo|3jn|3\s*jo)$/i],
  ['Judas', /^(?:judas|jude|jd|jud)$/i],
  ['Apocalipse', /^(?:apocalipse|revelation|apocalipsis|ap|rev)$/i]
];

const jobState = {
  running: false,
  paused: false,
  done: 0,
  target: 0,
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

function createEmptySnapshot() {
  return {
    version: 1,
    lastRunAt: 0,
    totalPdfsScanned: 0,
    clustersFound: 0,
    partsLinked: 0,
    partsPropagatedOffline: 0,
    factoryMultiVolSkipped: 0,
    clusters: [],
    byBookId: {}
  };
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

function matchBibleBookToken(rawToken) {
  const clean = String(rawToken || '')
    .replace(/^\d{1,3}\s*[-–—._)\]]+\s*/, '')
    .replace(/^livro\s+de\s+/i, '')
    .replace(/^evangelho\s+(?:de|segundo)\s+/i, '')
    .replace(/^ep[ií]stola\s+(?:de|aos?)\s+/i, '')
    .replace(/^carta\s+(?:de|aos?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';

  for (const [canonName, re] of BIBLE_BOOK_PATTERNS) {
    if (re.test(clean)) return canonName;
  }
  return '';
}

function matchAlphaSliceToken(rawToken) {
  const clean = String(rawToken || '')
    .replace(/^\d{1,3}\s*[-–—._)\]]+\s*/, '')
    .replace(/^(?:letras?|verbetes?|se[cç][aã]o|parte|tomo)\s*[:.\-_]?\s*/i, '')
    .replace(/[()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';

  // Faixa de letras: A-C, A - C, A a C, A_D, D–F
  const rangeMatch = /^([A-Z])\s*(?:[-–—_]|a|ate|até|to)\s*([A-Z])$/i.exec(clean);
  if (rangeMatch) {
    const a = rangeMatch[1].toUpperCase();
    const b = rangeMatch[2].toUpperCase();
    if (a < b) {
      return `Letras ${a}–${b}`;
    }
  }

  // Letra isolada (ex.: "A", "B", "C")
  const singleMatch = /^([A-Z])$/i.exec(clean);
  if (singleMatch) {
    return `Letra ${singleMatch[1].toUpperCase()}`;
  }

  // Pequena lista separada por vírgula ou barra (ex.: "A, B, C" ou "W/X/Y/Z")
  const listMatch = /^([A-Z](?:\s*[,/&]\s*[A-Z]){1,4})$/i.exec(clean);
  if (listMatch) {
    const letters = listMatch[1]
      .toUpperCase()
      .split(/\s*[,/&]\s*/)
      .filter(Boolean);
    if (letters.length >= 2) {
      return `Letras ${letters[0]}–${letters[letters.length - 1]}`;
    }
  }

  return '';
}

/**
 * Classifica o nome do arquivo para identificar se representa:
 * - livro bíblico ('bible_book')
 * - letra/faixa alfabética ('alpha_range')
 * - folha pré-textual / capa / introdução ('front_matter')
 * - apêndice / mapas / concordância ('back_matter')
 * - parte numerada ('part')
 */
function parseFilePartSignature(book) {
  const stem = stripPdfExt(book.fileName || book.title || '');
  const segments = stem
    .split(/\s*[-–—|:]\s*|\s*_\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const lastSeg = segments.length ? segments[segments.length - 1] : stem;
  const secondLastSeg = segments.length >= 2 ? segments[segments.length - 2] : '';

  // 1. Checa livro bíblico no último segmento ou no nome completo (removendo prefixo numérico)
  let bibleBook = matchBibleBookToken(lastSeg);
  let basePrefix = '';
  if (bibleBook) {
    basePrefix = segments.length >= 2 ? segments.slice(0, -1).join(' - ').trim() : '';
  } else {
    bibleBook = matchBibleBookToken(stem);
    if (!bibleBook && secondLastSeg) {
      const comb = `${secondLastSeg} ${lastSeg}`;
      bibleBook = matchBibleBookToken(comb);
      if (bibleBook) {
        basePrefix = segments.slice(0, -2).join(' - ').trim();
      }
    }
  }

  if (bibleBook) {
    return {
      partKind: 'bible_book',
      partLabel: bibleBook,
      basePrefix: basePrefix.replace(/^\d{1,3}\s*[-–—._)\]]*\s*/, '').trim(),
      isFactoryVolName: false
    };
  }

  // 2. Checa faixa alfabética (dicionários / enciclopédias)
  let alphaLabel = matchAlphaSliceToken(lastSeg);
  if (alphaLabel) {
    basePrefix = segments.length >= 2 ? segments.slice(0, -1).join(' - ').trim() : '';
  } else {
    alphaLabel = matchAlphaSliceToken(stem);
  }
  if (alphaLabel) {
    return {
      partKind: 'alpha_range',
      partLabel: alphaLabel,
      basePrefix: basePrefix.replace(/^\d{1,3}\s*[-–—._)\]]*\s*/, '').trim(),
      isFactoryVolName: false
    };
  }

  // 3. Checa capa / introdução / prefácio / índice
  if (FRONT_MATTER_RE.test(stem)) {
    const m = FRONT_MATTER_RE.exec(stem);
    const lbl = m && m[1] ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()) : 'Introdução';
    return {
      partKind: 'front_matter',
      partLabel: lbl,
      basePrefix: segments.length >= 2 ? segments.slice(0, -1).join(' - ').trim() : '',
      isFactoryVolName: false
    };
  }

  // 4. Checa apêndice / mapas / concordância
  if (BACK_MATTER_RE.test(stem)) {
    const m = BACK_MATTER_RE.exec(stem);
    const lbl = m && m[1] ? (m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()) : 'Apêndice';
    return {
      partKind: 'back_matter',
      partLabel: lbl,
      basePrefix: segments.length >= 2 ? segments.slice(0, -1).join(' - ').trim() : '',
      isFactoryVolName: false
    };
  }

  // 5. Checa padrão explícito de volume editorial (ex.: Vol. 1, Tomo 2)
  const isFactoryVolName = FACTORY_VOLUME_RE.test(stem);

  // 6. Parte genérica (ex.: "Obra X - Parte 2", "Obra X (3)")
  const partNumMatch = /^(.*?)(?:[\s._\-–—(]+(?:parte|part|pt\.?|cap[ií]tulo|cap\.?|se[cç][aã]o)\s*0*(\d+)|[\s._\-–—]+0*(\d{1,3}))\s*\)?$/i.exec(stem);
  if (partNumMatch && partNumMatch[1] && partNumMatch[1].trim().length >= 4) {
    const num = partNumMatch[2] || partNumMatch[3] || '';
    return {
      partKind: isFactoryVolName ? 'volume' : 'part',
      partLabel: num ? `Parte ${num}` : '',
      basePrefix: partNumMatch[1].trim(),
      isFactoryVolName
    };
  }

  return {
    partKind: isFactoryVolName ? 'volume' : 'unknown',
    partLabel: '',
    basePrefix: stem,
    isFactoryVolName
  };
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

  // Pontuação de metadados já salvos manualmente pelo usuário ou pela IA com qualidade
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

  // Remove eventual sufixo de parte que pertença ao livro-matriz
  base = base
    .replace(/\s*[-–—:|]\s*(?:capa|introdu[cç][aã]o|pref[aá]cio|apresenta[cç][aã]o|[ií]ndice|sum[aá]rio|parte\s*\d+|letras?\s+[a-z](?:\s*[-–—]\s*[a-z])?)$/i, '')
    .trim();

  // Se o título-base termina com algum livro bíblico (ex.: matriz era "Bíblia X — Gênesis"), remove esse livro do final
  const dashSplit = /^(.*?)\s*[-–—:|]\s*([^-–—:|]+)$/.exec(base);
  if (dashSplit && dashSplit[1] && dashSplit[2]) {
    if (matchBibleBookToken(dashSplit[2]) || matchAlphaSliceToken(dashSplit[2])) {
      base = dashSplit[1].trim();
    }
  }

  if (!base) return label;

  const normBase = normalizeAscii(base);
  const normLabel = normalizeAscii(label);
  if (normBase.endsWith(normLabel)) {
    return base;
  }

  // Para livro bíblico ou letras, padroniza com travessão limpo
  if (partKind === 'bible_book' || partKind === 'alpha_range' || partKind === 'front_matter' || partKind === 'back_matter') {
    return `${base} — ${label}`;
  }
  return `${base} — ${label}`;
}

function chooseBaseTitleHint(masterBook, clusterKind, folderPath, partSignatures) {
  // 1. Se o livro-matriz já tem título limpo que não seja apenas o nome da parte, usa ele
  const mTitle = String((masterBook && masterBook.title) || '').trim();
  if (mTitle && !matchBibleBookToken(mTitle) && !matchAlphaSliceToken(mTitle) && !FRONT_MATTER_RE.test(mTitle)) {
    const stripped = buildSplitPartTitle(mTitle, '___TMP___', clusterKind).replace(/\s*—\s*___TMP___$/, '').trim();
    if (stripped.length >= 4) return stripped;
  }

  // 2. Prefixos comuns entre os arquivos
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

  // 3. Último segmento do grupo Pessoal ou nome da pasta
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
 * Pode ser chamada tanto na pré-análise off-line quanto logo após a IA catalogar o livro-matriz.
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
 * Executa a pré-análise off-line (0 tokens IA) em todos os PDFs da Biblioteca
 * para identificar PDFs divididos em partes dentro da mesma pasta + mesmo grupo Pessoal.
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

  // Agrupa por (mesma pasta física + mesmo grupo Pessoal)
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

  // Seleciona apenas pastas/grupos com >= 2 PDFs que tenham indício estrutural de divisão
  const candidateBuckets = [];
  for (const bucket of bucketsMap.values()) {
    if (bucket.books.length < 2) continue;

    const annotated = bucket.books.map((b) => ({
      book: b,
      sig: parseFilePartSignature(b)
    }));

    const bibleCount = annotated.filter((x) => x.sig.partKind === 'bible_book').length;
    const alphaCount = annotated.filter((x) => x.sig.partKind === 'alpha_range').length;

    // Agrupa por prefixo comum quando não for conjunto bíblico/alfabético evidente
    const prefixCounts = new Map();
    for (const item of annotated) {
      const p = normalizeAscii(item.sig.basePrefix);
      if (p.length >= 5) {
        prefixCounts.set(p, (prefixCounts.get(p) || 0) + 1);
      }
    }
    const maxSharedPrefix = Math.max(0, ...Array.from(prefixCounts.values()));

    let suspectedKind = '';
    if (bibleCount >= 2) suspectedKind = 'bible_book';
    else if (alphaCount >= 2) suspectedKind = 'alpha_range';
    else if (maxSharedPrefix >= 2) suspectedKind = 'shared_prefix';

    if (suspectedKind) {
      candidateBuckets.push({
        ...bucket,
        suspectedKind,
        annotated
      });
    }
  }

  if (!candidateBuckets.length) {
    const emptySnap = {
      ...createEmptySnapshot(),
      lastRunAt: Date.now(),
      totalPdfsScanned: allPdfs.length
    };
    saveStoredSnapshot(emptySnap);
    eventBus.emit(EVENTS.TOAST, `Pré-análise concluída (${allPdfs.length} PDFs): nenhum conjunto de PDF dividido em partes foi detectado.`);
    if (typeof onFinished === 'function') onFinished(emptySnap);
    return true;
  }

  const totalFilesToInspect = candidateBuckets.reduce((acc, b) => acc + b.annotated.length, 0);

  jobState.running = true;
  jobState.paused = false;
  jobState.done = 0;
  jobState.target = totalFilesToInspect;
  jobState.bucketsAnalyzed = 0;
  jobState.clustersFound = 0;
  jobState.partsLinked = 0;
  jobState.partsPropagatedOffline = 0;
  jobState.factoryMultiVolSkipped = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = `Analisando ${candidateBuckets.length} pasta(s)/grupo(s) candidatos off-line (0 tokens IA)...`;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'Pré-análise Off-line (PDFs Divididos)',
    kind: 'library_split_pdf_offline',
    instance: 'free',
    total: totalFilesToInspect,
    detail: 'Identificando PDFs divididos em partes vs. volumes de fábrica (0 tokens IA)...',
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

    // Se for varredura filtrada, limpa apenas os clusters das pastas que serão reanalisadas
    if (isFilteredRun) {
      const targetKeys = new Set(candidateBuckets.map((cb) => `${cb.folderPath.toLowerCase()}||${cb.categoryPath.toLowerCase()}`));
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
      for (let bIdx = 0; bIdx < candidateBuckets.length; bIdx++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const bucket = candidateBuckets[bIdx];
        const bucketLabel = bucket.categoryPath || getFolderDisplayName(bucket.folderPath) || `Grupo ${bIdx + 1}`;

        const inspectedItems = [];
        for (let fIdx = 0; fIdx < bucket.annotated.length; fIdx++) {
          await bgTask.waitIfPaused();
          if (bgTask.isStopped()) break;

          const { book, sig } = bucket.annotated[fIdx];
          jobState.currentTitle = book.title || book.fileName || '';
          jobState.statusMsg = `Inspecionando "${bucketLabel}" (${fIdx + 1}/${bucket.annotated.length})...`;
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

        // Filtra apenas os itens relevantes para o tipo de divisão encontrado
        let clusterMembers = inspectedItems;
        if (bucket.suspectedKind === 'bible_book') {
          clusterMembers = inspectedItems.filter(
            (x) => x.sig.partKind === 'bible_book' || x.sig.partKind === 'front_matter' || x.sig.partKind === 'back_matter'
          );
        } else if (bucket.suspectedKind === 'alpha_range') {
          clusterMembers = inspectedItems.filter(
            (x) => x.sig.partKind === 'alpha_range' || x.sig.partKind === 'front_matter' || x.sig.partKind === 'back_matter'
          );
        } else {
          // Agrupa pelo prefixo compartilhado mais frequente dentro da pasta
          const byPref = new Map();
          for (const x of inspectedItems) {
            const p = normalizeAscii(x.sig.basePrefix);
            if (p.length < 5) continue;
            if (!byPref.has(p)) byPref.set(p, []);
            byPref.get(p).push(x);
          }
          const biggest = Array.from(byPref.values()).sort((a, b) => b.length - a.length)[0];
          clusterMembers = biggest && biggest.length >= 2 ? biggest : [];
        }

        if (clusterMembers.length < 2) continue;

        const withOwnInfo = clusterMembers.filter((x) => x.evalInfo.hasOwnEditorialInfo);
        const withoutOwnInfo = clusterMembers.filter((x) => !x.evalInfo.hasOwnEditorialInfo);
        const factoryVolNamedCount = clusterMembers.filter((x) => x.sig.isFactoryVolName).length;
        const readableCount = clusterMembers.filter((x) => x.evalInfo.hasReadableText).length;

        // PROTEÇÃO CONTRA VOLUMES DE FÁBRICA:
        // Se >= 2 arquivos têm ficha/informações editoriais próprias (e >= 45% do grupo),
        // trata-se de volumes publicados separadamente de fábrica -> pula para fluxo normal!
        const isFactoryMultiVolume =
          (withOwnInfo.length >= 2 && (withOwnInfo.length / clusterMembers.length) >= 0.45) ||
          (bucket.suspectedKind === 'shared_prefix' && factoryVolNamedCount >= 2 && (withOwnInfo.length >= 2 || readableCount === 0));

        if (isFactoryMultiVolume) {
          jobState.factoryMultiVolSkipped++;
          pushJobLog({
            ok: true,
            title: bucketLabel,
            detail: `Ignorado (volumes de fábrica com ficha própria: ${withOwnInfo.length}/${clusterMembers.length}) — segue fluxo normal`
          });
          notifyJobListeners();
          continue;
        }

        // Para conjuntos de prefixo genérico, exige prova real de que apenas 1 (ou minoria) tem ficha e os demais não
        if (bucket.suspectedKind === 'shared_prefix' && (withOwnInfo.length === 0 || withoutOwnInfo.length === 0)) {
          continue;
        }

        // Escolhe o arquivo-matriz (quem carrega as informações editoriais da obra)
        const rankedMaster = clusterMembers.slice().sort((a, b) => {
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
        const clusterId = `split_${Date.now().toString(36)}_${bIdx}`;
        const baseTitleHint = chooseBaseTitleHint(
          masterItem.book,
          bucket.suspectedKind,
          bucket.folderPath,
          clusterMembers.map((x) => x.sig)
        );

        const clusterRecord = {
          id: clusterId,
          kind: bucket.suspectedKind, // 'bible_book' | 'alpha_range' | 'shared_prefix'
          folderPath: bucket.folderPath,
          categoryPath: bucket.categoryPath,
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
          kind: bucket.suspectedKind,
          masterBookId: masterItem.book.id,
          masterPath: masterItem.book.path,
          partKind: masterItem.sig.partKind,
          partLabel: masterItem.sig.partLabel || '',
          baseTitleHint,
          folderPath: bucket.folderPath,
          categoryPath: bucket.categoryPath,
          partsCount: dependentItems.length
        };

        for (const dep of clusterRecord.parts) {
          byBookId[String(dep.bookId)] = {
            clusterId,
            role: 'part',
            kind: bucket.suspectedKind,
            masterBookId: masterItem.book.id,
            masterPath: masterItem.book.path,
            partKind: dep.partKind,
            partLabel: dep.partLabel,
            baseTitleHint,
            folderPath: bucket.folderPath,
            categoryPath: bucket.categoryPath
          };
        }

        // Salva parcial antes de tentar propagação imediata
        const partialSnap = {
          version: 1,
          lastRunAt: Date.now(),
          totalPdfsScanned: allPdfs.length,
          clustersFound: clustersList.length,
          partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
          partsPropagatedOffline: jobState.partsPropagatedOffline,
          factoryMultiVolSkipped: jobState.factoryMultiVolSkipped,
          clusters: clustersList,
          byBookId
        };
        saveStoredSnapshot(partialSnap);

        // Se o livro-matriz já tem metadados confiáveis (catálogo ou interno do PDF), propaga agora off-line!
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

        const kindText = bucket.suspectedKind === 'bible_book'
          ? 'Livros bíblicos'
          : (bucket.suspectedKind === 'alpha_range' ? 'Dicionário/Enciclopédia (A–Z)' : 'PDF fatiado');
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
        version: 1,
        lastRunAt: Date.now(),
        totalPdfsScanned: allPdfs.length,
        clustersFound: clustersList.length,
        partsLinked: Object.values(byBookId).filter((x) => x && x.role === 'part').length,
        partsPropagatedOffline: jobState.partsPropagatedOffline,
        factoryMultiVolSkipped: jobState.factoryMultiVolSkipped,
        clusters: clustersList,
        byBookId
      };
      saveStoredSnapshot(finalSnap);

      if (!bgTask.isStopped()) {
        const msg = `Pré-análise off-line concluída: ${jobState.clustersFound} obra(s) dividida(s) (${jobState.partsLinked} partes, ${jobState.partsPropagatedOffline} preenchidas off-line, ${jobState.factoryMultiVolSkipped} coleções de fábrica preservadas).`;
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
