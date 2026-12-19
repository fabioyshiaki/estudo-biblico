/**
 * Player Flutuante de Leitura em Voz Alta (Google Cloud TTS + Android Local) — v3.0.
 * - Visual intuitivo inspirado em players de áudio (Spotify/Audible/Podcast):
 *   modo expandido com barra de progresso interativa, tempo estimado, controles circulares
 *   (Play/Pause, -10s/+10s, Anterior/Próximo), velocidade rápida, modo Mini-Player recolhível
 *   e gaveta integrada de seleção de voz + medidor de franquia grátis e créditos Pro.
 * - Remove automaticamente números de versículos (.verse-num), algarismos sobrescritos,
 *   botões, notas e etiquetas linguísticas antes de enviar o texto ao motor de voz.
 * - Lê a partir do texto selecionado com o dedo até o final do capítulo/documento aberto.
 * - Na Bíblia, se não houver seleção no dedo mas houver versículo selecionado (.is-selected),
 *   inicia a leitura a partir desse versículo até o final do capítulo.
 */

import {
  subscribeTtsState,
  getTtsState,
  loadPortugueseTtsVoices,
  updateTtsPrefs,
  startTtsReading,
  pauseTts,
  resumeTts,
  stepTtsChunk,
  seekTtsBySeconds,
  seekTtsToChunk,
  stopTts,
  setTtsSleepTimer
} from '../core/tts-service.js';

const SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15, 1.25, 1.5, 1.75, 2.0];

const NON_READABLE_SELECTOR = [
  '.verse-num',
  'sup',
  'button',
  'script',
  'style',
  'svg',
  '.verse-more-btn',
  '.v-fn-btn',
  '.v-companion-bar',
  '.verse-xref-btn',
  '.v-map-pin-btn',
  '.verse-people-btn',
  '.verse-event-btn',
  '.verse-note-btn',
  '.verse-measure-btn',
  '.verse-study-tray',
  '.chapter-study-bar',
  '.v-edited-badge',
  '.book-intro-card',
  '.sn-chip',
  '.v-orig-pills',
  '.v-ref-tag',
  '[data-orig-src-pill]',
  '[data-macula-verse]',
  '[data-strong]',
  '[data-morph]',
  '[data-lemma-lookup]',
  '[data-ln]',
  '[data-bdb]',
  '[data-twot]',
  '[data-gk]',
  '[data-hgk]'
].join(', ');

const BLOCK_BREAK_SELECTOR = [
  '.verse-item',
  '.section-heading',
  '.chapter-title',
  'p',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'tr'
].join(', ');

let initialized = false;
let barEl = null;
let quickBtnEl = null;
let unsub = null;
let lastQuickContextKey = '';

