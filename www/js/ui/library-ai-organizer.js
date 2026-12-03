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
  if (/^(null|none|n\/a|desconhecido|unknown|não informado|nao informado|sem série|sem serie|-|—)$/i.test(s)) {
    return '';
  }
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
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

const SYSTEM_PROMPT = [
  'Você é um catalogador bibliográfico rigoroso especializado em livros teológicos, bíblicos, acadêmicos e gerais.',
  'Sua tarefa é extrair e padronizar metadados bibliográficos REAIS a partir do nome do arquivo, metadados internos e páginas iniciais (texto ou imagens de capa, folha de rosto e ficha catalográfica).',
  'Regras obrigatórias:',
  '1. Responda APENAS com um objeto JSON válido, sem texto fora do JSON.',
  '2. Nunca invente autor, série, editora ou ano se não estiverem claros nas evidências ou se não tiver certeza bibliográfica firme.',
  '3. Padronize o nome do autor na ordem direta (ex.: "C. S. Lewis", "Alister McGrath", "Hernandes Dias Lopes"). Se houver mais de um autor, separe por "; ". Corrija acentuação quebrada.',
  '4. Só preencha "series" se a obra claramente pertencer a uma série/coleção editorial (ex.: "Comentário Expositivo", "Série Cultura Bíblica"). Para livro avulso, retorne "".',
  '5. Em "pubYear", retorne apenas o ano inteiro de 4 dígitos (ex.: 2018) ou 0 se não constar.',
  '6. Em "title", limpe códigos ou extensões do nome do arquivo e preserve subtítulo relevante se existir; se o título atual já estiver limpo e correto, mantenha-o.',
  '7. Só preencha "suggestedCategory" se o campo "currentGenre" estiver vazio e o pedido permitir sugerir gênero, priorizando os gêneros já existentes fornecidos.',
  'Formato exato do JSON:',
  '{"title":"","author":"","series":"","pubYear":0,"publisher":"","suggestedCategory":"","confidence":"alta|media|baixa","note":"resumo curto de onde obteve os dados"}'
].join('\n');

