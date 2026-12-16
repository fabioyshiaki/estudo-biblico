/**
 * OCR por IA OPCIONAL do Organizador (exceção pedida pelo Fabio em
 * 16/12/2026; ver AGENTS.md §4.7). O padrão continua 100% local: este
 * módulo só roda quando o usuário toca no botão "OCR por IA (gratuito,
 * opcional)" e confirma o consentimento na tela. Sem consentimento ou
 * sem chave gratuita, NENHUMA página é enviada (zero envio).
 *
 * Como funciona (layout preservado):
 * - A IA (Gemini Free, somente créditos gratuitos) só ANALISA a imagem
 *   da página e devolve texto fiel + caixas por linha/bloco.
 * - Quem aplica é o aplicativo, localmente: camada de texto invisível
 *   sobre a imagem original (plugin.applyAiOcrTextLayer), sem refluir
 *   nem mudar a formatação. Original intacto, um único corrigido e
 *   nunca pior (garantias do nativo, conferidas no serviço).
 * - Página digital boa / OCR local bom nunca é candidata; página em
 *   branco e capa/contracapa sem texto não são pendência. Quando há
 *   texto local comparável, o texto da IA só entra se pontuar melhor
 *   (confusões i/1, n/m, símbolos e duplicações pesam na pontuação).
 *
 * Limites conservadores (os já estabelecidos no app + teto por rodada):
 * - forceInstance 'free' em toda chamada e conferência de
 *   isFreeAvailableNow/getGeminiConfig antes de CADA página; resposta
 *   que não vier da instância 'free' é descartada e a rodada para
 *   (nunca failover para Pro/pago).
 * - Ritmo de fundo da Free Tier (bgMaxRpmFree via
 *   getBackgroundPacingDelayMs) entre páginas.
 * - Orçamento diário do modelo na Free Tier (estDailyLimit) com a
 *   reserva configurada (bgReserveFreePct), descontando o uso do dia.
 * - Teto por rodada/livro e por lote (constantes abaixo), pausa/parada
 *   entre páginas e parada imediata em 429/402/cota/chave inválida,
 *   aplicando o que já foi aceito.
 */

import { callGeminiGenerateContent } from './gemini-client.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  getDailyUsageSnapshot,
  getBackgroundPacingDelayMs,
  isFreeAvailableNow
} from './gemini-config.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

export const AI_OCR_MODEL_ID = 'gemini-3.8-flash';
export const AI_OCR_MAX_PAGES_PER_ROUND = 20;
export const AI_OCR_MAX_BOOKS_PER_BATCH = 3;
export const AI_OCR_MAX_PAGES_PER_BATCH = 40;
export const AI_OCR_RENDER_MAX_WIDTH = 1450;
export const AI_OCR_RENDER_QUALITY = 86;
// Abaixo disto o texto existente é considerado com confusão suficiente
// para valer a análise opcional; acima, é texto bom e não é enviado.
export const AI_OCR_CANDIDATE_MAX_SCORE = 0.7;

const AI_OCR_FAILED_MSG =
  'O OCR por IA não pôde concluir esta página. O livro foi mantido como ' +
  'estava; tente de novo ou use a correção local.';

// ============================================================================
// PONTUAÇÃO DO TEXTO (pura, testável): palavras pt-BR conhecidas contra
// confusões típicas de OCR (i/1, n/m, símbolos, duplicação de camada).
// ============================================================================

