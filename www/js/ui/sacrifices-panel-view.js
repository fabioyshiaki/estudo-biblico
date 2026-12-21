/**
 * Visualizador Unificado do Sistema Sacrificial Bíblico (`biblical_sacrifices.db`) — v2.0.
 * - Workspace (`openSacrificesWorkspaceModal`):
 *   • 1ª caixa da barra superior: seleciona entre as 6 seções principais.
 *   • 2ª caixa da barra superior: hospeda exclusivamente os filtros/seletores da seção ativa
 *     (Taxonomia, Consultor, Calculadora, Relatos/Períodos, Camadas Mishná/Leis/Arq. e Passagens).
 *   • Todas as funções movidas para a 2ª caixa foram removidas da página principal.
 * - Aba do Estúdio Visual (`renderSacrificesTab`): mesmo conteúdo/estado do workspace,
 *   montado no corpo do Estúdio; acoplado, as 6 seções e os filtros da seção ativa
 *   vão para a 2ª caixa do Estúdio via ponte de plugin (sem barra própria).
 * - Controlador contextual (`createSacrificesPanelController`): mantido intacto para o painel
 *   de Texto Original aberto a partir da etiqueta `Sacrifícios` em um versículo.
 */

import { formatReference } from '../core/canon.js';
import { registerMenuCloser } from './menu-coordinator.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner
} from '../core/workspace-topbar-bridge.js';
import {
  registerOverflowAreaProvider,
  unregisterOverflowAreaProvider
} from './shell-menus.js';
import {
  SAC_TABS,
  CALC_SCOPES,
  getSacrificesSecondaryBoxLabel,
  openSacrificesPrimaryMenu,
  openSacrificesSecondaryMenu,
  buildSacrificesSecondaryControlsHtml,
  bindSacrificesSecondaryControls
} from './sacrifices-topbar-menus.js';
import {
  OFFERER_ROLE_LABELS,
  RECORD_KIND_LABELS,
  SACRIFICE_CATEGORY_LABELS,
  ELEMENT_KIND_LABELS,
  clearSacrificesCache,
  loadSacrificesAtlasData,
  filterPrescribedRules,
  computeSacrificialCalendar,
  searchSacrificesCommandmentsAndTopics,
  querySacrificesMishnah,
  getSacrificesVerseBundle,
  buildSacrificesAiGroundingText
} from '../formats/sacrifices-service.js';

let activeWorkspaceOverlay = null;
let activeWorkspaceCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumPt(val, decimals = 0) {
  const n = Number(val) || 0;
  try {
    return n.toLocaleString('pt-BR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  } catch (err) {
    return decimals > 0 ? n.toFixed(decimals).replace('.', ',') : String(n);
  }
}

function formatQty(num, unit) {
  const n = Number(num) || 0;
  const formatted = Number.isInteger(n) ? formatNumPt(n, 0) : formatNumPt(n, 1);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function ensureSacrificesPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('sacrifices-panel-styles')) return;

  const st = document.createElement('style');
  st.id = 'sacrifices-panel-styles';
  st.textContent = `
    /* EE-9: cores categóricas como tokens locais; no escuro
       (dark/midnight/oled via data-theme-mode) variantes claras
       para texto, mantendo contraste >= 4,5:1 sobre --bg-surface. */
    :root {
      --sac-red: #b91c1c;
      --sac-brown: #92400e;
      --sac-violet: #6d28d9;
    }
    [data-theme-mode="dark"] {
      --sac-red: #f87171;
      --sac-brown: #fbbf24;
      --sac-violet: #c4b5fd;
    }
    .sac-overlay {
      position: fixed;
      inset: 0;
      z-index: 1520;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      display: flex;
      flex-direction: column;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .sac-overlay.ws-docked-overlay {
      top: var(--topbar-height, 56px);
      z-index: 120;
    }
    .sac-shell {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      width: 100%;
    }
    .sac-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .sac-header.hidden { display: none !important; }
    .sac-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 12px 14px 28px;
      -webkit-overflow-scrolling: touch;
    }
    .sac-inner {
      max-width: 880px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .sac-card {
      padding: 16px;
      border-radius: 14px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-card, var(--bg-surface, #ffffff));
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 14px;
      line-height: 1.6;
    }
    .sac-card--accent { border-left: 4px solid var(--sac-col, #b91c1c); }
    .sac-card--warn { border-left: 4px solid var(--ev-inferencia, #b45309); background: color-mix(in srgb, var(--ev-inferencia, #b45309) 8%, var(--bg-card, var(--bg-surface))); }
    .sac-card--sec { border-left: 4px solid var(--ev-modelo, #6d28d9); background: color-mix(in srgb, var(--ev-modelo, #6d28d9) 7%, var(--bg-card, var(--bg-surface))); }
    .sac-head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sac-title { font-size: 16px; font-weight: 800; color: var(--text-main, #1f2328); }
    .sac-heb { font-size: 18px; font-weight: 700; direction: rtl; color: var(--sac-red); }
    .sac-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--sac-col, #b91c1c) 16%, var(--bg-card, var(--bg-surface)));
      border: 1px solid var(--sac-col, #b91c1c);
      color: var(--text-main);
      font-size: var(--fs-1, 12px);
      font-weight: 800;
      line-height: 1.4;
      white-space: nowrap;
    }
    .sac-badge--soft {
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
    }
    .sac-btn-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .sac-btn {
      min-height: 40px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .sac-btn--primary { background: #b91c1c; border-color: #b91c1c; color: #ffffff; }
    .sac-btn--ai { background: var(--accent, #274c77); border-color: var(--accent, #274c77); color: var(--accent-text, #ffffff); }
    .sac-filters-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 8px; }
    .sac-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .sac-field label { font-size: var(--fs-1, 12px); font-weight: 800; text-transform: uppercase; color: var(--text-muted, #5a616a); }
    .sac-select,
    .sac-input {
      min-height: 44px;
      padding: 8px 12px;
      border-radius: 10px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 600;
      width: 100%;
      box-sizing: border-box;
    }
    .sac-kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 6px; }
    .sac-kv {
      padding: 8px 2px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .sac-kv-k { font-size: var(--fs-1, 12px); font-weight: 800; text-transform: uppercase; color: var(--text-muted, #5a616a); }
    .sac-kv-v { font-size: 12.4px; font-weight: 700; color: var(--text-main, #1f2328); word-break: break-word; }
    .sac-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 7px; }
    .sac-stat-box {
      padding: 12px 8px;
      border-radius: 12px;
      border-top: 3px solid var(--sac-col, #b91c1c);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 2px;
      text-align: center;
    }
    .sac-stat-num { font-size: 24px; font-weight: 900; color: var(--text-main, #1f2328); line-height: 1.15; }
    .sac-stat-lbl { font-size: var(--fs-1, 12px); font-weight: 700; color: var(--text-muted, #5a616a); }
    .sac-table-wrap { overflow-x: auto; border-radius: 8px; border: 1px solid var(--border, rgba(31, 35, 40, 0.14)); }
    .sac-table { width: 100%; border-collapse: collapse; font-size: 13.5px; background: var(--bg-surface, #ffffff); }
    .sac-table th, .sac-table td { padding: 10px; border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1)); text-align: left; }
    .sac-table th { background: var(--bg-app, #f5f1e8); font-size: var(--fs-1, 12px); font-weight: 800; text-transform: uppercase; color: var(--text-muted, #5a616a); white-space: nowrap; }
    .sac-table td.num, .sac-table th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .sac-mishnah-he { direction: rtl; text-align: right; font-size: 15.5px; line-height: 1.65; padding: 7px 9px; border-radius: 7px; background: var(--bg-app, #f5f1e8); user-select: text; }
    .sac-menu-backdrop { position: fixed; inset: 0; z-index: 1535; background: rgba(12, 16, 22, 0.34); }
    .sac-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      max-height: min(80vh, 540px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
    }
    .sac-menu-item {
      width: 100%;
      min-height: 40px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.2px;
      font-weight: 700;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .sac-menu-item.is-active { color: var(--sac-red); background: color-mix(in srgb, var(--sac-red) 12%, transparent); }
  `;
  document.head.appendChild(st);
}

function renderMissingDbHtml({ onOpenDownloadInbox = null } = {}) {
  return `
    <section class="sac-card sac-card--accent">
      <div class="sac-title">Base <code>biblical_sacrifices.db</code> ainda não instalada</div>
      <div style="color:var(--text-muted);">
        Coloque o arquivo <strong><code>biblical_sacrifices.db</code></strong> em
        <code>EstudoBiblico/Download/</code> ou diretamente em
        <code>EstudoBiblico/Bancos/Sacrificios/biblical_sacrifices.db</code>.
      </div>
      ${typeof onOpenDownloadInbox === 'function' ? `
        <div class="sac-btn-row">
          <button type="button" class="sac-btn sac-btn--primary" id="sac-open-inbox">Verificar pasta de download</button>
        </div>
      ` : ''}
    </section>
  `;
}

function renderTypesTabHtml(atlas, state, { hasDict = false, hasAi = false, hideInlineControls = false } = {}) {
  const catFilter = state.typeCategory || 'all';
  const filtered = atlas.types.filter((t) => catFilter === 'all' || t.category === catFilter);

  const inlineControls = hideInlineControls ? '' : `
    <section class="sac-card">
      <div class="sac-head-row">
        <span class="sac-title">Taxonomia Sacrificial Hebraica &amp; Grega (${filtered.length}/${atlas.types.length})</span>
      </div>
      <div class="sac-btn-row">
        <button type="button" class="sac-btn${catFilter === 'all' ? ' sac-btn--primary' : ''}" data-sac-type-cat="all">Todos (${atlas.types.length})</button>
        ${Object.entries(SACRIFICE_CATEGORY_LABELS).map(([cid, lbl]) => `
          <button type="button" class="sac-btn${catFilter === cid ? ' sac-btn--primary' : ''}" data-sac-type-cat="${cid}">${escapeHtml(lbl)}</button>
        `).join('')}
      </div>
    </section>
  `;

  return `
    ${inlineControls}
    ${filtered.map((t) => `
      <article class="sac-card sac-card--accent" style="--sac-col:${t.category === 'major_5' ? '#b91c1c' : (t.category === 'special' ? '#7c3aed' : '#0369a1')};">
        <div class="sac-head-row">
          <div>
            <div class="sac-title">${escapeHtml(t.name_pt)}</div>
            <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(t.translit)} • ${escapeHtml(SACRIFICE_CATEGORY_LABELS[t.category] || t.category)}</div>
          </div>
          <span class="sac-heb">${escapeHtml(t.hebrew_term)}</span>
        </div>

        <div class="sac-btn-row">
          <span class="sac-badge" style="--sac-col:#274c77;">Strong ${escapeHtml(t.strong_hebrew)}</span>
          <span class="sac-badge sac-badge--soft">LXX: ${escapeHtml(t.lxx_greek)}</span>
          <span class="sac-badge sac-badge--soft">NT: ${escapeHtml(t.nt_greek)}</span>
          <span class="sac-badge sac-badge--soft">${escapeHtml(t.mandatory_or_voluntary === 'obrigatorio' ? 'Obrigatório' : (t.mandatory_or_voluntary === 'voluntario' ? 'Voluntário' : 'Obrigatório / Voluntário'))}</span>
        </div>

        <div><strong>Finalidade ritual:</strong> ${escapeHtml(t.purpose_pt)}</div>
        <div class="sac-kv-grid">
          <div class="sac-kv">
            <span class="sac-kv-k">Rito do Sangue</span>
            <span class="sac-kv-v">${escapeHtml(t.blood_rite_pt)}</span>
          </div>
          <div class="sac-kv">
            <span class="sac-kv-k">Queima &amp; Destino das Partes</span>
            <span class="sac-kv-v">${escapeHtml(t.burning_rite_pt)}</span>
          </div>
        </div>
        <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(t.summary_pt)}</div>

        <div class="sac-btn-row">
          <button type="button" class="sac-btn" data-sac-filter-by-type="${escapeHtml(t.code)}">Ver prescrições deste tipo</button>
          ${hasDict && t.strong_hebrew ? `<button type="button" class="sac-btn" data-sac-dict="${escapeHtml(t.strong_hebrew)}">Dicionário (${escapeHtml(t.strong_hebrew)})</button>` : ''}
          ${hasAi ? `<button type="button" class="sac-btn sac-btn--ai" data-sac-ai-type="${escapeHtml(t.code)}">Explicar na IA</button>` : ''}
        </div>
      </article>
    `).join('')}
  `;
}

