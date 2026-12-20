import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';
import { loadEbAppJson } from '../formats/ebapp.js';
import { mountEbAppGate } from './ebapp-gate.js';

// Conteúdo no módulo de Aplicações ConteudoVisual.ebapp (fora do app).
let CONVERTER_DATA = null;
let BIBLICAL_HOURS = null;

// O módulo .ebapp guarda só JSON: funções não sobrevivem à extração.
// formatModern era função embutida em cada categoria e se perdeu na
// limpeza de leveza (18/12/2026) — o formatador vive no código, por categoria.
function fmtNum(v, maxFrac = 2) {
  return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: maxFrac });
}
function formatModernValue(catKey, value) {
  const v = Math.max(0, Number(value) || 0);
  if (catKey === 'length') { // fator em metros
    if (v < 1) return `${fmtNum(v * 100)} cm`;
    if (v < 1000) return `${fmtNum(v)} m`;
    return `${fmtNum(v / 1000)} km`;
  }
  if (catKey === 'area') { // fator em m²
    if (v >= 10000) return `${fmtNum(v, 0)} m² (${fmtNum(v / 10000)} ha)`;
    return `${fmtNum(v, 0)} m²`;
  }
  if (catKey === 'weight') { // fator em gramas
    if (v >= 1000) return `${fmtNum(v / 1000)} kg`;
    return `${fmtNum(v)} g`;
  }
  if (catKey === 'volume') { // fator em litros
    if (v < 1) return `${fmtNum(v * 1000, 0)} ml`;
    return `${fmtNum(v)} L`;
  }
  if (catKey === 'money') { // fator em denários (1 = 1 dia de trabalho)
    if (v < 1) return `${fmtNum(v, 4)} de denário`;
    return v === 1 ? '1 dia de trabalho' : `${fmtNum(v, v < 10 ? 2 : 0)} dias de trabalho`;
  }
  return fmtNum(v);
}
function attachFormatters() {
  if (!CONVERTER_DATA) return;
  for (const [key, cat] of Object.entries(CONVERTER_DATA)) {
    if (cat && typeof cat.formatModern !== 'function') {
      cat.formatModern = (value) => formatModernValue(key, value);
    }
  }
}

// Medidas no padrão Festas BC3 (aprovado pelo Fabio em imagem, 18/12/2026):
// painel da unidade selecionada com régua vertical à esquerda, equivalências
// à direita, calculadora em linha e grade tocável. A faixa de categorias NÃO
// fica na tela — categoria e unidade vivem só no menu da 2ª caixa (Fabio,
// 18/12/2026: "essas caixas saem, pois elas já estão no menu"); sem barra de
// duas caixas, os controles voltam para a tela. Cor só com significado:
// faixa de grandeza da unidade (legenda na tela), nunca posição na grade.
const BAND_TEAL = '#0d9488';
const BAND_BLUE = '#2563eb';
const BAND_AMBER = '#d97706';
const BAND_INDIGO = '#4338ca';

function bandForUnit(catKey, unit) {
  const f = Number(unit?.factor) || 0;
  if (catKey === 'length') {
    if (f < 1) return { label: 'Centímetros', color: BAND_TEAL };
    if (f < 1000) return { label: 'Metros', color: BAND_BLUE };
    return { label: 'Quilômetros', color: BAND_AMBER };
  }
  if (catKey === 'area') {
    return f < 10000
      ? { label: 'Metros quadrados', color: BAND_TEAL }
      : { label: 'Hectares', color: BAND_BLUE };
  }
  if (catKey === 'weight') {
    return f < 1000
      ? { label: 'Gramas', color: BAND_TEAL }
      : { label: 'Quilos', color: BAND_BLUE };
  }
  if (catKey === 'volume') {
    if (f < 1) return { label: 'Mililitros', color: BAND_TEAL };
    if (f < 100) return { label: 'Litros', color: BAND_BLUE };
    return { label: 'Centenas de litros', color: BAND_AMBER };
  }
  if (catKey === 'money') {
    if (f < 1) return { label: 'Fração de denário', color: BAND_TEAL };
    if (f < 100) return { label: 'Dias de trabalho', color: BAND_BLUE };
    return { label: 'Meses e anos de trabalho', color: BAND_AMBER };
  }
  return { label: '', color: BAND_BLUE };
}