const PT_KNOWN_WORDS = new Set((
  'a o e de do da dos das em no na nos nas por pelo pela pelos pelas para com sem que se ao aos ' +
  'um uma uns umas foi foram ser são era eram está estão como mais mas também já não sim seu sua ' +
  'seus suas este esta estes estas esse essa isso isto aquele aquela aquilo ele ela eles elas nós ' +
  'lhe lhes me te quando onde quem qual quais porque pois então assim ainda sobre entre até após ' +
  'antes depois durante contra desde segundo conforme apenas muito pouco todo toda todos todas ' +
  'outro outra outros outras mesmo mesma cada qualquer algum alguma nenhum nenhuma próprio ' +
  'deus senhor jesus cristo espírito santo bíblia livro capítulo versículo texto palavra igreja ' +
  'povo israel rei reino monarquia história tempo anos ano dia dias vida morte homem homens mulher ' +
  'filho filhos pai mãe casa cidade terra mundo coração alma fé graça pecado lei profeta sacerdote ' +
  'templo sacrifício aliança promessa verdade justiça amor paz guerra batalha exército inimigo ' +
  'poder força glória honra nome nomes lugar lugares parte partes forma maneira modo caso casos ' +
  'vez vezes coisa coisas obra obras estudo estudos autor autores página páginas edição volume ' +
  'introdução conclusão capítulo capítulos seção nota notas referência referências tradução versão ' +
  'original originais língua línguas grego hebraico latim português teologia doutrina ensino ' +
  'pregação culto oração louvor adoração salmo salmos provérbios evangelho evangelhos apóstolo ' +
  'apóstolos discípulo discípulos fariseus saduceus romanos império província região regiões ' +
  'norte sul leste oeste rio mar montanha vale deserto caminho porta portas muro muros pedra ' +
  'pedras ouro prata bronze ferro madeira água fogo vento céu céus sol lua estrela estrelas ' +
  'sangue corpo carne osso ossos mão mãos pé pés olho olhos boca ouvido ouvidos cabeça rosto ' +
  'voz vozes palavra palavras sinal sinais milagre milagres sonho sonhos visão visões anjo anjos ' +
  'demônio demônios satanás inferno paraíso eternidade salvação condenação juízo julgamento ' +
  'ressurreição ascensão pentecostes batismo ceia domingo sábado semana mês meses século séculos ' +
  'antigo antiga novo nova primeiro primeira segundo segunda terceiro terceira último última ' +
  'grande grandes pequeno pequena maior menor melhor pior alto alta baixo baixa forte fracos ' +
  'santo santa santos santas justo justa injusto ímpio ímpios sábio sabedoria conhecimento ' +
  'entendimento ciência arte artes filosofia religião religioso religiosa cultura sociedade ' +
  'política governo governante príncipe príncipes juiz juízes ancião anciãos escriba escribas ' +
  'mestre mestres aluno alunos escola escolas família famílias marido esposa casamento nascimento ' +
  'morte enterro túmulo sepultura doença doenças cura curas médico remédio alimento alimentos ' +
  'pão vinho azeite trigo cevada fruta frutas árvore árvores animal animais cavalo cavalos boi ' +
  'ovelha ovelhas cabra cabras peixe peixes ave aves serpente leão leões urso lobo lobos ' +
  'dizer disse dizem falar falou fala ouvir ouviu ver viu vê olhar olhou andar andou vir veio ' +
  'ir foi vão chegar chegou sair saiu entrar entrou voltar voltou ficar ficou permanecer ' +
  'dar deu receber recebeu tomar tomou levar levou trazer trouxe fazer fez fazem poder pode ' +
  'querer quer saber sabe conhecer conhece crer crê esperar espera amar ama temer teme servir ' +
  'serve obedecer guardar guarda cumprir cumpre quebrar quebrou abrir abriu fechar fechou ' +
  'escrever escreveu ler leu ensinar ensinou aprender aprendeu perguntar perguntou responder ' +
  'respondeu chamar chamou enviar enviou mandar mandou pedir pediu buscar buscou achar achou ' +
  'perder perdeu encontrar encontrou começar começou terminar terminou continuar continua ' +
  'acontecer aconteceu ocorrer ocorreu existir existe haver havia ter tinha têm tinham ' +
  'muito muitos muitas pouco poucos poucas tanto tanta tantos tantas quanto quanta quantos ' +
  'bem mal melhor pior assim aqui ali lá cá onde quando como porque porquê quem qual quais ' +
  'hoje ontem amanhã agora depois antes sempre nunca jamais talvez certamente realmente ' +
  'apenas somente também ainda já logo cedo tarde perto longe dentro fora acima abaixo diante ' +
  'atrás junto separado juntos sozinho sozinha acompanhado acompanhada'
).split(/\s+/));

function normalizeWord(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function tokenizeWords(text) {
  return String(text || '').match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*/g) || [];
}

function isConfusedToken(token) {
  const t = String(token || '');
  if (/\d/.test(t) && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(t)) return true; // i/1, 0/o, l/1
  if (/[|\\^~`_<>]/.test(t)) return true;
  if (/(.)\1\1/.test(t) && t.length >= 4) return true; // aaa, mmm
  const letters = t.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  if (letters.length >= 5 && !/[aeiouà-öø-ÿAEIOUÀ-ÖØ-öø-ÿ]/i.test(letters)) return true;
  // Maiúscula no meio de palavra minúscula (mOnarquia) é ruído de OCR.
  if (/^[a-zà-öø-ÿ]+[A-ZÀ-ÖØ-Þ]/.test(t)) return true;
  return false;
}

/**
 * Pontua um texto de página (0..1). Texto pt-BR limpo fica alto;
 * confusões i/1 e n/m (palavra desconhecida), símbolos, tokens
 * misturados com dígito e camada duplicada derrubam a nota.
 */
export function scoreOcrText(text) {
  const raw = String(text || '');
  const chars = raw.replace(/\s/g, '').length;
  const tokens = tokenizeWords(raw).filter((t) => /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(t));
  const words = tokens.length;
  if (!words) {
    return {
      score: 0, words: 0, chars, knownRatio: 0, confusionRatio: 0,
      symbolRatio: 0, duplicateRatio: 0
    };
  }
  let knownWeight = 0;
  let confused = 0;
  for (const token of tokens) {
    const norm = normalizeWord(token);
    if (PT_KNOWN_WORDS.has(norm)) knownWeight += 1;
    else if (/^[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]{2,}$/.test(token)) knownWeight += 0.55; // nome próprio
    else if (norm.length <= 2) knownWeight += 0.35; // sigla/abreviatura curta
    if (isConfusedToken(token)) confused++;
  }
  const knownRatio = knownWeight / words;
  const confusionRatio = confused / words;
  const symbols = (raw.match(/[|\\^~`_•·¦†‡§¶<>«»]/g) || []).length;
  const symbolRatio = chars > 0 ? Math.min(1, symbols / chars) : 0;

  // Duplicação (camada repetida, caso Monarquia): linhas repetidas e
  // pares de palavras repetidos muito acima do normal.
  const lines = raw.split(/\n+/).map((l) => l.trim().toLowerCase())
    .filter((l) => l.replace(/\s/g, '').length >= 20);
  let duplicateRatio = 0;
  if (lines.length >= 3) {
    const seen = new Set();
    let dupChars = 0;
    let totalChars = 0;
    for (const line of lines) {
      totalChars += line.length;
      if (seen.has(line)) dupChars += line.length;
      seen.add(line);
    }
    duplicateRatio = totalChars > 0 ? dupChars / totalChars : 0;
  }
  if (words >= 24) {
    const bigrams = new Map();
    let repeated = 0;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const key = `${normalizeWord(tokens[i])} ${normalizeWord(tokens[i + 1])}`;
      if (bigrams.has(key)) repeated++;
      bigrams.set(key, true);
    }
    const bigramRatio = repeated / Math.max(1, tokens.length - 1);
    duplicateRatio = Math.max(duplicateRatio,
      Math.min(1, Math.max(0, bigramRatio - 0.14) * 1.6));
  }

  const lengthFactor = words >= 20 ? 1 : (0.55 + 0.45 * (words / 20));
  const score = Math.max(0, Math.min(1,
    (0.12 + 0.8 * knownRatio - 0.85 * confusionRatio -
      1.4 * symbolRatio - 0.55 * duplicateRatio) * lengthFactor));
  return {
    score: Number(score.toFixed(4)),
    words,
    chars,
    knownRatio: Number(knownRatio.toFixed(4)),
    confusionRatio: Number(confusionRatio.toFixed(4)),
    symbolRatio: Number(symbolRatio.toFixed(4)),
    duplicateRatio: Number(duplicateRatio.toFixed(4))
  };
}

