/**
 * Utilitários puros, prompts e regras de retentativa do Pipeline de Leitura Integral (Notebook v2.2).
 * Extraído de `gemini-notebook-book-pipeline.js` para modularização e manutenção segura.
 */

export const MAP_BLOCK_CHARS_FREE = 75000;
export const MAP_BLOCK_CHARS_PRO = 110000;
export const SINGLE_PASS_MAX_CHARS_FREE = 85000;
export const SINGLE_PASS_MAX_CHARS_PRO = 125000;
export const MAP_MAX_OUTPUT_TOKENS = 4096;
export const REDUCE_MAX_OUTPUT_TOKENS = 4096;
export const MAX_SOURCE_DIGEST_CHARS = 240000;
export const MAX_RETRIES_PER_STEP = 4; // 1 chamada inicial + 3 retentativas reais
export const RETRY_DELAYS_MS = Object.freeze([15000, 30000, 50000]);

export const MAP_SYSTEM_PROMPT = [
  'Você é um analista bibliográfico e pesquisador teológico/acadêmico rigoroso.',
  'Sua tarefa é ler UMA PARTE de um livro e extrair conhecimento estruturado fiel ao texto fornecido, em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"partSummary":"resumo denso e fiel desta parte em 3 a 5 parágrafos citando páginas ou capítulos","keyArguments":["argumento ou conceito central com [pág. X] ou [cap. X]"],"chaptersDetected":[{"title":"título do capítulo ou divisão encontrado nesta parte","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":"resumo de 1 frase"}],"highlights":[{"label":"título curto do trecho marcante","note":"síntese ou citação importante","pageNumber":0,"chapterIndex":-1,"color":"study|quote|sermon"}],"bibleRefs":["passagens bíblicas centrais tratadas nesta parte"]}',
  'Regras: nunca invente páginas ou capítulos que não estejam no texto; se não detectar novos capítulos nesta parte, retorne "chaptersDetected": [].'
].join('\n');

export const REDUCE_SYSTEM_PROMPT = [
  'Você é um catalogador acadêmico e pesquisador teológico. Receberá os resumos parciais de TODAS as partes de um livro e produzirá a ficha enriquecida consolidada em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"language":"PT|EN|ES|Outro","edition":"","translator":"","isbn":"","depthLevel":"Devocional|Introdutório|Intermediário|Acadêmico|Referência","perspective":"tradição/abordagem ex.: Reformada; Evangélica; Acadêmica","bibleScope":"livros ou seções bíblicas cobertas ex.: Hebreus; Novo Testamento","tags":"5 a 10 tags temáticas separadas por ; ","aiSummary":"resumo executivo completo da obra em 3 a 5 parágrafos","keyTakeaways":"principais teses e conclusões em tópicos separados por quebra de linha","consolidatedToc":[{"title":"","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":""}]}',
  'Regras: preserve os números de página/capítulo reais; nunca invente ISBN, editora ou tradutor se não aparecerem nas evidências; nunca altere a classificação Pessoal do usuário.'
].join('\n');

export const SINGLE_PASS_SYSTEM_PROMPT = [
  'Você é um catalogador acadêmico e pesquisador teológico rigoroso. Receberá o texto integral de uma obra curta/média e produzirá em UMA ÚNICA RESPOSTA a ficha consolidada, síntese estruturada, sumário e destaques em português do Brasil.',
  'Responda APENAS com JSON válido neste formato exato:',
  '{"title":"","author":"","bookGenre":"","subject":"","publisher":"","pubYear":0,"language":"PT|EN|ES|Outro","edition":"","translator":"","isbn":"","depthLevel":"Devocional|Introdutório|Intermediário|Acadêmico|Referência","perspective":"tradição/abordagem ex.: Reformada; Evangélica; Acadêmica","bibleScope":"livros ou seções bíblicas cobertas","tags":"5 a 10 tags temáticas separadas por ; ","aiSummary":"resumo executivo completo da obra em 3 a 5 parágrafos citando páginas ou capítulos","keyTakeaways":"principais teses e conclusões em tópicos separados por quebra de linha","keyArguments":["argumento central com [pág. X] ou [cap. X]"],"bibleRefs":["passagens bíblicas centrais"],"consolidatedToc":[{"title":"","level":0,"pageNumber":0,"chapterIndex":-1,"chapterSummary":""}],"highlights":[{"label":"título curto","note":"síntese ou citação","pageNumber":0,"chapterIndex":-1,"color":"study|quote|sermon"}]}',
  'Regras: preserve números reais de página/capítulo; nunca invente ISBN, editora ou tradutor; nunca altere a classificação Pessoal do usuário.'
].join('\n');

