/**
 * Menus da 1ª e 2ª Caixa da Barra Superior do Sistema Sacrificial Bíblico (v1.0).
 * - 1ª caixa: seleciona entre as 6 seções principais.
 * - 2ª caixa: hospeda exclusivamente os filtros e controles da seção ativa (removidos da página).
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import {
  OFFERER_ROLE_LABELS,
  RECORD_KIND_LABELS,
  SACRIFICE_CATEGORY_LABELS,
  ELEMENT_KIND_LABELS
} from '../formats/sacrifices-service.js';

export const SAC_TABS = Object.freeze([
  { id: 'types', label: 'Tipos & Ritos', short: 'Tipos' },
  { id: 'consult', label: 'Consultor & Filtros', short: 'Consultor' },
  { id: 'calculator', label: 'Calculadora', short: 'Calculadora' },
  { id: 'history', label: 'Relatos & 5 Períodos', short: 'História' },
  { id: 'context', label: 'Mishná, Leis & Arq.', short: 'Contexto' },
  { id: 'verse', label: 'Versículo Atual', short: 'Versículo' }
]);

export const CALC_SCOPES = Object.freeze([
  { id: 'lunar_year_common', label: 'Ano Lunar Comum (12 meses • 354 dias)' },
  { id: 'lunar_year_leap', label: 'Ano Lunar Embolísmico (13 meses • 384 dias)' },
  { id: 'daily', label: 'Diário — Holocausto Contínuo (Tamid)' },
  { id: 'sabbath', label: 'Sábado (Tamid + Musaf)' },
  { id: 'new_moon', label: 'Lua Nova (Rosh Chodesh)' },
  { id: 'unleavened_bread', label: 'Pães Asmos (7 dias) + Primícias' },
  { id: 'pentecost', label: 'Pentecostes / Semanas (Shavuot)' },
  { id: 'trumpets', label: 'Festa das Trombetas (1º Tishri)' },
  { id: 'day_of_atonement', label: 'Dia da Expiação (Yom Kippur)' },
  { id: 'tabernacles', label: 'Tabernáculos (Sukkot 7 dias + 8º Dia)' }
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBoxPositionStyle(docked, boxId, minW = 240, maxW = 340) {
  const topPx = docked ? getWorkspaceTopbarAnchorTop() : 58;
  const rect = document.getElementById(boxId)?.getBoundingClientRect();
  const vw = window.innerWidth || 360;

  if (rect && rect.width > 40) {
    const width = Math.min(vw - 16, Math.max(minW, Math.min(maxW, Math.round(rect.width))));
    const leftPx = Math.max(8, Math.min(vw - width - 8, Math.round(rect.left)));
    return `top:${topPx}px;left:${leftPx}px;width:${width}px;`;
  }
  const width = Math.min(vw - 16, Math.max(minW, 300));
  const leftPx = boxId === 'btn-ws-top-primary' ? 10 : Math.max(8, vw - width - 10);
  return `top:${topPx}px;left:${leftPx}px;width:${width}px;`;
}

/**
 * Extrai e ordena canonicamente todas as passagens disponíveis na base sacrificial.
 */
