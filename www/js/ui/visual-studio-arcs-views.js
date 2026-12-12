/**
 * Modos de análise, pesquisa e comparação para a aba Referências Cruzadas do Estúdio Visual:
 * - Ranking: blocos bíblicos, livros mais conectados e capítulos de maior concentração
 * - Pesquisar: busca instantânea por livro, capítulo, versículo ou abreviação com filtros
 * - Comparar: comparação bilateral entre dois livros (conexões diretas + convergência de alvos)
 * - Capítulos: explorador de capítulos de qualquer livro e suas ligações
 */

import { getBookName } from '../core/canon.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

export const CANON_DIVISIONS = [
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

function normalizeSearchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function formatArcRef(book, ch, v) {
  return `${getBookName(book)} ${ch}:${v || 1}`;
}

function formatArcShort(book, ch, v) {
  return `${getBookShortAbbr(book)} ${ch}:${v || 1}`;
}

/**
 * 1. Ranking & Blocos Canônicos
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
    .slice(0, 14);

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
          <span class="vs-arc-rank-sub">toque para ver capítulos</span>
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
 * 2. Pesquisar Referências: busca instantânea + filtros + ordenação
 */
export function buildRefsSearchHtml(data, { query = '', filterKind = 'all', sortBy = 'weight' } = {}) {
  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];
  if (!arcs.length) {
    return '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma referência disponível para pesquisar neste recorte.</div>';
  }

  const normQ = normalizeSearchText(query);
  let filtered = arcs.filter((a) => {
    if (filterKind === 'cross' && !a.isCrossTestament) return false;
    if (filterKind === 'same' && a.fromBook !== a.toBook) return false;
    if (filterKind === 'diff' && a.fromBook === a.toBook) return false;
    if (!normQ) return true;

    const hay = normalizeSearchText(
      `${getBookName(a.fromBook)} ${getBookShortAbbr(a.fromBook)} ${a.fromChapter}:${a.fromVerse || 1} ` +
      `${getBookName(a.toBook)} ${getBookShortAbbr(a.toBook)} ${a.toChapter}:${a.toVerse || 1}`
    );
    return normQ.split(/\s+/).every((term) => hay.includes(term));
  });

  if (sortBy === 'canon') {
    filtered = filtered.slice().sort((a, b) =>
      (a.fromBook - b.fromBook) ||
      (a.fromChapter - b.fromChapter) ||
      ((a.fromVerse || 1) - (b.fromVerse || 1)) ||
      ((b.weight || 1) - (a.weight || 1))
    );
  } else {
    filtered = filtered.slice().sort((a, b) => (Number(b.weight) || 1) - (Number(a.weight) || 1));
  }

  const shown = filtered.slice(0, 150);

  return `
    <div class="vs-ref-search-bar">
      <div class="vs-ref-search-row">
        <input type="search" class="vs-input vs-ref-search-input" id="vs-ref-search-input" value="${escapeHtml(query)}" placeholder="Buscar referência (ex.: Salmos 23, Is 53, Jo 3:16, Hb)...">
        ${query ? '<button type="button" class="vs-chip-btn" id="vs-ref-search-clear" style="padding:6px 10px;">Limpar</button>' : ''}
      </div>
      <div class="vs-ref-filter-row">
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${filterKind === 'all' ? ' is-active' : ''}" data-ref-filter="all" style="padding:4px 9px;font-size:11.5px;">Todas</button>
          <button type="button" class="vs-chip-btn${filterKind === 'cross' ? ' is-active' : ''}" data-ref-filter="cross" style="padding:4px 9px;font-size:11.5px;">Ponte AT &harr; NT</button>
          <button type="button" class="vs-chip-btn${filterKind === 'same' ? ' is-active' : ''}" data-ref-filter="same" style="padding:4px 9px;font-size:11.5px;">Mesmo livro</button>
          <button type="button" class="vs-chip-btn${filterKind === 'diff' ? ' is-active' : ''}" data-ref-filter="diff" style="padding:4px 9px;font-size:11.5px;">Livros diferentes</button>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${sortBy === 'weight' ? ' is-active' : ''}" data-ref-sort="weight" style="padding:4px 9px;font-size:11.5px;">Maior peso</button>
          <button type="button" class="vs-chip-btn${sortBy === 'canon' ? ' is-active' : ''}" data-ref-sort="canon" style="padding:4px 9px;font-size:11.5px;">Ordem bíblica</button>
        </div>
      </div>
    </div>

    <div class="vs-ref-count-bar">
      <span>${formatIntBr(filtered.length)} referência(s) encontrada(s)${filtered.length > shown.length ? ` (exibindo ${shown.length})` : ''}</span>
      <span>toque em qualquer passagem para abrir na Bíblia</span>
    </div>

    <div class="vs-arc-conn-list" style="max-height:420px;">
      ${shown.length ? shown.map((c) => `
        <div class="vs-arc-conn-row">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn" data-arc-jump="${c.fromBook}:${c.fromChapter}:${c.fromVerse || 1}" style="padding:4px 9px;font-size:11.8px;">${escapeHtml(formatArcRef(c.fromBook, c.fromChapter, c.fromVerse))}</button>
            <span style="font-weight:800;color:var(--text-muted);">&harr;</span>
            <button type="button" class="vs-chip-btn is-active" data-arc-jump="${c.toBook}:${c.toChapter}:${c.toVerse || 1}" style="padding:4px 9px;font-size:11.8px;">${escapeHtml(formatArcRef(c.toBook, c.toChapter, c.toVerse))}</button>
          </div>
          <div class="vs-seg-row">
            ${c.isCrossTestament ? '<span class="vs-ref-badge-cross">AT &harr; NT</span>' : ''}
            <span style="font-size:11px;font-weight:700;color:var(--text-muted);">peso ${formatIntBr(c.weight || 1)}</span>
          </div>
        </div>
      `).join('') : '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma referência corresponde à busca atual.</div>'}
    </div>
  `;
}

