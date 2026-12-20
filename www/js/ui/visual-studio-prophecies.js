import { getBookName } from '../core/canon.js';
import { loadEbAppJson, clearEbAppCache } from '../formats/ebapp.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { getBookShortAbbr, normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import {
  renderInlinePassageBox,
  parseInlinePassageRefs
} from './inline-passage-preview.js';

let cachedProphecies = null;
let loadPromise = null;

const EN_BOOK_TO_ID = {
  'genesis': 1, 'gen': 1, 'exodus': 2, 'exod': 2, 'ex': 2, 'leviticus': 3, 'lev': 3,
  'numbers': 4, 'num': 4, 'deuteronomy': 5, 'deut': 5, 'dt': 5, 'joshua': 6, 'josh': 6,
  'judges': 7, 'judg': 7, 'ruth': 8, '1 samuel': 9, '1 sam': 9, '2 samuel': 10, '2 sam': 10,
  '1 kings': 11, '1 kgs': 11, '2 kings': 12, '2 kgs': 12, '1 chronicles': 13, '1 chr': 13,
  '2 chronicles': 14, '2 chr': 14, 'ezra': 15, 'nehemiah': 16, 'neh': 16, 'esther': 17, 'esth': 17,
  'job': 18, 'psalms': 19, 'psalm': 19, 'ps': 19, 'proverbs': 20, 'prov': 20,
  'ecclesiastes': 21, 'eccl': 21, 'song of solomon': 22, 'song of songs': 22, 'song': 22,
  'isaiah': 23, 'isa': 23, 'jeremiah': 24, 'jer': 24, 'lamentations': 25, 'lam': 25,
  'ezekiel': 26, 'ezek': 26, 'daniel': 27, 'dan': 27, 'hosea': 28, 'hos': 28,
  'joel': 29, 'amos': 30, 'obadiah': 31, 'obad': 31, 'jonah': 32, 'micah': 33, 'mic': 33, 'mi': 33,
  'nahum': 34, 'nah': 34, 'habakkuk': 35, 'hab': 35, 'zephaniah': 36, 'zeph': 36,
  'haggai': 37, 'hag': 37, 'zechariah': 38, 'zech': 38, 'malachi': 39, 'mal': 39,
  'matthew': 40, 'matt': 40, 'mt': 40, 'mark': 41, 'mk': 41, 'luke': 42, 'lk': 42,
  'john': 43, 'jn': 43, 'acts': 44, 'romans': 45, 'rom': 45,
  '1 corinthians': 46, '1 cor': 46, '2 corinthians': 47, '2 cor': 47,
  'galatians': 48, 'gal': 48, 'ephesians': 49, 'eph': 49, 'philippians': 50, 'phil': 50,
  'colossians': 51, 'col': 51, '1 thessalonians': 52, '1 thess': 52, '2 thessalonians': 53, '2 thess': 53,
  '1 timothy': 54, '1 tim': 54, '2 timothy': 55, '2 tim': 55, 'titus': 56, 'philemon': 57, 'phlm': 57,
  'hebrews': 58, 'heb': 58, 'james': 59, 'jas': 59, '1 peter': 60, '1 pet': 60, '2 peter': 61, '2 pet': 61,
  '1 john': 62, '1 jn': 62, '2 john': 63, '2 jn': 63, '3 john': 64, '3 jn': 64,
  'jude': 65, 'revelation': 66, 'rev': 66
};

