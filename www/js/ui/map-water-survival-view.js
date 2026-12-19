/**
 * Mapas e Atlas → Água e Sobrevivência (Item 38, 19/12/2026).
 * Estruturas dentro × fora das muralhas sobre mapa esquemático,
 * trajetos de túnel/aqueduto, ficha por estrutura e calculadora de
 * cerco sempre em faixa (população editável, litros/pessoa/dia,
 * estação). Selos Fato/Inferência/Modelo; sem popup; rolagem
 * preservada; degradação honesta sem o HidrologiaBiblica.ebapp.
 */
import { loadHydrologyData, siegeRange, formatLiters } from '../formats/hydrology-service.js';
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

const SCOPE_KEY = 'agua-sobrevivencia';

export function renderWaterSurvivalView(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    data: undefined, error: '',
    cidade: 'Jerusalém', estruturaId: 'tunel-ezequias',
    populacao: 15000, litrosMin: 3, litrosMax: 8, estacao: 'seca',
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadHydrologyData();
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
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

  function passagesHtml(passagens) {
    return (passagens || []).map(([b, c, v]) => {
      const text = verseTextFor(b, c, v);
      return `<div class="ev-verse">${renderPassagePill(b, c, v)}
        ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
    }).join('');
  }

  function cities() {
    return [...new Set(state.data.estruturas.map((e) => e.cidade))];
  }

  function mapSvgHtml() {
    const estruturas = state.data.estruturas.filter((e) => e.cidade === state.cidade);
    const lats = estruturas.map((e) => e.lat);
    const lngs = estruturas.map((e) => e.lng);
    const latMin = Math.min(...lats) - 0.01;
    const latMax = Math.max(...lats) + 0.01;
    const lngMin = Math.min(...lngs) - 0.012;
    const lngMax = Math.max(...lngs) + 0.012;
    const W = 100; const H = 72;
    const xy = (lat, lng) => ({
      x: ((lng - lngMin) / Math.max(0.001, lngMax - lngMin)) * W,
      y: H - ((lat - latMin) / Math.max(0.001, latMax - latMin)) * H
    });
    const trajetos = estruturas.filter((e) => (e.trajeto || []).length > 1)
      .map((e) => `<polyline points="${e.trajeto.map(([lat, lng]) => {
        const p = xy(lat, lng); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ')}" fill="none" stroke="#1457d9" stroke-width="1.1"
        stroke-dasharray="2.4 1.6"></polyline>`).join('');
    const pins = estruturas.map((e) => {
      const p = xy(e.lat, e.lng);
      const selected = e.id === state.estruturaId;
      return `<g data-water-structure="${esc(e.id)}" style="cursor:pointer;">
        <circle cx="${p.x}" cy="${p.y}" r="${selected ? 3.2 : 2.2}"
          fill="${e.dentroMuralhas ? '#047857' : '#b45309'}"
          stroke="#fff" stroke-width="0.8"></circle>
        ${selected || estruturas.length <= 3 ? `<text
          x="${p.x > 68 ? p.x - 3.4 : p.x + 3.4}" y="${p.y + 1}" font-size="3.2"
          ${p.x > 68 ? 'text-anchor="end"' : ''}
          fill="var(--text-main)">${esc(e.nome.split(' (')[0])}</text>` : ''}</g>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Estruturas de água de ${esc(state.cidade)}"
      style="width:100%;height:auto;display:block;border:1px solid var(--border);border-radius:12px;background:var(--bg-surface);">
      ${trajetos}${pins}
      <text x="${W - 10}" y="6" font-size="4" fill="var(--text-main)">N ↑</text>
    </svg>
    <p class="ev-muted" style="margin:6px 0 0;">
      <span style="color:#047857;font-weight:800;">● dentro das muralhas</span> ·
      <span style="color:#b45309;font-weight:800;">● fora das muralhas</span> ·
      tracejado azul = trajeto de túnel/aqueduto. Posições aproximadas do sítio.</p>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando as estruturas…', message: 'Lendo o módulo HidrologiaBiblica instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-water-retry>Tentar de novo</button>';
    }
    const estruturas = state.data.estruturas.filter((e) => e.cidade === state.cidade);
    const selected = estruturas.find((e) => e.id === state.estruturaId) || estruturas[0];
    const siege = siegeRange(state.data, state.cidade, {
      populacao: state.populacao, litrosMin: state.litrosMin,
      litrosMax: state.litrosMax, estacao: state.estacao
    });
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Estruturas de água</span></div>
        <div class="ev-row">${cities().map((cidade) => `<button type="button"
          class="ev-chip${cidade === state.cidade ? ' is-active' : ''}"
          data-water-city="${esc(cidade)}">${esc(cidade)}</button>`).join('')}</div>
        ${mapSvgHtml()}
      </section>
      ${selected ? `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">${esc(selected.nome)}</span>
          <span>${renderEvidenceBadge('Fato')} ${renderEvidenceBadge('Inferência')}</span></div>
        <div class="ev-kv"><span>Tipo</span><span>${esc(selected.tipo)}</span></div>
        <div class="ev-kv"><span>Posição</span>
          <span>${selected.dentroMuralhas ? 'dentro das muralhas' : 'fora das muralhas'}</span></div>
        <div class="ev-kv"><span>Datação</span><span>${esc(selected.datacao)}</span></div>
        <div class="ev-kv"><span>Capacidade estimada (faixa)</span>
          <span>${Array.isArray(selected.capacidadeLitros)
            ? `${formatLiters(selected.capacidadeLitros[0])} – ${formatLiters(selected.capacidadeLitros[1])}`
            : 'fonte/poço perene ou não estimada'}</span></div>
        <p class="ev-muted" style="margin:0;">${esc(selected.ficha)}</p>
        ${passagesHtml(selected.passagens)}
      </section>` : ''}
      <div class="ev-grid">
        ${estruturas.map((e) => `
          <button type="button" class="ev-card" data-water-structure="${esc(e.id)}"
            style="cursor:pointer;${e.id === state.estruturaId ? 'border-left-color:#1457d9;' : ''}">
            <span class="ev-cat">${esc(e.tipo)} · ${e.dentroMuralhas ? 'dentro' : 'fora'} das muralhas</span>
            <span class="ev-title">${esc(e.nome)}</span>
            <span class="ev-muted">${esc(e.datacao)}</span>
          </button>`).join('')}
      </div>
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Calculadora de cerco — ${esc(state.cidade)}</span>
          <span>${renderEvidenceBadge('Modelo')}</span></div>
        <p class="ev-muted" style="margin:0;">${esc(state.data.premissasCerco.nota)}
          População de referência pode vir de Demografia Estimada; ajuste aqui.</p>
        <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <label class="ev-field"><span>População cercada: ${state.populacao.toLocaleString('pt-BR')}</span>
            <input class="ev-input" type="range" min="500" max="60000" step="500"
              data-water-pop value="${state.populacao}"></label>
          <label class="ev-field"><span>Litros/pessoa/dia: ${state.litrosMin}–${state.litrosMax} L</span>
            <input class="ev-input" type="range" min="2" max="12" step="1"
              data-water-litros value="${state.litrosMax}"></label>
          <div class="ev-field"><span>Estação</span>
            <div class="ev-row">
              <button type="button" class="ev-chip${state.estacao === 'seca' ? ' is-active' : ''}" data-water-season="seca">Seca</button>
              <button type="button" class="ev-chip${state.estacao === 'chuvosa' ? ' is-active' : ''}" data-water-season="chuvosa">Chuvosa (recarga)</button>
            </div></div>
        </div>
        <div class="ev-kv"><span>Reserva interna conhecida (faixa)</span>
          <span>${siege.reservaMax > 0
            ? `${formatLiters(siege.reservaMin)} – ${formatLiters(siege.reservaMax)}`
            : 'sem capacidade estimada nesta cidade'}</span></div>
        <div class="ev-kv"><span>Fonte/poço acessível de dentro</span>
          <span>${siege.fontePerene ? 'sim — muda o quadro do cerco' : 'não consta'}</span></div>
        ${siege.reservaMax > 0 ? `
        <div class="ev-kv"><span>Resistência só com a reserva</span>
          <span><strong>≈ ${Math.max(1, Math.floor(siege.diasMin)).toLocaleString('pt-BR')}–${Math.max(1, Math.ceil(siege.diasMax)).toLocaleString('pt-BR')} dias</strong></span></div>
        <p class="ev-note">Faixa, nunca número único: capacidade é ordem de grandeza e
          consumo varia com racionamento. ${siege.fontePerene
            ? 'Com túnel/poço interno, a água perene pode sustentar a cidade muito além da reserva — foi o ponto do túnel de Ezequias.'
            : 'Sem fonte interna, a reserva guardada decide o prazo.'}</p>`
        : '<p class="ev-note">Sem reserva estimada, não há faixa honesta para calcular aqui.</p>'}
      </section>
      <div data-accordion-group="agua" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Giom → túnel de Ezequias → Siloé',
          summary: '2Rs 20:20 · 2Cr 32:30',
          bodyHtml: `<p class="ev-muted" style="margin:0;">A fonte ficava fora; o túnel
            trouxe a água para dentro e a saída foi escondida do assírio. Selecione
            Jerusalém acima e toque em cada estrutura para ver o trajeto tracejado.</p>
            ${passagesHtml([[12, 20, 20], [14, 32, 30]])}`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Estruturas', license: 'escavadas/documentadas, datação declarada por ficha' },
        { label: 'Capacidade', license: 'faixa de ordem de grandeza, nunca medição' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:4px 2px 12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              <p class="ev-intro">Onde a cidade bebia — e por quanto tempo aguentava cercada.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Onde a cidade bebia — e por quanto
          tempo aguentava cercada. ${renderEvidenceBadge('Fato')}
          ${renderEvidenceBadge('Inferência')} ${renderEvidenceBadge('Modelo')}</p></details>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    bind(container);
  }

  function bind(root) {
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.verseTexts.clear();
      render();
    });
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
      else window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
    });
    root.querySelectorAll('[data-water-city]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cidade = btn.getAttribute('data-water-city');
        const first = state.data.estruturas.find((e) => e.cidade === state.cidade);
        if (first) state.estruturaId = first.id;
        const preset = (state.data.cidadesCerco || [])
          .find((c) => c.nome === state.cidade);
        if (preset) state.populacao = preset.populacaoPadrao;
        render();
      });
    });
    root.querySelectorAll('[data-water-structure]').forEach((el) => {
      el.addEventListener('click', () => {
        state.estruturaId = el.getAttribute('data-water-structure');
        render();
      });
    });
    root.querySelectorAll('[data-water-season]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.estacao = btn.getAttribute('data-water-season');
        render();
      });
    });
    const pop = root.querySelector('[data-water-pop]');
    if (pop) pop.addEventListener('input', () => { state.populacao = Number(pop.value); render(); });
    const litros = root.querySelector('[data-water-litros]');
    if (litros) litros.addEventListener('input', () => {
      state.litrosMax = Number(litros.value);
      state.litrosMin = Math.max(2, state.litrosMax - 5);
      render();
    });
    const retry = root.querySelector('[data-water-retry]');
    if (retry) retry.addEventListener('click', load);
  }

  render();
  load();
  return () => { destroyed = true; };
}
