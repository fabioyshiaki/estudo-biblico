/**
 * Motor Autônomo do Criador MySword v2 (Leitura + OCR + Limpeza + IA + Compilação Staging).
 * - Lê PDF (texto digital + ML Kit OCR off-line + fallback Cloud Vision / Gemini Vision),
 *   EPUB, DOCX, HTML, MD e TXT sem nunca alterar o arquivo original do usuário.
 * - Remove automaticamente ruídos de página (cabeçalhos repetidos, números de página e notas de rodapé).
 * - Detecta e descarta elementos pré-textuais (capa, catalogação, abreviações, colaboradores,
 *   dedicatória, sumário, notas do editor/autor) e pós-textuais (bibliografia, índices, apêndices),
 *   preservando apenas a Introdução + corpo principal.
 * - Estrutura autonomamente:
 *     • Bíblia (.bbl.mybible): somente texto dos versículos + Introdução como nota (<RF q="Introdução">).
 *     • Comentário (.cmt.mybible): todo comentário por porção bíblica + Introdução como termo disponível.
 *     • Dicionário (.dct.mybible): todos os verbetes + Introdução como verbete + links cruzados clicáveis
 *       entre verbetes que apontam para outros (<a href="d TermoDestino">).
 * - Compila em área de testes (Staging) com auditoria SQLite e só instala no aplicativo após aprovação.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { getBookName } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  analyzePdfForChunking,
  extractPdfOutline,
  extractPdfTextPages
} from './library-pdf-ocr-service.js';
import { callGeminiGenerateContent } from '../ai/gemini-client.js';
import { resolveGeminiRoute } from '../ai/gemini-router.js';
import { hasGeminiApiKey, getBackgroundPacingDelayMs } from '../ai/gemini-config.js';
import { ocrImageWithCloudVision } from '../ai/google-cloud-services.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from '../ai/ai-background-controller.js';

const CHUNK_CHAR_BUDGET = 7000;
const AI_REQUEST_TIMEOUT_MS = 75000;
const PDF_BATCH_DIGITAL = 10;
const PDF_BATCH_SCANNED = 3;
const MIN_READABLE_CHARS_SCANNED = 28;
const MAX_VISION_OCR_PAGES_PER_BOOK = 60;

// Mapa flexível PT + EN de nomes/abreviações de livros bíblicos (1..73)
const BOOK_ALIAS_MAP = (() => {
  const m = new Map();
  const add = (id, ...aliases) => {
    for (const a of aliases) {
      const k = normalizeBookKey(a);
      if (k) m.set(k, id);
    }
  };
  add(1, 'gn', 'gen', 'genesis');
  add(2, 'ex', 'exo', 'exod', 'exodo', 'exodus');
  add(3, 'lv', 'lev', 'levitico', 'leviticus');
  add(4, 'nm', 'num', 'numeros', 'numbers');
  add(5, 'dt', 'deut', 'deu', 'deuteronomio', 'deuteronomy');
  add(6, 'js', 'jos', 'josh', 'josue', 'joshua');
  add(7, 'jz', 'jdg', 'judg', 'juizes', 'judges');
  add(8, 'rt', 'rut', 'rute', 'ruth');
  add(9, '1sm', '1sam', '1samuel', 'isamuel', '1o samuel');
  add(10, '2sm', '2sam', '2samuel', 'iisamuel', '2o samuel');
  add(11, '1rs', '1re', '1reis', '1ki', '1kgs', '1kings', 'ireis');
  add(12, '2rs', '2re', '2reis', '2ki', '2kgs', '2kings', 'iireis');
  add(13, '1cr', '1cro', '1cronicas', '1ch', '1chr', '1chronicles', 'icronicas');
  add(14, '2cr', '2cro', '2cronicas', '2ch', '2chr', '2chronicles', 'iicronicas');
  add(15, 'ed', 'esd', 'esdras', 'ezr', 'ezra');
  add(16, 'ne', 'neh', 'neemias', 'nehemiah');
  add(17, 'et', 'est', 'ester', 'esther');
  add(18, 'job', 'jo');
  add(19, 'sl', 'sal', 'salmo', 'salmos', 'ps', 'psa', 'psalm', 'psalms');
  add(20, 'pv', 'pro', 'prov', 'proverbios', 'proverbs');
  add(21, 'ec', 'ecl', 'ecc', 'eclesiastes', 'ecclesiastes');
  add(22, 'ct', 'cant', 'canticos', 'cantares', 'cantaresdesalomao', 'sng', 'song', 'songofsolomon');
  add(23, 'is', 'isa', 'isaias', 'isaiah');
  add(24, 'jr', 'jer', 'jeremias', 'jeremiah');
  add(25, 'lm', 'lam', 'lamentacoes', 'lamentations');
  add(26, 'ez', 'eze', 'ezek', 'ezequiel', 'ezekiel');
  add(27, 'dn', 'dan', 'daniel');
  add(28, 'os', 'hos', 'oseias', 'hosea');
  add(29, 'jl', 'joe', 'joel');
  add(30, 'am', 'amo', 'amos');
  add(31, 'ob', 'oba', 'obad', 'obadias', 'obadiah', 'abdias');
  add(32, 'jn', 'jon', 'jonas', 'jonah');
  add(33, 'mq', 'mic', 'miqueias', 'micah');
  add(34, 'na', 'nah', 'naum', 'nahum');
  add(35, 'hc', 'hab', 'habacuque', 'habakkuk');
  add(36, 'sf', 'sof', 'sofonias', 'zep', 'zeph', 'zephaniah');
  add(37, 'ag', 'ageu', 'hag', 'haggai');
  add(38, 'zc', 'zac', 'zacarias', 'zec', 'zech', 'zechariah');
  add(39, 'ml', 'mal', 'malaquias', 'malachi');
  add(40, 'mt', 'mat', 'matt', 'mateus', 'matthew');
  add(41, 'mc', 'mar', 'mrk', 'marcos', 'mark');
  add(42, 'lc', 'luc', 'luk', 'lucas', 'luke');
  add(43, 'joao', 'jhn', 'john', 'evangelhodejoao');
  add(44, 'at', 'ato', 'atos', 'atosdosapostolos', 'act', 'acts');
  add(45, 'rm', 'rom', 'romanos', 'romans');
  add(46, '1co', '1cor', '1corintios', '1corinthians', 'icorintios');
  add(47, '2co', '2cor', '2corintios', '2corinthians', 'iicorintios');
  add(48, 'gl', 'gal', 'galatas', 'galatians');
  add(49, 'ef', 'efe', 'efesios', 'eph', 'ephesians');
  add(50, 'fp', 'fl', 'fil', 'filipenses', 'php', 'phil', 'philippians');
  add(51, 'cl', 'col', 'colossenses', 'colossians');
  add(52, '1ts', '1tes', '1tessalonicenses', '1th', '1thess', '1thessalonians');
  add(53, '2ts', '2tes', '2tessalonicenses', '2th', '2thess', '2thessalonians');
  add(54, '1tm', '1tim', '1timoteo', '1timothy');
  add(55, '2tm', '2tim', '2timoteo', '2timothy');
  add(56, 'tt', 'tit', 'tito', 'titus');
  add(57, 'fm', 'flm', 'filemom', 'filemon', 'phm', 'phlm', 'philemon');
  add(58, 'hb', 'heb', 'hebreus', 'hebrews');
  add(59, 'tg', 'tia', 'tiago', 'jas', 'jam', 'james');
  add(60, '1pe', '1ped', '1pedro', '1pt', '1pet', '1peter');
  add(61, '2pe', '2ped', '2pedro', '2pt', '2pet', '2peter');
  add(62, '1jo', '1joao', '1jn', '1john');
  add(63, '2jo', '2joao', '2jn', '2john');
  add(64, '3jo', '3joao', '3jn', '3john');
  add(65, 'jd', 'jud', 'judas', 'jude');
  add(66, 'ap', 'apo', 'apoc', 'apocalipse', 'rev', 'revelation');
  add(67, 'tb', 'tob', 'tobias', 'tobit');
  add(68, 'jt', 'jdt', 'judite', 'judith');
  add(69, 'sb', 'sab', 'sabedoria', 'wis', 'wisdom');
  add(70, 'eclo', 'sir', 'eclesiastico', 'sirac', 'siracide', 'sirach');
  add(71, 'br', 'bar', 'baruc', 'baruque', 'baruch');
  add(72, '1mc', '1mac', '1macabeus', '1macc', '1maccabees');
  add(73, '2mc', '2mac', '2macabeus', '2macc', '2maccabees');
  return m;
})();

function normalizeBookKey(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeTermFold(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveBookIdFlexible(val, fallback = 0) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const n = Math.trunc(val);
    return n >= 1 && n <= 73 ? n : fallback;
  }
  const s = String(val || '').trim();
  if (!s) return fallback;
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 73 ? n : fallback;
  }
  if (/^j[oó]$/i.test(s)) {
    return /ó/i.test(s) ? 18 : 43;
  }
  const key = normalizeBookKey(s);
  return BOOK_ALIAS_MAP.get(key) || fallback;
}

export function suggestAbbreviationFromTitle(title, kind = 'dictionary') {
  const clean = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]+/g, ' ')
    .trim();
  if (!clean) {
    return kind === 'bible' ? 'BIB' : (kind === 'commentary' ? 'CMT' : 'DCT');
  }
  const stop = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'para', 'com', 'the', 'of', 'and', 'to']);
  const words = clean.split(/\s+/).filter((w) => w.length > 0 && !stop.has(w.toLowerCase()));
  const src = words.length ? words : clean.split(/\s+/);
  if (src.length === 1) {
    return src[0].slice(0, 6).toUpperCase();
  }
  const initials = src.map((w) => w[0]).join('').toUpperCase();
  if (initials.length >= 2 && initials.length <= 8) return initials;
  return src.slice(0, 4).map((w) => w.slice(0, 2)).join('').toUpperCase().slice(0, 8);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getLibraryReaderPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  return (cap && cap.Plugins && cap.Plugins.LibraryReader) || null;
}

function getExtLower(path) {
  const s = String(path || '').trim();
  const dot = s.lastIndexOf('.');
  return dot > 0 ? s.slice(dot + 1).toLowerCase() : '';
}

function sleep(ms, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const err = new Error('Operação cancelada.');
      err.code = 'ABORTED';
      reject(err);
      return;
    }
    const t = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      window.clearTimeout(t);
      const err = new Error('Operação cancelada.');
      err.code = 'ABORTED';
      reject(err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

// ============================================================================
// 1. CHAMADA GEMINI RESILIENTE COM CASCATA + JSON REPAIR
// ============================================================================

function parseJsonFlexible(rawText) {
  const raw = String(rawText || '').trim();
  if (!raw) return null;

  const tryParse = (str) => {
    try {
      return JSON.parse(str);
    } catch (err) {
      return null;
    }
  };

  let cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed = tryParse(cleaned);
  if (parsed !== null) return parsed;

  // Tenta extrair o primeiro bloco JSON { ... } ou [ ... ]
  const firstObj = cleaned.indexOf('{');
  const lastObj = cleaned.lastIndexOf('}');
  const firstArr = cleaned.indexOf('[');
  const lastArr = cleaned.lastIndexOf(']');

  if (firstObj >= 0 && lastObj > firstObj && (firstArr < 0 || firstObj < firstArr)) {
    parsed = tryParse(cleaned.slice(firstObj, lastObj + 1));
    if (parsed !== null) return parsed;
  }
  if (firstArr >= 0 && lastArr > firstArr) {
    parsed = tryParse(cleaned.slice(firstArr, lastArr + 1));
    if (parsed !== null) return parsed;
  }

  // Reparo de último recurso caso a resposta tenha sido truncada no final de um array JSON
  const arrStart = cleaned.indexOf('[');
  if (arrStart >= 0) {
    let slice = cleaned.slice(arrStart);
    const lastClosed = slice.lastIndexOf('}');
    if (lastClosed > 0) {
      slice = slice.slice(0, lastClosed + 1) + ']';
      parsed = tryParse(slice);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function createAbortError(message = 'Operação cancelada pelo usuário.') {
  const err = new Error(message);
  err.code = 'ABORTED';
  return err;
}

function isUserAborted(bgTask, signal) {
  return Boolean((bgTask && typeof bgTask.isStopped === 'function' && bgTask.isStopped()) || (signal && signal.aborted));
}

function createCombinedRequestSignal(signals = [], timeoutMs = 0) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let timer = null;
  const cleanups = [];

  if (!ctrl) {
    return {
      signal: null,
      isTimedOut: () => false,
      cleanup: () => {}
    };
  }

  const validSignals = (Array.isArray(signals) ? signals : []).filter(Boolean);
  for (const sig of validSignals) {
    if (sig.aborted) {
      ctrl.abort();
      break;
    }
    const onAbort = () => {
      try { ctrl.abort(); } catch (err) { /* noop */ }
    };
    sig.addEventListener('abort', onAbort, { once: true });
    cleanups.push(() => sig.removeEventListener('abort', onAbort));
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
      for (const fn of cleanups) {
        try { fn(); } catch (err) { /* noop */ }
      }
      cleanups.length = 0;
    }
  };
}

