/**
 * Motor do Notebook da área IA (v2 — Híbrido + Dual-Instance + OCR Off-line).
 * - Importa fontes do acervo local (Bíblias, Comentários, Dicionários e livros PDF/EPUB da Biblioteca)
 *   em modo estritamente somente leitura.
 * - Para PDFs: prioriza extração local off-line (PdfBox + ML Kit OCR v2 com 0 tokens) e
 *   suporta Leitura Integral por partes (Map-Reduce cumulativo) via gemini-notebook-book-pipeline.js.
 * - Executa chat ancorado apenas nas fontes marcadas, exigindo citações explícitas [Fonte N].
 * - Gera 9 artefatos de estudo (5 clássicos + Mapa Mental, Flashcards, Quiz e Podcast 2 Vozes).
 */

import { store } from '../core/store.js';
import { formatReference, getBookName } from '../core/canon.js';
import { callGeminiGenerateContent, GeminiApiError } from './gemini-client.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  hasGeminiApiKey
} from './gemini-config.js';
import {
  parseFlexibleReference,
  stripHtmlToPlain,
  execBuscarPassagem,
  execConsultarComentarios,
  execConsultarDicionario
} from './gemini-tools-exegesis.js';
import { NOTEBOOK_STUDIO_V2_PRESETS } from './gemini-notebook-studio-v2.js';
import { processFullBookForNotebookAndLibrary } from './gemini-notebook-book-pipeline.js';
import {
  isLibraryReaderAvailable,
  queryLibraryBooks,
  openEpubBook,
  loadEpubChapter,
  openPdfBook,
  renderPdfBookPage,
  closePdfBook
} from '../formats/library-service.js';
import {
  isPdfOfflineOcrAvailable,
  extractPdfTextPages,
  extractPdfOutline,
  analyzePdfForChunking
} from '../formats/library-pdf-ocr-service.js';

export const EXTERNAL_GEMINI_NOTEBOOK_URL = 'https://notebooklm.google.com/';

const MAX_CONTEXT_CHARS = 160000;
const MAX_PDF_IMPORT_PAGES_OFFLINE = 25;
const MAX_PDF_IMPORT_PAGES_VISION = 6;
const MAX_EPUB_IMPORT_CHAPTERS = 16;

const BASE_STUDIO_PRESETS = Object.freeze([
  {
    id: 'briefing',
    title: 'Resumo Executivo',
    sub: 'Sintetiza as teses principais, argumentos centrais e conclusões de todas as fontes marcadas com citações [Fonte N].',
    prompt: [
      'Elabore um **Resumo Executivo (Briefing)** abrangente e bem estruturado cobrindo todas as fontes marcadas deste caderno.',
      'Organize em: (1) Visão Geral, (2) Teses e Pontos Centrais, (3) Evidências e Citações-Chave e (4) Síntese Final.',
      'Cite explicitamente [Fonte N] em cada ponto relevante.'
    ].join('\n')
  },
  {
    id: 'study_guide',
    title: 'Guia de Estudo',
    sub: 'Gera glossário de termos-chave, perguntas de revisão com gabarito conciso e tópicos de aprofundamento.',
    prompt: [
      'Crie um **Guia de Estudo** completo baseado exclusivamente nas fontes marcadas deste caderno.',
      'Inclua obrigatoriamente:',
      '1. **Conceitos e Termos-Chave** (glossário objetivo com [Fonte N]);',
      '2. **8 Perguntas de Revisão** seguidas de um **Gabarito Conciso** ancorado nas fontes;',
      '3. **3 Questões de Reflexão/Ensaio** para aprofundamento.'
    ].join('\n')
  },
  {
    id: 'faq',
    title: 'Perguntas Frequentes (FAQ)',
    sub: 'Extrai as 8 a 10 dúvidas mais importantes que as fontes respondem, com respostas diretas e citadas.',
    prompt: [
      'Monte uma seção de **Perguntas Frequentes (FAQ)** com 8 a 10 perguntas relevantes e diretas que podem ser respondidas pelas fontes marcadas.',
      'Cada resposta deve ser clara, fiel ao texto das fontes e indicar [Fonte N].'
    ].join('\n')
  },
  {
    id: 'timeline',
    title: 'Linha do Tempo / Estrutura',
    sub: 'Organiza cronologicamente os eventos ou a progressão lógica e argumentativa das fontes.',
    prompt: [
      'Construa uma **Linha do Tempo / Esquema Estrutural** a partir das fontes marcadas.',
      'Se as fontes contiverem datas ou sequência histórica, ordene cronologicamente; se forem expositivas/teológicas, apresente a progressão lógica dos argumentos etapa por etapa, sempre citando [Fonte N].'
    ].join('\n')
  },
  {
    id: 'cross_compare',
    title: 'Comparar Fontes',
    sub: 'Cruza as fontes marcadas mostrando consensos, nuances distintas, lacunas e citações paralelas em tabela.',
    prompt: [
      'Faça uma **Comparação Cruzada das Fontes** marcadas neste caderno.',
      'Apresente: (1) Tabela comparativa dos temas abordados por cada fonte, (2) Pontos de Consenso, (3) Diferenças de ênfase ou divergências explícitas e (4) Lacunas não cobertas pelas fontes. Cite [Fonte N] em cada afirmação.'
    ].join('\n')
  }
]);

