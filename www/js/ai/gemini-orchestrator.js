import { getGeminiConfig, getModelMeta } from './gemini-config.js';
import { resolveGeminiRoute } from './gemini-router.js';
import { buildGeminiSystemInstruction } from './gemini-system-prompt.js';
import { callGeminiGenerateContent, GeminiApiError } from './gemini-client.js';
import { getGeminiFunctionDeclarations } from './gemini-tools-schema.js';
import { executeGeminiToolCall } from './gemini-tools-executor.js';
import { buildAppContextSnapshot } from './gemini-app-bridge.js';

const SESSIONS_STORAGE_KEY = 'estudo_biblico_gemini_sessions_v1';
const MAX_SAVED_SESSIONS = 20;
const MAX_PERSISTED_MESSAGES = 40;

const TOOL_LABELS_PT = {
  buscar_passagem: 'Lendo passagem bíblica local',
  consultar_macula: 'Consultando banco linguístico MACULA (AT/NT)',
  consultar_comentarios: 'Consultando comentários SQLite',
  consultar_dicionario: 'Consultando dicionários / léxicos Strong',
  consultar_pessoas: 'Consultando genealogias (Theographic)',
  consultar_cronologia: 'Consultando linha do tempo bíblica',
  consultar_referencias_cruzadas: 'Consultando referências cruzadas (OpenBible)',
  executar_analise_estudio: 'Executando análise estatística do Estúdio Visual',
  consultar_profecias_payne: 'Consultando catálogo de profecias (Payne)',
  controlar_mapa: 'Consultando/controlando mapa geográfico',
  abrir_foto_aerea: 'Carregando foto aérea histórica (1925)',
  controlar_interface_app: 'Controlando interface do aplicativo',
  renderizar_visual: 'Gerando componente visual interativo',
  consultar_biblioteca_local: 'Consultando biblioteca local (PDF/EPUB)',
  pesquisar_web_aberta: 'Pesquisando fontes abertas (Wikipedia)'
};

function readSessionsStorage() {
  try {
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function writeSessionsStorage(list) {
  try {
    window.localStorage.setItem(
      SESSIONS_STORAGE_KEY,
      JSON.stringify(Array.isArray(list) ? list.slice(0, MAX_SAVED_SESSIONS) : [])
    );
  } catch (err) {
    // Se estourar quota do localStorage, mantém apenas as 8 sessões mais recentes
    try {
      window.localStorage.setItem(
        SESSIONS_STORAGE_KEY,
        JSON.stringify(Array.isArray(list) ? list.slice(0, 8) : [])
      );
    } catch (e2) {
      // ignora
    }
  }
}

export function listSavedAiSessions() {
  return readSessionsStorage().map((s) => ({
    id: s.id,
    title: s.title || 'Estudo sem título',
    studyMode: s.studyMode || 'research',
    updatedAt: s.updatedAt || s.createdAt || 0,
    messageCount: Array.isArray(s.messages) ? s.messages.length : 0
  }));
}

export function loadSavedAiSession(sessionId) {
  if (!sessionId) return null;
  const all = readSessionsStorage();
  return all.find((s) => s && s.id === sessionId) || null;
}

export function deleteSavedAiSession(sessionId) {
  const all = readSessionsStorage().filter((s) => s && s.id !== sessionId);
  writeSessionsStorage(all);
  return all;
}

export function saveAiSessionSnapshot(session) {
  if (!session || !session.id) return;
  const compactMsgs = (Array.isArray(session.messages) ? session.messages : [])
    .slice(-MAX_PERSISTED_MESSAGES)
    .map((m) => ({
      id: m.id,
      role: m.role,
      text: String(m.text || ''),
      widgets: Array.isArray(m.widgets) ? m.widgets : [],
      toolTrace: Array.isArray(m.toolTrace) ? m.toolTrace.slice(0, 20) : [],
      modelId: m.modelId || '',
      hasImage: Boolean(m.hasImage),
      imageLabel: m.imageLabel || '',
      timestamp: m.timestamp || Date.now()
    }));

  const firstUser = compactMsgs.find((m) => m.role === 'user' && m.text.trim());
  const autoTitle = firstUser
    ? firstUser.text.trim().replace(/\s+/g, ' ').slice(0, 58)
    : 'Novo estudo bíblico';

  const record = {
    id: session.id,
    title: session.title || autoTitle,
    studyMode: session.studyMode || 'research',
    createdAt: session.createdAt || Date.now(),
    updatedAt: Date.now(),
    messages: compactMsgs
  };

  const all = readSessionsStorage().filter((s) => s && s.id !== record.id);
  all.unshift(record);
  writeSessionsStorage(all);
}

export function exportSessionToMarkdown(session) {
  if (!session || !Array.isArray(session.messages)) return '';
  const modeNames = {
    research: 'Pesquisa Autônoma',
    socratic: 'Tutor Socrático',
    documentary: 'Documentário Interativo'
  };
  const header = [
    `# ${session.title || 'Caderno de Estudo Bíblico (Gemini IA)'}`,
    `> Modo: ${modeNames[session.studyMode] || 'Pesquisa'} • Exportado em: ${new Date().toLocaleString('pt-BR')}`,
    ''
  ];

  const blocks = session.messages.map((m) => {
    const who = m.role === 'user' ? '## Pergunta' : `## Resposta (${m.modelId || 'Gemini'})`;
    const parts = [who];
    if (m.hasImage && m.imageLabel) {
      parts.push(`*Imagem anexada: ${m.imageLabel}*`);
    }
    if (Array.isArray(m.toolTrace) && m.toolTrace.length) {
      const toolsUsed = m.toolTrace.map((t) => `\`${t.name}\``).join(', ');
      parts.push(`*Ferramentas acionadas:* ${toolsUsed}`);
    }
    if (m.text) parts.push(m.text);

    if (Array.isArray(m.widgets) && m.widgets.length) {
      for (const w of m.widgets) {
        parts.push(`\n### Visual: ${w.titulo || w.tipo}`);
        parts.push('```json\n' + JSON.stringify(w.dados, null, 2) + '\n```');
      }
    }
    return parts.join('\n\n');
  });

  return [...header, ...blocks].join('\n\n---\n\n');
}

export function getFriendlyToolLabel(toolName, args = {}) {
  const base = TOOL_LABELS_PT[toolName] || `Executando ${toolName}`;
  const detail = args.referencia || args.termo || args.consulta || args.local || args.nome || args.escopo_a || args.titulo || args.acao || '';
  return detail ? `${base} (${String(detail).slice(0, 42)})` : base;
}

function buildApiContentsFromMessages(messages = []) {
  const out = [];
  for (const m of messages) {
    if (!m || !m.text) continue;
    out.push({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.text) }]
    });
  }
  return out;
}