/**
 * Decide se o texto da IA entra no lugar do local. Com base local
 * comparável, só entra melhorando de verdade; sem base (página sem
 * texto/pendente indicada), entra se a IA leu texto plausível.
 * Página em branco (IA sem texto) nunca entra.
 */
export function compareAiVsLocal(aiText, localText) {
  const ai = scoreOcrText(aiText);
  const local = scoreOcrText(localText);
  const comparable = local.words >= 8 && local.chars >= 40;
  if (ai.words === 0 || ai.chars < 3) {
    return {
      apply: false, comparable, aiScore: ai.score, localScore: local.score,
      ai, local, reason: 'blank'
    };
  }
  if (!comparable) {
    const apply = (ai.words >= 2 && ai.score >= 0.4) ||
      (ai.chars >= 12 && ai.score >= 0.34);
    return {
      apply, comparable, aiScore: ai.score, localScore: local.score,
      ai, local, reason: apply ? 'no-local-text' : 'ai-too-weak'
    };
  }
  const minWords = local.duplicateRatio > 0.2
    ? Math.max(3, local.words * 0.38)
    : Math.max(3, local.words * 0.55);
  const maxWords = local.words * 1.8 + 24;
  const improves = ai.score >= local.score + 0.04 &&
    (ai.score >= 0.5 || ai.score >= local.score + 0.12);
  const apply = improves && ai.words >= minWords && ai.words <= maxWords;
  return {
    apply, comparable, aiScore: ai.score, localScore: local.score, ai, local,
    reason: apply ? 'improved'
      : (ai.words < minWords ? 'ai-truncated'
        : (ai.words > maxWords ? 'ai-duplicated-or-invented' : 'not-better'))
  };
}

// ============================================================================
// PARSER DEFENSIVO DAS CAIXAS (puro, testável)
// ============================================================================

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(1, n));
}

function extractJsonPayload(rawText) {
  const raw = String(rawText || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [];
  if (fenced) candidates.push(fenced[1].trim());
  candidates.push(raw);
  const firstBracket = Math.min(
    ...['[', '{'].map((c) => {
      const i = raw.indexOf(c);
      return i < 0 ? Number.POSITIVE_INFINITY : i;
    }));
  const lastBracket = Math.max(raw.lastIndexOf(']'), raw.lastIndexOf('}'));
  if (Number.isFinite(firstBracket) && lastBracket > firstBracket) {
    candidates.push(raw.slice(firstBracket, lastBracket + 1));
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (err) { /* tenta o próximo recorte */ }
  }
  return null;
}

function boxesArrayFromPayload(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  for (const key of ['boxes', 'lines', 'linhas', 'caixas', 'items', 'result']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  if (Array.isArray(payload.pages) && payload.pages.length) {
    return boxesArrayFromPayload(payload.pages[0]);
  }
  if (Array.isArray(payload.paginas) && payload.paginas.length) {
    return boxesArrayFromPayload(payload.paginas[0]);
  }
  return [];
}

function normalizeBox(item) {
  if (!item || typeof item !== 'object') return null;
  const t = String(item.t ?? item.text ?? item.texto ?? item.content ?? '')
    .replace(/\s+/g, ' ').trim().slice(0, 800);
  if (!t) return null;
  let x; let y; let w; let h;
  const bbox = Array.isArray(item.bbox) ? item.bbox
    : (Array.isArray(item.box) ? item.box : null);
  if (bbox && bbox.length >= 4) {
    [x, y, w, h] = bbox.map(Number);
  } else if (item.x_min !== undefined || item.xmin !== undefined ||
      item.x0 !== undefined) {
    const x0 = Number(item.x_min ?? item.xmin ?? item.x0);
    const y0 = Number(item.y_min ?? item.ymin ?? item.y0);
    const x1 = Number(item.x_max ?? item.xmax ?? item.x1);
    const y1 = Number(item.y_max ?? item.ymax ?? item.y1);
    x = x0; y = y0; w = x1 - x0; h = y1 - y0;
  } else {
    x = Number(item.x ?? item.left);
    y = Number(item.y ?? item.top);
    w = Number(item.w ?? item.width ?? item.largura);
    h = Number(item.h ?? item.height ?? item.altura);
  }
  if (![x, y, w, h].every(Number.isFinite)) return null;
  const maxCoord = Math.max(Math.abs(x), Math.abs(y), Math.abs(w), Math.abs(h));
  if (maxCoord > 2000) return null;
  // Coordenadas 0-1000 (pedidas no prompt) ou 0-1: normaliza p/ 0-1.
  const scale = maxCoord > 1.5 ? 1000 : 1;
  x /= scale; y /= scale; w /= scale; h /= scale;
  x = clamp01(x); y = clamp01(y); w = clamp01(w); h = clamp01(h);
  if (x === null || y === null || w === null || h === null) return null;
  if (w < 0.003 || h < 0.003) return null;
  if (x >= 0.999 || y >= 0.999) return null;
  w = Math.min(w, 1 - x);
  h = Math.min(h, 1 - y);
  if (w < 0.003 || h < 0.003) return null;
  return {
    t,
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4))
  };
}

