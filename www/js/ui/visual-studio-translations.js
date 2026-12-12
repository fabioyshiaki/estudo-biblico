import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  getBookShortAbbr,
  normalizeWordKey
} from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';

function getPreferredBibleLabel(bible) {
  if (!bible) return 'Bíblia';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (bible.title || bible.abbr || bible.fileName || 'Bíblia')
    : (bible.abbr || bible.title || bible.fileName || 'Bíblia');
}

function extractPlainVerse(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';

  const withoutLex = rawHtml
    .replace(
      /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
      ''
    )
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '');

  return withoutLex
    // Apenas quebras de linha e elementos de bloco viram espaço
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:p|div|li|ul|ol|blockquote|h[1-6]|tr|td|th)\b[^>]*>/gi, ' ')
    // Tags inline (<b>, <strong>, <i>, <span>, <font>, etc.) são removidas SEM inserir espaço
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

function getWordKeySet(text) {
  const tokens = String(text || '').match(/[\p{L}\p{N}]+/gu) || [];
  const set = new Set();
  for (const t of tokens) {
    const k = normalizeWordKey(t);
    if (k) set.add(k);
  }
  return set;
}

function highlightDiffText(text, baseKeySet, enabled) {
  if (!text) return '<span style="opacity:0.55;font-style:italic;">(versículo ausente nesta tradução)</span>';
  if (!enabled || !baseKeySet || !baseKeySet.size) return escapeHtml(text);

  const parts = text.split(/([\p{L}\p{N}]+)/gu);
  return parts.map((part) => {
    if (!part) return '';
    if (!/^[\p{L}\p{N}]+$/u.test(part)) return escapeHtml(part);
    const k = normalizeWordKey(part);
    if (!k || baseKeySet.has(k)) return escapeHtml(part);
    return `<mark class="vs-tr-diff">${escapeHtml(part)}</mark>`;
  }).join('');
}

function calcPairDivergencePct(setA, setB) {
  if (!setA.size && !setB.size) return 0;
  let inter = 0;
  for (const k of setA) {
    if (setB.has(k)) inter++;
  }
  const union = setA.size + setB.size - inter;
  if (union <= 0) return 0;
  return Math.round((1 - inter / union) * 100);
}

function ensureTranslationsStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-translations-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-translations-styles';
  style.textContent = `
    .vs-tr-pickers {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 8px;
    }
    .vs-tr-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-tr-field-lbl {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--text-muted, #5a616a);
    }
    .vs-tr-verse-card {
      padding: 10px 11px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-tr-cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 8px;
    }
    .vs-tr-col {
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      background: var(--bg-surface, #ffffff);
      font-size: 13px;
      line-height: 1.48;
    }
    .vs-tr-col-lbl {
      display: inline-block;
      font-size: 10.5px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--accent, #2561a0);
      margin-bottom: 4px;
    }
    .vs-tr-diff {
      background: rgba(217, 119, 6, 0.24);
      color: inherit;
      padding: 0 2px;
      border-radius: 4px;
      font-weight: 700;
    }
    [data-theme="dark"] .vs-tr-diff {
      background: rgba(251, 191, 36, 0.28);
    }
  `;
  document.head.appendChild(style);
}