/**
 * 3. Comparar Dois Livros: conexões diretas entre A e B + livros em comum citados por ambos
 */
export function buildRefsCompareHtml(data, { bookA = 45, bookB = 48 } = {}) {
  const arcs = Array.isArray(data && data.arcs) ? data.arcs : [];
  const pairs = Array.isArray(data && data.bookPairs) ? data.bookPairs : [];
  const bA = Number(bookA) || 45;
  const bB = Number(bookB) || 48;

  const bookOptionsHtml = (selected) => Array.from({ length: 66 }, (_, i) => {
    const b = i + 1;
    return `<option value="${b}" ${b === selected ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`;
  }).join('');

  // Ligações diretas entre A e B
  const directLinks = arcs.filter((a) =>
    (a.fromBook === bA && a.toBook === bB) ||
    (a.fromBook === bB && a.toBook === bA)
  ).sort((x, y) => (Number(y.weight) || 1) - (Number(x.weight) || 1));

  // Livros conectados por A e por B (convergência de fontes/alvos)
  const targetsA = new Map();
  const targetsB = new Map();
  for (const p of pairs) {
    if (p.fromBook === bA && p.toBook !== bA && p.toBook !== bB) {
      targetsA.set(p.toBook, (targetsA.get(p.toBook) || 0) + p.count);
    }
    if (p.toBook === bA && p.fromBook !== bA && p.fromBook !== bB) {
      targetsA.set(p.fromBook, (targetsA.get(p.fromBook) || 0) + p.count);
    }
    if (p.fromBook === bB && p.toBook !== bA && p.toBook !== bB) {
      targetsB.set(p.toBook, (targetsB.get(p.toBook) || 0) + p.count);
    }
    if (p.toBook === bB && p.fromBook !== bA && p.fromBook !== bB) {
      targetsB.set(p.fromBook, (targetsB.get(p.fromBook) || 0) + p.count);
    }
  }

  const commonBooks = [];
  for (const [b, cntA] of targetsA.entries()) {
    if (targetsB.has(b)) {
      const cntB = targetsB.get(b);
      commonBooks.push({ book: b, cntA, cntB, sum: cntA + cntB });
    }
  }
  commonBooks.sort((x, y) => y.sum - x.sum);

  const presets = [
    [45, 48, 'Romanos × Gálatas'],
    [58, 3, 'Hebreus × Levítico'],
    [66, 27, 'Apocalipse × Daniel'],
    [19, 58, 'Salmos × Hebreus'],
    [43, 1, 'João × Gênesis']
  ];

  return `
    <div class="vs-ref-compare-top">
      <div class="vs-seg-row" style="margin-bottom:8px;">
        <span style="font-size:11.5px;font-weight:700;color:var(--text-muted);margin-right:4px;">Comparações rápidas:</span>
        ${presets.map(([pa, pb, lbl]) => `
          <button type="button" class="vs-chip-btn${bA === pa && bB === pb ? ' is-active' : ''}" data-ref-cmp-preset="${pa}:${pb}" style="padding:3px 9px;font-size:11.2px;">${escapeHtml(lbl)}</button>
        `).join('')}
      </div>

      <div class="vs-arc-sides-grid">
        <div class="vs-arc-side-box vs-arc-side-box--src">
          <strong style="font-size:11.5px;text-transform:uppercase;color:#2563eb;">Livro A</strong>
          <select class="vs-select" id="vs-ref-cmp-a">${bookOptionsHtml(bA)}</select>
        </div>
        <div class="vs-arc-side-box vs-arc-side-box--tgt">
          <strong style="font-size:11.5px;text-transform:uppercase;color:#0d9488;">Livro B</strong>
          <select class="vs-select" id="vs-ref-cmp-b">${bookOptionsHtml(bB)}</select>
        </div>
      </div>
    </div>

    <div class="vs-arc-rank-grid" style="margin-top:10px;">
      <div class="vs-arc-rank-box">
        <div class="vs-arc-rank-head">
          <span>Ligações Diretas (${escapeHtml(getBookShortAbbr(bA))} &harr; ${escapeHtml(getBookShortAbbr(bB))})</span>
          <span class="vs-arc-rank-sub">${directLinks.length} encontrada(s)</span>
        </div>
        ${directLinks.length ? `
          <div class="vs-arc-conn-list" style="max-height:290px;">
            ${directLinks.slice(0, 40).map((c) => `
              <div class="vs-arc-conn-row">
                <div class="vs-seg-row">
                  <button type="button" class="vs-chip-btn" data-arc-jump="${c.fromBook}:${c.fromChapter}:${c.fromVerse || 1}" style="padding:3px 8px;font-size:11.5px;">${escapeHtml(formatArcShort(c.fromBook, c.fromChapter, c.fromVerse))}</button>
                  <span style="font-weight:800;color:var(--text-muted);">&harr;</span>
                  <button type="button" class="vs-chip-btn is-active" data-arc-jump="${c.toBook}:${c.toChapter}:${c.toVerse || 1}" style="padding:3px 8px;font-size:11.5px;">${escapeHtml(formatArcShort(c.toBook, c.toChapter, c.toVerse))}</button>
                </div>
                <span style="font-size:11px;font-weight:700;color:var(--text-muted);">peso ${formatIntBr(c.weight || 1)}</span>
              </div>
            `).join('')}
          </div>
        ` : `<div style="padding:12px 0;font-size:12px;color:var(--text-muted);">Nenhuma ligação direta entre ${escapeHtml(getBookName(bA))} e ${escapeHtml(getBookName(bB))} nas top ${arcs.length} conexões. Experimente aumentar para 500 referências ou filtrar a Origem/Destino.</div>`}
      </div>

      <div class="vs-arc-rank-box">
        <div class="vs-arc-rank-head">
          <span>Livros em Comum Citados por Ambos</span>
          <span class="vs-arc-rank-sub">${commonBooks.length} livro(s)</span>
        </div>
        ${commonBooks.length ? `
          <div class="vs-arc-rank-scroll" style="max-height:290px;">
            ${commonBooks.slice(0, 20).map((item) => `
              <button type="button" class="vs-arc-book-bar-btn" data-arc-book="${item.book}">
                <div class="vs-arc-bar-meta">
                  <span class="vs-arc-bar-name">${escapeHtml(getBookName(item.book))}</span>
                  <span class="vs-arc-bar-val">${escapeHtml(getBookShortAbbr(bA))}: ${item.cntA} &bull; ${escapeHtml(getBookShortAbbr(bB))}: ${item.cntB}</span>
                </div>
              </button>
            `).join('')}
          </div>
        ` : `<div style="padding:12px 0;font-size:12px;color:var(--text-muted);">Nenhum livro em comum neste recorte.</div>`}
      </div>
    </div>
  `;
}

