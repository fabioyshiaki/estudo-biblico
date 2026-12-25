/**
 * Estúdio Visual → Tópicos de Nave.
 *
 * Índice Tópico de Nave traduzido para pt-BR (padrão ARC, banco local
 * embutido em www/data/nave-topicos-ptbr.json, sem download) no mesmo padrão
 * interativo das outras ferramentas do Estúdio Visual (Parábolas, Milagres,
 * Texto Original): letra A aprovada pelo Fabio em 18/12/2026 no padrão Festas:
 * cartão do versículo atual (texto na versão de comparação escolhida
 * pelo usuário + tópicos em pílulas por peso),
 * faixa de estatísticas, busca e modos sempre visíveis, grade 2 colunas
 * de cartões com barra de peso, régua de letras lateral, rolagem
 * incremental e
 * detalhe do tópico com todos os subtópicos e todas as referências
 * tocáveis (data-bible-ref), filtro por livro, relacionados por
 * referências compartilhadas, favoritos e recentes.
 * O banco já vem no aplicativo e abre offline; a busca encontra em
 * português e pelo nome original em inglês. Crédito/licença visíveis.
 * (Desacordos, Passagens em camadas, atalho Louw-Nida e Virtudes removidos
 * a pedido do Fabio em 16/12/2026; não reintroduzir sem ele pedir.)
 */

import { getBookName, getBookAbbr, clampReference } from '../core/canon.js';
import { store } from '../core/store.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import { normalizeWordKey } from '../formats/analytics-service.js';
import { getDataPackageRecords } from '../formats/data-packages-service.js';
import { getDataPackageById, NAVE_BOOK_ABBR } from '../formats/data-packages-catalog.js';
import { escapeHtml, formatIntBr, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, attachAutoLoadMore } from '../core/auto-load-more.js';

const PKG_ID = 'nave-topicos';
// Plural correto sem "(s)" (padrão dos lotes de aparência).
function pluralNave(n, singular, plural) { return n === 1 ? singular : plural; }
const STATE_KEY = 'estudo_biblico_vs_nave_state_v1';
const PAGE_SIZE = 60;
const PAGE_STEP = 180;
const SUB_REF_PAGE = 60;
// Paleta das Festas (ConteudoVisual.ebapp: meses e datas sagradas),
// reutilizada nas barras do cartão do versículo e dos cartões da grade.
// EE-9: tons escurecidos para o eyebrow categórico manter
// contraste >= 4,5:1 também sobre o fundo sépia.
const FEAST_COLORS = ['#065f46', '#9f1239', '#7c3aed', '#1d4ed8', '#0369a1',
  '#166534', '#115e59', '#4f46e5', '#155e75', '#92400e', '#9a3412', '#854d0e',
  '#be123c', '#7e22ce'];
// EE-9: mesma paleta categórica em variante clara para os temas
// escuros (dark/midnight/oled), onde ela vira cor de texto do
// eyebrow do cartão e precisa de contraste >= 4,5:1.
const FEAST_COLORS_DARK = ['#34d399', '#fb7185', '#c4b5fd', '#93c5fd', '#38bdf8',
  '#6ee7b7', '#2dd4bf', '#a5b4fc', '#22d3ee', '#fbbf24', '#fb923c', '#fcd34d',
  '#fda4af', '#d8b4fe'];

function feastColors() {
  const dark = typeof document !== 'undefined'
    && document.documentElement.getAttribute('data-theme-mode') === 'dark';
  return dark ? FEAST_COLORS_DARK : FEAST_COLORS;
}

function topicColor(topic) {
  let hash = 0;
  const key = String(topic.id || topic.name || '');
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const colors = feastColors();
  return colors[hash % colors.length];
}

const SORTS = [
  { id: 'alpha', label: 'A–Z' },
  { id: 'refs', label: 'Mais referências' },
  { id: 'book', label: 'Livro atual' },
  { id: 'favs', label: 'Favoritos' }
];

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    const obj = raw ? JSON.parse(raw) : null;
    return obj && typeof obj === 'object' ? obj : {};
  } catch (err) {
    return {};
  }
}

const persisted = loadPersistedState();

// Estado preservado entre aberturas da aba (busca, letra, ordem, rolagem).
const naveState = {
  query: typeof persisted.query === 'string' ? persisted.query : '',
  letter: typeof persisted.letter === 'string' ? persisted.letter : '',
  sort: SORTS.some((x) => x.id === persisted.sort) ? persisted.sort : 'alpha',
  visibleCount: PAGE_SIZE,
  view: 'home', // 'home' | 'topic'
  topicId: '',
  history: [],
  detailBook: 0,
  detailBooksExpanded: false,
  openSubs: new Set(),
  subRefLimits: new Map(),
  listScrollTop: 0
};

function persistState(favorites, recents) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({
      favorites,
      recents,
      query: naveState.query,
      letter: naveState.letter,
      sort: naveState.sort
    }));
  } catch (err) { /* ignora */ }
}

function ensureNaveStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-nave-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-nave-styles';
  style.textContent = `
    :root { --nave-teal: #0d9488; }
    [data-theme-mode="dark"] { --nave-teal: #2dd4bf; }
    .vs-nave-muted { color: var(--text-muted, #626d7a); font-size: 12.5px; }
    .vs-nave-letters { display: flex; gap: 5px; flex-wrap: wrap; }
    .vs-nave-letter { min-width: 34px; justify-content: center; padding: 5px 7px; }
    .vs-nave-letter small { opacity: .65; font-weight: 700; }
    .vs-nave-rows { display: flex; flex-direction: column; gap: 6px; }
    .vs-nave-letter-head {
      font-size: 12px; font-weight: 800; letter-spacing: .06em;
      color: var(--accent, #2561a0); margin-top: 8px; grid-column: 1 / -1;
    }
    .vs-nave-row {
      display: flex; align-items: stretch; gap: 6px;
    }
    .vs-nave-row-main {
      flex: 1; min-width: 0; text-align: left; cursor: pointer;
      border: 1px solid var(--border, rgba(0,0,0,.11)); border-radius: 10px;
      background: var(--bg-app, #f7f5f0); color: var(--text-main, #1f242b);
      padding: 9px 11px; display: flex; flex-direction: column; gap: 4px;
    }
    .vs-nave-row-main:active { transform: scale(.995); }
    .vs-nave-row-head {
      display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
    }
    .vs-nave-row-name { font-weight: 800; font-size: 13.5px; overflow-wrap: anywhere; }
    .vs-nave-row-meta { font-size: var(--fs-1, 12px); color: var(--text-muted, #626d7a); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .vs-nave-row-sub { font-size: 12px; color: var(--text-muted, #626d7a); overflow-wrap: anywhere; }
    .vs-nave-track { display: block; height: 6px; border-radius: 999px; background: rgba(128,128,128,.18); overflow: hidden; }
    .vs-nave-fill { display: block; height: 100%; border-radius: 999px; background: var(--accent, #2561a0); }
    .vs-nave-fav {
      width: 42px; border-radius: 10px; cursor: pointer; font-size: 17px; line-height: 1;
      border: 1px solid var(--border, rgba(0,0,0,.11));
      background: var(--bg-app, #f7f5f0); color: var(--text-muted, #626d7a);
    }
    .vs-nave-fav.is-fav { color: var(--ev-inferencia, #b45309); border-color: var(--ev-inferencia, #b45309); }
    .vs-nave-ref-chip {
      display: inline-block; margin: 2px; padding: 6px 12px; min-height: 36px; border-radius: 999px;
      border: 1px solid var(--border, rgba(0,0,0,.18)); background: transparent;
      color: inherit; cursor: pointer; font-size: 12.5px; font-family: inherit;
    }
    .vs-nave-topic-chip { margin: 2px; }
    .vs-nave-sub {
      border: 1px solid var(--border, rgba(0,0,0,.11)); border-radius: 10px;
      background: var(--bg-app, #f7f5f0); padding: 9px 11px;
    }
    .vs-nave-sub-head {
      width: 100%; display: flex; align-items: baseline; justify-content: space-between;
      gap: 8px; background: none; border: none; padding: 0; cursor: pointer;
      color: var(--text-main, #1f242b); text-align: left;
    }
    .vs-nave-sub-label { font-weight: 800; font-size: 13px; overflow-wrap: anywhere; }
    .vs-nave-sub-desc { font-size: 12.5px; color: var(--text-muted, #626d7a); margin-top: 3px; overflow-wrap: anywhere; }
    .vs-nave-refs { margin-top: 7px; }
    .vs-nave-stats {
      display: flex; align-items: center; justify-content: space-between;
      gap: 10px; flex-wrap: wrap; font-weight: 800; color: var(--accent, #2561a0);
    }
    .vs-nave-verse-text { font-style: italic; color: var(--text-muted, #626d7a); }
    .vs-nave-verse-topics {
      display: grid; grid-template-columns: 1fr 1fr; column-gap: 26px;
      margin-top: 6px;
    }
    .vs-nave-verse-col { display: flex; flex-direction: column; min-width: 0; }
    .vs-nave-verse-col + .vs-nave-verse-col {
      border-left: 1px solid var(--border, rgba(0,0,0,.11)); padding-left: 26px;
    }
    .vs-nave-verse-row {
      width: 100%; text-align: left; cursor: pointer; border: none; background: none;
      color: var(--text-main, #1f242b); font-family: inherit; padding: 7px 0 8px;
      display: flex; flex-direction: column; gap: 5px;
    }
    .vs-nave-verse-row:active { transform: scale(.995); }
    .vs-nave-verse-row-head {
      display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
    }
    .vs-nave-verse-row-name {
      font-weight: 800; font-size: 14.5px; text-transform: uppercase;
      overflow-wrap: anywhere;
    }
    .vs-nave-verse-row-count {
      font-weight: 800; font-size: 14.5px; color: var(--accent, #2561a0);
      font-variant-numeric: tabular-nums; white-space: nowrap;
    }
    .vs-nave-verse-track {
      display: block; height: 5px; border-radius: 999px;
      background: rgba(128,128,128,.16); overflow: hidden;
    }
    .vs-nave-verse-fill { display: block; height: 100%; border-radius: 999px; }
    @media (max-width: 560px) {
      .vs-nave-verse-topics { grid-template-columns: 1fr; }
      .vs-nave-verse-col + .vs-nave-verse-col {
        border-left: none; padding-left: 0;
      }
    }
    .vs-nave-grid-wrap { display: flex; gap: 9px; align-items: flex-start; }
    .vs-nave-grid {
      flex: 1; min-width: 0; display: grid;
      grid-template-columns: repeat(auto-fit,minmax(255px,1fr)); gap: 9px;
    }
    .vs-nave-card { cursor: pointer; }
    .vs-nave-card:active { transform: scale(.995); }
    .vs-nave-card-star {
      border: none; background: none; cursor: pointer; font-size: 19px;
      line-height: 1; padding: 8px; min-width: 36px; min-height: 36px; color: var(--text-muted, #626d7a);
    }
    .vs-nave-card-star.is-fav { color: var(--ev-inferencia, #b45309); }
    .vs-nave-ruler {
      display: flex; flex-direction: column; align-items: center; gap: 1px;
      position: sticky; top: 0; padding-top: 2px;
    }
    .vs-nave-ruler button {
      border: none; background: none; cursor: pointer; width: 30px; height: 26px;
      border-radius: 999px; font-size: var(--fs-1, 12px); font-weight: 700;
      color: var(--text-muted, #626d7a); padding: 0; font-family: inherit;
    }
    .vs-nave-ruler button.is-active { background: var(--accent, #2561a0); color: var(--accent-text, #ffffff); }
    .vs-nave-ruler button:disabled { opacity: .35; cursor: default; }

    .vs-nave-detail-title { font-size: 20px; font-weight: 800; overflow-wrap: anywhere; }
    .vs-nave-books { display: grid; grid-template-columns: 1fr 1fr; column-gap: 26px; margin-top: 4px; }
    .vs-nave-books-col { display: flex; flex-direction: column; min-width: 0; }
    .vs-nave-book-row {
      width: 100%; text-align: left; cursor: pointer; border: none; background: none;
      color: var(--text-main, #1f242b); font-family: inherit; padding: 6px 6px 7px;
      border-radius: 8px; display: flex; flex-direction: column; gap: 4px;
    }
    .vs-nave-book-row:active { transform: scale(.995); }
    .vs-nave-book-row.is-active { background: var(--accent-soft, rgba(37,99,235,.10)); outline: 1.5px solid var(--accent, #2561a0); }
    .vs-nave-book-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
    .vs-nave-book-name { font-weight: 700; font-size: 14px; overflow-wrap: anywhere; }
    .vs-nave-book-count { font-weight: 800; font-size: 14px; color: var(--accent, #2561a0); font-variant-numeric: tabular-nums; }
    .vs-nave-cat-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(255px,1fr)); gap: 9px; }
    .vs-nave-cat-card { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
    .vs-nave-cat-card.is-open { grid-column: 1 / -1; }
    .vs-nave-cat-head {
      width: 100%; text-align: left; cursor: pointer; border: none; background: none;
      color: var(--text-main, #1f242b); font-family: inherit; padding: 0;
      display: flex; flex-direction: column; gap: 5px;
    }
    .vs-nave-cat-eyebrow { font-size: 12px; font-weight: 700; text-transform: uppercase; overflow-wrap: anywhere; }
    .vs-nave-cat-title { font-weight: 800; font-size: 15px; overflow-wrap: anywhere; }
    .vs-nave-cat-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .vs-nave-cat-meta .vs-nave-track { flex: 0 1 46%; }
    .vs-nave-pairs { display: grid; grid-template-columns: 1fr 1fr; column-gap: 26px; row-gap: 8px; margin-top: 8px; }
    .vs-nave-pair { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
    .vs-nave-pair-arrow { color: var(--text-muted, #626d7a); font-weight: 700; }
    .vs-nave-ref-chip.is-pair-from { border-color: var(--accent, #2561a0); color: var(--accent, #2561a0); font-weight: 700; }
    .vs-nave-ref-chip.is-pair-to { border-color: var(--nave-teal); color: var(--nave-teal); font-weight: 700; }
    .vs-nave-text-btn { border: none; background: none; cursor: pointer; font-family: inherit; font-size: 12.5px; color: var(--accent, #2561a0); font-weight: 700; padding: 6px 8px; min-height: 36px; }
    @media (max-width: 560px) {
      .vs-nave-books, .vs-nave-pairs { grid-template-columns: 1fr; }
    }
    .vs-nave-bar-btn {
      width: 100%; text-align: left; cursor: pointer; border: none; background: none;
      color: var(--text-main, #1f242b); padding: 4px 2px;
      display: flex; flex-direction: column; gap: 3px;
    }
  `;
  document.head.appendChild(style);
}

