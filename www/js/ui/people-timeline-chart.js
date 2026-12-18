import {
  formatYearNumPt
} from '../formats/people-service.js';
import { buildAutoLoadSentinelHtml } from '../core/auto-load-more.js';

const MACRO_START = -4004;
const MACRO_END = 100;
const MACRO_SPAN = MACRO_END - MACRO_START;

const MACRO_ERA_MARKERS = [
  { year: -2348, label: 'Dilúvio até Abraão' },
  { year: -1490, label: 'Êxodo' },
  { year: -1050, label: 'O Reino' },
  { year: -586, label: 'Exílio' }
];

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

function formatRangeShort(startYear, endYear, startEst = false, endEst = false) {
  const s = formatYearNumPt(startYear);
  const e = formatYearNumPt(endYear);

  if (startEst && !endEst) return `m. ${e}`;
  if (!startEst && endEst) return `n. ${s}`;

  if (startYear < 0 && endYear < 0) {
    return `${Math.abs(startYear)}–${Math.abs(endYear)} a.C.`;
  }
  if (startYear > 0 && endYear > 0) {
    return `${startYear}–${endYear} d.C.`;
  }
  return `${s} – ${e}`;
}

function getEraCaptionForYear(year) {
  if (year <= -2348) return 'Criação e Dilúvio';
  if (year <= -1700) return 'Os Patriarcas';
  if (year <= -1407) return 'Êxodo e Deserto';
  if (year <= -1051) return 'Conquista e Juízes';
  if (year <= -931) return 'O Reino Unido';
  if (year <= -587) return 'O Reino Dividido';
  if (year <= -5) return 'Exílio e Retorno';
  if (year <= 30) return 'Vida de Jesus';
  return 'Igreja Primitiva';
}

function buildNiceAxisTicks(minYear, maxYear) {
  const span = Math.max(20, maxYear - minYear);
  const stepChoices = [10, 20, 25, 50, 100, 200, 250, 500];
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
      ticks.push({ year: y, pct, label: formatYearNumPt(y) });
    }
  }
  return ticks;
}

/**
 * Renderiza a seção visual da Linha do Tempo de vida de uma pessoa (estilo Begat):
 * faixa macro (4004 a.C. — 100 d.C.) + janela sombreada + barra dourada da pessoa
 * + barras dos 6 contemporâneos clicáveis + eixo de anos.
 */
