/**
 * Prateleira da Biblioteca (lote A25d): cartões/grade, capas preguiçosas e rolagem infinita, extraídos de
 * library-modal.js com corpos idênticos. O estado compartilhado entra
 * pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Rolagem infinita
 * sem botão "Mostrar mais", como antes.
 */

import { formatLibraryPubYear, getBookCoverDataUrl, invalidateBookCoverCache, isLibraryReaderAvailable } from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';
import { shelfColorCss } from '../formats/library-shelves-store.js';

export function createLibraryShelfRenderer(host) {
  function disconnectCoverObserver() {
    if (host.coverObserver) {
      try { host.coverObserver.disconnect(); } catch (err) {}
      host.coverObserver = null;
    }
  }

  function disconnectInfiniteObserver() {
    if (host.infiniteObserver) {
      try { host.infiniteObserver.disconnect(); } catch (err) {}
      host.infiniteObserver = null;
    }
  }

  function maybeTriggerInfiniteLoad() {
    if (host.destroyed || host.suspended || host.state.loadingBooks || host.state.activeReaderBook || !host.shelfScrollEl) return;
    if (host.state.books.length >= host.state.totalBooksMatched) return;
    const distBottom = host.shelfScrollEl.scrollHeight - (host.shelfScrollEl.scrollTop + host.shelfScrollEl.clientHeight);
    if (distBottom < 560) {
      host.loadBooks({ append: true, resetScroll: false });
    }
  }

  function refreshSingleCoverInShelfDom(bookId, newCoverPath) {
    const idx = host.state.books.findIndex((b) => b && b.id === bookId);
    if (idx < 0) return;
    const book = host.state.books[idx];
    book.coverPath = String(newCoverPath || '');
    invalidateBookCoverCache(book.path);

    if (!host.shelfScrollEl) return;
    const coverBtn = host.shelfScrollEl.querySelector(`[data-cover-book-idx="${idx}"]`);
    if (!coverBtn) return;

    coverBtn.dataset.coverRequested = '0';
    const existingImg = coverBtn.querySelector('.lib-book-cover-img');
    if (existingImg) {
      const ph = document.createElement('div');
      ph.className = 'lib-book-cover-placeholder';
      ph.innerHTML =
        `<span class="lib-cover-ph-title">${host.escapeHtml(book.title)}</span>` +
        `<span class="lib-cover-ph-fmt">${host.escapeHtml(book.format || '')}</span>`;
      existingImg.replaceWith(ph);
    }
    hydrateCoverTarget(coverBtn);
  }

  function hydrateCoverTarget(el) {
    if (!el || el.dataset.coverRequested === '1') return;
    el.dataset.coverRequested = '1';
    const idx = Number(el.getAttribute('data-cover-book-idx'));
    const book = host.state.books[idx];
    if (!book) return;

    const reqWidth = host.state.viewMode === 'list' ? 280 : 440;
    getBookCoverDataUrl(book, { maxWidth: reqWidth }).then((coverUrl) => {
      if (host.destroyed || !coverUrl || !el.isConnected) return;
      const img = document.createElement('img');
      img.className = 'lib-book-cover-img';
      img.decoding = 'async';
      img.loading = 'eager';
      img.alt = book.title || book.fileName || 'Capa';
      img.src = coverUrl;

      const swap = () => {
        if (host.destroyed || !el.isConnected) return;
        const ph = el.querySelector('.lib-book-cover-placeholder');
        if (ph) ph.replaceWith(img);
        else {
          const oldImg = el.querySelector('.lib-book-cover-img');
          if (oldImg) oldImg.replaceWith(img);
          else el.prepend(img);
        }
      };

      if (typeof img.decode === 'function') img.decode().then(swap, swap);
      else swap();
    });
  }

  function attachLazyCovers(rootScope = host.shelfScrollEl, { resetObserver = true } = {}) {
    if (!rootScope) return;
    if (resetObserver) disconnectCoverObserver();

    const targets = Array.from(rootScope.querySelectorAll('[data-cover-book-idx]'))
      .filter((el) => el.dataset.coverRequested !== '1');
    if (!targets.length) return;

    if (typeof IntersectionObserver !== 'undefined') {
      if (!host.coverObserver) {
        host.coverObserver = new IntersectionObserver((entries) => {
          if (host.destroyed || host.suspended) return;
          for (const entry of entries) {
            if (entry.isIntersecting) {
              hydrateCoverTarget(entry.target);
              host.coverObserver?.unobserve(entry.target);
            }
          }
        }, { root: host.shelfScrollEl, rootMargin: '420px 0px' });
      }
      for (const el of targets) host.coverObserver.observe(el);
    } else {
      for (const el of targets.slice(0, 40)) hydrateCoverTarget(el);
    }
  }

  function attachInfiniteSentinel() {
    disconnectInfiniteObserver();
    if (!host.shelfScrollEl) return;

    const sentinel = host.shelfScrollEl.querySelector('#lib-infinite-sentinel');
    if (!sentinel) return;

    const remaining = Math.max(0, host.state.totalBooksMatched - host.state.books.length);
    if (remaining <= 0) {
      sentinel.style.display = 'none';
      return;
    }

    sentinel.style.display = 'block';
    sentinel.textContent = host.state.loadingBooks ? 'Carregando mais livros...' : '';

    if (typeof IntersectionObserver !== 'undefined') {
      host.infiniteObserver = new IntersectionObserver((entries) => {
        if (host.destroyed || host.suspended) return;
        for (const entry of entries) {
          if (entry.isIntersecting && !host.state.loadingBooks && host.state.books.length < host.state.totalBooksMatched) {
            host.loadBooks({ append: true, resetScroll: false });
          }
        }
      }, { root: host.shelfScrollEl, rootMargin: '480px 0px' });
      host.infiniteObserver.observe(sentinel);
    }
  }


  // F3-7/F3-8: selo discreto dentro de uma estante aberta
  // (Na fila / Lendo · 42% / Concluído). Fora de estante, nada
  // muda — a Capa grande aprovada fica como está.
  function buildShelfBadgeHtml(b) {
    const items = host.state.activeShelfItems;
    if (!items || typeof items.get !== 'function') return '';
    const item = items.get(b.path);
    if (!item) return '';
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.progressPct) || 0)));
    const label = item.status === 'concluido' || pct >= 100
      ? 'Concluído'
      : (item.status === 'lendo' || pct > 0 ? `Lendo · ${pct}%` : 'Na fila');
    const color = shelfColorCss(host.state.activeShelfColor || 'azul');
    return `<span class="lib-shelf-badge" style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:${color};border:1px solid ${color};border-radius:999px;padding:1px 8px;">
      <span aria-hidden="true" style="width:7px;height:7px;border-radius:50%;background:${color};"></span>${label}
    </span>`;
  }

  function buildQuickActionsHtml(b, idx) {
    return `
      <span class="lib-quick-actions">
        <button
          type="button"
          class="lib-quick-btn lib-quick-btn--pin${b.isPinned ? ' is-active' : ''}"
          data-toggle-pin-idx="${idx}"
          title="${b.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}"
          aria-label="${b.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}"
        >${host.renderPinSvg(Boolean(b.isPinned))}</button>
        <button
          type="button"
          class="lib-quick-btn lib-quick-btn--star${b.isFavorite ? ' is-active' : ''}"
          data-toggle-star-idx="${idx}"
          title="${b.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorito'}"
          aria-label="${b.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorito'}"
        >${host.renderStarSvg(Boolean(b.isFavorite))}</button>
      </span>
    `;
  }

  function buildSelectionBarHtml() {
    if (!host.state.selectionMode) return '';
    const count = host.state.selectedBookIds.size;
    return `
      <div class="lib-sel-bar" id="lib-sel-bar">
        <div class="lib-sel-bar-info">
          <span class="lib-sel-bar-title" id="lib-sel-count">${count.toLocaleString('pt-BR')} ${Number(count)===1?'livro':'livros'} selecionado(s)</span>
          <span class="lib-sel-bar-sub">Remove apenas da Biblioteca — os arquivos no tablet são preservados.</span>
        </div>
        <div class="lib-sel-bar-actions">
          <button type="button" class="lib-btn lib-btn--sm" id="lib-sel-all-vis" ${host.state.removingBatch ? 'disabled' : ''}>Selecionar visíveis</button>
          <button type="button" class="lib-btn lib-btn--sm" id="lib-sel-clear" ${count === 0 || host.state.removingBatch ? 'disabled' : ''}>Desmarcar</button>
          <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-sel-remove" ${count === 0 || host.state.removingBatch ? 'disabled' : ''}>
            ${host.state.removingBatch ? 'Removendo...' : `Remover da Biblioteca (${count.toLocaleString('pt-BR')})`}
          </button>
          <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-sel-done" ${host.state.removingBatch ? 'disabled' : ''}>Concluir</button>
        </div>
      </div>
    `;
  }

  function syncSelectionBarDom() {
    if (!host.shelfScrollEl || !host.state.selectionMode) return;
    const count = host.state.selectedBookIds.size;
    const cntEl = host.shelfScrollEl.querySelector('#lib-sel-count');
    const clearBtn = host.shelfScrollEl.querySelector('#lib-sel-clear');
    const remBtn = host.shelfScrollEl.querySelector('#lib-sel-remove');
    if (cntEl) cntEl.textContent = `${count.toLocaleString('pt-BR')} ${Number(count)===1?'livro':'livros'} selecionado(s)`;
    if (clearBtn) clearBtn.disabled = count === 0 || host.state.removingBatch;
    if (remBtn) {
      remBtn.disabled = count === 0 || host.state.removingBatch;
      remBtn.textContent = host.state.removingBatch
        ? 'Removendo...'
        : `Remover da Biblioteca (${count.toLocaleString('pt-BR')})`;
    }
  }

  function buildGridTileHtml(b, idx) {
    const selMode = host.state.selectionMode;
    const isSel = selMode && host.state.selectedBookIds.has(Number(b.id));
    return `
      <article class="lib-cover-tile${selMode ? ' is-selectable' : ''}${isSel ? ' is-selected' : ''}" data-book-card-id="${b.id}" data-book-card-idx="${idx}">
        ${selMode ? `<span class="lib-sel-check" aria-hidden="true">${isSel ? '&#10003;' : ''}</span>` : ''}
        <button type="button" class="lib-cover-tile-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="${selMode ? 'Selecionar' : 'Abrir'} ${host.escapeHtml(b.title)}">
          <div class="lib-book-cover-placeholder">
            <span class="lib-cover-ph-title">${host.escapeHtml(b.title)}</span>
            <span class="lib-cover-ph-fmt">${host.escapeHtml(b.format || '')}</span>
          </div>
          ${host.correctedBadgeHtml(b)}
        </button>
        <div class="lib-cover-tile-meta">
          <span class="lib-cover-tile-title" data-open-book-idx="${idx}">${host.escapeHtml(b.title)}</span>
          ${buildShelfBadgeHtml(b)}
          ${Number(b.progressPct) > 0 ? `<div class="lib-shelf-progress-bar"><div class="lib-shelf-progress-fill" style="width:${Math.min(100, Math.round(Number(b.progressPct)))}%;"></div></div><span class="lib-shelf-progress-pct">${Math.min(100, Math.round(Number(b.progressPct)))}% lido</span>` : ''}
          <div class="lib-cover-tile-bar">
            ${buildQuickActionsHtml(b, idx)}
            <button type="button" class="lib-shelf-more" data-edit-book-idx="${idx}" title="Opções do livro" aria-label="Opções do livro" style="width:44px;height:44px;margin:0;">
              ${renderUiIcon('more', { size: 14 })}
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function buildShelfCardHtml(b, idx) {
    const selMode = host.state.selectionMode;
    const isSel = selMode && host.state.selectedBookIds.has(Number(b.id));
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.progressPct) || 0)));
    const personalText = b.categoryPath || '';
    const yearTxt = formatLibraryPubYear(b.pubYear);
    const subMetaParts = [];
    if (b.bookGenre) subMetaParts.push(b.bookGenre);
    if (b.publisher) subMetaParts.push(b.publisher);
    if (yearTxt) subMetaParts.push(yearTxt);
    const subMetaLine = subMetaParts.join(' • ');

    return `
      <article class="lib-shelf-card${selMode ? ' is-selectable' : ''}${isSel ? ' is-selected' : ''}" data-book-card-id="${b.id}" data-book-card-idx="${idx}">
        ${selMode ? `<span class="lib-sel-check" aria-hidden="true">${isSel ? '&#10003;' : ''}</span>` : ''}
        <button type="button" class="lib-shelf-cover-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="${selMode ? 'Selecionar' : 'Abrir'} ${host.escapeHtml(b.title)}">
          <div class="lib-book-cover-placeholder">
            <span class="lib-cover-ph-title">${host.escapeHtml(b.title)}</span>
            <span class="lib-cover-ph-fmt">${host.escapeHtml(b.format || '')}</span>
          </div>
          ${host.correctedBadgeHtml(b)}
        </button>

        <div class="lib-shelf-info" data-open-book-idx="${idx}">
          <div class="lib-shelf-top">
            <div class="lib-shelf-head">
              <div class="lib-shelf-title">${host.escapeHtml(b.title)}</div>
              <button type="button" class="lib-shelf-more" data-edit-book-idx="${idx}" title="Opções do livro" aria-label="Opções do livro">
                ${renderUiIcon('more', { size: 16 })}
              </button>
            </div>
            ${b.author ? `<div class="lib-shelf-author">${host.escapeHtml(b.author)}</div>` : ''}
            ${subMetaLine ? `<div class="lib-shelf-submeta">${host.escapeHtml(subMetaLine)}</div>` : ''}
            ${personalText ? `
              <div class="lib-shelf-genre" title="Classificação Pessoal">
                <span class="lib-genre-ic">${host.ICON_TAG_SVG}</span>
                <span>${host.escapeHtml(personalText)}</span>
              </div>
            ` : ''}
          </div>

          <div class="lib-shelf-footer-row">
            ${buildShelfBadgeHtml(b)}
            ${buildQuickActionsHtml(b, idx)}
            ${pct > 0 ? `<div class="lib-shelf-progress-bar">
              <div class="lib-shelf-progress-fill" style="width:${pct}%;"></div>
            </div>
            <span class="lib-shelf-progress-pct">${pct}% lido</span>` : ''}
          </div>
        </div>
      </article>
    `;
  }

  function appendBooksToShelfDom(startIdx) {
    if (!host.shelfScrollEl) return false;
    const listContainer = host.shelfScrollEl.querySelector('#lib-books-container');
    if (!listContainer) return false;

    const slice = host.state.books.slice(startIdx);
    if (!slice.length) {
      attachInfiniteSentinel();
      return true;
    }

    const tpl = document.createElement('template');
    tpl.innerHTML = slice.map((b, relIdx) => {
      const absIdx = startIdx + relIdx;
      return host.state.viewMode === 'grid'
        ? buildGridTileHtml(b, absIdx)
        : buildShelfCardHtml(b, absIdx);
    }).join('');

    listContainer.appendChild(tpl.content);
    attachLazyCovers(listContainer, { resetObserver: false });
    attachInfiniteSentinel();
    host.syncTopChrome();
    return true;
  }

  function renderShelfContent({ preserveScrollTop = null } = {}) {
    if (!host.shelfScrollEl) return;
    host.syncTopChrome();

    if (!isLibraryReaderAvailable()) {
      disconnectInfiniteObserver();
      host.shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Leitor nativo disponível no aplicativo Android</h3>
          <p>A Biblioteca utiliza o motor nativo Android em modo somente leitura quando executada no APK instalado.</p>
        </div>
      `;
      return;
    }

    const s = host.state.summary;
    if (!host.state.books.length && s !== null && (s.totalBooks || 0) === 0 && !host.state.loadingBooks) {
      disconnectInfiniteObserver();
      host.shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Sua Biblioteca está pronta</h3>
          <p>Coloque seus arquivos PDF ou EPUB na pasta padrão (EstudoBiblico/Modulos/Biblioteca), adicione outras pastas em Configurações → Fontes.</p>
          <div class="lib-toolbar-row" style="justify-content:center;margin-top:4px;">
            <button type="button" class="lib-btn lib-btn--primary" id="lib-empty-scan">Pastas da Biblioteca</button>
          </div>
        </div>
      `;
      host.shelfScrollEl.querySelector('#lib-empty-scan')?.addEventListener('click', host.openFoldersAndAddModal);
      return;
    }

    let booksHtml = '';
    if (!host.state.books.length) {
      if (host.state.loadingBooks) {
        booksHtml = '<div class="lib-empty-card"><p>Carregando livros...</p></div>';
      } else if (host.state.loadError) {
        booksHtml = `
          <div class="lib-empty-card">
            <h3>Não foi possível carregar a Biblioteca</h3>
            <p>${host.escapeHtml(host.state.loadError)}</p>
            <div class="lib-toolbar-row" style="justify-content:center;margin-top:4px;">
              <button type="button" class="lib-btn lib-btn--primary" id="lib-load-retry">Tentar de novo</button>
            </div>
          </div>
        `;
      } else if (host.state.tab === 'favorites') {
        booksHtml = `
          <div class="lib-empty-card">
            <h3>Nenhum favorito marcado ainda</h3>
            <p>Toque no ícone de estrela (★) em qualquer obra da estante ou dentro do leitor para guardá-la nos seus Favoritos.</p>
          </div>
        `;
      } else {
        booksHtml = '<div class="lib-empty-card"><p>Nenhum livro encontrado com os filtros atuais.</p></div>';
      }
    } else if (host.state.viewMode === 'grid') {
      booksHtml = `<div class="lib-grid" id="lib-books-container">${host.state.books.map((b, idx) => buildGridTileHtml(b, idx)).join('')}</div>`;
    } else if (host.state.viewMode === 'list') {
      booksHtml = `<div class="lib-list" id="lib-books-container">${host.state.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}</div>`;
    } else {
      booksHtml = `<div class="lib-shelf-grid" id="lib-books-container">${host.state.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}</div>`;
    }

    const sentinelHtml =
      '<div id="lib-infinite-sentinel" style="height:36px;display:none;text-align:center;font-size:12.5px;color:var(--text-muted);line-height:36px;"></div>';

    host.shelfScrollEl.innerHTML = `${buildSelectionBarHtml()}${booksHtml}${sentinelHtml}`;

    if (host.suspended) {
      if (typeof preserveScrollTop === 'number' && preserveScrollTop > 0) host.savedShelfScrollTop = preserveScrollTop;
      else if (host.state.pendingRestoreScroll > 0) host.savedShelfScrollTop = host.state.pendingRestoreScroll;
    } else if (typeof preserveScrollTop === 'number' && preserveScrollTop > 0) {
      host.savedShelfScrollTop = preserveScrollTop;
      host.shelfScrollEl.scrollTop = preserveScrollTop;
      window.requestAnimationFrame(() => {
        if (!host.destroyed && !host.suspended && host.shelfScrollEl && host.shelfScrollEl.isConnected) host.shelfScrollEl.scrollTop = preserveScrollTop;
      });
    } else if (preserveScrollTop === 0) {
      host.savedShelfScrollTop = 0;
      host.shelfScrollEl.scrollTop = 0;
    } else if (host.state.pendingRestoreScroll > 0) {
      const targetTop = host.state.pendingRestoreScroll;
      host.state.pendingRestoreScroll = 0;
      host.savedShelfScrollTop = targetTop;
      host.shelfScrollEl.scrollTop = targetTop;
      window.requestAnimationFrame(() => {
        if (!host.destroyed && !host.suspended && host.shelfScrollEl && host.shelfScrollEl.isConnected) host.shelfScrollEl.scrollTop = targetTop;
      });
    }

    attachLazyCovers(host.shelfScrollEl, { resetObserver: true });
    attachInfiniteSentinel();
  }

  return { disconnectCoverObserver, disconnectInfiniteObserver, maybeTriggerInfiniteLoad, refreshSingleCoverInShelfDom, hydrateCoverTarget, attachLazyCovers, attachInfiniteSentinel, buildQuickActionsHtml, buildSelectionBarHtml, syncSelectionBarDom, buildGridTileHtml, buildShelfCardHtml, appendBooksToShelfDom, renderShelfContent };
}