const PT_BOOK_TO_ID = {
  'genesis': 1, 'exodo': 2, 'levitico': 3, 'numeros': 4, 'deuteronomio': 5, 'josue': 6,
  'juizes': 7, 'rute': 8, '1 samuel': 9, '2 samuel': 10, '1 reis': 11, '2 reis': 12,
  '1 cronicas': 13, '2 cronicas': 14, 'esdras': 15, 'neemias': 16, 'ester': 17, 'jo': 18,
  'salmos': 19, 'proverbios': 20, 'eclesiastes': 21, 'cantares de salomao': 22, 'canticos': 22,
  'isaias': 23, 'jeremias': 24, 'lamentacoes': 25, 'ezequiel': 26, 'daniel': 27, 'oseias': 28,
  'joel': 29, 'amos': 30, 'obadias': 31, 'jonas': 32, 'miqueias': 33, 'naum': 34,
  'habacuque': 35, 'sofonias': 36, 'ageu': 37, 'zacarias': 38, 'malaquias': 39,
  'mateus': 40, 'marcos': 41, 'lucas': 42, 'joao': 43, 'atos': 44, 'romanos': 45,
  '1 corintios': 46, '2 corintios': 47, 'galatas': 48, 'efesios': 49, 'filipenses': 50,
  'colossenses': 51, '1 tessalonicenses': 52, '2 tessalonicenses': 53, '1 timoteo': 54,
  '2 timoteo': 55, 'tito': 56, 'filemom': 57, 'hebreus': 58, 'tiago': 59, '1 pedro': 60,
  '2 pedro': 61, '1 joao': 62, '2 joao': 63, '3 joao': 64, 'judas': 65, 'apocalipse': 66
};
const BOOK_TO_ID = { ...EN_BOOK_TO_ID, ...PT_BOOK_TO_ID };
function stripAccents(str) { return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
const BOOK_KEYS_SORTED = Object.keys(BOOK_TO_ID).sort((a, b) => b.length - a.length);

const STATUS_MAP = {
  'Cumprida': { id: 'fulfilled', label: 'Cumprida', color: '#059669' },
  'Parcialmente cumprida': { id: 'partial', label: 'Parcialmente Cumprida', color: '#d97706' },
  'Futura': { id: 'future', label: 'Futura / Pendente', color: '#7c3aed' },
  'Debatida': { id: 'disputed', label: 'Debatida', color: '#0284c7' }
};

const STATUS_SHORT_LABELS = {
  fulfilled: 'Cumpridas',
  partial: 'Parciais',
  future: 'Futuras',
  disputed: 'Debatidas'
};

const CATEGORY_MAP = {
  'Messiânica': { label: 'Messiânica', color: '#2563eb' },
  'Juízo': { label: 'Juízo', color: '#e11d48' },
  'Israel': { label: 'Israel', color: '#059669' },
  'Nações Gentias': { label: 'Nações Gentias', color: '#d97706' },
  'Segunda Vinda': { label: 'Segunda Vinda', color: '#7c3aed' },
  'Reino de Deus': { label: 'Reino de Deus', color: '#0d9488' },
  'Espírito Santo': { label: 'Espírito Santo', color: '#0284c7' },
  'Ressurreição': { label: 'Ressurreição', color: '#9333ea' },
  'Milênio': { label: 'Milênio', color: '#4f46e5' },
  'Novos Céus e Nova Terra': { label: 'Novos Céus e Nova Terra', color: '#0891b2' },
  'Igreja': { label: 'Igreja', color: '#0f766e' },
  'Jerusalém': { label: 'Jerusalém', color: '#b45309' }
};

const TRADITION_PT = {
  Jewish: 'Judaica',
  Catholic: 'Católica',
  Protestant: 'Protestante',
  Oneness: 'Unicista / Apostólica',
  Dispensational: 'Dispensacionalista',
  Amillennial: 'Amilenista',
  Postmillennial: 'Pós-milenista',
  'Historic Premillennial': 'Pré-milenista Histórica',
  Preterist: 'Preterista',
  Orthodox: 'Ortodoxa',
  Reformed: 'Reformada',
  Academic: 'Acadêmica',
  Universalist: 'Universalista',
  'Trinitarian Protestant': 'Protestante Trinitariana',
  'Trinitarian Pentecostal': 'Pentecostal Trinitariana'
};

const FOUR_VIEWS_PT = {
  Preterist: 'Preterista',
  Historicist: 'Historicista',
  Futurist: 'Futurista',
  Idealist: 'Idealista'
};

function translateCategory(rawCat) {
  const clean = String(rawCat || 'Geral').trim();
  return CATEGORY_MAP[clean] || { label: clean, color: '#2561a0' };
}

function translateStatus(rawStatus) {
  const clean = String(rawStatus || '').trim();
  return STATUS_MAP[clean] || { id: 'other', label: clean || 'Outro', color: '#64748b' };
}

function parseBibleRef(rawRef) {
  const str = String(rawRef || '').trim();
  if (!str) return null;
  const lower = stripAccents(str).toLowerCase();

  for (const key of BOOK_KEYS_SORTED) {
    if (!lower.startsWith(key)) continue;
    const after = str.slice(key.length);
    if (after && !/^[\s.:]/.test(after)) continue;

    const bookId = BOOK_TO_ID[key];
    const rest = after.replace(/^[\s.:]+/, '').trim();
    if (!rest) continue;

    const cvMatch = rest.match(/^(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?/);
    if (!cvMatch) continue;

    const ch = Number(cvMatch[1]) || 1;
    const v = Number(cvMatch[2]) || 1;
    const ptLabel = `${getBookShortAbbr(bookId)} ${rest}`;
    return { book: bookId, chapter: ch, verse: v, ptLabel, raw: str };
  }
  return null;
}

function normalizeDataset(rawArray) {
  if (!Array.isArray(rawArray)) return [];
  return rawArray.map((item, idx) => {
    const parsedMain = parseBibleRef(item.ref);
    const bookId = parsedMain ? parsedMain.book : (BOOK_TO_ID[stripAccents(item.book || '').toLowerCase()] || 0);
    const testament = bookId >= 40 ? 'NT' : (bookId >= 1 ? 'AT' : 'AT');
    const st = translateStatus(item.status);
    const cat = translateCategory(item.category);
    const subClean = String(item.sub || '').trim();
    const prophetClean = String(item.prophet || 'Não informado').trim();
    const fulfList = Array.isArray(item.fulfillmentRefs)
      ? item.fulfillmentRefs.map((r) => {
          const p = parseBibleRef(r);
          return p ? { isBible: true, ...p } : { isBible: false, label: String(r) };
        })
      : [];

    const groupKey = `${cat.label} :: ${subClean || (bookId ? getBookName(bookId) : 'Geral')}`;

    return {
      uid: item.id ?? idx + 1,
      bookId,
      bookPt: bookId ? getBookName(bookId) : String(item.book || ''),
      testament,
      refPt: parsedMain ? parsedMain.ptLabel : String(item.ref || ''),
      jump: parsedMain ? { book: parsedMain.book, chapter: parsedMain.chapter, verse: parsedMain.verse } : null,
      statusId: st.id,
      statusLabel: st.label,
      statusColor: st.color,
      catRaw: String(item.category || 'Geral'),
      catLabel: cat.label,
      catColor: cat.color,
      sub: subClean,
      groupKey,
      prophet: prophetClean,
      dateGiven: String(item.dateGiven || ''),
      text: String(item.text || ''),
      desc: String(item.desc || ''),
      payneRef: String(item.payneRef || ''),
      confidence: Number.isFinite(Number(item.confidence)) ? Number(item.confidence) : null,
      hebrewKey: item.hebrewKey ? String(item.hebrewKey) : '',
      archaeology: item.archaeology ? String(item.archaeology) : '',
      scholarship: item.scholarship ? String(item.scholarship) : '',
      traditions: item.traditions && typeof item.traditions === 'object' ? item.traditions : null,
      fourViews: item.fourViews && typeof item.fourViews === 'object' ? item.fourViews : null,
      fulfillmentRefs: fulfList,
      searchIndex: normalizeWordKey(
        `${parsedMain ? parsedMain.ptLabel : ''} ${bookId ? getBookName(bookId) : ''} ${item.ref || ''} ${item.book || ''} ${prophetClean} ${cat.label} ${subClean} ${item.desc || ''} ${item.text || ''} ${item.payneRef || ''} ${(Array.isArray(item.keywords) ? item.keywords.join(' ') : '')} ${item.original ? `${item.original.ref || ''} ${item.original.book || ''} ${item.original.prophet || ''} ${item.original.category || ''} ${item.original.sub || ''} ${item.original.desc || ''} ${(Array.isArray(item.original.keywords) ? item.original.keywords.join(' ') : '')}` : ''}`
      )
    };
  });
}

async function loadPropheciesDataset() {
  if (cachedProphecies) return cachedProphecies;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const json = await loadEbAppJson('profecias', 'dados');
      const arr = Array.isArray(json) ? json : (Array.isArray(json && json.profecias) ? json.profecias : null);
      if (arr && arr.length) {
        cachedProphecies = normalizeDataset(arr);
        return cachedProphecies;
      }
    } catch (err) { /* módulo não instalado: aviso honesto na tela */ }
    loadPromise = null;
    return null;
  })();

  return loadPromise;
}

