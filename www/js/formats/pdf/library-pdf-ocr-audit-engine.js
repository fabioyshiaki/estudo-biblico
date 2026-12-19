import { LOCAL_CORRECTION_FAILED_MSG, SEPARATOR_FAILED_MSG, AUDIT_FAILED_MSG, cleanStatusMsg, cleanLogEntry, BATTERY_OPT_PROMPT_KEY, AUDIT_FILE_TIMEOUT_MS, withFileTimeout, BOOK_WATCHDOG_MS, withBookWatchdog, NATIVE_AUDIT_BG_KIND, FETCH_PAGE_SIZE, jobState, auditRuntime, jobListeners, normalizePdfPathKey, getPdfOcrAuditJobState, subscribePdfOcrAuditJob, notifyJobListeners, recordLiveAuditUpdate, pushJobLog, recordCorrectionUpdate, pushSummaryLog, recordPreservedBookNote, formatAttemptProgress, lastProgressNotifyAt, lastProgressStage, notifyProgressThrottled, correctionSummaryOf, applySummaryToResult, validateGeneratedPdf } from './pdf-audit-state-store.js';
import { ensureNativeAuditBgTaskAttached, applyNativeAuditSnapshot, syncNativePdfAuditStatus, ensureNativeAuditHooks, promptBatteryExemptionOnceIfNeeded, pausePdfOcrAuditJob, resumePdfOcrAuditJob, stopPdfOcrAuditJob } from './pdf-audit-native-sync.js';
export { syncNativePdfAuditStatus, pausePdfOcrAuditJob, resumePdfOcrAuditJob, stopPdfOcrAuditJob };
export { normalizePdfPathKey, getPdfOcrAuditJobState, subscribePdfOcrAuditJob };
/**
 * Motor das três tarefas preliminares de PDFs da Biblioteca, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois, com salvaguardas);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido LOCALMENTE).
 * Página simples com texto vertical não entra na etapa 1 nem é cortada.
 * "Pronto" só depois das três verificações.
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Suporta acervos acima de 8.000 PDFs (até 200.000 itens).
 * - No APK Android, a Auditoria Off-line (`startOfflinePdfAuditScan`) roda em thread Java nativa
 *   dentro do `AiBackgroundService`, continuando sem pausar ao sair do app ou desligar a tela.
 * - Folha dupla confirmada vai ao separador conservador; dúvida, sem OCR e
 *   falhas de texto vão à correção 100% local (OCR off-line com camada de
 *   texto invisível sobre a imagem original). Esse é o padrão e nada dele
 *   é enviado para IA. Dúvida persistente após o algoritmo tentar fica
 *   elegível à ferramenta manual (manualEligible). Pipeline local em
 *   estágios ordenados: orientação → divisão → deskew fino → caixa de
 *   conteúdo/margens → limpeza só-para-OCR → OCR local. Sem IA, sem exceção.
 * - Validação de saída: PDF gerado sem camada de texto esperada ou com
 *   folha dupla restante/em dúvida é correção PARCIAL relatada com
 *   contagens — não vira pronto, não zera pendências no estado e o
 *   original não some como completo. O PDF gerado é reverificado
 *   (reauditoria) e pendência encontrada rebaixa o veredito a parcial.
 */

import { appLogger } from '../../core/logger.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';

// Toda mensagem vinda do nativo/ponte passa pelo saneador antes de virar
// status, log, nota do cartão ou toast: pt-BR intacta, exceção crua vira
// explicação em pt-BR (detalhe técnico só no console).
import { eventBus, EVENTS } from '../../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from '../../ai/ai-background-controller.js';
import {
  isNativePdfAuditAvailable,
  bindNativeAuditUpdateListener,
  startNativePdfAudit,
  pauseNativePdfAudit,
  resumeNativePdfAudit,
  stopNativePdfAudit,
  getNativePdfAuditStatus,
  isBatteryOptimizationIgnored,
  requestIgnoreBatteryOptimizations
} from '../../ai/ai-background-native.js';
import {
  queryLibraryBooks,
  listPdfBooksForAudit
} from '../library-service.js';
import {
  classifyPdfAudit,
  summarizePdfCorrectionResult,
  mergeOutputAuditIntoSummary,
  CURRENT_LAYOUT_AUDIT_VERSION
} from './library-pdf-layout-classification.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  splitDoublePagesToNewPdf,
  markPdfAuditStatus,
  listPdfAuditStatuses,
  correctPdfLocally,
  reviewCorrectedPdf,
  isCorrectedPdfBook,
  getPdfReviewedBadge,
  getPdfReviewedBadgeMap,
  controlLocalPdfCorrection,
  getEffectivePdfOutputDir,
  extractPdfTextPages
} from '../library-pdf-ocr-service.js';

// Watchdog por livro: sem nenhum progresso por 180s, o livro é marcado
// com erro e o lote segue (Contrato §4.7). É inatividade, não teto
// total: livro grande que continua progredindo nunca é cortado.
 // teto nativo do queryBooks (reserva paginada)

// Estado mutável compartilhado entre estado, sincronização nativa e
// executores (lote A25g): um objeto só, mesmas variáveis de antes.
// Log de correção/revisão: linha curta própria (logHeadline) e detalhe
// agrupado completo só no expandido. Parcial é aviso, não erro vermelho.
// Erro do revisor/correção (inclusive app fechado/falha do nativo):
// nada some — classificação, filas e corrigido anterior ficam como
// estavam; só a nota do cartão ganha o erro em pt-BR com próximo passo.
// Progresso do ciclo refazer-analisar-refazer: a etapa do nativo já pode
// vir como "Tentativa 2 de 3: análise achou X, refazendo com Y"; se vier
// só o número da tentativa, o prefixo é montado aqui. Nunca duplicar.
// Veredito completo × parcial do retorno (serviço já resume; reserva
// aqui para retorno antigo sem resumo, com o contexto da auditoria).
/**
 * Reauditoria do PDF gerado antes de declarar completo: folha dupla
 * restante/em dúvida, falta de texto/OCR ou página falha na saída
 * rebaixam o veredito a parcial com relato. Falha da reverificação não
 * inventa sucesso nem derruba o que o nativo confirmou com contagens.
 */
// ============================================================================
// SINCRONIZAÇÃO COM O WORKER NATIVO DA AUDITORIA OFF-LINE (FOREGROUND SERVICE)
// ============================================================================

// ============================================================================
// CARREGAMENTO DA LISTA (escala real: 23-25 mil PDFs)
// Causa da lentidão antiga: paginar queryBooks de 200 em 200 eram 115
// chamadas sequenciais à ponte, e CADA página refazia no SQLite o
// COUNT(*) + varredura com ORDER BY título (temp b-tree) + OFFSET
// crescente, trazendo linhas largas (description/meta_ai_note). Com
// correção rodando em segundo plano disputando CPU, a lista ficava em
// "Carregando auditoria dos PDFs..." sem mostrar nada.
// Agora: uma única consulta nativa enxuta (listPdfBooksForAudit) +
// lista de auditoria em paralelo, classificação em lotes que cedem a
// thread principal (lista parcial utilizável enquanto o resto entra),
// conjunto cacheado em memória e filtro Pessoal/busca aplicados no JS
// sobre o cache — digitar na busca ou trocar a classificação não vai
// mais ao nativo. APK antigo sem o método cai para a paginação
// (600/página, teto nativo, 3 em paralelo), nunca quebra a tela.
// ============================================================================

