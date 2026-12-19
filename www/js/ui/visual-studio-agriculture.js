/**
 * Estúdio Visual → Agricultura e Calendário (Item 45 do plano das
 * 24 ferramentas, 19/12/2026).
 *
 * Roda do ano produtivo no padrão Festas: seletor de região + roda
 * de 12 meses clicável (chuva, plantio, colheita, trabalho, meses
 * hebraicos e festas próximas). Tocar numa cultura abre a ficha
 * (solo, água, ferramentas, estação e passagens na versão escolhida).
 * Dados do módulo ClimaAgricola.ebapp; sem ele, aviso honesto com
 * arquivo e pasta. Selos: ciclos documentados = Fato; médias
 * regionais aplicadas a episódio = Modelo. Sem popup; rolagem
 * preservada nos redesenhos; "Fim da lista".
 */
import { formatReference } from '../core/canon.js';
import {
  loadAgricultureData, hebrewMonthsForGregorian
} from '../formats/agriculture-service.js';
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

const SCOPE_KEY = 'agricultura-calendario';
const RAIN_COLORS = ['#d6c48a', '#9fc5e8', '#5b9bd5', '#1457d9'];

export function renderAgricultureTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    busy: true, error: '', data: null,
    regionId: 'terras-altas', month: 10,
    selectedCropId: '', verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.busy = true; state.error = ''; render();
    try {
      state.data = await loadAgricultureData();
    } catch (err) {
      state.data = null;
      state.error = String((err && err.message)
        || 'Não foi possível carregar o módulo de agricultura.');
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  function region() {
    return state.data.regioes.find((r) => r.id === state.regionId)
      || state.data.regioes[0];
  }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(book, chapter, verse) {
    return verseLoader.textFor(book, chapter, verse);
  }

  function wheelHtml() {
    const data = state.data;
    const reg = region();
    const cx = 260; const cy = 260; const rOuter = 240; const rInner = 128;
    const slices = data.meses.map((name, i) => {
      const a0 = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const a1 = ((i + 1) / 12) * Math.PI * 2 - Math.PI / 2;
      const rain = reg.chuva[i] || 0;
      const selected = state.month === i + 1;
      const x0 = cx + Math.cos(a0) * rOuter; const y0 = cy + Math.sin(a0) * rOuter;
      const x1 = cx + Math.cos(a1) * rOuter; const y1 = cy + Math.sin(a1) * rOuter;
      const x2 = cx + Math.cos(a1) * rInner; const y2 = cy + Math.sin(a1) * rInner;
      const x3 = cx + Math.cos(a0) * rInner; const y3 = cy + Math.sin(a0) * rInner;
      const mid = (a0 + a1) / 2;
      const tx = cx + Math.cos(mid) * ((rOuter + rInner) / 2);
      const ty = cy + Math.sin(mid) * ((rOuter + rInner) / 2);
      return `<g data-ag-month="${i + 1}" style="cursor:pointer;">
        <path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${rOuter} ${rOuter} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}
          L${x2.toFixed(1)} ${y2.toFixed(1)} A${rInner} ${rInner} 0 0 0 ${x3.toFixed(1)} ${y3.toFixed(1)} Z"
          fill="${RAIN_COLORS[rain]}" fill-opacity="${selected ? 1 : 0.55}"
          stroke="var(--bg-app)" stroke-width="2"/>
        <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle"
          font-size="15" font-weight="${selected ? 800 : 600}"
          fill="${rain >= 2 ? '#fff' : 'var(--text-main)'}">${esc(name.slice(0, 3))}</text>
      </g>`;
    }).join('');
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">Roda do ano — ${esc(reg.nome)}</span>
        <span>${renderEvidenceBadge('Modelo')} cor = chuva média</span>
      </div>
      <svg viewBox="0 0 520 520" role="img" aria-label="Roda de 12 meses com nível de chuva"
        style="width:min(100%,520px);height:auto;display:block;margin:0 auto;">
        ${slices}
        <text x="${cx}" y="${cy - 8}" text-anchor="middle" font-size="19" font-weight="800"
          fill="var(--text-main)">${esc(data.meses[state.month - 1])}</text>
        <text x="${cx}" y="${cy + 18}" text-anchor="middle" font-size="13"
          fill="var(--text-muted)">${esc(data.chuvaLegenda[reg.chuva[state.month - 1]] || '')}</text>
      </svg>
      <div class="ev-row" aria-label="Legenda da chuva">
        ${data.chuvaLegenda.map((label, i) => `
          <span class="ev-muted"><span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${RAIN_COLORS[i]};vertical-align:-1px;"></span> ${esc(label)}</span>`).join('')}
      </div>
      <p class="ev-muted" style="margin:0;">Toque num mês da roda. Nível de chuva é média climática
        moderna da região em faixa qualitativa (${renderEvidenceBadge('Modelo')}), não medição antiga.</p>
    </section>`;
  }

  function monthDetailHtml() {
    const data = state.data;
    const reg = region();
    const cycle = data.ciclo[state.month - 1] || {};
    const hebrew = hebrewMonthsForGregorian(data, state.month);
    const feasts = hebrew.flatMap((m) => m.festas.map((f) => `${f} (${m.nome})`));
    return `<section class="ev-card" style="margin:10px 0 6px;">
      <div class="ev-card-head">
        <span class="ev-title">${esc(data.meses[state.month - 1])} na ${esc(reg.nome)}</span>
        <span>${renderEvidenceBadge('Fato')} ciclo geral</span>
      </div>
      <div class="ev-kv"><span>Chuva</span><span>${esc(data.chuvaLegenda[reg.chuva[state.month - 1]] || '')}</span></div>
      <div class="ev-kv"><span>Plantio</span><span>${cycle.plantio && cycle.plantio.length ? esc(cycle.plantio.join(', ')) : '—'}</span></div>
      <div class="ev-kv"><span>Colheita</span><span>${cycle.colheita && cycle.colheita.length ? esc(cycle.colheita.join(', ')) : '—'}</span></div>
      <p class="ev-muted" style="margin:0;">${esc(cycle.trabalho || '')}</p>
      <p class="ev-muted" style="margin:0;">Meses hebraicos próximos (correspondência aproximada):
        ${hebrew.map((m) => `${esc(m.nome)} (${esc(m.gregoriano)})`).join(' · ') || '—'}.
        ${feasts.length ? `Festas próximas: ${esc(feasts.join(', '))}.` : 'Sem festa maior neste trecho do ano.'}</p>
      <p class="ev-muted" style="margin:0;">${esc(reg.descricao)} ${esc(reg.notas)}</p>
    </section>`;
  }

  function cropDetailHtml(crop) {
    return `<section class="ev-card" style="margin:10px 0 6px;border-left-color:#1e9e3a;">
      <div class="ev-card-head">
        <span class="ev-title">${esc(crop.nome)}</span>
        <span>${renderEvidenceBadge('Fato')} ciclo documentado</span>
      </div>
      <p class="ev-muted" style="margin:0;">${esc(crop.descricao)}</p>
      <div class="ev-kv"><span>Solo</span><span>${esc(crop.solo)}</span></div>
      <div class="ev-kv"><span>Água</span><span>${esc(crop.agua)}</span></div>
      <div class="ev-kv"><span>Ferramentas</span><span>${esc(crop.ferramentas)}</span></div>
      <div class="ev-kv"><span>Estação</span><span>${esc(crop.estacao)}</span></div>
      ${crop.passagens.map(([b, c, v]) => {
        const text = verseTextFor(b, c, v);
        return `<div class="ev-verse">${renderPassagePill(b, c, v)}
          ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
      }).join('')}
    </section>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando o ano agrícola…', message: 'Lendo o módulo ClimaAgricola instalado.' });
    }
    if (state.error) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<div><button type="button" class="ev-btn ghost" data-ag-retry="1">Tentar de novo</button></div>';
    }
    const data = state.data;
    if (!data) return '';
    const selectedCrop = data.culturas.find((c) => c.id === state.selectedCropId);
    return `
      ${wheelHtml()}
      ${monthDetailHtml()}
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">Culturas</span>
          <span>${renderEvidenceBadge('Fato')}</span>
        </div>
        <p class="ev-muted" style="margin:0;">Toque numa cultura para a ficha completa com passagens na versão escolhida.</p>
        <div class="ev-row">
          ${data.culturas.map((crop) => `
            <button type="button" class="ev-chip${state.selectedCropId === crop.id ? ' is-active' : ''}"
              data-ag-crop="${esc(crop.id)}">${esc(crop.nome)}</button>`).join('')}
        </div>
      </section>
      ${selectedCrop ? cropDetailHtml(selectedCrop) : ''}
      <div data-accordion-group="agricultura" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: data.semeador.titulo,
          summary: 'Mc 4 no solo real',
          bodyHtml: `<p class="ev-muted" style="margin:0;">${esc(data.semeador.texto)}
            Aplicar a média regional ao episódio é ${renderEvidenceBadge('Modelo')};
            o solo fino sobre calcário das Terras Altas é ${renderEvidenceBadge('Fato')} geográfico.</p>
            <div class="ev-row">${data.semeador.passagens.map(([b, c, v]) => renderPassagePill(b, c, v)).join(' ')}</div>`
        })}
        ${renderCollapsibleGroup({
          title: 'Rebanhos no ano',
          summary: 'ovelhas e cabras',
          bodyHtml: `<p class="ev-muted" style="margin:0;">${esc(data.rebanhos.descricao)}</p>
            <div class="ev-row">${data.rebanhos.passagens.map(([b, c, v]) => renderPassagePill(b, c, v)).join(' ')}</div>`
        })}
        ${renderCollapsibleGroup({
          title: 'Meses hebraicos e festas',
          summary: 'Lv 23 · Dt 16',
          bodyHtml: data.mesesHebraicos.map((m) => `
            <div class="ev-kv"><span>${m.num}. ${esc(m.nome)} (${esc(m.gregoriano)})</span>
            <span>${m.festas.length ? esc(m.festas.join(', ')) : '—'}</span></div>`).join('')
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'ClimaAgricola.ebapp', license: 'base textual Lv 23/Dt 16/Dt 11:14 e calendário de Gezer; chuva em média moderna qualitativa (modelo)' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function controlsHtml() {
    const regions = state.data ? state.data.regioes : [];
    return `
      <div class="ev-row" role="group" aria-label="Região">
        ${regions.map((r) => `
          <button type="button" class="ev-chip${state.regionId === r.id ? ' is-active' : ''}"
            data-ag-region="${esc(r.id)}">${esc(r.nome)}</button>`).join('')}
      </div>
      <div style="margin-top:10px;">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      </div>`;
  }

  // EE-8: atalhos para ferramentas irmãs (sem fundir nada; só
  // aparece quando a ponte onOpenTab do EE-5 está disponível).
  function crossLinksHtml() {
    if (typeof opts.onOpenTab !== 'function') return '';
    return `<div class="ev-row" style="margin-top:4px;">
        <span class="ev-muted">Ferramentas irmãs:</span>
        <button type="button" class="ev-btn ghost small" data-cross-tab="feasts">Ver Festas Bíblicas</button>
        <button type="button" class="ev-btn ghost small" data-cross-tab="realia-capitulo">Ver Realia do Capítulo</button>
      </div>`;
  }
  function bindCrossLinks(root) {
    root.querySelectorAll('[data-cross-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof opts.onOpenTab === 'function') opts.onOpenTab(btn.getAttribute('data-cross-tab'));
      });
    });
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">A roda do ano produtivo: chuvas iniciais e tardias, plantio, colheita, armazenamento e festas.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">A roda do ano produtivo: chuvas iniciais e tardias,
          plantio, colheita, armazenamento e festas.
          ${renderEvidenceBadge('Fato')} ciclos documentados ·
          ${renderEvidenceBadge('Modelo')} médias regionais.</p></details>
      
      ${bodyHtml()}
      ${crossLinksHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-ag-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.regionId = btn.getAttribute('data-ag-region') || 'terras-altas';
        render();
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      verseLoader.clear();
      render();
    });
  }

  function bindBody(root) {
    bindCrossLinks(root);
    root.querySelector('[data-ag-retry]')?.addEventListener('click', load);
    root.querySelectorAll('[data-ag-month]').forEach((node) => {
      node.addEventListener('click', () => {
        state.month = Number(node.getAttribute('data-ag-month')) || 10;
        render();
      });
    });
    root.querySelectorAll('[data-ag-crop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-ag-crop') || '';
        state.selectedCropId = state.selectedCropId === id ? '' : id;
        render();
      });
    });
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Agricultura e Calendário',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  render();
  load();
  return () => { destroyed = true; verseLoader.dispose(); };
}
