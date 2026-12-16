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
 */

export const CURRENT_LAYOUT_AUDIT_VERSION = 3;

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
  const normalSpreadPagesCount = layoutChecked ? count(audit.normalSpreadPagesCount) : 0;
  const rotatedSpreadPagesCount = layoutChecked ? count(audit.rotatedSpreadPagesCount) : 0;
  const singleVerticalPagesCount = layoutChecked ? count(audit.singleVerticalPagesCount) : 0;
  const uncertainSpreadPagesCount = layoutChecked ? count(audit.uncertainSpreadPagesCount) : 0;
  const spreadPagesCount = normalSpreadPagesCount + rotatedSpreadPagesCount;
  const hasSpreadPages = spreadPagesCount > 0;
  const legacySpreadHint = Boolean(!layoutChecked && audit && audit.hasSpreadPages);
  const legacyRotationHint = Boolean(!layoutChecked && audit && audit.needsRotation);

  const textReady = ocrStatus === 'digital' || ocrStatus === 'ocr_cached';
  const needsOcr = ocrStatus === 'needs_ocr';
  const needsLocalText = ocrStatus === 'needs_local' || needsOcr;
  const uncertainSpread = uncertainSpreadPagesCount > 0;

  // Tentativas do algoritmo local (registradas no banco de auditoria).
  const localAttempts = count(audit && audit.localAttempts);
  const localLastResult = audit && audit.localLastResult ? String(audit.localLastResult) : '';
  const localLastAt = count(audit && audit.localLastAt);
  const algorithmAttempted = localAttempts > 0;
  const algorithmFailed = algorithmAttempted &&
    (localLastResult === 'failed' || localLastResult === 'uncertain' ||
     localLastResult === 'partial' || localLastResult === 'error');

  const stage1RotatedSpread = rotatedSpreadPagesCount > 0;
  const stage2DoublePages = hasSpreadPages;
  const stage3NativeOcr = needsLocalText;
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
    textReady && layoutChecked && !hasSpreadPages && !uncertainSpread
  );
  // Elegível à ferramenta manual SOMENTE depois de o algoritmo tentar e a
  // dúvida/falha persistir. Antes disso, a UI não oferece edição manual.
  const manualEligible = Boolean(
    !ready && algorithmAttempted &&
    (Boolean(audit && audit.manualEligible) || (algorithmFailed && localQueue))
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
