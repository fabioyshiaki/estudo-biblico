import { getLiteraryDivisionsForBook } from '../formats/canon-literary-divisions.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';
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
      border-radius: 8px;
      overflow: hidden;
      background: rgba(128, 128, 128, 0.16);
      gap: 2px;
    }
    .vs-xray-genre-seg {
      display: block;
      height: 100%;
      cursor: pointer;
      transition: opacity 0.15s ease;
    }
    .vs-xray-genre-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .vs-xray-genre-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 34px;
      padding: 5px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .vs-xray-genre-chip.is-active {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--accent);
    }
    .vs-xray-shelf {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: stretch;
    }
    .vs-xray-spine {
      min-width: 54px;
      padding: 8px 9px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #ffffff;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 4px;
      text-align: left;
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    .vs-xray-spine:active { transform: scale(0.96); }
    .vs-xray-spine.is-selected {
      box-shadow: 0 0 0 2.5px var(--accent);
      transform: translateY(-2px);
    }
    .vs-xray-div-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-xray-div-card {
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      border-left-width: 4px;
      background: var(--bg-app);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
  `;
  document.head.appendChild(style);
}

export function buildXraySummaryCardsHtml(data) {
  if (!data) return '';
  const books = Array.isArray(data.books) ? data.books : [];
  const totalBooks = books.length;
  const totalChapters = books.reduce((s, b) => s + (Number(b.chapters) || 0), 0);
  const totalVerses = books.reduce((s, b) => s + (Number(b.verses) || 0), 0);
  const totalPlaces = books.reduce((s, b) => s + (Number(b.placesCount) || 0), 0);

  return `
    <div class="vs-kpi-grid">
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Livros</span>
        <span class="vs-kpi-value">${formatIntBr(totalBooks)}</span>
        <span class="vs-kpi-sub">no recorte atual</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Capítulos</span>
        <span class="vs-kpi-value">${formatIntBr(totalChapters)}</span>
        <span class="vs-kpi-sub">divisões canônicas</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Versículos</span>
        <span class="vs-kpi-value">${formatIntBr(totalVerses)}</span>
        <span class="vs-kpi-sub">extensão textual</span>
      </div>
      <div class="vs-kpi-card">
        <span class="vs-kpi-label">Locais Citados</span>
        <span class="vs-kpi-value">${formatIntBr(totalPlaces)}</span>
        <span class="vs-kpi-sub">topônimos mapeados</span>
      </div>
    </div>
  `;
}

function resolveGenresList(data) {
  if (!data) return [];
  const raw = data.genres || data.genreStats || data.byGenre || data.genreBreakdown || data.genreSummary;
  if (Array.isArray(raw) && raw.length) {
    return raw.map((g) => ({
      id: g.id || g.key || g.genre || g.genreId || g.label,
      label: g.label || g.name || g.genreLabel || g.id,
      color: g.color || g.genreColor || '#2561a0',
      booksCount: Number(g.booksCount ?? g.count ?? g.books ?? 0),
      versesCount: Number(g.versesCount ?? g.verses ?? g.totalVerses ?? 1)
    }));
  }

  const sourceBooks = Array.isArray(data.allBooks) && data.allBooks.length
    ? data.allBooks
    : (Array.isArray(data.books) ? data.books : []);

  const map = new Map();
  for (const b of sourceBooks) {
    const id = b.genre || b.genreId || b.genreKey || b.genreLabel || 'other';
    let rec = map.get(id);
    if (!rec) {
      rec = {
        id,
        label: b.genreLabel || b.genreName || id,
        color: b.genreColor || '#2561a0',
        booksCount: 0,
        versesCount: 0
      };
      map.set(id, rec);
    }
    rec.booksCount += 1;
    rec.versesCount += Math.max(1, Number(b.verses) || 0);
  }
  return Array.from(map.values());
}

export function buildXrayGenreBarHtml(data, { activeGenre = 'all' } = {}) {
  const genres = resolveGenresList(data);
  if (!genres.length) {
    return '<div style="font-size:13px;color:var(--text-muted);">Sem gêneros literários disponíveis.</div>';
  }
  const totalV = Math.max(1, genres.reduce((s, g) => s + (Number(g.versesCount) || 0), 0));

  return `
    <div>
      <div class="vs-xray-genre-bar">
        ${genres.map((g) => {
          const pct = Math.max(2, ((Number(g.versesCount) || 0) / totalV) * 100);
          const dim = activeGenre !== 'all' && activeGenre !== g.id ? '0.32' : '1';
          return `<span class="vs-xray-genre-seg" data-xray-genre="${escapeHtml(g.id)}" style="width:${pct.toFixed(1)}%;background:${escapeHtml(g.color)};opacity:${dim};" title="${escapeHtml(g.label)}: ${formatIntBr(g.booksCount)} livro(s)"></span>`;
        }).join('')}
      </div>
      <div class="vs-xray-genre-legend">
        <button type="button" class="vs-xray-genre-chip${activeGenre === 'all' ? ' is-active' : ''}" data-xray-genre="all">
          Todos (${genres.reduce((s, g) => s + g.booksCount, 0)})
        </button>
        ${genres.map((g) => {
          const isSel = activeGenre === g.id;
          return `
            <button type="button" class="vs-xray-genre-chip${isSel ? ' is-active' : ''}" data-xray-genre="${escapeHtml(g.id)}">
              <span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${escapeHtml(g.color)};"></span>
              <span>${escapeHtml(g.label)} (${g.booksCount})</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

export function buildXrayShelfHtml(data, { selectedBook = 0, sizeMetric = 'verses' } = {}) {
  const books = Array.isArray(data && data.books) ? data.books : [];
  if (!books.length) {
    return '<div style="padding:16px;text-align:center;color:var(--text-muted);">Nenhum livro encontrado para este filtro.</div>';
  }

  const maxVal = Math.max(
    1,
    ...books.map((b) => (sizeMetric === 'places' ? (Number(b.placesCount) || 0) : (Number(b.verses) || 0)))
  );

  return `
    <div class="vs-xray-shelf">
      ${books.map((b) => {
        const val = sizeMetric === 'places' ? (Number(b.placesCount) || 0) : (Number(b.verses) || 0);
        const ratio = Math.sqrt(Math.max(0, val) / maxVal);
        const flexGrow = Math.max(1, Math.round(ratio * 8));
        const isSel = selectedBook === b.book;
        return `
          <button
            type="button"
            class="vs-xray-spine${isSel ? ' is-selected' : ''}"
            data-xray-book="${b.book}"
            style="flex:${flexGrow} 1 ${Math.round(58 + ratio * 56)}px;background:${escapeHtml(b.genreColor || '#2563eb')};"
            title="${escapeHtml(b.name)} — ${formatIntBr(b.chapters)} caps., ${formatIntBr(b.verses)} vers."
          >
            <span style="font-size:13px;font-weight:800;">${escapeHtml(b.abbr || b.name)}</span>
            <span style="font-size:11px;opacity:0.92;">${sizeMetric === 'places' ? `${formatIntBr(val)} loc.` : `${formatIntBr(b.chapters)}c • ${formatIntBr(val)}v`}</span>
          </button>
        `;
      }).join('')}
    </div>
    <div style="font-size:12.5px;color:var(--text-muted);margin-top:6px;">
      Toque em qualquer livro da estante para abrir sua estrutura literária, divisões narrativas e atalhos.
    </div>
  `;
}

export function buildXrayBookDetailHtml(bookObj) {
  if (!bookObj) return '';
  const lit = getLiteraryDivisionsForBook(bookObj.book);
  const bookAbbr = getBookShortAbbr(bookObj.book) || bookObj.abbr || bookObj.name;

  return `
    <section class="vs-card" id="vs-xray-detail-card" style="border:1.5px solid var(--accent);">
      <div class="vs-card-head">
        <div>
          <div style="font-size:18px;font-weight:800;color:var(--accent);">
            ${escapeHtml(bookObj.name)} <span style="font-size:13px;font-weight:600;color:var(--text-muted);">(${escapeHtml(bookObj.testament)} • ${escapeHtml(bookObj.genreLabel || '')})</span>
          </div>
          <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">
            <strong>${formatIntBr(bookObj.chapters)}</strong> capítulo(s) • <strong>${formatIntBr(bookObj.verses)}</strong> versículo(s) • <strong>${formatIntBr(bookObj.placesCount || 0)}</strong> local(is) geográfico(s)
          </div>
        </div>
        <button type="button" class="vs-chip-btn" id="vs-xray-close-detail">&times;</button>
      </div>

      <div class="vs-seg-row">
        <button type="button" class="vs-chip-btn is-active" data-xray-open-book="${bookObj.book}">Ler desde o Cap. 1</button>
        <button type="button" class="vs-chip-btn" data-xray-open-words="${bookObj.book}">Palavras &amp; Nuvem</button>
        <button type="button" class="vs-chip-btn" data-xray-open-arcs="${bookObj.book}">Referências Cruzadas</button>
      </div>

      ${lit ? `
        <div style="padding:11px 13px;border-radius:10px;background:var(--bg-app);border:1px solid var(--border);font-size:13.8px;line-height:1.5;">
          <strong>Arquitetura Literária do Livro:</strong> ${escapeHtml(lit.structure)}
        </div>

        <div class="vs-card-head" style="margin-top:2px;">
          <span class="vs-card-title">Divisões Literárias e Narrativas (${lit.sections.length} seções)</span>
          <span style="color:var(--text-muted);">toque em Abrir para ler a passagem aqui</span>
        </div>

        <div id="vs-xray-inline-host"></div>

        <div class="vs-xray-div-list">
          ${lit.sections.map((sec, idx) => {
            const refLabel = `${bookAbbr} ${sec.range}`;
            const secKey = `xray:${bookObj.book}:${idx}:${sec.startCh}:${sec.startV}`;
            return `
              <article class="vs-xray-div-card" style="border-left-color:${escapeHtml(sec.formColor)};">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="vs-q-badge" style="background:var(--bg-surface);border:1px solid var(--border);color:var(--text-main);">${escapeHtml(sec.range)}</span>
                    <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${escapeHtml(sec.formColor)};">${escapeHtml(sec.formLabel)}</span>
                  </div>
                  <button
                    type="button"
                    class="app-open-ref-btn"
                    data-xray-jump="${bookObj.book}:${sec.startCh}:${sec.startV}"
                    data-xray-key="${escapeHtml(secKey)}"
                    data-xray-ref="${escapeHtml(refLabel)}"
                    data-xray-title="${escapeHtml(sec.title)}"
                    data-xray-sub="${escapeHtml(`${bookObj.name} • ${sec.formLabel}`)}"
                  >Abrir</button>
                </div>
                <strong>${escapeHtml(sec.title)}</strong>
                <div style="color:var(--text-muted);">${escapeHtml(sec.summary)}</div>
              </article>
            `;
          }).join('')}
        </div>
      ` : ''}
    </section>
  `;
}
