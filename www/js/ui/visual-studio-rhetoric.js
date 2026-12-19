/**
 * Estúdio Visual → Estrutura Retórica (Item 20 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Detector de inclusio, paralelismo, quiasmo/espelho e fórmulas
 * refrão em qualquer perícope (motor rhetoric-detector-service),
 * com diagrama de blocos e arcos ligando os pares, escore de
 * confiança sempre visível e as repetições exatas que sustentam cada
 * par. Tocar num bloco destaca o par e mostra os dois trechos lado a
 * lado na versão de comparação escolhida. Em Apocalipse, a análise
 * documentada do módulo RetoricaApocalipse entra como referência.
 * Selos: repetições = Fato; estrutura/escore = Modelo; intenção =
 * Inferência. Sem popup.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import {
  detectRhetoric, listBookPericopes
} from '../formats/rhetoric-detector-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'estrutura-retorica';
const PAIR_COLORS = ['#b45309', '#047857', '#6d28d9', '#b91c1c', '#0e7490', '#a21caf', '#854d0e', '#1d4ed8'];
const SOURCE_LABELS = {
  bsb: 'BSB traduzida', ust: 'UST traduzida', classicas: 'Perícopes Clássicas PT'
};

export function renderRhetoricTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    book: Number(opts.initialBook) || 1,
    chapterStart: Number(opts.initialChapter) || 1,
    verseStart: Number(opts.initialVerse) || 1,
    chapterEnd: Number(opts.initialChapter) || 1,
    verseEnd: (Number(opts.initialVerse) || 1) + 10,
    unitMode: 'blocos',
    sourceId: 'bsb',
    pericopes: null,
    busy: false, error: '', errorDetail: '', result: null,
    structureId: '', selectedUnit: -1,
    zoom: 1,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    verseTexts: new Map(), verseLoading: new Set()
  };
  if (!opts.initialBook) {
    // Receita de aceite como ponto de partida: os dias de Gênesis 1.
    Object.assign(state, {
      book: 1, chapterStart: 1, verseStart: 1, chapterEnd: 2, verseEnd: 3
    });
  }
  // EE-7a: trecho/estrutura selecionada/resultado preservados ao
  // sair e voltar na mesma abertura; passagem nova recarrega.
  const preserved = preservedViewState('vs-estrutura-retorica');
  const incomingKey = `${Number(opts.initialBook) || 0}:${Number(opts.initialChapter) || 0}:${Number(opts.initialVerse) || 0}`;
  const canRestore = Boolean(preserved.snapshot && preserved.incomingKey === incomingKey);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  const restoredResult = canRestore && Boolean(state.result);
  function savePreserved() {
    preserved.incomingKey = incomingKey;
    preserved.snapshot = {
      book: state.book, chapterStart: state.chapterStart,
      verseStart: state.verseStart, chapterEnd: state.chapterEnd,
      verseEnd: state.verseEnd, unitMode: state.unitMode,
      sourceId: state.sourceId, pericopes: state.pericopes,
      result: state.result, structureId: state.structureId,
      selectedUnit: state.selectedUnit, zoom: state.zoom
    };
  }
  let destroyed = false;
  let runSeq = 0;

  async function loadPericopes() {
    const data = await listBookPericopes(state.book, state.sourceId)
      .catch(() => null);
    if (destroyed) return;
    state.pericopes = data;
    render();
  }

  async function run() {
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    render();
    try {
      const result = await detectRhetoric({
        book: state.book,
        chapterStart: state.chapterStart,
        verseStart: state.verseStart,
        chapterEnd: state.chapterEnd,
        verseEnd: state.verseEnd,
        unitMode: state.unitMode
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      state.structureId = result.structures.length
        ? result.structures[0].id : '';
      state.selectedUnit = -1;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível analisar a estrutura deste trecho agora. Tente de novo.';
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

  function verseTextFor(ref) {
    if (!ref) return null;
    return verseLoader.textFor(ref.book, ref.chapter, ref.verse);
  }

  function unitTextHtml(unit) {
    const parts = unit.verseRefs.map((ref) => {
      const text = verseTextFor(ref);
      return `<div class="ev-verse"><strong>${esc(ref.verse)}</strong> ${
        text === null ? 'carregando…'
          : text ? esc(text) : '(sem texto nesta versão)'}</div>`;
    }).join('');
    return `<article class="ev-card">
      <div class="ev-card-head">
        ${renderPassagePill(unit.book, unit.chapter, unit.verse, unit.label)}
        <span class="ev-muted">${esc(state.comparisonLabel || 'versão escolhida')}</span>
      </div>
      ${parts}
      <div class="ev-original"${state.result && state.result.isRtl ? ' dir="rtl" style="text-align:right;"' : ''}>${esc(unit.originalText)}</div>
    </article>`;
  }

  function controlsHtml() {
    const numField = (name, label, value) => `
      <label class="ev-field"><span>${esc(label)}</span>
        <input class="ev-input" type="number" min="1" data-rh="${name}" value="${value}"></label>`;
    const pericopeOptions = state.pericopes && state.pericopes.available
      ? state.pericopes.items.map((item, i) => `
        <option value="${i}">${esc(formatReference(state.book, item.chapterStart, item.verseStart))} — ${esc(item.title || 'Perícope')}</option>`).join('')
      : '';
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        <button type="button" class="ev-chip" data-rh-recipe="gn1">Gênesis 1 — os dias (1-3 × 4-6, 7.º fora)</button>
        <button type="button" class="ev-chip" data-rh-recipe="sl19">Salmo 19 — inclusio?</button>
        <button type="button" class="ev-chip" data-rh-recipe="ap1">Apocalipse 1 — com a análise documentada</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-rh="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        ${numField('chapterStart', 'Capítulo inicial', state.chapterStart)}
        ${numField('verseStart', 'Do versículo', state.verseStart)}
        ${numField('chapterEnd', 'Capítulo final', state.chapterEnd)}
        ${numField('verseEnd', 'Até o versículo', state.verseEnd)}
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão de exibição' })}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-top:8px;">
        <label class="ev-field"><span>Fonte de períopes</span>
          <select class="ev-select" data-rh="sourceId" aria-label="Fonte de períopes">
            ${Object.entries(SOURCE_LABELS).map(([id, label]) => `
              <option value="${id}"${id === state.sourceId ? ' selected' : ''}>${esc(label)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Perícope do livro (preenche o trecho)</span>
          <select class="ev-select" data-rh="pericope" aria-label="Perícope do livro" ${pericopeOptions ? '' : 'disabled'}>
            <option value="">${pericopeOptions ? 'Escolher perícope…' : 'Módulo de períopes não encontrado'}</option>
            ${pericopeOptions}
          </select></label>
        <label class="ev-field"><span>Unidades da análise</span>
          <select class="ev-select" data-rh="unitMode" aria-label="Unidades da análise">
            <option value="blocos"${state.unitMode === 'blocos' ? ' selected' : ''}>Blocos por fórmula de fechamento</option>
            <option value="versiculos"${state.unitMode === 'versiculos' ? ' selected' : ''}>Versículo a versículo</option>
          </select></label>
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-rh-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Analisando…' : 'Detectar estrutura'}</button>
      </div>`;
  }

  function diagramHtml(result, structure) {
    const units = result.units;
    const pairOf = new Map();
    (structure ? structure.pairs : []).forEach((pair, i) => {
      pairOf.set(pair.a, { other: pair.b, color: PAIR_COLORS[i % PAIR_COLORS.length], pair });
      pairOf.set(pair.b, { other: pair.a, color: PAIR_COLORS[i % PAIR_COLORS.length], pair });
    });
    const rowH = 44;
    const width = 640;
    const height = Math.max(80, units.length * rowH + 16);
    const xBlock = 150;
    const wBlock = 300;
    const arcs = (structure ? structure.pairs : []).map((pair, i) => {
      const y1 = 8 + pair.a * rowH + rowH / 2;
      const y2 = 8 + pair.b * rowH + rowH / 2;
      const bulge = xBlock + wBlock + 30 + Math.abs(pair.b - pair.a) * 16;
      const color = PAIR_COLORS[i % PAIR_COLORS.length];
      const active = state.selectedUnit === pair.a || state.selectedUnit === pair.b;
      return `<path d="M ${xBlock + wBlock} ${y1} C ${bulge} ${y1}, ${bulge} ${y2}, ${xBlock + wBlock} ${y2}"
        fill="none" stroke="${color}" stroke-width="${active ? 3.5 : 2}" opacity="${state.selectedUnit < 0 || active ? 0.95 : 0.3}"/>`;
    }).join('');
    const blocks = units.map((unit, i) => {
      const y = 8 + i * rowH;
      const info = pairOf.get(i);
      const active = state.selectedUnit === i
        || (info && state.selectedUnit === info.other);
      const letter = info
        ? String.fromCharCode(65 + (structure.pairs.findIndex(
          (p) => p.a === i || p.b === i) % 26)) + (structure.pairs.some((p) => p.b === i) ? '′' : '')
        : '—';
      return `<g data-rh-unit="${i}" style="cursor:pointer;" role="button" aria-label="${esc(unit.label)}">
        <rect x="${xBlock}" y="${y + 4}" width="${wBlock}" height="${rowH - 8}" rx="8"
          fill="var(--bg-app)" stroke="${info ? info.color : 'var(--border)'}"
          stroke-width="${active ? 3 : 1.5}" opacity="${state.selectedUnit < 0 || active ? 1 : 0.55}"/>
        <text x="${xBlock + 12}" y="${y + rowH / 2 + 5}" font-size="14" font-weight="800" fill="var(--text-main)">${esc(letter)} · ${esc(unit.label)}</text>
        ${info ? `<text x="${xBlock + wBlock - 12}" y="${y + rowH / 2 + 5}" font-size="12" text-anchor="end" fill="${info.color}" font-weight="800">${info.pair.score}%</text>` : ''}
      </g>`;
    }).join('');
    return `
      <div class="ev-row" style="justify-content:flex-end;">
        <button type="button" class="ev-chip" data-rh-zoom="out" aria-label="Diminuir diagrama">−</button>
        <button type="button" class="ev-chip" data-rh-zoom="in" aria-label="Aumentar diagrama">+</button>
      </div>
      <div style="overflow:auto;max-height:70vh;border:1px solid var(--border);border-radius:10px;background:var(--bg-surface);">
        <svg viewBox="0 0 ${width} ${height}" width="${Math.round(width * state.zoom)}"
          height="${Math.round(height * state.zoom)}" role="img"
          aria-label="Diagrama da estrutura detectada em ${esc(result.rangeLabel)}">
          ${arcs}${blocks}
        </svg>
      </div>
      <p class="ev-muted" style="margin:4px 0 0;">Toque num bloco para destacar o par e ver os dois trechos abaixo. O percentual no bloco é o escore do par (Modelo).</p>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Analisando a estrutura…',
        message: 'Lendo os lemas do trecho na base do Texto Original e pareando as unidades.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível analisar',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-rh-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    if (!result.available) {
      return renderStatusBox({
        kind: 'empty', title: 'Base do Texto Original não encontrada',
        message: 'O detector lê os lemas da base do Texto Original instalada no aparelho. Confira a pasta de bancos/módulos e tente de novo.'
      });
    }
    const structure = result.structures.find((s) => s.id === state.structureId)
      || result.structures[0] || null;
    const selectedPair = structure && state.selectedUnit >= 0
      ? structure.pairs.find((p) => p.a === state.selectedUnit || p.b === state.selectedUnit)
      : null;

    const formulasBody = result.formulas.length
      ? result.formulas.map((f) => `
        <div class="ev-kv"><span>${esc(f.formula)}</span>
          <span>${f.refs.length}× · ${esc(f.refs.join(', '))}</span></div>`).join('')
      : '<p class="ev-muted" style="margin:0;">Nenhuma fórmula de 2-3 lemas se repete 3 ou mais vezes neste trecho.</p>';

    const apocalypseBody = result.apocalypse ? `
      <p class="ev-muted" style="margin:0;">Unidade narrativa <strong>${esc(result.apocalypse.intervalo)}</strong>
      (estrutura de Osborne) — o mesmo vetor vale para o intervalo inteiro, não é medida por versículo.
      ${result.apocalypse.validacaoEstavel
        ? 'Esta unidade passou no critério de estabilidade da fonte.'
        : 'Atenção: esta unidade não passou no critério de estabilidade da fonte (só 16 das 30 passaram).'}</p>
      ${result.apocalypse.vetores.map((v) => `
        <div class="ev-kv"><span>${esc(v.rotulo)}</span><span>${v.valor.toFixed(1).replace('.', ',')}%</span></div>
        <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${Math.max(0, Math.min(100, v.valor))}%;"></div></div>`).join('')}
      <p class="ev-muted">${esc(result.apocalypse.metodo)} ${esc(result.apocalypse.limitacoes)} ${esc(result.apocalypse.atribuicao)}</p>`
      : '<p class="ev-muted" style="margin:0;">Sem análise documentada para este trecho (o módulo RetoricaApocalipse cobre só o Apocalipse).</p>';

    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(result.rangeLabel)}</span>
          <span>${renderEvidenceBadge('Modelo')}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${result.units.length} unidade(s) (${state.unitMode === 'blocos' ? 'blocos por fórmula de fechamento, quando houver' : 'versículo a versículo'}).
        Estrutura detectada é hipótese de leitura com escore — não fato. ${renderEvidenceBadge('Inferência')} intenção do autor continua sendo juízo seu.</p>
        ${result.structures.length ? `
          <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Estruturas defensáveis encontradas">
            ${result.structures.map((s) => `
              <button type="button" class="ev-chip${structure && s.id === structure.id ? ' is-active' : ''}"
                data-rh-structure="${esc(s.id)}">${esc(s.label)} · ${s.score}%</button>`).join('')}
          </div>` : `
          <p class="ev-note" style="margin-top:8px;">Nenhuma estrutura defensável passou do limiar neste trecho com estas unidades — tente o outro modo de unidades ou um trecho maior. Nada foi forçado.</p>`}
      </section>
      ${structure ? `
        ${diagramHtml(result, structure)}
        <section class="ev-card" style="border-left-color:var(--accent);">
          <div class="ev-card-head">
            <span class="ev-title">${esc(structure.label)}</span>
            <span>${renderEvidenceBadge('Modelo')} escore ${structure.score}%</span>
          </div>
          <p class="ev-muted" style="margin:0;">${esc(structure.note)}
          ${structure.unpaired.length ? ` Fora do pareamento: ${structure.unpaired.map((i) => esc(result.units[i].label)).join(', ')}.` : ''}</p>
          ${structure.pairs.map((pair) => `
            <div class="ev-kv">
              <span>${esc(result.units[pair.a].label)} × ${esc(result.units[pair.b].label)} (${pair.score}%)</span>
              <span>${renderEvidenceBadge('Fato')} ${pair.shared.length ? esc(pair.shared.join(' · ')) : 'sem lema de conteúdo em comum'}</span>
            </div>`).join('')}
        </section>` : ''}
      ${selectedPair ? `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:9px;align-items:start;">
          ${unitTextHtml(result.units[selectedPair.a])}
          ${unitTextHtml(result.units[selectedPair.b])}
        </div>
        <p class="ev-muted" style="margin:0;">Repetições que sustentam o par ${renderEvidenceBadge('Fato')}:
          ${selectedPair.shared.length ? esc(selectedPair.shared.join(' · ')) : 'nenhum lema de conteúdo em comum — o pareamento aqui é só posicional.'}
          Escore do par ${renderEvidenceBadge('Modelo')}: ${selectedPair.score}%.</p>` : ''}
      <div data-accordion-group="estrutura-retorica" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Fórmulas refrão do trecho',
          summary: `${result.formulas.length} fórmula(s) repetida(s)`,
          bodyHtml: formulasBody
        })}
        ${renderCollapsibleGroup({
          title: 'Análise documentada (Apocalipse)',
          summary: result.apocalypse ? result.apocalypse.intervalo : 'só Apocalipse',
          bodyHtml: apocalypseBody
        })}
        ${renderCollapsibleGroup({
          title: 'Como o escore é calculado',
          summary: 'método transparente',
          bodyHtml: `<p class="ev-muted" style="margin:0;">Cada par pontua pela sobreposição de lemas de conteúdo entre as unidades, com peso maior para lema raro no trecho e crédito parcial para esqueleto consonantal próximo (ex.: אוֹר ~ מָאוֹר). Lemas de função e da fórmula narrativa («disse Deus», «houve tarde e manhã») não provam pareamento — eles aparecem como fórmula refrão. O escore da estrutura é a média dos pares. ${renderEvidenceBadge('Modelo')} sempre: estrutura detectada é hipótese visual para testar, nunca fato nem prova de intenção.</p>`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'PericopesPT (BSB/UST/Clássicas PT)', license: 'módulo instalado, quando presente' },
        { label: 'RetoricaApocalipse', license: 'análise computacional documentada, só Apocalipse' }
      ])}`;
  }

  function controlsForTopbar() {
    return `<section class="vs-card">${controlsHtml()}</section>`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Quiasmo, paralelismo, inclusio e fórmulas refrão em qualquer perícope.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Quiasmo, paralelismo, inclusio e fórmulas refrão em qualquer perícope.
          ${renderEvidenceBadge('Fato')} repetições · ${renderEvidenceBadge('Modelo')} estrutura e escore ·
          ${renderEvidenceBadge('Inferência')} intenção do autor.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-rh]').forEach((field) => {
      const name = field.getAttribute('data-rh');
      field.addEventListener('change', () => {
        if (name === 'book') {
          state.book = Math.max(1, Number(field.value) || 1);
          state.pericopes = null;
          loadPericopes();
          render();
          return;
        }
        if (name === 'sourceId') {
          state.sourceId = field.value || 'bsb';
          loadPericopes();
          return;
        }
        if (name === 'pericope') {
          const item = state.pericopes
            && state.pericopes.items[Number(field.value)];
          if (item) {
            state.chapterStart = item.chapterStart;
            state.verseStart = item.verseStart;
            state.chapterEnd = item.chapterEnd;
            state.verseEnd = item.verseEnd;
            run();
          }
          return;
        }
        if (name === 'unitMode') {
          state.unitMode = field.value || 'blocos';
          return;
        }
        state[name] = Math.max(1, Number(field.value) || 1);
      });
      field.addEventListener('input', () => {
        if (['chapterStart', 'verseStart', 'chapterEnd', 'verseEnd'].includes(name)) {
          state[name] = Math.max(1, Number(field.value) || 1);
        }
      });
    });
    root.querySelector('[data-rh-run]')?.addEventListener('click', run);
    root.querySelectorAll('[data-rh-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-rh-recipe');
        if (recipe === 'gn1') {
          Object.assign(state, { book: 1, chapterStart: 1, verseStart: 1, chapterEnd: 2, verseEnd: 3, unitMode: 'blocos' });
        } else if (recipe === 'sl19') {
          Object.assign(state, { book: 19, chapterStart: 19, verseStart: 1, chapterEnd: 19, verseEnd: 14, unitMode: 'versiculos' });
        } else {
          Object.assign(state, { book: 66, chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 20, unitMode: 'versiculos' });
        }
        state.pericopes = null;
        loadPericopes();
        run();
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      verseLoader.clear();
      render();
    });
  }

  function bindBody(root) {
    root.querySelectorAll('[data-rh-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    root.querySelectorAll('[data-rh-structure]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.structureId = btn.getAttribute('data-rh-structure') || '';
        state.selectedUnit = -1;
        render();
      });
    });
    root.querySelectorAll('[data-rh-unit]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-rh-unit'));
        state.selectedUnit = state.selectedUnit === idx ? -1 : idx;
        render();
      });
    });
    root.querySelectorAll('[data-rh-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = btn.getAttribute('data-rh-zoom');
        state.zoom = Math.max(0.6, Math.min(2.2,
          state.zoom * (dir === 'in' ? 1.2 : 0.85)));
        render();
      });
    });
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Estrutura Retórica',
      hasDot: () => false,
      buildHtml: controlsForTopbar,
      bind: (slot) => bindControls(slot),
      onRefresh: () => run()
    });
  }
  render();
  if (!state.pericopes) loadPericopes();
  if (!restoredResult) run();
  return () => { savePreserved(); destroyed = true; runSeq += 1; verseLoader.dispose(); };
}
