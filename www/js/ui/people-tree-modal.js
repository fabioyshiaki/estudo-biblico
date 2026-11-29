import { getBookName, formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  ensureTheographicPeopleLoaded,
  getPeopleForVerse,
  getPersonFamilyContext,
  searchPeople,
  getAllDatedPeople,
  getAllPeopleGroups,
  isPeopleDbLoaded,
  getPeopleDatasetInfo
} from '../formats/people-service.js';

let activeOverlay = null;
let activeCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensurePeopleStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('people-tree-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'people-tree-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/people-tree.css';
  document.head.appendChild(link);
}

export function closePeopleTreeModal() {
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeCleanup = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

function formatShortRef(book, chapter, verse) {
  const bName = getBookName(book) || String(book);
  return `${bName} ${chapter}:${verse}`;
}

function formatGenderLabel(gender) {
  if (gender === 'M') return 'Masculino';
  if (gender === 'F') return 'Feminino';
  return '';
}

function formatYearOnly(yearNum) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(Number(yearNum))) return '';
  const y = Math.trunc(Number(yearNum));
  if (y === 0) return '1 a.C.';
  return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
}

function formatPersonSubtitle(p) {
  const parts = [];
  if (p.surname) parts.push(p.surname);
  if (p.lifespanLabel) parts.push(p.lifespanLabel);
  if (p.verseCount > 0) parts.push(`${p.verseCount} ${p.verseCount === 1 ? 'menção' : 'menções'}`);
  if (!parts.length && p.originalName && p.originalName !== p.name) {
    parts.push(p.originalName);
  }
  return parts.join(' • ');
}

function buildPlaceButtonHtml(place, kindLabel) {
  if (!place || !place.name) return '<span style="opacity:0.65;">—</span>';
  const hasCoords = Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon));
  if (!hasCoords) {
    return `<span>${escapeHtml(place.name)}</span>`;
  }
  return `
    <button
      type="button"
      class="pt-place-chip"
      data-pt-place-name="${escapeHtml(place.name)}"
      data-pt-place-orig="${escapeHtml(place.originalName || place.name)}"
      data-pt-place-lat="${Number(place.lat)}"
      data-pt-place-lon="${Number(place.lon)}"
      data-pt-place-kind="${escapeHtml(kindLabel || 'Local')}"
      title="Ver ${escapeHtml(place.name)} no mapa"
    >&#128205; ${escapeHtml(place.name)}</button>
  `;
}

