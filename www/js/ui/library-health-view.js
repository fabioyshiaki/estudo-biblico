/**
 * Saúde da Biblioteca (N30): painel somente leitura no padrão de
 * library-duplicates-dialog.js (lib-dialog-backdrop/sheet, pílulas
 * .lib-chip.is-active, rolagem infinita com "Fim da lista").
 *
 * SEGURANÇA: o diagnóstico nunca altera nem apaga nada. "Excluir
 * arquivo" abre primeiro uma confirmação explícita com título,
 * tamanho e caminho completo; só depois chama onDeleteBook, que é a
 * rotina oficial existente da Biblioteca (que confirma de novo,
 * tratando versão corrigida vinculada). Nada é excluído em lote.
 */
import {
  scanLibraryHealth,
  formatHealthBytes
} from '../formats/library-health-service.js';
import {
  ensureEvidenceUiStyles,
  escapeEvidenceHtml,
  renderEvidenceBadge,
  renderCollapsibleGroup,
  renderStatusBox,
  renderEndOfList
} from './evidence-ui.js';
import { renderUiIcon } from './ui-icons.js';
import { getBookCoverDataUrl } from '../formats/library-service.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';

const PAGE_ITEMS = 40;
const TABS = [
  ['duplicates', 'Duplicatas'],
  ['errors', 'Com erro'],
  ['missing', 'Sem dados/capa'],
  ['space', 'Espaço']
];

function ensureHealthStyles() {
  ensureEvidenceUiStyles();
  if (typeof document === 'undefined') return;
  if (document.getElementById('lib-health-styles')) return;
  const st = document.createElement('style');
  st.id = 'lib-health-styles';
  st.textContent = `
    .lib-health-sheet { max-width:860px !important; width:min(96vw,860px) !important;
      max-height:min(92dvh,820px) !important; display:flex; flex-direction:column; }
    .lib-health-body { display:flex; flex-direction:column; gap:10px; flex:1 1 auto;
      min-height:0; overflow:hidden; }
    .lib-health-tabs { display:flex; gap:6px; flex-wrap:wrap; flex-shrink:0;
      padding:2px 0; overflow-x:auto; overflow-y:hidden; }
    .lib-health-note { font-size:12.4px; line-height:1.45; color:var(--text-muted);
      flex-shrink:0; display:flex; gap:8px; align-items:flex-start; flex-wrap:wrap; }
    .lib-health-scroll { flex:1 1 auto; min-height:0; overflow-y:auto;
      display:flex; flex-direction:column; gap:10px; padding-right:2px;
      -webkit-overflow-scrolling:touch; }
    .lib-health-progress { flex-shrink:0; display:flex; flex-direction:column; gap:6px; }
    .lib-health-progress-row { display:flex; justify-content:space-between; gap:8px;
      align-items:center; font-size:12.5px; color:var(--text-muted); flex-wrap:wrap; }
    .lib-health-book { border:1px solid var(--border); border-radius:10px;
      background:var(--bg-app); padding:10px 12px; display:flex;
      flex-direction:row; gap:12px; box-sizing:border-box; min-width:0; }
    .lib-health-book-data { display:flex; flex-direction:column; gap:5px;
      flex:1 1 auto; min-width:0; }
    .lib-health-cover { flex:0 0 auto; width:64px; height:92px; border-radius:6px;
      overflow:hidden; border:1px solid var(--border); background:var(--bg-panel, var(--bg-app));
      display:flex; align-items:stretch; justify-content:center; }
    .lib-health-cover img { width:100%; height:100%; object-fit:cover; display:block; }
    .lib-health-cover-ph { display:flex; flex-direction:column; align-items:center;
      justify-content:center; gap:4px; padding:6px 5px; text-align:center; width:100%;
      box-sizing:border-box; }
    .lib-health-cover-ph-title { font-size:12px; font-weight:700; line-height:1.25;
      color:var(--text-main); display:-webkit-box; -webkit-line-clamp:4;
      -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:break-word; hyphens:auto; }
    .lib-health-cover-ph-fmt { font-size:12px; font-weight:700; letter-spacing:.05em;
      color:var(--text-muted); text-transform:uppercase; }
    .lib-health-book-title { font-weight:800; font-size:13.5px; line-height:1.35;
      color:var(--text-main); word-break:break-word; }
    .lib-health-meta { font-size:12px; line-height:1.45; color:var(--text-muted);
      word-break:break-word; }
    .lib-health-path { font-size:11.5px; line-height:1.4; color:var(--text-muted);
      word-break:break-all; }
    .lib-health-actions { display:flex; gap:6px; flex-wrap:wrap; margin-top:3px; }
    .lib-health-reasons { display:flex; gap:5px; flex-wrap:wrap; }
    .lib-health-kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
      gap:9px; }
    .lib-health-kpi { border:1px solid var(--border); border-left:4px solid var(--accent);
      border-radius:10px; background:var(--bg-app); padding:10px 12px; }
    .lib-health-kpi b { display:block; font-size:17px; color:var(--text-main); }
    .lib-health-kpi span { font-size:11.5px; font-weight:700; text-transform:uppercase;
      letter-spacing:.04em; color:var(--text-muted); }
    .lib-health-space-row { display:flex; flex-direction:column; gap:3px;
      font-size:12.5px; color:var(--text-main); }
    .lib-health-space-head { display:flex; justify-content:space-between; gap:10px; }
    .lib-health-space-head span:first-child { word-break:break-all; min-width:0; }
    .lib-health-space-head span:last-child { white-space:nowrap; font-weight:700; }
    .lib-health-confirm { border:1.5px solid var(--danger); border-radius:10px;
      background:var(--bg-app); padding:12px; display:flex; flex-direction:column;
      gap:8px; flex-shrink:0; }
    .lib-health-confirm-title { font-weight:800; font-size:14.5px; color:var(--text-main); }
  `;
  document.head.appendChild(st);
}

