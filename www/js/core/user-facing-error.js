/**
 * Saneador único de mensagens vindas do nativo/ponte para a tela.
 *
 * Regra (AGENTS.md §2.1 e §4.7/4.8): texto visível ao usuário é sempre
 * pt-BR compreensível. Mensagem já em pt-BR passa intacta (inclusive nota
 * gravada em auditoria antiga, folha/motivo em pt-BR e mensagens de
 * sucesso/progresso). Exceção técnica crua — inglês, nome de classe,
 * stack, código interno ("LOCAL_STOPPED"), "Comparison method violates
 * its general contract!", NullPointer etc. — nunca chega à tela: vira a
 * mensagem de reserva (fallback) de quem chamou, dizendo o que falhou e
 * o próximo passo, aproveitando trechos em pt-BR da mensagem original
 * (ex.: "Correção local falhou: <exceção> Elegível à ferramenta manual.")
 * e folha/motivo estruturados quando o nativo os fornecer.
 *
 * O erro NÃO é escondido: continua visível, só que compreensível. O
 * detalhe técnico original vai somente para o console (uma vez por
 * mensagem distinta, para não inundar o log em renderizações repetidas).
 *
 * Uso:
 *   sanitizeUserMessage(err, { fallback: 'A correção local falhou...' })
 *   sanitizeUserMessage(res.message, { fallback: '...', emptyFallback: '' })
 * `emptyFallback` (padrão: o próprio fallback) é o retorno para mensagem
 * vazia — notas/status vazios continuam vazios, sem inventar texto.
 */

// Causas conhecidas em inglês/código -> motivo provável em pt-BR. Só são
// acrescentadas quando a mensagem original é substituída.
const KNOWN_CAUSES = [
  [/no space left|enospc|disk (is )?full|storage (is )?full/i,
    'sem espaço livre suficiente no aparelho'],
  [/permission denied|eacces|eperm|operation not permitted|securityexception/i,
    'sem permissão para acessar o arquivo ou a pasta'],
  [/no such file|file ?not ?found|filenotfoundexception|enoent/i,
    'o arquivo não foi encontrado onde estava'],
  [/out of memory|outofmemoryerror|enomem|memory (is )?insufficient/i,
    'memória insuficiente para processar este livro'],
  [/password|encrypted|is encrypted|wrong password/i,
    'o PDF parece protegido por senha'],
  [/invalid pdf|corrupt|damaged|malformed|not a pdf|header.*not found/i,
    'o arquivo pode estar danificado ou não ser um PDF válido'],
  [/timed? ?out|timeout/i,
    'a operação demorou demais e foi interrompida'],
  [/local_stopped|aborted|cancelled|canceled/i,
    'a operação foi interrompida']
];