function boxIou(a, b) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 <= x0 || y1 <= y0) return 0;
  const inter = (x1 - x0) * (y1 - y0);
  return inter / (a.w * a.h + b.w * b.h - inter);
}

function sortReadingOrder(boxes) {
  const left = boxes.filter((b) => b.x + b.w / 2 < 0.5);
  const right = boxes.filter((b) => b.x + b.w / 2 >= 0.5);
  const crossing = boxes.filter((b) => b.x < 0.47 && b.x + b.w > 0.53);
  const byLine = (a, b) => {
    const band = Math.min(a.h, b.h) * 0.6;
    if (Math.abs(a.y - b.y) > band) return a.y - b.y;
    return a.x - b.x;
  };
  // Duas colunas claras: coluna esquerda inteira, depois a direita.
  if (left.length >= 4 && right.length >= 4 &&
      crossing.length <= Math.max(2, boxes.length * 0.15)) {
    const head = crossing.filter((b) => b.y < 0.18).sort(byLine);
    const foot = crossing.filter((b) => b.y >= 0.18).sort(byLine);
    const inColumns = boxes.filter((b) => !crossing.includes(b));
    return [
      ...head,
      ...inColumns.filter((b) => b.x + b.w / 2 < 0.5).sort(byLine),
      ...inColumns.filter((b) => b.x + b.w / 2 >= 0.5).sort(byLine),
      ...foot
    ];
  }
  return boxes.slice().sort(byLine);
}

/**
 * Lê a resposta da IA (JSON puro, em cerca de código ou com texto em
 * volta) e devolve caixas válidas {t,x,y,w,h} em 0-1, em ordem de
 * leitura, sem duplicata sobreposta do mesmo texto. Caixa inválida é
 * descartada, nunca inventada.
 */
export function parseAiOcrBoxes(rawText) {
  const payload = extractJsonPayload(rawText);
  const rawBoxes = boxesArrayFromPayload(payload);
  const valid = [];
  let dropped = 0;
  for (const item of rawBoxes) {
    const box = normalizeBox(item);
    if (!box) { dropped++; continue; }
    const normText = box.t.toLowerCase();
    const duplicate = valid.some((other) =>
      other.t.toLowerCase() === normText && boxIou(other, box) > 0.45);
    if (duplicate) { dropped++; continue; }
    valid.push(box);
  }
  const ordered = sortReadingOrder(valid).slice(0, 240);
  return { boxes: ordered, dropped, parsed: payload !== null };
}

export function aiOcrBoxesText(boxes) {
  return (Array.isArray(boxes) ? boxes : [])
    .map((b) => String((b && b.t) || '').trim())
    .filter(Boolean)
    .join('\n');
}

// ============================================================================
// CANDIDATAS E ELEGIBILIDADE (puros, testáveis)
// ============================================================================

/** Só livro corrigido ou pendente de OCR pode usar o OCR por IA. */
export function isAiOcrEligibleBook(book) {
  if (!book || !book.path) return false;
  if (book.isCorrectedBook) return true;
  if (String(book.correctedFromPath || book.corrected_from_path || '').trim()) return true;
  if (book.needsLocalText || book.stage3NativeOcr || book.missingTextLayer ||
      book.partialCorrection) return true;
  if (Number(book.failedPages) > 0) return true;
  return ['needs_ocr', 'needs_local', 'needs_ai'].includes(
    String(book.ocrStatus || ''));
}

/**
 * Escolhe as páginas candidatas a partir do texto local já existente
 * (camada digital/invisível, sem OCR novo): sem texto primeiro, depois
 * texto com confusão (nota baixa). Texto bom nunca é enviado;
 * capa/contracapa sem texto não é pendência.
 * pages: [{ pageIndex, text }] — devolve candidatas com a base local.
 */
export function selectAiOcrCandidates(pages, {
  totalPages = 0,
  maxPages = AI_OCR_MAX_PAGES_PER_ROUND
} = {}) {
  const list = Array.isArray(pages) ? pages : [];
  const total = Math.max(0, Math.trunc(Number(totalPages) || 0)) ||
    list.reduce((m, p) => Math.max(m, (Number(p && p.pageIndex) || 0) + 1), 0);
  const cap = Math.max(0, Math.min(AI_OCR_MAX_PAGES_PER_ROUND,
    Math.trunc(Number(maxPages) || AI_OCR_MAX_PAGES_PER_ROUND)));
  const candidates = [];
  let goodPages = 0;
  let skippedCoverBlank = 0;
  for (const page of list) {
    const pageIndex = Math.trunc(Number(page && page.pageIndex));
    if (!Number.isFinite(pageIndex) || pageIndex < 0) continue;
    const text = String((page && page.text) || '');
    const scored = scoreOcrText(text);
    const isCoverEdge = total > 2 && (pageIndex === 0 || pageIndex === total - 1);
    if (isCoverEdge && scored.chars < 40) {
      skippedCoverBlank++;
      continue;
    }
    if (scored.words >= 8 && scored.score >= AI_OCR_CANDIDATE_MAX_SCORE) {
      goodPages++;
      continue;
    }
    const noText = scored.chars < 20 || scored.words < 3;
    candidates.push({
      pageIndex,
      pageNumber: pageIndex + 1,
      localText: text,
      localScore: scored.score,
      localWords: scored.words,
      reason: noText ? 'sem-texto' : 'confusao'
    });
  }
  candidates.sort((a, b) => {
    const rankA = a.reason === 'sem-texto' ? 0 : 1;
    const rankB = b.reason === 'sem-texto' ? 0 : 1;
    if (rankA !== rankB) return rankA - rankB;
    if (a.reason === 'confusao' && a.localScore !== b.localScore) {
      return a.localScore - b.localScore;
    }
    return a.pageIndex - b.pageIndex;
  });
  return {
    candidates: candidates.slice(0, cap),
    candidatesTotal: candidates.length,
    scannedPages: list.length,
    goodPages,
    skippedCoverBlank,
    totalPages: total
  };
}

