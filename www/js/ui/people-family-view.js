/**
 * Vista de família de Pessoas e Genealogia (lote A25e): cartão da
 * pessoa, distribuição por livro, árvore de linhagem e a tela de
 * família, extraídos de people-tree-modal.js com corpos idênticos.
 * O estado compartilhado entra pelo objeto `host`.
 * Entrada: host do modal. Saída: construtores/render da vista.
 */

import { bindAutoLoadSentinel, buildAutoLoadSentinelHtml } from '../core/auto-load-more.js';
import { formatReference, getBookName } from '../core/canon.js';
import { INITIAL_VERSES_LIMIT, buildPlaceButtonHtml, escapeHtml, formatCompactRef, formatGenderLabel, formatPersonSubtitle, formatYearOnly, getGenderAccent, getPersonDisplayName, getValidAgeYears, normalizeAscii, personHasAnyTimelineDate } from './people-formatters.js';

export function createPeopleFamilyView(host) {
  function buildPersonCardHtml(p, { isFocus = false, roleTag = '', homonymNote = '' } = {}) {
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
          ${homonymNote ? `<span class="pt-person-homonym">${escapeHtml(homonymNote)}</span>` : ''}
        </div>
        <span class="pt-person-arrow">&rsaquo;</span>
      </button>
    `;
  }

  function buildBookDistSectionHtml(bookCounts, totalRef, activeBookFilter, {
    clearBtnId = 'pt-clear-book-filter',
    rowAttr = 'data-pt-book-filter'
  } = {}) {
    if (!Array.isArray(bookCounts) || bookCounts.length <= 1) return '';
    const shownSum = bookCounts.reduce((acc, item) => acc + (Number(item.count) || 0), 0);
    const totalMentionsRef = Math.max(Number(totalRef) || 0, shownSum, 1);
    const maxBookCount = Math.max(...bookCounts.map((b) => Number(b.count) || 0), 1);

    return `
      <section class="pt-section-card">
        <div class="pt-section-head">
          <span class="pt-section-label">Onde mais aparece (${bookCounts.length.toLocaleString('pt-BR')} livros)</span>
          ${activeBookFilter > 0
            ? `<button type="button" class="pt-mini-btn" id="${escapeHtml(clearBtnId)}">Todos os livros</button>`
            : '<span class="pt-section-sub">Toque em um livro para filtrar as passagens</span>'}
        </div>
        <div class="pt-book-dist-list">
          ${bookCounts.map((bc) => {
            const cnt = Number(bc.count) || 0;
            const barPct = Math.max(4, Math.min(100, Math.round((cnt / maxBookCount) * 100)));
            const rawShare = (cnt / totalMentionsRef) * 100;
            const shareLabel = rawShare > 0 && rawShare < 1 ? '<1%' : `${Math.round(rawShare)}%`;
            const isAct = Number(activeBookFilter) === Number(bc.book);
            const tip = `${bc.bookName}: ${cnt.toLocaleString('pt-BR')} de ${totalMentionsRef.toLocaleString('pt-BR')} passagens (${shareLabel})`;
            return `
              <button type="button" class="pt-book-dist-row${isAct ? ' is-active' : ''}" ${rowAttr}="${bc.book}" title="${escapeHtml(tip)}">
                <span class="pt-book-dist-name">${escapeHtml(bc.bookName)}</span>
                <span class="pt-book-dist-bar-wrap">
                  <span class="pt-book-dist-bar" style="width:${barPct}%;"></span>
                </span>
                <span class="pt-book-dist-count">
                  <span>${cnt.toLocaleString('pt-BR')}</span>
                  <span class="pt-book-dist-pct">(${escapeHtml(shareLabel)})</span>
                </span>
              </button>
            `;
          }).join('')}
        </div>
      </section>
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
          <span class="pt-tree-tier-label">Pais e Mães (${parentEntries.length.toLocaleString('pt-BR')})</span>
          <div class="${gridCls}">
            ${parentEntries.map((e) => buildPersonCardHtml(e.person, { roleTag: e.role })).join('')}
          </div>
        </div>
      `);
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
    }

    const focusSpanText = p.isDivine
      ? 'Eterno'
      : (p.isNonMortal ? 'Ser espiritual' : (p.lifespanLabel || ''));
    const normFocusDis = normalizeAscii(p.disambiguation);
    const cleanDis = (p.disambiguation && normFocusDis !== normalizeAscii(p.name)) ? p.disambiguation : '';
    const focusMeta = [cleanDis, focusSpanText].filter(Boolean).join(' • ');

    if (spouses.length) {
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Em foco e Cônjuge${spouses.length > 1 ? 's' : ''} (${spouses.length.toLocaleString('pt-BR')})</span>
          <div class="pt-tree-center-row">
            <div class="pt-tree-focus-node" style="--pt-gender-accent:${escapeHtml(accent)};">
              <span class="pt-person-name">${escapeHtml(getPersonDisplayName(p))}</span>
              ${focusMeta ? `<span class="pt-person-sub">${escapeHtml(focusMeta)}</span>` : ''}
            </div>
            <span class="pt-spouse-link" aria-hidden="true">&amp;</span>
            <div class="pt-tree-spouses-col">
              ${spouses.map((sp) => buildPersonCardHtml(sp, { roleTag: 'Cônjuge' })).join('')}
            </div>
          </div>
        </div>
      `);
    } else {
      tiers.push(`
        <div class="pt-tree-focus-pill" style="--pt-gender-accent:${escapeHtml(accent)};">
          <span class="pt-tree-focus-pill-name">${escapeHtml(getPersonDisplayName(p))}</span>
          ${focusMeta ? `<span class="pt-tree-focus-pill-meta">${escapeHtml(focusMeta)}</span>` : ''}
        </div>
      `);
    }

    if (children.length) {
      const gridCls = children.length > 1 ? 'pt-rel-grid' : 'pt-rel-list';
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Filhos e Filhas (${children.length.toLocaleString('pt-BR')})</span>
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
    if (!host.bodyEl) return;
    host.state.searchBuilt = false;
    host.state.timelineBuilt = false;

    const prevScrollTop = preserveScroll ? host.bodyEl.scrollTop : 0;
    const ctx = host.state.familyContext;

    if (!ctx || !ctx.person) {
      host.bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Selecione um personagem</h3>
          <p>Use a caixa <strong>Buscar</strong> no topo ou <strong>Grupos</strong> para explorar personagens, tribos, apóstolos e profetas.</p>
          <div style="margin-top:10px;">
            <button type="button" class="primary-btn" id="pt-empty-open-search">Buscar personagem</button>
          </div>
        </div>
      `;
      host.bodyEl.querySelector('#pt-empty-open-search')?.addEventListener('click', () => {
        if (host.docked) host.toggleSecondaryDropdown();
        else host.switchPeopleViewMode('search');
      });
      return;
    }

    const p = ctx.person;
    const isDivine = Boolean(p.isDivine);
    const isNonMortal = Boolean(p.isNonMortal || p.isDivine);
    const accent = getGenderAccent(p.gender);
    const genderLabel = formatGenderLabel(p.gender);
    const birthYearStr = isNonMortal ? '' : formatYearOnly(p.birthYear);
    const deathYearStr = isNonMortal ? '' : formatYearOnly(p.deathYear);
    const validAge = getValidAgeYears(p);
    const hasTimelineDate = personHasAnyTimelineDate(p);

    const alsoArr = Array.isArray(p.alsoCalled) ? p.alsoCalled : [];
    const alsoLimit = 6;
    const alsoVisible = host.state.showAllAlsoCalled ? alsoArr : alsoArr.slice(0, alsoLimit);
    const alsoRest = Math.max(0, alsoArr.length - alsoVisible.length);
    const alsoCalledHtml = alsoArr.length
      ? `<div class="pt-also-called"><strong>Também chamado(a) de:</strong> ${escapeHtml(alsoVisible.map((a) => a.name).join(', '))}${alsoRest > 0 ? `<button type="button" class="pt-also-toggle" id="pt-also-toggle">+${alsoRest}</button>` : (alsoArr.length > alsoLimit ? '<button type="button" class="pt-also-toggle" id="pt-also-toggle">menos</button>' : '')}</div>`
      : '';

    const badges = [];
    if (genderLabel) {
      const gCls = p.gender === 'F' ? ' pt-meta-badge--female' : ' pt-meta-badge--male';
      badges.push(`<span class="pt-meta-badge${gCls}">${escapeHtml(genderLabel)}</span>`);
    }
    if (!p.isProperName) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--anon" title="Personagem anônimo ou identificação descritiva na base">Anônimo / título</span>');
    }

    if (isDivine) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--eternal">Eterno</span>');
    } else if (isNonMortal) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--eternal">Ser espiritual</span>');
    } else if (validAge) {
      badges.push(`<span class="pt-meta-badge pt-meta-badge--age">~${validAge.toLocaleString('pt-BR')} ${validAge === 1 ? 'ano' : 'anos'}</span>`);
    }

    if (p.verseCount > 0) {
      badges.push(`<button type="button" class="pt-meta-badge pt-meta-badge--mentions pt-meta-badge--btn" data-pt-detail-tab="passages">${Number(p.verseCount).toLocaleString('pt-BR')} ${p.verseCount === 1 ? 'menção' : 'menções'}</button>`);
    }

    const spkCtx = host.state.speakerContext;
    if (spkCtx && spkCtx.totalQuotes > 0) {
      badges.push(`<button type="button" class="pt-meta-badge pt-meta-badge--mentions pt-meta-badge--btn" data-pt-detail-tab="speeches" style="background:var(--accent-soft, rgba(39,76,119,0.12));color:var(--accent, #274c77);">${Number(spkCtx.totalQuotes).toLocaleString('pt-BR')} ${spkCtx.totalQuotes === 1 ? 'fala' : 'falas'}</button>`);
    }

    const hasBirthPlace = Boolean(!isNonMortal && p.birthPlace && p.birthPlace.name);
    const hasDeathPlace = Boolean(!isNonMortal && p.deathPlace && p.deathPlace.name);
    const hasAnyBioData = !isNonMortal && Boolean(birthYearStr || deathYearStr || hasBirthPlace || hasDeathPlace);

    const bioGridHtml = hasAnyBioData
      ? `
        <div class="pt-bio-grid">
          <div class="pt-bio-cell">
            <span class="pt-bio-label">Nascimento</span>
            <div class="pt-bio-val">
              ${birthYearStr ? `<span>${escapeHtml(birthYearStr)}</span>` : '<span class="pt-bio-indet">Indeterminado</span>'}
              ${hasBirthPlace ? buildPlaceButtonHtml(p.birthPlace, 'Nascimento') : ''}
            </div>
          </div>
          <div class="pt-bio-cell">
            <span class="pt-bio-label">Morte</span>
            <div class="pt-bio-val">
              ${deathYearStr ? `<span>${escapeHtml(deathYearStr)}</span>` : '<span class="pt-bio-indet">Indeterminado</span>'}
              ${hasDeathPlace ? buildPlaceButtonHtml(p.deathPlace, 'Morte') : ''}
            </div>
          </div>
        </div>
      `
      : '';

    const placesJourneyHtml = !isNonMortal
      ? `<div class="pt-bio-grid" style="margin-top:8px;">
          <button type="button" class="pt-meta-badge pt-meta-badge--mentions pt-meta-badge--btn"
            id="pt-btn-people-places"
            title="Abrir Pessoas e Lugares com a jornada de ${escapeHtml(p.name)}">
            Lugares onde passou</button>
        </div>`
      : '';

    const groupsHtml = Array.isArray(p.groups) && p.groups.length
      ? `
        <div class="pt-groups-block">
          <span class="pt-bio-label">Grupos bíblicos (${p.groups.length.toLocaleString('pt-BR')})</span>
          <div class="pt-verses-wrap">
            ${p.groups.map((g) => `
              <button type="button" class="pt-group-chip" data-pt-open-group="${g.index}" title="Abrir ficha do grupo ${escapeHtml(g.name)}">
                <span>${escapeHtml(g.name)}</span>
                ${g.memberCount > 0 ? `<span class="pt-group-count">(${Number(g.memberCount).toLocaleString('pt-BR')})</span>` : ''}
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const lineageTreeHtml = buildLineageTreeHtml(ctx);

    const siblings = ctx.siblings || [];
    const siblingsHtml = siblings.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Irmãos e Irmãs (${siblings.length.toLocaleString('pt-BR')})</span>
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
            <span class="pt-section-label">Outros com o nome "${escapeHtml(p.name)}" (${homonyms.length.toLocaleString('pt-BR')})</span>
          </div>
          <div class="pt-homonyms-wrap">
            ${homonyms.slice(0, 14).map((h) => {
              const normHDis = normalizeAscii(h.disambiguation);
              const cleanHDis = (h.disambiguation && normHDis !== normalizeAscii(h.name)) ? h.disambiguation : '';
              const hSub = cleanHDis || h.surname || h.lifespanLabel || (h.verseCount > 0 ? `${Number(h.verseCount).toLocaleString('pt-BR')} menções` : `#${h.id}`);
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

    const bookCounts = Array.isArray(p.bookCounts) ? p.bookCounts : [];
    const bookDistHtml = buildBookDistSectionHtml(bookCounts, p.verseCount, host.state.selectedBookFilter, {
      clearBtnId: 'pt-clear-book-filter',
      rowAttr: 'data-pt-book-filter'
    });

    const allVerses = Array.isArray(p.verses) ? p.verses : [];
    const firstVerse = allVerses.length ? allVerses[0] : null;
    const filteredVerses = host.state.selectedBookFilter > 0
      ? allVerses.filter(([b]) => Number(b) === Number(host.state.selectedBookFilter))
      : allVerses;
    const visibleVerses = host.state.showAllVerses
      ? filteredVerses
      : filteredVerses.slice(0, INITIAL_VERSES_LIMIT);
    const remainingVerses = Math.max(0, filteredVerses.length - visibleVerses.length);

    const activeFilterBookName = host.state.selectedBookFilter > 0
      ? (getBookName(host.state.selectedBookFilter) || '')
      : '';

    const versesTitle = activeFilterBookName
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length.toLocaleString('pt-BR')})`
      : `Passagens (${p.verseCount > allVerses.length ? `${allVerses.length.toLocaleString('pt-BR')} principais de ${Number(p.verseCount).toLocaleString('pt-BR')}` : allVerses.length.toLocaleString('pt-BR')})`;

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
              ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-verses', text: `Carregando mais passagens (${remainingVerses.toLocaleString('pt-BR')} restantes)...` })
              : ''}
          </div>
        </section>
      `
      : '';

    const normDis = normalizeAscii(p.disambiguation);
    const showDisambigPill = Boolean(
      p.disambiguation &&
      normDis !== normalizeAscii(p.name) &&
      (!p.surname || normDis !== normalizeAscii(p.surname))
    );

    const quickBarHtml = `
      <div class="pt-quick-bar">
        <div class="pt-quick-group">
          ${host.state.history.length > 0 ? '<button type="button" class="pt-quick-btn" id="pt-btn-prev-hist">&larr; Anterior</button>' : ''}
          ${hasTimelineDate ? '<button type="button" class="pt-quick-btn" id="pt-btn-open-timeline">Ver no Tempo</button>' : ''}
          <button type="button" class="pt-quick-btn" id="pt-btn-lookup-dict" title="Buscar ${escapeHtml(p.name)} nos dicionários disponíveis">Dicionário</button>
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
    `;

    const familyCount =
      (ctx.parents ? ctx.parents.length : 0) +
      (ctx.spouses ? ctx.spouses.length : 0) +
      (ctx.children ? ctx.children.length : 0) +
      (siblings.length) +
      (homonyms.length);
    const hasFamilyContent = Boolean(familyCount > 0);
    const hasSpeechesContent = Boolean(spkCtx && spkCtx.totalQuotes > 0);
    const hasPassagesContent = Boolean(bookCounts.length > 0 || allVerses.length > 0);

    const detailTabs = [];
    if (hasFamilyContent) {
      detailTabs.push({ id: 'family', label: 'Família', count: familyCount });
    }
    if (hasSpeechesContent) {
      detailTabs.push({ id: 'speeches', label: 'Falas', count: spkCtx.totalQuotes });
    }
    if (hasPassagesContent) {
      detailTabs.push({ id: 'passages', label: 'Passagens', count: p.verseCount || allVerses.length });
    }

    let activeDetailTab = host.state.detailTab || 'family';
    if (detailTabs.length && !detailTabs.some((t) => t.id === activeDetailTab)) {
      activeDetailTab = detailTabs[0].id;
      host.state.detailTab = activeDetailTab;
    }

    const detailTabsHtml = detailTabs.length > 1
      ? `
        <div class="pt-detail-tabs" role="tablist" aria-label="Seções do personagem">
          ${detailTabs.map((t) => `
            <button
              type="button"
              role="tab"
              aria-selected="${activeDetailTab === t.id ? 'true' : 'false'}"
              class="pt-detail-tab${activeDetailTab === t.id ? ' is-active' : ''}"
              data-pt-detail-tab="${t.id}"
            >
              <span>${escapeHtml(t.label)}</span>
              ${t.count > 0 ? `<span class="pt-detail-tab-count">${Number(t.count).toLocaleString('pt-BR')}</span>` : ''}
            </button>
          `).join('')}
        </div>
      `
      : '';

    const speechesTabHtml = (() => {
      if (!hasSpeechesContent) return '';
      const filteredSpk = host.state.speakerBookFilter > 0
        ? spkCtx.speeches.filter((s) => Number(s.book) === Number(host.state.speakerBookFilter))
        : spkCtx.speeches;
      const spkLimit = Math.max(60, Number(host.state.speakerShowLimit) || 60);
      const visibleSpk = filteredSpk.slice(0, spkLimit);
      const remainingSpk = Math.max(0, filteredSpk.length - visibleSpk.length);
      return `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Falas na Bíblia (${Number(spkCtx.totalQuotes).toLocaleString('pt-BR')}${spkCtx.booksCount > 0 ? ` em ${spkCtx.booksCount} ${Number(spkCtx.booksCount)===1?'livro':'livros'}` : ''})</span>
            ${spkCtx.primaryKindLabelPt ? `<span class="pt-meta-badge" style="background:var(--bg-app);color:var(--text-muted);">${escapeHtml(spkCtx.primaryKindLabelPt)}</span>` : ''}
          </div>
          ${spkCtx.bookCounts && spkCtx.bookCounts.length > 1 ? `
            <div class="pt-spk-filter-row">
              <button type="button" class="pt-mini-btn" data-pt-spk-book="0" style="${host.state.speakerBookFilter === 0 ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">Todos (${Number(spkCtx.totalQuotes).toLocaleString('pt-BR')})</button>
              ${spkCtx.bookCounts.slice(0, 14).map((bc) => `
                <button type="button" class="pt-mini-btn" data-pt-spk-book="${bc.book}" style="${host.state.speakerBookFilter === bc.book ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">
                  ${escapeHtml(bc.bookName)} (${Number(bc.count).toLocaleString('pt-BR')})
                </button>
              `).join('')}
            </div>
          ` : ''}
          <div class="pt-verses-wrap">
            ${visibleSpk.map((s) => {
              const cs = s.chapterStart || 1;
              const vs = s.verseStart || 1;
              const ce = s.chapterEnd || cs;
              const ve = s.verseEnd || vs;
              const baseCompact = formatCompactRef(s.book, cs, vs);
              const chipLabel = ce !== cs
                ? `${baseCompact}–${ce}:${ve}`
                : (ve > vs ? `${baseCompact}–${ve}` : baseCompact);
              const tip = `${s.speakerLabelPt || p.name}${s.deliveryType ? ` • ${s.deliveryType}` : ''} • ${s.refText}`;
              return `
                <button
                  type="button"
                  class="pt-verse-chip"
                  data-pt-nav-book="${s.book}"
                  data-pt-nav-chap="${cs}"
                  data-pt-nav-verse="${vs}"
                  title="${escapeHtml(tip)}"
                >${escapeHtml(chipLabel)}</button>
              `;
            }).join('')}
            ${remainingSpk > 0
              ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-speeches', text: `Carregando mais falas (${remainingSpk.toLocaleString('pt-BR')} restantes)...` })
              : ''}
          </div>
        </section>
      `;
    })();

    const activePanelHtml = activeDetailTab === 'speeches'
      ? speechesTabHtml
      : (activeDetailTab === 'passages'
        ? `${bookDistHtml}${versesHtml}`
        : `${lineageTreeHtml}${siblingsHtml}${homonymsHtml}`);

    host.bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card pt-focus-card" style="--pt-gender-accent:${escapeHtml(accent)};">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(p.name)}</h2>
              ${p.surname ? `<span class="pt-focus-epithet">${escapeHtml(p.surname)}</span>` : ''}
              ${showDisambigPill ? `<span class="pt-focus-disambig">${escapeHtml(p.disambiguation)}</span>` : ''}
            </div>
          </div>

          ${quickBarHtml}
          ${alsoCalledHtml}
          ${badges.length ? `<div class="pt-badges-row">${badges.join('')}</div>` : ''}
          ${bioGridHtml}
          ${placesJourneyHtml}
          ${groupsHtml}
        </section>

        ${detailTabsHtml}
        ${activePanelHtml}

        <div class="pt-source-foot">
          Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')}${hasSpeechesContent ? ' • Banco de Falantes (Texto Original)' : ''}
        </div>
      </div>
    `;

    host.bodyEl.querySelector('#pt-btn-people-places')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'pessoas-lugares',
          initialPeoplePlaces: { mode: 'pessoa', personId: p.id }
        }
      }));
    });

    host.bodyEl.querySelector('#pt-also-toggle')?.addEventListener('click', () => {
      host.state.showAllAlsoCalled = !host.state.showAllAlsoCalled;
      renderFamilyView({ preserveScroll: true });
    });

    host.bodyEl.querySelectorAll('[data-pt-detail-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = String(btn.getAttribute('data-pt-detail-tab') || '').trim();
        if (!nextTab || nextTab === host.state.detailTab) return;
        host.state.detailTab = nextTab;
        renderFamilyView({ preserveScroll: true });
      });
    });

    host.bodyEl.querySelectorAll('[data-pt-spk-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        host.state.speakerBookFilter = Number(btn.getAttribute('data-pt-spk-book')) || 0;
        host.state.speakerShowLimit = 60;
        renderFamilyView({ preserveScroll: true });
      });
    });

    if (preserveScroll) {
      host.bodyEl.scrollTop = prevScrollTop;
    } else if (!host.applyPendingScrollIfAny()) {
      host.bodyEl.scrollTop = 0;
    }

    host.bodyEl.querySelector('#pt-btn-prev-hist')?.addEventListener('click', () => {
      if (host.state.history.length > 0) {
        const prevId = host.state.history.pop();
        host.selectPerson(prevId, { pushHistory: false, switchToFamily: true });
      }
    });

    host.bodyEl.querySelector('#pt-btn-open-timeline')?.addEventListener('click', () => {
      host.state.timelineEra = 'all';
      host.state.timelineQuery = '';
      host.state.timelineOnlyContemp = false;
      host.switchPeopleViewMode('timeline');
    });

    host.bodyEl.querySelector('#pt-btn-lookup-dict')?.addEventListener('click', () => {
      const fallbacks = [];
      if (p.surname) {
        fallbacks.push(`${p.name} ${p.surname}`);
      }
      if (p.disambiguation && !/^#\d+$/.test(p.disambiguation) && p.disambiguation.length <= 28) {
        fallbacks.push(`${p.name} ${p.disambiguation}`);
      }
      if (Array.isArray(p.alsoCalled)) {
        for (const al of p.alsoCalled) {
          if (al && al.name) fallbacks.push(al.name);
          if (al && al.originalName && al.originalName !== al.name) fallbacks.push(al.originalName);
        }
      }
      if (p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()) {
        fallbacks.push(p.originalName);
      }

      host.closePeopleTreeModal();
      host.onLookupDictionary(p.name, {
        fallbackTerms: fallbacks,
        originalName: p.originalName || '',
        originVerse: Number(host.verse) || 0
      });
    });

    host.bodyEl.querySelectorAll('[data-pt-place-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const placeName = btn.getAttribute('data-pt-place-name') || '';
        const placeOrig = btn.getAttribute('data-pt-place-orig') || placeName;
        const rawLat = btn.getAttribute('data-pt-place-lat');
        const rawLon = btn.getAttribute('data-pt-place-lon');
        const lat = rawLat !== '' && rawLat !== null && Number.isFinite(Number(rawLat)) ? Number(rawLat) : null;
        const lon = rawLon !== '' && rawLon !== null && Number.isFinite(Number(rawLon)) ? Number(rawLon) : null;
        const kindLabel = btn.getAttribute('data-pt-place-kind') || 'Local';

        host.closePeopleTreeModal();
        host.onOpenPlace({
          name: placeName,
          originalName: placeOrig,
          lat,
          lon,
          personName: p.name,
          relationKind: kindLabel
        });
      });
    });

    host.bodyEl.querySelectorAll('[data-pt-open-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gIdx = Number(btn.getAttribute('data-pt-open-group'));
        if (!Number.isFinite(gIdx) || gIdx < 0) return;
        host.openGroupDetail(gIdx);
      });
    });

    host.bodyEl.querySelectorAll('[data-pt-book-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bId = Number(btn.getAttribute('data-pt-book-filter')) || 0;
        host.state.selectedBookFilter = host.state.selectedBookFilter === bId ? 0 : bId;
        host.state.showAllVerses = false;
        renderFamilyView({ preserveScroll: true });
      });
    });

    const clearBookFilter = () => {
      host.state.selectedBookFilter = 0;
      host.state.showAllVerses = false;
      renderFamilyView({ preserveScroll: true });
    };
    host.bodyEl.querySelector('#pt-clear-book-filter')?.addEventListener('click', clearBookFilter);
    host.bodyEl.querySelector('#pt-clear-book-filter-2')?.addEventListener('click', clearBookFilter);

    bindAutoLoadSentinel(host.bodyEl, '#pt-btn-more-speeches', () => {
      host.state.speakerShowLimit = (Number(host.state.speakerShowLimit) || 60) + 80;
      renderFamilyView({ preserveScroll: true });
    }, { root: host.bodyEl });

    bindAutoLoadSentinel(host.bodyEl, '#pt-btn-more-verses', () => {
      host.state.showAllVerses = true;
      renderFamilyView({ preserveScroll: true });
    }, { root: host.bodyEl });

    host.bindPersonAndVerseClicks(host.bodyEl);
  }

  return { buildPersonCardHtml, buildBookDistSectionHtml, buildLineageTreeHtml, renderFamilyView };
}
