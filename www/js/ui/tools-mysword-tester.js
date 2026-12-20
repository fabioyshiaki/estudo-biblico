/**
 * Área de Teste (Sandbox Real) do Criador MySword v2.
 * Permite testar módulos recém-compilados (.bbl.mybible, .cmt.mybible, .dct.mybible)
 * diretamente na aplicação antes de instalá-los no acervo ativo.
 * - Lê diretamente o banco SQLite compilado em Staging via `nativeBridge.queryModule`
 *   (com fallback em memória caso ainda não exista arquivo compilado em ambiente Web).
 * - Usa os mesmos formatadores oficiais dos leitores do aplicativo (`formatMySwordScripture`
 *   e `formatMySwordDictionaryData`).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { getBookName, formatReference } from '../core/canon.js';
import { formatMySwordScripture } from '../formats/mysword-bible.js';
import { formatMySwordDictionaryData } from '../formats/mysword-dictionary.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n) {
  return (Number(n) || 0).toLocaleString('pt-BR');
}

function fmtBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function getRowField(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const k of Object.keys(row)) {
    if (k.toLowerCase() === targetLower) return row[k];
  }
  return undefined;
}

function normalizeFold(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function ensureMySwordTesterStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-msb-tester-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-msb-tester-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tmsbt-wrap {
      display: flex;
      flex-direction: column;
      gap: 12px;
      width: 100%;
    }
    .tmsbt-banner {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tmsbt-banner-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .tmsbt-title {
      margin: 0;
      font-size: 15px;
      font-weight: 800;
      color: var(--text-main);
    }
    .tmsbt-sub {
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 2px;
      line-height: 1.4;
    }
    .tmsbt-stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 8px;
    }
    .tmsbt-stat {
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tmsbt-stat-val {
      font-size: 15px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--text-main);
    }
    .tmsbt-stat-lbl {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .tmsbt-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tmsbt-stage {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .tmsbt-controls {
      padding: 10px 12px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tmsbt-select,
    .tmsbt-search {
      height: 35px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background-color: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .tmsbt-search {
      flex: 1 1 170px;
      min-width: 140px;
    }
    .tmsbt-chip-strip {
      padding: 8px 12px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .tmsbt-chip {
      flex: 0 0 auto;
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
    }
    .tmsbt-chip.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .tmsbt-reader {
      padding: 14px 16px;
      min-height: 260px;
      max-height: 58dvh;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      font-size: 14.5px;
      line-height: 1.65;
      color: var(--text-main);
    }
    .tmsbt-verse {
      margin: 0 0 8px 0;
    }
    .tmsbt-vnum {
      font-weight: 800;
      font-size: 12px;
      color: var(--accent, #274c77);
      margin-right: 6px;
      font-variant-numeric: tabular-nums;
    }
    .tmsbt-intro-box {
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      padding: 12px 14px;
      margin-bottom: 12px;
      font-size: 13.4px;
      line-height: 1.6;
    }
    .tmsbt-dict-layout {
      display: grid;
      grid-template-columns: minmax(210px, 280px) minmax(0, 1fr);
      min-height: 360px;
      max-height: 60dvh;
    }
    @media (max-width: 680px) {
      .tmsbt-dict-layout {
        grid-template-columns: 1fr;
        max-height: none;
      }
      .tmsbt-dict-list {
        max-height: 220px;
        border-right: 0 !important;
        border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      }
    }
    .tmsbt-dict-list {
      border-right: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      display: flex;
      flex-direction: column;
      background: var(--bg-app, #f5f1e8);
    }
    .tmsbt-dict-item {
      width: 100%;
      padding: 9px 12px;
      border: 0;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.08));
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      box-sizing: border-box;
    }
    .tmsbt-dict-item.is-active {
      background: var(--accent-soft, rgba(39, 76, 119, 0.13));
      color: var(--accent, #274c77);
      font-weight: 800;
      border-left: 3px solid var(--accent, #274c77);
    }
    .tmsbt-dict-badge {
      font-size: 10.5px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--border, rgba(31, 35, 40, 0.1));
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .tmsbt-dict-detail {
      padding: 14px 16px;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      font-size: 14px;
      line-height: 1.65;
    }
    .tmsbt-dict-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 10px;
      margin-bottom: 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }
    .tmsbt-dict-word {
      margin: 0;
      font-size: 16.5px;
      font-weight: 800;
    }
    .tmsbt-cmt-card {
      padding: 10px 0;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1));
    }
    .tmsbt-cmt-card:last-child {
      border-bottom: 0;
    }
    .tmsbt-cmt-ref {
      font-size: 12.2px;
      font-weight: 800;
      color: var(--accent, #274c77);
      margin-bottom: 6px;
    }
    .tmsbt-note-pop {
      margin-top: 8px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.08));
      font-size: 12.8px;
      line-height: 1.5;
    }
  `;
}

/**
 * Monta a Área de Teste completa para o módulo compilado (Bíblia, Comentário ou Dicionário).
 */
