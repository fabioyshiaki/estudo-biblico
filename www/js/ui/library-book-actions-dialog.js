/**
 * Diálogo de ações do livro da Biblioteca (lote A25d): menu rápido e ações com avisos de perda, extraídos de
 * library-modal.js com corpos idênticos. O estado compartilhado entra
 * pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Erro: tratado nas
 * próprias funções, em pt-BR, como antes. Arquivos do usuário
 * continuam somente leitura, salvo ações explícitas já existentes.
 */

import { EVENTS, eventBus } from '../core/events.js';
import { invalidateBookCoverCache, updateLibraryBookMeta } from '../formats/library-service.js';
import { openSingleBookCoverPickerModal } from './library-cover-manager.js';
import {
  listShelves, createShelf, addBookToShelf, removeBookFromShelf, shelfColorCss
} from '../formats/library-shelves-store.js';
import { renderUiIcon } from './ui-icons.js';

export function createLibraryBookActionsDialog(host) {
  function getLibraryReaderPlugin() {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || !cap.Plugins || !cap.Plugins.LibraryReader) return null;
    return cap.Plugins.LibraryReader;
  }

  async function callBookAction(method, payload) {
    const plugin = getLibraryReaderPlugin();
    if (!plugin || typeof plugin[method] !== 'function') {
      throw new Error(
        'Esta ação precisa do aplicativo Android atualizado (método nativo indisponível nesta versão). ' +
        'Nada foi apagado.'
      );
    }
    return plugin[method](payload);
  }

  function bookActionLossWarningsHtml(infoBook, subjectLabel) {
    const warnings = [];
    const bookmarks = Number(infoBook && infoBook.bookmarkCount) || 0;
    const toc = Number(infoBook && infoBook.tocCount) || 0;
    const progress = Math.round(Number(infoBook && infoBook.progressPct) || 0);
    if (bookmarks > 0) {
      warnings.push(
        `${bookmarks.toLocaleString('pt-BR')} marcação(ões) feita(s) ${subjectLabel} ` +
        'será(ão) removida(s) junto.'
      );
    }
    if (toc > 0) {
      warnings.push(`O sumário registrado ${subjectLabel} também será removido.`);
    }
    if (progress > 0) {
      warnings.push(`O progresso de leitura ${subjectLabel} (${progress}%) será perdido.`);
    }
    return warnings;
  }

  function renderBookActionDialogShell(title, bodyHtml, actionsHtml) {
    if (!host.dialogHostEl) return;
    host.dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-ba-backdrop">
        <div class="lib-dialog-sheet lib-book-action-sheet" role="alertdialog" aria-modal="true" aria-label="${host.escapeHtml(title)}">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">${host.escapeHtml(title)}</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ba-close" title="Fechar" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-dialog-body">
            ${bodyHtml}
            <div class="lib-book-action-error hidden" id="lib-ba-error" role="alert"></div>
          </div>
          <div class="lib-book-action-actions">
            ${actionsHtml}
          </div>
        </div>
      </div>
    `;
    host.dialogHostEl.querySelector('#lib-ba-backdrop')?.addEventListener('click', (ev) => {
      if (ev.target && ev.target.id === 'lib-ba-backdrop') host.closeDialog();
    });
    host.dialogHostEl.querySelector('#lib-ba-close')?.addEventListener('click', host.closeDialog);
    host.dialogHostEl.querySelector('#lib-ba-cancel')?.addEventListener('click', host.closeDialog);
  }

  async function openBookActionDialog(book, action) {
    if (!book || !book.id || !host.dialogHostEl) return;
    host.closeMenus();
    const dialogSeq = ++host.bookActionDialogSeq;
    const dialogStillOpen = () =>
      dialogSeq === host.bookActionDialogSeq &&
      Boolean(host.dialogHostEl.querySelector('#lib-ba-backdrop'));
    const isRevert = action === 'revert';
    const dialogTitle = isRevert ? 'Reverter para o original' : 'Excluir permanentemente';
    const bookTitle = String(book.title || book.fileName || 'Livro sem título');

    // Efeito visível imediato do clique, antes da consulta nativa.
    renderBookActionDialogShell(
      dialogTitle,
      `<p class="lib-book-action-text">Verificando “${host.escapeHtml(bookTitle)}” e seus vínculos…</p>`,
      '<button type="button" class="lib-btn" id="lib-ba-cancel">Cancelar</button>'
    );

    let info;
    try {
      info = await callBookAction('getBookActionInfo', { id: Number(book.id) });
      if (host.destroyed || !dialogStillOpen()) return;
      if (!info || !info.ok) {
        throw new Error((info && info.message) || 'Não foi possível verificar este livro. Nada foi apagado.');
      }
    } catch (err) {
      if (host.destroyed || !dialogStillOpen()) return;
      const message = (err && err.message) || 'Não foi possível verificar este livro. Nada foi apagado.';
      renderBookActionDialogShell(
        dialogTitle,
        `<p class="lib-book-action-text">${host.escapeHtml(message)}</p>`,
        '<button type="button" class="lib-btn lib-btn--primary" id="lib-ba-cancel">Fechar</button>'
      );
      host.emitToast(message);
      return;
    }

    const infoBook = info.book || {};
    const original = info.original || null;
    const correctedVersions = Array.isArray(info.correctedVersions) ? info.correctedVersions : [];
    const siblingCount = Number(info.siblingCorrectedCount) || 0;
    const warnings = [];

    let bodyHtml = '';
    let actionsHtml = '<button type="button" class="lib-btn" id="lib-ba-cancel">Cancelar</button>';

    if (isRevert) {
      warnings.push(...bookActionLossWarningsHtml(infoBook, 'nesta versão corrigida'));
      if (!original) {
        warnings.push(
          'O original desta versão corrigida não foi encontrado no catálogo: ' +
          'ao reverter, a corrigida é apagada e nenhum livro volta para a estante.'
        );
      } else if (!original.fileExists) {
        warnings.push(
          'O arquivo do original não foi encontrado no tablet. O registro dele volta para a ' +
          'estante, mas ele pode não abrir até o arquivo ser restaurado.'
        );
      }
      if (siblingCount > 0) {
        warnings.push(
          `Existe(m) outra(s) ${siblingCount.toLocaleString('pt-BR')} versão(ões) corrigida(s) deste ` +
          'original: ele continua oculto enquanto alguma corrigida existir.'
        );
      }
      bodyHtml = `
        <p class="lib-book-action-text">
          A versão corrigida de <strong>“${host.escapeHtml(bookTitle)}”</strong> será apagada
          (arquivo gerado e registro) e o original voltará a aparecer na Biblioteca.
          O arquivo do original <strong>não</strong> é tocado, e as marcações e o progresso
          do original são preservados.
        </p>
        <div class="lib-fs-path">${host.escapeHtml(infoBook.path || book.path || '')}</div>
        ${original ? `
          <p class="lib-book-action-text">Original que volta para a estante:
            <strong>“${host.escapeHtml(original.title || original.fileName || '')}”</strong></p>
          <div class="lib-fs-path">${host.escapeHtml(original.path || '')}</div>
        ` : ''}
      `;
      actionsHtml += `
        <button type="button" class="lib-btn lib-btn--danger" id="lib-ba-confirm" data-mode="">
          Apagar corrigida e voltar ao original
        </button>
      `;
    } else {
      warnings.push(...bookActionLossWarningsHtml(infoBook, 'neste livro'));
      if (!infoBook.fileExists) {
        warnings.push(
          'O arquivo já não foi encontrado no tablet: serão limpos o registro e os dados ' +
          'vinculados (sumário, marcações, progresso e cache).'
        );
      }
      const correctedListHtml = correctedVersions.length ? `
        <p class="lib-book-action-text">
          Este livro tem ${correctedVersions.length.toLocaleString('pt-BR')}
          versão(ões) corrigida(s) vinculada(s):
        </p>
        ${correctedVersions.map((version) => `
          <div class="lib-book-action-linked">
            <strong>“${host.escapeHtml(version.title || version.fileName || '')}”</strong>
            <div class="lib-fs-path">${host.escapeHtml(version.path || '')}</div>
            ${(Number(version.bookmarkCount) || 0) > 0
              ? `<span>Tem ${(Number(version.bookmarkCount)).toLocaleString('pt-BR')} marcação(ões) própria(s), removida(s) se ela também for excluída.</span>`
              : ''}
          </div>
        `).join('')}
        <p class="lib-book-action-text">Escolha o que acontece com a(s) corrigida(s):</p>
      ` : '';
      bodyHtml = `
        <p class="lib-book-action-text">
          <strong>“${host.escapeHtml(bookTitle)}”</strong> será excluído
          <strong>permanentemente</strong>: o arquivo no tablet e o registro na Biblioteca,
          junto com sumário, marcações, progresso e cache. Não há desfazer.
          A exclusão é só deste livro, nunca em lote.
        </p>
        <div class="lib-fs-path">${host.escapeHtml(infoBook.path || book.path || '')}</div>
        ${original ? `
          <p class="lib-book-action-text">
            Este livro é a versão corrigida de
            <strong>“${host.escapeHtml(original.title || original.fileName || '')}”</strong>:
            o original <strong>não</strong> será apagado e voltará a aparecer na Biblioteca.
          </p>
        ` : ''}
        ${correctedListHtml}
        <p class="lib-book-action-note">
          O caminho fica registrado como excluído para uma nova varredura não trazer o livro
          de volta; se você copiar o arquivo de novo para o mesmo lugar, restaure as exclusões
          na tela de pastas para ele reaparecer.
        </p>
      `;
      if (correctedVersions.length) {
        actionsHtml += `
          <button type="button" class="lib-btn lib-btn--danger" id="lib-ba-confirm-keep" data-mode="keepCorrected">
            Excluir só este livro e manter a corrigida
          </button>
          <button type="button" class="lib-btn lib-btn--danger-solid" id="lib-ba-confirm" data-mode="withCorrected">
            Excluir este livro e a corrigida
          </button>
        `;
      } else {
        actionsHtml += `
          <button type="button" class="lib-btn lib-btn--danger-solid" id="lib-ba-confirm" data-mode="">
            Excluir permanentemente
          </button>
        `;
      }
    }

    if (warnings.length) {
      bodyHtml += `
        <ul class="lib-book-action-warnings">
          ${warnings.map((warning) => `<li>${host.escapeHtml(warning)}</li>`).join('')}
        </ul>
      `;
    }

    renderBookActionDialogShell(dialogTitle, bodyHtml, actionsHtml);

    const runAction = async (buttonEl) => {
      const mode = buttonEl ? String(buttonEl.getAttribute('data-mode') || '') : '';
      const buttons = Array.from(host.dialogHostEl.querySelectorAll('.lib-book-action-actions .lib-btn, #lib-ba-close'));
      buttons.forEach((btn) => { btn.disabled = true; });
      if (buttonEl) {
        buttonEl.textContent = isRevert ? 'Revertendo…' : 'Excluindo…';
      }
      try {
        const res = isRevert
          ? await callBookAction('revertCorrectedBook', { id: Number(book.id) })
          : await callBookAction('deleteBookPermanently', { id: Number(book.id), mode });
        if (!res || !res.ok) {
          throw new Error(
            (res && res.message) ||
            (isRevert
              ? 'Não foi possível reverter este livro. Nada foi apagado.'
              : 'Não foi possível excluir este livro. Nada foi apagado.')
          );
        }
        if (host.destroyed) return;
        host.closeDialog();
        const deletedIds = Array.isArray(res.deletedIds) ? res.deletedIds.map(Number) : [Number(book.id)];
        const deletedPaths = Array.isArray(res.deletedPaths) ? res.deletedPaths : [];
        deletedPaths.forEach((deletedPath) => invalidateBookCoverCache(deletedPath));
        invalidateBookCoverCache(book.path);
        deletedIds.forEach((deletedId) => host.state.selectedBookIds.delete(deletedId));
        if (host.state.activeReaderBook && deletedIds.includes(Number(host.state.activeReaderBook.id))) {
          host.closeActiveReader({ persistClosed: true });
        }
        host.emitToast(res.message || (isRevert ? 'Versão corrigida removida.' : 'Livro excluído permanentemente.'));
        host.suppressNextLibraryUpdatedRefresh = true;
        eventBus.emit(EVENTS.LIBRARY_UPDATED, {
          reason: isRevert ? 'revertCorrectedBook' : 'deleteBookPermanently',
          id: Number(book.id)
        });
        await host.refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        if (host.destroyed) return;
        const message = (err && err.message) ||
          (isRevert ? 'Erro ao reverter este livro.' : 'Erro ao excluir este livro.');
        const errorEl = host.dialogHostEl.querySelector('#lib-ba-error');
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.classList.remove('hidden');
        }
        buttons.forEach((btn) => { btn.disabled = false; });
        if (buttonEl) {
          buttonEl.textContent = isRevert
            ? 'Apagar corrigida e voltar ao original'
            : (mode === 'keepCorrected'
              ? 'Excluir só este livro e manter a corrigida'
              : (mode === 'withCorrected'
                ? 'Excluir este livro e a corrigida'
                : 'Excluir permanentemente'));
        }
        host.emitToast(message);
      }
    };

    host.dialogHostEl.querySelector('#lib-ba-confirm')?.addEventListener('click', (ev) => {
      runAction(ev.currentTarget);
    });
    host.dialogHostEl.querySelector('#lib-ba-confirm-keep')?.addEventListener('click', (ev) => {
      runAction(ev.currentTarget);
    });
  }


  // F3-7: "Estantes / Coleções…" — marcar/desmarcar estantes do
  // livro e criar uma nova na hora. Só a lista muda; o arquivo
  // do livro não é movido, copiado nem renomeado.
  async function openShelvesDialog(book) {
    if (!book || !book.path || !host.dialogHostEl) return;
    host.closeMenus();
    const bookTitle = String(book.title || book.fileName || 'Livro sem título');
    renderBookActionDialogShell(
      'Estantes / Coleções',
      `<p class="lib-book-action-text">Carregando estantes de “${host.escapeHtml(bookTitle)}”…</p>`,
      '<button type="button" class="lib-btn" id="lib-ba-cancel">Cancelar</button>'
    );
    let shelves = [];
    try {
      shelves = await listShelves();
    } catch (err) {
      shelves = [];
    }
    if (!host.dialogHostEl.querySelector('#lib-ba-backdrop')) return;
    const inShelf = new Set(shelves
      .filter((s) => s.items.some((it) => it.bookPath === book.path))
      .map((s) => s.id));
    const rowsHtml = shelves.length
      ? shelves.map((s) => `
        <label style="display:flex;align-items:center;gap:9px;padding:9px 10px;border:1px solid var(--border,rgba(31,35,40,.14));border-left:4px solid ${shelfColorCss(s.color)};border-radius:8px;background:var(--bg-app,#f5f1e8);cursor:pointer;font-size:13.5px;">
          <input type="checkbox" data-shelf-check="${host.escapeHtml(s.id)}"${inShelf.has(s.id) ? ' checked' : ''} style="width:18px;height:18px;">
          <span style="flex:1;min-width:0;">${host.escapeHtml(s.name)}</span>
          <span style="font-size:12px;color:var(--text-muted,#5d646d);">${s.items.length} ${Number(s.items.length)===1?'livro':'livros'}</span>
        </label>`).join('')
      : '<p class="lib-book-action-text">Nenhuma estante ainda. Crie a primeira abaixo — o mesmo livro pode estar em várias estantes, sem mexer no arquivo.</p>';
    renderBookActionDialogShell(
      'Estantes / Coleções',
      `<p class="lib-book-action-text">Em quais estantes “${host.escapeHtml(bookTitle)}” fica?</p>
       <div style="display:flex;flex-direction:column;gap:7px;margin:10px 0;">${rowsHtml}</div>
       <label style="display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--text-muted,#5d646d);">
         <span>+ Nova estante</span>
         <input type="text" id="lib-shelf-new-name" placeholder="Ex.: Série Romanos, Pregações, Ler depois…"
           autocomplete="off" style="padding:9px 10px;border-radius:8px;border:1px solid var(--border,rgba(31,35,40,.16));background:var(--bg-surface,#fbf9f4);color:var(--text-main,#1f2328);font-family:inherit;font-size:13.5px;">
       </label>`,
      `<button type="button" class="lib-btn" id="lib-ba-cancel">Cancelar</button>
       <button type="button" class="lib-btn lib-btn--primary" id="lib-shelf-save">Salvar</button>`
    );
    host.dialogHostEl.querySelector('#lib-shelf-save')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Salvando…';
      try {
        const checked = new Set([...host.dialogHostEl.querySelectorAll('[data-shelf-check]:checked')]
          .map((el) => el.getAttribute('data-shelf-check')));
        for (const shelf of shelves) {
          if (checked.has(shelf.id) && !inShelf.has(shelf.id)) {
            await addBookToShelf(shelf.id, book);
          } else if (!checked.has(shelf.id) && inShelf.has(shelf.id)) {
            await removeBookFromShelf(shelf.id, book.path);
          }
        }
        const newName = String(host.dialogHostEl.querySelector('#lib-shelf-new-name')?.value || '').trim();
        if (newName) {
          const created = await createShelf({ name: newName });
          await addBookToShelf(created.id, book);
        }
        host.closeDialog();
        host.emitToast('Estantes atualizadas. O arquivo do livro não foi movido.');
        window.dispatchEvent(new CustomEvent('app:library-shelves-changed'));
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Salvar';
        host.emitToast('Não foi possível salvar as estantes. Tente de novo.');
      }
    });
  }

  function openBookQuickMenu(book, anchorEl) {
    if (!book || !host.menuHostEl) return;
    host.closeMenus();
    host.state.activeMenu = 'book_more';

    const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const menuW = Math.min(256, vw - 16);
    const leftPx = rect
      ? Math.max(8, Math.min(vw - menuW - 8, Math.round(rect.right - menuW)))
      : Math.max(8, Math.round((vw - menuW) / 2));
    const menuHeightEstimate = 344 + (host.hasLinkedOriginal(book) ? 42 : 0);
    let topPx = rect ? Math.round(rect.bottom + 4) : 120;
    if (topPx + menuHeightEstimate > vh - 12) {
      topPx = Math.max(56, Math.round((rect ? rect.top : vh / 2) - menuHeightEstimate));
    }

    host.menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="top:${topPx}px;left:${leftPx}px;width:${menuW}px;padding:6px 0;">
        <div class="lib-pop-section" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${host.escapeHtml(book.title || book.fileName)}</div>
        <button type="button" class="lib-pop-item" id="lib-bm-open">
          <span>Abrir</span>
          <span>&#9656;</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-cover">
          <span>Trocar de capa</span>
          <span>&#9656;</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-edit">
          <span>Detalhes e organização</span>
          <span>${renderUiIcon('settings', { size: 15 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-shelves">
          <span>Estantes / Coleções…</span>
          <span>${renderUiIcon('library', { size: 15 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-mysword">
          <span>Enviar para Criador MySword</span>
          <span>${renderUiIcon('bible', { size: 15 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-multi-rem">
          <span>Selecionar vários para remover</span>
          <span>${renderUiIcon('notebook', { size: 15 })}</span>
        </button>
        <div class="lib-pop-sep"></div>
        <button type="button" class="lib-pop-item" id="lib-bm-pin">
          <span>${book.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}</span>
          <span>${host.renderPinSvg(Boolean(book.isPinned))}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-fav">
          <span>${book.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorito'}</span>
          <span>${host.renderStarSvg(Boolean(book.isFavorite))}</span>
        </button>
        <div class="lib-pop-sep"></div>
        ${host.hasLinkedOriginal(book) ? `
        <button type="button" class="lib-pop-item" id="lib-bm-revert">
          <span>Reverter para o original</span>
          <span>&#8630;</span>
        </button>
        ` : ''}
        <button type="button" class="lib-pop-item lib-pop-item--danger" id="lib-bm-delete-permanent">
          <span>Excluir permanentemente…</span>
          <span>&#10005;</span>
        </button>
      </div>
    `;

    host.menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', host.closeMenus);

    host.menuHostEl.querySelector('#lib-bm-open')?.addEventListener('click', () => {
      host.closeMenus();
      host.openBookInReader(book);
    });

    host.menuHostEl.querySelector('#lib-bm-cover')?.addEventListener('click', () => {
      host.closeMenus();
      openSingleBookCoverPickerModal({
        book,
        onCoverUpdated: (b, nextCoverPath) => {
          if (b && b.id) host.refreshSingleCoverInShelfDom(b.id, nextCoverPath);
        },
        onToast: host.emitToast
      });
    });

    host.menuHostEl.querySelector('#lib-bm-edit')?.addEventListener('click', () => {
      host.closeMenus();
      host.openEditBookModal(book);
    });

    host.menuHostEl.querySelector('#lib-bm-shelves')?.addEventListener('click', () => {
      openShelvesDialog(book);
    });

    host.menuHostEl.querySelector('#lib-bm-mysword')?.addEventListener('click', () => {
      host.closeMenus();
      if (!book.path) {
        host.emitToast('Caminho do arquivo deste livro não está disponível.');
        return;
      }
      window.dispatchEvent(new CustomEvent('app:open-tools-workspace', {
        detail: {
          initialTab: 'mysword',
          initialFilePath: String(book.path || ''),
          initialMeta: {
            title: String(book.title || '').trim(),
            author: String(book.author || '').trim(),
            publisher: String(book.publisher || '').trim(),
            pubYear: book.pubYear || '',
            format: String(book.format || '').trim(),
            fileName: String(book.fileName || '').trim(),
            categoryPath: String(book.categoryPath || '').trim()
          },
          restoreMemory: false
        }
      }));
    });

    host.menuHostEl.querySelector('#lib-bm-multi-rem')?.addEventListener('click', () => {
      host.closeMenus();
      host.state.selectionMode = true;
      host.state.selectedBookIds.clear();
      if (book && book.id) host.state.selectedBookIds.add(Number(book.id));
      host.renderShelfContent({ preserveScrollTop: host.shelfScrollEl ? host.shelfScrollEl.scrollTop : 0 });
    });

    host.menuHostEl.querySelector('#lib-bm-pin')?.addEventListener('click', async () => {
      host.closeMenus();
      try {
        const nextPin = !book.isPinned;
        await updateLibraryBookMeta(book.id, { isPinned: nextPin });
        if (host.destroyed) return;
        book.isPinned = nextPin;
        host.emitToast(nextPin ? 'Fixado no topo da estante.' : 'Desafixado do topo.');
        await host.refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        host.emitToast((err && err.message) || 'Erro ao fixar livro.');
      }
    });

    host.menuHostEl.querySelector('#lib-bm-fav')?.addEventListener('click', async () => {
      host.closeMenus();
      try {
        const nextFav = !book.isFavorite;
        await updateLibraryBookMeta(book.id, { isFavorite: nextFav });
        if (host.destroyed) return;
        book.isFavorite = nextFav;
        host.emitToast(nextFav ? 'Adicionado aos favoritos ★' : 'Removido dos favoritos.');
        await host.refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        host.emitToast((err && err.message) || 'Erro ao atualizar favorito.');
      }
    });

    host.menuHostEl.querySelector('#lib-bm-revert')?.addEventListener('click', () => {
      openBookActionDialog(book, 'revert');
    });

    host.menuHostEl.querySelector('#lib-bm-delete-permanent')?.addEventListener('click', () => {
      openBookActionDialog(book, 'delete');
    });
  }

  return { getLibraryReaderPlugin, callBookAction, bookActionLossWarningsHtml, renderBookActionDialogShell, openBookActionDialog, openBookQuickMenu, openShelvesDialog };
}
