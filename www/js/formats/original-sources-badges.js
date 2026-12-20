/**
 * Motor Unificado de Etiquetas por Função no Versículo + Menu de Recursos Disponíveis.
 * Reutilizável no Leitor Bíblico (`reader-view.js`) e na réplica da Exegese.
 *
 * Arquitetura (Fabio, 18/12/2026 — funções, não fontes):
 * - No fim do versículo aparecem no máximo Texto Original, Frase e Discurso,
 *   Variantes e Versões (só com variante/colação) e Sacrifícios.
 * - Clear-Bible, Septuaginta, STEPBible, Peshitta, BibCrit, BHSA, OpenText,
 *   BDB Raízes, Papéis Cognitivos e Nestle 1904 NÃO são etiquetas; continuam
 *   dentro do menu da função correspondente, nomeadas recurso a recurso.
 * - Ao tocar numa função, o menu lista função → subfunção → fonte e entra
 *   direto na aplicação/seção escolhida, sem perder nenhum destino antigo.
 * - Suporta registro modular de provedores de resumo por capítulo
 *   (`registerExternalSourceSummaryProvider`) para acoplar novos bancos sem
 *   alterar o Leitor nem a Exegese.
 */

import { formatReference } from '../core/canon.js';
import { verseTagIconSvg, verseTagCountHtml } from './verse-tag-icons.js';
import {
  isMaculaReady,
  getMaculaChapterMarkers
} from './macula-service.js';
import {
  getExternalDbsForBook,
  getCenterBlcLxxChapterSummary
} from './external-dbs-service.js';
import { getStepBibleChapterSummary } from './stepbible-service.js';

/**
 * Rótulos curtos padronizados para as pílulas sobre os versículos (sem parênteses longos).
 * O nome completo continua sendo exibido no cabeçalho do menu ao tocar na etiqueta.
 */
const PILL_LABELS_BY_PROJECT_ID = Object.freeze({
  centerblc_lxx: 'Septuaginta',
  stepbible_data: 'STEPBible',
  etcbc_peshitta: 'Peshitta',
  bibcrit: 'BibCrit',
  etcbc_bhsa: 'BHSA',
  opentext_nt: 'OpenText',
  openscriptures_hebrew_lexicon: 'BDB Raízes',
  chjensen_semantic_roles: 'Papéis Cognitivos',
  centerblc_n1904: 'Nestle 1904',
  nuberea_unified_grammar: 'Gramática Unificada',
  biblical_sacrifices: 'Sacrifícios'
});

// Design 1 (16/12/2026): três aplicações — Texto Original
// (palavra), Frase e Discurso e Variantes e Versões. O menu da
// etiqueta lista aplicação e seção e abre na aplicação certa.
// Sacrifícios abre no Estúdio Visual. A Gramática Unificada sai da
// navegação e fica registrada no menu ⋮ → Fontes instaladas.
const FUNCTION_LABELS = Object.freeze({
  palavra: 'Texto Original — Palavra',
  frase: 'Frase e Discurso',
  variantes: 'Variantes e Versões'
});

// Etiquetas visíveis no versículo: função, nunca nome de fonte/projeto.
const FUNCTION_BADGES = Object.freeze([
  { functionId: 'palavra', label: 'Texto Original', fullName: 'Texto Original', badgeColor: '#1e9e3a' },
  { functionId: 'frase', label: 'Frase e Discurso', fullName: 'Frase e Discurso', badgeColor: '#7b2cbf' },
  { functionId: 'variantes', label: 'Variantes e Versões', fullName: 'Variantes e Versões', badgeColor: '#1457d9' },
  { functionId: 'biblical_sacrifices', label: 'Sacrifícios', fullName: 'Sacrifícios', badgeColor: '#b87333' }
]);

