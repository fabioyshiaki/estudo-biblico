/**
 * Interface das Estantes da Biblioteca (Fase 3, lote F3-8,
 * 19/12/2026): cabeçalho da estante aberta (progresso real
 * de leitura + status manual, nota, ordenação, editar,
 * exportar lista), editor de estante (criar/renomear/cor/
 * nota/excluir com confirmação pelo nome — nunca apaga
 * livro) e fila de leitura com mover ↑/↓ e status por livro.
 * Nenhum arquivo é movido, copiado ou renomeado.
 */
import {
  SHELF_COLORS, SHELF_ITEM_STATUSES, shelfColorCss, shelfProgress,
  createShelf, updateShelf, deleteShelf, moveShelfItem, setShelfItemStatus
} from '../formats/library-shelves-store.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Cabeçalho compacto da estante aberta (vai na barra de
 * filtros ativos, acima da grade — capa grande preservada).
 */
export function buildShelfHeaderHtml({ shelf, booksByPath, shelfSort }) {
  if (!shelf) return '';
  const progress = shelfProgress(shelf, booksByPath);
  const color = shelfColorCss(shelf.color);
  return `
    <div class="lib-shelf-head" style="border-left:4px solid ${color};">
      <div class="lib-shelf-head-main">
        <strong class="lib-shelf-head-title">Estante · ${escapeHtml(shelf.name)}</strong>
        <span class="lib-shelf-head-meta">${progress.total} ${Number(progress.total)===1?'livro':'livros'} ·
          ${progress.concluded} ${Number(progress.concluded)===1?'concluído':'concluídos'} · ${progress.reading} em leitura ·
          ${progress.queued} na fila</span>
        ${shelf.description
          ? `<span class="lib-shelf-head-note">${escapeHtml(shelf.description)}</span>` : ''}
        <span class="lib-shelf-head-progress" role="progressbar"
          aria-valuenow="${progress.pct}" aria-valuemin="0" aria-valuemax="100"
          aria-label="Progresso da estante">
          <span class="lib-shelf-head-progress-fill"
            style="width:${progress.pct}%;background:${color};"></span>
        </span>
        <span class="lib-shelf-head-meta">${progress.pct}% da estante</span>
      </div>
      <div class="lib-shelf-head-actions">
        <label class="lib-shelf-head-meta" for="lib-shelf-sort">Ordenar:</label>
        <select class="lib-shelf-sort" id="lib-shelf-sort">
          <option value="manual"${shelfSort === 'manual' ? ' selected' : ''}>Fila de leitura</option>
          <option value="title"${shelfSort === 'title' ? ' selected' : ''}>Título</option>
          <option value="progress"${shelfSort === 'progress' ? ' selected' : ''}>Progresso</option>
        </select>
        <button type="button" class="lib-btn lib-btn--sm" id="lib-shelf-queue">Fila</button>
        <button type="button" class="lib-btn lib-btn--sm" id="lib-shelf-edit">Editar estante</button>
        <button type="button" class="lib-btn lib-btn--sm" id="lib-shelf-export">Exportar lista</button>
        <button type="button" class="lib-btn lib-btn--sm" id="lib-shelf-close">Sair da estante</button>
      </div>
    </div>`;
}

/** Texto da lista da estante para copiar/compartilhar. */
export function buildShelfExportText(shelf, booksByPath) {
  if (!shelf) return '';
  const progress = shelfProgress(shelf, booksByPath);
  const lines = [
    `Estante: ${shelf.name}`,
    shelf.description ? `Nota: ${shelf.description}` : '',
    `${progress.total} ${Number(progress.total)===1?'livro':'livros'} · ${progress.concluded} ${Number(progress.concluded)===1?'concluído':'concluídos'} · ${progress.pct}% da estante`,
    ''
  ].filter((line, idx) => line || idx > 1);
  shelf.items.forEach((item, idx) => {
    const live = booksByPath && booksByPath.get
      ? booksByPath.get(item.bookPath) : null;
    const snap = live || item.bookSnapshot || {};
    const status = SHELF_ITEM_STATUSES.find((s) => s.id === item.status);
    lines.push(`${idx + 1}. ${snap.title || item.bookPath}`
      + `${snap.author ? ` — ${snap.author}` : ''}`
      + ` (${status ? status.label : item.status}`
      + `${Number(snap.progressPct) > 0 ? `, ${Math.round(Number(snap.progressPct))}% lido` : ''})`);
  });
  return lines.join('\n');
}

