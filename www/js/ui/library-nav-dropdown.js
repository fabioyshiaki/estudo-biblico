/**
 * Navegação da Biblioteca (lote A25d): menu de seções, árvore pessoal e facetas, extraídos de
 * library-modal.js com corpos idênticos. O estado compartilhado entra
 * pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Erro: tratado nas
 * próprias funções, em pt-BR, como antes. Arquivos do usuário
 * continuam somente leitura, salvo ações explícitas já existentes.
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { buildGroupTree, getLibraryFacets, updateLibraryPrefs } from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';
import { listShelves, shelfColorCss } from '../formats/library-shelves-store.js';

export function createLibraryNavDropdown(host) {
  function getMenuAnchorTop() {
    if (host.docked) return getWorkspaceTopbarAnchorTop();
    const rect = host.topbarEl ? host.topbarEl.getBoundingClientRect() : null;
    return Math.max(54, Math.round(rect ? rect.bottom + 4 : 108));
  }

  function isGroupExpanded(groupPath) {
    if (host.state.showAllSubgroups) {
      return !host.state.collapsedNavGroups.has(groupPath);
    }
    return host.state.expandedNavGroups.has(groupPath);
  }

  function toggleGroupExpansion(groupPath) {
    if (!groupPath) return;
    if (host.state.showAllSubgroups) {
      if (host.state.collapsedNavGroups.has(groupPath)) host.state.collapsedNavGroups.delete(groupPath);
      else host.state.collapsedNavGroups.add(groupPath);
    } else {
      if (host.state.expandedNavGroups.has(groupPath)) host.state.expandedNavGroups.delete(groupPath);
      else host.state.expandedNavGroups.add(groupPath);
    }
    host.persistState();
  }

  async function loadFacetsForNavSection(sectionId, {
    query = '',
    onlyList = false,
    preserveScrollTop = null
  } = {}) {
    const seq = ++host.state.facetSeq;
    host.state.facetLoading = true;
    const savedSectionScroll = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (query ? 0 : (Number(host.state.navRightScrollBySection[sectionId]) || 0));

    if (onlyList) updateNavRightListOnly({ preserveScrollTop: 0 });
    else renderNavDropdown({ preserveScrollTop: 0, preserveLeftScrollTop: host.state.navLeftScrollTop });

    try {
      const items = await getLibraryFacets(sectionId, { query });
      if (host.destroyed || host.state.activeMenu !== 'nav' || host.state.navSection !== sectionId || seq !== host.state.facetSeq) return;
      host.state.facetItems = items;
    } catch (err) {
      if (host.destroyed || seq !== host.state.facetSeq) return;
      host.state.facetItems = [];
    } finally {
      if (!host.destroyed && host.state.activeMenu === 'nav' && host.state.navSection === sectionId && seq === host.state.facetSeq) {
        host.state.facetLoading = false;
        if (onlyList) {
          updateNavRightListOnly({ preserveScrollTop: savedSectionScroll });
        } else {
          renderNavDropdown({
            preserveScrollTop: savedSectionScroll,
            preserveLeftScrollTop: host.state.navLeftScrollTop
          });
        }
      }
    }
  }

  async function selectNavSection(sectionId, { preserveScroll = true } = {}) {
    if (host.navTitleDebounce) {
      window.clearTimeout(host.navTitleDebounce);
      host.navTitleDebounce = null;
    }
    host.captureNavScrollPositions();
    host.state.navSection = sectionId;
    host.state.navRightFilter = '';
    host.persistState();

    const savedRightScroll = preserveScroll
      ? (Number(host.state.navRightScrollBySection[sectionId]) || 0)
      : 0;

    if (sectionId === 'personal') {
      host.state.facetLoading = false;
      host.state.facetItems = [];
      renderNavDropdown({
        preserveScrollTop: savedRightScroll,
        preserveLeftScrollTop: host.state.navLeftScrollTop
      });
      return;
    }

    if (sectionId === 'shelves') {
      host.state.facetLoading = true;
      renderNavDropdown({
        preserveScrollTop: savedRightScroll,
        preserveLeftScrollTop: host.state.navLeftScrollTop
      });
      host.state.shelvesCache = await listShelves().catch(() => []);
      if (host.destroyed || host.state.activeMenu !== 'nav'
          || host.state.navSection !== 'shelves') return;
      host.state.facetLoading = false;
      renderNavDropdown({
        preserveScrollTop: savedRightScroll,
        preserveLeftScrollTop: host.state.navLeftScrollTop
      });
      return;
    }

    await loadFacetsForNavSection(sectionId, {
      query: '',
      onlyList: false,
      preserveScrollTop: savedRightScroll
    });
  }

  function buildPersonalTreeRowsHtml(personalList, filterNorm) {
    if (!personalList.length) {
      return `
        <div style="padding:16px 14px;font-size:13px;color:var(--text-muted);line-height:1.5;">
          Nenhuma classificação Pessoal cadastrada ainda.<br/><br/>
          Use <strong>+ Novo</strong> acima para criar seus grupos/subgrupos pessoais (a IA nunca altera esta classificação).
        </div>
      `;
    }

    if (filterNorm) {
      const filtered = personalList.filter((g) => host.normalizeText(g.path).includes(filterNorm));
      if (!filtered.length) {
        return '<div style="padding:14px;font-size:13px;color:var(--text-muted);">Nenhum grupo ou subgrupo Pessoal encontrado para esse filtro.</div>';
      }
      return filtered.map((g) => {
        const isAct = host.state.categoryPath === g.path;
        return `
          <div class="lib-dd-right-row${isAct ? ' is-active' : ''}">
            <button type="button" class="lib-dd-right-btn" data-dd-group="${host.escapeHtml(g.path)}">
              <span class="lib-dd-right-label">${host.escapeHtml(g.path)}</span>
              <span class="lib-dd-right-count">${g.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${host.escapeHtml(g.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `;
      }).join('');
    }

    const { roots } = buildGroupTree(personalList);
    const parts = [];

    const renderNode = (node, depth) => {
      const hasKids = Array.isArray(node.children) && node.children.length > 0;
      const expanded = hasKids && isGroupExpanded(node.path);
      const isAct = host.state.categoryPath === node.path;
      const isChild = depth > 0;
      const padLeft = 12 + (depth * 18);
      const rowClasses = [
        'lib-dd-right-row',
        isChild ? 'lib-dd-right-row--child' : '',
        isAct ? 'is-active' : ''
      ].filter(Boolean).join(' ');

      if (hasKids && host.state.showAllSubgroups) {
        const caretMargin = Math.max(4, padLeft - 6);
        parts.push(`
          <div class="${rowClasses}">
            <button
              type="button"
              class="lib-dd-caret"
              data-dd-expand-group="${host.escapeHtml(node.path)}"
              style="border:0;background:transparent;cursor:pointer;width:26px;height:38px;margin-left:${caretMargin}px;padding:0;flex-shrink:0;"
              title="${expanded ? 'Ocultar subgrupos' : 'Mostrar subgrupos'}"
              aria-label="${expanded ? 'Ocultar subgrupos' : 'Mostrar subgrupos'}"
            >${expanded ? '&#9662;' : '&#9656;'}</button>
            <button
              type="button"
              class="lib-dd-right-btn"
              style="padding-left:2px;"
              data-dd-group="${host.escapeHtml(node.path)}"
              title="${host.escapeHtml(node.path)}"
            >
              <span class="lib-dd-right-label">${host.escapeHtml(node.name)}</span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${host.escapeHtml(node.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `);
      } else if (hasKids) {
        parts.push(`
          <div class="${rowClasses}">
            <button
              type="button"
              class="lib-dd-right-btn"
              style="padding-left:${padLeft}px;"
              data-dd-expand-group="${host.escapeHtml(node.path)}"
              title="Toque para ${expanded ? 'ocultar' : 'ver'} subgrupos de ${host.escapeHtml(node.name)}"
            >
              <span class="lib-dd-label-wrap">
                <span class="lib-dd-caret" aria-hidden="true">${expanded ? '&#9662;' : '&#9656;'}</span>
                <span class="lib-dd-right-label">${host.escapeHtml(node.name)}</span>
              </span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${host.escapeHtml(node.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `);
      } else {
        parts.push(`
          <div class="${rowClasses}">
            <button
              type="button"
              class="lib-dd-right-btn"
              style="padding-left:${padLeft}px;"
              data-dd-group="${host.escapeHtml(node.path)}"
              title="${host.escapeHtml(node.path)}"
            >
              <span class="lib-dd-label-wrap">
                <span class="lib-dd-caret lib-dd-caret--leaf" aria-hidden="true">&bull;</span>
                <span class="lib-dd-right-label">${host.escapeHtml(node.name)}</span>
              </span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${host.escapeHtml(node.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `);
      }

      if (hasKids && expanded) {
        if (!host.state.showAllSubgroups) {
          parts.push(`
            <div class="lib-dd-right-row lib-dd-right-row--viewall${isAct ? ' is-active' : ''}">
              <button
                type="button"
                class="lib-dd-right-btn lib-dd-right-btn--viewall"
                style="padding-left:${padLeft + 20}px;"
                data-dd-group="${host.escapeHtml(node.path)}"
              >
                <span class="lib-dd-right-label">Ver todos em ${host.escapeHtml(node.name)}</span>
                <span class="lib-dd-right-count">${node.totalCount}</span>
              </button>
            </div>
          `);
        }

        for (const child of node.children) {
          renderNode(child, depth + 1);
        }
      }
    };

    for (const root of roots) {
      renderNode(root, 0);
    }

    return parts.join('');
  }

  function buildNavRightRowsHtml() {
    const s = host.state.summary || { groups: [] };
    const filterNorm = host.normalizeText(host.state.navRightFilter);
    const personalList = Array.isArray(s.groups) ? s.groups : [];

    if (host.state.navSection === 'personal') {
      return buildPersonalTreeRowsHtml(personalList, filterNorm);
    }
    if (host.state.navSection === 'shelves') {
      if (host.state.facetLoading) {
        return '<div style="padding:16px 14px;font-size:13px;color:var(--text-muted);">Carregando estantes...</div>';
      }
      const shelves = (host.state.shelvesCache || [])
        .filter((s) => !filterNorm || host.normalizeText(s.name).includes(filterNorm));
      if (!shelves.length) {
        return `<div style="padding:16px 14px;font-size:13px;color:var(--text-muted);line-height:1.5;">
          Nenhuma estante ainda.<br/><br/>
          Use <strong>+ Nova estante</strong> acima ou o menu do cartão de um livro
          (<strong>Estantes / Coleções…</strong>). O mesmo livro pode estar em
          várias estantes, sem mexer no arquivo.</div>`;
      }
      return shelves.map((s) => {
        const isAct = host.state.activeShelfId === s.id;
        return `
        <div class="lib-dd-right-row${isAct ? ' is-active' : ''}">
          <button type="button" class="lib-dd-right-btn" data-dd-shelf="${host.escapeHtml(s.id)}"
            style="border-left:4px solid ${shelfColorCss(s.color)};">
            <span class="lib-dd-right-label">${host.escapeHtml(s.name)}</span>
            <span class="lib-dd-right-count">${s.items.length}</span>
          </button>
          <button type="button" class="lib-dd-right-manage" data-dd-shelf-edit="${host.escapeHtml(s.id)}"
            title="Editar estante" aria-label="Editar estante ${host.escapeHtml(s.name)}">${renderUiIcon('settings', { size: 14 })}</button>
        </div>`;
      }).join('');
    }
    if (host.state.facetLoading) {
      return '<div style="padding:16px 14px;font-size:13px;color:var(--text-muted);">Carregando lista...</div>';
    }

    const filtered = (host.state.navSection === 'titles' || !filterNorm)
      ? host.state.facetItems
      : host.state.facetItems.filter((it) => host.normalizeText(it.label).includes(filterNorm));

    if (!filtered.length) {
      const aiManaged = ['authors', 'genres', 'subjects', 'publishers', 'years'].includes(host.state.navSection);
      const emptyHint = aiManaged
        ? 'Nenhum valor preenchido ainda.<br/><br/>Use o <strong>Organizador IA</strong> no menu de três pontos (⋮) da barra superior para preencher títulos, autores, gêneros, assuntos, editoras e anos.'
        : 'Nenhum item encontrado nesta categoria.';
      return `<div style="padding:16px 14px;font-size:13px;color:var(--text-muted);line-height:1.5;">${emptyHint}</div>`;
    }

    return filtered.slice(0, 400).map((it) => {
      const isAct =
        (host.state.navSection === 'titles' && host.state.titleFilter === it.value) ||
        (host.state.navSection === 'authors' && host.state.author === it.value) ||
        (host.state.navSection === 'genres' && host.state.bookGenre === it.value) ||
        (host.state.navSection === 'subjects' && host.state.subject === it.value) ||
        (host.state.navSection === 'publishers' && host.state.publisher === it.value) ||
        (host.state.navSection === 'years' && String(host.state.year) === String(it.value)) ||
        (host.state.navSection === 'folders' && host.state.folderPath === it.value) ||
        (host.state.navSection === 'ratings' && String(host.state.rating) === String(it.value));

      return `
        <div class="lib-dd-right-row${isAct ? ' is-active' : ''}">
          <button type="button" class="lib-dd-right-btn" data-dd-facet-val="${host.escapeHtml(it.value)}">
            <span class="lib-dd-right-label">${host.escapeHtml(it.label)}</span>
            <span class="lib-dd-right-count">${it.count}</span>
          </button>
        </div>
      `;
    }).join('');
  }

  function updateNavRightListOnly({ preserveScrollTop = null } = {}) {
    if (!host.menuHostEl) return;
    const rightListEl = host.menuHostEl.querySelector('#lib-dd-right-list');
    if (!rightListEl) return;
    rightListEl.innerHTML = buildNavRightRowsHtml();
    const targetTop = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (host.state.navRightFilter.trim() ? 0 : (Number(host.state.navRightScrollBySection[host.state.navSection]) || 0));
    rightListEl.scrollTop = targetTop;
    if (targetTop > 0) {
      window.requestAnimationFrame(() => {
        if (rightListEl.isConnected) rightListEl.scrollTop = targetTop;
      });
    }
  }

  function renderNavDropdown({ preserveScrollTop = null, preserveLeftScrollTop = null } = {}) {
    if (!host.menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const s = host.state.summary || { totalBooks: 0, favCount: 0, groups: [] };
    const personalList = Array.isArray(s.groups) ? s.groups : [];
    const hasAnySubgroup = personalList.some((g) => g && Number(g.depth) > 0);

    const targetLeftScroll = typeof preserveLeftScrollTop === 'number'
      ? preserveLeftScrollTop
      : host.state.navLeftScrollTop;
    const targetRightScroll = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (host.state.navRightFilter.trim() ? 0 : (Number(host.state.navRightScrollBySection[host.state.navSection]) || 0));

    const fmtNum = (n) => (Number(n) || 0).toLocaleString('pt-BR');
    const leftSections = [
      { id: 'all', label: 'Todos os livros', hasArrow: false, badge: s.totalBooks || 0 },
      { id: 'favorites', label: 'Favoritos', hasArrow: false, badge: s.favCount || 0 },
      { id: 'personal', label: 'Pessoal', hasArrow: true },
      { id: 'shelves', label: 'Estantes', hasArrow: true },
      { id: 'titles', label: 'Por título', hasArrow: true },
      { id: 'authors', label: 'Por autor', hasArrow: true },
      { id: 'genres', label: 'Gênero', hasArrow: true },
      { id: 'subjects', label: 'Assunto', hasArrow: true },
      { id: 'publishers', label: 'Editora', hasArrow: true },
      { id: 'years', label: 'Por ano', hasArrow: true },
      { id: 'folders', label: 'Pasta', hasArrow: true },
      { id: 'ratings', label: 'Avaliações', hasArrow: true }
    ];

    const searchPlaceholder = host.state.navSection === 'shelves'
      ? 'Filtrar estantes...'
      : (host.state.navSection === 'personal'
      ? 'Filtrar Pessoal e subgrupos...'
      : (host.state.navSection === 'titles' ? 'Digite para buscar títulos ou escolha A–Z...' : 'Filtrar lista...'));

    const personalSubbarHtml = (host.state.navSection === 'personal' && hasAnySubgroup)
      ? `
        <div class="lib-dd-subbar">
          <span class="lib-dd-subbar-hint">
            ${host.state.showAllSubgroups ? 'Todos os subgrupos visíveis' : 'Toque no grupo p/ subgrupos'}
          </span>
          <button
            type="button"
            class="lib-dd-toggle-all${host.state.showAllSubgroups ? ' is-active' : ''}"
            id="lib-dd-toggle-all-subgroups"
            title="${host.state.showAllSubgroups ? 'Ocultar todos os subgrupos' : 'Mostrar todos os subgrupos'}"
          >
            ${host.state.showAllSubgroups ? '&#9662; Subgrupos: Visíveis' : '&#9656; Subgrupos: Ocultos'}
          </button>
        </div>
      `
      : '';

    host.menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-dropdown-panel" style="top:${topPx}px;left:8px;">
        <div class="lib-dd-left" id="lib-dd-left-col">
          ${leftSections.map((sec) => {
            let isAct = false;
            if (sec.id === 'all') {
              isAct = !host.state.activeShelfId && !host.state.categoryPath && !host.state.titleFilter && !host.state.author && !host.state.bookGenre && !host.state.subject && !host.state.publisher && !host.state.year && !host.state.folderPath && !host.state.rating && host.state.tab === 'all';
            } else if (sec.id === 'favorites') {
              isAct = host.state.tab === 'favorites';
            } else {
              isAct = host.state.navSection === sec.id;
            }
            return `
              <button type="button" class="lib-dd-left-item${isAct ? ' is-active' : ''}" data-dd-sec="${sec.id}">
                <span>${sec.label}</span>
                ${sec.hasArrow
                  ? '<span style="font-size:11px;opacity:0.75;">&#9656;</span>'
                  : (sec.badge !== undefined ? `<span class="lib-dd-left-badge">${fmtNum(sec.badge)}</span>` : '')}
              </button>
            `;
          }).join('')}
        </div>

        <div class="lib-dd-right">
          <div class="lib-dd-right-head">
            <input
              type="search"
              class="lib-dd-right-search"
              id="lib-dd-right-search"
              placeholder="${searchPlaceholder}"
              value="${host.escapeHtml(host.state.navRightFilter)}"
              autocomplete="off"
            />
            ${host.state.navSection === 'personal' ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-dd-new-group">+ Novo</button>' : ''}
            ${host.state.navSection === 'shelves' ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-dd-new-shelf">+ Nova estante</button>' : ''}
          </div>
          ${personalSubbarHtml}
          <div class="lib-dd-right-list" id="lib-dd-right-list">
            ${buildNavRightRowsHtml()}
          </div>
        </div>
      </div>
    `;

    const leftColEl = host.menuHostEl.querySelector('#lib-dd-left-col');
    const rightListEl = host.menuHostEl.querySelector('#lib-dd-right-list');

    if (leftColEl && targetLeftScroll > 0) leftColEl.scrollTop = targetLeftScroll;
    if (rightListEl && targetRightScroll > 0) rightListEl.scrollTop = targetRightScroll;
    if (targetLeftScroll > 0 || targetRightScroll > 0) {
      window.requestAnimationFrame(() => {
        if (leftColEl && leftColEl.isConnected && targetLeftScroll > 0) leftColEl.scrollTop = targetLeftScroll;
        if (rightListEl && rightListEl.isConnected && targetRightScroll > 0 && !host.state.facetLoading) rightListEl.scrollTop = targetRightScroll;
      });
    }

    leftColEl?.addEventListener('scroll', () => {
      host.state.navLeftScrollTop = Math.max(0, Math.round(leftColEl.scrollTop));
    }, { passive: true });

    rightListEl?.addEventListener('scroll', () => {
      if (!host.state.facetLoading && !host.state.navRightFilter.trim() && host.state.navSection) {
        host.state.navRightScrollBySection[host.state.navSection] = Math.max(0, Math.round(rightListEl.scrollTop));
      }
    }, { passive: true });

    host.menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', host.closeMenus);

    host.menuHostEl.querySelectorAll('[data-dd-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-dd-sec');
        if (secId === 'all') {
          host.captureNavScrollPositions();
          host.clearPrimaryScope();
          host.savedShelfScrollTop = 0;
          host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
          host.closeMenus();
          host.loadBooks({ append: false, resetScroll: true });
          return;
        }
        if (secId === 'favorites') {
          host.captureNavScrollPositions();
          host.clearPrimaryScope();
          host.state.tab = 'favorites';
          host.savedShelfScrollTop = 0;
          host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
          host.closeMenus();
          host.loadBooks({ append: false, resetScroll: true });
          return;
        }
        selectNavSection(secId, { preserveScroll: true });
      });
    });

    const rightSearchInp = host.menuHostEl.querySelector('#lib-dd-right-search');
    rightSearchInp?.addEventListener('input', () => {
      const nextFilter = rightSearchInp.value || '';
      const wasEmpty = !host.state.navRightFilter.trim();
      if (wasEmpty && nextFilter.trim()) host.captureNavScrollPositions();
      host.state.navRightFilter = nextFilter;

      if (host.state.navSection === 'titles') {
        if (host.navTitleDebounce) window.clearTimeout(host.navTitleDebounce);
        host.navTitleDebounce = window.setTimeout(() => {
          loadFacetsForNavSection('titles', {
            query: host.state.navRightFilter,
            onlyList: true,
            preserveScrollTop: host.state.navRightFilter.trim() ? 0 : (Number(host.state.navRightScrollBySection.titles) || 0)
          });
        }, 200);
      } else {
        const restoreY = nextFilter.trim()
          ? 0
          : (Number(host.state.navRightScrollBySection[host.state.navSection]) || 0);
        updateNavRightListOnly({ preserveScrollTop: restoreY });
      }
    });

    host.menuHostEl.querySelector('#lib-dd-new-shelf')?.addEventListener('click', () => {
      host.closeMenus();
      host.openShelfEditor(null);
    });

    host.menuHostEl.querySelector('#lib-dd-new-group')?.addEventListener('click', () => {
      host.closeMenus();
      host.openCreateGroupModal(host.state.categoryPath || '');
    });

    host.menuHostEl.querySelector('#lib-dd-toggle-all-subgroups')?.addEventListener('click', () => {
      host.captureNavScrollPositions();
      host.state.showAllSubgroups = !host.state.showAllSubgroups;
      host.state.expandedNavGroups.clear();
      host.state.collapsedNavGroups.clear();
      host.state.navRightScrollBySection.personal = 0;
      updateLibraryPrefs({ showAllSubgroups: host.state.showAllSubgroups });
      host.persistState();
      renderNavDropdown({ preserveScrollTop: 0, preserveLeftScrollTop: host.state.navLeftScrollTop });
    });

    rightListEl?.addEventListener('click', (ev) => {
      const manageBtn = ev.target.closest('[data-dd-manage-group]');
      if (manageBtn) {
        ev.stopPropagation();
        const gp = manageBtn.getAttribute('data-dd-manage-group') || '';
        host.closeMenus();
        if (gp) host.openManageGroupModal(gp);
        return;
      }

      const expandBtn = ev.target.closest('[data-dd-expand-group]');
      if (expandBtn) {
        ev.stopPropagation();
        const gp = expandBtn.getAttribute('data-dd-expand-group') || '';
        const prevScroll = rightListEl ? rightListEl.scrollTop : 0;
        toggleGroupExpansion(gp);
        host.state.navRightScrollBySection.personal = Math.max(0, Math.round(prevScroll));
        updateNavRightListOnly({ preserveScrollTop: prevScroll });
        return;
      }

      const groupBtn = ev.target.closest('[data-dd-group]');
      if (groupBtn) {
        host.captureNavScrollPositions();
        const gp = groupBtn.getAttribute('data-dd-group') || '';
        host.clearPrimaryScope();
        host.state.categoryPath = gp;
        host.expandAncestorsForPath(gp);
        host.savedShelfScrollTop = 0;
        host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
        host.closeMenus();
        host.loadBooks({ append: false, resetScroll: true });
        return;
      }

      const shelfEditBtn = ev.target.closest('[data-dd-shelf-edit]');
      if (shelfEditBtn) {
        ev.stopPropagation();
        const shelfId = shelfEditBtn.getAttribute('data-dd-shelf-edit') || '';
        const shelf = (host.state.shelvesCache || []).find((s) => s.id === shelfId);
        host.closeMenus();
        if (shelf) host.openShelfEditor(shelf);
        return;
      }

      const shelfBtn = ev.target.closest('[data-dd-shelf]');
      if (shelfBtn) {
        host.captureNavScrollPositions();
        host.openShelfById(shelfBtn.getAttribute('data-dd-shelf') || '');
        return;
      }

      const facetBtn = ev.target.closest('[data-dd-facet-val]');
      if (facetBtn) {
        host.captureNavScrollPositions();
        const val = facetBtn.getAttribute('data-dd-facet-val') || '';
        host.clearPrimaryScope();
        if (host.state.navSection === 'titles') host.state.titleFilter = val;
        else if (host.state.navSection === 'authors') host.state.author = val;
        else if (host.state.navSection === 'genres') host.state.bookGenre = val;
        else if (host.state.navSection === 'subjects') host.state.subject = val;
        else if (host.state.navSection === 'publishers') host.state.publisher = val;
        else if (host.state.navSection === 'years') host.state.year = Number(val) === -1 ? -1 : (Number(val) || 0);
        else if (host.state.navSection === 'folders') host.state.folderPath = val;
        else if (host.state.navSection === 'ratings') host.state.rating = Number(val) || 0;
        host.savedShelfScrollTop = 0;
        host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
        host.closeMenus();
        host.loadBooks({ append: false, resetScroll: true });
      }
    });
  }

  function toggleNavDropdown() {
    if (host.state.activeMenu === 'nav') {
      host.closeMenus();
      return;
    }
    host.closeMenus();
    host.state.activeMenu = 'nav';
    host.navTriggerEl?.classList.add('is-open');
    host.syncTopChrome();
    selectNavSection(host.state.navSection || 'personal', { preserveScroll: true });
  }

  return { getMenuAnchorTop, isGroupExpanded, toggleGroupExpansion, loadFacetsForNavSection, selectNavSection, buildPersonalTreeRowsHtml, buildNavRightRowsHtml, updateNavRightListOnly, renderNavDropdown, toggleNavDropdown };
}
