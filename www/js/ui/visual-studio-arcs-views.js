/**
 * Visualizações avançadas e motor interativo de Zoom/Pan vetorial para a aba Arcos do Estúdio Visual:
 * - Mapa de Calor por Capítulos (todos os 66 livros × capítulos, inspirado em OpenBible / Viz.Bible)
 * - Fluxo entre Blocos Canônicos (diagrama Sankey de origem → destino)
 * - Painel detalhado de Capítulos do Livro (arcos internos + ligações por capítulo)
 * - Ranking & Blocos Canônicos
 */

import { getBookName } from '../core/canon.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

export const CANON_DIVISIONS = [
  { id: 'pentateuch', label: 'Pentateuco', short: 'Pentateuco', from: 1, to: 5, color: '#2563eb' },
  { id: 'history', label: 'Históricos', short: 'Históricos', from: 6, to: 17, color: '#3b82f6' },
  { id: 'poetry', label: 'Poéticos & Sapienciais', short: 'Poéticos', from: 18, to: 22, color: '#6366f1' },
  { id: 'major_prophets', label: 'Profetas Maiores', short: 'Prof. Maiores', from: 23, to: 27, color: '#7c3aed' },
  { id: 'minor_prophets', label: 'Profetas Menores', short: 'Prof. Menores', from: 28, to: 39, color: '#9333ea' },
  { id: 'gospels', label: 'Evangelhos', short: 'Evangelhos', from: 40, to: 43, color: '#0d9488' },
  { id: 'acts', label: 'Atos', short: 'Atos', from: 44, to: 44, color: '#059669' },
  { id: 'paul', label: 'Epístolas Paulinas', short: 'Paulinas', from: 45, to: 57, color: '#0284c7' },
  { id: 'general', label: 'Epístolas Gerais', short: 'Gerais', from: 58, to: 65, color: '#d97706' },
  { id: 'revelation', label: 'Apocalipse', short: 'Apocalipse', from: 66, to: 66, color: '#dc2626' }
];

function findDivisionIndex(book) {
  for (let i = 0; i < CANON_DIVISIONS.length; i++) {
    const d = CANON_DIVISIONS[i];
    if (book >= d.from && book <= d.to) return i;
  }
  return 0;
}

export function buildInteractiveStageToolbarHtml() {
  return `
    <div class="vs-arc-pz-bar" data-arc-pz-bar="1">
      <button type="button" class="vs-arc-pz-btn" data-arc-pz="out" aria-label="Diminuir zoom" title="Diminuir zoom">&minus;</button>
      <button type="button" class="vs-arc-pz-btn vs-arc-pz-btn--pct" data-arc-pz="reset" title="Restaurar zoom para 100%">100%</button>
      <button type="button" class="vs-arc-pz-btn" data-arc-pz="in" aria-label="Aumentar zoom" title="Aumentar zoom">+</button>
    </div>
  `;
}

/**
 * Painel de detalhes por capítulo de um livro selecionado no diagrama de Arcos:
 * - Mostra mini-diagrama vetorial com todos os capítulos do livro (1..N) e arcos internos
 * - Lista interativa de capítulos com contagem de ligações
 * - Ligações do capítulo selecionado com salto direto para a Bíblia
 */