function dialogShell({ dialogHostEl, title, bodyHtml, actionsHtml, onClose }) {
  dialogHostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-shelf-backdrop">
      <div class="lib-dialog-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">${escapeHtml(title)}</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-shelf-x"
            title="Fechar" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
        </div>
        <div class="lib-dialog-body">${bodyHtml}</div>
        <div class="lib-book-action-actions">${actionsHtml}</div>
      </div>
    </div>`;
  dialogHostEl.querySelector('#lib-shelf-backdrop')
    ?.addEventListener('click', (ev) => {
      if (ev.target && ev.target.id === 'lib-shelf-backdrop') onClose();
    });
  dialogHostEl.querySelector('#lib-shelf-x')?.addEventListener('click', onClose);
  dialogHostEl.querySelector('#lib-shelf-cancel')?.addEventListener('click', onClose);
}

/**
 * Criar/editar estante. Excluir exige digitar o nome e nunca
 * apaga livro nenhum — só a lista sai.
 */
export function openShelfEditorDialog({
  dialogHostEl, shelf = null, onSaved, onDeleted, onClose, emitToast
}) {
  if (!dialogHostEl) return;
  const isNew = !shelf;
  let color = shelf ? shelf.color : 'azul';
  const bodyHtml = `
    <label class="lib-shelf-field"><span>Nome da estante</span>
      <input type="text" id="lib-shelf-name" value="${escapeHtml(shelf ? shelf.name : '')}"
        placeholder="Ex.: Série Romanos" autocomplete="off"></label>
    <label class="lib-shelf-field"><span>Nota da estante (opcional)</span>
      <input type="text" id="lib-shelf-desc" value="${escapeHtml(shelf ? shelf.description : '')}"
        placeholder="Ex.: Pesquisa para série de pregações" autocomplete="off"></label>
    <div class="lib-shelf-field"><span>Cor</span>
      <div class="lib-shelf-colors" role="group" aria-label="Cor da estante">
        ${SHELF_COLORS.map((c) => `<button type="button"
          class="lib-shelf-color${color === c.id ? ' is-active' : ''}"
          data-shelf-color="${c.id}" title="${escapeHtml(c.label)}"
          aria-label="Cor ${escapeHtml(c.label)}"
          style="background:${c.css};"></button>`).join('')}
      </div>
    </div>
    ${isNew ? '' : `
    <details class="lib-shelf-danger">
      <summary>Excluir esta estante…</summary>
      <p class="lib-shelf-note">Excluir apaga só a lista “${escapeHtml(shelf.name)}”.
        Nenhum livro é apagado, movido ou alterado. Para confirmar,
        digite o nome da estante:</p>
      <input type="text" id="lib-shelf-delete-name" autocomplete="off"
        placeholder="${escapeHtml(shelf.name)}" aria-label="Digite o nome da estante para excluir">
      <button type="button" class="lib-btn lib-btn--danger lib-btn--sm"
        id="lib-shelf-delete" disabled>Excluir estante</button>
    </details>`}`;
  dialogShell({
    dialogHostEl,
    title: isNew ? 'Nova estante' : 'Editar estante',
    bodyHtml,
    actionsHtml: `<button type="button" class="lib-btn" id="lib-shelf-cancel">Cancelar</button>
      <button type="button" class="lib-btn lib-btn--primary" id="lib-shelf-save">
        ${isNew ? 'Criar estante' : 'Salvar'}</button>`,
    onClose
  });
  dialogHostEl.querySelectorAll('[data-shelf-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      color = btn.getAttribute('data-shelf-color') || 'azul';
      dialogHostEl.querySelectorAll('[data-shelf-color]').forEach((other) => {
        other.classList.toggle('is-active', other === btn);
      });
    });
  });
  dialogHostEl.querySelector('#lib-shelf-save')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const name = String(dialogHostEl.querySelector('#lib-shelf-name')?.value || '').trim();
    const description = String(dialogHostEl.querySelector('#lib-shelf-desc')?.value || '').trim();
    if (!name) {
      emitToast('Dê um nome para a estante.');
      dialogHostEl.querySelector('#lib-shelf-name')?.focus();
      return;
    }
    btn.disabled = true;
    try {
      const saved = isNew
        ? await createShelf({ name, description, color })
        : await updateShelf(shelf.id, { name, description, color });
      onClose();
      emitToast(isNew ? `Estante “${saved.name}” criada.` : 'Estante atualizada.');
      window.dispatchEvent(new CustomEvent('app:library-shelves-changed'));
      if (typeof onSaved === 'function') onSaved(saved);
    } catch (err) {
      btn.disabled = false;
      emitToast('Não foi possível salvar a estante. Tente de novo.');
    }
  });
  if (!isNew) {
    const nameInput = dialogHostEl.querySelector('#lib-shelf-delete-name');
    const deleteBtn = dialogHostEl.querySelector('#lib-shelf-delete');
    nameInput?.addEventListener('input', () => {
      if (deleteBtn) deleteBtn.disabled = nameInput.value.trim() !== shelf.name;
    });
    deleteBtn?.addEventListener('click', async () => {
      deleteBtn.disabled = true;
      try {
        await deleteShelf(shelf.id);
        onClose();
        emitToast(`Estante “${shelf.name}” excluída. Nenhum livro foi apagado.`);
        window.dispatchEvent(new CustomEvent('app:library-shelves-changed'));
        if (typeof onDeleted === 'function') onDeleted(shelf);
      } catch (err) {
        deleteBtn.disabled = false;
        emitToast('Não foi possível excluir a estante. Tente de novo.');
      }
    });
  }
  dialogHostEl.querySelector('#lib-shelf-name')?.focus();
}

/**
 * Fila de leitura da estante: ordem manual com ↑/↓ e status
 * por livro, sem sair da Biblioteca.
 */
export function openShelfQueueDialog({
  dialogHostEl, shelf, booksByPath, onChanged, onClose, emitToast
}) {
  if (!dialogHostEl || !shelf) return;
  let current = shelf;

  function rowsHtml() {
    if (!current.items.length) {
      return '<p class="lib-shelf-note">Estante vazia. Adicione livros pelo menu do cartão do livro (Estantes / Coleções…).</p>';
    }
    return current.items.map((item, idx) => {
      const live = booksByPath && booksByPath.get
        ? booksByPath.get(item.bookPath) : null;
      const snap = live || item.bookSnapshot || {};
      const pct = Math.max(0, Math.min(100, Math.round(Number(snap.progressPct) || 0)));
      return `<div class="lib-shelf-queue-row">
        <span class="lib-shelf-queue-pos">${idx + 1}</span>
        <span class="lib-shelf-queue-main">
          <strong>${escapeHtml(snap.title || item.bookPath)}</strong>
          <span class="lib-shelf-note">${snap.author ? `${escapeHtml(snap.author)} · ` : ''}${pct > 0 ? `${pct}% lido` : 'não iniciado'}</span>
        </span>
        <select class="lib-shelf-sort" data-queue-status="${escapeHtml(item.bookPath)}"
          aria-label="Status de ${escapeHtml(snap.title || 'livro')}">
          ${SHELF_ITEM_STATUSES.map((s) => `<option value="${s.id}"${item.status === s.id ? ' selected' : ''}>${s.label}</option>`).join('')}
        </select>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm"
          data-queue-up="${escapeHtml(item.bookPath)}" ${idx === 0 ? 'disabled' : ''}
          title="Subir na fila" aria-label="Subir na fila">↑</button>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm"
          data-queue-down="${escapeHtml(item.bookPath)}" ${idx === current.items.length - 1 ? 'disabled' : ''}
          title="Descer na fila" aria-label="Descer na fila">↓</button>
      </div>`;
    }).join('');
  }

  function render() {
    dialogShell({
      dialogHostEl,
      title: `Fila de leitura · ${current.name}`,
      bodyHtml: `<div class="lib-shelf-queue">${rowsHtml()}</div>`,
      actionsHtml: '<button type="button" class="lib-btn lib-btn--primary" id="lib-shelf-cancel">Pronto</button>',
      onClose
    });
    const apply = async (promise) => {
      try {
        current = await promise;
        window.dispatchEvent(new CustomEvent('app:library-shelves-changed'));
        if (typeof onChanged === 'function') onChanged(current);
        render();
      } catch (err) {
        emitToast('Não foi possível atualizar a fila. Tente de novo.');
      }
    };
    dialogHostEl.querySelectorAll('[data-queue-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        apply(moveShelfItem(current.id, btn.getAttribute('data-queue-up'), -1));
      });
    });
    dialogHostEl.querySelectorAll('[data-queue-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        apply(moveShelfItem(current.id, btn.getAttribute('data-queue-down'), 1));
      });
    });
    dialogHostEl.querySelectorAll('[data-queue-status]').forEach((select) => {
      select.addEventListener('change', () => {
        apply(setShelfItemStatus(
          current.id, select.getAttribute('data-queue-status'), select.value));
      });
    });
  }
  render();
}

/** Exportar lista: copia o texto; sem área de transferência, mostra p/ copiar. */
export async function exportShelfList({ shelf, booksByPath, dialogHostEl, onClose, emitToast }) {
  const text = buildShelfExportText(shelf, booksByPath);
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      emitToast('Lista da estante copiada.');
      return;
    }
    throw new Error('sem área de transferência');
  } catch (err) {
    if (!dialogHostEl) return;
    dialogShell({
      dialogHostEl,
      title: `Lista · ${shelf ? shelf.name : 'Estante'}`,
      bodyHtml: `<textarea class="lib-shelf-export-text" readonly
        aria-label="Lista da estante">${escapeHtml(text)}</textarea>`,
      actionsHtml: '<button type="button" class="lib-btn lib-btn--primary" id="lib-shelf-cancel">Fechar</button>',
      onClose
    });
    const area = dialogHostEl.querySelector('.lib-shelf-export-text');
    if (area) { area.focus(); area.select(); }
  }
}
