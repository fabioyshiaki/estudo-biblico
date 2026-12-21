/**
 * Operações do Explorador de arquivos (lote A25f): prévias visíveis,
 * copiar/mover/excluir com confirmação, propriedades e categoria,
 * extraídos de tools-file-explorer.js com corpos idênticos. O estado
 * compartilhado entra pelo objeto `host`. Guardas de somente leitura
 * dos originais preservadas.
 * Entrada: host do explorador. Saída: operações de arquivo.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { assignPersonalCategoryToPaths, getPersonalCategoriesForPaths, notifyExplorerTransferForLibrary, syncLibraryCatalogChanges } from '../formats/library-service.js';
import { previewCache, requestDocumentPreview } from './tools-file-explorer-previews.js';

export function createFileExplorerOperations(host) {
  function scheduleVisiblePreviews(paneId) {
    const pane = host.panes[paneId];
    if (!pane || host.destroyed || !nativeBridge.isFileManagerSupported()) return;
    const docEntries = host.getFilteredEntries(pane)
      .filter((e) => !e.isDirectory && (e.isPdf || e.isEpub))
      .slice(0, 48);

    let idx = 0;
    const runNext = () => {
      if (host.destroyed || idx >= docEntries.length) return;
      const entry = docEntries[idx++];
      const cacheKey = `${entry.path}::260`;
      if (previewCache.has(cacheKey)) {
        runNext();
        return;
      }
      requestDocumentPreview(entry.path, 260).then((prev) => {
        if (host.destroyed) return;
        if (prev && prev.ok) {
          updatePreviewDomForPath(entry.path, prev);
        }
        window.setTimeout(runNext, 20);
      });
    };
    runNext();
  }

  function updatePreviewDomForPath(filePath, prev) {
    if (!host.hostEl || !prev) return;
    const escapedAttr = filePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    host.hostEl.querySelectorAll(`[data-tfm-prev-path="${escapedAttr}"]`).forEach((box) => {
      if (prev.coverDataUrl) {
        const existingImg = box.querySelector('img');
        if (existingImg) {
          existingImg.src = prev.coverDataUrl;
        } else {
          const extPill = box.querySelector('.tfm-card-ext-pill');
          const pillHtml = extPill ? extPill.outerHTML : '';
          const checkWrap = box.querySelector('.tfm-card-check-wrap');
          const checkHtml = checkWrap ? checkWrap.outerHTML : '';
          box.innerHTML = `<img src="${prev.coverDataUrl}" alt="" loading="lazy" decoding="async" />${pillHtml}${checkHtml}`;
        }
      }
    });
    host.hostEl.querySelectorAll(`[data-tfm-meta-path="${escapedAttr}"]`).forEach((el) => {
      const parts = [];
      if (prev.author) parts.push(prev.author);
      if (prev.pageCount > 0) parts.push(`${prev.pageCount} pág.`);
      parts.push(host.formatBytes(prev.sizeBytes));
      el.textContent = parts.join(' • ');
    });
    host.hostEl.querySelectorAll(`[data-tfm-title-path="${escapedAttr}"]`).forEach((el) => {
      if (prev.title) el.textContent = prev.title;
    });
  }

  async function runTransfer(mode, paths, destPath) {
    const list = (Array.isArray(paths) ? paths : []).filter(Boolean);
    const cleanDest = host.normalizePath(destPath);
    if (!list.length || !cleanDest) return;

    host.busyMessage = mode === 'move' ? 'Movendo itens...' : 'Copiando itens...';
    host.clearDeleteArm();
    host.render();

    try {
      const res = mode === 'move'
        ? await nativeBridge.fmMove(list, cleanDest, false)
        : await nativeBridge.fmCopy(list, cleanDest, false);
      if (host.destroyed) return;

      const transferred = Array.isArray(res && res.transferred) ? res.transferred : [];
      if (transferred.length > 0) {
        for (const tr of transferred) {
          const cat = host.personalCatMap.get(tr.fromPath);
          if (cat) {
            host.personalCatMap.set(tr.toPath, cat);
            if (mode === 'move') host.personalCatMap.delete(tr.fromPath);
          }
        }
        await notifyExplorerTransferForLibrary(transferred, mode === 'copy');
        syncLibraryCatalogChanges({ silent: true, force: true }).catch(() => {});
      }

      const count = mode === 'move'
        ? Number(res && res.movedCount) || 0
        : Number(res && res.copiedCount) || 0;
      const failed = Number(res && res.failedCount) || 0;
      const errs = Array.isArray(res && res.errors) ? res.errors : [];

      if (failed > 0 && errs.length) {
        host.notify(`${count} ${Number(count)===1?'concluído':'concluídos'}, ${failed} ${Number(failed)===1?'erro':'erros'}: ${errs[0]}`);
      } else {
        host.notify(
          mode === 'move'
            ? count === 1 ? '1 item movido com sucesso.' : `${count} itens movidos com sucesso.`
            : count === 1 ? '1 item copiado com sucesso.' : `${count} itens copiados com sucesso.`
        );
      }

      if (mode === 'move' && host.clipboard && host.clipboard.mode === 'cut') {
        host.clipboard = null;
      }
      host.panes.left.selected.clear();
      host.panes.right.selected.clear();
    } catch (err) {
      host.notify((err && err.message) || `Erro ao ${mode === 'move' ? 'mover' : 'copiar'} itens.`);
    } finally {
      host.busyMessage = '';
      if (!host.destroyed) {
        host.reloadBothPanes();
      }
    }
  }

  function runDeleteSelected() {
    const activePane = host.panes[host.activePaneId];
    const paths = Array.from(activePane.selected);
    if (!paths.length) return;
    host.inlineDialog = {
      kind: 'confirm-delete',
      paths,
      items: host.describeSelectedItems(activePane, paths)
    };
    host.render();
  }

  function requestMoveWithConfirmation(paths, destPath) {
    const activePane = host.panes[host.activePaneId];
    const cleanDest = host.normalizePath(destPath);
    if (!paths.length || !cleanDest) return;
    host.inlineDialog = {
      kind: 'confirm-move',
      paths: [...paths],
      destPath: cleanDest,
      destName: cleanDest.split('/').filter(Boolean).pop() || cleanDest,
      items: host.describeSelectedItems(activePane, paths)
    };
    host.render();
  }

  async function executeDeleteConfirmed(paths) {
    const activePane = host.panes[host.activePaneId];
    host.busyMessage = 'Apagando itens...';
    host.render();
    try {
      const res = await nativeBridge.fmDelete(paths);
      if (host.destroyed) return;
      const deleted = Number(res && res.deletedCount) || 0;
      const failed = Number(res && res.failedCount) || 0;
      const errs = Array.isArray(res && res.errors) ? res.errors : [];
      host.notify(
        failed > 0
          ? `${deleted} ${Number(deleted)===1?'apagado':'apagados'}, ${failed} ${Number(failed)===1?'falha':'falhas'}${errs.length ? `: ${errs[0]}` : '.'}`
          : deleted === 1 ? '1 item apagado.' : `${deleted} itens apagados.`
      );
      activePane.selected.clear();
      syncLibraryCatalogChanges({ silent: true, force: true }).catch(() => {});
    } catch (err) {
      host.notify((err && err.message) || 'Erro ao apagar itens.');
    } finally {
      host.busyMessage = '';
      if (!host.destroyed) {
        host.reloadBothPanes();
      }
    }
  }

  async function openPropertiesDialog(targetPath) {
    if (!targetPath) return;
    host.busyMessage = 'Lendo propriedades...';
    host.render();
    try {
      const data = await nativeBridge.fmGetProperties(targetPath);
      if (host.destroyed) return;
      host.inlineDialog = { kind: 'props', data: data || {} };
    } catch (err) {
      host.notify((err && err.message) || 'Não foi possível ler informações do item.');
    } finally {
      host.busyMessage = '';
      if (!host.destroyed) host.render();
    }
  }

  async function openCategoryDialog(filePaths) {
    if (!filePaths.length) return;
    const initialShared = filePaths.map((p) => host.personalCatMap.get(p) || '');
    const first = initialShared[0] || '';
    const allSame = initialShared.every((c) => c === first);

    host.inlineDialog = {
      kind: 'category',
      paths: filePaths,
      value: allSame ? first : '',
      savedCategories: [],
      loading: true
    };
    host.render();

    try {
      const res = await getPersonalCategoriesForPaths(filePaths);
      if (host.destroyed || !host.inlineDialog || host.inlineDialog.kind !== 'category') return;
      host.inlineDialog.savedCategories = Array.isArray(res && res.groups) ? res.groups : [];
      if (!host.inlineDialog.value && res && res.categoriesByPath) {
        const vals = filePaths.map((p) => res.categoriesByPath[p] || '');
        if (vals[0] && vals.every((v) => v === vals[0])) {
          host.inlineDialog.value = vals[0];
        }
      }
      host.inlineDialog.loading = false;
      host.render();
      window.requestAnimationFrame(() => {
        const inp = host.hostEl?.querySelector('#tfm-dlg-input');
        if (inp) {
          inp.focus();
          const len = inp.value.length;
          try { inp.setSelectionRange(len, len); } catch (_) {}
        }
      });
    } catch (_) {
      if (host.destroyed || !host.inlineDialog || host.inlineDialog.kind !== 'category') return;
      host.inlineDialog.loading = false;
      host.render();
    }
  }

  async function submitInlineDialog() {
    if (!host.inlineDialog) return;
    const inp = host.hostEl ? host.hostEl.querySelector('#tfm-dlg-input') : null;
    const val = String((inp && inp.value) || '').trim();
    const dlg = host.inlineDialog;

    if (dlg.kind === 'mkdir') {
      if (!val) {
        host.notify('Digite o nome da nova pasta.');
        return;
      }
      host.inlineDialog = null;
      host.busyMessage = 'Criando pasta...';
      host.render();
      try {
        await nativeBridge.fmCreateFolder(host.panes[host.activePaneId].path, val);
        host.notify(`Pasta "${val}" criada.`);
      } catch (err) {
        host.notify((err && err.message) || 'Erro ao criar pasta.');
      } finally {
        host.busyMessage = '';
        if (!host.destroyed) host.reloadBothPanes();
      }
      return;
    }

    if (dlg.kind === 'rename') {
      if (!val || val === dlg.originalName) {
        host.inlineDialog = null;
        host.render();
        return;
      }
      host.inlineDialog = null;
      host.busyMessage = 'Renomeando...';
      host.render();
      try {
        const res = await nativeBridge.fmRename(dlg.targetPath, val);
        if (res && res.toPath) {
          const prevCat = host.personalCatMap.get(dlg.targetPath);
          if (prevCat) {
            host.personalCatMap.set(res.toPath, prevCat);
            host.personalCatMap.delete(dlg.targetPath);
          }
          await notifyExplorerTransferForLibrary([{ fromPath: dlg.targetPath, toPath: res.toPath }], false);
          syncLibraryCatalogChanges({ silent: true, force: true }).catch(() => {});
        }
        host.notify(`Renomeado para "${val}".`);
      } catch (err) {
        host.notify((err && err.message) || 'Erro ao renomear item.');
      } finally {
        host.busyMessage = '';
        if (!host.destroyed) host.reloadBothPanes();
      }
      return;
    }

    if (dlg.kind === 'confirm-delete') {
      host.inlineDialog = null;
      executeDeleteConfirmed(Array.isArray(dlg.paths) ? dlg.paths : []);
      return;
    }

    if (dlg.kind === 'confirm-move') {
      host.inlineDialog = null;
      runTransfer('move', Array.isArray(dlg.paths) ? dlg.paths : [], dlg.destPath);
      return;
    }

    if (dlg.kind === 'category') {
      const targetPaths = Array.isArray(dlg.paths) ? dlg.paths : [];
      host.inlineDialog = null;
      host.busyMessage = 'Salvando categoria pessoal...';
      host.render();
      try {
        const res = await assignPersonalCategoryToPaths(targetPaths, val);
        const savedCat = String((res && res.categoryPath !== undefined ? res.categoryPath : val) || '').trim();
        for (const p of targetPaths) {
          if (savedCat) host.personalCatMap.set(p, savedCat);
          else host.personalCatMap.delete(p);
        }
        host.notify(
          savedCat
            ? `Categoria pessoal "${savedCat}" salva em ${targetPaths.length} ${Number(targetPaths.length)===1?'arquivo':'arquivos'}. Seleção mantida para mover.`
            : `Categoria pessoal removida de ${targetPaths.length} ${Number(targetPaths.length)===1?'arquivo':'arquivos'}. Seleção mantida.`
        );
      } catch (err) {
        host.notify((err && err.message) || 'Erro ao salvar categoria pessoal.');
      } finally {
        host.busyMessage = '';
        // Mantém os arquivos selecionados prontos para serem movidos
        if (!host.destroyed) host.render();
      }
    }
  }

  return { scheduleVisiblePreviews, updatePreviewDomForPath, runTransfer, runDeleteSelected, requestMoveWithConfirmation, executeDeleteConfirmed, openPropertiesDialog, openCategoryDialog, submitInlineDialog };
}
