/**
 * Aplicação "Estudo" dentro da Exegese — Editor de Texto Estilo Word (v2.1).
 * - Organização em Faixa de Opções (Ribbon) com 6 abas:
 *   Arquivo | Página Inicial | Inserir | Layout | Revisão | Exibir
 * - Barra de Acesso Rápido no topo (Lista ☰, Desfazer, Refazer, PDF/Imprimir).
 * - Painel lateral de estudos fecha automaticamente ao clicar fora dele, no fundo ou em Escape.
 * - Régua horizontal graduada acima da folha A4, controle de margens e orientação.
 * - Integração direta com Bíblia, Comentários e Dicionários + importação dos estudos
 *   criados pelo leitor bíblico (`verse-user-data.js`).
 */

import { READER_FONTS } from '../core/store.js';
import { listStudies } from '../formats/verse-user-data.js';
import { openResourceInsertDialog } from './exegesis-resource-insert-dialog.js';
import {
  openVoiceDictationDialog,
  openVisionOcrScannerDialog,
  openYouTubeStudyVideosDialog
} from './google-cloud-tools-ui.js';
import {
  STUDY_TEMPLATES,
  escapeHtml,
  stripHtmlToPlain,
  ensureStudyEditorStyles,
  buildAutoTocHtml,
  exportStudyToWordDoc,
  exportStudyToHtml,
  exportStudyToMarkdown,
  printOrSaveStudyAsPdf
} from './exegesis-study-export.js';

const RICH_STUDIES_KEY = 'estudo_biblico_exegesis_studies_rich_v1';

const FONT_SIZES_PX = [10, 12, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48];
const LINE_HEIGHTS = [1.15, 1.35, 1.5, 1.68, 1.85, 2.0];
const ZOOM_LEVELS = [0.75, 0.85, 1.0, 1.15, 1.3];

const RIBBON_TABS = Object.freeze([
  { id: 'file', label: 'Arquivo' },
  { id: 'home', label: 'Página Inicial' },
  { id: 'insert', label: 'Inserir' },
  { id: 'layout', label: 'Layout' },
  { id: 'review', label: 'Revisão' },
  { id: 'view', label: 'Exibir' }
]);

const MARGIN_PRESETS = Object.freeze({
  normal: { label: 'Normal', pad: '46px 52px 56px' },
  narrow: { label: 'Estreita', pad: '24px 26px 34px' },
  wide: { label: 'Larga', pad: '56px 78px 64px' }
});

