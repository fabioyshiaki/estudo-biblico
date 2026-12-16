/**
 * Interface da ferramenta "OCR & PDFs Off-line" dentro do Organizador.
 * Três tarefas preliminares, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois, com salvaguardas);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido localmente).
 * TUDO LOCAL neste fluxo por padrão, sem IA: separação vetorial e OCR
 * no próprio aparelho, preservando a formatação original. Exceção
 * opcional: o botão "OCR por IA (gratuito, opcional)" em livro
 * corrigido/pendente de OCR, que só envia imagem de página ao Gemini
 * Free depois do consentimento explícito nesta tela (sem confirmar,
 * nada sai do aparelho) e aplica a camada invisível localmente.
 * As ferramentas manuais
 * (library-manual-fix-editor.js) só aparecem DEPOIS da tentativa automática,
 * quando o resultado ficou com erro/dúvida ou para refazer um corrigido.
 * Página simples com texto vertical não entra na etapa 1 nem é cortada.
 * "Pronto" só depois das três verificações e da validação da saída:
 * PDF gerado sem camada de texto esperada ou com folha dupla restante é
 * correção parcial relatada com contagens, nunca completo nem pronto.
 * - Nunca altera os arquivos .pdf originais do usuário.
 * - Mantém botão dedicado para reverificar todos os PDFs já analisados com o motor v6.4.
 * - Suporta acervos grandes (8.000+ PDFs) com carregamento progressivo automático na rolagem.
 */

import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  normalizePdfPathKey,
  getPdfOcrAuditJobState,
  subscribePdfOcrAuditJob,
  pausePdfOcrAuditJob,
  resumePdfOcrAuditJob,
  stopPdfOcrAuditJob,
  loadPdfBooksWithAudit,
  startOfflinePdfAuditScan,
  startSpreadSeparatorForBook,
  startSpreadSeparatorBatch,
  invalidateCorrectedBooksCountCache
} from '../ai/library-pdf-ocr-audit-engine.js';
// Namespace para detectar a correção local da etapa 3 sem quebrar a tela se
// ela ainda não existir nesta versão (erro visível em pt-BR, nunca IA).
import * as pdfAuditEngine from '../ai/library-pdf-ocr-audit-engine.js';
import {
  classifyPdfAudit,
  isCorrectedPdfBook
} from '../ai/library-pdf-layout-classification.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  planResetCorrectedPdfs,
  resetCorrectedPdfs,
  getPdfGlobalCacheSummary,
  clearPdfTextCache,
  DEFAULT_PDF_OUTPUT_DIR,
  DEFAULT_PDF_OUTPUT_DIR_LABEL,
  getPdfOutputDirPreference,
  setPdfOutputDirPreference,
  resetPdfOutputDirPreference,
  getEffectivePdfOutputDir
} from '../formats/library-pdf-ocr-service.js';
import { pickLibraryFolder } from './library-folder-picker.js';
import { openLibraryManualFixEditor } from './library-manual-fix-editor.js';
import {
  getAiOcrFreeStatus,
  isAiOcrEligibleBook,
  AI_OCR_MAX_PAGES_PER_ROUND,
  AI_OCR_MAX_BOOKS_PER_BATCH,
  AI_OCR_MAX_PAGES_PER_BATCH
} from '../ai/library-pdf-ai-ocr.js';

// Mensagem do nativo/ponte só vai para a tela saneada (pt-BR intacta,
// exceção crua vira explicação em pt-BR; detalhe só no console).
function cleanMsg(raw, fallback) {
  return sanitizeUserMessage(raw, { fallback, emptyFallback: '' });
}
function toastError(onToast, err, fallback) {
  onToast(sanitizeUserMessage(err, { fallback }));
}
// Linha de log reconstruída de título + detalhe saneado: título de livro
// em outro idioma não é mensagem de erro e não passa pelo saneador.
function logLineText(lg) {
  const detail = cleanMsg(lg && lg.detail,
    'A operação falhou neste livro. Tente de novo; se repetir, use Editar manualmente.');
  const title = String((lg && lg.title) || '');
  if (!title) {
    return cleanMsg(lg && lg.text,
      'A operação falhou neste livro. Tente de novo; se repetir, use Editar manualmente.');
  }
  const prefix = lg.level === 'warn' ? '•' : (lg.ok ? '✓' : '✗');
  return `${prefix} ${title}${detail ? `: ${detail}` : ''}`;
}

const RENDER_PAGE_SIZE = 60;

// Correção local da etapa 3 (OCR no aparelho), implementada no motor de
// auditoria. Resolução por namespace: se ainda não existir nesta versão,
// o clique mostra erro visível em pt-BR — nunca cai para IA.
function resolveLocalOcrBatchFn() {
  return pdfAuditEngine.startLocalCorrectionBatch ||
    pdfAuditEngine.startLocalOcrRecoveryBatch || null;
}
function resolveLocalOcrBookFn() {
  return pdfAuditEngine.startLocalCorrectionForBook ||
    pdfAuditEngine.startLocalOcrRecoveryForBook || null;
}
const LOCAL_OCR_UNAVAILABLE_MSG =
  'A correção local da etapa 3 (OCR no aparelho) ainda não está disponível nesta versão do aplicativo. Nada foi enviado para IA.';

// Consentimento explícito do OCR por IA opcional, ANTES de qualquer
// envio. Sem chave gratuita, explica e não envia; sem confirmar no
// diálogo, nada sai do aparelho. O caminho local segue sendo o padrão.
function confirmAiOcrConsent({ onToast, scopeLabel }) {
  const status = getAiOcrFreeStatus();
  if (!status.ok) {
    onToast(cleanMsg(status.reason,
      'Sem chave gratuita disponível: o OCR por IA não envia nada. Configure a chave Free Tier em Configurações → IA ou use a correção local.'));
    return false;
  }
  const msg = [
    `OCR por IA (gratuito, opcional) — ${scopeLabel}`,
    '',
    '• As imagens das páginas candidatas (sem texto ou com confusões de OCR) serão enviadas ao Gemini Free para análise. Página com texto bom não é enviada.',
    `• Limite desta rodada: até ${AI_OCR_MAX_PAGES_PER_ROUND} página(s) por livro` +
      ` (lote: até ${AI_OCR_MAX_BOOKS_PER_BATCH} livro(s) e ${AI_OCR_MAX_PAGES_PER_BATCH} página(s) no total).`,
    '• Somente créditos gratuitos: nunca usa a instância Pro/paga e para se a cota gratuita acabar.',
    '• A IA só lê a imagem e devolve o texto com as posições; o aplicativo aplica uma camada de texto invisível sobre a imagem original, aqui no aparelho. O layout e a formatação não mudam, o original fica intacto e fica um único corrigido (versão pior é descartada).',
    '• Você pode pausar ou parar a qualquer momento. Sem confirmar aqui, nada sai do aparelho.',
    '',
    'Enviar as páginas candidatas ao Gemini Free?'
  ].join('\n');
  return window.confirm(msg);
}

// Edição manual SOMENTE pós-algoritmo: a tentativa automática já aconteceu e
// ficou com erro/dúvida (folha duvidosa sem cortar, páginas que falharam,
// OCR que não resolveu), ou o livro já é uma versão corrigida (refazer).
// Nunca aparece como caminho principal antes da tentativa automática.
function canEditManually(item) {
  if (!item) return false;
  // Definição única (vínculo ou sufixo gerado, inclusive "(OCR Local)"):
  // já gerou corrigido pode refazer manualmente.
  if (isCorrectedPdfBook(item)) return true;
  // Classificação atual: elegível somente após o algoritmo local tentar e a
  // dúvida/falha persistir (manualEligible).
  if (typeof item.manualEligible === 'boolean') return item.manualEligible;
  // Reserva para registros/classificação antigos sem o campo.
  if (Number(item.uncertainSpreadPagesCount) > 0) return true;
  if (Number(item.failedPages) > 0) return true;
  return item.ocrStatus === 'needs_local' || item.ocrStatus === 'needs_ai';
}