async function analyzeSingleBookWithAi(book, {
  modelId = 'gemini-3.5-flash-lite',
  maxPdfPages = 3,
  fillEmptyGenre = false,
  existingGenres = [],
  signal = null
} = {}) {
  const inspected = await inspectLibraryBookForAi(book.path, book.format, {
    maxPages: maxPdfPages
  });

  if (signal && signal.aborted) {
    throw new GeminiApiError('Varredura interrompida.', { code: 'ABORTED' });
  }

  const lines = [
    `Título atual no catálogo: ${book.title || ''}`,
    `Nome do arquivo: ${inspected.fileName || book.fileName || ''}`,
    `Pasta do arquivo: ${inspected.parentPath || ''}`,
    `Formato: ${(inspected.format || book.format || '').toUpperCase()}`,
    `Gênero atual (currentGenre): ${book.categoryPath || '(vazio)'}`,
    `Metadado título interno: ${inspected.metaTitle || ''}`,
    `Metadado autor interno: ${inspected.metaAuthor || ''}`,
    `Metadado série/assunto interno: ${inspected.metaSeries || ''}`,
    `Metadado editora interno: ${inspected.metaPublisher || ''}`,
    `Metadado data interno: ${inspected.metaDate || ''}`
  ];

  if (inspected.metaDescription) {
    lines.push(`Descrição interna: ${inspected.metaDescription}`);
  }

  if (fillEmptyGenre && !book.categoryPath && Array.isArray(existingGenres) && existingGenres.length) {
    const topGenres = existingGenres.slice(0, 60).map((g) => g.path).join(', ');
    lines.push(`Gêneros existentes na biblioteca (escolha um compatível se possível): ${topGenres}`);
  } else {
    lines.push('NÃO altere o gênero: retorne "suggestedCategory": "".');
  }

  if (inspected.textExcerpt) {
    lines.push('--- TEXTO DAS PÁGINAS INICIAIS ---');
    lines.push(inspected.textExcerpt);
  } else if (Array.isArray(inspected.pageImages) && inspected.pageImages.length) {
    lines.push(`Analise as ${inspected.pageImages.length} imagens anexadas das páginas iniciais do PDF (capa, folha de rosto e ficha catalográfica) para identificar título, autor, série, editora e ano.`);
  }

  const parts = [{ text: lines.join('\n') }];
  const pageImages = Array.isArray(inspected.pageImages) ? inspected.pageImages : [];
  for (const img of pageImages) {
    if (img && img.data) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType || 'image/jpeg',
          data: img.data
        }
      });
    }
  }

  const cfg = getGeminiConfig();
  const cascade = buildModelCascade(modelId, cfg.fallbackCascade !== false);

  let lastErr = null;
  let aiRes = null;

  for (let i = 0; i < cascade.length; i++) {
    const candidateModel = cascade[i];
    try {
      aiRes = await callGeminiGenerateContent({
        modelId: candidateModel,
        systemInstruction: SYSTEM_PROMPT,
        contents: [{ role: 'user', parts }],
        thinkingLevel: 'LOW',
        maxOutputTokens: 1024,
        signal
      });
      break;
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

  if (!aiRes) {
    throw lastErr || new Error('Sem resposta da IA.');
  }

  const parsed = parseJsonFromAiReply(aiRes.text);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('A IA não retornou um JSON válido para este livro.');
  }

  const nextTitle = cleanAiField(parsed.title, 220) || book.title || '';
  const nextAuthor = cleanAiField(parsed.author, 180);
  const nextSeries = cleanAiField(parsed.series, 160);
  const nextPublisher = cleanAiField(parsed.publisher, 140);
  const nextYear = cleanAiYear(parsed.pubYear);
  const nextGenre = (fillEmptyGenre && !book.categoryPath)
    ? cleanAiField(parsed.suggestedCategory, 140)
    : undefined;
  const conf = cleanAiField(parsed.confidence, 20);
  const noteRaw = cleanAiField(parsed.note, 180);
  const metaAiNote = [conf ? `Confiança: ${conf}` : '', noteRaw].filter(Boolean).join(' • ');

  await updateLibraryBookMeta(book.id, {
    title: nextTitle,
    author: nextAuthor,
    series: nextSeries,
    publisher: nextPublisher,
    pubYear: nextYear,
    ...(nextGenre ? { categoryPath: nextGenre } : {}),
    metaSource: 'ai',
    metaAiNote
  });

  const usage = aiRes.usageMetadata || {};
  const tokensUsed = Number(usage.totalTokenCount) ||
    ((Number(usage.promptTokenCount) || 0) + (Number(usage.candidatesTokenCount) || 0));

  return {
    modelId: aiRes.modelId || modelId,
    tokensUsed,
    updated: {
      title: nextTitle,
      author: nextAuthor,
      series: nextSeries,
      publisher: nextPublisher,
      pubYear: nextYear,
      ...(nextGenre ? { categoryPath: nextGenre } : {}),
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
  initialGenre = '',
  onChanged = () => {},
  onOpenBook = null,
  onToast = () => {}
} = {}) {
  closeLibraryAiOrganizerModal();

  const prefs = getLibraryPrefs();
  const state = {
    tab: 'pending', // 'pending' | 'organized' | 'ai' | 'human'
    genreFilter: String(initialGenre || ''),
    searchQuery: '',
    batchLimit: Math.max(1, Math.min(100, Number(prefs.aiBatchLimit) || 10)),
    pdfPages: Math.max(1, Math.min(5, Number(prefs.aiPdfPages) || 3)),
    modelId: prefs.aiModelId || 'gemini-3.5-flash-lite',
    fillEmptyGenre: false,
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
            placeholder="Filtrar lista por título, autor, série ou ano..."
            value=""
            autocomplete="off"
          />
          <select class="lib-ai-select" id="lib-ai-genre-select" aria-label="Filtrar por gênero">
            <option value="">Todos os gêneros</option>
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
  const genreSelectEl = backdrop.querySelector('#lib-ai-genre-select');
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
        <strong class="lib-ai-stat-val" style="font-size:13.5px;">
          Autor ${formatNumber(s.withAuthorCount || 0)} • Série ${formatNumber(s.withSeriesCount || 0)} • Ano ${formatNumber(s.withYearCount || 0)}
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
          <label class="lib-field-label" for="lib-ai-model-sel">Modelo IA e páginas iniciais (PDF)</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <select class="lib-ai-select" id="lib-ai-model-sel" style="flex:1 1 180px;" ${state.runningBatch ? 'disabled' : ''}>
              ${FREE_TIER_MODELS.map((m) => `
                <option value="${escapeHtml(m.id)}"${state.modelId === m.id ? ' selected' : ''}>${escapeHtml(m.label)}</option>
              `).join('')}
            </select>
            <select class="lib-ai-select" id="lib-ai-pages-sel" style="width:116px;" ${state.runningBatch ? 'disabled' : ''}>
              ${[1, 2, 3, 4, 5].map((n) => `
                <option value="${n}"${state.pdfPages === n ? ' selected' : ''}>${n} ${n === 1 ? 'pág. PDF' : 'págs. PDF'}</option>
              `).join('')}
            </select>
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;">
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.8px;cursor:pointer;">
          <input type="checkbox" id="lib-ai-fill-genre" ${state.fillEmptyGenre ? 'checked' : ''} ${state.runningBatch ? 'disabled' : ''} />
          <span>Sugerir gênero pela IA somente se o livro estiver sem gênero</span>
        </label>

        <div style="display:inline-flex;align-items:center;gap:6px;">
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
              <span>Organizar até ${state.batchLimit} pendentes${state.genreFilter ? ' neste gênero' : ''}</span>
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
      state.pdfPages = Math.max(1, Math.min(5, Number(ev.target.value) || 3));
      updateLibraryPrefs({ aiPdfPages: state.pdfPages });
    });

    controlsEl.querySelector('#lib-ai-fill-genre')?.addEventListener('change', (ev) => {
      state.fillEmptyGenre = Boolean(ev.target.checked);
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

  function syncGenreSelect() {
    if (!genreSelectEl) return;
    const groups = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];
    const curVal = state.genreFilter;
    genreSelectEl.innerHTML = [
      '<option value="">Todos os gêneros</option>',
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
        b.series ? `Série: ${b.series}` : '',
        b.pubYear > 0 ? `Ano: ${b.pubYear}` : '',
        b.publisher ? `Ed.: ${b.publisher}` : '',
        b.categoryPath ? `Gênero: ${b.categoryPath}` : ''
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
            <button type="button" class="lib-btn lib-btn--sm" data-ai-run-one-idx="${idx}" ${(!hasKey || state.runningBatch || isBusy) ? 'disabled' : ''} title="Ler metadados e páginas iniciais com a IA">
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
        categoryPath: state.genreFilter,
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
      syncGenreSelect();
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
        categoryPath: state.genreFilter,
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
      const existingGenres = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];

      for (let i = 0; i < queue.length; i++) {
        if (destroyed || signal.aborted) break;
        const book = queue[i];
        state.batchCurrentTitle = book.title || book.fileName || '';
        state.batchStatusMsg = `Analisando livro ${i + 1} de ${queue.length}...`;
        renderControls();

        try {
          const r = await analyzeSingleBookWithAi(book, {
            modelId: state.modelId,
            maxPdfPages: state.pdfPages,
            fillEmptyGenre: state.fillEmptyGenre,
            existingGenres,
            signal
          });
          state.batchOk++;
          state.sessionTokens += Number(r.tokensUsed) || 0;
          state.dirty = true;

          const resumo = [
            r.updated.author ? `Autor: ${r.updated.author}` : '',
            r.updated.series ? `Série: ${r.updated.series}` : '',
            r.updated.pubYear > 0 ? `Ano: ${r.updated.pubYear}` : ''
          ].filter(Boolean).join(' • ') || 'Revisado pela IA';
          pushBatchLog(`✓ ${book.title}: ${resumo}`, false);
        } catch (err) {
          if (err && err.code === 'ABORTED') break;
          state.batchErrors++;
          const msg = (err && err.message) || 'Falha ao analisar livro.';
          pushBatchLog(`✗ ${book.title}: ${msg}`, true);

          // Erro fatal de chave/acesso interrompe imediatamente o restante do lote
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
      const existingGenres = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];
      const r = await analyzeSingleBookWithAi(book, {
        modelId: state.modelId,
        maxPdfPages: state.pdfPages,
        fillEmptyGenre: state.fillEmptyGenre,
        existingGenres
      });
      state.sessionTokens += Number(r.tokensUsed) || 0;
      state.dirty = true;
      onToast(`Organizado pela IA: ${r.updated.author || r.updated.title}`);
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
  // EDIÇÃO MANUAL (GRAVA ETIQUETA "HUMANO")
  // ==========================================================================

  function openManualReviewDialog(book) {
    if (!subdialogHostEl || !book) return;
    const allGenres = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];

    subdialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-ai-sub-bg" style="z-index:1560;">
        <div class="lib-dialog-sheet" style="max-width:500px;">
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

            <div style="display:grid;grid-template-columns:1fr 110px;gap:8px;">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ae-series">Série / Coleção</label>
                <input type="text" class="lib-search-input" id="lib-ae-series" value="${escapeHtml(book.series || '')}" placeholder="Opcional" />
              </div>
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ae-year">Ano</label>
                <input type="number" min="0" max="2100" class="lib-search-input" id="lib-ae-year" value="${book.pubYear > 0 ? book.pubYear : ''}" placeholder="Ex.: 2021" />
              </div>
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-pub">Editora</label>
              <input type="text" class="lib-search-input" id="lib-ae-pub" value="${escapeHtml(book.publisher || '')}" placeholder="Opcional" />
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-ae-genre">Gênero / Subgênero</label>
              <input type="text" class="lib-search-input" id="lib-ae-genre" list="lib-ae-genre-list" value="${escapeHtml(book.categoryPath || '')}" placeholder="Ex.: Apologética/Alister McGrath" />
              <datalist id="lib-ae-genre-list">
                ${allGenres.map((g) => `<option value="${escapeHtml(g.path)}"></option>`).join('')}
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
      const series = (subdialogHostEl.querySelector('#lib-ae-series')?.value || '').trim();
      const pubYear = Number(subdialogHostEl.querySelector('#lib-ae-year')?.value) || 0;
      const publisher = (subdialogHostEl.querySelector('#lib-ae-pub')?.value || '').trim();
      const categoryPath = (subdialogHostEl.querySelector('#lib-ae-genre')?.value || '').trim();

      await updateLibraryBookMeta(book.id, {
        title: title || book.title,
        author,
        series,
        pubYear,
        publisher,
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

  genreSelectEl?.addEventListener('change', () => {
    state.genreFilter = genreSelectEl.value || '';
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
