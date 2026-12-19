/**
 * Seletor de versão de comparação escolhível (Lote 0 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Regra do Fabio: nas ferramentas novas a comparação NUNCA é a ARC
 * fixa — ele escolhe qualquer Bíblia instalada no aparelho. Padrão =
 * versão ativa de leitura dele; a última escolha fica salva (por tela
 * e como padrão das demais). A regra "ARC só para tradução" continua
 * valendo só para conteúdo traduzido previamente, não para a tela.
 *
 * Também lê o texto limpo de um versículo na versão escolhida
 * (sem Strong/morfologia/notas), com cache leve por sessão.
 */
import { store } from '../core/store.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml
} from './evidence-ui.js';

const STORAGE_KEY = 'gobible_cmp_bible_v1';
const DEFAULT_SCOPE = '__default';

const verseCache = new Map(); // path|livro|cap|ver -> texto limpo
const chapterCache = new Map(); // path|livro|cap -> Promise<Map<ver, texto>>
const MAX_VERSE_CACHE = 400;
const MAX_CHAPTER_CACHE = 48;

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function bibleLabel(mod) {
  if (!mod) return 'Bíblia';
  const abbr = String(mod.abbr || '').trim();
  const title = String(mod.title || mod.fileName || '').trim();
  if (abbr && title && abbr.toLowerCase() !== title.toLowerCase()) {
    return `${abbr} — ${title}`;
  }
  return abbr || title || 'Bíblia';
}

/**
 * Bíblias instaladas no aparelho: [{ path, label, abbr, title }].
 * Funciona com 0, 1 ou dezenas de Bíblias.
 */
export function getComparisonBibleList() {
  let mods = [];
  try {
    if (store && typeof store.getBibles === 'function') {
      mods = store.getBibles() || [];
    }
  } catch (err) { mods = []; }
  if (!mods.length) {
    try {
      const state = store.getState() || {};
      const raw = state.modules || state.bibles || [];
      mods = (Array.isArray(raw) ? raw : [])
        .filter((m) => m && m.resourceKind === 'bible');
    } catch (err) { mods = []; }
  }
  const seen = new Set();
  const out = [];
  for (const mod of mods) {
    const path = String((mod && mod.path) || '').trim();
    if (!path || seen.has(path)) continue;
    seen.add(path);
    out.push({
      path,
      label: bibleLabel(mod),
      abbr: String(mod.abbr || '').trim(),
      title: String(mod.title || '').trim()
    });
  }
  return out;
}

function readSavedChoices() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function activeReadingBiblePath() {
  try {
    const state = store.getState() || {};
    // Nome real no store é activeModulePath; activeBiblePath é aceito
    // por tolerância (plano chamava assim).
    return String(state.activeModulePath || state.activeBiblePath || '').trim();
  } catch (err) {
    return '';
  }
}

/**
 * Caminho da Bíblia de comparação escolhida para a tela (scopeKey).
 * Ordem: escolha salva da tela → última escolha em qualquer tela →
 * versão ativa de leitura → primeira Bíblia instalada. Nunca força
 * uma versão específica. Sem Bíblia instalada, devolve ''.
 */
export function getSelectedComparisonBiblePath(scopeKey = '') {
  const list = getComparisonBibleList();
  if (!list.length) return '';
  const valid = new Set(list.map((b) => b.path));
  const saved = readSavedChoices();
  const candidates = [
    scopeKey ? saved[String(scopeKey)] : '',
    saved[DEFAULT_SCOPE],
    activeReadingBiblePath()
  ];
  for (const candidate of candidates) {
    const path = String(candidate || '').trim();
    if (path && valid.has(path)) return path;
  }
  return list[0].path;
}

