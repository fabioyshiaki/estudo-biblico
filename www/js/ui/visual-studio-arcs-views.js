/**
 * Visualizações avançadas e motor interativo de Zoom/Pan para a aba Arcos do Estúdio Visual:
 * - Diagrama Circular (Roda Canônica / Cordas) — substitui o antigo Lado a Lado
 * - Diagrama de Arcos Canônicos aprimorado (com rótulos de livros, espessura por peso, Zoom e Pan)
 * - Ranking & Blocos Canônicos (inspirado em OpenBible / Logos Passage Guide)
 */

import { getBookName } from '../core/canon.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

const CANON_DIVISIONS = [
  { id: 'pentateuch', label: 'Pentateuco', from: 1, to: 5, color: '#2563eb' },
  { id: 'history', label: 'Históricos', from: 6, to: 17, color: '#3b82f6' },
  { id: 'poetry', label: 'Poéticos & Sapienciais', from: 18, to: 22, color: '#6366f1' },
  { id: 'major_prophets', label: 'Profetas Maiores', from: 23, to: 27, color: '#7c3aed' },
  { id: 'minor_prophets', label: 'Profetas Menores', from: 28, to: 39, color: '#9333ea' },
  { id: 'gospels', label: 'Evangelhos', from: 40, to: 43, color: '#0d9488' },
  { id: 'acts', label: 'Atos', from: 44, to: 44, color: '#059669' },
  { id: 'paul', label: 'Epístolas Paulinas', from: 45, to: 57, color: '#0284c7' },
  { id: 'general', label: 'Epístolas Gerais', from: 58, to: 65, color: '#d97706' },
  { id: 'revelation', label: 'Apocalipse', from: 66, to: 66, color: '#dc2626' }
];

