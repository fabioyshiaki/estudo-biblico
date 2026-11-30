import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

export function ensureVisualXrayStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('visual-studio-xray-styles')) return;

  const style = document.createElement('style');
  style.id = 'visual-studio-xray-styles';
  style.textContent = `
    .vs-xray-genre-bar {
      display: flex;
      width: 100%;
      height: 16px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(128, 128, 128, 0.16);
      gap: 2px;
    }
    .vs-xray-genre-seg {
      display: block;
      height: 100%;
      min-width: 4px;
      cursor: pointer;
      transition: opacity 0.15s ease;
    }
    .vs-xray-genre-seg:hover {
      opacity: 0.85;
    }
    .vs-xray-genre-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .vs-xray-genre-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .vs-xray-genre-pill.is-active {
      border-color: var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.14);
    }
    .vs-xray-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 999px;
      flex-shrink: 0;
    }

    /* Estante / Matriz proporcional dos 66 livros */
    .vs-xray-shelf {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: stretch;
    }
    .vs-xray-book {
      flex-grow: 1;
      flex-shrink: 0;
      min-height: 64px;
      padding: 7px 8px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      border-top-width: 4px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 4px;
      text-align: left;
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    .vs-xray-book:active {
      transform: scale(0.96);
    }
    .vs-xray-book.is-selected {
      border-color: var(--accent, #2561a0);
      box-shadow: 0 0 0 2px rgba(37, 97, 160, 0.28);
      background: var(--bg-surface, #ffffff);
    }
    .vs-xray-book-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px;
    }
    .vs-xray-book-abbr {
      font-size: 13.5px;
      font-weight: 900;
      line-height: 1.1;
    }
    .vs-xray-book-ch {
      font-size: 10.5px;
      font-weight: 700;
      color: var(--text-muted, #626d7a);
      white-space: nowrap;
    }
    .vs-xray-book-name {
      font-size: 11px;
      color: var(--text-muted, #626d7a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .vs-xray-book-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      font-size: 10.5px;
      font-weight: 700;
      color: var(--text-muted, #626d7a);
    }

    /* Cartão de inspeção do livro selecionado */
    .vs-xray-detail {
      border-radius: 14px;
      border: 1.5px solid var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-xray-detail-stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(115px, 1fr));
      gap: 7px;
    }
    .vs-xray-mini-stat {
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .vs-xray-mini-lbl {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--text-muted, #626d7a);
    }
    .vs-xray-mini-val {
      font-size: 15px;
      font-weight: 800;
      color: var(--text-main, #1f242b);
    }
  `;
  document.head.appendChild(style);
}

