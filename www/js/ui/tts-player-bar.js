/**
 * Barra Flutuante de Leitura em Voz Alta (TTS Offline PT-BR) — v2.0.
 * - Remove automaticamente números de versículos (.verse-num), algarismos sobrescritos,
 *   botões, notas e etiquetas linguísticas antes de enviar o texto ao motor de voz.
 * - Lê a partir do texto selecionado com o dedo até o final do capítulo/documento aberto.
 * - Na Bíblia, se não houver texto selecionado no dedo mas houver um versículo selecionado
 *   (.verse-item.is-selected), inicia a leitura a partir desse versículo até o final do capítulo.
 * - Permite escolher entre vozes Piper, Kokoro-82M e Android TTS, ajustar velocidade (0.75x a 2.0x),
 *   pausar/retomar e avançar/voltar parágrafos.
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
  barEl.querySelector('#tts-stop')?.addEventListener('click', () => {
    lastQuickContextKey = '';
    stopTts({ keepQueue: false });
  });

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

    if (cur.status === 'playing') {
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
  window.addEventListener('app:tts-speak', (ev) => {
    const detail = (ev && ev.detail) || {};
    if (detail.text) {
      lastQuickContextKey = detail.contextKey || '';
      startTtsReading({ text: detail.text, title: detail.title || 'Leitura em voz alta' });
    }
  });
}

// FIM tts-player-bar.js
