import { getBookName } from '../core/canon.js';
import { loadEbAppJson } from '../formats/ebapp.js';

// Introduções dos 66 livros: módulo de Aplicações IntroducoesLivros.ebapp
// (fora do aplicativo — regra de leveza). Sem o módulo, o cartão não
// aparece e a leitura segue intacta.
let ALL_BOOK_INTROS = null;
let introsLoadPromise = null;

export function ensureBookIntrosLoaded() {
  if (ALL_BOOK_INTROS) return Promise.resolve(true);
  if (introsLoadPromise) return introsLoadPromise;
  introsLoadPromise = loadEbAppJson('introducoes-livros', 'dados')
    .then((d) => {
      ALL_BOOK_INTROS = d && typeof d === 'object' ? d : {};
      try { window.dispatchEvent(new CustomEvent('ebapp:book-intros-loaded')); } catch (err) { /* sem janela */ }
      return true;
    })
    .catch(() => {
      introsLoadPromise = null;
      return false;
    });
  return introsLoadPromise;
}

// Rodada 3, proposta 1 (Fabio aprovou em 19/12/2026): a ficha nasce
// recolhida numa linha de resumo, para o texto vir primeiro; deixar aberta
// é escolha salva por livro.
const COLLAPSE_STORAGE_KEY = 'biblia_book_intro_collapsed_por_livro_v2';

let collapsedByBook = null;

function loadCollapsedByBook() {
  if (collapsedByBook) return collapsedByBook;
  collapsedByBook = {};
  try {
    const raw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') collapsedByBook = parsed;
  } catch (err) { /* armazenamento indisponível: nasce recolhida */ }
  return collapsedByBook;
}

function isCollapsedPref(bookId) {
  const map = loadCollapsedByBook();
  return map[String(bookId)] !== false;
}

function setCollapsedPref(bookId, val) {
  const map = loadCollapsedByBook();
  map[String(bookId)] = Boolean(val);
  try {
    window.localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(map));
  } catch (err) { /* ignora falha de armazenamento local */ }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureBookIntroStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('book-intro-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'book-intro-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/book-intro.css';
  document.head.appendChild(link);
}

export function getBookIntroData(bookId) {
  const b = Math.trunc(Number(bookId));
  if (!Number.isFinite(b) || b < 1 || b > 66) return null;
  if (!ALL_BOOK_INTROS) { ensureBookIntrosLoaded(); return null; }
  const data = ALL_BOOK_INTROS[b];
  if (!data) return null;
  return {
    bookId: b,
    bookName: getBookName(b) || `Livro ${b}`,
    ...data
  };
}

/**
 * Monta o HTML do cartão introdutório do livro para o início do capítulo 1.
 * Retorna string vazia em capítulos diferentes de 1 ou em livros sem ficha.
 */
export function buildBookIntroCardHtml(bookId, chapter) {
  const chap = Math.trunc(Number(chapter));
  if (chap !== 1) return '';

  const info = getBookIntroData(bookId);
  if (!info) return '';

  const collapsed = isCollapsedPref(info.bookId);
  const accent = info.divisionColor || '#8e6b3e';
  const statsText = `${info.chapters} ${info.chapters === 1 ? 'capítulo' : 'capítulos'} • ${info.verses.toLocaleString('pt-BR')} versículos`;
  const toggleLabel = collapsed ? '▾' : '▴';
  const summaryText = [info.division, info.author].filter(Boolean).join(' · ');

  const keyVerseBtnHtml = info.keyVerse && info.keyVerse.chapter > 0
    ? `
      <button
        type="button"
        class="book-intro-key-btn"
        data-bi-jump-chap="${Number(info.keyVerse.chapter)}"
        data-bi-jump-verse="${Number(info.keyVerse.verse) || 1}"
        title="Ir para o versículo-chave (${escapeHtml(info.keyVerse.label)})"
      >
        <span>Versículo-chave: ${escapeHtml(info.keyVerse.label)}</span>
        <span aria-hidden="true">&rarr;</span>
      </button>
    `
    : '';

  return `
    <section
      class="book-intro-card${collapsed ? ' is-collapsed' : ''}"
      style="--bi-accent:${escapeHtml(accent)};"
      data-book-intro="${info.bookId}"
      aria-label="Introdução de ${escapeHtml(info.bookName)}"
    >
      <button
        type="button"
        class="book-intro-head"
        data-bi-toggle="1"
        aria-expanded="${String(!collapsed)}"
      >
        <span class="book-intro-head-left">
          <span class="book-intro-title">Introdução de ${escapeHtml(info.bookName)}</span>
          <span class="book-intro-summary">${escapeHtml(summaryText)}</span>
        </span>
        <span class="book-intro-toggle" data-bi-toggle-label="1">${escapeHtml(toggleLabel)}</span>
      </button>

      <div class="book-intro-body">
        <div class="book-intro-meta-grid">
          <div class="book-intro-field">
            <span class="book-intro-label">Autoria</span>
            <span class="book-intro-value">${escapeHtml(info.author)}</span>
          </div>
          <div class="book-intro-field">
            <span class="book-intro-label">Ano / Período</span>
            <span class="book-intro-value">${escapeHtml(info.year)}</span>
          </div>
          <div class="book-intro-field">
            <span class="book-intro-label">Língua original</span>
            <span class="book-intro-value">${escapeHtml(info.language)}</span>
          </div>
          <div class="book-intro-field">
            <span class="book-intro-label">Destinatários / Cenário</span>
            <span class="book-intro-value">${escapeHtml(info.audience)}</span>
          </div>
        </div>

        <div class="book-intro-theme">
          <strong>Tema central:</strong>${escapeHtml(info.theme)}
        </div>

        <div class="book-intro-footer">
          ${keyVerseBtnHtml}
          <span class="book-intro-stats">${escapeHtml(statsText)}</span>
          <span class="book-intro-testament">${escapeHtml(info.testament)}</span>
        </div>
      </div>
    </section>
  `;
}

/**
 * Trata cliques dentro do cartão introdutório do livro:
 * - recolher/expandir o cartão (com persistência da preferência)
 * - navegar para o versículo-chave do livro
 * Retorna true se o clique foi consumido pelo cartão.
 */
export function handleBookIntroClick(targetEl, { onNavigateChapterVerse = null } = {}) {
  if (!targetEl || typeof targetEl.closest !== 'function') return false;

  const cardEl = targetEl.closest('.book-intro-card');
  if (!cardEl) return false;

  const jumpBtn = targetEl.closest('[data-bi-jump-chap]');
  if (jumpBtn) {
    const chap = Math.trunc(Number(jumpBtn.getAttribute('data-bi-jump-chap'))) || 1;
    const verse = Math.trunc(Number(jumpBtn.getAttribute('data-bi-jump-verse'))) || 1;
    if (typeof onNavigateChapterVerse === 'function') {
      onNavigateChapterVerse({ chapter: chap, verse });
    }
    return true;
  }

  const headBtn = targetEl.closest('[data-bi-toggle]');
  if (headBtn) {
    const nextCollapsed = !cardEl.classList.contains('is-collapsed');
    cardEl.classList.toggle('is-collapsed', nextCollapsed);
    headBtn.setAttribute('aria-expanded', String(!nextCollapsed));
    const lblEl = headBtn.querySelector('[data-bi-toggle-label]');
    if (lblEl) {
      lblEl.textContent = nextCollapsed ? '▾' : '▴';
    }
    setCollapsedPref(cardEl.getAttribute('data-book-intro'), nextCollapsed);
    return true;
  }

  return true;
}
