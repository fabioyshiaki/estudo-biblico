/**
 * Motor do Organizador IA da Biblioteca — Dual-Instance (Pro + Free) e Segundo Plano.
 * - Executa varredura progressiva em ondas (págs. 1-2 -> 3-4 -> 5-7) com parada antecipada.
 * - Respeita a blindagem da classificação Pessoal (envia apenas os 6 campos bibliográficos).
 * - Roda em segundo plano contínuo mesmo após fechar a janela do Organizador IA,
 *   animando a estrela da barra superior (#btn-ai-quick-top) com Pausar / Retomar / Parar.
 * - Aplica espaçamento automático de RPM por instância e espera inteligente em erro 429.
 * - Falha pontual em 1 livro registra o erro e segue para o próximo sem abortar o lote.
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

const WAVE_DELAY_MS = 350;

const SYSTEM_PROMPT = [
  'Você é um catalogador bibliográfico rigoroso especializado em livros teológicos, bíblicos, acadêmicos e gerais.',
  'Sua tarefa é extrair e padronizar metadados bibliográficos REAIS a partir do nome do arquivo, metadados internos e das páginas iniciais fornecidas (capa, folha de rosto, ficha catalográfica e prefácio).',
  'Regras obrigatórias:',
  '1. Responda APENAS com um objeto JSON válido, sem texto fora do JSON.',
  '2. Nunca invente autor, editora ou ano se não aparecerem nas evidências ou se não tiver certeza bibliográfica firme.',
  '3. "title": informe o título oficial limpo da obra (com subtítulo se houver, removendo códigos, extensões ou lixo do nome de arquivo).',
  '4. "author": padronize o(s) autor(es) na ordem direta (ex.: "C. S. Lewis", "Alister McGrath", "Hernandes Dias Lopes"). Se houver mais de um, separe por "; ". Corrija acentuação quebrada.',
  '5. "bookGenre": informe o gênero bibliográfico principal em português de forma concisa (ex.: "Teologia Sistemática", "Comentário Bíblico", "Apologética", "História da Igreja", "Devocional", "Exegese", "Hermenêutica", "Filosofia", "Psicologia", "Tecnologia", "Educação", "Biografia", "Ficção"). Use 1 gênero principal (ou até 2 separados por "; ").',
  '6. "subject": informe 1 a 3 assuntos temáticos objetivos separados por "; " em português (ex.: "Cristologia; Encarnação", "Pentecostalismo; História do Brasil", "TDAH; Educação Inclusiva").',
  '7. "publisher": informe o nome limpo da editora quando constar (ex.: "Vida Nova", "CPAD", "Editora Cultura Cristã", "Thomas Nelson Brasil", "Vozes"). Se não aparecer, retorne "".',
  '8. "pubYear": retorne apenas o ano inteiro de 4 dígitos da edição (ex.: 2019) ou 0 se não constar.',
  '9. "needMorePages": retorne true APENAS se ainda faltar algum dado importante (como autor, editora ou ano) que possa aparecer nas próximas páginas iniciais (como folha de rosto ou ficha catalográfica); retorne false se os dados essenciais já foram encontrados.',
  '10. Nunca sugira nem altere a classificação Pessoal do usuário.',
  'Formato exato do JSON:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"needMorePages":false,"confidence":"alta|media|baixa","note":"resumo curto de onde obteve os dados"}'
].join('\n');

const batchState = {
  running: false,
  paused: false,
  done: 0,
  target: 0,
  ok: 0,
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
  if (batchState.recentLogs.length > 25) {
    batchState.recentLogs.length = 25;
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
  if (/^(null|none|n\/a|desconhecido|unknown|não informado|nao informado|sem gênero|sem genero|sem assunto|sem editora|-|—)$/i.test(s)) {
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
    acc.author &&
    acc.bookGenre &&
    acc.subject &&
    acc.publisher &&
    Number(acc.pubYear) > 0
  );
}

function listMissingCoreFields(acc) {
  const missing = [];
  if (!acc.author) missing.push('autor');
  if (!acc.bookGenre) missing.push('gênero');
  if (!acc.subject) missing.push('assunto');
  if (!acc.publisher) missing.push('editora');
  if (!acc.pubYear || Number(acc.pubYear) <= 0) missing.push('ano');
  return missing;
}

async function callAiWave(parts, { modelId, signal }) {
  const cfg = getGeminiConfig();
  const cascade = buildModelCascade(modelId, cfg.fallbackCascade !== false);
  let lastErr = null;

  for (let i = 0; i < cascade.length; i++) {
    const candidateModel = cascade[i];
    try {
      return await callGeminiGenerateContent({
        modelId: candidateModel,
        systemInstruction: SYSTEM_PROMPT,
        contents: [{ role: 'user', parts }],
        thinkingLevel: 'LOW',
        maxOutputTokens: 1024,
        taskKind: 'background',
        signal
      });
    } catch (err) {
      lastErr = err;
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

export async function analyzeSingleBookWithAi(book, {
  modelId = 'gemini-3.5-flash-lite',
  maxPages = 7,
  signal = null,
  onWaveStatus = null,
  waitIfPaused = null
} = {}) {
  const waves = buildProgressiveWaves(maxPages);
  const acc = {
    title: '',
    author: '',
    bookGenre: '',
    subject: '',
    publisher: '',
    pubYear: 0,
    confidence: '',
    note: ''
  };

  let totalTokensUsed = 0;
  let lastModelId = modelId;
  let lastInstance = 'free';
  let usedFailover = false;
  let failoverReason = '';
  let pagesRead = 0;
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
    const endRead = Number(inspected.endPage) || 0;
    if (endRead > pagesRead) pagesRead = endRead;

    if (wIdx > 0 && !waveText && !waveImages.length) {
      break;
    }

    const lines = [
      `Faixa atual lida: páginas/seções ${wave.startPage} até ${Math.max(wave.startPage, endRead || wave.endPage)} (limite máximo: ${maxPages})`,
      `Título atual no catálogo: ${book.title || ''}`,
      `Nome do arquivo: ${inspected.fileName || book.fileName || ''}`,
      `Pasta do arquivo: ${inspected.parentPath || ''}`,
      `Formato: ${(inspected.format || book.format || '').toUpperCase()}`
    ];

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
      lines.push(`Analise as ${waveImages.length} imagens anexadas (páginas ${wave.startPage}–${endRead || wave.endPage}) procurando título oficial, autor, gênero, assunto, editora e ano (especialmente folha de rosto e ficha catalográfica).`);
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

    if (pTitle) acc.title = pTitle;
    if (pAuthor) acc.author = pAuthor;
    if (pGenre) acc.bookGenre = pGenre;
    if (pSubject) acc.subject = pSubject;
    if (pPublisher) acc.publisher = pPublisher;
    if (pYear > 0) acc.pubYear = pYear;
    if (pConf) acc.confidence = pConf;
    if (pNote) acc.note = pNote;

    const allFound = hasAllCoreFields(acc);
    const aiWantsMore = parsed.needMorePages === true;
    const hasCoreWithoutPubYear = Boolean(acc.title && acc.author && acc.bookGenre && acc.subject && !aiWantsMore);

    if (allFound || hasCoreWithoutPubYear || !inspected.hasMorePages) {
      break;
    }

    if (wIdx < waves.length - 1 && !signal?.aborted) {
      await sleepSimple(WAVE_DELAY_MS, signal);
    }
  }

  if (!gotValidResponse) {
    throw new Error('A IA não conseguiu extrair metadados válidos deste documento.');
  }

  const finalTitle = acc.title || book.title || '';
  const pageTag = pagesRead > 0 ? `Lido até pág. ${pagesRead}` : 'Metadados';
  const metaAiNote = [
    pageTag,
    acc.confidence ? `Confiança: ${acc.confidence}` : '',
    acc.note
  ].filter(Boolean).join(' • ');

  // Grava apenas os 6 campos permitidos (Título, Autor, Gênero, Assunto, Editora, Ano); Pessoal nunca é enviado
  await updateLibraryBookMeta(book.id, {
    title: finalTitle,
    author: acc.author,
    bookGenre: acc.bookGenre,
    subject: acc.subject,
    publisher: acc.publisher,
    pubYear: acc.pubYear,
    metaSource: 'ai',
    metaAiNote
  });

  return {
    modelId: lastModelId,
    instance: lastInstance,
    usedFailover,
    failoverReason,
    tokensUsed: totalTokensUsed,
    pagesRead,
    updated: {
      title: finalTitle,
      author: acc.author,
      bookGenre: acc.bookGenre,
      subject: acc.subject,
      publisher: acc.publisher,
      pubYear: acc.pubYear,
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

export async function startLibraryAiBatch({
  limit = 10,
  maxPages = 7,
  modelId = 'gemini-3.5-flash-lite',
  personalFilter = '',
  searchQuery = '',
  onBookProcessed = null
} = {}) {
  if (batchState.running) return false;

  const batchSize = Math.max(1, Math.min(100, Number(limit) || 10));
  const queryRes = await queryLibraryBooks({
    tab: 'all',
    categoryPath: String(personalFilter || '').trim(),
    includeSubgroups: true,
    query: String(searchQuery || '').trim(),
    sortBy: 'pending_priority',
    metaStatus: 'pending',
    limit: batchSize,
    offset: 0
  });

  const queue = Array.isArray(queryRes && queryRes.items) ? queryRes.items : [];
  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum livro pendente encontrado para este filtro.');
    return false;
  }

  const instRes = resolveExecutionInstanceOrder({ taskKind: 'background' });
  const initInst = instRes.order[0] || 'free';

  batchState.running = true;
  batchState.paused = false;
  batchState.done = 0;
  batchState.target = queue.length;
  batchState.ok = 0;
  batchState.errors = 0;
  batchState.currentTitle = '';
  batchState.statusMsg = 'Preparando varredura em segundo plano...';
  batchState.activeInstance = initInst;
  batchState.activeModelId = modelId;
  batchState.sessionTokens = 0;
  batchState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'Organizador IA da Biblioteca',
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
      batchState.statusMsg = `Parado em ${batchState.done}/${batchState.target} (${batchState.ok} organizado(s)).`;
      batchState.currentTitle = '';
      activeBgTask = null;
      notifyBatchListeners();
    }
  });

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
            batchState.sessionTokens += Number(result.tokensUsed) || 0;
            batchState.activeInstance = result.instance || batchState.activeInstance;
            batchState.activeModelId = result.modelId || batchState.activeModelId;

            if (result.usedFailover && !failoverNotified) {
              failoverNotified = true;
              eventBus.emit(EVENTS.TOAST, result.failoverReason || 'Failover automático: continuando na Instância Free Tier.');
            }

            const resumo = [
              result.instance === 'pro' ? 'Pro' : 'Free',
              result.pagesRead > 0 ? `pág. ${result.pagesRead}` : '',
              result.updated.author || '',
              result.updated.bookGenre || '',
              result.updated.publisher || '',
              result.updated.pubYear > 0 ? String(result.updated.pubYear) : ''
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
          detail: `${batchState.ok} organizado(s) • ${batchState.errors} erro(s)`
        });
        notifyBatchListeners();

        // Respeita o limite de RPM configurado para a instância ativa entre livros
        if (i < queue.length - 1 && !bgTask.isStopped()) {
          const pacingMs = getBackgroundPacingDelayMs(batchState.activeInstance);
          const pacingSec = Math.max(1, Math.round(pacingMs / 1000));
          await bgTask.sleepWithControls(pacingMs, {
            cooldownReason: `Ritmo seguro (${batchState.activeInstance === 'pro' ? 'Pro' : 'Free'}): aguardando ${pacingSec}s para não estourar RPM.`
          });
        }
      }

      if (!bgTask.isStopped()) {
        const finalMsg = fatalStopMsg ||
          `Lote concluído: ${batchState.ok} organizado(s), ${batchState.errors} erro(s).`;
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
        batchState.statusMsg = `Parado em ${batchState.done}/${batchState.target} (${batchState.ok} organizado(s)).`;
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
