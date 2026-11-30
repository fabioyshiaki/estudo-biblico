import { getBookName, formatReference } from '../core/canon.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

// Quantidade canônica de capítulos por livro (1..66 = 1.189 capítulos)
export const CANON_CHAPTER_COUNTS = [
  0,
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
  12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22
];

export const TOTAL_CANON_CHAPTERS = 1189;

// Posição inicial (0..1188) de cada livro na régua canônica
export const BOOK_CHAPTER_OFFSETS = (() => {
  const offsets = [0];
  let acc = 0;
  for (let b = 1; b <= 66; b++) {
    offsets[b] = acc;
    acc += CANON_CHAPTER_COUNTS[b];
  }
  return offsets;
})();

export function getCanonChapterIndex(book, chapter = 1) {
  const b = Math.max(1, Math.min(66, Number(book) || 1));
  const maxCh = CANON_CHAPTER_COUNTS[b] || 1;
  const c = Math.max(1, Math.min(maxCh, Number(chapter) || 1));
  return BOOK_CHAPTER_OFFSETS[b] + (c - 1);
}

export function ensureVisualArcsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-arcs-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-arcs-styles';
  style.textContent = `
    .vs-arc-stage {
      width: 100%;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background:
        radial-gradient(circle at 50% 85%, rgba(37, 97, 160, 0.08), transparent 65%),
        var(--bg-app, #f7f5f0);
      padding: 10px 8px 6px;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    [data-theme="dark"] .vs-arc-stage {
      background:
        radial-gradient(circle at 50% 85%, rgba(93, 169, 255, 0.1), transparent 65%),
        #11161d;
    }
    .vs-arc-svg {
      display: block;
      width: 100%;
      min-width: 680px;
      height: auto;
      user-select: none;
    }
    .vs-arc-book-bar {
      cursor: pointer;
      transition: opacity 0.14s ease;
    }
    .vs-arc-book-bar:hover {
      opacity: 1 !important;
    }
    .vs-arc-legend {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11.5px;
      color: var(--text-muted, #626d7a);
    }
    .vs-arc-legend-items {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .vs-arc-dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 999px;
      margin-right: 4px;
      vertical-align: middle;
    }
    .vs-arc-conn-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
      max-height: 360px;
      overflow-y: auto;
    }
    .vs-arc-conn-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
    }
    .vs-arc-conn-main {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .vs-arc-ref-btn {
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid rgba(37, 97, 160, 0.28);
      background: var(--bg-surface, #ffffff);
      color: var(--accent, #2561a0);
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
    }
    .vs-arc-ref-btn:active {
      transform: scale(0.96);
    }
    .vs-arc-badge {
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10.8px;
      font-weight: 700;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      color: var(--text-muted, #626d7a);
      white-space: nowrap;
    }
    .vs-arc-badge--cross {
      border-color: rgba(217, 119, 6, 0.4);
      background: rgba(217, 119, 6, 0.12);
      color: #b45309;
    }
    [data-theme="dark"] .vs-arc-badge--cross {
      color: #fcd34d;
      background: rgba(251, 191, 36, 0.15);
    }
  `;
  document.head.appendChild(style);
}

/**
 * Cor do arco no padrão espectral (estilo BibleViz) ou por relação AT/NT.
 */
function resolveArcStrokeColor(arc, colorMode = 'spectrum') {
  const fromOT = arc.fromBook <= 39;
  const toOT = arc.toBook <= 39;

  if (colorMode === 'testament') {
    if (fromOT !== toOT) return '#e11d48'; // AT <-> NT (destaque messiânico/intertestamental)
    return fromOT ? '#2563eb' : '#0d9488'; // AT <-> AT | NT <-> NT
  }

  // Espectro por distância canônica (0 = azul/ciano, 0.5 = verde/âmbar, 1 = vermelho/magenta)
  const distRatio = Math.min(1, Math.abs(arc.toIdx - arc.fromIdx) / TOTAL_CANON_CHAPTERS);
  const hue = Math.round(215 - distRatio * 205); // 215 (azul) -> 10 (vermelho-alaranjado)
  return `hsl(${hue}, 78%, 48%)`;
}