/** Salva a escolha da tela (e como última escolha geral). */
export function setSelectedComparisonBiblePath(scopeKey, path) {
  const cleanPath = String(path || '').trim();
  if (!cleanPath) return '';
  try {
    const saved = readSavedChoices();
    if (scopeKey) saved[String(scopeKey)] = cleanPath;
    saved[DEFAULT_SCOPE] = cleanPath;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch (err) { /* armazenamento indisponível: escolha vale na sessão */ }
  return cleanPath;
}

/** Rótulo curto da versão escolhida (para citar na tela). */
export function getComparisonBibleLabel(scopeKey = '') {
  const path = getSelectedComparisonBiblePath(scopeKey);
  const found = getComparisonBibleList().find((b) => b.path === path);
  return found ? found.label : '';
}

/**
 * HTML do seletor: rótulo + <select> com todas as Bíblias instaladas.
 * Sem Bíblia instalada, seletor desativado dizendo o que fazer.
 */
export function renderComparisonBibleSelectHtml(scopeKey = '', {
  id = '', label = 'Versão de comparação'
} = {}) {
  ensureEvidenceUiStyles();
  const list = getComparisonBibleList();
  const selected = getSelectedComparisonBiblePath(scopeKey);
  const idAttr = id ? ` id="${escapeEvidenceHtml(id)}"` : '';
  if (!list.length) {
    return `<label class="ev-field"><span>${escapeEvidenceHtml(label)}</span>
      <select class="ev-select" data-cmp-bible="${escapeEvidenceHtml(scopeKey)}"${idAttr} disabled>
        <option value="">Nenhuma Bíblia instalada</option>
      </select>
      <span class="ev-muted">Instale uma Bíblia no aparelho para ver o texto de comparação aqui.</span>
    </label>`;
  }
  const options = list.map((b) => (
    `<option value="${escapeEvidenceHtml(b.path)}"${b.path === selected ? ' selected' : ''}>${escapeEvidenceHtml(b.label)}</option>`
  )).join('');
  return `<label class="ev-field"><span>${escapeEvidenceHtml(label)}</span>
    <select class="ev-select" data-cmp-bible="${escapeEvidenceHtml(scopeKey)}"${idAttr} aria-label="${escapeEvidenceHtml(label)}">${options}</select>
  </label>`;
}

/**
 * Liga o seletor: trocar salva a escolha e chama onChange(path).
 * Devolve o caminho atualmente selecionado.
 */
export function bindComparisonBibleSelect(root, scopeKey = '', onChange = null) {
  if (!root) return getSelectedComparisonBiblePath(scopeKey);
  const scope = String(scopeKey || '');
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(scope)
    : scope.replace(/["\\]/g, '\\$&');
  const select = root.querySelector(`[data-cmp-bible="${escaped}"]`)
    || root.querySelector('[data-cmp-bible]');
  if (!select) return getSelectedComparisonBiblePath(scopeKey);
  select.addEventListener('change', () => {
    const path = setSelectedComparisonBiblePath(scopeKey, select.value);
    if (typeof onChange === 'function') onChange(path);
  });
  return select.value || getSelectedComparisonBiblePath(scopeKey);
}

// Mesmo saneamento de visual-studio-feasts.js (extractPlainVerse):
// fora Strong/morfologia/notas de rodapé, sobra o texto do versículo.
function extractPlainVerse(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';
  return rawHtml
    .replace(/<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi, '')
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:p|div|li|h[1-6]|tr|td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (m, n) => {
      const code = Number(n);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function findModuleRecord(modulePath) {
  const path = String(modulePath || '').trim();
  if (!path) return null;
  try {
    const bibles = typeof store.getBibles === 'function' ? store.getBibles() : [];
    const hit = (bibles || []).find((m) => m && m.path === path);
    if (hit) return hit;
    const state = store.getState() || {};
    const mods = Array.isArray(state.modules) ? state.modules : [];
    return mods.find((m) => m && m.path === path) || { path };
  } catch (err) {
    return { path };
  }
}

/**
 * Mapa versículo → texto limpo de um capítulo na versão pedida.
 * Capítulo ausente/ilegível devolve mapa vazio (a tela declara).
 */
export function readChapterPlainVerses(modulePath, book, chapter) {
  const path = String(modulePath || '').trim();
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  if (!path || !b || !c) return Promise.resolve(new Map());
  const key = `${path}|${b}|${c}`;
  if (chapterCache.has(key)) return chapterCache.get(key);
  const promise = (async () => {
    const mod = findModuleRecord(path);
    const adapter = mod ? getAdapterForModule(mod) : null;
    if (!adapter || typeof adapter.getChapterVerses !== 'function') {
      return new Map();
    }
    const verses = await adapter.getChapterVerses(path, b, c, {
      showStrongs: false, showMorph: false
    }).catch(() => []);
    const map = new Map();
    for (const v of Array.isArray(verses) ? verses : []) {
      const num = Number(v && v.verse) || 0;
      if (!num) continue;
      const text = extractPlainVerse(v);
      if (text) map.set(num, text);
    }
    return map;
  })();
  lruSet(chapterCache, key, promise, MAX_CHAPTER_CACHE);
  // Falha não fica presa no cache: próxima tentativa relê.
  promise.catch(() => { chapterCache.delete(key); });
  return promise;
}

/**
 * Texto limpo de um versículo na versão de comparação pedida.
 * '' quando a versão não tem o versículo ou não pôde ser lida.
 */
export async function readVersePlainText(modulePath, book, chapter, verse) {
  const path = String(modulePath || '').trim();
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  if (!path || !b || !c || !v) return '';
  const key = `${path}|${b}|${c}|${v}`;
  if (verseCache.has(key)) return verseCache.get(key);
  const chapterMap = await readChapterPlainVerses(path, b, c).catch(() => new Map());
  const text = chapterMap.get(v) || '';
  if (text) lruSet(verseCache, key, text, MAX_VERSE_CACHE);
  return text;
}

/** Limpa os caches de texto (ex.: módulos recarregados). */
export function clearComparisonVerseCache() {
  verseCache.clear();
  chapterCache.clear();
}

/**
 * Carregador coalescido de textos de versículo (lote A13a).
 * Entrada: { getPath: () => caminho da versão escolhida,
 *            onBatchReady: (lote) => void }.
 * Saída: { textFor(book, chapter, verse), clear(), dispose() }.
 * textFor devolve o texto já lido, '' se a versão não tem o
 * versículo, ou null enquanto carrega. Pedidos feitos no mesmo
 * quadro são lidos em lote e disparam UM único onBatchReady —
 * a tela redesenha uma vez, não uma por versículo (tempestade de
 * render() das telas com muitas passagens). Erro de leitura vira
 * '' declarado na tela como "(sem texto nesta versão)", nunca
 * exceção para a tela.
 */
export function createVerseTextLoader({ getPath, onBatchReady } = {}) {
  const cache = new Map(); // path|livro|cap|ver -> texto ('' = sem texto)
  let pending = new Map(); // chave -> pedido aguardando o lote
  let scheduled = false;
  let disposed = false;
  let generation = 0;

  function flush() {
    scheduled = false;
    if (disposed || !pending.size) return;
    const batch = [...pending.values()];
    pending = new Map();
    const gen = generation;
    Promise.all(batch.map(async (req) => {
      try {
        req.text = await readVersePlainText(req.path, req.book, req.chapter, req.verse);
      } catch (err) {
        req.text = '';
      }
      cache.set(req.key, req.text || '');
    })).then(() => {
      if (!disposed && gen === generation && typeof onBatchReady === 'function') {
        onBatchReady(batch);
      }
    });
  }

  return {
    textFor(book, chapter, verse) {
      const path = typeof getPath === 'function' ? String(getPath() || '') : '';
      if (!path || disposed) return null;
      const key = `${path}|${book}|${chapter}|${verse}`;
      if (cache.has(key)) return cache.get(key);
      if (!pending.has(key)) {
        pending.set(key, { key, path, book, chapter, verse, text: null });
      }
      if (!scheduled) {
        scheduled = true;
        if (typeof queueMicrotask === 'function') queueMicrotask(flush);
        else setTimeout(flush, 0);
      }
      return null;
    },
    clear() {
      generation += 1;
      cache.clear();
      pending.clear();
    },
    dispose() {
      disposed = true;
      pending.clear();
    }
  };
}
