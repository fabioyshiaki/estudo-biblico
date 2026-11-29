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

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

const INITIAL_VERSES_LIMIT = 24;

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

function formatCompactRef(book, chapter, verse) {
  const abbr = SHORT_BOOK_ABBR[book] || getBookName(book) || String(book);
  return `${abbr} ${chapter}:${verse}`;
}

function formatGenderLabel(gender) {
  if (gender === 'M') return 'Masculino';
  if (gender === 'F') return 'Feminino';
  return '';
}

function getGenderAccent(gender) {
  if (gender === 'F') return '#b04a78';
  if (gender === 'M') return '#2f6f9f';
  return '#6e7b8b';
}

function formatYearOnly(yearNum) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(Number(yearNum))) return '';
  const y = Math.trunc(Number(yearNum));
  if (y === 0) return '1 a.C.';
  return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
}

function getPersonDisplayName(p) {
  if (!p) return '';
  if (p.surname && !p.name.toLowerCase().includes(p.surname.toLowerCase())) {
    return `${p.name} ${p.surname}`;
  }
  return p.name;
}

function formatPersonSubtitle(p) {
  const parts = [];
  if (p.disambiguation && (!p.surname || p.disambiguation.toLowerCase() !== p.surname.toLowerCase())) {
    parts.push(p.disambiguation);
  }
  if (p.lifespanLabel) parts.push(p.lifespanLabel);
  if (p.verseCount > 0) {
    parts.push(`${p.verseCount} ${p.verseCount === 1 ? 'menção' : 'menções'}`);
  }
  if (!p.isProperName) {
    parts.push('anônimo');
  }
  if (!parts.length && p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()) {
    parts.push(p.originalName);
  }
  return parts.join(' • ');
}

