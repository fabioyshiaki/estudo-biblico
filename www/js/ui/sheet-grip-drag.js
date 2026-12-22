/**
 * Arrastar pela alça (risquinho no topo) para fechar/recolher a folha,
 * a pedido de Fabio (16/12/2026 na folha dos três pontos; reforçado
 * em 21/12/2026: "possa segurar aqui e com gesto para baixo fechar").
 *
 * O gesto só começa na alça: a rolagem interna da folha e os controles
 * do corpo não são afetados. Toque simples na alça continua valendo
 * pelo clique de quem chama (este ajudante só suprime o clique que
 * encerra um arrasto de verdade, para não fechar/reabrir em seguida).
 *
 * Uso:
 *   attachGripDrag({
 *     gripEl,            // a alça
 *     moveEl,            // o que acompanha o dedo (a folha)
 *     onDragDown,        // soltou puxando para baixo o bastante
 *     onDragUp,          // opcional: soltou puxando para cima
 *     animateOut: true,  // desce até sair antes de chamar onDragDown
 *     isClosed           // opcional: () => true ignora o gesto
 *   });
 */
export function attachGripDrag({
  gripEl,
  moveEl,
  onDragDown,
  onDragUp = null,
  animateOut = false,
  isClosed = null
} = {}) {
  if (!gripEl || !moveEl || typeof onDragDown !== 'function') return () => {};
  let drag = null;
  let suppressClick = false;
  let settleTimer = 0;

  const reducedMotion = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const clearTransform = () => {
    moveEl.style.transition = '';
    moveEl.style.transform = '';
  };

  const settleBack = () => {
    if (reducedMotion()) {
      clearTransform();
      return;
    }
    moveEl.style.transition = 'transform 200ms ease-out';
    moveEl.style.transform = 'translateY(0px)';
    settleTimer = window.setTimeout(clearTransform, 210);
  };

  const endDrag = (ev) => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const dy = drag.dy;
    const heldStill = (ev.timeStamp || performance.now()) - drag.lastTime > 80;
    const velocity = heldStill ? 0 : drag.velocity;
    drag = null;
    try { gripEl.releasePointerCapture(ev.pointerId); } catch (err) { /* já liberado */ }
    if (Math.abs(dy) > 6) suppressClick = true;
    const pulledDown = dy > 56 || (dy > 16 && velocity > 0.35);
    const pulledUp = onDragUp && (dy < -56 || (dy < -16 && velocity < -0.35));
    if (pulledDown) {
      if (animateOut && !reducedMotion()) {
        moveEl.style.transition = 'transform 220ms ease-in';
        moveEl.style.transform = `translateY(${moveEl.offsetHeight || dy}px)`;
        settleTimer = window.setTimeout(() => {
          clearTransform();
          onDragDown();
        }, 230);
      } else {
        clearTransform();
        onDragDown();
      }
      return;
    }
    if (pulledUp) {
      clearTransform();
      onDragUp();
      return;
    }
    if (dy === 0) {
      clearTransform();
      return;
    }
    settleBack();
  };

  const onPointerDown = (ev) => {
    if (drag) return;
    if (typeof isClosed === 'function' && isClosed()) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    drag = {
      pointerId: ev.pointerId,
      startY: ev.clientY,
      lastY: ev.clientY,
      lastTime: ev.timeStamp || performance.now(),
      dy: 0,
      velocity: 0
    };
    try { gripEl.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura, segue no elemento */ }
    if (settleTimer) window.clearTimeout(settleTimer);
    moveEl.style.transition = 'none';
  };

  const onPointerMove = (ev) => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const now = ev.timeStamp || performance.now();
    const dt = now - drag.lastTime;
    if (dt > 0) {
      const instant = (ev.clientY - drag.lastY) / dt;
      drag.velocity = drag.velocity * 0.7 + instant * 0.3;
    }
    drag.lastY = ev.clientY;
    drag.lastTime = now;
    const raw = ev.clientY - drag.startY;
    drag.dy = onDragUp ? raw : Math.max(0, raw);
    moveEl.style.transform = `translateY(${drag.dy}px)`;
    if (Math.abs(drag.dy) > 6) ev.preventDefault();
  };

  // Registrado antes do clique de quem chama: no alvo, os ouvintes
  // rodam na ordem de registro, então suprimir aqui impede o clique
  // pós-arrasto de fechar/reabrir a folha.
  const onClickCapture = (ev) => {
    if (!suppressClick) return;
    suppressClick = false;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  };

  gripEl.addEventListener('click', onClickCapture, true);
  gripEl.addEventListener('pointerdown', onPointerDown);
  gripEl.addEventListener('pointermove', onPointerMove);
  gripEl.addEventListener('pointerup', endDrag);
  gripEl.addEventListener('pointercancel', endDrag);

  return () => {
    if (settleTimer) window.clearTimeout(settleTimer);
    gripEl.removeEventListener('click', onClickCapture, true);
    gripEl.removeEventListener('pointerdown', onPointerDown);
    gripEl.removeEventListener('pointermove', onPointerMove);
    gripEl.removeEventListener('pointerup', endDrag);
    gripEl.removeEventListener('pointercancel', endDrag);
  };
}