function isRetryableQuotaOrServerError(err) {
  if (!err) return false;
  if (err.code === 'ABORTED' || err.code === 'NO_API_KEY') return false;
  return err.status === 429 || err.status === 503 || err.status === 500 || err.status === 404;
}

/**
 * Cria uma sessão ativa do Orquestrador Gemini (em memória + persistência em localStorage).
 */
export function createGeminiOrchestratorSession(savedRecord = null) {
  const cfg = getGeminiConfig();
  const session = {
    id: (savedRecord && savedRecord.id) || `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: (savedRecord && savedRecord.title) || '',
    studyMode: (savedRecord && savedRecord.studyMode) || cfg.studyMode || 'research',
    createdAt: (savedRecord && savedRecord.createdAt) || Date.now(),
    updatedAt: Date.now(),
    messages: savedRecord && Array.isArray(savedRecord.messages) ? savedRecord.messages.slice() : [],
    lastModelId: '',
    // Histórico completo no formato oficial da API (preserva thought / thoughtSignature durante a sessão ativa)
    apiContents: savedRecord && Array.isArray(savedRecord.messages)
      ? buildApiContentsFromMessages(savedRecord.messages)
      : []
  };

  function setStudyMode(nextMode) {
    if (['research', 'socratic', 'documentary'].includes(nextMode)) {
      session.studyMode = nextMode;
    }
  }

  async function sendTurn({
    userText = '',
    imageAttachment = null, // { mimeType, data, label }
    onStatus = null,
    onToolStep = null,
    signal = null
  } = {}) {
    const cleanText = String(userText || '').trim();
    if (!cleanText && !imageAttachment) {
      throw new Error('Digite uma pergunta ou anexe uma imagem para iniciar.');
    }

    const currentCfg = getGeminiConfig();
    const userMsg = {
      id: `m_${Date.now()}_u`,
      role: 'user',
      text: cleanText || 'Analise a imagem anexada no contexto bíblico.',
      widgets: [],
      toolTrace: [],
      hasImage: Boolean(imageAttachment && imageAttachment.data),
      imageLabel: (imageAttachment && imageAttachment.label) || '',
      timestamp: Date.now()
    };

    const userParts = [{ text: userMsg.text }];
    if (imageAttachment && imageAttachment.data && imageAttachment.mimeType) {
      userParts.push({
        inlineData: {
          mimeType: imageAttachment.mimeType,
          data: imageAttachment.data
        }
      });
    }

    session.messages.push(userMsg);
    if (!session.title) {
      session.title = userMsg.text.replace(/\s+/g, ' ').slice(0, 58);
    }

    // Trabalha sobre uma cópia temporária até o turno concluir sem erro fatal
    const workingContents = [...session.apiContents, { role: 'user', parts: userParts }];

    const systemInstruction = buildGeminiSystemInstruction({
      studyMode: session.studyMode,
      appContextSummary: buildAppContextSnapshot()
    });

    const functionDeclarations = getGeminiFunctionDeclarations({
      studyMode: session.studyMode,
      allowOpenWebLookup: Boolean(currentCfg.allowOpenWebLookup),
      autoControlUi: Boolean(currentCfg.autoControlUi)
    });

    const excludedModels = [];
    const collectedWidgets = [];
    const toolTrace = [];
    const maxSteps = Math.max(2, Math.min(10, Number(currentCfg.maxToolStepsPerTurn) || 6));

    let finalModelId = '';
    let finalText = '';
    let totalUsage = { promptTokenCount: 0, candidatesTokenCount: 0, cachedContentTokenCount: 0 };

    const accumulateUsage = (u) => {
      if (!u) return;
      totalUsage.promptTokenCount += Number(u.promptTokenCount) || 0;
      totalUsage.candidatesTokenCount += Number(u.candidatesTokenCount) || 0;
      totalUsage.cachedContentTokenCount += Number(u.cachedContentTokenCount) || 0;
    };

    for (let step = 0; step <= maxSteps; step++) {
      if (signal && signal.aborted) {
        throw new GeminiApiError('Solicitação cancelada.', { code: 'ABORTED' });
      }

      const route = resolveGeminiRoute({
        userText: userMsg.text,
        hasImages: userMsg.hasImage,
        studyMode: session.studyMode,
        preferredSessionModel: session.lastModelId,
        excludedModels
      });

      const attemptChain = currentCfg.fallbackCascade
        ? [route.modelId, ...route.fallbackChain]
        : [route.modelId];

      let apiRes = null;
      let lastErr = null;

      for (const candidateModel of attemptChain) {
        if (signal && signal.aborted) {
          throw new GeminiApiError('Solicitação cancelada.', { code: 'ABORTED' });
        }

        const meta = getModelMeta(candidateModel);
        if (typeof onStatus === 'function') {
          onStatus({
            phase: step === 0 ? 'thinking' : 'synthesizing',
            modelId: candidateModel,
            modelLabel: meta.label,
            step
          });
        }

        try {
          apiRes = await callGeminiGenerateContent({
            modelId: candidateModel,
            systemInstruction,
            contents: workingContents,
            functionDeclarations: step < maxSteps ? functionDeclarations : [],
            enableGoogleSearch: false,
            thinkingLevel: candidateModel === 'gemini-3.5-flash-lite' && route.thinkingLevel === 'HIGH'
              ? 'MEDIUM'
              : route.thinkingLevel,
            maxOutputTokens: 8192,
            signal
          });
          finalModelId = apiRes.modelId;
          accumulateUsage(apiRes.usageMetadata);
          break;
        } catch (err) {
          lastErr = err;
          if (currentCfg.fallbackCascade && isRetryableQuotaOrServerError(err)) {
            if (!excludedModels.includes(candidateModel)) excludedModels.push(candidateModel);
            if (typeof onStatus === 'function') {
              onStatus({
                phase: 'fallback',
                modelId: candidateModel,
                message: `Limite/erro em ${candidateModel}; alternando para próximo motor gratuito...`
              });
            }
            continue;
          }
          throw err;
        }
      }

      if (!apiRes) {
        throw lastErr || new GeminiApiError('Todos os motores gratuitos atingiram o limite no momento. Tente novamente em instantes.');
      }

      // Preserva intacto o rawContent do modelo (obrigatório para thoughtSignature em Gemini 3/4)
      workingContents.push(apiRes.rawContent);

      // Se não houve chamadas de função, temos a resposta final
      if (!apiRes.functionCalls || !apiRes.functionCalls.length) {
        finalText = apiRes.text || '';
        break;
      }

      // Executa todas as ferramentas solicitadas neste passo em paralelo
      if (typeof onStatus === 'function') {
        const labels = apiRes.functionCalls.map((fc) => getFriendlyToolLabel(fc.name, fc.args));
        onStatus({
          phase: 'tools',
          modelId: finalModelId,
          step: step + 1,
          tools: labels
        });
      }

      const execResults = await Promise.all(
        apiRes.functionCalls.map(async (tc) => {
          const startedAt = Date.now();
          const res = await executeGeminiToolCall(tc, {
            signal,
            onVisualWidget: (widget) => collectedWidgets.push(widget)
          });
          const traceItem = {
            name: tc.name,
            label: getFriendlyToolLabel(tc.name, tc.args),
            ms: Date.now() - startedAt,
            ok: !(res.summaryPayload && res.summaryPayload.erro)
          };
          toolTrace.push(traceItem);
          if (typeof onToolStep === 'function') onToolStep(traceItem);
          return res;
        })
      );

      workingContents.push({
        role: 'user',
        parts: execResults.map((r) => r.part)
      });

      // Se atingiu o limite máximo de passos de ferramentas e já veio algum texto, encerra
      if (step === maxSteps && apiRes.text) {
        finalText = apiRes.text;
      }
    }

    const assistantMsg = {
      id: `m_${Date.now()}_a`,
      role: 'model',
      text: finalText || (collectedWidgets.length ? 'Visualização gerada acima com base nos dados locais do aplicativo.' : 'Concluído.'),
      widgets: collectedWidgets,
      toolTrace,
      modelId: finalModelId,
      usage: totalUsage,
      timestamp: Date.now()
    };

    session.apiContents = workingContents;
    session.lastModelId = finalModelId || session.lastModelId;
    session.messages.push(assistantMsg);
    session.updatedAt = Date.now();
    saveAiSessionSnapshot(session);

    return assistantMsg;
  }

  return {
    session,
    setStudyMode,
    sendTurn
  };
}

// FIM gemini-orchestrator.js
