import { appLogger } from '../core/logger.js';
import {
  callGeminiGenerateContent,
  GeminiApiError
} from '../ai/gemini-client.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  hasGeminiApiKey,
  getDailyUsageSnapshot
} from '../ai/gemini-config.js';
import {
  getLibraryPrefs,
  updateLibraryPrefs,
  getLibrarySummary,
  queryLibraryBooks,
  updateLibraryBookMeta,
  inspectLibraryBookForAi
} from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

const PAGE_SIZE = 40;
const BATCH_DELAY_MS = 850;
const WAVE_DELAY_MS = 350;

let activeModalCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumber(n) {
  const num = Number(n) || 0;
  try {
    return num.toLocaleString('pt-BR');
  } catch (err) {
    return String(num);
  }
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function parseJsonFromAiReply(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const stripped = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(stripped);
  } catch (err) {
    // Tenta extrair o primeiro objeto JSON balanceado da resposta
  }

  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(stripped.slice(start, end + 1));
    } catch (err) {
      return null;
    }
  }
  return null;
}

function cleanAiField(val, maxLen = 180) {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (/^(null|none|n\/a|desconhecido|unknown|não informado|nao informado|sem gênero|sem genero|sem assunto|sem editora|-|—)$/i.test(s)) {
    return '';
  }
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function cleanAiMultiField(val, maxLen = 180) {
  const raw = cleanAiField(val, maxLen * 2);
  if (!raw) return '';
  const parts = raw.split(/[;\r\n]+/);
  const unique = [];
  const seen = new Set();
  for (const p of parts) {
    const t = p.replace(/\s+/g, ' ').trim();
    const low = t.toLowerCase();
    if (t && !seen.has(low)) {
      seen.add(low);
      unique.push(t);
    }
  }
  const joined = unique.slice(0, 3).join('; ');
  return joined.length > maxLen ? joined.slice(0, maxLen).trim() : joined;
}

function cleanAiYear(val) {
  if (val === null || val === undefined) return 0;
  const match = String(val).match(/\b(1[4-9]\d{2}|20[0-3]\d)\b/);
  if (!match) return 0;
  const yr = Number(match[1]);
  return (yr >= 1450 && yr <= 2035) ? yr : 0;
}

function buildModelCascade(selectedModelId, fallbackCascade) {
  const validIds = FREE_TIER_MODELS.map((m) => m.id);
  const primary = validIds.includes(selectedModelId) ? selectedModelId : 'gemini-3.5-flash-lite';
  if (!fallbackCascade) return [primary];
  const order = [primary, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
  const unique = [];
  for (const id of order) {
    if (validIds.includes(id) && !unique.includes(id)) unique.push(id);
  }
  return unique;
}

function buildProgressiveWaves(maxPages) {
  const cap = Math.max(1, Math.min(7, Math.trunc(Number(maxPages) || 7)));
  const plan = [
    { startPage: 1, endPage: 2 },
    { startPage: 3, endPage: 4 },
    { startPage: 5, endPage: 7 }
  ];
  const out = [];
  for (const w of plan) {
    if (w.startPage > cap) break;
    out.push({
      startPage: w.startPage,
      endPage: Math.min(w.endPage, cap)
    });
  }
  return out;
}

function hasAllCoreFields(acc) {
  return Boolean(
    acc.title &&
    acc.author &&
    acc.bookGenre &&
    acc.subject &&
    acc.publisher &&
    Number(acc.pubYear) > 0
  );
}

function listMissingCoreFields(acc) {
  const missing = [];
  if (!acc.author) missing.push('autor');
  if (!acc.bookGenre) missing.push('gênero');
  if (!acc.subject) missing.push('assunto');
  if (!acc.publisher) missing.push('editora');
  if (!acc.pubYear || Number(acc.pubYear) <= 0) missing.push('ano');
  return missing;
}

const SYSTEM_PROMPT = [
  'Você é um catalogador bibliográfico rigoroso especializado em livros teológicos, bíblicos, acadêmicos e gerais.',
  'Sua tarefa é extrair e padronizar metadados bibliográficos REAIS a partir do nome do arquivo, metadados internos e das páginas iniciais fornecidas (capa, folha de rosto, ficha catalográfica e prefácio).',
  'Regras obrigatórias:',
  '1. Responda APENAS com um objeto JSON válido, sem texto fora do JSON.',
  '2. Nunca invente autor, editora ou ano se não aparecerem nas evidências ou se não tiver certeza bibliográfica firme.',
  '3. "title": informe o título oficial limpo da obra (com subtítulo se houver, removendo códigos, extensões ou lixo do nome de arquivo).',
  '4. "author": padronize o(s) autor(es) na ordem direta (ex.: "C. S. Lewis", "Alister McGrath", "Hernandes Dias Lopes"). Se houver mais de um, separe por "; ". Corrija acentuação quebrada.',
  '5. "bookGenre": informe o gênero bibliográfico principal em português de forma concisa (ex.: "Teologia Sistemática", "Comentário Bíblico", "Apologética", "História da Igreja", "Devocional", "Exegese", "Hermenêutica", "Filosofia", "Psicologia", "Tecnologia", "Educação", "Biografia", "Ficção"). Use 1 gênero principal (ou até 2 separados por "; ").',
  '6. "subject": informe 1 a 3 assuntos temáticos objetivos separados por "; " em português (ex.: "Cristologia; Encarnação", "Pentecostalismo; História do Brasil", "TDAH; Educação Inclusiva").',
  '7. "publisher": informe o nome limpo da editora quando constar (ex.: "Vida Nova", "CPAD", "Editora Cultura Cristã", "Thomas Nelson Brasil", "Vozes"). Se não aparecer, retorne "".',
  '8. "pubYear": retorne apenas o ano inteiro de 4 dígitos da edição (ex.: 2019) ou 0 se não constar.',
  '9. "needMorePages": retorne true APENAS se ainda faltar algum dado importante (como autor, editora ou ano) que possa aparecer nas próximas páginas iniciais (como folha de rosto ou ficha catalográfica); retorne false se os dados essenciais já foram encontrados.',
  '10. Nunca sugira nem altere a classificação Pessoal do usuário.',
  'Formato exato do JSON:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"needMorePages":false,"confidence":"alta|media|baixa","note":"resumo curto de onde obteve os dados"}'
].join('\n');

async function callAiWave(parts, { modelId, signal }) {
  const cfg = getGeminiConfig();
  const cascade = buildModelCascade(modelId, cfg.fallbackCascade !== false);
  let lastErr = null;

  for (let i = 0; i < cascade.length; i++) {
    const candidateModel = cascade[i];
    try {
      return await callGeminiGenerateContent({
        modelId: candidateModel,
        systemInstruction: SYSTEM_PROMPT,
        contents: [{ role: 'user', parts }],
        thinkingLevel: 'LOW',
        maxOutputTokens: 1024,
        signal
      });
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'ABORTED' || err.code === 'NO_API_KEY' || err.status === 400 || err.status === 403)) {
        throw err;
      }
      const canFallback = err && (err.status === 429 || err.status === 404 || err.status >= 500);
      if (!canFallback || i === cascade.length - 1) {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Sem resposta da IA.');
}

async function analyzeSingleBookWithAi(book, {
  modelId = 'gemini-3.5-flash-lite',
  maxPages = 7,
  signal = null,
  onWaveStatus = null
} = {}) {
  const waves = buildProgressiveWaves(maxPages);
  const acc = {
    title: '',
    author: '',
    bookGenre: '',
    subject: '',
    publisher: '',
    pubYear: 0,
    confidence: '',
    note: ''
  };

  let totalTokensUsed = 0;
  let lastModelId = modelId;
  let pagesRead = 0;
  let gotValidResponse = false;

  for (let wIdx = 0; wIdx < waves.length; wIdx++) {
    if (signal && signal.aborted) {
      throw new GeminiApiError('Varredura interrompida.', { code: 'ABORTED' });
    }

    const wave = waves[wIdx];
    if (typeof onWaveStatus === 'function') {
      onWaveStatus(`Lendo págs. ${wave.startPage}–${wave.endPage}...`);
    }

    const inspected = await inspectLibraryBookForAi(book.path, book.format, {
      startPage: wave.startPage,
      endPage: wave.endPage
    });

    if (signal && signal.aborted) {
      throw new GeminiApiError('Varredura interrompida.', { code: 'ABORTED' });
    }

    const waveImages = Array.isArray(inspected.pageImages) ? inspected.pageImages : [];
    const waveText = String(inspected.textExcerpt || '').trim();
    const endRead = Number(inspected.endPage) || 0;
    if (endRead > pagesRead) pagesRead = endRead;

    // Se a onda adicional não trouxe nenhum conteúdo novo (fim do documento), encerra
    if (wIdx > 0 && !waveText && !waveImages.length) {
      break;
    }

    const lines = [
      `Faixa atual lida: páginas/seções ${wave.startPage} até ${Math.max(wave.startPage, endRead || wave.endPage)} (limite máximo: ${maxPages})`,
      `Título atual no catálogo: ${book.title || ''}`,
      `Nome do arquivo: ${inspected.fileName || book.fileName || ''}`,
      `Pasta do arquivo: ${inspected.parentPath || ''}`,
      `Formato: ${(inspected.format || book.format || '').toUpperCase()}`
    ];

    if (wIdx === 0) {
      lines.push(
        `Metadado título interno: ${inspected.metaTitle || ''}`,
        `Metadado autor interno: ${inspected.metaAuthor || ''}`,
        `Metadado assunto interno: ${inspected.metaSubject || ''}`,
        `Metadado editora interno: ${inspected.metaPublisher || ''}`,
        `Metadado data interno: ${inspected.metaDate || ''}`
      );
      if (inspected.metaDescription) {
        lines.push(`Descrição interna: ${inspected.metaDescription}`);
      }
    } else {
      const missingNow = listMissingCoreFields(acc);
      lines.push(
        '--- DADOS JÁ ENCONTRADOS NAS PÁGINAS ANTERIORES (mantenha se corretos e complete/corrija o que faltar) ---',
        `Título parcial: ${acc.title || book.title || ''}`,
        `Autor parcial: ${acc.author || '(faltando)'}`,
        `Gênero parcial: ${acc.bookGenre || '(faltando)'}`,
        `Assunto parcial: ${acc.subject || '(faltando)'}`,
        `Editora parcial: ${acc.publisher || '(faltando)'}`,
        `Ano parcial: ${acc.pubYear > 0 ? acc.pubYear : '(faltando)'}`,
        `Campos prioritários ainda faltando: ${missingNow.join(', ') || 'revisão final'}`
      );
    }

    if (waveText) {
      lines.push('--- TEXTO DESTA FAIXA DE PÁGINAS ---');
      lines.push(waveText);
    } else if (waveImages.length) {
      lines.push(`Analise as ${waveImages.length} imagens anexadas (páginas ${wave.startPage}–${endRead || wave.endPage}) procurando título oficial, autor, gênero, assunto, editora e ano (especialmente folha de rosto e ficha catalográfica).`);
    }

    const parts = [{ text: lines.join('\n') }];
    for (const img of waveImages) {
      if (img && img.data) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.data
          }
        });
      }
    }

    const aiRes = await callAiWave(parts, { modelId, signal });
    lastModelId = aiRes.modelId || lastModelId;

    const usage = aiRes.usageMetadata || {};
    totalTokensUsed += Number(usage.totalTokenCount) ||
      ((Number(usage.promptTokenCount) || 0) + (Number(usage.candidatesTokenCount) || 0));

    const parsed = parseJsonFromAiReply(aiRes.text);
    if (!parsed || typeof parsed !== 'object') {
      if (!gotValidResponse && wIdx === waves.length - 1) {
        throw new Error('A IA não retornou um JSON válido para este livro.');
      }
      if (!inspected.hasMorePages) break;
      continue;
    }

    gotValidResponse = true;

    const pTitle = cleanAiField(parsed.title, 220);
    const pAuthor = cleanAiField(parsed.author, 180);
    const pGenre = cleanAiMultiField(parsed.bookGenre, 140);
    const pSubject = cleanAiMultiField(parsed.subject, 180);
    const pPublisher = cleanAiField(parsed.publisher, 140);
    const pYear = cleanAiYear(parsed.pubYear);
    const pConf = cleanAiField(parsed.confidence, 20);
    const pNote = cleanAiField(parsed.note, 160);

    if (pTitle) acc.title = pTitle;
    if (pAuthor) acc.author = pAuthor;
    if (pGenre) acc.bookGenre = pGenre;
    if (pSubject) acc.subject = pSubject;
    if (pPublisher) acc.publisher = pPublisher;
    if (pYear > 0) acc.pubYear = pYear;
    if (pConf) acc.confidence = pConf;
    if (pNote) acc.note = pNote;

    // Parada antecipada: se encontrou todos os dados OU se a IA indicou que não precisa ler mais páginas
    const allFound = hasAllCoreFields(acc);
    const aiWantsMore = parsed.needMorePages === true;
    const hasCoreWithoutPubYear = Boolean(acc.title && acc.author && acc.bookGenre && acc.subject && !aiWantsMore);

    if (allFound || hasCoreWithoutPubYear || !inspected.hasMorePages) {
      break;
    }

    if (wIdx < waves.length - 1 && !signal?.aborted) {
      await sleep(WAVE_DELAY_MS, signal);
    }
  }

  if (!gotValidResponse) {
    throw new Error('A IA não conseguiu extrair metadados válidos deste documento.');
  }

  const finalTitle = acc.title || book.title || '';
  const pageTag = pagesRead > 0 ? `Lido até pág. ${pagesRead}` : 'Metadados';
  const metaAiNote = [
    pageTag,
    acc.confidence ? `Confiança: ${acc.confidence}` : '',
    acc.note
  ].filter(Boolean).join(' • ');

  // Grava apenas os 6 campos permitidos (Título, Autor, Gênero, Assunto, Editora, Ano); Pessoal nunca é enviado
  await updateLibraryBookMeta(book.id, {
    title: finalTitle,
    author: acc.author,
    bookGenre: acc.bookGenre,
    subject: acc.subject,
    publisher: acc.publisher,
    pubYear: acc.pubYear,
    metaSource: 'ai',
    metaAiNote
  });

  return {
    modelId: lastModelId,
    tokensUsed: totalTokensUsed,
    pagesRead,
    updated: {
      title: finalTitle,
      author: acc.author,
      bookGenre: acc.bookGenre,
      subject: acc.subject,
      publisher: acc.publisher,
      pubYear: acc.pubYear,
      metaSource: 'ai',
      metaAiNote
    }
  };
}

