/**
 * Núcleo do motor de Mapas (lote A25c): carga do Leaflet (com reserva
 * local) e formatações do visualizador, extraídos de
 * map-viewer-modal.js com corpos idênticos. O controlador do motor
 * (camadas, Google, sobreposições) entra neste mesmo módulo no
 * sublote seguinte, pelo objeto host do modal.
 * Entrada: —. Saída: promessa do Leaflet pronto. Erro: rejeita com
 * mensagem em pt-BR tratada pelo modal, como antes.
 */

export const LEAFLET_FALLBACK_CSS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';

export const LEAFLET_FALLBACK_JS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function stripHtmlToPlainText(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  if (typeof document !== 'undefined') {
    const tmp = document.createElement('div');
    tmp.innerHTML = input;
    return (tmp.textContent || tmp.innerText || '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatCleanOverlayAttribution(raw) {
  const plain = stripHtmlToPlainText(raw);
  if (!plain) return '';
  return plain
    .replace(/^(?:map\s+)?overlay\s+from\s*:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function getModuleDisplayName(mod) {
  if (!mod) return 'Atlas';
  return stripHtmlToPlainText(mod.title || mod.name || mod.abbreviation || mod.fileName || 'Atlas') || 'Atlas';
}

export function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
}

export function shortFolderHint(path) {
  const clean = String(path || '').trim().replace(/[\\/]+$/, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : clean;
}

export function ensureLeafletLoaded(timeoutMs = 4500) {
  if (typeof window !== 'undefined' && window.L) {
    return Promise.resolve(window.L);
  }
  if (leafletLoadPromise) {
    return leafletLoadPromise;
  }

  leafletLoadPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = window.setTimeout(() => {
      finish(window.L || null);
    }, timeoutMs);

    let polls = 0;
    const pollId = window.setInterval(() => {
      polls += 1;
      if (window.L) {
        window.clearInterval(pollId);
        window.clearTimeout(timer);
        finish(window.L);
        return;
      }
      if (polls === 6) {
        if (!document.querySelector('link[data-leaflet-fallback]')) {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = LEAFLET_FALLBACK_CSS;
          link.setAttribute('data-leaflet-fallback', '1');
          document.head.appendChild(link);
        }
        if (!document.querySelector('script[data-leaflet-fallback]')) {
          const script = document.createElement('script');
          script.src = LEAFLET_FALLBACK_JS;
          script.async = true;
          script.setAttribute('data-leaflet-fallback', '1');
          script.onload = () => {
            window.clearInterval(pollId);
            window.clearTimeout(timer);
            finish(window.L || null);
          };
          script.onerror = () => {
            window.clearInterval(pollId);
            window.clearTimeout(timer);
            finish(window.L || null);
          };
          document.head.appendChild(script);
        }
      }
      if (polls > 40) {
        window.clearInterval(pollId);
        window.clearTimeout(timer);
        finish(window.L || null);
      }
    }, 100);
  });

  return leafletLoadPromise.then((L) => {
    if (!L) leafletLoadPromise = null;
    return L;
  });
}
