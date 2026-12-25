/**
 * Exegese → AT × LXX × NT (N1 do Lote 10, Fase 2, 19/12/2026).
 *
 * Hebraico, Septuaginta de Rahlfs e grego do NT lado a lado para
 * os pares entre Testamentos das referências cruzadas, com lemas
 * compartilhados LXX × NT destacados e percentual de sobreposição
 * (fórmula declarada). Versão de comparação escolhível (nunca ARC
 * fixa), sem popup; sem o módulo da Septuaginta, só essa coluna
 * degrada com aviso em pt-BR.
 */
import { formatReference } from '../core/canon.js';
import {
  getCrossTestamentPairs, loadOtLxxNtPair
} from '../formats/ot-lxx-nt-service.js';
import { normalizeGreekLemma } from '../formats/original-lexicon-analytics.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderPassagePill, bindPassagePills, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'at-lxx-nt';

const RECIPES = [
  { id: 'hb10', label: 'Hb 10:5 ↔ Sl 40:6', book: 58, chapter: 10, verse: 5 },
  { id: 'mt1', label: 'Mt 1:23 ↔ Is 7:14', book: 40, chapter: 1, verse: 23 },
  { id: 'at15', label: 'At 15:16–17 ↔ Am 9:11–12', book: 44, chapter: 15, verse: 16 },
  { id: 'rm10', label: 'Rm 10:13 ↔ Jl 2:32', book: 45, chapter: 10, verse: 13 }
];

const preserved = preservedViewState('ot-lxx-nt');