function buildPlaceButtonHtml(place, kindLabel) {
  if (!place || !place.name) return '<span style="opacity:0.65;">—</span>';
  const hasCoords = place.lat !== null && place.lon !== null &&
    Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon));

  return `
    <button
      type="button"
      class="pt-place-chip"
      data-pt-place-name="${escapeHtml(place.name)}"
      data-pt-place-orig="${escapeHtml(place.originalName || place.name)}"
      data-pt-place-lat="${hasCoords ? Number(place.lat) : ''}"
      data-pt-place-lon="${hasCoords ? Number(place.lon) : ''}"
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
    filterGender: '', // '' | 'M' | 'F'
    filterProper: 'all', // 'all' | 'proper' | 'anonymous'
    filterEaston: false,
    searchResults: [],
    searchBuilt: false,
    timelineEra: 'all',
    showEaston: false,
    selectedBookFilter: 0,
    showAllVerses: false,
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
    } else if (state.viewMode !== 'family' && state.activePersonId > 0) {
      state.viewMode = 'family';
      syncModeButtons();
      updateHeader();
      renderCurrentView();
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
      if (state.history.length > 0) backFabEl.title = 'Pessoa anterior';
      else if (state.viewMode !== 'family' && state.activePersonId > 0) backFabEl.title = 'Voltar à ficha';
      else backFabEl.title = 'Fechar';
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
      const hint = p.surname || p.disambiguation || (!p.isProperName ? 'anônimo' : '');
      const extraTag = hint
        ? `<span style="opacity:0.72;font-size:11px;">(${escapeHtml(hint)})</span>`
        : '';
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
      if (titleEl) titleEl.textContent = getPersonDisplayName(person);
      if (subEl) {
        const bits = [];
        if (verseRefLabel) bits.push(verseRefLabel);
        if (person.disambiguation) bits.push(person.disambiguation);
        if (person.lifespanLabel) bits.push(person.lifespanLabel);
        if (person.verseCount > 0) {
          bits.push(`${person.verseCount} ${person.verseCount === 1 ? 'menção' : 'menções'}`);
        }
        subEl.textContent = bits.join(' • ') || 'Árvore genealógica';
      }
    } else if (state.viewMode === 'timeline') {
      if (titleEl) titleEl.textContent = 'Linha do Tempo de Pessoas';
      if (subEl) subEl.textContent = 'Faixas de vida por período bíblico (toque para abrir a ficha)';
    } else {
      if (titleEl) titleEl.textContent = 'Explorar Pessoas e Grupos';
      if (subEl) {
        const info = getPeopleDatasetInfo();
        const grpCount = info.groupCount || getAllPeopleGroups().length;
        subEl.textContent = verseRefLabel
          ? `${verseRefLabel} • ${info.count || 0} pessoas • ${grpCount} grupos`
          : `${info.count || 0} pessoas • ${grpCount} grupos`;
      }
    }
  }

  function buildPersonCardHtml(p, { isFocus = false, roleTag = '' } = {}) {
    const sub = formatPersonSubtitle(p);
    const displayTitle = getPersonDisplayName(p);
    const genderCls = p.gender === 'M'
      ? ' pt-person-card--male'
      : (p.gender === 'F' ? ' pt-person-card--female' : '');

    return `
      <button type="button" class="pt-person-card${genderCls}${isFocus ? ' pt-person-card--focus' : ''}" data-pt-open-id="${p.id}">
        <div class="pt-person-info">
          <div class="pt-person-name-row">
            ${roleTag ? `<span class="pt-person-role-tag">${escapeHtml(roleTag)}</span>` : ''}
            <span class="pt-person-name">${escapeHtml(displayTitle)}</span>
          </div>
          ${sub ? `<span class="pt-person-sub">${escapeHtml(sub)}</span>` : ''}
        </div>
        <span class="pt-person-arrow">&rsaquo;</span>
      </button>
    `;
  }

  function buildLineageTreeHtml(ctx) {
    const p = ctx.person;
    const parentEntries = [];
    const seenParents = new Set();

    for (const f of (ctx.fathers || [])) {
      if (seenParents.has(f.id)) continue;
      seenParents.add(f.id);
      parentEntries.push({ person: f, role: 'Pai' });
    }
    for (const m of (ctx.mothers || [])) {
      if (seenParents.has(m.id)) continue;
      seenParents.add(m.id);
      parentEntries.push({ person: m, role: 'Mãe' });
    }
    for (const par of (ctx.parents || [])) {
      if (seenParents.has(par.id)) continue;
      seenParents.add(par.id);
      parentEntries.push({ person: par, role: par.gender === 'F' ? 'Mãe' : (par.gender === 'M' ? 'Pai' : 'Pai/Mãe') });
    }

    const spouses = ctx.spouses || [];
    const children = ctx.children || [];
    const hasCoreTree = parentEntries.length > 0 || spouses.length > 0 || children.length > 0;
    if (!hasCoreTree) return '';

    const accent = getGenderAccent(p.gender);
    const tiers = [];

    if (parentEntries.length) {
      const gridCls = parentEntries.length > 1 ? 'pt-rel-grid' : 'pt-rel-list';
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Pais e Mães (${parentEntries.length})</span>
          <div class="${gridCls}">
            ${parentEntries.map((e) => buildPersonCardHtml(e.person, { roleTag: e.role })).join('')}
          </div>
        </div>
      `);
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
    }

    const focusMeta = [p.disambiguation, p.lifespanLabel].filter(Boolean).join(' • ');
    tiers.push(`
      <div class="pt-tree-tier">
        <span class="pt-tree-tier-label">${spouses.length ? `Em foco e Cônjuge${spouses.length > 1 ? 's' : ''} (${spouses.length})` : 'Pessoa em foco'}</span>
        <div class="pt-tree-center-row">
          <div class="pt-tree-focus-node" style="--pt-gender-accent:${escapeHtml(accent)};">
            <span class="pt-person-name">${escapeHtml(getPersonDisplayName(p))}</span>
            ${focusMeta ? `<span class="pt-person-sub">${escapeHtml(focusMeta)}</span>` : ''}
          </div>
          ${spouses.length ? `
            <span class="pt-spouse-link" aria-hidden="true">&amp;</span>
            <div class="pt-tree-spouses-col">
              ${spouses.map((sp) => buildPersonCardHtml(sp, { roleTag: 'Cônjuge' })).join('')}
            </div>
          ` : ''}
        </div>
      </div>
    `);

    if (children.length) {
      const gridCls = children.length > 1 ? 'pt-rel-grid' : 'pt-rel-list';
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Filhos e Filhas (${children.length})</span>
          <div class="${gridCls}">
            ${children.map((ch) => buildPersonCardHtml(ch, {
              roleTag: ch.gender === 'F' ? 'Filha' : (ch.gender === 'M' ? 'Filho' : '')
            })).join('')}
          </div>
        </div>
      `);
    }

    return `<div class="pt-lineage-tree">${tiers.join('')}</div>`;
  }

  function renderFamilyView({ preserveScroll = false } = {}) {
    if (!bodyEl) return;
    state.searchBuilt = false;

    const prevScrollTop = preserveScroll ? bodyEl.scrollTop : 0;
    const ctx = state.familyContext;

    if (!ctx || !ctx.person) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Selecione uma pessoa</h3>
          <p>Use a aba <strong>Buscar</strong> para pesquisar por nome, epíteto, local ou grupo bíblico, ou abra um versículo com pessoas.</p>
        </div>
      `;
      return;
    }

    const p = ctx.person;
    const accent = getGenderAccent(p.gender);
    const genderLabel = formatGenderLabel(p.gender);
    const birthYearStr = formatYearOnly(p.birthYear);
    const deathYearStr = formatYearOnly(p.deathYear);

    const eastonEntries = Array.isArray(p.eastonEntries) && p.eastonEntries.length
      ? p.eastonEntries
      : (p.easton ? [p.easton] : []);

    const alsoCalledHtml = Array.isArray(p.alsoCalled) && p.alsoCalled.length
      ? `<div class="pt-also-called"><strong>Também chamado(a) de:</strong> ${escapeHtml(p.alsoCalled.map((a) => a.name).join(', '))}</div>`
      : '';

    const badges = [];
    if (genderLabel) {
      const gCls = p.gender === 'F' ? ' pt-meta-badge--female' : ' pt-meta-badge--male';
      badges.push(`<span class="pt-meta-badge${gCls}">${escapeHtml(genderLabel)}</span>`);
    }
    if (p.isProperName) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--proper">Nome próprio</span>');
    } else {
      badges.push('<span class="pt-meta-badge pt-meta-badge--anon" title="Personagem anônimo ou identificação descritiva na base">Personagem anônimo / título</span>');
    }
    if (p.ageYears && p.ageYears > 0) {
      badges.push(`<span class="pt-meta-badge pt-meta-badge--age">~${p.ageYears} ${p.ageYears === 1 ? 'ano' : 'anos'} de vida</span>`);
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
          <span class="pt-bio-label">Grupos bíblicos (${p.groups.length})</span>
          <div class="pt-verses-wrap">
            ${p.groups.map((g) => `
              <button type="button" class="pt-group-chip" data-pt-filter-group="${g.index}" title="Listar membros de ${escapeHtml(g.name)}">
                <span>${escapeHtml(g.name)}</span>
                ${g.memberCount > 0 ? `<span class="pt-group-count">(${g.memberCount})</span>` : ''}
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const eastonBtnLabel = state.showEaston
      ? 'Ocultar Easton'
      : (eastonEntries.length > 1 ? `Easton (${eastonEntries.length})` : 'Verbete Easton');

    const eastonButtonHtml = eastonEntries.length
      ? `
        <button type="button" class="pt-dict-btn pt-dict-btn--easton" id="pt-btn-toggle-easton" aria-expanded="${String(state.showEaston)}">
          <span>${escapeHtml(eastonBtnLabel)}</span>
        </button>
      `
      : '';

    const eastonBoxHtml = (eastonEntries.length && state.showEaston)
      ? `
        <div class="pt-easton-box">
          <div class="pt-easton-head">
            <span class="pt-easton-title">Easton's Bible Dictionary</span>
            <span class="pt-easton-note">Texto enciclopédico original (inglês, domínio público)</span>
          </div>
          ${eastonEntries.map((entry) => `
            <div class="pt-easton-item">
              <span class="pt-easton-term">${escapeHtml(entry.term)}</span>
              <p class="pt-easton-text">${escapeHtml(entry.definition)}</p>
            </div>
          `).join('')}
        </div>
      `
      : '';

    const lineageTreeHtml = buildLineageTreeHtml(ctx);

    const siblings = ctx.siblings || [];
    const siblingsHtml = siblings.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Irmãos e Irmãs (${siblings.length})</span>
          </div>
          <div class="${siblings.length > 1 ? 'pt-rel-grid' : 'pt-rel-list'}">
            ${siblings.map((sb) => buildPersonCardHtml(sb, {
              roleTag: sb.gender === 'F' ? 'Irmã' : (sb.gender === 'M' ? 'Irmão' : '')
            })).join('')}
          </div>
        </section>
      `
      : '';

    const homonyms = ctx.homonyms || [];
    const homonymsHtml = homonyms.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Outros com o nome "${escapeHtml(p.name)}" (${homonyms.length})</span>
          </div>
          <div class="pt-homonyms-wrap">
            ${homonyms.slice(0, 14).map((h) => {
              const hSub = h.disambiguation || h.surname || h.lifespanLabel || (h.verseCount > 0 ? `${h.verseCount} menções` : `#${h.id}`);
              return `
                <button type="button" class="pt-homonym-pill" data-pt-open-id="${h.id}">
                  <span>${escapeHtml(h.name)}</span>
                  ${hSub ? `<span class="pt-homonym-sub">• ${escapeHtml(hSub)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      `
      : '';

    // Distribuição por livro (clicável para filtrar as passagens abaixo)
    const bookCounts = Array.isArray(p.bookCounts) ? p.bookCounts : [];
    const maxBookCount = bookCounts.length ? Math.max(...bookCounts.map((b) => b.count), 1) : 1;
    const bookDistHtml = bookCounts.length > 1
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Onde mais aparece (${bookCounts.length} livros)</span>
            ${state.selectedBookFilter > 0
              ? '<button type="button" class="pt-mini-btn" id="pt-clear-book-filter">Todos os livros</button>'
              : '<span class="pt-section-sub">Toque em um livro para filtrar</span>'}
          </div>
          <div class="pt-book-dist-list">
            ${bookCounts.map((bc) => {
              const pct = Math.max(4, Math.round((bc.count / maxBookCount) * 100));
              const isAct = Number(state.selectedBookFilter) === Number(bc.book);
              return `
                <button type="button" class="pt-book-dist-row${isAct ? ' is-active' : ''}" data-pt-book-filter="${bc.book}">
                  <span class="pt-book-dist-name">${escapeHtml(bc.bookName)}</span>
                  <span class="pt-book-dist-bar-wrap">
                    <span class="pt-book-dist-bar" style="width:${pct}%;"></span>
                  </span>
                  <span class="pt-book-dist-count">${bc.count}</span>
                </button>
              `;
            }).join('')}
          </div>
        </section>
      `
      : '';

    const allVerses = Array.isArray(p.verses) ? p.verses : [];
    const filteredVerses = state.selectedBookFilter > 0
      ? allVerses.filter(([b]) => Number(b) === Number(state.selectedBookFilter))
      : allVerses;
    const visibleVerses = state.showAllVerses
      ? filteredVerses
      : filteredVerses.slice(0, INITIAL_VERSES_LIMIT);
    const remainingVerses = Math.max(0, filteredVerses.length - visibleVerses.length);

    const activeFilterBookName = state.selectedBookFilter > 0
      ? (getBookName(state.selectedBookFilter) || '')
      : '';

    const versesTitle = activeFilterBookName
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length})`
      : `Passagens (${p.verseCount > allVerses.length ? `${allVerses.length} principais de ${p.verseCount}` : allVerses.length})`;

    const versesHtml = allVerses.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">${escapeHtml(versesTitle)}</span>
            ${activeFilterBookName ? '<button type="button" class="pt-mini-btn" id="pt-clear-book-filter-2">Mostrar todos</button>' : ''}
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
              : '<span class="pt-section-sub">As menções deste livro estão além da amostra inicial de versículos.</span>'}
            ${remainingVerses > 0
              ? `<button type="button" class="pt-mini-btn" id="pt-btn-more-verses">Mostrar mais (+${remainingVerses})</button>`
              : ''}
          </div>
        </section>
      `
      : '';

    const showDisambigPill = Boolean(
      p.disambiguation && (!p.surname || p.disambiguation.toLowerCase() !== p.surname.toLowerCase())
    );

    bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card pt-focus-card" style="--pt-gender-accent:${escapeHtml(accent)};">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(p.name)}</h2>
              ${p.surname ? `<span class="pt-focus-epithet">${escapeHtml(p.surname)}</span>` : ''}
              ${showDisambigPill ? `<span class="pt-focus-disambig">${escapeHtml(p.disambiguation)}</span>` : ''}
              ${p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()
                ? `<span class="pt-focus-orig">(${escapeHtml(p.originalName)})</span>`
                : ''}
            </div>
            <div class="pt-focus-actions">
              ${eastonButtonHtml}
              <button type="button" class="pt-dict-btn" id="pt-btn-lookup-dict" title="Buscar ${escapeHtml(p.name)} no dicionário">
                <span>Dicionário</span>
              </button>
            </div>
          </div>

          ${alsoCalledHtml}
          ${badges.length ? `<div class="pt-badges-row">${badges.join('')}</div>` : ''}
          ${bioGridHtml}
          ${groupsHtml}
          ${eastonBoxHtml}
        </section>

        ${lineageTreeHtml}
        ${siblingsHtml}
        ${homonymsHtml}
        ${bookDistHtml}
        ${versesHtml}

        <div class="pt-source-foot">
          Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')}
        </div>
      </div>
    `;

    bodyEl.scrollTop = preserveScroll ? prevScrollTop : 0;

    bodyEl.querySelector('#pt-btn-toggle-easton')?.addEventListener('click', () => {
      state.showEaston = !state.showEaston;
      renderFamilyView({ preserveScroll: true });
    });

    bodyEl.querySelector('#pt-btn-lookup-dict')?.addEventListener('click', () => {
      const fallbacks = [];
      if (p.surname) fallbacks.push(`${p.name} ${p.surname}`);
      if (Array.isArray(p.alsoCalled)) {
        for (const al of p.alsoCalled) {
          if (al && al.name) fallbacks.push(al.name);
        }
      }
      if (p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()) {
        fallbacks.push(p.originalName);
      }
      closePeopleTreeModal();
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
        const rawLat = btn.getAttribute('data-pt-place-lat');
        const rawLon = btn.getAttribute('data-pt-place-lon');
        const lat = rawLat !== '' && rawLat !== null && Number.isFinite(Number(rawLat)) ? Number(rawLat) : null;
        const lon = rawLon !== '' && rawLon !== null && Number.isFinite(Number(rawLon)) ? Number(rawLon) : null;
        const kindLabel = btn.getAttribute('data-pt-place-kind') || 'Local';

        closePeopleTreeModal();
        onOpenPlace({
          name: placeName,
          originalName: placeOrig,
          lat,
          lon,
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
        state.filterGender = '';
        state.filterProper = 'all';
        state.filterEaston = false;
        state.searchBuilt = false;
        state.viewMode = 'search';
        syncModeButtons();
        updateHeader();
        renderCurrentView();
      });
    });

    bodyEl.querySelectorAll('[data-pt-book-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bId = Number(btn.getAttribute('data-pt-book-filter')) || 0;
        state.selectedBookFilter = state.selectedBookFilter === bId ? 0 : bId;
        state.showAllVerses = false;
        renderFamilyView({ preserveScroll: true });
      });
    });

    const clearBookFilter = () => {
      state.selectedBookFilter = 0;
      state.showAllVerses = false;
      renderFamilyView({ preserveScroll: true });
    };
    bodyEl.querySelector('#pt-clear-book-filter')?.addEventListener('click', clearBookFilter);
    bodyEl.querySelector('#pt-clear-book-filter-2')?.addEventListener('click', clearBookFilter);

    bodyEl.querySelector('#pt-btn-more-verses')?.addEventListener('click', () => {
      state.showAllVerses = true;
      renderFamilyView({ preserveScroll: true });
    });

    bindPersonAndVerseClicks(bodyEl);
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

  async function renderTimelineView() {
    if (!bodyEl) return;
    state.searchBuilt = false;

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

    const maxRows = 120;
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
      const spanTag = (p.ageYears && p.ageYears > 0) ? `${p.ageYears}a` : '';

      return `
        <button type="button" class="pt-tl-row${isFocus ? ' is-focus' : ''}" data-pt-open-id="${p.id}" title="${escapeHtml(`${getPersonDisplayName(p)} (${p.lifespanLabel || ''})`)}">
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
            <button type="button" class="pt-tl-chip${state.timelineEra === 'exodus_judges' ? ' is-active' : ''}" data-pt-tl-era="exodus_judges">Êxodo/Juízes</button>
            <button type="button" class="pt-tl-chip${state.timelineEra === 'monarchy' ? ' is-active' : ''}" data-pt-tl-era="monarchy">Reis</button>
            <button type="button" class="pt-tl-chip${state.timelineEra === 'exile' ? ' is-active' : ''}" data-pt-tl-era="exile">Exílio</button>
            <button type="button" class="pt-tl-chip${state.timelineEra === 'nt' ? ' is-active' : ''}" data-pt-tl-era="nt">NT</button>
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

    const focusRow = bodyEl.querySelector('.pt-tl-row.is-focus');
    if (focusRow) {
      window.requestAnimationFrame(() => {
        focusRow.scrollIntoView({ behavior: 'auto', block: 'center' });
      });
    } else {
      bodyEl.scrollTop = 0;
    }
  }

  function hasAnySearchFilter() {
    return Boolean(
      state.searchQuery.trim() ||
      state.selectedGroupIdx >= 0 ||
      state.filterGender ||
      state.filterProper !== 'all' ||
      state.filterEaston
    );
  }

  function syncSearchFilterControls() {
    if (!bodyEl) return;
    bodyEl.querySelectorAll('[data-pt-fgender]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fgender') || '') === state.filterGender);
    });
    bodyEl.querySelectorAll('[data-pt-fproper]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fproper') || 'all') === state.filterProper);
    });
    const eastonChip = bodyEl.querySelector('[data-pt-feaston]');
    if (eastonChip) {
      eastonChip.classList.toggle('is-active', Boolean(state.filterEaston));
    }
    const clearBtn = bodyEl.querySelector('#pt-clear-filters');
    if (clearBtn) {
      clearBtn.style.display = hasAnySearchFilter() ? '' : 'none';
    }
  }

  async function runSearchAndRender() {
    const listBox = bodyEl && bodyEl.querySelector('#pt-search-results');
    const metaBox = bodyEl && bodyEl.querySelector('#pt-search-meta');
    if (!listBox) return;

    const seq = ++state.loadSeq;
    const rows = await searchPeople(state.searchQuery, {
      limit: 90,
      groupIndex: state.selectedGroupIdx,
      gender: state.filterGender,
      properFilter: state.filterProper,
      onlyWithEaston: state.filterEaston
    });
    if (seq !== state.loadSeq || activeOverlay !== overlay) return;

    state.searchResults = rows;
    syncSearchFilterControls();

    if (metaBox) {
      if (!rows.length) {
        metaBox.textContent = 'Nenhum resultado para os filtros atuais.';
      } else {
        const suffix = rows.length >= 90 ? ' (exibindo os 90 mais citados)' : '';
        metaBox.textContent = `${rows.length} ${rows.length === 1 ? 'pessoa encontrada' : 'pessoas encontradas'}${suffix}`;
      }
    }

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

    if (!state.searchBuilt) {
      const allGroups = getAllPeopleGroups();
      const groupOptionsHtml = allGroups.map((g) => {
        const countTag = g.memberCount > 0 ? ` (${g.memberCount})` : '';
        return `<option value="${g.index}"${state.selectedGroupIdx === g.index ? ' selected' : ''}>${escapeHtml(g.name)}${escapeHtml(countTag)}</option>`;
      }).join('');

      bodyEl.innerHTML = `
        <div class="pt-search-wrap">
          <div class="pt-search-box">
            <input
              type="search"
              class="pt-search-input"
              id="pt-search-input"
              placeholder="Nome, epíteto, apelido, local ou grupo (ex.: Davi, Batista, Belém)..."
              value="${escapeHtml(state.searchQuery)}"
              autocomplete="off"
            />
          </div>

          <div class="pt-group-filter-row">
            ${allGroups.length ? `
              <select class="pt-group-select" id="pt-group-select" aria-label="Filtrar por grupo bíblico">
                <option value="-1">Todos os grupos (${allGroups.length})</option>
                ${groupOptionsHtml}
              </select>
            ` : ''}
            <button type="button" class="pt-mini-clear-btn" id="pt-clear-filters" style="${hasAnySearchFilter() ? '' : 'display:none;'}">Limpar filtros</button>
          </div>

          <div class="pt-filter-chips-bar" id="pt-filter-chips-bar">
            <button type="button" class="pt-filter-chip${state.filterGender === '' ? ' is-active' : ''}" data-pt-fgender="">Todos</button>
            <button type="button" class="pt-filter-chip${state.filterGender === 'M' ? ' is-active' : ''}" data-pt-fgender="M">Homens</button>
            <button type="button" class="pt-filter-chip${state.filterGender === 'F' ? ' is-active' : ''}" data-pt-fgender="F">Mulheres</button>
            <span class="pt-filter-sep" aria-hidden="true"></span>
            <button type="button" class="pt-filter-chip${state.filterProper === 'all' ? ' is-active' : ''}" data-pt-fproper="all">Qualquer tipo</button>
            <button type="button" class="pt-filter-chip${state.filterProper === 'proper' ? ' is-active' : ''}" data-pt-fproper="proper">Nomes próprios</button>
            <button type="button" class="pt-filter-chip${state.filterProper === 'anonymous' ? ' is-active' : ''}" data-pt-fproper="anonymous">Anônimos</button>
            <span class="pt-filter-sep" aria-hidden="true"></span>
            <button type="button" class="pt-filter-chip${state.filterEaston ? ' is-active' : ''}" data-pt-feaston="1">Com Easton</button>
          </div>

          <div class="pt-search-meta" id="pt-search-meta"></div>
          <div class="pt-rel-list" id="pt-search-results"></div>
        </div>
      `;

      state.searchBuilt = true;
      bodyEl.scrollTop = 0;

      const input = bodyEl.querySelector('#pt-search-input');
      const groupSelect = bodyEl.querySelector('#pt-group-select');

      input?.addEventListener('input', () => {
        state.searchQuery = input.value || '';
        if (searchDebounce) window.clearTimeout(searchDebounce);
        searchDebounce = window.setTimeout(() => {
          runSearchAndRender();
        }, 150);
      });

      groupSelect?.addEventListener('change', () => {
        const val = Number(groupSelect.value);
        state.selectedGroupIdx = Number.isFinite(val) ? val : -1;
        runSearchAndRender();
      });

      bodyEl.querySelector('#pt-filter-chips-bar')?.addEventListener('click', (ev) => {
        const gBtn = ev.target.closest('[data-pt-fgender]');
        if (gBtn) {
          state.filterGender = gBtn.getAttribute('data-pt-fgender') || '';
          runSearchAndRender();
          return;
        }
        const pBtn = ev.target.closest('[data-pt-fproper]');
        if (pBtn) {
          state.filterProper = pBtn.getAttribute('data-pt-fproper') || 'all';
          runSearchAndRender();
          return;
        }
        const eBtn = ev.target.closest('[data-pt-feaston]');
        if (eBtn) {
          state.filterEaston = !state.filterEaston;
          runSearchAndRender();
        }
      });

      bodyEl.querySelector('#pt-clear-filters')?.addEventListener('click', () => {
        state.searchQuery = '';
        state.selectedGroupIdx = -1;
        state.filterGender = '';
        state.filterProper = 'all';
        state.filterEaston = false;
        if (input) input.value = '';
        if (groupSelect) groupSelect.value = '-1';
        runSearchAndRender();
      });
    }

    runSearchAndRender();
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
      renderFamilyView({ preserveScroll: false });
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
      state.selectedBookFilter = 0;
      state.showAllVerses = false;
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
