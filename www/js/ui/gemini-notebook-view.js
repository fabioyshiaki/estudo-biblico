/**
 * Interface da aba Notebook dentro da área IA (Opção C — Híbrida).
 * Reúne:
 * - Gestão de cadernos locais (IndexedDB) + exportação .md/.json + importação .json
 * - Painel de Fontes com importação direta de Texto/Arquivo, Bíblia, Comentários,
 *   Dicionários e livros PDF/EPUB da Biblioteca (somente leitura)
 * - Chat estritamente ancorado nas fontes marcadas com citações [Fonte N]
 * - Estúdio de geração (Resumo Executivo, Guia de Estudo, FAQ, Linha do Tempo, Comparar Fontes)
 *   e Notas salvas do caderno
 * - Ponte externa para abrir o Gemini Notebook oficial da Google fora do WebView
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
  deleteNotebook,
  addSourceToNotebook,
  toggleNotebookSource,
  removeNotebookSource,
  appendNotebookMessages,
  clearNotebookMessages,
  addNotebookNote,
  deleteNotebookNote,
  exportNotebookToMarkdown,
  exportNotebookToJson,
  importNotebookFromJson
} from '../ai/gemini-notebook-store.js';
import {
  EXTERNAL_GEMINI_NOTEBOOK_URL,
  NOTEBOOK_STUDIO_PRESETS,
  getActiveNotebookSources,
  askNotebookSources,
  generateNotebookStudioArtifact,
  getCurrentReaderReferenceLabel,
  buildBibleSourceFromRef,
  buildCommentarySourceFromRef,
  buildDictionarySourceFromTerm,
  searchLibraryBooksForNotebook,
  inspectLibraryBookStructure,
  buildLibraryBookSource,
  buildClipboardBundleForExternalNotebook
} from '../ai/gemini-notebook-engine.js';
import { isLibraryReaderAvailable } from '../formats/library-service.js';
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

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}

function slugifyName(raw, fallback = 'caderno') {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return s || fallback;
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

  function closeDialog() {
    if (dialogHostEl) dialogHostEl.innerHTML = '';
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
          description: 'Adicione passagens bíblicas, comentários, dicionários, trechos da Biblioteca ou notas para conversar com citações [Fonte N].'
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

  // ==========================================================================
  // RENDERIZAÇÃO PRINCIPAL (TOPBAR + SUB-ABAS + CORPO)
  // ==========================================================================

  function renderSourcesTab(nb) {
    const sources = Array.isArray(nb.sources) ? nb.sources : [];
    const activeCount = getActiveNotebookSources(nb).length;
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
              ${renderUiIcon('library', { size: 14 })}<span>Biblioteca (PDF/EPUB)</span>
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
              ${sources.map((s, idx) => {
                const enabled = s.enabled !== false;
                const badgeLbl = TYPE_LABELS[s.type] || 'Texto';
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
                        ${enabled ? `<strong>[Fonte ${idx + 1}]</strong> • ` : '(desmarcada) • '}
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
              Toque em um dos botões acima para trazer textos da sua Bíblia, Comentários, Dicionários, livros da Biblioteca ou colar anotações próprias. Depois, use as abas <strong>Chat</strong> ou <strong>Estúdio &amp; Notas</strong>.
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

    const noKeyHtml = !hasKey
      ? `
        <section class="nb-card" style="border-color:var(--accent);">
          <div class="nb-card-title">Chave gratuita do Gemini não configurada</div>
          <div class="nb-muted">Configure sua chave gratuita em <strong>Configurações → IA</strong> para conversar com as fontes deste caderno.</div>
          <div>
            <button type="button" class="nb-btn nb-btn--primary" id="nb-btn-open-settings">Abrir Configurações</button>
          </div>
        </section>
      `
      : '';

    const emptyChatHtml = !msgs.length
      ? `
        <section class="nb-card">
          <div class="nb-card-head">
            <span class="nb-card-title">Chat Ancorado nas Fontes</span>
            <span class="nb-muted">${activeSources.length} fonte(s) marcada(s)</span>
          </div>
          <div class="nb-muted">
            ${activeSources.length
              ? 'Faça qualquer pergunta abaixo: a IA responderá estritamente com base nas fontes marcadas deste caderno, indicando <strong>[Fonte 1]</strong>, <strong>[Fonte 2]</strong> etc. sem inventar informações externas.'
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
      `
      : '';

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
            : renderGeminiMarkdown(m.text)}
        </article>
      `;
    }).join('');

    const busyHtml = state.busyAction === 'chat'
      ? `
        <div class="ai-status-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="color:var(--accent);">Consultando fontes do caderno...</strong>
            <button type="button" class="vs-chip-btn" id="nb-btn-stop" style="padding:3px 9px;font-size:11.2px;">Cancelar</button>
          </div>
          <div class="nb-muted">${escapeHtml(state.busyLabel || 'Sintetizando resposta com citações [Fonte N]...')}</div>
        </div>
      `
      : '';

    const errHtml = state.errorMsg
      ? `
        <div class="nb-card" style="border-color:#b91c1c;color:#b91c1c;font-size:13.2px;font-weight:600;">
          ${escapeHtml(state.errorMsg)}
        </div>
      `
      : '';

    const clearChatHtml = msgs.length
      ? `
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="nb-btn nb-btn--sm" id="nb-btn-clear-chat">Limpar conversa deste caderno</button>
        </div>
      `
      : '';

    return `<div class="nb-wrap">${noKeyHtml}${clearChatHtml}${emptyChatHtml}${msgsHtml}${busyHtml}${errHtml}</div>`;
  }

  function renderStudioTab(nb) {
    const notes = Array.isArray(nb.notes) ? nb.notes : [];
    const activeCount = getActiveNotebookSources(nb).length;
    const hasKey = hasGeminiApiKey();
    const isBusy = Boolean(state.busyAction);

    return `
      <div class="nb-wrap">
        <section class="nb-card">
          <div class="nb-card-head">
            <span class="nb-card-title">Estúdio do Caderno (1 toque)</span>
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

          ${notes.length ? notes.map((n, idx) => `
            <article class="nb-note-card">
              <div class="nb-card-head">
                <div style="min-width:0;flex:1;">
                  <strong style="font-size:14px;">${escapeHtml(n.title)}</strong>
                  <div class="nb-source-meta">
                    ${n.createdAt ? new Date(n.createdAt).toLocaleString('pt-BR') : ''}
                    ${n.modelId ? ` • ${escapeHtml(n.modelId)}` : ''}
                  </div>
                </div>
                <div style="display:inline-flex;gap:5px;">
                  <button type="button" class="nb-btn nb-btn--sm" data-nb-copy-note="${idx}">Copiar</button>
                  <button type="button" class="nb-btn nb-btn--sm nb-btn--danger" data-nb-del-note="${escapeHtml(n.id)}" title="Excluir nota">&times;</button>
                </div>
              </div>
              <div class="nb-note-body">${renderGeminiMarkdown(n.content)}</div>
            </article>
          `).join('') : `
            <div class="nb-muted">
              Nenhuma nota salva ainda. Gere um Resumo, Guia de Estudo, FAQ acima, fixe uma resposta do Chat ou crie uma anotação manual.
            </div>
          `}
        </section>
      </div>
    `;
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
    else if (state.subTab === 'studio') bodyHtml = renderStudioTab(nb);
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
  // AÇÕES DE CHAT E ESTÚDIO (ANCORADAS NAS FONTES)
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
      scrollBodyToBottom();
    }
  }

  async function handleRunStudioPreset(presetId) {
    if (state.busyAction || destroyed || !state.activeNotebook) return;
    const preset = NOTEBOOK_STUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;

    state.errorMsg = '';
    state.busyAction = 'studio';
    state.busyLabel = `Gerando ${preset.title}...`;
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
  // DIÁLOGOS: GERENCIAR CADERNO, EXTERNO GEMINI NOTEBOOK E VISUALIZAR FONTE
  // ==========================================================================

  function openNewNotebookDialog() {
    if (!dialogHostEl) return;
    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:460px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Novo Caderno de Estudo</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <form class="nb-dialog-body" id="nb-new-form">
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-new-title">Título do caderno</label>
              <input type="text" class="nb-input" id="nb-new-title" placeholder="Ex.: Estudo de Romanos 8" required />
            </div>
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-new-desc">Descrição opcional</label>
              <input type="text" class="nb-input" id="nb-new-desc" placeholder="Tema, objetivo ou sermão..." />
            </div>
            <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:4px;">
              <button type="button" class="nb-btn" id="nb-new-cancel">Cancelar</button>
              <button type="submit" class="nb-btn nb-btn--primary">Criar Caderno</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const titleInp = dialogHostEl.querySelector('#nb-new-title');
    titleInp?.focus();
    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-new-cancel')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-new-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (titleInp?.value || '').trim();
      const description = (dialogHostEl.querySelector('#nb-new-desc')?.value || '').trim();
      if (!title) return;
      const created = await createNotebook({ title, description });
      closeDialog();
      state.subTab = 'sources';
      notify(`Caderno "${created.title}" criado.`);
      await refreshActiveNotebook(created);
    });
  }

  function openManageNotebookDialog() {
    const nb = state.activeNotebook;
    if (!dialogHostEl || !nb) return;

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:500px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Gerenciar Caderno</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <div class="nb-dialog-body">
            <form id="nb-edit-form" style="display:flex;flex-direction:column;gap:9px;">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-ed-title">Nome do caderno</label>
                <input type="text" class="nb-input" id="nb-ed-title" value="${escapeHtml(nb.title)}" required />
              </div>
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-ed-desc">Descrição</label>
                <input type="text" class="nb-input" id="nb-ed-desc" value="${escapeHtml(nb.description || '')}" />
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="submit" class="nb-btn nb-btn--primary nb-btn--sm">Salvar alterações</button>
              </div>
            </form>

            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
              <span class="nb-field-lbl">Exportar e Backup do Caderno</span>
              <div class="nb-add-bar">
                <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-exp-md">Exportar Markdown (.md)</button>
                <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-exp-json">Backup Completo (.json)</button>
                <button type="button" class="nb-btn nb-btn--sm" id="nb-imp-json-btn">Importar .json</button>
                <input type="file" id="nb-imp-json-file" accept=".json,application/json" style="display:none;" />
              </div>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span class="nb-muted">Exclui apenas este caderno local (seus módulos e livros nunca são apagados).</span>
              <button type="button" class="nb-btn nb-btn--danger nb-btn--sm" id="nb-del-book">Excluir caderno</button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);

    dialogHostEl.querySelector('#nb-edit-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (dialogHostEl.querySelector('#nb-ed-title')?.value || '').trim();
      const description = (dialogHostEl.querySelector('#nb-ed-desc')?.value || '').trim();
      if (!title) return;
      const updated = await updateNotebook(nb.id, { title, description });
      closeDialog();
      notify('Caderno atualizado.');
      await refreshActiveNotebook(updated);
    });

    dialogHostEl.querySelector('#nb-exp-md')?.addEventListener('click', async () => {
      const md = exportNotebookToMarkdown(nb);
      const copied = await copyTextSafe(md);
      downloadTextFile(`${slugifyName(nb.title)}.md`, md, 'text/markdown;charset=utf-8');
      notify(copied ? 'Caderno exportado em .md e copiado.' : 'Caderno exportado em .md.');
    });

    dialogHostEl.querySelector('#nb-exp-json')?.addEventListener('click', () => {
      const json = exportNotebookToJson(nb);
      downloadTextFile(`${slugifyName(nb.title)}-backup.json`, json, 'application/json;charset=utf-8');
      notify('Backup .json do caderno baixado.');
    });

    const fileInp = dialogHostEl.querySelector('#nb-imp-json-file');
    dialogHostEl.querySelector('#nb-imp-json-btn')?.addEventListener('click', () => fileInp?.click());
    fileInp?.addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const imported = await importNotebookFromJson(text);
        closeDialog();
        notify(`Caderno "${imported.title}" importado.`);
        await refreshActiveNotebook(imported);
      } catch (err) {
        notify((err && err.message) || 'Erro ao importar JSON.');
      }
    });

    dialogHostEl.querySelector('#nb-del-book')?.addEventListener('click', async () => {
      if (!window.confirm(`Excluir o caderno "${nb.title}" com suas fontes e notas salvas?`)) return;
      await deleteNotebook(nb.id);
      closeDialog();
      notify('Caderno excluído.');
      await loadNotebooksData({ preferredId: '' });
    });
  }

  function openExternalNotebookDialog() {
    const nb = state.activeNotebook;
    if (!dialogHostEl || !nb) return;
    const activeCount = getActiveNotebookSources(nb).length;

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:480px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Abrir Gemini Notebook Oficial (Web)</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <div class="nb-dialog-body">
            <div class="nb-muted">
              O site oficial do <strong>Gemini Notebook (NotebookLM)</strong> bloqueia abertura dentro de janelas internas (<em>iframe</em>) por segurança da conta Google. Você pode abri-lo no navegador externo para sincronizar com sua conta Google ou gerar Audio Overview.
            </div>
            <div class="nb-add-bar" style="margin-top:4px;">
              ${activeCount ? `
                <button type="button" class="nb-btn nb-btn--primary" id="nb-ext-copy-open">
                  Copiar ${activeCount} fonte(s) e abrir &#8599;
                </button>
              ` : ''}
              <button type="button" class="nb-btn nb-btn--soft" id="nb-ext-only-open">
                Abrir Gemini Notebook &#8599;
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);

    dialogHostEl.querySelector('#nb-ext-copy-open')?.addEventListener('click', async () => {
      const bundle = buildClipboardBundleForExternalNotebook(nb);
      const copied = await copyTextSafe(bundle);
      window.open(EXTERNAL_GEMINI_NOTEBOOK_URL, '_blank', 'noopener,noreferrer');
      closeDialog();
      notify(copied ? 'Fontes copiadas! Cole no Gemini Notebook oficial.' : 'Abrindo Gemini Notebook...');
    });

    dialogHostEl.querySelector('#nb-ext-only-open')?.addEventListener('click', () => {
      window.open(EXTERNAL_GEMINI_NOTEBOOK_URL, '_blank', 'noopener,noreferrer');
      closeDialog();
    });
  }

  function openViewSourceDialog(sourceId) {
    const nb = state.activeNotebook;
    const src = nb && Array.isArray(nb.sources) ? nb.sources.find((s) => s.id === sourceId) : null;
    if (!dialogHostEl || !src) return;

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">${escapeHtml(src.title)}</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <div class="nb-dialog-body">
            <div class="nb-muted">${escapeHtml(TYPE_LABELS[src.type] || 'Texto')}${src.subtitle ? ` • ${escapeHtml(src.subtitle)}` : ''} • ${formatChars(src.charCount)}</div>
            <pre class="nb-preview-pre">${escapeHtml(src.content)}</pre>
            <div style="display:flex;justify-content:flex-end;gap:6px;">
              <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-src-copy">Copiar texto</button>
              <button type="button" class="nb-btn nb-btn--sm" id="nb-src-ok">Fechar</button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-src-ok')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-src-copy')?.addEventListener('click', async () => {
      const ok = await copyTextSafe(src.content);
      notify(ok ? 'Conteúdo da fonte copiado.' : 'Não foi possível copiar.');
    });
  }

  function openManualNoteDialog() {
    const nb = state.activeNotebook;
    if (!dialogHostEl || !nb) return;

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:520px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Nova Nota no Caderno</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <form class="nb-dialog-body" id="nb-note-form">
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-nt-title">Título da nota</label>
              <input type="text" class="nb-input" id="nb-nt-title" placeholder="Ex.: Conclusões da exegese" required />
            </div>
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-nt-body">Conteúdo (aceita Markdown)</label>
              <textarea class="nb-textarea" id="nb-nt-body" rows="8" style="max-height:280px;width:100%;" placeholder="Escreva sua anotação..." required></textarea>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:6px;">
              <button type="button" class="nb-btn" id="nb-nt-cancel">Cancelar</button>
              <button type="submit" class="nb-btn nb-btn--primary">Salvar Nota</button>
            </div>
          </form>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-nt-title')?.focus();
    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-nt-cancel')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-note-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (dialogHostEl.querySelector('#nb-nt-title')?.value || '').trim();
      const content = (dialogHostEl.querySelector('#nb-nt-body')?.value || '').trim();
      if (!content) return;
      const updated = await addNotebookNote(nb.id, { title: title || 'Anotação', kind: 'manual', content });
      closeDialog();
      notify('Nota salva no caderno.');
      await refreshActiveNotebook(updated);
    });
  }

  // ==========================================================================
  // DIÁLOGOS DE IMPORTAÇÃO DE FONTES (TEXTO, BÍBLIA, COMENTÁRIO, DICIONÁRIO, BIBLIOTECA)
  // ==========================================================================

  function openAddSourceDialog(kind) {
    const nb = state.activeNotebook;
    if (!dialogHostEl || !nb) return;
    const curRef = getCurrentReaderReferenceLabel();

    if (kind === 'text') {
      dialogHostEl.innerHTML = `
        <div class="nb-dialog-backdrop" id="nb-dlg-bg">
          <div class="nb-dialog-sheet">
            <div class="nb-dialog-head">
              <h3 class="nb-dialog-title">Adicionar Texto ou Arquivo (.txt / .md)</h3>
              <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
            </div>
            <form class="nb-dialog-body" id="nb-add-text-form">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-at-title">Título da fonte</label>
                <input type="text" class="nb-input" id="nb-at-title" placeholder="Ex.: Anotações da aula / Artigo" required />
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span class="nb-field-lbl">Conteúdo da fonte</span>
                <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-at-load-file">Carregar .txt / .md</button>
                <input type="file" id="nb-at-file-inp" accept=".txt,.md,text/plain,text/markdown" style="display:none;" />
              </div>
              <textarea class="nb-textarea" id="nb-at-body" rows="9" style="max-height:300px;width:100%;" placeholder="Cole aqui o texto, artigo, transcrição ou esboço..." required></textarea>
              <div style="display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" class="nb-btn" id="nb-at-cancel">Cancelar</button>
                <button type="submit" class="nb-btn nb-btn--primary">Adicionar Fonte</button>
              </div>
            </form>
          </div>
        </div>
      `;

      const titleInp = dialogHostEl.querySelector('#nb-at-title');
      const bodyInp = dialogHostEl.querySelector('#nb-at-body');
      const fileInp = dialogHostEl.querySelector('#nb-at-file-inp');
      titleInp?.focus();

      dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
      dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelector('#nb-at-cancel')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelector('#nb-at-load-file')?.addEventListener('click', () => fileInp?.click());
      fileInp?.addEventListener('change', async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const txt = await f.text();
        if (bodyInp) bodyInp.value = txt;
        if (titleInp && !titleInp.value.trim()) {
          titleInp.value = f.name.replace(/\.(txt|md)$/i, '');
        }
      });

      dialogHostEl.querySelector('#nb-add-text-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const updated = await addSourceToNotebook(nb.id, {
            type: 'text',
            title: (titleInp?.value || '').trim() || 'Nota colada',
            subtitle: 'Texto colado',
            content: (bodyInp?.value || '').trim()
          });
          closeDialog();
          notify('Fonte adicionada ao caderno.');
          await refreshActiveNotebook(updated);
        } catch (err) {
          notify((err && err.message) || 'Erro ao adicionar texto.');
        }
      });
      return;
    }

    if (kind === 'bible' || kind === 'commentary' || kind === 'dictionary') {
      const titles = {
        bible: 'Importar Passagem da Bíblia',
        commentary: 'Importar Comentários Locais',
        dictionary: 'Importar Verbetes de Dicionário'
      };
      const defaultInput = kind === 'dictionary' ? '' : curRef.chapRef;

      dialogHostEl.innerHTML = `
        <div class="nb-dialog-backdrop" id="nb-dlg-bg">
          <div class="nb-dialog-sheet" style="max-width:500px;">
            <div class="nb-dialog-head">
              <h3 class="nb-dialog-title">${titles[kind]}</h3>
              <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
            </div>
            <form class="nb-dialog-body" id="nb-imp-mod-form">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-im-query">
                  ${kind === 'dictionary' ? 'Termo ou código Strong' : 'Referência bíblica'}
                </label>
                <input
                  type="text"
                  class="nb-input"
                  id="nb-im-query"
                  value="${escapeHtml(defaultInput)}"
                  placeholder="${kind === 'dictionary' ? 'Ex.: G5485, H2617, graça, aliança' : 'Ex.: Rm 8, Jo 1:1-14, Mt 2:5'}"
                  required
                />
              </div>

              ${kind !== 'dictionary' ? `
                <div class="nb-add-bar">
                  <button type="button" class="nb-btn nb-btn--sm" data-nb-fill-ref="${escapeHtml(curRef.chapRef)}">Capítulo atual (${escapeHtml(curRef.chapRef)})</button>
                  <button type="button" class="nb-btn nb-btn--sm" data-nb-fill-ref="${escapeHtml(curRef.verseRef)}">Versículo atual (${escapeHtml(curRef.verseRef)})</button>
                </div>
              ` : ''}

              ${kind === 'bible' ? `
                <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                  <input type="checkbox" id="nb-im-strong" />
                  <span>Incluir códigos Strong (quando disponível)</span>
                </label>
                <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                  <input type="checkbox" id="nb-im-allver" />
                  <span>Trazer comparação das principais traduções instaladas</span>
                </label>
              ` : ''}

              ${kind === 'commentary' ? `
                <div class="nb-field">
                  <label class="nb-field-lbl" for="nb-im-limit">Quantidade de comentários (1 a 6)</label>
                  <input type="number" min="1" max="6" class="nb-input" id="nb-im-limit" value="4" style="width:110px;" />
                </div>
                <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                  <input type="checkbox" id="nb-im-intro" />
                  <span>Incluir introdução do livro (quando existir)</span>
                </label>
              ` : ''}

              ${kind === 'dictionary' ? `
                <div class="nb-field">
                  <label class="nb-field-lbl" for="nb-im-limit">Quantidade de dicionários (1 a 6)</label>
                  <input type="number" min="1" max="6" class="nb-input" id="nb-im-limit" value="4" style="width:110px;" />
                </div>
              ` : ''}

              <div class="nb-muted" id="nb-im-status"></div>

              <div style="display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" class="nb-btn" id="nb-im-cancel">Cancelar</button>
                <button type="submit" class="nb-btn nb-btn--primary" id="nb-im-submit">Importar Fonte</button>
              </div>
            </form>
          </div>
        </div>
      `;

      const queryInp = dialogHostEl.querySelector('#nb-im-query');
      const statusEl = dialogHostEl.querySelector('#nb-im-status');
      const submitBtn = dialogHostEl.querySelector('#nb-im-submit');
      queryInp?.focus();

      dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
      dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelector('#nb-im-cancel')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelectorAll('[data-nb-fill-ref]').forEach((b) => {
        b.addEventListener('click', () => {
          if (queryInp) queryInp.value = b.getAttribute('data-nb-fill-ref') || '';
        });
      });

      dialogHostEl.querySelector('#nb-imp-mod-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const q = (queryInp?.value || '').trim();
        if (!q) return;
        if (submitBtn) submitBtn.disabled = true;
        if (statusEl) statusEl.textContent = 'Lendo acervo local em modo somente leitura...';

        try {
          let srcObj = null;
          if (kind === 'bible') {
            srcObj = await buildBibleSourceFromRef(q, {
              includeStrong: Boolean(dialogHostEl.querySelector('#nb-im-strong')?.checked),
              allMainVersions: Boolean(dialogHostEl.querySelector('#nb-im-allver')?.checked)
            });
          } else if (kind === 'commentary') {
            srcObj = await buildCommentarySourceFromRef(q, {
              limit: Number(dialogHostEl.querySelector('#nb-im-limit')?.value) || 4,
              includeBookIntro: Boolean(dialogHostEl.querySelector('#nb-im-intro')?.checked)
            });
          } else {
            srcObj = await buildDictionarySourceFromTerm(q, {
              limit: Number(dialogHostEl.querySelector('#nb-im-limit')?.value) || 4
            });
          }

          const updated = await addSourceToNotebook(nb.id, srcObj);
          closeDialog();
          notify(`Importado: ${srcObj.title}`);
          await refreshActiveNotebook(updated);
        } catch (err) {
          if (submitBtn) submitBtn.disabled = false;
          if (statusEl) statusEl.textContent = (err && err.message) || 'Falha ao importar fonte.';
        }
      });
      return;
    }

    if (kind === 'library') {
      openLibraryImportDialog(nb);
    }
  }

  function openLibraryImportDialog(nb) {
    if (!dialogHostEl || !nb) return;
    let searchQ = '';
    let books = [];
    let selectedBook = null;
    let bookStruct = null;
    let startUnit = 1;
    let endUnit = 3;
    let busy = false;
    let statusMsg = '';
    let importAbort = null;
    let debounceTimer = null;

    async function runSearch() {
      if (!isLibraryReaderAvailable()) {
        statusMsg = 'A Biblioteca nativa está disponível apenas no aplicativo Android instalado.';
        renderDlg();
        return;
      }
      busy = true;
      statusMsg = 'Buscando na Biblioteca...';
      renderDlg();
      try {
        books = await searchLibraryBooksForNotebook(searchQ, 30);
        statusMsg = books.length ? '' : 'Nenhum livro encontrado com esse filtro.';
      } catch (err) {
        statusMsg = (err && err.message) || 'Erro ao buscar na Biblioteca.';
      } finally {
        busy = false;
        if (!destroyed && dialogHostEl.children.length) renderDlg();
      }
    }

    async function selectBook(book) {
      selectedBook = book;
      bookStruct = null;
      busy = true;
      statusMsg = `Lendo estrutura de "${book.title}"...`;
      renderDlg();
      try {
        bookStruct = await inspectLibraryBookStructure(book);
        const total = Math.max(1, Number(bookStruct.totalUnits) || 1);
        startUnit = 1;
        endUnit = Math.min(total, bookStruct.format === 'epub' ? 3 : 2);
        statusMsg = '';
      } catch (err) {
        selectedBook = null;
        statusMsg = (err && err.message) || 'Não foi possível abrir este livro.';
      } finally {
        busy = false;
        if (!destroyed && dialogHostEl.children.length) renderDlg();
      }
    }

    async function runImport() {
      if (!selectedBook || !bookStruct || busy) return;
      busy = true;
      importAbort = new AbortController();
      statusMsg = 'Iniciando importação...';
      renderDlg();
      try {
        const srcObj = await buildLibraryBookSource({
          book: selectedBook,
          startUnit,
          endUnit,
          signal: importAbort.signal,
          onProgress: (msg) => {
            statusMsg = msg;
            const stEl = dialogHostEl && dialogHostEl.querySelector('#nb-lib-status');
            if (stEl) stEl.textContent = msg;
          }
        });
        const updated = await addSourceToNotebook(nb.id, srcObj);
        importAbort = null;
        closeDialog();
        notify(`Livro importado para o caderno: ${srcObj.title}`);
        await refreshActiveNotebook(updated);
      } catch (err) {
        busy = false;
        importAbort = null;
        statusMsg = (err && err.code === 'ABORTED')
          ? 'Importação cancelada.'
          : ((err && err.message) || 'Falha ao importar livro.');
        if (!destroyed && dialogHostEl.children.length) renderDlg();
      }
    }

    function renderDlg() {
      if (!dialogHostEl) return;
      const isPdf = bookStruct && bookStruct.format === 'pdf';
      const maxSpan = isPdf ? 6 : 12;

      dialogHostEl.innerHTML = `
        <div class="nb-dialog-backdrop" id="nb-dlg-bg">
          <div class="nb-dialog-sheet">
            <div class="nb-dialog-head">
              <h3 class="nb-dialog-title">Importar Livro da Biblioteca (PDF / EPUB)</h3>
              <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
            </div>
            <div class="nb-dialog-body">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-lib-q">Buscar nos livros catalogados</label>
                <input
                  type="search"
                  class="nb-input"
                  id="nb-lib-q"
                  value="${escapeHtml(searchQ)}"
                  placeholder="Digite título, autor, gênero, assunto ou editora..."
                  ${busy ? 'disabled' : ''}
                />
              </div>

              ${selectedBook && bookStruct ? `
                <section class="nb-card" style="background:var(--bg-app);">
                  <div class="nb-card-head">
                    <strong style="font-size:13.8px;">${escapeHtml(selectedBook.title)}</strong>
                    <span class="nb-type-tag nb-type-tag--library">${escapeHtml(bookStruct.format.toUpperCase())} • ${bookStruct.totalUnits} ${escapeHtml(bookStruct.unitLabel)}</span>
                  </div>
                  <div class="nb-muted">
                    ${isPdf
                      ? `PDF: escolha até ${maxSpan} páginas por vez (a IA transcreve as páginas em texto limpo para o caderno).`
                      : `EPUB: escolha até ${maxSpan} capítulos por vez (extração local direta, 0 tokens gastos).`}
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:5px;">
                      <span>De:</span>
                      <input type="number" min="1" max="${bookStruct.totalUnits}" class="nb-input" id="nb-lib-start" value="${startUnit}" style="width:82px;min-height:32px;" ${busy ? 'disabled' : ''} />
                    </label>
                    <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:5px;">
                      <span>Até:</span>
                      <input type="number" min="1" max="${bookStruct.totalUnits}" class="nb-input" id="nb-lib-end" value="${endUnit}" style="width:82px;min-height:32px;" ${busy ? 'disabled' : ''} />
                    </label>
                    ${busy ? `
                      <button type="button" class="nb-btn nb-btn--danger nb-btn--sm" id="nb-lib-abort">Cancelar</button>
                    ` : `
                      <button type="button" class="nb-btn nb-btn--primary nb-btn--sm" id="nb-lib-import">Importar trecho</button>
                      <button type="button" class="nb-btn nb-btn--sm" id="nb-lib-change">Trocar livro</button>
                    `}
                  </div>
                </section>
              ` : `
                <div class="nb-pick-list">
                  ${books.map((b, idx) => `
                    <button type="button" class="nb-pick-row" data-nb-pick-book="${idx}" ${busy ? 'disabled' : ''}>
                      <div style="min-width:0;flex:1;">
                        <div style="font-size:13.4px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(b.title)}</div>
                        <div class="nb-source-meta">${escapeHtml([b.author, b.publisher, b.pubYear > 0 ? b.pubYear : ''].filter(Boolean).join(' • ') || b.fileName)}</div>
                      </div>
                      <span class="nb-type-tag nb-type-tag--library">${escapeHtml((b.format || '').toUpperCase())}</span>
                    </button>
                  `).join('')}
                </div>
              `}

              <div class="nb-muted" id="nb-lib-status" style="color:var(--accent);font-weight:600;">${escapeHtml(statusMsg)}</div>
            </div>
          </div>
        </div>
      `;

      dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => {
        if (ev.target.id === 'nb-dlg-bg' && !busy) closeDialog();
      });
      dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', () => {
        if (importAbort) importAbort.abort();
        closeDialog();
      });

      const qInp = dialogHostEl.querySelector('#nb-lib-q');
      qInp?.addEventListener('input', () => {
        searchQ = qInp.value || '';
        selectedBook = null;
        bookStruct = null;
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(runSearch, 240);
      });

      dialogHostEl.querySelectorAll('[data-nb-pick-book]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const b = books[Number(btn.getAttribute('data-nb-pick-book'))];
          if (b) selectBook(b);
        });
      });

      dialogHostEl.querySelector('#nb-lib-start')?.addEventListener('change', (ev) => {
        startUnit = Math.max(1, Number(ev.target.value) || 1);
        if (endUnit < startUnit) endUnit = startUnit;
      });
      dialogHostEl.querySelector('#nb-lib-end')?.addEventListener('change', (ev) => {
        endUnit = Math.max(startUnit, Number(ev.target.value) || startUnit);
      });
      dialogHostEl.querySelector('#nb-lib-change')?.addEventListener('click', () => {
        selectedBook = null;
        bookStruct = null;
        statusMsg = '';
        renderDlg();
      });
      dialogHostEl.querySelector('#nb-lib-abort')?.addEventListener('click', () => {
        if (importAbort) importAbort.abort();
      });
      dialogHostEl.querySelector('#nb-lib-import')?.addEventListener('click', runImport);
    }

    runSearch();
  }

  // ==========================================================================
  // VINCULAÇÃO DE EVENTOS DA TELA PRINCIPAL DO NOTEBOOK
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

    shellEl.querySelector('#nb-btn-new-book')?.addEventListener('click', openNewNotebookDialog);
    shellEl.querySelector('#nb-btn-manage-book')?.addEventListener('click', openManageNotebookDialog);
    shellEl.querySelector('#nb-btn-open-external')?.addEventListener('click', openExternalNotebookDialog);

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

    shellEl.querySelectorAll('[data-nb-add]').forEach((btn) => {
      btn.addEventListener('click', () => openAddSourceDialog(btn.getAttribute('data-nb-add')));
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
      btn.addEventListener('click', () => openViewSourceDialog(btn.getAttribute('data-nb-view-src')));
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

    shellEl.querySelectorAll('[data-nb-studio-preset]').forEach((btn) => {
      btn.addEventListener('click', () => handleRunStudioPreset(btn.getAttribute('data-nb-studio-preset')));
    });

    shellEl.querySelector('#nb-btn-new-note')?.addEventListener('click', openManualNoteDialog);

    shellEl.querySelectorAll('[data-nb-copy-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const note = (nb.notes || [])[Number(btn.getAttribute('data-nb-copy-note'))];
        if (note && note.content) {
          const ok = await copyTextSafe(`# ${note.title}\n\n${note.content}`);
          notify(ok ? 'Nota copiada.' : 'Não foi possível copiar.');
        }
      });
    });

    shellEl.querySelectorAll('[data-nb-del-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nid = btn.getAttribute('data-nb-del-note');
        if (!window.confirm('Excluir esta nota salva?')) return;
        const updated = await deleteNotebookNote(nb.id, nid);
        notify('Nota excluída.');
        await refreshActiveNotebook(updated);
      });
    });

    const chatInp = shellEl.querySelector('#nb-chat-input');
    chatInp?.addEventListener('input', () => { state.draftQuestion = chatInp.value || ''; });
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
      closeDialog();
      containerEl.innerHTML = '';
    }
  };
}

// FIM gemini-notebook-view.js
