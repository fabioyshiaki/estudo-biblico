/**
 * Estúdio Visual → Busca por Construção (Item 16 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Busca por relação, não por palavra isolada: ação/verbo + objeto +
 * voz + agente expresso/oculto + caso + escopo, sobre a base do Texto
 * Original já instalada no aparelho. Resultados agrupados pela
 * construção real, grupos nascendo fechados, rolagem infinita com
 * "Fim da lista", texto na versão de comparação escolhida pelo Fabio
 * (nunca ARC fixa) e selos Fato/Inferência/Modelo com a prova.
 * Sem popup: referência abre pelo onNavigateVerse (regra do painel).
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker } from '../core/auto-load-more.js';
import {
  searchSyntaxPattern, SYNTAX_SCOPES
} from '../formats/syntax-pattern-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'busca-construcao';
const PAGE_SIZE = 12;

const RECIPES = Object.freeze([
  {
    id: 'perdoar-pecado', label: 'Perdoar + pecado (passiva sem agente × ativa)',
    verb: 'G863', object: 'G266', voice: 'any', agent: 'any',
    objectCase: 'any', scope: 'nt'
  },
  {
    id: 'crer', label: 'Crer + em/a (construções de πιστεύω)',
    verb: 'G4100', object: '', voice: 'any', agent: 'any',
    objectCase: 'any', scope: 'nt'
  },
  {
    id: 'envio-finalidade', label: 'Verbo de envio + finalidade (ἀποστέλλω + ἵνα)',
    verb: 'G649', object: '', voice: 'any', agent: 'any',
    objectCase: 'any', scope: 'nt'
  },
  {
    id: 'amar-deus', label: 'Amar + Deus',
    verb: 'G25', object: 'G2316', voice: 'any', agent: 'any',
    objectCase: 'any', scope: 'nt'
  }
]);

function stripAccents(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function highlightTerms(text, terms) {
  const cleanTerms = [...new Set((terms || [])
    .map((t) => stripAccents(t).toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((t) => t.length >= 3))];
  if (!text || !cleanTerms.length) return esc(text);
  return String(text).split(/(\s+)/).map((part) => {
    const word = stripAccents(part).toLowerCase().replace(/[^a-z0-9]/g, '');
    const hit = cleanTerms.some((t) => word.startsWith(t.slice(0, Math.max(3, t.length - 2))));
    return hit ? `<mark>${esc(part)}</mark>` : esc(part);
  }).join('');
}

function highlightOriginal(text, surfaces) {
  const wanted = new Set((surfaces || []).filter(Boolean)
    .map((s) => String(s).replace(/[.,;·:!?()[\]{}«»"']/g, '')));
  if (!text || !wanted.size) return esc(text);
  return String(text).split(/\s+/).map((word) => {
    const clean = word.replace(/[.,;·:!?()[\]{}«»"']/g, '');
    return wanted.has(clean) ? `<mark>${esc(word)}</mark>` : esc(word);
  }).join(' ');
}

export function renderSyntaxSearchTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    verb: '', object: '', voice: 'any', agent: 'any',
    objectCase: 'any', scope: 'nt', book: 45,
    busy: false, error: '', errorDetail: '', result: null,
    visibleByGroup: {}, openGroups: new Set(),
    verseTexts: new Map(), verseLoading: new Set(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  // EE-7a: construção/filtros/grupos/resultado preservados ao sair
  // e voltar na mesma abertura (esta tela não busca sozinha ao abrir).
  const preserved = preservedViewState('vs-busca-construcao');
  const incomingKey = `${Number(opts.initialBook) || 0}:${Number(opts.initialChapter) || 0}:${Number(opts.initialVerse) || 0}`;
  const canRestore = Boolean(preserved.snapshot && preserved.incomingKey === incomingKey);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  function savePreserved() {
    preserved.incomingKey = incomingKey;
    preserved.snapshot = {
      verb: state.verb, object: state.object, voice: state.voice,
      agent: state.agent, objectCase: state.objectCase,
      scope: state.scope, book: state.book, result: state.result,
      visibleByGroup: state.visibleByGroup, openGroups: state.openGroups
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  let runSeq = 0;

  const selectHtml = (name, label, value, options) => `
    <label class="ev-field"><span>${esc(label)}</span>
      <select class="ev-select" data-ss="${name}" aria-label="${esc(label)}">
        ${options.map(([id, text]) => `<option value="${esc(id)}"${id === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}
      </select>
    </label>`;

  const controlsHtml = () => `
    <div class="ev-row" style="margin-bottom:8px;">
      ${RECIPES.map((r) => `<button type="button" class="ev-chip" data-ss-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
    </div>
    <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));">
      <label class="ev-field"><span>Ação / verbo (lema, Strong ou português)</span>
        <input class="ev-input" data-ss="verb" value="${esc(state.verb)}"
          placeholder="Ex.: perdoar, G863 ou ἀφίημι" autocomplete="off"></label>
      <label class="ev-field"><span>Objeto / complemento (opcional)</span>
        <input class="ev-input" data-ss="object" value="${esc(state.object)}"
          placeholder="Ex.: pecado, G266 ou ἁμαρτία" autocomplete="off"></label>
      ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
    </div>
    <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:8px;">
      ${selectHtml('voice', 'Voz', state.voice, [
        ['any', 'Qualquer voz'], ['active', 'Ativa'], ['middle', 'Média'],
        ['passive', 'Passiva'],
        ['passive-no-agent', 'Passiva sem agente expresso']
      ])}
      ${selectHtml('agent', 'Agente', state.agent, [
        ['any', 'Expresso ou oculto'], ['expressed', 'Só agente expresso'],
        ['hidden', 'Só agente oculto']
      ])}
      ${selectHtml('objectCase', 'Caso do complemento', state.objectCase, [
        ['any', 'Qualquer caso'], ['accusative', 'Acusativo'],
        ['dative', 'Dativo'], ['genitive', 'Genitivo'],
        ['nominative', 'Nominativo'], ['prepositional', 'Com preposição']
      ])}
      ${selectHtml('scope', 'Escopo', state.scope,
        SYNTAX_SCOPES.map((s) => [s.id, s.label]))}
      ${state.scope === 'book' ? selectHtml('book', 'Livro', String(state.book),
        CANON_BOOKS.filter((b) => b.id <= 66)
          .map((b) => [String(b.id), b.name])) : ''}
    </div>
    <div class="ev-row" style="margin-top:10px;">
      <button type="button" class="ev-btn" data-ss-run="1" ${state.busy ? 'disabled' : ''}>
        ${state.busy ? 'Buscando…' : 'Buscar por construção'}</button>
      <span class="ev-muted">A Septuaginta não entra nesta busca: o módulo dela é consultado por versículo, sem índice de concordância.</span>
    </div>`;

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-ss-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-ss-recipe'));
        if (!recipe) return;
        Object.assign(state, {
          verb: recipe.verb, object: recipe.object, voice: recipe.voice,
          agent: recipe.agent, objectCase: recipe.objectCase, scope: recipe.scope
        });
        runSearch();
      });
    });
    root.querySelectorAll('[data-ss]').forEach((field) => {
      const name = field.getAttribute('data-ss');
      field.addEventListener('input', () => {
        state[name] = name === 'book' ? Number(field.value) || 45 : field.value;
      });
      field.addEventListener('change', () => {
        state[name] = name === 'book' ? Number(field.value) || 45 : field.value;
        if (name === 'scope') render();
      });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runSearch(); }
      });
    });
    root.querySelector('[data-ss-run]')?.addEventListener('click', runSearch);
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      verseLoader.clear();
      render();
    });
  }

  async function runSearch() {
    if (state.busy) return;
    if (!String(state.verb || '').trim()) {
      state.error = 'Informe a ação/verbo para buscar: um lema no original, um código Strong (ex.: G4100) ou uma palavra em português (ex.: perdoar).';
      state.errorDetail = '';
      state.result = null;
      render();
      return;
    }
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.visibleByGroup = {};
    state.openGroups = new Set();
    render();
    try {
      const result = await searchSyntaxPattern({
        verbText: state.verb, objectText: state.object,
        voice: state.voice, agent: state.agent,
        objectCase: state.objectCase, scope: state.scope, book: state.book
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível buscar por construção agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(item) {
    if (!item) return null;
    return verseLoader.textFor(item.book, item.chapter, item.verse);
  }

  function itemCard(item) {
    const verseText = verseTextFor(item);
    const terms = [state.verb, state.object];
    const objectLine = item.object
      ? `${item.prep ? `${esc(item.prep.surface)} (${esc(item.prep.lemma)}) + ` : ''}<strong>${esc(item.object.surface)}</strong> · ${esc(item.object.lemma)}${item.object.strong ? ` · ${esc(item.object.strong)}` : ''}${item.object.casePt ? ` · ${esc(item.object.casePt)}` : ''}${item.object.gloss ? ` · “${esc(item.object.gloss)}”` : ''}`
      : 'sem complemento expresso neste versículo';
    return `<article class="ev-card">
      <div class="ev-card-head">
        ${renderPassagePill(item.book, item.chapter, item.verse)}
      </div>
      <div class="ev-verse">${verseText === null
        ? '<span class="ev-muted">Lendo o texto na versão escolhida…</span>'
        : verseText
          ? `“${highlightTerms(verseText, terms)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
          : '<span class="ev-muted">Sem texto deste versículo na versão escolhida (versão incompleta ou versículo ausente nela).</span>'}</div>
      <div class="ev-original"${item.isRtl ? ' dir="rtl" style="text-align:right;"' : ''}>${highlightOriginal(item.originalText, [item.verb.surface, item.object && item.object.surface])}</div>
      <div class="ev-muted"><strong>${esc(item.verb.surface)}</strong> · ${esc(item.verb.lemma)}${item.verb.strong ? ` · ${esc(item.verb.strong)}` : ''}
        · ${esc(item.verb.morphPt || item.verb.voicePt || '')}${item.verb.gloss ? ` · “${esc(item.verb.gloss)}”` : ''}<br>
        Complemento: ${objectLine}<br>
        ${esc(item.agentLabel)}${item.participants ? `<br>Participantes: ${esc(item.participants)}` : ''}
        ${item.complementCandidates > 1 ? `<br>Complemento escolhido entre ${item.complementCandidates} candidatos no versículo (o mais próximo do verbo) — confira no texto original.` : ''}
      </div>
    </article>`;
  }

  function groupHtml(group, groupIndex) {
    const visible = state.visibleByGroup[group.key] || PAGE_SIZE;
    const shown = group.items.slice(0, visible);
    const maxBook = Math.max(1, ...group.byBook.map((b) => b.count));
    const distribution = group.byBook.slice(0, 8).map((b) => `
      <div class="ev-kv"><span>${esc(b.bookName)}</span><span>${b.count}</span></div>
      <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${Math.round((b.count / maxBook) * 100)}%"></div></div>
    `).join('');
    const objects = group.frequentObjects.length
      ? `<div class="ev-row">${group.frequentObjects.map((o) => `<span class="ev-chip">${esc(o.lemma)}${o.gloss ? ` “${esc(o.gloss)}”` : ''} · ${o.count}</span>`).join('')}</div>`
      : '';
    const body = `
      <div class="ev-muted">Construção e ocorrências lidas na base do Texto Original.
        ${group.items.some((i) => !i.agentExpressed && i.verb.voiceKind === 'passive')
          ? `Agente oculto: a passiva não nomeia quem age — chamar de “passivo divino” é interpretação, não dado do texto.`
          : ''}</div>
      ${objects}
      <div>${distribution}</div>
      ${group.byBook.length > 8 ? `<p class="ev-muted" style="margin:0;">Distribuição nos 8 livros com mais ocorrências, de ${group.byBook.length} livros no total.</p>` : ''}
      <div class="ev-grid">${shown.map(itemCard).join('')}</div>
      ${visible < group.items.length
        ? buildAutoLoadSentinelHtml({ id: `ss-sentinel-${groupIndex}`, attrs: `data-ss-group="${esc(group.key)}"` })
        : renderEndOfList(`Fim da lista — ${group.items.length} ${group.items.length === 1 ? 'ocorrência' : 'ocorrências'} nesta construção.`)}`;
    return renderCollapsibleGroup({
      title: group.label,
      summary: `${group.count} ${group.count === 1 ? 'ocorrência' : 'ocorrências'}`,
      bodyHtml: body,
      open: state.openGroups.has(group.key)
    }).replace('<details class="ev-group fd-group"',
      `<details class="ev-group fd-group" data-ss-details="${esc(group.key)}"`);
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Buscando por construção…',
        message: 'Consultando a base do Texto Original no aparelho e agrupando pela construção encontrada.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível buscar',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Busque por relação, não por palavra solta',
        message: 'Combine ação, objeto, voz e agente — ou toque numa receita pronta acima. Exemplo: “perdoar + pecado” separa a passiva sem agente expresso (Mt 9:2; Mc 2:5; Lc 5:20; Lc 7:48) da ativa (Jo 20:23).'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: `A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.expectedPath} (ou para EstudoBiblico/Download e reabra o aplicativo) e tente de novo.`,
        copyableDetail: `Arquivo esperado: ${result.expectedPath}`
      });
    }
    const notes = (result.notes || []).map((n) => `<p class="ev-note">${esc(n)}</p>`).join('');
    if (!result.groups.length) {
      return `${notes}${renderStatusBox({
        kind: 'empty', title: 'Nenhuma ocorrência com esses filtros',
        message: result.totalOccurrences
          ? `A palavra aparece ${result.totalOccurrences} ${result.totalOccurrences === 1 ? 'vez' : 'vezes'} no escopo, mas nenhuma ocorrência passou pelos filtros de voz/agente/caso/objeto. Afrouxe um filtro e busque de novo.`
          : 'Nenhuma ocorrência neste escopo. Confira o lema/Strong ou amplie o escopo.'
      })}`;
    }
    const resolved = result.resolvedVerb.map((l) => `${l.lemma}${l.strong ? ` (${l.strong})` : ''}`).join(' · ');
    return `
      ${notes}
      <p class="ev-muted"><strong>${result.total}</strong> ${result.total === 1 ? 'ocorrência' : 'ocorrências'} em <strong>${result.groups.length}</strong> ${result.groups.length === 1 ? 'construção' : 'construções'}
        de ${esc(resolved)}${result.truncated ? ` — a palavra tem ${result.totalOccurrences} ocorrências no escopo e a busca analisou as primeiras ${result.totalOccurrences > 2000 ? 2000 : result.totalOccurrences}; restrinja o escopo para ver o resto` : ''}.
        Texto exibido na versão escolhida${state.comparisonLabel ? ` (${esc(state.comparisonLabel)})` : ''}; trocar a versão atualiza os textos sem perder a busca.</p>
      <div data-accordion-group="busca-construcao" style="display:flex;flex-direction:column;gap:9px;">
        ${result.groups.map(groupHtml).join('')}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  function captureOpenGroups() {
    container.querySelectorAll('[data-ss-details]').forEach((details) => {
      const key = details.getAttribute('data-ss-details');
      if (details.open) state.openGroups.add(key);
      else state.openGroups.delete(key);
    });
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    captureOpenGroups();
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Ação + objeto + voz + agente, agrupado pela construção real do Texto Original.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">A busca lê a análise gramatical do Texto Original no aparelho e agrupa pelo que realmente aparece: voz do verbo, agente expresso ou oculto e caso do complemento. Quando há mais de um complemento possível no versículo, o cartão declara a escolha. O texto ao lado é o da versão de comparação que você escolher.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    container.querySelectorAll('[data-ss-details]').forEach((details) => {
      details.addEventListener('toggle', () => {
        const key = details.getAttribute('data-ss-details');
        if (details.open) state.openGroups.add(key);
        else state.openGroups.delete(key);
        savePreserved();
      });
    });
    container.querySelectorAll('[data-ss-group]').forEach((sentinel) => {
      sentinels.track(bindAutoLoadSentinel(container, `#${sentinel.id}`, () => {
        const key = sentinel.getAttribute('data-ss-group');
        state.visibleByGroup[key] = (state.visibleByGroup[key] || PAGE_SIZE) + PAGE_SIZE;
        render();
      }));
    });
    savePreserved();
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Busca por Construção',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => { state.result = null; state.error = ''; render(); }
    });
  }
  render();
  return () => { savePreserved(); destroyed = true; runSeq += 1; verseLoader.dispose(); sentinels.clearAll(); };
}