function getPairColor(fromBook, toBook, colorMode) {
  if (colorMode === 'testament') {
    const isCross = (fromBook <= 39) !== (toBook <= 39);
    if (isCross) return '#d97706';
    return fromBook <= 39 ? '#2563eb' : '#0d9488';
  }
  const dist = Math.abs(toBook - fromBook);
  const hue = Math.round((dist / 65) * 265);
  return `hsl(${hue}, 72%, 46%)`;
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
 * Diagrama Circular (Roda Canônica / Cordas):
 * Dispõe os livros conectados em um círculo equilibrado (AT à esquerda/topo, NT à direita/base),
 * ligados por cordas suaves cuja espessura reflete o número de conexões.
 */
export function buildArcsCircularSvgHtml(data, { focusBook = 0, colorMode = 'spectrum' } = {}) {
  const pairs = (Array.isArray(data && data.bookPairs) ? data.bookPairs : []).slice(0, 80);
  if (!pairs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma ligação entre livros encontrada neste recorte.</div>';
  }

  const bookTotals = new Map();
  for (const p of pairs) {
    bookTotals.set(p.fromBook, (bookTotals.get(p.fromBook) || 0) + p.count);
    bookTotals.set(p.toBook, (bookTotals.get(p.toBook) || 0) + p.count);
  }

  // Limita a até 42 livros mais relevantes para manter os rótulos radiais sempre nítidos
  let books = Array.from(bookTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 42)
    .map((x) => x[0]);
  if (focusBook > 0 && !books.includes(focusBook)) {
    books.push(focusBook);
  }
  books = Array.from(new Set(books)).sort((a, b) => a - b);
  const bookSet = new Set(books);
  const activePairs = pairs.filter((p) => bookSet.has(p.fromBook) && bookSet.has(p.toBook));

  const SIZE = 660;
  const CX = SIZE / 2;
  const CY = SIZE / 2;
  const R_RING = 236;
  const R_LABEL = 252;
  const n = Math.max(1, books.length);

  // Distribui os livros no círculo a partir do topo (-90 deg) em sentido horário
  const posByBook = new Map();
  books.forEach((b, idx) => {
    const angle = (-Math.PI / 2) + (idx / n) * Math.PI * 2;
    posByBook.set(b, {
      angle,
      x: CX + Math.cos(angle) * R_RING,
      y: CY + Math.sin(angle) * R_RING,
      lx: CX + Math.cos(angle) * R_LABEL,
      ly: CY + Math.sin(angle) * R_LABEL
    });
  });

  const maxCount = Math.max(1, activePairs[0] ? activePairs[0].count : 1);

  const chordsHtml = activePairs.map((p) => {
    const p1 = posByBook.get(p.fromBook);
    const p2 = posByBook.get(p.toBook);
    if (!p1 || !p2) return '';
    const ratio = p.count / maxCount;
    const strokeW = (1.1 + ratio * 4.2).toFixed(1);
    const opacity = (0.24 + ratio * 0.56).toFixed(2);
    const color = getPairColor(p.fromBook, p.toBook, colorMode);

    // Se for autoconexão (mesmo livro), faz um pequeno laço interno
    if (p.fromBook === p.toBook) {
      const a1 = p1.angle - 0.06;
      const a2 = p1.angle + 0.06;
      const sx = CX + Math.cos(a1) * R_RING;
      const sy = CY + Math.sin(a1) * R_RING;
      const ex = CX + Math.cos(a2) * R_RING;
      const ey = CY + Math.sin(a2) * R_RING;
      const cx = CX + Math.cos(p1.angle) * (R_RING - 48);
      const cy = CY + Math.sin(p1.angle) * (R_RING - 48);
      return `<path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${strokeW}"><title>${escapeHtml(getBookName(p.fromBook))} (interno): ${formatIntBr(p.count)} conexão(ões)</title></path>`;
    }

    // Ponto de controle puxado suavemente para o centro para criar curvas orgânicas
    const pull = 0.22;
    const ctrlX = CX + ((p1.x + p2.x) / 2 - CX) * pull;
    const ctrlY = CY + ((p1.y + p2.y) / 2 - CY) * pull;

    return `
      <path d="M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}"
        fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${strokeW}" stroke-linecap="round">
        <title>${escapeHtml(getBookName(p.fromBook))} → ${escapeHtml(getBookName(p.toBook))}: ${formatIntBr(p.count)} conexão(ões)</title>
      </path>
    `;
  }).join('');

  const maxBookTotal = Math.max(1, ...Array.from(bookTotals.values()));

  const nodesHtml = books.map((b) => {
    const pos = posByBook.get(b);
    const total = bookTotals.get(b) || 0;
    const isOT = b <= 39;
    const isFocus = focusBook > 0 && focusBook === b;
    const dotR = isFocus ? 7.2 : (3.6 + (total / maxBookTotal) * 3.2);
    const fill = isFocus ? '#e11d48' : (isOT ? '#2563eb' : '#0d9488');

    const deg = (pos.angle * 180) / Math.PI;
    const flip = deg > 90 || deg < -90;
    const rotDeg = flip ? deg + 180 : deg;
    const anchor = flip ? 'end' : 'start';
    const abbr = getBookShortAbbr(b) || getBookName(b).slice(0, 4);

    return `
      <g data-arc-book="${b}" style="cursor:pointer;">
        <circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${dotR.toFixed(1)}" fill="${fill}" stroke="var(--bg-surface,#ffffff)" stroke-width="1.5">
          <title>${escapeHtml(getBookName(b))}: ${formatIntBr(total)} conexão(ões)</title>
        </circle>
        <text
          x="${pos.lx.toFixed(1)}"
          y="${pos.ly.toFixed(1)}"
          transform="rotate(${rotDeg.toFixed(1)} ${pos.lx.toFixed(1)} ${pos.ly.toFixed(1)})"
          text-anchor="${anchor}"
          dominant-baseline="central"
          font-size="${isFocus ? '12.5' : '10.8'}"
          font-weight="${isFocus ? '900' : '700'}"
          fill="${isFocus ? '#e11d48' : 'currentColor'}"
        >${escapeHtml(abbr)}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="vs-arc-stage vs-arc-stage--pz" data-arc-pz-stage="1">
      ${buildInteractiveStageToolbarHtml()}
      <div class="vs-arc-pz-canvas" data-arc-pz-canvas="1">
        <svg class="vs-arc-circ-svg" viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="Diagrama Circular de Referências Cruzadas">
          <circle cx="${CX}" cy="${CY}" r="${R_RING}" fill="none" stroke="var(--border,rgba(100,116,139,0.22))" stroke-width="1.2" stroke-dasharray="3 3"></circle>
          ${chordsHtml}
          ${nodesHtml}
        </svg>
      </div>
    </div>
    <div class="vs-arc-stage-hint">
      <span>Use pinça ou + / &minus; para dar zoom e arraste para mover. Toque em qualquer livro no anel para isolar.</span>
      <span class="vs-arc-legend-dots">
        <span><i style="background:#2563eb;"></i>AT</span>
        <span><i style="background:#0d9488;"></i>NT</span>
        ${focusBook > 0 ? '<span><i style="background:#e11d48;"></i>Foco</span>' : ''}
      </span>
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

  // 1. Agrega conexões por livro de destino (ou ambos se toda a Bíblia)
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

  // 2. Agrega por blocos canônicos (Pentateuco, Evangelhos, Paulinas, etc.)
  const divStats = CANON_DIVISIONS.map((div) => {
    let sum = 0;
    for (const [b, c] of bookCounts.entries()) {
      if (b >= div.from && b <= div.to) sum += c;
    }
    return { ...div, count: sum };
  }).filter((d) => d.count > 0).sort((a, b) => b.count - a.count);
  const maxDivCount = Math.max(1, divStats[0] ? divStats[0].count : 1);

  // 3. Capítulos mais conectados a partir dos arcos carregados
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
          <span class="vs-arc-rank-sub">toque para isolar</span>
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
 * Conecta Zoom (pinça 2 dedos, roda do mouse, duplo-toque e botões +/-/100%)
 * e Pan (arrastar para mover com 1 dedo ou mouse) em qualquer palco `[data-arc-pz-stage]`.
 */
export function attachSvgPanZoom(rootEl) {
  if (!rootEl) return () => {};
  const stage = rootEl.querySelector('[data-arc-pz-stage="1"]');
  const canvas = stage ? stage.querySelector('[data-arc-pz-canvas="1"]') : null;
  if (!stage || !canvas) return () => {};

  const pctBtn = stage.querySelector('[data-arc-pz="reset"]');
  const MIN_Z = 1;
  const MAX_Z = 5;

  let zoom = 1;
  let panX = 0;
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
    const maxX = Math.max(80, (stage.clientWidth * (zoom - 1)) / 2 + 120);
    const maxY = Math.max(60, (stage.clientHeight * (zoom - 1)) / 2 + 100);
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  };

  const applyTransform = () => {
    clampPan();
    canvas.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoom.toFixed(3)})`;
    stage.classList.toggle('is-zoomed', zoom > 1.02);
    if (pctBtn) pctBtn.textContent = `${Math.round(zoom * 100)}%`;
  };

  const setZoom = (nextZoom) => {
    zoom = Math.max(MIN_Z, Math.min(MAX_Z, Number(nextZoom) || 1));
    applyTransform();
  };

  stage.querySelectorAll('[data-arc-pz]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const act = btn.getAttribute('data-arc-pz');
      if (act === 'in') setZoom(zoom * 1.35);
      else if (act === 'out') setZoom(zoom / 1.35);
      else {
        zoom = 1;
        panX = 0;
        panY = 0;
        applyTransform();
      }
    });
  });

  // Mouse wheel zoom
  const onWheel = (ev) => {
    if (!ev.ctrlKey && zoom <= 1.01) return;
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.18 : 0.85;
    setZoom(zoom * factor);
  };
  stage.addEventListener('wheel', onWheel, { passive: false });

  // Pointer/Mouse drag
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
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (Math.hypot(dx, dy) > 5) moved = true;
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

  // Touch pinch + pan + double-tap zoom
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
      if (now - lastTapTime < 280 && !ev.target.closest('[data-arc-book]')) {
        ev.preventDefault();
        lastTapTime = 0;
        if (zoom > 1.2) {
          zoom = 1;
          panX = 0;
          panY = 0;
          applyTransform();
        } else {
          setZoom(2.2);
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
        setZoom(pinchStartZoom * (dist / pinchStartDist));
      }
    } else if (dragging && ev.touches.length === 1 && zoom > 1.02) {
      ev.preventDefault();
      const dx = ev.touches[0].clientX - startX;
      const dy = ev.touches[0].clientY - startY;
      if (Math.hypot(dx, dy) > 6) moved = true;
      panX = startPanX + dx;
      panY = startPanY + dy;
      applyTransform();
    }
  };

  const onTouchEnd = (ev) => {
    if (ev.touches.length < 2) pinching = false;
    if (ev.touches.length === 0) dragging = false;
  };

  // Suprime clique acidental em livro imediatamente após arrastar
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