export const NOTEBOOK_STUDIO_PRESETS = Object.freeze([
  ...BASE_STUDIO_PRESETS,
  ...NOTEBOOK_STUDIO_V2_PRESETS
]);

function buildModelCascade(preferredModelId = '') {
  const cfg = getGeminiConfig();
  const validIds = FREE_TIER_MODELS.map((m) => m.id);
  const chosen = preferredModelId && validIds.includes(preferredModelId)
    ? preferredModelId
    : (cfg.routingMode && validIds.includes(cfg.routingMode)
        ? cfg.routingMode
        : 'gemini-3.5-flash-lite');

  if (cfg.fallbackCascade === false) return [chosen];

  const order = [chosen, 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  const unique = [];
  for (const id of order) {
    if (validIds.includes(id) && !unique.includes(id)) unique.push(id);
  }
  return unique;
}

async function callNotebookGemini({
  systemInstruction,
  contents,
  thinkingLevel = 'LOW',
  maxOutputTokens = 4096,
  preferredModelId = '',
  signal = null
}) {
  if (!hasGeminiApiKey()) {
    throw new GeminiApiError(
      'Nenhuma chave da API Gemini configurada. Cadastre sua chave Pro ou Free Tier em Configurações → IA.',
      { code: 'NO_API_KEY' }
    );
  }

  const cascade = buildModelCascade(preferredModelId);
  let lastErr = null;

  for (let i = 0; i < cascade.length; i++) {
    const modelId = cascade[i];
    try {
      return await callGeminiGenerateContent({
        modelId,
        systemInstruction,
        contents,
        thinkingLevel,
        maxOutputTokens,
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

  throw lastErr || new Error('Não foi possível obter resposta da IA.');
}

// ============================================================================
// MONTAGEM DO CONTEXTO ANCORADO NAS FONTES MARCADAS
// ============================================================================

export function getActiveNotebookSources(notebook) {
  const list = Array.isArray(notebook && notebook.sources) ? notebook.sources : [];
  return list.filter((s) => s && s.enabled !== false && String(s.content || '').trim().length > 0);
}

function buildSourcesContextBlock(activeSources) {
  if (!activeSources.length) return { contextText: '', usedSources: [] };

  const perSourceBudget = Math.max(
    4500,
    Math.floor(MAX_CONTEXT_CHARS / Math.max(1, activeSources.length))
  );

  let usedChars = 0;
  const blocks = [];
  const usedSources = [];

  for (let i = 0; i < activeSources.length; i++) {
    const src = activeSources[i];
    const remaining = MAX_CONTEXT_CHARS - usedChars;
    if (remaining < 800) break;

    const raw = String(src.content || '').trim();
    const limit = Math.min(perSourceBudget, remaining);
    const snippet = raw.length > limit
      ? `${raw.slice(0, Math.max(400, limit - 40)).trim()}\n[... trecho truncado por limite de contexto ...]`
      : raw;

    const num = i + 1;
    blocks.push(
      `=== [Fonte ${num}] ${src.title}${src.subtitle ? ` (${src.subtitle})` : ''} ===\n` +
      snippet
    );
    usedChars += snippet.length + 120;
    usedSources.push({ index: num, id: src.id, title: src.title, type: src.type });
  }

  return {
    contextText: blocks.join('\n\n'),
    usedSources
  };
}

function buildNotebookSystemInstruction(notebook, contextText, usedSources) {
  const indexLines = usedSources.map((s) => `- [Fonte ${s.index}] ${s.title}`).join('\n');

  return [
    'Você é o motor de cadernos de pesquisa (Notebook) integrado ao aplicativo Estudo Bíblico Digital, respondendo em português do Brasil.',
    `Caderno atual: "${(notebook && notebook.title) || 'Caderno de Estudo'}"`,
    '',
    '=== REGRAS RÍGIDAS DE ANCORAGEM NAS FONTES (ESTILO NOTEBOOK) ===',
    '1. Responda ESTRITAMENTE com base nas fontes numeradas abaixo ([Fonte 1], [Fonte 2], ...).',
    '2. NUNCA invente citações, datas, autores ou argumentos que não estejam nas fontes fornecidas.',
    '3. Sempre cite a fonte usando a marcação explícita [Fonte N] ou [Fonte N, pág. X] quando o número da página constar na fonte.',
    '4. Se o usuário perguntar algo que NÃO consta nas fontes marcadas, diga claramente: "Esta informação não consta nas fontes marcadas deste caderno" e, se ajudar, indique o que as fontes realmente trazem de mais próximo.',
    '5. Quando mencionar referências bíblicas, use o padrão canônico em português (ex.: Rm 8:28, Jo 1:1-5, Sl 23:1) para que fiquem clicáveis no aplicativo.',
    '6. Ao final de respostas analíticas ou artefatos de estudo, inclua uma linha curta listando as fontes efetivamente citadas da mais usada para a menos usada.',
    '',
    '=== ÍNDICE DAS FONTES ATIVAS ===',
    indexLines || '(Nenhuma fonte ativa)',
    '',
    '=== CONTEÚDO INTEGRAL DAS FONTES ATIVAS ===',
    contextText
  ].join('\n');
}

export async function askNotebookSources({
  notebook,
  question,
  preferredModelId = '',
  signal = null
}) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) throw new Error('Digite uma pergunta para consultar as fontes do caderno.');

  const activeSources = getActiveNotebookSources(notebook);
  if (!activeSources.length) {
    throw new Error('Marque ou adicione pelo menos uma fonte neste caderno antes de conversar.');
  }

  const { contextText, usedSources } = buildSourcesContextBlock(activeSources);
  const systemInstruction = buildNotebookSystemInstruction(notebook, contextText, usedSources);

  const recentHistory = (Array.isArray(notebook && notebook.messages) ? notebook.messages : [])
    .slice(-8)
    .filter((m) => m && m.text)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.text).slice(0, 6000) }]
    }));

  const contents = [
    ...recentHistory,
    { role: 'user', parts: [{ text: cleanQ }] }
  ];

  const res = await callNotebookGemini({
    systemInstruction,
    contents,
    thinkingLevel: 'LOW',
    maxOutputTokens: 4096,
    preferredModelId,
    signal
  });

  return {
    text: String((res && res.text) || '').trim(),
    modelId: (res && res.modelId) || '',
    usedSourceCount: usedSources.length,
    usageMetadata: (res && res.usageMetadata) || null
  };
}

