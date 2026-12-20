import { MAC_APPS, MAC_HIERARCHY, MAC_LEGACY_FUNCTION_APP, MAC_FONTES_SOURCE_SECTION, macSectionScopeOk, macSubFunctionsFor, isModuleSectionSource, macFindSubFunction, macEntryFor, MAC_EXCLUDED_SOURCE_IDS, RE_LOWFAT_NODE_ID, escapeHtml, formatIntPt, formatProgressMetrics, isRawNumericIdentifier, extractFirstLnCode, parseNodeIdBcv, formatSentenceSpanPt, buildDiffInlineTextHtml, copyTextSafe, triggerJsonDownload } from './macula-panel-config.js';
import { detectSyntaxTreeVerseSpan, pruneTreeToVerse, renderLowfatNodeHtml } from './macula-panel-tree.js';
import { ensureMaculaPanelStyles } from './macula-panel-styles.js';
import { createMaculaTranslationDrawer } from './macula-panel-translation-drawer.js';
import { createMaculaPanelSections } from './macula-panel-sections.js';
export { ensureMaculaPanelStyles };
/**
 * Painel Linguístico Unificado do Texto Original (AT + NT — 66 livros, 100% off-line + Tradutor PT-BR em Lote
 * + Seletor Modular de Fontes/Escolas Independentes por Autor + Crítica Textual Destacada).
 * Reutilizável no Leitor Bíblico (`reader-view.js`), na Mesa Exegética
 * (`exegesis-replica-readers.js`) e na ponte com a IA Gemini (`gemini-studio-modal.js`).
 *
 * Melhorias consolidadas (Blocos 21E + 22B + 23B + 24B + 25B + 26B + 27B + 28B + 31C — Grupos A, B e D: Sistema Sacrificial Bíblico):
 * - Crítica Textual da Clear-Bible (`SBLGNT × Nestle 1904`) no mesmo padrão visual de cartões
 *   de variantes do STEPBible + destaque inline palavra por palavra nos dois textos completos
 *   + botão `Inspecionar` saltando direto para a palavra no Interlinear.
 * - Suporte a abertura direta a partir do menu unificado de etiquetas por fonte:
 *   `initialSourceId`, `initialTab`, `initialSubTab`, `initialRecension` e `focusSection`.
 * - Sincronização completa dos modos (`PT-BR | Ambos | Original`) e invalidação de cache
 *   para Clear-Bible, Septuaginta (`CenterBLC`), STEPBible (`Tyndale House`),
 *   Peshitta (`ETCBC`), BibCrit (`Jossifresben`), BHSA (`ETCBC`), OpenText (`OpenText.org`),
 *   BDB Raízes (`Open Scriptures`), Papéis Cognitivos (`C. H. Jensen`),
 *   Nestle 1904 TF (`CenterBLC`) e Sistema Sacrificial Bíblico (`biblical_sacrifices.db`).
 * - Prompt de IA dedicado para cada fonte, preservando isolamento total de autoria.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference, getBookName } from '../core/canon.js';
import {
  getMaculaVerseBundle,
  getMaculaStatus,
  getGreekSynonymsForLemma,
  searchMaculaOccurrences,
  buildMaculaAiGroundingText,
  clearMaculaCache,
  computeGreekEditionDiffSegments
} from '../formats/macula-service.js';
import {
  translateSyntaxRolePt,
  translateSyntaxNodeTypePt,
  formatGlossByDisplayMode,
  getSyntaxDepthColor,
  SYNTAX_DEPTH_COLORS
} from '../formats/macula-pt-labels.js';
import {
  getMaculaPtCacheStats,
  getAllMaculaPtDisplayModes,
  setMaculaPtDisplayMode,
  setAllMaculaPtDisplayModes,
  exportMaculaPtCacheJson,
  importMaculaPtCacheJson
} from '../formats/macula-pt-cache.js';
import {
  ensureFontesOriginaisPtLoaded,
  getFontesOriginaisPtState
} from '../formats/fontes-originais-pt-service.js';
import {
  getExternalDbsForBook,
  clearExternalDbsCache
} from '../formats/external-dbs-service.js';
import { clearStepBibleCache, getStepBibleVerseBundle } from '../formats/stepbible-service.js';
import { clearPeshittaCache } from '../formats/peshitta-service.js';
import { clearBibCritCache, getBibCritVerseBundle } from '../formats/bibcrit-service.js';
import { clearBhsaCache, getBhsaVerseBundle } from '../formats/bhsa-service.js';
import { clearOpenTextCache, getOpenTextVerseBundle } from '../formats/opentext-service.js';
import { clearHebrewLexiconCache, getHebrewLexiconVerseBundle } from '../formats/hebrew-lexicon-service.js';
import { clearChJensenCache, getChJensenVerseBundle } from '../formats/chjensen-service.js';
import { clearCenterBlcN1904Cache, getCenterBlcN1904VerseBundle } from '../formats/centerblc-n1904-service.js';
import { clearSacrificesCache } from '../formats/sacrifices-service.js';
import {
  ensureExternalDbsPanelStyles,
  createExternalDbPanelController
} from './external-dbs-panel-view.js';
import {
  loadAcaiEntidades,
  loadAcaiVersiculos,
  acaiDadosDoVersiculo,
  ponto5Code,
  ponto5RefLabel
} from '../formats/ponto5-bancos.js';
import { acaiVersiculoHtml } from './visual-studio-ponto5.js';
import {
  RETORICA_SOURCE_ID,
  loadRetoricaApocalipse,
  clearRetoricaApocalipseCache,
  retoricaUnidadeDoVersiculo,
  formatRetoricaPercentual
} from '../formats/retorica-apocalipse-service.js';
import {
  RENDER_PT_SOURCE_ID,
  getRenderizacoesDoStrong,
  buscarLexemasPorPortugues
} from '../formats/renderizacoes-pt-service.js';
import {
  createFontesNovasSections,
  FONTES_NOVAS_SOURCES,
  FONTES_NOVAS_SECTIONS
} from './fontes-novas-sections.js';

// Design 1 aprovado por Fabio em 16/12/2026 ("design 1, pode
// aplicar"): o Texto Original é dividido em aplicações dentro da
// Exegese, coluna única com seções recolhíveis. Em 18/12/2026 o
// Fabio pediu organização melhor: Fontes Originais (as fontes
// interlineares no original — Septuaginta, STEPBible, Peshitta,
// BHSA, OpenText e Nestle 1904, antes pílulas dentro do Interlinear)
// e Renderizações (como traduções em português renderizam o lexema,
// antes seção do Texto Original) viram aplicações independentes,
// fora do Texto Original, reaproveitando os mesmos painéis e dados
// (nada duplicado). Versículo e palavra selecionada são
// compartilhados entre todas (sharedState da Exegese). Dentro de
// cada aplicação ficam só as seções daquela tarefa e o seletor de
// fonte que ela precisa; sem fileiras função→subfunção→fonte.
// Trocar de aplicação é só pelo menu da primeira caixa do topo da
// Exegese: sem faixa de atalhos no rodapé (removida a pedido do
// Fabio em 19/12/2026 — duplicava o menu). No rodapé ficam só
// Explicar na IA/Copiar dados. "Traduzir e IA" NÃO é aba:
// Traduzir PT-BR e Fontes instaladas vivem no menu ⋮ das aplicações
// na Exegese. Sacrifícios fica no Estúdio Visual; Gramática
// Unificada registrada em Fontes instaladas, sem dados apagados.
// Mesmo recurso da mesma fonte só um; fontes/conteúdos diferentes
// mantidos e etiquetados.
// Seções de cada aplicação (cada recurso em uma aplicação só).
// Painéis inseparáveis (interlinear + inspetor + ocorrências:
// STEPBible, Septuaginta, Peshitta, BHSA, OpenText, Nestle 1904)
// ficam na aplicação da palavra, sem repetir o painel; verbete e
// ocorrências dessas fontes continuam dentro do próprio
// interlinear. Recensões da Septuaginta têm seção própria em
// Variantes e Versões, abrindo o painel dela com o seletor de
// recensão preservado.
// Entradas antigas (funções salvas/menus) caem na aplicação certa.
// Fonte interlinear no original -> seção dela em Fontes Originais.
// Escopo por livro das seções de módulo: 'at' = 1–39 (HOTTP),
// 'nt-canon' = 40–66 (CNTR), 'lxx' = AT + deuterocanônicos que o
// módulo LXXMorfologia cobre (67–74 no mapa do serviço).
// Fonte de seção de módulo .ebapp (retórica, renderizações, fontes
// novas): tela própria, sem painel externo e sem macula_bible.db.
// Caminho função → subfunção para uma entrada (etiqueta, menu ou
// abertura direta), a partir da fonte/sub-aba/seção pedidas.
let activeMaculaPanelClose = null;

/**
 * Mantida exportada por compatibilidade; o Leitor e a Exegese agora usam prioritariamente
 * `buildVerseOriginalSourcePillsHtml` (1 etiqueta limpa por fonte + menu de recursos).
 */
export function buildVerseMaculaBadgeHtml(
  verseNum,
  {
    speakers = [],
    conditionals = [],
    diffKind = '',
    showAlwaysOpen = false,
    extraPills = []
  } = {}
) {
  const pills = [];

  if (Array.isArray(speakers) && speakers.length) {
    const deepest = speakers[speakers.length - 1];
    const trail = speakers.map((s) => s.speakerLabelPt).join(' → ');
    const maxLen = deepest.speakerDisplayMode === 'both' ? 28 : 18;
    const shortName = deepest.speakerLabelPt.length > maxLen
      ? `${deepest.speakerLabelPt.slice(0, maxLen - 2)}…`
      : deepest.speakerLabelPt;
    const nestTag = deepest.nestingLevel > 1 ? ` N${deepest.nestingLevel}` : '';
    const title = `Falante no versículo: ${trail} (toque para abrir o Texto Original)`;
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--spk" ` +
        `style="--spk-col:${escapeHtml(deepest.speakerColor || '#2563eb')};" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="discourse" ` +
        `title="${escapeHtml(title)}">${escapeHtml(shortName)}${nestTag}</button>`
    );
  }

  if (Array.isArray(conditionals) && conditionals.length) {
    const first = conditionals[0];
    const title = `${first.classLabelPt}: ${first.translationHintPt}`;
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--cond" ` +
        `style="--cond-col:${escapeHtml(first.classColor || '#059669')};" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="discourse" ` +
        `title="${escapeHtml(title)}">Se (${escapeHtml(first.classShortPt)})</button>`
    );
  }

  if (diffKind) {
    const title = 'Diferença textual entre SBLGNT e Nestle 1904 neste versículo';
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--diff" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="discourse" ` +
        `title="${escapeHtml(title)}">&Delta; SBL/N1904</button>`
    );
  }

  if (Array.isArray(extraPills) && extraPills.length) {
    const allowedVariants = new Set(['syntax', 'grammar', 'discourse', 'semantic']);
    for (const ep of extraPills) {
      if (!ep || !ep.label) continue;
      const variant = allowedVariants.has(ep.variant) ? ep.variant : 'grammar';
      const customBg = ep.color ? ` style="--pill-bg:${escapeHtml(ep.color)};background:${escapeHtml(ep.color)};"` : '';
      const tab = ep.tab || 'interlinear';
      const title = ep.title || ep.label;
      pills.push(
        `<button type="button" class="v-macula-pill v-macula-pill--${variant}"${customBg} ` +
          `data-macula-verse="${Number(verseNum)}" data-macula-tab="${escapeHtml(tab)}" ` +
          `title="${escapeHtml(title)}">${escapeHtml(ep.label)}</button>`
      );
    }
  }

  if (showAlwaysOpen && !pills.length) {
    pills.push(
      `<button type="button" class="v-macula-pill v-macula-pill--open" ` +
        `data-macula-verse="${Number(verseNum)}" data-macula-tab="interlinear" ` +
        `title="Abrir análise do Texto Original (AT/NT)">Original</button>`
    );
  }

  if (!pills.length) return '';
  return `<span class="v-macula-bar">${pills.join('')}</span>`;
}

export function closeMaculaVersePanel() {
  if (typeof activeMaculaPanelClose === 'function') {
    const fn = activeMaculaPanelClose;
    activeMaculaPanelClose = null;
    fn();
  }
}

/**
 * Abre o Painel do Texto Original para qualquer versículo dos 66 livros, com suporte
 * nativo à alternância isolada entre a base Clear-Bible e bancos independentes por autor
 * instalados em `EstudoBiblico/Bancos/<Autor>/`, além de entrada direta em sub-abas/seções
 * a partir do menu das etiquetas unificadas no versículo.
 */
