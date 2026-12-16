/**
 * Sub-módulo de detalhamento interativo (drilldown) para a aba Texto Original
 * no Estúdio Visual:
 * - Limita a altura da caixa do gráfico (~52% da viewport) com rolagem interna.
 * - Ao tocar em qualquer item do gráfico, abre logo abaixo uma caixa com lista rolável.
 * - Ao tocar em qualquer item da lista, expande suas informações individuais
 *   logo abaixo daquele próprio item, dentro da mesma caixa.
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';
import {
  getSemanticDomainItemsInScope,
  getGrammarItemsInScope,
  getSpeakerQuotationsInScope
} from '../formats/macula-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import { openMaculaVersePanel } from './macula-verse-panel.js';

const STYLE_ID = 'vs-macula-drill-styles';

const DRILL_CSS = `
.vs-mac-chart-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.vs-mac-chart-scroll {
  max-height: clamp(250px, 52dvh, 520px);
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  padding-right: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.vs-mac-chart-scroll > * {
  flex: 0 0 auto;
}

.vs-mac-chart-scroll--compact {
  max-height: clamp(210px, 38dvh, 360px);
}

.vs-mac-bar-btn {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;
  -webkit-tap-highlight-color: transparent;
}

.vs-mac-bar-btn:hover,
.vs-mac-bar-btn:active {
  background: var(--bg-app);
  border-color: var(--border);
}

.vs-mac-bar-btn.is-active {
  background: var(--accent-soft, rgba(39, 76, 119, 0.11));
  border-color: var(--accent, #274c77);
}

.vs-mac-bar-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.vs-mac-bar-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 700;
  color: var(--text-main);
}

.vs-mac-bar-val {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 800;
  color: var(--text-muted);
  white-space: nowrap;
}

.vs-mac-bar-btn.is-active .vs-mac-bar-val {
  color: var(--accent, #274c77);
}

.vs-mac-bar-sub {
  font-size: 11.6px;
  color: var(--text-muted);
}

.vs-mac-bar-track {
  height: 8px;
  border-radius: 999px;
  background: var(--bg-app);
  overflow: hidden;
  border: 1px solid var(--border);
}

.vs-mac-bar-fill {
  height: 100%;
  border-radius: 999px;
}

.vs-mac-drill-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border: 1px solid var(--accent, #274c77);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.06);
}

.vs-mac-drill-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.vs-mac-drill-title-wrap {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.vs-mac-drill-title {
  font-size: 14.5px;
  font-weight: 800;
  color: var(--text-main);
  line-height: 1.25;
}

.vs-mac-drill-sub {
  font-size: 12px;
  color: var(--text-muted);
}

.vs-mac-drill-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.vs-mac-drill-close {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-app);
  color: var(--text-muted);
  font-size: 18px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.vs-mac-drill-list {
  display: block;
  max-height: clamp(280px, 44dvh, 520px);
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  padding-right: 6px;
}

.vs-mac-drill-item {
  display: block;
  width: 100%;
  margin-bottom: 7px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-app);
  box-sizing: border-box;
  transition: border-color 0.12s ease;
}

.vs-mac-drill-item:last-child {
  margin-bottom: 0;
}

.vs-mac-drill-item.is-expanded {
  border-color: var(--accent, #274c77);
}

.vs-mac-drill-item-btn {
  width: 100%;
  min-height: 54px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--text-main);
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

.vs-mac-drill-item.is-expanded > .vs-mac-drill-item-btn {
  background: var(--accent-soft, rgba(39, 76, 119, 0.1));
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}

.vs-mac-item-main {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.vs-mac-item-line1 {
  display: flex;
  align-items: baseline;
  gap: 7px;
  flex-wrap: wrap;
}

.vs-mac-item-orig {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-main);
}

.vs-mac-item-translit {
  font-size: 12.2px;
  font-style: italic;
  color: var(--text-muted);
}

.vs-mac-item-gloss {
  font-size: 12.6px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

.vs-mac-item-right {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.vs-mac-item-badge {
  font-size: 12px;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  color: var(--text-main);
  white-space: nowrap;
}

.vs-mac-item-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  transition: transform 0.14s ease;
}

.vs-mac-drill-item.is-expanded .vs-mac-item-chevron {
  transform: rotate(180deg);
  color: var(--accent, #274c77);
}

.vs-mac-item-detail {
  padding: 11px 12px 12px;
  border-top: 1px solid var(--border);
  border-bottom-left-radius: 9px;
  border-bottom-right-radius: 9px;
  background: var(--bg-surface);
  display: flex;
  flex-direction: column;
  gap: 9px;
  font-size: 13px;
}

.vs-mac-detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 7px;
}

.vs-mac-detail-cell {
  padding: 6px 9px;
  border-radius: 8px;
  background: var(--bg-app);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.vs-mac-detail-k {
  font-size: 10.8px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-muted);
}

.vs-mac-detail-v {
  font-size: 12.8px;
  font-weight: 600;
  color: var(--text-main);
  overflow-wrap: anywhere;
}

.vs-mac-detail-refs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-height: 100px;
  overflow-y: auto;
  overscroll-behavior: contain;
  touch-action: pan-y;
  padding-right: 4px;
}

.vs-mac-ref-chip {
  padding: 3px 8px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-app);
  color: var(--text-main);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.vs-mac-ref-chip.is-active {
  background: var(--accent, #274c77);
  border-color: var(--accent, #274c77);
  color: var(--accent-text, #ffffff);
}

.vs-mac-verse-box {
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--accent, #274c77);
  background: var(--bg-app);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.vs-mac-verse-head {
  font-size: 11.6px;
  font-weight: 700;
  color: var(--accent, #274c77);
  display: flex;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.vs-mac-verse-text {
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--text-main);
}

.vs-mac-detail-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.vs-mac-action-btn {
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-app);
  color: var(--text-main);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.vs-mac-action-btn--primary {
  background: var(--accent-soft, rgba(39, 76, 119, 0.12));
  border-color: var(--accent, #274c77);
  color: var(--accent, #274c77);
}
`;

const verseTextCache = new Map();

export function ensureVisualStudioMaculaStyles() {
  if (typeof document === 'undefined') return;
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  if (style.textContent !== DRILL_CSS) {
    style.textContent = DRILL_CSS;
  }
}

function isHebrewText(str) {
  return /[\u0590-\u05FF]/.test(String(str || ''));
}

function cleanVerseHtml(vObj) {
  if (!vObj) return '';
  const raw = String(vObj.html || vObj.text || '').trim();
  if (!raw) return '';
  return raw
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
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchBibleVersesSnippet(book, chapterStart, verseStart, chapterEnd = 0, verseEnd = 0) {
  const b = Number(book) || 0;
  const chStart = Math.max(1, Number(chapterStart) || 1);
  const vStart = Math.max(1, Number(verseStart) || 1);
  const chEnd = Math.min(chStart + 1, Math.max(chStart, Number(chapterEnd) || chStart));
  const vEnd = Number(verseEnd) >= vStart || chEnd > chStart ? Number(verseEnd) : vStart;

  const activeBible = store.getActiveBible();
  const bibles = store.getBibles();
  const chosen = activeBible || (Array.isArray(bibles) ? bibles[0] : null);
  if (!chosen) return { bibleLabel: '', verses: [] };

  const adapter = getAdapterForModule(chosen);
  if (!adapter || typeof adapter.getChapterVerses !== 'function') {
    return { bibleLabel: '', verses: [] };
  }

  const bibleLabel = chosen.abbr || chosen.title || chosen.fileName || 'Bíblia';
  const cacheKey = `${chosen.path}|${b}:${chStart}:${vStart}-${chEnd}:${vEnd}`;
  if (verseTextCache.has(cacheKey)) {
    return verseTextCache.get(cacheKey);
  }

  const out = [];
  for (let ch = chStart; ch <= chEnd; ch++) {
    const raw = await adapter
      .getChapterVerses(chosen.path, b, ch, { showStrongs: false, showMorph: false })
      .catch(() => []);
    for (const v of Array.isArray(raw) ? raw : []) {
      const vn = Number(v && v.verse) || 0;
      if (vn < 1) continue;
      if (ch === chStart && vn < vStart) continue;
      if (ch === chEnd && vEnd > 0 && vn > vEnd) continue;
      const txt = cleanVerseHtml(v);
      if (txt) {
        out.push({ chapter: ch, verse: vn, text: txt });
      }
      if (out.length >= 6) break;
    }
    if (out.length >= 6) break;
  }

  const res = { bibleLabel, verses: out };
  if (verseTextCache.size >= 80) {
    const oldest = verseTextCache.keys().next().value;
    if (oldest !== undefined) verseTextCache.delete(oldest);
  }
  verseTextCache.set(cacheKey, res);
  return res;
}

function buildCompactRef(book, chapter, verse) {
  return `${getBookShortAbbr(book)} ${chapter}:${verse}`;
}

function buildDetailCellsHtml(pairs) {
  const valid = pairs.filter((p) => p && p[1]);
  if (!valid.length) return '';
  return `
    <div class="vs-mac-detail-grid">
      ${valid.map(([k, v, extraDir]) => `
        <div class="vs-mac-detail-cell">
          <span class="vs-mac-detail-k">${escapeHtml(k)}</span>
          <span class="vs-mac-detail-v"${extraDir ? ` dir="${extraDir}"` : ''}>${escapeHtml(v)}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function chevronSvg() {
  return (
    '<span class="vs-mac-item-chevron" aria-hidden="true">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="m6 9 6 6 6-6"></path>' +
      '</svg>' +
    '</span>'
  );
}

/**
 * Monta e controla a caixa de detalhamento inferior (lista rolável + expansão inline
 * das informações individuais logo abaixo de cada item clicado).
 */