async function fetchAllLibraryPdfsFallback() {
  // Reserva para APK sem listPdfBooksForAudit: página no teto nativo
  // (600) e até 3 consultas em paralelo (pool de banco tem 3 threads).
  const fetchPage = (offset) => queryLibraryBooks({
    tab: 'all',
    categoryPath: '',
    includeSubgroups: true,
    format: 'pdf',
    query: '',
    sortBy: 'title',
    metaStatus: 'all',
    limit: FETCH_PAGE_SIZE,
    offset
  });
  const first = await fetchPage(0);
  const firstItems = Array.isArray(first && first.items) ? first.items : [];
  const total = Number(first && first.total) || firstItems.length;
  if (firstItems.length >= total || firstItems.length < FETCH_PAGE_SIZE) {
    return firstItems;
  }
  const offsets = [];
  for (let off = firstItems.length; off < total; off += FETCH_PAGE_SIZE) {
    offsets.push(off);
  }
  const pages = new Array(offsets.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < offsets.length) {
      const idx = nextIdx++;
      const res = await fetchPage(offsets[idx]);
      pages[idx] = Array.isArray(res && res.items) ? res.items : [];
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const all = firstItems.slice();
  for (const page of pages) {
    for (const it of page) all.push(it);
  }
  return all;
}

// Conjunto completo (todos os PDFs visíveis já classificados) em
// memória. A tela pode mostrar este retrato na hora ao reabrir e
// revalidar em segundo plano; busca/classificação filtram daqui.
// Invalida quando o catálogo muda (correção/revisão/manual/reset
// mexem no catalogMutatedSeq ou chamam invalidatePdfAuditListCache)
// ou após 2 minutos. Atualização ao vivo de um livro altera o mesmo
// objeto compartilhado, então o retrato acompanha sem recarregar.
let auditDataset = null;
let auditDatasetInFlight = null;
let auditDatasetGeneration = 0;

export function invalidatePdfAuditListCache() {
  auditDataset = null;
  auditDatasetGeneration += 1;
}

// Nome antigo mantido: quem invalidava a contagem de corrigidos
// (manual/reset) agora invalida o conjunto inteiro da lista.
export function invalidateCorrectedBooksCountCache() {
  invalidatePdfAuditListCache();
}

function auditDatasetIsFresh() {
  return Boolean(auditDataset &&
    auditDataset.catalogSeq === jobState.catalogMutatedSeq &&
    Date.now() - auditDataset.at < 120000);
}

function yieldToMainThread() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

async function fetchAuditDataset(onPartial = null) {
  if (auditDatasetInFlight) return auditDatasetInFlight;
  const generation = auditDatasetGeneration;
  const promise = (async () => {
    const [books, auditRes] = await Promise.all([
      listPdfBooksForAudit()
        .catch((err) => {
          // Método novo falhou: reserva paginada em vez de tela vazia.
          try {
            console.warn('[organizador] lista enxuta falhou, usando paginação:', err);
          } catch (ignored) { /* sem console */ }
          return null;
        })
        .then((slim) => (slim === null ? fetchAllLibraryPdfsFallback() : slim)),
      listPdfAuditStatuses('all').catch(() => ({ ok: false, items: [] }))
    ]);

    const auditMap = new Map();
    const auditItems = Array.isArray(auditRes && auditRes.items) ? auditRes.items : [];
    for (const a of auditItems) {
      if (a && a.path) auditMap.set(normalizePdfPathKey(a.path), a);
    }
    // Chaves do selo podem vir como /storage/emulated/0/... ou
    // /sdcard/...; normaliza os dois lados para o selo não sumir.
    const reviewedMap = {};
    const rawReviewedMap = getPdfReviewedBadgeMap() || {};
    for (const key of Object.keys(rawReviewedMap)) {
      reviewedMap[normalizePdfPathKey(key)] = rawReviewedMap[key];
    }

    const items = new Array(books.length);
    const CHUNK = 3000;
    for (let start = 0; start < books.length; start += CHUNK) {
      const end = Math.min(books.length, start + CHUNK);
      for (let i = start; i < end; i++) {
        const book = books[i];
        const key = normalizePdfPathKey(book.path);
        const audit = auditMap.get(key) || null;
        const cls = classifyPdfAudit(book, audit);
        const rawNote = audit && audit.note ? String(audit.note) : '';
        let auditNote = rawNote
          ? cleanStatusMsg(rawNote,
            'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.')
          : '';
        // Nota antiga de "sucesso" não apresenta parcial como completo;
        // nota antiga de "não concluída/parcial" também não contradiz
        // livro já pronto nas três etapas.
        if (auditNote && cls.ready && !cls.partialCorrection &&
            /(não conclu|nao conclu|correção parcial|correcao parcial)/i.test(auditNote)) {
          auditNote = 'Última correção completa: o livro passou nas etapas 1 a 3.';
        } else if (cls.partialCorrection && !/parcial/i.test(auditNote)) {
          auditNote = `Correção parcial — ainda não está pronto. ${auditNote}`.trim();
        }
        items[i] = {
          ...book,
          audit,
          ...cls,
          isCorrectedBook: isCorrectedPdfBook(book),
          reviewedApproved: Boolean(reviewedMap[normalizePdfPathKey(book.path)]),
          failedPages: cls.failedPages,
          auditPageCount: Number(audit && audit.pageCount) ||
            Number(book.totalPages) || 0,
          sheetReportSummary: audit && audit.sheetReportSummary
            ? cleanStatusMsg(audit.sheetReportSummary, '') : '',
          auditNote
        };
      }
      if (end < books.length) {
        // Lista parcial utilizável enquanto o restante classifica, sem
        // travar rolagem/toque num bloco único de 23 mil itens.
        if (typeof onPartial === 'function') {
          try { onPartial(items.slice(0, end), books.length); } catch (err) { /* tela */ }
        }
        await yieldToMainThread();
      }
    }

    if (generation === auditDatasetGeneration) {
      auditDataset = {
        items,
        at: Date.now(),
        catalogSeq: jobState.catalogMutatedSeq
      };
    }
    return items;
  })();
  auditDatasetInFlight = promise;
  try {
    return await promise;
  } finally {
    if (auditDatasetInFlight === promise) auditDatasetInFlight = null;
  }
}

function normalizePersonalFilter(raw) {
  return String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

// Mesma semântica do queryBooks nativo (includeSubgroups): a
// classificação exata, subgrupo dela, ou qualquer classificação
// registrada em all_categories igual/abaixo dela.
function matchesPersonalFilter(item, normFilter) {
  if (!normFilter) return true;
  const cat = String(item.categoryPath || '');
  if (cat === normFilter || cat.startsWith(`${normFilter}/`)) return true;
  const all = String(item.allCategories || '');
  return all.includes(`\n${normFilter}\n`) ||
    all.includes(`\n${normFilter}/`);
}

// Mesma semântica da busca nativa: cada palavra precisa aparecer em
// algum campo (título, autor, gênero, assunto, editora, ano/sem data,
// nome do arquivo ou classificação). O texto de busca de cada livro é
// montado uma vez e reaproveitado a cada tecla.
function matchesSearchQuery(item, tokens) {
  if (!tokens.length) return true;
  let hay = item._ocrSearchHay;
  if (typeof hay !== 'string') {
    const year = Number(item.pubYear) || 0;
    hay = [
      item.title, item.author, item.bookGenre, item.subject,
      item.publisher, year === -1 ? 'sem data' : String(year || ''),
      item.fileName, item.categoryPath
    ].join('\n').toLowerCase();
    item._ocrSearchHay = hay;
  }
  for (const token of tokens) {
    if (!hay.includes(token)) return false;
  }
  return true;
}

function emptyAuditCounts(totalPdfs) {
  return {
    totalPdfs,
    ready: 0,
    readyDigital: 0,
    readyOcrCached: 0,
    readySingleVertical: 0,
    digital: 0,
    ocrCached: 0,
    needsOcr: 0,
    needsAi: 0,
    needsLocal: 0,
    localQueue: 0,
    manualEligible: 0,
    algorithmAttempted: 0,
    unchecked: 0,
    pendingRotationCheck: 0,
    pendingLayoutCheck: 0,
    pendingAuditTotal: 0,
    hasSpread: 0,
    needsRotation: 0,
    needsLayoutFix: 0,
    stage1RotatedSpread: 0,
    stage2DoublePages: 0,
    stage3NativeOcr: 0,
    separatorQueue: 0,
    separatorOnlyQueue: 0,
    partialCorrection: 0,
    uncertainSpread: 0,
    singleVertical: 0,
    correctedBooks: 0,
    correctedBooksInFilter: 0,
    reviewedApproved: 0
  };
}

// Uma passada linear sobre os itens já classificados: contadores sem
// reclassificar nem varredura quadrática.
function countAuditItems(items) {
  const counts = emptyAuditCounts(items.length);
  for (const it of items) {
    if (it.ocrStatus === 'digital') counts.digital++;
    else if (it.ocrStatus === 'ocr_cached') counts.ocrCached++;
    else if (it.ocrStatus === 'needs_ocr') counts.needsOcr++;
    else if (it.ocrStatus === 'unchecked') counts.unchecked++;
    if (it.ready) {
      counts.ready++;
      if (it.ocrStatus === 'digital') counts.readyDigital++;
      else if (it.ocrStatus === 'ocr_cached') counts.readyOcrCached++;
      if (it.singleVerticalPagesCount > 0) counts.readySingleVertical++;
    }
    if (it.pendingLayoutCheck) {
      counts.pendingLayoutCheck++;
      counts.pendingRotationCheck++;
    }
    if (it.hasSpreadPages) counts.hasSpread++;
    if (it.needsRotation) counts.needsRotation++;
    if (it.needsLayoutFix) counts.needsLayoutFix++;
    if (it.stage1RotatedSpread) counts.stage1RotatedSpread++;
    if (it.stage2DoublePages) counts.stage2DoublePages++;
    if (it.stage3NativeOcr) counts.stage3NativeOcr++;
    if (it.separatorQueue) counts.separatorQueue++;
    if (it.separatorOnlyQueue) counts.separatorOnlyQueue++;
    if (it.partialCorrection) counts.partialCorrection++;
    if (it.uncertainSpreadPagesCount > 0) counts.uncertainSpread++;
    if (it.singleVerticalPagesCount > 0) counts.singleVertical++;
    if (it.localQueue) {
      counts.localQueue++;
      counts.needsLocal++;
      counts.needsAi++; // compatibilidade com a UI atual (fila local)
    }
    if (it.manualEligible) counts.manualEligible++;
    if (it.algorithmAttempted) counts.algorithmAttempted++;
    if (it.isCorrectedBook) counts.correctedBooksInFilter++;
    if (it.reviewedApproved) counts.reviewedApproved++;
  }
  counts.pendingAuditTotal = counts.unchecked + counts.pendingLayoutCheck;
  return counts;
}

function filterAndCountAuditItems(allItems, personalFilter, searchQuery) {
  const normFilter = normalizePersonalFilter(personalFilter);
  const tokens = String(searchQuery || '').trim().toLowerCase()
    .split(/\s+/).filter(Boolean);
  const items = [];
  // Total de corrigidos da classificação Pessoal SEM a busca de texto:
  // a aba "Corrigidos p/ revisar" e o botão do revisor contam os
  // corrigidos existentes, não os que combinam com o texto digitado.
  let correctedTotal = 0;
  for (const item of allItems) {
    if (!matchesPersonalFilter(item, normFilter)) continue;
    if (item.isCorrectedBook) correctedTotal++;
    if (matchesSearchQuery(item, tokens)) items.push(item);
  }
  const counts = countAuditItems(items);
  counts.correctedBooks = correctedTotal;
  return { items, counts };
}

/**
 * Retrato em memória da lista (se já carregada uma vez), filtrado na
 * hora. A tela mostra isto imediatamente ao reabrir — inclusive com
 * correção rodando em segundo plano — e revalida atrás, sem deixar a
 * lista vazia em "Carregando...".
 */
export function getCachedPdfBooksWithAudit({
  personalFilter = '',
  searchQuery = ''
} = {}) {
  if (!auditDataset) return null;
  return {
    ...filterAndCountAuditItems(auditDataset.items, personalFilter, searchQuery),
    stale: !auditDatasetIsFresh(),
    cachedAt: auditDataset.at
  };
}

/**
 * Carrega os PDFs da Biblioteca cruzados com a auditoria off-line.
 * Com o conjunto fresco em memória, responde do cache (busca e
 * classificação filtram no JS). forceRefresh busca de novo no nativo
 * (filas de lote usam isto: a fila nunca nasce de retrato velho).
 * onProgress recebe a lista parcial utilizável durante a primeira
 * classificação de um acervo grande.
 */
export async function loadPdfBooksWithAudit({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false,
  onProgress = null
} = {}) {
  ensureNativeAuditHooks();
  if (!forceRefresh && auditDatasetIsFresh()) {
    return filterAndCountAuditItems(
      auditDataset.items, personalFilter, searchQuery);
  }
  const allItems = await fetchAuditDataset((partialItems, totalBooks) => {
    if (typeof onProgress !== 'function') return;
    onProgress({
      ...filterAndCountAuditItems(partialItems, personalFilter, searchQuery),
      partial: true,
      loadedBooks: partialItems.length,
      totalBooks
    });
  });
  return filterAndCountAuditItems(allItems, personalFilter, searchQuery);
}

// ============================================================================
// 1. VARREDURA OFF-LINE DE AUDITORIA (OCR + TEXTO VERTICAL + PÁGINAS DUPLAS)
// ============================================================================

export async function startOfflinePdfAuditScan({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false,
  onlyRecheckOld = false
} = {}) {
  ensureNativeAuditHooks();
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'A auditoria off-line de PDFs está disponível apenas no APK Android instalado.');
    return false;
  }

  // Marca já no toque: segundo toque durante a preparação não duplica o lote.
  jobState.running = true;
  jobState.mode = 'audit';
  jobState.statusMsg = 'Preparando a lista de PDFs para as etapas 1-3...';
  notifyJobListeners();
  let items;
  try {
    ({ items } = await loadPdfBooksWithAudit({ personalFilter, searchQuery, forceRefresh: true }));
  } catch (err) {
    jobState.running = false;
    jobState.statusMsg = sanitizeUserMessage(err, {
      fallback: 'Não foi possível preparar a lista de PDFs. Tente de novo.'
    });
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
    return false;
  }
  let queue;
  let forceFlag = Boolean(forceRefresh);

  if (onlyRecheckOld) {
    queue = items.filter((b) => b.pendingLayoutCheck);
    forceFlag = true;
  } else if (forceRefresh) {
    queue = items.slice();
  } else {
    const oldPending = items.filter((b) => b.pendingLayoutCheck);
    const brandNew = items.filter((b) => !b.audit || b.ocrStatus === 'unchecked');
    queue = [...oldPending, ...brandNew];
  }

  if (!queue.length) {
    jobState.running = false;
    jobState.statusMsg = 'Todos os PDFs deste filtro já foram verificados.';
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST, 'Todos os PDFs deste filtro já foram verificados. Use "Reverificar todos" se quiser reanalisar.');
    return false;
  }

  const taskTitle = forceRefresh
    ? 'Reverificar PDFs (Texto Vertical & Duplas)'
    : (onlyRecheckOld ? 'Reverificar etapas 1-3 (PDFs)' : 'Etapas 1-3: folha girada, duplas e OCR nativo');

  if (isNativePdfAuditAvailable()) {
    const nativeItems = queue.map((book, idx) => ({
      path: String(book.path || ''),
      title: String(book.title || book.fileName || `PDF ${idx + 1}`),
      forceRefresh: Boolean(forceFlag || !book.layoutChecked),
      pageCount: Number(book.auditPageCount) || 0
    }));

    try {
      const startRes = await startNativePdfAudit({
        title: taskTitle,
        items: nativeItems
      });

      if (startRes && startRes.alreadyRunning && startRes.snapshot) {
        applyNativeAuditSnapshot(startRes.snapshot, { fromManualSync: true });
        return true;
      }

      if (startRes && startRes.started) {
        auditRuntime.lastNativeUpdateSeqSeen = 0;
        jobState.running = true;
        jobState.paused = false;
        jobState.mode = 'audit';
        jobState.done = 0;
        jobState.target = queue.length;
        jobState.ok = 0;
        jobState.skipped = 0;
        jobState.needsLocalCount = 0;
        jobState.errors = 0;
        jobState.currentTitle = '';
        jobState.statusMsg = forceRefresh
          ? 'Reverificando as etapas 1-3 em 2º plano (0 tokens)...'
          : 'Iniciando as etapas 1-3 em 2º plano (continua com tela desligada)...';
        jobState.activeInstance = 'free';
        jobState.sessionTokens = 0;
        jobState.recentLogs = [];

        ensureNativeAuditBgTaskAttached(taskTitle, queue.length);
        notifyJobListeners();
        promptBatteryExemptionOnceIfNeeded(queue.length);
        return true;
      }
    } catch (nativeErr) {
      appLogger.warn('PDF_AUDIT', 'Fallback para auditoria JS após falha ao iniciar worker nativo', nativeErr);
    }
  }

  // Fallback JS
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'audit';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsLocalCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = forceRefresh
    ? 'Reverificando as etapas 1-3 (0 tokens)...'
    : 'Iniciando as etapas 1-3: folha girada, duplas e OCR nativo (0 tokens)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: taskTitle,
    kind: 'pdf_ocr_audit',
    instance: 'free',
    total: queue.length,
    detail: 'Etapa 1 folha dupla girada • Etapa 2 páginas duplas • Etapa 3 OCR nativo (0 tokens)...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Auditoria off-line pausada.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando auditoria off-line...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      auditRuntime.activeBgTask = null;
      notifyJobListeners();
    }
  });

  if (bgTask.blocked) {
    jobState.running = false;
    jobState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}").`;
    notifyJobListeners();
    return false;
  }
  auditRuntime.activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    let foundVertical = 0;
    let foundSpreads = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        const shouldForce = forceFlag || !book.layoutChecked;

        jobState.currentTitle = title;
        jobState.statusMsg = `Verificando ${i + 1}/${queue.length} (etapas 1-3 • 0 tokens)...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await withFileTimeout(
            auditPdfOffline(book.path, { forceRefresh: shouldForce }),
            AUDIT_FILE_TIMEOUT_MS,
            `auditoria de "${title}"`
          );
          const st = (res && res.ocrStatus) || 'unknown';
          const cls = classifyPdfAudit(book, res);
          const needsRot = cls.needsRotation;
          const hasSpread = cls.hasSpreadPages;
          jobState.ok++;
          if (cls.localQueue) jobState.needsLocalCount++;
          if (cls.stage1RotatedSpread) foundVertical++;
          if (cls.stage2DoublePages) foundSpreads++;

          recordLiveAuditUpdate(book.path, {
            ocrStatus: st,
            hasSpreadPages: hasSpread,
            spreadPagesCount: Number(res && res.spreadPagesCount) || 0,
            needsRotation: needsRot,
            rotatedPagesCount: cls.rotatedPagesCount,
            rotationChecked: true,
            layoutAuditVersion: cls.layoutAuditVersion,
            layoutChecked: cls.layoutChecked,
            normalSpreadPagesCount: cls.normalSpreadPagesCount,
            rotatedSpreadPagesCount: cls.rotatedSpreadPagesCount,
            singleVerticalPagesCount: cls.singleVerticalPagesCount,
            uncertainSpreadPagesCount: cls.uncertainSpreadPagesCount,
            failedPages: Number(res && res.failedPages) || 0,
            pageCount: Number(res && res.pageCount) || book.auditPageCount || 0,
            complete: cls.correctionComplete,
            partial: cls.partialCorrection,
            remainingSpreadSheets: cls.remainingSpreadSheetsMeasured
              ? cls.remainingSpreadSheets : null,
            remainingRotatedSheets: cls.remainingSpreadSheetsMeasured
              ? cls.remainingRotatedSheets : null,
            remainingLandscapePages: cls.remainingLandscapePages,
            pagesWithoutText: cls.pagesWithoutText,
            textLayerPages: cls.textLayerPages,
            pagesOcred: cls.pagesOcred,
            manualEligible: cls.manualEligible,
            algorithmAttempted: cls.algorithmAttempted,
            localAttempts: cls.localAttempts,
            localLastResult: cls.localLastResult,
            note: cleanStatusMsg(res && res.note, AUDIT_FAILED_MSG)
          });

          const labelMap = {
            digital: 'Digital OK',
            ocr_cached: 'OCR Local OK',
            needs_ocr: 'Precisa OCR',
            needs_local: 'Correção local'
          };
          const tags = [labelMap[st] || st];
          if (cls.rotatedSpreadPagesCount > 0) tags.push(`Etapa 1: ${cls.rotatedSpreadPagesCount} folha(s) dupla(s) girada(s)`);
          if (cls.normalSpreadPagesCount > 0) tags.push(`Etapa 2: ${cls.normalSpreadPagesCount} folha(s) dupla(s) deitada(s)`);
          if (cls.uncertainSpreadPagesCount > 0) tags.push(`${cls.uncertainSpreadPagesCount} folha(s) duvidosa(s) sem cortar`);
          if (cls.singleVerticalPagesCount > 0) tags.push(`${cls.singleVerticalPagesCount} pág. simples vertical(is) sem virar`);
          if (cls.partialCorrection) tags.push('correção parcial anterior — ainda não está pronto');
          if (cls.missingTextLayer) tags.push('sem camada de texto (etapa 3 pendente)');
          pushJobLog({
            ok: st !== 'needs_local',
            title,
            detail: tags.join(' • ')
          });
        } catch (err) {
          jobState.errors++;
          jobState.needsLocalCount++;
          const errMsg = sanitizeUserMessage(err, { fallback: AUDIT_FAILED_MSG });
          const errNote = errMsg;
          await markPdfAuditStatus(book.path, {
            ocrStatus: 'needs_local',
            note: errNote,
            clearRotation: true
          }).catch(() => null);
          recordLiveAuditUpdate(book.path, {
            ocrStatus: 'needs_local',
            hasSpreadPages: false,
            spreadPagesCount: 0,
            needsRotation: false,
            rotatedPagesCount: 0,
            rotationChecked: true,
            layoutAuditVersion: Number(book.layoutAuditVersion) || 0,
            layoutChecked: false,
            normalSpreadPagesCount: 0,
            rotatedSpreadPagesCount: 0,
            singleVerticalPagesCount: 0,
            uncertainSpreadPagesCount: 0,
            failedPages: 0,
            pageCount: book.auditPageCount || 0,
            note: errNote
          });
          pushJobLog({
            ok: false,
            title,
            detail: errMsg
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} analisado(s) • ${foundVertical} etapa 1 • ${foundSpreads} etapa 2 • ${jobState.needsLocalCount} p/ correção local`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Etapas 1-3 concluídas: ${jobState.ok} PDF(s), ${foundVertical} com folha dupla girada, ${foundSpreads} com páginas duplas, ${jobState.needsLocalCount} p/ correção local.`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        auditRuntime.activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
        auditRuntime.activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = sanitizeUserMessage(err, {
        fallback: 'Erro na auditoria off-line de PDFs. Tente de novo; os livros pendentes continuam na fila.'
      });
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      auditRuntime.activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}

// ============================================================================
// 2. ETAPAS 1 E 2 — SEPARADOR CONSERVADOR DE PÁGINAS DUPLAS CONFIRMADAS
// Etapa 1: folha dupla girada na vertical (girar primeiro).
// Etapa 2: separar esquerda/direita depois da confirmação das duas metades.
// Página simples com texto vertical nunca é virada nem cortada. Folha
// duvidosa fica inteira e vai para correção local/manual (etapa 3/dúvida).
// ============================================================================

const SINGLE_VERTICAL_MSG =
  'Página simples com texto na vertical não é virada automaticamente. ' +
  'A etapa 1 trata somente folha dupla girada: girar primeiro e separar depois.';

export async function startOfflineOcrBatch(options = {}) {
  // Etapa 3 local: OCR off-line com camada invisível, sem enviar para IA.
  return startLocalCorrectionBatch(options);
}

export async function startFixVerticalTextBatch() {
  eventBus.emit(EVENTS.TOAST, SINGLE_VERTICAL_MSG);
  return false;
}

function recordSeparatorResult(book, res, summary) {
  const singleVertical = Number(res && res.singleVerticalPages) || 0;
  recordCorrectionUpdate(book, res, summary, { operation: 'separator' });
  // Anterior melhor mantida é arquivo válido entregue (contagens dela),
  // nunca "não gerou" com pendência antiga do original.
  const created = Boolean((res && res.created) ||
    (summary && summary.keptPreviousBetter));
  const complete = Boolean(summary && summary.complete);
  const remaining = created ? (summary.remainingSpreadSheets || 0)
    : (Number(book.spreadPagesCount) || 0);
  const remainingRotated = created
    ? Math.min(remaining, summary.remainingRotatedSheets || 0)
    : (Number(book.rotatedSpreadPagesCount) || 0);
  const uncertain = created ? (summary.uncertainSpreadPages || 0)
    : (Number(book.uncertainSpreadPagesCount) || 0);
  // Estado só zera pendência com veredito completo. Parcial mantém
  // folhas restantes/dúvida e etapa 3 pendente nas filas: o livro não
  // vira pronto e o original não some como completo.
  const needsText = Boolean(book.needsLocalText || book.stage3NativeOcr ||
    (summary && (summary.needsStage3 || summary.missingTextLayer)));
  recordLiveAuditUpdate(book.path, {
    ocrStatus: complete
      ? (needsText ? 'ocr_cached' : (book.ocrStatus || 'digital'))
      : (needsText
        ? (book.ocrStatus === 'needs_ocr' ? 'needs_ocr' : 'needs_local')
        : (book.ocrStatus || 'digital')),
    hasSpreadPages: remaining > 0,
    spreadPagesCount: remaining,
    needsRotation: remainingRotated > 0,
    rotatedPagesCount: remainingRotated,
    rotationChecked: true,
    layoutAuditVersion: complete
      ? CURRENT_LAYOUT_AUDIT_VERSION
      : (Number(book.layoutAuditVersion) || 0),
    layoutChecked: complete,
    normalSpreadPagesCount: Math.max(0, remaining - remainingRotated),
    rotatedSpreadPagesCount: remainingRotated,
    singleVerticalPagesCount: singleVertical ||
      (Number(book.singleVerticalPagesCount) || 0),
    uncertainSpreadPagesCount: uncertain,
    failedPages: created
      ? (summary.failedPages || 0)
      : (Number(book.failedPages) || 0),
    pageCount: Number(book.auditPageCount) || Number(res && res.originalPages) || 0,
    localAttempts: Number(book.localAttempts) || 0,
    localLastResult: complete ? 'completed' : (created ? 'partial' : 'failed'),
    localLastAt: Date.now(),
    manualEligible: Boolean(summary && summary.manualEligible),
    algorithmAttempted: true,
    complete: created ? complete : null,
    partial: Boolean(summary && summary.partial),
    remainingSpreadSheets: remaining,
    remainingRotatedSheets: remainingRotated,
    remainingLandscapePages: summary
      ? summary.remainingLandscapePages : null,
    pagesWithoutText: summary ? summary.pagesWithoutText : null,
    keptPreviousBetter: Boolean(summary && summary.keptPreviousBetter),
    textLayerPages: summary ? summary.textLayerPages : null,
    pagesOcred: summary ? summary.pagesOcred : null,
    sheetReportSummary: summary ? summary.sheetReportSummary : '',
    attemptsUsed: summary ? summary.attemptsUsed : 0,
    attemptsReport: summary ? summary.attemptsReport : [],
    replacedPreviousCount: summary ? summary.replacedPreviousCount : 0,
    previousDeletionFailures: summary
      ? summary.previousDeletionFailures : [],
    outputPath: summary ? summary.outputPath : '',
    // Nota do cartão é a versão própria dele; log leva o relato inteiro
    // e a barra o veredito curto — a mesma frase não aparece três vezes.
    note: cleanStatusMsg(summary && summary.noteReport, created
      ? 'Correção parcial — ainda não está pronto. O original continua visível.'
      : SEPARATOR_FAILED_MSG)
  });
}

function runSeparatorForBook(book, { rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`separar as páginas duplas de "${title}"`,
    (touch) => runSeparatorForBookInner(book, { rightToLeft, touch }));
}

async function runSeparatorForBookInner(book, { rightToLeft = false, touch = () => {} } = {}) {
  const res = await splitDoublePagesToNewPdf(book.path, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    // Etapa 3 obrigatória sem texto nativo: flag explícita ao nativo e
    // ao validador JS, para separador sozinho não entregar "pronto".
    needsOcr: Boolean(book.needsLocalText || book.stage3NativeOcr ||
      book.missingTextLayer),
    ocrStatus: book.ocrStatus || '',
    expectedSpreadSheets: Number(book.spreadPagesCount) || 0,
    expectedRotatedSheets: Number(book.rotatedSpreadPagesCount) || 0,
    onProgress: (data) => {
      touch();
      const stage = formatAttemptProgress(data,
        'confirmando e separando páginas duplas');
      jobState.currentPage = Number(data && data.page) || 0;
      jobState.currentBookPages = Number(data && data.totalPages) || 0;
      jobState.statusMsg = `Etapas 1-2: ${stage}`;
      notifyProgressThrottled(jobState.statusMsg);
    }
  });
  let summary = correctionSummaryOf(book, res, 'separator');
  summary = await validateGeneratedPdf(book, res, summary);
  recordSeparatorResult(book, res, summary);
  pushSummaryLog(book.title || book.fileName || 'PDF', summary, res,
    summary && summary.partial
      ? 'Correção parcial — ainda não está pronto. O original continua visível.'
      : SEPARATOR_FAILED_MSG);
  return res;
}

export async function startSpreadSeparatorForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  // Livro sem texto: separar sozinho gerava PDF sem camada de texto
  // (caso real Resenha). A ação individual agora faz 1→2→3 completa.
  if (book.needsLocalText || book.stage3NativeOcr || book.missingTextLayer) {
    return startLocalCorrectionForBook(book, { rightToLeft });
  }
  if (!book.separatorQueue) {
    eventBus.emit(EVENTS.TOAST,
      'Este livro não tem folha dupla confirmada para separar. Folha duvidosa não é cortada; use a correção local/manual.');
    return false;
  }
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Etapas 1-2: separar duplas de ${title}`,
    total: 1,
    detail: `Etapas 1-2: confirmando e separando páginas duplas de "${title}"...`,
    kind: 'pdf_split_spreads',
    pauseMsg: 'Separador de páginas duplas pausado (vale entre páginas).',
    resumeMsg: 'Retomando o separador de páginas duplas...',
    stopMsg: 'Separador parado. O arquivo anterior e o original foram mantidos.'
  });
  if (!bgTask) return false;
  jobState.mode = 'split_spreads_batch';
  jobState.currentTitle = title;
  notifyJobListeners();
  try {
    const res = await runSeparatorForBook(book, { rightToLeft });
    jobState.done = 1;
    jobState.ok = res && res.complete ? 1 : 0;
    if (res && res.partial) jobState.needsLocalCount = 1;
    bgTask.update({ done: 1, total: 1 });
    if (bgTask.isStopped()) return true;
    finishLocalCorrectionJob(bgTask, sanitizeUserMessage(
      res && (res.shortMessage || res.message), {
        fallback: res && res.partial
          ? 'Correção parcial — ainda não está pronto. O original continua visível.'
          : SEPARATOR_FAILED_MSG
      }));
    return true;
  } catch (err) {
    if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg =
        'Separador interrompido. O arquivo anterior e o original foram mantidos.';
      auditRuntime.activeBgTask = null;
      notifyJobListeners();
      return false;
    }
    jobState.errors = 1;
    jobState.done = 1;
    const errMsg = sanitizeUserMessage(err, { fallback: SEPARATOR_FAILED_MSG });
    recordPreservedBookNote(book,
      `${errMsg} O arquivo anterior e o original foram mantidos; ` +
      'tente de novo ou use Editar manualmente.');
    pushJobLog({ level: 'err', title, detail: errMsg });
    finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    return false;
  }
}

