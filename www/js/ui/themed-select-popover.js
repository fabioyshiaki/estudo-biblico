import { claimMenu, markMenuPanelNested, registerMenuCloser } from './menu-coordinator.js';

const STYLE_ID = 'themed-select-popover-styles';
const BACKDROP_ID = 'themed-select-backdrop';

const POPOVER_CSS = `
.tsp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  background: transparent;
  touch-action: none;
  -webkit-tap-highlight-color: transparent;
}

.tsp-menu {
  position: fixed;
  z-index: 2147483001;
  display: flex;
  flex-direction: column;
  min-width: 176px;
  max-width: min(360px, calc(100vw - 16px));
  max-height: min(62vh, 460px);
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 5px 0;
  border-radius: 12px;
  background: var(--ms-dropdown-bg, var(--bg-elevated, var(--bg-surface, #ffffff)));
  color: var(--text-main, #1f2328);
  border: 1px solid var(--ms-dropdown-border, var(--border, rgba(0, 0, 0, 0.14)));
  box-shadow: var(--shadow, 0 12px 32px rgba(0, 0, 0, 0.18));
  font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
  animation: tspFadeIn 0.11s ease-out;
}

@keyframes tspFadeIn {
  from {
    opacity: 0;
    transform: translateY(-3px) scale(0.985);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.tsp-group-label {
  flex: 0 0 auto;
  padding: 7px 14px 5px;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted, #655e53);
  background: var(--bg-subtle, rgba(128, 128, 128, 0.08));
  border-top: 1px solid var(--ms-dropdown-sep, var(--border, rgba(0, 0, 0, 0.08)));
  border-bottom: 1px solid var(--ms-dropdown-sep, var(--border, rgba(0, 0, 0, 0.08)));
  user-select: none;
}

.tsp-group-label:first-child {
  border-top: 0;
}

.tsp-option {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 42px;
  height: auto;
  padding: 9px 14px;
  border: 0;
  border-bottom: 1px solid var(--ms-dropdown-sep, var(--border, rgba(0, 0, 0, 0.06)));
  background: transparent;
  color: var(--text-main, #1f2328);
  font-family: inherit;
  font-size: 14px;
  font-weight: 450;
  line-height: 1.32;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
  transition: background-color 0.1s ease, color 0.1s ease;
  -webkit-tap-highlight-color: transparent;
}

.tsp-option:last-child {
  border-bottom: 0;
}

.tsp-option:hover,
.tsp-option:focus-visible,
.tsp-option.is-focused {
  outline: none;
  background: var(--ms-dropdown-hover, var(--accent-soft, rgba(39, 76, 119, 0.09)));
}

.tsp-option:active {
  background: var(--accent-soft, rgba(39, 76, 119, 0.14));
}

.tsp-option.is-selected {
  background: var(--accent-soft, rgba(39, 76, 119, 0.11));
  color: var(--accent, #274c77);
  font-weight: 600;
}

.tsp-option.is-in-group {
  padding-left: 20px;
}

.tsp-option:disabled {
  opacity: 0.42;
  cursor: default;
  pointer-events: none;
}

.tsp-option-text {
  flex: 1 1 auto;
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  overflow-wrap: break-word;
}

.tsp-option-check {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  color: var(--accent, #274c77);
}

.tsp-empty {
  flex: 0 0 auto;
  padding: 12px 14px;
  font-size: 13.5px;
  color: var(--text-muted, #655e53);
  text-align: center;
}

select.is-themed-select-open {
  border-color: var(--accent, #274c77) !important;
}
`;

let initialized = false;
let activeState = null; // { selectEl, backdropEl, menuEl, optionButtons, focusedIdx }
let pointerGesture = null; // { selectEl, x, y, moved, ts }

function ensureStyles() {
  if (typeof document === 'undefined') return;
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  if (style.textContent !== POPOVER_CSS) {
    style.textContent = POPOVER_CSS;
  }
}

