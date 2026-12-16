/**
 * Classificação pura das três tarefas preliminares de PDF, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido LOCALMENTE,
 *    com OCR off-line e camada de texto invisível — sem enviar nada para IA).
 *
 * Página simples com texto na vertical NÃO entra na etapa 1 nem é cortada.
 * "Pronto" só existe depois das três verificações: texto bom, auditoria de
 * layout na versão atual, nenhuma folha dupla confirmada e nenhuma dúvida.
 *
 * Dúvida/sem OCR vai para a correção local avançada. Se o algoritmo local já
 * tentou e a dúvida persistiu, o livro fica `manualEligible` (elegível à
 * ferramenta manual) — a UI só deve oferecer a edição manual nesse caso.
 * Registros antigos `needs_ai` são lidos como `needs_local`: quem já passou
 * pelas etapas não é reauditorado do zero, só muda o destino da correção.
 *
 * Contrato esperado da auditoria nativa (campos já existentes, sem campo
 * novo): `ocrStatus`, `layoutAuditVersion`, `normalSpreadPagesCount`,
 * `rotatedSpreadPagesCount`, `singleVerticalPagesCount`,
 * `uncertainSpreadPagesCount`, `failedPages`, `localAttempts`,
 * `localLastResult`, `manualEligible` e os agregados `hasSpreadPages`,
 * `spreadPagesCount`, `needsRotation`, `rotatedPagesCount`. Na versão
 * atual de layout, `needsRotation`/`rotatedPagesCount` significam somente
 * folha dupla girada; se o nativo devolver só o agregado (detalhado
 * zerado), a classificação reconcilia pelo agregado para a folha girada
 * não cair só em "Precisa OCR". Auditoria antiga (versão menor) NÃO é
 * reconciliada: o sinal antigo não distingue folha dupla girada de página
 * simples vertical, então volta para "A Verificar" (pendingLayoutCheck).
 * Resultado de separador/correção local usa os mesmos nomes sem o sufixo
 * `Count` (`uncertainSpreadPages`, `rotatedSpreadPages`,
 * `singleVerticalPages`); esses apelidos também são aceitos aqui.
 */

// Versão 4 (alinhada com PdfTextCacheDb.java): auditoria gravada na
// versão anterior volta para "A Verificar" e é reauditorada, em vez de
// ficar presa no cache antigo (caso real: folha girada não detectada
// aparecia só como "Precisa OCR").
export const CURRENT_LAYOUT_AUDIT_VERSION = 4;

function count(value) {
  return Math.max(0, Math.trunc(Number(value) || 0));
}