export async function startSpreadSeparatorBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false
} = {}) {
  if (jobState.running) return false;
  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    jobState.running = true;
    jobState.mode = 'split_spreads_batch';
    jobState.statusMsg = 'Preparando a fila de páginas duplas confirmadas...';
    notifyJobListeners();
    let loaded;
    try {
      loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery, forceRefresh: true });
    } catch (err) {
      jobState.running = false;
      jobState.statusMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível preparar a fila de páginas duplas. Tente de novo.'
      });
      notifyJobListeners();
      eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
      return false;
    }
    queue = loaded.items.filter((b) => b.separatorOnlyQueue);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  } else {
    queue = queue.filter((b) => b && b.separatorOnlyQueue);
  }
  if (!queue.length) {
    jobState.running = false;
    jobState.statusMsg = 'Nenhum livro só para separar neste filtro.';
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST,
      'Nenhum livro só para separar neste filtro. Livro com folha dupla e sem OCR vai para a correção local (etapas 1 a 3), porque separar sozinho geraria PDF sem texto.');
    return false;
  }

  const bgTask = startBackgroundTask({
    title: 'Etapas 1-2: separar páginas duplas confirmadas',
    kind: 'pdf_split_spreads',
    instance: 'free',
    total: queue.length,
    detail: 'Girando folha dupla girada primeiro e separando somente folhas confirmadas...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Separador de páginas duplas pausado (vale entre páginas).';
      controlLocalPdfCorrection('pause').catch(() => {});
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Separador de páginas duplas retomado.';
      controlLocalPdfCorrection('resume').catch(() => {});
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Separador parado em ${jobState.done}/${jobState.target}. ` +
        'Os arquivos anteriores foram mantidos.';
      jobState.currentTitle = '';
      controlLocalPdfCorrection('stop').catch(() => {});
      auditRuntime.activeBgTask = null;
      notifyJobListeners();
    }
  });
  if (bgTask.blocked) {
    jobState.running = false;
    jobState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}").`;
    notifyJobListeners();
    return false;
  }
  auditRuntime.activeBgTask = bgTask;
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'split_spreads_batch';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.errors = 0;
  jobState.needsLocalCount = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = `Etapas 1-2: separando ${queue.length} livro(s) com folha dupla confirmada...`;
  notifyJobListeners();

  (async () => {
    let created = 0;
    let partialBooks = 0;
    let uncertainBooks = 0;
    let keptPrevious = 0;
    let replacedPrevious = 0;
    let deletionFailures = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;
        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `Etapas 1-2: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();
        try {
          const res = await runSeparatorForBook(book, { rightToLeft });
          if (res && res.complete) {
            created++;
            jobState.ok++;
          }
          if (res && res.partial) {
            partialBooks++;
            jobState.needsLocalCount++;
          }
          if (Number(res && res.uncertainSpreadPages) > 0) {
            uncertainBooks++;
          }
          replacedPrevious += Number(res && res.replacedPreviousCount) || 0;
          deletionFailures += Array.isArray(res && res.previousDeletionFailures)
            ? res.previousDeletionFailures.length : 0;
          if (res && res.keptPreviousBetter) keptPrevious++;
          // Log por livro já foi registrado em runSeparatorForBook:
          // não repetir a mesma linha aqui.
        } catch (err) {
          if (err && err.code === 'ABORTED') throw err;
          jobState.errors++;
          const errMsg = sanitizeUserMessage(err,
            { fallback: SEPARATOR_FAILED_MSG });
          recordPreservedBookNote(book,
            `${errMsg} O arquivo anterior e o original foram mantidos; ` +
            'tente de novo ou use Editar manualmente.');
          pushJobLog({ level: 'err', title, detail: errMsg });
        }
        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${created} completo(s) • ${partialBooks} parcial(is) • ${uncertainBooks} com dúvida • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      const msg = `Etapas 1-2 concluídas: ${created}/${queue.length} livro(s) completo(s)` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s), original visível, para correção local/manual` : '') +
        (uncertainBooks ? `, ${uncertainBooks} com folha duvidosa mantida inteira` : '') +
        (keptPrevious ? `, ${keptPrevious} com a versão anterior melhor mantida (nova pior descartada)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      auditRuntime.activeBgTask = null;
      bgTask.finish(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Separador parado em ${jobState.done}/${jobState.target}.`;
        auditRuntime.activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = sanitizeUserMessage(err, {
        fallback: 'Erro no separador de páginas duplas. Nenhuma folha foi cortada; tente de novo ou use Editar manualmente.'
      });
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      auditRuntime.activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();
  return true;
}

export async function startFixOrientationAndSpreadsBatch(options = {}) {
  return startSpreadSeparatorBatch(options);
}

export async function startSplitDoublePagesBatch(options = {}) {
  return startSpreadSeparatorBatch(options);
}

// ============================================================================
// 4. CORREÇÃO 100% LOCAL (SEM IA) — DÚVIDA, SEM OCR E FALHAS DE TEXTO
// Reaproveita a auditoria já feita (livros antes marcados para a IA entram
// direto na fila local, sem reauditar do zero). O nativo separa duplas
// confirmadas e aplica OCR local com camada invisível sobre a imagem
// original, registrando a tentativa: persistindo dúvida/falha, o livro
// fica manualEligible para a UI oferecer a ferramenta manual.
// ============================================================================

function recordLocalCorrectionResult(book, res, summary) {
  recordCorrectionUpdate(book, res, summary, { operation: 'local' });
  const created = Boolean((res && res.created) ||
    (summary && summary.keptPreviousBetter));
  const complete = Boolean(summary && summary.complete);
  const manualEligible = Boolean(summary && summary.manualEligible);
  const remaining = created ? (summary.remainingSpreadSheets || 0)
    : (Number(book.spreadPagesCount) || 0);
  const remainingRotated = created
    ? Math.min(remaining, summary.remainingRotatedSheets || 0)
    : (Number(book.rotatedSpreadPagesCount) || 0);
  const uncertain = created ? (summary.uncertainSpreadPages || 0)
    : (Number(book.uncertainSpreadPagesCount) || 0);
  const needsText = Boolean(book.needsLocalText || book.stage3NativeOcr ||
    (summary && (summary.needsStage3 || summary.missingTextLayer ||
      summary.unconfirmedTextLayer)));
  // "Pronto" só com veredito completo validado (texto presente, nenhuma
  // folha dupla restante/em dúvida). Parcial mantém pendências e filas.
  recordLiveAuditUpdate(book.path, {
    ocrStatus: complete
      ? (book.ocrStatus === 'digital' && !needsText ? 'digital' : 'ocr_cached')
      : (needsText ? 'needs_local'
        : (book.ocrStatus === 'digital' ? 'digital' : 'needs_local')),
    hasSpreadPages: remaining > 0,
    spreadPagesCount: remaining,
    needsRotation: remainingRotated > 0,
    rotatedPagesCount: remainingRotated,
    rotationChecked: true,
    layoutAuditVersion: complete
      ? CURRENT_LAYOUT_AUDIT_VERSION
      : (Number(book.layoutAuditVersion) || 0),
    layoutChecked: complete,
    normalSpreadPagesCount: Math.max(0, remaining - remainingRotated),
    rotatedSpreadPagesCount: remainingRotated,
    singleVerticalPagesCount: Number(book.singleVerticalPagesCount) || 0,
    uncertainSpreadPagesCount: uncertain,
    failedPages: created
      ? (summary.failedPages || 0)
      : (Number(book.failedPages) || 0),
    pageCount: Number(book.auditPageCount) || Number(res && res.originalPages) || 0,
    localAttempts: (Number(book.localAttempts) || 0) + 1,
    localLastResult: complete ? 'completed' : (created ? 'partial' : 'failed'),
    localLastAt: Date.now(),
    manualEligible,
    algorithmAttempted: true,
    complete: created ? complete : null,
    partial: Boolean(summary && summary.partial),
    remainingSpreadSheets: remaining,
    remainingRotatedSheets: remainingRotated,
    remainingLandscapePages: summary
      ? summary.remainingLandscapePages : null,
    pagesWithoutText: summary ? summary.pagesWithoutText : null,
    keptPreviousBetter: Boolean(summary && summary.keptPreviousBetter),
    textLayerPages: summary ? summary.textLayerPages : null,
    pagesOcred: summary ? summary.pagesOcred : null,
    sheetReportSummary: summary ? summary.sheetReportSummary : '',
    attemptsUsed: summary ? summary.attemptsUsed : 0,
    attemptsReport: summary ? summary.attemptsReport : [],
    replacedPreviousCount: summary ? summary.replacedPreviousCount : 0,
    previousDeletionFailures: summary
      ? summary.previousDeletionFailures : [],
    outputPath: summary ? summary.outputPath : '',
    note: cleanStatusMsg(summary && summary.noteReport, complete
      ? 'Correção completa. O original foi preservado.'
      : (created
        ? 'Correção parcial — ainda não está pronto. O original continua visível.'
        : LOCAL_CORRECTION_FAILED_MSG))
  });
}

function runLocalCorrectionForBook(book, bgTask, { bookLabel = '', rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`a correção local de "${title}"`,
    (touch) => runLocalCorrectionForBookInner(book, bgTask, { bookLabel, rightToLeft, touch }));
}

async function runLocalCorrectionForBookInner(book, bgTask, { bookLabel = '', rightToLeft = false, touch = () => {} } = {}) {
  const title = book.title || book.fileName || 'PDF';
  const res = await correctPdfLocally(book, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    needsOcr: Boolean(book.needsLocalText || book.stage3NativeOcr ||
      book.missingTextLayer),
    ocrStatus: book.ocrStatus || '',
    expectedSpreadSheets: Number(book.spreadPagesCount) || 0,
    expectedRotatedSheets: Number(book.rotatedSpreadPagesCount) || 0,
    uncertainSpreadPages: Number(book.uncertainSpreadPagesCount) || 0,
    failedPages: Number(book.failedPages) || 0,
    onProgress: (data) => {
      touch();
      const page = Number(data && data.page) || 0;
      const totalPages = Number(data && data.totalPages) || 0;
      const stage = formatAttemptProgress(data,
        'processando uma folha deste livro');
      jobState.currentPage = page;
      jobState.currentBookPages = totalPages;
      jobState.statusMsg = `Correção local${bookLabel ? ` • ${bookLabel}` : ''}: ${stage || title}`;
      bgTask.update({
        currentItem: totalPages > 0 ? `${title} • Pág. ${page}/${totalPages}` : title,
        detail: jobState.statusMsg
      });
      notifyProgressThrottled(jobState.statusMsg);
    }
  });
  let summary = correctionSummaryOf(book, res, 'local');
  summary = await validateGeneratedPdf(book, res, summary);
  recordLocalCorrectionResult(book, res, summary);
  pushSummaryLog(title, summary, res,
    summary && summary.partial
      ? 'Correção parcial — ainda não está pronto. O original continua visível.'
      : LOCAL_CORRECTION_FAILED_MSG);
  return res;
}

function beginLocalCorrectionJob({
  title, total, detail, kind = 'pdf_local_correction',
  pauseMsg = 'Correção local pausada (vale entre páginas).',
  resumeMsg = 'Retomando correção local...',
  stopMsg = null,
  mode = 'local_correction'
}) {
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = mode;
  jobState.done = 0;
  jobState.target = total;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsLocalCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.currentPage = 0;
  jobState.currentBookPages = 0;
  jobState.statusMsg = detail;
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title,
    kind,
    instance: 'free',
    total,
    detail,
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = pauseMsg;
      controlLocalPdfCorrection('pause').catch(() => {});
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = resumeMsg;
      controlLocalPdfCorrection('resume').catch(() => {});
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = stopMsg ||
        `Correção local parada em ${jobState.done}/${jobState.target}. ` +
        'O arquivo anterior foi mantido.';
      jobState.currentTitle = '';
      controlLocalPdfCorrection('stop').catch(() => {});
      auditRuntime.activeBgTask = null;
      notifyJobListeners();
    }
  });
  if (bgTask.blocked) {
    jobState.running = false;
    jobState.paused = false;
    jobState.currentTitle = '';
    jobState.statusMsg = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}"). ` +
      'Pause ou pare essa tarefa antes de iniciar outra.';
    auditRuntime.activeBgTask = null;
    notifyJobListeners();
    return null;
  }
  auditRuntime.activeBgTask = bgTask;
  notifyJobListeners();
  return bgTask;
}

