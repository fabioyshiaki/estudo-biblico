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
  buildInteractiveStageToolbarHtml,
  buildBookChaptersDetailHtml,
  buildArcsChapterHeatmapSvgHtml,
  buildArcsBlockFlowSvgHtml,
  buildArcsRankingHtml,
  attachSvgPanZoom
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
      position: relative;
      width: 100%;
      overflow: hidden;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 8px;
      box-sizing: border-box;
    }
    .vs-arc-stage--pz {
      touch-action: pan-y;
      cursor: default;
    }
    .vs-arc-stage--pz.is-zoomed {
      touch-action: none;
      cursor: grab;
    }
    .vs-arc-stage--pz.is-zoomed:active {
      cursor: grabbing;
    }
    .vs-arc-pz-bar {
      position: absolute;
      top: 8px;
      right: 8px;
      z-index: 4;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-surface, rgba(255, 255, 255, 0.92));
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
    }
    .vs-arc-pz-btn {
      min-width: 28px;
      height: 26px;
      padding: 0 6px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
      font-weight: 800;
      cursor: pointer;
    }
    .vs-arc-pz-btn--pct {
      font-size: 11px;
      font-weight: 700;
      min-width: 42px;
      color: var(--text-muted, #5a616a);
    }
    .vs-arc-pz-btn:active {
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
    }
    .vs-arc-pz-canvas {
      width: 100%;
      transform-origin: center center;
      will-change: transform;
    }
    [data-theme="dark"] .vs-arc-stage,
    [data-theme="midnight"] .vs-arc-stage,
    [data-theme="oled"] .vs-arc-stage { background: #10151c; }
    .vs-arc-svg { display: block; width: 100%; height: auto; user-select: none; }
    .vs-arc-stage-hint {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 6px;
    }
    .vs-arc-legend-dots {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
    }
    .vs-arc-legend-dots > span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .vs-arc-legend-dots i {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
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
    .vs-arc-ch-panel {
      margin-top: 10px;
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
    .vs-arc-ch-svg-wrap {
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      background: var(--bg-surface, #ffffff);
      padding: 6px;
    }
    [data-theme="dark"] .vs-arc-ch-svg-wrap,
    [data-theme="midnight"] .vs-arc-ch-svg-wrap,
    [data-theme="oled"] .vs-arc-ch-svg-wrap { background: #10151c; }
    .vs-arc-ch-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(46px, 1fr));
      gap: 5px;
      max-height: 185px;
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

export function buildArcsDiagramSvgHtml(data, { focusBook = 0, detailBook = 0, detailChapter = 0, colorMode = 'spectrum' } = {}) {
  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];
  if (!arcs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma referência cruzada encontrada para este recorte.</div>';
  }
  const W = 1400;
  const H = 440;
  const PAD_X = 24;
  const BASE_Y = 368;
  const maxWeight = Math.max(1, ...arcs.map((a) => Number(a.weight) || 1));
  const activeBook = detailBook > 0 ? detailBook : focusBook;

  const bookActivity = new Map();
  for (const arc of arcs) {
    bookActivity.set(arc.fromBook, (bookActivity.get(arc.fromBook) || 0) + 1);
    bookActivity.set(arc.toBook, (bookActivity.get(arc.toBook) || 0) + 1);
  }

  const orderedArcs = arcs.slice().sort((a, b) => (Number(a.weight) || 1) - (Number(b.weight) || 1));

  const pathsHtml = orderedArcs.map((arc) => {
    const x1 = getCanonPositionX(arc.fromBook, arc.fromChapter, W, PAD_X);
    const x2 = getCanonPositionX(arc.toBook, arc.toChapter, W, PAD_X);
    const span = Math.abs(x2 - x1);
    const ctrlY = Math.max(18, BASE_Y - Math.min(334, span * 0.44 + 26));
    const midX = (x1 + x2) / 2;
    const isHit = activeBook > 0 && (arc.fromBook === activeBook || arc.toBook === activeBook);
    const stroke = getArcColor(arc, colorMode);
    const wRatio = (Number(arc.weight) || 1) / maxWeight;
    const strokeW = (isHit ? (1.15 + wRatio * 1.45) : (0.8 + wRatio * 1.25)).toFixed(2);
    const baseOp = 0.30 + wRatio * 0.48;
    const opacity = (activeBook > 0 ? (isHit ? Math.min(0.92, baseOp + 0.25) : baseOp * 0.35) : baseOp).toFixed(2);
    return `<path d="M ${x1.toFixed(1)} ${BASE_Y} Q ${midX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${BASE_Y}" fill="none" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${strokeW}" vector-effect="non-scaling-stroke"></path>`;
  }).join('');

  const barsHtml = [];
  const ticksHtml = [];
  const labelsHtml = [];
  let lastLabelX = -100;
  for (let b = 1; b <= 66; b++) {
    const nCh = CANON_CHAPTER_COUNTS[b] || 1;
    const xStart = PAD_X + ((BOOK_START_OFFSET[b] || 0) / totalCanonChapters) * (W - PAD_X * 2);
    const fullW = (nCh / totalCanonChapters) * (W - PAD_X * 2);
    const barW = Math.max(2.6, fullW - 0.9);
    const midX = xStart + barW / 2;
    const isOT = b <= 39;
    const isFocus = activeBook > 0 && activeBook === b;
    const fill = isFocus ? '#e11d48' : (isOT ? (b % 2 === 0 ? '#3b82f6' : '#1d4ed8') : (b % 2 === 0 ? '#14b8a6' : '#0f766e'));
    const barH = isFocus ? 18 : 14;
    barsHtml.push(`
      <rect x="${xStart.toFixed(1)}" y="${BASE_Y + 2}" width="${barW.toFixed(1)}" height="${barH}" rx="1.6" fill="${fill}" data-arc-book="${b}" style="cursor:pointer;">
        <title>${escapeHtml(getBookName(b))} (${nCh} caps.) — toque para ver capítulos</title>
      </rect>
    `);

    if (nCh > 1 && barW >= 6) {
      const chStep = fullW / nCh;
      const tickEvery = chStep >= 2.2 ? 1 : (chStep >= 1.1 ? 2 : 5);
      for (let c = tickEvery; c < nCh; c += tickEvery) {
        const tx = xStart + c * chStep;
        ticksHtml.push(`<line x1="${tx.toFixed(1)}" y1="${BASE_Y + 2}" x2="${tx.toFixed(1)}" y2="${BASE_Y + 2 + barH}" stroke="#ffffff" stroke-opacity="0.38" stroke-width="0.6" vector-effect="non-scaling-stroke" pointer-events="none"></line>`);
      }
    }

    const activeCnt = bookActivity.get(b) || 0;
    const isLandmark = b === 1 || b === 19 || b === 23 || b === 40 || b === 45 || b === 66;
    if (isFocus || ((midX - lastLabelX) >= 24 && (barW >= 12 || activeCnt > 0 || isLandmark))) {
      lastLabelX = midX;
      labelsHtml.push(`
        <text x="${midX.toFixed(1)}" y="${BASE_Y + 34}" text-anchor="middle" font-size="${isFocus ? '12' : '10'}" font-weight="${isFocus ? '900' : '700'}" fill="${isFocus ? '#e11d48' : 'var(--text-muted,#5a616a)'}" data-arc-book="${b}" style="cursor:pointer;">
          ${escapeHtml(getBookShortAbbr(b))}
        </text>
      `);
    }
  }

  const ntSplitX = PAD_X + ((BOOK_START_OFFSET[40] || 929) / totalCanonChapters) * (W - PAD_X * 2);

  return `
    <div class="vs-arc-stage vs-arc-stage--pz" data-arc-pz-stage="1">
      ${buildInteractiveStageToolbarHtml()}
      <div class="vs-arc-pz-canvas" data-arc-pz-canvas="1">
        <svg class="vs-arc-svg" data-arc-pz-svg="1" data-vb="0 0 ${W} ${H}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" role="img" aria-label="Diagrama de Arcos de Referências Cruzadas">
          ${pathsHtml}
          <line x1="${ntSplitX.toFixed(1)}" y1="16" x2="${ntSplitX.toFixed(1)}" y2="${BASE_Y + 38}" stroke="var(--text-muted,#64748b)" stroke-dasharray="4 4" stroke-opacity="0.45" vector-effect="non-scaling-stroke"></line>
          ${barsHtml.join('')}
          ${ticksHtml.join('')}
          ${labelsHtml.join('')}
          <text x="${(PAD_X + (ntSplitX - PAD_X) / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="13" font-weight="800" fill="#2563eb">ANTIGO TESTAMENTO (39 livros)</text>
          <text x="${(ntSplitX + (W - PAD_X - ntSplitX) / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="13" font-weight="800" fill="#0d9488">NOVO TESTAMENTO (27 livros)</text>
        </svg>
      </div>
    </div>
    <div class="vs-arc-stage-hint">
      <span>Use pinça ou + / &minus; para dar zoom vetorial nítido. Toque em qualquer livro para ver os capítulos e suas ligações.</span>
    </div>
    ${activeBook > 0 ? buildBookChaptersDetailHtml(data, activeBook, detailChapter, CANON_CHAPTER_COUNTS, { isIsolated: focusBook === activeBook }) : ''}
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

  let chartMode = 'arcs';
  let colorMode = 'spectrum';
  let maxArcs = 300;
  let detailBook = initialBook > 0 ? initialBook : 0;
  let detailChapter = initialChapter > 0 ? initialChapter : 0;

  let running = false;
  let progress = { done: 0, total: 66, percent: 0 };
  let errorMsg = '';
  let data = null;
  let abortCtrl = null;
  let runSeq = 0;
  let destroyed = false;
  let cleanupPanZoom = null;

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
            <button type="button" class="vs-chip-btn is-active" id="vs-arc-run">Mapear</button>
          </div>
        </div>
        <div class="vs-arc-sides-grid">
          ${buildScopeBoxHtml('src')}
          ${buildScopeBoxHtml('tgt')}
        </div>
        ${isDropdown ? `
          <div class="vs-card-title" style="margin-top:6px;">Visualização e Cores</div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${chartMode === 'arcs' ? ' is-active' : ''}" data-arc-chart="arcs">Arcos</button>
            <button type="button" class="vs-chip-btn${chartMode === 'heatmap' ? ' is-active' : ''}" data-arc-chart="heatmap">Mapa de Calor</button>
            <button type="button" class="vs-chip-btn${chartMode === 'flow' ? ' is-active' : ''}" data-arc-chart="flow">Fluxo</button>
            <button type="button" class="vs-chip-btn${chartMode === 'ranking' ? ' is-active' : ''}" data-arc-chart="ranking">Ranking</button>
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
        chartMode = btn.getAttribute('data-arc-chart') || 'arcs';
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
        const chartMap = { arcs: 'Arcos', heatmap: 'Mapa de Calor', flow: 'Fluxo', ranking: 'Ranking' };
        const chartLbl = chartMap[chartMode] || 'Arcos';
        if (srcType === 'all' && tgtType === 'all') {
          return `Toda a Bíblia • ${chartLbl}`;
        }
        return `${formatSideLabel(true)} → ${formatSideLabel(false)} • ${chartLbl}`;
      },
      hasDot: () => Boolean(
        srcType !== 'all' ||
        tgtType !== 'all' ||
        chartMode !== 'arcs' ||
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
    if (typeof cleanupPanZoom === 'function') {
      try { cleanupPanZoom(); } catch {}
      cleanupPanZoom = null;
    }

    const focusBook = srcType === 'book' ? srcBook : 0;
    const activeDetailBook = detailBook > 0 ? detailBook : focusBook;
    let vizHtml = '';
    if (data) {
      if (chartMode === 'heatmap') {
        vizHtml = buildArcsChapterHeatmapSvgHtml(data, CANON_CHAPTER_COUNTS, { focusBook: activeDetailBook });
      } else if (chartMode === 'flow') {
        vizHtml = buildArcsBlockFlowSvgHtml(data);
      } else if (chartMode === 'ranking') {
        vizHtml = buildArcsRankingHtml(data, { focusBook: activeDetailBook });
      } else {
        vizHtml = buildArcsDiagramSvgHtml(data, {
          focusBook,
          detailBook: activeDetailBook,
          detailChapter,
          colorMode
        });
      }
    }

    const emptyNotice = (data && data.loadedFilesCount === 0)
      ? `<section class="vs-card"><div style="font-size:12.5px;color:#b45309;font-weight:700;">Nenhum arquivo de referências cruzadas foi encontrado para a origem selecionada. Verifique se a pasta <code>www/data/xrefs/</code> está presente no APK.</div></section>`
      : '';

    const chartTitles = {
      arcs: 'Diagrama de Arcos Canônicos',
      heatmap: 'Mapa de Calor por Capítulos',
      flow: 'Fluxo entre Blocos Canônicos',
      ranking: 'Ranking de Livros, Blocos e Capítulos'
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
              <span class="vs-card-title">${escapeHtml(chartTitles[chartMode] || chartTitles.arcs)}</span>
              <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(colorLabel)} • até ${maxArcs} arcos</span>
            </div>
          ` : `
            <div class="vs-card-head">
              <div class="vs-seg-row">
                <button type="button" class="vs-chip-btn${chartMode === 'arcs' ? ' is-active' : ''}" data-arc-chart="arcs" style="padding:4px 9px;font-size:11.5px;">Arcos</button>
                <button type="button" class="vs-chip-btn${chartMode === 'heatmap' ? ' is-active' : ''}" data-arc-chart="heatmap" style="padding:4px 9px;font-size:11.5px;">Mapa de Calor</button>
                <button type="button" class="vs-chip-btn${chartMode === 'flow' ? ' is-active' : ''}" data-arc-chart="flow" style="padding:4px 9px;font-size:11.5px;">Fluxo</button>
                <button type="button" class="vs-chip-btn${chartMode === 'ranking' ? ' is-active' : ''}" data-arc-chart="ranking" style="padding:4px 9px;font-size:11.5px;">Ranking</button>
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

    cleanupPanZoom = attachSvgPanZoom(containerEl);

    containerEl.querySelector('#vs-arc-cancel')?.addEventListener('click', () => {
      cancelRun();
      errorMsg = 'Mapeamento interrompido.';
      render();
    });

    containerEl.querySelectorAll('[data-arc-book]').forEach((rect) => {
      rect.addEventListener('click', () => {
        const b = Number(rect.getAttribute('data-arc-book')) || 0;
        if (!b) return;
        if (detailBook === b && chartMode === 'arcs') {
          detailBook = 0;
          detailChapter = 0;
        } else {
          detailBook = b;
          detailChapter = 0;
          if (chartMode !== 'arcs') chartMode = 'arcs';
        }
        notifyTopControls(true);
        render();
      });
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

    containerEl.querySelectorAll('[data-arc-close-ch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        detailBook = 0;
        detailChapter = 0;
        render();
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
    if (typeof cleanupPanZoom === 'function') {
      try { cleanupPanZoom(); } catch {}
      cleanupPanZoom = null;
    }
  };
}

// FIM visual-studio-arcs.js
