/**
 * Visualizador Dedicado para a base `hebrew_lexicon.db` (Open Scriptures — BDB Raízes & Strong AT).
 * Fonte única e isolada: Open Scriptures HebrewLexicon (CC BY 4.0 / Domínio Público BDB).
 *
 * Recursos exibidos:
 * - Sub-aba 1 (`verse`): Verbetes BDB que citam o versículo atual + Inspetor completo de Raiz/Derivados.
 * - Sub-aba 2 (`search`): Pesquisa off-line em 11.845 verbetes BDB e 8.674 Strong (por código H...,
 *   hebraico/aramaico com ou sem vogais, transliteração, ID BDB ou definição em inglês).
 * - Árvore clicável de família de raízes (`familyEntries`), tradução PT-BR sob demanda em cache
 *   permanente (`longtext`) e salto direto para os versículos do AT citados no BDB.
 */

import { formatReference } from '../core/canon.js';
import {
  clearHebrewLexiconCache,
  getHebrewLexiconVerseBundle,
  getHebrewLexiconEntryDetail,
  searchHebrewLexiconEntries,
  buildHebrewLexiconAiGroundingText
} from '../formats/hebrew-lexicon-service.js';
import { translateHebrewLexiconEntryOnDemand } from '../ai/macula-ai-translator.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMultilineHtml(text) {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