function refChip(ref) {
  const label = `${getBookAbbr(ref.book)} ${ref.chapter}:${ref.verse}`;
  return `<button type="button" class="vs-nave-ref-chip" data-bible-ref="${ref.book}.${ref.chapter}.${ref.verse}">${escapeHtml(label)}</button>`;
}

function topicLetter(name) {
  // Letra do índice pelo nome traduzido, sem acento (Á -> A, Ç -> C).
  const plain = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const m = /[A-Za-z]/.exec(plain);
  return m ? m[0].toUpperCase() : '#';
}

/**
 * Expande o refsText de um subtópico em todos os versículos citados
 * ("Ex32:19,25; Jud21:19-21" -> 19, 25, 19, 20, 21). As refs guardadas
 * são só a âncora de cada trecho; sem expandir, versículo interno de
 * intervalo ou depois da vírgula nunca aparece em "tópicos deste
 * versículo". Guardas contra os 3 segmentos malformados da fonte
 * (ex.: "Job25:1-626:1-14").
 */
export function expandNaveRefsText(text) {
  const out = [];
  forEachExpandedNaveRef(text, (book, chapter, verse) => out.push({ book, chapter, verse }));
  return out;
}

function forEachExpandedNaveRef(text, fn) {
  String(text || '').split(';').forEach((part) => {
    const m = /^\s*([1-3]?[A-Za-z]+)\s*(\d+):(.+)$/.exec(part);
    if (!m) return;
    const book = NAVE_BOOK_ABBR[m[1]];
    const chapter = Number(m[2]);
    if (!book || chapter < 1 || chapter > 150) return;
    m[3].split(',').forEach((item) => {
      const vm = /^\s*(\d+)(?:-(\d+))?\s*$/.exec(item);
      if (!vm) return;
      const start = Number(vm[1]);
      const end = vm[2] ? Number(vm[2]) : start;
      if (start < 1 || end < start || end > 176) return;
      for (let verse = start; verse <= end; verse += 1) fn(book, chapter, verse);
    });
  });
}

/** Índices derivados dos registros (construídos uma vez por carregamento). */
export function buildNaveIndex(records) {
  const byId = new Map();
  const letterCounts = new Map();
  const verseTopics = new Map(); // expandido: "livro.cap.vers" -> Set<topicId>
  const anchorTopics = new Map(); // âncoras: idem, p/ relacionados
  let subtopicCount = 0;
  let refCount = 0;
  records.forEach((r) => {
    byId.set(r.id, r);
    const letter = topicLetter(r.name);
    letterCounts.set(letter, (letterCounts.get(letter) || 0) + 1);
    r._letter = letter;
    r._nameKey = normalizeWordKey(r.name);
    r._nameOriginalKey = normalizeWordKey(r.nameOriginal || '');
    // Busca em português e pelo nome/subtópico original em inglês.
    r._haystack = normalizeWordKey(
      `${r.name} ${r.nameOriginal || ''} ${r.subtopics.map((s) => `${s.label} ${s.description} ${s.labelOriginal || ''} ${s.descriptionOriginal || ''}`).join(' ')}`
    );
    subtopicCount += r.subtopics.length;
    const anchorVerses = new Set();
    r.subtopics.forEach((s) => {
      s.refs.forEach((ref) => {
        refCount += 1;
        const key = `${ref.book}.${ref.chapter}.${ref.verse}`;
        anchorVerses.add(key);
        let set = anchorTopics.get(key);
        if (!set) { set = new Set(); anchorTopics.set(key, set); }
        set.add(r.id);
      });
      forEachExpandedNaveRef(s.refsText, (book, chapter, verse) => {
        const key = `${book}.${chapter}.${verse}`;
        let set = verseTopics.get(key);
        if (!set) { set = new Set(); verseTopics.set(key, set); }
        set.add(r.id);
      });
    });
    r._anchorCount = anchorVerses.size;
  });
  const byRefs = [...records].sort((a, b) => (b.refCount - a.refCount) || a.name.localeCompare(b.name, 'pt-BR'));
  return {
    records,
    byId,
    letterCounts,
    verseTopics,
    anchorTopics,
    subtopicCount,
    refCount,
    maxRefCount: byRefs.length ? byRefs[0].refCount : 1,
    topTopics: byRefs.slice(0, 8),
    bookCountsCache: new Map()
  };
}

/** Referências de um tópico por livro (Map livro -> nº), com cache. */
export function topicBookCounts(index, topic) {
  let counts = index.bookCountsCache.get(topic.id);
  if (counts) return counts;
  counts = new Map();
  topic.subtopics.forEach((s) => s.refs.forEach((ref) => {
    counts.set(ref.book, (counts.get(ref.book) || 0) + 1);
  }));
  index.bookCountsCache.set(topic.id, counts);
  return counts;
}

/** Tópicos relacionados: compartilham versículos com este (top por nº compartilhado). */
export function relatedTopics(index, topic, limit = 12) {
  const shared = new Map(); // topicId -> nº de versículos em comum
  const seenVerses = new Set();
  topic.subtopics.forEach((s) => s.refs.forEach((ref) => {
    const key = `${ref.book}.${ref.chapter}.${ref.verse}`;
    if (seenVerses.has(key)) return;
    seenVerses.add(key);
    const set = index.anchorTopics.get(key);
    if (!set) return;
    set.forEach((id) => {
      if (id !== topic.id) shared.set(id, (shared.get(id) || 0) + 1);
    });
  }));
  // Híbrido: contagem bruta põe GOD/JESUS no topo de tudo; cosseno sozinho
  // promove tópico minúsculo com 1 versículo em comum. Exige >=2 em comum
  // quando existir e ordena por cosseno (Ochiai sobre âncoras distintas).
  let candidates = [...shared.entries()]
    .map(([id, count]) => ({ topic: index.byId.get(id), count }))
    .filter((x) => x.topic);
  const strong = candidates.filter((x) => x.count >= 2);
  if (strong.length) candidates = strong;
  const selfAnchors = Math.max(1, topic._anchorCount || topic.refCount || 1);
  candidates.forEach((x) => {
    x.score = x.count / Math.sqrt(selfAnchors * Math.max(1, x.topic._anchorCount || x.topic.refCount || 1));
  });
  return candidates
    .sort((a, b) => (b.score - a.score) || (b.count - a.count) || a.topic.name.localeCompare(b.topic.name, 'pt-BR'))
    .slice(0, limit);
}

let cachedIndex = null;
let cachedIndexRecords = null;

