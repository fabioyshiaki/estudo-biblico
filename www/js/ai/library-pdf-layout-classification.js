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
 * e o relato sai em três tamanhos — `report` completo para o log,
 * `shortReport` para barra/toast e `noteReport` para o cartão — para a
 * mesma frase não se repetir nas três superfícies ao mesmo tempo.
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

// Versão 5 da lógica de classificação: auditoria gravada em versão
// anterior volta para "A Verificar" (pendingLayoutCheck) e é
// reclassificada na nova varredura, em vez de ficar presa como pronta
// pelo cache antigo (casos reais: livro entregue "corrigido" sem camada
// de texto e livro "separado" com folhas duplas restantes). A frente
// nativa deve gravar layoutAuditVersion 5 ao reverificar; enquanto isso,
// as contagens detalhadas da versão 4 continuam alimentando as filas das
// etapas 1-3 (só o selo "pronto" espera a reverificação), para nenhum
// livro ficar sem caminho de correção.
export const CURRENT_LAYOUT_AUDIT_VERSION = 5;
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
  /\((Páginas Separadas|Corrigido e Separado|Texto Vertical Corrigido|Corrigido por IA|Corrigido localmente|Corrigido manualmente|OCR Local)\)/i;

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

/**
 * Tentativas do ciclo refazer-analisar-refazer, lidas defensivamente.
 * Sem os campos novos, devolve zero/lista vazia (comportamento atual).
 */
export function normalizeCorrectionAttempts(result = {}) {
  const res = result && typeof result === 'object' ? result : {};
  const attemptsReport = normalizeNativeTextList(
    res.attemptsReport ?? res.attemptReport ?? res.attemptsLog, { limit: 6 });
  const attemptsUsed = Math.max(
    count(res.attemptsUsed ?? res.attempts ?? res.attemptCount ??
      res.currentAttempt),
    attemptsReport.length);
  return { attemptsUsed, attemptsReport };
}

