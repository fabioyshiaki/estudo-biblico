/**
 * Subdiálogo de revisão e edição manual de metadados dentro do Organizador IA.
 * - Salvar grava `metaSource: 'human'` (única tela junto com o leitor que pode alterar Pessoal).
 * - Permite também devolver o livro para a fila de pendentes.
 */

import {
  updateLibraryBookMeta,
  resetLibraryBooksMetaToPending
} from '../formats/library-service.js';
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

function formatCount(n) {
  const num = Number(n) || 0;
  try {
    return num.toLocaleString('pt-BR');
  } catch (err) {
    return String(num);
  }
}

export function openLibraryResetPendingDialog({
  hostEl,
  aiCount = 0,
  humanCount = 0,
  personalFilter = '',
  onDone = async () => {},
  onToast = () => {}
} = {}) {
  if (!hostEl) return;

  const cleanCat = String(personalFilter || '').trim();
  const safeAi = Math.max(0, Number(aiCount) || 0);
  const safeHuman = Math.max(0, Number(humanCount) || 0);
  const safeTotal = safeAi + safeHuman;
  let busy = false;

  const closeDialog = () => {
    if (busy) return;
    if (hostEl) hostEl.innerHTML = '';
  };

  const scopeLabel = cleanCat
    ? `Somente na classificação Pessoal: <strong>${escapeHtml(cleanCat)}</strong>`
    : 'Em <strong>toda a Biblioteca</strong>';

  const aiBtnLabel = cleanCat
    ? 'Deixar feitos pela IA pendentes (neste Pessoal)'
    : `Deixar feitos pela IA pendentes (${formatCount(safeAi)})`;

  const allBtnLabel = cleanCat
    ? 'Deixar todos pendentes, incluindo Humano (neste Pessoal)'
    : `Deixar todos pendentes, incluindo Humano (${formatCount(safeTotal)})`;

  hostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-ai-reset-bg" style="z-index:1560;">
      <div class="lib-dialog-sheet" style="max-width:480px;">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">Deixar livros pendentes novamente</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ai-reset-close" aria-label="Fechar">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <div class="lib-dialog-body" style="display:flex;flex-direction:column;gap:12px;">
          <p style="margin:0;font-size:13px;line-height:1.48;color:var(--text-main);">
            ${scopeLabel}. Os dados já preenchidos <strong>não serão apagados</strong> e a sua classificação <strong>Pessoal</strong> não será alterada. Os livros apenas voltam para a fila de <strong>Pendentes</strong> para você refazer em lotes (ex.: 50 por vez) sem entrar em loop.
          </p>

          <div style="display:flex;flex-direction:column;gap:8px;">
            ${(safeAi > 0 || cleanCat) ? `
              <button type="button" class="lib-btn lib-btn--primary" id="lib-ai-reset-only-ai" style="justify-content:center;">
                ${escapeHtml(aiBtnLabel)}
              </button>
            ` : ''}

            ${(safeHuman > 0 || cleanCat) ? `
              <button type="button" class="lib-btn lib-btn--soft" id="lib-ai-reset-include-human" style="justify-content:center;">
                ${escapeHtml(allBtnLabel)}
              </button>
            ` : ''}
          </div>

          <div class="lib-toolbar-row" style="justify-content:flex-end;border-top:1px solid var(--border);padding-top:10px;">
            <button type="button" class="lib-btn" id="lib-ai-reset-cancel">Cancelar</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const setBusy = (nextBusy) => {
    busy = nextBusy;
    hostEl.querySelectorAll('button').forEach((btn) => {
      btn.disabled = nextBusy;
    });
  };

  const runReset = async (includeHuman) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await resetLibraryBooksMetaToPending({
        categoryPath: cleanCat,
        includeSubgroups: true,
        includeHuman
      });
      const count = Number(res && res.count) || 0;
      busy = false;
      closeDialog();
      if (count > 0) {
        onToast(`${formatCount(count)} ${Number(formatCount(count))===1?'livro':'livros'} marcados como pendentes novamente.`);
      } else {
        onToast('Nenhum livro organizado encontrado neste filtro para voltar a pendente.');
      }
      await onDone(count);
    } catch (err) {
      busy = false;
      setBusy(false);
      onToast((err && err.message) || 'Falha ao marcar livros como pendentes.');
    }
  };

  hostEl.querySelector('#lib-ai-reset-bg')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'lib-ai-reset-bg') closeDialog();
  });
  hostEl.querySelector('#lib-ai-reset-close')?.addEventListener('click', closeDialog);
  hostEl.querySelector('#lib-ai-reset-cancel')?.addEventListener('click', closeDialog);
  hostEl.querySelector('#lib-ai-reset-only-ai')?.addEventListener('click', () => runReset(false));
  hostEl.querySelector('#lib-ai-reset-include-human')?.addEventListener('click', () => runReset(true));
}

// FIM library-ai-dialogs.js
