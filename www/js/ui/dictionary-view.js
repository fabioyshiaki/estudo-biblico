import { store } from '../core/store.js';
import { parseBibleReference } from '../core/bible-refs.js';
import {
  getModuleProfile,
  getPreferredDictionaryPathsForLookup
} from '../core/module-capabilities.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  myswordDictionaryAdapter,
  normalizeLookupTerm,
  normalizeDictSearchOptions
} from '../formats/mysword-dictionary.js';
import { lookupExactAcrossDictionaries } from '../formats/dictionary-lookup.js';
import {
  lookupFsInModule,
  normalizeFsCode,
  extractFsCodeFromElement,
  getFileNameFromPath
} from '../formats/fs-internal-lookup.js';
import {
  isUgntMorphCode,
  isBhsMorphCode,
  isAnyMorphCode,
  expandMorphologyLookupCandidates,
  buildUgntMorphFallbackHtml
} from '../formats/morph-mapper.js';
import {
  WIKIPEDIA_DICT_PATH,
  isWikipediaModule,
  searchWikipediaPt,
  fetchWikipediaArticlePt,
  getWikipediaRecentTitles,
  getWikipediaNavigationList,
  ensureWikipediaArticleStyles
} from '../formats/wikipedia-service.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';
import { ensureCompanionStyles } from '../formats/companion-dicts.js';
import { openModalShell, closeModal } from './nav-modal.js';
import { appLogger } from '../core/logger.js';
import { sanitizeHtmlAllowlist } from './word-editor/word-engine.js';

const LOADING_DEBOUNCE_MS = 160;
const TERMS_PAGE_SIZE = 80;
const TERMS_PRE_CONTEXT = 25;
const WIKI_PAGE_SIZE = 25;

let callbacks = {
  onOpenSources: () => {},
  onOpenLogs: () => {},
  onOpenFootnote: () => {},
  onToast: () => {},
  onStateMetaChange: () => {},
  onNavigateBible: () => {}
};

let modulesList = [];
let activeModulePath = '';
let currentEntry = null;
let currentQuery = '';
let currentFilterTerm = '';
let currentSearchOptions = normalizeDictSearchOptions();
let entryHistory = [];
let renderSeq = 0;
let imageRenderSeq = 0;
let loadingTimer = null;
let readerEventsBound = false;

let selectionBarEl = null;
let selectionHandlers = {
  onLookup: null,
  onLookupAll: null
};
let currentSelectedText = '';

