/**
 * Interface principal enxuta da aba Notebook dentro da área IA (v2).
 * Delega:
 * - Estúdio & Notas (9 geradores + player TTS 2 vozes) -> `gemini-notebook-studio-view.js`
 * - Diálogos de caderno e importação (incl. Livro Inteiro Map-Reduce) -> `gemini-notebook-dialogs.js`
 * Mantém aqui: seletor de caderno, aba Fontes, Chat ancorado com citações clicáveis [Fonte N].
 */

import { hasGeminiApiKey } from '../ai/gemini-config.js';
import {
  ensureGeminiUiStyles,
  renderGeminiMarkdown
} from '../ai/gemini-ui-renderer.js';
import {
  getActiveNotebookId,
  setActiveNotebookId,
  listNotebooks,
  getNotebook,
  createNotebook,
  updateNotebook,
  toggleNotebookSource,
  removeNotebookSource,
  appendNotebookMessages,
  clearNotebookMessages,
  addNotebookNote,
  deleteNotebookNote
} from '../ai/gemini-notebook-store.js';
import {
  NOTEBOOK_STUDIO_PRESETS,
  getActiveNotebookSources,
  askNotebookSources,
  generateNotebookStudioArtifact
} from '../ai/gemini-notebook-engine.js';
import { linkifyNotebookCitations } from '../ai/gemini-notebook-studio-v2.js';
import { isLibraryReaderAvailable } from '../formats/library-service.js';
import {
  createNotebookStudioController,
  ensureNotebookV2ExtraStyles
} from './gemini-notebook-studio-view.js';
import { createNotebookDialogs } from './gemini-notebook-dialogs.js';
import { renderUiIcon } from './ui-icons.js';

