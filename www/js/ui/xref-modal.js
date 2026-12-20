import { formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  ensureXrefManifestLoaded,
  isXrefDatasetLoaded,
  getXrefDatasetInfo,
  getXrefsForVerse,
  getXrefDistribution,
  resolveXrefPassageText,
  resolveXrefBatchTexts
} from '../formats/xref-service.js';

const INITIAL_RENDER_COUNT = 15;

let activeOverlay = null;
let activeCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureXrefStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('xref-modal-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'xref-modal-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/xref-modal.css';
  document.head.appendChild(link);
}

export function closeXrefModal() {
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeCleanup = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

function buildPassagesHtml(resolved) {
  if (!resolved) {
    return '<div class="xr-card-loading">Carregando texto bíblico…</div>';
  }
  if (!Array.isArray(resolved.verses) || !resolved.verses.length) {
    return '<div class="xr-card-empty-text">Texto indisponível nas Bíblias instaladas para este livro.</div>';
  }

  const lines = resolved.verses.map((v) => (
    `<p class="xr-v-line"><span class="xr-v-num">${v.verse}</span>${escapeHtml(v.text)}</p>`
  )).join('');

  const truncNote = resolved.truncatedCount > 0
    ? `<div class="xr-card-truncated">(+${resolved.truncatedCount} ${resolved.truncatedCount === 1 ? 'versículo' : 'versículos'} no trecho — toque em "Abrir na Bíblia" para ler completo)</div>`
    : '';

  return `${lines}${truncNote}`;
}

// Referências é aplicação da Exegese (Fabio, 18/12/2026): tocar na
// etiqueta Referências do versículo abre direto aqui, sem a tela
// intermediária "Abrir painel completo" e sem popup. O mesmo painel
// (ranking por relevância, filtros AT/NT/livro = conexões, textos e
// exploração encadeada) monta embutido na Exegese via mountXrefPanel;
// openXrefModal fica só para superfícies legadas que ainda chamam o
// painel solto (réplica desmontada da Exegese).
export function mountXrefPanel({ containerEl, ...rest } = {}) {
  if (!containerEl) return null;
  return createXrefPanel({ ...rest, hostEl: containerEl });
}

export async function openXrefModal(opts = {}) {
  ensureXrefStyles();
  closeXrefModal();
  const ctrl = createXrefPanel(opts);
  await ctrl.ready;
  return ctrl;
}

function createXrefPanel({
  hostEl = null,
  book = 1,
  chapter = 1,
  verse = 1,
  xrefsList = null,
  originText = '',
  originBibleLabel = '',
  onNavigateBible = () => {},
  onNavigateVerse = null
} = {}) {
  ensureXrefStyles();
  const isEmbedded = Boolean(hostEl);
  let destroyed = false;

  const state = {
    book: Number(book) || 1,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    originText: String(originText || '').trim(),
    originBibleLabel: String(originBibleLabel || '').trim(),
    allXrefs: Array.isArray(xrefsList) ? xrefsList.slice() : [],
    resolvedTexts: new Map(), // key -> resolvedPassage
    filterTestament: 'ALL', // 'ALL' | 'AT' | 'NT'
    filterBook: 0,
    sortBy: 'relevance', // 'relevance' | 'canonical'
    visibleLimit: INITIAL_RENDER_COUNT,
    history: [], // pilha para navegação encadeada entre referências
    loadSeq: 0
  };

  const overlay = document.createElement('div');
  overlay.className = isEmbedded ? 'xr-embedded-host' : 'xr-overlay';
  if (!isEmbedded) {
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
  }
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <div class="xr-modal${isEmbedded ? ' xr-modal--embedded' : ''}">
      <header class="xr-header">
        ${isEmbedded ? '' : `
        <button type="button" class="xr-icon-btn" id="xr-btn-close" aria-label="Fechar" title="Fechar">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </button>`}
        <div class="xr-title-wrap">
          ${isEmbedded ? '' : '<span class="xr-title" id="xr-header-title">Referências Cruzadas</span>'}
          <span class="xr-subtitle" id="xr-header-sub">Carregando…</span>
        </div>
        <div class="xr-sort-switch" role="tablist" aria-label="Ordenação">
          <button type="button" class="xr-sort-btn is-active" data-xr-sort="relevance">Relevância</button>
          <button type="button" class="xr-sort-btn" data-xr-sort="canonical">Ordem</button>
        </div>
      </header>

      <div class="xr-top-fixed" id="xr-top-fixed"></div>

      <div class="xr-list-scroll" id="xr-list-scroll">
        <div class="xr-empty-card"><p>Carregando referências cruzadas…</p></div>
      </div>

      <button type="button" class="xr-back-fab" id="xr-back-fab" title="Voltar" aria-label="Voltar">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
        </svg>
      </button>
    </div>
  `;

  if (isEmbedded) {
    hostEl.innerHTML = '';
    hostEl.appendChild(overlay);
  } else {
    document.body.appendChild(overlay);
    activeOverlay = overlay;
  }

  const titleEl = overlay.querySelector('#xr-header-title');
  const subEl = overlay.querySelector('#xr-header-sub');
  const topFixedEl = overlay.querySelector('#xr-top-fixed');
  const listScrollEl = overlay.querySelector('#xr-list-scroll');
  const backFabEl = overlay.querySelector('#xr-back-fab');

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      closeXrefModal();
    }
  };
  if (!isEmbedded) {
    window.addEventListener('keydown', onKeyDown);
    activeCleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    state.loadSeq += 1;
    if (!isEmbedded) {
      window.removeEventListener('keydown', onKeyDown);
      if (activeOverlay === overlay) activeOverlay = null;
      activeCleanup = null;
    }
    overlay.remove();
  }

  overlay.querySelector('#xr-btn-close')?.addEventListener('click', () => {
    closeXrefModal();
  });

  backFabEl?.addEventListener('click', () => {
    if (state.history.length > 0) {
      const prev = state.history.pop();
      loadVerseContext(prev.book, prev.chapter, prev.verse, { pushHistory: false, notifyVerse: true });
    } else if (!isEmbedded) {
      closeXrefModal();
    }
  });

  overlay.querySelectorAll('[data-xr-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSort = btn.getAttribute('data-xr-sort') === 'canonical' ? 'canonical' : 'relevance';
      if (state.sortBy === nextSort) return;
      state.sortBy = nextSort;
      syncSortButtons();
      renderListAndResolveTexts();
    });
  });

  function syncSortButtons() {
    overlay.querySelectorAll('[data-xr-sort]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-xr-sort') === state.sortBy);
    });
    if (backFabEl) {
      backFabEl.title = state.history.length > 0 ? 'Versículo anterior' : 'Fechar';
      // Embutido na Exegese não há o que fechar: o voltar só aparece
      // quando há exploração encadeada para desfazer.
      backFabEl.style.display = (isEmbedded && state.history.length === 0) ? 'none' : '';
    }
  }

  function getFilteredSortedList() {
    let list = state.allXrefs.slice();

    if (state.filterTestament === 'AT' || state.filterTestament === 'NT') {
      list = list.filter((item) => item.testament === state.filterTestament);
    }
    if (state.filterBook > 0) {
      list = list.filter((item) => Number(item.book) === Number(state.filterBook));
    }

    if (state.sortBy === 'canonical') {
      list.sort((a, b) => (
        (a.book - b.book) ||
        (a.startChapter - b.startChapter) ||
        (a.startVerse - b.startVerse)
      ));
    } else {
      list.sort((a, b) => (
        (b.votes - a.votes) ||
        (a.book - b.book) ||
        (a.startChapter - b.startChapter) ||
        (a.startVerse - b.startVerse)
      ));
    }

    return list;
  }

  function updateHeader(filteredCount) {
    const refLabel = formatReference(state.book, state.chapter, state.verse);
    if (titleEl) {
      titleEl.textContent = `Referências — ${refLabel}`;
    }
    if (subEl) {
      const total = state.allXrefs.length;
      if (!total) {
        subEl.textContent = 'Sem referências cruzadas registradas';
      } else if (filteredCount !== total) {
        subEl.textContent = `${filteredCount} de ${total} referências`;
      } else {
        subEl.textContent = `${total} referência${total === 1 ? '' : 's'} cruzada${total === 1 ? '' : 's'}`;
      }
    }
  }

  function renderTopFixed() {
    if (!topFixedEl) return;

    const refLabel = formatReference(state.book, state.chapter, state.verse);
    const dist = getXrefDistribution(state.allXrefs);

    const bookChipsHtml = dist.books.length > 1
      ? `<span class="xr-filter-sep"></span>` +
        dist.books.map((b) => `
          <button
            type="button"
            class="xr-filter-chip${state.filterBook === b.book ? ' is-active' : ''}"
            data-xr-filter-book="${b.book}"
            title="${escapeHtml(b.name)}"
          >${escapeHtml(b.abbr)} (${b.count})</button>
        `).join('')
      : '';

    const originTextHtml = state.originText
      ? `<p class="xr-origin-text">${escapeHtml(state.originText)}</p>`
      : '<p class="xr-origin-text" style="opacity:0.65;font-style:italic;">Carregando versículo de origem…</p>';

    topFixedEl.innerHTML = `
      <div class="xr-origin-card">
        <div class="xr-origin-head">
          <span class="xr-origin-ref">${escapeHtml(refLabel)}</span>
          ${state.originBibleLabel ? `<span class="xr-origin-bible">${escapeHtml(state.originBibleLabel)}</span>` : ''}
        </div>
        ${originTextHtml}
      </div>

      ${dist.total > 0 ? `
        <div class="xr-filter-bar" id="xr-filter-bar">
          <button type="button" class="xr-filter-chip${state.filterTestament === 'ALL' && state.filterBook === 0 ? ' is-active' : ''}" data-xr-filter-test="ALL">
            Todas (${dist.total})
          </button>
          ${dist.otCount > 0 ? `
            <button type="button" class="xr-filter-chip${state.filterTestament === 'AT' && state.filterBook === 0 ? ' is-active' : ''}" data-xr-filter-test="AT">
              AT (${dist.otCount})
            </button>
          ` : ''}
          ${dist.ntCount > 0 ? `
            <button type="button" class="xr-filter-chip${state.filterTestament === 'NT' && state.filterBook === 0 ? ' is-active' : ''}" data-xr-filter-test="NT">
              NT (${dist.ntCount})
            </button>
          ` : ''}
          ${bookChipsHtml}
        </div>
      ` : ''}
    `;

    topFixedEl.querySelector('#xr-filter-bar')?.addEventListener('click', (ev) => {
      const testBtn = ev.target.closest('[data-xr-filter-test]');
      if (testBtn) {
        state.filterTestament = testBtn.getAttribute('data-xr-filter-test') || 'ALL';
        state.filterBook = 0;
        state.visibleLimit = INITIAL_RENDER_COUNT;
        renderTopFixed();
        renderListAndResolveTexts({ resetScroll: true });
        return;
      }

      const bookBtn = ev.target.closest('[data-xr-filter-book]');
      if (bookBtn) {
        const bId = Number(bookBtn.getAttribute('data-xr-filter-book')) || 0;
        state.filterBook = state.filterBook === bId ? 0 : bId;
        state.filterTestament = 'ALL';
        state.visibleLimit = INITIAL_RENDER_COUNT;
        renderTopFixed();
        renderListAndResolveTexts({ resetScroll: true });
      }
    });
  }

  function renderCardsHtml(shownList, remainingCount) {
    const info = getXrefDatasetInfo();
    const cardsHtml = shownList.map((item) => {
      const resolved = state.resolvedTexts.get(item.key) || null;
      const votesLabel = item.votes > 0 ? `★ ${item.votes}` : '';
      const bibleBadge = (resolved && resolved.switched && resolved.bibleLabel)
        ? `<span class="xr-badge">${escapeHtml(resolved.bibleLabel)}</span>`
        : '';

      return `
        <article class="xr-card" data-xr-card-key="${escapeHtml(item.key)}">
          <div class="xr-card-head">
            <button
              type="button"
              class="xr-card-ref-btn"
              data-xr-open-bible="1"
              data-xr-book="${item.book}"
              data-xr-chap="${item.startChapter}"
              data-xr-verse="${item.startVerse}"
              data-xr-bible-path="${escapeHtml((resolved && resolved.biblePath) || '')}"
              title="Abrir ${escapeHtml(item.fullLabel)} na Bíblia"
            >
              <span>${escapeHtml(item.fullLabel)}</span>
            </button>
            <div class="xr-card-meta">
              <span class="xr-badge">${escapeHtml(item.testament)}</span>
              ${votesLabel ? `<span class="xr-badge xr-badge--votes" title="Pontuação de relevância">${escapeHtml(votesLabel)}</span>` : ''}
              ${bibleBadge}
            </div>
          </div>

          <div class="xr-card-text" data-xr-text-slot="${escapeHtml(item.key)}">
            ${buildPassagesHtml(resolved)}
          </div>

          <div class="xr-card-actions">
            <button
              type="button"
              class="xr-action-btn"
              data-xr-explore="1"
              data-xr-book="${item.book}"
              data-xr-chap="${item.startChapter}"
              data-xr-verse="${item.startVerse}"
              title="Ver referências cruzadas de ${escapeHtml(item.label)}"
            >Ver referências deste</button>
            <button
              type="button"
              class="xr-action-btn xr-action-btn--primary"
              data-xr-open-bible="1"
              data-xr-book="${item.book}"
              data-xr-chap="${item.startChapter}"
              data-xr-verse="${item.startVerse}"
              data-xr-bible-path="${escapeHtml((resolved && resolved.biblePath) || '')}"
            >Abrir na Bíblia</button>
          </div>
        </article>
      `;
    }).join('');

    const loadMoreHtml = remainingCount > 0
      ? buildAutoLoadSentinelHtml({
          id: 'xr-btn-show-all',
          text: `Carregando mais referências (${remainingCount} restantes)…`
        })
      : '';

    return `
      <div class="xr-list-inner">
        ${cardsHtml}
        ${loadMoreHtml}
        <div class="xr-source-foot">
          Fonte: ${escapeHtml(info.attribution || 'OpenBible.info Cross References (CC BY 4.0)')}
        </div>
      </div>
    `;
  }

  async function renderListAndResolveTexts({ resetScroll = false } = {}) {
    if (!listScrollEl) return;

    if (!isXrefDatasetLoaded()) {
      updateHeader(0);
      listScrollEl.innerHTML = `
        <div class="xr-empty-card">
          <h3>Módulo de Referências Cruzadas não instalado</h3>
          <p>Falta o módulo de Referências Cruzadas no tablet. Baixe o arquivo ReferenciasCruzadas.ebapp na conversa, mova o arquivo para EstudoBiblico/Download e abra o aplicativo: ele procura só nessa pasta, organiza para EstudoBiblico/Modulos/Aplicacoes/ e registra sozinho. Depois volte a esta tela.</p>
        </div>
      `;
      return;
    }

    const filtered = getFilteredSortedList();
    updateHeader(filtered.length);

    if (!filtered.length) {
      listScrollEl.innerHTML = `
        <div class="xr-empty-card">
          <h3>Nenhuma referência neste filtro</h3>
          <p>Toque em <strong>Todas</strong> acima ou escolha outro versículo.</p>
        </div>
      `;
      return;
    }

    const prevScroll = resetScroll ? 0 : listScrollEl.scrollTop;
    const maxShown = Math.min(filtered.length, Math.max(INITIAL_RENDER_COUNT, Number(state.visibleLimit) || INITIAL_RENDER_COUNT));
    const shown = filtered.slice(0, maxShown);
    const remaining = Math.max(0, filtered.length - shown.length);

    listScrollEl.innerHTML = renderCardsHtml(shown, remaining);
    listScrollEl.scrollTop = resetScroll ? 0 : prevScroll;

    if (remaining > 0) {
      bindAutoLoadSentinel(listScrollEl, '#xr-btn-show-all', () => {
        state.visibleLimit += INITIAL_RENDER_COUNT;
        renderListAndResolveTexts({ resetScroll: false });
      }, { root: listScrollEl });
    }

    const missing = shown.filter((item) => !state.resolvedTexts.has(item.key));
    if (!missing.length) return;

    const seq = state.loadSeq;
    try {
      const batch = await resolveXrefBatchTexts(missing, { maxVerses: 5 });
      if (seq !== state.loadSeq || destroyed) return;

      for (const [key, val] of batch.entries()) {
        state.resolvedTexts.set(key, val);
        const slot = listScrollEl.querySelector(`[data-xr-text-slot="${CSS.escape(key)}"]`);
        if (slot) {
          slot.innerHTML = buildPassagesHtml(val);
        }
        if (val && val.biblePath) {
          const card = listScrollEl.querySelector(`[data-xr-card-key="${CSS.escape(key)}"]`);
          card?.querySelectorAll('[data-xr-open-bible]').forEach((btn) => {
            btn.setAttribute('data-xr-bible-path', val.biblePath);
          });
        }
      }
    } catch (err) {
      appLogger.warn('XREF_MODAL', 'Erro ao resolver textos das referências cruzadas', err);
    }
  }

  listScrollEl?.addEventListener('click', (ev) => {

    const exploreBtn = ev.target.closest('[data-xr-explore]');
    if (exploreBtn) {
      const b = Number(exploreBtn.getAttribute('data-xr-book')) || 0;
      const c = Number(exploreBtn.getAttribute('data-xr-chap')) || 1;
      const v = Number(exploreBtn.getAttribute('data-xr-verse')) || 1;
      if (b > 0) {
        loadVerseContext(b, c, v, { pushHistory: true, notifyVerse: true });
      }
      return;
    }

    const openBtn = ev.target.closest('[data-xr-open-bible]');
    if (openBtn) {
      const b = Number(openBtn.getAttribute('data-xr-book')) || 0;
      const c = Number(openBtn.getAttribute('data-xr-chap')) || 1;
      const v = Number(openBtn.getAttribute('data-xr-verse')) || 1;
      const preferredModulePath = openBtn.getAttribute('data-xr-bible-path') || '';
      if (b > 0) {
        onNavigateBible({ book: b, chapter: c, verse: v, preferredModulePath });
      }
    }
  });

  async function loadVerseContext(
    targetBook,
    targetChapter,
    targetVerse,
    { pushHistory = false, preloadedList = null, preloadedOriginText = '', preloadedBibleLabel = '', notifyVerse = false } = {}
  ) {
    if (destroyed) return;
    // Exploração encadeada dentro da Exegese move o versículo
    // compartilhado: trocar de aplicação depois mantém a passagem.
    if (notifyVerse && typeof onNavigateVerse === 'function') {
      onNavigateVerse({
        book: Number(targetBook) || 1,
        chapter: Number(targetChapter) || 1,
        verse: Number(targetVerse) || 1
      });
    }
    if (pushHistory && state.book > 0) {
      state.history.push({
        book: state.book,
        chapter: state.chapter,
        verse: state.verse
      });
      if (state.history.length > 25) state.history.shift();
    }

    const seq = ++state.loadSeq;
    state.book = Number(targetBook) || 1;
    state.chapter = Number(targetChapter) || 1;
    state.verse = Number(targetVerse) || 1;
    state.filterTestament = 'ALL';
    state.filterBook = 0;
    state.visibleLimit = INITIAL_RENDER_COUNT;
    state.originText = String(preloadedOriginText || '').trim();
    state.originBibleLabel = String(preloadedBibleLabel || '').trim();
    state.allXrefs = Array.isArray(preloadedList) ? preloadedList.slice() : [];
    state.resolvedTexts = new Map();

    syncSortButtons();
    renderTopFixed();

    try {
      await ensureXrefManifestLoaded();
      if (seq !== state.loadSeq || destroyed) return;

      const tasks = [];
      if (!Array.isArray(preloadedList)) {
        tasks.push(
          getXrefsForVerse(state.book, state.chapter, state.verse).then((list) => {
            if (seq === state.loadSeq) state.allXrefs = list || [];
          })
        );
      }

      if (!state.originText) {
        tasks.push(
          resolveXrefPassageText(
            {
              book: state.book,
              startChapter: state.chapter,
              startVerse: state.verse,
              endChapter: state.chapter,
              endVerse: state.verse
            },
            { maxVerses: 1 }
          ).then((res) => {
            if (seq !== state.loadSeq) return;
            if (res && Array.isArray(res.verses) && res.verses.length) {
              state.originText = res.verses[0].text || '';
              if (res.bibleLabel) state.originBibleLabel = res.bibleLabel;
            }
          })
        );
      }

      if (tasks.length) {
        await Promise.all(tasks);
      }
      if (seq !== state.loadSeq || destroyed) return;

      renderTopFixed();
      await renderListAndResolveTexts({ resetScroll: true });
    } catch (err) {
      appLogger.error('XREF_MODAL', `Erro ao carregar referências de ${state.book}:${state.chapter}:${state.verse}`, err);
    }
  }

  const ready = loadVerseContext(state.book, state.chapter, state.verse, {
    pushHistory: false,
    preloadedList: Array.isArray(xrefsList) ? xrefsList : null,
    preloadedOriginText: state.originText,
    preloadedBibleLabel: state.originBibleLabel
  });

  return {
    ready,
    destroy,
    navigateTo(targetBook, targetChapter, targetVerse, opts = {}) {
      state.history = [];
      return loadVerseContext(targetBook, targetChapter, targetVerse, {
        pushHistory: false,
        preloadedList: Array.isArray(opts.xrefsList) ? opts.xrefsList : null,
        preloadedOriginText: opts.originText || '',
        preloadedBibleLabel: opts.originBibleLabel || ''
      });
    },
    refresh() {
      if (destroyed) return;
      renderTopFixed();
      renderListAndResolveTexts({ resetScroll: false });
    },
    getTopbarInfo() {
      return { refLabel: formatReference(state.book, state.chapter, state.verse) };
    }
  };
}