export function mountMySwordTester({
  containerEl,
  project,
  modulePath = '',
  compileResult = null,
  installedPath = '',
  installing = false,
  onInstall = null,
  onOpenRecords = null,
  onToast = () => {}
} = {}) {
  ensureMySwordTesterStyles();
  if (!containerEl) return { destroy() {} };

  const kind = (project && project.kind) || 'dictionary';
  const targetPath = String(modulePath || (project && (project.stagingPath || project.lastCompiledPath)) || '').trim();
  const report = (project && project.pipelineReport) || null;
  const canQuerySqlite = Boolean(targetPath && nativeBridge && nativeBridge.isNativeAvailable());

  let destroyed = false;
  let loading = true;
  let loadError = '';

  // Estado Bíblia
  let bibleBooks = [];
  let bibleChapters = [];
  let bibleBook = 1;
  let bibleChapter = 1;
  let bibleVerses = [];
  let bibleIntroText = String((project && project.introduction) || '').trim();
  let bibleShowIntro = false;
  let bibleSearch = '';
  let bibleSearchHits = null;
  let activeBibleFootnote = '';

  // Estado Comentário
  let cmtBooks = [];
  let cmtChapters = [];
  let cmtBook = 1;
  let cmtChapter = 1;
  let cmtHasIntro = false;
  let cmtShowingIntro = false;
  let cmtPortions = [];
  let cmtActiveIdx = 0;
  let cmtSearch = '';
  let cmtSearchHits = null;

  // Estado Dicionário
  let dictTerms = []; // [{ word, hasLink }]
  let dictSearch = '';
  let dictOnlyLinks = false;
  let dictSelectedWord = '';
  let dictEntry = null;
  let dictHistory = [];

  async function queryDb(sql, params = []) {
    const res = await nativeBridge.queryModule(targetPath, sql, params);
    return Array.isArray(res && res.rows) ? res.rows : [];
  }

  function getMemoryEntries() {
    return Array.isArray(project && project.entries) ? project.entries : [];
  }

  // --------------------------------------------------------------------------
  // CARREGAMENTO DE DADOS — BÍBLIA
  // --------------------------------------------------------------------------

  async function loadBibleInit() {
    if (canQuerySqlite) {
      const detRows = await queryDb('SELECT Comments FROM Details LIMIT 1').catch(() => []);
      if (detRows.length && !bibleIntroText) {
        const c = String(getRowField(detRows[0], 'comments') || '').trim();
        if (c) bibleIntroText = c.replace(/^Introdução:\s*/i, '').trim();
      }
      const bRows = await queryDb('SELECT DISTINCT Book FROM Bible ORDER BY Book');
      bibleBooks = bRows.map((r) => Number(getRowField(r, 'book')) || 0).filter((b) => b >= 1);
    } else {
      const set = new Set(getMemoryEntries().map((e) => Number(e.book) || 0).filter((b) => b >= 1));
      bibleBooks = Array.from(set).sort((a, b) => a - b);
    }
    bibleBook = bibleBooks[0] || 1;
    await loadBibleChapters(bibleBook);
  }

  async function loadBibleChapters(bookId) {
    bibleBook = Number(bookId) || bibleBooks[0] || 1;
    if (canQuerySqlite) {
      const rows = await queryDb('SELECT DISTINCT Chapter FROM Bible WHERE Book = ? ORDER BY Chapter', [String(bibleBook)]);
      bibleChapters = rows.map((r) => Number(getRowField(r, 'chapter')) || 0).filter((c) => c >= 1);
    } else {
      const set = new Set(
        getMemoryEntries()
          .filter((e) => Number(e.book) === bibleBook)
          .map((e) => Number(e.chapter) || 0)
          .filter((c) => c >= 1)
      );
      bibleChapters = Array.from(set).sort((a, b) => a - b);
    }
    bibleChapter = bibleChapters[0] || 1;
    await loadBibleVerses(bibleBook, bibleChapter);
  }

  async function loadBibleVerses(bookId, chapId) {
    bibleBook = Number(bookId) || 1;
    bibleChapter = Number(chapId) || 1;
    activeBibleFootnote = '';
    if (canQuerySqlite) {
      const rows = await queryDb(
        'SELECT Verse, Scripture FROM Bible WHERE Book = ? AND Chapter = ? ORDER BY Verse',
        [String(bibleBook), String(bibleChapter)]
      );
      bibleVerses = rows.map((r) => ({
        verse: Number(getRowField(r, 'verse')) || 1,
        text: String(getRowField(r, 'scripture') || '')
      }));
    } else {
      bibleVerses = getMemoryEntries()
        .filter((e) => Number(e.book) === bibleBook && Number(e.chapter) === bibleChapter)
        .sort((a, b) => (Number(a.verse) || 0) - (Number(b.verse) || 0))
        .map((e) => ({ verse: Number(e.verse) || 1, text: String(e.text || '') }));
    }
  }

  async function runBibleSearch(q) {
    const clean = String(q || '').trim();
    bibleSearch = clean;
    if (!clean) {
      bibleSearchHits = null;
      return;
    }
    if (canQuerySqlite) {
      const rows = await queryDb(
        'SELECT Book, Chapter, Verse, Scripture FROM Bible WHERE Scripture LIKE ? ORDER BY Book, Chapter, Verse LIMIT 60',
        [`%${clean}%`]
      );
      bibleSearchHits = rows.map((r) => ({
        book: Number(getRowField(r, 'book')) || 1,
        chapter: Number(getRowField(r, 'chapter')) || 1,
        verse: Number(getRowField(r, 'verse')) || 1,
        text: String(getRowField(r, 'scripture') || '')
      }));
    } else {
      const fold = normalizeFold(clean);
      bibleSearchHits = getMemoryEntries()
        .filter((e) => normalizeFold(e.text).includes(fold))
        .slice(0, 60);
    }
  }

  // --------------------------------------------------------------------------
  // CARREGAMENTO DE DADOS — COMENTÁRIO
  // --------------------------------------------------------------------------

  async function loadCmtInit() {
    if (canQuerySqlite) {
      const rows = await queryDb('SELECT DISTINCT Book FROM Commentary ORDER BY Book');
      cmtBooks = rows.map((r) => Number(getRowField(r, 'book')) || 0).filter((b) => b >= 1);
    } else {
      const set = new Set(getMemoryEntries().map((e) => Number(e.book) || 0).filter((b) => b >= 1));
      cmtBooks = Array.from(set).sort((a, b) => a - b);
    }
    cmtBook = cmtBooks[0] || 1;
    await loadCmtBook(cmtBook);
  }

  async function loadCmtBook(bookId) {
    cmtBook = Number(bookId) || cmtBooks[0] || 1;
    if (canQuerySqlite) {
      const rows = await queryDb('SELECT DISTINCT Chapter FROM Commentary WHERE Book = ? ORDER BY Chapter', [String(cmtBook)]);
      const all = rows.map((r) => Number(getRowField(r, 'chapter')) || 0);
      cmtHasIntro = all.includes(0);
      cmtChapters = all.filter((c) => c > 0);
    } else {
      const all = Array.from(new Set(
        getMemoryEntries()
          .filter((e) => Number(e.book) === cmtBook)
          .map((e) => Number(e.chapter) || 0)
      )).sort((a, b) => a - b);
      cmtHasIntro = all.includes(0);
      cmtChapters = all.filter((c) => c > 0);
    }
    if (cmtHasIntro) {
      cmtShowingIntro = true;
      cmtChapter = cmtChapters[0] || 0;
      await loadCmtPortions(cmtBook, 0);
    } else {
      cmtShowingIntro = false;
      cmtChapter = cmtChapters[0] || 1;
      await loadCmtPortions(cmtBook, cmtChapter);
    }
  }

  async function loadCmtPortions(bookId, chapId) {
    cmtBook = Number(bookId) || 1;
    const targetChap = Number(chapId) || 0;
    cmtShowingIntro = targetChap === 0;
    if (targetChap > 0) cmtChapter = targetChap;
    cmtActiveIdx = 0;

    if (canQuerySqlite) {
      const rows = await queryDb(
        'SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary WHERE Book = ? AND Chapter = ? ORDER BY FromVerse, ToVerse',
        [String(cmtBook), String(targetChap)]
      );
      cmtPortions = rows.map((r) => ({
        book: Number(getRowField(r, 'book')) || cmtBook,
        chapter: Number(getRowField(r, 'chapter')) || 0,
        fromVerse: Number(getRowField(r, 'fromverse')) || 0,
        toVerse: Number(getRowField(r, 'toverse')) || 0,
        text: String(getRowField(r, 'data') || '')
      }));
    } else {
      cmtPortions = getMemoryEntries()
        .filter((e) => Number(e.book) === cmtBook && Number(e.chapter) === targetChap)
        .sort((a, b) => (Number(a.fromVerse) || 0) - (Number(b.fromVerse) || 0));
    }
  }

  async function runCmtSearch(q) {
    const clean = String(q || '').trim();
    cmtSearch = clean;
    if (!clean) {
      cmtSearchHits = null;
      return;
    }
    if (canQuerySqlite) {
      const rows = await queryDb(
        'SELECT Book, Chapter, FromVerse, ToVerse, Data FROM Commentary WHERE Data LIKE ? ORDER BY Book, Chapter, FromVerse LIMIT 40',
        [`%${clean}%`]
      );
      cmtSearchHits = rows.map((r) => ({
        book: Number(getRowField(r, 'book')) || 1,
        chapter: Number(getRowField(r, 'chapter')) || 0,
        fromVerse: Number(getRowField(r, 'fromverse')) || 0,
        toVerse: Number(getRowField(r, 'toverse')) || 0,
        text: String(getRowField(r, 'data') || '')
      }));
    } else {
      const fold = normalizeFold(clean);
      cmtSearchHits = getMemoryEntries()
        .filter((e) => normalizeFold(e.text).includes(fold))
        .slice(0, 40);
    }
  }

  // --------------------------------------------------------------------------
  // CARREGAMENTO DE DADOS — DICIONÁRIO
  // --------------------------------------------------------------------------

  async function loadDictInit() {
    if (canQuerySqlite) {
      const rows = await queryDb(
        "SELECT Word, CASE WHEN Data LIKE '%href=\"d %' OR Data LIKE '%href=''d %' THEN 1 ELSE 0 END AS hasLink FROM Dictionary ORDER BY CASE WHEN LOWER(Word) IN ('introdução','introducao') THEN 0 ELSE 1 END, Word COLLATE NOCASE LIMIT 1500"
      );
      dictTerms = rows.map((r) => ({
        word: String(getRowField(r, 'word') || '').trim(),
        hasLink: Number(getRowField(r, 'haslink')) > 0
      })).filter((it) => it.word);
    } else {
      dictTerms = getMemoryEntries()
        .map((e) => ({
          word: String(e.word || '').trim(),
          hasLink: /href\s*=\s*["']d\s+/i.test(String(e.text || ''))
        }))
        .filter((it) => it.word)
        .sort((a, b) => {
          const ia = normalizeFold(a.word) === 'introducao';
          const ib = normalizeFold(b.word) === 'introducao';
          if (ia && !ib) return -1;
          if (ib && !ia) return 1;
          return a.word.localeCompare(b.word, 'pt-BR');
        });
    }
    if (dictTerms.length > 0) {
      await loadDictEntry(dictTerms[0].word, { pushHistory: false });
    }
  }

  async function loadDictEntry(word, { pushHistory = true } = {}) {
    const clean = String(word || '').trim();
    if (!clean) return;
    if (pushHistory && dictSelectedWord && dictSelectedWord !== clean) {
      dictHistory.push(dictSelectedWord);
      if (dictHistory.length > 30) dictHistory.shift();
    }

    let rawData = '';
    let matchedWord = clean;

    if (canQuerySqlite) {
      let rows = await queryDb('SELECT Word, Data FROM Dictionary WHERE Word = ? COLLATE NOCASE LIMIT 1', [clean]);
      if (!rows.length) {
        rows = await queryDb('SELECT Word, Data FROM Dictionary WHERE Word LIKE ? COLLATE NOCASE LIMIT 1', [`%${clean}%`]);
      }
      if (rows.length) {
        matchedWord = String(getRowField(rows[0], 'word') || clean);
        rawData = String(getRowField(rows[0], 'data') || '');
      }
    } else {
      const fold = normalizeFold(clean);
      const hit = getMemoryEntries().find((e) => normalizeFold(e.word) === fold)
        || getMemoryEntries().find((e) => normalizeFold(e.word).includes(fold));
      if (hit) {
        matchedWord = String(hit.word || clean);
        rawData = String(hit.text || '');
      }
    }

    if (!rawData) {
      onToast(`Verbete "${clean}" não encontrado neste módulo.`);
      return;
    }

    dictSelectedWord = matchedWord;
    dictEntry = {
      word: matchedWord,
      ...formatMySwordDictionaryData(rawData)
    };
  }

  // --------------------------------------------------------------------------
  // RENDERIZAÇÃO
  // --------------------------------------------------------------------------

  function formatCmtPortionLabel(p) {
    if (!p) return '';
    if (p.chapter <= 0) return 'Introdução';
    if (p.fromVerse <= 0) return `Cap. ${p.chapter}`;
    return p.toVerse > p.fromVerse
      ? `${p.chapter}:${p.fromVerse}–${p.toVerse}`
      : `${p.chapter}:${p.fromVerse}`;
  }

  function renderHeaderBannerHtml() {
    const meta = (project && project.meta) || {};
    const kindLabels = {
      bible: 'Bíblia (.bbl.mybible)',
      commentary: 'Comentário (.cmt.mybible)',
      dictionary: 'Dicionário (.dct.mybible)'
    };
    const totalEntries = (compileResult && compileResult.insertedCount)
      || (report && report.entryCount)
      || getMemoryEntries().length;

    const ocrCount = report ? ((report.mlKitOcrPages || 0) + (report.visionOcrPages || 0)) : 0;
    const discardedTotal = report ? ((report.discardedFrontPages || 0) + (report.discardedBackPages || 0)) : 0;

    return `
      <section class="tmsbt-banner">
        <div class="tmsbt-banner-head">
          <div style="min-width:0;flex:1 1 240px;">
            <h3 class="tmsbt-title">${escapeHtml(meta.title || 'Módulo Pronto para Teste')}</h3>
            <div class="tmsbt-sub">
              ${escapeHtml(kindLabels[kind] || kind)}
              ${meta.abbreviation ? ` • <b>${escapeHtml(meta.abbreviation)}</b>` : ''}
              ${compileResult && compileResult.fileName ? ` • ${escapeHtml(compileResult.fileName)} (${fmtBytes(compileResult.sizeBytes)})` : ''}
            </div>
          </div>
          <div class="tmsbt-actions">
            ${typeof onOpenRecords === 'function' ? `
              <button type="button" class="tmsb-btn" id="tmsbt-btn-records">
                ${renderUiIcon('notebook', { size: 14 })}
                <span>Ver Registros</span>
              </button>
            ` : ''}
            ${typeof onInstall === 'function' ? `
              <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsbt-btn-install" ${installing || !targetPath ? 'disabled' : ''}>
                ${renderUiIcon('exportDoc', { size: 14 })}
                <span>${installing ? 'Implementando...' : (installedPath ? 'Reinstalar no Aplicativo' : 'Implementar no Aplicativo')}</span>
              </button>
            ` : ''}
          </div>
        </div>

        <div class="tmsbt-stats-grid">
          <div class="tmsbt-stat">
            <span class="tmsbt-stat-val">${fmtNum(totalEntries)}</span>
            <span class="tmsbt-stat-lbl">${kind === 'bible' ? 'Versículos' : (kind === 'commentary' ? 'Porções comentadas' : 'Verbetes')}</span>
          </div>
          <div class="tmsbt-stat">
            <span class="tmsbt-stat-val">${canQuerySqlite ? 'SQLite OK' : 'Prévia'}</span>
            <span class="tmsbt-stat-lbl">Integridade do banco</span>
          </div>
          ${report ? `
            <div class="tmsbt-stat">
              <span class="tmsbt-stat-val">${fmtNum(ocrCount)} / ${fmtNum(report.totalPages)}</span>
              <span class="tmsbt-stat-lbl">Páginas com OCR</span>
            </div>
            <div class="tmsbt-stat">
              <span class="tmsbt-stat-val">${fmtNum(discardedTotal)}</span>
              <span class="tmsbt-stat-lbl">Págs. descartadas (início/fim)</span>
            </div>
            ${kind === 'dictionary' ? `
              <div class="tmsbt-stat">
                <span class="tmsbt-stat-val">${fmtNum(report.dictCrossRefCount || 0)}</span>
                <span class="tmsbt-stat-lbl">Links entre verbetes</span>
              </div>
            ` : `
              <div class="tmsbt-stat">
                <span class="tmsbt-stat-val">${report.hasIntroduction ? 'Sim' : 'Não'}</span>
                <span class="tmsbt-stat-lbl">Introdução incluída</span>
              </div>
            `}
          ` : ''}
        </div>

        ${installedPath ? `
          <div class="tmsb-success-box" style="margin-top:2px;">
            <strong style="font-size:12.5px;">Implementado no aplicativo com sucesso</strong>
            <span class="tmsb-muted">Salvo em: ${escapeHtml(installedPath)}. Já disponível nas áreas de leitura e no Estudo.</span>
          </div>
        ` : `
          <div class="tmsb-muted">
            Teste o módulo abaixo livremente. Ele ainda está isolado na área de testes e só será adicionado à sua ${kind === 'bible' ? 'lista de Bíblias' : (kind === 'commentary' ? 'lista de Comentários' : 'lista de Dicionários')} quando você tocar em <b>Implementar no Aplicativo</b>.
          </div>
        `}
      </section>
    `;
  }

  function renderBibleStageHtml() {
    const chapIdx = bibleChapters.indexOf(bibleChapter);
    const hasPrev = chapIdx > 0;
    const hasNext = chapIdx >= 0 && chapIdx < bibleChapters.length - 1;

    let bodyHtml = '';
    if (bibleSearchHits) {
      bodyHtml = bibleSearchHits.length
        ? `<div class="tmsb-muted" style="margin-bottom:10px;">${fmtNum(bibleSearchHits.length)} ${Number(fmtNum(bibleSearchHits.length))===1?'resultado':'resultados'} para "${escapeHtml(bibleSearch)}"</div>` +
          bibleSearchHits.map((v) => `
            <div class="tmsbt-verse">
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tb-jump="${v.book}:${v.chapter}" style="margin-right:6px;">
                ${escapeHtml(formatReference(v.book, v.chapter, v.verse))}
              </button>
              <span>${escapeHtml(String(v.text || '').replace(/<[^>]+>/g, ' ').trim())}</span>
            </div>
          `).join('')
        : '<div class="tmsb-muted">Nenhum versículo encontrado para esta busca.</div>';
    } else {
      const introBlock = bibleShowIntro && bibleIntroText
        ? `<div class="tmsbt-intro-box"><strong>Nota de Introdução</strong><div style="margin-top:6px;white-space:pre-line;">${escapeHtml(bibleIntroText)}</div></div>`
        : '';

      const versesHtml = bibleVerses.map((v) => {
        const formatted = formatMySwordScripture(v.text, {
          modulePath: targetPath,
          verseNum: v.verse,
          showFootnotes: true,
          showHeadings: false
        });
        const fnBtn = (formatted.studyNotes && formatted.studyNotes.length)
          ? formatted.studyNotes.map((sn) => `<button type="button" class="tmsb-btn tmsb-btn--sm" data-tb-sn="${escapeHtml(sn.text || '')}" style="margin-right:6px;">Nota: ${escapeHtml(sn.label || 'Introdução')}</button>`).join('')
          : '';
        return `
          <p class="tmsbt-verse">
            ${fnBtn}
            <span class="tmsbt-vnum">${v.verse}</span>
            <span>${formatted.html || escapeHtml(v.text)}</span>
          </p>
        `;
      }).join('');

      bodyHtml = `
        ${introBlock}
        ${activeBibleFootnote ? `<div class="tmsbt-note-pop"><strong>Nota do versículo:</strong><div style="margin-top:4px;white-space:pre-line;">${escapeHtml(activeBibleFootnote)}</div></div>` : ''}
        <h4 style="margin:0 0 10px 0;font-size:15px;">${escapeHtml(getBookName(bibleBook))} ${bibleChapter}</h4>
        ${versesHtml || '<div class="tmsb-muted">Nenhum versículo neste capítulo.</div>'}
      `;
    }

    return `
      <section class="tmsbt-stage">
        <div class="tmsbt-controls">
          <select class="tmsbt-select" id="tmsbt-bible-book" aria-label="Livro bíblico">
            ${bibleBooks.map((b) => `<option value="${b}" ${b === bibleBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="tmsbt-select" id="tmsbt-bible-chap" aria-label="Capítulo">
            ${bibleChapters.map((c) => `<option value="${c}" ${c === bibleChapter ? 'selected' : ''}>Cap. ${c}</option>`).join('')}
          </select>
          <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsbt-bible-prev" ${hasPrev ? '' : 'disabled'}>Anterior</button>
          <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsbt-bible-next" ${hasNext ? '' : 'disabled'}>Próximo</button>
          ${bibleIntroText ? `
            <button type="button" class="tmsb-btn tmsb-btn--sm${bibleShowIntro ? ' tmsb-btn--primary' : ''}" id="tmsbt-bible-intro">
              Nota de Introdução
            </button>
          ` : ''}
          <input type="search" class="tmsbt-search" id="tmsbt-bible-search" placeholder="Buscar texto nos versículos..." value="${escapeHtml(bibleSearch)}" />
        </div>
        <div class="tmsbt-reader" id="tmsbt-bible-reader">${bodyHtml}</div>
      </section>
    `;
  }

  function renderCommentaryStageHtml() {
    let bodyHtml = '';
    if (cmtSearchHits) {
      bodyHtml = cmtSearchHits.length
        ? `<div class="tmsb-muted" style="margin-bottom:10px;">${fmtNum(cmtSearchHits.length)} ${Number(fmtNum(cmtSearchHits.length))===1?'resultado':'resultados'} para "${escapeHtml(cmtSearch)}"</div>` +
          cmtSearchHits.map((p) => {
            const parsed = formatMySwordDictionaryData(p.text);
            return `
              <div class="tmsbt-cmt-card">
                <div class="tmsbt-cmt-ref">${escapeHtml(getBookName(p.book))} — ${escapeHtml(formatCmtPortionLabel(p))}</div>
                <div>${parsed.html}</div>
              </div>
            `;
          }).join('')
        : '<div class="tmsb-muted">Nenhum comentário encontrado para esta busca.</div>';
    } else if (!cmtPortions.length) {
      bodyHtml = '<div class="tmsb-muted">Nenhuma porção comentada neste capítulo.</div>';
    } else {
      const targetList = cmtShowingIntro
        ? cmtPortions
        : (cmtPortions[cmtActiveIdx] ? [cmtPortions[cmtActiveIdx]] : cmtPortions);
      bodyHtml = targetList.map((p) => {
        const parsed = formatMySwordDictionaryData(p.text);
        return `
          <div class="tmsbt-cmt-card">
            <div class="tmsbt-cmt-ref">${escapeHtml(getBookName(p.book))} • ${escapeHtml(formatCmtPortionLabel(p))}</div>
            <div>${parsed.html}</div>
          </div>
        `;
      }).join('');
    }

    return `
      <section class="tmsbt-stage">
        <div class="tmsbt-controls">
          <select class="tmsbt-select" id="tmsbt-cmt-book" aria-label="Livro do comentário">
            ${cmtBooks.map((b) => `<option value="${b}" ${b === cmtBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          ${cmtChapters.length ? `
            <select class="tmsbt-select" id="tmsbt-cmt-chap" aria-label="Capítulo do comentário">
              ${cmtChapters.map((c) => `<option value="${c}" ${!cmtShowingIntro && c === cmtChapter ? 'selected' : ''}>Cap. ${c}</option>`).join('')}
            </select>
          ` : ''}
          <input type="search" class="tmsbt-search" id="tmsbt-cmt-search" placeholder="Buscar no comentário..." value="${escapeHtml(cmtSearch)}" />
        </div>
        <div class="tmsbt-chip-strip">
          ${cmtHasIntro ? `
            <button type="button" class="tmsbt-chip${cmtShowingIntro ? ' is-active' : ''}" id="tmsbt-cmt-intro">Introdução</button>
          ` : ''}
          ${!cmtShowingIntro ? cmtPortions.map((p, idx) => `
            <button type="button" class="tmsbt-chip${idx === cmtActiveIdx ? ' is-active' : ''}" data-tc-idx="${idx}">
              ${escapeHtml(formatCmtPortionLabel(p))}
            </button>
          `).join('') : ''}
        </div>
        <div class="tmsbt-reader">${bodyHtml}</div>
      </section>
    `;
  }

  function renderDictionaryStageHtml() {
    const foldQ = normalizeFold(dictSearch);
    const filtered = dictTerms.filter((t) => {
      if (dictOnlyLinks && !t.hasLink) return false;
      if (foldQ && !normalizeFold(t.word).includes(foldQ)) return false;
      return true;
    }).slice(0, 250);

    return `
      <section class="tmsbt-stage">
        <div class="tmsbt-controls">
          <input type="search" class="tmsbt-search" id="tmsbt-dict-search" placeholder="Filtrar verbetes (ex.: Introdução, Abraão)..." value="${escapeHtml(dictSearch)}" />
          <button type="button" class="tmsb-btn tmsb-btn--sm${!dictOnlyLinks ? ' tmsb-btn--primary' : ''}" id="tmsbt-dict-all">
            Todos (${fmtNum(dictTerms.length)})
          </button>
          <button type="button" class="tmsb-btn tmsb-btn--sm${dictOnlyLinks ? ' tmsb-btn--primary' : ''}" id="tmsbt-dict-links">
            Com remissivas (${fmtNum(dictTerms.filter((t) => t.hasLink).length)})
          </button>
        </div>
        <div class="tmsbt-dict-layout">
          <div class="tmsbt-dict-list" id="tmsbt-dict-list">
            ${filtered.length ? filtered.map((t) => `
              <button type="button" class="tmsbt-dict-item${t.word === dictSelectedWord ? ' is-active' : ''}" data-td-word="${escapeHtml(t.word)}">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(t.word)}</span>
                ${t.hasLink ? '<span class="tmsbt-dict-badge">Ver →</span>' : ''}
              </button>
            `).join('') : '<div class="tmsb-muted" style="padding:12px;">Nenhum verbete encontrado.</div>'}
          </div>
          <div class="tmsbt-dict-detail" id="tmsbt-dict-detail">
            ${dictEntry ? `
              <div class="tmsbt-dict-head">
                <h4 class="tmsbt-dict-word">${escapeHtml(dictEntry.word)}</h4>
                ${dictHistory.length ? '<button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsbt-dict-back">Voltar</button>' : ''}
              </div>
              <div class="tmsbt-dict-body">${dictEntry.html}</div>
            ` : '<div class="tmsb-muted">Selecione um verbete na lista para inspecionar o conteúdo e testar os links cruzados.</div>'}
          </div>
        </div>
      </section>
    `;
  }

  function render() {
    if (destroyed) return;
    if (loading) {
      containerEl.innerHTML = `
        <div class="tmsbt-wrap">
          ${renderHeaderBannerHtml()}
          <div class="tmsb-card"><div class="tmsb-muted">Carregando módulo na área de testes...</div></div>
        </div>
      `;
      bindBannerEvents();
      return;
    }

    if (loadError) {
      containerEl.innerHTML = `
        <div class="tmsbt-wrap">
          ${renderHeaderBannerHtml()}
          <div class="tmsb-card"><div class="tmsb-muted" style="color:#b71c1c;">${escapeHtml(loadError)}</div></div>
        </div>
      `;
      bindBannerEvents();
      return;
    }

    const stageHtml = kind === 'bible'
      ? renderBibleStageHtml()
      : (kind === 'commentary' ? renderCommentaryStageHtml() : renderDictionaryStageHtml());

    containerEl.innerHTML = `
      <div class="tmsbt-wrap">
        ${renderHeaderBannerHtml()}
        ${stageHtml}
      </div>
    `;
    bindBannerEvents();
    bindStageEvents();
  }

  function bindBannerEvents() {
    containerEl.querySelector('#tmsbt-btn-install')?.addEventListener('click', () => {
      if (typeof onInstall === 'function') onInstall();
    });
    containerEl.querySelector('#tmsbt-btn-records')?.addEventListener('click', () => {
      if (typeof onOpenRecords === 'function') onOpenRecords();
    });
  }

  function bindStageEvents() {
    if (kind === 'bible') {
      containerEl.querySelector('#tmsbt-bible-book')?.addEventListener('change', async (ev) => {
        bibleSearchHits = null;
        bibleSearch = '';
        await loadBibleChapters(Number(ev.target.value));
        render();
      });
      containerEl.querySelector('#tmsbt-bible-chap')?.addEventListener('change', async (ev) => {
        bibleSearchHits = null;
        await loadBibleVerses(bibleBook, Number(ev.target.value));
        render();
      });
      containerEl.querySelector('#tmsbt-bible-prev')?.addEventListener('click', async () => {
        const idx = bibleChapters.indexOf(bibleChapter);
        if (idx > 0) {
          await loadBibleVerses(bibleBook, bibleChapters[idx - 1]);
          render();
        }
      });
      containerEl.querySelector('#tmsbt-bible-next')?.addEventListener('click', async () => {
        const idx = bibleChapters.indexOf(bibleChapter);
        if (idx >= 0 && idx < bibleChapters.length - 1) {
          await loadBibleVerses(bibleBook, bibleChapters[idx + 1]);
          render();
        }
      });
      containerEl.querySelector('#tmsbt-bible-intro')?.addEventListener('click', () => {
        bibleShowIntro = !bibleShowIntro;
        render();
      });
      containerEl.querySelector('#tmsbt-bible-search')?.addEventListener('change', async (ev) => {
        await runBibleSearch(ev.target.value);
        render();
      });
      containerEl.querySelector('#tmsbt-bible-reader')?.addEventListener('click', async (ev) => {
        const jumpBtn = ev.target.closest('[data-tb-jump]');
        if (jumpBtn) {
          const [b, c] = String(jumpBtn.getAttribute('data-tb-jump') || '').split(':').map(Number);
          bibleSearch = '';
          bibleSearchHits = null;
          await loadBibleChapters(b);
          await loadBibleVerses(b, c);
          render();
          return;
        }
        const snBtn = ev.target.closest('[data-tb-sn]');
        if (snBtn) {
          activeBibleFootnote = snBtn.getAttribute('data-tb-sn') || '';
          render();
        }
      });
      return;
    }

    if (kind === 'commentary') {
      containerEl.querySelector('#tmsbt-cmt-book')?.addEventListener('change', async (ev) => {
        cmtSearch = '';
        cmtSearchHits = null;
        await loadCmtBook(Number(ev.target.value));
        render();
      });
      containerEl.querySelector('#tmsbt-cmt-chap')?.addEventListener('change', async (ev) => {
        cmtSearch = '';
        cmtSearchHits = null;
        await loadCmtPortions(cmtBook, Number(ev.target.value));
        render();
      });
      containerEl.querySelector('#tmsbt-cmt-intro')?.addEventListener('click', async () => {
        cmtSearch = '';
        cmtSearchHits = null;
        await loadCmtPortions(cmtBook, 0);
        render();
      });
      containerEl.querySelectorAll('[data-tc-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          cmtActiveIdx = Number(btn.getAttribute('data-tc-idx')) || 0;
          render();
        });
      });
      containerEl.querySelector('#tmsbt-cmt-search')?.addEventListener('change', async (ev) => {
        await runCmtSearch(ev.target.value);
        render();
      });
      return;
    }

    // Dicionário
    const searchInp = containerEl.querySelector('#tmsbt-dict-search');
    searchInp?.addEventListener('input', (ev) => {
      dictSearch = ev.target.value || '';
      const selStart = searchInp.selectionStart;
      render();
      const nextInp = containerEl.querySelector('#tmsbt-dict-search');
      if (nextInp) {
        nextInp.focus();
        if (typeof selStart === 'number') nextInp.setSelectionRange(selStart, selStart);
      }
    });
    containerEl.querySelector('#tmsbt-dict-all')?.addEventListener('click', () => {
      dictOnlyLinks = false;
      render();
    });
    containerEl.querySelector('#tmsbt-dict-links')?.addEventListener('click', () => {
      dictOnlyLinks = true;
      render();
    });
    containerEl.querySelector('#tmsbt-dict-list')?.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-td-word]');
      if (!btn) return;
      const w = btn.getAttribute('data-td-word') || '';
      await loadDictEntry(w, { pushHistory: true });
      render();
    });
    containerEl.querySelector('#tmsbt-dict-back')?.addEventListener('click', async () => {
      const prev = dictHistory.pop();
      if (prev) {
        await loadDictEntry(prev, { pushHistory: false });
        render();
      }
    });
    // Clique em links cruzados (<button class="dct-link--term" data-dct-lookup="...">) dentro do verbete!
    containerEl.querySelector('#tmsbt-dict-detail')?.addEventListener('click', async (ev) => {
      const linkBtn = ev.target.closest('[data-dct-lookup]');
      if (!linkBtn) return;
      ev.preventDefault();
      const target = linkBtn.getAttribute('data-dct-lookup') || '';
      if (!target) return;
      await loadDictEntry(target, { pushHistory: true });
      render();
    });
  }

  (async () => {
    render();
    try {
      if (kind === 'bible') await loadBibleInit();
      else if (kind === 'commentary') await loadCmtInit();
      else await loadDictInit();
      loading = false;
    } catch (err) {
      loading = false;
      loadError = (err && err.message) || 'Erro ao abrir o módulo na área de testes.';
    }
    render();
  })();

  return {
    destroy() {
      destroyed = true;
    }
  };
}

// FIM tools-mysword-tester.js