export async function openPeopleTreeModal({
  book = 0,
  chapter = 0,
  verse = 0,
  peopleList = [],
  initialPersonId = 0,
  initialMode = 'family',
  onNavigateBible = () => {},
  onLookupDictionary = () => {},
  onOpenPlace = () => {},
  onOpenSources = () => {}
} = {}) {
  ensurePeopleStyles();
  closePeopleTreeModal();

  const versePeople = Array.isArray(peopleList) ? peopleList.slice() : [];
  const verseRefLabel = book > 0 && chapter > 0
    ? formatReference(book, chapter, verse > 0 ? verse : 0)
    : '';

  const startPersonId = Number(initialPersonId) || (versePeople[0] ? Number(versePeople[0].id) : 0);
  const resolvedInitialMode = (initialMode === 'timeline' || initialMode === 'search' || initialMode === 'family')
    ? initialMode
    : (startPersonId > 0 ? 'family' : 'search');

  const state = {
    viewMode: resolvedInitialMode,
    activePersonId: startPersonId,
    familyContext: null,
    history: [],
    searchQuery: '',
    selectedGroupIdx: -1,
    searchResults: [],
    timelineEra: 'all',
    showEaston: false,
    loadSeq: 0
  };

  const overlay = document.createElement('div');
  overlay.className = 'pt-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <div class="pt-modal">
      <header class="pt-header">
        <button type="button" class="pt-icon-btn" id="pt-btn-close" aria-label="Fechar" title="Fechar">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </button>
        <div class="pt-title-wrap">
          <span class="pt-title" id="pt-header-title">Pessoas e Genealogia</span>
          <span class="pt-subtitle" id="pt-header-sub">${escapeHtml(verseRefLabel || 'Árvore familiar bíblica')}</span>
        </div>
        <div class="pt-mode-switch" role="tablist" aria-label="Modo de visualização">
          <button type="button" class="pt-mode-btn${state.viewMode === 'family' ? ' is-active' : ''}" data-pt-mode="family">Árvore</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'timeline' ? ' is-active' : ''}" data-pt-mode="timeline">Tempo</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'search' ? ' is-active' : ''}" data-pt-mode="search">Buscar</button>
        </div>
      </header>

      <div class="pt-verse-bar${versePeople.length ? '' : ' hidden'}" id="pt-verse-bar"></div>
      <div class="pt-body" id="pt-body">
        <div class="pt-empty-card"><p>Carregando dados genealógicos...</p></div>
      </div>

      <button type="button" class="pt-back-fab" id="pt-back-fab" title="Voltar" aria-label="Voltar">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
        </svg>
      </button>
    </div>
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const titleEl = overlay.querySelector('#pt-header-title');
  const subEl = overlay.querySelector('#pt-header-sub');
  const verseBarEl = overlay.querySelector('#pt-verse-bar');
  const bodyEl = overlay.querySelector('#pt-body');
  const backFabEl = overlay.querySelector('#pt-back-fab');

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      closePeopleTreeModal();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  let searchDebounce = null;
  activeCleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
  };

  overlay.querySelector('#pt-btn-close')?.addEventListener('click', () => {
    closePeopleTreeModal();
  });

  backFabEl?.addEventListener('click', () => {
    if (state.history.length > 0) {
      const prevId = state.history.pop();
      selectPerson(prevId, { pushHistory: false, switchToFamily: true });
    } else {
      closePeopleTreeModal();
    }
  });

  overlay.querySelectorAll('[data-pt-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-pt-mode');
      if (!nextMode || state.viewMode === nextMode) return;
      state.viewMode = nextMode;
      syncModeButtons();
      updateHeader();
      renderCurrentView();
    });
  });

  function syncModeButtons() {
    overlay.querySelectorAll('[data-pt-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-pt-mode');
      btn.classList.toggle('is-active', mode === state.viewMode);
      if (mode === 'family' && !state.activePersonId) {
        btn.style.opacity = '0.55';
      } else {
        btn.style.opacity = '';
      }
    });
    if (backFabEl) {
      backFabEl.title = state.history.length > 0 ? 'Pessoa anterior' : 'Fechar';
    }
  }

  function renderVerseBar() {
    if (!verseBarEl) return;
    if (!versePeople.length) {
      verseBarEl.classList.add('hidden');
      verseBarEl.innerHTML = '';
      return;
    }

    verseBarEl.classList.remove('hidden');
    verseBarEl.innerHTML = versePeople.map((p) => {
      const isAct = Number(p.id) === Number(state.activePersonId);
      const extraTag = p.surname
        ? `<span style="opacity:0.72;font-size:11px;">${escapeHtml(p.surname)}</span>`
        : (!p.isProperName
            ? '<span style="opacity:0.72;font-size:11px;">(figura)</span>'
            : '');
      return (
        `<button type="button" class="pt-verse-pill${isAct ? ' is-active' : ''}" data-pt-verse-person="${p.id}">` +
          `<span>${escapeHtml(p.name)}</span>` +
          extraTag +
        '</button>'
      );
    }).join('');
  }

  verseBarEl?.addEventListener('click', (ev) => {
    const pill = ev.target.closest('[data-pt-verse-person]');
    if (!pill) return;
    const pid = Number(pill.getAttribute('data-pt-verse-person'));
    if (pid > 0) {
      selectPerson(pid, { pushHistory: true, switchToFamily: true });
    }
  });

  function updateHeader() {
    const person = state.familyContext && state.familyContext.person;
    if (state.viewMode === 'family' && person) {
      const labelWithEpithet = person.surname ? `${person.name} (${person.surname})` : person.name;
      if (titleEl) titleEl.textContent = labelWithEpithet;
      if (subEl) {
        const bits = [];
        if (verseRefLabel) bits.push(verseRefLabel);
        if (person.lifespanLabel) bits.push(person.lifespanLabel);
        if (person.verseCount > 0) bits.push(`${person.verseCount} menções`);
        subEl.textContent = bits.join(' • ') || 'Árvore genealógica';
      }
    } else if (state.viewMode === 'timeline') {
      if (titleEl) titleEl.textContent = 'Linha do Tempo de Pessoas';
      if (subEl) subEl.textContent = 'Faixas de vida por período bíblico (toque para abrir a árvore)';
    } else {
      if (titleEl) titleEl.textContent = 'Buscar Pessoa ou Grupo';
      if (subEl) {
        const info = getPeopleDatasetInfo();
        const grpCount = info.groupCount || getAllPeopleGroups().length;
        subEl.textContent = verseRefLabel
          ? `${verseRefLabel} • ${info.count || 0} pessoas • ${grpCount} grupos`
          : `${info.count || 0} pessoas • ${grpCount} grupos`;
      }
    }
  }

  function buildPersonCardHtml(p, { isFocus = false, rolePrefix = '' } = {}) {
    const sub = formatPersonSubtitle(p);
    const fullPrefix = rolePrefix ? `${rolePrefix}: ` : '';
    const displayTitle = p.surname ? `${p.name} ${p.surname}` : p.name;
    return `
      <button type="button" class="pt-person-card${isFocus ? ' pt-person-card--focus' : ''}" data-pt-open-id="${p.id}">
        <div class="pt-person-info">
          <span class="pt-person-name">${escapeHtml(fullPrefix)}${escapeHtml(displayTitle)}</span>
          ${sub ? `<span class="pt-person-sub">${escapeHtml(sub)}</span>` : ''}
        </div>
        <span class="pt-person-arrow">&rsaquo;</span>
      </button>
    `;
  }

  function buildGroupSectionHtml(label, list, rolePrefix = '') {
    if (!Array.isArray(list) || !list.length) return '';
    return `
      <section class="pt-section-card">
        <div class="pt-section-head">
          <span class="pt-section-label">${escapeHtml(label)} (${list.length})</span>
        </div>
        <div class="pt-rel-list">
          ${list.map((item) => buildPersonCardHtml(item, { rolePrefix })).join('')}
        </div>
      </section>
    `;
  }

  function renderFamilyView() {
    if (!bodyEl) return;
    const ctx = state.familyContext;
    if (!ctx || !ctx.person) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Selecione uma pessoa</h3>
          <p>Use a aba <strong>Buscar</strong> para pesquisar por nome, epíteto, local ou grupo, ou abra um versículo com pessoas.</p>
        </div>
      `;
      return;
    }

    const p = ctx.person;
    const genderLabel = formatGenderLabel(p.gender);
    const birthYearStr = formatYearOnly(p.birthYear);
    const deathYearStr = formatYearOnly(p.deathYear);

    const parentItems = [];
    const seenParentIds = new Set();
    for (const f of (ctx.fathers || [])) {
      if (!seenParentIds.has(f.id)) {
        seenParentIds.add(f.id);
        parentItems.push({ person: f, prefix: 'Pai' });
      }
    }
    for (const m of (ctx.mothers || [])) {
      if (!seenParentIds.has(m.id)) {
        seenParentIds.add(m.id);
        parentItems.push({ person: m, prefix: 'Mãe' });
      }
    }
    for (const par of (ctx.parents || [])) {
      if (!seenParentIds.has(par.id)) {
        seenParentIds.add(par.id);
        parentItems.push({ person: par, prefix: 'Pai/Mãe' });
      }
    }

    const parentsHtml = parentItems.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Pais e Mães (${parentItems.length})</span>
          </div>
          <div class="pt-rel-list">
            ${parentItems.map((entry) => buildPersonCardHtml(entry.person, { rolePrefix: entry.prefix })).join('')}
          </div>
        </section>
      `
      : '';

    const spousesHtml = buildGroupSectionHtml('Cônjuges', ctx.spouses);
    const siblingsHtml = buildGroupSectionHtml('Irmãos', ctx.siblings);
    const childrenHtml = buildGroupSectionHtml('Filhos e Filhas', ctx.children);

    const versesHtml = Array.isArray(p.verses) && p.verses.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Passagens (${p.verseCount > p.verses.length ? `${p.verses.length} de ${p.verseCount}` : p.verses.length})</span>
          </div>
          <div class="pt-verses-wrap">
            ${p.verses.map(([b, c, v]) => `
              <button type="button" class="pt-verse-chip" data-pt-nav-book="${b}" data-pt-nav-chap="${c}" data-pt-nav-verse="${v}">
                ${escapeHtml(formatShortRef(b, c, v))}
              </button>
            `).join('')}
          </div>
        </section>
      `
      : '';

    const badges = [];
    if (genderLabel) {
      badges.push(`<span class="pt-meta-badge">Sexo: ${escapeHtml(genderLabel)}</span>`);
    }
    if (!p.isProperName) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--anon" title="Identificação descritiva ou figura sem nome próprio na base">Figura / título (sem nome próprio)</span>');
    }
    if (p.verseCount > 0) {
      badges.push(`<span class="pt-meta-badge pt-meta-badge--mentions">${p.verseCount} ${p.verseCount === 1 ? 'menção' : 'menções'} na Bíblia</span>`);
    }

    const hasBirthInfo = Boolean(birthYearStr || (p.birthPlace && p.birthPlace.name));
    const hasDeathInfo = Boolean(deathYearStr || (p.deathPlace && p.deathPlace.name));

    const bioGridHtml = (hasBirthInfo || hasDeathInfo)
      ? `
        <div class="pt-bio-grid">
          ${hasBirthInfo ? `
            <div class="pt-bio-cell">
              <span class="pt-bio-label">Nascimento</span>
              <div class="pt-bio-val">
                ${birthYearStr ? `<span>${escapeHtml(birthYearStr)}</span>` : ''}
                ${p.birthPlace && p.birthPlace.name ? buildPlaceButtonHtml(p.birthPlace, 'Nascimento') : ''}
              </div>
            </div>
          ` : ''}
          ${hasDeathInfo ? `
            <div class="pt-bio-cell">
              <span class="pt-bio-label">Morte</span>
              <div class="pt-bio-val">
                ${deathYearStr ? `<span>${escapeHtml(deathYearStr)}</span>` : ''}
                ${p.deathPlace && p.deathPlace.name ? buildPlaceButtonHtml(p.deathPlace, 'Morte') : ''}
              </div>
            </div>
          ` : ''}
        </div>
      `
      : '';

    const groupsHtml = Array.isArray(p.groups) && p.groups.length
      ? `
        <div class="pt-groups-block">
          <span class="pt-bio-label">Grupos e linhagens (${p.groups.length})</span>
          <div class="pt-verses-wrap">
            ${p.groups.map((g) => `
              <button type="button" class="pt-group-chip" data-pt-filter-group="${g.index}" title="Ver membros de ${escapeHtml(g.name)}">
                ${escapeHtml(g.name)}
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const eastonButtonHtml = p.easton
      ? `
        <button type="button" class="pt-dict-btn pt-dict-btn--easton" id="pt-btn-toggle-easton" aria-expanded="${String(state.showEaston)}">
          <span>${state.showEaston ? 'Ocultar Easton' : 'Verbete Easton'}</span>
        </button>
      `
      : '';

    const eastonBoxHtml = (p.easton && state.showEaston)
      ? `
        <div class="pt-easton-box">
          <div class="pt-easton-head">
            <span class="pt-easton-title">Easton's Bible Dictionary — ${escapeHtml(p.easton.term)}</span>
          </div>
          <p class="pt-easton-text">${escapeHtml(p.easton.definition)}</p>
        </div>
      `
      : '';

    bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(p.name)}</h2>
              ${p.surname ? `<span class="pt-focus-epithet">${escapeHtml(p.surname)}</span>` : ''}
              ${p.originalName && p.originalName !== p.name ? `<span class="pt-focus-orig">(${escapeHtml(p.originalName)})</span>` : ''}
            </div>
            <div class="pt-focus-actions">
              ${eastonButtonHtml}
              <button type="button" class="pt-dict-btn" id="pt-btn-lookup-dict" title="Buscar ${escapeHtml(p.name)} no dicionário">
                <span>Dicionário</span>
              </button>
            </div>
          </div>

          ${badges.length ? `<div class="pt-badges-row">${badges.join('')}</div>` : ''}
          ${bioGridHtml}
          ${groupsHtml}
          ${eastonBoxHtml}
        </section>

        ${parentsHtml}
        ${spousesHtml}
        ${siblingsHtml}
        ${childrenHtml}
        ${versesHtml}

        <div style="font-size:11px;color:var(--text-muted);text-align:center;padding:4px 0 8px;">
          Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')}
        </div>
      </div>
    `;

    bodyEl.querySelector('#pt-btn-toggle-easton')?.addEventListener('click', () => {
      state.showEaston = !state.showEaston;
      renderFamilyView();
    });

    bodyEl.querySelector('#pt-btn-lookup-dict')?.addEventListener('click', () => {
      const fallbacks = [];
      if (p.surname) fallbacks.push(`${p.name} ${p.surname}`);
      if (p.originalName && p.originalName !== p.name) fallbacks.push(p.originalName);
      onLookupDictionary(p.name, {
        fallbackTerms: fallbacks,
        originalName: p.originalName || '',
        originVerse: Number(verse) || 0
      });
    });

    bodyEl.querySelectorAll('[data-pt-place-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const placeName = btn.getAttribute('data-pt-place-name') || '';
        const placeOrig = btn.getAttribute('data-pt-place-orig') || placeName;
        const lat = Number(btn.getAttribute('data-pt-place-lat'));
        const lon = Number(btn.getAttribute('data-pt-place-lon'));
        const kindLabel = btn.getAttribute('data-pt-place-kind') || 'Local';
        onOpenPlace({
          name: placeName,
          originalName: placeOrig,
          lat: Number.isFinite(lat) ? lat : null,
          lon: Number.isFinite(lon) ? lon : null,
          personName: p.name,
          relationKind: kindLabel
        });
      });
    });

    bodyEl.querySelectorAll('[data-pt-filter-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gIdx = Number(btn.getAttribute('data-pt-filter-group'));
        if (!Number.isFinite(gIdx) || gIdx < 0) return;
        state.selectedGroupIdx = gIdx;
        state.searchQuery = '';
        state.viewMode = 'search';
        syncModeButtons();
        updateHeader();
        renderCurrentView();
      });
    });

    bindPersonAndVerseClicks(bodyEl);
  }

  function getTimelineBounds(eraFilter) {
    if (eraFilter === 'patriarchs') return { start: -4004, end: -1800, label: 'Patriarcas (4004–1800 a.C.)' };
    if (eraFilter === 'monarchy') return { start: -1400, end: -586, label: 'Juízes, Reis e Profetas (1400–586 a.C.)' };
    if (eraFilter === 'nt') return { start: -100, end: 100, label: 'Período do Novo Testamento (100 a.C.–100 d.C.)' };
    return { start: -4004, end: 100, label: 'Toda a cronologia (4004 a.C.–100 d.C.)' };
  }

  function formatTimelineYearAxisLabel(year) {
    const y = Math.round(year);
    if (y === 0) return '1 a.C.';
    return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
  }

  async function renderTimelineView() {
    if (!bodyEl) return;
    const seq = ++state.loadSeq;
    const allDated = await getAllDatedPeople();
    if (seq !== state.loadSeq || activeOverlay !== overlay) return;

    const bounds = getTimelineBounds(state.timelineEra);
    const span = Math.max(1, bounds.end - bounds.start);

    const filtered = allDated.filter((p) => {
      const b = p.birthYear !== null ? p.birthYear : p.deathYear;
      const d = p.deathYear !== null ? p.deathYear : p.birthYear;
      if (b === null && d === null) return false;
      const pStart = Math.min(b ?? d, d ?? b);
      const pEnd = Math.max(b ?? d, d ?? b);
      return pEnd >= bounds.start && pStart <= bounds.end;
    });

    filtered.sort((a, b) => {
      const aStart = a.birthYear !== null ? a.birthYear : a.deathYear;
      const bStart = b.birthYear !== null ? b.birthYear : b.deathYear;
      if (aStart !== bStart) return aStart - bStart;
      return (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt');
    });

    const maxRows = 90;
    const shown = filtered.slice(0, maxRows);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
      pct: frac * 100,
      label: formatTimelineYearAxisLabel(bounds.start + span * frac)
    }));

    const rowsHtml = shown.map((p) => {
      const hasBirth = p.birthYear !== null && Number.isFinite(Number(p.birthYear));
      const hasDeath = p.deathYear !== null && Number.isFinite(Number(p.deathYear));
      const rawStart = hasBirth ? Number(p.birthYear) : Number(p.deathYear);
      const rawEnd = hasDeath ? Number(p.deathYear) : Number(p.birthYear);
      const pStart = Math.min(rawStart, rawEnd);
      const pEnd = Math.max(rawStart, rawEnd);

      const leftPct = Math.max(0, Math.min(100, ((pStart - bounds.start) / span) * 100));
      const rightPct = Math.max(0, Math.min(100, ((pEnd - bounds.start) / span) * 100));
      const isPoint = !hasBirth || !hasDeath || pStart === pEnd;
      const widthPct = isPoint ? 0 : Math.max(1.5, rightPct - leftPct);

      const barClasses = [
        'pt-tl-bar',
        p.gender === 'F' ? 'pt-tl-bar--female' : '',
        isPoint ? 'pt-tl-bar--point' : ''
      ].filter(Boolean).join(' ');

      const barStyle = isPoint
        ? `left:${leftPct.toFixed(2)}%;`
        : `left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;`;

      const isFocus = Number(p.id) === Number(state.activePersonId);
      const spanTag = (hasBirth && hasDeath && pEnd > pStart)
        ? `${pEnd - pStart}a`
        : '';

      return `
        <button type="button" class="pt-tl-row${isFocus ? ' is-focus' : ''}" data-pt-open-id="${p.id}" title="${escapeHtml(`${p.name} (${p.lifespanLabel || ''})`)}">
          <div class="pt-tl-person-col">
            <span class="pt-tl-name">${escapeHtml(p.name)}</span>
            <span class="pt-tl-years">${escapeHtml(p.lifespanLabel || '—')}</span>
          </div>
          <div class="pt-tl-track">
            <span class="${barClasses}" style="${barStyle}"></span>
            ${spanTag ? `<span class="pt-tl-span-tag">${escapeHtml(spanTag)}</span>` : ''}
          </div>
        </button>
      `;
    }).join('');

    bodyEl.innerHTML = `
      <div class="pt-timeline-wrap">
        <div class="pt-tl-toolbar">
          <div class="pt-tl-filter-group">
            <button type="button" class="pt-tl-chip${state.timelineEra === 'all' ? ' is-active' : ''}" data-pt-tl-era="all">Todas</button>
            <button type="button" class="pt-tl-chip${state.timelineEra === 'patriarchs' ? ' is-active' : ''}" data-pt-tl-era="patriarchs">Patriarcas</button>
            <button type="button" class="pt-tl-chip${state.timelineEra === 'monarchy' ? ' is-active' : ''}" data-pt-tl-era="monarchy">Reis e Profetas</button>
            <button type="button" class="pt-tl-chip${state.timelineEra === 'nt' ? ' is-active' : ''}" data-pt-tl-era="nt">Novo Testamento</button>
          </div>
          <span class="pt-tl-summary">${bounds.label} • ${shown.length}${filtered.length > maxRows ? ` de ${filtered.length}` : ''}</span>
        </div>

        <div class="pt-tl-chart">
          <div class="pt-tl-scale-axis">
            ${ticks.map((t) => `<span class="pt-tl-scale-tick" style="left:${t.pct.toFixed(1)}%;">${escapeHtml(t.label)}</span>`).join('')}
          </div>
          ${rowsHtml || '<div class="pt-empty-card"><p>Nenhuma pessoa com data neste recorte.</p></div>'}
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-pt-tl-era]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.timelineEra = chip.getAttribute('data-pt-tl-era') || 'all';
        renderTimelineView();
      });
    });

    bindPersonAndVerseClicks(bodyEl);
  }

  async function runSearchAndRender(queryText, groupIdx = state.selectedGroupIdx) {
    const listBox = bodyEl && bodyEl.querySelector('#pt-search-results');
    if (!listBox) return;

    const seq = ++state.loadSeq;
    const rows = await searchPeople(queryText, { limit: 70, groupIndex: groupIdx });
    if (seq !== state.loadSeq || activeOverlay !== overlay) return;

    state.searchResults = rows;
    if (!rows.length) {
      listBox.innerHTML = '<div class="pt-empty-card"><p>Nenhuma pessoa encontrada com esse filtro.</p></div>';
      return;
    }

    listBox.innerHTML = rows.map((p) => buildPersonCardHtml(p, {
      isFocus: Number(p.id) === Number(state.activePersonId)
    })).join('');
    bindPersonAndVerseClicks(listBox);
  }

  function renderSearchView() {
    if (!bodyEl) return;
    const allGroups = getAllPeopleGroups();
    const groupOptionsHtml = allGroups.map((g) => (
      `<option value="${g.index}"${state.selectedGroupIdx === g.index ? ' selected' : ''}>${escapeHtml(g.name)}</option>`
    )).join('');

    bodyEl.innerHTML = `
      <div class="pt-search-wrap">
        <div class="pt-search-box">
          <input
            type="search"
            class="pt-search-input"
            id="pt-search-input"
            placeholder="Nome, epíteto, local ou grupo (ex.: Davi, Batista, Belém)..."
            value="${escapeHtml(state.searchQuery)}"
            autocomplete="off"
          />
        </div>
        ${allGroups.length ? `
          <div class="pt-group-filter-row">
            <select class="pt-group-select" id="pt-group-select" aria-label="Filtrar por grupo bíblico">
              <option value="-1">Todos os grupos (${allGroups.length})</option>
              ${groupOptionsHtml}
            </select>
            ${(state.selectedGroupIdx >= 0 || state.searchQuery)
              ? '<button type="button" class="pt-mini-clear-btn" id="pt-clear-filters">Limpar</button>'
              : ''}
          </div>
        ` : ''}
        <div class="pt-rel-list" id="pt-search-results"></div>
      </div>
    `;

    const input = bodyEl.querySelector('#pt-search-input');
    const groupSelect = bodyEl.querySelector('#pt-group-select');

    input?.addEventListener('input', () => {
      state.searchQuery = input.value || '';
      if (searchDebounce) window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(() => {
        runSearchAndRender(state.searchQuery, state.selectedGroupIdx);
      }, 150);
    });

    groupSelect?.addEventListener('change', () => {
      const val = Number(groupSelect.value);
      state.selectedGroupIdx = Number.isFinite(val) ? val : -1;
      runSearchAndRender(state.searchQuery, state.selectedGroupIdx);
    });

    bodyEl.querySelector('#pt-clear-filters')?.addEventListener('click', () => {
      state.searchQuery = '';
      state.selectedGroupIdx = -1;
      renderSearchView();
    });

    runSearchAndRender(state.searchQuery, state.selectedGroupIdx);
  }

  function bindPersonAndVerseClicks(scopeEl) {
    if (!scopeEl) return;

    scopeEl.querySelectorAll('[data-pt-open-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.getAttribute('data-pt-open-id'));
        if (pid > 0) {
          selectPerson(pid, { pushHistory: true, switchToFamily: true });
        }
      });
    });

    scopeEl.querySelectorAll('[data-pt-nav-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = Number(btn.getAttribute('data-pt-nav-book')) || 0;
        const c = Number(btn.getAttribute('data-pt-nav-chap')) || 1;
        const v = Number(btn.getAttribute('data-pt-nav-verse')) || 1;
        if (b > 0) {
          closePeopleTreeModal();
          onNavigateBible({ book: b, chapter: c, verse: v });
        }
      });
    });
  }

  function renderCurrentView() {
    if (!isPeopleDbLoaded()) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Base de pessoas e genealogia não encontrada</h3>
          <p>A base offline do Theographic não está disponível neste build.</p>
          <div style="margin-top:12px;">
            <button type="button" class="primary-btn" id="pt-open-sources">Configurar fontes</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#pt-open-sources')?.addEventListener('click', () => {
        closePeopleTreeModal();
        onOpenSources();
      });
      return;
    }

    if (state.viewMode === 'timeline') {
      renderTimelineView();
    } else if (state.viewMode === 'search') {
      renderSearchView();
    } else {
      renderFamilyView();
    }
  }

  async function selectPerson(personId, { pushHistory = false, switchToFamily = true } = {}) {
    const pid = Number(personId) || 0;
    if (pid <= 0) return;

    if (pushHistory && state.activePersonId > 0 && state.activePersonId !== pid) {
      state.history.push(state.activePersonId);
      if (state.history.length > 25) state.history.shift();
    }

    const seq = ++state.loadSeq;
    try {
      const ctx = await getPersonFamilyContext(pid);
      if (seq !== state.loadSeq || activeOverlay !== overlay) return;

      state.activePersonId = pid;
      state.familyContext = ctx;
      state.showEaston = false;
      if (switchToFamily) {
        state.viewMode = 'family';
      }

      syncModeButtons();
      renderVerseBar();
      updateHeader();
      renderCurrentView();
    } catch (err) {
      appLogger.error('PEOPLE_TREE', `Erro ao carregar pessoa #${pid}`, err);
    }
  }

  renderVerseBar();
  syncModeButtons();

  await ensureTheographicPeopleLoaded();
  if (activeOverlay !== overlay) return;

  if (!isPeopleDbLoaded() && book > 0 && chapter > 0 && verse > 0) {
    const fallbackPeople = await getPeopleForVerse(book, chapter, verse).catch(() => []);
    if (activeOverlay !== overlay) return;
    if (fallbackPeople && fallbackPeople.length) {
      versePeople.splice(0, versePeople.length, ...fallbackPeople);
      renderVerseBar();
    }
  }

  if (state.activePersonId > 0) {
    await selectPerson(state.activePersonId, {
      pushHistory: false,
      switchToFamily: state.viewMode === 'family'
    });
  } else {
    state.viewMode = 'search';
    syncModeButtons();
    updateHeader();
    renderCurrentView();
  }
}
