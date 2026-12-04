/**
 * Subdiálogo de revisão e edição manual de metadados dentro do Organizador IA.
 * - Salvar grava `metaSource: 'human'` (única tela junto com o leitor que pode alterar Pessoal).
 * - Permite também devolver o livro para a fila de pendentes.
 */

import { updateLibraryBookMeta } from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function openLibraryManualReviewDialog({
  hostEl,
  book,
  allPersonalGroups = [],
  onSaved = async () => {},
  onToast = () => {}
} = {}) {
  if (!hostEl || !book) return;

  const groups = Array.isArray(allPersonalGroups) ? allPersonalGroups : [];
  const closeDialog = () => {
    if (hostEl) hostEl.innerHTML = '';
  };

  hostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-ai-sub-bg" style="z-index:1560;">
      <div class="lib-dialog-sheet" style="max-width:520px;">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">Revisar / Editar (Marca como Humano)</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ai-sub-close" aria-label="Fechar">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <form class="lib-dialog-body" id="lib-ai-edit-form">
          <div class="lib-field">
            <label class="lib-field-label" for="lib-ae-title">Título</label>
            <input type="text" class="lib-search-input" id="lib-ae-title" value="${escapeHtml(book.title || '')}" />
          </div>

          <div class="lib-field">
            <label class="lib-field-label" for="lib-ae-author">Autor</label>
            <input type="text" class="lib-search-input" id="lib-ae-author" value="${escapeHtml(book.author || '')}" placeholder="Ex.: Alister McGrath" />
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-genre">Gênero</label>
              <input type="text" class="lib-search-input" id="lib-ae-genre" value="${escapeHtml(book.bookGenre || '')}" placeholder="Ex.: Teologia Sistemática" />
            </div>
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-subject">Assunto</label>
              <input type="text" class="lib-search-input" id="lib-ae-subject" value="${escapeHtml(book.subject || '')}" placeholder="Ex.: Cristologia; Graça" />
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 110px;gap:8px;">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-pub">Editora</label>
              <input type="text" class="lib-search-input" id="lib-ae-pub" value="${escapeHtml(book.publisher || '')}" placeholder="Ex.: Vida Nova" />
            </div>
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-year">Ano</label>
              <input type="number" min="0" max="2100" class="lib-search-input" id="lib-ae-year" value="${Number(book.pubYear) > 0 ? Number(book.pubYear) : ''}" placeholder="Ex.: 2021" />
            </div>
          </div>

          <div class="lib-field">
            <label class="lib-field-label" for="lib-ae-personal">Pessoal (exclusivo seu — a IA não altera)</label>
            <input type="text" class="lib-search-input" id="lib-ae-personal" list="lib-ae-personal-list" value="${escapeHtml(book.categoryPath || '')}" placeholder="Ex.: Apologética/Alister McGrath" />
            <datalist id="lib-ae-personal-list">
              ${groups.map((g) => `<option value="${escapeHtml(g.path)}"></option>`).join('')}
            </datalist>
          </div>

          <div class="lib-toolbar-row" style="justify-content:space-between;border-top:1px solid var(--border);padding-top:10px;">
            ${book.metaSource ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-ae-reset-pending">Voltar p/ pendente</button>' : '<span></span>'}
            <div style="display:inline-flex;gap:6px;">
              <button type="button" class="lib-btn" id="lib-ae-cancel">Cancelar</button>
              <button type="submit" class="lib-btn lib-btn--primary">Salvar (Humano)</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;

  hostEl.querySelector('#lib-ai-sub-bg')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'lib-ai-sub-bg') closeDialog();
  });
  hostEl.querySelector('#lib-ai-sub-close')?.addEventListener('click', closeDialog);
  hostEl.querySelector('#lib-ae-cancel')?.addEventListener('click', closeDialog);

  hostEl.querySelector('#lib-ae-reset-pending')?.addEventListener('click', async () => {
    await updateLibraryBookMeta(book.id, { metaSource: '', metaAiNote: '' });
    closeDialog();
    onToast('Livro devolvido para a fila de pendentes.');
    await onSaved();
  });

  hostEl.querySelector('#lib-ai-edit-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const title = (hostEl.querySelector('#lib-ae-title')?.value || '').trim();
    const author = (hostEl.querySelector('#lib-ae-author')?.value || '').trim();
    const bookGenre = (hostEl.querySelector('#lib-ae-genre')?.value || '').trim();
    const subject = (hostEl.querySelector('#lib-ae-subject')?.value || '').trim();
    const publisher = (hostEl.querySelector('#lib-ae-pub')?.value || '').trim();
    const pubYear = Number(hostEl.querySelector('#lib-ae-year')?.value) || 0;
    const categoryPath = (hostEl.querySelector('#lib-ae-personal')?.value || '').trim();

    await updateLibraryBookMeta(book.id, {
      title: title || book.title,
      author,
      bookGenre,
      subject,
      publisher,
      pubYear,
      categoryPath,
      metaSource: 'human',
      metaAiNote: ''
    });
    closeDialog();
    onToast('Salvo e marcado como organizado por Humano.');
    await onSaved();
  });
}

// FIM library-ai-dialogs.js