function renderConsultTabHtml(atlas, state, { hasDict = false, hideInlineControls = false } = {}) {
  const filtered = filterPrescribedRules(atlas.rules, {
    elementCode: state.filterElement,
    offererRole: state.filterOfferer,
    sacrificeTypeCode: state.filterType,
    occasionCode: state.filterOccasion,
    povertyOnly: state.filterPovertyOnly,
    query: state.consultQuery
  });

  const hasActiveFilter =
    state.filterElement !== 'all' ||
    state.filterOfferer !== 'all' ||
    state.filterType !== 'all' ||
    state.filterOccasion !== 'all' ||
    state.filterPovertyOnly ||
    Boolean(state.consultQuery);

  const inlineControls = hideInlineControls ? '' : `
    <section class="sac-card">
      <div class="sac-head-row">
        <span class="sac-title">Consultor "Quem / Condição → Oferta" (${filtered.length} ${filtered.length === 1 ? 'prescrição' : 'prescrições'})</span>
        ${hasActiveFilter ? '<button type="button" class="sac-btn" id="sac-consult-reset">Limpar filtros</button>' : ''}
      </div>
      <div class="sac-filters-grid">
        <div class="sac-field">
          <label for="sac-f-elem">Animal / Elemento</label>
          <select id="sac-f-elem" class="sac-select">
            <option value="all">Todos os elementos (${atlas.elements.length})</option>
            ${atlas.elements.map((el) => `
              <option value="${escapeHtml(el.code)}" ${state.filterElement === el.code ? 'selected' : ''}>
                ${escapeHtml(el.species_pt)} (${escapeHtml(ELEMENT_KIND_LABELS[el.kind] || el.kind)})
              </option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac-f-role">Ofertante / Condição Social</label>
          <select id="sac-f-role" class="sac-select">
            <option value="all">Todos os ofertantes</option>
            ${Object.entries(OFFERER_ROLE_LABELS).map(([k, lbl]) => `
              <option value="${k}" ${state.filterOfferer === k ? 'selected' : ''}>${escapeHtml(lbl)}</option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac-f-type">Tipo de Oferta</label>
          <select id="sac-f-type" class="sac-select">
            <option value="all">Todos os tipos</option>
            ${atlas.types.map((t) => `
              <option value="${escapeHtml(t.code)}" ${state.filterType === t.code ? 'selected' : ''}>${escapeHtml(t.name_pt)}</option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac-f-occ">Ocasião / Festa</label>
          <select id="sac-f-occ" class="sac-select">
            <option value="all">Todas as ocasiões</option>
            ${atlas.occasions.map((o) => `
              <option value="${escapeHtml(o.code)}" ${state.filterOccasion === o.code ? 'selected' : ''}>${escapeHtml(o.name_pt)}</option>
            `).join('')}
          </select>
        </div>
      </div>
      <div class="sac-btn-row">
        <input type="search" id="sac-f-query" class="sac-input" style="flex:1 1 200px;"
          value="${escapeHtml(state.consultQuery)}"
          placeholder="Buscar por condição, parte queimada, passagem..." />
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.2px;font-weight:700;cursor:pointer;">
          <input type="checkbox" id="sac-f-poverty" ${state.filterPovertyOnly ? 'checked' : ''} />
          Somente alternativas para pobres
        </label>
      </div>
    </section>
  `;

  return `
    ${inlineControls}
    ${filtered.length
      ? filtered.map((r) => `
          <article class="sac-card sac-card--accent" style="--sac-col:${r.is_poverty_alt ? '#059669' : '#b91c1c'};">
            <div class="sac-head-row">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="sac-badge" style="--sac-col:#b91c1c;">Prescrição Legal</span>
                <span class="sac-badge sac-badge--soft">${escapeHtml(r.sacrificeTypeNamePt)}</span>
                ${r.is_poverty_alt ? `<span class="sac-badge" style="--sac-col:#059669;">Alternativa Pobreza Nível ${r.alt_tier}</span>` : ''}
              </div>
              <button type="button" class="sac-btn" data-sac-jump="${r.book}:${r.chapter}:${r.verse_start}">${escapeHtml(r.refPt)}</button>
            </div>
            <div class="sac-title">${escapeHtml(r.condition_pt)}</div>
            <div class="sac-kv-grid">
              <div class="sac-kv">
                <span class="sac-kv-k">Elemento &amp; Quantidade</span>
                <span class="sac-kv-v">${escapeHtml(formatQty(r.quantity_num, r.quantity_unit))} — ${escapeHtml(r.elementNamePt)}</span>
              </div>
              <div class="sac-kv">
                <span class="sac-kv-k">Ofertante</span>
                <span class="sac-kv-v">${escapeHtml(r.offererRoleLabelPt)}</span>
              </div>
              <div class="sac-kv">
                <span class="sac-kv-k">Ocasião</span>
                <span class="sac-kv-v">${escapeHtml(r.occasionNamePt)}</span>
              </div>
              <div class="sac-kv">
                <span class="sac-kv-k">Altar / Queima</span>
                <span class="sac-kv-v">${escapeHtml(r.parts_altar || '—')}</span>
              </div>
              <div class="sac-kv">
                <span class="sac-kv-k">Porção do Sacerdote</span>
                <span class="sac-kv-v">${escapeHtml(r.parts_priest || '—')}</span>
              </div>
              <div class="sac-kv">
                <span class="sac-kv-k">Ofertante / Fora do Arraial</span>
                <span class="sac-kv-v">${escapeHtml([r.parts_offerer !== 'Nenhum' ? `Ofertante: ${r.parts_offerer}` : '', r.parts_outside_camp !== 'Nenhum' ? `Fora do arraial: ${r.parts_outside_camp}` : ''].filter(Boolean).join(' • ') || 'Nenhum')}</span>
              </div>
            </div>
            ${r.harmonic_note_pt ? `<div style="font-size:12px;color:var(--sac-brown);font-weight:600;">Nota exegética/harmônica: ${escapeHtml(r.harmonic_note_pt)}</div>` : ''}
            <div class="sac-btn-row">
              ${hasDict && r.elementStrong ? `<button type="button" class="sac-btn" data-sac-dict="${escapeHtml(r.elementStrong)}">Strong Animal (${escapeHtml(r.elementStrong)})</button>` : ''}
              ${hasDict && r.sacrificeStrong ? `<button type="button" class="sac-btn" data-sac-dict="${escapeHtml(r.sacrificeStrong)}">Strong Oferta (${escapeHtml(r.sacrificeStrong)})</button>` : ''}
            </div>
          </article>
        `).join('')
      : '<div class="sac-card">Nenhuma prescrição corresponde à combinação de filtros atual.</div>'}
  `;
}

function renderCalculatorTabHtml(state, { hasAi = false, hideInlineControls = false } = {}) {
  const calc = computeSacrificialCalendar({
    scope: state.calcScope,
    pentecostMode: state.calcPentecostMode,
    includeTamidInFeast: state.calcIncludeTamid
  });
  const tot = calc.totals;
  const showTamidToggle = !['daily', 'lunar_year_common', 'lunar_year_leap'].includes(state.calcScope);
  const showPentecostSelector = ['pentecost', 'lunar_year_common', 'lunar_year_leap'].includes(state.calcScope);

  return `
    <section class="sac-card sac-card--warn">
      <div class="sac-title" style="color:var(--sac-brown);">Distinção Metodológica — Prescrição Ritual &times; História Efetiva</div>
      <div style="font-size:12.2px;">
        Esta calculadora contabiliza exclusivamente os <strong>sacrifícios públicos obrigatórios prescritos</strong> em
        Números 28–29, Levítico 16/23 e Êxodo 29.
      </div>
    </section>

    <section class="sac-card">
      <div class="sac-head-row">
        <span class="sac-title">${escapeHtml(calc.title)}</span>
        ${hasAi ? '<button type="button" class="sac-btn sac-btn--ai" id="sac-calc-ai">Explicar cálculo na IA</button>' : ''}
      </div>

      ${!hideInlineControls ? `
        <div class="sac-filters-grid">
          <div class="sac-field">
            <label for="sac-calc-scope">Período ou Festa</label>
            <select id="sac-calc-scope" class="sac-select">
              ${CALC_SCOPES.map((sc) => `
                <option value="${sc.id}" ${state.calcScope === sc.id ? 'selected' : ''}>${escapeHtml(sc.label)}</option>
              `).join('')}
            </select>
          </div>
          ${showPentecostSelector ? `
            <div class="sac-field">
              <label for="sac-calc-pent">Tradição de Pentecostes (Nm 28 &times; Lv 23)</label>
              <select id="sac-calc-pent" class="sac-select">
                <option value="numbers28" ${state.calcPentecostMode === 'numbers28' ? 'selected' : ''}>Números 28:27 + Pacíficas Lv 23:19</option>
                <option value="leviticus23" ${state.calcPentecostMode === 'leviticus23' ? 'selected' : ''}>Levítico 23:18–19 (1 nov., 2 carn.)</option>
                <option value="combined" ${state.calcPentecostMode === 'combined' ? 'selected' : ''}>Harmonização Rabínica (soma ambas)</option>
              </select>
            </div>
          ` : ''}
        </div>
        ${showTamidToggle ? `
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.2px;font-weight:700;cursor:pointer;">
            <input type="checkbox" id="sac-calc-tamid" ${state.calcIncludeTamid ? 'checked' : ''} />
            Incluir o Tamid diário obrigatório (2 cordeiros/dia)
          </label>
        ` : ''}
      ` : ''}

      <div class="sac-stat-grid">
        <div class="sac-stat-box" style="--sac-col:#b91c1c;"><span class="sac-stat-num">${formatNumPt(tot.totalAnimals)}</span><span class="sac-stat-lbl">Total Animais</span></div>
        <div class="sac-stat-box" style="--sac-col:#b45309;"><span class="sac-stat-num">${formatNumPt(tot.bulls)}</span><span class="sac-stat-lbl">Novilhos</span></div>
        <div class="sac-stat-box" style="--sac-col:#7c3aed;"><span class="sac-stat-num">${formatNumPt(tot.rams)}</span><span class="sac-stat-lbl">Carneiros</span></div>
        <div class="sac-stat-box" style="--sac-col:#059669;"><span class="sac-stat-num">${formatNumPt(tot.lambs)}</span><span class="sac-stat-lbl">Cordeiros</span></div>
        <div class="sac-stat-box" style="--sac-col:#0369a1;"><span class="sac-stat-num">${formatNumPt(tot.goats)}</span><span class="sac-stat-lbl">Bodes</span></div>
        <div class="sac-stat-box" style="--sac-col:#64748b;"><span class="sac-stat-num">${formatNumPt(tot.flourEphah, 1)}</span><span class="sac-stat-lbl">Efas Farinha</span></div>
        <div class="sac-stat-box" style="--sac-col:#ca8a04;"><span class="sac-stat-num">${formatNumPt(tot.oilHin, 1)}</span><span class="sac-stat-lbl">Hins Azeite</span></div>
        <div class="sac-stat-box" style="--sac-col:#9333ea;"><span class="sac-stat-num">${formatNumPt(tot.wineHin, 1)}</span><span class="sac-stat-lbl">Hins Vinho</span></div>
      </div>
      ${(() => {
        const pequenos = tot.rams + tot.lambs + tot.goats;
        if (!pequenos) return '';
        return `<p style="margin:4px 0 0;color:var(--text-muted);font-size:13.5px;line-height:1.6;">
          Custo dos pequenos animais (carneiros, cordeiros e bodes): cerca de
          <strong style="color:var(--text-main);">${formatNumPt(pequenos * 6)}–${formatNumPt(pequenos * 12)} diárias de diarista</strong>,
          pela premissa de Dinheiro e Poder de Compra (uma ovelha = 6–12 diárias).
          Novilhos, farinha, azeite e vinho ficam fora desta conta — sem preço
          documentado na base, nada é inventado.</p>`;
      })()}
    </section>

    <section class="sac-card">
      <div class="sac-title">Detalhamento por Ocasião</div>
      <div class="sac-table-wrap">
        <table class="sac-table">
          <thead>
            <tr>
              <th>Ocasião / Bloco</th>
              <th>Referência</th>
              <th class="num">Nov.</th>
              <th class="num">Carn.</th>
              <th class="num">Cord.</th>
              <th class="num">Bodes</th>
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            ${calc.lines.map((ln) => `
              <tr>
                <td>
                  <strong>${escapeHtml(ln.label)}</strong>
                  ${ln.note ? `<div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${escapeHtml(ln.note)}</div>` : ''}
                </td>
                <td style="white-space:nowrap;">${escapeHtml(ln.ref)}</td>
                <td class="num">${formatNumPt(ln.bulls)}</td>
                <td class="num">${formatNumPt(ln.rams)}</td>
                <td class="num">${formatNumPt(ln.lambs)}</td>
                <td class="num">${formatNumPt(ln.goats)}</td>
                <td class="num"><strong>${formatNumPt(ln.totalAnimals)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:var(--text-muted);display:flex;flex-direction:column;gap:3px;">
        ${calc.assumptions.map((a) => `<div>&bull; ${escapeHtml(a)}</div>`).join('')}
      </div>
    </section>
  `;
}

function renderHistoryTabHtml(atlas, state, { hideInlineControls = false } = {}) {
  const periodFilter = state.histPeriod || 'all';
  const kindFilter = state.histKind || 'all';

  const records = atlas.historicalRecords.filter((h) => {
    if (periodFilter !== 'all' && h.period_code !== periodFilter) return false;
    if (kindFilter !== 'all' && h.record_kind !== kindFilter) return false;
    return true;
  });

  return `
    <section class="sac-card">
      <div class="sac-title">Evolução Histórica em 5 Períodos</div>
      <div style="display:flex;flex-direction:column;gap:7px;">
        ${atlas.periods.map((p) => {
          const isSel = periodFilter === p.code;
          return `
            <div style="padding:9px 10px;border-radius:8px;border:1.5px solid ${isSel ? '#b91c1c' : 'var(--border)'};background:${isSel ? 'rgba(185,28,28,0.06)' : 'var(--bg-app)'};display:flex;flex-direction:column;gap:4px;">
              <div class="sac-head-row">
                <strong>${p.order_idx}. ${escapeHtml(p.name_pt)} <span style="font-weight:600;color:var(--text-muted);">(${escapeHtml(p.approx_span)})</span></strong>
                <button type="button" class="sac-btn${isSel ? ' sac-btn--primary' : ''}" data-sac-hist-period="${escapeHtml(isSel ? 'all' : p.code)}">
                  ${isSel ? 'Mostrando este período' : 'Filtrar relatos'}
                </button>
              </div>
              <div style="font-size:12px;"><strong>Centro cultual:</strong> ${escapeHtml(p.central_site)}</div>
              <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(p.key_changes_pt)}</div>
              <div style="font-size:12px;font-weight:700;color:var(--accent);">Textos-chave: ${escapeHtml(p.key_refs)}</div>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    ${!hideInlineControls ? `
      <section class="sac-card">
        <div class="sac-head-row">
          <span class="sac-title">Relatos Narrados, Profecia &amp; Cumprimento NT (${records.length})</span>
        </div>
        <div class="sac-btn-row">
          <button type="button" class="sac-btn${kindFilter === 'all' ? ' sac-btn--primary' : ''}" data-sac-hist-kind="all">Todas as categorias</button>
          ${Object.entries(RECORD_KIND_LABELS).map(([k, meta]) => `
            <button type="button" class="sac-btn${kindFilter === k ? ' sac-btn--primary' : ''}" data-sac-hist-kind="${k}">${escapeHtml(meta.label)}</button>
          `).join('')}
        </div>
      </section>
    ` : ''}

    ${records.map((h) => `
      <article class="sac-card sac-card--accent" style="--sac-col:${escapeHtml(h.recordKindColor)};">
        <div class="sac-head-row">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="sac-badge" style="--sac-col:${escapeHtml(h.recordKindColor)};">${escapeHtml(h.recordKindLabelPt)}</span>
            <span class="sac-badge sac-badge--soft">${escapeHtml(h.periodNamePt)}</span>
          </div>
          <button type="button" class="sac-btn" data-sac-jump="${h.book}:${h.chapter}:${h.verse_start}">${escapeHtml(h.refPt)}</button>
        </div>
        <div class="sac-title">${escapeHtml(h.title_pt)}</div>
        <div class="sac-kv-grid">
          <div class="sac-kv"><span class="sac-kv-k">Ofertante / Agente</span><span class="sac-kv-v">${escapeHtml(h.offerer_name)}</span></div>
          <div class="sac-kv"><span class="sac-kv-k">Local</span><span class="sac-kv-v">${escapeHtml(h.location_name)}</span></div>
          <div class="sac-kv"><span class="sac-kv-k">Elementos</span><span class="sac-kv-v">${escapeHtml(h.elements_summary_pt)}</span></div>
          <div class="sac-kv"><span class="sac-kv-k">Quantidades Relatadas</span><span class="sac-kv-v">${escapeHtml(h.stated_quantities_pt)}</span></div>
        </div>
        <div><strong>Finalidade / Significado:</strong> ${escapeHtml(h.purpose_pt)}</div>
        ${h.notes_pt ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(h.notes_pt)}</div>` : ''}
      </article>
    `).join('')}
  `;
}

function renderContextTabHtml(atlas, state, { hideInlineControls = false } = {}) {
  const sub = state.contextSub || 'mishnah';
  let innerHtml = '';

  if (sub === 'mishnah') {
    const items = Array.isArray(state.mishnahItems) ? state.mishnahItems : [];
    innerHtml = `
      ${!hideInlineControls ? `
        <section class="sac-card sac-card--sec">
          <div class="sac-title" style="color:var(--sac-violet);">Camada Secundária — Tradição Judaica Posterior (Mishná)</div>
          <div class="sac-filters-grid">
            <div class="sac-field">
              <label for="sac-mish-trac">Tratado da Mishná</label>
              <select id="sac-mish-trac" class="sac-select">
                <option value="all">Todos os tratados (${atlas.counts.mishnah})</option>
                ${atlas.tractates.map((tr) => `<option value="${escapeHtml(tr.name)}" ${state.mishnahTractate === tr.name ? 'selected' : ''}>${escapeHtml(tr.name)} (${tr.count})</option>`).join('')}
              </select>
            </div>
            <div class="sac-field">
              <label for="sac-mish-q">Pesquisar na Mishná</label>
              <div style="display:flex;gap:6px;">
                <input type="search" id="sac-mish-q" class="sac-input" value="${escapeHtml(state.mishnahQuery)}" placeholder="Ex.: Passover, blood, altar..." />
                <button type="button" class="sac-btn sac-btn--primary" id="sac-mish-go">Buscar</button>
              </div>
            </div>
          </div>
        </section>
      ` : ''}
      ${state.mishnahLoading
        ? '<div class="sac-card">Consultando Mishná off-line...</div>'
        : (items.length
            ? items.map((m) => `
                <article class="sac-card sac-card--sec">
                  <div class="sac-head-row">
                    <div>
                      <span class="sac-badge" style="--sac-col:#7c3aed;">${escapeHtml(m.ref_en)}</span>
                      <span style="font-size:12px;font-weight:700;margin-left:6px;">${escapeHtml(m.topic_pt)}</span>
                    </div>
                    <button type="button" class="sac-btn" data-sac-jump="${m.book}:${m.chapter}:${m.verse}">Torá: ${escapeHtml(m.refPt)}</button>
                  </div>
                  ${m.text_he ? `<div class="sac-mishnah-he">${escapeHtml(m.text_he)}</div>` : ''}
                  ${m.text_en ? `<div style="font-size:12.6px;user-select:text;">${escapeHtml(m.text_en)}</div>` : ''}
                  <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(m.version_title)} • Licença: ${escapeHtml(m.license)}</div>
                </article>
              `).join('')
            : '<div class="sac-card">Nenhum trecho da Mishná encontrado para este filtro.</div>')}
    `;
  } else if (sub === 'commandments') {
    const cmds = Array.isArray(state.cmdItems) ? state.cmdItems : [];
    const topics = Array.isArray(state.topicItems) ? state.topicItems : [];
    innerHtml = `
      ${!hideInlineControls ? `
        <section class="sac-card">
          <div class="sac-title">Mandamentos Sacrificiais (${atlas.counts.commandments}) &amp; Índice Temático Nave's (${atlas.counts.topics})</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <input type="search" id="sac-cmd-q" class="sac-input" style="flex:1 1 200px;" value="${escapeHtml(state.cmdQuery)}" placeholder="Buscar mandamento ou tópico..." />
            <button type="button" class="sac-btn sac-btn--primary" id="sac-cmd-go">Buscar</button>
          </div>
        </section>
      ` : ''}
      ${state.cmdLoading
        ? '<div class="sac-card">Consultando mandamentos e tópicos...</div>'
        : `
          <section class="sac-card">
            <div class="sac-title">Mandamentos da Torá — BibleData CC BY 4.0 (${cmds.length} ${cmds.length === 1 ? 'exibido' : 'exibidos'})</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${cmds.map((cm) => `
                <div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);display:flex;flex-direction:column;gap:4px;">
                  <div class="sac-head-row">
                    <div>
                      <span class="sac-badge" style="--sac-col:${cm.polarity === 'N' ? '#c2410c' : '#059669'};">#${cm.cmd_number} • ${cm.polarity === 'N' ? 'Negativo (Proibição)' : 'Positivo (Ordem)'}</span>
                      ${cm.mishneh_torah_cat ? `<span style="font-size:12px;color:var(--text-muted);margin-left:5px;">${escapeHtml(cm.mishneh_torah_cat)}</span>` : ''}
                    </div>
                    <button type="button" class="sac-btn" data-sac-jump="${cm.book}:${cm.chapter}:${cm.verse}">${escapeHtml(cm.refPt)}</button>
                  </div>
                  <div style="font-weight:700;font-size:12.6px;">${escapeHtml(cm.concept_en)}</div>
                  ${cm.hebrew_snippet ? `<div style="font-size:13.5px;direction:rtl;text-align:right;color:var(--text-muted);">${escapeHtml(cm.hebrew_snippet)}</div>` : ''}
                </div>
              `).join('')}
            </div>
          </section>
          <section class="sac-card">
            <div class="sac-title">Tópicos Temáticos — Nave's Topical Dictionary (${topics.length})</div>
            ${topics.map((tp) => `
              <details style="padding:7px 9px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
                <summary style="font-weight:800;font-size:12.8px;cursor:pointer;min-height:36px;display:flex;align-items:center;">${escapeHtml(tp.subject)} (${tp.refs.length} ${tp.refs.length === 1 ? 'referência' : 'referências'})</summary>
                <div style="margin-top:6px;font-size:12px;white-space:pre-wrap;color:var(--text-muted);">${escapeHtml(tp.entry_text)}</div>
                ${tp.refs.length ? `
                  <div class="sac-btn-row" style="margin-top:6px;">
                    ${tp.refs.slice(0, 14).map((rf) => `<button type="button" class="sac-btn" data-sac-jump="${rf.book}:${rf.chapter}:${rf.verse}">${escapeHtml(rf.label)}</button>`).join('')}
                  </div>
                  ${tp.refs.length > 14 ? `<div style="margin-top:6px;font-size:12px;color:var(--text-muted);">Mostrando as 14 primeiras de ${tp.refs.length} referências deste tópico.</div>` : ''}
                ` : ''}
              </details>
            `).join('')}
          </section>
        `}
    `;
  } else {
    innerHtml = `
      ${atlas.archaeology.map((ar) => `
        <article class="sac-card sac-card--accent" style="--sac-col:${ar.layer_type === 'zooarchaeology' ? '#0d9488' : '#b45309'};">
          <div class="sac-head-row">
            <span class="sac-badge" style="--sac-col:${ar.layer_type === 'zooarchaeology' ? '#0d9488' : '#b45309'};">
              ${ar.layer_type === 'zooarchaeology' ? 'Zooarqueologia' : 'Antigo Oriente Próximo'}
            </span>
            <span style="font-size:12px;font-weight:700;color:var(--text-muted);">${escapeHtml(ar.period_label)}</span>
          </div>
          <div class="sac-title">${escapeHtml(ar.site_or_corpus)}</div>
          <div style="font-size:12.4px;"><strong>Espécies / Motivo:</strong> ${escapeHtml(ar.species_or_motif)}</div>
          <div>${escapeHtml(ar.summary_pt)}</div>
          <div style="font-size:12px;color:var(--accent);font-weight:700;">Passagens relacionadas: ${escapeHtml(ar.related_refs)}</div>
          <div style="font-size:12px;color:var(--text-muted);">Fonte: ${escapeHtml(ar.citation_text)} • Licença: ${escapeHtml(ar.license)}</div>
        </article>
      `).join('')}
      <section class="sac-card">
        <div class="sac-title">Fontes &amp; Licenças Rastreadas neste Banco (${atlas.sources.length})</div>
        ${atlas.sources.map((s) => `
          <div style="padding:6px 8px;border-radius:7px;background:var(--bg-app);font-size:12px;">
            <strong>${escapeHtml(s.name)}</strong> — ${escapeHtml(s.author_org)} • <strong>${escapeHtml(s.license)}</strong>
            <div style="color:var(--text-muted);">${escapeHtml(s.notes_pt)}</div>
          </div>
        `).join('')}
      </section>
    `;
  }

  const subRow = hideInlineControls ? '' : `
    <div class="sac-btn-row">
      <button type="button" class="sac-btn${sub === 'mishnah' ? ' sac-btn--primary' : ''}" data-sac-ctx-sub="mishnah">Mishná — Sefaria (${atlas.counts.mishnah})</button>
      <button type="button" class="sac-btn${sub === 'commandments' ? ' sac-btn--primary' : ''}" data-sac-ctx-sub="commandments">Mandamentos &amp; Nave's (${atlas.counts.commandments})</button>
      <button type="button" class="sac-btn${sub === 'archaeology' ? ' sac-btn--primary' : ''}" data-sac-ctx-sub="archaeology">Zooarqueologia &amp; AOP (${atlas.counts.archaeology})</button>
    </div>
  `;

  return `${subRow}${innerHtml}`;
}

function renderVerseBundleHtml(bnd, { hasAi = false, hasDict = false, showOpenFullBtn = false, hideInlineControls = false } = {}) {
  if (!bnd || !bnd.available) {
    return '<div class="sac-card">A base do Sistema Sacrificial não está disponível no momento.</div>';
  }

  const headerCard = `
    <section class="sac-card sac-card--accent" style="--sac-col:#b91c1c;">
      <div class="sac-head-row">
        <div>
          <div class="sac-title">Análise Sacrificial — ${escapeHtml(bnd.refPt)}</div>
          <div style="font-size:12px;color:var(--text-muted);">
            ${bnd.rules.length} ${bnd.rules.length === 1 ? 'prescrição' : 'prescrições'} • ${bnd.historicalRecords.length} ${bnd.historicalRecords.length === 1 ? 'relato' : 'relatos'} • ${bnd.commandments.length} ${bnd.commandments.length === 1 ? 'mandamento' : 'mandamentos'} • ${bnd.mishnah.length} Mishná • ${bnd.crossrefs.length} ${bnd.crossrefs.length === 1 ? 'conexão' : 'conexões'} AT↔NT
          </div>
        </div>
        <div class="sac-btn-row">
          ${showOpenFullBtn ? '<button type="button" class="sac-btn sac-btn--primary" id="sac-open-full-ws">Abrir Atlas &amp; Calculadora</button>' : ''}
          ${hasAi && bnd.hasData ? '<button type="button" class="sac-btn sac-btn--ai" id="sac-verse-ai">Explicar na IA</button>' : ''}
        </div>
      </div>
    </section>
  `;

  if (!bnd.hasData) {
    return `
      ${headerCard}
      <div class="sac-card">
        <div class="sac-title">Sem registo sacrificial indexado diretamente em ${escapeHtml(bnd.refPt)}</div>
        <div style="color:var(--text-muted);">
          ${hideInlineControls
            ? 'Escolha qualquer passagem sacrificial disponível na <strong>2ª caixa da barra superior</strong>.'
            : 'Explore passagens centrais como Lv 1:3, Lv 16:14, Nm 28:3 ou Hb 9:12.'}
        </div>
      </div>
    `;
  }

  return `
    ${headerCard}
    ${bnd.rules.length ? `
      <section class="sac-card">
        <div class="sac-title">1. Prescrições Legais neste Versículo (${bnd.rules.length})</div>
        ${bnd.rules.map((r) => `
          <div style="padding:9px 10px;border-radius:8px;border:1px solid var(--border);border-left:4px solid #b91c1c;background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
            <div class="sac-head-row">
              <strong>${escapeHtml(r.sacrificeTypeNamePt)} (${escapeHtml(r.sacrificeHebrew)})</strong>
              <span class="sac-badge sac-badge--soft">${escapeHtml(r.occasionNamePt)}</span>
            </div>
            <div><strong>${escapeHtml(r.condition_pt)}</strong> — ${escapeHtml(formatQty(r.quantity_num, r.quantity_unit))} de <strong>${escapeHtml(r.elementNamePt)}</strong> (${escapeHtml(r.offererRoleLabelPt)})</div>
            <div style="font-size:12px;color:var(--text-muted);">Altar: ${escapeHtml(r.parts_altar)} • Sacerdote: ${escapeHtml(r.parts_priest)} • Ofertante: ${escapeHtml(r.parts_offerer)}</div>
            ${r.harmonic_note_pt ? `<div style="font-size:12px;color:var(--sac-brown);">${escapeHtml(r.harmonic_note_pt)}</div>` : ''}
            ${hasDict && (r.elementStrong || r.sacrificeStrong) ? `
              <div class="sac-btn-row">
                ${r.sacrificeStrong ? `<button type="button" class="sac-btn" data-sac-dict="${escapeHtml(r.sacrificeStrong)}">Strong ${escapeHtml(r.sacrificeStrong)}</button>` : ''}
                ${r.elementStrong ? `<button type="button" class="sac-btn" data-sac-dict="${escapeHtml(r.elementStrong)}">Strong ${escapeHtml(r.elementStrong)}</button>` : ''}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </section>
    ` : ''}
    ${bnd.historicalRecords.length ? `
      <section class="sac-card">
        <div class="sac-title">2. Relato Histórico / Profecia / Cumprimento (${bnd.historicalRecords.length})</div>
        ${bnd.historicalRecords.map((h) => `
          <div style="padding:9px 10px;border-radius:8px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(h.recordKindColor)};background:var(--bg-app);display:flex;flex-direction:column;gap:4px;">
            <div class="sac-head-row">
              <strong>${escapeHtml(h.title_pt)}</strong>
              <span class="sac-badge" style="--sac-col:${escapeHtml(h.recordKindColor)};">${escapeHtml(h.recordKindLabelPt)}</span>
            </div>
            <div style="font-size:12.2px;">${escapeHtml(h.elements_summary_pt)} — <strong>${escapeHtml(h.stated_quantities_pt)}</strong></div>
            <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(h.purpose_pt)}</div>
          </div>
        `).join('')}
      </section>
    ` : ''}
    ${bnd.commandments.length ? `
      <section class="sac-card">
        <div class="sac-title">3. Mandamentos da Torá (BibleData CC BY 4.0)</div>
        ${bnd.commandments.map((cm) => `<div style="padding:7px 9px;border-radius:7px;background:var(--bg-app);font-size:12.3px;"><strong>#${cm.cmd_number} (${cm.polarity === 'N' ? 'Proibição' : 'Ordem'}):</strong> ${escapeHtml(cm.concept_en)}</div>`).join('')}
      </section>
    ` : ''}
    ${bnd.mishnah.length ? `
      <section class="sac-card sac-card--sec">
        <div class="sac-title" style="color:var(--sac-violet);">4. Tradição Judaica Posterior — Mishná (${bnd.mishnah.length})</div>
        ${bnd.mishnah.slice(0, 6).map((ms) => `
          <div style="padding:8px 9px;border-radius:7px;background:var(--bg-surface);border:1px solid var(--border);display:flex;flex-direction:column;gap:4px;">
            <strong>${escapeHtml(ms.ref_en)} — ${escapeHtml(ms.topic_pt)}</strong>
            ${ms.text_en ? `<div style="font-size:12.2px;">${escapeHtml(ms.text_en)}</div>` : ''}
            ${ms.text_he ? `<div class="sac-mishnah-he">${escapeHtml(ms.text_he)}</div>` : ''}
            <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(ms.license)}</div>
          </div>
        `).join('')}
        ${bnd.mishnah.length > 6 ? `<div style="font-size:12px;color:var(--text-muted);">Mostrando os 6 primeiros de ${bnd.mishnah.length} trechos da Mishná ligados a este versículo.</div>` : ''}
      </section>
    ` : ''}
    ${bnd.crossrefs.length ? `
      <section class="sac-card">
        <div class="sac-title">5. Referências Cruzadas AT &harr; NT — OpenBible TSK (${bnd.crossrefs.length})</div>
        <div class="sac-btn-row">
          ${bnd.crossrefs.map((xr) => `<button type="button" class="sac-btn" data-sac-jump="${xr.book}:${xr.chapter}:${xr.verse}" title="${escapeHtml(xr.direction)} (${xr.votes} votos)">${escapeHtml(xr.refPt)} <span style="opacity:0.7;font-size:12px;">(${xr.votes})</span></button>`).join('')}
        </div>
      </section>
    ` : ''}
  `;
}

function createInitialSacrificesState(overrides = {}) {
  return {
    activeTab: 'types',
    typeCategory: 'all',
    filterElement: 'all',
    filterOfferer: 'all',
    filterType: 'all',
    filterOccasion: 'all',
    filterPovertyOnly: false,
    consultQuery: '',
    calcScope: 'lunar_year_common',
    calcPentecostMode: 'numbers28',
    calcIncludeTamid: true,
    histPeriod: 'all',
    histKind: 'all',
    contextSub: 'mishnah',
    mishnahTractate: 'all',
    mishnahQuery: '',
    mishnahItems: null,
    mishnahLoading: false,
    cmdQuery: '',
    cmdItems: null,
    topicItems: null,
    cmdLoading: false,
    ...overrides
  };
}

function buildSacrificesAiPrompt({ title = '', grounding = '' } = {}) {
  return [
    `Faça uma análise acadêmica clara e fiel em português sobre ${title || 'o Sistema Sacrificial Bíblico'} usando exclusivamente os dados verificados abaixo.`,
    'Mantenha separadas: (1) Prescrição Legal, (2) Relatos Históricos / Cumprimento NT, (3) Tradição Judaica (Mishná) e (4) Zooarqueologia / AOP.',
    '',
    grounding
  ].join('\n');
}

function triggerAiPromptDispatch(prompt, onAskAiWithGrounding) {
  if (!prompt) return;
  if (typeof onAskAiWithGrounding === 'function') onAskAiWithGrounding(prompt);
  else window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
}

function bindSharedTabEvents(rootEl, state, {
  onRender,
  onPersist = () => {},
  onLoadMishnah,
  onLoadCommandments,
  onJumpVerse,
  onLookupDictionary,
  onAskAiType,
  onAskAiCalculator,
  onAskAiVerse,
  onOpenFullWorkspace,
  onOpenDownloadInbox
} = {}) {
  if (!rootEl) return;

  rootEl.querySelector('#sac-open-inbox')?.addEventListener('click', () => { if (typeof onOpenDownloadInbox === 'function') onOpenDownloadInbox(); });
  rootEl.querySelector('#sac-open-full-ws')?.addEventListener('click', () => { if (typeof onOpenFullWorkspace === 'function') onOpenFullWorkspace(); });

  rootEl.querySelectorAll('[data-sac-type-cat]').forEach((btn) => {
    btn.addEventListener('click', () => { state.typeCategory = btn.getAttribute('data-sac-type-cat') || 'all'; onPersist(); onRender(); });
  });
  rootEl.querySelectorAll('[data-sac-filter-by-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterType = btn.getAttribute('data-sac-filter-by-type') || 'all';
      state.filterElement = 'all';
      state.filterOfferer = 'all';
      state.filterOccasion = 'all';
      state.filterPovertyOnly = false;
      state.consultQuery = '';
      state.activeTab = 'consult';
      onPersist();
      onRender({ resetScroll: true });
    });
  });
  rootEl.querySelectorAll('[data-sac-ai-type]').forEach((btn) => {
    btn.addEventListener('click', () => { const c = btn.getAttribute('data-sac-ai-type') || ''; if (c && typeof onAskAiType === 'function') onAskAiType(c); });
  });

  rootEl.querySelector('#sac-consult-reset')?.addEventListener('click', () => {
    state.filterElement = 'all'; state.filterOfferer = 'all'; state.filterType = 'all'; state.filterOccasion = 'all'; state.filterPovertyOnly = false; state.consultQuery = '';
    onPersist(); onRender();
  });
  rootEl.querySelector('#sac-f-elem')?.addEventListener('change', (ev) => { state.filterElement = ev.target.value || 'all'; onPersist(); onRender(); });
  rootEl.querySelector('#sac-f-role')?.addEventListener('change', (ev) => { state.filterOfferer = ev.target.value || 'all'; onPersist(); onRender(); });
  rootEl.querySelector('#sac-f-type')?.addEventListener('change', (ev) => { state.filterType = ev.target.value || 'all'; onPersist(); onRender(); });
  rootEl.querySelector('#sac-f-occ')?.addEventListener('change', (ev) => { state.filterOccasion = ev.target.value || 'all'; onPersist(); onRender(); });
  rootEl.querySelector('#sac-f-poverty')?.addEventListener('change', (ev) => { state.filterPovertyOnly = Boolean(ev.target.checked); onPersist(); onRender(); });
  const consultInput = rootEl.querySelector('#sac-f-query');
  if (consultInput) {
    consultInput.addEventListener('input', () => {
      const pos = consultInput.selectionStart;
      state.consultQuery = consultInput.value || '';
      onPersist();
      onRender({ preserveFocusId: 'sac-f-query', caretPos: pos });
    });
  }

  rootEl.querySelector('#sac-calc-scope')?.addEventListener('change', (ev) => { state.calcScope = ev.target.value || 'lunar_year_common'; onPersist(); onRender(); });
  rootEl.querySelector('#sac-calc-pent')?.addEventListener('change', (ev) => { state.calcPentecostMode = ev.target.value || 'numbers28'; onPersist(); onRender(); });
  rootEl.querySelector('#sac-calc-tamid')?.addEventListener('change', (ev) => { state.calcIncludeTamid = Boolean(ev.target.checked); onPersist(); onRender(); });
  rootEl.querySelector('#sac-calc-ai')?.addEventListener('click', () => { if (typeof onAskAiCalculator === 'function') onAskAiCalculator(); });

  rootEl.querySelectorAll('[data-sac-hist-period]').forEach((btn) => {
    btn.addEventListener('click', () => { state.histPeriod = btn.getAttribute('data-sac-hist-period') || 'all'; onPersist(); onRender(); });
  });
  rootEl.querySelectorAll('[data-sac-hist-kind]').forEach((btn) => {
    btn.addEventListener('click', () => { state.histKind = btn.getAttribute('data-sac-hist-kind') || 'all'; onPersist(); onRender(); });
  });

  rootEl.querySelectorAll('[data-sac-ctx-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSub = btn.getAttribute('data-sac-ctx-sub') || 'mishnah';
      if (nextSub === state.contextSub) return;
      state.contextSub = nextSub;
      onPersist();
      if (nextSub === 'mishnah' && !Array.isArray(state.mishnahItems) && typeof onLoadMishnah === 'function') { onLoadMishnah(); return; }
      if (nextSub === 'commandments' && !Array.isArray(state.cmdItems) && typeof onLoadCommandments === 'function') { onLoadCommandments(); return; }
      onRender();
    });
  });

  rootEl.querySelector('#sac-mish-trac')?.addEventListener('change', (ev) => { state.mishnahTractate = ev.target.value || 'all'; onPersist(); if (typeof onLoadMishnah === 'function') onLoadMishnah(); });
  const mishInput = rootEl.querySelector('#sac-mish-q');
  const submitMish = () => { if (mishInput) state.mishnahQuery = mishInput.value.trim(); onPersist(); if (typeof onLoadMishnah === 'function') onLoadMishnah(); };
  rootEl.querySelector('#sac-mish-go')?.addEventListener('click', submitMish);
  mishInput?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submitMish(); } });

  const cmdInput = rootEl.querySelector('#sac-cmd-q');
  const submitCmd = () => { if (cmdInput) state.cmdQuery = cmdInput.value.trim(); onPersist(); if (typeof onLoadCommandments === 'function') onLoadCommandments(); };
  rootEl.querySelector('#sac-cmd-go')?.addEventListener('click', submitCmd);
  cmdInput?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submitCmd(); } });

  rootEl.querySelector('#sac-verse-ai')?.addEventListener('click', () => { if (typeof onAskAiVerse === 'function') onAskAiVerse(); });
  rootEl.querySelectorAll('[data-sac-dict]').forEach((btn) => {
    btn.addEventListener('click', () => { const c = btn.getAttribute('data-sac-dict') || ''; if (c && typeof onLookupDictionary === 'function') onLookupDictionary(c, { moduleHint: 'strong' }); });
  });
  rootEl.querySelectorAll('[data-sac-open-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: { initialTab: btn.getAttribute('data-sac-open-tab') }
      }));
    });
  });
  rootEl.querySelectorAll('[data-sac-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [jb, jc, jv] = (btn.getAttribute('data-sac-jump') || '').split(':').map(Number);
      if (jb > 0 && jc > 0 && typeof onJumpVerse === 'function') onJumpVerse({ book: jb, chapter: jc, verse: jv || 1 });
    });
  });
}