function buildExtraDetailsHtml(p) {
  const tradEntries = p.traditions ? Object.entries(p.traditions).filter(([, v]) => v) : [];
  const fvEntries = p.fourViews ? Object.entries(p.fourViews).filter(([, v]) => v) : [];
  const hasExtra = p.text || p.hebrewKey || p.archaeology || p.scholarship || tradEntries.length || fvEntries.length;
  if (!hasExtra) return '';

  return `
    <details style="margin-top:4px;border-top:1px solid var(--border);padding-top:6px;">
      <summary style="font-size:13px;font-weight:700;color:var(--accent);cursor:pointer;list-style:none;min-height:36px;display:flex;align-items:center;">
        Estudo detalhado${tradEntries.length ? ` (${tradEntries.length} tradições)` : ''}${p.archaeology ? ' • Arqueologia' : ''} &#9662;
      </summary>
      <div style="margin-top:8px;display:flex;flex-direction:column;gap:7px;font-size:13.5px;line-height:1.5;">
        ${p.text ? `<div style="padding:2px 0 2px 10px;border-left:3px solid var(--border);font-style:italic;">"${escapeHtml(p.text)}"</div>` : ''}
        ${p.hebrewKey ? `<div><strong>Termo original:</strong> ${escapeHtml(p.hebrewKey)}</div>` : ''}
        ${p.archaeology ? `<div><strong>Arqueologia / História:</strong> ${escapeHtml(p.archaeology)}</div>` : ''}
        ${p.scholarship ? `<div><strong>Nota acadêmica:</strong> ${escapeHtml(p.scholarship)}</div>` : ''}
        ${fvEntries.length ? `
          <div style="display:flex;flex-direction:column;gap:4px;">
            <strong>Quatro visões escatológicas:</strong>
            ${fvEntries.map(([k, v]) => `<div>• <strong>${escapeHtml(FOUR_VIEWS_PT[k] || k)}:</strong> ${escapeHtml(String(v))}</div>`).join('')}
          </div>
        ` : ''}
        ${tradEntries.length ? `
          <div style="display:flex;flex-direction:column;gap:4px;">
            <strong>Leitura nas tradições:</strong>
            ${tradEntries.map(([k, v]) => `<div>• <strong>${escapeHtml(TRADITION_PT[k] || k)}:</strong> ${escapeHtml(String(v))}</div>`).join('')}
          </div>
        ` : ''}
      </div>
    </details>
  `;
}