export async function generateNotebookStudioArtifact({
  notebook,
  presetId,
  preferredModelId = '',
  signal = null
}) {
  const preset = NOTEBOOK_STUDIO_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error('Tipo de material de estudo não reconhecido.');

  const activeSources = getActiveNotebookSources(notebook);
  if (!activeSources.length) {
    throw new Error('Marque ou adicione pelo menos uma fonte antes de gerar este material.');
  }

  const { contextText, usedSources } = buildSourcesContextBlock(activeSources);
  const systemInstruction = buildNotebookSystemInstruction(notebook, contextText, usedSources);

  const res = await callNotebookGemini({
    systemInstruction,
    contents: [{ role: 'user', parts: [{ text: preset.prompt }] }],
    thinkingLevel: 'MEDIUM',
    maxOutputTokens: 4096,
    preferredModelId,
    signal
  });

  return {
    preset,
    title: `${preset.title} (${usedSources.length} ${usedSources.length === 1 ? 'fonte' : 'fontes'})`,
    text: String((res && res.text) || '').trim(),
    modelId: (res && res.modelId) || '',
    usedSourceCount: usedSources.length,
    usageMetadata: (res && res.usageMetadata) || null
  };
}

// ============================================================================
// IMPORTADORES DO ACERVO LOCAL (SOMENTE LEITURA)
// ============================================================================