async function callAiWithCascade({
  systemInstruction,
  contents,
  forceTier = 'balanced',
  thinkingLevel = 'LOW',
  maxOutputTokens = 8192,
  timeoutMs = AI_REQUEST_TIMEOUT_MS,
  bgTask = null,
  signal = null,
  onLog = null
}) {
  const excluded = [];
  let lastErr = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    if (bgTask) {
      await bgTask.waitIfPaused(signal);
    }
    if (isUserAborted(bgTask, signal)) {
      throw createAbortError('Processamento interrompido pelo usuário.');
    }

    const route = resolveGeminiRoute({
      forceTier,
      excludedModels: excluded,
      taskKind: 'batch'
    });

    if (bgTask && route && route.modelId) {
      bgTask.update({ modelId: route.modelId });
    }

    const reqSig = createCombinedRequestSignal([bgTask && bgTask.signal, signal], timeoutMs);
    try {
      const res = await callGeminiGenerateContent({
        modelId: route.modelId,
        systemInstruction,
        contents,
        thinkingLevel: thinkingLevel || route.thinkingLevel,
        maxOutputTokens,
        taskKind: 'batch',
        signal: reqSig.signal
      });
      reqSig.cleanup();
      if (bgTask && res && res.usageMetadata) {
        const toks = Number(res.usageMetadata.totalTokenCount) || 0;
        if (toks > 0) bgTask.update({ addTokens: toks });
      }
      return res;
    } catch (err) {
      const wasTimeout = reqSig.isTimedOut() && !isUserAborted(bgTask, signal);
      reqSig.cleanup();
      lastErr = err;

      if (isUserAborted(bgTask, signal)) {
        throw createAbortError('Processamento interrompido pelo usuário.');
      }

      if (wasTimeout) {
        if (typeof onLog === 'function') {
          onLog(`Tempo limite (${Math.round(timeoutMs / 1000)}s) em ${route.modelId}; alternando modelo...`, 'warn');
        }
        if (!excluded.includes(route.modelId) && excluded.length < 2) {
          excluded.push(route.modelId);
          continue;
        }
        if (attempt < 3) {
          await sleep(2500, signal);
          continue;
        }
        const timeoutErr = new Error('A consulta à IA demorou demais para responder neste trecho.');
        timeoutErr.code = 'TIMEOUT';
        throw timeoutErr;
      }

      if (err && (err.code === 'ABORTED' || err.code === 'NO_API_KEY' || err.code === 'PRO_BUDGET_REACHED')) {
        throw err;
      }
      if (err && (err.status === 429 || err.status === 503)) {
        if (!excluded.includes(route.modelId) && excluded.length < 2) {
          excluded.push(route.modelId);
          if (typeof onLog === 'function') {
            onLog(`Cota/indisponibilidade em ${route.modelId}; tentando próximo modelo...`, 'warn');
          }
          continue;
        }
        const waitSec = Math.max(8, Math.min(45, Number(err.retryAfterSec) || 18));
        if (typeof onLog === 'function') {
          onLog(`Cota da API atingida; aguardando ${waitSec}s para retomar...`, 'warn');
        }
        if (bgTask && typeof bgTask.sleepWithControls === 'function') {
          await bgTask.sleepWithControls(waitSec * 1000, {
            cooldownReason: `Aguardando cota da API (${waitSec}s) antes de retomar...`,
            externalSignal: signal
          });
        } else {
          await sleep(waitSec * 1000, signal);
        }
        excluded.length = 0;
        continue;
      }
      if (attempt < 2) {
        await sleep(2500, signal);
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('Falha ao consultar a IA após várias tentativas.');
}

// ============================================================================
// 2. ETAPA 1 — LEITURA DO ARQUIVO + OCR AUTOMÁTICO (PDFBOX + ML KIT + VISION)
// ============================================================================

async function ocrSinglePdfPageWithVision(filePath, pageNumber, { bgTask = null, signal = null, onLog = null } = {}) {
  if (isUserAborted(bgTask, signal)) {
    throw createAbortError('Leitura interrompida pelo usuário.');
  }
  const plugin = getLibraryReaderPlugin();
  if (!plugin || typeof plugin.renderPdfPage !== 'function') return '';

  const rendered = await plugin.renderPdfPage({
    path: filePath,
    pageIndex: Math.max(0, pageNumber - 1),
    maxWidth: 1450,
    quality: 86,
    preferFile: false
  });
  if (isUserAborted(bgTask, signal)) {
    throw createAbortError('Leitura interrompida pelo usuário.');
  }
  const dataUrl = rendered && rendered.dataUrl ? String(rendered.dataUrl) : '';
  if (!dataUrl) return '';

  // 1) Tenta Google Cloud Vision primeiro (1.000 págs/mês grátis — excelente em PT, Grego e Hebraico)
  const cvSig = createCombinedRequestSignal([bgTask && bgTask.signal, signal], 35000);
  try {
    const cv = await ocrImageWithCloudVision(dataUrl, {
      languageHints: ['pt', 'en', 'el', 'he', 'la'],
      signal: cvSig.signal
    });
    cvSig.cleanup();
    if (cv && cv.ok && cv.text && cv.text.trim().length >= 15) {
      return cv.text.trim();
    }
  } catch (err) {
    cvSig.cleanup();
    if (isUserAborted(bgTask, signal)) {
      throw createAbortError('Leitura interrompida pelo usuário.');
    }
    // Segue para Gemini Vision se Cloud Vision não estiver ativo
  }

  // 2) Fallback: Gemini Vision multimodal
  if (!hasGeminiApiKey()) return '';
  const base64 = dataUrl.replace(/^data:[^;]+;base64,/i, '').trim();
  if (!base64) return '';

  try {
    const res = await callAiWithCascade({
      forceTier: 'fast',
      thinkingLevel: 'MINIMAL',
      maxOutputTokens: 4096,
      timeoutMs: 45000,
      bgTask,
      signal,
      onLog,
      systemInstruction:
        'Você é um motor de OCR de alta precisão para livros bíblicos e teológicos. ' +
        'Transcreva fielmente TODO o texto principal visível na imagem da página, preservando a ordem natural de leitura ' +
        '(se houver 2 colunas, leia primeiro toda a coluna esquerda e depois toda a coluna direita). ' +
        'NÃO inclua cabeçalhos repetidos no topo, números de página isolados nem notas de rodapé no fundo da página. ' +
        'Responda apenas com o texto transcrito, sem comentários.',
      contents: [
        {
          role: 'user',
          parts: [
            { text: `Transcreva o texto desta página ${pageNumber}:` },
            { inlineData: { mimeType: 'image/jpeg', data: base64 } }
          ]
        }
      ]
    });
    return String((res && res.text) || '').trim();
  } catch (err) {
    if (err && err.code === 'ABORTED') throw err;
    return '';
  }
}

function countReadableLetters(str) {
  const m = String(str || '').match(/[A-Za-zÀ-ÖØ-öø-ÿ\u0370-\u03FF\u0590-\u05FF]/g);
  return m ? m.length : 0;
}

async function readAndOcrSourceFile(filePath, { onProgress = () => {}, onLog = null, bgTask = null, signal = null } = {}) {
  const ext = getExtLower(filePath);
  const stats = {
    format: ext,
    totalPages: 0,
    digitalPages: 0,
    mlKitOcrPages: 0,
    visionOcrPages: 0,
    emptyPages: 0,
    likelyScanned: false
  };

  if (ext === 'pdf') {
    onProgress({
      stage: 'reading',
      pct: 3,
      message: 'Analisando estrutura e camada de texto do PDF...'
    });

    const [analysis, outlineRes] = await Promise.all([
      analyzePdfForChunking(filePath),
      extractPdfOutline(filePath).catch(() => null)
    ]);

    if (isUserAborted(bgTask, signal)) {
      throw createAbortError('Leitura interrompida pelo usuário.');
    }

    const totalPages = Math.max(1, Number(analysis && analysis.pageCount) || 1);
    const likelyScanned = Boolean(analysis && analysis.likelyScanned);
    stats.totalPages = totalPages;
    stats.likelyScanned = likelyScanned;

    if (typeof onLog === 'function') {
      onLog(
        `PDF detectado: ${totalPages.toLocaleString('pt-BR')} ${Number(totalPages)===1?'página':'páginas'} (${likelyScanned ? 'escaneado — OCR automático ativo' : 'camada de texto digital'}).`
      );
    }

    const batchSize = likelyScanned ? PDF_BATCH_SCANNED : PDF_BATCH_DIGITAL;
    const pages = [];
    const outlineItems = Array.isArray(outlineRes && outlineRes.items) ? outlineRes.items : [];
    const pdfInfo = (outlineRes && outlineRes.info) || {};

    for (let s = 1; s <= totalPages; s += batchSize) {
      if (bgTask) {
        await bgTask.waitIfPaused(signal);
      }
      if (isUserAborted(bgTask, signal)) {
        throw createAbortError('Leitura interrompida pelo usuário.');
      }

      const e = Math.min(totalPages, s + batchSize - 1);
      onProgress({
        stage: 'reading',
        pct: 4 + Math.round(((s - 1) / totalPages) * 28),
        message: likelyScanned
          ? `Lendo e aplicando OCR nas páginas ${s}–${e} de ${totalPages}...`
          : `Extraindo texto das páginas ${s}–${e} de ${totalPages}...`,
        detail: `Digital: ${stats.digitalPages} • OCR local: ${stats.mlKitOcrPages} • OCR IA/Vision: ${stats.visionOcrPages}`
      });

      const batchRes = await extractPdfTextPages(filePath, {
        startPage: s,
        endPage: e,
        useOcrFallback: true,
        ocrMaxWidth: 1400
      });

      if (isUserAborted(bgTask, signal)) {
        throw createAbortError('Leitura interrompida pelo usuário.');
      }

      const batchPages = Array.isArray(batchRes && batchRes.pages) ? batchRes.pages : [];
      for (const pg of batchPages) {
        if (isUserAborted(bgTask, signal)) {
          throw createAbortError('Leitura interrompida pelo usuário.');
        }
        const pNum = Number(pg && pg.pageNumber) || (pages.length + 1);
        let text = String((pg && pg.text) || '').trim();
        let method = String((pg && pg.method) || 'digital');

        const letters = countReadableLetters(text);
        if (method === 'digital' && letters >= MIN_READABLE_CHARS_SCANNED) {
          stats.digitalPages++;
        } else if (method === 'ocr' && letters >= MIN_READABLE_CHARS_SCANNED) {
          stats.mlKitOcrPages++;
        } else {
          // Em PDFs digitais, páginas com < 28 letras após PDFBox + ML Kit costumam ser páginas em branco,
          // divisórias de letra ("A", "B", "C") ou ilustrações — evita travar chamando Vision em cada uma.
          // Já em PDFs escaneados, tenta Vision OCR quando o ML Kit local não conseguiu ler texto suficiente.
          const shouldTryVision = likelyScanned
            && method !== 'digital'
            && pNum > 1
            && letters < MIN_READABLE_CHARS_SCANNED
            && stats.visionOcrPages < MAX_VISION_OCR_PAGES_PER_BOOK;

          if (shouldTryVision) {
            onProgress({
              stage: 'reading',
              pct: 4 + Math.round((pNum / totalPages) * 28),
              message: `Aplicando OCR avançado (Vision) na página ${pNum} de ${totalPages}...`,
              detail: `Digital: ${stats.digitalPages} • OCR local: ${stats.mlKitOcrPages} • OCR IA/Vision: ${stats.visionOcrPages}`
            });
            const visionTxt = await ocrSinglePdfPageWithVision(filePath, pNum, { bgTask, signal, onLog });
            if (countReadableLetters(visionTxt) > letters) {
              text = visionTxt;
              method = 'vision_ocr';
              stats.visionOcrPages++;
            } else if (letters > 0) {
              stats.mlKitOcrPages++;
            } else {
              stats.emptyPages++;
            }
          } else if (letters > 0) {
            if (method === 'ocr') stats.mlKitOcrPages++;
            else stats.digitalPages++;
          } else {
            stats.emptyPages++;
          }
        }

        pages.push({
          pageNumber: pNum,
          title: '',
          text,
          method
        });
      }
    }

    onProgress({
      stage: 'reading',
      pct: 32,
      message: `Leitura concluída (${totalPages.toLocaleString('pt-BR')} páginas).`,
      detail: `Digital: ${stats.digitalPages} • OCR local: ${stats.mlKitOcrPages} • OCR IA/Vision: ${stats.visionOcrPages} • Vazias: ${stats.emptyPages}`
    });

    return {
      format: 'pdf',
      meta: {
        title: String(pdfInfo.title || '').trim(),
        author: String(pdfInfo.author || '').trim(),
        publisher: '',
        language: 'PT'
      },
      outline: outlineItems,
      pages,
      stats
    };
  }

  // EPUB, DOCX, HTML, MD, TXT via extrator nativo limpo
  onProgress({
    stage: 'reading',
    pct: 10,
    message: `Lendo conteúdo completo do arquivo (.${ext.toUpperCase()})...`
  });

  const docRes = await nativeBridge.msbExtractDocument(filePath);
  if (!docRes || !docRes.ok) {
    throw new Error((docRes && docRes.error) || 'Não foi possível ler o arquivo selecionado.');
  }

  const rawPages = Array.isArray(docRes.pages) ? docRes.pages : [];
  stats.totalPages = rawPages.length;
  stats.digitalPages = rawPages.length;

  return {
    format: docRes.format || ext,
    meta: docRes.meta || { title: '', author: '', publisher: '', language: 'PT' },
    outline: rawPages
      .filter((p) => p && p.title)
      .map((p) => ({ title: p.title, pageNumber: p.pageNumber })),
    pages: rawPages.map((p, idx) => ({
      pageNumber: Number(p.pageNumber) || (idx + 1),
      title: String(p.title || '').trim(),
      text: String(p.text || '').trim(),
      method: 'digital'
    })),
    stats
  };
}

// ============================================================================
// 3. ETAPA 2 — LIMPEZA DETERMINÍSTICA DE CABEÇALHOS, NÚMEROS DE PÁGINA E RODAPÉS
// ============================================================================

function normalizeHeaderCandidate(line) {
  return String(line || '')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isStandalonePageNumber(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 26) return false;
  if (/^[-–—•·|\s]*\d{1,4}[-–—•·|\s]*$/.test(s)) return true;
  if (/^(?:p\.?|p[áa]g\.?|p[áa]gina|page)\s*\d{1,4}$/i.test(s)) return true;
  if (/^[-–—\s]*[ivxlcdm]{1,6}[-–—\s]*$/i.test(s) && s.replace(/[^a-z]/gi, '').length <= 5) return true;
  return false;
}

function isDictionaryRunningGuideHeader(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 65) return false;
  // Ex.: "ABRAÃO — ALIANÇA", "124   ABRAÃO / ALIANÇA", "GÊNESIS 12   145"
  if (/^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s.'-]{2,26}\s*[—–\-/|]\s*[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s.'-]{2,26}$/.test(s)) {
    return true;
  }
  if (/^\d{1,4}\s{2,}[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s.,:'-]{2,42}$/.test(s)) return true;
  if (/^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s.,:'-]{2,42}\s{2,}\d{1,4}$/.test(s)) return true;
  return false;
}

function stripPageFootnotesBlock(lines) {
  if (!Array.isArray(lines) || lines.length < 4) return lines;
  let cutIdx = lines.length;

  // 1) Procura linha separadora típica de rodapé na metade inferior da página
  const lowerHalfStart = Math.floor(lines.length * 0.48);
  for (let i = lowerHalfStart; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (/^[_\-–—─═]{5,}$/.test(ln)) {
      cutIdx = i;
      break;
    }
  }

  // 2) Se não houve linha separadora, detecta bloco consecutivo de notas no rodapé final
  //    Ex.: "1 Cf. Gn 12.1...", "2 Ibid., p. 44.", "a Em hebraico..."
  if (cutIdx === lines.length) {
    let idx = lines.length - 1;
    let footnoteCount = 0;
    const footnoteStartRe = /^(?:[¹²³⁴⁵⁶⁷⁸⁹⁰]+|\*{1,3}|†|‡|§|\d{1,3}\s+(?:Cf\.|Ver|Veja|V\.|Ibid|Op\.|Lit\.|Heb\.|Gr\.|No original|Nota|Em\s+(?:hebraico|grego|aramaico)|Tradu[çc][ãa]o|Segundo|Para\s+mais|Apud|[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][a-zà-öø-ÿ]+,\s+[A-Z])|[a-g]\)\s+.{8,}|[a-g]\s+(?:Lit\.|Heb\.|Gr\.|Cf\.|Ou:|Isto\s+[ée]|No\s+original))/;

    while (idx >= lowerHalfStart) {
      const ln = lines[idx].trim();
      if (!ln) {
        idx--;
        continue;
      }
      if (footnoteStartRe.test(ln)) {
        footnoteCount++;
        cutIdx = idx;
        idx--;
        continue;
      }
      // Continuação curta de uma nota já detectada abaixo
      if (footnoteCount > 0 && ln.length < 110 && !/^(?:CAP[ÍI]TULO|\d{1,3}[:.]\d{1,3})/.test(ln)) {
        // Verifica se a linha anterior também inicia nota
        const prev = idx > 0 ? lines[idx - 1].trim() : '';
        if (footnoteStartRe.test(prev)) {
          idx--;
          continue;
        }
      }
      break;
    }
  }

  return lines.slice(0, cutIdx);
}

function cleanNoiseAcrossPages(pages, kind) {
  if (!Array.isArray(pages) || !pages.length) return [];

  // Conta frequência das 2 primeiras e 2 últimas linhas de cada página para detectar cabeçalhos/rodapés repetitivos
  const topFreq = new Map();
  const bottomFreq = new Map();

  for (const pg of pages) {
    const rawLines = String(pg.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (!rawLines.length) continue;
    for (let i = 0; i < Math.min(2, rawLines.length); i++) {
      const key = normalizeHeaderCandidate(rawLines[i]);
      if (key && key.length <= 75) {
        topFreq.set(key, (topFreq.get(key) || 0) + 1);
      }
    }
    for (let i = Math.max(0, rawLines.length - 2); i < rawLines.length; i++) {
      const key = normalizeHeaderCandidate(rawLines[i]);
      if (key && key.length <= 75) {
        bottomFreq.set(key, (bottomFreq.get(key) || 0) + 1);
      }
    }
  }

  const repeatThreshold = Math.max(3, Math.floor(pages.length * 0.08));

  return pages.map((pg) => {
    let lines = String(pg.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim());

    // Remove linhas vazias nas pontas
    while (lines.length && !lines[0]) lines.shift();
    while (lines.length && !lines[lines.length - 1]) lines.pop();

    // Remove cabeçalhos repetitivos e números de página no topo (até 3 linhas)
    for (let pass = 0; pass < 3 && lines.length > 0; pass++) {
      const top = lines[0];
      const topKey = normalizeHeaderCandidate(top);
      const isRepeatingHeader = topKey && (topFreq.get(topKey) || 0) >= repeatThreshold;
      const isGuide = (kind === 'dictionary' || kind === 'bible' || kind === 'commentary') && isDictionaryRunningGuideHeader(top);
      if (isStandalonePageNumber(top) || isRepeatingHeader || isGuide) {
        lines.shift();
        while (lines.length && !lines[0]) lines.shift();
      } else {
        break;
      }
    }

    // Remove números de página e rodapés repetitivos no fundo (até 3 linhas)
    for (let pass = 0; pass < 3 && lines.length > 0; pass++) {
      const bot = lines[lines.length - 1];
      const botKey = normalizeHeaderCandidate(bot);
      const isRepeatingFooter = botKey && (bottomFreq.get(botKey) || 0) >= repeatThreshold;
      if (isStandalonePageNumber(bot) || isRepeatingFooter) {
        lines.pop();
        while (lines.length && !lines[lines.length - 1]) lines.pop();
      } else {
        break;
      }
    }

    // Remove bloco de notas de rodapé no fundo da página
    lines = stripPageFootnotesBlock(lines);

    // Rejunta hifenizações quebradas no final de linha ("palav-\nra" -> "palavra")
    const joined = lines.join('\n').replace(/([a-zà-öø-ÿ])-\n([a-zà-öø-ÿ])/g, '$1$2');

    return {
      ...pg,
      cleanedText: joined.trim()
    };
  });
}

// ============================================================================
// 4. ETAPA 3 — DETECÇÃO AUTÔNOMA DE LIMITES (PRÉ-TEXTO, INTRODUÇÃO, CORPO, PÓS-TEXTO)
// ============================================================================

function detectBoundariesHeuristic(pages, kind) {
  const total = pages.length;
  const frontDiscardRe = /\b(ficha\s+catalogr[áa]fica|copyright|todos\s+os\s+direitos|isbn|sum[áa]rio|[íi]ndice\s+geral|abreviaturas|abrevia[çc][õo]es|siglas|colaboradores|dedicat[óo]ria|nota\s+d[oa]\s+(?:editor|autor|tradutor)|agradecimentos|pref[áa]cio|apresenta[çc][ãa]o|expediente|impress[ãa]o)\b/i;
  const introHeadingRe = /^\s*(?:introdu[çc][ãa]o(?:\s+geral)?|introduction)\b/im;
  const backDiscardRe = /^\s*(?:bibliografia|refer[êe]ncias\s+bibliogr[áa]ficas|[íi]ndice\s+(?:remissivo|onom[áa]stico|anal[íi]tico|de\s+assuntos|de\s+textos|b[íi]blico)|ap[êe]ndice|gloss[áa]rio\s+final|colof[ãa]o|sobre\s+o\s+autor|outras\s+obras|mapas)\b/im;

  let introStart = 0;
  let introEnd = 0;
  let bodyStart = 1;
  let bodyEnd = total;

  const frontScanMax = Math.min(total, 25);
  for (let i = 0; i < frontScanMax; i++) {
    const pg = pages[i];
    const sample = `${pg.title || ''}\n${(pg.cleanedText || '').slice(0, 500)}`;
    if (!sample.trim()) {
      if (bodyStart === pg.pageNumber) bodyStart = pg.pageNumber + 1;
      continue;
    }
    if (introHeadingRe.test(sample) && !introStart) {
      introStart = pg.pageNumber;
      introEnd = pg.pageNumber;
      bodyStart = Math.min(total, pg.pageNumber + 1);
      continue;
    }
    if (introStart && !frontDiscardRe.test(sample)) {
      // Se ainda parece continuação da introdução (sem início de livro bíblico ou verbete A)
      const looksLikeBodyStart = kind === 'bible'
        ? /(?:g[êe]nesis|mateus)\s*(?:\n|\s+1\b)/i.test(sample)
        : (kind === 'dictionary' ? /^\s*A\s*$/m.test(sample) : /(?:g[êe]nesis|mateus|cap[íi]tulo\s+1)\b/i.test(sample));
      if (!looksLikeBodyStart && (pg.pageNumber - introStart) < 10) {
        introEnd = pg.pageNumber;
        bodyStart = Math.min(total, pg.pageNumber + 1);
        continue;
      }
      break;
    }
    if (frontDiscardRe.test(sample)) {
      bodyStart = Math.min(total, pg.pageNumber + 1);
    }
  }

  const backScanStart = Math.max(bodyStart, total - 18);
  for (let i = backScanStart - 1; i < total; i++) {
    const pg = pages[i];
    if (!pg) continue;
    const sample = `${pg.title || ''}\n${(pg.cleanedText || '').slice(0, 400)}`;
    if (backDiscardRe.test(sample)) {
      bodyEnd = Math.max(bodyStart, pg.pageNumber - 1);
      break;
    }
  }

  return {
    introStartPage: introStart,
    introEndPage: introEnd,
    bodyStartPage: Math.max(1, Math.min(total, bodyStart)),
    bodyEndPage: Math.max(Math.max(1, Math.min(total, bodyStart)), Math.min(total, bodyEnd)),
    source: 'heuristic'
  };
}

async function detectDocumentBoundaries(pages, outline, kind, bookMeta, { bgTask = null, signal = null, onLog = null } = {}) {
  const total = pages.length;
  if (total <= 2 || !hasGeminiApiKey()) {
    return detectBoundariesHeuristic(pages, kind);
  }

  const frontLimit = Math.min(total, 24);
  const backStartIdx = Math.max(frontLimit, total - 18);

  const frontDigest = pages.slice(0, frontLimit).map((p) => {
    const head = (p.cleanedText || '').slice(0, 320).replace(/\n+/g, ' | ');
    return `Pág ${p.pageNumber}${p.title ? ` [${p.title}]` : ''}: ${head || '(vazia)'}`;
  }).join('\n');

  const backDigest = backStartIdx < total
    ? pages.slice(backStartIdx).map((p) => {
      const head = (p.cleanedText || '').slice(0, 320).replace(/\n+/g, ' | ');
      return `Pág ${p.pageNumber}${p.title ? ` [${p.title}]` : ''}: ${head || '(vazia)'}`;
    }).join('\n')
    : '(livro curto — já incluído acima)';

  const outlineTxt = Array.isArray(outline) && outline.length
    ? outline.slice(0, 60).map((it) => `p.${it.pageNumber || '?'}: ${it.title}`).join('\n')
    : '(sem sumário nativo)';

  const kindLabel = kind === 'bible'
    ? 'Bíblia (texto dos versículos bíblicos)'
    : (kind === 'commentary' ? 'Comentário Bíblico (comentários por livro/capítulo/versículo)' : 'Dicionário Bíblico (verbetes alfabéticos)');

  const systemInstruction =
    'Você é um especialista em estrutura editorial de obras bíblicas. Analise o resumo das páginas iniciais e finais do livro ' +
    'e identifique com precisão cirúrgica os limites numéricos de página.\n' +
    'REGRAS OBRIGATÓRIAS:\n' +
    '1. DESCARTAR totalmente no início: capa, folha de rosto, ficha catalográfica, ISBN/copyright, abreviações/siglas, lista de colaboradores, dedicatória, sumário, prefácio, notas do editor, notas do autor e agradecimentos.\n' +
    '2. PRESERVAR a Introdução (se existir): informe introStartPage e introEndPage (use 0 se não houver introdução).\n' +
    '3. CORPO PRINCIPAL (bodyStartPage..bodyEndPage): onde começa e termina efetivamente o conteúdo útil (' + kindLabel + ').\n' +
    '4. DESCARTAR totalmente no final tudo o que vier depois do conteúdo útil (bibliografia, índices remissivos/onomásticos, apêndices extras, colofão, propagandas, sobre o autor).\n' +
    'Responda APENAS com JSON válido no formato:\n' +
    '{"introStartPage":0,"introEndPage":0,"bodyStartPage":1,"bodyEndPage":100,"detectedTitle":"","detectedAuthor":"","detectedLanguage":"PT","notes":"breve resumo"}';

  const userPrompt =
    `Obra: ${bookMeta.title || '(sem título)'}\n` +
    `Tipo alvo: ${kindLabel}\n` +
    `Total de páginas/seções: ${total}\n\n` +
    `SUMÁRIO NATIVO:\n${outlineTxt}\n\n` +
    `PÁGINAS INICIAIS:\n${frontDigest}\n\n` +
    `PÁGINAS FINAIS:\n${backDigest}`;

  try {
    const res = await callAiWithCascade({
      forceTier: 'balanced',
      thinkingLevel: 'LOW',
      maxOutputTokens: 1024,
      timeoutMs: 45000,
      bgTask,
      signal,
      onLog,
      systemInstruction,
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }]
    });
    const parsed = parseJsonFlexible(res && res.text);
    if (parsed && typeof parsed === 'object') {
      const bStart = Math.max(1, Math.min(total, Number(parsed.bodyStartPage) || 1));
      const bEnd = Math.max(bStart, Math.min(total, Number(parsed.bodyEndPage) || total));
      let iStart = Math.max(0, Math.min(total, Number(parsed.introStartPage) || 0));
      let iEnd = Math.max(0, Math.min(total, Number(parsed.introEndPage) || 0));
      if (iStart > 0 && iEnd < iStart) iEnd = iStart;
      if (iStart > 0 && iStart >= bStart) {
        // Evita sobreposição se a IA incluiu intro dentro do corpo
        iEnd = Math.min(iEnd, bStart - 1);
        if (iEnd < iStart) {
          iStart = 0;
          iEnd = 0;
        }
      }
      return {
        introStartPage: iStart,
        introEndPage: iEnd,
        bodyStartPage: bStart,
        bodyEndPage: bEnd,
        detectedTitle: String(parsed.detectedTitle || '').trim(),
        detectedAuthor: String(parsed.detectedAuthor || '').trim(),
        detectedLanguage: String(parsed.detectedLanguage || '').trim(),
        notes: String(parsed.notes || '').trim(),
        source: 'ai'
      };
    }
  } catch (err) {
    if ((err && err.code === 'ABORTED') || isUserAborted(bgTask, signal)) {
      throw createAbortError('Processamento interrompido pelo usuário.');
    }
    appLogger.warn('MSB_V2', 'Fallback heurístico para detecção de limites do livro.', err);
    if (typeof onLog === 'function') {
      onLog('Usando análise estrutural local para limites do livro.', 'warn');
    }
  }

  return detectBoundariesHeuristic(pages, kind);
}

// ============================================================================
// 5. ETAPA 4 — EXTRAÇÃO ESTRUTURADA (INTRODUÇÃO + CORPO PRINCIPAL)
// ============================================================================

function buildChunksFromPages(pages, maxChars = CHUNK_CHAR_BUDGET) {
  const chunks = [];
  let curPages = [];
  let curLen = 0;

  for (const pg of pages) {
    const txt = String(pg.cleanedText || '').trim();
    if (!txt) continue;

    // Se uma única página/capítulo (ex.: EPUB longo) exceder o orçamento, divide em sub-blocos
    if (txt.length > maxChars) {
      if (curPages.length) {
        chunks.push(curPages);
        curPages = [];
        curLen = 0;
      }
      const paras = txt.split('\n');
      let buf = '';
      let subIdx = 0;
      for (const line of paras) {
        if (buf.length > 0 && (buf.length + line.length + 1) > maxChars) {
          subIdx++;
          chunks.push([{
            pageNumber: pg.pageNumber,
            title: pg.title ? `${pg.title} (parte ${subIdx})` : '',
            cleanedText: buf.trim()
          }]);
          buf = '';
        }
        buf += (buf ? '\n' : '') + line;
      }
      if (buf.trim()) {
        subIdx++;
        chunks.push([{
          pageNumber: pg.pageNumber,
          title: pg.title ? `${pg.title} (parte ${subIdx})` : '',
          cleanedText: buf.trim()
        }]);
      }
      continue;
    }

    if (curPages.length > 0 && (curLen + txt.length + 30) > maxChars) {
      chunks.push(curPages);
      curPages = [];
      curLen = 0;
    }
    curPages.push(pg);
    curLen += txt.length + 30;
  }

  if (curPages.length) chunks.push(curPages);
  return chunks;
}

async function cleanIntroductionText(introPages, kind, { bgTask = null, signal = null, onLog = null } = {}) {
  const raw = introPages.map((p) => p.cleanedText).filter(Boolean).join('\n\n').trim();
  if (!raw) return '';

  const trimmed = raw.length > 24000 ? raw.slice(0, 24000) : raw;
  if (!hasGeminiApiKey()) {
    return kind === 'bible'
      ? trimmed.replace(/\n{3,}/g, '\n\n')
      : trimmed.split(/\n\n+/).map((p) => `<p>${escapeHtml(p.trim())}</p>`).join('');
  }

  try {
    const formatRule = kind === 'bible'
      ? 'Retorne texto limpo em parágrafos simples (sem tags HTML, sem notas de rodapé, sem números de página e sem cabeçalhos repetidos).'
      : 'Retorne HTML limpo e bem fechado usando apenas <p>, <b>, <i> e <h3> (sem notas de rodapé, sem números de página e sem cabeçalhos repetidos).';

    const res = await callAiWithCascade({
      forceTier: 'fast',
      thinkingLevel: 'MINIMAL',
      maxOutputTokens: 8192,
      timeoutMs: 60000,
      bgTask,
      signal,
      onLog,
      systemInstruction:
        'Você é um editor de obras bíblicas. Limpe e preserve fielmente o texto da Introdução abaixo, removendo qualquer nota de rodapé, ' +
        'número de página, cabeçalho repetido ou artefato de OCR, sem inventar nem resumir o conteúdo autoral. ' +
        formatRule + ' Responda somente com o conteúdo final da Introdução.',
      contents: [{ role: 'user', parts: [{ text: trimmed }] }]
    });
    const out = String((res && res.text) || '').trim()
      .replace(/^```(?:html)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (out) return out;
  } catch (err) {
    if ((err && err.code === 'ABORTED') || isUserAborted(bgTask, signal)) {
      throw createAbortError('Processamento interrompido pelo usuário.');
    }
    // Fallback limpo
  }

  return kind === 'bible'
    ? trimmed.replace(/\n{3,}/g, '\n\n')
    : trimmed.split(/\n\n+/).map((p) => `<p>${escapeHtml(p.trim())}</p>`).join('');
}

function buildSystemPromptForKind(kind) {
  if (kind === 'bible') {
    return (
      'Você é um motor de extração de texto bíblico para geração de módulo MySword (.bbl.mybible).\n' +
      'EXTRAIA APENAS O TEXTO PURO DOS VERSÍCULOS BÍBLICOS presentes no trecho fornecido.\n' +
      'REGRAS INEGOCIÁVEIS:\n' +
      '1. DESCARTAR completamente: títulos/subtítulos de seção, notas de rodapé, letras/símbolos de chamada de nota (a, b, *, †), referências cruzadas marginais, números de página, cabeçalhos repetidos e comentários editoriais.\n' +
      '2. Cada versículo deve ter: {"book": 1..73, "chapter": >=1, "verse": >=1, "text": "Texto puro do versículo"}.\n' +
      '3. Use numeração canônica padrão: 1=Gênesis .. 39=Malaquias, 40=Mateus .. 66=Apocalipse (67..73 deuterocanônicos).\n' +
      '4. Corrija quebras de linha artificiais no meio de frases, preservando exatamente as palavras do texto bíblico.\n' +
      '5. Se o primeiro trecho continuar o último versículo do bloco anterior, marque "continuationOfPrevious": true no primeiro item.\n' +
      '6. Se o bloco não contiver nenhum versículo bíblico (apenas material editorial descartável), retorne {"entries":[]}.\n' +
      'RESPONDA APENAS COM JSON VÁLIDO no formato:\n' +
      '{"currentBook":1,"currentChapter":1,"entries":[{"book":1,"chapter":1,"verse":1,"text":"...","continuationOfPrevious":false}]}'
    );
  }

  if (kind === 'commentary') {
    return (
      'Você é um motor de extração de Comentário Bíblico para geração de módulo MySword (.cmt.mybible).\n' +
      'EXTRAIA TODO O COMENTÁRIO agrupado exatamente dentro de sua porção bíblica correspondente.\n' +
      'REGRAS INEGOCIÁVEIS:\n' +
      '1. DESCARTAR completamente: notas de rodapé, números de página, cabeçalhos repetidos e qualquer material não pertencente ao comentário.\n' +
      '2. Cada entrada deve ter: {"book": 1..73, "chapter": 0..150, "fromVerse": 0..176, "toVerse": 0..176, "text": "<p>...</p>"}.\n' +
      '   - Introdução de um livro bíblico: chapter=0, fromVerse=0, toVerse=0.\n' +
      '   - Visão geral de um capítulo inteiro: chapter=N, fromVerse=0, toVerse=0.\n' +
      '   - Porção de versículos (ex.: 1.1-5): chapter=1, fromVerse=1, toVerse=5.\n' +
      '   - Versículo único (ex.: 1.3): chapter=1, fromVerse=3, toVerse=3.\n' +
      '3. Mantenha TODO o conteúdo explicativo daquela porção sem resumir, formatado em HTML limpo e fechado (<p>, <b>, <i>, <ul>, <li>, <br/>).\n' +
      '4. Se o texto no início deste bloco for continuação direta da última porção do bloco anterior, coloque "continuationOfPrevious": true nesse item.\n' +
      '5. Use numeração canônica padrão 1..66 (67..73 deuterocanônicos).\n' +
      'RESPONDA APENAS COM JSON VÁLIDO no formato:\n' +
      '{"currentBook":45,"currentChapter":1,"entries":[{"book":45,"chapter":1,"fromVerse":1,"toVerse":7,"text":"<p>...</p>","continuationOfPrevious":false}]}'
    );
  }

  // dictionary
  return (
    'Você é um motor de extração de Dicionário Bíblico para geração de módulo MySword (.dct.mybible).\n' +
    'EXTRAIA TODOS OS VERBETES completos do trecho fornecido.\n' +
    'REGRAS INEGOCIÁVEIS:\n' +
    '1. DESCARTAR completamente: notas de rodapé, números de página, cabeçalhos-guia no topo da página (ex.: "ABRAÃO — ALIANÇA"), letras divisórias soltas ("A", "B") e qualquer ruído editorial.\n' +
    '2. Cada verbete deve conter TUDO o que pertence àquele termo, sem resumir, em HTML limpo (<p>, <b>, <i>, <br/>).\n' +
    '3. REMISSIVAS / APONTAMENTOS ENTRE VERBETES (MUITO IMPORTANTE):\n' +
    '   - Sempre que um verbete apontar para outro verbete (ex.: "ABRAM. Veja Abraão", "Ver ALIANÇA", "Cf. Graça", "→ Jerusalém", "Mesmo que ..."), ' +
    '     CRIE o verbete normalmente e preencha "redirectTo" (quando o verbete apenas remete a outro) e/ou "seeAlso": ["TermoDestino"] (quando cita outros verbetes para consulta), ' +
    '     e no HTML inclua o link clicável <a href="d TermoDestino">TermoDestino</a>.\n' +
    '4. Se o início do bloco for continuação direta do último verbete do bloco anterior, coloque "continuationOfPrevious": true nesse item.\n' +
    'RESPONDA APENAS COM JSON VÁLIDO no formato:\n' +
    '{"lastWord":"Abraão","entries":[{"word":"Abraão","text":"<p>...</p>","redirectTo":"","seeAlso":[],"continuationOfPrevious":false}]}'
  );
}

function sanitizeBibleVerseText(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\s*[a-z*†‡\d]{1,3}\s*\]/gi, '')
    .replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰†‡]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureSimpleClosedHtml(raw) {
  let txt = String(raw || '').trim();
  if (!txt) return '';
  if (!/<(?:p|div|br|ul|ol|li|b|i|strong|em|h[1-6]|a)\b/i.test(txt)) {
    return txt
      .split(/\n\n+/)
      .map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br/>')}</p>`)
      .join('');
  }
  // Remove scripts/styles por segurança
  txt = txt.replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, '').trim();
  return txt;
}

