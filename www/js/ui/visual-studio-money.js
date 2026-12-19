/**
 * Estúdio Visual → Dinheiro e Poder de Compra (Item 46 do plano das
 * 24 ferramentas, 19/12/2026). Toque em valor monetário no leitor
 * (Medidas) também abre aqui.
 *
 * Nunca em reais/dólares: poder de compra da época em faixa (dias de
 * diarista, trigo, pão, ovelhas, pombas). Unidade com período,
 * emissor/sistema, peso e onde circulava; foto só de exemplar real
 * com imagem liberada (MoedasFotosMuseus), sob demanda ao tocar —
 * sem foto, declarado. Selos Fato (peso/relação) e Modelo (compra).
 * Sem popup; rolagem preservada; "Fim da lista"; versão escolhível.
 */
import {
  MONEY_UNITS, MONEY_EXAMPLES, purchasingPower, coinPhotoForUnit
} from '../formats/money-service.js';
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

const SCOPE_KEY = 'dinheiro-poder-compra';

function fmtRange(range, digits = 0) {
  const f = (n) => Number(n).toLocaleString('pt-BR', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  if (Math.abs(range.max - range.min) < 0.001) return `≈ ${f(range.min)}`;
  return `${f(range.min)}–${f(range.max)}`;
}

export function renderMoneyTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    unitId: 'denario', quantia: 300,
    trigoMin: 6, trigoMax: 14,
    photos: new Map(),
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  function unit() {
    return MONEY_UNITS.find((u) => u.id === state.unitId) || MONEY_UNITS[2];
  }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(book, chapter, verse) {
    return verseLoader.textFor(book, chapter, verse);
  }

  function powerHtml(quantia, current) {
    const power = purchasingPower({
      quantia, unidade: current,
      trigoKgPorDiaMin: state.trigoMin, trigoKgPorDiaMax: state.trigoMax
    });
    const anos = power.anosDiarista.max >= 0.5
      ? ` (${fmtRange(power.anosDiarista, power.anosDiarista.max < 2 ? 1 : 0)} ano(s) de diarista, contando ~300 dias de trabalho/ano)`
      : '';
    return `
      <div class="ev-kv"><span>Dias de diarista</span><span>${fmtRange(power.dias, power.dias.max < 1 ? 3 : 0)} dia(s)${esc(anos)}</span></div>
      <div class="ev-kv"><span>Trigo</span><span>${fmtRange(power.trigoKg)} kg</span></div>
      <div class="ev-kv"><span>Pães comuns</span><span>${fmtRange(power.paes)} pão(ões)</span></div>
      <div class="ev-kv"><span>Ovelhas</span><span>${fmtRange(power.ovelhas, power.ovelhas.max < 10 ? 1 : 0)}</span></div>
      <div class="ev-kv"><span>Pombas (oferta dos pobres)</span><span>${fmtRange(power.pombas)}</span></div>`;
  }

  function photoHtml(current) {
    const photo = state.photos.get(current.id);
    if (photo === undefined) {
      return `<button type="button" class="ev-btn" data-money-photo="${esc(current.id)}">
        Ver foto real de exemplar (museu)</button>`;
    }
    if (photo === 'loading') return '<p class="ev-muted" style="margin:0;">Buscando exemplar com imagem liberada…</p>';
    if (!photo) {
      return '<p class="ev-muted" style="margin:0;">Sem foto real liberada desta denominação no módulo '
        + 'MoedasFotosMuseus (ou módulo não instalado) — nenhuma imagem inventada no lugar.</p>';
    }
    return `
      <img src="${esc(photo.url)}" alt="Exemplar real: ${esc(photo.rotulo)}"
        style="max-width:100%;max-height:280px;border-radius:12px;display:block;"
        onerror="this.outerHTML='<p class=&quot;ev-muted&quot;>A foto real não carregou neste aparelho (rede/coleção). Sem substituta inventada.</p>'">
      <p class="ev-muted" style="margin:6px 0 0;">${esc(photo.rotulo)}
        ${photo.pesoG ? `· ${photo.pesoG} g` : ''}
        ${photo.colecao ? `· ${esc(photo.colecao)}` : ''}
        ${photo.licenca ? `· licença ${esc(photo.licenca)}` : ''}</p>`;
  }

  function bodyHtml() {
    const current = unit();
    return `
      <p class="ev-note"><strong>Nunca em reais ou dólares:</strong> conversão moderna finge precisão que
        não existe. Aqui a quantia vira compra da época, em faixa.
        ${renderEvidenceBadge('Fato')} peso e relação entre unidades ·
        ${renderEvidenceBadge('Modelo')} o que comprava.</p>
      <section class="ev-card" style="margin:10px 0 6px;">
        <div class="ev-card-head">
          <span class="ev-title">${Number(state.quantia).toLocaleString('pt-BR')} × ${esc(current.nome)}</span>
          <span>${renderEvidenceBadge('Modelo')}</span>
        </div>
        ${powerHtml(state.quantia, current)}
        <p class="ev-muted" style="margin:0;">Premissas: 1 dia de diarista compra
          ${state.trigoMin}–${state.trigoMax} kg de trigo (ajustável nos controles),
          5–10 pães comuns, 2–4 pombas; uma ovelha custa 6–12 diárias. Preço variava por ano,
          cidade e safra — por isso faixa, nunca número único.</p>
      </section>
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(current.nome)} — ${esc(current.sistema)}</span>
          <span>${renderEvidenceBadge('Fato')}</span>
        </div>
        <div class="ev-kv"><span>Período</span><span>${esc(current.periodo)}</span></div>
        <div class="ev-kv"><span>Onde circulava</span><span>${esc(current.ondeCirculava)}</span></div>
        <div class="ev-kv"><span>Peso/metal</span><span>${esc(current.peso)}</span></div>
        <div class="ev-kv"><span>Relação</span><span>${esc(current.relacao)}</span></div>
        <p class="ev-muted" style="margin:0;">${esc(current.nota)}</p>
        <div style="margin-top:8px;">${photoHtml(current)}</div>
        ${current.passagens.map(([b, c, v]) => {
          const text = verseTextFor(b, c, v);
          return `<div class="ev-verse">${renderPassagePill(b, c, v)}
            ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
        }).join('')}
      </section>
      <div data-accordion-group="dinheiro" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Exemplos do texto, em poder de compra',
          summary: `${MONEY_EXAMPLES.length} quantias`,
          bodyHtml: MONEY_EXAMPLES.map((example) => {
            const exampleUnit = MONEY_UNITS.find((u) => u.id === example.unidadeId);
            return `<div style="margin-bottom:10px;">
              <p class="ev-muted" style="margin:0;"><strong>${esc(example.rotulo)}</strong>
                ${example.passagens.map(([b, c, v]) => renderPassagePill(b, c, v)).join(' ')}</p>
              ${powerHtml(example.quantia, exampleUnit)}
            </div>`;
          }).join('')
        })}
        ${renderCollapsibleGroup({
          title: 'Tributos e salários da época',
          summary: 'referências',
          bodyHtml: `<p class="ev-muted" style="margin:0;">
            Diária do trabalhador braçal: 1 denário/dracma (Mt 20:2). Imposto do templo:
            meio siclo/didracma por homem adulto ao ano (Mt 17:24). Tributo a César pago
            em denário (Mt 22:19). Soldo e impostos provinciais variavam por região e ano;
            sem fonte local instalada, esta tela não fixa valores de tributo romano além
            dessas referências do próprio texto.</p>`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Pesos e relações', license: 'numismática geral das denominações (fato documentado)' },
        { label: 'Poder de compra', license: 'modelo com premissas declaradas na tela' },
        { label: 'Foto de exemplar', license: 'coleção indicada na legenda, imagem liberada do MoedasFotosMuseus' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" role="group" aria-label="Unidade">
        ${MONEY_UNITS.map((u) => `
          <button type="button" class="ev-chip${state.unitId === u.id ? ' is-active' : ''}"
            data-money-unit="${esc(u.id)}">${esc(u.nome)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));margin-top:10px;">
        <label class="ev-field"><span>Quantia</span>
          <input class="ev-input" type="number" min="0" step="any" data-money-quantia value="${state.quantia}"></label>
        <label class="ev-field"><span>Trigo por diária (mín.): ${state.trigoMin} kg</span>
          <input class="ev-input" type="range" min="3" max="10" step="1" data-money="trigoMin" value="${state.trigoMin}"></label>
        <label class="ev-field"><span>Trigo por diária (máx.): ${state.trigoMax} kg</span>
          <input class="ev-input" type="range" min="8" max="20" step="1" data-money="trigoMax" value="${state.trigoMax}"></label>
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
        <button type="button" class="ev-btn ghost small" data-cross-tab="converter">Conversor de Medidas</button>
        <button type="button" class="ev-btn ghost small" data-cross-tab="moedas-fotos">Moedas e Museus</button>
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
        <p class="ev-intro">Quanto a quantia comprava na época — em faixa, nunca em moeda de hoje.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Quanto a quantia comprava na época — em faixa,
          nunca em moeda de hoje. ${renderEvidenceBadge('Fato')} ${renderEvidenceBadge('Modelo')}</p></details>
      
      ${bodyHtml()}
      ${crossLinksHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-money-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.unitId = btn.getAttribute('data-money-unit') || 'denario';
        render();
      });
    });
    const quantia = root.querySelector('[data-money-quantia]');
    if (quantia) quantia.addEventListener('input', () => {
      state.quantia = Math.max(0, Number(quantia.value) || 0);
      render();
    });
    root.querySelectorAll('[data-money]').forEach((input) => {
      input.addEventListener('input', () => {
        state[input.getAttribute('data-money')] = Number(input.value);
        if (state.trigoMax < state.trigoMin) state.trigoMax = state.trigoMin;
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
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    root.querySelectorAll('[data-money-photo]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const current = unit();
        state.photos.set(current.id, 'loading');
        render();
        const photo = await coinPhotoForUnit(current).catch(() => null);
        if (!destroyed) { state.photos.set(current.id, photo); render(); }
      });
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Dinheiro e Poder de Compra',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => render()
    });
  }
  render();
  return () => { destroyed = true; verseLoader.dispose(); };
}