export function closeSacrificesWorkspaceModal() {
  if (typeof activeWorkspaceCleanup === 'function') {
    try { activeWorkspaceCleanup(); } catch (err) { /* noop */ }
    activeWorkspaceCleanup = null;
  }
  if (activeWorkspaceOverlay) {
    activeWorkspaceOverlay.remove();
    activeWorkspaceOverlay = null;
  }
}

/**
 * Monta a visão completa de Sacrifícios (6 seções) num corpo já existente.
 * Usada pelo workspace avulso (`openSacrificesWorkspaceModal`, com overlay e
 * barra próprios) e pela aba do Estúdio Visual (`renderSacrificesTab`,
 * `embedded: true`, sem overlay/barra próprios — controles na 2ª caixa do
 * Estúdio via ponte de plugin quando acoplado, ou no topo do corpo quando não).
 */
function mountSacrificesView({
  bodyEl,
  scrollEl = null,
  menuHostEl = null,
  headerPriBtn = null,
  headerSecBtn = null,
  book = 1,
  chapter = 1,
  verse = 1,
  initialTab = '',
  docked = false,
  restoreMemory = false,
  embedded = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null,
  isHostActive = () => true,
  onNavigateBible = () => {},
  onLookupDictionary = null,
  onAskAiWithGrounding = null,
  onOpenDownloadInbox = null,
  onPassageChange = null
} = {}) {
  const validTabIds = new Set(SAC_TABS.map((t) => t.id));
  const savedMem = restoreMemory ? getWorkspaceState('sacrifices') : null;
  const resolvedTab = validTabIds.has(initialTab)
    ? initialTab
    : (savedMem && validTabIds.has(savedMem.tab) ? savedMem.tab : 'types');

  let curBook = Number(book) || 1;
  let curChapter = Number(chapter) || 1;
  let curVerse = Number(verse) || 1;

  const state = createInitialSacrificesState({
    activeTab: resolvedTab,
    calcScope: (savedMem && savedMem.calcScope) || 'lunar_year_common',
    calcPentecostMode: (savedMem && savedMem.calcPentecostMode) || 'numbers28',
    histPeriod: (savedMem && savedMem.histPeriod) || 'all',
    contextSub: (savedMem && savedMem.contextSub) || 'mishnah',
    activeTopMenu: '' // '' | 'primary' | 'secondary'
  });

  // Embutido no Estúdio Visual, a rolagem é do corpo dele (memória própria);
  // a memória de Sacrifícios continua valendo para seção/calculadora/período/camada.
  let pendingRestoreScroll = (!embedded && savedMem && !initialTab) ? (Number(savedMem.scrollTop) || 0) : 0;
  let atlas = null;
  let verseBundle = null;
  let loading = true;
  let errorMsg = '';
  let destroyed = false;

  function persistState(extra = {}) {
    patchWorkspaceState('sacrifices', {
      tab: state.activeTab,
      calcScope: state.calcScope,
      calcPentecostMode: state.calcPentecostMode,
      histPeriod: state.histPeriod,
      contextSub: state.contextSub,
      ...extra
    });
  }

  function closeTopMenus() {
    state.activeTopMenu = '';
    if (menuHostEl) menuHostEl.innerHTML = '';
    if (embedded) {
      if (typeof closeTopControls === 'function') closeTopControls();
      return;
    }
    syncUnifiedTopbar();
  }

  registerMenuCloser('sacrifices', closeTopMenus, () => menuHostEl, { pruneWhenDisconnected: true });

  async function ensureLazyContextLoaded() {
    if (!atlas || !atlas.available) return;
    if (state.activeTab === 'context') {
      if (state.contextSub === 'mishnah' && !Array.isArray(state.mishnahItems) && !state.mishnahLoading) {
        await loadMishnahList();
      } else if (state.contextSub === 'commandments' && !Array.isArray(state.cmdItems) && !state.cmdLoading) {
        await loadCommandmentsList();
      }
    }
  }

  async function loadMishnahList() {
    if (destroyed) return;
    state.mishnahLoading = true;
    render();
    try {
      const list = await querySacrificesMishnah({ tractate: state.mishnahTractate, query: state.mishnahQuery, limit: 80 });
      if (!destroyed) state.mishnahItems = list;
    } catch (err) {
      if (!destroyed) state.mishnahItems = [];
    } finally {
      if (!destroyed) { state.mishnahLoading = false; render(); }
    }
  }

  async function loadCommandmentsList() {
    if (destroyed) return;
    state.cmdLoading = true;
    render();
    try {
      const res = await searchSacrificesCommandmentsAndTopics({ query: state.cmdQuery, limit: 80 });
      if (!destroyed) { state.cmdItems = res.commandments || []; state.topicItems = res.topics || []; }
    } catch (err) {
      if (!destroyed) { state.cmdItems = []; state.topicItems = []; }
    } finally {
      if (!destroyed) { state.cmdLoading = false; render(); }
    }
  }

  async function switchTab(nextTab) {
    if (!validTabIds.has(nextTab)) return;
    closeTopMenus();
    state.activeTab = nextTab;
    persistState({ scrollTop: 0 });
    render({ resetScroll: true });
    await ensureLazyContextLoaded();
  }

  async function loadVersePassage(b, c, v) {
    curBook = Number(b) || curBook;
    curChapter = Number(c) || curChapter;
    curVerse = Number(v) || 1;
    if (typeof onPassageChange === 'function') {
      onPassageChange({ book: curBook, chapter: curChapter, verse: curVerse });
    }
    verseBundle = await getSacrificesVerseBundle(curBook, curChapter, curVerse).catch(() => null);
    if (!destroyed) render({ resetScroll: true });
  }

  function handleAskAiCalculator() {
    const calcRes = computeSacrificialCalendar({
      scope: state.calcScope,
      pentecostMode: state.calcPentecostMode,
      includeTamidInFeast: state.calcIncludeTamid
    });
    buildSacrificesAiGroundingText({ calculatorResult: calcRes }).then((grounding) => {
      triggerAiPromptDispatch(buildSacrificesAiPrompt({ title: calcRes.title, grounding }), onAskAiWithGrounding);
    });
  }

  function togglePrimaryMenu() {
    if (embedded || !menuHostEl) return;
    if (state.activeTopMenu === 'primary') { closeTopMenus(); return; }
    closeTopMenus();
    state.activeTopMenu = 'primary';
    syncUnifiedTopbar();
    openSacrificesPrimaryMenu({
      hostEl: menuHostEl,
      docked,
      activeTab: state.activeTab,
      onSelectTab: switchTab,
      onClose: () => { state.activeTopMenu = ''; syncUnifiedTopbar(); }
    });
  }

  function toggleSecondaryMenu() {
    if (embedded || !menuHostEl) return;
    if (state.activeTopMenu === 'secondary') { closeTopMenus(); return; }
    closeTopMenus();
    state.activeTopMenu = 'secondary';
    syncUnifiedTopbar();
    openSacrificesSecondaryMenu({
      hostEl: menuHostEl,
      docked,
      state,
      atlas,
      curPassage: { book: curBook, chapter: curChapter, verse: curVerse },
      onUpdateState: (opts = {}) => { persistState(); render(opts); },
      onRunMishnah: () => { persistState(); loadMishnahList(); },
      onRunCmds: () => { persistState(); loadCommandmentsList(); },
      onSelectPassage: ({ book: pb, chapter: pc, verse: pv }) => loadVersePassage(pb, pc, pv),
      onAskAiCalculator: handleAskAiCalculator,
      onClose: () => { state.activeTopMenu = ''; syncUnifiedTopbar(); }
    });
  }

  const sacrificesOverflowProvider = (hostEl, { close }) => {
    hostEl.innerHTML = `
      <section class="ms-ov-group">
        <div class="ms-ov-group-head" style="cursor:default;"><span>Sistema Sacrificial</span></div>
        <div class="ms-ov-group-body">
          <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="sac-ov-reload">
            <span class="ms-ov-label">Recarregar a base</span>
          </button>
          ${typeof onOpenDownloadInbox === 'function' ? `
            <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="sac-ov-inbox">
              <span class="ms-ov-label">Verificar pasta de download</span>
            </button>
          ` : ''}
        </div>
      </section>
    `;
    hostEl.querySelector('#sac-ov-reload')?.addEventListener('click', () => {
      if (typeof close === 'function') close();
      clearSacrificesCache();
      loadAll(true);
    });
    hostEl.querySelector('#sac-ov-inbox')?.addEventListener('click', () => {
      if (typeof close === 'function') close();
      if (typeof onOpenDownloadInbox === 'function') onOpenDownloadInbox();
    });
  };

  if (!embedded) registerOverflowAreaProvider('sacrifices', sacrificesOverflowProvider);

  // Controles da aba no Estúdio Visual: seletor das 6 seções + filtros da
  // seção ativa (mesmo HTML/eventos da 2ª caixa do workspace avulso).
  function buildEmbeddedControlsHtml({ includeMissingNote = true } = {}) {
    const showSecondary = includeMissingNote || Boolean(atlas && atlas.available);
    return `
      <div style="padding:8px 12px 4px;font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
        Seções do Sistema Sacrificial
      </div>
      ${SAC_TABS.map((t) => `
        <button type="button" class="sac-menu-item${state.activeTab === t.id ? ' is-active' : ''}" data-sac-vs-section="${t.id}">
          <span>${escapeHtml(t.label)}</span>
          ${state.activeTab === t.id ? '<span>&#10003;</span>' : ''}
        </button>
      `).join('')}
      ${showSecondary ? `
        <div style="height:1px;background:var(--border);margin:6px 0;"></div>
        ${buildSacrificesSecondaryControlsHtml({
          state,
          atlas,
          curPassage: { book: curBook, chapter: curChapter, verse: curVerse }
        })}
      ` : ''}
    `;
  }

  function bindEmbeddedControls(rootEl, { inline = false } = {}) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-sac-vs-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-sac-vs-section') || 'types';
        if (!inline && typeof closeTopControls === 'function') closeTopControls();
        switchTab(next);
      });
    });
    bindSacrificesSecondaryControls(rootEl, {
      state,
      onUpdateState: (opts = {}) => { persistState(); render(opts); },
      onRunMishnah: () => { persistState(); loadMishnahList(); },
      onRunCmds: () => { persistState(); loadCommandmentsList(); },
      onSelectPassage: ({ book: pb, chapter: pc, verse: pv }) => loadVersePassage(pb, pc, pv),
      onAskAiCalculator: handleAskAiCalculator,
      // No corpo (não acoplado), "Aplicar/Concluir" volta ao topo mostrando o resultado.
      onDismiss: inline
        ? () => render({ resetScroll: true })
        : () => { if (typeof closeTopControls === 'function') closeTopControls(); },
      onRefreshControls: inline
        ? null
        : () => { if (typeof syncTopControls === 'function') syncTopControls({ rebuildDropdown: true }); }
    });
  }

  function hasEmbeddedActiveFilters() {
    if (state.activeTab === 'types') return state.typeCategory !== 'all';
    if (state.activeTab === 'consult') {
      return Boolean(
        state.filterElement !== 'all' || state.filterOfferer !== 'all' ||
        state.filterType !== 'all' || state.filterOccasion !== 'all' ||
        state.filterPovertyOnly || state.consultQuery
      );
    }
    if (state.activeTab === 'history') return state.histPeriod !== 'all' || state.histKind !== 'all';
    if (state.activeTab === 'context') return state.contextSub !== 'mishnah';
    return false;
  }

  // Acoplado no Estúdio Visual: nada de barra própria — os controles vivem na
  // 2ª caixa dele, pela ponte de plugin (padrão de Tópicos de Nave).
  if (embedded && docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const activeMeta = SAC_TABS.find((t) => t.id === state.activeTab) || SAC_TABS[0];
        const secLabel = getSacrificesSecondaryBoxLabel(state, atlas, formatReference(curBook, curChapter, curVerse));
        return `${activeMeta.short} • ${secLabel}`;
      },
      hasDot: hasEmbeddedActiveFilters,
      buildHtml: () => buildEmbeddedControlsHtml(),
      bind: (slotEl) => bindEmbeddedControls(slotEl),
      onRefresh: () => { clearSacrificesCache(); loadAll(true); }
    });
  }

  function syncUnifiedTopbar() {
    const activeMeta = SAC_TABS.find((t) => t.id === state.activeTab) || SAC_TABS[0];
    const secLabel = getSacrificesSecondaryBoxLabel(state, atlas, formatReference(curBook, curChapter, curVerse));

    if (headerPriBtn) headerPriBtn.textContent = `${activeMeta.label} ▾`;
    if (headerSecBtn) headerSecBtn.textContent = `${secLabel} ▾`;
    if (embedded) {
      // A caixa acompanha o clique na hora (20/12/2026); o mecanismo
      // compartilhado preserva foco/seleção de quem digita nos filtros.
      if (docked && typeof syncTopControls === 'function') {
        syncTopControls();
      }
      return;
    }
    if (!docked || !isHostActive()) return;

    setWorkspaceTopbarConfig('sacrifices', {
      primaryLabel: activeMeta.label,
      primaryTitle: 'Escolher seção do Sistema Sacrificial Bíblico',
      primaryHasCaret: true,
      primaryActive: state.activeTopMenu === 'primary',
      onPrimaryClick: togglePrimaryMenu,
      showPrevNext: false,
      secondaryLabel: secLabel,
      secondaryTitle: `Filtros e opções de ${activeMeta.label}`,
      secondaryActive: state.activeTopMenu === 'secondary',
      secondaryHasDot: false,
      onSecondaryClick: toggleSecondaryMenu,
      extraButtons: []
    });
  }

  function render({ resetScroll = false } = {}) {
    if (destroyed) return;
    syncUnifiedTopbar();
    if (!bodyEl) return;

    // Embutido e não acoplado não há 2ª caixa: seções e filtros vão no topo
    // do corpo (padrão de Tópicos de Nave). Acoplado, ficam só na 2ª caixa.
    const inlineControlsHtml = (embedded && !docked)
      ? `<section class="sac-card" style="padding:6px 0;">${buildEmbeddedControlsHtml({ includeMissingNote: false })}</section>`
      : '';
    const bindInlineControls = () => {
      if (inlineControlsHtml) bindEmbeddedControls(bodyEl, { inline: true });
    };
    // Digitar num filtro do corpo não pode perder o foco a cada render.
    const activeEl = (embedded && !docked && typeof document !== 'undefined')
      ? document.activeElement
      : null;
    const focusId = (activeEl && activeEl.id && bodyEl.contains(activeEl)) ? activeEl.id : '';
    const caretPos = (focusId && typeof activeEl.selectionStart === 'number')
      ? activeEl.selectionStart
      : null;
    const restoreInlineFocus = () => {
      if (!focusId) return;
      const el = bodyEl.querySelector(`#${focusId}`);
      if (!el) return;
      el.focus();
      if (caretPos !== null) {
        try { el.setSelectionRange(caretPos, caretPos); } catch (err) { /* ignora */ }
      }
    };

    if (loading) {
      bodyEl.innerHTML = `${inlineControlsHtml}<div class="sac-card" style="text-align:center;padding:24px;">Consultando a base off-line...</div>`;
      bindInlineControls();
      restoreInlineFocus();
      return;
    }
    if (errorMsg) {
      bodyEl.innerHTML = `${inlineControlsHtml}<div class="sac-card"><div class="sac-title" style="color:var(--sac-red);">Erro ao abrir Sistema Sacrificial</div><div>${escapeHtml(errorMsg)}</div></div>`;
      bindInlineControls();
      restoreInlineFocus();
      return;
    }
    if (!atlas || !atlas.available) {
      bodyEl.innerHTML = `${inlineControlsHtml}${renderMissingDbHtml({ onOpenDownloadInbox })}`;
      bindSharedTabEvents(bodyEl, state, { onRender: render, onOpenDownloadInbox });
      bindInlineControls();
      restoreInlineFocus();
      return;
    }

    const hasDict = typeof onLookupDictionary === 'function';
    const hideInlineControls = true;

    let contentHtml = '';
    if (state.activeTab === 'types') {
      contentHtml = renderTypesTabHtml(atlas, state, { hasDict, hasAi: true, hideInlineControls });
    } else if (state.activeTab === 'consult') {
      contentHtml = renderConsultTabHtml(atlas, state, { hasDict, hideInlineControls });
    } else if (state.activeTab === 'calculator') {
      contentHtml = renderCalculatorTabHtml(state, { hasAi: true, hideInlineControls });
    } else if (state.activeTab === 'history') {
      contentHtml = renderHistoryTabHtml(atlas, state, { hideInlineControls });
    } else if (state.activeTab === 'context') {
      contentHtml = renderContextTabHtml(atlas, state, { hideInlineControls });
    } else {
      contentHtml = renderVerseBundleHtml(verseBundle, { hasAi: true, hasDict, showOpenFullBtn: false, hideInlineControls });
    }

    const overviewHtml = `<section class="sac-card">
        <div class="sac-head-row">
          <span class="sac-title">Sistema Sacrificial</span>
          <span style="color:var(--text-muted);font-size:13px;">${formatNumPt(atlas.counts.types)} tipos · ${formatNumPt(atlas.counts.rules)} prescrições · ${formatNumPt(atlas.counts.historical)} registros históricos</span>
        </div>
        <div class="sac-btn-row">
          <button type="button" class="sac-btn" data-sac-open-tab="templo-camadas">Templo em Camadas (altar e pátios)</button>
          <button type="button" class="sac-btn" data-sac-open-tab="realia-capitulo">Animais do capítulo e verbetes</button>
          <button type="button" class="sac-btn" data-sac-open-tab="dinheiro-poder-compra">Quanto custava (poder de compra)</button>
          <button type="button" class="sac-btn" data-sac-open-tab="agricultura-calendario">Calendário das festas e colheitas</button>
        </div>
      </section>`;
    bodyEl.innerHTML = `${inlineControlsHtml}${overviewHtml}${contentHtml}`;

    bindSharedTabEvents(bodyEl, state, {
      onRender: render,
      onPersist: () => persistState(),
      onLoadMishnah: loadMishnahList,
      onLoadCommandments: loadCommandmentsList,
      onJumpVerse: (coords) => {
        onNavigateBible(coords);
      },
      onLookupDictionary: (code, opts) => {
        if (typeof onLookupDictionary === 'function') {
          // Embutido, quem fecha (se for o caso) é o Estúdio Visual.
          if (!docked && !embedded) closeSacrificesWorkspaceModal();
          onLookupDictionary(code, opts);
        }
      },
      onAskAiType: async (typeCode) => {
        const grounding = await buildSacrificesAiGroundingText({ focusTypeCode: typeCode });
        const t = atlas.types.find((x) => x.code === typeCode);
        triggerAiPromptDispatch(buildSacrificesAiPrompt({ title: t ? t.name_pt : typeCode, grounding }), onAskAiWithGrounding);
      },
      onAskAiCalculator: handleAskAiCalculator,
      onAskAiVerse: async () => {
        const grounding = await buildSacrificesAiGroundingText({ book: curBook, chapter: curChapter, verse: curVerse });
        triggerAiPromptDispatch(buildSacrificesAiPrompt({ title: formatReference(curBook, curChapter, curVerse), grounding }), onAskAiWithGrounding);
      },
      onOpenDownloadInbox
    });
    bindInlineControls();
    restoreInlineFocus();

    if (scrollEl) {
      if (resetScroll) {
        scrollEl.scrollTop = 0;
      } else if (pendingRestoreScroll > 0) {
        const y = pendingRestoreScroll;
        pendingRestoreScroll = 0;
        window.requestAnimationFrame(() => { if (!destroyed) scrollEl.scrollTop = y; });
      }
    }
  }

  async function loadAll(forceRefresh = false) {
    loading = true;
    errorMsg = '';
    render();
    try {
      const [aData, vData] = await Promise.all([
        loadSacrificesAtlasData({ forceRefresh }),
        getSacrificesVerseBundle(curBook, curChapter, curVerse)
      ]);
      if (destroyed) return;
      atlas = aData;
      verseBundle = vData;
      loading = false;
      render();
      await ensureLazyContextLoaded();
      if (embedded && docked && typeof syncTopControls === 'function') {
        syncTopControls({ rebuildDropdown: true });
      }
    } catch (err) {
      if (destroyed) return;
      loading = false;
      errorMsg = sanitizeUserMessage(err, { fallback: 'Falha ao consultar o Sistema Sacrificial. Tente de novo; se continuar, feche e reabra o aplicativo.' });
      render();
    }
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      if (state.activeTopMenu) { closeTopMenus(); return; }
      if (!docked) closeSacrificesWorkspaceModal();
    }
  };
  if (!embedded) {
    window.addEventListener('keydown', onKeyDown);
    headerPriBtn?.addEventListener('click', togglePrimaryMenu);
    headerSecBtn?.addEventListener('click', toggleSecondaryMenu);
    scrollEl?.addEventListener('scroll', () => {
      persistState({ scrollTop: Math.round(scrollEl.scrollTop) });
    }, { passive: true });
  }

  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    if (embedded) return;
    closeTopMenus();
    unregisterOverflowAreaProvider('sacrifices', sacrificesOverflowProvider);
    if (scrollEl) persistState({ scrollTop: Math.round(scrollEl.scrollTop) });
    if (docked) clearWorkspaceTopbarOwner('sacrifices');
    window.removeEventListener('keydown', onKeyDown);
  }

  const ready = loadAll(false);
  return { cleanup, ready };
}

