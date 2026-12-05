/**
 * Ponte Unificada das 2 Caixas da Barra Superior (`#strip-workspace`).
 * Padroniza Biblioteca, Exegese, Mapas, Fotos, Linha do Tempo, Personagens,
 * Estúdio Visual, IA e Pesquisa Unificada exatamente no mesmo formato visual
 * de Bíblia, Comentário e Dicionário:
 *   - Caixa 1 (`.ed-nav-cluster` — 196px): seletor principal / escopo (sempre visível)
 *   - Caixa 2 (`.ms-top-spinner` — até 320px): filtros / opções secundárias (oculta se não houver)
 *   - Ações compactas opcionais (`#workspace-top-actions`, ex.: lupa de busca)
 */

let initialized = false;
let activeOwner = '';

const handlers = {
  onPrimaryClick: null,
  onPrevClick: null,
  onNextClick: null,
  onSecondaryClick: null
};

function ensureBridgeStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ws-topbar-bridge-styles')) return;
  const st = document.createElement('style');
  st.id = 'ws-topbar-bridge-styles';
  st.textContent = `
    html[data-theme] body #app-shell #topbar.ms-topbar #strip-workspace .hidden {
      display: none !important;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #ws-top-box1 .ms-ref-btn {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 5px !important;
      overflow: hidden !important;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #ws-top-box1 .ms-ref-btn > span {
      display: block !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
      max-width: 100% !important;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #ws-top-box1 .ms-ref-btn.is-caret::after {
      content: '▾';
      font-size: 11px;
      opacity: 0.72;
      flex-shrink: 0;
      margin-left: 2px;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #ws-top-box1 .ms-ref-btn.is-passive {
      cursor: default !important;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #ws-top-box1.is-active,
    html[data-theme] body #app-shell #topbar.ms-topbar #btn-ws-top-secondary.is-active {
      border-color: var(--accent) !important;
      background: var(--accent-soft) !important;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #btn-ws-top-secondary.has-dot::before {
      content: '';
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--accent);
      margin-right: 7px;
      flex-shrink: 0;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar #workspace-top-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar .ws-top-icon-btn {
      width: 38px;
      height: 38px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      flex-shrink: 0;
    }
    html[data-theme] body #app-shell #topbar.ms-topbar .ws-top-icon-btn.is-active {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--accent);
    }
  `;
  document.head.appendChild(st);
}

function getElements() {
  return {
    box1: document.getElementById('ws-top-box1'),
    prevBtn: document.getElementById('btn-ws-top-prev'),
    primaryBtn: document.getElementById('btn-ws-top-primary'),
    primaryLabel: document.getElementById('label-active-workspace'),
    nextBtn: document.getElementById('btn-ws-top-next'),
    secondaryBtn: document.getElementById('btn-ws-top-secondary'),
    secondaryLabel: document.getElementById('label-active-workspace-sub'),
    actionsBox: document.getElementById('workspace-top-actions')
  };
}

function setVisibility(el, visible) {
  if (!el) return;
  if (visible) {
    el.classList.remove('hidden');
    el.style.removeProperty('display');
  } else {
    el.classList.add('hidden');
    el.style.setProperty('display', 'none', 'important');
  }
}

export function initWorkspaceTopbarBridge() {
  ensureBridgeStyles();
  if (initialized) return;
  initialized = true;

  const els = getElements();
  els.primaryBtn?.addEventListener('click', (ev) => {
    if (typeof handlers.onPrimaryClick === 'function') {
      handlers.onPrimaryClick(ev);
    }
  });
  els.prevBtn?.addEventListener('click', (ev) => {
    if (typeof handlers.onPrevClick === 'function') {
      handlers.onPrevClick(ev);
    }
  });
  els.nextBtn?.addEventListener('click', (ev) => {
    if (typeof handlers.onNextClick === 'function') {
      handlers.onNextClick(ev);
    }
  });
  els.secondaryBtn?.addEventListener('click', (ev) => {
    if (typeof handlers.onSecondaryClick === 'function') {
      handlers.onSecondaryClick(ev);
    }
  });
}

/**
 * Configura as caixas 1 e 2 (e botões compactos opcionais) da barra superior para um workspace.
 * Se `secondaryLabel` for vazio, apenas a Caixa 1 é exibida.
 */
