/**
 * Interface da ferramenta "OCR & PDFs Off-line" dentro do Organizador.
 * Três tarefas preliminares, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois, com salvaguardas);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido localmente).
 * TUDO LOCAL, sem IA e sem exceção: pipeline em estágios ordenados
 * (orientação → divisão → deskew fino → caixa de conteúdo/margens →
 * limpeza só-para-OCR → OCR local), separação vetorial e camada de
 * texto invisível sobre a imagem original.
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
  getCachedPdfBooksWithAudit,
  invalidatePdfAuditListCache,
  startOfflinePdfAuditScan,
  startSpreadSeparatorForBook,
  startSpreadSeparatorBatch
} from '../formats/pdf/library-pdf-ocr-audit-engine.js';
// Namespace para detectar a correção local da etapa 3 sem quebrar a tela se
// ela ainda não existir nesta versão (erro visível em pt-BR, nunca IA).
import * as pdfAuditEngine from '../formats/pdf/library-pdf-ocr-audit-engine.js';
import {
  classifyPdfAudit,
  isCorrectedPdfBook
} from '../formats/pdf/library-pdf-layout-classification.js';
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
    // Exemplo A (Fabio, 19/12/2026): quantidade de cada correção ao
    // lado de cada "Corrigir", escolha salva; continuar de onde parou
    // sem refazer prontos nem reanalisar classificados.
    batchByStage: (() => {
      try {
        const saved = JSON.parse(localStorage.getItem(
          'estudo_biblico_organizador_lotes_v1') || '{}');
        return {
          stage1: Number(saved.stage1) || 10,
          stage2: Number(saved.stage2) || 10,
          stage3: Number(saved.stage3) || 10,
          review: Number(saved.review) || 10
        };
      } catch (err) {
        return { stage1: 10, stage2: 10, stage3: 10, review: 10 };
      }
    })(),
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
      reviewedApproved: 0,
      readyDigital: 0,
      readyOcrCached: 0,
      readySingleVertical: 0
    },
    globalCache: { cachedPages: 0, cachedBooks: 0, sizeBytes: 0 },
    loading: true,
    updating: false, // revalidando atrás da lista já visível
    partialLoaded: 0, // primeira carga grande: livros já classificados
    partialTotal: 0,
    loadError: '',
    singleBusyPath: '',
    singleBusyKind: '', // 'local' | 'recheck'
    resetReport: null,
    moreOpen: false, // Modelo E1: opções secundárias recolhidas
    howOpen: false,
    job: initJob
  };
  state.ocrBatchLimit = state.batchByStage.review;
  function saveBatchChoices() {
    try {
      localStorage.setItem('estudo_biblico_organizador_lotes_v1',
        JSON.stringify({ ...state.batchByStage, review: state.ocrBatchLimit }));
    } catch (err) { /* sem armazenamento: escolha vale nesta abertura */ }
  }
  function batchSelectHtml(stage) {
    const value = state.batchByStage[stage];
    return `<select class="lib-ai-select lib-ocr-batch-sel" data-batch-stage="${stage}"
      aria-label="Quantidade desta correção">
      ${[3, 5, 10, 20, 40, 100].map((n) => `<option value="${n}"${value === n ? ' selected' : ''}>${n} por vez</option>`).join('')}
      <option value="0"${value === 0 ? ' selected' : ''}>Todos</option>
    </select>`;
  }
  function corrigirLabel(stage, queue) {
    const batch = state.batchByStage[stage];
    const n = batch === 0 ? queue : Math.min(batch, queue);
    return `Corrigir ${formatNumber(n)}`;
  }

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
  // Filtro da aba memoizado: rolagem e renderização não varrem os
  // 23 mil itens a cada evento; só quando itens/aba/subfiltros mudam.
  let itemsVersion = 0;
  let filteredCache = { key: '', items: [] };
  let loadSeq = 0;
  let controlsTimer = null;
  let lastControlsRenderAt = 0;
  let lastControlsKey = '';
  let statsTabsTimer = null;
  let scrollRaf = 0;
  let renderedListKey = '';
  let renderedRowCount = 0;

  containerEl.innerHTML = `
    <div class="lib-ocr-e1-summary" id="lib-ocr-stats"></div>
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

  // Contadores por delta: atualização ao vivo de UM livro ajusta só a
  // contribuição dele. O caminho antigo reclassificava os 23 mil itens
  // a cada livro atualizado (varredura de 1.000 livros = 23 milhões de
  // classificações, travando a tela durante a correção/varredura).
  function addCountContribution(c, it, delta) {
    if (!it) return;
    if (it.ocrStatus === 'digital') c.digital += delta;
    else if (it.ocrStatus === 'ocr_cached') c.ocrCached += delta;
    else if (it.ocrStatus === 'needs_ocr') c.needsOcr += delta;
    else if (it.ocrStatus === 'unchecked') c.unchecked += delta;
    if (it.ready) {
      c.ready += delta;
      if (it.ocrStatus === 'digital') c.readyDigital += delta;
      else if (it.ocrStatus === 'ocr_cached') c.readyOcrCached += delta;
      if (it.singleVerticalPagesCount > 0) c.readySingleVertical += delta;
    }
    // Fila local inclui dupla + sem OCR (correção 1→2→3); separar
    // sozinho nesse caso geraria parcial sem texto.
    if (it.localQueue) {
      c.needsAi += delta;
      c.localQueue += delta;
      c.needsLocal += delta;
    }
    if (it.pendingLayoutCheck) {
      c.pendingLayoutCheck += delta;
      c.pendingRotationCheck += delta;
    }
    if (it.hasSpreadPages) c.hasSpread += delta;
    if (it.needsRotation) c.needsRotation += delta;
    if (it.needsLayoutFix) c.needsLayoutFix += delta;
    if (it.stage1RotatedSpread) c.stage1RotatedSpread += delta;
    if (it.stage2DoublePages) c.stage2DoublePages += delta;
    if (it.stage3NativeOcr) c.stage3NativeOcr += delta;
    if (it.separatorQueue) c.separatorQueue += delta;
    if (it.separatorOnlyQueue) c.separatorOnlyQueue += delta;
    if (it.partialCorrection) c.partialCorrection += delta;
    if (it.uncertainSpreadPagesCount > 0) c.uncertainSpread += delta;
    if (it.singleVerticalPagesCount > 0) c.singleVertical += delta;
    if (it.manualEligible) c.manualEligible += delta;
    if (it.algorithmAttempted) c.algorithmAttempted += delta;
    if (it.isCorrectedBook) {
      c.correctedBooksInFilter += delta;
      // Item visível está na classificação Pessoal atual: se ele vira
      // corrigido ao vivo, o total da aba/botão acompanha na hora.
      c.correctedBooks += delta;
    }
    if (it.reviewedApproved) c.reviewedApproved += delta;
    c.pendingAuditTotal = c.unchecked + c.pendingLayoutCheck;
  }

  function applyItemCountDelta(before, after) {
    addCountContribution(state.counts, before, -1);
    addCountContribution(state.counts, after, 1);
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
    const key = `${itemsVersion}|${state.subTab}|${[...state.readyFilters].sort().join(',')}`;
    if (filteredCache.key === key) return filteredCache.items;
    const items = state.items.filter((it) => {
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
    filteredCache = { key, items };
    return items;
  }

  function renderStats() {
    if (!statsEl) return;
    const c = state.counts;
    const gc = state.globalCache;

    statsEl.innerHTML = `
      <div class="lib-ocr-e1-summary-title">${formatNumber(c.ready)} prontos
        <span class="lib-ocr-a-state-rest">· ${formatNumber(c.pendingAuditTotal)} a analisar
        · ${formatNumber(c.totalPdfs)} PDFs no total</span></div>
      <div class="lib-ocr-a-state-note"><strong>Pronto</strong> só depois de passar nas
        3 etapas. Tudo local, sem IA e sem internet. Continuar de onde parou:
        pronto não é refeito e classificado não é reanalisado.</div>
      <div class="lib-ocr-e1-summary-cols">
        <span>Digital ${formatNumber(c.digital)} • OCR Local ${formatNumber(c.ocrCached)}</span>
        <span>Corrigidos p/ revisar ${formatNumber(c.correctedBooks || 0)}</span>
        <span>Cache local ${formatBytes(gc.sizeBytes)} (${formatNumber(gc.cachedPages)} pág. em ${formatNumber(gc.cachedBooks)} ${Number(formatNumber(gc.cachedBooks))===1?'PDF':'PDFs'})</span>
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

      <div class="lib-ocr-a-card lib-ocr-a-card--blue">
        <div class="lib-ocr-a-step">
          <div class="lib-ocr-a-num">1</div>
          <div class="lib-ocr-a-step-body">
            <h3>Pré-análise <span class="lib-ocr-a-badge lib-ocr-a-badge--blue">não altera arquivos</span></h3>
            <p>Só examina e classifica cada PDF: folha girada, páginas duplas e falta de
              texto (OCR). Quem já está classificado não é reanalisado; quem está pronto
              não é refeito.</p>
            ${isRunning ? '' : `
            <div class="lib-ocr-a-actions">
              <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-ocr-scan-new" ${(!geomOk || c.pendingAuditTotal <= 0) ? 'disabled' : ''}>
                Analisar ${formatNumber(c.pendingAuditTotal)} PDFs
              </button>
              <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-recheck-all" ${(!geomOk || c.totalPdfs <= 0) ? 'disabled' : ''} title="Reanalisa todos os PDFs deste filtro nas etapas 1, 2 e 3, nesta ordem">Reanalisar todos</button>
            </div>`}
          </div>
        </div>
      </div>

      <div class="lib-ocr-a-card">
        <div class="lib-ocr-a-step">
          <div class="lib-ocr-a-num">2</div>
          <div class="lib-ocr-a-step-body">
            <h3>Correção <span class="lib-ocr-a-badge lib-ocr-a-badge--amber">gera a versão corrigida</span></h3>
            <p>Na ordem abaixo, por livro. Uma só versão corrigida; o original continua
              no tablet. Livro já analisado já pode corrigir, sem esperar analisar todos.</p>
            <div class="lib-ocr-e1-stage${state.subTab === 'stage1_rotated_spread' ? ' is-active' : ''}" data-ocr-stage-card="stage1_rotated_spread" role="button" tabindex="0">
              <div class="lib-ocr-e1-stage-text">
                <strong>2.1 Girar e separar folha dupla</strong>
                <span>${formatNumber(c.stage1RotatedSpread)} ${Number(formatNumber(c.stage1RotatedSpread))===1?'livro':'livros'} — girar primeiro, depois separar</span>
              </div>
              <span class="lib-ocr-a-corrigir">${batchSelectHtml('stage1')}
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm lib-ocr-sep-btn" data-sep-stage="stage1" ${(!geomOk || isRunning || c.separatorOnlyQueue <= 0) ? 'disabled' : ''} title="Etapas 1 e 2 somente para livro cujo texto já está bom: girar folha dupla girada primeiro e separar somente folhas confirmadas. Livro sem OCR vai para a correção local 1-3, porque separar sozinho geraria PDF sem texto (parcial).">${corrigirLabel('stage1', c.separatorOnlyQueue)}</button></span>
            </div>
            <div class="lib-ocr-e1-stage${state.subTab === 'stage2_double_pages' ? ' is-active' : ''}" data-ocr-stage-card="stage2_double_pages" role="button" tabindex="0">
              <div class="lib-ocr-e1-stage-text">
                <strong>2.2 Separar páginas duplas</strong>
                <span>${formatNumber(c.stage2DoublePages)} ${Number(formatNumber(c.stage2DoublePages))===1?'confirmado':'confirmados'}${c.uncertainSpread ? ` + ${formatNumber(c.uncertainSpread)} em dúvida` : ''} — só separa com a calha confirmada</span>
              </div>
              <span class="lib-ocr-a-corrigir">${batchSelectHtml('stage2')}
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm lib-ocr-sep-btn" data-sep-stage="stage2" ${(!geomOk || isRunning || c.separatorOnlyQueue <= 0) ? 'disabled' : ''} title="Separar somente folhas duplas confirmadas pelo conteúdo e pela calha central. Na dúvida, a folha fica inteira.">${corrigirLabel('stage2', c.separatorOnlyQueue)}</button></span>
            </div>
            <div class="lib-ocr-e1-stage${state.subTab === 'stage3_native_ocr' ? ' is-active' : ''}" data-ocr-stage-card="stage3_native_ocr" role="button" tabindex="0">
              <div class="lib-ocr-e1-stage-text">
                <strong>2.3 Fazer OCR local</strong>
                <span>${formatNumber(c.stage3NativeOcr)} sem texto${c.uncertainSpread ? ` + ${formatNumber(c.uncertainSpread)} em dúvida` : ''} — OCR local, sem IA e sem internet</span>
              </div>
              <span class="lib-ocr-a-corrigir">${batchSelectHtml('stage3')}
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-local-batch" ${(isRunning || c.needsAi <= 0) ? 'disabled' : ''} title="Correção local completa 1→2→3: gira/separa folhas duplas confirmadas e faz OCR local da etapa 3 no próprio aparelho, preservando a imagem original. Resultado com folha restante ou sem camada de texto é relatado como parcial, nunca pronto. Pode demorar em livros grandes.">${corrigirLabel('stage3', c.needsAi)}</button></span>
            </div>
            <p class="lib-ocr-a-note">“Em dúvida” não é corrigido sozinho: fica para você decidir.</p>
          </div>
        </div>
      </div>

      <div class="lib-ocr-a-card lib-ocr-a-card--green">
        <div class="lib-ocr-a-step">
          <div class="lib-ocr-a-num lib-ocr-a-num--green">3</div>
          <div class="lib-ocr-a-step-body">
            <h3>Revisar e concluir</h3>
            <p>${formatNumber(c.correctedBooks || 0)} corrigido(s) esperando revisão. Depois de
              revisar e passar nas 3 etapas, o livro entra nos ${formatNumber(c.ready)} prontos.</p>
            ${isRunning ? '' : `
            <div class="lib-ocr-a-actions">
                </div>`}
          </div>
        </div>
      </div>

      <div class="lib-ocr-a-foot">
        <strong>Pasta dos corrigidos:</strong> ${escapeHtml(state.outputDir || DEFAULT_PDF_OUTPUT_DIR_LABEL)}
      </div>

      <div class="lib-toolbar-row lib-ocr-e1-actions">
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
          <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-more-toggle" aria-expanded="${state.moreOpen}">Mais opções ${state.moreOpen ? '▾' : '›'}</button>
        `}
      </div>

      ${!isRunning && state.moreOpen ? `
      <div class="lib-ocr-e1-more">
        <div class="lib-toolbar-row" style="gap:6px;flex-wrap:wrap;">
          <select class="lib-ai-select" id="lib-ocr-limit-sel" style="width:136px;min-height:30px;font-size:12px;" aria-label="Limite do lote de correção local">
            ${[3, 5, 10, 20, 40].map((n) => `<option value="${n}"${state.ocrBatchLimit === n ? ' selected' : ''}>Lote: ${n}</option>`).join('')}
            <option value="0"${state.ocrBatchLimit === 0 ? ' selected' : ''}>Contínuo (todos)</option>
          </select>
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-muted);" title="Para livro hebraico, a primeira página da folha é a da direita">
            <input type="checkbox" id="lib-ocr-rtl" ${state.rightToLeft ? 'checked' : ''} />
            Hebraico (direita → esquerda)
          </label>
        </div>
        <div class="lib-toolbar-row" style="gap:8px;margin-top:6px;align-items:center;flex-wrap:wrap;">
          <span style="font-size:12.3px;color:var(--text-muted);overflow-wrap:anywhere;">
            <strong>Pasta de destino dos PDFs separados/corrigidos</strong>: ${escapeHtml(state.outputDir || DEFAULT_PDF_OUTPUT_DIR_LABEL)}
          </span>
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-choose-output-dir" ${!geomOk ? 'disabled' : ''} title="Escolher em qual pasta do tablet os novos PDFs separados/corrigidos serão salvos">Escolher pasta</button>
          ${state.outputDir ? `
            <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-reset-output-dir" title="Voltar a salvar na pasta padrão Documents/EstudoBiblico/PDFs_Separados">Voltar ao padrão</button>
          ` : ''}
        </div>
        <details class="lib-ocr-e1-how" id="lib-ocr-how"${state.howOpen ? ' open' : ''}>
          <summary>Como funciona</summary>
                <div style="font-size:12.3px;color:var(--text-muted);line-height:1.45;">
        <strong>Três tarefas preliminares, nesta ordem:</strong><br/>
        <strong>1. Texto na vertical:</strong> somente folha dupla girada na vertical (duas páginas numa folha só). Primeiro girar para a orientação de leitura. Página simples com texto vertical não entra aqui e nunca é cortada.<br/>
        <strong>2. Páginas duplas:</strong> separar esquerda/direita somente folha confirmada pelo conteúdo e pela calha central. Na dúvida, a folha fica inteira.<br/>
        <strong>3. Verificar OCR nativo:</strong> por último, conferir o texto/OCR já presente; o que faltar é corrigido com OCR local, no próprio aparelho.<br/>
        <strong>Tudo local, sem IA e sem internet:</strong> o pipeline roda no aparelho em estágios ordenados — orientação → divisão → deskew fino (endireitar inclinação leve) → caixa de conteúdo/margens → limpeza só-para-OCR (só na cópia de leitura, nunca na página) → OCR local. A formatação original é preservada (recorte vetorial nas etapas 1-2; imagem original com camada de texto na etapa 3). Em livros grandes pode demorar — acompanhe o progresso e use Pausar/Parar quando precisar.<br/>
        Depois de corrigir, use <strong>Revisar corrigidos</strong>: o revisor confere página por página somente os livros já corrigidos, repara automaticamente o que der (sem piorar o que estava aceitável) e manda só o não resolvido para a edição manual, para você não precisar revisar na mão.<br/>
        Se a correção automática não ficar boa, o botão <strong>Editar manualmente</strong> aparece no livro (somente depois da tentativa do aplicativo) para você marcar folha, calha ou regiões de texto com o dedo/caneta.<br/>
        Um livro só é <strong>pronto</strong> depois das três verificações e da validação do PDF gerado. Ele pode aparecer em mais de uma etapa, mas o tratamento segue 1 → 2 → 3.<br/>
        <strong>Correção parcial não é livro pronto:</strong> se restar folha dupla sem separar, folha em dúvida ou saída sem camada de texto, o resultado é relatado como parcial com as contagens (folhas separadas, restantes com motivo e páginas com texto), o original continua visível e o livro não entra em Já Prontos. Livro escaneado sem texto precisa da etapa 3: separar duplas sozinho gera parcial sem OCR — use <strong>Corrigir localmente (1-3)</strong>.
      </div>
        </details>
        <div class="lib-toolbar-row" style="gap:6px;margin-top:6px;flex-wrap:wrap;">
          ${geomOk && state.globalCache.cachedPages > 0 ? `
            <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-clear-cache" title="Apaga apenas o cache local de texto/OCR (nunca altera seus PDFs)">Limpar cache OCR</button>
          ` : ''}
          <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-ocr-reset-corrections" ${!geomOk ? 'disabled' : ''} title="Apaga somente os PDFs gerados pelo app nas pastas de destino e limpa o estado de auditoria. Os originais nunca são apagados.">Resetar correções</button>
        </div>
      </div>
      ` : ''}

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
      saveBatchChoices();
      renderControls();
    });
    controlsEl.querySelectorAll('[data-batch-stage]').forEach((sel) => {
      sel.addEventListener('click', (ev) => ev.stopPropagation());
      sel.addEventListener('change', (ev) => {
        ev.stopPropagation();
        const stage = sel.getAttribute('data-batch-stage');
        const raw = Number(sel.value);
        state.batchByStage[stage] = raw === 0 ? 0 : Math.max(1, Math.min(1000, raw || 10));
        saveBatchChoices();
        renderControls();
      });
    });

    controlsEl.querySelector('#lib-ocr-more-toggle')?.addEventListener('click', () => {
      state.moreOpen = !state.moreOpen;
      renderControls();
    });
    controlsEl.querySelector('#lib-ocr-how')?.addEventListener('toggle', (ev) => {
      state.howOpen = Boolean(ev.target.open);
    });
    controlsEl.querySelectorAll('[data-ocr-stage-card]').forEach((card) => {
      const selectStage = () => {
        const next = card.getAttribute('data-ocr-stage-card') || 'stage1_rotated_spread';
        if (next === state.subTab) return;
        state.subTab = next;
        state.visibleLimit = RENDER_PAGE_SIZE;
        renderControls();
        renderTabs();
        renderList({ preserveScrollTop: 0 });
      };
      card.addEventListener('click', selectStage);
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectStage(); }
      });
    });

    controlsEl.querySelector('#lib-ocr-scan-new')?.addEventListener('click', () => {
      // Continuar de onde parou: só os não classificados; pronto não
      // é refeito e classificado não é reanalisado (isso é o
      // "Reanalisar todos", ao lado).
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: false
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

    controlsEl.querySelectorAll('.lib-ocr-sep-btn').forEach((sepBtn) => sepBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      startSpreadSeparatorBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.batchByStage[sepBtn.getAttribute('data-sep-stage')] ?? state.ocrBatchLimit,
        rightToLeft: state.rightToLeft
      }).catch((err) => toastError(onToast, err,
        'Não foi possível iniciar o separador de páginas duplas. Nenhuma folha foi cortada; tente de novo.'));
    }));

    controlsEl.querySelector('#lib-ocr-local-batch')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const startLocalBatch = resolveLocalOcrBatchFn();
      if (typeof startLocalBatch !== 'function') {
        onToast(LOCAL_OCR_UNAVAILABLE_MSG);
        return;
      }
      // Mesmo mecanismo de lote existente: progresso, Pausar/Retomar/Parar.
      Promise.resolve(startLocalBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.batchByStage.stage3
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

    controlsEl.querySelector('#lib-ocr-reset-corrections')?.addEventListener('click', async () => {
      try {
        const plan = await planResetCorrectedPdfs();
        const toDelete = Array.isArray(plan && plan.toDelete) ? plan.toDelete : [];
        const preserved = Array.isArray(plan && plan.preserved) ? plan.preserved : [];
        const toDeleteCount = Number(plan && plan.toDeleteCount) || toDelete.length;
        const preservedCount = Number(plan && plan.preservedCount) || preserved.length;
        const msg = [
          `Resetar correções: serão apagados ${formatNumber(toDeleteCount)} ${Number(formatNumber(toDeleteCount))===1?'PDF':'PDFs'} gerado(s) pelo app nas pastas de destino.`,
          preservedCount ? `${formatNumber(preservedCount)} ${Number(formatNumber(preservedCount))===1?'arquivo':'arquivos'} serão preservados por dúvida (não apagados).` : '',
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
        invalidatePdfAuditListCache();
        onToast(`Reset concluído: ${formatNumber(state.resetReport.deletedCount)} ${Number(formatNumber(state.resetReport.deletedCount))===1?'PDF':'PDFs'} gerado(s) apagado(s), ${formatNumber(state.resetReport.preservedCount)} ${Number(formatNumber(state.resetReport.preservedCount))===1?'preservado':'preservados'}, ${formatNumber(state.resetReport.errorsCount)} ${Number(formatNumber(state.resetReport.errorsCount))===1?'erro':'erros'}. Originais intactos.`);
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
        invalidatePdfAuditListCache();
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
    // Modelo E1: as etapas 1-3 são os cartões acima; aqui ficam só
    // Corrigidos p/ revisar, Já Prontos, A Verificar e Todos.
    const tabs = [
      { id: 'corrected', label: `Corrigidos p/ revisar (${formatNumber(c.correctedBooks || 0)})` },
      { id: 'ready', label: `Já prontos (${formatNumber(c.ready)})` },
      { id: 'unchecked', label: `A analisar (${formatNumber(c.pendingAuditTotal)})` },
      { id: 'all', label: `Todos os PDFs (${formatNumber(c.totalPdfs)})` }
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
    const chips = [
      { id: 'digital', label: 'Digital', count: state.counts.readyDigital || 0 },
      { id: 'ocr_cached', label: 'OCR off-line concluído', count: state.counts.readyOcrCached || 0 },
      { id: 'single_vertical', label: 'Página simples vertical (sem virar)', count: state.counts.readySingleVertical || 0 }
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

  function listBannerHtml() {
    if (state.loadError) {
      return `<div class="lib-empty-card" style="padding:8px 11px;"><p>${escapeHtml(state.loadError)}</p>` +
        '<button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-ocr-retry>Tentar de novo</button></div>';
    }
    if (state.partialTotal > 0 && state.partialLoaded < state.partialTotal) {
      return `<div class="lib-empty-card" style="padding:8px 11px;"><p>Carregando o restante da Biblioteca (${formatNumber(state.partialLoaded)} de ${formatNumber(state.partialTotal)} PDFs) — a lista abaixo já pode ser usada.</p></div>`;
    }
    if (state.updating) {
      return '<div class="lib-empty-card" style="padding:8px 11px;"><p>Atualizando a lista em segundo plano — pode continuar usando esta tela.</p></div>';
    }
    return '';
  }

  function renderList({ preserveScrollTop = null, appendOnly = false } = {}) {
    if (!listEl) return;
    if (state.loading && !state.items.length) {
      const progress = state.partialTotal > 0
        ? ` (${formatNumber(state.partialLoaded)} de ${formatNumber(state.partialTotal)} PDFs)` : '';
      listEl.innerHTML = `<div class="lib-empty-card"><p>Carregando auditoria dos PDFs...${progress}</p></div>`;
      renderedListKey = '';
      renderedRowCount = 0;
      return;
    }
    if (state.loadError && !state.items.length) {
      listEl.innerHTML = listBannerHtml();
      renderedListKey = '';
      renderedRowCount = 0;
      return;
    }

    const filtered = getFilteredItems();
    const jobBusy = Boolean(state.job && state.job.running);
    const statusText = String((state.job && state.job.statusMsg) || '');
    const listKey = [
      itemsVersion, state.subTab,
      [...state.readyFilters].sort().join(','),
      state.searchQuery, state.personalFilter,
      jobBusy ? 1 : 0, state.singleBusyPath,
      state.loadError, state.updating ? 1 : 0, state.partialLoaded
    ].join('|');

    const rowHtml = (item, idx) => {
      const isRowBusy = state.singleBusyPath === item.path;
      const busyKind = isRowBusy ? state.singleBusyKind : '';
      const metaBits = [
        item.auditPageCount > 0 ? `${item.auditPageCount} págs.` : '',
        item.author ? item.author : '',
        item.categoryPath ? `Pessoal: ${item.categoryPath}` : ''
      ].filter(Boolean);

      // Nota do cartão sem repetir barra/log: se a nota guardada é a
      // mesma frase do status atual, ela não aparece de novo aqui.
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
    };

    // Rolagem: acrescenta só as próximas linhas ao DOM existente.
    // Reconstruir todas as linhas visíveis a cada lote ficava
    // quadrático ao descer fundo numa aba com milhares de livros.
    if (appendOnly && renderedListKey === listKey &&
        renderedRowCount > 0 && renderedRowCount < filtered.length) {
      const sentinel = listEl.querySelector('#lib-ocr-load-more');
      if (sentinel) {
        const nextItems = filtered.slice(
          renderedRowCount,
          Math.min(state.visibleLimit, filtered.length));
        if (nextItems.length) {
          sentinel.insertAdjacentHTML('beforebegin',
            nextItems.map((item, i) => rowHtml(item, renderedRowCount + i)).join(''));
          renderedRowCount += nextItems.length;
          const remainingAfter = filtered.length - renderedRowCount;
          if (remainingAfter > 0) {
            sentinel.textContent =
              `Carregando mais PDFs (${formatNumber(remainingAfter)} de ${formatNumber(filtered.length)} restantes)...`;
          } else {
            if (typeof sentinel.__appAutoLoadCleanup === 'function') {
              sentinel.__appAutoLoadCleanup();
            }
            sentinel.remove();
          }
          return;
        }
      }
    }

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
      listEl.innerHTML = `${listBannerHtml()}<div class="lib-empty-card"><p>${escapeHtml(hint)}</p></div>`;
      renderedListKey = listKey;
      renderedRowCount = 0;
      return;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const remaining = Math.max(0, filtered.length - visibleItems.length);
    const rowsHtml = visibleItems.map((item, idx) => rowHtml(item, idx)).join('');



    const loadMoreHtml = remaining > 0
      ? buildAutoLoadSentinelHtml({
          id: 'lib-ocr-load-more',
          text: `Carregando mais PDFs (${formatNumber(remaining)} de ${formatNumber(filtered.length)} restantes)...`
        })
      : '';

    const correctedScopeHtml = state.subTab === 'corrected' && state.searchQuery
      ? `<div class="lib-empty-card" style="padding:8px 11px;"><p>A aba conta ${formatNumber(state.counts.correctedBooks || 0)} corrigido(s) nesta classificação Pessoal, sem a busca de texto; abaixo, só os que combinam com "${escapeHtml(state.searchQuery)}" (${formatNumber(filtered.length)}). O botão Revisar corrigidos usa a mesma contagem da aba.</p></div>`
      : '';
    listEl.innerHTML = `${listBannerHtml()}${correctedScopeHtml}${rowsHtml}${loadMoreHtml}`;
    renderedListKey = listKey;
    renderedRowCount = visibleItems.length;
    if (typeof preserveScrollTop === 'number') {
      listEl.scrollTop = preserveScrollTop;
    }
    if (remaining > 0) {
      // Sentinela persistente (once:false): cada disparo acrescenta
      // um lote ao DOM e reavalia se ainda está perto da tela.
      bindAutoLoadSentinel(listEl, '#lib-ocr-load-more', () => {
        if (destroyed || state.loading) return;
        state.visibleLimit += RENDER_PAGE_SIZE;
        renderList({ appendOnly: true });
      }, {
        root: listEl,
        once: false,
        canLoad: () => !destroyed && !state.loading &&
          renderedRowCount < getFilteredItems().length
      });
    }
  }

  // Resumo do cache global fora do caminho da lista: a contagem
  // nativa varre todas as páginas de texto guardadas e não pode
  // segurar os cartões; chega depois e só atualiza o cartão de stats.
  let globalCacheFetchedAt = 0;
  function refreshGlobalCacheSummary() {
    if (Date.now() - globalCacheFetchedAt < 30000) return;
    globalCacheFetchedAt = Date.now();
    getPdfGlobalCacheSummary()
      .then((gc) => {
        if (destroyed || !gc) return;
        state.globalCache = gc;
        renderStats();
        renderControls();
      })
      .catch(() => { globalCacheFetchedAt = 0; });
  }

  function applyLoadedData(loaded, { preservePlace, keptScrollTop, autoTab }) {
    state.items = loaded.items;
    state.counts = loaded.counts;
    itemsVersion += 1;
    rebuildItemsIndex();
    if (autoTab && state.subTab === 'stage1_rotated_spread' &&
        state.counts.stage1RotatedSpread === 0) {
      if (state.counts.stage2DoublePages > 0 || state.counts.uncertainSpread > 0) state.subTab = 'stage2_double_pages';
      else if (state.counts.stage3NativeOcr > 0) state.subTab = 'stage3_native_ocr';
      else if (state.counts.pendingAuditTotal > 0) state.subTab = 'unchecked';
      else if (state.counts.ready > 0) state.subTab = 'ready';
    }
    syncPersonalSelect();
    renderStats();
    scheduleControlsRender();
    renderTabs();
    renderList({ preserveScrollTop: preservePlace ? keptScrollTop : 0 });
  }

  async function refreshData({
    preservePlace = false,
    scrollTop = null,
    forceRefresh = false,
    fromCacheOnly = false
  } = {}) {
    if (destroyed) return;
    const seq = ++loadSeq;
    const hadItemsAtStart = state.items.length > 0;
    const keptScrollTop = preservePlace
      ? (typeof scrollTop === 'number' ? scrollTop : (listEl ? listEl.scrollTop : 0))
      : 0;
    if (!preservePlace) state.visibleLimit = RENDER_PAGE_SIZE;
    state.loadError = '';
    refreshGlobalCacheSummary();

    // Retrato em memória aparece na hora (inclusive com correção
    // rodando em segundo plano); a revalidação acontece atrás, sem
    // apagar a lista nem perder aba/busca/filtros/rolagem.
    const cached = getCachedPdfBooksWithAudit({
      personalFilter: state.personalFilter,
      searchQuery: state.searchQuery
    });
    const shownFromCache = Boolean(cached);
    if (cached) {
      state.loading = false;
      state.partialLoaded = 0;
      state.partialTotal = 0;
      state.updating = !fromCacheOnly || cached.stale;
      applyLoadedData(cached, {
        preservePlace: true,
        keptScrollTop: preservePlace ? keptScrollTop : (listEl ? listEl.scrollTop : 0),
        autoTab: !preservePlace && !fromCacheOnly && !hadItemsAtStart
      });
      if (fromCacheOnly && !cached.stale) {
        state.updating = false;
        renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
        return;
      }
    } else {
      state.loading = true;
      state.updating = false;
      if (!state.items.length) renderList();
    }

    try {
      const loaded = await loadPdfBooksWithAudit({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: forceRefresh || preservePlace || !fromCacheOnly,
        onProgress: (partial) => {
          // Parcial só entra se ainda não há lista utilizável na tela
          // (não encolhe o retrato que o usuário já está usando).
          if (destroyed || seq !== loadSeq || shownFromCache) return;
          state.loading = false;
          state.partialLoaded = partial.loadedBooks;
          state.partialTotal = partial.totalBooks;
          applyLoadedData(partial, {
            preservePlace: true,
            keptScrollTop: listEl ? listEl.scrollTop : 0,
            autoTab: false
          });
        }
      });
      if (destroyed || seq !== loadSeq) return;
      state.loading = false;
      state.updating = false;
      state.partialLoaded = 0;
      state.partialTotal = 0;
      applyLoadedData(loaded, {
        preservePlace: preservePlace || shownFromCache,
        keptScrollTop: preservePlace
          ? keptScrollTop
          : (listEl ? listEl.scrollTop : 0),
        autoTab: !preservePlace && !fromCacheOnly && !hadItemsAtStart
      });
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      state.loading = false;
      state.updating = false;
      state.partialLoaded = 0;
      state.partialTotal = 0;
      // Erro visível com tentar de novo; lista já mostrada continua
      // utilizável, nunca volta para um "Carregando..." sem saída.
      state.loadError = cleanMsg(err,
        'Não foi possível carregar a lista de PDFs do Organizador. Toque em "Tentar de novo"; seus PDFs não foram alterados.');
      if (!state.loadError) {
        state.loadError =
          'Não foi possível carregar a lista de PDFs do Organizador. Toque em "Tentar de novo"; seus PDFs não foram alterados.';
      }
      renderStats();
      renderControls();
      renderTabs();
      renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
    }
  }

  // Rolagem infinita suave dentro da lista de PDFs: um disparo por
  // quadro, filtro memoizado e acréscimo de linhas (sem reconstruir
  // a lista nem varrer 23 mil itens a cada evento de scroll).
  listEl?.addEventListener('scroll', () => {
    if (destroyed || state.loading || !listEl || scrollRaf) return;
    scrollRaf = window.requestAnimationFrame(() => {
      scrollRaf = 0;
      if (destroyed || state.loading || !listEl) return;
      if (renderedRowCount >= getFilteredItems().length) return;
      const distBottom = listEl.scrollHeight - (listEl.scrollTop + listEl.clientHeight);
      if (distBottom < 260) {
        state.visibleLimit += RENDER_PAGE_SIZE;
        renderList({ appendOnly: true });
      }
    });
  }, { passive: true });

  // Eventos de filtro e ações da lista
  searchInpEl?.addEventListener('input', () => {
    state.searchQuery = searchInpEl.value || '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(
      () => refreshData({ fromCacheOnly: true }), 120);
  });

  personalSelEl?.addEventListener('change', () => {
    state.personalFilter = personalSelEl.value || '';
    refreshData({ fromCacheOnly: true });
  });

  listEl?.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-ocr-retry]')) {
      refreshData({
        preservePlace: state.items.length > 0,
        scrollTop: listEl ? listEl.scrollTop : 0,
        forceRefresh: true
      });
      return;
    }

    const moreBtn = ev.target.closest('#lib-ocr-load-more');
    if (moreBtn) {
      state.visibleLimit += RENDER_PAGE_SIZE;
      renderList({ appendOnly: true });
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
          invalidatePdfAuditListCache();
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
          pendencies.push(`${cls.remainingSpreadSheets} ${Number(cls.remainingSpreadSheets)===1?'folha':'folhas'} dupla(s) sem separar` +
            (cls.uncertainSpreadPagesCount > 0
              ? ` (${cls.uncertainSpreadPagesCount} em dúvida, mantida(s) inteira(s))`
              : ''));
        } else if (cls.uncertainSpreadPagesCount > 0) {
          pendencies.push(`${cls.uncertainSpreadPagesCount} ${Number(cls.uncertainSpreadPagesCount)===1?'folha':'folhas'} em dúvida mantida(s) inteira(s)`);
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
        invalidatePdfAuditListCache();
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

  // Progresso em segundo plano não reconstrói controles/stats/abas a
  // cada aviso: agrupa em janelas de 250 ms. Transição de estado
  // (começou/pausou/retomou/terminou) aparece na hora.
  function scheduleControlsRender() {
    const j = state.job || {};
    const key = `${j.running ? 1 : 0}|${j.paused ? 1 : 0}|${j.mode || ''}`;
    const now = Date.now();
    if (key !== lastControlsKey || now - lastControlsRenderAt >= 250) {
      lastControlsKey = key;
      lastControlsRenderAt = now;
      if (controlsTimer) { window.clearTimeout(controlsTimer); controlsTimer = null; }
      renderControls();
      return;
    }
    if (!controlsTimer) {
      controlsTimer = window.setTimeout(() => {
        controlsTimer = null;
        if (destroyed) return;
        lastControlsRenderAt = Date.now();
        renderControls();
      }, 250 - (now - lastControlsRenderAt));
    }
  }

  function scheduleStatsTabsRender() {
    if (statsTabsTimer) return;
    statsTabsTimer = window.setTimeout(() => {
      statsTabsTimer = null;
      if (destroyed) return;
      renderStats();
      renderTabs();
    }, 250);
  }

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
          const beforePatch = { ...existing };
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
          applyItemCountDelta(beforePatch, existing);
          itemsVersion += 1;
          scheduleStatsTabsRender();
          // Correção/revisão atualiza o cartão na hora; varredura de
          // auditoria de milhares de livros não redesenha a lista a
          // cada livro (contagens/abas já refletem, lista recarrega no fim).
          if (!nextJob.running || nextJob.mode !== 'audit') {
            renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
          }
        }
      }
    }

    scheduleControlsRender();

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
      if (controlsTimer) window.clearTimeout(controlsTimer);
      if (statsTabsTimer) window.clearTimeout(statsTabsTimer);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      containerEl.innerHTML = '';
    }
  };
}

// FIM library-ocr-audit-view.js
