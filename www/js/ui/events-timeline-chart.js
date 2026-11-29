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
    if (pct >= 5 && pct <= 95) {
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
  const width = Math.max(1.2, right - left);
  const effectiveRight = Math.min(100, left + width);
  const spanLabel = formatEventSpanLabel(ev);

  return { left, width, effectiveRight, spanLabel };
}

function renderPinnedFocusBar(ev, winStart, winEnd) {
  const { left, width, effectiveRight, spanLabel } = computeBarGeometry(ev, winStart, winEnd);
  const alignRight = left > 50;
  const headerStyle = alignRight
    ? `padding-right:${Math.min(Math.max(0, 100 - effectiveRight), 36).toFixed(2)}%;`
    : `padding-left:${Math.min(left, 36).toFixed(2)}%;`;

  return `
    <div class="ev-bars-pinned-focus" data-ev-bar-active="1">
      <div class="ev-bars-focus-header${alignRight ? ' is-right' : ''}" style="${headerStyle}">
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

function renderBarRow(ev, winStart, winEnd, { isFocus = false } = {}) {
  const { left, width, effectiveRight, spanLabel } = computeBarGeometry(ev, winStart, winEnd);
  const fullLen = String(ev.title || '').length + String(spanLabel || '').length + 2;
  const neededPct = Math.min(68, Math.max(30, fullLen * 1.15));

  const spaceRight = 100 - effectiveRight;
  const spaceLeft = left;

  let labelPos = 'above';
  if (spaceRight >= neededPct) {
    labelPos = 'right';
  } else if (spaceLeft >= neededPct) {
    labelPos = 'left';
  } else if (spaceRight >= 34 && spaceRight >= spaceLeft) {
    labelPos = 'right';
  } else if (spaceLeft >= 34) {
    labelPos = 'left';
  }

  const barCls = isFocus ? 'ev-bars-bar ev-bars-bar--focus' : 'ev-bars-bar ev-bars-bar--other';
  const focusCls = isFocus ? ' is-focus' : '';
  const activeAttr = isFocus ? ' data-ev-bar-active="1"' : '';
  const labelInner =
    `<span class="ev-bars-name">${escapeHtml(ev.title)}</span> ` +
    `<span class="ev-bars-years">${escapeHtml(spanLabel)}</span>`;

  if (labelPos === 'above') {
    const alignRight = left > 48;
    const topStyle = alignRight
      ? `padding-right:${Math.min(Math.max(0, 100 - effectiveRight), 34).toFixed(2)}%;`
      : `padding-left:${Math.min(left, 34).toFixed(2)}%;`;

    return `
      <button type="button" class="ev-bars-row ev-bars-row--stacked${focusCls}" data-ev-jump-id="${ev.id}"${activeAttr} title="${escapeHtml(ev.title)}">
        <span class="ev-bars-top-label${alignRight ? ' is-right' : ''}" style="${topStyle}">${labelInner}</span>
        <span class="ev-bars-track">
          <span class="${barCls}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        </span>
      </button>
    `;
  }

  if (labelPos === 'left') {
    const rightOffset = Math.min(96, 100 - left + 1.4);
    return `
      <button type="button" class="ev-bars-row${focusCls}" data-ev-jump-id="${ev.id}"${activeAttr} title="${escapeHtml(ev.title)}">
        <span class="ev-bars-track">
          <span class="ev-bars-inline ev-bars-inline--left" style="left:2px;right:${rightOffset.toFixed(2)}%;">${labelInner}</span>
          <span class="${barCls}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        </span>
      </button>
    `;
  }

  const leftOffset = Math.min(94, effectiveRight + 1.4);
  return `
    <button type="button" class="ev-bars-row${focusCls}" data-ev-jump-id="${ev.id}"${activeAttr} title="${escapeHtml(ev.title)}">
      <span class="ev-bars-track">
        <span class="${barCls}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>
        <span class="ev-bars-inline ev-bars-inline--right" style="left:${leftOffset.toFixed(2)}%;right:2px;">${labelInner}</span>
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

/**
 * Gráfico de barras horizontais para a aba DETALHES (janela de tamanho fixo com rolagem interna):
 * 1ª barra fixada no topo = evento selecionado (dourada), seguida abaixo por TODOS os eventos
 * relacionados e contemporâneos ordenados do mais antigo ao mais recente.
 */
export function renderEventDetailBarsHtml(ctx) {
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
  const pad = Math.max(12, Math.round(baseSpan * 0.16));
  const winStart = Math.max(MACRO_START, minY - pad);
  const winEnd = Math.min(MACRO_END, maxY + pad);

  const guidePct = yearToPct(ev.startYear, winStart, winEnd);
  const ticks = buildNiceAxisTicks(winStart, winEnd);
  const totalCount = allShown.length;

  const html = `
    <div class="ev-bars-box ev-bars-box--detail">
      <div class="ev-bars-header-note">
        <span>Selecionado no topo + ${related.length} relacionado(s) (${totalCount} no total • role para ver todos)</span>
        <span>${escapeHtml(formatEventYear(winStart))} – ${escapeHtml(formatEventYear(winEnd))}</span>
      </div>
      <div class="ev-bars-viewport">
        <div class="ev-bars-guide-layer" aria-hidden="true">
          <span class="ev-bars-guide" style="left:${guidePct.toFixed(2)}%;"></span>
        </div>
        ${renderPinnedFocusBar(ev, winStart, winEnd)}
        <div class="ev-bars-scroll" id="ev-detail-bars-scroll">
          ${related.length
            ? related.map((item) => renderBarRow(item, winStart, winEnd, { isFocus: false })).join('')
            : '<div class="ev-bars-empty-note">Nenhum outro evento registrado nesta faixa de tempo.</div>'}
        </div>
        <div class="ev-bars-axis">
          ${ticks.map((t) => `<span class="ev-bars-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`).join('')}
        </div>
      </div>
    </div>
  `;

  return {
    windowBounds: buildWindowBounds(winStart, winEnd),
    html
  };
}

/**
 * Gráfico de barras horizontais para a aba LINHA DO TEMPO (janela de tamanho fixo com rolagem interna):
 * Exibe TODOS os eventos selecionados/filtrados ordenados do mais antigo (topo) ao mais recente (base),
 * com comprimento proporcional à duração e destaque dourado no evento ativo.
 */
export function renderTimelineEventsBarsHtml(items, { activeEventId = 0 } = {}) {
  const dated = (Array.isArray(items) ? items : [])
    .filter((it) => it && it.startYear !== null && it.startYear !== undefined && Number.isFinite(Number(it.startYear)));

  if (!dated.length) {
    return { windowBounds: null, html: '' };
  }

  // Ordem cronológica estrita: mais antigo sempre acima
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

  const html = `
    <div class="ev-bars-box ev-bars-box--timeline">
      <div class="ev-bars-header-note">
        <span>${ordered.length} evento(s) por ordem de tempo (mais antigo acima • role para ver todos)</span>
        <span>${escapeHtml(formatEventYear(winStart))} – ${escapeHtml(formatEventYear(winEnd))}</span>
      </div>
      <div class="ev-bars-viewport">
        <div class="ev-bars-guide-layer" aria-hidden="true">
          <span class="ev-bars-guide" style="left:${guidePct.toFixed(2)}%;"></span>
        </div>
        <div class="ev-bars-scroll" id="ev-timeline-bars-scroll">
          ${ordered.map((item) => {
            const isAct = Number(item.id) === Number(activeEventId);
            return renderBarRow(item, winStart, winEnd, { isFocus: isAct });
          }).join('')}
        </div>
        <div class="ev-bars-axis">
          ${ticks.map((t) => `<span class="ev-bars-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`).join('')}
        </div>
      </div>
    </div>
  `;

  return {
    windowBounds: buildWindowBounds(winStart, winEnd),
    html
  };
}
