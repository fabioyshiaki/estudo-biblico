import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById,
  getBookShortAbbr
} from '../formats/analytics-service.js';
import { buildCrossRefArcsData } from '../formats/xref-analytics.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import {
  buildArcsRankingHtml,
  buildRefsSearchHtml,
  buildRefsCompareHtml,
  buildBookChaptersDetailHtml
} from './visual-studio-arcs-views.js';

export const CANON_CHAPTER_COUNTS = {
  1: 50, 2: 40, 3: 27, 4: 36, 5: 34, 6: 24, 7: 21, 8: 4, 9: 31, 10: 24,
  11: 22, 12: 25, 13: 29, 14: 36, 15: 10, 16: 13, 17: 10, 18: 42, 19: 150, 20: 31,
  21: 12, 22: 8, 23: 66, 24: 52, 25: 5, 26: 48, 27: 12, 28: 14, 29: 3, 30: 9,
  31: 1, 32: 4, 33: 7, 34: 3, 35: 3, 36: 3, 37: 2, 38: 14, 39: 4,
  40: 28, 41: 16, 42: 24, 43: 21, 44: 28, 45: 16, 46: 16, 47: 13, 48: 6, 49: 6,
  50: 4, 51: 4, 52: 5, 53: 3, 54: 6, 55: 4, 56: 3, 57: 1, 58: 13, 59: 5,
  60: 5, 61: 3, 62: 5, 63: 1, 64: 1, 65: 1, 66: 22
};

const verseListCache = new Map();

async function getVerseNumbersForChapter(book, chapter) {
  const key = `${book}:${chapter}`;
  if (verseListCache.has(key)) return verseListCache.get(key);

  const bible = store.getActiveBible() || store.getBibles()[0] || null;
  const adapter = bible ? getAdapterForModule(bible) : null;
  if (adapter) {
    try {
      const verses = await adapter.getChapterVerses(bible.path, book, chapter, {
        showStrongs: false,
        showMorph: false
      });
      const nums = (Array.isArray(verses) ? verses : [])
        .map((v) => Number(v && v.verse) || 0)
        .filter((n) => n > 0)
        .sort((a, b) => a - b);
      if (nums.length) {
        verseListCache.set(key, nums);
        return nums;
      }
    } catch (err) { /* fallback abaixo */ }
  }

  const fallbackMax = (book === 19 && chapter === 119) ? 176 : 45;
  return Array.from({ length: fallbackMax }, (_, i) => i + 1);
}

export function ensureVisualArcsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-arcs-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-arcs-styles';
  style.textContent = `
    .vs-arc-rank-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
    }
    .vs-arc-rank-box {
      padding: 10px 12px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-arc-rank-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12.6px;
      font-weight: 800;
      color: var(--text-main);
    }
    .vs-arc-rank-sub {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .vs-arc-rank-bars {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vs-arc-rank-scroll {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 310px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .vs-arc-bar-row {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .vs-arc-book-bar-btn {
      width: 100%;
      padding: 5px 7px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: var(--bg-surface, #ffffff);
      color: var(--text-main);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-arc-book-bar-btn:active {
      border-color: var(--accent, #274c77);
    }
    .vs-arc-bar-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
    }
    .vs-arc-bar-name {
      font-weight: 700;
      color: var(--text-main);
    }
    .vs-arc-test-tag {
      font-style: normal;
      font-size: 10px;
      font-weight: 800;
      color: var(--text-muted);
      margin-left: 4px;
    }
    .vs-arc-bar-val {
      font-size: 11.4px;
      font-weight: 700;
      color: var(--text-muted);
      white-space: nowrap;
    }
    .vs-arc-bar-track {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: var(--border, rgba(100, 116, 139, 0.18));
      overflow: hidden;
    }
    .vs-arc-bar-fill {
      height: 100%;
      border-radius: 999px;
    }
    .vs-arc-chap-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .vs-arc-sides-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 10px;
    }
    .vs-arc-side-box {
      padding: 10px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      border-top-width: 3px;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .vs-arc-side-box--src { border-top-color: #2563eb; }
    .vs-arc-side-box--tgt { border-top-color: #0d9488; }
    .vs-arc-conn-list { display: flex; flex-direction: column; gap: 6px; max-height: 360px; overflow-y: auto; }
    .vs-arc-conn-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
    }
    .vs-ref-search-bar {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 8px;
    }
    .vs-ref-search-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .vs-ref-search-input {
      flex: 1;
      min-width: 0;
      padding: 8px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
    }
    .vs-ref-filter-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
    }
    .vs-ref-count-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 11.5px;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .vs-ref-badge-cross {
      font-size: 10.5px;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(217, 119, 6, 0.14);
      color: #b45309;
    }
    .vs-arc-ch-panel {
      padding: 12px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-arc-ch-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .vs-arc-ch-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(46px, 1fr));
      gap: 5px;
      max-height: 195px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .vs-arc-ch-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 4px 2px;
      min-height: 36px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .vs-arc-ch-btn small {
      font-size: 9.5px;
      font-weight: 700;
      opacity: 0.72;
      line-height: 1.1;
    }
    .vs-arc-ch-btn.is-active {
      background: var(--accent, #274c77) !important;
      color: #ffffff !important;
      border-color: var(--accent, #274c77) !important;
    }
    .vs-arc-ch-links {
      padding-top: 8px;
      border-top: 1px solid var(--border, rgba(0, 0, 0, 0.09));
    }
  `;
  document.head.appendChild(style);
}

