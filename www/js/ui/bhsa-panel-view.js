/**
 * Visualizador Dedicado para a base `etcbc_bhsa.db` (ETCBC — BHSA Discurso AT).
 * Fonte única e isolada: ETCBC/bhsa (CC BY-NC 4.0).
 *
 * Recursos exibidos:
 * - Sub-aba 1: Discurso & Orações (domínio N/D/Q, tipo de oração, relação e sintagmas coloridos).
 * - Sub-aba 2: Interlinear & Morfologia (fita RTL clicável, inspetor de token e busca de ocorrências).
 */

import { formatReference } from '../core/canon.js';
import {
  clearBhsaCache,
  getBhsaVerseBundle,
  searchBhsaOccurrences,
  buildBhsaAiGroundingText
} from '../formats/bhsa-service.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureBhsaPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-bhsa-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-bhsa-styles';
  st.textContent = `
    .mac-bhsa-subtabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mac-bhsa-fulltext {
      direction: rtl;
      text-align: right;
      padding: 10px 13px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      font-size: 22px;
      line-height: 1.78;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-bhsa-clause {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--dom-col, #b45309);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .mac-bhsa-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--dom-col, #b45309);
      color: #ffffff;
      font-size: 10.2px;
      font-weight: 800;
      line-height: 1.45;
      white-space: nowrap;
    }
    .mac-bhsa-phrases {
      direction: rtl;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: stretch;
    }
    .mac-bhsa-phrase-chip {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid var(--fn-col, #64748b);
      border-top: 3px solid var(--fn-col, #64748b);
      background: var(--bg-surface, #ffffff);
      gap: 2px;
    }
    .mac-bhsa-phrase-fn {
      direction: ltr;
      font-size: 9.8px;
      font-weight: 800;
      color: var(--fn-col, #64748b);
      white-space: nowrap;
    }
    .mac-bhsa-phrase-txt {
      font-size: 18px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      line-height: 1.35;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia BHSA (Discurso AT) dentro do painel Texto Original.
 */
export function createBhsaPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureBhsaPanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    subTab: 'discourse', // 'discourse' | 'interlinear'
    loading: false,
    error: '',
    bundle: null,
    selectedTokenIdx: 0,
    occState: { label: '', loading: false, items: null }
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

    if (dbInfo) state.dbInfo = dbInfo;
    if (targetBook !== null) state.viewBook = Number(targetBook) || state.viewBook;
    if (targetChapter !== null) state.viewChapter = Number(targetChapter) || state.viewChapter;
    if (targetVerse !== null) state.viewVerse = Number(targetVerse) || state.viewVerse;
    if (initialSubTab === 'discourse' || initialSubTab === 'interlinear') {
      state.subTab = initialSubTab;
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
      const res = await getBhsaVerseBundle(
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
      state.error = (err && err.message) || 'Falha ao consultar etcbc_bhsa.db.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearBhsaCache();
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
      const items = await searchBhsaOccurrences({ ...filter, limit: 100 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildBhsaAiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    const clCnt = bnd && Array.isArray(bnd.clauses) ? bnd.clauses.length : 0;
    const tokCnt = bnd && Array.isArray(bnd.tokens) ? bnd.tokens.length : 0;
    return `ETCBC • BHSA (Discurso AT)${clCnt ? ` • ${clCnt} oração(ões)` : ''}${tokCnt ? ` • ${tokCnt} token(s)` : ''}`;
  }

  function getActiveRefLabel() {
    return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function hasDataForAi() {
    return Boolean(state.bundle && state.bundle.available && state.bundle.hasVerse);
  }

  function buildDiscourseSubTabHtml(bnd) {
    const clauses = Array.isArray(bnd.clauses) ? bnd.clauses : [];
    if (!clauses.length) {
      return '<div class="mac-card">Nenhuma oração discursiva indexada neste versículo.</div>';
    }

    return `
      ${bnd.textHebrew ? `<div class="mac-bhsa-fulltext">${escapeHtml(bnd.textHebrew)}</div>` : ''}
      <div style="font-size:11.6px;color:var(--text-muted);">
        Hierarquia de orações e funções de sintagmas do ETCBC (leitura da direita para a esquerda):
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${clauses.map((cl) => `
          <article class="mac-bhsa-clause" style="--dom-col:${escapeHtml(cl.domainColor)};">
            <div class="mac-card-head">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="mac-bhsa-badge" style="--dom-col:${escapeHtml(cl.domainColor)};">Oração #${cl.clauseIdx} • ${escapeHtml(cl.domainPt)}</span>
                <strong style="font-size:12.8px;">${escapeHtml(cl.typPt)}</strong>
              </div>
              <span style="font-size:11.2px;font-weight:700;color:var(--text-muted);">
                ${[cl.kindPt, cl.txt ? `Texto: ${cl.txt}` : '', cl.rela ? `Rel: ${cl.rela}` : ''].filter(Boolean).join(' • ')}
              </span>
            </div>
            ${cl.phrases.length ? `
              <div class="mac-bhsa-phrases">
                ${cl.phrases.map((ph) => `
                  <div class="mac-bhsa-phrase-chip" style="--fn-col:${escapeHtml(ph.fnColor)};" title="${escapeHtml(ph.fnLabelPt)}${ph.typ ? ` (${ph.typ})` : ''}">
                    <span class="mac-bhsa-phrase-fn">${escapeHtml(ph.fnLabelPt)}${ph.typ ? ` • ${escapeHtml(ph.typ)}` : ''}</span>
                    <span class="mac-bhsa-phrase-txt">${escapeHtml(ph.text)}</span>
                  </div>
                `).join('')}
              </div>
            ` : `<div style="direction:rtl;text-align:right;font-size:18px;font-weight:700;">${escapeHtml(cl.textHebrew)}</div>`}
          </article>
        `).join('')}
      </div>
    `;
  }

  function buildInterlinearSubTabHtml(bnd) {
    const tokens = Array.isArray(bnd.tokens) ? bnd.tokens : [];
    if (!tokens.length) {
      return '<div class="mac-card">Nenhum token hebraico encontrado neste versículo.</div>';
    }
    const tok = tokens[state.selectedTokenIdx] || tokens[0];

    let glossLabel = 'Glosa base (EN)';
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
      { k: 'Lema Hebraico', v: tok.lemma || '—' },
      { k: 'Lexema ETCBC', v: tok.lexEtcbc || '—' },
      { k: 'Morfologia (PT-BR)', v: tok.morphPt || '—' },
      { k: 'Função do Sintagma', v: tok.phraseFuncPt + (tok.phraseTyp ? ` (${tok.phraseTyp})` : '') },
      { k: glossLabel, v: glossVal }
    ];

    const occHtml = state.occState.loading || Array.isArray(state.occState.items)
      ? `
        <div class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências no BHSA: ${escapeHtml(state.occState.label)}</span>
            <button type="button" class="mac-btn mac-btn--sm" id="bhsa-close-occ">&times;</button>
          </div>
          ${state.occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências em etcbc_bhsa.db...</div>'
            : (state.occState.items && state.occState.items.length
                ? `<div class="mac-occ-list">${state.occState.items.map((it) => `
                    <button type="button" class="mac-occ-item" data-bhsa-jump="${it.book}:${it.chapter}:${it.verse}">
                      <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.surface)}${it.glossDisplay ? ` ("${escapeHtml(it.glossDisplay)}")` : ''}</span>
                      <span style="color:var(--text-muted);font-size:11.4px;">${escapeHtml(it.phraseFuncPt)}</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada.</div>')}
        </div>
      `
      : '';

    return `
      <div class="mac-orig-box is-rtl">
        ${tokens.map((t, idx) => {
          const isSel = idx === state.selectedTokenIdx;
          const gPrimary = t.glossDisplay || t.glossEn;
          const gSecondary = t.glossSecondary || '';
          return `
            <button type="button"
              class="mac-tok-chip${isSel ? ' is-selected' : ''}"
              data-bhsa-tok-idx="${idx}"
              title="${escapeHtml(t.surface)} — ${escapeHtml(t.phraseFuncPt)}">
              <span class="mac-tok-surf">${escapeHtml(t.surface)}</span>
              ${gPrimary ? `<span class="mac-tok-gloss">${escapeHtml(gPrimary)}</span>` : ''}
              ${gSecondary ? `<span class="mac-tok-gloss mac-tok-gloss--orig">${escapeHtml(gSecondary)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <section class="mac-card mac-card--accent" style="border-color:#b45309;">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:20px;">${escapeHtml(tok.surface)}</span>
            ${tok.spPt ? `<div style="font-size:12px;color:#b45309;font-weight:700;">${escapeHtml(tok.spPt)} • ${escapeHtml(tok.phraseFuncPt)}</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Token ${state.selectedTokenIdx + 1}/${tokens.length}</span>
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
          ${tok.lemma && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-bhsa-dict="${escapeHtml(tok.lemma)}">Dicionário (${escapeHtml(tok.lemma)})</button>` : ''}
          ${tok.lexEtcbc ? `<button type="button" class="mac-btn" id="bhsa-occ-lex">Ocorrências no AT (${escapeHtml(tok.lexEtcbc)})</button>` : ''}
        </div>
      </section>

      ${occHtml}
    `;
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando ETCBC BHSA (Discurso AT) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar BHSA</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>etcbc_bhsa.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#b45309';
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

    if (!bnd.bookCovered || !bnd.hasVerse) {
      return `
        ${bannerHtml}
        <div class="mac-card">
          <div class="mac-card-title">Passagem não coberta pelo BHSA (Antigo Testamento)</div>
          <div style="color:var(--text-muted);">
            A base <strong>ETCBC/BHSA</strong> cobre exclusivamente os 39 livros do Antigo Testamento em Hebraico e Aramaico Bíblico.
          </div>
        </div>
      `;
    }

    return `
      ${bannerHtml}
      <div class="mac-bhsa-subtabs">
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'discourse' ? ' mac-btn--primary' : ''}" data-bhsa-subtab="discourse">
          Discurso &amp; Orações (${bnd.clauses.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'interlinear' ? ' mac-btn--primary' : ''}" data-bhsa-subtab="interlinear">
          Interlinear &amp; Morfologia (${bnd.tokens.length})
        </button>
      </div>
      ${state.subTab === 'interlinear' ? buildInterlinearSubTabHtml(bnd) : buildDiscourseSubTabHtml(bnd)}
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-bhsa-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-bhsa-subtab') || 'discourse';
        if (next === state.subTab) return;
        state.subTab = next;
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-bhsa-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-bhsa-tok-idx')) || 0;
        state.occState = { label: '', loading: false, items: null };
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-bhsa-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-bhsa-dict') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: '', originVerse: Number(verse) || 1 });
      });
    });

    const curTok = (state.bundle && Array.isArray(state.bundle.tokens))
      ? state.bundle.tokens[state.selectedTokenIdx]
      : null;

    rootEl.querySelector('#bhsa-occ-lex')?.addEventListener('click', () => {
      if (curTok && curTok.lexEtcbc) {
        loadOccurrences({ lexEtcbc: curTok.lexEtcbc }, `Lexema ${curTok.lexEtcbc} (${curTok.lemma || curTok.surface})`);
      }
    });

    rootEl.querySelector('#bhsa-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-bhsa-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-bhsa-jump') || '').split(':').map(Number);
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

// FIM bhsa-panel-view.js