export function renderPersonTimelineSectionHtml(context) {
  const p = context && context.person;
  const tl = context && context.timelineData;

  if (!p) return '';

  if (!tl) {
    return `
      <section class="pt-tl-card">
        <h3 class="pt-tl-heading">Linha do Tempo</h3>
        <p class="pt-tl-desc">
          Não há datas de nascimento ou morte registradas para <strong>${escapeHtml(p.name)}</strong> na cronologia tradicional.
        </p>
      </section>
    `;
  }

  const winStart = tl.windowStart;
  const winEnd = tl.windowEnd;
  const winRangeLabel = formatRangeShort(winStart, winEnd);
  const personRangeLabel = formatRangeShort(tl.personStart, tl.personEnd, tl.startEstimated, tl.endEstimated);
  const eraCaption = getEraCaptionForYear(tl.personStart);
  const contemps = Array.isArray(tl.contemporaries) ? tl.contemporaries : [];

  // Posição da janela destacada na faixa macro 4004 a.C. -> 100 d.C.
  const macroLeft = clampPct(((winStart - MACRO_START) / MACRO_SPAN) * 100);
  const macroRight = clampPct(((winEnd - MACRO_START) / MACRO_SPAN) * 100);
  const macroWidth = Math.max(2.2, macroRight - macroLeft);

  const macroTicksHtml = MACRO_ERA_MARKERS.map((mk) => {
    const pct = clampPct(((mk.year - MACRO_START) / MACRO_SPAN) * 100);
    return (
      `<span class="pt-tl-macro-tick" style="left:${pct.toFixed(2)}%;">` +
        `<span class="pt-tl-macro-tick-line"></span>` +
        `<span class="pt-tl-macro-tick-lbl">${escapeHtml(mk.label)}</span>` +
      '</span>'
    );
  }).join('');

  // Posição da barra dourada da pessoa principal na escala detalhada
  const pLeft = yearToPct(tl.personStart, winStart, winEnd);
  const pRight = yearToPct(tl.personEnd, winStart, winEnd);
  const pWidth = Math.max(2.5, pRight - pLeft);

  // Linha tracejada vertical no início (ou no fim, caso o fim fique melhor visível)
  const guidePct = pLeft;

  const contempRowsHtml = contemps.map((c) => {
    const cLeft = yearToPct(c.startYear, winStart, winEnd);
    const cRight = yearToPct(c.endYear, winStart, winEnd);
    const cWidth = Math.max(2.2, cRight - cLeft);
    const cLabel = formatRangeShort(c.startYear, c.endYear);

    // Coloca o rótulo à direita se houver espaço; senão à esquerda; se a barra ocupar quase tudo, acima
    const spaceRight = 100 - cRight;
    const spaceLeft = cLeft;
    let labelPos = 'right';
    if (spaceRight < 26 && spaceLeft >= 28) {
      labelPos = 'left';
    } else if (spaceRight < 24 && spaceLeft < 24) {
      labelPos = 'above';
    }

    const labelInner =
      `<span class="pt-tl-bar-name">${escapeHtml(c.name)}</span> ` +
      `<span class="pt-tl-bar-years">${escapeHtml(cLabel)}</span>`;

    if (labelPos === 'above') {
      return `
        <button type="button" class="pt-tl-row pt-tl-row--stacked" data-pt-jump-person="${c.id}" title="Abrir ${escapeHtml(c.name)}">
          <span class="pt-tl-row-top-label" style="left:${Math.min(cLeft, 55).toFixed(2)}%;">${labelInner}</span>
          <span class="pt-tl-track">
            <span class="pt-tl-bar pt-tl-bar--contemp" style="left:${cLeft.toFixed(2)}%;width:${cWidth.toFixed(2)}%;"></span>
          </span>
        </button>
      `;
    }

    if (labelPos === 'left') {
      return `
        <button type="button" class="pt-tl-row" data-pt-jump-person="${c.id}" title="Abrir ${escapeHtml(c.name)}">
          <span class="pt-tl-track">
            <span class="pt-tl-inline-label pt-tl-inline-label--left" style="right:${(100 - cLeft + 1.4).toFixed(2)}%;">${labelInner}</span>
            <span class="pt-tl-bar pt-tl-bar--contemp" style="left:${cLeft.toFixed(2)}%;width:${cWidth.toFixed(2)}%;"></span>
          </span>
        </button>
      `;
    }

    return `
      <button type="button" class="pt-tl-row" data-pt-jump-person="${c.id}" title="Abrir ${escapeHtml(c.name)}">
        <span class="pt-tl-track">
          <span class="pt-tl-bar pt-tl-bar--contemp" style="left:${cLeft.toFixed(2)}%;width:${cWidth.toFixed(2)}%;"></span>
          <span class="pt-tl-inline-label pt-tl-inline-label--right" style="left:${(cRight + 1.4).toFixed(2)}%;">${labelInner}</span>
        </span>
      </button>
    `;
  }).join('');

  const ticks = buildNiceAxisTicks(winStart, winEnd);
  const axisHtml = ticks.map((t) => (
    `<span class="pt-tl-axis-tick" style="left:${t.pct.toFixed(2)}%;">${escapeHtml(t.label)}</span>`
  )).join('');

  const contempPhrase = contemps.length
    ? `com ${contemps.length} contemporâneo${contemps.length === 1 ? '' : 's'}`
    : 'em escala ampliada';

  return `
    <section class="pt-tl-card">
      <h3 class="pt-tl-heading">Linha do Tempo</h3>
      <p class="pt-tl-desc">
        A faixa vai da Criação até 100 d.C.; o trecho destacado, <strong>${escapeHtml(winRangeLabel)}</strong>, aparece abaixo em escala ampliada ao redor desta vida, ${escapeHtml(contempPhrase)}. Os anos seguem a <em>cronologia tradicional</em> (Jones/Ussher).
      </p>

      <div class="pt-tl-macro-wrap">
        <div class="pt-tl-macro-bar">
          <span class="pt-tl-macro-window" style="left:${macroLeft.toFixed(2)}%;width:${macroWidth.toFixed(2)}%;"></span>
          ${macroTicksHtml}
        </div>
        <div class="pt-tl-macro-ends">
          <span>4004 a.C.</span>
          <span>100 d.C.</span>
        </div>
      </div>

      <div class="pt-tl-chart">
        <span class="pt-tl-guide" style="left:${guidePct.toFixed(2)}%;"></span>

        <div class="pt-tl-focus-block">
          <div class="pt-tl-focus-header" style="padding-left:${Math.min(pLeft, 48).toFixed(2)}%;">
            <span class="pt-tl-era-tag">${escapeHtml(eraCaption)}</span>
            <span class="pt-tl-focus-title">
              <strong>${escapeHtml(p.name)}</strong>
              <span class="pt-tl-bar-years">${escapeHtml(personRangeLabel)}</span>
            </span>
          </div>
          <div class="pt-tl-track">
            <span class="pt-tl-bar pt-tl-bar--focus" style="left:${pLeft.toFixed(2)}%;width:${pWidth.toFixed(2)}%;"></span>
          </div>
        </div>

        <div class="pt-tl-contemps">
          ${contempRowsHtml || '<p class="pt-tl-empty-note">Nenhum contemporâneo com datas exatas registrado.</p>'}
        </div>

        <div class="pt-tl-axis">${axisHtml}</div>
      </div>

      <p class="pt-tl-caption">
        Linha do tempo da vida de ${escapeHtml(p.name)} ao lado de personagens da mesma época. Toque em qualquer contemporâneo para abrir sua página.
      </p>
    </section>
  `;
}

