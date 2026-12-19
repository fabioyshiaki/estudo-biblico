/**
 * Vista de grupos de Pessoas e Genealogia (lote A25e): índice de grupos e detalhe do grupo, extraídos de
 * people-tree-modal.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da vista.
 */

import { bindAutoLoadSentinel, buildAutoLoadSentinelHtml } from '../core/auto-load-more.js';
import { formatReference, getBookName } from '../core/canon.js';
import { listEvents } from '../formats/events-service.js';
import { getAllPeopleGroups, getGroupDetailContext, getPeopleGroupCategories } from '../formats/people-service.js';
import { INITIAL_GROUP_MEMBERS_LIMIT, INITIAL_VERSES_LIMIT, escapeHtml, formatCompactRef, normalizeAscii } from './people-formatters.js';

export function createPeopleGroupsView(host) {
  async function openGroupDetail(groupIndex) {
    const gIdx = Number(groupIndex);
    if (!Number.isFinite(gIdx) || gIdx < 0) return;

    host.closeTopMenus();
    const seq = ++host.state.loadSeq;
    host.state.viewMode = 'groups';
    host.state.activeGroupIndex = gIdx;
    host.state.groupBookFilter = 0;
    host.state.showAllGroupMembers = false;
    host.state.showAllGroupVerses = false;
    host.state.groupRelatedEvents = [];
    host.persistPeopleState({ scrollTop: 0 });
    host.syncModeButtons();

    const ctx = await getGroupDetailContext(gIdx);
    if (seq !== host.state.loadSeq || host.activeOverlay !== host.overlay) return;

    host.state.groupDetailContext = ctx;
    host.updateHeader();
    renderGroupDetailView({ preserveScroll: false });

    if (ctx && ctx.group) {
      const qTerm = String(ctx.group.originalName || ctx.group.name || '').trim();
      const shortQuery = qTerm.replace(/^(?:the\s+)?(?:tribe\s+of|twelve|12|sons\s+of)\s+/i, '').trim();
      if (shortQuery.length >= 3) {
        listEvents({ query: shortQuery, limit: 12 })
          .then((evs) => {
            if (seq !== host.state.loadSeq || host.activeOverlay !== host.overlay || host.state.activeGroupIndex !== gIdx) return;
            host.state.groupRelatedEvents = Array.isArray(evs) ? evs : [];
            if (host.state.viewMode === 'groups' && host.state.groupRelatedEvents.length) {
              renderGroupDetailView({ preserveScroll: true });
            }
          })
          .catch(() => {});
      }
    }
  }

  function renderGroupDetailView({ preserveScroll = false } = {}) {
    if (!host.bodyEl) return;
    host.state.searchBuilt = false;
    host.state.timelineBuilt = false;

    const prevScrollTop = preserveScroll ? host.bodyEl.scrollTop : 0;
    const ctx = host.state.groupDetailContext;
    if (!ctx || !ctx.group) {
      renderGroupsIndexView();
      return;
    }

    const g = ctx.group;
    const members = Array.isArray(ctx.members) ? ctx.members : [];
    const shownMembers = host.state.showAllGroupMembers
      ? members
      : members.slice(0, INITIAL_GROUP_MEMBERS_LIMIT);
    const remainingMembers = Math.max(0, members.length - shownMembers.length);

    const bookDistHtml = host.buildBookDistSectionHtml(ctx.bookCounts, ctx.totalVerseCount, host.state.groupBookFilter, {
      clearBtnId: 'pt-clear-grp-book-filter',
      rowAttr: 'data-pt-grp-book-filter'
    });

    const allVerses = Array.isArray(ctx.verses) ? ctx.verses : [];
    const firstVerse = allVerses.length ? allVerses[0] : null;
    const filteredVerses = host.state.groupBookFilter > 0
      ? allVerses.filter(([b]) => Number(b) === Number(host.state.groupBookFilter))
      : allVerses;
    const visibleVerses = host.state.showAllGroupVerses
      ? filteredVerses
      : filteredVerses.slice(0, INITIAL_VERSES_LIMIT);
    const remainingVerses = Math.max(0, filteredVerses.length - visibleVerses.length);
    const activeFilterBookName = host.state.groupBookFilter > 0 ? (getBookName(host.state.groupBookFilter) || '') : '';

    const versesTitle = activeFilterBookName
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length.toLocaleString('pt-BR')})`
      : `Passagens relacionadas (${ctx.totalVerseCount > allVerses.length ? `${allVerses.length.toLocaleString('pt-BR')} principais de ${Number(ctx.totalVerseCount).toLocaleString('pt-BR')}` : allVerses.length.toLocaleString('pt-BR')})`;

    const versesHtml = allVerses.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">${escapeHtml(versesTitle)}</span>
            ${activeFilterBookName ? '<button type="button" class="pt-mini-btn" id="pt-clear-grp-book-filter-2">Mostrar todos</button>' : ''}
          </div>
          <div class="pt-verses-wrap">
            ${visibleVerses.length
              ? visibleVerses.map(([b, c, v]) => `
                  <button
                    type="button"
                    class="pt-verse-chip"
                    data-pt-nav-book="${b}"
                    data-pt-nav-chap="${c}"
                    data-pt-nav-verse="${v}"
                    title="${escapeHtml(formatReference(b, c, v))}"
                  >${escapeHtml(formatCompactRef(b, c, v))}</button>
                `).join('')
              : '<span class="pt-section-sub">As passagens deste livro estão além da amostra principal.</span>'}
            ${remainingVerses > 0
              ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-grp-verses', text: `Carregando mais passagens (${remainingVerses.toLocaleString('pt-BR')} restantes)...` })
              : ''}
          </div>
        </section>
      `
      : '';

    const relEvents = Array.isArray(host.state.groupRelatedEvents) ? host.state.groupRelatedEvents : [];
    const eventsHtml = relEvents.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Eventos relacionados (${relEvents.length.toLocaleString('pt-BR')})</span>
          </div>
          <div class="pt-group-events-list">
            ${relEvents.map((ev) => {
              const metaBits = [ev.yearLabel, ev.eraShortLabel, ev.firstRangeLabel].filter(Boolean).join(' • ');
              return `
                <div class="pt-group-event-row" style="--ev-era-color:${escapeHtml(ev.eraColor || '#2561a0')};">
                  <div class="pt-group-event-left">
                    <div>
                      <div class="pt-group-event-title">${escapeHtml(ev.title)}</div>
                      ${metaBits ? `<div class="pt-group-event-meta">${escapeHtml(metaBits)}</div>` : ''}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `
      : '';

    host.bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card pt-focus-card" style="--pt-gender-accent:${escapeHtml(g.categoryColor || '#2f6f9f')};">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(g.name)}</h2>
            </div>
          </div>

          <div class="pt-quick-bar">
            <div class="pt-quick-group">
              <button type="button" class="pt-quick-btn" id="pt-grp-back-list">&larr; Todos os grupos</button>
            </div>
            ${firstVerse ? `
              <div class="pt-quick-group">
                <button
                  type="button"
                  class="pt-quick-btn pt-quick-btn--primary"
                  data-pt-nav-book="${firstVerse[0]}"
                  data-pt-nav-chap="${firstVerse[1]}"
                  data-pt-nav-verse="${firstVerse[2]}"
                >Abrir ${escapeHtml(formatCompactRef(firstVerse[0], firstVerse[1], firstVerse[2]))}</button>
              </div>
            ` : ''}
          </div>

          <div class="pt-badges-row">
            <span class="pt-meta-badge pt-meta-badge--proper">${escapeHtml(g.categoryLabel || 'Grupo bíblico')}</span>
            <span class="pt-meta-badge pt-meta-badge--mentions">${members.length.toLocaleString('pt-BR')} ${members.length === 1 ? 'membro' : 'membros'}</span>
            ${ctx.totalVerseCount > 0 ? `<span class="pt-meta-badge">${Number(ctx.totalVerseCount).toLocaleString('pt-BR')} ${ctx.totalVerseCount === 1 ? 'passagem' : 'passagens'}</span>` : ''}
          </div>

          ${g.description ? `<p class="pt-group-detail-desc">${escapeHtml(g.description)}</p>` : ''}
        </section>

        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Membros (${members.length.toLocaleString('pt-BR')})</span>
            <span class="pt-section-sub">Toque em um membro para abrir a árvore</span>
          </div>
          <div class="${shownMembers.length > 1 ? 'pt-rel-grid' : 'pt-rel-list'}">
            ${shownMembers.length
              ? shownMembers.map((m) => host.buildPersonCardHtml(m)).join('')
              : '<span class="pt-section-sub">Nenhum membro vinculado diretamente na base.</span>'}
          </div>
          ${remainingMembers > 0
            ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-grp-members', text: `Carregando mais membros (${remainingMembers.toLocaleString('pt-BR')} restantes)...` })
            : ''}
        </section>

        ${bookDistHtml}
        ${versesHtml}
        ${eventsHtml}

        <div class="pt-source-foot">
          Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')}
        </div>
      </div>
    `;

    if (preserveScroll) {
      host.bodyEl.scrollTop = prevScrollTop;
    } else if (!host.applyPendingScrollIfAny()) {
      host.bodyEl.scrollTop = 0;
    }

    host.bodyEl.querySelector('#pt-grp-back-list')?.addEventListener('click', () => {
      host.state.activeGroupIndex = -1;
      host.state.groupDetailContext = null;
      host.state.groupRelatedEvents = [];
      host.state.groupBookFilter = 0;
      host.persistPeopleState({ scrollTop: 0 });
      host.syncModeButtons();
      host.updateHeader();
      renderGroupsIndexView();
    });

    bindAutoLoadSentinel(host.bodyEl, '#pt-btn-more-grp-members', () => {
      host.state.showAllGroupMembers = true;
      renderGroupDetailView({ preserveScroll: true });
    }, { root: host.bodyEl });

    bindAutoLoadSentinel(host.bodyEl, '#pt-btn-more-grp-verses', () => {
      host.state.showAllGroupVerses = true;
      renderGroupDetailView({ preserveScroll: true });
    }, { root: host.bodyEl });

    host.bodyEl.querySelectorAll('[data-pt-grp-book-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bId = Number(btn.getAttribute('data-pt-grp-book-filter')) || 0;
        host.state.groupBookFilter = host.state.groupBookFilter === bId ? 0 : bId;
        host.state.showAllGroupVerses = false;
        renderGroupDetailView({ preserveScroll: true });
      });
    });

    const clearGrpBook = () => {
      host.state.groupBookFilter = 0;
      host.state.showAllGroupVerses = false;
      renderGroupDetailView({ preserveScroll: true });
    };
    host.bodyEl.querySelector('#pt-clear-grp-book-filter')?.addEventListener('click', clearGrpBook);
    host.bodyEl.querySelector('#pt-clear-grp-book-filter-2')?.addEventListener('click', clearGrpBook);

    host.bindPersonAndVerseClicks(host.bodyEl);
  }

  function renderGroupsIndexView() {
    if (!host.bodyEl) return;
    host.state.searchBuilt = false;
    host.state.timelineBuilt = false;

    const allGroups = getAllPeopleGroups();
    const categories = getPeopleGroupCategories();

    const filterGroups = () => {
      const q = normalizeAscii(host.state.groupSearchQuery);
      const list = allGroups.filter((g) => {
        if (host.state.groupCategoryFilter !== 'all' && g.category !== host.state.groupCategoryFilter) return false;
        if (host.state.hideEmptyGroups && !(Number(g.memberCount) > 0)) return false;
        if (!q) return true;
        return normalizeAscii(`${g.name} ${g.originalName} ${g.categoryLabel || ''} ${g.description || ''}`).includes(q);
      });
      list.sort((a, b) => {
        if (host.state.groupSort === 'verses') {
          return ((Number(b.totalVerseCount) || 0) - (Number(a.totalVerseCount) || 0)) ||
            ((Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)) ||
            a.name.localeCompare(b.name, 'pt');
        }
        if (host.state.groupSort === 'name') {
          return a.name.localeCompare(b.name, 'pt');
        }
        return ((Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)) ||
          ((Number(b.totalVerseCount) || 0) - (Number(a.totalVerseCount) || 0)) ||
          a.name.localeCompare(b.name, 'pt');
      });
      return list;
    };

    const buildCardsHtml = (list) => {
      if (!list.length) {
        return `
          <div class="pt-empty-card" style="grid-column:1 / -1;">
            <p>Nenhum grupo encontrado para este filtro.</p>
            ${host.hasGroupIndexFilter() ? '<div style="margin-top:10px;"><button type="button" class="pt-mini-btn" id="pt-grp-empty-clear">Limpar filtros</button></div>' : ''}
          </div>
        `;
      }
      return list.map((g) => {
        const count = Number(g.memberCount) || 0;
        const vCount = Number(g.totalVerseCount) || 0;
        return `
          <button type="button" class="pt-group-card${count === 0 ? ' is-empty' : ''}" data-pt-open-group="${g.index}" style="--pt-cat-color:${escapeHtml(g.categoryColor || '#64748b')};">
            <div class="pt-group-card-top">
              <span class="pt-group-card-title">${escapeHtml(g.name)}</span>
              <span class="pt-person-arrow">&rsaquo;</span>
            </div>
            <div class="pt-group-card-meta">
              <span>${escapeHtml(g.categoryLabel || 'Grupo')}</span>
              <span>•</span>
              <span><strong>${count.toLocaleString('pt-BR')}</strong> ${count === 1 ? 'membro' : 'membros'}</span>
              ${vCount > 0 ? `<span>• ${vCount.toLocaleString('pt-BR')} pass.</span>` : ''}
            </div>
            ${g.description ? `<div class="pt-group-card-desc">${escapeHtml(g.description)}</div>` : ''}
          </button>
        `;
      }).join('');
    };

    const catStripHtml = [
      `<button type="button" class="pt-strip-btn${host.state.groupCategoryFilter === 'all' ? ' is-active' : ''}" data-pt-gcat="all" style="--pt-cat-color:var(--accent);">Todos (${allGroups.length.toLocaleString('pt-BR')})</button>`,
      ...categories.map((c) => (
        `<button type="button" class="pt-strip-btn${host.state.groupCategoryFilter === c.id ? ' is-active' : ''}" data-pt-gcat="${escapeHtml(c.id)}" style="--pt-cat-color:${escapeHtml(c.color || '#64748b')};">${escapeHtml(c.shortLabel)} (${(Number(c.count) || 0).toLocaleString('pt-BR')})</button>`
      ))
    ].join('');

    const filtered = filterGroups();
    const emptyCount = allGroups.filter((g) => !(Number(g.memberCount) > 0)).length;

    host.bodyEl.innerHTML = `
      <div class="pt-groups-wrap">
        <div class="pt-groups-top-controls${host.docked ? ' hidden' : ''}">
          <div class="pt-search-box">
            <input
              type="search"
              class="pt-search-input"
              id="pt-group-search-input"
              placeholder="Buscar tribo, apóstolos, profetas, sacerdotes, reis, povos..."
              value="${escapeHtml(host.state.groupSearchQuery)}"
              autocomplete="off"
            />
          </div>
        </div>

        <div class="pt-inline-strip-wrap">
          <div class="pt-inline-strip" id="pt-group-cat-bar" role="tablist" aria-label="Categorias de grupos bíblicos">
            ${catStripHtml}
          </div>
          <div class="pt-inline-meta-row">
            <span class="pt-search-meta" id="pt-group-meta">${filtered.length.toLocaleString('pt-BR')} ${filtered.length === 1 ? 'grupo' : 'grupos'}</span>
            ${emptyCount > 0 ? `
              <button type="button" class="pt-strip-toggle${host.state.hideEmptyGroups ? ' is-active' : ''}" id="pt-grp-toggle-empty">
                ${host.state.hideEmptyGroups ? 'Mostrando só com membros' : `Ocultar vazios (${emptyCount.toLocaleString('pt-BR')})`}
              </button>
            ` : ''}
          </div>
        </div>

        <div class="pt-group-list-grid" id="pt-group-list-grid">
          ${buildCardsHtml(filtered)}
        </div>
      </div>
    `;

    if (!host.applyPendingScrollIfAny()) {
      host.bodyEl.scrollTop = 0;
    }

    const searchInp = host.bodyEl.querySelector('#pt-group-search-input');
    const gridEl = host.bodyEl.querySelector('#pt-group-list-grid');
    const metaEl = host.bodyEl.querySelector('#pt-group-meta');

    searchInp?.addEventListener('input', () => {
      host.state.groupSearchQuery = searchInp.value || '';
      host.persistPeopleState({ scrollTop: 0 });
      host.syncUnifiedTopbar();
      const next = filterGroups();
      if (metaEl) metaEl.textContent = `${next.length.toLocaleString('pt-BR')} ${next.length === 1 ? 'grupo' : 'grupos'}`;
      if (gridEl) gridEl.innerHTML = buildCardsHtml(next);
    });

    host.bodyEl.querySelector('#pt-group-cat-bar')?.addEventListener('click', (ev) => {
      const chip = ev.target.closest('[data-pt-gcat]');
      if (!chip) return;
      host.state.groupCategoryFilter = chip.getAttribute('data-pt-gcat') || 'all';
      host.persistPeopleState({ scrollTop: 0 });
      host.syncUnifiedTopbar();
      renderGroupsIndexView();
    });

    host.bodyEl.querySelector('#pt-grp-toggle-empty')?.addEventListener('click', () => {
      host.state.hideEmptyGroups = !host.state.hideEmptyGroups;
      host.persistPeopleState({ scrollTop: 0 });
      host.syncUnifiedTopbar();
      renderGroupsIndexView();
    });

    gridEl?.addEventListener('click', (ev) => {
      if (ev.target.closest('#pt-grp-empty-clear')) {
        host.state.groupCategoryFilter = 'all';
        host.state.groupSearchQuery = '';
        host.state.groupSort = 'members';
        host.state.hideEmptyGroups = false;
        host.persistPeopleState({ scrollTop: 0 });
        host.syncUnifiedTopbar();
        renderGroupsIndexView();
        return;
      }
      const card = ev.target.closest('[data-pt-open-group]');
      if (!card) return;
      const gIdx = Number(card.getAttribute('data-pt-open-group'));
      if (Number.isFinite(gIdx) && gIdx >= 0) {
        openGroupDetail(gIdx);
      }
    });
  }

  return { openGroupDetail, renderGroupDetailView, renderGroupsIndexView };
}
