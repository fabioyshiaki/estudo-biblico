/**
 * Motor compartilhado de navegação por gesto horizontal (deslizar o dedo).
 * - Direita -> Esquerda (dx negativo): próxima página / capítulo / seção / verbete.
 * - Esquerda -> Direita (dx positivo): página / capítulo / seção / verbete anterior.
 * - Ignora toques com caneta (stylus), multi-toque, seleção de texto ativa,
 *   campos editáveis e contêineres com rolagem horizontal própria.
 */

function isInsideEditableOrIgnored(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest(
      'input, textarea, select, option, [contenteditable="true"], [data-swipe-ignore="1"], .ms-popover-panel, .ms-bottom-sheet'
    )
  );
}

function isInsideHorizontalScroller(target, stopEl) {
  let el = target && target.nodeType === 1 ? target : (target && target.parentElement);
  while (el && el !== stopEl && el !== document.body) {
    try {
      if (el.scrollWidth > el.clientWidth + 8) {
        const st = window.getComputedStyle(el);
        const ovX = st ? st.overflowX : '';
        if (ovX === 'auto' || ovX === 'scroll') {
          return true;
        }
      }
    } catch (err) {
      // ignora erro de leitura de estilo
    }
    el = el.parentElement;
  }
  return false;
}

function hasActiveTextSelection() {
  try {
    const sel = window.getSelection ? window.getSelection() : null;
    return Boolean(sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0);
  } catch (err) {
    return false;
  }
}

export function attachHorizontalSwipeNavigation(element, {
  onNext = null,
  onPrev = null,
  shouldIgnore = null,
  minDistance = 68,
  maxVerticalRatio = 0.6,
  maxDurationMs = 700,
  cooldownMs = 280
} = {}) {
  if (!element) {
    return { destroy() {} };
  }

  let tracking = false;
  let cancelled = false;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let lastTriggerAt = 0;
  let lastPointerWasPen = false;

  const onPointerDown = (ev) => {
    lastPointerWasPen = ev && ev.pointerType === 'pen';
  };

  const onTouchStart = (ev) => {
    tracking = false;
    cancelled = false;

    if (lastPointerWasPen) return;
    if (!ev.touches || ev.touches.length !== 1) return;
    if (typeof shouldIgnore === 'function' && shouldIgnore(ev)) return;
    if (isInsideEditableOrIgnored(ev.target)) return;
    if (isInsideHorizontalScroller(ev.target, element)) return;
    if (hasActiveTextSelection()) return;

    const touch = ev.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    startTime = Date.now();
    tracking = true;
  };

  const onTouchMove = (ev) => {
    if (!tracking || cancelled) return;
    if (!ev.touches || ev.touches.length !== 1) {
      cancelled = true;
      tracking = false;
      return;
    }
    const touch = ev.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.abs(dy) > 26 && Math.abs(dy) > Math.abs(dx) * 1.15) {
      cancelled = true;
      tracking = false;
    }
  };

  const onTouchCancel = () => {
    tracking = false;
    cancelled = true;
  };

  const onTouchEnd = (ev) => {
    if (!tracking || cancelled) {
      tracking = false;
      return;
    }
    tracking = false;

    if (lastPointerWasPen) return;
    if (typeof shouldIgnore === 'function' && shouldIgnore(ev)) return;
    if (hasActiveTextSelection()) return;

    const touch = ev.changedTouches && ev.changedTouches[0];
    if (!touch) return;

    const now = Date.now();
    if (now - startTime > maxDurationMs) return;
    if (now - lastTriggerAt < cooldownMs) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX < minDistance) return;
    if (absY > absX * maxVerticalRatio) return;

    lastTriggerAt = now;
    if (dx < 0) {
      // Direita -> Esquerda: próxima página
      if (typeof onNext === 'function') onNext();
    } else if (dx > 0) {
      // Esquerda -> Direita: página anterior
      if (typeof onPrev === 'function') onPrev();
    }
  };

  element.addEventListener('pointerdown', onPointerDown, { passive: true });
  element.addEventListener('touchstart', onTouchStart, { passive: true });
  element.addEventListener('touchmove', onTouchMove, { passive: true });
  element.addEventListener('touchcancel', onTouchCancel, { passive: true });
  element.addEventListener('touchend', onTouchEnd, { passive: true });

  return {
    destroy() {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('touchcancel', onTouchCancel);
      element.removeEventListener('touchend', onTouchEnd);
    }
  };
}

// FIM swipe-gestures.js
