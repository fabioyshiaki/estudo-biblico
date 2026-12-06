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

const BOOK_START_OFFSET = {};
let totalCanonChapters = 0;
for (let b = 1; b <= 66; b++) {
  BOOK_START_OFFSET[b] = totalCanonChapters;
  totalCanonChapters += CANON_CHAPTER_COUNTS[b] || 1;
}

function getCanonPositionX(book, chapter, width, padX) {
  const start = BOOK_START_OFFSET[book] || 0;
  const ch = Math.max(1, Number(chapter) || 1);
  const ratio = (start + ch - 0.5) / Math.max(1, totalCanonChapters);
  return padX + ratio * (width - padX * 2);
}

function getArcColor(arc, colorMode) {
  if (colorMode === 'testament') {
    if (arc.isCrossTestament) return '#d97706';
    return arc.fromBook <= 39 ? '#2563eb' : '#0d9488';
  }
  const dist = Math.abs((BOOK_START_OFFSET[arc.toBook] || 0) - (BOOK_START_OFFSET[arc.fromBook] || 0));
  const hue = Math.round((dist / Math.max(1, totalCanonChapters)) * 280);
  return `hsl(${hue}, 78%, 48%)`;
}

export function ensureVisualArcsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-arcs-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-arcs-styles';
  style.textContent = `
    .vs-arc-stage {
      width: 100%;
      overflow-x: auto;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 8px;
      -webkit-overflow-scrolling: touch;
    }
    [data-theme="dark"] .vs-arc-stage { background: #10151c; }
    .vs-arc-svg { display: block; width: 100%; min-width: 600px; height: auto; user-select: none; }
    .vs-arc-bi-svg { display: block; width: 100%; min-width: 480px; height: auto; user-select: none; }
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
    .vs-arc-matrix-wrap {
      width: 100%;
      overflow-x: auto;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
    }
    .vs-arc-matrix { border-collapse: collapse; width: 100%; min-width: 420px; font-size: 11px; }
    .vs-arc-matrix th, .vs-arc-matrix td {
      padding: 5px 6px;
      text-align: center;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      white-space: nowrap;
    }
    .vs-arc-matrix th { background: var(--bg-app, #f7f5f0); font-weight: 800; color: var(--text-muted, #626d7a); }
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
        <span class="vs-kpi-label">Ponte AT ↔ NT</span>
        <span class="vs-kpi-value" style="color:#d97706;">${formatIntBr(data.crossTestamentLinks)}</span>
        <span class="vs-kpi-sub">${crossPct}% do total</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Livros Envolvidos</span>
        <span class="vs-kpi-value">${data.uniqueBooksConnected || 0} / 66</span>
        <span class="vs-kpi-sub">AT: ${formatIntBr(data.otLinks || 0)} • NT: ${formatIntBr(data.ntLinks || 0)}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Recorte</span>
        <span class="vs-kpi-value" style="font-size:13.5px;">${escapeHtml(data.sourceLabel || 'Bíblia')}</span>
        <span class="vs-kpi-sub">&rarr; ${escapeHtml(data.targetLabel || 'Bíblia')}</span>
      </div>
    </div>
  `;
}