export function buildArcsSummaryCardsHtml(data) {
  if (!data) return '';
  const strongest = data.topConnections && data.topConnections[0] ? data.topConnections[0] : null;
  const strongestLabel = strongest
    ? `${getBookShortAbbr(strongest.fromBook)} ${strongest.fromChapter} ↔ ${getBookShortAbbr(strongest.toBook)} ${strongest.toChapter}`
    : '—';

  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Arcos Exibidos</span>
        <span class="vs-kpi-value">${formatIntBr(data.arcs.length)}</span>
        <span class="vs-kpi-sub">de ${formatIntBr(data.totalMatchedLinks)} refs no filtro</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Conexões AT ↔ NT</span>
        <span class="vs-kpi-value">${formatIntBr(data.crossTestamentCount)}</span>
        <span class="vs-kpi-sub">${data.crossTestamentPct}% das ligações</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Ligação Mais Forte</span>
        <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(strongestLabel)}</span>
        <span class="vs-kpi-sub">${strongest ? `${formatIntBr(strongest.count)} refs (força ${formatIntBr(strongest.weight)})` : 'Sem dados'}</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Livro Mais Conectado</span>
        <span class="vs-kpi-value" style="font-size:15px;">${data.topBookId ? escapeHtml(getBookName(data.topBookId)) : '—'}</span>
        <span class="vs-kpi-sub">${data.topBookCount ? `${formatIntBr(data.topBookCount)} conexões` : 'Recorte atual'}</span>
      </div>
    </div>
  `;
}

export function buildArcsDiagramSvgHtml(data, {
  focusBook = 0,
  colorMode = 'spectrum'
} = {}) {
  const W = 1000;
  const H = 360;
  const PAD_X = 14;
  const BASE_Y = 318;
  const MAX_ARC_H = 296;
  const usableW = W - PAD_X * 2;

  const xForChapterIdx = (idx) => PAD_X + ((idx + 0.5) / TOTAL_CANON_CHAPTERS) * usableW;
  const maxWeight = Math.max(1, Number(data && data.maxArcWeight) || 1);

  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];

  // Desenha arcos menores primeiro para os mais fortes ficarem por cima
  const sortedArcs = arcs.slice().sort((a, b) => (a.weight || 0) - (b.weight || 0));

  const pathsHtml = sortedArcs.map((arc) => {
    const x1 = xForChapterIdx(arc.fromIdx);
    const x2 = xForChapterIdx(arc.toIdx);
    const span = Math.abs(x2 - x1);
    if (span < 0.8) return '';

    const midX = (x1 + x2) / 2;
    const height = Math.max(16, Math.min(MAX_ARC_H, span * 0.52));
    const ctrlY = BASE_Y - height;

    const strengthRatio = Math.sqrt((arc.weight || 1) / maxWeight);
    const strokeW = (0.75 + strengthRatio * 2.1).toFixed(2);
    const opacity = (0.2 + strengthRatio * 0.62).toFixed(2);
    const color = resolveArcStrokeColor(arc, colorMode);

    return `<path d="M ${x1.toFixed(1)} ${BASE_Y} Q ${midX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${BASE_Y}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-opacity="${opacity}" stroke-linecap="round"></path>`;
  }).join('');

  // Barra inferior dos 66 livros proporcionais ao número de capítulos
  const ntStartX = PAD_X + (BOOK_CHAPTER_OFFSETS[40] / TOTAL_CANON_CHAPTERS) * usableW;
  const bookRectsHtml = [];
  const bookLabelsHtml = [];

  for (let b = 1; b <= 66; b++) {
    const startX = PAD_X + (BOOK_CHAPTER_OFFSETS[b] / TOTAL_CANON_CHAPTERS) * usableW;
    const width = Math.max(1.8, (CANON_CHAPTER_COUNTS[b] / TOTAL_CANON_CHAPTERS) * usableW);
    const isOT = b <= 39;
    const isFocused = Number(focusBook) === b;
    const fill = isFocused
      ? '#e11d48'
      : (isOT
        ? (b % 2 === 0 ? '#2b5f9e' : '#4a7cb8')
        : (b % 2 === 0 ? '#0f766e' : '#14998e'));
    const barOpacity = focusBook && !isFocused ? '0.45' : '0.92';

    bookRectsHtml.push(
      `<rect class="vs-arc-book-bar" data-arc-book="${b}" x="${startX.toFixed(2)}" y="${BASE_Y + 3}" width="${Math.max(1.2, width - 0.5).toFixed(2)}" height="12" rx="1.5" fill="${fill}" opacity="${barOpacity}">` +
        `<title>${escapeHtml(getBookName(b))} (${CANON_CHAPTER_COUNTS[b]} caps.) — toque para isolar</title>` +
      '</rect>'
    );

    // Exibe rótulo nos livros com largura suficiente ou no livro focado
    if (width >= 18 || isFocused) {
      bookLabelsHtml.push(
        `<text x="${(startX + width / 2).toFixed(1)}" y="${BASE_Y + 27}" text-anchor="middle" font-size="9.5" font-weight="${isFocused ? '800' : '600'}" fill="${isFocused ? '#e11d48' : 'currentColor'}" opacity="${isFocused ? '1' : '0.72'}">${escapeHtml(getBookShortAbbr(b))}</text>`
      );
    }
  }

  return `
    <div class="vs-arc-stage">
      <svg class="vs-arc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Diagrama de Arcos de Referências Cruzadas Bíblicas">
        ${pathsHtml}
        <line x1="${ntStartX.toFixed(1)}" y1="16" x2="${ntStartX.toFixed(1)}" y2="${BASE_Y + 18}" stroke="currentColor" stroke-opacity="0.24" stroke-dasharray="4 4" stroke-width="1"></line>
        <text x="${(PAD_X + (ntStartX - PAD_X) / 2).toFixed(1)}" y="14" text-anchor="middle" font-size="10.5" font-weight="700" fill="currentColor" opacity="0.58">ANTIGO TESTAMENTO (39 livros)</text>
        <text x="${(ntStartX + (W - PAD_X - ntStartX) / 2).toFixed(1)}" y="14" text-anchor="middle" font-size="10.5" font-weight="700" fill="currentColor" opacity="0.58">NOVO TESTAMENTO (27 livros)</text>
        ${bookRectsHtml.join('')}
        ${bookLabelsHtml.join('')}
      </svg>
    </div>
    <div class="vs-arc-legend">
      <div class="vs-arc-legend-items">
        ${colorMode === 'testament'
          ? `
            <span><span class="vs-arc-dot" style="background:#e11d48;"></span>AT ↔ NT</span>
            <span><span class="vs-arc-dot" style="background:#2563eb;"></span>AT ↔ AT</span>
            <span><span class="vs-arc-dot" style="background:#0d9488;"></span>NT ↔ NT</span>
          `
          : `
            <span><span class="vs-arc-dot" style="background:hsl(210,78%,48%);"></span>Próximas</span>
            <span><span class="vs-arc-dot" style="background:hsl(120,78%,45%);"></span>Média distância</span>
            <span><span class="vs-arc-dot" style="background:hsl(18,82%,48%);"></span>Longas (AT ↔ NT)</span>
          `}
      </div>
      <span>Toque em qualquer barra de livro no rodapé do gráfico para isolar</span>
    </div>
  `;
}

