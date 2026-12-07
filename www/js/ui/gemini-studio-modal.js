import { store } from '../core/store.js';
import { formatReference, getBookName } from '../core/canon.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner
} from '../core/workspace-topbar-bridge.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  updateGeminiConfig,
  hasGeminiApiKey,
  getDailyUsageSnapshot
} from '../ai/gemini-config.js';
import {
  createGeminiOrchestratorSession,
  listSavedAiSessions,
  loadSavedAiSession,
  deleteSavedAiSession,
  exportSessionToMarkdown
} from '../ai/gemini-orchestrator.js';
import {
  ensureGeminiUiStyles,
  renderGeminiMarkdown,
  renderVisualWidgetHtml
} from '../ai/gemini-ui-renderer.js';
import {
  isMaculaReady,
  buildMaculaAiGroundingText
} from '../formats/macula-service.js';
import { escapeHtml, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import {
  openFeatureHelpPopup,
  closeFeatureHelpPopup
} from './feature-help-popover.js';
import { mountGeminiNotebookView } from './gemini-notebook-view.js';
import {
  MOTOR_BUTTONS,
  MODE_BUTTONS,
  ensureGeminiTopbarMenuStyles,
  closeGeminiDropdown,
  openGeminiSectionDropdown,
  openGeminiControlsDropdown
} from './gemini-studio-topbar.js';
import { renderUiIcon } from './ui-icons.js';

let activeAiModalClose = null;
let lastActiveSessionId = '';

const MACULA_GROUNDING_MARKER = '[DADOS ACADÊMICOS VERIFICADOS — MACULA';

function ensureGeminiModalStyles() {
  ensureGeminiTopbarMenuStyles();
  if (typeof document === 'undefined') return;
  if (document.getElementById('gemini-studio-modal-styles')) return;

  const style = document.createElement('style');
  style.id = 'gemini-studio-modal-styles';
  style.textContent = `
    .ai-overlay {
      position: fixed;
      inset: 0;
      z-index: 1250;
      display: flex;
      flex-direction: column;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
    }
    .ai-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      background: var(--bg-surface, #fbf9f4);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.11));
      flex-shrink: 0;
    }
    .ai-header-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .ai-header-actions {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .ai-icon-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
    }
    .ai-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 12px;
      background: var(--bg-surface, #fbf9f4);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      flex-shrink: 0;
    }
    .ai-pill-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .ai-pill-lbl {
      font-size: 11px;
      font-weight: 700;
      color: var(--text-muted, #5d646d);
      margin-right: 2px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .ai-main {
      flex: 1;
      overflow-y: auto;
      padding: 14px 14px 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .ai-shortcuts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(235px, 1fr));
      gap: 10px;
    }
    .ai-shortcut-btn {
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 5px;
      transition: border-color 0.14s ease, background 0.14s ease;
    }
    .ai-shortcut-btn:active {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.08));
    }
    .ai-shortcut-title { font-size: 14.5px; font-weight: 700; color: var(--text-main, #1f2328); }
    .ai-shortcut-sub { font-size: 12.8px; color: var(--text-muted, #5d646d); line-height: 1.45; }
    .ai-msg {
      padding: 12px 14px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.11));
      display: flex;
      flex-direction: column;
      gap: 7px;
      max-width: 780px;
      width: 100%;
      margin: 0 auto;
    }
    .ai-msg--user {
      background: var(--accent-soft, rgba(39, 76, 119, 0.09));
      border-color: rgba(39, 76, 119, 0.22);
    }
    .ai-msg--model {
      background: var(--bg-surface, #fbf9f4);
    }
    .ai-msg-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11.5px;
      color: var(--text-muted, #5d646d);
    }
    .ai-msg-role { font-weight: 700; color: var(--accent, #274c77); }
    .ai-trace-box {
      padding: 6px 10px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.09));
      font-size: 11.5px;
      color: var(--text-muted, #5d646d);
    }
    .ai-grounding-details {
      margin-top: 4px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid rgba(39, 76, 119, 0.25);
      background: var(--bg-surface, #fbf9f4);
      font-size: 12px;
      color: var(--text-muted, #5d646d);
    }
    .ai-grounding-pre {
      margin: 6px 0 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.2px;
      line-height: 1.45;
      white-space: pre-wrap;
      max-height: 220px;
      overflow-y: auto;
      color: var(--text-main, #1f2328);
    }
    .ai-status-card {
      max-width: 780px;
      width: 100%;
      margin: 0 auto;
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid var(--accent, #274c77);
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12.6px;
    }
    .ai-composer {
      flex-shrink: 0;
      padding: 8px 12px calc(10px + env(safe-area-inset-bottom, 0px));
      background: var(--bg-surface, #fbf9f4);
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.11));
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ai-composer-row {
      display: flex;
      align-items: flex-end;
      gap: 7px;
      max-width: 780px;
      width: 100%;
      margin: 0 auto;
    }
    .ai-textarea {
      flex: 1;
      min-height: 42px;
      max-height: 125px;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14px;
      line-height: 1.4;
      resize: none;
    }
    .ai-attach-preview {
      max-width: 780px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 10px;
      border-radius: 8px;
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      border: 1px solid rgba(39, 76, 119, 0.25);
      font-size: 12px;
      font-weight: 600;
    }
    .ai-panel-wrap {
      max-width: 760px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .ai-voice-active {
      background: #b91c1c !important;
      color: #ffffff !important;
      border-color: #b91c1c !important;
    }
  `;
  document.head.appendChild(style);
}

function getCurrentPassageMeta() {
  const st = store.getState();
  const book = Number(st.book) || 1;
  const chapter = Number(st.chapter) || 1;
  const verse = Number(st.verse) || 1;
  return {
    book,
    chapter,
    verse,
    bookName: getBookName(book),
    chapRef: `${getBookName(book)} ${chapter}`,
    verseRef: formatReference(book, chapter, verse)
  };
}

function renderUserMessageBodyHtml(rawText) {
  const text = String(rawText || '');
  const idx = text.indexOf(MACULA_GROUNDING_MARKER);
  if (idx < 0) {
    return `<div style="font-size:15px;line-height:1.55;white-space:pre-wrap;">${escapeHtml(text)}</div>`;
  }
  const head = text.slice(0, idx).trim();
  const grounding = text.slice(idx).trim();
  const firstLine = grounding.split(/\r?\n/)[0] || 'Dados acadêmicos MACULA anexados';
  return `
    ${head ? `<div style="font-size:15px;line-height:1.55;white-space:pre-wrap;">${escapeHtml(head)}</div>` : ''}
    <details class="ai-grounding-details">
      <summary style="cursor:pointer;font-weight:700;color:var(--accent);">${escapeHtml(firstLine)} (toque para inspecionar)</summary>
      <pre class="ai-grounding-pre">${escapeHtml(grounding)}</pre>
    </details>
  `;
}

function buildQuickPrompts(p) {
  return [
    {
      title: 'Exegese MACULA (AT/NT)',
      sub: `Envia para a IA os dados verificados do banco MACULA de ${p.verseRef} (morfologia, sentidos SDBH/Louw-Nida, árvore sintática Lowfat, participantes, falantes e condicionais do NT) sem alucinação gramatical.`,
      maculaGrounding: true,
      prompt: `Faça uma análise exegética clara e fiel em português de ${p.verseRef} usando exclusivamente os dados linguísticos acadêmicos verificados abaixo (sem inventar morfologia ou raízes). Destaque palavras-chave no original, estrutura sintática, falante/participantes e condicionais ou variantes textuais se presentes.`
    },
    {
      title: 'Mesa Redonda (Comentários)',
      sub: `Lê todos os comentários instalados sobre ${p.verseRef}, identifica onde os autores concordam ou divergem e monta uma tabela comparativa com citações literais.`,
      prompt: `Faça uma Mesa Redonda Teológica consultando meus comentários locais sobre ${p.verseRef}. Destaque consensos, divergências entre autores e monte uma tabela comparativa com citações literais.`
    },
    {
      title: 'Dossiê do Capítulo',
      sub: `Gera um painel completo de ${p.chapRef} cruzando o texto bíblico, divisões literárias do livro, palavras-chave no Strong, comentários, personagens, locais e cronologia.`,
      prompt: `Monte um dossiê completo de ${p.chapRef} cruzando: texto bíblico local, estrutura literária do livro, termos-chave no dicionário/Strong, comentários instalados, pessoas, locais no mapa e cronologia. Use renderizar_visual do tipo dossie.`
    },
    {
      title: 'Raio-X de Traduções',
      sub: `Compara ${p.verseRef} lado a lado nas suas traduções instaladas com códigos Strong, analisa os termos originais hebraicos/gregos e explica as nuances de tradução.`,
      prompt: `Faça um Raio-X de Traduções de ${p.verseRef}: busque o versículo nas minhas traduções principais com códigos Strong, consulte o léxico para as palavras-chave e explique tecnicamente as diferenças em uma tabela.`
    },
    {
      title: 'Quiasmo e Estrutura',
      sub: `Examina a arquitetura retórica de ${p.chapRef} para identificar paralelismos, repetições e estruturas concêntricas (A-B-C-B'-A'), desenhando um diagrama colorido.`,
      prompt: `Leia ${p.chapRef} na minha Bíblia ativa, analise sua estrutura retórica/literária (quiasmos A-B-C-B'-A' ou paralelismos) e renderize um diagrama visual colorido com renderizar_visual do tipo quiasmo.`
    },
    {
      title: 'Profecias & Tradições',
      sub: `Pesquisa a base de profecias de Payne para ${p.bookName} e ${p.chapRef}, cruza com os comentários locais e compara cumprimentos, arqueologia e leituras teológicas.`,
      prompt: `Consulte o catálogo de profecias de Payne para ${p.chapRef} (ou para o livro de ${p.bookName}), cruze com meus comentários locais e compare as leituras das diferentes tradições teológicas e dados arqueológicos.`
    },
    {
      title: 'Foto Aérea 1925 + Mapa',
      sub: `Localiza no mapa os lugares citados em ${p.chapRef}, busca pranchas aéreas históricas de 1925 (Dalman) da região e analisa o relevo topográfico ligado à narrativa.`,
      prompt: `Identifique os locais de ${p.chapRef}, verifique no mapa suas coordenadas e procure uma foto aérea histórica de 1925 enviando a imagem para sua análise visual topográfica do relevo em relação ao texto bíblico.`
    },
    {
      title: 'Enquanto Isso no Mundo',
      sub: `Situa ${p.chapRef} na linha do tempo bíblica e cruza com fontes históricas externas para listar impérios, governantes e achados arqueológicos contemporâneos.`,
      prompt: `Consulte a cronologia local de ${p.chapRef}, identifique o período exato e pesquise fontes históricas abertas para montar uma tabela "Enquanto Isso no Mundo" com impérios, governantes e inscrições extrabíblicas contemporâneas.`
    },
    {
      title: 'Linhagens e Pessoas',
      sub: `Identifica na base genealógica todos os personagens mencionados em ${p.chapRef} e desenha um grafo visual mostrando parentescos, alianças e conflitos entre eles.`,
      prompt: `Consulte na base Theographic as pessoas que aparecem em ${p.chapRef} e suas famílias/grupos, e monte um grafo relacional visual (renderizar_visual tipo grafo) mostrando alianças, parentescos e opositores.`
    },
    {
      title: 'Ecos Intertextuais',
      sub: `Busca as referências cruzadas de ${p.verseRef}, lê o texto literal das passagens conectadas e classifica cada eco (citação direta, alusão, tipologia ou cumprimento).`,
      prompt: `Consulte as referências cruzadas OpenBible de ${p.verseRef} com o texto literal das principais conexões e classifique cada ligação (citação direta, alusão, tipologia ou cumprimento profético).`
    },
    {
      title: 'Fact-Checker Exegético',
      sub: 'Prepara a caixa de entrada para você colar uma afirmação ou etimologia; a IA verifica a veracidade usando seus léxicos Strong, dicionários e ocorrências reais.',
      fillOnly: true,
      prompt: 'Verifique tecnicamente com meus léxicos Strong, dicionários e ocorrências bíblicas se a seguinte afirmação é verdadeira: "'
    }
  ];
}

async function compressFileToBase64Jpeg(file, maxDim = 1024) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem selecionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 512) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({
          mimeType: 'image/jpeg',
          data: base64,
          label: `${file.name || 'Imagem'} (${w}×${h})`
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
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

function downloadMarkdownFile(filename, content) {
  try {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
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

export function closeGeminiStudioModal() {
  if (typeof activeAiModalClose === 'function') {
    const fn = activeAiModalClose;
    activeAiModalClose = null;
    fn();
  }
}

export function openGeminiStudioModal({
  initialPrompt = '',
  initialMode = '',
  initialView = '',
  autoSend = false,
  docked = false,
  restoreMemory = false,
  onNavigateVerse = null,
  onOpenSettings = null,
  onToast = null
} = {}) {
  closeGeminiStudioModal();
  ensureVisualStudioStyles();
  ensureGeminiUiStyles();
  ensureGeminiModalStyles();

  const savedMem = restoreMemory ? getWorkspaceState('gemini_ai') : null;
  const preferredSessionId = lastActiveSessionId || (savedMem && savedMem.sessionId) || '';
  const savedSession = preferredSessionId ? loadSavedAiSession(preferredSessionId) : null;

  let orchestrator = createGeminiOrchestratorSession(savedSession);
  if (initialMode && ['research', 'socratic', 'documentary'].includes(initialMode)) {
    orchestrator.setStudyMode(initialMode);
  }
  lastActiveSessionId = orchestrator.session.id;

  const validViews = ['chat', 'notebook', 'settings', 'history'];
  let activeView = 'chat';
  if (initialPrompt || initialMode) {
    activeView = 'chat';
  } else if (initialView && validViews.includes(initialView)) {
    activeView = initialView;
  } else if (savedMem && validViews.includes(savedMem.view)) {
    activeView = savedMem.view;
  }

  let primarySection = activeView === 'notebook'
    ? 'notebook'
    : ((savedMem && savedMem.primarySection === 'notebook' && activeView !== 'chat') ? 'notebook' : 'chat');

  let pendingRestoreScroll = (savedMem && activeView === 'chat') ? (Number(savedMem.scrollTop) || 0) : 0;

  let draftText = String(initialPrompt || '');
  let pendingImage = null;
  let maculaAvailable = false;
  let attachMaculaNextTurn = false;
  let isBusy = false;
  let statusInfo = null;
  let errorBanner = '';
  let activeAbort = null;
  let voiceListening = false;
  let recognitionRef = null;
  let notebookHandle = null;
  let activeTopMenu = ''; // '' | 'section' | 'controls'
  let destroyed = false;

  const overlay = document.createElement('div');
  overlay.id = 'gemini-studio-overlay';
  overlay.className = docked ? 'ai-overlay ws-docked-overlay' : 'ai-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'IA');
  overlay.setAttribute('data-bref-skip', '1');
  overlay.innerHTML = `
    <div class="ai-shell-root" id="ai-shell-root"></div>
    <div id="ai-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;
  document.body.appendChild(overlay);

  const shellRootEl = overlay.querySelector('#ai-shell-root');
  const menuHostEl = overlay.querySelector('#ai-menu-host');

  const notify = (msg) => {
    if (typeof onToast === 'function' && msg) onToast(msg);
  };

  function unmountNotebook() {
    if (notebookHandle) {
      try { notebookHandle.destroy(); } catch (err) { /* noop */ }
      notebookHandle = null;
    }
  }

  function openAppGeminiSettings() {
    if (typeof onOpenSettings === 'function') {
      onOpenSettings({ initialTab: 'gemini' });
    } else {
      notify('Abra Configurações no menu principal para configurar a chave da API Gemini.');
    }
  }

  function persistAiWorkspaceState(extra = {}) {
    const mainEl = shellRootEl && shellRootEl.querySelector('#ai-main-scroll');
    patchWorkspaceState('gemini_ai', {
      sessionId: orchestrator.session.id,
      view: activeView,
      primarySection,
      scrollTop: mainEl ? Math.round(mainEl.scrollTop) : 0,
      ...extra
    });
  }

  function closeTopMenus() {
    activeTopMenu = '';
    closeGeminiDropdown(menuHostEl);
    syncUnifiedTopbar();
  }

  function getSecondaryBoxLabel() {
    const cfg = getGeminiConfig();
    const curMotor = MOTOR_BUTTONS.find((m) => m.id === cfg.routingMode) || MOTOR_BUTTONS[0];
    if (activeView === 'settings') return 'Configurações da IA';
    if (activeView === 'history') return 'Estudos Salvos';
    if (primarySection === 'notebook') {
      return `Cadernos • ${curMotor.label}`;
    }
    const curMode = MODE_BUTTONS.find((md) => md.id === orchestrator.session.studyMode) || MODE_BUTTONS[0];
    return `${curMode.label} • ${curMotor.label}`;
  }

  function switchPrimarySection(nextSec) {
    const target = nextSec === 'notebook' ? 'notebook' : 'chat';
    primarySection = target;
    activeView = target;
    persistAiWorkspaceState();
    render();
  }

  function startNewChatSession() {
    stopRequest();
    orchestrator = createGeminiOrchestratorSession(null);
    lastActiveSessionId = orchestrator.session.id;
    errorBanner = '';
    primarySection = 'chat';
    activeView = 'chat';
    persistAiWorkspaceState({ scrollTop: 0 });
    render();
  }

  async function exportCurrentChatMarkdown() {
    const md = exportSessionToMarkdown(orchestrator.session);
    if (!md) return;
    const slug = (orchestrator.session.title || 'estudo-ia').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    const copied = await copyTextSafe(md);
    downloadMarkdownFile(`${slug || 'estudo'}.md`, md);
    notify(copied ? 'Estudo exportado em .md e copiado.' : 'Estudo exportado em .md.');
  }

  function openControlsMenu(preserveScrollTop = 0) {
    activeTopMenu = 'controls';
    syncUnifiedTopbar();

    openGeminiControlsDropdown({
      hostEl: menuHostEl,
      primarySection,
      activeView,
      studyMode: orchestrator.session.studyMode || 'research',
      hasMessages: Boolean(orchestrator.session.messages && orchestrator.session.messages.length),
      preserveScrollTop,
      onBackToPrimary: () => {
        activeView = primarySection;
        persistAiWorkspaceState();
        render();
      },
      onSelectMotor: (nextMotor, scrollY) => {
        updateGeminiConfig({ routingMode: nextMotor });
        orchestrator.session.lastModelId = '';
        if (activeView === 'settings') render();
        else syncUnifiedTopbar();
        openControlsMenu(scrollY);
      },
      onSelectMode: (nextMode, scrollY) => {
        orchestrator.setStudyMode(nextMode);
        updateGeminiConfig({ studyMode: nextMode });
        syncUnifiedTopbar();
        openControlsMenu(scrollY);
      },
      onOpenModeHelp: () => {
        openFeatureHelpPopup(`ai_mode_${orchestrator.session.studyMode || 'research'}`);
      },
      onNewChat: startNewChatSession,
      onToggleHistory: () => {
        activeView = activeView === 'history' ? primarySection : 'history';
        persistAiWorkspaceState();
        render();
      },
      onExportMd: exportCurrentChatMarkdown,
      onNotebookTop: () => {
        if (activeView !== 'notebook') {
          activeView = 'notebook';
          persistAiWorkspaceState();
          render();
          return;
        }
        const nbMount = shellRootEl && shellRootEl.querySelector('#ai-notebook-mount');
        if (nbMount) {
          nbMount.scrollTop = 0;
          nbMount.querySelectorAll('*').forEach((el) => {
            if (el.scrollTop > 0) el.scrollTop = 0;
          });
        }
      },
      onNotebookReload: () => {
        activeView = 'notebook';
        persistAiWorkspaceState();
        render();
      },
      onToggleConfig: (patch) => {
        updateGeminiConfig(patch);
        if (activeView === 'settings') render();
      },
      onToggleSettingsView: () => {
        activeView = activeView === 'settings' ? primarySection : 'settings';
        persistAiWorkspaceState();
        render();
      },
      onOpenAppKeySettings: openAppGeminiSettings,
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleSectionDropdown() {
    if (activeTopMenu === 'section') {
      closeTopMenus();
      return;
    }
    closeTopMenus();
    activeTopMenu = 'section';
    syncUnifiedTopbar();

    openGeminiSectionDropdown({
      hostEl: menuHostEl,
      primarySection,
      msgCount: (orchestrator.session.messages || []).length,
      onSelectSection: switchPrimarySection,
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleControlsDropdown() {
    if (activeTopMenu === 'controls') {
      closeTopMenus();
      return;
    }
    closeTopMenus();
    openControlsMenu(0);
  }

  function syncUnifiedTopbar() {
    if (!docked || destroyed) return;
    const cfg = getGeminiConfig();
    const hasCustom =
      !hasGeminiApiKey() ||
      activeView === 'settings' ||
      activeView === 'history' ||
      cfg.routingMode !== 'auto' ||
      (primarySection === 'chat' && orchestrator.session.studyMode !== 'research');

    setWorkspaceTopbarConfig('gemini_ai', {
      primaryLabel: primarySection === 'notebook' ? 'Notebook' : 'Chat',
      primaryTitle: 'Escolher entre Chat e Notebook',
      primaryHasCaret: true,
      primaryActive: activeTopMenu === 'section',
      onPrimaryClick: toggleSectionDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: primarySection === 'notebook'
        ? 'Controles do Notebook, Motor e Configurações internas da IA'
        : 'Motor, Modo de Estudo, Sessão e Configurações internas da IA',
      secondaryActive: activeTopMenu === 'controls' || activeView === 'settings' || activeView === 'history',
      secondaryHasDot: hasCustom,
      onSecondaryClick: toggleControlsDropdown,
      extraButtons: []
    });
  }

  function stopVoice() {
    if (recognitionRef) {
      try { recognitionRef.stop(); } catch (err) { /* noop */ }
      recognitionRef = null;
    }
    voiceListening = false;
  }

  function stopRequest() {
    if (activeAbort) {
      try { activeAbort.abort(); } catch (err) { /* noop */ }
      activeAbort = null;
    }
    isBusy = false;
    statusInfo = null;
  }

  function closeModal() {
    if (destroyed) return;
    closeFeatureHelpPopup();
    closeGeminiDropdown(menuHostEl);
    persistAiWorkspaceState();
    destroyed = true;
    if (docked) clearWorkspaceTopbarOwner('gemini_ai');
    unmountNotebook();
    stopVoice();
    stopRequest();
    if (typeof window.speechSynthesis !== 'undefined') {
      try { window.speechSynthesis.cancel(); } catch (err) { /* noop */ }
    }
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeAiModalClose === closeModal) activeAiModalClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key !== 'Escape') return;
    if (activeTopMenu) {
      closeTopMenus();
      return;
    }
    if (!docked) closeModal();
  }

  activeAiModalClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  function speakText(text) {
    if (typeof window.speechSynthesis === 'undefined') {
      notify('Síntese de voz não suportada neste aparelho.');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const plain = String(text || '').replace(/[#*_`>\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!plain) return;
      const utt = new SpeechSynthesisUtterance(plain.slice(0, 3000));
      utt.lang = 'pt-BR';
      window.speechSynthesis.speak(utt);
    } catch (err) {
      notify('Não foi possível iniciar a leitura em voz alta.');
    }
  }

  function toggleVoiceInput() {
    if (voiceListening) {
      stopVoice();
      render();
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      notify('Reconhecimento de voz não disponível neste WebView. Use o microfone do teclado Android.');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'pt-BR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognitionRef = rec;
      voiceListening = true;
      render();

      rec.onresult = (ev) => {
        const transcript = ev.results && ev.results[0] && ev.results[0][0]
          ? ev.results[0][0].transcript
          : '';
        if (transcript) {
          draftText = draftText ? `${draftText.trim()} ${transcript.trim()}` : transcript.trim();
        }
        stopVoice();
        render();
      };
      rec.onerror = () => { stopVoice(); render(); };
      rec.onend = () => { voiceListening = false; recognitionRef = null; render(); };
      rec.start();
    } catch (err) {
      stopVoice();
      notify('Não foi possível iniciar o microfone.');
      render();
    }
  }

  async function handleSendPrompt(overrideText = null, { forceMaculaGrounding = false } = {}) {
    if (isBusy || destroyed) return;
    if (!hasGeminiApiKey()) {
      errorBanner = 'Nenhuma chave da API Gemini configurada. Configure sua chave gratuita em Configurações → IA.';
      render();
      return;
    }

    let textToSend = overrideText !== null ? String(overrideText).trim() : draftText.trim();
    const imgToSend = pendingImage;
    if (!textToSend && !imgToSend) return;

    const shouldAttachMacula = (forceMaculaGrounding || attachMaculaNextTurn)
      && !textToSend.includes(MACULA_GROUNDING_MARKER);

    if (shouldAttachMacula) {
      const p = getCurrentPassageMeta();
      const grounding = await buildMaculaAiGroundingText(p.book, p.chapter, p.verse).catch(() => '');
      if (destroyed) return;
      if (grounding) {
        textToSend = `${textToSend}\n\n${grounding}`;
      } else if (forceMaculaGrounding) {
        notify('Banco macula_bible.db ainda não encontrado em EstudoBiblico/Bancos/MACULA/.');
        return;
      }
      attachMaculaNextTurn = false;
    }

    draftText = '';
    pendingImage = null;
    errorBanner = '';
    primarySection = 'chat';
    activeView = 'chat';
    isBusy = true;
    statusInfo = { phase: 'thinking', modelLabel: 'Selecionando motor gratuito...' };
    activeAbort = new AbortController();
    render();
    scrollMessagesToBottom();

    try {
      const reply = await orchestrator.sendTurn({
        userText: textToSend,
        imageAttachment: imgToSend,
        signal: activeAbort.signal,
        onStatus: (st) => {
          if (destroyed) return;
          statusInfo = st;
          render();
          scrollMessagesToBottom();
        }
      });

      if (destroyed) return;
      isBusy = false;
      statusInfo = null;
      activeAbort = null;
      lastActiveSessionId = orchestrator.session.id;
      persistAiWorkspaceState();
      render();
      scrollMessagesToBottom();

      if (getGeminiConfig().speakResponses && reply && reply.text) {
        speakText(reply.text);
      }
    } catch (err) {
      if (destroyed) return;
      isBusy = false;
      statusInfo = null;
      activeAbort = null;
      errorBanner = (err && err.code === 'ABORTED')
        ? 'Consulta cancelada.'
        : ((err && err.message) || 'Erro inesperado ao consultar a IA.');
      render();
      scrollMessagesToBottom();
    }
  }

  function scrollMessagesToBottom() {
    window.requestAnimationFrame(() => {
      const main = shellRootEl && shellRootEl.querySelector('#ai-main-scroll');
      if (main) main.scrollTop = main.scrollHeight;
    });
  }

  function buildChatBodyHtml() {
    const msgs = orchestrator.session.messages || [];
    const passage = getCurrentPassageMeta();

    const noKeyBanner = !hasGeminiApiKey()
      ? `
        <section class="vs-card" style="max-width:780px;width:100%;margin:0 auto;border-color:var(--accent);">
          <div class="vs-card-title">Chave gratuita do Gemini não configurada</div>
          <p style="margin:0;font-size:13.5px;color:var(--text-muted);line-height:1.5;">
            Gere uma chave gratuita (Free Tier) em <strong>aistudio.google.com</strong> (sem cadastrar cartão) e guarde-a em <strong>Configurações → IA</strong>.
          </p>
          <div>
            <button type="button" class="vs-chip-btn is-active" data-ai-open-app-settings="1">Configurar Chave em Configurações → IA</button>
          </div>
        </section>
      `
      : '';

    const welcomeHtml = !msgs.length
      ? `
        <section class="vs-card" style="max-width:780px;width:100%;margin:0 auto;">
          <div class="vs-card-head">
            <span class="vs-card-title">Pesquisa assistida • ${escapeHtml(passage.verseRef)}</span>
            <span style="font-size:12px;color:var(--text-muted);">Free Tier • Acervo Local${maculaAvailable ? ' + MACULA' : ''}</span>
          </div>
          <div style="font-size:13.5px;color:var(--text-muted);line-height:1.5;">
            Consulta suas Bíblias, banco MACULA (AT/NT, sintaxe, falantes e condicionais), comentários, dicionários Strong, genealogias, mapas, fotos aéreas de 1925, cronologia, referências cruzadas e profecias. Escolha um ponto de partida ou digite abaixo:
          </div>
          <div class="ai-shortcuts-grid">
            ${buildQuickPrompts(passage).map((q, idx) => `
              <button type="button" class="ai-shortcut-btn" data-ai-shortcut="${idx}">
                <span class="ai-shortcut-title">${escapeHtml(q.title)}</span>
                <span class="ai-shortcut-sub">${escapeHtml(q.sub)}</span>
              </button>
            `).join('')}
          </div>
        </section>
      `
      : '';

    const msgsHtml = msgs.map((m, idx) => {
      const isUser = m.role === 'user';
      const trace = Array.isArray(m.toolTrace) ? m.toolTrace : [];
      const widgets = Array.isArray(m.widgets) ? m.widgets : [];

      return `
        <article class="ai-msg ${isUser ? 'ai-msg--user' : 'ai-msg--model'}">
          <div class="ai-msg-head">
            <span class="ai-msg-role">${isUser ? 'Você' : `IA${m.modelId ? ` • ${escapeHtml(m.modelId)}` : ''}`}</span>
            <div class="vs-seg-row">
              ${!isUser ? `<button type="button" class="vs-chip-btn" data-ai-copy-msg="${idx}" style="padding:2px 8px;font-size:11px;">Copiar</button>` : ''}
              ${!isUser ? `<button type="button" class="vs-chip-btn" data-ai-speak-msg="${idx}" style="padding:2px 8px;font-size:11px;">Ouvir</button>` : ''}
            </div>
          </div>

          ${m.hasImage && m.imageLabel ? `<div style="font-size:12px;color:var(--accent);font-weight:600;">Imagem anexada: ${escapeHtml(m.imageLabel)}</div>` : ''}

          ${trace.length ? `
            <details class="ai-trace-box">
              <summary style="cursor:pointer;font-weight:600;">
                ${trace.length} ferramenta(s) local(is) consultada(s)
              </summary>
              <div style="margin-top:5px;display:flex;flex-direction:column;gap:3px;">
                ${trace.map((t) => `<div>${t.ok ? '&#10003;' : '&#8212;'} ${escapeHtml(t.label)} <span style="opacity:0.7;">(${t.ms}ms)</span></div>`).join('')}
              </div>
            </details>
          ` : ''}

          ${isUser
            ? renderUserMessageBodyHtml(m.text)
            : renderGeminiMarkdown(m.text)}

          ${widgets.map((w) => renderVisualWidgetHtml(w)).join('')}
        </article>
      `;
    }).join('');

    let statusHtml = '';
    if (isBusy && statusInfo) {
      let detailLine = statusInfo.message || statusInfo.modelLabel || 'Processando...';
      if (statusInfo.phase === 'tools' && Array.isArray(statusInfo.tools)) {
        detailLine = `Consultando fontes (passo ${statusInfo.step}): ${statusInfo.tools.join(' • ')}`;
      } else if (statusInfo.phase === 'synthesizing') {
        detailLine = `Consolidando dados com ${statusInfo.modelId || 'IA'}...`;
      } else if (statusInfo.phase === 'thinking') {
        detailLine = `Analisando pedido com ${statusInfo.modelLabel || 'IA'}...`;
      }
      statusHtml = `
        <div class="ai-status-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="color:var(--accent);">Processando pesquisa...</strong>
            <button type="button" class="vs-chip-btn" id="ai-btn-stop" style="padding:3px 9px;font-size:11.2px;">Cancelar</button>
          </div>
          <div style="font-size:13px;color:var(--text-muted);">${escapeHtml(detailLine)}</div>
        </div>
      `;
    }

    const errHtml = errorBanner
      ? `
        <div class="vs-card" style="max-width:780px;width:100%;margin:0 auto;border-color:#b91c1c;color:#b91c1c;font-size:13.5px;font-weight:600;">
          <div>${escapeHtml(errorBanner)}</div>
          ${!hasGeminiApiKey() ? '<div><button type="button" class="vs-chip-btn is-active" data-ai-open-app-settings="1">Abrir Configurações → IA</button></div>' : ''}
        </div>
      `
      : '';

    return noKeyBanner + welcomeHtml + msgsHtml + statusHtml + errHtml;
  }

  function buildSettingsBodyHtml() {
    const cfg = getGeminiConfig();
    const usage = getDailyUsageSnapshot();
    const backTarget = primarySection === 'notebook' ? 'notebook' : 'chat';
    const backLabel = primarySection === 'notebook' ? 'Voltar ao Notebook' : 'Voltar ao Chat';

    return `
      <div class="ai-panel-wrap">
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Motor Gratuito e Comportamento</span>
            <button type="button" class="vs-chip-btn" data-ai-view="${backTarget}">${escapeHtml(backLabel)}</button>
          </div>
          <div style="font-size:13px;color:var(--text-muted);">Escolha o motor padrão (também trocável na segunda caixa do topo):</div>
          <div class="vs-seg-row">
            ${MOTOR_BUTTONS.map((m) => `
              <button type="button" class="vs-chip-btn${cfg.routingMode === m.id ? ' is-active' : ''}" data-ai-cfg-motor="${m.id}" title="${escapeHtml(m.title)}">
                ${escapeHtml(m.label)}
              </button>
            `).join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
            <label class="vs-toggle-label">
              <input type="checkbox" id="ai-cfg-cascade" ${cfg.fallbackCascade ? 'checked' : ''} />
              <span>Cascata automática (se um modelo atingir limite 429, troca para o próximo gratuito)</span>
            </label>
            <label class="vs-toggle-label">
              <input type="checkbox" id="ai-cfg-web" ${cfg.allowOpenWebLookup ? 'checked' : ''} />
              <span>Permitir pesquisa aberta gratuita (Wikipedia PT/EN para arqueologia e história)</span>
            </label>
            <label class="vs-toggle-label">
              <input type="checkbox" id="ai-cfg-ui" ${cfg.autoControlUi ? 'checked' : ''} />
              <span>Permitir que a IA controle a interface do app (leitor, mapa, fotos, cronologia)</span>
            </label>
            <label class="vs-toggle-label">
              <input type="checkbox" id="ai-cfg-speak" ${cfg.speakResponses ? 'checked' : ''} />
              <span>Ler respostas automaticamente em voz alta (TTS)</span>
            </label>
          </div>
          <div style="margin-top:6px;padding-top:10px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <span style="font-size:13px;color:var(--text-muted);">
              Chave de API: <strong>${hasGeminiApiKey() ? 'Configurada' : 'Não configurada'}</strong> (gerenciada em Configurações → IA).
            </span>
            <button type="button" class="vs-chip-btn" data-ai-open-app-settings="1">Gerenciar Chave nas Configurações</button>
          </div>
        </section>

        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Consumo Hoje no Free Tier (${escapeHtml(usage.date)})</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;">
            ${FREE_TIER_MODELS.map((m) => {
              const u = usage.byModel[m.id] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
              return `
                <div style="padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
                  <strong style="color:var(--accent);">${escapeHtml(m.id)}</strong>
                  <div style="margin-top:4px;">Requisições: <strong>${u.requests}</strong> (ref. ~${m.estDailyLimit}/dia)</div>
                  <div style="color:var(--text-muted);font-size:12px;">Tokens: ${(u.inputTokens + u.outputTokens).toLocaleString('pt-BR')}${u.cachedTokens ? ` • Cache: ${u.cachedTokens.toLocaleString('pt-BR')}` : ''}</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function buildHistoryBodyHtml() {
    const sessions = listSavedAiSessions();
    const modeLbl = { research: 'Pesquisa', socratic: 'Socrático', documentary: 'Documentário' };
    const backTarget = primarySection === 'notebook' ? 'notebook' : 'chat';
    const backLabel = primarySection === 'notebook' ? 'Voltar ao Notebook' : 'Voltar ao Chat';

    return `
      <div class="ai-panel-wrap">
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Estudos Salvos (${sessions.length})</span>
            <button type="button" class="vs-chip-btn" data-ai-view="${backTarget}">${escapeHtml(backLabel)}</button>
          </div>
          ${sessions.length ? `
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${sessions.map((s) => `
                <article style="padding:11px 12px;border-radius:9px;border:1px solid ${s.id === orchestrator.session.id ? 'var(--accent)' : 'var(--border)'};background:var(--bg-app);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="min-width:0;flex:1;">
                    <strong style="font-size:14px;">${escapeHtml(s.title)}</strong>
                    <div style="font-size:12.5px;color:var(--text-muted);">
                      ${escapeHtml(modeLbl[s.studyMode] || 'Pesquisa')} • ${s.messageCount} msg(s) • ${new Date(s.updatedAt).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div class="vs-seg-row">
                    <button type="button" class="vs-chip-btn is-active" data-ai-load-sess="${escapeHtml(s.id)}">Abrir</button>
                    <button type="button" class="vs-chip-btn" data-ai-del-sess="${escapeHtml(s.id)}">&times;</button>
                  </div>
                </article>
              `).join('')}
            </div>
          ` : '<div style="font-size:13.5px;color:var(--text-muted);padding:10px 0;">Nenhum estudo salvo ainda.</div>'}
        </section>
      </div>
    `;
  }

  function render() {
    if (destroyed || !shellRootEl) return;
    unmountNotebook();

    const cfg = getGeminiConfig();
    const passage = getCurrentPassageMeta();
    const curMotor = MOTOR_BUTTONS.find((m) => m.id === cfg.routingMode) || MOTOR_BUTTONS[0];
    const isNotebook = activeView === 'notebook';

    let bodyHtml = '';
    if (!isNotebook) {
      if (activeView === 'settings') bodyHtml = buildSettingsBodyHtml();
      else if (activeView === 'history') bodyHtml = buildHistoryBodyHtml();
      else bodyHtml = buildChatBodyHtml();
    }

    const subtitleText = isNotebook
      ? `${passage.verseRef} • Cadernos de Fontes`
      : `${passage.verseRef} • Motor: ${curMotor.label}`;

    shellRootEl.innerHTML = `
      <header class="ai-header${docked ? ' hidden' : ''}">
        <div class="ai-header-left">
          <button type="button" class="vs-back-btn" id="ai-btn-close" aria-label="Fechar IA">${renderUiIcon('chevronLeft', { size: 18 })}</button>
          <div class="vs-title-wrap">
            <div class="vs-title">IA</div>
            <div class="vs-subtitle">${escapeHtml(subtitleText)}</div>
          </div>
        </div>
        <div class="ai-header-actions">
          <button type="button" class="vs-chip-btn ai-icon-chip${activeView === 'chat' ? ' is-active' : ''}" data-ai-view="chat">
            ${renderUiIcon('geminiAi', { size: 14 })}<span>Chat</span>
          </button>
          <button type="button" class="vs-chip-btn ai-icon-chip${isNotebook ? ' is-active' : ''}" data-ai-view="notebook" title="Cadernos de estudo com fontes do acervo e atalho Gemini Notebook">
            ${renderUiIcon('notebook', { size: 14 })}<span>Notebook</span>
          </button>
          ${!isNotebook ? `
            <button type="button" class="vs-chip-btn ai-icon-chip" id="ai-btn-new">
              ${renderUiIcon('plus', { size: 14 })}<span>Novo</span>
            </button>
          ` : ''}
          <button type="button" class="vs-chip-btn ai-icon-chip${activeView === 'history' ? ' is-active' : ''}" data-ai-view="${activeView === 'history' ? 'chat' : 'history'}">
            ${renderUiIcon('history', { size: 14 })}<span>Salvos</span>
          </button>
          ${activeView === 'chat' && orchestrator.session.messages.length ? `
            <button type="button" class="vs-chip-btn ai-icon-chip" id="ai-btn-export" title="Exportar estudo em Markdown">
              ${renderUiIcon('exportDoc', { size: 14 })}<span>.MD</span>
            </button>
          ` : ''}
          <button type="button" class="vs-chip-btn ai-icon-chip${activeView === 'settings' ? ' is-active' : ''}" data-ai-view="${activeView === 'settings' ? 'chat' : 'settings'}" aria-label="Configurações da IA" title="Configurações da IA">
            ${renderUiIcon('settings', { size: 15 })}
          </button>
        </div>
      </header>

      ${activeView === 'chat' ? `
        <div class="ai-toolbar${docked ? ' hidden' : ''}">
          <div class="ai-pill-group">
            <span class="ai-pill-lbl">Motor</span>
            ${MOTOR_BUTTONS.map((m) => `
              <button type="button" class="vs-chip-btn${cfg.routingMode === m.id ? ' is-active' : ''}" data-ai-motor="${m.id}" title="${escapeHtml(m.title)}">
                ${escapeHtml(m.label)}
              </button>
            `).join('')}
          </div>
          <div class="ai-pill-group">
            <span class="ai-pill-lbl">Modo</span>
            ${MODE_BUTTONS.map((md) => `
              <button type="button" class="vs-chip-btn${orchestrator.session.studyMode === md.id ? ' is-active' : ''}" data-ai-mode="${md.id}" title="Toque novamente quando ativo para ver a explicação">
                ${escapeHtml(md.label)}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${isNotebook
        ? '<div class="nb-mount" id="ai-notebook-mount"></div>'
        : `<main class="ai-main" id="ai-main-scroll">${bodyHtml}</main>`}

      ${activeView === 'chat' ? `
        <footer class="ai-composer">
          ${pendingImage ? `
            <div class="ai-attach-preview">
              <span>${escapeHtml(pendingImage.label)}</span>
              <button type="button" class="vs-chip-btn" id="ai-btn-clear-img">Remover</button>
            </div>
          ` : ''}
          ${maculaAvailable && attachMaculaNextTurn ? `
            <div class="ai-attach-preview">
              <span>Grounding MACULA ativo para ${escapeHtml(passage.verseRef)} (morfologia, sintaxe, falantes e condicionais)</span>
              <button type="button" class="vs-chip-btn" id="ai-btn-clear-macula">Remover</button>
            </div>
          ` : ''}
          <div class="ai-composer-row">
            <input type="file" id="ai-file-input" accept="image/*" style="display:none;" />
            <button type="button" class="vs-chip-btn ai-icon-chip" id="ai-btn-img" title="Fotografar livro ou anexar imagem" ${isBusy ? 'disabled' : ''}>
              ${renderUiIcon('camera', { size: 17 })}
            </button>
            <button type="button" class="vs-chip-btn ai-icon-chip${voiceListening ? ' ai-voice-active' : ''}" id="ai-btn-voice" title="Ditar pergunta por voz" ${isBusy ? 'disabled' : ''}>
              ${renderUiIcon('mic', { size: 17 })}
            </button>
            ${maculaAvailable ? `
              <button type="button" class="vs-chip-btn${attachMaculaNextTurn ? ' is-active' : ''}" id="ai-btn-macula-toggle" title="Anexar dados verificados do banco MACULA (${escapeHtml(passage.verseRef)}) à próxima pergunta" ${isBusy ? 'disabled' : ''} style="padding:0 9px;font-size:11.8px;min-height:36px;">
                MACULA
              </button>
            ` : ''}
            <textarea
              class="ai-textarea"
              id="ai-input-box"
              rows="1"
              placeholder="Pergunte sobre o texto, peça análises, mapas ou controle o app..."
              ${isBusy ? 'disabled' : ''}
            >${escapeHtml(draftText)}</textarea>
            <button type="button" class="vs-chip-btn is-active" id="ai-btn-send" ${isBusy ? 'disabled' : ''}>
              ${isBusy ? '...' : 'Enviar'}
            </button>
          </div>
        </footer>
      ` : ''}
    `;

    bindEvents();
    syncUnifiedTopbar();

    if (isNotebook) {
      const nbMount = shellRootEl.querySelector('#ai-notebook-mount');
      if (nbMount) {
        notebookHandle = mountGeminiNotebookView({
          containerEl: nbMount,
          onOpenSettings: openAppGeminiSettings,
          onToast: notify
        });

        nbMount.addEventListener('click', (ev) => {
          const jumpBtn = ev.target.closest('[data-ai-jump]');
          if (!jumpBtn) return;
          const [book, chapter, verse] = (jumpBtn.getAttribute('data-ai-jump') || '').split(':').map(Number);
          if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
            closeModal();
            onNavigateVerse({ book, chapter, verse: verse || 1 });
          }
        });
      }
    }
  }

  function bindEvents() {
    if (!shellRootEl) return;

    shellRootEl.querySelector('#ai-btn-close')?.addEventListener('click', closeModal);
    shellRootEl.querySelector('#ai-btn-new')?.addEventListener('click', startNewChatSession);
    shellRootEl.querySelector('#ai-btn-export')?.addEventListener('click', exportCurrentChatMarkdown);

    shellRootEl.querySelectorAll('[data-ai-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextView = btn.getAttribute('data-ai-view') || 'chat';
        if (nextView === activeView) return;
        if (nextView === 'chat' || nextView === 'notebook') {
          primarySection = nextView;
        }
        activeView = nextView;
        persistAiWorkspaceState();
        render();
      });
    });

    shellRootEl.querySelectorAll('[data-ai-open-app-settings]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openAppGeminiSettings();
      });
    });

    shellRootEl.querySelectorAll('[data-ai-motor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMotor = btn.getAttribute('data-ai-motor') || 'auto';
        updateGeminiConfig({ routingMode: nextMotor });
        orchestrator.session.lastModelId = '';
        render();
      });
    });

    shellRootEl.querySelectorAll('[data-ai-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-ai-mode') || 'research';
        if (nextMode === orchestrator.session.studyMode) {
          openFeatureHelpPopup(`ai_mode_${nextMode}`);
          return;
        }
        orchestrator.setStudyMode(nextMode);
        updateGeminiConfig({ studyMode: nextMode });
        render();
      });
    });

    const prompts = buildQuickPrompts(getCurrentPassageMeta());
    shellRootEl.querySelectorAll('[data-ai-shortcut]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ai-shortcut'));
        const item = prompts[idx];
        if (!item) return;
        if (item.fillOnly) {
          draftText = item.prompt;
          render();
          const inp = shellRootEl.querySelector('#ai-input-box');
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        } else if (item.maculaGrounding) {
          handleSendPrompt(item.prompt, { forceMaculaGrounding: true });
        } else {
          handleSendPrompt(item.prompt);
        }
      });
    });

    const mainScroll = shellRootEl.querySelector('#ai-main-scroll');
    if (mainScroll) {
      mainScroll.addEventListener('scroll', () => {
        if (!destroyed && activeView === 'chat') {
          persistAiWorkspaceState({ scrollTop: Math.round(mainScroll.scrollTop) });
        }
      }, { passive: true });

      mainScroll.onclick = async (ev) => {
        if (ev.target.closest('#ai-btn-stop')) {
          stopRequest();
          render();
          return;
        }
        const jumpBtn = ev.target.closest('[data-ai-jump]');
        if (jumpBtn) {
          const [book, chapter, verse] = (jumpBtn.getAttribute('data-ai-jump') || '').split(':').map(Number);
          if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
            closeModal();
            onNavigateVerse({ book, chapter, verse: verse || 1 });
          }
          return;
        }
        const copyBtn = ev.target.closest('[data-ai-copy-msg]');
        if (copyBtn) {
          const idx = Number(copyBtn.getAttribute('data-ai-copy-msg'));
          const msg = orchestrator.session.messages[idx];
          if (msg && msg.text) {
            const ok = await copyTextSafe(msg.text);
            notify(ok ? 'Texto copiado.' : 'Não foi possível copiar.');
          }
          return;
        }
        const speakBtn = ev.target.closest('[data-ai-speak-msg]');
        if (speakBtn) {
          const idx = Number(speakBtn.getAttribute('data-ai-speak-msg'));
          const msg = orchestrator.session.messages[idx];
          if (msg && msg.text) speakText(msg.text);
          return;
        }
        const loadSessBtn = ev.target.closest('[data-ai-load-sess]');
        if (loadSessBtn) {
          const sid = loadSessBtn.getAttribute('data-ai-load-sess') || '';
          const rec = loadSavedAiSession(sid);
          if (rec) {
            stopRequest();
            orchestrator = createGeminiOrchestratorSession(rec);
            lastActiveSessionId = rec.id;
            primarySection = 'chat';
            activeView = 'chat';
            persistAiWorkspaceState({ scrollTop: 0 });
            render();
            scrollMessagesToBottom();
          }
          return;
        }
        const delSessBtn = ev.target.closest('[data-ai-del-sess]');
        if (delSessBtn) {
          const sid = delSessBtn.getAttribute('data-ai-del-sess') || '';
          deleteSavedAiSession(sid);
          if (sid === orchestrator.session.id) {
            orchestrator = createGeminiOrchestratorSession(null);
            lastActiveSessionId = orchestrator.session.id;
            persistAiWorkspaceState({ scrollTop: 0 });
          }
          render();
        }
      };
    }

    const inputEl = shellRootEl.querySelector('#ai-input-box');
    inputEl?.addEventListener('input', () => { draftText = inputEl.value || ''; });
    inputEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        handleSendPrompt();
      }
    });
    shellRootEl.querySelector('#ai-btn-send')?.addEventListener('click', () => handleSendPrompt());
    shellRootEl.querySelector('#ai-btn-voice')?.addEventListener('click', toggleVoiceInput);

    shellRootEl.querySelector('#ai-btn-macula-toggle')?.addEventListener('click', () => {
      attachMaculaNextTurn = !attachMaculaNextTurn;
      render();
    });
    shellRootEl.querySelector('#ai-btn-clear-macula')?.addEventListener('click', () => {
      attachMaculaNextTurn = false;
      render();
    });

    const fileInput = shellRootEl.querySelector('#ai-file-input');
    shellRootEl.querySelector('#ai-btn-img')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      try {
        pendingImage = await compressFileToBase64Jpeg(f, 1024);
        render();
      } catch (err) {
        notify(err && err.message ? err.message : 'Erro ao carregar imagem.');
      }
    });
    shellRootEl.querySelector('#ai-btn-clear-img')?.addEventListener('click', () => {
      pendingImage = null;
      render();
    });

    shellRootEl.querySelectorAll('[data-ai-cfg-motor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        updateGeminiConfig({ routingMode: btn.getAttribute('data-ai-cfg-motor') || 'auto' });
        render();
      });
    });
    shellRootEl.querySelector('#ai-cfg-cascade')?.addEventListener('change', (ev) => updateGeminiConfig({ fallbackCascade: Boolean(ev.target.checked) }));
    shellRootEl.querySelector('#ai-cfg-web')?.addEventListener('change', (ev) => updateGeminiConfig({ allowOpenWebLookup: Boolean(ev.target.checked) }));
    shellRootEl.querySelector('#ai-cfg-ui')?.addEventListener('change', (ev) => updateGeminiConfig({ autoControlUi: Boolean(ev.target.checked) }));
    shellRootEl.querySelector('#ai-cfg-speak')?.addEventListener('change', (ev) => updateGeminiConfig({ speakResponses: Boolean(ev.target.checked) }));
  }

  persistAiWorkspaceState();
  render();

  isMaculaReady()
    .then((ready) => {
      if (destroyed) return;
      if (maculaAvailable !== Boolean(ready)) {
        maculaAvailable = Boolean(ready);
        if (activeView === 'chat') render();
      }
    })
    .catch(() => {});

  if (activeView === 'chat') {
    if (autoSend && initialPrompt && hasGeminiApiKey()) {
      handleSendPrompt(initialPrompt);
    } else if (pendingRestoreScroll > 0) {
      const y = pendingRestoreScroll;
      pendingRestoreScroll = 0;
      window.requestAnimationFrame(() => {
        const main = shellRootEl && shellRootEl.querySelector('#ai-main-scroll');
        if (main) main.scrollTop = y;
      });
    } else if (orchestrator.session.messages.length) {
      scrollMessagesToBottom();
    }
  }
}

// FIM gemini-studio-modal.js