export function buildAvailableSacrificePassages(atlas) {
  if (!atlas || !atlas.available) return [];
  const map = new Map();

  const register = (book, chapter, verse, refPt, summary) => {
    const b = Number(book) || 0;
    const c = Number(chapter) || 0;
    const v = Number(verse) || 1;
    if (b <= 0 || c <= 0) return;
    const key = `${b}:${c}:${v}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        book: b,
        chapter: c,
        verse: v,
        refPt: refPt || `${b} ${c}:${v}`,
        summary: String(summary || '').trim()
      });
    } else if (summary && !map.get(key).summary) {
      map.get(key).summary = String(summary).trim();
    }
  };

  for (const r of (atlas.rules || [])) {
    register(r.book, r.chapter, r.verse_start, r.refPt, r.condition_pt || r.sacrificeTypeNamePt);
  }
  for (const h of (atlas.historicalRecords || [])) {
    register(h.book, h.chapter, h.verse_start, h.refPt, h.title_pt);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.book !== b.book) return a.book - b.book;
    if (a.chapter !== b.chapter) return a.chapter - b.chapter;
    return a.verse - b.verse;
  });
}

export function getSacrificesSecondaryBoxLabel(state, atlas, curRefLabel = '') {
  if (state.activeTab === 'types') {
    if (state.typeCategory && state.typeCategory !== 'all') {
      return SACRIFICE_CATEGORY_LABELS[state.typeCategory] || 'Taxonomia';
    }
    return 'Taxonomia (Todos)';
  }
  if (state.activeTab === 'consult') {
    let count = 0;
    if (state.filterElement !== 'all') count++;
    if (state.filterOfferer !== 'all') count++;
    if (state.filterType !== 'all') count++;
    if (state.filterOccasion !== 'all') count++;
    if (state.filterPovertyOnly) count++;
    if (state.consultQuery) count++;
    return count > 0 ? `Consultor (${count})` : 'Quem / Condição → Oferta';
  }
  if (state.activeTab === 'calculator') {
    const sc = CALC_SCOPES.find((x) => x.id === state.calcScope);
    return sc ? sc.label.split('—')[0].split('(')[0].trim() : 'Período ou Festa';
  }
  if (state.activeTab === 'history') {
    if (state.histKind && state.histKind !== 'all' && RECORD_KIND_LABELS[state.histKind]) {
      return RECORD_KIND_LABELS[state.histKind].label;
    }
    if (state.histPeriod && state.histPeriod !== 'all' && atlas && Array.isArray(atlas.periods)) {
      const p = atlas.periods.find((x) => x.code === state.histPeriod);
      if (p) return p.name_pt;
    }
    return 'Relatos & Períodos';
  }
  if (state.activeTab === 'context') {
    if (state.contextSub === 'commandments') return "Mandamentos & Nave's";
    if (state.contextSub === 'archaeology') return 'Zooarqueologia & AOP';
    return 'Mishná (Sefaria)';
  }
  return curRefLabel || 'Passagens';
}

/**
 * 1ª Caixa da barra superior: seleciona entre as 6 seções do Sistema Sacrificial.
 */
export function openSacrificesPrimaryMenu({
  hostEl,
  docked = true,
  activeTab = 'types',
  onSelectTab = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;

  const dismiss = () => {
    hostEl.innerHTML = '';
    onClose();
  };

  hostEl.innerHTML = `
    <div class="sac-menu-backdrop" id="sac-m-bg"></div>
    <div class="sac-menu-panel" style="${getBoxPositionStyle(docked, 'btn-ws-top-primary', 235, 310)}">
      ${SAC_TABS.map((t) => `
        <button type="button" class="sac-menu-item${activeTab === t.id ? ' is-active' : ''}" data-sac-m-tab="${t.id}">
          <span>${escapeHtml(t.label)}</span>
          ${activeTab === t.id ? '<span>&#10003;</span>' : ''}
        </button>
      `).join('')}
    </div>
  `;

  hostEl.querySelector('#sac-m-bg')?.addEventListener('click', dismiss);
  hostEl.querySelectorAll('[data-sac-m-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-sac-m-tab') || 'types';
      dismiss();
      onSelectTab(next);
    });
  });
}

/**
 * HTML dos controles específicos da seção ativa (2ª caixa), sem painel próprio:
 * reaproveitado pelo menu avulso do workspace de Sacrifícios
 * (`openSacrificesSecondaryMenu`) e pela aba Sacrifícios do Estúdio Visual,
 * que hospeda estes controles na 2ª caixa dele via ponte de plugin.
 */
export function buildSacrificesSecondaryControlsHtml({
  state,
  atlas,
  curPassage = { book: 1, chapter: 1, verse: 1 }
} = {}) {
  if (!atlas || !atlas.available) {
    return '<div style="padding:6px 12px;font-size:12.6px;color:var(--text-muted);">Base <code>biblical_sacrifices.db</code> não carregada.</div>';
  }

  let bodyHtml = '';

  if (state.activeTab === 'types') {
    bodyHtml = `
      <div style="padding:8px 12px 4px;font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
        Taxonomia Sacrificial Hebraica e Grega
      </div>
      <button type="button" class="sac-menu-item${state.typeCategory === 'all' ? ' is-active' : ''}" data-sac2-type-cat="all">
        <span>Todos os tipos (${atlas.types.length})</span>
        ${state.typeCategory === 'all' ? '<span>&#10003;</span>' : ''}
      </button>
      ${Object.entries(SACRIFICE_CATEGORY_LABELS).map(([cid, lbl]) => `
        <button type="button" class="sac-menu-item${state.typeCategory === cid ? ' is-active' : ''}" data-sac2-type-cat="${cid}">
          <span>${escapeHtml(lbl)}</span>
          ${state.typeCategory === cid ? '<span>&#10003;</span>' : ''}
        </button>
      `).join('')}
    `;
  } else if (state.activeTab === 'consult') {
    bodyHtml = `
      <div style="padding:10px 12px;display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
          Consultor "Quem / Condição &rarr; Oferta"
        </div>
        <div class="sac-field">
          <label for="sac2-f-elem">Animal / Elemento</label>
          <select id="sac2-f-elem" class="sac-select">
            <option value="all">Todos os elementos (${atlas.elements.length})</option>
            ${atlas.elements.map((el) => `
              <option value="${escapeHtml(el.code)}" ${state.filterElement === el.code ? 'selected' : ''}>
                ${escapeHtml(el.species_pt)} (${escapeHtml(ELEMENT_KIND_LABELS[el.kind] || el.kind)})
              </option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac2-f-role">Ofertante / Condição Social</label>
          <select id="sac2-f-role" class="sac-select">
            <option value="all">Todos os ofertantes</option>
            ${Object.entries(OFFERER_ROLE_LABELS).map(([k, lbl]) => `
              <option value="${k}" ${state.filterOfferer === k ? 'selected' : ''}>${escapeHtml(lbl)}</option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac2-f-type">Tipo de Oferta</label>
          <select id="sac2-f-type" class="sac-select">
            <option value="all">Todos os tipos</option>
            ${atlas.types.map((t) => `
              <option value="${escapeHtml(t.code)}" ${state.filterType === t.code ? 'selected' : ''}>${escapeHtml(t.name_pt)}</option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac2-f-occ">Ocasião / Festa</label>
          <select id="sac2-f-occ" class="sac-select">
            <option value="all">Todas as ocasiões</option>
            ${atlas.occasions.map((o) => `
              <option value="${escapeHtml(o.code)}" ${state.filterOccasion === o.code ? 'selected' : ''}>${escapeHtml(o.name_pt)}</option>
            `).join('')}
          </select>
        </div>
        <div class="sac-field">
          <label for="sac2-f-query">Pesquisa rápida</label>
          <input type="search" id="sac2-f-query" class="sac-input" value="${escapeHtml(state.consultQuery)}" placeholder="Condição, parte, passagem..." />
        </div>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.2px;font-weight:700;cursor:pointer;">
          <input type="checkbox" id="sac2-f-poverty" ${state.filterPovertyOnly ? 'checked' : ''} />
          Somente alternativas para pobres
        </label>
        <div class="sac-btn-row" style="justify-content:space-between;margin-top:2px;">
          <button type="button" class="sac-btn" id="sac2-consult-reset">Limpar filtros</button>
          <button type="button" class="sac-btn sac-btn--primary" id="sac2-done">Aplicar</button>
        </div>
      </div>
    `;
  } else if (state.activeTab === 'calculator') {
    const showTamidToggle = !['daily', 'lunar_year_common', 'lunar_year_leap'].includes(state.calcScope);
    const showPentecostSelector = ['pentecost', 'lunar_year_common', 'lunar_year_leap'].includes(state.calcScope);

    bodyHtml = `
      <div style="padding:10px 12px;display:flex;flex-direction:column;gap:9px;">
        <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
          Parâmetros da Calculadora
        </div>
        <div class="sac-field">
          <label for="sac2-calc-scope">Período ou Festa</label>
          <select id="sac2-calc-scope" class="sac-select">
            ${CALC_SCOPES.map((sc) => `
              <option value="${sc.id}" ${state.calcScope === sc.id ? 'selected' : ''}>${escapeHtml(sc.label)}</option>
            `).join('')}
          </select>
        </div>
        ${showPentecostSelector ? `
          <div class="sac-field">
            <label for="sac2-calc-pent">Tradição de Pentecostes (Nm 28 &times; Lv 23)</label>
            <select id="sac2-calc-pent" class="sac-select">
              <option value="numbers28" ${state.calcPentecostMode === 'numbers28' ? 'selected' : ''}>Números 28:27 + Pacíficas Lv 23:19</option>
              <option value="leviticus23" ${state.calcPentecostMode === 'leviticus23' ? 'selected' : ''}>Levítico 23:18–19 (1 nov., 2 carn.)</option>
              <option value="combined" ${state.calcPentecostMode === 'combined' ? 'selected' : ''}>Harmonização Rabínica (soma ambas)</option>
            </select>
          </div>
        ` : ''}
        ${showTamidToggle ? `
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.2px;font-weight:700;cursor:pointer;">
            <input type="checkbox" id="sac2-calc-tamid" ${state.calcIncludeTamid ? 'checked' : ''} />
            Incluir Tamid diário (2 cordeiros/dia)
          </label>
        ` : ''}
        <div class="sac-btn-row" style="justify-content:space-between;margin-top:2px;">
          ${typeof onAskAiCalculator === 'function' ? '<button type="button" class="sac-btn sac-btn--ai" id="sac2-calc-ai">Explicar na IA</button>' : '<span></span>'}
          <button type="button" class="sac-btn sac-btn--primary" id="sac2-done">Concluir</button>
        </div>
      </div>
    `;
  } else if (state.activeTab === 'history') {
    bodyHtml = `
      <div style="padding:8px 12px 4px;font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
        Relatos Narrados, Profecia &amp; Cumprimento
      </div>
      <button type="button" class="sac-menu-item${state.histKind === 'all' ? ' is-active' : ''}" data-sac2-hkind="all">
        <span>Todas as categorias</span>
        ${state.histKind === 'all' ? '<span>&#10003;</span>' : ''}
      </button>
      ${Object.entries(RECORD_KIND_LABELS).map(([k, meta]) => `
        <button type="button" class="sac-menu-item${state.histKind === k ? ' is-active' : ''}" data-sac2-hkind="${k}">
          <span>${escapeHtml(meta.label)}</span>
          ${state.histKind === k ? '<span>&#10003;</span>' : ''}
        </button>
      `).join('')}

      <div style="height:1px;background:var(--border);margin:6px 0;"></div>
      <div style="padding:4px 12px;font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
        Filtrar por Período (5 Períodos)
      </div>
      <button type="button" class="sac-menu-item${state.histPeriod === 'all' ? ' is-active' : ''}" data-sac2-hper="all">
        <span>Todos os 5 períodos</span>
        ${state.histPeriod === 'all' ? '<span>&#10003;</span>' : ''}
      </button>
      ${atlas.periods.map((p) => `
        <button type="button" class="sac-menu-item${state.histPeriod === p.code ? ' is-active' : ''}" data-sac2-hper="${escapeHtml(p.code)}">
          <span>${p.order_idx}. ${escapeHtml(p.name_pt)}</span>
          ${state.histPeriod === p.code ? '<span>&#10003;</span>' : ''}
        </button>
      `).join('')}
    `;
  } else if (state.activeTab === 'context') {
    const sub = state.contextSub || 'mishnah';
    bodyHtml = `
      <div style="padding:8px 12px 4px;font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
        Camadas Secundárias
      </div>
      <button type="button" class="sac-menu-item${sub === 'mishnah' ? ' is-active' : ''}" data-sac2-ctx="mishnah">
        <span>Mishná — Sefaria (${atlas.counts.mishnah})</span>
        ${sub === 'mishnah' ? '<span>&#10003;</span>' : ''}
      </button>
      <button type="button" class="sac-menu-item${sub === 'commandments' ? ' is-active' : ''}" data-sac2-ctx="commandments">
        <span>Mandamentos &amp; Nave's (${atlas.counts.commandments})</span>
        ${sub === 'commandments' ? '<span>&#10003;</span>' : ''}
      </button>
      <button type="button" class="sac-menu-item${sub === 'archaeology' ? ' is-active' : ''}" data-sac2-ctx="archaeology">
        <span>Zooarqueologia &amp; AOP (${atlas.counts.archaeology})</span>
        ${sub === 'archaeology' ? '<span>&#10003;</span>' : ''}
      </button>

      ${sub === 'mishnah' ? `
        <div style="height:1px;background:var(--border);margin:6px 0;"></div>
        <div style="padding:6px 12px 10px;display:flex;flex-direction:column;gap:8px;">
          <div class="sac-field">
            <label for="sac2-mish-trac">Tratado da Mishná</label>
            <select id="sac2-mish-trac" class="sac-select">
              <option value="all">Todos os tratados (${atlas.counts.mishnah})</option>
              ${atlas.tractates.map((tr) => `
                <option value="${escapeHtml(tr.name)}" ${state.mishnahTractate === tr.name ? 'selected' : ''}>
                  ${escapeHtml(tr.name)} (${tr.count})
                </option>
              `).join('')}
            </select>
          </div>
          <div style="display:flex;gap:6px;">
            <input type="search" id="sac2-mish-q" class="sac-input" value="${escapeHtml(state.mishnahQuery)}" placeholder="Pesquisar na Mishná..." />
            <button type="button" class="sac-btn sac-btn--primary" id="sac2-mish-go">Ir</button>
          </div>
        </div>
      ` : ''}

      ${sub === 'commandments' ? `
        <div style="height:1px;background:var(--border);margin:6px 0;"></div>
        <div style="padding:6px 12px 10px;display:flex;gap:6px;">
          <input type="search" id="sac2-cmd-q" class="sac-input" value="${escapeHtml(state.cmdQuery)}" placeholder="Buscar mandamento ou tópico..." />
          <button type="button" class="sac-btn sac-btn--primary" id="sac2-cmd-go">Ir</button>
        </div>
      ` : ''}
    `;
  } else {
    // Versículo Atual: lista de todas as passagens disponíveis na base
    const passages = buildAvailableSacrificePassages(atlas);
    const curKey = `${curPassage.book}:${curPassage.chapter}:${curPassage.verse}`;
    bodyHtml = `
      <div style="padding:8px 12px;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
        <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
          Passagens Disponíveis (${passages.length})
        </div>
        <input type="search" id="sac2-pass-filter" class="sac-input" placeholder="Filtrar livro ou tema..." autocomplete="off" />
      </div>
      <div id="sac2-pass-list" style="max-height:360px;overflow-y:auto;">
        ${passages.map((p) => `
          <button type="button" class="sac-menu-item${p.key === curKey ? ' is-active' : ''}" data-sac2-pass="${p.book}:${p.chapter}:${p.verse}" data-sac2-hay="${escapeHtml(`${p.refPt} ${p.summary}`.toLowerCase())}">
            <span style="display:flex;flex-direction:column;min-width:0;">
              <strong>${escapeHtml(p.refPt)}</strong>
              ${p.summary ? `<span style="font-size:12px;font-weight:500;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.summary)}</span>` : ''}
            </span>
            ${p.key === curKey ? '<span>&#10003;</span>' : ''}
          </button>
        `).join('')}
      </div>
    `;
  }

  return bodyHtml;
}

/**
 * Liga os eventos dos controles de `buildSacrificesSecondaryControlsHtml`.
 * `onDismiss` fecha o contêiner (menu avulso ou dropdown da 2ª caixa do
 * Estúdio Visual); `onRefreshControls` reconstrói os controles no lugar
 * (ex.: campos condicionais da Calculadora ao trocar o período).
 */
export function bindSacrificesSecondaryControls(hostEl, {
  state,
  onUpdateState = () => {},
  onRunMishnah = () => {},
  onRunCmds = () => {},
  onSelectPassage = () => {},
  onAskAiCalculator = null,
  onDismiss = () => {},
  onRefreshControls = null
} = {}) {
  if (!hostEl) return;
  const dismiss = () => { onDismiss(); };

  hostEl.querySelector('#sac2-done')?.addEventListener('click', dismiss);

  // Eventos: Tipos & Ritos
  hostEl.querySelectorAll('[data-sac2-type-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.typeCategory = btn.getAttribute('data-sac2-type-cat') || 'all';
      dismiss();
      onUpdateState({ resetScroll: true });
    });
  });

  // Eventos: Consultor
  hostEl.querySelector('#sac2-f-elem')?.addEventListener('change', (ev) => {
    state.filterElement = ev.target.value || 'all';
    onUpdateState({ resetScroll: true });
  });
  hostEl.querySelector('#sac2-f-role')?.addEventListener('change', (ev) => {
    state.filterOfferer = ev.target.value || 'all';
    onUpdateState({ resetScroll: true });
  });
  hostEl.querySelector('#sac2-f-type')?.addEventListener('change', (ev) => {
    state.filterType = ev.target.value || 'all';
    onUpdateState({ resetScroll: true });
  });
  hostEl.querySelector('#sac2-f-occ')?.addEventListener('change', (ev) => {
    state.filterOccasion = ev.target.value || 'all';
    onUpdateState({ resetScroll: true });
  });
  hostEl.querySelector('#sac2-f-query')?.addEventListener('input', (ev) => {
    state.consultQuery = ev.target.value || '';
    onUpdateState({ resetScroll: true });
  });
  hostEl.querySelector('#sac2-f-poverty')?.addEventListener('change', (ev) => {
    state.filterPovertyOnly = Boolean(ev.target.checked);
    onUpdateState({ resetScroll: true });
  });
  hostEl.querySelector('#sac2-consult-reset')?.addEventListener('click', () => {
    state.filterElement = 'all';
    state.filterOfferer = 'all';
    state.filterType = 'all';
    state.filterOccasion = 'all';
    state.filterPovertyOnly = false;
    state.consultQuery = '';
    dismiss();
    onUpdateState({ resetScroll: true });
  });

  // Eventos: Calculadora
  hostEl.querySelector('#sac2-calc-scope')?.addEventListener('change', (ev) => {
    state.calcScope = ev.target.value || 'lunar_year_common';
    onUpdateState({ resetScroll: true });
    if (typeof onRefreshControls === 'function') onRefreshControls();
  });
  hostEl.querySelector('#sac2-calc-pent')?.addEventListener('change', (ev) => {
    state.calcPentecostMode = ev.target.value || 'numbers28';
    onUpdateState({ resetScroll: false });
  });
  hostEl.querySelector('#sac2-calc-tamid')?.addEventListener('change', (ev) => {
    state.calcIncludeTamid = Boolean(ev.target.checked);
    onUpdateState({ resetScroll: false });
  });
  hostEl.querySelector('#sac2-calc-ai')?.addEventListener('click', () => {
    dismiss();
    if (typeof onAskAiCalculator === 'function') onAskAiCalculator();
  });

  // Eventos: Relatos & 5 Períodos
  hostEl.querySelectorAll('[data-sac2-hkind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.histKind = btn.getAttribute('data-sac2-hkind') || 'all';
      dismiss();
      onUpdateState({ resetScroll: true });
    });
  });
  hostEl.querySelectorAll('[data-sac2-hper]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.histPeriod = btn.getAttribute('data-sac2-hper') || 'all';
      dismiss();
      onUpdateState({ resetScroll: true });
    });
  });

  // Eventos: Mishná, Leis & Arq.
  hostEl.querySelectorAll('[data-sac2-ctx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSub = btn.getAttribute('data-sac2-ctx') || 'mishnah';
      state.contextSub = nextSub;
      dismiss();
      if (nextSub === 'mishnah') onRunMishnah();
      else if (nextSub === 'commandments') onRunCmds();
      else onUpdateState({ resetScroll: true });
    });
  });
  hostEl.querySelector('#sac2-mish-trac')?.addEventListener('change', (ev) => {
    state.mishnahTractate = ev.target.value || 'all';
    dismiss();
    onRunMishnah();
  });
  const submitMish = () => {
    const inp = hostEl.querySelector('#sac2-mish-q');
    if (inp) state.mishnahQuery = inp.value.trim();
    dismiss();
    onRunMishnah();
  };
  hostEl.querySelector('#sac2-mish-go')?.addEventListener('click', submitMish);
  hostEl.querySelector('#sac2-mish-q')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); submitMish(); }
  });
  const submitCmd = () => {
    const inp = hostEl.querySelector('#sac2-cmd-q');
    if (inp) state.cmdQuery = inp.value.trim();
    dismiss();
    onRunCmds();
  };
  hostEl.querySelector('#sac2-cmd-go')?.addEventListener('click', submitCmd);
  hostEl.querySelector('#sac2-cmd-q')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); submitCmd(); }
  });

  // Eventos: Versículo Atual (lista de passagens disponíveis)
  const passFilterInp = hostEl.querySelector('#sac2-pass-filter');
  passFilterInp?.addEventListener('input', () => {
    const q = (passFilterInp.value || '').trim().toLowerCase();
    hostEl.querySelectorAll('[data-sac2-pass]').forEach((btn) => {
      const hay = btn.getAttribute('data-sac2-hay') || '';
      btn.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  });
  hostEl.querySelectorAll('[data-sac2-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [b, c, v] = (btn.getAttribute('data-sac2-pass') || '').split(':').map(Number);
      dismiss();
      if (b > 0 && c > 0) onSelectPassage({ book: b, chapter: c, verse: v || 1 });
    });
  });
}