export function getCurrentReaderReferenceLabel() {
  const st = store.getState();
  const book = Number(st.book) || 1;
  const chapter = Number(st.chapter) || 1;
  const verse = Number(st.verse) || 1;
  return {
    book,
    chapter,
    verse,
    chapRef: `${getBookName(book)} ${chapter}`,
    verseRef: formatReference(book, chapter, verse)
  };
}

export async function buildBibleSourceFromRef(rawRef, {
  includeStrong = false,
  allMainVersions = false
} = {}) {
  const cleanRef = String(rawRef || '').trim();
  if (!cleanRef) throw new Error('Informe uma referência bíblica (ex.: Rm 8 ou Jo 1:1-14).');

  const parsed = parseFlexibleReference(cleanRef);
  if (!parsed) {
    throw new Error(`Referência bíblica não reconhecida: "${cleanRef}".`);
  }

  const res = await execBuscarPassagem({
    referencia: cleanRef,
    incluir_strong: Boolean(includeStrong),
    todas_versoes_principais: Boolean(allMainVersions)
  });

  if (res && res.erro) throw new Error(res.erro);
  const traducoes = Array.isArray(res && res.traducoes) ? res.traducoes : [];
  if (!traducoes.length) throw new Error('Nenhum versículo encontrado para essa referência.');

  const sections = [];
  const modNames = [];
  for (const tr of traducoes) {
    if (!tr || !Array.isArray(tr.versiculos) || !tr.versiculos.length) continue;
    modNames.push(tr.modulo);
    const body = tr.versiculos.map((v) => `${v.v}. ${v.texto}`).join('\n');
    sections.push(`[${tr.modulo} — ${tr.titulo || tr.modulo}]\n${body}`);
  }

  if (!sections.length) {
    throw new Error('Os módulos consultados não retornaram versículos para esta passagem.');
  }

  return {
    type: 'bible',
    title: `Bíblia: ${res.referencia || parsed.label}`,
    subtitle: modNames.join(' • '),
    content: sections.join('\n\n'),
    meta: {
      ref: res.referencia || parsed.label,
      book: res.livro_id,
      chapter: res.capitulo
    }
  };
}

export async function buildCommentarySourceFromRef(rawRef, {
  limit = 4,
  includeBookIntro = false
} = {}) {
  const cleanRef = String(rawRef || '').trim();
  if (!cleanRef) throw new Error('Informe uma referência bíblica para importar comentários.');

  const res = await execConsultarComentarios({
    referencia: cleanRef,
    limite: Math.max(1, Math.min(6, Number(limit) || 4)),
    incluir_intro_livro: Boolean(includeBookIntro)
  });

  if (res && res.erro) throw new Error(res.erro);
  const lista = Array.isArray(res && res.comentarios) ? res.comentarios : [];
  if (!lista.length) {
    throw new Error((res && res.aviso) || `Nenhum comentário encontrado para "${cleanRef}".`);
  }

  const blocks = lista.map((c) => {
    const parts = [
      `[${c.modulo} — ${c.titulo_completo || c.modulo}${c.escopo ? ` (${c.escopo})` : ''}]`,
      c.texto
    ];
    if (c.introducao_livro) {
      parts.push(`(Introdução do livro): ${c.introducao_livro}`);
    }
    return parts.join('\n');
  });

  return {
    type: 'commentary',
    title: `Comentários: ${res.referencia || cleanRef}`,
    subtitle: `${lista.length} comentário(s) do acervo local`,
    content: blocks.join('\n\n---\n\n'),
    meta: {
      ref: res.referencia || cleanRef,
      count: lista.length
    }
  };
}