export function setWorkspaceTopbarConfig(workspaceId, {
  primaryLabel = 'Recurso',
  primaryTitle = '',
  primaryHasCaret = false,
  primaryActive = false,
  onPrimaryClick = null,
  showPrevNext = false,
  prevDisabled = false,
  nextDisabled = false,
  onPrevClick = null,
  onNextClick = null,
  secondaryLabel = '',
  secondaryTitle = '',
  secondaryActive = false,
  secondaryHasDot = false,
  onSecondaryClick = null,
  extraButtons = []
} = {}) {
  initWorkspaceTopbarBridge();
  activeOwner = String(workspaceId || '');

  const els = getElements();
  if (els.primaryLabel) {
    els.primaryLabel.textContent = String(primaryLabel || 'Recurso');
  }
  if (els.primaryBtn) {
    const clickable = typeof onPrimaryClick === 'function';
    els.primaryBtn.title = primaryTitle || String(primaryLabel || '');
    els.primaryBtn.classList.toggle('is-caret', Boolean(primaryHasCaret && !showPrevNext));
    els.primaryBtn.classList.toggle('is-passive', !clickable);
  }
  els.box1?.classList.toggle('is-active', Boolean(primaryActive));

  setVisibility(els.prevBtn, Boolean(showPrevNext));
  setVisibility(els.nextBtn, Boolean(showPrevNext));
  if (els.prevBtn) els.prevBtn.disabled = Boolean(prevDisabled);
  if (els.nextBtn) els.nextBtn.disabled = Boolean(nextDisabled);

  const hasSecondary = Boolean(String(secondaryLabel || '').trim());
  setVisibility(els.secondaryBtn, hasSecondary);
  if (els.secondaryLabel) {
    els.secondaryLabel.textContent = hasSecondary ? String(secondaryLabel) : '';
  }
  if (els.secondaryBtn) {
    els.secondaryBtn.title = secondaryTitle || String(secondaryLabel || '');
    els.secondaryBtn.classList.toggle('is-active', Boolean(secondaryActive));
    els.secondaryBtn.classList.toggle('has-dot', Boolean(secondaryHasDot));
  }

  handlers.onPrimaryClick = typeof onPrimaryClick === 'function' ? onPrimaryClick : null;
  handlers.onPrevClick = typeof onPrevClick === 'function' ? onPrevClick : null;
  handlers.onNextClick = typeof onNextClick === 'function' ? onNextClick : null;
  handlers.onSecondaryClick = typeof onSecondaryClick === 'function' ? onSecondaryClick : null;

  if (els.actionsBox) {
    els.actionsBox.innerHTML = '';
    const btns = Array.isArray(extraButtons) ? extraButtons.filter(Boolean) : [];
    setVisibility(els.actionsBox, btns.length > 0);
    for (const cfg of btns) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ws-top-icon-btn${cfg.active ? ' is-active' : ''}`;
      if (cfg.id) b.id = cfg.id;
      b.title = cfg.title || '';
      b.setAttribute('aria-label', cfg.title || 'Ação');
      b.innerHTML = cfg.iconHtml || '';
      if (typeof cfg.onClick === 'function') {
        b.addEventListener('click', cfg.onClick);
      }
      els.actionsBox.appendChild(b);
    }
  }
}

/**
 * Garante que qualquer recurso docked sem configuração customizada exiba pelo menos a Caixa 1
 * padronizada (e oculte a Caixa 2), sem sobrescrever se o próprio recurso já assumiu o controle.
 */
export function ensureWorkspaceTopbarDefault(workspaceId, label = 'Recurso') {
  initWorkspaceTopbarBridge();
  const ws = String(workspaceId || '');
  if (activeOwner === ws) return;
  setWorkspaceTopbarConfig(ws, {
    primaryLabel: label,
    primaryTitle: label,
    primaryHasCaret: false,
    showPrevNext: false,
    secondaryLabel: '',
    extraButtons: []
  });
  activeOwner = '';
}

export function clearWorkspaceTopbarOwner(workspaceId) {
  if (!workspaceId || activeOwner === String(workspaceId)) {
    activeOwner = '';
    handlers.onPrimaryClick = null;
    handlers.onPrevClick = null;
    handlers.onNextClick = null;
    handlers.onSecondaryClick = null;
  }
}

export function getWorkspaceTopbarAnchorTop() {
  const topbar = document.getElementById('topbar');
  const rect = topbar ? topbar.getBoundingClientRect() : null;
  return Math.max(54, Math.round(rect ? rect.bottom + 4 : 60));
}

// FIM workspace-topbar-bridge.js