const SOURCE_LABELS_BY_ID = Object.freeze({
  clear_bible: 'Clear-Bible',
  centerblc_lxx: 'Septuaginta',
  stepbible_data: 'STEPBible',
  etcbc_peshitta: 'Peshitta',
  bibcrit: 'BibCrit',
  etcbc_bhsa: 'BHSA',
  opentext_nt: 'OpenText',
  openscriptures_hebrew_lexicon: 'BDB Raízes',
  chjensen_semantic_roles: 'Papéis Cognitivos',
  centerblc_n1904: 'Nestle 1904',
  biblical_sacrifices: 'Sacrifícios'
});

function functionIdForResource(res) {
  if (!res) return 'palavra';
  if (res.functionId) return res.functionId;
  if (res.focusSection === 'speakers') return 'frase';
  if (res.focusSection === 'conditionals') return 'frase';
  if (res.focusSection === 'criticism') return 'variantes';
  if (res.sourceId === 'bibcrit') return 'variantes';
  if (res.sourceId === 'centerblc_n1904' && /sinal crítico|variante/i.test(res.label || '')) return 'variantes';
  if (res.sourceId === 'openscriptures_hebrew_lexicon') return 'palavra';
  if (res.sourceId === 'chjensen_semantic_roles') {
    return 'frase';
  }
  if (res.subTab === 'criticism' || res.subTab === 'synopsis') return 'variantes';
  if (res.subTab === 'names') return 'frase';
  if (res.subTab === 'discourse' || res.subTab === 'syntax') return 'frase';
  if (res.tab === 'syntax') return 'frase';
  if (res.tab === 'participants') return 'frase';
  if (res.tab === 'discourse') return 'frase';
  return 'palavra';
}

const SUBFUNCTION_LABELS = Object.freeze({
  interlinear: 'Interlinear',
  dicionario: 'Dicionário e glosa',
  raizes: 'Raízes e derivados',
  arvore: 'Árvore sintática',
  oracoes: 'Orações e discurso',
  condicionais: 'Orações condicionais',
  participles: 'Particípios',
  participantes: 'Participantes e ações',
  falantes: 'Falantes e citações',
  papeis: 'Papéis semânticos',
  aktionsart: 'Aktionsart',
  locdir: 'Locativo e direcional',
  nomes: 'Nomes / Homônimos',
  critica: 'Crítica Textual',
  sinopse: 'Sinopse Aland',
  buscar: 'Buscar ocorrências',
  'pesquisa-bdb': 'Pesquisa BDB e Strong',
  colostrucoes: 'Colostruções',
  recensoes: 'Recensões da Septuaginta'
});

function subFunctionIdForResource(res) {
  if (!res) return 'interlinear';
  if (res.subFunctionId) return res.subFunctionId;
  if (res.focusSection === 'speakers') return 'falantes';
  if (res.focusSection === 'conditionals') return 'condicionais';
  if (res.focusSection === 'criticism') return 'critica';
  if (res.sourceId === 'bibcrit') return 'critica';
  if (res.sourceId === 'centerblc_n1904' && /sinal crítico|variante/i.test(res.label || '')) return 'critica';
  if (res.sourceId === 'openscriptures_hebrew_lexicon') return res.subTab === 'search' ? 'pesquisa-bdb' : 'raizes';
  if (res.sourceId === 'chjensen_semantic_roles') {
    if (res.subTab === 'collo') return 'colostrucoes';
    if (res.subTab === 'participles') return 'participles';
    if (res.subTab === 'aktionsart') return 'aktionsart';
    if (res.subTab === 'locdir') return 'locdir';
    return 'papeis';
  }
  if (res.subTab === 'criticism') return 'critica';
  if (res.subTab === 'synopsis') return 'sinopse';
  if (res.subTab === 'names') return 'nomes';
  if (res.subTab === 'discourse' || res.subTab === 'syntax') return 'oracoes';
  if (res.tab === 'syntax') return 'arvore';
  if (res.tab === 'participants') return 'participantes';
  if (res.tab === 'discourse') return 'falantes';
  return 'interlinear';
}

