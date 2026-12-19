/**
 * Exegese → Construções Gramaticais (Item 17 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Concordância por construção: as ocorrências da palavra ativa
 * agrupadas pela regência real (verbo + preposição + caso, verbo +
 * dativo, substantivo + genitivo, absoluto…), com contagem, objetos
 * frequentes, distribuição por livro e comparação de duas
 * construções lado a lado (paisagem) ou empilhadas (retrato).
 * Versículo/palavra compartilhados com o Texto Original; versão de
 * comparação escolhível (nunca ARC fixa); grupos nascendo fechados;
 * rolagem infinita com "Fim da lista"; sem popup (referência abre
 * pela regra do painel via onNavigateVerse).
 */
import { getMaculaVerseBundle } from '../formats/macula-service.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  getConstructionsForLemma, SYNTAX_SCOPES
} from '../formats/syntax-pattern-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'construcoes-gramaticais';
const PAGE_SIZE = 12;

const RECIPES = Object.freeze([
  { id: 'pisteuo', label: 'πιστεύω — crer (G4100)', term: 'G4100', scope: 'nt' },
  { id: 'pistis', label: 'πίστις — fé (G4102)', term: 'G4102', scope: 'nt' },
  { id: 'agapao', label: 'ἀγαπάω — amar (G25)', term: 'G25', scope: 'nt' },
  { id: 'hesed', label: 'חֶסֶד — misericórdia leal (H2617)', term: 'H2617', scope: 'ot' }
]);

const GROUP_COLORS = ['#2c5f8a', '#047857', '#b45309', '#6d28d9', '#9e2626', '#0f766e'];

function scopeForTerm(term, fallback) {
  const clean = String(term || '').trim();
  if (/^H\d/i.test(clean) || /[\u0590-\u05FF]/.test(clean)) return 'ot';
  if (/^G\d/i.test(clean) || /[\u0370-\u03FF\u1F00-\u1FFF]/.test(clean)) return 'nt';
  return fallback || 'nt';
}

const preserved = preservedViewState('constructions');

