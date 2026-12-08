/**
 * Visualizador Dedicado para a base `stepbible_data.db` (v3 — Tradução sob demanda TBESH/TBESG & TIPNR + Crítica Textual polida).
 * Fonte única e isolada: STEPBible/STEPBible-Data (Tyndale House, Cambridge — CC BY 4.0).
 *
 * Camadas exibidas em 3 sub-abas próprias:
 * 1. Interlinear & Strong+ (TAHOT / TAGNT + léxico TBESH/TBESG traduzível sob demanda + explorador de homônimos).
 * 2. Crítica Textual Multi-Tradição (NA28/NA27/Tyndale/SBLGNT/WH/Tregelles/TR/Bizantino e Ketiv/Qere, com notas traduzidas).
 * 3. Nomes / Homônimos (TIPNR — pessoas, lugares e grupos com tradução sob demanda preservando referências e Strongs clicáveis).
 */

import { formatReference } from '../core/canon.js';
import { eventBus, EVENTS } from '../core/events.js';
import { hasGeminiApiKey } from '../ai/gemini-config.js';
import {
  clearStepBibleCache,
  getStepBibleVerseBundle,
  getStepExtendedStrongGroup,
  searchStepBibleOccurrences,
  getStepProperNameOccurrences,
  buildStepBibleAiGroundingText
} from '../formats/stepbible-service.js';
import {
  translateStepLexiconMeaning,
  translateStepProperNamesBatch
} from '../ai/macula-ai-translator.js';

const VALID_STEP_SUBTABS = new Set(['interlinear', 'criticism', 'names']);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMultilineHtml(str) {
  return escapeHtml(str).replace(/\n/g, '<br>');
}

function formatIntPt(num) {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  try {
    return n.toLocaleString('pt-BR');
  } catch (err) {
    return String(n);
  }
}