export function stripHtmlPlain(rawHtml) {
  return String(rawHtml || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseJsonSafe(rawText) {
  const clean = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!clean) return null;
  try {
    return JSON.parse(clean);
  } catch (err) {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(clean.slice(start, end + 1));
      } catch (e2) {
        return null;
      }
    }
    return null;
  }
}

export function splitLongTextCleanly(text, targetChars) {
  const pieces = [];
  let cursor = 0;
  const total = text.length;

  while (cursor < total) {
    if (total - cursor <= targetChars * 1.15) {
      pieces.push(text.slice(cursor).trim());
      break;
    }

    let cut = cursor + targetChars;
    const minCut = cursor + Math.floor(targetChars * 0.65);
    const paraBreak = text.lastIndexOf('\n\n', cut);
    const lineBreak = text.lastIndexOf('\n', cut);
    const sentBreak = text.lastIndexOf('. ', cut);

    if (paraBreak >= minCut) cut = paraBreak;
    else if (lineBreak >= minCut) cut = lineBreak;
    else if (sentBreak >= minCut) cut = sentBreak + 1;

    const slice = text.slice(cursor, cut).trim();
    if (slice) pieces.push(slice);
    cursor = cut;
    while (cursor < total && /\s/.test(text[cursor])) cursor++;
  }

  return pieces.filter(Boolean);
}

export function buildBlockDescriptor(units, index) {
  const first = units[0];
  const last = units[units.length - 1];
  const label = first.kind === 'pdf'
    ? `Págs. ${first.pageNumber}–${last.pageNumber}`
    : `Caps. ${first.chapterIndex + 1}–${last.chapterIndex + 1}`;
  const text = units
    .map((u) => (u.kind === 'pdf'
      ? `[Página ${u.pageNumber}]\n${u.text}`
      : `[Capítulo ${u.chapterIndex + 1}: ${u.title || ''}]\n${u.text}`))
    .join('\n\n');

  return {
    partIndex: index,
    label,
    startPage: first.pageNumber || 0,
    endPage: last.pageNumber || 0,
    startChapter: first.chapterIndex ?? -1,
    endChapter: last.chapterIndex ?? -1,
    text
  };
}

export function splitUnitsIntoMapBlocks(units, targetChars = MAP_BLOCK_CHARS_FREE) {
  const blocks = [];
  let curUnits = [];
  let curChars = 0;
  const softLimit = Math.round(targetChars * 1.12);

  for (const u of units) {
    const txt = String(u.text || '').trim();
    if (!txt) continue;
    const len = txt.length;

    if (curUnits.length > 0 && curChars + len > softLimit) {
      blocks.push(buildBlockDescriptor(curUnits, blocks.length + 1));
      curUnits = [];
      curChars = 0;
    }

    if (len > targetChars * 1.35) {
      const slices = splitLongTextCleanly(txt, targetChars);
      for (const piece of slices) {
        blocks.push(buildBlockDescriptor([{ ...u, text: piece }], blocks.length + 1));
      }
    } else {
      curUnits.push({ ...u, text: txt });
      curChars += len;
    }
  }

  if (curUnits.length > 0) {
    blocks.push(buildBlockDescriptor(curUnits, blocks.length + 1));
  }
  return blocks;
}

