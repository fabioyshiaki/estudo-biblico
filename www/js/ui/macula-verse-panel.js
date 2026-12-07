/**
 * Painel Linguístico Unificado MACULA (AT + NT — 66 livros, 100% off-line).
 * Reutilizável no Leitor Bíblico (`reader-view.js`), na Mesa Exegética
 * (`exegesis-replica-readers.js`) e na ponte com a IA Gemini (`gemini-studio-modal.js`).
 *
 * Camadas exibidas:
 * 1. Interlinear & Morfologia (WLC Hebraico/Aramaico RTL + SBLGNT/Nestle 1904 Grego LTR,
 *    domínios SDBH/Louw-Nida, adjuntos circunstanciais, sinônimos gregos e busca por sentido).
 * 2. Árvore Sintática Lowfat (blocos hierárquicos indentados com papéis em português).
 * 3. Participantes (correferência `referent`/`subjref`) & Papéis Semânticos (`frame`).
 * 4. Discurso & Crítica (Falantes/Citações aninhadas, Orações Condicionais do NT e SBLGNT × N1904).
 */

import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import {
  getMaculaVerseBundle,
  getMaculaStatus,
  getGreekSynonymsForLemma,
  searchMaculaOccurrences,
  buildMaculaAiGroundingText
} from '../formats/macula-service.js';
import { translateSyntaxRolePt } from '../formats/macula-pt-labels.js';

let activeMaculaPanelClose = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

export function ensureMaculaPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-verse-panel-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-verse-panel-styles';
  st.textContent = `
    /* Selos discretos no Leitor Bíblico */
    .v-macula-bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      margin-left: 5px;
      vertical-align: middle;
    }
    .v-macula-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 10.6px;
      font-weight: 700;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
    }
    .v-macula-pill--spk {
      border-color: var(--spk-col, #2563eb);
      color: var(--spk-col, #2563eb);
      background: var(--bg-surface, #fbf9f4);
    }
    .v-macula-pill--cond {
      border-color: var(--cond-col, #059669);
      color: #ffffff;
      background: var(--cond-col, #059669);
    }
    .v-macula-pill--diff {
      border-color: #d97706;
      color: #b45309;
      background: rgba(217, 119, 6, 0.12);
    }
    .v-macula-pill--open {
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }

    /* Modal do Painel Linguístico MACULA */
    .mac-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1620;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .mac-sheet {
      width: min(760px, 100%);
      max-height: min(90dvh, 840px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 20px 54px rgba(0, 0, 0, 0.42);
    }
    .mac-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 15px 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .mac-title {
      margin: 0;
      font-size: 16.5px;
      font-weight: 800;
      line-height: 1.2;
      color: var(--text-main, #1f2328);
    }
    .mac-sub {
      margin-top: 3px;
      font-size: 12.2px;
      color: var(--text-muted, #5a616a);
    }
    .mac-tabs {
      display: flex;
      gap: 5px;
      padding: 8px 14px;
      overflow-x: auto;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .mac-tab {
      min-height: 33px;
      padding: 4px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mac-tab.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .mac-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 13px 15px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .mac-orig-box {
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      font-size: 20px;
      line-height: 1.85;
      display: flex;
      flex-wrap: wrap;
      gap: 6px 8px;
      align-items: baseline;
    }
    .mac-orig-box.is-rtl {
      direction: rtl;
      text-align: right;
      font-size: 23px;
    }
    .mac-tok-chip {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      padding: 4px 7px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      cursor: pointer;
      line-height: 1.25;
      transition: border-color 0.12s ease, background 0.12s ease;
    }
    .mac-tok-chip.is-selected {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.13));
      box-shadow: 0 0 0 1px var(--accent, #274c77);
    }
    .mac-tok-chip.is-part-hl {
      border-color: #d97706;
      background: rgba(217, 119, 6, 0.16);
    }
    .mac-tok-chip.is-protasis {
      border-bottom: 3px solid #2563eb;
    }
    .mac-tok-chip.is-apodosis {
      border-bottom: 3px solid #059669;
    }
    .mac-tok-surf {
      font-size: 19px;
      font-weight: 700;
    }
    .mac-orig-box.is-rtl .mac-tok-surf {
      font-size: 22px;
    }
    .mac-tok-gloss {
      direction: ltr;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      max-width: 110px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mac-card {
      padding: 12px 13px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 13.2px;
      line-height: 1.48;
    }
    .mac-card--accent {
      border-color: var(--accent, #274c77);
    }
    .mac-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-card-title {
      font-size: 14px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }
    .mac-kv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 7px;
    }
    .mac-kv {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mac-kv-k {
      font-size: 10.6px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--text-muted, #5a616a);
    }
    .mac-kv-v {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .mac-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .mac-btn {
      min-height: 33px;
      padding: 4px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .mac-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .mac-tree-node {
      border-left: 2.5px solid var(--accent, #274c77);
      padding: 4px 0 4px 10px;
      margin: 4px 0 4px 6px;
    }
    .mac-tree-node--clause {
      border-left-color: #059669;
      background: rgba(5, 150, 105, 0.05);
      border-radius: 0 8px 8px 0;
      padding: 6px 8px 6px 10px;
    }
    .mac-tree-lbl {
      font-size: 11.4px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--accent, #274c77);
      margin-bottom: 3px;
    }
    .mac-tree-leaf {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
      margin: 2px 6px 2px 0;
      padding: 3px 7px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #ffffff);
      font-size: 13px;
    }
    .mac-occ-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 230px;
      overflow-y: auto;
    }
    .mac-occ-item {
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .mac-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 10px 15px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Gera os selos compactos MACULA para exibição no final de um versículo no Leitor Bíblico.
 * Só mostra selos de Falante / Condicional / Variante quando existirem no versículo
 * (evitando poluição visual em versículos sem marcadores especiais).
 */
export function buildVerseMaculaBadgeHtml(
  verseNum,
  {
    speakers = [],
    conditionals = [],
    diffKind = '',
    showAlwaysOpen = false
  } = {}
) {
  const pills = [];

  if (Array.isArray(speakers) && speakers.length) {
    const deepest = speakers[speakers.length - 1];
    const trail = speakers.map((s) => s.speakerLabelPt).join(' → ');
    const shortName = deepest.speakerLabelPt.length > 18
      ? `${deepest.speakerLabelPt.slice(0, 16)}…`
      : deepest.speakerLabelPt;
    const nestTag = deepest.nestingLevel > 1 ? ` N${deepest.nestingLevel}` : '';
    const title = `Falante no versículo: ${trail} (toque para abrir análise MACULA)`;
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--spk" ` +
        `style="--spk-col:${escapeHtml(deepest.speakerColor || '#2563eb')};" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="discourse" ` +
        `title="${escapeHtml(title)}">${escapeHtml(shortName)}${nestTag}</button>`
    );
  }

  if (Array.isArray(conditionals) && conditionals.length) {
    const first = conditionals[0];
    const title = `${first.classLabelPt}: ${first.translationHintPt}`;
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--cond" ` +
        `style="--cond-col:${escapeHtml(first.classColor || '#059669')};" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="discourse" ` +
        `title="${escapeHtml(title)}">Se (${escapeHtml(first.classShortPt)})</button>`
    );
  }

  if (diffKind) {
    const title = 'Diferença textual entre SBLGNT e Nestle 1904 neste versículo';
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--diff" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="discourse" ` +
        `title="${escapeHtml(title)}">&Delta; SBL/N1904</button>`
    );
  }

  if (showAlwaysOpen && !pills.length) {
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--open" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="interlinear" ` +
        `title="Abrir análise linguística original MACULA (AT/NT)">Original</button>`
    );
  }

  if (!pills.length) return '';
  return `<span class="v-macula-bar">${pills.join('')}</span>`;
}

