/**
 * Barra Flutuante de Leitura em Voz Alta (TTS Offline PT-BR) — v1.0.
 * - Lê qualquer texto aberto na Bíblia, Comentário, Dicionário, Biblioteca ou IA.
 * - Permite escolher entre todas as vozes em Português (PT-BR) offline do aparelho,
 *   ajustar velocidade (0.75x a 2.0x), pausar/retomar e avançar/voltar parágrafos.
 * - Injeta automaticamente um botão dedicado "Ouvir" na barra superior e no leitor da Biblioteca.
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
  stopTts
} from '../core/tts-service.js';

const SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15, 1.3, 1.5, 1.75, 2.0];

let initialized = false;
let barEl = null;
let quickBtnEl = null;
let unsub = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
    .tts-bar {
      position: fixed;
      left: 10px;
      right: 10px;
      bottom: calc(10px + env(safe-area-inset-bottom, 0px));
      z-index: 1650;
      max-width: 720px;
      margin: 0 auto;
      padding: 9px 11px;
      border-radius: 14px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--bg-elevated, var(--bg-surface, #ffffff));
      color: var(--text-main, #1f2328);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
      font-family: var(--font-ui, system-ui, sans-serif);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .tts-bar.hidden {
      display: none !important;
    }
    .tts-bar-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .tts-bar-title {
      font-size: 12.6px;
      font-weight: 800;
      color: var(--accent, #274c77);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1 1 140px;
      min-width: 0;
    }
    .tts-bar-preview {
      font-size: 12px;
      line-height: 1.38;
      color: var(--text-muted, #5a616a);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .tts-ctrl-group {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .tts-btn {
      min-height: 32px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .tts-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .tts-select {
      min-height: 32px;
      max-width: 210px;
      padding: 0 7px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 600;
    }
  `;
  document.head.appendChild(st);
}

function cleanReadableTextFromNode(rootEl) {
  if (!rootEl) return '';
  const clone = rootEl.cloneNode(true);
  clone.querySelectorAll(
    'button, script, style, svg, .verse-more-btn, .v-fn-btn, .v-companion-bar, ' +
    '.verse-xref-btn, .v-map-pin-btn, .verse-people-btn, .verse-event-btn, ' +
    '.verse-note-btn, .verse-measure-btn, .verse-study-tray, .chapter-study-bar'
  ).forEach((n) => n.remove());
  return String(clone.innerText || clone.textContent || '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extrai automaticamente o texto visível da tela atual:
 * Biblioteca (livro aberto), Bíblia, Comentário ou Dicionário.
 */
export function extractCurrentScreenReadableText() {
  // 1. Se houver texto selecionado pelo usuário, lê exatamente a seleção
  const sel = window.getSelection ? String(window.getSelection().toString() || '').trim() : '';
  if (sel.length >= 6) {
    return { title: 'Texto selecionado', text: sel };
  }

  // 2. Leitor da Biblioteca (EPUB ou camada de texto/OCR do PDF)
  const libReader = document.getElementById('lib-reader-view');
  if (libReader && !libReader.classList.contains('hidden')) {
    const epubBody = libReader.querySelector('.lib-epub-content, #lib-rd-epub-body, .lib-pdf-text-layer');
    const txt = cleanReadableTextFromNode(epubBody || libReader);
    const titleEl = document.getElementById('btn-ws-top-primary');
    return {
      title: (titleEl && titleEl.textContent.trim()) || 'Biblioteca',
      text: txt
    };
  }

  // 3. Comentário
  const cmtEl = document.getElementById('commentary-content');
  if (cmtEl && cmtEl.offsetParent !== null) {
    const txt = cleanReadableTextFromNode(cmtEl);
    if (txt) return { title: 'Comentário Bíblico', text: txt };
  }

  // 4. Dicionário
  const dictEl = document.getElementById('dict-content');
  if (dictEl && dictEl.offsetParent !== null) {
    const txt = cleanReadableTextFromNode(dictEl);
    if (txt) return { title: 'Dicionário', text: txt };
  }

  // 5. Bíblia
  const bibleEl = document.getElementById('reader-content');
  if (bibleEl && bibleEl.offsetParent !== null) {
    const txt = cleanReadableTextFromNode(bibleEl);
    const refEl = document.getElementById('label-active-ref');
    return {
      title: (refEl && refEl.textContent.trim()) || 'Leitura Bíblica',
      text: txt
    };
  }

  return { title: '', text: '' };
}

