/**
 * Configuração e ajudantes do painel do Texto Original (lote A25a):
 * catálogo de aplicações/fontes, hierarquia de funções e formatações
 * pequenas, extraídos de macula-verse-panel.js com corpos idênticos.
 * Entrada/saída: funções puras sobre os catálogos; erro: valores
 * desconhecidos devolvem o padrão de sempre (nunca exceção).
 */

import { formatReference } from '../core/canon.js';
import { RENDER_PT_SOURCE_ID } from '../formats/renderizacoes-pt-service.js';
import { RETORICA_SOURCE_ID } from '../formats/retorica-apocalipse-service.js';
import { FONTES_NOVAS_SECTIONS, FONTES_NOVAS_SOURCES } from './fontes-novas-sections.js';

export const MAC_APPS = [
  { id: 'palavra', label: 'Texto Original — Palavra', shortLabel: 'Texto Original' },
  { id: 'contexto', label: 'Contexto da Palavra', shortLabel: 'Contexto da Palavra' },
  { id: 'fontes-originais', label: 'Fontes Originais', shortLabel: 'Fontes Originais' },
  { id: 'renderizacoes', label: 'Renderizações', shortLabel: 'Renderizações' },
  { id: 'frase', label: 'Frase e Discurso', shortLabel: 'Frase e Discurso' },
  { id: 'variantes', label: 'Variantes e Versões', shortLabel: 'Variantes e Versões' }
];

export const MAC_HIERARCHY = {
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
  // Contexto da Palavra (19/12/2026, pedido do Fabio): o que
  // ficou fora da ficha enxuta do Texto Original — sentido neste
  // contexto, relações/papéis no versículo, uso/ocorrências e
  // continuar estudando. Resumo e atalhos sobre o mesmo pacote do
  // versículo, sem duplicar Frase e Discurso nem Variantes.
  contexto: [
    { id: 'contexto-sentido', label: 'Sentido neste contexto', sources: [
      { sourceId: 'clear_bible', clearMode: 'contexto-sentido' }
    ] },
    { id: 'contexto-relacoes', label: 'Relações no versículo', sources: [
      { sourceId: 'clear_bible', clearMode: 'contexto-relacoes' }
    ] },
    { id: 'contexto-uso', label: 'Uso da palavra', sources: [
      { sourceId: 'clear_bible', clearMode: 'contexto-uso' }
    ] },
    { id: 'contexto-continuar', label: 'Continuar estudando', sources: [
      { sourceId: 'clear_bible', clearMode: 'contexto-continuar' }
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

export const MAC_LEGACY_FUNCTION_APP = {
  palavra: 'palavra', significado: 'palavra', ocorrencias: 'palavra',
  frase: 'frase', quem: 'frase', variantes: 'variantes'
};

export const MAC_FONTES_SOURCE_SECTION = {
  centerblc_lxx: 'fonte-lxx',
  stepbible_data: 'fonte-stepbible',
  etcbc_peshitta: 'fonte-peshitta',
  etcbc_bhsa: 'fonte-bhsa',
  opentext_nt: 'fonte-opentext',
  centerblc_n1904: 'fonte-n1904'
};

export function macSectionScopeOk(sf, book = 0) {
  const b = Number(book) || 0;
  if (!sf || !sf.scope) return true;
  if (sf.scope === 'at') return b >= 1 && b <= 39;
  if (sf.scope === 'nt-canon') return b >= 40 && b <= 66;
  if (sf.scope === 'lxx') return (b >= 1 && b <= 39) || (b >= 67 && b <= 74);
  return true;
}

export function macSubFunctionsFor(fnId, isNT, book = 0) {
  return (MAC_HIERARCHY[fnId] || []).filter((sf) => (!sf.ntOnly || isNT)
    && (!sf.revelationOnly || Number(book) === 66)
    && macSectionScopeOk(sf, book));
}

export function isModuleSectionSource(sourceId) {
  return sourceId === RETORICA_SOURCE_ID
    || sourceId === RENDER_PT_SOURCE_ID
    || Boolean(FONTES_NOVAS_SOURCES[sourceId]);
}

export function macFindSubFunction(fnId, subId, isNT, book = 0) {
  return macSubFunctionsFor(fnId, isNT, book).find((sf) => sf.id === subId) || null;
}

export function macEntryFor({ sourceId = '', tab = '', subTab = '', focusSection = '', functionId = '', subFunctionId = '' } = {}, isNT = true, book = 0) {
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

export const MAC_EXCLUDED_SOURCE_IDS = new Set(['biblical_sacrifices', 'nuberea_unified_grammar']);

export const RE_LOWFAT_NODE_ID = /^[onON]?(\d{2})(\d{3})(\d{3})(\d{3,4})$/;

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatIntPt(num) {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  try {
    return n.toLocaleString('pt-BR');
  } catch (err) {
    return String(n);
  }
}

export function formatProgressMetrics(done, total) {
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

export function isRawNumericIdentifier(val) {
  return /^[onON]?\d{7,18}$/.test(String(val || '').trim());
}

export function extractFirstLnCode(lnRaw) {
  const clean = String(lnRaw || '').trim();
  if (!clean) return '';
  return clean.split(/[\s,;|]+/)[0] || clean;
}

export function parseNodeIdBcv(rawId) {
  const m = RE_LOWFAT_NODE_ID.exec(String(rawId || '').trim());
  if (!m) return null;
  const book = Number(m[1]);
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  if (book < 1 || book > 66 || chapter < 1 || verse < 1) return null;
  return { book, chapter, verse };
}

export function formatSentenceSpanPt(book, ch1, v1, ch2, v2) {
  const start = formatReference(book, ch1, v1);
  if (ch1 === ch2 && v1 === v2) return start;
  if (ch1 === ch2) return `${start}–${v2}`;
  return `${start}–${ch2}:${v2}`;
}

export function buildDiffInlineTextHtml(parts, editionKey = 'sbl') {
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

export async function copyTextSafe(text) {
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

export function triggerJsonDownload(fileName, jsonContent) {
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