function bandForHour(hour) {
  const period = String(hour?.period || '');
  if (period.startsWith('Dia')) return { label: 'Dia', color: BAND_AMBER };
  if (period.includes('AT')) return { label: 'Noite — vigílias hebraicas (AT)', color: BAND_INDIGO };
  return { label: 'Noite — vigílias romanas (NT)', color: BAND_BLUE };
}

function shortUnitName(name) {
  return String(name || '').split(' (')[0].split(' /')[0].trim();
}

function fmtRatio(ratio) {
  if (ratio >= 100) return fmtNum(Math.round(ratio), 0);
  if (Math.abs(ratio - Math.round(ratio)) < 0.06) return fmtNum(Math.round(ratio), 0);
  return fmtNum(ratio, ratio < 10 ? 1 : 0);
}

// Equivalências calculadas dos fatores reais do módulo: quantas unidades
// menores cabem na selecionada (1 côvado = 24 dedos, 6 palmos menores,
// 2 palmos). Prefere razões quase inteiras e legíveis; a menor unidade da
// categoria mostra a fração da maior seguinte (1 dedo = 1/4 de palmo menor).
function equivalencesFor(cat, unit) {
  const others = cat.units.filter((u) => u.id !== unit.id && u.factor > 0);
  const byCloseness = (a, b) => {
    const err = (x) => Math.abs(x.ratio - Math.round(x.ratio)) / x.ratio;
    return err(a) - err(b);
  };
  const candidates = others
    .filter((u) => u.factor < unit.factor)
    .map((u) => ({ u, ratio: unit.factor / u.factor }))
    .filter((x) => x.ratio >= 1.4 && x.ratio <= 10000);
  // Razão legível primeiro (estádio = 100 braças, não 10.000 dedos); razão
  // maior só completa se faltarem equivalências (talento = 3.000 siclos).
  const readable = candidates.filter((x) => x.ratio <= 1000).sort(byCloseness);
  const rest = candidates.filter((x) => x.ratio > 1000).sort(byCloseness);
  const smaller = [...readable, ...rest].slice(0, 3).sort((a, b) => b.ratio - a.ratio);
  if (smaller.length) {
    return smaller.map(({ u, ratio }) => ({
      left: `${fmtRatio(ratio)} × ${shortUnitName(u.name)}`,
      right: `${fmtRatio(ratio)} × ${u.modern}`
    }));
  }
  const larger = others
    .filter((u) => u.factor > unit.factor)
    .sort((a, b) => a.factor - b.factor)
    .slice(0, 2);
  return larger.map((u) => {
    const ratio = u.factor / unit.factor;
    return {
      left: `1/${fmtRatio(ratio)} de ${shortUnitName(u.name)}`,
      right: u.modern
    };
  });
}

// Régua vertical logarítmica: todas as unidades cabem na escala, mas só os
// marcos legíveis ganham rótulo (menor, maior, selecionada e os que melhor
// dividem a escala) — 14 rótulos de Comprimento se sobreporiam.
function rulerAnchors(units, selectedId, maxLabels = 6) {
  const sorted = [...units].sort((a, b) => a.factor - b.factor);
  if (sorted.length <= maxLabels) return sorted;
  const chosen = new Map();
  const add = (u) => { if (u) chosen.set(u.id, u); };
  add(sorted[0]);
  add(sorted[sorted.length - 1]);
  add(sorted.find((u) => u.id === selectedId));
  const log = (u) => Math.log10(Math.max(u.factor, 1e-9));
  while (chosen.size < maxLabels) {
    let best = null;
    let bestGap = -1;
    for (const u of sorted) {
      if (chosen.has(u.id)) continue;
      let nearest = Infinity;
      for (const c of chosen.values()) nearest = Math.min(nearest, Math.abs(log(u) - log(c)));
      if (nearest > bestGap) { bestGap = nearest; best = u; }
    }
    if (!best) break;
    add(best);
  }
  const anchors = [...chosen.values()].sort((a, b) => a.factor - b.factor);
  // Rótulo não pode encostar no vizinho (Pesos: beca/siclo e libra/mina
  // ficam a ~5% da régua): sai o marco comum, nunca menor/maior/selecionada.
  const minFactor = sorted[0].factor;
  const maxFactor = sorted[sorted.length - 1].factor;
  const essential = new Set([sorted[0].id, sorted[sorted.length - 1].id, selectedId]);
  return anchors.filter((u, i) => {
    if (essential.has(u.id)) return true;
    const pos = rulerPosition(u.factor, minFactor, maxFactor);
    return anchors.every((other, j) => j === i
      || Math.abs(rulerPosition(other.factor, minFactor, maxFactor) - pos) >= 9);
  });
}

