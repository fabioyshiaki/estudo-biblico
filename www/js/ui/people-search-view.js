/**
 * Vista de busca de Pessoas e Genealogia (lote A25e): busca com filtros e rolagem infinita (sem corte fixo), extraídos de
 * people-tree-modal.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da vista.
 */

import { getAllPeopleGroups, searchPeople } from '../formats/people-service.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import { renderEndOfList } from './evidence-ui.js';
import { escapeHtml, formatPersonSubtitle, getPersonDisplayName, normalizeAscii } from './people-formatters.js';

const SEARCH_PAGE_SIZE = 90;

export function createPeopleSearchView(host) {
  // Rolagem infinita da busca (lote A25e): páginas de 90 via sentinela,
  // sem corte fixo e sem botão "Mostrar mais".
  let searchExhausted = false;
  let searchLoadingMore = false;
  function syncSearchFilterControls() {
    if (!host.bodyEl) return;
    host.bodyEl.querySelectorAll('[data-pt-fgender]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fgender') || '') === host.state.filterGender);
    });
    host.bodyEl.querySelectorAll('[data-pt-fproper]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fproper') || 'all') === host.state.filterProper);
    });
    host.bodyEl.querySelectorAll('[data-pt-fsort]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fsort') || 'mentions') === host.state.searchSort);
    });
    const clearBtn = host.bodyEl.querySelector('#pt-clear-filters');
    if (clearBtn) {
      clearBtn.style.display = host.hasAnySearchFilter() ? '' : 'none';
    }
    host.syncUnifiedTopbar();
  }

  async function runSearchAndRender(append = false) {
    const listBox = host.bodyEl && host.bodyEl.querySelector('#pt-search-results');
    const metaBox = host.bodyEl && host.bodyEl.querySelector('#pt-search-meta');
    if (!listBox) return;
    if (append && (searchExhausted || searchLoadingMore)) return;
    if (!append) {
      searchExhausted = false;
      searchLoadingMore = false;
    } else {
      searchLoadingMore = true;
    }

    const seq = ++host.state.loadSeq;
    const offset = append ? host.state.searchResults.length : 0;
    const page = await searchPeople(host.state.searchQuery, {
      limit: SEARCH_PAGE_SIZE,
      offset,
      groupIndex: host.state.selectedGroupIdx,
      gender: host.state.filterGender,
      properFilter: host.state.filterProper,
      sortBy: host.state.searchSort
    });
    if (seq !== host.state.loadSeq || host.activeOverlay !== host.overlay) return;
    searchLoadingMore = false;
    searchExhausted = page.length < SEARCH_PAGE_SIZE;

    const rows = append ? host.state.searchResults.concat(page) : page;
    host.state.searchResults = rows;
    syncSearchFilterControls();

    if (metaBox) {
      if (!rows.length) {
        metaBox.textContent = 'Nenhum resultado para os filtros atuais.';
      } else {
        const suffix = searchExhausted ? '' : ' (role para carregar mais)';
        metaBox.textContent = `${rows.length.toLocaleString('pt-BR')} ${rows.length === 1 ? 'personagem encontrado' : 'personagens encontrados'}${suffix}`;
      }
    }

    if (!rows.length) {
      listBox.innerHTML = '<div class="pt-empty-card"><p>Nenhum personagem encontrado com esse filtro.</p></div>';
      return;
    }

    // Rodada 3, proposta 5: homônimo ganha o dado que o distingue.
    const nameCounts = new Map();
    rows.forEach((p) => {
      const key = normalizeAscii(getPersonDisplayName(p));
      nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    });
    listBox.innerHTML = rows.map((p) => {
      const isHomonym = nameCounts.get(normalizeAscii(getPersonDisplayName(p))) > 1;
      const groupName = Array.isArray(p.groups) && p.groups[0] ? p.groups[0].name : '';
      const subText = formatPersonSubtitle(p);
      const homonymParts = [groupName, p.birthPlace?.name]
        .filter((x) => x && !subText.includes(x));
      if (!homonymParts.length && p.lifespanLabel && !subText.includes(p.lifespanLabel)) {
        homonymParts.push(p.lifespanLabel);
      }
      const homonymNote = isHomonym && !p.disambiguation ? homonymParts.join(' · ') : '';
      return host.buildPersonCardHtml(p, {
        isFocus: Number(p.id) === Number(host.state.activePersonId),
        homonymNote
      });
    }).join('') + (searchExhausted
      ? (rows.length > SEARCH_PAGE_SIZE ? renderEndOfList(`Fim da lista — ${rows.length.toLocaleString('pt-BR')} personagens.`) : '')
      : buildAutoLoadSentinelHtml({ id: 'pt-search-more', text: 'Carregando mais personagens...' }));
    host.bindPersonAndVerseClicks(listBox);
    if (!searchExhausted) {
      bindAutoLoadSentinel(host.bodyEl, '#pt-search-more', () => {
        runSearchAndRender(true);
      }, { root: host.bodyEl });
    }
    if (!append) host.applyPendingScrollIfAny();
  }

  function renderSearchView() {
    if (!host.bodyEl) return;
    host.state.timelineBuilt = false;

    if (!host.state.searchBuilt) {
      const allGroups = getAllPeopleGroups();
      const groupOptionsHtml = allGroups.map((g) => {
        const countTag = g.memberCount > 0 ? ` (${Number(g.memberCount).toLocaleString('pt-BR')})` : '';
        return `<option value="${g.index}"${host.state.selectedGroupIdx === g.index ? ' selected' : ''}>${escapeHtml(g.name)}${escapeHtml(countTag)}</option>`;
      }).join('');

      host.bodyEl.innerHTML = `
        <div class="pt-search-wrap">
          <div class="ds-surface-group">
            <div class="pt-search-box">
              <input
                type="search"
                class="pt-search-input"
                id="pt-search-input"
                placeholder="Nome, epíteto, apelido, local ou grupo (ex.: Davi, Batista, Belém)..."
                value="${escapeHtml(host.state.searchQuery)}"
                autocomplete="off"
              />
            </div>

            <div class="pt-group-filter-row">
              ${allGroups.length ? `
                <select class="pt-group-select" id="pt-group-select" aria-label="Filtrar por grupo bíblico">
                  <option value="-1">Todos os grupos (${allGroups.length.toLocaleString('pt-BR')})</option>
                  ${groupOptionsHtml}
                </select>
              ` : ''}
              <button type="button" class="pt-mini-clear-btn" id="pt-clear-filters" style="${host.hasAnySearchFilter() ? '' : 'display:none;'}">Limpar filtros</button>
            </div>

            <div class="pt-filter-chips-bar pt-filter-groups" id="pt-filter-chips-bar">
              <div class="pt-filter-group"><span class="pt-filter-group-label">Quem</span>
              <button type="button" class="pt-filter-chip${host.state.filterGender === '' ? ' is-active' : ''}" data-pt-fgender="">Todos</button>
              <button type="button" class="pt-filter-chip${host.state.filterGender === 'M' ? ' is-active' : ''}" data-pt-fgender="M">Homens</button>
              <button type="button" class="pt-filter-chip${host.state.filterGender === 'F' ? ' is-active' : ''}" data-pt-fgender="F">Mulheres</button></div>
              <div class="pt-filter-group"><span class="pt-filter-group-label">Tipo</span>
              <button type="button" class="pt-filter-chip${host.state.filterProper === 'all' ? ' is-active' : ''}" data-pt-fproper="all">Qualquer tipo</button>
              <button type="button" class="pt-filter-chip${host.state.filterProper === 'proper' ? ' is-active' : ''}" data-pt-fproper="proper">Nomes próprios</button>
              <button type="button" class="pt-filter-chip${host.state.filterProper === 'anonymous' ? ' is-active' : ''}" data-pt-fproper="anonymous">Anônimos</button></div>
              <div class="pt-filter-group"><span class="pt-filter-group-label">Ordenar por</span>
              <button type="button" class="pt-filter-chip${host.state.searchSort === 'mentions' ? ' is-active' : ''}" data-pt-fsort="mentions">Menções</button>
              <button type="button" class="pt-filter-chip${host.state.searchSort === 'name' ? ' is-active' : ''}" data-pt-fsort="name">A–Z</button>
              <button type="button" class="pt-filter-chip${host.state.searchSort === 'chronological' ? ' is-active' : ''}" data-pt-fsort="chronological">Época</button></div>
            </div>
          </div>

          <div class="pt-search-meta" id="pt-search-meta"></div>
          <div class="pt-rel-grid" id="pt-search-results"></div>
        </div>
      `;

      host.state.searchBuilt = true;
      if (host.pendingRestoreScroll <= 0) {
        host.bodyEl.scrollTop = 0;
      }

      const input = host.bodyEl.querySelector('#pt-search-input');
      const groupSelect = host.bodyEl.querySelector('#pt-group-select');

      input?.addEventListener('input', () => {
        host.state.searchQuery = input.value || '';
        host.persistPeopleState({ scrollTop: 0 });
        host.syncUnifiedTopbar();
        if (host.searchDebounce) window.clearTimeout(host.searchDebounce);
        host.searchDebounce = window.setTimeout(() => {
          runSearchAndRender();
        }, 150);
      });

      groupSelect?.addEventListener('change', () => {
        const val = Number(groupSelect.value);
        host.state.selectedGroupIdx = Number.isFinite(val) ? val : -1;
        host.persistPeopleState({ scrollTop: 0 });
        runSearchAndRender();
      });

      host.bodyEl.querySelector('#pt-filter-chips-bar')?.addEventListener('click', (ev) => {
        const gBtn = ev.target.closest('[data-pt-fgender]');
        if (gBtn) {
          host.state.filterGender = gBtn.getAttribute('data-pt-fgender') || '';
          host.persistPeopleState({ scrollTop: 0 });
          runSearchAndRender();
          return;
        }
        const pBtn = ev.target.closest('[data-pt-fproper]');
        if (pBtn) {
          host.state.filterProper = pBtn.getAttribute('data-pt-fproper') || 'all';
          host.persistPeopleState({ scrollTop: 0 });
          runSearchAndRender();
          return;
        }
        const sBtn = ev.target.closest('[data-pt-fsort]');
        if (sBtn) {
          host.state.searchSort = sBtn.getAttribute('data-pt-fsort') || 'mentions';
          host.persistPeopleState({ scrollTop: 0 });
          runSearchAndRender();
        }
      });

      host.bodyEl.querySelector('#pt-clear-filters')?.addEventListener('click', () => {
        host.state.searchQuery = '';
        host.state.selectedGroupIdx = -1;
        host.state.filterGender = '';
        host.state.filterProper = 'all';
        host.state.searchSort = 'mentions';
        if (input) input.value = '';
        if (groupSelect) groupSelect.value = '-1';
        host.persistPeopleState({ scrollTop: 0 });
        runSearchAndRender();
      });
    }

    runSearchAndRender();
  }

  return { syncSearchFilterControls, runSearchAndRender, renderSearchView };
}
