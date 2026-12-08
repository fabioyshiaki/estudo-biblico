/**
 * Visualizador Dedicado para a base `opentext_nt.db` (v2 — etiquetas expandidas + classe gramatical nos chips).
 * Fonte única e isolada: OpenText.org (McMaster Divinity College — CC BY-SA 4.0).
 *
 * Recursos exibidos:
 * - Sub-aba 1: Orações & Discurso SFL (hierarquia por nível, tipo de oração e componentes Sujeito/Predicador/Complemento/Adjunto coloridos).
 * - Sub-aba 2: Grupos & Morfologia (fita interativa de lemas com etiquetas por extenso, classe gramatical/função de grupo,
 *   morfologia PT-BR completa, domínios/subdomínios Louw-Nida clicáveis e busca de ocorrências no Novo Testamento).
 */

import { formatReference } from '../core/canon.js';
import {
  clearOpenTextCache,
  getOpenTextVerseBundle,
  searchOpenTextOccurrences,
  buildOpenTextAiGroundingText
} from '../formats/opentext-service.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureOpenTextPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-opentext-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-opentext-styles';
  st.textContent = `
    .mac-ot-subtabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mac-ot-fulltext {
      padding: 10px 13px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      font-size: 17.5px;
      line-height: 1.65;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-ot-note {
      font-size: 11.4px;
      color: var(--text-muted, #5a616a);
      line-height: 1.42;
    }
    .mac-ot-clause {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid #0d9488;
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .mac-ot-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--ot-col, #0d9488);
      color: #ffffff;
      font-size: 10.2px;
      font-weight: 800;
      line-height: 1.45;
      white-space: nowrap;
    }
    .mac-ot-comps {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: stretch;
    }
    .mac-ot-comp-chip {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      padding: 5px 9px;
      border-radius: 7px;
      border: 1px solid var(--fn-col, #0d9488);
      border-top: 3px solid var(--fn-col, #0d9488);
      background: var(--bg-surface, #ffffff);
      gap: 2px;
      max-width: 100%;
    }
    .mac-ot-comp-fn {
      font-size: 9.9px;
      font-weight: 800;
      color: var(--fn-col, #0d9488);
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    .mac-ot-comp-txt {
      font-size: 15.5px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      line-height: 1.4;
      word-break: break-word;
    }
    .mac-ot-tok-tag {
      font-size: 9.8px;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--fn-col, #0d9488);
      color: #ffffff;
      line-height: 1.45;
      margin-bottom: 2px;
      white-space: nowrap;
    }
    .mac-ot-ln-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 2px;
    }
    .mac-ot-ln-pill {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid rgba(13, 148, 136, 0.42);
      background: rgba(13, 148, 136, 0.1);
      color: #0f766e;
      font-size: 11.4px;
      font-weight: 800;
      cursor: pointer;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia OpenText (SFL NT) dentro do painel Texto Original.
 */
export function createOpenTextPanelController({
  book = 40,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureOpenTextPanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 40,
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
      const res = await getOpenTextVerseBundle(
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
      state.error = (err && err.message) || 'Falha ao consultar opentext_nt.db.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearOpenTextCache();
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
      const items = await searchOpenTextOccurrences({ ...filter, limit: 100 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildOpenTextAiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    const clCnt = bnd && Array.isArray(bnd.clauses) ? bnd.clauses.length : 0;
    const tokCnt = bnd && Array.isArray(bnd.tokens) ? bnd.tokens.length : 0;
    return `OpenText.org • SFL NT${clCnt ? ` • ${clCnt} oração(ões)` : ''}${tokCnt ? ` • ${tokCnt} token(s)` : ''}`;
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
      return '<div class="mac-card">Nenhuma oração sistêmico-funcional indexada neste versículo.</div>';
    }

    return `
      ${bnd.textGreek ? `<div class="mac-ot-fulltext">${escapeHtml(bnd.textGreek)}</div>` : ''}
      <div class="mac-ot-note">
        A edição aberta <strong>OpenText GNT Annotation v1.0</strong> exibe os lemas gregos junto à estrutura sistêmico-funcional completa (<strong>Sujeito</strong> • <strong>Predicador/Verbo</strong> • <strong>Complemento</strong> • <strong>Adjunto</strong>).
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${clauses.map((cl) => {
          const indentPx = Math.min(3, Math.max(0, (cl.level || 1) - 1)) * 14;
          const levelColor = cl.level > 1 ? '#0284c7' : '#0d9488';
          return `
            <article class="mac-ot-clause" style="margin-left:${indentPx}px;border-left-color:${levelColor};">
              <div class="mac-card-head">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span class="mac-ot-badge" style="--ot-col:${levelColor};">Oração #${cl.clauseIdx} • Nível ${cl.level}</span>
                  <strong style="font-size:12.8px;">${escapeHtml(cl.clauseTypePt)}</strong>
                </div>
                ${cl.clauseId ? `<span style="font-size:10.8px;font-weight:700;color:var(--text-muted);">${escapeHtml(cl.clauseId)}</span>` : ''}
              </div>
              ${cl.components.length ? `
                <div class="mac-ot-comps">
                  ${cl.components.map((cp) => `
                    <div class="mac-ot-comp-chip" style="--fn-col:${escapeHtml(cp.fnColor)};">
                      <span class="mac-ot-comp-fn">${escapeHtml(cp.fnLabelPt)}${cp.typ && cp.typ !== 'wg' ? ` • ${escapeHtml(cp.typ)}` : ''}</span>
                      <span class="mac-ot-comp-txt">${escapeHtml(cp.text)}</span>
                    </div>
                  `).join('')}
                </div>
              ` : `<div style="font-size:15.5px;font-weight:700;">${escapeHtml(cl.textGreek)}</div>`}
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function buildInterlinearSubTabHtml(bnd) {
    const tokens = Array.isArray(bnd.tokens) ? bnd.tokens : [];
    if (!tokens.length) {
      return '<div class="mac-card">Nenhum token grego encontrado neste versículo.</div>';
    }
    const tok = tokens[state.selectedTokenIdx] || tokens[0];

    const kvItems = [
      { k: 'Lema Grego', v: tok.lemma || tok.surface || '—' },
      { k: 'Morfologia (PT-BR)', v: tok.morphPt || tok.morph || '—' },
      { k: 'Função na Oração (SFL)', v: tok.clauseFunc ? tok.clauseFuncPt : '—' },
      { k: 'Função no Grupo', v: tok.groupFunc ? tok.groupFuncPt : '—' },
      { k: 'Função da Palavra', v: tok.wordFunc ? tok.wordFuncPt : '—' },
      { k: 'Domínios Louw-Nida', v: tok.domains || '—' }
    ];

    if (tok.glossDisplay) {
      kvItems.push({
        k: tok.glossDisplayMode === 'orig' ? 'Glosa (EN)' : 'Glosa',
        v: tok.glossSecondary ? `${tok.glossDisplay} / ${tok.glossSecondary}` : tok.glossDisplay
      });
    }

    const subdomainsHtml = tok.subdomainList.length
      ? `
        <div class="mac-kv" style="grid-column: 1 / -1;">
          <span class="mac-kv-k">Subdomínios Louw-Nida (toque para consultar)</span>
          <div class="mac-ot-ln-row">
            ${tok.subdomainList.map((sd) => `
              <button type="button" class="mac-ot-ln-pill" data-ot-subdom="${escapeHtml(sd)}" title="Buscar ocorrências ou verbete de Louw-Nida ${escapeHtml(sd)}">
                Louw-Nida ${escapeHtml(sd)}
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const occHtml = state.occState.loading || Array.isArray(state.occState.items)
      ? `
        <div class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências no OpenText NT: ${escapeHtml(state.occState.label)}</span>
            <button type="button" class="mac-btn mac-btn--sm" id="ot-close-occ">&times;</button>
          </div>
          ${state.occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências em opentext_nt.db...</div>'
            : (state.occState.items && state.occState.items.length
                ? `<div class="mac-occ-list">${state.occState.items.map((it) => `
                    <button type="button" class="mac-occ-item" data-ot-jump="${it.book}:${it.chapter}:${it.verse}">
                      <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.lemma || it.surface)}${it.clauseFunc ? ` [${escapeHtml(it.clauseFuncPt)}]` : ''}</span>
                      <span style="color:var(--text-muted);font-size:11.4px;">${escapeHtml(it.morphPt || '')}</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada.</div>')}
        </div>
      `
      : '';

    return `
      <div class="mac-orig-box">
        ${tokens.map((t, idx) => {
          const isSel = idx === state.selectedTokenIdx;
          const badgeTxt = t.clauseFuncShortPt || (t.wordFunc ? t.wordFuncPt : '');
          const hasSpecificGroup = Boolean(t.groupFunc && t.groupFunc.toLowerCase() !== 'wg');
          const subTxt = hasSpecificGroup ? t.groupFuncPt : (t.posPt || t.wordFuncPt || '');
          return `
            <button type="button"
              class="mac-tok-chip${isSel ? ' is-selected' : ''}"
              data-ot-tok-idx="${idx}"
              title="${escapeHtml(t.lemma || t.surface)} — ${escapeHtml(t.morphPt)}">
              ${badgeTxt ? `<span class="mac-ot-tok-tag" style="--fn-col:${escapeHtml(t.clauseFuncColor)};">${escapeHtml(badgeTxt)}</span>` : ''}
              <span class="mac-tok-surf">${escapeHtml(t.lemma || t.surface)}</span>
              ${subTxt ? `<span class="mac-tok-gloss">${escapeHtml(subTxt)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <section class="mac-card mac-card--accent" style="border-color:#0d9488;">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:19px;">${escapeHtml(tok.lemma || tok.surface)}</span>
            ${tok.posPt ? `<div style="font-size:12px;color:#0d9488;font-weight:700;">${escapeHtml(tok.posPt)}${tok.clauseFunc ? ` • ${escapeHtml(tok.clauseFuncPt)}` : ''}</div>` : ''}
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
          ${subdomainsHtml}
        </div>

        <div class="mac-btn-row">
          ${tok.lemma && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-ot-dict="${escapeHtml(tok.lemma)}" data-ot-dict-hint="">Dicionário (${escapeHtml(tok.lemma)})</button>` : ''}
          ${tok.firstSubdomain && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn" data-ot-dict="${escapeHtml(tok.firstSubdomain)}" data-ot-dict-hint="louw">Louw-Nida (${escapeHtml(tok.firstSubdomain)})</button>` : ''}
          ${tok.lemma ? `<button type="button" class="mac-btn" id="ot-occ-lemma">Ocorrências no NT (${escapeHtml(tok.lemma)})</button>` : ''}
        </div>
      </section>

      ${occHtml}
    `;
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando OpenText.org (SFL NT) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar OpenText</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>opentext_nt.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#0d9488';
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
          <div class="mac-card-title">Passagem não coberta pelo OpenText.org (Novo Testamento)</div>
          <div style="color:var(--text-muted);">
            A base <strong>OpenText.org</strong> cobre exclusivamente os 27 livros do Novo Testamento em Grego (análise sistêmico-funcional em 3 níveis).
          </div>
        </div>
      `;
    }

    return `
      ${bannerHtml}
      <div class="mac-ot-subtabs">
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'discourse' ? ' mac-btn--primary' : ''}" data-ot-subtab="discourse">
          Orações &amp; Discurso SFL (${bnd.clauses.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'interlinear' ? ' mac-btn--primary' : ''}" data-ot-subtab="interlinear">
          Grupos &amp; Morfologia (${bnd.tokens.length})
        </button>
      </div>
      ${state.subTab === 'interlinear' ? buildInterlinearSubTabHtml(bnd) : buildDiscourseSubTabHtml(bnd)}
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-ot-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ot-subtab') || 'discourse';
        if (next === state.subTab) return;
        state.subTab = next;
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-ot-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-ot-tok-idx')) || 0;
        state.occState = { label: '', loading: false, items: null };
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-ot-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-ot-dict') || '';
        const hint = btn.getAttribute('data-ot-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: hint, originVerse: Number(verse) || 1 });
      });
    });

    rootEl.querySelectorAll('[data-ot-subdom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sd = btn.getAttribute('data-ot-subdom') || '';
        if (!sd) return;
        loadOccurrences({ subdomain: sd }, `Subdomínio Louw-Nida ${sd}`);
      });
    });

    const curTok = (state.bundle && Array.isArray(state.bundle.tokens))
      ? state.bundle.tokens[state.selectedTokenIdx]
      : null;

    rootEl.querySelector('#ot-occ-lemma')?.addEventListener('click', () => {
      if (curTok && curTok.lemma) {
        loadOccurrences({ lemma: curTok.lemma }, `Lema ${curTok.lemma}`);
      }
    });

    rootEl.querySelector('#ot-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-ot-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-ot-jump') || '').split(':').map(Number);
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

// FIM opentext-panel-view.js
