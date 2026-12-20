import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById
} from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import {
  renderInlinePassageBox,
  parseInlinePassageRefs
} from './inline-passage-preview.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import { mountEbAppGate } from './ebapp-gate.js';

// Conteúdo no módulo de Aplicações ConteudoVisual.ebapp (fora do app).
let JEWISH_MONTHS = null;
let FEAST_PERIOD_FILTERS = null;
let ALL_SACRED_TIMES = null;

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function buildRingSegmentPath(cx, cy, rOuter, rInner, startDeg, endDeg) {
  const p1 = polarToCartesian(cx, cy, rOuter, endDeg);
  const p2 = polarToCartesian(cx, cy, rOuter, startDeg);
  const p3 = polarToCartesian(cx, cy, rInner, startDeg);
  const p4 = polarToCartesian(cx, cy, rInner, endDeg);
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${rOuter} ${rOuter} 0 0 0 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)} A ${rInner} ${rInner} 0 0 1 ${p4.x.toFixed(1)} ${p4.y.toFixed(1)} Z`;
}

function extractPlainVerse(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';
  return rawHtml
    .replace(/<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi, '')
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:p|div|li|h[1-6]|tr|td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function buildGroupOptgroupsHtml(selectedId) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

function renderFeastsTabInner(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null
} = {}) {
  if (!containerEl) return () => {};

  let selectedMonthNum = 1;
  let activePeriodFilter = 'all';
  let searchScopeType = 'group';
  let searchGroupId = 'pentateuch';
  let searchBook = 2;
  let searchMonthFilter = 1;
  let activePreviewKey = '';

  let searching = false;
  let searchProgress = { done: 0, total: 1, percent: 0 };
  let searchResults = null;
  let searchAbort = null;
  let searchSeq = 0;
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function buildBookOptionsHtml() {
    return Array.from({ length: 66 }, (_, i) => {
      const b = i + 1;
      return `<option value="${b}" ${b === searchBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`;
    }).join('');
  }

  function buildPeriodChipsHtml() {
    return `
      <div class="vs-seg-row">
        ${FEAST_PERIOD_FILTERS.map((f) => {
          const cnt = f.id === 'all' ? ALL_SACRED_TIMES.length : ALL_SACRED_TIMES.filter((x) => x.period === f.id).length;
          return `<button type="button" class="vs-chip-btn${activePeriodFilter === f.id ? ' is-active' : ''}" data-feast-pfilter="${f.id}">${escapeHtml(f.label)} (${cnt})</button>`;
        }).join('')}
      </div>
    `;
  }

  function buildSearchControlsInnerHtml() {
    const bookOpts = buildBookOptionsHtml();
    return `
      <div class="vs-controls-grid">
        <select class="vs-select" id="vs-feast-s-month" aria-label="Escolher mês">
          <option value="0" ${searchMonthFilter === 0 ? 'selected' : ''}>Todos os 12 meses</option>
          ${JEWISH_MONTHS.map((m) => `<option value="${m.num}" ${m.num === searchMonthFilter ? 'selected' : ''}>${m.num}º Mês — ${escapeHtml(m.name)} (${escapeHtml(m.modern)})</option>`).join('')}
        </select>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${searchScopeType === 'book' ? ' is-active' : ''}" data-feast-stype="book">Livro</button>
          <button type="button" class="vs-chip-btn${searchScopeType === 'group' ? ' is-active' : ''}" data-feast-stype="group">Coleção</button>
          <button type="button" class="vs-chip-btn${searchScopeType === 'all' ? ' is-active' : ''}" data-feast-stype="all">Toda a Bíblia</button>
        </div>
      </div>
      <div class="vs-controls-grid">
        ${searchScopeType === 'book' ? `<select class="vs-select" id="vs-feast-s-book">${bookOpts}</select>` : ''}
        ${searchScopeType === 'group' ? `<select class="vs-select" id="vs-feast-s-group">${buildGroupOptgroupsHtml(searchGroupId)}</select>` : ''}
        <button type="button" class="vs-chip-btn is-active" id="vs-feast-s-run" ${searching ? 'disabled' : ''}>Pesquisar no Texto</button>
        ${Array.isArray(searchResults) && !searching ? '<button type="button" class="vs-chip-btn" id="vs-feast-s-clear">Limpar busca</button>' : ''}
      </div>
    `;
  }

  function buildTopControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-title">Mês na Roda do Calendário</div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-feast-top-month" aria-label="Selecionar mês na roda">
            ${JEWISH_MONTHS.map((m) => `<option value="${m.num}" ${m.num === selectedMonthNum ? 'selected' : ''}>${m.num}º Mês — ${escapeHtml(m.name)} (${escapeHtml(m.modern)})</option>`).join('')}
          </select>
        </div>

        <div class="vs-card-title" style="margin-top:6px;">Filtrar Datas Festivas e Ciclos</div>
        ${buildPeriodChipsHtml()}

        <div class="vs-card-title" style="margin-top:6px;">Buscar Eventos por Mês na Bíblia</div>
        ${buildSearchControlsInnerHtml()}
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;

    scopeRoot.querySelector('#vs-feast-top-month')?.addEventListener('change', (ev) => {
      selectedMonthNum = Number(ev.target.value) || 1;
      searchMonthFilter = selectedMonthNum;
      activePreviewKey = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelectorAll('[data-feast-pfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePeriodFilter = btn.getAttribute('data-feast-pfilter') || 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-feast-s-month')?.addEventListener('change', (ev) => {
      searchMonthFilter = Number(ev.target.value) || 0;
      notifyTopControls(false);
    });

    scopeRoot.querySelectorAll('[data-feast-stype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        searchScopeType = btn.getAttribute('data-feast-stype') || 'book';
        if (isDropdown) {
          notifyTopControls(true);
        } else {
          render();
        }
      });
    });

    scopeRoot.querySelector('#vs-feast-s-book')?.addEventListener('change', (ev) => {
      searchBook = Number(ev.target.value) || 1;
    });

    scopeRoot.querySelector('#vs-feast-s-group')?.addEventListener('change', (ev) => {
      searchGroupId = ev.target.value || 'pentateuch';
    });

    scopeRoot.querySelector('#vs-feast-s-clear')?.addEventListener('click', () => {
      cancelSearch();
      searchResults = null;
      activePreviewKey = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-feast-s-run')?.addEventListener('click', () => {
      if (isDropdown && typeof closeTopControls === 'function') {
        closeTopControls();
      }
      runCalendarSearch({ scrollToResults: isDropdown });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const sel = JEWISH_MONTHS.find((m) => m.num === selectedMonthNum) || JEWISH_MONTHS[0];
        const shortMonth = `${sel.num}º ${sel.name.split(' ')[0]}`;
        if (searching) return `Buscando... ${searchProgress.percent}%`;
        if (Array.isArray(searchResults)) {
          const mTag = searchMonthFilter > 0
            ? (JEWISH_MONTHS.find((m) => m.num === searchMonthFilter)?.name.split(' ')[0] || 'Mês')
            : '12 meses';
          return `Busca: ${mTag} (${searchResults.length})`;
        }
        if (activePeriodFilter !== 'all') {
          const pObj = FEAST_PERIOD_FILTERS.find((f) => f.id === activePeriodFilter);
          return `${shortMonth} • ${pObj ? pObj.label.split(' ')[0] : activePeriodFilter}`;
        }
        return `${shortMonth} • ${sel.modern}`;
      },
      hasDot: () => Boolean(
        selectedMonthNum !== 1 ||
        activePeriodFilter !== 'all' ||
        searching ||
        Array.isArray(searchResults)
      ),
      buildHtml: buildTopControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function clearAllInlineHosts() {
    ['#vs-feast-month-inline-host', '#vs-feast-search-inline-host', '#vs-feast-list-inline-host'].forEach((sel) => {
      const el = containerEl.querySelector(sel);
      if (el) el.innerHTML = '';
    });
  }

  function openInlineFeastRef({ hostSelector, key, title, subtitle, refText, fallbackObj }) {
    clearAllInlineHosts();
    if (!key) {
      activePreviewKey = '';
      containerEl.querySelectorAll('[data-feast-ref-key]').forEach((b) => b.classList.remove('is-active'));
      return;
    }

    const host = containerEl.querySelector(hostSelector);
    if (!host) return;

    activePreviewKey = key;
    containerEl.querySelectorAll('[data-feast-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-feast-ref-key') === activePreviewKey);
    });

    const parsed = parseInlinePassageRefs(refText);
    const refsPayload = parsed.length ? refText : (fallbackObj ? [fallbackObj] : []);

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refsPayload,
      onNavigateVerse,
      onClose: () => {
        activePreviewKey = '';
        containerEl.querySelectorAll('[data-feast-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function cancelSearch() {
    if (searchAbort) {
      try { searchAbort.abort(); } catch (err) { /* noop */ }
      searchAbort = null;
    }
    searching = false;
  }

  async function runCalendarSearch({ scrollToResults = false } = {}) {
    const bible = store.getActiveBible() || store.getBibles()[0] || null;
    if (!bible || destroyed) return;
    const adapter = getAdapterForModule(bible);
    if (!adapter) return;

    cancelSearch();
    const seq = ++searchSeq;
    searchAbort = new AbortController();
    const signal = searchAbort.signal;
    searching = true;
    searchResults = [];
    searchProgress = { done: 0, total: 1, percent: 0 };
    notifyTopControls(false);
    render();

    if (scrollToResults) {
      window.requestAnimationFrame(() => {
        const card = containerEl.querySelector('#vs-feast-search-card');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }

    let books = [];
    if (searchScopeType === 'all') {
      for (let b = 1; b <= 66; b++) books.push(b);
    } else if (searchScopeType === 'group') {
      books = getBookGroupById(searchGroupId).books.slice();
    } else {
      books = [searchBook];
    }

    const monthsToCheck = searchMonthFilter > 0
      ? JEWISH_MONTHS.filter((m) => m.num === searchMonthFilter)
      : JEWISH_MONTHS;

    const tasks = [];
    for (const b of books) {
      let chs = store.getCachedChapters(bible.path, b);
      if (!Array.isArray(chs) || !chs.length) {
        chs = await adapter.getChaptersForBook(bible.path, b).catch(() => []);
        if (Array.isArray(chs) && chs.length) store.setCachedChapters(bible.path, b, chs);
      }
      for (const ch of Array.isArray(chs) ? chs : []) {
        tasks.push({ book: b, chapter: Number(ch) });
      }
    }

    const found = [];
    const total = Math.max(1, tasks.length);
    const BATCH = 8;

    for (let i = 0; i < tasks.length; i += BATCH) {
      if (destroyed || seq !== searchSeq || signal.aborted) return;
      const batch = tasks.slice(i, i + BATCH);
      const batchRes = await Promise.all(
        batch.map((t) =>
          adapter
            .getChapterVerses(bible.path, t.book, t.chapter, { showStrongs: false, showMorph: false })
            .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
            .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
        )
      );

      if (destroyed || seq !== searchSeq || signal.aborted) return;

      for (const chObj of batchRes) {
        for (const v of chObj.verses) {
          const vNum = Number(v && v.verse) || 0;
          if (!vNum) continue;
          const plain = extractPlainVerse(v);
          if (!plain) continue;

          for (const m of monthsToCheck) {
            if (m.searchRegex.test(plain)) {
              if (found.length < 120) {
                found.push({
                  monthNum: m.num,
                  monthName: m.name.split(' ')[0],
                  color: m.color,
                  book: chObj.book,
                  chapter: chObj.chapter,
                  verse: vNum,
                  ref: formatReference(chObj.book, chObj.chapter, vNum),
                  snippet: plain.length > 160 ? `${plain.slice(0, 158).trim()}…` : plain
                });
              }
              break;
            }
          }
        }
      }

      const done = Math.min(tasks.length, i + batch.length);
      searchProgress = { done, total, percent: Math.round((done / total) * 100) };
      if (tasks.length > 16) {
        notifyTopControls(false);
        render();
      }
    }

    if (destroyed || seq !== searchSeq || signal.aborted) return;
    searching = false;
    searchAbort = null;
    searchResults = found;
    notifyTopControls(true);
    render();
  }

  function render() {
    if (destroyed || !containerEl) return;
    const sel = JEWISH_MONTHS.find((m) => m.num === selectedMonthNum) || JEWISH_MONTHS[0];
    const CX = 180;
    const CY = 180;
    const monthRefKey = `month:${sel.num}:${sel.ref.label}`;

    const wedgesHtml = JEWISH_MONTHS.map((m, idx) => {
      const startDeg = idx * 30;
      const endDeg = startDeg + 29.2;
      const midDeg = startDeg + 14.6;
      const isSel = m.num === selectedMonthNum;
      const d = buildRingSegmentPath(CX, CY, isSel ? 162 : 154, 82, startDeg, endDeg);
      const lblPos = polarToCartesian(CX, CY, 120, midDeg);
      const hasFeast = m.feasts.length > 0;

      return `
        <g data-feast-month="${m.num}" style="cursor:pointer;">
          <path d="${d}" fill="${m.color}" fill-opacity="${isSel ? '1' : '0.72'}" stroke="var(--bg-surface, #fff)" stroke-width="${isSel ? '2.5' : '1'}"></path>
          <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y - 2).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#ffffff">${escapeHtml(m.name.split(' ')[0])}</text>
          <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y + 10).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#ffffff" opacity="0.92">${hasFeast ? '★ Festa' : escapeHtml(m.modern)}</text>
        </g>
      `;
    }).join('');

    const filteredTimes = ALL_SACRED_TIMES.filter(
      (item) => activePeriodFilter === 'all' || item.period === activePeriodFilter
    );

    const showSearchSection = !docked || searching || Array.isArray(searchResults);
    const searchMonthLabel = searchMonthFilter > 0
      ? (JEWISH_MONTHS.find((m) => m.num === searchMonthFilter)?.name || 'Mês selecionado')
      : 'Todos os 12 meses';

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Calendário Agrícola e Festas Bíblicas</span>
          <span style="color:var(--text-muted);">toque num mês da roda</span>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:center;">
          <svg viewBox="0 0 360 360" style="width:100%;max-width:330px;height:auto;user-select:none;" role="img" aria-label="Roda do Calendário Bíblico">
            ${wedgesHtml}
            <circle cx="${CX}" cy="${CY}" r="74" fill="var(--bg-surface, #ffffff)" stroke="var(--border, rgba(0,0,0,0.12))" stroke-width="1.5"></circle>
            <text x="${CX}" y="${CY - 12}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #626d7a)">MÊS ${sel.num} (CIV. ${sel.civilNum})</text>
            <text x="${CX}" y="${CY + 6}" text-anchor="middle" font-size="14" font-weight="900" fill="${sel.color}">${escapeHtml(sel.name.split(' ')[0])}</text>
            <text x="${CX}" y="${CY + 22}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text-muted, #626d7a)">${escapeHtml(sel.modern)}</text>
          </svg>

          <div style="flex:1;min-width:250px;display:flex;flex-direction:column;gap:8px;padding:13px;border-radius:10px;border:1.5px solid ${sel.color};background:var(--bg-app);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:16px;color:${sel.color};">${sel.num}º Mês Religioso (${sel.civilNum}º Civil) — ${escapeHtml(sel.name)}</strong>
              <button
                type="button"
                class="app-open-ref-btn${activePreviewKey === monthRefKey ? ' is-active' : ''}"
                data-feast-ref-key="${escapeHtml(monthRefKey)}"
                data-feast-host="#vs-feast-month-inline-host"
                data-feast-ref-txt="${escapeHtml(sel.ref.label)}"
                data-feast-fallback="${sel.ref.book}:${sel.ref.ch}:${sel.ref.v}"
                data-feast-title="${escapeHtml(sel.name)}"
                data-feast-sub="${escapeHtml(`${sel.modern} • ${sel.season}`)}"
              >${escapeHtml(sel.ref.label)}</button>
            </div>
            <div><strong>Período &amp; Clima:</strong> ${escapeHtml(sel.modern)} (${escapeHtml(sel.season)}) • ${escapeHtml(sel.climate)}</div>
            <div><strong>Ciclo agrícola:</strong> ${escapeHtml(sel.agri)}</div>
            <div><strong>Eventos bíblicos neste mês:</strong> ${escapeHtml(sel.events)}</div>
            <div>
              <strong>Festas:</strong>
              ${sel.feasts.length
                ? `<div class="vs-seg-row" style="margin-top:5px;">${sel.feasts.map((f) => `<span class="vs-q-badge" style="background:var(--bg-surface);border:1px solid ${sel.color};color:var(--text-main);">${escapeHtml(f)}</span>`).join('')}</div>`
                : '<span style="color:var(--text-muted);">Nenhuma festa solene principal.</span>'}
            </div>
            ${sel.ntFulfillment !== '—' ? `<div style="padding:8px 10px;border-radius:8px;background:var(--bg-surface);border-left:3px solid ${sel.color};"><strong>Cumprimento / Eco no NT:</strong> ${escapeHtml(sel.ntFulfillment)}</div>` : ''}
            <div class="vs-seg-row" style="margin-top:4px;">
              <button type="button" class="vs-chip-btn" data-feast-open-tab="sacrifices">Ofertas em Sacrifícios</button>
              <button type="button" class="vs-chip-btn" data-feast-open-tab="agricultura-calendario">Chuva e colheita do mês</button>
              <button type="button" class="vs-chip-btn" data-feast-open-tab="templo-camadas">Templo em Camadas</button>
            </div>
          </div>
        </div>
        <div id="vs-feast-month-inline-host"></div>
      </section>

      ${showSearchSection ? `
        <section class="vs-card" id="vs-feast-search-card">
          <div class="vs-card-head">
            <span class="vs-card-title">${docked ? `Busca no Texto Bíblico — ${escapeHtml(searchMonthLabel)}` : 'Buscar Eventos por Mês e Escopo na Bíblia'}</span>
            ${docked && !searching && Array.isArray(searchResults) ? '<button type="button" class="vs-chip-btn" id="vs-feast-s-clear-inline">Fechar busca</button>' : ''}
          </div>

          ${docked ? '' : buildSearchControlsInnerHtml()}

          ${searching ? `
            <div class="vs-progress-box">
              <div style="font-weight:700;">Buscando referências de calendário... (${searchProgress.percent}%)</div>
              <div class="vs-progress-track"><div class="vs-progress-fill" style="width:${Math.max(4, searchProgress.percent)}%;"></div></div>
              <button type="button" class="vs-chip-btn" id="vs-feast-s-cancel">Cancelar</button>
            </div>
          ` : ''}

          <div id="vs-feast-search-inline-host"></div>

          ${!searching && Array.isArray(searchResults) ? `
            <div style="font-size:13px;font-weight:700;color:var(--text-muted);">${formatIntBr(searchResults.length)} ${searchResults.length === 1 ? 'passagem encontrada' : 'passagens encontradas'} — toque para ler a passagem aqui:</div>
            ${searchResults.length ? `
              <div class="vs-occ-list">
                ${searchResults.map((r, rIdx) => {
                  const sKey = `srch:${rIdx}:${r.book}:${r.chapter}:${r.verse}`;
                  return `
                    <button
                      type="button"
                      class="vs-occ-item"
                      data-feast-ref-key="${escapeHtml(sKey)}"
                      data-feast-host="#vs-feast-search-inline-host"
                      data-feast-ref-txt="${escapeHtml(r.ref)}"
                      data-feast-fallback="${r.book}:${r.chapter}:${r.verse}"
                      data-feast-title="${escapeHtml(r.ref)}"
                      data-feast-sub="${escapeHtml(`Calendário • ${r.monthName}`)}"
                      style="border-left:4px solid ${r.color};"
                    >
                      <span class="vs-occ-ref">${escapeHtml(r.ref)} <span style="font-weight:600;color:${r.color};">• ${escapeHtml(r.monthName)}</span></span>
                      <span class="vs-occ-snippet">${escapeHtml(r.snippet)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : '<div style="color:var(--text-muted);padding:10px 0;">Nenhuma menção a este mês/festa encontrada no escopo escolhido.</div>'}
          ` : ''}
        </section>
      ` : ''}

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Todas as Datas Festivas e Ciclos Sagrados (${filteredTimes.length}${filteredTimes.length !== ALL_SACRED_TIMES.length ? ` de ${ALL_SACRED_TIMES.length}` : ''})</span>
          ${docked && activePeriodFilter !== 'all'
            ? '<button type="button" class="vs-chip-btn" id="vs-feast-clear-pfilter">Limpar filtro</button>'
            : '<span style="color:var(--text-muted);">toque na referência para ler aqui</span>'}
        </div>
        ${docked ? '' : buildPeriodChipsHtml()}

        <div id="vs-feast-list-inline-host"></div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));gap:9px;">
          ${filteredTimes.map((item, idx) => {
            const fKey = `sacred:${idx}:${item.ref.label}`;
            return `
              <article style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${item.color};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${item.color};">${escapeHtml(item.freq)}</span>
                  <button
                    type="button"
                    class="app-open-ref-btn${activePreviewKey === fKey ? ' is-active' : ''}"
                    data-feast-ref-key="${escapeHtml(fKey)}"
                    data-feast-host="#vs-feast-list-inline-host"
                    data-feast-ref-txt="${escapeHtml(item.ref.label)}"
                    data-feast-fallback="${item.ref.book}:${item.ref.ch}:${item.ref.v}"
                    data-feast-title="${escapeHtml(item.name)}"
                    data-feast-sub="${escapeHtml(item.date)}"
                  >${escapeHtml(item.ref.label)}</button>
                </div>
                <strong>${escapeHtml(item.name)}</strong>
                <div style="font-size:12.5px;font-weight:600;color:var(--text-muted);">${escapeHtml(item.date)}</div>
                <div style="color:var(--text-muted);">${escapeHtml(item.meaning)}</div>
                <div class="vs-seg-row" style="margin-top:auto;">
                  <button type="button" class="vs-chip-btn" data-feast-open-tab="sacrifices">Ofertas desta data</button>
                  <button type="button" class="vs-chip-btn" data-feast-open-tab="agricultura-calendario">Estação e colheita</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-feast-open-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
          detail: { initialTab: btn.getAttribute('data-feast-open-tab') }
        }));
      });
    });

    containerEl.querySelectorAll('[data-feast-month]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedMonthNum = Number(el.getAttribute('data-feast-month')) || 1;
        searchMonthFilter = selectedMonthNum;
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-feast-clear-pfilter')?.addEventListener('click', () => {
        activePeriodFilter = 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
      containerEl.querySelector('#vs-feast-s-clear-inline')?.addEventListener('click', () => {
        cancelSearch();
        searchResults = null;
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelector('#vs-feast-s-cancel')?.addEventListener('click', () => {
      cancelSearch();
      notifyTopControls(true);
      render();
    });

    containerEl.querySelectorAll('[data-feast-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-feast-ref-key') || '';
        const hostSelector = btn.getAttribute('data-feast-host') || '#vs-feast-list-inline-host';
        const refText = btn.getAttribute('data-feast-ref-txt') || '';
        const title = btn.getAttribute('data-feast-title') || refText;
        const subtitle = btn.getAttribute('data-feast-sub') || '';
        const [fbBook, fbCh, fbV] = (btn.getAttribute('data-feast-fallback') || '').split(':').map(Number);

        if (activePreviewKey === key) {
          openInlineFeastRef({ key: '' });
          return;
        }

        openInlineFeastRef({
          hostSelector,
          key,
          title,
          subtitle,
          refText,
          fallbackObj: fbBook > 0 ? { book: fbBook, chapter: fbCh || 1, verse: fbV || 1, label: refText } : null
        });
      });
    });
  }

  render();
  return () => { destroyed = true; cancelSearch(); };
}

// FIM visual-studio-feasts.js
export function renderFeastsTab(containerEl, opts = {}) {
  if (!containerEl) return () => {};
  if (JEWISH_MONTHS) return renderFeastsTabInner(containerEl, opts);
  return mountEbAppGate(containerEl, 'conteudo-visual', async () => {
    const d = await loadEbAppJson('conteudo-visual', 'feasts');
    JEWISH_MONTHS = d.JEWISH_MONTHS; JEWISH_MONTHS.forEach((m) => { if (m.searchRegexSource) m.searchRegex = new RegExp(m.searchRegexSource, m.searchRegexFlags || 'i'); }); FEAST_PERIOD_FILTERS = d.FEAST_PERIOD_FILTERS; ALL_SACRED_TIMES = d.ALL_SACRED_TIMES;
  }, () => renderFeastsTabInner(containerEl, opts));
}