function annotateResources(resources, sourceMeta = {}) {
  return (Array.isArray(resources) ? resources : []).map((res) => {
    const functionId = functionIdForResource(res);
    const subFunctionId = subFunctionIdForResource(res);
    const labelCount = String(res.label || '').match(/\((\d+)\)\s*$/);
    return {
      ...res,
      functionId,
      functionLabel: FUNCTION_LABELS[functionId] || '',
      subFunctionId,
      subFunctionLabel: SUBFUNCTION_LABELS[subFunctionId] || '',
      sourceLabel: res.sourceLabel || sourceMeta.label || SOURCE_LABELS_BY_ID[res.sourceId] || sourceMeta.fullName || res.sourceId || '',
      sourceFullName: res.sourceFullName || sourceMeta.fullName || sourceMeta.label || SOURCE_LABELS_BY_ID[res.sourceId] || '',
      variantCount: Number(res.variantCount) || (functionId === 'variantes' && labelCount ? Number(labelCount[1]) : 0),
      destination: res.sourceId === 'biblical_sacrifices' ? 'visual_studio_sacrifices' : 'texto_original'
    };
  });
}

const customSummaryProviders = new Map();
let activePickerClose = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Permite que bancos externos registrem seu próprio resumo por capítulo
 * para listar seus recursos exatos dentro da etiqueta no versículo.
 */
export function registerExternalSourceSummaryProvider(projectId, providerFn) {
  if (!projectId || typeof providerFn !== 'function') return;
  customSummaryProviders.set(String(projectId), providerFn);
}

export function ensureOriginalSourceBadgesStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('orig-src-badges-styles')) return;

  const st = document.createElement('style');
  st.id = 'orig-src-badges-styles';
  st.textContent = `
    /* Etiquetas unificadas por fonte no final do versículo: fundo sólido, letra branca, sem borda */
    .v-orig-bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      margin-left: 5px;
      vertical-align: middle;
    }
    .v-orig-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      border: none;
      background: var(--osrc-bg, #274c77);
      color: #ffffff;
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 10.6px;
      font-weight: 700;
      line-height: 1.35;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }
    .v-orig-pill:active {
      opacity: 0.85;
    }

    /* Modal seletor de recursos disponíveis de uma fonte no versículo (acima do Leitor e do Estudo) */
    .osrc-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1680;
      background: rgba(12, 16, 22, 0.54);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 12px;
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .osrc-sheet {
      width: min(460px, 100%);
      max-height: min(82dvh, 620px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.42);
    }
    .osrc-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      border-top: 4px solid var(--osrc-bg, #274c77);
      background: var(--bg-surface, #fbf9f4);
    }
    .osrc-title {
      margin: 0;
      font-size: 15.5px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
      line-height: 1.25;
    }
    .osrc-sub {
      margin-top: 3px;
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
    }
    .osrc-close {
      min-height: 30px;
      min-width: 30px;
      padding: 2px 8px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-size: 16px;
      font-weight: 700;
      cursor: pointer;
    }
    .osrc-list {
      padding: 10px 12px 14px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 7px;
      -webkit-overflow-scrolling: touch;
    }
    .osrc-item {
      width: 100%;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--osrc-item-col, var(--osrc-bg, #274c77));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .osrc-item:active {
      background: var(--bg-app, #f5f1e8);
    }
    .osrc-item-main {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .osrc-item-title {
      font-size: 13.4px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }
    .osrc-item-sub {
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
      line-height: 1.35;
    }
    .osrc-item-arrow {
      font-size: 18px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

function buildClearBibleResourcesForVerse(maculaMarkers, verseNum) {
  if (!maculaMarkers || !maculaMarkers.available) return [];
  const vn = Number(verseNum) || 0;
  if (!vn) return [];

  const slot = (maculaMarkers.byVerse && maculaMarkers.byVerse[vn]) || null;
  const speakers = typeof maculaMarkers.getSpeakersForVerse === 'function'
    ? maculaMarkers.getSpeakersForVerse(vn)
    : [];
  const conditionals = (slot && Array.isArray(slot.conditionals)) ? slot.conditionals : [];
  const diffKind = (slot && slot.diffKind) || '';
  const tokenCount = Number((slot && slot.tokenCount) || 0);
  const hasSyntaxTree = Boolean(slot && slot.hasSyntaxTree);
  const hasParticipants = Boolean(slot && slot.hasParticipants);

  if (
    tokenCount === 0 &&
    !hasSyntaxTree &&
    !hasParticipants &&
    speakers.length === 0 &&
    conditionals.length === 0 &&
    !diffKind
  ) {
    return [];
  }

  const isNT = maculaMarkers.testament === 'NT';
  const resources = [];

  if (tokenCount > 0) {
    resources.push({
      id: 'interlinear',
      label: 'Palavra por palavra — Interlinear & Sentido',
      sub: `${tokenCount} ${Number(tokenCount)===1?'unidade':'unidades'} • ${isNT ? 'Grego (SBLGNT / Nestle 1904)' : 'Hebraico/Aramaico (WLC)'}`,
      accentColor: '#274c77',
      sourceId: 'clear_bible',
      tab: 'interlinear',
      subTab: '',
      focusSection: ''
    });
  }

  if (hasSyntaxTree) {
    resources.push({
      id: 'syntax',
      label: 'Frase e sintaxe — Árvore Sintática',
      sub: 'Diagrama hierárquico de orações e sintagmas',
      accentColor: '#7c3aed',
      sourceId: 'clear_bible',
      tab: 'syntax',
      subTab: '',
      focusSection: ''
    });
  }

  if (hasParticipants) {
    resources.push({
      id: 'participants',
      label: 'Quem faz o quê — Participantes & Ações',
      sub: 'Rastreador de referentes ("quem é ele") e papéis semânticos',
      accentColor: '#0d9488',
      sourceId: 'clear_bible',
      tab: 'participants',
      subTab: '',
      focusSection: ''
    });
  }

  if (speakers.length > 0) {
    const names = [];
    for (const s of speakers) {
      if (s.speakerLabelPt && !names.includes(s.speakerLabelPt)) names.push(s.speakerLabelPt);
    }
    resources.push({
      id: 'speakers',
      label: `Quem faz o quê — Falantes & Citações (${speakers.length})`,
      sub: names.slice(0, 3).join(' → ') || 'Discurso direto identificado no versículo',
      accentColor: speakers[speakers.length - 1].speakerColor || '#2563eb',
      sourceId: 'clear_bible',
      tab: 'discourse',
      subTab: '',
      focusSection: 'speakers'
    });
  }

  if (conditionals.length > 0) {
    const classes = Array.from(new Set(conditionals.map((cd) => cd.classLabelPt || cd.classShortPt).filter(Boolean)));
    resources.push({
      id: 'conditionals',
      label: `Frase e sintaxe — Orações Condicionais NT (${conditionals.length})`,
      sub: classes.slice(0, 2).join(' • ') || 'Construção condicional grega',
      accentColor: conditionals[0].classColor || '#059669',
      sourceId: 'clear_bible',
      tab: 'discourse',
      subTab: '',
      focusSection: 'conditionals'
    });
  }

  if (diffKind) {
    resources.push({
      id: 'criticism',
      label: 'Variantes e versões — Crítica Textual (SBLGNT × Nestle 1904)',
      sub: `${diffKind} — diferenças destacadas palavra por palavra`,
      accentColor: '#c2410c',
      sourceId: 'clear_bible',
      variantCount: 1,
      tab: 'discourse',
      subTab: '',
      focusSection: 'criticism'
    });
  }

  return resources;
}

function buildStepBibleResourcesForVerse(stepSummary, verseNum) {
  if (!stepSummary || !stepSummary.available) return [];
  const slot = stepSummary.byVerse && stepSummary.byVerse[Number(verseNum) || 0];
  if (!slot) return [];

  const isOT = stepSummary.testament === 'OT';
  const resources = [];

  if (slot.tokenCount > 0) {
    resources.push({
      id: 'step_interlinear',
      label: 'Palavra por palavra — Interlinear & Strong+',
      sub: `${slot.tokenCount} ${Number(slot.tokenCount)===1?'unidade':'unidades'} • ${isOT ? 'TAHOT + léxico TBESH' : 'TAGNT + léxico TBESG'}`,
      accentColor: '#059669',
      sourceId: 'stepbible_data',
      tab: 'interlinear',
      subTab: 'interlinear',
      focusSection: ''
    });
  }

  if (slot.variantCount > 0) {
    resources.push({
      id: 'step_criticism',
      label: `Variantes e versões — Crítica Textual (${slot.variantCount})`,
      sub: isOT
        ? 'Variantes massoréticas (Ketiv/Qere)'
        : 'Colação multi-tradição (NA28 / TR / SBLGNT / WH / Treg)',
      accentColor: '#c2410c',
      sourceId: 'stepbible_data',
      variantCount: slot.variantCount,
      tab: 'interlinear',
      subTab: 'criticism',
      focusSection: ''
    });
  }

  if (slot.properNamesCount > 0) {
    const preview = Array.isArray(slot.sampleNames) && slot.sampleNames.length
      ? slot.sampleNames.join(', ')
      : 'Pessoas, lugares e grupos desambiguados (TIPNR)';
    resources.push({
      id: 'step_names',
      label: `Quem faz o quê — Nomes / Homônimos (${slot.properNamesCount})`,
      sub: preview,
      accentColor: '#2563eb',
      sourceId: 'stepbible_data',
      tab: 'interlinear',
      subTab: 'names',
      focusSection: ''
    });
  }

  return resources;
}

function buildLxxResourcesForVerse(lxxSummary, verseNum) {
  if (!lxxSummary || !lxxSummary.available) return [];
  const slot = lxxSummary.byVerse && lxxSummary.byVerse[Number(verseNum) || 0];
  if (!slot || !Array.isArray(slot.recensions) || !slot.recensions.length) return [];

  if (slot.recensions.length === 1) {
    const r = slot.recensions[0];
    return [{
      id: 'lxx_interlinear',
      label: 'Palavra por palavra — Interlinear Grego (LXX — Rahlfs 1935)',
      sub: `${r.tokenCount} ${Number(r.tokenCount)===1?'palavra':'palavras'} gregas${r.label ? ` • ${r.label}` : ''}`,
      accentColor: '#0284c7',
      sourceId: 'centerblc_lxx',
      tab: 'interlinear',
      subTab: '',
      recension: r.recension || '',
      focusSection: ''
    }];
  }

  return slot.recensions.map((r) => ({
    id: `lxx_rec_${r.recension || 'default'}`,
    label: `Palavra por palavra — Septuaginta ${r.label || r.recension || 'Texto Principal'}`,
    sub: `${r.tokenCount} ${Number(r.tokenCount)===1?'palavra':'palavras'} gregas (Rahlfs 1935) • recensão escolhida no interlinear`,
    accentColor: '#0284c7',
    sourceId: 'centerblc_lxx',
    tab: 'interlinear',
    subTab: '',
    recension: r.recension || '',
    focusSection: ''
  }));
}

/**
 * Carrega em paralelo o mapa de disponibilidade do capítulo inteiro para todas as fontes
 * instaladas (Clear-Bible + bancos externos em `EstudoBiblico/Bancos/`).
 */
export async function loadOriginalSourcesChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);

  const [maculaMarkers, externalDbs] = await Promise.all([
    isMaculaReady()
      .then((ready) => (ready ? getMaculaChapterMarkers(b, c) : null))
      .catch(() => null),
    getExternalDbsForBook(b).catch(() => [])
  ]);

  const extList = Array.isArray(externalDbs) ? externalDbs : [];
  const extSummaries = new Map();

  await Promise.all(
    extList.map(async (db) => {
      if (!db || !db.projectId) return;
      try {
        if (db.projectId === 'stepbible_data') {
          const sum = await getStepBibleChapterSummary(b, c);
          if (sum && sum.available) extSummaries.set(db.projectId, { db, summary: sum });
        } else if (db.projectId === 'centerblc_lxx' && typeof getCenterBlcLxxChapterSummary === 'function') {
          const sum = await getCenterBlcLxxChapterSummary(b, c);
          if (sum && sum.available) extSummaries.set(db.projectId, { db, summary: sum });
        } else if (customSummaryProviders.has(db.projectId)) {
          const provider = customSummaryProviders.get(db.projectId);
          const sum = await provider(b, c, db);
          if (sum && sum.available) extSummaries.set(db.projectId, { db, summary: sum });
        } else {
          extSummaries.set(db.projectId, { db, summary: { available: true, generic: true } });
        }
      } catch (err) {
        // ignora falha individual para não bloquear outras fontes
      }
    })
  );

  const hasMacula = Boolean(maculaMarkers && maculaMarkers.available);
  const hasAnySource = hasMacula || extSummaries.size > 0;

  function getSourcesForVerse(verseNum) {
    const vn = Number(verseNum) || 0;
    if (!vn) return [];
    const list = [];

    if (hasMacula) {
      const clearRes = annotateResources(buildClearBibleResourcesForVerse(maculaMarkers, vn), { label: 'Clear-Bible', fullName: `Clear-Bible (${b >= 40 ? 'NT Grego' : 'AT Hebraico/Aramaico'})` });
      if (clearRes.length) {
        list.push({
          sourceId: 'clear_bible',
          label: 'Clear-Bible',
          fullName: `Clear-Bible (${b >= 40 ? 'NT Grego' : 'AT Hebraico/Aramaico'})`,
          authorShort: 'Clear-Bible',
          badgeColor: '#274c77',
          resources: clearRes
        });
      }
    }

    for (const db of extList) {
      if (db.projectId === 'nuberea_unified_grammar') continue;
      const entry = extSummaries.get(db.projectId);
      if (!entry || !entry.summary) continue;

      let resources = [];
      if (db.projectId === 'stepbible_data') {
        resources = buildStepBibleResourcesForVerse(entry.summary, vn);
      } else if (db.projectId === 'centerblc_lxx') {
        resources = buildLxxResourcesForVerse(entry.summary, vn);
      } else if (typeof entry.summary.getResourcesForVerse === 'function') {
        resources = entry.summary.getResourcesForVerse(vn) || [];
      } else if (entry.summary.generic) {
        const genericPath = {
          etcbc_peshitta: 'Palavra por palavra — Interlinear',
          bibcrit: 'Variantes e versões — Crítica Textual',
          etcbc_bhsa: 'Palavra por palavra — Interlinear',
          opentext_nt: 'Palavra por palavra — Interlinear',
          openscriptures_hebrew_lexicon: 'Significado — Raízes e derivados',
          chjensen_semantic_roles: 'Quem faz o quê — Papéis semânticos',
          centerblc_n1904: 'Palavra por palavra — Interlinear',
          biblical_sacrifices: 'Sacrifícios'
        }[db.projectId];
        resources = [{
          id: `${db.projectId}_open`,
          label: genericPath || db.displayName || db.shortLabel,
          sub: db.descriptionPt || `Abrir dados de ${db.authorShort}`,
          accentColor: db.accentColor || '#274c77',
          sourceId: db.projectId,
          tab: 'interlinear',
          subTab: '',
          focusSection: ''
        }];
      }

      const pillLabel =
        PILL_LABELS_BY_PROJECT_ID[db.projectId] ||
        db.shortLabel ||
        db.authorShort;
      // Recensões múltiplas da Septuaginta também são Variantes e Versões;
      // o recurso original continua em Texto Original, sem perder destino.
      if (db.projectId === 'centerblc_lxx' && resources.length > 1) {
        resources = [
          ...resources,
          ...resources.map((res) => ({
            ...res,
            id: `${res.id}_variantes`,
            functionId: 'variantes',
            subFunctionId: 'recensoes',
            variantCount: 1
          }))
        ];
      }
      resources = annotateResources(resources, {
        label: SOURCE_LABELS_BY_ID[db.projectId] || pillLabel,
        fullName: db.displayName || pillLabel
      });
      if (resources.length) {
        list.push({
          sourceId: db.projectId,
          label: pillLabel,
          fullName: db.displayName || pillLabel,
          authorShort: db.authorShort || pillLabel,
          badgeColor: db.accentColor || '#0284c7',
          resources
        });
      }
    }

    return list;
  }

  function getFunctionEntriesForVerse(verseNum) {
    const sources = getSourcesForVerse(verseNum);
    return FUNCTION_BADGES.map((badge) => {
      const resources = [];
      for (const source of sources) {
        for (const res of source.resources || []) {
          const belongs = badge.functionId === 'biblical_sacrifices'
            ? res.sourceId === 'biblical_sacrifices'
            : res.sourceId !== 'biblical_sacrifices' && res.functionId === badge.functionId;
          if (belongs) resources.push(res);
        }
      }
      if (!resources.length) return null;
      if (badge.functionId !== 'biblical_sacrifices') {
        resources.sort((a, b) =>
          String(a.subFunctionLabel || '').localeCompare(String(b.subFunctionLabel || ''), 'pt-BR') ||
          String(a.sourceLabel || '').localeCompare(String(b.sourceLabel || ''), 'pt-BR') ||
          String(a.label || '').localeCompare(String(b.label || ''), 'pt-BR'));
      }
      const count = badge.functionId === 'variantes'
        ? resources.reduce((sum, res) => sum + (Number(res.variantCount) || 1), 0)
        : 0;
      return {
        ...badge,
        sourceId: badge.functionId,
        functionId: badge.functionId,
        authorShort: badge.label,
        count,
        resources
      };
    }).filter(Boolean);
  }

  function getFunctionEntryForVerse(verseNum, functionId) {
    return getFunctionEntriesForVerse(verseNum)
      .find((entry) => entry.functionId === functionId) || null;
  }

  function getSourceEntryForVerse(verseNum, sourceId) {
    return getSourcesForVerse(verseNum).find((s) => s.sourceId === sourceId) || null;
  }

  return {
    book: b,
    chapter: c,
    hasAnySource,
    maculaMarkers: hasMacula ? maculaMarkers : null,
    externalDbs: extList,
    getSourcesForVerse,
    getFunctionEntriesForVerse,
    getFunctionEntryForVerse,
    getSourceEntryForVerse
  };
}

/**
 * Monta o HTML das etiquetas de função no fim de um versículo.
 * No máximo Texto Original, Frase e Discurso, Variantes e Versões
 * (só com variante/colação, com contagem) e Sacrifícios.
 */
export function buildVerseOriginalSourcePillsHtml(chapterSummary, verseNum) {
  if (!chapterSummary || !chapterSummary.hasAnySource) return '';
  const entries = typeof chapterSummary.getFunctionEntriesForVerse === 'function'
    ? chapterSummary.getFunctionEntriesForVerse(verseNum)
    : [];
  if (!entries.length) return '';

  const pillsHtml = entries.map((entry) => {
    const resNames = entry.resources
      .map((r) => `${r.sourceLabel || r.sourceId}: ${r.label}`)
      .join(' • ');
    const title = `${entry.fullName}: ${resNames} (toque para escolher o recurso)`;
    return (
      `<button type="button" class="v-orig-pill" ` +
        `style="--osrc-bg:${escapeHtml(entry.badgeColor)};" ` +
        `data-orig-src-pill="1" ` +
        `data-orig-function-id="${escapeHtml(entry.functionId)}" ` +
        `data-orig-verse="${Number(verseNum)}" ` +
        `data-tag-label="${escapeHtml(entry.label)}" data-tag-count="${entry.count > 0 ? entry.count : ''}" ` +
        `title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">` +
        `${verseTagIconSvg(entry.functionId)}${verseTagCountHtml(entry.count)}</button>`
    );
  }).join('');

  return `<span class="v-orig-bar" data-bref-skip="1" data-ai-no-translate="1">${pillsHtml}</span>`;
}

