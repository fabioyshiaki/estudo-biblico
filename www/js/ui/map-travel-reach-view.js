/**
 * Mapas e Atlas → Viagem e Alcance (Itens 34+35, única fusão
 * autorizada pelo Fabio, 19/12/2026).
 *
 * Dois modos em pílulas .is-active preservando o estado ao trocar
 * (como Sentido e Citação): Viagem dia a dia (rota por terreno/
 * Tobler, etapas diárias, paradas prováveis) e Isócronas (faixas
 * irregulares por custo de terreno — nunca círculos). Premissas
 * sempre visíveis e editáveis; inverno fecha o mar (mare clausum,
 * At 27). Selos Fato/Inferência/Modelo; sem popup; rolagem
 * preservada; degradação honesta sem o ElevacaoBiblica.ebapp.
 */
import {
  loadElevationData, planRoute, planIsochrone, elevationAt, isWaterCell
} from '../formats/travel-isochrone-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const SCOPE_KEY = 'viagem-alcance';
const ISO_TEMPOS = [
  { id: '4h', rotulo: '4 horas', horas: 4 },
  { id: '1d', rotulo: '1 dia', horas: 7 },
  { id: '3d', rotulo: '3 dias', horas: 21 },
  { id: '7d', rotulo: '7 dias', horas: 49 },
  { id: '30d', rotulo: '30 dias', horas: 210 }
];

