/**
 * Exegese → Perfil da Tradução (N10 do Lote 11, Fase 2,
 * 19/12/2026).
 *
 * Consistência do tradutor: para o lema/Strong ativo (palavra
 * compartilhada do Texto Original), quantas expressões
 * diferentes cada uma de 1 a 3 Bíblias escolhidas usa nas
 * ocorrências do lema, com exemplos clicáveis. Ocorrências e
 * versículos = Fato; extração da palavra traduzida = Modelo
 * (formas candidatas em português procuradas no versículo),
 * salvo Almeida 1911 no NT, onde o alinhamento JFA11 dá a
 * palavra exata daquela edição (declarado, nunca ARC).
 * Concordância literal ≠ melhor tradução — dito na tela.
 * Análise só ao tocar (não varre na abertura/pré-voo), em lotes
 * com progresso e cancelar; sem popup.
 */
import { formatReference, getBookName } from '../core/canon.js';
import { analyzeWordTranslationConsistency } from '../formats/bible-divergence-service.js';
import {
  getComparisonBibleList, getSelectedComparisonBiblePath,
  readChapterPlainVerses
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const STORAGE_KEY = 'gobible_perfil_traducao_v1';
const preserved = preservedViewState('translator-profile');

const RECIPES = [
  { strong: 'G25', label: 'G25 — agapaō (amar)' },
  { strong: 'H2617', label: 'H2617 — ḥesed (misericórdia)' },
  { strong: 'G5485', label: 'G5485 — charis (graça)' },
  { strong: 'H7965', label: 'H7965 — shalom (paz)' }
];

const SCOPES = [
  ['biblia', 'Bíblia inteira'],
  ['testamento', 'Só o testamento'],
  ['livro', 'Só o livro atual']
];

const METHOD_LABEL = {
  alinhamento: 'alinhamento palavra a palavra da Almeida 1911 (JFA11, só NT)',
  candidatos: 'formas candidatas em português procuradas no versículo',
  frequencia: 'radicais mais frequentes nos versículos (sem candidatas conhecidas)',
  'sem-metodo': 'sem candidatas nem padrão frequente para extrair'
};

function loadPaths(all) {
  const valid = new Set(all.map((b) => b.path));
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(saved)) {
      const picked = saved.filter((p) => valid.has(p)).slice(0, 3);
      if (picked.length) return picked;
    }
  } catch (err) { /* padrão abaixo */ }
  const comparison = getSelectedComparisonBiblePath('perfil-traducao');
  const ordered = [
    ...all.filter((b) => b.path === comparison),
    ...all.filter((b) => b.path !== comparison)
  ];
  return ordered.slice(0, 2).map((b) => b.path);
}