export function renderSemanticExplorer(container, {
  book: rawBook = 40,
  chapter: rawChapter = 1,
  verse: rawVerse = 1,
  docked = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null
} = {}) {
  if (!container) return () => {};
  // Referência do cartão sempre válida (Malaquias 1:18 não existe: o
  // capítulo tem 14 versículos na ARC). Livro/capítulo/versículo são
  // limitados ao cânon antes de qualquer uso — título, tópicos e texto.
  const { book, chapter, verse } = clampReference(rawBook, rawChapter, rawVerse);
  ensureVisualStudioStyles();
  ensureNaveStyles();

  const state = naveState;
  let destroyed = false;
  let index = null;
  let sentinelCleanup = null;
  let bookTopicCountCache = null;
  let favorites = Array.isArray(persisted.favorites) ? persisted.favorites.map(String) : [];
  let recents = Array.isArray(persisted.recents) ? persisted.recents.map(String) : [];

  function creditHtml() {
    const pkg = getDataPackageById(PKG_ID);
    if (!pkg) return '';
    return `<p class="vs-nave-muted">Fonte: ${escapeHtml(pkg.credit || '')} • Licença: ${escapeHtml(pkg.license || '')}
      ${pkg.sourceUrl ? `• <a href="${escapeHtml(pkg.sourceUrl)}" target="_blank" rel="noopener noreferrer">fonte oficial</a>` : ''}</p>`;
  }

  function notifyTopControls(rebuildDropdown = true) {
    persistState(favorites, recents);
    if (docked && typeof syncTopControls === 'function') syncTopControls({ rebuildDropdown });
  }

  function hasActiveFilters() {
    return Boolean(state.query.trim() || state.letter || state.sort !== 'alpha');
  }

  function clearFilters() {
    state.query = '';
    state.letter = '';
    state.sort = 'alpha';
    state.visibleCount = PAGE_SIZE;
  }

  // Controles do Nave só no menu da 2ª caixa (Fabio, 18/12/2026: na tela
  // repetiam o menu). Busca, modos, Limpar, favoritos e recentes vivem
  // aqui; a tela fica com faixa, cartão do versículo e grade.
  function buildControlsHtml() {
    const favIds = index ? favorites.filter((id) => index.byId.has(id)) : [];
    const recentIds = index ? recents.filter((id) => index.byId.has(id)) : [];
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-nave-muted">${index ? `${formatIntBr(index.records.length)} ${pluralNave(index.records.length, 'tópico', 'tópicos')} no índice` : ''}</span>
          ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" data-nave-clear>Limpar</button>' : ''}
        </div>
        <div class="vs-controls-grid">
          <input type="search" class="vs-select" data-nave-query value="${escapeHtml(state.query)}"
            placeholder="Buscar tópico ou subtópico — PT ou EN…" autocomplete="off" />
        </div>
        <div class="vs-seg-row" role="group" aria-label="Ordenação">
          ${SORTS.map((s) => `
            <button type="button" class="vs-chip-btn${state.sort === s.id ? ' is-active' : ''}" data-nave-sort="${s.id}">${escapeHtml(s.label)}</button>
          `).join('')}
        </div>
        ${favIds.length ? `
          <div class="vs-card-head"><span class="vs-card-title">Favoritos (${formatIntBr(favIds.length)})</span></div>
          <div>${topicChipsHtml(favIds, 'data-nave-menu-topic')}</div>` : ''}
        ${recentIds.length ? `
          <div class="vs-card-head"><span class="vs-card-title">Recentes</span></div>
          <div>${topicChipsHtml(recentIds, 'data-nave-menu-topic')}</div>` : ''}
      </section>`;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('[data-nave-query]')?.addEventListener('input', (ev) => {
      state.query = ev.target.value || '';
      state.visibleCount = PAGE_SIZE;
      state.view = 'home';
      state.topicId = '';
      state.history = [];
      notifyTopControls(false);
      renderHome();
      if (!isDropdown) {
        const input = container.querySelector('[data-nave-query]');
        if (input) {
          input.focus();
          try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) { /* ignora */ }
        }
      }
    });
    scopeRoot.querySelectorAll('[data-nave-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sort = btn.getAttribute('data-nave-sort') || 'alpha';
        state.visibleCount = PAGE_SIZE;
        state.view = 'home';
        state.topicId = '';
        state.history = [];
        notifyTopControls(true);
        renderHome();
      });
    });
    // Letras só na régua lateral (ligada em renderHome); aqui seria
    // ligação dupla e o toque se cancelaria.
    scopeRoot.querySelectorAll('[data-nave-letter]:not(.vs-nave-ruler [data-nave-letter])').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.letter = btn.getAttribute('data-nave-letter') || '';
        state.visibleCount = PAGE_SIZE;
        state.view = 'home';
        state.topicId = '';
        state.history = [];
        notifyTopControls(true);
        renderHome();
      });
    });
    scopeRoot.querySelectorAll('[data-nave-menu-topic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof closeTopControls === 'function') closeTopControls();
        openTopic(btn.getAttribute('data-nave-menu-topic'));
      });
    });
    scopeRoot.querySelector('[data-nave-clear]')?.addEventListener('click', () => {
      clearFilters();
      state.view = 'home';
      state.topicId = '';
      state.history = [];
      notifyTopControls(true);
      renderHome();
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        if (state.view === 'topic' && index) {
          const topic = index.byId.get(state.topicId);
          if (topic) return topic.name;
        }
        const parts = [];
        if (state.letter) parts.push(`Letra ${state.letter}`);
        if (state.sort !== 'alpha') {
          const sort = SORTS.find((s) => s.id === state.sort);
          if (sort) parts.push(sort.label);
        }
        if (state.query.trim()) parts.push(`"${state.query.trim()}"`);
        return parts.length ? parts.join(' • ') : 'Todos os tópicos (A–Z)';
      },
      hasDot: hasActiveFilters,
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  async function ensurePackage() {
    // Banco traduzido em módulo de Aplicações no tablet. Sem o módulo,
    // erro honesto em pt-BR com arquivo/pasta e "Tentar de novo".
    const records = await getDataPackageRecords(PKG_ID);
    if (!records || !records.length) {
      throw new Error('Falta o módulo do Índice Tópico de Nave neste aparelho. Ele baixa sozinho da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.');
    }
    return records;
  }

  function isFavorite(id) {
    return favorites.includes(id);
  }

  function toggleFavorite(id) {
    favorites = isFavorite(id) ? favorites.filter((x) => x !== id) : [...favorites, id];
    persistState(favorites, recents);
  }

  function pushRecent(id) {
    recents = [id, ...recents.filter((x) => x !== id)].slice(0, 12);
    persistState(favorites, recents);
  }

  function filteredTopics() {
    const queryKey = normalizeWordKey(state.query);
    let list = index.records;
    if (state.sort === 'favs') list = list.filter((r) => isFavorite(r.id));
    if (state.letter) list = list.filter((r) => r._letter === state.letter);
    if (queryKey) {
      const scored = [];
      list.forEach((r) => {
        let rank = -1;
        if (r._nameKey.startsWith(queryKey) || (r._nameOriginalKey && r._nameOriginalKey.startsWith(queryKey))) rank = 0;
        else if (r._nameKey.includes(queryKey) || (r._nameOriginalKey && r._nameOriginalKey.includes(queryKey))) rank = 1;
        else if (r._haystack.includes(queryKey)) rank = 2;
        if (rank >= 0) scored.push({ r, rank });
      });
      scored.sort((a, b) => (a.rank - b.rank) || a.r.name.localeCompare(b.r.name, 'pt-BR'));
      return scored.map((x) => x.r);
    }
    if (state.sort === 'refs') {
      return [...list].sort((a, b) => (b.refCount - a.refCount) || a.name.localeCompare(b.name, 'pt-BR'));
    }
    if (state.sort === 'book') {
      return list
        .map((r) => ({ r, inBook: topicBookCounts(index, r).get(book) || 0 }))
        .filter((x) => x.inBook > 0)
        .sort((a, b) => (b.inBook - a.inBook) || a.r.name.localeCompare(b.r.name, 'pt-BR'))
        .map((x) => x.r);
    }
    return list; // já vem A–Z da normalização
  }

  function matchedSubtopic(topic) {
    const queryKey = normalizeWordKey(state.query);
    if (!queryKey || topic._nameKey.includes(queryKey)) return null;
    return topic.subtopics.find((s) =>
      normalizeWordKey(`${s.label} ${s.description} ${s.labelOriginal || ''} ${s.descriptionOriginal || ''}`).includes(queryKey)) || null;
  }

  // Cartão da grade no padrão Festas, replicado com exatidão de
  // visual-studio-feasts.js: padding:12px, radius:10px, borda
  // var(--border), barra esquerda 4px colorida, fundo var(--bg-app),
  // gap:5px; categoria 12px/700 maiúsculas na cor.
  let verseTopicIdSet = new Set();
  function topicRowHtml(topic) {
    const pct = Math.max(2, Math.round((topic.refCount / index.maxRefCount) * 100));
    const inBook = state.sort === 'book' ? (topicBookCounts(index, topic).get(book) || 0) : 0;
    const matched = matchedSubtopic(topic);
    const fav = isFavorite(topic.id);
    const cor = topicColor(topic);
    const categoria = verseTopicIdSet.has(topic.id) ? 'No versículo'
      : fav ? 'Favorito'
        : recents.includes(topic.id) ? 'Recente'
          : state.sort === 'refs' ? 'Mais referências' : `Letra ${topic._letter}`;
    return `
      <article class="vs-nave-card" data-nave-topic="${escapeHtml(topic.id)}" role="button" tabindex="0"
        style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${cor};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${cor};">${escapeHtml(categoria)}</span>
          <button type="button" class="vs-nave-card-star${fav ? ' is-fav' : ''}" data-nave-fav="${escapeHtml(topic.id)}"
            title="${fav ? 'Remover dos favoritos' : 'Favoritar'}" aria-label="${fav ? 'Remover dos favoritos' : 'Favoritar'}">${fav ? '★' : '☆'}</button>
        </div>
        <strong>${escapeHtml(topic.name)}</strong>
        <div style="font-size:12.5px;font-weight:600;color:var(--text-muted);">${formatIntBr(topic.subtopics.length)} ${pluralNave(topic.subtopics.length, 'subtópico', 'subtópicos')} • ${formatIntBr(topic.refCount)} ${pluralNave(topic.refCount, 'referência', 'referências')}${inBook ? ` • ${formatIntBr(inBook)} em ${escapeHtml(getBookAbbr(book))}` : ''}</div>
        ${matched ? `<div class="vs-nave-row-sub">↳ ${escapeHtml(matched.label)}${matched.description && matched.description !== matched.label ? ` — ${escapeHtml(matched.description)}` : ''}</div>` : ''}
        <span class="vs-nave-track"><span class="vs-nave-fill" style="width:${pct}%;background:${cor};"></span></span>
      </article>`;
  }

  function topicChipsHtml(ids, attr = 'data-nave-topic') {
    return ids
      .map((id) => index.byId.get(id))
      .filter(Boolean)
      .map((t) => `<button type="button" class="vs-chip-btn vs-nave-topic-chip" ${attr}="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${formatIntBr(t.refCount)})</button>`)
      .join(' ');
  }

  // Cartão do versículo, variante D2 aprovada pelo Fabio em imagem
  // (18/12/2026): duas colunas de linhas ordenadas por peso (primeira
  // metade à esquerda, resto à direita, divisor vertical), nome forte
  // e neutro, contagem à direita e barra fina de peso na cor que o
  // tópico tem na grade abaixo. A barra usa raiz quadrada sobre o
  // maior peso do versículo para os tópicos pequenos não sumirem.
  function verseTopicsHtml(ids) {
    const topics = ids.map((id) => index.byId.get(id)).filter(Boolean);
    if (!topics.length) return '';
    const max = Math.max(...topics.map((t) => t.refCount), 1);
    const rowHtml = (t) => {
      const pct = Math.max(4, Math.round(Math.sqrt(t.refCount / max) * 100));
      return `<button type="button" class="vs-nave-verse-row" data-nave-topic="${escapeHtml(t.id)}">
          <span class="vs-nave-verse-row-head">
            <span class="vs-nave-verse-row-name">${escapeHtml(t.name)}</span>
            <span class="vs-nave-verse-row-count">${formatIntBr(t.refCount)}</span>
          </span>
          <span class="vs-nave-verse-track"><span class="vs-nave-verse-fill" style="width:${pct}%;background:${topicColor(t)};"></span></span>
        </button>`;
    };
    const half = Math.ceil(topics.length / 2);
    const cols = [topics.slice(0, half), topics.slice(half)].filter((c) => c.length);
    return `<div class="vs-nave-verse-topics">${cols
      .map((col) => `<div class="vs-nave-verse-col">${col.map(rowHtml).join('')}</div>`)
      .join('')}</div>`;
  }

  // Texto do versículo atual na versão de comparação ESCOLHIDA pelo
  // usuário (lote A18b; regra do Fabio: comparação nunca é a ARC
  // fixa — qualquer Bíblia instalada, padrão = versão de leitura).
  // Os nomes dos tópicos continuam traduzidos no padrão ARC, que é
  // regra de tradução, não de comparação. Sem Bíblia instalada ou
  // sem texto do versículo na versão escolhida, aviso honesto.
  const CMP_SCOPE = 'nave-topicos';
  let cmpVerse = null; // null = ainda não tentou; {status, text, label}
  let cmpSeq = 0;
  async function loadComparisonVerseText() {
    const mySeq = ++cmpSeq;
    const path = getSelectedComparisonBiblePath(CMP_SCOPE);
    const label = getComparisonBibleLabel(CMP_SCOPE);
    if (!path) {
      cmpVerse = { status: 'no-module', text: '', label };
      return cmpVerse;
    }
    cmpVerse = { status: 'loading', text: '', label };
    try {
      const text = await readVersePlainText(path, book, chapter, verse);
      if (mySeq !== cmpSeq) return cmpVerse;
      cmpVerse = text
        ? { status: 'ok', text, label }
        : { status: 'no-verse', text: '', label };
    } catch (err) {
      if (mySeq !== cmpSeq) return cmpVerse;
      cmpVerse = { status: 'error', text: '', label };
    }
    return cmpVerse;
  }

  function comparisonVerseMessage(result) {
    if (!result || result.status === 'loading') {
      return 'Carregando o texto na versão escolhida…';
    }
    if (result.status === 'ok') return `“${result.text}” (${result.label})`;
    if (result.status === 'no-module') {
      return 'Nenhuma Bíblia instalada para mostrar o texto deste versículo.';
    }
    if (result.status === 'no-verse') {
      return `Este versículo não tem texto na versão escolhida (${result.label}).`;
    }
    return 'Não foi possível ler o texto na versão escolhida agora.';
  }

  function refreshComparisonVerseLine() {
    const el = container.querySelector('[data-nave-verse-text]');
    if (el) el.textContent = comparisonVerseMessage(cmpVerse);
    loadComparisonVerseText().then((result) => {
      if (destroyed) return;
      const line = container.querySelector('[data-nave-verse-text]');
      if (line) line.textContent = comparisonVerseMessage(result);
    });
  }

  function renderHome() {
    if (destroyed || !index) return;
    state.view = 'home';
    const list = filteredTopics();
    const visible = list.slice(0, state.visibleCount);
    const verseTopicIds = [...(index.verseTopics.get(`${book}.${chapter}.${verse}`) || [])]
      .sort((a, b) => (index.byId.get(b).refCount - index.byId.get(a).refCount)
        || index.byId.get(a).name.localeCompare(index.byId.get(b).name, 'pt-BR'));
    verseTopicIdSet = new Set(verseTopicIds);
    if (bookTopicCountCache === null) {
      bookTopicCountCache = index.records
        .filter((r) => (topicBookCounts(index, r).get(book) || 0) > 0).length;
    }
    const bookTopicCount = bookTopicCountCache;
    // Sem a barra de duas caixas (não acoplado), não há menu da 2ª caixa:
    // controles/recentes voltam para a tela só nesse caso, como nas
    // outras abas do Estúdio Visual. Acoplado, ficam só no menu.
    const favIds = favorites.filter((id) => index.byId.has(id));
    const recentIds = recents.filter((id) => index.byId.has(id));
    let lastLetter = '';
    const rowsHtml = visible.map((topic) => {
      let head = '';
      if (state.sort === 'alpha' && !state.query.trim() && topic._letter !== lastLetter) {
        lastLetter = topic._letter;
        head = `<div class="vs-nave-letter-head">${escapeHtml(lastLetter)} — ${formatIntBr(index.letterCounts.get(lastLetter) || 0)} ${pluralNave(index.letterCounts.get(lastLetter) || 0, 'tópico', 'tópicos')}</div>`;
      }
      return head + topicRowHtml(topic);
    }).join('');

    const rulerHtml = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => {
      const count = index.letterCounts.get(letter) || 0;
      return `<button type="button" data-nave-letter="${letter}" ${count ? '' : 'disabled'}
        class="${state.letter === letter ? 'is-active' : ''}" title="${letter} — ${formatIntBr(count)} ${pluralNave(count, 'tópico', 'tópicos')}">${letter}</button>`;
    }).join('');
    const gridTitle = state.query.trim()
      ? `${formatIntBr(list.length)} ${pluralNave(list.length, 'tópico encontrado', 'tópicos encontrados')}`
      : state.sort === 'favs' ? `Favoritos (${formatIntBr(list.length)})`
        : state.sort === 'book' ? `Tópicos em ${escapeHtml(getBookName(book))} (${formatIntBr(list.length)})`
          : state.sort === 'refs' ? 'Maiores tópicos'
            : `Todos os tópicos (${formatIntBr(list.length)})`;

    container.innerHTML = `
      <section class="vs-card">
        <div class="vs-nave-stats">
          <span>${formatIntBr(index.records.length)} tópicos &nbsp;·&nbsp; ${formatIntBr(index.subtopicCount)} subtópicos &nbsp;·&nbsp; ${formatIntBr(index.refCount)} referências</span>
          <button type="button" class="vs-q-badge" data-nave-book-pill
            style="background:var(--bg-surface);border:1px solid var(--nave-teal);color:var(--nave-teal);cursor:pointer;font-family:inherit;font-weight:700;min-height:36px;padding:6px 12px;">Em ${escapeHtml(getBookName(book))} · ${formatIntBr(bookTopicCount)}</button>
        </div>
      </section>
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Comece pelo versículo — ${escapeHtml(getBookName(book))} ${chapter}:${verse}</span>
          <span style="color:var(--text-muted);">toque num tópico</span>
        </div>
        <div class="vs-nave-verse-text" data-nave-verse-text>${escapeHtml(comparisonVerseMessage(cmpVerse))}</div>
        ${renderComparisonBibleSelectHtml(CMP_SCOPE, { label: 'Versão do texto do versículo' })}
        <div>${verseTopicIds.length
          ? verseTopicsHtml(verseTopicIds)
          : '<span class="vs-nave-muted">Nenhum tópico de Nave aponta para este versículo.</span>'}</div>
        ${verseTopicIds.length ? `<div class="vs-nave-muted">${formatIntBr(verseTopicIds.length)} ${pluralNave(verseTopicIds.length, 'tópico', 'tópicos')} neste versículo · ordenados por peso</div>` : ''}
      </section>
      ${!docked && (favIds.length || recentIds.length) ? `
        <section class="vs-card">
          ${favIds.length ? `
            <div class="vs-card-head"><span class="vs-card-title">Favoritos (${formatIntBr(favIds.length)})</span></div>
            <div>${topicChipsHtml(favIds)}</div>` : ''}
          ${recentIds.length ? `
            <div class="vs-card-head"><span class="vs-card-title">Recentes</span></div>
            <div>${topicChipsHtml(recentIds)}</div>` : ''}
        </section>` : ''}
      ${!docked ? buildControlsHtml() : ''}
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${gridTitle}</span>
          <span style="color:var(--text-muted);">barra = peso em referências · mostrando ${formatIntBr(visible.length)} de ${formatIntBr(list.length)}</span>
        </div>
        <div class="vs-nave-grid-wrap">
          <div class="vs-nave-grid">
            ${rowsHtml || `<p class="vs-nave-muted">${state.sort === 'favs'
              ? 'Nenhum favorito ainda. Toque na estrela de um tópico para favoritar.'
              : 'Nenhum tópico encontrado para este filtro.'}</p>`}
          </div>
          <nav class="vs-nave-ruler" aria-label="Índice alfabético">${rulerHtml}</nav>
        </div>
        ${visible.length < list.length
          ? buildAutoLoadSentinelHtml({ id: 'vs-nave-more-sentinel', text: `Carregando mais tópicos (${formatIntBr(list.length - visible.length)} restantes)…` })
          : ''}
        ${creditHtml()}
      </section>`;

    // Texto na versão escolhida, assíncrono: preenche só a linha do
    // versículo, sem redesenhar a tela (preserva rolagem/foco).
    // Trocar a versão recarrega só essa linha.
    bindComparisonBibleSelect(container, CMP_SCOPE, () => {
      cmpVerse = null;
      refreshComparisonVerseLine();
    });
    if (cmpVerse === null) refreshComparisonVerseLine();
    container.querySelector('[data-nave-book-pill]')?.addEventListener('click', () => {
      state.sort = state.sort === 'book' ? 'alpha' : 'book';
      state.visibleCount = PAGE_SIZE;
      notifyTopControls(true);
      renderHome();
    });
    container.querySelectorAll('.vs-nave-ruler [data-nave-letter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const letter = btn.getAttribute('data-nave-letter') || '';
        state.letter = state.letter === letter ? '' : letter;
        state.visibleCount = PAGE_SIZE;
        notifyTopControls(true);
        renderHome();
      });
    });
    if (!docked) bindControls(container);
    bindTopicButtons(container);
    const loadMore = () => {
      if (destroyed || state.view !== 'home') return;
      state.visibleCount += PAGE_STEP;
      const scrollTop = container.scrollTop;
      renderHome();
      container.scrollTop = scrollTop;
    };
    if (sentinelCleanup) sentinelCleanup();
    sentinelCleanup = bindAutoLoadSentinel(container, '#vs-nave-more-sentinel', loadMore);
    notifyTopControls(false);
  }

  function openTopic(id, { fromHistory = false } = {}) {
    const topic = index && index.byId.get(id);
    if (!topic) return;
    if (state.view === 'home') state.listScrollTop = container.scrollTop;
    if (!fromHistory && state.view === 'topic' && state.topicId && state.topicId !== id) {
      state.history.push(state.topicId);
    }
    state.view = 'topic';
    state.topicId = id;
    state.detailBook = 0;
    state.detailBooksExpanded = false;
    state.openSubs = new Set(topic.subtopics.length ? [0] : []);
    state.subRefLimits = new Map();
    pushRecent(id);
    renderTopic();
    container.scrollTop = 0;
    notifyTopControls(true);
  }

  function goBack() {
    const prev = state.history.pop();
    if (prev && index.byId.has(prev)) {
      openTopic(prev, { fromHistory: true });
      return;
    }
    state.topicId = '';
    renderHome();
    container.scrollTop = state.listScrollTop || 0;
    notifyTopControls(true);
  }

  function bindTopicButtons(scopeRoot) {
    scopeRoot.querySelectorAll('[data-nave-topic]').forEach((btn) => {
      btn.addEventListener('click', () => openTopic(btn.getAttribute('data-nave-topic')));
    });
    scopeRoot.querySelectorAll('[data-nave-fav]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleFavorite(btn.getAttribute('data-nave-fav'));
        const scrollTop = container.scrollTop;
        if (state.view === 'topic') renderTopic(); else renderHome();
        container.scrollTop = scrollTop;
      });
    });
  }

  function renderTopic() {
    if (destroyed || !index) return;
    const topic = index.byId.get(state.topicId);
    if (!topic) { renderHome(); return; }
    const bookCounts = topicBookCounts(index, topic);
    const booksPresent = [...bookCounts.entries()].sort((a, b) => a[0] - b[0]);
    const fav = isFavorite(topic.id);
    const related = relatedTopics(index, topic);

    // Subtópicos agrupados pela categoria (label): na fonte são 13.187
    // categorias para 22.560 linhas, e o label se repete em cada linha.
    // A descrição genérica da fonte (53% das linhas) não é exibida.
    const groups = [];
    const groupByLabel = new Map();
    topic.subtopics.forEach((sub, subIdx) => {
      const groupKey = sub.labelOriginal || sub.label;
      let group = groupByLabel.get(groupKey);
      if (!group) {
        group = { label: sub.label, items: [] };
        groupByLabel.set(groupKey, group);
        groups.push(group);
      }
      group.items.push({ sub, subIdx });
    });
    const visibleGroups = groups
      .map((group) => ({
        label: group.label,
        items: group.items
          .map(({ sub, subIdx }) => ({
            sub,
            subIdx,
            refs: state.detailBook
              ? sub.refs.filter((ref) => ref.book === state.detailBook)
              : sub.refs
          }))
          .filter((item) => !state.detailBook || item.refs.length)
      }))
      .filter((group) => group.items.length);

    // Detalhe no padrão Festas, opção A + expandido da B aprovados pelo
    // Fabio em imagem (18/12/2026): faixa de estatísticas discreta,
    // referências por livro em barras por peso, categorias em grade
    // 2 colunas e subtópicos expandidos em pares contidos de pílulas.
    const booksByWeight = [...bookCounts.entries()]
      .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]));
    const maxBookCount = booksByWeight.length ? booksByWeight[0][1] : 1;
    const shownBooks = state.detailBooksExpanded ? booksByWeight : booksByWeight.slice(0, 12);
    const bookRowHtml = ([bookId, count]) => {
      const pct = Math.max(3, Math.round((count / maxBookCount) * 100));
      // Cor única nas duas colunas: a posição na grade não significa
      // nada, então não pode virar código de cor (Fabio, 18/12/2026).
      const cor = 'var(--accent)';
      const active = state.detailBook === bookId;
      return `<button type="button" class="vs-nave-book-row${active ? ' is-active' : ''}" data-nave-book="${bookId}" aria-pressed="${active}">
          <span class="vs-nave-book-head">
            <span class="vs-nave-book-name">${escapeHtml(getBookName(bookId))}</span>
            <span class="vs-nave-book-count">${formatIntBr(count)}</span>
          </span>
          <span class="vs-nave-verse-track"><span class="vs-nave-verse-fill" style="width:${pct}%;background:${cor};"></span></span>
        </button>`;
    };
    const bookHalf = Math.ceil(shownBooks.length / 2);
    const bookCols = [shownBooks.slice(0, bookHalf), shownBooks.slice(bookHalf)]
      .filter((c) => c.length);
    const booksHtml = bookCols.length
      ? `<div class="vs-nave-books">${bookCols
        .map((col) => `<div class="vs-nave-books-col">${col.map((entry) => bookRowHtml(entry)).join('')}</div>`)
        .join('')}</div>`
      : '<p class="vs-nave-muted">Nenhum livro citado neste tópico.</p>';

    const maxGroupRefs = Math.max(1, ...visibleGroups.map((group) =>
      group.items.reduce((acc, item) => acc + item.refs.length, 0)));
    const subHtml = visibleGroups.map((group, groupIdx) => {
      const groupRefCount = group.items.reduce((acc, item) => acc + item.refs.length, 0);
      const isOpen = state.openSubs.has(groupIdx);
      const cor = feastColors()[groupIdx % FEAST_COLORS.length];
      // Eyebrow/título como no mockup: "NO NOVO TESTAMENTO" sobre
      // "(Romanos) do, e ao, Antigo Testamento"; sem parêntese, a
      // categoria é o título e o eyebrow é genérico.
      const split = /^(.+?)\s*(\(.+)$/.exec(group.label);
      const eyebrow = split ? split[1] : 'Categoria';
      const catTitle = split ? split[2] : group.label;
      const pct = Math.max(3, Math.round((groupRefCount / maxGroupRefs) * 100));
      const itemsHtml = isOpen ? group.items.map(({ sub, subIdx, refs }) => {
        const limit = state.subRefLimits.get(subIdx) || SUB_REF_PAGE;
        const visibleRefs = refs.slice(0, limit);
        const showDesc = sub.description
          && sub.description !== sub.label
          && !/^Referências gerais a esta categoria$/i.test(sub.description)
          && !/^General reference\(s\) to this category$/i.test(sub.descriptionOriginal || '');
        // Par de verdade só quando a descrição diz "X; com Y"
        // (citação → fonte). Sem par, referências normalmente.
        const isPair = showDesc && /;\s*com\s+/i.test(sub.description) && visibleRefs.length >= 2;
        const pairChip = (ref, cls) => {
          const label = `${getBookAbbr(ref.book)} ${ref.chapter}:${ref.verse}`;
          return `<button type="button" class="vs-nave-ref-chip ${cls}" data-bible-ref="${ref.book}.${ref.chapter}.${ref.verse}">${escapeHtml(label)}</button>`;
        };
        const refsHtml = isPair
          ? `<div class="vs-nave-pair">${pairChip(visibleRefs[0], 'is-pair-from')}<span class="vs-nave-pair-arrow">→</span>${visibleRefs.slice(1).map((ref) => pairChip(ref, 'is-pair-to')).join(' ')}</div>`
          : `<div class="vs-nave-refs">${visibleRefs.map(refChip).join(' ') || escapeHtml(sub.refsText)}</div>`;
        return `<div>
          ${showDesc && !isPair ? `<div class="vs-nave-sub-desc">${escapeHtml(sub.description)}</div>` : ''}
          ${refsHtml}
          ${refs.length > limit
            ? buildAutoLoadSentinelHtml({ attrs: `data-nave-sub-more="${subIdx}"`, text: `Carregando mais referências (${formatIntBr(limit)} de ${formatIntBr(refs.length)})…` })
            : ''}</div>`;
      }).join('') : '';
      return `
        <article class="vs-nave-cat-card${isOpen ? ' is-open' : ''}"
          style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${cor};background:var(--bg-app);">
          <button type="button" class="vs-nave-cat-head" data-nave-sub="${groupIdx}" aria-expanded="${isOpen}">
            <span style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
              <span class="vs-nave-cat-eyebrow" style="color:${cor};">${escapeHtml(eyebrow)}</span>
              <span aria-hidden="true">${isOpen ? '▾' : '›'}</span>
            </span>
            <span class="vs-nave-cat-title">${escapeHtml(catTitle)}</span>
            <span class="vs-nave-cat-meta">
              <span class="vs-nave-row-meta">${group.items.length > 1 ? `${formatIntBr(group.items.length)} itens • ` : ''}${formatIntBr(groupRefCount)} ${pluralNave(groupRefCount, 'referência', 'referências')}</span>
              <span class="vs-nave-track"><span class="vs-nave-fill" style="width:${pct}%;background:${cor};"></span></span>
            </span>
          </button>
          ${isOpen ? `<div class="vs-nave-pairs">${itemsHtml}</div>` : ''}
        </article>`;
    }).join('');

    container.innerHTML = `
      <div class="vs-seg-row">
        <button type="button" class="vs-chip-btn" data-nave-back>← Voltar${state.history.length ? ' ao tópico anterior' : ' aos tópicos'}</button>
        <button type="button" class="vs-chip-btn${fav ? ' is-active' : ''}" data-nave-fav="${escapeHtml(topic.id)}">${fav ? '★ Favorito' : '☆ Favoritar'}</button>
      </div>
      <div>
        <div class="vs-nave-detail-title">${escapeHtml(topic.name)}</div>
        <div class="vs-nave-muted">${topic.nameOriginal ? `original: ${escapeHtml(topic.nameOriginal)} • ` : ''}traduzido — padrão ARC</div>
      </div>
      <section class="vs-card">
        <div class="vs-nave-stats">
          <span>${formatIntBr(topic.subtopics.length)} ${pluralNave(topic.subtopics.length, 'subtópico', 'subtópicos')} &nbsp;·&nbsp; ${formatIntBr(topic.refCount)} ${pluralNave(topic.refCount, 'referência', 'referências')} &nbsp;·&nbsp; ${formatIntBr(booksPresent.length)} ${pluralNave(booksPresent.length, 'livro citado', 'livros citados')} &nbsp;·&nbsp; ${formatIntBr(groups.length)} ${pluralNave(groups.length, 'categoria', 'categorias')}</span>
        </div>
      </section>
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Referências por livro</span>
          <span style="color:var(--text-muted);">toque para filtrar</span>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${!state.detailBook ? ' is-active' : ''}" data-nave-book="0">Todos (${formatIntBr(topic.refCount)})</button>
          ${state.detailBook ? `<span class="vs-nave-muted">filtrando por ${escapeHtml(getBookName(state.detailBook))} — toque de novo para limpar</span>` : ''}
        </div>
        ${booksHtml}
        ${booksByWeight.length > 12 ? `
          <div class="vs-nave-muted">${state.detailBooksExpanded
            ? `mostrando os ${formatIntBr(booksByWeight.length)} livros`
            : `mostrando os 12 livros com mais referências`} · <button type="button" class="vs-nave-text-btn" data-nave-books-toggle>${state.detailBooksExpanded ? 'mostrar menos' : `ver os ${formatIntBr(booksByWeight.length)}`}</button></div>` : ''}
      </section>
      <div class="vs-card-head">
        <span class="vs-card-title" style="font-size:17px;">Categorias</span>
        <span>
          <button type="button" class="vs-nave-text-btn" data-nave-expand>Expandir todas</button>
          <span class="vs-nave-muted">·</span>
          <button type="button" class="vs-nave-text-btn" data-nave-collapse>Recolher</button>
        </span>
      </div>
      <div class="vs-nave-cat-grid">
        ${subHtml || '<p class="vs-nave-muted">Nenhuma categoria com referências neste livro.</p>'}
      </div>
      ${creditHtml()}
      ${related.length ? `
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Tópicos relacionados</span>
            <span class="vs-nave-muted">compartilham versículos com este</span>
          </div>
          <div>${related.map(({ topic: rel, count }) => `
            <button type="button" class="vs-chip-btn vs-nave-topic-chip" data-nave-topic="${escapeHtml(rel.id)}">${escapeHtml(rel.name)} (${formatIntBr(count)} em comum)</button>
          `).join(' ')}</div>
        </section>` : ''}`;

    container.querySelector('[data-nave-back]')?.addEventListener('click', goBack);
    container.querySelector('[data-nave-expand]')?.addEventListener('click', () => {
      state.openSubs = new Set(visibleGroups.map((g, i) => i));
      const scrollTop = container.scrollTop;
      renderTopic();
      container.scrollTop = scrollTop;
    });
    container.querySelector('[data-nave-collapse]')?.addEventListener('click', () => {
      state.openSubs = new Set();
      const scrollTop = container.scrollTop;
      renderTopic();
      container.scrollTop = scrollTop;
    });
    container.querySelectorAll('[data-nave-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = Number(btn.getAttribute('data-nave-book')) || 0;
        state.detailBook = chosen && chosen === state.detailBook ? 0 : chosen;
        state.subRefLimits = new Map();
        const scrollTop = container.scrollTop;
        renderTopic();
        container.scrollTop = scrollTop;
      });
    });
    container.querySelector('[data-nave-books-toggle]')?.addEventListener('click', () => {
      state.detailBooksExpanded = !state.detailBooksExpanded;
      const scrollTop = container.scrollTop;
      renderTopic();
      container.scrollTop = scrollTop;
    });
    container.querySelectorAll('[data-nave-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subIdx = Number(btn.getAttribute('data-nave-sub'));
        if (state.openSubs.has(subIdx)) state.openSubs.delete(subIdx);
        else state.openSubs.add(subIdx);
        const scrollTop = container.scrollTop;
        renderTopic();
        container.scrollTop = scrollTop;
      });
    });
    // Rolagem infinita: cada subtópico tem seu sentinela; ao rolar até
    // ele, o próximo lote de referências entra sozinho (sem botão).
    container.querySelectorAll('[data-nave-sub-more]').forEach((sentinel) => {
      attachAutoLoadMore(sentinel, () => {
        if (destroyed || state.view !== 'topic') return;
        const subIdx = Number(sentinel.getAttribute('data-nave-sub-more'));
        state.subRefLimits.set(subIdx, (state.subRefLimits.get(subIdx) || SUB_REF_PAGE) + SUB_REF_PAGE * 2);
        const scrollTop = container.scrollTop;
        renderTopic();
        container.scrollTop = scrollTop;
      });
    });
    bindTopicButtons(container);
  }

  async function loadAndRender() {
    container.innerHTML = '<section class="vs-card"><p class="vs-nave-muted" style="margin:0;">Carregando tópicos de Nave…</p></section>';
    try {
      const records = await ensurePackage();
      if (!records || destroyed) return;
      if (cachedIndex && cachedIndexRecords === records) {
        index = cachedIndex;
      } else {
        index = buildNaveIndex(records);
        cachedIndex = index;
        cachedIndexRecords = records;
      }
      if (state.view === 'topic' && index.byId.has(state.topicId)) renderTopic();
      else renderHome();
      notifyTopControls(true);
    } catch (err) {
      if (destroyed) return;
      container.innerHTML = `
        <section class="vs-card">
          <div class="vs-card-head"><span class="vs-card-title">Tópicos de Nave</span></div>
          <p style="margin:0;">Não foi possível carregar os tópicos do banco local do aplicativo.</p>
          <p class="vs-nave-muted" style="margin:0;">${escapeHtml(err && err.message ? err.message : 'Erro inesperado ao ler o banco local de tópicos.')}</p>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn is-active" data-nave-retry>Tentar de novo</button>
          </div>
          ${creditHtml()}
        </section>`;
      container.querySelector('[data-nave-retry]')?.addEventListener('click', loadAndRender);
    }
  }

  loadAndRender();
  return () => {
    destroyed = true;
    if (sentinelCleanup) sentinelCleanup();
  };
}
