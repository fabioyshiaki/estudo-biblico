import { LOCAL_CORRECTION_FAILED_MSG, SEPARATOR_FAILED_MSG, AUDIT_FAILED_MSG, cleanStatusMsg, cleanLogEntry, BATTERY_OPT_PROMPT_KEY, AUDIT_FILE_TIMEOUT_MS, withFileTimeout, BOOK_WATCHDOG_MS, withBookWatchdog, NATIVE_AUDIT_BG_KIND, FETCH_PAGE_SIZE, jobState, auditRuntime, jobListeners, normalizePdfPathKey, getPdfOcrAuditJobState, subscribePdfOcrAuditJob, notifyJobListeners, recordLiveAuditUpdate, pushJobLog, recordCorrectionUpdate, pushSummaryLog, recordPreservedBookNote, formatAttemptProgress, lastProgressNotifyAt, lastProgressStage, notifyProgressThrottled, correctionSummaryOf, applySummaryToResult, validateGeneratedPdf } from './pdf-audit-state-store.js';
import { ensureNativeAuditBgTaskAttached, applyNativeAuditSnapshot, syncNativePdfAuditStatus, ensureNativeAuditHooks, promptBatteryExemptionOnceIfNeeded, pausePdfOcrAuditJob, resumePdfOcrAuditJob, stopPdfOcrAuditJob } from './pdf-audit-native-sync.js';
import { fetchAllLibraryPdfsFallback, auditDataset, auditDatasetInFlight, auditDatasetGeneration, invalidatePdfAuditListCache, invalidateCorrectedBooksCountCache, auditDatasetIsFresh, yieldToMainThread, fetchAuditDataset, normalizePersonalFilter, matchesPersonalFilter, matchesSearchQuery, emptyAuditCounts, countAuditItems, filterAndCountAuditItems, getCachedPdfBooksWithAudit, loadPdfBooksWithAudit, startOfflinePdfAuditScan } from './pdf-audit-scan-runner.js';
import { recordSeparatorResult, runSeparatorForBook, runSeparatorForBookInner, startSpreadSeparatorForBook, startSpreadSeparatorBatch, startFixOrientationAndSpreadsBatch, startSplitDoublePagesBatch, recordLocalCorrectionResult, runLocalCorrectionForBook, runLocalCorrectionForBookInner, beginLocalCorrectionJob, finishLocalCorrectionJob, isLocalStoppedError, startLocalCorrectionForBook, startLocalCorrectionBatch, SINGLE_VERTICAL_MSG, startOfflineOcrBatch, startFixVerticalTextBatch } from './pdf-local-correction-runner.js';
import { runReviewForBook, runReviewForBookInner, startReviewCorrectedForBook, startReviewCorrectedBatch } from './pdf-corrected-reviewer-runner.js';
export { startReviewCorrectedForBook, startReviewCorrectedBatch };
export { startSpreadSeparatorForBook, startSpreadSeparatorBatch, startFixOrientationAndSpreadsBatch, startSplitDoublePagesBatch, startLocalCorrectionForBook, startLocalCorrectionBatch };
export { invalidatePdfAuditListCache, invalidateCorrectedBooksCountCache, getCachedPdfBooksWithAudit, loadPdfBooksWithAudit, startOfflinePdfAuditScan };
export { startOfflineOcrBatch, startFixVerticalTextBatch };
export { syncNativePdfAuditStatus, pausePdfOcrAuditJob, resumePdfOcrAuditJob, stopPdfOcrAuditJob };
export { normalizePdfPathKey, getPdfOcrAuditJobState, subscribePdfOcrAuditJob };
/**
 * Motor das três tarefas preliminares de PDFs da Biblioteca, nesta ordem:
 * 1) folha dupla girada na vertical (girar primeiro);
 * 2) páginas duplas confirmadas (separar depois, com salvaguardas);
 * 3) verificar OCR/texto nativo (o que faltar é corrigido LOCALMENTE).
 * Página simples com texto vertical não entra na etapa 1 nem é cortada.
 * "Pronto" só depois das três verificações.
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Suporta acervos acima de 8.000 PDFs (até 200.000 itens).
 * - No APK Android, a Auditoria Off-line (`startOfflinePdfAuditScan`) roda em thread Java nativa
 *   dentro do `AiBackgroundService`, continuando sem pausar ao sair do app ou desligar a tela.
 * - Folha dupla confirmada vai ao separador conservador; dúvida, sem OCR e
 *   falhas de texto vão à correção 100% local (OCR off-line com camada de
 *   texto invisível sobre a imagem original). Esse é o padrão e nada dele
 *   é enviado para IA. Dúvida persistente após o algoritmo tentar fica
 *   elegível à ferramenta manual (manualEligible). Pipeline local em
 *   estágios ordenados: orientação → divisão → deskew fino → caixa de
 *   conteúdo/margens → limpeza só-para-OCR → OCR local. Sem IA, sem exceção.
 * - Validação de saída: PDF gerado sem camada de texto esperada ou com
 *   folha dupla restante/em dúvida é correção PARCIAL relatada com
 *   contagens — não vira pronto, não zera pendências no estado e o
 *   original não some como completo. O PDF gerado é reverificado
 *   (reauditoria) e pendência encontrada rebaixa o veredito a parcial.
 */

