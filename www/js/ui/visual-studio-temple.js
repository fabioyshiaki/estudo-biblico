/**
 * Estúdio Visual → Templo em Camadas (Item 48 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Quatro camadas na mesma escala (Salomão, Pós-Exílio, Herodes,
 * plataforma atual) com marcar/desmarcar e transparência por camada;
 * visão de Ezequiel separada, nunca fundida (só aparece sozinha).
 * Planta SVG com zoom/arrastar; toque em pátio/porta/altar/muro abre
 * ficha com passagem na versão escolhida, dimensões em faixa e grau
 * de certeza. Côvado ajustável 44,5–52,5 cm recalcula metros.
 * Reconstruído tracejado. Botão de posição no terreno em Mapas.
 * Monte do Templo em 3D (c. 30 d.C.) do OpenBible.info, MIT,
 * copiado fiel em www/vendor/temple-mount-3d/ por ordem expressa
 * do Fabio (20/12/2026); carrega só ao abrir, sem rede.
 * Sem popup; rolagem preservada; "Fim da lista"; degradação
 * honesta sem o TemploCamadas.ebapp.
 */
import { loadTempleData, cubitsToMeters, formatMeters } from '../formats/temple-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const SCOPE_KEY = 'templo-camadas';

export function renderTempleTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    data: undefined, error: '',
    visible: { salomao: true, zorobabel: false, herodes: true, plataforma: true, ezequiel: false },
    opacity: { salomao: 0.85, zorobabel: 0.85, herodes: 0.55, plataforma: 0.4, ezequiel: 0.9 },
    cubitCm: 45,
    selectedLayer: 'salomao', selectedElement: 'casa',
    panelOpen: true, opacityLayer: 'herodes',
    view: { x: -380, y: -380, w: 760 },
    verseTexts: new Map(), show3d: false,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadTempleData();
      if (state.data.covado && state.data.covado.padraoCm) {
        state.cubitCm = state.data.covado.padraoCm;
      }
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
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

  function planSvgHtml() {
    const layers = (state.data.camadas || []).filter((l) => state.visible[l.id]);
    const height = state.view.w * 0.82;
    // Rótulos sem sobreposição: camada selecionada tem prioridade;
    // rótulo que colidiria com um já posto é omitido (ficha ao tocar).
    const placedLabels = [];
    const labelAllowed = (layer, el) => {
      const cx = el.x + el.w / 2; const cy = el.y + el.h / 2;
      const clash = placedLabels.some((p) =>
        Math.abs(p.cx - cx) < 85 && Math.abs(p.cy - cy) < 20);
      if (clash && layer.id !== state.selectedLayer) return false;
      placedLabels.push({ cx, cy });
      return true;
    };
    // Pré-passa a camada selecionada para ela reservar os lugares.
    layers.filter((l) => l.id === state.selectedLayer)
      .forEach((l) => l.elementos.forEach((el) => labelAllowed(l, el)));
    const layerHtml = layers.map((layer) => `
      <g opacity="${state.opacity[layer.id]}">
        ${layer.elementos.map((el) => {
          const selected = state.selectedLayer === layer.id && state.selectedElement === el.id;
          return `
          <g data-temple-element="${esc(layer.id)}|${esc(el.id)}" style="cursor:pointer;">
            <rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="2"
              fill="${layer.cor}" fill-opacity="${selected ? '0.45' : '0.16'}"
              stroke="${layer.cor}" stroke-width="${selected ? '3' : '1.6'}"
              ${el.reconstruido ? 'stroke-dasharray="7 5"' : ''}></rect>
            ${(() => {
              // Fonte proporcional ao elemento (correção 19/12/2026):
              // só rotula se o nome couber; senão a ficha ao tocar diz.
              const font = Math.min(13, (el.w - 10) / Math.max(1, el.nome.length * 0.56));
              if (el.h < 24 || font < 12) return '';
              if (layer.id !== state.selectedLayer && !labelAllowed(layer, el)) return '';
              return `<text x="${el.x + el.w / 2}" y="${el.y + el.h / 2}"
              text-anchor="middle" dominant-baseline="middle" font-size="${font.toFixed(1)}"
              fill="var(--text-main)" style="pointer-events:none;">${esc(el.nome)}</text>`;
            })()}
          </g>`;
        }).join('')}
      </g>`).join('');
    // barra de escala: 100 côvados
    const scaleX = state.view.x + 16;
    const scaleY = state.view.y + height - 22;
    return `
      <svg id="temple-plan" viewBox="${state.view.x} ${state.view.y} ${state.view.w} ${height}"
        role="img" aria-label="Planta do templo em camadas, mesma escala"
        style="width:100%;height:auto;display:block;background:var(--surface);border:1px solid var(--border);border-radius:12px;touch-action:none;">
        <line x1="-380" y1="0" x2="380" y2="0" stroke="var(--border)" stroke-width="0.7"></line>
        <line x1="0" y1="-380" x2="0" y2="380" stroke="var(--border)" stroke-width="0.7"></line>
        ${layerHtml}
        <g>
          <rect x="${scaleX}" y="${scaleY}" width="100" height="5" fill="var(--text-main)"></rect>
          <text x="${scaleX}" y="${scaleY - 6}" font-size="13" fill="var(--text-main)">
            100 côvados ≈ ${formatMeters(cubitsToMeters(100, state.cubitCm))}</text>
          <text x="${state.view.x + state.view.w - 44}" y="${state.view.y + 26}"
            font-size="16" fill="var(--text-main)">N ↑</text>
        </g>
      </svg>`;
  }

  // Exemplo D aprovado pelo Fabio (19/12/2026): painel de camadas
  // sobre a planta, com opção de ocultar; pílulas marcam/desmarcam
  // e selecionam a camada do controle de transparência.
  function overlayPanelHtml() {
    const layers = state.data.camadas || [];
    if (!state.panelOpen) {
      return `<button type="button" class="ev-chip" data-temple-panel="show"
        style="position:absolute;right:12px;bottom:12px;background:var(--bg-surface);">
        Camadas ▸</button>`;
    }
    const opacityLayer = layers.find((l) => l.id === state.opacityLayer) || layers[0];
    const shortName = (layer) => layer.nome
      .replace('Templo de ', '').replace('Visão de ', '');
    return `
      <div style="position:absolute;left:12px;right:12px;bottom:12px;
        background:var(--bg-surface);opacity:.97;border:1px solid var(--border);
        border-radius:14px;padding:11px 13px;box-shadow:0 4px 16px rgba(0,0,0,.18);">
        <button type="button" class="ev-chip" data-temple-panel="hide"
          style="float:right;">Ocultar ▾</button>
        <div class="ev-row" style="padding-right:96px;">
          ${layers.map((layer) => `
            <button type="button" class="ev-chip${state.visible[layer.id] ? ' is-active' : ''}"
              data-temple-pill="${esc(layer.id)}"
              title="${esc(layer.nome)} (${esc(layer.periodo)})${layer.separada ? ' · separada' : ''}">
              ${state.visible[layer.id] ? '✓ ' : ''}<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${layer.cor};vertical-align:-1px;"></span>
              ${esc(shortName(layer))} ${Math.round(state.opacity[layer.id] * 100)}%
            </button>`).join('')}
        </div>
        ${opacityLayer ? `
        <label class="ev-field" style="margin-top:9px;">
          <span>Transparência — ${esc(shortName(opacityLayer))}: ${Math.round(state.opacity[opacityLayer.id] * 100)}%</span>
          <input class="ev-input" type="range" min="10" max="100" step="5"
            data-temple-opacity="${esc(opacityLayer.id)}"
            value="${Math.round(state.opacity[opacityLayer.id] * 100)}">
        </label>` : ''}
      </div>`;
  }

  function detailHtml() {
    const layer = (state.data.camadas || []).find((l) => l.id === state.selectedLayer);
    if (!layer) return '';
    const el = layer.elementos.find((e) => e.id === state.selectedElement);
    if (!el) return '';
    return `
      <section class="ev-card" style="margin:10px 0 6px;">
        <div class="ev-card-head">
          <span class="ev-title">${esc(el.nome)}</span>
        </div>
        <p class="ev-muted" style="margin:0;">Camada: ${esc(layer.nome)} (${esc(layer.periodo)}).</p>
        <div class="ev-kv"><span>Dimensões</span><span>${esc(el.dimensoes)}</span></div>
        <div class="ev-kv"><span>Nesta planta</span>
          <span>${el.w} × ${el.h} côvados ≈ ${formatMeters(cubitsToMeters(el.w, state.cubitCm))}
            × ${formatMeters(cubitsToMeters(el.h, state.cubitCm))} (côvado de ${state.cubitCm} cm)</span></div>
        <div class="ev-kv"><span>Grau de certeza</span><span>${esc(el.certeza)}</span></div>
        <p class="ev-muted" style="margin:0;">${esc(el.ficha)}</p>
        ${passagesHtml(el.passagens)}
      </section>`;
  }

  // 3D do OpenBible.info: iframe preguiçoso (só nasce ao abrir) e o
  // mesmo nó é reaproveitado entre redesenhos, para a cena/câmera não
  // recarregarem quando o resto da tela redesenha.
  let frame3d = null;
  function temple3dHtml() {
    return `
      <section class="ev-card" style="margin-top:10px;">
        <div class="ev-card-head"><span class="ev-title">Monte do Templo em 3D — c. 30 d.C.</span></div>
        <p class="ev-muted" style="margin:0 0 8px;">Reconstrução interativa do Monte do Templo de Herodes,
          como no site do OpenBible.info: arraste para girar, pinça ou roda para aproximar e toque nos
          pontos para identificar cada lugar. Funciona sem rede, dentro do aplicativo.</p>
        <div class="ev-row" style="margin-bottom:8px;">
          <button type="button" class="ev-btn" data-temple-3d="toggle">${state.show3d ? 'Fechar o 3D' : 'Abrir em 3D'}</button>
          ${state.show3d ? '<button type="button" class="ev-btn" data-temple-3d="fullscreen">Tela cheia</button>' : ''}
        </div>
        ${state.show3d ? '<div data-temple-3d-slot style="border:1px solid var(--border);border-radius:12px;overflow:hidden;background:#0b0a08;"></div>' : ''}
        <p class="ev-muted" style="margin:8px 0 0;">Crédito: visualizador 3D do
          <strong>OpenBible.info</strong> (openbible.info/labs/3d-temple-mount), código-fonte
          openbibleinfo/3D-Temple-Mount sob <strong>licença MIT</strong> — texto completo em
          vendor/temple-mount-3d/LICENSE.md.</p>
      </section>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando as camadas…', message: 'Lendo o módulo TemploCamadas instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-temple-retry>Tentar de novo</button>'
        + temple3dHtml();
    }
    const layers = state.data.camadas || [];
    const ezequielOn = state.visible.ezequiel;
    return `
      <p class="ev-note">Sobreponha <strong>Salomão, Herodes e plataforma atual</strong> na mesma escala
        e ajuste a transparência de cada camada. A visão de <strong>Ezequiel é separada</strong>:
        ao ligá-la, as históricas apagam — visão profética não se funde com construção histórica.
        </p>
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Planta em camadas</span></div>
        <div class="ev-row" style="margin-bottom:8px;">
          <button type="button" class="ev-btn" data-temple-zoom="in">Zoom +</button>
          <button type="button" class="ev-btn" data-temple-zoom="out">Zoom −</button>
          <button type="button" class="ev-btn" data-temple-zoom="reset">Ver tudo</button>
          <button type="button" class="ev-btn" data-temple-maps>Posição no terreno (Mapas)</button>
        </div>
        <div style="position:relative;">
          ${planSvgHtml()}
          ${overlayPanelHtml()}
        </div>
        <p class="ev-muted" style="margin:10px 0 2px;">Mesma escala em todas as camadas (grade em côvados,
          centro comum). Contorno <strong>tracejado</strong> = reconstruído. Arraste para mover;
          botões +/− para zoom. Toque num elemento para a ficha.</p>
      </section>
      ${detailHtml()}
      ${temple3dHtml()}
      <div data-accordion-group="templo" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Sobre cada camada',
          summary: `${layers.length} camadas`,
          bodyHtml: layers.map((layer) => `<p class="ev-muted" style="margin:0;">
            <span style="display:inline-block;width:12px;height:12px;border-radius:4px;background:${layer.cor};vertical-align:-2px;"></span>
            <strong>${esc(layer.nome)}</strong> (${esc(layer.periodo)}${layer.separada ? ' · separada' : ''}):
            ${esc(layer.nota)}</p>`).join('')
        })}
        ${renderCollapsibleGroup({
          title: 'O côvado e a conversão para metros',
          summary: `${state.cubitCm} cm`,
          bodyHtml: `<p class="ev-muted" style="margin:0;">${esc((state.data.covado || {}).nota || '')}
            Mudar o côvado nos controles recalcula todos os metros da tela e da barra de escala;
            a planta continua em côvados, que é a unidade dos textos.</p>`
        })}
        ${renderCollapsibleGroup({
          title: 'Plataforma atual em metros',
          summary: 'medidas aproximadas',
          bodyHtml: (() => {
            const platform = layers.find((l) => l.id === 'plataforma');
            const m = (platform && platform.metros) || {};
            return `<p class="ev-muted" style="margin:0;">Forma trapezoidal: muro oeste ≈ ${m.muroOeste} m,
              leste ≈ ${m.muroLeste} m, norte ≈ ${m.muroNorte} m, sul ≈ ${m.muroSul} m.
              Em côvados de ${state.cubitCm} cm, o muro oeste equivale a cerca de
              ${Math.round((m.muroOeste || 0) * 100 / state.cubitCm).toLocaleString('pt-BR')} côvados.</p>`;
          })()
        })}
      </div>
      ${renderEndOfList(`Fim da lista — ${layers.length} camadas na mesma escala, Ezequiel separado.`)}
      ${renderSourceLicenseFooter([
        { label: 'Dimensões dos textos', license: '1Rs 6–7, 2Cr 3–4, Ed 6:3, Ez 40–48 (referências)' },
        { label: 'Pátios/plataforma', license: 'relatos antigos e medidas atuais aproximadas, em faixa declarada' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' },
        { label: 'Monte do Templo em 3D', license: 'OpenBible.info (openbibleinfo/3D-Temple-Mount), licença MIT' }
      ])}`;
  }

  function controlsHtml() {
    return `
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
        <label class="ev-field"><span>Côvado: ${state.cubitCm} cm (44,5 comum – 52,5 longo)</span>
          <input class="ev-input" type="range" min="44.5" max="52.5" step="0.5"
            data-temple-cubit value="${state.cubitCm}"></label>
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
        <p class="ev-intro">Salomão, Pós-Exílio, Herodes e plataforma atual na mesma escala; Ezequiel separado.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">As dimensões vêm dos textos (1Rs 6–7, 2Cr 3–4, Ed 6:3, Ez 40–48) e de medidas atuais aproximadas da plataforma; contorno tracejado marca o que é reconstruído, e a ficha de cada elemento diz o grau de certeza. A planta fica em côvados, a unidade dos textos — mudar o côvado nos controles recalcula só os metros.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    const cubit = root.querySelector('[data-temple-cubit]');
    if (cubit) cubit.addEventListener('input', () => {
      state.cubitCm = Number(cubit.value);
      render();
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      verseLoader.clear();
      render();
    });
  }

  function bindBody(root) {
    root.querySelectorAll('[data-temple-3d]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-temple-3d');
        if (action === 'toggle') { state.show3d = !state.show3d; render(); }
        if (action === 'fullscreen' && frame3d && frame3d.parentElement
            && frame3d.parentElement.requestFullscreen) {
          frame3d.parentElement.requestFullscreen().catch(() => {});
        }
      });
    });
    const slot3d = root.querySelector('[data-temple-3d-slot]');
    if (slot3d) {
      if (!frame3d) {
        frame3d = document.createElement('iframe');
        frame3d.src = new URL('../../vendor/temple-mount-3d/index.html', import.meta.url).href;
        frame3d.title = 'Monte do Templo em 3D — OpenBible.info';
        frame3d.setAttribute('sandbox', 'allow-scripts allow-popups');
        frame3d.setAttribute('allowfullscreen', '');
        frame3d.style.cssText = 'width:100%;height:min(72vh,760px);border:0;display:block;';
      }
      slot3d.appendChild(frame3d);
    }
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    root.querySelectorAll('[data-temple-panel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.panelOpen = btn.getAttribute('data-temple-panel') === 'show';
        render();
      });
    });
    root.querySelectorAll('[data-temple-pill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-temple-pill');
        state.opacityLayer = id;
        const layer = (state.data.camadas || []).find((l) => l.id === id);
        if (!state.visible[id] && layer && layer.separada) {
          Object.keys(state.visible).forEach((key) => { state.visible[key] = key === id; });
          state.selectedLayer = id;
          state.selectedElement = layer.elementos[0].id;
        } else if (!state.visible[id]) {
          state.visible[id] = true;
          state.visible.ezequiel = false;
        } else {
          state.visible[id] = false;
        }
        render();
      });
    });
    root.querySelectorAll('[data-temple-layer]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = input.getAttribute('data-temple-layer');
        const layer = (state.data.camadas || []).find((l) => l.id === id);
        if (input.checked && layer && layer.separada) {
          // Ezequiel nunca fundido: ligar apaga as históricas.
          Object.keys(state.visible).forEach((key) => { state.visible[key] = key === id; });
          state.selectedLayer = id;
          state.selectedElement = layer.elementos[0].id;
        } else if (input.checked) {
          state.visible[id] = true;
          state.visible.ezequiel = false;
        } else {
          state.visible[id] = false;
        }
        render();
      });
    });
    root.querySelectorAll('[data-temple-opacity]').forEach((input) => {
      input.addEventListener('input', () => {
        state.opacity[input.getAttribute('data-temple-opacity')] = Number(input.value) / 100;
        render();
      });
    });
    root.querySelectorAll('[data-temple-element]').forEach((el) => {
      el.addEventListener('click', () => {
        const [layerId, elementId] = el.getAttribute('data-temple-element').split('|');
        state.selectedLayer = layerId;
        state.selectedElement = elementId;
        render();
      });
    });
    root.querySelectorAll('[data-temple-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-temple-zoom');
        if (mode === 'reset') state.view = { x: -380, y: -380, w: 760 };
        else {
          const factor = mode === 'in' ? 0.7 : 1.45;
          const cx = state.view.x + state.view.w / 2;
          const cy = state.view.y + state.view.w * 0.41;
          state.view.w = Math.max(120, Math.min(900, state.view.w * factor));
          state.view.x = cx - state.view.w / 2;
          state.view.y = cy - state.view.w * 0.41;
        }
        render();
      });
    });
    const mapsBtn = root.querySelector('[data-temple-maps]');
    if (mapsBtn) mapsBtn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:activate-workspace-tab', {
        detail: { workspace: 'maps' }
      }));
    });
    const retry = root.querySelector('[data-temple-retry]');
    if (retry) retry.addEventListener('click', load);
    const svg = root.querySelector('#temple-plan');
    if (svg) {
      let drag = null;
      svg.addEventListener('pointerdown', (ev) => {
        drag = { x: ev.clientX, y: ev.clientY, viewX: state.view.x, viewY: state.view.y };
      });
      svg.addEventListener('pointermove', (ev) => {
        if (!drag) return;
        const rect = svg.getBoundingClientRect();
        const scale = state.view.w / Math.max(1, rect.width);
        state.view.x = drag.viewX - (ev.clientX - drag.x) * scale;
        state.view.y = drag.viewY - (ev.clientY - drag.y) * scale;
        const height = state.view.w * 0.82;
        svg.setAttribute('viewBox', `${state.view.x} ${state.view.y} ${state.view.w} ${height}`);
      });
      const end = () => { drag = null; };
      svg.addEventListener('pointerup', end);
      svg.addEventListener('pointercancel', end);
      svg.addEventListener('pointerleave', end);
    }
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Templo em Camadas',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  render();
  load();
  return () => { destroyed = true; verseLoader.dispose(); if (frame3d) { frame3d.remove(); frame3d = null; } };
}
