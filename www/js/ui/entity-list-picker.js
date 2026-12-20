/**
 * Seletor em lista para escolher pessoa/autor nos controles da
 * 2.ª caixa (pedido do Fabio, 20/12/2026: "essa caixa não deveria
 * ser de preencher, mas uma lista, pois se escrever errado não vou
 * achar a pessoa").
 *
 * A lista já abre com as opções da base (mais citados/mencionados
 * primeiro); o campo acima só filtra a lista, com busca tolerante a
 * acento e caixa feita pelo serviço de cada tela. Escolher é sempre
 * tocar num nome da lista — nunca digitar o nome exato no escuro.
 * Filtrar atualiza só a lista, no lugar, sem reconstruir a caixa
 * nem roubar o foco/teclado de quem digita o filtro.
 */
import { escapeEvidenceHtml as esc } from './evidence-ui.js';

const STYLE_ID = 'elp-entity-list-picker-styles';

export function ensureEntityListPickerStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .elp-wrap { display:flex; flex-direction:column; gap:6px; min-width:0; }
    .elp-list { display:flex; flex-direction:column; max-height:264px;
      overflow-y:auto; border:1px solid var(--border);
      border-radius:var(--radius-card); background:var(--bg-app); }
    .elp-row { display:flex; align-items:center; justify-content:space-between;
      gap:10px; width:100%; min-height:44px; padding:8px 12px;
      border:0; border-bottom:1px solid var(--border); background:transparent;
      color:var(--text-main); font:inherit; text-align:left; cursor:pointer;
      box-sizing:border-box; }
    .elp-row:last-child { border-bottom:0; }
    .elp-row.is-active { background:var(--accent-soft);
      box-shadow:inset 3px 0 0 var(--accent); font-weight:800; }
    .elp-name { font-weight:700; line-height:1.3; min-width:0; }
    .elp-meta { color:var(--text-muted); font-size:var(--fs-2);
      text-align:right; white-space:nowrap; }
    .elp-status { color:var(--text-muted); font-size:var(--fs-2); line-height:1.45; }
    .elp-selected { color:var(--text-muted); font-size:var(--fs-2); line-height:1.45; }
    .elp-selected strong { color:var(--text-main); }
  `;
  document.head.appendChild(style);
}

function rowsHtml(slot, items, selectedId, renderItem) {
  return items.map((item) => `
    <button type="button" class="elp-row${selectedId !== null
      && selectedId !== undefined && String(item.id) === String(selectedId) ? ' is-active' : ''}"
      data-elp-pick="${esc(slot)}:${esc(item.id)}"
      aria-pressed="${selectedId !== null && selectedId !== undefined
        && String(item.id) === String(selectedId) ? 'true' : 'false'}">
      ${renderItem(item)}
    </button>`).join('');
}

/**
 * HTML do seletor: rótulo, filtro e lista. `items` são as opções já
 * conhecidas (vazio = a lista carrega ao ligar, com o termo atual);
 * `loaded` marca que a lista já foi buscada mesmo vindo vazia.
 * `renderItem(item)` devolve o miolo da linha (nome + dado à direita).
 */
export function entityListPickerHtml({
  slot, label, term = '', items = [], selectedId = null,
  selectedLabel = '', placeholder = 'Filtrar a lista (sem acento também acha)',
  hint = 'Toque num nome da lista para escolher.', renderItem, loaded = false
}) {
  ensureEntityListPickerStyles();
  return `<div class="elp-wrap" data-elp-wrap="${esc(slot)}">
    <label class="ev-field"><span>${esc(label)}</span>
      <input class="ev-input" type="search" data-elp-search="${esc(slot)}"
        value="${esc(term)}" placeholder="${esc(placeholder)}"
        aria-label="Filtrar ${esc(label)}"></label>
    ${selectedLabel ? `<p class="elp-selected" data-elp-selected="${esc(slot)}"
      style="margin:0;">Escolhido: <strong>${esc(selectedLabel)}</strong></p>` : ''}
    <div class="elp-list" data-elp-list="${esc(slot)}" role="listbox"
      aria-label="${esc(label)}" data-elp-loaded="${loaded || items.length ? '1' : '0'}">
      ${rowsHtml(slot, items, selectedId, renderItem)}
    </div>
    <p class="elp-status" data-elp-status="${esc(slot)}" style="margin:0;" role="status">
      ${items.length ? `${items.length} ${items.length === 1 ? 'opção' : 'opções'} — ${esc(hint)}`
        : 'Carregando a lista…'}</p>
  </div>`;
}

/**
 * Liga filtro + lista dentro de `root`. `search(term)` devolve as
 * opções (promessa); `onPick(item)` recebe o item tocado;
 * `onItems(items, term)` guarda as opções no estado da tela para a
 * próxima reconstrução da caixa já nascer com a lista.
 */
export function bindEntityListPicker(root, {
  slot, search, onPick, onItems = null, onTerm = null,
  getItems = () => [], getSelectedId = () => null, renderItem,
  emptyText = 'Nenhum nome com esse filtro. Apague o filtro para ver a lista toda.',
  errorText = 'Não foi possível carregar a lista agora.'
}) {
  if (!root) return;
  const input = root.querySelector(`[data-elp-search="${slot}"]`);
  const list = root.querySelector(`[data-elp-list="${slot}"]`);
  const status = root.querySelector(`[data-elp-status="${slot}"]`);
  if (!input || !list) return;
  let itemsById = new Map((getItems() || []).map((item) => [String(item.id), item]));
  let seq = 0;
  let timer = null;

  function paint(items, term) {
    itemsById = new Map(items.map((item) => [String(item.id), item]));
    list.innerHTML = rowsHtml(slot, items, getSelectedId(), renderItem);
    list.dataset.elpLoaded = '1';
    if (status) {
      status.textContent = items.length
        ? `${items.length} ${items.length === 1 ? 'opção' : 'opções'} — toque num nome da lista para escolher.`
        : emptyText;
    }
    if (typeof onItems === 'function') onItems(items, term);
  }

  async function load(term) {
    const mine = ++seq;
    if (status) status.textContent = 'Carregando a lista…';
    try {
      const items = await search(term);
      if (mine !== seq || !list.isConnected) return;
      paint(Array.isArray(items) ? items : [], term);
    } catch (err) {
      if (mine !== seq || !list.isConnected) return;
      list.innerHTML = '';
      list.dataset.elpLoaded = '1';
      if (status) status.textContent = errorText;
      if (typeof onItems === 'function') onItems([], term);
    }
  }

  input.addEventListener('input', () => {
    const term = input.value;
    if (typeof onTerm === 'function') onTerm(term);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => load(term), 250);
  });
  list.addEventListener('click', (ev) => {
    const btn = ev.target.closest ? ev.target.closest('[data-elp-pick]') : null;
    if (!btn || !list.contains(btn)) return;
    const id = String(btn.getAttribute('data-elp-pick') || '').split(':').slice(1).join(':');
    const item = itemsById.get(id);
    if (!item) return;
    // Marca na hora, mesmo se a tela não reconstruir a caixa.
    list.querySelectorAll('[data-elp-pick]').forEach((row) => {
      const active = row === btn;
      row.classList.toggle('is-active', active);
      row.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (typeof onPick === 'function') onPick(item);
  });

  if (list.dataset.elpLoaded !== '1') load(input.value || '');
}