function rulerPosition(factor, minFactor, maxFactor) {
  const lo = Math.log10(Math.max(minFactor, 1e-9));
  const hi = Math.log10(Math.max(maxFactor, lo + 0.001));
  const pos = (Math.log10(Math.max(factor, 1e-9)) - lo) / (hi - lo);
  return Math.min(100, Math.max(0, pos * 100));
}

// Horários: a régua é a linha das 24 horas, do nascer do sol (06:00) ao
// próximo nascer do sol — posição linear pela hora de início, sem escala
// logarítmica inventada.
function hourStartOffset(hour) {
  const m = String(hour?.modern || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return 0;
  const start = Number(m[1]) + Number(m[2]) / 60;
  return (start - 6 + 24) % 24;
}

const DEFAULT_UNIT_BY_CAT = {
  length: 'cubit',
  area: 'yoke_acre',
  weight: 'shekel',
  volume: 'ephah',
  money: 'denarius'
};

function ensureConverterStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-converter-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-converter-styles';
  style.textContent = `
    .vs-conv-top { display:flex; flex-wrap:wrap; gap:14px; align-items:stretch; }
    .vs-conv-ruler-box { width:248px; max-width:100%; display:flex; flex-direction:column; gap:6px; }
    .vs-conv-ruler-title { font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; }
    .vs-conv-ruler { position:relative; flex:1; min-height:330px; }
    .vs-conv-ruler::before {
      content:''; position:absolute; top:6px; bottom:6px; left:128px; width:5px;
      border-radius:3px; background:var(--border, rgba(0,0,0,.14));
    }
    .vs-conv-mark {
      position:absolute; left:0; right:0; transform:translateY(50%);
      display:flex; align-items:center; gap:8px; padding:2px 0; min-height:36px; box-sizing:border-box;
      background:none; border:none; cursor:pointer; font:inherit; color:inherit; text-align:left;
    }
    .vs-conv-mark-name {
      width:118px; flex:none; text-align:right; font-size:13.5px; line-height:1.2;
      color:var(--text-main); padding:2px 6px; border-radius:8px;
    }
    .vs-conv-mark.is-selected .vs-conv-mark-name {
      font-weight:800; border:1.5px solid var(--vs-conv-band, #2563eb);
      background:var(--accent-soft, rgba(37,99,235,.10));
    }
    .vs-conv-mark-dot {
      width:11px; height:11px; flex:none; border-radius:50%; margin-left:-3px;
      border:2px solid var(--bg-surface, #fff); box-sizing:border-box;
    }
    .vs-conv-mark.is-selected .vs-conv-mark-dot { width:15px; height:15px; margin-left:-5px; }
    .vs-conv-mark-tick { width:14px; height:3px; flex:none; border-radius:2px; }
    .vs-conv-mark.is-selected .vs-conv-mark-tick { width:26px; }
    .vs-conv-mark-val { font-size:13.5px; color:var(--text-muted); white-space:nowrap; }
    .vs-conv-mark.is-selected .vs-conv-mark-val { font-weight:800; }
    .vs-conv-ruler-note { font-size:12.5px; color:var(--text-muted); }
    .vs-conv-panel {
      flex:1; min-width:250px; padding:13px; border-radius:10px;
      border:1.5px solid var(--vs-conv-band, #2563eb); background:var(--bg-app);
      display:flex; flex-direction:column; gap:7px;
    }
    .vs-conv-eyebrow { font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; }
    .vs-conv-unit-name { font-size:19px; font-weight:800; line-height:1.25; }
    .vs-conv-unit-val { font-size:34px; font-weight:800; line-height:1.15; }
    .vs-conv-equiv {
      margin-top:4px; padding:11px 13px; border-radius:10px;
      border:1.5px solid var(--vs-conv-band, #2563eb); background:var(--bg-surface, transparent);
      display:flex; flex-direction:column; gap:7px;
    }
    .vs-conv-equiv-row { display:flex; align-items:baseline; justify-content:space-between; gap:12px; }
    .vs-conv-equiv-left { font-weight:800; font-size:15.5px; }
    .vs-conv-equiv-right { color:var(--text-muted); font-size:13.5px; white-space:nowrap; }
    .vs-conv-calc {
      display:flex; flex-wrap:wrap; align-items:center; gap:10px;
      border-top:1px solid var(--border); padding-top:12px; margin-top:2px;
    }
    .vs-conv-calc-label { font-weight:800; font-size:15.5px; }
    .vs-conv-calc-result { font-size:22px; font-weight:800; white-space:nowrap; }
    .vs-conv-legend { display:flex; flex-wrap:wrap; gap:16px; color:var(--text-muted); font-size:13.5px; }
    .vs-conv-legend-dot {
      display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:6px;
    }
    .vs-conv-grid {
      display:grid; grid-template-columns:repeat(auto-fit, minmax(255px, 1fr)); gap:9px;
    }
    .vs-conv-card {
      padding:12px; border-radius:10px; border:1px solid var(--border);
      background:var(--bg-app); display:flex; flex-direction:column; gap:5px; cursor:pointer;
    }
    .vs-conv-card.is-selected {
      border:1.5px solid var(--vs-conv-band, #2563eb);
      background:var(--accent-soft, rgba(37,99,235,.08));
    }
    .vs-conv-card-head {
      display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;
    }
  `;
  document.head.appendChild(style);
}

