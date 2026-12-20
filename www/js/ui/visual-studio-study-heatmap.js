/**
 * Estúdio Visual → Mapa dos Meus Estudos (N20 do Lote 12, Fase 2,
 * 19/12/2026).
 *
 * Mapa de calor canônico do estudo pessoal do Fabio: lê somente os
 * registros salvos no aparelho — notas e marcações
 * (exegesis-annotations-store.js), Estudos (verse-user-data.js +
 * documentos ricos do editor) e pranchas da Lousa
 * (stylus-canvas-store.js) — e agrega por livro (1–66) e capítulo.
 * Uma cor só (--accent) em 5 intensidades, nunca arco-íris; tocar num
 * livro expande a grade de capítulos e tocar num capítulo lista os
 * registros daquele capítulo, com "Abrir capítulo na Bíblia" pela
 * regra do painel (onNavigateVerse, sem popup).
 *
 * Contagem honesta (selo Fato): nota conta 1 vez por capítulo
 * ancorado (âncora de livro inteiro conta no livro, fora dos
 * capítulos); cada marcação conta 1; Estudo conta 1 vez por capítulo
 * citado (referências detectadas no título/texto do documento rico
 * pelo mesmo detector do aplicativo, ou itens estruturados);
 * prancha conta pela passagem vinculada. Registro sem referência
 * bíblica (ou deuterocanônica, fora dos 66) não some: é declarado
 * como "fora do mapa". Erro de leitura ≠ vazio: fonte que falha é
 * nomeada com detalhe copiável e o mapa mostra o que carregou.
 */
import { CANON_BOOKS, formatReference, getBookName } from '../core/canon.js';
import { findBibleReferencesInText, parseBibleReference } from '../core/bible-refs.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  listAllExegesisNotes, listAllExegesisMarks, onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import { listStudies, onVerseUserDataChanged } from '../formats/verse-user-data.js';
import { listStylusBoards } from '../formats/stylus-canvas-store.js';
import { RICH_STUDIES_KEY } from './word-editor/word-io.js';
import { renderUiIcon } from './ui-icons.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderPassagePill, bindPassagePills, renderEndOfList,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const PAGE_SIZE = 20;
const STYLE_ID = 'vs-study-heatmap-styles';
const MAX_STUDY_TEXT = 200000;

const FILTERS = [
  ['all', 'Tudo'],
  ['note', 'Notas'],
  ['mark', 'Marcações'],
  ['study', 'Estudos'],
  ['board', 'Lousa']
];
const KIND_LABEL = {
  note: 'Nota', mark: 'Marcação', study: 'Editor de Texto', board: 'Lousa'
};

function ensureHeatmapStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .hm-grid { display:grid; gap:6px;
      grid-template-columns:repeat(auto-fill,minmax(66px,1fr)); }
    .hm-chapters { display:grid; gap:6px;
      grid-template-columns:repeat(auto-fill,minmax(46px,1fr)); }
    .hm-cell { border:1px solid var(--border); border-radius:10px;
      background:var(--bg-surface); color:var(--text-main);
      font:inherit; cursor:pointer; padding:8px 4px 7px;
      display:flex; flex-direction:column; align-items:center; gap:1px;
      min-width:0; box-sizing:border-box; }
    .hm-cell .hm-abbr { font-weight:800; font-size:13.5px; line-height:1.2; }
    .hm-cell .hm-count { font-size:12px; line-height:1.2;
      font-variant-numeric:tabular-nums; opacity:.85; }
    .hm-cell.hm-l0 { color:var(--text-muted); }
    .hm-cell.hm-l1 { background:var(--accent-soft);
      background:color-mix(in srgb, var(--accent) 16%, var(--bg-surface)); }
    .hm-cell.hm-l2 { background:var(--accent-soft);
      background:color-mix(in srgb, var(--accent) 34%, var(--bg-surface)); }
    .hm-cell.hm-l3 { background:var(--accent-soft);
      background:color-mix(in srgb, var(--accent) 54%, var(--bg-surface)); }
    .hm-cell.hm-l4 { background:var(--accent);
      background:color-mix(in srgb, var(--accent) 76%, var(--bg-surface));
      color:var(--accent-text); }
    .hm-cell.hm-l5 { background:var(--accent); color:var(--accent-text); }
    .hm-cell.is-selected { outline:2px solid var(--accent);
      outline-offset:1px; }
    .hm-legend { display:flex; align-items:center; gap:5px;
      color:var(--text-muted); font-size:12px; flex-wrap:wrap; }
    .hm-swatch { width:18px; height:12px; border-radius:4px;
      border:1px solid var(--border); display:inline-block; }
    .hm-swatch.hm-l1 { background:color-mix(in srgb, var(--accent) 16%, var(--bg-surface)); }
    .hm-swatch.hm-l2 { background:color-mix(in srgb, var(--accent) 34%, var(--bg-surface)); }
    .hm-swatch.hm-l3 { background:color-mix(in srgb, var(--accent) 54%, var(--bg-surface)); }
    .hm-swatch.hm-l4 { background:color-mix(in srgb, var(--accent) 76%, var(--bg-surface)); }
    .hm-swatch.hm-l5 { background:var(--accent); }
    .hm-panel { border:1px solid var(--border); border-radius:10px;
      border-left:4px solid var(--accent); background:var(--bg-app);
      padding:12px; display:flex; flex-direction:column; gap:9px;
      box-sizing:border-box; }
  `;
  document.head.appendChild(st);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function snippet(text, max = 180) {
  const clean = stripHtml(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function validBookChapter(book, chapter) {
  const meta = CANON_BOOKS.find((b) => b.id === book);
  return Boolean(meta && book >= 1 && book <= 66
    && chapter >= 1 && chapter <= meta.chapters);
}

/**
 * Normaliza as 4 fontes em registros contáveis:
 * { kind, id, title, detail, book, chapter, verse, updatedAt }
 * chapter 0 = registro do livro inteiro (só notas). Devolve também
 * os totais por fonte e quantos ficaram fora do mapa (sem referência
 * bíblica nos 66 livros), para a tela declarar em vez de esconder.
 */
export function buildHeatmapRecords({ notes = [], marks = [], studies = [], boards = [] } = {}) {
  const records = [];
  const totals = { note: 0, mark: 0, study: 0, board: 0 };
  const unmapped = { note: 0, mark: 0, study: 0, board: 0 };

  for (const note of Array.isArray(notes) ? notes : []) {
    if (!note) continue;
    totals.note += 1;
    const anchors = Array.isArray(note.anchors) ? note.anchors : [];
    const seen = new Set();
    let placed = false;
    for (const anchor of anchors) {
      const book = Number(anchor && anchor.book) || 0;
      const chapter = Number(anchor && anchor.chapter) || 0;
      const verse = Number(anchor && anchor.verse) || 0;
      if (book < 1 || book > 66) continue;
      if (chapter > 0 && !validBookChapter(book, chapter)) continue;
      const key = `${book}:${chapter}`;
      if (seen.has(key)) continue;
      seen.add(key);
      placed = true;
      records.push({
        kind: 'note', id: String(note.id || ''),
        title: String(note.title || 'Nota sem título'),
        detail: snippet(note.body || (anchor && anchor.quote) || ''),
        book, chapter, verse: chapter > 0 ? verse : 0,
        updatedAt: Number(note.updatedAt) || 0
      });
    }
    if (!placed) unmapped.note += 1;
  }

  for (const mark of Array.isArray(marks) ? marks : []) {
    if (!mark) continue;
    totals.mark += 1;
    const book = Number(mark.book) || 0;
    const chapter = Number(mark.chapter) || 0;
    if (!validBookChapter(book, chapter)) { unmapped.mark += 1; continue; }
    records.push({
      kind: 'mark', id: String(mark.id || ''),
      title: snippet(mark.quote || '', 90) || 'Marcação sem trecho guardado',
      detail: mark.resourceKind === 'commentary'
        ? `Marcação em comentário${mark.moduleLabel ? ` (${mark.moduleLabel})` : ''}`
        : 'Marcação na Bíblia',
      book, chapter, verse: Number(mark.verse) || 0,
      updatedAt: Number(mark.updatedAt) || 0
    });
  }

  for (const study of Array.isArray(studies) ? studies : []) {
    if (!study) continue;
    totals.study += 1;
    const seen = new Set();
    const refs = Array.isArray(study.refs) ? study.refs : [];
    for (const ref of refs) {
      const book = Number(ref && ref.book) || 0;
      const chapter = Number(ref && ref.chapter) || 0;
      if (!validBookChapter(book, chapter)) continue;
      const key = `${book}:${chapter}`;
      if (seen.has(key)) continue;
      seen.add(key);
      records.push({
        kind: 'study', id: String(study.id || ''),
        title: String(study.title || 'Estudo sem título'),
        detail: snippet(study.detail || ''),
        book, chapter, verse: Number(ref.verse) || 0,
        updatedAt: Number(study.updatedAt) || 0
      });
    }
    if (!seen.size) unmapped.study += 1;
  }

  for (const board of Array.isArray(boards) ? boards : []) {
    if (!board) continue;
    totals.board += 1;
    let book = 0; let chapter = 0; let verse = 0;
    const parts = String(board.refKey || '').split(':').map(Number);
    if (parts.length >= 2 && parts[0] > 0 && parts[1] > 0) {
      [book, chapter, verse] = [parts[0], parts[1], parts[2] || 0];
    } else if (board.refLabel) {
      const parsed = parseBibleReference(board.refLabel, { allowChapterOnly: true });
      if (parsed) ({ book, chapter, verse } = parsed);
    }
    if (!validBookChapter(book, chapter)) { unmapped.board += 1; continue; }
    const strokes = Array.isArray(board.strokes) ? board.strokes.length : 0;
    records.push({
      kind: 'board', id: String(board.id || ''),
      title: String(board.title || 'Prancha sem título'),
      detail: `Prancha da Lousa${strokes ? ` · ${strokes} ${strokes === 1 ? 'traço' : 'traços'}` : ''}`,
      book, chapter, verse,
      updatedAt: Number(board.updatedAt) || 0
    });
  }

  return { records, totals, unmapped };
}

/**
 * Estudos nas duas formas reais do aplicativo: documentos ricos do
 * editor (referências detectadas no título/texto) e estudos
 * estruturados de verse-user-data.js (itens com livro/capítulo).
 * Documento rico nascido de um estruturado (sourceStructuredId)
 * substitui o original na contagem, para não contar duas vezes.
 */
export function collectStudiesForHeatmap() {
  let rich = [];
  try {
    const raw = window.localStorage.getItem(RICH_STUDIES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) rich = parsed.filter((d) => d && d.id);
  } catch (err) {
    rich = [];
  }
  const convertedIds = new Set(
    rich.map((d) => String(d.sourceStructuredId || '')).filter(Boolean)
  );
  const studies = rich.map((doc) => {
    const text = `${doc.title || ''}\n${stripHtml(doc.html || '')}`
      .slice(0, MAX_STUDY_TEXT);
    return {
      id: String(doc.id),
      title: String(doc.title || 'Estudo sem título'),
      detail: snippet(doc.html || ''),
      updatedAt: Number(doc.updatedAt) || 0,
      refs: findBibleReferencesInText(text, { includeChapterOnly: true })
    };
  });
  for (const study of listStudies()) {
    if (!study || !study.id || convertedIds.has(String(study.id))) continue;
    const refs = [];
    for (const section of Array.isArray(study.sections) ? study.sections : []) {
      for (const item of (section && Array.isArray(section.items)) ? section.items : []) {
        if (item && item.book) {
          refs.push({
            book: Number(item.book) || 0,
            chapter: Number(item.chapter) || 0,
            verse: Number(item.verse) || 0
          });
        }
      }
    }
    studies.push({
      id: String(study.id),
      title: String(study.title || 'Estudo sem título'),
      detail: snippet(study.description || ''),
      updatedAt: Number(study.updatedAt) || 0,
      refs
    });
  }
  return studies;
}

/** Intensidade 0–5 de uma contagem em relação ao máximo do filtro. */
export function heatLevel(count, max) {
  if (!count || count <= 0 || !max || max <= 0) return 0;
  return Math.min(5, Math.max(1, Math.ceil(5 * Math.sqrt(count / max))));
}

export function renderStudyHeatmapTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureHeatmapStyles();
  const state = {
    filter: 'all',
    busy: true,
    error: '', errorDetail: '',
    warnings: [],
    records: [],
    totals: { note: 0, mark: 0, study: 0, board: 0 },
    unmapped: { note: 0, mark: 0, study: 0, board: 0 },
    selectedBook: 0,
    selectedChapter: 0,
    visibleRecords: PAGE_SIZE
  };
  let destroyed = false;
  let loadSeq = 0;
  let reloadTimer = 0;

  function filteredRecords() {
    return state.filter === 'all'
      ? state.records
      : state.records.filter((r) => r.kind === state.filter);
  }

  function countsByBook(records) {
    const map = new Map();
    for (const r of records) map.set(r.book, (map.get(r.book) || 0) + 1);
    return map;
  }

  function countsByChapter(records, book) {
    const map = new Map();
    for (const r of records) {
      if (r.book === book && r.chapter > 0) {
        map.set(r.chapter, (map.get(r.chapter) || 0) + 1);
      }
    }
    return map;
  }

  function controlsHtml() {
    const totalAll = state.totals.note + state.totals.mark
      + state.totals.study + state.totals.board;
    const countFor = (id) => (id === 'all' ? totalAll : state.totals[id]);
    return `<div class="ev-row" role="group" aria-label="Filtrar registros">
      ${FILTERS.map(([id, label]) => `<button type="button"
        class="ev-chip${state.filter === id ? ' is-active' : ''}"
        data-hm-filter="${id}" aria-pressed="${state.filter === id}">${label} (${countFor(id)})</button>`).join('')}
      <button type="button" class="ev-chip" data-hm-refresh="1"
        title="Reler notas, marcações, estudos e pranchas">${renderUiIcon('refresh', { size: 14 })} Atualizar</button>
    </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-hm-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-hm-filter');
        state.visibleRecords = PAGE_SIZE;
        render();
      });
    });
    root.querySelector('[data-hm-refresh]')?.addEventListener('click', () => load());
  }

  function bookGridHtml(testament, byBook, max) {
    const books = CANON_BOOKS.filter((b) => b.id <= 66 && b.testament === testament);
    return `<section>
      <div class="ev-cat" style="margin-bottom:6px;">${testament === 'AT' ? 'Antigo Testamento' : 'Novo Testamento'}</div>
      <div class="hm-grid">
        ${books.map((b) => {
          const count = byBook.get(b.id) || 0;
          const level = heatLevel(count, max);
          return `<button type="button"
            class="hm-cell hm-l${level}${state.selectedBook === b.id ? ' is-selected' : ''}"
            data-hm-book="${b.id}" aria-pressed="${state.selectedBook === b.id}"
            title="${esc(b.name)} — ${count} ${count === 1 ? 'registro' : 'registros'} neste filtro">
            <span class="hm-abbr">${esc(b.abbr)}</span>
            <span class="hm-count">${count || '·'}</span>
          </button>`;
        }).join('')}
      </div>
    </section>`;
  }

  function recordCard(r) {
    const refLabel = r.chapter > 0
      ? formatReference(r.book, r.chapter, r.verse || null)
      : `${getBookName(r.book)} (livro inteiro)`;
    const date = r.updatedAt
      ? new Date(r.updatedAt).toLocaleDateString('pt-BR') : '';
    return `<article class="ev-card">
      <div class="ev-card-head">
        <span class="ev-cat">${esc(KIND_LABEL[r.kind] || r.kind)}</span>
        ${r.chapter > 0
          ? renderPassagePill(r.book, r.chapter, r.verse || 1, refLabel)
          : `<span class="ev-muted">${esc(refLabel)}</span>`}
      </div>
      <div class="ev-title">${esc(r.title)}</div>
      ${r.detail ? `<div class="ev-muted">${esc(r.detail)}</div>` : ''}
      ${date ? `<div class="ev-muted">Atualizado em ${esc(date)}</div>` : ''}
    </article>`;
  }

  function recordListHtml(records, emptyMessage) {
    if (!records.length) {
      return `<p class="ev-muted">${esc(emptyMessage)}</p>`;
    }
    const sorted = records.slice().sort((a, b) => (b.updatedAt - a.updatedAt)
      || (a.verse - b.verse));
    const shown = sorted.slice(0, state.visibleRecords);
    return `<div class="ev-grid">${shown.map(recordCard).join('')}</div>
      ${state.visibleRecords < sorted.length
        ? buildAutoLoadSentinelHtml({ id: 'hm-sentinel' })
        : renderEndOfList(`Fim da lista — ${sorted.length} ${sorted.length === 1 ? 'registro' : 'registros'}.`)}`;
  }

  function bookPanelHtml(records) {
    const book = state.selectedBook;
    const meta = CANON_BOOKS.find((b) => b.id === book);
    if (!meta) return '';
    const byChapter = countsByChapter(records, book);
    const maxChapter = Math.max(0, ...byChapter.values());
    const bookRecords = records.filter((r) => r.book === book);
    const wholeBook = bookRecords.filter((r) => r.chapter === 0);
    const chapter = state.selectedChapter;
    const chapterRecords = chapter > 0
      ? bookRecords.filter((r) => r.chapter === chapter) : [];
    return `<section class="hm-panel" id="hm-book-panel">
      <div class="ev-card-head">
        <span class="ev-title">${esc(meta.name)}</span>
        <span class="ev-muted">${bookRecords.length} ${bookRecords.length === 1 ? 'registro' : 'registros'} neste filtro ·
          ${byChapter.size} de ${meta.chapters} ${meta.chapters === 1 ? 'capítulo' : 'capítulos'} com estudo</span>
      </div>
      <div class="hm-chapters" role="group" aria-label="Capítulos de ${esc(meta.name)}">
        ${Array.from({ length: meta.chapters }, (_, i) => i + 1).map((c) => {
          const count = byChapter.get(c) || 0;
          return `<button type="button"
            class="hm-cell hm-l${heatLevel(count, maxChapter)}${chapter === c ? ' is-selected' : ''}"
            data-hm-chapter="${c}" aria-pressed="${chapter === c}"
            title="${esc(formatReference(book, c))} — ${count} ${count === 1 ? 'registro' : 'registros'}">
            <span class="hm-abbr">${c}</span>
            <span class="hm-count">${count || '·'}</span>
          </button>`;
        }).join('')}
      </div>
      ${chapter > 0 ? `
        <div class="ev-row" style="align-items:center;">
          <strong>${esc(formatReference(book, chapter))}</strong>
          <span class="ev-muted">${chapterRecords.length} ${chapterRecords.length === 1 ? 'registro' : 'registros'} neste filtro</span>
          <button type="button" class="ev-btn small" data-hm-open-chapter="1">Abrir capítulo na Bíblia</button>
        </div>
        ${recordListHtml(chapterRecords,
          'Nenhum registro deste filtro neste capítulo. Toque em outro capítulo ou troque o filtro acima.')}`
      : '<p class="ev-muted">Toque num capítulo para ver suas notas, marcações, estudos e pranchas daquele capítulo.</p>'}
      ${wholeBook.length ? `
        <div class="ev-cat">Do livro inteiro</div>
        <div class="ev-grid">${wholeBook.map(recordCard).join('')}</div>
        ${renderEndOfList(`Fim da lista — ${wholeBook.length} ${wholeBook.length === 1 ? 'registro' : 'registros'} do livro inteiro.`)}` : ''}
    </section>`;
  }

  function unmappedNoteHtml() {
    const parts = [];
    const labels = {
      note: ['nota sem âncora nos 66 livros', 'notas sem âncora nos 66 livros'],
      mark: ['marcação fora da Bíblia/comentário', 'marcações fora da Bíblia/comentário'],
      study: ['estudo sem referência detectada no texto', 'estudos sem referência detectada no texto'],
      board: ['prancha sem passagem vinculada', 'pranchas sem passagem vinculada']
    };
    for (const kind of Object.keys(labels)) {
      if (state.unmapped[kind] > 0) {
        parts.push(`${state.unmapped[kind]} ${labels[kind][state.unmapped[kind] === 1 ? 0 : 1]}`);
      }
    }
    if (!parts.length) return '';
    return `<p class="ev-note">Fora do mapa (não entram nas cores): ${esc(parts.join(' · '))}.</p>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Lendo seus registros…',
        message: 'Contando notas, marcações, estudos e pranchas salvos neste aparelho.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível ler seus registros',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const records = filteredRecords();
    const byBook = countsByBook(records);
    const max = Math.max(0, ...byBook.values());
    const booksWithStudy = byBook.size;
    const totalAll = state.totals.note + state.totals.mark
      + state.totals.study + state.totals.board;
    const warnings = state.warnings.length
      ? renderStatusBox({
        kind: 'error', title: 'Parte dos registros não pôde ser lida',
        message: `O mapa abaixo mostra o que carregou. Não foi possível ler: ${state.warnings.map((w) => w.label).join(', ')}.`,
        copyableDetail: state.warnings.map((w) => `${w.label}: ${w.detail}`).join('\n')
      })
      : '';
    const empty = totalAll === 0
      ? renderStatusBox({
        kind: 'empty', title: 'Seu mapa ainda está em branco',
        message: 'Nenhuma nota, marcação, estudo ou prancha salvo neste aparelho ainda. '
          + 'Para começar: na Bíblia, toque no menu ⋮ de um versículo e crie uma nota ou marcação; '
          + 'ou abra Estudo → Editor de Texto e escreva citando a passagem (ex.: Rm 8:1); '
          + 'ou desenhe na Estudo → Lousa Caneta e vincule a passagem. '
          + 'Ao voltar aqui, o livro e o capítulo ganham cor.'
      })
      : (records.length === 0
        ? renderStatusBox({
          kind: 'empty', title: 'Nada neste filtro ainda',
          message: 'Você tem registros salvos, mas nenhum deste tipo com referência nos 66 livros. Troque o filtro acima para ver os demais.'
        })
        : '');
    const summary = `<p class="ev-muted" style="margin:0;">
      Contagem exata dos seus registros salvos neste aparelho:
      <strong>${state.totals.note}</strong> ${state.totals.note === 1 ? 'nota' : 'notas'} · <strong>${state.totals.mark}</strong> ${state.totals.mark === 1 ? 'marcação' : 'marcações'} ·
      <strong>${state.totals.study}</strong> ${state.totals.study === 1 ? 'estudo' : 'estudos'} · <strong>${state.totals.board}</strong> ${state.totals.board === 1 ? 'prancha' : 'pranchas'}.
      Neste filtro, <strong>${booksWithStudy}</strong> de 66 ${booksWithStudy === 1 ? 'livro tem' : 'livros têm'} estudo.
      Cor mais forte = mais registros, em 5 intensidades da mesma cor.</p>
      <div class="hm-legend"><span>menos</span>
        ${[1, 2, 3, 4, 5].map((l) => `<span class="hm-swatch hm-l${l}"></span>`).join('')}
        <span>mais${max ? ` (máximo neste filtro: ${max} num livro)` : ''}</span></div>`;
    const panelAt = state.selectedBook >= 1 && state.selectedBook <= 39
      ? bookPanelHtml(records) : '';
    const panelNt = state.selectedBook >= 40 ? bookPanelHtml(records) : '';
    return `
      ${warnings}
      ${summary}
      ${empty}
      ${bookGridHtml('AT', byBook, max)}
      ${panelAt}
      ${bookGridHtml('NT', byBook, max)}
      ${panelNt}
      ${unmappedNoteHtml()}
      ${renderSourceLicenseFooter([
        { label: 'Notas e marcações', license: 'registros seus no aparelho (banco local do aplicativo)' },
        { label: 'Estudos', license: 'documentos seus; capítulo contado pelas referências citadas no texto' },
        { label: 'Lousa', license: 'pranchas suas vinculadas à passagem' }
      ])}`;
  }

  function render(scrollToPanel = false) {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Onde você já estudou: cada livro ganha cor conforme suas notas, marcações, estudos e pranchas.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Toque num livro para abrir os
          capítulos e num capítulo para ver os registros. Nota conta uma vez por capítulo
          ancorado e estudo, uma vez por capítulo citado; registro sem referência nos
          66 livros é declarado fora do mapa, nunca escondido.</p></details>
      
      ${bodyHtml()}
    </div>`;
    if (scrollToPanel) {
      const panel = container.querySelector('#hm-book-panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      restoreEvScroll(container, prevScrollTop);
    }
    if (!opts.docked) bindControls(container);
    container.querySelectorAll('[data-hm-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const book = Number(btn.getAttribute('data-hm-book')) || 0;
        if (state.selectedBook === book) {
          state.selectedBook = 0;
          state.selectedChapter = 0;
          render();
        } else {
          state.selectedBook = book;
          state.selectedChapter = 0;
          state.visibleRecords = PAGE_SIZE;
          render(true);
        }
      });
    });
    container.querySelectorAll('[data-hm-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedChapter = Number(btn.getAttribute('data-hm-chapter')) || 0;
        state.visibleRecords = PAGE_SIZE;
        render();
      });
    });
    container.querySelector('[data-hm-open-chapter]')?.addEventListener('click', () => {
      if (typeof opts.onNavigateVerse === 'function'
        && state.selectedBook > 0 && state.selectedChapter > 0) {
        opts.onNavigateVerse({
          book: state.selectedBook, chapter: state.selectedChapter, verse: 1
        });
      }
    });
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    const sentinel = container.querySelector('#hm-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(container, '#hm-sentinel', () => {
        state.visibleRecords += PAGE_SIZE;
        render();
      });
    }
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  async function load() {
    const seq = ++loadSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    render();
    const sources = [
      ['Notas', () => listAllExegesisNotes()],
      ['Marcações', () => listAllExegesisMarks()],
      ['Estudos', () => Promise.resolve().then(collectStudiesForHeatmap)],
      ['Lousa', () => listStylusBoards()]
    ];
    const settled = await Promise.allSettled(sources.map(([, run]) => run()));
    if (destroyed || seq !== loadSeq) return;
    const [notes, marks, studies, boards] = settled.map(
      (r) => (r.status === 'fulfilled' ? r.value : null)
    );
    state.warnings = settled
      .map((r, i) => (r.status === 'rejected'
        ? {
          label: sources[i][0],
          detail: String((r.reason && r.reason.message) || r.reason || '')
        }
        : null))
      .filter(Boolean);
    state.busy = false;
    if (state.warnings.length === sources.length) {
      state.error = 'Não foi possível ler nenhum dos seus registros agora. Feche e reabra esta tela; se continuar, copie o detalhe abaixo.';
      state.errorDetail = state.warnings
        .map((w) => `${w.label}: ${w.detail}`).join('\n');
      state.warnings = [];
      render();
      return;
    }
    const built = buildHeatmapRecords({
      notes: notes || [], marks: marks || [],
      studies: studies || [], boards: boards || []
    });
    state.records = built.records;
    state.totals = built.totals;
    state.unmapped = built.unmapped;
    render();
  }

  function scheduleReload() {
    if (destroyed) return;
    window.clearTimeout(reloadTimer);
    reloadTimer = window.setTimeout(() => { if (!destroyed) load(); }, 350);
  }
  const offAnnotations = onExegesisAnnotationsChanged(scheduleReload);
  const offUserData = onVerseUserDataChanged(scheduleReload);

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Mapa dos Meus Estudos',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  render();
  load();
  return () => {
    destroyed = true;
    loadSeq += 1;
    window.clearTimeout(reloadTimer);
    if (typeof offAnnotations === 'function') offAnnotations();
    if (typeof offUserData === 'function') offUserData();
  };
}