/**
 * 4. Capítulos de um Livro e suas Ligações
 */
export function buildBookChaptersDetailHtml(data, book, selectedChapter = 0, chapterCounts = {}, { isIsolated = false, showBookPicker = true } = {}) {
  const b = Math.max(1, Math.min(66, Number(book) || 19));
  if (!data) return '';

  const totalCh = Math.max(1, Number(chapterCounts[b]) || 1);
  const arcs = Array.isArray(data.arcs) ? data.arcs : [];
  const bookName = getBookName(b);

  const chStats = Array.from({ length: totalCh }, (_, i) => ({
    ch: i + 1,
    total: 0,
    weightSum: 0,
    links: []
  }));

  for (const a of arcs) {
    const involvesFrom = a.fromBook === b;
    const involvesTo = a.toBook === b;
    if (!involvesFrom && !involvesTo) continue;

    if (involvesFrom) {
      const fc = Math.max(1, Math.min(totalCh, Number(a.fromChapter) || 1));
      chStats[fc - 1].total += 1;
      chStats[fc - 1].weightSum += Number(a.weight) || 1;
      chStats[fc - 1].links.push(a);
    }
    if (involvesTo && !(involvesFrom && Number(a.fromChapter) === Number(a.toChapter))) {
      const tc = Math.max(1, Math.min(totalCh, Number(a.toChapter) || 1));
      chStats[tc - 1].total += 1;
      chStats[tc - 1].weightSum += Number(a.weight) || 1;
      chStats[tc - 1].links.push(a);
    }
  }

  const totalBookLinks = chStats.reduce((acc, s) => acc + s.total, 0);
  const maxChTotal = Math.max(1, ...chStats.map((s) => s.total));

  let activeCh = Number(selectedChapter) || 0;
  if (activeCh < 1 || activeCh > totalCh) {
    const best = chStats.slice().sort((x, y) => y.total - x.total || y.weightSum - x.weightSum)[0];
    activeCh = best && best.total > 0 ? best.ch : 1;
  }

  const activeStat = chStats[activeCh - 1] || chStats[0];
  const activeLinks = (activeStat ? activeStat.links : [])
    .slice()
    .sort((x, y) => (Number(y.weight) || 1) - (Number(x.weight) || 1))
    .slice(0, 30);

  const bookOptionsHtml = Array.from({ length: 66 }, (_, i) => {
    const idx = i + 1;
    return `<option value="${idx}" ${idx === b ? 'selected' : ''}>${escapeHtml(getBookName(idx))}</option>`;
  }).join('');

  return `
    <div class="vs-arc-ch-panel">
      <div class="vs-arc-ch-head">
        <div>
          <strong style="font-size:13.5px;color:var(--text-main);">${escapeHtml(bookName)} &mdash; Capítulos (1 a ${totalCh})</strong>
          <div style="font-size:11.5px;color:var(--text-muted);">${formatIntBr(totalBookLinks)} ligação(ões) no recorte exibido</div>
        </div>
        <div class="vs-seg-row">
          ${showBookPicker ? `<select class="vs-select vs-select--compact" id="vs-ref-ch-book" style="max-width:170px;">${bookOptionsHtml}</select>` : ''}
          <button type="button" class="vs-chip-btn ${isIsolated ? 'is-active' : ''}" data-arc-isolate-book="${b}" style="padding:4px 10px;font-size:11.5px;">
            ${isIsolated ? 'Mostrar toda a Bíblia' : 'Isolar só este livro'}
          </button>
        </div>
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
          <div class="vs-arc-conn-list" style="max-height:260px;">
            ${activeLinks.map((a) => `
              <div class="vs-arc-conn-row">
                <div class="vs-seg-row">
                  <button type="button" class="vs-chip-btn" data-arc-jump="${a.fromBook}:${a.fromChapter}:${a.fromVerse || 1}" style="padding:3px 8px;font-size:11.5px;">${escapeHtml(formatArcShort(a.fromBook, a.fromChapter, a.fromVerse))}</button>
                  <span style="font-weight:800;color:var(--text-muted);">&harr;</span>
                  <button type="button" class="vs-chip-btn is-active" data-arc-jump="${a.toBook}:${a.toChapter}:${a.toVerse || 1}" style="padding:3px 8px;font-size:11.5px;">${escapeHtml(formatArcShort(a.toBook, a.toChapter, a.toVerse))}</button>
                </div>
                <span style="font-size:11px;font-weight:700;color:var(--text-muted);">peso ${formatIntBr(a.weight || 1)}</span>
              </div>
            `).join('')}
          </div>
        ` : `<div style="font-size:12px;color:var(--text-muted);padding:6px 0;">Nenhuma ligação entre as top ${arcs.length} conexões deste recorte passa por ${escapeHtml(bookName)} ${activeCh}. Toque em "Isolar só este livro" para focar todas as referências dele.</div>`}
      </div>
    </div>
  `;
}

// FIM visual-studio-arcs-views.js
