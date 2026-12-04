/**
 * Módulo de interface da sub-aba "Estúdio & Notas" do Notebook v2.
 * - Exibe os 9 geradores de 1 toque (5 clássicos + Mapa Mental, Flashcards, Quiz e Podcast 2 Vozes).
 * - Torna todas as citações [Fonte N] e [Fonte N, pág. X] clicáveis.
 * - Integra player TTS local em 2 vozes (Play / Pausar / Retomar / Parar + velocidade)
 *   para ouvir roteiros de podcast ou qualquer nota salva.
 */

import { hasGeminiApiKey } from '../ai/gemini-config.js';
import { renderGeminiMarkdown } from '../ai/gemini-ui-renderer.js';
import {
  NOTEBOOK_STUDIO_PRESETS,
  getActiveNotebookSources
} from '../ai/gemini-notebook-engine.js';
import {
  linkifyNotebookCitations,
  isPodcastTtsSupported,
  createPodcastTtsPlayer
} from '../ai/gemini-notebook-studio-v2.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureNotebookV2ExtraStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('nb-v2-extra-styles')) return;

  const style = document.createElement('style');
  style.id = 'nb-v2-extra-styles';
  style.textContent = `
    .nb-cite-chip {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      margin: 0 2px;
      border-radius: var(--v3-radius-tag, 6px);
      border: 1px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1.3;
      cursor: pointer;
      vertical-align: baseline;
    }
    .nb-tts-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.09));
      margin-bottom: 8px;
      font-size: 12.4px;
    }
    .nb-tts-controls {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
  `;
  document.head.appendChild(style);
}

