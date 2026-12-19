/**
 * Linha do tempo de Pessoas e Genealogia (lote A25e): gráfico de vidas por época e filtros de era, extraídos de
 * people-tree-modal.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da vista.
 */

import { getAllDatedPeople } from '../formats/people-service.js';
import { arePeopleContemporaries, escapeHtml, getPersonDisplayName, getPersonLifeSpanYears, getTimelinePersonLabel, getValidAgeYears, hasBothValidLifeYears, normalizeAscii, personHasAnyTimelineDate } from './people-formatters.js';
import { syncPeopleTimelineDropdownUi } from './people-tree-topbar.js';

export function createPeopleTimelineView(host) {
  function getTimelineFocusPerson() {
    if (host.state.activePersonId > 0 && Array.isArray(host.state.timelinePeopleCache)) {
      const found = host.state.timelinePeopleCache.find((p) => Number(p.id) === Number(host.state.activePersonId));
      if (found) return found;
    }
    const ctxP = host.state.familyContext && host.state.familyContext.person;
    if (ctxP && Number(ctxP.id) === Number(host.state.activePersonId)) return ctxP;
    return null;
  }

  function getTimelineBounds(eraFilter) {
    if (eraFilter === 'patriarchs') return { start: -4004, end: -1800, label: 'Patriarcas (4004–1800 a.C.)' };
    if (eraFilter === 'exodus_judges') return { start: -1800, end: -1050, label: 'Êxodo e Juízes (1800–1050 a.C.)' };
    if (eraFilter === 'monarchy') return { start: -1050, end: -586, label: 'Reis e Profetas (1050–586 a.C.)' };
    if (eraFilter === 'exile') return { start: -586, end: -5, label: 'Exílio e Retorno (586–5 a.C.)' };
    if (eraFilter === 'nt') return { start: -100, end: 100, label: 'Novo Testamento (100 a.C.–100 d.C.)' };
    return { start: -4004, end: 100, label: 'Toda a cronologia (4004 a.C.–100 d.C.)' };
  }

  function formatTimelineYearAxisLabel(year) {
    const y = Math.round(year);
    if (y === 0) return '1 a.C.';
    return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
  }

  function updateTimelineChart({ scrollToFocus = false } = {}) {
    if (!host.bodyEl || !Array.isArray(host.state.timelinePeopleCache)) return;

    const allDated = host.state.timelinePeopleCache;
    const bounds = getTimelineBounds(host.state.timelineEra);
    const span = Math.max(1, bounds.end - bounds.start);
    const qNorm = normalizeAscii(host.state.timelineQuery);
    const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    const focusPerson = getTimelineFocusPerson();
    const canContemp = Boolean(focusPerson && personHasAnyTimelineDate(focusPerson));
    if (!canContemp && host.state.timelineOnlyContemp) {
      host.state.timelineOnlyContemp = false;
    }

    const nameFreq = new Map();
    for (const p of allDated) {
      if (!p || p.isNonMortal || p.isDivine) continue;
      const key = normalizeAscii(p.name);
      if (key) nameFreq.set(key, (nameFreq.get(key) || 0) + 1);
    }
    const dupNormNames = new Set();
    for (const [k, count] of nameFreq.entries()) {
      if (count > 1) dupNormNames.add(k);
    }

    const eraAndQueryFiltered = allDated.filter((p) => {
      if (!p || p.isNonMortal || p.isDivine) return false;
      const b = p.birthYear !== null ? p.birthYear : p.deathYear;
      const d = p.deathYear !== null ? p.deathYear : p.birthYear;
      if (b === null && d === null) return false;
      const pStart = Math.min(b ?? d, d ?? b);
      const pEnd = Math.max(b ?? d, d ?? b);
      if (!(pEnd >= bounds.start && pStart <= bounds.end)) return false;

      if (qTokens.length) {
        const hay = normalizeAscii(
          `${p.name} ${p.originalName || ''} ${p.surname || ''} ${p.disambiguation || ''} ${p.lifespanLabel || ''}`
        );
        for (const tok of qTokens) {
          if (!hay.includes(tok)) return false;
        }
      }
      return true;
    });

    const totalInEra = eraAndQueryFiltered.length;
    const totalBothInEra = eraAndQueryFiltered.filter(hasBothValidLifeYears).length;

    let filtered = host.state.timelineCompleteness === 'both'
      ? eraAndQueryFiltered.filter(hasBothValidLifeYears)
      : eraAndQueryFiltered;

    const contempCount = canContemp
      ? filtered.filter((p) => Number(p.id) !== Number(focusPerson.id) && arePeopleContemporaries(focusPerson, p)).length
      : 0;

    if (host.state.timelineOnlyContemp && canContemp) {
      filtered = filtered.filter((p) => Number(p.id) === Number(focusPerson.id) || arePeopleContemporaries(focusPerson, p));
    }

    filtered = filtered.slice();
    filtered.sort((a, b) => {
      if (host.state.timelineSort === 'lifespan') {
        const aAge = getValidAgeYears(a) || -1;
        const bAge = getValidAgeYears(b) || -1;
        if (bAge !== aAge) return bAge - aAge;
        return (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt');
      }
      if (host.state.timelineSort === 'mentions') {
        if (b.verseCount !== a.verseCount) return b.verseCount - a.verseCount;
        return a.name.localeCompare(b.name, 'pt');
      }
      if (host.state.timelineSort === 'name') {
        return a.name.localeCompare(b.name, 'pt');
      }
      const aStart = a.birthYear !== null ? a.birthYear : a.deathYear;
      const bStart = b.birthYear !== null ? b.birthYear : b.deathYear;
      if (aStart !== bStart) return aStart - bStart;
      return (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt');
    });

    const summaryText = `${bounds.label} • ${filtered.length.toLocaleString('pt-BR')} ${filtered.length === 1 ? 'personagem' : 'personagens'}`;
    host.state.timelineStats = { totalInEra, totalBothInEra, summaryText };

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
      pct: frac * 100,
      label: formatTimelineYearAxisLabel(bounds.start + span * frac)
    }));

    // Linha vertical de referência para o nascimento do personagem em foco
    let focusGuidePct = null;
    if (canContemp) {
      const fSpan = getPersonLifeSpanYears(focusPerson);
      if (fSpan && fSpan.start >= bounds.start && fSpan.start <= bounds.end) {
        focusGuidePct = Math.max(0, Math.min(100, ((fSpan.start - bounds.start) / span) * 100));
      }
    }

    const rowsHtml = filtered.map((p) => {
      const hasBirth = p.birthYear !== null && Number.isFinite(Number(p.birthYear));
      const hasDeath = p.deathYear !== null && Number.isFinite(Number(p.deathYear));
      const validAge = getValidAgeYears(p);
      const useDeath = hasDeath && (!hasBirth || validAge !== null);

      const rawStart = hasBirth ? Number(p.birthYear) : Number(p.deathYear);
      const rawEnd = useDeath ? Number(p.deathYear) : rawStart;
      const pStart = Math.min(rawStart, rawEnd);
      const pEnd = Math.max(rawStart, rawEnd);

      const leftPct = Math.max(0, Math.min(100, ((pStart - bounds.start) / span) * 100));
      const rightPct = Math.max(0, Math.min(100, ((pEnd - bounds.start) / span) * 100));
      const isPoint = !hasBirth || !useDeath || pStart === pEnd;
      const widthPct = isPoint ? 0 : Math.max(1.5, rightPct - leftPct);

      const barClasses = [
        'pt-tl-bar',
        p.gender === 'F' ? 'pt-tl-bar--female' : '',
        isPoint ? 'pt-tl-bar--point' : ''
      ].filter(Boolean).join(' ');

      const barStyle = isPoint
        ? `left:${leftPct.toFixed(2)}%;`
        : `left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;`;

      const isFocus = Number(p.id) === Number(host.state.activePersonId);
      const spanTag = validAge ? `${validAge.toLocaleString('pt-BR')}a` : '';
      const displayLabel = getTimelinePersonLabel(p, dupNormNames);

      return `
        <button type="button" class="pt-tl-row${isFocus ? ' is-focus' : ''}" data-pt-open-id="${p.id}" title="${escapeHtml(`${displayLabel} (${p.lifespanLabel || ''})`)}">
          <div class="pt-tl-person-col">
            <span class="pt-tl-name">${escapeHtml(displayLabel)}</span>
            <span class="pt-tl-years">${escapeHtml(p.lifespanLabel || '—')}</span>
          </div>
          <div class="pt-tl-track">
            ${focusGuidePct !== null ? `<span class="pt-tl-focus-guide" style="left:${focusGuidePct.toFixed(2)}%;" aria-hidden="true"></span>` : ''}
            <span class="${barClasses}" style="${barStyle}"></span>
            ${spanTag ? `<span class="pt-tl-span-tag">${escapeHtml(spanTag)}</span>` : ''}
          </div>
        </button>
      `;
    }).join('');

    host.bodyEl.querySelectorAll('[data-pt-tl-era]').forEach((chip) => {
      chip.classList.toggle('is-active', (chip.getAttribute('data-pt-tl-era') || 'all') === host.state.timelineEra);
    });
    host.bodyEl.querySelectorAll('[data-pt-tl-comp]').forEach((chip) => {
      const mode = chip.getAttribute('data-pt-tl-comp') || 'all';
      chip.classList.toggle('is-active', mode === host.state.timelineCompleteness);
      if (mode === 'all') {
        chip.textContent = `Todos com data (${totalInEra.toLocaleString('pt-BR')})`;
      } else if (mode === 'both') {
        chip.textContent = `Nascimento e morte (${totalBothInEra.toLocaleString('pt-BR')})`;
      }
    });

    const summaryEl = host.bodyEl.querySelector('#pt-tl-summary');
    if (summaryEl) {
      summaryEl.textContent = summaryText;
    }

    const focusBannerHost = host.bodyEl.querySelector('#pt-tl-focus-banner-host');
    if (focusBannerHost) {
      if (canContemp) {
        const fName = getPersonDisplayName(focusPerson);
        const fLife = focusPerson.lifespanLabel || '';
        focusBannerHost.innerHTML = `
          <div class="pt-tl-focus-banner">
            <div class="pt-tl-focus-banner-info">
              <strong>${escapeHtml(fName)}</strong>
              ${fLife ? `<span class="pt-tl-focus-banner-meta">${escapeHtml(fLife)}</span>` : ''}
              <span class="pt-tl-focus-banner-meta">• ${contempCount.toLocaleString('pt-BR')} contemporâneo${contempCount === 1 ? '' : 's'}</span>
            </div>
            <div class="pt-tl-focus-banner-actions">
              <button type="button" class="pt-strip-toggle${host.state.timelineOnlyContemp ? ' is-active' : ''}" id="pt-tl-banner-contemp">
                ${host.state.timelineOnlyContemp ? 'Só contemporâneos' : 'Ver contemporâneos'}
              </button>
              <button type="button" class="pt-strip-toggle" data-pt-open-id="${focusPerson.id}">Abrir ficha</button>
            </div>
          </div>
        `;
        focusBannerHost.querySelector('#pt-tl-banner-contemp')?.addEventListener('click', () => {
          host.state.timelineOnlyContemp = !host.state.timelineOnlyContemp;
          updateTimelineChart({ scrollToFocus: false });
          host.bodyEl.scrollTop = 0;
        });
        host.bindPersonAndVerseClicks(focusBannerHost);
      } else {
        focusBannerHost.innerHTML = '';
      }
    }

    if (host.state.activeTopMenu === 'secondary' && host.state.viewMode === 'timeline') {
      syncPeopleTimelineDropdownUi(host.menuHostEl, {
        timelineEra: host.state.timelineEra,
        timelineCompleteness: host.state.timelineCompleteness,
        timelineSort: host.state.timelineSort,
        timelineOnlyContemp: host.state.timelineOnlyContemp,
        totalInEra,
        totalBothInEra,
        summaryText,
        hasFilter: host.hasTimelineFilter()
      });
    }
    host.syncUnifiedTopbar();

    const chartEl = host.bodyEl.querySelector('#pt-tl-chart');
    if (chartEl) {
      const emptyHtml = `
        <div class="pt-empty-card">
          <p>Nenhum personagem com data neste recorte.</p>
          ${host.hasTimelineFilter() ? '<div style="margin-top:10px;"><button type="button" class="pt-mini-btn" id="pt-tl-empty-clear">Limpar filtros</button></div>' : ''}
        </div>
      `;
      chartEl.innerHTML = `
        <div class="pt-tl-scale-axis">
          ${ticks.map((t) => `<span class="pt-tl-scale-tick" style="left:${t.pct.toFixed(1)}%;">${escapeHtml(t.label)}</span>`).join('')}
        </div>
        ${rowsHtml || emptyHtml}
      `;
      chartEl.querySelector('#pt-tl-empty-clear')?.addEventListener('click', () => {
        host.state.timelineQuery = '';
        host.state.timelineEra = 'all';
        host.state.timelineCompleteness = 'all';
        host.state.timelineSort = 'chronological';
        host.state.timelineOnlyContemp = false;
        const inlineInp = host.bodyEl && host.bodyEl.querySelector('#pt-tl-search-input');
        if (inlineInp) inlineInp.value = '';
        host.persistPeopleState({ scrollTop: 0 });
        updateTimelineChart({ scrollToFocus: false });
      });
      host.bindPersonAndVerseClicks(chartEl);
    }

    if (scrollToFocus) {
      if (!host.applyPendingScrollIfAny()) {
        const focusRow = host.bodyEl.querySelector('.pt-tl-row.is-focus');
        if (focusRow) {
          window.requestAnimationFrame(() => {
            focusRow.scrollIntoView({ behavior: 'auto', block: 'center' });
          });
        } else {
          host.bodyEl.scrollTop = 0;
        }
      }
    }
  }

  async function renderTimelineView() {
    if (!host.bodyEl) return;
    host.state.searchBuilt = false;

    const seq = ++host.state.loadSeq;
    if (!Array.isArray(host.state.timelinePeopleCache)) {
      const loaded = await getAllDatedPeople();
      if (seq !== host.state.loadSeq || host.activeOverlay !== host.overlay) return;
      host.state.timelinePeopleCache = Array.isArray(loaded) ? loaded : [];
    }

    if (!host.state.timelineBuilt) {
      host.bodyEl.innerHTML = `
        <div class="pt-timeline-wrap">
          <div class="pt-tl-toolbar${host.docked ? ' hidden' : ''}">
            <div style="width:100%;">
              <input
                type="search"
                class="pt-search-input"
                id="pt-tl-search-input"
                placeholder="Filtrar personagem ou ano na linha do tempo (ex.: Davi, Isaías, Paulo, 600 a.C.)..."
                value="${escapeHtml(host.state.timelineQuery)}"
                autocomplete="off"
              />
            </div>

            <div style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div class="pt-tl-filter-group">
                <button type="button" class="pt-tl-chip${host.state.timelineCompleteness === 'all' ? ' is-active' : ''}" data-pt-tl-comp="all">Todos com data</button>
                <button type="button" class="pt-tl-chip${host.state.timelineCompleteness === 'both' ? ' is-active' : ''}" data-pt-tl-comp="both">Nascimento e morte</button>
              </div>
            </div>
          </div>

          <div class="pt-inline-strip-wrap">
            <div class="pt-inline-strip" role="tablist" aria-label="Períodos bíblicos">
              <button type="button" class="pt-strip-btn${host.state.timelineEra === 'all' ? ' is-active' : ''}" data-pt-tl-era="all">Todas</button>
              <button type="button" class="pt-strip-btn${host.state.timelineEra === 'patriarchs' ? ' is-active' : ''}" data-pt-tl-era="patriarchs">Patriarcas</button>
              <button type="button" class="pt-strip-btn${host.state.timelineEra === 'exodus_judges' ? ' is-active' : ''}" data-pt-tl-era="exodus_judges">Êxodo/Juízes</button>
              <button type="button" class="pt-strip-btn${host.state.timelineEra === 'monarchy' ? ' is-active' : ''}" data-pt-tl-era="monarchy">Reis</button>
              <button type="button" class="pt-strip-btn${host.state.timelineEra === 'exile' ? ' is-active' : ''}" data-pt-tl-era="exile">Exílio</button>
              <button type="button" class="pt-strip-btn${host.state.timelineEra === 'nt' ? ' is-active' : ''}" data-pt-tl-era="nt">NT</button>
            </div>
            <div class="pt-inline-meta-row">
              <span class="pt-tl-summary" id="pt-tl-summary"></span>
            </div>
          </div>

          <div id="pt-tl-focus-banner-host"></div>
          <div class="pt-tl-chart" id="pt-tl-chart"></div>
        </div>
      `;

      host.state.timelineBuilt = true;

      const tlSearchInp = host.bodyEl.querySelector('#pt-tl-search-input');
      tlSearchInp?.addEventListener('input', () => {
        host.state.timelineQuery = tlSearchInp.value || '';
        host.persistPeopleState({ scrollTop: 0 });
        updateTimelineChart({ scrollToFocus: false });
      });

      host.bodyEl.querySelectorAll('[data-pt-tl-era]').forEach((chip) => {
        chip.addEventListener('click', () => {
          host.state.timelineEra = chip.getAttribute('data-pt-tl-era') || 'all';
          host.persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          host.bodyEl.scrollTop = 0;
        });
      });

      host.bodyEl.querySelectorAll('[data-pt-tl-comp]').forEach((chip) => {
        chip.addEventListener('click', () => {
          host.state.timelineCompleteness = chip.getAttribute('data-pt-tl-comp') === 'both' ? 'both' : 'all';
          host.persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          host.bodyEl.scrollTop = 0;
        });
      });
    }

    updateTimelineChart({ scrollToFocus: true });
  }

  return { getTimelineFocusPerson, getTimelineBounds, formatTimelineYearAxisLabel, updateTimelineChart, renderTimelineView };
}