// Fallback determinístico caso a IA esteja indisponível em algum bloco
function parseChunkDeterministicFallback(chunkText, kind, rolling) {
  const lines = String(chunkText || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = [];
  let curBook = rolling.currentBook || 1;
  let curChap = rolling.currentChapter || 1;

  if (kind === 'bible') {
    let curVerse = null;
    for (const ln of lines) {
      const mBook = ln.match(/^(?:LIVRO\s+DE\s+|EVANGELHO\s+SEGUNDO\s+)?([1-3]?\s*[A-Za-zÀ-ÖØ-öø-ÿ]{2,22})$/i);
      if (mBook) {
        const bId = resolveBookIdFlexible(mBook[1], 0);
        if (bId > 0) {
          curBook = bId;
          curChap = 1;
          continue;
        }
      }
      const mChap = ln.match(/^(?:cap[íi]tulo|cap\.?|salmo)\s+(\d{1,3})\b/i);
      if (mChap) {
        curChap = Math.max(1, Number(mChap[1]) || 1);
        continue;
      }
      const mRef = ln.match(/^([1-3]?\s*[A-Za-zÀ-ÖØ-öø-ÿ]{2,20})\.?\s+(\d{1,3})\s*[:.]\s*(\d{1,3})\s+(.+)$/);
      if (mRef) {
        const bId = resolveBookIdFlexible(mRef[1], 0);
        if (bId > 0) {
          if (curVerse) out.push(curVerse);
          curBook = bId;
          curChap = Number(mRef[2]) || 1;
          curVerse = {
            book: curBook,
            chapter: curChap,
            verse: Number(mRef[3]) || 1,
            text: sanitizeBibleVerseText(mRef[4])
          };
          continue;
        }
      }
      const mV = ln.match(/^(\d{1,3})\s+(.{4,})$/);
      if (mV && Number(mV[1]) >= 1 && Number(mV[1]) <= 176) {
        if (curVerse) out.push(curVerse);
        curVerse = {
          book: curBook,
          chapter: curChap,
          verse: Number(mV[1]),
          text: sanitizeBibleVerseText(mV[2])
        };
        continue;
      }
      if (curVerse) {
        curVerse.text = `${curVerse.text} ${sanitizeBibleVerseText(ln)}`.trim();
      }
    }
    if (curVerse) out.push(curVerse);
    return { currentBook: curBook, currentChapter: curChap, entries: out };
  }

  if (kind === 'commentary') {
    let cur = null;
    for (const ln of lines) {
      const mFull = ln.match(/^([1-3]?\s*[A-Za-zÀ-ÖØ-öø-ÿ]{2,20})\.?\s+(\d{1,3})\s*[:.]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*(?:[-–—:|]\s*)?(.*)$/);
      if (mFull) {
        const bId = resolveBookIdFlexible(mFull[1], 0);
        if (bId > 0) {
          if (cur) out.push(cur);
          curBook = bId;
          curChap = Number(mFull[2]) || 1;
          const fv = Number(mFull[3]) || 1;
          const tv = mFull[4] ? Math.max(fv, Number(mFull[4]) || fv) : fv;
          cur = { book: curBook, chapter: curChap, fromVerse: fv, toVerse: tv, text: mFull[5] || '' };
          continue;
        }
      }
      const mShort = ln.match(/^(?:v\.?|vv\.?|vers[íi]culos?)\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*[:.\-–—]?\s*(.*)$/i);
      if (mShort) {
        if (cur) out.push(cur);
        const fv = Number(mShort[1]) || 1;
        const tv = mShort[2] ? Math.max(fv, Number(mShort[2]) || fv) : fv;
        cur = { book: curBook, chapter: curChap, fromVerse: fv, toVerse: tv, text: mShort[3] || '' };
        continue;
      }
      if (cur) {
        cur.text = cur.text ? `${cur.text}\n${ln}` : ln;
      }
    }
    if (cur) out.push(cur);
    return {
      currentBook: curBook,
      currentChapter: curChap,
      entries: out.filter((e) => e.text.trim()).map((e) => ({ ...e, text: ensureSimpleClosedHtml(e.text) }))
    };
  }

  // dictionary fallback
  let cur = null;
  for (const ln of lines) {
    const mSplit = ln.match(/^([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-Za-zÀ-ÖØ-öø-ÿ0-9\s,'()-]{1,55}?)\s*(?:\.\s+|\s*[—–:]\s+)(.{4,})$/);
    if (mSplit && mSplit[1].split(/\s+/).length <= 5) {
      if (cur) out.push(cur);
      cur = { word: mSplit[1].trim(), text: mSplit[2].trim(), redirectTo: '', seeAlso: [] };
      continue;
    }
    if (cur) {
      cur.text += `\n${ln}`;
    }
  }
  if (cur) out.push(cur);
  return {
    lastWord: out.length ? out[out.length - 1].word : rolling.lastWord,
    entries: out.map((e) => ({ ...e, text: ensureSimpleClosedHtml(e.text) }))
  };
}

// ============================================================================
// 6. PÓS-PROCESSAMENTO DE LINKS CRUZADOS DE DICIONÁRIO ("VER ...", "VEJA ...")
// ============================================================================

function postProcessDictionaryCrossRefs(entries) {
  if (!Array.isArray(entries) || !entries.length) return { entries: [], linkCount: 0 };

  // Constrói índice canônico dos verbetes existentes (normalizado -> nome exato)
  const headwordIndex = new Map();
  for (const e of entries) {
    const w = String((e && e.word) || '').trim();
    if (!w) continue;
    const norm = normalizeTermFold(w);
    if (norm && !headwordIndex.has(norm)) {
      headwordIndex.set(norm, w);
    }
  }

  const resolveExistingTarget = (rawTarget) => {
    const clean = String(rawTarget || '')
      .replace(/^["'“”‘’(\[]+|["'“”‘’)\].;,:\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length < 2 || clean.length > 70) return '';
    const norm = normalizeTermFold(clean);
    if (headwordIndex.has(norm)) return headwordIndex.get(norm);
    // Tenta singular simples
    if (norm.endsWith('s') && headwordIndex.has(norm.slice(0, -1))) {
      return headwordIndex.get(norm.slice(0, -1));
    }
    return clean;
  };

  let linkCount = 0;
  const crossRefRegex = /\b(Veja(?:\s+tamb[ée]m)?|Ver(?:\s+tamb[ée]m)?|V\.(?:\s*tb\.?)?|Consulte|Cf\.|Mesmo\s+que|Sin[ôo]nimo\s+de|Vide)\s+([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-Za-zÀ-ÖØ-öø-ÿ0-9'-]+(?:\s+(?:de|da|do|dos|das|e|[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-Za-zÀ-ÖØ-öø-ÿ0-9'-]+)){0,3})/g;

  const processed = entries.map((entry) => {
    const word = String(entry.word || '').trim();
    const selfNorm = normalizeTermFold(word);
    let html = ensureSimpleClosedHtml(entry.text || '');

    // 1. Normaliza links <a href="d ..."> já gerados pela IA contra o índice real de verbetes
    html = html.replace(
      /<a\b[^>]*\bhref\s*=\s*["'](?:#|d\s+)([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, rawTarget, label) => {
        const resolved = resolveExistingTarget(rawTarget);
        if (!resolved) return label;
        linkCount++;
        const cleanLabel = String(label || resolved).replace(/<[^>]+>/g, '').trim() || resolved;
        return `<a href="d ${escapeHtml(resolved)}">${escapeHtml(cleanLabel)}</a>`;
      }
    );

    // 2. Se a IA marcou redirectTo (verbete remissivo puro), garante link direto
    const redirectTarget = resolveExistingTarget(entry.redirectTo || '');
    if (redirectTarget && normalizeTermFold(redirectTarget) !== selfNorm) {
      const alreadyHasLink = new RegExp(`href\\s*=\\s*["']d\\s+${redirectTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(html);
      if (!alreadyHasLink) {
        linkCount++;
        const plainLen = html.replace(/<[^>]+>/g, '').trim().length;
        if (plainLen < 45) {
          html = `<p>Veja <a href="d ${escapeHtml(redirectTarget)}">${escapeHtml(redirectTarget)}</a>.</p>`;
        } else {
          html += `<p><b>Verbete principal:</b> <a href="d ${escapeHtml(redirectTarget)}">${escapeHtml(redirectTarget)}</a></p>`;
        }
      }
    }

    // 3. Detecta padrões textuais ("Veja ...", "Ver ...", "Cf. ...") que ainda não viraram <a>
    const parts = html.split(/(<a\b[^>]*>[\s\S]*?<\/a>)/gi);
    for (let i = 0; i < parts.length; i += 2) {
      parts[i] = parts[i].replace(crossRefRegex, (full, cue, rawCandidate) => {
        const target = resolveExistingTarget(rawCandidate);
        if (!target || normalizeTermFold(target) === selfNorm) return full;
        // Só converte automaticamente quando o alvo existe no dicionário OU quando é verbete remissivo curto
        const existsInDict = headwordIndex.has(normalizeTermFold(target));
        const isShortStub = html.replace(/<[^>]+>/g, '').trim().length < 90;
        if (!existsInDict && !isShortStub) return full;
        linkCount++;
        return `${cue} <a href="d ${escapeHtml(target)}">${escapeHtml(target)}</a>`;
      });
    }
    html = parts.join('');

    // 4. Anexa "Veja também" de seeAlso que ainda não estejam linkados no corpo
    const seeAlsoList = Array.isArray(entry.seeAlso) ? entry.seeAlso : [];
    const extraLinks = [];
    for (const rawTarget of seeAlsoList) {
      const resolved = resolveExistingTarget(rawTarget);
      if (!resolved || normalizeTermFold(resolved) === selfNorm) continue;
      if (!headwordIndex.has(normalizeTermFold(resolved)) && !redirectTarget) continue;
      const alreadyLinked = new RegExp(`href\\s*=\\s*["']d\\s+${resolved.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(html);
      if (!alreadyLinked && !extraLinks.includes(resolved)) {
        extraLinks.push(resolved);
      }
    }
    if (extraLinks.length > 0) {
      linkCount += extraLinks.length;
      const linksHtml = extraLinks
        .map((t) => `<a href="d ${escapeHtml(t)}">${escapeHtml(t)}</a>`)
        .join(', ');
      html += `<p><b>Veja também:</b> ${linksHtml}.</p>`;
    }

    return { word, text: html };
  });

  return { entries: processed, linkCount };
}

// ============================================================================
// 7. PIPELINE AUTÔNOMO COMPLETO (ORQUESTRADOR PRINCIPAL)
// ============================================================================

export async function runAutonomousMySwordPipeline({
  filePath,
  kind = 'dictionary',
  meta = {},
  projectId = '',
  onProgress = () => {},
  onLog = () => {},
  onBgStateChange = null,
  signal = null
} = {}) {
  const safeKind = ['bible', 'commentary', 'dictionary'].includes(kind) ? kind : 'dictionary';
  const cleanPath = String(filePath || '').trim();
  if (!cleanPath) {
    throw new Error('Selecione um arquivo (PDF, EPUB, DOCX, HTML ou TXT) para iniciar.');
  }

  const kindNames = {
    bible: 'Bíblia',
    commentary: 'Comentário',
    dictionary: 'Dicionário'
  };

  const baseTitle = String(meta.title || '').trim()
    || cleanPath.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');

  const logEvent = (text, level = 'info') => {
    const clean = String(text || '').trim();
    if (!clean) return;
    try {
      onLog(clean, level);
    } catch (err) {
      // ignora callback desmontado
    }
  };

  const bgTask = startBackgroundTask({
    title: `Criador MySword (${kindNames[safeKind]}): ${baseTitle}`,
    kind: 'mysword_builder',
    instance: hasGeminiApiKey() ? 'pro' : 'free',
    total: 100,
    detail: 'Iniciando análise autônoma do arquivo...',
    canPause: true,
    onPause: () => {
      logEvent('Criação pausada pelo usuário.', 'warn');
      if (typeof onBgStateChange === 'function') onBgStateChange('paused');
    },
    onResume: () => {
      logEvent('Criação retomada.', 'info');
      if (typeof onBgStateChange === 'function') onBgStateChange('running');
    },
    onStop: () => {
      logEvent('Cancelamento solicitado.', 'warn');
      if (typeof onBgStateChange === 'function') onBgStateChange('cancelled');
    }
  });

  const emit = (info) => {
    const pct = Math.max(0, Math.min(100, Math.round(Number(info.pct) || 0)));
    bgTask.update({
      done: pct,
      total: 100,
      currentItem: info.message || '',
      detail: info.detail || ''
    });
    try {
      onProgress({ ...info, pct });
    } catch (err) {
      // ignora callback de UI desmontada
    }
  };

  const now = Date.now();
  const project = {
    id: projectId || `msproj_${now}`,
    kind: safeKind,
    sourceFilePath: cleanPath,
    createdAt: now,
    updatedAt: now,
    lastCompiledPath: '',
    lastCompiledAt: 0,
    stagingPath: '',
    stagingCompiledAt: 0,
    introduction: '',
    pipelineReport: null,
    meta: {
      title: baseTitle,
      abbreviation: String(meta.abbreviation || '').trim() || suggestAbbreviationFromTitle(baseTitle, safeKind),
      description: String(meta.description || baseTitle).trim(),
      comments: String(meta.comments || '').trim(),
      author: String(meta.author || '').trim(),
      publisher: String(meta.publisher || '').trim(),
      language: String(meta.language || 'PT').trim().toUpperCase() || 'PT',
      version: String(meta.version || '1.0').trim() || '1.0',
      rightToLeft: Boolean(meta.rightToLeft)
    },
    entries: []
  };

  logEvent(`Iniciando criação autônoma (${kindNames[safeKind]}): ${baseTitle}`);

  try {
    // ------------------------------------------------------------------
    // ETAPA 1: LEITURA + OCR INTELIGENTE
    // ------------------------------------------------------------------
    const extracted = await readAndOcrSourceFile(cleanPath, {
      onProgress: emit,
      onLog: logEvent,
      bgTask,
      signal
    });

    if (isUserAborted(bgTask, signal)) {
      throw createAbortError('Criação interrompida pelo usuário.');
    }

    if (!extracted.pages.length) {
      throw new Error('Nenhum conteúdo legível foi encontrado neste arquivo.');
    }

    logEvent(
      `Leitura finalizada: ${extracted.pages.length.toLocaleString('pt-BR')} pág./seção(ões) ` +
      `(digital: ${extracted.stats.digitalPages}, OCR local: ${extracted.stats.mlKitOcrPages}, Vision: ${extracted.stats.visionOcrPages}).`
    );

    if (!meta.title && extracted.meta && extracted.meta.title) {
      project.meta.title = extracted.meta.title;
      project.meta.description = extracted.meta.title;
      if (!meta.abbreviation) {
        project.meta.abbreviation = suggestAbbreviationFromTitle(extracted.meta.title, safeKind);
      }
    }
    if (!project.meta.author && extracted.meta && extracted.meta.author) {
      project.meta.author = extracted.meta.author;
    }
    if (!project.meta.publisher && extracted.meta && extracted.meta.publisher) {
      project.meta.publisher = extracted.meta.publisher;
    }

    // ------------------------------------------------------------------
    // ETAPA 2: LIMPEZA DE CABEÇALHOS, NÚMEROS DE PÁGINA E RODAPÉS
    // ------------------------------------------------------------------
    emit({
      stage: 'cleaning',
      pct: 34,
      message: 'Removendo cabeçalhos repetidos, números de página e notas de rodapé...',
      detail: `${extracted.pages.length.toLocaleString('pt-BR')} ${Number(extracted.pages.length)===1?'página':'páginas'}/seção(ões) analisadas`
    });

    const cleanedPages = cleanNoiseAcrossPages(extracted.pages, safeKind);

    // ------------------------------------------------------------------
    // ETAPA 3: DETECÇÃO DE PRÉ-TEXTO, INTRODUÇÃO, CORPO E PÓS-TEXTO
    // ------------------------------------------------------------------
    emit({
      stage: 'boundaries',
      pct: 38,
      message: 'Identificando Introdução e descartando capas, sumário, catalogação e pós-texto...',
      detail: hasGeminiApiKey() ? 'Usando IA para mapear estrutura do livro' : 'Usando análise estrutural local'
    });
    logEvent('Mapeando início/fim da obra e descartando pré-texto e pós-texto...');

    const bounds = await detectDocumentBoundaries(
      cleanedPages,
      extracted.outline,
      safeKind,
      project.meta,
      { bgTask, signal, onLog: logEvent }
    );

    if (isUserAborted(bgTask, signal)) {
      throw createAbortError('Criação interrompida pelo usuário.');
    }

    if (!meta.title && bounds.detectedTitle) {
      project.meta.title = bounds.detectedTitle;
      project.meta.description = bounds.detectedTitle;
    }
    if (!project.meta.author && bounds.detectedAuthor) {
      project.meta.author = bounds.detectedAuthor;
    }

    const introPages = (bounds.introStartPage > 0 && bounds.introEndPage >= bounds.introStartPage)
      ? cleanedPages.filter((p) => p.pageNumber >= bounds.introStartPage && p.pageNumber <= bounds.introEndPage)
      : [];

    const bodyPages = cleanedPages.filter(
      (p) => p.pageNumber >= bounds.bodyStartPage && p.pageNumber <= bounds.bodyEndPage && p.cleanedText
    );

    logEvent(
      `Estrutura definida (${bounds.source === 'ai' ? 'IA' : 'local'}): corpo págs. ${bounds.bodyStartPage}–${bounds.bodyEndPage}` +
      (introPages.length ? ` • Introdução págs. ${bounds.introStartPage}–${bounds.introEndPage}.` : ' • sem Introdução separada.')
    );

    if (!bodyPages.length) {
      throw new Error('Após descartar páginas iniciais/finais, não restou conteúdo no corpo principal.');
    }

    // Limpa e preserva a Introdução (se existir)
    let cleanedIntro = '';
    if (introPages.length > 0) {
      emit({
        stage: 'intro',
        pct: 42,
        message: 'Preparando a Introdução da obra...',
        detail: `Páginas ${bounds.introStartPage}–${bounds.introEndPage}`
      });
      cleanedIntro = await cleanIntroductionText(introPages, safeKind, { bgTask, signal, onLog: logEvent });
      project.introduction = cleanedIntro;
      logEvent('Introdução preparada e preservada.');
    }

    // ------------------------------------------------------------------
    // ETAPA 4: EXTRAÇÃO ESTRUTURADA AUTÔNOMA POR BLOCOS
    // ------------------------------------------------------------------
    const chunks = buildChunksFromPages(bodyPages, CHUNK_CHAR_BUDGET);
    const systemPrompt = buildSystemPromptForKind(safeKind);
    const rolling = {
      currentBook: 1,
      currentChapter: 1,
      lastWord: ''
    };
    const collectedEntries = [];
    let aiChunksUsed = 0;
    let fallbackChunksUsed = 0;

    logEvent(`Dividido em ${chunks.length.toLocaleString('pt-BR')} ${Number(chunks.length)===1?'bloco':'blocos'} para estruturação autônoma.`);

    for (let idx = 0; idx < chunks.length; idx++) {
      await bgTask.waitIfPaused(signal);
      if (isUserAborted(bgTask, signal)) {
        throw createAbortError('Criação interrompida pelo usuário.');
      }

      const chunkPages = chunks[idx];
      const pFirst = chunkPages[0].pageNumber;
      const pLast = chunkPages[chunkPages.length - 1].pageNumber;
      const pctNow = 44 + Math.round((idx / Math.max(1, chunks.length)) * 44);

      emit({
        stage: 'extracting',
        pct: pctNow,
        message: `Estruturando bloco ${idx + 1} de ${chunks.length} (págs. ${pFirst}–${pLast})...`,
        detail: `${collectedEntries.length.toLocaleString('pt-BR')} ${Number(collectedEntries.length)===1?'registro':'registros'} extraído(s) • IA: ${aiChunksUsed} • Local: ${fallbackChunksUsed}`
      });

      const chunkText = chunkPages
        .map((p) => (p.title ? `### ${p.title}\n${p.cleanedText}` : p.cleanedText))
        .join('\n\n');

      let parsedChunk = null;

      if (hasGeminiApiKey()) {
        const ctxHeader = safeKind === 'dictionary'
          ? `Obra: ${project.meta.title}\nÚltimo verbete do bloco anterior: ${rolling.lastWord || '(início do dicionário)'}\n`
          : `Obra: ${project.meta.title}\nContexto anterior: Livro ${rolling.currentBook} (${getBookName(rolling.currentBook)}), Capítulo ${rolling.currentChapter}\n`;

        try {
          const aiRes = await callAiWithCascade({
            forceTier: 'balanced',
            thinkingLevel: 'LOW',
            maxOutputTokens: 8192,
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
            bgTask,
            signal,
            onLog: logEvent,
            systemInstruction: systemPrompt,
            contents: [{
              role: 'user',
              parts: [{ text: `${ctxHeader}\nTRECHO (páginas ${pFirst} a ${pLast}):\n${chunkText}` }]
            }]
          });
          parsedChunk = parseJsonFlexible(aiRes && aiRes.text);
          if (parsedChunk && Array.isArray(parsedChunk.entries)) {
            aiChunksUsed++;
          } else {
            parsedChunk = null;
            logEvent(`Bloco ${idx + 1}/${chunks.length}: resposta fora do padrão JSON, aplicando leitura local.`, 'warn');
          }
        } catch (err) {
          if ((err && err.code === 'ABORTED') || isUserAborted(bgTask, signal)) {
            throw createAbortError('Criação interrompida pelo usuário.');
          }
          appLogger.warn('MSB_V2', `Bloco ${idx + 1}: erro na IA, usando fallback estrutural.`, err);
          logEvent(`Bloco ${idx + 1}/${chunks.length}: alternado para extração local (${(err && err.message) || 'falha temporária'}).`, 'warn');
          parsedChunk = null;
        }
      }

      if (!parsedChunk) {
        parsedChunk = parseChunkDeterministicFallback(chunkText, safeKind, rolling);
        fallbackChunksUsed++;
      }

      if (parsedChunk.currentBook) {
        rolling.currentBook = resolveBookIdFlexible(parsedChunk.currentBook, rolling.currentBook);
      }
      if (Number(parsedChunk.currentChapter) > 0) {
        rolling.currentChapter = Number(parsedChunk.currentChapter);
      }
      if (parsedChunk.lastWord) {
        rolling.lastWord = String(parsedChunk.lastWord).trim();
      }

      const items = Array.isArray(parsedChunk.entries) ? parsedChunk.entries : [];
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const isCont = Boolean(rawItem.continuationOfPrevious);

        if (safeKind === 'bible') {
          const text = sanitizeBibleVerseText(rawItem.text || rawItem.scripture || '');
          if (!text) continue;
          if (isCont && collectedEntries.length > 0) {
            collectedEntries[collectedEntries.length - 1].text =
              `${collectedEntries[collectedEntries.length - 1].text} ${text}`.trim();
            continue;
          }
          const b = resolveBookIdFlexible(rawItem.book, rolling.currentBook || 1);
          const c = Math.max(1, Math.min(151, Math.trunc(Number(rawItem.chapter) || rolling.currentChapter || 1)));
          const v = Math.max(1, Math.min(176, Math.trunc(Number(rawItem.verse) || 1)));
          rolling.currentBook = b;
          rolling.currentChapter = c;
          collectedEntries.push({ book: b, chapter: c, verse: v, text });
        } else if (safeKind === 'commentary') {
          const text = ensureSimpleClosedHtml(rawItem.text || rawItem.data || '');
          if (!text) continue;
          if (isCont && collectedEntries.length > 0) {
            collectedEntries[collectedEntries.length - 1].text += text;
            continue;
          }
          const b = resolveBookIdFlexible(rawItem.book, rolling.currentBook || 1);
          const c = Math.max(0, Math.min(151, Math.trunc(Number(rawItem.chapter ?? rolling.currentChapter) || 0)));
          const fv = Math.max(0, Math.min(176, Math.trunc(Number(rawItem.fromVerse ?? rawItem.verse ?? 0) || 0)));
          const tv = Math.max(fv, Math.min(176, Math.trunc(Number(rawItem.toVerse ?? fv) || fv)));
          rolling.currentBook = b;
          if (c > 0) rolling.currentChapter = c;
          collectedEntries.push({ book: b, chapter: c, fromVerse: fv, toVerse: tv, text });
        } else {
          const word = String(rawItem.word || rawItem.term || '').trim();
          const text = ensureSimpleClosedHtml(rawItem.text || rawItem.data || '');
          if (!text && !rawItem.redirectTo) continue;
          if (isCont && collectedEntries.length > 0) {
            collectedEntries[collectedEntries.length - 1].text += text;
            continue;
          }
          if (!word) continue;
          rolling.lastWord = word;
          collectedEntries.push({
            word,
            text: text || `<p>Veja <a href="d ${escapeHtml(rawItem.redirectTo)}">${escapeHtml(rawItem.redirectTo)}</a>.</p>`,
            redirectTo: String(rawItem.redirectTo || '').trim(),
            seeAlso: Array.isArray(rawItem.seeAlso) ? rawItem.seeAlso : []
          });
        }
      }

      // Checkpoint incremental no disco a cada 3 blocos (salva progresso contra fechamento do app)
      if (((idx + 1) % 3 === 0 || idx === chunks.length - 1) && collectedEntries.length > 0) {
        project.entries = collectedEntries.map((e) => ({ ...e }));
        project.updatedAt = Date.now();
        await nativeBridge.msbSaveProject(project).catch(() => {});
        logEvent(`Progresso salvo (${idx + 1}/${chunks.length} blocos • ${collectedEntries.length.toLocaleString('pt-BR')} registros).`);
      }

      // Pausa breve entre blocos de IA para evitar rajadas 429 em livros longos
      if (hasGeminiApiKey() && idx + 1 < chunks.length) {
        const paceMs = Math.max(250, Math.min(1500, Number(getBackgroundPacingDelayMs('free')) || 400));
        await bgTask.sleepWithControls(paceMs, { externalSignal: signal });
      }
    }

    // ------------------------------------------------------------------
    // ETAPA 5: PÓS-PROCESSAMENTO FINAL (INTRODUÇÃO + LINKS CRUZADOS + DEDUP)
    // ------------------------------------------------------------------
    emit({
      stage: 'postprocess',
      pct: 90,
      message: 'Finalizando organização, Introdução e referências cruzadas...',
      detail: `${collectedEntries.length.toLocaleString('pt-BR')} registros coletados`
    });
    logEvent(`Organizando ${collectedEntries.length.toLocaleString('pt-BR')} registros coletados...`);

    let finalEntries = [];
    let dictCrossRefCount = 0;

    if (safeKind === 'bible') {
      const byKey = new Map();
      for (const e of collectedEntries) {
        const k = `${e.book}:${e.chapter}:${e.verse}`;
        const prev = byKey.get(k);
        if (!prev || e.text.length > prev.text.length) {
          byKey.set(k, e);
        }
      }
      finalEntries = Array.from(byKey.values()).sort((a, b) =>
        (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse)
      );
    } else if (safeKind === 'commentary') {
      const byKey = new Map();
      for (const e of collectedEntries) {
        const k = `${e.book}:${e.chapter}:${e.fromVerse}:${e.toVerse}`;
        const prev = byKey.get(k);
        if (!prev) {
          byKey.set(k, { ...e });
        } else if (!prev.text.includes(e.text)) {
          prev.text += e.text;
        }
      }
      finalEntries = Array.from(byKey.values()).sort((a, b) =>
        (a.book - b.book) || (a.chapter - b.chapter) || (a.fromVerse - b.fromVerse) || (a.toVerse - b.toVerse)
      );
      if (cleanedIntro) {
        const firstBook = finalEntries.length ? finalEntries[0].book : 1;
        const existingIntro = finalEntries.find((e) => e.book === firstBook && e.chapter === 0);
        if (existingIntro) {
          existingIntro.text = `${cleanedIntro}<hr/>${existingIntro.text}`;
        } else {
          finalEntries.unshift({
            book: firstBook,
            chapter: 0,
            fromVerse: 0,
            toVerse: 0,
            text: cleanedIntro
          });
        }
      }
    } else {
      const withIntro = [...collectedEntries];
      if (cleanedIntro) {
        const hasIntroEntry = withIntro.some((e) => normalizeTermFold(e.word) === 'introducao');
        if (!hasIntroEntry) {
          withIntro.unshift({
            word: 'Introdução',
            text: cleanedIntro,
            redirectTo: '',
            seeAlso: []
          });
        }
      }
      const postRes = postProcessDictionaryCrossRefs(withIntro);
      finalEntries = postRes.entries;
      dictCrossRefCount = postRes.linkCount;
    }

    if (!finalEntries.length) {
      throw new Error('Não foi possível extrair registros válidos do arquivo selecionado. Verifique se o tipo escolhido corresponde ao conteúdo da obra.');
    }

    project.entries = finalEntries;
    project.updatedAt = Date.now();
    project.pipelineReport = {
      finishedAt: Date.now(),
      format: extracted.format,
      totalPages: extracted.stats.totalPages,
      digitalPages: extracted.stats.digitalPages,
      mlKitOcrPages: extracted.stats.mlKitOcrPages,
      visionOcrPages: extracted.stats.visionOcrPages,
      emptyPages: extracted.stats.emptyPages,
      discardedFrontPages: Math.max(0, bounds.bodyStartPage - 1 - introPages.length),
      discardedBackPages: Math.max(0, extracted.stats.totalPages - bounds.bodyEndPage),
      hasIntroduction: Boolean(cleanedIntro),
      introPagesCount: introPages.length,
      bodyPagesCount: bodyPages.length,
      chunksProcessed: chunks.length,
      aiChunksUsed,
      fallbackChunksUsed,
      entryCount: finalEntries.length,
      dictCrossRefCount,
      boundarySource: bounds.source
    };

    await nativeBridge.msbSaveProject(project).catch(() => {});

    // ------------------------------------------------------------------
    // ETAPA 6: COMPILAÇÃO ATÔMICA EM STAGING (PRONTO PARA TESTE)
    // ------------------------------------------------------------------
    emit({
      stage: 'compiling',
      pct: 95,
      message: 'Montando banco SQLite MySword e executando auditoria de integridade...',
      detail: `${finalEntries.length.toLocaleString('pt-BR')} registros`
    });
    logEvent(`Compilando banco SQLite MySword (${finalEntries.length.toLocaleString('pt-BR')} registros)...`);

    const compileRes = await nativeBridge.msbCompileProject(project, 'STAGING', true);
    if (!compileRes || !compileRes.ok) {
      const msg = (compileRes && compileRes.message) || 'Falha na compilação do módulo para testes.';
      throw new Error(msg);
    }

    project.stagingPath = compileRes.outputPath || '';
    project.stagingCompiledAt = Date.now();
    await nativeBridge.msbSaveProject(project).catch(() => {});

    emit({
      stage: 'ready',
      pct: 100,
      message: 'Módulo pronto para testar!',
      detail: `${compileRes.fileName} • ${finalEntries.length.toLocaleString('pt-BR')} registros`
    });
    logEvent(`Módulo pronto para teste: ${compileRes.fileName} (${finalEntries.length.toLocaleString('pt-BR')} registros).`, 'success');

    bgTask.finish(`Módulo ${compileRes.fileName} pronto para teste (${finalEntries.length.toLocaleString('pt-BR')} registros).`);

    return {
      ok: true,
      project,
      compileResult: compileRes,
      report: project.pipelineReport
    };
  } catch (err) {
    if (err && err.code === 'ABORTED') {
      if (!bgTask.isStopped()) {
        stopBackgroundTask();
      }
      logEvent('Criação cancelada.', 'warn');
    } else {
      const msg = (err && err.message) || 'Erro durante a criação do módulo MySword.';
      bgTask.fail(msg);
      logEvent(`Erro: ${msg}`, 'error');
    }
    throw err;
  }
}

// ============================================================================
// 8. CONTROLADOR SINGLETON PERSISTENTE (SOBREVIVE À TROCA DE ABA / TELA)
// ============================================================================

const MAX_JOB_LOGS = 40;
const jobListeners = new Set();

const jobState = {
  id: '',
  status: 'idle', // idle | running | paused | ready | error | cancelled
  filePath: '',
  kind: 'dictionary',
  title: '',
  startedAt: 0,
  finishedAt: 0,
  progress: {
    stage: '',
    pct: 0,
    message: '',
    detail: ''
  },
  logs: [],
  project: null,
  compileResult: null,
  report: null,
  error: '',
  abortController: null
};

function notifyJobListeners() {
  const snap = getMySwordJobSnapshot();
  for (const fn of Array.from(jobListeners)) {
    try {
      fn(snap);
    } catch (err) {
      // ignora erro em ouvinte desmontado
    }
  }
}

function appendJobLog(text, level = 'info') {
  const clean = String(text || '').trim();
  if (!clean) return;
  const last = jobState.logs[jobState.logs.length - 1];
  if (last && last.text === clean) return;
  jobState.logs.push({
    ts: Date.now(),
    text: clean,
    level: level || 'info'
  });
  if (jobState.logs.length > MAX_JOB_LOGS) {
    jobState.logs.splice(0, jobState.logs.length - MAX_JOB_LOGS);
  }
}

export function getMySwordJobSnapshot() {
  return {
    id: jobState.id,
    status: jobState.status,
    filePath: jobState.filePath,
    kind: jobState.kind,
    title: jobState.title,
    startedAt: jobState.startedAt,
    finishedAt: jobState.finishedAt,
    progress: { ...jobState.progress },
    logs: jobState.logs.slice(),
    project: jobState.project,
    compileResult: jobState.compileResult,
    report: jobState.report,
    error: jobState.error
  };
}

export function subscribeMySwordJob(listener) {
  if (typeof listener !== 'function') return () => {};
  jobListeners.add(listener);
  return () => {
    jobListeners.delete(listener);
  };
}

export function pauseMySwordJob() {
  if (jobState.status !== 'running') return false;
  const ok = pauseBackgroundTask();
  if (ok) {
    jobState.status = 'paused';
    notifyJobListeners();
  }
  return ok;
}

export function resumeMySwordJob() {
  if (jobState.status !== 'paused') return false;
  const ok = resumeBackgroundTask();
  if (ok) {
    jobState.status = 'running';
    notifyJobListeners();
  }
  return ok;
}

export function cancelMySwordJob() {
  if (jobState.status !== 'running' && jobState.status !== 'paused') return false;
  if (jobState.abortController) {
    try { jobState.abortController.abort(); } catch (err) { /* noop */ }
  }
  stopBackgroundTask();
  jobState.status = 'cancelled';
  jobState.finishedAt = Date.now();
  jobState.error = 'Criação cancelada pelo usuário.';
  appendJobLog('Criação cancelada pelo usuário.', 'warn');
  notifyJobListeners();
  return true;
}

export function clearMySwordJob() {
  if (jobState.status === 'running' || jobState.status === 'paused') return false;
  jobState.id = '';
  jobState.status = 'idle';
  jobState.filePath = '';
  jobState.title = '';
  jobState.startedAt = 0;
  jobState.finishedAt = 0;
  jobState.progress = { stage: '', pct: 0, message: '', detail: '' };
  jobState.logs = [];
  jobState.project = null;
  jobState.compileResult = null;
  jobState.report = null;
  jobState.error = '';
  jobState.abortController = null;
  notifyJobListeners();
  return true;
}

export function startMySwordJob({
  filePath,
  kind = 'dictionary',
  meta = {},
  projectId = ''
} = {}) {
  if (jobState.status === 'running' || jobState.status === 'paused') {
    return Promise.resolve(getMySwordJobSnapshot());
  }

  const cleanPath = String(filePath || '').trim();
  const safeKind = ['bible', 'commentary', 'dictionary'].includes(kind) ? kind : 'dictionary';
  const baseTitle = String((meta && meta.title) || '').trim()
    || cleanPath.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');

  const runId = `job_${Date.now()}`;
  const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;

  jobState.id = runId;
  jobState.status = 'running';
  jobState.filePath = cleanPath;
  jobState.kind = safeKind;
  jobState.title = baseTitle;
  jobState.startedAt = Date.now();
  jobState.finishedAt = 0;
  jobState.progress = {
    stage: 'reading',
    pct: 2,
    message: 'Iniciando análise autônoma do arquivo...',
    detail: cleanPath.split(/[\\/]/).pop() || cleanPath
  };
  jobState.logs = [];
  jobState.project = null;
  jobState.compileResult = null;
  jobState.report = null;
  jobState.error = '';
  jobState.abortController = abortCtrl;
  notifyJobListeners();

  return runAutonomousMySwordPipeline({
    filePath: cleanPath,
    kind: safeKind,
    meta: { ...meta },
    projectId,
    signal: abortCtrl ? abortCtrl.signal : null,
    onProgress: (info) => {
      if (jobState.id !== runId) return;
      jobState.progress = {
        stage: info.stage || jobState.progress.stage,
        pct: Math.max(0, Math.min(100, Number(info.pct) || jobState.progress.pct)),
        message: info.message || jobState.progress.message,
        detail: info.detail || ''
      };
      notifyJobListeners();
    },
    onLog: (text, level) => {
      if (jobState.id !== runId) return;
      appendJobLog(text, level);
      notifyJobListeners();
    },
    onBgStateChange: (nextState) => {
      if (jobState.id !== runId) return;
      if (nextState === 'paused' && jobState.status === 'running') {
        jobState.status = 'paused';
        notifyJobListeners();
      } else if (nextState === 'running' && jobState.status === 'paused') {
        jobState.status = 'running';
        notifyJobListeners();
      } else if (nextState === 'cancelled' && (jobState.status === 'running' || jobState.status === 'paused')) {
        if (jobState.abortController) {
          try { jobState.abortController.abort(); } catch (err) { /* noop */ }
        }
        jobState.status = 'cancelled';
        jobState.finishedAt = Date.now();
        jobState.error = 'Criação cancelada pelo usuário.';
        notifyJobListeners();
      }
    }
  }).then((res) => {
    if (jobState.id !== runId) return getMySwordJobSnapshot();
    jobState.status = 'ready';
    jobState.finishedAt = Date.now();
    jobState.project = res.project;
    jobState.compileResult = res.compileResult;
    jobState.report = res.report;
    jobState.error = '';
    jobState.abortController = null;
    notifyJobListeners();
    return getMySwordJobSnapshot();
  }).catch((err) => {
    if (jobState.id !== runId) return getMySwordJobSnapshot();
    jobState.finishedAt = Date.now();
    jobState.abortController = null;
    if (err && err.code === 'ABORTED') {
      jobState.status = 'cancelled';
      jobState.error = 'Criação cancelada pelo usuário.';
    } else {
      jobState.status = 'error';
      jobState.error = (err && err.message) || 'Falha ao criar o módulo.';
    }
    notifyJobListeners();
    return getMySwordJobSnapshot();
  });
}

// FIM mysword-builder-engine.js
