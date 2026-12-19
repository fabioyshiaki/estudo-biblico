/**
 * Estúdio Visual → Demografia Estimada (Item 43 do plano das 24
 * ferramentas, 19/12/2026). Atalho também na ficha do lugar em Mapas.
 *
 * População sempre em faixa larga (mínimo–médio–máximo), nunca
 * número único: área construída estimada × densidade histórica
 * ajustável, residentes separados de multidões temporárias (festas,
 * cerco) por fator editável. Comparação por período (Jerusalém
 * séc. X × VIII × Herodes) e conferência com as fases do
 * OcupacaoArqueologica quando instalado. Selo Modelo com método,
 * faixa e incerteza visíveis. Sem popup; rolagem preservada;
 * "Fim da lista"; versão de comparação escolhível.
 */
import { formatReference } from '../core/canon.js';
import {
  DEMOGRAPHY_CITIES, estimatePopulation, getCityOccupationPhases
} from '../formats/demography-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const SCOPE_KEY = 'demografia-estimada';
const CITY_VERSES = {
  jerusalem: [[19, 122, 3], [43, 2, 23]],
  samaria: [[11, 16, 24]],
  hazor: [[6, 11, 10]],
  megido: [[11, 9, 15]],
  laquis: [[12, 18, 14]],
  hebron: [[10, 5, 3]],
  jerico: [[42, 19, 1]],
  cafarnaum: [[40, 4, 13]]
};

function fmt(n) {
  return Number(n || 0).toLocaleString('pt-BR');
}