export async function renderMaculaDrilldownBox(hostEl, selection, {
  onNavigateVerse = null,
  onLookupDictionary = null,
  onClose = null
} = {}) {
  if (!hostEl || !selection) return;
  ensureVisualStudioMaculaStyles();

  const state = {
    viewMode: selection.defaultViewMode || (selection.kind === 'speaker' ? 'quotes' : 'words'),
    loading: true,
    error: '',
    payload: null,
    expandedKey: '',
    selectedOccIdxByWord: new Map(),
    visibleLimit: 80,
    destroyed: false
  };

  function paintLoading() {
    hostEl.innerHTML = `
      <section class="vs-card vs-mac-drill-card">
        <div class="vs-mac-drill-head">
          <div class="vs-mac-drill-title-wrap">
            <span class="vs-mac-drill-title">${escapeHtml(selection.title || 'Detalhes')}</span>
            <span class="vs-mac-drill-sub">${escapeHtml(selection.subtitle || 'Consultando ocorrências no banco de Texto Original...')}</span>
          </div>
          <button type="button" class="vs-mac-drill-close" data-drill-close="1" aria-label="Fechar detalhes">&times;</button>
        </div>
        <div style="padding:14px 4px;color:var(--text-muted);font-size:13px;">Carregando lista detalhada...</div>
      </section>
    `;
    hostEl.querySelector('[data-drill-close]')?.addEventListener('click', () => {
      state.destroyed = true;
      hostEl.innerHTML = '';
      if (typeof onClose === 'function') onClose();
    });
  }

  function hydrateVerseBox(detailEl, { book, chapterStart, verseStart, chapterEnd = 0, verseEnd = 0, refLabel = '' }) {
    const vBox = detailEl ? detailEl.querySelector('[data-drill-verse-box]') : null;
    if (!vBox) return;
    const reqTag = `${book}:${chapterStart}:${verseStart}:${chapterEnd}:${verseEnd}`;
    vBox.setAttribute('data-req-tag', reqTag);
    vBox.innerHTML = `
      <div class="vs-mac-verse-head"><span>${escapeHtml(refLabel || formatReference(book, chapterStart, verseStart))}</span><span>Carregando texto bíblico...</span></div>
    `;

    fetchBibleVersesSnippet(book, chapterStart, verseStart, chapterEnd, verseEnd).then((loaded) => {
      if (state.destroyed || !vBox.isConnected) return;
      if (vBox.getAttribute('data-req-tag') !== reqTag) return;
      if (!loaded.verses.length) {
        vBox.innerHTML = `
          <div class="vs-mac-verse-head"><span>${escapeHtml(refLabel || formatReference(book, chapterStart, verseStart))}</span></div>
          <div class="vs-mac-verse-text" style="color:var(--text-muted);">Texto bíblico indisponível no módulo ativo.</div>
        `;
        return;
      }
      const truncatedHint = (verseEnd > verseStart && (verseEnd - verseStart + 1) > loaded.verses.length)
        ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">Exibindo os primeiros ${loaded.verses.length} versículos da fala — toque em "Abrir na Bíblia" para ler o trecho completo.</div>`
        : '';
      vBox.innerHTML = `
        <div class="vs-mac-verse-head">
          <span>${escapeHtml(refLabel || formatReference(book, chapterStart, verseStart))}</span>
          <span>${escapeHtml(loaded.bibleLabel)}</span>
        </div>
        <div class="vs-mac-verse-text">
          ${loaded.verses.map((v) => `<strong>${v.verse}</strong> ${escapeHtml(v.text)}`).join(' ')}
        </div>
        ${truncatedHint}
      `;
    }).catch(() => {});
  }

  function buildWordDetailHtml(wordItem, wordKey) {
    const occs = Array.isArray(wordItem.occurrences) ? wordItem.occurrences : [];
    const chosenIdx = Math.min(
      Math.max(0, state.selectedOccIdxByWord.get(wordKey) || 0),
      Math.max(0, occs.length - 1)
    );
    const activeOcc = occs[chosenIdx] || null;
    const origDir = isHebrewText(wordItem.lemma) ? 'rtl' : 'ltr';

    const cells = buildDetailCellsHtml([
      ['Lema original', wordItem.lemma, origDir],
      ['Transliteração', wordItem.translit],
      ['Código Strong', wordItem.strong],
      ['Classe', wordItem.posPt],
      ['Glosa', wordItem.glossDisplay || wordItem.glossEn],
      ['Domínio semântico', wordItem.domainPt],
      ['Sentido', wordItem.senseLabelPt],
      ['Morfologia (ocorrência)', activeOcc ? activeOcc.morphPt : wordItem.morphPt],
      ['Tronco (Binyan)', wordItem.binyanSummary ? `${wordItem.stemOrTensePt} — ${wordItem.binyanSummary}` : '']
    ]);

    const refChipsHtml = occs.length
      ? `
        <div style="display:flex;flex-direction:column;gap:5px;">
          <div style="font-size:11.6px;font-weight:700;color:var(--text-muted);">
            Ocorrências neste recorte (${formatIntBr(wordItem.count)}${wordItem.count > occs.length ? `, exibindo ${occs.length}` : ''}) — toque para ler:
          </div>
          <div class="vs-mac-detail-refs">
            ${occs.map((occ, idx) => `
              <button type="button" class="vs-mac-ref-chip${idx === chosenIdx ? ' is-active' : ''}"
                data-drill-word-key="${escapeHtml(wordKey)}"
                data-drill-occ-idx="${idx}">
                ${escapeHtml(buildCompactRef(occ.book, occ.chapter, occ.verse))}
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const actionsHtml = `
      <div class="vs-mac-detail-actions">
        ${wordItem.strong && typeof onLookupDictionary === 'function'
          ? `<button type="button" class="vs-mac-action-btn vs-mac-action-btn--primary" data-drill-dict="${escapeHtml(wordItem.strong)}">Dicionário (${escapeHtml(wordItem.strong)})</button>`
          : ''}
        ${activeOcc && typeof onNavigateVerse === 'function'
          ? `<button type="button" class="vs-mac-action-btn" data-drill-nav="${activeOcc.book}:${activeOcc.chapter}:${activeOcc.verse}">Abrir ${escapeHtml(buildCompactRef(activeOcc.book, activeOcc.chapter, activeOcc.verse))} na Bíblia</button>`
          : ''}
        ${activeOcc
          ? `<button type="button" class="vs-mac-action-btn" data-drill-panel="${activeOcc.book}:${activeOcc.chapter}:${activeOcc.verse}">Painel Texto Original</button>`
          : ''}
      </div>
    `;

    return `
      <div class="vs-mac-item-detail" data-drill-detail-for="${escapeHtml(wordKey)}">
        ${cells}
        ${refChipsHtml}
        ${activeOcc ? `<div class="vs-mac-verse-box" data-drill-verse-box="1"></div>` : ''}
        ${actionsHtml}
      </div>
    `;
  }

  function buildOccurrenceDetailHtml(occ, occKey) {
    const origDir = isHebrewText(occ.surface || occ.lemma) ? 'rtl' : 'ltr';
    const cells = buildDetailCellsHtml([
      ['Forma no texto', occ.surface, origDir],
      ['Lema', occ.lemma, origDir],
      ['Transliteração', occ.translit],
      ['Código Strong', occ.strong],
      ['Glosa', occ.glossDisplay || occ.glossEn],
      ['Análise morfológica', occ.morphPt || occ.posPt],
      ['Domínio semântico', occ.domainPt],
      ['Sentido', occ.senseLabelPt],
      ['Tronco (Binyan)', occ.binyanSummary ? `${occ.stemOrTensePt} — ${occ.binyanSummary}` : '']
    ]);

    return `
      <div class="vs-mac-item-detail" data-drill-detail-for="${escapeHtml(occKey)}">
        ${cells}
        <div class="vs-mac-verse-box" data-drill-verse-box="1"></div>
        <div class="vs-mac-detail-actions">
          ${occ.strong && typeof onLookupDictionary === 'function'
            ? `<button type="button" class="vs-mac-action-btn vs-mac-action-btn--primary" data-drill-dict="${escapeHtml(occ.strong)}">Dicionário (${escapeHtml(occ.strong)})</button>`
            : ''}
          ${typeof onNavigateVerse === 'function'
            ? `<button type="button" class="vs-mac-action-btn" data-drill-nav="${occ.book}:${occ.chapter}:${occ.verse}">Abrir ${escapeHtml(buildCompactRef(occ.book, occ.chapter, occ.verse))} na Bíblia</button>`
            : ''}
          <button type="button" class="vs-mac-action-btn" data-drill-panel="${occ.book}:${occ.chapter}:${occ.verse}">Painel Texto Original</button>
        </div>
      </div>
    `;
  }

  function buildQuoteDetailHtml(q, qKey) {
    const cells = buildDetailCellsHtml([
      ['Falante', q.speakerLabelPt],
      ['Categoria', q.speakerKindLabelPt],
      ['Referência', q.refPt],
      ['Nível de citação', `Nível ${q.nestingLevel}`],
      ['Modo de entrega', q.deliveryType || 'Discurso direto']
    ]);

    return `
      <div class="vs-mac-item-detail" data-drill-detail-for="${escapeHtml(qKey)}">
        ${cells}
        <div class="vs-mac-verse-box" data-drill-verse-box="1"></div>
        <div class="vs-mac-detail-actions">
          ${typeof onNavigateVerse === 'function'
            ? `<button type="button" class="vs-mac-action-btn vs-mac-action-btn--primary" data-drill-nav="${q.book}:${q.chapterStart}:${q.verseStart}">Abrir ${escapeHtml(buildCompactRef(q.book, q.chapterStart, q.verseStart))} na Bíblia</button>`
            : ''}
          <button type="button" class="vs-mac-action-btn" data-drill-panel="${q.book}:${q.chapterStart}:${q.verseStart}:discourse">Painel Texto Original</button>
        </div>
      </div>
    `;
  }

  function paint(preserveScrollTop = null) {
    if (state.destroyed) return;
    const prevList = hostEl.querySelector('.vs-mac-drill-list');
    const savedScroll = preserveScrollTop !== null
      ? preserveScrollTop
      : (prevList ? prevList.scrollTop : 0);

    if (state.error) {
      hostEl.innerHTML = `
        <section class="vs-card vs-mac-drill-card">
          <div class="vs-mac-drill-head">
            <div class="vs-mac-drill-title-wrap">
              <span class="vs-mac-drill-title">${escapeHtml(selection.title || 'Detalhes')}</span>
            </div>
            <button type="button" class="vs-mac-drill-close" data-drill-close="1" aria-label="Fechar detalhes">&times;</button>
          </div>
          <div style="color:#c62828;font-size:13px;font-weight:600;">${escapeHtml(state.error)}</div>
        </section>
      `;
      hostEl.querySelector('[data-drill-close]')?.addEventListener('click', () => {
        state.destroyed = true;
        hostEl.innerHTML = '';
        if (typeof onClose === 'function') onClose();
      });
      return;
    }

    const p = state.payload || {};
    const isSpeaker = selection.kind === 'speaker';
    const words = Array.isArray(p.words) ? p.words : [];
    const occurrences = Array.isArray(p.occurrences) ? p.occurrences : [];
    const quotes = Array.isArray(p.quotes) ? p.quotes : [];
    const totalCount = Number(p.totalCount) || (isSpeaker ? quotes.length : occurrences.length);

    const toggleHtml = !isSpeaker
      ? `
        <div class="vs-mac-drill-controls">
          <div class="vs-seg-row" style="margin:0;">
            <button type="button" class="vs-chip-btn${state.viewMode === 'words' ? ' is-active' : ''}" data-drill-mode="words">
              Palavras (${formatIntBr(words.length)})
            </button>
            <button type="button" class="vs-chip-btn${state.viewMode === 'occurrences' ? ' is-active' : ''}" data-drill-mode="occurrences">
              Ocorrências (${formatIntBr(occurrences.length)})
            </button>
          </div>
          <span style="font-size:11.6px;color:var(--text-muted);">Toque em um item para ver detalhes abaixo</span>
        </div>
      `
      : `<div style="font-size:11.8px;color:var(--text-muted);">Toque em qualquer fala abaixo para ler o texto e os detalhes</div>`;

    let listItemsHtml = '';
    let hasMore = false;
    let expandedTargetMeta = null;

    if (isSpeaker) {
      const shown = quotes.slice(0, state.visibleLimit);
      hasMore = quotes.length > state.visibleLimit;
      listItemsHtml = shown.map((q, idx) => {
        const key = `q:${q.id || idx}:${q.book}:${q.chapterStart}:${q.verseStart}`;
        const isExp = state.expandedKey === key;
        if (isExp) {
          expandedTargetMeta = {
            key,
            book: q.book,
            chapterStart: q.chapterStart,
            verseStart: q.verseStart,
            chapterEnd: q.chapterEnd,
            verseEnd: q.verseEnd,
            refLabel: q.refPt
          };
        }
        return `
          <div class="vs-mac-drill-item${isExp ? ' is-expanded' : ''}">
            <button type="button" class="vs-mac-drill-item-btn" data-drill-toggle="${escapeHtml(key)}">
              <span class="vs-mac-item-main">
                <span class="vs-mac-item-line1">
                  <strong class="vs-mac-item-orig" style="font-size:14px;">${escapeHtml(q.refPt)}</strong>
                  ${q.deliveryType ? `<span class="vs-mac-item-translit">${escapeHtml(q.deliveryType)}</span>` : ''}
                </span>
                <span class="vs-mac-item-gloss">${escapeHtml(q.speakerLabelPt)} • Nível ${q.nestingLevel}</span>
              </span>
              <span class="vs-mac-item-right">
                <span class="vs-mac-item-badge">Nível ${q.nestingLevel}</span>
                ${chevronSvg()}
              </span>
            </button>
            ${isExp ? buildQuoteDetailHtml(q, key) : ''}
          </div>
        `;
      }).join('');
    } else if (state.viewMode === 'words') {
      const shown = words.slice(0, state.visibleLimit);
      hasMore = words.length > state.visibleLimit;
      listItemsHtml = shown.map((w) => {
        const key = `w:${w.key}`;
        const isExp = state.expandedKey === key;
        const dirAttr = isHebrewText(w.lemma) ? ' dir="rtl"' : '';
        if (isExp) {
          const occs = Array.isArray(w.occurrences) ? w.occurrences : [];
          const chosenIdx = Math.min(Math.max(0, state.selectedOccIdxByWord.get(key) || 0), Math.max(0, occs.length - 1));
          const activeOcc = occs[chosenIdx] || null;
          if (activeOcc) {
            expandedTargetMeta = {
              key,
              book: activeOcc.book,
              chapterStart: activeOcc.chapter,
              verseStart: activeOcc.verse,
              refLabel: activeOcc.refPt
            };
          }
        }
        return `
          <div class="vs-mac-drill-item${isExp ? ' is-expanded' : ''}">
            <button type="button" class="vs-mac-drill-item-btn" data-drill-toggle="${escapeHtml(key)}">
              <span class="vs-mac-item-main">
                <span class="vs-mac-item-line1">
                  <span class="vs-mac-item-orig"${dirAttr}>${escapeHtml(w.lemma)}</span>
                  ${w.translit ? `<span class="vs-mac-item-translit">${escapeHtml(w.translit)}</span>` : ''}
                  ${w.strong ? `<span style="font-size:11.5px;font-weight:700;color:var(--accent);">${escapeHtml(w.strong)}</span>` : ''}
                </span>
                <span class="vs-mac-item-gloss">${escapeHtml([w.glossDisplay || w.glossEn, w.posPt].filter(Boolean).join(' • '))}</span>
              </span>
              <span class="vs-mac-item-right">
                <span class="vs-mac-item-badge">${formatIntBr(w.count)}×</span>
                ${chevronSvg()}
              </span>
            </button>
            ${isExp ? buildWordDetailHtml(w, key) : ''}
          </div>
        `;
      }).join('');
    } else {
      const shown = occurrences.slice(0, state.visibleLimit);
      hasMore = occurrences.length > state.visibleLimit;
      listItemsHtml = shown.map((occ, idx) => {
        const key = `o:${occ.id || idx}:${occ.book}:${occ.chapter}:${occ.verse}:${occ.posIdx}`;
        const isExp = state.expandedKey === key;
        const dirAttr = isHebrewText(occ.surface) ? ' dir="rtl"' : '';
        if (isExp) {
          expandedTargetMeta = {
            key,
            book: occ.book,
            chapterStart: occ.chapter,
            verseStart: occ.verse,
            refLabel: occ.refPt
          };
        }
        return `
          <div class="vs-mac-drill-item${isExp ? ' is-expanded' : ''}">
            <button type="button" class="vs-mac-drill-item-btn" data-drill-toggle="${escapeHtml(key)}">
              <span class="vs-mac-item-main">
                <span class="vs-mac-item-line1">
                  <span class="vs-mac-item-orig"${dirAttr}>${escapeHtml(occ.surface)}</span>
                  ${occ.translit ? `<span class="vs-mac-item-translit">${escapeHtml(occ.translit)}</span>` : ''}
                  ${occ.moodPt && selection.kind === 'grammar' && selection.grammarKind === 'chapter_mood'
                    ? `<span style="font-size:11.2px;font-weight:700;color:${/imperat/i.test(occ.moodPt) ? '#e11d48' : '#2563eb'};">${escapeHtml(occ.moodPt)}</span>`
                    : ''}
                </span>
                <span class="vs-mac-item-gloss">${escapeHtml([occ.glossDisplay || occ.glossEn, occ.morphPt || occ.posPt].filter(Boolean).join(' • '))}</span>
              </span>
              <span class="vs-mac-item-right">
                <span class="vs-mac-item-badge">${escapeHtml(buildCompactRef(occ.book, occ.chapter, occ.verse))}</span>
                ${chevronSvg()}
              </span>
            </button>
            ${isExp ? buildOccurrenceDetailHtml(occ, key) : ''}
          </div>
        `;
      }).join('');
    }

    const subtitleLine = isSpeaker
      ? `${formatIntBr(totalCount)} fala(s) direta(s) no recorte`
      : `${selection.subtitle ? `${selection.subtitle} • ` : ''}${formatIntBr(totalCount)} ocorrência(s) no recorte${totalCount > occurrences.length ? ` (analisando as primeiras ${formatIntBr(occurrences.length)})` : ''}`;

    hostEl.innerHTML = `
      <section class="vs-card vs-mac-drill-card">
        <div class="vs-mac-drill-head">
          <div class="vs-mac-drill-title-wrap">
            <span class="vs-mac-drill-title">${escapeHtml(selection.title || 'Detalhes')}</span>
            <span class="vs-mac-drill-sub">${escapeHtml(subtitleLine)}</span>
          </div>
          <button type="button" class="vs-mac-drill-close" data-drill-close="1" aria-label="Fechar detalhes">&times;</button>
        </div>
        ${toggleHtml}
        <div class="vs-mac-drill-list">
          ${listItemsHtml || '<div style="padding:14px;color:var(--text-muted);text-align:center;">Nenhum item encontrado para este recorte.</div>'}
          ${hasMore ? buildAutoLoadSentinelHtml({ attrs: 'data-drill-more="1"', text: 'Carregando mais itens...' }) : ''}
        </div>
      </section>
    `;

    const newList = hostEl.querySelector('.vs-mac-drill-list');
    if (newList && savedScroll > 0) {
      newList.scrollTop = savedScroll;
    }

    const findDetailEl = (k) => Array.from(hostEl.querySelectorAll('[data-drill-detail-for]'))
      .find((el) => el.getAttribute('data-drill-detail-for') === k) || null;

    if (expandedTargetMeta) {
      const detailEl = findDetailEl(expandedTargetMeta.key);
      if (detailEl) {
        hydrateVerseBox(detailEl, expandedTargetMeta);
      }
    }

    bindEvents(findDetailEl);
  }

  function bindEvents(findDetailEl) {
    hostEl.querySelector('[data-drill-close]')?.addEventListener('click', () => {
      state.destroyed = true;
      hostEl.innerHTML = '';
      if (typeof onClose === 'function') onClose();
    });

    hostEl.querySelectorAll('[data-drill-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-drill-mode') || 'words';
        if (nextMode === state.viewMode) return;
        state.viewMode = nextMode;
        state.expandedKey = '';
        state.visibleLimit = 80;
        paint(0);
      });
    });

    const drillListEl = hostEl.querySelector('.vs-mac-drill-list');
    bindAutoLoadSentinel(hostEl, '[data-drill-more]', () => {
      state.visibleLimit += 80;
      paint();
    }, { root: drillListEl || undefined });

    hostEl.querySelectorAll('[data-drill-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-drill-toggle') || '';
        state.expandedKey = state.expandedKey === key ? '' : key;
        paint();
        if (state.expandedKey) {
          window.requestAnimationFrame(() => {
            const detailEl = Array.from(hostEl.querySelectorAll('[data-drill-detail-for]'))
              .find((el) => el.getAttribute('data-drill-detail-for') === state.expandedKey);
            const itemEl = detailEl ? detailEl.closest('.vs-mac-drill-item') : null;
            if (itemEl) {
              try {
                itemEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              } catch (_) {}
            }
          });
        }
      });
    });

    hostEl.querySelectorAll('[data-drill-word-key]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const wKey = btn.getAttribute('data-drill-word-key') || '';
        const idx = Number(btn.getAttribute('data-drill-occ-idx')) || 0;
        state.selectedOccIdxByWord.set(wKey, idx);
        paint();
      });
    });

    hostEl.querySelectorAll('[data-drill-dict]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const term = btn.getAttribute('data-drill-dict') || '';
        if (term && typeof onLookupDictionary === 'function') {
          onLookupDictionary(term);
        }
      });
    });

    hostEl.querySelectorAll('[data-drill-nav]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const [nb, nc, nv] = (btn.getAttribute('data-drill-nav') || '').split(':').map(Number);
        if (nb > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book: nb, chapter: nc || 1, verse: nv || 1 });
        }
      });
    });

    hostEl.querySelectorAll('[data-drill-panel]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const [pb, pc, pv, ptab] = (btn.getAttribute('data-drill-panel') || '').split(':');
        openMaculaVersePanel({
          book: Number(pb) || 1,
          chapter: Number(pc) || 1,
          verse: Number(pv) || 1,
          initialTab: ptab || 'interlinear',
          onLookupDictionary,
          onNavigateVerse,
          onAskAiWithGrounding: (prompt) => {
            window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
          },
          onOpenInboxSetup: () => {
            window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
          }
        });
      });
    });
  }

  paintLoading();

  try {
    let payload = null;
    if (selection.kind === 'domain') {
      payload = await getSemanticDomainItemsInScope({
        books: selection.books,
        system: selection.system,
        code: selection.code,
        limit: 800
      });
    } else if (selection.kind === 'grammar') {
      payload = await getGrammarItemsInScope({
        book: selection.book,
        kind: selection.grammarKind,
        value: selection.value,
        chapter: selection.chapter || 0,
        limit: 800
      });
    } else if (selection.kind === 'speaker') {
      payload = await getSpeakerQuotationsInScope({
        books: selection.books,
        speakerKey: selection.speakerKey,
        limit: 250
      });
    }

    if (state.destroyed) return;
    state.loading = false;
    state.payload = payload;
    paint(0);
  } catch (err) {
    if (state.destroyed) return;
    state.loading = false;
    state.error = (err && err.message) || 'Não foi possível carregar os detalhes deste item.';
    paint(0);
  }

  return () => {
    state.destroyed = true;
  };
}

// FIM visual-studio-macula-drill.js
