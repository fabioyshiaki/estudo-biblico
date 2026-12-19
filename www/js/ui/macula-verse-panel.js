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
const MAC_APPS = [
  { id: 'palavra', label: 'Texto Original — Palavra', shortLabel: 'Texto Original' },
  { id: 'fontes-originais', label: 'Fontes Originais', shortLabel: 'Fontes Originais' },
  { id: 'renderizacoes', label: 'Renderizações', shortLabel: 'Renderizações' },
  { id: 'frase', label: 'Frase e Discurso', shortLabel: 'Frase e Discurso' },
  { id: 'variantes', label: 'Variantes e Versões', shortLabel: 'Variantes e Versões' }
];

// Seções de cada aplicação (cada recurso em uma aplicação só).
// Painéis inseparáveis (interlinear + inspetor + ocorrências:
// STEPBible, Septuaginta, Peshitta, BHSA, OpenText, Nestle 1904)
// ficam na aplicação da palavra, sem repetir o painel; verbete e
// ocorrências dessas fontes continuam dentro do próprio
// interlinear. Recensões da Septuaginta têm seção própria em
// Variantes e Versões, abrindo o painel dela com o seletor de
// recensão preservado.
const MAC_HIERARCHY = {
  palavra: [
    // Interlinear do Texto Original é o Clear-Bible; as demais
    // fontes no original moram na aplicação Fontes Originais.
    { id: 'interlinear', label: 'Interlinear', sources: [
      { sourceId: 'clear_bible', clearMode: 'palavra' }
    ] },
    { id: 'dicionario', label: 'Significado e campos semânticos', sources: [
      { sourceId: 'clear_bible', clearMode: 'significado' }
    ] },
    // Fontes novas (18/12/2026): dicionário semântico UBS da
    // palavra selecionada (módulo .ebapp; português oficial da
    // UBS, não necessariamente a ARC — declarado na seção).
    { id: 'ubs-dicionario', label: 'Dicionário semântico UBS', sources: [
      { sourceId: 'ubs_open_license', clearMode: 'ubs-dicionario' }
    ] },
    { id: 'raizes', label: 'Raízes e derivados (BDB)', sources: [
      { sourceId: 'openscriptures_hebrew_lexicon', subTab: 'verse' }
    ] },
    { id: 'buscar', label: 'Ocorrências da palavra', sources: [
      { sourceId: 'clear_bible', clearMode: 'ocorrencias' }
    ] },
    { id: 'pesquisa-bdb', label: 'Pesquisa BDB e Strong', sources: [
      { sourceId: 'openscriptures_hebrew_lexicon', subTab: 'search' }
    ] }
  ],
  // Fontes Originais: uma seção por fonte interlinear no original,
  // abrindo o painel inseparável dela (interlinear + inspetor +
  // ocorrências) sem repetir painel nem dado. Seção de fonte não
  // instalada não aparece na lista (sondagem de disponibilidade).
  'fontes-originais': [
    { id: 'fonte-lxx', label: 'Septuaginta (CenterBLC)', sources: [
      { sourceId: 'centerblc_lxx', subTab: '' }
    ] },
    { id: 'fonte-stepbible', label: 'STEPBible (Tyndale House)', sources: [
      { sourceId: 'stepbible_data', subTab: 'interlinear' }
    ] },
    { id: 'fonte-peshitta', label: 'Peshitta (ETCBC)', sources: [
      { sourceId: 'etcbc_peshitta', subTab: '' }
    ] },
    { id: 'fonte-bhsa', label: 'BHSA — Bíblia Hebraica (ETCBC)', sources: [
      { sourceId: 'etcbc_bhsa', subTab: 'interlinear' }
    ] },
    { id: 'fonte-opentext', label: 'OpenText (grego)', sources: [
      { sourceId: 'opentext_nt', subTab: 'interlinear' }
    ] },
    { id: 'fonte-n1904', label: 'Nestle 1904 (CenterBLC)', sources: [
      { sourceId: 'centerblc_n1904', subTab: 'interlinear' }
    ] }
  ],
  // Renderizações: ponto 12, item 1 — renderizações em português
  // por lexema (bcv-commons/lexeme-alignments CC0, 9 edições
  // agrupadas). Rótulo é "traduções em português", nunca ARC.
  renderizacoes: [
    { id: 'renderizacoes-pt', label: 'Como traduções em português renderizam', sources: [
      { sourceId: RENDER_PT_SOURCE_ID, clearMode: 'renderizacoes-pt' }
    ] }
  ],
  frase: [
    { id: 'arvore', label: 'Árvore da frase', sources: [
      { sourceId: 'clear_bible', clearMode: 'arvore' }
    ] },
    { id: 'oracoes', label: 'Orações e discurso', sources: [
      { sourceId: 'etcbc_bhsa', subTab: 'discourse' },
      { sourceId: 'opentext_nt', subTab: 'discourse' },
      { sourceId: 'centerblc_n1904', subTab: 'syntax' }
    ] },
    { id: 'condicionais', label: 'Orações condicionais', ntOnly: true, sources: [
      { sourceId: 'clear_bible', clearMode: 'condicionais' }
    ] },
    { id: 'participantes', label: 'Quem faz o quê — participantes e ações', sources: [
      { sourceId: 'clear_bible', clearMode: 'participantes' }
    ] },
    { id: 'falantes', label: 'Falantes e citações', sources: [
      { sourceId: 'clear_bible', clearMode: 'falantes' }
    ] },
    { id: 'acai', label: 'Referentes e falas (ACAI)', sources: [
      { sourceId: 'clear_bible', clearMode: 'acai' }
    ] },
    // Ponto 10, item 2: análise retórica computacional só do
    // Apocalipse (livro 66), fonte própria rotulada (Ziemińska 2026,
    // CC BY 4.0) — nunca pílula Clear-Bible. Fora do Apocalipse a
    // seção some da lista (revelationOnly).
    { id: 'retorica-apocalipse', label: 'Análise retórica do Apocalipse', revelationOnly: true, sources: [
      { sourceId: RETORICA_SOURCE_ID, clearMode: 'retorica-apocalipse' }
    ] },
    { id: 'papeis', label: 'Papéis semânticos', sources: [
      { sourceId: 'chjensen_semantic_roles', subTab: 'roles' }
    ] },
    { id: 'aktionsart', label: 'Aktionsart', sources: [
      { sourceId: 'chjensen_semantic_roles', subTab: 'aktionsart' }
    ] },
    { id: 'locdir', label: 'Locativo e direcional', sources: [
      { sourceId: 'chjensen_semantic_roles', subTab: 'locdir' }
    ] },
    { id: 'participles', label: 'Particípios', sources: [
      { sourceId: 'chjensen_semantic_roles', subTab: 'participles' }
    ] },
    { id: 'colostrucoes', label: 'Colostruções', sources: [
      { sourceId: 'chjensen_semantic_roles', subTab: 'collo' }
    ] },
    { id: 'nomes', label: 'Nomes / Homônimos', sources: [
      { sourceId: 'stepbible_data', subTab: 'names' }
    ] }
  ],
  variantes: [
    { id: 'critica', label: 'Crítica Textual', sources: [
      { sourceId: 'clear_bible', clearMode: 'critica' },
      { sourceId: 'stepbible_data', subTab: 'criticism' },
      { sourceId: 'bibcrit', subTab: '' }
    ] },
    // Fontes novas (18/12/2026), módulos .ebapp lidos sob demanda:
    // HOTTP só do AT; CNTR só do NT canônico; Orientais nos dois
    // testamentos; morfologia da LXX de Rahlfs (AT + deuterocanônicos
    // do módulo) aqui em Variantes, sem duplicar a Septuaginta
    // CenterBLC de Fontes Originais/recensões (outra fonte).
    { id: 'ubs-hottp', label: 'HOTTP — crítica textual (UBS)', scope: 'at', sources: [
      { sourceId: 'ubs_open_license', clearMode: 'ubs-hottp' }
    ] },
    { id: 'cntr', label: 'Manuscritos antigos (CNTR)', scope: 'nt-canon', sources: [
      { sourceId: 'cntr_manuscritos', clearMode: 'cntr' }
    ] },
    { id: 'orientais', label: 'Versões Orientais', sources: [
      { sourceId: 'versoes_orientais', clearMode: 'orientais' }
    ] },
    { id: 'lxx-morfologia', label: 'Septuaginta de Rahlfs — morfologia', scope: 'lxx', sources: [
      { sourceId: 'lxx_morfologia', clearMode: 'lxx-morfologia' }
    ] },
    { id: 'recensoes', label: 'Recensões da Septuaginta', sources: [
      { sourceId: 'centerblc_lxx', subTab: '' }
    ] },
    { id: 'sinopse', label: 'Sinopse de Aland', sources: [
      { sourceId: 'centerblc_n1904', subTab: 'synopsis' }
    ] }
  ]
};

// Entradas antigas (funções salvas/menus) caem na aplicação certa.
const MAC_LEGACY_FUNCTION_APP = {
  palavra: 'palavra', significado: 'palavra', ocorrencias: 'palavra',
  frase: 'frase', quem: 'frase', variantes: 'variantes'
};

// Fonte interlinear no original -> seção dela em Fontes Originais.
const MAC_FONTES_SOURCE_SECTION = {
  centerblc_lxx: 'fonte-lxx',
  stepbible_data: 'fonte-stepbible',
  etcbc_peshitta: 'fonte-peshitta',
  etcbc_bhsa: 'fonte-bhsa',
  opentext_nt: 'fonte-opentext',
  centerblc_n1904: 'fonte-n1904'
};

// Escopo por livro das seções de módulo: 'at' = 1–39 (HOTTP),
// 'nt-canon' = 40–66 (CNTR), 'lxx' = AT + deuterocanônicos que o
// módulo LXXMorfologia cobre (67–74 no mapa do serviço).
function macSectionScopeOk(sf, book = 0) {
  const b = Number(book) || 0;
  if (!sf || !sf.scope) return true;
  if (sf.scope === 'at') return b >= 1 && b <= 39;
  if (sf.scope === 'nt-canon') return b >= 40 && b <= 66;
  if (sf.scope === 'lxx') return (b >= 1 && b <= 39) || (b >= 67 && b <= 74);
  return true;
}

function macSubFunctionsFor(fnId, isNT, book = 0) {
  return (MAC_HIERARCHY[fnId] || []).filter((sf) => (!sf.ntOnly || isNT)
    && (!sf.revelationOnly || Number(book) === 66)
    && macSectionScopeOk(sf, book));
}

// Fonte de seção de módulo .ebapp (retórica, renderizações, fontes
// novas): tela própria, sem painel externo e sem macula_bible.db.
function isModuleSectionSource(sourceId) {
  return sourceId === RETORICA_SOURCE_ID
    || sourceId === RENDER_PT_SOURCE_ID
    || Boolean(FONTES_NOVAS_SOURCES[sourceId]);
}

function macFindSubFunction(fnId, subId, isNT, book = 0) {
  return macSubFunctionsFor(fnId, isNT, book).find((sf) => sf.id === subId) || null;
}

// Caminho função → subfunção para uma entrada (etiqueta, menu ou
// abertura direta), a partir da fonte/sub-aba/seção pedidas.
function macEntryFor({ sourceId = '', tab = '', subTab = '', focusSection = '', functionId = '', subFunctionId = '' } = {}, isNT = true, book = 0) {
  // Entrada antiga "Traduzir e IA": não é mais função; cai em Palavra
  // por palavra e o painel abre a gaveta/fontes pelo menu ⋮.
  if (functionId === 'traduzir') return { functionId: 'palavra', subFunctionId: 'interlinear' };
  // Renderizações saiu do Texto Original: entrada antiga (seção
  // salva, menu ou fonte) cai na aplicação própria.
  if (subFunctionId === 'renderizacoes-pt' || sourceId === RENDER_PT_SOURCE_ID) {
    return { functionId: 'renderizacoes', subFunctionId: 'renderizacoes-pt' };
  }
  // Fontes novas: seção/fonte cai na aplicação dela; fora do escopo
  // do livro (ex.: CNTR no AT, HOTTP no NT) cai na primeira seção
  // da aplicação, sem tela morta.
  const fontesNova = FONTES_NOVAS_SECTIONS[subFunctionId]
    || Object.entries(FONTES_NOVAS_SECTIONS)
      .filter(([, info]) => info.sourceId === sourceId)
      .map(([id, info]) => ({ id, ...info }))
      .find((info) => !functionId || info.functionId === functionId)
    || null;
  if (fontesNova) {
    const secaoId = fontesNova.id || subFunctionId;
    const sf = (MAC_HIERARCHY[fontesNova.functionId] || []).find((x) => x.id === secaoId);
    if (sf && macSectionScopeOk(sf, book)) {
      return { functionId: fontesNova.functionId, subFunctionId: secaoId };
    }
    const primeira = macSubFunctionsFor(fontesNova.functionId, isNT, book)[0];
    return { functionId: fontesNova.functionId, subFunctionId: primeira ? primeira.id : '' };
  }
  // Interlinear de fonte no original mora em Fontes Originais —
  // exceto os destinos próprios dessas fontes (crítica, recensões,
  // sinopse, nomes, orações), que continuam nas aplicações deles.
  const fontesSection = MAC_FONTES_SOURCE_SECTION[sourceId];
  if (fontesSection
    && (subFunctionId === 'interlinear'
      || (!subFunctionId && (!functionId || functionId === 'palavra') && !subTab))) {
    return { functionId: 'fontes-originais', subFunctionId: fontesSection };
  }
  functionId = MAC_LEGACY_FUNCTION_APP[functionId] || functionId;
  if (functionId && MAC_HIERARCHY[functionId]) {
    const subs = macSubFunctionsFor(functionId, isNT, book);
    const sub = subs.find((sf) => sf.id === subFunctionId)
      || subs.find((sf) => sf.sources.some((e) => e.sourceId === sourceId))
      || subs[0];
    return { functionId, subFunctionId: sub ? sub.id : '' };
  }
  if (focusSection === 'speakers') return { functionId: 'frase', subFunctionId: 'falantes' };
  if (focusSection === 'conditionals') return { functionId: 'frase', subFunctionId: 'condicionais' };
  if (focusSection === 'criticism') return { functionId: 'variantes', subFunctionId: 'critica' };
  if (sourceId === RETORICA_SOURCE_ID) {
    return Number(book) === 66
      ? { functionId: 'frase', subFunctionId: 'retorica-apocalipse' }
      : { functionId: 'frase', subFunctionId: 'arvore' };
  }
  if (sourceId === 'bibcrit') return { functionId: 'variantes', subFunctionId: 'critica' };
  if (sourceId === 'openscriptures_hebrew_lexicon') {
    return subTab === 'search'
      ? { functionId: 'palavra', subFunctionId: 'pesquisa-bdb' }
      : { functionId: 'palavra', subFunctionId: 'raizes' };
  }
  if (sourceId === 'chjensen_semantic_roles') {
    if (subTab === 'collo') return { functionId: 'frase', subFunctionId: 'colostrucoes' };
    if (subTab === 'participles') return { functionId: 'frase', subFunctionId: 'participles' };
    if (subTab === 'aktionsart') return { functionId: 'frase', subFunctionId: 'aktionsart' };
    if (subTab === 'locdir') return { functionId: 'frase', subFunctionId: 'locdir' };
    return { functionId: 'frase', subFunctionId: 'papeis' };
  }
  if (subTab === 'criticism') return { functionId: 'variantes', subFunctionId: 'critica' };
  if (subTab === 'synopsis') return { functionId: 'variantes', subFunctionId: 'sinopse' };
  if (subTab === 'names') return { functionId: 'frase', subFunctionId: 'nomes' };
  if (subTab === 'discourse' || subTab === 'syntax') return { functionId: 'frase', subFunctionId: 'oracoes' };
  if (tab === 'syntax') return { functionId: 'frase', subFunctionId: 'arvore' };
  if (tab === 'participants') return { functionId: 'frase', subFunctionId: 'participantes' };
  if (tab === 'discourse') return { functionId: 'frase', subFunctionId: 'falantes' };
  return { functionId: 'palavra', subFunctionId: 'interlinear' };
}

