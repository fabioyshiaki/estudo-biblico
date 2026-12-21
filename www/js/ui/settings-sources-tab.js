/**
 * Aba "Fontes" de Configurações.
 * Gerencia permissões de armazenamento Android, navegador manual somente leitura
 * (.bbl, .cmt, .dct, peopledata), pasta de Mapas/Fotos (.bok.mybible),
 * reverificação de fontes autorizadas, reindexação rápida de busca e
 * o grupo Módulos do Drive (procurar atualização na pasta Módulos criados).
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
import { createDriveModulesSection } from './settings-drive-modules-section.js';
import { claimMenu, registerMenuCloser, markMenuPanelNested } from './menu-coordinator.js';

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
  // Opção A (Fabio, 2026-12-18): grupos recolhíveis, um aberto por vez;
  // estado preservado em redesenho.
  let openGroup = ''; // nasce tudo fechado (Fabio, 18/12/2026)
  // Módulos do Drive junto das fontes (Fabio, 21/12/2026 às 14:31).
  const driveModules = createDriveModulesSection({
    modal, isModalOpen, isTabActive, rerender: () => render()
  });
  let srcMenuPanel = null;

  function closeSrcMenu() {
    if (srcMenuPanel) { srcMenuPanel.remove(); srcMenuPanel = null; }
  }
  registerMenuCloser('settings-sources', closeSrcMenu, () => srcMenuPanel);

  // Menu ⋮ da linha/top: um por vez (coordenador), toque fora fecha,
  // aninhado na folha de Configurações (não fecha a folha).
  function openSrcMenu(anchor, items) {
    const wasOpen = Boolean(srcMenuPanel);
    closeSrcMenu();
    if (wasOpen && anchor.dataset.srcMenuOpen === '1') {
      anchor.dataset.srcMenuOpen = '';
      return;
    }
    claimMenu('settings-sources', anchor);
    const panel = document.createElement('div');
    panel.className = 'src-menu-panel';
    panel.setAttribute('role', 'menu');
    panel.style.cssText = 'position:fixed;z-index:10000;min-width:220px;max-width:min(320px,90vw);'
      + 'background:var(--bg-app);border:1px solid var(--border);border-radius:12px;'
      + 'box-shadow:0 12px 32px rgba(0,0,0,.22);padding:6px;';
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      btn.style.cssText = 'display:block;width:100%;text-align:left;background:none;border:none;'
        + 'padding:11px 12px;border-radius:8px;font-size:14.5px;cursor:pointer;'
        + `color:${item.danger ? '#dc2626' : 'var(--text-main)'};`;
      btn.addEventListener('click', () => {
        closeSrcMenu();
        anchor.dataset.srcMenuOpen = '';
        if (item.action) item.action();
      });
      panel.appendChild(btn);
    });
    document.body.appendChild(panel);
    markMenuPanelNested(panel, anchor);
    const rect = anchor.getBoundingClientRect();
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(rect.right - pw, window.innerWidth - pw - 8))}px`;
    panel.style.top = `${rect.bottom + ph + 8 > window.innerHeight
      ? Math.max(8, rect.top - ph - 6) : rect.bottom + 6}px`;
    srcMenuPanel = panel;
    anchor.dataset.srcMenuOpen = '1';
  }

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
            ? `Pasta autorizada na Biblioteca: +${added} ${Number(added)===1?'livro':'livros'} adicionado(s).`
            : (skipped > 0
              ? `Pasta da Biblioteca sincronizada (${skipped} ${Number(skipped)===1?'livro':'livros'} já catalogado(s)).`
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
        ? `${count} ${meta.pluralLabel} ${Number(meta.pluralLabel)===1?'autorizado':'autorizados'} em modo somente leitura.`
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
    driveModules.ensureStatusLoaded();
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

    // Opção A: + Adicionar fonte (pergunta o tipo) e ⋮ com
    // Reverificar/Reindexar. Grupos recolhíveis logo abaixo.
    parts.push(`
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
        <button type="button" class="primary-btn" id="btn-add-source" ${busy ? 'disabled' : ''}
          style="padding:12px 22px;border-radius:12px;font-weight:700;">+ Adicionar fonte</button>
        <button type="button" class="secondary-btn" id="btn-sources-menu" aria-label="Mais opções das fontes"
          style="padding:10px 14px;border-radius:12px;font-size:17px;line-height:1;">&#8942;</button>
        ${browserOpen ? `<button type="button" class="secondary-btn" id="btn-close-browser" ${busy ? 'disabled' : ''}>Fechar navegador</button>` : ''}
      </div>
      <p class="row-sub" style="margin:0 0 12px;">O aplicativo lê apenas arquivos e pastas listados abaixo. Nenhum arquivo original é alterado.</p>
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

    // ---- Grupos recolhíveis (opção A) ----
    const esc = escapeHtml;
    const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
    const kindName = { bible: 'Bíblias', commentary: 'Comentários', dictionary: 'Dicionários' };
    const unitOf = (s) => s.resourceKind === 'application' ? 'Aplicação(ões)'
      : s.resourceKind === 'dictionary' ? 'Dicionário(s)'
      : s.resourceKind === 'commentary' ? 'Comentário(s)'
      : s.resourceKind === 'mixed' ? 'Módulo(s)' : 'Bíblia(s)';
    const modSources = state.sources.filter((x) => x.resourceKind === 'application' || x.resourceKind === 'mixed');
    const myswordSources = state.sources.filter((x) => ['bible', 'commentary', 'dictionary'].includes(x.resourceKind));
    const kindCounts = {};
    myswordSources.forEach((x) => { kindCounts[x.resourceKind] = (kindCounts[x.resourceKind] || 0) + 1; });

    const dotsBtn = (attrs) => `<button type="button" class="src-dots-btn" ${attrs} aria-label="Opções"
      style="border:none;background:none;box-shadow:none;padding:6px 10px;font-size:18px;line-height:1;color:var(--text-muted);">&#8942;</button>`;
    const rowHtml = (title, sub, count, menuAttrs) => `
      <div style="display:flex;align-items:center;gap:8px;padding:11px 2px;border-top:1px solid var(--border);">
        <div style="flex:1;min-width:0;">
          <div class="row-title">${title}</div>
          <div class="row-file" style="word-break:break-all;">${sub}</div>
        </div>
        ${count !== '' ? `<div style="font-weight:700;color:var(--accent);font-size:15px;">${count}</div>` : ''}
        ${menuAttrs ? dotsBtn(menuAttrs) : ''}
      </div>`;

    // Proposta 4 da auditoria de frontend (Fabio aprovou em 19/12/2026):
    // lista de linhas no espírito do exemplo B dos filtros — uma decisão
    // por linha, nome em caixa de frase, contagem à direita, sem caixa
    // grande igual para cada grupo. Grupos continuam recolhíveis, um
    // aberto por vez, nascendo fechados.
    const groupHtml = (id, title, countLabel, bodyHtml) => {
      const open = openGroup === id;
      return `
      <div style="border-bottom:1px solid var(--border);">
        <button type="button" data-src-group="${id}" aria-expanded="${open}"
          style="display:flex;align-items:center;gap:10px;width:100%;background:none;border:none;cursor:pointer;
          padding:14px 2px;text-align:left;">
          <span style="flex:1;font-weight:700;font-size:15px;
            color:${open ? 'var(--accent)' : 'var(--text-main)'};">${title}</span>
          <span class="row-sub" data-src-summary="${id}" style="font-size:13.5px;">${countLabel}</span>
          <span style="color:var(--text-muted);font-size:15px;">${open ? '&#8743;' : '&#8744;'}</span>
        </button>
        ${open ? `<div style="padding:0 2px 10px;">${bodyHtml}</div>` : ''}
      </div>`;
    };

    // Módulos do Drive: procurar atualização na pasta Módulos criados
    // fica junto das fontes (Fabio, 21/12/2026 às 14:31).
    parts.push(groupHtml('modulos-drive', 'Módulos do Drive',
      driveModules.summary(), driveModules.bodyHtml()));

    // Módulos do aplicativo
    const modTotal = modSources.reduce((a, x) => a + (Number(x.moduleCount) || 0), 0);
    const modBody = modSources.length
      ? modSources.map((x) => rowHtml(esc(x.label),
          `${x.sourceMode === 'folder' ? (x.recursive ? 'Pasta (+ subpastas)' : 'Pasta única') : 'Arquivo único'} • ${esc(x.path)}`,
          fmt(x.moduleCount), `data-src-menu-source="${x.id}" data-src-name="${esc(x.label)}"`)).join('')
      : '<p class="row-sub" style="padding:4px 0 10px;">Nenhum módulo registrado. Use + Adicionar fonte.</p>';
    parts.push(groupHtml('modulos', 'Módulos do aplicativo', fmt(modTotal), modBody));

    // Biblioteca
    let libTotal = 0;
    let libBody = '<p class="row-sub" style="padding:4px 0 10px;">Biblioteca não disponível neste aparelho.</p>';
    if (hasLib) {
      const libFolders = (libSummary && Array.isArray(libSummary.folders)) ? libSummary.folders : [];
      const excludedCount = Number(libSummary && libSummary.excludedCount) || 0;
      const defaultLibPath = (libSummary && libSummary.defaultFolderPath) || '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
      const displayFolders = libFolders.length
        ? libFolders
        : [{ path: defaultLibPath, recursive: true, isDefault: true, bookCount: Number(libSummary && libSummary.totalBooks) || 0 }];
      libTotal = displayFolders.reduce((a, x) => a + (Number(x.bookCount) || 0), 0);
      libBody = '<p class="row-sub" style="margin:0 0 2px;">Somente livros dentro destas pastas aparecem na Biblioteca.</p>'
        + displayFolders.map((lf) => {
          const name = lf.isDefault ? 'EstudoBiblico/Modulos/Biblioteca' : (shortFileName(lf.path) || lf.path);
          return rowHtml(`${esc(name)}${lf.isDefault ? ' <span style="font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:var(--accent-soft);color:var(--accent);">Pasta padrão</span>' : ''}`,
            `${lf.recursive ? 'Pasta (+ subpastas)' : 'Pasta única'} • ${esc(lf.path)}`,
            fmt(lf.bookCount),
            `data-src-menu-lib="${esc(lf.path)}" data-src-lib-rec="${lf.recursive ? '1' : '0'}" data-src-lib-default="${lf.isDefault ? '1' : '0'}" data-src-name="${esc(name)}"`);
        }).join('')
        + (excludedCount > 0 ? rowHtml(`Livros removidos da Biblioteca`,
            'Os arquivos continuam preservados no tablet e não voltam automaticamente.',
            fmt(excludedCount), 'data-src-menu-excluded="1"') : '');
    }
    parts.push(groupHtml('biblioteca', 'Biblioteca', `${fmt(libTotal)} livros`, libBody));

    // MySword
    const myTotal = myswordSources.reduce((a, x) => a + (Number(x.moduleCount) || 0), 0);
    const myBody = myswordSources.length
      ? myswordSources.map((x) => rowHtml(
          esc(kindCounts[x.resourceKind] > 1 ? x.label : (kindName[x.resourceKind] || x.label)),
          esc(x.path), fmt(x.moduleCount),
          `data-src-menu-source="${x.id}" data-src-name="${esc(x.label)}"`)).join('')
      : '<p class="row-sub" style="padding:4px 0 10px;">Nenhuma fonte MySword. Use + Adicionar fonte.</p>';
    parts.push(groupHtml('mysword', 'MySword', fmt(myTotal), myBody));

    // Pessoas e Genealogia
    const peopleBody = peopleDbPath
      ? rowHtml(esc(shortFileName(peopleDbPath)),
          `Marca pessoas no final dos versículos e exibe árvore genealógica • ${esc(peopleDbPath)}`,
          '', `data-src-menu-people="1" data-src-name="${esc(shortFileName(peopleDbPath))}"`)
      : '<p class="row-sub" style="padding:4px 0 10px;">Nenhum banco de pessoas. Use + Adicionar fonte.</p>';
    parts.push(groupHtml('pessoas', 'Pessoas e genealogia', peopleDbPath ? '1 arquivo' : '0', peopleBody));

    // Mapas e Fotos
    const mapBody = isMapReaderAvailable() ? `
      <p class="row-sub" style="margin:0 0 8px;">Pasta de Mapas e Fotos (.bok.mybible) — usada por Mapas e Atlas e pelas coleções locais de Fotos e Ilustrações.</p>
      <form id="cfg-map-dir-form" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-bottom:8px;">
        <input type="text" class="cfg-input" id="cfg-map-dir-input" value="${esc(mapDirPath)}"
          placeholder="/storage/emulated/0/mysword/books" autocomplete="off" spellcheck="false"
          style="flex:1;min-width:200px;" />
        <button type="button" class="primary-btn" id="btn-cfg-pick-map-dir">Escolher pasta</button>
        <button type="submit" class="secondary-btn">Salvar</button>
      </form>`
      : '<p class="row-sub" style="padding:4px 0 10px;">Mapas não disponíveis neste aparelho.</p>';
    parts.push(groupHtml('mapas', 'Mapas e fotos', mapDirPath ? '1 pasta' : '0', mapBody));

    // Pasta Download do aplicativo
    const dlBody = `
      <p class="row-sub" style="margin:0 0 10px;">EstudoBiblico/Download — o aplicativo só pega arquivos desta pasta
        (não usa o Downloads do Android) e organiza novos módulos, livros e arquivos automaticamente.</p>
      <div class="browser-actions" style="margin:0 0 10px;">
        <button type="button" class="primary-btn" id="cfg-btn-check-inbox">Verificar pasta</button>
        <button type="button" class="secondary-btn" id="cfg-btn-open-workspace">Abrir pasta</button>
      </div>`;
    parts.push(groupHtml('download', 'Pasta de download', 'EstudoBiblico/Download', dlBody));

    modal.body.innerHTML = parts.join('');
    bindEvents();
    driveModules.bindEvents();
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

    // + Adicionar fonte: pergunta o tipo, depois abre o navegador.
    modal.body.querySelector('#btn-add-source')?.addEventListener('click', (ev) => {
      const kinds = [
        ['bible', 'Bíblias (.bbl)'], ['commentary', 'Comentários (.cmt)'],
        ['dictionary', 'Dicionários (.dct)'],
        ...(isLibraryReaderAvailable() ? [['library', 'Biblioteca (PDF/EPUB)']] : []),
        ['application', 'Aplicações (.ebapp)'], ['people', 'Pessoas (peopledata)']
      ];
      openSrcMenu(ev.currentTarget, kinds.map(([kind, label]) => ({
        label, action: () => openBrowserAt(browserDir ? browserDir.currentPath : '', kind)
      })));
    });

    // ⋮ do topo: Reverificar / Reindexar busca.
    modal.body.querySelector('#btn-sources-menu')?.addEventListener('click', (ev) => {
      openSrcMenu(ev.currentTarget, [
        { label: 'Reverificar fontes', disabled: busy, action: () => doRefresh() },
        ...(nativeBridge.isNative() ? [{
          label: reindexing ? 'Reindexando...' : 'Reindexar busca',
          disabled: reindexing, action: () => doReindex()
        }] : [])
      ]);
    });

    // Grupos recolhíveis: um aberto por vez; tocar no aberto recolhe.
    modal.body.querySelectorAll('[data-src-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-src-group');
        openGroup = openGroup === id ? '' : id;
        render();
      });
    });

    // ⋮ de cada linha.
    modal.body.querySelectorAll('[data-src-menu-source]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-src-menu-source'));
        const name = btn.getAttribute('data-src-name') || 'esta fonte';
        openSrcMenu(btn, [{ label: 'Remover da lista', danger: true, disabled: busy,
          action: () => doRemoveSource(id, name) }]);
      });
    });
    modal.body.querySelectorAll('[data-src-menu-lib]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fPath = btn.getAttribute('data-src-menu-lib') || '';
        const rec = btn.getAttribute('data-src-lib-rec') !== '0';
        const isDefault = btn.getAttribute('data-src-lib-default') === '1';
        const name = btn.getAttribute('data-src-name') || fPath;
        openSrcMenu(btn, [
          { label: 'Reescanear pasta', disabled: busy, action: () => doRescanLib(fPath, rec) },
          ...(!isDefault ? [{ label: 'Remover da Biblioteca', danger: true, disabled: busy,
            action: () => doRemoveLib(fPath, name) }] : [])
        ]);
      });
    });
    modal.body.querySelectorAll('[data-src-menu-people]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-src-name') || 'peopledata';
        openSrcMenu(btn, [{ label: 'Remover da lista', danger: true, disabled: busy,
          action: () => doRemovePeople(name) }]);
      });
    });
    modal.body.querySelectorAll('[data-src-menu-excluded]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openSrcMenu(btn, [{ label: 'Restaurar livros removidos', disabled: busy,
          action: () => doRestoreExcluded() }]);
      });
    });

    modal.body.querySelector('#btn-close-browser')?.addEventListener('click', () => {
      browserOpen = false;
      render();
    });

    async function doReindex() {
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
    }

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

    async function doRemovePeople(name) {
      if (!window.confirm(`Remover "${name}" da lista? O arquivo original continua no tablet.`)) return;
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
    }

    async function doRefresh() {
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
            syncLibraryCatalogChanges({ silent: true, force: true })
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
    }

    async function doRescanLib(fPath, rec) {
        if (!fPath) return;
        busy = true;
        render();
        try {
          const res = await scanLibraryFolder(fPath, { recursive: rec, defaultCategory: '', deriveSubgroups: true });
          await syncLibraryCatalogChanges({ silent: true, force: true }).catch(() => {});
          libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
          const added = Number(res && res.addedBooks) || 0;
          eventBus.emit(EVENTS.TOAST, added > 0
            ? `Pasta da Biblioteca sincronizada: +${added} ${Number(added)===1?'novo':'novos'} livro(s).`
            : 'Pasta da Biblioteca verificada e atualizada.');
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao reescanear pasta da Biblioteca.');
        } finally {
          busy = false;
          if (isModalOpen() && isTabActive('sources')) render();
        }
    }

    async function doRemoveLib(fPath, name) {
        if (!fPath) return;
        if (!window.confirm(`Remover a pasta "${name}" da Biblioteca? Os arquivos continuam no tablet.`)) return;
        busy = true;
        render();
        try {
          const res = await removeLibraryFolder(fPath);
          libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
          const removed = Number(res && res.removedBooks) || 0;
          eventBus.emit(
            EVENTS.TOAST,
            removed > 0
              ? `Pasta removida da Biblioteca (${removed} ${Number(removed)===1?'livro':'livros'} retirado(s) do catálogo; arquivos preservados no tablet).`
              : 'Pasta removida da Biblioteca (arquivos originais preservados no tablet).'
          );
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao remover pasta da Biblioteca.');
        } finally {
          busy = false;
          if (isModalOpen() && isTabActive('sources')) render();
        }
    }

    async function doRestoreExcluded() {
      busy = true;
      render();
      try {
        const res = await restoreExcludedLibraryBooks();
        libSummary = await getLibrarySummary({ force: true }).catch(() => libSummary);
        const added = Number(res && res.addedBooks) || 0;
        eventBus.emit(EVENTS.TOAST, added > 0
          ? `${added} ${Number(added)===1?'livro':'livros'} restaurado(s) na Biblioteca.`
          : 'Lista de livros excluídos limpa e pastas reverificadas.');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao restaurar livros removidos.');
      } finally {
        busy = false;
        if (isModalOpen() && isTabActive('sources')) render();
      }
    }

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

    async function doRemoveSource(id, name) {
        if (!window.confirm(`Remover "${name}" da lista? Os arquivos originais continuam no tablet.`)) return;
        busy = true;
        render();
        try {
          const res = await nativeBridge.removeSource(id);
          store.clearStructureCache();
          store.setSourcesAndModules(res.sources, res.modules);
          eventBus.emit(EVENTS.TOAST, 'Fonte removida da lista (arquivos originais preservados).');
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao remover fonte.');
        } finally {
          busy = false;
          if (isModalOpen() && isTabActive('sources')) render();
        }
    }
  }

  return {
    render,
    openBrowserAt,
    syncNativePeopleDb
  };
}

// FIM settings-sources-tab.js
