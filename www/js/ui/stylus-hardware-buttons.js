/**
 * Controle unificado dos dois botões físicos da caneta stylus (Lenovo Legion Y700).
 * - Padrão: botão SECUNDÁRIO ('secondary' = BUTTON_STYLUS_SECONDARY / ev.buttons & 32 / ev.buttons & 4 / button 5),
 *   ignorando o botão primário ('primary' = BUTTON_STYLUS_PRIMARY / ev.buttons & 2) que disparava errado.
 * - Funciona estritamente no modo SEGURAR PARA APAGAR (hold-to-erase):
 *   enquanto o botão configurado estiver pressionado, isStylusEraserHeld(ev) retorna true;
 *   ao soltar o botão, retorna false imediatamente.
 * - Permite ao usuário alternar entre 'secondary' e 'primary' (ou detectar pressionando o botão físico)
 *   caso o firmware da caneta mapeie invertido, persistido em localStorage.
 */

const STORAGE_KEY = 'gobible_stylus_eraser_btn_v1';

export function getStylusEraserButtonPref() {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    if (v === 'primary' || v === 'secondary') return v;
  } catch (e) { /* padrão */ }
  return 'secondary';
}

export function setStylusEraserButtonPref(mode) {
  const safe = mode === 'primary' ? 'primary' : 'secondary';
  try { window.localStorage.setItem(STORAGE_KEY, safe); } catch (e) { /* noop */ }
  window.dispatchEvent(new CustomEvent('gobible:stylus-eraser-pref', { detail: { mode: safe } }));
  return safe;
}

/**
 * Retorna true ESTRITAMENTE enquanto o botão configurado para apagar estiver pressionado
 * (ou quando a ponta traseira física de borracha TOOL_TYPE_ERASER estiver encostada).
 */
export function isStylusEraserHeld(ev) {
  if (ev && ev.pointerType && ev.pointerType !== 'pen') return false;

  const pref = getStylusEraserButtonPref();
  const hw = (typeof window !== 'undefined' && window.__gobibleStylusHw) || null;
  // Usa o estado nativo do Android se recente (ou enquanto ativo) — mais confiável que WebView!
  if (hw && hw.tailEraser) return true;
  if (hw && (hw.primary || hw.secondary)) {
    return pref === 'secondary' ? Boolean(hw.secondary) : Boolean(hw.primary);
  }

  // Fallback PointerEvent da WebView (Chrome Android / desktop):
  if (!ev) return false;
  const btns = Number(ev.buttons) || 0;
  const btn = Number(ev.button);
  if (pref === 'secondary') {
    // Exclui explicitamente bit 2 (BUTTON_STYLUS_PRIMARY / clique direito)!
    return (btns & 32) !== 0 || (btns & 4) !== 0 || btn === 5 || btn === 1;
  }
  return (btns & 2) !== 0 || btn === 2;
}

/**
 * Ouve em tempo real alterações do botão físico da caneta (mesmo durante hover ou gesto)
 * e chama onChange(held: boolean). Retorna função cleanup().
 */
export function subscribeStylusEraserHold(onChange) {
  let lastHeld = false;
  const check = (ev) => {
    const next = isStylusEraserHeld(ev);
    if (next !== lastHeld) {
      lastHeld = next;
      onChange(next);
    }
  };
  const onHw = () => check(null);
  window.addEventListener('gobible:stylus-hw', onHw);
  window.addEventListener('gobible:stylus-eraser-pref', onHw);
  return () => {
    window.removeEventListener('gobible:stylus-hw', onHw);
    window.removeEventListener('gobible:stylus-eraser-pref', onHw);
  };
}

/**
 * Calibração em 1 toque: aguarda o próximo botão físico pressionado na caneta
 * e grava automaticamente como o botão de apagar. Retorna cancel().
 */
export function startStylusButtonDetect(onDetected) {
  let done = false;
  const finish = (detected) => {
    if (done) return;
    done = true;
    cleanup();
    setStylusEraserButtonPref(detected);
    onDetected(detected);
  };
  const onHw = (ev) => {
    const d = ev && ev.detail;
    if (!d) return;
    if (d.secondary) finish('secondary');
    else if (d.primary) finish('primary');
  };
  const onPtr = (ev) => {
    if (!ev || ev.pointerType !== 'pen') return;
    const btns = Number(ev.buttons) || 0;
    const btn = Number(ev.button);
    if ((btns & 32) !== 0 || (btns & 4) !== 0 || btn === 5 || btn === 1) finish('secondary');
    else if ((btns & 2) !== 0 || btn === 2) finish('primary');
  };
  window.addEventListener('gobible:stylus-hw', onHw);
  window.addEventListener('pointerdown', onPtr, true);
  window.addEventListener('pointermove', onPtr, true);
  const cleanup = () => {
    window.removeEventListener('gobible:stylus-hw', onHw);
    window.removeEventListener('pointerdown', onPtr, true);
    window.removeEventListener('pointermove', onPtr, true);
  };
  return cleanup;
}

/** Bloqueia menu de clique direito do Android quando o toque vem da caneta stylus. */
export function preventStylusContextMenu(el) {
  if (!el) return () => {};
  const handler = (ev) => {
    if (ev.pointerType === 'pen' || (window.__gobibleStylusHw && (window.__gobibleStylusHw.primary || window.__gobibleStylusHw.secondary))) {
      ev.preventDefault();
    }
  };
  el.addEventListener('contextmenu', handler);
  return () => el.removeEventListener('contextmenu', handler);
}