export async function buildDictionarySourceFromTerm(rawTerm, { limit = 4 } = {}) {
  const cleanTerm = String(rawTerm || '').trim();
  if (!cleanTerm) throw new Error('Informe um termo ou código Strong (ex.: G5485, graça, aliança).');

  const res = await execConsultarDicionario({
    termo: cleanTerm,
    limite: Math.max(1, Math.min(6, Number(limit) || 4))
  });

  if (res && res.erro) throw new Error(res.erro);
  const verbetes = Array.isArray(res && res.verbetes) ? res.verbetes : [];
  if (!verbetes.length) {
    throw new Error((res && res.aviso) || `Nenhum verbete encontrado para "${cleanTerm}".`);
  }

  const blocks = verbetes.map((v) => (
    `[${v.dicionario}${v.titulo_completo && v.titulo_completo !== v.dicionario ? ` — ${v.titulo_completo}` : ''}] Verbete: ${v.verbete}\n` +
    (v.texto || v.trecho || '')
  ));

  return {
    type: 'dictionary',
    title: `Dicionários: ${cleanTerm}`,
    subtitle: `${verbetes.length} verbete(s) encontrado(s)`,
    content: blocks.join('\n\n---\n\n'),
    meta: { term: cleanTerm, count: verbetes.length }
  };
}

export async function searchLibraryBooksForNotebook(query = '', limit = 30) {
  if (!isLibraryReaderAvailable()) return [];
  const res = await queryLibraryBooks({
    tab: 'all',
    query: String(query || '').trim(),
    sortBy: query ? 'title' : 'recent',
    limit: Math.max(10, Math.min(60, Number(limit) || 30)),
    offset: 0
  });
  return Array.isArray(res && res.items) ? res.items : [];
}

export async function inspectLibraryBookStructure(book) {
  if (!book || !book.path) throw new Error('Livro inválido.');
  if (!isLibraryReaderAvailable()) {
    throw new Error('A leitura direta da Biblioteca está disponível apenas no aplicativo Android instalado.');
  }

  const fmt = String(book.format || '').toLowerCase();
  if (fmt === 'epub') {
    const info = await openEpubBook(book.path);
    return {
      format: 'epub',
      totalUnits: Number(info && info.chapterCount) || 0,
      unitLabel: 'capítulo(s)',
      toc: Array.isArray(info && info.toc) ? info.toc : [],
      supportsOfflineOcr: true,
      likelyScanned: false,
      recommendedParts: 1
    };
  }
  if (fmt === 'pdf') {
    if (isPdfOfflineOcrAvailable()) {
      try {
        const [analysis, outline] = await Promise.all([
          analyzePdfForChunking(book.path),
          extractPdfOutline(book.path).catch(() => null)
        ]);
        return {
          format: 'pdf',
          totalUnits: Number(analysis && analysis.pageCount) || 0,
          unitLabel: 'página(s)',
          toc: Array.isArray(outline && outline.items) ? outline.items : [],
          supportsOfflineOcr: true,
          likelyScanned: Boolean(analysis && analysis.likelyScanned),
          recommendedParts: Number(analysis && analysis.recommendedParts) || 1
        };
      } catch (err) {
        // fallback para openPdfBook abaixo
      }
    }
    const info = await openPdfBook(book.path);
    return {
      format: 'pdf',
      totalUnits: Number(info && info.pageCount) || 0,
      unitLabel: 'página(s)',
      toc: [],
      supportsOfflineOcr: false,
      likelyScanned: false,
      recommendedParts: 1
    };
  }
  throw new Error(`Formato não suportado para importação: ${fmt}`);
}

