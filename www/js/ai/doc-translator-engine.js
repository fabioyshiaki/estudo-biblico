/**
 * Motor do Tradutor de documentos (lote A25f): glossário, prompts,
 * ordem de modelos e leitura da resposta traduzida, extraídos de
 * tools-doc-translator.js com corpos idênticos. Orçamento, failover e
 * retomada continuam como estavam.
 * Entrada: trabalho/trecho e glossário. Saída: prompts e trechos lidos.
 */

import { FREE_TIER_MODELS, getGeminiConfig } from '../ai/gemini-config.js';
import { getSourceLanguageLabel, protectAncientTerms } from '../ai/gemini-screen-translator.js';

export const CHUNKS_PER_PAGE = 25;

export const MAX_GLOSSARY_ITEMS = 120;

export const TARGET_LANGUAGES = Object.freeze([
  { id: 'pt-BR', label: 'Português do Brasil (pt-BR)' },
  { id: 'en', label: 'Inglês (en)' },
  { id: 'es', label: 'Espanhol (es)' }
]);

export function getTargetLanguageLabel(langId) {
  const found = TARGET_LANGUAGES.find((l) => l.id === langId);
  return found ? found.label : String(langId || 'Português do Brasil (pt-BR)');
}

export function normalizeGlossaryArray(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const src = String(item.source || item.orig || '').trim();
    const tgt = String(item.target || item.trans || '').trim();
    if (!src || !tgt) continue;
    const key = src.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: src.slice(0, 90), target: tgt.slice(0, 90) });
    if (out.length >= MAX_GLOSSARY_ITEMS) break;
  }
  return out;
}

export function glossaryToLines(list) {
  return normalizeGlossaryArray(list)
    .map((g) => `${g.source} = ${g.target}`)
    .join('\n');
}

export function parseGlossaryLines(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const parsed = [];
  for (const rawLine of lines) {
    const ln = rawLine.trim();
    if (!ln) continue;
    const m = ln.match(/^([^=→\->:]{2,90})\s*(?:=|→|->|:)\s*(.{1,90})$/);
    if (!m) continue;
    const src = m[1].trim();
    const tgt = m[2].trim();
    if (src && tgt) parsed.push({ source: src, target: tgt });
  }
  return normalizeGlossaryArray(parsed);
}

export function mergeGlossaryEntries(existingList, newPairs) {
  const base = normalizeGlossaryArray(existingList);
  const existingKeys = new Set(base.map((g) => g.source.toLowerCase()));
  for (const pair of normalizeGlossaryArray(newPairs)) {
    const key = pair.source.toLowerCase();
    if (!existingKeys.has(key) && base.length < MAX_GLOSSARY_ITEMS) {
      existingKeys.add(key);
      base.push(pair);
    }
  }
  return base;
}

