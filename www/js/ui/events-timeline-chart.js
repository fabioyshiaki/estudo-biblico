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
  const stepChoices = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  let step = 50;
  for (const cand of stepChoices) {
    const count = span / cand;
    if (count >= 3 && count <= 6) {
      step = cand;
      break;
    }
  }

  const firstTick = Math.ceil(minYear / step) * step;
  const ticks = [];
  for (let y = firstTick; y <= maxYear; y += step) {
    if (y === 0) continue;
    const pct = yearToPct(y, minYear, maxYear);
    if (pct >= 4 && pct <= 96) {
      ticks.push({ year: y, pct, label: formatEventYear(y) });
    }
  }
  return ticks;
}

function renderBarRow(ev, winStart, winEnd, { isFocus = false } = {}) {
  const s = Number(ev.startYear);
  const e = (ev.endYear !== null && ev.endYear !== undefined && Number.isFinite(Number(ev.endYear)))
    ? Math.max(s, Number(ev.endYear))
    : s;

  const left = yearToPct(s, winStart, winEnd);
  const right = yearToPct(e, winStart, winEnd);
  const rawWidth = right - left;
  const width = Math.max(1.8, rawWidth);
  const effectiveRight = Math.min(100, left + width);
  const spanLabel = formatEventSpanLabel(ev);

  if (isFocus) {
    return `
      <div class="ev-bars-focus-block">
        <div class="ev-bars-focus-header" style="padding-left:${Math.min(left, 44).toFixed(2)}%;">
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

  const spaceRight = 100 - effectiveRight;
  const spaceLeft = left;
  let labelPos = 'right';
  if (spaceRight < 30 && spaceLeft >= 32) {
    labelPos = 'left';
  } else if (spaceRight < 28 && spaceLeft < 28) {
    labelPos = 'above';
  }

  const labelInner =
    `<span class="ev-bars-name">${escapeHtml(ev.title)}</span> ` +
    `<span class="ev-bars-years">${escapeHtml(spanLabel)}</span>`;

  if (labelPos === 'above') {
    return `
      <button type="button" class="ev-bars-row ev-bars-row--stacked" data-ev-jump-id="${ev.id}" title="${escapeHtml(ev.title)}">
        <span class="ev-bars-top-label" style="left:${Math.min(left, 50).toFixed(2)}%;">${labelInner}</span>
        <span class="ev-bars-track">
          <span class="ev-bars-bar ev-bars-bar--other" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        </span>
      </button>
    `;
  }

  if (labelPos === 'left') {
    return `
      <button type="button" class="ev-bars-row" data-ev-jump-id="${ev.id}" title="${escapeHtml(ev.title)}">
        <span class="ev-bars-track">
          <span class="ev-bars-inline ev-bars-inline--left" style="right:${(100 - left + 1.4).toFixed(2)}%;">${labelInner}</span>
          <span class="ev-bars-bar ev-bars-bar--other" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        </span>
      </button>
    `;
  }

  return `
    <button type="button" class="ev-bars-row" data-ev-jump-id="${ev.id}" title="${escapeHtml(ev.title)}">
      <span class="ev-bars-track">
        <span class="ev-bars-bar ev-bars-bar--other" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        <span class="ev-bars-inline ev-bars-inline--right" style="left:${(effectiveRight + 1.4).toFixed(2)}%;">${labelInner}</span>
      </span>
    </button>
  `;
}

/**
 * Gráfico de barras horizontais para a aba DETALHES:
 * 1ª barra = evento selecionado (dourada), seguida pelos eventos contemporâneos/relacionados.
 */
export function renderEventDetailBarsHtml(ctx) {
  const ev = ctx && ctx.event;
  if (!ev || ev.startYear === null || ev.startYear === undefined) return '';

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
    if (related.length >= 6) break;
  }

  // Ordena os eventos abaixo do mais antigo para o mais recente
  related.sort((a, b) => (a.startYear - b.startYear) || ((a.endYear || a.startYear) - (b.endYear || b.startYear)));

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
  const pad = Math.max(12, Math.round(baseSpan * 0.18));
  const winStart = Math.max(MACRO_START, minY - pad);
  const winEnd = Math.min(MACRO_END, maxY + pad);

  const guidePct = yearToPct(ev.startYear, winStart, winEnd);
  const ticks = buildNiceAxisTicks(winStart, winEnd);

  return `
    <div class="ev-bars-box">
      <div class="ev-bars-chart">
        <span class="ev-bars-guide" style="left:${guidePct.toFixed(2)}%;"></span>
        ${renderBarRow(ev, winStart, winEnd, { isFocus: true })}
        <div class="ev-bars-list">
          ${related.map((item) => renderBarRow(item, winStart, winEnd, { isFocus: false })).join('')}
        </div>
        <div class="ev-bars-axis">
          ${ticks.map((t) => `<span class="ev-bars-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`).join('')}
        </div>
      </div>
      <div class="ev-bars-caption">
        Evento selecionado no topo em destaque; comprimento proporcional à duração. Toque em qualquer barra para abrir.
      </div>
    </div>
  `;
}

/**
 * Gráfico de barras horizontais para a aba LINHA DO TEMPO:
 * Exibe os eventos selecionados/filtrados ordenados do mais antigo (topo) ao mais recente (baixo),
 * com comprimento proporcional à duração e destaque dourado no evento ativo.
 */
export function renderTimelineEventsBarsHtml(items, { activeEventId = 0, maxBars = 12 } = {}) {
  const dated = (Array.isArray(items) ? items : [])
    .filter((it) => it && it.startYear !== null && it.startYear !== undefined && Number.isFinite(Number(it.startYear)));

  if (!dated.length) return '';

  // Garante ordem cronológica: mais antigo sempre acima
  const ordered = dated.slice().sort((a, b) => {
    if (a.startYear !== b.startYear) return a.startYear - b.startYear;
    const ae = Number(a.endYear ?? a.startYear);
    const be = Number(b.endYear ?? b.startYear);
    if (ae !== be) return ae - be;
    return a.id - b.id;
  });

  // Se houver muitos eventos no filtro, recorta uma janela centrada no evento ativo (ou nos primeiros)
  let slice = ordered;
  if (ordered.length > maxBars) {
    const actIdx = activeEventId > 0
      ? ordered.findIndex((it) => Number(it.id) === Number(activeEventId))
      : -1;
    let startIdx = 0;
    if (actIdx >= 0) {
      startIdx = Math.max(0, Math.min(ordered.length - maxBars, actIdx - Math.floor(maxBars / 3)));
    }
    slice = ordered.slice(startIdx, startIdx + maxBars);
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of slice) {
    const s = Number(item.startYear);
    const e = Number(item.endYear ?? item.startYear);
    if (s < minY) minY = s;
    if (e > maxY) maxY = e;
  }

  const baseSpan = Math.max(20, maxY - minY);
  const pad = Math.max(10, Math.round(baseSpan * 0.14));
  const winStart = Math.max(MACRO_START, minY - pad);
  const winEnd = Math.min(MACRO_END, maxY + pad);

  const activeItem = slice.find((it) => Number(it.id) === Number(activeEventId)) || slice[0];
  const guidePct = yearToPct(activeItem.startYear, winStart, winEnd);
  const ticks = buildNiceAxisTicks(winStart, winEnd);

  const windowLeft = clampPct(((winStart - MACRO_START) / MACRO_SPAN) * 100);
  const windowRight = clampPct(((winEnd - MACRO_START) / MACRO_SPAN) * 100);

  return {
    windowBounds: {
      leftPct: windowLeft,
      widthPct: Math.max(2.4, windowRight - windowLeft)
    },
    html: `
      <div class="ev-bars-box ev-bars-box--timeline">
        <div class="ev-bars-header-note">
          <span>Exibindo ${slice.length} de ${ordered.length} evento(s) por ordem de tempo (mais antigo acima)</span>
          <span>${escapeHtml(formatEventYear(winStart))} – ${escapeHtml(formatEventYear(winEnd))}</span>
        </div>
        <div class="ev-bars-chart">
          <span class="ev-bars-guide" style="left:${guidePct.toFixed(2)}%;"></span>
          <div class="ev-bars-list">
            ${slice.map((item) => {
              const isAct = Number(item.id) === Number(activeEventId);
              return renderBarRow(item, winStart, winEnd, { isFocus: isAct });
            }).join('')}
          </div>
          <div class="ev-bars-axis">
            ${ticks.map((t) => `<span class="ev-bars-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`).join('')}
          </div>
        </div>
      </div>
    `
  };
}
