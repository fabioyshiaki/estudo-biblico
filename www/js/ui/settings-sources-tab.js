/**
 * Aba "Fontes" de Configurações.
 * Gerencia permissões de armazenamento Android, navegador manual somente leitura
 * (.bbl, .cmt, .dct, peopledata), pasta de Mapas/Fotos (.bok.mybible),
 * reverificação de fontes autorizadas e reindexação rápida de busca.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  resolvePeopleDbPath,
  setPeopleDbPath,
  clearPeopleCache
} from '../formats/people-service.js';
import {
  isMapReaderAvailable,
  getMapDirectory,
  pickMapDirectory,
  setMapDirectory,
  clearMapServiceCache
} from '../formats/map-service.js';
import {
  isLibraryReaderAvailable,
  getLibrarySummary,
  getLibraryStorageRoots,
  listLibraryDirectory,
  scanLibraryFolder,
  removeLibraryFolder,
  syncLibraryCatalogChanges,
  restoreExcludedLibraryBooks
} from '../formats/library-service.js';
import { runDownloadInboxCheck } from './inbox-organizer-modal.js';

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

function shortFileName(filePath) {
  const raw = String(filePath || '').trim();
  if (!raw) return '';
  const parts = raw.split(/[\\/]/);
  return parts[parts.length - 1] || raw;
}

function getKindMeta(kind) {
  if (kind === 'library') {
    return {
      resourceKind: 'library',
      formatId: 'library_books',
      extLabel: 'PDF / EPUB',
      pluralLabel: 'Livro(s)',
      browserTitle: 'Navegador manual (Fontes da Biblioteca — PDF e EPUB)',
      iconChar: ''
    };
  }
  if (kind === 'people') {
    return {
      resourceKind: 'people',
      formatId: 'people_db',
      extLabel: 'peopledata.mybible',
      pluralLabel: 'Banco de Pessoas',
      browserTitle: 'Navegador manual (Pessoas e Genealogia — peopledata.mybible)',
      iconChar: ''
    };
  }
  if (kind === 'application') {
    return {
      resourceKind: 'application',
      formatId: 'eb_app',
      extLabel: '.ebapp',
      pluralLabel: 'Aplicação(ões)',
      browserTitle: 'Navegador manual (Módulos de Aplicações .ebapp)',
      iconChar: ''
    };
  }
  if (kind === 'dictionary') {
    return {
      resourceKind: 'dictionary',
      formatId: 'mysword_dct',
      extLabel: '.dct.mybible',
      pluralLabel: 'Dicionário(s)',
      browserTitle: 'Navegador manual (Dicionários MySword .dct.mybible)',
      iconChar: ''
    };
  }
  if (kind === 'commentary') {
    return {
      resourceKind: 'commentary',
      formatId: 'mysword_cmt',
      extLabel: '.cmt.mybible',
      pluralLabel: 'Comentário(s)',
      browserTitle: 'Navegador manual (Comentários MySword .cmt.mybible)',
      iconChar: ''
    };
  }
  return {
    resourceKind: 'bible',
    formatId: 'mysword_bbl',
    extLabel: '.bbl.mybible',
    pluralLabel: 'Bíblia(s)',
    browserTitle: 'Navegador manual (Bíblias MySword .bbl.mybible)',
    iconChar: ''
  };
}

function resolveInitialKind(initialKind) {
  if (
    initialKind === 'library' ||
    initialKind === 'people' ||
    initialKind === 'dictionary' ||
    initialKind === 'application' ||
    initialKind === 'commentary' ||
    initialKind === 'bible'
  ) {
    return initialKind;
  }
  const activeMode = store.getActiveMode();
  if (activeMode === 'dictionary' || activeMode === 'commentary') {
    return activeMode;
  }
  return 'bible';
}

export function createSourcesSettingsTab({
  modal,
  initialKind = null,
  isModalOpen,
  isTabActive
}) {
  let browserKind = resolveInitialKind(initialKind);
  let browserOpen = false;
  let browserRoots = [];
  let browserDir = null;
  let recursiveFlag = false;
  let busy = false;
  let reindexing = false;

  let mapDirPath = '';
  let mapDirLoaded = false;
  let peopleDbPath = resolvePeopleDbPath();
  let libSummary = null;
  let libSummaryLoaded = false;
  let libDeriveSubgroups = true;

  async function ensureMapDirLoaded() {
    if (mapDirLoaded || !isMapReaderAvailable()) return;
    mapDirLoaded = true;
    try {
      const info = await getMapDirectory();
      if (!isModalOpen()) return;
      mapDirPath = (info && info.path) || '';
      if (isTabActive('sources') && !browserOpen) {
        render();
      }
    } catch (err) {
      mapDirPath = '';
    }
  }

  async function ensureLibSummaryLoaded(force = false) {
    if ((!force && libSummaryLoaded) || !isLibraryReaderAvailable()) return;
    libSummaryLoaded = true;
    try {
      const sum = await getLibrarySummary({ force });
      if (!isModalOpen()) return;
      libSummary = sum || null;
      if (isTabActive('sources') && !browserOpen) {
        render();
      }
    } catch (err) {
      // ignora se sem permissão ainda
    }
  }

  async function openBrowserAt(path, forcedKind = null) {
    if (forcedKind) {
      browserKind = forcedKind;
      if (forcedKind === 'library') {
        recursiveFlag = true;
      }
    }
    const meta = getKindMeta(browserKind);
    busy = true;
    if (isModalOpen() && isTabActive('sources')) render();
    try {
      if (browserKind === 'library') {
        const roots = await getLibraryStorageRoots();
        browserRoots = Array.isArray(roots) ? roots : [];
        const targetPath = path || (browserRoots[0] && browserRoots[0].path) || '/storage/emulated/0';
        browserDir = await listLibraryDirectory(targetPath, 'books');
      } else {
        if (!browserRoots.length) {
          const resRoots = await nativeBridge.getStorageRoots();
          browserRoots = Array.isArray(resRoots && resRoots.roots) ? resRoots.roots : [];
        }
        const targetPath = path || (browserRoots[0] && browserRoots[0].path) || '/storage/emulated/0';
        if (browserKind === 'people' && typeof nativeBridge.listPeopleDirectory === 'function') {
          browserDir = await nativeBridge.listPeopleDirectory(targetPath);
        } else {
          browserDir = await nativeBridge.listDirectory(targetPath, meta.formatId);
        }
      }
      browserOpen = true;
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, err.message || 'Não foi possível abrir a pasta.');
    } finally {
      busy = false;
      if (isModalOpen() && isTabActive('sources')) render();
    }
  }

  async function authorizeSource(path, mode) {
    const meta = getKindMeta(browserKind);
    busy = true;
    if (isModalOpen() && isTabActive('sources')) render();
    try {
      if (browserKind === 'library') {
        const res = await scanLibraryFolder(path, {
          recursive: recursiveFlag,
          defaultCategory: '',
          deriveSubgroups: libDeriveSubgroups
        });
        libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
        const added = Number(res && res.addedBooks) || 0;
        const skipped = Number(res && res.skippedExisting) || 0;
        eventBus.emit(
          EVENTS.TOAST,
          added > 0
            ? `Pasta autorizada na Biblioteca: +${added} livro(s) adicionado(s).`
            : (skipped > 0
              ? `Pasta da Biblioteca sincronizada (${skipped} livro(s) já catalogado(s)).`
              : 'Pasta autorizada na Biblioteca (novos PDF/EPUB colocados nela aparecerão automaticamente).')
        );
        browserOpen = false;
        return;
      }

      if (browserKind === 'people') {
        const res = await nativeBridge.setPeopleDb(path);
        const finalPath = (res && res.path) || path;
        peopleDbPath = finalPath;
        setPeopleDbPath(finalPath);
        clearPeopleCache();
        eventBus.emit(EVENTS.SOURCES_UPDATED);

        const pCount = Number(res && res.peopleCount) || 0;
        const tCount = Number(res && res.treesCount) || 0;
        const statsMsg = pCount > 0 ? ` (${pCount} pessoas • ${tCount} árvores)` : '';
        eventBus.emit(EVENTS.TOAST, `Banco de pessoas ativado em modo somente leitura${statsMsg}.`);
        browserOpen = false;
        return;
      }

      const res = await nativeBridge.addSource({
        path,
        mode,
        recursive: mode === 'folder' ? recursiveFlag : false,
        resourceKind: meta.resourceKind,
        formatId: meta.formatId
      });
      store.clearStructureCache();
      store.setSourcesAndModules(res.sources, res.modules);
      const count = Number(res.addedCount) || 0;
      eventBus.emit(EVENTS.TOAST, count > 0
        ? `${count} ${meta.pluralLabel} autorizado(s) em modo somente leitura.`
        : `Fonte salva, mas nenhum ${meta.extLabel} válido foi encontrado nela.`);
      browserOpen = false;
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, err.message || 'Falha ao adicionar fonte.');
    } finally {
      busy = false;
      if (isModalOpen() && isTabActive('sources')) render();
    }
  }

  function syncNativePeopleDb() {
    if (typeof nativeBridge.getPeopleDb !== 'function') return;
    nativeBridge.getPeopleDb()
      .then((res) => {
        if (!isModalOpen()) return;
        const nativePath = (res && res.exists && res.path) ? String(res.path).trim() : '';
        if (nativePath && nativePath !== peopleDbPath) {
          peopleDbPath = nativePath;
          setPeopleDbPath(nativePath);
          if (isTabActive('sources') && !browserOpen) {
            render();
          }
        }
      })
      .catch(() => {});
  }

  function render() {
    ensureMapDirLoaded();
    ensureLibSummaryLoaded(false);

    const state = store.getState();
    const isNative = nativeBridge.isNative();
    const hasLib = isLibraryReaderAvailable();
    const meta = getKindMeta(browserKind);
    const isPeopleBrowser = browserKind === 'people';
    const isLibraryBrowser = browserKind === 'library';
    const parts = [];

    if (isNative && !state.hasStoragePermission) {
      parts.push(`
        <div class="settings-card">
          <div class="row-title">Permissão de acesso aos arquivos</div>
          <p class="row-sub" style="margin: 6px 0 12px;">
            Necessária apenas para abrir suas Bíblias, Comentários, Dicionários, Biblioteca, Mapas e banco de Pessoas diretamente em modo somente leitura, sem duplicar arquivos.
          </p>
          <div class="browser-actions">
            <button type="button" class="primary-btn" id="btn-req-perm">Conceder permissão</button>
            <button type="button" class="secondary-btn" id="btn-recheck-perm">Verificar agora</button>
          </div>
        </div>
      `);
    }

    parts.push(`
      <div class="settings-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <div class="row-title">Pasta Download do aplicativo</div>
          <div class="row-sub">EstudoBiblico/Download — o aplicativo só pega arquivos desta pasta (não usa o Downloads do Android) e organiza novos módulos, livros e arquivos automaticamente.</div>
        </div>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="primary-btn" id="cfg-btn-check-inbox">Verificar pasta</button>
          <button type="button" class="secondary-btn" id="cfg-btn-open-workspace">Abrir pasta</button>
        </div>
      </div>
    `);

    parts.push(`
      <div class="settings-card">
        <div class="row-title">Fontes autorizadas (Lista Branca)</div>
        <p class="row-sub" style="margin: 4px 0 12px;">
          O aplicativo lê apenas arquivos e pastas listados abaixo. Nenhum arquivo original é alterado.
        </p>
        <div class="browser-actions">
          <button type="button" class="${browserOpen && browserKind === 'bible' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-bibles" ${busy ? 'disabled' : ''}>
            + Bíblias (.bbl)
          </button>
          <button type="button" class="${browserOpen && browserKind === 'commentary' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-cmts" ${busy ? 'disabled' : ''}>
            + Comentários (.cmt)
          </button>
          <button type="button" class="${browserOpen && browserKind === 'dictionary' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-dicts" ${busy ? 'disabled' : ''}>
            + Dicionários (.dct)
          </button>
          ${hasLib ? `
            <button type="button" class="${browserOpen && browserKind === 'library' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-library" ${busy ? 'disabled' : ''}>
              + Biblioteca (PDF/EPUB)
            </button>
          ` : ''}
          <button type="button" class="${browserOpen && browserKind === 'application' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-apps" ${busy ? 'disabled' : ''}>
            + Aplicações (.ebapp)
          </button>
          <button type="button" class="${browserOpen && browserKind === 'people' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-people" ${busy ? 'disabled' : ''}>
            + Pessoas (peopledata)
          </button>
          ${browserOpen ? `<button type="button" class="secondary-btn" id="btn-close-browser" ${busy ? 'disabled' : ''}>Fechar</button>` : ''}
          ${(state.sources.length || hasLib) ? `<button type="button" class="secondary-btn" id="btn-refresh-sources" ${busy ? 'disabled' : ''}>Reverificar</button>` : ''}
          ${isNative ? `<button type="button" class="secondary-btn" id="btn-reindex-search" ${reindexing ? 'disabled' : ''}>${reindexing ? 'Reindexando...' : 'Reindexar busca'}</button>` : ''}
        </div>
      </div>
    `);

    if (browserOpen) {
      const rootBtns = browserRoots.map((r) => `
        <button type="button" class="secondary-btn" data-root-path="${escapeHtml(r.path)}">
          ${escapeHtml(r.name)}
        </button>
      `).join('');

      const dirsHtml = (browserDir && browserDir.directories || []).map((d) => `
        <button type="button" class="browser-item" data-open-dir="${escapeHtml(d.path)}">
          <span class="row-main">
            <span class="row-title">${escapeHtml(d.name)}</span>
          </span>
          <span class="row-sub">Abrir &rsaquo;</span>
        </button>
      `).join('');

      const filesHtml = (browserDir && browserDir.files || []).map((f) => `
        <div class="browser-item">
          <div class="row-main">
            <div class="row-title">${meta.iconChar} ${escapeHtml(f.name)}</div>
            <div class="row-sub">${formatBytes(f.sizeBytes)} • Somente leitura</div>
          </div>
          ${!isLibraryBrowser ? `
            <button type="button" class="primary-btn" data-add-file="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>
              ${isPeopleBrowser ? 'Selecionar' : 'Adicionar'}
            </button>
          ` : '<span class="row-sub">Livro nesta pasta</span>'}
        </div>
      `).join('');

      const curPath = (browserDir && browserDir.currentPath) || '';
      const parentPath = (browserDir && browserDir.parentPath) || '';

      parts.push(`
        <div class="settings-card">
          <div class="section-label">${escapeHtml(meta.browserTitle)}</div>
          <div class="browser-roots">${rootBtns}</div>
          <div class="browser-path">${escapeHtml(curPath)}</div>
          ${!isPeopleBrowser ? `
            <label class="browser-check">
              <input type="checkbox" id="chk-recursive" ${recursiveFlag ? 'checked' : ''} />
              <span>Incluir subpastas ao autorizar a pasta inteira</span>
            </label>
          ` : ''}
          ${isLibraryBrowser ? `
            <label class="browser-check">
              <input type="checkbox" id="chk-lib-subgroups" ${libDeriveSubgroups ? 'checked' : ''} />
              <span>Criar grupos Pessoais automaticamente a partir das subpastas</span>
            </label>
          ` : ''}
          <div class="browser-actions">
            ${parentPath && parentPath !== curPath ? `<button type="button" class="secondary-btn" id="btn-dir-up">&uarr; Subir pasta</button>` : ''}
            ${!isPeopleBrowser ? `
              <button type="button" class="primary-btn" id="btn-add-folder" ${busy ? 'disabled' : ''}>
                ${isLibraryBrowser ? 'Autorizar esta pasta na Biblioteca' : 'Autorizar esta pasta'}
              </button>
            ` : ''}
          </div>
          ${busy ? '<p class="row-sub">Carregando...</p>' : ''}
          <div class="browser-list">
            ${dirsHtml}
            ${filesHtml}
            ${!dirsHtml && !filesHtml && !busy ? `<p class="row-sub">Nenhuma subpasta ou arquivo ${escapeHtml(meta.extLabel)} neste diretório.</p>` : ''}
          </div>
        </div>
      `);
    }

    if (isMapReaderAvailable()) {
      parts.push(`
        <div class="settings-card">
          <div class="row-title">Pasta de Mapas e Fotos (.bok.mybible)</div>
          <p class="row-sub" style="margin: 4px 0 10px;">
            Usada por Mapas e Atlas e pelas coleções locais de Fotos e Ilustrações.
          </p>
          <form id="cfg-map-dir-form" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input
              type="text"
              class="cfg-input"
              id="cfg-map-dir-input"
              value="${escapeHtml(mapDirPath)}"
              placeholder="/storage/emulated/0/mysword/books"
              autocomplete="off"
              spellcheck="false"
              style="flex:1;min-width:200px;"
            />
            <button type="button" class="primary-btn" id="btn-cfg-pick-map-dir">Escolher pasta</button>
            <button type="submit" class="secondary-btn">Salvar</button>
          </form>
        </div>
      `);
    }

    if (hasLib) {
      const libFolders = (libSummary && Array.isArray(libSummary.folders)) ? libSummary.folders : [];
      const excludedCount = Number(libSummary && libSummary.excludedCount) || 0;
      const defaultLibPath = (libSummary && libSummary.defaultFolderPath) || '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
      const displayFolders = libFolders.length
        ? libFolders
        : [{ path: defaultLibPath, recursive: true, isDefault: true, bookCount: Number(libSummary && libSummary.totalBooks) || 0 }];

      const libFoldersHtml = displayFolders.map((lf) => {
        const folderName = shortFileName(lf.path) || lf.path;
        const countNum = Number(lf.bookCount) || 0;
        return `
          <div class="source-card">
            <div class="row-main">
              <div class="row-title">
                ${escapeHtml(lf.isDefault ? 'EstudoBiblico/Modulos/Biblioteca' : folderName)}
                ${lf.isDefault ? '<span style="margin-left:6px;font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:var(--accent-soft);color:var(--accent);">Pasta padrão</span>' : ''}
              </div>
              <div class="row-sub">
                ${lf.recursive ? 'Pasta (+ subpastas)' : 'Pasta única'} • ${countNum.toLocaleString('pt-BR')} livro(s)
              </div>
              <div class="row-file">${escapeHtml(lf.path)}</div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0;align-items:center;">
              <button type="button" class="secondary-btn" data-rescan-lib-folder="${escapeHtml(lf.path)}" data-rescan-lib-rec="${lf.recursive ? '1' : '0'}" ${busy ? 'disabled' : ''}>
                Reescanear
              </button>
              ${!lf.isDefault ? `
                <button type="button" class="danger-btn" data-remove-lib-folder="${escapeHtml(lf.path)}" ${busy ? 'disabled' : ''}>
                  Remover
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');

      parts.push(`
        <div class="section-label">Fontes da Biblioteca (${displayFolders.length})</div>
        <p class="row-sub" style="margin: 0 0 8px;">
          Somente livros dentro destas pastas aparecem na Biblioteca. Colocar ou retirar arquivos nelas atualiza a Biblioteca automaticamente.
        </p>
        <div class="source-list" style="margin-bottom: 12px;">
          ${libFoldersHtml}
          ${excludedCount > 0 ? `
            <div class="source-card">
              <div class="row-main">
                <div class="row-title">Livros removidos da Biblioteca (${excludedCount.toLocaleString('pt-BR')})</div>
                <div class="row-sub">Os arquivos continuam preservados no tablet e não voltam automaticamente.</div>
              </div>
              <button type="button" class="secondary-btn" id="btn-restore-lib-excluded" ${busy ? 'disabled' : ''}>
                Restaurar
              </button>
            </div>
          ` : ''}
        </div>
      `);
    }

    if (peopleDbPath) {
      parts.push(`
        <div class="section-label">Pessoas e Genealogia</div>
        <div class="source-list" style="margin-bottom: 12px;">
          <div class="source-card">
            <div class="row-main">
              <div class="row-title">${escapeHtml(shortFileName(peopleDbPath))}</div>
              <div class="row-sub">Arquivo único • Marca pessoas no final dos versículos e exibe árvore genealógica</div>
              <div class="row-file">${escapeHtml(peopleDbPath)}</div>
            </div>
            <button type="button" class="danger-btn" id="btn-remove-people-db" ${busy ? 'disabled' : ''}>
              Remover
            </button>
          </div>
        </div>
      `);
    }

    if (state.sources.length) {
      const listHtml = state.sources.map((s) => {
        const unitLabel = s.resourceKind === 'application'
          ? 'Aplicação(ões)'
          : (s.resourceKind === 'dictionary'
          ? 'Dicionário(s)'
          : (s.resourceKind === 'commentary'
            ? 'Comentário(s)'
            : (s.resourceKind === 'mixed' ? 'Módulo(s)' : 'Bíblia(s)')));
        return `
          <div class="source-card">
            <div class="row-main">
              <div class="row-title">${escapeHtml(s.label)}</div>
              <div class="row-sub">
                ${s.sourceMode === 'folder' ? (s.recursive ? 'Pasta (+ subpastas)' : 'Pasta única') : 'Arquivo único'}
                • ${s.moduleCount} ${unitLabel}
              </div>
              <div class="row-file">${escapeHtml(s.path)}</div>
            </div>
            <button type="button" class="danger-btn" data-remove-source="${s.id}" ${busy ? 'disabled' : ''}>
              Remover
            </button>
          </div>
        `;
      }).join('');
      parts.push(`<div class="section-label">Fontes ativas (${state.sources.length})</div><div class="source-list">${listHtml}</div>`);
    } else if (!peopleDbPath && !hasLib) {
      parts.push('<p class="row-sub">Nenhuma fonte adicionada ainda.</p>');
    }

    modal.body.innerHTML = parts.join('');
    bindEvents();
  }

  function bindEvents() {
    modal.body.querySelector('#btn-req-perm')?.addEventListener('click', async () => {
      await nativeBridge.requestStoragePermission();
      eventBus.emit(EVENTS.TOAST, 'Ative a permissão nas configurações do Android e volte ao app.');
    });

    modal.body.querySelector('#btn-recheck-perm')?.addEventListener('click', async () => {
      const res = await nativeBridge.checkStoragePermission();
      store.setPermission(Boolean(res && res.granted));
      eventBus.emit(EVENTS.TOAST, res && res.granted ? 'Permissão confirmada.' : 'Permissão ainda não concedida.');
      render();
    });

    modal.body.querySelector('#cfg-btn-check-inbox')?.addEventListener('click', () => {
      const detail = { handled: false };
      window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail }));
      if (!detail.handled) {
        runDownloadInboxCheck({ manual: true }).catch(() => {});
      }
    });

    modal.body.querySelector('#cfg-btn-open-workspace')?.addEventListener('click', async () => {
      try {
        const res = await nativeBridge.openWorkspaceFolder('root');
        if (!res || !res.opened) {
          eventBus.emit(EVENTS.TOAST, `Pasta pública: ${(res && res.folderPath) || '/storage/emulated/0/EstudoBiblico'}`);
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, 'Pasta pública: /storage/emulated/0/EstudoBiblico');
      }
    });

    modal.body.querySelector('#btn-browse-bibles')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'bible');
    });

    modal.body.querySelector('#btn-browse-cmts')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'commentary');
    });

    modal.body.querySelector('#btn-browse-dicts')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'dictionary');
    });

    modal.body.querySelector('#btn-browse-library')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'library');
    });

    modal.body.querySelector('#btn-browse-apps')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'application');
    });

    modal.body.querySelector('#btn-browse-people')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'people');
    });

    modal.body.querySelector('#btn-close-browser')?.addEventListener('click', () => {
      browserOpen = false;
      render();
    });

    modal.body.querySelector('#btn-reindex-search')?.addEventListener('click', async () => {
      if (reindexing) return;
      reindexing = true;
      render();
      try {
        const tasks = [];
        if (typeof nativeBridge.syncCommentaryIndex === 'function') {
          tasks.push(nativeBridge.syncCommentaryIndex().catch(() => {}));
        }
        if (typeof nativeBridge.syncDictionaryIndex === 'function') {
          tasks.push(nativeBridge.syncDictionaryIndex().catch(() => {}));
        }
        await Promise.all(tasks);
        eventBus.emit(EVENTS.TOAST, 'Reindexação de busca rápida iniciada em segundo plano.');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Falha ao reindexar busca.');
      } finally {
        reindexing = false;
        if (isModalOpen() && isTabActive('sources')) render();
      }
    });

    modal.body.querySelector('#btn-cfg-pick-map-dir')?.addEventListener('click', async () => {
      try {
        const res = await pickMapDirectory();
        if (res && res.path) {
          mapDirPath = res.path;
          clearMapServiceCache();
          eventBus.emit(EVENTS.TOAST, `Pasta de mapas e fotos definida: ${mapDirPath}`);
          if (isModalOpen() && isTabActive('sources')) render();
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Seleção de pasta cancelada.');
      }
    });

    modal.body.querySelector('#cfg-map-dir-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const inp = modal.body.querySelector('#cfg-map-dir-input');
      const nextPath = inp ? inp.value.trim() : '';
      if (!nextPath) return;
      try {
        const res = await setMapDirectory(nextPath);
        mapDirPath = (res && res.path) || nextPath;
        clearMapServiceCache();
        eventBus.emit(EVENTS.TOAST, 'Pasta de mapas e fotos atualizada.');
        if (isModalOpen() && isTabActive('sources')) render();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Caminho inválido.');
      }
    });

    modal.body.querySelector('#btn-remove-people-db')?.addEventListener('click', async () => {
      busy = true;
      render();
      try {
        if (typeof nativeBridge.setPeopleDb === 'function') {
          await nativeBridge.setPeopleDb('');
        }
        peopleDbPath = '';
        setPeopleDbPath('');
        clearPeopleCache();
        eventBus.emit(EVENTS.SOURCES_UPDATED);
        eventBus.emit(EVENTS.TOAST, 'Banco de pessoas removido da lista (arquivo original preservado).');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao remover banco de pessoas.');
      } finally {
        busy = false;
        if (isModalOpen() && isTabActive('sources')) render();
      }
    });

    modal.body.querySelector('#btn-refresh-sources')?.addEventListener('click', async () => {
      busy = true;
      render();
      try {
        const tasks = [
          nativeBridge.refreshSources().then((res) => {
            store.clearStructureCache();
            store.setSourcesAndModules(res.sources, res.modules);
          })
        ];
        if (isLibraryReaderAvailable()) {
          tasks.push(
            syncLibraryCatalogChanges({ silent: true })
              .then(() => getLibrarySummary({ force: true }))
              .then((sum) => { libSummary = sum || libSummary; })
              .catch(() => {})
          );
        }
        await Promise.all(tasks);
        eventBus.emit(EVENTS.TOAST, 'Fontes autorizadas e Biblioteca reverificadas.');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao reverificar fontes.');
      } finally {
        busy = false;
        if (isModalOpen() && isTabActive('sources')) render();
      }
    });

    modal.body.querySelectorAll('[data-rescan-lib-folder]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fPath = btn.getAttribute('data-rescan-lib-folder') || '';
        const rec = btn.getAttribute('data-rescan-lib-rec') !== '0';
        if (!fPath) return;
        busy = true;
        render();
        try {
          const res = await scanLibraryFolder(fPath, { recursive: rec, defaultCategory: '', deriveSubgroups: true });
          await syncLibraryCatalogChanges({ silent: true }).catch(() => {});
          libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
          const added = Number(res && res.addedBooks) || 0;
          eventBus.emit(EVENTS.TOAST, added > 0
            ? `Pasta da Biblioteca sincronizada: +${added} novo(s) livro(s).`
            : 'Pasta da Biblioteca verificada e atualizada.');
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao reescanear pasta da Biblioteca.');
        } finally {
          busy = false;
          if (isModalOpen() && isTabActive('sources')) render();
        }
      });
    });

    modal.body.querySelectorAll('[data-remove-lib-folder]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fPath = btn.getAttribute('data-remove-lib-folder') || '';
        if (!fPath) return;
        busy = true;
        render();
        try {
          const res = await removeLibraryFolder(fPath);
          libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
          const removed = Number(res && res.removedBooks) || 0;
          eventBus.emit(
            EVENTS.TOAST,
            removed > 0
              ? `Pasta removida da Biblioteca (${removed} livro(s) retirado(s) do catálogo; arquivos preservados no tablet).`
              : 'Pasta removida da Biblioteca (arquivos originais preservados no tablet).'
          );
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao remover pasta da Biblioteca.');
        } finally {
          busy = false;
          if (isModalOpen() && isTabActive('sources')) render();
        }
      });
    });

    modal.body.querySelector('#btn-restore-lib-excluded')?.addEventListener('click', async () => {
      busy = true;
      render();
      try {
        const res = await restoreExcludedLibraryBooks();
        libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
        const added = Number(res && res.addedBooks) || 0;
        eventBus.emit(EVENTS.TOAST, added > 0
          ? `${added} livro(s) restaurado(s) na Biblioteca.`
          : 'Lista de livros excluídos limpa e pastas reverificadas.');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao restaurar livros removidos.');
      } finally {
        busy = false;
        if (isModalOpen() && isTabActive('sources')) render();
      }
    });

    modal.body.querySelectorAll('[data-root-path]').forEach((btn) => {
      btn.addEventListener('click', () => openBrowserAt(btn.dataset.rootPath));
    });

    modal.body.querySelector('#btn-dir-up')?.addEventListener('click', () => {
      if (browserDir && browserDir.parentPath) openBrowserAt(browserDir.parentPath);
    });

    modal.body.querySelector('#chk-recursive')?.addEventListener('change', (ev) => {
      recursiveFlag = Boolean(ev.target.checked);
    });

    modal.body.querySelector('#chk-lib-subgroups')?.addEventListener('change', (ev) => {
      libDeriveSubgroups = Boolean(ev.target.checked);
    });

    modal.body.querySelector('#btn-add-folder')?.addEventListener('click', () => {
      if (browserDir && browserDir.currentPath) {
        authorizeSource(browserDir.currentPath, 'folder');
      }
    });

    modal.body.querySelectorAll('[data-open-dir]').forEach((btn) => {
      btn.addEventListener('click', () => openBrowserAt(btn.dataset.openDir));
    });

    modal.body.querySelectorAll('[data-add-file]').forEach((btn) => {
      btn.addEventListener('click', () => authorizeSource(btn.dataset.addFile, 'file'));
    });

    modal.body.querySelectorAll('[data-remove-source]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        busy = true;
        render();
        try {
          const res = await nativeBridge.removeSource(Number(btn.dataset.removeSource));
          store.clearStructureCache();
          store.setSourcesAndModules(res.sources, res.modules);
          eventBus.emit(EVENTS.TOAST, 'Fonte removida da lista (arquivos originais preservados).');
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao remover fonte.');
        } finally {
          busy = false;
          if (isModalOpen() && isTabActive('sources')) render();
        }
      });
    });
  }

  return {
    render,
    openBrowserAt,
    syncNativePeopleDb
  };
}

// FIM settings-sources-tab.js