// ============================================================================
// TRAVA GRATUITA (consentimento + chave Free + orçamento do dia)
// ============================================================================

export function aiOcrDailyBudgetLeft({ cfg = null, daily = null } = {}) {
  const config = cfg || getGeminiConfig();
  const meta = FREE_TIER_MODELS.find((m) => m.id === AI_OCR_MODEL_ID);
  const dailyLimit = Math.max(10, Number(meta && meta.estDailyLimit) || 100);
  const reservePct = Math.max(0, Math.min(80,
    Number(config && config.bgReserveFreePct) || 0));
  const budget = Math.floor(dailyLimit * (1 - reservePct / 100));
  const snap = daily || getDailyUsageSnapshot();
  const freeBucket = snap && snap.byInstance && snap.byInstance.free;
  const used = Math.max(0, Number(
    freeBucket && freeBucket.byModel && freeBucket.byModel[AI_OCR_MODEL_ID] &&
    freeBucket.byModel[AI_OCR_MODEL_ID].requests) || 0);
  return { dailyLimit, reservePct, budget, usedToday: used, left: budget - used };
}

/**
 * Estado da trava gratuita para a tela explicar o botão sem enviar
 * nada. consent=false aqui só descreve a trava; o envio exige
 * consentimento explícito confirmado na tela (ver runAiOcrForBook).
 */
export function getAiOcrFreeStatus(deps = {}) {
  const cfg = deps.cfg || (deps.getConfig ? deps.getConfig() : getGeminiConfig());
  const hasFreeKey = Boolean(cfg && cfg.freeEnabled && cfg.freeApiKey);
  const freeCheck = deps.freeCheck ||
    (deps.checkFree ? deps.checkFree(cfg) : isFreeAvailableNow(cfg));
  const budget = aiOcrDailyBudgetLeft({ cfg, daily: deps.daily || null });
  let reason = '';
  if (!hasFreeKey) {
    reason = 'Sem chave gratuita configurada: o OCR por IA não envia nada. ' +
      'Configure a chave Free Tier em Configurações → IA para usar esta opção; ' +
      'a correção local continua disponível sem internet.';
  } else if (!freeCheck.ok) {
    reason = sanitizeUserMessage(freeCheck.reason, {
      fallback: 'A instância gratuita está em espera de cota. Nada foi enviado; tente mais tarde ou use a correção local.'
    });
  } else if (budget.left <= 0) {
    reason = 'Orçamento gratuito de hoje para este modelo já foi usado ' +
      `(reserva de ${budget.reservePct}% preservada). Nada foi enviado; ` +
      'tente amanhã ou use a correção local.';
  }
  return {
    ok: hasFreeKey && Boolean(freeCheck.ok) && budget.left > 0,
    hasFreeKey,
    freeCheck,
    reason,
    modelId: AI_OCR_MODEL_ID,
    maxPagesPerRound: AI_OCR_MAX_PAGES_PER_ROUND,
    maxBooksPerBatch: AI_OCR_MAX_BOOKS_PER_BATCH,
    maxPagesPerBatch: AI_OCR_MAX_PAGES_PER_BATCH,
    ...budget
  };
}

function checkConsentAndFree({ consent, deps }) {
  if (consent !== true) {
    return {
      ok: false,
      code: 'no-consent',
      message: 'OCR por IA não iniciado: sem o seu consentimento na tela, ' +
        'nenhuma página sai do aparelho. A correção local continua sendo o caminho padrão.'
    };
  }
  const status = getAiOcrFreeStatus(deps);
  if (!status.ok) {
    return { ok: false, code: 'free-unavailable', message: status.reason, status };
  }
  return { ok: true, status };
}

export function buildAiOcrPrompt(pageNumber = 0, totalPages = 0) {
  const where = pageNumber > 0
    ? ` (página ${pageNumber}${totalPages > 0 ? ` de ${totalPages}` : ''})`
    : '';
  return [
    `Transcreva por OCR o texto visível desta página de livro${where}, em português ou no idioma impresso.`,
    'Responda SOMENTE com um array JSON válido, sem comentários, sem cerca de código e sem texto fora do JSON.',
    'Cada item é uma linha ou bloco curto de texto, neste formato exato: {"t":"texto fiel da linha","x":80,"y":120,"w":840,"h":28}',
    'x, y, w e h são números de 0 a 1000 relativos à página inteira: x/y é o canto superior esquerdo da linha e w/h a largura/altura dela.',
    'Transcreva fielmente como está impresso, com acentos e pontuação; distinga i de 1, l de 1, n de m, rn de m e 0 de O pelo contexto da palavra.',
    'Não corrija ortografia antiga, não traduza, não resuma, não complete o que não estiver visível e não invente texto.',
    'Inclua título, corpo, notas de rodapé e número de página visíveis, na ordem natural de leitura (em duas colunas, toda a coluna esquerda e depois toda a direita).',
    'Se a página estiver em branco ou sem texto legível, responda apenas [].'
  ].join('\n');
}