export async function openSacrificesWorkspaceModal({
  book = 1,
  chapter = 1,
  verse = 1,
  initialTab = '',
  docked = false,
  restoreMemory = false,
  onNavigateBible = () => {},
  onLookupDictionary = null,
  onAskAiWithGrounding = null,
  onOpenDownloadInbox = null
} = {}) {
  ensureSacrificesPanelStyles();
  closeSacrificesWorkspaceModal();

  const overlay = document.createElement('div');
  overlay.className = docked ? 'sac-overlay ws-docked-overlay' : 'sac-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Sistema Sacrificial Bíblico');
  overlay.setAttribute('data-bref-skip', '1');
  overlay.setAttribute('data-ai-no-translate', '1');

  overlay.innerHTML = `
    <div class="sac-shell">
      <header class="sac-header${docked ? ' hidden' : ''}">
        <button type="button" class="sac-btn sac-btn--primary" id="sac-ws-pri-btn">Tipos &amp; Ritos &#9662;</button>
        <div class="sac-btn-row">
          <button type="button" class="sac-btn" id="sac-ws-sec-btn">Filtros &#9662;</button>
          <button type="button" class="sac-btn" id="sac-ws-close">&times; Fechar</button>
        </div>
      </header>
      <div class="sac-scroll" id="sac-ws-scroll">
        <div class="sac-inner" id="sac-ws-body">
          <div class="sac-card" style="text-align:center;padding:24px;">Carregando Sistema Sacrificial Bíblico...</div>
        </div>
      </div>
    </div>
    <div id="sac-ws-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  activeWorkspaceOverlay = overlay;

  const view = mountSacrificesView({
    bodyEl: overlay.querySelector('#sac-ws-body'),
    scrollEl: overlay.querySelector('#sac-ws-scroll'),
    menuHostEl: overlay.querySelector('#sac-ws-menu-host'),
    headerPriBtn: overlay.querySelector('#sac-ws-pri-btn'),
    headerSecBtn: overlay.querySelector('#sac-ws-sec-btn'),
    book,
    chapter,
    verse,
    initialTab,
    docked,
    restoreMemory,
    isHostActive: () => activeWorkspaceOverlay === overlay,
    onNavigateBible,
    onLookupDictionary,
    onAskAiWithGrounding,
    onOpenDownloadInbox
  });

  overlay.querySelector('#sac-ws-close')?.addEventListener('click', closeSacrificesWorkspaceModal);
  activeWorkspaceCleanup = view.cleanup;

  await view.ready;
}

/**
 * Aba Sacrifícios do Estúdio Visual: monta o mesmo conteúdo do workspace
 * (6 seções) dentro de `containerEl` e devolve o cleanup (contrato de plugin
 * do Estúdio). Acoplado (`docked`), recebe a ponte da 2ª caixa
 * (`registerTopControls`/`syncTopControls`/`closeTopControls` de
 * `createPluginTopControlsBridge('sacrifices')`) e não registra barra própria.
 * `initialSection`: 'types' | 'consult' | 'calculator' | 'history' | 'context' | 'verse'.
 */
export function renderSacrificesTab(containerEl, {
  book = 1,
  chapter = 1,
  verse = 1,
  initialSection = '',
  restoreMemory = true,
  docked = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null,
  onNavigateVerse = null,
  onLookupDictionary = null,
  onAskAiWithGrounding = null,
  onOpenDownloadInbox = null,
  onPassageChange = null
} = {}) {
  if (!containerEl) return () => {};
  ensureSacrificesPanelStyles();

  containerEl.innerHTML = `
    <div class="sac-inner" id="sac-vs-body" style="width:100%;">
      <div class="sac-card" style="text-align:center;padding:24px;">Carregando Sistema Sacrificial Bíblico...</div>
    </div>
  `;

  const view = mountSacrificesView({
    bodyEl: containerEl.querySelector('#sac-vs-body'),
    scrollEl: containerEl,
    book,
    chapter,
    verse,
    initialTab: initialSection,
    docked,
    restoreMemory,
    embedded: true,
    registerTopControls,
    syncTopControls,
    closeTopControls,
    onNavigateBible: (coords) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(coords);
    },
    onLookupDictionary,
    onAskAiWithGrounding,
    onOpenDownloadInbox: typeof onOpenDownloadInbox === 'function'
      ? onOpenDownloadInbox
      : () => {
        window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
      },
    onPassageChange
  });

  return view.cleanup;
}

export function createSacrificesPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureSacrificesPanelStyles();

  const state = createInitialSacrificesState({
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    activeTab: 'verse',
    loading: false,
    error: '',
    atlas: null,
    bundle: null
  });

  let loadSeq = 0;

  async function loadMishnahList() {
    state.mishnahLoading = true; onRender();
    try { state.mishnahItems = await querySacrificesMishnah({ tractate: state.mishnahTractate, query: state.mishnahQuery, limit: 50 }); }
    catch (err) { state.mishnahItems = []; }
    finally { state.mishnahLoading = false; onRender(); }
  }

  async function loadCommandmentsList() {
    state.cmdLoading = true; onRender();
    try {
      const res = await searchSacrificesCommandmentsAndTopics({ query: state.cmdQuery, limit: 50 });
      state.cmdItems = res.commandments || []; state.topicItems = res.topics || [];
    } catch (err) { state.cmdItems = []; state.topicItems = []; }
    finally { state.cmdLoading = false; onRender(); }
  }

  async function load({ dbInfo = null, targetBook = null, targetChapter = null, targetVerse = null, initialSubTab = '', preserveSelection = false } = {}) {
    const seq = ++loadSeq;
    if (dbInfo) state.dbInfo = dbInfo;
    if (targetBook !== null) state.viewBook = Number(targetBook) || state.viewBook;
    if (targetChapter !== null) state.viewChapter = Number(targetChapter) || state.viewChapter;
    if (targetVerse !== null) state.viewVerse = Number(targetVerse) || state.viewVerse;

    const validSub = new Set(['verse', 'types', 'consult', 'calculator', 'history', 'context']);
    if (validSub.has(initialSubTab)) state.activeTab = initialSubTab;
    else if (!preserveSelection) state.activeTab = 'verse';

    onScopeChange({ viewBook: state.viewBook, viewChapter: state.viewChapter, viewVerse: state.viewVerse });
    state.loading = true; state.error = ''; onRender();

    try {
      const [atlas, bundle] = await Promise.all([
        loadSacrificesAtlasData(),
        getSacrificesVerseBundle(state.viewBook, state.viewChapter, state.viewVerse)
      ]);
      if (seq !== loadSeq) return;
      state.atlas = atlas; state.bundle = bundle; state.loading = false;
      if (state.activeTab === 'context' && state.contextSub === 'mishnah' && !Array.isArray(state.mishnahItems)) {
        await loadMishnahList(); return;
      }
      onRender();
    } catch (err) {
      if (seq !== loadSeq) return;
      state.loading = false; state.error = sanitizeUserMessage(err, { fallback: 'Falha ao consultar o Sistema Sacrificial. Tente de novo; se continuar, feche e reabra o aplicativo.' });
      onRender();
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearSacrificesCache();
    await load({ dbInfo: state.dbInfo, targetBook: state.viewBook, targetChapter: state.viewChapter, targetVerse: state.viewVerse, preserveSelection });
  }

  async function buildAiGrounding() {
    if (state.activeTab === 'calculator') {
      const calcRes = computeSacrificialCalendar({ scope: state.calcScope, pentecostMode: state.calcPentecostMode, includeTamidInFeast: state.calcIncludeTamid });
      return buildSacrificesAiGroundingText({ calculatorResult: calcRes });
    }
    return buildSacrificesAiGroundingText({ book: state.viewBook, chapter: state.viewChapter, verse: state.viewVerse });
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    if (!bnd || !bnd.available) return 'Sistema Sacrificial Bíblico';
    const parts = [];
    if (bnd.rules.length) parts.push(`${bnd.rules.length} ${bnd.rules.length === 1 ? 'prescrição' : 'prescrições'}`);
    if (bnd.historicalRecords.length) parts.push(`${bnd.historicalRecords.length} ${bnd.historicalRecords.length === 1 ? 'relato' : 'relatos'}`);
    if (bnd.mishnah.length) parts.push(`${bnd.mishnah.length} Mishná`);
    if (bnd.crossrefs.length) parts.push(`${bnd.crossrefs.length} AT↔NT`);
    return `Sistema Sacrificial${parts.length ? ` • ${parts.join(' • ')}` : ''}`;
  }

  function getActiveRefLabel() { return formatReference(state.viewBook, state.viewChapter, state.viewVerse); }
  function hasDataForAi() { return Boolean(state.atlas && state.atlas.available); }

  function renderBodyHtml() {
    if (state.loading) return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando Sistema Sacrificial Bíblico off-line...</div>';
    if (state.error) return `<div class="mac-card"><div class="mac-card-title" style="color:var(--sac-red);">Erro ao consultar Sistema Sacrificial</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    if (!state.atlas || !state.atlas.available) return renderMissingDbHtml();

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#b91c1c';
    const hasDict = typeof onLookupDictionary === 'function';

    const bannerHtml = `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head"><span class="mac-ext-banner-title">Sistema Sacrificial Bíblico • ${escapeHtml(getActiveRefLabel())}</span></div>
        <div class="mac-ext-banner-meta"><strong>Fontes abertas:</strong> Curadoria Bíblica + BibleData (CC BY) + OpenBible + Sefaria (CC0/DP) + Zooarqueologia</div>
      </div>
    `;
    const subTabsHtml = `
      <div class="mac-btn-row">
        ${[
          { id: 'verse', label: 'Versículo' },
          { id: 'types', label: 'Tipos' },
          { id: 'consult', label: 'Consultor' },
          { id: 'calculator', label: 'Calculadora' },
          { id: 'history', label: 'História' },
          { id: 'context', label: 'Mishná & Arq.' }
        ].map((tb) => `<button type="button" class="mac-btn mac-btn--sm${state.activeTab === tb.id ? ' mac-btn--primary' : ''}" data-sac-panel-sub="${tb.id}">${escapeHtml(tb.label)}</button>`).join('')}
      </div>
    `;

    let innerHtml = '';
    if (state.activeTab === 'types') innerHtml = renderTypesTabHtml(state.atlas, state, { hasDict, hasAi: false, hideInlineControls: false });
    else if (state.activeTab === 'consult') innerHtml = renderConsultTabHtml(state.atlas, state, { hasDict, hideInlineControls: false });
    else if (state.activeTab === 'calculator') innerHtml = renderCalculatorTabHtml(state, { hasAi: false, hideInlineControls: false });
    else if (state.activeTab === 'history') innerHtml = renderHistoryTabHtml(state.atlas, state, { hideInlineControls: false });
    else if (state.activeTab === 'context') innerHtml = renderContextTabHtml(state.atlas, state, { hideInlineControls: false });
    else innerHtml = renderVerseBundleHtml(state.bundle, { hasAi: false, hasDict, showOpenFullBtn: true, hideInlineControls: false });

    return `${bannerHtml}${subTabsHtml}${innerHtml}`;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-sac-panel-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-sac-panel-sub') || 'verse';
        if (next === state.activeTab) return;
        state.activeTab = next;
        if (next === 'context' && state.contextSub === 'mishnah' && !Array.isArray(state.mishnahItems)) { loadMishnahList(); return; }
        if (next === 'context' && state.contextSub === 'commandments' && !Array.isArray(state.cmdItems)) { loadCommandmentsList(); return; }
        onRender();
      });
    });

    bindSharedTabEvents(rootEl, state, {
      onRender: () => onRender(),
      onLoadMishnah: loadMishnahList,
      onLoadCommandments: loadCommandmentsList,
      onJumpVerse: (coords) => { if (coords && coords.book && typeof onNavigateVerse === 'function') { onNavigateVerse(coords); } },
      onLookupDictionary: (code, opts) => { if (code && typeof onLookupDictionary === 'function') { onClosePanel(); onLookupDictionary(code, { ...(opts || {}), originVerse: Number(verse) || 1 }); } },
      onOpenFullWorkspace: () => {
        onClosePanel();
        window.dispatchEvent(new CustomEvent('app:open-sacrifices-workspace', {
          detail: { book: state.viewBook, chapter: state.viewChapter, verse: state.viewVerse, initialTab: 'verse' }
        }));
      }
    });
  }

  return { state, load, reload, renderBodyHtml, bindEvents, buildAiGrounding, getHeaderSubtitle, getActiveRefLabel, hasDataForAi };
}

// FIM sacrifices-panel-view.js