function renderLowfatNodeHtml(node, depth = 0) {
  if (!node || typeof node !== 'object') return '';

  if (node.k === 'w') {
    const rolePt = node.r ? translateSyntaxRolePt(node.r) : '';
    return `
      <span class="mac-tree-leaf">
        <strong>${escapeHtml(node.s || '')}</strong>
        ${rolePt ? `<span style="font-size:10.5px;font-weight:800;color:var(--accent);">${escapeHtml(rolePt)}</span>` : ''}
        ${node.g ? `<span style="font-size:11.5px;color:var(--text-muted);">"${escapeHtml(node.g)}"</span>` : ''}
      </span>
    `;
  }

  const children = Array.isArray(node.ch) ? node.ch : [];
  if (!children.length) return '';

  const clsPt = node.c ? translateSyntaxRolePt(node.c) : '';
  const rolePt = node.r ? translateSyntaxRolePt(node.r) : '';
  const isClause = String(node.c || '').toLowerCase() === 'cl'
    || String(node.c || '').toLowerCase() === 'clause'
    || String(node.ru || '').toLowerCase().includes('cl');

  const labelText = [clsPt, rolePt].filter(Boolean).join(' • ') || (depth === 0 ? 'Período / Oração' : 'Sintagma');
  const innerHtml = children.map((ch) => renderLowfatNodeHtml(ch, depth + 1)).join('');

  if (node.k === 'v') {
    return `<div>${innerHtml}</div>`;
  }

  return `
    <div class="mac-tree-node${isClause ? ' mac-tree-node--clause' : ''}">
      <div class="mac-tree-lbl">${escapeHtml(labelText)}${node.t ? ` <span style="opacity:0.7;">(${escapeHtml(node.t)})</span>` : ''}</div>
      <div>${innerHtml}</div>
    </div>
  `;
}