import { appLogger } from '../../core/logger.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';

// Toda mensagem vinda do nativo/ponte passa pelo saneador antes de virar
// status, log, nota do cartão ou toast: pt-BR intacta, exceção crua vira
// explicação em pt-BR (detalhe técnico só no console).
import { eventBus, EVENTS } from '../../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from '../../ai/ai-background-controller.js';
import {
  isNativePdfAuditAvailable,
  bindNativeAuditUpdateListener,
  startNativePdfAudit,
  pauseNativePdfAudit,
  resumeNativePdfAudit,
  stopNativePdfAudit,
  getNativePdfAuditStatus,
  isBatteryOptimizationIgnored,
  requestIgnoreBatteryOptimizations
} from '../../ai/ai-background-native.js';
import {
  queryLibraryBooks,
  listPdfBooksForAudit
} from '../library-service.js';
import {
  classifyPdfAudit,
  summarizePdfCorrectionResult,
  mergeOutputAuditIntoSummary,
  CURRENT_LAYOUT_AUDIT_VERSION
} from './library-pdf-layout-classification.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  splitDoublePagesToNewPdf,
  markPdfAuditStatus,
  listPdfAuditStatuses,
  correctPdfLocally,
  reviewCorrectedPdf,
  isCorrectedPdfBook,
  getPdfReviewedBadge,
  getPdfReviewedBadgeMap,
  controlLocalPdfCorrection,
  getEffectivePdfOutputDir,
  extractPdfTextPages
} from '../library-pdf-ocr-service.js';

// Watchdog por livro: sem nenhum progresso por 180s, o livro é marcado
// com erro e o lote segue (Contrato §4.7). É inatividade, não teto
// total: livro grande que continua progredindo nunca é cortado.
 // teto nativo do queryBooks (reserva paginada)

// Estado mutável compartilhado entre estado, sincronização nativa e
// executores (lote A25g): um objeto só, mesmas variáveis de antes.
// Log de correção/revisão: linha curta própria (logHeadline) e detalhe
// agrupado completo só no expandido. Parcial é aviso, não erro vermelho.
// Erro do revisor/correção (inclusive app fechado/falha do nativo):
// nada some — classificação, filas e corrigido anterior ficam como
// estavam; só a nota do cartão ganha o erro em pt-BR com próximo passo.
// Progresso do ciclo refazer-analisar-refazer: a etapa do nativo já pode
// vir como "Tentativa 2 de 3: análise achou X, refazendo com Y"; se vier
// só o número da tentativa, o prefixo é montado aqui. Nunca duplicar.
// Veredito completo × parcial do retorno (serviço já resume; reserva
// aqui para retorno antigo sem resumo, com o contexto da auditoria).
/**
 * Reauditoria do PDF gerado antes de declarar completo: folha dupla
 * restante/em dúvida, falta de texto/OCR ou página falha na saída
 * rebaixam o veredito a parcial com relato. Falha da reverificação não
 * inventa sucesso nem derruba o que o nativo confirmou com contagens.
 */
// ============================================================================
// SINCRONIZAÇÃO COM O WORKER NATIVO DA AUDITORIA OFF-LINE (FOREGROUND SERVICE)
// ============================================================================

// ============================================================================
// CARREGAMENTO DA LISTA (escala real: 23-25 mil PDFs)
// Causa da lentidão antiga: paginar queryBooks de 200 em 200 eram 115
// chamadas sequenciais à ponte, e CADA página refazia no SQLite o
// COUNT(*) + varredura com ORDER BY título (temp b-tree) + OFFSET
// crescente, trazendo linhas largas (description/meta_ai_note). Com
// correção rodando em segundo plano disputando CPU, a lista ficava em
// "Carregando auditoria dos PDFs..." sem mostrar nada.
// Agora: uma única consulta nativa enxuta (listPdfBooksForAudit) +
// lista de auditoria em paralelo, classificação em lotes que cedem a
// thread principal (lista parcial utilizável enquanto o resto entra),
// conjunto cacheado em memória e filtro Pessoal/busca aplicados no JS
// sobre o cache — digitar na busca ou trocar a classificação não vai
// mais ao nativo. APK antigo sem o método cai para a paginação
// (600/página, teto nativo, 3 em paralelo), nunca quebra a tela.
// ============================================================================