export function getBlockTargetCharsForInstance(instance) {
  return instance === 'pro' ? MAP_BLOCK_CHARS_PRO : MAP_BLOCK_CHARS_FREE;
}

export function getSinglePassLimitForInstance(instance) {
  return instance === 'pro' ? SINGLE_PASS_MAX_CHARS_PRO : SINGLE_PASS_MAX_CHARS_FREE;
}

export function isRetryableBackgroundError(err) {
  if (!err) return false;

  const code = String(err.code || '').toUpperCase();
  const status = Number(err.status) || 0;
  if (
    code === 'ABORTED' ||
    err.name === 'AbortError' ||
    code === 'NO_API_KEY' ||
    code === 'PRO_BUDGET_REACHED' ||
    code === 'INVALID_ARGUMENT' ||
    code === 'PERMISSION_DENIED' ||
    code === 'UNAUTHENTICATED'
  ) {
    return false;
  }

  // Erros definitivos de autenticação, faturamento/pré-pagamento (402) ou payload inválido não devem repetir
  if (status === 400 || status === 401 || status === 402 || status === 403 || status === 404) {
    return false;
  }

  // Códigos HTTP explicitamente transitórios (timeout, cota temporária, erro interno e 503 high demand)
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }

  if (code === 'NETWORK_ERROR' || code === 'UNAVAILABLE' || code === 'DEADLINE_EXCEEDED' || code === 'INTERNAL') {
    return true;
  }

  const msg = String(err.message || err || '').toLowerCase();
  if (
    msg.includes('api_key_invalid') ||
    msg.includes('chave de api') ||
    msg.includes('spend cap') ||
    msg.includes('teto mensal') ||
    msg.includes('prepayment credits') ||
    msg.includes('invalid argument')
  ) {
    return false;
  }

  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('429') ||
    msg.includes('rate') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('sobrecarregado') ||
    msg.includes('high demand') ||
    msg.includes('spikes in demand') ||
    msg.includes('try again later') ||
    msg.includes('temporarily') ||
    msg.includes('econn') ||
    msg.includes('socket') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  );
}

export function formatFriendlyError(err) {
  const status = Number(err && err.status) || 0;
  const raw = String((err && err.message) || err || 'Falha na leitura integral do livro.').trim();
  const low = raw.toLowerCase();

  if (status === 402 || low.includes('prepayment credits')) {
    return raw;
  }
  if (
    status === 503 ||
    low.includes('high demand') ||
    low.includes('spikes in demand') ||
    low.includes('overloaded') ||
    low.includes('sobrecarregado')
  ) {
    return 'Servidor do modelo temporariamente sobrecarregado (alta demanda / HTTP 503). O progresso foi salvo e pode ser retomado.';
  }
  if (low.includes('failed to fetch') || low.includes('network') || low.includes('load failed')) {
    return 'Oscilação de rede ou suspensão de conexão em 2º plano. O progresso foi salvo e pode ser retomado.';
  }
  if (status === 429 || low.includes('429') || low.includes('resource_exhausted') || low.includes('rate')) {
    return 'Limite temporário de cota/RPM atingido. O progresso foi salvo; aguarde um pouco e retome.';
  }
  return raw;
}

export function sanitizeBookForCheckpoint(book, fmt) {
  return {
    id: Number(book.id) || 0,
    path: String(book.path || ''),
    title: String(book.title || ''),
    fileName: String(book.fileName || ''),
    author: String(book.author || ''),
    bookGenre: String(book.bookGenre || ''),
    subject: String(book.subject || ''),
    publisher: String(book.publisher || ''),
    pubYear: Number(book.pubYear) || 0,
    metaSource: String(book.metaSource || ''),
    format: fmt
  };
}

export function notifyNotebookSourceAdded(notebookId, title) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('eb-notebook-source-added', {
      detail: { notebookId: String(notebookId || ''), title: String(title || '') }
    }));
  } catch (err) {
    // ignora
  }
}

// FIM gemini-notebook-book-helpers.js
