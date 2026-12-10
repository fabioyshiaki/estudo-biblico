/**
 * Aplicação "Estudo" dentro da Exegese — Editor de Texto Completo e Profissional (v1.0).
 * - Gerenciador de estudos com modelos prontos, busca, fixar, duplicar e importação dos
 *   estudos recebidos do leitor bíblico (`verse-user-data.js`).
 * - Barra de ferramentas profissional em 2 linhas:
 *   • Linha 1: Lista de estudos, Inserir Bíblia/Comentário/Dicionário, Estilo (Normal/H1/H2/H3/Citação/Código),
 *     Fonte (todas de READER_FONTS), Tamanho (10–48px), Negrito, Itálico, Sublinhado, Tachado,
 *     Sobrescrito, Subscrito, Cor do texto, Realce e Limpar formatação.
 *   • Linha 2: Alinhamento (Esq/Cen/Dir/Just), Espaçamento de linha, Listas (•, 1., Checklist),
 *     Recuo, Tabela (+Linha/+Coluna), Imagem, Caixa de destaque, Linha divisória, Quebra de página,
 *     Link, Sumário automático, Localizar/Substituir, Desfazer/Refazer, Modo A4, Zoom,
 *     Exportar (.doc/.html/.md), Salvar em PDF e Imprimir.
 */

