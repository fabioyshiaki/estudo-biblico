/**
 * Controlador de gestos táteis para o leitor da Biblioteca (PDF e EPUB):
 * 1. Arrasto horizontal (1 dedo) para avançar/voltar página ou capítulo no modo paginado:
 *    - Ignora o gesto quando há texto selecionado (para nunca atrapalhar seleção/cópia).
 *    - Quando o PDF está com zoom horizontal maior que a tela, permite navegar apenas ao
 *      arrastar a partir da borda esquerda (voltar) ou direita (avançar).
 * 2. Pinça com 2 dedos (pinch-to-zoom):
 *    - Aproxima/afasta zoom no PDF ou tamanho da fonte no EPUB suavemente, bloqueando o
 *      zoom nativo do WebView apenas durante o gesto de 2 dedos.
 *    - Possui janela de proteção (cooldown) após soltar a pinça para não disparar troca
 *      acidental de página quando um dedo sai antes do outro.
 */

function getTouchDistance(t1, t2) {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function hasActiveTextSelection() {
  if (typeof window === 'undefined' || !window.getSelection) return false;
  try {
    const sel = window.getSelection();
    return Boolean(sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0);
  } catch (err) {
    return false;
  }
}

/**
 * Seleção de texto do PDF acabou de acontecer neste palco (toque longo +
 * arrastar, ver library-reader-pdf-layer.js): soltar o dedo não vira página,
 * mesmo se a seleção recolher no fim do arrasto.
 */
function hadRecentPdfSelection(stageEl) {
  if (!stageEl || typeof stageEl.getAttribute !== 'function') return false;
  const at = Number(stageEl.getAttribute('data-pdf-selection-at')) || 0;
  return at > 0 && (Date.now() - at) < 700;
}

function isInteractiveTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(target.closest('button, input, textarea, select, a, label, .lib-reader-drawer'));
}