export function sleepAbortable(ms, signal) {
  const waitMs = Math.max(0, Number(ms) || 0);
  if (waitMs <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new DOMException('Cancelado', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, waitMs);
    function onAbort() {
      window.clearTimeout(timer);
      reject(new DOMException('Cancelado', 'AbortError'));
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function resolveModelAttemptOrder(preferredModelId) {
  const pref = String(preferredModelId || 'auto').trim();
  const cfg = getGeminiConfig();
  const validIds = FREE_TIER_MODELS.map((m) => m.id);

  if (pref !== 'auto' && validIds.includes(pref)) {
    if (!cfg.fallbackCascade) return [pref];
    const fallbacks = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
      .filter((id) => id !== pref && validIds.includes(id));
    return [pref, ...fallbacks];
  }

  const autoBase = cfg.routingMode && cfg.routingMode !== 'auto' && validIds.includes(cfg.routingMode)
    ? cfg.routingMode
    : 'gemini-3.8-flash';
  const rest = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
    .filter((id) => id !== autoBase && validIds.includes(id));
  return cfg.fallbackCascade ? [autoBase, ...rest] : [autoBase];
}

export function buildBookTranslationSystemPrompt(job) {
  const srcDesc = job.sourceLang === 'auto'
    ? 'o idioma original detectado no texto'
    : getSourceLanguageLabel(job.sourceLang, job.customLang);
  const tgtDesc = getTargetLanguageLabel(job.targetLang || 'pt-BR');

  return [
    `Você é um tradutor editorial, bíblico e acadêmico sênior especializado em tradução integral de livros para ${tgtDesc}.`,
    `Traduza o trecho recebido (de ${srcDesc} para ${tgtDesc}) preservando fidelidade doutrinária, fluidez literária, tom do autor e coerência terminológica ao longo de toda a obra.`,
    '',
    'REGRAS OBRIGATÓRIAS:',
    `1. Traduza integralmente cada parágrafo para ${tgtDesc}, sem resumir, omitir frases ou adicionar comentários pessoais.`,
    '2. Preserve EXATAMENTE todos os marcadores protegidos [[T0]], [[T1]], [[T2]] etc., sem alterar números nem colchetes.',
    '3. NUNCA traduza palavras ou citações em hebraico, grego, aramaico, siríaco, códigos Strong (H1234/G5678) ou expressões técnicas em línguas originais (ex.: hesed, ruach, logos, agape, Sitz im Leben, sola scriptura).',
    '4. Respeite rigorosamente o GLOSSÁRIO do livro quando houver termos listados, mantendo a mesma tradução em todos os capítulos.',
    '5. Devolva a resposta EXCLUSIVAMENTE usando as tags XML abaixo (sem ``` e sem texto fora das tags):',
    '   - Se for pedido título do livro: <book_title>Título traduzido do livro</book_title>',
    '   - Se for pedido título do capítulo: <chapter_title>Título traduzido do capítulo</chapter_title>',
    '   - Para CADA parágrafo recebido, na mesma ordem e mesmo id: <p id="0">Parágrafo 0 traduzido</p>',
    '   - Ao final, atualize o resumo conciso de contexto (máximo 4 linhas, para orientar o próximo bloco): <context>Resumo acumulado curto</context>',
    '   - Opcionalmente, se surgirem até 5 termos-chave recorrentes novos (nomes próprios adaptados ou conceitos centrais), liste em: <glossary>Original = Tradução</glossary> (um por linha).'
  ].join('\n');
}

export function buildChunkPromptPayload(job, chunk, prevTailText, translateBookTitle) {
  const paras = Array.isArray(chunk.paragraphs) ? chunk.paragraphs : [];
  const protectedParas = paras.map((p, idx) => {
    const prot = protectAncientTerms(String((p && p.text) || ''));
    return {
      idx,
      type: (p && p.type) || 'p',
      protectedText: prot.protectedText,
      tokens: prot.tokens
    };
  });

  const sections = [];

  if (job.contextSummary) {
    sections.push(`CONTEXTO ACUMULADO DO LIVRO ATÉ AQUI:\n${job.contextSummary}`);
  }
  const glossaryList = normalizeGlossaryArray(job.glossary);
  if (glossaryList.length > 0) {
    sections.push(
      'GLOSSÁRIO CONSISTENTE DO LIVRO (mantenha exatamente estas equivalências):\n' +
      glossaryList.slice(0, 60).map((g) => `- ${g.source} = ${g.target}`).join('\n')
    );
  }
  if (prevTailText) {
    sections.push(`FINAL DO BLOCO ANTERIOR (apenas referência de continuidade — NÃO retraduza):\n${prevTailText}`);
  }

  const headerLines = [];
  if (translateBookTitle && job.title) {
    headerLines.push(`<book_title_src>${job.title}</book_title_src>`);
  }
  if (chunk.isChapterStart && chunk.chapterTitle) {
    headerLines.push(`<chapter_title_src>${chunk.chapterTitle}</chapter_title_src>`);
  }
  if (headerLines.length) {
    sections.push('TÍTULOS PARA TRADUZIR:\n' + headerLines.join('\n'));
  }

  sections.push(
    `PARÁGRAFOS DO BLOCO #${(Number(chunk.index) || 0) + 1} (devolva TODOS os ${protectedParas.length} ids em <p id="N">...</p>):\n` +
    protectedParas.map((it) => `<p id="${it.idx}" type="${it.type}">${it.protectedText}</p>`).join('\n')
  );

  return {
    promptText: sections.join('\n\n---\n\n'),
    protectedParas
  };
}

export function stripOuterFences(raw) {
  return String(raw || '')
    .trim()
    .replace(/^```(?:xml|html|text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export function parseTranslatedChunkResponse(rawText, expectedCount) {
  const cleaned = stripOuterFences(rawText);

  const bookTitleMatch = cleaned.match(/<book_title>([\s\S]*?)<\/book_title>/i);
  const chapTitleMatch = cleaned.match(/<chapter_title>([\s\S]*?)<\/chapter_title>/i);
  const ctxMatch = cleaned.match(/<context>([\s\S]*?)<\/context>/i);
  const glossMatch = cleaned.match(/<glossary>([\s\S]*?)<\/glossary>/i);

  const paraMap = new Map();

  const reClosed = /<p\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = reClosed.exec(cleaned)) !== null) {
    const idx = Number(m[1]);
    if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount) {
      const val = String(m[2] || '').trim();
      if (val) paraMap.set(idx, val);
    }
  }

  if (paraMap.size < expectedCount) {
    const reOpen = /<p\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)(?=<p\b[^>]*\bid\s*=|<context>|<glossary>|<\/p>|$)/gi;
    while ((m = reOpen.exec(cleaned)) !== null) {
      const idx = Number(m[1]);
      if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount && !paraMap.has(idx)) {
        const val = String(m[2] || '').replace(/<\/p>\s*$/i, '').trim();
        if (val) paraMap.set(idx, val);
      }
    }
  }

  if (paraMap.size === 0) {
    const reSeg = /<seg\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/seg>/gi;
    while ((m = reSeg.exec(cleaned)) !== null) {
      const idx = Number(m[1]);
      if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount) {
        const val = String(m[2] || '').trim();
        if (val) paraMap.set(idx, val);
      }
    }
  }

  if (paraMap.size === 0 && expectedCount === 1) {
    const plain = cleaned
      .replace(/<(?:book_title|chapter_title|context|glossary)>[\s\S]*?<\/(?:book_title|chapter_title|context|glossary)>/gi, '')
      .replace(/^<\/?p[^>]*>/gi, '')
      .replace(/<\/p>$/gi, '')
      .trim();
    if (plain) paraMap.set(0, plain);
  }

  const paragraphs = [];
  for (let i = 0; i < expectedCount; i++) {
    paragraphs.push(paraMap.has(i) ? paraMap.get(i) : null);
  }

  return {
    bookTitle: bookTitleMatch ? String(bookTitleMatch[1] || '').trim() : '',
    chapterTitle: chapTitleMatch ? String(chapTitleMatch[1] || '').trim() : '',
    contextSummary: ctxMatch ? String(ctxMatch[1] || '').trim() : '',
    glossaryPairs: glossMatch ? parseGlossaryLines(glossMatch[1]) : [],
    paragraphs,
    hitCount: paragraphs.filter(Boolean).length
  };
}
