/**
 * Interface da ferramenta "OCR & PDFs Off-line" dentro do Organizador da Biblioteca (v6.4).
 * - Separa totalmente em duas funções, duas abas e dois lotes independentes:
 *   1. Texto na Vertical (detecção e rotação de páginas deitadas/invertidas -> novo PDF em pé)
 *   2. Páginas Duplas (detecção real da calha central e divisão -> novo PDF em páginas simples)
 * - Nunca altera os arquivos .pdf originais do usuário.
 * - Mantém botão dedicado para reverificar todos os PDFs já analisados com o motor v6.4.
 * - Suporta acervos grandes (8.000+ PDFs) com carregamento progressivo automático na rolagem.
 */

import { isFreeAvailableNow } from '../ai/gemini-config.js';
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
  startOfflineOcrBatch,
  startFixVerticalTextBatch,
  startSplitDoublePagesBatch,
  startAiOcrRecoveryForBook,
  startAiOcrRecoveryBatch
} from '../ai/library-pdf-ocr-audit-engine.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  fixPdfOrientationAndSpreads,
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

const RENDER_PAGE_SIZE = 60;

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
  } else if (item.ocrStatus === 'needs_ai') {
    const failSuffix = Number(item.failedPages) > 0 ? ` (${item.failedPages} pág.)` : '';
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--needs-ai" title="OCR off-line falhou ou encontrou erro — encaminhado para IA">Enviar p/ IA${failSuffix}</span>`);
  } else {
    badges.push('<span class="lib-src-badge lib-src-badge--pending">Não verificado</span>');
  }

  if (item.needsRotation) {
    const rotSuffix = Number(item.rotatedPagesCount) > 0 ? ` (~${item.rotatedPagesCount} pág.)` : '';
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--needs-ocr" title="Detectado texto na vertical ou invertido que precisa girar para ficar em pé">Texto Vertical${rotSuffix}</span>`);
  }

  if (item.hasSpreadPages) {
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--spread" title="Detectadas folhas escaneadas em página dupla (livro aberto)">Págs. Duplas (${item.spreadPagesCount})</span>`);
  }

  if (item.audit && item.ocrStatus !== 'unchecked' && !item.rotationChecked) {
    badges.push('<span class="lib-src-badge lib-src-badge--pending" title="Analisado em versão anterior — aguardando checagem de texto vertical">Rever vertical</span>');
  }

  return badges.join(' ');
}

