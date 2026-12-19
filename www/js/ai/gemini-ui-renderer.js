// Reexportação de transição (lote A21b): o renderizador de UI das
// respostas Gemini mora agora em ui/. Importadores antigos seguem
// funcionando; exclusão deste arquivo fica pendente (snapshot não
// exclui) após todos migrarem.
export * from '../ui/gemini-ui-renderer.js';