function finishLocalCorrectionJob(bgTask, rawMsg, { failed = false } = {}) {
  const msg = sanitizeUserMessage(rawMsg, {
    fallback: failed ? LOCAL_CORRECTION_FAILED_MSG : 'Correção local concluída.'
  });
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';
  jobState.currentPage = 0;
  jobState.currentBookPages = 0;
  jobState.statusMsg = msg;
  auditRuntime.activeBgTask = null;
  if (failed) bgTask.fail(msg);
  else bgTask.finish(msg);
  eventBus.emit(EVENTS.TOAST, msg);
  notifyJobListeners();
}

function isLocalStoppedError(err) {
  return Boolean(err && String(err.message || '').startsWith('LOCAL_STOPPED'));
}

/** Correção local de um livro (dúvida/sem OCR/falhas), sem enviar para IA. */
export async function startLocalCorrectionForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Correção local: ${title}`,
    total: 1,
    detail: 'Etapas 1-3 no aparelho: duplas confirmadas + OCR local com camada invisível (sem IA)...'
  });
  if (!bgTask) return false;
  jobState.currentTitle = title;
  notifyJobListeners();

  (async () => {
    try {
      const res = await runLocalCorrectionForBook(book, bgTask, { rightToLeft });
      jobState.done = 1;
      jobState.ok = res && res.complete ? 1 : 0;
      if (res && (res.partial || res.manualEligible)) jobState.needsLocalCount = 1;
      bgTask.update({ done: 1, total: 1 });
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask, sanitizeUserMessage(
        res && (res.shortMessage || res.message), {
          fallback: res && res.partial
            ? 'Correção parcial — ainda não está pronto. O original continua visível.'
            : LOCAL_CORRECTION_FAILED_MSG
        }));
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = 'Correção local interrompida. Nenhum arquivo parcial foi entregue.';
        auditRuntime.activeBgTask = null;
        notifyJobListeners();
        return;
      }
      jobState.errors = 1;
      jobState.done = 1;
      const errMsg = sanitizeUserMessage(err,
        { fallback: LOCAL_CORRECTION_FAILED_MSG });
      recordPreservedBookNote(book,
        `${errMsg} O arquivo anterior e o original foram mantidos; ` +
        'tente de novo ou use Editar manualmente.');
      pushJobLog({ level: 'err', title, detail: errMsg });
      finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    }
  })();

  return true;
}

/**
 * Correção local em lote para a fila de dúvida/sem OCR (antes "Enviar p/
 * IA"). `limit` segue o limite de lote da tela (0 = contínuo/todos).
 * Progresso por livro e por página; pausar/parar valem entre páginas e
 * entre livros, em segundo plano sem travar a interface.
 */
export async function startLocalCorrectionBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false
} = {}) {
  if (jobState.running) return false;

  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    jobState.running = true;
    jobState.mode = 'local_correction';
    jobState.statusMsg = 'Preparando a fila de correção local...';
    notifyJobListeners();
    let loaded;
    try {
      loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery, forceRefresh: true });
    } catch (err) {
      jobState.running = false;
      jobState.statusMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível preparar a fila de correção local. Tente de novo.'
      });
      notifyJobListeners();
      eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
      return false;
    }
    queue = loaded.items.filter((b) => b.localQueue);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }

  if (!queue.length) {
    jobState.running = false;
    jobState.statusMsg = 'Nenhum PDF aguardando correção local neste filtro.';
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF aguardando correção local neste filtro.');
    return false;
  }

  const bgTask = beginLocalCorrectionJob({
    title: 'Correção local em lote (sem IA)',
    total: queue.length,
    detail: `Corrigindo ${queue.length} livro(s) no aparelho: duplas confirmadas + OCR local com camada invisível...`
  });
  if (!bgTask) return false;

  (async () => {
    let created = 0;
    let partialBooks = 0;
    let manualEligible = 0;
    let keptPrevious = 0;
    let replacedPrevious = 0;
    let deletionFailures = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.currentPage = 0;
        jobState.currentBookPages = Number(book.auditPageCount) || 0;
        jobState.statusMsg = `Correção local: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await runLocalCorrectionForBook(book, bgTask, {
            bookLabel: `livro ${i + 1}/${queue.length}`,
            rightToLeft
          });
          if (res && res.complete) {
            created++;
            jobState.ok++;
          }
          if (res && res.partial) {
            partialBooks++;
            jobState.needsLocalCount++;
          }
          if (res && res.manualEligible) {
            manualEligible++;
          }
          if (res && res.keptPreviousBetter) keptPrevious++;
          replacedPrevious += Number(res && res.replacedPreviousCount) || 0;
          deletionFailures += Array.isArray(res && res.previousDeletionFailures)
            ? res.previousDeletionFailures.length : 0;
        } catch (bookErr) {
          if (isLocalStoppedError(bookErr) || (bookErr && bookErr.code === 'ABORTED')) throw bookErr;
          jobState.errors++;
          manualEligible++;
          const errMsg = sanitizeUserMessage(bookErr,
            { fallback: LOCAL_CORRECTION_FAILED_MSG });
          recordPreservedBookNote(book,
            `${errMsg} O arquivo anterior e o original foram mantidos; ` +
            'tente de novo ou use Editar manualmente.');
          pushJobLog({ level: 'err', title, detail: errMsg });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${created} completo(s) • ${partialBooks} parcial(is) • ${manualEligible} elegível(is) ao manual • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }

      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `Correção local em lote concluída: ${created}/${queue.length} livro(s) completo(s) no aparelho` +
        (partialBooks ? `, ${partialBooks} parcial(is) — ainda não pronto(s), original visível` : '') +
        (manualEligible ? `, ${manualEligible} elegível(is) à ferramenta manual` : '') +
        (keptPrevious ? `, ${keptPrevious} com a versão anterior melhor mantida (nova pior descartada)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.');
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Correção local parada em ${jobState.done}/${jobState.target}. ` +
          'Os arquivos anteriores foram mantidos.';
        auditRuntime.activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishLocalCorrectionJob(bgTask,
        sanitizeUserMessage(err, {
          fallback: 'Erro no lote de correção local. Os livros pendentes continuam na fila; tente de novo.'
        }), { failed: true });
    }
  })();

  return true;
}

