/**
 * Modo celular (Fabio, 21/12/2026 — Samsung A55).
 *
 * Reconhecimento imediato e sozinho pelo MENOR lado da tela física em
 * pixels CSS: celular fica abaixo de 600px no menor lado (A55 ≈360px)
 * em retrato e em paisagem; o tablet (Y700 ≈800px) nunca entra, nem
 * com a tela dividida — painel estreito do tablet não é celular.
 * A classe `gb-phone` no <html> liga a camada separada
 * `www/css/phone-mode.css`; sem a classe, nenhuma regra dela casa e
 * o tablet fica exatamente como estava. A detecção inicial roda
 * inline no index.html (antes da pintura, sem piscar); este módulo
 * mantém a classe ao girar/redimensionar e expõe o estado.
 */

export const PHONE_MAX_SMALLEST_SIDE = 600;

export function smallestScreenSide(win = window) {
  const screenW = Number(win.screen && win.screen.width) || 0;
  const screenH = Number(win.screen && win.screen.height) || 0;
  if (screenW > 0 && screenH > 0) return Math.min(screenW, screenH);
  return Math.min(Number(win.innerWidth) || 0, Number(win.innerHeight) || 0);
}

export function isPhoneMode(win = window) {
  const side = smallestScreenSide(win);
  return side > 0 && side < PHONE_MAX_SMALLEST_SIDE;
}

let initialized = false;

export function initPhoneMode() {
  if (initialized || typeof window === 'undefined') return isPhoneMode();
  initialized = true;
  const apply = () => {
    const phone = isPhoneMode();
    const root = document.documentElement;
    const changed = root.classList.contains('gb-phone') !== phone;
    root.classList.toggle('gb-phone', phone);
    root.dataset.gbDevice = phone ? 'celular' : 'tablet';
    if (changed) {
      window.dispatchEvent(new CustomEvent('gb:device-mode', { detail: { phone } }));
    }
    return phone;
  };
  apply();
  window.addEventListener('resize', apply, { passive: true });
  window.addEventListener('orientationchange', apply, { passive: true });
  if (window.screen && window.screen.orientation
      && typeof window.screen.orientation.addEventListener === 'function') {
    window.screen.orientation.addEventListener('change', apply);
  }
  return isPhoneMode();
}