export function buildBookChaptersDetailHtml(data, book, selectedChapter = 0, chapterCounts = {}, { isIsolated = false } = {}) {
  const b = Number(book) || 0;
  if (!b || b < 1 || b > 66 || !data) return '';

  const totalCh = Math.max(1, Number(chapterCounts[b]) || 1);
  const arcs = Array.isArray(data.arcs) ? data.arcs : [];
  const bookName = getBookName(b);

  const chStats = Array.from({ length: totalCh }, (_, i) => ({
    ch: i + 1,
    total: 0,
    internal: 0,
    external: 0,
    weightSum: 0,
    links: []
  }));

  const internalArcs = [];

  for (const a of arcs) {
    const involvesFrom = a.fromBook === b;
    const involvesTo = a.toBook === b;
    if (!involvesFrom && !involvesTo) continue;

    if (involvesFrom && involvesTo) {
      const fc = Math.max(1, Math.min(totalCh, Number(a.fromChapter) || 1));
      const tc = Math.max(1, Math.min(totalCh, Number(a.toChapter) || 1));
      internalArcs.push({ ...a, fc, tc });
      chStats[fc - 1].total += 1;
      chStats[fc - 1].internal += 1;
      chStats[fc - 1].weightSum += Number(a.weight) || 1;
      chStats[fc - 1].links.push(a);
      if (tc !== fc) {
        chStats[tc - 1].total += 1;
        chStats[tc - 1].internal += 1;
        chStats[tc - 1].weightSum += Number(a.weight) || 1;
        chStats[tc - 1].links.push(a);
      }
    } else if (involvesFrom) {
      const fc = Math.max(1, Math.min(totalCh, Number(a.fromChapter) || 1));
      chStats[fc - 1].total += 1;
      chStats[fc - 1].external += 1;
      chStats[fc - 1].weightSum += Number(a.weight) || 1;
      chStats[fc - 1].links.push(a);
    } else if (involvesTo) {
      const tc = Math.max(1, Math.min(totalCh, Number(a.toChapter) || 1));
      chStats[tc - 1].total += 1;
      chStats[tc - 1].external += 1;
      chStats[tc - 1].weightSum += Number(a.weight) || 1;
      chStats[tc - 1].links.push(a);
    }
  }

  const totalBookLinks = chStats.reduce((acc, s) => acc + s.total, 0);
  const maxChTotal = Math.max(1, ...chStats.map((s) => s.total));

  // Se nenhum capítulo foi escolhido ainda, seleciona o mais conectado
  let activeCh = Number(selectedChapter) || 0;
  if (activeCh < 1 || activeCh > totalCh) {
    const best = chStats.slice().sort((x, y) => y.total - x.total || y.weightSum - x.weightSum)[0];
    activeCh = best && best.total > 0 ? best.ch : 1;
  }

  // Mini SVG de capítulos do livro (arcos internos + densidade por capítulo)
  const W = 1000;
  const H = 190;
  const PAD_X = 24;
  const BASE_Y = 148;
  const usableW = W - PAD_X * 2;
  const stepX = usableW / totalCh;

  const chArcsSvg = internalArcs.slice(0, 180).map((a) => {
    const x1 = PAD_X + (a.fc - 0.5) * stepX;
    const x2 = PAD_X + (a.tc - 0.5) * stepX;
    const span = Math.abs(x2 - x1);
    const ctrlY = Math.max(14, BASE_Y - Math.min(126, span * 0.42 + 22));
    const midX = (x1 + x2) / 2;
    const isSel = a.fc === activeCh || a.tc === activeCh;
    const stroke = isSel ? '#e11d48' : '#2563eb';
    const op = isSel ? '0.82' : '0.32';
    const sw = isSel ? '1.6' : '1.0';
    return `<path d="M ${x1.toFixed(1)} ${BASE_Y} Q ${midX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${BASE_Y}" fill="none" stroke="${stroke}" stroke-opacity="${op}" stroke-width="${sw}" vector-effect="non-scaling-stroke"></path>`;
  }).join('');

  const labelEvery = totalCh <= 25 ? 1 : totalCh <= 50 ? 2 : totalCh <= 90 ? 5 : 10;
  const chBarsSvg = chStats.map((s) => {
    const x = PAD_X + (s.ch - 1) * stepX;
    const bw = Math.max(2, stepX - (totalCh > 60 ? 0.6 : 1.5));
    const mid = x + bw / 2;
    const isSel = s.ch === activeCh;
    const barH = s.total > 0 ? Math.max(6, Math.round((s.total / maxChTotal) * 34)) : 4;
    const fill = isSel ? '#e11d48' : (s.total > 0 ? (b <= 39 ? '#2563eb' : '#0d9488') : 'rgba(100,116,139,0.25)');
    const showLbl = isSel || s.ch === 1 || s.ch === totalCh || (s.ch % labelEvery === 0);

    return `
      <g data-arc-select-ch="${s.ch}" style="cursor:pointer;">
        <rect x="${x.toFixed(1)}" y="${(BASE_Y - barH).toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="1.2" fill="${fill}" fill-opacity="${isSel ? '1' : '0.78'}">
          <title>${escapeHtml(bookName)} ${s.ch}: ${s.total} conexão(ões)</title>
        </rect>
        ${showLbl ? `<text x="${mid.toFixed(1)}" y="${BASE_Y + 15}" text-anchor="middle" font-size="${isSel ? '10.5' : '9'}" font-weight="${isSel ? '900' : '700'}" fill="${isSel ? '#e11d48' : 'var(--text-muted,#64748b)'}">${s.ch}</text>` : ''}
      </g>
    `;
  }).join('');

  const activeStat = chStats[activeCh - 1] || chStats[0];
  const activeLinks = (activeStat ? activeStat.links : [])
    .slice()
    .sort((x, y) => (Number(y.weight) || 1) - (Number(x.weight) || 1))
    .slice(0, 24);

  return `
    <div class="vs-arc-ch-panel">
      <div class="vs-arc-ch-head">
        <div>
          <strong style="font-size:13.5px;color:var(--text-main);">${escapeHtml(bookName)} &mdash; Capítulos (1 a ${totalCh})</strong>
          <div style="font-size:11.5px;color:var(--text-muted);">${formatIntBr(totalBookLinks)} ligação(ões) no recorte exibido &bull; ${internalArcs.length} interna(s) no próprio livro</div>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn ${isIsolated ? 'is-active' : ''}" data-arc-isolate-book="${b}" style="padding:4px 10px;font-size:11.5px;">
            ${isIsolated ? 'Mostrar toda a Bíblia' : 'Isolar só este livro'}
          </button>
          <button type="button" class="vs-chip-btn" data-arc-close-ch="1" style="padding:4px 9px;font-size:11.5px;">Fechar</button>
        </div>
      </div>

      <div class="vs-arc-ch-svg-wrap">
        <svg class="vs-arc-svg" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" role="img" aria-label="Capítulos de ${escapeHtml(bookName)}">
          ${chArcsSvg}
          <line x1="${PAD_X}" y1="${BASE_Y + 1}" x2="${W - PAD_X}" y2="${BASE_Y + 1}" stroke="var(--border,rgba(100,116,139,0.28))" stroke-width="1"></line>
          ${chBarsSvg}
          <text x="${PAD_X}" y="${H - 8}" font-size="10" font-weight="700" fill="var(--text-muted,#64748b)">Barras = total de ligações por capítulo &bull; Arcos = ligações internas entre capítulos de ${escapeHtml(bookName)}</text>
        </svg>
      </div>

      <div class="vs-arc-ch-grid">
        ${chStats.map((s) => {
          const isSel = s.ch === activeCh;
          const intensity = s.total > 0 ? (0.12 + (s.total / maxChTotal) * 0.35).toFixed(2) : '0';
          const bgStyle = isSel ? '' : (s.total > 0 ? `style="background:rgba(37,99,235,${intensity});"` : '');
          return `
            <button type="button" class="vs-arc-ch-btn${isSel ? ' is-active' : ''}" data-arc-select-ch="${s.ch}" ${bgStyle} title="${escapeHtml(bookName)} ${s.ch}: ${s.total} conexão(ões)">
              <span>${s.ch}</span>
              ${s.total > 0 ? `<small>${s.total}</small>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div class="vs-arc-ch-links">
        <div class="vs-arc-rank-head" style="margin-bottom:6px;">
          <span>Ligações de ${escapeHtml(bookName)} ${activeCh}</span>
          <button type="button" class="vs-chip-btn is-active" data-arc-jump="${b}:${activeCh}:1" style="padding:3px 10px;font-size:11.5px;">Abrir Cap. ${activeCh} na Bíblia</button>
        </div>
        ${activeLinks.length ? `
          <div class="vs-arc-conn-list" style="max-height:220px;">
            ${activeLinks.map((a) => {
              const fromLbl = `${getBookShortAbbr(a.fromBook)} ${a.fromChapter}:${a.fromVerse || 1}`;
              const toLbl = `${getBookShortAbbr(a.toBook)} ${a.toChapter}:${a.toVerse || 1}`;
              return `
                <div class="vs-arc-conn-row">
                  <div class="vs-seg-row">
                    <button type="button" class="vs-chip-btn" data-arc-jump="${a.fromBook}:${a.fromChapter}:${a.fromVerse || 1}" style="padding:3px 8px;font-size:11.5px;">${escapeHtml(fromLbl)}</button>
                    <span style="font-weight:800;color:var(--text-muted);">&harr;</span>
                    <button type="button" class="vs-chip-btn is-active" data-arc-jump="${a.toBook}:${a.toChapter}:${a.toVerse || 1}" style="padding:3px 8px;font-size:11.5px;">${escapeHtml(toLbl)}</button>
                  </div>
                  <span style="font-size:11px;font-weight:700;color:var(--text-muted);">peso ${formatIntBr(a.weight || 1)}</span>
                </div>
              `;
            }).join('')}
          </div>
        ` : `<div style="font-size:12px;color:var(--text-muted);padding:6px 0;">Nenhuma ligação entre as top ${arcs.length} conexões deste recorte passa por ${escapeHtml(bookName)} ${activeCh}.</div>`}
      </div>
    </div>
  `;
}

/**
 * Nova Visualização 1: Mapa de Calor por Capítulos (inspirado em OpenBible / Viz.Bible)
 * Grade panorâmica com todos os 66 livros e seus capítulos coloridos pela densidade de referências.
 */
export function buildArcsChapterHeatmapSvgHtml(data, chapterCounts = {}, { focusBook = 0 } = {}) {
  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];
  if (!arcs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Sem dados suficientes para o mapa de calor por capítulos.</div>';
  }

  const chMap = new Map();
  let maxChScore = 1;
  for (const a of arcs) {
    const k1 = `${a.fromBook}:${a.fromChapter}`;
    const k2 = `${a.toBook}:${a.toChapter}`;
    const v1 = (chMap.get(k1) || 0) + 1;
    chMap.set(k1, v1);
    if (v1 > maxChScore) maxChScore = v1;
    if (k2 !== k1) {
      const v2 = (chMap.get(k2) || 0) + 1;
      chMap.set(k2, v2);
      if (v2 > maxChScore) maxChScore = v2;
    }
  }

  const W = 1320;
  const ROW_H = 14.5;
  const PAD_TOP = 24;
  const PAD_LEFT = 56;
  const PAD_RIGHT = 18;
  const MAX_CH = 150;
  const CELL_W = (W - PAD_LEFT - PAD_RIGHT) / MAX_CH;
  const H = PAD_TOP + 66 * ROW_H + 34;

  const getHeatColor = (val) => {
    if (!val) return 'rgba(148,163,184,0.16)';
    const r = val / maxChScore;
    if (r < 0.2) return '#93c5fd';
    if (r < 0.4) return '#3b82f6';
    if (r < 0.65) return '#1d4ed8';
    if (r < 0.85) return '#d97706';
    return '#dc2626';
  };

  const rowsSvg = [];
  for (let b = 1; b <= 66; b++) {
    const y = PAD_TOP + (b - 1) * ROW_H;
    const nCh = Math.max(1, Number(chapterCounts[b]) || 1);
    const isFocus = focusBook === b;
    const isNTStart = b === 40;
    const abbr = getBookShortAbbr(b) || getBookName(b).slice(0, 4);

    if (isNTStart) {
      rowsSvg.push(`<line x1="8" y1="${(y - 2).toFixed(1)}" x2="${W - 8}" y2="${(y - 2).toFixed(1)}" stroke="#0d9488" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="0.7" vector-effect="non-scaling-stroke"></line>`);
    }

    rowsSvg.push(`
      <text x="${PAD_LEFT - 6}" y="${(y + ROW_H * 0.72).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="${isFocus ? '900' : '700'}" fill="${isFocus ? '#e11d48' : (b <= 39 ? '#2563eb' : '#0d9488')}" data-arc-book="${b}" style="cursor:pointer;">
        ${escapeHtml(abbr)}
      </text>
    `);

    for (let ch = 1; ch <= nCh; ch++) {
      const cnt = chMap.get(`${b}:${ch}`) || 0;
      const x = PAD_LEFT + (ch - 1) * CELL_W;
      const cw = Math.max(1.8, CELL_W - 1.1);
      const chH = ROW_H - 3.2;
      const fill = getHeatColor(cnt);
      rowsSvg.push(`
        <rect x="${x.toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${cw.toFixed(1)}" height="${chH.toFixed(1)}" rx="1.2" fill="${fill}" data-arc-jump="${b}:${ch}:1" style="cursor:pointer;">
          <title>${escapeHtml(getBookName(b))} ${ch}${cnt > 0 ? `: ${cnt} conexão(ões)` : ': sem conexão no recorte'}</title>
        </rect>
      `);
    }
  }

  return `
    <div class="vs-arc-stage vs-arc-stage--pz" data-arc-pz-stage="1">
      ${buildInteractiveStageToolbarHtml()}
      <div class="vs-arc-pz-canvas" data-arc-pz-canvas="1">
        <svg class="vs-arc-svg" data-arc-pz-svg="1" data-vb="0 0 ${W} ${H}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" role="img" aria-label="Mapa de Calor por Capítulos">
          <text x="${PAD_LEFT}" y="14" font-size="10.5" font-weight="800" fill="var(--text-muted,#64748b)">Capítulos 1 &rarr; 150 (cada célula representa 1 capítulo; toque para abrir na Bíblia ou no nome do livro para detalhar)</text>
          ${rowsSvg.join('')}
        </svg>
      </div>
    </div>
    <div class="vs-arc-stage-hint">
      <span>Dê zoom para enxergar capítulos individuais. Toque em uma célula para abrir o capítulo na Bíblia.</span>
      <span class="vs-arc-legend-dots">
        <span><i style="background:#93c5fd;"></i>Baixa</span>
        <span><i style="background:#1d4ed8;"></i>Média</span>
        <span><i style="background:#d97706;"></i>Alta</span>
        <span><i style="background:#dc2626;"></i>Extrema</span>
      </span>
    </div>
  `;
}

