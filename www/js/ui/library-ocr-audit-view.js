/**
 * Interface da ferramenta "Auditoria OCR & PDFs" dentro do Organizador da Biblioteca (v6.1.1).
 * - Suporta acervos gigantes (acima de 8.000 PDFs) com paginação visual na lista (60 por página)
 *   e atualização de contadores em memória a cada PDF verificado (zero sobrecarga no SQLite).
 * - 100% off-line na varredura e no OCR local (0 tokens IA): identifica quais PDFs já têm
 *   texto selecionável/OCR pronto para não desperdiçar tempo reprocessando.
 * - Mostra também quais PDFs foram escaneados como "livro aberto" (páginas duplas) com botão
 *   direto para separar em novo PDF vertical sem alterar o original.
 * - Isola na aba "Enviar para IA" os arquivos em que o OCR local off-line não conseguiu ler.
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
  startAiOcrRecoveryForBook
} from '../ai/library-pdf-ocr-audit-engine.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  splitDoublePagesToNewPdf,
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
    badges.push('<span class="lib-ocr-badge lib-ocr-badge--needs-ai" title="OCR off-line não conseguiu ler algumas páginas — pronto para enviar à IA">Enviar p/ IA</span>');
  } else {
    badges.push('<span class="lib-src-badge lib-src-badge--pending">Não verificado</span>');
  }

  if (item.hasSpreadPages) {
    badges.push(`<span class="lib-ocr-badge lib-ocr-badge--spread" title="Detectadas folhas escaneadas em página dupla (livro aberto)">Págs. Duplas (${item.spreadPagesCount})</span>`);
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
    subTab: 'needs_ocr', // 'needs_ocr' | 'needs_ai' | 'ready' | 'spread' | 'unchecked' | 'all'
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    ocrBatchLimit: 10,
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
      hasSpread: 0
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
      hasSpread: 0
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
      if (it.hasSpreadPages) c.hasSpread++;
    }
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
      if (state.subTab === 'spread') return Boolean(it.hasSpreadPages);
      if (state.subTab === 'unchecked') return it.ocrStatus === 'unchecked';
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
        <span class="lib-ai-stat-label">Precisam OCR / IA</span>
        <strong class="lib-ai-stat-val">${formatNumber(c.needsOcr)} / ${formatNumber(c.needsAi)}</strong>
        <span class="lib-ai-stat-sub">
          Sem verificar: ${formatNumber(c.unchecked)} • Duplas: ${formatNumber(c.hasSpread)}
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
          A auditoria off-line de OCR e a separação de páginas duplas exigem o APK Android instalado.
        </div>
      ` : ''}

      <div style="font-size:12.4px;color:var(--text-muted);line-height:1.45;">
        <strong>1.</strong> Faça a <strong>Varredura Off-line (0 tokens IA)</strong> para descobrir quais PDFs já têm texto selecionável/OCR e quais têm páginas duplas.<br/>
        <strong>2.</strong> Aplique <strong>OCR Local Off-line</strong> apenas nos arquivos marcados como <em>Precisa OCR</em>. Se o motor off-line não conseguir ler alguma página (ex.: grego, hebraico ou scan ruim), o arquivo vai automaticamente para a aba <strong>Enviar para IA</strong>.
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
              Varrer PDFs Off-line (${c.unchecked > 0 ? `${formatNumber(c.unchecked)} novos` : 'reverificar'})
            </button>
            <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ocr-run-batch" ${(!geomOk || c.needsOcr <= 0) ? 'disabled' : ''}>
              OCR Off-line em até ${state.ocrBatchLimit} pendentes (0 tokens)
            </button>
            <select class="lib-ai-select" id="lib-ocr-limit-sel" style="width:94px;min-height:30px;font-size:12px;" aria-label="Limite do lote de OCR">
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

    controlsEl.querySelector('#lib-ocr-scan-new')?.addEventListener('click', () => {
      startOfflinePdfAuditScan({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        forceRefresh: state.counts.unchecked === 0
      });
    });

    controlsEl.querySelector('#lib-ocr-run-batch')?.addEventListener('click', () => {
      startOfflineOcrBatch({
        personalFilter: state.personalFilter,
        searchQuery: state.searchQuery,
        limit: state.ocrBatchLimit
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
      { id: 'needs_ocr', label: `Precisam OCR (${formatNumber(c.needsOcr)})` },
      { id: 'needs_ai', label: `Enviar p/ IA (${formatNumber(c.needsAi)})` },
      { id: 'ready', label: `Já Prontos (${formatNumber(c.ready)})` },
      { id: 'spread', label: `Págs. Duplas (${formatNumber(c.hasSpread)})` },
      { id: 'unchecked', label: `Não Verificados (${formatNumber(c.unchecked)})` },
      { id: 'all', label: `Todos PDFs (${formatNumber(c.totalPdfs)})` }
    ];

    tabsEl.innerHTML = tabs.map((t) => `
      <button type="button" class="lib-chip${state.subTab === t.id ? ' is-active' : ''}" data-ocr-tab="${t.id}">
        ${t.label}
      </button>
    `).join('');

    tabsEl.querySelectorAll('[data-ocr-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ocr-tab') || 'needs_ocr';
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
      const hint = state.subTab === 'needs_ocr' && state.counts.unchecked > 0
        ? 'Toque em "Varrer PDFs Off-line" acima para identificar automaticamente quais arquivos precisam de OCR.'
        : (state.subTab === 'needs_ai'
          ? 'Nenhum PDF com falha no OCR off-line. Quando o OCR local não conseguir ler alguma página, o livro aparecerá aqui.'
          : 'Nenhum PDF encontrado nesta aba com os filtros atuais.');
      listEl.innerHTML = `<div class="lib-empty-card"><p>${escapeHtml(hint)}</p></div>`;
      return;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const remaining = Math.max(0, filtered.length - visibleItems.length);
    const jobBusy = Boolean(state.job && state.job.running);
    const hasKey = hasGeminiApiKey();

    const rowsHtml = visibleItems.map((item, idx) => {
      const isRowBusy = state.singleBusyPath === item.path;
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
            ` : ''}

            ${item.hasSpreadPages ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ocr-split="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Separar páginas duplas lado a lado em um novo PDF vertical">
                Separar Duplas
              </button>
            ` : ''}

            <button type="button" class="lib-btn lib-btn--sm" data-ocr-recheck="${idx}" ${jobBusy || isRowBusy ? 'disabled' : ''} title="Reverificar arquivo off-line">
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

      // Se a aba inicial estiver vazia mas houver itens não verificados, facilita a primeira visualização
      if (state.subTab === 'needs_ocr' && state.counts.needsOcr === 0 && state.counts.unchecked > 0) {
        state.subTab = 'unchecked';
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
      if (item) startOfflineOcrBatch({ books: [item], limit: 1 });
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

    const splitBtn = ev.target.closest('[data-ocr-split]');
    if (splitBtn) {
      const item = filtered[Number(splitBtn.getAttribute('data-ocr-split'))];
      if (!item || state.singleBusyPath) return;
      state.singleBusyPath = item.path;
      renderList({ preserveScrollTop: listEl.scrollTop });
      onToast(`Separando páginas duplas de "${item.title || item.fileName}"...`);
      try {
        const res = await splitDoublePagesToNewPdf(item.path, {
          registerInCatalog: true,
          categoryPath: item.categoryPath || ''
        });
        if (res && res.created) {
          onToast(`Novo PDF salvo (${res.outputPages} págs.) e adicionado à Biblioteca!`);
          onCatalogMutated();
        } else {
          onToast((res && res.message) || 'Nenhuma página dupla detectada.');
        }
      } catch (err) {
        onToast((err && err.message) || 'Falha ao separar páginas duplas.');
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

    if (nextJob.lastAuditUpdateSeq && nextJob.lastAuditUpdateSeq !== lastAuditUpdateSeq) {
      lastAuditUpdateSeq = nextJob.lastAuditUpdateSeq;
      const upd = nextJob.lastAuditUpdate;
      if (upd && upd.path) {
        const existing = itemsByKey.get(normalizePdfPathKey(upd.path));
        if (existing) {
          existing.ocrStatus = upd.ocrStatus || existing.ocrStatus;
          existing.hasSpreadPages = Boolean(upd.hasSpreadPages);
          existing.spreadPagesCount = Number(upd.spreadPagesCount) || 0;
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
