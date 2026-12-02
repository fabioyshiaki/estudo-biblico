import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  CONTENT_LANGUAGES,
  BIBLE_FEATURES,
  BIBLE_SCOPES,
  DICT_KEYS,
  DICT_PROFILES,
  PRIORITY_KEY_TYPES,
  getModuleProfile,
  hasScannedProfile,
  saveManualModuleProfile,
  clearManualOverride,
  getPriorityListForKey,
  addPriorityItem,
  removePriorityItem,
  movePriorityItem,
  getLinguisticSupportSettings,
  setLinguisticSupportSettings,
  listExegesisPresets,
  saveExegesisPreset,
  deleteExegesisPreset,
  getLanguageMeta,
  getBibleFeatureMeta,
  getDictKeyMeta,
  getDictProfileMeta,
  getBibleScopeMeta
} from '../core/module-capabilities.js';
import {
  fetchModuleQuickSamples,
  scanModulesCapabilities
} from '../formats/module-profiler.js';

const PAGE_LIMIT = 80;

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
  currentWorkbenchState = {},
  onUseBibleInWorkbench = null,
  onUseDictInWorkbench = null,
  onApplyPresetInWorkbench = null,
  onCatalogUpdated = null
} = {}) {
  if (!containerEl) return () => {};

  let subTab = 'dictionaries'; // 'bibles' | 'dictionaries' | 'priorities' | 'presets' | 'support'
  let searchQuery = '';
  let langFilter = 'all'; // 'all' | 'unclassified' | 'pt' | 'en' | 'es' | 'el' | 'he' | 'la' | 'other'
  let featureFilter = 'all'; // para Bíblias
  let scopeFilter = 'all'; // para Bíblias
  let keyFilter = 'all'; // para Dicionários
  let profileFilter = 'all'; // para Dicionários
  let onlyManual = false;
  let visibleLimit = PAGE_LIMIT;

  // Editor manual de módulo
  let editingModulePath = '';
  let editorDraft = null;
  let editorSamples = [];
  let loadingSamples = false;

  // Escaneamento em lote
  let isScanning = false;
  let scanProgress = { done: 0, total: 0, percent: 0, currentLabel: '' };
  let scanAbort = null;

  // Prioridades
  let selectedPrioKey = 'strong_h';
  let prioAddPath = '';

  // Presets
  let newPresetName = '';

  let destroyed = false;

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
        scope: (prof && prof.scope) || 'full',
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

  function buildEditorCardHtml(mod) {
    if (!mod || !editorDraft) return '';
    const isDict = editorDraft.kind === 'dictionary';

    const langBtns = [
      `<button type="button" class="vs-chip-btn${editorDraft.language === '' ? ' is-active' : ''}" data-ed-lang="">Não definido</button>`,
      ...CONTENT_LANGUAGES.map((l) => (
        `<button type="button" class="vs-chip-btn${editorDraft.language === l.id ? ' is-active' : ''}" data-ed-lang="${l.id}">${escapeHtml(l.label)}</button>`
      ))
    ].join('');

    const specificFieldsHtml = isDict
      ? `
        <div>
          <div class="exg-editor-sec-lbl">Perfil da obra</div>
          <div class="vs-seg-row">
            ${DICT_PROFILES.map((p) => (
              `<button type="button" class="vs-chip-btn${editorDraft.profile === p.id ? ' is-active' : ''}" data-ed-profile="${p.id}">${escapeHtml(p.label)}</button>`
            )).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Chaves e sistemas de catalogação aceitos (marque todos que se aplicam)</div>
          <div class="vs-seg-row">
            ${DICT_KEYS.map((k) => {
              const active = editorDraft.keys.has(k.id);
              return `<button type="button" class="vs-chip-btn${active ? ' is-active' : ''}" data-ed-key="${k.id}">${active ? '&#10003; ' : ''}${escapeHtml(k.label)}</button>`;
            }).join('')}
          </div>
        </div>
      `
      : `
        <div>
          <div class="exg-editor-sec-lbl">Escopo canônico</div>
          <div class="vs-seg-row">
            ${BIBLE_SCOPES.map((s) => (
              `<button type="button" class="vs-chip-btn${editorDraft.scope === s.id ? ' is-active' : ''}" data-ed-scope="${s.id}">${escapeHtml(s.label)}</button>`
            )).join('')}
          </div>
        </div>
        <div>
          <div class="exg-editor-sec-lbl">Recursos embutidos por palavra e estudo (marque todos que possui)</div>
          <div class="vs-seg-row">
            ${BIBLE_FEATURES.map((f) => {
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
          <div class="exg-editor-sec-lbl">Idioma principal do texto</div>
          <div class="vs-seg-row">${langBtns}</div>
        </div>

        ${specificFieldsHtml}

        <div>
          <div class="vs-card-head" style="margin-bottom:6px;">
            <span class="exg-editor-sec-lbl" style="margin:0;">Amostra real do módulo (somente leitura)</span>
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

  function renderModulesListTab(kind) {
    const isDict = kind === 'dictionary';
    const rawList = isDict ? store.getDictionaries() : store.getBibles();
    const qNorm = normalizeAscii(searchQuery);

    const enriched = rawList.map((mod) => ({
      mod,
      prof: getModuleProfile(mod)
    }));

    const filtered = enriched.filter(({ mod, prof }) => {
      if (!prof) return false;
      if (onlyManual && !prof.manual) return false;

      if (langFilter === 'unclassified') {
        if (prof.language) return false;
      } else if (langFilter !== 'all') {
        if (prof.language !== langFilter) return false;
      }

      if (isDict) {
        if (keyFilter === 'unclassified') {
          if (Array.isArray(prof.keys) && prof.keys.length > 0) return false;
        } else if (keyFilter !== 'all') {
          if (!Array.isArray(prof.keys) || !prof.keys.includes(keyFilter)) return false;
        }
        if (profileFilter !== 'all' && prof.profile !== profileFilter) return false;
      } else {
        if (featureFilter === 'unclassified') {
          if (Array.isArray(prof.features) && prof.features.length > 0) return false;
        } else if (featureFilter !== 'all') {
          if (!Array.isArray(prof.features) || !prof.features.includes(featureFilter)) return false;
        }
        if (scopeFilter !== 'all' && prof.scope !== scopeFilter) return false;
      }

      if (qNorm) {
        const hay = normalizeAscii(`${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const shown = filtered.slice(0, visibleLimit);
    const rem = Math.max(0, filtered.length - shown.length);
    const editingMod = editingModulePath
      ? rawList.find((m) => m.path === editingModulePath) || null
      : null;

    const filterRowHtml = isDict
      ? `
        <div class="vs-controls-grid">
          <input type="search" class="vs-select" id="exg-cat-search" value="${escapeHtml(searchQuery)}" placeholder="Filtrar dicionário por nome ou arquivo..." />
          <select class="vs-select" id="exg-cat-lang" aria-label="Idioma do conteúdo">
            <option value="all" ${langFilter === 'all' ? 'selected' : ''}>Idioma do texto: Todos</option>
            <option value="unclassified" ${langFilter === 'unclassified' ? 'selected' : ''}>Sem idioma definido</option>
            ${CONTENT_LANGUAGES.map((l) => `<option value="${l.id}" ${langFilter === l.id ? 'selected' : ''}>Texto em ${escapeHtml(l.label)}</option>`).join('')}
          </select>
          <select class="vs-select" id="exg-cat-key" aria-label="Chave aceita">
            <option value="all" ${keyFilter === 'all' ? 'selected' : ''}>Chave de busca: Todas</option>
            <option value="unclassified" ${keyFilter === 'unclassified' ? 'selected' : ''}>Sem chave definida</option>
            ${DICT_KEYS.map((k) => `<option value="${k.id}" ${keyFilter === k.id ? 'selected' : ''}>Aceita: ${escapeHtml(k.label)}</option>`).join('')}
          </select>
          <select class="vs-select" id="exg-cat-profile" aria-label="Perfil da obra">
            <option value="all" ${profileFilter === 'all' ? 'selected' : ''}>Tipo de obra: Todos</option>
            ${DICT_PROFILES.map((p) => `<option value="${p.id}" ${profileFilter === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
        </div>
      `
      : `
        <div class="vs-controls-grid">
          <input type="search" class="vs-select" id="exg-cat-search" value="${escapeHtml(searchQuery)}" placeholder="Filtrar Bíblia por nome, sigla ou arquivo..." />
          <select class="vs-select" id="exg-cat-lang" aria-label="Idioma do texto">
            <option value="all" ${langFilter === 'all' ? 'selected' : ''}>Idioma: Todos</option>
            <option value="unclassified" ${langFilter === 'unclassified' ? 'selected' : ''}>Sem idioma definido</option>
            ${CONTENT_LANGUAGES.map((l) => `<option value="${l.id}" ${langFilter === l.id ? 'selected' : ''}>Texto em ${escapeHtml(l.label)}</option>`).join('')}
          </select>
          <select class="vs-select" id="exg-cat-feat" aria-label="Recurso embutido">
            <option value="all" ${featureFilter === 'all' ? 'selected' : ''}>Recursos: Todos</option>
            <option value="unclassified" ${featureFilter === 'unclassified' ? 'selected' : ''}>Sem recursos marcados</option>
            ${BIBLE_FEATURES.map((f) => `<option value="${f.id}" ${featureFilter === f.id ? 'selected' : ''}>Possui: ${escapeHtml(f.label)}</option>`).join('')}
          </select>
          <select class="vs-select" id="exg-cat-scope" aria-label="Escopo canônico">
            <option value="all" ${scopeFilter === 'all' ? 'selected' : ''}>Escopo: Todos</option>
            ${BIBLE_SCOPES.map((s) => `<option value="${s.id}" ${scopeFilter === s.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}
          </select>
        </div>
      `;

    const cardsHtml = shown.map(({ mod, prof }) => {
      const langMeta = getLanguageMeta(prof.language);
      const secName = getModuleSecondaryName(mod);
      const isEditing = editingModulePath === mod.path;

      const tags = [];
      tags.push(
        prof.language
          ? `<span class="exg-cap-tag exg-cap-tag--accent">${escapeHtml(langMeta.label)}</span>`
          : '<span class="exg-cap-tag exg-cap-tag--warn">Idioma não definido</span>'
      );

      if (isDict) {
        const profMeta = getDictProfileMeta(prof.profile);
        tags.push(`<span class="exg-cap-tag">${escapeHtml(profMeta.label)}</span>`);
        for (const kId of prof.keys || []) {
          tags.push(`<span class="exg-cap-tag exg-cap-tag--accent">${escapeHtml(getDictKeyMeta(kId).shortLabel)}</span>`);
        }
        if (!(prof.keys || []).length) {
          tags.push('<span class="exg-cap-tag exg-cap-tag--warn">Chaves não definidas</span>');
        }
      } else {
        tags.push(`<span class="exg-cap-tag">${escapeHtml(getBibleScopeMeta(prof.scope).shortLabel)}</span>`);
        for (const fId of prof.features || []) {
          tags.push(`<span class="exg-cap-tag exg-cap-tag--accent">${escapeHtml(getBibleFeatureMeta(fId).shortLabel)}</span>`);
        }
      }

      if (prof.manual) {
        tags.push('<span class="exg-cap-tag">Manual</span>');
      }

      return `
        <article class="exg-mod-card${prof.manual ? ' is-manual' : ''}">
          <div class="exg-mod-card-top">
            <div style="min-width:0;flex:1;">
              <div class="exg-mod-title">${escapeHtml(getModuleDisplayName(mod))}</div>
              ${secName ? `<div class="exg-mod-sub">${escapeHtml(secName)}</div>` : ''}
              <div class="exg-mod-sub" style="opacity:0.78;">${escapeHtml(mod.fileName || '')}</div>
            </div>
          </div>
          <div class="exg-tags-wrap">${tags.join('')}</div>
          <div class="exg-mod-actions">
            <button type="button" class="vs-chip-btn is-active" data-exg-use-mod="${escapeHtml(mod.path)}">Usar na Bancada</button>
            <button type="button" class="vs-chip-btn${isEditing ? ' is-active' : ''}" data-exg-edit-mod="${escapeHtml(mod.path)}">Configurar etiquetas</button>
          </div>
        </article>
      `;
    }).join('');

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Filtrar ${isDict ? 'Dicionários' : 'Bíblias'} (${filtered.length} de ${rawList.length})</span>
          <label class="vs-toggle-label">
            <input type="checkbox" id="exg-cat-only-manual" ${onlyManual ? 'checked' : ''} />
            <span>Só editados manualmente</span>
          </label>
        </div>
        ${filterRowHtml}
      </section>

      ${editingMod ? buildEditorCardHtml(editingMod) : ''}

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Módulos Encontrados (${filtered.length})</span>
          <span style="font-size:12.5px;color:var(--text-muted);">toque em Configurar etiquetas para ajustar</span>
        </div>
        <div class="exg-mod-grid">
          ${cardsHtml || '<div style="padding:14px;color:var(--text-muted);">Nenhum módulo encontrado com estes filtros.</div>'}
        </div>
        ${rem > 0 ? `<button type="button" class="vs-chip-btn is-active" id="exg-cat-more" style="align-self:center;margin-top:6px;">Carregar mais (${rem} restantes)</button>` : ''}
      </section>
    `;
  }

  function renderPrioritiesTab() {
    const dicts = store.getDictionaries();
    const byPath = new Map(dicts.map((d) => [d.path, d]));
    const currentList = getPriorityListForKey(selectedPrioKey).filter((p) => byPath.has(p));

    const compatibleDicts = dicts.filter((d) => {
      const prof = getModuleProfile(d);
      return prof && Array.isArray(prof.keys) && prof.keys.includes(selectedPrioKey) && !currentList.includes(d.path);
    });
    const otherDicts = dicts.filter((d) => !currentList.includes(d.path) && !compatibleDicts.includes(d));

    const selectOptions = [
      ...compatibleDicts.map((d) => `<option value="${escapeHtml(d.path)}">[Compatível] ${escapeHtml(getModuleDisplayName(d))}</option>`),
      ...otherDicts.map((d) => `<option value="${escapeHtml(d.path)}">${escapeHtml(getModuleDisplayName(d))}</option>`)
    ].join('');

    return `
      <section class="vs-card">
        <div class="vs-card-title">Prioridade de Dicionários por Tipo de Chave</div>
        <p style="margin:0;font-size:13.5px;color:var(--text-muted);line-height:1.48;">
          Defina a ordem exata em que os dicionários devem responder quando você tocar em cada tipo de código ou palavra na Bancada Exegética.
        </p>
        <div class="vs-controls-grid">
          <select class="vs-select" id="exg-prio-key-sel" aria-label="Tipo de chave">
            ${PRIORITY_KEY_TYPES.map((k) => `<option value="${k.id}" ${k.id === selectedPrioKey ? 'selected' : ''}>Chave: ${escapeHtml(k.label)}</option>`).join('')}
          </select>
        </div>

        ${selectOptions ? `
          <div class="vs-controls-grid">
            <select class="vs-select" id="exg-prio-add-sel" aria-label="Escolher dicionário para priorizar">
              ${selectOptions}
            </select>
            <button type="button" class="vs-chip-btn is-active" id="exg-prio-add-btn">+ Adicionar à prioridade</button>
          </div>
        ` : ''}
      </section>

      <section class="vs-card">
        <div class="vs-card-title">Ordem Preferencial (${currentList.length})</div>
        ${currentList.length ? `
          <div style="display:flex;flex-direction:column;gap:7px;">
            ${currentList.map((path, idx) => {
              const mod = byPath.get(path);
              const prof = getModuleProfile(mod);
              const lang = prof && prof.language ? getLanguageMeta(prof.language).shortLabel : '';
              return `
                <div class="exg-prio-row">
                  <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                    <span class="exg-prio-rank">${idx + 1}º</span>
                    <div style="min-width:0;">
                      <div class="exg-mod-title">${escapeHtml(getModuleDisplayName(mod))} ${lang ? `<span class="exg-cap-tag">${escapeHtml(lang)}</span>` : ''}</div>
                      <div class="exg-mod-sub">${escapeHtml(mod.fileName || '')}</div>
                    </div>
                  </div>
                  <div class="vs-seg-row">
                    <button type="button" class="vs-chip-btn" data-prio-up="${escapeHtml(path)}" ${idx === 0 ? 'disabled' : ''}>&uarr;</button>
                    <button type="button" class="vs-chip-btn" data-prio-down="${escapeHtml(path)}" ${idx === currentList.length - 1 ? 'disabled' : ''}>&darr;</button>
                    <button type="button" class="vs-chip-btn" data-prio-rm="${escapeHtml(path)}">&times;</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : '<div style="font-size:13.5px;color:var(--text-muted);">Nenhum dicionário fixado para esta chave ainda. Quando vazio, o app ordena automaticamente pelos compatíveis e favoritos.</div>'}
      </section>
    `;
  }

  function renderPresetsTab() {
    const presets = listExegesisPresets();
    const biblesByPath = new Map(store.getBibles().map((b) => [b.path, b]));
    const dictsByPath = new Map(store.getDictionaries().map((d) => [d.path, d]));

    return `
      <section class="vs-card">
        <div class="vs-card-title">Salvar Configuração Atual da Bancada</div>
        <p style="margin:0;font-size:13.5px;color:var(--text-muted);line-height:1.48;">
          Guarda a Bíblia ativa, o dicionário ativo, o filtro de idioma dos dicionários e a disposição da tela (paisagem/retrato e lados) para alternar entre perfis como <em>Exegese AT</em>, <em>Exegese NT</em> ou <em>Estudo em Português</em>.
        </p>
        <div class="vs-controls-grid">
          <input type="text" class="vs-select" id="exg-preset-name" value="${escapeHtml(newPresetName)}" placeholder="Nome do conjunto (ex.: Exegese NT Grego)..." />
          <button type="button" class="vs-chip-btn is-active" id="exg-preset-save-btn">Salvar Conjunto</button>
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-title">Conjuntos Salvos (${presets.length})</div>
        ${presets.length ? `
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${presets.map((pr) => {
              const bMod = pr.biblePath ? biblesByPath.get(pr.biblePath) : null;
              const dNames = (pr.dictPaths || [])
                .map((p) => dictsByPath.get(p))
                .filter(Boolean)
                .map((d) => getModuleDisplayName(d));
              return `
                <article class="exg-mod-card">
                  <div class="exg-mod-card-top">
                    <div>
                      <div class="exg-mod-title">${escapeHtml(pr.name)}</div>
                      <div class="exg-mod-sub">
                        Bíblia: <strong>${escapeHtml(bMod ? getModuleDisplayName(bMod) : 'Ativa')}</strong>
                        ${dNames.length ? ` • Dicionário: <strong>${escapeHtml(dNames.join(', '))}</strong>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="exg-mod-actions">
                    <button type="button" class="vs-chip-btn is-active" data-exg-load-preset="${escapeHtml(pr.id)}">Aplicar na Bancada</button>
                    <button type="button" class="vs-chip-btn" data-exg-del-preset="${escapeHtml(pr.id)}">Remover</button>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        ` : '<div style="font-size:13.5px;color:var(--text-muted);">Nenhum conjunto salvo ainda.</div>'}
      </section>
    `;
  }

  function renderSupportTab() {
    const bibles = store.getBibles();
    const supportCfg = getLinguisticSupportSettings();

    const otBibles = bibles.filter((b) => {
      const p = getModuleProfile(b);
      return !p || p.scope !== 'nt';
    });
    const ntBibles = bibles.filter((b) => {
      const p = getModuleProfile(b);
      return !p || p.scope !== 'ot';
    });

    const formatBibleOpt = (b) => {
      const p = getModuleProfile(b);
      const tags = [];
      if (p && p.features && p.features.includes('strong_h')) tags.push('Strong H');
      if (p && p.features && p.features.includes('strong_g')) tags.push('Strong G');
      if (p && p.features && p.features.includes('morph')) tags.push('Morf.');
      if (p && p.features && p.features.includes('interlinear')) tags.push('Interlinear');
      return `${getModuleDisplayName(b)}${tags.length ? ` [${tags.join(', ')}]` : ''}`;
    };

    return `
      <section class="vs-card">
        <div class="vs-card-title">Bíblias de Apoio Linguístico (Ponte AT / NT)</div>
        <p style="margin:0;font-size:13.5px;color:var(--text-muted);line-height:1.5;">
          Quando você estiver lendo uma Bíblia comum em português sem códigos Strong ou morfologia na Bancada, o inspetor de palavra usa estas Bíblias de apoio para cruzar automaticamente os códigos originais do versículo.
        </p>

        <div class="vs-controls-grid">
          <div style="display:flex;flex-direction:column;gap:5px;">
            <span class="exg-editor-sec-lbl" style="margin:0;">Apoio para Antigo Testamento (AT)</span>
            <select class="vs-select" id="exg-sup-ot">
              <option value="" ${!supportCfg.supportBibleOtPath ? 'selected' : ''}>Automático (melhor Bíblia AT com Strong/Morf.)</option>
              ${otBibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === supportCfg.supportBibleOtPath ? 'selected' : ''}>${escapeHtml(formatBibleOpt(b))}</option>`).join('')}
            </select>
          </div>

          <div style="display:flex;flex-direction:column;gap:5px;">
            <span class="exg-editor-sec-lbl" style="margin:0;">Apoio para Novo Testamento (NT)</span>
            <select class="vs-select" id="exg-sup-nt">
              <option value="" ${!supportCfg.supportBibleNtPath ? 'selected' : ''}>Automático (melhor Bíblia NT com Strong/Morf.)</option>
              ${ntBibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === supportCfg.supportBibleNtPath ? 'selected' : ''}>${escapeHtml(formatBibleOpt(b))}</option>`).join('')}
            </select>
          </div>
        </div>
      </section>
    `;
  }

  function render() {
    if (destroyed || !containerEl) return;
    const bibles = store.getBibles();
    const dicts = store.getDictionaries();
    const allCount = bibles.length + dicts.length;
    const scannedCount = [...bibles, ...dicts].filter((m) => hasScannedProfile(m.path)).length;

    let bodyHtml = '';
    if (subTab === 'bibles') bodyHtml = renderModulesListTab('bible');
    else if (subTab === 'priorities') bodyHtml = renderPrioritiesTab();
    else if (subTab === 'presets') bodyHtml = renderPresetsTab();
    else if (subTab === 'support') bodyHtml = renderSupportTab();
    else bodyHtml = renderModulesListTab('dictionary');

    containerEl.innerHTML = `
      <div class="exg-cat-scroll">
        <section class="vs-card">
          <div class="vs-card-head">
            <div>
              <div class="vs-card-title">Catálogo de Capacidades &amp; Etiquetas</div>
              <div class="exg-mod-sub">${scannedCount} de ${allCount} módulo(s) já perfilados (detecção por amostragem + marcações manuais)</div>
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
            <button type="button" class="vs-chip-btn${subTab === 'dictionaries' ? ' is-active' : ''}" data-exg-cattab="dictionaries">Dicionários (${dicts.length})</button>
            <button type="button" class="vs-chip-btn${subTab === 'bibles' ? ' is-active' : ''}" data-exg-cattab="bibles">Bíblias (${bibles.length})</button>
            <button type="button" class="vs-chip-btn${subTab === 'priorities' ? ' is-active' : ''}" data-exg-cattab="priorities">Prioridades</button>
            <button type="button" class="vs-chip-btn${subTab === 'presets' ? ' is-active' : ''}" data-exg-cattab="presets">Conjuntos Salvos</button>
            <button type="button" class="vs-chip-btn${subTab === 'support' ? ' is-active' : ''}" data-exg-cattab="support">Apoio AT/NT</button>
          </div>
        </section>

        ${bodyHtml}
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
        subTab = btn.getAttribute('data-exg-cattab') || 'dictionaries';
        editingModulePath = '';
        editorDraft = null;
        visibleLimit = PAGE_LIMIT;
        render();
      });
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

    containerEl.querySelector('#exg-cat-lang')?.addEventListener('change', (ev) => {
      langFilter = ev.target.value || 'all';
      visibleLimit = PAGE_LIMIT;
      render();
    });

    containerEl.querySelector('#exg-cat-feat')?.addEventListener('change', (ev) => {
      featureFilter = ev.target.value || 'all';
      visibleLimit = PAGE_LIMIT;
      render();
    });

    containerEl.querySelector('#exg-cat-scope')?.addEventListener('change', (ev) => {
      scopeFilter = ev.target.value || 'all';
      visibleLimit = PAGE_LIMIT;
      render();
    });

    containerEl.querySelector('#exg-cat-key')?.addEventListener('change', (ev) => {
      keyFilter = ev.target.value || 'all';
      visibleLimit = PAGE_LIMIT;
      render();
    });

    containerEl.querySelector('#exg-cat-profile')?.addEventListener('change', (ev) => {
      profileFilter = ev.target.value || 'all';
      visibleLimit = PAGE_LIMIT;
      render();
    });

    containerEl.querySelector('#exg-cat-more')?.addEventListener('click', () => {
      visibleLimit += PAGE_LIMIT;
      render();
    });

    containerEl.querySelectorAll('[data-exg-use-mod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-exg-use-mod') || '';
        if (!path) return;
        if (subTab === 'bibles' && typeof onUseBibleInWorkbench === 'function') {
          onUseBibleInWorkbench(path);
        } else if (subTab === 'dictionaries' && typeof onUseDictInWorkbench === 'function') {
          onUseDictInWorkbench(path);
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
          editorDraft.language = btn.getAttribute('data-ed-lang') || '';
          render();
        });
      });

      containerEl.querySelectorAll('[data-ed-profile]').forEach((btn) => {
        btn.addEventListener('click', () => {
          editorDraft.profile = btn.getAttribute('data-ed-profile') || 'bible_dict';
          render();
        });
      });

      containerEl.querySelectorAll('[data-ed-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
          editorDraft.scope = btn.getAttribute('data-ed-scope') || 'full';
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

    // Eventos de Prioridades
    containerEl.querySelector('#exg-prio-key-sel')?.addEventListener('change', (ev) => {
      selectedPrioKey = ev.target.value || 'strong_h';
      prioAddPath = '';
      render();
    });

    containerEl.querySelector('#exg-prio-add-sel')?.addEventListener('change', (ev) => {
      prioAddPath = ev.target.value || '';
    });

    containerEl.querySelector('#exg-prio-add-btn')?.addEventListener('click', () => {
      const sel = containerEl.querySelector('#exg-prio-add-sel');
      const path = (sel && sel.value) || prioAddPath;
      if (!path) return;
      addPriorityItem(selectedPrioKey, path);
      prioAddPath = '';
      if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
      render();
    });

    containerEl.querySelectorAll('[data-prio-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        movePriorityItem(selectedPrioKey, btn.getAttribute('data-prio-up'), -1);
        if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
        render();
      });
    });

    containerEl.querySelectorAll('[data-prio-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        movePriorityItem(selectedPrioKey, btn.getAttribute('data-prio-down'), 1);
        if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
        render();
      });
    });

    containerEl.querySelectorAll('[data-prio-rm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        removePriorityItem(selectedPrioKey, btn.getAttribute('data-prio-rm'));
        if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
        render();
      });
    });

    // Eventos de Conjuntos Salvos
    containerEl.querySelector('#exg-preset-name')?.addEventListener('input', (ev) => {
      newPresetName = ev.target.value || '';
    });

    containerEl.querySelector('#exg-preset-save-btn')?.addEventListener('click', () => {
      const name = String(newPresetName || '').trim();
      if (!name) {
        eventBus.emit(EVENTS.TOAST, 'Digite um nome para o conjunto de exegese.');
        return;
      }
      const sup = getLinguisticSupportSettings();
      saveExegesisPreset({
        name,
        biblePath: currentWorkbenchState.biblePath || '',
        supportBibleOtPath: sup.supportBibleOtPath,
        supportBibleNtPath: sup.supportBibleNtPath,
        dictPaths: currentWorkbenchState.dictPath ? [currentWorkbenchState.dictPath] : [],
        dictLanguageFilter: currentWorkbenchState.dictLangFilter || 'all',
        layoutMode: currentWorkbenchState.layoutMode || 'auto',
        swapped: Boolean(currentWorkbenchState.swapped)
      });
      newPresetName = '';
      eventBus.emit(EVENTS.TOAST, `Conjunto "${name}" salvo.`);
      render();
    });

    containerEl.querySelectorAll('[data-exg-load-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-exg-load-preset') || '';
        const preset = listExegesisPresets().find((p) => p.id === id);
        if (preset && typeof onApplyPresetInWorkbench === 'function') {
          onApplyPresetInWorkbench(preset);
        }
      });
    });

    containerEl.querySelectorAll('[data-exg-del-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteExegesisPreset(btn.getAttribute('data-exg-del-preset'));
        eventBus.emit(EVENTS.TOAST, 'Conjunto removido.');
        render();
      });
    });

    // Eventos de Apoio Linguístico AT/NT
    containerEl.querySelector('#exg-sup-ot')?.addEventListener('change', (ev) => {
      setLinguisticSupportSettings({ supportBibleOtPath: ev.target.value || '' });
      if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
      eventBus.emit(EVENTS.TOAST, 'Bíblia de apoio do AT atualizada.');
    });

    containerEl.querySelector('#exg-sup-nt')?.addEventListener('change', (ev) => {
      setLinguisticSupportSettings({ supportBibleNtPath: ev.target.value || '' });
      if (typeof onCatalogUpdated === 'function') onCatalogUpdated();
      eventBus.emit(EVENTS.TOAST, 'Bíblia de apoio do NT atualizada.');
    });
  }

  render();

  return () => {
    destroyed = true;
    cancelScan();
  };
}