function renderConverterTabInner(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  attachFormatters();
  ensureConverterStyles();

  let activeCat = 'length';
  let activeUnitId = DEFAULT_UNIT_BY_CAT.length;
  let activeTimeIdx = 0;
  let inputQty = 1;
  let activeRefKey = '';
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function getActiveCatAndUnit() {
    const isTime = activeCat === 'time';
    const cat = CONVERTER_DATA[activeCat] || CONVERTER_DATA.length;
    const unit = !isTime ? (cat.units.find((u) => u.id === activeUnitId) || cat.units[0]) : null;
    const hour = isTime ? (BIBLICAL_HOURS[activeTimeIdx] || BIBLICAL_HOURS[0]) : null;
    return { isTime, cat, unit, hour };
  }

  function selectCategory(key) {
    activeCat = key || 'length';
    activeRefKey = '';
    if (activeCat !== 'time') {
      const cat = CONVERTER_DATA[activeCat];
      const wanted = DEFAULT_UNIT_BY_CAT[activeCat];
      activeUnitId = (cat.units.find((u) => u.id === wanted) || cat.units[0]).id;
      inputQty = 1;
    }
    notifyTopControls(true);
    render();
  }

  function buildCategoryChipsHtml() {
    const isTime = activeCat === 'time';
    return `
      <div class="vs-seg-row">
        ${Object.entries(CONVERTER_DATA).map(([key, c]) => `
          <button type="button" class="vs-chip-btn${activeCat === key ? ' is-active' : ''}" data-conv-cat="${key}">
            ${escapeHtml(c.label)}
          </button>
        `).join('')}
        <button type="button" class="vs-chip-btn${isTime ? ' is-active' : ''}" data-conv-cat="time">Horários &amp; Vigílias</button>
      </div>
    `;
  }

  // Categoria e unidade moram só aqui, no menu da 2ª caixa (docked).
  function buildTopControlsHtml() {
    const { isTime, cat, unit } = getActiveCatAndUnit();
    return `
      <section class="vs-card">
        <div class="vs-card-title">Categoria</div>
        ${buildCategoryChipsHtml()}
        ${!isTime && unit ? `
          <div class="vs-card-title" style="margin-top:6px;">Unidade selecionada</div>
          <div class="vs-controls-grid">
            <select class="vs-select" id="vs-conv-top-unit" aria-label="Unidade bíblica">
              ${cat.units.map((u) => `<option value="${u.id}" ${u.id === unit.id ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.modern)})</option>`).join('')}
            </select>
          </div>
        ` : ''}
      </section>
    `;
  }

  function bindTopControls(scopeRoot) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-conv-cat]').forEach((btn) => {
      btn.addEventListener('click', () => selectCategory(btn.getAttribute('data-conv-cat')));
    });
    scopeRoot.querySelector('#vs-conv-top-unit')?.addEventListener('change', (ev) => {
      activeUnitId = ev.target.value;
      notifyTopControls(false);
      render();
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const { isTime, cat, unit, hour } = getActiveCatAndUnit();
        if (isTime) return hour ? `Horários & Vigílias · ${hour.bible}` : 'Horários & Vigílias';
        const shortUnit = unit ? shortUnitName(unit.name) : '';
        return shortUnit ? `${cat.label} · ${shortUnit}` : cat.label;
      },
      hasDot: () => Boolean(activeCat !== 'length' || activeUnitId !== DEFAULT_UNIT_BY_CAT.length),
      buildHtml: buildTopControlsHtml,
      bind: bindTopControls
    });
  }

  function openInlineConverterRef({ key, title, subtitle, refLbl }) {
    const host = containerEl.querySelector('#vs-conv-inline-host');
    if (!host) return;
    if (!refLbl) {
      activeRefKey = '';
      host.innerHTML = '';
      return;
    }

    activeRefKey = key;
    containerEl.querySelectorAll('[data-conv-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-conv-ref-key') === activeRefKey);
    });

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refLbl,
      onNavigateVerse,
      onClose: () => {
        activeRefKey = '';
        containerEl.querySelectorAll('[data-conv-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function refButtonHtml(key, title, subtitle, refLbl) {
    return `
      <button
        type="button"
        class="app-open-ref-btn${activeRefKey === key ? ' is-active' : ''}"
        data-conv-ref-key="${escapeHtml(key)}"
        data-conv-title="${escapeHtml(title)}"
        data-conv-sub="${escapeHtml(subtitle)}"
        data-conv-ref-lbl="${escapeHtml(refLbl)}"
      >${escapeHtml(refLbl)}</button>
    `;
  }

  function buildRulerHtml({ isTime, cat, unit, hour }) {
    if (isTime) {
      // Marcos legíveis da linha de 24h; marco comum perto demais do
      // selecionado sai para o rótulo não encostar (11ª hora × 1ª vigília).
      const selectedPos = (hourStartOffset(hour) / 24) * 100;
      const anchorsIdx = [...new Set([0, 2, 5, 6, 10, 7, activeTimeIdx])]
        .filter((i) => BIBLICAL_HOURS[i])
        .filter((i) => i === activeTimeIdx
          || Math.abs((hourStartOffset(BIBLICAL_HOURS[i]) / 24) * 100 - selectedPos) >= 7);
      const marks = anchorsIdx.map((idx) => {
        const h = BIBLICAL_HOURS[idx];
        const band = bandForHour(h);
        const pos = (hourStartOffset(h) / 24) * 100;
        const selected = idx === activeTimeIdx;
        return `
          <button type="button" class="vs-conv-mark${selected ? ' is-selected' : ''}"
            style="bottom:${pos.toFixed(1)}%;--vs-conv-band:${band.color};" data-conv-time="${idx}"
            aria-label="${escapeHtml(`${h.bible}, ${h.modern}`)}">
            <span class="vs-conv-mark-name">${escapeHtml(h.bible)}</span>
            <span class="vs-conv-mark-dot" style="background:${band.color};"></span>
            <span class="vs-conv-mark-tick" style="background:${band.color};"></span>
            <span class="vs-conv-mark-val" ${selected ? `style="color:${band.color};"` : ''}>${escapeHtml(h.modern.split(' – ')[0])}</span>
          </button>
        `;
      }).join('');
      return `
        <div class="vs-conv-ruler-box">
          <span class="vs-conv-ruler-title" style="color:${bandForHour(hour).color};">Escala</span>
          <div class="vs-conv-ruler">${marks}</div>
          <span class="vs-conv-ruler-note">linha das 24 horas — do nascer do sol (06:00) ao próximo nascer do sol</span>
        </div>
      `;
    }

    const factors = cat.units.map((u) => u.factor);
    const minFactor = Math.min(...factors);
    const maxFactor = Math.max(...factors);
    const marks = rulerAnchors(cat.units, unit.id).map((u) => {
      const band = bandForUnit(activeCat, u);
      const pos = rulerPosition(u.factor, minFactor, maxFactor);
      const selected = u.id === unit.id;
      return `
        <button type="button" class="vs-conv-mark${selected ? ' is-selected' : ''}"
          style="bottom:${pos.toFixed(1)}%;--vs-conv-band:${band.color};" data-conv-unit="${u.id}"
          aria-label="${escapeHtml(`${u.name}, ${u.modern}`)}">
          <span class="vs-conv-mark-name">${escapeHtml(shortUnitName(u.name))}</span>
          <span class="vs-conv-mark-dot" style="background:${band.color};"></span>
          <span class="vs-conv-mark-tick" style="background:${band.color};"></span>
          <span class="vs-conv-mark-val" ${selected ? `style="color:${band.color};"` : ''}>${escapeHtml(u.modern)}</span>
        </button>
      `;
    }).join('');
    return `
      <div class="vs-conv-ruler-box">
        <span class="vs-conv-ruler-title" style="color:${bandForUnit(activeCat, unit).color};">Escala</span>
        <div class="vs-conv-ruler">${marks}</div>
        <span class="vs-conv-ruler-note">régua logarítmica — passos iguais multiplicam o valor</span>
      </div>
    `;
  }

  function buildPanelHtml({ isTime, cat, unit, hour }) {
    if (isTime) {
      const band = bandForHour(hour);
      const key = `time:${activeTimeIdx}:${hour.ref.label}`;
      return `
        <div class="vs-conv-panel" style="--vs-conv-band:${band.color};">
          <span class="vs-conv-eyebrow" style="color:${band.color};">${escapeHtml(hour.period)}</span>
          <span class="vs-conv-unit-name">${escapeHtml(hour.bible)}</span>
          <span class="vs-conv-unit-val" style="color:${band.color};">${escapeHtml(hour.modern)}</span>
          <span style="color:var(--text-muted);">${escapeHtml(hour.note)}</span>
          <div>${refButtonHtml(key, hour.bible, `${hour.modern} • ${hour.period}`, hour.ref.label)}</div>
          <div class="vs-conv-equiv">
            <span class="vs-conv-eyebrow" style="color:${band.color};">Posição no dia</span>
            <div class="vs-conv-equiv-row">
              <span class="vs-conv-equiv-left">${escapeHtml(hour.modern)}</span>
              <span class="vs-conv-equiv-right">hora moderna</span>
            </div>
            <div class="vs-conv-equiv-row">
              <span class="vs-conv-equiv-left">${escapeHtml(band.label)}</span>
              <span class="vs-conv-equiv-right">período</span>
            </div>
          </div>
        </div>
      `;
    }

    const band = bandForUnit(activeCat, unit);
    const key = `${activeCat}:sel:${unit.ref.label}`;
    const equivRows = equivalencesFor(cat, unit).map((row) => `
      <div class="vs-conv-equiv-row">
        <span class="vs-conv-equiv-left">${escapeHtml(row.left)}</span>
        <span class="vs-conv-equiv-right">${escapeHtml(row.right)}</span>
      </div>
    `).join('');
    return `
      <div class="vs-conv-panel" style="--vs-conv-band:${band.color};">
        <span class="vs-conv-eyebrow" style="color:${band.color};">${escapeHtml(band.label)}</span>
        <span class="vs-conv-unit-name">${escapeHtml(unit.name)}</span>
        <span class="vs-conv-unit-val" style="color:${band.color};">${escapeHtml(unit.modern)}</span>
        <span style="color:var(--text-muted);">${escapeHtml(unit.note)}</span>
        <div>${refButtonHtml(key, unit.name, `≈ ${unit.modern}`, unit.ref.label)}</div>
        <div class="vs-conv-equiv">
          <span class="vs-conv-eyebrow" style="color:${band.color};">Equivale a</span>
          ${equivRows}
          <div class="vs-conv-equiv-row">
            <span class="vs-conv-equiv-left">${escapeHtml(cat.formatModern(unit.factor))}</span>
            <span class="vs-conv-equiv-right">valor moderno</span>
          </div>
        </div>
      </div>
    `;
  }

  function buildLegendHtml({ isTime, cat }) {
    const bands = [];
    const seen = new Set();
    const source = isTime
      ? BIBLICAL_HOURS.map((h) => bandForHour(h))
      : cat.units.map((u) => bandForUnit(activeCat, u));
    for (const band of source) {
      if (!band.label || seen.has(band.label)) continue;
      seen.add(band.label);
      bands.push(band);
    }
    if (bands.length < 2) return '';
    return `
      <div class="vs-conv-legend">
        ${bands.map((b) => `<span><span class="vs-conv-legend-dot" style="background:${b.color};"></span>${escapeHtml(b.label.toLowerCase())}</span>`).join('')}
      </div>
    `;
  }

  function render() {
    if (destroyed || !containerEl) return;

    const state = getActiveCatAndUnit();
    const { isTime, cat, unit, hour } = state;
    const safeQty = Math.max(0, Number(inputQty) || 0);
    const convertedText = unit ? cat.formatModern(safeQty * unit.factor) : '';
    const unitBand = unit ? bandForUnit(activeCat, unit) : null;

    const calculatorHtml = !isTime && unit ? `
      <div class="vs-conv-calc">
        <span class="vs-conv-calc-label">Calculadora</span>
        <input type="number" min="0" step="any" class="vs-select vs-select--compact" id="vs-conv-qty"
          value="${safeQty}" style="max-width:110px;" aria-label="Quantidade" />
        <select class="vs-select" id="vs-conv-unit" style="flex:1;min-width:170px;" aria-label="Unidade bíblica">
          ${cat.units.map((u) => `<option value="${u.id}" ${u.id === unit.id ? 'selected' : ''}>${escapeHtml(u.name)}</option>`).join('')}
        </select>
        <span class="vs-conv-calc-result" id="vs-conv-result" style="color:${unitBand.color};">= ${escapeHtml(convertedText)}</span>
      </div>
    ` : '';

    const gridHtml = isTime
      ? BIBLICAL_HOURS.map((h, idx) => {
          const band = bandForHour(h);
          const key = `time:${idx}:${h.ref.label}`;
          const selected = idx === activeTimeIdx;
          return `
            <article class="vs-conv-card${selected ? ' is-selected' : ''}" tabindex="0" role="button"
              style="border-left:4px solid ${band.color};--vs-conv-band:${band.color};" data-conv-time="${idx}"
              aria-label="${escapeHtml(`${h.bible}, ${h.modern}`)}">
              <div class="vs-conv-card-head">
                <span class="vs-conv-eyebrow" style="color:${band.color};">${escapeHtml(h.period)}</span>
                ${refButtonHtml(key, h.bible, `${h.modern} • ${h.period}`, h.ref.label)}
              </div>
              <strong>${escapeHtml(h.bible)}</strong>
              <div style="font-weight:700;color:${band.color};">${escapeHtml(h.modern)}</div>
              <div style="color:var(--text-muted);">${escapeHtml(h.note)}</div>
            </article>
          `;
        }).join('')
      : cat.units.map((u, idx) => {
          const band = bandForUnit(activeCat, u);
          const key = `${activeCat}:${idx}:${u.ref.label}`;
          const selected = u.id === unit.id;
          return `
            <article class="vs-conv-card${selected ? ' is-selected' : ''}" tabindex="0" role="button"
              style="border-left:4px solid ${band.color};--vs-conv-band:${band.color};" data-conv-unit="${u.id}"
              aria-label="${escapeHtml(`${u.name}, ${u.modern}`)}">
              <div class="vs-conv-card-head">
                <span class="vs-conv-eyebrow" style="color:${band.color};">${escapeHtml(band.label)}</span>
                ${refButtonHtml(key, u.name, `≈ ${u.modern}`, u.ref.label)}
              </div>
              <strong>${escapeHtml(u.name)}</strong>
              <div style="font-weight:700;color:${band.color};">≈ ${escapeHtml(u.modern)}</div>
              <div style="color:var(--text-muted);">${escapeHtml(u.note)}</div>
            </article>
          `;
        }).join('');

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${isTime ? 'Horário selecionado' : 'Unidade selecionada'}</span>
          <span style="color:var(--text-muted);">toque num cartão para trocar</span>
        </div>
        ${docked ? '' : buildCategoryChipsHtml()}
        <div class="vs-conv-top">
          ${buildRulerHtml(state)}
          ${buildPanelHtml(state)}
        </div>
        ${calculatorHtml}
      </section>

      <div id="vs-conv-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${isTime
            ? `Horas e vigílias (${BIBLICAL_HOURS.length})`
            : `Todas as unidades — ${escapeHtml(cat.label)} (${cat.units.length})`}</span>
          <span style="color:var(--text-muted);">toque na referência para ler aqui</span>
        </div>
        ${buildLegendHtml(state)}
        <div class="vs-conv-grid">${gridHtml}</div>
      </section>
    `;

    if (!docked) {
      containerEl.querySelectorAll('[data-conv-cat]').forEach((btn) => {
        btn.addEventListener('click', () => selectCategory(btn.getAttribute('data-conv-cat')));
      });
    }

    const selectUnit = (id) => {
      if (!id || id === activeUnitId) return;
      activeUnitId = id;
      activeRefKey = '';
      notifyTopControls(true);
      render();
    };
    const selectTime = (idx) => {
      const next = Number(idx);
      if (!Number.isInteger(next) || next === activeTimeIdx || !BIBLICAL_HOURS[next]) return;
      activeTimeIdx = next;
      activeRefKey = '';
      notifyTopControls(true);
      render();
    };
    containerEl.querySelectorAll('[data-conv-unit]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-conv-ref-key]')) return;
        selectUnit(el.getAttribute('data-conv-unit'));
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectUnit(el.getAttribute('data-conv-unit'));
        }
      });
    });
    containerEl.querySelectorAll('[data-conv-time]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-conv-ref-key]')) return;
        selectTime(el.getAttribute('data-conv-time'));
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectTime(el.getAttribute('data-conv-time'));
        }
      });
    });

    containerEl.querySelector('#vs-conv-qty')?.addEventListener('input', (ev) => {
      inputQty = ev.target.value;
      const nextSafe = Math.max(0, Number(inputQty) || 0);
      const resultEl = containerEl.querySelector('#vs-conv-result');
      if (resultEl && unit) {
        resultEl.textContent = `= ${cat.formatModern(nextSafe * unit.factor)}`;
      }
    });

    containerEl.querySelector('#vs-conv-unit')?.addEventListener('change', (ev) => {
      selectUnit(ev.target.value);
    });

    containerEl.querySelectorAll('[data-conv-ref-key]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const key = btn.getAttribute('data-conv-ref-key') || '';
        const title = btn.getAttribute('data-conv-title') || '';
        const subtitle = btn.getAttribute('data-conv-sub') || '';
        const refLbl = btn.getAttribute('data-conv-ref-lbl') || '';

        if (activeRefKey === key) {
          openInlineConverterRef({ refLbl: '' });
          btn.classList.remove('is-active');
          return;
        }

        openInlineConverterRef({ key, title, subtitle, refLbl });
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-converter.js
export function renderConverterTab(containerEl, opts = {}) {
  if (!containerEl) return () => {};
  if (CONVERTER_DATA) return renderConverterTabInner(containerEl, opts);
  return mountEbAppGate(containerEl, 'conteudo-visual', async () => {
    const d = await loadEbAppJson('conteudo-visual', 'converter');
    CONVERTER_DATA = d.CONVERTER_DATA; BIBLICAL_HOURS = d.BIBLICAL_HOURS;
  }, () => renderConverterTabInner(containerEl, opts));
}