// Conjunto completo (todos os PDFs visíveis já classificados) em
// memória. A tela pode mostrar este retrato na hora ao reabrir e
// revalidar em segundo plano; busca/classificação filtram daqui.
// Invalida quando o catálogo muda (correção/revisão/manual/reset
// mexem no catalogMutatedSeq ou chamam invalidatePdfAuditListCache)
// ou após 2 minutos. Atualização ao vivo de um livro altera o mesmo
// objeto compartilhado, então o retrato acompanha sem recarregar.
// Nome antigo mantido: quem invalidava a contagem de corrigidos
// (manual/reset) agora invalida o conjunto inteiro da lista.
// Mesma semântica do queryBooks nativo (includeSubgroups): a
// classificação exata, subgrupo dela, ou qualquer classificação
// registrada em all_categories igual/abaixo dela.
// Mesma semântica da busca nativa: cada palavra precisa aparecer em
// algum campo (título, autor, gênero, assunto, editora, ano/sem data,
// nome do arquivo ou classificação). O texto de busca de cada livro é
// montado uma vez e reaproveitado a cada tecla.
// Uma passada linear sobre os itens já classificados: contadores sem
// reclassificar nem varredura quadrática.
/**
 * Retrato em memória da lista (se já carregada uma vez), filtrado na
 * hora. A tela mostra isto imediatamente ao reabrir — inclusive com
 * correção rodando em segundo plano — e revalida atrás, sem deixar a
 * lista vazia em "Carregando...".
 */
/**
 * Carrega os PDFs da Biblioteca cruzados com a auditoria off-line.
 * Com o conjunto fresco em memória, responde do cache (busca e
 * classificação filtram no JS). forceRefresh busca de novo no nativo
 * (filas de lote usam isto: a fila nunca nasce de retrato velho).
 * onProgress recebe a lista parcial utilizável durante a primeira
 * classificação de um acervo grande.
 */
// ============================================================================
// 1. VARREDURA OFF-LINE DE AUDITORIA (OCR + TEXTO VERTICAL + PÁGINAS DUPLAS)
// ============================================================================

// ============================================================================
// 2. ETAPAS 1 E 2 — SEPARADOR CONSERVADOR DE PÁGINAS DUPLAS CONFIRMADAS
// Etapa 1: folha dupla girada na vertical (girar primeiro).
// Etapa 2: separar esquerda/direita depois da confirmação das duas metades.
// Página simples com texto vertical nunca é virada nem cortada. Folha
// duvidosa fica inteira e vai para correção local/manual (etapa 3/dúvida).
// ============================================================================

// ============================================================================
// 4. CORREÇÃO 100% LOCAL (SEM IA) — DÚVIDA, SEM OCR E FALHAS DE TEXTO
// Reaproveita a auditoria já feita (livros antes marcados para a IA entram
// direto na fila local, sem reauditar do zero). O nativo separa duplas
// confirmadas e aplica OCR local com camada invisível sobre a imagem
// original, registrando a tentativa: persistindo dúvida/falha, o livro
// fica manualEligible para a UI oferecer a ferramenta manual.
// ============================================================================

/** Correção local de um livro (dúvida/sem OCR/falhas), sem enviar para IA. */
/**
 * Correção local em lote para a fila de dúvida/sem OCR (antes "Enviar p/
 * IA"). `limit` segue o limite de lote da tela (0 = contínuo/todos).
 * Progresso por livro e por página; pausar/parar valem entre páginas e
 * entre livros, em segundo plano sem travar a interface.
 */
// ============================================================================
// 5. REVISOR DOS CORRIGIDOS
// Somente livros que já passaram pela correção (virar duplas, duplas,
// OCR) — nunca a biblioteca inteira. Confere o PDF gerado página por
// página, tenta reparar a partir do original vinculado em ciclo
// limitado e só o não resolvido vai para a edição manual com
// folha/motivo. Reparo que não melhora é descartado pelo nativo.
// ============================================================================

/** Revisa um livro já corrigido (individual). */
/** Revisa em lote somente os corrigidos do filtro (nunca o acervo todo). */
// FIM library-pdf-ocr-audit-engine.js