function isEligibleSelect(el) {
  if (!el || el.tagName !== 'SELECT') return false;
  if (el.disabled || el.multiple) return false;
  if (Number(el.size) > 1) return false;
  if (el.getAttribute('data-native-select') === '1') return false;
  return true;
}

function findEligibleSelectFromEvent(ev) {
  const target = ev && ev.target;
  if (!target || typeof target.closest !== 'function') return null;
  const sel = target.closest('select');
  return isEligibleSelect(sel) ? sel : null;
}

function positionMenu(menuEl, selectEl) {
  if (!menuEl || !selectEl) return;
  const rect = selectEl.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 360;
  const vh = window.innerHeight || document.documentElement.clientHeight || 640;
  const margin = 8;

  const minW = Math.max(176, Math.round(rect.width));
  const maxW = Math.max(176, Math.min(360, vw - margin * 2));
  menuEl.style.minWidth = `${Math.min(minW, maxW)}px`;
  menuEl.style.maxWidth = `${maxW}px`;

  const spaceBelow = vh - rect.bottom - margin - 6;
  const spaceAbove = rect.top - margin - 6;
  const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
  const availableH = Math.max(120, Math.min(Math.round(vh * 0.62), 460, Math.floor(openAbove ? spaceAbove : spaceBelow)));
  menuEl.style.maxHeight = `${availableH}px`;

  // Mede após aplicar largura e maxHeight
  const menuRect = menuEl.getBoundingClientRect();
  const actualW = Math.min(maxW, Math.max(minW, menuRect.width || minW));
  const actualH = Math.min(availableH, menuRect.height || availableH);

  // Alinhamento horizontal: prefere alinhar pela esquerda do select, ou pela direita se encostar na borda
  let left = rect.left;
  if (left + actualW > vw - margin) {
    left = rect.right - actualW;
  }
  left = Math.max(margin, Math.min(left, vw - actualW - margin));

  let top;
  if (openAbove) {
    top = Math.max(margin, rect.top - actualH - 4);
  } else {
    top = Math.min(vh - actualH - margin, rect.bottom + 4);
  }
  top = Math.max(margin, top);

  menuEl.style.left = `${Math.round(left)}px`;
  menuEl.style.top = `${Math.round(top)}px`;
}

export function isThemedSelectPopoverOpen() {
  return Boolean(activeState && activeState.backdropEl && activeState.backdropEl.isConnected);
}

export function closeThemedSelectPopover({ restoreFocus = false } = {}) {
  if (!activeState) return;
  const { selectEl, backdropEl } = activeState;
  activeState = null;

  if (selectEl) {
    selectEl.classList.remove('is-themed-select-open');
    if (restoreFocus && selectEl.isConnected) {
      try {
        selectEl.focus({ preventScroll: true });
      } catch (_) {}
    }
  }
  if (backdropEl && backdropEl.isConnected) {
    backdropEl.remove();
  }
}

registerMenuCloser('themed-select', () => closeThemedSelectPopover(),
  () => (activeState ? activeState.backdropEl : null));