export function mountExegesisOtLxxNtView({
  containerEl,
  book = 58, chapter = 10, verse = 5,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const incomingKey = `${Number(book) || 58}:${Number(chapter) || 1}:${Number(verse) || 1}`;
  const restorePreserved = Boolean(preserved.pairs && preserved.targetKey === incomingKey);
  const state = {
    book: Number(book) || 58,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    busy: false, error: '', errorDetail: '',
    pairs: restorePreserved ? preserved.pairs : null,
    xrefAvailable: restorePreserved ? preserved.xrefAvailable !== false : true,
    activePairId: restorePreserved ? (preserved.activePairId || '') : '',
    detail: restorePreserved ? (preserved.detail || null) : null,
    verseTexts: new Map(), verseLoading: new Set(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: `${state.book}:${state.chapter}:${state.verse}`,
      pairs: state.pairs, xrefAvailable: state.xrefAvailable,
      activePairId: state.activePairId, detail: state.detail,
      scrollTop: captureEvScroll(containerEl)
    });
  }

  async function runSearch() {
    if (state.busy) return;
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.detail = null;
    render();
    try {
      const found = await getCrossTestamentPairs(
        state.book, state.chapter, state.verse
      );
      if (destroyed || seq !== runSeq) return;
      state.pairs = found.pairs;
      state.xrefAvailable = found.xrefAvailable;
      const pairs = found.pairs;
      const active = pairs.find((p) => p.id === state.activePairId) || pairs[0];
      state.activePairId = active ? active.id : '';
      if (active) {
        state.detail = await loadOtLxxNtPair(active);
        if (destroyed || seq !== runSeq) return;
      }
      preserved.targetKey = `${state.book}:${state.chapter}:${state.verse}`;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.pairs = null;
      state.error = 'Não foi possível montar o comparador agora. Confira os módulos de referências cruzadas e da Septuaginta no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  async function selectPair(pairId) {
    const pair = (state.pairs || []).find((p) => p.id === pairId);
    if (!pair || state.busy) return;
    const seq = ++runSeq;
    state.activePairId = pairId;
    state.busy = true;
    render();
    try {
      const detail = await loadOtLxxNtPair(pair);
      if (destroyed || seq !== runSeq) return;
      state.detail = detail;
      preserve();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.error = 'Não foi possível carregar este par agora. Tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function verseTextFor(ref) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${ref.book}|${ref.chapter}|${ref.verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    if (!state.verseLoading.has(key)) {
      state.verseLoading.add(key);
      readVersePlainText(state.comparisonPath, ref.book, ref.chapter, ref.verse)
        .then((text) => { state.verseTexts.set(key, text || ''); })
        .catch(() => { state.verseTexts.set(key, ''); })
        .finally(() => {
          state.verseLoading.delete(key);
          if (!destroyed) render();
        });
    }
    return null;
  }

  function comparisonLine(ref) {
    const text = verseTextFor(ref);
    if (text === null) {
      return '<div class="ev-muted">Lendo o texto na versão escolhida…</div>';
    }
    if (!text) {
      return '<div class="ev-muted">Sem texto deste versículo na versão escolhida.</div>';
    }
    return `<div class="ev-verse">“${esc(text)}”
      <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span></div>`;
  }

  function originalColumn({ title, ref, verses, rtl = false, sharedKeys = null }) {
    const semTexto = !(verses || []).some((entry) => entry.tokens && entry.tokens.length);
    const body = semTexto
      ? '<div class="ev-muted">Sem texto original registrado para este versículo.</div>'
      : (verses || []).map((entry) => {
      const tokensHtml = entry.tokens.map((tok) => {
        const shared = sharedKeys
          && sharedKeys.has(normalizeGreekLemma(tok.lemma));
        const titleAttr = tok.lemma
          ? ` title="lema ${esc(tok.lemma)}${tok.gloss ? ` · ${esc(tok.gloss)}` : ''}"` : '';
        return shared
          ? `<mark${titleAttr}>${esc(tok.surface)}</mark>`
          : `<span${titleAttr}>${esc(tok.surface)}</span>`;
      }).join(' ');
      return `<div class="ev-original"${rtl ? ' dir="rtl" style="text-align:right;"' : ''}>
        ${tokensHtml || '<span class="ev-muted">Sem texto original registrado para este versículo.</span>'}
      </div>`;
    }).join('');
    const gloss = (verses || []).flatMap((v) => v.tokens)
      .filter((t) => t.gloss)
      .map((t) => `${t.surface} “${t.gloss}”`)
      .join(' · ');
    return `<article class="ev-card">
      <div class="ev-cat">${esc(title)}</div>
      <div class="ev-card-head">${renderPassagePill(ref.book, ref.chapter, ref.verse)}</div>
      ${body}
      ${gloss ? `<div class="ev-muted">${esc(gloss)}</div>` : ''}
      ${comparisonLine(ref)}
    </article>`;
  }

  function detailHtml() {
    const detail = state.detail;
    if (!detail) return '';
    const { pair } = detail;
    const sharedKeys = new Set(detail.sharedLemmas.map(normalizeGreekLemma));
    const lxxColumn = detail.lxx.available
      ? originalColumn({
        title: `Septuaginta (LXX)${detail.lxx.bookNamePt ? ` — ${detail.lxx.bookNamePt}` : ''}`,
        ref: pair.at,
        verses: detail.lxx.verses,
        sharedKeys
      })
      : `<article class="ev-card">
          <div class="ev-cat">Septuaginta (LXX)</div>
          <div class="ev-card-head">${renderPassagePill(pair.at.book, pair.at.chapter, pair.at.verse)}</div>
          <div class="ev-muted">${esc(detail.lxx.message)}</div>
        </article>`;
    return `
      ${!detail.dbAvailable ? renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: `A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.expectedPath} (ou para EstudoBiblico/Download e reabra o aplicativo).`,
        copyableDetail: `Arquivo esperado: ${detail.expectedPath}`
      }) : ''}
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));">
        ${originalColumn({
          title: 'AT Hebraico', ref: pair.at, verses: detail.atVerses, rtl: true
        })}
        ${lxxColumn}
        ${originalColumn({
          title: 'NT Grego', ref: pair.nt, verses: detail.ntVerses, sharedKeys
        })}
      </div>
      ${detail.lxx.versificationNote
        ? `<p class="ev-note">${esc(detail.lxx.versificationNote)}</p>` : ''}
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Proximidade LXX × NT</span></div>
        <p class="ev-muted" style="margin-top:8px;">
          lemas de conteúdo compartilhados:
          <strong>${detail.sharedLemmas.length ? esc(detail.sharedLemmas.join(' · ')) : 'nenhum'}</strong>
          (destacados nos textos gregos acima).<br>
          sobreposição: <strong>${detail.pctNt}%</strong>
          dos ${detail.ntLemmaCount} ${detail.ntLemmaCount === 1 ? 'lema' : 'lemas'} de conteúdo do NT aparecem na LXX deste trecho
          (LXX: ${detail.lxxLemmaCount} ${detail.lxxLemmaCount === 1 ? 'lema' : 'lemas'}; índice de Jaccard ${detail.jaccard}%).
          <br>${esc(detail.verdict)}
          <br>Semelhança lexical não prova, sozinha, que o autor do NT copiou a Septuaginta:
          ele pode ter traduzido o hebraico ou citado de memória.</p>
      </section>`;
  }

  function controlsHtml() {
    const pairPills = state.pairs && state.pairs.length > 1
      ? `<div class="ev-row" style="margin-top:8px;" role="group" aria-label="Pares entre Testamentos">
          ${state.pairs.map((p) => `<button type="button" class="ev-chip${p.id === state.activePairId ? ' is-active' : ''}" data-ol-pair="${esc(p.id)}">${esc(p.ntLabel)} ↔ ${esc(p.atLabel)}</button>`).join('')}
          ${state.pairs.length >= 12 ? '<span class="ev-muted">12 pares mais votados.</span>' : ''}
        </div>`
      : '';
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.book === r.book && state.chapter === r.chapter && state.verse === r.verse ? ' is-active' : ''}" data-ol-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <p class="ev-muted" style="margin-top:8px;">Versículo ativo:
        <strong>${esc(formatReference(state.book, state.chapter, state.verse))}</strong>
        (troque pela 2.ª caixa, pelo menu ⋮ do versículo ou por uma receita).
        Pares vêm das referências cruzadas instaladas, ordenados por votos.</p>
      ${pairPills}`;
  }

  function bodyHtml() {
    if (state.busy && !state.detail) {
      return renderStatusBox({
        kind: 'loading', title: 'Montando os três textos…',
        message: 'Buscando os pares entre Testamentos e lendo hebraico, Septuaginta e grego do NT.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'AT × LXX × NT',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    if (!state.pairs) {
      return renderStatusBox({
        kind: 'empty', title: 'Hebraico × Septuaginta × NT',
        message: 'Compare o texto hebraico, a tradução grega antiga (Septuaginta) e a citação no Novo Testamento, com os lemas compartilhados destacados.'
      });
    }
    if (!state.pairs.length) {
      if (!state.xrefAvailable) {
        return renderStatusBox({
          kind: 'error', title: 'Módulo de referências cruzadas não encontrado',
          message: 'Os pares entre Testamentos vêm do módulo ReferenciasCruzadas.ebapp. Ele baixa sozinho da pasta Go Bible do Drive quando houver internet; depois toque numa receita.',
          copyableDetail: 'Arquivo esperado: ReferenciasCruzadas.ebapp em EstudoBiblico/Download'
        });
      }
      return renderStatusBox({
        kind: 'empty', title: 'Sem par entre Testamentos aqui',
        message: `As referências cruzadas instaladas não ligam ${formatReference(state.book, state.chapter, state.verse)} ao outro Testamento. Experimente Hb 10:5, Mt 1:23 ou At 15:16 nas receitas acima.`
      });
    }
    return detailHtml();
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:14px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
      
      ${bodyHtml()}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Septuaginta de Rahlfs (lxx-morph)', license: 'CC BY 4.0, módulo LXXMorfologia quando instalado' },
        { label: 'Referências cruzadas OpenBible', license: 'CC BY 4.0, módulo ReferenciasCruzadas' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    containerEl.querySelectorAll('[data-ol-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-ol-recipe'));
        if (!recipe) return;
        state.book = recipe.book;
        state.chapter = recipe.chapter;
        state.verse = recipe.verse;
        state.activePairId = '';
        runSearch();
      });
    });
    containerEl.querySelectorAll('[data-ol-pair]').forEach((btn) => {
      btn.addEventListener('click', () => selectPair(btn.getAttribute('data-ol-pair')));
    });
    bindComparisonBibleSelect(containerEl, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      state.verseTexts.clear();
      render();
    });
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
  }

  render();
  if (!restorePreserved) runSearch();

  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; },
    refresh() { runSearch(); },
    getTopbarInfo() { return {}; },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      state.activePairId = '';
      runSearch();
    }
  };
}