// ============================================================================
// 5. REVISOR DOS CORRIGIDOS
// Somente livros que já passaram pela correção (virar duplas, duplas,
// OCR) — nunca a biblioteca inteira. Confere o PDF gerado página por
// página, tenta reparar a partir do original vinculado em ciclo
// limitado e só o não resolvido vai para a edição manual com
// folha/motivo. Reparo que não melhora é descartado pelo nativo.
// ============================================================================

function runReviewForBook(book, bgTask, { rightToLeft = false } = {}) {
  const title = book.title || book.fileName || 'PDF';
  return withBookWatchdog(`a revisão de "${title}"`,
    (touch) => runReviewForBookInner(book, bgTask, { rightToLeft, touch }));
}

async function runReviewForBookInner(book, bgTask, { rightToLeft = false, touch = () => {} } = {}) {
  const title = book.title || book.fileName || 'PDF';
  const res = await reviewCorrectedPdf(book, {
    rightToLeft,
    outputDir: getEffectivePdfOutputDir(),
    categoryPath: book.categoryPath || '',
    onProgress: (data) => {
      touch();
      const page = Number(data && data.page) || 0;
      const totalPages = Number(data && data.totalPages) || 0;
      const stage = formatAttemptProgress(data,
        'conferindo o livro corrigido');
      jobState.currentPage = page;
      jobState.currentBookPages = totalPages;
      jobState.statusMsg = `Revisor: ${stage || title}`;
      bgTask.update({
        currentItem: totalPages > 0 ? `${title} • Pág. ${page}/${totalPages}` : title,
        detail: jobState.statusMsg
      });
      notifyProgressThrottled(jobState.statusMsg);
    }
  });
  recordCorrectionUpdate(book, res, null, { operation: 'review' });
  const approved = Boolean(res && res.approved);
  // Contagens do corrigido real conferido (o mantido, se o reparo pior
  // foi descartado) — nunca as contagens antigas do cartão somadas.
  const hasMeasuredRemaining = res &&
    res.remainingSpreadSheets !== null &&
    res.remainingSpreadSheets !== undefined;
  const remaining = hasMeasuredRemaining
    ? Math.max(0, Number(res.remainingSpreadSheets) || 0)
    : (Number(book.remainingSpreadSheets) || 0);
  const pagesWithoutText = res && res.pagesWithoutText !== undefined
    ? res.pagesWithoutText : (book.pagesWithoutText ?? null);
  const textLayerPages = res && res.textLayerPages !== undefined &&
      res.textLayerPages !== null
    ? res.textLayerPages : (book.textLayerPages ?? null);
  const needsText = Boolean(pagesWithoutText > 0 || textLayerPages === 0);
  recordLiveAuditUpdate(
    String((res && res.outputPath) || book.path || ''), {
      ocrStatus: approved
        ? (book.ocrStatus === 'digital' ? 'digital' : 'ocr_cached')
        : (needsText ? 'needs_local' : (book.ocrStatus || 'ocr_cached')),
      hasSpreadPages: remaining > 0,
      spreadPagesCount: remaining,
      needsRotation: false,
      rotatedPagesCount: 0,
      rotationChecked: true,
      layoutAuditVersion: approved
        ? CURRENT_LAYOUT_AUDIT_VERSION
        : (Number(book.layoutAuditVersion) || 0),
      layoutChecked: approved,
      normalSpreadPagesCount: remaining,
      rotatedSpreadPagesCount: 0,
      singleVerticalPagesCount: Number(book.singleVerticalPagesCount) || 0,
      uncertainSpreadPagesCount: 0,
      failedPages: Number(book.failedPages) || 0,
      pageCount: Number(res && res.pages) ||
        Number(book.auditPageCount) || 0,
      localAttempts: Number(book.localAttempts) || 0,
      localLastResult: approved ? 'completed' : 'partial',
      localLastAt: Date.now(),
      manualEligible: Boolean(res && res.manualEligible),
      algorithmAttempted: true,
      complete: approved,
      partial: !approved,
      remainingSpreadSheets: remaining,
      remainingRotatedSheets: 0,
      remainingLandscapePages: res &&
          res.remainingLandscapePages !== undefined
        ? res.remainingLandscapePages : remaining,
      pagesWithoutText,
      keptPreviousBetter: Boolean(res && res.keptPreviousBetter),
      textLayerPages,
      pagesOcred: book.pagesOcred ?? null,
      sheetReportSummary: '',
      attemptsUsed: Number(res && res.attemptsUsed) || 0,
      attemptsReport: Array.isArray(res && res.attemptsReport)
        ? res.attemptsReport : [],
      replacedPreviousCount: Number(res && res.replacedPreviousCount) || 0,
      previousDeletionFailures: Array.isArray(
        res && res.previousDeletionFailures)
        ? res.previousDeletionFailures : [],
      reviewedApproved: approved,
      isCorrectedBook: true,
      outputPath: String((res && res.outputPath) || ''),
      note: cleanStatusMsg(res && res.noteMessage,
        approved
          ? 'Revisado e aprovado página por página.'
          : 'Revisor encontrou pendência para edição manual.')
    });
  pushSummaryLog(title, null, res,
    'Revisor: o corrigido ainda tem pendência para edição manual. Não é livro pronto.');
  return res;
}