export function mountExegesisConstructionsView({
  containerEl,
  book = 43, chapter = 3, verse = 16,
  sharedState = null,
  initialWord = null,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const wordKeyOf = (word, term) => {
    const strong = String((word && word.strong) || (/^[GH]\d/i.test(String(term || '').trim()) ? String(term).trim() : '')).toUpperCase();
    const lemma = String((word && word.lemma) || (!strong ? String(term || '').trim() : ''));
    return (strong || lemma) ? `${strong}|${lemma}` : '';
  };
  const incomingWord = initialWord && (initialWord.lemma || initialWord.strong)
    ? initialWord
    : (sharedState && sharedState.selectedToken ? sharedState.selectedToken : null);
  const incomingKey = incomingWord ? wordKeyOf(incomingWord, '') : (preserved.targetKey || '');
  const restorePreserved = Boolean(preserved.result && incomingKey && preserved.targetKey
    && (preserved.targetKey === incomingKey
      || preserved.targetKey.split('|')[0] === incomingKey.split('|')[0]));
  const state = {
    book: Number(book) || 43,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    word: initialWord && (initialWord.lemma || initialWord.strong)
      ? { ...initialWord }
      : (sharedState && sharedState.selectedToken
        ? { ...sharedState.selectedToken } : null),
    term: preserved.term || '',
    scope: preserved.scope || 'nt',
    busy: false, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    visibleByGroup: restorePreserved ? (preserved.visibleByGroup || {}) : {},
    openGroups: new Set(restorePreserved ? (preserved.openGroups || []) : []),
    compareKeys: restorePreserved ? (preserved.compareKeys || []) : [],
    verseTexts: new Map(), verseLoading: new Set(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  if (state.word) {
    state.term = state.word.strong || state.word.lemma || '';
    state.scope = scopeForTerm(state.term, state.book <= 39 ? 'ot' : 'nt');
  }
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: wordKeyOf(state.word, state.term),
      term: state.term, scope: state.scope, result: state.result,
      openGroups: [...state.openGroups], compareKeys: state.compareKeys,
      visibleByGroup: state.visibleByGroup,
      scrollTop: captureEvScroll(containerEl)
    });
  }

  async function loadWordFromVerse() {
    try {
      const bundle = await getMaculaVerseBundle(state.book, state.chapter, state.verse);
      if (destroyed || !bundle || !bundle.available || !bundle.tokens.length) return false;
      const idx = sharedState && Number.isFinite(Number(sharedState.selectedTokenIdx))
        ? Math.max(0, Number(sharedState.selectedTokenIdx)) : 0;
      const tok = bundle.tokens[idx] || bundle.tokens[0];
      if (!tok || (!tok.lemma && !tok.strong)) return false;
      state.word = {
        lemma: tok.lemma, strong: tok.strong, surface: tok.surface,
        translit: tok.translit, gloss: tok.glossCombined || tok.glossDisplay || ''
      };
      state.term = state.word.strong || state.word.lemma;
      state.scope = scopeForTerm(state.term, state.book <= 39 ? 'ot' : 'nt');
      return true;
    } catch (err) {
      return false;
    }
  }

  async function runSearch() {
    const term = String(state.term || '').trim();
    if (!term || state.busy) return;
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.visibleByGroup = {};
    state.openGroups = new Set();
    state.compareKeys = [];
    render();
    try {
      const isStrong = /^[GH]\d/i.test(term);
      const result = await getConstructionsForLemma({
        lemma: isStrong ? '' : term,
        strong: isStrong ? term.toUpperCase() : '',
        scope: state.scope,
        book: state.book
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      const resolved = result.resolvedVerb && result.resolvedVerb[0];
      preserved.targetKey = wordKeyOf(
        resolved ? { strong: resolved.strong, lemma: resolved.lemma } : state.word, state.term);
      if (resolved) {
        state.word = {
          ...(state.word || {}),
          lemma: resolved.lemma,
          strong: resolved.strong || (isStrong ? term.toUpperCase() : ''),
          gloss: resolved.gloss || (state.word && state.word.gloss) || ''
        };
      }
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível montar as construções agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function verseTextFor(item) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${item.book}|${item.chapter}|${item.verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    if (!state.verseLoading.has(key)) {
      state.verseLoading.add(key);
      readVersePlainText(state.comparisonPath, item.book, item.chapter, item.verse)
        .then((text) => { state.verseTexts.set(key, text || ''); })
        .catch(() => { state.verseTexts.set(key, ''); })
        .finally(() => {
          state.verseLoading.delete(key);
          if (!destroyed) render();
        });
    }
    return null;
  }

  function itemCard(item) {
    const verseText = verseTextFor(item);
    const badges = [renderEvidenceBadge('Fato')];
    if (!item.agentExpressed && item.verb.voiceKind === 'passive') {
      badges.push(renderEvidenceBadge('Inferência'));
    }
    if (item.complementCandidates > 1) badges.push(renderEvidenceBadge('Modelo'));
    return `<article class="ev-card">
      <div class="ev-card-head">
        ${renderPassagePill(item.book, item.chapter, item.verse)}
        <span>${badges.join(' ')}</span>
      </div>
      <div class="ev-verse">${verseText === null
        ? '<span class="ev-muted">Lendo o texto na versão escolhida…</span>'
        : verseText
          ? `“${esc(verseText)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
          : '<span class="ev-muted">Sem texto deste versículo na versão escolhida.</span>'}</div>
      <div class="ev-original"${item.isRtl ? ' dir="rtl" style="text-align:right;"' : ''}>${esc(item.originalText)}</div>
      <div class="ev-muted"><strong>${esc(item.verb.surface)}</strong> · ${esc(item.verb.morphPt || item.verb.voicePt || '')}
        ${item.object ? `<br>Complemento: ${item.prep ? `${esc(item.prep.surface)} (${esc(item.prep.lemma)}) + ` : ''}<strong>${esc(item.object.surface)}</strong> · ${esc(item.object.lemma)}${item.object.casePt ? ` · ${esc(item.object.casePt)}` : ''}${item.object.gloss ? ` · “${esc(item.object.gloss)}”` : ''}` : '<br>Sem complemento expresso neste versículo.'}
        <br>${esc(item.agentLabel)}${item.participants ? `<br>Participantes: ${esc(item.participants)}` : ''}
      </div>
    </article>`;
  }

  function distributionHtml(group) {
    const max = Math.max(1, ...group.byBook.map((b) => b.count));
    return group.byBook.slice(0, 8).map((b) => `
      <div class="ev-kv"><span>${esc(b.bookName)}</span><span>${b.count}</span></div>
      <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${Math.round((b.count / max) * 100)}%"></div></div>
    `).join('');
  }

  function groupHtml(group, index) {
    const visible = state.visibleByGroup[group.key] || PAGE_SIZE;
    const shown = group.items.slice(0, visible);
    const comparing = state.compareKeys.includes(group.key);
    const color = GROUP_COLORS[index % GROUP_COLORS.length];
    const body = `
      <div class="ev-row">
        <button type="button" class="ev-chip${comparing ? ' is-active' : ''}" data-cg-compare="${esc(group.key)}">
          ${comparing ? 'Na comparação' : 'Comparar esta construção'}</button>
        <span class="ev-muted">${renderEvidenceBadge('Fato')} construção e ocorrências ·
          ${renderEvidenceBadge('Inferência')} nuance de sentido ·
          ${renderEvidenceBadge('Modelo')} agrupamento por complemento</span>
      </div>
      ${group.frequentObjects.length ? `<div class="ev-row">${group.frequentObjects.map((o) => `<span class="ev-chip">${esc(o.lemma)}${o.gloss ? ` “${esc(o.gloss)}”` : ''} · ${o.count}</span>`).join('')}</div>` : ''}
      <div>${distributionHtml(group)}</div>
      <div class="ev-grid">${shown.map(itemCard).join('')}</div>
      ${visible < group.items.length
        ? buildAutoLoadSentinelHtml({ id: `cg-sentinel-${index}`, attrs: `data-cg-group="${esc(group.key)}"` })
        : renderEndOfList(`Fim da lista — ${group.items.length} ocorrência(s) nesta construção.`)}`;
    return renderCollapsibleGroup({
      title: group.label,
      summary: `${group.count} ocorrência(s)`,
      bodyHtml: body,
      open: state.openGroups.has(group.key)
    }).replace('<details class="ev-group fd-group"',
      `<details class="ev-group fd-group" data-cg-details="${esc(group.key)}" style="border-left:4px solid ${color};"`);
  }

  function compareHtml() {
    if (state.compareKeys.length !== 2 || !state.result) return '';
    const groups = state.compareKeys
      .map((key) => state.result.groups.find((g) => g.key === key))
      .filter(Boolean);
    if (groups.length !== 2) return '';
    return `<section class="vs-card">
      <div class="vs-card-head"><span class="vs-card-title">Comparar duas construções</span></div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));margin-top:8px;">
        ${groups.map((group) => `<article class="ev-card">
          <div class="ev-cat">Construção</div>
          <div class="ev-title">${esc(group.label)}</div>
          <div class="ev-muted">${group.count} ocorrência(s) · livros: ${group.byBook.slice(0, 5).map((b) => `${esc(b.bookName)} (${b.count})`).join(' · ') || '—'}</div>
          ${group.frequentObjects.length ? `<div class="ev-muted">Complementos frequentes: ${group.frequentObjects.slice(0, 5).map((o) => `${esc(o.lemma)} (${o.count})`).join(' · ')}</div>` : ''}
          <div>${distributionHtml(group)}</div>
          <div class="ev-row">${group.items.slice(0, 6).map((i) => renderPassagePill(i.book, i.chapter, i.verse)).join('')}</div>
        </article>`).join('')}
      </div>
      <div class="ev-row" style="margin-top:8px;">
        <button type="button" class="ev-btn ghost small" data-cg-compare-clear="1">Limpar comparação</button>
      </div>
    </section>`;
  }

  function controlsHtml() {
    const word = state.word || {};
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.term === r.term ? ' is-active' : ''}" data-cg-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));">
        <label class="ev-field"><span>Palavra (lema, Strong ou português)</span>
          <input class="ev-input" data-cg="term" value="${esc(state.term)}"
            placeholder="Ex.: G4100, πιστεύω ou crer" autocomplete="off"></label>
        <label class="ev-field"><span>Escopo</span>
          <select class="ev-select" data-cg="scope" aria-label="Escopo">
            ${SYNTAX_SCOPES.map((s) => `<option value="${esc(s.id)}"${s.id === state.scope ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-cg-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Montando…' : 'Ver construções'}</button>
        ${word.lemma ? `<span class="ev-muted">Palavra ativa: <strong>${esc(word.surface || word.lemma)}</strong> · ${esc(word.lemma)}${word.translit ? ` · ${esc(word.translit)}` : ''}${word.strong ? ` · ${esc(word.strong)}` : ''}${word.gloss ? ` · “${esc(word.gloss)}”` : ''}</span>` : ''}
      </div>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Montando as construções…',
        message: 'Agrupando todas as ocorrências da palavra pela regência real na base do Texto Original.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Construções Gramaticais',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Escolha uma palavra',
        message: 'Toque numa palavra no Texto Original e depois em “Ver construções”, use uma receita acima ou digite um lema/Strong. Exemplo: πιστεύω (G4100) separa πιστεύω εἰς + acusativo (Jo 3:16) de πιστεύω + dativo (Rm 4:3; Jo 5:24).'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: `Esta tela lê a base do Texto Original já instalada no aparelho. Copie o arquivo macula_bible.db para ${result.expectedPath} (ou para EstudoBiblico/Download e reabra o aplicativo) e tente de novo.`,
        copyableDetail: `Arquivo esperado: ${result.expectedPath}`
      });
    }
    const notes = (result.notes || []).map((n) => `<p class="ev-note">${esc(n)}</p>`).join('');
    if (!result.groups.length) {
      return `${notes}${renderStatusBox({
        kind: 'empty', title: 'Nenhuma ocorrência neste escopo',
        message: 'Confira o lema/Strong ou amplie o escopo (ex.: Antigo Testamento para palavra hebraica).'
      })}`;
    }
    return `
      ${notes}
      <p class="ev-muted"><strong>${result.total}</strong> ocorrência(s) em <strong>${result.groups.length}</strong> construção(ões)
        ${result.truncated ? `— a palavra tem ${result.totalOccurrences} ocorrências no escopo e foram analisadas as primeiras 2000; restrinja o escopo para ver o resto` : ''}.
        Toque numa construção para abrir os versículos; marque duas em “Comparar” para vê-las lado a lado.
        Texto na versão escolhida${state.comparisonLabel ? ` (${esc(state.comparisonLabel)})` : ''}.</p>
      ${compareHtml()}
      <div data-accordion-group="construcoes" style="display:flex;flex-direction:column;gap:9px;">
        ${result.groups.map(groupHtml).join('')}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  function captureOpenGroups() {
    containerEl.querySelectorAll('[data-cg-details]').forEach((details) => {
      const key = details.getAttribute('data-cg-details');
      if (details.open) state.openGroups.add(key);
      else state.openGroups.delete(key);
    });
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    captureOpenGroups();
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:14px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
        <p class="ev-intro">Como a palavra se liga às outras: padrões de regência e de complemento no texto.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: informe o código Strong ou o lema, escolha o escopo e compare duas construções pelos versículos de cada uma. Diferenças de regência registram padrões de uso; sozinhas, não provam distinção doutrinária.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bindControls();
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
    containerEl.querySelectorAll('[data-cg-details]').forEach((details) => {
      details.addEventListener('toggle', () => {
        const key = details.getAttribute('data-cg-details');
        if (details.open) state.openGroups.add(key);
        else state.openGroups.delete(key);
        preserve();
      });
    });
    containerEl.querySelectorAll('[data-cg-group]').forEach((sentinel) => {
      bindAutoLoadSentinel(containerEl, `#${sentinel.id}`, () => {
        const key = sentinel.getAttribute('data-cg-group');
        state.visibleByGroup[key] = (state.visibleByGroup[key] || PAGE_SIZE) + PAGE_SIZE;
        render();
      });
    });
  }

  function bindControls() {
    containerEl.querySelectorAll('[data-cg-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-cg-recipe'));
        if (!recipe) return;
        state.term = recipe.term;
        state.scope = recipe.scope;
        state.word = null;
        runSearch();
      });
    });
    containerEl.querySelectorAll('[data-cg]').forEach((field) => {
      const name = field.getAttribute('data-cg');
      field.addEventListener('input', () => { state[name] = field.value; });
      field.addEventListener('change', () => { state[name] = field.value; });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runSearch(); }
      });
    });
    containerEl.querySelector('[data-cg-run]')?.addEventListener('click', runSearch);
    containerEl.querySelectorAll('[data-cg-compare]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-cg-compare');
        if (state.compareKeys.includes(key)) {
          state.compareKeys = state.compareKeys.filter((k) => k !== key);
        } else {
          state.compareKeys = [...state.compareKeys, key].slice(-2);
        }
        preserve();
        render();
      });
    });
    containerEl.querySelector('[data-cg-compare-clear]')?.addEventListener('click', () => {
      state.compareKeys = [];
      preserve();
      render();
    });
    bindComparisonBibleSelect(containerEl, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      state.verseTexts.clear();
      render();
    });
  }

  render();
  if (!restorePreserved) {
    (async () => {
      if (!state.term) await loadWordFromVerse();
      if (!destroyed && state.term) runSearch();
      else if (!destroyed) render();
    })();
  }

  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; },
    refresh() { render(); },
    getTopbarInfo() { return {}; },
    async navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      // Trocar de passagem troca a palavra ativa (mesma seleção do
      // Texto Original) e remonta as construções dela.
      if (await loadWordFromVerse()) runSearch();
      else render();
    },
    setWord(word) {
      if (!word || (!word.lemma && !word.strong)) return;
      state.word = { ...word };
      state.term = word.strong || word.lemma;
      state.scope = scopeForTerm(state.term, state.scope);
      runSearch();
    }
  };
}
