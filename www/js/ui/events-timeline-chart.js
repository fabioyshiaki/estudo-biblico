import { formatEventYear } from '../formats/events-pt-translator.js';

const MACRO_START = -4004;
const MACRO_END = 100;
const MACRO_SPAN = MACRO_END - MACRO_START;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ensureTimelineChartStyles() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('ev-bars-hscroll-styles');

  const cssText = `
    .ev-bars-box {
      display: flex !important;
      flex-direction: column !important;
      border-radius: var(--ds-radius-md, 12px) !important;
      border: 1px solid var(--ds-border, var(--border)) !important;
      background: var(--ds-surface, var(--bg-surface)) !important;
      color: var(--text-main) !important;
      overflow: hidden !important;
      box-sizing: border-box;
    }
    .ev-bars-box.is-collapsed {
      height: auto !important;
      min-height: 0 !important;
    }
    .ev-bars-box.is-collapsed .ev-bars-xscroll {
      display: none !important;
    }
    .ev-bars-header-note {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      flex: 0 0 auto;
      padding: 7px 10px !important;
      background: var(--ds-surface-soft, var(--bg-subtle)) !important;
      border-bottom: 1px solid var(--ds-border, var(--border)) !important;
      font-size: 12.2px !important;
      font-weight: 600;
      color: var(--text-muted) !important;
      font-variant-numeric: tabular-nums;
    }
    .ev-bars-box.is-collapsed .ev-bars-header-note {
      border-bottom: 0 !important;
    }
    .ev-bars-head-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .ev-bars-head-tools {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .ev-bars-tool-btn {
      min-width: 28px;
      height: 26px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--ds-border, var(--border));
      background: var(--ds-surface, var(--bg-surface));
      color: var(--text-main);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-variant-numeric: tabular-nums;
    }
    .ev-bars-tool-btn:active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .ev-bars-xscroll {
      flex: 1 1 0% !important;
      min-height: 0 !important;
      width: 100%;
      display: flex !important;
      flex-direction: column !important;
      align-items: flex-start !important;
      overflow-x: auto !important;
      overflow-y: hidden !important;
      -webkit-overflow-scrolling: touch;
      background: var(--ds-surface, var(--bg-surface)) !important;
    }
    .ev-bars-viewport {
      position: relative;
      flex: 1 1 0% !important;
      min-height: 0 !important;
      height: 100% !important;
      min-width: 100%;
      display: flex !important;
      flex-direction: column !important;
      overflow: hidden !important;
      background: var(--ds-surface, var(--bg-surface)) !important;
      color: var(--text-main) !important;
      box-sizing: border-box;
    }
    .ev-bars-guide-layer {
      position: absolute;
      top: 0;
      bottom: 28px !important;
      left: 10px;
      right: 10px;
      pointer-events: none;
      z-index: 1;
    }
    .ev-bars-pinned-focus {
      flex: 0 0 auto !important;
      padding: 8px 12px 9px !important;
      border-bottom: 1px solid var(--ds-border, var(--border)) !important;
      background: var(--accent-soft) !important;
      box-sizing: border-box;
    }
    .ev-bars-focus-header {
      position: sticky;
      left: 12px;
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      max-width: calc(100vw - 44px);
    }
    .ev-bars-era-tag {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--ds-surface, var(--bg-surface));
      border: 1px solid var(--ds-border, var(--border));
      font-size: 11.4px !important;
      font-weight: 700;
      color: var(--accent) !important;
    }
    .ev-bars-focus-title {
      font-size: 13.5px !important;
      line-height: 1.3;
      color: var(--text-main) !important;
    }
    .ev-bars-scroll {
      position: relative;
      z-index: 2;
      flex: 1 1 0% !important;
      min-height: 0 !important;
      max-height: none !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      overscroll-behavior-y: contain;
      touch-action: pan-x pan-y;
      -webkit-overflow-scrolling: touch;
      background: var(--ds-surface, var(--bg-surface)) !important;
      padding: 2px 0 14px !important;
      gap: 0 !important;
      box-sizing: border-box;
    }
    .ev-bars-row {
      display: flex;
      flex-direction: column;
      justify-content: center;
      flex-shrink: 0;
      width: 100%;
      min-height: 34px !important;
      padding: 3px 10px !important;
      border: 0;
      border-bottom: 1px solid var(--ds-border, var(--border));
      background: transparent !important;
      color: var(--text-main) !important;
      text-align: left;
      cursor: pointer;
      box-sizing: border-box;
    }
    .ev-bars-row:last-child {
      border-bottom: 0;
    }
    .ev-bars-row.is-focus {
      background: var(--accent-soft) !important;
    }
    .ev-bars-row--stacked {
      min-height: 44px !important;
      gap: 2px;
    }
    .ev-bars-track {
      position: relative;
      display: block;
      width: 100%;
      height: 18px !important;
    }
    .ev-bars-bar {
      position: absolute;
      top: 4px !important;
      height: 10px !important;
      min-width: 10px;
      border-radius: 4px !important;
    }
    .ev-bars-bar--focus {
      background: var(--accent) !important;
    }
    .ev-bars-bar--other {
      background: var(--ev-bar-color, var(--bg-subtle)) !important;
      opacity: 0.34;
      border: 1px solid var(--ev-bar-color, var(--border)) !important;
    }
    .ev-bars-inline {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.25;
      pointer-events: none;
    }
    .ev-bars-inline--left {
      text-align: right;
    }
    .ev-bars-inline--right {
      text-align: left;
    }
    .ev-bars-sticky-label {
      position: sticky;
      left: 10px;
      display: inline-block;
      max-width: calc(100vw - 44px);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.25;
      pointer-events: none;
    }
    .ev-bars-name {
      font-size: 13px !important;
      font-weight: 600 !important;
      color: var(--text-main) !important;
    }
    .ev-bars-years {
      font-size: 12px !important;
      font-weight: 500 !important;
      color: var(--text-muted) !important;
      font-variant-numeric: tabular-nums;
    }
    .ev-bars-axis {
      position: relative;
      z-index: 3;
      flex: 0 0 auto !important;
      height: 28px !important;
      margin: 0 !important;
      padding: 0 10px !important;
      border-top: 1px solid var(--ds-border, var(--border)) !important;
      background: var(--ds-surface-soft, var(--bg-app)) !important;
      box-sizing: border-box;
    }
    .ev-bars-tick {
      position: absolute;
      top: 50%;
      transform: translate(-50%, -50%);
      font-size: 11.8px !important;
      font-weight: 600 !important;
      color: var(--text-muted) !important;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .ev-bars-empty-note {
      padding: 14px 12px;
      font-size: 13px;
      color: var(--text-muted);
    }
  `;

  if (existing) {
    existing.textContent = cssText;
    return;
  }

  const style = document.createElement('style');
  style.id = 'ev-bars-hscroll-styles';
  style.textContent = cssText;
  document.head.appendChild(style);
}