/**
 * Nova Visualização 2: Fluxo entre Blocos Canônicos (Diagrama Sankey)
 * Mostra como os 10 blocos da Bíblia se conectam da Origem (esquerda) para o Destino (direita).
 */
export function buildArcsBlockFlowSvgHtml(data) {
  const pairs = Array.isArray(data && data.bookPairs) ? data.bookPairs : [];
  if (!pairs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Sem dados suficientes para o fluxo entre blocos.</div>';
  }

  const flowMap = new Map();
  const srcTotals = new Array(CANON_DIVISIONS.length).fill(0);
  const tgtTotals = new Array(CANON_DIVISIONS.length).fill(0);
  let grandTotal = 0;

  for (const p of pairs) {
    const sIdx = findDivisionIndex(p.fromBook);
    const tIdx = findDivisionIndex(p.toBook);
    const c = Number(p.count) || 0;
    if (!c) continue;
    srcTotals[sIdx] += c;
    tgtTotals[tIdx] += c;
    grandTotal += c;
    const k = `${sIdx}:${tIdx}`;
    flowMap.set(k, (flowMap.get(k) || 0) + c);
  }

  if (grandTotal <= 0) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Sem conexões entre blocos para este recorte.</div>';
  }

  const W = 1120;
  const H = 520;
  const PAD_Y = 38;
  const GAP = 8;
  const BAR_W = 24;
  const LEFT_X = 210;
  const RIGHT_X = W - 210 - BAR_W;

  const activeSrc = CANON_DIVISIONS.map((d, i) => ({ ...d, idx: i, total: srcTotals[i] })).filter((d) => d.total > 0);
  const activeTgt = CANON_DIVISIONS.map((d, i) => ({ ...d, idx: i, total: tgtTotals[i] })).filter((d) => d.total > 0);

  const availSrcH = H - PAD_Y * 2 - Math.max(0, activeSrc.length - 1) * GAP;
  const availTgtH = H - PAD_Y * 2 - Math.max(0, activeTgt.length - 1) * GAP;

  const srcRects = new Map();
  let curY = PAD_Y;
  for (const s of activeSrc) {
    const h = Math.max(12, (s.total / grandTotal) * availSrcH);
    srcRects.set(s.idx, { ...s, x: LEFT_X, y: curY, h, offset: 0 });
    curY += h + GAP;
  }

  const tgtRects = new Map();
  curY = PAD_Y;
  for (const t of activeTgt) {
    const h = Math.max(12, (t.total / grandTotal) * availTgtH);
    tgtRects.set(t.idx, { ...t, x: RIGHT_X, y: curY, h, offset: 0 });
    curY += h + GAP;
  }

  const flows = Array.from(flowMap.entries())
    .map(([k, val]) => {
      const [sIdx, tIdx] = k.split(':').map(Number);
      return { sIdx, tIdx, val };
    })
    .sort((a, b) => b.val - a.val)
    .slice(0, 65);

  const ribbonsSvg = flows.map((f) => {
    const sr = srcRects.get(f.sIdx);
    const tr = tgtRects.get(f.tIdx);
    if (!sr || !tr) return '';
    const sh = Math.max(2, (f.val / sr.total) * sr.h);
    const th = Math.max(2, (f.val / tr.total) * tr.h);
    const sy0 = sr.y + sr.offset;
    const sy1 = sy0 + sh;
    const ty0 = tr.y + tr.offset;
    const ty1 = ty0 + th;
    sr.offset += sh;
    tr.offset += th;

    const x0 = sr.x + BAR_W;
    const x1 = tr.x;
    const cx = (x0 + x1) / 2;
    const pathD = `M ${x0} ${sy0.toFixed(1)} C ${cx} ${sy0.toFixed(1)}, ${cx} ${ty0.toFixed(1)}, ${x1} ${ty0.toFixed(1)} L ${x1} ${ty1.toFixed(1)} C ${cx} ${ty1.toFixed(1)}, ${cx} ${sy1.toFixed(1)}, ${x0} ${sy1.toFixed(1)} Z`;
    const pct = Math.max(1, Math.round((f.val / grandTotal) * 100));
    return `
      <path d="${pathD}" fill="${sr.color}" fill-opacity="0.32" stroke="${sr.color}" stroke-opacity="0.45" stroke-width="0.6" vector-effect="non-scaling-stroke">
        <title>${escapeHtml(sr.label)} &rarr; ${escapeHtml(tr.label)}: ${formatIntBr(f.val)} conexões (${pct}%)</title>
      </path>
    `;
  }).join('');

  const leftNodesSvg = Array.from(srcRects.values()).map((s) => {
    const midY = s.y + s.h / 2;
    const pct = Math.round((s.total / grandTotal) * 100);
    return `
      <g>
        <rect x="${s.x}" y="${s.y.toFixed(1)}" width="${BAR_W}" height="${s.h.toFixed(1)}" rx="3" fill="${s.color}"></rect>
        <text x="${s.x - 10}" y="${midY.toFixed(1)}" text-anchor="end" dominant-baseline="central" font-size="12" font-weight="800" fill="currentColor">
          ${escapeHtml(s.short)} <tspan font-weight="600" fill="var(--text-muted,#64748b)">(${pct}%)</tspan>
        </text>
      </g>
    `;
  }).join('');

  const rightNodesSvg = Array.from(tgtRects.values()).map((t) => {
    const midY = t.y + t.h / 2;
    const pct = Math.round((t.total / grandTotal) * 100);
    return `
      <g>
        <rect x="${t.x}" y="${t.y.toFixed(1)}" width="${BAR_W}" height="${t.h.toFixed(1)}" rx="3" fill="${t.color}"></rect>
        <text x="${t.x + BAR_W + 10}" y="${midY.toFixed(1)}" text-anchor="start" dominant-baseline="central" font-size="12" font-weight="800" fill="currentColor">
          ${escapeHtml(t.short)} <tspan font-weight="600" fill="var(--text-muted,#64748b)">(${formatIntBr(t.total)} &bull; ${pct}%)</tspan>
        </text>
      </g>
    `;
  }).join('');

  return `
    <div class="vs-arc-stage vs-arc-stage--pz" data-arc-pz-stage="1">
      ${buildInteractiveStageToolbarHtml()}
      <div class="vs-arc-pz-canvas" data-arc-pz-canvas="1">
        <svg class="vs-arc-svg" data-arc-pz-svg="1" data-vb="0 0 ${W} ${H}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" role="img" aria-label="Fluxo entre Blocos Canônicos">
          <text x="${LEFT_X + BAR_W}" y="20" text-anchor="end" font-size="12" font-weight="800" fill="#2563eb">ORIGEM (DE)</text>
          <text x="${RIGHT_X}" y="20" text-anchor="start" font-size="12" font-weight="800" fill="#0d9488">DESTINO (PARA)</text>
          ${ribbonsSvg}
          ${leftNodesSvg}
          ${rightNodesSvg}
        </svg>
      </div>
    </div>
    <div class="vs-arc-stage-hint">
      <span>Fitas mais largas indicam maior volume de referências cruzadas entre blocos bíblicos. Use zoom para ler detalhes.</span>
    </div>
  `;
}