export function mountMaculaVersePanel({
  containerEl,
  ...rest
} = {}) {
  if (!containerEl) return null;
  return openMaculaVersePanel({
    ...rest,
    hostEl: containerEl
  });
}

export function openMaculaVersePanel({
  hostEl = null,
  book = 1,
  chapter = 1,
  verse = 1,
  initialTab = 'interlinear', // 'interlinear' | 'syntax' | 'participants' | 'discourse'
  initialApp = '',            // 'palavra' | 'frase' | 'variantes' (três aplicações do Design 1)
  initialFunction = '',       // legado: função antiga cai na aplicação correspondente
  initialSubFunction = '',    // subfunção dentro da função (ex.: 'interlinear' | 'critica' | 'nomes')
  initialSourceId = 'clear_bible',
  initialSubTab = '',         // ex.: 'interlinear' | 'criticism' | 'names' (STEPBible) | 'discourse' (BHSA / OpenText) | 'verse' | 'search' (BDB Raízes) | 'roles' | 'aktionsart' | 'locdir' | 'participles' | 'collo' (C. H. Jensen) | 'interlinear' | 'syntax' | 'synopsis' (Nestle 1904 TF) | 'verse' | 'types' | 'consult' | 'calculator' | 'history' | 'context' (Sistema Sacrificial)
  initialRecension = '',      // ex.: 'A' | 'B' | 'OG' | 'Th' (Septuaginta LXX)
  focusSection = '',          // 'speakers' | 'conditionals' | 'criticism' (Clear-Bible)
  onLookupDictionary = null,
  onNavigateVerse = null,
  onAskAiWithGrounding = null,
  onOpenInboxSetup = null,
  onOpenConstructions = null, // inspetor -> Construções Gramaticais (Item 17)
  onOpenConnectives = null,   // Frase e Discurso -> Laboratório de Conectivos (Item 18)
  onOpenSyntaxPunctuation = null, // Frase e Discurso -> Sintaxe e Pontuação (Item 12)
  onOpenRhetoric = null,      // Frase e Discurso -> Estúdio Visual · Estrutura Retórica (Item 20)
  onOpenWordBiography = null, // inspetor -> Biografia da Palavra (Item 9)
  onOpenResource = null,      // EE-4: atalhos para aplicações irmãs do Estudo
  sharedState = null          // { selectedTokenIdx, selectedToken } compartilhado entre as aplicações
} = {}) {
  const isEmbedded = Boolean(hostEl);
  if (!isEmbedded) {
    closeMaculaVersePanel();
  }
  ensureMaculaPanelStyles();
  // Traduções prontas do módulo (sem IA): carrega em paralelo à abertura.
  ensureFontesOriginaisPtLoaded().catch(() => {});

  let b = Number(book) || 1;
  let c = Number(chapter) || 1;
  let v = Number(verse) || 1;
  let isNT = b >= 40;

  let activeSourceId = String(initialSourceId || 'clear_bible').trim() || 'clear_bible';
  let pendingInitialSubTab = String(initialSubTab || '').trim();
  let pendingInitialRecension = String(initialRecension || '').trim();
  let pendingFocusSection = ['speakers', 'conditionals', 'criticism'].includes(focusSection)
    ? focusSection
    : '';
  let activeFocusSection = pendingFocusSection;

  let externalDbs = [];
  let activeTab = ['interlinear', 'syntax', 'participants', 'discourse'].includes(initialTab)
    ? initialTab
    : 'interlinear';
  if (activeSourceId === 'clear_bible' && pendingFocusSection) {
    activeTab = 'discourse';
  }

  // Sacrifícios mora no Estúdio Visual; Gramática Unificada não tem
  // análise do versículo. Entradas antigas apontando para eles caem
  // numa função válida (Sacrifícios mostra o atalho para o Estúdio).
  let pendingOpenTranslation = false;
  let pendingSacrificesRedirect = activeSourceId === 'biblical_sacrifices';
  if (MAC_EXCLUDED_SOURCE_IDS.has(activeSourceId)
    || (activeSourceId === RETORICA_SOURCE_ID && b !== 66)) {
    activeSourceId = 'clear_bible';
  }
  const initialEntry = macEntryFor({
    sourceId: initialSourceId,
    tab: activeTab,
    subTab: pendingInitialSubTab,
    focusSection: pendingFocusSection,
    functionId: initialApp || initialFunction,
    subFunctionId: initialSubFunction
  }, isNT, b);
  let activeFunction = initialEntry.functionId;
  let activeSubFunction = initialEntry.subFunctionId;
  // Visão aberta pelo menu ⋮ ('' | 'traduzir-pt' | 'fontes'); não é
  // função e não aparece na linha de abas.
  let overflowView = '';
  // Seção recolhida pelo toque no cabeçalho aberto: nenhuma seção
  // aberta e a lista volta à ordem original. Preservado ao trocar
  // de versículo/palavra/fonte.
  let sectionClosed = false;
  let pendingSectionScroll = false;
  // Disponibilidade por seção na passagem atual (pedido do Fabio:
  // recurso sem nada a mostrar não aparece entre as opções).
  // Desconhecido/erro de sondagem = visível (erro aparece ao abrir,
  // nunca some como se fosse vazio). Cache por passagem+aplicação.
  const sectionAvailCache = new Map();
  let sectionAvail = {};
  let sectionAvailKey = '';
  let sectionAvailProbingKey = '';
  if (initialFunction === 'traduzir') {
    if (initialSubFunction === 'fontes') {
      overflowView = 'fontes';
    } else {
      // gaveta de tradução abre junto (showTrDrawer declarado abaixo)
      pendingOpenTranslation = true;
      overflowView = 'traduzir-pt';
    }
  }

  let activeEdition = isNT ? 'SBLGNT' : 'WLC';
  let bundle = null;
  let dbStatus = null;
  let acaiState = { loading: false, entidades: null, versiculos: null, error: null };
  let retoricaState = { loading: false, dados: null, error: null };
  let renderPtState = { chave: '', loading: false, rows: null, error: null, busca: '', buscaRows: null, buscaLoading: false };
  // Seções das fontes novas (UBS/CNTR/Orientais/LXX Rahlfs): estado
  // próprio em fontes-novas-sections.js, redesenha pelo render().
  const fontesNovas = createFontesNovasSections({
    escapeHtml,
    formatReference,
    onUpdate: () => { if (!destroyed) render(); }
  });
  let loading = true;
  // EE-4: seleção manual do usuário nunca é trocada pela
  // pré-seleção automática de Renderizações.
  let manualTokenSelection = false;
  let selectedTokenIdx = sharedState && Number.isFinite(Number(sharedState.selectedTokenIdx)) ? Math.max(0, Number(sharedState.selectedTokenIdx)) : 0;
  function syncSharedSelection() {
    if (!sharedState) return;
    sharedState.selectedTokenIdx = selectedTokenIdx;
    const tok = bundle && bundle.tokens ? bundle.tokens[selectedTokenIdx] : null;
    if (tok) {
      sharedState.selectedToken = {
        lemma: tok.lemma, strong: tok.strong, surface: tok.surface,
        translit: tok.translit,
        gloss: tok.glossCombined || tok.glossDisplay || ''
      };
    }
  }
  let pendingInspectTarget = null; // { wordIdx, surface }
  let highlightedParticipantRef = '';
  let syntaxVerseOnly = false;
  let synonymState = { lemma: '', loading: false, data: null };
  let occState = { label: '', loading: false, items: null, kind: '' };

  // Estado da Central de Tradução PT-BR em Lote + Modos de Exibição (Clear-Bible + LXX + STEPBible + Peshitta + BibCrit + BHSA + OpenText + BDB Raízes + C. H. Jensen + Nestle 1904 TF + Sistema Sacrificial Bíblico)
  let showTrDrawer = false;
  let trInspect = null;
  let trInspectLoading = false;
  let lastInspectedScopeKey = '';
  let trBusy = false;
  let trStatusText = '';
  let trErrorText = '';
  let trAbort = null;
  let destroyed = false;
  // Guardas de corrida (lote A17b): versículo/fonte lento anterior
  // nunca sobrescreve o atual. bundleSeq protege a atribuição do
  // pacote Clear-Bible; sourceSeq + fila serializam as cargas de
  // fonte externa (pedido velho ainda na fila é descartado).
  let bundleSeq = 0;
  let sourceSeq = 0;
  let sourceChain = Promise.resolve();
  function queueSourceLoad(seq, fn) {
    const run = sourceChain.then(async () => {
      if (destroyed || seq !== sourceSeq) return;
      await fn();
    });
    sourceChain = run.catch(() => {});
    return run;
  }

  // Host das partes extraídas do painel (lote A25a): getters/setters
  // sobre as mesmas variáveis e ajudantes por referência; gaveta de
  // tradução e seções vivem em módulos próprios, comportamento intacto.
  const panelHost = {
    get b() { return b; }, set b(v) { b = v; },
    get c() { return c; }, set c(v) { c = v; },
    get v() { return v; }, set v(val) { v = val; },
    get isNT() { return isNT; }, set isNT(v) { isNT = v; },
    get activeSourceId() { return activeSourceId; }, set activeSourceId(v) { activeSourceId = v; },
    get pendingInitialSubTab() { return pendingInitialSubTab; }, set pendingInitialSubTab(v) { pendingInitialSubTab = v; },
    get pendingInitialRecension() { return pendingInitialRecension; }, set pendingInitialRecension(v) { pendingInitialRecension = v; },
    get pendingFocusSection() { return pendingFocusSection; }, set pendingFocusSection(v) { pendingFocusSection = v; },
    get activeFocusSection() { return activeFocusSection; }, set activeFocusSection(v) { activeFocusSection = v; },
    get externalDbs() { return externalDbs; }, set externalDbs(v) { externalDbs = v; },
    get activeTab() { return activeTab; }, set activeTab(v) { activeTab = v; },
    get pendingOpenTranslation() { return pendingOpenTranslation; }, set pendingOpenTranslation(v) { pendingOpenTranslation = v; },
    get pendingSacrificesRedirect() { return pendingSacrificesRedirect; }, set pendingSacrificesRedirect(v) { pendingSacrificesRedirect = v; },
    get activeFunction() { return activeFunction; }, set activeFunction(v) { activeFunction = v; },
    get activeSubFunction() { return activeSubFunction; }, set activeSubFunction(v) { activeSubFunction = v; },
    get overflowView() { return overflowView; }, set overflowView(v) { overflowView = v; },
    get sectionClosed() { return sectionClosed; }, set sectionClosed(v) { sectionClosed = v; },
    get pendingSectionScroll() { return pendingSectionScroll; }, set pendingSectionScroll(v) { pendingSectionScroll = v; },
    get sectionAvail() { return sectionAvail; }, set sectionAvail(v) { sectionAvail = v; },
    get sectionAvailKey() { return sectionAvailKey; }, set sectionAvailKey(v) { sectionAvailKey = v; },
    get sectionAvailProbingKey() { return sectionAvailProbingKey; }, set sectionAvailProbingKey(v) { sectionAvailProbingKey = v; },
    get activeEdition() { return activeEdition; }, set activeEdition(v) { activeEdition = v; },
    get bundle() { return bundle; }, set bundle(v) { bundle = v; },
    get dbStatus() { return dbStatus; }, set dbStatus(v) { dbStatus = v; },
    get acaiState() { return acaiState; }, set acaiState(v) { acaiState = v; },
    get retoricaState() { return retoricaState; }, set retoricaState(v) { retoricaState = v; },
    get renderPtState() { return renderPtState; }, set renderPtState(v) { renderPtState = v; },
    get loading() { return loading; }, set loading(v) { loading = v; },
    get selectedTokenIdx() { return selectedTokenIdx; }, set selectedTokenIdx(v) { selectedTokenIdx = v; },
    get pendingInspectTarget() { return pendingInspectTarget; }, set pendingInspectTarget(v) { pendingInspectTarget = v; },
    get highlightedParticipantRef() { return highlightedParticipantRef; }, set highlightedParticipantRef(v) { highlightedParticipantRef = v; },
    get syntaxVerseOnly() { return syntaxVerseOnly; }, set syntaxVerseOnly(v) { syntaxVerseOnly = v; },
    get synonymState() { return synonymState; }, set synonymState(v) { synonymState = v; },
    get occState() { return occState; }, set occState(v) { occState = v; },
    get showTrDrawer() { return showTrDrawer; }, set showTrDrawer(v) { showTrDrawer = v; },
    get trInspect() { return trInspect; }, set trInspect(v) { trInspect = v; },
    get trInspectLoading() { return trInspectLoading; }, set trInspectLoading(v) { trInspectLoading = v; },
    get lastInspectedScopeKey() { return lastInspectedScopeKey; }, set lastInspectedScopeKey(v) { lastInspectedScopeKey = v; },
    get trBusy() { return trBusy; }, set trBusy(v) { trBusy = v; },
    get trStatusText() { return trStatusText; }, set trStatusText(v) { trStatusText = v; },
    get trErrorText() { return trErrorText; }, set trErrorText(v) { trErrorText = v; },
    get trAbort() { return trAbort; }, set trAbort(v) { trAbort = v; },
    get destroyed() { return destroyed; }, set destroyed(v) { destroyed = v; },
    get bundleSeq() { return bundleSeq; }, set bundleSeq(v) { bundleSeq = v; },
    get sourceSeq() { return sourceSeq; }, set sourceSeq(v) { sourceSeq = v; },
    get sourceChain() { return sourceChain; }, set sourceChain(v) { sourceChain = v; },
    get ensuringSection() { return ensuringSection; }, set ensuringSection(v) { ensuringSection = v; },
    get pills() { return pills; },
    get isEmbedded() { return isEmbedded; },
    get initialEntry() { return initialEntry; },
    get sectionAvailCache() { return sectionAvailCache; },
    get fontesNovas() { return fontesNovas; },
    get backdrop() { return backdrop; },
    get extCtrl() { return extCtrl; },
    get hostEl() { return hostEl; },
    get book() { return book; },
    get chapter() { return chapter; },
    get verse() { return verse; },
    get initialTab() { return initialTab; },
    get initialApp() { return initialApp; },
    get initialFunction() { return initialFunction; },
    get initialSubFunction() { return initialSubFunction; },
    get initialSourceId() { return initialSourceId; },
    get initialSubTab() { return initialSubTab; },
    get initialRecension() { return initialRecension; },
    get focusSection() { return focusSection; },
    get onLookupDictionary() { return onLookupDictionary; },
    get onNavigateVerse() { return onNavigateVerse; },
    get onAskAiWithGrounding() { return onAskAiWithGrounding; },
    get onOpenInboxSetup() { return onOpenInboxSetup; },
    get onOpenConstructions() { return onOpenConstructions; },
    get onOpenConnectives() { return onOpenConnectives; },
    get onOpenSyntaxPunctuation() { return onOpenSyntaxPunctuation; },
    get onOpenRhetoric() { return onOpenRhetoric; },
    get onOpenWordBiography() { return onOpenWordBiography; },
    get onOpenResource() { return onOpenResource; },
    get sharedState() { return sharedState; },
    syncSharedSelection,
    queueSourceLoad,
    close,
    onKeyDown,
    clearAllSourceCaches,
    findExternalDbById,
    normalizeGreekMatch,
    resolveTokenIndexForDiffWord,
    getCurrentLxxScope,
    getCurrentStepScope,
    computeInspectionScopeKey,
    notifyReaderBadgesRefresh,
    currentSubFunction,
    visibleSubFunctions,
    computeClearAvailability,
    probeSectionAvailability,
    ensureOpenSectionVisible,
    subFunctionSourceEntry,
    isSourceAvailable,
    selectSource,
    openCurrentSubFunction,
    selectSubFunction,
    openInstalledSources,
    loadBundle,
    loadSynonymsFor,
    loadOccurrencesFor,
    buildSpeakersSectionHtml,
    render,
    bindEvents,
    get activeMaculaPanelClose() { return activeMaculaPanelClose; }, set activeMaculaPanelClose(v) { activeMaculaPanelClose = v; },
    get buildVerseMaculaBadgeHtml() { return buildVerseMaculaBadgeHtml; },
    get closeMaculaVersePanel() { return closeMaculaVersePanel; },
    get mountMaculaVersePanel() { return mountMaculaVersePanel; },
    get openMaculaVersePanel() { return openMaculaVersePanel; },
    openTranslation: (...args) => openTranslation(...args),
    refreshTranslationInspection: (...args) => refreshTranslationInspection(...args),
    applyDisplayModeChange: (...args) => applyDisplayModeChange(...args),
    runTranslationTask: (...args) => runTranslationTask(...args),
    handleExportTranslationsBackup: (...args) => handleExportTranslationsBackup(...args),
    handleImportTranslationsBackup: (...args) => handleImportTranslationsBackup(...args),
    buildModeSegmentedHtml: (...args) => buildModeSegmentedHtml(...args),
    buildTranslationDrawerHtml: (...args) => buildTranslationDrawerHtml(...args),
    buildTokensRibbonHtml: (...args) => buildTokensRibbonHtml(...args),
    buildInterlinearTabHtml: (...args) => buildInterlinearTabHtml(...args),
    buildSyntaxTabHtml: (...args) => buildSyntaxTabHtml(...args),
    buildParticipantsTabHtml: (...args) => buildParticipantsTabHtml(...args),
    buildClearBibleCriticismSectionHtml: (...args) => buildClearBibleCriticismSectionHtml(...args),
    buildConditionalsSectionHtml: (...args) => buildConditionalsSectionHtml(...args),
    buildDiscourseTabHtml: (...args) => buildDiscourseTabHtml(...args),
    buildSectionRowHtml: (...args) => buildSectionRowHtml(...args),
    buildOpenSectionHeaderHtml: (...args) => buildOpenSectionHeaderHtml(...args),
    buildSectionListHtml: (...args) => buildSectionListHtml(...args),
    buildRailHtml: (...args) => buildRailHtml(...args),
    buildSourcePillsHtml: (...args) => buildSourcePillsHtml(...args),
    buildInstalledSourcesHtml: (...args) => buildInstalledSourcesHtml(...args),
    ensureAcaiLoaded: (...args) => ensureAcaiLoaded(...args),
    buildAcaiSectionHtml: (...args) => buildAcaiSectionHtml(...args),
    ensureRetoricaLoaded: (...args) => ensureRetoricaLoaded(...args),
    buildRetoricaSectionHtml: (...args) => buildRetoricaSectionHtml(...args),
    buildRenderizacoesPtSectionHtml: (...args) => buildRenderizacoesPtSectionHtml(...args),
    buildClearFunctionHtml: (...args) => buildClearFunctionHtml(...args),
  };
  const maculaTranslationDrawer = createMaculaTranslationDrawer(panelHost);
  const { openTranslation, refreshTranslationInspection, applyDisplayModeChange, runTranslationTask, handleExportTranslationsBackup, handleImportTranslationsBackup, buildModeSegmentedHtml, buildTranslationDrawerHtml } = maculaTranslationDrawer;
  const maculaPanelSections = createMaculaPanelSections(panelHost);
  const { buildTokensRibbonHtml, buildInterlinearTabHtml, buildSyntaxTabHtml, buildParticipantsTabHtml, buildClearBibleCriticismSectionHtml, buildConditionalsSectionHtml, buildDiscourseTabHtml, buildSectionRowHtml, buildOpenSectionHeaderHtml, buildSectionListHtml, buildRailHtml, buildWordCardHtml, buildStickyVerseHtml, buildSourcePillsHtml, buildInstalledSourcesHtml, ensureAcaiLoaded, buildAcaiSectionHtml, ensureRetoricaLoaded, buildRetoricaSectionHtml, buildRenderizacoesPtSectionHtml, buildClearFunctionHtml } = maculaPanelSections;

  const backdrop = document.createElement('div');
  if (isEmbedded) {
    backdrop.className = 'mac-embedded-host';
    backdrop.setAttribute('data-bref-skip', '1');
    backdrop.setAttribute('data-ai-no-translate', '1');
    hostEl.innerHTML = '';
    hostEl.appendChild(backdrop);
  } else {
    backdrop.id = 'macula-verse-panel-backdrop';
    backdrop.className = 'mac-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', `Texto Original — ${formatReference(b, c, v)}`);
    backdrop.setAttribute('data-bref-skip', '1');
    backdrop.setAttribute('data-ai-no-translate', '1');
    document.body.appendChild(backdrop);
  }

  function close() {
    if (destroyed) return;
    destroyed = true;
    if (trAbort) {
      try { trAbort.abort(); } catch (err) { /* noop */ }
      trAbort = null;
    }
    if (!isEmbedded) {
      window.removeEventListener('keydown', onKeyDown);
    }
    backdrop.remove();
    if (!isEmbedded && activeMaculaPanelClose === close) activeMaculaPanelClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') close();
  }

  if (!isEmbedded) {
    activeMaculaPanelClose = close;
    window.addEventListener('keydown', onKeyDown);
  }

  function clearAllSourceCaches() {
    clearMaculaCache();
    clearExternalDbsCache();
    clearStepBibleCache();
    clearPeshittaCache();
    clearBibCritCache();
    clearBhsaCache();
    clearOpenTextCache();
    clearHebrewLexiconCache();
    clearChJensenCache();
    clearCenterBlcN1904Cache();
    clearSacrificesCache();
  }

  function findExternalDbById(sourceId) {
    return externalDbs.find((d) => d && d.projectId === sourceId) || null;
  }

  function normalizeGreekMatch(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[.,;·:!?()[\]{}«»"'—–-]+/g, '')
      .toLowerCase()
      .replace(/ς/g, 'σ')
      .trim();
  }

  function resolveTokenIndexForDiffWord(tokens, wordIdx, sampleText = '') {
    if (!Array.isArray(tokens) || !tokens.length) return 0;
    const firstWordNorm = normalizeGreekMatch(String(sampleText || '').split(/\s+/)[0] || '');
    const visibleIndices = [];
    for (let i = 0; i < tokens.length; i++) {
      if (!tokens[i].isImplicit) visibleIndices.push(i);
    }

    if (wordIdx >= 0 && wordIdx < visibleIndices.length) {
      const candidateIdx = visibleIndices[wordIdx];
      if (!firstWordNorm || normalizeGreekMatch(tokens[candidateIdx].surface) === firstWordNorm) {
        return candidateIdx;
      }
    }

    if (firstWordNorm) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let vi = 0; vi < visibleIndices.length; vi++) {
        const ti = visibleIndices[vi];
        if (normalizeGreekMatch(tokens[ti].surface) === firstWordNorm) {
          const dist = wordIdx >= 0 ? Math.abs(vi - wordIdx) : vi;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = ti;
          }
        }
      }
      if (bestIdx >= 0) return bestIdx;
    }

    if (wordIdx >= 0 && wordIdx < visibleIndices.length) {
      return visibleIndices[wordIdx];
    }
    return 0;
  }

  function getCurrentLxxScope() {
    const isLxxActive = Boolean(
      activeSourceId === 'centerblc_lxx' &&
      extCtrl &&
      extCtrl.state &&
      extCtrl.state.projectId === 'centerblc_lxx'
    );
    const lxxBook = isLxxActive ? (Number(extCtrl.state.viewBook) || b) : b;
    const lxxChapter = isLxxActive ? (Number(extCtrl.state.viewChapter) || c) : c;
    const lxxRecension = isLxxActive ? String(extCtrl.state.recension || '') : '';
    const lxxBookName = (isLxxActive && extCtrl.state.bundle && extCtrl.state.bundle.bookNamePt)
      ? extCtrl.state.bundle.bookNamePt
      : (lxxBook >= 1 && lxxBook <= 66 ? getBookName(lxxBook) : `Livro ${lxxBook}`);

    return {
      book: lxxBook,
      chapter: lxxChapter,
      recension: lxxRecension,
      label: `${lxxBookName} ${lxxChapter}${lxxRecension ? ` (${lxxRecension})` : ''}`
    };
  }

  function getCurrentStepScope() {
    const isStepActive = Boolean(
      activeSourceId === 'stepbible_data' &&
      extCtrl &&
      extCtrl.state &&
      extCtrl.state.projectId === 'stepbible_data'
    );
    const stepBook = isStepActive ? (Number(extCtrl.state.viewBook) || b) : b;
    const stepChapter = isStepActive ? (Number(extCtrl.state.viewChapter) || c) : c;
    return {
      book: stepBook,
      chapter: stepChapter,
      label: `${getBookName(stepBook)} ${stepChapter}`
    };
  }

  function computeInspectionScopeKey() {
    const lxxScope = getCurrentLxxScope();
    const stepScope = getCurrentStepScope();
    const targetBook = activeSourceId === 'centerblc_lxx'
      ? lxxScope.book
      : (activeSourceId === 'stepbible_data' ? stepScope.book : b);
    const targetChap = activeSourceId === 'centerblc_lxx'
      ? lxxScope.chapter
      : (activeSourceId === 'stepbible_data' ? stepScope.chapter : c);
    return `${activeSourceId}:${targetBook}:${targetChap}:${lxxScope.recension}:${activeEdition}`;
  }

  const extCtrl = createExternalDbPanelController({
    book: b,
    chapter: c,
    verse: v,
    onRender: () => {
      if (destroyed) return;
      render();
      if (
        showTrDrawer &&
        !trInspectLoading &&
        !trBusy &&
        (activeSourceId === 'centerblc_lxx' || activeSourceId === 'stepbible_data')
      ) {
        const nextKey = computeInspectionScopeKey();
        if (nextKey !== lastInspectedScopeKey) {
          refreshTranslationInspection();
        }
      }
    },
    onLookupDictionary,
    onNavigateVerse,
    onClosePanel: close
  });

  function notifyReaderBadgesRefresh() {
    try {
      if (store && typeof store.getPrefs === 'function') {
        eventBus.emit(EVENTS.PREFS_CHANGED, store.getPrefs());
      }
    } catch (err) {
      // ignora caso store não esteja disponível
    }
  }

  function currentSubFunction() {
    return macFindSubFunction(activeFunction, activeSubFunction, isNT, b)
      || macSubFunctionsFor(activeFunction, isNT, b)[0]
      || null;
  }

  function visibleSubFunctions() {
    return macSubFunctionsFor(activeFunction, isNT, b)
      .filter((sf) => sectionAvail[sf.id] !== false);
  }

  // Critério de vazio por seção: só some quem mostraria apenas
  // "nenhum..." nesta passagem. Busca própria (Pesquisa BDB,
  // Colostruções, Sinopse) e inspetor da palavra ficam sempre.
  function computeClearAvailability(avail) {
    const hasClear = Boolean(bundle && bundle.available);
    const len = (x) => (Array.isArray(x) ? x.length : 0);
    if (activeFunction === 'palavra') {
      avail.interlinear = true;
      avail.dicionario = true;
      // Dicionário UBS é módulo externo: a seção existe mesmo sem
      // macula_bible.db e lê o módulo só ao abrir (como ACAI).
      avail['ubs-dicionario'] = true;
      avail.buscar = true;
      avail['pesquisa-bdb'] = Boolean(findExternalDbById('openscriptures_hebrew_lexicon'));
    } else if (activeFunction === 'contexto') {
      for (const sf of MAC_HIERARCHY.contexto) avail[sf.id] = hasClear;
    } else if (activeFunction === 'fontes-originais') {
      // Só aparece a fonte instalada para este livro.
      for (const sf of MAC_HIERARCHY['fontes-originais']) {
        avail[sf.id] = Boolean(findExternalDbById(sf.sources[0].sourceId));
      }
    } else if (activeFunction === 'renderizacoes') {
      // Módulo ausente aparece como aviso ao abrir, não some.
      avail['renderizacoes-pt'] = true;
    } else if (activeFunction === 'frase') {
      avail.arvore = hasClear && len(bundle.tokens) > 0;
      avail.condicionais = hasClear
        && (len(bundle.conditionals) > 0 || len(bundle.nonConditionals) > 0);
      avail.participantes = hasClear
        && (len(bundle.participants) > 0 || len(bundle.frameRelations) > 0);
      // Tabela de falantes vazia é falha da base: mantém visível
      // para o erro aparecer, não some como vazio.
      avail.falantes = hasClear && (len(bundle.speakers) > 0
        || Number((dbStatus && dbStatus.speakersCount) || 0) === 0);
      avail.colostrucoes = Boolean(findExternalDbById('chjensen_semantic_roles'));
      // ACAI é módulo externo traduzido (padrão ARC): a seção existe
      // mesmo sem macula_bible.db e lê o banco só ao abrir.
      avail.acai = true;
      // Retórica do Apocalipse: só no livro 66; módulo ausente aparece
      // como aviso com Tentar de novo ao abrir, não some em silêncio.
      avail['retorica-apocalipse'] = b === 66;
    } else if (activeFunction === 'variantes') {
      avail.recensoes = Boolean(findExternalDbById('centerblc_lxx'));
      avail.sinopse = Boolean(findExternalDbById('centerblc_n1904'));
      // Fontes novas são módulos externos: a seção aparece mesmo
      // sem macula_bible.db; sem conteúdo na passagem ela diz
      // "nenhuma..." e sem o módulo mostra o aviso de download.
      // O escopo por livro (HOTTP/CNTR/LXX) já filtra a lista.
      avail['ubs-hottp'] = true;
      avail.cntr = true;
      avail.orientais = true;
      avail['lxx-morfologia'] = true;
    }
    return avail;
  }

  async function probeSectionAvailability() {
    const key = `${b}:${c}:${v}:${activeFunction}`;
    if (sectionAvailCache.has(key)) {
      sectionAvailKey = key;
      sectionAvail = { ...sectionAvailCache.get(key) };
      ensureOpenSectionVisible();
      return;
    }
    if (sectionAvailProbingKey === key) return;
    sectionAvailProbingKey = key;
    sectionAvailKey = key;
    const avail = computeClearAvailability({});
    sectionAvail = { ...avail };
    const len = (x) => (Array.isArray(x) ? x.length : 0);
    const jobs = [];
    const probe = (fn, apply) => jobs.push((async () => {
      try { apply(await fn()); } catch (err) { /* erro: mantém visível */ }
    })());

    if (activeFunction === 'palavra') {
      if (findExternalDbById('openscriptures_hebrew_lexicon')) {
        probe(() => getHebrewLexiconVerseBundle(b, c, v),
          (x) => { avail.raizes = len(x && x.verseEntries) > 0; });
      } else avail.raizes = false;
    } else if (activeFunction === 'frase') {
      if (findExternalDbById('chjensen_semantic_roles')) {
        probe(() => getChJensenVerseBundle(b, c, v), (x) => {
          avail.papeis = len(x && x.clauses) > 0 || len(x && x.roles) > 0;
          avail.aktionsart = len(x && x.aktionsart) > 0;
          avail.locdir = len(x && x.locDir) > 0;
          avail.participles = len(x && x.participles) > 0;
        });
      } else {
        avail.papeis = avail.aktionsart = avail.locdir = avail.participles = false;
      }
      if (findExternalDbById('stepbible_data')) {
        probe(() => getStepBibleVerseBundle(b, c, v),
          (x) => { avail.nomes = len(x && x.properNames) > 0; });
      } else avail.nomes = false;
      const discourse = [
        ['etcbc_bhsa', getBhsaVerseBundle],
        ['opentext_nt', getOpenTextVerseBundle],
        ['centerblc_n1904', getCenterBlcN1904VerseBundle]
      ].filter(([id]) => findExternalDbById(id));
      if (!discourse.length) avail.oracoes = false;
      else {
        let any = false; let failed = false;
        jobs.push(Promise.all(discourse.map(async ([, fn]) => {
          try { const x = await fn(b, c, v); if (len(x && x.clauses) > 0) any = true; }
          catch (err) { failed = true; }
        })).then(() => { avail.oracoes = any || failed; }));
      }
    } else if (activeFunction === 'variantes') {
      const diff = bundle && bundle.editionDiff;
      let any = Boolean(isNT && diff);
      let failed = false;
      const critJobs = [];
      if (findExternalDbById('stepbible_data')) {
        critJobs.push(getStepBibleVerseBundle(b, c, v)
          .then((x) => { if (len(x && x.variants) > 0) any = true; })
          .catch(() => { failed = true; }));
      }
      if (findExternalDbById('bibcrit')) {
        critJobs.push(getBibCritVerseBundle(b, c, v)
          .then((x) => { if (len(x && x.collations) > 0) any = true; })
          .catch(() => { failed = true; }));
      }
      jobs.push(Promise.all(critJobs).then(() => { avail.critica = any || failed; }));
    }

    await Promise.all(jobs);
    if (sectionAvailProbingKey === key) sectionAvailProbingKey = '';
    sectionAvailCache.set(key, { ...avail });
    if (destroyed || sectionAvailKey !== key) return;
    sectionAvail = { ...avail };
    ensureOpenSectionVisible();
    render();
  }

  // Se a seção aberta esvaziou na nova passagem, fecha e abre a
  // primeira com conteúdo (ou nenhuma, se todas vazias).
  let ensuringSection = false;
  function ensureOpenSectionVisible() {
    if (sectionClosed || loading || ensuringSection) return;
    const sf = currentSubFunction();
    if (!sf || sectionAvail[sf.id] !== false) return;
    const first = visibleSubFunctions()[0];
    if (!first) { sectionClosed = true; return; }
    activeSubFunction = first.id;
    ensuringSection = true;
    Promise.resolve(openCurrentSubFunction())
      .finally(() => { ensuringSection = false; });
  }

  function subFunctionSourceEntry(sourceId) {
    const sf = currentSubFunction();
    if (!sf) return null;
    return sf.sources.find((e) => e.sourceId === sourceId) || null;
  }

  function isSourceAvailable(sourceId) {
    if (sourceId === 'clear_bible') return Boolean(bundle && bundle.available);
    if (sourceId === RETORICA_SOURCE_ID) return b === 66;
    // Módulo .ebapp lido sob demanda; ausência vira aviso na seção.
    if (sourceId === RENDER_PT_SOURCE_ID) return true;
    if (FONTES_NOVAS_SOURCES[sourceId]) return true;
    return Boolean(findExternalDbById(sourceId));
  }

  // Abre a fonte escolhida já na subfunção atual, sem as outras
  // sub-abas dela (escondidas por CSS).
  async function selectSource(nextSourceId) {
    const cleanId = String(nextSourceId || 'clear_bible').trim() || 'clear_bible';
    if (MAC_EXCLUDED_SOURCE_IDS.has(cleanId) || destroyed) return;
    const entry = subFunctionSourceEntry(cleanId);
    if (!entry) return;
    overflowView = '';

    if (cleanId === RETORICA_SOURCE_ID) {
      if (b !== 66) return;
      activeSourceId = RETORICA_SOURCE_ID;
      render();
      return;
    }
    if (cleanId === RENDER_PT_SOURCE_ID) {
      activeSourceId = RENDER_PT_SOURCE_ID;
      render();
      return;
    }
    if (FONTES_NOVAS_SOURCES[cleanId]) {
      activeSourceId = cleanId;
      render();
      return;
    }
    if (cleanId === 'clear_bible') {
      activeSourceId = 'clear_bible';
      render();
      if (showTrDrawer && !trBusy && computeInspectionScopeKey() !== lastInspectedScopeKey) {
        refreshTranslationInspection();
      }
      return;
    }

    const dbInfo = findExternalDbById(cleanId);
    if (!dbInfo) return;
    activeSourceId = dbInfo.projectId;
    const mySeq = ++sourceSeq;
    const reqB = b; const reqC = c; const reqV = v;
    await queueSourceLoad(mySeq, () => extCtrl.loadSource(dbInfo, {
      targetBook: reqB,
      targetChapter: reqC,
      targetVerse: reqV,
      subTab: entry.subTab || '',
      preserveSelection: true
    }));
  }

  // Mantém a fonte atual se ela tem a subfunção; senão escolhe a
  // primeira fonte disponível da subfunção.
  async function openCurrentSubFunction() {
    const sf = currentSubFunction();
    if (!sf) { render(); return; }
    activeSubFunction = sf.id;
    if (subFunctionSourceEntry(activeSourceId) && isSourceAvailable(activeSourceId)) {
      await selectSource(activeSourceId);
      return;
    }
    const first = sf.sources.find((e) => isSourceAvailable(e.sourceId));
    if (first) {
      await selectSource(first.sourceId);
    } else if (sf.sources.length) {
      // Nenhuma fonte da subfunção instalada: mostra a primeira
      // para o painel explicar a ausência, sem tela morta.
      activeSourceId = sf.sources[0].sourceId;
      render();
    } else {
      render();
    }
  }

  async function selectSubFunction(nextSubFunction) {
    if (destroyed || !macFindSubFunction(activeFunction, nextSubFunction, isNT, b)) return;
    if (sectionAvail[nextSubFunction] === false) return;
    overflowView = '';
    pendingSacrificesRedirect = false;
    // Tocar na seção aberta recolhe: tudo volta à ordem original.
    // Na mesa de trabalho do Texto Original — Palavra não recolhe:
    // o índice lateral troca o conteúdo sem esvaziar a tela.
    if (activeFunction !== 'palavra' && !sectionClosed && currentSubFunction() && currentSubFunction().id === nextSubFunction) {
      sectionClosed = true;
      pendingSectionScroll = true;
      render();
      return;
    }
    // A anterior volta ao lugar dela na lista fechada e a nova
    // sobe: o cabeçalho dela fica acima do conteúdo aberto.
    sectionClosed = false;
    activeSubFunction = nextSubFunction;
    pendingSectionScroll = true;
    await openCurrentSubFunction();
  }

  // Opções do menu ⋮ do Texto Original (Exegese): abrem sobre a
  // função atual, sem virar aba e sem perder referência/palavra.
  function openInstalledSources() {
    if (destroyed) return;
    overflowView = 'fontes';
    showTrDrawer = false;
    render();
  }

  async function loadBundle({ preserveSelection = false, forceRefreshExternal = false } = {}) {
    if (pendingOpenTranslation) { showTrDrawer = true; pendingOpenTranslation = false; }
    const prevIdx = selectedTokenIdx;
    const mySeq = ++bundleSeq;
    const reqB = b; const reqC = c; const reqV = v;
    loading = true;
    synonymState = { lemma: '', loading: false, data: null };
    occState = { label: '', loading: false, items: null, kind: '' };
    render();

    const [st, res, extList] = await Promise.all([
      getMaculaStatus(),
      getMaculaVerseBundle(reqB, reqC, reqV, { edition: activeEdition }),
      getExternalDbsForBook(reqB, { forceRefresh: forceRefreshExternal }).catch(() => [])
    ]);
    // Resposta de versículo anterior: descarta sem tocar o estado
    // (a carga mais nova já está a caminho e é quem pinta).
    if (destroyed || mySeq !== bundleSeq) return;

    dbStatus = st;
    bundle = res;
    externalDbs = Array.isArray(extList) ? extList : [];
    probeSectionAvailability();

    if (bundle && bundle.edition) activeEdition = bundle.edition;

    if (pendingInspectTarget && bundle && Array.isArray(bundle.tokens)) {
      selectedTokenIdx = resolveTokenIndexForDiffWord(
        bundle.tokens,
        pendingInspectTarget.wordIdx,
        pendingInspectTarget.surface
      );
      pendingInspectTarget = null;
      syncSharedSelection();
    } else if (activeFunction === 'renderizacoes' && !manualTokenSelection
      && bundle && Array.isArray(bundle.tokens) && bundle.tokens.length) {
      // EE-4: entrar direto em Renderizações já destaca a primeira
      // palavra de conteúdo com Strong (substantivo/verbo/adjetivo),
      // em vez de esperar seleção manual numa tela vazia. Palavra
      // compartilhada que pertence ao versículo é respeitada.
      const shared = sharedState && sharedState.selectedToken;
      const sharedIdx = shared && (shared.strong || shared.lemma)
        ? bundle.tokens.findIndex((tok) => (
          (shared.strong && (tok.strong === shared.strong || tok.strongExt === shared.strong)
            && (!shared.lemma || tok.lemma === shared.lemma))
          || (!shared.strong && shared.lemma && tok.lemma === shared.lemma)))
        : -1;
      if (sharedIdx >= 0) {
        selectedTokenIdx = sharedIdx;
      } else {
        const contentPos = new Set(['noun', 'n', 'subs', 'verb', 'v', 'adj', 'adjective']);
        let idx = bundle.tokens.findIndex((tok) => (tok.strong || tok.strongExt)
          && contentPos.has(String(tok.pos || '').toLowerCase()));
        if (idx < 0) idx = bundle.tokens.findIndex((tok) => tok.strong || tok.strongExt);
        selectedTokenIdx = idx >= 0 ? idx : 0;
      }
      syncSharedSelection();
    } else {
      selectedTokenIdx = bundle && bundle.tokens && prevIdx < bundle.tokens.length
        ? prevIdx
        : 0;
      syncSharedSelection();
    }

    highlightedParticipantRef = '';
    if (!preserveSelection) syntaxVerseOnly = false;
    loading = false;

    if (!subFunctionSourceEntry(activeSourceId)) {
      const sf0 = currentSubFunction();
      const first0 = sf0 && sf0.sources.find((e) => isSourceAvailable(e.sourceId));
      if (first0) activeSourceId = first0.sourceId;
      // Nenhuma fonte da seção instalada: fica na primeira dela
      // (a sondagem troca para a primeira visível ou recolhe a
      // seção com o aviso), nunca pinta outra aplicação por baixo.
      else if (sf0 && sf0.sources.length) activeSourceId = sf0.sources[0].sourceId;
    }

    if (activeSourceId !== 'clear_bible' && !isModuleSectionSource(activeSourceId)) {
      const targetExt = findExternalDbById(activeSourceId);
      if (targetExt) {
        const entry0 = subFunctionSourceEntry(activeSourceId);
        const initSub = pendingInitialSubTab || (entry0 ? (entry0.subTab || '') : '');
        const initRec = pendingInitialRecension;
        pendingInitialSubTab = '';
        pendingInitialRecension = '';
        const mySourceSeq = ++sourceSeq;
        await queueSourceLoad(mySourceSeq, () => extCtrl.loadSource(targetExt, {
          subTab: initSub,
          recension: initRec,
          preserveSelection
        }));
        return;
      }
      activeSourceId = 'clear_bible';
    } else if (!isModuleSectionSource(activeSourceId) && (!bundle || !bundle.available) && externalDbs.some((d) => !MAC_EXCLUDED_SOURCE_IDS.has(d.projectId))) {
      activeSourceId = externalDbs.find((d) => !MAC_EXCLUDED_SOURCE_IDS.has(d.projectId)).projectId;
      const entry1 = subFunctionSourceEntry(activeSourceId);
      const initSub = pendingInitialSubTab || (entry1 ? (entry1.subTab || '') : '');
      const initRec = pendingInitialRecension;
      pendingInitialSubTab = '';
      pendingInitialRecension = '';
      const mySourceSeq2 = ++sourceSeq;
      const fallbackDb = findExternalDbById(activeSourceId);
      await queueSourceLoad(mySourceSeq2, () => extCtrl.loadSource(fallbackDb, {
        subTab: initSub,
        recension: initRec,
        preserveSelection: false
      }));
      return;
    }

    render();
  }

  async function loadSynonymsFor(lemma) {
    if (!lemma || destroyed) return;
    synonymState = { lemma, loading: true, data: null };
    render();
    try {
      const data = await getGreekSynonymsForLemma(lemma);
      if (destroyed || synonymState.lemma !== lemma) return;
      synonymState = { lemma, loading: false, data };
      render();
    } catch (err) {
      if (destroyed || synonymState.lemma !== lemma) return;
      synonymState = { lemma, loading: false, data: { lemma, groups: [], members: [] } };
      render();
    }
  }

  async function loadOccurrencesFor(filter, label, kind = '') {
    if (destroyed) return;
    occState = { label, loading: true, items: [], kind };
    render();
    try {
      const items = await searchMaculaOccurrences({ ...filter, limit: 80 });
      if (destroyed || occState.label !== label) return;
      occState = { label, loading: false, items, kind };
      render();
    } catch (err) {
      if (destroyed || occState.label !== label) return;
      occState = { label, loading: false, items: [], kind };
      render();
    }
  }

  function buildSpeakersSectionHtml() {
    const speakers = (bundle && bundle.speakers) || [];
    const conds = (bundle && bundle.conditionals) || [];
    const nonConds = (bundle && bundle.nonConditionals) || [];
    const diff = bundle && bundle.editionDiff;
    const totalSpeakersInDb = Number((dbStatus && dbStatus.speakersCount) || 0);

    return `
      <section class="mac-card${activeFocusSection === 'speakers' ? ' is-focus-target' : ''}" data-mac-section="speakers">
        <div class="mac-card-title">Falantes &amp; Citações Aninhadas</div>
        ${speakers.length
          ? speakers.map((s) => {
              const spkPrimary = s.speakerLabelPrimary || s.speakerLabelPt;
              const spkSecondary = s.speakerLabelSecondary || '';
              return `
                <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(s.speakerColor)};background:var(--bg-app);margin-left:${Math.min(3, s.nestingLevel - 1) * 14}px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <strong style="color:${escapeHtml(s.speakerColor)};">Nível ${s.nestingLevel}: ${escapeHtml(spkPrimary)}</strong>
                    <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(s.speakerKindLabelPt)}${s.deliveryType ? ` • ${escapeHtml(s.deliveryType)}` : ''}</span>
                  </div>
                  ${spkSecondary ? `<div class="mac-orig-sub">Original: ${escapeHtml(spkSecondary)}</div>` : ''}
                </div>
              `;
            }).join('')
          : (totalSpeakersInDb === 0
              ? '<div style="color:#b45309;font-size:12.6px;"><strong>Tabela de falantes vazia neste arquivo <code>macula_bible.db</code>.</strong> Recompile o banco do Texto Original no GitHub Actions e substitua o arquivo em <code>EstudoBiblico/Download/</code>.</div>'
              : '<div style="color:var(--text-muted);">Trecho de narração direta (nenhuma citação direta registrada para este versículo).</div>')}
      </section>
    `;
  }

  // Design 1: sem fileiras de função/subfunção. A seção aberta
  // sobe: o cabeçalho dela fica imediatamente acima do conteúdo
  // aberto, no topo da área de seções; as fechadas ficam abaixo do
  // conteúdo, na ordem original. Ao trocar, a anterior volta ao
  // lugar dela e a nova sobe; tocar na aberta recolhe tudo.
  function render() {
    if (destroyed) return;
    if (!loading) ensureOpenSectionVisible();
    const isRetoricaActive = isModuleSectionSource(activeSourceId);
    const isExternalActive = activeSourceId !== 'clear_bible' && !isRetoricaActive;
    const hasClearBible = Boolean(bundle && bundle.available);
    // ACAI (módulo externo) conta como conteúdo de Frase e Discurso mesmo sem
    // macula_bible.db instalado (banco local traduzido, padrão ARC).
    // Fontes Originais e Renderizações também têm tela própria sem
    // ele (fonte instalada / módulo .ebapp sob demanda).
    // Palavra e Variantes também têm seção de módulo (UBS/CNTR/
    // Orientais/LXX): a lista de seções aparece mesmo sem
    // macula_bible.db, como ACAI/retórica em Frase e Discurso; a
    // seção Clear-Bible sem a base continua mostrando o aviso dela.
    const hasAnyDb = hasClearBible || externalDbs.length > 0
      || activeFunction === 'frase'
      || activeFunction === 'fontes-originais'
      || activeFunction === 'renderizacoes'
      || activeFunction === 'palavra'
      || activeFunction === 'contexto'
      || activeFunction === 'variantes';
    const refTitle = isExternalActive ? extCtrl.getActiveRefLabel() : formatReference(b, c, v);

    const headerSub = isExternalActive
      ? extCtrl.getHeaderSubtitle()
      : (FONTES_NOVAS_SOURCES[activeSourceId]
        ? FONTES_NOVAS_SOURCES[activeSourceId].subtitle
        : (activeSourceId === RENDER_PT_SOURCE_ID
        ? 'Traduções em português agrupadas (não é a ARC) • bcv-commons, CC0'
        : (activeSourceId === RETORICA_SOURCE_ID
        ? 'Análise computacional por unidade narrativa (Osborne) • Ziemińska 2026, CC BY 4.0'
        : (hasClearBible
          ? `${bundle.testament === 'OT' ? 'Antigo Testamento (Hebraico/Aramaico • WLC)' : `Novo Testamento (Grego • ${bundle.edition})`} • ${bundle.tokens.length} ${bundle.tokens.length === 1 ? 'unidade' : 'unidades'}`
          : 'Análise do Texto Original (66 livros off-line)'))));

    // Mesa de trabalho (exemplo 4 v2): só no Texto Original —
    // Palavra o índice lateral substitui a lista recolhível; as
    // demais aplicações mantêm o Design 1 de seções em linhas.
    const isPalavraRail = activeFunction === 'palavra' && hasAnyDb && overflowView !== 'fontes';
    const sectionListHtml = hasAnyDb && !isPalavraRail ? buildSectionListHtml() : '';
    const openSectionHeaderHtml = hasAnyDb && overflowView !== 'fontes' && !isPalavraRail ? buildOpenSectionHeaderHtml() : '';
    const sourceBarHtml = sectionClosed && overflowView !== 'fontes' ? '' : buildSourcePillsHtml(hasClearBible);
    // Exemplo 2 do Interlinear combinado com o índice lateral:
    // faixa do versículo fixa no topo e ficha da palavra na
    // coluna esquerda, abaixo do índice; a seção fica à direita.
    const showWordSide = isPalavraRail && hasClearBible && !loading && !sectionClosed
      && bundle && Array.isArray(bundle.tokens) && bundle.tokens.length > 0;
    const sfForCard = currentSubFunction();
    const cardMode = sfForCard && sfForCard.sources[0] && sfForCard.sources[0].clearMode === 'significado'
      ? 'significado'
      : (sfForCard && sfForCard.sources[0] && sfForCard.sources[0].clearMode === 'ocorrencias' ? 'ocorrencias' : 'palavra');

    const trHtml = buildTranslationDrawerHtml();
    let bodyHtml = '';

    const sacrificesRedirectHtml = pendingSacrificesRedirect ? `
      <section class="mac-card mac-card--accent">
        <div class="mac-card-title">Sacrifícios agora fica no Estúdio Visual</div>
        <div style="color:var(--text-muted);">O Sistema Sacrificial Bíblico é um recurso temático e foi reorganizado para o Estúdio Visual, com todas as funções (prescrições, tipos e ritos, consultor, calculadora, relatos, Mishná, mandamentos e conexões AT ↔ NT).</div>
        <div><button type="button" class="mac-btn mac-btn--primary" id="mac-open-sacrifices-vs">Abrir Sacrifícios no Estúdio Visual</button></div>
      </section>
    ` : '';

    if (sectionClosed && overflowView !== 'fontes') {
      const emptyMsg = activeFunction === 'fontes-originais'
        ? 'Nenhuma fonte original instalada para este livro. Instale uma das fontes (Septuaginta, STEPBible, Peshitta, BHSA, OpenText ou Nestle 1904) e ela aparece aqui, na seção própria dela.'
        : (!hasClearBible
          ? 'A base do Texto Original ainda não está instalada, por isso esta aplicação não tem o que mostrar nesta passagem. Copie o arquivo macula_bible.db para EstudoBiblico/Download/ e reabra o aplicativo.'
          : 'Nenhum recurso desta aplicação tem conteúdo nesta passagem.');
      bodyHtml = sacrificesRedirectHtml + (!visibleSubFunctions().length && hasAnyDb
        ? `<div class="mac-card" style="color:var(--text-muted);">${emptyMsg}</div>`
        : '');
    } else if (loading) {
      bodyHtml = '<div class="mac-card" style="text-align:center;padding:24px;">Consultando base do Texto Original off-line...</div>';
    } else if (overflowView === 'fontes') {
      bodyHtml = `${sacrificesRedirectHtml}${buildInstalledSourcesHtml()}`;
    } else if (isExternalActive) {
      // Fontes Originais exemplo 1 v3: o corpo da fonte ganha um
      // invólucro para, depois de montado, separar leitura
      // (esquerda) de análise (direita) sem tocar nos painéis das
      // 6 fontes nem misturar dado entre elas.
      const extBodyHtml = activeFunction === 'fontes-originais'
        ? `<div class="mac-fontes-body">${extCtrl.renderBodyHtml()}</div>`
        : extCtrl.renderBodyHtml();
      bodyHtml = `${sacrificesRedirectHtml}${trHtml}${extBodyHtml}`;
    } else if (!hasClearBible && !(currentSubFunction() && (['acai', 'retorica-apocalipse', 'renderizacoes-pt'].includes(currentSubFunction().id) || FONTES_NOVAS_SECTIONS[currentSubFunction().id]))) {
      bodyHtml = `
        <div class="mac-card mac-card--accent">
          <div class="mac-card-title">Base do Texto Original ainda não instalada</div>
          <div style="color:var(--text-muted);">
            Sem essa base, a análise interlinear dos 66 livros não abre.
            Copie o arquivo da base para <code>EstudoBiblico/Download/</code> e toque em verificar.
          </div>
          <details>
            <summary style="cursor:pointer;font-weight:700;min-height:44px;display:flex;align-items:center;">Como instalar ▾</summary>
            <div style="color:var(--text-muted);">
              Para ativar análise interlinear dos 66 livros, árvores sintáticas, rastreador de participantes, condicionais do NT e citações de falantes, copie o arquivo <strong><code>macula_bible.db</code></strong> (ou bancos independentes como <code>centerblc_lxx.db</code>, <code>stepbible_data.db</code>, <code>etcbc_peshitta.db</code>, <code>bibcrit.db</code>, <code>etcbc_bhsa.db</code>, <code>opentext_nt.db</code>, <code>hebrew_lexicon.db</code>, <code>semantic_roles_bh.db</code>, <code>centerblc_n1904.db</code>) para <code>EstudoBiblico/Download/</code> ou <code>${escapeHtml((dbStatus && dbStatus.expectedPath) || 'EstudoBiblico/Bancos/MACULA/macula_bible.db')}</code>.
            </div>
          </details>
          ${typeof onOpenInboxSetup === 'function' ? '<div><button type="button" class="mac-btn mac-btn--primary" id="mac-open-inbox">Verificar pasta Download</button></div>' : ''}
        </div>
      `;
    } else {
      bodyHtml = `${sacrificesRedirectHtml}${trHtml}${buildClearFunctionHtml({ omitRibbonAndCard: showWordSide })}`;
    }

    const canUseAiFoot = isExternalActive
      ? extCtrl.hasDataForAi()
      : hasClearBible;

    backdrop.innerHTML = `
      <div class="mac-sheet">
        <div class="mac-head">
          <div style="min-width:0;">
            ${isEmbedded ? '' : `<h2 class="mac-title">${escapeHtml((MAC_APPS.find((a) => a.id === activeFunction) || MAC_APPS[0]).label)} — ${escapeHtml(refTitle)}</h2>`}
            <div class="mac-sub">${escapeHtml(headerSub)}</div>
          </div>
          <div class="mac-btn-row">
            ${hasAnyDb && !isEmbedded && !isRetoricaActive ? `
              <button type="button" class="mac-btn${showTrDrawer ? ' mac-btn--ok' : ''}" id="mac-btn-toggle-tr" title="Traduzir e alternar exibição (PT-BR / Ambos / Original)">Traduzir PT-BR</button>
            ` : ''}
            ${activeFunction === 'frase' && typeof onOpenConnectives === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-connectives">Analisar conectivos</button>' : ''}
            ${activeFunction === 'frase' && typeof onOpenSyntaxPunctuation === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-syntax-punctuation">Pontuação e variantes</button>' : ''}
            ${activeFunction === 'frase' && typeof onOpenResource === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-tempos-aspecto">Tempos e Aspecto</button>' : ''}
            ${activeFunction === 'frase' && typeof onOpenRhetoric === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-rhetoric">Estrutura retórica</button>' : ''}
            ${activeSourceId === 'clear_bible' && isNT && hasClearBible ? `
              <button type="button" class="mac-btn${activeEdition === 'SBLGNT' ? ' mac-btn--primary' : ''}" data-mac-ed="SBLGNT">SBLGNT</button>
              <button type="button" class="mac-btn${activeEdition === 'N1904' ? ' mac-btn--primary' : ''}" data-mac-ed="N1904">N1904</button>
            ` : ''}
            ${!isEmbedded ? '<button type="button" class="mac-btn" id="mac-btn-close" aria-label="Fechar">&times;</button>' : ''}
          </div>
        </div>

        ${isPalavraRail ? '' : sourceBarHtml}

        <div class="mac-body">${isPalavraRail
          ? `${showWordSide ? buildStickyVerseHtml() : ''}<div class="mac-rail-layout"><div class="mac-rail-side">${buildRailHtml()}${showWordSide ? buildWordCardHtml(cardMode) : ''}</div><div class="mac-rail-content">${sourceBarHtml}${openSectionHeaderHtml}${bodyHtml}</div></div>`
          : `${openSectionHeaderHtml}${bodyHtml}${overflowView === 'fontes' ? '' : sectionListHtml}`}</div>

        <div class="mac-foot">
          <div class="mac-btn-row">
            ${canUseAiFoot ? `
              <button type="button" class="mac-btn mac-btn--primary" id="mac-btn-send-ai">Explicar na IA (com Grounding)</button>
              <button type="button" class="mac-btn" id="mac-btn-copy-grounding">Copiar dados</button>
            ` : ''}
          </div>
          ${!isEmbedded ? '<button type="button" class="mac-btn" id="mac-btn-done">Fechar</button>' : ''}
        </div>
      </div>
    `;

    // Fontes Originais exemplo 1 v3: nas 6 fontes o painel é
    // inseparável e segue a mesma ordem — contexto/sub-abas/texto
    // corrido e caixa de palavras (.mac-orig-box, RTL no AT),
    // depois ficha da palavra e ocorrências. Tudo até a caixa vai
    // para a leitura à esquerda; o resto, para a análise fixa à
    // direita. Sub-aba sem caixa de palavras (discurso, sintaxe,
    // sinopse, nomes, crítica) fica em coluna única, como estava.
    const fontesBodyEl = backdrop.querySelector('.mac-fontes-body');
    const origBoxEl = fontesBodyEl
      ? [...fontesBodyEl.children].find((el) => el.classList && el.classList.contains('mac-orig-box'))
      : null;
    if (fontesBodyEl && origBoxEl) {
      const readingEl = document.createElement('div');
      readingEl.className = 'mac-fontes-reading';
      const sideEl = document.createElement('aside');
      sideEl.className = 'mac-fontes-side';
      let pastOrigBox = false;
      [...fontesBodyEl.children].forEach((el) => {
        if (!pastOrigBox) {
          readingEl.appendChild(el);
          if (el === origBoxEl) pastOrigBox = true;
        } else {
          sideEl.appendChild(el);
        }
      });
      fontesBodyEl.classList.add('mac-fontes-split');
      fontesBodyEl.append(readingEl, sideEl);
    }

    bindEvents();

    // Altura real da faixa fixa do versículo: a coluna esquerda
    // (índice + ficha) gruda logo abaixo dela ao rolar.
    const stickyVerseEl = backdrop.querySelector('.mac-verse-sticky');
    const macBodyEl = backdrop.querySelector('.mac-body');
    if (stickyVerseEl && macBodyEl) {
      macBodyEl.style.setProperty('--mac-verse-h', `${stickyVerseEl.offsetHeight}px`);
    }

    // Ao abrir/trocar/recolher, leva o cabeçalho da seção (aberta
    // no topo, ou a recolhida de volta na lista) para a vista.
    if (pendingSectionScroll && !loading && activeFunction !== 'palavra') {
      pendingSectionScroll = false;
      const sfNow = currentSubFunction();
      const row = sfNow
        ? backdrop.querySelector(`[data-mac-subfunction="${sfNow.id}"]`)
        : null;
      if (row && typeof row.scrollIntoView === 'function') {
        window.requestAnimationFrame(() => {
          if (!destroyed) row.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    }

    // Rola automaticamente até a seção escolhida pelo menu da etiqueta Clear-Bible
    if (!loading && !isExternalActive && (hasClearBible || isRetoricaActive) && pendingFocusSection) {
      const targetSec = backdrop.querySelector(`[data-mac-section="${pendingFocusSection}"]`);
      pendingFocusSection = '';
      if (targetSec && typeof targetSec.scrollIntoView === 'function') {
        window.requestAnimationFrame(() => {
          if (!destroyed) {
            targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }
    }
  }

  function bindEvents() {
    if (!isEmbedded) {
      backdrop.onclick = (ev) => {
        if (ev.target === backdrop && !trBusy) close();
      };
      backdrop.querySelector('#mac-btn-close')?.addEventListener('click', close);
      backdrop.querySelector('#mac-btn-done')?.addEventListener('click', close);
    }

    backdrop.querySelectorAll('[data-mac-source-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-mac-source-id') || 'clear_bible';
        selectSource(sid);
      });
    });

    backdrop.querySelector('#mac-btn-toggle-tr')?.addEventListener('click', () => {
      openTranslation();
    });
    backdrop.querySelector('#mac-acai-retry')?.addEventListener('click', () => {
      acaiState = { loading: false, entidades: null, versiculos: null, error: null };
      render();
    });
    backdrop.querySelector('#mac-retorica-retry')?.addEventListener('click', () => {
      clearRetoricaApocalipseCache();
      retoricaState = { loading: false, dados: null, error: null };
      render();
    });
    backdrop.querySelector('#mac-renderpt-retry')?.addEventListener('click', () => {
      renderPtState = { chave: '', loading: false, rows: null, error: null, busca: '', buscaRows: null, buscaLoading: false };
      render();
    });
    backdrop.querySelectorAll('[data-fn-retry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        fontesNovas.retry(btn.getAttribute('data-fn-retry') || '');
        render();
      });
    });
    const runRenderPtBusca = () => {
      const input = backdrop.querySelector('#mac-renderpt-busca');
      const termo = input ? String(input.value || '').trim() : '';
      if (!termo) return;
      renderPtState = { ...renderPtState, busca: termo, buscaLoading: true, buscaRows: null };
      render();
      buscarLexemasPorPortugues(termo)
        .then((rows) => { renderPtState = { ...renderPtState, buscaLoading: false, buscaRows: rows }; if (!destroyed) render(); })
        .catch((err) => { renderPtState = { ...renderPtState, buscaLoading: false, error: err }; if (!destroyed) render(); });
    };
    backdrop.querySelector('#mac-renderpt-buscar')?.addEventListener('click', runRenderPtBusca);
    backdrop.querySelector('#mac-renderpt-busca')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') runRenderPtBusca();
    });
    backdrop.querySelector('#mac-fontes-close')?.addEventListener('click', () => {
      overflowView = '';
      render();
    });
    backdrop.querySelectorAll('[data-mac-subfunction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectSubFunction(btn.getAttribute('data-mac-subfunction') || '');
      });
    });
    backdrop.querySelectorAll('[data-mac-fn-source]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingSacrificesRedirect = false;
        selectSource(btn.getAttribute('data-mac-fn-source') || 'clear_bible');
      });
    });
    backdrop.querySelector('#mac-open-sacrifices-vs')?.addEventListener('click', () => {
      const detail = { initialTab: 'sacrifices', initialBook: b, initialChapter: c, initialVerse: v };
      close();
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', { detail }));
    });
    backdrop.querySelector('#mac-tr-close')?.addEventListener('click', () => {
      showTrDrawer = false;
      overflowView = '';
      render();
    });
    backdrop.querySelector('#mac-tr-chapter-glosses')?.addEventListener('click', () =>
      runTranslationTask('chapter_glosses', { forceRetranslate: false })
    );
    backdrop.querySelector('#mac-tr-retranslate-chapter')?.addEventListener('click', () =>
      runTranslationTask('chapter_glosses', { forceRetranslate: true })
    );
    backdrop.querySelector('#mac-tr-lxx-glosses')?.addEventListener('click', () =>
      runTranslationTask('lxx_chapter_glosses', { forceRetranslate: false })
    );
    backdrop.querySelector('#mac-tr-lxx-retranslate')?.addEventListener('click', () =>
      runTranslationTask('lxx_chapter_glosses', { forceRetranslate: true })
    );
    backdrop.querySelector('#mac-tr-step-glosses')?.addEventListener('click', () =>
      runTranslationTask('step_chapter_glosses', { forceRetranslate: false })
    );
    backdrop.querySelector('#mac-tr-step-retranslate')?.addEventListener('click', () =>
      runTranslationTask('step_chapter_glosses', { forceRetranslate: true })
    );
    backdrop.querySelector('#mac-tr-all-speakers')?.addEventListener('click', () => runTranslationTask('all_speakers'));
    backdrop.querySelector('#mac-tr-all-notes')?.addEventListener('click', () => runTranslationTask('all_notes'));
    backdrop.querySelector('#mac-tr-cancel')?.addEventListener('click', () => {
      if (trAbort) {
        try { trAbort.abort(); } catch (err) { /* noop */ }
      }
    });

    backdrop.querySelectorAll('[data-mac-mode-bucket]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bucket = btn.getAttribute('data-mac-mode-bucket') || '';
        const val = btn.getAttribute('data-mac-mode-val') || 'pt';
        applyDisplayModeChange({ bucket, mode: val, applyAll: false });
      });
    });

    backdrop.querySelectorAll('[data-mac-mode-all]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-mac-mode-all') || 'pt';
        applyDisplayModeChange({ mode: val, applyAll: true });
      });
    });

    backdrop.querySelector('#mac-open-inbox')?.addEventListener('click', () => {
      close();
      if (typeof onOpenInboxSetup === 'function') onOpenInboxSetup();
    });

    // Botões de rodapé (IA com Grounding e Copiar Dados) sensíveis à Fonte/Autor ativo
    backdrop.querySelector('#mac-btn-copy-grounding')?.addEventListener('click', async () => {
      const txt = (activeSourceId !== 'clear_bible' && !isModuleSectionSource(activeSourceId))
        ? await extCtrl.buildAiGrounding()
        : await buildMaculaAiGroundingText(b, c, v, { edition: activeEdition });
      if (!txt) return;
      const ok = await copyTextSafe(txt);
      eventBus.emit(EVENTS.TOAST, ok ? 'Dados do Texto Original copiados.' : 'Não foi possível copiar.');
    });

    backdrop.querySelector('#mac-btn-send-ai')?.addEventListener('click', async () => {
      const isExt = activeSourceId !== 'clear_bible' && !isModuleSectionSource(activeSourceId);
      const grounding = isExt
        ? await extCtrl.buildAiGrounding()
        : await buildMaculaAiGroundingText(b, c, v, { edition: activeEdition });
      if (!grounding) return;

      const refLbl = isExt ? extCtrl.getActiveRefLabel() : formatReference(b, c, v);
      let prompt = '';

      if (isExt && activeSourceId === 'centerblc_lxx') {
        prompt = [
          `Faça uma análise exegética clara e fiel em português de ${refLbl} na Septuaginta (LXX — Rahlfs 1935 / CenterBLC) usando exclusivamente os dados linguísticos verificados abaixo (sem inventar morfologia ou lemas).`,
          'Destaque: (1) escolhas lexicais gregas relevantes da LXX, (2) morfologia verbal/nominal decisiva para o sentido, (3) eventuais nuances interpretativas características da Septuaginta frente ao Antigo Testamento hebraico e (4) importância para citações no Novo Testamento quando aplicável.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'stepbible_data') {
        prompt = [
          `Faça uma análise exegética clara e fiel em português de ${refLbl} baseada exclusivamente nos dados verificados do STEPBible (Tyndale House, Cambridge) abaixo (sem inventar variantes, homônimos ou morfologia).`,
          'Destaque: (1) palavras-chave com seus códigos Strong Estendidos (dStrong) e eventual desambiguação de homônimos (TBESH/TBESG), (2) variantes textuais multi-tradição (NA28/SBLGNT × TR/Bizantino no NT ou Ketiv/Qere no AT) se presentes, (3) identidade histórica exata dos nomes próprios individualizados (TIPNR) se houver e (4) implicações práticas para tradução e exegese.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'etcbc_peshitta') {
        prompt = [
          `Faça uma análise exegética clara e fiel em português de ${refLbl} na Peshitta Siríaca (ETCBC — Vrije Universiteit Amsterdam) usando exclusivamente os dados verificados abaixo (sem inventar morfologia ou raízes).`,
          'Destaque: (1) sentido literal do texto siríaco e vocábulos-chave com sua transliteração, (2) eventuais nuances interpretativas ou divergências da Peshitta frente ao Texto Massorético hebraico e à Septuaginta, (3) testemunha manuscrita quando informada e (4) relevância exegética para a compreensão do Antigo Testamento.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'bibcrit') {
        prompt = [
          `Faça uma análise crítica textual clara e fiel em português de ${refLbl} baseada exclusivamente nas colações verificadas do BibCrit (Jossifresben) abaixo (sem inventar manuscritos, datas ou leituras).`,
          'Destaque: (1) quais testemunhas textuais divergem entre si (MT, LXX, DSS, SP, Peshitta, Targum, Vulgata ou NT), (2) a natureza da divergência (idioma de tradução, variante de Vorlage, harmonização, tendência escribal ou variação numérica), (3) o grau de impacto exegético e teológico e (4) implicações práticas para tradução.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'etcbc_bhsa') {
        prompt = [
          `Faça uma análise sintático-discursiva clara e fiel em português de ${refLbl} baseada exclusivamente nos dados verificados do ETCBC BHSA (Vrije Universiteit Amsterdam) abaixo (sem inventar morfologia, raízes ou funções de sintagmas).`,
          'Destaque: (1) a hierarquia e o tipo das orações (ex.: Wayyiqtol, Qatal, Oração Nominal) e seus domínios discursivos (Narrativa N, Discurso Direto D, Citação Q), (2) a função sintática dos sintagmas-chave (Sujeito, Predicado, Objeto, Tempo, Lugar, Ênfase/Fronteamento), (3) binyanim e tempos verbais decisivos para o sentido e (4) implicações práticas para tradução e exegese.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'opentext_nt') {
        prompt = [
          `Faça uma análise linguística sistêmico-funcional (SFL) clara e fiel em português de ${refLbl} baseada exclusivamente nos dados verificados do OpenText.org (McMaster Divinity College) abaixo (sem inventar morfologia, funções de oração ou domínios semânticos).`,
          'Destaque: (1) a hierarquia das orações (Principal, Secundária, Encaixada) e a função dos componentes (Sujeito S, Predicador P, Complemento C, Adjunto A, Conjunção cj, Destinatário add), (2) a estrutura interna dos grupos de palavras (Núcleo/Head, Qualificador, Definidor, Especificador, Relator), (3) os domínios e subdomínios semânticos Louw-Nida e a morfologia grega decisiva para o sentido e (4) implicações práticas para tradução e exegese.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'openscriptures_hebrew_lexicon') {
        prompt = [
          `Faça uma análise lexical e de família de raízes em português para ${refLbl} baseada exclusivamente nos dados verificados do Open Scriptures HebrewLexicon (Brown-Driver-Briggs + Strong) abaixo (sem inventar raízes, etimologias ou sentidos).`,
          'Destaque: (1) a raiz hebraica/aramaica principal e como os sentidos se desdobram no verbete BDB (incluindo binyanim/troncos verbais quando presentes), (2) a relação com os derivados da mesma família de raiz, (3) a correspondência com o verbete Strong e (4) o cuidado exegético para não cair em falácia etimológica ao aplicar o sentido no contexto do versículo.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'chjensen_semantic_roles') {
        prompt = [
          `Faça uma análise semântico-cognitiva e verbal em português de ${refLbl} baseada exclusivamente nos dados verificados de Christian Højgaard Jensen (Semantic Roles in Biblical Hebrew) abaixo (sem inventar papéis, volição, causação ou morfologia).`,
          'Destaque: (1) a hierarquia de papéis cognitivos e o grau de agentividade (Volição, Instigação, Afetação e eventual negação/Frustrativo) se presentes no versículo, (2) o Aktionsart verbal (Ativo/Dinâmico vs. Estativo, marcação de Causação e classe semântica), (3) a distinção espacial dos complementos (Direcional vs. Locativo vs. Não-espacial) e o comportamento sintático dos particípios (pdp e ordem SV/VS) quando anotados, e (4) implicações práticas para tradução e exegese.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'centerblc_n1904') {
        prompt = [
          `Faça uma análise morfossintática e exegética clara e fiel em português de ${refLbl} baseada exclusivamente nos dados verificados do Nestle 1904 Text-Fabric (CenterBLC & ETCBC + BOLcomplement) abaixo (sem inventar morfologia, paralelos ou variantes).`,
          'Destaque: (1) palavras-chave com suas glosas PT-BR (BOL), morfologia, códigos Strong/Louw-Nida e frequência lexical no NT, (2) a estrutura de orações e sintagmas (regras sintáticas como S-V-O / P-VC-S, funções gramaticais, referentes e quadros argumentais), (3) eventuais sinais críticos/variantes no texto Nestle 1904 e a perícope paralela na Sinopse de Kurt Aland quando presente, e (4) implicações práticas para tradução e exegese.',
          '',
          grounding
        ].join('\n');
      } else if (isExt && activeSourceId === 'biblical_sacrifices') {
        prompt = [
          `Faça uma análise clara, fiel e bem estruturada em português sobre o Sistema Sacrificial Bíblico em ${refLbl} baseada exclusivamente nos dados verificados de biblical_sacrifices.db abaixo (sem inventar quantidades, ritos ou citações).`,
          'Mantenha separadas com rigor as quatro camadas: (1) Prescrição Legal do Texto Bíblico (tipo de oferta, animal/elemento, quantidades, ofertante e destino das partes), (2) Relatos Históricos Narrados / Profecia / Cumprimento NT e conexões AT ↔ NT, (3) Tradição Judaica Posterior — Mishná (Sefaria CC0 / Domínio Público) quando presente e (4) Evidência Zooarqueológica / Antigo Oriente Próximo quando aplicável.',
          '',
          grounding
        ].join('\n');
      } else {
        prompt = [
          `Faça uma análise exegética clara e fiel em português de ${refLbl} usando exclusivamente os dados linguísticos acadêmicos verificados abaixo (sem inventar morfologia ou raízes).`,
          'Destaque: (1) palavras-chave no original e seus sentidos exatos, (2) estrutura sintática/oração principal, (3) quem está falando e cadeia de participantes, e (4) condicionais ou variantes textuais se presentes.',
          '',
          grounding
        ].join('\n');
      }

      close();
      if (typeof onAskAiWithGrounding === 'function') {
        onAskAiWithGrounding(prompt);
      } else {
        window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
      }
    });

    backdrop.querySelector('#mac-btn-connectives')?.addEventListener('click', () => {
      if (typeof onOpenConnectives === 'function') onOpenConnectives();
    });
    backdrop.querySelector('#mac-btn-syntax-punctuation')?.addEventListener('click', () => {
      if (typeof onOpenSyntaxPunctuation === 'function') onOpenSyntaxPunctuation();
    });
    backdrop.querySelector('#mac-btn-tempos-aspecto')?.addEventListener('click', () => {
      if (typeof onOpenResource === 'function') onOpenResource('tempos-aspecto');
    });
    backdrop.querySelector('#mac-btn-rhetoric')?.addEventListener('click', () => {
      if (typeof onOpenRhetoric === 'function') onOpenRhetoric();
    });
    // EE-4: palavra tocada num painel externo (Fontes Originais)
    // vira a palavra compartilhada, para Renderizações/Biografia
    // abrirem nela.
    backdrop.querySelectorAll('[data-ext-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!sharedState) return;
        const idx = Number(btn.getAttribute('data-ext-tok-idx')) || 0;
        const tok = extCtrl && extCtrl.state && extCtrl.state.bundle
          && Array.isArray(extCtrl.state.bundle.tokens)
          ? extCtrl.state.bundle.tokens[idx] : null;
        if (tok && (tok.strong || tok.strongExt || tok.lemma)) {
          sharedState.selectedToken = {
            lemma: tok.lemma || '',
            strong: tok.strong || tok.strongExt || '',
            surface: tok.surface || '',
            translit: tok.translit || '',
            gloss: tok.glossCombined || tok.glossDisplay || tok.glossEn || ''
          };
        }
      });
    });

    if (activeSourceId !== 'clear_bible' && !isModuleSectionSource(activeSourceId)) {
      extCtrl.bindEvents(backdrop);
      return;
    }

    backdrop.querySelectorAll('[data-mac-ed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextEd = btn.getAttribute('data-mac-ed') || 'SBLGNT';
        if (nextEd === activeEdition) return;
        activeEdition = nextEd;
        trInspect = null;
        lastInspectedScopeKey = '';
        loadBundle();
      });
    });

    backdrop.querySelectorAll('[data-mac-diff-inspect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-mac-diff-inspect'));
        const diff = bundle && bundle.editionDiff;
        if (!diff) return;
        const analysis = diff.diffAnalysis || computeGreekEditionDiffSegments(diff.sblgntText, diff.n1904Text);
        const dv = analysis && Array.isArray(analysis.variants) ? analysis.variants[idx] : null;
        if (!dv) return;

        let targetEd = activeEdition;
        let wordIdx = activeEdition === 'N1904' ? dv.n1904WordIdx : dv.sblgntWordIdx;
        let sampleSurface = activeEdition === 'N1904' ? dv.n1904Text : dv.sblgntText;

        if (wordIdx < 0) {
          if (activeEdition === 'SBLGNT' && dv.n1904WordIdx >= 0) {
            targetEd = 'N1904';
            wordIdx = dv.n1904WordIdx;
            sampleSurface = dv.n1904Text;
          } else if (activeEdition === 'N1904' && dv.sblgntWordIdx >= 0) {
            targetEd = 'SBLGNT';
            wordIdx = dv.sblgntWordIdx;
            sampleSurface = dv.sblgntText;
          }
        }

        activeTab = 'interlinear';
        activeFunction = 'palavra';
        activeSubFunction = 'interlinear';
        sectionClosed = false;
        activeFocusSection = '';

        if (targetEd !== activeEdition) {
          activeEdition = targetEd;
          pendingInspectTarget = { wordIdx, surface: sampleSurface };
          trInspect = null;
          lastInspectedScopeKey = '';
          loadBundle();
          return;
        }

        selectedTokenIdx = resolveTokenIndexForDiffWord(bundle.tokens, wordIdx, sampleSurface);
        syncSharedSelection();
        occState = { label: '', loading: false, items: null, kind: '' };
        render();
      });
    });

    backdrop.querySelectorAll('[data-mac-tree-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syntaxVerseOnly = btn.getAttribute('data-mac-tree-scope') === 'verse';
        render();
      });
    });

    backdrop.querySelectorAll('[data-mac-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-mac-tok-idx')) || 0;
        if (activeTab === 'participants') {
          const clickedTok = bundle && bundle.tokens ? bundle.tokens[idx] : null;
          const pKey = clickedTok && Array.isArray(clickedTok.participantKeys) && clickedTok.participantKeys[0]
            ? clickedTok.participantKeys[0]
            : '';
          if (pKey) {
            highlightedParticipantRef = highlightedParticipantRef === pKey ? '' : pKey;
            render();
            return;
          }
        }
        selectedTokenIdx = idx;
        manualTokenSelection = true;
        syncSharedSelection();
        occState = { label: '', loading: false, items: null, kind: '' };
        render();
      });
    });

    backdrop.querySelectorAll('[data-mac-open-part]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const refKey = btn.getAttribute('data-mac-open-part') || '';
        if (!refKey) return;
        activeTab = 'participants';
        activeFunction = 'frase';
        activeSubFunction = 'participantes';
        sectionClosed = false;
        highlightedParticipantRef = refKey;
        render();
      });
    });

    backdrop.querySelectorAll('[data-mac-open-resource]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const resId = btn.getAttribute('data-mac-open-resource') || '';
        if (resId && typeof onOpenResource === 'function') onOpenResource(resId);
      });
    });
    backdrop.querySelectorAll('[data-mac-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-mac-dict') || '';
        const hint = btn.getAttribute('data-mac-dict-hint') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        if (!isEmbedded) close();
        onLookupDictionary(term, { moduleHint: hint, originVerse: v });
      });
    });

    const curTok = bundle && bundle.tokens ? bundle.tokens[selectedTokenIdx] : null;
    function runOccurrenceFilter(kind) {
      if (!curTok) return;
      if (kind === 'sense' && curTok.senseId) {
        loadOccurrencesFor(
          { senseId: curTok.senseId, testament: curTok.testament },
          curTok.senseLabelPt || 'Mesmo sentido',
          'sense'
        );
      } else if (kind === 'ln' && curTok.lnCode) {
        loadOccurrencesFor(
          { lnCode: curTok.lnCode, testament: 'NT' },
          `Louw-Nida ${extractFirstLnCode(curTok.lnCode)}`,
          'ln'
        );
      } else if (kind === 'strong' && curTok.strong) {
        loadOccurrencesFor(
          { strong: curTok.strong, testament: curTok.testament },
          `Strong ${curTok.strong}`,
          'strong'
        );
      }
    }
    backdrop.querySelector('#mac-btn-occ')?.addEventListener('click', () => {
      const kind = curTok && curTok.senseId ? 'sense' : (curTok && curTok.lnCode ? 'ln' : 'strong');
      runOccurrenceFilter(kind);
    });
    backdrop.querySelectorAll('[data-mac-occ-filter]').forEach((btn) => {
      btn.addEventListener('click', () => runOccurrenceFilter(btn.getAttribute('data-mac-occ-filter') || ''));
    });
    backdrop.querySelector('#mac-btn-synonyms')?.addEventListener('click', () => {
      if (curTok && curTok.lemma) loadSynonymsFor(curTok.lemma);
    });
    backdrop.querySelector('#mac-btn-word-biography')?.addEventListener('click', () => {
      if (!curTok || typeof onOpenWordBiography !== 'function') return;
      syncSharedSelection();
      onOpenWordBiography({
        lemma: curTok.lemma, strong: curTok.strong, surface: curTok.surface,
        translit: curTok.translit,
        gloss: curTok.glossCombined || curTok.glossDisplay || ''
      });
    });
    backdrop.querySelector('#mac-btn-constructions')?.addEventListener('click', () => {
      if (!curTok || typeof onOpenConstructions !== 'function') return;
      syncSharedSelection();
      onOpenConstructions({
        lemma: curTok.lemma, strong: curTok.strong, surface: curTok.surface,
        translit: curTok.translit,
        gloss: curTok.glossCombined || curTok.glossDisplay || ''
      });
    });
    backdrop.querySelectorAll('[data-mac-occ-lemma]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lem = btn.getAttribute('data-mac-occ-lemma') || '';
        if (lem) loadOccurrencesFor({ lemma: lem, testament: 'NT' }, `Lema ${lem}`);
      });
    });
    backdrop.querySelector('#mac-close-occ')?.addEventListener('click', () => {
      occState = { label: '', loading: false, items: null, kind: '' };
      render();
    });
    backdrop.querySelectorAll('[data-mac-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-mac-jump') || '').split(':').map(Number);
        if (jb > 0 && jc > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book: jb, chapter: jc, verse: jv || 1 });
        }
      });
    });

    backdrop.querySelectorAll('[data-mac-part-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const refId = btn.getAttribute('data-mac-part-ref') || '';
        if (!refId) return;
        highlightedParticipantRef = highlightedParticipantRef === refId ? '' : refId;
        render();
      });
    });
    backdrop.querySelector('#mac-clear-part')?.addEventListener('click', () => {
      highlightedParticipantRef = '';
      render();
    });
  }

  loadBundle();

  return {
    destroy: close,
    openTranslation,
    openInstalledSources,
    getApp() { return activeFunction; },
    getLocation() {
      return { book: b, chapter: c, verse: v };
    },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      // Invalida cargas em andamento da passagem anterior.
      bundleSeq += 1;
      sourceSeq += 1;
      const nb = Number(nextBook) || 1;
      const nc = Number(nextChapter) || 1;
      const nv = Number(nextVerse) || 1;
      b = nb;
      c = nc;
      v = nv;
      isNT = b >= 40;
      // Retórica só existe no Apocalipse: sair do livro 66 fecha a
      // seção e volta para a primeira de Frase e Discurso.
      if (activeSourceId === RETORICA_SOURCE_ID && b !== 66) {
        activeSourceId = 'clear_bible';
        if (activeSubFunction === 'retorica-apocalipse') activeSubFunction = 'arvore';
      }
      // Seção de módulo fora do escopo do novo livro (HOTTP no NT,
      // CNTR no AT, LXX no NT): volta para a primeira seção da
      // aplicação, sem pintar a seção errada na passagem nova.
      if (!macFindSubFunction(activeFunction, activeSubFunction, isNT, b)) {
        const primeira = macSubFunctionsFor(activeFunction, isNT, b)[0];
        activeSubFunction = primeira ? primeira.id : '';
        if (FONTES_NOVAS_SOURCES[activeSourceId]
          && !(primeira && primeira.sources.some((e) => e.sourceId === activeSourceId))) {
          activeSourceId = 'clear_bible';
        }
      }
      activeEdition = isNT ? 'SBLGNT' : 'WLC';
      selectedTokenIdx = 0;
      manualTokenSelection = false;
      highlightedParticipantRef = '';
      occState = { label: '', loading: false, items: null, kind: '' };
      synonymState = { lemma: '', loading: false, data: null };
      if (extCtrl && extCtrl.state) {
        extCtrl.state.book = nb;
        extCtrl.state.chapter = nc;
        extCtrl.state.verse = nv;
        extCtrl.state.viewBook = nb;
        extCtrl.state.viewChapter = nc;
        extCtrl.state.viewVerse = nv;
      }
      if (activeSourceId !== 'clear_bible' && !isModuleSectionSource(activeSourceId) && extCtrl && typeof extCtrl.reloadCurrent === 'function') {
        const mySeq = ++sourceSeq;
        queueSourceLoad(mySeq, () => extCtrl.reloadCurrent({ preserveSelection: false }));
      } else {
        loadBundle();
      }
    }
  };
}

// FIM macula-verse-panel.js
