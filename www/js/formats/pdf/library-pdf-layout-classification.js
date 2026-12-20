/**
 * Classificação pura das três tarefas preliminares de PDF, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido LOCALMENTE,
 *    com OCR off-line e camada de texto invisível — sem enviar nada para IA).
 *
 * Página simples com texto na vertical NÃO entra na etapa 1 nem é cortada.
 * "Pronto" só existe depois das três verificações: texto bom, auditoria de
 * layout na versão atual, nenhuma folha dupla confirmada/restante, nenhuma
 * dúvida e nenhuma correção parcial registrada.
 *
 * Validação de saída (casos reais pós-PR nº 11): gerar um PDF não basta.
 * Livro escaneado sem texto que sai sem camada de texto, ou com folhas
 * duplas restantes intercaladas, é correção PARCIAL — nunca "pronto", nunca
 * apresentado como completo e o original não pode sumir como se estivesse
 * tudo resolvido. `summarizePdfCorrectionResult` traduz o retorno nativo
 * (campos atuais e os de completude `complete`, `remainingSpreadSheets`,
 * `textLayerPages`, `sheetReport`, lidos defensivamente com apelidos) num
 * relato pt-BR completo × parcial com contagens; dúvida/folha restante/sem
 * texto após a tentativa do algoritmo fica elegível à edição manual.
 * O ciclo de refazer (até 3 tentativas) e a exclusão da versão anterior (`attemptsUsed`, `attemptsReport`, `replacedPreviousCount`,
 * `previousDeletionFailures`) são lidos defensivamente: ausência mantém o
 * comportamento anterior, falha ao excluir o anterior é aviso próprio
 * (não transforma versão boa em parcial nem finge que o duplicado sumiu)
 * e o relato sai em três tamanhos — `report` completo para o log
 * expandido, `shortReport` para barra/toast e `noteReport` para o
 * cartão — para a mesma frase não se repetir nas três superfícies.
 * CONTAGEM ÚNICA do PDF gerado real (remainingSpreadSheets/
 * remainingLandscapePages/textLayerPages/pagesWithoutText/pages):
 * esperado+derivado+reverificado nunca somam, derivado só sem medição
 * (ausente/-1), teto no total de folhas/páginas e zero medido é
 * medição (0 paisagem não vira "restam duplas"; pendente de OCR é
 * dito como OCR). Motivos folha a folha são agrupados por motivo com
 * contagem e folhas. `keptPreviousBetter` (nova pior descartada,
 * anterior melhor mantida) é relatado como tal, nunca como não
 * concluída nem substituída.
 *
 * Dúvida/sem OCR vai para a correção local avançada. Se o algoritmo local já
 * tentou e a dúvida persistiu, o livro fica `manualEligible` (elegível à
 * ferramenta manual) — a UI só deve oferecer a edição manual nesse caso.
 * Registros antigos `needs_ai` são lidos como `needs_local`: quem já passou
 * pelas etapas não é reauditorado do zero, só muda o destino da correção.
 *
 * Contrato esperado da auditoria nativa: `ocrStatus`,
 * `layoutAuditVersion`, `normalSpreadPagesCount`,
 * `rotatedSpreadPagesCount`, `singleVerticalPagesCount`,
 * `uncertainSpreadPagesCount`, `failedPages`, `localAttempts`,
 * `localLastResult`, `manualEligible`, os agregados `hasSpreadPages`,
 * `spreadPagesCount`, `needsRotation`, `rotatedPagesCount` e, quando o
 * nativo os gravar, os de completude `complete`,
 * `remainingSpreadSheets`, `textLayerPages`/`pagesOcred`. Na versão
 * detalhada de layout, `needsRotation`/`rotatedPagesCount` significam
 * somente folha dupla girada; se o nativo devolver só o agregado
 * (detalhado zerado), a classificação reconcilia pelo agregado para a
 * folha girada não cair só em "Precisa OCR". Auditoria anterior à versão
 * detalhada NÃO é reconciliada: o sinal antigo não distingue folha dupla
 * girada de página simples vertical, então volta para "A Verificar".
 * Resultado de separador/correção local usa os mesmos nomes sem o sufixo
 * `Count` (`uncertainSpreadPages`, `rotatedSpreadPages`,
 * `singleVerticalPages`); esses apelidos também são aceitos aqui.
 */

// Versão 6 da lógica de classificação (pipeline local em estágios,
// sem IA; orientação desconhecida nunca vira simples em pé): auditoria gravada em versão
// anterior volta para "A Verificar" (pendingLayoutCheck) e é
// reclassificada na nova varredura, em vez de ficar presa como pronta
// pelo cache antigo (casos reais: livro entregue "corrigido" sem camada
// de texto e livro "separado" com folhas duplas restantes). A frente
// nativa grava layoutAuditVersion 6 ao reverificar; enquanto isso,
// as contagens detalhadas da versão 4 continuam alimentando as filas das
// etapas 1-3 (só o selo "pronto" espera a reverificação), para nenhum
// livro ficar sem caminho de correção.
export const CURRENT_LAYOUT_AUDIT_VERSION = 6;
// Primeira versão cujas contagens distinguem folha dupla girada, folha
// dupla deitada, página simples vertical e folha duvidosa.
export const MIN_DETAILED_LAYOUT_AUDIT_VERSION = 4;

function count(value) {
  return Math.max(0, Math.trunc(Number(value) || 0));
}

// Lê a primeira contagem presente (mesmo que zero) entre apelidos do
// mesmo campo; `present=false` distingue "nativo não informou" de zero,
// o que importa para não chamar de completo o que não foi confirmado.
function firstCount(obj, names) {
  if (obj && typeof obj === 'object') {
    for (const name of names) {
      if (obj[name] !== undefined && obj[name] !== null && obj[name] !== '' &&
          Number(obj[name]) >= 0) {
        return { value: count(obj[name]), present: true };
      }
    }
  }
  return { value: 0, present: false };
}

function firstBool(obj, names) {
  if (obj && typeof obj === 'object') {
    for (const name of names) {
      if (typeof obj[name] === 'boolean') return obj[name];
    }
  }
  return null;
}

// Sufixos gerados pelo app (fonte única: serviço, motor e tela usam esta
// definição, para "corrigido" não depender de qual regex cada arquivo tinha).
export const CORRECTED_PDF_SUFFIX_RE =
  /\((Páginas Separadas|Corrigido e Separado|Texto Vertical Corrigido|Corrigido por IA|Corrigido localmente|Corrigido manualmente|OCR Local|OCR IA)\)/i;

/** Livro já corrigido pelo app (vínculo do catálogo ou sufixo gerado). */
export function isCorrectedPdfBook(book) {
  if (!book) return false;
  if (book.isCorrectedVersion || book.isCorrectedBook) return true;
  if (String(book.correctedFromPath || book.corrected_from_path || '').trim()) {
    return true;
  }
  return CORRECTED_PDF_SUFFIX_RE.test(
    `${book.fileName || ''} ${book.title || ''} ${book.path || ''}`);
}