/**
 * Ranking & Blocos Canônicos (inspirado em OpenBible / Logos Passage Guide):
 * Mostra os blocos bíblicos mais conectados, ranking de livros com barras proporcionais
 * e capítulos mais citados com salto direto para a Bíblia.
 */
export function buildArcsRankingHtml(data, { focusBook = 0 } = {}) {
  const pairs = Array.isArray(data && data.bookPairs) ? data.bookPairs : [];
  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];
  if (!pairs.length && !arcs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma referência cruzada encontrada para este recorte.</div>';
  }

  const bookCounts = new Map();
  for (const p of pairs) {
    const targetB = (focusBook > 0 && p.fromBook === focusBook) ? p.toBook : p.toBook;
    bookCounts.set(targetB, (bookCounts.get(targetB) || 0) + p.count);
  }
  const rankedBooks = Array.from(bookCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 24);
  const maxBookCount = Math.max(1, rankedBooks[0] ? rankedBooks[0][1] : 1);
  const totalBookLinks = Math.max(1, Array.from(bookCounts.values()).reduce((acc, v) => acc + v, 0));

  const divStats = CANON_DIVISIONS.map((div) => {
    let sum = 0;
    for (const [b, c] of bookCounts.entries()) {
      if (b >= div.from && b <= div.to) sum += c;
    }
    return { ...div, count: sum };
  }).filter((d) => d.count > 0).sort((a, b) => b.count - a.count);
  const maxDivCount = Math.max(1, divStats[0] ? divStats[0].count : 1);

  const chapCounts = new Map();
  for (const a of arcs) {
    const k = `${a.toBook}:${a.toChapter}`;
    const prev = chapCounts.get(k) || { book: a.toBook, chapter: a.toChapter, count: 0, weightSum: 0 };
    prev.count += 1;
    prev.weightSum += Number(a.weight) || 1;
    chapCounts.set(k, prev);
  }
  const topChapters = Array.from(chapCounts.values())
    .sort((a, b) => b.count - a.count || b.weightSum - a.weightSum)
    .slice(0, 12);

  return `
    <div class="vs-arc-rank-grid">
      <div class="vs-arc-rank-box">
        <div class="vs-arc-rank-head">
          <span>Blocos Bíblicos Mais Conectados</span>
          <span class="vs-arc-rank-sub">distribuição no recorte</span>
        </div>
        <div class="vs-arc-rank-bars">
          ${divStats.map((d) => {
            const pct = Math.max(4, Math.round((d.count / maxDivCount) * 100));
            const share = Math.round((d.count / totalBookLinks) * 100);
            return `
              <div class="vs-arc-bar-row">
                <div class="vs-arc-bar-meta">
                  <span class="vs-arc-bar-name">${escapeHtml(d.label)}</span>
                  <span class="vs-arc-bar-val">${formatIntBr(d.count)} (${share}%)</span>
                </div>
                <div class="vs-arc-bar-track">
                  <div class="vs-arc-bar-fill" style="width:${pct}%;background:${d.color};"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="vs-arc-rank-box">
        <div class="vs-arc-rank-head">
          <span>Livros Mais Conectados (Top ${rankedBooks.length})</span>
          <span class="vs-arc-rank-sub">toque para detalhar</span>
        </div>
        <div class="vs-arc-rank-scroll">
          ${rankedBooks.map(([b, cnt], idx) => {
            const pct = Math.max(5, Math.round((cnt / maxBookCount) * 100));
            const isOT = b <= 39;
            const barColor = isOT ? '#2563eb' : '#0d9488';
            return `
              <button type="button" class="vs-arc-book-bar-btn" data-arc-book="${b}">
                <div class="vs-arc-bar-meta">
                  <span class="vs-arc-bar-name">${idx + 1}. ${escapeHtml(getBookName(b))} <em class="vs-arc-test-tag">${isOT ? 'AT' : 'NT'}</em></span>
                  <span class="vs-arc-bar-val">${formatIntBr(cnt)}</span>
                </div>
                <div class="vs-arc-bar-track">
                  <div class="vs-arc-bar-fill" style="width:${pct}%;background:${barColor};"></div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    </div>

    ${topChapters.length ? `
      <div class="vs-arc-rank-box" style="margin-top:10px;">
        <div class="vs-arc-rank-head">
          <span>Capítulos com Maior Concentração de Referências</span>
          <span class="vs-arc-rank-sub">toque para abrir na Bíblia</span>
        </div>
        <div class="vs-arc-chap-chips">
          ${topChapters.map((c) => `
            <button type="button" class="vs-chip-btn" data-arc-jump="${c.book}:${c.chapter}:1" style="padding:5px 10px;font-size:12px;">
              <strong>${escapeHtml(getBookShortAbbr(c.book))} ${c.chapter}</strong>
              <span style="opacity:0.75;margin-left:4px;">(${c.count})</span>
            </button>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

/**
 * Conecta Zoom vetorial real via viewBox do SVG (sem borramento em alta definição)
 * e Pan (arrastar para mover com 1 dedo ou mouse) no palco `[data-arc-pz-stage]`.
 */
export function attachSvgPanZoom(rootEl) {
  if (!rootEl) return () => {};
  const stage = rootEl.querySelector('[data-arc-pz-stage="1"]');
  const canvas = stage ? stage.querySelector('[data-arc-pz-canvas="1"]') : null;
  if (!stage || !canvas) return () => {};

  const svg = canvas.querySelector('svg[data-arc-pz-svg="1"]');
  const vbRaw = svg ? (svg.getAttribute('data-vb') || svg.getAttribute('viewBox') || '') : '';
  const vbParts = vbRaw.trim().split(/\s+/).map(Number);
  const useViewBox = Boolean(svg && vbParts.length === 4 && vbParts[2] > 0 && vbParts[3] > 0);
  const baseW = useViewBox ? vbParts[2] : 1000;
  const baseH = useViewBox ? vbParts[3] : 400;

  const pctBtn = stage.querySelector('[data-arc-pz="reset"]');
  const MIN_Z = 1;
  const MAX_Z = 8;

  let zoom = 1;
  let panX = 0; // em unidades de viewBox quando useViewBox=true, ou px quando fallback
  let panY = 0;

  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let startPanX = 0;
  let startPanY = 0;

  let pinching = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let lastTapTime = 0;

  const clampPan = () => {
    if (zoom <= 1.01) {
      zoom = 1;
      panX = 0;
      panY = 0;
      return;
    }
    if (useViewBox) {
      const vw = baseW / zoom;
      const vh = baseH / zoom;
      const maxX = Math.max(0, baseW - vw);
      const maxY = Math.max(0, baseH - vh);
      panX = Math.max(0, Math.min(maxX, panX));
      panY = Math.max(0, Math.min(maxY, panY));
    } else {
      const maxX = Math.max(80, (stage.clientWidth * (zoom - 1)) / 2 + 120);
      const maxY = Math.max(60, (stage.clientHeight * (zoom - 1)) / 2 + 100);
      panX = Math.max(-maxX, Math.min(maxX, panX));
      panY = Math.max(-maxY, Math.min(maxY, panY));
    }
  };

  const applyTransform = () => {
    clampPan();
    if (useViewBox) {
      const vw = baseW / zoom;
      const vh = baseH / zoom;
      svg.setAttribute('viewBox', `${panX.toFixed(2)} ${panY.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
      canvas.style.transform = '';
    } else {
      canvas.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoom.toFixed(3)})`;
    }
    stage.classList.toggle('is-zoomed', zoom > 1.02);
    if (pctBtn) pctBtn.textContent = `${Math.round(zoom * 100)}%`;
  };

  const setZoom = (nextZoom, focusClientX = null, focusClientY = null) => {
    const prevZoom = zoom;
    const clamped = Math.max(MIN_Z, Math.min(MAX_Z, Number(nextZoom) || 1));
    if (useViewBox && clamped !== prevZoom) {
      const prevW = baseW / prevZoom;
      const prevH = baseH / prevZoom;
      const nextW = baseW / clamped;
      const nextH = baseH / clamped;

      let rx = 0.5;
      let ry = 0.5;
      if (focusClientX !== null && focusClientY !== null) {
        const rect = svg.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          rx = Math.max(0, Math.min(1, (focusClientX - rect.left) / rect.width));
          ry = Math.max(0, Math.min(1, (focusClientY - rect.top) / rect.height));
        }
      }
      panX = panX + (prevW - nextW) * rx;
      panY = panY + (prevH - nextH) * ry;
    }
    zoom = clamped;
    applyTransform();
  };

  stage.querySelectorAll('[data-arc-pz]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const act = btn.getAttribute('data-arc-pz');
      if (act === 'in') setZoom(zoom * 1.45);
      else if (act === 'out') setZoom(zoom / 1.45);
      else {
        zoom = 1;
        panX = 0;
        panY = 0;
        applyTransform();
      }
    });
  });

  const onWheel = (ev) => {
    if (!ev.ctrlKey && zoom <= 1.01) return;
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.2 : 0.84;
    setZoom(zoom * factor, ev.clientX, ev.clientY);
  };
  stage.addEventListener('wheel', onWheel, { passive: false });

  const deltaToUnits = (dxPx, dyPx) => {
    if (!useViewBox) return { dx: dxPx, dy: dyPx };
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width > 0 ? (baseW / zoom) / rect.width : 1;
    const scaleY = rect.height > 0 ? (baseH / zoom) / rect.height : 1;
    return { dx: -dxPx * scaleX, dy: -dyPx * scaleY };
  };

  const onMouseDown = (ev) => {
    if (ev.button !== 0) return;
    if (ev.target.closest('[data-arc-pz-bar]')) return;
    if (zoom <= 1.02) return;
    dragging = true;
    moved = false;
    startX = ev.clientX;
    startY = ev.clientY;
    startPanX = panX;
    startPanY = panY;
  };
  const onMouseMove = (ev) => {
    if (!dragging) return;
    const dxPx = ev.clientX - startX;
    const dyPx = ev.clientY - startY;
    if (Math.hypot(dxPx, dyPx) > 5) moved = true;
    const { dx, dy } = deltaToUnits(dxPx, dyPx);
    panX = startPanX + dx;
    panY = startPanY + dy;
    applyTransform();
  };
  const onMouseUp = () => {
    dragging = false;
  };

  stage.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  const onTouchStart = (ev) => {
    if (ev.target.closest('[data-arc-pz-bar]')) return;
    if (ev.touches.length === 2) {
      ev.preventDefault();
      dragging = false;
      pinching = true;
      moved = true;
      pinchStartDist = Math.hypot(
        ev.touches[1].clientX - ev.touches[0].clientX,
        ev.touches[1].clientY - ev.touches[0].clientY
      );
      pinchStartZoom = zoom;
    } else if (ev.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapTime < 280 && !ev.target.closest('[data-arc-book], [data-arc-jump]')) {
        ev.preventDefault();
        lastTapTime = 0;
        if (zoom > 1.2) {
          zoom = 1;
          panX = 0;
          panY = 0;
          applyTransform();
        } else {
          setZoom(2.5, ev.touches[0].clientX, ev.touches[0].clientY);
        }
        return;
      }
      lastTapTime = now;
      if (zoom > 1.02) {
        dragging = true;
        moved = false;
        startX = ev.touches[0].clientX;
        startY = ev.touches[0].clientY;
        startPanX = panX;
        startPanY = panY;
      }
    }
  };

  const onTouchMove = (ev) => {
    if (pinching && ev.touches.length === 2) {
      ev.preventDefault();
      const dist = Math.hypot(
        ev.touches[1].clientX - ev.touches[0].clientX,
        ev.touches[1].clientY - ev.touches[0].clientY
      );
      if (pinchStartDist > 0) {
        const midX = (ev.touches[0].clientX + ev.touches[1].clientX) / 2;
        const midY = (ev.touches[0].clientY + ev.touches[1].clientY) / 2;
        setZoom(pinchStartZoom * (dist / pinchStartDist), midX, midY);
      }
    } else if (dragging && ev.touches.length === 1 && zoom > 1.02) {
      ev.preventDefault();
      const dxPx = ev.touches[0].clientX - startX;
      const dyPx = ev.touches[0].clientY - startY;
      if (Math.hypot(dxPx, dyPx) > 6) moved = true;
      const { dx, dy } = deltaToUnits(dxPx, dyPx);
      panX = startPanX + dx;
      panY = startPanY + dy;
      applyTransform();
    }
  };

  const onTouchEnd = (ev) => {
    if (ev.touches.length < 2) pinching = false;
    if (ev.touches.length === 0) dragging = false;
  };

  const onClickCapture = (ev) => {
    if (moved) {
      moved = false;
      ev.stopPropagation();
      ev.preventDefault();
    }
  };

  stage.addEventListener('touchstart', onTouchStart, { passive: false });
  stage.addEventListener('touchmove', onTouchMove, { passive: false });
  stage.addEventListener('touchend', onTouchEnd);
  stage.addEventListener('click', onClickCapture, true);

  applyTransform();

  return () => {
    stage.removeEventListener('wheel', onWheel);
    stage.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    stage.removeEventListener('touchstart', onTouchStart);
    stage.removeEventListener('touchmove', onTouchMove);
    stage.removeEventListener('touchend', onTouchEnd);
    stage.removeEventListener('click', onClickCapture, true);
  };
}

// FIM visual-studio-arcs-views.js
