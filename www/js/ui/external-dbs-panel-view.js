/**
 * Visualizador Modular de Fontes / Escolas Externas Independentes por Autor (v11 — Grupo A completo + Grupo B completo + Grupo D: Sistema Sacrificial Bíblico)
 * acoplado ao Painel "Texto Original" (`macula-verse-panel.js`).
 *
 * Regras de isolamento:
 * - Cada projeto é exibido em sua própria guia de Fonte/Autor com autoria e licença explícitas.
 * - NUNCA mistura tokens, notas ou resultados entre Clear-Bible, CenterBLC (LXX/N1904), STEPBible, ETCBC, BibCrit, OpenText, Open Scriptures, C. H. Jensen e Sistema Sacrificial Bíblico.
 * - Visualizadores dedicados ativos neste estágio:
 *   1. `centerblc_lxx`                 -> Septuaginta Rahlfs 1935 (CenterBLC — AT Grego + recensões paralelas).
 *   2. `stepbible_data`                -> STEPBible (Tyndale House — TAHOT/TAGNT, TBESH/TBESG Strong+ e TIPNR).
 *   3. `etcbc_peshitta`                -> Peshitta Siríaca (ETCBC — AT Siríaco + transcrição consonantal + tradução PT-BR sob demanda).
 *   4. `bibcrit`                       -> BibCrit (Jossifresben — Colação Crítica comparada entre testemunhas + tradução PT-BR sob demanda).
 *   5. `etcbc_bhsa`                    -> BHSA (ETCBC — Sintaxe discursiva do AT: orações, domínios N/D/Q e funções de sintagmas).
 *   6. `opentext_nt`                   -> OpenText.org (McMaster — Análise Sistêmico-Funcional do NT em 3 níveis + Louw-Nida).
 *   7. `openscriptures_hebrew_lexicon` -> Open Scriptures (BDB Raízes AT — Léxico BDB, árvore de raízes, Strong e tradução PT-BR sob demanda).
 *   8. `chjensen_semantic_roles`       -> C. H. Jensen (Papéis Cognitivos AT — Hierarquia de Papéis, Aktionsart, Loc/Dir, Particípios e Colostruções).
 *   9. `centerblc_n1904`               -> CenterBLC / ETCBC (Nestle 1904 TF — Interlinear com glosas PT-BR nativas BOL, Orações/Sintagmas e Sinopse de Kurt Aland).
 *  10. `biblical_sacrifices`           -> Sistema Sacrificial Bíblico (Prescrições, Relatos, 5 Períodos, Calculadora, Mishná aberta e Zooarqueologia/AOP).
 * - O projeto restante do Bloco 30 (`nuberea_unified_grammar`) exibe um cartão de metadados validados até a ativação
 *   de seu visualizador dedicado.
 */

import { formatReference } from '../core/canon.js';
import {
  getCenterBlcLxxVerseBundle,
  searchCenterBlcLxxOccurrences,
  buildCenterBlcLxxAiGroundingText
} from '../formats/external-dbs-service.js';
import {
  ensureStepBiblePanelStyles,
  createStepBiblePanelController
} from './stepbible-panel-view.js';
import {
  ensurePeshittaPanelStyles,
  createPeshittaPanelController
} from './peshitta-panel-view.js';
import {
  ensureBibCritPanelStyles,
  createBibCritPanelController
} from './bibcrit-panel-view.js';
import {
  ensureBhsaPanelStyles,
  createBhsaPanelController
} from './bhsa-panel-view.js';
import {
  ensureOpenTextPanelStyles,
  createOpenTextPanelController
} from './opentext-panel-view.js';
import {
  ensureHebrewLexiconPanelStyles,
  createHebrewLexiconPanelController
} from './hebrew-lexicon-panel-view.js';
import {
  ensureChJensenPanelStyles,
  createChJensenPanelController
} from './chjensen-panel-view.js';
import {
  ensureCenterBlcN1904PanelStyles,
  createCenterBlcN1904PanelController
} from './centerblc-n1904-panel-view.js';
import {
  ensureSacrificesPanelStyles,
  createSacrificesPanelController
} from './sacrifices-panel-view.js';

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