export function buildArcsDiagramSvgHtml(data, { focusBook = 0, colorMode = 'spectrum' } = {}) {
  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];
  if (!arcs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma referência cruzada encontrada para este recorte.</div>';
  }
  const W = 920;
  const H = 310;
  const PAD_X = 16;
  const BASE_Y = 264;

  const pathsHtml = arcs.map((arc) => {
    const x1 = getCanonPositionX(arc.fromBook, arc.fromChapter, W, PAD_X);
    const x2 = getCanonPositionX(arc.toBook, arc.toChapter, W, PAD_X);
    const span = Math.abs(x2 - x1);
    const ctrlY = Math.max(12, BASE_Y - Math.min(238, span * 0.42 + 16));
    const midX = (x1 + x2) / 2;
    const stroke = getArcColor(arc, colorMode);
    return `<path d="M ${x1.toFixed(1)} ${BASE_Y} Q ${midX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${BASE_Y}" fill="none" stroke="${stroke}" stroke-opacity="0.46" stroke-width="1.15"></path>`;
  }).join('');

  const barsHtml = [];
  for (let b = 1; b <= 66; b++) {
    const xStart = PAD_X + ((BOOK_START_OFFSET[b] || 0) / totalCanonChapters) * (W - PAD_X * 2);
    const barW = Math.max(2, ((CANON_CHAPTER_COUNTS[b] || 1) / totalCanonChapters) * (W - PAD_X * 2) - 0.8);
    const isOT = b <= 39;
    const isFocus = focusBook > 0 && focusBook === b;
    const fill = isFocus ? '#e11d48' : (isOT ? (b % 2 === 0 ? '#3b82f6' : '#1d4ed8') : (b % 2 === 0 ? '#14b8a6' : '#0f766e'));
    barsHtml.push(`
      <rect x="${xStart.toFixed(1)}" y="${BASE_Y + 2}" width="${barW.toFixed(1)}" height="${isFocus ? 16 : 12}" rx="1.5" fill="${fill}" data-arc-book="${b}" style="cursor:pointer;">
        <title>${escapeHtml(getBookName(b))} (${CANON_CHAPTER_COUNTS[b]} caps.)</title>
      </rect>
    `);
  }

  const ntSplitX = PAD_X + ((BOOK_START_OFFSET[40] || 929) / totalCanonChapters) * (W - PAD_X * 2);

  return `
    <div class="vs-arc-stage">
      <svg class="vs-arc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Diagrama de Arcos de Referências Cruzadas">
        ${pathsHtml}
        <line x1="${ntSplitX.toFixed(1)}" y1="14" x2="${ntSplitX.toFixed(1)}" y2="${BASE_Y + 22}" stroke="var(--text-muted,#64748b)" stroke-dasharray="3 3" stroke-opacity="0.45"></line>
        ${barsHtml.join('')}
        <text x="${(PAD_X + (ntSplitX - PAD_X) / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="800" fill="#2563eb">ANTIGO TESTAMENTO (39 livros)</text>
        <text x="${(ntSplitX + (W - PAD_X - ntSplitX) / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="800" fill="#0d9488">NOVO TESTAMENTO (27 livros)</text>
      </svg>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
      Toque em qualquer bloco de livro na barra inferior para isolar ou restaurar.
    </div>
  `;
}