export function closeLibraryAiOrganizerModal() {
  if (typeof activeModalCleanup === 'function') {
    try {
      activeModalCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeModalCleanup = null;
  }
}

export async function openLibraryAiOrganizerModal({
  initialPersonal = '',
  onChanged = () => {},
  onOpenBook = null,
  onToast = () => {}
} = {}) {
  closeLibraryAiOrganizerModal();

  const prefs = getLibraryPrefs();
  const state = {
    tab: 'pending', // 'pending' | 'organized' | 'ai' | 'human'
    personalFilter: String(initialPersonal || ''),
    searchQuery: '',
    batchLimit: Math.max(1, Math.min(100, Number(prefs.aiBatchLimit) || 10)),
    maxPages: Math.max(1, Math.min(7, Number(prefs.aiMaxPages) || 7)),
    modelId: prefs.aiModelId || 'gemini-3.5-flash-lite',
    summary: null,
    books: [],
    totalMatched: 0,
    loadingList: false,
    listSeq: 0,
    runningBatch: false,
    singleBusyId: 0,
    abortController: null,
    batchDone: 0,
    batchTarget: 0,
    batchOk: 0,
    batchErrors: 0,
    batchCurrentTitle: '',
    batchStatusMsg: '',
    sessionTokens: 0,
    recentLogs: [],
    dirty: false
  };

  let destroyed = false;
  let searchTimer = null;

  const backdrop = document.createElement('div');
  backdrop.className = 'lib-dialog-backdrop lib-ai-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Organizador IA da Biblioteca');

  backdrop.innerHTML = `
    <div class="lib-dialog-sheet lib-ai-sheet">
      <div class="lib-dialog-head">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span style="color:var(--accent);display:inline-flex;">${renderUiIcon('geminiAi', { size: 19 })}</span>
          <h3 class="lib-dialog-title">Organizador IA da Biblioteca</h3>
        </div>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ai-close" aria-label="Fechar">
          ${renderUiIcon('close', { size: 16 })}
        </button>
      </div>

      <div class="lib-ai-body" id="lib-ai-body">
        <div class="lib-ai-stats-grid" id="lib-ai-stats"></div>

        <section class="lib-ai-panel" id="lib-ai-controls"></section>

        <div class="lib-ai-tabs-row" id="lib-ai-tabs"></div>

        <div class="lib-ai-filter-row">
          <input
            type="search"
            class="lib-search-input"
            id="lib-ai-search"
            placeholder="Filtrar lista por título, autor, gênero, assunto, editora ou ano..."
            value=""
            autocomplete="off"
          />
          <select class="lib-ai-select" id="lib-ai-personal-select" aria-label="Filtrar por classificação Pessoal">
            <option value="">Toda classificação Pessoal</option>
          </select>
        </div>

        <div class="lib-ai-list" id="lib-ai-list">
          <div class="lib-empty-card"><p>Carregando livros...</p></div>
        </div>
      </div>
    </div>
    <div id="lib-ai-subdialog-host"></div>
  `;

  document.body.appendChild(backdrop);

  const statsEl = backdrop.querySelector('#lib-ai-stats');
  const controlsEl = backdrop.querySelector('#lib-ai-controls');
  const tabsEl = backdrop.querySelector('#lib-ai-tabs');
  const searchInpEl = backdrop.querySelector('#lib-ai-search');
  const personalSelectEl = backdrop.querySelector('#lib-ai-personal-select');
  const listEl = backdrop.querySelector('#lib-ai-list');
  const subdialogHostEl = backdrop.querySelector('#lib-ai-subdialog-host');

  function closeSubdialog() {
    if (subdialogHostEl) subdialogHostEl.innerHTML = '';
  }

  function stopBatchIfRunning() {
    if (state.abortController) {
      try { state.abortController.abort(); } catch (err) {}
      state.abortController = null;
    }
    state.runningBatch = false;
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      if (subdialogHostEl && subdialogHostEl.children.length) {
        closeSubdialog();
        return;
      }
      if (!state.runningBatch) {
        closeLibraryAiOrganizerModal();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeModalCleanup = () => {
    destroyed = true;
    stopBatchIfRunning();
    window.removeEventListener('keydown', onKeyDown);
    if (searchTimer) {
      window.clearTimeout(searchTimer);
      searchTimer = null;
    }
    backdrop.remove();
    if (state.dirty) {
      onChanged();
    }
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop && !state.runningBatch) {
      closeLibraryAiOrganizerModal();
    }
  });

  backdrop.querySelector('#lib-ai-close')?.addEventListener('click', () => {
    if (state.runningBatch) {
      if (!window.confirm('Há uma varredura da IA em andamento. Deseja interromper e fechar?')) return;
      stopBatchIfRunning();
    }
    closeLibraryAiOrganizerModal();
  });

  // ==========================================================================
  // RENDERIZAÇÃO DO RESUMO, CONTROLES DE LOTE E ABAS
  // ==========================================================================

  function renderStats() {
    if (!statsEl) return;
    const s = state.summary || {};
    const total = Number(s.totalBooks) || 0;
    const pending = Number(s.pendingMetaCount) || 0;
    const organized = Number(s.organizedCount) || 0;
    const aiCnt = Number(s.aiOrganizedCount) || 0;
    const humanCnt = Number(s.humanOrganizedCount) || 0;
    const pct = total > 0 ? Math.min(100, Math.round((organized / total) * 100)) : 0;
    const daily = getDailyUsageSnapshot();

    statsEl.innerHTML = `
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Faltam preencher</span>
        <strong class="lib-ai-stat-val">${formatNumber(pending)}</strong>
        <span class="lib-ai-stat-sub">de ${formatNumber(total)} livros</span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Organizados (${pct}%)</span>
        <strong class="lib-ai-stat-val">${formatNumber(organized)}</strong>
        <span class="lib-ai-stat-sub">
          <span class="lib-src-badge lib-src-badge--ai">IA ${formatNumber(aiCnt)}</span>
          <span class="lib-src-badge lib-src-badge--human">Humano ${formatNumber(humanCnt)}</span>
        </span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Campos preenchidos</span>
        <strong class="lib-ai-stat-val" style="font-size:12.4px;">
          Autor ${formatNumber(s.withAuthorCount || 0)} • Gên. ${formatNumber(s.withGenreCount || 0)} • Ass. ${formatNumber(s.withSubjectCount || 0)} • Ed. ${formatNumber(s.withPublisherCount || 0)} • Ano ${formatNumber(s.withYearCount || 0)}
        </strong>
        <span class="lib-ai-stat-sub">Tokens hoje: ${formatNumber(daily.totalTokens || 0)}${state.sessionTokens > 0 ? ` • Sessão: ${formatNumber(state.sessionTokens)}` : ''}</span>
      </div>
    `;
  }

  function renderControls() {
    if (!controlsEl) return;
    const hasKey = hasGeminiApiKey();
    const s = state.summary || {};
    const pendingTotal = Number(s.pendingMetaCount) || 0;
    const presets = [5, 10, 20, 30, 50];

    const batchProgressPct = state.batchTarget > 0
      ? Math.min(100, Math.round((state.batchDone / state.batchTarget) * 100))
      : 0;

    controlsEl.innerHTML = `
      ${!hasKey ? `
        <div class="lib-ai-alert">
          Nenhuma chave de API do Gemini configurada. Cadastre sua chave gratuita em <strong>Configurações → IA Gemini</strong> para usar a varredura automática. Você ainda pode editar manualmente abaixo (etiqueta <strong>Humano</strong>).
        </div>
      ` : ''}

      <div class="lib-ai-ctrl-grid">
        <div class="lib-field">
          <label class="lib-field-label" for="lib-ai-limit-inp">Limite de livros nesta varredura (controle de tokens)</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <input
              type="number"
              min="1"
              max="100"
              class="lib-search-input"
              id="lib-ai-limit-inp"
              value="${state.batchLimit}"
              style="width:78px;min-height:32px;"
              ${state.runningBatch ? 'disabled' : ''}
            />
            ${presets.map((p) => `
              <button type="button" class="lib-chip${state.batchLimit === p ? ' is-active' : ''}" data-ai-preset="${p}" ${state.runningBatch ? 'disabled' : ''}>${p}</button>
            `).join('')}
          </div>
        </div>

        <div class="lib-field">
          <label class="lib-field-label" for="lib-ai-model-sel">Modelo IA e leitura progressiva (para antes se achar)</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <select class="lib-ai-select" id="lib-ai-model-sel" style="flex:1 1 170px;" ${state.runningBatch ? 'disabled' : ''}>
              ${FREE_TIER_MODELS.map((m) => `
                <option value="${escapeHtml(m.id)}"${state.modelId === m.id ? ' selected' : ''}>${escapeHtml(m.label)}</option>
              `).join('')}
            </select>
            <select class="lib-ai-select" id="lib-ai-pages-sel" style="width:138px;" ${state.runningBatch ? 'disabled' : ''}>
              ${[2, 3, 4, 5, 6, 7].map((n) => `
                <option value="${n}"${state.maxPages === n ? ' selected' : ''}>Até pág. ${n}</option>
              `).join('')}
            </select>
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;">
        <span style="font-size:12.2px;color:var(--text-muted);line-height:1.4;">
          A IA organiza <strong>Título, Autor, Gênero, Assunto, Editora e Ano</strong> (págs. 1–2 → 3–4 → 5–${state.maxPages}, parando antes se achar). A classificação <strong>Pessoal</strong> nunca é alterada pela IA.
        </span>

        <div style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0;">
          ${state.runningBatch ? `
            <button type="button" class="lib-btn lib-btn--danger" id="lib-ai-stop-btn">Parar varredura</button>
          ` : `
            <button
              type="button"
              class="lib-btn lib-btn--primary"
              id="lib-ai-start-btn"
              ${(!hasKey || pendingTotal <= 0) ? 'disabled' : ''}
            >
              ${renderUiIcon('geminiAi', { size: 15 })}
              <span>Organizar até ${state.batchLimit} pendentes${state.personalFilter ? ' neste Pessoal' : ''}</span>
            </button>
          `}
        </div>
      </div>

      ${(state.runningBatch || state.batchStatusMsg) ? `
        <div class="lib-ai-progress-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(state.batchStatusMsg || '')}</strong>
            ${state.batchTarget > 0 ? `<span style="flex-shrink:0;">${state.batchDone}/${state.batchTarget} (${batchProgressPct}%)</span>` : ''}
          </div>
          ${state.batchTarget > 0 ? `
            <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
              <div class="lib-shelf-progress-fill" style="width:${batchProgressPct}%;"></div>
            </div>
          ` : ''}
          ${state.batchCurrentTitle ? `<div style="font-size:12px;color:var(--text-muted);margin-top:5px;">Atual: ${escapeHtml(state.batchCurrentTitle)}</div>` : ''}
          ${state.recentLogs.length ? `
            <div class="lib-ai-log-strip">
              ${state.recentLogs.slice(0, 4).map((lg) => `<div class="lib-ai-log-line${lg.err ? ' is-err' : ''}">${escapeHtml(lg.text)}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
    `;

    controlsEl.querySelector('#lib-ai-limit-inp')?.addEventListener('change', (ev) => {
      const val = Math.max(1, Math.min(100, Math.round(Number(ev.target.value) || 10)));
      state.batchLimit = val;
      updateLibraryPrefs({ aiBatchLimit: val });
      renderControls();
    });

    controlsEl.querySelectorAll('[data-ai-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.getAttribute('data-ai-preset')) || 10;
        state.batchLimit = val;
        updateLibraryPrefs({ aiBatchLimit: val });
        renderControls();
      });
    });

    controlsEl.querySelector('#lib-ai-model-sel')?.addEventListener('change', (ev) => {
      state.modelId = ev.target.value || 'gemini-3.5-flash-lite';
      updateLibraryPrefs({ aiModelId: state.modelId });
    });

    controlsEl.querySelector('#lib-ai-pages-sel')?.addEventListener('change', (ev) => {
      state.maxPages = Math.max(1, Math.min(7, Number(ev.target.value) || 7));
      updateLibraryPrefs({ aiMaxPages: state.maxPages });
      renderControls();
    });

    controlsEl.querySelector('#lib-ai-start-btn')?.addEventListener('click', runAiBatch);
    controlsEl.querySelector('#lib-ai-stop-btn')?.addEventListener('click', () => {
      stopBatchIfRunning();
      state.batchStatusMsg = `Varredura pausada (${state.batchOk} organizado(s), ${state.batchErrors} erro(s)).`;
      state.batchCurrentTitle = '';
      renderControls();
      refreshOrganizer({ keepScroll: true });
    });
  }

  function renderTabs() {
    if (!tabsEl) return;
    const s = state.summary || {};
    const tabs = [
      { id: 'pending', label: `Faltam (${formatNumber(s.pendingMetaCount || 0)})` },
      { id: 'organized', label: `Organizados (${formatNumber(s.organizedCount || 0)})` },
      { id: 'ai', label: `IA (${formatNumber(s.aiOrganizedCount || 0)})` },
      { id: 'human', label: `Humano (${formatNumber(s.humanOrganizedCount || 0)})` }
    ];

    tabsEl.innerHTML = tabs.map((t) => `
      <button type="button" class="lib-chip${state.tab === t.id ? ' is-active' : ''}" data-ai-tab="${t.id}">
        ${t.label}
      </button>
    `).join('');

    tabsEl.querySelectorAll('[data-ai-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ai-tab') || 'pending';
        if (next === state.tab) return;
        state.tab = next;
        renderTabs();
        loadList({ append: false, resetScroll: true });
      });
    });
  }

  function syncPersonalSelect() {
    if (!personalSelectEl) return;
    const groups = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];
    const curVal = state.personalFilter;
    personalSelectEl.innerHTML = [
      '<option value="">Toda classificação Pessoal</option>',
      ...groups.map((g) => `<option value="${escapeHtml(g.path)}"${curVal === g.path ? ' selected' : ''}>${escapeHtml(g.path)} (${g.totalCount})</option>`)
    ].join('');
  }

  // ==========================================================================
  // LISTA DE LIVROS (COM ETIQUETAS DISCRETAS "IA" E "HUMANO" SOMENTE AQUI)
  // ==========================================================================

  function renderOriginBadge(metaSource) {
    if (metaSource === 'ai') {
      return '<span class="lib-src-badge lib-src-badge--ai" title="Organizado pela IA — revise e confirme se estiver correto">IA</span>';
    }
    if (metaSource === 'human') {
      return '<span class="lib-src-badge lib-src-badge--human" title="Organizado ou conferido manualmente por você">Humano</span>';
    }
    return '<span class="lib-src-badge lib-src-badge--pending">Pendente</span>';
  }

  function renderList({ preserveScrollTop = null } = {}) {
    if (!listEl) return;

    if (!state.books.length) {
      if (state.loadingList) {
        listEl.innerHTML = '<div class="lib-empty-card"><p>Carregando lista...</p></div>';
      } else if (state.tab === 'pending') {
        listEl.innerHTML = '<div class="lib-empty-card"><h3>Nenhum livro pendente neste filtro</h3><p>Todos os livros desta seleção já foram organizados.</p></div>';
      } else {
        listEl.innerHTML = '<div class="lib-empty-card"><p>Nenhum livro encontrado nesta lista com os filtros atuais.</p></div>';
      }
      return;
    }

    const hasKey = hasGeminiApiKey();

    const rowsHtml = state.books.map((b, idx) => {
      const isBusy = state.singleBusyId === b.id;
      const metaChips = [
        b.author ? `Autor: ${b.author}` : 'Autor: —',
        b.bookGenre ? `Gênero: ${b.bookGenre}` : '',
        b.subject ? `Assunto: ${b.subject}` : '',
        b.publisher ? `Ed.: ${b.publisher}` : '',
        Number(b.pubYear) > 0 ? `Ano: ${b.pubYear}` : '',
        b.categoryPath ? `Pessoal: ${b.categoryPath}` : ''
      ].filter(Boolean);

      return `
        <div class="lib-ai-row">
          <div class="lib-ai-row-main">
            <div class="lib-ai-row-head">
              ${renderOriginBadge(b.metaSource)}
              <span class="lib-ai-row-title">${escapeHtml(b.title)}</span>
              <span class="lib-ai-fmt-tag">${escapeHtml((b.format || '').toUpperCase())}</span>
            </div>
            <div class="lib-ai-row-meta">
              ${metaChips.map((m) => `<span>${escapeHtml(m)}</span>`).join(' <span style="opacity:0.45;">•</span> ')}
            </div>
            ${b.metaAiNote ? `<div class="lib-ai-row-note">${escapeHtml(b.metaAiNote)}</div>` : ''}
          </div>

          <div class="lib-ai-row-actions">
            ${b.metaSource === 'ai' ? `
              <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-ai-confirm-idx="${idx}" ${state.runningBatch || isBusy ? 'disabled' : ''} title="Confirmar que os dados estão corretos (marca como Humano)">
                &#10003; Confirmar
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--sm" data-ai-run-one-idx="${idx}" ${(!hasKey || state.runningBatch || isBusy) ? 'disabled' : ''} title="Ler metadados e páginas iniciais (até pág. ${state.maxPages}) com a IA">
              ${isBusy ? 'Lendo...' : (b.metaSource ? 'Reanalisar IA' : 'Analisar IA')}
            </button>
            <button type="button" class="lib-btn lib-btn--sm" data-ai-edit-idx="${idx}" ${state.runningBatch || isBusy ? 'disabled' : ''}>
              Editar
            </button>
            ${typeof onOpenBook === 'function' ? `
              <button type="button" class="lib-btn lib-btn--sm" data-ai-open-idx="${idx}" title="Abrir documento para conferir">
                Abrir
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    const remaining = Math.max(0, state.totalMatched - state.books.length);
    const loadMoreHtml = remaining > 0
      ? `
        <div class="lib-load-more-wrap">
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-ai-load-more" ${state.loadingList ? 'disabled' : ''}>
            ${state.loadingList ? 'Carregando...' : `Carregar mais (+${formatNumber(remaining)})`}
          </button>
        </div>
      `
      : '';

    listEl.innerHTML = `${rowsHtml}${loadMoreHtml}`;
    if (typeof preserveScrollTop === 'number') {
      listEl.scrollTop = preserveScrollTop;
    }
  }

  // ==========================================================================
  // CONSULTA DE DADOS E EXECUÇÃO DO LOTE DA IA
  // ==========================================================================

  async function loadList({ append = false, resetScroll = false } = {}) {
    if (destroyed) return;
    const seq = ++state.listSeq;
    state.loadingList = true;
    const prevTop = (!resetScroll && listEl) ? listEl.scrollTop : 0;

    try {
      const sortBy = state.tab === 'pending' ? 'pending_priority' : 'meta_updated';
      const res = await queryLibraryBooks({
        tab: 'all',
        categoryPath: state.personalFilter,
        includeSubgroups: true,
        query: state.searchQuery,
        sortBy,
        metaStatus: state.tab,
        limit: PAGE_SIZE,
        offset: append ? state.books.length : 0
      });
      if (destroyed || seq !== state.listSeq) return;
      const items = Array.isArray(res && res.items) ? res.items : [];
      state.totalMatched = Number(res && res.total) || items.length;
      state.books = append ? [...state.books, ...items] : items;
    } catch (err) {
      if (destroyed || seq !== state.listSeq) return;
      appLogger.error('LIBRARY_AI', 'Erro ao consultar fila do Organizador IA', err);
      onToast((err && err.message) || 'Erro ao carregar livros.');
    } finally {
      if (!destroyed && seq === state.listSeq) {
        state.loadingList = false;
        renderList({ preserveScrollTop: resetScroll ? 0 : prevTop });
      }
    }
  }

  async function refreshOrganizer({ keepScroll = true } = {}) {
    if (destroyed) return;
    try {
      state.summary = await getLibrarySummary({ force: true });
      if (destroyed) return;
      renderStats();
      renderControls();
      renderTabs();
      syncPersonalSelect();
      await loadList({ append: false, resetScroll: !keepScroll });
    } catch (err) {
      appLogger.error('LIBRARY_AI', 'Erro ao atualizar resumo do Organizador IA', err);
    }
  }

  function pushBatchLog(text, err = false) {
    state.recentLogs = [{ text, err }, ...state.recentLogs].slice(0, 8);
  }

  async function runAiBatch() {
    if (state.runningBatch) return;
    if (!hasGeminiApiKey()) {
      onToast('Configure sua chave da API do Gemini antes de iniciar.');
      return;
    }

    const limit = Math.max(1, Math.min(100, Number(state.batchLimit) || 10));
    state.runningBatch = true;
    state.abortController = new AbortController();
    const signal = state.abortController.signal;

    state.batchDone = 0;
    state.batchTarget = 0;
    state.batchOk = 0;
    state.batchErrors = 0;
    state.batchCurrentTitle = '';
    state.batchStatusMsg = 'Selecionando livros pendentes...';
    state.recentLogs = [];
    renderControls();

    try {
      const queueRes = await queryLibraryBooks({
        tab: 'all',
        categoryPath: state.personalFilter,
        includeSubgroups: true,
        query: state.searchQuery,
        sortBy: 'pending_priority',
        metaStatus: 'pending',
        limit,
        offset: 0
      });

      const queue = Array.isArray(queueRes && queueRes.items) ? queueRes.items : [];
      if (!queue.length) {
        state.runningBatch = false;
        state.batchStatusMsg = 'Nenhum livro pendente encontrado para este filtro.';
        renderControls();
        return;
      }

      state.batchTarget = queue.length;

      for (let i = 0; i < queue.length; i++) {
        if (destroyed || signal.aborted) break;
        const book = queue[i];
        state.batchCurrentTitle = book.title || book.fileName || '';
        state.batchStatusMsg = `Analisando livro ${i + 1} de ${queue.length}...`;
        renderControls();

        try {
          const r = await analyzeSingleBookWithAi(book, {
            modelId: state.modelId,
            maxPages: state.maxPages,
            signal,
            onWaveStatus: (waveMsg) => {
              if (destroyed || signal.aborted) return;
              state.batchStatusMsg = `Livro ${i + 1}/${queue.length} • ${waveMsg}`;
              renderControls();
            }
          });
          state.batchOk++;
          state.sessionTokens += Number(r.tokensUsed) || 0;
          state.dirty = true;

          const resumo = [
            r.pagesRead > 0 ? `pág. ${r.pagesRead}` : '',
            r.updated.author ? r.updated.author : '',
            r.updated.bookGenre ? r.updated.bookGenre : '',
            r.updated.publisher ? r.updated.publisher : '',
            r.updated.pubYear > 0 ? String(r.updated.pubYear) : ''
          ].filter(Boolean).join(' • ') || 'Revisado pela IA';
          pushBatchLog(`✓ ${r.updated.title || book.title}: ${resumo}`, false);
        } catch (err) {
          if (err && err.code === 'ABORTED') break;
          state.batchErrors++;
          const msg = (err && err.message) || 'Falha ao analisar livro.';
          pushBatchLog(`✗ ${book.title}: ${msg}`, true);

          if (err && (err.code === 'NO_API_KEY' || err.status === 400 || err.status === 403)) {
            state.batchStatusMsg = `Interrompido: ${msg}`;
            break;
          }
        }

        state.batchDone = i + 1;
        state.summary = await getLibrarySummary({ force: true }).catch(() => state.summary);
        renderStats();
        renderControls();
        renderTabs();

        if (i < queue.length - 1 && !signal.aborted && !destroyed) {
          await sleep(BATCH_DELAY_MS, signal);
        }
      }

      if (!destroyed) {
        if (signal.aborted) {
          state.batchStatusMsg = `Pausado em ${state.batchDone}/${state.batchTarget} (${state.batchOk} organizado(s)).`;
        } else {
          state.batchStatusMsg = `Lote concluído: ${state.batchOk} organizado(s), ${state.batchErrors} erro(s).`;
        }
      }
    } catch (err) {
      if (!destroyed) {
        state.batchStatusMsg = `Erro no lote: ${(err && err.message) || 'Falha inesperada.'}`;
      }
    } finally {
      state.runningBatch = false;
      state.abortController = null;
      state.batchCurrentTitle = '';
      if (!destroyed) {
        await refreshOrganizer({ keepScroll: true });
      }
    }
  }

  async function runSingleBookAi(book) {
    if (!book || state.runningBatch || state.singleBusyId) return;
    if (!hasGeminiApiKey()) {
      onToast('Configure sua chave da API do Gemini antes de usar a IA.');
      return;
    }

    state.singleBusyId = book.id;
    renderList({ preserveScrollTop: listEl ? listEl.scrollTop : 0 });
    try {
      const r = await analyzeSingleBookWithAi(book, {
        modelId: state.modelId,
        maxPages: state.maxPages
      });
      state.sessionTokens += Number(r.tokensUsed) || 0;
      state.dirty = true;
      onToast(`Organizado pela IA (até pág. ${r.pagesRead || 1}): ${r.updated.author || r.updated.title}`);
    } catch (err) {
      onToast((err && err.message) || 'Falha ao analisar este livro com a IA.');
    } finally {
      state.singleBusyId = 0;
      if (!destroyed) {
        await refreshOrganizer({ keepScroll: true });
      }
    }
  }

  // ==========================================================================
  // EDIÇÃO MANUAL (GRAVA ETIQUETA "HUMANO" — ÚNICA QUE PODE EDITAR PESSOAL)
  // ==========================================================================

  function openManualReviewDialog(book) {
    if (!subdialogHostEl || !book) return;
    const allPersonal = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];

    subdialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-ai-sub-bg" style="z-index:1560;">
        <div class="lib-dialog-sheet" style="max-width:520px;">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Revisar / Editar (Marca como Humano)</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ai-sub-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <form class="lib-dialog-body" id="lib-ai-edit-form">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-title">Título</label>
              <input type="text" class="lib-search-input" id="lib-ae-title" value="${escapeHtml(book.title || '')}" />
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-author">Autor</label>
              <input type="text" class="lib-search-input" id="lib-ae-author" value="${escapeHtml(book.author || '')}" placeholder="Ex.: Alister McGrath" />
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ae-genre">Gênero</label>
                <input type="text" class="lib-search-input" id="lib-ae-genre" value="${escapeHtml(book.bookGenre || '')}" placeholder="Ex.: Teologia Sistemática" />
              </div>
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ae-subject">Assunto</label>
                <input type="text" class="lib-search-input" id="lib-ae-subject" value="${escapeHtml(book.subject || '')}" placeholder="Ex.: Cristologia; Graça" />
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 110px;gap:8px;">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ae-pub">Editora</label>
                <input type="text" class="lib-search-input" id="lib-ae-pub" value="${escapeHtml(book.publisher || '')}" placeholder="Ex.: Vida Nova" />
              </div>
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ae-year">Ano</label>
                <input type="number" min="0" max="2100" class="lib-search-input" id="lib-ae-year" value="${Number(book.pubYear) > 0 ? Number(book.pubYear) : ''}" placeholder="Ex.: 2021" />
              </div>
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-personal">Pessoal (exclusivo seu — a IA não altera)</label>
              <input type="text" class="lib-search-input" id="lib-ae-personal" list="lib-ae-personal-list" value="${escapeHtml(book.categoryPath || '')}" placeholder="Ex.: Apologética/Alister McGrath" />
              <datalist id="lib-ae-personal-list">
                ${allPersonal.map((g) => `<option value="${escapeHtml(g.path)}"></option>`).join('')}
              </datalist>
            </div>

            <div class="lib-toolbar-row" style="justify-content:space-between;border-top:1px solid var(--border);padding-top:10px;">
              ${book.metaSource ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-ae-reset-pending">Voltar p/ pendente</button>' : '<span></span>'}
              <div style="display:inline-flex;gap:6px;">
                <button type="button" class="lib-btn" id="lib-ae-cancel">Cancelar</button>
                <button type="submit" class="lib-btn lib-btn--primary">Salvar (Humano)</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    `;

    subdialogHostEl.querySelector('#lib-ai-sub-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-ai-sub-bg') closeSubdialog();
    });
    subdialogHostEl.querySelector('#lib-ai-sub-close')?.addEventListener('click', closeSubdialog);
    subdialogHostEl.querySelector('#lib-ae-cancel')?.addEventListener('click', closeSubdialog);

    subdialogHostEl.querySelector('#lib-ae-reset-pending')?.addEventListener('click', async () => {
      await updateLibraryBookMeta(book.id, { metaSource: '', metaAiNote: '' });
      state.dirty = true;
      closeSubdialog();
      onToast('Livro devolvido para a fila de pendentes.');
      await refreshOrganizer({ keepScroll: true });
    });

    subdialogHostEl.querySelector('#lib-ai-edit-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (subdialogHostEl.querySelector('#lib-ae-title')?.value || '').trim();
      const author = (subdialogHostEl.querySelector('#lib-ae-author')?.value || '').trim();
      const bookGenre = (subdialogHostEl.querySelector('#lib-ae-genre')?.value || '').trim();
      const subject = (subdialogHostEl.querySelector('#lib-ae-subject')?.value || '').trim();
      const publisher = (subdialogHostEl.querySelector('#lib-ae-pub')?.value || '').trim();
      const pubYear = Number(subdialogHostEl.querySelector('#lib-ae-year')?.value) || 0;
      const categoryPath = (subdialogHostEl.querySelector('#lib-ae-personal')?.value || '').trim();

      await updateLibraryBookMeta(book.id, {
        title: title || book.title,
        author,
        bookGenre,
        subject,
        publisher,
        pubYear,
        categoryPath,
        metaSource: 'human',
        metaAiNote: ''
      });
      state.dirty = true;
      closeSubdialog();
      onToast('Salvo e marcado como organizado por Humano.');
      await refreshOrganizer({ keepScroll: true });
    });
  }

  // ==========================================================================
  // EVENTOS DA LISTA E FILTROS
  // ==========================================================================

  searchInpEl?.addEventListener('input', () => {
    state.searchQuery = searchInpEl.value || '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      loadList({ append: false, resetScroll: true });
    }, 180);
  });

  personalSelectEl?.addEventListener('change', () => {
    state.personalFilter = personalSelectEl.value || '';
    renderControls();
    loadList({ append: false, resetScroll: true });
  });

  listEl?.addEventListener('click', async (ev) => {
    const confirmBtn = ev.target.closest('[data-ai-confirm-idx]');
    if (confirmBtn) {
      const idx = Number(confirmBtn.getAttribute('data-ai-confirm-idx'));
      const b = state.books[idx];
      if (!b) return;
      await updateLibraryBookMeta(b.id, { metaSource: 'human' });
      state.dirty = true;
      onToast('Confirmado e marcado como Humano.');
      await refreshOrganizer({ keepScroll: true });
      return;
    }

    const runOneBtn = ev.target.closest('[data-ai-run-one-idx]');
    if (runOneBtn) {
      const idx = Number(runOneBtn.getAttribute('data-ai-run-one-idx'));
      const b = state.books[idx];
      if (b) runSingleBookAi(b);
      return;
    }

    const editBtn = ev.target.closest('[data-ai-edit-idx]');
    if (editBtn) {
      const idx = Number(editBtn.getAttribute('data-ai-edit-idx'));
      const b = state.books[idx];
      if (b) openManualReviewDialog(b);
      return;
    }

    const openBtn = ev.target.closest('[data-ai-open-idx]');
    if (openBtn) {
      const idx = Number(openBtn.getAttribute('data-ai-open-idx'));
      const b = state.books[idx];
      if (b && typeof onOpenBook === 'function') {
        closeLibraryAiOrganizerModal();
        onOpenBook(b);
      }
      return;
    }

    const moreBtn = ev.target.closest('#lib-ai-load-more');
    if (moreBtn) {
      loadList({ append: true, resetScroll: false });
    }
  });

  await refreshOrganizer({ keepScroll: false });
}

// FIM library-ai-organizer.js