export function ensureStepBiblePanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-stepbible-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-stepbible-styles';
  st.textContent = `
    .mac-step-subtabs {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
      align-items: center;
    }
    .mac-step-subtab {
      min-height: 30px;
      padding: 3px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .mac-step-subtab.is-active {
      background: #059669;
      border-color: #059669;
      color: #ffffff;
    }
    .mac-step-fulltext {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      font-size: 18px;
      line-height: 1.65;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-step-fulltext.is-rtl {
      direction: rtl;
      text-align: right;
      font-size: 22px;
      line-height: 1.85;
    }
    .mac-tok-chip.is-step-variant {
      border-bottom: 3px solid var(--var-col, #c2410c);
    }
    .mac-step-chip-badges {
      direction: ltr;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      margin-bottom: 2px;
    }
    .mac-step-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      border-radius: 999px;
      font-size: 9.4px;
      font-weight: 800;
      line-height: 1.48;
      color: #ffffff;
      white-space: nowrap;
    }
    .mac-step-badge--hom {
      background: #059669;
    }
    .mac-step-badge--var {
      background: var(--var-col, #c2410c);
    }
    .mac-step-badge--ed {
      background: #274c77;
      font-size: 10.2px;
      padding: 1px 7px;
    }
    .mac-step-badge--lang {
      background: #047857;
      font-size: 9.5px;
      padding: 1px 6px;
    }
    .mac-step-meaning-box {
      padding: 9px 11px;
      border-radius: 8px;
      border: 1px solid rgba(5, 150, 105, 0.28);
      background: rgba(5, 150, 105, 0.06);
      font-size: 12.6px;
      line-height: 1.5;
      color: var(--text-main, #1f2328);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-step-orig-block {
      margin-top: 4px;
      padding-top: 6px;
      border-top: 1px dashed var(--border, rgba(31, 35, 40, 0.2));
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
      line-height: 1.45;
    }
    .mac-step-hom-item {
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mac-step-hom-item.is-current {
      border-color: #059669;
      background: rgba(5, 150, 105, 0.08);
      box-shadow: inset 3px 0 0 #059669;
    }
    .mac-step-var-card {
      padding: 10px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--var-col, #c2410c);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .mac-step-pn-card {
      padding: 10px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--pn-col, #2563eb);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-step-pn-desc {
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--text-main, #1f2328);
    }
    .mac-step-inline-link {
      display: inline;
      padding: 0 4px;
      margin: 0 1px;
      border: none;
      border-radius: 4px;
      background: rgba(39, 76, 119, 0.13);
      color: var(--accent, #274c77);
      font-family: inherit;
      font-size: inherit;
      font-weight: 700;
      cursor: pointer;
      text-decoration: underline dotted currentColor;
      text-underline-offset: 2px;
    }
    .mac-step-inline-link--strong {
      background: rgba(5, 150, 105, 0.13);
      color: #047857;
    }
    .mac-step-legend {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      font-size: 11.6px;
      line-height: 1.45;
      color: var(--text-muted, #5a616a);
    }
    .mac-step-tr-alert {
      padding: 7px 10px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 700;
    }
    .mac-step-tr-alert--info {
      background: rgba(5, 150, 105, 0.1);
      color: #047857;
      border: 1px solid rgba(5, 150, 105, 0.3);
    }
    .mac-step-tr-alert--err {
      background: rgba(185, 28, 28, 0.08);
      color: #b91c1c;
      border: 1px solid rgba(185, 28, 28, 0.28);
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia STEPBible (Tyndale House) dentro do painel Texto Original.
 */
export function createStepBiblePanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureStepBiblePanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    activeSubTab: 'interlinear', // 'interlinear' | 'criticism' | 'names'
    loading: false,
    error: '',
    bundle: null,
    selectedTokenIdx: 0,
    showAllTokensInCriticism: false,
    homonymState: { key: '', loading: false, data: null },
    occState: { label: '', loading: false, items: null },
    pnOccState: { entityId: 0, label: '', loading: false, items: null },
    // Estado de tradução sob demanda (verbetes TBESH/TBESG e fichas TIPNR)
    trLexBusyCode: '',
    trTipnrBusy: false,
    trStatus: '',
    trError: ''
  };

  let loadSeq = 0;

  async function load({
    dbInfo = null,
    targetBook = null,
    targetChapter = null,
    targetVerse = null,
    initialSubTab = '',
    preserveSelection = false
  } = {}) {
    const seq = ++loadSeq;
    const prevIdx = state.selectedTokenIdx;

    if (dbInfo) state.dbInfo = dbInfo;
    if (targetBook !== null) state.viewBook = Number(targetBook) || state.viewBook;
    if (targetChapter !== null) state.viewChapter = Number(targetChapter) || state.viewChapter;
    if (targetVerse !== null) state.viewVerse = Number(targetVerse) || state.viewVerse;
    if (initialSubTab && VALID_STEP_SUBTABS.has(initialSubTab)) {
      state.activeSubTab = initialSubTab;
    }

    onScopeChange({
      viewBook: state.viewBook,
      viewChapter: state.viewChapter,
      viewVerse: state.viewVerse
    });

    state.loading = true;
    state.error = '';
    if (!preserveSelection) {
      state.homonymState = { key: '', loading: false, data: null };
      state.occState = { label: '', loading: false, items: null };
      state.pnOccState = { entityId: 0, label: '', loading: false, items: null };
      state.showAllTokensInCriticism = false;
      state.trStatus = '';
      state.trError = '';
    }
    onRender();

    try {
      const res = await getStepBibleVerseBundle(
        state.viewBook,
        state.viewChapter,
        state.viewVerse
      );
      if (seq !== loadSeq) return;
      state.bundle = res;
      const tokLen = (res && Array.isArray(res.tokens)) ? res.tokens.length : 0;
      state.selectedTokenIdx = preserveSelection && prevIdx < tokLen ? prevIdx : 0;
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar stepbible_data.db.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    const prevHomKey = state.homonymState.key;
    const hadHomData = Boolean(state.homonymState.data);
    clearStepBibleCache();
    await load({
      dbInfo: state.dbInfo,
      targetBook: state.viewBook,
      targetChapter: state.viewChapter,
      targetVerse: state.viewVerse,
      preserveSelection
    });

    if (preserveSelection && hadHomData && prevHomKey && state.bundle && Array.isArray(state.bundle.tokens)) {
      const curTok = state.bundle.tokens[state.selectedTokenIdx] || null;
      if (curTok && `${curTok.dstrong || ''}|${curTok.baseStrong || ''}` === prevHomKey) {
        loadHomonymsForToken(curTok);
      }
    }
  }

  async function loadHomonymsForToken(tok) {
    if (!tok || (!tok.dstrong && !tok.baseStrong)) return;
    const key = `${tok.dstrong || ''}|${tok.baseStrong || ''}`;
    state.homonymState = { key, loading: true, data: null };
    onRender();
    try {
      const data = await getStepExtendedStrongGroup({
        dstrong: tok.dstrong,
        baseStrong: tok.baseStrong
      });
      if (state.homonymState.key !== key) return;
      state.homonymState = { key, loading: false, data };
      onRender();
    } catch (err) {
      if (state.homonymState.key !== key) return;
      state.homonymState = { key, loading: false, data: { available: true, homonyms: [] } };
      onRender();
    }
  }

  async function handleTranslateLexiconEntry(lexObj, { forceRetranslate = false } = {}) {
    if (!lexObj || !lexObj.meaningPlain || state.trLexBusyCode || state.trTipnrBusy) return;
    if (!hasGeminiApiKey()) {
      state.trError = 'Configure sua chave gratuita em Configurações → IA para traduzir verbetes.';
      state.trStatus = '';
      onRender();
      return;
    }

    const code = lexObj.dstrong || lexObj.estrong || '';
    state.trLexBusyCode = code;
    state.trError = '';
    state.trStatus = `Traduzindo verbete léxico ${code} para PT-BR...`;
    onRender();

    try {
      const res = await translateStepLexiconMeaning({
        dstrong: lexObj.dstrong,
        estrong: lexObj.estrong,
        lemma: lexObj.lemma,
        meaningPlain: lexObj.meaningPlain,
        forceRetranslate
      });
      state.trStatus = res.fromCache
        ? `Verbete ${code} já estava salvo em PT-BR.`
        : `Verbete ${code} traduzido e salvo permanentemente (${res.modelId || 'Gemini'}).`;
      eventBus.emit(EVENTS.TOAST, `Léxico ${code} salvo em PT-BR no cache off-line.`);
      await reload({ preserveSelection: true });
    } catch (err) {
      state.trError = (err && err.message) || `Falha ao traduzir o verbete ${code}.`;
      state.trStatus = '';
    } finally {
      state.trLexBusyCode = '';
      onRender();
    }
  }

  async function handleTranslateProperNames(entities, { forceRetranslate = false } = {}) {
    if (!Array.isArray(entities) || !entities.length || state.trTipnrBusy || state.trLexBusyCode) return;
    if (!hasGeminiApiKey()) {
      state.trError = 'Configure sua chave gratuita em Configurações → IA para traduzir as fichas TIPNR.';
      state.trStatus = '';
      onRender();
      return;
    }

    state.trTipnrBusy = true;
    state.trError = '';
    state.trStatus = `Traduzindo ${entities.length} ficha(s) TIPNR preservando links clicáveis...`;
    onRender();

    try {
      const res = await translateStepProperNamesBatch({
        entities,
        forceRetranslate,
        onProgress: (p) => {
          state.trStatus = `Traduzindo fichas TIPNR (lote ${p.batchIndex}/${p.totalBatches} • ${p.translatedSoFar}/${p.totalPending})...`;
          onRender();
        }
      });

      if (res.totalPending === 0) {
        state.trStatus = 'Todas as fichas TIPNR deste versículo já estão traduzidas em PT-BR.';
      } else if (res.translatedCount > 0) {
        state.trStatus = `${res.translatedCount} ficha(s) TIPNR traduzida(s) e salva(s) permanentemente (${res.modelId || 'Gemini'}).`;
        eventBus.emit(EVENTS.TOAST, `${res.translatedCount} ficha(s) TIPNR salva(s) em PT-BR.`);
        await reload({ preserveSelection: true });
      } else {
        state.trStatus = '';
        state.trError = 'A IA não retornou traduções válidas para as fichas TIPNR. Tente novamente.';
      }
    } catch (err) {
      state.trError = (err && err.message) || 'Falha ao traduzir as fichas TIPNR.';
      state.trStatus = '';
    } finally {
      state.trTipnrBusy = false;
      onRender();
    }
  }

  async function loadOccurrences(filter, label) {
    state.occState = { label, loading: true, items: [] };
    onRender();
    try {
      const items = await searchStepBibleOccurrences({ ...filter, limit: 100 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function loadProperNameRefs(entity) {
    if (!entity || !entity.id) return;
    state.pnOccState = {
      entityId: entity.id,
      label: `${entity.displayName} (${entity.uniqueName})`,
      loading: true,
      items: []
    };
    onRender();
    try {
      const items = await getStepProperNameOccurrences(entity.id, { limit: 120 });
      if (state.pnOccState.entityId !== entity.id) return;
      state.pnOccState = {
        entityId: entity.id,
        label: `${entity.displayName} (${entity.uniqueName})`,
        loading: false,
        items
      };
      onRender();
    } catch (err) {
      if (state.pnOccState.entityId !== entity.id) return;
      state.pnOccState = {
        entityId: entity.id,
        label: `${entity.displayName} (${entity.uniqueName})`,
        loading: false,
        items: []
      };
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildStepBibleAiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    if (bnd && bnd.available) {
      const langPart = bnd.testament === 'OT' ? 'AT Hebraico/Aramaico • TAHOT' : 'NT Grego • TAGNT';
      const countPart = bnd.tokens && bnd.tokens.length ? ` • ${bnd.tokens.length} unidade(s)` : '';
      return `Tyndale House • ${langPart}${countPart}`;
    }
    return 'Tyndale House • STEPBible-Data (TAHOT/TAGNT/TBESH/TBESG/TIPNR)';
  }

  function getActiveRefLabel() {
    return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function hasDataForAi() {
    return Boolean(
      state.bundle &&
      state.bundle.available &&
      Array.isArray(state.bundle.tokens) &&
      state.bundle.tokens.length > 0
    );
  }

  function buildStatusFeedbackHtml() {
    const parts = [];
    if (state.trStatus) {
      parts.push(`<div class="mac-step-tr-alert mac-step-tr-alert--info">${escapeHtml(state.trStatus)}</div>`);
    }
    if (state.trError) {
      parts.push(`<div class="mac-step-tr-alert mac-step-tr-alert--err">${escapeHtml(state.trError)}</div>`);
    }
    return parts.join('');
  }

  function buildInterlinearSubTabHtml(bnd) {
    const tokens = bnd.tokens || [];
    if (!tokens.length) {
      return '<div class="mac-card">Nenhum token encontrado para este versículo em <code>stepbible_data.db</code>.</div>';
    }

    const tok = tokens[state.selectedTokenIdx] || tokens[0];
    const col = (state.dbInfo && state.dbInfo.accentColor) || '#059669';
    const lex = tok.lexiconEntry || null;
    const anyTrBusy = Boolean(state.trLexBusyCode || state.trTipnrBusy);

    let glossLabel = 'Glosa STEPBible (EN)';
    let glossVal = tok.glossEn || '—';
    if (tok.glossDisplayMode === 'orig') {
      glossLabel = 'Glosa (Original EN)';
      glossVal = tok.glossEn || '—';
    } else if (tok.glossDisplayMode === 'both' && tok.glossPt) {
      glossLabel = 'Glosa (PT-BR + Original)';
      glossVal = tok.glossSecondary ? `${tok.glossDisplay} / ${tok.glossSecondary}` : tok.glossDisplay;
    } else if (tok.glossPt) {
      glossLabel = 'Glosa (PT-BR)';
      glossVal = tok.glossDisplay;
    }

    const kvItems = [
      { k: 'Strong Estendido (dStrong)', v: tok.dstrong || '—' },
      { k: 'Strong Base', v: tok.baseStrong ? `${tok.baseStrong}${tok.homonymCount > 1 ? ` (${tok.homonymCount} homônimos)` : ''}` : '—' },
      { k: 'Lema', v: tok.lemma || (lex && lex.lemma) || '—' },
      { k: 'Transliteração', v: tok.translit || (lex && lex.translit) || '—' },
      { k: 'Código Gramatical', v: tok.grammar || (lex && lex.morph) || '—' },
      { k: glossLabel, v: glossVal }
    ];

    if (tok.rawDstrong && tok.rawDstrong !== tok.dstrong) {
      kvItems.push({ k: 'Cadeia Morfológica Strong', v: tok.rawDstrong });
    }
    if (tok.editionTag || tok.isRealVariant) {
      kvItems.push({
        k: 'Status Textual',
        v: tok.isRealVariant
          ? `${tok.variantBadgePt || tok.editionTag} — ${tok.variantSummaryPt}`
          : `Consenso (${tok.editionTag || (bnd.testament === 'OT' ? 'L' : 'NKO')})`
      });
    }

    const lexCode = lex ? (lex.dstrong || lex.estrong) : '';
    const isLexTranslating = Boolean(lexCode && state.trLexBusyCode === lexCode);
    const lexIsShowingPt = Boolean(lex && lex.isMeaningTranslated && lex.meaningDisplayMode !== 'orig');

    const lexMeaningBoxHtml = lex && lex.meaningPlain
      ? `
        <div class="mac-step-meaning-box">
          <div class="mac-card-head">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:#047857;">
                Léxico ${bnd.testament === 'OT' ? 'TBESH (Hebraico/Aramaico)' : 'TBESG (Grego)'} — ${escapeHtml(lexCode)}
              </span>
              ${lexIsShowingPt ? '<span class="mac-step-badge mac-step-badge--lang">PT-BR</span>' : ''}
            </div>
            <button type="button"
              class="mac-btn mac-btn--sm${lex.isMeaningTranslated ? '' : ' mac-btn--step'}"
              id="step-btn-tr-lex"
              ${anyTrBusy ? 'disabled' : ''}>
              ${isLexTranslating
                ? 'Traduzindo...'
                : (lex.isMeaningTranslated ? 'Retraduzir' : 'Traduzir verbete')}
            </button>
          </div>
          <div>${formatMultilineHtml(lex.meaningDisplay || lex.meaningPlain)}</div>
          ${lex.meaningSecondary ? `
            <div class="mac-step-orig-block">
              <strong>Original (EN):</strong><br>${formatMultilineHtml(lex.meaningSecondary)}
            </div>
          ` : ''}
        </div>
      `
      : '';

    const tokHomKey = `${tok.dstrong || ''}|${tok.baseStrong || ''}`;
    const showHomBox = state.homonymState.key === tokHomKey && (state.homonymState.loading || state.homonymState.data);

    const homBoxHtml = showHomBox
      ? `
        <section class="mac-card" style="background:var(--bg-app);">
          <div class="mac-card-head">
            <span class="mac-card-title">Desambiguação de Homônimos — ${escapeHtml(tok.baseStrong || tok.dstrong)} (${bnd.testament === 'OT' ? 'TBESH' : 'TBESG'})</span>
            <button type="button" class="mac-btn mac-btn--sm" id="step-close-hom">&times;</button>
          </div>
          ${state.homonymState.loading
            ? '<div style="color:var(--text-muted);">Consultando homônimos em step_lexicon...</div>'
            : (state.homonymState.data && Array.isArray(state.homonymState.data.homonyms) && state.homonymState.data.homonyms.length
                ? `<div style="display:flex;flex-direction:column;gap:6px;">
                    ${state.homonymState.data.homonyms.map((h, hIdx) => {
                      const hCode = h.dstrong || h.estrong;
                      const isCur = Boolean(tok.dstrong && (h.dstrong === tok.dstrong || h.estrong === tok.dstrong));
                      const hGloss = h.glossCombined || h.glossDisplay || h.glossEn;
                      const hBusy = state.trLexBusyCode === hCode;
                      return `
                        <div class="mac-step-hom-item${isCur ? ' is-current' : ''}">
                          <div class="mac-card-head">
                            <div>
                              <strong>${escapeHtml(hCode)}</strong>
                              ${h.lemma ? ` • <span style="font-size:15px;font-weight:700;">${escapeHtml(h.lemma)}</span>` : ''}
                              ${h.translit ? ` <span style="color:var(--text-muted);font-size:11.6px;">(${escapeHtml(h.translit)})</span>` : ''}
                              ${isCur ? ' <span class="mac-step-badge mac-step-badge--hom">Usado neste versículo</span>' : ''}
                            </div>
                            <div class="mac-btn-row">
                              ${h.meaningPlain ? `
                                <button type="button" class="mac-btn mac-btn--sm" data-step-tr-hom="${hIdx}" ${anyTrBusy ? 'disabled' : ''}>
                                  ${hBusy ? 'Traduzindo...' : (h.isMeaningTranslated ? 'Retraduzir' : 'Traduzir')}
                                </button>
                              ` : ''}
                              <button type="button" class="mac-btn mac-btn--sm" data-step-occ-dstrong="${escapeHtml(hCode)}">
                                Ocorrências ${escapeHtml(hCode)}
                              </button>
                            </div>
                          </div>
                          ${hGloss ? `<div style="font-weight:700;font-size:12.4px;">"${escapeHtml(hGloss)}"</div>` : ''}
                          ${h.meaningDisplay ? `<div style="font-size:12px;color:var(--text-muted);line-height:1.45;">${formatMultilineHtml(h.meaningDisplay)}</div>` : ''}
                          ${h.meaningSecondary ? `<div class="mac-step-orig-block"><strong>Original (EN):</strong><br>${formatMultilineHtml(h.meaningSecondary)}</div>` : ''}
                        </div>
                      `;
                    }).join('')}
                  </div>`
                : '<div style="color:var(--text-muted);">Nenhum verbete complementar encontrado em TBESH/TBESG para este Strong.</div>')}
        </section>
      `
      : '';

    const occHtml = state.occState.loading || Array.isArray(state.occState.items)
      ? `
        <section class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências no STEPBible: ${escapeHtml(state.occState.label)}</span>
            <button type="button" class="mac-btn mac-btn--sm" id="step-close-occ">&times;</button>
          </div>
          ${state.occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências em stepbible_data.db...</div>'
            : (state.occState.items && state.occState.items.length
                ? `<div class="mac-occ-list">${state.occState.items.map((it) => {
                    const gTxt = it.glossCombined || it.glossDisplay || it.glossEn;
                    return `
                      <button type="button" class="mac-occ-item" data-step-jump="${it.book}:${it.chapter}:${it.verse}">
                        <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.surface)}${gTxt ? ` ("${escapeHtml(gTxt)}")` : ''}</span>
                        <span style="color:var(--text-muted);font-size:11.4px;">${escapeHtml(it.dstrong || '')}${it.grammar ? ` • ${escapeHtml(it.grammar)}` : ''}</span>
                      </button>
                    `;
                  }).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada para este código.</div>')}
        </section>
      `
      : '';

    return `
      ${buildStatusFeedbackHtml()}
      ${bnd.originalText ? `<div class="mac-step-fulltext${bnd.isRtl ? ' is-rtl' : ''}">${escapeHtml(bnd.originalText)}</div>` : ''}

      <div class="mac-orig-box${bnd.isRtl ? ' is-rtl' : ''}">
        ${tokens.map((t, idx) => {
          const isSel = idx === state.selectedTokenIdx;
          const gPrimary = t.glossDisplay || t.glossEn;
          const gSecondary = t.glossSecondary || '';
          const tipParts = [t.surface, t.dstrong, t.glossCombined || gPrimary];
          if (t.isRealVariant) tipParts.push(`Variante: ${t.variantBadgePt}`);
          if (t.homonymCount > 1) tipParts.push(`${t.homonymCount} homônimos em ${t.baseStrong}`);

          const cls = [
            'mac-tok-chip',
            isSel ? 'is-selected' : '',
            t.isRealVariant ? 'is-step-variant' : ''
          ].filter(Boolean).join(' ');

          const varStyle = t.isRealVariant && t.variantBadgeColor
            ? ` style="--var-col:${escapeHtml(t.variantBadgeColor)};"`
            : '';

          const badges = [];
          if (t.homonymCount > 1) {
            badges.push(`<span class="mac-step-badge mac-step-badge--hom">${t.homonymCount}×</span>`);
          }
          if (t.isRealVariant) {
            badges.push('<span class="mac-step-badge mac-step-badge--var">&Delta;</span>');
          }

          return `
            <button type="button" class="${cls}"${varStyle} data-step-tok-idx="${idx}" title="${escapeHtml(tipParts.filter(Boolean).join(' — '))}">
              ${badges.length ? `<span class="mac-step-chip-badges">${badges.join('')}</span>` : ''}
              <span class="mac-tok-surf">${escapeHtml(t.surface)}</span>
              ${gPrimary ? `<span class="mac-tok-gloss">${escapeHtml(gPrimary)}</span>` : ''}
              ${gSecondary ? `<span class="mac-tok-gloss mac-tok-gloss--orig">${escapeHtml(gSecondary)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div style="font-size:11.4px;color:var(--text-muted);">
        Selo verde (<strong>2×, 3×…</strong>) indica Strong com múltiplos homônimos desambiguados em TBESH/TBESG • Sublinhado colorido (&Delta;) indica variante textual.
      </div>

      <section class="mac-card mac-card--accent" style="border-color:${escapeHtml(col)};">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:18px;">${escapeHtml(tok.surface)}</span>
            ${tok.dstrong ? `<div style="font-size:12px;color:${escapeHtml(col)};font-weight:700;">Strong Estendido: ${escapeHtml(tok.dstrong)}${tok.homonymCount > 1 ? ` • ${tok.homonymCount} sentidos/homônimos em ${escapeHtml(tok.baseStrong)}` : ''}</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Unidade ${state.selectedTokenIdx + 1}/${tokens.length}</span>
        </div>

        <div class="mac-kv-grid">
          ${kvItems.map((kv) => `
            <div class="mac-kv">
              <span class="mac-kv-k">${escapeHtml(kv.k)}</span>
              <span class="mac-kv-v">${escapeHtml(kv.v)}</span>
            </div>
          `).join('')}
        </div>

        ${lexMeaningBoxHtml}

        <div class="mac-btn-row">
          ${tok.baseStrong && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-step-dict="${escapeHtml(tok.baseStrong)}" data-step-dict-hint="strong">Dicionário (${escapeHtml(tok.baseStrong)})</button>` : ''}
          ${tok.baseStrong ? `<button type="button" class="mac-btn" id="step-btn-homonyms">${tok.homonymCount > 1 ? `Comparar ${tok.homonymCount} homônimos (${escapeHtml(tok.baseStrong)})` : `Ver léxico TBES (${escapeHtml(tok.dstrong || tok.baseStrong)})`}</button>` : ''}
          ${tok.dstrong ? `<button type="button" class="mac-btn" id="step-btn-occ-dstrong">Ocorrências ${escapeHtml(tok.dstrong)}</button>` : ''}
          ${tok.baseStrong && tok.baseStrong !== tok.dstrong ? `<button type="button" class="mac-btn" id="step-btn-occ-bstrong">Todos de ${escapeHtml(tok.baseStrong)}</button>` : ''}
        </div>
      </section>

      ${homBoxHtml}
      ${occHtml}
    `;
  }

  function buildCriticismSubTabHtml(bnd) {
    const variants = bnd.variants || [];
    const tokens = bnd.tokens || [];
    const isNT = bnd.testament === 'NT';

    const legendHtml = isNT
      ? `
        <div class="mac-step-legend">
          <strong>Legenda de Tradições (TAGNT • Tyndale House):</strong>
          <strong>N</strong> = NA28/UBS (Texto Crítico) •
          <strong>K</strong> = TR/KJV/Bizantino (Texto Tradicional) •
          <strong>O</strong> = Outras edições críticas / colchetes (SBLGNT, WH, Tregelles, Tyndale).
          Parênteses como <strong>N(K)O</strong> indicam diferença de leitura ou grafia; letras ausentes (ex.: <strong>NO</strong> ou <strong>K</strong>) indicam omissão/acréscimo entre tradições.
        </div>
      `
      : `
        <div class="mac-step-legend">
          <strong>Legenda Massorética (TAHOT • Tyndale House):</strong>
          <strong>L</strong> = Códice de Leningrado (WLC padrão) •
          <strong>K</strong> = <em>Ketiv</em> (forma escrita nas consoantes) •
          <strong>Q</strong> = <em>Qere</em> (forma lida na tradição massorética marginal).
        </div>
      `;

    const variantsListHtml = variants.length
      ? variants.map((vr) => {
          const origIdx = tokens.indexOf(vr);
          const gTxt = vr.glossCombined || vr.glossDisplay || vr.glossEn;
          const vCol = vr.variantBadgeColor || '#c2410c';
          const edPills = (vr.editionsList || []).map((ed) => (
            `<span class="mac-step-badge mac-step-badge--ed">${escapeHtml(ed)}</span>`
          )).join(' ');

          const meaningDisp = vr.meaningVariantsDisplay || vr.meaningVariants;
          const spellingDisp = vr.spellingVariantsDisplay || vr.spellingVariants;

          return `
            <div class="mac-step-var-card" style="--var-col:${escapeHtml(vCol)};">
              <div class="mac-card-head">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong style="font-size:16px;">${escapeHtml(vr.surface)}</strong>
                  ${gTxt ? `<span style="font-size:12px;color:var(--text-muted);">"${escapeHtml(gTxt)}"</span>` : ''}
                  <span class="mac-step-badge mac-step-badge--var" style="--var-col:${escapeHtml(vCol)};">${escapeHtml(vr.variantBadgePt || vr.editionTag || 'Variante')}</span>
                  ${vr.editionTag ? `<code style="font-size:11px;">${escapeHtml(vr.editionTag)}</code>` : ''}
                </div>
                ${origIdx >= 0 ? `<button type="button" class="mac-btn mac-btn--sm" data-step-inspect-tok="${origIdx}">Inspecionar</button>` : ''}
              </div>
              <div style="font-size:12.4px;color:var(--text-main);">${escapeHtml(vr.variantSummaryPt)}</div>
              ${edPills ? `<div style="display:flex;flex-wrap:wrap;gap:4px;">${edPills}</div>` : ''}
              ${meaningDisp ? `
                <div style="font-size:12px;color:var(--text-muted);">
                  <strong>Variante de sentido:</strong> ${escapeHtml(meaningDisp)}
                  ${vr.meaningVariantsSecondary ? `<div class="mac-orig-sub">Original: ${escapeHtml(vr.meaningVariantsSecondary)}</div>` : ''}
                </div>
              ` : ''}
              ${spellingDisp ? `
                <div style="font-size:12px;color:var(--text-muted);">
                  <strong>Variante ortográfica:</strong> ${escapeHtml(spellingDisp)}
                  ${vr.spellingVariantsSecondary ? `<div class="mac-orig-sub">Original: ${escapeHtml(vr.spellingVariantsSecondary)}</div>` : ''}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')
      : `
        <div class="mac-card">
          <div class="mac-card-title" style="color:#047857;">Consenso textual neste versículo</div>
          <div style="color:var(--text-muted);">
            Nenhuma divergência entre as tradições catalogadas pelo STEPBible foi sinalizada em ${escapeHtml(bnd.refPt)}.
          </div>
        </div>
      `;

    const allTokensTableHtml = state.showAllTokensInCriticism && tokens.length
      ? `
        <section class="mac-card">
          <div class="mac-card-title">Mapa de Edições de Todas as Unidades (${tokens.length})</div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            ${tokens.map((t, idx) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:7px;background:var(--bg-app);border:1px solid var(--border);font-size:12.2px;">
                <span><strong>${idx + 1}. ${escapeHtml(t.surface)}</strong>${t.dstrong ? ` <span style="color:var(--text-muted);">(${escapeHtml(t.dstrong)})</span>` : ''}</span>
                <span style="font-weight:700;color:${t.isRealVariant ? escapeHtml(t.variantBadgeColor || '#c2410c') : '#047857'};">${escapeHtml(t.isRealVariant ? (t.variantBadgePt || t.editionTag) : (t.editionTag || (isNT ? 'NKO' : 'L')))}</span>
              </div>
            `).join('')}
          </div>
        </section>
      `
      : '';

    return `
      ${legendHtml}
      <section class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Variantes Textuais Detectadas (${variants.length})</span>
          ${tokens.length ? `<button type="button" class="mac-btn mac-btn--sm" id="step-toggle-all-crit">${state.showAllTokensInCriticism ? 'Ocultar lista completa' : 'Ver todas as palavras'}</button>` : ''}
        </div>
        ${variantsListHtml}
      </section>
      ${allTokensTableHtml}
    `;
  }

  function buildProperNamesSubTabHtml(bnd) {
    const names = bnd.properNames || [];
    const pnOcc = state.pnOccState;
    const anyTrBusy = Boolean(state.trLexBusyCode || state.trTipnrBusy);
    const pendingTrList = names.filter((pn) => !pn.isDescTranslated && pn.rawSourceDesc);

    const pnOccHtml = pnOcc.entityId && (pnOcc.loading || Array.isArray(pnOcc.items))
      ? `
        <section class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Passagens de ${escapeHtml(pnOcc.label)}</span>
            <button type="button" class="mac-btn mac-btn--sm" id="step-close-pn-occ">&times;</button>
          </div>
          ${pnOcc.loading
            ? '<div style="color:var(--text-muted);">Consultando referências individualizadas no TIPNR...</div>'
            : (pnOcc.items && pnOcc.items.length
                ? `<div class="mac-btn-row">${pnOcc.items.map((it) => `
                    <button type="button" class="mac-btn mac-btn--sm" data-step-jump="${it.book}:${it.chapter}:${it.verse}">
                      ${escapeHtml(it.refPt)}
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma outra referência indexada para esta entidade.</div>')}
        </section>
      `
      : '';

    return `
      ${buildStatusFeedbackHtml()}
      <section class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Nomes Próprios Individualizados (TIPNR • ${names.length})</span>
          ${names.length ? `
            <div class="mac-btn-row">
              ${pendingTrList.length ? `
                <button type="button" class="mac-btn mac-btn--step mac-btn--sm" id="step-btn-tr-all-pn" ${anyTrBusy ? 'disabled' : ''}>
                  ${state.trTipnrBusy ? 'Traduzindo...' : `Traduzir fichas (${pendingTrList.length})`}
                </button>
              ` : `
                <button type="button" class="mac-btn mac-btn--sm" id="step-btn-retr-all-pn" ${anyTrBusy ? 'disabled' : ''}>
                  ${state.trTipnrBusy ? 'Traduzindo...' : 'Retraduzir fichas'}
                </button>
              `}
            </div>
          ` : ''}
        </div>
        <div style="font-size:11.6px;color:var(--text-muted);">
          O índice <strong>TIPNR</strong> da Tyndale House separa homônimos bíblicos (por exemplo, distingue cada <em>Maria</em>, <em>Tiago</em>, <em>Simão</em> ou <em>Cades</em> pelo seu registro histórico exato).
        </div>
        ${names.length
          ? `<div style="display:flex;flex-direction:column;gap:8px;">
              ${names.map((pn) => {
                const firstRefHtml = pn.firstRefCoords
                  ? `<button type="button" class="mac-step-inline-link" data-step-jump="${pn.firstRefCoords.book}:${pn.firstRefCoords.chapter}:${pn.firstRefCoords.verse}">${escapeHtml(pn.firstRef)}</button>`
                  : escapeHtml(pn.firstRef);
                const descBodyHtml = pn.displayDescHtml || pn.fullDescHtml || formatMultilineHtml(pn.fullDesc || pn.briefDesc || '');
                const showingPt = Boolean(pn.isDescTranslated && pn.descDisplayMode !== 'orig');
                return `
                  <div class="mac-step-pn-card" style="--pn-col:${escapeHtml(pn.entityColor)};">
                    <div class="mac-card-head">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong style="font-size:14.5px;color:${escapeHtml(pn.entityColor)};">${escapeHtml(pn.displayName)}</strong>
                        <span class="mac-step-badge" style="background:${escapeHtml(pn.entityColor)};">${escapeHtml(pn.entityKindLabelPt)}</span>
                        ${pn.strong ? `<code style="font-size:11px;">${escapeHtml(pn.strong)}</code>` : ''}
                        ${showingPt ? '<span class="mac-step-badge mac-step-badge--lang">PT-BR</span>' : ''}
                      </div>
                      <span style="font-size:11.2px;color:var(--text-muted);font-weight:700;">${formatIntPt(pn.refsCount)} ref(s)</span>
                    </div>
                    <div style="font-size:11.4px;color:var(--text-muted);">
                      ID único: <code>${escapeHtml(pn.uniqueName)}</code>${pn.firstRef ? ` • 1.ª menção: ${firstRefHtml}` : ''}
                    </div>
                    ${descBodyHtml ? `<div class="mac-step-pn-desc">${descBodyHtml}</div>` : ''}
                    ${pn.secondaryDescHtml ? `
                      <div class="mac-step-orig-block">
                        <strong>Original (EN):</strong><br>${pn.secondaryDescHtml}
                      </div>
                    ` : ''}
                    <div class="mac-btn-row">
                      <button type="button" class="mac-btn mac-btn--sm" data-step-pn-id="${pn.id}">Ver passagens (${formatIntPt(pn.refsCount)})</button>
                      ${pn.baseStrong && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--sm" data-step-dict="${escapeHtml(pn.baseStrong)}" data-step-dict-hint="strong">Dicionário (${escapeHtml(pn.baseStrong)})</button>` : ''}
                      ${pn.rawSourceDesc ? `
                        <button type="button" class="mac-btn mac-btn--sm" data-step-tr-pn-id="${pn.id}" ${anyTrBusy ? 'disabled' : ''}>
                          ${pn.isDescTranslated ? 'Retraduzir' : 'Traduzir ficha'}
                        </button>
                      ` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`
          : '<div style="color:var(--text-muted);">Nenhum nome próprio individualizado (pessoa, lugar ou grupo) foi indexado pelo TIPNR neste versículo.</div>'}
      </section>
      ${pnOccHtml}
    `;
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando STEPBible (Tyndale House) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar STEPBible</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>stepbible_data.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#059669';
    const isDeviated =
      state.viewBook !== (Number(book) || 1) ||
      state.viewChapter !== (Number(chapter) || 1) ||
      state.viewVerse !== (Number(verse) || 1);

    const varCount = Array.isArray(bnd.variants) ? bnd.variants.length : 0;
    const pnCount = Array.isArray(bnd.properNames) ? bnd.properNames.length : 0;

    const bannerHtml = `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head">
          <span class="mac-ext-banner-title">
            ${escapeHtml(bnd.displayName)} • ${escapeHtml(bnd.refPt)}
          </span>
          ${isDeviated ? `<button type="button" class="mac-btn mac-btn--sm" id="step-back-origin">Voltar para ${escapeHtml(formatReference(book, chapter, verse))}</button>` : ''}
        </div>
        <div class="mac-ext-banner-meta">
          <strong>Autoria isolada:</strong> ${escapeHtml(bnd.author)} • <strong>Licença:</strong> ${escapeHtml(bnd.license)} • <strong>Camadas:</strong> ${escapeHtml(bnd.edition)}
        </div>
        <div class="mac-step-subtabs" role="tablist" style="margin-top:4px;">
          <button type="button" class="mac-step-subtab${state.activeSubTab === 'interlinear' ? ' is-active' : ''}" data-step-subtab="interlinear">
            Interlinear &amp; Strong+
          </button>
          <button type="button" class="mac-step-subtab${state.activeSubTab === 'criticism' ? ' is-active' : ''}" data-step-subtab="criticism">
            Crítica Textual${varCount ? ` (${varCount})` : ''}
          </button>
          <button type="button" class="mac-step-subtab${state.activeSubTab === 'names' ? ' is-active' : ''}" data-step-subtab="names">
            Nomes / Homônimos${pnCount ? ` (${pnCount})` : ''}
          </button>
        </div>
      </div>
    `;

    let tabBody = '';
    if (state.activeSubTab === 'criticism') {
      tabBody = buildCriticismSubTabHtml(bnd);
    } else if (state.activeSubTab === 'names') {
      tabBody = buildProperNamesSubTabHtml(bnd);
    } else {
      tabBody = buildInterlinearSubTabHtml(bnd);
    }

    return `${bannerHtml}${tabBody}`;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-step-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-step-subtab') || 'interlinear';
        if (nextTab === state.activeSubTab) return;
        state.activeSubTab = nextTab;
        state.trStatus = '';
        state.trError = '';
        onRender();
      });
    });

    rootEl.querySelector('#step-back-origin')?.addEventListener('click', () => {
      load({
        targetBook: Number(book) || 1,
        targetChapter: Number(chapter) || 1,
        targetVerse: Number(verse) || 1,
        preserveSelection: false
      });
    });

    rootEl.querySelectorAll('[data-step-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-step-tok-idx')) || 0;
        state.occState = { label: '', loading: false, items: null };
        state.trStatus = '';
        state.trError = '';
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-step-inspect-tok]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-step-inspect-tok')) || 0;
        state.activeSubTab = 'interlinear';
        onRender();
      });
    });

    rootEl.querySelector('#step-toggle-all-crit')?.addEventListener('click', () => {
      state.showAllTokensInCriticism = !state.showAllTokensInCriticism;
      onRender();
    });

    const curTok = (state.bundle && Array.isArray(state.bundle.tokens))
      ? state.bundle.tokens[state.selectedTokenIdx]
      : null;

    rootEl.querySelector('#step-btn-tr-lex')?.addEventListener('click', () => {
      if (curTok && curTok.lexiconEntry) {
        handleTranslateLexiconEntry(curTok.lexiconEntry, {
          forceRetranslate: Boolean(curTok.lexiconEntry.isMeaningTranslated)
        });
      }
    });

    rootEl.querySelectorAll('[data-step-tr-hom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hIdx = Number(btn.getAttribute('data-step-tr-hom'));
        const homList = (state.homonymState.data && state.homonymState.data.homonyms) || [];
        const target = homList[hIdx];
        if (target) {
          handleTranslateLexiconEntry(target, {
            forceRetranslate: Boolean(target.isMeaningTranslated)
          });
        }
      });
    });

    rootEl.querySelector('#step-btn-tr-all-pn')?.addEventListener('click', () => {
      const names = (state.bundle && state.bundle.properNames) || [];
      handleTranslateProperNames(names, { forceRetranslate: false });
    });

    rootEl.querySelector('#step-btn-retr-all-pn')?.addEventListener('click', () => {
      const names = (state.bundle && state.bundle.properNames) || [];
      handleTranslateProperNames(names, { forceRetranslate: true });
    });

    rootEl.querySelectorAll('[data-step-tr-pn-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eid = Number(btn.getAttribute('data-step-tr-pn-id')) || 0;
        const entity = (state.bundle && Array.isArray(state.bundle.properNames))
          ? state.bundle.properNames.find((p) => p.id === eid)
          : null;
        if (entity) {
          handleTranslateProperNames([entity], {
            forceRetranslate: Boolean(entity.isDescTranslated)
          });
        }
      });
    });

    rootEl.querySelector('#step-btn-homonyms')?.addEventListener('click', () => {
      if (curTok) loadHomonymsForToken(curTok);
    });

    rootEl.querySelector('#step-close-hom')?.addEventListener('click', () => {
      state.homonymState = { key: '', loading: false, data: null };
      onRender();
    });

    rootEl.querySelector('#step-btn-occ-dstrong')?.addEventListener('click', () => {
      if (curTok && curTok.dstrong) {
        loadOccurrences({ dstrong: curTok.dstrong }, `Strong Estendido ${curTok.dstrong}`);
      }
    });

    rootEl.querySelector('#step-btn-occ-bstrong')?.addEventListener('click', () => {
      if (curTok && curTok.baseStrong) {
        loadOccurrences({ baseStrong: curTok.baseStrong }, `Strong Base ${curTok.baseStrong} (todos os homônimos)`);
      }
    });

    rootEl.querySelectorAll('[data-step-occ-dstrong]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ds = btn.getAttribute('data-step-occ-dstrong') || '';
        if (ds) loadOccurrences({ dstrong: ds }, `Strong Estendido ${ds}`);
      });
    });

    rootEl.querySelector('#step-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-step-pn-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eid = Number(btn.getAttribute('data-step-pn-id')) || 0;
        const entity = (state.bundle && Array.isArray(state.bundle.properNames))
          ? state.bundle.properNames.find((p) => p.id === eid)
          : null;
        if (entity) loadProperNameRefs(entity);
      });
    });

    rootEl.querySelector('#step-close-pn-occ')?.addEventListener('click', () => {
      state.pnOccState = { entityId: 0, label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-step-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-step-dict') || '';
        const hint = btn.getAttribute('data-step-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: hint, originVerse: state.viewVerse });
      });
    });

    rootEl.querySelectorAll('[data-step-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-step-jump') || '').split(':').map(Number);
        if (!jb || !jc) return;
        if (typeof onNavigateVerse === 'function') {
          onClosePanel();
          onNavigateVerse({ book: jb, chapter: jc, verse: jv || 1 });
        } else {
          load({ targetBook: jb, targetChapter: jc, targetVerse: jv || 1, preserveSelection: false });
        }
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

// FIM stepbible-panel-view.js
