/**
 * Motor do Organizador IA da Biblioteca — Dual-Instance (Pro + Free), Segundo Plano,
 * Integração com Pré-análise Off-line de PDFs Divididos e Reanálise em Lote (v4).
 * - Executa varredura progressiva em ondas (págs. 1-2 -> 3-4 -> 5-7) com parada antecipada.
 * - Integra-se diretamente ao mapa off-line (`library-split-pdf-offline.js`):
 *   • Prioriza o livro-matriz de cada PDF dividido antes das partes.
 *   • Ao catalogar a matriz, propaga automaticamente os metadados para todas as partes
 *     (acrescentando livro bíblico ou letra(s) no título) sem gastar tokens extras.
 *   • Ignora volumes publicados separadamente de fábrica (seguem o fluxo normal).
 * - Permite refazer livros já analisados pela IA (`scope: 'ai'`, `'pending_and_ai'`,
 *   `'split_masters'` ou `'all'`) para corrigir registros que ficaram errados antes.
 * - Regras finais de catalogação preservadas:
 *   • Sem autor -> "Anônimo"
 *   • Sem editora -> "Sem editora"
 *   • Sem data -> -1 ("Sem data")
 *   • Título genérico -> cria título fiel pelo conteúdo.
 *   • Classificação Pessoal nunca é alterada.
 */

import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  callGeminiGenerateContent,
  GeminiApiError
} from './gemini-client.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  getBackgroundPacingDelayMs,
  resolveExecutionInstanceOrder
} from './gemini-config.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from './ai-background-controller.js';
import {
  queryLibraryBooks,
  updateLibraryBookMeta,
  inspectLibraryBookForAi
} from '../formats/library-service.js';
import {
  isPdfOfflineOcrAvailable,
  extractPdfTextPages
} from '../formats/library-pdf-ocr-service.js';
import {
  getSplitPdfAnalysisSnapshot,
  getSplitInfoForBook,
  getSplitClusterById,
  buildSplitPartTitle,
  propagateMasterMetadataToParts,
  ensureSplitPdfMapForBooks
} from '../formats/pdf/library-split-pdf-offline.js';

const WAVE_DELAY_MS = 350;
const AI_WAVE_TIMEOUT_MS = 60000;
const TAIL_EDITORIAL_HINT_RE = /\b(?:isbn|ficha\s+catalogr[aá]fica|dados\s+internacionais\s+de\s+cataloga|cataloging[-\s]in[-\s]publication|copyright|todos\s+os\s+direitos|direitos\s+autorais|all\s+rights\s+reserved|editora|publicado\s+por|impresso\s+no\s+brasil|impresso\s+em|colof[aã]o|acabou[-\s]se\s+de\s+imprimir|edi[cç][aã]o\s+brasileira|tradu[cç][aã]o\s+de|cdd|cdu|publishing|press|autor|autoria)\b|©/i;

