import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById,
  getBookShortAbbr,
  normalizeWordKey
} from '../formats/analytics-service.js';
import {
  ensureBiblePlacesLoaded,
  getBiblePlacesLoadError,
  getDatasetLocationsForBook
} from '../formats/map-gazetteer.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import { CANON_CHAPTER_COUNTS } from './visual-studio-arcs.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';
import { fetchGoogleMapsElevationProfile } from '../ai/google-cloud-services.js';

const GEO_CATEGORIES = [
  { id: 'all', label: 'Todos', color: '#2561a0' },
  { id: 'city', label: 'Cidades', color: '#2563eb' },
  { id: 'region', label: 'Regiões & Povos', color: '#7c3aed' },
  { id: 'mountain', label: 'Montes & Colinas', color: '#b45309' },
  { id: 'water', label: 'Rios, Lagos & Mares', color: '#0284c7' },
  { id: 'valley', label: 'Vales & Desertos', color: '#0d9488' },
  { id: 'structure', label: 'Portas, Marcos & Construções', color: '#64748b' }
];

function classifyPlace(place) {
  const rawType = normalizeWordKey(String(place.type || place.class || place.category || place.kind || ''));
  const rawName = normalizeWordKey(String(place.name || place.title || ''));
  const combined = `${rawType} ${rawName}`;

  if (/\b(gate|wall|tower|temple|altar|porch|portico|court|palace|fortress|citadel|house|synagogue|prison|market|forum|street|road|way|path|garden|grove|oak|tree|cave|tomb|grave|sepulchre|threshing|pillar|stone|monument|camp|praetorium|arena|theater|theatre|porta|portao|muro|muralha|torre|templo|santuario|altar|portico|patio|palacio|fortaleza|cidadela|casa\s+de|sinagoga|prisao|mercado|praca|rua|estrada|caminho|jardim|horto|bosque|carvalho|carvalhal|caverna|cova|gruta|sepultura|sepulcro|tumulo|eira|coluna|pedra\s+de|memorial|acampamento|pretorio|teatro|anfiteatro|gets[eê]mani|macpela|ebenezer|aceldama|campo\s+de\s+sangue|campo\s+do\s+oleiro|areopago|pavilhao)\b/.test(combined)) {
    return 'structure';
  }

  if (/\b(river|stream|brook|wadi|sea|lake|pool|spring|well|waters|channel|strait|gulf|bay|harbor|harbour|rio|ribeiro|riacho|torrente|mar|lago|lagoa|tanque|poco|fonte|aguas|canal|estreito|golfo|baia|porto|jordao|eufrates|tigre|nilo|jaboque|cedrom|quisom|quebar|abana|farpar|arnom|besor|querite|siloe|betesda|giom|en-rogel|galileia|genesare|tiberiades|quinerete|mar\s+morto|mar\s+salgado|mar\s+vermelho|mar\s+grande|mediterraneo|adriatico)\b/.test(combined)) {
    return 'water';
  }

  if (/\b(mountain|mount|hill|peak|ridge|rock|cliff|crag|cape|promontory|monte|montanha|serra|colina|outeiro|pico|cume|rocha|penha|penhasco|despenhadeiro|cabo|sinai|horebe|carmelo|siao|oliveiras|hermom|tabor|nebo|moria|ararate|ebal|gerizim|golgota|calvario|gilboa|pisga|seir|libano|abarim|zofim|peor|zalmom|gaas)\b/.test(combined)) {
    return 'mountain';
  }

  if (/\b(valley|desert|wilderness|plain|steppe|meadow|ravine|gorge|vale|deserto|ermo|planicie|campina|estepe|varzea|desfiladeiro|neguebe|araba|esdrelom|jezreel|hinom|ela|sidim|sarao|sarom|sefela|acor|beraca|refains|soreque|escol|josafa|sitim|deserto\s+de)\b/.test(combined)) {
    return 'valley';
  }

  if (/\b(region|country|kingdom|nation|empire|province|territory|district|island|peninsula|tribe|people|peoples|land\s+of|regiao|pais|reino|nacao|imperio|provincia|territorio|distrito|ilha|peninsula|tribo|povo|povos|terra\s+de|filhos\s+de|judeia|samaria|pereia|decapolis|itureia|traconites|idumeia|egito|assiria|babilonia|caldeia|persia|media|elao|siria|aram|mesopotamia|pada-ara|moabe|edom|amom|midia|filisteia|canaa|fenicia|asia|galacia|capadocia|bitinia|ponto|panfilia|cilicia|licaonia|frigia|misia|lidia|macedonia|acaia|grecia|ilirico|dalmacia|italia|espanha|creta|chipre|malta|patmos|rodes|samos|quios|lesbos|etiopia|cuxe|libia|cirene|arabia|saba|tarsis|ofir|gosen|gileade|basa|ruben|gade|manasses|efraim|juda|benjamim|naftali|aser|zebulom|issacar|simeao|levi|amorreus|cananeus|filisteus|heteus|heveus|jebuseus|ferezeus|girgaseus|amalequitas|amonitas|moabitas|edomitas|midianitas|ismaelitas|samaritanos|romanos|gregos|judeus|hebreus|israelitas|egipcios|assirios|babilonios|caldeus|persas|medos|sirios)\b/.test(combined)) {
    return 'region';
  }

  return 'city';
}