export function ensureHebrewLexiconPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-hebrew-lexicon-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-hebrew-lexicon-styles';
  st.textContent = `
    .mac-bdb-subtabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mac-bdb-search-row {
      display: flex;
      gap: 6px;
      align-items: center;
      flex-wrap: wrap;
    }
    .mac-bdb-input {
      flex: 1 1 200px;
      min-height: 36px;
      padding: 6px 11px;
      border-radius: 8px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.4px;
    }
    .mac-bdb-input:focus {
      outline: none;
      border-color: #7c3aed;
    }
    .mac-bdb-chip-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .mac-bdb-word-chip {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      padding: 6px 10px;
      border-radius: 9px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      cursor: pointer;
      gap: 2px;
      min-width: 78px;
      max-width: 170px;
    }
    .mac-bdb-word-chip.is-selected {
      border-color: #7c3aed;
      background: rgba(124, 58, 237, 0.11);
      box-shadow: 0 0 0 1.5px #7c3aed;
    }
    .mac-bdb-word-chip.is-root {
      border-top: 3px solid #7c3aed;
    }
    .mac-bdb-heb {
      direction: rtl;
      font-size: 20px;
      font-weight: 700;
      line-height: 1.3;
    }
    .mac-bdb-sub {
      font-size: 10.6px;
      color: var(--text-muted, #5a616a);
      max-width: 150px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mac-bdb-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--bdb-col, #7c3aed);
      color: #ffffff;
      font-size: 10.2px;
      font-weight: 800;
      line-height: 1.45;
      white-space: nowrap;
    }
    .mac-bdb-entry-text {
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      font-size: 13px;
      line-height: 1.58;
      color: var(--text-main, #1f2328);
      user-select: text;
      word-break: break-word;
    }
    .mac-bdb-entry-text--pt {
      border-left: 4px solid #059669;
      background: rgba(5, 150, 105, 0.06);
    }
    .mac-bdb-search-item {
      width: 100%;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .mac-bdb-search-item.is-active {
      border-color: #7c3aed;
      background: rgba(124, 58, 237, 0.1);
    }
    .mac-bdb-refs-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      max-height: 160px;
      overflow-y: auto;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia BDB Raízes (Open Scriptures) dentro do painel Texto Original.
 */
export function createHebrewLexiconPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureHebrewLexiconPanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    subTab: 'verse', // 'verse' | 'search'
    loading: false,
    error: '',
    bundle: null,
    selectedBdbId: '',
    selectedStrongId: '',
    detailLoading: false,
    detail: null,
    searchQuery: '',
    searchLoading: false,
    searchResults: null,
    trBusy: false,
    trError: ''
  };

  let loadSeq = 0;
  let detailSeq = 0;

  async function selectEntry({ bdbId = '', strongId = '' } = {}) {
    const seq = ++detailSeq;
    state.selectedBdbId = String(bdbId || '').trim();
    state.selectedStrongId = String(strongId || '').trim();
    state.detailLoading = true;
    state.trError = '';
    onRender();

    try {
      const det = await getHebrewLexiconEntryDetail({
        bdbId: state.selectedBdbId,
        strongId: state.selectedStrongId
      });
      if (seq !== detailSeq) return;
      state.detail = det;
      if (det && det.bdbEntry && det.bdbEntry.bdbId) {
        state.selectedBdbId = det.bdbEntry.bdbId;
      }
      if (det && det.strongEntry && det.strongEntry.strongId) {
        state.selectedStrongId = det.strongEntry.strongId;
      }
    } catch (err) {
      if (seq !== detailSeq) return;
      state.detail = null;
    } finally {
      if (seq === detailSeq) {
        state.detailLoading = false;
        onRender();
      }
    }
  }

  async function load({
    dbInfo = null,
    targetBook = null,
    targetChapter = null,
    targetVerse = null,
    initialSubTab = '',
    preserveSelection = false
  } = {}) {
    const seq = ++loadSeq;

    if (dbInfo) state.dbInfo = dbInfo;
    if (targetBook !== null) state.viewBook = Number(targetBook) || state.viewBook;
    if (targetChapter !== null) state.viewChapter = Number(targetChapter) || state.viewChapter;
    if (targetVerse !== null) state.viewVerse = Number(targetVerse) || state.viewVerse;
    if (initialSubTab === 'verse' || initialSubTab === 'search') {
      state.subTab = initialSubTab;
    }

    onScopeChange({
      viewBook: state.viewBook,
      viewChapter: state.viewChapter,
      viewVerse: state.viewVerse
    });

    state.loading = true;
    state.error = '';
    state.trError = '';
    onRender();

    try {
      const res = await getHebrewLexiconVerseBundle(
        state.viewBook,
        state.viewChapter,
        state.viewVerse
      );
      if (seq !== loadSeq) return;
      state.bundle = res;

      if (preserveSelection && (state.selectedBdbId || state.selectedStrongId)) {
        state.loading = false;
        await selectEntry({
          bdbId: state.selectedBdbId,
          strongId: state.selectedStrongId
        });
        return;
      }

      if (res && Array.isArray(res.verseEntries) && res.verseEntries.length > 0) {
        const first = res.verseEntries[0];
        state.loading = false;
        await selectEntry({
          bdbId: first.bdbId,
          strongId: first.primaryStrong
        });
        return;
      }

      state.detail = null;
      state.selectedBdbId = '';
      state.selectedStrongId = '';
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar hebrew_lexicon.db.';
      state.bundle = null;
      state.detail = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearHebrewLexiconCache();
    await load({
      dbInfo: state.dbInfo,
      targetBook: state.viewBook,
      targetChapter: state.viewChapter,
      targetVerse: state.viewVerse,
      preserveSelection
    });
  }

  async function runSearch(queryText) {
    const clean = String(queryText || '').trim();
    state.searchQuery = clean;
    if (!clean) {
      state.searchResults = null;
      onRender();
      return;
    }
    state.searchLoading = true;
    onRender();
    try {
      const items = await searchHebrewLexiconEntries(clean, { limit: 60 });
      state.searchResults = items;
      state.searchLoading = false;
      onRender();
      if (items.length === 1) {
        await selectEntry({ bdbId: items[0].bdbId, strongId: items[0].strongId });
      }
    } catch (err) {
      state.searchResults = [];
      state.searchLoading = false;
      onRender();
    }
  }

  async function runTranslateCurrentEntry({ forceRetranslate = false } = {}) {
    if (state.trBusy || !state.detail) return;
    const det = state.detail;
    const b = det.bdbEntry;
    const s = det.strongEntry;

    state.trBusy = true;
    state.trError = '';
    onRender();

    try {
      await translateHebrewLexiconEntryOnDemand({
        bdbId: b ? b.bdbId : '',
        strongId: s ? s.strongId : '',
        lemmaHeb: (b && b.lemmaHeb) || (s && s.lemmaHeb) || '',
        rootHeb: (b && b.rootHeb) || '',
        bdbText: (b && b.fullText) || '',
        strongMeaning: (s && s.meaning) || '',
        strongUsage: (s && s.usage) || '',
        strongSource: (s && s.sourceNote) || '',
        forceRetranslate
      });
      await selectEntry({
        bdbId: state.selectedBdbId,
        strongId: state.selectedStrongId
      });
    } catch (err) {
      state.trError = (err && err.message) || 'Não foi possível traduzir este verbete agora.';
    } finally {
      state.trBusy = false;
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildHebrewLexiconAiGroundingText({
      book: state.viewBook,
      chapter: state.viewChapter,
      verse: state.viewVerse,
      selectedDetail: state.detail,
      verseEntries: (state.bundle && state.bundle.verseEntries) || []
    });
  }

  function getHeaderSubtitle() {
    const b = state.detail && state.detail.bdbEntry;
    const s = state.detail && state.detail.strongEntry;
    if (b) {
      return `Open Scriptures • BDB ${b.bdbId}${b.primaryStrong ? ` • ${b.primaryStrong}` : ''}${b.rootHeb ? ` • Raiz ${b.rootHeb}` : ''}`;
    }
    if (s) {
      return `Open Scriptures • Strong ${s.strongId} (${s.lemmaHeb})`;
    }
    const cnt = state.bundle && Array.isArray(state.bundle.verseEntries)
      ? state.bundle.verseEntries.length
      : 0;
    return `Open Scriptures • BDB Raízes AT${cnt ? ` • ${cnt} verbete(s) citado(s)` : ''}`;
  }

  function getActiveRefLabel() {
    return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function hasDataForAi() {
    return Boolean(
      state.bundle &&
      state.bundle.available &&
      (state.detail || (Array.isArray(state.bundle.verseEntries) && state.bundle.verseEntries.length > 0))
    );
  }

  function buildDetailInspectorHtml() {
    if (state.detailLoading) {
      return '<div class="mac-card" style="text-align:center;padding:18px;">Carregando verbete e família de raízes...</div>';
    }
    const det = state.detail;
    if (!det || (!det.bdbEntry && !det.strongEntry)) return '';

    const b = det.bdbEntry;
    const s = det.strongEntry;
    const lemmaTitle = (b && b.lemmaHeb) || (s && s.lemmaHeb) || '—';
    const langPt = (b && b.langPt) || (s && s.langPt) || 'Hebraico';
    const posPt = (b && b.posPt) || (s && s.posPt) || '';
    const hasPt = Boolean(det.translatedPt);
    const showPt = hasPt && det.displayMode !== 'orig';
    const showOrig = !hasPt || det.displayMode === 'orig' || det.displayMode === 'both';

    const kvItems = [];
    if (b) {
      kvItems.push({ k: 'ID BDB', v: b.bdbId });
      kvItems.push({ k: 'Raiz da Família', v: b.rootHeb ? `${b.rootHeb} (${b.rootBdbId || b.familyKey})` : (b.familyKey || '—') });
      kvItems.push({ k: 'Strong(s) Vinculado(s)', v: b.strongIds.length ? b.strongIds.join(', ') : (s ? s.strongId : '—') });
      if (b.twot) kvItems.push({ k: 'Código TWOT', v: b.twot });
    }
    if (s) {
      if (!b) kvItems.push({ k: 'Código Strong', v: s.strongId });
      if (s.xlit) kvItems.push({ k: 'Transliteração', v: s.xlit });
      if (s.pron) kvItems.push({ k: 'Pronúncia', v: s.pron });
    }

    const familyHtml = Array.isArray(det.familyEntries) && det.familyEntries.length > 1
      ? `
        <section class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Árvore da Família de Raiz (${det.familyEntries.length} termo(s))</span>
            <span style="font-size:11.4px;color:var(--text-muted);font-weight:700;">Família ${escapeHtml(b.familyKey)}</span>
          </div>
          <div style="font-size:11.4px;color:var(--text-muted);">
            Toque em qualquer derivado abaixo para navegar dentro da mesma raiz hebraica/aramaica:
          </div>
          <div class="mac-bdb-chip-list" style="direction:rtl;">
            ${det.familyEntries.map((fam) => {
              const isCur = b && fam.bdbId === b.bdbId;
              return `
                <button type="button"
                  class="mac-bdb-word-chip${isCur ? ' is-selected' : ''}${fam.isRoot ? ' is-root' : ''}"
                  data-bdb-open-id="${escapeHtml(fam.bdbId)}"
                  data-bdb-open-strong="${escapeHtml(fam.primaryStrong || '')}"
                  title="${escapeHtml(fam.shortDef || fam.bdbId)}">
                  ${fam.isRoot ? '<span class="mac-bdb-badge" style="direction:ltr;">RAIZ</span>' : ''}
                  <span class="mac-bdb-heb">${escapeHtml(fam.lemmaHeb)}</span>
                  <span class="mac-bdb-sub" style="direction:ltr;">${escapeHtml(fam.primaryStrong || fam.posPt || fam.bdbId)}</span>
                  ${fam.shortDef ? `<span class="mac-bdb-sub" style="direction:ltr;">${escapeHtml(fam.shortDef)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      `
      : '';

    const rootStrongsHtml = s && Array.isArray(s.rootStrongs) && s.rootStrongs.length
      ? `
        <div class="mac-btn-row" style="margin-top:2px;">
          <span style="font-size:11.6px;font-weight:700;color:var(--text-muted);">Raízes citadas no Strong:</span>
          ${s.rootStrongs.map((rs) => `
            <button type="button" class="mac-btn mac-btn--sm" data-bdb-open-strong="${escapeHtml(rs)}" data-bdb-open-id="">
              ${escapeHtml(rs)}
            </button>
          `).join('')}
        </div>
      `
      : '';

    const citedVersesHtml = Array.isArray(det.citedVerses) && det.citedVerses.length
      ? `
        <section class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Versículos do AT citados neste verbete BDB (${det.citedVerses.length})</span>
          </div>
          <div class="mac-bdb-refs-wrap">
            ${det.citedVerses.map((cv) => `
              <button type="button" class="mac-btn mac-btn--sm" data-bdb-jump="${cv.book}:${cv.chapter}:${cv.verse}">
                ${escapeHtml(cv.refPt)}
              </button>
            `).join('')}
          </div>
        </section>
      `
      : '';

    return `
      <section class="mac-card mac-card--accent" style="border-color:#7c3aed;">
        <div class="mac-card-head">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="mac-bdb-heb" style="font-size:24px;">${escapeHtml(lemmaTitle)}</span>
            <span class="mac-bdb-badge">${escapeHtml(langPt)}</span>
            ${b && b.isRoot ? '<span class="mac-bdb-badge" style="--bdb-col:#059669;">Raiz Principal</span>' : ''}
            ${posPt ? `<span style="font-size:12px;font-weight:700;color:#7c3aed;">${escapeHtml(posPt)}</span>` : ''}
          </div>
          <button type="button" class="mac-btn mac-btn--sm${hasPt ? '' : ' mac-btn--ok'}" id="bdb-btn-translate" ${state.trBusy ? 'disabled' : ''}>
            ${state.trBusy
              ? 'Traduzindo...'
              : (hasPt ? 'Retraduzir PT-BR' : 'Traduzir verbete (PT-BR)')}
          </button>
        </div>

        ${state.trError ? `<div style="font-size:12px;font-weight:700;color:#b91c1c;">${escapeHtml(state.trError)}</div>` : ''}

        <div class="mac-kv-grid">
          ${kvItems.map((kv) => `
            <div class="mac-kv">
              <span class="mac-kv-k">${escapeHtml(kv.k)}</span>
              <span class="mac-kv-v">${escapeHtml(kv.v)}</span>
            </div>
          `).join('')}
        </div>

        ${showPt ? `
          <div style="font-size:11.2px;font-weight:800;color:#047857;text-transform:uppercase;">Tradução PT-BR (Cache Off-line)</div>
          <div class="mac-bdb-entry-text mac-bdb-entry-text--pt">${formatMultilineHtml(det.translatedPt)}</div>
        ` : ''}

        ${showOrig && b && b.fullText ? `
          <div style="font-size:11.2px;font-weight:800;color:#7c3aed;text-transform:uppercase;">Verbete Brown-Driver-Briggs (Original EN)</div>
          <div class="mac-bdb-entry-text">${formatMultilineHtml(b.fullText)}</div>
        ` : ''}

        ${showOrig && s ? `
          <div style="font-size:11.2px;font-weight:800;color:var(--text-muted);text-transform:uppercase;">Strong ${escapeHtml(s.strongId)} (Original EN)</div>
          <div class="mac-bdb-entry-text">
            ${s.meaning ? `<div><strong>Definição:</strong> ${escapeHtml(s.meaning)}</div>` : ''}
            ${s.usage ? `<div style="margin-top:4px;"><strong>Uso:</strong> ${escapeHtml(s.usage)}</div>` : ''}
            ${s.sourceNote ? `<div style="margin-top:4px;color:var(--text-muted);"><strong>Origem:</strong> ${escapeHtml(s.sourceNote)}</div>` : ''}
          </div>
        ` : ''}

        ${rootStrongsHtml}

        <div class="mac-btn-row">
          ${((s && s.strongId) || (b && b.primaryStrong)) && typeof onLookupDictionary === 'function' ? `
            <button type="button" class="mac-btn mac-btn--primary" data-bdb-dict="${escapeHtml((s && s.strongId) || b.primaryStrong)}" data-bdb-dict-hint="strong">
              Dicionário (${escapeHtml((s && s.strongId) || b.primaryStrong)})
            </button>
          ` : ''}
          ${lemmaTitle !== '—' && typeof onLookupDictionary === 'function' ? `
            <button type="button" class="mac-btn" data-bdb-dict="${escapeHtml(lemmaTitle)}" data-bdb-dict-hint="">
              Buscar lema (${escapeHtml(lemmaTitle)})
            </button>
          ` : ''}
        </div>
      </section>

      ${familyHtml}
      ${citedVersesHtml}
    `;
  }

  function buildVerseSubTabHtml(bnd) {
    const list = Array.isArray(bnd.verseEntries) ? bnd.verseEntries : [];

    if (!list.length) {
      return `
        <div class="mac-card">
          <div class="mac-card-title">Nenhum verbete BDB cita diretamente ${escapeHtml(bnd.refPt)}</div>
          <div style="color:var(--text-muted);">
            O <strong>Brown-Driver-Briggs</strong> referencia explicitamente 3.055 versículos-chave no texto dos verbetes, mas contém todos os <strong>8.674 códigos Strong</strong> e <strong>11.845 verbetes / 2.599 famílias de raízes</strong> do Antigo Testamento prontos para consulta instantânea.
          </div>
          <div class="mac-btn-row">
            <button type="button" class="mac-btn mac-btn--primary" data-bdb-subtab="search">
              Abrir Pesquisa BDB &amp; Strong
            </button>
          </div>
        </div>
        ${buildDetailInspectorHtml()}
      `;
    }

    return `
      <section class="mac-card">
        <div class="mac-card-title">Verbetes BDB que citam ${escapeHtml(bnd.refPt)} (${list.length})</div>
        <div style="font-size:11.5px;color:var(--text-muted);">
          Toque em um verbete abaixo para inspecionar a raiz, derivados e tradução em PT-BR:
        </div>
        <div class="mac-bdb-chip-list" style="direction:rtl;">
          ${list.map((ent) => {
            const isSel = ent.bdbId === state.selectedBdbId;
            return `
              <button type="button"
                class="mac-bdb-word-chip${isSel ? ' is-selected' : ''}${ent.isRoot ? ' is-root' : ''}"
                data-bdb-open-id="${escapeHtml(ent.bdbId)}"
                data-bdb-open-strong="${escapeHtml(ent.primaryStrong || '')}">
                <span class="mac-bdb-heb">${escapeHtml(ent.lemmaHeb)}</span>
                <span class="mac-bdb-sub" style="direction:ltr;">${escapeHtml(ent.primaryStrong || ent.bdbId)}</span>
                ${ent.shortDef ? `<span class="mac-bdb-sub" style="direction:ltr;">${escapeHtml(ent.shortDef)}</span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </section>
      ${buildDetailInspectorHtml()}
    `;
  }

  function buildSearchSubTabHtml() {
    const res = state.searchResults;
    const resultsHtml = state.searchLoading
      ? '<div class="mac-card" style="text-align:center;">Pesquisando em hebrew_lexicon.db...</div>'
      : (Array.isArray(res)
          ? (res.length
              ? `
                <section class="mac-card">
                  <div class="mac-card-title">Resultados (${res.length})</div>
                  <div class="mac-occ-list" style="max-height:220px;">
                    ${res.map((it) => {
                      const isAct = (it.bdbId && it.bdbId === state.selectedBdbId)
                        || (!it.bdbId && it.strongId && it.strongId === state.selectedStrongId);
                      return `
                        <button type="button"
                          class="mac-bdb-search-item${isAct ? ' is-active' : ''}"
                          data-bdb-open-id="${escapeHtml(it.bdbId || '')}"
                          data-bdb-open-strong="${escapeHtml(it.strongId || '')}">
                          <span style="min-width:0;">
                            <strong style="font-size:16px;">${escapeHtml(it.lemmaHeb)}</strong>
                            ${it.strongId ? ` <span class="mac-bdb-badge" style="--bdb-col:#7c3aed;">${escapeHtml(it.strongId)}</span>` : ''}
                            ${it.isRoot ? ' <span class="mac-bdb-badge" style="--bdb-col:#059669;">Raiz</span>' : ''}
                            ${it.shortDef ? `<div style="font-size:11.8px;color:var(--text-muted);margin-top:2px;">${escapeHtml(it.shortDef)}</div>` : ''}
                          </span>
                          <span style="font-size:11px;color:var(--text-muted);white-space:nowrap;">${escapeHtml(it.bdbId || it.langPt)}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                </section>
              `
              : '<div class="mac-card" style="color:var(--text-muted);">Nenhum verbete encontrado para esta busca.</div>')
          : `
            <div class="mac-card" style="color:var(--text-muted);font-size:12.4px;">
              Pesquise por <strong>Strong</strong> (ex.: <code>H430</code>, <code>H1254</code>), <strong>Hebraico</strong> (ex.: <code>ברא</code>, <code>אלהים</code>), <strong>Transliteração</strong> (ex.: <code>bara</code>, <code>chesed</code>), <strong>ID BDB</strong> (ex.: <code>a.dl.ad</code>) ou <strong>termo em inglês</strong> (ex.: <code>create</code>, <code>covenant</code>).
            </div>
          `);

    return `
      <section class="mac-card">
        <div class="mac-bdb-search-row">
          <input type="text"
            class="mac-bdb-input"
            id="bdb-search-input"
            value="${escapeHtml(state.searchQuery)}"
            placeholder="Ex.: H430, H1254, ברא, elohim, create..." />
          <button type="button" class="mac-btn mac-btn--primary" id="bdb-search-btn">Pesquisar</button>
        </div>
        <div class="mac-btn-row">
          <span style="font-size:11.2px;color:var(--text-muted);font-weight:700;">Exemplos:</span>
          <button type="button" class="mac-btn mac-btn--sm" data-bdb-quick="H430">H430 (אֱלֹהִים)</button>
          <button type="button" class="mac-btn mac-btn--sm" data-bdb-quick="H1254">H1254 (בָּרָא)</button>
          <button type="button" class="mac-btn mac-btn--sm" data-bdb-quick="H2617">H2617 (חֶסֶד)</button>
          <button type="button" class="mac-btn mac-btn--sm" data-bdb-quick="H7965">H7965 (שָׁלוֹם)</button>
        </div>
      </section>
      ${resultsHtml}
      ${buildDetailInspectorHtml()}
    `;
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando Open Scriptures (BDB Raízes AT) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar BDB Raízes</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>hebrew_lexicon.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#7c3aed';
    const bannerHtml = `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head">
          <span class="mac-ext-banner-title">${escapeHtml(bnd.displayName)} • ${escapeHtml(bnd.refPt)}</span>
        </div>
        <div class="mac-ext-banner-meta">
          <strong>Autoria isolada:</strong> ${escapeHtml(bnd.author)} • <strong>Licença:</strong> ${escapeHtml(bnd.license)}
        </div>
      </div>
    `;

    const verseCnt = Array.isArray(bnd.verseEntries) ? bnd.verseEntries.length : 0;

    return `
      ${bannerHtml}
      <div class="mac-bdb-subtabs">
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'verse' ? ' mac-btn--primary' : ''}" data-bdb-subtab="verse">
          Versículo &amp; Raízes (${verseCnt})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'search' ? ' mac-btn--primary' : ''}" data-bdb-subtab="search">
          Pesquisar BDB &amp; Strong
        </button>
      </div>
      ${state.subTab === 'search' ? buildSearchSubTabHtml() : buildVerseSubTabHtml(bnd)}
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-bdb-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-bdb-subtab') || 'verse';
        if (next === state.subTab) return;
        state.subTab = next;
        onRender();
      });
    });

    const inputEl = rootEl.querySelector('#bdb-search-input');
    const submitSearch = () => {
      if (inputEl) runSearch(inputEl.value);
    };
    rootEl.querySelector('#bdb-search-btn')?.addEventListener('click', submitSearch);
    inputEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitSearch();
      }
    });

    rootEl.querySelectorAll('[data-bdb-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-bdb-quick') || '';
        if (q) runSearch(q);
      });
    });

    rootEl.querySelectorAll('[data-bdb-open-id], [data-bdb-open-strong]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bid = btn.getAttribute('data-bdb-open-id') || '';
        const sid = btn.getAttribute('data-bdb-open-strong') || '';
        if (!bid && !sid) return;
        selectEntry({ bdbId: bid, strongId: sid });
      });
    });

    rootEl.querySelector('#bdb-btn-translate')?.addEventListener('click', () => {
      const alreadyPt = Boolean(state.detail && state.detail.translatedPt);
      runTranslateCurrentEntry({ forceRetranslate: alreadyPt });
    });

    rootEl.querySelectorAll('[data-bdb-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-bdb-dict') || '';
        const hint = btn.getAttribute('data-bdb-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: hint, originVerse: Number(verse) || 1 });
      });
    });

    rootEl.querySelectorAll('[data-bdb-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-bdb-jump') || '').split(':').map(Number);
        if (!jb || !jc || typeof onNavigateVerse !== 'function') return;
        onClosePanel();
        onNavigateVerse({ book: jb, chapter: jc, verse: jv || 1 });
      });
    });
  }

  return {
    state,
    load,
    reload,
    renderBodyHtml,
    bindEvents,
    buildAiGrounding,
    getHeaderSubtitle,
    getActiveRefLabel,
    hasDataForAi
  };
}

// FIM hebrew-lexicon-panel-view.js