export function renderPropheciesTab(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};

  let viewMode = 'C'; // 'C' = Individual | 'B' = Agrupado por Tema
  let activeTestament = 'all';
  let activeStatus = 'all';
  let activeCategory = 'all';
  let activeBook = 0;
  let activeProphet = 'all';
  let searchQuery = '';
  let visibleLimit = 40;
  let activePreviewKey = '';

  let loading = !cachedProphecies;
  let allData = Array.isArray(cachedProphecies) ? cachedProphecies : [];
  let loadFailed = false;
  let allCats = [];
  let allBooks = [];
  let allProphets = [];
  let destroyed = false;

  function rebuildFilterFacets() {
    allCats = Array.from(new Set(allData.map((p) => p.catLabel))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    allBooks = Array.from(new Set(allData.map((p) => p.bookId).filter((b) => b > 0))).sort((a, b) => a - b);
    allProphets = Array.from(new Set(allData.map((p) => p.prophet))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  if (allData.length) {
    rebuildFilterFacets();
  }

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(
      activeTestament !== 'all' ||
      activeStatus !== 'all' ||
      activeCategory !== 'all' ||
      activeBook > 0 ||
      activeProphet !== 'all' ||
      searchQuery.trim()
    );
  }

  function resetFilters() {
    activeTestament = 'all';
    activeStatus = 'all';
    activeCategory = 'all';
    activeBook = 0;
    activeProphet = 'all';
    searchQuery = '';
    activePreviewKey = '';
    visibleLimit = 40;
  }

  function buildControlsHtml() {
    if (loading) {
      return '<section class="vs-card"><div class="vs-card-title">Explorador de Profecias</div><div style="font-size:13px;color:var(--text-muted);">Carregando base de profecias...</div></section>';
    }
    if (loadFailed || !allData.length) {
      return '<section class="vs-card"><div class="vs-card-title">Explorador de Profecias</div><div style="font-size:13px;color:var(--text-muted);">Falta o módulo das Profecias no tablet (Profecias_PT_ARC.ebapp em EstudoBiblico/Modulos/Aplicacoes/).</div></section>';
    }

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${viewMode === 'C' ? ' is-active' : ''}" data-prop-mode="C">Individuais</button>
            <button type="button" class="vs-chip-btn${viewMode === 'B' ? ' is-active' : ''}" data-prop-mode="B">Por tema</button>
          </div>
        </div>

        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${activeTestament === 'all' ? ' is-active' : ''}" data-prop-test="all">Todos</button>
          <button type="button" class="vs-chip-btn${activeTestament === 'AT' ? ' is-active' : ''}" data-prop-test="AT">AT</button>
          <button type="button" class="vs-chip-btn${activeTestament === 'NT' ? ' is-active' : ''}" data-prop-test="NT">NT</button>
          <span style="opacity:0.3;">|</span>
          <button type="button" class="vs-chip-btn${activeStatus === 'all' ? ' is-active' : ''}" data-prop-stat="all">Todos os status</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'fulfilled' ? ' is-active' : ''}" data-prop-stat="fulfilled">Cumpridas</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'partial' ? ' is-active' : ''}" data-prop-stat="partial">Parciais</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'future' ? ' is-active' : ''}" data-prop-stat="future">Futuras</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'disputed' ? ' is-active' : ''}" data-prop-stat="disputed">Debatidas</button>
        </div>

        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-prop-cat" aria-label="Categoria">
            <option value="all" ${activeCategory === 'all' ? 'selected' : ''}>Categoria: Todas (${allCats.length})</option>
            ${allCats.map((c) => `<option value="${escapeHtml(c)}" ${activeCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
          <select class="vs-select" id="vs-prop-book" aria-label="Livro">
            <option value="0" ${activeBook === 0 ? 'selected' : ''}>Livro: Todos (${allBooks.length})</option>
            ${allBooks.map((b) => `<option value="${b}" ${activeBook === b ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="vs-select" id="vs-prop-prophet" aria-label="Quem profetizou">
            <option value="all" ${activeProphet === 'all' ? 'selected' : ''}>Profeta: Todos (${allProphets.length})</option>
            ${allProphets.map((pr) => `<option value="${escapeHtml(pr)}" ${activeProphet === pr ? 'selected' : ''}>${escapeHtml(pr)}</option>`).join('')}
          </select>
        </div>

        <div class="vs-controls-grid">
          <input type="search" class="vs-select" id="vs-prop-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar por referência, palavra-chave, tema ou código Payne..." autocomplete="off" />
          ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-prop-clear-flt">Limpar</button>' : ''}
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-prop-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.getAttribute('data-prop-mode') || 'C';
        activePreviewKey = '';
        visibleLimit = 40;
        notifyTopControls(true);
        render();
      });
    });
    scopeRoot.querySelectorAll('[data-prop-test]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTestament = btn.getAttribute('data-prop-test') || 'all';
        activePreviewKey = '';
        visibleLimit = 40;
        notifyTopControls(true);
        render();
      });
    });
    scopeRoot.querySelectorAll('[data-prop-stat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStatus = btn.getAttribute('data-prop-stat') || 'all';
        activePreviewKey = '';
        visibleLimit = 40;
        notifyTopControls(true);
        render();
      });
    });
    scopeRoot.querySelector('#vs-prop-cat')?.addEventListener('change', (ev) => {
      activeCategory = ev.target.value || 'all';
      activePreviewKey = '';
      visibleLimit = 40;
      notifyTopControls(true);
      render();
    });
    scopeRoot.querySelector('#vs-prop-book')?.addEventListener('change', (ev) => {
      activeBook = Number(ev.target.value) || 0;
      activePreviewKey = '';
      visibleLimit = 40;
      notifyTopControls(true);
      render();
    });
    scopeRoot.querySelector('#vs-prop-prophet')?.addEventListener('change', (ev) => {
      activeProphet = ev.target.value || 'all';
      activePreviewKey = '';
      visibleLimit = 40;
      notifyTopControls(true);
      render();
    });
    scopeRoot.querySelector('#vs-prop-clear-flt')?.addEventListener('click', () => {
      resetFilters();
      notifyTopControls(true);
      render();
    });
    scopeRoot.querySelector('#vs-prop-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      activePreviewKey = '';
      visibleLimit = 40;
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-prop-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        if (loading) return 'Carregando base...';
        if (loadFailed || !allData.length) return 'Base ausente';
        const modeLbl = viewMode === 'B' ? 'Por Tema' : 'Individuais';
        const parts = [];
        if (activeTestament !== 'all') parts.push(activeTestament);
        if (activeStatus !== 'all' && STATUS_SHORT_LABELS[activeStatus]) parts.push(STATUS_SHORT_LABELS[activeStatus]);
        if (activeCategory !== 'all') parts.push(activeCategory);
        if (activeBook > 0) parts.push(getBookShortAbbr(activeBook) || getBookName(activeBook));
        if (activeProphet !== 'all') parts.push(activeProphet);
        if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
        if (!parts.length) return `${modeLbl} (${formatIntBr(allData.length)})`;
        return `${parts.slice(0, 2).join(' • ')}${parts.length > 2 ? ` +${parts.length - 2}` : ''} • ${modeLbl}`;
      },
      hasDot: () => Boolean(hasActiveFilters() || viewMode !== 'C'),
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function openInlineProphecyRef({ key, title, subtitle, refText, fallbackObj }) {
    const host = containerEl.querySelector('#vs-prop-inline-host');
    if (!host) return;
    if (!key) {
      activePreviewKey = '';
      host.innerHTML = '';
      return;
    }

    activePreviewKey = key;
    containerEl.querySelectorAll('[data-prop-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-prop-ref-key') === activePreviewKey);
    });

    const parsed = parseInlinePassageRefs(refText);
    const refsPayload = parsed.length ? refText : (fallbackObj ? [fallbackObj] : []);

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refsPayload,
      onNavigateVerse,
      onClose: () => {
        activePreviewKey = '';
        containerEl.querySelectorAll('[data-prop-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function buildSingleCardHtml(p) {
    const mainKey = `main:${p.uid}:${p.refPt}`;
    return `
      <article style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${p.catColor};background:var(--bg-app);display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${p.catColor};">
            ${escapeHtml(p.testament)} • ${escapeHtml(p.catLabel)}${p.sub ? ` (${escapeHtml(p.sub)})` : ''}
          </span>
          <span class="vs-q-badge" style="color:#fff;background:${p.statusColor};border:0;">${escapeHtml(p.statusLabel)}</span>
        </div>
        <div style="font-weight:700;">
          ${escapeHtml(p.refPt)}${p.payneRef ? ` <span style="font-size:12px;font-weight:500;color:var(--text-muted);">[${escapeHtml(p.payneRef)}]</span>` : ''}
        </div>
        <div style="font-size:12.8px;color:var(--text-muted);">
          <strong>Profeta:</strong> ${escapeHtml(p.prophet)}${p.dateGiven ? ` • <strong>Data:</strong> ${escapeHtml(p.dateGiven)}` : ''}${p.confidence !== null ? ` • <strong>Confiança:</strong> ${p.confidence}%` : ''}
        </div>
        ${p.desc ? `<div style="color:var(--text-main);">${escapeHtml(p.desc)}</div>` : ''}
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px;">
          ${p.jump ? `
            <button
              type="button"
              class="app-open-ref-btn${activePreviewKey === mainKey ? ' is-active' : ''}"
              data-prop-ref-key="${escapeHtml(mainKey)}"
              data-prop-ref-txt="${escapeHtml(p.refPt)}"
              data-prop-ref-fallback="${p.jump.book}:${p.jump.chapter}:${p.jump.verse}"
              data-prop-title="${escapeHtml(`Profecia — ${p.refPt}`)}"
              data-prop-sub="${escapeHtml(`${p.catLabel} • ${p.prophet}`)}"
            >${escapeHtml(p.refPt)}</button>
          ` : ''}
          ${p.fulfillmentRefs.length ? '<span style="font-weight:700;color:var(--text-muted);">&rarr;</span>' : ''}
          ${p.fulfillmentRefs.map((f, fIdx) => {
            if (!f.isBible) {
              return `<span class="vs-q-badge" style="background:var(--bg-surface);border:1px solid var(--border);color:var(--text-muted);">${escapeHtml(f.label)}</span>`;
            }
            const fKey = `fulf:${p.uid}:${fIdx}:${f.ptLabel}`;
            return `
              <button
                type="button"
                class="app-open-ref-btn${activePreviewKey === fKey ? ' is-active' : ''}"
                data-prop-ref-key="${escapeHtml(fKey)}"
                data-prop-ref-txt="${escapeHtml(f.ptLabel)}"
                data-prop-ref-fallback="${f.book}:${f.chapter}:${f.verse}"
                data-prop-title="${escapeHtml(`Cumprimento — ${f.ptLabel}`)}"
                data-prop-sub="${escapeHtml(`Ligado a ${p.refPt} (${p.catLabel})`)}"
              >${escapeHtml(f.ptLabel)}</button>
            `;
          }).join('')}
        </div>
        ${buildExtraDetailsHtml(p)}
      </article>
    `;
  }

  function render() {
    if (destroyed || !containerEl) return;

    if (loading) {
      containerEl.innerHTML = '<section class="vs-progress-box"><div style="font-weight:700;">Carregando base de profecias traduzida (padrão ARC)...</div></section>';
      return;
    }

    if (loadFailed || !allData.length) {
      containerEl.innerHTML = `
        <section class="vs-card">
          <div class="vs-card-title">Base de Profecias indisponível</div>
          <p style="margin:0 0 10px;color:var(--text-muted);line-height:1.5;">
            Falta o módulo das Profecias no tablet. Baixe Profecias_PT_ARC.ebapp na conversa, coloque em /storage/emulated/0/EstudoBiblico/Modulos/Aplicacoes/, atualize as fontes em Configurações e tente de novo.
          </p>
          <button type="button" class="vs-chip-btn" id="vs-prop-retry">Tentar de novo</button>
        </section>
      `;
      containerEl.querySelector('#vs-prop-retry')?.addEventListener('click', () => {
        cachedProphecies = null; loadPromise = null; loadFailed = false; clearEbAppCache('profecias'); loading = true; render(); loadData();
      });
      return;
    }

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = allData.filter((p) => {
      if (activeTestament !== 'all' && p.testament !== activeTestament) return false;
      if (activeStatus !== 'all' && p.statusId !== activeStatus) return false;
      if (activeCategory !== 'all' && p.catLabel !== activeCategory) return false;
      if (activeBook > 0 && p.bookId !== activeBook) return false;
      if (activeProphet !== 'all' && p.prophet !== activeProphet) return false;
      if (qNorm && !p.searchIndex.includes(qNorm)) return false;
      return true;
    });

    const cntFulfilled = filtered.filter((p) => p.statusId === 'fulfilled').length;
    const cntPartial = filtered.filter((p) => p.statusId === 'partial').length;
    const cntFuture = filtered.filter((p) => p.statusId === 'future').length;

    const inlineHeaderRight = docked && hasActiveFilters()
      ? '<button type="button" class="vs-chip-btn" id="vs-prop-clear-inline">Limpar filtro</button>'
      : '<span style="color:var(--text-muted);">toque na referência para ler a passagem aqui</span>';

    let contentHtml = '';
    if (viewMode === 'B') {
      const groupMap = new Map();
      for (const p of filtered) {
        let g = groupMap.get(p.groupKey);
        if (!g) {
          g = {
            key: p.groupKey,
            catLabel: p.catLabel,
            catColor: p.catColor,
            title: p.sub || p.bookPt || p.catLabel,
            items: [],
            prophets: new Set(),
            books: new Set()
          };
          groupMap.set(p.groupKey, g);
        }
        g.items.push(p);
        g.prophets.add(p.prophet);
        if (p.bookPt) g.books.add(p.bookPt);
      }
      const groups = Array.from(groupMap.values()).sort((a, b) => b.items.length - a.items.length);
      const shownGroups = groups.slice(0, visibleLimit);

      contentHtml = `
        <div class="vs-card-head">
          <span class="vs-card-title">Por tema — ${formatIntBr(groups.length)} ${groups.length === 1 ? 'tema agrupado' : 'temas agrupados'} (${formatIntBr(filtered.length)} ${filtered.length === 1 ? 'profecia' : 'profecias'})</span>
          ${inlineHeaderRight}
        </div>
        <div style="display:flex;flex-direction:column;gap:9px;">
          ${shownGroups.map((g) => `
            <details style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${g.catColor};background:var(--bg-app);">
              <summary style="cursor:pointer;list-style:none;display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${g.catColor};">${escapeHtml(g.catLabel)}</span>
                  <span class="vs-q-badge" style="background:${g.catColor};color:#fff;border:0;">${formatIntBr(g.items.length)} ${g.items.length === 1 ? 'profecia' : 'profecias'} &#9662;</span>
                </div>
                <strong style="font-size:15px;">${escapeHtml(g.title)}</strong>
                <div style="font-size:12.8px;color:var(--text-muted);">
                  <strong>Livros:</strong> ${escapeHtml(Array.from(g.books).slice(0, 5).join(', '))}${g.books.size > 5 ? ` +${g.books.size - 5}` : ''} &nbsp;|&nbsp;
                  <strong>Profetas:</strong> ${escapeHtml(Array.from(g.prophets).slice(0, 3).join(', '))}${g.prophets.size > 3 ? ` +${g.prophets.size - 3}` : ''}
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">
                  ${g.items.slice(0, 8).map((it) => {
                    if (!it.jump) return '';
                    const bKey = `grp:${it.uid}:${it.refPt}`;
                    return `
                      <button
                        type="button"
                        class="app-open-ref-btn${activePreviewKey === bKey ? ' is-active' : ''}"
                        data-prop-ref-key="${escapeHtml(bKey)}"
                        data-prop-ref-txt="${escapeHtml(it.refPt)}"
                        data-prop-ref-fallback="${it.jump.book}:${it.jump.chapter}:${it.jump.verse}"
                        data-prop-title="${escapeHtml(`Profecia — ${it.refPt}`)}"
                        data-prop-sub="${escapeHtml(`${it.catLabel} • ${it.prophet}`)}"
                      >${escapeHtml(it.refPt)}</button>
                    `;
                  }).join('')}
                  ${g.items.length > 8 ? `<span style="font-size:12.5px;color:var(--text-muted);align-self:center;">+${g.items.length - 8} mais</span>` : ''}
                </div>
              </summary>
              <div style="margin-top:10px;display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:9px;">
                ${g.items.map((it) => buildSingleCardHtml(it)).join('')}
              </div>
            </details>
          `).join('') || '<div style="padding:16px;text-align:center;color:var(--text-muted);">Nenhum tema encontrado para estes filtros.</div>'}
        </div>
        ${groups.length > visibleLimit ? buildAutoLoadSentinelHtml({ id: 'vs-prop-more', text: `Carregando mais temas (${formatIntBr(groups.length - visibleLimit)} restantes)...` }) : ''}
      `;
    } else {
      const shown = filtered.slice(0, visibleLimit);
      contentHtml = `
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${formatIntBr(shown.length)} de ${formatIntBr(filtered.length)} ${filtered.length === 1 ? 'profecia' : 'profecias'}</span>
          ${inlineHeaderRight}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:9px;">
          ${shown.map((p) => buildSingleCardHtml(p)).join('') || '<div style="padding:16px;text-align:center;color:var(--text-muted);">Nenhuma profecia encontrada para estes filtros.</div>'}
        </div>
        ${filtered.length > visibleLimit ? buildAutoLoadSentinelHtml({ id: 'vs-prop-more', text: `Carregando mais profecias (${formatIntBr(filtered.length - visibleLimit)} restantes)...` }) : ''}
      `;
    }

    containerEl.innerHTML = `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Filtradas</span><span class="vs-kpi-value">${formatIntBr(filtered.length)}</span><span class="vs-kpi-sub">de ${formatIntBr(allData.length)} na base</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Cumpridas</span><span class="vs-kpi-value" style="color:#059669;">${formatIntBr(cntFulfilled)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Parciais</span><span class="vs-kpi-value" style="color:#d97706;">${formatIntBr(cntPartial)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Futuras</span><span class="vs-kpi-value" style="color:#7c3aed;">${formatIntBr(cntFuture)}</span></div>
      </div>

      ${docked ? '' : buildControlsHtml()}

      <div id="vs-prop-inline-host"></div>

      <section class="vs-card">
        ${contentHtml}
        <div style="font-size:12px;color:var(--text-muted);text-align:right;margin-top:6px;">
          Fonte dos dados: BibleProphecyExplorer.com (CC BY 4.0 • Catálogo Payne).
        </div>
      </section>
    `;

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-prop-clear-inline')?.addEventListener('click', () => {
        resetFilters();
        notifyTopControls(true);
        render();
      });
    }

    bindAutoLoadSentinel(containerEl, '#vs-prop-more', () => {
      const prevScroll = containerEl.scrollTop;
      visibleLimit += viewMode === 'B' ? 40 : 50;
      render();
      containerEl.scrollTop = prevScroll;
    });

    containerEl.querySelectorAll('[data-prop-ref-key]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const key = btn.getAttribute('data-prop-ref-key') || '';
        const refText = btn.getAttribute('data-prop-ref-txt') || '';
        const title = btn.getAttribute('data-prop-title') || refText;
        const subtitle = btn.getAttribute('data-prop-sub') || '';
        const [fbBook, fbCh, fbV] = (btn.getAttribute('data-prop-ref-fallback') || '').split(':').map(Number);

        if (activePreviewKey === key) {
          openInlineProphecyRef({ key: '' });
          btn.classList.remove('is-active');
          return;
        }

        openInlineProphecyRef({
          key,
          title,
          subtitle,
          refText,
          fallbackObj: fbBook > 0 ? { book: fbBook, chapter: fbCh || 1, verse: fbV || 1, label: refText } : null
        });
      });
    });
  }

  function loadData() {
    loadPropheciesDataset().then((res) => {
      if (destroyed) return;
      loading = false;
      if (res && res.length) {
        allData = res;
        loadFailed = false;
        rebuildFilterFacets();
      } else {
        loadFailed = true;
      }
      notifyTopControls(true);
      render();
    });
  }

  render();

  if (loading) loadData();

  return () => { destroyed = true; };
}

// FIM visual-studio-prophecies.js