/** Revisa um livro já corrigido (individual). */
export async function startReviewCorrectedForBook(book, { rightToLeft = false } = {}) {
  if (!book || !book.path || jobState.running) return false;
  if (!isCorrectedPdfBook(book)) {
    eventBus.emit(EVENTS.TOAST,
      'O revisor só roda em livro que já passou pela correção (virar duplas, duplas e OCR).');
    return false;
  }
  const title = book.title || book.fileName || 'PDF';
  const bgTask = beginLocalCorrectionJob({
    title: `Revisor dos corrigidos: ${title}`,
    total: 1,
    detail: 'Conferindo o PDF corrigido página por página e reparando o que der, sem tocar no original...',
    pauseMsg: 'Revisor pausado (vale entre páginas). O corrigido anterior foi mantido.',
    resumeMsg: 'Retomando o revisor dos corrigidos...',
    stopMsg: 'Revisor parado. O corrigido anterior foi mantido.'
  });
  if (!bgTask) return false;
  jobState.mode = 'review_corrected';
  jobState.currentTitle = title;
  notifyJobListeners();
  (async () => {
    try {
      const res = await runReviewForBook(book, bgTask, { rightToLeft });
      jobState.done = 1;
      jobState.ok = res && res.approved ? 1 : 0;
      if (res && !res.approved) jobState.needsLocalCount = 1;
      bgTask.update({ done: 1, total: 1 });
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask, cleanStatusMsg(
        res && (res.shortMessage || res.message),
        'Revisor: o corrigido ainda tem pendência para edição manual. Não é livro pronto.'));
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = 'Revisor interrompido. O corrigido anterior foi mantido.';
        auditRuntime.activeBgTask = null;
        notifyJobListeners();
        return;
      }
      jobState.errors = 1;
      jobState.done = 1;
      const errMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível revisar este livro corrigido. O arquivo anterior foi mantido; tente de novo.'
      });
      recordPreservedBookNote(book,
        `${errMsg} Nada foi substituído; tente de novo ou use Editar manualmente.`);
      pushJobLog({ level: 'err', title, detail: errMsg });
      finishLocalCorrectionJob(bgTask, errMsg, { failed: true });
    }
  })();
  return true;
}