function selectOptionAndClose(selectEl, optionEl) {
  if (!selectEl || !optionEl || optionEl.disabled) {
    closeThemedSelectPopover();
    return;
  }

  const prevIndex = selectEl.selectedIndex;
  const prevValue = selectEl.value;
  const nextIndex = optionEl.index;

  closeThemedSelectPopover();

  if (nextIndex !== prevIndex || optionEl.value !== prevValue) {
    selectEl.selectedIndex = nextIndex;
    try {
      selectEl.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {}
    try {
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) {}
  }
}

function focusOptionAt(idx) {
  if (!activeState || !activeState.optionButtons.length) return;
  const btns = activeState.optionButtons;
  const clamped = Math.max(0, Math.min(idx, btns.length - 1));
  activeState.focusedIdx = clamped;
  btns.forEach((btn, i) => {
    btn.classList.toggle('is-focused', i === clamped);
  });
  const target = btns[clamped];
  if (target) {
    try {
      target.scrollIntoView({ block: 'nearest' });
    } catch (_) {}
  }
}

function moveFocusBy(delta) {
  if (!activeState || !activeState.optionButtons.length) return;
  const btns = activeState.optionButtons;
  let next = activeState.focusedIdx;
  for (let step = 0; step < btns.length; step++) {
    next = (next + delta + btns.length) % btns.length;
    if (!btns[next].disabled) {
      focusOptionAt(next);
      return;
    }
  }
}

export function openThemedSelectPopover(selectEl) {
  if (!isEligibleSelect(selectEl) || !selectEl.isConnected) return;

  // Toggle se o mesmo select já estiver aberto
  if (activeState && activeState.selectEl === selectEl) {
    closeThemedSelectPopover();
    return;
  }

  closeThemedSelectPopover();
  claimMenu('themed-select', selectEl);
  ensureStyles();

  const backdropEl = document.createElement('div');
  backdropEl.id = BACKDROP_ID;
  backdropEl.className = 'tsp-backdrop';
  backdropEl.setAttribute('data-bref-skip', '1');
  backdropEl.setAttribute('data-swipe-ignore', '1');

  const menuEl = document.createElement('div');
  menuEl.className = 'tsp-menu';
  menuEl.setAttribute('role', 'listbox');
  const labelText = selectEl.getAttribute('aria-label') || selectEl.getAttribute('title') || 'Opções';
  menuEl.setAttribute('aria-label', labelText);

  const optionButtons = [];
  let selectedBtn = null;

  const appendOptionButton = (optEl, inGroup) => {
    if (!optEl || optEl.hidden) return;
    const isSelected = optEl.index === selectEl.selectedIndex;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tsp-option'
      + (isSelected ? ' is-selected' : '')
      + (inGroup ? ' is-in-group' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    if (optEl.disabled || (optEl.parentElement && optEl.parentElement.tagName === 'OPTGROUP' && optEl.parentElement.disabled)) {
      btn.disabled = true;
    }

    const txtSpan = document.createElement('span');
    txtSpan.className = 'tsp-option-text';
    txtSpan.textContent = optEl.textContent || optEl.label || '';
    btn.appendChild(txtSpan);

    if (isSelected) {
      const checkSpan = document.createElement('span');
      checkSpan.className = 'tsp-option-check';
      checkSpan.setAttribute('aria-hidden', 'true');
      checkSpan.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<path d="M20 6 9 17l-5-5"></path>' +
        '</svg>';
      btn.appendChild(checkSpan);
      selectedBtn = btn;
    }

    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      selectOptionAndClose(selectEl, optEl);
    });

    optionButtons.push(btn);
    menuEl.appendChild(btn);
  };

  for (const child of Array.from(selectEl.children)) {
    if (child.tagName === 'OPTGROUP') {
      if (child.hidden) continue;
      if (child.label) {
        const grp = document.createElement('div');
        grp.className = 'tsp-group-label';
        grp.textContent = child.label;
        menuEl.appendChild(grp);
      }
      for (const opt of Array.from(child.children)) {
        if (opt.tagName === 'OPTION') {
          appendOptionButton(opt, true);
        }
      }
    } else if (child.tagName === 'OPTION') {
      appendOptionButton(child, false);
    }
  }

  if (!optionButtons.length) {
    const empty = document.createElement('div');
    empty.className = 'tsp-empty';
    empty.textContent = 'Nenhuma opção disponível';
    menuEl.appendChild(empty);
  }

  // Isola completamente os eventos para não fechar modais ou gavetas por trás
  const stopOnly = (ev) => {
    ev.stopPropagation();
  };
  menuEl.addEventListener('pointerdown', stopOnly);
  menuEl.addEventListener('mousedown', stopOnly);
  menuEl.addEventListener('click', stopOnly);

  backdropEl.addEventListener('pointerdown', (ev) => {
    if (ev.target === backdropEl) {
      ev.stopPropagation();
    }
  });
  backdropEl.addEventListener('mousedown', (ev) => {
    if (ev.target === backdropEl) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  });
  backdropEl.addEventListener('click', (ev) => {
    if (ev.target === backdropEl) {
      ev.preventDefault();
      ev.stopPropagation();
      closeThemedSelectPopover();
    }
  });

  backdropEl.appendChild(menuEl);
  markMenuPanelNested(menuEl, selectEl);
  document.body.appendChild(backdropEl);
  selectEl.classList.add('is-themed-select-open');

  const initialFocusIdx = selectedBtn ? optionButtons.indexOf(selectedBtn) : 0;
  activeState = {
    selectEl,
    backdropEl,
    menuEl,
    optionButtons,
    focusedIdx: Math.max(0, initialFocusIdx)
  };

  positionMenu(menuEl, selectEl);

  if (selectedBtn) {
    window.requestAnimationFrame(() => {
      if (!menuEl.isConnected || !selectedBtn.isConnected) return;
      const targetTop = selectedBtn.offsetTop - (menuEl.clientHeight / 2) + (selectedBtn.offsetHeight / 2);
      menuEl.scrollTop = Math.max(0, Math.round(targetTop));
    });
  }
}