const MAC_EXCLUDED_SOURCE_IDS = new Set(['biblical_sacrifices', 'nuberea_unified_grammar']);


const RE_LOWFAT_NODE_ID = /^[onON]?(\d{2})(\d{3})(\d{3})(\d{3,4})$/;

let activeMaculaPanelClose = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatIntPt(num) {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  try {
    return n.toLocaleString('pt-BR');
  } catch (err) {
    return String(n);
  }
}

function formatProgressMetrics(done, total) {
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
  const safeDone = Math.max(0, Math.min(safeTotal || Infinity, Math.floor(Number(done) || 0)));
  if (safeTotal <= 0) {
    return { done: safeDone, total: 0, pctNum: 0, pctLabel: '0%' };
  }
  if (safeDone >= safeTotal) {
    return { done: safeTotal, total: safeTotal, pctNum: 100, pctLabel: '100%' };
  }
  const rawPct = (safeDone / safeTotal) * 100;
  const pctNum = Math.min(99.9, Math.max(0, rawPct));
  const pctLabel = pctNum >= 99.9
    ? '99,9%'
    : `${pctNum.toFixed(1).replace('.', ',')}%`;
  return { done: safeDone, total: safeTotal, pctNum, pctLabel };
}

function isRawNumericIdentifier(val) {
  return /^[onON]?\d{7,18}$/.test(String(val || '').trim());
}

function extractFirstLnCode(lnRaw) {
  const clean = String(lnRaw || '').trim();
  if (!clean) return '';
  return clean.split(/[\s,;|]+/)[0] || clean;
}

function parseNodeIdBcv(rawId) {
  const m = RE_LOWFAT_NODE_ID.exec(String(rawId || '').trim());
  if (!m) return null;
  const book = Number(m[1]);
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  if (book < 1 || book > 66 || chapter < 1 || verse < 1) return null;
  return { book, chapter, verse };
}

function formatSentenceSpanPt(book, ch1, v1, ch2, v2) {
  const start = formatReference(book, ch1, v1);
  if (ch1 === ch2 && v1 === v2) return start;
  if (ch1 === ch2) return `${start}–${v2}`;
  return `${start}–${ch2}:${v2}`;
}

function detectSyntaxTreeVerseSpan(rootNode, book, chapter, verse) {
  if (!rootNode || typeof rootNode !== 'object') {
    return { isMultiVerse: false, label: '' };
  }

  let minScore = Infinity;
  let maxScore = -Infinity;
  let minPair = null;
  let maxPair = null;

  const consider = (c, v) => {
    const chNum = Number(c) || 0;
    const vNum = Number(v) || 0;
    if (chNum <= 0 || vNum <= 0) return;
    const score = chNum * 1000 + vNum;
    if (score < minScore) {
      minScore = score;
      minPair = [chNum, vNum];
    }
    if (score > maxScore) {
      maxScore = score;
      maxPair = [chNum, vNum];
    }
  };

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.span) && node.span.length >= 4) {
      consider(node.span[0], node.span[1]);
      consider(node.span[2], node.span[3]);
    }
    if (node.k === 'w' && node.id) {
      const coords = parseNodeIdBcv(node.id);
      if (coords && coords.book === book) {
        consider(coords.chapter, coords.verse);
      }
      return;
    }
    if (Array.isArray(node.ch)) {
      for (const ch of node.ch) visit(ch);
    }
  };

  visit(rootNode);

  if (!minPair || !maxPair) {
    return { isMultiVerse: false, label: '' };
  }

  const isMulti = minPair[0] !== maxPair[0] || minPair[1] !== maxPair[1]
    || minPair[0] !== chapter || minPair[1] !== verse;

  if (!isMulti) {
    return { isMultiVerse: false, label: '' };
  }

  return {
    isMultiVerse: true,
    startChapter: minPair[0],
    startVerse: minPair[1],
    endChapter: maxPair[0],
    endVerse: maxPair[1],
    label: formatSentenceSpanPt(book, minPair[0], minPair[1], maxPair[0], maxPair[1])
  };
}

function pruneTreeToVerse(node, targetBook, targetChapter, targetVerse) {
  if (!node || typeof node !== 'object') return null;

  if (node.k === 'w') {
    const coords = parseNodeIdBcv(node.id);
    if (!coords) return node;
    return (coords.book === targetBook && coords.chapter === targetChapter && coords.verse === targetVerse)
      ? node
      : null;
  }

  const children = Array.isArray(node.ch) ? node.ch : [];
  const kept = [];
  for (const ch of children) {
    const pruned = pruneTreeToVerse(ch, targetBook, targetChapter, targetVerse);
    if (pruned) kept.push(pruned);
  }
  if (!kept.length) return null;
  return { ...node, ch: kept };
}