function ensureWordRibbonStyles() {
  ensureStudyEditorStyles();
  if (typeof document === 'undefined') return;
  let st = document.getElementById('exg-word-ribbon-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'exg-word-ribbon-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .ese-shell {
      position: relative;
    }
    .ese-sidebar-backdrop {
      position: absolute;
      inset: 0;
      z-index: 22;
      background: rgba(12, 16, 22, 0.34);
    }
    .ese-sidebar-backdrop.is-hidden {
      display: none !important;
    }
    .ese-shell > .ese-sidebar {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      z-index: 25;
      width: min(300px, 84vw);
      max-width: 84vw;
      box-shadow: 10px 0 32px rgba(0, 0, 0, 0.28);
    }
    .ese-shell > .ese-sidebar.is-hidden {
      display: none !important;
    }
    .ese-word-tabs-bar {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px 0;
      background: var(--bg-app);
      border-bottom: 1px solid var(--border);
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      flex-shrink: 0;
    }
    .ese-qat {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding-right: 6px;
      margin-right: 4px;
      border-right: 1px solid var(--border);
      flex-shrink: 0;
    }
    .ese-qat-btn {
      min-width: 28px;
      height: 28px;
      padding: 0 7px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .ese-qat-btn.is-active,
    .ese-qat-btn:active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .ese-rtab {
      min-height: 31px;
      padding: 0 11px;
      border: 1px solid transparent;
      border-bottom: 0;
      border-radius: 7px 7px 0 0;
      background: transparent;
      color: var(--text-muted);
      font-family: inherit;
      font-size: 12.2px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ese-rtab.is-active {
      background: var(--bg-surface);
      color: var(--accent);
      border-color: var(--border);
      position: relative;
      top: 1px;
    }
    .ese-rtab--file {
      background: var(--accent);
      color: var(--accent-text, #ffffff);
      border-radius: 7px 7px 0 0;
      margin-right: 2px;
    }
    .ese-rtab--file.is-active {
      background: var(--accent);
      color: var(--accent-text, #ffffff);
      border-color: var(--accent);
    }
    .ese-ribbon-panel {
      display: flex;
      align-items: stretch;
      gap: 0;
      padding: 6px 8px;
      background: var(--bg-surface);
      border-bottom: 1px solid var(--border);
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      flex-shrink: 0;
    }
    .ese-rgroup {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 4px;
      padding: 0 9px;
      border-right: 1px solid var(--border);
      flex-shrink: 0;
    }
    .ese-rgroup:first-child { padding-left: 2px; }
    .ese-rgroup:last-child { border-right: 0; padding-right: 2px; }
    .ese-rgroup-body {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: nowrap;
    }
    .ese-rgroup-lbl {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      text-align: center;
      user-select: none;
    }
    .ese-ruler {
      margin: 0 auto 8px;
      width: 100%;
      max-width: 794px;
      height: 20px;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      padding: 0 14px;
      box-sizing: border-box;
      font-size: 9.5px;
      font-weight: 700;
      color: var(--text-muted);
      user-select: none;
    }
    .ese-ruler.is-landscape {
      max-width: 1060px;
    }
    .ese-page.is-a4.is-landscape {
      max-width: 1060px;
      min-height: 760px;
    }
  `;
}

function genStudyId() {
  return `stdoc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function loadRichStudies() {
  try {
    const raw = window.localStorage.getItem(RICH_STUDIES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function saveRichStudies(list) {
  try {
    window.localStorage.setItem(RICH_STUDIES_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (err) { /* noop */ }
}

function convertStructuredStudyToHtml(s) {
  const parts = [];
  if (s.description) parts.push(`<p><em>${escapeHtml(s.description)}</em></p>`);
  const sections = Array.isArray(s.sections) ? s.sections : [];
  for (const sec of sections) {
    parts.push(`<h2>${escapeHtml(sec.title || 'Seção')}</h2>`);
    const items = Array.isArray(sec.items) ? sec.items : [];
    if (!items.length) {
      parts.push('<p><br></p>');
      continue;
    }
    for (const it of items) {
      const hdr = [it.refLabel, it.bibleLabel ? `(${it.bibleLabel})` : ''].filter(Boolean).join(' ');
      parts.push(
        '<blockquote>' +
          (hdr ? `<div><strong>${escapeHtml(hdr)}</strong></div>` : '') +
          (it.text ? `<div>${escapeHtml(it.text)}</div>` : '') +
          (it.comment ? `<div style="margin-top:4px;font-style:italic;">${escapeHtml(it.comment)}</div>` : '') +
        '</blockquote>'
      );
    }
  }
  return parts.join('') || '<p><br></p>';
}

function formatDateShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  } catch (err) {
    return '';
  }
}

export function mountExegesisStudyEditor({
  containerEl,
  state = {},
  onStateChange = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) return { refresh() {}, destroy() {}, getTopbarInfo: () => ({}) };
  ensureWordRibbonStyles();

  let destroyed = false;
  let studies = [];
  let activeStudyId = String(state.activeStudyId || '');
  let activeRibbonTab = 'home'; // 'file' | 'home' | 'insert' | 'layout' | 'review' | 'view'
  let searchQuery = '';
  let sidebarOpen = false;
  let pageModeA4 = true;
  let orientation = 'portrait'; // 'portrait' | 'landscape'
  let marginPreset = 'normal';  // 'normal' | 'narrow' | 'wide'
  let showRuler = true;
  let spellcheckOn = true;
  let zoomIdx = 2; // 1.0
  let findBarOpen = false;
  let saveTimer = null;
  let savedRange = null;

  function loadAndMergeStudies() {
    const rich = loadRichStudies();
    const byId = new Map();
    for (const r of rich) {
      if (r && r.id) byId.set(r.id, { ...r });
    }

    const readerStudies = listStudies();
    for (const rs of readerStudies) {
      if (!rs || !rs.id) continue;
      if (!byId.has(rs.id)) {
        byId.set(rs.id, {
          id: rs.id,
          title: rs.title || 'Estudo Bíblico',
          subtitle: rs.description || '',
          author: '',
          tags: [],
          html: convertStructuredStudyToHtml(rs),
          fontFamily: 'serif',
          fontSize: 16,
          lineHeight: 1.68,
          pinned: false,
          createdAt: rs.createdAt || Date.now(),
          updatedAt: rs.updatedAt || Date.now()
        });
      }
    }

    studies = Array.from(byId.values()).sort((a, b) => {
      const pDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pDiff !== 0) return pDiff;
      return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    });

    if (!studies.length) {
      studies.push(createStudyDoc('Novo Estudo Bíblico', 'exegetical'));
      saveRichStudies(studies);
    }

    if (!activeStudyId || !studies.some((s) => s.id === activeStudyId)) {
      activeStudyId = studies[0].id;
    }
  }

  function createStudyDoc(title = 'Novo Estudo Bíblico', templateId = 'blank') {
    const tpl = STUDY_TEMPLATES.find((t) => t.id === templateId) || STUDY_TEMPLATES[0];
    const now = Date.now();
    return {
      id: genStudyId(),
      title,
      subtitle: '',
      author: '',
      tags: [],
      html: tpl.html,
      fontFamily: 'serif',
      fontSize: 16,
      lineHeight: 1.68,
      pinned: false,
      createdAt: now,
      updatedAt: now
    };
  }

  function getActiveStudy() {
    return studies.find((s) => s.id === activeStudyId) || studies[0] || null;
  }

  function persistNow(statusEl = null) {
    const cur = getActiveStudy();
    if (!cur) return;
    cur.updatedAt = Date.now();
    saveRichStudies(studies);
    if (statusEl) statusEl.textContent = 'Salvo automaticamente';
    onStateChange({ activeStudyId: cur.id, activeStudyTitle: cur.title });
  }

  function scheduleSave(statusEl) {
    if (statusEl) statusEl.textContent = 'Salvando...';
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      persistNow(statusEl);
      renderSidebarListOnly();
    }, 450);
  }

  function closeSidebar() {
    if (!sidebarOpen || destroyed) return;
    persistNow();
    sidebarOpen = false;
    render();
  }

  function captureRange(editorEl) {
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount > 0 && editorEl && editorEl.contains(sel.anchorNode)) {
      savedRange = sel.getRangeAt(0).cloneRange();
    }
  }

  function restoreRange(editorEl) {
    if (!editorEl) return;
    editorEl.focus();
    const sel = window.getSelection && window.getSelection();
    if (sel && savedRange && editorEl.contains(savedRange.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
  }

  function insertHtml(editorEl, html) {
    if (!editorEl || !html) return;
    restoreRange(editorEl);
    try { document.execCommand('insertHTML', false, html); }
    catch (err) { editorEl.insertAdjacentHTML('beforeend', html); }
    captureRange(editorEl);
  }

  function execCmd(editorEl, cmd, value = null) {
    if (!editorEl || !cmd) return;
    restoreRange(editorEl);
    try { document.execCommand(cmd, false, value); }
    catch (err) { /* noop */ }
    captureRange(editorEl);
  }

  function applyInlineFontSizePx(editorEl, px) {
    if (!editorEl) return;
    restoreRange(editorEl);
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed) {
      editorEl.style.fontSize = `${px}px`;
      return;
    }
    try {
      document.execCommand('fontSize', false, '7');
      editorEl.querySelectorAll('font[size="7"]').forEach((f) => {
        const sp = document.createElement('span');
        sp.style.fontSize = `${px}px`;
        sp.innerHTML = f.innerHTML;
        f.replaceWith(sp);
      });
    } catch (err) { /* noop */ }
  }

  function updateStats(editorEl, statsEl) {
    if (!editorEl || !statsEl) return;
    const plain = stripHtmlToPlain(editorEl.innerHTML);
    const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
    const paragraphs = plain ? plain.split(/\n+/).filter((l) => l.trim()).length : 0;
    const speakMins = Math.max(1, Math.round(words / 130));
    statsEl.textContent = `${words} palavras • ${plain.length} car. • ${paragraphs} parág. • ~${speakMins} min`;
  }

  function buildSidebarListHtml() {
    const q = searchQuery.trim().toLowerCase();
    const filtered = studies.filter((s) => {
      if (!q) return true;
      const hay = `${s.title || ''} ${s.subtitle || ''} ${stripHtmlToPlain(s.html)}`.toLowerCase();
      return hay.includes(q);
    });
    if (!filtered.length) {
      return '<div style="padding:14px;font-size:12.4px;color:var(--text-muted);text-align:center;">Nenhum estudo encontrado.</div>';
    }
    return filtered.map((s) => {
      const isAct = s.id === activeStudyId;
      const words = stripHtmlToPlain(s.html).split(/\s+/).filter(Boolean).length;
      return `
        <button type="button" class="ese-doc-card${isAct ? ' is-active' : ''}" data-ese-pick="${escapeHtml(s.id)}">
          <div class="ese-doc-title">${s.pinned ? '' : ''}${escapeHtml(s.title || 'Sem título')}</div>
          <div class="ese-doc-meta">
            <span>${words} pal.</span>
            <span>${escapeHtml(formatDateShort(s.updatedAt))}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  function renderSidebarListOnly() {
    const el = containerEl.querySelector('#ese-list');
    if (el) el.innerHTML = buildSidebarListHtml();
  }

  function applyPageCanvasTypography(editorEl, study) {
    if (!editorEl || !study) return;
    const fObj = READER_FONTS.find((f) => f.id === study.fontFamily) || READER_FONTS[0];
    editorEl.style.fontFamily = fObj.css;
    editorEl.style.fontSize = `${Number(study.fontSize) || 16}px`;
    editorEl.style.lineHeight = String(Number(study.lineHeight) || 1.68);
  }

  function buildRibbonPanelHtml(cur) {
    const curZoom = ZOOM_LEVELS[zoomIdx] || 1.0;

    if (activeRibbonTab === 'file') {
      return `
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <select class="ese-select" id="ese-file-tpl">
              ${STUDY_TEMPLATES.map((t) => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join('')}
            </select>
            <button type="button" class="ese-btn is-primary" id="ese-file-new">+ Novo</button>
            <button type="button" class="ese-btn" id="ese-dup-doc">Duplicar</button>
            <button type="button" class="ese-btn" id="ese-pin-doc">${cur.pinned ? 'Fixado' : 'Fixar'}</button>
          </div>
          <div class="ese-rgroup-lbl">Documento</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn is-primary" id="ese-save-pdf">Salvar PDF</button>
            <button type="button" class="ese-btn is-primary" id="ese-print-btn">Imprimir</button>
            <button type="button" class="ese-btn" id="ese-exp-doc">Word (.doc)</button>
            <button type="button" class="ese-btn" id="ese-exp-html">HTML</button>
            <button type="button" class="ese-btn" id="ese-exp-md">Markdown</button>
          </div>
          <div class="ese-rgroup-lbl">Exportar &amp; Imprimir</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn" id="ese-del-doc" style="color:#c62828;">Excluir Estudo</button>
          </div>
          <div class="ese-rgroup-lbl">Gerenciar</div>
        </div>
      `;
    }

    if (activeRibbonTab === 'insert') {
      return `
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn is-primary" id="ese-ins-bible-res">+ Bíblia / Com. / Dic.</button>
            <button type="button" class="ese-btn" id="ese-ins-voice" title="Ditar texto por voz ou transcrever áudio (Google Cloud Speech-to-Text)">Ditar</button>
            <button type="button" class="ese-btn" id="ese-ins-ocr" title="Extrair texto de foto de livro ou caderno (Google Cloud Vision OCR)">OCR Foto</button>
            <button type="button" class="ese-btn" id="ese-ins-youtube" title="Pesquisar e anexar vídeo de estudo no YouTube">Vídeos</button>
          </div>
          <div class="ese-rgroup-lbl">Recursos &amp; Google Cloud</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn" id="ese-ins-table">Tabela</button>
            <button type="button" class="ese-btn" id="ese-tbl-row">+Linha</button>
            <button type="button" class="ese-btn" id="ese-tbl-col">+Coluna</button>
          </div>
          <div class="ese-rgroup-lbl">Tabelas</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn" id="ese-ins-img">Imagem</button>
            <input type="file" id="ese-img-file" accept="image/*" style="display:none;" />
            <button type="button" class="ese-btn" id="ese-ins-callout">Caixa Destaque</button>
            <button type="button" class="ese-btn" id="ese-ins-link">Link</button>
          </div>
          <div class="ese-rgroup-lbl">Ilustrações &amp; Links</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn" id="ese-ins-toc">Sumário</button>
            <button type="button" class="ese-btn" data-ese-cmd="insertHorizontalRule">Linha</button>
            <button type="button" class="ese-btn" id="ese-ins-pgbreak">Quebra Pág.</button>
            <button type="button" class="ese-btn" id="ese-ins-date">Data</button>
          </div>
          <div class="ese-rgroup-lbl">Páginas &amp; Texto</div>
        </div>
      `;
    }

    if (activeRibbonTab === 'layout') {
      return `
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn${pageModeA4 ? ' is-active' : ''}" id="ese-toggle-a4">${pageModeA4 ? 'Folha A4' : 'Modo Fluido'}</button>
            <button type="button" class="ese-btn${orientation === 'portrait' ? ' is-active' : ''}" data-ese-orient="portrait">Retrato</button>
            <button type="button" class="ese-btn${orientation === 'landscape' ? ' is-active' : ''}" data-ese-orient="landscape">Paisagem</button>
          </div>
          <div class="ese-rgroup-lbl">Configurar Página</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            ${Object.entries(MARGIN_PRESETS).map(([mid, mObj]) => `
              <button type="button" class="ese-btn${marginPreset === mid ? ' is-active' : ''}" data-ese-margin="${mid}">${escapeHtml(mObj.label)}</button>
            `).join('')}
          </div>
          <div class="ese-rgroup-lbl">Margens</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <select class="ese-select" id="ese-line-h" title="Espaçamento entre linhas">
              ${LINE_HEIGHTS.map((lh) => `<option value="${lh}"${Number(cur.lineHeight) === lh ? ' selected' : ''}>Entrelinha ${lh}</option>`).join('')}
            </select>
            <button type="button" class="ese-btn" data-ese-cmd="outdent">&laquo; Recuo</button>
            <button type="button" class="ese-btn" data-ese-cmd="indent">Recuo &raquo;</button>
          </div>
          <div class="ese-rgroup-lbl">Parágrafo</div>
        </div>
      `;
    }

    if (activeRibbonTab === 'review') {
      return `
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn${findBarOpen ? ' is-active' : ''}" id="ese-toggle-find">Localizar e Substituir</button>
          </div>
          <div class="ese-rgroup-lbl">Edição</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn${spellcheckOn ? ' is-active' : ''}" id="ese-toggle-spell">Ortografia: ${spellcheckOn ? 'ON' : 'OFF'}</button>
            <button type="button" class="ese-btn" id="ese-word-count-btn">Contar Palavras</button>
          </div>
          <div class="ese-rgroup-lbl">Revisão de Texto</div>
        </div>
      `;
    }

    if (activeRibbonTab === 'view') {
      return `
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn${sidebarOpen ? ' is-active' : ''}" id="ese-toggle-side">${sidebarOpen ? 'Ocultar Painel' : `Meus Estudos (${studies.length})`}</button>
            <button type="button" class="ese-btn${showRuler ? ' is-active' : ''}" id="ese-toggle-ruler">Régua</button>
          </div>
          <div class="ese-rgroup-lbl">Mostrar</div>
        </div>
        <div class="ese-rgroup">
          <div class="ese-rgroup-body">
            <button type="button" class="ese-btn" id="ese-zoom-out">&minus;</button>
            <button type="button" class="ese-btn is-active" id="ese-zoom-reset">${Math.round(curZoom * 100)}%</button>
            <button type="button" class="ese-btn" id="ese-zoom-in">+</button>
          </div>
          <div class="ese-rgroup-lbl">Zoom</div>
        </div>
      `;
    }

    return `
      <div class="ese-rgroup">
        <div class="ese-rgroup-body">
          <button type="button" class="ese-btn" data-ese-cmd="cut" title="Recortar">Recortar</button>
          <button type="button" class="ese-btn" data-ese-cmd="copy" title="Copiar">Copiar</button>
          <button type="button" class="ese-btn" data-ese-cmd="removeFormat" title="Limpar formatação">Limpar</button>
        </div>
        <div class="ese-rgroup-lbl">Área de Transf.</div>
      </div>

      <div class="ese-rgroup">
        <div class="ese-rgroup-body">
          <select class="ese-select" id="ese-font-fam" title="Fonte" style="max-width:130px;">
            ${READER_FONTS.map((f) => `<option value="${f.id}"${cur.fontFamily === f.id ? ' selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
          </select>
          <select class="ese-select" id="ese-font-sz" title="Tamanho">
            ${FONT_SIZES_PX.map((sz) => `<option value="${sz}"${Number(cur.fontSize) === sz ? ' selected' : ''}>${sz}</option>`).join('')}
          </select>
          <button type="button" class="ese-btn" data-ese-cmd="bold" title="Negrito"><strong>N</strong></button>
          <button type="button" class="ese-btn" data-ese-cmd="italic" title="Itálico"><em>I</em></button>
          <button type="button" class="ese-btn" data-ese-cmd="underline" title="Sublinhado"><u>S</u></button>
          <button type="button" class="ese-btn" data-ese-cmd="strikeThrough" title="Tachado"><s>abc</s></button>
          <button type="button" class="ese-btn" data-ese-cmd="superscript" title="Sobrescrito">x<sup>2</sup></button>
          <button type="button" class="ese-btn" data-ese-cmd="subscript" title="Subscrito">x<sub>2</sub></button>
          <label class="ese-color-wrap" title="Cor da Fonte"><span>A</span><input type="color" id="ese-fore-color" value="#1f2328" /></label>
          <label class="ese-color-wrap" title="Cor de Realce"><span>Realce</span><input type="color" id="ese-back-color" value="#fef08a" /></label>
        </div>
        <div class="ese-rgroup-lbl">Fonte</div>
      </div>

      <div class="ese-rgroup">
        <div class="ese-rgroup-body">
          <button type="button" class="ese-btn" data-ese-cmd="insertUnorderedList" title="Marcadores">&bull;</button>
          <button type="button" class="ese-btn" data-ese-cmd="insertOrderedList" title="Numeração">1.</button>
          <button type="button" class="ese-btn" id="ese-ins-check" title="Checklist">&#9744;</button>
          <button type="button" class="ese-btn" data-ese-cmd="justifyLeft" title="Esquerda">&#8676;</button>
          <button type="button" class="ese-btn" data-ese-cmd="justifyCenter" title="Centralizar">&#8596;</button>
          <button type="button" class="ese-btn" data-ese-cmd="justifyRight" title="Direita">&#8677;</button>
          <button type="button" class="ese-btn" data-ese-cmd="justifyFull" title="Justificar">&#8801;</button>
        </div>
        <div class="ese-rgroup-lbl">Parágrafo</div>
      </div>

      <div class="ese-rgroup">
        <div class="ese-rgroup-body">
          <select class="ese-select" id="ese-block-fmt" title="Estilo de parágrafo">
            <option value="P">Normal</option>
            <option value="H1">Título 1</option>
            <option value="H2">Título 2</option>
            <option value="H3">Título 3</option>
            <option value="BLOCKQUOTE">Citação</option>
            <option value="PRE">Código</option>
          </select>
        </div>
        <div class="ese-rgroup-lbl">Estilos</div>
      </div>
    `;
  }

function render() {
    if (destroyed) return;
    const cur = getActiveStudy();
    if (!cur) return;

    const curZoom = ZOOM_LEVELS[zoomIdx] || 1.0;
    const marginStyle = pageModeA4 && MARGIN_PRESETS[marginPreset]
      ? `padding:${MARGIN_PRESETS[marginPreset].pad};`
      : '';

    const rulerMarks = orientation === 'landscape'
      ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]
      : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];

    containerEl.innerHTML = `
      <div class="ese-shell">
        <div class="ese-sidebar-backdrop${sidebarOpen ? '' : ' is-hidden'}" id="ese-sidebar-backdrop" data-bref-skip="1"></div>

        <aside class="ese-sidebar${sidebarOpen ? '' : ' is-hidden'}" id="ese-sidebar" data-bref-skip="1">
          <div class="ese-side-head">
            <div class="ese-side-row">
              <input type="search" class="ese-input" id="ese-search" style="flex:1;min-width:0;" value="${escapeHtml(searchQuery)}" placeholder="Buscar estudos..." autocomplete="off" />
              <button type="button" class="ese-btn" id="ese-side-close" title="Fechar lista de estudos" aria-label="Fechar lista de estudos">&times;</button>
            </div>
            <div class="ese-side-row">
              <select class="ese-select" id="ese-new-tpl" style="flex:1;min-width:0;" aria-label="Modelo para novo estudo">
                ${STUDY_TEMPLATES.map((t) => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join('')}
              </select>
              <button type="button" class="ese-btn is-primary" id="ese-new-btn">+ Novo</button>
            </div>
          </div>
          <div class="ese-list" id="ese-list">${buildSidebarListHtml()}</div>
        </aside>

        <section class="ese-main">
          <div class="ese-word-tabs-bar" data-bref-skip="1" data-ai-no-translate="1">
            <div class="ese-qat">
              <button type="button" class="ese-qat-btn${sidebarOpen ? ' is-active' : ''}" id="ese-qat-list" title="Mostrar/ocultar lista de estudos" aria-expanded="${sidebarOpen ? 'true' : 'false'}">&#9776;</button>
              <button type="button" class="ese-qat-btn" data-ese-cmd="undo" title="Desfazer">&#8630;</button>
              <button type="button" class="ese-qat-btn" data-ese-cmd="redo" title="Refazer">&#8631;</button>
              <button type="button" class="ese-qat-btn" id="ese-qat-pdf" title="Salvar em PDF / Imprimir">PDF</button>
            </div>
            ${RIBBON_TABS.map((t) => `
              <button
                type="button"
                class="ese-rtab${t.id === 'file' ? ' ese-rtab--file' : ''}${activeRibbonTab === t.id ? ' is-active' : ''}"
                data-ese-rtab="${t.id}"
              >${escapeHtml(t.label)}</button>
            `).join('')}
          </div>

          <div class="ese-ribbon-panel" id="ese-ribbon-panel" data-bref-skip="1" data-ai-no-translate="1">
            ${buildRibbonPanelHtml(cur)}
          </div>

          <div class="ese-findbar${findBarOpen ? '' : ' hidden'}" id="ese-findbar" data-bref-skip="1">
            <input type="search" class="ese-input" id="ese-find-q" placeholder="Localizar no estudo..." style="flex:1 1 150px;" />
            <input type="text" class="ese-input" id="ese-repl-q" placeholder="Substituir por..." style="flex:1 1 150px;" />
            <button type="button" class="ese-btn" id="ese-find-go">Localizar</button>
            <button type="button" class="ese-btn" id="ese-repl-one">Substituir 1</button>
            <button type="button" class="ese-btn is-primary" id="ese-repl-all">Substituir tudo</button>
            <button type="button" class="ese-btn" id="ese-find-close">&times;</button>
          </div>

          <div class="ese-workspace" id="ese-workspace">
            ${showRuler && pageModeA4 ? `
              <div class="ese-ruler${orientation === 'landscape' ? ' is-landscape' : ''}" aria-hidden="true">
                ${rulerMarks.map((cm) => `<span>${cm}</span>`).join('')}
              </div>
            ` : ''}
            <div class="ese-page${pageModeA4 ? ' is-a4' : ''}${orientation === 'landscape' ? ' is-landscape' : ''}" id="ese-page" style="transform:scale(${curZoom});${marginStyle}">
              <div class="ese-doc-header">
                <input type="text" class="ese-doc-title-inp" id="ese-doc-title" value="${escapeHtml(cur.title || '')}" placeholder="Título do estudo..." />
                <div class="ese-doc-meta-row">
                  <input type="text" class="ese-doc-sub-inp" id="ese-doc-sub" value="${escapeHtml(cur.subtitle || '')}" placeholder="Subtítulo ou passagem principal..." />
                  <input type="text" class="ese-doc-sub-inp" id="ese-doc-author" value="${escapeHtml(cur.author || '')}" placeholder="Autor / Pregador..." style="max-width:210px;" />
                </div>
              </div>
              <div class="ese-canvas" id="ese-canvas" contenteditable="true" spellcheck="${spellcheckOn ? 'true' : 'false'}">${cur.html || '<p><br></p>'}</div>
            </div>
          </div>

          <div class="ese-status">
            <span id="ese-save-status">Salvo • ${pageModeA4 ? (orientation === 'landscape' ? 'A4 Paisagem' : 'A4 Retrato') : 'Fluido'}</span>
            <span id="ese-stats"></span>
          </div>
        </section>
      </div>
    `;

    bindEditorEvents(cur);
  }

  function bindEditorEvents(cur) {
    const titleInp = containerEl.querySelector('#ese-doc-title');
    const subInp = containerEl.querySelector('#ese-doc-sub');
    const authorInp = containerEl.querySelector('#ese-doc-author');
    const editorEl = containerEl.querySelector('#ese-canvas');
    const statusEl = containerEl.querySelector('#ese-save-status');
    const statsEl = containerEl.querySelector('#ese-stats');

    applyPageCanvasTypography(editorEl, cur);
    updateStats(editorEl, statsEl);

    const syncFromDom = () => {
      const active = getActiveStudy();
      if (!active || !editorEl) return;
      active.title = (titleInp ? titleInp.value : active.title) || 'Sem título';
      active.subtitle = subInp ? subInp.value : '';
      active.author = authorInp ? authorInp.value : '';
      active.html = editorEl.innerHTML;
      updateStats(editorEl, statsEl);
      scheduleSave(statusEl);
    };

    titleInp?.addEventListener('input', syncFromDom);
    subInp?.addEventListener('input', syncFromDom);
    authorInp?.addEventListener('input', syncFromDom);
    editorEl?.addEventListener('input', syncFromDom);
    editorEl?.addEventListener('keyup', () => captureRange(editorEl));
    editorEl?.addEventListener('mouseup', () => captureRange(editorEl));
    editorEl?.addEventListener('touchend', () => captureRange(editorEl));

    // Fechar painel lateral ao clicar no fundo ou no botão ×
    containerEl.querySelector('#ese-sidebar-backdrop')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeSidebar();
    });
    containerEl.querySelector('#ese-side-close')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeSidebar();
    });

    // Abas da Faixa de Opções estilo Word
    containerEl.querySelectorAll('[data-ese-rtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-ese-rtab') || 'home';
        if (next === activeRibbonTab) return;
        persistNow();
        activeRibbonTab = next;
        render();
      });
    });

    // Barra de Acesso Rápido
    containerEl.querySelector('#ese-qat-list')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      persistNow();
      sidebarOpen = !sidebarOpen;
      render();
    });
    containerEl.querySelector('#ese-qat-pdf')?.addEventListener('click', () => {
      persistNow();
      const active = getActiveStudy();
      if (active) printOrSaveStudyAsPdf(active, { onToast });
    });

    // Barra lateral
    containerEl.querySelector('#ese-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      renderSidebarListOnly();
    });
    const createNewFromTemplate = (tplSelectId) => {
      persistNow();
      const tplId = containerEl.querySelector(tplSelectId)?.value || 'blank';
      const fresh = createStudyDoc('Novo Estudo Bíblico', tplId);
      studies.unshift(fresh);
      activeStudyId = fresh.id;
      saveRichStudies(studies);
      sidebarOpen = false;
      activeRibbonTab = 'home';
      render();
      containerEl.querySelector('#ese-doc-title')?.focus();
    };
    containerEl.querySelector('#ese-new-btn')?.addEventListener('click', () => createNewFromTemplate('#ese-new-tpl'));
    containerEl.querySelector('#ese-file-new')?.addEventListener('click', () => createNewFromTemplate('#ese-file-tpl'));

    containerEl.querySelector('#ese-list')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-ese-pick]');
      if (!btn) return;
      persistNow();
      activeStudyId = btn.getAttribute('data-ese-pick') || activeStudyId;
      sidebarOpen = false;
      render();
    });

    // Comandos execCommand
    containerEl.querySelectorAll('[data-ese-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => ev.preventDefault());
      btn.addEventListener('click', () => {
        execCmd(editorEl, btn.getAttribute('data-ese-cmd'));
        syncFromDom();
      });
    });

    // Aba Página Inicial
    containerEl.querySelector('#ese-block-fmt')?.addEventListener('change', (ev) => {
      execCmd(editorEl, 'formatBlock', `<${ev.target.value || 'P'}>`);
      syncFromDom();
    });
    containerEl.querySelector('#ese-font-fam')?.addEventListener('change', (ev) => {
      const active = getActiveStudy();
      if (!active) return;
      active.fontFamily = ev.target.value || 'serif';
      applyPageCanvasTypography(editorEl, active);
      syncFromDom();
    });
    containerEl.querySelector('#ese-font-sz')?.addEventListener('change', (ev) => {
      const px = Number(ev.target.value) || 16;
      const active = getActiveStudy();
      if (active) active.fontSize = px;
      applyInlineFontSizePx(editorEl, px);
      syncFromDom();
    });
    containerEl.querySelector('#ese-fore-color')?.addEventListener('input', (ev) => { execCmd(editorEl, 'foreColor', ev.target.value); syncFromDom(); });
    containerEl.querySelector('#ese-back-color')?.addEventListener('input', (ev) => { execCmd(editorEl, 'hiliteColor', ev.target.value); syncFromDom(); });
    containerEl.querySelector('#ese-ins-check')?.addEventListener('click', () => {
      insertHtml(editorEl, '<div><input type="checkbox" /> <span>Item</span></div>');
      syncFromDom();
    });

    // Aba Inserir
    containerEl.querySelector('#ese-ins-bible-res')?.addEventListener('click', () => {
      captureRange(editorEl);
      openResourceInsertDialog({
        initialKind: 'bible',
        initialLocation: { book: state.book || 1, chapter: state.chapter || 1, verse: state.verse || 1 },
        onInsert: (payload) => {
          if (!payload || !payload.htmlBlock) return;
          insertHtml(editorEl, payload.htmlBlock);
          syncFromDom();
          onToast(`${payload.title} inserido no estudo.`);
        }
      });
    });

    containerEl.querySelector('#ese-ins-voice')?.addEventListener('click', () => {
      captureRange(editorEl);
      openVoiceDictationDialog({
        title: 'Ditar no Estudo (Voz → Texto)',
        insertLabel: 'Inserir no estudo',
        onInsertText: (txt) => {
          insertHtml(editorEl, `<p>${escapeHtml(txt)}</p>`);
          syncFromDom();
          onToast('Texto ditado inserido no estudo.');
        }
      });
    });

    containerEl.querySelector('#ese-ins-ocr')?.addEventListener('click', () => {
      captureRange(editorEl);
      openVisionOcrScannerDialog({
        title: 'Digitalizar Página / Foto (OCR)',
        insertLabel: 'Inserir no estudo',
        onInsertText: (txt) => {
          const paras = String(txt || '').split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
          insertHtml(editorEl, paras || `<p>${escapeHtml(txt)}</p>`);
          syncFromDom();
          onToast('Texto extraído inserido no estudo.');
        }
      });
    });

    containerEl.querySelector('#ese-ins-youtube')?.addEventListener('click', () => {
      captureRange(editorEl);
      const doc = getActiveDoc();
      const seed = (doc && doc.title && doc.title !== 'Novo estudo') ? doc.title : 'estudo bíblico';
      openYouTubeStudyVideosDialog({
        initialQuery: seed,
        title: 'Pesquisar Vídeos de Estudo (YouTube)',
        onInsertLink: (vid) => {
          const block = `<p><strong>Vídeo de referência:</strong> <a href="${escapeHtml(vid.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(vid.title)}</a> — ${escapeHtml(vid.channelTitle)}</p>`;
          insertHtml(editorEl, block);
          syncFromDom();
          onToast('Link do vídeo inserido no estudo.');
        }
      });
    });

    containerEl.querySelector('#ese-ins-table')?.addEventListener('click', () => {
      captureRange(editorEl);
      const raw = window.prompt('Tamanho da tabela (linhas x colunas, ex.: 3x3):', '3x3');
      if (!raw) return;
      const m = /(\d+)\s*[xX×, ]\s*(\d+)/.exec(raw.trim());
      const rows = Math.max(1, Math.min(20, Number(m ? m[1] : 3) || 3));
      const cols = Math.max(1, Math.min(8, Number(m ? m[2] : 3) || 3));
      let thead = '<thead><tr>';
      for (let c = 0; c < cols; c++) thead += `<th>Coluna ${c + 1}</th>`;
      thead += '</tr></thead><tbody>';
      for (let r = 0; r < rows; r++) {
        thead += '<tr>';
        for (let c = 0; c < cols; c++) thead += '<td>&nbsp;</td>';
        thead += '</tr>';
      }
      thead += '</tbody>';
      insertHtml(editorEl, `<table>${thead}</table><p><br></p>`);
      syncFromDom();
    });

    containerEl.querySelector('#ese-tbl-row')?.addEventListener('click', () => {
      const sel = window.getSelection && window.getSelection();
      const node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      const tbl = node && node.closest ? node.closest('table') : null;
      if (!tbl) { onToast('Posicione o cursor dentro de uma tabela.'); return; }
      const cols = (tbl.rows[0] && tbl.rows[0].cells.length) || 2;
      const tr = tbl.insertRow(-1);
      for (let c = 0; c < cols; c++) { tr.insertCell(-1).innerHTML = '&nbsp;'; }
      syncFromDom();
    });

    containerEl.querySelector('#ese-tbl-col')?.addEventListener('click', () => {
      const sel = window.getSelection && window.getSelection();
      const node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      const tbl = node && node.closest ? node.closest('table') : null;
      if (!tbl) { onToast('Posicione o cursor dentro de uma tabela.'); return; }
      Array.from(tbl.rows).forEach((row, idx) => {
        const cell = document.createElement(idx === 0 && row.parentElement && row.parentElement.tagName === 'THEAD' ? 'th' : 'td');
        cell.innerHTML = idx === 0 ? 'Coluna' : '&nbsp;';
        row.appendChild(cell);
      });
      syncFromDom();
    });

    const imgFileInp = containerEl.querySelector('#ese-img-file');
    containerEl.querySelector('#ese-ins-img')?.addEventListener('click', () => { captureRange(editorEl); imgFileInp?.click(); });
    imgFileInp?.addEventListener('change', () => {
      const f = imgFileInp.files && imgFileInp.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result) {
          insertHtml(editorEl, `<figure style="margin:10px 0;"><img src="${String(reader.result)}" alt="${escapeHtml(f.name)}" /></figure><p><br></p>`);
          syncFromDom();
        }
      };
      reader.readAsDataURL(f);
      imgFileInp.value = '';
    });

    containerEl.querySelector('#ese-ins-callout')?.addEventListener('click', () => {
      captureRange(editorEl);
      const kind = window.prompt('Tipo de caixa: 1 = Nota, 2 = Atenção, 3 = Texto Original', '1');
      if (!kind) return;
      const cls = kind === '2' ? 'ese-callout ese-callout--warn' : (kind === '3' ? 'ese-callout ese-callout--orig' : 'ese-callout');
      const title = kind === '2' ? 'Atenção:' : (kind === '3' ? 'Nota do Original:' : 'Observação:');
      insertHtml(editorEl, `<div class="${cls}"><strong>${title}</strong> Escreva aqui...</div><p><br></p>`);
      syncFromDom();
    });

    containerEl.querySelector('#ese-ins-link')?.addEventListener('click', () => {
      captureRange(editorEl);
      const url = window.prompt('Endereço do link (https://...):', 'https://');
      if (url && url.trim()) { execCmd(editorEl, 'createLink', url.trim()); syncFromDom(); }
    });

    containerEl.querySelector('#ese-ins-pgbreak')?.addEventListener('click', () => {
      insertHtml(editorEl, '<hr class="ese-page-break" /><p><br></p>');
      syncFromDom();
      onToast('Quebra de página inserida.');
    });

    containerEl.querySelector('#ese-ins-date')?.addEventListener('click', () => {
      insertHtml(editorEl, `<span>${escapeHtml(new Date().toLocaleDateString('pt-BR', { dateStyle: 'long' }))}</span>`);
      syncFromDom();
    });

    containerEl.querySelector('#ese-ins-toc')?.addEventListener('click', () => {
      const tocHtml = buildAutoTocHtml(editorEl);
      if (!tocHtml) { onToast('Adicione títulos (Título 1, 2 ou 3) antes de gerar o sumário.'); return; }
      const existing = editorEl.querySelector('[data-auto-toc="1"]');
      if (existing) existing.remove();
      editorEl.insertAdjacentHTML('afterbegin', tocHtml);
      syncFromDom();
      onToast('Sumário automático gerado no início do estudo.');
    });

    // Aba Layout
    containerEl.querySelector('#ese-toggle-a4')?.addEventListener('click', () => { pageModeA4 = !pageModeA4; render(); });
    containerEl.querySelectorAll('[data-ese-orient]').forEach((btn) => {
      btn.addEventListener('click', () => { orientation = btn.getAttribute('data-ese-orient') || 'portrait'; render(); });
    });
    containerEl.querySelectorAll('[data-ese-margin]').forEach((btn) => {
      btn.addEventListener('click', () => { marginPreset = btn.getAttribute('data-ese-margin') || 'normal'; render(); });
    });
    containerEl.querySelector('#ese-line-h')?.addEventListener('change', (ev) => {
      const active = getActiveStudy();
      if (!active) return;
      active.lineHeight = Number(ev.target.value) || 1.68;
      applyPageCanvasTypography(editorEl, active);
      syncFromDom();
    });

    // Aba Revisão
    containerEl.querySelector('#ese-toggle-find')?.addEventListener('click', () => {
      findBarOpen = !findBarOpen;
      render();
      if (findBarOpen) containerEl.querySelector('#ese-find-q')?.focus();
    });
    containerEl.querySelector('#ese-toggle-spell')?.addEventListener('click', () => { spellcheckOn = !spellcheckOn; render(); });
    containerEl.querySelector('#ese-word-count-btn')?.addEventListener('click', () => {
      const plain = stripHtmlToPlain(editorEl ? editorEl.innerHTML : '');
      const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
      onToast(`${words} palavras • ${plain.length} caracteres • ~${Math.max(1, Math.round(words / 130))} min de leitura`);
    });

    containerEl.querySelector('#ese-find-close')?.addEventListener('click', () => { findBarOpen = false; render(); });
    containerEl.querySelector('#ese-find-go')?.addEventListener('click', () => {
      const q = containerEl.querySelector('#ese-find-q')?.value || '';
      if (q && typeof window.find === 'function' && !window.find(q, false, false, true, false, false, false)) {
        onToast(`"${q}" não encontrado.`);
      }
    });
    containerEl.querySelector('#ese-repl-one')?.addEventListener('click', () => {
      const q = containerEl.querySelector('#ese-find-q')?.value || '';
      const r = containerEl.querySelector('#ese-repl-q')?.value || '';
      if (!q || !editorEl) return;
      const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const idx = node.nodeValue.indexOf(q);
        if (idx >= 0) {
          node.nodeValue = node.nodeValue.slice(0, idx) + r + node.nodeValue.slice(idx + q.length);
          syncFromDom();
          onToast('1 ocorrência substituída.');
          return;
        }
      }
      onToast(`"${q}" não encontrado.`);
    });
    containerEl.querySelector('#ese-repl-all')?.addEventListener('click', () => {
      const q = containerEl.querySelector('#ese-find-q')?.value || '';
      const r = containerEl.querySelector('#ese-repl-q')?.value || '';
      if (!q || !editorEl) return;
      let count = 0;
      const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue.includes(q)) {
          const parts = node.nodeValue.split(q);
          count += parts.length - 1;
          node.nodeValue = parts.join(r);
        }
      }
      if (count > 0) { syncFromDom(); onToast(`${count} ocorrência(s) substituída(s).`); }
      else onToast(`"${q}" não encontrado.`);
    });

    // Aba Exibir
    containerEl.querySelector('#ese-toggle-side')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      persistNow();
      sidebarOpen = !sidebarOpen;
      render();
    });
    containerEl.querySelector('#ese-toggle-ruler')?.addEventListener('click', () => { showRuler = !showRuler; render(); });
    containerEl.querySelector('#ese-zoom-out')?.addEventListener('click', () => { zoomIdx = Math.max(0, zoomIdx - 1); render(); });
    containerEl.querySelector('#ese-zoom-in')?.addEventListener('click', () => { zoomIdx = Math.min(ZOOM_LEVELS.length - 1, zoomIdx + 1); render(); });
    containerEl.querySelector('#ese-zoom-reset')?.addEventListener('click', () => { zoomIdx = 2; render(); });

    // Aba Arquivo
    const handlePdfOrPrint = () => { persistNow(); const active = getActiveStudy(); if (active) printOrSaveStudyAsPdf(active, { onToast }); };
    containerEl.querySelector('#ese-save-pdf')?.addEventListener('click', handlePdfOrPrint);
    containerEl.querySelector('#ese-print-btn')?.addEventListener('click', handlePdfOrPrint);
    containerEl.querySelector('#ese-exp-doc')?.addEventListener('click', () => { persistNow(); const a = getActiveStudy(); if (a && exportStudyToWordDoc(a)) onToast('Exportado em formato Word (.doc).'); });
    containerEl.querySelector('#ese-exp-html')?.addEventListener('click', () => { persistNow(); const a = getActiveStudy(); if (a && exportStudyToHtml(a)) onToast('Exportado em HTML.'); });
    containerEl.querySelector('#ese-exp-md')?.addEventListener('click', () => { persistNow(); const a = getActiveStudy(); if (a && exportStudyToMarkdown(a)) onToast('Exportado em Markdown (.md).'); });
    containerEl.querySelector('#ese-dup-doc')?.addEventListener('click', () => {
      persistNow();
      const active = getActiveStudy();
      if (!active) return;
      const copy = { ...active, id: genStudyId(), title: `${active.title || 'Estudo'} (Cópia)`, pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
      studies.unshift(copy);
      activeStudyId = copy.id;
      saveRichStudies(studies);
      render();
      onToast('Estudo duplicado.');
    });
    containerEl.querySelector('#ese-pin-doc')?.addEventListener('click', () => {
      const active = getActiveStudy();
      if (!active) return;
      active.pinned = !active.pinned;
      studies.sort((a, b) => (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || ((Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)));
      persistNow();
      render();
    });
    containerEl.querySelector('#ese-del-doc')?.addEventListener('click', () => {
      const active = getActiveStudy();
      if (!active) return;
      if (!window.confirm(`Excluir o estudo "${active.title || 'Sem título'}"?`)) return;
      studies = studies.filter((s) => s.id !== active.id);
      if (!studies.length) studies.push(createStudyDoc('Novo Estudo Bíblico', 'blank'));
      activeStudyId = studies[0].id;
      saveRichStudies(studies);
      render();
      onToast('Estudo excluído.');
    });
  }

  const onDocumentClick = (ev) => {
    if (!sidebarOpen || destroyed) return;
    const target = ev.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('#ese-sidebar, #ese-qat-list, #ese-toggle-side, #exg-nav-study-list, #exg-st-list')) {
      return;
    }
    closeSidebar();
  };

  const onDocumentKeyDown = (ev) => {
    if (!sidebarOpen || destroyed) return;
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      closeSidebar();
    }
  };

  document.addEventListener('click', onDocumentClick);
  window.addEventListener('keydown', onDocumentKeyDown, true);

  loadAndMergeStudies();
  render();

  return {
    refresh: () => { loadAndMergeStudies(); render(); },
    createNewStudy(templateId = 'blank') {
      persistNow();
      const fresh = createStudyDoc('Novo Estudo Bíblico', templateId);
      studies.unshift(fresh);
      activeStudyId = fresh.id;
      saveRichStudies(studies);
      sidebarOpen = false;
      render();
    },
    toggleStudiesList() {
      persistNow();
      sidebarOpen = !sidebarOpen;
      render();
    },
    printOrPdf() { persistNow(); const active = getActiveStudy(); if (active) printOrSaveStudyAsPdf(active, { onToast }); },
    getTopbarInfo() {
      const cur = getActiveStudy();
      return { studyTitle: (cur && cur.title) || 'Estudo', totalStudies: studies.length };
    },
    destroy() {
      destroyed = true;
      document.removeEventListener('click', onDocumentClick);
      window.removeEventListener('keydown', onDocumentKeyDown, true);
      if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; }
      persistNow();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-study-editor.js