function clearPendingLoadingTimer() {
  if (loadingTimer !== null) {
    window.clearTimeout(loadingTimer);
    loadingTimer = null;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function getModuleOriginLabel(mod, fallbackPath = '') {
  if (isWikipediaModule(mod) || isWikipediaModule(fallbackPath)) {
    return (mod && (mod.abbr || mod.title)) || 'Wikipédia';
  }
  if (mod) {
    return mod.abbr || mod.title || mod.sourceFileName || mod.fileName || getFileNameFromPath(mod.path) || '';
  }
  return getFileNameFromPath(fallbackPath);
}

function getActiveModule() {
  if (!modulesList.length) return null;
  if (activeModulePath) {
    const found = modulesList.find((m) => m.path === activeModulePath);
    if (found) return found;
  }
  const stored = store.getActiveDictionary();
  if (stored) {
    const foundStored = modulesList.find((m) => m.path === stored.path);
    if (foundStored) return foundStored;
  }
  return modulesList[0];
}

function isInternalDictModule(mod) {
  if (!mod || isWikipediaModule(mod) || mod.isVirtualDictionary) return false;
  return Boolean(mod.isInternalDictionary || mod.resourceKind !== 'dictionary');
}

function isStrongDictionaryModule(mod) {
  if (!mod || isWikipediaModule(mod)) return false;
  if (mod.hasStrongs) return true;
  const prof = getModuleProfile(mod);
  if (prof && Array.isArray(prof.keys) && prof.keys.includes('strong')) {
    return true;
  }
  const hay = String(
    `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''} ${mod.description || ''}`
  )
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /\bstrongs?\b|\bsec\b/.test(hay);
}

function emitMetaChange() {
  const active = getActiveModule();
  const isWiki = isWikipediaModule(active);
  const entryWord = currentEntry
    ? currentEntry.word
    : (currentQuery || (isWiki ? 'Pesquisar' : ''));

  callbacks.onStateMetaChange({
    activeModule: active || null,
    activeModulePath: active ? active.path : '',
    entryWord,
    query: currentQuery,
    filterTerm: currentFilterTerm,
    searchOptions: { ...currentSearchOptions },
    currentEntry
  });
}

function ensureDictTermsModalStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('dct-terms-modal-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'dct-terms-modal-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .dct-terms-wrap {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .dct-terms-input-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
    }
    .dct-terms-input {
      width: 100%;
      height: 38px !important;
      min-height: 38px !important;
      max-height: 38px !important;
      padding: 0 12px !important;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 14px;
      font-weight: 500;
      line-height: 1.2;
      outline: none;
      box-sizing: border-box;
      flex: 1 1 auto;
    }
    .dct-terms-input:focus {
      border-color: var(--accent);
      background: var(--bg-surface);
    }
    .dct-terms-search-btn {
      height: 38px;
      min-height: 38px;
      padding: 0 14px;
      border-radius: 9px;
      border: 1px solid var(--accent);
      background: var(--accent);
      color: var(--accent-text, #ffffff);
      font-family: var(--font-ui);
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
      flex: 0 0 auto;
      white-space: nowrap;
      -webkit-tap-highlight-color: transparent;
    }
    .dct-terms-search-btn:active {
      opacity: 0.86;
    }
    .dct-terms-meta {
      font-family: var(--font-ui);
      font-size: 12px;
      color: var(--text-muted);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex: 0 0 auto;
    }
    .dct-terms-list {
      position: relative;
      height: min(58dvh, 480px);
      overflow-y: auto;
      overflow-x: hidden;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
    }
    .dct-terms-item {
      width: 100%;
      min-height: 41px;
      padding: 8px 13px;
      border: 0;
      border-bottom: 1px solid var(--border);
      background: transparent;
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 14.2px;
      font-weight: 450;
      line-height: 1.3;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }
    .dct-terms-item:last-child {
      border-bottom: 0;
    }
    .dct-terms-item:active {
      background: var(--accent-soft);
    }
    .dct-terms-item.is-active {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 700;
    }
    .dct-terms-item--wiki {
      align-items: flex-start;
      padding: 10px 13px;
    }
    .dct-terms-item-col {
      display: flex;
      flex-direction: column;
      gap: 3px;
      flex: 1 1 auto;
      min-width: 0;
    }
    .dct-terms-item-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1 1 auto;
      min-width: 0;
    }
    .dct-terms-item-sub {
      font-size: 12px;
      font-weight: 400;
      color: var(--text-muted);
      line-height: 1.38;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      white-space: normal;
    }
    .dct-terms-item-badge {
      font-size: 11px;
      font-weight: 700;
      color: var(--accent);
      flex-shrink: 0;
    }
    .dct-terms-status {
      padding: 12px 14px;
      text-align: center;
      font-family: var(--font-ui);
      font-size: 12.5px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
  `;
}

function openImageLightbox(src, altText) {
  if (typeof document === 'undefined' || !src) return;

  const existing = document.getElementById('dct-lightbox');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'dct-lightbox';
  overlay.className = 'dct-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', altText || 'Imagem ampliada');

  const img = document.createElement('img');
  img.src = src;
  img.alt = altText || '';
  overlay.appendChild(img);

  const close = () => {
    overlay.remove();
    window.removeEventListener('keydown', onKey);
  };

  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };

  overlay.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

function showImageErrorHint(picEl, rawSrc, reason) {
  if (!picEl) return;
  picEl.innerHTML =
    '<figcaption class="dct-info" style="margin:4px 6px;text-align:left;">' +
      `Imagem não carregada (${escapeHtml(rawSrc)}): ${escapeHtml(reason || 'erro desconhecido')}` +
    '</figcaption>';
}

async function hydrateDictionaryImages(rootEl, modulePath, entry, seq) {
  if (!rootEl || !modulePath) return;
  const imgs = Array.from(rootEl.querySelectorAll('img[data-dct-img-src]'));
  if (!imgs.length) return;

  const modName = getFileNameFromPath(modulePath) || modulePath;
  const contextRaw = (entry && (entry.raw || entry.html)) || '';

  for (const img of imgs) {
    if (seq !== imageRenderSeq) return;
    const rawSrc = img.getAttribute('data-dct-img-src') || '';
    const fallbackUrl = img.getAttribute('data-dct-img-fallback') || '';
    const picEl = img.closest('.dct-pic');

    try {
      const res = await resolveDictionaryImageUrl(modulePath, rawSrc, {
        contextRaw,
        fallbackUrl
      });
      if (seq !== imageRenderSeq) return;

      const resolvedUrl = typeof res === 'string'
        ? res
        : (res && res.url ? res.url : '');
      const errReason = res && typeof res === 'object' && res.error
        ? res.error
        : 'não encontrada';

      if (!resolvedUrl) {
        img.classList.remove('is-loading');
        appLogger.warn('DICT_IMG', `Imagem não carregada (${rawSrc}) em ${modName}: ${errReason}`, {
          module: modName,
          src: rawSrc,
          fallbackUrl
        });
        showImageErrorHint(picEl, rawSrc, errReason);
        continue;
      }

      img.onload = () => img.classList.remove('is-loading');
      img.onerror = () => {
        img.classList.remove('is-loading');
        showImageErrorHint(picEl, rawSrc, 'falha ao decodificar no WebView');
      };
      img.src = resolvedUrl;
      if (img.complete && img.naturalWidth > 0) {
        img.classList.remove('is-loading');
      }
    } catch (err) {
      if (seq !== imageRenderSeq) return;
      const reason = err && err.message ? err.message : 'erro inesperado';
      img.classList.remove('is-loading');
      appLogger.error('DICT_IMG', `Exceção ao carregar imagem (${rawSrc}) em ${modName}: ${reason}`, err);
      showImageErrorHint(picEl, rawSrc, reason);
    }
  }
}

function renderEmpty({
  title,
  message,
  showSourcesButton = true,
  primaryButtonLabel = '',
  onPrimaryButton = null
}) {
  clearPendingLoadingTimer();
  const container = document.getElementById('reader-content');
  if (!container) return;
  container.classList.remove('has-interlinear');

  let actionHtml = '';
  if (primaryButtonLabel && typeof onPrimaryButton === 'function') {
    actionHtml = `<div class="empty-state-actions"><button type="button" class="primary-btn" id="dict-empty-custom-btn">${escapeHtml(primaryButtonLabel)}</button></div>`;
  } else if (showSourcesButton) {
    actionHtml = '<div class="empty-state-actions"><button type="button" class="primary-btn" id="dict-empty-sources">Abrir Configurações e Fontes</button></div>';
  }

  container.innerHTML = `
    <div class="empty-state">
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(message)}</p>
      ${actionHtml}
    </div>
  `;

  if (primaryButtonLabel && typeof onPrimaryButton === 'function') {
    container.querySelector('#dict-empty-custom-btn')?.addEventListener('click', onPrimaryButton);
  } else if (showSourcesButton) {
    container.querySelector('#dict-empty-sources')?.addEventListener('click', () => {
      callbacks.onOpenSources();
    });
  }
}

function formatFsFallbackHtml(fsCode, sourceModulePath) {
  const modName = getFileNameFromPath(sourceModulePath) || 'módulo atual';
  return `
    <p><strong>Código de estudo:</strong> ${escapeHtml(fsCode)}</p>
    <p>Este código figura no texto do módulo (<strong>${escapeHtml(modName)}</strong>) e não possui verbete completo na tabela <code>dictionary</code> interna nem nos dicionários carregados.</p>
  `;
}

// HTML de dicionário interno é conteúdo de módulo não confiável:
// entra cru aqui e é sanitizado por allowlist na renderização
// (renderEntry), mantendo negrito/itálico/links de referência.
function mapInternalRow(row, modulePath, fallbackWord = '') {
  if (!row) return null;
  const word = String(row.word || row.WORD || fallbackWord).trim();
  const html = String(row.data || row.DATA || row.content || row.html || '').trim();
  if (!word && !html) return null;
  return {
    word: word || fallbackWord,
    html,
    raw: html,
    modulePath,
    sourceFileName: getFileNameFromPath(modulePath)
  };
}

// UPPER()/COLLATE NOCASE do SQLite só dobram ASCII: UPPER('Jerusalém')
// vira 'JERUSALéM', que nunca casa com 'JERUSALÉM' buscado. A busca
// tolerante usa padrão LIKE com '_' nas vogais/acentos e confere o
// verbete dobrado (sem acento, minúsculo) no JS.
function foldDictWord(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Expressão SQL que dobra acentos latinos para ASCII: UPPER() e
// COLLATE NOCASE do SQLite só dobram ASCII, então buscar
// "jerusalem" (ou "Jerusalém") nunca casava com "Jerusalém"
// gravado. Dobrando os dois lados, a busca do modal de termos
// internos ignora acento e caixa, com paginação/contagem exatas.
const DICT_FOLD_PAIRS = [
  ['á', 'a'], ['à', 'a'], ['â', 'a'], ['ã', 'a'], ['ä', 'a'],
  ['é', 'e'], ['è', 'e'], ['ê', 'e'], ['ë', 'e'],
  ['í', 'i'], ['ì', 'i'], ['î', 'i'], ['ï', 'i'],
  ['ó', 'o'], ['ò', 'o'], ['ô', 'o'], ['õ', 'o'], ['ö', 'o'],
  ['ú', 'u'], ['ù', 'u'], ['û', 'u'], ['ü', 'u'],
  ['ç', 'c'], ['ñ', 'n'], ['ý', 'y'], ['ÿ', 'y']
];
function dictFoldSqlChunk(columnSql, pairs) {
  let expr = columnSql;
  for (const [from, to] of pairs) {
    expr = `REPLACE(REPLACE(${expr}, '${from}', '${to}'), '${from.toUpperCase()}', '${to.toUpperCase()}')`;
  }
  return expr;
}
// Dobra em 3 camadas de subconsulta (9 pares por camada): aninhar
// os 27 pares numa expressão só estoura a pilha do parser do
// SQLite ("parser stack overflow", conferido em teste local).
function dictFoldedTermsSource() {
  const chunks = [
    DICT_FOLD_PAIRS.slice(0, 9),
    DICT_FOLD_PAIRS.slice(9, 18),
    DICT_FOLD_PAIRS.slice(18)
  ];
  const inner = 'SELECT rowid AS __rid, word, '
    + dictFoldSqlChunk('TRIM(word)', chunks[0]) + ' AS __fw '
    + 'FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> ""';
  const mid = 'SELECT __rid, word, '
    + dictFoldSqlChunk('__fw', chunks[1]) + ' AS __fw FROM (' + inner + ')';
  return {
    fromSql: '(' + mid + ')',
    foldedWord: 'UPPER(' + dictFoldSqlChunk('__fw', chunks[2]) + ')'
  };
}
function dictFoldedLikeParam(term) {
  return foldDictWord(term).replace(/[%_\\]/g, '\\$&').toUpperCase();
}

function dictLikePattern(term) {
  return Array.from(foldDictWord(term)).map((ch) => {
    if (/[aeiou]/.test(ch)) return '_';
    if (ch === '%' || ch === '_' || ch === '\\') return `\\${ch}`;
    return ch;
  }).join('');
}

async function queryInternalFoldedEntries(modulePath, term) {
  const pattern = dictLikePattern(term);
  if (!pattern.replace(/_/g, '').trim()) return [];
  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    "SELECT word, data FROM dictionary WHERE TRIM(word) LIKE ? ESCAPE '\\' " +
      'ORDER BY LENGTH(word) ASC, word ASC LIMIT 300',
    [pattern]
  ));
  const folded = foldDictWord(term);
  return rows
    .map((row) => ({ row, foldedWord: foldDictWord(row.word || row.WORD) }))
    .filter((item) => item.foldedWord === folded || item.foldedWord.startsWith(folded))
    .sort((a, b) => {
      const rank = (item) => {
        if (item.foldedWord !== folded) return 2;
        const word = String(item.row.word || item.row.WORD || '').trim();
        return word.toLowerCase() === String(term).trim().toLowerCase() ? 0 : 1;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.foldedWord.length - b.foldedWord.length;
    })
    .map((item) => item.row);
}

async function queryInternalExactEntry(modulePath, exactWord) {
  const raw = String(exactWord || '');
  if (!raw.trim()) return null;

  let rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT word, data FROM dictionary WHERE word = ? LIMIT 1',
    [raw]
  ));
  if (!rows.length) {
    rows = extractRows(await nativeBridge.queryModule(
      modulePath,
      'SELECT word, data FROM dictionary WHERE TRIM(word) = ? COLLATE NOCASE LIMIT 1',
      [raw.trim()]
    ));
  }
  if (!rows.length) {
    const foldedRows = await queryInternalFoldedEntries(modulePath, raw.trim());
    const exact = foldedRows.find(
      (row) => foldDictWord(row.word || row.WORD) === foldDictWord(raw)
    );
    rows = exact ? [exact] : [];
  }
  return rows.length > 0 ? mapInternalRow(rows[0], modulePath, raw.trim()) : null;
}

async function queryInternalEntryByRowId(modulePath, rowId) {
  const rid = Math.trunc(Number(rowId) || 0);
  if (!rid) return null;
  const rows = extractRows(await nativeBridge.queryModule(
    modulePath,
    'SELECT word, data FROM dictionary WHERE rowid = ? LIMIT 1',
    [rid]
  ));
  return rows.length > 0 ? mapInternalRow(rows[0], modulePath) : null;
}

async function queryInternalEntry(modulePath, rawWord, delta = 0) {
  const cleanWord = String(rawWord || '').trim();

  if (delta !== 0) {
    if (!cleanWord) {
      const sqlFirst = 'SELECT word, data FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
      const rowsFirst = extractRows(await nativeBridge.queryModule(modulePath, sqlFirst, []));
      return rowsFirst.length > 0 ? mapInternalRow(rowsFirst[0], modulePath) : null;
    }

    const curWord = cleanWord.toUpperCase();
    const sql = delta > 0
      ? 'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) > ? ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1'
      : 'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) < ? ORDER BY UPPER(TRIM(word)) DESC, word DESC LIMIT 1';
    const rows = extractRows(await nativeBridge.queryModule(modulePath, sql, [curWord]));
    return rows.length > 0 ? mapInternalRow(rows[0], modulePath) : null;
  }

  if (!cleanWord) {
    const sqlFirst = 'SELECT word, data FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
    const rowsFirst = extractRows(await nativeBridge.queryModule(modulePath, sqlFirst, []));
    return rowsFirst.length > 0 ? mapInternalRow(rowsFirst[0], modulePath) : null;
  }

  const upperWord = cleanWord.toUpperCase();
  const sql =
    'SELECT word, data FROM dictionary ' +
    'WHERE UPPER(TRIM(word)) = ? OR UPPER(TRIM(word)) LIKE ? ' +
    'ORDER BY CASE WHEN UPPER(TRIM(word)) = ? THEN 0 ELSE 1 END, LENGTH(word) ASC, UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
  const params = [upperWord, `${upperWord}%`, upperWord];
  let rows = extractRows(await nativeBridge.queryModule(modulePath, sql, params));
  // Sem acerto exato dobrado, o LIKE acima pode ter trazido prefixo
  // errado ou nada (acento maiúsculo): tenta a busca tolerante.
  const foldedClean = foldDictWord(cleanWord);
  const exactRow = rows.find(
    (row) => foldDictWord(row.word || row.WORD) === foldedClean
  );
  if (!exactRow) {
    const foldedRows = await queryInternalFoldedEntries(modulePath, cleanWord);
    if (foldedRows.length) rows = foldedRows;
  } else {
    rows = [exactRow];
  }
  return rows.length > 0 ? mapInternalRow(rows[0], modulePath, cleanWord) : null;
}

async function tryLookupInSingleModule(modObj, term, { isMorph, isStrong, lookupOpts, seq }) {
  if (!modObj || !modObj.path) return null;

  if (isWikipediaModule(modObj)) {
    try {
      const article = await fetchWikipediaArticlePt(term);
      if (seq !== renderSeq) return null;
      return article;
    } catch (err) {
      appLogger.warn('WIKI_ENTRY', `Falha ao abrir "${term}" na Wikipédia`, err);
      return null;
    }
  }

  if (isInternalDictModule(modObj)) {
    try {
      const hit = await queryInternalEntry(modObj.path, term, 0);
      if (seq !== renderSeq) return null;
      return hit;
    } catch (err) {
      appLogger.warn('DICT_ENTRY', `Falha ao abrir "${term}" no dicionário interno`, err);
      return null;
    }
  }

  const directTerms = isMorph ? expandMorphologyLookupCandidates(term) : [term];
  const strongMod = isStrongDictionaryModule(modObj);
  for (const candidateTerm of directTerms) {
    if (seq !== renderSeq) return null;
    try {
      const directEntry = await myswordDictionaryAdapter.getEntry(modObj.path, candidateTerm, lookupOpts);
      if (seq !== renderSeq) return null;
      if (directEntry) {
        const entryWord = String(directEntry.word || candidateTerm).trim();
        if (isStrong && !strongMod && /^\d+[a-z]?$/i.test(entryWord)) {
          continue;
        }
        return {
          ...directEntry,
          modulePath: modObj.path,
          sourceFileName: getModuleOriginLabel(modObj, modObj.path),
          mappedFromCode: entryWord.toUpperCase() !== term.toUpperCase() ? term : ''
        };
      }
    } catch (err) {
      appLogger.warn('DICT_ENTRY', `Falha ao abrir "${candidateTerm}" em ${getModuleOriginLabel(modObj, modObj.path)}`, err);
      break;
    }
  }

  return null;
}

async function fetchFirstEntryForModule(mod) {
  if (!mod || !mod.path) return null;

  if (isWikipediaModule(mod)) {
    const recents = getWikipediaRecentTitles();
    if (recents.length > 0 && recents[0].title) {
      try {
        return await fetchWikipediaArticlePt(recents[0].title);
      } catch (err) {
        return null;
      }
    }
    return null;
  }

  if (isInternalDictModule(mod)) {
    return queryInternalEntry(mod.path, '', 0);
  }

  const adapter = getAdapterForModule(mod) || myswordDictionaryAdapter;
  if (adapter && typeof adapter.getFirstEntry === 'function') {
    const first = await adapter.getFirstEntry(mod.path);
    if (first) {
      return {
        ...first,
        modulePath: mod.path,
        sourceFileName: getModuleOriginLabel(mod, mod.path)
      };
    }
  }

  try {
    const sql = 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
    const rows = extractRows(await nativeBridge.queryModule(mod.path, sql, []));
    const firstWord = rows.length > 0 ? String(rows[0].word || rows[0].WORD || '').trim() : '';
    if (firstWord) {
      const entry = await myswordDictionaryAdapter.getEntryByExactWord(mod.path, firstWord)
        || await myswordDictionaryAdapter.getEntry(mod.path, firstWord, currentSearchOptions);
      if (entry) {
        return {
          ...entry,
          modulePath: mod.path,
          sourceFileName: getModuleOriginLabel(mod, mod.path)
        };
      }
    }
  } catch (err) {
    appLogger.warn('DICT_FIRST', `Falha no fallback do primeiro verbete em ${getModuleOriginLabel(mod, mod.path)}`, err);
  }

  return null;
}

async function fetchAdjacentEntryForModule(mod, curWord, delta) {
  if (!mod || !mod.path) return null;
  const step = Number(delta) || 1;

  if (isWikipediaModule(mod)) {
    const navList = getWikipediaNavigationList();
    if (!navList.length) return null;
    const curLow = String(curWord || '').trim().toLowerCase();
    const curIdx = navList.findIndex((t) => t.toLowerCase() === curLow);
    const nextIdx = curIdx < 0
      ? (step > 0 ? 0 : navList.length - 1)
      : curIdx + step;
    if (nextIdx < 0 || nextIdx >= navList.length) return null;
    return fetchWikipediaArticlePt(navList[nextIdx]);
  }

  if (isInternalDictModule(mod)) {
    return queryInternalEntry(mod.path, curWord, step);
  }

  const adapter = getAdapterForModule(mod) || myswordDictionaryAdapter;
  if (adapter && typeof adapter.getAdjacentEntry === 'function') {
    const adj = await adapter.getAdjacentEntry(mod.path, curWord, step);
    if (adj) {
      return {
        ...adj,
        modulePath: mod.path,
        sourceFileName: getModuleOriginLabel(mod, mod.path)
      };
    }
  }

  try {
    const clean = String(curWord || '').trim();
    const sql = clean
      ? (step > 0
          ? 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) > ? ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1'
          : 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) < ? ORDER BY UPPER(TRIM(word)) DESC, word DESC LIMIT 1')
      : 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC, word ASC LIMIT 1';
    const params = clean ? [clean.toUpperCase()] : [];
    const rows = extractRows(await nativeBridge.queryModule(mod.path, sql, params));
    const nextWord = rows.length > 0 ? String(rows[0].word || rows[0].WORD || '').trim() : '';
    if (nextWord) {
      const entry = await myswordDictionaryAdapter.getEntryByExactWord(mod.path, nextWord)
        || await myswordDictionaryAdapter.getEntry(mod.path, nextWord, currentSearchOptions);
      if (entry) {
        return {
          ...entry,
          modulePath: mod.path,
          sourceFileName: getModuleOriginLabel(mod, mod.path)
        };
      }
    }
  } catch (err) {
    appLogger.warn('DICT_STEP', `Falha ao navegar verbete em ${getModuleOriginLabel(mod, mod.path)}`, err);
  }

  return null;
}


// Rodada 3, proposta 3 (Fabio aprovou em 19/12/2026): verbete limpo —
// título/fonte sem repetição, passagens uma vez só em pílulas tocáveis e
// licença em uma linha expansível, sem apagar o texto da licença.
function cleanDictionaryEntryDom(cardEl, word) {
  const body = cardEl?.querySelector('.dict-entry-body');
  if (!body) return;
  const norm = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const first = body.firstElementChild;
  if (first && norm(first.textContent) === norm(word)) first.remove();
  body.querySelectorAll('p, div').forEach((el) => {
    const text = (el.textContent || '').trim();
    if (/^passagens?\s*:/i.test(text) && el.children.length <= 2) {
      const refs = [...new Set(text.replace(/^passagens?\s*:/i, '')
        .split(/[;,]/).map((r) => r.trim()).filter(Boolean))];
      if (!refs.length) return;
      const section = document.createElement('section');
      section.className = 'dict-entry-passages';
      const visible = refs.slice(0, 4);
      const hidden = refs.slice(4);
      section.innerHTML = '<h2>Passagens deste verbete</h2><div class="dict-passage-chips">'
        + visible.map((r) => '<button type="button" class="dict-passage-chip" data-bible-ref="' + escapeHtml(r) + '">' + escapeHtml(r) + '</button>').join('')
        + hidden.map((r) => '<button type="button" class="dict-passage-chip" data-bible-ref="' + escapeHtml(r) + '" hidden>' + escapeHtml(r) + '</button>').join('')
        + (hidden.length ? '<button type="button" class="dict-passage-chip dict-passage-more">+ ' + hidden.length + '</button>' : '')
        + '</div>';
      section.querySelector('.dict-passage-more')?.addEventListener('click', (ev) => {
        section.querySelectorAll('[hidden]').forEach((chip) => { chip.hidden = false; });
        ev.currentTarget.remove();
      });
      el.replaceWith(section);
      return;
    }
    if (/(CC BY|licensed under|licenciado sob|licença|©)/i.test(text) && text.length > 40
        && el.children.length <= 2 && !el.closest('.dict-entry-license')) {
      const cc = text.match(/CC BY(?:-SA|-NC|-ND)?\s*[0-9.]*/i);
      const name = text.split(/©|\.\s/)[0].trim().slice(0, 80);
      const details = document.createElement('details');
      details.className = 'dict-entry-license';
      details.innerHTML = '<summary><span>' + escapeHtml(name)
        + (cc ? ' · ' + escapeHtml(cc[0].toUpperCase()) : '')
        + '</span><span class="dict-license-toggle">Licença ▾</span></summary>'
        + '<p>' + escapeHtml(text) + '</p>';
      el.replaceWith(details);
    }
  });
}

function renderEntry({ resetScroll = true } = {}) {
  clearPendingLoadingTimer();
  const container = document.getElementById('reader-content');
  if (!container) return;

  ensureCompanionStyles();
  container.classList.remove('has-interlinear');

  const active = getActiveModule();
  if (!active && !currentEntry) {
    renderEmpty({
      title: 'Nenhum dicionário disponível',
      message: 'Adicione arquivos .dct.mybible ou módulos com dicionário interno em Configurações → Fontes.',
      showSourcesButton: true
    });
    emitMetaChange();
    return;
  }

  if (!currentEntry) {
    if (isWikipediaModule(active)) {
      renderEmpty({
        title: 'Wikipédia (PT-BR)',
        message: 'Toque na primeira caixa da barra superior ou no botão abaixo para pesquisar qualquer termo na Wikipédia em Português.',
        showSourcesButton: false,
        primaryButtonLabel: 'Pesquisar na Wikipédia',
        onPrimaryButton: () => openActiveDictionaryTerms()
      });
      emitMetaChange();
      return;
    }

    const activeName = getModuleOriginLabel(active, activeModulePath);
    renderEmpty({
      title: 'Dicionário pronto',
      message: `Módulo selecionado: ${activeName || 'Dicionário'}. Use a barra superior ou a pesquisa para abrir um verbete ou código FS.`,
      showSourcesButton: false
    });
    emitMetaChange();
    return;
  }

  if (currentEntry.isWikipedia || isWikipediaModule(currentEntry.modulePath)) {
    ensureWikipediaArticleStyles();
  }

  const scrollBox = document.getElementById('reader-scroll');
  const entryPath = currentEntry.modulePath || (active ? active.path : '');
  const matchedMod = entryPath ? (modulesList.find((m) => m.path === entryPath) || active) : null;
  const modLabel = currentEntry.isSyntheticMorph
    ? (currentEntry.sourceFileName || 'Decodificador morfológico (UGNT)')
    : getModuleOriginLabel(matchedMod, entryPath);
  const mappedLine = currentEntry.mappedFromCode
    ? `<div class="dict-entry-mapped" style="font-size:0.82em;opacity:0.72;margin-top:2px;">Código do módulo: <code>${escapeHtml(currentEntry.mappedFromCode)}</code> &rarr; <strong>${escapeHtml(currentEntry.word || '')}</strong></div>`
    : '';
  const dirAttr = currentEntry.isRtl ? ' dir="rtl"' : '';
  const imgSeq = ++imageRenderSeq;

  container.innerHTML = `
    <article class="dict-entry-card">
      <header class="dict-entry-header">
        <span class="dict-entry-mod">${escapeHtml(modLabel)}</span>
        <h1 class="dict-entry-word">${escapeHtml(currentEntry.word || '')}</h1>
        ${mappedLine}
      </header>
      <div class="dict-entry-body"${dirAttr}>${sanitizeHtmlAllowlist(currentEntry.html || '')}</div>
    </article>
  `;

  const cardEl = container.querySelector('.dict-entry-card');
  if (cardEl) cleanDictionaryEntryDom(cardEl, currentEntry.word || '');
  if (cardEl && entryPath && !currentEntry.isSyntheticMorph && !currentEntry.isWikipedia && !isWikipediaModule(entryPath)) {
    hydrateDictionaryImages(cardEl, entryPath, currentEntry, imgSeq);
  }

  if (resetScroll && scrollBox) {
    scrollBox.scrollTo({ top: 0, behavior: 'auto' });
  }
  emitMetaChange();
}

export async function openDictionaryEntry(
  rawTerm,
  {
    modulePath = '',
    moduleHint = '',
    matchedWord = '',
    keepFilterTerm = false,
    clearFilter = false,
    pushHistory = true,
    fallbackAll = true,
    directWord = false,
    entryRowid = 0,
    sourceModulePath = '',
    silentNotFound = false
  } = {}
) {
  const seq = ++renderSeq;
  clearPendingLoadingTimer();

  const rawExact = String(matchedWord || rawTerm || '');
  const rawStr = rawExact.trim();
  if (!rawStr) return null;

  const active = getActiveModule();
  const targetPath = modulePath || (active ? active.path : '');
  const targetMod = targetPath
    ? (modulesList.find((m) => m.path === targetPath) || { path: targetPath, resourceKind: 'dictionary' })
    : active;

  if (modulePath && targetMod && targetMod.path) {
    activeModulePath = targetMod.path;
    store.setActiveDictionary(targetMod.path, { silent: true });
  }

  // Abertura direta de artigo na Wikipédia PT-BR
  const isExplicitWiki = isWikipediaModule(modulePath) || (directWord && isWikipediaModule(targetMod));
  if (isExplicitWiki) {
    if (store.getActiveMode() === 'dictionary' && !silentNotFound) {
      loadingTimer = window.setTimeout(() => {
        loadingTimer = null;
        if (seq !== renderSeq || store.getActiveMode() !== 'dictionary') return;
        renderEmpty({
          title: 'Carregando da Wikipédia...',
          message: `Buscando artigo "${rawStr}" em pt.wikipedia.org...`,
          showSourcesButton: false
        });
      }, LOADING_DEBOUNCE_MS);
    }

    try {
      const wikiArticle = await fetchWikipediaArticlePt(rawStr);
      if (seq !== renderSeq) return null;
      clearPendingLoadingTimer();

      if (wikiArticle) {
        activeModulePath = WIKIPEDIA_DICT_PATH;
        store.setActiveDictionary(WIKIPEDIA_DICT_PATH, { silent: true });
        if (clearFilter) currentFilterTerm = '';
        else if (keepFilterTerm) currentFilterTerm = wikiArticle.word || rawStr;
        currentQuery = wikiArticle.word || rawStr;

        if (
          pushHistory &&
          (!currentEntry ||
            currentEntry.word !== wikiArticle.word ||
            currentEntry.modulePath !== WIKIPEDIA_DICT_PATH)
        ) {
          entryHistory.push({ word: wikiArticle.word, modulePath: WIKIPEDIA_DICT_PATH });
          if (entryHistory.length > 30) entryHistory.shift();
        }

        currentEntry = wikiArticle;
        if (store.getActiveMode() === 'dictionary') {
          renderEntry({ resetScroll: true });
        } else {
          emitMetaChange();
        }
        return wikiArticle;
      }

      if (!silentNotFound) {
        if (store.getActiveMode() === 'dictionary') {
          renderEmpty({
            title: 'Artigo não encontrado na Wikipédia',
            message: `Nenhum artigo encontrado para "${rawStr}". Tente pesquisar com outras palavras.`,
            showSourcesButton: false,
            primaryButtonLabel: 'Pesquisar na Wikipédia',
            onPrimaryButton: () => openActiveDictionaryTerms()
          });
        } else {
          callbacks.onToast(`Artigo "${rawStr}" não encontrado na Wikipédia.`);
        }
        emitMetaChange();
      }
      return null;
    } catch (err) {
      if (seq !== renderSeq) return null;
      clearPendingLoadingTimer();
      const errMsg = (err && err.message) || 'Verifique sua conexão com a internet.';
      appLogger.warn('WIKI_LOAD', `Falha ao abrir artigo "${rawStr}" na Wikipédia: ${errMsg}`, err);
      if (!silentNotFound) {
        if (store.getActiveMode() === 'dictionary') {
          renderEmpty({
            title: 'Erro ao acessar a Wikipédia',
            message: `Não foi possível carregar "${rawStr}". ${errMsg}`,
            showSourcesButton: false,
            primaryButtonLabel: 'Tentar pesquisar novamente',
            onPrimaryButton: () => openActiveDictionaryTerms()
          });
        } else {
          callbacks.onToast(`Erro na Wikipédia: ${errMsg}`);
        }
        emitMetaChange();
      }
      return null;
    }
  }

  // Abertura direta de verbete da própria lista do dicionário local
  if (directWord && targetMod && targetMod.path && !isWikipediaModule(targetMod)) {
    try {
      // Termo escolhido na lista abre pela linha (rowid) que a lista
      // mostrou: refazer a busca por texto pode falhar com acento/
      // caixa/forma gravada diferente (ex.: "água" no Priberam
      // aparecia na lista e dava "verbete não encontrado").
      const exactHit = (entryRowid
        ? (isInternalDictModule(targetMod)
          ? await queryInternalEntryByRowId(targetMod.path, entryRowid)
          : await myswordDictionaryAdapter.getEntryByRowId(targetMod.path, entryRowid))
        : null)
        || (isInternalDictModule(targetMod)
          ? await queryInternalExactEntry(targetMod.path, rawExact)
          : await myswordDictionaryAdapter.getEntryByExactWord(targetMod.path, rawExact));
      if (seq !== renderSeq) return null;
      if (exactHit) {
        const readyEntry = {
          ...exactHit,
          modulePath: targetMod.path,
          sourceFileName: getModuleOriginLabel(targetMod, targetMod.path)
        };
        if (clearFilter) currentFilterTerm = '';
        else if (keepFilterTerm) currentFilterTerm = readyEntry.word || rawStr;
        currentQuery = readyEntry.word || rawStr;
        if (
          pushHistory &&
          (!currentEntry ||
            currentEntry.word !== readyEntry.word ||
            currentEntry.modulePath !== readyEntry.modulePath)
        ) {
          entryHistory.push({ word: readyEntry.word, modulePath: readyEntry.modulePath });
          if (entryHistory.length > 30) entryHistory.shift();
        }
        currentEntry = readyEntry;
        if (store.getActiveMode() === 'dictionary') {
          renderEntry({ resetScroll: true });
        } else {
          emitMetaChange();
        }
        return readyEntry;
      }
    } catch (err) {
      appLogger.warn('DICT_EXACT', `Falha na busca direta de "${rawStr}"`, err);
    }
  }

  const fsCode = normalizeFsCode(rawStr);
  const wordCandidate = String(matchedWord || rawStr).trim();
  const isUgnt = !fsCode && isUgntMorphCode(wordCandidate);
  const isBhs = !fsCode && isBhsMorphCode(wordCandidate);
  const isMorph = !fsCode && (isAnyMorphCode(wordCandidate) || String(moduleHint || '').trim().toLowerCase() === 'morph');

  const term = fsCode
    ? fsCode
    : isUgnt
      ? wordCandidate.replace(/^<WT/i, '').replace(/>$/i, '').replace(/·/g, '.').toUpperCase()
      : isBhs
        ? wordCandidate.replace(/^<WT/i, '').replace(/>$/i, '')
        : normalizeLookupTerm(wordCandidate);
  if (!term) return null;

  const isStrong = !fsCode && (
    /^[GH]\s*0*\d+[a-z]?$/i.test(term) ||
    String(moduleHint || '').trim().toLowerCase() === 'strong'
  );
  const effectiveModuleHint = moduleHint || (fsCode ? 'fs' : (isStrong ? 'strong' : (isMorph ? 'morph' : '')));

  if (clearFilter) {
    currentFilterTerm = '';
  } else if (keepFilterTerm) {
    currentFilterTerm = term;
  }

  currentQuery = term;

  if (store.getActiveMode() === 'dictionary' && !silentNotFound) {
    loadingTimer = window.setTimeout(() => {
      loadingTimer = null;
      if (seq !== renderSeq || store.getActiveMode() !== 'dictionary') return;
      renderEmpty({
        title: 'Consultando verbete...',
        message: `Buscando "${term}"...`,
        showSourcesButton: false
      });
    }, LOADING_DEBOUNCE_MS);
  }

  let entry = null;
  const triedPaths = new Set();

  const localModules = modulesList.filter((m) => !isWikipediaModule(m));

  const preferredActivePath = modulePath || (
    active && !isWikipediaModule(active) && (!isStrong || isStrongDictionaryModule(active))
      ? active.path
      : ''
  );
  const lookupOpts = {
    ...currentSearchOptions,
    moduleHint: effectiveModuleHint,
    activePath: preferredActivePath
  };

  if (fsCode) {
    if (modulePath && !fallbackAll) {
      const modObj = localModules.find((m) => m.path === modulePath);
      if (modObj) {
        triedPaths.add(modObj.path);
        entry = await tryLookupInSingleModule(modObj, fsCode, {
          isMorph: false,
          isStrong: false,
          lookupOpts,
          seq
        });
        if (seq !== renderSeq) return null;
      }
    } else {
      const fsPreferred = getPreferredDictionaryPathsForLookup(localModules, fsCode, { moduleHint: 'fs' });
      for (const prefPath of fsPreferred) {
        if (seq !== renderSeq) return null;
        if (triedPaths.has(prefPath)) continue;
        const prefMod = localModules.find((m) => m.path === prefPath);
        if (!prefMod) continue;
        triedPaths.add(prefPath);
        const hit = await tryLookupInSingleModule(prefMod, fsCode, {
          isMorph: false,
          isStrong: false,
          lookupOpts,
          seq
        });
        if (seq !== renderSeq) return null;
        if (hit) {
          entry = hit;
          activeModulePath = prefPath;
          store.setActiveDictionary(prefPath, { silent: true });
          break;
        }
      }

      if (!entry) {
        const internalHit = await lookupFsInModule(sourceModulePath || activeModulePath, fsCode);
        if (seq !== renderSeq) return null;
        if (internalHit) {
          const hitPath = internalHit.modulePath || sourceModulePath || activeModulePath;
          const originFile = internalHit.sourceFileName || getFileNameFromPath(hitPath);
          entry = {
            word: internalHit.word || fsCode,
            html: internalHit.html,
            raw: internalHit.html,
            modulePath: hitPath,
            sourceFileName: originFile
          };
          if (hitPath) {
            activeModulePath = hitPath;
            store.setActiveDictionary(hitPath, { silent: true });
          }
        }
      }
    }
  }

  if (!entry && localModules.length > 0) {
    if (modulePath && !isWikipediaModule(modulePath)) {
      const modObj = localModules.find((m) => m.path === modulePath);
      if (modObj) {
        triedPaths.add(modObj.path);
        entry = await tryLookupInSingleModule(modObj, term, {
          isMorph,
          isStrong,
          lookupOpts,
          seq
        });
        if (seq !== renderSeq) return null;
      }
    }

    if (!entry && !fsCode && (fallbackAll || !modulePath)) {
      const preferredPaths = getPreferredDictionaryPathsForLookup(localModules, term, {
        moduleHint: effectiveModuleHint
      });

      for (const prefPath of preferredPaths) {
        if (seq !== renderSeq) return null;
        if (triedPaths.has(prefPath)) continue;
        const prefMod = localModules.find((m) => m.path === prefPath);
        if (!prefMod) continue;
        triedPaths.add(prefPath);

        const hit = await tryLookupInSingleModule(prefMod, term, {
          isMorph,
          isStrong,
          lookupOpts,
          seq
        });
        if (seq !== renderSeq) return null;
        if (hit) {
          entry = hit;
          activeModulePath = prefPath;
          store.setActiveDictionary(prefPath, { silent: true });
          break;
        }
      }
    }

    if (!entry && !fsCode && (fallbackAll || !modulePath)) {
      const remainingExternalDicts = localModules.filter(
        (m) => !isInternalDictModule(m) && !triedPaths.has(m.path)
      );
      if (remainingExternalDicts.length > 0) {
        const lookupRes = await lookupExactAcrossDictionaries(remainingExternalDicts, term, lookupOpts);
        if (seq !== renderSeq) return null;

        if (lookupRes && lookupRes.entry) {
          const foundPath = (lookupRes.module && lookupRes.module.path) || '';
          const entryWord = String(lookupRes.entry.word || lookupRes.matchedCode || term).trim();
          entry = {
            ...lookupRes.entry,
            modulePath: foundPath,
            sourceFileName: getModuleOriginLabel(lookupRes.module, foundPath),
            mappedFromCode: entryWord.toUpperCase() !== term.toUpperCase() ? term : ''
          };
          if (foundPath) {
            activeModulePath = foundPath;
            store.setActiveDictionary(foundPath, { silent: true });
          }
        }
      }
    }
  }

  clearPendingLoadingTimer();

  if (!entry && fsCode && !silentNotFound) {
    entry = {
      word: fsCode,
      html: formatFsFallbackHtml(fsCode, sourceModulePath || modulePath || activeModulePath),
      raw: '',
      modulePath: sourceModulePath || modulePath || activeModulePath,
      sourceFileName: getFileNameFromPath(sourceModulePath || modulePath || activeModulePath)
    };
  }

  if (!entry && isUgnt && !silentNotFound) {
    const morphHtml = buildUgntMorphFallbackHtml(term, expandMorphologyLookupCandidates(term));
    if (morphHtml) {
      entry = {
        word: term,
        html: morphHtml,
        raw: '',
        modulePath: '',
        sourceFileName: 'Decodificador morfológico (UGNT)',
        isSyntheticMorph: true
      };
    }
  }

  if (!entry) {
    if (!silentNotFound) {
      currentEntry = null;
      // Com fallbackAll a busca foi geral (mesmo começando pelo
      // módulo do verbete, caso do "Veja também"): a mensagem diz isso.
      const searchedAll = Boolean(fallbackAll);
      const targetName = getModuleOriginLabel(targetMod, modulePath || activeModulePath) || 'módulo selecionado';
      const notFoundMsg = searchedAll
        ? `Não foi encontrado verbete para "${term}" nos dicionários carregados.`
        : `Não foi encontrado verbete para "${term}" em ${targetName}.`;

      if (store.getActiveMode() === 'dictionary') {
        renderEmpty({
          title: 'Verbete não encontrado',
          message: notFoundMsg,
          showSourcesButton: false
        });
      } else {
        callbacks.onToast(`Verbete "${term}" não encontrado.`);
      }
      emitMetaChange();
    }
    return null;
  }

  currentQuery = entry.word || term;

  if (
    pushHistory &&
    (!currentEntry ||
      currentEntry.word !== entry.word ||
      currentEntry.modulePath !== (entry.modulePath || activeModulePath))
  ) {
    entryHistory.push({
      word: entry.word,
      modulePath: entry.modulePath || activeModulePath
    });
    if (entryHistory.length > 30) entryHistory.shift();
  }

  currentEntry = entry;
  if (store.getActiveMode() === 'dictionary') {
    renderEntry({ resetScroll: true });
  } else {
    emitMetaChange();
  }
  return entry;
}

export async function stepDictionaryEntry(delta) {
  const active = getActiveModule();
  if (!active) return;

  const curWord = currentEntry && !currentEntry.isSyntheticMorph ? currentEntry.word : currentQuery;
  try {
    const nextEntry = await fetchAdjacentEntryForModule(active, curWord, Number(delta) || 1);
    if (nextEntry) {
      currentEntry = nextEntry;
      currentQuery = nextEntry.word || currentQuery;
      if (store.getActiveMode() === 'dictionary') {
        renderEntry({ resetScroll: true });
      } else {
        emitMetaChange();
      }
    } else {
      callbacks.onToast(
        isWikipediaModule(active)
          ? (Number(delta) < 0 ? 'Já está no primeiro resultado da Wikipédia.' : 'Já está no último resultado da Wikipédia.')
          : (Number(delta) < 0 ? 'Já está no primeiro verbete.' : 'Já está no último verbete.')
      );
    }
  } catch (err) {
    appLogger.warn('DICT_STEP', 'Falha ao navegar entre verbetes do dicionário', err);
  }
}

export async function loadFirstOrCurrentEntry() {
  const active = getActiveModule();
  if (!active) {
    renderEmpty({
      title: 'Nenhum dicionário disponível',
      message: 'Adicione arquivos .dct.mybible ou módulos com dicionário interno em Configurações → Fontes.',
      showSourcesButton: true
    });
    emitMetaChange();
    return;
  }

  if (currentEntry && (currentEntry.modulePath === active.path || currentEntry.isSyntheticMorph)) {
    renderEntry({ resetScroll: false });
    return;
  }

  if (isWikipediaModule(active)) {
    const recents = getWikipediaRecentTitles();
    if (recents.length > 0 && recents[0].title) {
      const opened = await openDictionaryEntry(recents[0].title, {
        modulePath: WIKIPEDIA_DICT_PATH,
        pushHistory: false,
        fallbackAll: false,
        directWord: true,
        silentNotFound: true
      });
      if (opened) return;
    }
    currentEntry = null;
    renderEntry({ resetScroll: true });
    return;
  }

  const targetTerm = currentQuery || currentFilterTerm || '';
  if (targetTerm) {
    const found = await openDictionaryEntry(targetTerm, {
      modulePath: active.path,
      sourceModulePath: isInternalDictModule(active) ? active.path : '',
      pushHistory: false,
      fallbackAll: false,
      directWord: true,
      silentNotFound: true
    });
    if (found) return;
  }

  try {
    const first = await fetchFirstEntryForModule(active);
    if (first) {
      currentEntry = first;
      currentQuery = first.word || '';
      renderEntry({ resetScroll: true });
      return;
    }
  } catch (err) {
    appLogger.warn('DICT_FIRST', 'Falha ao carregar primeiro verbete do dicionário', err);
  }

  renderEmpty({
    title: 'Dicionário pronto',
    message: `Dicionário ativo: ${getModuleOriginLabel(active, active.path)}.`,
    showSourcesButton: false
  });
  emitMetaChange();
}

export async function setActiveDictionaryModule(
  modulePath,
  {
    matchedWord = '',
    keepTerm = true,
    keepFilterTerm = false,
    clearFilter = false,
    pushHistory = true,
    render = true
  } = {}
) {
  if (!modulePath) return;
  activeModulePath = modulePath;
  store.setActiveDictionary(modulePath, { silent: true });
  if (clearFilter) currentFilterTerm = '';
  currentEntry = null;

  const modObj = modulesList.find((m) => m.path === modulePath) || { path: modulePath };

  if (isWikipediaModule(modObj)) {
    const rawTerm = matchedWord || (keepTerm ? (currentQuery || currentFilterTerm) : '');
    const cleanTerm = String(rawTerm || '').trim();
    const isTechnicalCode = Boolean(
      cleanTerm &&
      (/^[GH]\s*0*\d+[a-z]?$/i.test(cleanTerm) || isAnyMorphCode(cleanTerm) || normalizeFsCode(cleanTerm))
    );

    if (cleanTerm && (!isTechnicalCode || Boolean(matchedWord))) {
      const opened = await openDictionaryEntry(cleanTerm, {
        modulePath: WIKIPEDIA_DICT_PATH,
        matchedWord,
        keepFilterTerm,
        pushHistory,
        fallbackAll: false,
        directWord: true,
        silentNotFound: !matchedWord
      });
      if (opened) return;
    }

    if (render && store.getActiveMode() === 'dictionary') {
      await loadFirstOrCurrentEntry();
    } else {
      emitMetaChange();
    }
    return;
  }

  const termToOpen = matchedWord || (keepTerm ? (currentQuery || currentFilterTerm) : '');

  if (termToOpen) {
    const opened = await openDictionaryEntry(termToOpen, {
      modulePath,
      sourceModulePath: isInternalDictModule(modObj) ? modulePath : '',
      matchedWord,
      keepFilterTerm,
      pushHistory,
      fallbackAll: false,
      directWord: Boolean(matchedWord),
      silentNotFound: !matchedWord
    });

    if (opened) return;

    if (!matchedWord) {
      currentQuery = '';
      if (render && store.getActiveMode() === 'dictionary') {
        callbacks.onToast(`"${termToOpen}" não existe em ${getModuleOriginLabel(modObj, modulePath)}.`);
        await loadFirstOrCurrentEntry();
      } else {
        emitMetaChange();
      }
      return;
    }
    return;
  }

  if (render && store.getActiveMode() === 'dictionary') {
    await loadFirstOrCurrentEntry();
  } else {
    emitMetaChange();
  }
}

export function syncDictionaryModules(dicts) {
  modulesList = Array.isArray(dicts) ? dicts.slice() : [];
  if (!modulesList.length) {
    activeModulePath = '';
    currentEntry = null;
    emitMetaChange();
    return;
  }
  const stored = store.getActiveDictionary();
  if (stored && modulesList.some((m) => m.path === stored.path)) {
    // A vista segue o recurso ativo do store (escolha do usuário /
    // padrão Aulete); sem isto ela ficava presa na Wikipédia.
    if (activeModulePath !== stored.path) {
      activeModulePath = stored.path;
      if (currentEntry && currentEntry.modulePath !== stored.path) {
        currentEntry = null;
      }
    }
  } else if (!activeModulePath || !modulesList.some((m) => m.path === activeModulePath)) {
    activeModulePath = modulesList[0].path;
  }
  emitMetaChange();
}

export function renderDictionaryView({ resetScroll = true } = {}) {
  renderEntry({ resetScroll });
}

export function getDictionaryViewState() {
  const active = getActiveModule();
  return {
    activeModule: active || null,
    activeModulePath: active ? active.path : '',
    // Palavra aberta: a caixa superior mostra o verbete, não "Termos"
    // (Fabio, 18/12/2026). Sem isto, quem relia o estado (troca de
    // tela, preferências) apagava o rótulo de volta para "Termos".
    entryWord: currentEntry
      ? String(currentEntry.word || '').trim()
      : (isWikipediaModule(active) ? 'Pesquisar' : ''),
    currentEntry,
    query: currentQuery,
    filterTerm: currentFilterTerm,
    searchOptions: { ...currentSearchOptions }
  };
}

async function openWikipediaTermsModal(active) {
  ensureDictTermsModalStyles();
  const originLabel = getModuleOriginLabel(active, WIKIPEDIA_DICT_PATH);
  const modal = openModalShell({ title: `${originLabel} — Pesquisar` });
  if (!modal || !modal.body) return;

  const currentWikiTitle = currentEntry && (currentEntry.isWikipedia || isWikipediaModule(currentEntry.modulePath))
    ? String(currentEntry.word || '').trim()
    : '';
  const currentWikiLow = currentWikiTitle.toLowerCase();

  modal.body.innerHTML = `
    <div class="dct-terms-wrap">
      <div class="dct-terms-input-row">
        <input
          type="search"
          class="dct-terms-input"
          id="dict-terms-filter"
          placeholder="Pesquisar na Wikipédia..."
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
        />
        <button type="button" class="dct-terms-search-btn" id="dict-wiki-search-btn">Pesquisar</button>
      </div>
      <div class="dct-terms-meta" id="dict-terms-meta">Artigos recentes ou digite para pesquisar</div>
      <div id="dict-terms-results" class="dct-terms-list">
        <div class="dct-terms-status">Digite um termo para pesquisar na Wikipédia em Português.</div>
      </div>
    </div>
  `;

  const input = modal.body.querySelector('#dict-terms-filter');
  const searchBtn = modal.body.querySelector('#dict-wiki-search-btn');
  const metaEl = modal.body.querySelector('#dict-terms-meta');
  const resultsBox = modal.body.querySelector('#dict-terms-results');

  let activeQuery = '';
  let loadedCount = 0;
  let totalCount = 0;
  let hasMoreBottom = false;
  let loadingBottom = false;
  let searchSeq = 0;
  let debounceTimer = null;
  let activeAbort = null;

  function createWikiResultButton(item) {
    const title = String(item && item.title ? item.title : '').trim();
    const snippet = String(item && item.snippet ? item.snippet : '').trim();
    const isAct = Boolean(currentWikiLow && title.toLowerCase() === currentWikiLow);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isAct
      ? 'dct-terms-item dct-terms-item--wiki is-active'
      : 'dct-terms-item dct-terms-item--wiki';
    btn.__wikiTitle = title;
    btn.innerHTML =
      '<span class="dct-terms-item-col">' +
        `<span class="dct-terms-item-text">${escapeHtml(title)}</span>` +
        (snippet ? `<span class="dct-terms-item-sub">${escapeHtml(snippet)}</span>` : '') +
      '</span>' +
      (isAct ? '<span class="dct-terms-item-badge">Atual</span>' : '');
    return btn;
  }

  function renderRecentsList() {
    activeQuery = '';
    loadedCount = 0;
    totalCount = 0;
    hasMoreBottom = false;
    loadingBottom = false;

    if (activeAbort) {
      try { activeAbort.abort(); } catch (err) { /* noop */ }
      activeAbort = null;
    }

    const recents = getWikipediaRecentTitles();
    if (!resultsBox) return;

    if (!recents.length) {
      if (metaEl) metaEl.textContent = 'Wikipédia em Português (Online)';
      resultsBox.innerHTML = '<div class="dct-terms-status">Digite um termo acima para pesquisar na Wikipédia em Português.</div>';
      return;
    }

    if (metaEl) {
      metaEl.textContent = `${recents.length} artigo(s) recente(s) • ou digite para pesquisar`;
    }
    resultsBox.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const item of recents) {
      frag.appendChild(createWikiResultButton(item));
    }
    resultsBox.appendChild(frag);
    resultsBox.scrollTop = 0;
  }

  async function runWikiSearch(rawQ) {
    const q = String(rawQ || '').trim();
    if (!q) {
      renderRecentsList();
      return;
    }

    const seq = ++searchSeq;
    activeQuery = q;
    loadedCount = 0;
    totalCount = 0;
    hasMoreBottom = false;
    loadingBottom = false;

    if (activeAbort) {
      try { activeAbort.abort(); } catch (err) { /* noop */ }
    }
    activeAbort = new AbortController();
    const signal = activeAbort.signal;

    if (metaEl) metaEl.textContent = `Pesquisando "${q}" na Wikipédia...`;
    if (resultsBox) {
      resultsBox.innerHTML = '<div class="dct-terms-status">Pesquisando na Wikipédia...</div>';
    }

    try {
      const res = await searchWikipediaPt(q, {
        offset: 0,
        limit: WIKI_PAGE_SIZE,
        signal
      });
      if (seq !== searchSeq || !resultsBox || !resultsBox.isConnected) return;

      const items = Array.isArray(res && res.items) ? res.items : [];
      totalCount = Number(res && res.total) || items.length;
      loadedCount = items.length;
      hasMoreBottom = Boolean(res && res.hasMore);

      resultsBox.innerHTML = '';
      if (!items.length) {
        if (metaEl) metaEl.textContent = `0 resultados para "${q}"`;
        resultsBox.innerHTML = `<div class="dct-terms-status">Nenhum artigo encontrado na Wikipédia para "${escapeHtml(q)}".</div>`;
        return;
      }

      if (metaEl) {
        metaEl.textContent = `${totalCount.toLocaleString('pt-BR')} resultado(s) na Wikipédia para "${q}"`;
      }

      const frag = document.createDocumentFragment();
      for (const item of items) {
        frag.appendChild(createWikiResultButton(item));
      }
      resultsBox.appendChild(frag);
      resultsBox.scrollTop = 0;
    } catch (err) {
      if (seq !== searchSeq || (err && err.name === 'AbortError') || !resultsBox || !resultsBox.isConnected) {
        return;
      }
      const msg = (err && err.message) || 'Verifique sua conexão com a internet.';
      appLogger.warn('WIKI_SEARCH', `Falha ao pesquisar "${q}" na Wikipédia: ${msg}`, err);
      if (metaEl) metaEl.textContent = 'Erro ao consultar a Wikipédia';
      resultsBox.innerHTML = `<div class="dct-terms-status">Não foi possível pesquisar na Wikipédia. ${escapeHtml(msg)}</div>`;
    }
  }

  async function loadNextWikiPage() {
    if (!activeQuery || !hasMoreBottom || loadingBottom || !resultsBox) return;
    const seq = searchSeq;
    loadingBottom = true;

    try {
      const res = await searchWikipediaPt(activeQuery, {
        offset: loadedCount,
        limit: WIKI_PAGE_SIZE,
        signal: activeAbort ? activeAbort.signal : null
      });
      if (seq !== searchSeq || !resultsBox || !resultsBox.isConnected) return;

      const items = Array.isArray(res && res.items) ? res.items : [];
      if (!items.length) {
        hasMoreBottom = false;
        return;
      }

      const frag = document.createDocumentFragment();
      for (const item of items) {
        frag.appendChild(createWikiResultButton(item));
      }
      resultsBox.appendChild(frag);
      loadedCount += items.length;
      hasMoreBottom = Boolean(res && res.hasMore);
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        appLogger.warn('WIKI_SEARCH', 'Falha ao carregar mais resultados da Wikipédia', err);
      }
    } finally {
      loadingBottom = false;
    }
  }

  resultsBox?.addEventListener('scroll', () => {
    if (!resultsBox || !hasMoreBottom || loadingBottom) return;
    const distBottom = resultsBox.scrollHeight - (resultsBox.scrollTop + resultsBox.clientHeight);
    if (distBottom < 220) {
      loadNextWikiPage();
    }
  }, { passive: true });

  resultsBox?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.dct-terms-item');
    if (!btn) return;
    const title = typeof btn.__wikiTitle === 'string'
      ? btn.__wikiTitle
      : (btn.querySelector('.dct-terms-item-text')?.textContent || '').trim();
    if (!title) return;

    if (activeAbort) {
      try { activeAbort.abort(); } catch (err) { /* noop */ }
      activeAbort = null;
    }

    closeModal();
    if (store.getActiveMode() !== 'dictionary') {
      store.setActiveMode('dictionary');
    }
    await openDictionaryEntry(title, {
      modulePath: WIKIPEDIA_DICT_PATH,
      pushHistory: true,
      fallbackAll: false,
      directWord: true
    });
  });

  searchBtn?.addEventListener('click', () => {
    if (debounceTimer) window.clearTimeout(debounceTimer);
    runWikiSearch(input ? input.value : '');
  });

  input?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (debounceTimer) window.clearTimeout(debounceTimer);
      runWikiSearch(input.value || '');
    }
  });

  input?.addEventListener('input', () => {
    if (debounceTimer) window.clearTimeout(debounceTimer);
    const val = (input.value || '').trim();
    if (!val) {
      renderRecentsList();
      return;
    }
    if (val.length < 2) return;
    debounceTimer = window.setTimeout(() => {
      runWikiSearch(val);
    }, 360);
  });

  renderRecentsList();
  window.requestAnimationFrame(() => {
    if (input && input.isConnected) {
      input.focus();
    }
  });
}

export async function openActiveDictionaryTerms() {
  const active = getActiveModule();
  if (!active) {
    callbacks.onToast('Nenhum dicionário selecionado.');
    return;
  }

  if (isWikipediaModule(active)) {
    await openWikipediaTermsModal(active);
    return;
  }

  ensureDictTermsModalStyles();
  const originLabel = getModuleOriginLabel(active, active.path);
  const modal = openModalShell({ title: `Termos — ${originLabel}` });
  if (!modal || !modal.body) return;

  const isInternal = isInternalDictModule(active);
  const selectedWordRaw = (currentEntry && !currentEntry.isSyntheticMorph ? currentEntry.word : currentQuery) || '';
  const selectedWordNorm = selectedWordRaw.trim().toLowerCase();

  modal.body.innerHTML = `
    <div class="dct-terms-wrap">
      <div class="dct-terms-input-row">
        <input
          type="search"
          class="dct-terms-input"
          id="dict-terms-filter"
          placeholder="Filtrar termos..."
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
        />
      </div>
      <div class="dct-terms-meta" id="dict-terms-meta">Carregando termos...</div>
      <div id="dict-terms-results" class="dct-terms-list">
        <div class="dct-terms-status">Carregando termos...</div>
      </div>
    </div>
  `;

  const input = modal.body.querySelector('#dict-terms-filter');
  const metaEl = modal.body.querySelector('#dict-terms-meta');
  const resultsBox = modal.body.querySelector('#dict-terms-results');

  let filterQuery = '';
  let startOffset = 0;
  let loadedCount = 0;
  let totalCount = null;
  let hasMoreTop = false;
  let hasMoreBottom = false;
  let loadingTop = false;
  let loadingBottom = false;
  let ignoreScroll = false;
  let loadSeq = 0;
  let filterTimer = null;

  async function fetchTermsPage(offset, limit, searchText) {
    const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(Number(limit) || TERMS_PAGE_SIZE)));
    const cleanQ = String(searchText || '').trim();

    if (isInternal) {
      const fetchLim = safeLimit + 1;
      if (cleanQ) {
        // Busca sem acento/caixa (mesma dobra de queryInternalEntry):
        // "jerusalem" e "Jerusalém" acham "Jerusalém".
        const foldedQ = dictFoldedLikeParam(cleanQ);
        const { fromSql, foldedWord } = dictFoldedTermsSource();
        const sql =
          `SELECT __rid, word FROM ${fromSql} ` +
          `WHERE ${foldedWord} LIKE ? ESCAPE '\\' ` +
          `ORDER BY CASE WHEN ${foldedWord} LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, LENGTH(word) ASC, word COLLATE NOCASE ASC LIMIT ${fetchLim} OFFSET ${safeOffset}`;
        const rows = extractRows(await nativeBridge.queryModule(active.path, sql, [`%${foldedQ}%`, `${foldedQ}%`]));
        const hasMore = rows.length > safeLimit;
        const sliced = hasMore ? rows.slice(0, safeLimit) : rows;
        let total = null;
        if (safeOffset === 0) {
          const cRows = extractRows(await nativeBridge.queryModule(
            active.path,
            `SELECT COUNT(*) AS total FROM ${fromSql} WHERE ${foldedWord} LIKE ? ESCAPE '\\'`,
            [`%${foldedQ}%`]
          ));
          total = Number(cRows[0] && (cRows[0].total ?? cRows[0].TOTAL)) || sliced.length;
        }
        return {
          items: sliced.map((r) => ({ word: String(r.word || r.WORD || ''), rowid: Number(r.__rid ?? r.__RID) || 0 })).filter((it) => Boolean(it.word.trim())),
          hasMore,
          total
        };
      }

      const rows = extractRows(await nativeBridge.queryModule(
        active.path,
        `SELECT rowid AS __rid, word FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> "" ORDER BY word COLLATE NOCASE ASC LIMIT ${fetchLim} OFFSET ${safeOffset}`,
        []
      ));
      const hasMore = rows.length > safeLimit;
      const sliced = hasMore ? rows.slice(0, safeLimit) : rows;
      let total = null;
      if (safeOffset === 0) {
        const cRows = extractRows(await nativeBridge.queryModule(
          active.path,
          'SELECT COUNT(*) AS total FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> ""',
          []
        ));
        total = Number(cRows[0] && (cRows[0].total ?? cRows[0].TOTAL)) || sliced.length;
      }
      return {
        items: sliced.map((r) => ({ word: String(r.word || r.WORD || ''), rowid: Number(r.__rid ?? r.__RID) || 0 })).filter((it) => Boolean(it.word.trim())),
        hasMore,
        total
      };
    }

    return myswordDictionaryAdapter.getEntryListPage(active.path, {
      offset: safeOffset,
      limit: safeLimit,
      search: cleanQ,
      includeTotal: safeOffset === 0
    });
  }

  async function fetchTotalTermsCount() {
    if (isInternal) {
      const cRows = extractRows(await nativeBridge.queryModule(
        active.path,
        'SELECT COUNT(*) AS total FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> ""',
        []
      ));
      return Number(cRows[0] && (cRows[0].total ?? cRows[0].TOTAL)) || 0;
    }
    return myswordDictionaryAdapter.getEntryCount(active.path);
  }

  async function fetchAnchorRank(word) {
    const clean = String(word || '').trim();
    if (!clean) return 0;
    if (isInternal) {
      const rows = extractRows(await nativeBridge.queryModule(
        active.path,
        'SELECT COUNT(*) AS pos FROM dictionary WHERE word IS NOT NULL AND TRIM(word) <> "" AND word < ? COLLATE NOCASE',
        [clean]
      ));
      return Math.max(0, Number(rows[0] && (rows[0].pos ?? rows[0].POS)) || 0);
    }
    return myswordDictionaryAdapter.getEntryRank(active.path, clean);
  }

  function createTermButton(item) {
    const rawWord = String(item.word || '');
    const displayWord = rawWord.trim();
    const isAct = Boolean(selectedWordNorm && displayWord.toLowerCase() === selectedWordNorm);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isAct ? 'dct-terms-item is-active' : 'dct-terms-item';
    btn.__dictWord = rawWord;
    btn.__dictRowid = Number(item.rowid) || 0;
    btn.innerHTML =
      `<span class="dct-terms-item-text">${escapeHtml(displayWord)}</span>` +
      (isAct ? '<span class="dct-terms-item-badge">Atual</span>' : '');
    return btn;
  }

  function updateMetaLine() {
    if (!metaEl) return;
    const totalLbl = typeof totalCount === 'number'
      ? totalCount.toLocaleString('pt-BR')
      : String(loadedCount);
    if (filterQuery) {
      metaEl.textContent = `${totalLbl} resultado(s) para "${filterQuery}"`;
    } else {
      metaEl.textContent = `${totalLbl} termo(s) • role para cima ou para baixo`;
    }
  }

  async function loadInitialWindow(searchText = '') {
    const seq = ++loadSeq;
    filterQuery = String(searchText || '').trim();
    loadingTop = false;
    loadingBottom = false;
    hasMoreTop = false;
    hasMoreBottom = false;
    loadedCount = 0;
    startOffset = 0;

    if (resultsBox) {
      resultsBox.innerHTML = '<div class="dct-terms-status">Carregando termos...</div>';
    }

    try {
      let anchorRank = 0;
      if (!filterQuery && selectedWordRaw) {
        anchorRank = await fetchAnchorRank(selectedWordRaw).catch(() => 0);
        if (seq !== loadSeq || !resultsBox || !resultsBox.isConnected) return;
        startOffset = Math.max(0, anchorRank - TERMS_PRE_CONTEXT);
      }

      const [page, fullTotal] = await Promise.all([
        fetchTermsPage(startOffset, TERMS_PAGE_SIZE, filterQuery),
        (!filterQuery && startOffset > 0)
          ? fetchTotalTermsCount().catch(() => null)
          : Promise.resolve(null)
      ]);
      if (seq !== loadSeq || !resultsBox || !resultsBox.isConnected) return;

      const list = Array.isArray(page && page.items) ? page.items : [];
      totalCount = typeof fullTotal === 'number'
        ? fullTotal
        : (typeof page.total === 'number' ? page.total : list.length);
      loadedCount = list.length;
      hasMoreTop = !filterQuery && startOffset > 0;
      hasMoreBottom = Boolean(page && page.hasMore);

      resultsBox.innerHTML = '';
      if (!list.length) {
        resultsBox.innerHTML = '<div class="dct-terms-status">Nenhum termo encontrado.</div>';
        updateMetaLine();
        return;
      }

      const frag = document.createDocumentFragment();
      let activeBtn = null;
      let fallbackRankBtn = null;
      const targetLocalIdx = !filterQuery ? Math.max(0, anchorRank - startOffset) : -1;

      list.forEach((it, idx) => {
        const btn = createTermButton(it);
        if (btn.classList.contains('is-active') && !activeBtn) {
          activeBtn = btn;
        }
        if (idx === targetLocalIdx) {
          fallbackRankBtn = btn;
        }
        frag.appendChild(btn);
      });

      resultsBox.appendChild(frag);
      updateMetaLine();

      const targetBtn = activeBtn || fallbackRankBtn;
      ignoreScroll = true;
      if (!filterQuery && targetBtn) {
        resultsBox.scrollTop = Math.max(0, targetBtn.offsetTop);
      } else {
        resultsBox.scrollTop = 0;
      }
      window.requestAnimationFrame(() => {
        if (!resultsBox || !resultsBox.isConnected) return;
        if (!filterQuery && targetBtn) {
          resultsBox.scrollTop = Math.max(0, targetBtn.offsetTop);
        }
        window.setTimeout(() => {
          ignoreScroll = false;
        }, 60);
      });
    } catch (err) {
      if (seq !== loadSeq || !resultsBox || !resultsBox.isConnected) return;
      appLogger.warn('DICT_TERMS', 'Falha ao listar termos do dicionário', err);
      resultsBox.innerHTML = '<div class="dct-terms-status">Não foi possível carregar os termos.</div>';
    }
  }

  async function loadPreviousChunk() {
    if (filterQuery || !hasMoreTop || loadingTop || startOffset <= 0 || !resultsBox) return;
    const seq = loadSeq;
    loadingTop = true;

    const nextStart = Math.max(0, startOffset - TERMS_PAGE_SIZE);
    const countToLoad = startOffset - nextStart;

    try {
      const page = await fetchTermsPage(nextStart, countToLoad, '');
      if (seq !== loadSeq || !resultsBox || !resultsBox.isConnected) return;

      const list = Array.isArray(page && page.items) ? page.items : [];
      if (!list.length) {
        hasMoreTop = false;
        return;
      }

      const prevHeight = resultsBox.scrollHeight;
      const prevTop = resultsBox.scrollTop;
      const frag = document.createDocumentFragment();
      for (const it of list) {
        frag.appendChild(createTermButton(it));
      }

      ignoreScroll = true;
      resultsBox.insertBefore(frag, resultsBox.firstChild);
      startOffset = nextStart;
      loadedCount += list.length;
      hasMoreTop = startOffset > 0;

      const deltaHeight = resultsBox.scrollHeight - prevHeight;
      resultsBox.scrollTop = prevTop + deltaHeight;
      window.requestAnimationFrame(() => {
        ignoreScroll = false;
      });
    } catch (err) {
      appLogger.warn('DICT_TERMS', 'Falha ao carregar termos anteriores', err);
    } finally {
      loadingTop = false;
    }
  }

  async function loadNextChunk() {
    if (!hasMoreBottom || loadingBottom || !resultsBox) return;
    const seq = loadSeq;
    loadingBottom = true;

    const nextOffset = startOffset + loadedCount;

    try {
      const page = await fetchTermsPage(nextOffset, TERMS_PAGE_SIZE, filterQuery);
      if (seq !== loadSeq || !resultsBox || !resultsBox.isConnected) return;

      const list = Array.isArray(page && page.items) ? page.items : [];
      if (!list.length) {
        hasMoreBottom = false;
        return;
      }

      const frag = document.createDocumentFragment();
      for (const it of list) {
        frag.appendChild(createTermButton(it));
      }
      resultsBox.appendChild(frag);
      loadedCount += list.length;
      hasMoreBottom = Boolean(page && page.hasMore);
    } catch (err) {
      appLogger.warn('DICT_TERMS', 'Falha ao carregar próximos termos', err);
    } finally {
      loadingBottom = false;
    }
  }

  resultsBox?.addEventListener('scroll', () => {
    if (ignoreScroll || !resultsBox) return;
    if (!filterQuery && hasMoreTop && !loadingTop && resultsBox.scrollTop < 180) {
      loadPreviousChunk();
    }
    const distBottom = resultsBox.scrollHeight - (resultsBox.scrollTop + resultsBox.clientHeight);
    if (hasMoreBottom && !loadingBottom && distBottom < 220) {
      loadNextChunk();
    }
  }, { passive: true });

  resultsBox?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.dct-terms-item');
    if (!btn) return;
    const word = typeof btn.__dictWord === 'string'
      ? btn.__dictWord
      : (btn.textContent || '').trim();
    if (!word.trim()) return;

    closeModal();
    if (store.getActiveMode() !== 'dictionary') {
      store.setActiveMode('dictionary');
    }
    await openDictionaryEntry(word, {
      modulePath: active.path,
      sourceModulePath: isInternal ? active.path : '',
      pushHistory: true,
      fallbackAll: false,
      directWord: true,
      entryRowid: Number(btn.__dictRowid) || 0
    });
  });

  input?.addEventListener('input', () => {
    if (filterTimer) window.clearTimeout(filterTimer);
    filterTimer = window.setTimeout(() => {
      loadInitialWindow(input.value || '');
    }, 180);
  });

  await loadInitialWindow('');
}

function hideSelectionBar() {
  currentSelectedText = '';
  if (selectionBarEl) {
    selectionBarEl.classList.add('hidden');
  }
}

function ensureSelectionBar() {
  if (selectionBarEl) return selectionBarEl;
  const bar = document.createElement('div');
  bar.id = 'selection-lookup-bar';
  bar.className = 'selection-lookup-bar hidden';
  bar.setAttribute('data-bref-skip', '1');
  bar.innerHTML = `
    <button type="button" class="selection-lookup-btn" id="sel-btn-lookup">Dicionário</button>
    <button type="button" class="selection-lookup-btn" id="sel-btn-lookup-all">Todos os dic.</button>
  `;
  document.body.appendChild(bar);

  bar.querySelector('#sel-btn-lookup')?.addEventListener('click', () => {
    const term = currentSelectedText;
    hideSelectionBar();
    if (term && typeof selectionHandlers.onLookup === 'function') {
      selectionHandlers.onLookup(term);
    }
  });

  bar.querySelector('#sel-btn-lookup-all')?.addEventListener('click', () => {
    const term = currentSelectedText;
    hideSelectionBar();
    if (term && typeof selectionHandlers.onLookupAll === 'function') {
      selectionHandlers.onLookupAll(term);
    }
  });

  selectionBarEl = bar;
  return bar;
}

export function initSelectionLookupBar(opts = {}) {
  selectionHandlers = { ...selectionHandlers, ...opts };
  const bar = ensureSelectionBar();

  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection ? window.getSelection() : null;
    const txt = sel && !sel.isCollapsed ? String(sel.toString() || '').trim() : '';
    if (!txt || txt.length > 60) {
      hideSelectionBar();
      return;
    }

    const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    const commonNode = range ? range.commonAncestorContainer : sel.anchorNode;
    const commonEl = commonNode && commonNode.nodeType === 1
      ? commonNode
      : (commonNode && commonNode.parentElement);

    if (commonEl && commonEl.closest('#exegesis-overlay, [data-no-lookup-bar="1"]')) {
      hideSelectionBar();
      return;
    }

    currentSelectedText = txt;
    const rect = range ? range.getBoundingClientRect() : null;
    if (!rect || (!rect.width && !rect.height)) {
      hideSelectionBar();
      return;
    }
    const top = Math.max(54, Math.round(rect.top - 44));
    const left = Math.max(8, Math.min(window.innerWidth - 180, Math.round(rect.left)));
    bar.style.top = `${top}px`;
    bar.style.left = `${left}px`;
    bar.classList.remove('hidden');
  });
}

function bindReaderEvents() {
  if (readerEventsBound) return;
  const container = document.getElementById('reader-content');
  if (!container) return;
  readerEventsBound = true;

  container.addEventListener('click', (ev) => {
    if (store.getActiveMode() !== 'dictionary') return;

    const wikiLink = ev.target.closest('[data-wiki-title]');
    if (wikiLink) {
      const targetTitle = (wikiLink.getAttribute('data-wiki-title') || '').trim();
      if (targetTitle) {
        ev.preventDefault();
        ev.stopPropagation();
        openDictionaryEntry(targetTitle, {
          modulePath: WIKIPEDIA_DICT_PATH,
          pushHistory: true,
          fallbackAll: false,
          directWord: true
        });
      }
      return;
    }

    const imgEl = ev.target.closest('img.dct-img');
    if (imgEl && !imgEl.classList.contains('is-loading') && (imgEl.currentSrc || imgEl.src)) {
      ev.stopPropagation();
      openImageLightbox(imgEl.currentSrc || imgEl.src, imgEl.alt || (currentEntry ? currentEntry.word : ''));
      return;
    }

    const fnBtn = ev.target.closest('.v-fn-btn');
    if (fnBtn && currentEntry && Array.isArray(currentEntry.footnotes)) {
      ev.stopPropagation();
      const fnIdx = Number(fnBtn.getAttribute('data-fn-idx'));
      const noteText = currentEntry.footnotes[fnIdx];
      if (noteText) {
        callbacks.onOpenFootnote(currentEntry.word || 'Nota', noteText);
      }
      return;
    }

    const bibleLink = ev.target.closest('[data-bible-ref]');
    if (bibleLink) {
      ev.preventDefault();
      ev.stopPropagation();
      const attrRaw = bibleLink.getAttribute('data-bible-ref') || '';
      const textRaw = (bibleLink.textContent || '').trim();
      const parsed =
        parseBibleReference(attrRaw, { allowChapterOnly: true }) ||
        parseBibleReference(textRaw, { allowChapterOnly: false, allowNumeric: false });
      if (parsed) {
        callbacks.onNavigateBible(parsed);
      } else {
        callbacks.onToast(`Referência não reconhecida: ${attrRaw || textRaw}`);
      }
      return;
    }

    const dctLink = ev.target.closest('[data-dct-lookup]');
    if (dctLink) {
      const term = (dctLink.getAttribute('data-dct-lookup') || '').trim();
      const modHint = (dctLink.getAttribute('data-dct-module') || '').trim();
      const labelTxt = (dctLink.textContent || '').trim();

      const isExplicitBible = /^#?(?:rx|b|v)[\s.:_-]*(?:\d|[A-Za-zÀ-ÿ])|^tw:\/\/bible|^bible:/i.test(term);
      const bibleTarget = isExplicitBible
        ? parseBibleReference(term, { allowChapterOnly: true })
        : (!modHint
          ? (parseBibleReference(term, { allowChapterOnly: false, allowNumeric: false })
            || parseBibleReference(labelTxt, { allowChapterOnly: false, allowNumeric: false }))
          : null);

      if (bibleTarget) {
        ev.preventDefault();
        ev.stopPropagation();
        callbacks.onNavigateBible(bibleTarget);
        return;
      }

      if (term) {
        ev.preventDefault();
        ev.stopPropagation();
        const active = getActiveModule();
        let resolvedHint = modHint;
        if (!resolvedHint) {
          if (dctLink.classList.contains('dct-link--strong') || /^[GH]\s*0*\d+[a-z]?$/i.test(term)) {
            resolvedHint = 'strong';
          } else if (dctLink.classList.contains('dct-link--morph') || isAnyMorphCode(term)) {
            resolvedHint = 'morph';
          }
        }
        // "Veja também": o verbete apontado abre primeiro no mesmo
        // dicionário do verbete atual; se não existir nele, a busca
        // honesta nos demais continua (fallbackAll).
        const isSeeAlso = dctLink.classList.contains('dct-link--seealso');
        const sameModulePath = isSeeAlso
          ? ((currentEntry && currentEntry.modulePath) || (active ? active.path : ''))
          : '';
        openDictionaryEntry(term, {
          modulePath: sameModulePath && !isWikipediaModule(sameModulePath) ? sameModulePath : '',
          moduleHint: resolvedHint,
          sourceModulePath: active ? active.path : '',
          pushHistory: true,
          fallbackAll: true
        });
      }
      return;
    }

    const fsTag = ev.target.closest('[data-fs], [data-fl], [data-figure], fl');
    if (fsTag) {
      const code = extractFsCodeFromElement(fsTag);
      if (code) {
        ev.stopPropagation();
        const active = getActiveModule();
        openDictionaryEntry(code, {
          moduleHint: 'fs',
          sourceModulePath: active ? active.path : '',
          pushHistory: true,
          fallbackAll: true
        });
        return;
      }
    }

    const strongEl = ev.target.closest('[data-strong]');
    if (strongEl && strongEl.dataset.strong) {
      ev.stopPropagation();
      openDictionaryEntry(strongEl.dataset.strong, {
        moduleHint: 'strong',
        pushHistory: true,
        fallbackAll: true
      });
      return;
    }

    const morphEl = ev.target.closest('[data-morph]');
    if (morphEl && morphEl.dataset.morph) {
      ev.stopPropagation();
      openDictionaryEntry(morphEl.dataset.morph, {
        moduleHint: 'morph',
        pushHistory: true,
        fallbackAll: true
      });
      return;
    }

    const lnEl = ev.target.closest('[data-ln]');
    if (lnEl && lnEl.dataset.ln) {
      const firstDomain = String(lnEl.dataset.ln).split(',')[0].trim();
      if (firstDomain) {
        ev.stopPropagation();
        openDictionaryEntry(firstDomain, {
          moduleHint: 'louw',
          pushHistory: true,
          fallbackAll: true
        });
      }
      return;
    }

    const bdbEl = ev.target.closest('[data-bdb]');
    if (bdbEl && bdbEl.dataset.bdb) {
      ev.stopPropagation();
      openDictionaryEntry(bdbEl.dataset.bdb, {
        moduleHint: 'bdb',
        pushHistory: true,
        fallbackAll: true
      });
      return;
    }

    const twotEl = ev.target.closest('[data-twot]');
    if (twotEl && twotEl.dataset.twot) {
      ev.stopPropagation();
      openDictionaryEntry(twotEl.dataset.twot, {
        moduleHint: 'twot',
        pushHistory: true,
        fallbackAll: true
      });
      return;
    }

    const gkEl = ev.target.closest('[data-gk], [data-hgk]');
    if (gkEl) {
      const code = gkEl.dataset.gk || gkEl.dataset.hgk || '';
      if (code) {
        ev.stopPropagation();
        openDictionaryEntry(code, {
          moduleHint: 'gk',
          pushHistory: true,
          fallbackAll: true
        });
      }
    }
  });
}

export function initDictionaryView(opts = {}) {
  callbacks = { ...callbacks, ...opts };
  ensureCompanionStyles();
  bindReaderEvents();
  syncDictionaryModules(store.getDictionaries());
}

// FIM dictionary-view.js