function buildDiffInlineTextHtml(parts, editionKey = 'sbl') {
  if (!Array.isArray(parts) || !parts.length) return '(ausente)';
  return parts.map((p) => {
    const safe = escapeHtml(p.text || '');
    if (!p.status || p.status === 'same') return safe;
    const modCls = p.status === 'added'
      ? (editionKey === 'n1904' ? 'mac-diff-tok--n1904' : 'mac-diff-tok--sbl')
      : (p.status === 'orthography' ? 'mac-diff-tok--ortho' : 'mac-diff-tok--changed');
    return `<mark class="mac-diff-tok ${modCls}">${safe}</mark>`;
  }).join(' ');
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

function triggerJsonDownload(fileName, jsonContent) {
  try {
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}

export function ensureMaculaPanelStyles() {
  if (typeof document === 'undefined') return;
  ensureExternalDbsPanelStyles();
  if (document.getElementById('macula-verse-panel-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-verse-panel-styles';
  st.textContent = `
    /* Etiquetas legadas mantidas por compatibilidade de estilos */
    .v-macula-bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      margin-left: 5px;
      vertical-align: middle;
    }
    .v-macula-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 8px;
      border-radius: 999px;
      border: none;
      background: var(--pill-bg, var(--accent, #274c77));
      color: #ffffff;
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 10.6px;
      font-weight: 700;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }
    .v-macula-pill--spk { background: var(--spk-col, #2563eb); }
    .v-macula-pill--cond { background: var(--cond-col, #059669); }
    .v-macula-pill--diff { background: #c2410c; }
    .v-macula-pill--open { background: var(--accent, #274c77); }
    .v-macula-pill--syntax { background: var(--syn-col, #7c3aed); }
    .v-macula-pill--grammar { background: var(--gram-col, #0d9488); }
    .v-macula-pill--discourse { background: var(--disc-col, #0284c7); }
    .v-macula-pill--semantic { background: var(--sem-col, #db2777); }

    /* Modal do Painel Linguístico do Texto Original */
    .mac-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1620;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .mac-sheet {
      width: min(760px, 100%);
      max-height: min(90dvh, 840px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 20px 54px rgba(0, 0, 0, 0.42);
    }
    .mac-embedded-host {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .mac-embedded-host .mac-sheet {
      width: 100%;
      height: 100%;
      max-width: none;
      max-height: none;
      border-radius: 0;
      border: 0;
      box-shadow: none;
      background: var(--bg-surface, #fbf9f4);
    }
    .mac-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 15px 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .mac-title {
      margin: 0;
      font-size: 16.5px;
      font-weight: 800;
      line-height: 1.2;
      color: var(--text-main, #1f2328);
    }
    .mac-sub {
      margin-top: 3px;
      font-size: 12.2px;
      color: var(--text-muted, #5a616a);
    }
    .mac-tabs {
      display: flex;
      gap: 5px;
      padding: 8px 14px;
      overflow-x: auto;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .mac-tab {
      min-height: 33px;
      padding: 4px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mac-tab.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    /* Hierarquia função → subfunção → fonte: as sub-abas próprias
       de cada fonte não aparecem mais dentro do painel (cada uma
       vive na sua função/subfunção); a navegação é pelos três
       níveis do topo. */
    .mac-step-subtabs, .mac-bhsa-subtabs, .mac-ot-subtabs,
    .mac-n1904-subtabs, .mac-bdb-subtabs, .mac-chj-subtabs,
    [data-bdb-subtab] {
      display: none !important;
    }
    .mac-subfn-bar {
      border-bottom: 0;
      padding-bottom: 2px;
    }
    /* Design 1: seções recolhíveis em linhas + atalhos no rodapé */
    .mac-section-list {
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.14));
    }
    .mac-section-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      min-height: 44px;
      padding: 9px 4px;
      border: 0;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.10));
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .mac-section-row.is-open {
      color: var(--accent, #274c77);
      font-weight: 800;
    }
    .mac-section-list--open {
      border-top: 0;
    }
    .mac-section-list--open .mac-section-row.is-open .mac-section-chevron {
      color: var(--accent, #274c77);
    }
    .mac-section-chevron {
      color: var(--text-muted, #5a616a);
      font-size: 16px;
      flex-shrink: 0;
    }
    .mac-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 13px 15px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .mac-orig-box {
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      font-size: 20px;
      line-height: 1.85;
      display: flex;
      flex-wrap: wrap;
      gap: 7px 8px;
      align-items: stretch;
    }
    .mac-orig-box.is-rtl {
      direction: rtl;
      text-align: right;
      font-size: 23px;
    }
    .mac-tok-chip {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 5px 8px 4px;
      border-radius: 8px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      cursor: pointer;
      line-height: 1.25;
      transition: border-color 0.12s ease, background 0.12s ease, opacity 0.12s ease, box-shadow 0.12s ease;
    }
    .mac-tok-chip.is-implicit {
      border-style: dashed;
      background: var(--bg-app, #f5f1e8);
    }
    .mac-tok-chip.is-implicit .mac-tok-surf {
      opacity: 0.78;
      font-weight: 600;
    }
    .mac-tok-chip.is-selected {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.13));
      box-shadow: 0 0 0 1.5px var(--accent, #274c77);
    }
    .mac-tok-chip.has-part-color {
      border-color: var(--p-border, var(--border));
      background: var(--p-soft, var(--bg-surface));
    }
    .mac-tok-chip.is-part-hl {
      border-color: var(--p-col, #d97706);
      background: var(--p-soft, rgba(217, 119, 6, 0.18));
      box-shadow: 0 0 0 2px var(--p-col, #d97706);
    }
    .mac-tok-chip.is-part-dim {
      opacity: 0.42;
    }
    .mac-tok-chip.is-protasis {
      border-bottom: 3px solid #2563eb;
    }
    .mac-tok-chip.is-apodosis {
      border-bottom: 3px solid #059669;
    }
    .mac-tok-pbadge {
      direction: ltr;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      margin-bottom: 2px;
      border-radius: 999px;
      background: var(--p-col, #2563eb);
      color: #ffffff;
      font-size: 9.5px;
      font-weight: 800;
      line-height: 1.45;
      letter-spacing: 0.02em;
    }
    .mac-tok-surf {
      font-size: 19px;
      font-weight: 700;
    }
    .mac-orig-box.is-rtl .mac-tok-surf {
      font-size: 22px;
    }
    .mac-tok-gloss {
      direction: ltr;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      max-width: 132px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mac-tok-gloss--orig {
      font-size: 10px;
      font-weight: 500;
      opacity: 0.78;
      font-style: italic;
    }
    .mac-card {
      padding: 12px 13px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 13.2px;
      line-height: 1.48;
    }
    .mac-card--accent {
      border-color: var(--accent, #274c77);
    }
    .mac-card--tr {
      border-color: #059669;
      background: rgba(5, 150, 105, 0.06);
    }
    .mac-card.is-focus-target {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 2px rgba(39, 76, 119, 0.25);
    }
    .mac-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-card-title {
      font-size: 14px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }

    /* Crítica Textual destacada da Clear-Bible (padrão de cartões STEPBible + diff inline) */
    .mac-diff-card {
      padding: 10px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--diff-col, #c2410c);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-diff-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--diff-col, #c2410c);
      color: #ffffff;
      font-size: 10.4px;
      font-weight: 800;
      line-height: 1.5;
      white-space: nowrap;
    }
    .mac-diff-pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 6px;
    }
    .mac-diff-side {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mac-diff-side-lbl {
      font-size: 10.4px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .mac-diff-side-txt {
      font-size: 15px;
      line-height: 1.55;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .mac-diff-side-txt.is-absent {
      font-size: 12.2px;
      font-weight: 600;
      font-style: italic;
      color: var(--text-muted, #5a616a);
    }
    .mac-diff-full-box {
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mac-diff-full-txt {
      font-size: 15.5px;
      line-height: 1.72;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-diff-tok {
      padding: 1px 4px;
      border-radius: 4px;
      font-weight: 700;
      color: inherit;
    }
    .mac-diff-tok--sbl {
      background: rgba(37, 99, 235, 0.18);
      box-shadow: inset 0 -2px 0 rgba(37, 99, 235, 0.72);
    }
    .mac-diff-tok--n1904 {
      background: rgba(13, 148, 136, 0.18);
      box-shadow: inset 0 -2px 0 rgba(13, 148, 136, 0.75);
    }
    .mac-diff-tok--changed {
      background: rgba(217, 119, 6, 0.22);
      box-shadow: inset 0 -2px 0 rgba(217, 119, 6, 0.8);
    }
    .mac-diff-tok--ortho {
      background: rgba(2, 132, 199, 0.16);
      box-shadow: inset 0 -2px 0 rgba(2, 132, 199, 0.65);
    }

    /* Placar de cobertura + seletores independentes PT-BR | Ambos | Original */
    .mac-tr-grid {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mac-tr-row {
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mac-tr-row--lxx {
      border-color: rgba(2, 132, 199, 0.42);
      background: rgba(2, 132, 199, 0.05);
    }
    .mac-tr-row--step {
      border-color: rgba(5, 150, 105, 0.46);
      background: rgba(5, 150, 105, 0.05);
    }
    .mac-tr-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-tr-cat {
      font-size: 12.6px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }
    .mac-tr-meta {
      font-size: 11.4px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .mac-tr-meta.is-complete {
      color: #047857;
    }
    .mac-tr-bar-track {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: var(--bg-app, #e8e3d8);
      overflow: hidden;
    }
    .mac-tr-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: #059669;
      transition: width 0.2s ease;
    }
    .mac-tr-bar-fill--partial { background: #2563eb; }
    .mac-tr-bar-fill--lxx { background: #0284c7; }
    .mac-tr-bar-fill--step { background: #059669; }
    .mac-tr-row-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mac-seg {
      display: inline-flex;
      align-items: center;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      padding: 2px;
      gap: 2px;
    }
    .mac-seg-btn {
      min-height: 25px;
      padding: 2px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-muted, #5a616a);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .mac-seg-btn.is-active {
      background: var(--accent, #274c77);
      color: #ffffff;
    }
    .mac-tr-subline {
      font-size: 11.2px;
      color: var(--text-muted, #5a616a);
    }
    .mac-orig-sub {
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
      font-style: italic;
      margin-top: 2px;
    }

    .mac-kv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 7px;
    }
    .mac-kv {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mac-kv-k {
      font-size: 10.6px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--text-muted, #5a616a);
    }
    .mac-kv-v {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .mac-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .mac-btn {
      min-height: 33px;
      padding: 4px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .mac-btn:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    .mac-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .mac-btn--ok {
      background: #059669;
      border-color: #059669;
      color: #ffffff;
    }
    .mac-btn--lxx {
      background: #0284c7;
      border-color: #0284c7;
      color: #ffffff;
    }
    .mac-btn--step {
      background: #059669;
      border-color: #059669;
      color: #ffffff;
    }
    .mac-btn--danger {
      border-color: rgba(198, 40, 40, 0.48);
      color: #c62828;
    }
    .mac-btn--sm {
      min-height: 27px;
      padding: 2px 9px;
      font-size: 11.4px;
    }
    .mac-part-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 32px;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1.5px solid var(--p-border, rgba(37, 99, 235, 0.55));
      background: var(--p-soft, rgba(37, 99, 235, 0.12));
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 700;
      cursor: pointer;
      text-align: left;
    }
    .mac-part-pill.is-active {
      background: var(--p-col, #2563eb);
      border-color: var(--p-col, #2563eb);
      color: #ffffff;
    }
    .mac-part-pill.is-active .mac-part-tag {
      background: rgba(255, 255, 255, 0.24);
      color: #ffffff;
    }
    .mac-part-pill.is-active .mac-part-sub {
      color: rgba(255, 255, 255, 0.9);
    }
    .mac-part-pill--inline {
      min-height: 25px;
      padding: 2px 8px;
      font-size: 12px;
    }
    .mac-part-pill--muted {
      border: 1px dashed var(--border, rgba(31, 35, 40, 0.28));
      background: var(--bg-surface, #ffffff);
      color: var(--text-muted, #5a616a);
      cursor: default;
      font-weight: 600;
    }
    .mac-part-tag {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--p-col, #2563eb);
      color: #ffffff;
      font-size: 10.6px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .mac-part-sub {
      font-size: 11.4px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
    }

    /* Árvore Sintática Multicor por Camada + Suporte Multi-Versículo */
    .mac-tree-span-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid rgba(37, 99, 235, 0.34);
      background: rgba(37, 99, 235, 0.08);
      font-size: 12px;
      line-height: 1.4;
      color: var(--text-main, #1f2328);
    }
    .mac-tree-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      padding: 6px 9px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      font-size: 11.2px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .mac-tree-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      border: 1px solid var(--d-col, #2563eb);
      background: var(--d-bg, rgba(37, 99, 235, 0.08));
      color: var(--d-col, #2563eb);
      font-size: 10.8px;
      font-weight: 800;
    }
    .mac-tree-node {
      border-left: 3.5px solid var(--d-col, #2563eb);
      background: var(--d-bg, rgba(37, 99, 235, 0.05));
      border-radius: 0 8px 8px 0;
      padding: 6px 8px 6px 10px;
      margin: 5px 0 5px 6px;
    }
    .mac-tree-node--clause {
      box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.05);
    }
    .mac-tree-lbl {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 11.3px;
      font-weight: 800;
      text-transform: uppercase;
      color: var(--d-col, #2563eb);
      margin-bottom: 4px;
    }
    .mac-tree-depth-tag {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      border-radius: 4px;
      background: var(--d-col, #2563eb);
      color: #ffffff;
      font-size: 9.8px;
      font-weight: 800;
      line-height: 1.5;
    }
    .mac-tree-leaf {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
      margin: 2px 6px 2px 0;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 2.5px solid var(--d-col, var(--accent, #274c77));
      background: var(--bg-surface, #ffffff);
      font-size: 13px;
    }
    .mac-tree-leaf.is-current-verse {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 1px rgba(39, 76, 119, 0.28);
      background: var(--bg-surface, #ffffff);
    }
    .mac-tree-leaf.is-other-verse {
      opacity: 0.56;
      border-style: dashed;
    }
    .mac-tree-vtag {
      font-size: 9.8px;
      font-weight: 800;
      padding: 0 4px;
      border-radius: 4px;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-muted, #5a616a);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
    }
    .mac-occ-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 230px;
      overflow-y: auto;
    }
    .mac-occ-item {
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .mac-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 10px 15px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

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

function renderLowfatNodeHtml(node, depth = 0, ctx = null) {
  if (!node || typeof node !== 'object') return '';
  const pal = getSyntaxDepthColor(depth);

  if (node.k === 'w') {
    const surf = String(node.s || '').trim() || '(impl.)';
    const rolePt = node.r ? translateSyntaxRolePt(node.r) : '';
    const glossInfo = node.g ? formatGlossByDisplayMode(node.g) : null;
    const glossDisp = glossInfo ? glossInfo.combined : '';
    const coords = ctx && ctx.isMultiVerse ? parseNodeIdBcv(node.id) : null;
    const isOtherVerse = Boolean(
      coords && (coords.chapter !== ctx.chapter || coords.verse !== ctx.verse)
    );
    const isCurrentInMulti = Boolean(ctx && ctx.isMultiVerse && !isOtherVerse);
    const leafCls = [
      'mac-tree-leaf',
      isCurrentInMulti ? 'is-current-verse' : '',
      isOtherVerse ? 'is-other-verse' : ''
    ].filter(Boolean).join(' ');

    const vTag = isOtherVerse
      ? `<span class="mac-tree-vtag">${coords.chapter !== ctx.chapter ? `${coords.chapter}:${coords.verse}` : `v.${coords.verse}`}</span>`
      : '';

    return `
      <span class="${leafCls}" style="--d-col:${escapeHtml(pal.color)};">
        ${vTag}
        <strong>${escapeHtml(surf)}</strong>
        ${rolePt ? `<span style="font-size:10.5px;font-weight:800;color:${escapeHtml(pal.color)};">${escapeHtml(rolePt)}</span>` : ''}
        ${glossDisp ? `<span style="font-size:11.5px;color:var(--text-muted);">"${escapeHtml(glossDisp)}"</span>` : ''}
      </span>
    `;
  }

  const children = Array.isArray(node.ch) ? node.ch : [];
  if (!children.length) return '';

  if (node.k === 'v') {
    return `<div>${children.map((ch) => renderLowfatNodeHtml(ch, depth, ctx)).join('')}</div>`;
  }

  const clsPt = node.c ? translateSyntaxRolePt(node.c) : '';
  const rolePt = node.r ? translateSyntaxRolePt(node.r) : '';
  const typePt = node.t ? translateSyntaxNodeTypePt(node.t) : '';

  const uniqueLabels = [];
  if (clsPt) uniqueLabels.push(clsPt);
  if (rolePt && rolePt.toLowerCase() !== clsPt.toLowerCase()) {
    uniqueLabels.push(rolePt);
  }

  const isClause = String(node.c || '').toLowerCase() === 'cl'
    || String(node.c || '').toLowerCase() === 'clause'
    || String(node.ru || '').toLowerCase().includes('cl');

  const spanBadge = (depth === 0 && Array.isArray(node.span) && node.span.length >= 4 && ctx && ctx.book)
    ? `<span class="mac-tree-vtag" style="text-transform:none;">${escapeHtml(formatSentenceSpanPt(ctx.book, node.span[0], node.span[1], node.span[2], node.span[3]))}</span>`
    : '';

  const labelText = uniqueLabels.join(' • ') || (depth === 0 ? 'Período / Oração' : 'Sintagma');
  const innerHtml = children.map((ch) => renderLowfatNodeHtml(ch, depth + 1, ctx)).join('');

  return `
    <div class="mac-tree-node${isClause ? ' mac-tree-node--clause' : ''}" style="--d-col:${escapeHtml(pal.color)};--d-bg:${escapeHtml(pal.bg)};">
      <div class="mac-tree-lbl">
        <span class="mac-tree-depth-tag">N${depth + 1}</span>
        <span>${escapeHtml(labelText)}${typePt ? ` <span style="opacity:0.78;">(${escapeHtml(typePt)})</span>` : ''}</span>
        ${spanBadge}
      </div>
      <div>${innerHtml}</div>
    </div>
  `;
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
    if (!sectionClosed && currentSubFunction() && currentSubFunction().id === nextSubFunction) {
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
  function openTranslation() {
    if (destroyed) return;
    trErrorText = '';
    overflowView = 'traduzir-pt';
    showTrDrawer = true;
    render();
    if (!trInspectLoading && (!trInspect || computeInspectionScopeKey() !== lastInspectedScopeKey)) {
      refreshTranslationInspection();
    }
  }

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

  async function refreshTranslationInspection() {
    if (destroyed) return;
    // Tradução pronta do módulo FontesOriginais_PT_ARC.ebapp; sem IA.
    const st = await ensureFontesOriginaisPtLoaded();
    if (destroyed) return;
    trInspect = st.loaded ? {
      translatedSpeakersCount: 0,
      translatedBibleGlossesCount: st.glossCount,
      translatedChapterGlossesCount: st.glossCount,
      translatedNotesCount: 0,
      moduleGlossCount: st.glossCount,
      moduleAlandCount: st.alandCount
    } : null;
    trInspectLoading = false;
    render();
  }

  async function applyDisplayModeChange({ bucket = '', mode = 'pt', applyAll = false } = {}) {
    if (trBusy || destroyed) return;
    if (applyAll) {
      setAllMaculaPtDisplayModes(mode);
    } else if (bucket) {
      setMaculaPtDisplayMode(bucket, mode);
    } else {
      return;
    }

    const modeName = mode === 'orig'
      ? 'Original (EN)'
      : (mode === 'both' ? 'PT-BR + Original' : 'Somente PT-BR');
    const targetName = applyAll
      ? 'todos os tipos'
      : (bucket === 'speaker' ? 'Falantes' : (bucket === 'gloss' ? 'Glosas' : 'Notas e Verbetes'));

    clearAllSourceCaches();

    if (activeSourceId === 'clear_bible') {
      await loadBundle({ preserveSelection: true });
    } else {
      await extCtrl.reloadCurrent({ preserveSelection: true });
      if (bundle && bundle.available) {
        getMaculaVerseBundle(b, c, v, { edition: activeEdition })
          .then((fresh) => {
            if (!destroyed && fresh) bundle = fresh;
          })
          .catch(() => {});
      }
    }

    if (applyAll || bucket === 'speaker') {
      notifyReaderBadgesRefresh();
    }
    eventBus.emit(EVENTS.TOAST, `Exibição de ${targetName}: ${modeName}.`);
  }

  async function runTranslationTask(kind, { forceRetranslate = false } = {}) {
    // Sem tradução por IA neste conteúdo (regra do Fabio, 18/12/2026):
    // a tradução vem pronta do módulo FontesOriginais_PT_ARC.ebapp.
    if (trBusy || destroyed) return;
    trBusy = true;
    trErrorText = '';
    trStatusText = 'Carregando traduções do módulo FontesOriginais_PT_ARC.ebapp...';
    render();
    try {
      const st = await ensureFontesOriginaisPtLoaded();
      if (destroyed) return;
      if (!st.loaded) {
        trStatusText = '';
        trErrorText = st.error || 'Módulo de traduções não encontrado no tablet.';
      } else {
        trStatusText = `Traduções do módulo carregadas: ${st.glossCount} glosas e ${st.alandCount} títulos da Sinopse de Aland em pt-BR (padrão ARC), sem tradução por IA.`;
        clearAllSourceCaches();
        if (activeSourceId === 'clear_bible') {
          await loadBundle({ preserveSelection: true });
        } else if (extCtrl && extCtrl.reloadCurrent) {
          await extCtrl.reloadCurrent({ preserveSelection: true });
        }
      }
      await refreshTranslationInspection();
    } catch (err) {
      if (!destroyed) {
        trErrorText = (err && err.message) || 'Falha ao carregar o módulo de traduções.';
        trStatusText = '';
      }
    } finally {
      if (!destroyed) {
        trBusy = false;
        trAbort = null;
        render();
      }
    }
  }

  function handleExportTranslationsBackup() {
    const stats = getMaculaPtCacheStats();
    if (!stats.totalCount) {
      eventBus.emit(EVENTS.TOAST, 'Ainda não há traduções salvas para exportar.');
      return;
    }
    const json = exportMaculaPtCacheJson();
    const ok = triggerJsonDownload('texto-original-traducoes-ptbr.json', json);
    eventBus.emit(
      EVENTS.TOAST,
      ok ? `Backup exportado (${stats.totalCount} traduções PT-BR).` : 'Não foi possível exportar o arquivo JSON.'
    );
  }

  function handleImportTranslationsBackup() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = await importMaculaPtCacheJson(text);
        clearAllSourceCaches();
        eventBus.emit(EVENTS.TOAST, `Backup importado: ${res.totalImported} tradução(ões) PT-BR restaurada(s).`);
        if (activeSourceId === 'clear_bible') {
          await loadBundle({ preserveSelection: true });
        } else {
          await extCtrl.reloadCurrent({ preserveSelection: true });
        }
        notifyReaderBadgesRefresh();
        await refreshTranslationInspection();
      } catch (err) {
        trErrorText = (err && err.message) || 'Arquivo JSON inválido.';
        render();
      }
    };
    input.click();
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

  function buildModeSegmentedHtml(bucket, activeMode) {
    const options = [
      { id: 'pt', label: 'PT-BR' },
      { id: 'both', label: 'Ambos' },
      { id: 'orig', label: 'Original' }
    ];
    return `
      <div class="mac-seg" role="group" aria-label="Modo de exibição de ${escapeHtml(bucket)}">
        ${options.map((opt) => `
          <button type="button"
            class="mac-seg-btn${activeMode === opt.id ? ' is-active' : ''}"
            data-mac-mode-bucket="${escapeHtml(bucket)}"
            data-mac-mode-val="${opt.id}"
            ${trBusy ? 'disabled' : ''}>
            ${opt.label}
          </button>
        `).join('')}
      </div>
    `;
  }

  function buildTranslationDrawerHtml() {
    const hasAnyDb = Boolean((bundle && bundle.available) || externalDbs.length > 0);
    if (!showTrDrawer || !hasAnyDb) return '';
    const hasMacula = Boolean(bundle && bundle.available);
    const hasLxx = Boolean(
      findExternalDbById('centerblc_lxx') ||
      (trInspect && trInspect.lxx && trInspect.lxx.available)
    );
    const hasStep = Boolean(
      findExternalDbById('stepbible_data') ||
      (trInspect && trInspect.step && trInspect.step.available)
    );
    const stats = (trInspect && trInspect.cacheStats) || getMaculaPtCacheStats();
    const modes = getAllMaculaPtDisplayModes();
    const chLabel = `${getBookName(b)} ${c}`;
    const lxxScope = getCurrentLxxScope();
    const stepScope = getCurrentStepScope();

    // 1. Métricas de Falantes (66 livros — Clear-Bible)
    const spkTotal = trInspect ? trInspect.totalSpeakersCount : 0;
    const spkDone = trInspect ? trInspect.translatedSpeakersCount : stats.speakerCount;
    const spkPend = trInspect ? trInspect.pendingSpeakersCount : null;
    const spkReqs = trInspect ? trInspect.estSpeakerRequests : 0;
    const spkMetrics = formatProgressMetrics(spkDone, spkTotal);
    const spkSubline = trInspect
      ? `Cache IA: ${formatIntPt(trInspect.cachedSpeakersCount)} • Dicionário fixo: ${formatIntPt(trInspect.staticSpeakersCount)}${spkPend > 0 ? ` • Faltam ${formatIntPt(spkPend)}` : ' • Cobertura completa nos 66 livros'}`
      : `Salvos no cache IA: ${formatIntPt(stats.speakerCount)}`;

    // 2A. Métricas de Glosas (Clear-Bible: Bíblia inteira + Capítulo atual)
    const bibleGlossTotal = trInspect ? trInspect.totalBibleGlossesCount : 0;
    const bibleGlossDone = trInspect ? trInspect.translatedBibleGlossesCount : stats.glossCount;
    const bibleGlossPend = trInspect ? trInspect.pendingBibleGlossesCount : null;
    const bibleGlossMetrics = formatProgressMetrics(bibleGlossDone, bibleGlossTotal);

    const chTotal = trInspect ? trInspect.totalChapterGlossesCount : 0;
    const chDone = trInspect ? trInspect.translatedChapterGlossesCount : 0;
    const chPend = trInspect ? trInspect.pendingChapterGlossesCount : null;
    const chReqs = trInspect ? trInspect.estChapterGlossRequests : 1;
    const chMetrics = formatProgressMetrics(chDone, chTotal);
    const glossSubline = trInspect
      ? `${chLabel}: ${formatIntPt(chMetrics.done)} / ${formatIntPt(chMetrics.total)} (${chMetrics.pctLabel})${bibleGlossPend > 0 ? ` • Faltam ${formatIntPt(bibleGlossPend)} na Bíblia inteira` : ' • Bíblia inteira concluída'}`
      : `Salvos no cache IA: ${formatIntPt(stats.glossCount)}`;

    // 2B. Métricas de Glosas (Septuaginta CenterBLC/LXX — isoladas do Clear-Bible)
    const lxxData = (trInspect && trInspect.lxx) || null;
    const lxxChTotal = lxxData ? lxxData.totalChapterGlossesCount : 0;
    const lxxChDone = lxxData ? lxxData.translatedChapterGlossesCount : 0;
    const lxxChPend = lxxData ? lxxData.pendingChapterGlossesCount : null;
    const lxxChReqs = lxxData ? lxxData.estChapterGlossRequests : 1;
    const lxxTotalUnique = lxxData ? lxxData.totalLxxGlossesCount : 0;
    const lxxChMetrics = formatProgressMetrics(lxxChDone, lxxChTotal);
    const lxxSubline = lxxData
      ? (lxxChTotal === 0
          ? `Sem glosas LXX para ${lxxScope.label}${lxxTotalUnique > 0 ? ` • Base LXX: ${formatIntPt(lxxTotalUnique)} glosas únicas` : ''}`
          : `${lxxScope.label}: ${lxxChPend > 0 ? `faltam ${formatIntPt(lxxChPend)} glosa(s) (~${lxxChReqs} req.)` : '100% traduzido na LXX'}${lxxTotalUnique > 0 ? ` • Total na LXX: ${formatIntPt(lxxTotalUnique)} glosas únicas` : ''}`)
      : `Calculando glosas da Septuaginta em ${lxxScope.label}...`;

    // 2C. Métricas de Glosas + Variantes + Longtext (STEPBible Tyndale House)
    const stepData = (trInspect && trInspect.step) || null;
    const stepChTotal = stepData ? stepData.totalChapterGlossesCount : 0;
    const stepChDone = stepData ? stepData.translatedChapterGlossesCount : 0;
    const stepChPend = stepData ? stepData.pendingChapterGlossesCount : null;
    const stepVarPend = stepData ? (Number(stepData.pendingVariantNotesCount) || 0) : 0;
    const stepTotalPending = (stepChPend !== null ? stepChPend : 0) + stepVarPend;
    const stepChReqs = stepData ? stepData.estChapterGlossRequests : 1;
    const stepTotalUnique = stepData ? stepData.totalStepGlossesCount : 0;
    const stepChMetrics = formatProgressMetrics(stepChDone, stepChTotal);
    const longSavedPart = stats.longtextCount > 0 ? ` • Verbetes/Fichas em cache: ${formatIntPt(stats.longtextCount)}` : '';
    const stepSubline = stepData
      ? (stepChTotal === 0
          ? `Sem glosas STEPBible para ${stepScope.label}${stepTotalUnique > 0 ? ` • Base STEPBible: ${formatIntPt(stepTotalUnique)} glosas únicas` : ''}${longSavedPart}`
          : `${stepScope.label}: ${stepTotalPending > 0 ? `faltam ${formatIntPt(stepChPend || 0)} glosa(s)${stepVarPend > 0 ? ` + ${formatIntPt(stepVarPend)} nota(s) de variante` : ''} (~${Math.max(1, stepChReqs)} req.)` : '100% traduzido (glosas e variantes)'}${longSavedPart}`)
      : `Calculando glosas do STEPBible em ${stepScope.label}...`;

    // 3. Métricas de Notas Condicionais (NT — Clear-Bible) + textos longos (TBES/TIPNR/Peshitta/BibCrit/BDB)
    const noteTotal = trInspect ? trInspect.totalNotesCount : 0;
    const noteDone = trInspect ? trInspect.translatedNotesCount : stats.noteCount;
    const notePend = trInspect ? trInspect.pendingNotesCount : null;
    const noteReqs = trInspect ? trInspect.estNoteRequests : 0;
    const noteMetrics = formatProgressMetrics(noteDone, noteTotal);
    const noteSubline = trInspect
      ? (notePend > 0
          ? `Faltam ${formatIntPt(notePend)} nota(s) (~${noteReqs} req.) • Controla também idioma de verbetes TBES/BDB, fichas TIPNR, Peshitta e BibCrit`
          : `Todas as notas condicionais do NT traduzidas • Verbetes/fichas/colações sob demanda: ${formatIntPt(stats.longtextCount || 0)}`)
      : `Salvas no cache IA: ${formatIntPt(stats.noteCount)} notas • ${formatIntPt(stats.longtextCount || 0)} textos longos`;

    const allSamePt = modes.speaker === 'pt' && modes.gloss === 'pt' && modes.note === 'pt';
    const allSameBoth = modes.speaker === 'both' && modes.gloss === 'both' && modes.note === 'both';
    const allSameOrig = modes.speaker === 'orig' && modes.gloss === 'orig' && modes.note === 'orig';

    const stepRowHtml = hasStep
      ? `
        <div class="mac-tr-row mac-tr-row--step">
          <div class="mac-tr-row-top">
            <span class="mac-tr-cat" style="color:#047857;">STEPBible (Tyndale House) — ${escapeHtml(stepScope.label)}</span>
            <span class="mac-tr-meta${stepChTotal > 0 && stepTotalPending === 0 ? ' is-complete' : ''}">
              ${stepChTotal > 0
                ? `${formatIntPt(stepChMetrics.done)} / ${formatIntPt(stepChMetrics.total)} (${stepChMetrics.pctLabel})`
                : (stepTotalUnique > 0 ? `${formatIntPt(stepTotalUnique)} glosas no STEPBible` : 'STEPBible pronto')}
            </span>
          </div>
          ${stepChTotal > 0 ? `
            <div class="mac-tr-bar-track">
              <div class="mac-tr-bar-fill mac-tr-bar-fill--step" style="width:${stepChMetrics.pctNum}%;"></div>
            </div>
          ` : ''}
          <div class="mac-tr-subline">${escapeHtml(stepSubline)}</div>
          <div class="mac-tr-row-foot">
            <div class="mac-btn-row">
              <button type="button" class="mac-btn mac-btn--step mac-btn--sm" id="mac-tr-step-glosses" ${trBusy || (stepChTotal === 0 && stepVarPend === 0) || (stepChPend === 0 && stepVarPend === 0) ? 'disabled' : ''}>
                ${stepChTotal > 0 && stepChPend === 0 && stepVarPend === 0
                  ? 'STEPBible 100% ✓'
                  : `Traduzir STEPBible${stepTotalPending > 0 ? ` (${formatIntPt(stepTotalPending)} • ~${Math.max(1, stepChReqs)} req.)` : ''}`}
              </button>
              ${stepChTotal > 0 ? `
                <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-step-retranslate" ${trBusy ? 'disabled' : ''} title="Retraduzir todas as glosas e notas de variantes deste capítulo no STEPBible">
                  Retraduzir
                </button>
              ` : ''}
            </div>
          </div>
        </div>
      `
      : '';

    const lxxRowHtml = hasLxx
      ? `
        <div class="mac-tr-row mac-tr-row--lxx">
          <div class="mac-tr-row-top">
            <span class="mac-tr-cat" style="color:#0369a1;">Septuaginta (LXX • CenterBLC) — ${escapeHtml(lxxScope.label)}</span>
            <span class="mac-tr-meta${lxxChTotal > 0 && lxxChPend === 0 ? ' is-complete' : ''}">
              ${lxxChTotal > 0
                ? `${formatIntPt(lxxChMetrics.done)} / ${formatIntPt(lxxChMetrics.total)} (${lxxChMetrics.pctLabel})`
                : (lxxTotalUnique > 0 ? `${formatIntPt(lxxTotalUnique)} glosas na LXX` : 'LXX pronta')}
            </span>
          </div>
          ${lxxChTotal > 0 ? `
            <div class="mac-tr-bar-track">
              <div class="mac-tr-bar-fill${lxxChMetrics.pctNum < 100 ? ' mac-tr-bar-fill--lxx' : ''}" style="width:${lxxChMetrics.pctNum}%;"></div>
            </div>
          ` : ''}
          <div class="mac-tr-subline">${escapeHtml(lxxSubline)}</div>
          <div class="mac-tr-row-foot">
            <div class="mac-btn-row">
              <button type="button" class="mac-btn mac-btn--lxx mac-btn--sm" id="mac-tr-lxx-glosses" ${trBusy || lxxChTotal === 0 || lxxChPend === 0 ? 'disabled' : ''}>
                ${lxxChTotal > 0 && lxxChPend === 0
                  ? 'LXX 100% ✓'
                  : `Traduzir LXX${lxxChPend !== null && lxxChPend > 0 ? ` (${formatIntPt(lxxChPend)} • ~${lxxChReqs} req.)` : ''}`}
              </button>
              ${lxxChTotal > 0 ? `
                <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-lxx-retranslate" ${trBusy ? 'disabled' : ''} title="Retraduzir todas as glosas deste capítulo na LXX para corrigir traduções antigas">
                  Retraduzir
                </button>
              ` : ''}
            </div>
          </div>
        </div>
      `
      : '';

    const speakersRowHtml = `
      <div class="mac-tr-row">
        <div class="mac-tr-row-top">
          <span class="mac-tr-cat">1. Falantes (66 livros — Clear-Bible)</span>
          <span class="mac-tr-meta${spkTotal > 0 && spkPend === 0 ? ' is-complete' : ''}">
            ${spkTotal > 0
              ? `${formatIntPt(spkMetrics.done)} / ${formatIntPt(spkMetrics.total)} (${spkMetrics.pctLabel})`
              : `${formatIntPt(stats.speakerCount)} salvos`}
          </span>
        </div>
        ${spkTotal > 0 ? `
          <div class="mac-tr-bar-track">
            <div class="mac-tr-bar-fill${spkMetrics.pctNum < 100 ? ' mac-tr-bar-fill--partial' : ''}" style="width:${spkMetrics.pctNum}%;"></div>
          </div>
        ` : ''}
        <div class="mac-tr-subline">${escapeHtml(spkSubline)}</div>
        <div class="mac-tr-row-foot">
          ${buildModeSegmentedHtml('speaker', modes.speaker)}
          ${hasMacula ? `
            <button type="button" class="mac-btn mac-btn--primary mac-btn--sm" id="mac-tr-all-speakers" ${trBusy || spkPend === 0 ? 'disabled' : ''}>
              ${spkPend === 0
                ? 'Falantes 100% ✓'
                : `Traduzir pendentes${spkPend !== null ? ` (${formatIntPt(spkPend)} • ~${spkReqs} req.)` : ''}`}
            </button>
          ` : ''}
        </div>
      </div>
    `;

    const clearGlossRowHtml = `
      <div class="mac-tr-row">
        <div class="mac-tr-row-top">
          <span class="mac-tr-cat">2. Glosas — Clear-Bible (Interlinear &amp; Árvore)</span>
          <span class="mac-tr-meta${bibleGlossTotal > 0 && bibleGlossPend === 0 ? ' is-complete' : ''}">
            ${bibleGlossTotal > 0
              ? `${formatIntPt(bibleGlossMetrics.done)} / ${formatIntPt(bibleGlossMetrics.total)} (${bibleGlossMetrics.pctLabel})`
              : `${formatIntPt(stats.glossCount)} salvas`}
          </span>
        </div>
        ${bibleGlossTotal > 0 ? `
          <div class="mac-tr-bar-track">
            <div class="mac-tr-bar-fill${bibleGlossMetrics.pctNum < 100 ? ' mac-tr-bar-fill--partial' : ''}" style="width:${bibleGlossMetrics.pctNum}%;"></div>
          </div>
        ` : ''}
        <div class="mac-tr-subline">${escapeHtml(glossSubline)}</div>
        <div class="mac-tr-row-foot">
          ${buildModeSegmentedHtml('gloss', modes.gloss)}
          ${hasMacula ? `
            <div class="mac-btn-row">
              <button type="button" class="mac-btn mac-btn--ok mac-btn--sm" id="mac-tr-chapter-glosses" ${trBusy || chPend === 0 ? 'disabled' : ''}>
                ${chPend === 0
                  ? `${escapeHtml(chLabel)} 100% ✓`
                  : `Traduzir ${escapeHtml(chLabel)}${chPend !== null ? ` (${formatIntPt(chPend)} • ${chReqs} req.)` : ''}`}
              </button>
              ${chTotal > 0 ? `
                <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-retranslate-chapter" ${trBusy ? 'disabled' : ''} title="Retraduzir todas as glosas de ${escapeHtml(chLabel)} para corrigir entradas antigas">
                  Retraduzir
                </button>
              ` : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;

    const notesRowHtml = `
      <div class="mac-tr-row">
        <div class="mac-tr-row-top">
          <span class="mac-tr-cat">3. Notas Condicionais, Verbetes, Fichas &amp; Colações</span>
          <span class="mac-tr-meta${noteTotal > 0 && notePend === 0 ? ' is-complete' : ''}">
            ${noteTotal > 0
              ? `${formatIntPt(noteMetrics.done)} / ${formatIntPt(noteMetrics.total)} (${noteMetrics.pctLabel})`
              : `${formatIntPt(stats.noteCount)} salvas`}
          </span>
        </div>
        ${noteTotal > 0 ? `
          <div class="mac-tr-bar-track">
            <div class="mac-tr-bar-fill${noteMetrics.pctNum < 100 ? ' mac-tr-bar-fill--partial' : ''}" style="width:${noteMetrics.pctNum}%;"></div>
          </div>
        ` : ''}
        <div class="mac-tr-subline">${escapeHtml(noteSubline)}</div>
        <div class="mac-tr-row-foot">
          ${buildModeSegmentedHtml('note', modes.note)}
          ${hasMacula ? `
            <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-all-notes" ${trBusy || notePend === 0 ? 'disabled' : ''}>
              ${notePend === 0
                ? 'Notas NT 100% ✓'
                : `Traduzir pendentes${notePend !== null ? ` (${formatIntPt(notePend)} • ~${noteReqs} req.)` : ''}`}
            </button>
          ` : ''}
        </div>
      </div>
    `;

    let orderedRowsHtml = `${speakersRowHtml}${clearGlossRowHtml}${lxxRowHtml}${stepRowHtml}${notesRowHtml}`;
    if (activeSourceId === 'stepbible_data') {
      orderedRowsHtml = `${stepRowHtml}${clearGlossRowHtml}${lxxRowHtml}${speakersRowHtml}${notesRowHtml}`;
    } else if (activeSourceId === 'centerblc_lxx') {
      orderedRowsHtml = `${lxxRowHtml}${clearGlossRowHtml}${stepRowHtml}${speakersRowHtml}${notesRowHtml}`;
    }

    return `
      <section class="mac-card mac-card--tr">
        <div class="mac-card-head">
          <div>
            <div class="mac-card-title" style="color:#047857;">Tradução PT-BR &amp; Controle de Idioma (Off-line)</div>
            <div style="font-size:11.6px;color:var(--text-muted);">
              Escolha separadamente se cada tipo exibe <strong>PT-BR</strong>, <strong>Ambos</strong> ou volta ao <strong>Original</strong> (sem apagar o cache).
            </div>
          </div>
          <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-close" ${trBusy ? 'disabled' : ''}>Fechar</button>
        </div>

        ${trStatusText ? `<div style="font-size:12.4px;font-weight:700;color:#047857;">${escapeHtml(trStatusText)}</div>` : ''}
        ${trErrorText ? `<div style="font-size:12.4px;font-weight:700;color:#b91c1c;">${escapeHtml(trErrorText)}</div>` : ''}
        ${trInspectLoading ? '<div style="font-size:12px;color:var(--text-muted);">Calculando totais reais nos bancos locais...</div>' : ''}

        <div class="mac-tr-grid">
          ${orderedRowsHtml}
        </div>

        <div class="mac-btn-row" style="border-top:1px solid var(--border);padding-top:7px;justify-content:space-between;">
          <div class="mac-btn-row">
            <span style="font-size:11.4px;font-weight:700;color:var(--text-muted);">Atalho rápido:</span>
            <button type="button" class="mac-btn mac-btn--sm${allSamePt ? ' mac-btn--primary' : ''}" data-mac-mode-all="pt" ${trBusy ? 'disabled' : ''}>Tudo PT-BR</button>
            <button type="button" class="mac-btn mac-btn--sm${allSameBoth ? ' mac-btn--primary' : ''}" data-mac-mode-all="both" ${trBusy ? 'disabled' : ''}>Tudo Ambos</button>
            <button type="button" class="mac-btn mac-btn--sm${allSameOrig ? ' mac-btn--primary' : ''}" data-mac-mode-all="orig" ${trBusy ? 'disabled' : ''}>Tudo Original</button>
          </div>
          ${trBusy ? '<button type="button" class="mac-btn mac-btn--danger mac-btn--sm" id="mac-tr-cancel">Cancelar</button>' : ''}
        </div>

      </section>
    `;
  }

  function buildTokensRibbonHtml(tokens, { colorParticipants = false } = {}) {
    const protSet = new Set();
    const apodSet = new Set();
    if (bundle && Array.isArray(bundle.conditionals)) {
      for (const cond of bundle.conditionals) {
        for (const id of cond.protasisTokenIds || []) protSet.add(id);
        for (const id of cond.apodosisTokenIds || []) apodSet.add(id);
      }
    }

    const activePartObj = highlightedParticipantRef && bundle && Array.isArray(bundle.participants)
      ? bundle.participants.find((p) => p.refId === highlightedParticipantRef) || null
      : null;

    return `
      <div class="mac-orig-box${bundle && bundle.isRtl ? ' is-rtl' : ''}">
        ${tokens.map((t, idx) => {
          const isSel = !colorParticipants && idx === selectedTokenIdx;
          const pKeys = Array.isArray(t.participantKeys) ? t.participantKeys : [];
          const hasPart = colorParticipants && Boolean(t.participantColor);
          const isPartHl = Boolean(highlightedParticipantRef && pKeys.includes(highlightedParticipantRef));
          const isPartDim = Boolean(colorParticipants && highlightedParticipantRef && !isPartHl);

          const effCol = isPartHl && activePartObj ? activePartObj.color : t.participantColor;
          const effSoft = isPartHl && activePartObj ? activePartObj.softColor : t.participantSoft;
          const effBorder = isPartHl && activePartObj ? activePartObj.borderColor : t.participantBorder;
          const effBadge = isPartHl && activePartObj ? activePartObj.badgeTag : t.participantBadge;

          const styleVars = (hasPart || isPartHl) && effCol
            ? ` style="--p-col:${escapeHtml(effCol)};--p-soft:${escapeHtml(effSoft)};--p-border:${escapeHtml(effBorder)};"`
            : '';

          const cls = [
            'mac-tok-chip',
            t.isImplicit ? 'is-implicit' : '',
            isSel ? 'is-selected' : '',
            hasPart ? 'has-part-color' : '',
            isPartHl ? 'is-part-hl' : '',
            isPartDim ? 'is-part-dim' : '',
            protSet.has(t.id) ? 'is-protasis' : '',
            apodSet.has(t.id) ? 'is-apodosis' : ''
          ].filter(Boolean).join(' ');

          const gPrimary = t.glossDisplay || t.glossEn;
          const gSecondary = t.glossSecondary || '';
          const gTooltip = t.glossCombined || gPrimary;
          const chipTitle = t.isImplicit
            ? `Morfema implícito/assimilado (${t.lemma || t.surface})`
            : (gTooltip ? `${t.surface} — ${gTooltip}` : t.surface);

          return `
            <button type="button" class="${cls}"${styleVars} data-mac-tok-idx="${idx}" title="${escapeHtml(chipTitle)}">
              ${(hasPart || isPartHl) && effBadge ? `<span class="mac-tok-pbadge">${escapeHtml(effBadge)}</span>` : ''}
              <span class="mac-tok-surf">${escapeHtml(t.surface)}</span>
              ${gPrimary ? `<span class="mac-tok-gloss">${escapeHtml(gPrimary)}</span>` : ''}
              ${gSecondary ? `<span class="mac-tok-gloss mac-tok-gloss--orig">${escapeHtml(gSecondary)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function buildInterlinearTabHtml(mode = 'palavra') {
    const tokens = (bundle && bundle.tokens) || [];
    if (!tokens.length) {
      return '<div class="mac-card">Nenhum token encontrado para este versículo na edição selecionada.</div>';
    }
    const tok = tokens[selectedTokenIdx] || tokens[0];
    const safeDomainVal = tok.domainPt
      || tok.lnCode
      || (tok.domainCode && !isRawNumericIdentifier(tok.domainCode) ? tok.domainCode : '')
      || '—';

    let glossFieldLabel = 'Glosa base (EN)';
    let glossFieldValue = tok.glossEn || '—';
    if (tok.glossDisplayMode === 'orig') {
      glossFieldLabel = 'Glosa (Original EN)';
      glossFieldValue = tok.glossEn || '—';
    } else if (tok.glossDisplayMode === 'both' && tok.glossPt) {
      glossFieldLabel = 'Glosa (PT-BR + Original)';
      glossFieldValue = tok.glossSecondary
        ? `${tok.glossDisplay} / ${tok.glossSecondary}`
        : tok.glossDisplay;
    } else if (tok.glossPt) {
      glossFieldLabel = 'Glosa (PT-BR)';
      glossFieldValue = tok.glossDisplay;
    }

    const kvItems = [
      { k: 'Lema original', v: tok.lemma || '—' },
      { k: 'Transliteração', v: tok.translit || '—' },
      { k: 'Código Strong', v: tok.strong || tok.strongExt || '—' },
      { k: 'Morfologia (PT-BR)', v: tok.morphPt || tok.morph || '—' },
      { k: glossFieldLabel, v: glossFieldValue },
      { k: tok.testament === 'NT' ? 'Domínio Louw-Nida' : 'Domínio SDBH', v: safeDomainVal }
    ];

    if (tok.senseLabelPt) {
      kvItems.push({
        k: tok.testament === 'NT' ? 'Sentido Contextual' : 'Sentido SDBH',
        v: tok.senseLabelPt
      });
    }
    if (tok.adjunctPt) {
      kvItems.push({ k: 'Tipo de Adjunto (NT)', v: tok.adjunctPt });
    }
    if (tok.ketivQere) {
      kvItems.push({ k: 'Ketiv / Qere (AT)', v: tok.ketivQere });
    }

    const resolvedRefsHtml = Array.isArray(tok.resolvedRefs) && tok.resolvedRefs.length
      ? `
        <div class="mac-kv" style="grid-column: 1 / -1;">
          <span class="mac-kv-k">Referente / Sujeito</span>
          <div class="mac-btn-row" style="margin-top:2px;">
            ${tok.resolvedRefs.map((r) => (
              r.isUnspecified || !r.refKey
                ? `<span class="mac-part-pill mac-part-pill--inline mac-part-pill--muted">${escapeHtml(r.displayName || 'Implícito / Não especificado')}</span>`
                : `
                  <button type="button" class="mac-part-pill mac-part-pill--inline"
                    style="--p-col:${escapeHtml(r.color)};--p-soft:${escapeHtml(r.softColor)};--p-border:${escapeHtml(r.borderColor)};"
                    data-mac-open-part="${escapeHtml(r.refKey)}"
                    title="Abrir em Participantes & Ações e destacar este participante">
                    <span class="mac-part-tag">${escapeHtml(r.badgeTag)}</span>
                    <span>${escapeHtml(r.displayName)}</span>
                    ${r.originRefPt && !r.sameVerse ? `<span class="mac-part-sub">(${escapeHtml(r.originRefPt)})</span>` : ''}
                  </button>
                `
            )).join('')}
          </div>
        </div>
      `
      : '';

    const firstLn = extractFirstLnCode(tok.lnCode);

    const synHtml = synonymState.lemma === tok.lemma && (synonymState.loading || synonymState.data)
      ? `
        <div class="mac-card" style="background:var(--bg-app);">
          <div class="mac-card-title">Sinônimos Gregos de ${escapeHtml(tok.lemma)}</div>
          ${synonymState.loading
            ? '<div style="color:var(--text-muted);">Consultando tabela de sinônimos...</div>'
            : (synonymState.data && synonymState.data.members && synonymState.data.members.length
                ? `<div class="mac-btn-row">${synonymState.data.members.map((m) => `
                    <button type="button" class="mac-btn" data-mac-occ-lemma="${escapeHtml(m.lemma)}">
                      <strong>${escapeHtml(m.lemma)}</strong>
                      <span style="color:var(--text-muted);font-weight:600;">${(m.glossDisplay || m.glossEn) ? `"${escapeHtml(m.glossDisplay || m.glossEn)}" • ` : ''}${m.ntCount}× NT</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhum grupo de sinônimos cadastrado para este lema.</div>')}
        </div>
      `
      : '';

    const occFilterHtml = `
      <div class="mac-btn-row" role="group" aria-label="Filtrar ocorrências">
        ${tok.senseId ? `<button type="button" class="mac-btn mac-btn--sm${occState.kind === 'sense' ? ' mac-btn--primary' : ''}" data-mac-occ-filter="sense">Mesmo sentido</button>` : ''}
        ${tok.lnCode ? `<button type="button" class="mac-btn mac-btn--sm${occState.kind === 'ln' ? ' mac-btn--primary' : ''}" data-mac-occ-filter="ln">Louw-Nida ${escapeHtml(firstLn)}</button>` : ''}
        ${tok.strong ? `<button type="button" class="mac-btn mac-btn--sm${occState.kind === 'strong' ? ' mac-btn--primary' : ''}" data-mac-occ-filter="strong">Strong ${escapeHtml(tok.strong)}</button>` : ''}
      </div>`;
    const occHtml = occState.loading || Array.isArray(occState.items)
      ? `
        <div class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências: ${escapeHtml(occState.label)}</span>
            <button type="button" class="mac-btn" id="mac-close-occ">&times;</button>
          </div>
          ${occFilterHtml}
          ${occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências no Texto Original...</div>'
            : (occState.items && occState.items.length
                ? `<div class="mac-occ-list">${occState.items.map((it) => {
                    const gTxt = it.glossCombined || it.glossDisplay || it.glossEn;
                    return `
                      <button type="button" class="mac-occ-item" data-mac-jump="${it.book}:${it.chapter}:${it.verse}">
                        <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.surface)}${gTxt ? ` ("${escapeHtml(gTxt)}")` : ''}</span>
                        <span style="color:var(--text-muted);font-size:11.5px;">${escapeHtml(it.morphPt || '')}</span>
                      </button>
                    `;
                  }).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma outra ocorrência encontrada.</div>')}
        </div>
      `
      : '';

    return `
      ${buildTokensRibbonHtml(tokens, { colorParticipants: false })}
      ${bundle.conditionals.length
        ? '<div style="font-size:11.5px;color:var(--text-muted);">Sublinhado azul = Prótase ("se...") • Sublinhado verde = Apódose ("então..."). Toque em qualquer palavra acima.</div>'
        : '<div style="font-size:11.5px;color:var(--text-muted);">Toque em qualquer palavra/morfema acima para inspecionar gramática, sentido e ocorrências. Morfemas entre parênteses como <strong>(ה)</strong> são implícitos/assimilados no texto hebraico.</div>'}

      <section class="mac-card mac-card--accent">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:18px;">${escapeHtml(tok.surface)}</span>
            ${tok.isImplicit ? '<div style="font-size:11.6px;color:var(--text-muted);font-weight:700;">Morfema implícito (assimilado na preposição/vogal do texto hebraico)</div>' : ''}
            ${tok.binyanSummary ? `<div style="font-size:12px;color:var(--accent);font-weight:700;">${escapeHtml(tok.stemOrTensePt)}: ${escapeHtml(tok.binyanSummary)}</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Token ${selectedTokenIdx + 1}/${tokens.length}</span>
        </div>

        <div class="mac-kv-grid">
          ${kvItems.map((kv) => `
            <div class="mac-kv">
              <span class="mac-kv-k">${escapeHtml(kv.k)}</span>
              <span class="mac-kv-v">${escapeHtml(kv.v)}</span>
            </div>
          `).join('')}
          ${resolvedRefsHtml}
        </div>

        <div class="mac-btn-row">
          ${mode !== 'ocorrencias' && tok.strong && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-mac-dict="${escapeHtml(tok.strong)}" data-mac-dict-hint="strong">Dicionário (${escapeHtml(tok.strong)})</button>` : ''}
          ${mode !== 'ocorrencias' && firstLn && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn" data-mac-dict="${escapeHtml(firstLn)}" data-mac-dict-hint="louw">Louw-Nida (${escapeHtml(firstLn)})</button>` : ''}
          ${mode === 'ocorrencias' && (tok.senseId || tok.lnCode || tok.strong) ? `<button type="button" class="mac-btn mac-btn--primary" id="mac-btn-occ">Buscar ocorrências</button>` : ''}
          ${mode === 'significado' && tok.testament === 'NT' && tok.lemma ? `<button type="button" class="mac-btn" id="mac-btn-synonyms">Sinônimos Gregos</button>` : ''}
          ${tok.lemma && typeof onOpenConstructions === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-constructions">Ver construções</button>' : ''}
          ${(tok.strong || tok.lemma) && typeof onOpenWordBiography === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-word-biography">Biografia da palavra</button>' : ''}
        </div>
      </section>

      ${mode === 'significado' ? synHtml : ''}
      ${mode === 'ocorrencias' ? occHtml : ''}
    `;
  }

  function buildSyntaxTabHtml() {
    if (!bundle || !bundle.syntaxTree || !bundle.syntaxTree.root) {
      return `
        <div class="mac-card">
          <div class="mac-card-title">Árvore Sintática não disponível neste versículo</div>
          <div style="color:var(--text-muted);">
            Em períodos contínuos multi-versículo (como 1Tm 1:5–7 ou Ef 1:3–14), é necessário atualizar o banco <code>macula_bible.db</code> com a versão mais recente do compilador de árvores sintáticas.
          </div>
        </div>
      `;
    }

    const spanInfo = detectSyntaxTreeVerseSpan(bundle.syntaxTree.root, b, c, v);
    const prunedRoot = spanInfo.isMultiVerse && syntaxVerseOnly
      ? (pruneTreeToVerse(bundle.syntaxTree.root, b, c, v) || bundle.syntaxTree.root)
      : bundle.syntaxTree.root;

    const depthMax = Math.max(1, Math.min(SYNTAX_DEPTH_COLORS.length, Number(bundle.syntaxTree.clauseDepth) || 4));
    const legendHtml = `
      <div class="mac-tree-legend">
        <span>Camadas:</span>
        ${SYNTAX_DEPTH_COLORS.slice(0, Math.max(4, depthMax)).map((col, idx) => `
          <span class="mac-tree-legend-item" style="--d-col:${escapeHtml(col.color)};--d-bg:${escapeHtml(col.bg)};">N${idx + 1}</span>
        `).join('')}
      </div>
    `;

    const spanBannerHtml = spanInfo.isMultiVerse
      ? `
        <div class="mac-tree-span-banner">
          <div>
            <strong>Período sintático contínuo: ${escapeHtml(spanInfo.label)}</strong>
            <div style="font-size:11.4px;color:var(--text-muted);">
              ${syntaxVerseOnly
                ? `Mostrando apenas os ramos com palavras do v. ${v}.`
                : `Palavras deste versículo (v. ${v}) em destaque; trechos de versículos vizinhos suavizados.`}
            </div>
          </div>
          <div class="mac-btn-row">
            <button type="button" class="mac-btn mac-btn--sm${!syntaxVerseOnly ? ' mac-btn--primary' : ''}" data-mac-tree-scope="full">Período completo</button>
            <button type="button" class="mac-btn mac-btn--sm${syntaxVerseOnly ? ' mac-btn--primary' : ''}" data-mac-tree-scope="verse">Somente v. ${v}</button>
          </div>
        </div>
      `
      : '';

    const renderCtx = {
      book: b,
      chapter: c,
      verse: v,
      isMultiVerse: spanInfo.isMultiVerse && !syntaxVerseOnly
    };

    return `
      <div class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Diagrama de Orações e Sintagmas (${escapeHtml(bundle.edition)})</span>
          <span style="font-size:12px;color:var(--text-muted);font-weight:700;">
            ${bundle.syntaxTree.clauseCount} oração(ões) • profundidade ${bundle.syntaxTree.clauseDepth}
          </span>
        </div>
        ${spanBannerHtml}
        ${legendHtml}
        <div style="overflow-x:auto;">
          ${renderLowfatNodeHtml(prunedRoot, 0, renderCtx)}
        </div>
      </div>
    `;
  }

  function buildParticipantsTabHtml() {
    const tokens = (bundle && bundle.tokens) || [];
    const parts = (bundle && bundle.participants) || [];
    const frames = (bundle && bundle.frameRelations) || [];

    return `
      ${tokens.length ? buildTokensRibbonHtml(tokens, { colorParticipants: true }) : ''}

      <section class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Rastreador de Participantes ("Quem é 'ele' no versículo?")</span>
          ${highlightedParticipantRef ? '<button type="button" class="mac-btn" id="mac-clear-part">Mostrar todos</button>' : ''}
        </div>
        ${parts.length
          ? `
            <div style="font-size:11.8px;color:var(--text-muted);">
              Cada cor (<strong>P1, P2, P3…</strong>) identifica um participante distinto no texto acima. Toque em um chip para destacar somente as palavras ligadas a ele.
            </div>
            <div class="mac-btn-row">${parts.map((p) => {
              const isAct = highlightedParticipantRef === p.refId;
              const originNote = p.originRefPt && !p.sameVerse ? ` • ${p.originRefPt}` : '';
              const occNote = p.tokenIds.length > 0 ? ` • ${p.tokenIds.length}×` : '';
              return `
                <button type="button" class="mac-part-pill${isAct ? ' is-active' : ''}"
                  style="--p-col:${escapeHtml(p.color)};--p-soft:${escapeHtml(p.softColor)};--p-border:${escapeHtml(p.borderColor)};"
                  data-mac-part-ref="${escapeHtml(p.refId)}">
                  <span class="mac-part-tag">${escapeHtml(p.badgeTag)}</span>
                  <span>${escapeHtml(p.displayName)}</span>
                  <span class="mac-part-sub">${escapeHtml(`${occNote}${originNote}`.replace(/^\s*•\s*/, ''))}</span>
                </button>
              `;
            }).join('')}</div>
          `
          : '<div style="color:var(--text-muted);">Nenhuma cadeia de correferência registrada neste versículo.</div>'}
      </section>

      <section class="mac-card">
        <div class="mac-card-title">Papéis Semânticos ("Quem faz o quê a quem")</div>
        ${frames.length
          ? frames.map((rel) => {
              const predGloss = rel.predicateGlossDisplay || rel.predicateGlossEn;
              return `
                <div style="padding:10px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);display:flex;flex-direction:column;gap:6px;">
                  <div><strong>${escapeHtml(rel.predicateSurface)}</strong>${predGloss ? ` — "${escapeHtml(predGloss)}"` : ''} <span style="font-size:11.8px;color:var(--text-muted);">(${escapeHtml(rel.predicateMorphPt || rel.predicateLemma)})</span></div>
                  <div style="display:flex;flex-direction:column;gap:5px;padding-left:6px;">
                    ${rel.arguments.map((a) => {
                      const targets = Array.isArray(a.targets) ? a.targets : [];
                      const targetsHtml = targets.length
                        ? targets.map((tg) => (
                            tg.isUnspecified || !tg.refKey
                              ? `<span class="mac-part-pill mac-part-pill--inline mac-part-pill--muted">${escapeHtml(tg.displayName || 'Implícito / Não especificado')}</span>`
                              : `
                                <button type="button" class="mac-part-pill mac-part-pill--inline${highlightedParticipantRef === tg.refKey ? ' is-active' : ''}"
                                  style="--p-col:${escapeHtml(tg.color)};--p-soft:${escapeHtml(tg.softColor)};--p-border:${escapeHtml(tg.borderColor)};"
                                  data-mac-part-ref="${escapeHtml(tg.refKey)}">
                                  ${tg.badgeTag ? `<span class="mac-part-tag">${escapeHtml(tg.badgeTag)}</span>` : ''}
                                  <span>${escapeHtml(tg.displayName)}</span>
                                  ${tg.originRefPt && !tg.sameVerse ? `<span class="mac-part-sub">(${escapeHtml(tg.originRefPt)})</span>` : ''}
                                </button>
                              `
                          )).join(' ')
                        : `<span class="mac-part-pill mac-part-pill--inline mac-part-pill--muted">${escapeHtml(a.targetSurface || a.targetRef || 'Implícito / Não especificado')}</span>`;
                      return `
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <strong style="font-size:12.4px;">&bull; ${escapeHtml(a.rolePt)}:</strong>
                          ${targetsHtml}
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')
          : '<div style="color:var(--text-muted);">Nenhum quadro semântico anotado neste versículo.</div>'}
      </section>
    `;
  }

  function buildClearBibleCriticismSectionHtml(diff) {
    if (!diff) {
      return `
        <section class="mac-card${activeFocusSection === 'criticism' ? ' is-focus-target' : ''}" data-mac-section="criticism">
          <div class="mac-card-title">Crítica Textual: SBLGNT &times; Nestle 1904</div>
          <div style="color:var(--text-muted);">SBLGNT e Nestle 1904 concordam substancialmente neste versículo.</div>
        </section>
      `;
    }

    const analysis = diff.diffAnalysis || computeGreekEditionDiffSegments(diff.sblgntText, diff.n1904Text);
    const diffVars = Array.isArray(analysis.variants) ? analysis.variants : [];

    const countSummary = diffVars.length
      ? `${diffVars.length} diferença${diffVars.length > 1 ? 's' : ''} destacada${diffVars.length > 1 ? 's' : ''}`
      : (diff.diffKindPt || 'Diferença registrada');

    const variantCardsHtml = diffVars.length
      ? diffVars.map((dv, idx) => {
          const canInspect = dv.sblgntWordIdx >= 0 || dv.n1904WordIdx >= 0;
          const inspectLabel = (dv.sblgntWordIdx >= 0 && dv.n1904WordIdx < 0 && activeEdition !== 'SBLGNT')
            ? 'Inspecionar (SBLGNT)'
            : ((dv.n1904WordIdx >= 0 && dv.sblgntWordIdx < 0 && activeEdition !== 'N1904')
                ? 'Inspecionar (N1904)'
                : 'Inspecionar');
          return `
            <div class="mac-diff-card" style="--diff-col:${escapeHtml(dv.badgeColor || '#c2410c')};">
              <div class="mac-card-head">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong style="font-size:12.4px;">Variante #${idx + 1}</strong>
                  <span class="mac-diff-badge" style="--diff-col:${escapeHtml(dv.badgeColor || '#c2410c')};">${escapeHtml(dv.badgePt)}</span>
                </div>
                ${canInspect ? `
                  <button type="button" class="mac-btn mac-btn--sm" data-mac-diff-inspect="${idx}">
                    ${escapeHtml(inspectLabel)}
                  </button>
                ` : ''}
              </div>
              <div style="font-size:12.2px;color:var(--text-main);">${escapeHtml(dv.summaryPt)}</div>
              <div class="mac-diff-pair">
                <div class="mac-diff-side">
                  <span class="mac-diff-side-lbl" style="color:var(--accent, #274c77);">SBLGNT</span>
                  <span class="mac-diff-side-txt${dv.sblgntText ? '' : ' is-absent'}">${escapeHtml(dv.sblgntText || '(ausente nesta edição)')}</span>
                </div>
                <div class="mac-diff-side">
                  <span class="mac-diff-side-lbl" style="color:#0d9488;">Nestle 1904</span>
                  <span class="mac-diff-side-txt${dv.n1904Text ? '' : ' is-absent'}">${escapeHtml(dv.n1904Text || '(ausente nesta edição)')}</span>
                </div>
              </div>
            </div>
          `;
        }).join('')
      : '';

    return `
      <section class="mac-card${activeFocusSection === 'criticism' ? ' is-focus-target' : ''}" data-mac-section="criticism">
        <div class="mac-card-head">
          <span class="mac-card-title">Crítica Textual: SBLGNT &times; Nestle 1904 (${escapeHtml(countSummary)})</span>
          <span style="font-size:11.6px;font-weight:700;color:#b45309;">${escapeHtml(diff.diffKindPt || diff.diffKind)}</span>
        </div>

        ${variantCardsHtml}
      </section>
    `;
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

  function buildConditionalsSectionHtml() {
    if (!isNT) return '';
    const conds = (bundle && bundle.conditionals) || [];
    const nonConds = (bundle && bundle.nonConditionals) || [];
    return `

        <section class="mac-card${activeFocusSection === 'conditionals' ? ' is-focus-target' : ''}" data-mac-section="conditionals">
          <div class="mac-card-title">Orações Condicionais do NT Grego</div>
          ${conds.length
            ? conds.map((cd) => {
                const timeTxt = cd.timeOrientationPt || cd.timeOrientation;
                const forceTxt = cd.illocutionaryForcePt || cd.illocutionaryForce;
                const noteTxt = cd.notesPt || cd.notes;
                const noteSec = cd.notesSecondary || '';
                const notePrefix = cd.notesDisplayMode === 'orig' ? 'Nota (Original):' : 'Nota:';
                return `
                  <div style="padding:10px 12px;border-radius:9px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(cd.classColor)};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                      <strong style="color:${escapeHtml(cd.classColor)};">${escapeHtml(cd.classLabelPt)}</strong>
                      <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(cd.refPt)}</span>
                    </div>
                    <div style="font-weight:700;">${escapeHtml(cd.translationHintPt)}</div>
                    <div style="color:var(--text-muted);">${escapeHtml(cd.explanationPt)}</div>
                    ${cd.protasisText ? `<div><strong style="color:#2563eb;">Prótase ("se..."):</strong> ${escapeHtml(cd.protasisText)}</div>` : ''}
                    ${cd.apodosisText ? `<div><strong style="color:#059669;">Apódose ("então..."):</strong> ${escapeHtml(cd.apodosisText)}</div>` : ''}
                    ${timeTxt || forceTxt ? `<div style="font-size:12px;color:var(--text-muted);">${[timeTxt ? `Tempo: ${timeTxt}` : '', forceTxt ? `Força ilocucionária: ${forceTxt}` : ''].filter(Boolean).join(' • ')}</div>` : ''}
                    ${noteTxt ? `<div style="font-size:12.2px;color:var(--text-muted);"><strong>${notePrefix}</strong> ${escapeHtml(noteTxt)}</div>` : ''}
                    ${noteSec ? `<div class="mac-orig-sub">Original: ${escapeHtml(noteSec)}</div>` : ''}
                  </div>
                `;
              }).join('')
            : '<div style="color:var(--text-muted);">Nenhuma oração condicional registrada neste versículo.</div>'}
          ${nonConds.length
            ? nonConds.map((nc) => {
                const catTxt = nc.categoryPt || nc.category;
                const noteTxt = nc.notesPt || nc.notes;
                const noteSec = nc.notesSecondary || '';
                return `
                  <div style="padding:9px 11px;border-radius:8px;border:1px solid rgba(217,119,6,0.35);background:rgba(217,119,6,0.08);">
                    <strong>Alerta Não-Condicional (${escapeHtml(catTxt)}):</strong> ${escapeHtml(nc.greekText || nc.refPt)}
                    ${noteTxt ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">${escapeHtml(noteTxt)}</div>` : ''}
                    ${noteSec ? `<div class="mac-orig-sub">Original: ${escapeHtml(noteSec)}</div>` : ''}
                  </div>
                `;
              }).join('')
            : ''}
        </section>
    `;
  }

  function buildDiscourseTabHtml() {
    return `${buildSpeakersSectionHtml()}${buildConditionalsSectionHtml()}${isNT ? buildClearBibleCriticismSectionHtml(bundle && bundle.editionDiff) : ''}`;
  }

  // Design 1: sem fileiras de função/subfunção. A seção aberta
  // sobe: o cabeçalho dela fica imediatamente acima do conteúdo
  // aberto, no topo da área de seções; as fechadas ficam abaixo do
  // conteúdo, na ordem original. Ao trocar, a anterior volta ao
  // lugar dela e a nova sobe; tocar na aberta recolhe tudo.
  function buildSectionRowHtml(x, isOpen) {
    return `
          <button type="button" class="mac-section-row${isOpen ? ' is-open' : ''}" data-mac-subfunction="${escapeHtml(x.id)}" aria-expanded="${isOpen ? 'true' : 'false'}">
            <span>${escapeHtml(x.label)}</span>
            <span class="mac-section-chevron">${isOpen ? '▾' : '›'}</span>
          </button>`;
  }

  function buildOpenSectionHeaderHtml() {
    const subs = visibleSubFunctions();
    if (!subs.length || sectionClosed) return '';
    const sf = currentSubFunction();
    if (!sf) return '';
    return `
      <nav class="mac-section-list mac-section-list--open" aria-label="Seção aberta">
        ${buildSectionRowHtml(sf, true)}
      </nav>
    `;
  }

  function buildSectionListHtml() {
    const subs = visibleSubFunctions();
    if (!subs.length) return '';
    const sf = currentSubFunction();
    const closed = sectionClosed ? subs : subs.filter((x) => !sf || x.id !== sf.id);
    if (!closed.length) return '';
    return `
      <nav class="mac-section-list" aria-label="Seções desta aplicação">
        ${closed.map((x) => buildSectionRowHtml(x, false)).join('')}
      </nav>
    `;
  }

  function buildSourcePillsHtml(hasClearBible) {
    const sf = currentSubFunction();
    if (!sf || !sf.sources.length) return '';
    const entries = sf.sources
      .filter((e) => (e.sourceId === 'clear_bible' || isModuleSectionSource(e.sourceId))
        ? true : findExternalDbById(e.sourceId));
    if (!entries.length) return '';
    const pills = entries.map((e) => {
      const isAct = activeSourceId === e.sourceId;
      if (e.sourceId === 'clear_bible') {
        const label = isNT ? 'Clear-Bible (NT)' : 'Clear-Bible (AT)';
        const tag = hasClearBible ? (isNT ? 'SBL/N1904' : 'WLC') : 'Ausente';
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="clear_bible" title="Clear-Bible"><span>${escapeHtml(label)}</span><span class="mac-src-pill-tag">${escapeHtml(tag)}</span></button>`;
      }
      if (e.sourceId === RETORICA_SOURCE_ID) {
        const tip = 'Análise retórica computacional do Apocalipse — Agnieszka B. Ziemińska (2026), dados CC BY 4.0, módulo RetoricaApocalipse.ebapp';
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="${RETORICA_SOURCE_ID}" title="${escapeHtml(tip)}"><span>Ziemińska 2026</span><span class="mac-src-pill-tag">CC BY 4.0</span></button>`;
      }
      if (e.sourceId === RENDER_PT_SOURCE_ID) {
        const tip = 'Renderizações em português por lexema — bcv-commons/lexeme-alignments (CC0), 9 edições agrupadas, módulo RenderizacoesPT.ebapp; não é a ARC';
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="${RENDER_PT_SOURCE_ID}" title="${escapeHtml(tip)}"><span>Traduções em português</span><span class="mac-src-pill-tag">CC0</span></button>`;
      }
      const fonteNova = FONTES_NOVAS_SOURCES[e.sourceId];
      if (fonteNova) {
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="${escapeHtml(e.sourceId)}" title="${escapeHtml(fonteNova.tip)}"><span>${escapeHtml(fonteNova.label)}</span><span class="mac-src-pill-tag">${escapeHtml(fonteNova.tag)}</span></button>`;
      }
      const db = findExternalDbById(e.sourceId);
      const col = (db && db.accentColor) || '#0284c7';
      const tip = db ? `${db.displayName} — Autor: ${db.author}${db.license ? ` (${db.license})` : ''}` : e.sourceId;
      return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:${escapeHtml(col)};" data-mac-fn-source="${escapeHtml(e.sourceId)}" title="${escapeHtml(tip)}"><span>${escapeHtml(db ? db.shortLabel : e.sourceId)}</span><span class="mac-src-pill-tag">${escapeHtml(db ? db.authorShort : '')}</span></button>`;
    }).join('');
    return `
      <div class="mac-src-bar" role="tablist" aria-label="Fonte desta seção">
        ${pills}
      </div>
    `;
  }

  function buildInstalledSourcesHtml() {
    const rows = [];
    if (bundle && bundle.available) {
      rows.push('<div><strong>Clear-Bible</strong> <span style="color:var(--text-muted);">— interlinear, sintaxe, participantes, falantes, condicionais e crítica SBLGNT × Nestle 1904.</span></div>');
    }
    for (const db of externalDbs) {
      const note = db.projectId === 'biblical_sacrifices'
        ? ' — recurso temático, agora no Estúdio Visual → Sacrifícios.'
        : (db.projectId === 'nuberea_unified_grammar'
            ? ' — registrada; fora da navegação até ter análise do versículo.'
            : '');
      rows.push(`<div><strong>${escapeHtml(db.displayName || db.shortLabel || db.projectId)}</strong> <span style="color:var(--text-muted);">— Autoria: ${escapeHtml(db.author || db.authorFull || db.authorShort || '')}${db.license ? ` • Licença: ${escapeHtml(db.license)}` : ''}${escapeHtml(note)}</span></div>`);
    }
    return `
      <section class="mac-card">
        <div class="mac-card-head">
          <div class="mac-card-title">Fontes instaladas</div>
          <button type="button" class="mac-btn mac-btn--sm" id="mac-fontes-close">Fechar</button>
        </div>
        ${rows.length
          ? `<div style="display:flex;flex-direction:column;gap:4px;font-size:12.4px;">${rows.join('')}</div>`
          : '<div style="color:var(--text-muted);">Nenhuma fonte instalada encontrada para este livro.</div>'}
      </section>
    `;
  }

  function ensureAcaiLoaded() {
    if (acaiState.loading || acaiState.versiculos) return;
    acaiState.loading = true;
    acaiState.error = null;
    Promise.all([loadAcaiEntidades(), loadAcaiVersiculos()])
      .then(([entidades, versiculos]) => {
        acaiState = { loading: false, entidades, versiculos, error: null };
        if (!destroyed) render();
      })
      .catch((err) => {
        acaiState = { loading: false, entidades: null, versiculos: null, error: err };
        if (!destroyed) render();
      });
  }

  function buildAcaiSectionHtml() {
    ensureAcaiLoaded();
    const code = ponto5Code(b, c, v);
    let inner = '';
    if (acaiState.loading || (!acaiState.versiculos && !acaiState.error)) {
      inner = '<div style="color:var(--text-muted);">Carregando referentes e falas do ACAI (módulo no tablet, padrão ARC)…</div>';
    } else if (acaiState.error) {
      inner = `<div style="color:var(--text-muted);">${escapeHtml(acaiState.error.message || 'Não foi possível ler o módulo ACAI instalado no tablet.')}</div>
        <div><button type="button" class="mac-btn" id="mac-acai-retry">Tentar de novo</button></div>`;
    } else {
      const nomeDe = (id) => (acaiState.entidades && acaiState.entidades.byId.get(id)) || null;
      inner = `<div data-ai-no-translate="1">${acaiVersiculoHtml(
        acaiDadosDoVersiculo(acaiState.versiculos, code), { nomeDe })}</div>
        <div style="color:var(--text-muted);font-size:12px;margin-top:8px;">
          Fonte: ACAI © 2025 Mission Mutual; dados ACAI © 2024 BiblioNexus — CC BY-SA 4.0.
          Entidades completas (fauna, flora, objetos e costumes, deidades, termos-chave) no
          Dicionário, pelo módulo ACAI_PT_ARC.dct.mybible; pessoas, lugares e grupos só como complemento
          marcado, sem duplicar as bases atuais. Sem tradução em tempo de execução.
        </div>`;
    }
    return `
      <section class="mac-card" data-mac-section="acai">
        <div class="mac-card-title">Referentes e falas (ACAI) — ${escapeHtml(ponto5RefLabel(code))}</div>
        ${inner}
      </section>
    `;
  }


  function ensureRetoricaLoaded() {
    // Com erro, só o botão Tentar de novo recarrega (sem laço de
    // renderização tentando de novo a cada quadro).
    if (retoricaState.loading || retoricaState.dados || retoricaState.error) return;
    retoricaState.loading = true;
    retoricaState.error = null;
    loadRetoricaApocalipse()
      .then((dados) => {
        retoricaState = { loading: false, dados, error: null };
        if (!destroyed) render();
      })
      .catch((err) => {
        retoricaState = { loading: false, dados: null, error: err };
        if (!destroyed) render();
      });
  }

  function buildRetoricaSectionHtml() {
    ensureRetoricaLoaded();
    let inner = '';
    if (retoricaState.loading || (!retoricaState.dados && !retoricaState.error)) {
      inner = '<div style="color:var(--text-muted);">Carregando a análise retórica do Apocalipse (módulo no tablet, padrão ARC)…</div>';
    } else if (retoricaState.error) {
      inner = `<div style="color:var(--text-muted);">${escapeHtml(retoricaState.error.message || 'Não foi possível ler o módulo RetoricaApocalipse.ebapp instalado no tablet.')}</div>
        <div><button type="button" class="mac-btn" id="mac-retorica-retry">Tentar de novo</button></div>`;
    } else {
      const dados = retoricaState.dados;
      const unidade = retoricaUnidadeDoVersiculo(dados, c, v);
      if (!unidade) {
        inner = '<div style="color:var(--text-muted);">Nenhuma unidade narrativa da análise cobre este versículo.</div>';
      } else {
        const linhas = [...dados.vetores]
          .map((vetor) => ({ ...vetor, valor: Number(unidade.vetores[vetor.id]) || 0 }))
          .sort((x, y) => y.valor - x.valor)
          .map((vetor) => `
            <div style="display:grid;grid-template-columns:minmax(0,1fr) 52px;gap:8px;align-items:center;padding:3px 0;">
              <div style="min-width:0;">
                <div style="font-size:12.6px;">${escapeHtml(vetor.rotulo)}</div>
                <div style="height:7px;border-radius:999px;background:var(--bg-app, #f5f1e8);border:1px solid var(--border, rgba(31,35,40,0.14));overflow:hidden;margin-top:2px;">
                  <div style="height:100%;width:${Math.max(0, Math.min(100, vetor.valor)).toFixed(1)}%;background:var(--accent, #274c77);"></div>
                </div>
              </div>
              <div style="text-align:right;font-variant-numeric:tabular-nums;font-size:12.6px;">${formatRetoricaPercentual(vetor.valor)}</div>
            </div>`).join('');
        const estabilidade = unidade.validacaoEstavel
          ? 'Esta unidade passou no critério de estabilidade da fonte.'
          : 'Atenção: esta unidade não passou no critério de estabilidade da fonte (só 16 das 30 passaram) — leia os percentuais com cautela.';
        inner = `
          <div style="color:var(--text-muted);font-size:12.4px;margin-bottom:6px;">
            Unidade narrativa <strong>${escapeHtml(unidade.intervalo)}</strong> (estrutura de Osborne) — o mesmo vetor vale para todos os versículos do intervalo, não é medida por versículo. ${escapeHtml(estabilidade)}
          </div>
          <div data-ai-no-translate="1">${linhas}</div>
          <div style="color:var(--text-muted);font-size:12px;margin-top:10px;display:flex;flex-direction:column;gap:6px;">
            <div>${escapeHtml(dados.metodo || '')}</div>
            <div>${escapeHtml(dados.limitacoes || '')}</div>
            <div>${escapeHtml(dados.atribuicao || '')}</div>
          </div>`;
      }
    }
    return `
      <section class="mac-card" data-mac-section="retorica-apocalipse">
        <div class="mac-card-title">Análise retórica do Apocalipse — ${escapeHtml(formatReference(b, c, v))}</div>
        ${inner}
      </section>
    `;
  }

  function buildRenderizacoesPtSectionHtml() {
    const tok = bundle && bundle.tokens ? (bundle.tokens[selectedTokenIdx] || bundle.tokens[0]) : null;
    const strong = tok ? String(tok.strong || tok.strongExt || '') : '';
    const chave = strong.toUpperCase();
    if (chave && renderPtState.chave !== chave && !renderPtState.loading) {
      renderPtState = { ...renderPtState, chave, loading: true, rows: null, error: null };
      getRenderizacoesDoStrong(strong)
        .then((rows) => { renderPtState = { ...renderPtState, loading: false, rows }; if (!destroyed) render(); })
        .catch((err) => { renderPtState = { ...renderPtState, loading: false, error: err }; if (!destroyed) render(); });
    }
    const linha = (r, reversa) => {
      const total = Number(r.eflomal || 0) + Number(r.gloss || 0);
      const metodos = [Number(r.eflomal) ? `estatístico ${r.eflomal}` : '', Number(r.gloss) ? `dicionário ${r.gloss}` : '',
        Number(r.spanext) ? `extensão ${r.spanext}` : '', Number(r.gapfill) ? `cobertura ${r.gapfill}` : ''].filter(Boolean).join(' · ');
      return `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:4px 0;border-bottom:1px solid var(--border, rgba(31,35,40,0.10));">
        <div style="min-width:0;"><strong>${escapeHtml(reversa ? `${r.strong} · ${r.lexeme}` : r.surface)}</strong>
        <div style="font-size:11.8px;color:var(--text-muted);">${escapeHtml(metodos)} · ${Number(r.edicoes || 0)} de 9 edições · confiança ${Math.round(Number(r.hi_conf || 0) * 100)}%</div></div>
        <div style="font-variant-numeric:tabular-nums;">${total}</div></div>`;
    };
    let inner = '';
    if (renderPtState.error) {
      inner = `<div style="color:var(--text-muted);">${escapeHtml(renderPtState.error.message || 'Não foi possível ler o módulo RenderizacoesPT.ebapp instalado no tablet.')}</div>
        <div><button type="button" class="mac-btn" id="mac-renderpt-retry">Tentar de novo</button></div>`;
    } else if (!strong) {
      inner = '<div style="color:var(--text-muted);">Selecione uma palavra com código Strong para ver como traduções em português a renderizam — ou use a busca reversa abaixo.</div>';
    } else if (renderPtState.loading || !renderPtState.rows) {
      inner = '<div style="color:var(--text-muted);">Consultando o módulo de renderizações em português…</div>';
    } else if (!renderPtState.rows.length) {
      inner = `<div style="color:var(--text-muted);">Nenhuma renderização em português atestada para ${escapeHtml(strong)} nas 9 edições agrupadas.</div>`;
    } else {
      inner = `<div style="font-size:12.4px;color:var(--text-muted);margin-bottom:4px;">${escapeHtml(tok.lemma || '')} · ${escapeHtml(strong)} — formas em português, da mais atestada para a menos:</div>`
        + renderPtState.rows.map((r) => linha(r, false)).join('');
    }
    const buscaHtml = renderPtState.buscaLoading
      ? '<div style="color:var(--text-muted);margin-top:6px;">Buscando…</div>'
      : (renderPtState.buscaRows
        ? (renderPtState.buscaRows.length
          ? `<div style="font-size:12.4px;color:var(--text-muted);margin:8px 0 4px;">Lexemas renderizados como “${escapeHtml(renderPtState.busca)}”:</div>`
            + renderPtState.buscaRows.map((r) => linha(r, true)).join('')
          : `<div style="color:var(--text-muted);margin-top:6px;">Nenhum lexema atestado para “${escapeHtml(renderPtState.busca)}”.</div>`)
        : '');
    return `
      <section class="mac-card" data-mac-section="renderizacoes-pt">
        <div class="mac-card-title">Como traduções em português renderizam — ${escapeHtml(formatReference(b, c, v))}</div>
        <div style="color:var(--text-muted);font-size:12.4px;margin-bottom:8px;">
          9 edições em português agrupadas (bcv-commons/lexeme-alignments, CC0) — <strong>não é a ARC</strong>,
          que não está confirmada entre elas. Agregado por tipo, sem posição no versículo; contagens somadas
          entre edições (o mesmo versículo conta em cada uma), separadas por método.
        </div>
        ${inner}
        <div style="margin-top:12px;display:flex;gap:8px;">
          <input type="text" id="mac-renderpt-busca" placeholder="Busca reversa: palavra em português (ex.: amor)"
            value="${escapeHtml(renderPtState.busca)}" style="flex:1;min-width:0;padding:8px;border-radius:8px;border:1px solid var(--border, rgba(31,35,40,0.2));background:var(--bg-app);color:var(--text-main);">
          <button type="button" class="mac-btn" id="mac-renderpt-buscar">Buscar</button>
        </div>
        ${buscaHtml}
      </section>
    `;
  }

  function buildClearFunctionHtml() {
    const sf = currentSubFunction();
    const mode = sf && sf.sources[0] ? (sf.sources[0].clearMode || '') : '';
    if (mode === 'significado') return buildInterlinearTabHtml('significado');
    if (mode === 'ocorrencias') return buildInterlinearTabHtml('ocorrencias');
    if (mode === 'arvore') return buildSyntaxTabHtml();
    if (mode === 'condicionais') return buildConditionalsSectionHtml();
    if (mode === 'participantes') return buildParticipantsTabHtml();
    if (mode === 'falantes') return buildSpeakersSectionHtml();
    if (mode === 'acai') return buildAcaiSectionHtml();
    if (mode === 'retorica-apocalipse') return buildRetoricaSectionHtml();
    if (mode === 'renderizacoes-pt') return buildRenderizacoesPtSectionHtml();
    if (FONTES_NOVAS_SECTIONS[mode]) {
      const tok = bundle && bundle.tokens
        ? (bundle.tokens[selectedTokenIdx] || bundle.tokens[0] || null)
        : null;
      return fontesNovas.build(mode, { book: b, chapter: c, verse: v, token: tok });
    }
    if (mode === 'critica') {
      return isNT
        ? buildClearBibleCriticismSectionHtml(bundle && bundle.editionDiff)
        : '<div class="mac-card"><div class="mac-card-title">Crítica Textual</div><div style="color:var(--text-muted);">No Antigo Testamento, a crítica textual fica nas outras fontes desta subfunção: STEPBible (Ketiv/Qere e tradições) e BibCrit (colação entre testemunhas). As recensões da Septuaginta ficam na seção própria desta aplicação.</div></div>';
    }
    return buildInterlinearTabHtml('palavra');
  }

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
          ? `${bundle.testament === 'OT' ? 'Antigo Testamento (Hebraico/Aramaico • WLC)' : `Novo Testamento (Grego • ${bundle.edition})`} • ${bundle.tokens.length} unidade(s)`
          : 'Análise do Texto Original (66 livros off-line)'))));

    const sectionListHtml = hasAnyDb ? buildSectionListHtml() : '';
    const openSectionHeaderHtml = hasAnyDb && overflowView !== 'fontes' ? buildOpenSectionHeaderHtml() : '';
    const sourceBarHtml = sectionClosed && overflowView !== 'fontes' ? '' : buildSourcePillsHtml(hasClearBible);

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
        : 'Nenhum recurso desta aplicação tem conteúdo nesta passagem.';
      bodyHtml = sacrificesRedirectHtml + (!visibleSubFunctions().length && hasAnyDb
        ? `<div class="mac-card" style="color:var(--text-muted);">${emptyMsg}</div>`
        : '');
    } else if (loading) {
      bodyHtml = '<div class="mac-card" style="text-align:center;padding:24px;">Consultando base do Texto Original off-line...</div>';
    } else if (overflowView === 'fontes') {
      bodyHtml = `${sacrificesRedirectHtml}${buildInstalledSourcesHtml()}`;
    } else if (isExternalActive) {
      bodyHtml = `${sacrificesRedirectHtml}${trHtml}${extCtrl.renderBodyHtml()}`;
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
              Para ativar análise interlinear dos 66 livros, árvores sintáticas, rastreador de participantes, condicionais do NT e citações de falantes, copie o arquivo <strong><code>macula_bible.db</code></strong> (ou bancos independentes como <code>centerblc_lxx.db</code>, <code>stepbible_data.db</code>, <code>etcbc_peshitta.db</code>, <code>bibcrit.db</code>, <code>etcbc_bhsa.db</code>, <code>opentext_nt.db</code>, <code>hebrew_lexicon.db</code>, <code>semantic_roles_bh.db</code>, <code>centerblc_n1904.db</code> e <code>biblical_sacrifices.db</code>) para <code>EstudoBiblico/Download/</code> ou <code>${escapeHtml((dbStatus && dbStatus.expectedPath) || 'EstudoBiblico/Bancos/MACULA/macula_bible.db')}</code>.
            </div>
          </details>
          ${typeof onOpenInboxSetup === 'function' ? '<div><button type="button" class="mac-btn mac-btn--primary" id="mac-open-inbox">Verificar pasta Download</button></div>' : ''}
        </div>
      `;
    } else {
      bodyHtml = `${sacrificesRedirectHtml}${trHtml}${buildClearFunctionHtml()}`;
    }

    const canUseAiFoot = isExternalActive
      ? extCtrl.hasDataForAi()
      : hasClearBible;

    backdrop.innerHTML = `
      <div class="mac-sheet">
        <div class="mac-head">
          <div style="min-width:0;">
            <h2 class="mac-title">${escapeHtml((MAC_APPS.find((a) => a.id === activeFunction) || MAC_APPS[0]).label)} — ${escapeHtml(refTitle)}</h2>
            <div class="mac-sub">${escapeHtml(headerSub)}</div>
          </div>
          <div class="mac-btn-row">
            ${hasAnyDb && !isEmbedded && !isRetoricaActive ? `
              <button type="button" class="mac-btn${showTrDrawer ? ' mac-btn--ok' : ''}" id="mac-btn-toggle-tr" title="Traduzir e alternar exibição (PT-BR / Ambos / Original)">Traduzir PT-BR</button>
            ` : ''}
            ${activeFunction === 'frase' && typeof onOpenConnectives === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-connectives">Analisar conectivos</button>' : ''}
            ${activeFunction === 'frase' && typeof onOpenSyntaxPunctuation === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-syntax-punctuation">Pontuação e variantes</button>' : ''}
            ${activeFunction === 'frase' && typeof onOpenRhetoric === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-rhetoric">Estrutura retórica</button>' : ''}
            ${activeSourceId === 'clear_bible' && isNT && hasClearBible ? `
              <button type="button" class="mac-btn${activeEdition === 'SBLGNT' ? ' mac-btn--primary' : ''}" data-mac-ed="SBLGNT">SBLGNT</button>
              <button type="button" class="mac-btn${activeEdition === 'N1904' ? ' mac-btn--primary' : ''}" data-mac-ed="N1904">N1904</button>
            ` : ''}
            ${!isEmbedded ? '<button type="button" class="mac-btn" id="mac-btn-close" aria-label="Fechar">&times;</button>' : ''}
          </div>
        </div>

        ${sourceBarHtml}

        <div class="mac-body">${openSectionHeaderHtml}${bodyHtml}${overflowView === 'fontes' ? '' : sectionListHtml}</div>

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

    bindEvents();

    // Ao abrir/trocar/recolher, leva o cabeçalho da seção (aberta
    // no topo, ou a recolhida de volta na lista) para a vista.
    if (pendingSectionScroll && !loading) {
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
    backdrop.querySelector('#mac-btn-connectives')?.addEventListener('click', () => {
      if (typeof onOpenConnectives === 'function') onOpenConnectives();
    });
    backdrop.querySelector('#mac-btn-syntax-punctuation')?.addEventListener('click', () => {
      if (typeof onOpenSyntaxPunctuation === 'function') onOpenSyntaxPunctuation();
    });
    backdrop.querySelector('#mac-btn-rhetoric')?.addEventListener('click', () => {
      if (typeof onOpenRhetoric === 'function') onOpenRhetoric();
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