function isQuotaOrKeyStop(err) {
  if (!err) return false;
  if (err.status === 429 || err.status === 402) return true;
  return ['NO_API_KEY', 'PRO_BUDGET_REACHED'].includes(String(err.code || '')) ||
    /cota|quota|créditos|creditos|chave.*inválida|chave.*invalida/i
      .test(String(err.message || ''));
}

export function friendlyAiOcrError(err, pageNumber = 0) {
  const where = pageNumber > 0 ? ` na página ${pageNumber}` : '';
  if (err && err.code === 'ABORTED') return 'OCR por IA interrompido.';
  if (err && err.status === 429) {
    return `Cota gratuita temporária atingida${where}. A rodada parou sem ` +
      'usar crédito pago; o que já foi aceito foi aplicado. Tente mais tarde.';
  }
  if (err && err.status === 402) {
    return `Limite de créditos atingido${where}. A rodada parou sem usar ` +
      'crédito pago; o que já foi aceito foi aplicado.';
  }
  if (err && err.code === 'NETWORK_ERROR') {
    return `Sem conexão com a internet${where}. Nada mais foi enviado; ` +
      'o que já foi aceito foi aplicado.';
  }
  return sanitizeUserMessage(err, { fallback: AI_OCR_FAILED_MSG });
}

/** Relato curto do que está bom e do que falta (sem parede de texto). */
export function buildAiOcrRunMessage(stats = {}) {
  const sent = Number(stats.sentPages) || 0;
  const accepted = Number(stats.acceptedPages) || 0;
  const notBetter = Number(stats.skippedNotBetter) || 0;
  const blank = Number(stats.blankPages) || 0;
  const errors = Number(stats.errorPages) || 0;
  const remaining = Number(stats.remainingCandidates) || 0;
  const bits = [];
  if (sent > 0) {
    bits.push(`${sent} página(s) enviada(s) ao Gemini Free`);
  }
  if (accepted > 0) {
    bits.push(`${accepted} aplicada(s) na camada invisível (layout preservado)`);
  }
  if (notBetter > 0) {
    bits.push(`${notBetter} mantida(s) como estava(m), por a IA não melhorar o texto local`);
  }
  if (blank > 0) bits.push(`${blank} em branco/sem leitura`);
  if (errors > 0) bits.push(`${errors} com erro`);
  if (remaining > 0) {
    bits.push(`restam ${remaining} página(s) candidata(s) para outra rodada`);
  }
  if (stats.stoppedMessage) bits.push(String(stats.stoppedMessage));
  if (!bits.length) {
    return 'OCR por IA: nenhuma página pendente para enviar; o texto local já está bom.';
  }
  return `OCR por IA (gratuito, opcional): ${bits.join('; ')}.`;
}

function defaultRenderPage(path, pageIndex) {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  const plugin = cap && cap.Plugins && cap.Plugins.LibraryReader;
  if (!plugin || typeof plugin.renderPdfPage !== 'function') {
    throw new Error('Renderização de página disponível apenas no APK Android atualizado.');
  }
  return plugin.renderPdfPage({
    path: String(path || ''),
    pageIndex: Math.max(0, Math.trunc(Number(pageIndex) || 0)),
    maxWidth: AI_OCR_RENDER_MAX_WIDTH,
    quality: AI_OCR_RENDER_QUALITY,
    preferFile: false
  });
}

function dataUrlParts(rendered) {
  const dataUrl = typeof rendered === 'string'
    ? rendered
    : String((rendered && rendered.dataUrl) || '');
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  return { mimeType: match[1] || 'image/jpeg', data: match[2].trim() };
}

const sleepMs = (ms) => new Promise((resolve) => {
  setTimeout(resolve, Math.max(0, Number(ms) || 0));
});

/**
 * Roda o OCR por IA opcional em um livro corrigido/pendente de OCR.
 * options: { consent (obrigatório, true só após confirmação na tela),
 *   maxPages, pageIndexes (explícitas; senão varre o texto local),
 *   onProgress, waitIfPaused, isStopped, signal,
 *   deps: { callGemini, getConfig, checkFree, daily, renderPage,
 *           extractLocalPages, applyLayer, sleep, pacingMs } }
 * Sem consentimento/chave gratuita: retorna sem chamar render, rede
 * ou nativo (zero envio). applyLayer(book, pages) aplica localmente
 * via serviço/nativo; sem ele, devolve as páginas aceitas.
 */
