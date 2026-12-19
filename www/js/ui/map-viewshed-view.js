/**
 * Mapas e Atlas → Campo de Visão (Item 41, 19/12/2026).
 * Reusa ElevacaoBiblica: 1 ponto = áreas visíveis × ocultas;
 * 2 pontos = perfil altimétrico + linha de visão com bloqueio.
 * Sítio debatido sinalizado. Vegetação, névoa e muralhas antigas
 * fora do cálculo (declarado). Selos Modelo/Inferência; sem popup.
 */
import {
  loadElevationData, computeViewshed, lineOfSight, elevationAt
} from '../formats/viewshed-service.js';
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

const SCOPE_KEY = 'campo-visao';

export function renderViewshedView(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    data: undefined, error: '', mode: 'um-ponto',
    origem: 'socó', destino: 'azeca',
    altura: 10, raio: 20,
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadElevationData();
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  function place(id) {
    return state.data.lugares.find((l) => l.id === id) || state.data.lugares[0];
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

  function placeSelectHtml(name, selected) {
    return `<select class="ev-select" data-vs-place="${name}">
      ${state.data.lugares.map((l) => `<option value="${esc(l.id)}"${l.id === selected ? ' selected' : ''}>${esc(l.nome)}${l.certeza === 'debatido' ? ' (sítio debatido)' : ''}</option>`).join('')}
    </select>`;
  }

  function debatedNote(placeObj) {
    return placeObj.certeza === 'debatido'
      ? `<p class="ev-note"><strong>Sítio debatido:</strong> a identificação de
          ${esc(placeObj.nome)} é disputada; o cálculo vale para este ponto
          candidato, não como certeza. ${renderEvidenceBadge('Inferência')}</p>`
      : '';
  }

  function onePointHtml() {
    const origem = place(state.origem);
    const result = computeViewshed(state.data, origem, {
      alturaObservadorM: state.altura, raioKm: state.raio
    });
    const g = state.data.grade;
    const cells = (list, fill, opacity) => list
      .map((c) => `<rect x="${c.col}" y="${c.row}" width="1.4" height="1.4" fill="${fill}" opacity="${opacity}"></rect>`)
      .join('');
    const ox = (origem.lng - g.lngMin) / g.passo;
    const oy = (g.latMax - origem.lat) / g.passo;
    const view = 60;
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">O que se vê de ${esc(origem.nome)}</span>
          <span>${renderEvidenceBadge('Modelo')}</span></div>
        <div class="ev-kv"><span>Elevação do ponto</span>
          <span>${elevationAt(state.data, origem.lat, origem.lng)} m + observador a ${state.altura} m</span></div>
        <div class="ev-kv"><span>Células visíveis / ocultas no raio</span>
          <span>${result.visible.length} / ${result.hidden.length}</span></div>
        <svg viewBox="${ox - view / 2} ${oy - view / 2} ${view} ${view}" role="img"
          aria-label="Campo de visão de ${esc(origem.nome)}"
          style="width:100%;height:auto;display:block;border:1px solid var(--border);border-radius:12px;background:var(--bg-surface);">
          ${cells(result.hidden, '#8a8f98', 0.35)}
          ${cells(result.visible, '#047857', 0.55)}
          <circle cx="${ox}" cy="${oy}" r="1.6" fill="#b45309" stroke="#fff" stroke-width="0.5"></circle>
          <text x="${ox + view / 2 - 8}" y="${oy - view / 2 + 5}" font-size="3.4" fill="var(--text)">N ↑</text>
        </svg>
        <p class="ev-muted" style="margin:6px 0 0;">
          <span style="color:#047857;font-weight:800;">verde = visível</span> ·
          <span style="color:#8a8f98;font-weight:800;">cinza = oculto pelo terreno</span>.
          Grade de 1,1 km: leitura de paisagem, conservadora.</p>
        ${debatedNote(origem)}
        <div class="ev-kv"><span>Lugares conhecidos visíveis</span>
          <span>${result.lugaresVisiveis.length
            ? result.lugaresVisiveis.map((l) => esc(l.nome)).join(', ')
            : 'nenhum neste raio/altura'}</span></div>
        ${passagesHtml(origem.passagens)}
      </section>`;
  }

  function twoPointsHtml() {
    const a = place(state.origem);
    const b = place(state.destino);
    const result = lineOfSight(state.data, a, b, {
      alturaA: state.altura, alturaB: 2
    });
    const elevs = result.profile.map((p) => p.elev ?? 0);
    const minE = Math.min(...elevs, result.elevA, result.elevB) - 30;
    const maxE = Math.max(...elevs, result.elevA, result.elevB) + 30;
    const W = 100; const H = 44;
    const x = (frac) => frac * W;
    const y = (elev) => H - ((elev - minE) / Math.max(1, maxE - minE)) * H;
    const terrain = result.profile
      .map((p) => `${x(p.frac).toFixed(1)},${y(p.elev ?? minE).toFixed(1)}`).join(' ');
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">${esc(a.nome)} → ${esc(b.nome)}</span>
          <span>${renderEvidenceBadge('Modelo')}</span></div>
        <div class="ev-kv"><span>Distância em linha reta</span>
          <span>${result.distanceKm.toFixed(1).replace('.', ',')} km</span></div>
        <div class="ev-kv"><span>Linha de visão direta</span>
          <span><strong>${result.visible ? 'sim, sem bloqueio do terreno' : 'não — terreno bloqueia'}</strong></span></div>
        ${result.blocker ? `<div class="ev-kv"><span>Bloqueio principal</span>
          <span>elevação de ${result.blocker.elev} m a ${result.blocker.km.toFixed(1).replace('.', ',')} km,
          ${Math.round(result.blocker.excessoM)} m acima da linha de visão</span></div>` : ''}
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Perfil altimétrico entre os dois pontos"
          style="width:100%;height:auto;display:block;border:1px solid var(--border);border-radius:12px;background:var(--bg-surface);">
          <polyline points="${terrain}" fill="none" stroke="#b87333" stroke-width="1"></polyline>
          <line x1="0" y1="${y(result.elevA)}" x2="${W}" y2="${y(result.elevB)}"
            stroke="${result.visible ? '#047857' : '#b45309'}" stroke-width="0.8"
            stroke-dasharray="2.4 1.6"></line>
          <circle cx="0" cy="${y(result.elevA)}" r="1.6" fill="#047857"></circle>
          <circle cx="${W}" cy="${y(result.elevB)}" r="1.6" fill="#6d28d9"></circle>
          <text x="1" y="${Math.max(4, y(result.elevA) - 2)}" font-size="3.4" fill="var(--text)">${esc(a.nome.split(' (')[0])}</text>
          <text x="${W - 1}" y="${Math.max(4, y(result.elevB) - 2)}" font-size="3.4"
            text-anchor="end" fill="var(--text)">${esc(b.nome.split(' (')[0])}</text>
        </svg>
        <p class="ev-muted" style="margin:6px 0 0;">Marrom = terreno (SRTM);
          tracejado = linha de visão. Exagero vertical para leitura.</p>
        ${debatedNote(a)}${debatedNote(b)}
        ${passagesHtml([...(a.passagens || []), ...(b.passagens || [])])}
      </section>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando o terreno…', message: 'Lendo o módulo ElevacaoBiblica instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-vs-retry>Tentar de novo</button>';
    }
    return `
      <div class="ev-row" role="tablist" aria-label="Modo">
        <button type="button" class="ev-chip${state.mode === 'um-ponto' ? ' is-active' : ''}" data-vs-mode="um-ponto">1 ponto (o que se vê)</button>
        <button type="button" class="ev-chip${state.mode === 'dois-pontos' ? ' is-active' : ''}" data-vs-mode="dois-pontos">2 pontos (linha de visão)</button>
      </div>
      <section class="ev-card">
        <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <label class="ev-field"><span>${state.mode === 'um-ponto' ? 'Observador' : 'De'}</span>
            ${placeSelectHtml('origem', state.origem)}</label>
          ${state.mode === 'dois-pontos' ? `<label class="ev-field"><span>Para</span>
            ${placeSelectHtml('destino', state.destino)}</label>` : ''}
          <label class="ev-field"><span>Altura do observador: ${state.altura} m</span>
            <input class="ev-input" type="range" min="2" max="60" step="2"
              data-vs-altura value="${state.altura}"></label>
          ${state.mode === 'um-ponto' ? `<label class="ev-field"><span>Raio: ${state.raio} km</span>
            <input class="ev-input" type="range" min="5" max="40" step="5"
              data-vs-raio value="${state.raio}"></label>` : ''}
        </div>
        <div class="ev-row">
          <button type="button" class="ev-chip" data-vs-preset="ela">Vale de Elá (1Sm 17)</button>
          <button type="button" class="ev-chip" data-vs-preset="ai">Emboscada de Ai (Js 8)</button>
          <button type="button" class="ev-chip" data-vs-preset="jerusalem-jerico">Jerusalém → Jericó</button>
        </div>
        <p class="ev-note">Vegetação, névoa e muralhas antigas ficam fora do
          cálculo topográfico.</p>
      </section>
      ${state.mode === 'um-ponto' ? onePointHtml() : twoPointsHtml()}
      <div data-accordion-group="visao" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Como ler este cálculo',
          summary: 'grade de 1,1 km',
          bodyHtml: `<p class="ev-muted" style="margin:0;">A grade SRTM amostrada a
            cada 1,1 km suaviza colinas pequenas e exagera cristas: o resultado é
            leitura de paisagem (encosta, vale, linha do céu), não prova de que uma
            pessoa específica viu outra. Altura do observador simula muralha/torre.</p>`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Elevação', license: 'SRTM (NASA, domínio público) via tiles Terrarium do AWS Open Data' },
        { label: 'Lugares', license: 'coordenadas de sítios; debatido vai marcado' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:4px 2px 12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              <p class="ev-intro">Topografia e linha de visão: o que uma encosta via — e o que ficava escondido.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Topografia e linha de visão:
          o que uma encosta via — e o que ficava escondido.
          ${renderEvidenceBadge('Modelo')} ${renderEvidenceBadge('Inferência')}</p></details>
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
    root.querySelectorAll('[data-vs-mode]').forEach((btn) => {
      btn.addEventListener('click', () => { state.mode = btn.getAttribute('data-vs-mode'); render(); });
    });
    root.querySelectorAll('[data-vs-place]').forEach((sel) => {
      sel.addEventListener('change', () => {
        if (sel.getAttribute('data-vs-place') === 'origem') state.origem = sel.value;
        else state.destino = sel.value;
        render();
      });
    });
    root.querySelectorAll('[data-vs-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-vs-preset');
        if (preset === 'ela') Object.assign(state, { mode: 'dois-pontos', origem: 'socó', destino: 'azeca' });
        if (preset === 'ai') Object.assign(state, { mode: 'dois-pontos', origem: 'betel', destino: 'ai' });
        if (preset === 'jerusalem-jerico') Object.assign(state, { mode: 'dois-pontos', origem: 'jerusalem', destino: 'jerico' });
        render();
      });
    });
    const altura = root.querySelector('[data-vs-altura]');
    if (altura) altura.addEventListener('input', () => { state.altura = Number(altura.value); render(); });
    const raio = root.querySelector('[data-vs-raio]');
    if (raio) raio.addEventListener('input', () => { state.raio = Number(raio.value); render(); });
    const retry = root.querySelector('[data-vs-retry]');
    if (retry) retry.addEventListener('click', load);
  }

  render();
  load();
  return () => { destroyed = true; };
}