export function buildXraySummaryCardsHtml(data) {
  if (!data) return '';
  const topGeo = data.topPlaceBook;
  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Cânon Completo</span>
        <span class="vs-kpi-value">${formatIntBr(data.totalBooks)} livros</span>
        <span class="vs-kpi-sub">${formatIntBr(data.totalChapters)} caps. • ${formatIntBr(data.totalVerses)} vers.</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Antigo Testamento</span>
        <span class="vs-kpi-value">${String(data.otPct).replace('.', ',')}%</span>
        <span class="vs-kpi-sub">39 livros • ${formatIntBr(data.otVerses)} vers.</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Novo Testamento</span>
        <span class="vs-kpi-value">${String(data.ntPct).replace('.', ',')}%</span>
        <span class="vs-kpi-sub">27 livros • ${formatIntBr(data.ntVerses)} vers.</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Mais Geográfico</span>
        <span class="vs-kpi-value" style="font-size:15px;">${topGeo ? escapeHtml(topGeo.name) : '—'}</span>
        <span class="vs-kpi-sub">${topGeo && topGeo.placesCount > 0 ? `${formatIntBr(topGeo.placesCount)} locais citados` : 'Base geográfica'}</span>
      </div>
    </div>
  `;
}

export function buildXrayGenreBarHtml(data, { activeGenre = 'all' } = {}) {
  if (!data || !Array.isArray(data.genreBreakdown)) return '';

  const segsHtml = data.genreBreakdown.map((g) => {
    const dim = activeGenre !== 'all' && activeGenre !== g.id ? 'opacity:0.28;' : '';
    return `<span class="vs-xray-genre-seg" data-xray-genre="${escapeHtml(g.id)}" style="width:${g.sharePct}%;background:${escapeHtml(g.color)};${dim}" title="${escapeHtml(g.label)}: ${g.bookCount} livros (${g.sharePct}%)"></span>`;
  }).join('');

  const pillsHtml = data.genreBreakdown.map((g) => {
    const isAct = activeGenre === g.id;
    return `
      <button type="button" class="vs-xray-genre-pill${isAct ? ' is-active' : ''}" data-xray-genre="${escapeHtml(g.id)}">
        <span class="vs-xray-dot" style="background:${escapeHtml(g.color)};"></span>
        <span>${escapeHtml(g.shortLabel)}</span>
        <span style="opacity:0.7;font-weight:600;">${String(g.sharePct).replace('.', ',')}%</span>
      </button>
    `;
  }).join('');

  return `
    <div class="vs-xray-genre-bar">${segsHtml}</div>
    <div class="vs-xray-genre-legend">
      <button type="button" class="vs-xray-genre-pill${activeGenre === 'all' ? ' is-active' : ''}" data-xray-genre="all">
        Todos os gêneros
      </button>
      ${pillsHtml}
    </div>
  `;
}

export function buildXrayShelfHtml(data, {
  selectedBook = 0,
  sizeMetric = 'verses' // 'verses' | 'places'
} = {}) {
  if (!data || !Array.isArray(data.books) || !data.books.length) {
    return '<div style="padding:20px;text-align:center;font-size:13px;color:var(--text-muted);">Nenhum livro encontrado para este filtro.</div>';
  }

  const maxMetric = sizeMetric === 'places'
    ? Math.max(1, Number(data.maxPlaces) || 1)
    : Math.max(1, Number(data.maxVerses) || 1);

  return `
    <div class="vs-xray-shelf">
      ${data.books.map((bk) => {
        const val = sizeMetric === 'places' ? bk.placesCount : bk.verses;
        const ratio = Math.sqrt(Math.max(0, val) / maxMetric);
        const basisPx = Math.round(74 + ratio * 116);
        const isSel = Number(selectedBook) === bk.book;
        const metricLabel = sizeMetric === 'places'
          ? `${formatIntBr(bk.placesCount)} loc.`
          : `${formatIntBr(bk.verses)} v.`;

        return `
          <button
            type="button"
            class="vs-xray-book${isSel ? ' is-selected' : ''}"
            data-xray-book="${bk.book}"
            style="flex-basis:${basisPx}px;border-top-color:${escapeHtml(bk.genreColor)};"
            title="${escapeHtml(bk.name)} — ${bk.chapters} caps., ${formatIntBr(bk.verses)} versículos, ${bk.placesCount} locais"
          >
            <div class="vs-xray-book-top">
              <span class="vs-xray-book-abbr">${escapeHtml(bk.abbr)}</span>
              <span class="vs-xray-book-ch">${bk.chapters}c</span>
            </div>
            <div class="vs-xray-book-name">${escapeHtml(bk.name)}</div>
            <div class="vs-xray-book-foot">
              <span>${escapeHtml(metricLabel)}</span>
              <span>${bk.testament}</span>
            </div>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

export function buildXrayBookDetailHtml(bookObj) {
  if (!bookObj) return '';
  return `
    <div class="vs-xray-detail" id="vs-xray-detail-card">
      <div class="vs-card-head">
        <div>
          <div style="font-size:16px;font-weight:900;display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <span class="vs-xray-dot" style="background:${escapeHtml(bookObj.genreColor)};width:11px;height:11px;"></span>
            <span>${escapeHtml(bookObj.name)}</span>
            <span style="font-size:12px;font-weight:700;color:var(--text-muted);">(${escapeHtml(bookObj.testament)} • ${escapeHtml(bookObj.genreLabel)})</span>
          </div>
        </div>
        <button type="button" class="vs-chip-btn" id="vs-xray-close-detail">&times;</button>
      </div>

      <div class="vs-xray-detail-stats">
        <div class="vs-xray-mini-stat">
          <span class="vs-xray-mini-lbl">Capítulos</span>
          <span class="vs-xray-mini-val">${formatIntBr(bookObj.chapters)}</span>
        </div>
        <div class="vs-xray-mini-stat">
          <span class="vs-xray-mini-lbl">Versículos</span>
          <span class="vs-xray-mini-val">${formatIntBr(bookObj.verses)}</span>
        </div>
        <div class="vs-xray-mini-stat">
          <span class="vs-xray-mini-lbl">Média / Cap.</span>
          <span class="vs-xray-mini-val">${String(bookObj.avgVersesPerChapter).replace('.', ',')} v.</span>
        </div>
        <div class="vs-xray-mini-stat">
          <span class="vs-xray-mini-lbl">Peso no Cânon</span>
          <span class="vs-xray-mini-val">${String(bookObj.canonSharePct).replace('.', ',')}%</span>
        </div>
        <div class="vs-xray-mini-stat">
          <span class="vs-xray-mini-lbl">Locais no Atlas</span>
          <span class="vs-xray-mini-val">${formatIntBr(bookObj.placesCount)}</span>
        </div>
      </div>

      <div class="vs-seg-row">
        <button type="button" class="vs-chip-btn is-active" data-xray-open-book="${bookObj.book}">
          &#128214; Abrir no Leitor
        </button>
        <button type="button" class="vs-chip-btn" data-xray-open-words="${bookObj.book}">
          &#9729;&#65039; Nuvem de Palavras
        </button>
        <button type="button" class="vs-chip-btn" data-xray-open-arcs="${bookObj.book}">
          &#127752; Ver Arcos de Conexões
        </button>
      </div>
    </div>
  `;
}