export function buildArcsSummaryCardsHtml(data) {
  if (!data) return '';
  const crossPct = data.totalLinks > 0 ? Math.round((data.crossTestamentLinks / data.totalLinks) * 100) : 0;
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Conexões Totais</span>
        <span class="vs-kpi-value">${formatIntBr(data.totalLinks)}</span>
        <span class="vs-kpi-sub">exibindo top ${formatIntBr((data.arcs || []).length)}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Ponte AT &harr; NT</span>
        <span class="vs-kpi-value" style="color:#d97706;">${formatIntBr(data.crossTestamentLinks)}</span>
        <span class="vs-kpi-sub">${crossPct}% do total</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Livros Envolvidos</span>
        <span class="vs-kpi-value">${data.uniqueBooksConnected || 0} / 66</span>
        <span class="vs-kpi-sub">AT: ${formatIntBr(data.otLinks || 0)} &bull; NT: ${formatIntBr(data.ntLinks || 0)}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Recorte</span>
        <span class="vs-kpi-value" style="font-size:13.5px;">${escapeHtml(data.sourceLabel || 'Bíblia')}</span>
        <span class="vs-kpi-sub">&rarr; ${escapeHtml(data.targetLabel || 'Bíblia')}</span>
      </div>
    </div>
  `;
}

export function buildTopConnectionsListHtml(topConnections = []) {
  const list = Array.isArray(topConnections) ? topConnections : [];
  if (!list.length) {
    return '<div style="padding:14px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma referência cruzada encontrada para este recorte.</div>';
  }
  return `
    <div class="vs-arc-conn-list">
      ${list.map((c) => `
        <div class="vs-arc-conn-row">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn" data-arc-jump="${c.fromBook}:${c.fromChapter}:${c.fromVerse}" style="padding:3px 9px;font-size:11.5px;">${escapeHtml(c.fromRef)}</button>
            <span style="font-weight:800;color:var(--text-muted);">&harr;</span>
            <button type="button" class="vs-chip-btn is-active" data-arc-jump="${c.toBook}:${c.toChapter}:${c.toVerse}" style="padding:3px 9px;font-size:11.5px;">${escapeHtml(c.toRef)}</button>
          </div>
          <span style="font-size:11px;font-weight:700;color:var(--text-muted);">peso ${formatIntBr(c.weight)}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function buildGroupOptgroupsHtml(selectedId) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

export function renderArcsTab(containerEl, {
  initialBook = 0,
  initialChapter = 0,
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureVisualArcsStyles();

  let srcType = initialBook > 0 ? 'book' : 'all';
  let srcGroup = 'gospels';
  let srcBook = initialBook > 0 ? initialBook : 43;
  let srcChapter = initialChapter > 0 ? initialChapter : 1;
  let srcVerse = 1;
  let srcVerseOptions = Array.from({ length: 35 }, (_, i) => i + 1);

  let tgtType = 'all';
  let tgtGroup = 'ot';
  let tgtBook = 19;
  let tgtChapter = 1;

  let chartMode = 'ranking';
  let maxArcs = 300;
  let detailBook = initialBook > 0 ? initialBook : 19;
  let detailChapter = initialChapter > 0 ? initialChapter : 0;

  let searchQuery = '';
  let searchFilterKind = 'all';
  let searchSortBy = 'weight';
  let compareBookA = initialBook > 0 ? initialBook : 45;
  let compareBookB = initialBook === 48 ? 45 : 48;

  let running = false;
  let progress = { done: 0, total: 66, percent: 0 };
  let errorMsg = '';
  let data = null;
  let abortCtrl = null;
  let runSeq = 0;
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function formatSideLabel(isSrc) {
    const t = isSrc ? srcType : tgtType;
    const g = isSrc ? srcGroup : tgtGroup;
    const b = isSrc ? srcBook : tgtBook;
    const ch = isSrc ? srcChapter : tgtChapter;
    if (t === 'all') return 'Bíblia';
    if (t === 'group') return getBookGroupById(g).label;
    if (t === 'book') return getBookShortAbbr(b) || getBookName(b);
    if (t === 'chapter') return `${getBookShortAbbr(b)} ${ch}`;
    if (t === 'verse') return `${getBookShortAbbr(b)} ${ch}:${srcVerse}`;
    return 'Bíblia';
  }

  function cancelRun() {
    if (abortCtrl) {
      try { abortCtrl.abort(); } catch (err) { /* noop */ }
      abortCtrl = null;
    }
    running = false;
  }

  async function refreshSourceVerses() {
    const nums = await getVerseNumbersForChapter(srcBook, srcChapter);
    if (destroyed) return;
    srcVerseOptions = nums;
    if (!nums.includes(srcVerse)) srcVerse = nums[0] || 1;
  }

  function buildScopeBoxHtml(side) {
    const isSrc = side === 'src';
    const curType = isSrc ? srcType : tgtType;
    const curGroup = isSrc ? srcGroup : tgtGroup;
    const curBook = isSrc ? srcBook : tgtBook;
    const curCh = isSrc ? srcChapter : tgtChapter;
    const maxCh = CANON_CHAPTER_COUNTS[curBook] || 1;

    const types = isSrc
      ? [['all', 'Bíblia'], ['group', 'Coleção'], ['book', 'Livro'], ['chapter', 'Cap.'], ['verse', 'Vers.']]
      : [['all', 'Bíblia'], ['group', 'Coleção'], ['book', 'Livro'], ['chapter', 'Cap.']];

    let inputs = '';
    if (curType === 'group') {
      inputs = `<select class="vs-select" id="vs-arc-${side}-group">${buildGroupOptgroupsHtml(curGroup)}</select>`;
    } else if (curType === 'book' || curType === 'chapter' || curType === 'verse') {
      const bookOpts = Array.from({ length: 66 }, (_, i) => `<option value="${i + 1}" ${i + 1 === curBook ? 'selected' : ''}>${escapeHtml(getBookName(i + 1))}</option>`).join('');
      const chOpts = (curType === 'chapter' || curType === 'verse')
        ? `<select class="vs-select vs-select--compact" id="vs-arc-${side}-ch">${Array.from({ length: maxCh }, (_, i) => `<option value="${i + 1}" ${i + 1 === curCh ? 'selected' : ''}>Cap. ${i + 1}</option>`).join('')}</select>`
        : '';
      const vSelect = curType === 'verse'
        ? `<select class="vs-select vs-select--compact" id="vs-arc-src-v" aria-label="Versículo">${srcVerseOptions.map((n) => `<option value="${n}" ${n === srcVerse ? 'selected' : ''}>Vers. ${n}</option>`).join('')}</select>`
        : '';
      inputs = `<div class="vs-controls-grid"><select class="vs-select" id="vs-arc-${side}-book">${bookOpts}</select>${chOpts}${vSelect}</div>`;
    }

    return `
      <div class="vs-arc-side-box ${isSrc ? 'vs-arc-side-box--src' : 'vs-arc-side-box--tgt'}">
        <strong style="font-size:11.8px;text-transform:uppercase;color:${isSrc ? '#2563eb' : '#0d9488'};">${isSrc ? 'Origem (De)' : 'Destino (Para)'}</strong>
        <div class="vs-seg-row">
          ${types.map(([id, lbl]) => `<button type="button" class="vs-chip-btn${curType === id ? ' is-active' : ''}" data-arc-stype="${side}:${id}" style="padding:3px 8px;font-size:11px;">${lbl}</button>`).join('')}
        </div>
        ${inputs}
      </div>
    `;
  }

  function buildControlsHtml({ isDropdown = false } = {}) {
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Escopo Bilateral</span>
          <div class="vs-seg-row">
            <select class="vs-select vs-select--compact" id="vs-arc-limit" style="max-width:120px;">
              <option value="150" ${maxArcs === 150 ? 'selected' : ''}>150 ref.</option>
              <option value="300" ${maxArcs === 300 ? 'selected' : ''}>300 ref.</option>
              <option value="500" ${maxArcs === 500 ? 'selected' : ''}>500 ref.</option>
            </select>
            <button type="button" class="vs-chip-btn is-active" id="vs-arc-run">Mapear</button>
          </div>
        </div>
        <div class="vs-arc-sides-grid">
          ${buildScopeBoxHtml('src')}
          ${buildScopeBoxHtml('tgt')}
        </div>
        ${isDropdown ? `
          <div class="vs-card-title" style="margin-top:6px;">Modo de Estudo</div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${chartMode === 'ranking' ? ' is-active' : ''}" data-arc-chart="ranking">Ranking</button>
            <button type="button" class="vs-chip-btn${chartMode === 'search' ? ' is-active' : ''}" data-arc-chart="search">Pesquisar</button>
            <button type="button" class="vs-chip-btn${chartMode === 'compare' ? ' is-active' : ''}" data-arc-chart="compare">Comparar</button>
            <button type="button" class="vs-chip-btn${chartMode === 'chapters' ? ' is-active' : ''}" data-arc-chart="chapters">Capítulos</button>
          </div>
        ` : ''}
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-arc-stype]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [side, t] = (btn.getAttribute('data-arc-stype') || '').split(':');
        if (side === 'src') {
          srcType = t;
          if (srcType === 'verse') await refreshSourceVerses();
        } else {
          tgtType = t;
        }
        notifyTopControls(true);
        run();
      });
    });

    scopeRoot.querySelector('#vs-arc-src-group')?.addEventListener('change', (ev) => {
      srcGroup = ev.target.value;
      notifyTopControls(false);
      run();
    });
    scopeRoot.querySelector('#vs-arc-tgt-group')?.addEventListener('change', (ev) => {
      tgtGroup = ev.target.value;
      notifyTopControls(false);
      run();
    });
    scopeRoot.querySelector('#vs-arc-src-book')?.addEventListener('change', async (ev) => {
      srcBook = Number(ev.target.value) || 1;
      srcChapter = 1;
      srcVerse = 1;
      detailBook = srcBook;
      detailChapter = 0;
      if (srcType === 'verse') await refreshSourceVerses();
      notifyTopControls(true);
      run();
    });
    scopeRoot.querySelector('#vs-arc-tgt-book')?.addEventListener('change', (ev) => {
      tgtBook = Number(ev.target.value) || 1;
      tgtChapter = 1;
      notifyTopControls(true);
      run();
    });
    scopeRoot.querySelector('#vs-arc-src-ch')?.addEventListener('change', async (ev) => {
      srcChapter = Number(ev.target.value) || 1;
      srcVerse = 1;
      if (srcType === 'verse') await refreshSourceVerses();
      notifyTopControls(true);
      run();
    });
    scopeRoot.querySelector('#vs-arc-tgt-ch')?.addEventListener('change', (ev) => {
      tgtChapter = Number(ev.target.value) || 1;
      notifyTopControls(false);
      run();
    });
    scopeRoot.querySelector('#vs-arc-src-v')?.addEventListener('change', (ev) => {
      srcVerse = Math.max(1, Number(ev.target.value) || 1);
      notifyTopControls(false);
      run();
    });
    scopeRoot.querySelector('#vs-arc-limit')?.addEventListener('change', (ev) => {
      maxArcs = Number(ev.target.value) || 300;
      notifyTopControls(false);
      run();
    });

    scopeRoot.querySelector('#vs-arc-run')?.addEventListener('click', () => {
      if (isDropdown && typeof closeTopControls === 'function') closeTopControls();
      run();
    });

    scopeRoot.querySelectorAll('[data-arc-chart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chartMode = btn.getAttribute('data-arc-chart') || 'ranking';
        notifyTopControls(true);
        render();
      });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const chartMap = { ranking: 'Ranking', search: 'Pesquisar', compare: 'Comparar', chapters: 'Capítulos' };
        const chartLbl = chartMap[chartMode] || 'Ranking';
        if (srcType === 'all' && tgtType === 'all') {
          return `Toda a Bíblia • ${chartLbl}`;
        }
        return `${formatSideLabel(true)} → ${formatSideLabel(false)} • ${chartLbl}`;
      },
      hasDot: () => Boolean(
        srcType !== 'all' ||
        tgtType !== 'all' ||
        chartMode !== 'ranking' ||
        maxArcs !== 300
      ),
      buildHtml: () => buildControlsHtml({ isDropdown: true }),
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true }),
      onRefresh: () => run()
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const focusBook = srcType === 'book' ? srcBook : 0;
    const activeChapterBook = focusBook > 0 ? focusBook : detailBook;

    let vizHtml = '';
    if (data) {
      if (chartMode === 'search') {
        vizHtml = buildRefsSearchHtml(data, {
          query: searchQuery,
          filterKind: searchFilterKind,
          sortBy: searchSortBy
        });
      } else if (chartMode === 'compare') {
        vizHtml = buildRefsCompareHtml(data, {
          bookA: compareBookA,
          bookB: compareBookB
        });
      } else if (chartMode === 'chapters') {
        vizHtml = buildBookChaptersDetailHtml(data, activeChapterBook, detailChapter, CANON_CHAPTER_COUNTS, {
          isIsolated: focusBook === activeChapterBook,
          showBookPicker: true
        });
      } else {
        vizHtml = buildArcsRankingHtml(data, { focusBook });
      }
    }

    const emptyNotice = (data && data.loadedFilesCount === 0)
      ? `<section class="vs-card"><div style="font-size:12.5px;color:#b45309;font-weight:700;">Nenhum arquivo de referências cruzadas foi encontrado para a origem selecionada. Verifique se a pasta <code>www/data/xrefs/</code> está presente no APK.</div></section>`
      : '';

    const chartTitles = {
      ranking: 'Ranking de Livros, Blocos e Capítulos',
      search: 'Pesquisar Referências Cruzadas',
      compare: 'Comparar Referências entre Livros',
      chapters: 'Explorador de Capítulos e Ligações'
    };

    containerEl.innerHTML = `
      ${docked ? '' : buildControlsHtml({ isDropdown: false })}

      ${running ? `
        <section class="vs-progress-box">
          <div style="font-weight:700;">Mapeando referências cruzadas...</div>
          <div style="font-size:12px;color:var(--text-muted);">${progress.done} de ${progress.total} livro(s) (${progress.percent}%)</div>
          <div class="vs-progress-track"><div class="vs-progress-fill" style="width:${Math.max(4, progress.percent)}%;"></div></div>
          <button type="button" class="vs-chip-btn" id="vs-arc-cancel">Cancelar</button>
        </section>
      ` : ''}

      ${errorMsg ? `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(errorMsg)}</div></section>` : ''}
      ${!running && !errorMsg ? emptyNotice : ''}

      ${!running && !errorMsg && data ? `
        ${buildArcsSummaryCardsHtml(data)}
        <section class="vs-card">
          ${docked ? `
            <div class="vs-card-head">
              <span class="vs-card-title">${escapeHtml(chartTitles[chartMode] || chartTitles.ranking)}</span>
              <span style="font-size:11.5px;color:var(--text-muted);">top ${maxArcs} referências</span>
            </div>
          ` : `
            <div class="vs-card-head">
              <div class="vs-seg-row">
                <button type="button" class="vs-chip-btn${chartMode === 'ranking' ? ' is-active' : ''}" data-arc-chart="ranking" style="padding:4px 9px;font-size:11.5px;">Ranking</button>
                <button type="button" class="vs-chip-btn${chartMode === 'search' ? ' is-active' : ''}" data-arc-chart="search" style="padding:4px 9px;font-size:11.5px;">Pesquisar</button>
                <button type="button" class="vs-chip-btn${chartMode === 'compare' ? ' is-active' : ''}" data-arc-chart="compare" style="padding:4px 9px;font-size:11.5px;">Comparar</button>
                <button type="button" class="vs-chip-btn${chartMode === 'chapters' ? ' is-active' : ''}" data-arc-chart="chapters" style="padding:4px 9px;font-size:11.5px;">Capítulos</button>
              </div>
            </div>
          `}
          ${vizHtml}
        </section>
        ${chartMode === 'ranking' ? `
          <section class="vs-card">
            <div class="vs-card-head">
              <span class="vs-card-title">Conexões Mais Fortes</span>
              <span style="font-size:11.5px;color:var(--text-muted);">toque para abrir na Bíblia</span>
            </div>
            ${buildTopConnectionsListHtml(data.topConnections)}
          </section>
        ` : ''}
      ` : ''}
    `;

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    }

    containerEl.querySelector('#vs-arc-cancel')?.addEventListener('click', () => {
      cancelRun();
      errorMsg = 'Mapeamento interrompido.';
      render();
    });

    containerEl.querySelectorAll('[data-arc-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = Number(btn.getAttribute('data-arc-book')) || 0;
        if (!b) return;
        detailBook = b;
        detailChapter = 0;
        chartMode = 'chapters';
        notifyTopControls(true);
        render();
      });
    });

    // Eventos da aba Pesquisar
    const searchInput = containerEl.querySelector('#vs-ref-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (ev) => {
        const val = ev.target.value || '';
        const pos = ev.target.selectionStart || val.length;
        searchQuery = val;
        render();
        const nextInp = containerEl.querySelector('#vs-ref-search-input');
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(pos, pos); } catch {}
        }
      });
    }
    containerEl.querySelector('#vs-ref-search-clear')?.addEventListener('click', () => {
      searchQuery = '';
      render();
    });
    containerEl.querySelectorAll('[data-ref-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        searchFilterKind = btn.getAttribute('data-ref-filter') || 'all';
        render();
      });
    });
    containerEl.querySelectorAll('[data-ref-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        searchSortBy = btn.getAttribute('data-ref-sort') || 'weight';
        render();
      });
    });

    // Eventos da aba Comparar
    containerEl.querySelectorAll('[data-ref-cmp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [a, b] = (btn.getAttribute('data-ref-cmp-preset') || '').split(':').map(Number);
        if (a > 0 && b > 0) {
          compareBookA = a;
          compareBookB = b;
          render();
        }
      });
    });
    containerEl.querySelector('#vs-ref-cmp-a')?.addEventListener('change', (ev) => {
      compareBookA = Number(ev.target.value) || 45;
      render();
    });
    containerEl.querySelector('#vs-ref-cmp-b')?.addEventListener('change', (ev) => {
      compareBookB = Number(ev.target.value) || 48;
      render();
    });

    // Eventos da aba Capítulos
    containerEl.querySelector('#vs-ref-ch-book')?.addEventListener('change', (ev) => {
      detailBook = Number(ev.target.value) || 19;
      detailChapter = 0;
      render();
    });
    containerEl.querySelectorAll('[data-arc-select-ch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = Number(btn.getAttribute('data-arc-select-ch')) || 0;
        if (ch > 0) {
          detailChapter = ch;
          render();
        }
      });
    });
    containerEl.querySelectorAll('[data-arc-isolate-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = Number(btn.getAttribute('data-arc-isolate-book')) || 0;
        if (!b) return;
        if (srcType === 'book' && srcBook === b) {
          srcType = 'all';
        } else {
          srcType = 'book';
          srcBook = b;
          detailBook = b;
        }
        notifyTopControls(true);
        run();
      });
    });

    containerEl.querySelectorAll('[data-arc-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-arc-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  async function run() {
    if (destroyed) return;
    cancelRun();
    const seq = ++runSeq;
    abortCtrl = new AbortController();
    running = true;
    errorMsg = '';
    progress = { done: 0, total: 66, percent: 0 };
    render();

    const sourceScope = { type: srcType, groupId: srcGroup, book: srcBook, chapter: srcChapter, verse: srcVerse };
    const targetScope = { type: tgtType, groupId: tgtGroup, book: tgtBook, chapter: tgtChapter };

    try {
      const res = await buildCrossRefArcsData({
        sourceScope,
        targetScope,
        maxArcs,
        topListLimit: 50,
        signal: abortCtrl.signal,
        onProgress: (p) => { if (!destroyed && seq === runSeq) { progress = p; render(); } }
      });
      if (destroyed || seq !== runSeq) return;
      running = false;
      abortCtrl = null;
      data = res;
      notifyTopControls(false);
      render();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      running = false;
      abortCtrl = null;
      if (err && err.message === 'Análise cancelada.') return;
      errorMsg = err && err.message ? err.message : 'Erro ao carregar referências cruzadas.';
      render();
    }
  }

  run();
  return () => {
    destroyed = true;
    cancelRun();
  };
}

// FIM visual-studio-arcs.js
