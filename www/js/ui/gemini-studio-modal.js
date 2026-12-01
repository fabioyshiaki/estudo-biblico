import { store } from '../core/store.js';
import { formatReference, getBookName } from '../core/canon.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  updateGeminiConfig,
  hasGeminiApiKey,
  getDailyUsageSnapshot
} from '../ai/gemini-config.js';
import { testGeminiConnection } from '../ai/gemini-client.js';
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
import { escapeHtml, ensureVisualStudioStyles } from './visual-studio-renderers.js';

let activeAiModalClose = null;
let lastActiveSessionId = '';

const MOTOR_BUTTONS = [
  { id: 'auto', label: 'Auto', title: 'Escolhe automaticamente entre Forte, Médio e Simples' },
  { id: 'gemini-4-hydrogen', label: 'Forte', title: 'Gemini 4 Hydrogen (Gratuito • Raciocínio profundo)' },
  { id: 'gemini-3.8-flash', label: 'Médio', title: 'Gemini 3.8 Flash (Gratuito • Equilibrado para ferramentas)' },
  { id: 'gemini-3.5-flash-lite', label: 'Simples', title: 'Gemini 3.5 Flash-Lite (Gratuito • Rápido e cota ampla)' }
];

const MODE_BUTTONS = [
  { id: 'research', label: 'Pesquisa' },
  { id: 'socratic', label: 'Socrático' },
  { id: 'documentary', label: 'Documentário' }
];