const TYPE_LABELS = Object.freeze({
  bible: 'Bíblia',
  commentary: 'Comentário',
  dictionary: 'Dicionário',
  library: 'Biblioteca',
  text: 'Texto'
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatChars(n) {
  const num = Number(n) || 0;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k caracteres`;
  return `${num} caracteres`;
}

async function copyTextSafe(text) {
  const val = String(text || '');
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

export function ensureGeminiNotebookStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('gemini-notebook-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'gemini-notebook-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/gemini-notebook.css';
  document.head.appendChild(link);
}

export function mountGeminiNotebookView({
  containerEl,
  onOpenSettings = null,
  onToast = () => {}
} = {}) {
  if (!containerEl) return { destroy() {} };

  ensureGeminiUiStyles();
  ensureGeminiNotebookStyles();
  ensureNotebookV2ExtraStyles();

  const state = {
    notebooks: [],
    activeId: '',
    activeNotebook: null,
    subTab: 'sources', // 'sources' | 'chat' | 'studio'
    loading: true,
    busyAction: '',    // '' | 'chat' | 'studio'
    busyLabel: '',
    errorMsg: '',
    draftQuestion: '',
    abortCtrl: null
  };

  let destroyed = false;

  containerEl.innerHTML = `
    <div class="nb-shell" id="nb-shell"></div>
    <div id="nb-dialog-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  const shellEl = containerEl.querySelector('#nb-shell');
  const dialogHostEl = containerEl.querySelector('#nb-dialog-host');

  function notify(msg) {
    if (typeof onToast === 'function' && msg) onToast(msg);
  }

  function stopBusyRequest() {
    if (state.abortCtrl) {
      try { state.abortCtrl.abort(); } catch (err) { /* noop */ }
      state.abortCtrl = null;
    }
    state.busyAction = '';
    state.busyLabel = '';
  }

  function scrollBodyToBottom() {
    window.requestAnimationFrame(() => {
      const sc = shellEl && shellEl.querySelector('#nb-scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
  }

  async function loadNotebooksData({ preferredId = '' } = {}) {
    if (destroyed) return;
    state.loading = true;
    render();

    try {
      let list = await listNotebooks();
      if (destroyed) return;

      if (!list.length) {
        const first = await createNotebook({
          title: 'Meu Primeiro Caderno',
          description: 'Adicione passagens bíblicas, comentários, dicionários, livros da Biblioteca ou notas para conversar com citações [Fonte N].'
        });
        list = [first];
      }

      const wantId = preferredId || state.activeId || getActiveNotebookId();
      const found = list.find((n) => n.id === wantId) || list[0];
      state.notebooks = list;
      state.activeId = found ? found.id : '';
      state.activeNotebook = found || null;
      if (state.activeId) setActiveNotebookId(state.activeId);
    } catch (err) {
      if (!destroyed) {
        state.errorMsg = (err && err.message) || 'Falha ao carregar cadernos locais.';
      }
    } finally {
      if (!destroyed) {
        state.loading = false;
        render();
      }
    }
  }

  async function refreshActiveNotebook(updatedObj = null) {
    if (destroyed) return;
    const targetId = (updatedObj && updatedObj.id) || state.activeId;
    const list = await listNotebooks();
    if (destroyed) return;
    state.notebooks = list;
    const found = updatedObj || list.find((n) => n.id === targetId) || list[0] || null;
    state.activeNotebook = found;
    state.activeId = found ? found.id : '';
    if (state.activeId) setActiveNotebookId(state.activeId);
    render();
  }

  const studioCtrl = createNotebookStudioController({
    onStateChange: () => {
      if (!destroyed && state.subTab === 'studio') render();
    }
  });

  const dialogs = createNotebookDialogs({
    dialogHostEl,
    getActiveNotebook: () => state.activeNotebook,
    isDestroyed: () => destroyed,
    onSetSubTab: (tab) => { state.subTab = tab; },
    onRefreshActiveNotebook: refreshActiveNotebook,
    onReloadAllNotebooks: () => loadNotebooksData({ preferredId: '' }),
    onCopyText: copyTextSafe,
    onNotify: notify
  });

  // ==========================================================================
  // RENDERIZAÇÃO DAS ABAS FONTES E CHAT (ESTÚDIO DELEGADO)
  // ==========================================================================

  function renderSourcesTab(nb) {
    const sources = Array.isArray(nb.sources) ? nb.sources : [];
    const activeSources = getActiveNotebookSources(nb);
    const activeCount = activeSources.length;
    const activeIndexById = new Map(activeSources.map((s, i) => [s.id, i + 1]));
    const libReady = isLibraryReaderAvailable();

    return `
      <div class="nb-wrap">
        <section class="nb-card">
          <div class="nb-card-head">
            <span class="nb-card-title">Adicionar Fontes ao Caderno</span>
            <span class="nb-muted">Modo somente leitura</span>
          </div>
          <div class="nb-add-bar">
            <button type="button" class="nb-btn nb-btn--primary" data-nb-add="text">
              ${renderUiIcon('plus', { size: 14 })}<span>Texto / Nota</span>
            </button>
            <button type="button" class="nb-btn nb-btn--soft" data-nb-add="bible">
              ${renderUiIcon('bible', { size: 14 })}<span>Bíblia</span>
            </button>
            <button type="button" class="nb-btn nb-btn--soft" data-nb-add="commentary">
              ${renderUiIcon('commentary', { size: 14 })}<span>Comentários</span>
            </button>
            <button type="button" class="nb-btn nb-btn--soft" data-nb-add="dictionary">
              ${renderUiIcon('dictionary', { size: 14 })}<span>Dicionário</span>
            </button>
            <button type="button" class="nb-btn nb-btn--soft" data-nb-add="library" ${libReady ? '' : 'title="Disponível no aplicativo Android instalado"'}>
              ${renderUiIcon('library', { size: 14 })}<span>Biblioteca</span>
            </button>
          </div>
        </section>

        <section class="nb-card">
          <div class="nb-card-head">
            <span class="nb-card-title">Fontes do Caderno (${activeCount} ativa(s) de ${sources.length})</span>
            ${sources.length ? `
              <div style="display:inline-flex;gap:5px;flex-wrap:wrap;">
                <button type="button" class="nb-btn nb-btn--sm" id="nb-btn-check-all">Marcar todas</button>
                <button type="button" class="nb-btn nb-btn--sm" id="nb-btn-uncheck-all">Desmarcar</button>
              </div>
            ` : ''}
          </div>

          ${sources.length ? `
            <div class="nb-source-list">
              ${sources.map((s) => {
                const enabled = s.enabled !== false;
                const badgeLbl = TYPE_LABELS[s.type] || 'Texto';
                const num = activeIndexById.get(s.id) || 0;
                return `
                  <article class="nb-source-item${enabled ? '' : ' is-disabled'}">
                    <input
                      type="checkbox"
                      class="nb-source-check"
                      data-nb-toggle-src="${escapeHtml(s.id)}"
                      ${enabled ? 'checked' : ''}
                      aria-label="Usar fonte ${escapeHtml(s.title)}"
                    />
                    <div class="nb-source-main">
                      <div class="nb-source-head">
                        <span class="nb-type-tag nb-type-tag--${escapeHtml(s.type)}">${escapeHtml(badgeLbl)}</span>
                        <span class="nb-source-title">${escapeHtml(s.title)}</span>
                      </div>
                      <div class="nb-source-meta">
                        ${num ? `<strong>[Fonte ${num}]</strong> • ` : '(desmarcada) • '}
                        ${s.subtitle ? `${escapeHtml(s.subtitle)} • ` : ''}${formatChars(s.charCount)}
                      </div>
                    </div>
                    <div class="nb-source-actions">
                      <button type="button" class="nb-btn nb-btn--sm" data-nb-view-src="${escapeHtml(s.id)}">Ver</button>
                      <button type="button" class="nb-btn nb-btn--sm nb-btn--danger" data-nb-del-src="${escapeHtml(s.id)}" title="Remover fonte">&times;</button>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="nb-muted">
              Nenhuma fonte adicionada ainda neste caderno.<br/>
              Toque em um dos botões acima para trazer textos da sua Bíblia, Comentários, Dicionários, livros da Biblioteca (trechos ou livro inteiro com OCR off-line) ou colar anotações próprias.
            </div>
          `}
        </section>
      </div>
    `;
  }

  function renderChatTab(nb) {
    const msgs = Array.isArray(nb.messages) ? nb.messages : [];
    const activeSources = getActiveNotebookSources(nb);
    const hasKey = hasGeminiApiKey();

    const noKeyHtml = !hasKey ? `
      <section class="nb-card" style="border-color:var(--accent);">
        <div class="nb-card-title">Chave da API Gemini não configurada</div>
        <div class="nb-muted">Configure sua chave Pro ou Free Tier em <strong>Configurações → IA</strong> para conversar com as fontes deste caderno.</div>
        <div>
          <button type="button" class="nb-btn nb-btn--primary" id="nb-btn-open-settings">Abrir Configurações</button>
        </div>
      </section>
    ` : '';

    const emptyChatHtml = !msgs.length ? `
      <section class="nb-card">
        <div class="nb-card-head">
          <span class="nb-card-title">Chat Ancorado nas Fontes</span>
          <span class="nb-muted">${activeSources.length} fonte(s) marcada(s)</span>
        </div>
        <div class="nb-muted">
          ${activeSources.length
            ? 'Faça qualquer pergunta abaixo: a IA responderá estritamente com base nas fontes marcadas, gerando citações clicáveis <strong>[Fonte 1]</strong>, <strong>[Fonte 2, pág. X]</strong>.'
            : 'Adicione ou marque pelo menos uma fonte na aba <strong>Fontes</strong> para iniciar a conversa ancorada.'}
        </div>
        ${activeSources.length ? `
          <div class="nb-add-bar">
            <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" data-nb-quick-q="Quais são os 5 pontos principais defendidos nestas fontes?">5 pontos principais</button>
            <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" data-nb-quick-q="Onde as fontes concordam e onde apresentam ênfases diferentes?">Consensos e nuances</button>
            <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" data-nb-quick-q="Liste todas as passagens bíblicas e autores citados nas fontes.">Passagens citadas</button>
          </div>
        ` : `
          <div>
            <button type="button" class="nb-btn nb-btn--primary nb-btn--sm" data-nb-go-subtab="sources">Ir para Fontes</button>
          </div>
        `}
      </section>
    ` : '';

    const msgsHtml = msgs.map((m, idx) => {
      const isUser = m.role === 'user';
      return `
        <article class="ai-msg ${isUser ? 'ai-msg--user' : 'ai-msg--model'}">
          <div class="ai-msg-head">
            <span class="ai-msg-role">
              ${isUser ? 'Você' : `Notebook IA${m.modelId ? ` • ${escapeHtml(m.modelId)}` : ''}${m.usedSourceCount ? ` • ${m.usedSourceCount} fonte(s)` : ''}`}
            </span>
            <div class="vs-seg-row">
              ${!isUser ? `<button type="button" class="vs-chip-btn" data-nb-copy-msg="${idx}" style="padding:2px 8px;font-size:11px;">Copiar</button>` : ''}
              ${!isUser ? `<button type="button" class="vs-chip-btn" data-nb-pin-msg="${idx}" style="padding:2px 8px;font-size:11px;">Salvar Nota</button>` : ''}
            </div>
          </div>
          ${isUser
            ? `<div style="font-size:14.8px;line-height:1.55;white-space:pre-wrap;">${escapeHtml(m.text)}</div>`
            : linkifyNotebookCitations(renderGeminiMarkdown(m.text))}
        </article>
      `;
    }).join('');

    const busyHtml = state.busyAction === 'chat' ? `
      <div class="ai-status-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:var(--accent);">Consultando fontes do caderno...</strong>
          <button type="button" class="vs-chip-btn" id="nb-btn-stop" style="padding:3px 9px;font-size:11.2px;">Cancelar</button>
        </div>
        <div class="nb-muted">${escapeHtml(state.busyLabel || 'Sintetizando resposta com citações [Fonte N]...')}</div>
      </div>
    ` : '';

    const errHtml = state.errorMsg ? `
      <div class="nb-card" style="border-color:#b91c1c;color:#b91c1c;font-size:13.2px;font-weight:600;">
        ${escapeHtml(state.errorMsg)}
      </div>
    ` : '';

    const clearChatHtml = msgs.length ? `
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="nb-btn nb-btn--sm" id="nb-btn-clear-chat">Limpar conversa deste caderno</button>
      </div>
    ` : '';

    return `<div class="nb-wrap">${noKeyHtml}${clearChatHtml}${emptyChatHtml}${msgsHtml}${busyHtml}${errHtml}</div>`;
  }

  function render() {
    if (destroyed || !shellEl) return;

    if (state.loading || !state.activeNotebook) {
      shellEl.innerHTML = '<div class="nb-scroll"><div class="nb-wrap"><div class="nb-card"><span class="nb-muted">Carregando cadernos...</span></div></div></div>';
      return;
    }

    const nb = state.activeNotebook;
    const sourcesCount = Array.isArray(nb.sources) ? nb.sources.length : 0;
    const activeSourcesCount = getActiveNotebookSources(nb).length;
    const msgsCount = Array.isArray(nb.messages) ? nb.messages.length : 0;
    const notesCount = Array.isArray(nb.notes) ? nb.notes.length : 0;

    let bodyHtml = '';
    if (state.subTab === 'chat') bodyHtml = renderChatTab(nb);
    else if (state.subTab === 'studio') bodyHtml = studioCtrl.renderStudioTab(nb, state);
    else bodyHtml = renderSourcesTab(nb);

    shellEl.innerHTML = `
      <div class="nb-topbar">
        <div class="nb-selector-group">
          <select class="nb-select" id="nb-select-book" aria-label="Selecionar caderno">
            ${state.notebooks.map((item) => `
              <option value="${escapeHtml(item.id)}"${item.id === nb.id ? ' selected' : ''}>
                ${escapeHtml(item.title)} (${(item.sources || []).length})
              </option>
            `).join('')}
          </select>
          <button type="button" class="nb-btn nb-btn--primary nb-btn--sm" id="nb-btn-new-book" title="Criar novo caderno">
            ${renderUiIcon('plus', { size: 14 })}<span>Novo</span>
          </button>
        </div>

        <div class="nb-topbar-actions">
          <button type="button" class="nb-btn nb-btn--sm" id="nb-btn-manage-book" title="Renomear, exportar, importar ou excluir caderno">
            ${renderUiIcon('settings', { size: 14 })}<span>Caderno</span>
          </button>
          <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-btn-open-external" title="Abrir Gemini Notebook oficial no navegador externo">
            <span>Gemini Notebook &#8599;</span>
          </button>
        </div>
      </div>

      <div class="nb-subtabs">
        <div class="nb-subtab-group">
          <button type="button" class="nb-subtab-btn${state.subTab === 'sources' ? ' is-active' : ''}" data-nb-subtab="sources">
            Fontes (${sourcesCount})
          </button>
          <button type="button" class="nb-subtab-btn${state.subTab === 'chat' ? ' is-active' : ''}" data-nb-subtab="chat">
            Chat (${msgsCount})
          </button>
          <button type="button" class="nb-subtab-btn${state.subTab === 'studio' ? ' is-active' : ''}" data-nb-subtab="studio">
            Estúdio &amp; Notas (${notesCount})
          </button>
        </div>
        <span class="nb-active-sources-pill">${activeSourcesCount}/${sourcesCount} fonte(s) ativa(s)</span>
      </div>

      <div class="nb-scroll" id="nb-scroll">${bodyHtml}</div>

      ${state.subTab === 'chat' ? `
        <footer class="nb-chat-footer">
          <div class="nb-chat-row">
            <textarea
              class="nb-textarea"
              id="nb-chat-input"
              rows="1"
              placeholder="${activeSourcesCount ? 'Pergunte sobre as fontes marcadas deste caderno...' : 'Adicione ou marque uma fonte antes de perguntar...'}"
              ${(state.busyAction === 'chat' || !activeSourcesCount) ? 'disabled' : ''}
            >${escapeHtml(state.draftQuestion)}</textarea>
            <button
              type="button"
              class="nb-btn nb-btn--primary"
              id="nb-chat-send"
              style="min-height:42px;padding:0 14px;"
              ${(state.busyAction === 'chat' || !activeSourcesCount) ? 'disabled' : ''}
            >${state.busyAction === 'chat' ? '...' : 'Enviar'}</button>
          </div>
        </footer>
      ` : ''}
    `;

    bindShellEvents();
  }

  // ==========================================================================
  // AÇÕES DE CHAT E ESTÚDIO
  // ==========================================================================

  async function handleAskNotebook(overrideQ = null) {
    if (state.busyAction || destroyed || !state.activeNotebook) return;
    const question = overrideQ !== null ? String(overrideQ).trim() : state.draftQuestion.trim();
    if (!question) return;

    state.draftQuestion = '';
    state.errorMsg = '';
    state.subTab = 'chat';
    state.busyAction = 'chat';
    state.busyLabel = 'Lendo fontes marcadas e gerando resposta com citações [Fonte N]...';
    state.abortCtrl = new AbortController();

    const nbId = state.activeNotebook.id;
    const withUserMsg = await appendNotebookMessages(nbId, { role: 'user', text: question });
    if (withUserMsg) state.activeNotebook = withUserMsg;
    render();
    scrollBodyToBottom();

    try {
      const reply = await askNotebookSources({
        notebook: state.activeNotebook,
        question,
        signal: state.abortCtrl.signal
      });
      if (destroyed) return;

      const updated = await appendNotebookMessages(nbId, {
        role: 'model',
        text: reply.text,
        modelId: reply.modelId,
        usedSourceCount: reply.usedSourceCount
      });
      state.busyAction = '';
      state.busyLabel = '';
      state.abortCtrl = null;
      await refreshActiveNotebook(updated);
      scrollBodyToBottom();
    } catch (err) {
      if (destroyed) return;
      state.busyAction = '';
      state.busyLabel = '';
      state.abortCtrl = null;
      state.errorMsg = (err && err.code === 'ABORTED')
        ? 'Consulta cancelada.'
        : ((err && err.message) || 'Erro ao consultar as fontes do caderno.');
      render();
    }
  }

  async function handleRunStudioPreset(presetId) {
    if (state.busyAction || destroyed || !state.activeNotebook) return;
    const preset = NOTEBOOK_STUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;

    state.errorMsg = '';
    state.busyAction = 'studio';
    state.busyLabel = `Gerando "${preset.title}" a partir das fontes marcadas...`;
    state.abortCtrl = new AbortController();
    render();

    try {
      const artifact = await generateNotebookStudioArtifact({
        notebook: state.activeNotebook,
        presetId,
        signal: state.abortCtrl.signal
      });
      if (destroyed) return;

      const updated = await addNotebookNote(state.activeNotebook.id, {
        title: artifact.title,
        kind: presetId,
        content: artifact.text,
        sourceCount: artifact.usedSourceCount,
        modelId: artifact.modelId
      });
      state.busyAction = '';
      state.busyLabel = '';
      state.abortCtrl = null;
      notify(`${preset.title} salvo nas Notas do caderno.`);
      await refreshActiveNotebook(updated);
    } catch (err) {
      if (destroyed) return;
      state.busyAction = '';
      state.busyLabel = '';
      state.abortCtrl = null;
      state.errorMsg = (err && err.code === 'ABORTED')
        ? 'Geração cancelada.'
        : ((err && err.message) || 'Erro ao gerar material de estudo.');
      render();
    }
  }

  // ==========================================================================
  // EVENTOS DA INTERFACE + CITAÇÕES CLICÁVEIS [Fonte N]
  // ==========================================================================

  function bindShellEvents() {
    if (!shellEl || !state.activeNotebook) return;
    const nb = state.activeNotebook;

    shellEl.querySelector('#nb-select-book')?.addEventListener('change', async (ev) => {
      const nextId = ev.target.value || '';
      if (!nextId || nextId === state.activeId) return;
      stopBusyRequest();
      state.errorMsg = '';
      const loaded = await getNotebook(nextId);
      if (loaded) {
        state.activeId = loaded.id;
        state.activeNotebook = loaded;
        setActiveNotebookId(loaded.id);
        render();
      }
    });

    shellEl.querySelector('#nb-btn-new-book')?.addEventListener('click', dialogs.openNewNotebookDialog);
    shellEl.querySelector('#nb-btn-manage-book')?.addEventListener('click', dialogs.openManageNotebookDialog);
    shellEl.querySelector('#nb-btn-open-external')?.addEventListener('click', dialogs.openExternalNotebookDialog);

    shellEl.querySelectorAll('[data-nb-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.subTab = btn.getAttribute('data-nb-subtab') || 'sources';
        state.errorMsg = '';
        render();
        if (state.subTab === 'chat') scrollBodyToBottom();
      });
    });

    shellEl.querySelectorAll('[data-nb-go-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.subTab = btn.getAttribute('data-nb-go-subtab') || 'sources';
        render();
      });
    });

    // Citações clicáveis [Fonte N] / [Fonte N, pág. X] tanto no Chat quanto no Estúdio
    shellEl.querySelectorAll('[data-nb-cite-idx]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const idx = Number(chip.getAttribute('data-nb-cite-idx')) || 1;
        const page = Number(chip.getAttribute('data-nb-cite-page')) || 0;
        const activeSources = getActiveNotebookSources(nb);
        const target = activeSources[idx - 1];
        if (target) {
          dialogs.openViewSourceDialog(target.id, { highlightPage: page });
        } else {
          notify(`Fonte ${idx} não está ativa neste caderno.`);
        }
      });
    });

    shellEl.querySelectorAll('[data-nb-add]').forEach((btn) => {
      btn.addEventListener('click', () => dialogs.openAddSourceDialog(btn.getAttribute('data-nb-add')));
    });

    shellEl.querySelector('#nb-btn-check-all')?.addEventListener('click', async () => {
      const nextSources = (nb.sources || []).map((s) => ({ ...s, enabled: true }));
      const updated = await updateNotebook(nb.id, { sources: nextSources });
      await refreshActiveNotebook(updated);
    });

    shellEl.querySelector('#nb-btn-uncheck-all')?.addEventListener('click', async () => {
      const nextSources = (nb.sources || []).map((s) => ({ ...s, enabled: false }));
      const updated = await updateNotebook(nb.id, { sources: nextSources });
      await refreshActiveNotebook(updated);
    });

    shellEl.querySelectorAll('[data-nb-toggle-src]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const sid = chk.getAttribute('data-nb-toggle-src');
        const updated = await toggleNotebookSource(nb.id, sid, chk.checked);
        await refreshActiveNotebook(updated);
      });
    });

    shellEl.querySelectorAll('[data-nb-view-src]').forEach((btn) => {
      btn.addEventListener('click', () => dialogs.openViewSourceDialog(btn.getAttribute('data-nb-view-src')));
    });

    shellEl.querySelectorAll('[data-nb-del-src]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sid = btn.getAttribute('data-nb-del-src');
        if (!window.confirm('Remover esta fonte do caderno?')) return;
        const updated = await removeNotebookSource(nb.id, sid);
        notify('Fonte removida do caderno.');
        await refreshActiveNotebook(updated);
      });
    });

    shellEl.querySelector('#nb-btn-open-settings')?.addEventListener('click', () => {
      if (typeof onOpenSettings === 'function') onOpenSettings({ initialTab: 'gemini' });
    });

    shellEl.querySelector('#nb-btn-stop')?.addEventListener('click', () => {
      stopBusyRequest();
      render();
    });

    shellEl.querySelectorAll('[data-nb-quick-q]').forEach((btn) => {
      btn.addEventListener('click', () => handleAskNotebook(btn.getAttribute('data-nb-quick-q')));
    });

    shellEl.querySelector('#nb-btn-clear-chat')?.addEventListener('click', async () => {
      if (!window.confirm('Limpar o histórico de conversa deste caderno? Suas fontes e notas serão mantidas.')) return;
      const updated = await clearNotebookMessages(nb.id);
      await refreshActiveNotebook(updated);
    });

    shellEl.querySelectorAll('[data-nb-copy-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const msg = (nb.messages || [])[Number(btn.getAttribute('data-nb-copy-msg'))];
        if (msg && msg.text) {
          const ok = await copyTextSafe(msg.text);
          notify(ok ? 'Resposta copiada.' : 'Não foi possível copiar.');
        }
      });
    });

    shellEl.querySelectorAll('[data-nb-pin-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-nb-pin-msg'));
        const msg = (nb.messages || [])[idx];
        const prevUser = idx > 0 ? (nb.messages || [])[idx - 1] : null;
        if (!msg || !msg.text) return;
        const title = prevUser && prevUser.role === 'user'
          ? prevUser.text.slice(0, 72)
          : 'Nota salva do Chat';
        const updated = await addNotebookNote(nb.id, {
          title,
          kind: 'chat_pin',
          content: msg.text,
          sourceCount: msg.usedSourceCount || 0,
          modelId: msg.modelId || ''
        });
        notify('Resposta fixada em Estúdio & Notas.');
        await refreshActiveNotebook(updated);
      });
    });

    if (state.subTab === 'studio') {
      studioCtrl.bindStudioEvents(shellEl, nb, {
        onGeneratePreset: handleRunStudioPreset,
        onStopBusy: () => {
          stopBusyRequest();
          render();
        },
        onNewNote: dialogs.openManualNoteDialog,
        onCopyNote: async (note) => {
          const ok = await copyTextSafe(`# ${note.title}\n\n${note.content}`);
          notify(ok ? 'Nota copiada.' : 'Não foi possível copiar.');
        },
        onDeleteNote: async (noteId) => {
          if (!window.confirm('Excluir esta nota salva?')) return;
          const updated = await deleteNotebookNote(nb.id, noteId);
          notify('Nota excluída.');
          await refreshActiveNotebook(updated);
        },
        onToast: notify
      });
    }

    const chatInp = shellEl.querySelector('#nb-chat-input');
    chatInp?.addEventListener('input', () => {
      state.draftQuestion = chatInp.value || '';
    });
    chatInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        handleAskNotebook();
      }
    });
    shellEl.querySelector('#nb-chat-send')?.addEventListener('click', () => handleAskNotebook());
  }

  loadNotebooksData();

  return {
    destroy() {
      destroyed = true;
      stopBusyRequest();
      studioCtrl.destroy();
      dialogs.closeDialog();
      if (containerEl) containerEl.innerHTML = '';
    }
  };
}

// FIM gemini-notebook-view.js
