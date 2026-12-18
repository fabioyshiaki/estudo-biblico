import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';
import { loadEbAppJson, mountEbAppGate } from '../formats/ebapp.js';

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

function ensureConverterStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-converter-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-converter-styles';
  style.textContent = `
    .vs-conv-result-box {
      padding: 14px;
      border-radius: 10px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-conv-result-val {
      font-size: 20px;
      font-weight: 800;
      color: var(--accent, #274c77);
      line-height: 1.25;
    }
    .vs-conv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(235px, 1fr));
      gap: 9px;
    }
    .vs-conv-card {
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .vs-conv-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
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
  let activeUnitId = 'cubit';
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
    return { isTime, cat, unit };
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

  function buildTopControlsHtml() {
    const { isTime, cat, unit } = getActiveCatAndUnit();
    return `
      <section class="vs-card">
        <div class="vs-card-title">Categoria de Medidas Bíblicas</div>
        ${buildCategoryChipsHtml()}
        ${!isTime && unit ? `
          <div class="vs-card-title" style="margin-top:6px;">Unidade na Calculadora</div>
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
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-conv-cat') || 'length';
        activeRefKey = '';
        if (activeCat !== 'time') {
          activeUnitId = CONVERTER_DATA[activeCat].units[0].id;
          inputQty = 1;
        }
        notifyTopControls(true);
        render();
      });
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
        const { isTime, cat, unit } = getActiveCatAndUnit();
        if (isTime) return 'Horários & Vigílias';
        const shortUnit = unit ? unit.name.split(' (')[0] : '';
        return shortUnit ? `${cat.label} • ${shortUnit}` : cat.label;
      },
      hasDot: () => Boolean(activeCat !== 'length' || activeUnitId !== 'cubit'),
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

  function render() {
    if (destroyed || !containerEl) return;

    const { isTime, cat, unit } = getActiveCatAndUnit();
    const safeQty = Math.max(0, Number(inputQty) || 0);
    const convertedText = unit ? cat.formatModern(safeQty * unit.factor) : '';

    const calculatorSectionHtml = (!docked || !isTime)
      ? `
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">${docked ? `Calculadora — ${escapeHtml(cat.label)}` : 'Conversor de Pesos, Medidas, Área, Moedas e Horários'}</span>
          </div>
          ${docked ? '' : buildCategoryChipsHtml()}

          ${!isTime && unit ? `
            <div class="vs-controls-grid">
              <input type="number" min="0" step="any" class="vs-select vs-select--compact" id="vs-conv-qty" value="${safeQty}" style="max-width:120px;" aria-label="Quantidade" />
              <select class="vs-select" id="vs-conv-unit" aria-label="Unidade bíblica">
                ${cat.units.map((u) => `<option value="${u.id}" ${u.id === unit.id ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.modern)})</option>`).join('')}
              </select>
            </div>

            <div class="vs-conv-result-box">
              <span id="vs-conv-result-desc" style="font-size:13px;font-weight:600;color:var(--text-muted);">${safeQty.toLocaleString('pt-BR')} × ${escapeHtml(unit.name)} equivale aproximadamente a:</span>
              <span class="vs-conv-result-val">${escapeHtml(convertedText)}</span>
              <span style="font-size:13.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(unit.note)}</span>
            </div>
          ` : ''}
        </section>
      `
      : '';

    containerEl.innerHTML = `
      ${calculatorSectionHtml}

      <div id="vs-conv-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${isTime ? 'Relógio Bíblico (Horas do Dia, Vigílias Hebraicas do AT e Romanas do NT)' : `Tabela de Referência — ${escapeHtml(cat.label)} (${cat.units.length})`}</span>
          <span style="color:var(--text-muted);">toque na referência para ler aqui</span>
        </div>
        <div class="vs-conv-grid">
          ${isTime
            ? BIBLICAL_HOURS.map((h, idx) => {
                const key = `time:${idx}:${h.ref.label}`;
                return `
                  <article class="vs-conv-card">
                    <div class="vs-conv-card-head">
                      <strong>${escapeHtml(h.bible)}</strong>
                      <button
                        type="button"
                        class="app-open-ref-btn${activeRefKey === key ? ' is-active' : ''}"
                        data-conv-ref-key="${escapeHtml(key)}"
                        data-conv-title="${escapeHtml(h.bible)}"
                        data-conv-sub="${escapeHtml(`${h.modern} • ${h.period}`)}"
                        data-conv-ref-lbl="${escapeHtml(h.ref.label)}"
                      >${escapeHtml(h.ref.label)}</button>
                    </div>
                    <div style="font-weight:700;color:var(--accent);">${escapeHtml(h.modern)} <span style="font-weight:500;color:var(--text-muted);">• ${escapeHtml(h.period)}</span></div>
                    <div style="color:var(--text-muted);">${escapeHtml(h.note)}</div>
                  </article>
                `;
              }).join('')
            : cat.units.map((u, idx) => {
                const key = `${activeCat}:${idx}:${u.ref.label}`;
                return `
                  <article class="vs-conv-card">
                    <div class="vs-conv-card-head">
                      <strong>${escapeHtml(u.name)}</strong>
                      <button
                        type="button"
                        class="app-open-ref-btn${activeRefKey === key ? ' is-active' : ''}"
                        data-conv-ref-key="${escapeHtml(key)}"
                        data-conv-title="${escapeHtml(u.name)}"
                        data-conv-sub="${escapeHtml(`≈ ${u.modern}`)}"
                        data-conv-ref-lbl="${escapeHtml(u.ref.label)}"
                      >${escapeHtml(u.ref.label)}</button>
                    </div>
                    <div style="font-weight:700;color:var(--accent);">≈ ${escapeHtml(u.modern)}</div>
                    <div style="color:var(--text-muted);">${escapeHtml(u.note)}</div>
                  </article>
                `;
              }).join('')}
        </div>
      </section>
    `;

    if (!docked) {
      containerEl.querySelectorAll('[data-conv-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCat = btn.getAttribute('data-conv-cat') || 'length';
          activeRefKey = '';
          if (activeCat !== 'time') {
            activeUnitId = CONVERTER_DATA[activeCat].units[0].id;
            inputQty = 1;
          }
          render();
        });
      });
    }

    containerEl.querySelector('#vs-conv-qty')?.addEventListener('input', (ev) => {
      inputQty = ev.target.value;
      const nextSafe = Math.max(0, Number(inputQty) || 0);
      const valEl = containerEl.querySelector('.vs-conv-result-val');
      const descEl = containerEl.querySelector('#vs-conv-result-desc');
      if (valEl && unit) {
        valEl.textContent = cat.formatModern(nextSafe * unit.factor);
      }
      if (descEl && unit) {
        descEl.textContent = `${nextSafe.toLocaleString('pt-BR')} × ${unit.name} equivale aproximadamente a:`;
      }
    });

    containerEl.querySelector('#vs-conv-unit')?.addEventListener('change', (ev) => {
      activeUnitId = ev.target.value;
      notifyTopControls(true);
      render();
    });

    containerEl.querySelectorAll('[data-conv-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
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
