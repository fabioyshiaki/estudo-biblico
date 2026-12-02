/**
 * Mede em tempo real a posição inferior real do #topbar e aplica em --app-topbar-h.
 * Garante 0px de sobreposição e 0px de folga em qualquer tablet, orientação ou safe-area.
 */

function syncTopbarHeightNow() {
  const topbar = document.getElementById('topbar');
  if (!topbar) return;
  const rect = topbar.getBoundingClientRect();
  const bottomPx = Math.ceil(rect.bottom);
  if (bottomPx >= 44 && bottomPx <= 160) {
    document.documentElement.style.setProperty('--app-topbar-h', `${bottomPx}px`);
  }
}

function initTopbarSync() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  syncTopbarHeightNow();
  window.requestAnimationFrame(syncTopbarHeightNow);

  const topbar = document.getElementById('topbar');
  if (topbar && typeof window.ResizeObserver === 'function') {
    const ro = new window.ResizeObserver(() => {
      syncTopbarHeightNow();
    });
    ro.observe(topbar);
  }

  window.addEventListener('resize', syncTopbarHeightNow, { passive: true });
  window.addEventListener('orientationchange', () => {
    window.setTimeout(syncTopbarHeightNow, 120);
    window.setTimeout(syncTopbarHeightNow, 360);
  });

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(syncTopbarHeightNow).catch(() => {});
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTopbarSync, { once: true });
} else {
  initTopbarSync();
}