/**
 * 2ª Caixa da barra superior do workspace avulso de Sacrifícios: painel
 * próprio com os controles da seção ativa (mesmo HTML/eventos da aba do
 * Estúdio Visual, via `build/bindSacrificesSecondaryControls`).
 */
export function openSacrificesSecondaryMenu({
  hostEl,
  docked = true,
  state,
  atlas,
  curPassage = { book: 1, chapter: 1, verse: 1 },
  onUpdateState = () => {},
  onRunMishnah = () => {},
  onRunCmds = () => {},
  onSelectPassage = () => {},
  onAskAiCalculator = null,
  onClose = () => {}
} = {}) {
  if (!hostEl) return;

  const dismiss = () => {
    hostEl.innerHTML = '';
    onClose();
  };

  hostEl.innerHTML = `
    <div class="sac-menu-backdrop" id="sac-m-bg"></div>
    <div class="sac-menu-panel" style="${getBoxPositionStyle(docked, 'btn-ws-top-secondary', 260, 350)}">
      ${buildSacrificesSecondaryControlsHtml({ state, atlas, curPassage })}
    </div>
  `;

  hostEl.querySelector('#sac-m-bg')?.addEventListener('click', dismiss);
  bindSacrificesSecondaryControls(hostEl, {
    state,
    onUpdateState,
    onRunMishnah,
    onRunCmds,
    onSelectPassage,
    onAskAiCalculator,
    onDismiss: dismiss,
    onRefreshControls: () => openSacrificesSecondaryMenu({
      hostEl, docked, state, atlas, curPassage, onUpdateState, onRunMishnah, onRunCmds, onSelectPassage, onAskAiCalculator, onClose
    })
  });
}

// FIM sacrifices-topbar-menus.js