export function buildArcsBipartiteSvgHtml(data, { colorMode = 'spectrum' } = {}) {
  const pairs = (Array.isArray(data && data.bookPairs) ? data.bookPairs : []).slice(0, 55);
  if (!pairs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma ligação entre livros encontrada neste recorte.</div>';
  }

  const leftBooks = Array.from(new Set(pairs.map((p) => p.fromBook))).sort((a, b) => a - b);
  const rightBooks = Array.from(new Set(pairs.map((p) => p.toBook))).sort((a, b) => a - b);

  const maxRows = Math.max(leftBooks.length, rightBooks.length, 4);
  const ROW_H = 24;
  const TOP_PAD = 28;
  const H = TOP_PAD + maxRows * ROW_H + 18;
  const W = 620;
  const LEFT_X = 115;
  const RIGHT_X = W - 115;

  const leftY = new Map();
  leftBooks.forEach((b, i) => {
    const step = (H - TOP_PAD - 18) / Math.max(1, leftBooks.length);
    leftY.set(b, TOP_PAD + i * step + step / 2);
  });

  const rightY = new Map();
  rightBooks.forEach((b, i) => {
    const step = (H - TOP_PAD - 18) / Math.max(1, rightBooks.length);
    rightY.set(b, TOP_PAD + i * step + step / 2);
  });

  const maxCount = Math.max(1, pairs[0].count || 1);

  const curvesHtml = pairs.map((p) => {
    const y1 = leftY.get(p.fromBook) || TOP_PAD;
    const y2 = rightY.get(p.toBook) || TOP_PAD;
    const ratio = p.count / maxCount;
    const strokeW = (1.1 + ratio * 3.8).toFixed(1);
    const isCross = (p.fromBook <= 39) !== (p.toBook <= 39);
    const color = colorMode === 'testament'
      ? (isCross ? '#d97706' : (p.fromBook <= 39 ? '#2563eb' : '#0d9488'))
      : `hsl(${Math.round(((p.fromBook * 17 + p.toBook * 11) % 300))}, 72%, 46%)`;

    const c1x = LEFT_X + (RIGHT_X - LEFT_X) * 0.38;
    const c2x = RIGHT_X - (RIGHT_X - LEFT_X) * 0.38;

    return `
      <path d="M ${LEFT_X + 6} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${y1.toFixed(1)}, ${c2x.toFixed(1)} ${y2.toFixed(1)}, ${RIGHT_X - 6} ${y2.toFixed(1)}"
        fill="none" stroke="${color}" stroke-opacity="${(0.28 + ratio * 0.58).toFixed(2)}" stroke-width="${strokeW}">
        <title>${escapeHtml(getBookName(p.fromBook))} → ${escapeHtml(getBookName(p.toBook))}: ${formatIntBr(p.count)} conexão(ões)</title>
      </path>
    `;
  }).join('');

  const leftNodesHtml = leftBooks.map((b) => {
    const y = leftY.get(b);
    return `
      <g>
        <text x="${LEFT_X - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" font-weight="700" fill="currentColor">${escapeHtml(getBookName(b).slice(0, 15))}</text>
        <circle cx="${LEFT_X}" cy="${y.toFixed(1)}" r="4" fill="#2563eb"></circle>
      </g>
    `;
  }).join('');

  const rightNodesHtml = rightBooks.map((b) => {
    const y = rightY.get(b);
    return `
      <g>
        <circle cx="${RIGHT_X}" cy="${y.toFixed(1)}" r="4" fill="#0d9488"></circle>
        <text x="${RIGHT_X + 6}" y="${(y + 4).toFixed(1)}" text-anchor="start" font-size="11" font-weight="700" fill="currentColor">${escapeHtml(getBookName(b).slice(0, 15))}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="vs-arc-stage">
      <svg class="vs-arc-bi-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico Bipartido Vertical de Referências Cruzadas">
        <text x="${LEFT_X}" y="16" text-anchor="end" font-size="11" font-weight="900" fill="#2563eb">ORIGEM</text>
        <text x="${RIGHT_X}" y="16" text-anchor="start" font-size="11" font-weight="900" fill="#0d9488">DESTINO</text>
        ${curvesHtml}
        ${leftNodesHtml}
        ${rightNodesHtml}
      </svg>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
      Espessura da linha proporcional à quantidade de referências cruzadas entre os livros (top ${pairs.length} pares).
    </div>
  `;
}

export function buildArcsMatrixHtml(data) {
  const pairs = Array.isArray(data && data.bookPairs) ? data.bookPairs : [];
  if (!pairs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Sem dados suficientes para a matriz de calor.</div>';
  }

  const srcTotals = new Map();
  const tgtTotals = new Map();
  const cellMap = new Map();
  let maxCell = 1;

  for (const p of pairs) {
    srcTotals.set(p.fromBook, (srcTotals.get(p.fromBook) || 0) + p.count);
    tgtTotals.set(p.toBook, (tgtTotals.get(p.toBook) || 0) + p.count);
    cellMap.set(`${p.fromBook}:${p.toBook}`, p.count);
    if (p.count > maxCell) maxCell = p.count;
  }

  const rows = Array.from(srcTotals.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14).map((x) => x[0]).sort((a, b) => a - b);
  const cols = Array.from(tgtTotals.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14).map((x) => x[0]).sort((a, b) => a - b);

  return `
    <div class="vs-arc-matrix-wrap">
      <table class="vs-arc-matrix">
        <thead>
          <tr>
            <th>Origem ↓ / Destino →</th>
            ${cols.map((c) => `<th title="${escapeHtml(getBookName(c))}">${escapeHtml(getBookShortAbbr(c))}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rows.map((r) => `
            <tr>
              <th style="text-align:left;" title="${escapeHtml(getBookName(r))}">${escapeHtml(getBookShortAbbr(r))}</th>
              ${cols.map((c) => {
                const val = cellMap.get(`${r}:${c}`) || 0;
                if (!val) return '<td style="opacity:0.25;">·</td>';
                const alpha = (0.16 + (val / maxCell) * 0.76).toFixed(2);
                const textColor = (val / maxCell) > 0.55 ? '#ffffff' : 'inherit';
                return `<td style="background:rgba(37,97,160,${alpha});color:${textColor};font-weight:800;" title="${escapeHtml(getBookName(r))} → ${escapeHtml(getBookName(c))}: ${formatIntBr(val)}">${val}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
      Exibindo os ${rows.length} livros de origem × ${cols.length} livros de destino com maior densidade de ligações.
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

  let chartMode = 'bipartite';
  let colorMode = 'spectrum';
  let maxArcs = 300;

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
              <option value="150" ${maxArcs === 150 ? 'selected' : ''}>150 arcos</option>
              <option value="300" ${maxArcs === 300 ? 'selected' : ''}>300 arcos</option>
              <option value="500" ${maxArcs === 500 ? 'selected' : ''}>500 arcos</option>
            </select>
            <button type="button" class="vs-chip-btn is-active" id="vs-arc-run">&#127752; Mapear</button>
          </div>
        </div>
        <div class="vs-arc-sides-grid">
          ${buildScopeBoxHtml('src')}
          ${buildScopeBoxHtml('tgt')}
        </div>
        ${isDropdown ? `
          <div class="vs-card-title" style="margin-top:6px;">Visualização e Cores</div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${chartMode === 'bipartite' ? ' is-active' : ''}" data-arc-chart="bipartite">&#8644; Lado a Lado</button>
            <button type="button" class="vs-chip-btn${chartMode === 'arcs' ? ' is-active' : ''}" data-arc-chart="arcs">&#127752; Arcos</button>
            <button type="button" class="vs-chip-btn${chartMode === 'matrix' ? ' is-active' : ''}" data-arc-chart="matrix">&#9638; Matriz</button>
          </div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${colorMode === 'spectrum' ? ' is-active' : ''}" data-arc-col="spectrum">Cores: Espectro</button>
            <button type="button" class="vs-chip-btn${colorMode === 'testament' ? ' is-active' : ''}" data-arc-col="testament">Cores: AT / NT</button>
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
        chartMode = btn.getAttribute('data-arc-chart') || 'bipartite';
        notifyTopControls(true);
        render();
      });
    });
    scopeRoot.querySelectorAll('[data-arc-col]').forEach((btn) => {
      btn.addEventListener('click', () => {
        colorMode = btn.getAttribute('data-arc-col') || 'spectrum';
        notifyTopControls(true);
        render();
      });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const chartMap = { bipartite: 'Lado a Lado', arcs: 'Arcos', matrix: 'Matriz' };
        const chartLbl = chartMap[chartMode] || 'Lado a Lado';
        if (srcType === 'all' && tgtType === 'all') {
          return `Toda a Bíblia • ${chartLbl}`;
        }
        return `${formatSideLabel(true)} → ${formatSideLabel(false)} • ${chartLbl}`;
      },
      hasDot: () => Boolean(
        srcType !== 'all' ||
        tgtType !== 'all' ||
        chartMode !== 'bipartite' ||
        colorMode !== 'spectrum' ||
        maxArcs !== 300
      ),
      buildHtml: () => buildControlsHtml({ isDropdown: true }),
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true }),
      onRefresh: () => run()
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    let vizHtml = '';
    if (data) {
      if (chartMode === 'bipartite') vizHtml = buildArcsBipartiteSvgHtml(data, { colorMode });
      else if (chartMode === 'matrix') vizHtml = buildArcsMatrixHtml(data);
      else vizHtml = buildArcsDiagramSvgHtml(data, { focusBook: srcType === 'book' ? srcBook : 0, colorMode });
    }

    const emptyNotice = (data && data.loadedFilesCount === 0)
      ? `<section class="vs-card"><div style="font-size:12.5px;color:#b45309;font-weight:700;">Nenhum arquivo de referências cruzadas foi encontrado para a origem selecionada. Verifique se a pasta <code>www/data/xrefs/</code> está presente no APK.</div></section>`
      : '';

    const chartTitles = {
      bipartite: 'Fluxo Lado a Lado (Origem → Destino)',
      arcs: 'Diagrama de Arcos Canônicos',
      matrix: 'Matriz de Densidade entre Livros'
    };
    const colorLabel = colorMode === 'testament' ? 'AT / NT' : 'Espectro';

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
              <span class="vs-card-title">${escapeHtml(chartTitles[chartMode] || chartTitles.bipartite)}</span>
              <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(colorLabel)} • até ${maxArcs} arcos</span>
            </div>
          ` : `
            <div class="vs-card-head">
              <div class="vs-seg-row">
                <button type="button" class="vs-chip-btn${chartMode === 'bipartite' ? ' is-active' : ''}" data-arc-chart="bipartite" style="padding:4px 9px;font-size:11.5px;">&#8644; Lado a Lado</button>
                <button type="button" class="vs-chip-btn${chartMode === 'arcs' ? ' is-active' : ''}" data-arc-chart="arcs" style="padding:4px 9px;font-size:11.5px;">&#127752; Arcos</button>
                <button type="button" class="vs-chip-btn${chartMode === 'matrix' ? ' is-active' : ''}" data-arc-chart="matrix" style="padding:4px 9px;font-size:11.5px;">&#9638; Matriz</button>
              </div>
              <div class="vs-seg-row">
                <button type="button" class="vs-chip-btn${colorMode === 'spectrum' ? ' is-active' : ''}" data-arc-col="spectrum" style="padding:3px 8px;font-size:11px;">Espectro</button>
                <button type="button" class="vs-chip-btn${colorMode === 'testament' ? ' is-active' : ''}" data-arc-col="testament" style="padding:3px 8px;font-size:11px;">AT / NT</button>
              </div>
            </div>
          `}
          ${vizHtml}
        </section>
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Conexões Mais Fortes</span>
            <span style="font-size:11.5px;color:var(--text-muted);">toque para abrir na Bíblia</span>
          </div>
          ${buildTopConnectionsListHtml(data.topConnections)}
        </section>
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

    containerEl.querySelectorAll('[data-arc-book]').forEach((rect) => {
      rect.addEventListener('click', () => {
        const b = Number(rect.getAttribute('data-arc-book')) || 0;
        if (!b) return;
        if (srcType === 'book' && srcBook === b) srcType = 'all';
        else { srcType = 'book'; srcBook = b; }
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
  return () => { destroyed = true; cancelRun(); };
}

// FIM visual-studio-arcs.js
