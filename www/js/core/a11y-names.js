/**
 * Nome acessível automático (auditoria de acessibilidade, 20/12/2026).
 *
 * Varredura encontrou 214 campos de texto/busca e 28 áreas de texto
 * cujo único nome era o placeholder (leitor de tela não usa
 * placeholder como nome), 116 seletores sem rótulo associado e botões
 * só de ícone/símbolo cujo nome estava só no title (não lido como nome
 * no toque). Corrigir tela por tela seriam centenas de edições e a
 * próxima tela nova nasceria igual; este reforço central completa o
 * nome a partir do que a própria tela já escreveu, sem mudar nada na
 * cara do aplicativo:
 *
 * - campo/área de texto sem rótulo: aria-label a partir do placeholder;
 * - seletor sem rótulo: aria-label a partir do title;
 * - botão/link só de ícone ou símbolo: aria-label a partir do title,
 *   ou do símbolo quando ele é inequívoco (×, ⋮, ‹, ›, ←, →);
 * - svg decorativo dentro de botão/link: aria-hidden + não focável.
 *
 * Quem já tem aria-label, aria-labelledby ou <label> associado nunca é
 * tocado. O observador só olha nós novos e processa em lotes no tempo
 * ocioso, para não pesar nas listas grandes (Biblioteca, busca).
 */

const SYMBOL_NAMES = {
  '×': 'Fechar',
  '✕': 'Fechar',
  '⋮': 'Mais opções',
  '‹': 'Anterior',
  '›': 'Próximo',
  '←': 'Voltar',
  '→': 'Avançar',
};

const SELECTOR = 'button, a[href], [role="button"], input, select, textarea';
const MAX_PER_PASS = 800;

let started = false;
const queue = [];
let scheduled = false;

function cleanPlaceholder(text) {
  return String(text || '')
    .replace(/\s*(\.\.\.|…)\s*$/, '')
    .trim();
}

function hasAccessibleName(el) {
  if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return true;
  if (el.labels && el.labels.length) return true;
  return false;
}

function nameField(el) {
  if (hasAccessibleName(el)) return;
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (['hidden', 'checkbox', 'radio', 'file', 'submit', 'button', 'image'].includes(type)) return;
  const fromPlaceholder = cleanPlaceholder(el.getAttribute('placeholder'));
  const name = fromPlaceholder || (el.getAttribute('title') || '').trim();
  if (name) el.setAttribute('aria-label', name);
}

function nameButton(el) {
  // svg decorativo não entra na leitura nem recebe foco próprio.
  el.querySelectorAll('svg:not([aria-hidden])').forEach((svg) => {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  });
  if (hasAccessibleName(el)) return;
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  const symbolOnly = text.length <= 2 && !/[\p{L}\p{N}]/u.test(text);
  if (text && !symbolOnly) return;
  const title = (el.getAttribute('title') || '').trim();
  const name = title || SYMBOL_NAMES[text] || '';
  if (name) el.setAttribute('aria-label', name);
}

function processElement(el) {
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') nameField(el);
  else nameButton(el);
}

function processQueue() {
  scheduled = false;
  let budget = MAX_PER_PASS;
  while (queue.length && budget > 0) {
    const root = queue.shift();
    if (!root.isConnected) continue;
    if (root.matches && root.matches(SELECTOR)) {
      processElement(root);
      budget -= 1;
    }
    if (root.querySelectorAll) {
      const found = root.querySelectorAll(SELECTOR);
      for (let i = 0; i < found.length; i += 1) {
        if (budget <= 0) {
          // Resto deste lote volta para a fila sem perder elemento.
          for (let j = found.length - 1; j >= i; j -= 1) queue.unshift(found[j]);
          break;
        }
        processElement(found[i]);
        budget -= 1;
      }
    }
  }
  if (queue.length) schedule();
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(processQueue, { timeout: 800 });
  } else {
    setTimeout(processQueue, 60);
  }
}

export function initA11yNames() {
  if (started || typeof document === 'undefined' || !document.body) return;
  started = true;
  queue.push(document.body);
  schedule();
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === 1) queue.push(node);
      }
    }
    if (queue.length) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