import { READER_FONTS } from '../core/store.js';
import { listStudies } from '../formats/verse-user-data.js';
import { openResourceInsertDialog } from './exegesis-resource-insert-dialog.js';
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
const ZOOM_LEVELS = [0.85, 1.0, 1.15, 1.3];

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
  if (s.description) {
    parts.push(`<p><em>${escapeHtml(s.description)}</em></p>`);
  }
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
  ensureStudyEditorStyles();

  let destroyed = false;
  let studies = [];
  let activeStudyId = String(state.activeStudyId || '');
  let searchQuery = '';
  let sidebarOpen = window.innerWidth >= 780;
  let pageModeA4 = true;
  let zoomIdx = 1; // 1.0
  let findBarOpen = false;
  let saveTimer = null;
  let savedRange = null;

  function loadAndMergeStudies() {
    const rich = loadRichStudies();
    const byId = new Map();
    for (const r of rich) {
      if (r && r.id) byId.set(r.id, { ...r });
    }

    // Importa automaticamente estudos criados via "Enviar para Estudo" no leitor bíblico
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
    try {
      document.execCommand('insertHTML', false, html);
    } catch (err) {
      editorEl.insertAdjacentHTML('beforeend', html);
    }
    captureRange(editorEl);
  }

  function execCmd(editorEl, cmd, value = null) {
    if (!editorEl || !cmd) return;
    restoreRange(editorEl);
    try {
      document.execCommand(cmd, false, value);
    } catch (err) { /* noop */ }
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
          <div class="ese-doc-title">${s.pinned ? '📌 ' : ''}${escapeHtml(s.title || 'Sem título')}</div>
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

  function render() {
    if (destroyed) return;
    const cur = getActiveStudy();
    if (!cur) return;

    const curZoom = ZOOM_LEVELS[zoomIdx] || 1.0;

    containerEl.innerHTML = `
      <div class="ese-shell">
        <aside class="ese-sidebar${sidebarOpen ? '' : ' is-hidden'}" id="ese-sidebar" data-bref-skip="1">
          <div class="ese-side-head">
            <div class="ese-side-row">
              <input type="search" class="ese-input" id="ese-search" style="flex:1;min-width:0;" value="${escapeHtml(searchQuery)}" placeholder="Buscar estudos..." autocomplete="off" />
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
          <div class="ese-ribbon" data-bref-skip="1" data-ai-no-translate="1">
            <!-- Linha 1: Formatação de texto, fontes, estilos e recursos bíblicos -->
            <div class="ese-ribbon-row">
              <button type="button" class="ese-btn" id="ese-toggle-side">${sidebarOpen ? 'Ocultar' : `Estudos (${studies.length})`}</button>
              <button type="button" class="ese-btn is-primary" id="ese-ins-bible-res" title="Inserir passagem bíblica, comentário ou verbete de dicionário">
                + Bíblia / Com. / Dic.
              </button>
              <span class="ese-sep"></span>

              <select class="ese-select" id="ese-block-fmt" title="Estilo de parágrafo">
                <option value="P">Normal</option>
                <option value="H1">Título 1</option>
                <option value="H2">Título 2</option>
                <option value="H3">Título 3</option>
                <option value="BLOCKQUOTE">Citação</option>
                <option value="PRE">Bloco código</option>
              </select>

              <select class="ese-select" id="ese-font-fam" title="Fonte do documento" style="max-width:142px;">
                ${READER_FONTS.map((f) => `<option value="${f.id}"${cur.fontFamily === f.id ? ' selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
              </select>

              <select class="ese-select" id="ese-font-sz" title="Tamanho da fonte">
                ${FONT_SIZES_PX.map((sz) => `<option value="${sz}"${Number(cur.fontSize) === sz ? ' selected' : ''}>${sz}px</option>`).join('')}
              </select>

              <span class="ese-sep"></span>
              <button type="button" class="ese-btn" data-ese-cmd="bold" title="Negrito"><strong>B</strong></button>
              <button type="button" class="ese-btn" data-ese-cmd="italic" title="Itálico"><em>I</em></button>
              <button type="button" class="ese-btn" data-ese-cmd="underline" title="Sublinhado"><u>U</u></button>
              <button type="button" class="ese-btn" data-ese-cmd="strikeThrough" title="Tachado"><s>S</s></button>
              <button type="button" class="ese-btn" data-ese-cmd="superscript" title="Sobrescrito">x<sup>2</sup></button>
              <button type="button" class="ese-btn" data-ese-cmd="subscript" title="Subscrito">x<sub>2</sub></button>

              <label class="ese-color-wrap" title="Cor da letra">
                <span>A</span>
                <input type="color" id="ese-fore-color" value="#1f2328" />
              </label>
              <label class="ese-color-wrap" title="Cor de destaque (marca-texto)">
                <span>Realce</span>
                <input type="color" id="ese-back-color" value="#fef08a" />
              </label>
              <button type="button" class="ese-btn" data-ese-cmd="removeFormat" title="Limpar formatação">Limpar</button>
            </div>

            <!-- Linha 2: Parágrafo, Tabelas, Imagens, Ferramentas, PDF e Impressão -->
            <div class="ese-ribbon-row">
              <button type="button" class="ese-btn" data-ese-cmd="undo" title="Desfazer">&#8630;</button>
              <button type="button" class="ese-btn" data-ese-cmd="redo" title="Refazer">&#8631;</button>
              <span class="ese-sep"></span>

              <button type="button" class="ese-btn" data-ese-cmd="justifyLeft" title="Alinhar à esquerda">&#8676;</button>
              <button type="button" class="ese-btn" data-ese-cmd="justifyCenter" title="Centralizar">&#8596;</button>
              <button type="button" class="ese-btn" data-ese-cmd="justifyRight" title="Alinhar à direita">&#8677;</button>
              <button type="button" class="ese-btn" data-ese-cmd="justifyFull" title="Justificar">&#8801;</button>

              <select class="ese-select" id="ese-line-h" title="Espaçamento entre linhas">
                ${LINE_HEIGHTS.map((lh) => `<option value="${lh}"${Number(cur.lineHeight) === lh ? ' selected' : ''}>Linha ${lh}</option>`).join('')}
              </select>

              <button type="button" class="ese-btn" data-ese-cmd="insertUnorderedList" title="Lista com marcadores">&bull; Lista</button>
              <button type="button" class="ese-btn" data-ese-cmd="insertOrderedList" title="Lista numerada">1. Lista</button>
              <button type="button" class="ese-btn" id="ese-ins-check" title="Inserir item de checklist">&#9744;</button>
              <button type="button" class="ese-btn" data-ese-cmd="outdent" title="Diminuir recuo">&laquo;</button>
              <button type="button" class="ese-btn" data-ese-cmd="indent" title="Aumentar recuo">&raquo;</button>
              <span class="ese-sep"></span>

              <button type="button" class="ese-btn" id="ese-ins-table" title="Inserir tabela">Tabela</button>
              <button type="button" class="ese-btn" id="ese-tbl-row" title="Adicionar linha à tabela selecionada">+Lin</button>
              <button type="button" class="ese-btn" id="ese-tbl-col" title="Adicionar coluna à tabela selecionada">+Col</button>
              <button type="button" class="ese-btn" id="ese-ins-img" title="Inserir imagem do dispositivo">Imagem</button>
              <input type="file" id="ese-img-file" accept="image/*" style="display:none;" />
              <button type="button" class="ese-btn" id="ese-ins-callout" title="Inserir caixa de destaque">Caixa</button>
              <button type="button" class="ese-btn" id="ese-ins-link" title="Inserir link">Link</button>
              <button type="button" class="ese-btn" data-ese-cmd="insertHorizontalRule" title="Linha divisória">&mdash;</button>
              <button type="button" class="ese-btn" id="ese-ins-pgbreak" title="Quebra de página (PDF/Impressão)">Quebra pág.</button>
              <button type="button" class="ese-btn" id="ese-ins-toc" title="Gerar sumário automático dos títulos">Sumário</button>
              <span class="ese-sep"></span>

              <button type="button" class="ese-btn${findBarOpen ? ' is-active' : ''}" id="ese-toggle-find" title="Localizar e substituir">Localizar</button>
              <button type="button" class="ese-btn${pageModeA4 ? ' is-active' : ''}" id="ese-toggle-a4" title="Alternar folha A4 / modo fluido">${pageModeA4 ? 'Folha A4' : 'Fluido'}</button>
              <button type="button" class="ese-btn" id="ese-zoom-btn" title="Zoom da folha">${Math.round(curZoom * 100)}%</button>
              <span class="ese-sep"></span>

              <button type="button" class="ese-btn is-primary" id="ese-save-pdf" title="Salvar estudo em PDF">Salvar PDF</button>
              <button type="button" class="ese-btn is-primary" id="ese-print-btn" title="Imprimir estudo">Imprimir</button>
              <button type="button" class="ese-btn" id="ese-exp-doc" title="Exportar compatível com Word (.doc)">Word</button>
              <button type="button" class="ese-btn" id="ese-exp-html" title="Exportar HTML">HTML</button>
              <button type="button" class="ese-btn" id="ese-exp-md" title="Exportar Markdown">MD</button>
              <button type="button" class="ese-btn" id="ese-dup-doc" title="Duplicar estudo">Duplicar</button>
              <button type="button" class="ese-btn" id="ese-pin-doc" title="Fixar no topo">${cur.pinned ? '📌' : 'Fixar'}</button>
              <button type="button" class="ese-btn" id="ese-del-doc" title="Excluir estudo" style="color:#c62828;">Excluir</button>
            </div>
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
            <div class="ese-page${pageModeA4 ? ' is-a4' : ''}" id="ese-page" style="transform:scale(${curZoom});">
              <div class="ese-doc-header">
                <input type="text" class="ese-doc-title-inp" id="ese-doc-title" value="${escapeHtml(cur.title || '')}" placeholder="Título do estudo..." />
                <div class="ese-doc-meta-row">
                  <input type="text" class="ese-doc-sub-inp" id="ese-doc-sub" value="${escapeHtml(cur.subtitle || '')}" placeholder="Subtítulo ou passagem principal..." />
                  <input type="text" class="ese-doc-sub-inp" id="ese-doc-author" value="${escapeHtml(cur.author || '')}" placeholder="Autor / Pregador..." style="max-width:210px;" />
                </div>
              </div>
              <div class="ese-canvas" id="ese-canvas" contenteditable="true" spellcheck="true">${cur.html || '<p><br></p>'}</div>
            </div>
          </div>

          <div class="ese-status">
            <span id="ese-save-status">Pronto</span>
            <span id="ese-stats"></span>
          </div>
        </section>
      </div>
    `;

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

    // Barra lateral
    containerEl.querySelector('#ese-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      renderSidebarListOnly();
    });
    containerEl.querySelector('#ese-toggle-side')?.addEventListener('click', () => {
      sidebarOpen = !sidebarOpen;
      render();
    });
    containerEl.querySelector('#ese-new-btn')?.addEventListener('click', () => {
      persistNow();
      const tplId = containerEl.querySelector('#ese-new-tpl')?.value || 'blank';
      const fresh = createStudyDoc('Novo Estudo Bíblico', tplId);
      studies.unshift(fresh);
      activeStudyId = fresh.id;
      saveRichStudies(studies);
      if (window.innerWidth < 780) sidebarOpen = false;
      render();
      containerEl.querySelector('#ese-doc-title')?.focus();
    });
    containerEl.querySelector('#ese-list')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-ese-pick]');
      if (!btn) return;
      persistNow();
      activeStudyId = btn.getAttribute('data-ese-pick') || activeStudyId;
      if (window.innerWidth < 780) sidebarOpen = false;
      render();
    });

    // Comandos de formatação padrão
    containerEl.querySelectorAll('[data-ese-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => ev.preventDefault());
      btn.addEventListener('click', () => {
        execCmd(editorEl, btn.getAttribute('data-ese-cmd'));
        syncFromDom();
      });
    });

    containerEl.querySelector('#ese-block-fmt')?.addEventListener('change', (ev) => {
      const tag = ev.target.value || 'P';
      execCmd(editorEl, 'formatBlock', `<${tag}>`);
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

    containerEl.querySelector('#ese-line-h')?.addEventListener('change', (ev) => {
      const active = getActiveStudy();
      if (!active) return;
      active.lineHeight = Number(ev.target.value) || 1.68;
      applyPageCanvasTypography(editorEl, active);
      syncFromDom();
    });

    containerEl.querySelector('#ese-fore-color')?.addEventListener('input', (ev) => {
      execCmd(editorEl, 'foreColor', ev.target.value);
      syncFromDom();
    });

    containerEl.querySelector('#ese-back-color')?.addEventListener('input', (ev) => {
      execCmd(editorEl, 'hiliteColor', ev.target.value);
      syncFromDom();
    });

    // Inserção de recursos bíblicos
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

    // Checklist, Tabelas, Imagem, Caixa, Link, Quebra de página, Sumário
    containerEl.querySelector('#ese-ins-check')?.addEventListener('click', () => {
      insertHtml(editorEl, '<div><input type="checkbox" /> <span>Item do estudo</span></div>');
      syncFromDom();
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
      thead += '</tr></thead>';
      let tbody = '<tbody>';
      for (let r = 0; r < rows; r++) {
        tbody += '<tr>';
        for (let c = 0; c < cols; c++) tbody += '<td>&nbsp;</td>';
        tbody += '</tr>';
      }
      tbody += '</tbody>';
      insertHtml(editorEl, `<table>${thead}${tbody}</table><p><br></p>`);
      syncFromDom();
    });

    containerEl.querySelector('#ese-tbl-row')?.addEventListener('click', () => {
      const sel = window.getSelection && window.getSelection();
      const node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      const tbl = node && node.closest ? node.closest('table') : null;
      if (!tbl) {
        onToast('Posicione o cursor dentro de uma tabela para adicionar linha.');
        return;
      }
      const cols = (tbl.rows[0] && tbl.rows[0].cells.length) || 2;
      const tr = tbl.insertRow(-1);
      for (let c = 0; c < cols; c++) {
        const td = tr.insertCell(-1);
        td.innerHTML = '&nbsp;';
      }
      syncFromDom();
    });

    containerEl.querySelector('#ese-tbl-col')?.addEventListener('click', () => {
      const sel = window.getSelection && window.getSelection();
      const node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      const tbl = node && node.closest ? node.closest('table') : null;
      if (!tbl) {
        onToast('Posicione o cursor dentro de uma tabela para adicionar coluna.');
        return;
      }
      Array.from(tbl.rows).forEach((row, idx) => {
        const cell = document.createElement(idx === 0 && row.parentElement && row.parentElement.tagName === 'THEAD' ? 'th' : 'td');
        cell.innerHTML = idx === 0 ? 'Coluna' : '&nbsp;';
        row.appendChild(cell);
      });
      syncFromDom();
    });

    const imgFileInp = containerEl.querySelector('#ese-img-file');
    containerEl.querySelector('#ese-ins-img')?.addEventListener('click', () => {
      captureRange(editorEl);
      imgFileInp?.click();
    });
    imgFileInp?.addEventListener('change', () => {
      const f = imgFileInp.files && imgFileInp.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (dataUrl) {
          insertHtml(editorEl, `<figure style="margin:10px 0;"><img src="${dataUrl}" alt="${escapeHtml(f.name)}" /></figure><p><br></p>`);
          syncFromDom();
        }
      };
      reader.readAsDataURL(f);
      imgFileInp.value = '';
    });

    containerEl.querySelector('#ese-ins-callout')?.addEventListener('click', () => {
      captureRange(editorEl);
      const kind = window.prompt('Tipo de caixa: 1 = Nota / Aplicação, 2 = Atenção, 3 = Texto Original', '1');
      if (!kind) return;
      const cls = kind === '2' ? 'ese-callout ese-callout--warn' : (kind === '3' ? 'ese-callout ese-callout--orig' : 'ese-callout');
      const title = kind === '2' ? 'Atenção:' : (kind === '3' ? 'Nota do Original:' : 'Observação:');
      insertHtml(editorEl, `<div class="${cls}"><strong>${title}</strong> Escreva aqui...</div><p><br></p>`);
      syncFromDom();
    });

    containerEl.querySelector('#ese-ins-link')?.addEventListener('click', () => {
      captureRange(editorEl);
      const url = window.prompt('Endereço do link (https://...):', 'https://');
      if (!url || !url.trim()) return;
      execCmd(editorEl, 'createLink', url.trim());
      syncFromDom();
    });

    containerEl.querySelector('#ese-ins-pgbreak')?.addEventListener('click', () => {
      insertHtml(editorEl, '<hr class="ese-page-break" /><p><br></p>');
      syncFromDom();
      onToast('Quebra de página inserida.');
    });

    containerEl.querySelector('#ese-ins-toc')?.addEventListener('click', () => {
      const tocHtml = buildAutoTocHtml(editorEl);
      if (!tocHtml) {
        onToast('Adicione títulos (Título 1, 2 ou 3) antes de gerar o sumário.');
        return;
      }
      const existing = editorEl.querySelector('[data-auto-toc="1"]');
      if (existing) existing.remove();
      editorEl.insertAdjacentHTML('afterbegin', tocHtml);
      syncFromDom();
      onToast('Sumário automático gerado no início do estudo.');
    });

    // Localizar e Substituir
    containerEl.querySelector('#ese-toggle-find')?.addEventListener('click', () => {
      findBarOpen = !findBarOpen;
      render();
      if (findBarOpen) containerEl.querySelector('#ese-find-q')?.focus();
    });
    containerEl.querySelector('#ese-find-close')?.addEventListener('click', () => {
      findBarOpen = false;
      render();
    });
    containerEl.querySelector('#ese-find-go')?.addEventListener('click', () => {
      const q = containerEl.querySelector('#ese-find-q')?.value || '';
      if (!q) return;
      if (typeof window.find === 'function') {
        const found = window.find(q, false, false, true, false, false, false);
        if (!found) onToast(`"${q}" não encontrado.`);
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
      if (count > 0) {
        syncFromDom();
        onToast(`${count} ocorrência(s) substituída(s).`);
      } else {
        onToast(`"${q}" não encontrado.`);
      }
    });

    // Visualização A4 / Zoom
    containerEl.querySelector('#ese-toggle-a4')?.addEventListener('click', () => {
      pageModeA4 = !pageModeA4;
      render();
    });
    containerEl.querySelector('#ese-zoom-btn')?.addEventListener('click', () => {
      zoomIdx = (zoomIdx + 1) % ZOOM_LEVELS.length;
      render();
    });

    // Salvar em PDF, Imprimir e Exportar
    const handlePdfOrPrint = () => {
      persistNow();
      const active = getActiveStudy();
      if (!active) return;
      printOrSaveStudyAsPdf(active, { onToast });
    };
    containerEl.querySelector('#ese-save-pdf')?.addEventListener('click', handlePdfOrPrint);
    containerEl.querySelector('#ese-print-btn')?.addEventListener('click', handlePdfOrPrint);

    containerEl.querySelector('#ese-exp-doc')?.addEventListener('click', () => {
      persistNow();
      const active = getActiveStudy();
      if (active && exportStudyToWordDoc(active)) onToast('Exportado em formato Word (.doc).');
    });
    containerEl.querySelector('#ese-exp-html')?.addEventListener('click', () => {
      persistNow();
      const active = getActiveStudy();
      if (active && exportStudyToHtml(active)) onToast('Exportado em HTML.');
    });
    containerEl.querySelector('#ese-exp-md')?.addEventListener('click', () => {
      persistNow();
      const active = getActiveStudy();
      if (active && exportStudyToMarkdown(active)) onToast('Exportado em Markdown (.md).');
    });

    // Duplicar, Fixar e Excluir
    containerEl.querySelector('#ese-dup-doc')?.addEventListener('click', () => {
      persistNow();
      const active = getActiveStudy();
      if (!active) return;
      const copy = {
        ...active,
        id: genStudyId(),
        title: `${active.title || 'Estudo'} (Cópia)`,
        pinned: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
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
      studies.sort((a, b) => {
        const p = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        return p !== 0 ? p : (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
      });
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

  loadAndMergeStudies();
  render();

  return {
    refresh: () => {
      loadAndMergeStudies();
      render();
    },
    createNewStudy(templateId = 'blank') {
      persistNow();
      const fresh = createStudyDoc('Novo Estudo Bíblico', templateId);
      studies.unshift(fresh);
      activeStudyId = fresh.id;
      saveRichStudies(studies);
      render();
    },
    toggleStudiesList() {
      sidebarOpen = !sidebarOpen;
      render();
    },
    printOrPdf() {
      persistNow();
      const active = getActiveStudy();
      if (active) printOrSaveStudyAsPdf(active, { onToast });
    },
    getTopbarInfo() {
      const cur = getActiveStudy();
      return {
        studyTitle: (cur && cur.title) || 'Estudo',
        totalStudies: studies.length
      };
    },
    destroy() {
      destroyed = true;
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      persistNow();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-study-editor.js
