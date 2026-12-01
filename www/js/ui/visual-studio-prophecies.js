import { getBookName } from '../core/canon.js';
import { getBookShortAbbr, normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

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

const EN_BOOK_KEYS_SORTED = Object.keys(EN_BOOK_TO_ID).sort((a, b) => b.length - a.length);

const STATUS_MAP = {
  'Fulfilled': { id: 'fulfilled', label: 'Cumprida', color: '#059669' },
  'Partially Fulfilled': { id: 'partial', label: 'Parcialmente Cumprida', color: '#d97706' },
  'Future': { id: 'future', label: 'Futura / Pendente', color: '#7c3aed' },
  'Disputed': { id: 'disputed', label: 'Debatida', color: '#0284c7' }
};

const CATEGORY_MAP = {
  'Messianic': { label: 'Messiânica', color: '#2563eb' },
  'Judgment': { label: 'Juízo & Advertência', color: '#e11d48' },
  'Israel': { label: 'Israel & Aliança', color: '#059669' },
  'Gentile Nations': { label: 'Nações Gentias', color: '#d97706' },
  'Second Coming': { label: 'Segunda Vinda', color: '#7c3aed' },
  'Kingdom of God': { label: 'Reino de Deus', color: '#0d9488' },
  'Holy Spirit': { label: 'Espírito Santo', color: '#0284c7' },
  'Resurrection': { label: 'Ressurreição', color: '#9333ea' },
  'Millennium': { label: 'Milênio', color: '#4f46e5' },
  'New Heaven and New Earth': { label: 'Novos Céus e Nova Terra', color: '#0891b2' },
  'Church': { label: 'Igreja & Missão', color: '#0f766e' },
  'Jerusalem': { label: 'Jerusalém & Templo', color: '#b45309' },
  'End Times': { label: 'Fim dos Tempos', color: '#7c3aed' },
  'Covenant': { label: 'Aliança', color: '#059669' },
  'Restoration': { label: 'Restauração', color: '#10b981' }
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

function parseEnglishBibleRef(rawRef) {
  const str = String(rawRef || '').trim();
  if (!str) return null;
  const lower = str.toLowerCase();

  for (const key of EN_BOOK_KEYS_SORTED) {
    if (!lower.startsWith(key)) continue;
    const after = str.slice(key.length);
    if (after && !/^[\s.:]/.test(after)) continue;

    const bookId = EN_BOOK_TO_ID[key];
    const rest = after.replace(/^[\s.:]+/, '').trim();
    if (!rest) continue;

    // Captura capítulo e versículo inicial (ex.: "3:15", "27:35,46", "1:32-33", "1-12", "9")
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
    const parsedMain = parseEnglishBibleRef(item.ref);
    const bookId = parsedMain ? parsedMain.book : (EN_BOOK_TO_ID[String(item.book || '').toLowerCase()] || 0);
    const testament = bookId >= 40 ? 'NT' : (bookId >= 1 ? 'AT' : 'AT');
    const st = translateStatus(item.status);
    const cat = translateCategory(item.category);
    const subClean = String(item.sub || '').trim();
    const prophetClean = String(item.prophet || 'Não informado').trim();
    const fulfList = Array.isArray(item.fulfillmentRefs)
      ? item.fulfillmentRefs.map((r) => {
          const p = parseEnglishBibleRef(r);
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
        `${parsedMain ? parsedMain.ptLabel : ''} ${bookId ? getBookName(bookId) : ''} ${item.ref || ''} ${item.book || ''} ${prophetClean} ${cat.label} ${subClean} ${item.desc || ''} ${item.payneRef || ''} ${(Array.isArray(item.keywords) ? item.keywords.join(' ') : '')}`
      )
    };
  });
}

async function loadPropheciesDataset() {
  if (cachedProphecies) return cachedProphecies;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const urls = ['./data/prophecies.json', 'data/prophecies.json', './assets/data/prophecies.json'];
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const json = await res.json();
        const arr = Array.isArray(json) ? json : (Array.isArray(json && json.prophecies) ? json.prophecies : null);
        if (arr && arr.length) {
          cachedProphecies = normalizeDataset(arr);
          return cachedProphecies;
        }
      } catch (err) { /* tenta próximo caminho */ }
    }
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
    <details style="margin-top:4px;border-top:1px solid var(--border,rgba(0,0,0,0.08));padding-top:5px;">
      <summary style="font-size:11.3px;font-weight:800;color:var(--accent);cursor:pointer;list-style:none;">
        &#128270; Estudo detalhado${tradEntries.length ? ` (${tradEntries.length} tradições)` : ''}${p.archaeology ? ' • Arqueologia' : ''} &#9662;
      </summary>
      <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;font-size:11.8px;line-height:1.42;">
        ${p.text ? `<div style="padding:6px 8px;border-radius:7px;background:var(--bg-surface,#fff);font-style:italic;">"${escapeHtml(p.text)}"</div>` : ''}
        ${p.hebrewKey ? `<div><strong>Termo original:</strong> ${escapeHtml(p.hebrewKey)}</div>` : ''}
        ${p.archaeology ? `<div><strong>Arqueologia / História:</strong> ${escapeHtml(p.archaeology)}</div>` : ''}
        ${p.scholarship ? `<div><strong>Nota acadêmica:</strong> ${escapeHtml(p.scholarship)}</div>` : ''}
        ${fvEntries.length ? `
          <div style="display:flex;flex-direction:column;gap:3px;">
            <strong>Quatro visões escatológicas:</strong>
            ${fvEntries.map(([k, v]) => `<div>• <strong>${escapeHtml(FOUR_VIEWS_PT[k] || k)}:</strong> ${escapeHtml(String(v))}</div>`).join('')}
          </div>
        ` : ''}
        ${tradEntries.length ? `
          <div style="display:flex;flex-direction:column;gap:3px;">
            <strong>Leitura nas tradições:</strong>
            ${tradEntries.map(([k, v]) => `<div>• <strong>${escapeHtml(TRADITION_PT[k] || k)}:</strong> ${escapeHtml(String(v))}</div>`).join('')}
          </div>
        ` : ''}
      </div>
    </details>
  `;
}

function buildSingleCardHtml(p) {
  return `
    <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${p.catColor};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
        <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${p.catColor};">
          ${escapeHtml(p.testament)} • ${escapeHtml(p.catLabel)}${p.sub ? ` (${escapeHtml(p.sub)})` : ''}
        </span>
        <span style="padding:2px 7px;border-radius:999px;font-size:10px;font-weight:800;color:#fff;background:${p.statusColor};">${escapeHtml(p.statusLabel)}</span>
      </div>
      <div style="font-size:13.5px;font-weight:800;line-height:1.3;">${escapeHtml(p.refPt)}${p.payneRef ? ` <span style="font-size:10.8px;font-weight:600;color:var(--text-muted);">[${escapeHtml(p.payneRef)}]</span>` : ''}</div>
      <div style="font-size:11.4px;color:var(--text-muted);">
        <strong>Profeta:</strong> ${escapeHtml(p.prophet)}${p.dateGiven ? ` • <strong>Data:</strong> ${escapeHtml(p.dateGiven)}` : ''}${p.confidence !== null ? ` • <strong>Conf.:</strong> ${p.confidence}%` : ''}
      </div>
      ${p.desc ? `<div style="font-size:12px;color:var(--text-main);line-height:1.4;">${escapeHtml(p.desc)}</div>` : ''}
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding-top:3px;">
        ${p.jump ? `<button type="button" class="vs-chip-btn" data-prop-jump="${p.jump.book}:${p.jump.chapter}:${p.jump.verse}" style="padding:3px 8px;font-size:11px;">&#128214; ${escapeHtml(p.refPt)}</button>` : ''}
        ${p.fulfillmentRefs.length ? '<span style="font-weight:800;color:var(--text-muted);">&rarr;</span>' : ''}
        ${p.fulfillmentRefs.map((f) => f.isBible
          ? `<button type="button" class="vs-chip-btn is-active" data-prop-jump="${f.book}:${f.chapter}:${f.verse}" style="padding:3px 8px;font-size:11px;">${escapeHtml(f.ptLabel)}</button>`
          : `<span class="vs-chip-btn" style="padding:2px 7px;font-size:10.5px;opacity:0.85;cursor:default;">${escapeHtml(f.label)}</span>`
        ).join('')}
      </div>
      ${buildExtraDetailsHtml(p)}
    </article>
  `;
}

export function renderPropheciesTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return () => {};

  let viewMode = 'C'; // 'C' = Individual (todas) | 'B' = Agrupado por Tema
  let activeTestament = 'all';
  let activeStatus = 'all';
  let activeCategory = 'all';
  let activeBook = 0;
  let activeProphet = 'all';
  let searchQuery = '';
  let visibleLimit = 40;

  let loading = true;
  let allData = [];
  let loadFailed = false;
  let destroyed = false;

  function render() {
    if (destroyed || !containerEl) return;

    if (loading) {
      containerEl.innerHTML = '<section class="vs-progress-box"><div style="font-weight:700;">Carregando base de profecias (www/data/prophecies.json)...</div></section>';
      return;
    }

    if (loadFailed || !allData.length) {
      containerEl.innerHTML = `
        <section class="vs-card">
          <div class="vs-card-title">Base de Profecias não encontrada</div>
          <p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.45;">
            Envie o arquivo <strong><code>prophecies.json</code></strong> para a pasta <strong><code>www/data/prophecies.json</code></strong> no GitHub e recompile o APK para ativar o catálogo completo nos Modos C (individual) e B (agrupado por tema).
          </p>
        </section>
      `;
      return;
    }

    const allCats = Array.from(new Set(allData.map((p) => p.catLabel))).sort((a, b) => a.localeCompare(b));
    const allBooks = Array.from(new Set(allData.map((p) => p.bookId).filter((b) => b > 0))).sort((a, b) => a - b);
    const allProphets = Array.from(new Set(allData.map((p) => p.prophet))).sort((a, b) => a.localeCompare(b));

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

    let contentHtml = '';
    if (viewMode === 'B') {
      // Modo B: Agrupado por Categoria + Subtema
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
          <span class="vs-card-title">Modo B — ${formatIntBr(groups.length)} temas agrupados (${formatIntBr(filtered.length)} profecias)</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:9px;">
          ${shownGroups.map((g) => `
            <details style="padding:10px 11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${g.catColor};background:var(--bg-app,#f7f5f0);">
              <summary style="cursor:pointer;list-style:none;display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${g.catColor};">${escapeHtml(g.catLabel)}</span>
                  <span style="padding:2px 8px;border-radius:999px;font-size:10.8px;font-weight:800;background:${g.catColor};color:#fff;">${formatIntBr(g.items.length)} profecia(s) &#9662;</span>
                </div>
                <strong style="font-size:14px;">${escapeHtml(g.title)}</strong>
                <div style="font-size:11.5px;color:var(--text-muted);">
                  <strong>Livros:</strong> ${escapeHtml(Array.from(g.books).slice(0, 5).join(', '))}${g.books.size > 5 ? ` +${g.books.size - 5}` : ''} &nbsp;|&nbsp;
                  <strong>Profetas:</strong> ${escapeHtml(Array.from(g.prophets).slice(0, 3).join(', '))}${g.prophets.size > 3 ? ` +${g.prophets.size - 3}` : ''}
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;">
                  ${g.items.slice(0, 8).map((it) => it.jump
                    ? `<button type="button" class="vs-chip-btn" data-prop-jump="${it.jump.book}:${it.jump.chapter}:${it.jump.verse}" style="padding:2px 7px;font-size:10.8px;">${escapeHtml(it.refPt)}</button>`
                    : ''
                  ).join('')}
                  ${g.items.length > 8 ? `<span style="font-size:11px;color:var(--text-muted);align-self:center;">+${g.items.length - 8} mais</span>` : ''}
                </div>
              </summary>
              <div style="margin-top:9px;display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:8px;">
                ${g.items.map((it) => buildSingleCardHtml(it)).join('')}
              </div>
            </details>
          `).join('') || '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhum tema encontrado para estes filtros.</div>'}
        </div>
        ${groups.length > visibleLimit ? `<button type="button" class="vs-chip-btn is-active" id="vs-prop-more" style="align-self:center;margin-top:6px;">Mostrar mais temas (+40)</button>` : ''}
      `;
    } else {
      // Modo C: Todas individuais com paginação suave
      const shown = filtered.slice(0, visibleLimit);
      contentHtml = `
        <div class="vs-card-head">
          <span class="vs-card-title">Modo C — Exibindo ${formatIntBr(shown.length)} de ${formatIntBr(filtered.length)} profecia(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque nas referências para abrir na Bíblia</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:9px;">
          ${shown.map((p) => buildSingleCardHtml(p)).join('') || '<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma profecia encontrada para estes filtros.</div>'}
        </div>
        ${filtered.length > visibleLimit ? `<button type="button" class="vs-chip-btn is-active" id="vs-prop-more" style="align-self:center;margin-top:6px;">Carregar mais (+50 de ${formatIntBr(filtered.length - visibleLimit)} restantes)</button>` : ''}
      `;
    }

    containerEl.innerHTML = `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Filtradas</span><span class="vs-kpi-value">${formatIntBr(filtered.length)}</span><span class="vs-kpi-sub">de ${formatIntBr(allData.length)} na base</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Cumpridas</span><span class="vs-kpi-value" style="color:#059669;">${formatIntBr(cntFulfilled)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Parciais</span><span class="vs-kpi-value" style="color:#d97706;">${formatIntBr(cntPartial)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Futuras</span><span class="vs-kpi-value" style="color:#7c3aed;">${formatIntBr(cntFuture)}</span></div>
      </div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Explorador Completo de Profecias (Base Payne)</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${viewMode === 'C' ? ' is-active' : ''}" data-prop-mode="C" style="padding:4px 9px;font-size:11.5px;">Modo C: Individuais</button>
            <button type="button" class="vs-chip-btn${viewMode === 'B' ? ' is-active' : ''}" data-prop-mode="B" style="padding:4px 9px;font-size:11.5px;">Modo B: Por Tema</button>
          </div>
        </div>

        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${activeTestament === 'all' ? ' is-active' : ''}" data-prop-test="all" style="padding:3px 9px;font-size:11.2px;">Todos</button>
          <button type="button" class="vs-chip-btn${activeTestament === 'AT' ? ' is-active' : ''}" data-prop-test="AT" style="padding:3px 9px;font-size:11.2px;">AT</button>
          <button type="button" class="vs-chip-btn${activeTestament === 'NT' ? ' is-active' : ''}" data-prop-test="NT" style="padding:3px 9px;font-size:11.2px;">NT</button>
          <span style="opacity:0.3;">|</span>
          <button type="button" class="vs-chip-btn${activeStatus === 'all' ? ' is-active' : ''}" data-prop-stat="all" style="padding:3px 9px;font-size:11.2px;">Todos status</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'fulfilled' ? ' is-active' : ''}" data-prop-stat="fulfilled" style="padding:3px 9px;font-size:11.2px;">Cumpridas</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'partial' ? ' is-active' : ''}" data-prop-stat="partial" style="padding:3px 9px;font-size:11.2px;">Parciais</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'future' ? ' is-active' : ''}" data-prop-stat="future" style="padding:3px 9px;font-size:11.2px;">Futuras</button>
          <button type="button" class="vs-chip-btn${activeStatus === 'disputed' ? ' is-active' : ''}" data-prop-stat="disputed" style="padding:3px 9px;font-size:11.2px;">Debatidas</button>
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
          <input type="text" class="vs-select" id="vs-prop-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar por referência, palavra-chave, tema ou código Payne..." />
        </div>
      </section>

      <section class="vs-card">
        ${contentHtml}
        <div style="font-size:10.5px;color:var(--text-muted);text-align:right;margin-top:6px;">
          Fonte dos dados: BibleProphecyExplorer.com (CC BY 4.0 • Catálogo Payne).
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-prop-mode]').forEach((btn) => {
      btn.addEventListener('click', () => { viewMode = btn.getAttribute('data-prop-mode') || 'C'; visibleLimit = 40; render(); });
    });
    containerEl.querySelectorAll('[data-prop-test]').forEach((btn) => {
      btn.addEventListener('click', () => { activeTestament = btn.getAttribute('data-prop-test') || 'all'; visibleLimit = 40; render(); });
    });
    containerEl.querySelectorAll('[data-prop-stat]').forEach((btn) => {
      btn.addEventListener('click', () => { activeStatus = btn.getAttribute('data-prop-stat') || 'all'; visibleLimit = 40; render(); });
    });
    containerEl.querySelector('#vs-prop-cat')?.addEventListener('change', (ev) => { activeCategory = ev.target.value || 'all'; visibleLimit = 40; render(); });
    containerEl.querySelector('#vs-prop-book')?.addEventListener('change', (ev) => { activeBook = Number(ev.target.value) || 0; visibleLimit = 40; render(); });
    containerEl.querySelector('#vs-prop-prophet')?.addEventListener('change', (ev) => { activeProphet = ev.target.value || 'all'; visibleLimit = 40; render(); });
    containerEl.querySelector('#vs-prop-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      visibleLimit = 40;
      render();
      const inp = containerEl.querySelector('#vs-prop-search');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    containerEl.querySelector('#vs-prop-more')?.addEventListener('click', () => {
      visibleLimit += viewMode === 'B' ? 40 : 50;
      render();
    });
    containerEl.querySelectorAll('[data-prop-jump]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const [book, chapter, verse] = (btn.getAttribute('data-prop-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
  loadPropheciesDataset().then((res) => {
    if (destroyed) return;
    loading = false;
    if (res && res.length) {
      allData = res;
      loadFailed = false;
    } else {
      loadFailed = true;
    }
    render();
  });

  return () => { destroyed = true; };
}
