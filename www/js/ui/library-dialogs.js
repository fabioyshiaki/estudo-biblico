/**
 * Subdiálogos modais da Biblioteca principal (modularizados de library-modal.js).
 * - Backup e restauração local no celular (.eblib / .db)
 * - Escanear pastas / adicionar livro individual / limpar catálogo
 * - Criar grupo/subgrupo Pessoal
 * - Gerenciar (renomear / excluir) grupo Pessoal
 * - Organizar / editar metadados de um livro (Humano)
 */

import {
  getLibraryStorageRoots,
  listLibraryDirectory,
  exportLocalLibraryBackup,
  restoreLocalLibraryBackup,
  scanLibraryFolder,
  addSingleLibraryBook,
  removeLibraryFolder,
  getLibrarySummary,
  updateLibraryBookMeta,
  removeLibraryBook,
  createLibraryGroup,
  renameLibraryGroup,
  deleteLibraryGroup,
  clearLibraryCatalog
} from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(ms) {
  const n = Number(ms) || 0;
  if (n <= 0) return '';
  try {
    return new Date(n).toLocaleString('pt-BR');
  } catch (err) {
    return '';
  }
}

function getParentDirectoryPath(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/').trim();
  const idx = clean.lastIndexOf('/');
  return idx > 0 ? clean.slice(0, idx) : '';
}

// ============================================================================
// 1. BACKUP E RESTAURAÇÃO LOCAL NO CELULAR (.eblib / .db)
// ============================================================================