function manualInitialMode(item) {
  if (item.stage1RotatedSpread) return 'rotated';
  // Folha dupla restante/dúvida se marca na ferramenta de duplas, mesmo
  // se o livro também estiver sem OCR (etapa 3 vem depois das 1-2).
  if (Number(item.remainingSpreadSheets) > 0 ||
      Number(item.uncertainSpreadPagesCount) > 0 || item.stage2DoublePages) return 'spread';
  if (item.missingTextLayer || item.ocrStatus === 'needs_local' ||
      item.ocrStatus === 'needs_ai' || Number(item.failedPages) > 0) return 'ocr';
  return 'spread';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumber(n) {
  const num = Number(n) || 0;
  try {
    return num.toLocaleString('pt-BR');
  } catch (err) {
    return String(num);
  }
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

function renderOcrStatusBadge(item) {
  const badges = [];
  if (item.ocrStatus === 'digital') {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--digital" title="Já possui texto digital selecionável e pesquisável">Digital OK</span>');
  } else if (item.ocrStatus === 'ocr_cached') {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--cached" title="OCR local off-line concluído e salvo no cache">OCR Local OK</span>');
  } else if (item.ocrStatus === 'needs_ocr') {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--needs-ocr" title="PDF escaneado sem texto selecionável — pronto para OCR off-line">Precisa OCR</span>');
  } else if (item.ocrStatus === 'needs_local' || item.ocrStatus === 'needs_ai') {
    const failSuffix = Number(item.failedPages) > 0 ? ` (${item.failedPages} pág.)` : '';
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--needs-ai" title="O OCR automático não resolveu — correção local no aparelho ou edição manual">Correção local${failSuffix}</span>`);
  } else {
    badges.push('<span class="lib-src-badge lib-src-badge--pending">Não verificado</span>');
  }

  if (item.rotatedSpreadPagesCount > 0) {
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--needs-ocr" title="Etapa 1: folha dupla girada na vertical. Primeiro girar para a orientação de leitura; depois separar.">1. Folha dupla girada (${item.rotatedSpreadPagesCount})</span>`);
  }
  if (item.normalSpreadPagesCount > 0) {
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--spread" title="Etapa 2: folha dupla deitada confirmada pelo conteúdo e pela calha central">2. Págs. duplas (${item.normalSpreadPagesCount})</span>`);
  }
  if (item.uncertainSpreadPagesCount > 0) {
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--needs-ai" title="Folha possivelmente dupla sem confirmação segura: não será cortada automaticamente; use a correção local ou a edição manual">Dúvida sem cortar (${item.uncertainSpreadPagesCount})</span>`);
  }
  if (item.singleVerticalPagesCount > 0) {
    badges.push(`<span class="lib-src-badge lib-src-badge--pending" title="Página simples com texto na vertical: não entra na etapa 1 e não é virada/cortada automaticamente">Simples vertical (${item.singleVerticalPagesCount})</span>`);
  }
  if (item.pendingLayoutCheck) {
    badges.push('<span class="lib-src-badge lib-src-badge--pending" title="Analisado com a lógica antiga — aguardando reverificação das etapas 1 a 3">Rever etapas 1-3</span>');
  }
  if (item.partialCorrection) {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--needs-ai" title="Correção parcial: o PDF gerado ainda tem pendência das etapas 1 a 3, o livro não está pronto e o original continua visível">Correção parcial</span>');
  }
  if (Number(item.remainingSpreadSheets) > 0 &&
      !(item.normalSpreadPagesCount > 0) &&
      !(item.rotatedSpreadPagesCount > 0)) {
    // Com selos das etapas 1/2 o mesmo número já está no cartão
    // (deitadas + giradas = restantes); não repetir como outro selo.
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--spread" title="Folhas duplas que restaram sem separar na última correção">Restam duplas (${item.remainingSpreadSheets})</span>`);
  }
  if (item.missingTextLayer) {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--needs-ocr" title="A saída ficou sem camada de texto: a etapa 3 (OCR local) ainda é obrigatória">Sem camada de texto</span>');
  }
  if (item.manualEligible) {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--needs-ai" title="A correção automática já tentou e a dúvida/falha persistiu: use Editar manualmente neste livro">Elegível ao manual</span>');
  }
  if (item.isCorrectedBook) {
    // Selo estático do cartão: o .lib-corrected-badge da Biblioteca é
    // absoluto sobre a capa e aqui sobrepunha botões/selos.
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--cached" title="Versão corrigida localmente pelo aplicativo">Corrigido</span>');
  }
  if (item.reviewedApproved) {
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--cached" title="Revisor dos corrigidos: aprovado página por página, sem defeitos">Revisado</span>');
  }

  return badges.join(' ');
}

export function mountLibraryOcrAuditView({
  containerEl,
  personalGroups = [],
  initialPersonal = '',
  modelId = '', // compatibilidade com quem monta a tela; este fluxo é 100% local, sem IA
  onOpenBook = null,
  onCatalogMutated = () => {},
  onMinimize = null,
  onToast = () => {}
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {} };

  const initJob = getPdfOcrAuditJobState();
  const state = {
    subTab: 'stage1_rotated_spread', // etapas 1, 2 e 3, depois prontos/a verificar/todos
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    ocrBatchLimit: 10,
    outputDir: getPdfOutputDirPreference(), // '' = pasta padrão
    readyFilters: new Set(), // subfiltros da aba Já Prontos: 'digital'|'ocr_cached'|'single_vertical'
    rightToLeft: false, // livro hebraico: separar direita -> esquerda
    visibleLimit: RENDER_PAGE_SIZE,
    items: [],
    counts: {
      totalPdfs: 0,
      ready: 0,
      digital: 0,
      ocrCached: 0,
      needsOcr: 0,
      needsAi: 0,
      unchecked: 0,
      pendingRotationCheck: 0,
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
      pendingLayoutCheck: 0,
      localQueue: 0,
      needsLocal: 0,
      manualEligible: 0,
      algorithmAttempted: 0,
      correctedBooks: 0,
      correctedBooksInFilter: 0,
      reviewedApproved: 0
    },
    globalCache: { cachedPages: 0, cachedBooks: 0, sizeBytes: 0 },
    loading: true,
    singleBusyPath: '',
    singleBusyKind: '', // 'local' | 'recheck'
    resetReport: null,
    job: initJob
  };

  let destroyed = false;
  let searchTimer = null;
  let unsubJob = null;
  let wasRunning = Boolean(initJob.running);
  let lastAuditUpdateSeq = Number(initJob.lastAuditUpdateSeq) || 0;
  let lastCatalogMutatedSeq = Number(initJob.catalogMutatedSeq) || 0;
  let lastCorrectionSeq = Number(initJob.lastCorrectionSeq) || 0;
  // Nota da última correção por caminho de saída/origem: sobrevive à
  // recarga da lista (original oculto não leva o aviso junto) e mostra
  // no cartão certo se a versão anterior não pôde ser excluída.
  const correctionNotesByPath = new Map();
  const openLogDetails = new Set();
  let itemsByKey = new Map();

  containerEl.innerHTML = `
    <div class="lib-ai-stats-grid" id="lib-ocr-stats"></div>
    <section class="lib-ai-panel" id="lib-ocr-controls"></section>
    <div class="lib-ai-tabs-row" id="lib-ocr-tabs"></div>
    <div class="lib-ai-tabs-row" id="lib-ocr-ready-filters" hidden></div>

    <div class="lib-ai-filter-row">
      <input
        type="search"
        class="lib-search-input"
        id="lib-ocr-search"
        placeholder="Filtrar PDFs por título, autor ou pasta..."
        value=""
        autocomplete="off"
      />
      <select class="lib-ai-select" id="lib-ocr-personal-sel" aria-label="Filtrar por classificação Pessoal">
        <option value="">Toda classificação Pessoal</option>
      </select>
    </div>

    <div class="lib-ai-list" id="lib-ocr-list">
      <div class="lib-empty-card"><p>Carregando PDFs da Biblioteca...</p></div>
    </div>
  `;

  const statsEl = containerEl.querySelector('#lib-ocr-stats');
  const controlsEl = containerEl.querySelector('#lib-ocr-controls');
  const tabsEl = containerEl.querySelector('#lib-ocr-tabs');
  const readyFiltersEl = containerEl.querySelector('#lib-ocr-ready-filters');
  const searchInpEl = containerEl.querySelector('#lib-ocr-search');
  const personalSelEl = containerEl.querySelector('#lib-ocr-personal-sel');
  const listEl = containerEl.querySelector('#lib-ocr-list');

  function rebuildItemsIndex() {
    itemsByKey = new Map();
    for (const it of state.items) {
      if (it && it.path) {
        itemsByKey.set(normalizePdfPathKey(it.path), it);
      }
    }
  }

  function recomputeCountsFromItems() {
    const c = {
      totalPdfs: state.items.length,
      ready: 0,
      digital: 0,
      ocrCached: 0,
      needsOcr: 0,
      needsAi: 0,
      unchecked: 0,
      pendingRotationCheck: 0,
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
      pendingLayoutCheck: 0,
      localQueue: 0,
      needsLocal: 0,
      manualEligible: 0,
      algorithmAttempted: 0,
      // Total de corrigidos é sem busca de texto (aba/botão); a lista
      // filtrada só alimenta correctedBooksInFilter. Recalcular o total
      // a partir dos itens da busca fazia a aba oscilar 0/1/2 ao digitar.
      correctedBooks: state.counts.correctedBooks || 0,
      correctedBooksInFilter: 0,
      reviewedApproved: 0
    };
    for (const it of state.items) {
      Object.assign(it, classifyPdfAudit(it, it.audit));
      if (it.ocrStatus === 'digital') c.digital++;
      else if (it.ocrStatus === 'ocr_cached') c.ocrCached++;
      else if (it.ocrStatus === 'needs_ocr') c.needsOcr++;
      else if (it.ocrStatus === 'unchecked') c.unchecked++;
      if (it.ready) c.ready++;
      // Fila local inclui dupla + sem OCR (correção 1→2→3); separar
      // sozinho nesse caso geraria parcial sem texto.
      if (it.localQueue) c.needsAi++;
      if (it.pendingLayoutCheck) {
        c.pendingLayoutCheck++;
        c.pendingRotationCheck++;
      }
      if (it.hasSpreadPages) c.hasSpread++;
      if (it.needsRotation) c.needsRotation++;
      if (it.needsLayoutFix) c.needsLayoutFix++;
      if (it.stage1RotatedSpread) c.stage1RotatedSpread++;
      if (it.stage2DoublePages) c.stage2DoublePages++;
      if (it.stage3NativeOcr) c.stage3NativeOcr++;
      if (it.separatorQueue) c.separatorQueue++;
      if (it.separatorOnlyQueue) c.separatorOnlyQueue++;
      if (it.partialCorrection) c.partialCorrection++;
      if (it.uncertainSpreadPagesCount > 0) c.uncertainSpread++;
      if (it.singleVerticalPagesCount > 0) c.singleVertical++;
      if (it.localQueue) c.localQueue++;
      if (it.localQueue) c.needsLocal++;
      if (it.manualEligible) c.manualEligible++;
      if (it.algorithmAttempted) c.algorithmAttempted++;
      if (it.isCorrectedBook) c.correctedBooksInFilter++;
      if (it.reviewedApproved) c.reviewedApproved++;
    }
    c.pendingAuditTotal = c.unchecked + c.pendingLayoutCheck;
    state.counts = c;
  }

  function syncPersonalSelect() {
    if (!personalSelEl) return;
    const groups = Array.isArray(personalGroups) ? personalGroups : [];
    personalSelEl.innerHTML = [
      '<option value="">Toda classificação Pessoal</option>',
      ...groups.map((g) => `<option value="${escapeHtml(g.path)}"${state.personalFilter === g.path ? ' selected' : ''}>${escapeHtml(g.path)} (${g.totalCount})</option>`)
    ].join('');
  }

  function getFilteredItems() {
    return state.items.filter((it) => {
      if (state.subTab === 'stage1_rotated_spread') return Boolean(it.stage1RotatedSpread);
      if (state.subTab === 'stage2_double_pages') {
        return Boolean(it.stage2DoublePages || it.uncertainSpreadPagesCount > 0 ||
          Number(it.remainingSpreadSheets) > 0);
      }
      if (state.subTab === 'stage3_native_ocr') {
        return Boolean(it.stage3NativeOcr || it.uncertainSpreadPagesCount > 0 ||
          it.missingTextLayer || it.partialCorrection ||
          it.ocrStatus === 'needs_local' || it.ocrStatus === 'needs_ai');
      }
      if (state.subTab === 'ready') {
        if (!it.ready) return false;
        const f = state.readyFilters;
        if (f.has('digital') && it.ocrStatus !== 'digital') return false;
        if (f.has('ocr_cached') && it.ocrStatus !== 'ocr_cached') return false;
        if (f.has('single_vertical') && !(it.singleVerticalPagesCount > 0)) return false;
        return true;
      }
      if (state.subTab === 'corrected') return Boolean(it.isCorrectedBook);
      if (state.subTab === 'unchecked') return it.ocrStatus === 'unchecked' || it.pendingLayoutCheck;
      return true;
    });
  }

  function renderStats() {
    if (!statsEl) return;
    const c = state.counts;
    const gc = state.globalCache;

    statsEl.innerHTML = `
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Prontos (após etapas 1-3)</span>
        <strong class="lib-ai-stat-val">${formatNumber(c.ready)}</strong>
        <span class="lib-ai-stat-sub">
          Digital ${formatNumber(c.digital)} • OCR Local ${formatNumber(c.ocrCached)}
        </span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Etapas 1 / 2 / 3</span>
        <strong class="lib-ai-stat-val">${formatNumber(c.stage1RotatedSpread)} / ${formatNumber(c.stage2DoublePages)} / ${formatNumber(c.stage3NativeOcr)}</strong>
        <span class="lib-ai-stat-sub">
          Só separar (texto já bom): ${formatNumber(c.separatorOnlyQueue)} • Dúvida sem cortar: ${formatNumber(c.uncertainSpread)} • Correção local 1-3: ${formatNumber(c.needsAi)}${c.partialCorrection ? ` • Correção parcial: ${formatNumber(c.partialCorrection)}` : ''}${c.manualEligible ? ` • Elegível ao manual: ${formatNumber(c.manualEligible)}` : ''} • A verificar: ${formatNumber(c.pendingAuditTotal)}
        </span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Cache Local (sem internet)</span>
        <strong class="lib-ai-stat-val">${formatBytes(gc.sizeBytes)}</strong>
        <span class="lib-ai-stat-sub">
          ${formatNumber(gc.cachedPages)} pág. em ${formatNumber(gc.cachedBooks)} PDF(s)
        </span>
      </div>
    `;
  }

  function renderControls() {
    if (!controlsEl) return;
    const geomOk = isPdfGeometryAvailable();
    const j = state.job || getPdfOcrAuditJobState();
    const isRunning = Boolean(j.running);
    const isPaused = Boolean(j.paused);
    const pct = j.target > 0 ? Math.min(100, Math.round((j.done / j.target) * 100)) : 0;
    const c = state.counts;
    const alreadyCheckedCount = Math.max(0, c.totalPdfs - c.pendingAuditTotal);

    controlsEl.innerHTML = `
      ${!geomOk ? `
        <div class="lib-ai-alert">
          As etapas 1 a 3 de detecção e separação exigem o APK Android instalado.
        </div>
      ` : ''}

      <div style="font-size:12.3px;color:var(--text-muted);line-height:1.45;">
        <strong>Três tarefas preliminares, nesta ordem:</strong><br/>
        <strong>1. Texto na vertical:</strong> somente folha dupla girada na vertical (duas páginas numa folha só). Primeiro girar para a orientação de leitura. Página simples com texto vertical não entra aqui e nunca é cortada.<br/>
        <strong>2. Páginas duplas:</strong> separar esquerda/direita somente folha confirmada pelo conteúdo e pela calha central. Na dúvida, a folha fica inteira.<br/>
        <strong>3. Verificar OCR nativo:</strong> por último, conferir o texto/OCR já presente; o que faltar é corrigido com OCR local, no próprio aparelho.<br/>
        <strong>Tudo local por padrão, sem IA e sem internet:</strong> a formatação original é preservada (recorte vetorial nas etapas 1-2; imagem original com camada de texto na etapa 3). Em livros grandes pode demorar — acompanhe o progresso e use Pausar/Parar quando precisar.<br/>
        <strong>Exceção opcional:</strong> em livro corrigido ou pendente de OCR, o botão <strong>OCR por IA (gratuito, opcional)</strong> pode analisar páginas sem texto ou com confusões (i/1, n/m) no Gemini Free, somente créditos gratuitos e somente depois do seu consentimento na tela; a IA devolve texto e posições e o aplicativo aplica a camada invisível localmente, sem mudar o layout. Sem confirmar, nada sai do aparelho.<br/>
        Depois de corrigir, use <strong>Revisar corrigidos</strong>: o revisor confere página por página somente os livros já corrigidos, repara automaticamente o que der (sem piorar o que estava aceitável) e manda só o não resolvido para a edição manual, para você não precisar revisar na mão.<br/>
        Se a correção automática não ficar boa, o botão <strong>Editar manualmente</strong> aparece no livro (somente depois da tentativa do aplicativo) para você marcar folha, calha ou regiões de texto com o dedo/caneta.<br/>
        Um livro só é <strong>pronto</strong> depois das três verificações e da validação do PDF gerado. Ele pode aparecer em mais de uma etapa, mas o tratamento segue 1 → 2 → 3.<br/>
        <strong>Correção parcial não é livro pronto:</strong> se restar folha dupla sem separar, folha em dúvida ou saída sem camada de texto, o resultado é relatado como parcial com as contagens (folhas separadas, restantes com motivo e páginas com texto), o original continua visível e o livro não entra em Já Prontos. Livro escaneado sem texto precisa da etapa 3: separar duplas sozinho gera parcial sem OCR — use <strong>Corrigir localmente (1-3)</strong>.
      </div>

      <div class="lib-toolbar-row" style="gap:8px;margin-top:4px;align-items:center;">
        <span style="font-size:12.3px;color:var(--text-muted);">
          <strong>Pasta de destino dos PDFs separados/corrigidos</strong>:<br/>
          <span style="word-break:break-all;">${escapeHtml(state.outputDir || DEFAULT_PDF_OUTPUT_DIR_LABEL)}</span>
        </span>
        <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-choose-output-dir" ${(!geomOk || isRunning) ? 'disabled' : ''} title="Escolher em qual pasta do tablet os novos PDFs separados/corrigidos serão salvos">
          Escolher pasta
        </button>
        ${state.outputDir ? `
          <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-reset-output-dir" ${isRunning ? 'disabled' : ''} title="Voltar a salvar na pasta padrão Documents/EstudoBiblico/PDFs_Separados">
            Voltar ao padrão
          </button>
        ` : ''}
      </div>

      <div class="lib-toolbar-row" style="justify-content:space-between;margin-top:4px;">
        <div class="lib-toolbar-row" style="gap:6px;">
          ${isRunning ? `
            ${typeof onMinimize === 'function' ? `
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-minimize">Continuar em 2º plano</button>
            ` : ''}
            ${isPaused ? `
              <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-ocr-resume">Retomar</button>
            ` : `
              <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-pause">Pausar</button>
            `}
            <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-ocr-stop">Parar</button>
          ` : `
            <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-ocr-scan-new" ${(!geomOk || c.totalPdfs <= 0) ? 'disabled' : ''}>
              ${c.pendingAuditTotal > 0 ? `Verificar etapas 1-3 (${formatNumber(c.pendingAuditTotal)})` : `Reverificar Todos (${formatNumber(c.totalPdfs)})`}
            </button>
            ${c.pendingAuditTotal > 0 && alreadyCheckedCount > 0 ? `
              <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-recheck-all" ${!geomOk ? 'disabled' : ''} title="Reanalisa todos os PDFs deste filtro nas etapas 1, 2 e 3, nesta ordem">
                Reverificar Todos (${formatNumber(c.totalPdfs)})
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-separator-batch" ${(!geomOk || c.separatorOnlyQueue <= 0) ? 'disabled' : ''} title="Etapas 1 e 2 somente para livro cujo texto já está bom: girar folha dupla girada primeiro e separar somente folhas confirmadas. Livro sem OCR vai para a correção local 1-3, porque separar sozinho geraria PDF sem texto (parcial).">
              Separar duplas (${c.separatorOnlyQueue > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.separatorOnlyQueue)}` : `até ${Math.min(state.ocrBatchLimit, c.separatorOnlyQueue)}`) : '0'})
            </button>
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-muted);" title="Para livro hebraico, a primeira página da folha é a da direita">
              <input type="checkbox" id="lib-ocr-rtl" ${state.rightToLeft ? 'checked' : ''} />
              Hebraico (direita → esquerda)
            </label>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-local-batch" ${c.needsAi <= 0 ? 'disabled' : ''} title="Correção local completa 1→2→3: gira/separa folhas duplas confirmadas e faz OCR local da etapa 3 no próprio aparelho, preservando a imagem original. Resultado com folha restante ou sem camada de texto é relatado como parcial, nunca pronto. Pode demorar em livros grandes.">
              Correção local 1-3 (${c.needsAi > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.needsAi)}` : `até ${Math.min(state.ocrBatchLimit, c.needsAi)}`) : '0'})
            </button>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-review-batch" ${(!geomOk || c.correctedBooks <= 0) ? 'disabled' : ''} title="Revisor dos corrigidos: confere página por página somente os livros que já passaram pela correção (virar duplas, duplas e OCR) nesta classificação Pessoal, sem a busca de texto — mesma contagem da aba Corrigidos p/ revisar. Repara automaticamente o que der a partir do original e manda só o não resolvido para a edição manual. Nunca roda na biblioteca inteira nem altera o original.">
              Revisar corrigidos (${c.correctedBooks > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.correctedBooks)}` : `até ${Math.min(state.ocrBatchLimit, c.correctedBooks)}`) : '0'})
            </button>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-ai-batch" title="Opcional, somente com seu consentimento e créditos gratuitos: envia imagens de páginas candidatas de até ${AI_OCR_MAX_BOOKS_PER_BATCH} livro(s) corrigido(s)/pendente(s) de OCR ao Gemini Free para análise e aplica a camada invisível localmente, sem mudar o layout. Sem confirmar, nada sai do aparelho.">
              OCR por IA (gratuito, opcional) — lote até ${AI_OCR_MAX_BOOKS_PER_BATCH}
            </button>
            <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-ocr-reset-corrections" ${!geomOk ? 'disabled' : ''} title="Apaga somente os PDFs gerados pelo app nas pastas de destino e limpa o estado de auditoria. Os originais nunca são apagados.">
              Resetar correções
            </button>
            <select class="lib-ai-select" id="lib-ocr-limit-sel" style="width:136px;min-height:30px;font-size:12px;" aria-label="Limite do lote de correção local">
              ${[3, 5, 10, 20, 40].map((n) => `<option value="${n}"${state.ocrBatchLimit === n ? ' selected' : ''}>Lote: ${n}</option>`).join('')}
              <option value="0"${state.ocrBatchLimit === 0 ? ' selected' : ''}>Contínuo (todos)</option>
            </select>
          `}
        </div>

        ${!isRunning && geomOk && state.globalCache.cachedPages > 0 ? `
          <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-clear-cache" title="Apaga apenas o cache local de texto/OCR (nunca altera seus PDFs)">
            Limpar cache OCR
          </button>
        ` : ''}
      </div>

      ${(isRunning || j.statusMsg) ? `
        <div class="lib-ai-progress-box">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;font-size:12.4px;">
            <strong class="lib-ocr-status-msg">${escapeHtml(cleanMsg(j.statusMsg, 'A operação falhou. Tente de novo; se repetir, use Editar manualmente no livro.'))}</strong>
            ${j.target > 0 ? `<span style="flex-shrink:0;">${formatNumber(j.done)}/${formatNumber(j.target)} (${pct}%)</span>` : ''}
          </div>
          ${j.target > 0 ? `
            <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
              <div class="lib-shelf-progress-fill" style="width:${pct}%;"></div>
            </div>
          ` : ''}
          ${j.currentTitle ? `<div style="font-size:12px;color:var(--text-muted);margin-top:5px;overflow-wrap:anywhere;">Atual: ${escapeHtml(j.currentTitle)}${j.currentBookPages > 0 ? ` • pág. ${formatNumber(j.currentPage)}/${formatNumber(j.currentBookPages)}` : ''}</div>` : ''}
          ${j.recentLogs && j.recentLogs.length ? `
            <div class="lib-ai-log-strip">
              ${j.recentLogs.slice(0, 4).map((lg) => {
                const logKey = `${lg.title || ''}|${lg.detail || ''}`;
                const full = lg.fullDetail && lg.fullDetail !== lg.detail
                  ? cleanMsg(lg.fullDetail, '') : '';
                return `<div class="lib-ai-log-line${lg.level === 'err' || lg.err ? ' is-err' : (lg.level === 'warn' ? ' is-warn' : '')}">${escapeHtml(logLineText(lg))}${full ? `<details class="lib-ai-log-details" data-log-key="${escapeHtml(logKey)}"${openLogDetails.has(logKey) ? ' open' : ''}><summary>Detalhes agrupados</summary><div>${escapeHtml(full)}</div></details>` : ''}</div>`;
              }).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
      ${state.resetReport ? `
        <div class="lib-ai-progress-box" style="font-size:12.4px;line-height:1.5;">
          <strong>Relatório do reset de correções</strong><br/>
          Apagados (gerados pelo app): ${formatNumber(state.resetReport.deletedCount)} • Registros removidos da Biblioteca: ${formatNumber(state.resetReport.removedRecords)}<br/>
          Preservados por dúvida (não apagados): ${formatNumber(state.resetReport.preservedCount)}<br/>
          Erros: ${formatNumber(state.resetReport.errorsCount)}<br/>
          <span style="color:var(--text-muted);">Originais intactos no tablet. Estado de auditoria limpo: use "Verificar etapas 1-3" para avaliar do zero.</span>
          ${state.resetReport.preserved.slice(0, 10).map((f) => `<div style="word-break:break-all;">Preservado: ${escapeHtml(f.path || f.fileName || '')}</div>`).join('')}
          ${state.resetReport.errors.slice(0, 10).map((e) => `<div style="word-break:break-all;">Erro: ${escapeHtml(e.path || '')} — ${escapeHtml(cleanMsg(e.message, 'Não foi possível apagar este arquivo gerado. Ele foi preservado; tente de novo.'))}</div>`).join('')}
        </div>
      ` : ''}
    `;

    controlsEl.querySelectorAll('.lib-ai-log-details').forEach((det) => {
      det.addEventListener('toggle', () => {
        const key = det.getAttribute('data-log-key') || '';
        if (det.open) openLogDetails.add(key);
        else openLogDetails.delete(key);
      });
    });

    controlsEl.querySelector('#lib-ocr-limit-sel')?.addEventListener('change', (ev) => {
      const raw = Number(ev.target.value);
      state.ocrBatchLimit = raw === 0 ? 0 : Math.max(1, Math.min(200, raw || 10));
      renderControls();
    });

    controlsEl.querySelector('#lib-ocr-scan-new')?.addEventListener('click', () => {
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: state.counts.pendingAuditTotal === 0
      }).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar a verificação das etapas 1-3. Tente de novo.'));
    });

    controlsEl.querySelector('#lib-ocr-recheck-all')?.addEventListener('click', () => {
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: true
      }).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar a reverificação das etapas 1-3. Tente de novo.'));
    });

    controlsEl.querySelector('#lib-ocr-choose-output-dir')?.addEventListener('click', async () => {
      try {
        const chosen = await pickLibraryFolder({
          title: 'Pasta de destino dos PDFs corrigidos',
          initialPath: getEffectivePdfOutputDir(),
          confirmLabel: 'Usar esta pasta'
        });
        if (!chosen) return;
        state.outputDir = setPdfOutputDirPreference(chosen);
        onToast(state.outputDir
          ? `Pasta de destino salva: ${state.outputDir}`
          : `Pasta de destino: ${DEFAULT_PDF_OUTPUT_DIR_LABEL}.`);
        renderControls();
      } catch (err) {
        toastError(onToast, err,
          'Não foi possível abrir o seletor de pasta. Tente de novo; a pasta de destino atual foi mantida.');
      }
    });

    controlsEl.querySelector('#lib-ocr-reset-output-dir')?.addEventListener('click', () => {
      state.outputDir = resetPdfOutputDirPreference();
      onToast(`Pasta de destino restaurada para o padrão: ${DEFAULT_PDF_OUTPUT_DIR}.`);
      renderControls();
    });

    controlsEl.querySelector('#lib-ocr-rtl')?.addEventListener('change', (ev) => {
      state.rightToLeft = Boolean(ev.target.checked);
    });

    controlsEl.querySelector('#lib-ocr-separator-batch')?.addEventListener('click', () => {
      startSpreadSeparatorBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit,
        rightToLeft: state.rightToLeft
      }).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar o separador de páginas duplas. Nenhuma folha foi cortada; tente de novo.'));
    });

    controlsEl.querySelector('#lib-ocr-local-batch')?.addEventListener('click', () => {
      const startLocalBatch = resolveLocalOcrBatchFn();
      if (typeof startLocalBatch !== 'function') {
        onToast(LOCAL_OCR_UNAVAILABLE_MSG);
        return;
      }
      // Mesmo mecanismo de lote existente: progresso, Pausar/Retomar/Parar.
      Promise.resolve(startLocalBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit
      })).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar a correção local. Tente de novo; se repetir, use Editar manualmente no livro.'));
    });

    controlsEl.querySelector('#lib-ocr-review-batch')?.addEventListener('click', () => {
      const startReviewBatch = pdfAuditEngine.startReviewCorrectedBatch;
      if (typeof startReviewBatch !== 'function') {
        onToast('O revisor dos corrigidos ainda não está disponível nesta versão do aplicativo.');
        return;
      }
      Promise.resolve(startReviewBatch({
        personalFilter: state.personalFilter,
        // Mesma contagem da aba/botão: sem a busca de texto.
        searchQuery: '',
        limit: state.ocrBatchLimit,
        rightToLeft: state.rightToLeft
      })).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar o revisor dos corrigidos. Os arquivos anteriores foram mantidos; tente de novo.'));
    });

    controlsEl.querySelector('#lib-ocr-ai-batch')?.addEventListener('click', () => {
      const startAiBatch = pdfAuditEngine.startAiOcrBatch;
      if (typeof startAiBatch !== 'function') {
        onToast('O OCR por IA opcional ainda não está disponível nesta versão do aplicativo. Nada foi enviado.');
        return;
      }
      // Consentimento explícito antes de qualquer envio; cancelar ou
      // não ter chave gratuita significa zero envio.
      if (!confirmAiOcrConsent({
        onToast,
        scopeLabel: `lote limitado (até ${AI_OCR_MAX_BOOKS_PER_BATCH} livro(s) corrigido(s)/pendente(s) de OCR neste filtro)`
      })) return;
      Promise.resolve(startAiBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: AI_OCR_MAX_BOOKS_PER_BATCH,
        consent: true
      })).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar o OCR por IA. Os arquivos anteriores foram mantidos; tente de novo ou use a correção local.'));
    });

    controlsEl.querySelector('#lib-ocr-reset-corrections')?.addEventListener('click', async () => {
      try {
        const plan = await planResetCorrectedPdfs();
        const toDelete = Array.isArray(plan && plan.toDelete) ? plan.toDelete : [];
        const preserved = Array.isArray(plan && plan.preserved) ? plan.preserved : [];
        const toDeleteCount = Number(plan && plan.toDeleteCount) || toDelete.length;
        const preservedCount = Number(plan && plan.preservedCount) || preserved.length;
        const msg = [
          `Resetar correções: serão apagados ${formatNumber(toDeleteCount)} PDF(s) gerado(s) pelo app nas pastas de destino.`,
          preservedCount ? `${formatNumber(preservedCount)} arquivo(s) serão preservados por dúvida (não apagados).` : '',
          'Os PDFs originais NÃO serão apagados nem alterados, e o estado de auditoria será limpo para avaliar tudo do zero.',
          'Continuar?'
        ].filter(Boolean).join('\n\n');
        if (!window.confirm(msg)) return;
        const res = await resetCorrectedPdfs();
        const deleted = Array.isArray(res && res.deleted) ? res.deleted : [];
        const kept = Array.isArray(res && res.preserved) ? res.preserved : [];
        const errors = Array.isArray(res && res.errors) ? res.errors : [];
        state.resetReport = {
          deleted, preserved: kept, errors,
          deletedCount: Number(res && res.deletedCount) || deleted.length,
          preservedCount: Number(res && res.preservedCount) || kept.length,
          errorsCount: Number(res && res.errorsCount) || errors.length,
          removedRecords: Number(res && res.removedRecords) || 0
        };
        invalidateCorrectedBooksCountCache();
        onToast(`Reset concluído: ${formatNumber(state.resetReport.deletedCount)} PDF(s) gerado(s) apagado(s), ${formatNumber(state.resetReport.preservedCount)} preservado(s), ${formatNumber(state.resetReport.errorsCount)} erro(s). Originais intactos.`);
        onCatalogMutated();
        await refreshData({ preservePlace: true });
      } catch (err) {
        toastError(onToast, err,
          'Falha ao resetar as correções. Os originais não foram alterados; tente de novo.');
      }
    });

    controlsEl.querySelector('#lib-ocr-minimize')?.addEventListener('click', () => {
      if (typeof onMinimize === 'function') onMinimize();
    });
    controlsEl.querySelector('#lib-ocr-pause')?.addEventListener('click', () => {
      pausePdfOcrAuditJob();
      onToast('Processo pausado.');
    });
    controlsEl.querySelector('#lib-ocr-resume')?.addEventListener('click', () => {
      resumePdfOcrAuditJob();
      onToast('Processo retomado.');
    });
    controlsEl.querySelector('#lib-ocr-stop')?.addEventListener('click', () => {
      stopPdfOcrAuditJob();
      refreshData({ preservePlace: true });
    });

    controlsEl.querySelector('#lib-ocr-clear-cache')?.addEventListener('click', async () => {
      if (!window.confirm('Limpar o cache local de texto/OCR e auditoria? Seus arquivos PDF e a Biblioteca não serão alterados.')) return;
      try {
        await clearPdfTextCache('');
        onToast('Cache local de OCR limpo.');
      } catch (err) {
        toastError(onToast, err,
          'Não foi possível limpar o cache local de OCR. Seus PDFs não foram alterados; tente de novo.');
      }
      await refreshData({ preservePlace: true });
    });
  }

  function renderTabs() {
    if (!tabsEl) return;
    const c = state.counts;
    const tabs = [
      { id: 'stage1_rotated_spread', label: `1. Folha dupla girada (${formatNumber(c.stage1RotatedSpread)})` },
      { id: 'stage2_double_pages', label: `2. Páginas duplas (${formatNumber(c.stage2DoublePages)}${c.uncertainSpread ? ` + ${formatNumber(c.uncertainSpread)} dúvida` : ''})` },
      { id: 'stage3_native_ocr', label: `3. OCR nativo / local (${formatNumber(c.stage3NativeOcr)}${c.uncertainSpread ? ` + ${formatNumber(c.uncertainSpread)} dúvida` : ''})` },
      { id: 'corrected', label: `Corrigidos p/ revisar (${formatNumber(c.correctedBooks || 0)})` },
      { id: 'ready', label: `Já Prontos (${formatNumber(c.ready)})` },
      { id: 'unchecked', label: `A Verificar (${formatNumber(c.pendingAuditTotal)})` },
      { id: 'all', label: `Todos PDFs (${formatNumber(c.totalPdfs)})` }
    ];

    tabsEl.innerHTML = tabs.map((t) => `
      <button type="button" class="lib-chip${state.subTab === t.id ? ' is-active' : ''}" data-ocr-tab="${t.id}">
        ${t.label}
      </button>
    `).join('');

    renderReadyFilters();
    tabsEl.querySelectorAll('[data-ocr-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ocr-tab') || 'stage1_rotated_spread';
        if (next === state.subTab) return;
        state.subTab = next;
        state.visibleLimit = RENDER_PAGE_SIZE;
        renderTabs();
        renderList({ preserveScrollTop: 0 });
      });
    });
  }

  function renderReadyFilters() {
    if (!readyFiltersEl) return;
    const show = state.subTab === 'ready';
    readyFiltersEl.hidden = !show;
    if (!show) {
      readyFiltersEl.innerHTML = '';
      return;
    }
    const readyItems = state.items.filter((it) => it.ready);
    const chips = [
      { id: 'digital', label: 'Digital', count: readyItems.filter((it) => it.ocrStatus === 'digital').length },
      { id: 'ocr_cached', label: 'OCR off-line concluído', count: readyItems.filter((it) => it.ocrStatus === 'ocr_cached').length },
      { id: 'single_vertical', label: 'Página simples vertical (sem virar)', count: readyItems.filter((it) => it.singleVerticalPagesCount > 0).length }
    ];
    readyFiltersEl.innerHTML = [
      `<span style="font-size:12px;color:var(--text-muted);align-self:center;">Filtrar prontos:</span>`,
      ...chips.map((chip) => `
        <button type="button" class="lib-chip${state.readyFilters.has(chip.id) ? ' is-active' : ''}" data-ready-filter="${chip.id}" aria-pressed="${state.readyFilters.has(chip.id)}">
          ${chip.label} (${formatNumber(chip.count)})
        </button>
      `),
      state.readyFilters.size ? '<button type="button" class="lib-chip" data-ready-filter-clear>Limpar filtros</button>' : ''
    ].join('');

    readyFiltersEl.querySelectorAll('[data-ready-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-ready-filter');
        if (state.readyFilters.has(id)) state.readyFilters.delete(id);
        else state.readyFilters.add(id);
        state.visibleLimit = RENDER_PAGE_SIZE;
        renderReadyFilters();
        renderList({ preserveScrollTop: 0 });
      });
    });
    readyFiltersEl.querySelector('[data-ready-filter-clear]')?.addEventListener('click', () => {
      state.readyFilters.clear();
      state.visibleLimit = RENDER_PAGE_SIZE;
      renderReadyFilters();
      renderList({ preserveScrollTop: 0 });
    });
  }

  function renderList({ preserveScrollTop = null } = {}) {
    if (!listEl) return;
    if (state.loading) {
      listEl.innerHTML = '<div class="lib-empty-card"><p>Carregando auditoria dos PDFs...</p></div>';
      return;
    }

    const filtered = getFilteredItems();
    if (!filtered.length) {
      let hint = 'Nenhum PDF encontrado nesta aba com os filtros atuais.';
      if (state.subTab === 'stage1_rotated_spread') {
        hint = 'Nenhuma folha dupla girada na vertical neste filtro. Página simples com texto vertical não entra nesta etapa.';
      } else if (state.subTab === 'stage2_double_pages') {
        hint = 'Nenhuma folha dupla confirmada ou duvidosa pendente neste filtro.';
      } else if (state.subTab === 'stage3_native_ocr') {
        hint = state.counts.pendingAuditTotal > 0
          ? 'Toque em "Verificar etapas 1-3" acima. A verificação do OCR nativo é a última etapa.'
          : 'Nenhum PDF aguardando OCR local ou revisão manual de folha duvidosa.';
      } else if (state.subTab === 'corrected') {
        hint = state.searchQuery
          ? `Nenhum corrigido combina com a busca "${state.searchQuery}". A aba conta ${formatNumber(state.counts.correctedBooks || 0)} corrigido(s) nesta classificação Pessoal, sem a busca de texto; limpe a busca para vê-los.`
          : 'Nenhum livro corrigido nesta classificação Pessoal. O revisor só confere livros que já passaram pela correção (virar duplas, duplas e OCR).';
      } else if (state.subTab === 'ready' && state.readyFilters.size) {
        hint = 'Nenhum livro já pronto combina com todos os subfiltros marcados. Desmarque algum filtro acima para ampliar.';
      }
      listEl.innerHTML = `<div class="lib-empty-card"><p>${escapeHtml(hint)}</p></div>`;
      return;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const remaining = Math.max(0, filtered.length - visibleItems.length);
    const jobBusy = Boolean(state.job && state.job.running);

    const rowsHtml = visibleItems.map((item, idx) => {
      const isRowBusy = state.singleBusyPath === item.path;
      const busyKind = isRowBusy ? state.singleBusyKind : '';
      const metaBits = [
        item.auditPageCount > 0 ? `${item.auditPageCount} págs.` : '',
        item.author ? item.author : '',
        item.categoryPath ? `Pessoal: ${item.categoryPath}` : ''
      ].filter(Boolean);

      // Nota do cartão sem repetir barra/log: se a nota guardada é a
      // mesma frase do status atual, ela não aparece de novo aqui.
      const statusText = String((state.job && state.job.statusMsg) || '');
      const correctionNote = correctionNotesByPath.get(
        normalizePdfPathKey(item.path)) || '';
      const rawNote = correctionNote || item.auditNote || '';
      const noteText = rawNote && statusText &&
          rawNote.trim() === statusText.trim() ? '' : rawNote;
      // A nota já traz os motivos agrupados curtos; o resumo por folha
      // só aparece se não houver nota (nunca os dois no cartão).
      const sheetNote = !noteText && item.sheetReportSummary &&
          !statusText.includes(item.sheetReportSummary)
        ? item.sheetReportSummary : '';
      const shownNote = noteText.length > 520
        ? `${noteText.slice(0, 517).trimEnd()}… (detalhes agrupados no log acima)`
        : noteText;
      return `
        <div class="lib-ai-row lib-ocr-row">
          <div class="lib-ai-row-main">
            <div class="lib-ai-row-title">${escapeHtml(item.title || item.fileName)}</div>
            <div class="lib-ai-row-badges">${renderOcrStatusBadge(item)}</div>
            ${metaBits.length ? `<div class="lib-ai-row-meta">${escapeHtml(metaBits.join(' • '))}</div>` : ''}
            ${shownNote ? `<div class="lib-ai-row-note">${escapeHtml(cleanMsg(shownNote, 'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.'))}</div>` : ''}
            ${sheetNote ? `<div class="lib-ai-row-note">${escapeHtml(cleanMsg(sheetNote, ''))}</div>` : ''}
          </div>

          <div class="lib-ai-row-actions">
            ${(item.localQueue && item.needsLocalText) ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-ocr-local="${idx}" ${(jobBusy || isRowBusy) ? 'disabled' : ''} title="Correção local completa 1→2→3: gira/separa duplas confirmadas e faz o OCR da etapa 3. Sem isso, o PDF sairia sem camada de texto (parcial).">
                <span>Corrigir localmente (1-3)</span>
              </button>
            ` : ''}
            ${(item.separatorQueue && !item.needsLocalText) ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-ocr-separate="${idx}" ${(jobBusy || isRowBusy) ? 'disabled' : ''} title="Etapas 1 e 2: girar folha dupla girada primeiro e separar somente folhas confirmadas; dúvida fica inteira">
                <span>Separar duplas</span>
              </button>
            ` : ''}
            ${(item.localQueue && !item.needsLocalText && !item.separatorQueue) ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-ocr-local="${idx}" ${(jobBusy || isRowBusy) ? 'disabled' : ''} title="Correção local no próprio aparelho, preservando a imagem original. Pode demorar em livros grandes.">
                <span>Corrigir localmente</span>
              </button>
            ` : ''}
            ${(item.needsLocalText && item.separatorQueue) ? `
              <span style="font-size:11.5px;color:var(--text-muted);">Sem texto: a correção inclui o OCR da etapa 3</span>
            ` : ''}
            ${item.isCorrectedBook ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-review="${idx}" ${(jobBusy || isRowBusy) ? 'disabled' : ''} title="Revisor: conferir este livro corrigido página por página (dupla restante, texto cortado, faixa de scanner, página-fatia, geometria e camada de texto), reparar automaticamente o que der e mandar só o não resolvido para a edição manual">
                <span>Revisar corrigido</span>
              </button>
            ` : ''}
            ${isAiOcrEligibleBook(item) ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-ai="${idx}" ${(jobBusy || isRowBusy) ? 'disabled' : ''} title="Opcional, somente com seu consentimento e créditos gratuitos: a IA analisa páginas sem texto ou com confusões e o aplicativo aplica a camada invisível localmente, sem mudar o layout. Sem confirmar, nada sai do aparelho.">
                <span>OCR por IA (gratuito, opcional)</span>
              </button>
            ` : ''}
            ${canEditManually(item) ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-manual="${idx}" ${(jobBusy || isRowBusy) ? 'disabled' : ''} title="Recurso manual, para depois da tentativa automática: marcar folha, calha ou regiões de texto com o dedo/caneta e corrigir localmente, sem IA">
                <span>Editar manualmente</span>
              </button>
            ` : ''}

            <button type="button" class="lib-btn lib-btn--sm" data-ocr-recheck="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Reverificar as etapas 1, 2 e 3, nesta ordem">
              ${busyKind === 'recheck' ? 'Checando...' : 'Checar'}
            </button>

            ${typeof onOpenBook === 'function' ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-open="${idx}">Abrir</button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    const loadMoreHtml = remaining > 0
      ? buildAutoLoadSentinelHtml({
          id: 'lib-ocr-load-more',
          text: `Carregando mais PDFs (${formatNumber(remaining)} de ${formatNumber(filtered.length)} restantes)...`
        })
      : '';

    const correctedScopeHtml = state.subTab === 'corrected' && state.searchQuery
      ? `<div class="lib-empty-card" style="padding:8px 11px;"><p>A aba conta ${formatNumber(state.counts.correctedBooks || 0)} corrigido(s) nesta classificação Pessoal, sem a busca de texto; abaixo, só os que combinam com "${escapeHtml(state.searchQuery)}" (${formatNumber(filtered.length)}). O botão Revisar corrigidos usa a mesma contagem da aba.</p></div>`
      : '';
    listEl.innerHTML = `${correctedScopeHtml}${rowsHtml}${loadMoreHtml}`;
    if (typeof preserveScrollTop === 'number') {
      listEl.scrollTop = preserveScrollTop;
    }
    if (remaining > 0) {
      bindAutoLoadSentinel(listEl, '#lib-ocr-load-more', () => {
        if (destroyed || state.loading) return;
        const prevTop = listEl.scrollTop;
        state.visibleLimit += RENDER_PAGE_SIZE;
        renderList({ preserveScrollTop: prevTop });
      }, { root: listEl });
    }
  }

  async function refreshData({ preservePlace = false, scrollTop = null } = {}) {
    if (destroyed) return;
    const keptScrollTop = preservePlace
      ? (typeof scrollTop === 'number' ? scrollTop : (listEl ? listEl.scrollTop : 0))
      : 0;
    state.loading = true;
    if (!preservePlace) state.visibleLimit = RENDER_PAGE_SIZE;
    // Recarga preservando o lugar não apaga a lista: aba, busca, filtros
    // e rolagem ficam como estão até os dados novos chegarem (o anterior
    // excluído some porque a lista nova não o traz, não por esconder).
    if (!preservePlace || !state.items.length) renderList();

    try {
      const [loaded, gc] = await Promise.all([
        loadPdfBooksWithAudit({
          personalFilter: state.personalFilter,
          searchQuery: state.searchQuery
        }),
        getPdfGlobalCacheSummary().catch(() => ({ cachedPages: 0, cachedBooks: 0, sizeBytes: 0 }))
      ]);
      if (destroyed) return;
      state.items = loaded.items;
      state.counts = loaded.counts;
      state.globalCache = gc || { cachedPages: 0, cachedBooks: 0, sizeBytes: 0 };
      rebuildItemsIndex();

      // Seleciona automaticamente uma aba com itens se a aba inicial estiver vazia
      // (nunca ao voltar da edição manual: aba/filtros/rolagem são preservados)
      if (!preservePlace && state.subTab === 'stage1_rotated_spread' && state.counts.stage1RotatedSpread === 0) {
        if (state.counts.stage2DoublePages > 0 || state.counts.uncertainSpread > 0) state.subTab = 'stage2_double_pages';
        else if (state.counts.stage3NativeOcr > 0) state.subTab = 'stage3_native_ocr';
        else if (state.counts.pendingAuditTotal > 0) state.subTab = 'unchecked';
        else if (state.counts.ready > 0) state.subTab = 'ready';
      }
    } catch (err) {
      if (!destroyed) toastError(onToast, err,
        'Erro ao carregar a auditoria de PDFs. Toque em verificar de novo; seus PDFs não foram alterados.');
    } finally {
      if (!destroyed) {
        state.loading = false;
        syncPersonalSelect();
        renderStats();
        renderControls();
        renderTabs();
        renderList({ preserveScrollTop: preservePlace ? keptScrollTop : 0 });
      }
    }
  }

  // Rolagem infinita suave dentro da lista de PDFs
  listEl?.addEventListener('scroll', () => {
    if (destroyed || state.loading || !listEl) return;
    const filtered = getFilteredItems();
    if (state.visibleLimit >= filtered.length) return;
    const distBottom = listEl.scrollHeight - (listEl.scrollTop + listEl.clientHeight);
    if (distBottom < 260) {
      const prevTop = listEl.scrollTop;
      state.visibleLimit += RENDER_PAGE_SIZE;
      renderList({ preserveScrollTop: prevTop });
    }
  }, { passive: true });

  // Eventos de filtro e ações da lista
  searchInpEl?.addEventListener('input', () => {
    state.searchQuery = searchInpEl.value || '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => refreshData(), 200);
  });

  personalSelEl?.addEventListener('change', () => {
    state.personalFilter = personalSelEl.value || '';
    refreshData();
  });

  listEl?.addEventListener('click', async (ev) => {
    const moreBtn = ev.target.closest('#lib-ocr-load-more');
    if (moreBtn) {
      const prevTop = listEl.scrollTop;
      state.visibleLimit += RENDER_PAGE_SIZE;
      renderList({ preserveScrollTop: prevTop });
      return;
    }

    const filtered = getFilteredItems();

    const separateBtn = ev.target.closest('[data-ocr-separate]');
    if (separateBtn) {
      const item = filtered[Number(separateBtn.getAttribute('data-ocr-separate'))];
      if (item) {
        startSpreadSeparatorForBook(item, { rightToLeft: state.rightToLeft })
          .catch((err) => toastError(onToast, err,
            'Não foi possível separar as páginas duplas deste livro. Nenhuma folha foi cortada; tente de novo ou use Editar manualmente.'));
      }
      return;
    }

    const localBtn = ev.target.closest('[data-ocr-local]');
    if (localBtn) {
      const item = filtered[Number(localBtn.getAttribute('data-ocr-local'))];
      if (item) {
        const startLocalBook = resolveLocalOcrBookFn();
        if (typeof startLocalBook !== 'function') {
          onToast(LOCAL_OCR_UNAVAILABLE_MSG);
        } else {
          // Mesmo mecanismo de lote existente: progresso, Pausar/Retomar/Parar.
          Promise.resolve(startLocalBook(item, {})).catch((err) => toastError(onToast, err,
            'Não foi possível iniciar a correção local deste livro. Tente de novo; se repetir, use Editar manualmente.'));
        }
      }
      return;
    }

    const reviewBtn = ev.target.closest('[data-ocr-review]');
    if (reviewBtn) {
      const item = filtered[Number(reviewBtn.getAttribute('data-ocr-review'))];
      if (item) {
        const startReviewBook = pdfAuditEngine.startReviewCorrectedForBook;
        if (typeof startReviewBook !== 'function') {
          onToast('O revisor dos corrigidos ainda não está disponível nesta versão do aplicativo.');
        } else {
          Promise.resolve(startReviewBook(item, { rightToLeft: state.rightToLeft }))
            .catch((err) => toastError(onToast, err,
              'Não foi possível revisar este livro corrigido. O arquivo anterior foi mantido; tente de novo.'));
        }
      }
      return;
    }

    const aiBtn = ev.target.closest('[data-ocr-ai]');
    if (aiBtn) {
      const item = filtered[Number(aiBtn.getAttribute('data-ocr-ai'))];
      if (!item) return;
      const startAiBook = pdfAuditEngine.startAiOcrForBook;
      if (typeof startAiBook !== 'function') {
        onToast('O OCR por IA opcional ainda não está disponível nesta versão do aplicativo. Nada foi enviado.');
        return;
      }
      // Consentimento explícito antes de qualquer envio; cancelar ou
      // não ter chave gratuita significa zero envio.
      if (!confirmAiOcrConsent({
        onToast,
        scopeLabel: `"${item.title || item.fileName || 'este livro'}"`
      })) return;
      Promise.resolve(startAiBook(item, { consent: true }))
        .catch((err) => toastError(onToast, err,
          'Não foi possível iniciar o OCR por IA deste livro. O arquivo anterior foi mantido; tente de novo ou use a correção local.'));
      return;
    }

    const manualBtn = ev.target.closest('[data-ocr-manual]');
    if (manualBtn) {
      const item = filtered[Number(manualBtn.getAttribute('data-ocr-manual'))];
      if (!item) return;
      // Editor abre ACIMA do Organizador; ao voltar, mesma aba, mesmos
      // filtros/subfiltros e mesma rolagem (estado não é tocado aqui).
      const keptScrollTop = listEl ? listEl.scrollTop : 0;
      try {
        const result = await openLibraryManualFixEditor({
          book: item,
          initialMode: manualInitialMode(item),
          rightToLeft: state.rightToLeft,
          onToast
        });
        if (result && result.applied && !destroyed) {
          invalidateCorrectedBooksCountCache();
          const notePath = result.outputPath || item.path;
          const note = result.noteMessage || result.shortMessage || '';
          if (notePath && note) {
            correctionNotesByPath.set(normalizePdfPathKey(notePath), note);
          }
          onCatalogMutated();
          await refreshData({ preservePlace: true, scrollTop: keptScrollTop });
        }
      } catch (err) {
        toastError(onToast, err,
          'Não foi possível abrir o editor manual. Tente de novo; o livro não foi alterado.');
      }
      return;
    }

    const recheckBtn = ev.target.closest('[data-ocr-recheck]');
    if (recheckBtn) {
      const item = filtered[Number(recheckBtn.getAttribute('data-ocr-recheck'))];
      if (!item || state.singleBusyPath) return;
      state.singleBusyPath = item.path;
      state.singleBusyKind = 'recheck';
      renderList({ preserveScrollTop: listEl.scrollTop });
      try {
        const res = await auditPdfOffline(item.path, { forceRefresh: true });
        const cls = classifyPdfAudit(item, res || null);
        const pendencies = [];
        if (cls.remainingSpreadSheets > 0) {
          pendencies.push(`${cls.remainingSpreadSheets} folha(s) dupla(s) sem separar` +
            (cls.uncertainSpreadPagesCount > 0
              ? ` (${cls.uncertainSpreadPagesCount} em dúvida, mantida(s) inteira(s))`
              : ''));
        } else if (cls.uncertainSpreadPagesCount > 0) {
          pendencies.push(`${cls.uncertainSpreadPagesCount} folha(s) em dúvida mantida(s) inteira(s)`);
        }
        if (cls.missingTextLayer) pendencies.push('sem camada de texto (etapa 3 pendente)');
        else if (cls.needsLocalText) pendencies.push('falta OCR/texto (etapa 3 pendente)');
        if (cls.partialCorrection) pendencies.push('correção parcial anterior');
        onToast(pendencies.length
          ? `PDF reverificado (etapas 1-3): ainda não está pronto — ${pendencies.join('; ')}.`
          : sanitizeUserMessage(res && res.note, {
            fallback: 'PDF verificado off-line (etapas 1-3).'
          }));
      } catch (err) {
        toastError(onToast, err,
          'Falha ao verificar este PDF nas etapas 1-3. Tente de novo; o livro não foi alterado.');
      } finally {
        state.singleBusyPath = '';
        state.singleBusyKind = '';
        if (!destroyed) {
          await refreshData({
            preservePlace: true,
            scrollTop: listEl ? listEl.scrollTop : 0
          });
        }
      }
      return;
    }

    const openBtn = ev.target.closest('[data-ocr-open]');
    if (openBtn) {
      const item = filtered[Number(openBtn.getAttribute('data-ocr-open'))];
      if (item && typeof onOpenBook === 'function') {
        onOpenBook(item);
      }
    }
  });

  unsubJob = subscribePdfOcrAuditJob((nextJob) => {
    if (destroyed) return;
    const prevRun = wasRunning;
    state.job = nextJob;
    wasRunning = Boolean(nextJob.running);

    if (nextJob.catalogMutatedSeq && nextJob.catalogMutatedSeq !== lastCatalogMutatedSeq) {
      lastCatalogMutatedSeq = nextJob.catalogMutatedSeq;
      onCatalogMutated();
    }

    if (nextJob.lastCorrectionSeq &&
        nextJob.lastCorrectionSeq !== lastCorrectionSeq) {
      lastCorrectionSeq = nextJob.lastCorrectionSeq;
      const corr = nextJob.lastCorrectionUpdate;
      if (corr && corr.note) {
        // Aviso no cartão da saída (e da origem, se ela continuar
        // visível por ser parcial ou por falha de exclusão).
        if (corr.outputPath) {
          correctionNotesByPath.set(
            normalizePdfPathKey(corr.outputPath), corr.note);
        }
        if (corr.sourcePath && corr.sourcePath !== corr.outputPath &&
            (corr.partial || corr.keptPreviousBetter ||
              (corr.previousDeletionFailures || []).length)) {
          correctionNotesByPath.set(
            normalizePdfPathKey(corr.sourcePath), corr.note);
        }
      }
    }

    if (nextJob.lastAuditUpdateSeq && nextJob.lastAuditUpdateSeq !== lastAuditUpdateSeq) {
      lastAuditUpdateSeq = nextJob.lastAuditUpdateSeq;
      const upd = nextJob.lastAuditUpdate;
      if (upd && upd.path) {
        const existing = itemsByKey.get(normalizePdfPathKey(upd.path));
        if (existing) {
          // Campo de contagem desconhecido (null) não apaga medição
          // anterior do cartão.
          const auditPatch = { ...upd };
          for (const key of ['remainingSpreadSheets',
            'remainingRotatedSheets', 'remainingLandscapePages',
            'pagesWithoutText', 'textLayerPages', 'pagesOcred']) {
            if (auditPatch[key] === null ||
                auditPatch[key] === undefined) {
              delete auditPatch[key];
            }
          }
          existing.audit = existing.audit
            ? { ...existing.audit, ...auditPatch }
            : { ...auditPatch };
          Object.assign(existing, classifyPdfAudit(existing, existing.audit));
          existing.failedPages = Number(upd.failedPages) || 0;
          if (upd.remainingLandscapePages !== null &&
              upd.remainingLandscapePages !== undefined) {
            existing.remainingLandscapePages = upd.remainingLandscapePages;
          }
          if (upd.pagesWithoutText !== null &&
              upd.pagesWithoutText !== undefined) {
            existing.pagesWithoutText = upd.pagesWithoutText;
          }
          existing.keptPreviousBetter = Boolean(upd.keptPreviousBetter);
          existing.sheetReportSummary = upd.sheetReportSummary || '';
          if (upd.pageCount > 0) existing.auditPageCount = upd.pageCount;
          if (typeof upd.reviewedApproved === 'boolean') {
            existing.reviewedApproved = upd.reviewedApproved;
          }
          if (typeof upd.isCorrectedBook === 'boolean') {
            existing.isCorrectedBook = upd.isCorrectedBook;
          }
          existing.attemptsUsed = Number(upd.attemptsUsed) || 0;
          existing.replacedPreviousCount =
            Number(upd.replacedPreviousCount) || 0;
          existing.previousDeletionFailures =
            Array.isArray(upd.previousDeletionFailures)
              ? upd.previousDeletionFailures : [];
          if (upd.note) {
            existing.auditNote = cleanMsg(upd.note,
              'A última tentativa neste livro falhou. Tente de novo; se repetir, use Editar manualmente.');
          }
          recomputeCountsFromItems();
          renderStats();
          renderTabs();
          // Correção/revisão atualiza o cartão na hora; varredura de
          // auditoria de milhares de livros não redesenha a lista a
          // cada livro (contagens/abas já refletem, lista recarrega no fim).
          if (!nextJob.running || nextJob.mode !== 'audit') {
            renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
          }
        }
      }
    }

    renderControls();

    if (prevRun && !nextJob.running) {
      // Fim de correção/revisão/lote: recarrega lista e auditoria sem
      // fechar o Organizador e sem perder aba, busca, filtros ou
      // rolagem. O anterior excluído some porque não volta do catálogo;
      // se a exclusão falhou, ele continua visível com o aviso.
      refreshData({
        preservePlace: true,
        scrollTop: listEl ? listEl.scrollTop : 0
      });
    } else if (prevRun !== Boolean(nextJob.running)) {
      renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
    }
  });

  refreshData();

  return {
    refresh: refreshData,
    destroy() {
      destroyed = true;
      if (typeof unsubJob === 'function') {
        unsubJob();
        unsubJob = null;
      }
      if (searchTimer) {
        window.clearTimeout(searchTimer);
        searchTimer = null;
      }
      containerEl.innerHTML = '';
    }
  };
}

// FIM library-ocr-audit-view.js
