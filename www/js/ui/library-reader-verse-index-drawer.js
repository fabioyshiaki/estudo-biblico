/**
 * Gaveta "Versículos" do leitor da Biblioteca (Fase 3, lote
 * F3-6, 19/12/2026): índice automático de referências
 * bíblicas do livro aberto (PDF/EPUB), no mesmo padrão das
 * gavetas de Sumário/Marcações — sem popup novo. Grupos por
 * livro bíblico nascem fechados; tocar na página/capítulo
 * pula no leitor; "Abrir na Bíblia" segue a regra do painel.
 * Varredura incremental com pausar/retomar e cache: na
 * segunda abertura o índice vem pronto do aparelho.
 */
import { filterVerseIndex } from '../domain/book-verse-index-parser.js';
import {
  getCachedVerseIndex, clearVerseIndex, scanBookVerseIndex
} from '../formats/book-verse-index-service.js';
import { renderUiIcon } from './ui-icons.js';

const STYLE_ID = 'lib-reader-verse-index-styles';
const REFS_PAGE = 40;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .lib-vi-progress { height:8px; border-radius:999px; overflow:hidden;
      background:var(--bg-app,#f5f1e8); border:1px solid var(--border,rgba(31,35,40,.14)); }
    .lib-vi-progress-fill { height:100%; background:var(--accent,#274c77);
      transition:width .25s ease; }
    .lib-vi-group { border:1px solid var(--border,rgba(31,35,40,.14));
      border-radius:var(--v3-radius-ctrl,8px); background:var(--bg-app,#f5f1e8); }
    .lib-vi-group > summary { cursor:pointer; padding:10px 12px; font-weight:700;
      font-size:13.5px; color:var(--text-main,#1f2328); list-style:none; }
    .lib-vi-group > summary::-webkit-details-marker { display:none; }
    .lib-vi-group-body { padding:0 10px 10px; display:flex; flex-direction:column; gap:6px; }
    .lib-vi-ref { display:flex; flex-wrap:wrap; align-items:center; gap:5px;
      font-size:12.5px; }
    .lib-vi-ref-label { font-weight:700; color:var(--accent,#274c77);
      background:transparent; border:0; padding:2px 0; cursor:pointer;
      font-family:inherit; font-size:12.5px; }
    .lib-vi-loc { border:1px solid var(--border,rgba(31,35,40,.2));
      background:var(--bg-surface,#fbf9f4); color:var(--text-main,#1f2328);
      border-radius:999px; padding:2px 9px; cursor:pointer;
      font-family:inherit; font-size:12px; font-weight:600; }
    .lib-vi-loc:focus-visible, .lib-vi-ref-label:focus-visible {
      outline:2px solid var(--accent,#274c77); outline-offset:1px; }
    .lib-vi-note { font-size:12.5px; color:var(--text-muted,#5d646d); line-height:1.5; margin:0; }
    .lib-vi-row { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
    .lib-vi-search { flex:1; min-width:150px; padding:8px 10px;
      border-radius:var(--v3-radius-ctrl,8px);
      border:1px solid var(--border,rgba(31,35,40,.16));
      background:var(--bg-surface,#fbf9f4); color:var(--text-main,#1f2328);
      font-family:inherit; font-size:13px; box-sizing:border-box; }
    .lib-vi-sort { padding:8px; border-radius:var(--v3-radius-ctrl,8px);
      border:1px solid var(--border,rgba(31,35,40,.16));
      background:var(--bg-surface,#fbf9f4); color:var(--text-main,#1f2328);
      font-family:inherit; font-size:12.5px; }
  `;
  document.head.appendChild(style);
}

export function renderVerseIndexDrawer({
  hostEl,
  book,
  isPdf,
  totalUnits,
  onJumpPdfPage,
  onJumpEpubChapter,
  onNavigateBible,
  onClose,
  onToast
}) {
  if (!hostEl || !book) return;
  ensureStyles();
  const total = Math.max(0, Math.trunc(Number(totalUnits) || 0));
  const unitName = isPdf ? 'pág.' : 'cap.';
  const state = {
    status: 'loading', // loading|scanning|paused|ready|error
    record: null,
    query: '',
    sortBy: 'biblical',
    cancelScan: false,
    scanSeq: 0,
    openBooks: new Set(),
    shownRefs: new Map()
  };

  function sortedBooks() {
    const index = state.record && state.record.index;
    if (!index) return [];
    let books = filterVerseIndex(index, state.query);
    if (state.sortBy === 'hits') {
      books = books.map((b) => ({
        ...b,
        refs: [...b.refs].sort((x, y) => (y.hits - x.hits)
          || (x.chapter - y.chapter) || (x.verse - y.verse))
      })).sort((a, b) => (b.totalHits - a.totalHits) || (a.bookId - b.bookId));
    }
    return books;
  }

  function statusHtml() {
    const rec = state.record;
    if (state.status === 'loading') {
      return '<p class="lib-vi-note">Procurando índice salvo deste livro…</p>';
    }
    if (state.status === 'error') {
      return `<p class="lib-vi-note">Não foi possível indexar este livro agora.</p>
        <div class="lib-vi-row"><button type="button" class="lib-btn lib-btn--sm" id="lib-vi-retry">Tentar de novo</button></div>`;
    }
    if (!rec) return '';
    const pct = rec.totalUnits > 0
      ? Math.min(100, Math.round((rec.scannedUnits / rec.totalUnits) * 100)) : 0;
    if (state.status === 'scanning' || state.status === 'paused') {
      return `
        <div class="lib-vi-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="lib-vi-progress-fill" style="width:${pct}%;"></div>
        </div>
        <p class="lib-vi-note">${state.status === 'paused' ? 'Pausado' : 'Analisando'}
          ${unitName} ${rec.scannedUnits} de ${rec.totalUnits} (${pct}%) —
          fica salvo neste livro; pode fechar e retomar depois.</p>
        <div class="lib-vi-row">
          ${state.status === 'scanning'
            ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-vi-pause">Pausar</button>'
            : '<button type="button" class="lib-btn lib-btn--sm lib-btn--primary" id="lib-vi-resume">Continuar</button>'}
        </div>`;
    }
    const idx = rec.index || { totalRefs: 0, totalHits: 0, booksCount: 0 };
    if (rec.complete && idx.totalHits === 0) {
      const scannedNoText = rec.emptyTextUnits >= rec.totalUnits && rec.totalUnits > 0;
      return `<p class="lib-vi-note">${scannedNoText && isPdf
        ? 'Este PDF ainda não tem camada de texto pesquisável. Passe pelo Organizador (OCR local) para indexar as referências.'
        : 'Nenhuma referência bíblica reconhecida neste livro.'}</p>
        <div class="lib-vi-row"><button type="button" class="lib-btn lib-btn--sm" id="lib-vi-reindex">Reindexar</button></div>`;
    }
    return `<p class="lib-vi-note"><strong>${idx.totalRefs}</strong> referência(s) ·
      ${idx.totalHits} citação(ões) em ${idx.booksCount} ${Number(idx.booksCount)===1?'livro':'livros'} da Bíblia${rec.complete ? '' : ' (índice parcial)'}.</p>
      <div class="lib-vi-row">
        <label class="lib-vi-note" for="lib-vi-sort">Ordenar:</label>
        <select class="lib-vi-sort" id="lib-vi-sort">
          <option value="biblical"${state.sortBy === 'biblical' ? ' selected' : ''}>Ordem bíblica</option>
          <option value="hits"${state.sortBy === 'hits' ? ' selected' : ''}>Mais citadas</option>
        </select>
        <button type="button" class="lib-btn lib-btn--sm" id="lib-vi-reindex">Reindexar</button>
        ${rec.complete ? '' : '<button type="button" class="lib-btn lib-btn--sm lib-btn--primary" id="lib-vi-resume">Continuar varredura</button>'}
      </div>`;
  }

  function groupsHtml() {
    const books = sortedBooks();
    if (!books.length) {
      if (state.query.trim()) {
        return '<p class="lib-vi-note">Nenhum livro ou passagem com esse filtro.</p>';
      }
      return '';
    }
    return books.map((b) => {
      const shown = state.shownRefs.get(b.bookId) || REFS_PAGE;
      const refs = b.refs.slice(0, shown);
      const open = state.openBooks.has(b.bookId) || Boolean(state.query.trim());
      return `<details class="lib-vi-group" data-vi-book="${b.bookId}"${open ? ' open' : ''}>
        <summary>${escapeHtml(b.bookName)} (${b.totalHits} ${b.totalHits === 1 ? 'citação' : 'citações'}) ▾</summary>
        <div class="lib-vi-group-body">
          ${refs.map((r) => `<div class="lib-vi-ref">
            <button type="button" class="lib-vi-ref-label"
              data-vi-open="${r.book}:${r.chapter}:${r.verse}"
              title="Abrir ${escapeHtml(r.label)} na Bíblia">${escapeHtml(r.label)}</button>
            <span aria-hidden="true">→</span>
            ${r.locations.map((loc) => `<button type="button" class="lib-vi-loc"
              data-vi-jump="${loc.index}" title="Ir para ${escapeHtml(loc.label)} neste livro">${escapeHtml(loc.label)}${loc.hits > 1 ? ` ×${loc.hits}` : ''}</button>`).join('')}
          </div>`).join('')}
          ${b.refs.length > shown
            ? `<div data-vi-sentinel="${b.bookId}" style="height:24px;text-align:center;font-size:12px;color:var(--text-muted,#5d646d);">…</div>`
            : `<p class="lib-vi-note">Fim da lista — ${b.refs.length} ${Number(b.refs.length)===1?'referência':'referências'} em ${escapeHtml(b.bookName)}.</p>`}
        </div>
      </details>`;
    }).join('');
  }

  function render({ keepScroll = true } = {}) {
    const bodyEl = hostEl.querySelector('.lib-reader-drawer-body');
    const prevScroll = keepScroll && bodyEl ? bodyEl.scrollTop : 0;
    const activeSearch = document.activeElement
      && document.activeElement.id === 'lib-vi-query';
    hostEl.innerHTML = `
      <aside class="lib-reader-drawer lib-reader-drawer--verses" aria-label="Índice de versículos do livro">
        <div class="lib-reader-drawer-head">
          <strong>Versículos do livro</strong>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-vi-close"
            title="Fechar" aria-label="Fechar índice de versículos">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <div class="lib-reader-drawer-body">
          <input type="search" class="lib-vi-search" id="lib-vi-query"
            placeholder="Filtrar livro ou passagem (ex.: Romanos 8)"
            value="${escapeHtml(state.query)}" autocomplete="off"
            aria-label="Filtrar livro ou passagem">
          ${statusHtml()}
          ${groupsHtml()}
        </div>
      </aside>`;
    const nextBody = hostEl.querySelector('.lib-reader-drawer-body');
    if (nextBody && prevScroll > 0) nextBody.scrollTop = prevScroll;
    bind();
    if (activeSearch) {
      const inp = hostEl.querySelector('#lib-vi-query');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }
  }

  function bind() {
    hostEl.querySelector('#lib-vi-close')?.addEventListener('click', () => {
      state.cancelScan = true;
      state.scanSeq += 1;
      if (typeof onClose === 'function') onClose();
    });
    const query = hostEl.querySelector('#lib-vi-query');
    query?.addEventListener('input', () => {
      state.query = query.value || '';
      render();
    });
    hostEl.querySelector('#lib-vi-sort')?.addEventListener('change', (ev) => {
      state.sortBy = ev.target.value === 'hits' ? 'hits' : 'biblical';
      render();
    });
    hostEl.querySelector('#lib-vi-pause')?.addEventListener('click', () => {
      state.cancelScan = true;
    });
    hostEl.querySelector('#lib-vi-resume')?.addEventListener('click', () => {
      startScan(state.record);
    });
    hostEl.querySelector('#lib-vi-retry')?.addEventListener('click', () => {
      startScan(null);
    });
    hostEl.querySelector('#lib-vi-reindex')?.addEventListener('click', async () => {
      state.cancelScan = true;
      state.scanSeq += 1;
      await clearVerseIndex(book).catch(() => null);
      state.record = null;
      state.openBooks.clear();
      state.shownRefs.clear();
      startScan(null);
    });
    hostEl.querySelectorAll('[data-vi-book]').forEach((det) => {
      det.addEventListener('toggle', () => {
        const id = Number(det.getAttribute('data-vi-book')) || 0;
        if (det.open) state.openBooks.add(id);
        else state.openBooks.delete(id);
      });
    });
    hostEl.querySelectorAll('[data-vi-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-vi-jump')) || 0;
        if (isPdf) {
          if (typeof onJumpPdfPage === 'function') onJumpPdfPage(idx);
        } else if (typeof onJumpEpubChapter === 'function') {
          onJumpEpubChapter(idx);
        }
      });
    });
    hostEl.querySelectorAll('[data-vi-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [b, c, v] = String(btn.getAttribute('data-vi-open') || '')
          .split(':').map(Number);
        if (b > 0 && c > 0 && typeof onNavigateBible === 'function') {
          onNavigateBible({ book: b, chapter: c, verse: v || 1 });
        }
      });
    });
    // Rolagem infinita dentro do grupo aberto (sem "Mostrar mais").
    const bodyEl = hostEl.querySelector('.lib-reader-drawer-body');
    hostEl.querySelectorAll('[data-vi-sentinel]').forEach((sentinel) => {
      if (typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        const id = Number(sentinel.getAttribute('data-vi-sentinel')) || 0;
        state.shownRefs.set(id, (state.shownRefs.get(id) || REFS_PAGE) + REFS_PAGE);
        if (hostEl.isConnected) render();
      }, { root: bodyEl, rootMargin: '240px 0px' });
      observer.observe(sentinel);
    });
  }

  async function startScan(resume) {
    const seq = ++state.scanSeq;
    state.cancelScan = false;
    state.status = 'scanning';
    if (!state.record) {
      state.record = {
        complete: false, scannedUnits: 0, totalUnits: total,
        emptyTextUnits: 0,
        index: { byBook: [], totalRefs: 0, totalHits: 0, booksCount: 0 }
      };
    }
    render();
    try {
      const record = await scanBookVerseIndex({
        book,
        isPdf,
        totalUnits: total,
        resume,
        isCancelled: () => state.cancelScan || seq !== state.scanSeq
          || !hostEl.isConnected,
        onProgress: (partial) => {
          if (seq !== state.scanSeq || !hostEl.isConnected) return;
          state.record = partial;
          render();
        }
      });
      if (seq !== state.scanSeq) return;
      state.record = record;
      state.status = record.complete ? 'ready' : 'paused';
      if (hostEl.isConnected) render();
      if (record.complete && typeof onToast === 'function'
          && record.index && record.index.totalHits > 0) {
        onToast(`Índice pronto: ${record.index.totalRefs} ${Number(record.index.totalRefs)===1?'referência':'referências'} neste livro.`);
      }
    } catch (err) {
      if (seq !== state.scanSeq) return;
      state.status = state.record && state.record.scannedUnits > 0
        ? 'paused' : 'error';
      if (hostEl.isConnected) render();
    }
  }

  render({ keepScroll: false });
  (async () => {
    const cached = await getCachedVerseIndex(book).catch(() => null);
    if (!hostEl.isConnected) return;
    if (cached && cached.complete) {
      state.record = cached;
      state.status = 'ready';
      render({ keepScroll: false });
      return;
    }
    if (cached && cached.scannedUnits > 0) {
      state.record = cached;
      state.status = 'paused';
      render({ keepScroll: false });
      return;
    }
    if (total <= 0) {
      state.status = 'error';
      render({ keepScroll: false });
      return;
    }
    startScan(null);
  })();
}