export async function openLocalBackupDialog({
  dialogHostEl,
  getSummary = () => null,
  setSummary = () => {},
  isDestroyed = () => false,
  onClose = () => {},
  onRestored = async () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl) return;
  let roots = [];
  let dirData = null;
  let customFileName = '';
  let busy = false;
  let statusMsg = '';

  async function loadDir(targetPath = '') {
    busy = true;
    renderDialog();
    try {
      if (!roots.length) roots = await getLibraryStorageRoots();
      let startPath = targetPath;
      if (!startPath) {
        const curSummary = getSummary();
        const lastDir = getParentDirectoryPath(curSummary && curSummary.lastBackupPath);
        startPath = lastDir || (roots[0] && roots[0].path) || '/storage/emulated/0';
      }
      try {
        dirData = await listLibraryDirectory(startPath, 'backup');
      } catch (firstErr) {
        const fallbackRoot = (roots[0] && roots[0].path) || '/storage/emulated/0';
        dirData = await listLibraryDirectory(fallbackRoot, 'backup');
      }
      statusMsg = '';
    } catch (err) {
      statusMsg = (err && err.message) || 'Não foi possível abrir esta pasta.';
    } finally {
      busy = false;
      if (!isDestroyed() && dialogHostEl.children.length) renderDialog();
    }
  }

  async function runExport(targetDirPath = '') {
    busy = true;
    statusMsg = 'Salvando cópia completa da Biblioteca no celular...';
    renderDialog();
    try {
      const res = await exportLocalLibraryBackup({
        dirPath: targetDirPath,
        fileName: customFileName
      });
      if (isDestroyed()) return;
      const freshSummary = await getLibrarySummary({ force: true });
      setSummary(freshSummary);
      customFileName = '';
      statusMsg = `Backup salvo (${formatBytes(res.sizeBytes)}): ${res.path}`;
      onToast(`Backup salvo: ${res.fileName}`);
      const savedDir = getParentDirectoryPath(res.path);
      if (savedDir) {
        dirData = await listLibraryDirectory(savedDir, 'backup').catch(() => dirData);
      }
    } catch (err) {
      statusMsg = `Erro ao salvar: ${(err && err.message) || 'Falha ao gravar backup.'}`;
    } finally {
      busy = false;
      if (!isDestroyed() && dialogHostEl.children.length) renderDialog();
    }
  }

  async function runRestore(filePath) {
    if (!window.confirm('Restaurar este backup? O catálogo atual da Biblioteca será substituído pelos dados salvos neste arquivo (seus arquivos de livros no aparelho não serão apagados).')) {
      return;
    }
    busy = true;
    statusMsg = 'Validando e restaurando backup salvo...';
    renderDialog();
    try {
      const res = await restoreLocalLibraryBackup(filePath);
      if (isDestroyed()) return;
      onClose();
      onToast(
        `Backup restaurado: ${res.totalBooks} livros, ${res.groupsCount} grupos Pessoais e ${res.favCount} ${Number(res.favCount)===1?'favorito':'favoritos'}.`
      );
      await onRestored(res);
    } catch (err) {
      busy = false;
      statusMsg = `Erro ao restaurar: ${(err && err.message) || 'Arquivo de backup inválido.'}`;
      renderDialog();
    }
  }

  function renderDialog() {
    const curSummary = getSummary();
    const curPath = (dirData && dirData.currentPath) || '';
    const parentPath = (dirData && dirData.parentPath) || '';
    const dirs = (dirData && dirData.directories) || [];
    const files = (dirData && dirData.files) || [];
    const lastBackupPath = (curSummary && curSummary.lastBackupPath) || '';
    const lastBackupAt = formatTimestamp(curSummary && curSummary.lastBackupAt);

    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Backup da Biblioteca no Celular</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-dialog-body">
            <div class="lib-backup-card">
              <span class="lib-field-label">Salvar organização atual</span>
              <p style="margin:0;font-size:12.8px;line-height:1.45;color:var(--text-muted);">
                Salva todos os livros catalogados, classificação Pessoal, favoritos ★, fixados, títulos, autores, gêneros, assuntos, editoras, anos, etiquetas do Organizador IA e progresso de leitura em um arquivo <code>.eblib</code> no seu aparelho.
              </p>
              <div class="lib-field">
                <input
                  type="text"
                  class="lib-search-input"
                  id="lib-bk-filename"
                  value="${escapeHtml(customFileName)}"
                  placeholder="Nome opcional (deixe vazio para usar data e hora)"
                  style="min-height:34px;font-size:13.2px;"
                  ${busy ? 'disabled' : ''}
                />
              </div>
              <div class="lib-toolbar-row">
                <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-bk-save-default" ${busy ? 'disabled' : ''}>
                  Salvar em Documents/EstudoBiblico/Backups
                </button>
                ${curPath ? `
                  <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-bk-save-here" ${busy ? 'disabled' : ''}>
                    Salvar na pasta aberta abaixo
                  </button>
                ` : ''}
              </div>
              ${lastBackupPath ? `
                <div style="font-size:11.6px;color:var(--text-muted);word-break:break-all;">
                  Último backup${lastBackupAt ? ` (${escapeHtml(lastBackupAt)})` : ''}: ${escapeHtml(lastBackupPath)}
                </div>
              ` : ''}
            </div>

            ${statusMsg ? `<div class="lib-fs-path" style="color:var(--accent);font-weight:700;">${escapeHtml(statusMsg)}</div>` : ''}

            <div class="lib-field">
              <span class="lib-field-label">Restaurar backup salvo (.eblib / .db) ou escolher pasta</span>
              <div class="lib-toolbar-row">
                ${roots.map((r) => `
                  <button type="button" class="lib-btn lib-btn--sm" data-bk-root="${escapeHtml(r.path)}" ${busy ? 'disabled' : ''}>
                    ${escapeHtml(r.name)}
                  </button>
                `).join('')}
                ${parentPath && parentPath !== curPath ? `
                  <button type="button" class="lib-btn lib-btn--sm" id="lib-bk-up" ${busy ? 'disabled' : ''}>&uarr; Subir</button>
                ` : ''}
              </div>
            </div>

            ${curPath ? `<div class="lib-fs-path">${escapeHtml(curPath)}</div>` : ''}

            <div class="lib-fs-list">
              ${dirs.map((d) => `
                <button type="button" class="lib-fs-item" data-bk-dir="${escapeHtml(d.path)}" ${busy ? 'disabled' : ''}>
                  <span>${escapeHtml(d.name)}</span>
                  <span style="color:var(--text-muted);font-size:12px;">Abrir &rsaquo;</span>
                </button>
              `).join('')}
              ${files.map((f) => `
                <div class="lib-fs-item">
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:700;font-size:13.2px;word-break:break-word;">${escapeHtml(f.name)}</div>
                    <div style="font-size:11.6px;color:var(--text-muted);">${formatBytes(f.sizeBytes)}</div>
                  </div>
                  <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" data-bk-restore="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>Restaurar</button>
                </div>
              `).join('')}
              ${!busy && !dirs.length && !files.length ? '<p style="font-size:13px;color:var(--text-muted);margin:6px 0;">Nenhum arquivo .eblib ou .db nesta pasta.</p>' : ''}
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-dlg-bg' && !busy) onClose();
    });
    dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', () => {
      if (!busy) onClose();
    });
    dialogHostEl.querySelector('#lib-bk-filename')?.addEventListener('input', (ev) => {
      customFileName = ev.target.value || '';
    });
    dialogHostEl.querySelector('#lib-bk-save-default')?.addEventListener('click', () => runExport(''));
    dialogHostEl.querySelector('#lib-bk-save-here')?.addEventListener('click', () => {
      if (curPath) runExport(curPath);
    });
    dialogHostEl.querySelectorAll('[data-bk-root]').forEach((btn) => {
      btn.addEventListener('click', () => loadDir(btn.getAttribute('data-bk-root')));
    });
    dialogHostEl.querySelector('#lib-bk-up')?.addEventListener('click', () => {
      if (parentPath) loadDir(parentPath);
    });
    dialogHostEl.querySelectorAll('[data-bk-dir]').forEach((btn) => {
      btn.addEventListener('click', () => loadDir(btn.getAttribute('data-bk-dir')));
    });
    dialogHostEl.querySelectorAll('[data-bk-restore]').forEach((btn) => {
      btn.addEventListener('click', () => runRestore(btn.getAttribute('data-bk-restore')));
    });
  }

  renderDialog();
  await loadDir('');
}