function clampPct(val) {
  return Math.max(0, Math.min(100, val));
}

function yearToPct(year, minYear, maxYear) {
  const span = Math.max(1, maxYear - minYear);
  return clampPct(((year - minYear) / span) * 100);
}

function formatEventSpanLabel(ev) {
  if (!ev || ev.startYear === null || ev.startYear === undefined) return '';
  const start = Math.trunc(Number(ev.startYear));
  const end = (ev.endYear !== null && ev.endYear !== undefined && Number.isFinite(Number(ev.endYear)))
    ? Math.trunc(Number(ev.endYear))
    : start;

  if (end > start) {
    if (start < 0 && end < 0) {
      return `${Math.abs(start)}–${Math.abs(end)} a.C.`;
    }
    if (start > 0 && end > 0) {
      return `${start}–${end} d.C.`;
    }
    return `${formatEventYear(start)} – ${formatEventYear(end)}`;
  }

  return ev.duration
    ? `${formatEventYear(start)} (${ev.duration})`
    : formatEventYear(start);
}

function buildNiceAxisTicks(minYear, maxYear) {
  const span = Math.max(10, maxYear - minYear);
  const stepChoices = [2, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  let step = 50;
  for (const cand of stepChoices) {
    const count = span / cand;
    if (count >= 6 && count <= 14) {
      step = cand;
      break;
    }
  }

  const firstTick = Math.ceil(minYear / step) * step;
  const ticks = [];
  for (let y = firstTick; y <= maxYear; y += step) {
    if (y === 0) continue;
    const pct = yearToPct(y, minYear, maxYear);
    if (pct >= 3 && pct <= 97) {
      ticks.push({ year: y, pct, label: formatEventYear(y) });
    }
  }
  return ticks;
}

function computeBarGeometry(ev, winStart, winEnd) {
  const s = Number(ev.startYear);
  const e = (ev.endYear !== null && ev.endYear !== undefined && Number.isFinite(Number(ev.endYear)))
    ? Math.max(s, Number(ev.endYear))
    : s;

  const left = yearToPct(s, winStart, winEnd);
  const right = yearToPct(e, winStart, winEnd);
  const width = Math.max(0.9, right - left);
  const effectiveRight = Math.min(100, left + width);
  const spanLabel = formatEventSpanLabel(ev);

  return { left, width, effectiveRight, spanLabel };
}

function renderPinnedFocusBar(ev, winStart, winEnd) {
  const { left, width, spanLabel } = computeBarGeometry(ev, winStart, winEnd);

  return `
    <div class="ev-bars-pinned-focus" data-ev-bar-active="1" data-ev-bar-left-pct="${left.toFixed(2)}">
      <div class="ev-bars-focus-header">
        <span class="ev-bars-era-tag">${escapeHtml(ev.eraLabel || '')}</span>
        <span class="ev-bars-focus-title">
          <strong>${escapeHtml(ev.title)}</strong>
          <span class="ev-bars-years">${escapeHtml(spanLabel)}</span>
        </span>
      </div>
      <div class="ev-bars-track">
        <span class="ev-bars-bar ev-bars-bar--focus" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
      </div>
    </div>
  `;
}

function renderBarRow(ev, winStart, winEnd, { isFocus = false, canvasWidthPx = 1280 } = {}) {
  const { left, width, effectiveRight, spanLabel } = computeBarGeometry(ev, winStart, winEnd);
  const barColorStyle = (!isFocus && ev.eraColor) ? `--ev-bar-color:${escapeHtml(ev.eraColor)};` : '';
  const barCls = isFocus ? 'ev-bars-bar ev-bars-bar--focus' : 'ev-bars-bar ev-bars-bar--other';
  const focusCls = isFocus ? ' is-focus' : '';
  const activeAttr = isFocus ? ' data-ev-bar-active="1"' : '';
  const labelInner =
    `<span class="ev-bars-name">${escapeHtml(ev.title)}</span> ` +
    `<span class="ev-bars-years">${escapeHtml(spanLabel)}</span>`;

  // Para barras largas (> 18% da largura) ou perto das bordas, usa rótulo sticky sempre visível acima da barra
  const isWideBar = width >= 18;
  const fullLen = String(ev.title || '').length + String(spanLabel || '').length + 3;
  const pxNeeded = fullLen * 7.8;
  const neededPct = Math.min(44, Math.max(13, (pxNeeded / Math.max(900, canvasWidthPx)) * 100));
  const spaceRight = 100 - effectiveRight;
  const spaceLeft = left;

  if (isWideBar || (spaceRight < neededPct && spaceLeft < neededPct)) {
    return `
      <button type="button" class="ev-bars-row ev-bars-row--stacked${focusCls}" data-ev-jump-id="${ev.id}" data-ev-bar-left-pct="${left.toFixed(2)}"${activeAttr} title="${escapeHtml(ev.title)}">
        <span class="ev-bars-sticky-label">${labelInner}</span>
        <span class="ev-bars-track">
          <span class="${barCls}" style="${barColorStyle}left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        </span>
      </button>
    `;
  }

  if (spaceRight >= neededPct || spaceRight >= spaceLeft) {
    const leftOffset = Math.min(96, effectiveRight + 0.8);
    return `
      <button type="button" class="ev-bars-row${focusCls}" data-ev-jump-id="${ev.id}" data-ev-bar-left-pct="${left.toFixed(2)}"${activeAttr} title="${escapeHtml(ev.title)}">
        <span class="ev-bars-track">
          <span class="${barCls}" style="${barColorStyle}left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
          <span class="ev-bars-inline ev-bars-inline--right" style="left:${leftOffset.toFixed(2)}%;right:8px;">${labelInner}</span>
        </span>
      </button>
    `;
  }

  const rightOffset = Math.min(97, 100 - left + 0.8);
  return `
    <button type="button" class="ev-bars-row${focusCls}" data-ev-jump-id="${ev.id}" data-ev-bar-left-pct="${left.toFixed(2)}"${activeAttr} title="${escapeHtml(ev.title)}">
      <span class="ev-bars-track">
        <span class="ev-bars-inline ev-bars-inline--left" style="left:8px;right:${rightOffset.toFixed(2)}%;">${labelInner}</span>
        <span class="${barCls}" style="${barColorStyle}left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
      </span>
    </button>
  `;
}

function buildWindowBounds(winStart, winEnd) {
  const leftPct = clampPct(((winStart - MACRO_START) / MACRO_SPAN) * 100);
  const rightPct = clampPct(((winEnd - MACRO_START) / MACRO_SPAN) * 100);
  return {
    leftPct,
    widthPct: Math.max(2.4, rightPct - leftPct)
  };
}

export function renderEventDetailBarsHtml(ctx, { zoom = 1, collapsed = false } = {}) {
  ensureTimelineChartStyles();
  const ev = ctx && ctx.event;
  if (!ev || ev.startYear === null || ev.startYear === undefined) {
    return { windowBounds: null, html: '' };
  }

  const related = [];
  const seen = new Set([ev.id]);
  const pools = [
    ...(ctx.predecessors || []),
    ...(ctx.successors || []),
    ...(ctx.contemporaries || [])
  ];

  for (const item of pools) {
    if (!item || seen.has(item.id) || item.startYear === null || item.startYear === undefined) continue;
    seen.add(item.id);
    related.push(item);
  }

  related.sort((a, b) => (a.startYear - b.startYear) || ((a.endYear ?? a.startYear) - (b.endYear ?? b.startYear)) || (a.id - b.id));

  const allShown = [ev, ...related];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of allShown) {
    const s = Number(item.startYear);
    const e = Number(item.endYear ?? item.startYear);
    if (s < minY) minY = s;
    if (e > maxY) maxY = e;
  }

  const baseSpan = Math.max(20, maxY - minY);
  const pad = Math.max(12, Math.round(baseSpan * 0.14));
  const winStart = Math.max(MACRO_START, minY - pad);
  const winEnd = Math.min(MACRO_END, maxY + pad);

  const guidePct = yearToPct(ev.startYear, winStart, winEnd);
  const ticks = buildNiceAxisTicks(winStart, winEnd);
  const totalCount = allShown.length;
  const safeZoom = Math.max(0.75, Math.min(3, Number(zoom) || 1));
  const baseWidth = Math.max(960, Math.min(1650, Math.round(920 + totalCount * 14)));
  const canvasWidthPx = Math.round(baseWidth * safeZoom);

  const html = `
    <div class="ev-bars-box ev-bars-box--detail${collapsed ? ' is-collapsed' : ''}">
      <div class="ev-bars-header-note">
        <span class="ev-bars-head-left">
          <span>Linha comparativa (${related.length} relacionado${related.length === 1 ? '' : 's'})</span>
          <span>&bull; ${escapeHtml(formatEventYear(winStart))} – ${escapeHtml(formatEventYear(winEnd))}</span>
        </span>
        <span class="ev-bars-head-tools">
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="zoom-out" title="Diminuir escala">&minus;</button>
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="zoom-reset" title="Escala padrão">${Math.round(safeZoom * 100)}%</button>
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="zoom-in" title="Aumentar escala">+</button>
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="toggle-collapse">${collapsed ? 'Ver gráfico cronológico ▾' : 'Ocultar gráfico ▴'}</button>
        </span>
      </div>
      <div class="ev-bars-xscroll" data-ev-bars-xscroll="1">
        <div class="ev-bars-viewport" style="width:${canvasWidthPx}px;">
          <div class="ev-bars-guide-layer" aria-hidden="true">
            <span class="ev-bars-guide" style="left:${guidePct.toFixed(2)}%;"></span>
          </div>
          ${renderPinnedFocusBar(ev, winStart, winEnd)}
          <div class="ev-bars-scroll" id="ev-detail-bars-scroll">
            ${related.length
              ? related.map((item) => renderBarRow(item, winStart, winEnd, { isFocus: false, canvasWidthPx })).join('')
              : '<div class="ev-bars-empty-note">Nenhum outro evento registrado nesta faixa de tempo.</div>'}
          </div>
          <div class="ev-bars-axis">
            ${ticks.map((t) => `<span class="ev-bars-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  return {
    windowBounds: buildWindowBounds(winStart, winEnd),
    guidePct,
    html
  };
}