export async function runAiOcrForBook(book, options = {}) {
  const deps = options.deps || {};
  const gate = checkConsentAndFree({ consent: options.consent, deps });
  if (!gate.ok) {
    return {
      ok: false, complete: false, partial: false, sentPages: 0,
      acceptedPages: 0, skippedNotBetter: 0, blankPages: 0, errorPages: 0,
      candidatesTotal: 0, remainingCandidates: 0, pages: [],
      stoppedReason: gate.code, message: gate.message,
      shortMessage: gate.message, noteMessage: gate.message
    };
  }
  if (!book || !book.path) {
    const message = 'OCR por IA: livro sem caminho válido; nada foi enviado.';
    return {
      ok: false, complete: false, partial: false, sentPages: 0,
      acceptedPages: 0, skippedNotBetter: 0, blankPages: 0, errorPages: 0,
      candidatesTotal: 0, remainingCandidates: 0, pages: [],
      stoppedReason: 'no-book', message, shortMessage: message, noteMessage: message
    };
  }

  const onProgress = typeof options.onProgress === 'function'
    ? options.onProgress : () => {};
  const isStopped = typeof options.isStopped === 'function'
    ? options.isStopped : () => Boolean(options.signal && options.signal.aborted);
  const waitIfPaused = typeof options.waitIfPaused === 'function'
    ? options.waitIfPaused : async () => {};
  const maxPages = Math.max(1, Math.min(AI_OCR_MAX_PAGES_PER_ROUND,
    Math.trunc(Number(options.maxPages) || AI_OCR_MAX_PAGES_PER_ROUND),
    Math.max(1, gate.status.left)));

  // 1) Candidatas a partir do texto local existente (nada enviado ainda).
  let selection;
  const explicit = Array.isArray(options.pageIndexes)
    ? [...new Set(options.pageIndexes
      .map((n) => Math.trunc(Number(n)))
      .filter((n) => Number.isFinite(n) && n >= 0))]
    : null;
  if (explicit && explicit.length) {
    const localByIndex = new Map();
    if (typeof deps.extractLocalPages === 'function') {
      const min = Math.min(...explicit);
      const max = Math.max(...explicit);
      const res = await deps.extractLocalPages(book.path, {
        startPage: min + 1, endPage: max + 1
      }).catch(() => null);
      for (const p of (res && Array.isArray(res.pages) ? res.pages : [])) {
        localByIndex.set((Number(p.pageNumber) || 0) - 1, String(p.text || ''));
      }
    }
    const pages = explicit.map((pageIndex) => ({
      pageIndex, text: localByIndex.get(pageIndex) || ''
    }));
    selection = selectAiOcrCandidates(pages, {
      totalPages: Number(options.totalPages || book.auditPageCount) || 0,
      maxPages
    });
    // Página indicada explicitamente entra mesmo se a nota local for
    // boa? Não: texto bom nunca é enviado, nem a pedido da fila.
  } else if (typeof deps.extractLocalPages === 'function') {
    const localPages = [];
    let totalPages = Math.max(0,
      Math.trunc(Number(book.auditPageCount || book.totalPages) || 0));
    let startPage = 1;
    const chunk = 25;
    while (true) {
      await waitIfPaused();
      if (isStopped()) break;
      const endPage = totalPages > 0
        ? Math.min(totalPages, startPage + chunk - 1)
        : startPage + chunk - 1;
      onProgress({
        stage: 'scan', pageNumber: startPage, totalPages,
        message: 'Conferindo o texto local página a página (sem enviar nada)...'
      });
      const res = await deps.extractLocalPages(book.path, { startPage, endPage });
      const pages = res && Array.isArray(res.pages) ? res.pages : [];
      if (Number(res && res.pageCount) > 0) totalPages = Number(res.pageCount);
      for (const p of pages) {
        localPages.push({
          pageIndex: (Number(p.pageNumber) || 0) - 1,
          text: String(p.text || '')
        });
      }
      if (!pages.length || (totalPages > 0 && endPage >= totalPages)) break;
      startPage = endPage + 1;
      if (totalPages === 0 && pages.length < chunk) break;
    }
    selection = selectAiOcrCandidates(localPages, { totalPages, maxPages });
  } else {
    const message = 'OCR por IA: não foi possível conferir o texto local ' +
      'deste livro; nada foi enviado. Use a correção local.';
    return {
      ok: false, complete: false, partial: false, sentPages: 0,
      acceptedPages: 0, skippedNotBetter: 0, blankPages: 0, errorPages: 0,
      candidatesTotal: 0, remainingCandidates: 0, pages: [],
      stoppedReason: 'no-local-scan', message,
      shortMessage: message, noteMessage: message
    };
  }

  const stats = {
    sentPages: 0, acceptedPages: 0, skippedNotBetter: 0, blankPages: 0,
    errorPages: 0, candidatesTotal: selection.candidatesTotal,
    remainingCandidates: Math.max(0,
      selection.candidatesTotal - selection.candidates.length),
    stoppedMessage: ''
  };
  if (!selection.candidates.length) {
    const message = buildAiOcrRunMessage(stats);
    return {
      ok: true, complete: false, partial: false, ...stats, pages: [],
      totalPages: selection.totalPages, goodPages: selection.goodPages,
      stoppedReason: '', message, shortMessage: message, noteMessage: message
    };
  }

  // 2) Página a página: trava gratuita conferida antes de cada envio.
  const callGemini = deps.callGemini || callGeminiGenerateContent;
  const renderPage = deps.renderPage || defaultRenderPage;
  const sleep = deps.sleep || sleepMs;
  const accepted = [];
  let consecutiveErrors = 0;
  let stoppedReason = '';

  for (let i = 0; i < selection.candidates.length; i++) {
    const candidate = selection.candidates[i];
    try {
      await waitIfPaused();
    } catch (err) {
      stoppedReason = 'stopped';
      stats.remainingCandidates += selection.candidates.length - i;
      break;
    }
    if (isStopped()) {
      stoppedReason = 'stopped';
      stats.remainingCandidates += selection.candidates.length - i;
      break;
    }

    const pageGate = checkConsentAndFree({ consent: options.consent, deps });
    if (!pageGate.ok) {
      stoppedReason = pageGate.code;
      stats.stoppedMessage = pageGate.message;
      stats.remainingCandidates += selection.candidates.length - i;
      break;
    }

    onProgress({
      stage: 'page',
      pageIndex: candidate.pageIndex,
      pageNumber: candidate.pageNumber,
      totalPages: selection.totalPages,
      candidateIndex: i + 1,
      candidatesTotal: selection.candidates.length,
      sentPages: stats.sentPages,
      acceptedPages: stats.acceptedPages,
      message: `OCR por IA (Gemini Free): página ${candidate.pageNumber}` +
        `${selection.totalPages > 0 ? ` de ${selection.totalPages}` : ''} ` +
        `(${i + 1}/${selection.candidates.length} nesta rodada)...`
    });

    try {
      const rendered = await renderPage(book.path, candidate.pageIndex);
      const image = dataUrlParts(rendered);
      if (!image || !image.data) {
        throw new Error('Não foi possível renderizar esta página para análise.');
      }
      if (isStopped()) {
        stoppedReason = 'stopped';
        stats.remainingCandidates += selection.candidates.length - i;
        break;
      }
      stats.sentPages++;
      const result = await callGemini({
        modelId: AI_OCR_MODEL_ID,
        contents: [{
          role: 'user',
          parts: [
            { text: buildAiOcrPrompt(candidate.pageNumber, selection.totalPages) },
            { inlineData: { mimeType: image.mimeType, data: image.data } }
          ]
        }],
        thinkingLevel: 'LOW',
        maxOutputTokens: 4096,
        taskKind: 'background',
        callerSource: 'library_pdf_ai_ocr',
        forceInstance: 'free',
        signal: options.signal || null
      });
      if (!result || result.instance !== 'free') {
        // Nunca aceitar resposta de instância paga neste fluxo.
        stoppedReason = 'not-free';
        stats.stoppedMessage = 'A resposta não veio da instância gratuita ' +
          'e foi descartada; a rodada parou sem usar crédito pago.';
        stats.remainingCandidates += selection.candidates.length - i - 1;
        break;
      }
      const { boxes } = parseAiOcrBoxes(result.text);
      const verdict = compareAiVsLocal(aiOcrBoxesText(boxes), candidate.localText);
      if (verdict.apply && boxes.length) {
        accepted.push({ pageIndex: candidate.pageIndex, boxes });
        stats.acceptedPages++;
      } else if (verdict.reason === 'blank') {
        stats.blankPages++;
      } else {
        stats.skippedNotBetter++;
      }
      consecutiveErrors = 0;
    } catch (err) {
      if ((err && err.code === 'ABORTED') || isStopped()) {
        stoppedReason = 'stopped';
        stats.remainingCandidates += selection.candidates.length - i;
        break;
      }
      stats.errorPages++;
      consecutiveErrors++;
      if (isQuotaOrKeyStop(err) || consecutiveErrors >= 3) {
        stoppedReason = isQuotaOrKeyStop(err) ? 'quota' : 'errors';
        stats.stoppedMessage = friendlyAiOcrError(err, candidate.pageNumber);
        stats.remainingCandidates += selection.candidates.length - i - 1;
        break;
      }
    }

    if (i + 1 < selection.candidates.length && !isStopped()) {
      const pacingMs = deps.pacingMs !== undefined
        ? Number(deps.pacingMs) || 0
        : getBackgroundPacingDelayMs('free');
      if (pacingMs > 0) {
        try {
          await sleep(pacingMs);
        } catch (err) {
          stoppedReason = 'stopped';
          stats.remainingCandidates += selection.candidates.length - i - 1;
          break;
        }
      }
    }
  }
  if (stoppedReason === 'stopped' && !stats.stoppedMessage) {
    stats.stoppedMessage = 'Rodada interrompida por você; o que já foi aceito foi aplicado.';
  }

  // 3) Aplicação local da camada invisível (um corrigido, nunca pior).
  let nativeResult = null;
  if (accepted.length && typeof deps.applyLayer === 'function') {
    onProgress({
      stage: 'apply', sentPages: stats.sentPages,
      acceptedPages: stats.acceptedPages,
      message: 'Aplicando a camada de texto invisível no aparelho (layout preservado)...'
    });
    nativeResult = await deps.applyLayer(book, accepted);
    if (nativeResult && nativeResult.keptPreviousBetter) {
      stats.stoppedMessage = [stats.stoppedMessage,
        'A versão anterior, melhor, foi mantida; a nova foi descartada.']
        .filter(Boolean).join(' ');
    }
  }

  const message = buildAiOcrRunMessage(stats);
  const nativeComplete = Boolean(nativeResult && nativeResult.complete);
  const complete = Boolean(nativeComplete && !stoppedReason &&
    stats.remainingCandidates === 0 && stats.errorPages === 0);
  const partial = Boolean(!complete &&
    (accepted.length > 0 || stats.sentPages > 0 ||
      (nativeResult && nativeResult.partial)));
  return {
    ok: Boolean(accepted.length || stats.sentPages > 0 || !stoppedReason),
    complete,
    partial,
    ...stats,
    pages: accepted,
    totalPages: selection.totalPages,
    goodPages: selection.goodPages,
    stoppedReason,
    nativeResult,
    outputPath: String((nativeResult && nativeResult.outputPath) || ''),
    keptPreviousBetter: Boolean(nativeResult && nativeResult.keptPreviousBetter),
    message,
    shortMessage: message,
    noteMessage: message
  };
}

// FIM library-pdf-ai-ocr.js
