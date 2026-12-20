/**
 * Marcações (caneta) nas quatro áreas principais — Bíblia, Comentários,
 * Dicionário e Biblioteca (ordem do Fabio, 20/12/2026) — além do Estudo.
 *
 * Um único controlador global (escopo: document.body) atende todas as
 * áreas: os leitores só marcam o texto com `.exg-markup-root` +
 * `data-exg-target-key` (e, no PDF, a página com `data-exg-canvas-key`)
 * e chamam `applyMarkupRoots` depois de renderizar. As marcações salvas
 * são as mesmas de sempre (localStorage do motor + banco de anotações);
 * nada é apagado nem migrado.
 *
 * Mostrar/ocultar: preferência `showMarkupMarks` (padrão: mostrar).
 * Ocultar é só visual (classe no <html>); a marcação continua salva.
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
    html.markup-marks-hidden .exg-pen-svg-layer { display: none !important; }
  `;
  document.head.appendChild(st);
}

export function syncMarkupVisibility() {
  ensureVisibilityStyles();
  const show = store.getPrefs().showMarkupMarks !== false;
  document.documentElement.classList.toggle('markup-marks-hidden', !show);
  return show;
}

/** Aplica as marcações salvas em todas as raízes dentro do escopo. */
export function applyMarkupRoots(scopeEl = document) {
  if (!scopeEl || typeof scopeEl.querySelectorAll !== 'function') return;
  scopeEl.querySelectorAll('.exg-markup-root').forEach((el) => {
    try { applyExegesisMarksToElement(el); } catch (err) { /* texto intacto */ }
  });
  scopeEl.querySelectorAll('[data-exg-canvas-key]').forEach((host) => {
    try { renderFreehandStrokesForContainer(host); } catch (err) { /* página intacta */ }
  });
}

/**
 * Instala o controlador único da caneta. Chamado uma vez na abertura;
 * o Estudo não cria outro (senão a barra e o gesto duplicam).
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