export function closeOriginalSourceResourcePicker() {
  if (typeof activePickerClose === 'function') {
    const fn = activePickerClose;
    activePickerClose = null;
    fn();
  }
}

/**
 * Abre o menu limpo listando todos os recursos da função clicada naquele
 * versículo, agrupados por subfunção e nomeando a fonte de cada recurso.
 */
export function openOriginalSourceResourcePicker({
  book = 1,
  chapter = 1,
  verse = 1,
  sourceEntry = null,
  onSelectResource = () => {}
} = {}) {
  closeOriginalSourceResourcePicker();
  ensureOriginalSourceBadgesStyles();

  if (!sourceEntry || !Array.isArray(sourceEntry.resources) || !sourceEntry.resources.length) {
    return;
  }

  const refPt = formatReference(book, chapter, verse);
  const bg = sourceEntry.badgeColor || '#274c77';

  const backdrop = document.createElement('div');
  backdrop.className = 'osrc-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `${sourceEntry.fullName} — ${refPt}`);
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');

  backdrop.innerHTML = `
    <div class="osrc-sheet" style="--osrc-bg:${escapeHtml(bg)};">
      <div class="osrc-head">
        <div style="min-width:0;">
          <h3 class="osrc-title">${escapeHtml(sourceEntry.fullName)} — ${escapeHtml(refPt)}</h3>
          <div class="osrc-sub">${sourceEntry.resources.length} ${Number(sourceEntry.resources.length)===1?'recurso':'recursos'} neste versículo • função → subfunção → fonte</div>
        </div>
        <button type="button" class="osrc-close" id="osrc-btn-close" aria-label="Fechar">&times;</button>
      </div>
      <div class="osrc-list">
        ${sourceEntry.resources.map((res, idx) => `
          <button type="button" class="osrc-item" data-osrc-idx="${idx}" style="--osrc-item-col:${escapeHtml(res.accentColor || bg)};">
            <span class="osrc-item-main">
              <span class="osrc-item-title">${escapeHtml(res.label)}</span>
              <span class="osrc-item-sub">${escapeHtml([
                res.destination === 'visual_studio_sacrifices'
                  ? 'Estúdio Visual → Sacrifícios'
                  : [res.functionLabel, res.subFunctionLabel, res.sourceLabel || res.sourceId]
                    .filter(Boolean).join(' → '),
                res.sub || ''
              ].filter(Boolean).join(' • '))}</span>
            </span>
            <span class="osrc-item-arrow">&rsaquo;</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activePickerClose === close) activePickerClose = null;
  };
  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') close();
  };

  activePickerClose = close;
  window.addEventListener('keydown', onKeyDown);
  document.body.appendChild(backdrop);

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) {
      close();
      return;
    }
    if (ev.target.closest('#osrc-btn-close')) {
      close();
      return;
    }
    const btn = ev.target.closest('[data-osrc-idx]');
    if (!btn) return;
    const chosen = sourceEntry.resources[Number(btn.getAttribute('data-osrc-idx'))];
    if (!chosen) return;
    close();
    onSelectResource(chosen);
  });
}

// FIM original-sources-badges.js