function ensureGeminiModalStyles() {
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
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
    }
    .ai-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      background: var(--bg-surface, #ffffff);
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.12));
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
    .ai-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      background: var(--bg-surface, #ffffff);
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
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
      font-weight: 800;
      color: var(--text-muted, #626d7a);
      margin-right: 2px;
      text-transform: uppercase;
    }
    .ai-main {
      flex: 1;
      overflow-y: auto;
      padding: 12px 12px 18px;
      display: flex;
      flex-direction: column;
      gap: 11px;
      -webkit-overflow-scrolling: touch;
    }
    .ai-shortcuts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 7px;
    }
    .ai-shortcut-btn {
      padding: 9px 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .ai-shortcut-btn:active { transform: scale(0.98); }
    .ai-shortcut-title { font-size: 12.6px; font-weight: 800; color: var(--accent, #2561a0); }
    .ai-shortcut-sub { font-size: 11.2px; color: var(--text-muted, #626d7a); line-height: 1.3; }
    .ai-msg {
      padding: 11px 12px;
      border-radius: 13px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.11));
      display: flex;
      flex-direction: column;
      gap: 7px;
      max-width: 960px;
      width: 100%;
      margin: 0 auto;
    }
    .ai-msg--user {
      background: rgba(37, 97, 160, 0.09);
      border-color: rgba(37, 97, 160, 0.25);
    }
    .ai-msg--model {
      background: var(--bg-surface, #ffffff);
    }
    .ai-msg-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11.2px;
      color: var(--text-muted, #626d7a);
    }
    .ai-msg-role { font-weight: 900; color: var(--accent, #2561a0); }
    .ai-trace-box {
      padding: 6px 9px;
      border-radius: 8px;
      background: var(--bg-app, #f7f5f0);
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      font-size: 11.4px;
      color: var(--text-muted, #626d7a);
    }
    .ai-status-card {
      max-width: 960px;
      width: 100%;
      margin: 0 auto;
      padding: 11px 12px;
      border-radius: 12px;
      border: 1.5px solid var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.6px;
    }
    .ai-composer {
      flex-shrink: 0;
      padding: 8px 10px 10px;
      background: var(--bg-surface, #ffffff);
      border-top: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ai-composer-row {
      display: flex;
      align-items: flex-end;
      gap: 7px;
      max-width: 960px;
      width: 100%;
      margin: 0 auto;
    }
    .ai-textarea {
      flex: 1;
      min-height: 42px;
      max-height: 125px;
      padding: 9px 11px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.18));
      background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b);
      font-family: inherit;
      font-size: 13.8px;
      line-height: 1.38;
      resize: none;
    }
    .ai-attach-preview {
      max-width: 960px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 9px;
      border-radius: 8px;
      background: rgba(13, 148, 136, 0.12);
      border: 1px solid rgba(13, 148, 136, 0.35);
      font-size: 12px;
      font-weight: 700;
    }
    .ai-panel-wrap {
      max-width: 780px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .ai-voice-active {
      background: #e11d48 !important;
      color: #ffffff !important;
      border-color: #e11d48 !important;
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

function buildQuickPrompts(p) {
  return [
    {
      title: 'Mesa Redonda (Comentários)',
      sub: `Comparar comentários locais sobre ${p.verseRef}`,
      prompt: `Faça uma Mesa Redonda Teológica consultando meus comentários locais sobre ${p.verseRef}. Destaque consensos, divergências entre autores e monte uma tabela comparativa com citações literais.`
    },
    {
      title: 'Dossiê Completo do Capítulo',
      sub: `Estudo integrado de ${p.chapRef}`,
      prompt: `Monte um dossiê completo de ${p.chapRef} cruzando: texto bíblico local, estrutura literária do livro, termos-chave no dicionário/Strong, comentários instalados, pessoas, locais no mapa e cronologia. Use renderizar_visual do tipo dossie.`
    },
    {
      title: 'Raio-X de Traduções',
      sub: `Comparar traduções + Strong de ${p.verseRef}`,
      prompt: `Faça um Raio-X de Traduções de ${p.verseRef}: busque o versículo nas minhas traduções principais com códigos Strong, consulte o léxico para as palavras-chave e explique tecnicamente as diferenças em uma tabela.`
    },
    {
      title: 'Quiasmo e Estrutura Retórica',
      sub: `Diagramar estrutura de ${p.chapRef}`,
      prompt: `Leia ${p.chapRef} na minha Bíblia ativa, analise sua estrutura retórica/literária (quiasmos A-B-C-B'-A' ou paralelismos) e renderize um diagrama visual colorido com renderizar_visual do tipo quiasmo.`
    },
    {
      title: 'Profecias & Tradições',
      sub: `Consultar base Payne para ${p.bookName}`,
      prompt: `Consulte o catálogo de profecias de Payne para ${p.chapRef} (ou para o livro de ${p.bookName}), cruze com meus comentários locais e compare as leituras das diferentes tradições teológicas e dados arqueológicos.`
    },
    {
      title: 'Foto Aérea 1925 + Mapa',
      sub: `Inspeção topográfica de ${p.chapRef}`,
      prompt: `Identifique os locais de ${p.chapRef}, verifique no mapa suas coordenadas e procure uma foto aérea histórica de 1925 enviando a imagem para sua análise visual topográfica do relevo em relação ao texto bíblico.`
    },
    {
      title: 'Enquanto Isso no Mundo',
      sub: `Sincronizador histórico de ${p.chapRef}`,
      prompt: `Consulte a cronologia local de ${p.chapRef}, identifique o período exato e pesquise fontes históricas abertas para montar uma tabela "Enquanto Isso no Mundo" com impérios, governantes e inscrições extrabíblicas contemporâneas.`
    },
    {
      title: 'Linhagens e Pessoas',
      sub: `Rede relacional de ${p.chapRef}`,
      prompt: `Consulte na base Theographic as pessoas que aparecem em ${p.chapRef} e suas famílias/grupos, e monte um grafo relacional visual (renderizar_visual tipo grafo) mostrando alianças, parentescos e opositores.`
    },
    {
      title: 'Ecos Intertextuais (XRefs)',
      sub: `Conexões de ${p.verseRef}`,
      prompt: `Consulte as referências cruzadas OpenBible de ${p.verseRef} com o texto literal das principais conexões e classifique cada ligação (citação direta, alusão, tipologia ou cumprimento profético).`
    },
    {
      title: 'Fact-Checker Exegético',
      sub: 'Checar etimologia ou afirmação de sermão',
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
  onNavigateVerse = null,
  onToast = null
} = {}) {
  closeGeminiStudioModal();
  ensureVisualStudioStyles();
  ensureGeminiUiStyles();
  ensureGeminiModalStyles();

  const savedInitial = lastActiveSessionId ? loadSavedAiSession(lastActiveSessionId) : null;
  let orchestrator = createGeminiOrchestratorSession(savedInitial);
  if (initialMode && ['research', 'socratic', 'documentary'].includes(initialMode)) {
    orchestrator.setStudyMode(initialMode);
  }
  lastActiveSessionId = orchestrator.session.id;

  let activeView = hasGeminiApiKey() ? 'chat' : 'settings'; // 'chat' | 'settings' | 'history'
  let draftText = String(initialPrompt || '');
  let pendingImage = null;
  let isBusy = false;
  let statusInfo = null;
  let errorBanner = '';
  let activeAbort = null;
  let showKeyPlain = false;
  let testResultMsg = '';
  let isTestingKey = false;
  let voiceListening = false;
  let recognitionRef = null;
  let destroyed = false;

  const overlay = document.createElement('div');
  overlay.id = 'gemini-studio-overlay';
  overlay.className = 'ai-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Assistente IA Gemini');
  overlay.setAttribute('data-bref-skip', '1');
  document.body.appendChild(overlay);

  const notify = (msg) => {
    if (typeof onToast === 'function' && msg) onToast(msg);
  };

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
    destroyed = true;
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
    if (ev.key === 'Escape') closeModal();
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
      rec.onerror = () => {
        stopVoice();
        render();
      };
      rec.onend = () => {
        voiceListening = false;
        recognitionRef = null;
        render();
      };
      rec.start();
    } catch (err) {
      stopVoice();
      notify('Não foi possível iniciar o microfone.');
      render();
    }
  }

  async function handleSendPrompt(overrideText = null) {
    if (isBusy || destroyed) return;
    if (!hasGeminiApiKey()) {
      activeView = 'settings';
      errorBanner = 'Cole sua chave gratuita do Google AI Studio para começar.';
      render();
      return;
    }

    const textToSend = overrideText !== null ? String(overrideText).trim() : draftText.trim();
    const imgToSend = pendingImage;
    if (!textToSend && !imgToSend) return;

    draftText = '';
    pendingImage = null;
    errorBanner = '';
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
      if (err && err.code === 'ABORTED') {
        errorBanner = 'Consulta cancelada.';
      } else {
        errorBanner = (err && err.message) || 'Erro inesperado ao consultar o Gemini.';
      }
      render();
      scrollMessagesToBottom();
    }
  }

  function scrollMessagesToBottom() {
    window.requestAnimationFrame(() => {
      const main = overlay.querySelector('#ai-main-scroll');
      if (main) main.scrollTop = main.scrollHeight;
    });
  }

  function buildChatBodyHtml() {
    const msgs = orchestrator.session.messages || [];
    const passage = getCurrentPassageMeta();

    const noKeyBanner = !hasGeminiApiKey()
      ? `
        <section class="vs-card" style="max-width:960px;width:100%;margin:0 auto;border:1.5px solid #d97706;">
          <div class="vs-card-title">Chave gratuita do Gemini ainda não configurada</div>
          <p style="margin:0;font-size:12.8px;color:var(--text-muted);line-height:1.45;">
            Gere uma chave gratuita (Free Tier) em <strong>aistudio.google.com</strong> (sem cadastrar cartão) e cole nas Configurações da IA. Ela fica salva apenas neste aparelho.
          </p>
          <div><button type="button" class="vs-chip-btn is-active" data-ai-view="settings">&#9881; Configurar Chave Gratuita</button></div>
        </section>
      `
      : '';

    const welcomeHtml = !msgs.length
      ? `
        <section class="vs-card" style="max-width:960px;width:100%;margin:0 auto;">
          <div class="vs-card-head">
            <span class="vs-card-title">Orquestrador IA • Passagem atual: ${escapeHtml(passage.verseRef)}</span>
            <span style="font-size:11.5px;color:var(--text-muted);">100% Free Tier + Bancos Locais</span>
          </div>
          <div style="font-size:12.4px;color:var(--text-muted);line-height:1.42;">
            A IA lê suas Bíblias, comentários, dicionários Strong, genealogias, mapas, fotos aéreas de 1925, cronologia, referências cruzadas e profecias de Payne — ou controla o app por comando. Escolha um atalho ou digite abaixo:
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
            <span class="ai-msg-role">${isUser ? 'Você' : `Gemini IA${m.modelId ? ` (${escapeHtml(m.modelId)})` : ''}`}</span>
            <div class="vs-seg-row">
              ${!isUser ? `<button type="button" class="vs-chip-btn" data-ai-copy-msg="${idx}" style="padding:2px 7px;font-size:10.8px;">Copiar</button>` : ''}
              ${!isUser ? `<button type="button" class="vs-chip-btn" data-ai-speak-msg="${idx}" style="padding:2px 7px;font-size:10.8px;">&#128266; Ouvir</button>` : ''}
            </div>
          </div>

          ${m.hasImage && m.imageLabel ? `<div style="font-size:11.5px;color:#0d9488;font-weight:700;">&#128247; Imagem anexada: ${escapeHtml(m.imageLabel)}</div>` : ''}

          ${trace.length ? `
            <details class="ai-trace-box">
              <summary style="cursor:pointer;font-weight:700;">
                &#9881; ${trace.length} ferramenta(s) local(is) acionada(s) &#9662;
              </summary>
              <div style="margin-top:5px;display:flex;flex-direction:column;gap:3px;">
                ${trace.map((t) => `<div>${t.ok ? '&#10003;' : '&#9888;'} ${escapeHtml(t.label)} <span style="opacity:0.7;">(${t.ms}ms)</span></div>`).join('')}
              </div>
            </details>
          ` : ''}

          ${isUser
            ? `<div style="font-size:13.8px;line-height:1.45;white-space:pre-wrap;">${escapeHtml(m.text)}</div>`
            : renderGeminiMarkdown(m.text)}

          ${widgets.map((w) => renderVisualWidgetHtml(w)).join('')}
        </article>
      `;
    }).join('');

    let statusHtml = '';
    if (isBusy && statusInfo) {
      let detailLine = statusInfo.message || statusInfo.modelLabel || 'Processando...';
      if (statusInfo.phase === 'tools' && Array.isArray(statusInfo.tools)) {
        detailLine = `Acionando ferramentas (passo ${statusInfo.step}): ${statusInfo.tools.join(' • ')}`;
      } else if (statusInfo.phase === 'synthesizing') {
        detailLine = `Cruzando dados das fontes com ${statusInfo.modelId || 'Gemini'}...`;
      } else if (statusInfo.phase === 'thinking') {
        detailLine = `Analisando pedido com ${statusInfo.modelLabel || 'Gemini'}...`;
      }
      statusHtml = `
        <div class="ai-status-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="color:var(--accent);">&#10024; Orquestrador trabalhando...</strong>
            <button type="button" class="vs-chip-btn" id="ai-btn-stop" style="padding:3px 9px;font-size:11.2px;">Cancelar</button>
          </div>
          <div style="font-size:12.2px;color:var(--text-muted);">${escapeHtml(detailLine)}</div>
        </div>
      `;
    }

    const errHtml = errorBanner
      ? `<div class="vs-card" style="max-width:960px;width:100%;margin:0 auto;border:1.5px solid #c62828;color:#c62828;font-size:12.8px;font-weight:700;">${escapeHtml(errorBanner)}</div>`
      : '';

    return noKeyBanner + welcomeHtml + msgsHtml + statusHtml + errHtml;
  }

  function buildSettingsBodyHtml() {
    const cfg = getGeminiConfig();
    const usage = getDailyUsageSnapshot();

    return `
      <div class="ai-panel-wrap">
        <section class="vs-card">
          <div class="vs-card-title">&#128273; Chave de API Gratuita (Google AI Studio)</div>
          <div style="font-size:12.2px;color:var(--text-muted);line-height:1.42;">
            Crie sua chave em <strong>aistudio.google.com</strong> em um projeto marcado como <strong>Free tier</strong> (sem vincular conta de faturamento). A chave é guardada apenas na memória local do aparelho e nunca vai para o GitHub.
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <input
              type="${showKeyPlain ? 'text' : 'password'}"
              class="vs-select"
              id="ai-cfg-key"
              value="${escapeHtml(cfg.apiKey)}"
              placeholder="Cole aqui sua chave AIza..."
              autocomplete="off"
              style="flex:1;min-width:200px;"
            />
            <button type="button" class="vs-chip-btn" id="ai-cfg-toggle-eye">${showKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
          </div>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn is-active" id="ai-cfg-save">Salvar Chave</button>
            <button type="button" class="vs-chip-btn" id="ai-cfg-test" ${isTestingKey ? 'disabled' : ''}>${isTestingKey ? 'Testando...' : 'Testar Conexão Gratuita'}</button>
            <button type="button" class="vs-chip-btn" data-ai-view="chat">Voltar ao Chat</button>
          </div>
          ${testResultMsg ? `<div style="font-size:12.2px;font-weight:700;color:${testResultMsg.startsWith('Erro') ? '#c62828' : '#059669'};">${escapeHtml(testResultMsg)}</div>` : ''}
        </section>

        <section class="vs-card">
          <div class="vs-card-title">&#9881; Motor Gratuito e Comportamento</div>
          <div style="font-size:12px;color:var(--text-muted);">Escolha o motor padrão (também trocável em 1 toque no topo do chat):</div>
          <div class="vs-seg-row">
            ${MOTOR_BUTTONS.map((m) => `
              <button type="button" class="vs-chip-btn${cfg.routingMode === m.id ? ' is-active' : ''}" data-ai-cfg-motor="${m.id}" title="${escapeHtml(m.title)}">
                ${escapeHtml(m.label)}
              </button>
            `).join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:7px;margin-top:4px;">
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
        </section>

        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">&#128202; Consumo Hoje no Free Tier (${escapeHtml(usage.date)} — Horário Pacífico)</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;">
            ${FREE_TIER_MODELS.map((m) => {
              const u = usage.byModel[m.id] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
              return `
                <div style="padding:9px 10px;border-radius:10px;border:1px solid var(--border,rgba(0,0,0,0.1));background:var(--bg-app,#f7f5f0);font-size:12px;">
                  <strong style="color:var(--accent);">${escapeHtml(m.id)}</strong>
                  <div style="margin-top:3px;">Requisições: <strong>${u.requests}</strong> (ref. ~${m.estDailyLimit}/dia)</div>
                  <div style="color:var(--text-muted);font-size:11.2px;">Tokens: ${(u.inputTokens + u.outputTokens).toLocaleString('pt-BR')}${u.cachedTokens ? ` • Cache: ${u.cachedTokens.toLocaleString('pt-BR')}` : ''}</div>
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
    return `
      <div class="ai-panel-wrap">
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">&#128218; Caderno de Estudos Salvos (${sessions.length})</span>
            <button type="button" class="vs-chip-btn" data-ai-view="chat">Voltar ao Chat</button>
          </div>
          ${sessions.length ? `
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${sessions.map((s) => `
                <article style="padding:10px 11px;border-radius:10px;border:1px solid ${s.id === orchestrator.session.id ? 'var(--accent,#2561a0)' : 'var(--border,rgba(0,0,0,0.1))'};background:var(--bg-app,#f7f5f0);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="min-width:0;flex:1;">
                    <strong style="font-size:13.4px;">${escapeHtml(s.title)}</strong>
                    <div style="font-size:11.3px;color:var(--text-muted);">
                      ${escapeHtml(modeLbl[s.studyMode] || 'Pesquisa')} • ${s.messageCount} msg(s) • ${new Date(s.updatedAt).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div class="vs-seg-row">
                    <button type="button" class="vs-chip-btn is-active" data-ai-load-sess="${escapeHtml(s.id)}" style="padding:3px 9px;font-size:11.2px;">Abrir</button>
                    <button type="button" class="vs-chip-btn" data-ai-del-sess="${escapeHtml(s.id)}" style="padding:3px 8px;font-size:11.2px;">&times;</button>
                  </div>
                </article>
              `).join('')}
            </div>
          ` : '<div style="font-size:12.5px;color:var(--text-muted);padding:10px 0;">Nenhum estudo salvo ainda.</div>'}
        </section>
      </div>
    `;
  }

  function render() {
    if (destroyed) return;
    const cfg = getGeminiConfig();
    const passage = getCurrentPassageMeta();
    const curMotor = MOTOR_BUTTONS.find((m) => m.id === cfg.routingMode) || MOTOR_BUTTONS[0];

    let bodyHtml = '';
    if (activeView === 'settings') bodyHtml = buildSettingsBodyHtml();
    else if (activeView === 'history') bodyHtml = buildHistoryBodyHtml();
    else bodyHtml = buildChatBodyHtml();

    overlay.innerHTML = `
      <header class="ai-header">
        <div class="ai-header-left">
          <button type="button" class="vs-back-btn" id="ai-btn-close" aria-label="Fechar IA Gemini">&lsaquo;</button>
          <div class="vs-title-wrap">
            <div class="vs-title">&#10024; IA Gemini <span style="font-size:11px;font-weight:700;opacity:0.75;">(Free Tier)</span></div>
            <div class="vs-subtitle">${escapeHtml(passage.verseRef)} • Motor: ${escapeHtml(curMotor.label)}</div>
          </div>
        </div>
        <div class="ai-header-actions">
          <button type="button" class="vs-chip-btn" id="ai-btn-new" style="padding:4px 8px;font-size:11.5px;">+ Novo</button>
          <button type="button" class="vs-chip-btn${activeView === 'history' ? ' is-active' : ''}" data-ai-view="${activeView === 'history' ? 'chat' : 'history'}" style="padding:4px 8px;font-size:11.5px;">&#128218; Salvos</button>
          ${orchestrator.session.messages.length ? '<button type="button" class="vs-chip-btn" id="ai-btn-export" style="padding:4px 8px;font-size:11.5px;">&#128190; .MD</button>' : ''}
          <button type="button" class="vs-chip-btn${activeView === 'settings' ? ' is-active' : ''}" data-ai-view="${activeView === 'settings' ? 'chat' : 'settings'}" style="padding:4px 8px;font-size:11.5px;">&#9881;</button>
        </div>
      </header>

      ${activeView === 'chat' ? `
        <div class="ai-toolbar">
          <div class="ai-pill-group">
            <span class="ai-pill-lbl">Motor:</span>
            ${MOTOR_BUTTONS.map((m) => `
              <button type="button" class="vs-chip-btn${cfg.routingMode === m.id ? ' is-active' : ''}" data-ai-motor="${m.id}" title="${escapeHtml(m.title)}" style="padding:3px 8px;font-size:11.2px;">
                ${escapeHtml(m.label)}
              </button>
            `).join('')}
          </div>
          <div class="ai-pill-group">
            <span class="ai-pill-lbl">Modo:</span>
            ${MODE_BUTTONS.map((md) => `
              <button type="button" class="vs-chip-btn${orchestrator.session.studyMode === md.id ? ' is-active' : ''}" data-ai-mode="${md.id}" style="padding:3px 8px;font-size:11.2px;">
                ${escapeHtml(md.label)}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <main class="ai-main" id="ai-main-scroll">${bodyHtml}</main>

      ${activeView === 'chat' ? `
        <footer class="ai-composer">
          ${pendingImage ? `
            <div class="ai-attach-preview">
              <span>&#128247; ${escapeHtml(pendingImage.label)}</span>
              <button type="button" class="vs-chip-btn" id="ai-btn-clear-img" style="padding:2px 7px;font-size:11px;">&times; Remover</button>
            </div>
          ` : ''}
          <div class="ai-composer-row">
            <input type="file" id="ai-file-input" accept="image/*" style="display:none;" />
            <button type="button" class="vs-chip-btn" id="ai-btn-img" title="Fotografar livro ou anexar imagem" style="padding:8px 10px;" ${isBusy ? 'disabled' : ''}>&#128247;</button>
            <button type="button" class="vs-chip-btn${voiceListening ? ' ai-voice-active' : ''}" id="ai-btn-voice" title="Ditar pergunta por voz" style="padding:8px 10px;" ${isBusy ? 'disabled' : ''}>&#127908;</button>
            <textarea
              class="ai-textarea"
              id="ai-input-box"
              rows="1"
              placeholder="Pergunte sobre a Bíblia, peça análises, mapas, fotos ou controle o app..."
              ${isBusy ? 'disabled' : ''}
            >${escapeHtml(draftText)}</textarea>
            <button type="button" class="vs-chip-btn is-active" id="ai-btn-send" style="padding:9px 13px;font-size:12.8px;" ${isBusy ? 'disabled' : ''}>
              ${isBusy ? '...' : 'Enviar'}
            </button>
          </div>
        </footer>
      ` : ''}
    `;

    bindEvents();
  }

  function bindEvents() {
    overlay.querySelector('#ai-btn-close')?.addEventListener('click', closeModal);

    overlay.querySelector('#ai-btn-new')?.addEventListener('click', () => {
      stopRequest();
      orchestrator = createGeminiOrchestratorSession(null);
      lastActiveSessionId = orchestrator.session.id;
      errorBanner = '';
      activeView = 'chat';
      render();
    });

    overlay.querySelector('#ai-btn-export')?.addEventListener('click', async () => {
      const md = exportSessionToMarkdown(orchestrator.session);
      if (!md) return;
      const slug = (orchestrator.session.title || 'estudo-gemini').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
      const copied = await copyTextSafe(md);
      downloadMarkdownFile(`${slug || 'estudo'}.md`, md);
      notify(copied ? 'Dossiê exportado em .md e copiado para a área de transferência.' : 'Dossiê exportado em .md.');
    });

    overlay.querySelectorAll('[data-ai-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeView = btn.getAttribute('data-ai-view') || 'chat';
        testResultMsg = '';
        render();
      });
    });

    overlay.querySelectorAll('[data-ai-motor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMotor = btn.getAttribute('data-ai-motor') || 'auto';
        updateGeminiConfig({ routingMode: nextMotor });
        orchestrator.session.lastModelId = '';
        render();
      });
    });

    overlay.querySelectorAll('[data-ai-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-ai-mode') || 'research';
        orchestrator.setStudyMode(nextMode);
        updateGeminiConfig({ studyMode: nextMode });
        render();
      });
    });

    // Atalhos rápidos
    const prompts = buildQuickPrompts(getCurrentPassageMeta());
    overlay.querySelectorAll('[data-ai-shortcut]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ai-shortcut'));
        const item = prompts[idx];
        if (!item) return;
        if (item.fillOnly) {
          draftText = item.prompt;
          render();
          const inp = overlay.querySelector('#ai-input-box');
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        } else {
          handleSendPrompt(item.prompt);
        }
      });
    });

    // Cliques dentro das mensagens (referências bíblicas clicáveis, copiar, ouvir)
    const mainScroll = overlay.querySelector('#ai-main-scroll');
    if (mainScroll) {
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
            activeView = 'chat';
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
          }
          render();
        }
      };
    }

    // Composer
    const inputEl = overlay.querySelector('#ai-input-box');
    inputEl?.addEventListener('input', () => {
      draftText = inputEl.value || '';
    });
    inputEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        handleSendPrompt();
      }
    });
    overlay.querySelector('#ai-btn-send')?.addEventListener('click', () => handleSendPrompt());
    overlay.querySelector('#ai-btn-voice')?.addEventListener('click', toggleVoiceInput);

    const fileInput = overlay.querySelector('#ai-file-input');
    overlay.querySelector('#ai-btn-img')?.addEventListener('click', () => fileInput?.click());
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
    overlay.querySelector('#ai-btn-clear-img')?.addEventListener('click', () => {
      pendingImage = null;
      render();
    });

    // Configurações
    overlay.querySelector('#ai-cfg-toggle-eye')?.addEventListener('click', () => {
      const keyInp = overlay.querySelector('#ai-cfg-key');
      if (keyInp) updateGeminiConfig({ apiKey: keyInp.value });
      showKeyPlain = !showKeyPlain;
      render();
    });
    overlay.querySelector('#ai-cfg-save')?.addEventListener('click', () => {
      const keyInp = overlay.querySelector('#ai-cfg-key');
      const val = keyInp ? keyInp.value.trim() : '';
      updateGeminiConfig({ apiKey: val });
      testResultMsg = val ? 'Chave salva localmente neste aparelho.' : 'Chave removida.';
      notify(testResultMsg);
      render();
    });
    overlay.querySelector('#ai-cfg-test')?.addEventListener('click', async () => {
      const keyInp = overlay.querySelector('#ai-cfg-key');
      if (keyInp) updateGeminiConfig({ apiKey: keyInp.value.trim() });
      isTestingKey = true;
      testResultMsg = 'Testando conexão gratuita com gemini-3.5-flash-lite...';
      render();
      try {
        const res = await testGeminiConnection();
        if (destroyed) return;
        isTestingKey = false;
        testResultMsg = `Conexão OK (${res.modelId}): resposta "${res.reply}".`;
      } catch (err) {
        if (destroyed) return;
        isTestingKey = false;
        testResultMsg = `Erro: ${(err && err.message) || 'Falha na conexão.'}`;
      }
      render();
    });
    overlay.querySelectorAll('[data-ai-cfg-motor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        updateGeminiConfig({ routingMode: btn.getAttribute('data-ai-cfg-motor') || 'auto' });
        render();
      });
    });
    overlay.querySelector('#ai-cfg-cascade')?.addEventListener('change', (ev) => updateGeminiConfig({ fallbackCascade: Boolean(ev.target.checked) }));
    overlay.querySelector('#ai-cfg-web')?.addEventListener('change', (ev) => updateGeminiConfig({ allowOpenWebLookup: Boolean(ev.target.checked) }));
    overlay.querySelector('#ai-cfg-ui')?.addEventListener('change', (ev) => updateGeminiConfig({ autoControlUi: Boolean(ev.target.checked) }));
    overlay.querySelector('#ai-cfg-speak')?.addEventListener('change', (ev) => updateGeminiConfig({ speakResponses: Boolean(ev.target.checked) }));
  }

  render();
  if (orchestrator.session.messages.length && activeView === 'chat') {
    scrollMessagesToBottom();
  }
}
