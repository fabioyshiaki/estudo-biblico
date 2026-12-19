// Reexportação de transição (lote A21b): o separador de PDF 100%
// local/off-line (sem IA) mora agora em formats/pdf/. Importadores
// antigos seguem funcionando; exclusão deste arquivo fica pendente
// (snapshot não exclui) após todos migrarem.
export * from '../formats/pdf/library-split-pdf-offline.js';