function normalizedPhraseKey(text) {
  return String(text || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Lista de textos pt-BR do nativo (strings ou objetos), sem duplicar. */
export function normalizeNativeTextList(raw, { limit = 6 } = {}) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let text = '';
    if (typeof item === 'string') {
      text = item.trim();
    } else if (item && typeof item === 'object') {
      text = String(item.message || item.detail || item.reason ||
        item.note || item.text || item.result || '').trim();
      const attempt = count(item.attempt ?? item.attemptNumber ??
        item.currentAttempt);
      if (text && attempt > 0 && !/^tentativa\s+\d+/i.test(text)) {
        text = `Tentativa ${attempt}: ${text}`;
      }
    }
    if (!text) continue;
    const key = normalizedPhraseKey(text);
    if (!key || seen.has(key)) continue;
    // Frase contida numa já aceita (ou que a contém) é a mesma informação.
    if (out.some((prev) => {
      const prevKey = normalizedPhraseKey(prev);
      return prevKey.includes(key) || key.includes(prevKey);
    })) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Motivos agrupados: o nativo relata folha a folha ("Folha 2 — metade em
// branco sem contexto", "Página 3: metade em branco sem contexto", ...).
// Repetir a mesma frase dezenas de vezes na barra, no log e no cartão era
// a parede de texto vista na tela. Aqui o motivo repetido vira UMA linha
// com a contagem e as folhas: "7 folhas (2, 3, 5, 7): metade em branco
// sem contexto". A mesma folha relatada em mais de uma lista (sheetReport
// + incompleteReasons + attemptsReport) conta uma vez só.
// ---------------------------------------------------------------------------

function cleanReasonText(raw) {
  let text = String(raw || '').trim().replace(/\s+/g, ' ');
  text = text.replace(/^(?:motivo|raz[aã]o)\s*:\s*/i, '');
  text = text.replace(/^(?:folha|p[aá]gina)\s+(?:mantida inteira|sem separar|pendente)\s*[:—–-]\s*/i, '');
  // "mantida inteira (motivo; calha=..., OCR=...)" / "dupla restante
  // mantida inteira mesmo com padrão... (motivo; métricas)": o motivo
  // é o que está entre parênteses, sem as métricas folha a folha.
  const keptMatch = text.match(
    /^(?:dupla restante\s+)?mantida inteira[^()]*\((.+)\)$/i);
  if (keptMatch) {
    text = keptMatch[1].split(';')[0].trim();
  }
  text = text.replace(/[.。]+$/, '').trim();
  return text;
}

/** Lê uma linha do nativo: { sheet, attempt, reason } (parse defensivo). */
export function parseNativeReasonLine(item) {
  if (!item) return null;
  if (typeof item === 'object') {
    const sheet = count(
      item.sheet ?? item.page ?? item.sheetNumber ?? item.pageNumber ??
      (item.pageIndex !== undefined && item.pageIndex !== null
        ? Number(item.pageIndex) + 1 : 0) ??
      (item.sheetIndex !== undefined && item.sheetIndex !== null
        ? Number(item.sheetIndex) + 1 : 0));
    const attempt = count(item.attempt ?? item.attemptNumber ??
      item.currentAttempt);
    let reason = cleanReasonText(item.reason || item.message ||
      item.detail || item.note || item.text || item.result || '');
    // Objeto pode trazer o motivo já prefixado com a folha.
    const inner = parseNativeReasonLine(reason);
    if (inner && inner.sheet > 0) {
      return {
        sheet: sheet || inner.sheet,
        attempt: attempt || inner.attempt,
        reason: inner.reason
      };
    }
    if (!reason) return null;
    return { sheet, attempt, reason };
  }
  let text = String(item).trim();
  if (!text) return null;
  let attempt = 0;
  const attemptMatch = text.match(/^tentativa\s+(\d+)\s*(?:de\s+\d+)?\s*[:—–-]\s*/i);
  if (attemptMatch) {
    attempt = count(attemptMatch[1]);
    text = text.slice(attemptMatch[0].length).trim();
  }
  // Linha já agrupada pelo nativo: "motivo: N folha(s)/pág.: 3, 5, 9
  // … (+X)" — e o nosso formato "N folhas (3, 5 e mais X): motivo".
  // As duas voltam a ser motivo + lista de folhas (idempotente).
  const nativeGrouped = text.match(
    /^(.+?):\s*(\d+)\s+folha\(s\)\/p[aá]g\.:\s*([\d,\s…]+?)(?:\s*\(\+(\d+)\))?$/i);
  if (nativeGrouped) {
    const sheets = nativeGrouped[3].split(',')
      .map((n) => count(n)).filter((n) => n > 0);
    return {
      sheet: sheets[0] || 0,
      sheets,
      groupedCount: count(nativeGrouped[2]),
      attempt,
      reason: cleanReasonText(nativeGrouped[1])
    };
  }
  const ourGrouped = text.match(
    /^(\d+)\s+folhas\s*\(([\d,\s]+?)(?:\s+e mais\s+(\d+))?\):\s*(.+)$/i);
  if (ourGrouped) {
    const sheets = ourGrouped[2].split(',')
      .map((n) => count(n)).filter((n) => n > 0);
    return {
      sheet: sheets[0] || 0,
      sheets,
      groupedCount: count(ourGrouped[1]),
      attempt,
      reason: cleanReasonText(ourGrouped[4])
    };
  }
  let sheet = 0;
  const headMatch = text.match(
    /^(?:folha|p[aá]gina|p[aá]g\.?)\s+(\d+)\s*(?:[:—–-]\s*)?(.*)$/i);
  if (headMatch) {
    sheet = count(headMatch[1]);
    text = String(headMatch[2] || '').trim();
    // "Folha 2 mantida inteira: motivo" / "Folha 2 — mantida inteira, motivo"
    text = text.replace(
      /^(?:mantida inteira|sem separar|pendente|em d[uú]vida)\s*[:—,–-]\s*/i, '');
  } else {
    const tailMatch = text.match(/\(\s*(?:folha|p[aá]gina)\s+(\d+)\s*\)\s*$/i);
    if (tailMatch) {
      sheet = count(tailMatch[1]);
      text = text.slice(0, tailMatch.index).trim();
    }
  }
  const reason = cleanReasonText(text);
  if (!reason) return null;
  return { sheet, attempt, reason };
}

function reasonGroupKey(reason) {
  // Números dentro do motivo (confiança, largura da calha) variam folha a
  // folha e não podem impedir o agrupamento do mesmo motivo.
  return normalizedPhraseKey(reason).replace(/\d+/g, '#');
}

/**
 * Linha de manchete com contagem ("restam 45 folhas duplas...", "13
 * páginas sem texto") não é motivo por folha: a contagem exibida é uma
 * só, a medida no PDF gerado. Essas linhas são descartadas do relato
 * agrupado para o número antigo/derivado não voltar pela porta dos fundos.
 */
export function isHeadlineCountReason(reason) {
  const text = String(reason || '').toLowerCase();
  if (/^(?:folha|p[aá]gina)\s+\d+/.test(text)) return false;
  return /(restam?|restantes?|ainda h[aá])\s+\d+/.test(text) ||
    /^\d+\s+restantes?\b/.test(text) ||
    /\d+\s+folha\(s\)\s+dupla/.test(text) ||
    /\d+\s+folhas?\s+duplas?\s+(?:sem separar|restantes?)/.test(text) ||
    /\d+\s+p[aá]gina\(s\)\s+(?:sem texto|em paisagem|sem camada|falharam)/.test(text) ||
    /\d+\s+p[aá]ginas?\s+(?:sem texto|em paisagem|sem camada|falharam)/.test(text) ||
    /\d+\s+defeito\(s\)/.test(text) ||
    /^sem camada de texto/.test(text) ||
    /^corre[cç][aã]o\s+(?:parcial|completa|n[aã]o conclu)/.test(text);
}

/**
 * Agrupa linhas do nativo por motivo. Devolve
 * [{ reason, sheets: [n...], occurrences, count }] ordenado por
 * contagem (maior primeiro). Folha repetida conta uma vez.
 */
export function groupNativeReasons(rawItems, { dropHeadlines = true } = {}) {
  const items = Array.isArray(rawItems) ? rawItems.slice(0, 5000) : [];
  const groups = new Map();
  for (const item of items) {
    const parsed = parseNativeReasonLine(item);
    if (!parsed || !parsed.reason) continue;
    if (dropHeadlines && parsed.sheet === 0 &&
        isHeadlineCountReason(parsed.reason)) continue;
    const key = reasonGroupKey(parsed.reason);
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = {
        reason: parsed.reason,
        sheets: [],
        sheetSet: new Set(),
        occurrences: 0,
        extraSheets: 0,
        noSheetKeys: new Set()
      };
      groups.set(key, group);
    }
    const parsedSheets = Array.isArray(parsed.sheets) && parsed.sheets.length
      ? parsed.sheets
      : (parsed.sheet > 0 ? [parsed.sheet] : []);
    if (parsedSheets.length) {
      for (const sheet of parsedSheets) {
        if (!group.sheetSet.has(sheet)) {
          group.sheetSet.add(sheet);
          group.sheets.push(sheet);
        }
      }
      // Linha agrupada pode declarar mais folhas do que lista
      // ("… (+X)"): o total declarado entra como ocorrência anônima,
      // sem inventar número de folha.
      const declared = count(parsed.groupedCount);
      if (declared > group.sheets.length) {
        group.extraSheets = Math.max(group.extraSheets,
          declared - group.sheets.length);
      }
    } else {
      // Linha genérica repetida (mesma frase em listas diferentes) é uma
      // ocorrência só; frases genéricas diferentes do mesmo motivo somam.
      const occKey = normalizedPhraseKey(parsed.reason);
      if (!group.noSheetKeys.has(occKey)) {
        group.noSheetKeys.add(occKey);
        group.occurrences += 1;
      }
    }
  }
  const out = [...groups.values()].map((g) => {
    const sheets = g.sheets.slice().sort((a, b) => a - b);
    return {
      reason: g.reason,
      sheets,
      occurrences: g.occurrences,
      extraSheets: g.extraSheets,
      count: sheets.length > 0
        ? sheets.length + g.extraSheets
        : g.occurrences
    };
  });
  out.sort((a, b) => (b.count - a.count) ||
    ((a.sheets[0] || Number.MAX_SAFE_INTEGER) -
      (b.sheets[0] || Number.MAX_SAFE_INTEGER)) ||
    a.reason.localeCompare(b.reason, 'pt-BR'));
  return out;
}

/** Uma linha agrupada: "7 folhas (2, 3, 5, 7 e mais 3): motivo". */
export function formatGroupedReason(group, { maxSheets = 8 } = {}) {
  if (!group || !group.reason) return '';
  const sheets = Array.isArray(group.sheets) ? group.sheets : [];
  if (sheets.length === 1) return `folha ${sheets[0]}: ${group.reason}`;
  if (sheets.length > 1) {
    const shown = sheets.slice(0, maxSheets);
    const total = Math.max(group.count || 0, sheets.length);
    const extra = total - shown.length;
    return `${total} folhas (${shown.join(', ')}` +
      `${extra > 0 ? ` e mais ${extra}` : ''}): ${group.reason}`;
  }
  if (group.count > 1) return `${group.reason} (${group.count} ocorrências)`;
  return group.reason;
}

/**
 * Relato agrupado curto: no máximo `maxGroups` motivos, o resto vira
 * "e mais X motivo(s) agrupado(s)" — nunca uma parede de linhas.
 */
export function formatGroupedReasons(groups, {
  maxGroups = 6,
  maxSheets = 8,
  reasonsOnly = false
} = {}) {
  const list = Array.isArray(groups) ? groups.filter((g) => g && g.reason) : [];
  if (!list.length) return '';
  const shown = list.slice(0, maxGroups);
  const parts = shown.map((g) => reasonsOnly
    ? g.reason
    : formatGroupedReason(g, { maxSheets }));
  const extra = list.length - shown.length;
  if (extra > 0) parts.push(`e mais ${extra} ${Number(extra)===1?'motivo':'motivos'} agrupado(s)`);
  return parts.join('; ');
}

/** Linhas agrupadas (para reviewReport/attemptsReport já resumidos). */
export function groupedReasonLines(rawItems, { maxGroups = 8 } = {}) {
  return groupNativeReasons(rawItems)
    .slice(0, maxGroups)
    .map((g) => formatGroupedReason(g));
}

/**
 * Nova versão pior descartada, anterior melhor mantida
 * (`keptPreviousBetter` do nativo, lido defensivamente com apelidos).
 */
export function normalizeKeptPreviousBetter(result = {}) {
  const res = result && typeof result === 'object' ? result : {};
  const flag = firstBool(res, [
    'keptPreviousBetter', 'keptPrevious', 'previousKept',
    'discardedWorse', 'discardedNewWorse', 'keptBetterPrevious',
    'previousBetterKept'
  ]);
  if (flag !== null) return flag;
  const text = String(res.result || res.outcome || '').toLowerCase();
  return /(kept_previous|previous_better|mantida_anterior|anterior_melhor)/.test(text);
}

export const KEPT_PREVIOUS_BETTER_MSG =
  'A nova versão ficou pior e foi descartada; a versão anterior, ' +
  'melhor, foi mantida. Nada foi substituído.';

/**
 * Tentativas do ciclo refazer-analisar-refazer, lidas defensivamente.
 * O relato volta AGRUPADO por motivo (folha a folha repetido vira uma
 * linha com contagem e folhas), nunca a parede de frases repetidas.
 */
export function normalizeCorrectionAttempts(result = {}) {
  const res = result && typeof result === 'object' ? result : {};
  const raw = res.attemptsReport ?? res.attemptReport ?? res.attemptsLog;
  const rawList = Array.isArray(raw) ? raw.slice(0, 5000) : [];
  let maxAttemptSeen = 0;
  for (const item of rawList) {
    const parsed = parseNativeReasonLine(item);
    if (parsed && parsed.attempt > maxAttemptSeen) {
      maxAttemptSeen = parsed.attempt;
    }
    if (item && typeof item === 'object') {
      maxAttemptSeen = Math.max(maxAttemptSeen,
        count(item.attempt ?? item.attemptNumber ?? item.currentAttempt));
    }
  }
  const attemptsReport = groupedReasonLines(rawList, { maxGroups: 6 });
  const attemptsUsed = Math.max(
    count(res.attemptsUsed ?? res.attempts ?? res.attemptCount ??
      res.currentAttempt),
    maxAttemptSeen);
  return { attemptsUsed, attemptsReport };
}

/** Resumo pt-BR das tentativas ('' quando houve uma só e sem relato). */
export function formatAttemptsSummary(attemptsUsed, attemptsReport) {
  const used = count(attemptsUsed);
  // Agrupar de novo é idempotente para linhas já agrupadas e protege
  // quem chama com a lista crua folha a folha.
  const lines = groupedReasonLines(
    Array.isArray(attemptsReport) ? attemptsReport : [], { maxGroups: 4 });
  if (used <= 1 && !lines.length) return '';
  const head = used > 1
    ? `Foram ${used} tentativas (refazer, analisar e refazer até acertar ou esgotar o ciclo)`
    : 'Relato da tentativa';
  return lines.length ? `${head}: ${lines.join('; ')}.` : `${head}.`;
}

/**
 * Exclusão da versão anterior ao gerar uma nova, lida defensivamente.
 * Falha de exclusão NÃO é defeito da versão nova: é aviso de que o
 * duplicado continua no aparelho e precisa ser mostrado como tal.
 */
export function normalizePreviousDeletion(result = {}) {
  const res = result && typeof result === 'object' ? result : {};
  const previousDeletionFailures = normalizeNativeTextList(
    res.previousDeletionFailures ?? res.deletionFailures ??
    res.previousDeleteFailures, { limit: 6 });
  const replacedPreviousCount = count(
    res.replacedPreviousCount ?? res.deletedPreviousCount ??
    res.replacedCount);
  return { replacedPreviousCount, previousDeletionFailures };
}

/** Frase pt-BR sobre o anterior excluído / que não pôde ser excluído. */
export function formatPreviousDeletionSummary(
  replacedPreviousCount, previousDeletionFailures) {
  const replaced = count(replacedPreviousCount);
  const failures = normalizeNativeTextList(previousDeletionFailures,
    { limit: 6 });
  const bits = [];
  if (replaced > 0) {
    bits.push(replaced === 1
      ? 'A versão corrigida anterior foi excluída; fica só esta versão.'
      : `${replaced} versões corrigidas anteriores foram excluídas; fica só esta versão.`);
  }
  if (failures.length) {
    const shown = failures.slice(0, 3);
    const extra = failures.length - shown.length;
    bits.push(
      'Atenção: não foi possível excluir a versão anterior, então ela ' +
      `continua no aparelho e pode aparecer duplicada: ${shown.join('; ')}` +
      `${extra > 0 ? `; e mais ${extra} ${Number(extra)===1?'falha':'falhas'} de exclusão` : ''}. ` +
      'Nada foi escondido; exclua a antiga manualmente se ela não for mais necessária.');
  }
  return bits.join(' ');
}

function appendUniqueSentence(report, sentence) {
  const base = String(report || '').trim();
  const extra = String(sentence || '').trim();
  if (!extra) return base;
  if (!base) return extra;
  const baseKey = normalizedPhraseKey(base);
  const extraKey = normalizedPhraseKey(extra);
  if (extraKey && baseKey.includes(extraKey)) return base;
  return `${base} ${extra}`;
}

const REMAINING_SPREAD_FIELDS = [
  'remainingSpreadSheets', 'remainingSpreads', 'remainingSpreadPages',
  'remainingDoublePages', 'spreadPagesRemaining', 'unseparatedSpreadSheets',
  'remainingSpreadSheetsCount'
];
const REMAINING_ROTATED_FIELDS = [
  'remainingRotatedSheets', 'remainingRotatedSpreadSheets',
  'rotatedSheetsRemaining', 'remainingRotatedPages'
];
const SEPARATED_SHEET_FIELDS = [
  'splitSourcePages', 'separatedSheets', 'separatedSpreadSheets',
  'splitSheets', 'splitSpreadSheets', 'separatedPages'
];
const TEXT_LAYER_FIELDS = [
  'textLayerPages', 'pagesWithTextLayer', 'pagesWithText', 'textPages',
  'pagesWithNativeText'
];
const PAGES_OCRED_FIELDS = ['pagesOcred', 'ocrPages', 'pagesWithOcr', 'ocredPages'];

// Normaliza o relato folha a folha do nativo (`sheetReport`), aceitando
// objetos ou textos ("Folha N — motivo" / "Página N: motivo"). Só carrega
// folha/status/motivo já saneados por quem chama (serviço JS); aqui é
// tradução pura para contagens e resumo agrupado em pt-BR.
export function normalizeSheetReport(raw) {
  if (!Array.isArray(raw)) return [];
  const entries = [];
  for (const item of raw.slice(0, 5000)) {
    if (!item) continue;
    if (typeof item === 'string') {
      const parsed = parseNativeReasonLine(item);
      if (parsed && Array.isArray(parsed.sheets) && parsed.sheets.length) {
        // Linha já agrupada pelo nativo expande para as folhas listadas
        // (+ anônimas do total declarado) para a contagem derivada e o
        // reagrupamento enxergarem as mesmas folhas uma vez só.
        for (const sheet of parsed.sheets) {
          entries.push({ sheet, status: '', reason: parsed.reason });
        }
        const extra = count(parsed.groupedCount) - parsed.sheets.length;
        for (let i = 0; i < Math.min(extra, 500); i++) {
          entries.push({ sheet: 0, status: '', reason: parsed.reason });
        }
      } else {
        entries.push({
          sheet: parsed ? parsed.sheet : 0,
          status: '',
          reason: parsed ? parsed.reason : cleanReasonText(item)
        });
      }
      continue;
    }
    if (typeof item !== 'object') continue;
    const sheet = count(
      item.sheet ?? item.page ?? item.sheetNumber ?? item.pageNumber ??
      (item.pageIndex !== undefined && item.pageIndex !== null
        ? Number(item.pageIndex) + 1 : 0) ??
      (item.sheetIndex !== undefined && item.sheetIndex !== null
        ? Number(item.sheetIndex) + 1 : 0)
    );
    const parsed = parseNativeReasonLine(
      item.reason || item.message || item.note || item.detail || '');
    entries.push({
      sheet: sheet || (parsed ? parsed.sheet : 0),
      status: String(item.status || item.action || item.result || '').toLowerCase(),
      reason: parsed ? parsed.reason : ''
    });
  }
  return entries;
}

function sheetEntryKind(entry) {
  const status = String((entry && entry.status) || '').toLowerCase();
  const reason = String((entry && entry.reason) || '').toLowerCase();
  const s = status || reason;
  // Capa/contracapa deitada mantida inteira é legítima, não pendência.
  if (/(capa|contracapa)/.test(reason) && /(mantida|sem corte)/.test(reason)) {
    return 'cover';
  }
  if (/(uncertain|doubt|duvid|dúvid)/.test(s)) return 'uncertain';
  if (/(remaining|kept|pending|restante|mantid|failed|falh|error|erro|skipped|pulad|sem separar|sem texto|sem camada)/.test(s)) {
    return 'remaining';
  }
  if (/(split|separat|corrigid|rotat|girad|ok|done|complete)/.test(s)) return 'separated';
  // Sem status: motivo de pendência conhecido conta como restante; o
  // resto não inventa pendência nem sucesso.
  if (/(metade em branco|calha|sem contexto|atravess|faixa|scanner|fatia|cortad|branco em excesso|geometria)/.test(reason)) {
    return 'remaining';
  }
  return '';
}

function uniqueSheets(entries) {
  const set = new Set();
  let anonymous = 0;
  for (const e of entries) {
    if (e.sheet > 0) set.add(e.sheet);
    else anonymous += 1;
  }
  return { sheets: [...set], total: set.size + anonymous };
}

// Resumo pt-BR do relato por folha: só folhas pendentes (restantes/em
// dúvida/com falha), AGRUPADAS por motivo com contagem e folhas — a
// mesma frase repetida folha a folha vira uma linha só.
export function summarizeSheetReport(entries, { maxGroups = 6 } = {}) {
  const list = Array.isArray(entries) && entries.length &&
      typeof entries[0] === 'object' && 'kind' in entries[0]
    ? entries
    : (Array.isArray(entries) && entries.length &&
        typeof entries[0] === 'object' && ('sheet' in entries[0] || 'status' in entries[0])
      ? entries
      : normalizeSheetReport(entries));
  const pending = list.filter((e) => {
    const kind = sheetEntryKind(e);
    return kind === 'remaining' || kind === 'uncertain';
  });
  if (!pending.length) return '';
  const grouped = formatGroupedReasons(
    groupNativeReasons(pending.map((e) => ({
      sheet: e.sheet,
      reason: e.reason || 'folha mantida inteira sem motivo detalhado'
    }))),
    { maxGroups });
  return grouped ? `Motivos agrupados: ${grouped}.` : '';
}

const LANDSCAPE_FIELDS = [
  'remainingLandscapePages', 'landscapePagesRemaining',
  'remainingLandscape', 'landscapeRemainingPages'
];
const PAGES_WITHOUT_TEXT_FIELDS = [
  'pagesWithoutText', 'pagesWithoutTextLayer', 'withoutTextPages',
  'pagesMissingText'
];
const OUTPUT_PAGES_FIELDS = [
  'outputPages', 'pagesOut', 'generatedPages', 'pages', 'pageCount'
];
const ORIGINAL_PAGES_FIELDS = [
  'originalPages', 'sourcePages', 'inputPages', 'originalPageCount'
];

function capAt(value, ceiling) {
  const v = count(value);
  return ceiling > 0 ? Math.min(v, ceiling) : v;
}

// Monta as três superfícies a partir de UM estado de contagens:
// - report (log expandido): resultado + contagens + motivos agrupados
//   + tentativas + exclusão do anterior;
// - shortReport (barra/toast): uma linha de resultado;
// - noteReport (cartão): pendência + motivos agrupados curtos +
//   próximo passo, sem copiar barra nem log.
// O número de cada pendência é o mesmo nas três (e nos selos/filas,
// que leem os mesmos campos do resumo).
function buildCorrectionReports(state) {
  const {
    created, complete, partial, keptPreviousBetter,
    remainingSpreadSheets, remainingRotatedSheets, uncertainSpreadPages,
    remainingLandscapePages, pagesWithoutText, textLayerPages,
    pagesOcred, failedPages, separatedSheets, originalPages, outputPages,
    needsStage3, missingTextLayer, unconfirmedTextLayer,
    unconfirmedSpreads, nativeComplete, nativePartial,
    groupedReasons, attemptsUsed, attemptsReport,
    replacedPreviousCount, previousDeletionFailures, manualEligible
  } = state;

  const headlines = [];
  if (created && remainingSpreadSheets > 0) {
    const subsets = [];
    if (remainingRotatedSheets > 0) {
      subsets.push(remainingRotatedSheets >= remainingSpreadSheets
        ? 'todas ainda giradas na vertical'
        : `${remainingRotatedSheets} ainda girada(s) na vertical`);
    }
    if (uncertainSpreadPages > 0) {
      subsets.push(uncertainSpreadPages >= remainingSpreadSheets
        ? 'todas em dúvida, mantidas inteiras sem cortar'
        : `${uncertainSpreadPages} em dúvida, mantida(s) inteira(s) sem cortar`);
    }
    headlines.push(
      `restam ${remainingSpreadSheets} ${Number(remainingSpreadSheets)===1?'folha':'folhas'} dupla(s) sem separar` +
      (subsets.length ? ` (${subsets.join('; ')})` : ''));
  } else if (created && uncertainSpreadPages > 0) {
    // Dúvida sem dupla confirmada restante não vira "restam duplas":
    // o pendente é a dúvida, nomeada como dúvida.
    headlines.push(
      `${uncertainSpreadPages} ${Number(uncertainSpreadPages)===1?'folha':'folhas'} em dúvida mantida(s) inteira(s), sem cortar`);
  }
  if (created && missingTextLayer) {
    const without = pagesWithoutText !== null && pagesWithoutText > 0
      ? pagesWithoutText
      : outputPages;
    headlines.push(
      'a saída ficou sem camada de texto' +
      (without > 0 ? ` (${without} ${Number(without)===1?'página':'páginas'} sem texto)` : '') +
      ' — etapa 3 (OCR local) pendente');
  } else if (created && pagesWithoutText !== null && pagesWithoutText > 0 &&
      (needsStage3 || !complete)) {
    headlines.push(
      `${pagesWithoutText} ${Number(pagesWithoutText)===1?'página':'páginas'} ainda sem camada de texto` +
      ' — etapa 3 (OCR local) pendente');
  } else if (created && needsStage3) {
    headlines.push(
      'falta a etapa 3 (OCR local): livro escaneado sem texto, e a ' +
      'separação sozinha não cria camada de texto');
  } else if (created && unconfirmedTextLayer) {
    headlines.push(
      'a correção não confirmou camada de texto na saída: reverifique ' +
      'a etapa 3 antes de considerar o livro pronto');
  }
  if (created && failedPages > 0 &&
      (pagesWithoutText === null || failedPages < pagesWithoutText)) {
    headlines.push(`${failedPages} ${Number(failedPages)===1?'página':'páginas'} falharam na leitura/OCR`);
  }
  if (created && unconfirmedSpreads) {
    headlines.push(
      'a separação não confirmou quantas folhas duplas foram separadas: ' +
      'reverifique as etapas 1-2 no PDF gerado');
  }
  if (created && !headlines.length && nativePartial) {
    headlines.push('o motor local marcou o resultado como parcial');
  }
  if (created && !headlines.length && nativeComplete === false) {
    headlines.push('o motor local não confirmou a correção como completa');
  }

  // Motivos agrupados cuja soma de folhas passaria da contagem medida
  // do PDF gerado não exibem contagem/lista de folhas (seria somar
  // relato com medição): ficam só os motivos, uma vez cada.
  const groupedSheetTotal = (groupedReasons || [])
    .reduce((sum, g) => sum + (g.sheets ? g.sheets.length : 0), 0);
  const motivosExceedMeasured = remainingSpreadSheets > 0 &&
    groupedSheetTotal > remainingSpreadSheets;
  const motivosReport = formatGroupedReasons(groupedReasons, {
    maxGroups: 6, maxSheets: 8, reasonsOnly: motivosExceedMeasured
  });
  const motivosNote = formatGroupedReasons(groupedReasons, {
    maxGroups: 3, maxSheets: 6, reasonsOnly: motivosExceedMeasured
  });
  const sheetReportSummary = motivosReport
    ? `Motivos agrupados: ${motivosReport}.`
    : '';

  const countsBits = [];
  if (originalPages > 0 && outputPages > 0) {
    countsBits.push(`${originalPages} ${Number(originalPages)===1?'folha':'folhas'} de origem → ${outputPages} ${Number(outputPages)===1?'página':'páginas'} gerada(s)`);
  } else if (outputPages > 0) {
    countsBits.push(`${outputPages} ${Number(outputPages)===1?'página':'páginas'} gerada(s)`);
  }
  if (separatedSheets !== null && separatedSheets !== undefined) {
    countsBits.push(`${separatedSheets} ${Number(separatedSheets)===1?'folha':'folhas'} dupla(s) separada(s)`);
  }
  if (remainingLandscapePages !== null &&
      remainingLandscapePages !== undefined && remainingLandscapePages > 0) {
    countsBits.push(`${remainingLandscapePages} ${Number(remainingLandscapePages)===1?'página':'páginas'} em paisagem na saída`);
  }
  if (textLayerPages !== null && textLayerPages !== undefined) {
    countsBits.push(`${textLayerPages} ${Number(textLayerPages)===1?'página':'páginas'} com camada de texto`);
  }
  if (pagesOcred !== null && pagesOcred !== undefined && pagesOcred > 0) {
    countsBits.push(`${pagesOcred} ${Number(pagesOcred)===1?'página':'páginas'} com OCR local`);
  }
  if (pagesWithoutText !== null && pagesWithoutText !== undefined &&
      pagesWithoutText > 0 && !missingTextLayer) {
    countsBits.push(`${pagesWithoutText} ${Number(pagesWithoutText)===1?'página':'páginas'} sem texto`);
  }

  const attemptsSummary = formatAttemptsSummary(attemptsUsed, attemptsReport);
  const previousDeletionSummary = keptPreviousBetter
    ? ''
    : formatPreviousDeletionSummary(
      replacedPreviousCount, previousDeletionFailures);
  const attemptsBit = attemptsUsed > 1 ? ` em ${attemptsUsed} tentativas` : '';
  const deletionBit = keptPreviousBetter
    ? ''
    : (previousDeletionFailures && previousDeletionFailures.length
      ? ' A versão anterior não pôde ser excluída e continua no aparelho (pode aparecer duplicada).'
      : (replacedPreviousCount > 0
        ? ' A versão anterior foi excluída; fica só esta.'
        : ''));
  const nextStep = (needsStage3 || missingTextLayer || unconfirmedTextLayer)
    ? 'Rode a correção local (etapas 1 a 3) para fazer o OCR'
    : 'Rode a correção local de novo';
  const manualBit = manualEligible
    ? ' ou use Editar manualmente nas folhas pendentes'
    : '';

  let report;
  let shortReport;
  let noteReport;
  let logHeadline;
  if (keptPreviousBetter) {
    const pendency = headlines.length
      ? ` Pendência da versão mantida: ${headlines.join('; ')}.`
      : (complete
        ? ' A versão mantida está completa nas etapas 1 a 3.'
        : ' Confira a versão mantida no revisor antes de considerar o livro pronto.');
    report = KEPT_PREVIOUS_BETTER_MSG + pendency +
      (countsBits.length ? ` Contagens da versão mantida: ${countsBits.join(', ')}.` : '') +
      (motivosReport ? ` Motivos agrupados: ${motivosReport}.` : '');
    shortReport = 'Nova versão pior descartada; a versão anterior, ' +
      `melhor, foi mantida${attemptsBit}.` +
      (headlines.length ? ` Pendência: ${headlines[0]}.` : '');
    noteReport = 'Versão anterior melhor mantida (a nova, pior, foi ' +
      'descartada; nada foi substituído).' +
      (headlines.length ? ` Pendente: ${headlines.join('; ')}.` : '') +
      (motivosNote ? ` Motivos agrupados: ${motivosNote}.` : '') +
      (headlines.length ? ` ${nextStep}${manualBit}.` : '');
    logHeadline = 'Versão anterior melhor mantida (nova pior descartada)' +
      (headlines.length ? ` — ${headlines[0]}` : '');
  } else if (!created) {
    report = 'Correção não concluída: nenhum PDF novo foi entregue como ' +
      'pronto, a versão anterior (se houver) e o original continuam ' +
      'visíveis. Tente de novo; se repetir, use Editar manualmente.';
    shortReport = 'Correção não concluída: nenhum PDF novo foi ' +
      'entregue; o anterior e o original continuam visíveis.';
    noteReport = 'Última tentativa não gerou PDF novo; nada foi ' +
      'substituído. Tente de novo; se repetir, use Editar manualmente.';
    logHeadline = 'Não concluída — nenhum PDF novo entregue';
  } else if (complete) {
    report = 'Correção completa' +
      (countsBits.length ? `: ${countsBits.join(', ')}` : '') +
      '. Nenhuma folha dupla restante ou em dúvida e camada de texto ' +
      'presente; o livro passou nas etapas 1 a 3.';
    shortReport = `Correção completa${attemptsBit}: o livro passou ` +
      `nas etapas 1 a 3.${deletionBit}`;
    noteReport = 'Última correção completa' +
      (countsBits.length ? ` (${countsBits.join(', ')})` : '') + '.';
    logHeadline = 'Completa — etapas 1 a 3' +
      (outputPages > 0 ? ` (${outputPages} ${Number(outputPages)===1?'página':'páginas'} gerada(s))` : '');
  } else {
    report = 'Correção parcial — o livro ainda não está pronto' +
      (countsBits.length ? ` (${countsBits.join(', ')})` : '') +
      `: ${headlines.join('; ') || 'ainda há pendência'}.` +
      (motivosReport ? ` Motivos agrupados: ${motivosReport}.` : '') +
      ' O PDF gerado foi salvo, mas o original continua visível e o ' +
      `livro não entra em Já Prontos. ${nextStep}${manualBit}.`;
    shortReport = `Correção parcial${attemptsBit}: ` +
      `${headlines[0] || 'ainda há pendência'}; o original continua ` +
      `visível.${deletionBit}`;
    noteReport = `Pendente nesta correção: ${headlines.join('; ') || 'ainda há pendência'}.` +
      (motivosNote ? ` Motivos agrupados: ${motivosNote}.` : '') +
      ` ${nextStep}${manualBit}.`;
    logHeadline = 'Parcial' +
      (originalPages > 0 && outputPages > 0
        ? ` (${originalPages} ${Number(originalPages)===1?'folha':'folhas'} → ${outputPages} ${Number(outputPages)===1?'página':'páginas'})`
        : '') +
      (headlines.length ? ` — ${headlines[0]}` : '');
  }
  // Tentativas e exclusão do anterior são detalhe do log; no cartão só
  // o aviso de duplicado (que muda o que o usuário vê na lista).
  report = appendUniqueSentence(report, attemptsSummary);
  report = appendUniqueSentence(report, previousDeletionSummary);
  if (!keptPreviousBetter && previousDeletionFailures &&
      previousDeletionFailures.length && created) {
    noteReport = appendUniqueSentence(noteReport,
      'A versão anterior não pôde ser excluída e continua no aparelho ' +
      '(pode aparecer duplicada).');
  }

  return {
    reasons: headlines,
    groupedReasons: groupedReasons || [],
    motivosReport,
    sheetReportSummary,
    attemptsSummary,
    previousDeletionSummary,
    report,
    shortReport,
    noteReport,
    logHeadline
  };
}

/**
 * Traduz o retorno de separador/correção local/manual num veredito
 * completo × parcial com relato pt-BR. `context` diz o que era esperado:
 * { operation: 'separator'|'local'|'manual', needsOcr, ocrStatus,
 *   expectedSpreadSheets, expectedRotatedSheets }.
 *
 * CONTAGEM ÚNICA (casos Monarquia/Resenha): o número exibido vem da
 * medição do PDF GERADO feita pelo nativo (remainingSpreadSheets,
 * remainingLandscapePages, textLayerPages, pagesWithoutText, pages).
 * Esperado da auditoria, relato folha a folha e reverificação são
 * estimativas da MESMA quantidade: nunca somam entre si nem com o
 * medido ("45 + 11 + 13"). Derivado só entra quando o nativo não
 * mediu (campo ausente ou -1), e toda contagem tem teto no total de
 * folhas/páginas. Zero medido é medição: saída com 0 página em
 * paisagem e 0 girada não tem "restam 8 duplas" — se o pendente é
 * OCR, a mensagem diz OCR.
 */
export function summarizePdfCorrectionResult(res = {}, context = {}) {
  const result = res && typeof res === 'object' ? res : {};
  const operation = String(context.operation || 'local');
  const keptPreviousBetter = normalizeKeptPreviousBetter(result);
  // Arquivo gerado é fato, mesmo se um caminho do nativo esquecer o campo
  // `created`. Versão anterior melhor mantida também é arquivo válido
  // entregue — nunca "não concluída" nem substituída pela pior.
  const outputPath = String(result.outputPath || result.newPath ||
    result.keptPath || result.previousPath ||
    (result.registeredBook && result.registeredBook.path) || '').trim();
  const created = Boolean(result.created || outputPath ||
    keptPreviousBetter ||
    (result.ok && String(result.fileName || '').trim()));
  const { attemptsUsed, attemptsReport } = normalizeCorrectionAttempts(result);
  const deletion = normalizePreviousDeletion(result);
  let { replacedPreviousCount, previousDeletionFailures } = deletion;
  if (keptPreviousBetter) {
    // Anterior mantida não foi excluída nem substituída.
    replacedPreviousCount = 0;
    previousDeletionFailures = [];
  }
  const ocrStatus = String(context.ocrStatus || result.ocrStatus || '');
  const needsOcr = Boolean(context.needsOcr) ||
    ocrStatus === 'needs_ocr' || ocrStatus === 'needs_local' ||
    ocrStatus === 'needs_ai';
  const textExpected = needsOcr || ocrStatus === 'digital' ||
    ocrStatus === 'ocr_cached';
  const expectedSpreadSheets = count(context.expectedSpreadSheets);
  const expectedRotatedSheets = count(context.expectedRotatedSheets);

  // Detalhe folha a folha (quando o nativo o manda) alimenta o
  // agrupamento com o motivo real; o sheetReport já agrupado é a
  // reserva. Nunca os dois somados: é o mesmo relato em dois formatos.
  const sheetReport = [
    ...normalizeSheetReport(
      Array.isArray(result.sheetReportDetail) && result.sheetReportDetail.length
        ? result.sheetReportDetail
        : result.sheetReport),
    ...normalizeSheetReport(
      Array.isArray(result.ocrFailureReportDetail) &&
        result.ocrFailureReportDetail.length
        ? result.ocrFailureReportDetail
        : result.ocrFailureReport)
  ];
  const rawIncomplete = Array.isArray(result.incompleteReasons)
    ? result.incompleteReasons.slice(0, 5000) : [];

  const outputPagesField = firstCount(result, OUTPUT_PAGES_FIELDS);
  const originalPagesField = firstCount(result, ORIGINAL_PAGES_FIELDS);
  const outputPages = outputPagesField.present ? outputPagesField.value : 0;
  const originalPages = originalPagesField.present ? originalPagesField.value : 0;
  // Teto físico: folha restante não passa das folhas de origem nem das
  // páginas geradas; página sem texto não passa das geradas.
  const sheetCeiling = [originalPages, outputPages]
    .filter((n) => n > 0)
    .reduce((min, n) => (min === 0 ? n : Math.min(min, n)), 0);
  const pageCeiling = outputPages;

  const landscapeField = firstCount(result, LANDSCAPE_FIELDS);
  const remainingLandscapePages = landscapeField.present
    ? capAt(landscapeField.value, pageCeiling || sheetCeiling)
    : null;
  const rotatedField = firstCount(result, REMAINING_ROTATED_FIELDS);
  const rotatedMeasured = rotatedField.present
    ? capAt(rotatedField.value, sheetCeiling) : null;
  const remainingField = firstCount(result, REMAINING_SPREAD_FIELDS);
  const remainingMeasured = remainingField.present
    ? capAt(remainingField.value, sheetCeiling) : null;
  const uncertainField = firstCount(result, [
    'uncertainSpreadPages', 'uncertainSpreadPagesCount', 'uncertainSheets'
  ]);
  const separatedField = firstCount(result, SEPARATED_SHEET_FIELDS);

  const pendingEntries = sheetReport.filter((e) => {
    const kind = sheetEntryKind(e);
    return kind === 'remaining' || kind === 'uncertain';
  });
  const sheetPending = uniqueSheets(pendingEntries);
  const sheetUncertain = uniqueSheets(
    sheetReport.filter((e) => sheetEntryKind(e) === 'uncertain'));
  const sheetRotated = uniqueSheets(pendingEntries.filter((e) =>
    /(girad|rotat|vertical)/.test(
      `${e.status || ''} ${String(e.reason || '').toLowerCase()}`)));
  const sheetSeparated = uniqueSheets(
    sheetReport.filter((e) => sheetEntryKind(e) === 'separated'));
  const separatedSheets = separatedField.present
    ? capAt(separatedField.value, originalPages || sheetCeiling)
    : (sheetSeparated.total > 0 ? capAt(sheetSeparated.total, sheetCeiling) : null);

  // --- Folhas duplas restantes: uma fonte, nesta prioridade. ---
  let remainingSpreadSheets;
  if (remainingLandscapePages !== null && rotatedMeasured !== null) {
    // Geometria do gerado: dupla restante deitada é paisagem; girada é
    // retrato. São subconjuntos disjuntos medidos na saída.
    remainingSpreadSheets = capAt(
      remainingLandscapePages + rotatedMeasured, sheetCeiling);
  } else if (remainingMeasured !== null) {
    remainingSpreadSheets = remainingMeasured;
    if (remainingLandscapePages !== null) {
      // Paisagem real na saída é piso da contagem (13 paisagens não
      // viram "11 restantes"), sem somar as duas medições.
      remainingSpreadSheets = Math.max(
        remainingSpreadSheets, remainingLandscapePages);
      if (expectedRotatedSheets === 0 && rotatedMeasured === null) {
        // Sem folha girada esperada/medida, dupla restante seria
        // paisagem: 0 paisagem = 0 dupla restante (caso Resenha).
        remainingSpreadSheets = Math.min(
          remainingSpreadSheets, remainingLandscapePages);
      }
    }
  } else if (remainingLandscapePages !== null) {
    remainingSpreadSheets = capAt(
      remainingLandscapePages + (rotatedMeasured || 0), sheetCeiling);
  } else if (sheetReport.length > 0) {
    remainingSpreadSheets = capAt(sheetPending.total, sheetCeiling);
  } else if (separatedSheets !== null &&
      expectedSpreadSheets > separatedSheets) {
    // Último recurso derivado: esperado da auditoria menos separado.
    // Só sem nenhuma medição do gerado — nunca somado a ela.
    remainingSpreadSheets = capAt(
      expectedSpreadSheets - separatedSheets, sheetCeiling);
  } else {
    remainingSpreadSheets = 0;
  }
  remainingSpreadSheets = capAt(remainingSpreadSheets, sheetCeiling);

  const remainingRotatedSheets = remainingSpreadSheets === 0
    ? 0
    : Math.min(remainingSpreadSheets,
      rotatedMeasured !== null
        ? rotatedMeasured
        : capAt(sheetRotated.total, sheetCeiling));
  const uncertainRaw = uncertainField.present
    ? capAt(uncertainField.value, sheetCeiling)
    : capAt(sheetUncertain.total, sheetCeiling);
  // Dúvida é subconjunto das restantes quando há restantes; sem
  // restante confirmado, a dúvida continua nomeada como dúvida.
  const uncertainSpreadPages = remainingSpreadSheets > 0
    ? Math.min(uncertainRaw, remainingSpreadSheets)
    : uncertainRaw;

  // --- Texto/OCR: idem, uma fonte com teto nas páginas geradas. ---
  const textLayerField = firstCount(result, TEXT_LAYER_FIELDS);
  let textLayerPages = textLayerField.present
    ? capAt(textLayerField.value, pageCeiling) : null;
  const pagesWithoutField = firstCount(result, PAGES_WITHOUT_TEXT_FIELDS);
  let pagesWithoutText = pagesWithoutField.present
    ? capAt(pagesWithoutField.value, pageCeiling) : null;
  if (textLayerPages !== null && pagesWithoutText !== null &&
      pageCeiling > 0 && textLayerPages + pagesWithoutText > pageCeiling) {
    // Medições contraditórias não somam além do livro: sem texto é o
    // complemento das páginas com camada.
    pagesWithoutText = Math.max(0, pageCeiling - textLayerPages);
  }
  if (textLayerPages === null && pagesWithoutText !== null && pageCeiling > 0) {
    textLayerPages = Math.max(0, pageCeiling - pagesWithoutText);
  }
  if (pagesWithoutText === null && textLayerPages !== null && pageCeiling > 0 &&
      (needsOcr || textLayerPages === 0)) {
    pagesWithoutText = Math.max(0, pageCeiling - textLayerPages);
  }
  // Página em branco legítima não tem texto nem precisa de OCR: a
  // pendência da etapa 3 é página COM conteúdo sem camada de texto.
  const blankPages = capAt(
    firstCount(result, ['blankPages', 'blankPageCount']).value, pageCeiling);
  if (pagesWithoutText !== null && blankPages > 0) {
    pagesWithoutText = Math.max(0, pagesWithoutText - blankPages);
  }
  const pagesOcredField = firstCount(result, PAGES_OCRED_FIELDS);
  const pagesOcred = pagesOcredField.present
    ? capAt(pagesOcredField.value, pageCeiling) : null;
  const failedPages = capAt(
    firstCount(result, ['failedPages', 'failedPageCount']).value,
    pageCeiling || sheetCeiling);
  const nativeComplete = firstBool(result, [
    'complete', 'isComplete', 'correctionComplete', 'completed'
  ]);
  const nativePartial = firstBool(result, ['partial', 'isPartial']) === true ||
    String(result.result || '').toLowerCase() === 'partial';

  const missingTextLayer = Boolean(created && textExpected &&
    (textLayerPages === 0 ||
      (pagesWithoutText !== null && pageCeiling > 0 &&
        pagesWithoutText >= pageCeiling)));
  const doesOcr = operation === 'local' || operation === 'manual-ocr';
  const needsStage3 = Boolean(created && needsOcr &&
    (missingTextLayer ||
      (pagesWithoutText !== null && pagesWithoutText > 0) ||
      pagesOcred === 0 ||
      (!doesOcr && !(textLayerPages !== null && textLayerPages > 0 &&
        (pagesWithoutText === null || pagesWithoutText === 0)))));
  const unconfirmedTextLayer = Boolean(created && needsOcr &&
    doesOcr && textLayerPages === null && pagesOcred === null &&
    pagesWithoutText === null);
  const unconfirmedSpreads = Boolean(created && expectedSpreadSheets > 0 &&
    separatedSheets === null && remainingMeasured === null &&
    remainingLandscapePages === null && sheetReport.length === 0 &&
    nativeComplete === null && operation === 'separator');

  // --- Motivos agrupados (sheetReport + incompleteReasons). ---
  const motivoItems = pendingEntries.map((e) => ({
    sheet: e.sheet,
    reason: e.reason || 'folha mantida inteira sem motivo detalhado'
  }));
  const incompleteReasons = [];
  for (const rawReason of rawIncomplete) {
    const parsed = parseNativeReasonLine(rawReason);
    if (!parsed || !parsed.reason) continue;
    const lower = parsed.reason.toLowerCase();
    // Exclusão do anterior não é defeito desta versão (ver abaixo).
    const aboutPreviousDeletion =
      /(exclu|apag|remov)/.test(lower) &&
      /(anterior|antiga|duplicad)/.test(lower);
    if (aboutPreviousDeletion && !keptPreviousBetter) {
      if (/(não|nao|falh|erro|imposs)/.test(lower)) {
        if (!previousDeletionFailures.some((f) =>
          normalizedPhraseKey(f) === normalizedPhraseKey(parsed.reason))) {
          previousDeletionFailures = normalizeNativeTextList(
            [...previousDeletionFailures, parsed.reason], { limit: 6 });
        }
      } else if (replacedPreviousCount === 0) {
        replacedPreviousCount = 1;
      }
      continue;
    }
    if (aboutPreviousDeletion) continue;
    // Manchete com contagem antiga/derivada não volta ao relato.
    if (parsed.sheet === 0 && isHeadlineCountReason(parsed.reason)) continue;
    incompleteReasons.push(parsed.reason);
    motivoItems.push({ sheet: parsed.sheet, reason: parsed.reason });
  }
  let groupedReasons = groupNativeReasons(motivoItems);
  if (remainingSpreadSheets === 0 && remainingLandscapePages === 0) {
    // Saída sem paisagem e sem dupla restante: motivo de dupla de uma
    // tentativa anterior não descreve o PDF gerado (pendente é OCR).
    groupedReasons = groupedReasons.filter((g) =>
      !/(dupla|calha|metade em branco|sem separar|paisagem)/i.test(g.reason));
  }
  if (!needsStage3 && !missingTextLayer &&
      (pagesWithoutText === null || pagesWithoutText === 0) &&
      textLayerPages !== null && textLayerPages > 0) {
    groupedReasons = groupedReasons.filter((g) =>
      !/(sem texto|sem camada|ocr)/i.test(g.reason));
  }

  const hasPendency = Boolean(created && (
    remainingSpreadSheets > 0 || uncertainSpreadPages > 0 ||
    missingTextLayer || needsStage3 || unconfirmedTextLayer ||
    failedPages > 0 || unconfirmedSpreads));
  const partial = Boolean(created && (hasPendency || nativePartial ||
    (nativeComplete === false && !keptPreviousBetter) ||
    (keptPreviousBetter && nativeComplete === false && hasPendency)));
  const complete = Boolean(created && !partial && !hasPendency &&
    nativeComplete !== false &&
    (!keptPreviousBetter || nativeComplete === true));
  const manualEligible = Boolean(
    result.manualEligible ||
    (partial && (remainingSpreadSheets > 0 || uncertainSpreadPages > 0 ||
      missingTextLayer || unconfirmedTextLayer || failedPages > 0)) ||
    (keptPreviousBetter && hasPendency)
  );

  const built = buildCorrectionReports({
    created, complete, partial, keptPreviousBetter,
    remainingSpreadSheets, remainingRotatedSheets, uncertainSpreadPages,
    remainingLandscapePages, pagesWithoutText, textLayerPages,
    pagesOcred, failedPages, separatedSheets, originalPages, outputPages,
    needsStage3, missingTextLayer, unconfirmedTextLayer,
    unconfirmedSpreads, nativeComplete, nativePartial,
    groupedReasons, attemptsUsed, attemptsReport,
    replacedPreviousCount, previousDeletionFailures, manualEligible
  });

  return {
    created,
    complete,
    partial,
    keptPreviousBetter,
    nativeComplete,
    operation,
    needsOcr,
    needsStage3,
    missingTextLayer,
    unconfirmedTextLayer,
    unconfirmedSpreads,
    remainingSpreadSheets,
    remainingRotatedSheets,
    remainingLandscapePages,
    pagesWithoutText,
    blankPages,
    incompleteReasons,
    uncertainSpreadPages,
    separatedSheets,
    outputPages,
    pages: outputPages,
    originalPages,
    textLayerPages,
    pagesOcred,
    failedPages,
    manualEligible,
    sheetReport,
    groupedReasons: built.groupedReasons,
    sheetReportSummary: built.sheetReportSummary,
    attemptsUsed,
    attemptsReport,
    attemptsSummary: built.attemptsSummary,
    replacedPreviousCount,
    previousDeletionFailures,
    previousDeletionSummary: built.previousDeletionSummary,
    outputPath,
    reasons: built.reasons,
    report: built.report,
    shortReport: built.shortReport,
    noteReport: built.noteReport,
    logHeadline: built.logHeadline
  };
}

/**
 * Reauditoria do PDF gerado: é outra medição da MESMA saída, não uma
 * pendência a somar ("11 restantes; reverificação encontrou 13" vira
 * um número só: 13). Se a reverificação medir mais pendência que o
 * retorno da correção, o veredito cai para parcial e as três
 * superfícies são remontadas com o número único; se medir menos ou
 * igual, nada muda. Auditoria sem pendência não promove parcial a
 * completo sozinha.
 */
export function mergeOutputAuditIntoSummary(summary, outputAudit, context = {}) {
  if (!summary || !summary.created || !outputAudit ||
      typeof outputAudit !== 'object') {
    return summary;
  }
  const cls = classifyPdfAudit({}, outputAudit);
  const auditPages = count(outputAudit.pageCount) ||
    count(outputAudit.pages) || summary.outputPages || 0;
  const auditLandscapeField = firstCount(outputAudit, LANDSCAPE_FIELDS);
  const auditLandscape = auditLandscapeField.present
    ? capAt(auditLandscapeField.value, auditPages) : null;
  const auditRemaining = capAt(Math.max(
    cls.spreadPagesCount || 0,
    cls.remainingSpreadSheets || 0,
    auditLandscape || 0), auditPages || summary.outputPages || 0);
  const remaining = Math.max(summary.remainingSpreadSheets || 0, auditRemaining);
  const uncertain = Math.max(
    summary.uncertainSpreadPages || 0,
    capAt(cls.uncertainSpreadPagesCount || 0, auditPages));
  const failedPages = Math.max(
    summary.failedPages || 0, capAt(cls.failedPages || 0, auditPages));
  const auditTextField = firstCount(outputAudit, TEXT_LAYER_FIELDS);
  const auditWithoutField = firstCount(outputAudit, PAGES_WITHOUT_TEXT_FIELDS);
  let textLayerPages = summary.textLayerPages;
  let pagesWithoutText = summary.pagesWithoutText;
  if (auditTextField.present && auditWithoutField.present) {
    // Par medido na reverificação anda junto: texto e sem-texto da
    // mesma saída, sem misturar com o par do retorno da correção.
    textLayerPages = capAt(auditTextField.value, auditPages);
    pagesWithoutText = Math.min(
      capAt(auditWithoutField.value, auditPages),
      auditPages > 0
        ? Math.max(0, auditPages - textLayerPages)
        : capAt(auditWithoutField.value, auditPages));
  } else if (auditTextField.present) {
    const auditText = capAt(auditTextField.value, auditPages);
    // Medição da saída vence ausência; zero medido na saída é fato.
    if (textLayerPages === null || textLayerPages === undefined ||
        auditText === 0) {
      textLayerPages = auditText;
      if (auditPages > 0 && summary.needsOcr) {
        pagesWithoutText = Math.max(0, auditPages - textLayerPages);
      }
    }
  } else if (auditWithoutField.present) {
    const auditWithout = capAt(auditWithoutField.value, auditPages);
    if (pagesWithoutText === null || pagesWithoutText === undefined) {
      pagesWithoutText = auditWithout;
    } else if (textLayerPages !== null && textLayerPages !== undefined &&
        auditPages > 0) {
      pagesWithoutText = Math.min(
        Math.max(pagesWithoutText, auditWithout),
        Math.max(0, auditPages - textLayerPages));
    }
  }
  const outputNeedsText = Boolean(cls.needsLocalText || cls.missingTextLayer ||
    textLayerPages === 0 ||
    (pagesWithoutText !== null && pagesWithoutText !== undefined &&
      pagesWithoutText > 0 && summary.needsOcr));
  const needsStage3 = Boolean(summary.needsStage3 || outputNeedsText);
  const missingTextLayer = Boolean(summary.missingTextLayer ||
    cls.missingTextLayer || textLayerPages === 0);

  const changed =
    remaining !== (summary.remainingSpreadSheets || 0) ||
    uncertain !== (summary.uncertainSpreadPages || 0) ||
    failedPages !== (summary.failedPages || 0) ||
    textLayerPages !== summary.textLayerPages ||
    pagesWithoutText !== summary.pagesWithoutText ||
    needsStage3 !== Boolean(summary.needsStage3) ||
    missingTextLayer !== Boolean(summary.missingTextLayer);
  if (!changed) return summary;

  const remainingRotatedSheets = Math.min(remaining,
    Math.max(summary.remainingRotatedSheets || 0,
      capAt(cls.rotatedSpreadPagesCount || 0, auditPages)));
  const uncertainSpreadPages = remaining > 0
    ? Math.min(uncertain, remaining) : uncertain;
  const remainingLandscapePages = auditLandscape !== null
    ? Math.max(summary.remainingLandscapePages || 0, auditLandscape)
    : summary.remainingLandscapePages;
  const partial = Boolean(remaining > 0 || uncertainSpreadPages > 0 ||
    needsStage3 || missingTextLayer || failedPages > 0 || summary.partial);
  const manualEligible = Boolean(summary.manualEligible || remaining > 0 ||
    uncertainSpreadPages > 0 || missingTextLayer || failedPages > 0);
  const built = buildCorrectionReports({
    created: true,
    complete: false,
    partial,
    keptPreviousBetter: Boolean(summary.keptPreviousBetter),
    remainingSpreadSheets: remaining,
    remainingRotatedSheets,
    uncertainSpreadPages,
    remainingLandscapePages,
    pagesWithoutText,
    textLayerPages,
    pagesOcred: summary.pagesOcred,
    failedPages,
    separatedSheets: summary.separatedSheets,
    originalPages: summary.originalPages || 0,
    outputPages: summary.outputPages || auditPages,
    needsStage3,
    missingTextLayer,
    unconfirmedTextLayer: Boolean(summary.unconfirmedTextLayer &&
      textLayerPages === null),
    unconfirmedSpreads: false,
    nativeComplete: summary.nativeComplete,
    nativePartial: partial,
    groupedReasons: summary.groupedReasons || [],
    attemptsUsed: summary.attemptsUsed || 0,
    attemptsReport: summary.attemptsReport || [],
    replacedPreviousCount: summary.replacedPreviousCount || 0,
    previousDeletionFailures: summary.previousDeletionFailures || [],
    manualEligible
  });
  return {
    ...summary,
    complete: false,
    partial,
    remainingSpreadSheets: remaining,
    remainingRotatedSheets,
    remainingLandscapePages,
    uncertainSpreadPages,
    failedPages,
    needsStage3,
    missingTextLayer,
    textLayerPages,
    pagesWithoutText,
    manualEligible,
    reasons: built.reasons,
    groupedReasons: built.groupedReasons,
    sheetReportSummary: built.sheetReportSummary,
    attemptsSummary: built.attemptsSummary,
    previousDeletionSummary: built.previousDeletionSummary,
    report: built.report,
    shortReport: built.shortReport,
    noteReport: built.noteReport,
    logHeadline: built.logHeadline
  };
}

export function classifyPdfAudit(book = {}, audit = null) {
  const rawOcrStatus = audit && audit.ocrStatus ? String(audit.ocrStatus) : 'unchecked';
  // Legado: livros marcados para a IA passam a ser corrigidos localmente,
  // reaproveitando o estado da auditoria já feita.
  const ocrStatus = rawOcrStatus === 'needs_ai' ? 'needs_local' : rawOcrStatus;
  const layoutAuditVersion = count(audit && audit.layoutAuditVersion);
  // Versão atual: só ela sustenta o selo "pronto". Versão detalhada
  // anterior ainda alimenta contagens/filas das etapas 1-3 enquanto a
  // reverificação não roda (classificação antiga não prende nem libera).
  const layoutChecked = Boolean(audit && layoutAuditVersion >= CURRENT_LAYOUT_AUDIT_VERSION);
  const detailedLayoutChecked = Boolean(
    audit && layoutAuditVersion >= MIN_DETAILED_LAYOUT_AUDIT_VERSION);
  const rotationChecked = Boolean(audit && audit.rotationChecked);

  // Registros anteriores à versão detalhada não distinguem folha dupla
  // girada de página simples vertical. Eles voltam para "A Verificar" e
  // só são reclassificados pela nova varredura; nunca ficam presos como
  // prontos pelo cache antigo.
  let normalSpreadPagesCount = detailedLayoutChecked
    ? Math.max(count(audit.normalSpreadPagesCount), count(audit.normalSpreadPages)) : 0;
  let rotatedSpreadPagesCount = detailedLayoutChecked
    ? Math.max(count(audit.rotatedSpreadPagesCount), count(audit.rotatedSpreadPages)) : 0;
  const singleVerticalPagesCount = detailedLayoutChecked
    ? Math.max(count(audit.singleVerticalPagesCount), count(audit.singleVerticalPages)) : 0;
  let uncertainSpreadPagesCount = detailedLayoutChecked
    ? Math.max(count(audit.uncertainSpreadPagesCount), count(audit.uncertainSpreadPages)) : 0;
  const auditPageTotal = count(audit && audit.pageCount) ||
    count(book && book.totalPages);
  // Teto físico: nenhuma contagem de folhas passa do total do livro.
  if (auditPageTotal > 0) {
    normalSpreadPagesCount = capAt(normalSpreadPagesCount, auditPageTotal);
    rotatedSpreadPagesCount = capAt(rotatedSpreadPagesCount, auditPageTotal);
    uncertainSpreadPagesCount = capAt(uncertainSpreadPagesCount, auditPageTotal);
  }
  if (detailedLayoutChecked) {
    // Reconciliação com os agregados da MESMA lógica detalhada: se o
    // nativo marcou folha girada/dupla no agregado mas o detalhado veio
    // zerado (caminho parcial), o livro entra na etapa 1/2 em vez de cair
    // só em "Precisa OCR". needsRotation é só folha dupla girada, nunca
    // página simples vertical.
    const aggregateRotated = audit.needsRotation
      ? Math.max(1, count(audit.rotatedPagesCount)) : count(audit.rotatedPagesCount);
    rotatedSpreadPagesCount = Math.max(rotatedSpreadPagesCount, aggregateRotated);
    const aggregateSpread = audit.hasSpreadPages
      ? Math.max(1, count(audit.spreadPagesCount)) : count(audit.spreadPagesCount);
    const detailedSpread = normalSpreadPagesCount + rotatedSpreadPagesCount;
    if (aggregateSpread > detailedSpread) {
      normalSpreadPagesCount += aggregateSpread - detailedSpread;
    }
  }
  // Completude gravada da última correção é a contagem do PDF GERADO:
  // selos, nota e filas usam esse número, sem somar com a auditoria
  // antiga do original ("45 na auditoria + 13 restantes" no cartão).
  // Campo ausente/-1 = não medido; aí vale a auditoria detalhada.
  const remainingFieldAudit = firstCount(audit, REMAINING_SPREAD_FIELDS);
  const rotatedFieldAudit = firstCount(audit, REMAINING_ROTATED_FIELDS);
  const landscapeFieldAudit = firstCount(audit, LANDSCAPE_FIELDS);
  const remainingLandscapePages = landscapeFieldAudit.present
    ? capAt(landscapeFieldAudit.value, auditPageTotal) : null;
  let remainingSpreadSheets = remainingFieldAudit.present
    ? capAt(remainingFieldAudit.value, auditPageTotal) : null;
  let remainingRotatedSheets = rotatedFieldAudit.present
    ? capAt(rotatedFieldAudit.value, auditPageTotal) : null;
  if (remainingLandscapePages !== null && remainingRotatedSheets !== null) {
    remainingSpreadSheets = capAt(
      remainingLandscapePages + remainingRotatedSheets, auditPageTotal);
  } else if (remainingSpreadSheets !== null &&
      remainingLandscapePages !== null) {
    remainingSpreadSheets = Math.max(
      remainingSpreadSheets, remainingLandscapePages);
    if (rotatedSpreadPagesCount === 0 && remainingRotatedSheets === null) {
      // Sem girada: dupla restante seria paisagem. 0 paisagem = 0
      // dupla restante; o pendente, se houver, é OCR (caso Resenha).
      remainingSpreadSheets = Math.min(
        remainingSpreadSheets, remainingLandscapePages);
    }
  } else if (remainingSpreadSheets === null &&
      remainingLandscapePages !== null) {
    remainingSpreadSheets = capAt(
      remainingLandscapePages + (remainingRotatedSheets || 0),
      auditPageTotal);
  }
  if (remainingSpreadSheets !== null) {
    // Breakdown das etapas reconciliado ao total medido: giradas são
    // subconjunto, dúvida é subconjunto, deitadas são o resto.
    if (remainingRotatedSheets !== null) {
      rotatedSpreadPagesCount = Math.min(
        remainingRotatedSheets, remainingSpreadSheets);
    } else {
      rotatedSpreadPagesCount = Math.min(
        rotatedSpreadPagesCount, remainingSpreadSheets);
      remainingRotatedSheets = rotatedSpreadPagesCount;
    }
    uncertainSpreadPagesCount = remainingSpreadSheets > 0
      ? Math.min(uncertainSpreadPagesCount, remainingSpreadSheets)
      : uncertainSpreadPagesCount;
    const confirmedRemaining = Math.max(
      0, remainingSpreadSheets - uncertainSpreadPagesCount);
    if (rotatedSpreadPagesCount > confirmedRemaining) {
      rotatedSpreadPagesCount = confirmedRemaining;
      remainingRotatedSheets = rotatedSpreadPagesCount;
    }
    normalSpreadPagesCount = Math.max(
      0, confirmedRemaining - rotatedSpreadPagesCount);
  } else {
    remainingSpreadSheets = normalSpreadPagesCount +
      rotatedSpreadPagesCount + uncertainSpreadPagesCount;
    remainingSpreadSheets = capAt(remainingSpreadSheets, auditPageTotal);
    remainingRotatedSheets = rotatedSpreadPagesCount;
  }
  const spreadPagesCount = normalSpreadPagesCount + rotatedSpreadPagesCount;
  const hasSpreadPages = spreadPagesCount > 0;
  const legacySpreadHint = Boolean(!detailedLayoutChecked && audit && audit.hasSpreadPages);
  const legacyRotationHint = Boolean(!detailedLayoutChecked && audit && audit.needsRotation);
  const failedPages = capAt(count(audit && audit.failedPages), auditPageTotal);

  const correctionComplete = firstBool(audit, [
    'complete', 'isComplete', 'correctionComplete', 'completed'
  ]);
  const textLayerField = firstCount(audit, TEXT_LAYER_FIELDS);
  const textLayerPages = textLayerField.present
    ? capAt(textLayerField.value, auditPageTotal) : null;
  const pagesOcredField = firstCount(audit, PAGES_OCRED_FIELDS);
  const pagesOcred = pagesOcredField.present
    ? capAt(pagesOcredField.value, auditPageTotal) : null;
  const pagesWithoutFieldAudit = firstCount(audit, PAGES_WITHOUT_TEXT_FIELDS);
  let pagesWithoutText = pagesWithoutFieldAudit.present
    ? capAt(pagesWithoutFieldAudit.value, auditPageTotal) : null;
  if (pagesWithoutText !== null && textLayerPages !== null &&
      auditPageTotal > 0 &&
      textLayerPages + pagesWithoutText > auditPageTotal) {
    pagesWithoutText = Math.max(0, auditPageTotal - textLayerPages);
  }
  const blankPagesAudit = capAt(
    firstCount(audit, ['blankPages', 'blankPageCount']).value, auditPageTotal);
  if (pagesWithoutText !== null && blankPagesAudit > 0) {
    pagesWithoutText = Math.max(0, pagesWithoutText - blankPagesAudit);
  }
  const auditPageCount = auditPageTotal;
  // Saída registrada como texto bom mas sem nenhuma página com camada de
  // texto é parcial da etapa 3, não livro pronto (caso Resenha).
  const missingTextLayer = Boolean(
    auditPageCount > 0 &&
    (textLayerPages === 0 ||
      (pagesWithoutText !== null && pagesWithoutText >= auditPageTotal)) &&
    (ocrStatus === 'digital' || ocrStatus === 'ocr_cached' ||
      ocrStatus === 'needs_local' || ocrStatus === 'needs_ocr'));
  const textReady = (ocrStatus === 'digital' || ocrStatus === 'ocr_cached') &&
    failedPages === 0 && !missingTextLayer;
  const needsOcr = ocrStatus === 'needs_ocr';
  // Página que falhou na leitura também é texto faltando: entra na etapa 3
  // local em vez de ficar só no cartão sem fila nenhuma.
  const needsLocalText = ocrStatus === 'needs_local' || needsOcr ||
    failedPages > 0 || missingTextLayer ||
    (pagesWithoutText !== null && pagesWithoutText > 0 &&
      correctionComplete === false);
  const uncertainSpread = uncertainSpreadPagesCount > 0;

  // Tentativas do algoritmo local (registradas no banco de auditoria).
  const localAttempts = count(audit && audit.localAttempts);
  const localLastResult = audit && audit.localLastResult ? String(audit.localLastResult) : '';
  const localLastAt = count(audit && audit.localLastAt);
  const algorithmAttempted = localAttempts > 0 ||
    Boolean(audit && audit.algorithmAttempted);
  const algorithmFailed = algorithmAttempted &&
    (localLastResult === 'failed' || localLastResult === 'uncertain' ||
     localLastResult === 'partial' || localLastResult === 'error');
  // O nativo só grava manualEligible depois de o algoritmo tentar; a
  // bandeira dele é a prova da tentativa mesmo se o contador vier zerado
  // num caminho parcial.
  const nativeManualEligible = Boolean(audit && audit.manualEligible);
  const partialCorrection = Boolean(
    correctionComplete === false ||
    (remainingFieldAudit.present && remainingSpreadSheets > 0) ||
    (rotatedFieldAudit.present && remainingRotatedSheets > 0) ||
    missingTextLayer ||
    localLastResult === 'partial');

  const stage1RotatedSpread = rotatedSpreadPagesCount > 0;
  const stage2DoublePages = hasSpreadPages;
  const stage3NativeOcr = needsLocalText;
  // Dúvida sem confirmação aparece como dúvida (aba da etapa 2 + selo),
  // nunca só como OCR, mesmo sem folha dupla confirmada.
  const stage2Uncertain = uncertainSpread && !hasSpreadPages;
  // Dúvida também entra no separador: a revalidação folha a folha com
  // contexto do livro confirma metade em branco/esparsa que a auditoria
  // amostral não confirmou. Dúvida de verdade continua sem cortar.
  const separatorQueue = detailedLayoutChecked && (hasSpreadPages || uncertainSpread);
  // Separador sozinho só fecha o livro quando o texto já está bom; com
  // etapa 3 pendente, o caminho principal é a correção local 1→2→3 e o
  // separador isolado gera parcial sem OCR (relatado como parcial).
  const separatorOnlyQueue = separatorQueue && !needsLocalText;
  // Dúvida e falta de OCR/texto vão para a correção LOCAL avançada (OCR
  // off-line com camada invisível). Parcial sem fila aparente também
  // volta para a correção local em vez de sumir como resolvido.
  // Nada sai do aparelho neste fluxo.
  const localQueue = needsLocalText || uncertainSpread ||
    (partialCorrection && !hasSpreadPages);
  const needsLayoutFix = hasSpreadPages || uncertainSpread;
  const pendingLayoutCheck = Boolean(audit && ocrStatus !== 'unchecked' && !layoutChecked);
  const ready = Boolean(
    textReady && layoutChecked && !hasSpreadPages && !uncertainSpread &&
    !nativeManualEligible && !partialCorrection
  );
  // Elegível à ferramenta manual SOMENTE depois de o algoritmo tentar e a
  // dúvida/falha persistir. Antes disso, a UI não oferece edição manual.
  // A bandeira nativa vale por si (ela só nasce pós-tentativa); a derivação
  // cobre tentativa registrada com dúvida, falha de página, folha dupla
  // restante, saída sem texto ou layout pendente, mesmo quando o texto já
  // está bom (fora da fila local).
  const manualEligible = Boolean(
    !ready &&
    (nativeManualEligible ||
      (algorithmAttempted &&
        (algorithmFailed || partialCorrection) &&
        (localQueue || needsLayoutFix || failedPages > 0 ||
         remainingSpreadSheets > 0 || missingTextLayer)))
  );

  return {
    ocrStatus,
    layoutAuditVersion,
    layoutChecked,
    detailedLayoutChecked,
    rotationChecked,
    pendingLayoutCheck,
    normalSpreadPagesCount,
    rotatedSpreadPagesCount,
    singleVerticalPagesCount,
    uncertainSpreadPagesCount,
    spreadPagesCount,
    hasSpreadPages,
    remainingSpreadSheets,
    remainingRotatedSheets,
    remainingLandscapePages,
    pagesWithoutText,
    // True só quando remaining veio de medição gravada do gerado;
    // derivado da auditoria não marca correção parcial sozinho.
    remainingSpreadSheetsMeasured: Boolean(remainingFieldAudit.present ||
      landscapeFieldAudit.present),
    legacySpreadHint,
    legacyRotationHint,
    // Compatibilidade: needsRotation agora significa somente folha dupla
    // girada (etapa 1), nunca página simples com texto vertical.
    needsRotation: stage1RotatedSpread,
    rotatedPagesCount: rotatedSpreadPagesCount,
    stage1RotatedSpread,
    stage2DoublePages,
    stage2Uncertain,
    uncertainSpread,
    failedPages,
    stage3NativeOcr,
    needsStage3: stage3NativeOcr,
    separatorQueue,
    separatorOnlyQueue,
    localQueue,
    needsLocalText,
    missingTextLayer,
    textLayerPages,
    pagesOcred,
    correctionComplete,
    partialCorrection,
    localAttempts,
    localLastResult,
    localLastAt,
    algorithmAttempted,
    algorithmFailed,
    manualEligible,
    // Compatibilidade temporária com a UI atual: aiQueue/needsAiText
    // apontam para a fila LOCAL, sem IA.
    aiQueue: localQueue,
    needsAiText: needsLocalText,
    needsLayoutFix,
    textReady,
    ready
  };
}
