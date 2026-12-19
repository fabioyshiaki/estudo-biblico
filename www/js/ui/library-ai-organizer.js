/**
 * Interface do Organizador da Biblioteca (v6.5 — Rolagem Unificada sem Corte no Rodapé +
 * Passo 1 e Passo 2 Recolhíveis + Pré-análise Off-line de PDFs Divididos + Metadados IA).
 * - Modo 1 ("Metadados IA"):
 *   • Painel único com rolagem vertical fluida (display: block; overflow-y: auto),
 *     impedindo que os controles do Passo 1 + Passo 2 cortem a lista de livros embaixo.
 *   • Passo 1 (Off-line, 0 tokens) e Passo 2 (IA) recolhíveis ao toque.
 * - Modo 2 ("OCR & PDFs Off-line"): delega varredura off-line, Texto na Vertical e Páginas
 *   Duplas separados para `library-ocr-audit-view.js`.
 */

import { appLogger } from '../core/logger.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  FREE_TIER_MODELS,
  hasGeminiApiKey,
  getDailyUsageSnapshot,
  getDualInstanceStatusSnapshot
} from '../ai/gemini-config.js';
import {
  analyzeSingleBookWithAi,
  getLibraryAiBatchState,
  subscribeLibraryAiBatch,
  startLibraryAiBatch,
  pauseLibraryAiBatch,
  resumeLibraryAiBatch,
  stopLibraryAiBatch
} from '../ai/library-ai-engine.js';
import {
  getLibraryAiAutopilotState,
  subscribeLibraryAiAutopilot,
  enableLibraryAiAutopilot,
  disableLibraryAiAutopilot,
  updateLibraryAiAutopilotOptions
} from '../ai/library-ai-autopilot.js';
import {
  getSplitPdfAnalysisSnapshot,
  getSplitInfoForBook,
  getSplitPdfJobState,
  subscribeSplitPdfJob,
  startOfflineSplitPdfPreAnalysis,
  pauseSplitPdfJob,
  resumeSplitPdfJob,
  stopSplitPdfJob,
  clearSplitPdfAnalysisCache
} from '../ai/library-split-pdf-offline.js';
import {
  getPdfOcrAuditJobState,
  subscribePdfOcrAuditJob
} from '../ai/library-pdf-ocr-audit-engine.js';
import {
  getLibraryPrefs,
  updateLibraryPrefs,
  getLibrarySummary,
  queryLibraryBooks,
  updateLibraryBookMeta,
  formatLibraryPubYear
} from '../formats/library-service.js';
import {
  openLibraryManualReviewDialog,
  openLibraryResetPendingDialog
} from './library-ai-dialogs.js';
import { updateTabMeta, removeTab } from './app-tabs-manager.js';
import { mountLibraryOcrAuditView } from './library-ocr-audit-view.js';
import { renderUiIcon } from './ui-icons.js';

const PAGE_SIZE = 40;
let activeModalCleanup = null;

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

function ensureOrganizerLayoutStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('lib-ai-organizer-scroll-styles')) return;

  const st = document.createElement('style');
  st.id = 'lib-ai-organizer-scroll-styles';
  st.textContent = `
    #lib-ai-meta-pane {
      display: block;
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      touch-action: pan-y;
      padding-bottom: 22px;
      box-sizing: border-box;
    }
    #lib-ai-meta-pane > * {
      margin-bottom: 10px;
    }
    #lib-ai-meta-pane > *:last-child {
      margin-bottom: 0;
    }
    #lib-ai-meta-pane #lib-ai-list {
      overflow: visible !important;
      max-height: none !important;
      flex: 0 0 auto !important;
      min-height: 160px;
    }
    #lib-ocr-pane {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      touch-action: pan-y;
      padding-bottom: 20px;
      box-sizing: border-box;
    }
    #lib-ocr-pane #lib-ocr-list {
      overflow: visible !important;
      max-height: none !important;
      flex: 0 0 auto !important;
      min-height: 180px;
    }
    .lib-ai-step-head {
      width: 100%;
      padding: 2px 0;
      border: 0;
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      text-align: left;
    }
    .lib-ai-step-chevron {
      font-size: 13px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

function renderOriginBadge(metaSource) {
  if (metaSource === 'ai') {
    return '<span class="lib-src-badge lib-src-badge--ai" title="Organizado pela IA — revise e confirme se estiver correto">IA</span>';
  }
  if (metaSource === 'human') {
    return '<span class="lib-src-badge lib-src-badge--human" title="Organizado ou conferido manualmente por você">Humano</span>';
  }
  return '<span class="lib-src-badge lib-src-badge--pending">Pendente</span>';
}

function renderSplitRoleBadge(bookId) {
  const info = getSplitInfoForBook(bookId);
  if (!info) return '';
  if (info.role === 'master') {
    const totalParts = (Number(info.partsCount) || 0) + 1;
    return `<span class="lib-ocr-badge lib-ocr-badge--cached" title="Arquivo-matriz de PDF dividido em ${totalParts} partes na mesma pasta/grupo">Matriz (${totalParts})</span>`;
  }
  if (info.role === 'part') {
    const lbl = info.partLabel ? `Parte: ${info.partLabel}` : 'Parte dividida';
    return `<span class="lib-ocr-badge lib-ocr-badge--spread" title="Parte de PDF dividido — herda os dados da matriz">${escapeHtml(lbl)}</span>`;
  }
  return '';
}

function buildBatchStartLabel(scope, limit, personalFilter) {
  const suffix = personalFilter ? ' neste Pessoal' : '';
  if (scope === 'ai') return `Refazer até ${limit} já analisados (IA)${suffix}`;
  if (scope === 'pending_and_ai') return `Organizar/Refazer até ${limit} livros${suffix}`;
  if (scope === 'split_masters') return `Analisar até ${limit} matriz(es) dividida(s)${suffix}`;
  if (scope === 'all') return `Refazer até ${limit} livros (todos)${suffix}`;
  return `Preencher próximos ${limit}${suffix}`;
}

export function closeLibraryAiOrganizerModal() {
  if (typeof activeModalCleanup === 'function') {
    try {
      activeModalCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeModalCleanup = null;
  }
}

export async function openLibraryAiOrganizerModal({
  initialPersonal = '',
  initialMode = '',
  onChanged = () => {},
  onOpenBook = null,
  onToast = () => {}
} = {}) {
  closeLibraryAiOrganizerModal();
  ensureOrganizerLayoutStyles();

  const prefs = getLibraryPrefs();
  const initialBatch = getLibraryAiBatchState();
  const initialAutopilot = getLibraryAiAutopilotState();
  const initialSplitJob = getSplitPdfJobState();
  const initialOcrJob = getPdfOcrAuditJobState();

  let resolvedMode = 'metadata';
  if (initialMode === 'ocr_audit' || initialMode === 'metadata') {
    resolvedMode = initialMode;
  } else if (initialOcrJob.running && !initialBatch.running && !initialSplitJob.running) {
    resolvedMode = 'ocr_audit';
  }

  const state = {
    mode: resolvedMode,
    tab: 'pending',
    batchScope: initialBatch.scope || 'pending',
    overwriteAiSplitParts: true,
    step1Open: true,
    step2Open: true,
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    batchLimit: Math.max(1, Math.min(100, Number(prefs.aiBatchLimit) || 10)),
    maxPages: Math.max(1, Math.min(7, Number(prefs.aiMaxPages) || 7)),
    modelId: prefs.aiModelId || 'gemini-3.5-flash-lite',
    summary: null,
    splitSnap: getSplitPdfAnalysisSnapshot(),
    books: [],
    totalMatched: 0,
    loadingList: false,
    listSeq: 0,
    singleBusyId: 0,
    singleSessionTokens: 0,
    batch: initialBatch,
    autopilot: initialAutopilot,
    splitJob: initialSplitJob,
    ocrJob: initialOcrJob,
    dirty: false
  };

  let destroyed = false;
  let searchTimer = null;
  let lastBatchDone = state.batch.done;
  let lastAutopilotOk = state.autopilot.okToday;
  let wasBatchRunning = Boolean(state.batch.running);
  let wasSplitRunning = Boolean(state.splitJob.running);
  let unsubBatch = null;
  let unsubAutopilot = null;
  let unsubSplitJob = null;
  let unsubOcrJob = null;
  let ocrAuditCtrl = null;
  let ocrMountedModelId = '';
  // Conferência de livro: Organizador apenas escondido (estado preservado),
  // nunca destruído, enquanto o leitor está aberto por cima da estante.
  let hiddenForReaderCheck = false;
  let savedOrganizerScrolls = [];

  const backdrop = document.createElement('div');
  backdrop.className = 'lib-dialog-backdrop lib-ai-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Organizador da Biblioteca');

  backdrop.innerHTML = `
    <div class="lib-dialog-sheet lib-ai-sheet">
      <div class="lib-dialog-head">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span style="color:var(--accent);display:inline-flex;">${renderUiIcon('geminiAi', { size: 19 })}</span>
          <h3 class="lib-dialog-title">Organizador da Biblioteca</h3>
        </div>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ai-close" aria-label="Fechar">
          ${renderUiIcon('close', { size: 16 })}
        </button>
      </div>

      <div class="lib-ai-body" id="lib-ai-body">
        <div class="lib-ai-mode-bar" id="lib-ai-mode-bar"></div>

        <div id="lib-ai-meta-pane">
          <div class="lib-ai-stats-grid" id="lib-ai-stats"></div>
          <section class="lib-ai-panel" id="lib-ai-controls"></section>
          <div class="lib-ai-tabs-row" id="lib-ai-tabs"></div>

          <div class="lib-ai-filter-row">
            <input
              type="search"
              class="lib-search-input"
              id="lib-ai-search"
              placeholder="Filtrar lista por título, autor, gênero, assunto, editora ou ano..."
              value=""
              autocomplete="off"
            />
            <select class="lib-ai-select" id="lib-ai-personal-select" aria-label="Filtrar por classificação Pessoal">
              <option value="">Toda classificação Pessoal</option>
            </select>
          </div>

          <div class="lib-ai-list" id="lib-ai-list">
            <div class="lib-empty-card"><p>Carregando livros...</p></div>
          </div>
        </div>

        <div id="lib-ocr-pane" style="display:none;flex-direction:column;gap:10px;"></div>
      </div>
    </div>
    <div id="lib-ai-subdialog-host"></div>
  `;

  document.body.appendChild(backdrop);

  const modeBarEl = backdrop.querySelector('#lib-ai-mode-bar');
  const metaPaneEl = backdrop.querySelector('#lib-ai-meta-pane');
  const ocrPaneEl = backdrop.querySelector('#lib-ocr-pane');
  const statsEl = backdrop.querySelector('#lib-ai-stats');
  const controlsEl = backdrop.querySelector('#lib-ai-controls');
  const tabsEl = backdrop.querySelector('#lib-ai-tabs');
  const searchInpEl = backdrop.querySelector('#lib-ai-search');
  const personalSelectEl = backdrop.querySelector('#lib-ai-personal-select');
  const listEl = backdrop.querySelector('#lib-ai-list');
  const subdialogHostEl = backdrop.querySelector('#lib-ai-subdialog-host');

  function closeSubdialog() {
    if (subdialogHostEl) subdialogHostEl.innerHTML = '';
  }

  function getActiveRunningSummary() {
    const metaRunning = Boolean(state.batch && state.batch.running && !state.batch.paused);
    const autoRunning = Boolean(state.autopilot && state.autopilot.enabled);
    const splitRunning = Boolean(state.splitJob && state.splitJob.running && !state.splitJob.paused);
    const ocrRunning = Boolean(state.ocrJob && state.ocrJob.running && !state.ocrJob.paused);
    const anyRunning = metaRunning || autoRunning || splitRunning || ocrRunning;
    let subtitle = 'Metadados IA • OCR & PDFs';
    if (ocrRunning) subtitle = 'OCR & PDFs Off-line • rodando';
    else if (metaRunning) subtitle = 'Metadados IA • rodando';
    else if (autoRunning) subtitle = 'Piloto Automático • ativo';
    else if (splitRunning) subtitle = 'Pré-análise Off-line • rodando';
    return { metaRunning, autoRunning, splitRunning, ocrRunning, anyRunning, subtitle };
  }

  function syncOrganizerTabPinState() {
    const info = getActiveRunningSummary();
    updateTabMeta('panel:lib-ai-organizer', {
      pinned: info.anyRunning,
      pinnedLabel: '2º plano',
      subtitle: info.subtitle
    });
  }

  function closeKeepingBackground() {
    const info = getActiveRunningSummary();
    syncOrganizerTabPinState();
    if (info.anyRunning) {
      backdrop.setAttribute('data-tab-hidden', '1');
      backdrop.style.display = 'none';
      if (info.metaRunning) {
        onToast('Organizador IA fixado nas Abas em segundo plano. Pause a tarefa para liberar a aba.');
      } else if (info.autoRunning) {
        onToast('Piloto Automático fixado nas Abas em segundo plano. Desative para liberar a aba.');
      } else if (info.splitRunning) {
        onToast('Pré-análise off-line fixada nas Abas em segundo plano. Pause a tarefa para liberar a aba.');
      } else if (info.ocrRunning) {
        onToast('Auditoria/OCR de PDFs fixada nas Abas em segundo plano. Pause a tarefa para liberar a aba.');
      }
      return;
    }
    closeLibraryAiOrganizerModal();
    removeTab('panel:lib-ai-organizer', { invokeOnClose: false, activatePrevious: true, force: true });
  }

  function hideOrganizerForReaderCheck() {
    savedOrganizerScrolls = [];
    backdrop.querySelectorAll('*').forEach((el) => {
      if (el.scrollTop > 0 || el.scrollLeft > 0) {
        savedOrganizerScrolls.push({ el, top: el.scrollTop, left: el.scrollLeft });
      }
    });
    hiddenForReaderCheck = true;
    backdrop.setAttribute('data-tab-hidden', '1');
    backdrop.style.display = 'none';
  }

  function restoreOrganizerAfterReaderCheck() {
    if (destroyed || !backdrop.isConnected) return;
    hiddenForReaderCheck = false;
    backdrop.removeAttribute('data-tab-hidden');
    backdrop.style.display = '';
    savedOrganizerScrolls.forEach(({ el, top, left }) => {
      if (el.isConnected) {
        el.scrollTop = top;
        el.scrollLeft = left;
      }
    });
    savedOrganizerScrolls = [];
  }

  // Abre o livro para conferir mantendo o Organizador (aba, filtros e
  // rolagem) exatamente como estava; ao fechar o leitor, ele reaparece.
  async function openBookForCheckKeepingOrganizer(book) {
    if (!book || destroyed || typeof onOpenBook !== 'function') return;
    hideOrganizerForReaderCheck();
    try {
      const opened = await onOpenBook(book, {
        onReaderClosed: restoreOrganizerAfterReaderCheck
      });
      if (opened === false) {
        throw new Error('o leitor não pôde ser aberto.');
      }
    } catch (err) {
      restoreOrganizerAfterReaderCheck();
      onToast(`Não foi possível abrir o livro para conferir: ${(err && err.message) || 'erro inesperado.'}`);
    }
  }

  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape') return;
    // Escondido atrás do leitor (conferência) ou com o seletor de pasta
    // aberto por cima: o Escape é do leitor/seletor, não fecha o Organizador.
    if (hiddenForReaderCheck) return;
    if (document.getElementById('lib-folder-picker-backdrop')) return;
    if (subdialogHostEl && subdialogHostEl.children.length) {
      closeSubdialog();
      return;
    }
    closeKeepingBackground();
  };
  window.addEventListener('keydown', onKeyDown);

  activeModalCleanup = () => {
    destroyed = true;
    if (ocrAuditCtrl) {
      try { ocrAuditCtrl.destroy(); } catch (err) { /* noop */ }
      ocrAuditCtrl = null;
    }
    if (typeof unsubBatch === 'function') {
      unsubBatch();
      unsubBatch = null;
    }
    if (typeof unsubAutopilot === 'function') {
      unsubAutopilot();
      unsubAutopilot = null;
    }
    if (typeof unsubSplitJob === 'function') {
      unsubSplitJob();
      unsubSplitJob = null;
    }
    if (typeof unsubOcrJob === 'function') {
      unsubOcrJob();
      unsubOcrJob = null;
    }
    window.removeEventListener('keydown', onKeyDown);
    if (searchTimer) {
      window.clearTimeout(searchTimer);
      searchTimer = null;
    }
    backdrop.remove();
    if (state.dirty) {
      onChanged();
    }
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeKeepingBackground();
  });

  backdrop.querySelector('#lib-ai-close')?.addEventListener('click', closeKeepingBackground);

  // ==========================================================================
  // SELETOR DE MODO (METADADOS IA × OCR & PDFs OFF-LINE)
  // ==========================================================================

  function ensureOcrAuditMounted() {
    if (!ocrPaneEl || destroyed) return;
    if (ocrAuditCtrl && ocrMountedModelId === state.modelId) {
      ocrAuditCtrl.refresh();
      return;
    }
    if (ocrAuditCtrl) {
      try { ocrAuditCtrl.destroy(); } catch (err) { /* noop */ }
      ocrAuditCtrl = null;
    }
    ocrMountedModelId = state.modelId;
    ocrAuditCtrl = mountLibraryOcrAuditView({
      containerEl: ocrPaneEl,
      personalGroups: (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [],
      initialPersonal: state.personalFilter,
      modelId: state.modelId,
      onOpenBook: typeof onOpenBook === 'function'
        ? (book) => { openBookForCheckKeepingOrganizer(book); }
        : null,
      onCatalogMutated: () => {
        state.dirty = true;
        getLibrarySummary({ force: true })
          .then((sum) => {
            if (destroyed) return;
            state.summary = sum;
            renderStats();
            renderTabs();
            syncPersonalSelect();
          })
          .catch(() => {});
      },
      onMinimize: closeKeepingBackground,
      onToast
    });
  }

  function applyActiveMode() {
    if (!metaPaneEl || !ocrPaneEl) return;
    if (state.mode === 'ocr_audit') {
      metaPaneEl.style.display = 'none';
      ocrPaneEl.style.display = 'block';
      ensureOcrAuditMounted();
    } else {
      ocrPaneEl.style.display = 'none';
      metaPaneEl.style.display = 'block';
    }
    renderModeBar();
  }

  function renderModeBar() {
    if (!modeBarEl) return;
    const metaRunning = Boolean(
      (state.batch && state.batch.running) ||
      (state.autopilot && state.autopilot.enabled) ||
      (state.splitJob && state.splitJob.running)
    );
    const metaBusyTag = metaRunning ? ' • rodando' : '';
    const ocrBusyTag = state.ocrJob && state.ocrJob.running ? ' • rodando' : '';

    modeBarEl.innerHTML = `
      <button type="button" class="lib-ai-mode-btn${state.mode === 'metadata' ? ' is-active' : ''}" data-org-mode="metadata">
        ${renderUiIcon('geminiAi', { size: 14 })}
        <span>Metadados IA${metaBusyTag}</span>
      </button>
      <button type="button" class="lib-ai-mode-btn${state.mode === 'ocr_audit' ? ' is-active' : ''}" data-org-mode="ocr_audit">
        ${renderUiIcon('search', { size: 14 })}
        <span>OCR &amp; PDFs Off-line${ocrBusyTag}</span>
      </button>
    `;

    modeBarEl.querySelectorAll('[data-org-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-org-mode') === 'ocr_audit' ? 'ocr_audit' : 'metadata';
        if (nextMode === state.mode) return;
        state.mode = nextMode;
        applyActiveMode();
      });
    });
  }

  // ==========================================================================
  // RENDERIZAÇÃO: ESTATÍSTICAS, PASSO 1 OFF-LINE, PASSO 2 IA E ABAS
  // ==========================================================================

  function renderStats() {
    if (!statsEl) return;
    const s = state.summary || {};
    const total = Number(s.totalBooks) || 0;
    const pending = Number(s.pendingMetaCount) || 0;
    const organized = Number(s.organizedCount) || 0;
    const aiCnt = Number(s.aiOrganizedCount) || 0;
    const humanCnt = Number(s.humanOrganizedCount) || 0;
    const pct = total > 0 ? Math.min(100, Math.round((organized / total) * 100)) : 0;
    const daily = getDailyUsageSnapshot();
    const dual = getDualInstanceStatusSnapshot();
    const sessionTok = (Number(state.batch.sessionTokens) || 0) + state.singleSessionTokens;
    const instBadge = dual.activePrimary === 'pro'
      ? `Instância Pro (US$ ${dual.proSpentUsd.toFixed(2)}/${dual.proBudgetUsd.toFixed(2)})`
      : (dual.activePrimary === 'free'
          ? (dual.isUsingFailoverToFree ? 'Free Tier (failover)' : 'Instância Free Tier')
          : 'Sem chave IA');

    const quota = (getLibraryAiAutopilotState().quota) ||
      { dailyLimit: 500, usedToday: 0 };
    const quotaPct = quota.dailyLimit > 0
      ? Math.min(100, Math.round((quota.usedToday / quota.dailyLimit) * 100)) : 0;
    statsEl.innerHTML = `
      <div class="lib-ocr-e1-summary" style="margin:0;">
        <div class="lib-ocr-e1-summary-title">${formatNumber(organized)} organizados
          <span class="lib-ocr-a-state-rest">· ${formatNumber(pending)} faltam preencher
          · ${formatNumber(total)} livros</span></div>
        <div class="lib-ocr-a-state-note">IA preencheu ${formatNumber(aiCnt)} ·
          você preencheu ${formatNumber(humanCnt)} · limite de hoje:
          <strong>${formatNumber(quota.usedToday)} de ${formatNumber(quota.dailyLimit)}</strong>
          usados (${escapeHtml(instBadge)}). Continua de onde parou, sem refazer os
          ${formatNumber(organized)} já organizados. Campos: autor
          ${formatNumber(s.withAuthorCount || 0)} · gênero ${formatNumber(s.withGenreCount || 0)}
          · assunto ${formatNumber(s.withSubjectCount || 0)} · editora
          ${formatNumber(s.withPublisherCount || 0)} · ano ${formatNumber(s.withYearCount || 0)}.
          Tokens hoje: ${formatNumber(daily.totalTokens || 0)}${sessionTok > 0 ? ` • lote: ${formatNumber(sessionTok)}` : ''}.</div>
        <div class="lib-shelf-progress-bar" style="height:5px;">
          <div class="lib-shelf-progress-fill" style="width:${quotaPct}%;"></div>
        </div>
      </div>
    `;
  }

  function getScopeAvailableCount() {
    const s = state.summary || {};
    const total = Number(s.totalBooks) || 0;
    const pending = Number(s.pendingMetaCount) || 0;
    const aiCnt = Number(s.aiOrganizedCount) || 0;
    const splitMasters = Array.isArray(state.splitSnap && state.splitSnap.clusters)
      ? state.splitSnap.clusters.length
      : 0;

    if (state.batchScope === 'ai') return aiCnt;
    if (state.batchScope === 'pending_and_ai') return pending + aiCnt;
    if (state.batchScope === 'split_masters') return splitMasters;
    if (state.batchScope === 'all') return total;
    return pending;
  }

  function renderControls() {
    if (!controlsEl) return;
    const keepPaneScroll = metaPaneEl ? metaPaneEl.scrollTop : 0;

    const hasKey = hasGeminiApiKey();
    const s = state.summary || {};
    const totalBooks = Number(s.totalBooks) || 0;
    const pendingTotal = Number(s.pendingMetaCount) || 0;
    const aiTotal = Number(s.aiOrganizedCount) || 0;
    const presets = [5, 10, 20, 30, 50];

    const b = state.batch || getLibraryAiBatchState();
    const isBatchRunning = Boolean(b.running);
    const isBatchPaused = Boolean(b.paused);
    const batchPct = b.target > 0 ? Math.min(100, Math.round((b.done / b.target) * 100)) : 0;

    const sj = state.splitJob || getSplitPdfJobState();
    const isSplitRunning = Boolean(sj.running);
    const isSplitPaused = Boolean(sj.paused);
    const splitPct = sj.target > 0 ? Math.min(100, Math.round((sj.done / sj.target) * 100)) : 0;

    const snap = state.splitSnap || getSplitPdfAnalysisSnapshot();
    const splitMastersCount = Array.isArray(snap.clusters) ? snap.clusters.length : 0;
    const anyRunning = isBatchRunning || isSplitRunning;
    const scopeCount = getScopeAvailableCount();

    const splitSummaryLine = snap.lastRunAt > 0
      ? `Última pré-análise (${formatNumber(snap.totalPdfsScanned || 0)} PDFs): <strong>${formatNumber(snap.clustersFound || 0)} obra(s) dividida(s)</strong> (${formatNumber(snap.partsLinked || 0)} partes • ${formatNumber(snap.partsPropagatedOffline || 0)} preenchidas off-line • ${formatNumber(snap.factoryMultiVolSkipped || 0)} coleções de fábrica preservadas).`
      : 'Pré-análise no aparelho: junta as partes do mesmo livro na mesma pasta. Só a parte com capa vai para a IA e as outras herdam os dados. Volumes e tomos são tratados um a um. Não gasta o limite do dia.';

    const splitProgressCountLabel = sj.target > 0
      ? `${formatNumber(sj.done)}/${formatNumber(sj.target)} (${splitPct}%)${sj.totalPdfsInScope > 0 ? ` • de ${formatNumber(sj.totalPdfsInScope)} PDFs` : ''}`
      : '';

    controlsEl.innerHTML = `
      ${!hasKey ? `
        <div class="lib-ai-alert">
          Nenhuma chave de API configurada. Você ainda pode rodar o <strong>Passo 1 (Off-line)</strong>, editar manualmente abaixo (etiqueta <strong>Humano</strong>) ou usar a aba <strong>OCR &amp; PDFs Off-line</strong> sem gastar tokens.
        </div>
      ` : ''}

      <!-- PASSO 1: PRÉ-ANÁLISE OFF-LINE DE PDFs DIVIDIDOS EM PARTES (RECOLHÍVEL) -->
      <div style="display:flex;flex-direction:column;gap:7px;">
        <button type="button" class="lib-ai-step-head" id="lib-toggle-step1">
          <span>1 · Agrupar PDFs divididos <span class="lib-ocr-a-badge lib-ocr-a-badge--green">sem IA · 0 tokens</span>${isSplitRunning ? ` • ${splitPct}%` : ''}</span>
          <span class="lib-ai-step-chevron">${state.step1Open ? '▾' : '▸'}</span>
        </button>

        ${state.step1Open ? `
          <div style="font-size:12.1px;color:var(--text-muted);line-height:1.42;">
            ${splitSummaryLine}
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--text-muted);cursor:pointer;">
              <input type="checkbox" id="lib-split-overwrite-ai" ${state.overwriteAiSplitParts ? 'checked' : ''} ${anyRunning ? 'disabled' : ''} />
              <span>Sobrescrever partes já marcadas como IA (conserta partes erradas)</span>
            </label>

            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${!anyRunning && snap.clustersFound > 0 ? `
                <button type="button" class="lib-btn lib-btn--sm" id="lib-split-clear-btn" title="Limpa apenas o mapa salvo de PDFs divididos">
                  Limpar mapa
                </button>
              ` : ''}
              ${isSplitRunning ? `
                <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-split-minimize-btn">Continuar em 2º plano</button>
                ${isSplitPaused ? `
                  <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-split-resume-btn">Retomar</button>
                ` : `
                  <button type="button" class="lib-btn lib-btn--sm" id="lib-split-pause-btn">Pausar</button>
                `}
                <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-split-stop-btn">Parar</button>
              ` : `
                <button
                  type="button"
                  class="lib-btn lib-btn--soft lib-btn--sm"
                  id="lib-split-start-btn"
                  ${(isBatchRunning || totalBooks <= 0) ? 'disabled' : ''}
                >
                  ${snap.lastRunAt > 0 ? 'Agrupar de novo' : 'Agrupar agora'}
                </button>
              `}
            </div>
          </div>

          ${(isSplitRunning || sj.statusMsg) ? `
            <div class="lib-ai-progress-box">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.3px;">
                <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">[Off-line] ${escapeHtml(sj.statusMsg || '')}</strong>
                ${splitProgressCountLabel ? `<span style="flex-shrink:0;">${splitProgressCountLabel}</span>` : ''}
              </div>
              ${sj.target > 0 ? `
                <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
                  <div class="lib-shelf-progress-fill" style="width:${splitPct}%;"></div>
                </div>
              ` : ''}
              ${sj.currentTitle ? `<div style="font-size:12px;color:var(--text-muted);margin-top:5px;">Atual: ${escapeHtml(sj.currentTitle)}</div>` : ''}
              ${sj.recentLogs && sj.recentLogs.length ? `
                <div class="lib-ai-log-strip">
                  ${sj.recentLogs.slice(0, 4).map((lg) => `<div class="lib-ai-log-line${lg.err ? ' is-err' : ''}">${escapeHtml(lg.text)}</div>`).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}
        ` : ''}
      </div>

      <!-- PASSO 2: METADADOS IA (RECOLHÍVEL) -->
      <div style="border-top:1px solid var(--border);margin-top:9px;padding-top:9px;">
        <button type="button" class="lib-ai-step-head" id="lib-toggle-step2" style="margin-bottom:${state.step2Open ? '7px' : '0'};">
          <span>2 · Preencher os dados com IA <span class="lib-ocr-a-badge lib-ocr-a-badge--amber">gasta o limite do dia</span>${isBatchRunning ? ` • ${batchPct}%` : (state.autopilot && state.autopilot.enabled ? ' • preenchendo sozinho' : '')}</span>
          <span class="lib-ai-step-chevron">${state.step2Open ? '▾' : '▸'}</span>
        </button>

        ${state.step2Open ? `
          ${(() => {
            const ap = state.autopilot || getLibraryAiAutopilotState();
            const q = ap.quota || { dailyLimit: 500, usedToday: 0, morningCap: 250, dayCap95: 475, usedPct: 0 };
            const isApOn = Boolean(ap.enabled);
            const isYielding = ap.phase === 'yielding_external' && ap.yieldRemainingMs > 0;
            return `
              <div class="lib-ai-progress-box" style="margin-bottom:10px;border-color:${isApOn ? 'var(--accent)' : 'var(--border)'};">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <div style="min-width:0;flex:1 1 220px;">
                    <div style="font-size:12.8px;font-weight:700;color:var(--text-main);">
                      Preencher sozinho durante o dia <span class="lib-ocr-a-badge ${isApOn ? 'lib-ocr-a-badge--blue' : 'lib-ocr-a-badge--grey'}">${isApOn ? 'ativado' : 'desativado'}</span>
                    </div>
                    <div style="font-size:11.9px;color:var(--text-muted);line-height:1.4;margin-top:2px;">
                      Até ${formatNumber(q.morningCap)} livros até 12:00 e até ${formatNumber(q.dayCap95)} até 23:00, dentro do limite de ${formatNumber(q.dailyLimit)}/dia. Pausa 10 min se outra aplicação usar a mesma IA.
                    </div>
                  </div>
                  <div style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0;">
                    ${isApOn ? `
                      <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-ai-autopilot-toggle">
                        Desativar
                      </button>
                    ` : `
                      <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-ai-autopilot-toggle" ${(!hasKey || isSplitRunning) ? 'disabled' : ''}>
                        Ativar
                      </button>
                    `}
                  </div>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:11.8px;color:var(--text-muted);font-variant-numeric:tabular-nums;">
                  <span>Uso hoje (${ap.activeInstance === 'pro' ? 'Pro' : 'Free'}): <strong>${formatNumber(q.usedToday)}/${formatNumber(q.dailyLimit)}</strong> (${q.usedPct}%) • Organizados hoje: <strong>${formatNumber(ap.okToday || 0)}</strong>${(ap.propagatedToday || 0) > 0 ? ` (+${formatNumber(ap.propagatedToday)} partes)` : ''}</span>
                </div>
                ${isApOn && ap.statusMsg ? `
                  <div style="margin-top:6px;font-size:12px;color:${isYielding ? 'var(--accent)' : 'var(--text-main)'};font-weight:${isYielding ? '600' : '500'};">
                    ${escapeHtml(ap.statusMsg)}
                  </div>
                ` : ''}
                ${isApOn && ap.recentLogs && ap.recentLogs.length ? `
                  <div class="lib-ai-log-strip" style="margin-top:6px;">
                    ${ap.recentLogs.slice(0, 3).map((lg) => `<div class="lib-ai-log-line${lg.err ? ' is-err' : ''}">${escapeHtml(lg.text)}</div>`).join('')}
                  </div>
                ` : ''}
              </div>
            `;
          })()}

          <div class="lib-ai-ctrl-grid">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ai-scope-sel">Quais livros</label>
              <select class="lib-ai-select" id="lib-ai-scope-sel" ${anyRunning ? 'disabled' : ''}>
                <option value="pending"${state.batchScope === 'pending' ? ' selected' : ''}>Somente pendentes (${formatNumber(pendingTotal)})</option>
                <option value="ai"${state.batchScope === 'ai' ? ' selected' : ''}>Refazer já analisados pela IA (${formatNumber(aiTotal)})</option>
                <option value="pending_and_ai"${state.batchScope === 'pending_and_ai' ? ' selected' : ''}>Pendentes + Refazer IA (${formatNumber(pendingTotal + aiTotal)})</option>
                <option value="split_masters"${state.batchScope === 'split_masters' ? ' selected' : ''}>Somente matrizes de PDFs divididos (${formatNumber(splitMastersCount)})</option>
                <option value="all"${state.batchScope === 'all' ? ' selected' : ''}>Refazer todos os livros (${formatNumber(totalBooks)})</option>
              </select>
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-ai-limit-inp">Quantos livros de cada vez <span style="font-weight:400;">(a escolha fica salva)</span></label>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <input
                  type="number"
                  min="1"
                  max="100"
                  class="lib-search-input"
                  id="lib-ai-limit-inp"
                  value="${state.batchLimit}"
                  style="width:74px;min-height:32px;"
                  ${anyRunning ? 'disabled' : ''}
                />
                ${presets.map((p) => `
                  <button type="button" class="lib-chip${state.batchLimit === p ? ' is-active' : ''}" data-ai-preset="${p}" ${anyRunning ? 'disabled' : ''}>${p}</button>
                `).join('')}
              </div>
            </div>

            <details class="lib-ocr-e1-how" style="grid-column:1/-1;">
              <summary>Mais opções — modelo, página e refazer</summary>
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ai-model-sel">Modelo IA e ler até a página</label>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <select class="lib-ai-select" id="lib-ai-model-sel" style="flex:1 1 170px;" ${anyRunning ? 'disabled' : ''}>
                  ${FREE_TIER_MODELS.map((m) => `
                    <option value="${escapeHtml(m.id)}"${state.modelId === m.id ? ' selected' : ''}>${escapeHtml(m.label)}</option>
                  `).join('')}
                </select>
                <select class="lib-ai-select" id="lib-ai-pages-sel" style="width:128px;" ${anyRunning ? 'disabled' : ''}>
                  ${[2, 3, 4, 5, 6, 7].map((n) => `
                    <option value="${n}"${state.maxPages === n ? ' selected' : ''}>Até pág. ${n}</option>
                  `).join('')}
                </select>
              </div>
            </div>
            <p style="font-size:12px;color:var(--text-muted);margin:6px 0 0;">
              Refazer já organizados: escolha em “Quais livros” acima.
              Deixar todos pendentes de novo: botão ao lado de preencher.
              A classificação Pessoal nunca é alterada.</p>
            </details>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;">
            <span style="font-size:12.1px;color:var(--text-muted);line-height:1.4;">
              Antes de catalogar, o sistema verifica automaticamente <strong>PDFs divididos artificialmente na mesma pasta</strong>, envia só a parte com capa à IA e herda os dados nas demais partes sem gastar tokens. <strong>Volumes/tomos de fábrica</strong> são tratados individualmente, e o final do livro só é lido como exceção se faltar informação no início. A classificação <strong>Pessoal</strong> nunca é alterada.
            </span>

            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;flex-shrink:0;">
              ${isBatchRunning ? `
                <button type="button" class="lib-btn lib-btn--soft" id="lib-ai-minimize-btn" title="Fecha esta janela e mantém a estrela da IA trabalhando no topo">
                  Continuar em 2º plano
                </button>
                ${isBatchPaused ? `
                  <button type="button" class="lib-btn lib-btn--primary" id="lib-ai-resume-btn">Retomar</button>
                ` : `
                  <button type="button" class="lib-btn" id="lib-ai-pause-btn">Pausar</button>
                `}
                <button type="button" class="lib-btn lib-btn--danger" id="lib-ai-stop-btn">Parar</button>
              ` : `
                ${(aiTotal + (Number(s.humanOrganizedCount) || 0)) > 0 ? `
                  <button
                    type="button"
                    class="lib-btn lib-btn--soft"
                    id="lib-ai-reset-all-pending-btn"
                    ${isSplitRunning ? 'disabled' : ''}
                    title="Volta os livros já organizados para a fila de pendentes sem apagar dados nem alterar Pessoal"
                  >
                    <span>Deixar todos pendentes de novo</span>
                  </button>
                ` : ''}
                <button
                  type="button"
                  class="lib-btn lib-btn--primary"
                  id="lib-ai-start-btn"
                  ${(!hasKey || isSplitRunning || scopeCount <= 0) ? 'disabled' : ''}
                >
                  ${renderUiIcon('geminiAi', { size: 15 })}
                  <span>${escapeHtml(buildBatchStartLabel(state.batchScope, state.batchLimit, state.personalFilter))}</span>
                </button>
              `}
            </div>
          </div>

          ${(isBatchRunning || b.statusMsg) ? `
            <div class="lib-ai-progress-box">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;">
                <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${isBatchRunning ? `[${b.activeInstance === 'pro' ? 'Pro' : 'Free'}] ` : ''}${escapeHtml(b.statusMsg || '')}
                </strong>
                ${b.target > 0 ? `<span style="flex-shrink:0;">${b.done}/${b.target} (${batchPct}%)</span>` : ''}
              </div>
              ${b.target > 0 ? `
                <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
                  <div class="lib-shelf-progress-fill" style="width:${batchPct}%;"></div>
                </div>
              ` : ''}
              ${b.currentTitle ? `<div style="font-size:12px;color:var(--text-muted);margin-top:5px;">Atual: ${escapeHtml(b.currentTitle)}</div>` : ''}
              ${b.recentLogs && b.recentLogs.length ? `
                <div class="lib-ai-log-strip">
                  ${b.recentLogs.slice(0, 4).map((lg) => `<div class="lib-ai-log-line${lg.err ? ' is-err' : ''}">${escapeHtml(lg.text)}</div>`).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}
        ` : ''}
      </div>
    `;

    // Recolher/expandir Passo 1 e Passo 2
    controlsEl.querySelector('#lib-toggle-step1')?.addEventListener('click', () => {
      state.step1Open = !state.step1Open;
      renderControls();
    });
    controlsEl.querySelector('#lib-toggle-step2')?.addEventListener('click', () => {
      state.step2Open = !state.step2Open;
      renderControls();
    });

    // Eventos Passo 1 — Pré-análise Off-line
    controlsEl.querySelector('#lib-split-overwrite-ai')?.addEventListener('change', (ev) => {
      state.overwriteAiSplitParts = Boolean(ev.target.checked);
    });

    controlsEl.querySelector('#lib-split-start-btn')?.addEventListener('click', () => {
      startOfflineSplitPdfPreAnalysis({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        overwriteAiParts: state.overwriteAiSplitParts
      });
    });

    controlsEl.querySelector('#lib-split-clear-btn')?.addEventListener('click', () => {
      clearSplitPdfAnalysisCache();
      state.splitSnap = getSplitPdfAnalysisSnapshot();
      onToast('Mapa off-line de PDFs divididos limpo.');
      renderControls();
      renderList({ preserveScrollTop: metaPaneEl ? metaPaneEl.scrollTop : 0 });
    });

    controlsEl.querySelector('#lib-split-minimize-btn')?.addEventListener('click', closeKeepingBackground);
    controlsEl.querySelector('#lib-split-pause-btn')?.addEventListener('click', () => {
      pauseSplitPdfJob();
      onToast('Pré-análise off-line pausada.');
    });
    controlsEl.querySelector('#lib-split-resume-btn')?.addEventListener('click', () => {
      resumeSplitPdfJob();
      onToast('Pré-análise off-line retomada.');
    });
    controlsEl.querySelector('#lib-split-stop-btn')?.addEventListener('click', () => {
      stopSplitPdfJob();
      refreshOrganizer({ keepScroll: true });
    });

    // Eventos Passo 2 — Metadados IA
    controlsEl.querySelector('#lib-ai-scope-sel')?.addEventListener('change', (ev) => {
      state.batchScope = ev.target.value || 'pending';
      renderControls();
    });

    controlsEl.querySelector('#lib-ai-limit-inp')?.addEventListener('change', (ev) => {
      const val = Math.max(1, Math.min(100, Math.round(Number(ev.target.value) || 10)));
      state.batchLimit = val;
      updateLibraryPrefs({ aiBatchLimit: val });
      renderControls();
    });

    controlsEl.querySelectorAll('[data-ai-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.getAttribute('data-ai-preset')) || 10;
        state.batchLimit = val;
        updateLibraryPrefs({ aiBatchLimit: val });
        renderControls();
      });
    });

    controlsEl.querySelector('#lib-ai-autopilot-toggle')?.addEventListener('click', () => {
      const cur = state.autopilot || getLibraryAiAutopilotState();
      if (cur.enabled) {
        disableLibraryAiAutopilot();
        onToast('Trabalho contínuo automático desativado.');
      } else {
        const started = enableLibraryAiAutopilot({
          modelId: state.modelId,
          maxPages: state.maxPages,
          personalFilter: state.personalFilter
        });
        if (started) {
          onToast('Trabalho contínuo automático ativado (50% até 12h • 95% até 23h • pausa 10 min ao usar outra IA).');
        }
      }
    });

    controlsEl.querySelector('#lib-ai-model-sel')?.addEventListener('change', (ev) => {
      state.modelId = ev.target.value || 'gemini-3.5-flash-lite';
      updateLibraryPrefs({ aiModelId: state.modelId });
      updateLibraryAiAutopilotOptions({ modelId: state.modelId });
    });

    controlsEl.querySelector('#lib-ai-pages-sel')?.addEventListener('change', (ev) => {
      state.maxPages = Math.max(1, Math.min(7, Number(ev.target.value) || 7));
      updateLibraryPrefs({ aiMaxPages: state.maxPages });
      updateLibraryAiAutopilotOptions({ maxPages: state.maxPages });
      renderControls();
    });

    controlsEl.querySelector('#lib-ai-reset-all-pending-btn')?.addEventListener('click', () => {
      if (anyRunning) return;
      openLibraryResetPendingDialog({
        hostEl: subdialogHostEl,
        aiCount: aiTotal,
        humanCount: Number(s.humanOrganizedCount) || 0,
        personalFilter: state.personalFilter,
        onToast,
        onDone: async (count) => {
          if (count > 0) {
            state.dirty = true;
            state.batchScope = 'pending';
            state.tab = 'pending';
          }
          await refreshOrganizer({ keepScroll: false });
        }
      });
    });

    controlsEl.querySelector('#lib-ai-start-btn')?.addEventListener('click', async () => {
      if (!hasGeminiApiKey()) {
        onToast('Configure sua chave em Configurações → IA antes de iniciar.');
        return;
      }
      if (state.batchScope === 'all') {
        const ok = window.confirm(
          'Este modo também pode reanalisar livros marcados como "Humano". Deseja continuar? (Para manter suas revisões manuais intactas, escolha "Refazer já analisados pela IA".)'
        );
        if (!ok) return;
      }
      await startLibraryAiBatch({
        limit: state.batchLimit,
        maxPages: state.maxPages,
        modelId: state.modelId,
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        scope: state.batchScope
      });
    });

    controlsEl.querySelector('#lib-ai-minimize-btn')?.addEventListener('click', closeKeepingBackground);
    controlsEl.querySelector('#lib-ai-pause-btn')?.addEventListener('click', () => {
      pauseLibraryAiBatch();
      onToast('Varredura pausada. Você pode retomar aqui ou pelo ícone da IA no topo.');
    });
    controlsEl.querySelector('#lib-ai-resume-btn')?.addEventListener('click', () => {
      resumeLibraryAiBatch();
      onToast('Varredura retomada.');
    });
    controlsEl.querySelector('#lib-ai-stop-btn')?.addEventListener('click', () => {
      stopLibraryAiBatch();
      refreshOrganizer({ keepScroll: true });
    });

    if (metaPaneEl && keepPaneScroll > 0) {
      metaPaneEl.scrollTop = keepPaneScroll;
    }
  }

  function renderTabs() {
    if (!tabsEl) return;
    const s = state.summary || {};
    const tabs = [
      { id: 'pending', label: `Faltam (${formatNumber(s.pendingMetaCount || 0)})` },
      { id: 'ai', label: `IA (${formatNumber(s.aiOrganizedCount || 0)})` },
      { id: 'human', label: `Humano (${formatNumber(s.humanOrganizedCount || 0)})` },
      { id: 'organized', label: `Organizados (${formatNumber(s.organizedCount || 0)})` }
    ];

    tabsEl.innerHTML = tabs.map((t) => `
      <button type="button" class="lib-chip${state.tab === t.id ? ' is-active' : ''}" data-ai-tab="${t.id}">
        ${t.label}
      </button>
    `).join('');

    tabsEl.querySelectorAll('[data-ai-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ai-tab') || 'pending';
        if (next === state.tab) return;
        state.tab = next;
        renderTabs();
        loadList({ append: false, resetScroll: false });
      });
    });
  }

  function syncPersonalSelect() {
    if (!personalSelectEl) return;
    const groups = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];
    const curVal = state.personalFilter;
    personalSelectEl.innerHTML = [
      '<option value="">Toda classificação Pessoal</option>',
      ...groups.map((g) => `<option value="${escapeHtml(g.path)}"${curVal === g.path ? ' selected' : ''}>${escapeHtml(g.path)} (${g.totalCount})</option>`)
    ].join('');
  }

  function renderList({ preserveScrollTop = null } = {}) {
    if (!listEl) return;

    if (!state.books.length) {
      if (state.loadingList) {
        listEl.innerHTML = '<div class="lib-empty-card"><p>Carregando lista...</p></div>';
      } else if (state.tab === 'pending') {
        listEl.innerHTML = '<div class="lib-empty-card"><h3>Nenhum livro pendente neste filtro</h3><p>Todos os livros desta seleção já foram organizados. Para corrigir livros feitos pela IA antes, escolha "Refazer já analisados pela IA" acima ou abra a aba "IA".</p></div>';
      } else {
        listEl.innerHTML = '<div class="lib-empty-card"><p>Nenhum livro encontrado nesta lista com os filtros atuais.</p></div>';
      }
      return;
    }

    const hasKey = hasGeminiApiKey();
    const anyJobRunning = Boolean((state.batch && state.batch.running) || (state.splitJob && state.splitJob.running));

    const rowsHtml = state.books.map((b, idx) => {
      const isBusy = state.singleBusyId === b.id;
      const yearLabel = formatLibraryPubYear(b.pubYear);
      const splitBadge = renderSplitRoleBadge(b.id);
      const metaChips = [
        b.author ? `Autor: ${b.author}` : 'Autor: —',
        b.bookGenre ? `Gênero: ${b.bookGenre}` : '',
        b.subject ? `Assunto: ${b.subject}` : '',
        b.publisher ? `Ed.: ${b.publisher}` : '',
        yearLabel ? `Ano: ${yearLabel}` : '',
        b.categoryPath ? `Pessoal: ${b.categoryPath}` : ''
      ].filter(Boolean);

      return `
        <div class="lib-ai-row">
          <div class="lib-ai-row-main">
            <div class="lib-ai-row-head">
              ${renderOriginBadge(b.metaSource)}
              ${splitBadge}
              <span class="lib-ai-row-title">${escapeHtml(b.title)}</span>
              <span class="lib-ai-fmt-tag">${escapeHtml((b.format || '').toUpperCase())}</span>
            </div>
            <div class="lib-ai-row-meta">
              ${metaChips.map((m) => `<span>${escapeHtml(m)}</span>`).join(' <span style="opacity:0.45;">•</span> ')}
            </div>
            ${b.metaAiNote ? `<div class="lib-ai-row-note">${escapeHtml(b.metaAiNote)}</div>` : ''}
          </div>

          <div class="lib-ai-row-actions">
            ${b.metaSource === 'ai' ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ai-confirm-idx="${idx}" ${anyJobRunning || isBusy ? 'disabled' : ''} title="Confirmar que os dados estão corretos (marca como Humano)">
                &#10003; Confirmar
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--sm" data-ai-run-one-idx="${idx}" ${(!hasKey || anyJobRunning || isBusy) ? 'disabled' : ''} title="Ler metadados e páginas iniciais (até pág. ${state.maxPages}) com a IA">
              ${isBusy ? 'Lendo...' : (b.metaSource ? 'Reanalisar IA' : 'Analisar IA')}
            </button>
            <button type="button" class="lib-btn lib-btn--sm" data-ai-edit-idx="${idx}" ${anyJobRunning || isBusy ? 'disabled' : ''}>
              Editar
            </button>
            ${typeof onOpenBook === 'function' ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ai-open-idx="${idx}" title="Abrir documento para conferir">
                Abrir
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    const remaining = Math.max(0, state.totalMatched - state.books.length);
    const loadMoreHtml = remaining > 0
      ? buildAutoLoadSentinelHtml({
          id: 'lib-ai-load-more',
          text: state.loadingList ? 'Carregando mais livros...' : `Carregando mais livros (${formatNumber(remaining)} restantes)...`
        })
      : '';

    listEl.innerHTML = `${rowsHtml}${loadMoreHtml}`;
    if (typeof preserveScrollTop === 'number' && metaPaneEl) {
      metaPaneEl.scrollTop = preserveScrollTop;
    }
    if (remaining > 0 && !state.loadingList) {
      bindAutoLoadSentinel(listEl, '#lib-ai-load-more', () => {
        if (!destroyed && !state.loadingList && state.books.length < state.totalMatched) {
          loadList({ append: true, resetScroll: false });
        }
      }, { root: metaPaneEl || undefined });
    }
  }

  // ==========================================================================
  // CONSULTAS E SINCRONIA AO VIVO COM OS MOTORES DE SEGUNDO PLANO
  // ==========================================================================

  async function loadList({ append = false, resetScroll = false } = {}) {
    if (destroyed) return;
    if (append && state.loadingList) return;
    const seq = ++state.listSeq;
    state.loadingList = true;
    const prevTop = (!resetScroll && metaPaneEl) ? metaPaneEl.scrollTop : 0;

    try {
      const sortBy = state.tab === 'pending' ? 'pending_priority' : 'meta_updated';
      const res = await queryLibraryBooks({
        tab: 'all',
        categoryPath: state.personalFilter,
        includeSubgroups: true,
        query: state.searchQuery,
        sortBy,
        metaStatus: state.tab,
        limit: PAGE_SIZE,
        offset: append ? state.books.length : 0
      });
      if (destroyed || seq !== state.listSeq) return;
      const items = Array.isArray(res && res.items) ? res.items : [];
      state.totalMatched = Number(res && res.total) || items.length;
      state.books = append ? [...state.books, ...items] : items;
    } catch (err) {
      if (destroyed || seq !== state.listSeq) return;
      appLogger.error('LIBRARY_AI', 'Erro ao consultar fila do Organizador IA', err);
      onToast((err && err.message) || 'Erro ao carregar livros.');
    } finally {
      if (!destroyed && seq === state.listSeq) {
        state.loadingList = false;
        renderList({ preserveScrollTop: resetScroll ? 0 : prevTop });
      }
    }
  }

  async function refreshOrganizer({ keepScroll = true } = {}) {
    if (destroyed) return;
    try {
      state.splitSnap = getSplitPdfAnalysisSnapshot();
      state.summary = await getLibrarySummary({ force: true });
      if (destroyed) return;
      renderStats();
      renderControls();
      renderTabs();
      syncPersonalSelect();
      await loadList({ append: false, resetScroll: !keepScroll });
    } catch (err) {
      appLogger.error('LIBRARY_AI', 'Erro ao atualizar resumo do Organizador IA', err);
    }
  }

  async function runSingleBookAi(book) {
    const anyRunning = Boolean((state.batch && state.batch.running) || (state.splitJob && state.splitJob.running));
    if (!book || anyRunning || state.singleBusyId) return;
    if (!hasGeminiApiKey()) {
      onToast('Configure sua chave em Configurações → IA antes de usar a IA.');
      return;
    }

    state.singleBusyId = book.id;
    renderList({ preserveScrollTop: metaPaneEl ? metaPaneEl.scrollTop : 0 });
    try {
      const r = await analyzeSingleBookWithAi(book, {
        modelId: state.modelId,
        maxPages: state.maxPages,
        propagateToSplitParts: true,
        allowOfflineSplitInherit: true
      });
      state.singleSessionTokens += Number(r.tokensUsed) || 0;
      state.dirty = true;
      const instTag = r.inheritedOffline
        ? 'Off-line (matriz)'
        : (r.instance === 'pro' ? 'Pro' : 'Free');
      const yearToast = formatLibraryPubYear(r.updated.pubYear);
      const partsTag = r.propagatedParts > 0 ? ` • +${r.propagatedParts} parte(s) atualizada(s)` : '';
      const detailToast = [r.updated.author || r.updated.title, yearToast].filter(Boolean).join(' • ');
      onToast(`Organizado [${instTag}]: ${detailToast}${partsTag}`);
    } catch (err) {
      onToast((err && err.message) || 'Falha ao analisar este livro com a IA.');
    } finally {
      state.singleBusyId = 0;
      if (!destroyed) {
        await refreshOrganizer({ keepScroll: true });
      }
    }
  }

  unsubBatch = subscribeLibraryAiBatch((nextBatch) => {
    if (destroyed) return;
    const prevRunning = wasBatchRunning;
    const doneAdvanced = nextBatch.done !== lastBatchDone;
    state.batch = nextBatch;
    lastBatchDone = nextBatch.done;
    wasBatchRunning = Boolean(nextBatch.running);

    if (doneAdvanced && nextBatch.done > 0) {
      state.dirty = true;
      getLibrarySummary({ force: true })
        .then((sum) => {
          if (destroyed) return;
          state.summary = sum;
          renderStats();
          renderTabs();
        })
        .catch(() => {});
    }

    renderModeBar();
    renderControls();
    syncOrganizerTabPinState();

    if (prevRunning && !nextBatch.running) {
      refreshOrganizer({ keepScroll: true });
    } else if (prevRunning !== Boolean(nextBatch.running)) {
      renderList({ preserveScrollTop: metaPaneEl ? metaPaneEl.scrollTop : 0 });
    }
  });

  unsubAutopilot = subscribeLibraryAiAutopilot((nextAp) => {
    if (destroyed) return;
    const okAdvanced = nextAp.okToday !== lastAutopilotOk;
    state.autopilot = nextAp;
    lastAutopilotOk = nextAp.okToday;

    if (okAdvanced && nextAp.okToday > 0) {
      state.dirty = true;
      getLibrarySummary({ force: true })
        .then((sum) => {
          if (destroyed) return;
          state.summary = sum;
          renderStats();
          renderTabs();
        })
        .catch(() => {});
    }

    renderModeBar();
    renderControls();
  });

  unsubSplitJob = subscribeSplitPdfJob((nextSplit) => {
    if (destroyed) return;
    const prevRun = wasSplitRunning;
    state.splitJob = nextSplit;
    wasSplitRunning = Boolean(nextSplit.running);
    state.splitSnap = getSplitPdfAnalysisSnapshot();

    renderModeBar();
    renderControls();
    syncOrganizerTabPinState();

    if (prevRun && !nextSplit.running) {
      state.dirty = true;
      refreshOrganizer({ keepScroll: true });
    } else if (prevRun !== Boolean(nextSplit.running)) {
      renderList({ preserveScrollTop: metaPaneEl ? metaPaneEl.scrollTop : 0 });
    }
  });

  unsubOcrJob = subscribePdfOcrAuditJob((nextJob) => {
    if (destroyed) return;
    state.ocrJob = nextJob;
    renderModeBar();
    syncOrganizerTabPinState();
  });

  // ==========================================================================
  // EVENTOS DA LISTA, ROLAGEM INFINITA NO PAINEL INTEIRO E FILTROS
  // ==========================================================================

  metaPaneEl?.addEventListener('scroll', () => {
    if (destroyed || state.loadingList || !metaPaneEl) return;
    if (state.books.length >= state.totalMatched) return;
    const distBottom = metaPaneEl.scrollHeight - (metaPaneEl.scrollTop + metaPaneEl.clientHeight);
    if (distBottom < 320) {
      loadList({ append: true, resetScroll: false });
    }
  }, { passive: true });

  searchInpEl?.addEventListener('input', () => {
    state.searchQuery = searchInpEl.value || '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      loadList({ append: false, resetScroll: false });
    }, 180);
  });

  personalSelectEl?.addEventListener('change', () => {
    state.personalFilter = personalSelectEl.value || '';
    renderControls();
    loadList({ append: false, resetScroll: false });
  });

  listEl?.addEventListener('click', async (ev) => {
    const confirmBtn = ev.target.closest('[data-ai-confirm-idx]');
    if (confirmBtn) {
      const idx = Number(confirmBtn.getAttribute('data-ai-confirm-idx'));
      const b = state.books[idx];
      if (!b) return;
      await updateLibraryBookMeta(b.id, { metaSource: 'human' });
      state.dirty = true;
      onToast('Confirmado e marcado como Humano.');
      await refreshOrganizer({ keepScroll: true });
      return;
    }

    const runOneBtn = ev.target.closest('[data-ai-run-one-idx]');
    if (runOneBtn) {
      const idx = Number(runOneBtn.getAttribute('data-ai-run-one-idx'));
      const b = state.books[idx];
      if (b) runSingleBookAi(b);
      return;
    }

    const editBtn = ev.target.closest('[data-ai-edit-idx]');
    if (editBtn) {
      const idx = Number(editBtn.getAttribute('data-ai-edit-idx'));
      const b = state.books[idx];
      if (b) {
        openLibraryManualReviewDialog({
          hostEl: subdialogHostEl,
          book: b,
          allPersonalGroups: (state.summary && state.summary.groups) || [],
          onToast,
          onSaved: async () => {
            state.dirty = true;
            await refreshOrganizer({ keepScroll: true });
          }
        });
      }
      return;
    }

    const openBtn = ev.target.closest('[data-ai-open-idx]');
    if (openBtn) {
      const idx = Number(openBtn.getAttribute('data-ai-open-idx'));
      const b = state.books[idx];
      if (b && typeof onOpenBook === 'function') {
        openBookForCheckKeepingOrganizer(b);
      }
      return;
    }

    const moreBtn = ev.target.closest('#lib-ai-load-more');
    if (moreBtn) {
      loadList({ append: true, resetScroll: false });
    }
  });

  await refreshOrganizer({ keepScroll: false });
  applyActiveMode();
}

// FIM library-ai-organizer.js
