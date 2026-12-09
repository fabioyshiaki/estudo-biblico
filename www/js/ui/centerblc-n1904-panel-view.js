/**
 * Visualizador Dedicado para a base `centerblc_n1904.db`
 * Fonte única e isolada: CenterBLC (Andrews University) & ETCBC — Nestle 1904 GNT Text-Fabric 1.0.0 + BOLcomplement (MIT).
 *
 * Sub-abas disponíveis:
 * 1. `interlinear` -> Texto grego N1904, fita interlinear com glosas nativas PT-BR (BOL),
 *                     morfologia completa, Strong, Louw-Nida, frequência, sinais críticos e referentes.
 * 2. `syntax`      -> Orações e sintagmas anotados (`n1904_clauses`) com regras sintáticas e funções.
 * 3. `synopsis`    -> Sinopse dos Evangelhos de Kurt Aland (358 perícopes) com paralelos clicáveis e busca.
 */

import { formatReference } from '../core/canon.js';
import {
  clearCenterBlcN1904Cache,
  getCenterBlcN1904VerseBundle,
  searchCenterBlcN1904Occurrences,
  searchCenterBlcN1904SynopEvents,
  buildCenterBlcN1904AiGroundingText
} from '../formats/centerblc-n1904-service.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatIntPt(num) {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  try {
    return n.toLocaleString('pt-BR');
  } catch (err) {
    return String(n);
  }
}

