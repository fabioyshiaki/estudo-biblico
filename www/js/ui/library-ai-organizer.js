/**
 * Interface do Organizador da Biblioteca (v6.2 — Metadados IA + Auditoria OCR & PDFs Off-line).
 * - Modo 1 ("Metadados IA"): delega varredura em ondas progressivas, Dual-Instance (Pro + Free),
 *   ritmo RPM, segundo plano e regras automáticas (Anônimo, Sem editora, Sem data e título
 *   pelo conteúdo para nomes genéricos) para `library-ai-engine.js` + `ai-background-controller.js`.
 * - Modo 2 ("Auditoria OCR & PDFs"): delega varredura off-line (0 tokens IA), OCR local em lote,
 *   separação de páginas duplas e fila "Enviar para IA" para `library-ocr-audit-view.js`.
 * - Permite minimizar/fechar a janela mantendo qualquer tarefa ativa rodando em segundo plano
 *   com o ícone da IA pulsando na barra superior (#btn-ai-quick-top).
 * - Exibe etiquetas exclusivas "IA", "Humano" e "Pendente" somente dentro desta tela.
 */

import { appLogger } from '../core/logger.js';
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
import { openLibraryManualReviewDialog } from './library-ai-dialogs.js';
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

function renderOriginBadge(metaSource) {
  if (metaSource === 'ai') {
    return '<span class="lib-src-badge lib-src-badge--ai" title="Organizado pela IA — revise e confirme se estiver correto">IA</span>';
  }
  if (metaSource === 'human') {
    return '<span class="lib-src-badge lib-src-badge--human" title="Organizado ou conferido manualmente por você">Humano</span>';
  }
  return '<span class="lib-src-badge lib-src-badge--pending">Pendente</span>';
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

  const prefs = getLibraryPrefs();
  const initialBatch = getLibraryAiBatchState();
  const initialOcrJob = getPdfOcrAuditJobState();

  let resolvedMode = 'metadata';
  if (initialMode === 'ocr_audit' || initialMode === 'metadata') {
    resolvedMode = initialMode;
  } else if (initialOcrJob.running && !initialBatch.running) {
    resolvedMode = 'ocr_audit';
  }

  const state = {
    mode: resolvedMode, // 'metadata' | 'ocr_audit'
    tab: 'pending',     // 'pending' | 'organized' | 'ai' | 'human'
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    batchLimit: Math.max(1, Math.min(100, Number(prefs.aiBatchLimit) || 10)),
    maxPages: Math.max(1, Math.min(7, Number(prefs.aiMaxPages) || 7)),
    modelId: prefs.aiModelId || 'gemini-3.5-flash-lite',
    summary: null,
    books: [],
    totalMatched: 0,
    loadingList: false,
    listSeq: 0,
    singleBusyId: 0,
    singleSessionTokens: 0,
    batch: initialBatch,
    ocrJob: initialOcrJob,
    dirty: false
  };

  let destroyed = false;
  let searchTimer = null;
  let lastBatchDone = state.batch.done;
  let wasBatchRunning = state.batch.running;
  let unsubBatch = null;
  let unsubOcrJob = null;
  let ocrAuditCtrl = null;
  let ocrMountedModelId = '';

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

        <div id="lib-ai-meta-pane" style="display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;overflow:hidden;">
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

        <div id="lib-ai-ocr-pane" style="display:none;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;overflow:hidden;"></div>
      </div>
    </div>
    <div id="lib-ai-subdialog-host"></div>
  `;

  document.body.appendChild(backdrop);

  const modeBarEl = backdrop.querySelector('#lib-ai-mode-bar');
  const metaPaneEl = backdrop.querySelector('#lib-ai-meta-pane');
  const ocrPaneEl = backdrop.querySelector('#lib-ai-ocr-pane');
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

  function closeKeepingBackground() {
    const metaRunning = Boolean(state.batch && state.batch.running);
    const ocrRunning = Boolean(state.ocrJob && state.ocrJob.running);
    closeLibraryAiOrganizerModal();
    if (metaRunning) {
      onToast('Organizador IA continua em segundo plano. Toque na estrela pulsante no topo para pausar ou parar.');
    } else if (ocrRunning) {
      onToast('Auditoria/OCR de PDFs continua em segundo plano. Acompanhe na estrela do topo ou na notificação.');
    }
  }

  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape') return;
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
  // SELETOR DE MODO (METADADOS IA × AUDITORIA OCR & PDFs OFF-LINE)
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
        ? (book) => {
            closeKeepingBackground();
            onOpenBook(book);
          }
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
      ocrPaneEl.style.display = 'flex';
      ensureOcrAuditMounted();
    } else {
      ocrPaneEl.style.display = 'none';
      metaPaneEl.style.display = 'flex';
    }
    renderModeBar();
  }

  function renderModeBar() {
    if (!modeBarEl) return;
    const metaBusyTag = state.batch && state.batch.running ? ' • rodando' : '';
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
  // RENDERIZAÇÃO: ESTATÍSTICAS, CONTROLES DE LOTE/SEGUNDO PLANO E ABAS (METADADOS IA)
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

    statsEl.innerHTML = `
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Faltam preencher</span>
        <strong class="lib-ai-stat-val">${formatNumber(pending)}</strong>
        <span class="lib-ai-stat-sub">de ${formatNumber(total)} livros • ${escapeHtml(instBadge)}</span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Organizados (${pct}%)</span>
        <strong class="lib-ai-stat-val">${formatNumber(organized)}</strong>
        <span class="lib-ai-stat-sub">
          <span class="lib-src-badge lib-src-badge--ai">IA ${formatNumber(aiCnt)}</span>
          <span class="lib-src-badge lib-src-badge--human">Humano ${formatNumber(humanCnt)}</span>
        </span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Campos preenchidos</span>
        <strong class="lib-ai-stat-val" style="font-size:12.4px;">
          Autor ${formatNumber(s.withAuthorCount || 0)} • Gên. ${formatNumber(s.withGenreCount || 0)} • Ass. ${formatNumber(s.withSubjectCount || 0)} • Ed. ${formatNumber(s.withPublisherCount || 0)} • Ano ${formatNumber(s.withYearCount || 0)}
        </strong>
        <span class="lib-ai-stat-sub">Tokens hoje: ${formatNumber(daily.totalTokens || 0)}${sessionTok > 0 ? ` • Lote: ${formatNumber(sessionTok)}` : ''}</span>
      </div>
    `;
  }

  function renderControls() {
    if (!controlsEl) return;
    const hasKey = hasGeminiApiKey();
    const s = state.summary || {};
    const pendingTotal = Number(s.pendingMetaCount) || 0;
    const presets = [5, 10, 20, 30, 50];
    const b = state.batch || getLibraryAiBatchState();
    const isRunning = Boolean(b.running);
    const isPaused = Boolean(b.paused);

    const progressPct = b.target > 0
      ? Math.min(100, Math.round((b.done / b.target) * 100))
      : 0;

    controlsEl.innerHTML = `
      ${!hasKey ? `
        <div class="lib-ai-alert">
          Nenhuma chave de API configurada. Cadastre sua chave Pro e/ou Free Tier em <strong>Configurações → IA</strong> para usar a varredura automática. Você ainda pode editar manualmente abaixo (etiqueta <strong>Humano</strong>) ou usar a aba <strong>OCR &amp; PDFs Off-line</strong> sem gastar tokens.
        </div>
      ` : ''}

      <div class="lib-ai-ctrl-grid">
        <div class="lib-field">
          <label class="lib-field-label" for="lib-ai-limit-inp">Limite de livros nesta varredura (controle de tokens)</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <input
              type="number"
              min="1"
              max="100"
              class="lib-search-input"
              id="lib-ai-limit-inp"
              value="${state.batchLimit}"
              style="width:78px;min-height:32px;"
              ${isRunning ? 'disabled' : ''}
            />
            ${presets.map((p) => `
              <button type="button" class="lib-chip${state.batchLimit === p ? ' is-active' : ''}" data-ai-preset="${p}" ${isRunning ? 'disabled' : ''}>${p}</button>
            `).join('')}
          </div>
        </div>

        <div class="lib-field">
          <label class="lib-field-label" for="lib-ai-model-sel">Modelo IA e leitura progressiva (para antes se achar)</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <select class="lib-ai-select" id="lib-ai-model-sel" style="flex:1 1 170px;" ${isRunning ? 'disabled' : ''}>
              ${FREE_TIER_MODELS.map((m) => `
                <option value="${escapeHtml(m.id)}"${state.modelId === m.id ? ' selected' : ''}>${escapeHtml(m.label)}</option>
              `).join('')}
            </select>
            <select class="lib-ai-select" id="lib-ai-pages-sel" style="width:138px;" ${isRunning ? 'disabled' : ''}>
              ${[2, 3, 4, 5, 6, 7].map((n) => `
                <option value="${n}"${state.maxPages === n ? ' selected' : ''}>Até pág. ${n}</option>
              `).join('')}
            </select>
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;">
        <span style="font-size:12.2px;color:var(--text-muted);line-height:1.4;">
          A IA organiza <strong>Título, Autor, Gênero, Assunto, Editora e Ano</strong> (págs. 1–2 → 3–4 → 5–${state.maxPages}) em <strong>segundo plano</strong> com ritmo anti-429. Campos ausentes recebem <strong>Anônimo</strong>, <strong>Sem editora</strong> e <strong>Sem data</strong>; títulos genéricos são recriados pelo conteúdo. A classificação <strong>Pessoal</strong> nunca é alterada.
        </span>

        <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;flex-shrink:0;">
          ${isRunning ? `
            <button type="button" class="lib-btn lib-btn--soft" id="lib-ai-minimize-btn" title="Fecha esta janela e mantém a estrela da IA trabalhando no topo">
              Continuar em 2º plano
            </button>
            ${isPaused ? `
              <button type="button" class="lib-btn lib-btn--primary" id="lib-ai-resume-btn">Retomar</button>
            ` : `
              <button type="button" class="lib-btn" id="lib-ai-pause-btn">Pausar</button>
            `}
            <button type="button" class="lib-btn lib-btn--danger" id="lib-ai-stop-btn">Parar</button>
          ` : `
            <button
              type="button"
              class="lib-btn lib-btn--primary"
              id="lib-ai-start-btn"
              ${(!hasKey || pendingTotal <= 0) ? 'disabled' : ''}
            >
              ${renderUiIcon('geminiAi', { size: 15 })}
              <span>Organizar até ${state.batchLimit} pendentes${state.personalFilter ? ' neste Pessoal' : ''}</span>
            </button>
          `}
        </div>
      </div>

      ${(isRunning || b.statusMsg) ? `
        <div class="lib-ai-progress-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${isRunning ? `[${b.activeInstance === 'pro' ? 'Pro' : 'Free'}] ` : ''}${escapeHtml(b.statusMsg || '')}
            </strong>
            ${b.target > 0 ? `<span style="flex-shrink:0;">${b.done}/${b.target} (${progressPct}%)</span>` : ''}
          </div>
          ${b.target > 0 ? `
            <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
              <div class="lib-shelf-progress-fill" style="width:${progressPct}%;"></div>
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
    `;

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

    controlsEl.querySelector('#lib-ai-model-sel')?.addEventListener('change', (ev) => {
      state.modelId = ev.target.value || 'gemini-3.5-flash-lite';
      updateLibraryPrefs({ aiModelId: state.modelId });
    });

    controlsEl.querySelector('#lib-ai-pages-sel')?.addEventListener('change', (ev) => {
      state.maxPages = Math.max(1, Math.min(7, Number(ev.target.value) || 7));
      updateLibraryPrefs({ aiMaxPages: state.maxPages });
      renderControls();
    });

    controlsEl.querySelector('#lib-ai-start-btn')?.addEventListener('click', async () => {
      if (!hasGeminiApiKey()) {
        onToast('Configure sua chave em Configurações → IA antes de iniciar.');
        return;
      }
      await startLibraryAiBatch({
        limit: state.batchLimit,
        maxPages: state.maxPages,
        modelId: state.modelId,
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery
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
  }

  function renderTabs() {
    if (!tabsEl) return;
    const s = state.summary || {};
    const tabs = [
      { id: 'pending', label: `Faltam (${formatNumber(s.pendingMetaCount || 0)})` },
      { id: 'organized', label: `Organizados (${formatNumber(s.organizedCount || 0)})` },
      { id: 'ai', label: `IA (${formatNumber(s.aiOrganizedCount || 0)})` },
      { id: 'human', label: `Humano (${formatNumber(s.humanOrganizedCount || 0)})` }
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
        loadList({ append: false, resetScroll: true });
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
        listEl.innerHTML = '<div class="lib-empty-card"><h3>Nenhum livro pendente neste filtro</h3><p>Todos os livros desta seleção já foram organizados.</p></div>';
      } else {
        listEl.innerHTML = '<div class="lib-empty-card"><p>Nenhum livro encontrado nesta lista com os filtros atuais.</p></div>';
      }
      return;
    }

    const hasKey = hasGeminiApiKey();
    const batchRunning = Boolean(state.batch && state.batch.running);

    const rowsHtml = state.books.map((b, idx) => {
      const isBusy = state.singleBusyId === b.id;
      const yearLabel = formatLibraryPubYear(b.pubYear);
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
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ai-confirm-idx="${idx}" ${batchRunning || isBusy ? 'disabled' : ''} title="Confirmar que os dados estão corretos (marca como Humano)">
                &#10003; Confirmar
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--sm" data-ai-run-one-idx="${idx}" ${(!hasKey || batchRunning || isBusy) ? 'disabled' : ''} title="Ler metadados e páginas iniciais (até pág. ${state.maxPages}) com a IA">
              ${isBusy ? 'Lendo...' : (b.metaSource ? 'Reanalisar IA' : 'Analisar IA')}
            </button>
            <button type="button" class="lib-btn lib-btn--sm" data-ai-edit-idx="${idx}" ${batchRunning || isBusy ? 'disabled' : ''}>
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
      ? `
        <div class="lib-load-more-wrap">
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ai-load-more" ${state.loadingList ? 'disabled' : ''}>
            ${state.loadingList ? 'Carregando...' : `Carregar mais (+${formatNumber(remaining)})`}
          </button>
        </div>
      `
      : '';

    listEl.innerHTML = `${rowsHtml}${loadMoreHtml}`;
    if (typeof preserveScrollTop === 'number') {
      listEl.scrollTop = preserveScrollTop;
    }
  }

  // ==========================================================================
  // CONSULTAS E SINCRONIA AO VIVO COM OS MOTORES DE SEGUNDO PLANO
  // ==========================================================================

  async function loadList({ append = false, resetScroll = false } = {}) {
    if (destroyed) return;
    const seq = ++state.listSeq;
    state.loadingList = true;
    const prevTop = (!resetScroll && listEl) ? listEl.scrollTop : 0;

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
    if (!book || (state.batch && state.batch.running) || state.singleBusyId) return;
    if (!hasGeminiApiKey()) {
      onToast('Configure sua chave em Configurações → IA antes de usar a IA.');
      return;
    }

    state.singleBusyId = book.id;
    renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
    try {
      const r = await analyzeSingleBookWithAi(book, {
        modelId: state.modelId,
        maxPages: state.maxPages
      });
      state.singleSessionTokens += Number(r.tokensUsed) || 0;
      state.dirty = true;
      const instTag = r.instance === 'pro' ? 'Pro' : 'Free';
      const yearToast = formatLibraryPubYear(r.updated.pubYear);
      const detailToast = [r.updated.author || r.updated.title, yearToast].filter(Boolean).join(' • ');
      onToast(`Organizado [${instTag}] (até pág. ${r.pagesRead || 1}): ${detailToast}`);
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

    if (prevRunning && !nextBatch.running) {
      refreshOrganizer({ keepScroll: true });
    } else if (prevRunning !== Boolean(nextBatch.running)) {
      renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
    }
  });

  unsubOcrJob = subscribePdfOcrAuditJob((nextJob) => {
    if (destroyed) return;
    state.ocrJob = nextJob;
    renderModeBar();
  });

  // ==========================================================================
  // EVENTOS DA LISTA E FILTROS
  // ==========================================================================

  searchInpEl?.addEventListener('input', () => {
    state.searchQuery = searchInpEl.value || '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      loadList({ append: false, resetScroll: true });
    }, 180);
  });

  personalSelectEl?.addEventListener('change', () => {
    state.personalFilter = personalSelectEl.value || '';
    renderControls();
    loadList({ append: false, resetScroll: true });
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
        closeKeepingBackground();
        onOpenBook(b);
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