function renderPlayerBar(st) {
  if (!barEl) return;

  if (quickBtnEl) {
    quickBtnEl.classList.toggle('is-playing', st.status === 'playing');
  }

  if (st.status === 'idle' && st.totalChunks === 0) {
    barEl.classList.add('hidden');
    barEl.innerHTML = '';
    return;
  }

  barEl.classList.remove('hidden');
  const posLbl = st.totalChunks > 0 ? `${st.currentIndex + 1}/${st.totalChunks}` : '';
  const voices = Array.isArray(st.voices) ? st.voices : [];

  barEl.innerHTML = `
    <div class="tts-bar-row">
      <span class="tts-bar-title">${escapeHtml(st.title || 'Leitura em voz alta')} ${posLbl ? `(${posLbl})` : ''}</span>
      <div class="tts-ctrl-group">
        <button type="button" class="tts-btn" id="tts-prev" title="Parágrafo anterior" ${st.currentIndex <= 0 ? 'disabled' : ''}>&lsaquo; Ant.</button>
        ${st.status === 'playing'
          ? '<button type="button" class="tts-btn tts-btn--primary" id="tts-pause">Pausar</button>'
          : '<button type="button" class="tts-btn tts-btn--primary" id="tts-resume">Ouvir</button>'}
        <button type="button" class="tts-btn" id="tts-next" title="Próximo parágrafo" ${st.currentIndex >= st.totalChunks - 1 ? 'disabled' : ''}>Próx. &rsaquo;</button>
        <button type="button" class="tts-btn" id="tts-stop" title="Parar e fechar">&times;</button>
      </div>
    </div>

    ${st.currentText ? `<div class="tts-bar-preview">${escapeHtml(st.currentText)}</div>` : ''}

    <div class="tts-bar-row">
      <select class="tts-select" id="tts-voice-sel" aria-label="Escolher voz em Português" title="Voz em Português (Offline)">
        ${voices.length
          ? voices.map((v) => `
              <option value="${escapeHtml(v.name)}"${v.name === st.voiceName ? ' selected' : ''}>
                ${escapeHtml(v.label || v.name)}
              </option>
            `).join('')
          : '<option value="">Voz padrão PT-BR (Offline)</option>'}
      </select>

      <select class="tts-select" id="tts-rate-sel" aria-label="Velocidade de leitura" style="max-width:94px;">
        ${SPEED_OPTIONS.map((sp) => `
          <option value="${sp}"${Math.abs(st.rate - sp) < 0.03 ? ' selected' : ''}>${sp.toFixed(2).replace(/\.00$/, '')}x</option>
        `).join('')}
      </select>
    </div>
  `;

  barEl.querySelector('#tts-prev')?.addEventListener('click', () => stepTtsChunk(-1));
  barEl.querySelector('#tts-next')?.addEventListener('click', () => stepTtsChunk(1));
  barEl.querySelector('#tts-pause')?.addEventListener('click', pauseTts);
  barEl.querySelector('#tts-resume')?.addEventListener('click', resumeTts);
  barEl.querySelector('#tts-stop')?.addEventListener('click', () => stopTts({ keepQueue: false }));

  barEl.querySelector('#tts-voice-sel')?.addEventListener('change', (ev) => {
    updateTtsPrefs({ voiceName: ev.target.value || '' });
  });
  barEl.querySelector('#tts-rate-sel')?.addEventListener('change', (ev) => {
    updateTtsPrefs({ rate: Number(ev.target.value) || 1.0 });
  });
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
  btn.title = 'Ouvir texto em voz alta (TTS Offline PT-BR)';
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
    const cur = getTtsState();
    if (cur.status === 'playing') {
      pauseTts();
      return;
    }
    if (cur.status === 'paused' && cur.totalChunks > 0) {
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

  // Permite que qualquer módulo (IA, Biblioteca, Menu de Versículo) dispare leitura TTS
  window.addEventListener('app:tts-speak', (ev) => {
    const detail = (ev && ev.detail) || {};
    if (detail.text) {
      startTtsReading({ text: detail.text, title: detail.title || 'Leitura em voz alta' });
    }
  });
}

// FIM tts-player-bar.js
