/**
 * Interface da ferramenta "Auditoria OCR & PDFs" dentro do Organizador da Biblioteca (v6.2).
 * - Suporta acervos acima de 8.000 PDFs com paginação visual (60 por vez) e contadores em memória.
 * - Varredura off-line (0 tokens IA) com checagem de OCR, orientação incorreta (90°/180°/270°)
 *   e páginas duplas ("livro aberto"), com botão dedicado para reverificar os PDFs já feitos
 *   antes da v6.2.
 * - Lote unificado "Corrigir Orient. & Duplas" (coloca páginas em pé, divide folhas duplas
 *   na ordem correta e salva novo PDF sem alterar o original), lote de OCR off-line pulando
 *   arquivos com orientação/duplas pendentes e aba dedicada "Enviar p/ IA".
 */

import { hasGeminiApiKey } from '../ai/gemini-config.js';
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
  startFixOrientationAndSpreadsBatch,
  startAiOcrRecoveryForBook
} from '../ai/library-pdf-ocr-audit-engine.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  fixPdfOrientationAndSpreads,
  getPdfGlobalCacheSummary,
  clearPdfTextCache
} from '../formats/library-pdf-ocr-service.js';
import { renderUiIcon } from './ui-icons.js';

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
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--needs-ocr" title="Detectadas páginas deitadas ou invertidas que precisam girar para ficar em pé">Orient. Incorreta${rotSuffix}</span>`);
  }

  if (item.hasSpreadPages) {
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--spread" title="Detectadas folhas escaneadas em página dupla (livro aberto)">Págs. Duplas (${item.spreadPagesCount})</span>`);
  }

  if (item.audit && item.ocrStatus !== 'unchecked' && !item.rotationChecked) {
    badges.push('<span class="lib-src-badge lib-src-badge--pending" title="Analisado antes da detecção de orientação — aguardando releitura">Rever orient.</span>');
  }

  return badges.join(' ');
}

