/**
 * Motor Unificado de Etiquetas por Fonte / Projeto no Versículo + Menu de Recursos Disponíveis.
 * Reutilizável no Leitor Bíblico (`reader-view.js`) e na Mesa Exegética (`exegesis-replica-readers.js`).
 *
 * Arquitetura:
 * - Exibe NO MÁXIMO 1 etiqueta limpa por projeto/autor instalado que possua dados no versículo
 *   (ex.: `Clear-Bible`, `Septuaginta`, `STEPBible`, `Peshitta`, `BibCrit`, `BHSA`, `OpenText`, `Sacrifícios`).
 * - Padrão visual unificado e discreto (docs/design.md): etiqueta pequena
 *   (26px de altura visual), cores só dos tokens (fundo sutil, texto
 *   secundário, borda fina), sem cor forte por fonte; o alvo de toque de
 *   48px vem de uma área invisível ao redor, sem inflar o visual nem a linha.
 * - Ao tocar na etiqueta de uma fonte, abre um menu listando apenas os recursos realmente
 *   disponíveis daquela fonte naquele versículo, entrando direto na aba/sub-aba/seção escolhida.
 * - Suporta registro modular de provedores de resumo por capítulo (`registerExternalSourceSummaryProvider`)
 *   para acoplar novos bancos sem alterar o Leitor nem a Mesa Exegética.
 */

import { formatReference } from '../core/canon.js';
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
    /* Etiquetas por fonte no fim do versículo: pequenas, sóbrias (só tokens),
       fluindo inline com o texto — a barra é inline comum para as etiquetas
       quebrarem entre si no fim da linha, sem ocupar uma linha inteira.
       min-height/height próprios vencem o min-height:48px genérico de
       button da camada de padronização, que inflava cada etiqueta num
       oval de 48px; o toque de 48px fica na área invisível do ::after. */
    .v-orig-bar {
      display: inline;
      margin-left: 2px;
      vertical-align: baseline;
    }
    .v-orig-pill {
      position: relative;
      display: inline-flex;
      align-items: center;
      height: 26px;
      min-height: 26px;
      margin: 1px 0 1px 4px;
      padding: 0 8px;
      border-radius: var(--radius-control, 8px);
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text-muted);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      vertical-align: middle;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
      box-shadow: none;
    }
    .v-orig-pill::after {
      content: "";
      position: absolute;
      inset: -11px -2px;
    }
    .v-orig-pill:active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
    }

    /* Modal seletor de recursos disponíveis de uma fonte no versículo (acima do Leitor e da Exegese) */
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
      border-radius: var(--radius-sheet, 12px);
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
      min-height: 48px;
      min-width: 48px;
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
      border-left: 3px solid var(--accent);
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
      label: 'Interlinear & Sentido',
      sub: `${tokenCount} unidade(s) • ${isNT ? 'Grego (SBLGNT / Nestle 1904)' : 'Hebraico/Aramaico (WLC)'}`,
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
      label: 'Árvore Sintática',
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
      label: 'Participantes & Ações',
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
      label: `Falantes & Citações (${speakers.length})`,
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
      label: `Orações Condicionais NT (${conditionals.length})`,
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
      label: 'Crítica Textual (SBLGNT × Nestle 1904)',
      sub: `${diffKind} — diferenças destacadas palavra por palavra`,
      accentColor: '#c2410c',
      sourceId: 'clear_bible',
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
      label: 'Interlinear & Strong+',
      sub: `${slot.tokenCount} unidade(s) • ${isOT ? 'TAHOT + léxico TBESH' : 'TAGNT + léxico TBESG'}`,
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
      label: `Crítica Textual (${slot.variantCount})`,
      sub: isOT
        ? 'Variantes massoréticas (Ketiv/Qere)'
        : 'Colação multi-tradição (NA28 / TR / SBLGNT / WH / Treg)',
      accentColor: '#c2410c',
      sourceId: 'stepbible_data',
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
      label: `Nomes / Homônimos (${slot.properNamesCount})`,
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
      label: 'Interlinear Grego (LXX — Rahlfs 1935)',
      sub: `${r.tokenCount} palavra(s) gregas${r.label ? ` • ${r.label}` : ''}`,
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
    label: `Septuaginta — ${r.label || r.recension || 'Texto Principal'}`,
    sub: `${r.tokenCount} palavra(s) gregas (Rahlfs 1935)`,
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
      const clearRes = buildClearBibleResourcesForVerse(maculaMarkers, vn);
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
        resources = [{
          id: `${db.projectId}_open`,
          label: db.displayName || db.shortLabel,
          sub: db.descriptionPt || `Abrir dados de ${db.authorShort}`,
          accentColor: db.accentColor || '#274c77',
          sourceId: db.projectId,
          tab: 'interlinear',
          subTab: '',
          focusSection: ''
        }];
      }

      if (resources.length) {
        const pillLabel =
          PILL_LABELS_BY_PROJECT_ID[db.projectId] ||
          db.shortLabel ||
          db.authorShort;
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
    getSourceEntryForVerse
  };
}

/**
 * Monta o HTML das etiquetas unificadas no fim de um versículo (1 pílula por fonte disponível).
 */
export function buildVerseOriginalSourcePillsHtml(chapterSummary, verseNum) {
  if (!chapterSummary || !chapterSummary.hasAnySource) return '';
  const sources = chapterSummary.getSourcesForVerse(verseNum);
  if (!sources.length) return '';

  const pillsHtml = sources.map((src) => {
    const resNames = src.resources.map((r) => r.label).join(' • ');
    const title = `${src.fullName}: ${resNames} (toque para escolher o recurso)`;
    return (
      `<button type="button" class="v-orig-pill" ` +
        `data-orig-src-pill="1" ` +
        `data-orig-source-id="${escapeHtml(src.sourceId)}" ` +
        `data-orig-verse="${Number(verseNum)}" ` +
        `title="${escapeHtml(title)}">${escapeHtml(src.label)}</button>`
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
 * Abre o modal limpo listando todos os recursos disponíveis da fonte clicada naquele versículo.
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

  const backdrop = document.createElement('div');
  backdrop.className = 'osrc-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `${sourceEntry.fullName} — ${refPt}`);
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');

  backdrop.innerHTML = `
    <div class="osrc-sheet">
      <div class="osrc-head">
        <div style="min-width:0;">
          <h3 class="osrc-title">${escapeHtml(sourceEntry.fullName)} — ${escapeHtml(refPt)}</h3>
          <div class="osrc-sub">${sourceEntry.resources.length} recurso(s) disponível(is) neste versículo • escolha para abrir</div>
        </div>
        <button type="button" class="osrc-close" id="osrc-btn-close" aria-label="Fechar">&times;</button>
      </div>
      <div class="osrc-list">
        ${sourceEntry.resources.map((res, idx) => `
          <button type="button" class="osrc-item" data-osrc-idx="${idx}">
            <span class="osrc-item-main">
              <span class="osrc-item-title">${escapeHtml(res.label)}</span>
              ${res.sub ? `<span class="osrc-item-sub">${escapeHtml(res.sub)}</span>` : ''}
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