export function closeMaculaVersePanel() {
  if (typeof activeMaculaPanelClose === 'function') {
    const fn = activeMaculaPanelClose;
    activeMaculaPanelClose = null;
    fn();
  }
}

/**
 * Abre o Painel Linguístico MACULA para qualquer versículo dos 66 livros.
 */
export function openMaculaVersePanel({
  book = 1,
  chapter = 1,
  verse = 1,
  initialTab = 'interlinear', // 'interlinear' | 'syntax' | 'participants' | 'discourse'
  onLookupDictionary = null,
  onNavigateVerse = null,
  onAskAiWithGrounding = null,
  onOpenInboxSetup = null
} = {}) {
  closeMaculaVersePanel();
  ensureMaculaPanelStyles();

  const b = Number(book) || 1;
  const c = Number(chapter) || 1;
  const v = Number(verse) || 1;
  const isNT = b >= 40;

  let activeTab = ['interlinear', 'syntax', 'participants', 'discourse'].includes(initialTab)
    ? initialTab
    : 'interlinear';
  let activeEdition = isNT ? 'SBLGNT' : 'WLC';
  let bundle = null;
  let dbStatus = null;
  let loading = true;
  let selectedTokenIdx = 0;
  let highlightedParticipantRef = '';
  let synonymState = { lemma: '', loading: false, data: null };
  let occState = { label: '', loading: false, items: null };
  let destroyed = false;

  const backdrop = document.createElement('div');
  backdrop.id = 'macula-verse-panel-backdrop';
  backdrop.className = 'mac-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Análise MACULA — ${formatReference(b, c, v)}`);
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  document.body.appendChild(backdrop);

  function close() {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activeMaculaPanelClose === close) activeMaculaPanelClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') close();
  }

  activeMaculaPanelClose = close;
  window.addEventListener('keydown', onKeyDown);

  async function loadBundle() {
    loading = true;
    synonymState = { lemma: '', loading: false, data: null };
    occState = { label: '', loading: false, items: null };
    render();

    const [st, res] = await Promise.all([
      getMaculaStatus(),
      getMaculaVerseBundle(b, c, v, { edition: activeEdition })
    ]);
    if (destroyed) return;

    dbStatus = st;
    bundle = res;
    if (bundle && bundle.edition) activeEdition = bundle.edition;
    selectedTokenIdx = 0;
    highlightedParticipantRef = '';
    loading = false;
    render();
  }

  async function loadSynonymsFor(lemma) {
    if (!lemma || destroyed) return;
    synonymState = { lemma, loading: true, data: null };
    render();
    try {
      const data = await getGreekSynonymsForLemma(lemma);
      if (destroyed) return;
      synonymState = { lemma, loading: false, data };
      render();
    } catch (err) {
      if (destroyed) return;
      synonymState = { lemma, loading: false, data: { lemma, groups: [], members: [] } };
      render();
    }
  }

  async function loadOccurrencesFor(filter, label) {
    if (destroyed) return;
    occState = { label, loading: true, items: [] };
    render();
    try {
      const items = await searchMaculaOccurrences({ ...filter, limit: 80 });
      if (destroyed) return;
      occState = { label, loading: false, items };
      render();
    } catch (err) {
      if (destroyed) return;
      occState = { label, loading: false, items: [] };
      render();
    }
  }

  function buildTokensRibbonHtml(tokens) {
    const protSet = new Set();
    const apodSet = new Set();
    if (bundle && Array.isArray(bundle.conditionals)) {
      for (const cond of bundle.conditionals) {
        for (const id of cond.protasisTokenIds || []) protSet.add(id);
        for (const id of cond.apodosisTokenIds || []) apodSet.add(id);
      }
    }

    return `
      <div class="mac-orig-box${bundle && bundle.isRtl ? ' is-rtl' : ''}">
        ${tokens.map((t, idx) => {
          const isSel = idx === selectedTokenIdx;
          const isPartHl = Boolean(
            highlightedParticipantRef &&
            (String(t.participantRef || '').includes(highlightedParticipantRef) ||
              String(t.subjRef || '').includes(highlightedParticipantRef))
          );
          const cls = [
            'mac-tok-chip',
            isSel ? 'is-selected' : '',
            isPartHl ? 'is-part-hl' : '',
            protSet.has(t.id) ? 'is-protasis' : '',
            apodSet.has(t.id) ? 'is-apodosis' : ''
          ].filter(Boolean).join(' ');
          return `
            <button type="button" class="${cls}" data-mac-tok-idx="${idx}">
              <span class="mac-tok-surf">${escapeHtml(t.surface)}</span>
              ${t.glossEn ? `<span class="mac-tok-gloss">${escapeHtml(t.glossEn)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function buildInterlinearTabHtml() {
    const tokens = (bundle && bundle.tokens) || [];
    if (!tokens.length) {
      return '<div class="mac-card">Nenhum token encontrado para este versículo na edição selecionada.</div>';
    }
    const tok = tokens[selectedTokenIdx] || tokens[0];

    const kvItems = [
      { k: 'Lema original', v: tok.lemma || '—' },
      { k: 'Transliteração', v: tok.translit || '—' },
      { k: 'Código Strong', v: tok.strong || tok.strongExt || '—' },
      { k: 'Morfologia (PT-BR)', v: tok.morphPt || tok.morph || '—' },
      { k: 'Glosa base (EN)', v: tok.glossEn || '—' },
      { k: tok.testament === 'NT' ? 'Domínio Louw-Nida' : 'Domínio SDBH', v: tok.domainPt || tok.lnCode || tok.domainCode || '—' }
    ];
    if (tok.senseId) {
      kvItems.push({ k: tok.testament === 'NT' ? 'Sentido Clear' : 'Verbete SDBH', v: tok.senseNum ? `${tok.senseId} (sentido ${tok.senseNum})` : tok.senseId });
    }
    if (tok.adjunctPt) {
      kvItems.push({ k: 'Tipo de Adjunto (NT)', v: tok.adjunctPt });
    }
    if (tok.ketivQere) {
      kvItems.push({ k: 'Ketiv / Qere (AT)', v: tok.ketivQere });
    }
    if (tok.participantRef || tok.subjRef) {
      kvItems.push({ k: 'Referente / Sujeito', v: [tok.participantRef, tok.subjRef].filter(Boolean).join(' • ') });
    }

    const synHtml = synonymState.lemma === tok.lemma && (synonymState.loading || synonymState.data)
      ? `
        <div class="mac-card" style="background:var(--bg-app);">
          <div class="mac-card-title">Sinônimos Gregos de ${escapeHtml(tok.lemma)}</div>
          ${synonymState.loading
            ? '<div style="color:var(--text-muted);">Consultando tabela de sinônimos...</div>'
            : (synonymState.data && synonymState.data.members && synonymState.data.members.length
                ? `<div class="mac-btn-row">${synonymState.data.members.map((m) => `
                    <button type="button" class="mac-btn" data-mac-occ-lemma="${escapeHtml(m.lemma)}">
                      <strong>${escapeHtml(m.lemma)}</strong>
                      <span style="color:var(--text-muted);font-weight:600;">${m.glossEn ? `"${escapeHtml(m.glossEn)}" • ` : ''}${m.ntCount}× NT</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhum grupo de sinônimos cadastrado para este lema.</div>')}
        </div>
      `
      : '';

    const occHtml = occState.loading || Array.isArray(occState.items)
      ? `
        <div class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências: ${escapeHtml(occState.label)}</span>
            <button type="button" class="mac-btn" id="mac-close-occ">&times;</button>
          </div>
          ${occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências no banco MACULA...</div>'
            : (occState.items && occState.items.length
                ? `<div class="mac-occ-list">${occState.items.map((it) => `
                    <button type="button" class="mac-occ-item" data-mac-jump="${it.book}:${it.chapter}:${it.verse}">
                      <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.surface)}${it.glossEn ? ` ("${escapeHtml(it.glossEn)}")` : ''}</span>
                      <span style="color:var(--text-muted);font-size:11.5px;">${escapeHtml(it.morphPt || '')}</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma outra ocorrência encontrada.</div>')}
        </div>
      `
      : '';

    return `
      ${buildTokensRibbonHtml(tokens)}
      ${bundle.conditionals.length ? '<div style="font-size:11.5px;color:var(--text-muted);">Sublinhado azul = Prótase ("se...") • Sublinhado verde = Apódose ("então..."). Toque em qualquer palavra acima.</div>' : '<div style="font-size:11.5px;color:var(--text-muted);">Toque em qualquer palavra/morfema acima para inspecionar gramática, sentido e ocorrências.</div>'}

      <section class="mac-card mac-card--accent">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:18px;">${escapeHtml(tok.surface)}</span>
            ${tok.binyanSummary ? `<div style="font-size:12px;color:var(--accent);font-weight:700;">${escapeHtml(tok.stemOrTensePt)}: ${escapeHtml(tok.binyanSummary)}</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Token ${selectedTokenIdx + 1}/${tokens.length}</span>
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
          ${tok.strong && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-mac-dict="${escapeHtml(tok.strong)}" data-mac-dict-hint="strong">Dicionário (${escapeHtml(tok.strong)})</button>` : ''}
          ${tok.lnCode && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn" data-mac-dict="${escapeHtml(tok.lnCode)}" data-mac-dict-hint="louw">Louw-Nida (${escapeHtml(tok.lnCode)})</button>` : ''}
          ${tok.senseId ? `<button type="button" class="mac-btn" id="mac-btn-occ-sense">Outras passagens (mesmo sentido)</button>` : ''}
          ${tok.lnCode ? `<button type="button" class="mac-btn" id="mac-btn-occ-ln">Ocorrências LN ${escapeHtml(tok.lnCode)}</button>` : ''}
          ${tok.strong ? `<button type="button" class="mac-btn" id="mac-btn-occ-strong">Ocorrências ${escapeHtml(tok.strong)}</button>` : ''}
          ${tok.testament === 'NT' && tok.lemma ? `<button type="button" class="mac-btn" id="mac-btn-synonyms">Sinônimos Gregos</button>` : ''}
        </div>
      </section>

      ${synHtml}
      ${occHtml}
    `;
  }

  function buildSyntaxTabHtml() {
    if (!bundle || !bundle.syntaxTree || !bundle.syntaxTree.root) {
      return `
        <div class="mac-card">
          <div class="mac-card-title">Árvore Sintática Lowfat não disponível neste versículo</div>
          <div style="color:var(--text-muted);">
            Para habilitar árvores sintáticas nos 66 livros, mantenha as pastas <code>WLC/lowfat/</code> e <code>SBLGNT/lowfat/</code> ao compilar <code>macula_bible.db</code> (sem a opção <code>--skip-lowfat</code>).
          </div>
        </div>
      `;
    }
    return `
      <div class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Diagrama de Orações e Sintagmas (${escapeHtml(bundle.edition)})</span>
          <span style="font-size:12px;color:var(--text-muted);font-weight:700;">
            ${bundle.syntaxTree.clauseCount} oração(ões) • profundidade ${bundle.syntaxTree.clauseDepth}
          </span>
        </div>
        <div style="overflow-x:auto;">
          ${renderLowfatNodeHtml(bundle.syntaxTree.root, 0)}
        </div>
      </div>
    `;
  }

  function buildParticipantsTabHtml() {
    const tokens = (bundle && bundle.tokens) || [];
    const parts = (bundle && bundle.participants) || [];
    const frames = (bundle && bundle.frameRelations) || [];

    return `
      ${tokens.length ? buildTokensRibbonHtml(tokens) : ''}

      <section class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Rastreador de Participantes ("Quem é 'ele' no versículo?")</span>
          ${highlightedParticipantRef ? '<button type="button" class="mac-btn" id="mac-clear-part">Limpar destaque</button>' : ''}
        </div>
        ${parts.length
          ? `<div class="mac-btn-row">${parts.map((p) => {
              const isAct = highlightedParticipantRef === p.refId;
              return `
                <button type="button" class="mac-btn${isAct ? ' mac-btn--primary' : ''}" data-mac-part-ref="${escapeHtml(p.refId)}">
                  <span>${escapeHtml(p.refId)}</span>
                  <span style="opacity:0.8;">(${p.tokenIds.length}×${p.glosses.length ? `: ${escapeHtml(p.glosses.slice(0, 2).join(', '))}` : ''})</span>
                </button>
              `;
            }).join('')}</div>`
          : '<div style="color:var(--text-muted);">Nenhuma cadeia de correferência registrada neste versículo.</div>'}
      </section>

      <section class="mac-card">
        <div class="mac-card-title">Papéis Semânticos ("Quem faz o quê a quem")</div>
        ${frames.length
          ? frames.map((rel) => `
              <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                <div><strong>${escapeHtml(rel.predicateSurface)}</strong>${rel.predicateGlossEn ? ` — "${escapeHtml(rel.predicateGlossEn)}"` : ''} <span style="font-size:11.8px;color:var(--text-muted);">(${escapeHtml(rel.predicateMorphPt || rel.predicateLemma)})</span></div>
                <div style="display:flex;flex-direction:column;gap:3px;padding-left:8px;">
                  ${rel.arguments.map((a) => `
                    <div>&bull; <strong>${escapeHtml(a.rolePt)}:</strong> ${escapeHtml(a.targetSurface || a.targetRef)}${a.targetGlossEn ? ` <span style="color:var(--text-muted);">("${escapeHtml(a.targetGlossEn)}")</span>` : ''}</div>
                  `).join('')}
                </div>
              </div>
            `).join('')
          : '<div style="color:var(--text-muted);">Nenhum quadro semântico (`frame`) anotado neste versículo.</div>'}
      </section>
    `;
  }

  function buildDiscourseTabHtml() {
    const speakers = (bundle && bundle.speakers) || [];
    const conds = (bundle && bundle.conditionals) || [];
    const nonConds = (bundle && bundle.nonConditionals) || [];
    const diff = bundle && bundle.editionDiff;

    return `
      <section class="mac-card">
        <div class="mac-card-title">Falantes &amp; Citações Aninhadas (Speaker-Quotations)</div>
        ${speakers.length
          ? speakers.map((s) => `
              <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(s.speakerColor)};background:var(--bg-app);margin-left:${Math.min(3, s.nestingLevel - 1) * 14}px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <strong style="color:${escapeHtml(s.speakerColor)};">Nível ${s.nestingLevel}: ${escapeHtml(s.speakerLabelPt)}</strong>
                  <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(s.speakerKindLabelPt)}${s.deliveryType ? ` • ${escapeHtml(s.deliveryType)}` : ''}</span>
                </div>
                ${s.speakerLabel && s.speakerLabel !== s.speakerLabelPt ? `<div style="font-size:11.8px;color:var(--text-muted);">Identificador original: ${escapeHtml(s.speakerLabel)}</div>` : ''}
              </div>
            `).join('')
          : '<div style="color:var(--text-muted);">Trecho de narração direta (nenhuma citação direta registrada para este versículo).</div>'}
      </section>

      ${isNT ? `
        <section class="mac-card">
          <div class="mac-card-title">Orações Condicionais do NT Grego (NT-Conditionals)</div>
          ${conds.length
            ? conds.map((cd) => `
                <div style="padding:10px 12px;border-radius:9px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(cd.classColor)};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <strong style="color:${escapeHtml(cd.classColor)};">${escapeHtml(cd.classLabelPt)}</strong>
                    <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(cd.refPt)}</span>
                  </div>
                  <div style="font-weight:700;">${escapeHtml(cd.translationHintPt)}</div>
                  <div style="color:var(--text-muted);">${escapeHtml(cd.explanationPt)}</div>
                  ${cd.protasisText ? `<div><strong style="color:#2563eb;">Prótase ("se..."):</strong> ${escapeHtml(cd.protasisText)}</div>` : ''}
                  ${cd.apodosisText ? `<div><strong style="color:#059669;">Apódose ("então..."):</strong> ${escapeHtml(cd.apodosisText)}</div>` : ''}
                  ${cd.illocutionaryForce || cd.timeOrientation ? `<div style="font-size:12px;color:var(--text-muted);">${[cd.timeOrientation ? `Tempo: ${cd.timeOrientation}` : '', cd.illocutionaryForce ? `Força ilocucionária: ${cd.illocutionaryForce}` : ''].filter(Boolean).join(' • ')}</div>` : ''}
                  ${cd.notes ? `<div style="font-size:12.2px;color:var(--text-muted);"><strong>Nota:</strong> ${escapeHtml(cd.notes)}</div>` : ''}
                </div>
              `).join('')
            : '<div style="color:var(--text-muted);">Nenhuma oração condicional registrada neste versículo.</div>'}
          ${nonConds.length
            ? nonConds.map((nc) => `
                <div style="padding:9px 11px;border-radius:8px;border:1px solid rgba(217,119,6,0.35);background:rgba(217,119,6,0.08);">
                  <strong>Alerta Não-Condicional (${escapeHtml(nc.category)}):</strong> ${escapeHtml(nc.greekText || nc.refPt)}
                  ${nc.notes ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">${escapeHtml(nc.notes)}</div>` : ''}
                </div>
              `).join('')
            : ''}
        </section>

        <section class="mac-card">
          <div class="mac-card-title">Crítica Textual: SBLGNT &times; Nestle 1904</div>
          ${diff
            ? `
              <div style="display:flex;flex-direction:column;gap:6px;">
                <div style="font-size:12px;font-weight:700;color:#b45309;">Tipo de diferença: ${escapeHtml(diff.diffKind)}</div>
                <div style="padding:8px 10px;border-radius:8px;background:var(--bg-app);border:1px solid var(--border);">
                  <div style="font-size:11px;font-weight:800;color:var(--accent);">SBLGNT</div>
                  <div style="font-size:15px;">${escapeHtml(diff.sblgntText || '(ausente)')}</div>
                </div>
                <div style="padding:8px 10px;border-radius:8px;background:var(--bg-app);border:1px solid var(--border);">
                  <div style="font-size:11px;font-weight:800;color:#0d9488;">Nestle 1904</div>
                  <div style="font-size:15px;">${escapeHtml(diff.n1904Text || '(ausente)')}</div>
                </div>
              </div>
            `
            : '<div style="color:var(--text-muted);">SBLGNT e Nestle 1904 concordam substancialmente neste versículo.</div>'}
        </section>
      ` : ''}
    `;
  }

  function render() {
    if (destroyed) return;
    const refTitle = formatReference(b, c, v);

    let bodyHtml = '';
    if (loading) {
      bodyHtml = '<div class="mac-card" style="text-align:center;padding:24px;">Consultando banco MACULA off-line...</div>';
    } else if (!bundle || !bundle.available) {
      bodyHtml = `
        <div class="mac-card mac-card--accent">
          <div class="mac-card-title">Banco <code>macula_bible.db</code> ainda não instalado</div>
          <div style="color:var(--text-muted);">
            Para ativar análise interlinear dos 66 livros, árvores sintáticas Lowfat, rastreador de participantes, condicionais do NT e citações de falantes, copie o arquivo <strong><code>macula_bible.db</code></strong> para <code>EstudoBiblico/Download/</code> ou <code>${escapeHtml((dbStatus && dbStatus.expectedPath) || 'EstudoBiblico/Bancos/MACULA/macula_bible.db')}</code>.
          </div>
          ${typeof onOpenInboxSetup === 'function' ? '<div><button type="button" class="mac-btn mac-btn--primary" id="mac-open-inbox">Verificar pasta Download &amp; Clear-Bible</button></div>' : ''}
        </div>
      `;
    } else {
      if (activeTab === 'syntax') bodyHtml = buildSyntaxTabHtml();
      else if (activeTab === 'participants') bodyHtml = buildParticipantsTabHtml();
      else if (activeTab === 'discourse') bodyHtml = buildDiscourseTabHtml();
      else bodyHtml = buildInterlinearTabHtml();
    }

    const discourseCount = bundle && bundle.available
      ? (bundle.speakers.length + bundle.conditionals.length + (bundle.editionDiff ? 1 : 0))
      : 0;

    backdrop.innerHTML = `
      <div class="mac-sheet">
        <div class="mac-head">
          <div style="min-width:0;">
            <h2 class="mac-title">MACULA Exegético — ${escapeHtml(refTitle)}</h2>
            <div class="mac-sub">
              ${bundle && bundle.available
                ? `${bundle.testament === 'OT' ? 'Antigo Testamento (Hebraico/Aramaico • WLC)' : `Novo Testamento (Grego • ${bundle.edition})`} • ${bundle.tokens.length} unidade(s)`
                : 'Motor linguístico Clear-Bible (66 livros off-line)'}
            </div>
          </div>
          <div class="mac-btn-row">
            ${isNT && bundle && bundle.available ? `
              <button type="button" class="mac-btn${activeEdition === 'SBLGNT' ? ' mac-btn--primary' : ''}" data-mac-ed="SBLGNT">SBLGNT</button>
              <button type="button" class="mac-btn${activeEdition === 'N1904' ? ' mac-btn--primary' : ''}" data-mac-ed="N1904">N1904</button>
            ` : ''}
            <button type="button" class="mac-btn" id="mac-btn-close" aria-label="Fechar">&times;</button>
          </div>
        </div>

        ${bundle && bundle.available ? `
          <div class="mac-tabs" role="tablist">
            <button type="button" class="mac-tab${activeTab === 'interlinear' ? ' is-active' : ''}" data-mac-tab="interlinear">Interlinear &amp; Sentido</button>
            <button type="button" class="mac-tab${activeTab === 'syntax' ? ' is-active' : ''}" data-mac-tab="syntax">Árvore Sintática</button>
            <button type="button" class="mac-tab${activeTab === 'participants' ? ' is-active' : ''}" data-mac-tab="participants">Participantes &amp; Ações</button>
            <button type="button" class="mac-tab${activeTab === 'discourse' ? ' is-active' : ''}" data-mac-tab="discourse">Falantes &amp; Condicionais${discourseCount ? ` (${discourseCount})` : ''}</button>
          </div>
        ` : ''}

        <div class="mac-body">${bodyHtml}</div>

        <div class="mac-foot">
          <div class="mac-btn-row">
            ${bundle && bundle.available ? `
              <button type="button" class="mac-btn mac-btn--primary" id="mac-btn-send-ai">Explicar na IA (com Grounding)</button>
              <button type="button" class="mac-btn" id="mac-btn-copy-grounding">Copiar dados</button>
            ` : ''}
          </div>
          <button type="button" class="mac-btn" id="mac-btn-done">Fechar</button>
        </div>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    backdrop.onclick = (ev) => {
      if (ev.target === backdrop) close();
    };
    backdrop.querySelector('#mac-btn-close')?.addEventListener('click', close);
    backdrop.querySelector('#mac-btn-done')?.addEventListener('click', close);

    backdrop.querySelector('#mac-open-inbox')?.addEventListener('click', () => {
      close();
      if (typeof onOpenInboxSetup === 'function') onOpenInboxSetup();
    });

    backdrop.querySelectorAll('[data-mac-ed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextEd = btn.getAttribute('data-mac-ed') || 'SBLGNT';
        if (nextEd === activeEdition) return;
        activeEdition = nextEd;
        loadBundle();
      });
    });

    backdrop.querySelectorAll('[data-mac-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-mac-tab') || 'interlinear';
        render();
      });
    });

    backdrop.querySelectorAll('[data-mac-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedTokenIdx = Number(btn.getAttribute('data-mac-tok-idx')) || 0;
        occState = { label: '', loading: false, items: null };
        render();
      });
    });

    backdrop.querySelectorAll('[data-mac-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-mac-dict') || '';
        const hint = btn.getAttribute('data-mac-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        close();
        onLookupDictionary(term, { moduleHint: hint, originVerse: v });
      });
    });

    const curTok = bundle && bundle.tokens ? bundle.tokens[selectedTokenIdx] : null;
    backdrop.querySelector('#mac-btn-occ-sense')?.addEventListener('click', () => {
      if (curTok && curTok.senseId) {
        loadOccurrencesFor({ senseId: curTok.senseId, testament: curTok.testament }, `Sentido ${curTok.senseId}`);
      }
    });
    backdrop.querySelector('#mac-btn-occ-ln')?.addEventListener('click', () => {
      if (curTok && curTok.lnCode) {
        loadOccurrencesFor({ lnCode: curTok.lnCode, testament: 'NT' }, `Louw-Nida ${curTok.lnCode}`);
      }
    });
    backdrop.querySelector('#mac-btn-occ-strong')?.addEventListener('click', () => {
      if (curTok && curTok.strong) {
        loadOccurrencesFor({ strong: curTok.strong, testament: curTok.testament }, `Strong ${curTok.strong}`);
      }
    });
    backdrop.querySelector('#mac-btn-synonyms')?.addEventListener('click', () => {
      if (curTok && curTok.lemma) loadSynonymsFor(curTok.lemma);
    });
    backdrop.querySelectorAll('[data-mac-occ-lemma]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lem = btn.getAttribute('data-mac-occ-lemma') || '';
        if (lem) loadOccurrencesFor({ lemma: lem, testament: 'NT' }, `Lema ${lem}`);
      });
    });
    backdrop.querySelector('#mac-close-occ')?.addEventListener('click', () => {
      occState = { label: '', loading: false, items: null };
      render();
    });
    backdrop.querySelectorAll('[data-mac-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-mac-jump') || '').split(':').map(Number);
        if (jb > 0 && jc > 0 && typeof onNavigateVerse === 'function') {
          close();
          onNavigateVerse({ book: jb, chapter: jc, verse: jv || 1 });
        }
      });
    });

    backdrop.querySelectorAll('[data-mac-part-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const refId = btn.getAttribute('data-mac-part-ref') || '';
        highlightedParticipantRef = highlightedParticipantRef === refId ? '' : refId;
        render();
      });
    });
    backdrop.querySelector('#mac-clear-part')?.addEventListener('click', () => {
      highlightedParticipantRef = '';
      render();
    });

    backdrop.querySelector('#mac-btn-copy-grounding')?.addEventListener('click', async () => {
      const txt = await buildMaculaAiGroundingText(b, c, v, { edition: activeEdition });
      if (!txt) return;
      const ok = await copyTextSafe(txt);
      eventBus.emit(EVENTS.TOAST, ok ? 'Dados MACULA copiados.' : 'Não foi possível copiar.');
    });

    backdrop.querySelector('#mac-btn-send-ai')?.addEventListener('click', async () => {
      const grounding = await buildMaculaAiGroundingText(b, c, v, { edition: activeEdition });
      if (!grounding) return;
      const prompt = [
        `Faça uma análise exegética clara e fiel em português de ${formatReference(b, c, v)} usando exclusivamente os dados linguísticos acadêmicos verificados abaixo (sem inventar morfologia ou raízes).`,
        'Destaque: (1) palavras-chave no original e seus sentidos exatos, (2) estrutura sintática/oração principal, (3) quem está falando e cadeia de participantes, e (4) condicionais ou variantes textuais se presentes.',
        '',
        grounding
      ].join('\n');

      close();
      if (typeof onAskAiWithGrounding === 'function') {
        onAskAiWithGrounding(prompt);
      } else {
        window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
      }
    });
  }

  loadBundle();
}

// FIM macula-verse-panel.js