function getLatLon(place) {
  const lat = Number(place.lat ?? place.latitude ?? place.y);
  const lon = Number(place.lon ?? place.lng ?? place.longitude ?? place.x);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
  return { lat, lon };
}

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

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
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildGroupOptgroupsHtml(selectedId) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

function buildSearchTermsForPlace(nameKey) {
  const terms = new Set();
  if (nameKey && nameKey.length >= 2) terms.add(nameKey);
  const parts = nameKey.split(/\s+/).filter(Boolean);
  const genericWords = new Set(['ovelhas', 'aguas', 'peixes', 'vale', 'fonte', 'ouro', 'prata', 'sangue', 'oleiro', 'rei', 'deus', 'senhor', 'velha', 'nova', 'grande', 'sul', 'norte', 'leste', 'oeste']);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (last.length >= 5 && !genericWords.has(last)) terms.add(last);
  }
  return Array.from(terms);
}

export function renderAtlasTab(containerEl, {
  selectedBiblePath = '',
  initialBook = 1,
  initialChapter = 1,
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};

  let scopeType = 'book';
  let selectedGroupId = 'gospels';
  let selectedBook = Number(initialBook) || 1;
  let selectedChapter = Number(initialChapter) || 1;
  let activeCategory = 'all';
  let searchQuery = '';
  let selectedPlaceKey = '';
  let activeVerseKey = '';

  let loading = true;
  let progress = { done: 0, total: 1, percent: 0 };
  let places = [];
  let calcFromKey = '';
  let calcToKey = '';
  let abortCtrl = null;
  let reqSeq = 0;
  let destroyed = false;

  function getActiveBible() {
    const bibles = store.getBibles();
    return bibles.find((b) => b.path === selectedBiblePath) || store.getActiveBible() || bibles[0] || null;
  }

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function getCategoryCounts() {
    const catCounts = new Map(GEO_CATEGORIES.map((c) => [c.id, 0]));
    for (const p of places) {
      catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    }
    return catCounts;
  }

  function buildScopeInputsHtml() {
    const maxChap = CANON_CHAPTER_COUNTS[selectedBook] || 1;
    if (scopeType === 'group') {
      return `<div class="vs-controls-grid"><select class="vs-select" id="vs-atl-group">${buildGroupOptgroupsHtml(selectedGroupId)}</select></div>`;
    }
    if (scopeType === 'book' || scopeType === 'chapter') {
      const bookOpts = Array.from({ length: 66 }, (_, i) => {
        const b = i + 1;
        return `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`;
      }).join('');
      const chOpts = scopeType === 'chapter'
        ? `<select class="vs-select vs-select--compact" id="vs-atl-ch">${Array.from({ length: maxChap }, (_, i) => `<option value="${i + 1}" ${i + 1 === selectedChapter ? 'selected' : ''}>Capítulo ${i + 1}</option>`).join('')}</select>`
        : '';
      return `<div class="vs-controls-grid"><select class="vs-select" id="vs-atl-book">${bookOpts}</select>${chOpts}</div>`;
    }
    return '';
  }

  function buildTopControlsHtml() {
    const catCounts = getCategoryCounts();
    return `
      <section class="vs-card">
        <div class="vs-card-title">Escopo Geográfico</div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${scopeType === 'all' ? ' is-active' : ''}" data-atl-scope="all">Toda a Bíblia</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-atl-scope="group">Coleção</button>
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-atl-scope="book">Livro</button>
          <button type="button" class="vs-chip-btn${scopeType === 'chapter' ? ' is-active' : ''}" data-atl-scope="chapter">Capítulo</button>
        </div>
        ${buildScopeInputsHtml()}

        <div class="vs-card-title" style="margin-top:6px;">Filtrar Locais</div>
        <div class="vs-controls-grid">
          <input
            type="search"
            class="vs-select"
            id="vs-atl-search"
            value="${escapeHtml(searchQuery)}"
            placeholder="Filtrar por nome do local..."
            autocomplete="off"
          />
          ${(activeCategory !== 'all' || searchQuery.trim()) ? '<button type="button" class="vs-chip-btn" id="vs-atl-clear-flt">Limpar</button>' : ''}
        </div>

        <div class="vs-seg-row">
          ${GEO_CATEGORIES.map((c) => {
            const cnt = c.id === 'all' ? places.length : (catCounts.get(c.id) || 0);
            return `<button type="button" class="vs-chip-btn${activeCategory === c.id ? ' is-active' : ''}" data-atl-cat="${c.id}">${escapeHtml(c.label)} (${cnt})</button>`;
          }).join('')}
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-atl-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scopeType = btn.getAttribute('data-atl-scope') || 'book';
        activeCategory = 'all';
        notifyTopControls(true);
        loadPlacesForScope();
      });
    });
    scopeRoot.querySelector('#vs-atl-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'gospels';
      notifyTopControls(false);
      loadPlacesForScope();
    });
    scopeRoot.querySelector('#vs-atl-book')?.addEventListener('change', (ev) => {
      selectedBook = Number(ev.target.value) || 1;
      selectedChapter = 1;
      notifyTopControls(true);
      loadPlacesForScope();
    });
    scopeRoot.querySelector('#vs-atl-ch')?.addEventListener('change', (ev) => {
      selectedChapter = Number(ev.target.value) || 1;
      notifyTopControls(false);
      loadPlacesForScope();
    });
    scopeRoot.querySelectorAll('[data-atl-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-atl-cat') || 'all';
        notifyTopControls(true);
        render();
      });
    });
    scopeRoot.querySelector('#vs-atl-clear-flt')?.addEventListener('click', () => {
      activeCategory = 'all';
      searchQuery = '';
      notifyTopControls(true);
      render();
    });
    scopeRoot.querySelector('#vs-atl-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-atl-search');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      }
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        let scopeLbl = getBookName(selectedBook);
        if (scopeType === 'all') scopeLbl = 'Toda a Bíblia';
        else if (scopeType === 'group') scopeLbl = getBookGroupById(selectedGroupId).label;
        else if (scopeType === 'chapter') scopeLbl = `${getBookShortAbbr(selectedBook)} ${selectedChapter}`;

        const catObj = activeCategory !== 'all' ? GEO_CATEGORIES.find((c) => c.id === activeCategory) : null;
        const extras = [];
        if (catObj) extras.push(catObj.label);
        if (searchQuery.trim()) extras.push(`"${searchQuery.trim()}"`);
        return extras.length ? `${scopeLbl} • ${extras.join(' • ')}` : scopeLbl;
      },
      hasDot: () => Boolean(scopeType !== 'book' || activeCategory !== 'all' || searchQuery.trim()),
      buildHtml: buildTopControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true }),
      onRefresh: () => loadPlacesForScope()
    });
  }

  function cancelLoad() {
    if (abortCtrl) {
      try { abortCtrl.abort(); } catch (err) { /* noop */ }
      abortCtrl = null;
    }
    loading = false;
  }

  function openInlineAtlasRef({ key, title, subtitle, refObj }) {
    const host = containerEl.querySelector('#vs-atl-inline-host');
    if (!host) return;
    if (!key || !refObj) {
      activeVerseKey = '';
      host.innerHTML = '';
      return;
    }

    activeVerseKey = key;
    containerEl.querySelectorAll('[data-atl-vkey]').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-atl-vkey') === activeVerseKey);
    });

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: [refObj],
      preferredBiblePath: selectedBiblePath,
      onNavigateVerse,
      onClose: () => {
        activeVerseKey = '';
        containerEl.querySelectorAll('[data-atl-vkey]').forEach((el) => el.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  async function loadPlacesForScope() {
    if (destroyed) return;
    cancelLoad();
    const seq = ++reqSeq;
    abortCtrl = new AbortController();
    const signal = abortCtrl.signal;

    loading = true;
    selectedPlaceKey = '';
    activeVerseKey = '';
    progress = { done: 0, total: 1, percent: 0 };
    render();

    await ensureBiblePlacesLoaded().catch(() => false);
    if (destroyed || seq !== reqSeq || signal.aborted) return;

    let booksToScan = [];
    if (scopeType === 'all') {
      for (let b = 1; b <= 66; b++) booksToScan.push(b);
    } else if (scopeType === 'group') {
      booksToScan = getBookGroupById(selectedGroupId).books.slice();
    } else {
      booksToScan = [selectedBook];
    }

    const merged = new Map();
    const placesByBook = new Map();

    for (const b of booksToScan) {
      const list = getDatasetLocationsForBook(b, { limit: 300 }) || [];
      const bookRecs = [];
      for (const raw of list) {
        if (!raw || !raw.name) continue;
        const key = normalizeWordKey(raw.name);
        if (!key) continue;
        let rec = merged.get(key);
        if (!rec) {
          rec = {
            key,
            name: raw.name,
            category: classifyPlace(raw),
            coords: getLatLon(raw),
            books: new Set(),
            mentions: 0,
            verses: [],
            searchTerms: buildSearchTermsForPlace(key),
            firstBook: b,
            firstChapter: Number(raw.chapter || raw.ch || 1) || 1,
            firstVerse: Number(raw.verse || raw.v || 1) || 1
          };
          merged.set(key, rec);
        }
        rec.books.add(b);
        if (!rec.coords) rec.coords = getLatLon(raw);
        bookRecs.push(rec);
      }
      placesByBook.set(b, bookRecs);
    }

    const bible = getActiveBible();
    const adapter = bible ? getAdapterForModule(bible) : null;

    if (adapter && merged.size > 0) {
      const tasks = [];
      if (scopeType === 'chapter') {
        tasks.push({ book: selectedBook, chapter: selectedChapter });
      } else {
        for (const b of booksToScan) {
          if (!(placesByBook.get(b) || []).length) continue;
          let chs = store.getCachedChapters(bible.path, b);
          if (!Array.isArray(chs) || !chs.length) {
            chs = await adapter.getChaptersForBook(bible.path, b).catch(() => []);
            if (Array.isArray(chs) && chs.length) store.setCachedChapters(bible.path, b, chs);
          }
          for (const ch of Array.isArray(chs) ? chs : []) {
            tasks.push({ book: b, chapter: Number(ch) });
          }
        }
      }

      const totalTasks = tasks.length;
      const BATCH = 8;

      for (let i = 0; i < totalTasks; i += BATCH) {
        if (destroyed || seq !== reqSeq || signal.aborted) return;
        const batch = tasks.slice(i, i + BATCH);
        const batchRes = await Promise.all(
          batch.map((t) =>
            adapter
              .getChapterVerses(bible.path, t.book, t.chapter, { showStrongs: false, showMorph: false })
              .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
              .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
          )
        );

        if (destroyed || seq !== reqSeq || signal.aborted) return;

        for (const chObj of batchRes) {
          const candidates = placesByBook.get(chObj.book) || [];
          if (!candidates.length) continue;

          for (const v of chObj.verses) {
            const vNum = Number(v && v.verse) || 0;
            if (!vNum) continue;
            const plain = extractPlainVerse(v);
            if (!plain) continue;
            const normText = ` ${normalizeWordKey(plain).replace(/[^a-z0-9]+/g, ' ')} `;

            for (const rec of candidates) {
              let matched = false;
              for (const term of rec.searchTerms) {
                const needle = ` ${term.replace(/[^a-z0-9]+/g, ' ')} `;
                if (normText.includes(needle)) {
                  matched = true;
                  break;
                }
              }
              if (!matched) continue;

              rec.mentions += 1;
              if (rec.verses.length < 60) {
                rec.verses.push({
                  book: chObj.book,
                  chapter: chObj.chapter,
                  verse: vNum,
                  ref: formatReference(chObj.book, chObj.chapter, vNum),
                  snippet: plain.length > 155 ? `${plain.slice(0, 153).trim()}…` : plain
                });
              }
            }
          }
        }

        const done = Math.min(totalTasks, i + batch.length);
        progress = { done, total: totalTasks, percent: Math.round((done / Math.max(1, totalTasks)) * 100) };
        if (totalTasks > 12) render();
      }
    }

    if (destroyed || seq !== reqSeq || signal.aborted) return;

    let resultList = Array.from(merged.values());
    if (scopeType === 'chapter') {
      resultList = resultList.filter((p) => p.mentions > 0);
    }

    resultList.sort((a, b) => (b.mentions - a.mentions) || (b.books.size - a.books.size) || a.name.localeCompare(b.name));
    places = resultList;

    const withCoords = places.filter((p) => p.coords);
    if (withCoords.length >= 2) {
      if (!withCoords.some((p) => p.key === calcFromKey)) calcFromKey = withCoords[0].key;
      if (!withCoords.some((p) => p.key === calcToKey) || calcToKey === calcFromKey) {
        calcToKey = withCoords[1].key;
      }
    } else {
      calcFromKey = '';
      calcToKey = '';
    }

    loading = false;
    abortCtrl = null;
    notifyTopControls(true);
    render();
  }

  function render() {
    if (destroyed || !containerEl) return;

    const catMap = new Map(GEO_CATEGORIES.map((c) => [c.id, c]));
    const catCounts = getCategoryCounts();

    const normSearch = normalizeWordKey(searchQuery);
    const filtered = places.filter((p) => {
      if (activeCategory !== 'all' && p.category !== activeCategory) return false;
      if (normSearch && !p.key.includes(normSearch)) return false;
      return true;
    });

    const withCoords = places.filter((p) => p.coords);
    const fromPlace = withCoords.find((p) => p.key === calcFromKey) || null;
    const toPlace = withCoords.find((p) => p.key === calcToKey) || null;
    const selectedPlace = selectedPlaceKey ? places.find((p) => p.key === selectedPlaceKey) || null : null;

    let distBoxHtml = '';
    if (fromPlace && toPlace && fromPlace.coords && toPlace.coords) {
      const straightKm = haversineKm(fromPlace.coords, toPlace.coords);
      const roadKm = straightKm * 1.25;
      const walkDays = roadKm / 30;
      distBoxHtml = `
        <div style="padding:12px 14px;border-radius:10px;border:1.5px solid var(--accent);background:var(--accent-soft);display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;">
          <div>
            <div style="font-size:13px;color:var(--text-muted);font-weight:700;">${escapeHtml(fromPlace.name)} &harr; ${escapeHtml(toPlace.name)}</div>
            <div style="font-size:19px;font-weight:800;color:var(--accent);">
              ${straightKm.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km <span style="font-size:13px;font-weight:600;color:var(--text-muted);">(linha reta)</span>
            </div>
          </div>
          <div style="font-size:13.5px;line-height:1.45;">
            <div><strong>Rota terrestre aprox.:</strong> ~${roadKm.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} km</div>
            <div><strong>Caminhada bíblica (~30 km/dia):</strong> ~${walkDays < 1 ? `${Math.max(1, Math.round(roadKm / 4))} h` : `${walkDays.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${walkDays >= 1.95 ? 'dias' : 'dia'}`}</div>
          </div>
        </div>
      `;
    }

    const detailHtml = selectedPlace
      ? `
        <section class="vs-card" id="vs-atl-detail-card" style="border:1.5px solid var(--accent);">
          <div class="vs-card-head">
            <div>
              <div style="font-size:17px;font-weight:800;color:var(--accent);">${escapeHtml(selectedPlace.name)}</div>
              <div style="font-size:13px;color:var(--text-muted);">
                ${selectedPlace.mentions > 0 ? `${formatIntBr(selectedPlace.mentions)} ${selectedPlace.mentions === 1 ? 'menção encontrada' : 'menções encontradas'}` : 'Presente na base geográfica deste escopo'}
                ${selectedPlace.coords ? ` • GPS: ${selectedPlace.coords.lat.toFixed(2)}°, ${selectedPlace.coords.lon.toFixed(2)}°` : ''}
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${selectedPlace.coords ? `<button type="button" class="vs-chip-btn" data-atl-map="${escapeHtml(selectedPlace.key)}">Ver no mapa</button>` : ''}
              <button type="button" class="vs-chip-btn" id="vs-atl-close-detail" aria-label="Fechar detalhe">&times;</button>
            </div>
          </div>

          <div id="vs-atl-inline-host"></div>

          ${selectedPlace.verses.length
            ? `
              <div style="font-size:13px;font-weight:700;color:var(--text-muted);">
                Toque em um versículo para ler a passagem aqui (${selectedPlace.verses.length}${selectedPlace.mentions > selectedPlace.verses.length ? ` de ${formatIntBr(selectedPlace.mentions)}` : ''}):
              </div>
              <div class="vs-occ-list">
                ${selectedPlace.verses.map((v, vIdx) => {
                  const vKey = `atl:${selectedPlace.key}:${vIdx}:${v.book}:${v.chapter}:${v.verse}`;
                  return `
                    <button
                      type="button"
                      class="vs-occ-item${activeVerseKey === vKey ? ' is-active' : ''}"
                      data-atl-vkey="${escapeHtml(vKey)}"
                      data-atl-vref="${v.book}:${v.chapter}:${v.verse}"
                      data-atl-vlbl="${escapeHtml(v.ref)}"
                    >
                      <span class="vs-occ-ref">${escapeHtml(v.ref)}</span>
                      <span class="vs-occ-snippet">${escapeHtml(v.snippet)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            `
            : `
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13.5px;color:var(--text-muted);">
                <span>O nome exato não apareceu literalmente nesta tradução (pode usar grafia alternativa).</span>
                <button
                  type="button"
                  class="app-open-ref-btn"
                  data-atl-vkey="atl:fallback:${escapeHtml(selectedPlace.key)}"
                  data-atl-vref="${selectedPlace.firstBook}:${selectedPlace.firstChapter}:${selectedPlace.firstVerse}"
                  data-atl-vlbl="${escapeHtml(`${getBookName(selectedPlace.firstBook)} ${selectedPlace.firstChapter}:${selectedPlace.firstVerse}`)}"
                >${escapeHtml(`${getBookShortAbbr(selectedPlace.firstBook)} ${selectedPlace.firstChapter}:${selectedPlace.firstVerse}`)}</button>
              </div>
            `}
        </section>
      `
      : '';

    const hasInlineFilter = activeCategory !== 'all' || Boolean(searchQuery.trim());

    containerEl.innerHTML = `
      ${docked ? '' : `
        <section class="vs-card">
          <div class="vs-card-title">Atlas Estatístico &amp; Geografia Bíblica</div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${scopeType === 'all' ? ' is-active' : ''}" data-atl-scope="all">Toda a Bíblia</button>
            <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-atl-scope="group">Coleção</button>
            <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-atl-scope="book">Livro</button>
            <button type="button" class="vs-chip-btn${scopeType === 'chapter' ? ' is-active' : ''}" data-atl-scope="chapter">Capítulo</button>
          </div>
          ${buildScopeInputsHtml()}
        </section>
      `}

      ${loading ? `
        <section class="vs-progress-box">
          <div style="font-weight:700;">Mapeando locais e contando menções reais...</div>
          <div style="font-size:13px;color:var(--text-muted);">${progress.done} de ${progress.total} ${progress.total === 1 ? 'capítulo' : 'capítulos'} (${progress.percent}%)</div>
          <div class="vs-progress-track"><div class="vs-progress-fill" style="width:${Math.max(4, progress.percent)}%;"></div></div>
          <button type="button" class="vs-chip-btn" id="vs-atl-cancel">Cancelar</button>
        </section>
      ` : `
        <div class="vs-kpi-grid vs-kpi-grid--3x2">
          <button type="button" class="vs-kpi-card vs-kpi-card--clickable${activeCategory === 'city' ? ' is-active' : ''}" data-atl-kpi-cat="city" title="Filtrar por Cidades"><span class="vs-kpi-label">Cidades</span><span class="vs-kpi-value" style="color:#2563eb;">${formatIntBr(catCounts.get('city') || 0)}</span></button>
          <button type="button" class="vs-kpi-card vs-kpi-card--clickable${activeCategory === 'region' ? ' is-active' : ''}" data-atl-kpi-cat="region" title="Filtrar por Regiões e Povos"><span class="vs-kpi-label">Regiões &amp; Povos</span><span class="vs-kpi-value" style="color:#7c3aed;">${formatIntBr(catCounts.get('region') || 0)}</span></button>
          <button type="button" class="vs-kpi-card vs-kpi-card--clickable${activeCategory === 'mountain' ? ' is-active' : ''}" data-atl-kpi-cat="mountain" title="Filtrar por Montes e Colinas"><span class="vs-kpi-label">Montes &amp; Colinas</span><span class="vs-kpi-value" style="color:#b45309;">${formatIntBr(catCounts.get('mountain') || 0)}</span></button>
          <button type="button" class="vs-kpi-card vs-kpi-card--clickable${activeCategory === 'water' ? ' is-active' : ''}" data-atl-kpi-cat="water" title="Filtrar por Rios, Lagos e Mares"><span class="vs-kpi-label">Rios, Lagos &amp; Mares</span><span class="vs-kpi-value" style="color:#0284c7;">${formatIntBr(catCounts.get('water') || 0)}</span></button>
          <button type="button" class="vs-kpi-card vs-kpi-card--clickable${activeCategory === 'valley' ? ' is-active' : ''}" data-atl-kpi-cat="valley" title="Filtrar por Vales e Desertos"><span class="vs-kpi-label">Vales &amp; Desertos</span><span class="vs-kpi-value" style="color:#0d9488;">${formatIntBr(catCounts.get('valley') || 0)}</span></button>
          <button type="button" class="vs-kpi-card vs-kpi-card--clickable${activeCategory === 'structure' ? ' is-active' : ''}" data-atl-kpi-cat="structure" title="Filtrar por Portas e Marcos"><span class="vs-kpi-label">Portas &amp; Marcos</span><span class="vs-kpi-value" style="color:#64748b;">${formatIntBr(catCounts.get('structure') || 0)}</span></button>
        </div>

        ${withCoords.length >= 2 ? `
          <section class="vs-card">
            <div class="vs-card-head">
              <div class="vs-card-title">Calculadora de Distância Bíblica (GPS Real)</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="vs-chip-btn" id="vs-atl-swap" title="Inverter origem e destino">Inverter ⇄</button>
                <button type="button" class="vs-chip-btn" id="vs-atl-elev" title="Consultar perfil de relevo real entre os dois locais (Google Maps)">Relevo Real</button>
              </div>
            </div>
            <div class="vs-controls-grid">
              <select class="vs-select" id="vs-atl-from" aria-label="Origem">
                ${withCoords.slice(0, 150).map((p) => `<option value="${escapeHtml(p.key)}" ${p.key === calcFromKey ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
              <select class="vs-select" id="vs-atl-to" aria-label="Destino">
                ${withCoords.slice(0, 150).map((p) => `<option value="${escapeHtml(p.key)}" ${p.key === calcToKey ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
            </div>
            ${distBoxHtml}
            <div id="vs-atl-elev-box" style="display:none;margin-top:8px;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;line-height:1.45;"></div>
          </section>
        ` : ''}

        ${detailHtml}

        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Locais Encontrados (${formatIntBr(filtered.length)})</span>
            ${docked
              ? (hasInlineFilter ? '<button type="button" class="vs-chip-btn" id="vs-atl-clear-inline">Limpar filtro</button>' : '')
              : `<input type="text" class="vs-select vs-select--compact" id="vs-atl-search" value="${escapeHtml(searchQuery)}" placeholder="Filtrar nome..." style="max-width:240px;" />`}
          </div>
          ${docked ? '' : `
            <div class="vs-seg-row">
              ${GEO_CATEGORIES.map((c) => {
                const cnt = c.id === 'all' ? places.length : (catCounts.get(c.id) || 0);
                return `<button type="button" class="vs-chip-btn${activeCategory === c.id ? ' is-active' : ''}" data-atl-cat="${c.id}">${escapeHtml(c.label)} (${cnt})</button>`;
              }).join('')}
            </div>
          `}

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:9px;">
            ${filtered.slice(0, 140).map((p) => {
              const cat = catMap.get(p.category) || GEO_CATEGORIES[1];
              const bookList = Array.from(p.books).slice(0, 5).map((b) => getBookShortAbbr(b)).join(', ');
              const extraBooks = p.books.size > 5 ? ` +${p.books.size - 5}` : '';
              const isSel = selectedPlaceKey === p.key;
              return `
                <article style="padding:11px 12px;border-radius:10px;border:1px solid ${isSel ? 'var(--accent)' : 'var(--border)'};border-left:4px solid ${cat.color};background:${isSel ? 'var(--bg-surface)' : 'var(--bg-app)'};display:flex;flex-direction:column;gap:5px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <strong>${escapeHtml(p.name)}</strong>
                    <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                      ${p.coords ? `<button type="button" class="vs-chip-btn" data-atl-map="${escapeHtml(p.key)}" style="min-height:40px;">Ver no mapa</button>` : ''}
                      <button type="button" class="app-open-ref-btn${isSel ? ' is-active' : ''}" data-atl-inspect="${escapeHtml(p.key)}" style="min-height:40px;">Abrir (${p.mentions > 0 ? formatIntBr(p.mentions) : 'ver'})</button>
                    </span>
                  </div>
                  <div style="font-size:12.5px;font-weight:700;color:${cat.color};">${escapeHtml(cat.label)}${p.coords ? ` • ${p.coords.lat.toFixed(2)}°, ${p.coords.lon.toFixed(2)}°` : ''}</div>
                  <div style="font-size:12.5px;color:var(--text-muted);">${p.mentions > 0 ? `${formatIntBr(p.mentions)} ${p.mentions === 1 ? 'menção' : 'menções'}` : 'Citado na região'} • ${escapeHtml(bookList)}${extraBooks}</div>
                </article>
              `;
            }).join('') || `<div style="padding:18px;text-align:center;color:var(--text-muted);">${escapeHtml(getBiblePlacesLoadError() || 'Nenhum local geográfico encontrado para este filtro.')}</div>`}
          </div>
          ${filtered.length > 140 ? `<p style="margin:10px 2px 0;font-size:13px;color:var(--text-muted);">Mostrando os 140 mais citados de ${formatIntBr(filtered.length)} locais. Use a busca ou a categoria na caixa de controles para chegar aos demais.</p>` : ''}
        </section>
      `}
    `;

    containerEl.querySelector('#vs-atl-cancel')?.addEventListener('click', () => { cancelLoad(); render(); });

    containerEl.querySelectorAll('[data-atl-kpi-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-atl-kpi-cat') || 'all';
        activeCategory = activeCategory === cat ? 'all' : cat;
        notifyTopControls(true);
        render();
      });
    });

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-atl-clear-inline')?.addEventListener('click', () => {
        activeCategory = 'all';
        searchQuery = '';
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelector('#vs-atl-from')?.addEventListener('change', (ev) => { calcFromKey = ev.target.value || ''; render(); });
    containerEl.querySelector('#vs-atl-to')?.addEventListener('change', (ev) => { calcToKey = ev.target.value || ''; render(); });
    containerEl.querySelector('#vs-atl-swap')?.addEventListener('click', () => {
      const prevFrom = calcFromKey;
      calcFromKey = calcToKey;
      calcToKey = prevFrom;
      render();
    });
    containerEl.querySelector('#vs-atl-elev')?.addEventListener('click', async () => {
      const elevBox = containerEl.querySelector('#vs-atl-elev-box');
      if (!elevBox || !fromPlace?.coords || !toPlace?.coords) return;
      elevBox.style.display = 'block';
      elevBox.innerHTML = '<span style="color:var(--text-muted);">Consultando altitude real no Google Maps...</span>';
      const res = await fetchGoogleMapsElevationProfile(
        [[fromPlace.coords.lat, fromPlace.coords.lon], [toPlace.coords.lat, toPlace.coords.lon]],
        { samples: 20 }
      );
      if (destroyed) return;
      if (!res.ok) {
        elevBox.innerHTML = `<span style="color:#b45309;">${escapeHtml(res.reason || 'Não foi possível obter o perfil de relevo.')}</span>`;
        return;
      }
      const startM = res.points?.[0]?.elevationM ?? 0;
      const endM = res.points?.[res.points.length - 1]?.elevationM ?? 0;
      const diffM = endM - startM;
      const diffLabel = diffM === 0 ? 'mesmo nível' : (diffM > 0 ? `+${diffM} m (subida líquida)` : `${diffM} m (descida líquida)`);
      elevBox.innerHTML = `
        <div style="font-weight:700;margin-bottom:4px;">Perfil de Relevo Real (${escapeHtml(fromPlace.name)} &rarr; ${escapeHtml(toPlace.name)})</div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;font-variant-numeric:tabular-nums;">
          <span><strong>Saída:</strong> ${startM} m</span>
          <span><strong>Chegada:</strong> ${endM} m</span>
          <span><strong>Desnível:</strong> ${diffLabel}</span>
          <span><strong>Mín / Máx:</strong> ${res.minM} m / ${res.maxM} m</span>
          <span><strong>Subida acumulada:</strong> +${res.climbM} m</span>
        </div>
      `;
    });
    containerEl.querySelectorAll('[data-atl-inspect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.getAttribute('data-atl-inspect') || '';
        selectedPlaceKey = selectedPlaceKey === k ? '' : k;
        activeVerseKey = '';
        render();
        if (selectedPlaceKey) {
          window.requestAnimationFrame(() => {
            const card = containerEl.querySelector('#vs-atl-detail-card');
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        }
      });
    });
    containerEl.querySelectorAll('[data-atl-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const place = places.find((x) => x.key === btn.getAttribute('data-atl-map'));
        if (!place?.coords) return;
        window.dispatchEvent(new CustomEvent('app:open-maps', {
          detail: { initialPlace: place.name, lat: place.coords.lat, lng: place.coords.lon }
        }));
      });
    });
    containerEl.querySelector('#vs-atl-close-detail')?.addEventListener('click', () => {
      selectedPlaceKey = '';
      activeVerseKey = '';
      render();
    });
    containerEl.querySelectorAll('[data-atl-vkey]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-atl-vkey') || '';
        const [b, c, v] = (btn.getAttribute('data-atl-vref') || '').split(':').map(Number);
        const lbl = btn.getAttribute('data-atl-vlbl') || '';
        if (!selectedPlace || !(b > 0 && c > 0)) return;

        if (activeVerseKey === key) {
          openInlineAtlasRef({ key: '' });
          btn.classList.remove('is-active');
          return;
        }

        openInlineAtlasRef({
          key,
          title: selectedPlace.name,
          subtitle: lbl,
          refObj: { book: b, chapter: c, verse: v || 1, label: lbl }
        });
      });
    });
  }

  loadPlacesForScope();
  return () => { destroyed = true; cancelLoad(); };
}

// FIM visual-studio-atlas.js
