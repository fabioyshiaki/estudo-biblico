/**
 * Classificação pura das três tarefas preliminares de PDF, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois);
 * 3) verificar OCR/texto nativo (o que faltar vai para a IA gratuita).
 *
 * Página simples com texto na vertical NÃO entra na etapa 1 nem é cortada.
 * "Pronto" só existe depois das três verificações: texto bom, auditoria de
 * layout na versão atual, nenhuma folha dupla confirmada e nenhuma dúvida.
 */

export const CURRENT_LAYOUT_AUDIT_VERSION = 2;

function count(value) {
  return Math.max(0, Math.trunc(Number(value) || 0));
}

export function classifyPdfAudit(book = {}, audit = null) {
  const ocrStatus = audit && audit.ocrStatus ? String(audit.ocrStatus) : 'unchecked';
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
  const needsAiText = ocrStatus === 'needs_ai' || needsOcr;
  const uncertainSpread = uncertainSpreadPagesCount > 0;

  const stage1RotatedSpread = rotatedSpreadPagesCount > 0;
  const stage2DoublePages = hasSpreadPages;
  const stage3NativeOcr = needsAiText;
  const separatorQueue = layoutChecked && hasSpreadPages;
  // Dúvida e falta de OCR/texto vão para a IA gratuita. Folha dupla
  // confirmada vai primeiro ao separador conservador, não à IA.
  const aiQueue = needsAiText || uncertainSpread;
  const needsLayoutFix = hasSpreadPages || uncertainSpread;
  const pendingLayoutCheck = Boolean(audit && ocrStatus !== 'unchecked' && !layoutChecked);
  const ready = Boolean(
    textReady && layoutChecked && !hasSpreadPages && !uncertainSpread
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
    aiQueue,
    needsLayoutFix,
    textReady,
    ready
  };
}
