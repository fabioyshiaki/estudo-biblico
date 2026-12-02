import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  CONTENT_LANGUAGES,
  ORIGINAL_LANGUAGES,
  DICT_PROFILES,
  BIBLE_PROFILES,
  DICT_KEYS,
  BIBLE_SCOPES,
  BIBLE_FEATURES,
  getModuleProfile,
  hasScannedProfile,
  saveManualModuleProfile,
  clearManualOverride,
  buildOrderedModuleTagLabels
} from '../core/module-capabilities.js';
import {
  fetchModuleQuickSamples,
  scanModulesCapabilities
} from '../formats/module-profiler.js';

const PAGE_LIMIT = 80;

const DICT_CODE_KEYS = DICT_KEYS.filter((k) => k.group === 'code');
const DICT_MODERN_KEYS = DICT_KEYS.filter((k) => k.group === 'lang');
const BIBLE_CODE_FEATURES = BIBLE_FEATURES.filter((f) => f.group === 'code');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getModuleDisplayName(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
}

function getModuleSecondaryName(mod) {
  if (!mod) return '';
  const primary = getModuleDisplayName(mod);
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  const sec = sortBy === 'title' ? (mod.abbr || '') : (mod.title || '');
  return sec && sec !== primary ? sec : '';
}

export function renderExegesisCatalogView(containerEl, {
  initialTab = 'dictionaries',
  onTabChange = null,
  onOpenBible = null,
  onOpenDictionary = null,
  onCatalogUpdated = null
} = {}) {
  if (!containerEl) return () => {};

  let subTab = initialTab === 'bibles' ? 'bibles' : 'dictionaries';
  let searchQuery = '';
  let filtersExpanded = true;
  let visibleLimit = PAGE_LIMIT;

  // Conjuntos de caixinhas marcadas nos filtros
  const selectedLangs = new Set();
  const selectedProfiles = new Set();
  const selectedScopes = new Set();
  const selectedOrigs = new Set();
  const selectedCodes = new Set();
  const selectedModernKeys = new Set();
  let onlyManual = false;

  // Editor manual de etiquetas
  let editingModulePath = '';
  let editorDraft = null;
  let editorSamples = [];
  let loadingSamples = false;

  // Escaneamento em lote
  let isScanning = false;
  let scanProgress = { done: 0, total: 0, percent: 0, currentLabel: '' };
  let scanAbort = null;

  let destroyed = false;

  function clearAllFilters() {
    searchQuery = '';
    selectedLangs.clear();
    selectedProfiles.clear();
    selectedScopes.clear();
    selectedOrigs.clear();
    selectedCodes.clear();
    selectedModernKeys.clear();
    onlyManual = false;
    visibleLimit = PAGE_LIMIT;
  }

  function countActiveFilters() {
    return (
      selectedLangs.size +
      selectedProfiles.size +
      (subTab === 'dictionaries' ? selectedModernKeys.size : selectedScopes.size) +
      selectedOrigs.size +
      selectedCodes.size +
      (onlyManual ? 1 : 0) +
      (searchQuery.trim() ? 1 : 0)
    );
  }

  function cancelScan() {
    if (scanAbort) {
      try { scanAbort.abort(); } catch (err) { /* noop */ }
      scanAbort = null;
    }
    isScanning = false;
  }

  function startEditorForModule(mod) {
    if (!mod || !mod.path) return;
    const prof = getModuleProfile(mod);
    editingModulePath = mod.path;
    editorSamples = Array.isArray(prof && prof.samples) ? prof.samples.slice() : [];
    loadingSamples = false;

    if (prof && prof.kind === 'dictionary') {
      editorDraft = {
        kind: 'dictionary',
        language: prof.language || '',
        profile: prof.profile || 'bible_dict',
        keys: new Set(prof.keys || [])
      };
    } else {
      editorDraft = {
        kind: 'bible',
        language: (prof && prof.language) || '',
        profile: (prof && prof.profile) || 'bible_text',
        scope: (prof && prof.scope) || 'at_nt',
        features: new Set((prof && prof.features) || [])
      };
    }
    render();
    window.requestAnimationFrame(() => {
      containerEl.querySelector('#exg-editor-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  async function loadSamplesForEditingModule(mod) {
    if (!mod || loadingSamples) return;
    loadingSamples = true;
    render();
    try {
      const list = await fetchModuleQuickSamples(mod);
      if (destroyed || editingModulePath !== mod.path) return;
      editorSamples = list;
    } finally {
      loadingSamples = false;
      if (!destroyed && editingModulePath === mod.path) render();
    }
  }

  async function runBatchScan({ onlyUnscanned = true } = {}) {
    if (isScanning) return;
    const allMods = [...store.getBibles(), ...store.getDictionaries()];
    if (!allMods.length) {
      eventBus.emit(EVENTS.TOAST, 'Nenhum módulo instalado para analisar.');
      return;
    }

    scanAbort = new AbortController();
    isScanning = true;
    scanProgress = { done: 0, total: allMods.length, percent: 0, currentLabel: '' };
    render();

    try {
      const res = await scanModulesCapabilities(allMods, {
        onlyUnscanned,
        concurrency: 3,
        signal: scanAbort.signal,
        onProgress: (prog) => {
          if (destroyed) return;
          scanProgress = prog;
          render();
        }
      });
      if (destroyed) return;
      isScanning = false;
      scanAbort = null;
      if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
      eventBus.emit(
        EVENTS.TOAST,
        res.updated > 0
          ? `${res.updated} módulo(s) analisado(s) e classificado(s).`
          : 'Todos os módulos já estavam analisados.'
      );
      render();
    } catch (err) {
      if (destroyed) return;
      isScanning = false;
      scanAbort = null;
      render();
    }
  }

  function buildCheckboxGroupHtml(title, groupAttr, items, selectedSet) {
    return `
      <div class="exg-filter-group">
        <div class="exg-filter-group-title">${escapeHtml(title)}</div>
        <div class="exg-chk-list">
          ${items.map((item) => {
            const checked = selectedSet.has(item.id);
            return `
              <label class="exg-chk-pill${checked ? ' is-checked' : ''}">
                <input
                  type="checkbox"
                  data-flt-group="${escapeHtml(groupAttr)}"
                  data-flt-val="${escapeHtml(item.id)}"
                  ${checked ? 'checked' : ''}
                />
                <span>${escapeHtml(item.label)}</span>
              </label>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function buildFiltersBoxHtml(isDict, filteredCount, totalCount) {
    const activeCount = countActiveFilters();
    const langItems = [
      ...CONTENT_LANGUAGES.map((l) => ({ id: l.id, label: l.label })),
      { id: 'unclassified', label: 'Sem idioma' }
    ];

    const groupsHtml = isDict
      ? [
          buildCheckboxGroupHtml('1. Idioma Principal do Texto', 'lang', langItems, selectedLangs),
          buildCheckboxGroupHtml('2. Perfil da Obra', 'profile', DICT_PROFILES, selectedProfiles),
          buildCheckboxGroupHtml('3. Idioma do Lema', 'orig', ORIGINAL_LANGUAGES, selectedOrigs),
          buildCheckboxGroupHtml('4. Sistemas de Catalogação', 'code', DICT_CODE_KEYS, selectedCodes),
          buildCheckboxGroupHtml('5. Chaves em Idiomas Modernos', 'modern', DICT_MODERN_KEYS, selectedModernKeys)
        ].join('')
      : [
          buildCheckboxGroupHtml('1. Idioma Principal do Texto', 'lang', langItems, selectedLangs),
          buildCheckboxGroupHtml('2. Perfil da Obra', 'profile', BIBLE_PROFILES, selectedProfiles),
          buildCheckboxGroupHtml('3. Escopo', 'scope', BIBLE_SCOPES, selectedScopes),
          buildCheckboxGroupHtml('4. Idioma Original Embutido', 'orig', ORIGINAL_LANGUAGES, selectedOrigs),
          buildCheckboxGroupHtml('5. Recursos Embutidos', 'code', BIBLE_CODE_FEATURES, selectedCodes)
        ].join('');

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Filtrar ${isDict ? 'Dicionários' : 'Bíblias'} (${filteredCount} de ${totalCount})</span>
          <div class="vs-seg-row">
            ${activeCount > 0 ? `<button type="button" class="vs-chip-btn" id="exg-flt-clear">Limpar (${activeCount})</button>` : ''}
            <button type="button" class="vs-chip-btn${filtersExpanded ? ' is-active' : ''}" id="exg-flt-toggle">
              ${filtersExpanded ? 'Ocultar filtros' : `Mostrar filtros${activeCount > 0 ? ` (${activeCount})` : ''}`}
            </button>
          </div>
        </div>

        <div class="vs-controls-grid">
          <input
            type="search"
            class="vs-select"
            id="exg-cat-search"
            value="${escapeHtml(searchQuery)}"
            placeholder="Buscar ${isDict ? 'dicionário' : 'Bíblia'} por nome, sigla ou arquivo..."
            autocomplete="off"
          />
          <label class="exg-chk-pill${onlyManual ? ' is-checked' : ''}" style="justify-content:center;">
            <input type="checkbox" id="exg-cat-only-manual" ${onlyManual ? 'checked' : ''} />
            <span>Só editados manualmente</span>
          </label>
        </div>

        ${filtersExpanded ? `<div class="exg-filter-groups">${groupsHtml}</div>` : ''}
      </section>
    `;
  }

  function buildEditorCardHtml(mod) {
    if (!mod || !editorDraft) return '';
    const isDict = editorDraft.kind === 'dictionary';

    const langBtns = [
      `<button type="button" class="vs-chip-btn${editorDraft.language === '' ? ' is-active' : ''}" data-ed-lang="">Não definido</button>`,
      ...CONTENT_LANGUAGES.map((l) => (
        `<button type="button" class="vs-chip-btn${editorDraft.language === l.id ? ' is-active' : ''}" data-ed-lang="${l.id}">${escapeHtml(l.label)}</button>`
      ))
    ].join('');

    const visibleModernKeys = editorDraft.language === 'pt'
      ? DICT_MODERN_KEYS.filter((k) => k.id !== 'word_pt')
      : DICT_MODERN_KEYS;

    const specificFieldsHtml = isDict
      ? `
        <div>
          <div class="exg-editor-sec-lbl">Perfil da Obra</div>
          <div class="vs-seg-row">
            ${DICT_PROFILES.map((p) => (
              `<button type="button" class="vs-chip-btn${editorDraft.profile === p.id ? ' is-active' : ''}" data-ed-profile="${p.id}">${escapeHtml(p.label)}</button>`
            )).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Idioma do Lema (aparece em 2º nas etiquetas)</div>
          <div class="vs-seg-row">
            ${ORIGINAL_LANGUAGES.map((o) => {
              const active = editorDraft.keys.has(o.id);
              return `<button type="button" class="vs-chip-btn${active ? ' is-active' : ''}" data-ed-key="${o.id}">${active ? '&#10003; ' : ''}${escapeHtml(o.label)}</button>`;
            }).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Sistemas de Catalogação</div>
          <div class="vs-seg-row">
            ${DICT_CODE_KEYS.map((k) => {
              const active = editorDraft.keys.has(k.id);
              return `<button type="button" class="vs-chip-btn${active ? ' is-active' : ''}" data-ed-key="${k.id}">${active ? '&#10003; ' : ''}${escapeHtml(k.label)}</button>`;
            }).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Chaves em Idiomas Modernos${editorDraft.language === 'pt' ? ' (PT-BR dispensado por o texto já ser Português)' : ''}</div>
          <div class="vs-seg-row">
            ${visibleModernKeys.map((k) => {
              const active = editorDraft.keys.has(k.id);
              return `<button type="button" class="vs-chip-btn${active ? ' is-active' : ''}" data-ed-key="${k.id}">${active ? '&#10003; ' : ''}${escapeHtml(k.label)}</button>`;
            }).join('')}
          </div>
        </div>
      `
      : `
        <div>
          <div class="exg-editor-sec-lbl">Perfil da Obra</div>
          <div class="vs-seg-row">
            ${BIBLE_PROFILES.map((p) => (
              `<button type="button" class="vs-chip-btn${editorDraft.profile === p.id ? ' is-active' : ''}" data-ed-profile="${p.id}">${escapeHtml(p.label)}</button>`
            )).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Escopo</div>
          <div class="vs-seg-row">
            ${BIBLE_SCOPES.map((s) => (
              `<button type="button" class="vs-chip-btn${editorDraft.scope === s.id ? ' is-active' : ''}" data-ed-scope="${s.id}">${escapeHtml(s.label)}</button>`
            )).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Idioma Original Embutido (aparece em 2º nas etiquetas)</div>
          <div class="vs-seg-row">
            ${ORIGINAL_LANGUAGES.map((o) => {
              const active = editorDraft.features.has(o.id);
              return `<button type="button" class="vs-chip-btn${active ? ' is-active' : ''}" data-ed-feat="${o.id}">${active ? '&#10003; ' : ''}${escapeHtml(o.label)}</button>`;
            }).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Recursos Embutidos por Palavra</div>
          <div class="vs-seg-row">
            ${BIBLE_CODE_FEATURES.map((f) => {
              const active = editorDraft.features.has(f.id);
              return `<button type="button" class="vs-chip-btn${active ? ' is-active' : ''}" data-ed-feat="${f.id}">${active ? '&#10003; ' : ''}${escapeHtml(f.label)}</button>`;
            }).join('')}
          </div>
        </div>
      `;

    const samplesHtml = loadingSamples
      ? '<div class="exg-samples-box">Lendo 5 registros reais do banco SQLite...</div>'
      : (editorSamples.length
          ? `
            <div class="exg-samples-box">
              ${editorSamples.map((line) => `<div class="exg-sample-line">${escapeHtml(line)}</div>`).join('')}
            </div>
          `
          : '<div class="exg-mod-sub">Toque em "Ler 5 amostras reais" para inspecionar o conteúdo antes de marcar.</div>');

    return `
      <section class="exg-editor-card" id="exg-editor-card">
        <div class="vs-card-head">
          <div>
            <div class="vs-card-title">Configurar Etiquetas — ${escapeHtml(getModuleDisplayName(mod))}</div>
            <div class="exg-mod-sub">${escapeHtml(mod.fileName || mod.path)}</div>
          </div>
          <button type="button" class="vs-chip-btn" id="exg-ed-close">&times;</button>
        </div>

        <div>
          <div class="exg-editor-sec-lbl">Idioma Principal do Texto</div>
          <div class="vs-seg-row">${langBtns}</div>
        </div>

        ${specificFieldsHtml}

        <div>
          <div class="vs-card-head" style="margin-bottom:6px;">
            <span class="exg-editor-sec-lbl" style="margin:0;">Amostra Real do Módulo (somente leitura)</span>
            <button type="button" class="vs-chip-btn" id="exg-ed-sample-btn" ${loadingSamples ? 'disabled' : ''}>
              ${loadingSamples ? 'Lendo...' : 'Ler 5 amostras reais'}
            </button>
          </div>
          ${samplesHtml}
        </div>

        <div class="vs-seg-row" style="justify-content:space-between;padding-top:4px;border-top:1px solid var(--border);">
          <button type="button" class="vs-chip-btn" id="exg-ed-reset-auto">Voltar ao automático</button>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn" id="exg-ed-cancel">Cancelar</button>
            <button type="button" class="vs-chip-btn is-active" id="exg-ed-save">Salvar etiquetas manuais</button>
          </div>
        </div>
      </section>
    `;
  }

  function filterModulesList(isDict, rawList) {
    const qNorm = normalizeAscii(searchQuery);

    return rawList
      .map((mod) => ({ mod, prof: getModuleProfile(mod) }))
      .filter(({ mod, prof }) => {
        if (!prof) return false;
        if (onlyManual && !prof.manual) return false;

        if (selectedLangs.size > 0) {
          const langMatch =
            (selectedLangs.has('unclassified') && !prof.language) ||
            (Boolean(prof.language) && selectedLangs.has(prof.language));
          if (!langMatch) return false;
        }

        if (selectedProfiles.size > 0 && !selectedProfiles.has(prof.profile)) {
          return false;
        }

        if (isDict) {
          const keys = Array.isArray(prof.keys) ? prof.keys : [];
          for (const orig of selectedOrigs) {
            if (!keys.includes(orig)) return false;
          }
          for (const code of selectedCodes) {
            if (!keys.includes(code)) return false;
          }
          for (const mk of selectedModernKeys) {
            if (!keys.includes(mk)) return false;
          }
        } else {
          if (selectedScopes.size > 0 && !selectedScopes.has(prof.scope)) return false;

          const feats = Array.isArray(prof.features) ? prof.features : [];
          for (const orig of selectedOrigs) {
            if (!feats.includes(orig)) return false;
          }
          for (const code of selectedCodes) {
            if (!feats.includes(code)) return false;
          }
        }

        if (qNorm) {
          const hay = normalizeAscii(`${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`);
          if (!hay.includes(qNorm)) return false;
        }

        return true;
      });
  }

  function render() {
    if (destroyed || !containerEl) return;
    const bibles = store.getBibles();
    const dicts = store.getDictionaries();
    const isDict = subTab === 'dictionaries';
    const rawList = isDict ? dicts : bibles;

    const allCount = bibles.length + dicts.length;
    const scannedCount = [...bibles, ...dicts].filter((m) => hasScannedProfile(m.path)).length;

    const filtered = filterModulesList(isDict, rawList);
    const shown = filtered.slice(0, visibleLimit);
    const rem = Math.max(0, filtered.length - shown.length);

    const editingMod = editingModulePath
      ? rawList.find((m) => m.path === editingModulePath) || null
      : null;

    const cardsHtml = shown.map(({ mod, prof }) => {
      const secName = getModuleSecondaryName(mod);
      const isEditing = editingModulePath === mod.path;
      const orderedTags = buildOrderedModuleTagLabels(prof);

      return `
        <article class="exg-mod-card${prof.manual ? ' is-manual' : ''}">
          <div class="exg-mod-card-top">
            <div style="min-width:0;flex:1;">
              <div class="exg-mod-title">${escapeHtml(getModuleDisplayName(mod))}</div>
              ${secName ? `<div class="exg-mod-sub">${escapeHtml(secName)}</div>` : ''}
              <div class="exg-mod-sub" style="opacity:0.78;">${escapeHtml(mod.fileName || '')}</div>
            </div>
          </div>
          <div class="exg-tags-wrap">
            ${orderedTags.map((lbl) => `<span class="exg-cap-tag">${escapeHtml(lbl)}</span>`).join('')}
          </div>
          <div class="exg-mod-actions">
            <button type="button" class="vs-chip-btn is-active" data-exg-open-mod="${escapeHtml(mod.path)}">
              ${isDict ? 'Abrir Dicionário' : 'Abrir Bíblia'}
            </button>
            <button type="button" class="vs-chip-btn${isEditing ? ' is-active' : ''}" data-exg-edit-mod="${escapeHtml(mod.path)}">
              Configurar etiquetas
            </button>
          </div>
        </article>
      `;
    }).join('');

    containerEl.innerHTML = `
      <div class="exg-cat-scroll">
        <section class="vs-card">
          <div class="vs-card-head">
            <div>
              <div class="vs-card-title">Catálogo de Capacidades &amp; Etiquetas</div>
              <div class="exg-mod-sub">${scannedCount} de ${allCount} módulo(s) perfilados (amostragem SQLite + marcações manuais)</div>
            </div>
            <div class="vs-seg-row">
              ${isScanning ? `
                <button type="button" class="vs-chip-btn" id="exg-scan-cancel">Cancelar (${scanProgress.percent}%)</button>
              ` : `
                <button type="button" class="vs-chip-btn is-active" id="exg-scan-new">Analisar novos (${Math.max(0, allCount - scannedCount)})</button>
                <button type="button" class="vs-chip-btn" id="exg-scan-all">Reescanear tudo</button>
              `}
            </div>
          </div>

          ${isScanning ? `
            <div class="vs-progress-box">
              <div style="font-size:13.5px;font-weight:700;">Analisando ${escapeHtml(scanProgress.currentLabel || 'módulos')}... (${scanProgress.done}/${scanProgress.total})</div>
              <div class="vs-progress-track"><div class="vs-progress-fill" style="width:${Math.max(3, scanProgress.percent)}%;"></div></div>
            </div>
          ` : ''}

          <div class="exg-cat-subtabs">
            <button type="button" class="vs-chip-btn${isDict ? ' is-active' : ''}" data-exg-cattab="dictionaries">Dicionários (${dicts.length})</button>
            <button type="button" class="vs-chip-btn${!isDict ? ' is-active' : ''}" data-exg-cattab="bibles">Bíblias (${bibles.length})</button>
          </div>
        </section>

        ${buildFiltersBoxHtml(isDict, filtered.length, rawList.length)}

        ${editingMod ? buildEditorCardHtml(editingMod) : ''}

        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Módulos Encontrados (${filtered.length})</span>
            <span style="font-size:12.5px;color:var(--text-muted);">toque para abrir no leitor ou configurar etiquetas</span>
          </div>
          <div class="exg-mod-grid">
            ${cardsHtml || '<div style="padding:14px;color:var(--text-muted);">Nenhum módulo encontrado com estes filtros.</div>'}
          </div>
          ${rem > 0 ? `<button type="button" class="vs-chip-btn is-active" id="exg-cat-more" style="align-self:center;margin-top:6px;">Carregar mais (${rem} restantes)</button>` : ''}
        </section>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    containerEl.querySelector('#exg-scan-new')?.addEventListener('click', () => runBatchScan({ onlyUnscanned: true }));
    containerEl.querySelector('#exg-scan-all')?.addEventListener('click', () => runBatchScan({ onlyUnscanned: false }));
    containerEl.querySelector('#exg-scan-cancel')?.addEventListener('click', () => { cancelScan(); render(); });

    containerEl.querySelectorAll('[data-exg-cattab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-exg-cattab') === 'bibles' ? 'bibles' : 'dictionaries';
        if (nextTab === subTab) return;
        subTab = nextTab;
        editingModulePath = '';
        editorDraft = null;
        clearAllFilters();
        if (typeof onTabChange === 'function') onTabChange(subTab);
        render();
      });
    });

    containerEl.querySelector('#exg-flt-toggle')?.addEventListener('click', () => {
      filtersExpanded = !filtersExpanded;
      render();
    });

    containerEl.querySelector('#exg-flt-clear')?.addEventListener('click', () => {
      clearAllFilters();
      render();
    });

    containerEl.querySelector('#exg-cat-only-manual')?.addEventListener('change', (ev) => {
      onlyManual = Boolean(ev.target.checked);
      visibleLimit = PAGE_LIMIT;
      render();
    });

    containerEl.querySelector('#exg-cat-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      visibleLimit = PAGE_LIMIT;
      render();
      const inp = containerEl.querySelector('#exg-cat-search');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });

    containerEl.querySelectorAll('[data-flt-group]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const grp = chk.getAttribute('data-flt-group');
        const val = chk.getAttribute('data-flt-val');
        const isChecked = Boolean(chk.checked);
        let targetSet = null;
        if (grp === 'lang') targetSet = selectedLangs;
        else if (grp === 'profile') targetSet = selectedProfiles;
        else if (grp === 'scope') targetSet = selectedScopes;
        else if (grp === 'orig') targetSet = selectedOrigs;
        else if (grp === 'code') targetSet = selectedCodes;
        else if (grp === 'modern') targetSet = selectedModernKeys;

        if (targetSet && val) {
          if (isChecked) targetSet.add(val);
          else targetSet.delete(val);
          visibleLimit = PAGE_LIMIT;
          render();
        }
      });
    });

    containerEl.querySelector('#exg-cat-more')?.addEventListener('click', () => {
      visibleLimit += PAGE_LIMIT;
      render();
    });

    containerEl.querySelectorAll('[data-exg-open-mod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-exg-open-mod') || '';
        if (!path) return;
        if (subTab === 'bibles' && typeof onOpenBible === 'function') {
          onOpenBible(path);
        } else if (subTab === 'dictionaries' && typeof onOpenDictionary === 'function') {
          onOpenDictionary(path);
        }
      });
    });

    containerEl.querySelectorAll('[data-exg-edit-mod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-exg-edit-mod') || '';
        if (editingModulePath === path) {
          editingModulePath = '';
          editorDraft = null;
          render();
          return;
        }
        const pool = subTab === 'bibles' ? store.getBibles() : store.getDictionaries();
        const mod = pool.find((m) => m.path === path);
        if (mod) startEditorForModule(mod);
      });
    });

    // Eventos do Editor Manual
    if (editingModulePath && editorDraft) {
      const pool = subTab === 'bibles' ? store.getBibles() : store.getDictionaries();
      const mod = pool.find((m) => m.path === editingModulePath);

      containerEl.querySelector('#exg-ed-close')?.addEventListener('click', () => {
        editingModulePath = '';
        editorDraft = null;
        render();
      });

      containerEl.querySelector('#exg-ed-cancel')?.addEventListener('click', () => {
        editingModulePath = '';
        editorDraft = null;
        render();
      });

      containerEl.querySelectorAll('[data-ed-lang]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextLang = btn.getAttribute('data-ed-lang') || '';
          editorDraft.language = nextLang;
          if (editorDraft.kind === 'dictionary' && nextLang === 'pt') {
            editorDraft.keys.delete('word_pt');
          }
          render();
        });
      });

      containerEl.querySelectorAll('[data-ed-profile]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fallbackProfile = editorDraft.kind === 'bible' ? 'bible_text' : 'bible_dict';
          editorDraft.profile = btn.getAttribute('data-ed-profile') || fallbackProfile;
          render();
        });
      });

      containerEl.querySelectorAll('[data-ed-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
          editorDraft.scope = btn.getAttribute('data-ed-scope') || 'at_nt';
          render();
        });
      });

      containerEl.querySelectorAll('[data-ed-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-ed-key') || '';
          if (!k) return;
          if (editorDraft.keys.has(k)) editorDraft.keys.delete(k);
          else editorDraft.keys.add(k);
          render();
        });
      });

      containerEl.querySelectorAll('[data-ed-feat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = btn.getAttribute('data-ed-feat') || '';
          if (!f) return;
          if (editorDraft.features.has(f)) editorDraft.features.delete(f);
          else editorDraft.features.add(f);
          render();
        });
      });

      containerEl.querySelector('#exg-ed-sample-btn')?.addEventListener('click', () => {
        if (mod) loadSamplesForEditingModule(mod);
      });

      containerEl.querySelector('#exg-ed-reset-auto')?.addEventListener('click', () => {
        if (!mod) return;
        clearManualOverride(mod.path);
        editingModulePath = '';
        editorDraft = null;
        if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
        eventBus.emit(EVENTS.TOAST, 'Marcação manual removida; voltou à detecção automática.');
        render();
      });

      containerEl.querySelector('#exg-ed-save')?.addEventListener('click', () => {
        if (!mod) return;
        saveManualModuleProfile(mod, {
          language: editorDraft.language,
          profile: editorDraft.profile,
          scope: editorDraft.scope,
          keys: editorDraft.keys ? Array.from(editorDraft.keys) : undefined,
          features: editorDraft.features ? Array.from(editorDraft.features) : undefined,
          samples: editorSamples
        });
        editingModulePath = '';
        editorDraft = null;
        if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
        eventBus.emit(EVENTS.TOAST, 'Etiquetas manuais salvas com sucesso.');
        render();
      });
    }
  }

  render();

  return () => {
    destroyed = true;
    cancelScan();
  };
}
