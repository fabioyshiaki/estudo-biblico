// Reexportação de transição (lote A21a): o motor de classificação de
// layout PDF 100% local/off-line mora agora em formats/pdf/ (não é IA).
// Importadores antigos seguem funcionando; exclusão deste arquivo fica
// pendente (snapshot não exclui) após todos migrarem.
export * from '../formats/pdf/library-pdf-layout-classification.js';