function exactBytes(bytes) {
  const num = Math.max(0, Math.trunc(Number(bytes) || 0));
  return `${num.toLocaleString('pt-BR')} bytes`;
}

export async function openLibraryHealthDialog({
  dialogHostEl,
  isDestroyed = () => false,
  onClose = () => {},
  onOpenBook = null,
  onOpenOrganizer = null,
  onDeleteBook = null,
  onToast = () => {},
  scanFn = null
} = {}) {
  if (!dialogHostEl) return;
  ensureHealthStyles();

  let activeTab = 'duplicates';
  let loading = true;
  let errorMsg = '';
  let errorDetail = '';
  let result = null;
  let progress = { scanned: 0, total: 0, pct: 0 };
  let cancelRequested = false;
  let closed = false;
  let confirmBook = null;
  let confirmFromDuplicates = false;
  const visible = { duplicates: PAGE_ITEMS, errors: PAGE_ITEMS, missing: PAGE_ITEMS, space: PAGE_ITEMS };
  const bookById = new Map();
  let sentinelCleanup = null;
  let coverObserver = null;

  function onKeyDown(ev) {
    if (ev.key !== 'Escape' || closed) return;
    // Escape fecha a confirmação de exclusão primeiro; sem
    // confirmação aberta, fecha o painel (lote A18b).
    if (confirmBook) {
      confirmBook = null;
      render();
      return;
    }
    finishClose();
  }

  function finishClose() {
    if (closed) return;
    closed = true;
    cancelRequested = true;
    window.removeEventListener('keydown', onKeyDown);
    if (sentinelCleanup) sentinelCleanup();
    if (coverObserver) { coverObserver.disconnect(); coverObserver = null; }
    onClose();
  }
  window.addEventListener('keydown', onKeyDown);

  function indexBooks() {
    bookById.clear();
    if (!result) return;
    for (const group of result.duplicates) {
      for (const book of group.books) bookById.set(Number(book.id), book);
    }
    for (const item of [...result.withError, ...result.missingData]) {
      bookById.set(Number(item.book.id), item.book);
    }
  }

  function bookActionsHtml(book) {
    return `<div class="lib-health-actions">
      ${typeof onOpenBook === 'function' ? `<button type="button" class="lib-btn lib-btn--sm" data-health-open="${book.id}">Abrir livro</button>` : ''}
      ${typeof onOpenOrganizer === 'function' ? `<button type="button" class="lib-btn lib-btn--soft lib-btn--sm" data-health-organizer="${book.id}">Abrir no Organizador</button>` : ''}
      ${typeof onDeleteBook === 'function' ? `<button type="button" class="lib-btn lib-btn--danger lib-btn--sm" data-health-delete="${book.id}">Excluir arquivo…</button>` : ''}
    </div>`;
  }

  // Capa ao lado dos dados para facilitar o reconhecimento (pedido do
  // Fabio, 19/12/2026): espaço reservado do mesmo tamanho com o
  // título quando não há capa; a imagem real entra preguiçosa pelo
  // mesmo caminho da prateleira (getBookCoverDataUrl).
  function bookCoverHtml(book) {
    const title = book.title || book.fileName || 'Sem título';
    return `<div class="lib-health-cover" data-health-cover="${book.id}" aria-hidden="true">
      <div class="lib-health-cover-ph">
        <span class="lib-health-cover-ph-title">${escapeEvidenceHtml(title)}</span>
        <span class="lib-health-cover-ph-fmt">${escapeEvidenceHtml((book.format || '').toUpperCase())}</span>
      </div>
    </div>`;
  }

  function bookCardHtml(book, extraHtml = '') {
    const meta = [
      book.author || '',
      (book.format || '').toUpperCase(),
      `${formatHealthBytes(book.fileSize)} (${exactBytes(book.fileSize)})`,
      book.categoryPath ? `Pessoal: ${book.categoryPath}` : ''
    ].filter(Boolean).join(' · ');
    return `<article class="lib-health-book">
      ${bookCoverHtml(book)}
      <div class="lib-health-book-data">
        <div class="lib-health-book-title">${escapeEvidenceHtml(book.title || book.fileName || 'Sem título')}</div>
        <div class="lib-health-meta">${escapeEvidenceHtml(meta)}</div>
        <div class="lib-health-path">${escapeEvidenceHtml(book.path || '(sem caminho no catálogo)')}</div>
        ${extraHtml}
        ${bookActionsHtml(book)}
      </div>
    </article>`;
  }

  function reasonsHtml(labels) {
    return `<div class="lib-health-reasons">${labels.map((label) =>
      `<span class="ev-badge">${escapeEvidenceHtml(label)}</span>`).join('')}</div>`;
  }

  function listTailHtml(totalCount, shownCount) {
    if (shownCount < totalCount) {
      return buildAutoLoadSentinelHtml({ id: 'lib-health-sentinel', text: 'Carregando mais…' });
    }
    return totalCount > 0 ? renderEndOfList() : '';
  }

  function duplicatesHtml() {
    const groups = result.duplicates;
    if (!groups.length) {
      return renderStatusBox({
        kind: 'empty',
        title: 'Nenhuma duplicata provável',
        message: 'Nenhum grupo com autor e título normalizados iguais foi encontrado nos livros varridos. Isto é um diagnóstico somente leitura: nada foi alterado.'
      });
    }
    const shown = groups.slice(0, visible.duplicates);
    return shown.map((group) => renderCollapsibleGroup({
      title: `${group.title}${group.author ? ` — ${group.author}` : ''}`,
      summary: `${group.count} cópias · ${formatHealthBytes(group.totalBytes)} · sobraria ${formatHealthBytes(group.extraBytes)}`,
      bodyHtml: group.books.map((book) => bookCardHtml(book)).join('')
    })).join('') + listTailHtml(groups.length, shown.length);
  }

  function errorsHtml() {
    const items = result.withError;
    if (!items.length) {
      return renderStatusBox({
        kind: 'empty',
        title: 'Nenhum arquivo com erro no catálogo',
        message: 'Nenhum livro varrido tem caminho ausente, tamanho 0 bytes, arquivo ausente informado ou erro de auditoria registrado.'
      });
    }
    const shown = items.slice(0, visible.errors);
    return shown.map((item) => bookCardHtml(item.book, reasonsHtml(item.reasons))).join('')
      + listTailHtml(items.length, shown.length);
  }

  function missingHtml() {
    const items = result.missingData;
    if (!items.length) {
      return renderStatusBox({
        kind: 'empty',
        title: 'Catalogação completa nos livros varridos',
        message: 'Todos os livros varridos têm capa, autor e gênero/assunto no catálogo.'
      });
    }
    const shown = items.slice(0, visible.missing);
    return shown.map((item) => bookCardHtml(item.book, reasonsHtml(item.missing))).join('')
      + listTailHtml(items.length, shown.length);
  }

  function spaceRowsHtml(rows) {
    return rows.map((row) => `<div class="lib-health-space-row">
      <div class="lib-health-space-head">
        <span>${escapeEvidenceHtml(row.name)}</span>
        <span>${escapeEvidenceHtml(formatHealthBytes(row.bytes))} · ${row.count.toLocaleString('pt-BR')} livro(s) · ${row.pct.toFixed(1).replace('.', ',')}%</span>
      </div>
      <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${Math.max(0, Math.min(100, row.pct)).toFixed(1)}%"></div></div>
    </div>`).join('');
  }

  function spaceHtml() {
    const cache = result.cacheSummary || {};
    const cacheBytes = Number(cache.sizeBytes) || 0;
    const folders = result.space.byFolder;
    const shownFolders = folders.slice(0, visible.space);
    const kpis = `<div class="lib-health-kpis">
      <div class="lib-health-kpi"><b>${result.scanned.toLocaleString('pt-BR')}</b><span>Livros varridos</span></div>
      <div class="lib-health-kpi"><b>${escapeEvidenceHtml(formatHealthBytes(result.totalBytes))}</b><span>Espaço dos livros</span></div>
      <div class="lib-health-kpi"><b>${escapeEvidenceHtml(formatHealthBytes(result.duplicateExtraBytes))}</b><span>Sobraria nas duplicatas</span></div>
      <div class="lib-health-kpi"><b>${cacheBytes > 0 ? escapeEvidenceHtml(formatHealthBytes(cacheBytes)) : '—'}</b><span>Cache de PDFs (${(Number(cache.cachedBooks) || 0).toLocaleString('pt-BR')} livros)</span></div>
    </div>`;
    return kpis
      + `<div class="lib-health-note">${renderEvidenceBadge('Fato')}<span>Pastas que mais ocupam espaço, pelos tamanhos gravados no catálogo.</span></div>`
      + spaceRowsHtml(shownFolders)
      + listTailHtml(folders.length, shownFolders.length)
      + renderCollapsibleGroup({
        title: 'Espaço por categoria (Pessoal)',
        summary: `${result.space.byCategory.length.toLocaleString('pt-BR')} categoria(s)`,
        bodyHtml: spaceRowsHtml(result.space.byCategory.slice(0, 60))
      })
      + renderCollapsibleGroup({
        title: 'Espaço por formato',
        summary: `${result.space.byFormat.length.toLocaleString('pt-BR')} formato(s)`,
        bodyHtml: spaceRowsHtml(result.space.byFormat)
      });
  }

  function tabCount(tab) {
    if (!result) return 0;
    if (tab === 'duplicates') return result.duplicates.length;
    if (tab === 'errors') return result.withError.length;
    if (tab === 'missing') return result.missingData.length;
    return result.space.byFolder.length;
  }

  function noteHtml() {
    if (loading) return '';
    if (activeTab === 'duplicates') {
      return `${renderEvidenceBadge('Modelo')}<span>Duplicata provável por autor + título normalizados — <strong>confira cada cópia antes de excluir</strong>; edições diferentes podem cair no mesmo grupo. O diagnóstico nunca apaga nada sozinho.</span>`;
    }
    if (activeTab === 'space') return '';
    return `${renderEvidenceBadge('Fato')}<span>Dados gravados no catálogo da Biblioteca. O diagnóstico nunca altera nem apaga nada sozinho.</span>`;
  }

  function confirmHtml() {
    if (!confirmBook) return '';
    const book = confirmBook;
    return `<section class="lib-health-confirm" role="alertdialog" aria-label="Confirmar exclusão de arquivo">
      <div class="lib-health-confirm-title">Excluir este arquivo?</div>
      <div class="lib-health-meta">Confira título, tamanho e caminho completo. Depois desta confirmação, a rotina oficial da Biblioteca confirma de novo (inclusive o que acontece com versão corrigida vinculada). Não há desfazer e a exclusão é só deste livro, nunca em lote.</div>
      ${confirmFromDuplicates ? `<div class="lib-health-note">${renderEvidenceBadge('Modelo')}<span>Este livro está num grupo de duplicata provável: confira se as outras cópias são mesmo o mesmo livro antes de excluir.</span></div>` : ''}
      <div style="display:flex;gap:12px;align-items:flex-start;">
        ${bookCoverHtml(book)}
        <div class="lib-health-book-data">
          <div class="lib-health-book-title">${escapeEvidenceHtml(book.title || book.fileName || 'Sem título')}</div>
          <div class="lib-health-meta">Tamanho: ${escapeEvidenceHtml(formatHealthBytes(book.fileSize))} (${escapeEvidenceHtml(exactBytes(book.fileSize))})</div>
          <div class="lib-health-path">Caminho completo: ${escapeEvidenceHtml(book.path || '(sem caminho no catálogo)')}</div>
        </div>
      </div>
      <div class="lib-health-actions">
        <button type="button" class="lib-btn lib-btn--sm" id="lib-health-confirm-cancel">Cancelar — não excluir</button>
        <button type="button" class="lib-btn lib-btn--danger-solid lib-btn--sm" id="lib-health-confirm-delete">Sim, continuar para a exclusão oficial</button>
      </div>
    </section>`;
  }

  function bodyHtml() {
    if (loading) {
      const pct = Math.max(0, Math.min(100, progress.pct || 0));
      return `<div class="lib-health-progress">
        <div class="lib-health-progress-row">
          <span data-health-progress-text>Varrendo o catálogo (somente leitura)… ${progress.scanned.toLocaleString('pt-BR')}${progress.total ? ` de ${progress.total.toLocaleString('pt-BR')}` : ''} livros (${pct.toFixed(0)}%)</span>
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-health-cancel">Cancelar varredura</button>
        </div>
        <div class="ev-bar-track"><div class="ev-bar-fill" data-health-progress-fill style="width:${pct.toFixed(1)}%"></div></div>
      </div>`;
    }
    if (errorMsg) {
      return renderStatusBox({
        kind: 'error',
        title: 'Não foi possível concluir o diagnóstico',
        message: errorMsg,
        copyableDetail: errorDetail
      }) + '<div><button type="button" class="lib-btn lib-btn--sm" id="lib-health-retry">Tentar de novo</button></div>';
    }
    if (!result || result.scanned === 0) {
      return renderStatusBox({
        kind: 'empty',
        title: 'Nenhum livro no catálogo',
        message: 'A varredura não encontrou livros para diagnosticar. Isto não é um erro: confira as pastas da Biblioteca se esperava livros aqui.'
      });
    }
    const cancelledNote = result.cancelled
      ? `<div class="lib-health-note"><span>Varredura cancelada: resultado parcial de ${result.scanned.toLocaleString('pt-BR')} de ${result.total.toLocaleString('pt-BR')} livros. Toque em Reverificar para varrer tudo.</span></div>`
      : '';
    const tabBody = activeTab === 'duplicates' ? duplicatesHtml()
      : activeTab === 'errors' ? errorsHtml()
        : activeTab === 'missing' ? missingHtml() : spaceHtml();
    return cancelledNote + tabBody;
  }

  function render({ preserveScrollTop = null } = {}) {
    if (closed || isDestroyed()) return;
    indexBooks();
    const prevScroll = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (dialogHostEl.querySelector('#lib-health-scroll')?.scrollTop || 0);
    if (sentinelCleanup) { sentinelCleanup(); sentinelCleanup = null; }

    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-health-bg">
        <div class="lib-dialog-sheet lib-health-sheet" role="dialog" aria-modal="true" aria-label="Saúde da Biblioteca">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Saúde da Biblioteca</h3>
            <div style="display:inline-flex;align-items:center;gap:6px;">
              <button type="button" class="lib-btn lib-btn--sm" id="lib-health-refresh" ${loading ? 'disabled' : ''}>
                ${renderUiIcon('refresh', { size: 14 })}<span>Reverificar</span>
              </button>
              <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-health-close" aria-label="Fechar">
                ${renderUiIcon('close', { size: 15 })}
              </button>
            </div>
          </div>
          <div class="lib-dialog-body lib-health-body">
            <div class="lib-health-tabs">
              ${TABS.map(([tab, label]) => `<button type="button" class="lib-chip${activeTab === tab ? ' is-active' : ''}" data-health-tab="${tab}">${label} (${tabCount(tab).toLocaleString('pt-BR')})</button>`).join('')}
            </div>
            ${noteHtml() ? `<div class="lib-health-note">${noteHtml()}</div>` : ''}
            ${confirmHtml()}
            <div class="lib-health-scroll" id="lib-health-scroll">${bodyHtml()}</div>
          </div>
        </div>
      </div>`;

    const scrollEl = dialogHostEl.querySelector('#lib-health-scroll');
    if (scrollEl && prevScroll > 0) scrollEl.scrollTop = prevScroll;

    dialogHostEl.querySelector('#lib-health-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-health-bg') finishClose();
    });
    dialogHostEl.querySelector('#lib-health-close')?.addEventListener('click', finishClose);
    dialogHostEl.querySelector('#lib-health-refresh')?.addEventListener('click', () => runScan());
    dialogHostEl.querySelector('#lib-health-retry')?.addEventListener('click', () => runScan());
    dialogHostEl.querySelector('#lib-health-cancel')?.addEventListener('click', () => {
      cancelRequested = true;
    });
    dialogHostEl.querySelectorAll('[data-health-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-health-tab') || 'duplicates';
        if (next === activeTab) return;
        activeTab = next;
        confirmBook = null;
        render({ preserveScrollTop: 0 });
      });
    });
    dialogHostEl.querySelector('#lib-health-confirm-cancel')?.addEventListener('click', () => {
      confirmBook = null;
      render();
    });
    dialogHostEl.querySelector('#lib-health-confirm-delete')?.addEventListener('click', () => {
      const book = confirmBook;
      confirmBook = null;
      if (!book || typeof onDeleteBook !== 'function') return;
      finishClose();
      onDeleteBook(book);
    });

    scrollEl?.addEventListener('click', (ev) => {
      const openBtn = ev.target.closest('[data-health-open]');
      if (openBtn) {
        const book = bookById.get(Number(openBtn.getAttribute('data-health-open')));
        if (book && typeof onOpenBook === 'function') {
          finishClose();
          onOpenBook(book);
        }
        return;
      }
      const organizerBtn = ev.target.closest('[data-health-organizer]');
      if (organizerBtn) {
        const book = bookById.get(Number(organizerBtn.getAttribute('data-health-organizer')));
        if (book && typeof onOpenOrganizer === 'function') {
          finishClose();
          onOpenOrganizer(book);
        }
        return;
      }
      const deleteBtn = ev.target.closest('[data-health-delete]');
      if (deleteBtn) {
        const book = bookById.get(Number(deleteBtn.getAttribute('data-health-delete')));
        if (book) {
          confirmBook = book;
          confirmFromDuplicates = activeTab === 'duplicates';
          render({ preserveScrollTop: 0 });
        }
      }
    });

    attachHealthCovers(scrollEl);
    sentinelCleanup = bindAutoLoadSentinel(scrollEl, '#lib-health-sentinel', () => {
      visible[activeTab] += PAGE_ITEMS;
      render();
    }, { root: scrollEl });
  }

  function attachHealthCovers(scrollEl) {
    if (coverObserver) { coverObserver.disconnect(); coverObserver = null; }
    const targets = Array.from(dialogHostEl.querySelectorAll('[data-health-cover]'))
      .filter((el) => el.dataset.coverRequested !== '1');
    if (!targets.length) return;
    const hydrate = (el) => {
      if (el.dataset.coverRequested === '1') return;
      el.dataset.coverRequested = '1';
      const book = bookById.get(Number(el.getAttribute('data-health-cover')))
        || (confirmBook && Number(confirmBook.id) === Number(el.getAttribute('data-health-cover')) ? confirmBook : null);
      if (!book || !book.path) return;
      getBookCoverDataUrl(book, { maxWidth: 280 }).then((coverUrl) => {
        if (closed || !coverUrl || !el.isConnected) return;
        const img = document.createElement('img');
        img.decoding = 'async';
        img.loading = 'eager';
        img.alt = book.title || book.fileName || 'Capa';
        img.src = coverUrl;
        const swap = () => { if (!closed && el.isConnected) el.replaceChildren(img); };
        if (typeof img.decode === 'function') img.decode().then(swap, swap);
        else swap();
      }).catch(() => { /* sem capa: fica o espaço com o título */ });
    };
    if (typeof IntersectionObserver !== 'undefined' && scrollEl) {
      coverObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            hydrate(entry.target);
            coverObserver?.unobserve(entry.target);
          }
        }
      }, { root: scrollEl, rootMargin: '420px 0px' });
      for (const el of targets) coverObserver.observe(el);
    } else {
      for (const el of targets.slice(0, 40)) hydrate(el);
    }
  }

  async function runScan() {
    loading = true;
    errorMsg = '';
    errorDetail = '';
    confirmBook = null;
    cancelRequested = false;
    progress = { scanned: 0, total: 0, pct: 0 };
    visible.duplicates = PAGE_ITEMS;
    visible.errors = PAGE_ITEMS;
    visible.missing = PAGE_ITEMS;
    visible.space = PAGE_ITEMS;
    render({ preserveScrollTop: 0 });
    try {
      const scan = typeof scanFn === 'function' ? scanFn : scanLibraryHealth;
      result = await scan({
        onProgress: (next) => {
          progress = next;
          if (closed || isDestroyed()) return;
          // Lote A18b: durante a varredura atualiza só o texto e a
          // barra de progresso — redesenhar o painel inteiro a
          // cada lote destruía o botão Cancelar (e o foco) dezenas
          // de vezes nos ~24 mil livros.
          const textEl = dialogHostEl.querySelector('[data-health-progress-text]');
          const fillEl = dialogHostEl.querySelector('[data-health-progress-fill]');
          if (!textEl || !fillEl) { render({ preserveScrollTop: 0 }); return; }
          const pct = Math.max(0, Math.min(100, progress.pct || 0));
          textEl.textContent = `Varrendo o catálogo (somente leitura)… ${progress.scanned.toLocaleString('pt-BR')}${progress.total ? ` de ${progress.total.toLocaleString('pt-BR')}` : ''} livros (${pct.toFixed(0)}%)`;
          fillEl.style.width = `${pct.toFixed(1)}%`;
        },
        shouldCancel: () => cancelRequested || closed || isDestroyed()
      });
      if (closed || isDestroyed()) return;
      if (result && result.cancelled) {
        onToast('Varredura cancelada: mostrando o resultado parcial, sem alterar nada.');
      }
    } catch (err) {
      if (closed || isDestroyed()) return;
      errorMsg = 'A leitura do catálogo falhou. Nada foi alterado nem apagado; tente de novo.';
      errorDetail = String((err && err.message) || err || '');
      result = null;
    } finally {
      loading = false;
      if (!closed && !isDestroyed()) render({ preserveScrollTop: 0 });
    }
  }

  await runScan();
}