export function buildTopConnectionsListHtml(connections = []) {
  if (!Array.isArray(connections) || !connections.length) {
    return '<div style="padding:18px;text-align:center;font-size:13px;color:var(--text-muted);">Nenhuma referência cruzada encontrada para este filtro.</div>';
  }

  return `
    <div class="vs-arc-conn-list">
      ${connections.map((conn, idx) => {
        const isCross = (conn.fromBook <= 39) !== (conn.toBook <= 39);
        const fromLabel = formatReference(conn.fromBook, conn.fromChapter, conn.sampleFromVerse || 1);
        const toLabel = formatReference(conn.toBook, conn.toChapter, conn.sampleToVerse || 1);
        return `
          <div class="vs-arc-conn-row">
            <div class="vs-arc-conn-main">
              <span style="font-size:11px;font-weight:700;color:var(--text-muted);">#${idx + 1}</span>
              <button type="button" class="vs-arc-ref-btn" data-arc-jump="${conn.fromBook}:${conn.fromChapter}:${conn.sampleFromVerse || 1}">
                ${escapeHtml(fromLabel)}
              </button>
              <span style="font-weight:700;color:var(--text-muted);">&harr;</span>
              <button type="button" class="vs-arc-ref-btn" data-arc-jump="${conn.toBook}:${conn.toChapter}:${conn.sampleToVerse || 1}">
                ${escapeHtml(toLabel)}
              </button>
            </div>
            <div class="vs-arc-conn-main">
              ${isCross ? '<span class="vs-arc-badge vs-arc-badge--cross">AT ↔ NT</span>' : ''}
              <span class="vs-arc-badge">${formatIntBr(conn.count)} ref(s) • força ${formatIntBr(conn.weight)}</span>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}