/**
 * Renderiza a seção visual de Menções por Livro em 2 colunas (estilo Begat),
 * com barras proporcionais clicáveis e lista filtrada de versículos logo abaixo.
 */
export function renderPersonMentionsSectionHtml(
  context,
  { selectedBook = 0, showAllVerses = false } = {}
) {
  const p = context && context.person;
  if (!p) return '';

  const totalVerses = Array.isArray(context.parsedVerses) ? context.parsedVerses.length : 0;
  const books = Array.isArray(context.versesByBook) ? context.versesByBook : [];

  if (!totalVerses) {
    return `
      <section class="pt-tl-card">
        <h3 class="pt-tl-heading">Menções</h3>
        <p class="pt-tl-desc">Nenhum versículo marcado para ${escapeHtml(p.name)}.</p>
      </section>
    `;
  }

  const maxCount = books.reduce((acc, g) => Math.max(acc, g.count || 0), 1);

  // Divide em 2 colunas na ordem canônica (igual ao Begat: coluna esquerda primeiro, depois direita)
  const mid = Math.ceil(books.length / 2);
  const leftBooks = books.slice(0, mid);
  const rightBooks = books.slice(mid);

  const renderBookRow = (g) => {
    const isAct = Number(selectedBook) === Number(g.book);
    const barPct = Math.max(2, Math.round((g.count / maxCount) * 100));
    const nextBook = isAct ? 0 : g.book;
    return `
      <button
        type="button"
        class="pt-mention-row${isAct ? ' is-active' : ''}"
        data-pt-book-filter="${nextBook}"
        title="${escapeHtml(g.name)} — ${g.count} versículo(s)"
      >
        <span class="pt-mention-book">${escapeHtml(g.name || g.abbr)}</span>
        <span class="pt-mention-bar-track">
          <span class="pt-mention-bar-fill" style="width:${barPct}%;"></span>
        </span>
        <span class="pt-mention-count">${g.count}</span>
      </button>
    `;
  };

  const gridHtml = books.length
    ? `
      <div class="pt-mentions-grid">
        <div class="pt-mentions-col">${leftBooks.map(renderBookRow).join('')}</div>
        ${rightBooks.length ? `<div class="pt-mentions-col">${rightBooks.map(renderBookRow).join('')}</div>` : ''}
      </div>
    `
    : '';

  const activeBookGroup = selectedBook > 0
    ? books.find((g) => Number(g.book) === Number(selectedBook)) || null
    : null;
  const filteredRefs = activeBookGroup ? activeBookGroup.refs : context.parsedVerses;
  const maxShown = showAllVerses ? filteredRefs.length : 30;
  const shownRefs = filteredRefs.slice(0, maxShown);
  const remaining = Math.max(0, filteredRefs.length - shownRefs.length);

  const filterBanner = activeBookGroup
    ? `
      <div class="pt-mentions-filter-bar">
        <span>Mostrando <strong>${escapeHtml(activeBookGroup.name)}</strong> (${activeBookGroup.count} vers.)</span>
        <button type="button" class="pt-mini-btn" data-pt-book-filter="0">Ver todos (${totalVerses})</button>
      </div>
    `
    : `
      <div class="pt-mentions-filter-bar">
        <span>Todos os versículos (${totalVerses})</span>
      </div>
    `;

  const bookCountLabel = books.length
    ? ` em <strong>${books.length}</strong> livro${books.length === 1 ? '' : 's'}`
    : '';

  return `
    <section class="pt-tl-card">
      <h3 class="pt-tl-heading">Menções</h3>
      <p class="pt-tl-desc">
        <strong>${escapeHtml(p.name)}</strong> aparece em <strong>${totalVerses}</strong> versículo${totalVerses === 1 ? '' : 's'}${bookCountLabel}. Selecione um livro para filtrar os versículos.
      </p>

      ${gridHtml}
      ${filterBanner}

      <div class="pt-chips-wrap">
        ${shownRefs.map((ref) => (
          `<button type="button" class="pt-ref-chip" data-pt-verse-ref="${escapeHtml(ref)}" data-pt-verse-book="${selectedBook}">${escapeHtml(ref)}</button>`
        )).join('')}
        ${remaining > 0 ? buildAutoLoadSentinelHtml({ id: 'pt-more-verses', text: `Carregando mais versículos (${remaining} restantes)…` }) : ''}
      </div>
    </section>
  `;
}