// ============================================================================
// 2. ESCANEAR PASTAS OU ADICIONAR LIVRO INDIVIDUAL
// ============================================================================

export async function openFoldersAndAddDialog({
  dialogHostEl,
  getSummary = () => null,
  setSummary = () => {},
  initialCategoryPath = '',
  isDestroyed = () => false,
  onClose = () => {},
  onCatalogChanged = async () => {},
  onCatalogCleared = async () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl) return;
  let roots = [];
  let dirData = null;
  let recursive = true;
  let deriveSubgroups = true;
  let defaultCategory = String(initialCategoryPath || '');
  let busy = false;
  let statusMsg = '';

  async function loadDir(targetPath = '') {
    busy = true;
    renderDialog();
    try {
      if (!roots.length) roots = await getLibraryStorageRoots();
      const startPath = targetPath || (roots[0] && roots[0].path) || '/storage/emulated/0';
      dirData = await listLibraryDirectory(startPath, 'books');
      statusMsg = '';
    } catch (err) {
      statusMsg = (err && err.message) || 'Falha ao listar pasta.';
    } finally {
      busy = false;
      if (!isDestroyed() && dialogHostEl.children.length) renderDialog();
    }
  }

  async function runScan(folderPath) {
    busy = true;
    statusMsg = 'Escaneando livros em modo somente leitura...';
    renderDialog();
    try {
      const res = await scanLibraryFolder(folderPath, {
        recursive,
        defaultCategory,
        deriveSubgroups
      });
      if (isDestroyed()) return;
      onClose();
      onToast(`Pasta escaneada: +${res.addedBooks} ${Number(res.addedBooks)===1?'novo':'novos'} livro(s) (${res.skippedExisting} já catalogado(s)).`);
      await onCatalogChanged();
    } catch (err) {
      busy = false;
      statusMsg = `Erro: ${(err && err.message) || 'Falha ao escanear pasta.'}`;
      renderDialog();
    }
  }

  function renderDialog() {
    const curSummary = getSummary();
    const curPath = (dirData && dirData.currentPath) || '';
    const parentPath = (dirData && dirData.parentPath) || '';
    const dirs = (dirData && dirData.directories) || [];
    const files = (dirData && dirData.files) || [];
    const savedFolders = (curSummary && Array.isArray(curSummary.folders)) ? curSummary.folders : [];

    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Pastas e Livros</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-dialog-body">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-scan-cat">Classificação Pessoal destino opcional (ex.: Teologia/Sistemática)</label>
              <input type="text" class="lib-search-input" id="lib-scan-cat" value="${escapeHtml(defaultCategory)}" placeholder="Deixe vazio para usar o nome das subpastas" ${busy ? 'disabled' : ''} />
            </div>

            <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
              <input type="checkbox" id="lib-scan-rec" ${recursive ? 'checked' : ''} ${busy ? 'disabled' : ''} />
              <span>Incluir subpastas</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
              <input type="checkbox" id="lib-scan-subgrp" ${deriveSubgroups ? 'checked' : ''} ${busy ? 'disabled' : ''} />
              <span>Criar grupos/subgrupos Pessoais automaticamente pelas subpastas</span>
            </label>

            ${statusMsg ? `<div class="lib-fs-path" style="color:var(--accent);font-weight:700;">${escapeHtml(statusMsg)}</div>` : ''}

            <div class="lib-toolbar-row">
              ${roots.map((r) => `
                <button type="button" class="lib-btn lib-btn--sm" data-sc-root="${escapeHtml(r.path)}" ${busy ? 'disabled' : ''}>
                  ${escapeHtml(r.name)}
                </button>
              `).join('')}
              ${parentPath && parentPath !== curPath ? `<button type="button" class="lib-btn lib-btn--sm" id="lib-sc-up" ${busy ? 'disabled' : ''}>&uarr; Subir</button>` : ''}
              ${curPath ? `<button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-sc-run" ${busy ? 'disabled' : ''}>Escanear esta pasta</button>` : ''}
            </div>

            ${curPath ? `<div class="lib-fs-path">${escapeHtml(curPath)}</div>` : ''}

            <div class="lib-fs-list">
              ${dirs.map((d) => `
                <button type="button" class="lib-fs-item" data-sc-dir="${escapeHtml(d.path)}" ${busy ? 'disabled' : ''}>
                  <span>${escapeHtml(d.name)}</span>
                  <span style="color:var(--text-muted);font-size:12px;">Abrir &rsaquo;</span>
                </button>
              `).join('')}
              ${files.map((f) => `
                <div class="lib-fs-item">
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:600;font-size:13px;word-break:break-word;">${f.kind === 'epub' ? '' : ''} ${escapeHtml(f.name)}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);">${formatBytes(f.sizeBytes)}</div>
                  </div>
                  <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" data-sc-add-file="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>Adicionar</button>
                </div>
              `).join('')}
            </div>

            ${savedFolders.length ? `
              <div class="lib-field" style="border-top:1px solid var(--border);padding-top:10px;">
                <span class="lib-field-label">Pastas autorizadas da Biblioteca (${savedFolders.length})</span>
                <p style="margin:0 0 6px;font-size:12px;color:var(--text-muted);line-height:1.4;">
                  Somente livros dentro destas pastas aparecem na Biblioteca. Adicionar ou remover arquivos nelas atualiza a Biblioteca automaticamente.
                </p>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  ${savedFolders.map((sf) => `
                    <div class="lib-fs-item">
                      <div style="min-width:0;flex:1;">
                        <div style="font-size:12.5px;font-weight:700;word-break:break-all;">
                          ${escapeHtml(sf.path)}
                          ${sf.isDefault ? ' <span style="font-size:10.5px;font-weight:700;padding:1px 6px;border-radius:999px;background:var(--accent-soft);color:var(--accent);">Pasta padrão</span>' : ''}
                        </div>
                        <div style="font-size:11.3px;color:var(--text-muted);">
                          ${sf.recursive ? 'Pasta (+ subpastas)' : 'Pasta única'} • ${(Number(sf.bookCount) || 0).toLocaleString('pt-BR')} livro(s)
                        </div>
                      </div>
                      <div style="display:inline-flex;gap:4px;">
                        <button type="button" class="lib-btn lib-btn--sm" data-sc-rescan="${escapeHtml(sf.path)}" ${busy ? 'disabled' : ''}>Reescanear</button>
                        ${!sf.isDefault ? `<button type="button" class="lib-btn lib-btn--danger lib-btn--sm" data-sc-rem-folder="${escapeHtml(sf.path)}" ${busy ? 'disabled' : ''}>&times;</button>` : ''}
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            ${(curSummary && curSummary.totalBooks > 0) ? `
              <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:flex-end;">
                <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-sc-clear-all" ${busy ? 'disabled' : ''}>Limpar catálogo inteiro</button>
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-dlg-bg' && !busy) onClose();
    });
    dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', () => {
      if (!busy) onClose();
    });
    dialogHostEl.querySelector('#lib-scan-cat')?.addEventListener('input', (ev) => {
      defaultCategory = ev.target.value || '';
    });
    dialogHostEl.querySelector('#lib-scan-rec')?.addEventListener('change', (ev) => {
      recursive = Boolean(ev.target.checked);
    });
    dialogHostEl.querySelector('#lib-scan-subgrp')?.addEventListener('change', (ev) => {
      deriveSubgroups = Boolean(ev.target.checked);
    });
    dialogHostEl.querySelectorAll('[data-sc-root]').forEach((btn) => {
      btn.addEventListener('click', () => loadDir(btn.getAttribute('data-sc-root')));
    });
    dialogHostEl.querySelector('#lib-sc-up')?.addEventListener('click', () => {
      if (parentPath) loadDir(parentPath);
    });
    dialogHostEl.querySelector('#lib-sc-run')?.addEventListener('click', () => {
      if (curPath) runScan(curPath);
    });
    dialogHostEl.querySelectorAll('[data-sc-dir]').forEach((btn) => {
      btn.addEventListener('click', () => loadDir(btn.getAttribute('data-sc-dir')));
    });
    dialogHostEl.querySelectorAll('[data-sc-add-file]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fp = btn.getAttribute('data-sc-add-file');
        if (!fp) return;
        try {
          const res = await addSingleLibraryBook(fp, { categoryPath: defaultCategory });
          onToast(`Livro adicionado: ${res.title || ''}`);
          await onCatalogChanged();
        } catch (err) {
          onToast((err && err.message) || 'Falha ao adicionar livro.');
        }
      });
    });
    dialogHostEl.querySelectorAll('[data-sc-rescan]').forEach((btn) => {
      btn.addEventListener('click', () => runScan(btn.getAttribute('data-sc-rescan')));
    });
    dialogHostEl.querySelectorAll('[data-sc-rem-folder]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.getAttribute('data-sc-rem-folder') || '';
        if (!target) return;
        try {
          const res = await removeLibraryFolder(target);
          const freshSummary = await getLibrarySummary({ force: true });
          setSummary(freshSummary);
          const removed = Number(res && res.removedBooks) || 0;
          onToast(removed > 0
            ? `Pasta removida da Biblioteca (${removed} ${Number(removed)===1?'livro':'livros'} retirado(s) do catálogo; arquivos preservados no tablet).`
            : 'Pasta removida da Biblioteca (arquivos preservados no tablet).');
          await onCatalogChanged();
          renderDialog();
        } catch (err) {
          onToast((err && err.message) || 'Não foi possível remover esta pasta.');
        }
      });
    });
    dialogHostEl.querySelector('#lib-sc-clear-all')?.addEventListener('click', async () => {
      if (!window.confirm('Limpar todo o catálogo da Biblioteca? Seus arquivos no aparelho NÃO serão apagados.')) {
        return;
      }
      await clearLibraryCatalog();
      onClose();
      onToast('Catálogo da biblioteca limpo (arquivos originais preservados).');
      await onCatalogCleared();
    });
  }

  renderDialog();
  await loadDir('');
}

// ============================================================================
// 3. CRIAR E GERENCIAR CLASSIFICAÇÃO PESSOAL
// ============================================================================

export function openCreateGroupDialog({
  dialogHostEl,
  parentPrefix = '',
  onClose = () => {},
  onGroupCreated = async () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl) return;
  const prefix = parentPrefix ? `${parentPrefix}/` : '';
  dialogHostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-dlg-bg">
      <div class="lib-dialog-sheet" style="max-width:440px;">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">${parentPrefix ? 'Novo Subgrupo Pessoal' : 'Novo Grupo Pessoal'}</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <form class="lib-dialog-body" id="lib-new-grp-form">
          <div class="lib-field">
            <label class="lib-field-label" for="lib-new-grp-inp">Caminho Pessoal (use "/" para subgrupos)</label>
            <input
              type="text"
              class="lib-search-input"
              id="lib-new-grp-inp"
              value="${escapeHtml(prefix)}"
              placeholder="Ex.: Lições/Adultos ou Secular/Ed. Vozes"
            />
          </div>
          <div class="lib-toolbar-row" style="justify-content:flex-end;">
            <button type="button" class="lib-btn" id="lib-new-grp-cancel">Cancelar</button>
            <button type="submit" class="lib-btn lib-btn--primary">Criar</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const inp = dialogHostEl.querySelector('#lib-new-grp-inp');
  inp?.focus();

  dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'lib-dlg-bg') onClose();
  });
  dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', onClose);
  dialogHostEl.querySelector('#lib-new-grp-cancel')?.addEventListener('click', onClose);

  dialogHostEl.querySelector('#lib-new-grp-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const val = inp ? inp.value.trim() : '';
    if (!val) return;
    const res = await createLibraryGroup(val);
    onClose();
    if (res && res.ok) {
      onToast(`Grupo Pessoal "${res.path}" criado.`);
      await onGroupCreated(res.path);
    }
  });
}

export function openManageGroupDialog({
  dialogHostEl,
  groupPath = '',
  onClose = () => {},
  onRequestCreateSubgroup = () => {},
  onGroupRenamed = async () => {},
  onGroupDeleted = async () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl || !groupPath) return;
  dialogHostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-dlg-bg">
      <div class="lib-dialog-sheet" style="max-width:460px;">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">Gerenciar Classificação Pessoal</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <div class="lib-dialog-body">
          <form id="lib-ren-grp-form" style="display:flex;flex-direction:column;gap:8px;">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ren-grp-inp">Renomear ou mover caminho</label>
              <input type="text" class="lib-search-input" id="lib-ren-grp-inp" value="${escapeHtml(groupPath)}" />
            </div>
            <div class="lib-toolbar-row">
              <button type="submit" class="lib-btn lib-btn--primary">Salvar nome</button>
              <button type="button" class="lib-btn lib-btn--soft" id="lib-grp-add-sub">+ Criar subgrupo dentro</button>
            </div>
          </form>

          <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <span style="font-size:12.5px;color:var(--text-muted);">Excluir o grupo mantém os livros em "Sem Pessoal".</span>
            <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-grp-del-btn">Excluir grupo</button>
          </div>
        </div>
      </div>
    </div>
  `;

  dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'lib-dlg-bg') onClose();
  });
  dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', onClose);

  dialogHostEl.querySelector('#lib-grp-add-sub')?.addEventListener('click', () => {
    onRequestCreateSubgroup(groupPath);
  });

  dialogHostEl.querySelector('#lib-ren-grp-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const inp = dialogHostEl.querySelector('#lib-ren-grp-inp');
    const nextPath = inp ? inp.value.trim() : '';
    if (!nextPath || nextPath === groupPath) {
      onClose();
      return;
    }
    const res = await renameLibraryGroup(groupPath, nextPath);
    onClose();
    if (res && res.ok) {
      onToast(`Classificação Pessoal atualizada para "${res.newPath}".`);
      await onGroupRenamed(groupPath, res.newPath);
    }
  });

  dialogHostEl.querySelector('#lib-grp-del-btn')?.addEventListener('click', async () => {
    if (!window.confirm(`Excluir o grupo Pessoal "${groupPath}" e seus subgrupos? Os arquivos dos livros não serão apagados.`)) {
      return;
    }
    await deleteLibraryGroup(groupPath);
    onClose();
    onToast('Grupo Pessoal removido.');
    await onGroupDeleted(groupPath);
  });
}