export function createNotebookStudioController({ onStateChange = () => {} } = {}) {
  let activeNoteId = '';
  let ttsState = { status: 'idle', currentIndex: -1, total: 0, rate: 1.05, currentLine: null };

  const player = createPodcastTtsPlayer({
    onStateChange: (next) => {
      ttsState = next;
      if (next.status === 'idle') activeNoteId = '';
      onStateChange();
    }
  });

  function renderStudioTab(nb, state) {
    ensureNotebookV2ExtraStyles();
    const notes = Array.isArray(nb.notes) ? nb.notes : [];
    const activeCount = getActiveNotebookSources(nb).length;
    const hasKey = hasGeminiApiKey();
    const isBusy = Boolean(state.busyAction);
    const ttsSupported = isPodcastTtsSupported();

    const activePlayerBarHtml = (ttsState.status !== 'idle' && activeNoteId)
      ? `
        <div class="nb-tts-bar">
          <div style="min-width:0;flex:1;">
            <strong>Podcast TTS (${ttsState.currentLine ? `Voz ${ttsState.currentLine.speaker}` : 'Áudio'})</strong>
            <span class="nb-muted"> • Fala ${Math.max(1, ttsState.currentIndex + 1)}/${Math.max(1, ttsState.total)} • ${ttsState.rate.toFixed(2)}x</span>
          </div>
          <div class="nb-tts-controls">
            ${ttsState.status === 'playing'
              ? '<button type="button" class="nb-btn nb-btn--sm" id="nb-tts-pause">Pausar</button>'
              : '<button type="button" class="nb-btn nb-btn--primary nb-btn--sm" id="nb-tts-resume">Retomar</button>'}
            <button type="button" class="nb-btn nb-btn--danger nb-btn--sm" id="nb-tts-stop">Parar</button>
            <select class="nb-select" id="nb-tts-rate" style="min-height:28px;font-size:12px;width:auto;" aria-label="Velocidade">
              ${[0.9, 1.05, 1.25, 1.45].map((r) => `
                <option value="${r}"${Math.abs(ttsState.rate - r) < 0.05 ? ' selected' : ''}>${r}x</option>
              `).join('')}
            </select>
          </div>
        </div>
      `
      : '';

    return `
      <div class="nb-wrap">
        <section class="nb-card">
          <div class="nb-card-head">
            <span class="nb-card-title">Estúdio do Caderno (9 Geradores)</span>
            <span class="nb-muted">${activeCount} fonte(s) ativa(s)</span>
          </div>
          <div class="nb-muted">
            Gera materiais estruturados exclusivamente a partir das fontes marcadas e salva automaticamente nas suas Notas abaixo.
          </div>

          <div class="nb-studio-grid">
            ${NOTEBOOK_STUDIO_PRESETS.map((p) => `
              <button
                type="button"
                class="nb-studio-btn"
                data-nb-studio-preset="${escapeHtml(p.id)}"
                ${(!hasKey || !activeCount || isBusy) ? 'disabled' : ''}
              >
                <span class="nb-studio-btn-title">${escapeHtml(p.title)}</span>
                <span class="nb-studio-btn-sub">${escapeHtml(p.sub)}</span>
              </button>
            `).join('')}
          </div>

          ${state.busyAction === 'studio' ? `
            <div class="ai-status-card" style="margin-top:4px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <strong style="color:var(--accent);">${escapeHtml(state.busyLabel || 'Gerando material de estudo...')}</strong>
                <button type="button" class="vs-chip-btn" id="nb-btn-stop" style="padding:3px 9px;font-size:11.2px;">Cancelar</button>
              </div>
            </div>
          ` : ''}

          ${state.errorMsg ? `
            <div style="color:#b91c1c;font-size:13px;font-weight:600;">${escapeHtml(state.errorMsg)}</div>
          ` : ''}
        </section>

        <section class="nb-card">
          <div class="nb-card-head">
            <span class="nb-card-title">Notas Salvas do Caderno (${notes.length})</span>
            <button type="button" class="nb-btn nb-btn--sm nb-btn--soft" id="nb-btn-new-note">
              ${renderUiIcon('plus', { size: 13 })}<span>Nova Nota</span>
            </button>
          </div>

          ${activePlayerBarHtml}

          ${notes.length ? notes.map((n, idx) => {
            const isPlayingThis = activeNoteId === n.id && ttsState.status !== 'idle';
            const listenLbl = n.kind === 'podcast_script'
              ? (isPlayingThis ? 'Ouvindo...' : 'Ouvir Podcast (2 vozes)')
              : (isPlayingThis ? 'Ouvindo...' : 'Ouvir');
            return `
              <article class="nb-note-card">
                <div class="nb-card-head">
                  <div style="min-width:0;flex:1;">
                    <strong style="font-size:14px;">${escapeHtml(n.title)}</strong>
                    <div class="nb-source-meta">
                      ${n.createdAt ? new Date(n.createdAt).toLocaleString('pt-BR') : ''}
                      ${n.modelId ? ` • ${escapeHtml(n.modelId)}` : ''}
                    </div>
                  </div>
                  <div style="display:inline-flex;gap:5px;flex-wrap:wrap;">
                    ${ttsSupported ? `
                      <button type="button" class="nb-btn nb-btn--sm${n.kind === 'podcast_script' ? ' nb-btn--primary' : ' nb-btn--soft'}" data-nb-play-note="${idx}">
                        ${escapeHtml(listenLbl)}
                      </button>
                    ` : ''}
                    <button type="button" class="nb-btn nb-btn--sm" data-nb-copy-note="${idx}">Copiar</button>
                    <button type="button" class="nb-btn nb-btn--sm nb-btn--danger" data-nb-del-note="${escapeHtml(n.id)}" title="Excluir nota">&times;</button>
                  </div>
                </div>
                <div class="nb-note-body">${linkifyNotebookCitations(renderGeminiMarkdown(n.content))}</div>
              </article>
            `;
          }).join('') : `
            <div class="nb-muted">
              Nenhuma nota salva ainda. Gere um Resumo, Guia de Estudo, Mapa Mental, Flashcards, Quiz ou Podcast acima, fixe uma resposta do Chat ou crie uma anotação manual.
            </div>
          `}
        </section>
      </div>
    `;
  }

  function bindStudioEvents(shellEl, nb, {
    onGeneratePreset,
    onStopBusy,
    onNewNote,
    onCopyNote,
    onDeleteNote,
    onToast = () => {}
  }) {
    if (!shellEl || !nb) return;
    const notes = Array.isArray(nb.notes) ? nb.notes : [];

    shellEl.querySelectorAll('[data-nb-studio-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-nb-studio-preset');
        if (pid && typeof onGeneratePreset === 'function') onGeneratePreset(pid);
      });
    });

    shellEl.querySelector('#nb-btn-stop')?.addEventListener('click', () => {
      if (typeof onStopBusy === 'function') onStopBusy();
    });

    shellEl.querySelector('#nb-btn-new-note')?.addEventListener('click', () => {
      if (typeof onNewNote === 'function') onNewNote();
    });

    shellEl.querySelectorAll('[data-nb-copy-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-nb-copy-note'));
        const note = notes[idx];
        if (note && typeof onCopyNote === 'function') onCopyNote(note);
      });
    });

    shellEl.querySelectorAll('[data-nb-del-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const noteId = btn.getAttribute('data-nb-del-note');
        if (!noteId) return;
        if (activeNoteId === noteId) player.stop();
        if (typeof onDeleteNote === 'function') onDeleteNote(noteId);
      });
    });

    shellEl.querySelectorAll('[data-nb-play-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-nb-play-note'));
        const note = notes[idx];
        if (!note) return;
        activeNoteId = note.id;
        const ok = player.play(note.content);
        if (!ok) {
          activeNoteId = '';
          onToast('Não foi possível iniciar o sintetizador de voz neste dispositivo.');
        }
      });
    });

    shellEl.querySelector('#nb-tts-pause')?.addEventListener('click', () => player.pause());
    shellEl.querySelector('#nb-tts-resume')?.addEventListener('click', () => player.resume());
    shellEl.querySelector('#nb-tts-stop')?.addEventListener('click', () => player.stop());
    shellEl.querySelector('#nb-tts-rate')?.addEventListener('change', (ev) => {
      player.setRate(Number(ev.target.value) || 1.05);
    });
  }

  function destroy() {
    player.stop();
  }

  return {
    renderStudioTab,
    bindStudioEvents,
    destroy
  };
}

// FIM gemini-notebook-studio-view.js
