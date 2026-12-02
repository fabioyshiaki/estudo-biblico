import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import {
  BIBLE_SCOPE_GROUPS,
  BIBLE_SEARCH_TYPES,
  BIBLE_INTERVAL_TYPES,
  DEFAULT_BIBLE_SEARCH_OPTIONS,
  normalizeBibleSearchOptions
} from '../formats/bible-search.js';
import {
  CMT_TARGET_FIELDS,
  CMT_BLOCK_FILTERS,
  CMT_SEARCH_TYPES,
  DEFAULT_CMT_SEARCH_OPTIONS,
  normalizeCmtSearchOptions
} from '../formats/commentary-search.js';
import {
  DICT_TARGET_FIELDS,
  DICT_SEARCH_TYPES,
  DEFAULT_UNIFIED_DICT_OPTIONS,
  normalizeUnifiedDictOptions
} from '../formats/dictionary-search.js';
import { renderUiIcon } from './ui-icons.js';

export const ALL_MODULES_VALUE = '__ALL_MODULES__';
export const FAV_MODULES_VALUE = '__FAV_MODULES__';

const OPTS_KEY_PREFIX = 'estudo_biblico_unified_search_opts_v1_';
const HIST_KEY_PREFIX = 'estudo_biblico_unified_search_hist_v1_';
const MAX_HISTORY = 16;

export const BIBLE_TARGET_FIELDS = Object.freeze([
  { id: 'text', label: 'Texto bíblico' },
  { id: 'strong', label: 'Strong (H/G)' },
  { id: 'morph', label: 'Morfologia' },
  { id: 'notes', label: 'Notas e títulos' },
  { id: 'redLetter', label: 'Palavras de Jesus' },
  { id: 'all', label: 'Todos os dados' }
]);

export const SEARCH_KINDS = Object.freeze(['bible', 'commentary', 'dictionary']);

export const SEARCH_KIND_META = Object.freeze({
  bible: {
    id: 'bible',
    tabLabel: 'Bíblias',
    singular: 'Bíblia',
    plural: 'Bíblias',
    allLabel: 'Todas as Bíblias',
    favLabel: 'Somente Favoritas',
    iconName: 'bible',
    placeholder: 'Palavra, frase, Strong (H430, G26), -excluir ou regex...',
    unitLabel: 'versículo(s)',
    maxLimit: 100000,
    supportsScope: true,
    supportsInterval: true,
    supportsBlockFilter: false,
    supportsAltWords: false,
    emptyTitle: 'Nenhuma Bíblia instalada',
    emptyDesc: 'Adicione uma pasta ou arquivo .bbl.mybible em Configurações → Fontes.',
    tip: 'Dica: use -palavra para excluir (amor -mundo), aspas para frase exata ("no princípio") ou códigos Strong (H430, G26).'
  },
  commentary: {
    id: 'commentary',
    tabLabel: 'Comentários',
    singular: 'Comentário',
    plural: 'Comentários',
    allLabel: 'Todos os Comentários',
    favLabel: 'Somente Favoritos',
    iconName: 'commentary',
    placeholder: 'Termo nos comentários, Strong (H430, G26), referência ou regex...',
    unitLabel: 'bloco(s)',
    maxLimit: 20000,
    supportsScope: true,
    supportsInterval: false,
    supportsBlockFilter: true,
    supportsAltWords: false,
    emptyTitle: 'Nenhum comentário instalado',
    emptyDesc: 'Adicione uma pasta ou arquivo .cmt.mybible em Configurações → Fontes.',
    tip: 'Dica: filtre por Tipo de bloco (Introduções, Capítulos, Porções ou Versículos) ou busque referências e códigos Strong.'
  },
  dictionary: {
    id: 'dictionary',
    tabLabel: 'Dicionários',
    singular: 'Dicionário',
    plural: 'Dicionários',
    allLabel: 'Todos os Dicionários',
    favLabel: 'Somente Favoritos',
    iconName: 'dictionary',
    placeholder: 'Verbete, parte da palavra, Strong (H430, G976), -excluir ou regex...',
    unitLabel: 'verbete(s)',
    maxLimit: 10000,
    supportsScope: false,
    supportsInterval: false,
    supportsBlockFilter: false,
    supportsAltWords: true,
    emptyTitle: 'Nenhum dicionário instalado',
    emptyDesc: 'Adicione uma pasta ou arquivo .dct.mybible em Configurações → Fontes.',
    tip: 'Dica: escolha "Títulos e texto" para buscar também dentro das definições; ative "Acentos" para diferenciar palavras acentuadas.'
  }
});