export function renderTimelineEventsBarsHtml(items, { activeEventId = 0, zoom = 1, collapsed = false } = {}) {
  ensureTimelineChartStyles();
  const dated = (Array.isArray(items) ? items : [])
    .filter((it) => it && it.startYear !== null && it.startYear !== undefined && Number.isFinite(Number(it.startYear)));

  if (!dated.length) {
    return { windowBounds: null, html: '' };
  }

  const ordered = dated.slice().sort((a, b) => {
    if (a.startYear !== b.startYear) return a.startYear - b.startYear;
    const ae = Number(a.endYear ?? a.startYear);
    const be = Number(b.endYear ?? b.startYear);
    if (ae !== be) return ae - be;
    return a.id - b.id;
  });

  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of ordered) {
    const s = Number(item.startYear);
    const e = Number(item.endYear ?? item.startYear);
    if (s < minY) minY = s;
    if (e > maxY) maxY = e;
  }

  const baseSpan = Math.max(20, maxY - minY);
  const pad = Math.max(10, Math.round(baseSpan * 0.08));
  const winStart = Math.max(MACRO_START, minY - pad);
  const winEnd = Math.min(MACRO_END, maxY + pad);

  const activeItem = ordered.find((it) => Number(it.id) === Number(activeEventId)) || ordered[0];
  const guidePct = yearToPct(activeItem.startYear, winStart, winEnd);
  const ticks = buildNiceAxisTicks(winStart, winEnd);
  const safeZoom = Math.max(0.75, Math.min(3, Number(zoom) || 1));
  const baseWidth = Math.max(1150, Math.min(1900, Math.round(1080 + (winEnd - winStart) * 0.22)));
  const canvasWidthPx = Math.round(baseWidth * safeZoom);

  const html = `
    <div class="ev-bars-box ev-bars-box--timeline${collapsed ? ' is-collapsed' : ''}">
      <div class="ev-bars-header-note">
        <span class="ev-bars-head-left">
          <span>Gráfico cronológico (${ordered.length.toLocaleString('pt-BR')} evento${ordered.length === 1 ? '' : 's'})</span>
          <span>&bull; ${escapeHtml(formatEventYear(winStart))} – ${escapeHtml(formatEventYear(winEnd))}</span>
        </span>
        <span class="ev-bars-head-tools">
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="zoom-out" title="Diminuir escala">&minus;</button>
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="zoom-reset" title="Escala padrão">${Math.round(safeZoom * 100)}%</button>
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="zoom-in" title="Aumentar escala">+</button>
          <button type="button" class="ev-bars-tool-btn" data-ev-chart-act="toggle-collapse">${collapsed ? 'Ver gráfico cronológico ▾' : 'Ocultar gráfico ▴'}</button>
        </span>
      </div>
      <div class="ev-bars-xscroll" data-ev-bars-xscroll="1">
        <div class="ev-bars-viewport" style="width:${canvasWidthPx}px;">
          <div class="ev-bars-guide-layer" aria-hidden="true">
            <span class="ev-bars-guide" style="left:${guidePct.toFixed(2)}%;"></span>
          </div>
          <div class="ev-bars-scroll" id="ev-timeline-bars-scroll">
            ${ordered.map((item) => {
              const isAct = Number(item.id) === Number(activeEventId);
              return renderBarRow(item, winStart, winEnd, { isFocus: isAct, canvasWidthPx });
            }).join('')}
          </div>
          <div class="ev-bars-axis">
            ${ticks.map((t) => `<span class="ev-bars-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  return {
    windowBounds: buildWindowBounds(winStart, winEnd),
    guidePct,
    html
  };
}

// FIM events-timeline-chart.js