export function renderTranslationsTab(containerEl, {
  selectedBiblePath = '',
  initialBook = 43,
  initialChapter = 1,
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureTranslationsStyles();

  const bibles = store.getBibles();
  if (bibles.length < 2) {
    if (docked && typeof registerTopControls === 'function') {
      registerTopControls({
        getLabel: () => 'Mínimo 2 Bíblias',
        hasDot: () => false,
        buildHtml: () => `
          <section class="vs-card">
            <div class="vs-card-title">Comparador de Traduções</div>
            <p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.45;">
              Adicione pelo menos <strong>2 Bíblias</strong> em Configurações &rarr; Fontes para comparar traduções versículo a versículo.
            </p>
          </section>
        `,
        bind: () => {}
      });
    }
    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Comparador de Traduções</div>
        <p style="margin:0;font-size:13px;color:var(--text-muted);line-height:1.45;">
          Adicione pelo menos <strong>2 Bíblias</strong> em Configurações &rarr; Fontes para comparar traduções versículo a versículo com destaque de diferenças.
        </p>
      </section>
    `;
    return () => {};
  }

  let pathA = selectedBiblePath || (store.getActiveBible() && store.getActiveBible().path) || bibles[0].path;
  let pathB = (bibles.find((b) => b.path !== pathA) || bibles[0]).path;
  let pathC = '';

  let bookId = Number(initialBook) || 43;
  let chapterNum = Number(initialChapter) || 1;
  let verseFilter = 0;
  let highlightDiffs = true;
  let onlyDivergent = false;

  let availableBooks = [];
  let availableChapters = [chapterNum];
  let loading = false;
  let errorMsg = '';
  let verseRows = [];
  let avgDivAB = 0;
  let avgDivAC = null;
  let reqSeq = 0;
  let destroyed = false;

  function findBible(p) {
    return bibles.find((b) => b.path === p) || null;
  }

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function buildControlsHtml() {
    const bibleOpts = (selPath, allowEmpty = false) =>
      (allowEmpty ? `<option value="" ${!selPath ? 'selected' : ''}>— Nenhuma (2 colunas) —</option>` : '') +
      bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === selPath ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}</option>`).join('');

    const booksList = availableBooks.length ? availableBooks : [bookId];
    const chList = availableChapters.length ? availableChapters : [chapterNum];

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Comparador de Traduções</span>
          <label style="display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;cursor:pointer;">
            <span>Destacar diferenças</span>
            <input type="checkbox" class="cfg-switch" id="vs-tr-chk-diff" ${highlightDiffs ? 'checked' : ''} />
          </label>
        </div>

        <div class="vs-tr-pickers">
          <div class="vs-tr-field">
            <span class="vs-tr-field-lbl">Tradução Base (A)</span>
            <select class="vs-select" id="vs-tr-a" aria-label="Tradução Base (A)">${bibleOpts(pathA)}</select>
          </div>
          <div class="vs-tr-field">
            <span class="vs-tr-field-lbl">Tradução B</span>
            <select class="vs-select" id="vs-tr-b" aria-label="Tradução B">${bibleOpts(pathB)}</select>
          </div>
          <div class="vs-tr-field">
            <span class="vs-tr-field-lbl">Tradução C (opcional)</span>
            <select class="vs-select" id="vs-tr-c" aria-label="Tradução C (opcional)">${bibleOpts(pathC, true)}</select>
          </div>
        </div>

        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-tr-book" aria-label="Livro">
            ${booksList.map((b) => `<option value="${b}" ${b === bookId ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="vs-select vs-select--compact" id="vs-tr-ch" aria-label="Capítulo">
            ${chList.map((c) => `<option value="${c}" ${c === chapterNum ? 'selected' : ''}>Cap. ${c}</option>`).join('')}
          </select>
          <select class="vs-select vs-select--compact" id="vs-tr-v" aria-label="Filtrar versículo">
            <option value="0" ${verseFilter === 0 ? 'selected' : ''}>Todos (${verseRows.length} v.)</option>
            ${verseRows.map((r) => `<option value="${r.verse}" ${r.verse === verseFilter ? 'selected' : ''}>Vers. ${r.verse}</option>`).join('')}
          </select>
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-tr-chk-diff')?.addEventListener('change', (ev) => {
      highlightDiffs = Boolean(ev.target.checked);
      notifyTopControls(false);
      render();
    });
    scopeRoot.querySelector('#vs-tr-a')?.addEventListener('change', async (ev) => {
      pathA = ev.target.value;
      await loadBookOptions();
      if (!destroyed) {
        notifyTopControls(true);
        runCompare();
      }
    });
    scopeRoot.querySelector('#vs-tr-b')?.addEventListener('change', (ev) => {
      pathB = ev.target.value;
      notifyTopControls(false);
      runCompare();
    });
    scopeRoot.querySelector('#vs-tr-c')?.addEventListener('change', (ev) => {
      pathC = ev.target.value;
      notifyTopControls(false);
      runCompare();
    });
    scopeRoot.querySelector('#vs-tr-book')?.addEventListener('change', async (ev) => {
      bookId = Number(ev.target.value) || 1;
      verseFilter = 0;
      await loadBookOptions();
      if (!destroyed) {
        notifyTopControls(true);
        runCompare();
      }
    });
    scopeRoot.querySelector('#vs-tr-ch')?.addEventListener('change', (ev) => {
      chapterNum = Number(ev.target.value) || 1;
      verseFilter = 0;
      notifyTopControls(false);
      runCompare();
    });
    scopeRoot.querySelector('#vs-tr-v')?.addEventListener('change', (ev) => {
      verseFilter = Number(ev.target.value) || 0;
      notifyTopControls(false);
      render();
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const bA = findBible(pathA);
        const bB = findBible(pathB);
        const bC = pathC ? findBible(pathC) : null;
        const abbr = getBookShortAbbr(bookId) || getBookName(bookId);
        const refTag = `${abbr} ${chapterNum}${verseFilter > 0 ? `:${verseFilter}` : ''}`;
        const pairTag = `${getPreferredBibleLabel(bA)}×${getPreferredBibleLabel(bB)}${bC ? `×${getPreferredBibleLabel(bC)}` : ''}`;
        return `${refTag} • ${pairTag}`;
      },
      hasDot: () => Boolean(pathC || verseFilter > 0 || !highlightDiffs),
      buildHtml: buildControlsHtml,
      bind: bindControls,
      onRefresh: () => runCompare()
    });
  }

  async function loadBookOptions() {
    const bA = findBible(pathA) || bibles[0];
    if (!bA) return;
    let books = store.getCachedBooks(bA.path);
    if (!Array.isArray(books) || !books.length) {
      const ad = getAdapterForModule(bA);
      if (ad) {
        books = await ad.getAvailableBooks(bA.path).catch(() => []);
        if (Array.isArray(books) && books.length) store.setCachedBooks(bA.path, books);
      }
    }
    availableBooks = Array.isArray(books) && books.length ? books : [bookId];
    if (!availableBooks.includes(bookId)) bookId = availableBooks[0];

    let chs = store.getCachedChapters(bA.path, bookId);
    if (!Array.isArray(chs) || !chs.length) {
      const ad = getAdapterForModule(bA);
      if (ad) {
        chs = await ad.getChaptersForBook(bA.path, bookId).catch(() => [1]);
        if (Array.isArray(chs) && chs.length) store.setCachedChapters(bA.path, bookId, chs);
      }
    }
    availableChapters = Array.isArray(chs) && chs.length ? chs : [1];
    if (!availableChapters.includes(chapterNum)) chapterNum = availableChapters[0];
  }

  async function loadChapterMap(bible) {
    const map = new Map();
    if (!bible) return map;
    const ad = getAdapterForModule(bible);
    if (!ad) return map;
    try {
      const verses = await ad.getChapterVerses(bible.path, bookId, chapterNum, {
        showStrongs: false,
        showMorph: false
      });
      for (const v of Array.isArray(verses) ? verses : []) {
        const n = Number(v && v.verse) || 0;
        if (n > 0) map.set(n, extractPlainVerse(v));
      }
    } catch (err) { /* noop */ }
    return map;
  }

  async function runCompare() {
    if (destroyed) return;
    const seq = ++reqSeq;
    loading = true;
    errorMsg = '';
    render();

    const bA = findBible(pathA);
    const bB = findBible(pathB);
    const bC = pathC ? findBible(pathC) : null;

    try {
      const [mapA, mapB, mapC] = await Promise.all([
        loadChapterMap(bA),
        loadChapterMap(bB),
        bC ? loadChapterMap(bC) : Promise.resolve(null)
      ]);
      if (destroyed || seq !== reqSeq) return;

      const allNums = new Set([...mapA.keys(), ...mapB.keys(), ...(mapC ? mapC.keys() : [])]);
      const sortedNums = Array.from(allNums).sort((a, b) => a - b);

      let sumAB = 0;
      let sumAC = 0;
      const rows = [];

      for (const vNum of sortedNums) {
        const txtA = mapA.get(vNum) || '';
        const txtB = mapB.get(vNum) || '';
        const txtC = mapC ? (mapC.get(vNum) || '') : null;

        const setA = getWordKeySet(txtA);
        const setB = getWordKeySet(txtB);
        const divAB = calcPairDivergencePct(setA, setB);
        sumAB += divAB;

        let divAC = null;
        if (mapC) {
          divAC = calcPairDivergencePct(setA, getWordKeySet(txtC));
          sumAC += divAC;
        }

        rows.push({ verse: vNum, txtA, txtB, txtC, setA, divAB, divAC });
      }

      verseRows = rows;
      avgDivAB = rows.length ? Math.round(sumAB / rows.length) : 0;
      avgDivAC = mapC && rows.length ? Math.round(sumAC / rows.length) : null;
      if (verseFilter > 0 && !rows.some((r) => r.verse === verseFilter)) verseFilter = 0;
      loading = false;
      notifyTopControls(true);
      render();
    } catch (err) {
      if (destroyed || seq !== reqSeq) return;
      loading = false;
      errorMsg = err && err.message ? err.message : 'Erro ao carregar traduções.';
      render();
    }
  }

  function render() {
    if (destroyed || !containerEl) return;
    const bA = findBible(pathA);
    const bB = findBible(pathB);
    const bC = pathC ? findBible(pathC) : null;
    const lblA = getPreferredBibleLabel(bA);
    const lblB = getPreferredBibleLabel(bB);
    const lblC = bC ? getPreferredBibleLabel(bC) : '';

    const baseRows = verseFilter > 0
      ? verseRows.filter((r) => r.verse === verseFilter)
      : verseRows;
    const divergentCount = baseRows.filter((r) => r.divAB >= 30 || (r.divAC !== null && r.divAC >= 30)).length;
    const visibleRows = onlyDivergent
      ? baseRows.filter((r) => r.divAB >= 30 || (r.divAC !== null && r.divAC >= 30))
      : baseRows;

    containerEl.innerHTML = `
      ${docked ? '' : buildControlsHtml()}

      ${loading ? '<section class="vs-progress-box"><div style="font-weight:700;">Carregando traduções...</div></section>' : ''}
      ${errorMsg ? `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(errorMsg)}</div></section>` : ''}

      ${!loading && !errorMsg && verseRows.length ? `
        <div class="vs-kpi-grid">
          <div class="vs-kpi-card">
            <span class="vs-kpi-label">Passagem</span>
            <span class="vs-kpi-value" style="font-size:16px;">${escapeHtml(getBookName(bookId))} ${chapterNum}</span>
            <span class="vs-kpi-sub">${verseRows.length} versículo(s)</span>
          </div>
          <div class="vs-kpi-card">
            <span class="vs-kpi-label">Divergência A × B</span>
            <span class="vs-kpi-value">${avgDivAB}%</span>
            <span class="vs-kpi-sub" title="${escapeHtml(`${lblA} × ${lblB}`)}">${escapeHtml(lblA)} × ${escapeHtml(lblB)}</span>
          </div>
          ${avgDivAC !== null ? `
            <div class="vs-kpi-card">
              <span class="vs-kpi-label">Divergência A × C</span>
              <span class="vs-kpi-value">${avgDivAC}%</span>
              <span class="vs-kpi-sub" title="${escapeHtml(`${lblA} × ${lblC}`)}">${escapeHtml(lblA)} × ${escapeHtml(lblC)}</span>
            </div>
          ` : ''}
        </div>

        <section class="vs-card" style="gap:9px;">
          <div class="vs-card-head" style="margin-bottom:2px;">
            <span class="vs-card-title">Versículos (${visibleRows.length}${onlyDivergent ? ` de ${baseRows.length}` : ''})</span>
            <div class="cfg-segmented">
              <button type="button" class="cfg-seg-btn${!onlyDivergent ? ' is-active' : ''}" data-tr-div-filter="all">Todos (${baseRows.length})</button>
              <button type="button" class="cfg-seg-btn${onlyDivergent ? ' is-active' : ''}" data-tr-div-filter="div">Divergentes ≥30% (${divergentCount})</button>
            </div>
          </div>
          ${visibleRows.length ? visibleRows.map((r, rIdx) => `
            <article class="vs-tr-verse-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:13px;color:var(--accent);">${escapeHtml(getBookName(bookId))} ${chapterNum}:${r.verse}</strong>
                <div class="vs-seg-row" style="align-items:center;">
                  <span style="font-size:11px;color:var(--text-muted);font-weight:700;font-variant-numeric:tabular-nums;">Δ A×B: ${r.divAB}%${r.divAC !== null ? ` • A×C: ${r.divAC}%` : ''}</span>
                  <button type="button" class="vs-chip-btn" data-tr-copy="${rIdx}" style="padding:2px 8px;font-size:11px;">Copiar</button>
                  <button type="button" class="vs-chip-btn" data-tr-jump="${bookId}:${chapterNum}:${r.verse}" style="padding:2px 8px;font-size:11px;">Abrir</button>
                </div>
              </div>
              <div class="vs-tr-cols">
                <div class="vs-tr-col">
                  <span class="vs-tr-col-lbl">${escapeHtml(lblA)} (Base)</span>
                  <div>${r.txtA ? escapeHtml(r.txtA) : '<span style="opacity:0.55;font-style:italic;">(ausente)</span>'}</div>
                </div>
                <div class="vs-tr-col">
                  <span class="vs-tr-col-lbl">${escapeHtml(lblB)}</span>
                  <div>${highlightDiffText(r.txtB, r.setA, highlightDiffs)}</div>
                </div>
                ${bC ? `
                  <div class="vs-tr-col">
                    <span class="vs-tr-col-lbl">${escapeHtml(lblC)}</span>
                    <div>${highlightDiffText(r.txtC, r.setA, highlightDiffs)}</div>
                  </div>
                ` : ''}
              </div>
            </article>
          `).join('') : '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:13px;">Nenhum versículo com divergência igual ou superior a 30% neste capítulo.</div>'}
        </section>
      ` : ''}
    `;

    if (!docked) {
      bindControls(containerEl);
    }

    containerEl.querySelectorAll('[data-tr-div-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        onlyDivergent = btn.getAttribute('data-tr-div-filter') === 'div';
        render();
      });
    });

    containerEl.querySelectorAll('[data-tr-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const row = visibleRows[Number(btn.getAttribute('data-tr-copy'))];
        if (!row) return;
        const lines = [
          `${getBookName(bookId)} ${chapterNum}:${row.verse}`,
          `[${lblA}] ${row.txtA || '(ausente)'}`,
          `[${lblB}] ${row.txtB || '(ausente)'}`
        ];
        if (bC) lines.push(`[${lblC}] ${row.txtC || '(ausente)'}`);
        try {
          await navigator.clipboard.writeText(lines.join('\n'));
          const prev = btn.textContent;
          btn.textContent = 'Copiado';
          setTimeout(() => { if (btn.isConnected) btn.textContent = prev; }, 1200);
        } catch (err) { /* noop */ }
      });
    });

    containerEl.querySelectorAll('[data-tr-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [b, c, v] = (btn.getAttribute('data-tr-jump') || '').split(':').map(Number);
        if (b > 0 && c > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book: b, chapter: c, verse: v || 1 });
        }
      });
    });
  }

  loadBookOptions().then(() => {
    if (!destroyed) {
      notifyTopControls(true);
      runCompare();
    }
  });

  return () => { destroyed = true; };
}

// FIM visual-studio-translations.js