export function classifyPdfAudit(book = {}, audit = null) {
  const rawOcrStatus = audit && audit.ocrStatus ? String(audit.ocrStatus) : 'unchecked';
  // Legado: livros marcados para a IA passam a ser corrigidos localmente,
  // reaproveitando o estado da auditoria já feita.
  const ocrStatus = rawOcrStatus === 'needs_ai' ? 'needs_local' : rawOcrStatus;
  const layoutAuditVersion = count(audit && audit.layoutAuditVersion);
  const layoutChecked = Boolean(audit && layoutAuditVersion >= CURRENT_LAYOUT_AUDIT_VERSION);
  const rotationChecked = Boolean(audit && audit.rotationChecked);

  // Registros antigos não distinguem folha dupla girada de página simples
  // vertical. Eles voltam para "A Verificar" e só são reclassificados pela
  // nova varredura; nunca ficam presos como prontos pelo cache antigo.
  let normalSpreadPagesCount = layoutChecked
    ? Math.max(count(audit.normalSpreadPagesCount), count(audit.normalSpreadPages)) : 0;
  let rotatedSpreadPagesCount = layoutChecked
    ? Math.max(count(audit.rotatedSpreadPagesCount), count(audit.rotatedSpreadPages)) : 0;
  const singleVerticalPagesCount = layoutChecked
    ? Math.max(count(audit.singleVerticalPagesCount), count(audit.singleVerticalPages)) : 0;
  const uncertainSpreadPagesCount = layoutChecked
    ? Math.max(count(audit.uncertainSpreadPagesCount), count(audit.uncertainSpreadPages)) : 0;
  if (layoutChecked) {
    // Reconciliação com os agregados da MESMA versão de layout: se o
    // nativo marcou folha girada/dupla no agregado mas o detalhado veio
    // zerado (caminho parcial), o livro entra na etapa 1/2 em vez de cair
    // só em "Precisa OCR". Na versão atual needsRotation é só folha dupla
    // girada, nunca página simples vertical.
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
  const spreadPagesCount = normalSpreadPagesCount + rotatedSpreadPagesCount;
  const hasSpreadPages = spreadPagesCount > 0;
  const legacySpreadHint = Boolean(!layoutChecked && audit && audit.hasSpreadPages);
  const legacyRotationHint = Boolean(!layoutChecked && audit && audit.needsRotation);
  const failedPages = count(audit && audit.failedPages);

  const textReady = (ocrStatus === 'digital' || ocrStatus === 'ocr_cached') &&
    failedPages === 0;
  const needsOcr = ocrStatus === 'needs_ocr';
  // Página que falhou na leitura também é texto faltando: entra na etapa 3
  // local em vez de ficar só no cartão sem fila nenhuma.
  const needsLocalText = ocrStatus === 'needs_local' || needsOcr || failedPages > 0;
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

  const stage1RotatedSpread = rotatedSpreadPagesCount > 0;
  const stage2DoublePages = hasSpreadPages;
  const stage3NativeOcr = needsLocalText;
  // Dúvida sem confirmação aparece como dúvida (aba da etapa 2 + selo),
  // nunca só como OCR, mesmo sem folha dupla confirmada.
  const stage2Uncertain = uncertainSpread && !hasSpreadPages;
  // Dúvida também entra no separador: a revalidação folha a folha com
  // contexto do livro confirma metade em branco/esparsa que a auditoria
  // amostral não confirmou. Dúvida de verdade continua sem cortar.
  const separatorQueue = layoutChecked && (hasSpreadPages || uncertainSpread);
  // Dúvida e falta de OCR/texto vão para a correção LOCAL avançada (OCR
  // off-line com camada invisível). Folha dupla confirmada vai primeiro ao
  // separador conservador. Nada sai do aparelho neste fluxo.
  const localQueue = needsLocalText || uncertainSpread;
  const needsLayoutFix = hasSpreadPages || uncertainSpread;
  const pendingLayoutCheck = Boolean(audit && ocrStatus !== 'unchecked' && !layoutChecked);
  const ready = Boolean(
    textReady && layoutChecked && !hasSpreadPages && !uncertainSpread &&
    !nativeManualEligible
  );
  // Elegível à ferramenta manual SOMENTE depois de o algoritmo tentar e a
  // dúvida/falha persistir. Antes disso, a UI não oferece edição manual.
  // A bandeira nativa vale por si (ela só nasce pós-tentativa); a derivação
  // cobre tentativa registrada com dúvida, falha de página ou layout
  // pendente, mesmo quando o texto já está bom (fora da fila local).
  const manualEligible = Boolean(
    !ready &&
    (nativeManualEligible ||
      (algorithmAttempted && algorithmFailed &&
        (localQueue || needsLayoutFix || failedPages > 0)))
  );

  return {
    ocrStatus,
    layoutAuditVersion,
    layoutChecked,
    rotationChecked,
    pendingLayoutCheck,
    normalSpreadPagesCount,
    rotatedSpreadPagesCount,
    singleVerticalPagesCount,
    uncertainSpreadPagesCount,
    spreadPagesCount,
    hasSpreadPages,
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
    separatorQueue,
    localQueue,
    needsLocalText,
    localAttempts,
    localLastResult,
    localLastAt,
    algorithmAttempted,
    algorithmFailed,
    manualEligible,
    // Compatibilidade temporária com a UI atual (outra frente renomeia os
    // rótulos): aiQueue/needsAiText apontam para a fila LOCAL, sem IA.
    aiQueue: localQueue,
    needsAiText: needsLocalText,
    needsLayoutFix,
    textReady,
    ready
  };
}
