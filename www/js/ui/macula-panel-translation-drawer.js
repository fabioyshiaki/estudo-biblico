/**
 * Gaveta de tradução PT-BR do painel do Texto Original (lote A25a):
 * inspeção, modos de exibição, tarefas de tradução e backup, extraídos
 * de macula-verse-panel.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do painel. Saída: funções da gaveta. Erro: tratado nas
 * próprias funções, em pt-BR, como antes.
 */

import { getBookName } from '../core/canon.js';
import { EVENTS, eventBus } from '../core/events.js';
import { ensureFontesOriginaisPtLoaded } from '../formats/fontes-originais-pt-service.js';
import { exportMaculaPtCacheJson, getAllMaculaPtDisplayModes, getMaculaPtCacheStats, importMaculaPtCacheJson, setAllMaculaPtDisplayModes, setMaculaPtDisplayMode } from '../formats/macula-pt-cache.js';
import { getMaculaVerseBundle } from '../formats/macula-service.js';
import { escapeHtml, formatIntPt, formatProgressMetrics, triggerJsonDownload } from './macula-panel-config.js';

export function createMaculaTranslationDrawer(host) {
  function openTranslation() {
    if (host.destroyed) return;
    host.trErrorText = '';
    host.overflowView = 'traduzir-pt';
    host.showTrDrawer = true;
    host.render();
    if (!host.trInspectLoading && (!host.trInspect || host.computeInspectionScopeKey() !== host.lastInspectedScopeKey)) {
      refreshTranslationInspection();
    }
  }

  async function refreshTranslationInspection() {
    if (host.destroyed) return;
    // Tradução pronta do módulo FontesOriginais_PT_ARC.ebapp; sem IA.
    const st = await ensureFontesOriginaisPtLoaded();
    if (host.destroyed) return;
    host.trInspect = st.loaded ? {
      translatedSpeakersCount: 0,
      translatedBibleGlossesCount: st.glossCount,
      translatedChapterGlossesCount: st.glossCount,
      translatedNotesCount: 0,
      moduleGlossCount: st.glossCount,
      moduleAlandCount: st.alandCount
    } : null;
    host.trInspectLoading = false;
    host.render();
  }

  async function applyDisplayModeChange({ bucket = '', mode = 'pt', applyAll = false } = {}) {
    if (host.trBusy || host.destroyed) return;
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

    host.clearAllSourceCaches();

    if (host.activeSourceId === 'clear_bible') {
      await host.loadBundle({ preserveSelection: true });
    } else {
      await host.extCtrl.reloadCurrent({ preserveSelection: true });
      if (host.bundle && host.bundle.available) {
        getMaculaVerseBundle(host.b, host.c, host.v, { edition: host.activeEdition })
          .then((fresh) => {
            if (!host.destroyed && fresh) host.bundle = fresh;
          })
          .catch(() => {});
      }
    }

    if (applyAll || bucket === 'speaker') {
      host.notifyReaderBadgesRefresh();
    }
    eventBus.emit(EVENTS.TOAST, `Exibição de ${targetName}: ${modeName}.`);
  }

  async function runTranslationTask(kind, { forceRetranslate = false } = {}) {
    // Sem tradução por IA neste conteúdo (regra do Fabio, 18/12/2026):
    // a tradução vem pronta do módulo FontesOriginais_PT_ARC.ebapp.
    if (host.trBusy || host.destroyed) return;
    host.trBusy = true;
    host.trErrorText = '';
    host.trStatusText = 'Carregando traduções do módulo FontesOriginais_PT_ARC.ebapp...';
    host.render();
    try {
      const st = await ensureFontesOriginaisPtLoaded();
      if (host.destroyed) return;
      if (!st.loaded) {
        host.trStatusText = '';
        host.trErrorText = st.error || 'Módulo de traduções não encontrado no tablet.';
      } else {
        host.trStatusText = `Traduções do módulo carregadas: ${st.glossCount} glosas e ${st.alandCount} títulos da Sinopse de Aland em pt-BR (padrão ARC), sem tradução por IA.`;
        host.clearAllSourceCaches();
        if (host.activeSourceId === 'clear_bible') {
          await host.loadBundle({ preserveSelection: true });
        } else if (host.extCtrl && host.extCtrl.reloadCurrent) {
          await host.extCtrl.reloadCurrent({ preserveSelection: true });
        }
      }
      await refreshTranslationInspection();
    } catch (err) {
      if (!host.destroyed) {
        host.trErrorText = (err && err.message) || 'Falha ao carregar o módulo de traduções.';
        host.trStatusText = '';
      }
    } finally {
      if (!host.destroyed) {
        host.trBusy = false;
        host.trAbort = null;
        host.render();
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
        host.clearAllSourceCaches();
        eventBus.emit(EVENTS.TOAST, `Backup importado: ${res.totalImported} ${res.totalImported === 1 ? 'tradução PT-BR restaurada' : 'traduções PT-BR restauradas'}.`);
        if (host.activeSourceId === 'clear_bible') {
          await host.loadBundle({ preserveSelection: true });
        } else {
          await host.extCtrl.reloadCurrent({ preserveSelection: true });
        }
        host.notifyReaderBadgesRefresh();
        await refreshTranslationInspection();
      } catch (err) {
        host.trErrorText = (err && err.message) || 'Arquivo JSON inválido.';
        host.render();
      }
    };
    input.click();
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
            ${host.trBusy ? 'disabled' : ''}>
            ${opt.label}
          </button>
        `).join('')}
      </div>
    `;
  }

  function buildTranslationDrawerHtml() {
    const hasAnyDb = Boolean((host.bundle && host.bundle.available) || host.externalDbs.length > 0);
    if (!host.showTrDrawer || !hasAnyDb) return '';
    const hasMacula = Boolean(host.bundle && host.bundle.available);
    const hasLxx = Boolean(
      host.findExternalDbById('centerblc_lxx') ||
      (host.trInspect && host.trInspect.lxx && host.trInspect.lxx.available)
    );
    const hasStep = Boolean(
      host.findExternalDbById('stepbible_data') ||
      (host.trInspect && host.trInspect.step && host.trInspect.step.available)
    );
    const stats = (host.trInspect && host.trInspect.cacheStats) || getMaculaPtCacheStats();
    const modes = getAllMaculaPtDisplayModes();
    const chLabel = `${getBookName(host.b)} ${host.c}`;
    const lxxScope = host.getCurrentLxxScope();
    const stepScope = host.getCurrentStepScope();

    // 1. Métricas de Falantes (66 livros — Clear-Bible)
    const spkTotal = host.trInspect ? host.trInspect.totalSpeakersCount : 0;
    const spkDone = host.trInspect ? host.trInspect.translatedSpeakersCount : stats.speakerCount;
    const spkPend = host.trInspect ? host.trInspect.pendingSpeakersCount : null;
    const spkReqs = host.trInspect ? host.trInspect.estSpeakerRequests : 0;
    const spkMetrics = formatProgressMetrics(spkDone, spkTotal);
    const spkSubline = host.trInspect
      ? `Cache IA: ${formatIntPt(host.trInspect.cachedSpeakersCount)} • Dicionário fixo: ${formatIntPt(host.trInspect.staticSpeakersCount)}${spkPend > 0 ? ` • Faltam ${formatIntPt(spkPend)}` : ' • Cobertura completa nos 66 livros'}`
      : `Salvos no cache IA: ${formatIntPt(stats.speakerCount)}`;

    // 2A. Métricas de Glosas (Clear-Bible: Bíblia inteira + Capítulo atual)
    const bibleGlossTotal = host.trInspect ? host.trInspect.totalBibleGlossesCount : 0;
    const bibleGlossDone = host.trInspect ? host.trInspect.translatedBibleGlossesCount : stats.glossCount;
    const bibleGlossPend = host.trInspect ? host.trInspect.pendingBibleGlossesCount : null;
    const bibleGlossMetrics = formatProgressMetrics(bibleGlossDone, bibleGlossTotal);

    const chTotal = host.trInspect ? host.trInspect.totalChapterGlossesCount : 0;
    const chDone = host.trInspect ? host.trInspect.translatedChapterGlossesCount : 0;
    const chPend = host.trInspect ? host.trInspect.pendingChapterGlossesCount : null;
    const chReqs = host.trInspect ? host.trInspect.estChapterGlossRequests : 1;
    const chMetrics = formatProgressMetrics(chDone, chTotal);
    const glossSubline = host.trInspect
      ? `${chLabel}: ${formatIntPt(chMetrics.done)} / ${formatIntPt(chMetrics.total)} (${chMetrics.pctLabel})${bibleGlossPend > 0 ? ` • Faltam ${formatIntPt(bibleGlossPend)} na Bíblia inteira` : ' • Bíblia inteira concluída'}`
      : `Salvos no cache IA: ${formatIntPt(stats.glossCount)}`;

    // 2B. Métricas de Glosas (Septuaginta CenterBLC/LXX — isoladas do Clear-Bible)
    const lxxData = (host.trInspect && host.trInspect.lxx) || null;
    const lxxChTotal = lxxData ? lxxData.totalChapterGlossesCount : 0;
    const lxxChDone = lxxData ? lxxData.translatedChapterGlossesCount : 0;
    const lxxChPend = lxxData ? lxxData.pendingChapterGlossesCount : null;
    const lxxChReqs = lxxData ? lxxData.estChapterGlossRequests : 1;
    const lxxTotalUnique = lxxData ? lxxData.totalLxxGlossesCount : 0;
    const lxxChMetrics = formatProgressMetrics(lxxChDone, lxxChTotal);
    const lxxSubline = lxxData
      ? (lxxChTotal === 0
          ? `Sem glosas LXX para ${lxxScope.label}${lxxTotalUnique > 0 ? ` • Base LXX: ${formatIntPt(lxxTotalUnique)} glosas únicas` : ''}`
          : `${lxxScope.label}: ${lxxChPend > 0 ? `faltam ${formatIntPt(lxxChPend)} ${lxxChPend === 1 ? 'glosa' : 'glosas'} (~${lxxChReqs} req.)` : '100% traduzido na LXX'}${lxxTotalUnique > 0 ? ` • Total na LXX: ${formatIntPt(lxxTotalUnique)} glosas únicas` : ''}`)
      : `Calculando glosas da Septuaginta em ${lxxScope.label}...`;

    // 2C. Métricas de Glosas + Variantes + Longtext (STEPBible Tyndale House)
    const stepData = (host.trInspect && host.trInspect.step) || null;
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
          : `${stepScope.label}: ${stepTotalPending > 0 ? `faltam ${formatIntPt(stepChPend || 0)} ${(stepChPend || 0) === 1 ? 'glosa' : 'glosas'}${stepVarPend > 0 ? ` + ${formatIntPt(stepVarPend)} ${stepVarPend === 1 ? 'nota' : 'notas'} de variante` : ''} (~${Math.max(1, stepChReqs)} req.)` : '100% traduzido (glosas e variantes)'}${longSavedPart}`)
      : `Calculando glosas do STEPBible em ${stepScope.label}...`;

    // 3. Métricas de Notas Condicionais (NT — Clear-Bible) + textos longos (TBES/TIPNR/Peshitta/BibCrit/BDB)
    const noteTotal = host.trInspect ? host.trInspect.totalNotesCount : 0;
    const noteDone = host.trInspect ? host.trInspect.translatedNotesCount : stats.noteCount;
    const notePend = host.trInspect ? host.trInspect.pendingNotesCount : null;
    const noteReqs = host.trInspect ? host.trInspect.estNoteRequests : 0;
    const noteMetrics = formatProgressMetrics(noteDone, noteTotal);
    const noteSubline = host.trInspect
      ? (notePend > 0
          ? `Faltam ${formatIntPt(notePend)} ${notePend === 1 ? 'nota' : 'notas'} (~${noteReqs} req.) • Controla também idioma de verbetes TBES/BDB, fichas TIPNR, Peshitta e BibCrit`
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
              <button type="button" class="mac-btn mac-btn--step mac-btn--sm" id="mac-tr-step-glosses" ${host.trBusy || (stepChTotal === 0 && stepVarPend === 0) || (stepChPend === 0 && stepVarPend === 0) ? 'disabled' : ''}>
                ${stepChTotal > 0 && stepChPend === 0 && stepVarPend === 0
                  ? 'STEPBible 100% ✓'
                  : `Traduzir STEPBible${stepTotalPending > 0 ? ` (${formatIntPt(stepTotalPending)} • ~${Math.max(1, stepChReqs)} req.)` : ''}`}
              </button>
              ${stepChTotal > 0 ? `
                <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-step-retranslate" ${host.trBusy ? 'disabled' : ''} title="Retraduzir todas as glosas e notas de variantes deste capítulo no STEPBible">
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
              <button type="button" class="mac-btn mac-btn--lxx mac-btn--sm" id="mac-tr-lxx-glosses" ${host.trBusy || lxxChTotal === 0 || lxxChPend === 0 ? 'disabled' : ''}>
                ${lxxChTotal > 0 && lxxChPend === 0
                  ? 'LXX 100% ✓'
                  : `Traduzir LXX${lxxChPend !== null && lxxChPend > 0 ? ` (${formatIntPt(lxxChPend)} • ~${lxxChReqs} req.)` : ''}`}
              </button>
              ${lxxChTotal > 0 ? `
                <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-lxx-retranslate" ${host.trBusy ? 'disabled' : ''} title="Retraduzir todas as glosas deste capítulo na LXX para corrigir traduções antigas">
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
            <button type="button" class="mac-btn mac-btn--primary mac-btn--sm" id="mac-tr-all-speakers" ${host.trBusy || spkPend === 0 ? 'disabled' : ''}>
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
              <button type="button" class="mac-btn mac-btn--ok mac-btn--sm" id="mac-tr-chapter-glosses" ${host.trBusy || chPend === 0 ? 'disabled' : ''}>
                ${chPend === 0
                  ? `${escapeHtml(chLabel)} 100% ✓`
                  : `Traduzir ${escapeHtml(chLabel)}${chPend !== null ? ` (${formatIntPt(chPend)} • ${chReqs} req.)` : ''}`}
              </button>
              ${chTotal > 0 ? `
                <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-retranslate-chapter" ${host.trBusy ? 'disabled' : ''} title="Retraduzir todas as glosas de ${escapeHtml(chLabel)} para corrigir entradas antigas">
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
            <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-all-notes" ${host.trBusy || notePend === 0 ? 'disabled' : ''}>
              ${notePend === 0
                ? 'Notas NT 100% ✓'
                : `Traduzir pendentes${notePend !== null ? ` (${formatIntPt(notePend)} • ~${noteReqs} req.)` : ''}`}
            </button>
          ` : ''}
        </div>
      </div>
    `;

    let orderedRowsHtml = `${speakersRowHtml}${clearGlossRowHtml}${lxxRowHtml}${stepRowHtml}${notesRowHtml}`;
    if (host.activeSourceId === 'stepbible_data') {
      orderedRowsHtml = `${stepRowHtml}${clearGlossRowHtml}${lxxRowHtml}${speakersRowHtml}${notesRowHtml}`;
    } else if (host.activeSourceId === 'centerblc_lxx') {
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
          <button type="button" class="mac-btn mac-btn--sm" id="mac-tr-close" ${host.trBusy ? 'disabled' : ''}>Fechar</button>
        </div>

        ${host.trStatusText ? `<div style="font-size:12.4px;font-weight:700;color:#047857;">${escapeHtml(host.trStatusText)}</div>` : ''}
        ${host.trErrorText ? `<div style="font-size:12.4px;font-weight:700;color:#b91c1c;">${escapeHtml(host.trErrorText)}</div>` : ''}
        ${host.trInspectLoading ? '<div style="font-size:12px;color:var(--text-muted);">Calculando totais reais nos bancos locais...</div>' : ''}

        <div class="mac-tr-grid">
          ${orderedRowsHtml}
        </div>

        <div class="mac-btn-row" style="border-top:1px solid var(--border);padding-top:7px;justify-content:space-between;">
          <div class="mac-btn-row">
            <span style="font-size:11.4px;font-weight:700;color:var(--text-muted);">Atalho rápido:</span>
            <button type="button" class="mac-btn mac-btn--sm${allSamePt ? ' mac-btn--primary' : ''}" data-mac-mode-all="pt" ${host.trBusy ? 'disabled' : ''}>Tudo PT-BR</button>
            <button type="button" class="mac-btn mac-btn--sm${allSameBoth ? ' mac-btn--primary' : ''}" data-mac-mode-all="both" ${host.trBusy ? 'disabled' : ''}>Tudo Ambos</button>
            <button type="button" class="mac-btn mac-btn--sm${allSameOrig ? ' mac-btn--primary' : ''}" data-mac-mode-all="orig" ${host.trBusy ? 'disabled' : ''}>Tudo Original</button>
          </div>
          ${host.trBusy ? '<button type="button" class="mac-btn mac-btn--danger mac-btn--sm" id="mac-tr-cancel">Cancelar</button>' : ''}
        </div>

      </section>
    `;
  }

  return { openTranslation, refreshTranslationInspection, applyDisplayModeChange, runTranslationTask, handleExportTranslationsBackup, handleImportTranslationsBackup, buildModeSegmentedHtml, buildTranslationDrawerHtml };
}