export function renderDemographyTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    cityId: 'jerusalem',
    densityMin: 150, densityMax: 400, crowdFactor: 2,
    areaScale: 100,
    occupation: undefined,
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  function city() {
    return DEMOGRAPHY_CITIES.find((c) => c.id === state.cityId) || DEMOGRAPHY_CITIES[0];
  }

  async function loadOccupation() {
    state.occupation = undefined;
    render();
    const phases = await getCityOccupationPhases(city()).catch(() => null);
    if (!destroyed) { state.occupation = phases; render(); }
  }

  function verseTextFor(book, chapter, verse) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${book}|${chapter}|${verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    state.verseTexts.set(key, null);
    readVersePlainText(state.comparisonPath, book, chapter, verse)
      .then((text) => { state.verseTexts.set(key, text || ''); })
      .catch(() => { state.verseTexts.set(key, ''); })
      .finally(() => { if (!destroyed) render(); });
    return null;
  }

  function rangeBarHtml(label, range, maxScale, color) {
    const left = Math.max(0, Math.min(100, (range.min / maxScale) * 100));
    const width = Math.max(1.5, Math.min(100 - left, ((range.max - range.min) / maxScale) * 100));
    const mid = Math.max(0, Math.min(100, (range.medio / maxScale) * 100));
    return `
      <div class="ev-kv"><span>${esc(label)}</span>
        <span>${fmt(range.min)} – ${fmt(range.medio)} – ${fmt(range.max)} pessoas</span></div>
      <div style="position:relative;height:14px;background:var(--bg-subtle);border-radius:999px;margin:2px 0 8px;">
        <div style="position:absolute;left:${left}%;width:${width}%;top:0;bottom:0;background:${color};opacity:.45;border-radius:999px;"></div>
        <div style="position:absolute;left:calc(${mid}% - 2px);width:4px;top:-2px;bottom:-2px;background:${color};border-radius:2px;"></div>
      </div>`;
  }

  function bodyHtml() {
    const current = city();
    const estimates = current.periodos.map((period) => ({
      period,
      estimate: estimatePopulation({
        areaMinHa: period.areaMinHa * state.areaScale / 100,
        areaMaxHa: period.areaMaxHa * state.areaScale / 100,
        densityMin: state.densityMin,
        densityMax: state.densityMax,
        crowdFactor: state.crowdFactor
      })
    }));
    const maxScale = Math.max(...estimates.map((e) => e.estimate.multidao.max), 1);
    const verses = CITY_VERSES[current.id] || [];
    return `
      <p class="ev-note"><strong>Nunca número único:</strong> toda estimativa aqui é faixa larga
        (mínimo–médio–máximo). Área e densidade são premissas editáveis abaixo;
        mudar a premissa muda a faixa na hora. ${renderEvidenceBadge('Modelo')}</p>
      ${estimates.map(({ period, estimate }) => `
        <section class="ev-card" style="margin:10px 0 6px;">
          <div class="ev-card-head">
            <span class="ev-title">${esc(current.nome)} — ${esc(period.rotulo)}</span>
            <span>${renderEvidenceBadge('Modelo')}</span>
          </div>
          <p class="ev-muted" style="margin:0;">Área construída estimada:
            ${Math.round(period.areaMinHa * state.areaScale / 100)}–${Math.round(period.areaMaxHa * state.areaScale / 100)} ha.
            ${esc(period.nota)}</p>
          ${rangeBarHtml('Residentes permanentes', estimate.residentes, maxScale, 'var(--accent)')}
          ${rangeBarHtml(`Com multidão temporária (×${state.crowdFactor})`, estimate.multidao, maxScale, '#b87333')}
          <p class="ev-muted" style="margin:0;">Residentes e multidão são coisas diferentes:
            festa de peregrinação e refugiados em cerco inflam a cidade por dias/semanas,
            sem mudar quem mora nela.</p>
        </section>`).join('')}
      ${verses.length ? `<section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">A cidade no texto</span></div>
        ${verses.map(([b, c, v]) => {
          const text = verseTextFor(b, c, v);
          return `<div class="ev-verse">${renderPassagePill(b, c, v)}
            ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
        }).join('')}
      </section>` : ''}
      <div data-accordion-group="demografia" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Conferência: fases do sítio (Ocupação Arqueológica)',
          summary: state.occupation === undefined ? 'carregando'
            : state.occupation ? `${state.occupation.fases.length} fase(s)` : 'sem dado',
          bodyHtml: state.occupation === undefined
            ? '<p class="ev-muted" style="margin:0;">Lendo o módulo OcupacaoArqueologica…</p>'
            : state.occupation
              ? `<p class="ev-muted" style="margin:0;">Sítio "${esc(state.occupation.nome)}"
                  ${state.occupation.nomeAlt ? `(${esc(state.occupation.nomeAlt)})` : ''} no módulo instalado.
                  Tamanho da fase é área ocupada registrada na fonte — conferência da ordem de grandeza,
                  não prova da área construída de cada período acima.</p>`
                + state.occupation.fases.map((fase) => `
                  <div class="ev-kv"><span>${esc(fase.periodo || 'Fase')} · ${esc(fase.anos)}</span>
                  <span>${fase.tamanhoHa !== null ? `${fase.tamanhoHa} ha` : 'sem tamanho registrado'}</span></div>`).join('')
                + (state.occupation.atribuicao
                  ? `<p class="ev-muted" style="margin:0;">${esc(state.occupation.atribuicao)}</p>` : '')
              : '<p class="ev-muted" style="margin:0;">Sem fase registrada para esta cidade no módulo '
                + 'OcupacaoArqueologica (ou módulo não instalado). A faixa acima continua valendo como modelo declarado.</p>'
        })}
        ${renderCollapsibleGroup({
          title: 'Método, fatores e incerteza',
          summary: 'como a faixa é feita',
          bodyHtml: `<p class="ev-muted" style="margin:0;">
            <strong>Método:</strong> população = área construída (ha) × densidade (hab/ha).
            Mínimo usa área e densidade menores; máximo, as maiores; médio, os meios.
            <strong>Sobe a estimativa:</strong> casas de dois andares, pátios subdivididos, refugiados,
            guarnição e servos. <strong>Desce:</strong> áreas públicas/templo/palácio sem moradia,
            ruas, cisternas, trechos vazios dentro do muro e densidade rural menor.
            Densidade de 150–400 hab/ha é a faixa usual para cidades antigas densas;
            aldeias ficam abaixo. Números de censo nos textos bíblicos seguem outra lógica
            (contagem de homens aptos, arredondamentos, tradição) e não são convertidos aqui.</p>`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Áreas por cidade/período', license: 'ordens de grandeza da literatura arqueológica geral, em faixa declarada (modelo)' },
        { label: 'OcupacaoArqueologica', license: 'fases e tamanhos do módulo instalado, quando presente' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" role="group" aria-label="Cidade">
        ${DEMOGRAPHY_CITIES.map((c) => `
          <button type="button" class="ev-chip${state.cityId === c.id ? ' is-active' : ''}"
            data-dm-city="${esc(c.id)}">${esc(c.nome)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));margin-top:10px;">
        <label class="ev-field"><span>Densidade mínima: ${state.densityMin} hab/ha</span>
          <input class="ev-input" type="range" min="50" max="300" step="10" data-dm="densityMin" value="${state.densityMin}"></label>
        <label class="ev-field"><span>Densidade máxima: ${state.densityMax} hab/ha</span>
          <input class="ev-input" type="range" min="200" max="600" step="10" data-dm="densityMax" value="${state.densityMax}"></label>
        <label class="ev-field"><span>Área construída: ${state.areaScale}% da faixa</span>
          <input class="ev-input" type="range" min="50" max="150" step="5" data-dm="areaScale" value="${state.areaScale}"></label>
        <label class="ev-field"><span>Fator de multidão (festa/cerco): ×${state.crowdFactor}</span>
          <input class="ev-input" type="range" min="1" max="5" step="0.5" data-dm="crowdFactor" value="${state.crowdFactor}"></label>
      </div>
      <div style="margin-top:10px;">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      </div>`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Quantas pessoas cabiam nesta cidade — sempre em faixa, com as premissas à vista e editáveis.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Quantas pessoas cabiam nesta cidade — sempre em faixa,
          com as premissas à vista e editáveis. ${renderEvidenceBadge('Modelo')} método, faixa e incerteza.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-dm-city]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cityId = btn.getAttribute('data-dm-city') || 'jerusalem';
        loadOccupation();
      });
    });
    root.querySelectorAll('[data-dm]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.getAttribute('data-dm');
        state[key] = Number(input.value);
        if (state.densityMax < state.densityMin) state.densityMax = state.densityMin;
        render();
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.verseTexts.clear();
      render();
    });
  }

  function bindBody(root) {
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Demografia Estimada',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => loadOccupation()
    });
  }
  render();
  loadOccupation();
  return () => { destroyed = true; };
}