export function normalizeSearchKind(rawKind) {
  if (rawKind === 'commentary' || rawKind === 'dictionary') return rawKind;
  return 'bible';
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getDefaultOptionsForKind(kind) {
  const k = normalizeSearchKind(kind);
  if (k === 'commentary') return { ...DEFAULT_CMT_SEARCH_OPTIONS };
  if (k === 'dictionary') return { ...DEFAULT_UNIFIED_DICT_OPTIONS };
  return { ...DEFAULT_BIBLE_SEARCH_OPTIONS };
}

export function normalizeOptionsForKind(kind, raw = {}) {
  const k = normalizeSearchKind(kind);
  if (k === 'commentary') return normalizeCmtSearchOptions(raw);
  if (k === 'dictionary') return normalizeUnifiedDictOptions(raw);
  return normalizeBibleSearchOptions(raw);
}

export function loadUnifiedSearchOptions(kind) {
  const k = normalizeSearchKind(kind);
  try {
    const raw = window.localStorage.getItem(`${OPTS_KEY_PREFIX}${k}`);
    if (!raw) return getDefaultOptionsForKind(k);
    return normalizeOptionsForKind(k, JSON.parse(raw));
  } catch (err) {
    return getDefaultOptionsForKind(k);
  }
}

export function saveUnifiedSearchOptions(kind, opts) {
  const k = normalizeSearchKind(kind);
  const normalized = normalizeOptionsForKind(k, opts);
  try {
    window.localStorage.setItem(`${OPTS_KEY_PREFIX}${k}`, JSON.stringify(normalized));
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
  return normalized;
}

export function loadUnifiedHistory(kind) {
  const k = normalizeSearchKind(kind);
  try {
    const raw = window.localStorage.getItem(`${HIST_KEY_PREFIX}${k}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((s) => typeof s === 'string' && s.trim()).slice(0, MAX_HISTORY);
      }
    }
    if (k === 'bible') {
      const legacy = window.localStorage.getItem('estudo_biblico_bible_search_hist_v1');
      if (legacy) {
        const parsedLegacy = JSON.parse(legacy);
        if (Array.isArray(parsedLegacy)) {
          return parsedLegacy.filter((s) => typeof s === 'string' && s.trim()).slice(0, MAX_HISTORY);
        }
      }
    }
    return [];
  } catch (err) {
    return [];
  }
}

export function pushUnifiedHistory(kind, term) {
  const k = normalizeSearchKind(kind);
  const clean = String(term || '').trim();
  if (!clean) return loadUnifiedHistory(k);

  const prev = loadUnifiedHistory(k);
  const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_HISTORY);
  try {
    window.localStorage.setItem(`${HIST_KEY_PREFIX}${k}`, JSON.stringify(next));
  } catch (err) {
    // Ignora erro
  }
  return next;
}

export function clearUnifiedHistory(kind) {
  const k = normalizeSearchKind(kind);
  try {
    window.localStorage.removeItem(`${HIST_KEY_PREFIX}${k}`);
  } catch (err) {
    // Ignora erro
  }
  return [];
}

export function getModulesForKind(kind) {
  const k = normalizeSearchKind(kind);
  if (k === 'commentary') return store.getCommentaries();
  if (k === 'dictionary') return store.getDictionaries();
  return store.getBibles();
}

export function getActiveModuleForKind(kind) {
  const k = normalizeSearchKind(kind);
  if (k === 'commentary') return store.getActiveCommentary();
  if (k === 'dictionary') return store.getActiveDictionary();
  return store.getActiveBible();
}

export function getPreferredLabelForModule(mod, fallback = '') {
  if (!mod) return fallback;
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || fallback)
    : (mod.abbr || mod.title || mod.fileName || fallback);
}

export function getModuleSelectOptionLabel(mod, fallback = '') {
  if (!mod) return fallback;
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  const primary = getPreferredLabelForModule(mod, fallback);
  const secondary = sortBy === 'title' ? (mod.abbr || '') : (mod.title || '');
  return secondary && secondary !== primary ? `${primary} — ${secondary}` : primary;
}

export function syncScopeBooks(opts, currentBook) {
  if (!opts || typeof opts !== 'object') return opts;
  if (!('scope' in opts)) return opts;
  if (opts.scope === 'custom') return opts;
  if (opts.scope === 'currentBook' || opts.scope === 'currentChapter') {
    const b = Number(currentBook) >= 1 && Number(currentBook) <= 66 ? Number(currentBook) : 1;
    return { ...opts, fromBook: b, toBook: b };
  }
  const grp = BIBLE_SCOPE_GROUPS[opts.scope] || BIBLE_SCOPE_GROUPS.all;
  return {
    ...opts,
    fromBook: grp.minBook || 1,
    toBook: grp.maxBook || 66
  };
}

export function buildBookOptionsHtml(selectedId) {
  const parts = [];
  for (let id = 1; id <= 66; id++) {
    parts.push(`<option value="${id}"${id === selectedId ? ' selected' : ''}>${escapeHtml(getBookName(id))}</option>`);
  }
  return parts.join('');
}

export function getHeaderTitleForSearch(kind, targetVal, modules, activeMod) {
  const k = normalizeSearchKind(kind);
  const meta = SEARCH_KIND_META[k];
  if (!Array.isArray(modules) || !modules.length) {
    return meta.tabLabel;
  }
  if (targetVal === ALL_MODULES_VALUE) {
    return meta.allLabel;
  }
  if (targetVal === FAV_MODULES_VALUE) {
    return `${meta.plural} (Favoritos)`;
  }
  const chosen = modules.find((m) => m.path === targetVal) || activeMod;
  return chosen
    ? getPreferredLabelForModule(chosen, meta.singular)
    : meta.tabLabel;
}

export function getActiveFilterSummaryTags(kind, opts) {
  const k = normalizeSearchKind(kind);
  const tags = [];

  if (k === 'bible') {
    const tf = BIBLE_TARGET_FIELDS.find((f) => f.id === opts.targetField);
    if (opts.targetField !== 'text' && tf) tags.push(tf.label);
    if (opts.scope === 'custom') {
      tags.push(`${getBookName(opts.fromBook)}–${getBookName(opts.toBook)}`);
    } else if (opts.scope !== 'all') {
      const grp = BIBLE_SCOPE_GROUPS[opts.scope];
      if (grp) tags.push(grp.label);
    }
    if (opts.searchType !== 'standard') {
      const st = BIBLE_SEARCH_TYPES[opts.searchType];
      if (st) tags.push(st.label);
    }
    if (opts.intervalType !== 'verse') {
      const it = BIBLE_INTERVAL_TYPES[opts.intervalType];
      if (it) tags.push(`Intervalo: ${it.label}`);
    }
  } else if (k === 'commentary') {
    const tf = CMT_TARGET_FIELDS.find((f) => f.id === opts.targetField);
    if (opts.targetField !== 'text' && tf) tags.push(tf.label);
    if (opts.scope === 'custom') {
      tags.push(`${getBookName(opts.fromBook)}–${getBookName(opts.toBook)}`);
    } else if (opts.scope !== 'all') {
      const grp = BIBLE_SCOPE_GROUPS[opts.scope];
      if (grp) tags.push(grp.label);
    }
    if (opts.searchType !== 'standard') {
      const st = CMT_SEARCH_TYPES[opts.searchType];
      if (st) tags.push(st.label);
    }
    if (opts.blockFilter !== 'all') {
      const bf = CMT_BLOCK_FILTERS[opts.blockFilter];
      if (bf) tags.push(bf.label);
    }
  } else {
    const tf = DICT_TARGET_FIELDS.find((f) => f.id === opts.targetField);
    if (opts.targetField !== 'word_alt' && tf) tags.push(tf.label);
    if (opts.searchType !== 'contains') {
      const st = DICT_SEARCH_TYPES[opts.searchType];
      if (st) tags.push(st.label);
    }
    if (opts.searchAltWords === false) tags.push('Sem sinônimos');
  }

  if (opts.useRegex) tags.push('Regexp');
  if (opts.accentSensitive) tags.push('Acentos');
  if (opts.caseSensitive) tags.push('Aa');

  return tags;
}

export function buildKindTabsHtml(activeKind) {
  const counts = {
    bible: store.getBibles().length,
    commentary: store.getCommentaries().length,
    dictionary: store.getDictionaries().length
  };

  return SEARCH_KINDS.map((k) => {
    const meta = SEARCH_KIND_META[k];
    const isActive = k === activeKind;
    const cntHtml = counts[k] > 0
      ? `<span class="ms-kind-tab-count">(${counts[k]})</span>`
      : '';
    return (
      `<button type="button" class="ms-kind-tab ms-kind-tab--${k}${isActive ? ' is-active' : ''}" data-ms-kind="${k}" role="tab" aria-selected="${isActive ? 'true' : 'false'}">` +
        `<span class="ms-kind-ic">${renderUiIcon(meta.iconName, { size: 16 })}</span>` +
        `<span>${escapeHtml(meta.tabLabel)}</span>` +
        cntHtml +
      '</button>'
    );
  }).join('');
}

export function buildUnifiedFiltersHtml({ kind, modules, targetVal, opts }) {
  const k = normalizeSearchKind(kind);
  const meta = SEARCH_KIND_META[k];
  const list = Array.isArray(modules) ? modules : [];
  const favCount = list.filter((m) => m.isFavorite).length;

  const moduleOptionsHtml = [
    ...list.map((m) => {
      const label = getModuleSelectOptionLabel(m, meta.singular);
      return `<option value="${escapeHtml(m.path)}"${targetVal === m.path ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }),
    `<option value="${ALL_MODULES_VALUE}"${targetVal === ALL_MODULES_VALUE ? ' selected' : ''}>${escapeHtml(meta.allLabel)} (${list.length})</option>`,
    `<option value="${FAV_MODULES_VALUE}"${targetVal === FAV_MODULES_VALUE ? ' selected' : ''}>${escapeHtml(meta.favLabel)} (${favCount})</option>`
  ].join('');

  const targetList = k === 'commentary'
    ? CMT_TARGET_FIELDS
    : (k === 'dictionary' ? DICT_TARGET_FIELDS : BIBLE_TARGET_FIELDS);
  const targetOptionsHtml = targetList.map((t) => (
    `<option value="${t.id}"${opts.targetField === t.id ? ' selected' : ''}>${escapeHtml(t.label)}</option>`
  )).join('');

  const typeMap = k === 'commentary'
    ? CMT_SEARCH_TYPES
    : (k === 'dictionary' ? DICT_SEARCH_TYPES : BIBLE_SEARCH_TYPES);
  const typeOptionsHtml = Object.values(typeMap).map((t) => (
    `<option value="${t.id}"${opts.searchType === t.id ? ' selected' : ''}>${escapeHtml(t.label)}</option>`
  )).join('');

  const fields = [];

  fields.push(`
    <label class="ms-field-group ms-field-group--wide">
      <span class="ms-field-label">${escapeHtml(meta.singular)}</span>
      <span class="ms-select-wrap">
        <select class="ms-select" id="ms-sel-module" aria-label="Selecionar ${escapeHtml(meta.singular)}">
          ${moduleOptionsHtml}
        </select>
      </span>
    </label>
  `);

  fields.push(`
    <label class="ms-field-group">
      <span class="ms-field-label">Onde buscar</span>
      <span class="ms-select-wrap">
        <select class="ms-select" id="ms-sel-target" aria-label="Camada de pesquisa">
          ${targetOptionsHtml}
        </select>
      </span>
    </label>
  `);

  fields.push(`
    <label class="ms-field-group">
      <span class="ms-field-label">Tipo de busca</span>
      <span class="ms-select-wrap">
        <select class="ms-select" id="ms-sel-type" aria-label="Tipo de pesquisa">
          ${typeOptionsHtml}
        </select>
      </span>
    </label>
  `);

  if (meta.supportsScope) {
    const scopeOptionsHtml = Object.values(BIBLE_SCOPE_GROUPS).map((g) => (
      `<option value="${g.id}"${opts.scope === g.id ? ' selected' : ''}>${escapeHtml(g.label)}</option>`
    )).join('');

    fields.push(`
      <label class="ms-field-group">
        <span class="ms-field-label">Escopo</span>
        <span class="ms-select-wrap">
          <select class="ms-select" id="ms-sel-scope" aria-label="Intervalo de livros">
            ${scopeOptionsHtml}
          </select>
        </span>
      </label>
    `);

    fields.push(`
      <label class="ms-field-group">
        <span class="ms-field-label">De</span>
        <span class="ms-select-wrap">
          <select class="ms-select" id="ms-sel-from" aria-label="Livro inicial">
            ${buildBookOptionsHtml(opts.fromBook)}
          </select>
        </span>
      </label>
    `);

    fields.push(`
      <label class="ms-field-group">
        <span class="ms-field-label">Até</span>
        <span class="ms-select-wrap">
          <select class="ms-select" id="ms-sel-to" aria-label="Livro final">
            ${buildBookOptionsHtml(opts.toBook)}
          </select>
        </span>
      </label>
    `);
  }

  if (meta.supportsInterval) {
    const intervalOptionsHtml = Object.values(BIBLE_INTERVAL_TYPES).map((it) => (
      `<option value="${it.id}"${opts.intervalType === it.id ? ' selected' : ''}>${escapeHtml(it.label)}</option>`
    )).join('');

    fields.push(`
      <label class="ms-field-group">
        <span class="ms-field-label">Agrupar por</span>
        <span class="ms-select-wrap">
          <select class="ms-select" id="ms-sel-interval" aria-label="Tipo de intervalo">
            ${intervalOptionsHtml}
          </select>
        </span>
      </label>
    `);
  }

  if (meta.supportsBlockFilter) {
    const blockOptionsHtml = Object.values(CMT_BLOCK_FILTERS).map((bf) => (
      `<option value="${bf.id}"${opts.blockFilter === bf.id ? ' selected' : ''}>${escapeHtml(bf.label)}</option>`
    )).join('');

    fields.push(`
      <label class="ms-field-group">
        <span class="ms-field-label">Tipo de bloco</span>
        <span class="ms-select-wrap">
          <select class="ms-select" id="ms-sel-block" aria-label="Tipo de bloco de comentário">
            ${blockOptionsHtml}
          </select>
        </span>
      </label>
    `);
  }

  fields.push(`
    <label class="ms-field-group ms-field-group--compact">
      <span class="ms-field-label">Limite</span>
      <input
        type="number"
        class="ms-limit-input"
        id="ms-input-limit"
        min="1"
        max="${meta.maxLimit}"
        inputmode="numeric"
        value="${escapeHtml(opts.limit)}"
        aria-label="Limite de resultados"
      />
    </label>
  `);

  const showAltCheck = meta.supportsAltWords &&
    (opts.targetField === 'word_alt' || opts.targetField === 'word_body' || opts.targetField === 'raw');

  return `
    <div class="ms-filter-grid">
      ${fields.join('')}
    </div>
    <div class="ms-checks-row">
      <label class="ms-check-label">
        <input type="checkbox" id="ms-chk-accent" ${opts.accentSensitive ? 'checked' : ''} />
        <span>Diferenciar acentos</span>
      </label>
      <label class="ms-check-label">
        <input type="checkbox" id="ms-chk-case" ${opts.caseSensitive ? 'checked' : ''} />
        <span>Maiúsculas / minúsculas (Aa)</span>
      </label>
      <label class="ms-check-label">
        <input type="checkbox" id="ms-chk-regex" ${opts.useRegex ? 'checked' : ''} />
        <span>Expressão regular (Regexp)</span>
      </label>
      ${showAltCheck ? `
        <label class="ms-check-label">
          <input type="checkbox" id="ms-chk-alt" ${opts.searchAltWords !== false ? 'checked' : ''} />
          <span>Incluir sinônimos</span>
        </label>
      ` : ''}
    </div>
    <div class="ms-filter-tip">${escapeHtml(meta.tip)}</div>
  `;
}