export function mountLibraryOcrAuditView({
  containerEl,
  personalGroups = [],
  initialPersonal = '',
  modelId = 'gemini-3.5-flash-lite',
  onOpenBook = null,
  onCatalogMutated = () => {},
  onMinimize = null,
  onToast = () => {}
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {} };

  const initJob = getPdfOcrAuditJobState();
  const state = {
    subTab: 'vertical_text', // 'vertical_text' | 'double_pages' | 'needs_ocr' | 'needs_ai' | 'ready' | 'unchecked' | 'all'
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    ocrBatchLimit: 10,
    skipLayoutIssuesInOcr: true,
    outputDir: getPdfOutputDirPreference(), // '' = pasta padrão
    readyFilters: new Set(), // subfiltros combináveis da aba Já Prontos: 'digital'|'ocr_cached'|'vertical'|'spread'
    splitRightToLeft: false,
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
      needsLayoutFix: 0
    },
    globalCache: { cachedPages: 0, cachedBooks: 0, sizeBytes: 0 },
    loading: true,
    singleBusyPath: '',
    singleBusyKind: '', // 'vertical' | 'spread' | 'recheck'
    job: initJob
  };

  let destroyed = false;
  let searchTimer = null;
  let unsubJob = null;
  let wasRunning = Boolean(initJob.running);
  let lastAuditUpdateSeq = Number(initJob.lastAuditUpdateSeq) || 0;
  let lastCatalogMutatedSeq = Number(initJob.catalogMutatedSeq) || 0;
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
      needsLayoutFix: 0
    };
    for (const it of state.items) {
      if (it.ocrStatus === 'digital') {
        c.digital++;
        c.ready++;
      } else if (it.ocrStatus === 'ocr_cached') {
        c.ocrCached++;
        c.ready++;
      } else if (it.ocrStatus === 'needs_ocr') {
        c.needsOcr++;
      } else if (it.ocrStatus === 'needs_ai') {
        c.needsAi++;
      } else {
        c.unchecked++;
      }

      if (it.audit && it.ocrStatus !== 'unchecked' && !it.rotationChecked) {
        c.pendingRotationCheck++;
      }
      if (it.hasSpreadPages) c.hasSpread++;
      if (it.needsRotation) c.needsRotation++;
      if (it.needsRotation || it.hasSpreadPages) c.needsLayoutFix++;
    }
    c.pendingAuditTotal = c.unchecked + c.pendingRotationCheck;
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
      if (state.subTab === 'vertical_text') return Boolean(it.needsRotation);
      if (state.subTab === 'double_pages') return Boolean(it.hasSpreadPages);
      if (state.subTab === 'ready') {
        if (it.ocrStatus !== 'digital' && it.ocrStatus !== 'ocr_cached') return false;
        const f = state.readyFilters;
        if (f.has('digital') && it.ocrStatus !== 'digital') return false;
        if (f.has('ocr_cached') && it.ocrStatus !== 'ocr_cached') return false;
        if (f.has('vertical') && !it.needsRotation) return false;
        if (f.has('spread') && !it.hasSpreadPages) return false;
        return true;
      }
      if (state.subTab === 'needs_ocr') return it.ocrStatus === 'needs_ocr';
      if (state.subTab === 'needs_ai') return it.ocrStatus === 'needs_ai';
      if (state.subTab === 'unchecked') return it.ocrStatus === 'unchecked' || !it.rotationChecked;
      return true;
    });
  }

  function renderStats() {
    if (!statsEl) return;
    const c = state.counts;
    const gc = state.globalCache;

    statsEl.innerHTML = `
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Prontos (Texto/OCR)</span>
        <strong class="lib-ai-stat-val">${formatNumber(c.ready)}</strong>
        <span class="lib-ai-stat-sub">
          Digital ${formatNumber(c.digital)} • OCR Local ${formatNumber(c.ocrCached)}
        </span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Vertical / Duplas / OCR</span>
        <strong class="lib-ai-stat-val">${formatNumber(c.needsRotation)} / ${formatNumber(c.hasSpread)} / ${formatNumber(c.needsOcr)}</strong>
        <span class="lib-ai-stat-sub">
          Enviar p/ IA: ${formatNumber(c.needsAi)} • A verificar: ${formatNumber(c.pendingAuditTotal)}
        </span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Cache Local (0 tokens)</span>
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
          A auditoria off-line de OCR, detecção de texto na vertical e divisão de páginas duplas exigem o APK Android instalado.
        </div>
      ` : ''}

      <div style="font-size:12.3px;color:var(--text-muted);line-height:1.45;">
        <strong>1. Varredura Off-line (0 tokens):</strong> identifica separadamente PDFs com <strong>Texto na Vertical</strong>, <strong>Páginas Duplas</strong> e sem OCR.<br/>
        <strong>2. Funções separadas (originais preservados):</strong> corrija <strong>Texto Vertical</strong> e divida <strong>Páginas Duplas</strong> (com detecção da calha central) de forma independente antes do OCR.<br/>
        <strong>3. OCR por IA somente gratuito:</strong> os livros de <strong>Enviar p/ IA</strong> usam apenas créditos gratuitos (Free Tier), com os limites já configurados — nunca a instância paga. Sem chave gratuita ou com a cota do dia esgotada, o lote para sem gastar.
      </div>

      <div class="lib-toolbar-row" style="gap:8px;margin-top:4px;align-items:center;">
        <span style="font-size:12.3px;color:var(--text-muted);">
          <strong>Pasta de destino dos PDFs corrigidos</strong> (texto vertical e páginas duplas):<br/>
          <span style="word-break:break-all;">${escapeHtml(state.outputDir || DEFAULT_PDF_OUTPUT_DIR_LABEL)}</span>
        </span>
        <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-choose-output-dir" ${(!geomOk || isRunning) ? 'disabled' : ''} title="Escolher em qual pasta do tablet os novos PDFs corrigidos serão salvos">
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
              ${c.pendingAuditTotal > 0 ? `Varrer Pendentes (${formatNumber(c.pendingAuditTotal)})` : `Reverificar Todos (${formatNumber(c.totalPdfs)})`}
            </button>
            ${c.pendingAuditTotal > 0 && alreadyCheckedCount > 0 ? `
              <button type="button" class="lib-btn lib-btn--sm" id="lib-ocr-recheck-all" ${!geomOk ? 'disabled' : ''} title="Reanalisa todos os PDFs deste filtro com o motor corrigido de texto vertical e páginas duplas">
                Reverificar Todos (${formatNumber(c.totalPdfs)})
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-fix-vertical-batch" ${(!geomOk || c.needsRotation <= 0) ? 'disabled' : ''} title="Gira somente páginas com texto na vertical ou invertido e salva novo PDF sem alterar o original">
              Corrigir Texto Vertical (${c.needsRotation > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.needsRotation)}` : `até ${Math.min(state.ocrBatchLimit, c.needsRotation)}`) : '0'})
            </button>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-split-spreads-batch" ${(!geomOk || c.hasSpread <= 0) ? 'disabled' : ''} title="Detecta a calha central e separa somente folhas em página dupla em um novo PDF sem alterar o original">
              Dividir Páginas Duplas (${c.hasSpread > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.hasSpread)}` : `até ${Math.min(state.ocrBatchLimit, c.hasSpread)}`) : '0'})
            </button>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-run-batch" ${(!geomOk || c.needsOcr <= 0) ? 'disabled' : ''}>
              OCR Off-line (${c.needsOcr > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.needsOcr)}` : `até ${Math.min(state.ocrBatchLimit, c.needsOcr)}`) : '0'})
            </button>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-ai-batch" ${c.needsAi <= 0 ? 'disabled' : ''} title="Recupera os livros da fila Enviar p/ IA usando somente créditos gratuitos (Free Tier), respeitando o limite do lote e a cota diária já configurada. Nunca usa a instância paga.">
              OCR por IA gratuito (${c.needsAi > 0 ? (state.ocrBatchLimit === 0 ? `todos • ${formatNumber(c.needsAi)}` : `até ${Math.min(state.ocrBatchLimit, c.needsAi)}`) : '0'})
            </button>
            <select class="lib-ai-select" id="lib-ocr-limit-sel" style="width:136px;min-height:30px;font-size:12px;" aria-label="Limite do lote local (0 tokens IA)">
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

      ${!isRunning && geomOk ? `
        <div class="lib-toolbar-row" style="gap:12px;margin-top:2px;font-size:12px;color:var(--text-muted);">
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="lib-ocr-skip-layout-chk" ${state.skipLayoutIssuesInOcr ? 'checked' : ''} />
            <span>Pular texto vertical/páginas duplas no OCR em lote</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="lib-ocr-split-rtl-chk" ${state.splitRightToLeft ? 'checked' : ''} />
            <span>Dividir duplas direita → esquerda (hebraico)</span>
          </label>
        </div>
      ` : ''}

      ${(isRunning || j.statusMsg) ? `
        <div class="lib-ai-progress-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.4px;">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(j.statusMsg || '')}</strong>
            ${j.target > 0 ? `<span style="flex-shrink:0;">${formatNumber(j.done)}/${formatNumber(j.target)} (${pct}%)</span>` : ''}
          </div>
          ${j.target > 0 ? `
            <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
              <div class="lib-shelf-progress-fill" style="width:${pct}%;"></div>
            </div>
          ` : ''}
          ${j.currentTitle ? `<div style="font-size:12px;color:var(--text-muted);margin-top:5px;">Atual: ${escapeHtml(j.currentTitle)}</div>` : ''}
          ${j.recentLogs && j.recentLogs.length ? `
            <div class="lib-ai-log-strip">
              ${j.recentLogs.slice(0, 4).map((lg) => `<div class="lib-ai-log-line${lg.err ? ' is-err' : ''}">${escapeHtml(lg.text)}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
    `;

    controlsEl.querySelector('#lib-ocr-limit-sel')?.addEventListener('change', (ev) => {
      const raw = Number(ev.target.value);
      state.ocrBatchLimit = raw === 0 ? 0 : Math.max(1, Math.min(200, raw || 10));
      renderControls();
    });

    controlsEl.querySelector('#lib-ocr-skip-layout-chk')?.addEventListener('change', (ev) => {
      state.skipLayoutIssuesInOcr = Boolean(ev.target.checked);
    });

    controlsEl.querySelector('#lib-ocr-split-rtl-chk')?.addEventListener('change', (ev) => {
      state.splitRightToLeft = Boolean(ev.target.checked);
    });

    controlsEl.querySelector('#lib-ocr-scan-new')?.addEventListener('click', () => {
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: state.counts.pendingAuditTotal === 0
      });
    });

    controlsEl.querySelector('#lib-ocr-recheck-all')?.addEventListener('click', () => {
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: true
      });
    });

    controlsEl.querySelector('#lib-ocr-choose-output-dir')?.addEventListener('click', async () => {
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
    });

    controlsEl.querySelector('#lib-ocr-reset-output-dir')?.addEventListener('click', () => {
      state.outputDir = resetPdfOutputDirPreference();
      onToast(`Pasta de destino restaurada para o padrão: ${DEFAULT_PDF_OUTPUT_DIR}.`);
      renderControls();
    });

    controlsEl.querySelector('#lib-ocr-fix-vertical-batch')?.addEventListener('click', () => {
      startFixVerticalTextBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit,
        outputDir: getEffectivePdfOutputDir()
      });
    });

    controlsEl.querySelector('#lib-ocr-split-spreads-batch')?.addEventListener('click', () => {
      startSplitDoublePagesBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit,
        rightToLeft: state.splitRightToLeft,
        outputDir: getEffectivePdfOutputDir()
      });
    });

    controlsEl.querySelector('#lib-ocr-run-batch')?.addEventListener('click', () => {
      startOfflineOcrBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit,
        skipLayoutIssues: state.skipLayoutIssuesInOcr
      });
    });

    controlsEl.querySelector('#lib-ocr-ai-batch')?.addEventListener('click', () => {
      startAiOcrRecoveryBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit,
        modelId,
        maxPagesLimit: 40
      });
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
      refreshData();
    });

    controlsEl.querySelector('#lib-ocr-clear-cache')?.addEventListener('click', async () => {
      if (!window.confirm('Limpar o cache local de texto/OCR e auditoria? Seus arquivos PDF e a Biblioteca não serão alterados.')) return;
      await clearPdfTextCache('');
      onToast('Cache local de OCR limpo.');
      await refreshData();
    });
  }

  function renderTabs() {
    if (!tabsEl) return;
    const c = state.counts;
    const tabs = [
      { id: 'vertical_text', label: `Texto Vertical (${formatNumber(c.needsRotation)})` },
      { id: 'double_pages', label: `Páginas Duplas (${formatNumber(c.hasSpread)})` },
      { id: 'needs_ocr', label: `Precisam OCR (${formatNumber(c.needsOcr)})` },
      { id: 'needs_ai', label: `Enviar p/ IA (${formatNumber(c.needsAi)})` },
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
        const next = btn.getAttribute('data-ocr-tab') || 'vertical_text';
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
    const readyItems = state.items.filter((it) => it.ocrStatus === 'digital' || it.ocrStatus === 'ocr_cached');
    const chips = [
      { id: 'digital', label: 'Digital', count: readyItems.filter((it) => it.ocrStatus === 'digital').length },
      { id: 'ocr_cached', label: 'OCR off-line concluído', count: readyItems.filter((it) => it.ocrStatus === 'ocr_cached').length },
      { id: 'vertical', label: 'Com texto vertical', count: readyItems.filter((it) => it.needsRotation).length },
      { id: 'spread', label: 'Com páginas duplas', count: readyItems.filter((it) => it.hasSpreadPages).length }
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
      if (state.subTab === 'vertical_text') {
        hint = 'Nenhum PDF com texto na vertical detectado neste filtro. Se os PDFs foram analisados antes da correção, toque em "Reverificar Todos" acima.';
      } else if (state.subTab === 'double_pages') {
        hint = 'Nenhum PDF com páginas duplas pendente neste filtro.';
      } else if (state.subTab === 'needs_ocr' && state.counts.pendingAuditTotal > 0) {
        hint = 'Toque em "Varrer Pendentes" acima para identificar automaticamente quais arquivos precisam de OCR.';
      } else if (state.subTab === 'ready' && state.readyFilters.size) {
        hint = 'Nenhum livro já pronto combina com todos os subfiltros marcados. Desmarque algum filtro acima para ampliar.';
      } else if (state.subTab === 'needs_ai') {
        hint = 'Nenhum PDF com falha no OCR off-line. Quando o OCR local falhar em alguma página, o livro aparecerá aqui.';
      }
      listEl.innerHTML = `<div class="lib-empty-card"><p>${escapeHtml(hint)}</p></div>`;
      return;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const remaining = Math.max(0, filtered.length - visibleItems.length);
    const jobBusy = Boolean(state.job && state.job.running);
    const hasFreeKey = isFreeAvailableNow().ok;

    const rowsHtml = visibleItems.map((item, idx) => {
      const isRowBusy = state.singleBusyPath === item.path;
      const busyKind = isRowBusy ? state.singleBusyKind : '';
      const metaBits = [
        item.auditPageCount > 0 ? `${item.auditPageCount} págs.` : '',
        item.author ? item.author : '',
        item.categoryPath ? `Pessoal: ${item.categoryPath}` : ''
      ].filter(Boolean);

      return `
        <div class="lib-ai-row">
          <div class="lib-ai-row-main">
            <div class="lib-ai-row-head">
              ${renderOcrStatusBadge(item)}
              <span class="lib-ai-row-title">${escapeHtml(item.title || item.fileName)}</span>
            </div>
            ${metaBits.length ? `<div class="lib-ai-row-meta">${escapeHtml(metaBits.join(' • '))}</div>` : ''}
            ${item.auditNote ? `<div class="lib-ai-row-note">${escapeHtml(item.auditNote)}</div>` : ''}
          </div>

          <div class="lib-ai-row-actions">
            ${item.needsRotation ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ocr-fix-vertical="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Gira somente páginas com texto na vertical/invertido e salva um novo PDF sem alterar o original">
                ${busyKind === 'vertical' ? 'Girando...' : 'Corrigir Vertical'}
              </button>
            ` : ''}

            ${item.hasSpreadPages ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ocr-split-spread="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Detecta a calha central e separa folhas duplas em páginas simples em um novo PDF sem alterar o original">
                ${busyKind === 'spread' ? 'Dividindo...' : 'Dividir Duplas'}
              </button>
            ` : ''}

            ${item.ocrStatus === 'needs_ocr' || item.ocrStatus === 'unchecked' ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ocr-one="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''}>
                OCR Off-line
              </button>
            ` : ''}

            ${item.ocrStatus === 'needs_ai' ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-ocr-ai="${idx}" ${(!hasFreeKey || jobBusy || isRowBusy) ? 'disabled' : ''} title="${hasFreeKey ? 'Enviar somente as páginas que falharam para a IA, usando apenas créditos gratuitos' : 'Configure a chave gratuita (Free Tier) em Configurações → IA — este fluxo nunca usa a instância paga'}">
                <span>Enviar p/ IA (gratuito)</span>
              </button>
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-one="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Tentar novamente o OCR local off-line (0 tokens)">
                Tentar OCR
              </button>
            ` : ''}

            <button type="button" class="lib-btn lib-btn--sm" data-ocr-recheck="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Reverificar texto vertical, páginas duplas e OCR off-line">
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

    listEl.innerHTML = `${rowsHtml}${loadMoreHtml}`;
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

  async function refreshData() {
    if (destroyed) return;
    state.loading = true;
    state.visibleLimit = RENDER_PAGE_SIZE;
    renderList();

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
      if (state.subTab === 'vertical_text' && state.counts.needsRotation === 0) {
        if (state.counts.hasSpread > 0) state.subTab = 'double_pages';
        else if (state.counts.needsOcr > 0) state.subTab = 'needs_ocr';
        else if (state.counts.pendingAuditTotal > 0) state.subTab = 'unchecked';
      }
    } catch (err) {
      if (!destroyed) onToast((err && err.message) || 'Erro ao carregar auditoria de PDFs.');
    } finally {
      if (!destroyed) {
        state.loading = false;
        syncPersonalSelect();
        renderStats();
        renderControls();
        renderTabs();
        renderList({ preserveScrollTop: 0 });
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

    const oneBtn = ev.target.closest('[data-ocr-one]');
    if (oneBtn) {
      const item = filtered[Number(oneBtn.getAttribute('data-ocr-one'))];
      if (item) startOfflineOcrBatch({ books: [item], limit: 1, skipLayoutIssues: false });
      return;
    }

    const aiBtn = ev.target.closest('[data-ocr-ai]');
    if (aiBtn) {
      const item = filtered[Number(aiBtn.getAttribute('data-ocr-ai'))];
      if (item) {
        startAiOcrRecoveryForBook(item, { modelId, maxPagesLimit: 40 });
      }
      return;
    }

    // Ação independente 1: Corrigir somente Texto na Vertical
    const verticalBtn = ev.target.closest('[data-ocr-fix-vertical]');
    if (verticalBtn) {
      const item = filtered[Number(verticalBtn.getAttribute('data-ocr-fix-vertical'))];
      if (!item || state.singleBusyPath) return;
      state.singleBusyPath = item.path;
      state.singleBusyKind = 'vertical';
      renderList({ preserveScrollTop: listEl.scrollTop });
      onToast(`Corrigindo texto na vertical de "${item.title || item.fileName}"...`);
      try {
        const res = await fixPdfOrientationAndSpreads(item.path, {
          fixOrientation: true,
          splitDoublePages: false,
          outputDir: getEffectivePdfOutputDir(),
          registerInCatalog: true,
          categoryPath: item.categoryPath || ''
        });
        if (res && res.created) {
          if (res.outputPath) {
            await auditPdfOffline(res.outputPath, { forceRefresh: true }).catch(() => null);
          }
          const rotCnt = Number(res.rotatedPages) || 0;
          onToast(`Novo PDF em pé salvo (${rotCnt} pág. girada(s)) em ${getEffectivePdfOutputDir()} e adicionado à Biblioteca!`);
          onCatalogMutated();
        } else {
          onToast((res && res.message) || 'Nenhuma página com texto vertical encontrada.');
        }
      } catch (err) {
        onToast((err && err.message) || 'Falha ao corrigir texto na vertical.');
      } finally {
        state.singleBusyPath = '';
        state.singleBusyKind = '';
        if (!destroyed) await refreshData();
      }
      return;
    }

    // Ação independente 2: Dividir somente Páginas Duplas
    const splitBtn = ev.target.closest('[data-ocr-split-spread]');
    if (splitBtn) {
      const item = filtered[Number(splitBtn.getAttribute('data-ocr-split-spread'))];
      if (!item || state.singleBusyPath) return;
      state.singleBusyPath = item.path;
      state.singleBusyKind = 'spread';
      renderList({ preserveScrollTop: listEl.scrollTop });
      onToast(`Dividindo páginas duplas de "${item.title || item.fileName}"...`);
      try {
        const res = await fixPdfOrientationAndSpreads(item.path, {
          fixOrientation: false,
          splitDoublePages: true,
          rightToLeft: Boolean(state.splitRightToLeft),
          outputDir: getEffectivePdfOutputDir(),
          registerInCatalog: true,
          categoryPath: item.categoryPath || ''
        });
        if (res && res.created) {
          if (res.outputPath) {
            await auditPdfOffline(res.outputPath, { forceRefresh: true }).catch(() => null);
          }
          const splitCnt = Number(res.splitSourcePages) || 0;
          onToast(`Novo PDF separado salvo (${res.originalPages} → ${res.outputPages} págs. • ${splitCnt} dupla(s)) e adicionado à Biblioteca!`);
          onCatalogMutated();
        } else {
          onToast((res && res.message) || 'Nenhuma página dupla encontrada neste PDF.');
        }
      } catch (err) {
        onToast((err && err.message) || 'Falha ao dividir páginas duplas.');
      } finally {
        state.singleBusyPath = '';
        state.singleBusyKind = '';
        if (!destroyed) await refreshData();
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
        onToast((res && res.note) || 'PDF verificado off-line.');
      } catch (err) {
        onToast((err && err.message) || 'Falha ao verificar PDF.');
      } finally {
        state.singleBusyPath = '';
        state.singleBusyKind = '';
        if (!destroyed) await refreshData();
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

    if (nextJob.lastAuditUpdateSeq && nextJob.lastAuditUpdateSeq !== lastAuditUpdateSeq) {
      lastAuditUpdateSeq = nextJob.lastAuditUpdateSeq;
      const upd = nextJob.lastAuditUpdate;
      if (upd && upd.path) {
        const existing = itemsByKey.get(normalizePdfPathKey(upd.path));
        if (existing) {
          existing.ocrStatus = upd.ocrStatus || existing.ocrStatus;
          existing.hasSpreadPages = Boolean(upd.hasSpreadPages);
          existing.spreadPagesCount = Number(upd.spreadPagesCount) || 0;
          existing.needsRotation = Boolean(upd.needsRotation);
          existing.rotatedPagesCount = Number(upd.rotatedPagesCount) || 0;
          existing.rotationChecked = upd.rotationChecked !== undefined ? Boolean(upd.rotationChecked) : true;
          existing.needsLayoutFix = Boolean(existing.needsRotation || existing.hasSpreadPages);
          existing.failedPages = Number(upd.failedPages) || 0;
          if (upd.pageCount > 0) existing.auditPageCount = upd.pageCount;
          if (upd.note) existing.auditNote = upd.note;
          existing.audit = existing.audit
            ? { ...existing.audit, ...upd }
            : { ...upd };
          recomputeCountsFromItems();
          renderStats();
          renderTabs();
        }
      }
    }

    renderControls();

    if (prevRun && !nextJob.running) {
      refreshData();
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