export function renderTravelReachView(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    data: undefined, error: '', mode: 'viagem',
    viagem: {
      origem: 'nazare', destino: 'belem', transporte: 'pe',
      estacao: 'verao', horasDia: 7, carga: 'normal', ritmo: 1,
      resultado: null, diaSelecionado: 0
    },
    iso: {
      origem: 'jerusalem', transporte: 'pe', estacao: 'verao',
      tempo: '1d', comparar: '', resultado: null, resultado2: null
    },
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadElevationData();
      compute();
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  function place(id) {
    return (state.data.lugares || []).find((l) => l.id === id) || state.data.lugares[0];
  }

  function compute() {
    if (!state.data) return;
    const v = state.viagem;
    const estV = state.data.estacoes[v.estacao];
    v.resultado = planRoute(state.data, place(v.origem), place(v.destino), {
      transporte: v.transporte, marAberto: estV.marAberto,
      horasDia: v.horasDia, carga: v.carga, ritmo: v.ritmo
    });
    const iso = state.iso;
    const estI = state.data.estacoes[iso.estacao];
    const tempo = ISO_TEMPOS.find((t) => t.id === iso.tempo) || ISO_TEMPOS[1];
    iso.resultado = planIsochrone(state.data, place(iso.origem), {
      transporte: iso.transporte, marAberto: estI.marAberto, horas: tempo.horas
    });
    iso.resultado2 = iso.comparar
      ? planIsochrone(state.data, place(iso.origem), {
        transporte: iso.comparar, marAberto: estI.marAberto, horas: tempo.horas
      })
      : null;
  }

  // Lote A13a: pedidos de texto coalescidos — 1 redesenho por lote,
  // não 1 por versículo.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(book, chapter, verse) {
    return verseLoader.textFor(book, chapter, verse);
  }

  function passagesHtml(passagens) {
    return (passagens || []).map(([b, c, v]) => {
      const text = verseTextFor(b, c, v);
      return `<div class="ev-verse">${renderPassagePill(b, c, v)}
        ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
    }).join('');
  }

  // Lote A13a: a grade SRTM (milhares de <rect>) é montada uma vez
  // por conjunto de dados e reaproveitada em todo redesenho; só a
  // camada por cima (rota/faixa) muda. A identidade do objeto de
  // dados é a chave: dados novos = grade nova.
  let terrainCellsCache = { data: null, cells: '' };

  function terrainCellsHtml() {
    if (terrainCellsCache.data === state.data) return terrainCellsCache.cells;
    const g = state.data.grade;
    const step = 3;
    let cells = '';
    for (let r = 0; r < g.linhas; r += step) {
      for (let c = 0; c < g.colunas; c += step) {
        const elev = g.elevacoes[r][c];
        if (elev === null || elev === undefined) continue;
        const water = isWaterCell(state.data, r, c);
        const fill = water ? '#7fb3d5'
          : elev < 0 ? '#d9c9a3'
            : elev < 200 ? '#cfe0b8'
              : elev < 600 ? '#e3d9ae'
                : elev < 1000 ? '#d9bd8f' : '#c49a6c';
        cells += `<rect x="${c}" y="${r}" width="${step}" height="${step}" fill="${fill}"></rect>`;
      }
    }
    terrainCellsCache = { data: state.data, cells };
    return cells;
  }

  /** Mapa esquemático do terreno (grade SRTM) com rota/faixa por cima. */
  function terrainSvgHtml(overlayHtml) {
    const g = state.data.grade;
    const cells = terrainCellsHtml();
    return `<svg viewBox="0 0 ${g.colunas} ${g.linhas}" role="img"
      aria-label="Terreno da região bíblica com o resultado do cálculo"
      style="width:100%;height:auto;display:block;border:1px solid var(--border);border-radius:12px;background:#7fb3d5;">
      ${cells}${overlayHtml}
      <text x="${g.colunas - 22}" y="14" font-size="8" fill="var(--text-main)">N ↑</text>
    </svg>
    <p class="ev-muted" style="margin:6px 0 0;">Terreno da grade de elevação SRTM
      (azul = mar/lago; bege = depressão seca do Mar Morto/Jordão). O desenho é o
      custo do terreno, não uma estrada escavada.</p>`;
  }

  function xy(lat, lng) {
    const g = state.data.grade;
    return {
      x: (lng - g.lngMin) / g.passo,
      y: (g.latMax - lat) / g.passo
    };
  }

  function placeSelectHtml(name, selected) {
    return `<select class="ev-select" data-tr-place="${name}">
      ${state.data.lugares.map((l) => `<option value="${esc(l.id)}"${l.id === selected ? ' selected' : ''}>${esc(l.nome)}${l.certeza === 'debatido' ? ' (sítio debatido)' : ''}</option>`).join('')}
    </select>`;
  }

  function transportPillsHtml(name, selected, includeBoat = true) {
    return `<div class="ev-row">${Object.entries(state.data.transportes)
      .filter(([id]) => includeBoat || id !== 'barco')
      .map(([id, t]) => `<button type="button" class="ev-chip${id === selected ? ' is-active' : ''}"
        data-tr-transport="${name}:${id}">${esc(t.rotulo)}</button>`).join('')}</div>`;
  }

  function seasonPillsHtml(name, selected) {
    return `<div class="ev-row">${Object.entries(state.data.estacoes)
      .map(([id, e]) => `<button type="button" class="ev-chip${id === selected ? ' is-active' : ''}"
        data-tr-season="${name}:${id}">${esc(e.rotulo)}</button>`).join('')}</div>`;
  }

  function viagemHtml() {
    const v = state.viagem;
    const origem = place(v.origem);
    const destino = place(v.destino);
    const est = state.data.estacoes[v.estacao];
    const r = v.resultado;
    let resultHtml = '';
    if (r && r.bloqueado === 'mare-clausum') {
      resultHtml = renderStatusBox({
        kind: 'empty', title: 'Mar fechado no inverno (mare clausum)',
        message: 'De novembro a março a navegação no Mediterrâneo antigo parava. '
          + 'Atos 27 mostra o risco: depois do jejum, Paulo avisa que a viagem seria '
          + 'com dano e perda (At 27:9-10) e o navio acaba em naufrágio. Troque para '
          + 'o verão ou escolha um transporte por terra.'
      }) + passagesHtml([[44, 27, 9], [44, 27, 14]]);
    } else if (r) {
      const routePoints = r.points.filter((_, i) => i % 2 === 0 || i === r.points.length - 1)
        .map((p) => { const { x, y } = xy(p.lat, p.lng); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
      let lastLabel = null;
      const stops = r.etapas.map((e) => {
        const { x, y } = xy(e.parada.lat, e.parada.lng);
        const selected = state.viagem.diaSelecionado === e.dia;
        // Rótulo proporcional e sem sobreposição/vazamento
        // (correção 19/12/2026): perto da borda ancora à esquerda;
        // parada colada na anterior só rotula se for a selecionada.
        const nearPrev = lastLabel
          && Math.hypot(x - lastLabel.x, y - lastLabel.y) < 20;
        const showLabel = selected || !nearPrev;
        if (showLabel) lastLabel = { x, y };
        const anchorEnd = x > state.data.grade.colunas - 42;
        return `<g data-tr-day="${e.dia}" style="cursor:pointer;">
          <circle cx="${x}" cy="${y}" r="${selected ? 5 : 3.4}" fill="${selected ? '#b45309' : '#047857'}"
            stroke="#fff" stroke-width="1.2"></circle>
          ${showLabel ? `<text x="${anchorEnd ? x - 5 : x + 5}" y="${y - 4}" font-size="7.5"
            ${anchorEnd ? 'text-anchor="end"' : ''} fill="var(--text-main)">dia ${e.dia}</text>` : ''}</g>`;
      }).join('');
      const o = xy(origem.lat, origem.lng);
      const d = xy(destino.lat, destino.lng);
      resultHtml = `
        <section class="ev-card">
          <div class="ev-card-head"><span class="ev-title">${esc(origem.nome)} → ${esc(destino.nome)}</span>
            <span>${renderEvidenceBadge('Inferência')} ${renderEvidenceBadge('Modelo')}</span></div>
          <div class="ev-kv"><span>Distância pelo terreno (com sinuosidade)</span>
            <span>≈ ${Math.round(r.distanceKm).toLocaleString('pt-BR')} km</span></div>
          <div class="ev-kv"><span>Distância em linha reta ${renderEvidenceBadge('Fato')}</span>
            <span>${Math.round(r.straightKm).toLocaleString('pt-BR')} km</span></div>
          <div class="ev-kv"><span>Horas de marcha calculadas</span><span>≈ ${r.hours.toFixed(0)} h</span></div>
          <div class="ev-kv"><span>Duração em faixa</span>
            <span><strong>${r.daysMin}–${r.daysMax} dias</strong> (${v.horasDia} h de marcha/dia)</span></div>
          <div class="ev-kv"><span>Subida / descida acumuladas</span>
            <span>+${r.gainM.toLocaleString('pt-BR')} m / −${r.lossM.toLocaleString('pt-BR')} m</span></div>
          ${terrainSvgHtml(`
            <polyline points="${routePoints}" fill="none" stroke="#b45309" stroke-width="2"></polyline>
            <circle cx="${o.x}" cy="${o.y}" r="4" fill="#047857" stroke="#fff" stroke-width="1.2"></circle>
            <circle cx="${d.x}" cy="${d.y}" r="4" fill="#6d28d9" stroke="#fff" stroke-width="1.2"></circle>
            ${stops}`)}
          <p class="ev-note">Rota e paradas são <strong>inferência do terreno</strong>:
            o texto bíblico em geral não descreve o caminho (Lucas, por exemplo, não
            descreve a rota de Nazaré a Belém). Toque num dia para destacar a parada.</p>
        </section>
        <div class="ev-grid">
          ${r.etapas.map((e) => `
            <button type="button" class="ev-card" data-tr-day="${e.dia}"
              style="cursor:pointer;${state.viagem.diaSelecionado === e.dia ? 'border-left-color:#b45309;' : ''}">
              <span class="ev-cat">Dia ${e.dia} ${renderEvidenceBadge('Modelo')}</span>
              <span class="ev-title">≈ ${e.km.toFixed(0)} km</span>
              <span class="ev-muted">Parada provável a ${e.fimKm.toFixed(0)} km da origem,
                elevação ≈ ${e.elevacaoParada === null || e.elevacaoParada === undefined ? '—' : `${e.elevacaoParada} m`}.
                Água e povoado exatos não são garantidos pelo modelo.</span>
            </button>`).join('')}
        </div>
        <div data-accordion-group="viagem" style="display:flex;flex-direction:column;gap:9px;">
          ${renderCollapsibleGroup({
            title: 'Passagens dos dois lugares',
            summary: `${origem.nome} · ${destino.nome}`,
            bodyHtml: passagesHtml([...(origem.passagens || []), ...(destino.passagens || [])])
              || '<p class="ev-muted" style="margin:0;">Sem passagem curada para estes lugares.</p>'
          })}
          ${renderCollapsibleGroup({
            title: 'Três dias de caminho (Jn 3:3)',
            summary: 'teste sem diâmetro de muralha',
            bodyHtml: `<p class="ev-muted" style="margin:0;">Nínive fica fora da grade
              desta região, então não há rota calculada para ela aqui — e "três dias
              de caminho" não obriga diâmetro de muralha: a 20–30 km/dia a pé, três
              dias são <strong>60–90 km de percurso</strong>, o que combina com a
              grande área urbana e seus arredores (cidades do complexo assírio),
              não com uma muralha de 60 km. Percurso urbano com paradas rende menos
              que marcha em estrada.</p>${passagesHtml([[32, 3, 3]])}`
          })}
        </div>`;
    }
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Viagem dia a dia</span></div>
        <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <label class="ev-field"><span>Origem</span>${placeSelectHtml('origem', v.origem)}</label>
          <label class="ev-field"><span>Destino</span>${placeSelectHtml('destino', v.destino)}</label>
        </div>
        <div class="ev-field"><span>Transporte</span>${transportPillsHtml('viagem', v.transporte)}</div>
        <div class="ev-field"><span>Estação</span>${seasonPillsHtml('viagem', v.estacao)}</div>
        <p class="ev-muted" style="margin:0;">${esc(est.nota)} Horas de luz aproximadas: ${est.horasLuz} h.</p>
        <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <label class="ev-field"><span>Horas de marcha por dia: ${v.horasDia} h</span>
            <input class="ev-input" type="range" min="4" max="12" step="1" data-tr-hours value="${v.horasDia}"></label>
          <label class="ev-field"><span>Carga</span>
            <select class="ev-select" data-tr-carga>
              <option value="leve"${v.carga === 'leve' ? ' selected' : ''}>Leve</option>
              <option value="normal"${v.carga === 'normal' ? ' selected' : ''}>Normal</option>
              <option value="pesada"${v.carga === 'pesada' ? ' selected' : ''}>Pesada (família/crianças)</option>
            </select></label>
          <label class="ev-field"><span>Ritmo: ${Math.round(v.ritmo * 100)}%</span>
            <input class="ev-input" type="range" min="70" max="130" step="5" data-tr-ritmo value="${Math.round(v.ritmo * 100)}"></label>
        </div>
        <div class="ev-row">
          <button type="button" class="ev-chip" data-tr-preset="nazare-belem">Nazaré → Belém</button>
          <button type="button" class="ev-chip" data-tr-preset="jerusalem-jerico">Jerusalém → Jericó</button>
          <button type="button" class="ev-chip" data-tr-preset="at27">At 27: barco no inverno</button>
        </div>
      </section>
      ${resultHtml}`;
  }

  function isoHtml() {
    const iso = state.iso;
    const origem = place(iso.origem);
    const r = iso.resultado;
    const r2 = iso.resultado2;
    let resultHtml = '';
    if (r && r.bloqueado === 'mare-clausum') {
      resultHtml = renderStatusBox({
        kind: 'empty', title: 'Mar fechado no inverno (mare clausum)',
        message: 'Sem faixa de alcance por barco de novembro a março. Troque para o verão ou para terra.'
      });
    } else if (r) {
      const cellRects = (result, fill, opacity) => result.cells
        .filter((_, i) => i % 2 === 0)
        .map((c) => `<rect x="${c.col}" y="${c.row}" width="1.6" height="1.6" fill="${fill}" opacity="${opacity}"></rect>`)
        .join('');
      const o = xy(origem.lat, origem.lng);
      const tempo = ISO_TEMPOS.find((t) => t.id === iso.tempo);
      resultHtml = `
        <section class="ev-card">
          <div class="ev-card-head"><span class="ev-title">Alcance de ${esc(origem.nome)} em ${esc(tempo.rotulo)}</span>
            <span>${renderEvidenceBadge('Modelo')}</span></div>
          <div class="ev-kv"><span>Transporte</span>
            <span>${esc(state.data.transportes[iso.transporte].rotulo)}${iso.comparar ? ` × ${esc(state.data.transportes[iso.comparar].rotulo)} (roxo)` : ''}</span></div>
          <div class="ev-kv"><span>Ponto mais distante alcançado</span>
            <span>≈ ${Math.round(r.maxKm).toLocaleString('pt-BR')} km em linha reta</span></div>
          <div class="ev-kv"><span>Lugares conhecidos dentro da faixa</span>
            <span>${r.lugaresAlcancados.length}</span></div>
          ${terrainSvgHtml(`
            ${r2 ? cellRects(r2, '#6d28d9', 0.35) : ''}
            ${cellRects(r, '#b45309', 0.45)}
            <circle cx="${o.x}" cy="${o.y}" r="4" fill="#047857" stroke="#fff" stroke-width="1.2"></circle>`)}
          <p class="ev-note">Faixa <strong>irregular por custo de terreno</strong> (subida,
            vale, mar) — nunca um círculo. Fora da grade (lat 29,3–33,6; lng 34,2–36,6)
            o alcance não é calculado.</p>
        </section>
        <section class="ev-card">
          <div class="ev-card-head"><span class="ev-title">Lugares alcançados</span>
            <span>${renderEvidenceBadge('Modelo')}</span></div>
          ${r.lugaresAlcancados.length
            ? `<div class="ev-row">${r.lugaresAlcancados.map((l) => `<span class="ev-chip">${esc(l.nome)}${l.certeza === 'debatido' ? ' (debatido)' : ''}</span>`).join('')}</div>`
            : '<p class="ev-muted" style="margin:0;">Nenhum lugar conhecido dentro da faixa neste tempo.</p>'}
        </section>`;
    }
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Isócronas — até onde se chega</span></div>
        <label class="ev-field"><span>Ponto de partida</span>${placeSelectHtml('iso-origem', iso.origem)}</label>
        <div class="ev-field"><span>Transporte</span>${transportPillsHtml('iso', iso.transporte)}</div>
        <div class="ev-field"><span>Comparar com (opcional)</span>
          <div class="ev-row">
            <button type="button" class="ev-chip${!iso.comparar ? ' is-active' : ''}" data-tr-compare="">Sem comparação</button>
            ${Object.entries(state.data.transportes).map(([id, t]) => `<button type="button"
              class="ev-chip${iso.comparar === id ? ' is-active' : ''}" data-tr-compare="${id}">${esc(t.rotulo)}</button>`).join('')}
          </div></div>
        <div class="ev-field"><span>Tempo de marcha</span>
          <div class="ev-row">${ISO_TEMPOS.map((t) => `<button type="button"
            class="ev-chip${iso.tempo === t.id ? ' is-active' : ''}" data-tr-tempo="${t.id}">${t.rotulo}</button>`).join('')}</div></div>
        <div class="ev-field"><span>Estação</span>${seasonPillsHtml('iso', iso.estacao)}</div>
      </section>
      ${resultHtml}`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando o terreno…', message: 'Lendo o módulo ElevacaoBiblica instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-tr-retry>Tentar de novo</button>';
    }
    return `
      <div class="ev-row" role="tablist" aria-label="Modo">
        <button type="button" class="ev-chip${state.mode === 'viagem' ? ' is-active' : ''}" data-tr-mode="viagem">Viagem dia a dia</button>
        <button type="button" class="ev-chip${state.mode === 'iso' ? ' is-active' : ''}" data-tr-mode="iso">Isócronas (alcance)</button>
      </div>
      ${state.mode === 'viagem' ? viagemHtml() : isoHtml()}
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
              <p class="ev-intro">Quanto tempo levava, por onde o terreno deixava passar e até onde se chegava — com premissas editáveis.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Quanto tempo levava, por onde o terreno
          deixava passar e até onde se chegava — com premissas editáveis.
          ${renderEvidenceBadge('Fato')} ${renderEvidenceBadge('Inferência')} ${renderEvidenceBadge('Modelo')}</p></details>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    bind(container);
  }

  function bind(root) {
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      verseLoader.clear();
      render();
    });
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
      else window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
    });
    root.querySelectorAll('[data-tr-mode]').forEach((btn) => {
      btn.addEventListener('click', () => { state.mode = btn.getAttribute('data-tr-mode'); render(); });
    });
    root.querySelectorAll('[data-tr-place]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const name = sel.getAttribute('data-tr-place');
        if (name === 'origem') state.viagem.origem = sel.value;
        else if (name === 'destino') state.viagem.destino = sel.value;
        else if (name === 'iso-origem') state.iso.origem = sel.value;
        compute(); render();
      });
    });
    root.querySelectorAll('[data-tr-transport]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [name, id] = btn.getAttribute('data-tr-transport').split(':');
        if (name === 'viagem') state.viagem.transporte = id;
        else state.iso.transporte = id;
        compute(); render();
      });
    });
    root.querySelectorAll('[data-tr-season]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [name, id] = btn.getAttribute('data-tr-season').split(':');
        if (name === 'viagem') state.viagem.estacao = id;
        else state.iso.estacao = id;
        compute(); render();
      });
    });
    root.querySelectorAll('[data-tr-tempo]').forEach((btn) => {
      btn.addEventListener('click', () => { state.iso.tempo = btn.getAttribute('data-tr-tempo'); compute(); render(); });
    });
    root.querySelectorAll('[data-tr-compare]').forEach((btn) => {
      btn.addEventListener('click', () => { state.iso.comparar = btn.getAttribute('data-tr-compare'); compute(); render(); });
    });
    root.querySelectorAll('[data-tr-day]').forEach((el) => {
      el.addEventListener('click', () => {
        state.viagem.diaSelecionado = Number(el.getAttribute('data-tr-day'));
        render();
      });
    });
    root.querySelectorAll('[data-tr-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-tr-preset');
        if (preset === 'nazare-belem') Object.assign(state.viagem, { origem: 'nazare', destino: 'belem', transporte: 'pe', estacao: 'verao' });
        if (preset === 'jerusalem-jerico') Object.assign(state.viagem, { origem: 'jerusalem', destino: 'jerico', transporte: 'pe', estacao: 'verao' });
        if (preset === 'at27') Object.assign(state.viagem, { origem: 'cesareia', destino: 'sidom', transporte: 'barco', estacao: 'inverno' });
        compute(); render();
      });
    });
    const hours = root.querySelector('[data-tr-hours]');
    if (hours) hours.addEventListener('input', () => { state.viagem.horasDia = Number(hours.value); compute(); render(); });
    const ritmo = root.querySelector('[data-tr-ritmo]');
    if (ritmo) ritmo.addEventListener('input', () => { state.viagem.ritmo = Number(ritmo.value) / 100; compute(); render(); });
    const carga = root.querySelector('[data-tr-carga]');
    if (carga) carga.addEventListener('change', () => { state.viagem.carga = carga.value; compute(); render(); });
    const retry = root.querySelector('[data-tr-retry]');
    if (retry) retry.addEventListener('click', load);
  }

  render();
  load();
  return () => { destroyed = true; verseLoader.dispose(); };
}