// Estado local de interface do player
let isMinimized = false;
let showVoiceDrawer = false;
let isScrubbing = false;
let lastStructuralKey = '';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatCompactChars(n) {
  const num = Math.max(0, Number(n) || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2).replace('.', ',')}M`;
  if (num >= 1_000) return `${Math.round(num / 1000)} mil`;
  return String(num);
}

function formatSpeedLabel(rate) {
  const r = Number(rate) || 1.0;
  const txt = r.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  return `${txt}x`;
}

function cycleNextSpeed(currentRate) {
  const cur = Number(currentRate) || 1.0;
  const idx = SPEED_OPTIONS.findIndex((sp) => Math.abs(sp - cur) < 0.03);
  if (idx === -1) return 1.0;
  return SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
}

// ============================================================================
// ÍCONES SVG DO PLAYER DE ÁUDIO
// ============================================================================

const IC_PLAY =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.1-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"></path></svg>';

const IC_PAUSE =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<rect x="6" y="4" width="4.5" height="16" rx="1.4"></rect>' +
  '<rect x="13.5" y="4" width="4.5" height="16" rx="1.4"></rect></svg>';

const IC_PREV =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<rect x="4" y="5" width="2.5" height="14" rx="1"></rect>' +
  '<path d="M19 6.2v11.6a1 1 0 0 1-1.56.83L8.8 12.83a1 1 0 0 1 0-1.66l8.64-5.8A1 1 0 0 1 19 6.2z"></path></svg>';

const IC_NEXT =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<rect x="17.5" y="5" width="2.5" height="14" rx="1"></rect>' +
  '<path d="M5 6.2v11.6a1 1 0 0 0 1.56.83l8.64-5.8a1 1 0 0 0 0-1.66l-8.64-5.8A1 1 0 0 0 5 6.2z"></path></svg>';

const IC_REWIND_10 =
  '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>' +
  '<path d="M3 3v5h5"></path>' +
  '<text x="12" y="15.3" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.6" font-weight="800" font-family="system-ui,sans-serif">10</text></svg>';

const IC_FORWARD_10 =
  '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"></path>' +
  '<path d="M21 3v5h-5"></path>' +
  '<text x="12" y="15.3" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.6" font-weight="800" font-family="system-ui,sans-serif">10</text></svg>';

const IC_SLIDERS =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line>' +
  '<line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line>' +
  '<line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line>' +
  '<line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line>' +
  '<line x1="17" y1="16" x2="23" y2="16"></line></svg>';

const IC_CHEVRON_DOWN =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="6 9 12 15 18 9"></polyline></svg>';

const IC_CHEVRON_UP =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="18 15 12 9 6 15"></polyline></svg>';

const IC_CLOSE =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

function ensureTtsPlayerStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('tts-player-bar-styles')) return;

  const st = document.createElement('style');
  st.id = 'tts-player-bar-styles';
  st.textContent = `
    .tts-top-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      min-width: 34px;
      padding: 0;
      margin: 0 2px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: var(--text-main);
      cursor: pointer;
      flex-shrink: 0;
      -webkit-tap-highlight-color: transparent;
    }
    .tts-top-btn.is-playing {
      background: var(--accent-soft);
      color: var(--accent);
    }

    @keyframes ttsWave {
      0%, 100% { transform: scaleY(0.35); }
      50% { transform: scaleY(1); }
    }
    @keyframes ttsSpin {
      to { transform: rotate(360deg); }
    }

    .tts-bar {
      position: fixed;
      left: 12px;
      right: 12px;
      bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      z-index: 1650;
      max-width: 560px;
      max-height: calc(100dvh - 24px - env(safe-area-inset-bottom, 0px));
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      margin: 0 auto;
      padding: 12px 14px 13px;
      border-radius: 20px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-elevated, var(--bg-surface, #ffffff));
      color: var(--text-main, #1f2328);
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.12);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
      display: flex;
      flex-direction: column;
      gap: 9px;
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      user-select: none;
    }
    .tts-bar > * {
      flex-shrink: 0;
    }
    .tts-bar.hidden {
      display: none !important;
    }
    .tts-bar.is-mini {
      max-width: 460px;
      padding: 8px 12px;
      border-radius: 999px;
      gap: 0;
      overflow: hidden;
    }

    /* Mini progress bar no topo da pílula minimizada */
    .tts-mini-progress-track {
      position: absolute;
      left: 18px;
      right: 18px;
      top: 0;
      height: 2.5px;
      background: rgba(127, 127, 127, 0.18);
      border-radius: 999px;
      overflow: hidden;
    }
    .tts-mini-progress-fill {
      height: 100%;
      width: 0%;
      background: var(--accent, #274c77);
      transition: width 0.25s linear;
    }
    .tts-mini-row {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
    }
    .tts-mini-meta {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
      cursor: pointer;
    }
    .tts-mini-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-main);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tts-mini-sub {
      font-size: 11px;
      color: var(--text-muted, #656d76);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Cabeçalho do player expandido */
    .tts-head {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .tts-eq-box {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 2.5px;
      flex-shrink: 0;
    }
    .tts-eq-bar {
      width: 3px;
      height: 14px;
      border-radius: 2px;
      background: currentColor;
      transform: scaleY(0.38);
      transform-origin: center;
    }
    .tts-bar.is-playing .tts-eq-bar {
      animation: ttsWave 0.9s ease-in-out infinite;
    }
    .tts-bar.is-playing .tts-eq-bar:nth-child(2) {
      animation-delay: 0.18s;
      height: 17px;
    }
    .tts-bar.is-playing .tts-eq-bar:nth-child(3) {
      animation-delay: 0.34s;
      height: 12px;
    }

    .tts-head-info {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tts-head-title-line {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .tts-bar-title {
      font-size: 13.5px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .tts-engine-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1.5px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.01em;
      flex-shrink: 0;
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .tts-engine-badge.is-local {
      background: rgba(180, 83, 9, 0.13);
      color: #b45309;
    }
    .tts-head-sub {
      font-size: 11.5px;
      color: var(--text-muted, #656d76);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tts-head-actions {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
    }

    .tts-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--text-main, #1f2328);
      cursor: pointer;
      transition: background 0.15s ease, transform 0.1s ease, color 0.15s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .tts-icon-btn:hover:not(:disabled) {
      background: rgba(127, 127, 127, 0.12);
    }
    .tts-icon-btn:active:not(:disabled) {
      transform: scale(0.92);
    }
    .tts-icon-btn:disabled {
      opacity: 0.32;
      cursor: default;
    }
    .tts-icon-btn.is-active {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      color: var(--accent, #274c77);
    }

    /* Prévia do trecho falado */
    .tts-bar-preview {
      font-size: 12.2px;
      line-height: 1.4;
      color: var(--text-muted, #5a616a);
      padding: 6px 10px;
      border-radius: 10px;
      background: var(--bg-app, rgba(127, 127, 127, 0.08));
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .tts-fallback-note {
      font-size: 11.2px;
      line-height: 1.35;
      padding: 5px 9px;
      border-radius: 9px;
      border: 1px solid rgba(180, 83, 9, 0.3);
      background: rgba(245, 158, 11, 0.1);
      color: var(--text-main, #1f2328);
    }

    /* Timeline / Barra de progresso */
    .tts-timeline {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tts-scrubber {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(127, 127, 127, 0.22);
      outline: none;
      cursor: pointer;
      margin: 4px 0 2px;
    }
    .tts-scrubber::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--accent, #274c77);
      border: 2px solid var(--bg-elevated, #ffffff);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.32);
      cursor: pointer;
    }
    .tts-scrubber::-moz-range-thumb {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--accent, #274c77);
      border: 2px solid var(--bg-elevated, #ffffff);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.32);
      cursor: pointer;
    }
    .tts-time-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      color: var(--text-muted, #656d76);
    }

    /* Controles principais estilo player de áudio */
    .tts-transport {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding-top: 2px;
    }
    .tts-transport-center {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }
    .tts-play-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      border: 0;
      border-radius: 50%;
      background: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.22);
      cursor: pointer;
      transition: transform 0.12s ease, opacity 0.15s ease;
      -webkit-tap-highlight-color: transparent;
      flex-shrink: 0;
    }
    .tts-play-btn.is-mini-btn {
      width: 36px;
      height: 36px;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.18);
    }
    .tts-play-btn:active {
      transform: scale(0.93);
    }
    .tts-spinner {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: 2.5px solid rgba(255, 255, 255, 0.35);
      border-top-color: #ffffff;
      animation: ttsSpin 0.75s linear infinite;
    }
    .tts-speed-pill {
      min-width: 48px;
      height: 32px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, rgba(127, 127, 127, 0.08));
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }

    /* Gaveta retrátil de Vozes e Créditos */
    .tts-drawer {
      margin-top: 2px;
      padding: 10px 11px;
      border-radius: 13px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, rgba(127, 127, 127, 0.06));
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .tts-drawer-label {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--text-muted, #656d76);
      margin-bottom: 4px;
      display: block;
    }
    .tts-select {
      width: 100%;
      min-height: 36px;
      padding: 0 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-elevated, var(--bg-surface, #ffffff));
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
    }
    .tts-speed-pill.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--on-accent, #fff);
    }
    .tts-quota-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .tts-quota-card {
      padding: 7px 9px;
      border-radius: 10px;
      background: var(--bg-elevated, var(--bg-surface, #ffffff));
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tts-quota-title {
      font-size: 10.8px;
      font-weight: 700;
      color: var(--text-muted, #656d76);
    }
    .tts-quota-val {
      font-size: 11.8px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
      font-variant-numeric: tabular-nums;
    }
    .tts-quota-meter {
      height: 5px;
      border-radius: 999px;
      background: rgba(127, 127, 127, 0.18);
      overflow: hidden;
    }
    .tts-quota-meter > i {
      display: block;
      height: 100%;
      border-radius: 999px;
      background: var(--accent, #274c77);
    }
    .tts-quota-meter.is-warn > i {
      background: #d97706;
    }
    .tts-quota-meter.is-full > i {
      background: #dc2626;
    }
    @media (max-width: 440px) {
      .tts-quota-grid {
        grid-template-columns: 1fr;
      }
      .tts-transport-center {
        gap: 4px;
      }
    }
  `;
  document.head.appendChild(st);
}

function normalizeSpeechText(raw) {
  return String(raw || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u00B9\u00B2\u00B3\u2070-\u2079]+/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanReadableTextFromNode(rootEl) {
  if (!rootEl) return '';
  const clone = rootEl.cloneNode(true);

  clone.querySelectorAll(NON_READABLE_SELECTOR).forEach((n) => n.remove());

  clone.querySelectorAll('br').forEach((br) => {
    if (br.parentNode) {
      br.parentNode.replaceChild(document.createTextNode('\n'), br);
    }
  });

  clone.querySelectorAll(BLOCK_BREAK_SELECTOR).forEach((el) => {
    if (el.parentNode) {
      el.parentNode.insertBefore(document.createTextNode('\n'), el.nextSibling);
    }
  });

  return normalizeSpeechText(clone.textContent || '');
}

function getActiveReadableContainer() {
  // 1. Leitor da Biblioteca (EPUB ou camada de texto/OCR do PDF)
  const libReader = document.getElementById('lib-reader-view');
  if (libReader && !libReader.classList.contains('hidden')) {
    const libStage = libReader.querySelector('#lib-rd-stage, .lib-epub-stage, .lib-epub-content, .lib-pdf-text-layer');
    const titleEl = libReader.querySelector('#lib-rd-title') || document.getElementById('btn-ws-top-primary');
    return {
      kind: 'library',
      el: libStage || libReader,
      title: (titleEl && titleEl.textContent.trim()) || 'Biblioteca'
    };
  }

  // 2. Comentário
  const cmtEl = document.getElementById('commentary-content');
  if (cmtEl && cmtEl.offsetParent !== null) {
    return {
      kind: 'commentary',
      el: cmtEl,
      title: 'Comentário Bíblico'
    };
  }

  // 3. Dicionário
  const dictEl = document.getElementById('dict-content');
  if (dictEl && dictEl.offsetParent !== null) {
    return {
      kind: 'dictionary',
      el: dictEl,
      title: 'Dicionário'
    };
  }

  // 4. Bíblia
  const bibleEl = document.getElementById('reader-content');
  if (bibleEl && bibleEl.offsetParent !== null) {
    const refEl = document.getElementById('label-active-ref');
    return {
      kind: 'bible',
      el: bibleEl,
      title: (refEl && refEl.textContent.trim()) || 'Leitura Bíblica'
    };
  }

  return null;
}

function getSelectionRangeIfPresent() {
  if (!window.getSelection) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const text = String(sel.toString() || '').trim();
  if (!text) return null;
  try {
    return { sel, range: sel.getRangeAt(0), text };
  } catch (err) {
    return null;
  }
}

function extractFromSelectionToEnd(containerEl, range) {
  if (!containerEl || !range) return '';
  if (!containerEl.contains(range.startContainer)) return '';

  try {
    const tailRange = document.createRange();
    tailRange.selectNodeContents(containerEl);

    const startEl = range.startContainer.nodeType === 1
      ? range.startContainer
      : range.startContainer.parentElement;

    const verseNumHost = startEl && typeof startEl.closest === 'function'
      ? startEl.closest('.verse-num')
      : null;

    if (verseNumHost && containerEl.contains(verseNumHost)) {
      tailRange.setStartAfter(verseNumHost);
    } else {
      tailRange.setStart(range.startContainer, range.startOffset);
    }

    const wrapper = document.createElement('div');
    wrapper.appendChild(tailRange.cloneContents());
    return cleanReadableTextFromNode(wrapper);
  } catch (err) {
    return '';
  }
}

// N29: segmentos por versículo (âncora = número do versículo) para o
// destaque acompanhar a leitura; do versículo selecionado em diante.
function extractBibleSegments(bibleEl, fromVerse = 0) {
  const items = Array.from(bibleEl.querySelectorAll('.verse-item[data-verse]'));
  const segments = [];
  for (const item of items) {
    const verse = Number(item.dataset.verse) || 0;
    if (!verse || (fromVerse && verse < fromVerse)) continue;
    const text = cleanReadableTextFromNode(item);
    if (text) segments.push({ text, anchor: { verse } });
  }
  return segments;
}

function bibleQueueFinished() {
  // Auto-avançar: app.js passa ao próximo capítulo/livro e avisa
  // quando a tela nova está pronta (app:tts-chapter-ready).
  window.dispatchEvent(new CustomEvent('app:tts-advance-chapter'));
}

function extractBibleFromSelectedVerseOrAll(bibleEl, baseTitle) {
  const selectedVerseEl = bibleEl.querySelector('.verse-item.is-selected');
  if (selectedVerseEl) {
    const verseList = selectedVerseEl.closest('.verse-list') || bibleEl;
    try {
      const tailRange = document.createRange();
      tailRange.selectNodeContents(verseList);
      tailRange.setStartBefore(selectedVerseEl);
      const wrapper = document.createElement('div');
      wrapper.appendChild(tailRange.cloneContents());
      const txt = cleanReadableTextFromNode(wrapper);
      if (txt) {
        const vNum = Number(selectedVerseEl.dataset.verse) || 0;
        const chTitleEl = bibleEl.querySelector('.chapter-title');
        const chName = (chTitleEl && chTitleEl.textContent.trim()) || baseTitle;
        return {
          title: vNum > 0 ? `${chName}:${vNum}` : chName,
          text: txt,
          segments: extractBibleSegments(bibleEl, vNum),
          onQueueFinished: bibleQueueFinished,
          currentContext: { kind: 'bible' },
          contextKey: `bible:${chName}:v${vNum}`
        };
      }
    } catch (err) { /* fallback abaixo */ }
  }

  const chTitleEl = bibleEl.querySelector('.chapter-title');
  const chName = (chTitleEl && chTitleEl.textContent.trim()) || baseTitle;
  return {
    title: chName,
    text: cleanReadableTextFromNode(bibleEl),
    segments: extractBibleSegments(bibleEl, 0),
    onQueueFinished: bibleQueueFinished,
    currentContext: { kind: 'bible' },
    contextKey: `bible:${chName}:all`
  };
}

function computeCurrentQuickContextKey() {
  const active = getActiveReadableContainer();
  if (!active) return '';
  if (active.kind === 'bible') {
    const selectedVerseEl = active.el.querySelector('.verse-item.is-selected');
    const vNum = selectedVerseEl ? (Number(selectedVerseEl.dataset.verse) || 0) : 0;
    const chTitleEl = active.el.querySelector('.chapter-title');
    const chName = (chTitleEl && chTitleEl.textContent.trim()) || active.title;
    return vNum > 0 ? `bible:${chName}:v${vNum}` : `bible:${chName}:all`;
  }
  return `${active.kind}:${active.title}`;
}

/**
 * Extrai o texto legível da tela atual sem números de versículo:
 * 1) Se houver texto selecionado no dedo, lê A PARTIR da seleção até o fim da tela/capítulo.
 * 2) Na Bíblia, se houver versículo selecionado (.is-selected), lê A PARTIR dele até o fim do capítulo.
 * 3) Caso contrário, lê o conteúdo visível da tela atual.
 */
export function extractCurrentScreenReadableText() {
  const active = getActiveReadableContainer();
  const selInfo = getSelectionRangeIfPresent();

  if (selInfo) {
    if (active && active.el) {
      const fromSel = extractFromSelectionToEnd(active.el, selInfo.range);
      if (fromSel) {
        return {
          title: `${active.title} (a partir da seleção)`,
          text: fromSel,
          fromSelection: true,
          contextKey: `sel:${active.kind}:${Date.now()}`
        };
      }
    }
    return {
      title: 'A partir da seleção',
      text: normalizeSpeechText(selInfo.text),
      fromSelection: true,
      contextKey: `sel:raw:${Date.now()}`
    };
  }

  if (!active || !active.el) {
    return { title: '', text: '', fromSelection: false, contextKey: '' };
  }

  if (active.kind === 'bible') {
    const res = extractBibleFromSelectedVerseOrAll(active.el, active.title);
    return { ...res, fromSelection: false };
  }

  return {
    title: active.title,
    text: cleanReadableTextFromNode(active.el),
    fromSelection: false,
    contextKey: `${active.kind}:${active.title}`
  };
}

// ============================================================================
// RENDERIZAÇÃO E ATUALIZAÇÃO CIRÚRGICA DO PLAYER DE ÁUDIO
// ============================================================================

function getSelectedVoiceShortName(st) {
  const found = (st.voices || []).find((v) => v.name === st.voiceName);
  if (found) return found.shortLabel || found.label || found.name;
  return st.activeEngine === 'cloud' ? 'Google Cloud PT-BR' : 'Android Local';
}

function buildVoiceOptionsHtml(st) {
  const voices = Array.isArray(st.voices) ? st.voices : [];
  const cloudVoices = voices.filter((v) => v.engine === 'cloud');
  const localVoices = voices.filter((v) => v.engine !== 'cloud');

  let html = '';
  if (cloudVoices.length) {
    html += '<optgroup label="Google Cloud Text-to-Speech (PT-BR)">';
    html += cloudVoices.map((v) => `
      <option value="${escapeHtml(v.name)}"${v.name === st.voiceName ? ' selected' : ''}>
        ${escapeHtml(v.label || v.name)}
      </option>
    `).join('');
    html += '</optgroup>';
  }
  if (localVoices.length) {
    html += '<optgroup label="Android Local (Offline • Gratuito)">';
    html += localVoices.map((v) => `
      <option value="${escapeHtml(v.name)}"${v.name === st.voiceName ? ' selected' : ''}>
        ${escapeHtml(v.label || v.name)}
      </option>
    `).join('');
    html += '</optgroup>';
  }
  if (!html) {
    html = '<option value="">Voz padrão PT-BR</option>';
  }
  return html;
}

function applyProgressVisual(st) {
  if (!barEl) return;
  const pct = Math.max(0, Math.min(100, (Number(st.progressRatio) || 0) * 100));

  const miniFill = barEl.querySelector('#tts-mini-fill');
  if (miniFill) {
    miniFill.style.width = `${pct.toFixed(1)}%`;
  }

  const scrub = barEl.querySelector('#tts-scrubber');
  if (scrub && !isScrubbing) {
    scrub.value = String(Math.round(pct * 10));
    scrub.style.background = `linear-gradient(to right, var(--accent, #274c77) ${pct.toFixed(1)}%, rgba(127, 127, 127, 0.22) ${pct.toFixed(1)}%)`;
  }

  const curTimeEl = barEl.querySelector('#tts-time-cur');
  if (curTimeEl) curTimeEl.textContent = formatClock(st.elapsedSeconds);

  const totTimeEl = barEl.querySelector('#tts-time-tot');
  if (totTimeEl) totTimeEl.textContent = formatClock(st.totalEstimatedSeconds);

  const posEl = barEl.querySelector('#tts-pos-lbl');
  if (posEl) {
    posEl.textContent = st.totalChunks > 0 ? `Trecho ${st.currentIndex + 1} de ${st.totalChunks}` : '';
  }

  const previewEl = barEl.querySelector('#tts-preview-txt');
  if (previewEl && st.currentText) {
    previewEl.textContent = st.currentText;
  }

  const miniSub = barEl.querySelector('#tts-mini-sub');
  if (miniSub) {
    const pos = st.totalChunks > 0 ? `Trecho ${st.currentIndex + 1}/${st.totalChunks}` : '';
    const eng = st.activeEngineBadge || (st.activeEngine === 'cloud' ? 'Cloud TTS' : 'Android Local');
    miniSub.textContent = `${pos}${pos && eng ? ' • ' : ''}${eng} • ${formatSpeedLabel(st.rate)}`;
  }
}

function renderPlayerBar(st) {
  if (!barEl) return;

  const isActivePlaying = st.status === 'playing' || st.status === 'loading';
  if (quickBtnEl) {
    quickBtnEl.classList.toggle('is-playing', isActivePlaying);
  }

  if (st.status === 'idle' && st.totalChunks === 0) {
    barEl.classList.add('hidden');
    barEl.classList.remove('is-playing', 'is-mini');
    barEl.innerHTML = '';
    lastStructuralKey = '';
    isMinimized = false;
    showVoiceDrawer = false;
    return;
  }

  barEl.classList.remove('hidden');
  barEl.classList.toggle('is-playing', st.status === 'playing');
  barEl.classList.toggle('is-mini', isMinimized);

  // Chave estrutural: se apenas o tempo/progresso mudou, atualiza cirurgicamente sem reconstruir DOM
  const cs = st.cloudStatus || {};
  const structuralKey = [
    isMinimized ? 'M' : 'E',
    showVoiceDrawer ? 'D1' : 'D0',
    st.status,
    st.title,
    st.currentIndex,
    st.totalChunks,
    st.voiceName,
    st.rate.toFixed(2),
    st.activeEngine,
    st.activeEngineBadge,
    st.fallbackNotice,
    (st.voices || []).length,
    cs.freeTierPct || 0,
    Math.round((cs.proSpentUsd || 0) * 100),
    st.autoAdvance ? 'AA1' : 'AA0',
    st.sleepTimerMode || 'off',
    Math.ceil((st.sleepRemainingSec || 0) / 60)
  ].join('|');

  if (structuralKey === lastStructuralKey && barEl.firstElementChild) {
    applyProgressVisual(st);
    return;
  }
  lastStructuralKey = structuralKey;

  const isLocalEngine = st.activeEngine && st.activeEngine !== 'cloud';
  const badgeLabel = st.activeEngineBadge || (isLocalEngine ? 'Android Local' : 'Cloud TTS');
  const playInner = st.status === 'loading'
    ? '<span class="tts-spinner" aria-hidden="true"></span>'
    : (st.status === 'playing' ? IC_PAUSE : IC_PLAY);
  const playTitle = st.status === 'loading'
    ? 'Sintetizando áudio...'
    : (st.status === 'playing' ? 'Pausar' : 'Reproduzir');

  if (isMinimized) {
    barEl.innerHTML = `
      <div class="tts-mini-progress-track"><div class="tts-mini-progress-fill" id="tts-mini-fill"></div></div>
      <div class="tts-mini-row">
        <div class="tts-eq-box" aria-hidden="true">
          <span class="tts-eq-bar"></span>
          <span class="tts-eq-bar"></span>
          <span class="tts-eq-bar"></span>
        </div>
        <div class="tts-mini-meta" id="tts-expand-area" title="Expandir player de áudio">
          <div class="tts-mini-title">${escapeHtml(st.title || 'Leitura em voz alta')}</div>
          <div class="tts-mini-sub" id="tts-mini-sub"></div>
        </div>
        <button type="button" class="tts-play-btn is-mini-btn" id="tts-play-toggle" title="${playTitle}" aria-label="${playTitle}">
          ${playInner}
        </button>
        <button type="button" class="tts-icon-btn" id="tts-next" title="Próximo trecho" aria-label="Próximo trecho" ${st.currentIndex >= st.totalChunks - 1 ? 'disabled' : ''}>
          ${IC_NEXT}
        </button>
        <button type="button" class="tts-icon-btn" id="tts-expand" title="Expandir player" aria-label="Expandir player">
          ${IC_CHEVRON_UP}
        </button>
        <button type="button" class="tts-icon-btn" id="tts-stop" title="Parar e fechar" aria-label="Parar e fechar">
          ${IC_CLOSE}
        </button>
      </div>
    `;
  } else {
    const freeMeterClass = cs.freeTierPct >= 95 ? 'is-full' : (cs.freeTierPct >= 75 ? 'is-warn' : '');
    const proMeterClass = cs.proBudgetPct >= 95 ? 'is-full' : (cs.proBudgetPct >= 75 ? 'is-warn' : '');

    barEl.innerHTML = `
      <div class="tts-head">
        <div class="tts-eq-box" aria-hidden="true">
          <span class="tts-eq-bar"></span>
          <span class="tts-eq-bar"></span>
          <span class="tts-eq-bar"></span>
        </div>
        <div class="tts-head-info">
          <div class="tts-head-title-line">
            <span class="tts-bar-title">${escapeHtml(st.title || 'Leitura em voz alta')}</span>
            <span class="tts-engine-badge${isLocalEngine ? ' is-local' : ''}">${escapeHtml(badgeLabel)}</span>
          </div>
          <div class="tts-head-sub">${escapeHtml(getSelectedVoiceShortName(st))}${st.sleepRemainingSec ? ` · Sono em ${Math.ceil(st.sleepRemainingSec / 60)} min` : (st.sleepTimerMode === 'end_of_unit' ? ' · Sono no fim do capítulo' : '')}</div>
        </div>
        <div class="tts-head-actions">
          <button type="button" class="tts-icon-btn" id="tts-minimize" title="Minimizar player" aria-label="Minimizar player">
            ${IC_CHEVRON_DOWN}
          </button>
          <button type="button" class="tts-icon-btn" id="tts-stop" title="Parar e fechar" aria-label="Parar e fechar">
            ${IC_CLOSE}
          </button>
        </div>
      </div>

      ${st.fallbackNotice ? `<div class="tts-fallback-note">${escapeHtml(st.fallbackNotice)}</div>` : ''}

      ${st.currentText ? `<div class="tts-bar-preview" id="tts-preview-txt">${escapeHtml(st.currentText)}</div>` : ''}

      <div class="tts-timeline">
        <input
          type="range"
          class="tts-scrubber"
          id="tts-scrubber"
          min="0"
          max="1000"
          step="1"
          value="0"
          aria-label="Progresso da leitura"
        />
        <div class="tts-time-row">
          <span id="tts-time-cur">00:00</span>
          <span id="tts-pos-lbl"></span>
          <span id="tts-time-tot">00:00</span>
        </div>
      </div>

      <div class="tts-transport">
        <button type="button" class="tts-speed-pill" id="tts-speed-btn" title="Alterar velocidade de leitura">
          ${formatSpeedLabel(st.rate)}
        </button>

        <div class="tts-transport-center">
          <button type="button" class="tts-icon-btn" id="tts-prev" title="Trecho anterior" aria-label="Trecho anterior" ${st.currentIndex <= 0 ? 'disabled' : ''}>
            ${IC_PREV}
          </button>
          <button type="button" class="tts-icon-btn" id="tts-rew10" title="Voltar 10 segundos" aria-label="Voltar 10 segundos">
            ${IC_REWIND_10}
          </button>
          <button type="button" class="tts-play-btn" id="tts-play-toggle" title="${playTitle}" aria-label="${playTitle}">
            ${playInner}
          </button>
          <button type="button" class="tts-icon-btn" id="tts-fwd10" title="Avançar 10 segundos" aria-label="Avançar 10 segundos">
            ${IC_FORWARD_10}
          </button>
          <button type="button" class="tts-icon-btn" id="tts-next" title="Próximo trecho" aria-label="Próximo trecho" ${st.currentIndex >= st.totalChunks - 1 ? 'disabled' : ''}>
            ${IC_NEXT}
          </button>
        </div>

        <button
          type="button"
          class="tts-icon-btn${showVoiceDrawer ? ' is-active' : ''}"
          id="tts-drawer-toggle"
          title="Vozes e controle de créditos"
          aria-label="Vozes e controle de créditos"
        >
          ${IC_SLIDERS}
        </button>
      </div>

      ${showVoiceDrawer ? `
        <div class="tts-drawer">
          <div>
            <label class="tts-drawer-label" for="tts-voice-sel">Voz de leitura (Google Cloud TTS com contingência Android Local)</label>
            <select class="tts-select" id="tts-voice-sel" aria-label="Escolher voz de leitura">
              ${buildVoiceOptionsHtml(st)}
            </select>
          </div>

          <label class="tts-drawer-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="tts-auto-advance" ${st.autoAdvance ? 'checked' : ''}>
            Avançar capítulo/página automaticamente
          </label>
          <div>
            <div class="tts-drawer-label">Temporizador de sono${st.sleepRemainingSec ? ` — faltam ${Math.ceil(st.sleepRemainingSec / 60)} min` : ''}</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">
              ${[['off', 'Desl.'], ['15', '15m'], ['30', '30m'], ['45', '45m'], ['60', '60m'], ['end_of_unit', 'Fim do cap.']]
                .map(([mode, label]) => `<button type="button" class="tts-speed-pill${st.sleepTimerMode === mode ? ' is-active' : ''}"
                  data-tts-sleep="${mode}" aria-pressed="${st.sleepTimerMode === mode}">${label}</button>`).join('')}
            </div>
          </div>

          <div class="tts-quota-grid">
            <div class="tts-quota-card">
              <div class="tts-quota-title">Franquia grátis Cloud (${escapeHtml(cs.tierLabel || 'Neural2')})</div>
              <div class="tts-quota-val">${formatCompactChars(cs.usedTierBytes)} / ${formatCompactChars(cs.safeFreeTierBytes)} (${cs.freeTierPct || 0}%)</div>
              <div class="tts-quota-meter ${freeMeterClass}"><i style="width:${cs.freeTierPct || 0}%"></i></div>
            </div>
            <div class="tts-quota-card">
              <div class="tts-quota-title">Créditos Pro do mês (${escapeHtml(cs.month || '')})</div>
              <div class="tts-quota-val">US$ ${(cs.proSpentUsd || 0).toFixed(2)} / US$ ${(cs.proBudgetUsd || 9.5).toFixed(2)} (${cs.proBudgetPct || 0}%)</div>
              <div class="tts-quota-meter ${proMeterClass}"><i style="width:${cs.proBudgetPct || 0}%"></i></div>
            </div>
          </div>
        </div>
      ` : ''}
    `;
  }

  applyProgressVisual(st);
  bindPlayerEvents(st);
}

function bindPlayerEvents(st) {
  if (!barEl) return;

  barEl.querySelector('#tts-play-toggle')?.addEventListener('click', () => {
    const cur = getTtsState();
    if (cur.status === 'playing' || cur.status === 'loading') {
      pauseTts();
    } else {
      resumeTts();
    }
  });

  barEl.querySelector('#tts-prev')?.addEventListener('click', () => stepTtsChunk(-1));
  barEl.querySelector('#tts-next')?.addEventListener('click', () => stepTtsChunk(1));
  barEl.querySelector('#tts-rew10')?.addEventListener('click', () => seekTtsBySeconds(-10));
  barEl.querySelector('#tts-fwd10')?.addEventListener('click', () => seekTtsBySeconds(10));

  barEl.querySelector('#tts-speed-btn')?.addEventListener('click', () => {
    const nextRate = cycleNextSpeed(getTtsState().rate);
    updateTtsPrefs({ rate: nextRate });
  });

  barEl.querySelector('#tts-minimize')?.addEventListener('click', () => {
    isMinimized = true;
    showVoiceDrawer = false;
    lastStructuralKey = '';
    renderPlayerBar(getTtsState());
  });

  const expandFn = () => {
    isMinimized = false;
    lastStructuralKey = '';
    renderPlayerBar(getTtsState());
  };
  barEl.querySelector('#tts-expand')?.addEventListener('click', expandFn);
  barEl.querySelector('#tts-expand-area')?.addEventListener('click', expandFn);

  barEl.querySelector('#tts-drawer-toggle')?.addEventListener('click', () => {
    showVoiceDrawer = !showVoiceDrawer;
    lastStructuralKey = '';
    renderPlayerBar(getTtsState());
  });

  barEl.querySelector('#tts-stop')?.addEventListener('click', () => {
    lastQuickContextKey = '';
    stopTts({ keepQueue: false });
  });

  barEl.querySelector('#tts-voice-sel')?.addEventListener('change', (ev) => {
    updateTtsPrefs({ voiceName: ev.target.value || '' });
  });

  barEl.querySelector('#tts-auto-advance')?.addEventListener('change', (ev) => {
    updateTtsPrefs({ autoAdvance: Boolean(ev.target.checked) });
  });
  barEl.querySelectorAll('[data-tts-sleep]').forEach((btn) => {
    btn.addEventListener('click', () => setTtsSleepTimer(btn.getAttribute('data-tts-sleep')));
  });

  const scrub = barEl.querySelector('#tts-scrubber');
  if (scrub) {
    scrub.addEventListener('input', () => {
      isScrubbing = true;
      const ratio = Math.max(0, Math.min(1, Number(scrub.value) / 1000));
      const pct = ratio * 100;
      scrub.style.background = `linear-gradient(to right, var(--accent, #274c77) ${pct.toFixed(1)}%, rgba(127, 127, 127, 0.22) ${pct.toFixed(1)}%)`;
      const curSt = getTtsState();
      const targetIdx = curSt.totalChunks > 1
        ? Math.min(curSt.totalChunks - 1, Math.floor(ratio * curSt.totalChunks))
        : 0;
      const posEl = barEl.querySelector('#tts-pos-lbl');
      if (posEl && curSt.totalChunks > 0) {
        posEl.textContent = `Ir para trecho ${targetIdx + 1} de ${curSt.totalChunks}`;
      }
      const curTimeEl = barEl.querySelector('#tts-time-cur');
      if (curTimeEl) {
        curTimeEl.textContent = formatClock(curSt.totalEstimatedSeconds * ratio);
      }
    });

    const commitScrub = () => {
      if (!isScrubbing) return;
      isScrubbing = false;
      const ratio = Math.max(0, Math.min(1, Number(scrub.value) / 1000));
      const curSt = getTtsState();
      if (curSt.totalChunks > 0) {
        const targetIdx = Math.min(curSt.totalChunks - 1, Math.floor(ratio * curSt.totalChunks));
        seekTtsToChunk(targetIdx);
      }
    };

    scrub.addEventListener('change', commitScrub);
    scrub.addEventListener('pointerup', commitScrub);
    scrub.addEventListener('touchend', commitScrub);
  }
}

function mountTopbarTtsButton() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('btn-tts-quick-top')) {
    quickBtnEl = document.getElementById('btn-tts-quick-top');
    return;
  }

  const tabsBtn = document.getElementById('btn-app-tabs');
  const aiBtn = document.getElementById('btn-ai-quick-top');
  const topbar = document.getElementById('topbar');
  const anchor = tabsBtn || aiBtn;
  if (!anchor && !topbar) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-tts-quick-top';
  btn.className = 'tts-top-btn';
  btn.title = 'Ouvir texto em voz alta (Google Cloud TTS / Android Local)';
  btn.setAttribute('aria-label', 'Ouvir texto em voz alta');
  btn.setAttribute('data-bref-skip', '1');
  btn.setAttribute('data-ai-no-translate', '1');
  btn.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
    '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>' +
    '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>' +
    '</svg>';

  btn.addEventListener('click', async (ev) => {
    ev.stopPropagation();

    // Se há seleção ativa de texto feita pelo usuário, sempre lê a partir dela imediatamente
    const selInfo = getSelectionRangeIfPresent();
    if (selInfo) {
      const extractedSel = extractCurrentScreenReadableText();
      if (extractedSel.text) {
        lastQuickContextKey = extractedSel.contextKey || '';
        await startTtsReading(extractedSel);
        return;
      }
    }

    const cur = getTtsState();
    const curCtxKey = computeCurrentQuickContextKey();

    if (cur.status === 'playing' || cur.status === 'loading') {
      pauseTts();
      return;
    }
    if (cur.status === 'paused' && cur.totalChunks > 0 && lastQuickContextKey && lastQuickContextKey === curCtxKey) {
      resumeTts();
      return;
    }

    const extracted = extractCurrentScreenReadableText();
    if (!extracted.text) {
      window.dispatchEvent(new CustomEvent('app:toast', {
        detail: { message: 'Nenhum texto legível encontrado nesta tela.' }
      }));
      return;
    }
    lastQuickContextKey = extracted.contextKey || curCtxKey;
    await startTtsReading(extracted);
  });

  if (anchor && anchor.parentNode) {
    anchor.parentNode.insertBefore(btn, anchor);
  } else if (topbar) {
    topbar.appendChild(btn);
  }
  quickBtnEl = btn;
}

export function initTtsPlayerBar() {
  if (initialized) return;
  initialized = true;

  ensureTtsPlayerStyles();
  mountTopbarTtsButton();

  barEl = document.createElement('div');
  barEl.id = 'tts-player-bar';
  barEl.className = 'tts-bar hidden';
  barEl.setAttribute('data-bref-skip', '1');
  barEl.setAttribute('data-ai-no-translate', '1');
  document.body.appendChild(barEl);

  unsub = subscribeTtsState(renderPlayerBar);
  loadPortugueseTtsVoices().catch(() => {});

  // Permite que qualquer módulo (Menu ⋮ do Versículo, IA, Biblioteca) dispare leitura TTS
  window.addEventListener('app:tts-chapter-ready', () => {
    const extracted = extractCurrentScreenReadableText();
    if (extracted && extracted.text && extracted.currentContext
        && extracted.currentContext.kind === 'bible') {
      lastQuickContextKey = extracted.contextKey || '';
      startTtsReading(extracted);
    }
  });

  window.addEventListener('app:tts-speak', (ev) => {
    const detail = (ev && ev.detail) || {};
    if (detail.text) {
      lastQuickContextKey = detail.contextKey || '';
      startTtsReading({
        text: detail.text, title: detail.title || 'Leitura em voz alta',
        segments: detail.segments || null,
        chunkAnchors: detail.chunkAnchors || [],
        onQueueFinished: detail.onQueueFinished || null,
        currentContext: detail.currentContext || null
      });
    }
  });
}

// FIM tts-player-bar.js