// Marcadores fortes de exceção técnica crua, em qualquer idioma ao redor.
const TECHNICAL_PATTERNS = [
  /comparison method violates/i,
  /violates its general contract/i,
  /\b\w*(exception|throwable)\b/i,               // NullPointerException etc.
  /\b(nullpointer|illegalargument|illegalstate|indexoutofbounds|arrayindexoutofbounds|classcast|numberformat|unsupportedoperation|concurrentmodification|nosuchelement|outofmemory|stackoverflow|securityexception)\w*/i,
  /\b(java|android|kotlin|com\.fabio|org\.apache|com\.tomat|io\.ionic|capacitor)\.[\w.]+/i,
  /\.(java|kt|js|mjs):\d+/i,                     // arquivo:linha de stack
  /^\s*at\s+[\w.$]+\(/m,                         // frame de stack
  /\bcaused by:/i,
  /cannot be cast/i,
  /attempt to invoke/i,
  /on a null object/i,
  /index out of bounds/i,
  /cannot read propert/i,                        // erro JS cru
  /is not a function/i,
  /is not defined/i,
  /unexpected token/i,
  /failed to fetch/i,
  /\b(local_stopped|unimplemented|not implemented on)\b/i,
  /\b[A-Z][A-Z0-9]+(_[A-Z0-9]+){1,}\b/,          // código interno MAIÚSCULO_COM_UNDERLINE
  /\[object [^\]]+\]/i,
  /\b[\w-]+\.(db|sqlite3?)\b/i,               // nome interno de banco (módulo .ebapp/.mybible é arquivo do Fabio, nomeável)
  /(^|[\s(])\/(storage|data|sdcard|home|users)\//i, // caminho interno do aparelho
  /\bundefined\b.*\b(reading|property)\b/i
];

// Vocabulário para decidir o idioma de mensagens sem marcador técnico.
const PT_WORDS = new Set((
  'a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela para com sem ' +
  'que nao foi foram ser esta estao este esta estes estas isso esse essa ao aos e ou mas se ' +
  'falha falhou erro possivel tente tentar novamente verifique verificar pasta arquivo arquivos ' +
  'pagina paginas folha folhas livro livros correcao local elegivel ferramenta manual manualmente ' +
  'concluido concluida concluido separada separadas separado separados dupla duplas girada giradas ' +
  'texto vertical ocr nativo aparelho destino salvo salva salvos original originais preservado ' +
  'preservada preservados duvida duvidosa duvidosas cortar cortada virar virada etapa etapas ' +
  'verificacao auditoria leitura leitura gerado gerados apagado apagados nenhum nenhuma todos ' +
  'todas outro outra outros outras mesmo mesma ja ainda depois antes somente apenas quando ' +
  'memoria espaco permissao senha protegido danificado interrompida interrompido cancelada ' +
  'demorou limite espera excedido pulado grande complexo insuficiente muito mais menos sobre ' +
  'entre dentro fora acima abaixo esquerda direita cima baixo regiao regioes marcacao marcacoes ' +
  'abrir fechar carregar renderizar pesquisar busca indice indexacao offline disponivel apenas ' +
  'aplicativo android instalado atualizado versao nada enviado imagem camada invisivel formacao ' +
  'formatacao mantida mantido inteiro inteira inteiras resolvido resolveu aguardando pronto pronta'
).split(/\s+/));

const EN_WORDS = new Set((
  'the a an and or of to in on for with without is are was were be been being not no ' +
  'failed failure error errors cannot could unable invalid unexpected null undefined index ' +
  'bounds permission denied file files found space left device memory attempt invoke cast ' +
  'class object reference argument illegal state operation supported timeout method violates ' +
  'general contract comparison read write open close load save create delete directory path ' +
  'exists already missing required empty value values type types number string boolean ' +
  'expected actual message reason cause unknown internal system process processing page pages ' +
  'cancelled canceled opened because while during trying please try again check settings storage ' +
  'access protected password encrypted damaged corrupt unsupported available only application ' +
  'version update restart later moment unable complete completed successfully'
).split(/\s+/));

const loggedRawMessages = new Set();

function stripAccents(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function wordsOf(text) {
  return stripAccents(text).toLowerCase().match(/[a-z]+/g) || [];
}

// Nome de arquivo de módulo (.ebapp/.mybible, inclusive composto
// .cmt.mybible e com versão _v1.2) é arquivo do Fabio e pode — deve —
// aparecer no aviso ("baixado: X_v1.2.cmt.mybible", "módulo faltando:
// HarpaCrista.ebapp"). Sem mascarar, a extensão e trechos como PT_ARC
// casavam com os marcadores técnicos e a mensagem inteira de sucesso
// virava "Algo não saiu como esperado..." (captura do Fabio em
// 22/12/2026 às 18:47). Banco interno (.db/.sqlite) continua escondido.
const MODULE_FILE_NAME_RE = /[\wÀ-ÿ()\-]+(?:\.[\w]+)*\.(?:ebapp|mybible)\b/gi;

function maskModuleFileNames(text) {
  return String(text || '').replace(MODULE_FILE_NAME_RE, 'módulo');
}

function languageScores(text) {
  let pt = 0;
  let en = 0;
  // Acento/cedilha é sinal forte de pt-BR neste fluxo.
  if (/[áàâãéêíóôõúç]/i.test(text)) pt += 3;
  for (const word of wordsOf(maskModuleFileNames(text))) {
    if (PT_WORDS.has(word)) pt += 1;
    if (EN_WORDS.has(word)) en += 1;
  }
  return { pt, en };
}

function hasTechnicalMarker(text) {
  const masked = maskModuleFileNames(text);
  return TECHNICAL_PATTERNS.some((re) => re.test(masked));
}

function looksPortuguese(text) {
  const { pt, en } = languageScores(text);
  return pt > 0 && pt >= en;
}

function looksEnglish(text) {
  const { pt, en } = languageScores(text);
  if (en <= pt) return false;
  if (en >= 2) return true;
  // Mensagem curta só em inglês ("Timeout", "Cancelled") também não vai
  // para a tela; rótulo neutro sem palavra inglesa ("Digital OK") passa.
  return pt === 0 && wordsOf(maskModuleFileNames(text)).length <= 4;
}

/** Verdadeiro se a mensagem crua não pode ir para a tela como está. */
export function isRawTechnicalMessage(raw) {
  const text = rawTextOf(raw);
  if (!text) return false;
  return hasTechnicalMarker(text) || looksEnglish(text);
}

function rawTextOf(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'object') {
    const text = raw.message || raw.note || raw.reason || raw.motivo || '';
    return String(text || '').trim();
  }
  return String(raw).trim();
}

function structuredPageOf(raw) {
  if (!raw || typeof raw !== 'object') return 0;
  const folha = Number(raw.folha ?? raw.pagina ?? raw.pageNumber ?? raw.page);
  if (Number.isFinite(folha) && folha > 0) return Math.trunc(folha);
  const pageIndex = Number(raw.pageIndex);
  if (Number.isFinite(pageIndex) && pageIndex >= 0) return Math.trunc(pageIndex) + 1;
  return 0;
}

function structuredReasonOf(raw) {
  if (!raw || typeof raw !== 'object') return '';
  const reason = String(raw.motivo || raw.reason || '').trim();
  if (!reason || reason === rawTextOf(raw)) return '';
  // Motivo estruturado só entra se já estiver em pt-BR compreensível.
  if (hasTechnicalMarker(reason) || !looksPortuguese(reason)) return '';
  return reason.replace(/\.+$/, '');
}

function knownCauseOf(raw, text) {
  const code = raw && typeof raw === 'object' ? String(raw.code || '') : '';
  const haystack = `${code} ${text}`;
  for (const [re, cause] of KNOWN_CAUSES) {
    if (re.test(haystack)) return cause;
  }
  return '';
}

// Trechos em pt-BR de uma mensagem mista ("Correção local falhou: <exceção
// em inglês> Elegível à ferramenta manual."), para não perder folha/motivo
// nem o próximo passo que o nativo já escreveu em pt-BR.
function portugueseClausesOf(text) {
  const clauses = String(text || '')
    .split(/(?<=[.!?])\s+|:\s+|\s+—\s+|\s+•\s+/)
    .map((c) => c.trim().replace(/[:.!?]+$/, '').trim())
    .filter(Boolean);
  return clauses.filter((clause) => {
    if (clause.length < 4) return false;
    if (hasTechnicalMarker(clause) || looksEnglish(clause)) return false;
    if (/\/storage\/|\/sdcard\//i.test(clause)) return false; // caminho não é motivo
    return looksPortuguese(clause);
  });
}

function ensureSentence(text) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  return /[.!?…]$/.test(clean) ? clean : `${clean}.`;
}

function alreadyCovered(base, clause) {
  const baseWords = new Set(wordsOf(base));
  const clauseWords = wordsOf(clause).filter((w) => w.length > 2);
  if (!clauseWords.length) return true;
  const covered = clauseWords.filter((w) => baseWords.has(w)).length;
  return covered / clauseWords.length >= 0.6;
}

function logTechnicalDetail(rawText) {
  if (!rawText || loggedRawMessages.has(rawText)) return;
  if (loggedRawMessages.size >= 50) loggedRawMessages.clear();
  loggedRawMessages.add(rawText);
  try {
    // Detalhe técnico só no console/log, nunca na tela.
    console.warn('[mensagem-ao-usuario] detalhe técnico substituído na tela:', rawText);
  } catch (err) { /* console indisponível: segue sem log */ }
}

// Notas de auditoria se repetem em milhares de livros (mesma frase em
// 23 mil cartões): memoizar o resultado por texto+reserva evita
// reanalisar a mesma frase a cada carregamento da lista. Só entrada
// em texto puro entra no cache — objeto estruturado (folha/motivo)
// segue o caminho completo. Teto pequeno; encheu, limpa.
const sanitizeCache = new Map();
const SANITIZE_CACHE_MAX = 512;

/**
 * Devolve a mensagem segura para a tela.
 * - pt-BR compreensível: intacta;
 * - vazia: `emptyFallback` (padrão: `fallback`);
 * - técnica/inglês: `fallback` + trechos pt-BR aproveitáveis da original
 *   + motivo provável conhecido + folha estruturada, sem repetir o que o
 *   fallback já diz. O detalhe cru vai só para o console.
 */
export function sanitizeUserMessage(raw, {
  fallback = 'Não foi possível concluir esta operação. Tente de novo.',
  emptyFallback,
  log = true
} = {}) {
  const text = rawTextOf(raw);
  if (!text) {
    return emptyFallback !== undefined ? String(emptyFallback || '') : String(fallback || '');
  }
  const cacheKey = typeof raw === 'string'
    ? `${fallback}\u0000${emptyFallback === undefined ? '' : emptyFallback}\u0000${text}`
    : null;
  if (cacheKey !== null) {
    const hit = sanitizeCache.get(cacheKey);
    if (hit !== undefined) return hit;
  }
  const finish = (value) => {
    if (cacheKey !== null) {
      if (sanitizeCache.size >= SANITIZE_CACHE_MAX) sanitizeCache.clear();
      sanitizeCache.set(cacheKey, value);
    }
    return value;
  };
  if (!hasTechnicalMarker(text) && !looksEnglish(text)) {
    return finish(text);
  }

  if (log) logTechnicalDetail(text);
  let result = ensureSentence(fallback) ||
    'Não foi possível concluir esta operação. Tente de novo.';

  for (const clause of portugueseClausesOf(text)) {
    if (!alreadyCovered(result, clause)) {
      result = `${result} ${ensureSentence(clause)}`;
    }
  }

  const reason = structuredReasonOf(raw);
  if (reason && !alreadyCovered(result, reason)) {
    result = `${result} Motivo: ${ensureSentence(reason)}`;
  } else {
    const cause = knownCauseOf(raw, text);
    if (cause && !alreadyCovered(result, cause)) {
      result = `${result} Motivo provável: ${cause}.`;
    }
  }

  const page = structuredPageOf(raw);
  if (page > 0 && !new RegExp(`\\b(folha|página|pagina)\\s*${page}\\b`, 'i').test(result)) {
    result = `${result} Folha afetada: ${page}.`;
  }
  return finish(result);
}

/** Atalho para `catch (err)`: mensagem do erro saneada com reserva própria. */
export function userErrorMessage(err, fallback, options = {}) {
  return sanitizeUserMessage(err, { ...options, fallback });
}
