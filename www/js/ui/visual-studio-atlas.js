import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById,
  getBookShortAbbr,
  normalizeWordKey
} from '../formats/analytics-service.js';
import {
  ensureBiblePlacesLoaded,
  getDatasetLocationsForBook
} from '../formats/map-gazetteer.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import { CANON_CHAPTER_COUNTS } from './visual-studio-arcs.js';

const GEO_CATEGORIES = [
  { id: 'all', label: 'Todos', color: '#2561a0' },
  { id: 'city', label: 'Cidades', color: '#2563eb' },
  { id: 'region', label: 'Regiões & Povos', color: '#7c3aed' },
  { id: 'mountain', label: 'Montes & Colinas', color: '#b45309' },
  { id: 'water', label: 'Rios, Lagos & Mares', color: '#0284c7' },
  { id: 'valley', label: 'Vales & Desertos', color: '#0d9488' }
];

function classifyPlace(place) {
  const rawType = normalizeWordKey(String(place.type || place.class || place.category || place.kind || ''));
  const rawName = normalizeWordKey(String(place.name || place.title || ''));
  const combined = `${rawType} ${rawName}`;

  if (/\b(river|stream|brook|wadi|sea|lake|pool|spring|well|rio|ribeiro|riacho|mar|lago|tanque|poco|fonte|jordao|eufrates|tigre|nilo|jaboque|cedrom|galileia|morto|vermelho|mediterraneo)\b/.test(combined)) {
    return 'water';
  }
  if (/\b(mountain|mount|hill|peak|ridge|rock|monte|montanha|serra|colina|pico|rocha|sinai|horebe|carmelo|siao|oliveiras|hermom|tabor|nebo|moria|ararate|ebal|gerizim|golgota)\b/.test(combined)) {
    return 'mountain';
  }
  if (/\b(valley|desert|wilderness|plain|field|vale|deserto|planicie|campo|estepe|esdrelom|jezreel|hinom|ela|sidim|sarao|neguebe|juda|sin|para)\b/.test(combined)) {
    return 'valley';
  }
  if (/\b(region|country|kingdom|nation|tribe|people|territory|island|regiao|pais|reino|nacao|tribo|povo|ilha|terra|judeia|samaria|galileia|egito|assiria|babilonia|persia|siria|aram|moabe|edom|amom|filisteia|canaa|asia|macedonia|acaia|italia|espanha|creta|chipre|etiopia|arabia|midia)\b/.test(combined)) {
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

function extractPlainTextFromVerses(verses) {
  return (Array.isArray(verses) ? verses : [])
    .map((v) => String((v && (v.text || v.html)) || '').replace(/<[^>]*>/g, ' '))
    .join(' ');
}

export function renderAtlasTab(containerEl, {
  selectedBiblePath = '',
  initialBook = 1,
  initialChapter = 1,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return () => {};

  let scopeType = 'book'; // 'all' | 'group' | 'book' | 'chapter'
  let selectedGroupId = 'gospels';
  let selectedBook = Number(initialBook) || 1;
  let selectedChapter = Number(initialChapter) || 1;
  let activeCategory = 'all';
  let searchQuery = '';

  let loading = true;
  let places = [];
  let calcFromKey = '';
  let calcToKey = '';
  let reqSeq = 0;
  let destroyed = false;

  function getActiveBible() {
    const bibles = store.getBibles();
    return bibles.find((b) => b.path === selectedBiblePath) || store.getActiveBible() || bibles[0] || null;
  }

  async function loadPlacesForScope() {
    if (destroyed) return;
    const seq = ++reqSeq;
    loading = true;
    render();

    await ensureBiblePlacesLoaded().catch(() => false);
    if (destroyed || seq !== reqSeq) return;

    let booksToScan = [];
    if (scopeType === 'all') {
      for (let b = 1; b <= 66; b++) booksToScan.push(b);
    } else if (scopeType === 'group') {
      booksToScan = getBookGroupById(selectedGroupId).books.slice();
    } else {
      booksToScan = [selectedBook];
    }

    const merged = new Map();
    for (const b of booksToScan) {
      const list = getDatasetLocationsForBook(b, { limit: 250 }) || [];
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
            firstBook: b,
            firstChapter: Number(raw.chapter || raw.ch || 1) || 1,
            firstVerse: Number(raw.verse || raw.v || 1) || 1
          };
          merged.set(key, rec);
        }
        rec.books.add(b);
        rec.mentions += Math.max(1, Number(raw.count || raw.mentions || 1));
        if (!rec.coords) rec.coords = getLatLon(raw);
      }
    }

    let resultList = Array.from(merged.values());

    // Filtro por capítulo específico: cruza os topônimos do livro com o texto real do capítulo na Bíblia ativa
    if (scopeType === 'chapter' && resultList.length) {
      const bible = getActiveBible();
      const adapter = bible ? getAdapterForModule(bible) : null;
      if (adapter) {
        try {
          const verses = await adapter.getChapterVerses(bible.path, selectedBook, selectedChapter, {
            showStrongs: false,
            showMorph: false
          });
          if (destroyed || seq !== reqSeq) return;
          const normChapterText = normalizeWordKey(extractPlainTextFromVerses(verses));
          if (normChapterText) {
            resultList = resultList.filter((p) => {
              const parts = p.key.split(/\s+/).filter((w) => w.length >= 3);
              if (!parts.length) return false;
              return normChapterText.includes(p.key) || (parts.length > 1 && normChapterText.includes(parts[parts.length - 1]));
            });
            for (const p of resultList) p.firstChapter = selectedChapter;
          }
        } catch (err) { /* mantém lista do livro se falhar */ }
      }
    }

    resultList.sort((a, b) => (b.books.size - a.books.size) || (b.mentions - a.mentions) || a.name.localeCompare(b.name));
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
    render();
  }

  function render() {
    if (destroyed || !containerEl) return;

    const catMap = new Map(GEO_CATEGORIES.map((c) => [c.id, c]));
    const catCounts = new Map(GEO_CATEGORIES.map((c) => [c.id, 0]));
    for (const p of places) {
      catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    }

    const normSearch = normalizeWordKey(searchQuery);
    const filtered = places.filter((p) => {
      if (activeCategory !== 'all' && p.category !== activeCategory) return false;
      if (normSearch && !p.key.includes(normSearch)) return false;
      return true;
    });

    const withCoords = places.filter((p) => p.coords);
    const fromPlace = withCoords.find((p) => p.key === calcFromKey) || null;
    const toPlace = withCoords.find((p) => p.key === calcToKey) || null;

    let distBoxHtml = '';
    if (fromPlace && toPlace && fromPlace.coords && toPlace.coords) {
      const straightKm = haversineKm(fromPlace.coords, toPlace.coords);
      const roadKm = straightKm * 1.25;
      const walkDays = roadKm / 30;
      distBoxHtml = `
        <div style="padding:10px 12px;border-radius:10px;border:1.5px solid var(--accent,#2561a0);background:rgba(37,97,160,0.08);display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;">
          <div>
            <div style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(fromPlace.name)} &harr; ${escapeHtml(toPlace.name)}</div>
            <div style="font-size:18px;font-weight:900;color:var(--accent);">
              ${straightKm.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km <span style="font-size:12px;font-weight:700;color:var(--text-muted);">(linha reta)</span>
            </div>
          </div>
          <div style="font-size:12.2px;line-height:1.4;">
            <div><strong>Rota terrestre aprox.:</strong> ~${roadKm.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} km</div>
            <div><strong>Caminhada bíblica (~30 km/dia):</strong> ~${walkDays < 1 ? `${Math.max(1, Math.round(roadKm / 4))} h` : `${walkDays.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dia(s)`}</div>
          </div>
        </div>
      `;
    }

    const maxChap = CANON_CHAPTER_COUNTS[selectedBook] || 1;
    let scopeInputsHtml = '';
    if (scopeType === 'group') {
      scopeInputsHtml = `<div class="vs-controls-grid"><select class="vs-select" id="vs-atl-group">${buildGroupOptgroupsHtml(selectedGroupId)}</select></div>`;
    } else if (scopeType === 'book' || scopeType === 'chapter') {
      const bookOpts = Array.from({ length: 66 }, (_, i) => {
        const b = i + 1;
        return `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`;
      }).join('');
      const chOpts = scopeType === 'chapter'
        ? `<select class="vs-select vs-select--compact" id="vs-atl-ch">${Array.from({ length: maxChap }, (_, i) => `<option value="${i + 1}" ${i + 1 === selectedChapter ? 'selected' : ''}>Capítulo ${i + 1}</option>`).join('')}</select>`
        : '';
      scopeInputsHtml = `<div class="vs-controls-grid"><select class="vs-select" id="vs-atl-book">${bookOpts}</select>${chOpts}</div>`;
    }

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Atlas Estatístico &amp; Geografia Bíblica</div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${scopeType === 'all' ? ' is-active' : ''}" data-atl-scope="all">Toda a Bíblia</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-atl-scope="group">Coleção</button>
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-atl-scope="book">Livro</button>
          <button type="button" class="vs-chip-btn${scopeType === 'chapter' ? ' is-active' : ''}" data-atl-scope="chapter">Capítulo</button>
        </div>
        ${scopeInputsHtml}
      </section>

      ${loading ? '<section class="vs-progress-box"><div style="font-weight:700;">Mapeando locais geográficos...</div></section>' : `
        <div class="vs-kpi-grid">
          <div class="vs-kpi-card"><span class="vs-kpi-label">Locais Únicos</span><span class="vs-kpi-value">${formatIntBr(places.length)}</span><span class="vs-kpi-sub">${formatIntBr(withCoords.length)} com GPS</span></div>
          <div class="vs-kpi-card"><span class="vs-kpi-label">Cidades</span><span class="vs-kpi-value" style="color:#2563eb;">${formatIntBr(catCounts.get('city') || 0)}</span></div>
          <div class="vs-kpi-card"><span class="vs-kpi-label">Regiões &amp; Povos</span><span class="vs-kpi-value" style="color:#7c3aed;">${formatIntBr(catCounts.get('region') || 0)}</span></div>
          <div class="vs-kpi-card"><span class="vs-kpi-label">Montes &amp; Águas</span><span class="vs-kpi-value" style="color:#0284c7;">${formatIntBr((catCounts.get('mountain') || 0) + (catCounts.get('water') || 0))}</span><span class="vs-kpi-sub">${catCounts.get('mountain') || 0} montes • ${catCounts.get('water') || 0} rios/mares</span></div>
        </div>

        ${withCoords.length >= 2 ? `
          <section class="vs-card">
            <div class="vs-card-title">&#128207; Calculadora de Distância Bíblica (GPS Real)</div>
            <div class="vs-controls-grid">
              <select class="vs-select" id="vs-atl-from" aria-label="Origem">
                ${withCoords.slice(0, 120).map((p) => `<option value="${escapeHtml(p.key)}" ${p.key === calcFromKey ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
              <select class="vs-select" id="vs-atl-to" aria-label="Destino">
                ${withCoords.slice(0, 120).map((p) => `<option value="${escapeHtml(p.key)}" ${p.key === calcToKey ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
            </div>
            ${distBoxHtml}
          </section>
        ` : ''}

        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Locais Encontrados (${formatIntBr(filtered.length)})</span>
            <input type="text" class="vs-select vs-select--compact" id="vs-atl-search" value="${escapeHtml(searchQuery)}" placeholder="Filtrar nome..." style="max-width:170px;" />
          </div>
          <div class="vs-seg-row">
            ${GEO_CATEGORIES.map((c) => {
              const cnt = c.id === 'all' ? places.length : (catCounts.get(c.id) || 0);
              return `<button type="button" class="vs-chip-btn${activeCategory === c.id ? ' is-active' : ''}" data-atl-cat="${c.id}" style="padding:3px 9px;font-size:11.5px;">${escapeHtml(c.label)} (${cnt})</button>`;
            }).join('')}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:8px;max-height:420px;overflow-y:auto;">
            ${filtered.slice(0, 120).map((p) => {
              const cat = catMap.get(p.category) || GEO_CATEGORIES[1];
              const bookList = Array.from(p.books).slice(0, 5).map((b) => getBookShortAbbr(b)).join(', ');
              const extraBooks = p.books.size > 5 ? ` +${p.books.size - 5}` : '';
              return `
                <article style="padding:9px 10px;border-radius:10px;border:1px solid var(--border,rgba(0,0,0,0.1));border-left:4px solid ${cat.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:4px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <strong style="font-size:13.4px;">${escapeHtml(p.name)}</strong>
                    <button type="button" class="vs-chip-btn is-active" data-atl-jump="${p.firstBook}:${p.firstChapter}:${p.firstVerse}" style="padding:2px 7px;font-size:10.8px;">Abrir</button>
                  </div>
                  <div style="font-size:11px;font-weight:700;color:${cat.color};">${escapeHtml(cat.label)}${p.coords ? ` • ${p.coords.lat.toFixed(2)}°, ${p.coords.lon.toFixed(2)}°` : ''}</div>
                  <div style="font-size:11.5px;color:var(--text-muted);">${formatIntBr(p.mentions)} menção(ões) • ${escapeHtml(bookList)}${extraBooks}</div>
                </article>
              `;
            }).join('') || '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum local geográfico encontrado para este filtro.</div>'}
          </div>
        </section>
      `}
    `;

    containerEl.querySelectorAll('[data-atl-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scopeType = btn.getAttribute('data-atl-scope') || 'book';
        activeCategory = 'all';
        loadPlacesForScope();
      });
    });
    containerEl.querySelector('#vs-atl-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'gospels';
      loadPlacesForScope();
    });
    containerEl.querySelector('#vs-atl-book')?.addEventListener('change', (ev) => {
      selectedBook = Number(ev.target.value) || 1;
      selectedChapter = 1;
      loadPlacesForScope();
    });
    containerEl.querySelector('#vs-atl-ch')?.addEventListener('change', (ev) => {
      selectedChapter = Number(ev.target.value) || 1;
      loadPlacesForScope();
    });
    containerEl.querySelector('#vs-atl-from')?.addEventListener('change', (ev) => {
      calcFromKey = ev.target.value || '';
      render();
    });
    containerEl.querySelector('#vs-atl-to')?.addEventListener('change', (ev) => {
      calcToKey = ev.target.value || '';
      render();
    });
    containerEl.querySelectorAll('[data-atl-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-atl-cat') || 'all';
        render();
      });
    });
    containerEl.querySelector('#vs-atl-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      render();
    });
    containerEl.querySelectorAll('[data-atl-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [b, c, v] = (btn.getAttribute('data-atl-jump') || '').split(':').map(Number);
        if (b > 0 && c > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book: b, chapter: c, verse: v || 1 });
        }
      });
    });
  }

  loadPlacesForScope();
  return () => { destroyed = true; };
}