export async function buildLibraryBookSource({
  book,
  startUnit = 1,
  endUnit = 3,
  signal = null,
  onProgress = null
}) {
  if (!book || !book.path) throw new Error('Selecione um livro da Biblioteca.');
  if (!isLibraryReaderAvailable()) {
    throw new Error('A leitura direta da Biblioteca está disponível apenas no APK Android.');
  }

  const fmt = String(book.format || '').toLowerCase();
  const sIdx = Math.max(1, Math.trunc(Number(startUnit) || 1));
  const rawEnd = Math.max(sIdx, Math.trunc(Number(endUnit) || sIdx));

  if (fmt === 'epub') {
    const meta = await openEpubBook(book.path);
    const total = Number(meta && meta.chapterCount) || 0;
    if (total <= 0) throw new Error('Este EPUB não possui capítulos legíveis.');

    const clampedStart = Math.min(total, sIdx);
    const clampedEnd = Math.min(total, Math.min(rawEnd, clampedStart + MAX_EPUB_IMPORT_CHAPTERS - 1));
    const parts = [];

    for (let ch = clampedStart; ch <= clampedEnd; ch++) {
      if (signal && signal.aborted) throw new GeminiApiError('Importação cancelada.', { code: 'ABORTED' });
      if (typeof onProgress === 'function') {
        onProgress(`Extraindo capítulo ${ch} de ${clampedEnd} (sem custo de tokens)...`);
      }
      const chRes = await loadEpubChapter(book.path, ch - 1);
      const plain = stripHtmlToPlain((chRes && chRes.html) || '');
      if (plain) {
        parts.push(`--- Capítulo ${ch}: ${(chRes && chRes.title) || `Seção ${ch}`} ---\n${plain}`);
      }
    }

    if (!parts.length) {
      throw new Error('Os capítulos selecionados não contêm texto extraível.');
    }

    const rangeLabel = clampedStart === clampedEnd
      ? `Cap. ${clampedStart}`
      : `Caps. ${clampedStart}–${clampedEnd}`;

    return {
      type: 'library',
      title: `${book.title || book.fileName} (${rangeLabel})`,
      subtitle: [book.author, 'EPUB • Biblioteca'].filter(Boolean).join(' • '),
      content: parts.join('\n\n'),
      meta: {
        bookId: book.id,
        path: book.path,
        format: 'epub',
        range: rangeLabel
      }
    };
  }

  if (fmt === 'pdf') {
    // 1. Prioriza motor local off-line (PdfBox + ML Kit OCR v2) com 0 tokens de IA
    if (isPdfOfflineOcrAvailable()) {
      const clampedStart = sIdx;
      const clampedEnd = Math.min(rawEnd, clampedStart + MAX_PDF_IMPORT_PAGES_OFFLINE - 1);
      if (typeof onProgress === 'function') {
        onProgress(`Extraindo págs. ${clampedStart}–${clampedEnd} localmente (PdfBox + OCR off-line, 0 tokens)...`);
      }
      const extracted = await extractPdfTextPages(book.path, {
        startPage: clampedStart,
        endPage: clampedEnd,
        useOcrFallback: true
      });
      const text = String((extracted && extracted.text) || '').trim();
      if (text.length >= 20) {
        const realEnd = Number(extracted.endPage) || clampedEnd;
        const rangeLabel = clampedStart === realEnd
          ? `Pág. ${clampedStart}`
          : `Págs. ${clampedStart}–${realEnd}`;
        const ocrTag = (Number(extracted.ocrPages) || 0) > 0
          ? `OCR off-line (${extracted.ocrPages} pág.)`
          : 'Texto digital off-line';
        return {
          type: 'library',
          title: `${book.title || book.fileName} (${rangeLabel})`,
          subtitle: [book.author, `PDF • ${ocrTag}`].filter(Boolean).join(' • '),
          content: text,
          meta: {
            bookId: book.id,
            path: book.path,
            format: 'pdf',
            range: rangeLabel
          }
        };
      }
    }

    // 2. Fallback: transcrição visual via Gemini se motor off-line indisponível ou página ilegível
    if (!hasGeminiApiKey()) {
      throw new Error('Configure sua chave em Configurações → IA para transcrever visualmente estas páginas do PDF.');
    }

    const pdfInfo = await openPdfBook(book.path);
    const total = Number(pdfInfo && pdfInfo.pageCount) || 0;
    if (total <= 0) throw new Error('Este PDF não possui páginas legíveis.');

    const clampedStart = Math.min(total, sIdx);
    const clampedEnd = Math.min(total, Math.min(rawEnd, clampedStart + MAX_PDF_IMPORT_PAGES_VISION - 1));
    const pageParts = [];

    try {
      for (let p = clampedStart; p <= clampedEnd; p++) {
        if (signal && signal.aborted) throw new GeminiApiError('Importação cancelada.', { code: 'ABORTED' });
        if (typeof onProgress === 'function') {
          onProgress(`Renderizando página ${p} de ${clampedEnd}...`);
        }
        const rendered = await renderPdfBookPage(book.path, p - 1, { maxWidth: 1050, quality: 78 });
        const dataUrl = String((rendered && rendered.dataUrl) || '');
        const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        if (!b64) continue;
        pageParts.push({ pageNum: p, data: b64 });
      }
    } finally {
      closePdfBook().catch(() => {});
    }

    if (!pageParts.length) {
      throw new Error('Não foi possível renderizar as páginas selecionadas do PDF.');
    }

    if (typeof onProgress === 'function') {
      onProgress(`Transcrevendo ${pageParts.length} página(s) do PDF com a IA...`);
    }

    const promptParts = [
      {
        text: [
          `Transcreva integralmente e com fidelidade o texto das ${pageParts.length} página(s) anexadas do livro "${book.title || book.fileName}".`,
          'Preserve títulos, subtítulos, citações e notas de rodapé importantes.',
          'Marque cada página como "--- Página X ---" sem resumir nem comentar. Apenas transcreva o texto limpo.'
        ].join('\n')
      }
    ];

    for (const item of pageParts) {
      promptParts.push({ text: `[Imagem da Página ${item.pageNum}]` });
      promptParts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: item.data
        }
      });
    }

    const ocrRes = await callNotebookGemini({
      systemInstruction: 'Você é um transcritor fiel de páginas de livros acadêmicos e teológicos. Retorne apenas o texto transcrito organizado por página, sem acrescentar comentários externos.',
      contents: [{ role: 'user', parts: promptParts }],
      thinkingLevel: 'LOW',
      maxOutputTokens: 4096,
      preferredModelId: 'gemini-3.5-flash-lite',
      signal
    });

    const transcribed = String((ocrRes && ocrRes.text) || '').trim();
    if (!transcribed) {
      throw new Error('A IA não conseguiu extrair texto legível dessas páginas do PDF.');
    }

    const rangeLabel = clampedStart === clampedEnd
      ? `Pág. ${clampedStart}`
      : `Págs. ${clampedStart}–${clampedEnd}`;

    return {
      type: 'library',
      title: `${book.title || book.fileName} (${rangeLabel})`,
      subtitle: [book.author, 'PDF • Biblioteca'].filter(Boolean).join(' • '),
      content: transcribed,
      meta: {
        bookId: book.id,
        path: book.path,
        format: 'pdf',
        range: rangeLabel
      }
    };
  }

  throw new Error(`Formato não suportado: ${fmt}`);
}

/**
 * Leitura integral de livro inteiro por partes (Map-Reduce) + gravação automática
 * de Sumário completo, Metadados Enriquecidos e Destaques IA na Biblioteca v6.
 */
export async function buildFullLibraryBookSource(book, options = {}) {
  return processFullBookForNotebookAndLibrary(book, options);
}

export function buildClipboardBundleForExternalNotebook(notebook) {
  const activeSources = getActiveNotebookSources(notebook);
  const title = (notebook && notebook.title) || 'Caderno de Estudo';
  const lines = [`# ${title}`, ''];

  activeSources.forEach((s, idx) => {
    lines.push(`## [Fonte ${idx + 1}] ${s.title}`);
    if (s.subtitle) lines.push(`*${s.subtitle}*`);
    lines.push('', s.content, '', '---', '');
  });

  return lines.join('\n').trim();
}

// FIM gemini-notebook-engine.js