export function attachLibraryReaderGestures(stageEl, {
  isSwipeEnabled = () => true,
  onSwipePrev = () => {},
  onSwipeNext = () => {},
  onPinchStart = null,
  onPinchMove = null,
  onPinchEnd = null
} = {}) {
  if (!stageEl) {
    return { destroy() {} };
  }

  const SWIPE_MIN_DX = 64;
  const SWIPE_MAX_DURATION_MS = 780;
  const SWIPE_AXIS_RATIO = 1.45;
  const EDGE_TOLERANCE_PX = 10;
  const PINCH_COOLDOWN_MS = 280;

  let swipeActive = false;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeStartTime = 0;
  let swipeStartScrollLeft = 0;
  let swipeHasHorizOverflow = false;
  let swipeAtLeftEdge = true;
  let swipeAtRightEdge = true;

  let pinchActive = false;
  let pinchStartDist = 0;
  let pinchLastScale = 1;
  let pinchEndedAt = 0;

  function resetSwipe() {
    swipeActive = false;
  }

  function onTouchStart(ev) {
    const touches = ev.touches;
    if (!touches || touches.length === 0) return;

    // 2 dedos: inicia pinça de zoom
    if (touches.length === 2) {
      resetSwipe();
      const dist = getTouchDistance(touches[0], touches[1]);
      if (dist >= 16) {
        pinchActive = true;
        pinchStartDist = dist;
        pinchLastScale = 1;
        if (typeof onPinchStart === 'function') {
          try { onPinchStart(); } catch (err) { /* noop */ }
        }
      }
      return;
    }

    if (touches.length > 2) {
      resetSwipe();
      return;
    }

    // 1 dedo: prepara possível arrasto horizontal
    if (pinchActive || (Date.now() - pinchEndedAt) < PINCH_COOLDOWN_MS) {
      resetSwipe();
      return;
    }
    if (!isSwipeEnabled() || hasActiveTextSelection() || isInteractiveTarget(ev.target)) {
      resetSwipe();
      return;
    }

    const t = touches[0];
    swipeActive = true;
    swipeStartX = t.clientX;
    swipeStartY = t.clientY;
    swipeStartTime = Date.now();
    swipeStartScrollLeft = stageEl.scrollLeft || 0;
    const maxScrollLeft = Math.max(0, (stageEl.scrollWidth || 0) - (stageEl.clientWidth || 0));
    swipeHasHorizOverflow = maxScrollLeft > EDGE_TOLERANCE_PX;
    swipeAtLeftEdge = swipeStartScrollLeft <= EDGE_TOLERANCE_PX;
    swipeAtRightEdge = swipeStartScrollLeft >= (maxScrollLeft - EDGE_TOLERANCE_PX);
  }

  function onTouchMove(ev) {
    const touches = ev.touches;
    if (!touches || touches.length === 0) return;

    if (pinchActive && touches.length === 2) {
      if (ev.cancelable) ev.preventDefault();
      const dist = getTouchDistance(touches[0], touches[1]);
      if (pinchStartDist > 0 && dist > 0) {
        const rawScale = dist / pinchStartDist;
        pinchLastScale = Math.max(0.45, Math.min(2.6, rawScale));
        if (typeof onPinchMove === 'function') {
          try { onPinchMove({ scale: pinchLastScale }); } catch (err) { /* noop */ }
        }
      }
      return;
    }

    if (swipeActive && touches.length === 1) {
      if (hasActiveTextSelection()) {
        resetSwipe();
        return;
      }
      const t = touches[0];
      const dx = t.clientX - swipeStartX;
      const dy = t.clientY - swipeStartY;
      // Se o movimento for claramente vertical, cancela a detecção de swipe para deixar a rolagem livre
      if (Math.abs(dy) > 26 && Math.abs(dy) > Math.abs(dx)) {
        resetSwipe();
      }
    }
  }

  function finishPinchIfNeeded(remainingTouches) {
    if (!pinchActive) return;
    if (remainingTouches >= 2) return;
    const finalScale = pinchLastScale;
    pinchActive = false;
    pinchStartDist = 0;
    pinchLastScale = 1;
    pinchEndedAt = Date.now();
    if (typeof onPinchEnd === 'function') {
      try {
        onPinchEnd({
          scale: finalScale,
          changed: Math.abs(finalScale - 1) >= 0.04
        });
      } catch (err) { /* noop */ }
    }
  }

  function onTouchEnd(ev) {
    const remaining = ev.touches ? ev.touches.length : 0;
    if (pinchActive) {
      finishPinchIfNeeded(remaining);
      resetSwipe();
      return;
    }

    if (!swipeActive || remaining > 0) {
      resetSwipe();
      return;
    }

    swipeActive = false;
    if (!isSwipeEnabled() || hasActiveTextSelection() || hadRecentPdfSelection(stageEl)) return;

    const changed = ev.changedTouches && ev.changedTouches[0];
    if (!changed) return;

    const dt = Date.now() - swipeStartTime;
    if (dt > SWIPE_MAX_DURATION_MS) return;

    const dx = changed.clientX - swipeStartX;
    const dy = changed.clientY - swipeStartY;
    if (Math.abs(dx) < SWIPE_MIN_DX) return;
    if (Math.abs(dx) < Math.abs(dy) * SWIPE_AXIS_RATIO) return;

    // Se houve rolagem horizontal real dentro da página com zoom, não troca de página
    if (swipeHasHorizOverflow) {
      const movedScroll = Math.abs((stageEl.scrollLeft || 0) - swipeStartScrollLeft);
      if (movedScroll > 14) return;
      if (dx > 0 && !swipeAtLeftEdge) return;
      if (dx < 0 && !swipeAtRightEdge) return;
    }

    if (dx < 0) {
      onSwipeNext();
    } else {
      onSwipePrev();
    }
  }

  function onTouchCancel() {
    finishPinchIfNeeded(0);
    resetSwipe();
  }

  stageEl.addEventListener('touchstart', onTouchStart, { passive: true });
  stageEl.addEventListener('touchmove', onTouchMove, { passive: false });
  stageEl.addEventListener('touchend', onTouchEnd, { passive: true });
  stageEl.addEventListener('touchcancel', onTouchCancel, { passive: true });

  return {
    destroy() {
      stageEl.removeEventListener('touchstart', onTouchStart);
      stageEl.removeEventListener('touchmove', onTouchMove);
      stageEl.removeEventListener('touchend', onTouchEnd);
      stageEl.removeEventListener('touchcancel', onTouchCancel);
    }
  };
}

// FIM library-reader-gestures.js
