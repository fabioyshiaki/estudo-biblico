/**
 * Visualizador Dedicado para a base `semantic_roles_bh.db` (Christian Højgaard Jensen — Papéis Cognitivos AT).
 * Fonte única e isolada: ch-jensen/semantic-roles (Vrije Universiteit Amsterdam — CC BY-NC 4.0).
 *
 * Sub-abas disponíveis:
 * 1. `roles`       -> Hierarquia de Papéis Cognitivos, Volição, Instigação e Afetação (Levítico 17–26)
 * 2. `aktionsart`  -> Dinamicidade (Ativo / Estativo), Causação e classes verbais (39 livros do AT)
 * 3. `locdir`      -> Complementos Espaciais (Direcional × Locativo × Não-espacial)
 * 4. `participles` -> Particípios, categoria verbal/nominal (pdp) e ordem SV/VS (39 livros do AT)
 * 5. `collo`       -> Análise Colostrucional interativa (6 preposições/padrões espaciais × verbos)
 */

import { formatReference } from '../core/canon.js';
import {
  clearChJensenCache,
  getChJensenVerseBundle,
  getChJensenCollostructions,
  searchChJensenOccurrences,
  buildChJensenAiGroundingText
} from '../formats/chjensen-service.js';

const COLLO_PATTERNS = Object.freeze([
  { code: '', label: 'Todos' },
  { code: 'final_h', label: '־ָה (He dir.)' },
  { code: '>L', label: 'אֶל (para)' },
  { code: 'B', label: 'בְּ (em)' },
  { code: 'L', label: 'לְ (a/para)' },
  { code: 'MN', label: 'מִן (de)' },
  { code: '<L', label: 'עַל (sobre)' }
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureChJensenPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-chjensen-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-chjensen-styles';
  st.textContent = `
    .mac-chj-subtabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mac-chj-clause {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid #db2777;
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mac-chj-heb {
      direction: rtl;
      text-align: right;
      font-size: 19px;
      font-weight: 700;
      line-height: 1.55;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-chj-role-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .mac-chj-role-card {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--role-col, #db2777);
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .mac-chj-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--chj-col, #db2777);
      color: #ffffff;
      font-size: 10.4px;
      font-weight: 800;
      line-height: 1.5;
      white-space: nowrap;
    }
    .mac-chj-flag-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      font-size: 11.2px;
    }
    .mac-chj-flag {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 7px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-weight: 700;
    }
    .mac-chj-flag.is-yes {
      border-color: rgba(5, 150, 105, 0.45);
      background: rgba(5, 150, 105, 0.1);
      color: #047857;
    }
    .mac-chj-flag.is-neg {
      border-color: rgba(147, 51, 234, 0.45);
      background: rgba(147, 51, 234, 0.1);
      color: #7e22ce;
    }
    .mac-chj-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 8px;
    }
    .mac-chj-item {
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-top: 3px solid var(--chj-col, #db2777);
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .mac-chj-collo-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .mac-chj-collo-table th,
    .mac-chj-collo-table td {
      padding: 6px 7px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      text-align: left;
      vertical-align: middle;
    }
    .mac-chj-collo-table th {
      font-size: 10.6px;
      text-transform: uppercase;
      color: var(--text-muted, #5a616a);
      background: var(--bg-app, #f5f1e8);
      position: sticky;
      top: 0;
    }
    .mac-chj-input {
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
    .mac-chj-input:focus {
      outline: none;
      border-color: #db2777;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia Papéis Cognitivos (C. H. Jensen) no painel Texto Original.
 */
export function createChJensenPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureChJensenPanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    subTab: 'roles', // 'roles' | 'aktionsart' | 'locdir' | 'participles' | 'collo'
    loading: false,
    error: '',
    bundle: null,
    occState: { label: '', loading: false, items: null },
    colloPattern: '',
    colloQuery: '',
    colloLoading: false,
    colloItems: null
  };

  let loadSeq = 0;

  function chooseBestDefaultSubTab(bnd) {
    if (!bnd) return 'roles';
    if (bnd.clauses.length || bnd.roles.length) return 'roles';
    if (bnd.aktionsart.length) return 'aktionsart';
    if (bnd.locDir.length) return 'locdir';
    if (bnd.participles.length) return 'participles';
    return 'roles';
  }

  async function loadCollostructions() {
    state.colloLoading = true;
    onRender();
    try {
      const items = await getChJensenCollostructions({
        patternCode: state.colloPattern,
        query: state.colloQuery,
        limit: 90
      });
      state.colloItems = items;
    } catch (err) {
      state.colloItems = [];
    } finally {
      state.colloLoading = false;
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

    const validSubTabs = new Set(['roles', 'aktionsart', 'locdir', 'participles', 'collo']);
    const explicitSub = validSubTabs.has(initialSubTab) ? initialSubTab : '';

    onScopeChange({
      viewBook: state.viewBook,
      viewChapter: state.viewChapter,
      viewVerse: state.viewVerse
    });

    state.loading = true;
    state.error = '';
    if (!preserveSelection) {
      state.occState = { label: '', loading: false, items: null };
    }
    onRender();

    try {
      const res = await getChJensenVerseBundle(
        state.viewBook,
        state.viewChapter,
        state.viewVerse
      );
      if (seq !== loadSeq) return;
      state.bundle = res;
      if (explicitSub) {
        state.subTab = explicitSub;
      } else if (!preserveSelection) {
        state.subTab = chooseBestDefaultSubTab(res);
      }
      if (state.subTab === 'collo' && !Array.isArray(state.colloItems)) {
        state.loading = false;
        await loadCollostructions();
        return;
      }
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar semantic_roles_bh.db.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearChJensenCache();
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
      const items = await searchChJensenOccurrences({ ...filter, limit: 90 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildChJensenAiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    if (!bnd || !bnd.available) return 'C. H. Jensen • Papéis Cognitivos AT';
    const parts = [];
    if (bnd.roles.length) parts.push(`${bnd.roles.length} papel(is)`);
    if (bnd.aktionsart.length) parts.push(`${bnd.aktionsart.length} Aktionsart`);
    if (bnd.locDir.length) parts.push(`${bnd.locDir.length} Loc/Dir`);
    if (bnd.participles.length) parts.push(`${bnd.participles.length} particípio(s)`);
    return `C. H. Jensen • ${parts.length ? parts.join(' • ') : 'Papéis Cognitivos & Aktionsart AT'}`;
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
          <span class="mac-card-title">Ocorrências em C. H. Jensen: ${escapeHtml(state.occState.label)}</span>
          <button type="button" class="mac-btn mac-btn--sm" id="chj-close-occ">&times;</button>
        </div>
        ${state.occState.loading
          ? '<div style="color:var(--text-muted);">Consultando semantic_roles_bh.db...</div>'
          : (state.occState.items && state.occState.items.length
              ? `<div class="mac-occ-list">${state.occState.items.map((it) => `
                  <button type="button" class="mac-occ-item" data-chj-jump="${it.book}:${it.chapter}:${it.verse}">
                    <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.textHeb)}${it.gloss ? ` ("${escapeHtml(it.gloss)}")` : ''}</span>
                    <span style="color:var(--text-muted);font-size:11.2px;">${escapeHtml(it.tagPt)}</span>
                  </button>
                `).join('')}</div>`
              : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada.</div>')}
      </section>
    `;
  }

  function buildRolesSubTabHtml(bnd) {
    if (!bnd.clauses.length && !bnd.roles.length) {
      return `
        <div class="mac-card">
          <div class="mac-card-title">Hierarquia de Papéis Cognitivos sem anotação em ${escapeHtml(bnd.refPt)}</div>
          <div style="color:var(--text-muted);">
            O estudo detalhado de <strong>Volição, Instigação, Afetação e Hierarquia de Papéis Cognitivos</strong> (936 orações e 1.894 participantes) concentra-se no Código de Santidade (<strong>Levítico 17–26</strong>). Nos demais livros do AT, use as abas <strong>Aktionsart</strong>, <strong>Locativo/Direcional</strong>, <strong>Particípios</strong> e <strong>Colostruções</strong> acima.
          </div>
          <div class="mac-btn-row">
            <span style="font-size:11.4px;font-weight:700;color:var(--text-muted);">Explorar amostras:</span>
            <button type="button" class="mac-btn mac-btn--sm mac-btn--primary" data-chj-jump="3:17:1">Lv 17:1</button>
            <button type="button" class="mac-btn mac-btn--sm" data-chj-jump="3:17:2">Lv 17:2</button>
            <button type="button" class="mac-btn mac-btn--sm" data-chj-jump="3:19:18">Lv 19:18</button>
            <button type="button" class="mac-btn mac-btn--sm" data-chj-jump="3:20:2">Lv 20:2</button>
          </div>
        </div>
      `;
    }

    return `
      <div style="font-size:11.4px;color:var(--text-muted);">
        Escala de agentividade de C. H. Jensen: <strong>Agente (5)</strong> &rarr; <strong>Força (4)</strong> &rarr; <strong>Agente Afetado (3)</strong> &rarr; <strong>Instrumento (2)</strong> &rarr; <strong>Frustrativo (1)</strong> &rarr; <strong>Neutro (0)</strong> &rarr; <strong>Paciente Volicional (-1)</strong> &rarr; <strong>Paciente (-2)</strong>.
      </div>
      <div style="display:flex;flex-direction:column;gap:9px;">
        ${bnd.clauses.map((cl) => `
          <article class="mac-chj-clause">
            <div class="mac-card-head">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="mac-chj-badge">Oração #${cl.clauseIdx}</span>
                ${cl.predicateHeb ? `<strong style="font-size:15px;">${escapeHtml(cl.predicateHeb)}</strong>` : ''}
                ${cl.verbStemPt ? `<span class="mac-chj-badge" style="--chj-col:#475569;">${escapeHtml(cl.verbStemPt)}</span>` : ''}
                ${cl.predicateGlossCombined ? `<span style="font-size:12px;color:var(--text-muted);">"${escapeHtml(cl.predicateGlossCombined)}"</span>` : ''}
              </div>
              <span style="font-size:10.8px;color:var(--text-muted);font-weight:700;">Nó ${cl.clauseNode}</span>
            </div>
            ${cl.clauseText ? `<div class="mac-chj-heb">${escapeHtml(cl.clauseText)}</div>` : ''}
            ${cl.roles.length ? `
              <div class="mac-chj-role-list">
                ${cl.roles.map((rl) => `
                  <div class="mac-chj-role-card" style="--role-col:${escapeHtml(rl.roleColor)};">
                    <div class="mac-card-head">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="mac-chj-badge" style="--chj-col:${escapeHtml(rl.roleColor)};border:none;cursor:pointer;"
                          data-chj-occ-role="${escapeHtml(rl.roleFinal)}"
                          title="Buscar outras ocorrências de ${escapeHtml(rl.roleFinalPt)} em Levítico 17–26">
                          ${escapeHtml(rl.roleFinalPt)} (nível ${rl.rank})
                        </button>
                        ${rl.macroSlotPt ? `<span style="font-size:11.6px;font-weight:700;color:var(--text-muted);">${escapeHtml(rl.macroSlotPt)}</span>` : ''}
                        ${rl.phraseFuncPt ? `<span style="font-size:11.2px;color:var(--text-muted);">• ${escapeHtml(rl.phraseFuncPt)}</span>` : ''}
                      </div>
                      <span class="mac-chj-heb" style="font-size:17px;">${escapeHtml(rl.surfaceHeb)}</span>
                    </div>
                    ${rl.glossCombined ? `<div style="font-size:12px;color:var(--text-muted);">Glosa: <strong>${escapeHtml(rl.glossCombined)}</strong></div>` : ''}
                    <div class="mac-chj-flag-row">
                      <span class="mac-chj-flag${rl.volition === 'y' ? ' is-yes' : ''}">Volição: ${escapeHtml(rl.volitionPt)}</span>
                      <span class="mac-chj-flag${rl.instigation === 'y' ? ' is-yes' : ''}">Instigação: ${escapeHtml(rl.instigationPt)}</span>
                      <span class="mac-chj-flag${rl.affectedness === 'y' ? ' is-yes' : ''}">Afetação: ${escapeHtml(rl.affectednessPt)}</span>
                      ${rl.isNegated ? '<span class="mac-chj-flag is-neg">Oração Negada</span>' : ''}
                    </div>
                    ${rl.roleDescPt ? `<div style="font-size:11.2px;color:var(--text-muted);">${escapeHtml(rl.roleDescPt)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : '<div style="font-size:12px;color:var(--text-muted);">Oração registrada sem participantes ranqueados.</div>'}
            ${cl.comment ? `<div style="font-size:11.8px;color:#9d174d;background:rgba(219,39,119,0.08);padding:6px 8px;border-radius:6px;"><strong>Nota de C. H. Jensen:</strong> ${escapeHtml(cl.comment)}</div>` : ''}
          </article>
        `).join('')}
      </div>
    `;
  }

  function buildAktionsartSubTabHtml(bnd) {
    const list = bnd.aktionsart || [];
    if (!list.length) {
      return `<div class="mac-card">Nenhum verbo anotado com Aktionsart (Dinamicidade/Causação) em ${escapeHtml(bnd.refPt)}.</div>`;
    }

    return `
      <div style="font-size:11.4px;color:var(--text-muted);">
        Anotação verbal em todo o Antigo Testamento: <strong>Ativo (Dinâmico)</strong> vs. <strong>Estativo</strong> (<code>dyna.tf</code>) e marcação de <strong>Causação</strong> (<code>caus.tf</code>).
      </div>
      <div class="mac-chj-grid">
        ${list.map((ak) => `
          <article class="mac-chj-item" style="--chj-col:${escapeHtml(ak.dynaColor)};">
            <div class="mac-card-head">
              <span class="mac-chj-heb" style="font-size:20px;">${escapeHtml(ak.surfaceHeb)}</span>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                ${ak.dyna ? `<span class="mac-chj-badge" style="--chj-col:${escapeHtml(ak.dynaColor)};">${escapeHtml(ak.dynaPt)}</span>` : ''}
                ${ak.isCausative ? '<span class="mac-chj-badge" style="--chj-col:#db2777;">Causativo</span>' : ''}
              </div>
            </div>
            <div style="font-size:12.4px;">
              <strong>${escapeHtml(ak.lemmaHeb || ak.lexEtcbc)}</strong>
              ${ak.glossCombined ? ` — "${escapeHtml(ak.glossCombined)}"` : ''}
            </div>
            <div style="font-size:11.6px;color:var(--text-muted);">
              ${[ak.verbStemPt, ak.verbTensePt, ak.semanticClassPt ? `Classe: ${ak.semanticClassPt}` : ''].filter(Boolean).join(' • ')}
            </div>
            ${ak.comment ? `<div style="font-size:11.2px;color:#9d174d;">${escapeHtml(ak.comment)}</div>` : ''}
            <div class="mac-btn-row" style="margin-top:2px;">
              ${ak.lexEtcbc ? `<button type="button" class="mac-btn mac-btn--sm" data-chj-occ-ak="${escapeHtml(ak.lexEtcbc)}" data-chj-occ-lbl="${escapeHtml(ak.lemmaHeb || ak.lexEtcbc)}">Ocorrências (${escapeHtml(ak.lemmaHeb || ak.lexEtcbc)})</button>` : ''}
              ${ak.lemmaHeb && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--sm" data-chj-dict="${escapeHtml(ak.lemmaHeb)}">Dicionário</button>` : ''}
            </div>
          </article>
        `).join('')}
      </div>
    `;
  }

  function buildLocDirSubTabHtml(bnd) {
    const list = bnd.locDir || [];
    if (!list.length) {
      return `<div class="mac-card">Nenhum complemento espacial (Locativo/Direcional) anotado em ${escapeHtml(bnd.refPt)}.</div>`;
    }

    return `
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${list.map((ld) => `
          <article class="mac-chj-clause" style="border-left-color:${escapeHtml(ld.cmplFuncColor)};">
            <div class="mac-card-head">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="mac-chj-badge" style="--chj-col:${escapeHtml(ld.cmplFuncColor)};">${escapeHtml(ld.cmplFuncPt)}</span>
                <span class="mac-chj-badge" style="--chj-col:#475569;">${escapeHtml(ld.cmplTypePt)}</span>
              </div>
              <span style="font-size:11.4px;color:var(--text-muted);font-weight:700;">Verbo: ${escapeHtml(ld.verbLex)}${ld.verbGlossCombined ? ` ("${escapeHtml(ld.verbGlossCombined)}")` : ''}</span>
            </div>
            <div class="mac-chj-heb" style="font-size:18px;">${escapeHtml(ld.phraseHeb)}</div>
            ${ld.phraseGlossCombined ? `<div style="font-size:12px;color:var(--text-muted);">Glosa do sintagma: <strong>${escapeHtml(ld.phraseGlossCombined)}</strong></div>` : ''}
            ${ld.clauseText ? `<div style="font-size:12.6px;direction:rtl;text-align:right;color:var(--text-muted);border-top:1px dashed var(--border);padding-top:5px;">${escapeHtml(ld.clauseText)}</div>` : ''}
            <div class="mac-btn-row">
              ${ld.verbLex ? `<button type="button" class="mac-btn mac-btn--sm" data-chj-occ-loc-verb="${escapeHtml(ld.verbLex)}">Outros complementos de ${escapeHtml(ld.verbLex)}</button>` : ''}
            </div>
          </article>
        `).join('')}
      </div>
    `;
  }

  function buildParticiplesSubTabHtml(bnd) {
    const list = bnd.participles || [];
    if (!list.length) {
      return `<div class="mac-card">Nenhum particípio anotado em ${escapeHtml(bnd.refPt)}.</div>`;
    }

    return `
      <div class="mac-chj-grid">
        ${list.map((pt) => `
          <article class="mac-chj-item" style="--chj-col:#7c3aed;">
            <div class="mac-card-head">
              <span class="mac-chj-heb" style="font-size:20px;">${escapeHtml(pt.surfaceHeb)}</span>
              <span class="mac-chj-badge" style="--chj-col:#7c3aed;">${escapeHtml(pt.pdpPt)}</span>
            </div>
            <div style="font-size:12.4px;">
              <strong>${escapeHtml(pt.lemmaHeb || pt.lexEtcbc)}</strong>
              ${pt.glossCombined ? ` — "${escapeHtml(pt.glossCombined)}"` : ''}
            </div>
            <div class="mac-kv-grid" style="grid-template-columns:repeat(auto-fit, minmax(120px, 1fr));">
              <div class="mac-kv"><span class="mac-kv-k">Tronco / Forma</span><span class="mac-kv-v">${escapeHtml(`${pt.stemPt} • ${pt.tensePt}`)}</span></div>
              <div class="mac-kv"><span class="mac-kv-k">Função Sintática</span><span class="mac-kv-v">${escapeHtml(pt.funcPt || '—')}</span></div>
              <div class="mac-kv"><span class="mac-kv-k">Ordem Verbal</span><span class="mac-kv-v">${escapeHtml(pt.wordOrderPt)}</span></div>
              ${pt.pred ? `<div class="mac-kv"><span class="mac-kv-k">Verbo Auxiliar</span><span class="mac-kv-v">${escapeHtml(pt.pred)}</span></div>` : ''}
            </div>
            <div class="mac-btn-row">
              ${pt.lexEtcbc ? `<button type="button" class="mac-btn mac-btn--sm" data-chj-occ-ptc="${escapeHtml(pt.lexEtcbc)}" data-chj-occ-lbl="${escapeHtml(pt.lemmaHeb || pt.lexEtcbc)}">Outros particípios (${escapeHtml(pt.lemmaHeb || pt.lexEtcbc)})</button>` : ''}
              ${pt.lemmaHeb && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--sm" data-chj-dict="${escapeHtml(pt.lemmaHeb)}">Dicionário</button>` : ''}
            </div>
          </article>
        `).join('')}
      </div>
    `;
  }

  function buildColloSubTabHtml() {
    const items = Array.isArray(state.colloItems) ? state.colloItems : [];
    return `
      <section class="mac-card">
        <div class="mac-card-title">Análise Colostrucional (Verbos × Preposições Espaciais)</div>
        <div style="font-size:11.5px;color:var(--text-muted);">
          Mede a força estatística de associação (<em>Reliance</em>, <em>Attraction</em>, <em>Odds Ratio</em> e <em>p-value</em>) entre verbos hebraicos e padrões espaciais no AT.
        </div>
        <div class="mac-btn-row">
          ${COLLO_PATTERNS.map((p) => `
            <button type="button"
              class="mac-btn mac-btn--sm${state.colloPattern === p.code ? ' mac-btn--primary' : ''}"
              data-chj-collo-pat="${escapeHtml(p.code)}">
              ${escapeHtml(p.label)}
            </button>
          `).join('')}
        </div>
        <div class="mac-btn-row">
          <input type="text"
            class="mac-chj-input"
            id="chj-collo-input"
            value="${escapeHtml(state.colloQuery)}"
            placeholder="Filtrar verbo hebraico ou sentido (ex.: בוא, flee, descend)..." />
          <button type="button" class="mac-btn mac-btn--primary mac-btn--sm" id="chj-collo-search">Filtrar</button>
        </div>
      </section>

      ${state.colloLoading
        ? '<div class="mac-card" style="text-align:center;">Consultando tabela colostrucional...</div>'
        : (items.length
            ? `
              <div class="mac-card" style="padding:0;overflow:hidden;">
                <div style="max-height:330px;overflow:auto;">
                  <table class="mac-chj-collo-table">
                    <thead>
                      <tr>
                        <th>Padrão</th>
                        <th>Verbo</th>
                        <th>Freq.</th>
                        <th>Reliance</th>
                        <th>Odds Ratio</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${items.map((it) => `
                        <tr>
                          <td><strong style="direction:rtl;display:inline-block;">${escapeHtml(it.patternHeb)}</strong></td>
                          <td>
                            <strong style="font-size:15px;">${escapeHtml(it.verbHeb)}</strong>
                            ${it.verbGlossDisplay ? `<div style="font-size:11px;color:var(--text-muted);">${escapeHtml(it.verbGlossDisplay)}</div>` : ''}
                          </td>
                          <td>${it.freqPattern}/${it.freqCorpus}</td>
                          <td><strong>${it.reliance.toFixed(1).replace('.', ',')}%</strong></td>
                          <td>${escapeHtml(it.oddsRatioLabel)}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            `
            : '<div class="mac-card" style="color:var(--text-muted);">Nenhum par colostrucional encontrado para este filtro.</div>')}
    `;
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando C. H. Jensen (Papéis Cognitivos AT) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar Papéis Cognitivos</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>semantic_roles_bh.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#db2777';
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

    let innerHtml = '';
    if (state.subTab === 'aktionsart') innerHtml = buildAktionsartSubTabHtml(bnd);
    else if (state.subTab === 'locdir') innerHtml = buildLocDirSubTabHtml(bnd);
    else if (state.subTab === 'participles') innerHtml = buildParticiplesSubTabHtml(bnd);
    else if (state.subTab === 'collo') innerHtml = buildColloSubTabHtml();
    else innerHtml = buildRolesSubTabHtml(bnd);

    return `
      ${bannerHtml}
      <div class="mac-chj-subtabs">
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'roles' ? ' mac-btn--primary' : ''}" data-chj-subtab="roles">
          Papéis (${bnd.roles.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'aktionsart' ? ' mac-btn--primary' : ''}" data-chj-subtab="aktionsart">
          Aktionsart (${bnd.aktionsart.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'locdir' ? ' mac-btn--primary' : ''}" data-chj-subtab="locdir">
          Loc/Dir (${bnd.locDir.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'participles' ? ' mac-btn--primary' : ''}" data-chj-subtab="participles">
          Particípios (${bnd.participles.length})
        </button>
        <button type="button" class="mac-btn mac-btn--sm${state.subTab === 'collo' ? ' mac-btn--primary' : ''}" data-chj-subtab="collo">
          Colostruções
        </button>
      </div>
      ${innerHtml}
      ${buildOccurrencesBoxHtml()}
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-chj-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-chj-subtab') || 'roles';
        if (next === state.subTab) return;
        state.subTab = next;
        if (next === 'collo' && !Array.isArray(state.colloItems)) {
          loadCollostructions();
          return;
        }
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-chj-collo-pat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.colloPattern = btn.getAttribute('data-chj-collo-pat') || '';
        loadCollostructions();
      });
    });

    const colloInput = rootEl.querySelector('#chj-collo-input');
    const submitCollo = () => {
      if (colloInput) state.colloQuery = colloInput.value.trim();
      loadCollostructions();
    };
    rootEl.querySelector('#chj-collo-search')?.addEventListener('click', submitCollo);
    colloInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitCollo();
      }
    });

    rootEl.querySelectorAll('[data-chj-occ-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rf = btn.getAttribute('data-chj-occ-role') || '';
        if (rf) loadOccurrences({ kind: 'role', roleFinal: rf }, `Papel ${rf}`);
      });
    });

    rootEl.querySelectorAll('[data-chj-occ-ak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lx = btn.getAttribute('data-chj-occ-ak') || '';
        const lbl = btn.getAttribute('data-chj-occ-lbl') || lx;
        if (lx) loadOccurrences({ kind: 'aktionsart', lexEtcbc: lx }, `Aktionsart de ${lbl}`);
      });
    });

    rootEl.querySelectorAll('[data-chj-occ-loc-verb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lx = btn.getAttribute('data-chj-occ-loc-verb') || '';
        if (lx) loadOccurrences({ kind: 'locdir', lexEtcbc: lx }, `Complementos de ${lx}`);
      });
    });

    rootEl.querySelectorAll('[data-chj-occ-ptc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lx = btn.getAttribute('data-chj-occ-ptc') || '';
        const lbl = btn.getAttribute('data-chj-occ-lbl') || lx;
        if (lx) loadOccurrences({ kind: 'participle', lexEtcbc: lx }, `Particípios de ${lbl}`);
      });
    });

    rootEl.querySelector('#chj-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-chj-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-chj-dict') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: '', originVerse: Number(verse) || 1 });
      });
    });

    rootEl.querySelectorAll('[data-chj-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-chj-jump') || '').split(':').map(Number);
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

// FIM chjensen-panel-view.js