export function mountExegesisTranslatorProfileView({
  containerEl, strong = '', lemma = '',
  book = 43, chapter = 3, verse = 16,
  onNavigateVerse = null, onOpenResource = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const all = getComparisonBibleList();
  // EE-4: análise e escolhas sobrevivem a trocar de aplicação e
  // voltar; palavra nova vinda do Texto Original começa limpa.
  const incomingStrong = String(strong || '').trim().toUpperCase();
  const restorePreserved = Boolean(preserved.result
    && (!incomingStrong || incomingStrong === preserved.strong));
  const state = {
    strong: incomingStrong || preserved.strong || 'G25',
    lemma: String(lemma || (restorePreserved ? preserved.lemma || '' : '')),
    book: Number(book) || 43,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    paths: loadPaths(all),
    scope: preserved.scope || 'biblia',
    sampleSize: preserved.sampleSize || 80,
    busy: false, progress: null, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    stale: restorePreserved
      ? Boolean(preserved.stale)
        || (preserved.scope === 'livro' && preserved.book !== (Number(book) || 43))
      : false,
    openGroups: new Set(restorePreserved ? (preserved.openGroups || []) : [])
  };
  let destroyed = false;
  let runSeq = 0;
  let cancelFlag = false;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      strong: state.strong, lemma: state.lemma,
      book: state.book, chapter: state.chapter, verse: state.verse,
      scope: state.scope, sampleSize: state.sampleSize,
      result: state.result, stale: state.stale,
      openGroups: [...state.openGroups],
      scrollTop: captureEvScroll(containerEl)
    });
  }

  function savePaths() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.paths));
    } catch (err) { /* vale na sessão */ }
  }

  function bibleSelectHtml(idx) {
    const current = state.paths[idx] || '';
    const options = all.map((b) => (
      `<option value="${esc(b.path)}"${b.path === current ? ' selected' : ''}>${esc(b.label)}</option>`
    )).join('');
    return `<label class="ev-field"><span>${idx === 0 ? 'Bíblia 1' : `Bíblia ${idx + 1} (opcional)`}</span>
      <select class="ev-select" data-pt-bible="${idx}" aria-label="Bíblia ${idx + 1}">
        ${idx > 0 ? `<option value=""${current ? '' : ' selected'}>— nenhuma —</option>` : ''}
        ${options}
      </select></label>`;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.strong === r.strong ? ' is-active' : ''}" data-pt-recipe="${esc(r.strong)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:minmax(140px,220px) 1fr;">
        <label class="ev-field"><span>Código Strong</span>
          <input class="ev-input" data-pt-strong="1" value="${esc(state.strong)}"
            placeholder="Ex.: G25 ou H2617" aria-label="Código Strong"></label>
        ${bibleSelectHtml(0)}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));margin-top:8px;">
        ${bibleSelectHtml(1)}
        ${bibleSelectHtml(2)}
      </div>
      <div class="ev-row" style="margin-top:10px;" role="group" aria-label="Escopo">
        ${SCOPES.map(([id, label]) => `<button type="button" class="ev-chip${state.scope === id ? ' is-active' : ''}" data-pt-scope="${id}">${label}${id === 'livro' ? ` (${esc(getBookName(state.book))})` : ''}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Amostra">
        ${[40, 80, 120].map((n) => `<button type="button" class="ev-chip${state.sampleSize === n ? ' is-active' : ''}" data-pt-sample="${n}">Amostra de até ${n}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-pt-run="1" ${state.busy || !all.length ? 'disabled' : ''}>
          ${state.busy ? 'Analisando ocorrências…' : 'Analisar consistência'}</button>
        ${state.busy ? '<button type="button" class="ev-btn ghost" data-pt-cancel="1">Cancelar</button>' : ''}
        <span class="ev-muted">${state.stale
          ? 'Algo mudou — toque em Analisar consistência para refazer.'
          : 'A amostra é espaçada pelo cânon inteiro, não só o começo.'}</span>
      </div>`;
  }

  async function runAnalysis() {
    if (state.busy) return;
    const strongClean = state.strong.trim().toUpperCase();
    if (!/^[GH]\d{1,5}$/.test(strongClean)) {
      state.error = 'Informe um código Strong válido, como G25 (grego) ou H2617 (hebraico).';
      state.errorDetail = '';
      render();
      return;
    }
    const byPath = new Map(all.map((b) => [b.path, b]));
    const bibles = state.paths.map((p) => byPath.get(p)).filter(Boolean);
    if (!bibles.length) {
      state.error = 'Escolha pelo menos uma Bíblia instalada para analisar.';
      state.errorDetail = '';
      render();
      return;
    }
    const seq = ++runSeq;
    cancelFlag = false;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.stale = false;
    state.progress = { done: 0, total: 1, label: '' };
    render();
    try {
      const result = await analyzeWordTranslationConsistency({
        strong: strongClean,
        lemma: state.lemma,
        bibles,
        scope: state.scope,
        book: state.book,
        sampleSize: state.sampleSize,
        readChapter: readChapterPlainVerses,
        onProgress: (done, total, label) => {
          if (destroyed || seq !== runSeq) return;
          state.progress = { done, total, label };
          const el = containerEl.querySelector('[data-pt-progress]');
          if (el) el.innerHTML = progressHtml();
        },
        isCancelled: () => cancelFlag || destroyed || seq !== runSeq
      });
      if (destroyed || seq !== runSeq) return;
      if (result.cancelled) {
        state.stale = true;
      } else {
        state.result = result;
      }
      preserve();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível analisar a consistência agora. Confira a base do Texto Original no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        state.progress = null;
        render();
      }
    }
  }

  function progressHtml() {
    const { done, total, label } = state.progress || { done: 0, total: 1, label: '' };
    const pct = total ? Math.round((done / total) * 100) : 0;
    return `<div class="ev-status" role="status">
      <div class="ev-status-title">Lendo os versículos das ocorrências…</div>
      <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${pct}%;"></div></div>
      <div class="ev-status-msg">${done} de ${total} ${total === 1 ? 'capítulo lido' : 'capítulos lidos'}${label ? ` — ${esc(label)}` : ''}. Você pode cancelar; nada é alterado nos módulos.</div>
    </div>`;
  }

  function bibleCard(result) {
    const rows = result.renderings.map((r) => {
      const pct = Math.round(r.share * 100);
      const examples = r.examples.map((ex) => `
        <div style="margin:4px 0;">
          ${renderPassagePill(ex.book, ex.chapter, ex.verse)}
          <span class="ev-verse">“${esc(ex.text)}”</span>
        </div>`).join('');
      const groupId = `pt-${result.path}-${r.label}`;
      return `<div>
        <div class="ev-kv"><span><strong>${esc(r.label)}</strong></span>
          <span>${r.count} ${r.count === 1 ? 'vez' : 'vezes'} · ${pct}%</span></div>
        <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${pct}%;"></div></div>
        ${renderCollapsibleGroup({
          id: groupId,
          title: `Exemplos de “${r.label}”`,
          summary: r.count > r.examples.length
            ? `${r.examples.length} de ${r.count} versículos`
            : `${r.examples.length} ${r.examples.length === 1 ? 'versículo' : 'versículos'}`,
          bodyHtml: examples,
          open: state.openGroups.has(groupId)
        })}
      </div>`;
    }).join('');
    return `<article class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">${esc(result.label)}</span>
      </div>
      <div class="ev-kv"><span>Ocorrências analisadas</span><span>${result.analyzed}</span></div>
      <div class="ev-kv"><span>Com renderização encontrada</span><span>${result.withRendering}</span></div>
      <div class="ev-kv"><span>Variedade (expressões distintas)</span><span>${result.variety}</span></div>
      <div class="ev-kv"><span>Concordância (mais usada)</span><span>${Math.round(result.concordance * 100)}%</span></div>
      ${result.missingVerses ? `<p class="ev-muted">${result.missingVerses} ${result.missingVerses === 1 ? 'ocorrência' : 'ocorrências'} sem versículo nesta versão (fora da conta).</p>` : ''}
      <p class="ev-muted">Método: ${esc(METHOD_LABEL[result.method] || result.method)}.</p>
      ${rows || '<p class="ev-muted">Nenhuma renderização reconhecida nos versículos lidos — isso não quer dizer que a tradução omitiu a palavra; o método pode não ter reconhecido a forma usada.</p>'}
    </article>`;
  }

  function bodyHtml() {
    if (!all.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma Bíblia instalada',
        message: 'Instale pelo menos uma Bíblia no aparelho para comparar como ela renderiza a palavra.'
      });
    }
    if (state.busy) return `<div data-pt-progress="1">${progressHtml()}</div>`;
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar esta tela',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Cada tradução, um jeito de repetir a palavra',
        message: 'Escolha a palavra (Strong), de 1 a 3 Bíblias e toque em Analisar consistência: você verá quantas expressões diferentes cada uma usa para o mesmo lema, com os versículos de prova.'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: 'A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.',
        copyableDetail: 'Arquivo esperado: macula_bible.db'
      });
    }
    if (!result.sampled) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma ocorrência neste escopo',
        message: `Não encontrei ocorrências de ${esc(state.strong)}${state.scope === 'livro' ? ` em ${esc(getBookName(state.book))}` : ''} na base do Texto Original. Confira o código ou amplie o escopo.`
      });
    }
    return `
      <p class="ev-muted"><strong>${esc(result.lemma || state.strong)}</strong>
        ${result.translit ? `(${esc(result.translit)})` : ''} ${esc(result.strong)}
        ${result.gloss ? `· “${esc(result.gloss)}”` : ''}
        · ${result.scopeTotal} ${result.scopeTotal === 1 ? 'ocorrência' : 'ocorrências'} no escopo${result.truncated ? ' (base consultada até 500)' : ''},
        amostra de ${result.sampled} espaçada pelo cânon.</p>
      <p class="ev-note">Concordância literal não é sinônimo de melhor tradução:
        tradução formal tende a repetir a mesma palavra; tradução dinâmica varia
        conforme o contexto. Compare os exemplos antes de concluir.</p>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));">
        ${result.bibles.map(bibleCard).join('')}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn ghost small" data-pt-biografia="1">Biografia da Palavra</button>
        <span class="ev-muted">Passagem atual: ${esc(formatReference(state.book, state.chapter, state.verse))}</span>
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Formas candidatas em português', license: 'traduções em português agrupadas (RenderizacoesPT), nunca rotuladas ARC' },
        { label: 'Versículos', license: 'Bíblias instaladas escolhidas por você, somente leitura' }
      ])}`;
  }

  function bindControls(root) {
    root.querySelectorAll('[data-pt-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.strong = btn.getAttribute('data-pt-recipe');
        state.lemma = '';
        state.stale = true;
        preserve();
        render();
      });
    });
    const strongInput = root.querySelector('[data-pt-strong]');
    if (strongInput) {
      strongInput.addEventListener('change', () => {
        state.strong = strongInput.value.trim().toUpperCase();
        state.lemma = '';
        state.stale = true;
        preserve();
      });
      strongInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          state.strong = strongInput.value.trim().toUpperCase();
          runAnalysis();
        }
      });
    }
    root.querySelectorAll('[data-pt-bible]').forEach((select) => {
      select.addEventListener('change', () => {
        const idx = Number(select.getAttribute('data-pt-bible')) || 0;
        const next = state.paths.slice();
        next[idx] = select.value;
        state.paths = next.filter(Boolean).slice(0, 3);
        savePaths();
        state.stale = true;
        preserve();
        render();
      });
    });
    root.querySelectorAll('[data-pt-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scope = btn.getAttribute('data-pt-scope');
        state.stale = true;
        preserve();
        render();
      });
    });
    root.querySelectorAll('[data-pt-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sampleSize = Number(btn.getAttribute('data-pt-sample')) || 80;
        state.stale = true;
        preserve();
        render();
      });
    });
    root.querySelector('[data-pt-run]')?.addEventListener('click', runAnalysis);
    root.querySelector('[data-pt-cancel]')?.addEventListener('click', () => {
      cancelFlag = true;
    });
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="overflow-y:auto;max-height:100%;box-sizing:border-box;padding:12px;">
              ${controlsHtml()}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bindControls(containerEl);
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
    containerEl.querySelectorAll('details.ev-group[id]').forEach((details) => {
      details.addEventListener('toggle', () => {
        if (details.open) state.openGroups.add(details.id);
        else state.openGroups.delete(details.id);
        preserve();
      });
    });
    containerEl.querySelector('[data-pt-biografia]')?.addEventListener('click', () => {
      preserve();
      if (typeof onOpenResource === 'function') {
        onOpenResource('biografia-palavra', {
          token: { strong: state.strong, lemma: state.lemma }
        });
      }
    });
  }

  render();
  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; cancelFlag = true; },
    refresh() { render(); },
    getTopbarInfo() { return {}; },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      if (state.scope === 'livro') state.stale = true;
      render();
    }
  };
}
