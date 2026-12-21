/**
 * Marcações (caneta Notein) nas quatro áreas principais — Bíblia, Comentários,
 * Dicionário e Biblioteca (PDF e EPUB) — além do Estudo.
 *
 * Um único controlador global (escopo: document.body) atende todas as
 * áreas: os leitores marcam o texto com `.exg-markup-root` + `data-exg-target-key`
 * e este módulo também garante superfícies `data-exg-canvas-key` determinísticas
 * para escrita livre, lápis, fita de estudo, formas e marca-texto livre em
 * Bíblia, Comentários, Dicionário, EPUB, PDF e Estudo.
 *
 * Mostrar/ocultar: preferência `showMarkupMarks` (padrão: mostrar).
 * Ocultar é só visual (classe no <html>); as marcações continuam salvas.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  createExegesisMarkupController,
  applyExegesisMarksToElement,
  renderFreehandStrokesForContainer
} from './exegesis-markup-engine.js';

let installed = false;

function ensureVisibilityStyles() {
  if (document.getElementById('markup-areas-styles')) return;
  const st = document.createElement('style');
  st.id = 'markup-areas-styles';
  st.textContent = `
    html.markup-marks-hidden .exg-mk {
      background-color: transparent !important;
      color: inherit !important;
      border: 0 !important;
      padding-left: 0 !important;
      padding-right: 0 !important;
      text-decoration: none !important;
    }
    html.markup-marks-hidden .exg-pen-svg-layer,
    html.markup-marks-hidden .exg-pen-canvas-layer,
    html.markup-marks-hidden .exg-pen-back-canvas-layer {
      display: none !important;
    }
  `;
  document.head.appendChild(st);
}

export function syncMarkupVisibility() {
  ensureVisibilityStyles();
  const show = store.getPrefs().showMarkupMarks !== false;
  document.documentElement.classList.toggle('markup-marks-hidden', !show);
  return show;
}

/**
 * Garante chaves de superfície (`data-exg-canvas-key`) determinísticas nas
 * áreas de leitura HTML para que escrita livre, fita, formas e lápis funcionem
 * em Bíblia, Comentários, Dicionário, EPUB e Estudo além do PDF.
 */
function ensureCanvasSurfaces(scopeEl) {
  // 1. Bíblia: capítulo inteiro (.verse-list)
  const verseLists = scopeEl.matches && scopeEl.matches('.verse-list')
    ? [scopeEl]
    : Array.from(scopeEl.querySelectorAll('.verse-list'));
  verseLists.forEach((vl) => {
    if (vl.getAttribute('data-exg-canvas-key')) return;
    const firstVerse = vl.querySelector('.verse-item[data-book][data-chapter]');
    if (!firstVerse) return;
    const b = firstVerse.getAttribute('data-book');
    const c = firstVerse.getAttribute('data-chapter');
    if (b && c) vl.setAttribute('data-exg-canvas-key', `bible-chapter:${b}:${c}`);
  });

  // 2. Comentários (.cmt-entry-card) e Dicionário (.dict-entry-card)
  scopeEl.querySelectorAll('.cmt-entry-card, .dict-entry-card').forEach((card) => {
    if (card.getAttribute('data-exg-canvas-key')) return;
    const inner = card.querySelector('.exg-markup-root[data-exg-target-key]');
    const tk = inner ? inner.getAttribute('data-exg-target-key') : '';
    if (tk) card.setAttribute('data-exg-canvas-key', `canvas:${tk}`);
  });

  // 3. EPUB (.lib-epub-article) e raízes de bloco autônomas (ex.: Estudo)
  scopeEl.querySelectorAll('.exg-markup-root[data-exg-target-key]').forEach((root) => {
    if (root.closest('[data-exg-canvas-key]')) return;
    const tk = root.getAttribute('data-exg-target-key');
    if (!tk) return;
    const tag = (root.tagName || '').toUpperCase();
    if (tag === 'SPAN' || tag === 'A') {
      const host = root.parentElement;
      if (host && !host.getAttribute('data-exg-canvas-key')) {
        host.setAttribute('data-exg-canvas-key', `canvas:${tk}`);
      }
    } else {
      root.setAttribute('data-exg-canvas-key', `canvas:${tk}`);
    }
  });
}

/** Aplica as marcações e traços salvos em todas as raízes dentro do escopo. */
export function applyMarkupRoots(scopeEl = document) {
  if (!scopeEl || typeof scopeEl.querySelectorAll !== 'function') return;
  try { ensureCanvasSurfaces(scopeEl); } catch (err) { /* superfície intacta */ }
  scopeEl.querySelectorAll('.exg-markup-root').forEach((el) => {
    try { applyExegesisMarksToElement(el); } catch (err) { /* texto intacto */ }
  });
  const canvasHosts = [];
  if (scopeEl.getAttribute && scopeEl.getAttribute('data-exg-canvas-key')) {
    canvasHosts.push(scopeEl);
  }
  scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((h) => canvasHosts.push(h));
  canvasHosts.forEach((host) => {
    try { renderFreehandStrokesForContainer(host); } catch (err) { /* página intacta */ }
  });
}

/**
 * Instala o controlador único da caneta Notein. Chamado uma vez na abertura.
 */
export function initMarkupAreas() {
  if (installed) return;
  installed = true;
  syncMarkupVisibility();
  eventBus.on(EVENTS.PREFS_CHANGED, () => syncMarkupVisibility());
  createExegesisMarkupController({
    scopeEl: document.body,
    onMarksChanged: () => {
      window.dispatchEvent(new CustomEvent('app:marks-changed'));
    },
    onToast: (message) => {
      window.dispatchEvent(new CustomEvent('app:toast', { detail: { message } }));
    }
  });
}