// ============================================================================
// 4. EDITAR / ORGANIZAR METADADOS DE UM LIVRO (HUMANO)
// ============================================================================

export function openEditBookDialog({
  dialogHostEl,
  book,
  allPersonalGroups = [],
  onClose = () => {},
  onSaved = async () => {},
  onRemoved = async () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl || !book) return;
  const groups = Array.isArray(allPersonalGroups) ? allPersonalGroups : [];

  dialogHostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-dlg-bg">
      <div class="lib-dialog-sheet" style="max-width:520px;">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">Organizar Livro</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <form class="lib-dialog-body" id="lib-edit-book-form">
          <div class="lib-field">
            <label class="lib-field-label" for="lib-eb-title">Título</label>
            <input type="text" class="lib-search-input" id="lib-eb-title" value="${escapeHtml(book.title || '')}" />
          </div>

          <div class="lib-field">
            <label class="lib-field-label" for="lib-eb-author">Autor</label>
            <input type="text" class="lib-search-input" id="lib-eb-author" value="${escapeHtml(book.author || '')}" placeholder="Opcional" />
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-genre">Gênero</label>
              <input type="text" class="lib-search-input" id="lib-eb-genre" value="${escapeHtml(book.bookGenre || '')}" placeholder="Ex.: Teologia Sistemática" />
            </div>
            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-subject">Assunto</label>
              <input type="text" class="lib-search-input" id="lib-eb-subject" value="${escapeHtml(book.subject || '')}" placeholder="Ex.: Cristologia; Graça" />
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 110px;gap:8px;">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-pub">Editora</label>
              <input type="text" class="lib-search-input" id="lib-eb-pub" value="${escapeHtml(book.publisher || '')}" placeholder="Opcional" />
            </div>
            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-year">Ano</label>
              <input type="number" min="0" max="2100" class="lib-search-input" id="lib-eb-year" value="${Number(book.pubYear) > 0 ? Number(book.pubYear) : ''}" placeholder="Ex.: 2021" />
            </div>
          </div>

          <div class="lib-field">
            <label class="lib-field-label" for="lib-eb-cat">Pessoal (grupos/subgrupos com "/" — intocável pela IA)</label>
            <input
              type="text"
              class="lib-search-input"
              id="lib-eb-cat"
              list="lib-eb-cat-list"
              value="${escapeHtml(book.categoryPath || '')}"
              placeholder="Ex.: Secular/Ed. Vozes ou Lições/Adultos"
            />
            <datalist id="lib-eb-cat-list">
              ${groups.map((g) => `<option value="${escapeHtml(g.path)}"></option>`).join('')}
            </datalist>
          </div>

          <div class="lib-toolbar-row">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
              <input type="checkbox" id="lib-eb-pin" ${book.isPinned ? 'checked' : ''} />
              <span>Fixar no topo (Pin)</span>
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
              <input type="checkbox" id="lib-eb-fav" ${book.isFavorite ? 'checked' : ''} />
              <span>Favorito ★</span>
            </label>
          </div>

          <div class="lib-fs-path">${escapeHtml(book.path || '')}</div>

          <div class="lib-toolbar-row" style="justify-content:space-between;border-top:1px solid var(--border);padding-top:10px;">
            <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-eb-remove">Remover do catálogo</button>
            <div style="display:inline-flex;gap:6px;">
              <button type="button" class="lib-btn" id="lib-eb-cancel">Cancelar</button>
              <button type="submit" class="lib-btn lib-btn--primary">Salvar</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;

  dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'lib-dlg-bg') onClose();
  });
  dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', onClose);
  dialogHostEl.querySelector('#lib-eb-cancel')?.addEventListener('click', onClose);

  dialogHostEl.querySelector('#lib-edit-book-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const title = (dialogHostEl.querySelector('#lib-eb-title')?.value || '').trim();
    const author = (dialogHostEl.querySelector('#lib-eb-author')?.value || '').trim();
    const bookGenre = (dialogHostEl.querySelector('#lib-eb-genre')?.value || '').trim();
    const subject = (dialogHostEl.querySelector('#lib-eb-subject')?.value || '').trim();
    const publisher = (dialogHostEl.querySelector('#lib-eb-pub')?.value || '').trim();
    const pubYear = Number(dialogHostEl.querySelector('#lib-eb-year')?.value) || 0;
    const categoryPath = (dialogHostEl.querySelector('#lib-eb-cat')?.value || '').trim();
    const isFavorite = Boolean(dialogHostEl.querySelector('#lib-eb-fav')?.checked);
    const isPinned = Boolean(dialogHostEl.querySelector('#lib-eb-pin')?.checked);

    const finalTitle = title || book.title;
    const touchedMeta =
      finalTitle !== (book.title || '') ||
      author !== (book.author || '') ||
      bookGenre !== (book.bookGenre || '') ||
      subject !== (book.subject || '') ||
      publisher !== (book.publisher || '') ||
      pubYear !== (Number(book.pubYear) || 0) ||
      categoryPath !== (book.categoryPath || '');

    const patch = {
      title: finalTitle,
      author,
      bookGenre,
      subject,
      publisher,
      pubYear,
      categoryPath,
      isFavorite,
      isPinned,
      ...(touchedMeta ? { metaSource: 'human', metaAiNote: '' } : {})
    };

    await updateLibraryBookMeta(book.id, patch);
    onClose();
    onToast('Organização do livro atualizada.');
    await onSaved(patch);
  });

  dialogHostEl.querySelector('#lib-eb-remove')?.addEventListener('click', async () => {
    if (!window.confirm(`Remover "${book.title}" da Biblioteca? O arquivo original no aparelho NÃO será apagado.`)) {
      return;
    }
    await removeLibraryBook(book.id);
    onClose();
    onToast('Livro removido do catálogo (arquivo original preservado).');
    await onRemoved(book);
  });
}

// FIM library-dialogs.js