export function ensureCenterBlcN1904PanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-centerblc-n1904-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-centerblc-n1904-styles';
  st.textContent = `
    .mac-n1904-subtabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mac-n1904-fulltext {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      font-size: 18px;
      line-height: 1.68;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-n1904-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--n1904-col, #2563eb);
      color: #ffffff;
      font-size: 10.4px;
      font-weight: 800;
      line-height: 1.5;
      white-space: nowrap;
    }
    .mac-n1904-tok-crit {
      border-color: #c2410c !important;
      box-shadow: inset 0 -2px 0 #c2410c;
    }
    .mac-n1904-clause {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid #2563eb;
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mac-n1904-phr-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .mac-n1904-phr-chip {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-top: 3px solid var(--phr-col, #2563eb);
      background: var(--bg-surface, #ffffff);
      min-width: 110px;
    }
    .mac-n1904-phr-fn {
      font-size: 10.4px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--phr-col, #2563eb);
    }
    .mac-n1904-phr-txt {
      font-size: 15px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-n1904-synop-card {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid #059669;
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-n1904-input {
      flex: 1 1 180px;
      min-height: 34px;
      padding: 5px 10px;
      border-radius: 8px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
    }
    .mac-n1904-input:focus {
      outline: none;
      border-color: #2563eb;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia Nestle 1904 (TF) no painel Texto Original.
 */
export function createCenterBlcN1904PanelController({
  book = 40,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureCenterBlcN1904PanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 40,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    subTab: 'interlinear', // 'interlinear' | 'syntax' | 'synopsis'
    selectedTokenIdx: 0,
    loading: false,
    error: '',
    bundle: null,
    occState: { label: '', loading: false, items: null },
    synopQuery: '',
    synopLoading: false,
    synopResults: null
  };

  let loadSeq = 0;

  async function loadSynopSearch() {
    state.synopLoading = true;
    onRender();
    try {
      const list = await searchCenterBlcN1904SynopEvents({
        query: state.synopQuery,
        limit: 70
      });
      state.synopResults = list;
    } catch (err) {
      state.synopResults = [];
    } finally {
      state.synopLoading = false;
      onRender();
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

    const validSubTabs = new Set(['interlinear', 'syntax', 'synopsis']);
    if (validSubTabs.has(initialSubTab)) {
      state.subTab = initialSubTab;
    } else if (!preserveSelection) {
      state.subTab = 'interlinear';
    }

    onScopeChange({
      viewBook: state.viewBook,
      viewChapter: state.viewChapter,
      viewVerse: state.viewVerse
    });

    const prevIdx = state.selectedTokenIdx;
    state.loading = true;
    state.error = '';
    if (!preserveSelection) {
      state.occState = { label: '', loading: false, items: null };
    }
    onRender();

    try {
      const res = await getCenterBlcN1904VerseBundle(
        state.viewBook,
        state.viewChapter,
        state.viewVerse
      );
      if (seq !== loadSeq) return;
      state.bundle = res;
      const tokLen = (res && Array.isArray(res.tokens)) ? res.tokens.length : 0;
      state.selectedTokenIdx = preserveSelection && prevIdx < tokLen ? prevIdx : 0;

      if (state.subTab === 'synopsis' && !Array.isArray(state.synopResults)) {
        state.loading = false;
        await loadSynopSearch();
        return;
      }
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar centerblc_n1904.db.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearCenterBlcN1904Cache();
    await load({
      dbInfo: state.dbInfo,
      targetBook: state.viewBook,
      targetChapter: state.viewChapter,
      targetVerse: state.viewVerse,
      preserveSelection
    });
  }

  async function loadOccurrences(filter, label) {
    state.occState = { label, loading: true, items: [] };
    onRender();
    try {
      const items = await searchCenterBlcN1904Occurrences({ ...filter, limit: 90 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildCenterBlcN1904AiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    if (!bnd || !bnd.available) return 'CenterBLC • Nestle 1904 (TF)';
    const parts = [];
    if (bnd.tokens && bnd.tokens.length) parts.push(`${bnd.tokens.length} palavra(s)`);
    if (bnd.clauses && bnd.clauses.length) parts.push(`${bnd.clauses.length} oração(ões)`);
    if (bnd.synopNo) parts.push(`Sinopse #${bnd.synopNo}`);
    return `CenterBLC • Nestle 1904 TF${parts.length ? ` • ${parts.join(' • ')}` : ''}`;
  }

  function getActiveRefLabel() {
    return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function hasDataForAi() {
    return Boolean(state.bundle && state.bundle.available && state.bundle.hasVerse);
  }

  function buildOccurrencesBoxHtml() {
    if (!state.occState.loading && !Array.isArray(state.occState.items)) return '';
    return `
      <section class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Ocorrências no Nestle 1904 TF: ${escapeHtml(state.occState.label)}</span>
          <button type="button" class="mac-btn mac-btn--sm" id="n1904-close-occ">&times;</button>
        </div>
        ${state.occState.loading
          ? '<div style="color:var(--text-muted);">Consultando centerblc_n1904.db...</div>'
          : (state.occState.items && state.occState.items.length
              ? `<div class="mac-occ-list">${state.occState.items.map((it) => `
                  <button type="button" class="mac-occ-item" data-n1904-jump="${it.book}:${it.chapter}:${it.verse}">
                    <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.surface)}${it.gloss ? ` ("${escapeHtml(it.gloss)}")` : ''}</span>
                    <span style="color:var(--text-muted);font-size:11.2px;">${escapeHtml(it.morphPt)}</span>
                  </button>
                `).join('')}</div>`
              : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada no NT.</div>')}
      </section>
    `;
  }

  function buildInterlinearSubTabHtml(bnd) {
    const tokens = bnd.tokens || [];
    if (!tokens.length) {
      return `<div class="mac-card">Nenhum token encontrado para ${escapeHtml(bnd.refPt)} no Nestle 1904 TF.</div>`;
    }

    const tok = tokens[state.selectedTokenIdx] || tokens[0];
    const col = (state.dbInfo && state.dbInfo.accentColor) || '#2563eb';

    let glossLbl = 'Glosa PT-BR (BOL)';
    let glossVal = tok.glossPtFull || tok.glossDisplay || '—';
    if (tok.glossDisplayMode === 'orig') {
      glossLbl = 'Glosa Original (BGVB EN)';
      glossVal = tok.glossEn || '—';
    } else if (tok.glossDisplayMode === 'both') {
      glossLbl = 'Glosa (PT-BR + Original EN)';
      glossVal = tok.glossCombined || '—';
    }

    const kvItems = [
      { k: 'Lema grego', v: tok.lemmaDict || tok.lemma || '—' },
      { k: 'Transliteração', v: tok.translit || '—' },
      { k: 'Código Strong', v: tok.strong || '—' },
      { k: 'Domínio Louw-Nida', v: tok.ln || '—' },
      { k: 'Morfologia (PT-BR)', v: tok.morphPt || '—' },
      { k: 'Código morfológico', v: tok.morph || '—' },
      { k: glossLbl, v: glossVal }
    ];

    if (tok.transEn) {
      kvItems.push({ k: 'Tradução interlinear (Berean)', v: tok.transEn });
    }
    if (tok.funcPt || tok.rolePt) {
      kvItems.push({
        k: 'Função / Papel sintático',
        v: [tok.funcPt, tok.rolePt].filter(Boolean).join(' • ')
      });
    }
    if (tok.lemmaOcc > 0 || tok.freqRank > 0) {
      const freqParts = [];
      if (tok.lemmaOcc > 0) freqParts.push(`${formatIntPt(tok.lemmaOcc)}× no NT`);
      if (tok.freqRank > 0) freqParts.push(`Rank #${formatIntPt(tok.freqRank)}`);
      kvItems.push({ k: 'Frequência lexical (BOL)', v: freqParts.join(' • ') });
    }
    if (tok.declension) {
      kvItems.push({ k: 'Declinação nominal', v: tok.declension });
    }
    if (tok.verbType) {
      kvItems.push({ k: 'Tipo verbal (BOL)', v: tok.verbType });
    }
    if (tok.referentStr) {
      kvItems.push({ k: 'Referente (correferência)', v: tok.referentStr });
    }
    if (tok.subjrefStr) {
      kvItems.push({ k: 'Sujeito implícito', v: tok.subjrefStr });
    }
    if (tok.frameStr) {
      kvItems.push({ k: 'Quadro argumental (Frame)', v: tok.frameStr });
    }
    if (tok.criticalSign || tok.variantFlag) {
      kvItems.push({
        k: 'Marcação crítica N1904',
        v: [tok.criticalSign ? `Sinal: ${tok.criticalSign}` : '', tok.variantFlag ? `Variante: ${tok.variantFlag}` : ''].filter(Boolean).join(' • ')
      });
    }

    return `
      ${bnd.textGreek ? `<div class="mac-n1904-fulltext">${escapeHtml(bnd.textGreek)}</div>` : ''}

      <div class="mac-orig-box">
        ${tokens.map((t, idx) => {
          const isSel = idx === state.selectedTokenIdx;
          const hasCrit = Boolean(t.criticalSign || t.variantFlag);
          const tip = t.glossCombined ? `${t.surface} — ${t.glossCombined}` : t.surface;
          return `
            <button type="button"
              class="mac-tok-chip${isSel ? ' is-selected' : ''}${hasCrit ? ' mac-n1904-tok-crit' : ''}"
              data-n1904-tok-idx="${idx}"
              title="${escapeHtml(tip)}">
              <span class="mac-tok-surf">${escapeHtml(t.beforeTxt + t.surface)}</span>
              ${t.glossDisplay ? `<span class="mac-tok-gloss">${escapeHtml(t.glossDisplay)}</span>` : ''}
              ${t.glossSecondary ? `<span class="mac-tok-gloss mac-tok-gloss--orig">${escapeHtml(t.glossSecondary)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div style="font-size:11.4px;color:var(--text-muted);">
        Toque em qualquer palavra grega acima para ver glosa nativa PT-BR (BOL), morfologia, frequência, referente e ocorrências no NT.${bnd.hasCriticalSign || bnd.hasVariant ? ' Palavras com sublinhado laranja possuem sinal crítico ou variante no Nestle 1904.' : ''}
      </div>

      <section class="mac-card mac-card--accent" style="border-color:${escapeHtml(col)};">
        <div class="mac-card-head">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="mac-card-title" style="font-size:19px;">${escapeHtml(tok.surface)}</span>
            ${tok.spPt ? `<span class="mac-n1904-badge" style="--n1904-col:${escapeHtml(col)};">${escapeHtml(tok.spPt)}</span>` : ''}
            ${tok.funcPt ? `<span class="mac-n1904-badge" style="--n1904-col:${escapeHtml(tok.funcColor)};">${escapeHtml(tok.funcPt)}</span>` : ''}
            ${tok.discontinuous ? '<span class="mac-n1904-badge" style="--n1904-col:#d97706;">Descontínuo</span>' : ''}
          </div>
          <span style="font-size:11.4px;color:var(--text-muted);font-weight:700;">Palavra ${state.selectedTokenIdx + 1}/${tokens.length}</span>
        </div>

        <div class="mac-kv-grid">
          ${kvItems.map((kv) => `
            <div class="mac-kv">
              <span class="mac-kv-k">${escapeHtml(kv.k)}</span>
              <span class="mac-kv-v">${escapeHtml(kv.v)}</span>
            </div>
          `).join('')}
        </div>

        <div class="mac-btn-row">
          ${tok.strong && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary mac-btn--sm" data-n1904-dict="${escapeHtml(tok.strong)}" data-n1904-dict-hint="strong">Dicionário (${escapeHtml(tok.strong)})</button>` : ''}
          ${tok.firstLn && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--sm" data-n1904-dict="${escapeHtml(tok.firstLn)}" data-n1904-dict-hint="louw">Louw-Nida (${escapeHtml(tok.firstLn)})</button>` : ''}
          ${tok.lemma ? `<button type="button" class="mac-btn mac-btn--sm" id="n1904-occ-lemma">Ocorrências (${escapeHtml(tok.lemma)})</button>` : ''}
          ${tok.strong ? `<button type="button" class="mac-btn mac-btn--sm" id="n1904-occ-strong">Ocorrências ${escapeHtml(tok.strong)}</button>` : ''}
          ${tok.firstLn ? `<button type="button" class="mac-btn mac-btn--sm" id="n1904-occ-ln">Ocorrências LN ${escapeHtml(tok.firstLn)}</button>` : ''}
        </div>
      </section>
    `;
  }

  function buildSyntaxSubTabHtml(bnd) {
    const clauses = bnd.clauses || [];
    if (!clauses.length) {
      return `<div class="mac-card">Nenhuma oração estruturada registrada para ${escapeHtml(bnd.refPt)}.</div>`;
    }

    return `
      <div style="font-size:11.4px;color:var(--text-muted);">
        Análise de constituintes (Orações &rarr; Sintagmas) do <strong>Nestle 1904 Text-Fabric</strong>, com regras sintáticas (ex.: <code>S-V-O</code>, <code>P-VC-S</code>) e funções gramaticais.
      </div>
      <div style="display:flex;flex-direction:column;gap:9px;">
        ${clauses.map((cl) => `
          <article class="mac-n1904-clause">
            <div class="mac-card-head">
              <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                <span class="mac-n1904-badge" style="--n1904-col:#2563eb;">Oração #${cl.clauseIdx}</span>
                ${cl.rule ? `<span class="mac-n1904-badge" style="--n1904-col:#7c3aed;">${escapeHtml(cl.rule)}</span>` : ''}
                ${cl.cltypePt ? `<span class="mac-n1904-badge" style="--n1904-col:#475569;">${escapeHtml(cl.cltypePt)}</span>` : ''}
                ${cl.junctionPt ? `<span class="mac-n1904-badge" style="--n1904-col:#0284c7;">${escapeHtml(cl.junctionPt)}</span>` : ''}
                ${cl.articular ? '<span class="mac-n1904-badge" style="--n1904-col:#059669;">Articular</span>' : ''}
              </div>
              <span style="font-size:10.8px;color:var(--text-muted);font-weight:700;">Nó ${cl.clauseNode}</span>
            </div>
            <div style="font-size:16.5px;font-weight:700;line-height:1.55;user-select:text;">${escapeHtml(cl.textGreek)}</div>
            ${cl.phrases.length ? `
              <div class="mac-n1904-phr-row">
                ${cl.phrases.map((ph) => `
                  <div class="mac-n1904-phr-chip" style="--phr-col:${escapeHtml(ph.color)};">
                    <span class="mac-n1904-phr-fn">${escapeHtml(ph.fnPt)}${ph.typ ? ` • ${escapeHtml(ph.typ)}` : ''}</span>
                    <span class="mac-n1904-phr-txt">${escapeHtml(ph.text)}</span>
                    ${ph.rule ? `<span style="font-size:10.5px;color:var(--text-muted);">${escapeHtml(ph.rule)}</span>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </article>
        `).join('')}
      </div>
    `;
  }

  function buildSynopsisSubTabHtml(bnd) {
    const curEv = bnd.synopEvent;
    const currentCardHtml = curEv
      ? `
        <article class="mac-n1904-synop-card">
          <div class="mac-card-head">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="mac-n1904-badge" style="--n1904-col:#059669;">Perícope #${escapeHtml(curEv.synopNo)}</span>
              ${curEv.chapterTitle ? `<span style="font-size:11.8px;font-weight:700;color:var(--text-muted);">${escapeHtml(curEv.chapterTitle)}</span>` : ''}
            </div>
          </div>
          <div style="font-size:15px;font-weight:800;color:var(--text-main);">${escapeHtml(curEv.eventTitle)}</div>
          <div style="font-size:11.6px;color:var(--text-muted);">Passagens paralelas nos Evangelhos (toque para navegar):</div>
          <div class="mac-btn-row">
            ${curEv.passages.map((p) => {
              const isHere = p.book === state.viewBook && p.chapter === state.viewChapter;
              return `
                <button type="button"
                  class="mac-btn mac-btn--sm${isHere ? ' mac-btn--primary' : ''}"
                  data-n1904-jump="${p.book}:${p.chapter}:${p.verse}">
                  ${escapeHtml(p.label)}
                </button>
              `;
            }).join('')}
          </div>
        </article>
      `
      : `
        <div class="mac-card">
          <div class="mac-card-title">Sem perícope sinóptica direta em ${escapeHtml(bnd.refPt)}</div>
          <div style="color:var(--text-muted);">
            A <strong>Sinopse de Kurt Aland</strong> (358 perícopes) cobre os quatro Evangelhos (Mateus, Marcos, Lucas e João). Use o campo abaixo para explorar ou saltar para qualquer perícope sinóptica.
          </div>
        </div>
      `;

    const results = Array.isArray(state.synopResults) ? state.synopResults : [];

    return `
      ${currentCardHtml}

      <section class="mac-card">
        <div class="mac-card-title">Explorar Sinopse dos Evangelhos de Kurt Aland (358 perícopes)</div>
        <div class="mac-btn-row">
          <input type="text"
            class="mac-n1904-input"
            id="n1904-synop-input"
            value="${escapeHtml(state.synopQuery)}"
            placeholder="Buscar evento ou livro (ex.: Baptism, Temptation, Mateus 5, Lucas 2)..." />
          <button type="button" class="mac-btn mac-btn--primary mac-btn--sm" id="n1904-synop-search">Buscar</button>
        </div>
        ${state.synopLoading
          ? '<div style="color:var(--text-muted);">Consultando perícopes da Sinopse de Kurt Aland...</div>'
          : (results.length
              ? `
                <div style="display:flex;flex-direction:column;gap:7px;max-height:300px;overflow-y:auto;">
                  ${results.map((ev) => `
                    <div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                        <strong style="font-size:12.6px;">#${escapeHtml(ev.synopNo)} • ${escapeHtml(ev.eventTitle)}</strong>
                        ${ev.chapterTitle ? `<span style="font-size:11px;color:var(--text-muted);">${escapeHtml(ev.chapterTitle)}</span>` : ''}
                      </div>
                      <div class="mac-btn-row">
                        ${ev.passages.map((p) => `
                          <button type="button" class="mac-btn mac-btn--sm" data-n1904-jump="${p.book}:${p.chapter}:${p.verse}">
                            ${escapeHtml(p.label)}
                          </button>
                        `).join('')}
                      </div>
                    </div>
                  `).join('')}
                </div>
              `
              : '<div style="color:var(--text-muted);">Nenhuma perícope encontrada para este filtro.</div>')}
      </section>
    `;
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando Nestle 1904 (Text-Fabric) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar Nestle 1904 (TF)</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>centerblc_n1904.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#2563eb';
    const bannerHtml = `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head">
          <span class="mac-ext-banner-title">${escapeHtml(bnd.displayName)} • ${escapeHtml(bnd.refPt)}</span>
        </div>
        <div class="mac-ext-banner-meta">
          <strong>Autoria isolada:</strong> ${escapeHtml(bnd.author)} • <strong>Licença:</strong> ${escapeHtml(bnd.license)} • <strong>Glosas PT-BR nativas (BOL)</strong>
        </div>
      </div>
    `;

    if (!bnd.bookCovered) {
      return `
        ${bannerHtml}
        <div class="mac-card">
          <div class="mac-card-title">Livro fora do escopo do Novo Testamento</div>
          <div style="color:var(--text-muted);">
            A base <strong>CenterBLC / Nestle 1904 (TF)</strong> cobre os 27 livros do Novo Testamento grego (Mateus a Apocalipse).
          </div>
        </div>
      `;
    }

    let innerHtml = '';
    if (state.subTab === 'syntax') innerHtml = buildSyntaxSubTabHtml(bnd);
    else if (state.subTab === 'synopsis') innerHtml = buildSynopsisSubTabHtml(bnd);
    else innerHtml = buildInterlinearSubTabHtml(bnd);

    return `
      ${bannerHtml}
      <div class="mac-n1904-subtabs">
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'interlinear' ? ' mac-btn--primary' : ''}" data-n1904-subtab="interlinear">
          Interlinear (${bnd.tokens.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'syntax' ? ' mac-btn--primary' : ''}" data-n1904-subtab="syntax">
          Orações &amp; Sintagmas (${bnd.clauses.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'synopsis' ? ' mac-btn--primary' : ''}" data-n1904-subtab="synopsis">
          Sinopse Aland${bnd.synopNo ? ` (#${escapeHtml(bnd.synopNo)})` : ''}
        </button>
      </div>
      ${innerHtml}
      ${buildOccurrencesBoxHtml()}
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-n1904-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-n1904-subtab') || 'interlinear';
        if (next === state.subTab) return;
        state.subTab = next;
        if (next === 'synopsis' && !Array.isArray(state.synopResults)) {
          loadSynopSearch();
          return;
        }
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-n1904-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-n1904-tok-idx')) || 0;
        state.occState = { label: '', loading: false, items: null };
        onRender();
      });
    });

    const curTok = (state.bundle && Array.isArray(state.bundle.tokens))
      ? state.bundle.tokens[state.selectedTokenIdx]
      : null;

    rootEl.querySelector('#n1904-occ-lemma')?.addEventListener('click', () => {
      if (curTok && curTok.lemma) {
        loadOccurrences({ lemma: curTok.lemma }, `Lema ${curTok.lemma}`);
      }
    });

    rootEl.querySelector('#n1904-occ-strong')?.addEventListener('click', () => {
      if (curTok && curTok.strong) {
        loadOccurrences({ strong: curTok.strong }, `Strong ${curTok.strong}`);
      }
    });

    rootEl.querySelector('#n1904-occ-ln')?.addEventListener('click', () => {
      if (curTok && curTok.firstLn) {
        loadOccurrences({ ln: curTok.firstLn }, `Louw-Nida ${curTok.firstLn}`);
      }
    });

    rootEl.querySelector('#n1904-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    const synInput = rootEl.querySelector('#n1904-synop-input');
    const submitSynop = () => {
      if (synInput) state.synopQuery = synInput.value.trim();
      loadSynopSearch();
    };
    rootEl.querySelector('#n1904-synop-search')?.addEventListener('click', submitSynop);
    synInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitSynop();
      }
    });

    rootEl.querySelectorAll('[data-n1904-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-n1904-dict') || '';
        const hint = btn.getAttribute('data-n1904-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: hint, originVerse: Number(verse) || 1 });
      });
    });

    rootEl.querySelectorAll('[data-n1904-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-n1904-jump') || '').split(':').map(Number);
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

// FIM centerblc-n1904-panel-view.js