function formatFileSizeMb(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (!n) return '';
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function ensureExternalDbsPanelStyles() {
  if (typeof document === 'undefined') return;
  ensureStepBiblePanelStyles();
  ensurePeshittaPanelStyles();
  ensureBibCritPanelStyles();
  ensureBhsaPanelStyles();
  ensureOpenTextPanelStyles();
  ensureHebrewLexiconPanelStyles();
  ensureChJensenPanelStyles();
  ensureCenterBlcN1904PanelStyles();
  ensureSacrificesPanelStyles();
  if (document.getElementById('macula-external-dbs-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-external-dbs-styles';
  st.textContent = `
    /* Barra seletora de Fonte / Escola por Autor no topo do painel Texto Original */
    .mac-src-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      overflow-x: auto;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      flex-shrink: 0;
    }
    .mac-src-bar-lbl {
      font-size: 10.8px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #5a616a);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mac-src-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 29px;
      padding: 3px 10px;
      border-radius: 999px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mac-src-pill.is-active {
      background: var(--src-col, var(--accent, #274c77));
      border-color: var(--src-col, var(--accent, #274c77));
      color: #ffffff;
    }
    .mac-src-pill-tag {
      font-size: 9.8px;
      font-weight: 800;
      padding: 1px 5px;
      border-radius: 999px;
      background: rgba(31, 35, 40, 0.08);
      color: var(--text-muted, #5a616a);
    }
    .mac-src-pill.is-active .mac-src-pill-tag {
      background: rgba(255, 255, 255, 0.24);
      color: #ffffff;
    }

    /* Faixa de atribuição de autoria e licença da fonte ativa */
    .mac-ext-banner {
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--src-col, #0284c7);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      line-height: 1.42;
    }
    .mac-ext-banner-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-ext-banner-title {
      font-size: 13.4px;
      font-weight: 800;
      color: var(--src-col, #0284c7);
    }
    .mac-ext-banner-meta {
      font-size: 11.2px;
      color: var(--text-muted, #5a616a);
    }
    .mac-lxx-fulltext {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      font-size: 18px;
      line-height: 1.65;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-ext-vjump-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 4px;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Monta o HTML da barra superior de troca de Fonte / Escola por Autor.
 */
export function buildSourceSwitcherBarHtml({
  activeSourceId = 'clear_bible',
  hasClearBible = true,
  isNT = false,
  externalDbs = []
} = {}) {
  const list = Array.isArray(externalDbs) ? externalDbs : [];
  if (!list.length) return '';

  const clearLabel = isNT ? 'Clear-Bible (NT)' : 'Clear-Bible (AT)';
  const clearTag = isNT ? 'SBL/N1904' : 'WLC';

  return `
    <div class="mac-src-bar" role="tablist" aria-label="Fontes e Escolas por Autor">
      <span class="mac-src-bar-lbl">Fonte:</span>
      <button type="button"
        class="mac-src-pill${activeSourceId === 'clear_bible' ? ' is-active' : ''}"
        style="--src-col:var(--accent, #274c77);"
        data-mac-source-id="clear_bible"
        title="Base Clear-Bible (macula_bible.db)">
        <span>${escapeHtml(clearLabel)}</span>
        <span class="mac-src-pill-tag">${hasClearBible ? clearTag : 'Ausente'}</span>
      </button>
      ${list.map((db) => {
        const isAct = activeSourceId === db.projectId;
        const col = db.accentColor || '#0284c7';
        const tip = `${db.displayName} — Autor: ${db.author}${db.license ? ` (${db.license})` : ''}`;
        return `
          <button type="button"
            class="mac-src-pill${isAct ? ' is-active' : ''}"
            style="--src-col:${escapeHtml(col)};"
            data-mac-source-id="${escapeHtml(db.projectId)}"
            title="${escapeHtml(tip)}">
            <span>${escapeHtml(db.shortLabel)}</span>
            <span class="mac-src-pill-tag">${escapeHtml(db.authorShort)}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

/**
 * Cria um controlador de estado isolado para qualquer banco externo exibido
 * dentro do painel Texto Original.
 */
export function createExternalDbPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  const state = {
    projectId: '',
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    recension: '',
    loading: false,
    error: '',
    bundle: null,
    selectedTokenIdx: 0,
    occState: { label: '', loading: false, items: null }
  };

  const stepCtrl = createStepBiblePanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'stepbible_data') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const peshCtrl = createPeshittaPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'etcbc_peshitta') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const bibcritCtrl = createBibCritPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'bibcrit') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onNavigateVerse,
    onClosePanel
  });

  const bhsaCtrl = createBhsaPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'etcbc_bhsa') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const opentextCtrl = createOpenTextPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'opentext_nt') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const hebrewLexCtrl = createHebrewLexiconPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'openscriptures_hebrew_lexicon') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const chjensenCtrl = createChJensenPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'chjensen_semantic_roles') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const n1904Ctrl = createCenterBlcN1904PanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'centerblc_n1904') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  const sacrificesCtrl = createSacrificesPanelController({
    book,
    chapter,
    verse,
    onRender,
    onScopeChange: ({ viewBook, viewChapter, viewVerse }) => {
      if (state.projectId === 'biblical_sacrifices') {
        state.viewBook = viewBook;
        state.viewChapter = viewChapter;
        state.viewVerse = viewVerse;
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel
  });

  let loadSeq = 0;

  async function loadSource(dbInfo, {
    recension = '',
    subTab = '',
    targetBook = null,
    targetChapter = null,
    targetVerse = null,
    preserveSelection = false
  } = {}) {
    if (!dbInfo || !dbInfo.projectId) return;
    const seq = ++loadSeq;
    const sameProject = state.projectId === dbInfo.projectId;

    state.projectId = dbInfo.projectId;
    state.dbInfo = dbInfo;
    if (targetBook !== null) state.viewBook = Number(targetBook) || state.viewBook;
    else if (!sameProject) state.viewBook = Number(book) || 1;
    if (targetChapter !== null) state.viewChapter = Number(targetChapter) || state.viewChapter;
    else if (!sameProject) state.viewChapter = Number(chapter) || 1;
    if (targetVerse !== null) state.viewVerse = Number(targetVerse) || state.viewVerse;
    else if (!sameProject) state.viewVerse = Number(verse) || 1;

    // Delegação isolada para o controlador dedicado do STEPBible (Tyndale House)
    if (dbInfo.projectId === 'stepbible_data') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await stepCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado da Peshitta Siríaca (ETCBC)
    if (dbInfo.projectId === 'etcbc_peshitta') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await peshCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado do BibCrit (Colação Crítica)
    if (dbInfo.projectId === 'bibcrit') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await bibcritCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado do ETCBC BHSA (Discurso AT)
    if (dbInfo.projectId === 'etcbc_bhsa') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await bhsaCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado do OpenText.org (SFL NT)
    if (dbInfo.projectId === 'opentext_nt') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await opentextCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado do Open Scriptures (BDB Raízes AT)
    if (dbInfo.projectId === 'openscriptures_hebrew_lexicon') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await hebrewLexCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado de C. H. Jensen (Papéis Cognitivos AT)
    if (dbInfo.projectId === 'chjensen_semantic_roles') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await chjensenCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado do CenterBLC / Nestle 1904 (TF)
    if (dbInfo.projectId === 'centerblc_n1904') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await n1904Ctrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    // Delegação isolada para o controlador dedicado do Sistema Sacrificial Bíblico
    if (dbInfo.projectId === 'biblical_sacrifices') {
      state.loading = false;
      state.error = '';
      state.bundle = null;
      await sacrificesCtrl.load({
        dbInfo,
        targetBook: state.viewBook,
        targetChapter: state.viewChapter,
        targetVerse: state.viewVerse,
        initialSubTab: subTab,
        preserveSelection
      });
      return;
    }

    const prevIdx = state.selectedTokenIdx;
    if (recension !== undefined && recension !== null) {
      state.recension = String(recension);
    } else if (!sameProject) {
      state.recension = '';
    }

    state.loading = true;
    state.error = '';
    if (!preserveSelection) {
      state.occState = { label: '', loading: false, items: null };
    }
    onRender();

    try {
      if (dbInfo.projectId === 'centerblc_lxx') {
        const res = await getCenterBlcLxxVerseBundle(
          state.viewBook,
          state.viewChapter,
          state.viewVerse,
          { recension: state.recension }
        );
        if (seq !== loadSeq) return;
        state.bundle = res;
        if (res && typeof res.recension === 'string') {
          state.recension = res.recension;
        }
        const tokLen = (res && Array.isArray(res.tokens)) ? res.tokens.length : 0;
        state.selectedTokenIdx = preserveSelection && prevIdx < tokLen ? prevIdx : 0;
      } else {
        if (seq !== loadSeq) return;
        state.bundle = {
          available: true,
          genericPreview: true,
          projectId: dbInfo.projectId,
          dbInfo
        };
        state.selectedTokenIdx = 0;
      }
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar a base externa.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reloadCurrent({ preserveSelection = true } = {}) {
    if (!state.dbInfo) return;
    if (state.projectId === 'stepbible_data') {
      await stepCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'etcbc_peshitta') {
      await peshCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'bibcrit') {
      await bibcritCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'etcbc_bhsa') {
      await bhsaCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'opentext_nt') {
      await opentextCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'openscriptures_hebrew_lexicon') {
      await hebrewLexCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'chjensen_semantic_roles') {
      await chjensenCtrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'centerblc_n1904') {
      await n1904Ctrl.reload({ preserveSelection });
      return;
    }
    if (state.projectId === 'biblical_sacrifices') {
      await sacrificesCtrl.reload({ preserveSelection });
      return;
    }
    await loadSource(state.dbInfo, {
      recension: state.recension,
      targetBook: state.viewBook,
      targetChapter: state.viewChapter,
      targetVerse: state.viewVerse,
      preserveSelection
    });
  }

  async function loadLxxOccurrences(filter, label) {
    state.occState = { label, loading: true, items: [] };
    onRender();
    try {
      const items = await searchCenterBlcLxxOccurrences({ ...filter, limit: 100 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function buildAiGrounding() {
    if (state.projectId === 'stepbible_data') {
      return stepCtrl.buildAiGrounding();
    }
    if (state.projectId === 'etcbc_peshitta') {
      return peshCtrl.buildAiGrounding();
    }
    if (state.projectId === 'bibcrit') {
      return bibcritCtrl.buildAiGrounding();
    }
    if (state.projectId === 'etcbc_bhsa') {
      return bhsaCtrl.buildAiGrounding();
    }
    if (state.projectId === 'opentext_nt') {
      return opentextCtrl.buildAiGrounding();
    }
    if (state.projectId === 'openscriptures_hebrew_lexicon') {
      return hebrewLexCtrl.buildAiGrounding();
    }
    if (state.projectId === 'chjensen_semantic_roles') {
      return chjensenCtrl.buildAiGrounding();
    }
    if (state.projectId === 'centerblc_n1904') {
      return n1904Ctrl.buildAiGrounding();
    }
    if (state.projectId === 'biblical_sacrifices') {
      return sacrificesCtrl.buildAiGrounding();
    }
    if (state.projectId === 'centerblc_lxx') {
      return buildCenterBlcLxxAiGroundingText(
        state.viewBook,
        state.viewChapter,
        state.viewVerse,
        { recension: state.recension }
      );
    }
    return '';
  }

  function getHeaderSubtitle() {
    if (state.projectId === 'stepbible_data') {
      return stepCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'etcbc_peshitta') {
      return peshCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'bibcrit') {
      return bibcritCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'etcbc_bhsa') {
      return bhsaCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'opentext_nt') {
      return opentextCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'openscriptures_hebrew_lexicon') {
      return hebrewLexCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'chjensen_semantic_roles') {
      return chjensenCtrl.getHeaderSubtitle();
    }
    if (state.projectId === 'centerblc_n1904') {
      return n1904Ctrl.getHeaderSubtitle();
    }
    if (state.projectId === 'biblical_sacrifices') {
      return sacrificesCtrl.getHeaderSubtitle();
    }
    const db = state.dbInfo;
    if (!db) return 'Base linguística externa independente';
    if (state.projectId === 'centerblc_lxx' && state.bundle && state.bundle.available) {
      const recPart = state.bundle.recension ? ` • Recensão ${state.bundle.recension}` : '';
      const countPart = state.bundle.tokens && state.bundle.tokens.length
        ? ` • ${state.bundle.tokens.length} palavra(s)`
        : '';
      return `CenterBLC • Septuaginta Rahlfs 1935 (Grego AT${recPart})${countPart}`;
    }
    return `${db.authorShort} • ${db.displayName}`;
  }

  function getActiveRefLabel() {
    if (state.projectId === 'stepbible_data') {
      return stepCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'etcbc_peshitta') {
      return peshCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'bibcrit') {
      return bibcritCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'etcbc_bhsa') {
      return bhsaCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'opentext_nt') {
      return opentextCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'openscriptures_hebrew_lexicon') {
      return hebrewLexCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'chjensen_semantic_roles') {
      return chjensenCtrl.getActiveRefLabel();
    }
    if (state.projectId === 'centerblc_n1904') {
      return n1904Ctrl.getActiveRefLabel();
    }
    if (state.projectId === 'biblical_sacrifices') {
      return sacrificesCtrl.getActiveRefLabel();
    }
    if (state.viewBook >= 1 && state.viewBook <= 66) {
      return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
    }
    if (state.bundle && state.bundle.bookNamePt) {
      return `${state.bundle.bookNamePt} ${state.viewChapter}:${state.viewVerse}`;
    }
    return `${state.viewBook} ${state.viewChapter}:${state.viewVerse}`;
  }

  function buildLxxBodyHtml() {
    const bnd = state.bundle;
    const col = (state.dbInfo && state.dbInfo.accentColor) || '#0284c7';
    const isDeviatedFromOrigin =
      state.viewBook !== (Number(book) || 1) ||
      state.viewChapter !== (Number(chapter) || 1) ||
      state.viewVerse !== (Number(verse) || 1);

    const recBtnsHtml = Array.isArray(bnd.availableRecensions) && bnd.availableRecensions.length > 1
      ? `
        <div class="mac-btn-row" style="margin-top:4px;">
          <span style="font-size:11.4px;font-weight:700;color:var(--text-muted);">Testemunha / Recensão:</span>
          ${bnd.availableRecensions.map((r) => `
            <button type="button"
              class="mac-btn mac-btn--sm${r.recension === bnd.recension ? ' mac-btn--primary' : ''}"
              data-ext-lxx-rec="${escapeHtml(r.recension)}">
              ${escapeHtml(r.namePt || r.code || (r.recension || 'Padrão'))}
            </button>
          `).join('')}
        </div>
      `
      : '';

    const originReturnHtml = isDeviatedFromOrigin
      ? `
        <button type="button" class="mac-btn mac-btn--sm" id="ext-lxx-back-origin">
          Voltar para ${escapeHtml(formatReference(book, chapter, verse))}
        </button>
      `
      : '';

    const bannerHtml = `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head">
          <span class="mac-ext-banner-title">
            ${escapeHtml(bnd.displayName || 'Septuaginta (LXX — Rahlfs 1935)')}
            ${bnd.bookNamePt ? ` • ${escapeHtml(bnd.bookNamePt)} ${state.viewChapter}:${state.viewVerse}` : ''}
          </span>
          ${originReturnHtml}
        </div>
        <div class="mac-ext-banner-meta">
          <strong>Autoria isolada:</strong> ${escapeHtml(bnd.author || 'CenterBLC')}
          ${bnd.license ? ` • <strong>Licença:</strong> ${escapeHtml(bnd.license)}` : ''}
        </div>
        ${recBtnsHtml}
      </div>
    `;

    if (!bnd.bookCovered) {
      return `
        ${bannerHtml}
        <div class="mac-card">
          <div class="mac-card-title">Livro não presente na Septuaginta (AT Grego)</div>
          <div style="color:var(--text-muted);">
            A base <strong>CenterBLC/LXX</strong> cobre exclusivamente os livros do Antigo Testamento e escritos deuterocanônicos da Septuaginta de Rahlfs.
          </div>
        </div>
      `;
    }

    if (!bnd.hasVerse || !bnd.tokens.length) {
      const nearby = Array.isArray(bnd.nearbyVerses) ? bnd.nearbyVerses : [];
      const closest = nearby.filter((vn) => Math.abs(vn - state.viewVerse) <= 5).slice(0, 12);
      const jumpList = closest.length ? closest : nearby.slice(0, 15);
      return `
        ${bannerHtml}
        <div class="mac-card">
          <div class="mac-card-title">Versículo ${state.viewChapter}:${state.viewVerse} não encontrado nesta numeração da LXX</div>
          <div style="color:var(--text-muted);">
            A Septuaginta (Rahlfs) possui diferenças de numeração em relação à Bíblia Hebraica/Portuguesa em livros como Salmos, Êxodo, 1 Reis e Jeremias.
          </div>
          ${jumpList.length ? `
            <div style="font-size:12px;font-weight:700;color:var(--text-main);">Versículos próximos disponíveis em ${escapeHtml(bnd.bookNamePt || bnd.bookName)} ${state.viewChapter} (LXX):</div>
            <div class="mac-ext-vjump-row">
              ${jumpList.map((vn) => `
                <button type="button" class="mac-btn mac-btn--sm" data-ext-lxx-v="${vn}">v. ${vn}</button>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }

    const tokens = bnd.tokens;
    const tok = tokens[state.selectedTokenIdx] || tokens[0];

    let glossFieldLabel = 'Glosa base (EN)';
    let glossFieldValue = tok.glossEn || '—';
    if (tok.glossDisplayMode === 'orig') {
      glossFieldLabel = 'Glosa (Original EN)';
      glossFieldValue = tok.glossEn || '—';
    } else if (tok.glossDisplayMode === 'both' && tok.glossPt) {
      glossFieldLabel = 'Glosa (PT-BR + Original)';
      glossFieldValue = tok.glossSecondary
        ? `${tok.glossDisplay} / ${tok.glossSecondary}`
        : tok.glossDisplay;
    } else if (tok.glossPt) {
      glossFieldLabel = 'Glosa (PT-BR)';
      glossFieldValue = tok.glossDisplay;
    }

    const kvItems = [
      { k: 'Lema grego (LXX)', v: tok.lemma || '—' },
      { k: 'Forma sem diacríticos', v: tok.wordPlain || '—' },
      { k: 'Código Strong', v: tok.strong || '—' },
      { k: 'Morfologia (PT-BR)', v: tok.morphPt || tok.morph || '—' },
      { k: 'Código morfológico', v: tok.morph || '—' },
      { k: glossFieldLabel, v: glossFieldValue }
    ];

    if (tok.translit) {
      kvItems.push({ k: 'Transliteração', v: tok.translit });
    }
    if (tok.freqLex > 0) {
      kvItems.push({ k: 'Frequência na LXX', v: `${formatIntPt(tok.freqLex)}×` });
    }

    const occHtml = state.occState.loading || Array.isArray(state.occState.items)
      ? `
        <div class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências na Septuaginta: ${escapeHtml(state.occState.label)}</span>
            <button type="button" class="mac-btn mac-btn--sm" id="ext-lxx-close-occ">&times;</button>
          </div>
          ${state.occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências em centerblc_lxx.db...</div>'
            : (state.occState.items && state.occState.items.length
                ? `<div class="mac-occ-list">${state.occState.items.map((it) => {
                    const gTxt = it.glossCombined || it.glossDisplay || it.glossEn;
                    const isDeutero = it.book >= 100;
                    return `
                      <button type="button" class="mac-occ-item"
                        data-ext-lxx-jump="${it.book}:${it.chapter}:${it.verse}:${escapeHtml(it.recension || '')}">
                        <span>
                          <strong>${escapeHtml(it.refPt)}</strong>${isDeutero ? ' <em>(LXX)</em>' : ''} • ${escapeHtml(it.surface)}${gTxt ? ` ("${escapeHtml(gTxt)}")` : ''}
                        </span>
                        <span style="color:var(--text-muted);font-size:11.5px;">${escapeHtml(it.morphPt || '')}</span>
                      </button>
                    `;
                  }).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada na Septuaginta.</div>')}
        </div>
      `
      : '';

    return `
      ${bannerHtml}

      ${bnd.textGreek ? `<div class="mac-lxx-fulltext">${escapeHtml(bnd.textGreek)}</div>` : ''}

      <div class="mac-orig-box">
        ${tokens.map((t, idx) => {
          const isSel = idx === state.selectedTokenIdx;
          const gPrimary = t.glossDisplay || t.glossEn;
          const gSecondary = t.glossSecondary || '';
          const tip = t.glossCombined ? `${t.surface} — ${t.glossCombined}` : t.surface;
          return `
            <button type="button"
              class="mac-tok-chip${isSel ? ' is-selected' : ''}"
              data-ext-tok-idx="${idx}"
              title="${escapeHtml(tip)}">
              <span class="mac-tok-surf">${escapeHtml(t.surface)}</span>
              ${gPrimary ? `<span class="mac-tok-gloss">${escapeHtml(gPrimary)}</span>` : ''}
              ${gSecondary ? `<span class="mac-tok-gloss mac-tok-gloss--orig">${escapeHtml(gSecondary)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div style="font-size:11.5px;color:var(--text-muted);">
        Toque em qualquer palavra grega da Septuaginta acima para ver lema, morfologia em português, Strong e ocorrências na LXX.
      </div>

      <section class="mac-card mac-card--accent" style="border-color:${escapeHtml(col)};">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:18px;">${escapeHtml(tok.surface)}</span>
            ${tok.posPt ? `<div style="font-size:12px;color:${escapeHtml(col)};font-weight:700;">${escapeHtml(tok.posPt)}</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Palavra ${state.selectedTokenIdx + 1}/${tokens.length}</span>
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
          ${tok.strong && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-ext-dict="${escapeHtml(tok.strong)}" data-ext-dict-hint="strong">Dicionário (${escapeHtml(tok.strong)})</button>` : ''}
          ${tok.lemma && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn" data-ext-dict="${escapeHtml(tok.lemma)}" data-ext-dict-hint="">Buscar lema (${escapeHtml(tok.lemma)})</button>` : ''}
          ${tok.lemma ? `<button type="button" class="mac-btn" id="ext-lxx-occ-lemma">Ocorrências na LXX (${escapeHtml(tok.lemma)})</button>` : ''}
          ${tok.strong ? `<button type="button" class="mac-btn" id="ext-lxx-occ-strong">Ocorrências ${escapeHtml(tok.strong)} (LXX)</button>` : ''}
        </div>
      </section>

      ${occHtml}
    `;
  }

  function buildGenericPreviewHtml() {
    const db = state.dbInfo || {};
    const col = db.accentColor || '#274c77';
    return `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head">
          <span class="mac-ext-banner-title">${escapeHtml(db.displayName || db.projectId || 'Banco Externo')}</span>
        </div>
        <div class="mac-ext-banner-meta">
          <strong>Autoria isolada:</strong> ${escapeHtml(db.author || 'Projeto externo')}
          ${db.license ? ` • <strong>Licença:</strong> ${escapeHtml(db.license)}` : ''}
        </div>
      </div>
      <div class="mac-card">
        <div class="mac-card-title">Banco detectado e validado em <code>EstudoBiblico/Bancos/${escapeHtml(db.folderName || '')}/</code></div>
        <div style="color:var(--text-muted);">
          ${escapeHtml(db.descriptionPt || 'Este banco independente já foi reconhecido pelo aplicativo.')}
        </div>
        <div class="mac-kv-grid">
          <div class="mac-kv">
            <span class="mac-kv-k">Arquivo</span>
            <span class="mac-kv-v">${escapeHtml(db.fileName || '—')}${db.sizeBytes ? ` (${escapeHtml(formatFileSizeMb(db.sizeBytes))})` : ''}</span>
          </div>
          <div class="mac-kv">
            <span class="mac-kv-k">Registros indexados</span>
            <span class="mac-kv-v">${formatIntPt(db.tokensCount)} tokens • ${formatIntPt(db.versesCount)} versículos</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderBodyHtml() {
    if (state.projectId === 'stepbible_data') {
      return stepCtrl.renderBodyHtml();
    }
    if (state.projectId === 'etcbc_peshitta') {
      return peshCtrl.renderBodyHtml();
    }
    if (state.projectId === 'bibcrit') {
      return bibcritCtrl.renderBodyHtml();
    }
    if (state.projectId === 'etcbc_bhsa') {
      return bhsaCtrl.renderBodyHtml();
    }
    if (state.projectId === 'opentext_nt') {
      return opentextCtrl.renderBodyHtml();
    }
    if (state.projectId === 'openscriptures_hebrew_lexicon') {
      return hebrewLexCtrl.renderBodyHtml();
    }
    if (state.projectId === 'chjensen_semantic_roles') {
      return chjensenCtrl.renderBodyHtml();
    }
    if (state.projectId === 'centerblc_n1904') {
      return n1904Ctrl.renderBodyHtml();
    }
    if (state.projectId === 'biblical_sacrifices') {
      return sacrificesCtrl.renderBodyHtml();
    }
    if (state.loading) {
      return `<div class="mac-card" style="text-align:center;padding:24px;">Consultando ${escapeHtml((state.dbInfo && state.dbInfo.displayName) || 'base externa')} off-line...</div>`;
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar base externa</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    if (!state.bundle) {
      return '<div class="mac-card">Selecione uma fonte acima para consultar.</div>';
    }
    if (state.projectId === 'centerblc_lxx') {
      return buildLxxBodyHtml();
    }
    return buildGenericPreviewHtml();
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    if (state.projectId === 'stepbible_data') {
      stepCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'etcbc_peshitta') {
      peshCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'bibcrit') {
      bibcritCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'etcbc_bhsa') {
      bhsaCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'opentext_nt') {
      opentextCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'openscriptures_hebrew_lexicon') {
      hebrewLexCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'chjensen_semantic_roles') {
      chjensenCtrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'centerblc_n1904') {
      n1904Ctrl.bindEvents(rootEl);
      return;
    }
    if (state.projectId === 'biblical_sacrifices') {
      sacrificesCtrl.bindEvents(rootEl);
      return;
    }

    rootEl.querySelectorAll('[data-ext-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-ext-tok-idx')) || 0;
        state.occState = { label: '', loading: false, items: null };
        onRender();
      });
    });

    rootEl.querySelectorAll('[data-ext-lxx-rec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRec = btn.getAttribute('data-ext-lxx-rec') || '';
        if (nextRec === state.recension) return;
        loadSource(state.dbInfo, {
          recension: nextRec,
          targetBook: state.viewBook,
          targetChapter: state.viewChapter,
          targetVerse: state.viewVerse,
          preserveSelection: false
        });
      });
    });

    rootEl.querySelectorAll('[data-ext-lxx-v]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextV = Number(btn.getAttribute('data-ext-lxx-v')) || 1;
        loadSource(state.dbInfo, {
          recension: state.recension,
          targetBook: state.viewBook,
          targetChapter: state.viewChapter,
          targetVerse: nextV,
          preserveSelection: false
        });
      });
    });

    rootEl.querySelector('#ext-lxx-back-origin')?.addEventListener('click', () => {
      loadSource(state.dbInfo, {
        recension: '',
        targetBook: Number(book) || 1,
        targetChapter: Number(chapter) || 1,
        targetVerse: Number(verse) || 1,
        preserveSelection: false
      });
    });

    rootEl.querySelectorAll('[data-ext-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-ext-dict') || '';
        const hint = btn.getAttribute('data-ext-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: hint, originVerse: Number(verse) || 1 });
      });
    });

    const curTok = (state.bundle && Array.isArray(state.bundle.tokens))
      ? state.bundle.tokens[state.selectedTokenIdx]
      : null;

    rootEl.querySelector('#ext-lxx-occ-lemma')?.addEventListener('click', () => {
      if (curTok && curTok.lemma) {
        loadLxxOccurrences({ lemma: curTok.lemma }, `Lema ${curTok.lemma}`);
      }
    });

    rootEl.querySelector('#ext-lxx-occ-strong')?.addEventListener('click', () => {
      if (curTok && curTok.strong) {
        loadLxxOccurrences({ strong: curTok.strong }, `Strong ${curTok.strong}`);
      }
    });

    rootEl.querySelector('#ext-lxx-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-ext-lxx-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-ext-lxx-jump') || '';
        const [jbStr, jcStr, jvStr, jRec = ''] = raw.split(':');
        const jb = Number(jbStr) || 0;
        const jc = Number(jcStr) || 1;
        const jv = Number(jvStr) || 1;
        if (!jb) return;

        if (jb >= 100 || typeof onNavigateVerse !== 'function') {
          loadSource(state.dbInfo, {
            recension: jRec,
            targetBook: jb,
            targetChapter: jc,
            targetVerse: jv,
            preserveSelection: false
          });
          return;
        }
        onClosePanel();
        onNavigateVerse({ book: jb, chapter: jc, verse: jv });
      });
    });
  }

  return {
    state,
    loadSource,
    reloadCurrent,
    renderBodyHtml,
    bindEvents,
    buildAiGrounding,
    getHeaderSubtitle,
    getActiveRefLabel,
    hasDataForAi() {
      if (state.projectId === 'stepbible_data') {
        return stepCtrl.hasDataForAi();
      }
      if (state.projectId === 'etcbc_peshitta') {
        return peshCtrl.hasDataForAi();
      }
      if (state.projectId === 'bibcrit') {
        return bibcritCtrl.hasDataForAi();
      }
      if (state.projectId === 'etcbc_bhsa') {
        return bhsaCtrl.hasDataForAi();
      }
      if (state.projectId === 'opentext_nt') {
        return opentextCtrl.hasDataForAi();
      }
      if (state.projectId === 'openscriptures_hebrew_lexicon') {
        return hebrewLexCtrl.hasDataForAi();
      }
      if (state.projectId === 'chjensen_semantic_roles') {
        return chjensenCtrl.hasDataForAi();
      }
      if (state.projectId === 'centerblc_n1904') {
        return n1904Ctrl.hasDataForAi();
      }
      if (state.projectId === 'biblical_sacrifices') {
        return sacrificesCtrl.hasDataForAi();
      }
      return Boolean(
        state.projectId === 'centerblc_lxx' &&
        state.bundle &&
        state.bundle.available &&
        Array.isArray(state.bundle.tokens) &&
        state.bundle.tokens.length > 0
      );
    }
  };
}

// FIM external-dbs-panel-view.js