export function initThemedSelectPopover() {
  if (typeof document === 'undefined' || initialized) return;
  initialized = true;
  ensureStyles();

  // Rastreia gestos de toque para não abrir o menu quando o usuário estiver rolando a tela
  document.addEventListener(
    'pointerdown',
    (ev) => {
      const sel = findEligibleSelectFromEvent(ev);
      if (!sel) {
        pointerGesture = null;
        return;
      }
      pointerGesture = {
        selectEl: sel,
        x: ev.clientX,
        y: ev.clientY,
        moved: false,
        ts: Date.now()
      };
    },
    true
  );

  document.addEventListener(
    'pointermove',
    (ev) => {
      if (!pointerGesture || pointerGesture.moved) return;
      const dx = Math.abs(ev.clientX - pointerGesture.x);
      const dy = Math.abs(ev.clientY - pointerGesture.y);
      if (dx > 10 || dy > 10) {
        pointerGesture.moved = true;
      }
    },
    true
  );

  // Bloqueia o popup nativo preto do Android WebView antes de abrir
  document.addEventListener(
    'mousedown',
    (ev) => {
      if (ev.button !== 0) return;
      const sel = findEligibleSelectFromEvent(ev);
      if (!sel) return;
      ev.preventDefault();
    },
    true
  );

  document.addEventListener(
    'click',
    (ev) => {
      const sel = findEligibleSelectFromEvent(ev);
      if (!sel) return;

      const wasDragged = Boolean(
        pointerGesture &&
        pointerGesture.selectEl === sel &&
        pointerGesture.moved &&
        Date.now() - pointerGesture.ts < 800
      );
      pointerGesture = null;

      ev.preventDefault();
      ev.stopPropagation();

      if (wasDragged) return;
      openThemedSelectPopover(sel);
    },
    true
  );

  document.addEventListener(
    'keydown',
    (ev) => {
      if (isThemedSelectPopoverOpen()) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          closeThemedSelectPopover({ restoreFocus: true });
          return;
        }
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          ev.stopPropagation();
          moveFocusBy(1);
          return;
        }
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          ev.stopPropagation();
          moveFocusBy(-1);
          return;
        }
        if (ev.key === 'Enter' || ev.key === ' ') {
          const btn = activeState && activeState.optionButtons[activeState.focusedIdx];
          if (btn && !btn.disabled) {
            ev.preventDefault();
            ev.stopPropagation();
            btn.click();
          }
          return;
        }
        if (ev.key === 'Tab') {
          closeThemedSelectPopover();
        }
        return;
      }

      const sel = findEligibleSelectFromEvent(ev);
      if (!sel) return;
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        ev.stopPropagation();
        openThemedSelectPopover(sel);
      }
    },
    true
  );

  window.addEventListener('resize', () => {
    if (isThemedSelectPopoverOpen()) {
      closeThemedSelectPopover();
    }
  });
}

// FIM themed-select-popover.js
