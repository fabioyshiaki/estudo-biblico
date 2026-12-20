/**
 * Aplicação "Estudo" dentro da Exegese — Editor de Documentos Estilo Microsoft Word (v3.0).
 * - Substitui integralmente o antigo editor mantendo 100% do contrato com `exegesis-modal.js`,
 *   migração automática dos estudos salvos (`estudo_biblico_exegesis_studies_rich_v1` e
 *   `verse-user-data.js`) e integrações exclusivas (Bíblia/Comentário/Dicionário, Ditado, OCR, Vídeos).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { registerMenuCloser } from './menu-coordinator.js';
import { openResourceInsertDialog } from './exegesis-resource-insert-dialog.js';
import {
  openVoiceDictationDialog,
  openVisionOcrScannerDialog,
  openYouTubeStudyVideosDialog
} from './google-cloud-tools-ui.js';
import { escapeHtml } from './exegesis-study-export.js';
import { openPulpitMode } from './pulpit-mode-view.js';
import {
  listStylusBoards, exportBoardToPngDataUrl
} from '../formats/stylus-canvas-store.js';
import {
  PAPER_SIZES,
  MARGIN_PRESETS,
  DOC_THEMES,
  createStudyDoc,
  loadAndMergeRichStudies,
  loadRichStudiesMerged,
  onRichStudiesSaveError,
  saveRichStudies,
  deleteStructuredStudySource,
  pushDocumentSnapshot,
  computeDocumentStats,
  importDocumentFile,
  exportDocToWord,
  exportDocToHtml,
  exportDocToMarkdown,
  exportDocToTxt,
  printOrExportPdf,
  loadStudyFolders,
  saveStudyFolders,
  createStudyFolder
} from './word-editor/word-io.js';
import { createWordEngine } from './word-editor/word-engine.js';
import {
  renderRibbonHtml,
  renderBackstageHtml,
  renderMiniBarHtml,
  renderColorPopoverHtml,
  renderTableGridPopoverHtml,
  renderSymbolsPopoverHtml
} from './word-editor/word-ribbon.js';
import {
  renderHorizontalRulerHtml,
  renderLeftPaneHtml,
  renderRightPaneHtml,
  renderStatusBarHtml
} from './word-editor/word-panels.js';

export function mountExegesisStudyEditor({
  containerEl,
  state = {},
  onStateChange = () => {},
  onToast = () => {}
}) {
  let destroyed = false;
  let studies = loadAndMergeRichStudies();
  // A lista principal vive no IndexedDB (lote A4); a abertura usa o
  // espelho síncrono e reconcilia assim que o banco responde — só se
  // o Fabio ainda não editou nada nesta abertura, para nunca trocar
  // o texto debaixo dele.
  let editedSinceMount = false;
  const offSaveError = onRichStudiesSaveError((message) => {
    if (!destroyed) onToast(message);
  });
  loadRichStudiesMerged().then((fullList) => {
    if (destroyed || editedSinceMount || !fullList.length) return;
    const currentIds = studies.map((s) => s.id).join('|');
    const fullIds = fullList.map((s) => s.id).join('|');
    const currentMax = Math.max(0, ...studies.map((s) => Number(s.updatedAt) || 0));
    const fullMax = Math.max(0, ...fullList.map((s) => Number(s.updatedAt) || 0));
    if (currentIds === fullIds && fullMax <= currentMax
      && JSON.stringify(fullList) === JSON.stringify(studies)) return;
    studies = fullList;
    if (!studies.some((s) => s.id === activeStudyId)) activeStudyId = studies[0].id;
    onStateChange({ activeStudyId });
    render();
  }).catch(() => { /* espelho continua valendo */ });
  let activeStudyId = (state.activeStudyId && studies.some((s) => s.id === state.activeStudyId))
    ? state.activeStudyId
    : studies[0].id;

  let activeTab = 'home';
  const RIBBON_MODE_KEY = 'estudo_biblico_we_ribbon_mode_v1';
  const savedRibbonMode = (() => { try { return window.localStorage.getItem(RIBBON_MODE_KEY); } catch (_) { return null; } })();
  let ribbonMode = ['full', 'compact', 'hidden'].includes(savedRibbonMode)
    ? savedRibbonMode
    : (window.innerWidth < 760 ? 'compact' : 'full');
  let viewMode = 'print'; // 'print' | 'web' | 'reading'
  let fileMenuOpen = false;
  let ribbonSubmenuOpen = false;
  let showRuler = true;
  let showPilcrow = false;
  let zoom = 100;
  let saveTimer = null;

  let leftPaneOpen = false;
  let leftPaneTab = 'studies';
  let searchDocsQuery = '';
  let studyFolders = loadStudyFolders();
  let folderFilter = 'all';
  let rightPaneMode = ''; // '' | 'find' | 'styles' | 'comments'
  let findQuery = '';
  let replaceQuery = '';
  let findCase = false;
  let findWhole = false;
  let searchMatches = [];

  let backstageOpen = false;
  let backstageTab = 'new';

  let indentFirstCm = 0;
  let indentLeftCm = 0;
  let indentRightCm = 0;
  let tabStops = [];

  let activePopoverEl = null;
  let activeCtxMenuEl = null;
  let lastCtxTarget = null;
  let fnNavIdx = 0;

  const getActiveDoc = () => studies.find((s) => s.id === activeStudyId) || studies[0];
  const getEditorEl = () => containerEl.querySelector('#we-editor-body');

  const engine = createWordEngine(getEditorEl, {
    onMutate: () => {
      editedSinceMount = true;
      scheduleSave();
      syncChromeState();
    },
    onToast
  });

  function closePopovers() {
    if (activePopoverEl) { activePopoverEl.remove(); activePopoverEl = null; }
    if (activeCtxMenuEl) { activeCtxMenuEl.classList.remove('is-open'); }
  }

  registerMenuCloser('exegesis-study', () => {
    closePopovers();
    if (fileMenuOpen || ribbonSubmenuOpen) {
      fileMenuOpen = false;
      ribbonSubmenuOpen = false;
      refreshRibbonOnly();
    }
  }, () => activePopoverEl || containerEl, { pruneWhenDisconnected: true });

  function persistNow(createSnapshot = false) {
    if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; }
    const doc = getActiveDoc();
    const ed = getEditorEl();
    if (!doc) return;
    if (ed) doc.html = ed.innerHTML;
    const hdrEl = containerEl.querySelector('#we-header-zone');
    const ftrEl = containerEl.querySelector('#we-footer-zone');
    if (hdrEl) doc.pageConfig.headerText = hdrEl.innerText.replace(/^Cabeçalho\s*/i, '').trim();
    if (ftrEl) doc.pageConfig.footerText = ftrEl.innerText.replace(/^Rodapé\s*/i, '').trim();
    doc.updatedAt = Date.now();
    if (createSnapshot) pushDocumentSnapshot(doc, 'Salvamento manual');
    const result = saveRichStudies(studies);
    onStateChange({ activeStudyId: doc.id });
    return result;
  }

  function scheduleSave() {
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      if (!destroyed) persistNow(false);
    }, 650);
  }

  // Exclui um estudo salvo (× da lista ou item do Arquivo/Modelos), sempre
  // com confirmação mostrando o título. Se era o aberto, abre outro existente
  // (ou um novo em branco, se era o único) — nunca documento fantasma.
  function deleteStudyById(id) {
    const target = studies.find((s) => s.id === id);
    if (!target) return false;
    if (!window.confirm(`Excluir o estudo "${target.title || 'Novo Estudo Bíblico'}"?`)) return false;
    const wasActive = target.id === activeStudyId;
    if (wasActive) {
      // Descarta o auto-save pendente do estudo excluído para ele não voltar.
      if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; }
    } else {
      persistNow(false); // salva as edições do estudo aberto antes de mexer na lista
    }
    studies = studies.filter((s) => s.id !== target.id);
    deleteStructuredStudySource(target.sourceStructuredId);
    if (!studies.length) studies.push(createStudyDoc('Novo Estudo Bíblico'));
    if (wasActive) activeStudyId = studies[0].id;
    saveRichStudies(studies);
    onStateChange({ activeStudyId }); // atualiza título e contagem "Estudos (n)" da 2.ª caixa
    render();
    onToast('Estudo excluído.');
    return true;
  }

  // Estudo novo: sempre em branco e sempre pedindo o título antes de abrir
  // (pedido do Fabio, 17/12/2026). Cancelar ou deixar o nome vazio não cria.
  function createBlankStudy() {
    const name = window.prompt('Título do novo estudo:', '');
    if (name === null) return false; // cancelou: nada é criado
    const title = name.trim();
    if (!title) { onToast('Dê um título ao estudo para criá-lo.'); return false; }
    persistNow(true); // salva o estudo aberto antes de trocar
    const fresh = createStudyDoc(title);
    if (folderFilter !== 'all' && folderFilter !== 'none') fresh.folderId = folderFilter;
    studies.unshift(fresh);
    activeStudyId = fresh.id;
    saveRichStudies(studies);
    onStateChange({ activeStudyId }); // título na 1.ª caixa e contagem "Estudos (n)"
    render();
    onToast(`Estudo "${title}" criado em branco.`);
    return true;
  }

  // Renomeia um estudo da lista (lápis no cartão de Meus Estudos). Nome
  // vazio ou cancelar não salva nada; se for o aberto, a 1.ª caixa acompanha.
  function renameStudyById(id) {
    const target = studies.find((x) => x.id === id);
    if (!target) return false;
    const name = window.prompt('Novo título do estudo:', target.title || '');
    if (name === null) return false; // cancelou
    const title = name.trim();
    if (!title) { onToast('O título não pode ficar vazio.'); return false; }
    if (title === target.title) return false;
    persistNow(false); // grava as edições do aberto antes de mexer na lista
    target.title = title;
    target.updatedAt = Date.now();
    saveRichStudies(studies);
    onStateChange({ activeStudyId }); // 1.ª caixa mostra o novo título se era o aberto
    render();
    onToast(`Estudo renomeado para "${title}".`);
    return true;
  }

  function collectHeadings() {
    const ed = getEditorEl();
    if (!ed) return [];
    return Array.from(ed.querySelectorAll('h1, h2, h3')).map((h, i) => {
      if (!h.id) h.id = `we-h-${i}`;
      return { id: h.id, level: Number(h.tagName.slice(1)) || 1, text: h.textContent.trim() || '(Sem título)' };
    });
  }

  function computeSheetMetrics(doc) {
    const cfg = doc.pageConfig || {};
    const paper = PAPER_SIZES[cfg.paper] || PAPER_SIZES.a4;
    const isLand = cfg.orientation === 'landscape';
    const w = isLand ? paper.pxH : paper.pxW;
    const h = isLand ? paper.pxW : paper.pxH;
    const m = cfg.margins || { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
    const px = 37.8;
    return {
      widthPx: w,
      minHeightPx: h,
      padCss: `${Math.round(m.top * px)}px ${Math.round(m.right * px)}px ${Math.round(m.bottom * px)}px ${Math.round(m.left * px)}px`
    };
  }

  function applyGlobalSpacingCss(doc) {
    const map = { compact: '1.15', normal: '1.6', moderate: '1.75', relaxed: '1.9', double: '2.2' };
    return map[doc.pageConfig?.paraSpacing] || '1.6';
  }

  function render() {
    if (destroyed) return;
    closePopovers();
    const doc = getActiveDoc();
    if (!doc) return;
    const stats = computeDocumentStats(doc.html);
    const metrics = computeSheetMetrics(doc);
    const cfg = doc.pageConfig || {};
    const theme = DOC_THEMES.find((t) => t.id === cfg.docTheme) || DOC_THEMES[0];
    const edState = engine.queryState();
    const isNarrow = window.innerWidth <= 960;

    if (!edState.inTable && (activeTab === 'table-design' || activeTab === 'table-layout')) activeTab = 'home';
    if (!edState.hasImage && activeTab === 'image-format') activeTab = 'home';

    const rootClasses = ['we-root'];
    if (viewMode === 'reading') rootClasses.push('is-reading-mode');

    const footnotesHtml = (doc.footnotes || []).length ? `
      <div class="we-footnotes-area" id="we-footnotes-area">
        ${doc.footnotes.map((fn) => `
          <div class="we-footnote-item" id="${escapeHtml(fn.id)}">
            <a class="we-footnote-back" data-we-fn-back="ref_${escapeHtml(fn.id)}" title="Voltar ao texto">[${fn.num}]</a>
            <span>${escapeHtml(fn.text)}</span>
          </div>
        `).join('')}
      </div>
    ` : '';

    const endnotesHtml = (doc.endnotes || []).length ? `
      <div class="we-footnotes-area" id="we-endnotes-area">
        <strong style="font-size:12px;display:block;margin-bottom:4px;">Notas de Fim</strong>
        ${doc.endnotes.map((fn) => `
          <div class="we-footnote-item" id="${escapeHtml(fn.id)}">
            <a class="we-footnote-back" data-we-fn-back="ref_${escapeHtml(fn.id)}" title="Voltar ao texto">[F${fn.num}]</a>
            <span>${escapeHtml(fn.text)}</span>
          </div>
        `).join('')}
      </div>
    ` : '';

    const pageNumText = cfg.showPageNumber
      ? (cfg.pageNumberFormat === 'page_of' ? `Página 1 de ${stats.pages}` : '1')
      : '';

    containerEl.innerHTML = `
      <div class="${rootClasses.join(' ')}" id="we-root">
        <button type="button" class="we-focus-exit-fab" data-we-act="exit-special-mode">Sair do Modo Leitura (Esc)</button>

        <div id="we-ribbon-host">
          ${renderRibbonHtml({ activeTab, ribbonMode, state: edState, doc, showPilcrow, showRuler, leftPaneOpen, rightPaneMode, viewMode, fileMenuOpen, ribbonSubmenuOpen })}
        </div>

        <div class="we-workspace">
          <div class="we-pane-backdrop${(isNarrow && (leftPaneOpen || rightPaneMode)) ? ' is-open' : ''}" id="we-pane-backdrop"></div>
          <div id="we-left-host">
            ${renderLeftPaneHtml({
              open: leftPaneOpen,
              tab: leftPaneTab,
              studies,
              activeStudyId: doc.id,
              searchDocs: searchDocsQuery,
              folders: studyFolders,
              folderFilter,
              headings: [],
              pageCount: stats.pages,
              searchMatches
            })}
          </div>

          <div class="we-stage-col">
            <div class="we-ruler-h-wrap${(!showRuler || viewMode === 'web') ? ' is-hidden' : ''}" id="we-ruler-h-wrap">
              ${renderHorizontalRulerHtml({ sheetWidthPx: metrics.widthPx, margins: cfg.margins, indentFirstCm, indentLeftCm, indentRightCm, tabStops })}
            </div>

            <div class="we-canvas-scroll" id="we-canvas-scroll">
              <div class="we-ruler-v${(!showRuler || viewMode !== 'print') ? ' is-hidden' : ''}" id="we-ruler-v"></div>
              <div class="we-page-scaler" style="transform:scale(${zoom / 100});">
                <article class="we-sheet${viewMode === 'web' ? ' is-web-view' : ''}${cfg.pageBorder ? ' is-page-border' : ''}" id="we-sheet"
                  style="width:${metrics.widthPx}px;min-height:${metrics.minHeightPx}px;padding:${metrics.padCss};font-family:${theme.font};${cfg.pageColor ? `background:${cfg.pageColor};` : ''}">
                  ${cfg.watermark ? `<div class="we-watermark"><span>${escapeHtml(cfg.watermark)}</span></div>` : ''}

                  <div class="we-hf-zone" id="we-header-zone" contenteditable="false" title="Clique duplo para editar o Cabeçalho">
                    <span class="we-hf-badge">Cabeçalho</span>
                    <span>${escapeHtml(cfg.headerText || '')}</span>
                  </div>

                  <div class="we-editor-body${showPilcrow ? ' show-pilcrow' : ''}${cfg.columns === 2 ? ' cols-2' : cfg.columns === 3 ? ' cols-3' : ''}"
                    id="we-editor-body" contenteditable="true" spellcheck="true"
                    style="line-height:${applyGlobalSpacingCss(doc)};">${doc.html || '<p><br></p>'}</div>

                  ${footnotesHtml}
                  ${endnotesHtml}

                  <div class="we-hf-zone" id="we-footer-zone" contenteditable="false" title="Clique duplo para editar o Rodapé" style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;">
                    <span class="we-hf-badge">Rodapé</span>
                    <span>${escapeHtml(cfg.footerText || '')}</span>
                    <span style="font-weight:700;">${escapeHtml(pageNumText)}</span>
                  </div>
                </article>
              </div>
            </div>
          </div>

          <div id="we-right-host">
            ${renderRightPaneHtml({ mode: rightPaneMode, doc, findQuery, replaceQuery, findCase, findWhole, findCount: searchMatches.length })}
          </div>
        </div>

        <div id="we-status-host">
          ${renderStatusBarHtml({ stats, currentPage: 1, viewMode, zoom })}
        </div>

        ${backstageOpen ? renderBackstageHtml({ doc, tab: backstageTab, stats }) : ''}
        ${renderMiniBarHtml()}
        <div class="we-ctx-menu" id="we-ctx-menu"></div>
        <input type="file" id="we-import-file" accept=".docx,.html,.htm,.md,.txt" style="display:none;" />
        <input type="file" id="we-image-file" accept="image/*" style="display:none;" />
      </div>
    `;

    activeCtxMenuEl = containerEl.querySelector('#we-ctx-menu');
    bindAllEvents();
    if (leftPaneOpen && leftPaneTab === 'headings') refreshLeftPane();
  }

  function refreshRibbonOnly() {
    const host = containerEl.querySelector('#we-ribbon-host');
    const doc = getActiveDoc();
    if (!host || !doc) return;
    const st = engine.queryState();
    if (!st.inTable && (activeTab === 'table-design' || activeTab === 'table-layout')) activeTab = 'home';
    if (!st.hasImage && activeTab === 'image-format') activeTab = 'home';
    host.innerHTML = renderRibbonHtml({ activeTab, ribbonMode, state: st, doc, showPilcrow, showRuler, leftPaneOpen, rightPaneMode, viewMode, fileMenuOpen, ribbonSubmenuOpen });
    bindRibbonEvents(host);
  }

  function refreshLeftPane() {
    const host = containerEl.querySelector('#we-left-host');
    const doc = getActiveDoc();
    if (!host || !doc) return;
    const stats = computeDocumentStats(getEditorEl()?.innerHTML || doc.html);
    host.innerHTML = renderLeftPaneHtml({
      open: leftPaneOpen,
      tab: leftPaneTab,
      studies,
      activeStudyId: doc.id,
      searchDocs: searchDocsQuery,
      folders: studyFolders,
      folderFilter,
      headings: collectHeadings(),
      pageCount: stats.pages,
      searchMatches
    });
    bindLeftPaneEvents(host);
  }

  function refreshRightPane() {
    const host = containerEl.querySelector('#we-right-host');
    const doc = getActiveDoc();
    if (!host || !doc) return;
    host.innerHTML = renderRightPaneHtml({ mode: rightPaneMode, doc, findQuery, replaceQuery, findCase, findWhole, findCount: searchMatches.length });
    bindRightPaneEvents(host);
  }

  function refreshStatusBar() {
    const host = containerEl.querySelector('#we-status-host');
    const ed = getEditorEl();
    if (!host) return;
    const stats = computeDocumentStats(ed ? ed.innerHTML : getActiveDoc()?.html);
    host.innerHTML = renderStatusBarHtml({ stats, currentPage: 1, viewMode, zoom });
    bindStatusEvents(host);
  }

  function syncChromeState() {
    refreshRibbonOnly();
    refreshStatusBar();
    updateMiniBarPosition();
  }

  function updateMiniBarPosition() {
    const bar = containerEl.querySelector('#we-mini-bar');
    const ed = getEditorEl();
    if (!bar || !ed) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed || !ed.contains(sel.anchorNode)) {
      bar.classList.remove('is-open');
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      bar.classList.remove('is-open');
      return;
    }
    bar.classList.add('is-open');
    const top = Math.max(8, rect.top - 42);
    const left = Math.max(8, Math.min(window.innerWidth - 340, rect.left));
    bar.style.top = `${top}px`;
    bar.style.left = `${left}px`;
  }

  function openPopover(anchorEl, html) {
    closePopovers();
    const pop = document.createElement('div');
    pop.className = 'we-popover';
    pop.innerHTML = html;
    document.body.appendChild(pop);
    const r = anchorEl.getBoundingClientRect();
    pop.style.top = `${Math.min(window.innerHeight - 240, r.bottom + 6)}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - 280, r.left))}px`;
    activePopoverEl = pop;
    return pop;
  }

  function handleAction(act, anchorEl) {
    const doc = getActiveDoc();
    if (!doc) return;

    if (act === 'open-file-menu') {
      fileMenuOpen = !fileMenuOpen;
      if (!fileMenuOpen) ribbonSubmenuOpen = false;
      refreshRibbonOnly();
      return;
    }
    if (act === 'ribbon-submenu') {
      ribbonSubmenuOpen = !ribbonSubmenuOpen;
      refreshRibbonOnly();
      return;
    }
    if (act.startsWith('set-ribbon:')) {
      const mode = act.slice('set-ribbon:'.length);
      if (['full', 'compact', 'hidden'].includes(mode)) {
        ribbonMode = mode;
        try { window.localStorage.setItem(RIBBON_MODE_KEY, mode); } catch (_) { /* preferência só na sessão */ }
      }
      fileMenuOpen = false;
      ribbonSubmenuOpen = false;
      render();
      return;
    }
    if (anchorEl?.closest?.('.we-file-menu')) {
      fileMenuOpen = false;
      ribbonSubmenuOpen = false;
    }

    if (act === 'toggle-left') { leftPaneOpen = !leftPaneOpen; render(); return; }
    if (act === 'close-left') { leftPaneOpen = false; render(); return; }
    if (act === 'close-right') { rightPaneMode = ''; render(); return; }
    if (act === 'new-doc') { createBlankStudy(); return; }
    if (act === 'open-import') { refreshRibbonOnly(); containerEl.querySelector('#we-import-file')?.click(); return; }
    if (act === 'save-now') {
      const result = persistNow(true);
      refreshRibbonOnly();
      // Nunca dizer "salvo" se nem o espelho coube: o aviso de falha
      // do banco chega pelo ouvinte; aqui só confirma com espelho ok.
      if (result && result.mirror !== 'failed') onToast('Documento salvo.');
      return;
    }
    if (act === 'save-as') {
      persistNow(false);
      const name = window.prompt('Salvar como:', doc.title);
      if (name && name.trim()) {
        const copy = JSON.parse(JSON.stringify(doc));
        copy.id = `stdoc_${Date.now().toString(36)}`;
        // Cópia não herda a origem estruturada: excluir/mesclar uma
        // nunca pode atingir a outra.
        copy.sourceStructuredId = '';
        copy.syncedStructuredItemIds = [];
        copy.title = name.trim();
        copy.createdAt = Date.now();
        copy.updatedAt = Date.now();
        studies.unshift(copy);
        activeStudyId = copy.id;
        saveRichStudies(studies);
        render();
        onToast(`Estudo salvo como "${copy.title}".`);
      } else {
        refreshRibbonOnly();
      }
      return;
    }
    if (act === 'undo') { refreshRibbonOnly(); engine.exec('undo'); return; }
    if (act === 'redo') { refreshRibbonOnly(); engine.exec('redo'); return; }
    if (act === 'print') { refreshRibbonOnly(); persistNow(false); printOrExportPdf(doc, { onToast }); return; }
    if (act === 'exit-special-mode') { if (viewMode === 'reading') viewMode = 'print'; render(); return; }
    if (act === 'insert-lousa') {
      // N28: inserir prancha da Lousa Caneta no estudo aberto.
      listStylusBoards().then((boards) => {
        if (!boards.length) {
          onToast('Nenhuma prancha na Lousa ainda. Abra Estudo → Lousa Caneta e desenhe.');
          return;
        }
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';
        overlay.innerHTML = `<div style="background:var(--bg-surface,#fff);color:var(--text-main,#111);border-radius:14px;padding:16px;max-width:520px;width:100%;max-height:80%;overflow-y:auto;">
          <h3 style="margin:0 0 10px;">Inserir da Lousa</h3>
          ${boards.map((b) => `<button type="button" data-lousa-pick="${escapeHtml(b.id)}"
            style="display:block;width:100%;text-align:left;padding:10px;border:1px solid var(--border,#ccc);border-radius:10px;background:transparent;color:inherit;margin-bottom:8px;cursor:pointer;">
            <strong>${escapeHtml(b.title)}</strong>${b.refLabel ? ` · ${escapeHtml(b.refLabel)}` : ''}
            <span style="opacity:.7;"> · ${(b.strokes || []).length} ${(b.strokes || []).length === 1 ? 'traço' : 'traços'}</span></button>`).join('')}
          <button type="button" data-lousa-cancel style="min-height:36px;padding:8px 14px;border-radius:999px;cursor:pointer;">Cancelar</button>
        </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', (ev) => {
          if (ev.target === overlay || ev.target.closest('[data-lousa-cancel]')) {
            overlay.remove();
            return;
          }
          const pick = ev.target.closest('[data-lousa-pick]');
          if (!pick) return;
          const board = boards.find((b) => b.id === pick.getAttribute('data-lousa-pick'));
          overlay.remove();
          if (!board) return;
          const bg = getComputedStyle(document.documentElement)
            .getPropertyValue('--bg-surface').trim() || '#ffffff';
          const ink = getComputedStyle(document.documentElement)
            .getPropertyValue('--text-main').trim() || '#1f2328';
          engine.insertImageFromSrc(exportBoardToPngDataUrl(board, bg, ink), board.title);
          persistNow(false);
          onToast(`Prancha "${board.title}" inserida no estudo.`);
        });
      }).catch(() => onToast('Não foi possível ler as pranchas da Lousa.'));
      return;
    }
    if (act === 'pulpit-mode') {
      // Modo Púlpito (Item 62, opção B): apresenta o estudo aberto em
      // blocos grandes com roteiro ao lado; salva antes para o texto
      // apresentado ser exatamente o que está na folha.
      persistNow(false);
      openPulpitMode({
        title: doc.title || 'Estudo',
        html: getEditorEl()?.innerHTML || doc.html || '',
        sourceLabel: 'Editor de Texto',
        onToast
      });
      return;
    }
    if (act === 'open-backstage') { persistNow(false); backstageOpen = true; render(); return; }

    // Área de transferência & Fonte
    if (act === 'cut') { engine.exec('cut'); return; }
    if (act === 'copy') { engine.exec('copy'); return; }
    if (act === 'paste-menu' && anchorEl) {
      const pop = openPopover(anchorEl, `
        <button type="button" class="we-ctx-item" data-paste-mode="keep">Manter Formatação Original</button>
        <button type="button" class="we-ctx-item" data-paste-mode="merge">Mesclar Formatação</button>
        <button type="button" class="we-ctx-item" data-paste-mode="plain">Manter Somente Texto</button>
      `);
      pop.querySelectorAll('[data-paste-mode]').forEach((b) => b.addEventListener('click', async () => {
        const mode = b.getAttribute('data-paste-mode');
        closePopovers();
        try {
          let txt = '';
          if (nativeBridge && typeof nativeBridge.readClipboard === 'function' && nativeBridge.isNative()) {
            const res = await nativeBridge.readClipboard();
            if (res && res.ok && typeof res.text === 'string') txt = res.text;
          }
          if (!txt && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            txt = await navigator.clipboard.readText();
          }
          if (txt) engine.insertHtml(engine.sanitizePastedHtml(txt, mode));
          else onToast('Área de transferência vazia.');
        } catch (_) {
          onToast('Não foi possível ler a área de transferência.');
        }
      }));
      return;
    }
    if (act === 'painter') { engine.startFormatPainter(false); refreshRibbonOnly(); return; }
    if (act === 'bold') { engine.exec('bold'); return; }
    if (act === 'italic') { engine.exec('italic'); return; }
    if (act === 'underline') { engine.exec('underline'); return; }
    if (act === 'strike') { engine.exec('strikeThrough'); return; }
    if (act === 'sub') { engine.exec('subscript'); return; }
    if (act === 'sup') { engine.exec('superscript'); return; }
    if (act === 'font-inc') { engine.stepFontSize(2); return; }
    if (act === 'font-dec') { engine.stepFontSize(-2); return; }
    if (act === 'clear-fmt') { engine.clearFormatting(); return; }

    if (act === 'underline-menu' && anchorEl) {
      const pop = openPopover(anchorEl, `
        <button type="button" class="we-ctx-item" data-ul-st="solid">Sublinhado Simples</button>
        <button type="button" class="we-ctx-item" data-ul-st="double">Sublinhado Duplo</button>
        <button type="button" class="we-ctx-item" data-ul-st="dotted">Pontilhado</button>
        <button type="button" class="we-ctx-item" data-ul-st="dashed">Tracejado</button>
        <button type="button" class="we-ctx-item" data-ul-st="wavy">Ondulado</button>
      `);
      pop.querySelectorAll('[data-ul-st]').forEach((b) => b.addEventListener('click', () => {
        engine.setUnderlineStyle(b.getAttribute('data-ul-st'));
        closePopovers();
      }));
      return;
    }

    if (act === 'case-menu' && anchorEl) {
      const pop = openPopover(anchorEl, `
        <button type="button" class="we-ctx-item" data-case="sentence">Primeira letra da frase</button>
        <button type="button" class="we-ctx-item" data-case="lower">minúsculas</button>
        <button type="button" class="we-ctx-item" data-case="upper">MAIÚSCULAS</button>
        <button type="button" class="we-ctx-item" data-case="title">Cada Palavra Em Maiúscula</button>
        <button type="button" class="we-ctx-item" data-case="toggle">aLTERNAR</button>
      `);
      pop.querySelectorAll('[data-case]').forEach((b) => b.addEventListener('click', () => {
        engine.transformCase(b.getAttribute('data-case'));
        closePopovers();
      }));
      return;
    }

    if ((act === 'color-menu' || act === 'hilite-menu' || act === 'page-color-menu' || act === 'cell-bg-menu' || act === 'para-shading') && anchorEl) {
      const mode = act === 'hilite-menu' ? 'hilite' : act === 'page-color-menu' ? 'page' : act === 'cell-bg-menu' ? 'cell' : act === 'para-shading' ? 'para' : 'color';
      const pop = openPopover(anchorEl, renderColorPopoverHtml(mode));
      pop.querySelectorAll('[data-we-pick-color]').forEach((b) => b.addEventListener('click', () => {
        let c = b.getAttribute('data-we-pick-color');
        if (c === 'custom') c = pop.querySelector('#we-custom-color')?.value || '#2563eb';
        if (mode === 'color') engine.exec('foreColor', c || 'inherit');
        else if (mode === 'hilite') engine.exec('hiliteColor', c || 'transparent');
        else if (mode === 'para') engine.setParagraphShading(c);
        else if (mode === 'cell') engine.tableAction('cell-bg', c);
        else if (mode === 'page') { doc.pageConfig.pageColor = c; persistNow(false); render(); }
        closePopovers();
      }));
      return;
    }

    // Parágrafo
    if (act === 'ul') { engine.setListType('ul'); return; }
    if (act === 'ol') { engine.setListType('ol'); return; }
    if (act === 'indent') { engine.exec('indent'); return; }
    if (act === 'outdent') { engine.exec('outdent'); return; }
    if (act === 'sort-asc') { engine.sortSelectedParagraphs('asc'); return; }
    if (act === 'toggle-pilcrow') { showPilcrow = !showPilcrow; render(); return; }
    if (act === 'align-left') { engine.exec('justifyLeft'); return; }
    if (act === 'align-center') { engine.exec('justifyCenter'); return; }
    if (act === 'align-right') { engine.exec('justifyRight'); return; }
    if (act === 'align-justify') { engine.exec('justifyFull'); return; }
    if (act === 'para-border' && anchorEl) {
      const pop = openPopover(anchorEl, `
        <button type="button" class="we-ctx-item" data-pb="bottom">Borda Inferior</button>
        <button type="button" class="we-ctx-item" data-pb="top">Borda Superior</button>
        <button type="button" class="we-ctx-item" data-pb="left">Borda Esquerda</button>
        <button type="button" class="we-ctx-item" data-pb="all">Todas as Bordas</button>
        <button type="button" class="we-ctx-item" data-pb="none">Sem Bordas</button>
      `);
      pop.querySelectorAll('[data-pb]').forEach((b) => b.addEventListener('click', () => {
        engine.setParagraphBorder(b.getAttribute('data-pb'));
        closePopovers();
      }));
      return;
    }

    // Painéis direitos
    if (act === 'open-styles') { rightPaneMode = rightPaneMode === 'styles' ? '' : 'styles'; render(); return; }
    if (act === 'open-find' || act === 'open-replace') {
      rightPaneMode = 'find';
      render();
      window.setTimeout(() => containerEl.querySelector('#we-find-input')?.focus(), 40);
      return;
    }
    if (act === 'open-comments') { rightPaneMode = rightPaneMode === 'comments' ? '' : 'comments'; render(); return; }
    if (act === 'select-all') { engine.exec('selectAll'); return; }

    // Inserir (App + Word)
    if (act === 'insert-bible') {
      engine.saveSelection();
      openResourceInsertDialog({
        onInsert: ({ htmlBlock, html }) => {
          const block = htmlBlock || html || '';
          if (!block) { onToast('Nada para inserir: o trecho veio vazio.'); return; }
          engine.insertHtml(`${block}<p><br></p>`);
          onToast('Trecho inserido no documento.');
        }
      });
      return;
    }
    if (act === 'voice-dictation') {
      engine.saveSelection();
      openVoiceDictationDialog({
        onInsertText: (text) => { engine.insertHtml(`<p>${escapeHtml(text)}</p>`); onToast('Texto ditado inserido.'); }
      });
      return;
    }
    if (act === 'ocr-scan') {
      engine.saveSelection();
      openVisionOcrScannerDialog({
        onInsertText: (text) => { engine.insertHtml(`<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`); onToast('Texto OCR inserido.'); }
      });
      return;
    }
    if (act === 'youtube-videos') {
      engine.saveSelection();
      openYouTubeStudyVideosDialog({
        initialQuery: doc.title || 'Estudo Bíblico',
        onInsertLink: (vid) => {
          const item = vid && typeof vid === 'object' ? vid : {};
          const url = String(item.url || '');
          const title = String(item.title || 'Vídeo de estudo');
          const channel = String(item.channelTitle || item.channel || '');
          if (!/^https:\/\//i.test(url)) { onToast('Vídeo sem endereço válido para anexar.'); return; }
          engine.insertHtml(
            `<blockquote><p><a href="${escapeHtml(url)}">${escapeHtml(title)}</a>`
            + `${channel ? ` — ${escapeHtml(channel)}` : ''}</p>`
            + `<p>${escapeHtml(url)}</p></blockquote><p><br></p>`);
          onToast('Vídeo anexado ao documento.');
        }
      });
      return;
    }
    if (act === 'page-break') { engine.insertHtml('<hr class="we-page-break" /><p><br></p>'); return; }
    if (act === 'table-menu' && anchorEl) {
      const pop = openPopover(anchorEl, renderTableGridPopoverHtml());
      const lbl = pop.querySelector('#we-tbl-grid-lbl');
      const cells = Array.from(pop.querySelectorAll('.we-tbl-cell'));
      cells.forEach((cell) => {
        const r = Number(cell.getAttribute('data-tbl-r'));
        const c = Number(cell.getAttribute('data-tbl-c'));
        cell.addEventListener('mouseenter', () => {
          if (lbl) lbl.textContent = `Tabela ${r} × ${c}`;
          cells.forEach((o) => o.classList.toggle('is-hot', Number(o.getAttribute('data-tbl-r')) <= r && Number(o.getAttribute('data-tbl-c')) <= c));
        });
        cell.addEventListener('click', () => { engine.insertTable(r, c); closePopovers(); });
      });
      pop.querySelector('[data-we-act="insert-table-prompt"]')?.addEventListener('click', () => {
        closePopovers();
        const r = Number(window.prompt('Número de linhas:', '4')) || 4;
        const c = Number(window.prompt('Número de colunas:', '3')) || 3;
        engine.insertTable(r, c);
      });
      return;
    }
    if (act === 'insert-image') { containerEl.querySelector('#we-image-file')?.click(); return; }
    if (act === 'insert-link') {
      engine.saveSelection();
      const url = window.prompt('Endereço do link (URL):', 'https://');
      if (url && url.trim()) engine.exec('createLink', url.trim());
      return;
    }
    if (act === 'insert-bookmark') {
      const name = window.prompt('Nome do Indicador (Bookmark):');
      if (name && name.trim()) {
        const slug = `bm_${name.trim().replace(/\W+/g, '_')}`;
        engine.insertHtml(`<a id="${escapeHtml(slug)}" data-bookmark="${escapeHtml(name.trim())}" style="color:var(--we-accent);font-weight:700;">[${escapeHtml(name.trim())}]</a> `);
      }
      return;
    }
    if (act === 'insert-xref') {
      const hs = collectHeadings();
      if (!hs.length) { onToast('Adicione títulos ao documento para criar uma referência cruzada.'); return; }
      const listTxt = hs.map((h, i) => `${i + 1}. ${h.text}`).join('\n');
      const idx = Number(window.prompt(`Escolha o número do título:\n${listTxt}`, '1')) - 1;
      const target = hs[idx];
      if (target) engine.insertHtml(`<a href="#${escapeHtml(target.id)}" data-we-toc-jump="${escapeHtml(target.id)}" style="color:var(--we-accent);text-decoration:underline;">Veja: ${escapeHtml(target.text)}</a>`);
      return;
    }
    if (act === 'new-comment') {
      const id = engine.insertComment(doc);
      if (id) { rightPaneMode = 'comments'; persistNow(false); render(); }
      return;
    }
    if (act === 'edit-header' || act === 'edit-footer') {
      const z = containerEl.querySelector(act === 'edit-header' ? '#we-header-zone' : '#we-footer-zone');
      if (z) enterHeaderFooterEdit(z);
      return;
    }
    if (act === 'toggle-pagenum') { doc.pageConfig.showPageNumber = !doc.pageConfig.showPageNumber; persistNow(false); render(); return; }
    if (act === 'insert-textbox') { engine.insertHtml('<div class="we-textbox"><p><strong>Caixa de Texto:</strong> Escreva seu destaque aqui.</p></div><p><br></p>'); return; }
    if (act === 'insert-hr') { engine.insertHtml('<hr style="border:0;border-top:1.5px solid var(--we-border);margin:14px 0;" /><p><br></p>'); return; }
    if (act === 'toggle-dropcap') {
      const blk = engine.getActiveBlock();
      if (blk) { blk.classList.toggle('we-dropcap'); scheduleSave(); }
      return;
    }
    if (act === 'insert-date') {
      engine.insertHtml(`<span>${new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}</span>`);
      return;
    }
    if (act === 'symbol-menu' && anchorEl) {
      const pop = openPopover(anchorEl, renderSymbolsPopoverHtml());
      pop.querySelectorAll('[data-we-sym]').forEach((b) => b.addEventListener('click', () => {
        engine.insertHtml(escapeHtml(b.getAttribute('data-we-sym')));
        closePopovers();
      }));
      return;
    }

    // Design & Layout
    if (act === 'set-watermark') {
      const wm = window.prompt('Texto da Marca d\'água (deixe vazio para remover):', doc.pageConfig.watermark || 'RASCUNHO');
      if (wm !== null) { doc.pageConfig.watermark = wm.trim(); persistNow(false); render(); }
      return;
    }
    if (act === 'toggle-page-border') { doc.pageConfig.pageBorder = !doc.pageConfig.pageBorder; persistNow(false); render(); return; }
    if (act === 'orient-portrait') { doc.pageConfig.orientation = 'portrait'; persistNow(false); render(); return; }
    if (act === 'orient-landscape') { doc.pageConfig.orientation = 'landscape'; persistNow(false); render(); return; }
    if (act === 'custom-margins') {
      const m = doc.pageConfig.margins;
      const val = window.prompt('Margens em cm (Superior, Direita, Inferior, Esquerda):', `${m.top}, ${m.right}, ${m.bottom}, ${m.left}`);
      if (val) {
        const nums = val.split(',').map((n) => Math.max(0.5, Math.min(8, parseFloat(n.trim()) || 2.5)));
        if (nums.length === 4) {
          doc.pageConfig.margins = { top: nums[0], right: nums[1], bottom: nums[2], left: nums[3] };
          persistNow(false);
          render();
        }
      }
      return;
    }

    // Referências & Revisão
    if (act === 'insert-toc') { engine.insertAutoToc(); return; }
    if (act === 'insert-footnote') { engine.insertFootnote(doc, false); persistNow(false); render(); return; }
    if (act === 'insert-endnote') { engine.insertFootnote(doc, true); persistNow(false); render(); return; }
    if (act === 'next-footnote') {
      const refs = Array.from(getEditorEl()?.querySelectorAll('.we-fn-ref') || []);
      if (!refs.length) { onToast('Nenhuma nota de rodapé neste documento.'); return; }
      const target = refs[fnNavIdx % refs.length];
      fnNavIdx++;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (act === 'insert-citation') {
      const ref = window.prompt('Referência bibliográfica (Autor, Obra, Ano, Página):', 'SILVA, João. Comentário Exegético. 2024, p. 42.');
      if (ref && ref.trim()) engine.insertHtml(`<blockquote><p>${escapeHtml(ref.trim())}</p></blockquote><p><br></p>`);
      return;
    }
    if (act === 'word-count') {
      const st = computeDocumentStats(getEditorEl()?.innerHTML || doc.html);
      window.alert(
        `Contagem de Palavras:\n\n` +
        `• Páginas (est.): ${st.pages}\n` +
        `• Palavras: ${st.words.toLocaleString('pt-BR')}\n` +
        `• Caracteres (sem espaços): ${st.charsNoSpaces.toLocaleString('pt-BR')}\n` +
        `• Caracteres (com espaços): ${st.charsWithSpaces.toLocaleString('pt-BR')}\n` +
        `• Parágrafos: ${st.paragraphs}\n` +
        `• Linhas: ${st.lines}`
      );
      return;
    }
    if (act === 'toggle-tc') {
      engine.setTrackChanges(!engine.isTrackChanges());
      onToast(engine.isTrackChanges() ? 'Controle de Alterações ATIVADO.' : 'Controle de Alterações desativado.');
      refreshRibbonOnly();
      return;
    }
    if (act === 'tc-accept-all') { engine.acceptRejectTrackChanges('accept-all'); return; }
    if (act === 'tc-reject-all') { engine.acceptRejectTrackChanges('reject-all'); return; }

    // Localizar e Substituir
    if (act === 'do-find') { runFind(); return; }
    if (act === 'do-replace-one') { runReplace(false); return; }
    if (act === 'do-replace-all') { runReplace(true); return; }

    if (act === 'goto-page') {
      const p = Number(window.prompt('Ir para a página:', '1'));
      if (p > 0) jumpToPage(p);
    }
  }

  function runFind() {
    const ed = getEditorEl();
    if (!ed) return;
    findQuery = containerEl.querySelector('#we-find-input')?.value || '';
    findCase = Boolean(containerEl.querySelector('#we-find-case')?.checked);
    findWhole = Boolean(containerEl.querySelector('#we-find-whole')?.checked);
    searchMatches = [];
    if (findQuery) {
      const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(findWhole ? `\\b${escaped}\\b` : escaped, findCase ? 'g' : 'gi');
      const txt = ed.textContent || '';
      let m;
      while ((m = re.exec(txt)) !== null && searchMatches.length < 100) {
        const start = Math.max(0, m.index - 24);
        const end = Math.min(txt.length, m.index + m[0].length + 28);
        searchMatches.push({ index: m.index, snippet: `…${txt.slice(start, end)}…` });
      }
      if (typeof window.find === 'function') window.find(findQuery, findCase, false, true, findWhole);
    }
    refreshRightPane();
    if (leftPaneOpen) { leftPaneTab = 'results'; refreshLeftPane(); }
  }

  function runReplace(all = false) {
    const ed = getEditorEl();
    if (!ed) return;
    findQuery = containerEl.querySelector('#we-find-input')?.value || '';
    replaceQuery = containerEl.querySelector('#we-replace-input')?.value || '';
    findCase = Boolean(containerEl.querySelector('#we-find-case')?.checked);
    findWhole = Boolean(containerEl.querySelector('#we-find-whole')?.checked);
    if (!findQuery) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(findWhole ? `\\b${escaped}\\b` : escaped, `${all ? 'g' : ''}${findCase ? '' : 'i'}`);
    let count = 0;
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    for (const tn of nodes) {
      if (re.test(tn.nodeValue)) {
        tn.nodeValue = tn.nodeValue.replace(re, () => { count++; return replaceQuery; });
        if (!all && count > 0) break;
      }
    }
    if (count > 0) {
      scheduleSave();
      onToast(count === 1 ? '1 substituição realizada.' : `${count} substituições realizadas.`);
      runFind();
    } else {
      onToast('Nenhuma ocorrência encontrada.');
    }
  }

  function jumpToPage(p) {
    const sc = containerEl.querySelector('#we-canvas-scroll');
    if (!sc) return;
    const approxY = Math.max(0, (p - 1) * 900);
    sc.scrollTo({ top: approxY, behavior: 'smooth' });
  }

  function enterHeaderFooterEdit(zoneEl) {
    const sheet = containerEl.querySelector('#we-sheet');
    if (!sheet || !zoneEl) return;
    sheet.classList.add('is-hf-editing');
    zoneEl.classList.add('is-editing');
    zoneEl.setAttribute('contenteditable', 'true');
    zoneEl.focus();
  }

  function exitHeaderFooterEdit() {
    const sheet = containerEl.querySelector('#we-sheet');
    if (!sheet) return;
    sheet.classList.remove('is-hf-editing');
    containerEl.querySelectorAll('.we-hf-zone.is-editing').forEach((z) => {
      z.classList.remove('is-editing');
      z.setAttribute('contenteditable', 'false');
    });
    persistNow(false);
  }

  function openContextMenu(ev) {
    const ed = getEditorEl();
    if (!ed || !ed.contains(ev.target) || !activeCtxMenuEl) return;
    ev.preventDefault();
    lastCtxTarget = ev.target;
    const isImg = ev.target.tagName === 'IMG';
    const isLink = Boolean(ev.target.closest('a'));
    const isTbl = Boolean(ev.target.closest('td, th'));

    let items = '';
    if (isImg) {
      engine.selectImage(ev.target);
      items = `
        <button type="button" class="we-ctx-item" data-we-img="width:50">Redimensionar 50%</button>
        <button type="button" class="we-ctx-item" data-we-img="width:100">Largura Total (100%)</button>
        <button type="button" class="we-ctx-item" data-we-img="wrap:left">Quebra à Esquerda</button>
        <button type="button" class="we-ctx-item" data-we-img="caption">Adicionar Legenda</button>
        <div class="we-ctx-sep"></div>
        <button type="button" class="we-ctx-item" data-we-img="delete" style="color:#dc2626;">Excluir Imagem</button>
      `;
    } else if (isLink) {
      const a = ev.target.closest('a');
      items = `
        <button type="button" class="we-ctx-item" data-ctx-link="open">Abrir Link</button>
        <button type="button" class="we-ctx-item" data-ctx-link="edit">Editar Link</button>
        <button type="button" class="we-ctx-item" data-ctx-link="copy">Copiar Endereço</button>
        <button type="button" class="we-ctx-item" data-ctx-link="remove" style="color:#dc2626;">Remover Link</button>
      `;
      lastCtxTarget = a;
    } else if (isTbl) {
      items = `
        <button type="button" class="we-ctx-item" data-we-tbl="add-row-below">Inserir Linha Abaixo</button>
        <button type="button" class="we-ctx-item" data-we-tbl="add-col-right">Inserir Coluna à Direita</button>
        <button type="button" class="we-ctx-item" data-we-tbl="merge-right">Mesclar Célula à Direita</button>
        <button type="button" class="we-ctx-item" data-we-tbl="del-row">Excluir Linha</button>
        <div class="we-ctx-sep"></div>
        <button type="button" class="we-ctx-item" data-we-tbl="del-table" style="color:#dc2626;">Excluir Tabela</button>
      `;
    } else {
      items = `
        <button type="button" class="we-ctx-item" data-we-act="cut">Recortar</button>
        <button type="button" class="we-ctx-item" data-we-act="copy">Copiar</button>
        <div class="we-ctx-sep"></div>
        <button type="button" class="we-ctx-item" data-we-act="bold">Negrito</button>
        <button type="button" class="we-ctx-item" data-we-act="insert-link">Inserir Link</button>
        <button type="button" class="we-ctx-item" data-we-act="new-comment">Novo Comentário</button>
        <button type="button" class="we-ctx-item" data-we-act="insert-bible">Inserir Passagem Bíblica</button>
      `;
    }

    activeCtxMenuEl.innerHTML = items;
    activeCtxMenuEl.classList.add('is-open');
    activeCtxMenuEl.style.top = `${Math.min(window.innerHeight - 220, ev.clientY)}px`;
    activeCtxMenuEl.style.left = `${Math.min(window.innerWidth - 230, ev.clientX)}px`;

    activeCtxMenuEl.querySelectorAll('[data-we-act]').forEach((b) => b.addEventListener('click', () => {
      handleAction(b.getAttribute('data-we-act'), b);
      closePopovers();
    }));
    activeCtxMenuEl.querySelectorAll('[data-we-tbl]').forEach((b) => b.addEventListener('click', () => {
      const [a, v] = (b.getAttribute('data-we-tbl') || '').split(':');
      engine.tableAction(a, v);
      closePopovers();
    }));
    activeCtxMenuEl.querySelectorAll('[data-we-img]').forEach((b) => b.addEventListener('click', () => {
      const [a, v] = (b.getAttribute('data-we-img') || '').split(':');
      engine.imageAction(a, v);
      closePopovers();
    }));
    activeCtxMenuEl.querySelectorAll('[data-ctx-link]').forEach((b) => b.addEventListener('click', () => {
      const mode = b.getAttribute('data-ctx-link');
      if (mode === 'open' && lastCtxTarget?.href) window.open(lastCtxTarget.href, '_blank', 'noopener');
      else if (mode === 'edit' && lastCtxTarget) {
        const u = window.prompt('Editar URL:', lastCtxTarget.getAttribute('href') || '');
        if (u) { lastCtxTarget.setAttribute('href', u); scheduleSave(); }
      } else if (mode === 'copy' && lastCtxTarget?.href) {
        navigator.clipboard?.writeText(lastCtxTarget.href);
        onToast('Endereço copiado.');
      } else if (mode === 'remove' && lastCtxTarget) {
        lastCtxTarget.replaceWith(...lastCtxTarget.childNodes);
        scheduleSave();
      }
      closePopovers();
    }));
  }

  function bindRibbonEvents(scopeEl) {
    scopeEl.querySelectorAll('[data-we-tab]').forEach((b) => b.addEventListener('click', () => {
      activeTab = b.getAttribute('data-we-tab') || 'home';
      if (ribbonMode === 'hidden') ribbonMode = 'full';
      refreshRibbonOnly();
    }));
    scopeEl.querySelectorAll('[data-we-act]').forEach((b) => {
      b.addEventListener('mousedown', (ev) => { ev.preventDefault(); engine.saveSelection(); });
      b.addEventListener('click', () => handleAction(b.getAttribute('data-we-act'), b));
      if (b.getAttribute('data-we-act') === 'painter') {
        b.addEventListener('dblclick', () => { engine.startFormatPainter(true); refreshRibbonOnly(); });
      }
    });
    scopeEl.querySelectorAll('[data-we-style]').forEach((b) => b.addEventListener('click', () => engine.applyStyle(b.getAttribute('data-we-style'))));
    scopeEl.querySelectorAll('[data-we-theme]').forEach((b) => b.addEventListener('click', () => {
      getActiveDoc().pageConfig.docTheme = b.getAttribute('data-we-theme');
      persistNow(false);
      render();
    }));
    scopeEl.querySelectorAll('[data-we-view]').forEach((b) => b.addEventListener('click', () => {
      viewMode = b.getAttribute('data-we-view') || 'print';
      render();
    }));
    scopeEl.querySelectorAll('[data-we-zoom]').forEach((b) => b.addEventListener('click', () => applyZoomMode(b.getAttribute('data-we-zoom'))));
    scopeEl.querySelectorAll('[data-we-tbl]').forEach((b) => b.addEventListener('click', () => {
      const [a, v] = (b.getAttribute('data-we-tbl') || '').split(':');
      engine.tableAction(a, v);
    }));
    scopeEl.querySelectorAll('[data-we-img]').forEach((b) => b.addEventListener('click', () => {
      const [a, v] = (b.getAttribute('data-we-img') || '').split(':');
      engine.imageAction(a, v);
    }));

    scopeEl.querySelector('#we-font-family')?.addEventListener('change', (ev) => engine.setFontFamily(ev.target.value));
    scopeEl.querySelector('#we-font-size')?.addEventListener('change', (ev) => engine.setFontSizePx(ev.target.value));
    scopeEl.querySelector('#we-line-height')?.addEventListener('change', (ev) => { if (ev.target.value) engine.setLineHeight(ev.target.value); });
    scopeEl.querySelector('#we-global-spacing')?.addEventListener('change', (ev) => {
      getActiveDoc().pageConfig.paraSpacing = ev.target.value;
      persistNow(false);
      render();
    });
    scopeEl.querySelector('#we-margin-preset')?.addEventListener('change', (ev) => {
      const p = MARGIN_PRESETS[ev.target.value];
      if (p) { getActiveDoc().pageConfig.margins = { top: p.top, bottom: p.bottom, left: p.left, right: p.right }; persistNow(false); render(); }
    });
    scopeEl.querySelector('#we-paper-size')?.addEventListener('change', (ev) => {
      getActiveDoc().pageConfig.paper = ev.target.value;
      persistNow(false);
      render();
    });
    scopeEl.querySelector('#we-columns')?.addEventListener('change', (ev) => {
      getActiveDoc().pageConfig.columns = Number(ev.target.value) || 1;
      persistNow(false);
      render();
    });
    scopeEl.querySelector('#we-para-indent-l')?.addEventListener('change', (ev) => engine.setParagraphSpacing({ leftCm: parseFloat(ev.target.value) || 0 }));
    scopeEl.querySelector('#we-para-sp-before')?.addEventListener('change', (ev) => engine.setParagraphSpacing({ beforePx: parseFloat(ev.target.value) || 0 }));
    scopeEl.querySelector('#we-para-sp-after')?.addEventListener('change', (ev) => engine.setParagraphSpacing({ afterPx: parseFloat(ev.target.value) || 0 }));
    scopeEl.querySelector('#we-chk-ruler')?.addEventListener('change', (ev) => { showRuler = Boolean(ev.target.checked); render(); });
    scopeEl.querySelector('#we-chk-nav')?.addEventListener('change', (ev) => { leftPaneOpen = Boolean(ev.target.checked); render(); });
    scopeEl.querySelector('#we-chk-pilcrow')?.addEventListener('change', (ev) => { showPilcrow = Boolean(ev.target.checked); render(); });
  }

  function bindLeftPaneEvents(scopeEl) {
    scopeEl.querySelectorAll('[data-we-left-tab]').forEach((b) => b.addEventListener('click', () => {
      leftPaneTab = b.getAttribute('data-we-left-tab') || 'studies';
      refreshLeftPane();
    }));
    scopeEl.querySelector('[data-we-act="close-left"]')?.addEventListener('click', () => { leftPaneOpen = false; render(); });
    scopeEl.querySelector('[data-we-act="new-doc"]')?.addEventListener('click', () => handleAction('new-doc'));
    scopeEl.querySelector('#we-doc-search')?.addEventListener('input', (ev) => {
      searchDocsQuery = ev.target.value || '';
      // Lote A18b: digitar filtra só os cartões já renderizados,
      // sem recriar o <input> — foco e teclado não se perdem a
      // cada tecla (antes refreshLeftPane() destruía o campo).
      const fold = (t) => String(t || '').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const q = fold(searchDocsQuery.trim());
      let visibleCount = 0;
      scopeEl.querySelectorAll('.we-study-card').forEach((card) => {
        const title = card.querySelector('strong')?.textContent || '';
        const show = !q || fold(title).includes(q);
        card.style.display = show ? '' : 'none';
        if (show) visibleCount += 1;
      });
      let emptyEl = scopeEl.querySelector('[data-we-search-empty]');
      if (!visibleCount && q) {
        if (!emptyEl) {
          emptyEl = document.createElement('div');
          emptyEl.setAttribute('data-we-search-empty', '1');
          emptyEl.style.cssText = 'font-size:12px;color:var(--we-muted);padding:8px;';
          emptyEl.textContent = 'Nenhum estudo encontrado.';
          scopeEl.querySelector('.we-pane-body')?.appendChild(emptyEl);
        }
        emptyEl.style.display = '';
      } else if (emptyEl) {
        emptyEl.style.display = 'none';
      }
    });
    scopeEl.querySelectorAll('[data-we-open-doc]').forEach((b) => b.addEventListener('click', () => {
      persistNow(false);
      activeStudyId = b.getAttribute('data-we-open-doc');
      if (window.innerWidth <= 960) leftPaneOpen = false;
      render();
    }));
    scopeEl.querySelectorAll('[data-we-rename-doc]').forEach((b) => b.addEventListener('click', (ev) => {
      ev.stopPropagation(); // o lápis renomeia, não abre o estudo
      renameStudyById(b.getAttribute('data-we-rename-doc'));
    }));
    scopeEl.querySelectorAll('[data-we-del-doc]').forEach((b) => b.addEventListener('click', (ev) => {
      ev.stopPropagation(); // o × exclui, não abre o estudo
      deleteStudyById(b.getAttribute('data-we-del-doc'));
    }));
    scopeEl.querySelector('#we-folder-filter')?.addEventListener('change', (ev) => {
      folderFilter = ev.target.value || 'all';
      refreshLeftPane();
    });
    scopeEl.querySelector('[data-we-act="new-folder"]')?.addEventListener('click', () => {
      const name = window.prompt('Nome da nova pasta:', '');
      if (name === null) return;
      const clean = name.trim();
      if (!clean) { onToast('Dê um nome à pasta para criá-la.'); return; }
      if (studyFolders.some((f) => f.name.toLowerCase() === clean.toLowerCase())) {
        onToast(`Já existe uma pasta chamada "${clean}".`);
        return;
      }
      const folder = createStudyFolder(clean);
      studyFolders.push(folder);
      saveStudyFolders(studyFolders);
      folderFilter = folder.id;
      refreshLeftPane();
      onToast(`Pasta "${clean}" criada.`);
    });
    scopeEl.querySelectorAll('[data-we-rename-folder]').forEach((b) => b.addEventListener('click', () => {
      const folder = studyFolders.find((f) => f.id === b.getAttribute('data-we-rename-folder'));
      if (!folder) return;
      const name = window.prompt('Novo nome da pasta:', folder.name);
      if (name === null) return;
      const clean = name.trim();
      if (!clean) { onToast('O nome da pasta não pode ficar vazio.'); return; }
      folder.name = clean;
      saveStudyFolders(studyFolders);
      refreshLeftPane();
      onToast(`Pasta renomeada para "${clean}".`);
    }));
    scopeEl.querySelectorAll('[data-we-del-folder]').forEach((b) => b.addEventListener('click', () => {
      const folder = studyFolders.find((f) => f.id === b.getAttribute('data-we-del-folder'));
      if (!folder) return;
      const inside = studies.filter((s) => s.folderId === folder.id).length;
      if (!window.confirm(`Excluir a pasta "${folder.name}"? ${inside === 1 ? 'O estudo dela NÃO é apagado — fica sem pasta.' : `Os ${inside} estudos dela NÃO são apagados — ficam sem pasta.`}`)) return;
      persistNow(false);
      studies.forEach((s) => { if (s.folderId === folder.id) s.folderId = ''; });
      studyFolders = studyFolders.filter((f) => f.id !== folder.id);
      saveStudyFolders(studyFolders);
      saveRichStudies(studies);
      folderFilter = 'all';
      refreshLeftPane();
      onToast(`Pasta "${folder.name}" excluída; estudos preservados sem pasta.`);
    }));
    scopeEl.querySelectorAll('[data-we-move-doc]').forEach((sel) => sel.addEventListener('change', () => {
      const target = studies.find((s) => s.id === sel.getAttribute('data-we-move-doc'));
      if (!target) return;
      persistNow(false);
      target.folderId = sel.value || '';
      saveRichStudies(studies);
      const folder = studyFolders.find((f) => f.id === target.folderId);
      onToast(folder ? `"${target.title}" movido para a pasta "${folder.name}".`
        : `"${target.title}" ficou sem pasta.`);
      refreshLeftPane();
    }));
    scopeEl.querySelectorAll('[data-we-jump-h]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-we-jump-h');
      const target = getEditorEl()?.querySelector(`#${CSS.escape(id)}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    scopeEl.querySelectorAll('[data-we-jump-page]').forEach((b) => b.addEventListener('click', () => {
      jumpToPage(Number(b.getAttribute('data-we-jump-page')) || 1);
    }));
  }

  function bindRightPaneEvents(scopeEl) {
    const doc = getActiveDoc();
    scopeEl.querySelectorAll('[data-we-act]').forEach((b) => b.addEventListener('click', () => handleAction(b.getAttribute('data-we-act'), b)));
    scopeEl.querySelectorAll('[data-we-style]').forEach((b) => b.addEventListener('click', () => engine.applyStyle(b.getAttribute('data-we-style'))));
    scopeEl.querySelectorAll('[data-we-cm-reply]').forEach((b) => b.addEventListener('click', () => {
      const cm = (doc.comments || []).find((c) => c.id === b.getAttribute('data-we-cm-reply'));
      const txt = cm ? window.prompt('Responder comentário:') : null;
      if (cm && txt && txt.trim()) { cm.replies.push(txt.trim()); persistNow(false); refreshRightPane(); }
    }));
    scopeEl.querySelectorAll('[data-we-cm-resolve]').forEach((b) => b.addEventListener('click', () => {
      const cm = (doc.comments || []).find((c) => c.id === b.getAttribute('data-we-cm-resolve'));
      if (cm) { cm.resolved = !cm.resolved; persistNow(false); refreshRightPane(); }
    }));
    scopeEl.querySelectorAll('[data-we-cm-del]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-we-cm-del');
      doc.comments = (doc.comments || []).filter((c) => c.id !== id);
      getEditorEl()?.querySelectorAll(`[data-comment-id="${CSS.escape(id)}"]`).forEach((m) => m.replaceWith(...m.childNodes));
      persistNow(false);
      refreshRightPane();
    }));
  }

  function applyZoomMode(mode) {
    if (mode === 'inc') zoom = Math.min(200, zoom + 10);
    else if (mode === 'dec') zoom = Math.max(50, zoom - 10);
    else if (mode === '100') zoom = 100;
    else if (mode === 'one') zoom = 85;
    else if (mode === 'fit') {
      const sc = containerEl.querySelector('#we-canvas-scroll');
      const m = computeSheetMetrics(getActiveDoc());
      if (sc && m.widthPx) zoom = Math.max(50, Math.min(180, Math.floor(((sc.clientWidth - 44) / m.widthPx) * 100)));
    }
    const scaler = containerEl.querySelector('.we-page-scaler');
    if (scaler) scaler.style.transform = `scale(${zoom / 100})`;
    refreshStatusBar();
  }

  function bindStatusEvents(scopeEl) {
    scopeEl.querySelectorAll('[data-we-act]').forEach((b) => b.addEventListener('click', () => handleAction(b.getAttribute('data-we-act'), b)));
    scopeEl.querySelectorAll('[data-we-view]').forEach((b) => b.addEventListener('click', () => { viewMode = b.getAttribute('data-we-view'); render(); }));
    scopeEl.querySelectorAll('[data-we-zoom]').forEach((b) => b.addEventListener('click', () => applyZoomMode(b.getAttribute('data-we-zoom'))));
    scopeEl.querySelector('#we-zoom-slider')?.addEventListener('input', (ev) => {
      zoom = Number(ev.target.value) || 100;
      const scaler = containerEl.querySelector('.we-page-scaler');
      if (scaler) scaler.style.transform = `scale(${zoom / 100})`;
      const btn = scopeEl.querySelector('[data-we-zoom="100"]');
      if (btn) btn.textContent = `${zoom}%`;
    });
  }

  function bindAllEvents() {
    const doc = getActiveDoc();
    const ed = getEditorEl();

    containerEl.querySelectorAll('.we-focus-exit-fab, #we-mini-bar [data-we-act]').forEach((b) => {
      b.addEventListener('mousedown', (ev) => { ev.preventDefault(); engine.saveSelection(); });
      b.addEventListener('click', () => handleAction(b.getAttribute('data-we-act'), b));
    });

    containerEl.querySelector('#we-pane-backdrop')?.addEventListener('click', () => {
      leftPaneOpen = false;
      rightPaneMode = '';
      render();
    });

    const ribbonHost = containerEl.querySelector('#we-ribbon-host');
    if (ribbonHost) bindRibbonEvents(ribbonHost);
    const leftHost = containerEl.querySelector('#we-left-host');
    if (leftHost) bindLeftPaneEvents(leftHost);
    const rightHost = containerEl.querySelector('#we-right-host');
    if (rightHost) bindRightPaneEvents(rightHost);
    const statusHost = containerEl.querySelector('#we-status-host');
    if (statusHost) bindStatusEvents(statusHost);

    // Backstage
    const bs = containerEl.querySelector('#we-backstage-overlay');
    if (bs) {
      bs.addEventListener('click', (ev) => { if (ev.target === bs) { backstageOpen = false; render(); } });
      bs.querySelectorAll('[data-bs-tab]').forEach((b) => b.addEventListener('click', () => { backstageTab = b.getAttribute('data-bs-tab'); render(); }));
      bs.querySelectorAll('[data-bs-tpl]').forEach((b) => b.addEventListener('click', () => {
        // Só existe o em branco; criar pede o título como em qualquer caminho.
        if (createBlankStudy()) backstageOpen = false;
        render();
      }));
      bs.querySelectorAll('[data-bs-restore]').forEach((b) => b.addEventListener('click', () => {
        const v = (doc.versions || []).find((x) => x.id === b.getAttribute('data-bs-restore'));
        if (v && window.confirm('Restaurar esta versão do documento?')) {
          pushDocumentSnapshot(doc, 'Antes da restauração');
          doc.html = v.html;
          doc.title = v.title || doc.title;
          backstageOpen = false;
          saveRichStudies(studies);
          render();
          onToast('Versão restaurada.');
        }
      }));
      bs.querySelectorAll('[data-bs-act]').forEach((b) => b.addEventListener('click', () => {
        const a = b.getAttribute('data-bs-act');
        if (a === 'close') { backstageOpen = false; render(); }
        else if (a === 'pick-import') { containerEl.querySelector('#we-import-file')?.click(); }
        else if (a === 'exp-pdf') { backstageOpen = false; render(); printOrExportPdf(doc, { onToast }); }
        else if (a === 'exp-doc') { exportDocToWord(doc); onToast('Exportado para Word (.doc).'); }
        else if (a === 'exp-html') { exportDocToHtml(doc); onToast('Exportado para HTML.'); }
        else if (a === 'exp-md') { exportDocToMarkdown(doc); onToast('Exportado para Markdown.'); }
        else if (a === 'exp-txt') { exportDocToTxt(doc); onToast('Exportado para TXT.'); }
        else if (a === 'snapshot-now') { pushDocumentSnapshot(doc, 'Ponto manual'); saveRichStudies(studies); render(); onToast('Ponto de restauração salvo.'); }
        else if (a === 'save-meta') {
          doc.title = bs.querySelector('#we-meta-title')?.value.trim() || doc.title;
          doc.author = bs.querySelector('#we-meta-author')?.value.trim() || '';
          doc.tags = (bs.querySelector('#we-meta-tags')?.value || '').split(',').map((t) => t.trim()).filter(Boolean);
          persistNow(false);
          onToast('Metadados atualizados.');
          render();
        } else if (a === 'dup-doc') {
          // Cópia profunda: pageConfig/tags/comentários/notas/versões
          // compartilhados faziam editar a cópia corromper o original.
          const copy = JSON.parse(JSON.stringify(doc));
          copy.id = `stdoc_${Date.now().toString(36)}`;
          copy.title = `${doc.title} (Cópia)`;
          copy.sourceStructuredId = '';
          copy.syncedStructuredItemIds = [];
          copy.createdAt = Date.now();
          copy.updatedAt = Date.now();
          studies.unshift(copy);
          activeStudyId = copy.id;
          backstageOpen = false;
          saveRichStudies(studies);
          render();
          onToast('Documento duplicado.');
        } else if (a === 'del-doc') {
          backstageOpen = false; // fecha na renderização da exclusão; cancelar restaura
          if (!deleteStudyById(doc.id)) backstageOpen = true;
        }
      }));
    }

    // Importação de arquivos & Imagens
    containerEl.querySelector('#we-import-file')?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      try {
        const res = await importDocumentFile(file);
        persistNow(true);
        const imported = createStudyDoc(res.title);
        imported.html = res.html;
        studies.unshift(imported);
        activeStudyId = imported.id;
        backstageOpen = false;
        saveRichStudies(studies);
        render();
        onToast(`Arquivo "${file.name}" importado.`);
      } catch (err) {
        onToast(err?.message || 'Erro ao importar arquivo.');
      }
      ev.target.value = '';
    });

    containerEl.querySelector('#we-image-file')?.addEventListener('change', (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => engine.insertImageFromSrc(reader.result, file.name);
      reader.readAsDataURL(file);
      ev.target.value = '';
    });

    // Cabeçalho & Rodapé (clique duplo)
    containerEl.querySelectorAll('.we-hf-zone').forEach((z) => {
      z.addEventListener('dblclick', () => enterHeaderFooterEdit(z));
      z.addEventListener('blur', () => exitHeaderFooterEdit());
    });

    // Régua interativa (marcadores arrastáveis + clique para tabulação)
    const rulerH = containerEl.querySelector('#we-ruler-h');
    if (rulerH) {
      rulerH.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-ruler-drag], [data-ruler-tab-del]')) return;
        const rect = rulerH.getBoundingClientRect();
        const cm = Math.max(0.5, Number(((ev.clientX - rect.left) / 37.8).toFixed(1)));
        tabStops.push(cm);
        tabStops.sort((a, b) => a - b);
        render();
      });
      rulerH.querySelectorAll('[data-ruler-tab-del]').forEach((t) => t.addEventListener('click', (ev) => {
        ev.stopPropagation();
        tabStops.splice(Number(t.getAttribute('data-ruler-tab-del')), 1);
        render();
      }));
      rulerH.querySelectorAll('[data-ruler-drag]').forEach((mk) => {
        mk.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          const kind = mk.getAttribute('data-ruler-drag');
          const rect = rulerH.getBoundingClientRect();
          const m = doc.pageConfig.margins || { left: 2.5, right: 2.5 };
          const onMove = (me) => {
            const xCm = (me.clientX - rect.left) / 37.8;
            if (kind === 'first') {
              indentFirstCm = Math.max(-2, Math.min(6, Number((xCm - m.left - indentLeftCm).toFixed(1))));
              engine.setParagraphSpacing({ firstLineCm: indentFirstCm });
            } else if (kind === 'left') {
              indentLeftCm = Math.max(0, Math.min(6, Number((xCm - m.left).toFixed(1))));
              engine.setParagraphSpacing({ leftCm: indentLeftCm });
            } else if (kind === 'right') {
              const totalCm = rect.width / 37.8;
              indentRightCm = Math.max(0, Math.min(6, Number((totalCm - xCm - m.right).toFixed(1))));
              engine.setParagraphSpacing({ rightCm: indentRightCm });
            }
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            render();
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        });
      });
    }

    // Eventos do Editor
    if (ed) {
      ed.addEventListener('input', () => { scheduleSave(); refreshStatusBar(); });
      ed.addEventListener('mouseup', () => {
        if (!engine.applyFormatPainterIfActive()) syncChromeState();
      });
      ed.addEventListener('keyup', () => syncChromeState());
      ed.addEventListener('contextmenu', openContextMenu);

      ed.addEventListener('click', (ev) => {
        closePopovers();
        if (ev.target.tagName === 'IMG') {
          engine.selectImage(ev.target);
          activeTab = 'image-format';
          refreshRibbonOnly();
          return;
        }
        engine.selectImage(null);
        const tocLink = ev.target.closest('[data-we-toc-jump]');
        if (tocLink) {
          ev.preventDefault();
          const tid = tocLink.getAttribute('data-we-toc-jump');
          ed.querySelector(`#${CSS.escape(tid)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        const fnJump = ev.target.closest('[data-we-fn-jump]');
        if (fnJump) {
          const id = fnJump.getAttribute('data-we-fn-jump');
          containerEl.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        const cmMark = ev.target.closest('.we-comment-mark');
        if (cmMark) { rightPaneMode = 'comments'; render(); return; }
        syncChromeState();
      });

      ed.addEventListener('paste', (ev) => {
        const html = ev.clipboardData?.getData('text/html');
        if (html) {
          ev.preventDefault();
          engine.insertHtml(engine.sanitizePastedHtml(html, 'merge'));
        }
      });

      ed.addEventListener('keydown', (ev) => {
        const mod = ev.ctrlKey || ev.metaKey;
        if (mod) {
          const k = ev.key.toLowerCase();
          if (k === 'b') { ev.preventDefault(); engine.exec('bold'); return; }
          if (k === 'i') { ev.preventDefault(); engine.exec('italic'); return; }
          if (k === 'u') { ev.preventDefault(); engine.exec('underline'); return; }
          if (k === 's') { ev.preventDefault(); handleAction('save-now'); return; }
          if (k === 'p') { ev.preventDefault(); handleAction('print'); return; }
          if (k === 'k') { ev.preventDefault(); handleAction('insert-link'); return; }
          if (k === 'f' || k === 'h') { ev.preventDefault(); handleAction('open-find'); return; }
          if (k === 'l') { ev.preventDefault(); engine.exec('justifyLeft'); return; }
          if (k === 'e') { ev.preventDefault(); engine.exec('justifyCenter'); return; }
          if (k === 'r') { ev.preventDefault(); engine.exec('justifyRight'); return; }
          if (k === 'j') { ev.preventDefault(); engine.exec('justifyFull'); return; }
        }
        if (ev.key === 'Tab') {
          const cell = engine.getActiveCell();
          if (cell) {
            ev.preventDefault();
            const tbl = engine.getActiveTable();
            const all = Array.from(tbl.querySelectorAll('th, td'));
            const idx = all.indexOf(cell);
            const next = all[ev.shiftKey ? idx - 1 : idx + 1];
            if (next) {
              const r = document.createRange();
              r.selectNodeContents(next);
              const sel = window.getSelection();
              sel.removeAllRanges();
              sel.addRange(r);
            }
            return;
          }
          ev.preventDefault();
          engine.exec(ev.shiftKey ? 'outdent' : 'indent');
          return;
        }
        if (ev.key === 'Enter' && !ev.shiftKey) {
          const blk = engine.getActiveBlock();
          if (blk && /^H[1-4]$/.test(blk.tagName)) {
            window.setTimeout(() => {
              const cur = engine.getActiveBlock();
              if (cur && /^H[1-4]$/.test(cur.tagName)) engine.exec('formatBlock', 'p');
            }, 0);
          }
        }
        if (engine.isTrackChanges() && !mod && ev.key.length === 1) {
          ev.preventDefault();
          engine.insertHtml(`<ins class="we-tc-ins">${escapeHtml(ev.key)}</ins>`);
        } else if (engine.isTrackChanges() && (ev.key === 'Backspace' || ev.key === 'Delete')) {
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed) {
            ev.preventDefault();
            engine.wrapSelectionSpan({}, 'del', 'we-tc-del');
          }
        }
      });
    }

    // Voltar das notas de rodapé para o texto
    containerEl.querySelectorAll('[data-we-fn-back]').forEach((a) => a.addEventListener('click', () => {
      const refId = a.getAttribute('data-we-fn-back');
      getEditorEl()?.querySelector(`#${CSS.escape(refId)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }

  const onGlobalKeyDown = (ev) => {
    if (destroyed) return;
    if (ev.key === 'Escape') {
      closePopovers();
      engine.cancelFormatPainter();
      if (backstageOpen) { backstageOpen = false; render(); return; }
      if (fileMenuOpen) { fileMenuOpen = false; ribbonSubmenuOpen = false; refreshRibbonOnly(); return; }
      if (leftPaneOpen) { leftPaneOpen = false; render(); return; }
      if (rightPaneMode) { rightPaneMode = ''; render(); return; }
    }
  };

  const onGlobalClick = (ev) => {
    if (destroyed) return;
    if (fileMenuOpen && !ev.target.closest('.we-file-menu, [data-we-act="open-file-menu"]')) {
      fileMenuOpen = false;
      ribbonSubmenuOpen = false;
      refreshRibbonOnly();
    }
    if (activePopoverEl && !activePopoverEl.contains(ev.target) && !ev.target.closest('[data-we-act]')) {
      closePopovers();
    }
    if (activeCtxMenuEl && activeCtxMenuEl.classList.contains('is-open') && !activeCtxMenuEl.contains(ev.target)) {
      activeCtxMenuEl.classList.remove('is-open');
    }
  };

  window.addEventListener('keydown', onGlobalKeyDown, true);
  document.addEventListener('click', onGlobalClick);

  render();

  return {
    refresh: () => {
      persistNow(false);
      loadRichStudiesMerged().then((fullList) => {
        if (destroyed || !fullList.length) return;
        studies = fullList;
        if (!studies.some((s) => s.id === activeStudyId)) activeStudyId = studies[0].id;
        render();
      }).catch(() => { studies = loadAndMergeRichStudies(); render(); });
    },
    createNewStudy() {
      if (createBlankStudy()) leftPaneOpen = false;
      render();
    },
    toggleStudiesList() {
      persistNow(false);
      leftPaneTab = 'studies';
      leftPaneOpen = !leftPaneOpen;
      render();
    },
    printOrPdf() { persistNow(false); const a = getActiveDoc(); if (a) printOrExportPdf(a, { onToast }); },
    getTopbarInfo() {
      const cur = getActiveDoc();
      return { studyTitle: (cur && cur.title) || 'Editor de Texto', totalStudies: studies.length };
    },
    destroy() {
      destroyed = true;
      offSaveError();
      closePopovers();
      window.removeEventListener('keydown', onGlobalKeyDown, true);
      document.removeEventListener('click', onGlobalClick);
      if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; }
      persistNow(false);
      containerEl.innerHTML = '';
    }
  };
}