/** Revisa em lote somente os corrigidos do filtro (nunca o acervo todo). */
export async function startReviewCorrectedBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false
} = {}) {
  if (jobState.running) return false;
  let queue = Array.isArray(books) && books.length
    ? books.filter((b) => isCorrectedPdfBook(b)) : [];
  if (!queue.length) {
    jobState.running = true;
    jobState.mode = 'review_corrected';
    jobState.statusMsg = 'Preparando a fila do revisor dos corrigidos...';
    notifyJobListeners();
    // Escopo do revisor = classificação Pessoal atual, sem a busca de
    // texto: é a mesma contagem da aba e do botão "Revisar corrigidos".
    let loaded;
    try {
      loaded = await loadPdfBooksWithAudit({
        personalFilter, searchQuery: '', forceRefresh: true
      });
    } catch (err) {
      jobState.running = false;
      jobState.statusMsg = sanitizeUserMessage(err, {
        fallback: 'Não foi possível preparar a fila do revisor. Tente de novo.'
      });
      notifyJobListeners();
      eventBus.emit(EVENTS.TOAST, jobState.statusMsg);
      return false;
    }
    queue = loaded.items.filter((b) => b.isCorrectedBook);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }
  if (!queue.length) {
    jobState.running = false;
    jobState.statusMsg = 'Nenhum livro corrigido nesta classificação Pessoal para o revisor conferir.';
    notifyJobListeners();
    eventBus.emit(EVENTS.TOAST,
      'Nenhum livro corrigido nesta classificação Pessoal para o revisor conferir.');
    return false;
  }
  const bgTask = beginLocalCorrectionJob({
    title: 'Revisor dos corrigidos (lote)',
    total: queue.length,
    detail: `Revisando ${queue.length} livro(s) já corrigido(s), página por página, com reparo automático do que der...`,
    pauseMsg: 'Revisor pausado (vale entre páginas). Os corrigidos anteriores foram mantidos.',
    resumeMsg: 'Retomando o revisor dos corrigidos...',
    stopMsg: 'Revisor parado. Os corrigidos anteriores foram mantidos.'
  });
  if (!bgTask) return false;
  jobState.mode = 'review_corrected';
  notifyJobListeners();
  (async () => {
    let approved = 0;
    let repaired = 0;
    let manual = 0;
    let keptPrevious = 0;
    let replacedPrevious = 0;
    let deletionFailures = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;
        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `Revisor: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({ done: i, total: queue.length, currentItem: title, detail: jobState.statusMsg });
        notifyJobListeners();
        try {
          const res = await runReviewForBook(book, bgTask, { rightToLeft });
          if (res && res.approved) { approved++; jobState.ok++; }
          if (res && res.repaired) repaired++;
          if (res && res.keptPreviousBetter && !res.approved) keptPrevious++;
          if (res && !res.approved) { manual++; jobState.needsLocalCount++; }
          replacedPrevious += Number(res && res.replacedPreviousCount) || 0;
          deletionFailures += Array.isArray(res && res.previousDeletionFailures)
            ? res.previousDeletionFailures.length : 0;
        } catch (bookErr) {
          if (isLocalStoppedError(bookErr) || (bookErr && bookErr.code === 'ABORTED')) throw bookErr;
          jobState.errors++;
          manual++;
          const errMsg = sanitizeUserMessage(bookErr, {
            fallback: 'Não foi possível revisar este livro corrigido. O arquivo anterior foi mantido; tente de novo.'
          });
          recordPreservedBookNote(book,
            `${errMsg} Nada foi substituído; tente de novo ou use Editar manualmente.`);
          pushJobLog({ level: 'err', title, detail: errMsg });
        }
        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${approved} aprovado(s) • ${repaired} reparado(s) • ${manual} p/ manual • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }
      if (bgTask.isStopped()) return;
      finishLocalCorrectionJob(bgTask,
        `Revisor concluído: ${approved}/${queue.length} corrigido(s) aprovado(s)` +
        (repaired ? `, ${repaired} reparado(s) automaticamente` : '') +
        (manual ? `, ${manual} com pendência para edição manual (parcial, não é livro pronto)` : '') +
        (keptPrevious ? `, ${keptPrevious} com o corrigido anterior melhor mantido (reparo pior descartado)` : '') +
        (replacedPrevious ? `, ${replacedPrevious} versão(ões) anterior(es) excluída(s)` : '') +
        (deletionFailures ? `, ${deletionFailures} versão(ões) anterior(es) NÃO excluída(s) — continuam no aparelho e podem aparecer duplicadas` : '') +
        (jobState.errors ? `, ${jobState.errors} erro(s)` : '') + '.');
    } catch (err) {
      if (isLocalStoppedError(err) || (err && err.code === 'ABORTED')) {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Revisor parado em ${jobState.done}/${jobState.target}. ` +
          'Os corrigidos anteriores foram mantidos.';
        auditRuntime.activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishLocalCorrectionJob(bgTask,
        sanitizeUserMessage(err, {
          fallback: 'Erro no lote do revisor. Os corrigidos anteriores foram mantidos; tente de novo.'
        }), { failed: true });
    }
  })();
  return true;
}

// FIM library-pdf-ocr-audit-engine.js