function getLayoutFixButtonLabel(item) {
  if (item.needsRotation && item.hasSpreadPages) return 'Corrigir & Separar';
  if (item.needsRotation) return 'Corrigir Orient.';
  return 'Separar Duplas';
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
    subTab: 'needs_ocr', // 'needs_ocr' | 'layout_fix' | 'needs_ai' | 'ready' | 'unchecked' | 'all'
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    ocrBatchLimit: 10,
    skipLayoutIssuesInOcr: true,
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
      if (state.subTab === 'ready') return it.ocrStatus === 'digital' || it.ocrStatus === 'ocr_cached';
      if (state.subTab === 'needs_ocr') return it.ocrStatus === 'needs_ocr';
      if (state.subTab === 'needs_ai') return it.ocrStatus === 'needs_ai';
      if (state.subTab === 'layout_fix') return Boolean(it.needsRotation || it.hasSpreadPages);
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
        <span class="lib-ai-stat-label">OCR / IA / Orient.+Duplas</span>
        <strong class="lib-ai-stat-val">${formatNumber(c.needsOcr)} / ${formatNumber(c.needsAi)} / ${formatNumber(c.needsLayoutFix)}</strong>
        <span class="lib-ai-stat-sub">
          Girados: ${formatNumber(c.needsRotation)} • Duplas: ${formatNumber(c.hasSpread)} • Pendentes: ${formatNumber(c.pendingAuditTotal)}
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

    controlsEl.innerHTML = `
      ${!geomOk ? `
        <div class="lib-ai-alert">
          A auditoria off-line de OCR, detecção de orientação e separação de páginas duplas exigem o APK Android instalado.
        </div>
      ` : ''}

      <div style="font-size:12.4px;color:var(--text-muted);line-height:1.45;">
        <strong>1.</strong> Faça a <strong>Varredura Off-line (0 tokens IA)</strong> para verificar OCR, páginas deitadas/invertidas (simples ou duplas) e folhas de livro aberto — inclusive reverificando os já analisados.<br/>
        <strong>2.</strong> Use <strong>Corrigir Orient. &amp; Duplas</strong> primeiro (coloca em pé, divide na ordem correta e salva um novo PDF sem alterar o original) e depois aplique <strong>OCR Off-line</strong>. Qualquer falha vai automaticamente para <strong>Enviar p/ IA</strong>.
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
              Varrer PDFs Off-line (${c.pendingAuditTotal > 0 ? `${formatNumber(c.pendingAuditTotal)} pendentes` : 'reverificar todos'})
            </button>
            ${c.pendingRotationCheck > 0 ? `
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-recheck-old" ${!geomOk ? 'disabled' : ''} title="Reanalisa apenas os PDFs já verificados antes da v6.2 para detectar páginas deitadas e duplas rotacionadas">
                Rever Orientação (${formatNumber(c.pendingRotationCheck)} já feitos)
              </button>
            ` : ''}
            ${c.needsLayoutFix > 0 ? `
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-fix-layout-batch" ${!geomOk ? 'disabled' : ''} title="Coloca páginas deitadas em pé, divide folhas duplas na ordem correta e salva novos PDFs sem alterar os originais">
                Corrigir Orient. &amp; Duplas (até ${Math.min(state.ocrBatchLimit, c.needsLayoutFix)})
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-run-batch" ${(!geomOk || c.needsOcr <= 0) ? 'disabled' : ''}>
              OCR Off-line (até ${state.ocrBatchLimit})
            </button>
            <select class="lib-ai-select" id="lib-ocr-limit-sel" style="width:94px;min-height:30px;font-size:12px;" aria-label="Limite do lote">
              ${[3, 5, 10, 20, 40].map((n) => `<option value="${n}"${state.ocrBatchLimit === n ? ' selected' : ''}>Lote: ${n}</option>`).join('')}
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
            <span>Pular orient. incorreta/duplas no OCR em lote (evita retrabalho)</span>
          </label>
          ${c.needsLayoutFix > 0 ? `
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="lib-ocr-split-rtl-chk" ${state.splitRightToLeft ? 'checked' : ''} />
              <span>Separar duplas direita → esquerda (hebraico)</span>
            </label>
          ` : ''}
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
      state.ocrBatchLimit = Math.max(1, Math.min(50, Number(ev.target.value) || 10));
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

    controlsEl.querySelector('#lib-ocr-recheck-old')?.addEventListener('click', () => {
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        onlyRecheckOld: true
      });
    });

    controlsEl.querySelector('#lib-ocr-fix-layout-batch')?.addEventListener('click', () => {
      startFixOrientationAndSpreadsBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit,
        rightToLeft: state.splitRightToLeft,
        fixOrientation: true,
        splitDoublePages: true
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
      { id: 'layout_fix', label: `Orient. / Duplas (${formatNumber(c.needsLayoutFix)})` },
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

    tabsEl.querySelectorAll('[data-ocr-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ocr-tab') || 'layout_fix';
        if (next === state.subTab) return;
        state.subTab = next;
        state.visibleLimit = RENDER_PAGE_SIZE;
        renderTabs();
        renderList({ preserveScrollTop: 0 });
      });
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
      const hint = state.subTab === 'layout_fix'
        ? (state.counts.pendingRotationCheck > 0
          ? 'Toque em "Rever Orientação" acima para reanalisar os PDFs já verificados e encontrar páginas deitadas ou duplas rotacionadas.'
          : 'Nenhum PDF com orientação incorreta ou páginas duplas pendente neste filtro.')
        : (state.subTab === 'needs_ocr' && state.counts.pendingAuditTotal > 0
          ? 'Toque em "Varrer PDFs Off-line" acima para identificar automaticamente quais arquivos precisam de OCR.'
          : (state.subTab === 'needs_ai'
            ? 'Nenhum PDF com falha no OCR off-line. Quando o OCR local não conseguir ler alguma página ou der erro, o livro aparecerá aqui.'
            : 'Nenhum PDF encontrado nesta aba com os filtros atuais.'));
      listEl.innerHTML = `<div class="lib-empty-card"><p>${escapeHtml(hint)}</p></div>`;
      return;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const remaining = Math.max(0, filtered.length - visibleItems.length);
    const jobBusy = Boolean(state.job && state.job.running);
    const hasKey = hasGeminiApiKey();

    const rowsHtml = visibleItems.map((item, idx) => {
      const isRowBusy = state.singleBusyPath === item.path;
      const needsFix = Boolean(item.needsRotation || item.hasSpreadPages);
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
            ${needsFix ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ocr-fix-layout="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Coloca páginas deitadas em pé, separa folhas duplas na ordem correta e salva um novo PDF sem alterar o original">
                ${isRowBusy ? 'Corrigindo...' : getLayoutFixButtonLabel(item)}
              </button>
            ` : ''}

            ${item.ocrStatus === 'needs_ocr' || item.ocrStatus === 'unchecked' ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ocr-one="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''}>
                ${isRowBusy ? 'Rodando...' : 'OCR Off-line'}
              </button>
            ` : ''}

            ${item.ocrStatus === 'needs_ai' ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-ocr-ai="${idx}" ${(!hasKey || jobBusy || isRowBusy) ? 'disabled' : ''} title="${hasKey ? 'Enviar somente as páginas que falharam para a IA' : 'Configure sua chave em Configurações → IA'}">
                ${renderUiIcon('geminiAi', { size: 13 })}
                <span>Enviar p/ IA</span>
              </button>
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-one="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Tentar novamente o OCR local off-line (0 tokens)">
                Tentar OCR
              </button>
            ` : ''}

            <button type="button" class="lib-btn lib-btn--sm" data-ocr-recheck="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Reverificar OCR, orientação e páginas duplas off-line">
              Checar
            </button>

            ${typeof onOpenBook === 'function' ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-open="${idx}">Abrir</button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    const loadMoreHtml = remaining > 0
      ? `
        <div class="lib-load-more-wrap">
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-load-more">
            Carregar mais (+${formatNumber(remaining)} de ${formatNumber(filtered.length)})
          </button>
        </div>
      `
      : '';

    listEl.innerHTML = `${rowsHtml}${loadMoreHtml}`;
    if (typeof preserveScrollTop === 'number') {
      listEl.scrollTop = preserveScrollTop;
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

      // Escolhe a aba inicial mais útil se a atual estiver vazia
      if (state.subTab === 'needs_ocr' && state.counts.needsOcr === 0) {
        if (state.counts.needsLayoutFix > 0) state.subTab = 'layout_fix';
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

    const fixBtn = ev.target.closest('[data-ocr-fix-layout]');
    if (fixBtn) {
      const item = filtered[Number(fixBtn.getAttribute('data-ocr-fix-layout'))];
      if (!item || state.singleBusyPath) return;
      state.singleBusyPath = item.path;
      renderList({ preserveScrollTop: listEl.scrollTop });
      onToast(`Corrigindo orientação/páginas duplas de "${item.title || item.fileName}"...`);
      try {
        const res = await fixPdfOrientationAndSpreads(item.path, {
          fixOrientation: true,
          splitDoublePages: true,
          rightToLeft: Boolean(state.splitRightToLeft),
          registerInCatalog: true,
          categoryPath: item.categoryPath || ''
        });
        if (res && res.created) {
          if (res.outputPath) {
            await auditPdfOffline(res.outputPath, { forceRefresh: true }).catch(() => null);
          }
          const rotCnt = Number(res.rotatedPages) || 0;
          const splitCnt = Number(res.splitSourcePages) || 0;
          onToast(`Novo PDF salvo (${res.outputPages} págs. • ${rotCnt} girada(s) • ${splitCnt} dupla(s)) e adicionado à Biblioteca!`);
          onCatalogMutated();
        } else {
          onToast((res && res.message) || 'Orientação e páginas já estão corretas.');
        }
      } catch (err) {
        onToast((err && err.message) || 'Falha ao corrigir orientação/páginas duplas.');
      } finally {
        state.singleBusyPath = '';
        if (!destroyed) await refreshData();
      }
      return;
    }

    const recheckBtn = ev.target.closest('[data-ocr-recheck]');
    if (recheckBtn) {
      const item = filtered[Number(recheckBtn.getAttribute('data-ocr-recheck'))];
      if (!item || state.singleBusyPath) return;
      state.singleBusyPath = item.path;
      renderList({ preserveScrollTop: listEl.scrollTop });
      try {
        const res = await auditPdfOffline(item.path, { forceRefresh: true });
        onToast((res && res.note) || 'PDF verificado off-line.');
      } catch (err) {
        onToast((err && err.message) || 'Falha ao verificar PDF.');
      } finally {
        state.singleBusyPath = '';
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