const GENERIC_TITLE_BASE_RE = /^(?:microsoft\s+word\s*[-–—:]\s*)?(?:documento|document|doc|arquivo|file|livro|book|pdf|epub|scan(?:ned)?|digitaliza[cç][aã]o|camscanner|adobe\s+scan|img|image|imagem|foto|photo|p[aá]gina|page|sem\s+t[ií]tulo|untitled|noname|unnamed|download|whatsapp(?:\s+document)?|c[oó]pia|copy|novo(?:\s+documento)?|new(?:\s+documento)?|texto|text|material|apostila|estudo|volume|vol|parte|part|anexo|attachment)\b[\s._\-–—#()[\]0-9]*$/i;

const PLACEHOLDER_AUTHOR_RE = /^(?:an[oô]nimo|anonymous|desconhecido|unknown|sem\s+autor|n[aã]o\s+informado|n\/a|none|null|-|—)$/i;
const PLACEHOLDER_PUBLISHER_RE = /^(?:sem\s+editora|desconhecida?|unknown|n[aã]o\s+informada?|n\/a|none|null|-|—)$/i;

const SYSTEM_PROMPT = [
  'Você é um catalogador bibliográfico rigoroso especializado em livros teológicos, bíblicos, acadêmicos e gerais.',
  'Sua tarefa é extrair e padronizar metadados bibliográficos REAIS a partir do nome do arquivo, caminho da pasta, metadados internos, páginas iniciais (ou, por exceção, páginas finais/colofão) fornecidas e eventuais arquivos irmãos já catalogados na mesma pasta.',
  'Regras obrigatórias:',
  '1. Responda APENAS com um objeto JSON válido, sem texto fora do JSON.',
  '2. OBRAS DIVIDIDAS ARTIFICIALMENTE vs. VOLUMES DE FÁBRICA: muitos livros foram divididos artificialmente em partes na mesma pasta (ex.: Parte 1/2/3, Bíblia dividida nos 66 livros, dicionários por letras A–Z) onde só a parte com capa tem os dados editoriais. Quando o contexto indicar que este arquivo é parte artificial sem ficha própria e listar irmãos da mesma obra, HERDE deles o título-base, autor, gênero, assunto, editora e ano, mantendo apenas o indicativo da parte no título. Já livros divididos DE FÁBRICA (Volumes, Tomos, Livros 1/2, Séries) são obras individuais: extraia título, volume, autor, editora e ano diretamente de dentro do próprio livro.',
  '3. DEDUÇÃO POR PISTAS: aproveite cuidadosamente o nome do arquivo, o nome da pasta, o grupo Pessoal e os dados dos arquivos irmãos para deduzir e preencher o que faltar (como livro bíblico, letra, volume, autor ou editora conhecidos), evitando deixar volumes/partes incompletos.',
  '4. "title": informe o título oficial limpo da obra (com subtítulo ou indicativo da parte/volume quando aplicável, removendo códigos numéricos soltos, extensões ou lixo do nome de arquivo). REGRA CRÍTICA PARA TÍTULOS GENÉRICOS: se o título atual ou nome do arquivo for genérico (ex.: "Documento 1", "Doc 02", "Scan_001", "Livro 3", "Sem título", "PDF 1", "CamScanner", códigos ou datas soltas) e não houver título oficial explícito na capa, CRIE um título claro, fiel e objetivo em português baseado diretamente no conteúdo lido das páginas. Nunca devolva títulos genéricos como "Documento 1".',
  '5. "author": padronize o(s) autor(es) na ordem direta (ex.: "C. S. Lewis", "Alister McGrath", "Hernandes Dias Lopes"). Se houver mais de um, separe por "; ". Corrija acentuação quebrada. Se realmente não houver autor identificável nas páginas nem nos irmãos, retorne "".',
  '6. "bookGenre": informe o gênero bibliográfico principal em português de forma concisa (ex.: "Teologia Sistemática", "Comentário Bíblico", "Bíblia de Estudo", "Dicionário Bíblico", "Enciclopédia", "Apologética", "História da Igreja", "Devocional", "Exegese", "Hermenêutica", "Filosofia", "Psicologia", "Tecnologia", "Educação", "Biografia", "Ficção"). Use 1 gênero principal (ou até 2 separados por "; ").',
  '7. "subject": informe 1 a 3 assuntos temáticos objetivos separados por "; " em português (ex.: "Cristologia; Encarnação", "Pentecostalismo; História do Brasil", "Evangelho de Marcos; Novo Testamento").',
  '8. "publisher": informe o nome limpo da editora quando constar (no início ou no colofão/final) ou quando for herdável com segurança do arquivo irmão da mesma obra dividida (ex.: "Vida Nova", "CPAD", "Editora Cultura Cristã", "Thomas Nelson Brasil", "Vozes"). Se não constar, retorne "".',
  '9. "pubYear": retorne apenas o ano inteiro de 4 dígitos da edição (ex.: 2019) ou 0 se não constar.',
  '10. "needMorePages": retorne true APENAS se ainda faltar algum dado importante (ou se o título ainda não pôde ser definido pelo conteúdo) e puder aparecer nas próximas páginas iniciais sem ser herdável dos arquivos irmãos; retorne false se os dados essenciais já foram encontrados ou herdados.',
  '11. "inheritedFromSibling": retorne true se você aproveitou/herdou metadados de um arquivo irmão da mesma pasta; caso contrário false.',
  '12. Nunca sugira nem altere a classificação Pessoal do usuário.',
  'Formato exato do JSON:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"needMorePages":false,"inheritedFromSibling":false,"confidence":"alta|media|baixa","note":"resumo curto de onde obteve os dados"}'
].join('\n');

const batchState = {
  running: false,
  paused: false,
  scope: 'pending',   // 'pending' | 'ai' | 'pending_and_ai' | 'split_masters' | 'all'
  done: 0,
  target: 0,
  ok: 0,
  propagatedParts: 0,
  errors: 0,
  currentTitle: '',
  statusMsg: '',
  activeInstance: 'free',
  activeModelId: 'gemini-3.5-flash-lite',
  sessionTokens: 0,
  recentLogs: []
};

let activeBgTask = null;
const batchListeners = new Set();

function notifyBatchListeners() {
  const snap = getLibraryAiBatchState();
  for (const fn of batchListeners) {
    try {
      fn(snap);
    } catch (err) {
      // ignora falha de assinante
    }
  }
}

export function getLibraryAiBatchState() {
  return {
    ...batchState,
    recentLogs: batchState.recentLogs.slice()
  };
}

export function subscribeLibraryAiBatch(fn) {
  if (typeof fn !== 'function') return () => {};
  batchListeners.add(fn);
  try {
    fn(getLibraryAiBatchState());
  } catch (err) {
    // ignora
  }
  return () => batchListeners.delete(fn);
}

function pushBatchLog({ ok = true, title = '', detail = '' } = {}) {
  const prefix = ok ? '✓' : '✗';
  const text = `${prefix} ${title}${detail ? `: ${detail}` : ''}`;
  batchState.recentLogs.unshift({
    ok: Boolean(ok),
    err: !ok,
    title: String(title || ''),
    detail: String(detail || ''),
    text
  });
  if (batchState.recentLogs.length > 30) {
    batchState.recentLogs.length = 30;
  }
}

function sleepSimple(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function getParentFolderPath(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/').trim();
  const idx = clean.lastIndexOf('/');
  return idx > 0 ? clean.slice(0, idx) : '';
}

function buildSiblingBucketKey(folderPath, categoryPath) {
  return `${String(folderPath || '').toLowerCase()}||${String(categoryPath || '').trim().toLowerCase()}`;
}

function isRealAuthor(val) {
  const s = String(val || '').trim();
  return Boolean(s && !PLACEHOLDER_AUTHOR_RE.test(s));
}

function isRealPublisher(val) {
  const s = String(val || '').trim();
  return Boolean(s && !PLACEHOLDER_PUBLISHER_RE.test(s));
}

function isGenericTitle(raw) {
  const cleaned = String(raw || '')
    .replace(/\.(?:pdf|epub|docx?|txt)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length <= 2) return true;
  if (/^[\d\s._\-–—/()[\]#]+$/.test(cleaned)) return true;
  if (/^[0-9a-f]{8,}$/i.test(cleaned.replace(/[-_\s]/g, ''))) return true;
  if (GENERIC_TITLE_BASE_RE.test(cleaned)) return true;
  if (/^(?:camscanner|adobe\s+scan|img|dsc|screenshot|scan)[\s._\-0-9]+$/i.test(cleaned)) return true;
  return false;
}

function buildContentFallbackTitle(book, acc, excerpts = []) {
  for (const chunk of excerpts) {
    const lines = String(chunk || '').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.replace(/\s+/g, ' ').trim();
      if (line.length < 8 || line.length > 105) continue;
      if (!/[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/.test(line)) continue;
      if (/^(?:p[aá]gina|page|cap[ií]tulo|chapter|sum[aá]rio|contents?|indice|[ií]ndice|\d+)\b/i.test(line)) continue;
      if (isGenericTitle(line)) continue;
      return line.replace(/[.:;,\s]+$/, '').trim();
    }
  }

  const subjectFirst = String(acc.subject || '').split(';')[0].trim();
  const genreFirst = String(acc.bookGenre || '').split(';')[0].trim();
  if (subjectFirst && genreFirst && subjectFirst.toLowerCase() !== genreFirst.toLowerCase()) {
    return `${genreFirst} — ${subjectFirst}`;
  }
  if (subjectFirst) return `Estudo sobre ${subjectFirst}`;
  if (genreFirst) return genreFirst;
  return String((book && book.title) || (book && book.fileName) || 'Documento catalogado').trim();
}

function scoreMetadataRichness(b) {
  if (!b || typeof b !== 'object') return 0;
  let score = 0;
  if (isRealAuthor(b.author)) score += 3;
  if (isRealPublisher(b.publisher)) score += 2;
  if (Number(b.pubYear) > 0) score += 2;
  if (b.bookGenre) score += 1;
  if (b.subject) score += 1;
  if (b.metaSource === 'human') score += 2;
  else if (b.metaSource === 'ai') score += 1;
  return score;
}

function isMasterMetadataTrustworthy(master) {
  if (!master || typeof master !== 'object') return false;
  if (master.metaSource === 'human' && (master.title || isRealAuthor(master.author) || master.bookGenre)) {
    return true;
  }
  const hasAuthor = isRealAuthor(master.author);
  const hasPub = isRealPublisher(master.publisher);
  const hasYear = Number(master.pubYear) > 0;
  const hasGenreSub = Boolean(master.bookGenre && master.subject);
  return Boolean(
    (hasAuthor && (hasPub || hasYear || hasGenreSub)) ||
    (hasPub && hasYear && hasGenreSub)
  );
}

async function fetchBookByIdInFolder(bookId, folderPath = '', categoryPath = '') {
  const targetId = Number(bookId) || 0;
  if (!targetId) return null;

  try {
    const res = await queryLibraryBooks({
      tab: 'all',
      folderPath: String(folderPath || ''),
      categoryPath: String(categoryPath || ''),
      includeSubgroups: false,
      metaStatus: 'all',
      limit: 200,
      offset: 0
    });
    const items = Array.isArray(res && res.items) ? res.items : [];
    const hit = items.find((b) => b && Number(b.id) === targetId);
    if (hit) return hit;
  } catch (err) { /* tenta fallback sem categoria */ }

  if (categoryPath) {
    try {
      const res2 = await queryLibraryBooks({
        tab: 'all',
        folderPath: String(folderPath || ''),
        categoryPath: '',
        includeSubgroups: true,
        metaStatus: 'all',
        limit: 200,
        offset: 0
      });
      const items2 = Array.isArray(res2 && res2.items) ? res2.items : [];
      return items2.find((b) => b && Number(b.id) === targetId) || null;
    } catch (err) { /* noop */ }
  }
  return null;
}

/**
 * Busca arquivos irmãos já catalogados na mesma pasta e no mesmo grupo/subgrupo Pessoal
 * para dar contexto de obras divididas (66 livros da Bíblia, letras A-Z, volumes etc.).
 */
async function fetchCatalogedSiblings(book, sessionSiblingsMap = null, splitInfo = null) {
  const folderPath = getParentFolderPath(book && book.path);
  const categoryPath = String((book && book.categoryPath) || '').trim();
  if (!folderPath && !categoryPath) return [];

  const byId = new Map();
  const bucketKey = buildSiblingBucketKey(folderPath, categoryPath);

  if (sessionSiblingsMap && sessionSiblingsMap.has(bucketKey)) {
    for (const sb of sessionSiblingsMap.get(bucketKey)) {
      if (sb && sb.id !== book.id) byId.set(sb.id, sb);
    }
  }

  if (splitInfo && splitInfo.role === 'part' && splitInfo.masterBookId && !byId.has(splitInfo.masterBookId)) {
    const masterBook = await fetchBookByIdInFolder(splitInfo.masterBookId, folderPath, categoryPath);
    if (masterBook && scoreMetadataRichness(masterBook) >= 3) {
      byId.set(masterBook.id, masterBook);
    }
  }

  try {
    const res = await queryLibraryBooks({
      tab: 'all',
      folderPath,
      categoryPath,
      includeSubgroups: false,
      metaStatus: 'organized',
      sortBy: 'title',
      limit: 30,
      offset: 0
    });
    const items = Array.isArray(res && res.items) ? res.items : [];
    for (const it of items) {
      if (!it || it.id === book.id) continue;
      if (folderPath && getParentFolderPath(it.path).toLowerCase() !== folderPath.toLowerCase()) continue;
      if (scoreMetadataRichness(it) >= 3) {
        byId.set(it.id, it);
      }
    }
  } catch (err) {
    // Segue com eventuais irmãos já catalogados na sessão
  }

  const masterId = splitInfo && splitInfo.masterBookId ? Number(splitInfo.masterBookId) : 0;
  return Array.from(byId.values())
    .sort((a, b) => {
      if (masterId) {
        if (Number(a.id) === masterId) return -1;
        if (Number(b.id) === masterId) return 1;
      }
      return scoreMetadataRichness(b) - scoreMetadataRichness(a);
    })
    .slice(0, 6);
}

function buildSiblingsContextLines(siblings, categoryPath) {
  if (!Array.isArray(siblings) || !siblings.length) return [];
  const lines = [
    `--- ARQUIVOS IRMÃOS JÁ CATALOGADOS NA MESMA PASTA${categoryPath ? ` E MESMO GRUPO PESSOAL ("${categoryPath}")` : ''} ---`,
    'Se este arquivo for parte da mesma obra dividida (ex.: livro bíblico, letra A-Z ou volume), herde autor, editora, gênero, assunto e ano do irmão abaixo e indique a parte no título:'
  ];
  for (let i = 0; i < siblings.length; i++) {
    const s = siblings[i];
    const parts = [
      `Arquivo: ${s.fileName || ''}`,
      `Título: ${s.title || ''}`,
      isRealAuthor(s.author) ? `Autor: ${s.author}` : '',
      s.bookGenre ? `Gênero: ${s.bookGenre}` : '',
      s.subject ? `Assunto: ${s.subject}` : '',
      isRealPublisher(s.publisher) ? `Editora: ${s.publisher}` : '',
      Number(s.pubYear) > 0 ? `Ano: ${s.pubYear}` : ''
    ].filter(Boolean);
    lines.push(`${i + 1}. ${parts.join(' | ')}`);
  }
  return lines;
}

function parseJsonFromAiReply(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const stripped = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(stripped);
  } catch (err) {
    // Tenta extrair o primeiro objeto JSON balanceado da resposta
  }

  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(stripped.slice(start, end + 1));
    } catch (err) {
      return null;
    }
  }
  return null;
}

function cleanAiField(val, maxLen = 180) {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (/^(null|none|n\/a|desconhecido|unknown|n[aã]o\s+informad[oa]|sem\s+g[eê]nero|sem\s+assunto|sem\s+editora|sem\s+data|sem\s+autor|an[oô]nimo|anonymous|-|—)$/i.test(s)) {
    return '';
  }
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function cleanAiMultiField(val, maxLen = 180) {
  const raw = cleanAiField(val, maxLen * 2);
  if (!raw) return '';
  const parts = raw.split(/[;\r\n]+/);
  const unique = [];
  const seen = new Set();
  for (const p of parts) {
    const t = p.replace(/\s+/g, ' ').trim();
    const low = t.toLowerCase();
    if (t && !seen.has(low)) {
      seen.add(low);
      unique.push(t);
    }
  }
  const joined = unique.slice(0, 3).join('; ');
  return joined.length > maxLen ? joined.slice(0, maxLen).trim() : joined;
}

function cleanAiYear(val) {
  if (val === null || val === undefined) return 0;
  const match = String(val).match(/\b(1[4-9]\d{2}|20[0-3]\d)\b/);
  if (!match) return 0;
  const yr = Number(match[1]);
  return (yr >= 1450 && yr <= 2035) ? yr : 0;
}

function buildModelCascade(selectedModelId, fallbackCascade) {
  const validIds = FREE_TIER_MODELS.map((m) => m.id);
  const primary = validIds.includes(selectedModelId) ? selectedModelId : 'gemini-3.5-flash-lite';
  if (!fallbackCascade) return [primary];
  const order = [primary, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
  const unique = [];
  for (const id of order) {
    if (validIds.includes(id) && !unique.includes(id)) unique.push(id);
  }
  return unique;
}

function buildProgressiveWaves(maxPages) {
  const cap = Math.max(1, Math.min(7, Math.trunc(Number(maxPages) || 7)));
  const plan = [
    { startPage: 1, endPage: 2 },
    { startPage: 3, endPage: 4 },
    { startPage: 5, endPage: 7 }
  ];
  const out = [];
  for (const w of plan) {
    if (w.startPage > cap) break;
    out.push({
      startPage: w.startPage,
      endPage: Math.min(w.endPage, cap)
    });
  }
  return out;
}

function hasAllCoreFields(acc) {
  return Boolean(
    acc.title &&
    !isGenericTitle(acc.title) &&
    isRealAuthor(acc.author) &&
    acc.bookGenre &&
    acc.subject &&
    isRealPublisher(acc.publisher) &&
    Number(acc.pubYear) > 0
  );
}

function listMissingCoreFields(acc) {
  const missing = [];
  if (!acc.title || isGenericTitle(acc.title)) missing.push('título descritivo pelo conteúdo');
  if (!isRealAuthor(acc.author)) missing.push('autor');
  if (!acc.bookGenre) missing.push('gênero');
  if (!acc.subject) missing.push('assunto');
  if (!isRealPublisher(acc.publisher)) missing.push('editora');
  if (!acc.pubYear || Number(acc.pubYear) <= 0) missing.push('ano');
  return missing;
}

function createWaveTimeoutSignal(parentSignal, timeoutMs = AI_WAVE_TIMEOUT_MS) {
  if (typeof AbortController === 'undefined') {
    return { signal: parentSignal, isTimedOut: () => false, cleanup: () => {} };
  }
  const ctrl = new AbortController();
  let timedOut = false;
  let timer = null;
  const onParentAbort = () => {
    try { ctrl.abort(); } catch (err) { /* noop */ }
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      ctrl.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  if (!ctrl.signal.aborted && timeoutMs > 0) {
    timer = window.setTimeout(() => {
      timedOut = true;
      try { ctrl.abort(); } catch (err) { /* noop */ }
    }, timeoutMs);
  }
  return {
    signal: ctrl.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      if (parentSignal) {
        try { parentSignal.removeEventListener('abort', onParentAbort); } catch (err) { /* noop */ }
      }
    }
  };
}

async function callAiWave(parts, { modelId, signal }) {
  const cfg = getGeminiConfig();
  const cascade = buildModelCascade(modelId, cfg.fallbackCascade !== false);
  let lastErr = null;

  for (let i = 0; i < cascade.length; i++) {
    const candidateModel = cascade[i];
    const reqSig = createWaveTimeoutSignal(signal, AI_WAVE_TIMEOUT_MS);
    try {
      const res = await callGeminiGenerateContent({
        modelId: candidateModel,
        systemInstruction: SYSTEM_PROMPT,
        contents: [{ role: 'user', parts }],
        thinkingLevel: 'LOW',
        maxOutputTokens: 1024,
        taskKind: 'background',
        callerSource: 'library_organizer',
        signal: reqSig.signal
      });
      reqSig.cleanup();
      return res;
    } catch (err) {
      const wasTimeout = reqSig.isTimedOut() && !(signal && signal.aborted);
      reqSig.cleanup();
      lastErr = err;

      if (signal && signal.aborted) {
        throw new GeminiApiError('Varredura interrompida.', { code: 'ABORTED' });
      }
      if (wasTimeout) {
        if (i < cascade.length - 1) continue;
        const tErr = new Error('Tempo limite ao consultar a IA para este livro.');
        tErr.code = 'TIMEOUT';
        throw tErr;
      }
      if (err && (err.code === 'ABORTED' || err.code === 'NO_API_KEY' || err.code === 'PRO_BUDGET_REACHED' || err.status === 400 || err.status === 403)) {
        throw err;
      }
      const canFallback = err && (err.status === 429 || err.status === 404 || err.status >= 500);
      if (!canFallback || i === cascade.length - 1) {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Sem resposta da IA.');
}

async function tryBuildOfflineInheritResult(book, splitInfo, masterBook, modelId) {
  if (!masterBook || !isMasterMetadataTrustworthy(masterBook)) return null;
  const nextTitle = buildSplitPartTitle(
    masterBook.title || splitInfo.baseTitleHint || book.title,
    splitInfo.partLabel,
    splitInfo.partKind
  );
  const finalAuthor = isRealAuthor(masterBook.author) ? masterBook.author : 'Anônimo';
  const finalPublisher = isRealPublisher(masterBook.publisher) ? masterBook.publisher : 'Sem editora';
  const finalPubYear = Number(masterBook.pubYear) > 0 ? Number(masterBook.pubYear) : -1;
  const metaAiNote = `PDF dividido (off-line) • Herdado da matriz "${masterBook.fileName || masterBook.title}" • Parte: ${splitInfo.partLabel || book.fileName}`;

  await updateLibraryBookMeta(book.id, {
    title: nextTitle,
    author: finalAuthor,
    bookGenre: masterBook.bookGenre || '',
    subject: masterBook.subject || '',
    publisher: finalPublisher,
    pubYear: finalPubYear,
    metaSource: 'ai',
    metaAiNote
  });

  return {
    modelId,
    instance: 'offline',
    usedFailover: false,
    failoverReason: '',
    tokensUsed: 0,
    pagesRead: 0,
    propagatedParts: 0,
    inheritedOffline: true,
    updated: {
      title: nextTitle,
      author: finalAuthor,
      bookGenre: masterBook.bookGenre || '',
      subject: masterBook.subject || '',
      publisher: finalPublisher,
      pubYear: finalPubYear,
      metaSource: 'ai',
      metaAiNote
    }
  };
}

export async function analyzeSingleBookWithAi(book, {
  modelId = 'gemini-3.5-flash-lite',
  maxPages = 7,
  signal = null,
  onWaveStatus = null,
  waitIfPaused = null,
  sessionSiblingsMap = null,
  propagateToSplitParts = true,
  overwriteHumanParts = false,
  allowOfflineSplitInherit = true,
  allowAutoResolveMaster = true,
  ensureFolderPreAnalysis = true
} = {}) {
  // Antes da catalogação IA de um PDF avulso, garante que sua pasta já foi pré-analisada off-line
  if (ensureFolderPreAnalysis && book && String(book.format || '').toLowerCase() === 'pdf') {
    try {
      await ensureSplitPdfMapForBooks([book], {
        signal,
        waitIfPaused,
        overwriteAiParts: false
      });
    } catch (err) {
      // Contingência: segue normalmente se a pré-análise rápida falhar
    }
  }

  const splitInfo = getSplitInfoForBook(book && book.id);
  const folderPath = getParentFolderPath(book && book.path);
  const categoryPath = String((book && book.categoryPath) || '').trim();

  // Caminho rápido off-line (0 tokens): se o livro é parte de um PDF dividido artificialmente
  if (allowOfflineSplitInherit && splitInfo && splitInfo.role === 'part' && splitInfo.masterBookId) {
    let masterBook = null;
    const bKey = buildSiblingBucketKey(folderPath, categoryPath);
    if (sessionSiblingsMap && sessionSiblingsMap.has(bKey)) {
      masterBook = sessionSiblingsMap.get(bKey).find((x) => x && Number(x.id) === Number(splitInfo.masterBookId)) || null;
    }
    if (!masterBook) {
      masterBook = await fetchBookByIdInFolder(splitInfo.masterBookId, folderPath, categoryPath);
    }

    // 1) Se a matriz já tem dados confiáveis, herda direto off-line (0 tokens)
    const directInherit = await tryBuildOfflineInheritResult(book, splitInfo, masterBook, modelId);
    if (directInherit) return directInherit;

    // 2) Contingência inteligente: se o usuário pediu para catalogar uma parte sem capa,
    //    mas a matriz existe na mesma pasta e ainda não foi catalogada, cataloga a MATRIZ primeiro
    //    (que tem a capa e ficha!) e herda os dados dela sem ler a parte sem capa na IA!
    if (allowAutoResolveMaster && masterBook && Number(masterBook.id) !== Number(book.id)) {
      if (typeof onWaveStatus === 'function') {
        onWaveStatus(`Analisando parte com capa ("${masterBook.fileName || masterBook.title}") primeiro...`);
      }
      try {
        const masterRes = await analyzeSingleBookWithAi(masterBook, {
          modelId,
          maxPages,
          signal,
          onWaveStatus,
          waitIfPaused,
          sessionSiblingsMap,
          propagateToSplitParts: true,
          overwriteHumanParts,
          allowOfflineSplitInherit: false,
          allowAutoResolveMaster: false,
          ensureFolderPreAnalysis: false
        });
        if (masterRes && masterRes.updated) {
          const mergedMaster = { ...masterBook, ...masterRes.updated };
          const inheritedAfterMaster = await tryBuildOfflineInheritResult(book, splitInfo, mergedMaster, modelId);
          if (inheritedAfterMaster) {
            return {
              ...inheritedAfterMaster,
              tokensUsed: Number(masterRes.tokensUsed) || 0,
              pagesRead: Number(masterRes.pagesRead) || 0,
              propagatedParts: Number(masterRes.propagatedParts) || 0,
              instance: masterRes.instance || 'free',
              modelId: masterRes.modelId || modelId
            };
          }
        }
      } catch (err) {
        if (err && err.code === 'ABORTED') throw err;
        // Contingência: se a matriz falhar (ex.: arquivo removido/corrompido), segue analisando esta parte
      }
    }
  }

  const waves = buildProgressiveWaves(maxPages);
  const siblings = await fetchCatalogedSiblings(book, sessionSiblingsMap, splitInfo);
  const siblingLines = buildSiblingsContextLines(siblings, categoryPath);
  const origTitleIsGeneric = isGenericTitle(book.title) || isGenericTitle(book.fileName);

  const acc = {
    title: '',
    author: '',
    bookGenre: '',
    subject: '',
    publisher: '',
    pubYear: 0,
    inheritedFromSibling: false,
    confidence: '',
    note: ''
  };

  const collectedExcerpts = [];
  let totalTokensUsed = 0;
  let lastModelId = modelId;
  let lastInstance = 'free';
  let usedFailover = false;
  let failoverReason = '';
  let pagesRead = 0;
  let totalBookPages = Math.max(0, Number(book && book.totalPages) || 0);
  let usedTailException = false;
  let gotValidResponse = false;

  for (let wIdx = 0; wIdx < waves.length; wIdx++) {
    if (typeof waitIfPaused === 'function') await waitIfPaused();
    if (signal && signal.aborted) {
      throw new GeminiApiError('Varredura interrompida.', { code: 'ABORTED' });
    }

    const wave = waves[wIdx];
    if (typeof onWaveStatus === 'function') {
      onWaveStatus(`Lendo págs. ${wave.startPage}–${wave.endPage}...`);
    }

    const inspected = await inspectLibraryBookForAi(book.path, book.format, {
      startPage: wave.startPage,
      endPage: wave.endPage
    });

    if (typeof waitIfPaused === 'function') await waitIfPaused();
    if (signal && signal.aborted) {
      throw new GeminiApiError('Varredura interrompida.', { code: 'ABORTED' });
    }

    const waveImages = Array.isArray(inspected.pageImages) ? inspected.pageImages : [];
    const waveText = String(inspected.textExcerpt || '').trim();
    if (waveText) collectedExcerpts.push(waveText);

    const endRead = Number(inspected.endPage) || 0;
    if (endRead > pagesRead) pagesRead = endRead;
    if (Number(inspected.pageCount) > totalBookPages) {
      totalBookPages = Number(inspected.pageCount);
    }

    if (wIdx > 0 && !waveText && !waveImages.length) {
      break;
    }

    const splitHintLine = splitInfo
      ? (splitInfo.role === 'master'
          ? `ATENÇÃO (OBRA DIVIDIDA — ARQUIVO MATRIZ): este PDF foi identificado off-line como o arquivo principal que contém as informações editoriais de uma obra dividida em ${(splitInfo.partsCount || 0) + 1} partes na mesma pasta (obra provável: "${splitInfo.baseTitleHint || ''}"). Extraia com rigor os 6 campos da obra principal para que sejam propagados às demais partes.`
          : `ATENÇÃO (OBRA DIVIDIDA — PARTE "${splitInfo.partLabel || ''}"): este PDF faz parte da mesma obra dividida que "${splitInfo.baseTitleHint || ''}". Herde os dados da obra principal e mantenha a identificação da parte "${splitInfo.partLabel || ''}" no título.`)
      : '';

    const lines = [
      `Faixa atual lida: páginas/seções ${wave.startPage} até ${Math.max(wave.startPage, endRead || wave.endPage)} (limite máximo: ${maxPages})`,
      `Título atual no catálogo: ${book.title || ''}`,
      origTitleIsGeneric
        ? 'ATENÇÃO: O título/nome do arquivo atual é GENÉRICO. Crie obrigatoriamente um título claro e fiel ao conteúdo real das páginas (nunca repita "Documento 1", "Scan" ou similares).'
        : '',
      splitHintLine,
      `Nome do arquivo: ${inspected.fileName || book.fileName || ''}`,
      `Pasta do arquivo: ${inspected.parentPath || folderPath}`,
      categoryPath ? `Classificação Pessoal (somente referência/pista, NUNCA alterar): ${categoryPath}` : '',
      `Formato: ${(inspected.format || book.format || '').toUpperCase()}`
    ].filter(Boolean);

    if (wIdx === 0) {
      lines.push(
        `Metadado título interno: ${inspected.metaTitle || ''}`,
        `Metadado autor interno: ${inspected.metaAuthor || ''}`,
        `Metadado assunto interno: ${inspected.metaSubject || ''}`,
        `Metadado editora interno: ${inspected.metaPublisher || ''}`,
        `Metadado data interno: ${inspected.metaDate || ''}`
      );
      if (inspected.metaDescription) {
        lines.push(`Descrição interna: ${inspected.metaDescription}`);
      }
      if (siblingLines.length) {
        lines.push(...siblingLines);
      }
    } else {
      const missingNow = listMissingCoreFields(acc);
      lines.push(
        '--- DADOS JÁ ENCONTRADOS NAS PÁGINAS ANTERIORES (mantenha se corretos e complete/corrija o que faltar) ---',
        `Título parcial: ${acc.title || book.title || ''}`,
        `Autor parcial: ${acc.author || '(faltando)'}`,
        `Gênero parcial: ${acc.bookGenre || '(faltando)'}`,
        `Assunto parcial: ${acc.subject || '(faltando)'}`,
        `Editora parcial: ${acc.publisher || '(faltando)'}`,
        `Ano parcial: ${acc.pubYear > 0 ? acc.pubYear : '(faltando)'}`,
        `Campos prioritários ainda faltando: ${missingNow.join(', ') || 'revisão final'}`
      );
    }

    if (waveText) {
      lines.push('--- TEXTO DESTA FAIXA DE PÁGINAS ---');
      lines.push(waveText);
    } else if (waveImages.length) {
      lines.push(`Analise as ${waveImages.length} imagens anexadas (páginas ${wave.startPage}–${endRead || wave.endPage}) procurando título oficial (ou criando um título fiel pelo conteúdo se o nome for genérico), autor, gênero, assunto, editora e ano.`);
    }

    const parts = [{ text: lines.join('\n') }];
    for (const img of waveImages) {
      if (img && img.data) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.data
          }
        });
      }
    }

    const aiRes = await callAiWave(parts, { modelId, signal });
    lastModelId = aiRes.modelId || lastModelId;
    lastInstance = aiRes.instance || lastInstance;
    if (aiRes.usedFailover) {
      usedFailover = true;
      failoverReason = aiRes.failoverReason || failoverReason;
    }

    const usage = aiRes.usageMetadata || {};
    totalTokensUsed += Number(usage.totalTokenCount) ||
      ((Number(usage.promptTokenCount) || 0) + (Number(usage.candidatesTokenCount) || 0));

    const parsed = parseJsonFromAiReply(aiRes.text);
    if (!parsed || typeof parsed !== 'object') {
      if (!gotValidResponse && wIdx === waves.length - 1) {
        throw new Error('A IA não retornou um JSON válido para este livro.');
      }
      if (!inspected.hasMorePages) break;
      continue;
    }

    gotValidResponse = true;

    const pTitle = cleanAiField(parsed.title, 220);
    const pAuthor = cleanAiField(parsed.author, 180);
    const pGenre = cleanAiMultiField(parsed.bookGenre, 140);
    const pSubject = cleanAiMultiField(parsed.subject, 180);
    const pPublisher = cleanAiField(parsed.publisher, 140);
    const pYear = cleanAiYear(parsed.pubYear);
    const pConf = cleanAiField(parsed.confidence, 20);
    const pNote = cleanAiField(parsed.note, 160);

    if (pTitle && (!isGenericTitle(pTitle) || !acc.title)) {
      acc.title = pTitle;
    }
    if (isRealAuthor(pAuthor)) acc.author = pAuthor;
    if (pGenre) acc.bookGenre = pGenre;
    if (pSubject) acc.subject = pSubject;
    if (isRealPublisher(pPublisher)) acc.publisher = pPublisher;
    if (pYear > 0) acc.pubYear = pYear;
    if (parsed.inheritedFromSibling === true) acc.inheritedFromSibling = true;
    if (pConf) acc.confidence = pConf;
    if (pNote) acc.note = pNote;

    const titleResolved = Boolean(acc.title && !isGenericTitle(acc.title));
    const allFound = hasAllCoreFields(acc);
    const aiWantsMore = parsed.needMorePages === true;
    const hasCoreWithoutPubYear = Boolean(
      titleResolved &&
      isRealAuthor(acc.author) &&
      acc.bookGenre &&
      acc.subject &&
      !aiWantsMore
    );

    if (allFound || hasCoreWithoutPubYear || !inspected.hasMorePages) {
      break;
    }

    if (wIdx < waves.length - 1 && !signal?.aborted) {
      await sleepSimple(WAVE_DELAY_MS, signal);
    }
  }

  // EXCEÇÃO: alguns livros trazem a ficha catalográfica / colofão (autor, editora, ano) apenas no FINAL do livro.
  // Só roda se ainda faltar algum dado essencial após as páginas iniciais E houver texto editorial real nas últimas 2 páginas.
  const stillMissingForTail = !isRealAuthor(acc.author) || !isRealPublisher(acc.publisher) || !acc.pubYear || isGenericTitle(acc.title);
  const isPdfBook = String((book && book.format) || '').toLowerCase() === 'pdf';
  if (
    stillMissingForTail &&
    isPdfBook &&
    totalBookPages > Math.max(pagesRead + 1, 7) &&
    isPdfOfflineOcrAvailable() &&
    !(signal && signal.aborted)
  ) {
    try {
      if (typeof waitIfPaused === 'function') await waitIfPaused();
      const tailStart = Math.max(pagesRead + 1, totalBookPages - 1);
      if (typeof onWaveStatus === 'function') {
        onWaveStatus(`Verificando final do livro (exceção: págs. ${tailStart}–${totalBookPages})...`);
      }

      let tailRes = await extractPdfTextPages(book.path, {
        startPage: tailStart,
        endPage: totalBookPages,
        useOcrFallback: false,
        ocrMaxWidth: 1024
      });
      let tailText = String((tailRes && tailRes.text) || '').trim();
      if (tailText.replace(/\s+/g, '').length < 30) {
        tailRes = await extractPdfTextPages(book.path, {
          startPage: tailStart,
          endPage: totalBookPages,
          useOcrFallback: true,
          ocrMaxWidth: 1024
        });
        tailText = String((tailRes && tailRes.text) || '').trim();
      }

      if (tailText && TAIL_EDITORIAL_HINT_RE.test(tailText)) {
        collectedExcerpts.push(tailText);
        const missingTailFields = listMissingCoreFields(acc);
        const tailPrompt = [
          `EXCEÇÃO — FINAL DO LIVRO (colofão / ficha catalográfica final): páginas ${tailStart} até ${totalBookPages} de ${totalBookPages}.`,
          `Título parcial já obtido: ${acc.title || book.title || ''}`,
          `Autor parcial: ${acc.author || '(faltando)'}`,
          `Gênero parcial: ${acc.bookGenre || '(faltando)'}`,
          `Assunto parcial: ${acc.subject || '(faltando)'}`,
          `Editora parcial: ${acc.publisher || '(faltando)'}`,
          `Ano parcial: ${acc.pubYear > 0 ? acc.pubYear : '(faltando)'}`,
          `Complete APENAS o que ainda falta (${missingTailFields.join(', ')}) mantendo o que já estava correto.`,
          '--- TEXTO DAS ÚLTIMAS PÁGINAS ---',
          tailText.slice(0, 4500)
        ].join('\n');

        const tailAiRes = await callAiWave([{ text: tailPrompt }], { modelId, signal });
        lastModelId = tailAiRes.modelId || lastModelId;
        lastInstance = tailAiRes.instance || lastInstance;
        const tUsage = tailAiRes.usageMetadata || {};
        totalTokensUsed += Number(tUsage.totalTokenCount) ||
          ((Number(tUsage.promptTokenCount) || 0) + (Number(tUsage.candidatesTokenCount) || 0));

        const parsedTail = parseJsonFromAiReply(tailAiRes.text);
        if (parsedTail && typeof parsedTail === 'object') {
          gotValidResponse = true;
          usedTailException = true;
          const tTitle = cleanAiField(parsedTail.title, 220);
          const tAuthor = cleanAiField(parsedTail.author, 180);
          const tGenre = cleanAiMultiField(parsedTail.bookGenre, 140);
          const tSubject = cleanAiMultiField(parsedTail.subject, 180);
          const tPublisher = cleanAiField(parsedTail.publisher, 140);
          const tYear = cleanAiYear(parsedTail.pubYear);
          const tNote = cleanAiField(parsedTail.note, 160);

          if (tTitle && (!acc.title || isGenericTitle(acc.title)) && !isGenericTitle(tTitle)) acc.title = tTitle;
          if (!isRealAuthor(acc.author) && isRealAuthor(tAuthor)) acc.author = tAuthor;
          if (!acc.bookGenre && tGenre) acc.bookGenre = tGenre;
          if (!acc.subject && tSubject) acc.subject = tSubject;
          if (!isRealPublisher(acc.publisher) && isRealPublisher(tPublisher)) acc.publisher = tPublisher;
          if ((!acc.pubYear || acc.pubYear <= 0) && tYear > 0) acc.pubYear = tYear;
          if (tNote && !acc.note) acc.note = tNote;
        }
      }
    } catch (tailErr) {
      if (tailErr && tailErr.code === 'ABORTED') throw tailErr;
      // Contingência: falha na leitura do final do livro nunca impede salvar o que já foi obtido
    }
  }

  if (!gotValidResponse) {
    throw new Error('A IA não conseguiu extrair metadados válidos deste documento.');
  }

  if (acc.inheritedFromSibling && siblings.length) {
    const bestSib = siblings[0];
    if (!isRealAuthor(acc.author) && isRealAuthor(bestSib.author)) acc.author = bestSib.author;
    if (!acc.bookGenre && bestSib.bookGenre) acc.bookGenre = bestSib.bookGenre;
    if (!acc.subject && bestSib.subject) acc.subject = bestSib.subject;
    if (!isRealPublisher(acc.publisher) && isRealPublisher(bestSib.publisher)) acc.publisher = bestSib.publisher;
    if ((!acc.pubYear || acc.pubYear <= 0) && Number(bestSib.pubYear) > 0) acc.pubYear = Number(bestSib.pubYear);
  }

  let finalTitle = acc.title || book.title || '';
  let generatedTitleFromContent = false;
  if (!finalTitle || isGenericTitle(finalTitle)) {
    finalTitle = buildContentFallbackTitle(book, acc, collectedExcerpts);
    generatedTitleFromContent = true;
  } else if (origTitleIsGeneric && finalTitle !== (book.title || '')) {
    generatedTitleFromContent = true;
  }

  // Se for parte/matriz de obra dividida artificialmente (livro bíblico, faixa A-Z ou Parte 1/2),
  // garante o diferenciador da parte no título, mantendo o título-base limpo para propagação às irmãs.
  const rawBaseForPropagation = finalTitle;
  if (
    splitInfo &&
    splitInfo.partLabel &&
    (splitInfo.partKind === 'bible_book' || splitInfo.partKind === 'alpha_range' || splitInfo.partKind === 'part')
  ) {
    finalTitle = buildSplitPartTitle(finalTitle, splitInfo.partLabel, splitInfo.partKind);
  }

  const finalAuthor = isRealAuthor(acc.author) ? acc.author : 'Anônimo';
  const finalPublisher = isRealPublisher(acc.publisher) ? acc.publisher : 'Sem editora';
  const finalPubYear = Number(acc.pubYear) > 0 ? Number(acc.pubYear) : -1;

  const pageTag = pagesRead > 0 ? `Lido até pág. ${pagesRead}` : 'Metadados';
  const metaAiNote = [
    pageTag,
    usedTailException ? 'Colofão/final' : '',
    splitInfo && splitInfo.role === 'master' ? `Matriz (${(splitInfo.partsCount || 0) + 1} partes)` : '',
    generatedTitleFromContent ? 'Título pelo conteúdo' : '',
    acc.inheritedFromSibling ? 'Obra dividida (irmão)' : '',
    acc.confidence ? `Confiança: ${acc.confidence}` : '',
    acc.note
  ].filter(Boolean).join(' • ');

  // Grava apenas os 6 campos permitidos (Título, Autor, Gênero, Assunto, Editora, Ano); Pessoal nunca é enviado
  await updateLibraryBookMeta(book.id, {
    title: finalTitle,
    author: finalAuthor,
    bookGenre: acc.bookGenre,
    subject: acc.subject,
    publisher: finalPublisher,
    pubYear: finalPubYear,
    metaSource: 'ai',
    metaAiNote
  });

  const updatedRecord = {
    ...book,
    title: finalTitle,
    author: finalAuthor,
    bookGenre: acc.bookGenre,
    subject: acc.subject,
    publisher: finalPublisher,
    pubYear: finalPubYear,
    metaSource: 'ai',
    metaAiNote
  };

  if (sessionSiblingsMap && scoreMetadataRichness(updatedRecord) >= 3) {
    const bKey = buildSiblingBucketKey(folderPath, categoryPath);
    if (!sessionSiblingsMap.has(bKey)) sessionSiblingsMap.set(bKey, []);
    const arr = sessionSiblingsMap.get(bKey);
    arr.unshift(updatedRecord);
    if (arr.length > 8) arr.length = 8;
  }

  // Se este livro for a MATRIZ de um PDF dividido, só propaga se a extração obteve dados válidos
  // (contingência: nunca sobrescrever partes filhas com metadados vazios/genéricos).
  let propagatedParts = 0;
  const masterHasUsefulMeta = Boolean(
    isMasterMetadataTrustworthy(updatedRecord) ||
    (rawBaseForPropagation && !isGenericTitle(rawBaseForPropagation) && (acc.bookGenre || acc.subject || isRealAuthor(finalAuthor)))
  );
  if (propagateToSplitParts && splitInfo && splitInfo.role === 'master' && masterHasUsefulMeta) {
    const propRes = await propagateMasterMetadataToParts(
      updatedRecord,
      {
        title: rawBaseForPropagation,
        author: finalAuthor,
        bookGenre: acc.bookGenre,
        subject: acc.subject,
        publisher: finalPublisher,
        pubYear: finalPubYear
      },
      {
        overwriteAiParts: true,
        overwriteHumanParts: Boolean(overwriteHumanParts)
      }
    );
    propagatedParts = Number(propRes && propRes.propagated) || 0;
  }

  return {
    modelId: lastModelId,
    instance: lastInstance,
    usedFailover,
    failoverReason,
    tokensUsed: totalTokensUsed,
    pagesRead,
    propagatedParts,
    inheritedOffline: false,
    updated: {
      title: finalTitle,
      author: finalAuthor,
      bookGenre: acc.bookGenre,
      subject: acc.subject,
      publisher: finalPublisher,
      pubYear: finalPubYear,
      metaSource: 'ai',
      metaAiNote
    }
  };
}

export function pauseLibraryAiBatch() {
  if (!batchState.running || !activeBgTask) return false;
  return pauseBackgroundTask();
}

export function resumeLibraryAiBatch() {
  if (!batchState.running || !activeBgTask) return false;
  return resumeBackgroundTask();
}

export function stopLibraryAiBatch() {
  if (!activeBgTask) return false;
  return stopBackgroundTask();
}

export async function buildBatchQueueForScope({
  scope = 'pending',
  batchSize = 10,
  personalFilter = '',
  searchQuery = ''
} = {}) {
  const cat = String(personalFilter || '').trim();
  const q = String(searchQuery || '').trim();
  const fetchPoolCap = Math.min(400, Math.max(batchSize * 3, 120));
  let candidates = [];

  if (scope === 'split_masters') {
    const snap = getSplitPdfAnalysisSnapshot();
    const masterIds = new Set(
      (snap.clusters || [])
        .map((c) => Number(c && c.masterBookId))
        .filter((id) => id > 0)
    );
    if (!masterIds.size) return [];

    const allRes = await queryLibraryBooks({
      tab: 'all',
      categoryPath: cat,
      includeSubgroups: true,
      format: 'pdf',
      query: q,
      sortBy: 'title',
      metaStatus: 'all',
      limit: 500,
      offset: 0
    });
    const allItems = Array.isArray(allRes && allRes.items) ? allRes.items : [];
    candidates = allItems.filter((b) => b && masterIds.has(Number(b.id)));
    return candidates.slice(0, batchSize);
  }

  if (scope === 'pending_and_ai') {
    const [pendRes, aiRes] = await Promise.all([
      queryLibraryBooks({
        tab: 'all',
        categoryPath: cat,
        includeSubgroups: true,
        query: q,
        sortBy: 'pending_priority',
        metaStatus: 'pending',
        limit: fetchPoolCap,
        offset: 0
      }),
      queryLibraryBooks({
        tab: 'all',
        categoryPath: cat,
        includeSubgroups: true,
        query: q,
        sortBy: 'meta_updated_asc',
        metaStatus: 'ai',
        limit: fetchPoolCap,
        offset: 0
      })
    ]);
    const seen = new Set();
    for (const it of [...(pendRes?.items || []), ...(aiRes?.items || [])]) {
      if (it && !seen.has(it.id)) {
        seen.add(it.id);
        candidates.push(it);
      }
    }
  } else {
    const targetStatus = (scope === 'ai' || scope === 'all') ? scope : 'pending';
    const sortBy = targetStatus === 'pending'
      ? 'pending_priority'
      : 'meta_updated_asc';
    const queryRes = await queryLibraryBooks({
      tab: 'all',
      categoryPath: cat,
      includeSubgroups: true,
      query: q,
      sortBy,
      metaStatus: targetStatus,
      limit: fetchPoolCap,
      offset: 0
    });
    candidates = Array.isArray(queryRes && queryRes.items) ? queryRes.items : [];
  }

  if (!candidates.length) return [];

  // PRÉ-ANÁLISE AUTOMÁTICA ANTES DA CATALOGAÇÃO IA (0 tokens):
  // Garante que qualquer pasta física com PDFs divididos artificialmente já esteja mapeada
  // antes de montar a fila, impedindo a IA de ler partes sem capa!
  try {
    await ensureSplitPdfMapForBooks(candidates, {
      overwriteAiParts: scope === 'ai' || scope === 'pending_and_ai' || scope === 'all'
    });
  } catch (err) {
    appLogger.warn('library-ai', 'Falha na pré-análise automática de partes antes do lote', err);
  }

  // Reordena priorizando matrizes de PDFs divididos e removendo da fila da IA partes cuja matriz já está na fila
  const masters = [];
  const regulars = [];
  const parts = [];
  const masterIdsInPool = new Set();

  for (const b of candidates) {
    const info = getSplitInfoForBook(b.id);
    if (info && info.role === 'master') {
      masters.push(b);
      masterIdsInPool.add(Number(b.id));
    } else if (info && info.role === 'part') {
      parts.push({ book: b, info });
    } else {
      regulars.push(b);
    }
  }

  // Se uma parte entrou no pool mas sua matriz ficou fora, traz a matriz para a frente
  // (ou herda off-line imediatamente se a matriz já estiver catalogada e confiável!)
  const injectedMasterIds = new Set();
  const resolvedOfflinePartIds = new Set();

  for (const pItem of parts) {
    const mId = Number(pItem.info.masterBookId) || 0;
    if (!mId || masterIdsInPool.has(mId)) continue;

    if (!injectedMasterIds.has(mId)) {
      const masterBook = await fetchBookByIdInFolder(mId, pItem.info.folderPath, pItem.info.categoryPath);
      if (masterBook) {
        if (isMasterMetadataTrustworthy(masterBook) && scope === 'pending') {
          // Matriz já está catalogada e confiável: herda off-line direto sem ocupar vaga da IA!
          try {
            await tryBuildOfflineInheritResult(pItem.book, pItem.info, masterBook, 'offline');
            resolvedOfflinePartIds.add(Number(pItem.book.id));
            continue;
          } catch (err) { /* segue fallback */ }
        }
        const shouldReanalyzeMaster =
          scope === 'all' ||
          (scope === 'ai' && masterBook.metaSource === 'ai') ||
          (scope === 'pending_and_ai' && masterBook.metaSource !== 'human') ||
          (scope === 'pending' && !masterBook.metaSource);
        if (shouldReanalyzeMaster) {
          masters.push(masterBook);
          masterIdsInPool.add(mId);
          injectedMasterIds.add(mId);
        }
      }
    }
  }

  // Partes cuja matriz está na fila (ou já herdadas off-line) não entram na fila da IA!
  const orphanParts = parts
    .filter((p) => !masterIdsInPool.has(Number(p.info.masterBookId)) && !resolvedOfflinePartIds.has(Number(p.book.id)))
    .map((p) => p.book);

  const ordered = [...masters, ...regulars, ...orphanParts];
  const dedup = [];
  const seenOut = new Set();
  for (const b of ordered) {
    if (b && !seenOut.has(b.id)) {
      seenOut.add(b.id);
      dedup.push(b);
      if (dedup.length >= batchSize) break;
    }
  }
  return dedup;
}

export async function startLibraryAiBatch({
  limit = 10,
  maxPages = 7,
  modelId = 'gemini-3.5-flash-lite',
  personalFilter = '',
  searchQuery = '',
  scope = 'pending',
  onBookProcessed = null
} = {}) {
  if (batchState.running) return false;
  // Marca já no toque, antes de montar a fila: segundo toque durante
  // a preparação não dispara um lote duplicado.
  batchState.running = true;
  batchState.paused = false;
  batchState.statusMsg = 'Preparando a fila de livros...';
  notifyBatchListeners();

  const validScopes = new Set(['pending', 'ai', 'pending_and_ai', 'split_masters', 'all']);
  const safeScope = validScopes.has(scope) ? scope : 'pending';
  const batchSize = Math.max(1, Math.min(100, Number(limit) || 10));

  let queue;
  try {
    queue = await buildBatchQueueForScope({
      scope: safeScope,
      batchSize,
      personalFilter,
      searchQuery
    });
  } catch (err) {
    batchState.running = false;
    batchState.statusMsg = 'Não foi possível preparar a fila de livros. Tente de novo.';
    notifyBatchListeners();
    eventBus.emit(EVENTS.TOAST, batchState.statusMsg);
    return false;
  }

  if (!queue.length) {
    const emptyMsgs = {
      pending: 'Nenhum livro pendente encontrado para este filtro.',
      ai: 'Nenhum livro analisado pela IA encontrado para refazer neste filtro.',
      pending_and_ai: 'Nenhum livro pendente ou analisado pela IA encontrado neste filtro.',
      split_masters: 'Nenhuma matriz de PDF dividido encontrada. Execute primeiro a Pré-análise Off-line.',
      all: 'Nenhum livro encontrado para este filtro.'
    };
    batchState.running = false;
    batchState.statusMsg = emptyMsgs[safeScope] || 'Nenhum livro encontrado.';
    notifyBatchListeners();
    eventBus.emit(EVENTS.TOAST, emptyMsgs[safeScope] || 'Nenhum livro encontrado.');
    return false;
  }

  const instRes = resolveExecutionInstanceOrder({ taskKind: 'background' });
  const initInst = instRes.order[0] || 'free';
  const sessionSiblingsMap = new Map();
  const alreadyPropagatedPartIds = new Set();

  const scopeTitleMap = {
    pending: 'Organizador IA da Biblioteca',
    ai: 'Refazer Metadados IA (Já Analisados)',
    pending_and_ai: 'Metadados IA (Pendentes + Refazer)',
    split_masters: 'Metadados IA (Matrizes de PDFs Divididos)',
    all: 'Refazer Todos os Metadados IA'
  };

  batchState.running = true;
  batchState.paused = false;
  batchState.scope = safeScope;
  batchState.done = 0;
  batchState.target = queue.length;
  batchState.ok = 0;
  batchState.propagatedParts = 0;
  batchState.errors = 0;
  batchState.currentTitle = '';
  batchState.statusMsg = 'Preparando varredura em segundo plano...';
  batchState.activeInstance = initInst;
  batchState.activeModelId = modelId;
  batchState.sessionTokens = 0;
  batchState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: scopeTitleMap[safeScope] || 'Organizador IA da Biblioteca',
    kind: 'library_organizer',
    instance: initInst,
    modelId,
    total: queue.length,
    detail: 'Você pode fechar esta janela e continuar lendo enquanto a IA organiza.',
    canPause: true,
    onPause: () => {
      batchState.paused = true;
      batchState.statusMsg = 'Pausado pelo usuário (tablet liberado).';
      notifyBatchListeners();
    },
    onResume: () => {
      batchState.paused = false;
      batchState.statusMsg = 'Retomando varredura...';
      notifyBatchListeners();
    },
    onStop: () => {
      batchState.running = false;
      batchState.paused = false;
      batchState.statusMsg = `Parado em ${batchState.done}/${batchState.target} (${batchState.ok} ${Number(batchState.ok)===1?'organizado':'organizados'}${batchState.propagatedParts > 0 ? ` + ${batchState.propagatedParts} partes` : ''}).`;
      batchState.currentTitle = '';
      activeBgTask = null;
      notifyBatchListeners();
    }
  });

  if (bgTask.blocked) {
    batchState.running = false;
    batchState.paused = false;
    batchState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}").`;
    notifyBatchListeners();
    return false;
  }
  activeBgTask = bgTask;
  notifyBatchListeners();

  let failoverNotified = false;
  let fatalStopMsg = '';

  (async () => {
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        if (alreadyPropagatedPartIds.has(Number(book.id))) {
          batchState.done = i + 1;
          notifyBatchListeners();
          continue;
        }

        batchState.currentTitle = book.title || book.fileName || `Livro ${i + 1}`;
        batchState.statusMsg = `Analisando livro ${i + 1} de ${queue.length}...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: batchState.currentTitle,
          detail: batchState.statusMsg
        });
        notifyBatchListeners();

        let result = null;
        let attempt = 0;

        try {
          while (attempt < 2) {
            attempt += 1;
            try {
              result = await analyzeSingleBookWithAi(book, {
                modelId,
                maxPages,
                signal: bgTask.signal,
                waitIfPaused: () => bgTask.waitIfPaused(),
                sessionSiblingsMap,
                propagateToSplitParts: true,
                overwriteHumanParts: safeScope === 'all',
                allowOfflineSplitInherit: true,
                ensureFolderPreAnalysis: false,
                onWaveStatus: (waveMsg) => {
                  batchState.statusMsg = `Livro ${i + 1}/${queue.length} • ${waveMsg}`;
                  bgTask.update({ detail: batchState.statusMsg });
                  notifyBatchListeners();
                }
              });
              break;
            } catch (err) {
              if (err && err.code === 'ABORTED') throw err;
              if (err && err.status === 429 && attempt < 2) {
                const waitSec = Math.max(25, Math.min(90, Number(err.retryAfterSec) || 35));
                batchState.statusMsg = `Limite 429 — aguardando ${waitSec}s antes de continuar...`;
                notifyBatchListeners();
                await bgTask.sleepWithControls(waitSec * 1000, {
                  cooldownReason: `Limite temporário da API (429). Retomando automaticamente em ${waitSec}s.`
                });
                continue;
              }
              throw err;
            }
          }

          if (result) {
            batchState.ok += 1;
            batchState.propagatedParts += Number(result.propagatedParts) || 0;
            batchState.sessionTokens += Number(result.tokensUsed) || 0;
            if (!result.inheritedOffline) {
              batchState.activeInstance = result.instance || batchState.activeInstance;
              batchState.activeModelId = result.modelId || batchState.activeModelId;
            }

            // Registra partes já propagadas por esta matriz para não gastar chamadas duplicadas
            const sInfo = getSplitInfoForBook(book.id);
            if (sInfo && sInfo.role === 'master' && sInfo.clusterId) {
              const cl = getSplitClusterById(sInfo.clusterId);
              if (cl && Array.isArray(cl.parts)) {
                for (const pt of cl.parts) {
                  if (pt && pt.bookId) alreadyPropagatedPartIds.add(Number(pt.bookId));
                }
              }
            }

            if (result.usedFailover && !failoverNotified) {
              failoverNotified = true;
              eventBus.emit(EVENTS.TOAST, result.failoverReason || 'Failover automático: continuando na Instância Free Tier.');
            }

            const yearTxt = result.updated.pubYear > 0
              ? String(result.updated.pubYear)
              : (result.updated.pubYear === -1 ? 'Sem data' : '');

            const instTag = result.inheritedOffline
              ? 'Off-line (matriz)'
              : (result.instance === 'pro' ? 'Pro' : 'Free');

            const resumo = [
              instTag,
              result.pagesRead > 0 ? `pág. ${result.pagesRead}` : '',
              result.propagatedParts > 0 ? `+${result.propagatedParts} partes` : '',
              result.updated.author || '',
              result.updated.bookGenre || '',
              result.updated.publisher || '',
              yearTxt
            ].filter(Boolean).join(' • ') || 'Revisado pela IA';

            pushBatchLog({
              ok: true,
              title: result.updated.title || book.title,
              detail: resumo
            });

            if (typeof onBookProcessed === 'function') {
              try { onBookProcessed(book, result); } catch (e) { /* noop */ }
            }
          }
        } catch (bookErr) {
          if (bookErr && bookErr.code === 'ABORTED') throw bookErr;
          batchState.errors += 1;
          const msg = (bookErr && bookErr.message) || 'Falha ao analisar livro.';
          appLogger.warn('library-ai', `${book.title || book.fileName}: ${msg}`);
          pushBatchLog({
            ok: false,
            title: book.title || book.fileName || `Livro ${i + 1}`,
            detail: msg
          });

          const isFatal = Boolean(
            bookErr && (
              bookErr.code === 'NO_API_KEY' ||
              bookErr.code === 'PRO_BUDGET_REACHED' ||
              bookErr.status === 400 ||
              bookErr.status === 403
            )
          );
          if (isFatal) {
            fatalStopMsg = `Interrompido: ${msg}`;
            batchState.done = i + 1;
            break;
          }
        }

        batchState.done = i + 1;
        bgTask.update({
          done: batchState.done,
          instance: batchState.activeInstance,
          modelId: batchState.activeModelId,
          addTokens: result ? (result.tokensUsed || 0) : 0,
          detail: `${batchState.ok} ${Number(batchState.ok)===1?'organizado':'organizados'}${batchState.propagatedParts > 0 ? ` (+${batchState.propagatedParts} partes)` : ''} • ${batchState.errors} ${Number(batchState.errors)===1?'erro':'erros'}`
        });
        notifyBatchListeners();

        // Não aplica espera RPM quando o item foi resolvido off-line (0 tokens)
        if (i < queue.length - 1 && !bgTask.isStopped() && !(result && result.inheritedOffline)) {
          const pacingMs = getBackgroundPacingDelayMs(batchState.activeInstance);
          const pacingSec = Math.max(1, Math.round(pacingMs / 1000));
          await bgTask.sleepWithControls(pacingMs, {
            cooldownReason: `Ritmo seguro (${batchState.activeInstance === 'pro' ? 'Pro' : 'Free'}): aguardando ${pacingSec}s para não estourar RPM.`
          });
        }
      }

      if (!bgTask.isStopped()) {
        const partsTag = batchState.propagatedParts > 0
          ? ` (+${batchState.propagatedParts} ${Number(batchState.propagatedParts)===1?'parte':'partes'} de PDF dividido preenchidas off-line)`
          : '';
        const finalMsg = fatalStopMsg ||
          `Lote concluído: ${batchState.ok} ${Number(batchState.ok)===1?'organizado':'organizados'}${partsTag}, ${batchState.errors} ${Number(batchState.errors)===1?'erro':'erros'}.`;
        batchState.running = false;
        batchState.paused = false;
        batchState.currentTitle = '';
        batchState.statusMsg = finalMsg;
        activeBgTask = null;
        if (fatalStopMsg) bgTask.fail(finalMsg);
        else bgTask.finish(finalMsg);
        eventBus.emit(EVENTS.TOAST, finalMsg);
        notifyBatchListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        batchState.running = false;
        batchState.paused = false;
        batchState.currentTitle = '';
        batchState.statusMsg = `Parado em ${batchState.done}/${batchState.target} (${batchState.ok} ${Number(batchState.ok)===1?'organizado':'organizados'}).`;
        activeBgTask = null;
        notifyBatchListeners();
        return;
      }

      const msg = (err && err.message) || 'Erro inesperado no lote da IA.';
      appLogger.warn('library-ai', msg);
      batchState.running = false;
      batchState.paused = false;
      batchState.currentTitle = '';
      batchState.statusMsg = `Erro no lote: ${msg}`;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyBatchListeners();
    }
  })();

  return true;
}

// FIM library-ai-engine.js
