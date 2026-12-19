// Reexportação de transição (lote A21a): o motor de auditoria PDF/OCR
// 100% local/off-line (sem IA, decisão do Fabio) mora agora em
// formats/pdf/. Importadores antigos seguem funcionando; exclusão
// deste arquivo fica pendente (snapshot não exclui) após todos migrarem.
export * from '../formats/pdf/library-pdf-ocr-audit-engine.js';