/** Resumo pt-BR das tentativas ('' quando houve uma só e sem relato). */
export function formatAttemptsSummary(attemptsUsed, attemptsReport) {
  const used = count(attemptsUsed);
  const report = normalizeNativeTextList(attemptsReport, { limit: 6 });
  if (used <= 1 && !report.length) return '';
  const head = used > 1
    ? `Foram ${used} tentativas (refazer, analisar e refazer até acertar ou esgotar o ciclo)`
    : 'Relato da tentativa';
  return report.length ? `${head}: ${report.join('; ')}.` : `${head}.`;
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
    bits.push(
      'Atenção: não foi possível excluir a versão anterior, então ela ' +
      `continua no aparelho e pode aparecer duplicada: ${failures.join('; ')}. ` +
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
// objetos ou textos. Só carrega folha/status/motivo já saneados por quem
// chama (serviço JS); aqui é tradução pura para contagens e resumo pt-BR.
export function normalizeSheetReport(raw) {
  if (!Array.isArray(raw)) return [];
  const entries = [];
  for (const item of raw) {
    if (!item) continue;
    if (typeof item === 'string') {
      const match = item.match(/(?:folha|página|pagina)\s+(\d+)/i);
      entries.push({
        sheet: match ? count(match[1]) : 0,
        status: '',
        reason: item.replace(/^(?:folha|página|pagina)\s+\d+\s*[:—-]?\s*/i, '')
      });
      continue;
    }
    if (typeof item !== 'object') continue;
    const sheet = count(
      item.sheet ?? item.page ?? item.sheetNumber ?? item.pageNumber ??
      (item.pageIndex !== undefined ? Number(item.pageIndex) + 1 : 0) ??
      (item.sheetIndex !== undefined ? Number(item.sheetIndex) + 1 : 0)
    );
    entries.push({
      sheet,
      status: String(item.status || item.action || item.result || '').toLowerCase(),
      reason: String(item.reason || item.message || item.note || item.detail || '')
    });
  }
  return entries;
}

function sheetEntryKind(entry) {
  const s = String((entry && entry.status) || '') ||
    String((entry && entry.reason) || '').toLowerCase();
  if (/(uncertain|doubt|duvid|dúvid)/.test(s)) return 'uncertain';
  if (/(remaining|kept|pending|restante|mantid|failed|falh|error|erro|skipped|pulad)/.test(s)) {
    return 'remaining';
  }
  if (/(split|separat|corrigid|rotat|girad|ok|done|complete)/.test(s)) return 'separated';
  return '';
}

// Resumo pt-BR do relato por folha: só folhas pendentes (restantes/em
// dúvida/com falha), agrupadas com motivo, sem despejar centenas de linhas.
export function summarizeSheetReport(entries) {
  const list = Array.isArray(entries) ? entries : normalizeSheetReport(entries);
  const pending = list.filter((e) => {
    const kind = sheetEntryKind(e);
    return kind === 'remaining' || kind === 'uncertain';
  });
  if (!pending.length) return '';
  const shown = pending.slice(0, 6).map((e) => {
    const label = e.sheet > 0 ? `folha ${e.sheet}` : 'folha sem número informado';
    const reason = String(e.reason || '').trim();
    return reason ? `${label} — ${reason}` : label;
  });
  const extra = pending.length > shown.length
    ? `; e mais ${pending.length - shown.length} folha(s) pendente(s)`
    : '';
  return `Relato por folha: ${shown.join('; ')}${extra}.`;
}

/**
 * Traduz o retorno de separador/correção local/manual num veredito
 * completo × parcial com relato pt-BR. `context` diz o que era esperado:
 * { operation: 'separator'|'local'|'manual', needsOcr, ocrStatus,
 *   expectedSpreadSheets, expectedRotatedSheets }.
 * Regras inegociáveis:
 * - etapa 3 é obrigatória quando falta texto nativo: separador sozinho em
 *   livro escaneado gera parcial (sem OCR), salvo se a saída já trouxer
 *   camada de texto confirmada;
 * - saída sem camada de texto esperada (textLayerPages=0) é parcial;
 * - folha dupla restante/em dúvida ou página falha é parcial;
 * - `complete=true` do nativo não vence contagem contraditória;
 * - sem confirmação de texto após correção local que devia fazer OCR,
 *   não é completo: é parcial a reverificar (nunca pronto no escuro).
 */
export function summarizePdfCorrectionResult(res = {}, context = {}) {
  const result = res && typeof res === 'object' ? res : {};
  const operation = String(context.operation || 'local');
  // Arquivo gerado é fato, mesmo se um caminho do nativo esquecer o campo
  // `created`: dizer "não concluída" com um "(OCR Local)" bom salvo e
  // registrado era a incoerência vista na tela. Sem arquivo, continua
  // não concluída.
  const outputPath = String(result.outputPath || result.newPath ||
    (result.registeredBook && result.registeredBook.path) || '').trim();
  const created = Boolean(result.created || outputPath ||
    (result.ok && String(result.fileName || '').trim()));
  const { attemptsUsed, attemptsReport } = normalizeCorrectionAttempts(result);
  const deletion = normalizePreviousDeletion(result);
  let { replacedPreviousCount, previousDeletionFailures } = deletion;
  const ocrStatus = String(context.ocrStatus || result.ocrStatus || '');
  const needsOcr = Boolean(context.needsOcr) ||
    ocrStatus === 'needs_ocr' || ocrStatus === 'needs_local' ||
    ocrStatus === 'needs_ai';
  const textExpected = needsOcr || ocrStatus === 'digital' ||
    ocrStatus === 'ocr_cached';
  const expectedSpreadSheets = count(context.expectedSpreadSheets);
  const expectedRotatedSheets = count(context.expectedRotatedSheets);

  const sheetReport = [
    ...normalizeSheetReport(result.sheetReport),
    ...normalizeSheetReport(result.ocrFailureReport)
  ];
  const incompleteReasons = normalizeNativeTextList(
    result.incompleteReasons, { limit: 12 });
  const pagesWithoutTextField = firstCount(result, ['pagesWithoutText']);
  const pagesWithoutText = pagesWithoutTextField.present
    ? pagesWithoutTextField.value : null;
  const remainingLandscapePages = firstCount(result, [
    'remainingLandscapePages', 'landscapePagesRemaining'
  ]).value;
  const sheetRemaining = sheetReport.filter((e) => sheetEntryKind(e) === 'remaining').length;
  const sheetUncertain = sheetReport.filter((e) => sheetEntryKind(e) === 'uncertain').length;
  const sheetSeparated = sheetReport.filter((e) => sheetEntryKind(e) === 'separated').length;

  const uncertainField = firstCount(result, [
    'uncertainSpreadPages', 'uncertainSpreadPagesCount', 'uncertainSheets'
  ]);
  const uncertainSpreadPages = Math.max(uncertainField.value, sheetUncertain);
  const separatedField = firstCount(result, SEPARATED_SHEET_FIELDS);
  const separatedSheets = separatedField.present
    ? separatedField.value
    : (sheetSeparated > 0 ? sheetSeparated : null);
  const remainingField = firstCount(result, REMAINING_SPREAD_FIELDS);
  let remainingSpreadSheets = Math.max(remainingField.value, sheetRemaining);
  if (!remainingField.present && separatedSheets !== null &&
      expectedSpreadSheets > separatedSheets) {
    // Separou menos do que as folhas duplas confirmadas da auditoria:
    // a diferença continua dupla na saída, mesmo sem campo novo do nativo.
    remainingSpreadSheets = Math.max(
      remainingSpreadSheets, expectedSpreadSheets - separatedSheets);
  }
  const remainingRotatedField = firstCount(result, REMAINING_ROTATED_FIELDS);
  const remainingRotatedSheets = remainingRotatedField.value;
  const textLayerField = firstCount(result, TEXT_LAYER_FIELDS);
  const textLayerPages = textLayerField.present ? textLayerField.value : null;
  const pagesOcredField = firstCount(result, PAGES_OCRED_FIELDS);
  const pagesOcred = pagesOcredField.present ? pagesOcredField.value : null;
  const failedPages = firstCount(result, ['failedPages', 'failedPageCount']).value;
  const outputPages = firstCount(result, ['outputPages', 'pagesOut']).value;
  const originalPages = firstCount(result, ['originalPages', 'sourcePages']).value;
  const nativeComplete = firstBool(result, [
    'complete', 'isComplete', 'correctionComplete', 'completed'
  ]);
  const nativePartial = firstBool(result, ['partial', 'isPartial']) === true ||
    String(result.result || '').toLowerCase() === 'partial';

  const missingTextLayer = Boolean(created && textExpected &&
    textLayerPages === 0);
  // Separador/manual de duplas não faz OCR: livro sem texto continua sem
  // texto na saída até a etapa 3, salvo camada já confirmada na saída.
  const doesOcr = operation === 'local' || operation === 'manual-ocr';
  const needsStage3 = Boolean(created && needsOcr &&
    !(textLayerPages !== null && textLayerPages > 0) &&
    (!doesOcr || missingTextLayer || pagesOcred === 0));
  const unconfirmedTextLayer = Boolean(created && needsOcr &&
    doesOcr && textLayerPages === null && pagesOcred === null);
  const unconfirmedSpreads = Boolean(created && expectedSpreadSheets > 0 &&
    separatedSheets === null && !remainingField.present &&
    sheetReport.length === 0 && nativeComplete === null &&
    operation === 'separator');

  const reasons = [];
  if (created && remainingSpreadSheets > 0) {
    reasons.push(
      `restam ${remainingSpreadSheets} folha(s) dupla(s) sem separar` +
      (remainingRotatedSheets > 0
        ? `, sendo ${remainingRotatedSheets} ainda girada(s) na vertical`
        : ''));
  } else if (created && remainingRotatedSheets > 0) {
    reasons.push(
      `restam ${remainingRotatedSheets} folha(s) dupla(s) ainda girada(s) na vertical`);
  }
  if (created && uncertainSpreadPages > 0 &&
      uncertainSpreadPages > remainingSpreadSheets) {
    reasons.push(
      `${uncertainSpreadPages} folha(s) em dúvida foram mantidas inteiras, sem cortar`);
  }
  if (created && remainingLandscapePages > 0 && remainingSpreadSheets === 0) {
    reasons.push(
      `restam ${remainingLandscapePages} página(s) em paisagem na saída, ` +
      'possível folha dupla sem separar');
  }
  if (missingTextLayer) {
    reasons.push(
      'a saída ficou sem camada de texto' +
      (outputPages > 0 ? ` nas ${outputPages} página(s) gerada(s)` : '') +
      ' e a etapa 3 (OCR local) ainda é obrigatória');
  } else if (needsStage3) {
    reasons.push(
      'falta a etapa 3 (OCR local): este livro é escaneado sem texto e a ' +
      'separação sozinha não cria camada de texto');
  } else if (unconfirmedTextLayer) {
    reasons.push(
      'a correção não confirmou camada de texto na saída: reverifique a ' +
      'etapa 3 antes de considerar o livro pronto');
  }
  if (created && failedPages > 0) {
    reasons.push(`${failedPages} página(s) falharam na leitura/OCR`);
  }
  if (unconfirmedSpreads) {
    reasons.push(
      'a separação não confirmou quantas folhas duplas foram separadas: ' +
      'reverifique as etapas 1-2 no PDF gerado');
  }
  if (created && nativePartial && !reasons.length) {
    reasons.push('o motor local marcou o resultado como parcial');
  }
  if (created && nativeComplete === false && !reasons.length) {
    reasons.push('o motor local não confirmou a correção como completa');
  }
  if (created) {
    for (const nativeReason of incompleteReasons) {
      const lower = nativeReason.toLowerCase();
      // Exclusão do anterior não é defeito desta versão: sucesso só é
      // relatado à parte e falha vira aviso de duplicado, sem rebaixar
      // uma versão boa a parcial/"não concluída".
      const aboutPreviousDeletion =
        /(exclu|apag|remov)/.test(lower) &&
        /(anterior|antiga|duplicad)/.test(lower);
      if (aboutPreviousDeletion) {
        if (/(não|nao|falh|erro|imposs)/.test(lower) &&
            previousDeletionFailures.length === 0 &&
            !previousDeletionFailures.some((f) =>
              normalizedPhraseKey(f) === normalizedPhraseKey(nativeReason))) {
          previousDeletionFailures = normalizeNativeTextList(
            [...previousDeletionFailures, nativeReason], { limit: 6 });
        } else if (replacedPreviousCount === 0 &&
            !/(não|nao|falh|erro|imposs)/.test(lower)) {
          replacedPreviousCount = 1;
        }
        continue;
      }
      const coveredKey = normalizedPhraseKey(reasons.join(' '));
      const reasonKey = normalizedPhraseKey(nativeReason);
      const numbers = lower.match(/\d+/g) || [];
      const sameTopic = ['dupla', 'restante', 'texto', 'falha', 'dúvida', 'duvida', 'paisagem']
        .some((word) => lower.includes(word) &&
          reasons.join(' ').toLowerCase().includes(word));
      const duplicated = (reasonKey && coveredKey.includes(reasonKey)) ||
        (sameTopic && numbers.length > 0 &&
          numbers.every((num) => coveredKey.split(' ').includes(num)));
      if (!duplicated) reasons.push(nativeReason);
    }
  }

  const partial = Boolean(created && reasons.length > 0);
  const complete = Boolean(created && !partial && nativeComplete !== false);
  // Manual só pós-algoritmo: a tentativa já aconteceu; restando folha
  // dupla/dúvida/sem texto/falha, a ferramenta manual é o próximo passo.
  // Parcial só por falta da etapa 3 após separar volta primeiro para a
  // correção local (OCR), não direto para o manual.
  const manualEligible = Boolean(
    result.manualEligible ||
    (partial && (remainingSpreadSheets > 0 || remainingRotatedSheets > 0 ||
      remainingLandscapePages > 0 || uncertainSpreadPages > 0 ||
      missingTextLayer || unconfirmedTextLayer || failedPages > 0))
  );

  const countsBits = [];
  if (separatedSheets !== null) {
    countsBits.push(`${separatedSheets} folha(s) dupla(s) separada(s)`);
  }
  if (originalPages > 0 && outputPages > 0) {
    countsBits.push(`${originalPages} folha(s) de origem → ${outputPages} página(s) gerada(s)`);
  } else if (outputPages > 0) {
    countsBits.push(`${outputPages} página(s) gerada(s)`);
  }
  if (textLayerPages !== null) {
    countsBits.push(`${textLayerPages} página(s) com camada de texto`);
  }
  if (pagesOcred !== null && pagesOcred > 0) {
    countsBits.push(`${pagesOcred} página(s) com OCR local`);
  }
  if (pagesWithoutText !== null && pagesWithoutText > 0) {
    countsBits.push(`${pagesWithoutText} página(s) sem texto`);
  }
  const sheetReportSummary = summarizeSheetReport(sheetReport);

  let report;
  if (!created) {
    report = 'Correção não concluída: nenhum PDF novo foi entregue como ' +
      'pronto e o original continua visível. Tente de novo; se repetir, ' +
      'use Editar manualmente.';
  } else if (complete) {
    report = 'Correção completa' +
      (countsBits.length ? `: ${countsBits.join(', ')}` : '') +
      '. Nenhuma folha dupla restante ou em dúvida' +
      (textExpected ? ' e camada de texto presente' : '') +
      '; o livro passou nas etapas 1 a 3.';
  } else {
    report = 'Correção parcial — o livro ainda não está pronto' +
      (countsBits.length ? ` (${countsBits.join(', ')})` : '') +
      `: ${reasons.join('; ')}. ` +
      'O PDF gerado foi salvo, mas o original continua visível e o livro ' +
      'não entra em Já Prontos. ' +
      (needsStage3 || missingTextLayer || unconfirmedTextLayer
        ? 'Rode a correção local (etapas 1 a 3) para fazer o OCR'
        : 'Rode a correção local de novo') +
      (manualEligible
        ? ' ou use Editar manualmente nas folhas pendentes.'
        : '.');
  }
  const attemptsSummary = formatAttemptsSummary(attemptsUsed, attemptsReport);
  const previousDeletionSummary = formatPreviousDeletionSummary(
    replacedPreviousCount, previousDeletionFailures);
  report = appendUniqueSentence(report, sheetReportSummary);
  report = appendUniqueSentence(report, attemptsSummary);
  report = appendUniqueSentence(report, previousDeletionSummary);

  // Barra/toast: veredito curto, sem repetir o relato inteiro do log.
  // Cartão: nota própria (pendência/contagens), sem copiar barra nem log.
  const attemptsBit = attemptsUsed > 1 ? ` em ${attemptsUsed} tentativas` : '';
  const deletionBit = previousDeletionFailures.length
    ? ' A versão anterior não pôde ser excluída e continua no aparelho (pode aparecer duplicada).'
    : (replacedPreviousCount > 0
      ? ' A versão anterior foi excluída; fica só esta.'
      : '');
  let shortReport;
  let noteReport;
  if (!created) {
    shortReport = 'Correção não concluída: nenhum PDF novo foi entregue; ' +
      'o original continua visível.';
    noteReport = 'Última tentativa não gerou PDF novo. Tente de novo; ' +
      'se repetir, use Editar manualmente.';
  } else if (complete) {
    shortReport = `Correção completa${attemptsBit}: o livro passou nas ` +
      `etapas 1 a 3.${deletionBit}`;
    noteReport = 'Última correção completa' +
      (countsBits.length ? ` (${countsBits.join(', ')})` : '') + '.' +
      (attemptsSummary ? ` ${attemptsSummary}` : '') +
      (previousDeletionSummary ? ` ${previousDeletionSummary}` : '');
  } else {
    shortReport = `Correção parcial${attemptsBit}: ${reasons[0] || 'ainda há pendência'}; ` +
      `o original continua visível.${deletionBit}`;
    noteReport = `Pendente nesta correção: ${reasons.join('; ')}.` +
      (sheetReportSummary ? ` ${sheetReportSummary}` : '') +
      (attemptsSummary ? ` ${attemptsSummary}` : '') +
      (previousDeletionSummary ? ` ${previousDeletionSummary}` : '');
  }

  return {
    created,
    complete,
    partial,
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
    incompleteReasons,
    uncertainSpreadPages,
    separatedSheets,
    outputPages,
    originalPages,
    textLayerPages,
    pagesOcred,
    failedPages,
    manualEligible,
    sheetReport,
    sheetReportSummary,
    attemptsUsed,
    attemptsReport,
    attemptsSummary,
    replacedPreviousCount,
    previousDeletionFailures,
    previousDeletionSummary,
    outputPath,
    reasons,
    report,
    shortReport,
    noteReport
  };
}

/**
 * Reauditoria do PDF gerado: se a auditoria da saída mostrar folha dupla
 * restante/em dúvida, falta de OCR/texto ou página falha, o veredito cai
 * para parcial mesmo que o retorno da correção tenha dito completo.
 * Auditoria sem pendência não promove parcial a completo sozinha.
 */
export function mergeOutputAuditIntoSummary(summary, outputAudit, context = {}) {
  if (!summary || !summary.created || !outputAudit ||
      typeof outputAudit !== 'object') {
    return summary;
  }
  const cls = classifyPdfAudit({}, outputAudit);
  const extraReasons = [];
  const remaining = Math.max(
    summary.remainingSpreadSheets || 0, cls.spreadPagesCount || 0,
    cls.remainingSpreadSheets || 0);
  if (remaining > (summary.remainingSpreadSheets || 0)) {
    extraReasons.push(
      `a reverificação do PDF gerado encontrou ${remaining} folha(s) ` +
      'dupla(s) ainda sem separar');
  }
  const uncertain = Math.max(
    summary.uncertainSpreadPages || 0, cls.uncertainSpreadPagesCount || 0);
  if (uncertain > (summary.uncertainSpreadPages || 0)) {
    extraReasons.push(
      `a reverificação do PDF gerado encontrou ${uncertain} folha(s) ` +
      'possivelmente dupla(s) em dúvida, mantidas inteiras');
  }
  const outputNeedsText = cls.needsLocalText || cls.missingTextLayer;
  if (outputNeedsText && !summary.needsStage3 && !summary.missingTextLayer) {
    extraReasons.push(
      'a reverificação do PDF gerado mostrou falta de texto/OCR ' +
      '(etapa 3 pendente)');
  }
  if ((cls.failedPages || 0) > (summary.failedPages || 0)) {
    extraReasons.push(
      `a reverificação do PDF gerado encontrou ${cls.failedPages} ` +
      'página(s) com falha de leitura/OCR');
  }
  if (!extraReasons.length) return summary;

  const reasons = [...(summary.reasons || []), ...extraReasons];
  const textLayerPages = summary.textLayerPages !== null &&
    summary.textLayerPages !== undefined
    ? summary.textLayerPages
    : cls.textLayerPages;
  const merged = {
    ...summary,
    complete: false,
    partial: true,
    remainingSpreadSheets: remaining,
    uncertainSpreadPages: uncertain,
    failedPages: Math.max(summary.failedPages || 0, cls.failedPages || 0),
    needsStage3: Boolean(summary.needsStage3 || outputNeedsText),
    missingTextLayer: Boolean(summary.missingTextLayer || cls.missingTextLayer),
    textLayerPages,
    manualEligible: Boolean(summary.manualEligible || remaining > 0 ||
      uncertain > 0 || cls.missingTextLayer || cls.failedPages > 0),
    reasons
  };
  merged.report =
    'Correção parcial — o livro ainda não está pronto: ' +
    `${reasons.join('; ')}. ` +
    'O PDF gerado foi salvo, mas o original continua visível e o livro ' +
    'não entra em Já Prontos. Rode a correção local (etapas 1 a 3)' +
    (merged.manualEligible
      ? ' ou use Editar manualmente nas folhas pendentes.'
      : '.');
  // Tentativas e exclusão do anterior sobrevivem ao rebaixamento a
  // parcial: são parte do que aconteceu, não do veredito.
  merged.report = appendUniqueSentence(merged.report,
    summary.sheetReportSummary);
  merged.report = appendUniqueSentence(merged.report,
    summary.attemptsSummary ||
    formatAttemptsSummary(summary.attemptsUsed, summary.attemptsReport));
  merged.report = appendUniqueSentence(merged.report,
    summary.previousDeletionSummary ||
    formatPreviousDeletionSummary(summary.replacedPreviousCount,
      summary.previousDeletionFailures));
  const attemptsBit = count(summary.attemptsUsed) > 1
    ? ` em ${count(summary.attemptsUsed)} tentativas` : '';
  const deletionBit = (summary.previousDeletionFailures || []).length
    ? ' A versão anterior não pôde ser excluída e continua no aparelho (pode aparecer duplicada).'
    : (count(summary.replacedPreviousCount) > 0
      ? ' A versão anterior foi excluída; fica só esta.'
      : '');
  merged.shortReport = `Correção parcial${attemptsBit}: ` +
    `${extraReasons[0] || reasons[0] || 'ainda há pendência'}; ` +
    `o original continua visível.${deletionBit}`;
  merged.noteReport = `Pendente nesta correção: ${reasons.join('; ')}.` +
    (summary.sheetReportSummary ? ` ${summary.sheetReportSummary}` : '') +
    (summary.attemptsSummary ? ` ${summary.attemptsSummary}` : '') +
    (summary.previousDeletionSummary
      ? ` ${summary.previousDeletionSummary}` : '');
  return merged;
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
  const uncertainSpreadPagesCount = detailedLayoutChecked
    ? Math.max(count(audit.uncertainSpreadPagesCount), count(audit.uncertainSpreadPages)) : 0;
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
  // Completude gravada da última correção: folha dupla restante volta
  // para a etapa 2 mesmo se as contagens da auditoria vierem zeradas.
  const remainingSpreadSheets = firstCount(audit, REMAINING_SPREAD_FIELDS).value;
  const remainingRotatedSheets = firstCount(audit, REMAINING_ROTATED_FIELDS).value;
  if (remainingRotatedSheets > rotatedSpreadPagesCount) {
    rotatedSpreadPagesCount = remainingRotatedSheets;
  }
  const detailedSpreadTotal = normalSpreadPagesCount + rotatedSpreadPagesCount;
  const confirmedRemaining = Math.max(
    0, remainingSpreadSheets - uncertainSpreadPagesCount);
  if (confirmedRemaining > detailedSpreadTotal) {
    normalSpreadPagesCount += confirmedRemaining - detailedSpreadTotal;
  }
  const spreadPagesCount = normalSpreadPagesCount + rotatedSpreadPagesCount;
  const hasSpreadPages = spreadPagesCount > 0;
  const legacySpreadHint = Boolean(!detailedLayoutChecked && audit && audit.hasSpreadPages);
  const legacyRotationHint = Boolean(!detailedLayoutChecked && audit && audit.needsRotation);
  const failedPages = count(audit && audit.failedPages);

  const correctionComplete = firstBool(audit, [
    'complete', 'isComplete', 'correctionComplete', 'completed'
  ]);
  const textLayerField = firstCount(audit, TEXT_LAYER_FIELDS);
  const textLayerPages = textLayerField.present ? textLayerField.value : null;
  const pagesOcredField = firstCount(audit, PAGES_OCRED_FIELDS);
  const pagesOcred = pagesOcredField.present ? pagesOcredField.value : null;
  const auditPageCount = count(audit && audit.pageCount) ||
    count(book && book.totalPages);
  // Saída registrada como texto bom mas sem nenhuma página com camada de
  // texto é parcial da etapa 3, não livro pronto (caso Resenha).
  const missingTextLayer = Boolean(
    textLayerPages === 0 && auditPageCount > 0 &&
    (ocrStatus === 'digital' || ocrStatus === 'ocr_cached'));
  const textReady = (ocrStatus === 'digital' || ocrStatus === 'ocr_cached') &&
    failedPages === 0 && !missingTextLayer;
  const needsOcr = ocrStatus === 'needs_ocr';
  // Página que falhou na leitura também é texto faltando: entra na etapa 3
  // local em vez de ficar só no cartão sem fila nenhuma.
  const needsLocalText = ocrStatus === 'needs_local' || needsOcr ||
    failedPages > 0 || missingTextLayer;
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
    correctionComplete === false || remainingSpreadSheets > 0 ||
    remainingRotatedSheets > 0 || missingTextLayer ||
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
