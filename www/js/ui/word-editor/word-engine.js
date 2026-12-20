/**
 * Motor WYSIWYG Modular do Editor estilo Microsoft Word.
 * - Gerencia seleção/Range, sincronização de estado do cursor, histórico de formatação,
 *   Pincel de Formatação, Estilos, Parágrafos, Tabelas, Imagens, Links, Bookmarks,
 *   Notas de Rodapé/Fim, Comentários, Controle de Alterações (Track Changes),
 *   Sumário automático, Sanitização de colagem e Atalhos de teclado.
 */

import { escapeHtml } from '../exegesis-study-export.js';

/* ---------- Sanitizador HTML por allowlist (lote A14a) ---------- */
// HTML de módulo importado, colagem, arquivo .html e nota salva é
// conteúdo NÃO confiável: pode trazer <script>, onerror,
// javascript: etc. Este sanitizador mantém a formatação legítima
// (negrito, itálico, títulos, listas, tabelas, links de referência
// com data-*, imagens) e remove o que executa ou embute conteúdo:
// script/style/svg/math/iframe/object/embed/form e afins somem;
// atributo on* some; URL javascript:/vbscript:/data:text/html
// some (data:image continua, é imagem do editor). Tag desconhecida
// é desembrulhada — o texto de dentro fica, nada de conteúdo some.
// Entrada: string HTML. Saída: string HTML segura para innerHTML.
const SANITIZE_DROP_TAGS = new Set([
  'script', 'style', 'svg', 'math', 'iframe', 'object', 'embed',
  'form', 'input', 'select', 'textarea', 'link', 'meta', 'base',
  'title', 'frame', 'frameset', 'applet', 'template', 'noscript',
  'video', 'audio', 'source', 'track', 'canvas', 'map', 'area'
]);
const SANITIZE_KEEP_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'section', 'article', 'header',
  'footer', 'main', 'aside', 'nav', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup',
  'small', 'big', 'mark', 'abbr', 'cite', 'q', 'blockquote', 'pre',
  'code', 'kbd', 'samp', 'var', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption',
  'colgroup', 'col', 'a', 'img', 'figure', 'figcaption', 'details',
  'summary', 'button', 'ins', 'del', 'font', 'center', 'address',
  'time', 'wbr', 'ruby', 'rt', 'rp', 'bdi', 'bdo'
]);
const SANITIZE_KEEP_ATTRS = new Set([
  'class', 'id', 'title', 'lang', 'dir', 'style', 'alt', 'width',
  'height', 'colspan', 'rowspan', 'scope', 'start', 'type', 'value',
  'name', 'role', 'target', 'rel', 'align', 'valign', 'color',
  'face', 'size', 'bgcolor', 'border', 'cellpadding', 'cellspacing',
  'datetime', 'cite', 'open', 'hidden', 'href', 'src'
]);

function isSafeSanitizedUrl(value, { allowDataImage = false } = {}) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  // Esquema conferido sem espaços/controles: "java\tscript:" não passa.
  const compact = raw.replace(/[\u0000-\u0020]+/g, '');
  const schemeMatch = compact.match(/^([a-z][a-z0-9+.-]*):/i);
  if (!schemeMatch) return true; // relativo, #fragmento, //host
  const scheme = schemeMatch[1].toLowerCase();
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto'
    || scheme === 'tel' || scheme === 'blob') return true;
  if (scheme === 'data') {
    return allowDataImage && /^data:image\/(png|jpe?g|gif|webp|bmp|avif);/i.test(compact);
  }
  return false;
}

function sanitizeStyleAttribute(value) {
  return String(value || '')
    .split(';')
    .map((decl) => decl.trim())
    .filter((decl) => decl && !/url\s*\(|expression\s*\(|javascript:|-moz-binding|behavior\s*:/i.test(decl))
    .join('; ');
}

export function sanitizeHtmlAllowlist(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 8) { child.remove(); continue; } // comentário
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (SANITIZE_DROP_TAGS.has(tag)) { child.remove(); continue; }
      walk(child);
      if (!SANITIZE_KEEP_TAGS.has(tag)) {
        child.replaceWith(...child.childNodes);
        continue;
      }
      for (const attr of [...child.attributes]) {
        const name = attr.name.toLowerCase();
        const keep = SANITIZE_KEEP_ATTRS.has(name)
          || name.startsWith('data-') || name.startsWith('aria-');
        if (!keep || name.startsWith('on')) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === 'style') {
          const cleaned = sanitizeStyleAttribute(attr.value);
          if (cleaned) child.setAttribute('style', cleaned);
          else child.removeAttribute('style');
        }
      }
      if (tag === 'a') {
        const href = child.getAttribute('href');
        if (href !== null && !isSafeSanitizedUrl(href)) child.removeAttribute('href');
        if (child.getAttribute('target') === '_blank') {
          child.setAttribute('rel', 'noopener noreferrer');
        }
      }
      if (tag === 'img') {
        const src = child.getAttribute('src');
        if (src !== null && !isSafeSanitizedUrl(src, { allowDataImage: true })) {
          child.removeAttribute('src');
        }
        child.removeAttribute('srcset');
      }
    }
  };
  walk(tpl.content);
  return tpl.innerHTML;
}

export const WORD_FONTS = Object.freeze([
  { id: 'Georgia, "Noto Serif", serif', label: 'Georgia (Serifada)' },
  { id: '"Noto Serif", Georgia, serif', label: 'Noto Serif (Grego/Hebraico)' },
  { id: '"Times New Roman", Times, serif', label: 'Times New Roman' },
  { id: 'system-ui, -apple-system, sans-serif', label: 'Segoe / Sistema (Sans)' },
  { id: '"Noto Sans", Arial, sans-serif', label: 'Noto Sans (Diacríticos)' },
  { id: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { id: 'Verdana, Geneva, sans-serif', label: 'Verdana' },
  { id: '"Trebuchet MS", sans-serif', label: 'Trebuchet MS' },
  { id: 'Garamond, Georgia, serif', label: 'Garamond' },
  { id: 'ui-monospace, SFMono-Regular, Menlo, monospace', label: 'Monospace (Código)' }
]);

export const WORD_FONT_SIZES = Object.freeze([8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 72]);

export const WORD_STYLES = Object.freeze([
  { id: 'normal', label: 'Normal', tag: 'p', previewStyle: 'font-size:12px;font-weight:400;', css: { marginBottom: '0.55em', lineHeight: '1.6', fontWeight: '400', fontStyle: 'normal' } },
  { id: 'no-spacing', label: 'Sem Espaçamento', tag: 'p', previewStyle: 'font-size:12px;line-height:1.15;', css: { marginBottom: '0px', lineHeight: '1.15', fontWeight: '400' } },
  { id: 'title', label: 'Título', tag: 'h1', previewStyle: 'font-size:15px;font-weight:800;', css: { fontSize: '26px', fontWeight: '800', marginBottom: '0.35em' } },
  { id: 'subtitle', label: 'Subtítulo', tag: 'p', previewStyle: 'font-size:12px;color:#64748b;', css: { fontSize: '16px', color: 'var(--we-muted)', marginBottom: '0.7em' } },
  { id: 'h1', label: 'Título 1', tag: 'h1', previewStyle: 'font-size:14px;font-weight:800;color:var(--we-accent);', css: {} },
  { id: 'h2', label: 'Título 2', tag: 'h2', previewStyle: 'font-size:13px;font-weight:700;color:var(--we-accent);', css: {} },
  { id: 'h3', label: 'Título 3', tag: 'h3', previewStyle: 'font-size:12px;font-weight:700;', css: {} },
  { id: 'h4', label: 'Título 4', tag: 'h4', previewStyle: 'font-size:12px;font-weight:700;font-style:italic;', css: {} },
  { id: 'quote', label: 'Citação', tag: 'blockquote', previewStyle: 'font-size:12px;font-style:italic;', css: {} },
  { id: 'intense-quote', label: 'Citação Intensa', tag: 'blockquote', previewStyle: 'font-size:12px;font-weight:700;color:var(--we-accent);', css: { fontWeight: '700', borderLeftWidth: '5px' } },
  { id: 'ref', label: 'Referência', tag: 'p', previewStyle: 'font-size:12px;letter-spacing:0.04em;text-transform:uppercase;', css: { fontSize: '12px', fontWeight: '700', letterSpacing: '0.04em', color: 'var(--we-accent)' } },
  { id: 'code', label: 'Bloco de Código', tag: 'pre', previewStyle: 'font-family:monospace;font-size:12px;', css: {} }
]);

export const SPECIAL_SYMBOLS = Object.freeze([
  '—', '–', '…', '“', '”', '‘', '’', '«', '»', '•', '§', '¶', '†', '‡', '©', '®', '™', '°', '±', '×', '÷', '≠', '≤', '≥', '∞', '√', '€', '£', '¥', '¢',
  'Α', 'Β', 'Γ', 'Δ', 'Ε', 'Ζ', 'Η', 'Θ', 'Ι', 'Κ', 'Λ', 'Μ', 'Ν', 'Ξ', 'Ο', 'Π', 'Ρ', 'Σ', 'Τ', 'Υ', 'Φ', 'Χ', 'Ψ', 'Ω',
  'α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ', 'μ', 'ν', 'ξ', 'ο', 'π', 'ρ', 'σ', 'ς', 'τ', 'υ', 'φ', 'χ', 'ψ', 'ω',
  'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ', 'ק', 'ר', 'ש', 'ת'
]);

export function createWordEngine(getEditorEl, { onMutate = () => {}, onToast = () => {} } = {}) {
  let savedRange = null;
  let painterStyle = null;
  let painterLocked = false;
  let trackChanges = false;
  let selectedImgEl = null;

  function editor() {
    return typeof getEditorEl === 'function' ? getEditorEl() : null;
  }

  function saveSelection() {
    const ed = editor();
    const sel = window.getSelection();
    if (!ed || !sel || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (ed.contains(r.commonAncestorContainer)) {
      savedRange = r.cloneRange();
    }
  }

  function restoreSelection() {
    const ed = editor();
    if (!ed) return false;
    ed.focus();
    if (!savedRange) return false;
    try {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRange);
      return true;
    } catch (_) {
      return false;
    }
  }

  function getClosestBlock(node) {
    const ed = editor();
    if (!ed) return null;
    let cur = node && node.nodeType === 3 ? node.parentElement : node;
    while (cur && cur !== ed) {
      if (/^(P|DIV|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE|TD|TH)$/.test(cur.tagName)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function getActiveBlock() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    return getClosestBlock(sel.anchorNode);
  }

  function getActiveCell() {
    const ed = editor();
    const sel = window.getSelection();
    if (!ed || !sel || !sel.rangeCount) return null;
    let cur = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    while (cur && cur !== ed) {
      if (cur.tagName === 'TD' || cur.tagName === 'TH') return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function getActiveTable() {
    const cell = getActiveCell();
    return cell ? cell.closest('table') : null;
  }

  function exec(cmd, val = null) {
    restoreSelection();
    try {
      document.execCommand(cmd, false, val);
    } catch (_) { /* noop */ }
    saveSelection();
    onMutate();
  }

  function insertHtml(html) {
    restoreSelection();
    try {
      document.execCommand('insertHTML', false, html);
    } catch (_) {
      const ed = editor();
      if (ed) ed.insertAdjacentHTML('beforeend', html);
    }
    saveSelection();
    onMutate();
  }

  function wrapSelectionSpan(styleObj, tag = 'span', className = '') {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;
    const el = document.createElement(tag);
    if (className) el.className = className;
    Object.assign(el.style, styleObj || {});
    try {
      range.surroundContents(el);
    } catch (_) {
      const frag = range.extractContents();
      el.appendChild(frag);
      range.insertNode(el);
    }
    sel.removeAllRanges();
    const nr = document.createRange();
    nr.selectNodeContents(el);
    sel.addRange(nr);
    saveSelection();
    onMutate();
  }

  /* ---------- Fonte ---------- */
  function setFontFamily(family) {
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      wrapSelectionSpan({ fontFamily: family });
    } else {
      const blk = getActiveBlock();
      if (blk) blk.style.fontFamily = family;
      onMutate();
    }
  }

  function setFontSizePx(px) {
    const val = Math.max(8, Math.min(96, Number(px) || 15));
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      wrapSelectionSpan({ fontSize: `${val}px` });
    } else {
      const blk = getActiveBlock();
      if (blk) blk.style.fontSize = `${val}px`;
      onMutate();
    }
  }

  function stepFontSize(delta) {
    const st = queryState();
    const cur = st.fontSize || 15;
    const next = Math.max(8, Math.min(96, cur + delta));
    setFontSizePx(next);
  }

  function setUnderlineStyle(styleType = 'solid') {
    if (styleType === 'none') {
      wrapSelectionSpan({ textDecoration: 'none' });
      return;
    }
    wrapSelectionSpan({ textDecorationLine: 'underline', textDecorationStyle: styleType });
  }

  function transformCase(mode) {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      onToast('Selecione um trecho de texto para alterar maiúsculas/minúsculas.');
      return;
    }
    const text = sel.toString();
    let out = text;
    if (mode === 'upper') out = text.toUpperCase();
    else if (mode === 'lower') out = text.toLowerCase();
    else if (mode === 'sentence') out = text.toLowerCase().replace(/(^\s*\p{L}|[.!?]\s+\p{L})/gu, (m) => m.toUpperCase());
    else if (mode === 'title') out = text.toLowerCase().replace(/\b\p{L}/gu, (m) => m.toUpperCase());
    else if (mode === 'toggle') out = Array.from(text).map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join('');
    document.execCommand('insertText', false, out);
    saveSelection();
    onMutate();
  }

  function clearFormatting() {
    exec('removeFormat');
    const blk = getActiveBlock();
    if (blk) {
      blk.removeAttribute('style');
      if (/^H[1-6]$/.test(blk.tagName)) exec('formatBlock', 'p');
    }
    onMutate();
  }

  /* ---------- Pincel de Formatação ---------- */
  function startFormatPainter(locked = false) {
    const sel = window.getSelection();
    const node = sel?.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel?.anchorNode;
    if (!node) return;
    const cs = window.getComputedStyle(node);
    painterStyle = {
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      textDecoration: cs.textDecorationLine,
      color: cs.color,
      backgroundColor: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : ''
    };
    painterLocked = locked;
    onToast(locked ? 'Pincel de Formatação fixo (pressione Esc para sair).' : 'Pincel de Formatação pronto: selecione o texto destino.');
  }

  function applyFormatPainterIfActive() {
    if (!painterStyle) return false;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return false;
    wrapSelectionSpan(painterStyle);
    if (!painterLocked) painterStyle = null;
    return true;
  }

  function cancelFormatPainter() {
    painterStyle = null;
    painterLocked = false;
  }

  /* ---------- Parágrafo & Estilos ---------- */
  function applyStyle(styleId) {
    const def = WORD_STYLES.find((s) => s.id === styleId);
    if (!def) return;
    restoreSelection();
    exec('formatBlock', def.tag);
    const blk = getActiveBlock();
    if (blk && def.css) {
      Object.assign(blk.style, def.css);
    }
    onMutate();
  }

  function setLineHeight(val) {
    const blk = getActiveBlock();
    if (blk) { blk.style.lineHeight = String(val); onMutate(); }
  }

  function setParagraphSpacing({ beforePx, afterPx, leftCm, rightCm, firstLineCm } = {}) {
    const blk = getActiveBlock();
    if (!blk) return;
    if (beforePx !== undefined) blk.style.marginTop = `${beforePx}px`;
    if (afterPx !== undefined) blk.style.marginBottom = `${afterPx}px`;
    if (leftCm !== undefined) blk.style.marginLeft = `${leftCm}cm`;
    if (rightCm !== undefined) blk.style.marginRight = `${rightCm}cm`;
    if (firstLineCm !== undefined) blk.style.textIndent = `${firstLineCm}cm`;
    onMutate();
  }

  function setParagraphShading(color) {
    const blk = getActiveBlock();
    if (!blk) return;
    blk.style.backgroundColor = color || '';
    if (color) { blk.style.padding = '6px 10px'; blk.style.borderRadius = '6px'; }
    else { blk.style.padding = ''; }
    onMutate();
  }

  function setParagraphBorder(side) {
    const blk = getActiveBlock();
    if (!blk) return;
    const rule = '1.5px solid var(--we-accent)';
    if (side === 'none') {
      blk.style.border = '';
      blk.style.padding = '';
    } else if (side === 'all') {
      blk.style.border = rule;
      blk.style.padding = '6px 10px';
    } else if (side === 'bottom') {
      blk.style.borderBottom = rule;
      blk.style.paddingBottom = '4px';
    } else if (side === 'top') {
      blk.style.borderTop = rule;
      blk.style.paddingTop = '4px';
    } else if (side === 'left') {
      blk.style.borderLeft = '3px solid var(--we-accent)';
      blk.style.paddingLeft = '10px';
    } else if (side === 'right') {
      blk.style.borderRight = rule;
      blk.style.paddingRight = '10px';
    }
    onMutate();
  }

  function setListType(listTag, listStyleType = '') {
    restoreSelection();
    exec(listTag === 'ol' ? 'insertOrderedList' : 'insertUnorderedList');
    const blk = getActiveBlock();
    const list = blk ? blk.closest('ul, ol') : null;
    if (list && listStyleType) list.style.listStyleType = listStyleType;
    onMutate();
  }

  function sortSelectedParagraphs(dir = 'asc') {
    const ed = editor();
    if (!ed) return;
    const sel = window.getSelection();
    const list = getActiveBlock()?.closest('ul, ol');
    const parent = list || ed;
    const children = Array.from(parent.children).filter((el) => /^(P|LI)$/.test(el.tagName));
    if (children.length < 2) { onToast('São necessários pelo menos 2 parágrafos ou itens para classificar.'); return; }
    children.sort((a, b) => {
      const cmp = (a.textContent || '').localeCompare(b.textContent || '', 'pt-BR', { sensitivity: 'base' });
      return dir === 'desc' ? -cmp : cmp;
    });
    children.forEach((c) => parent.appendChild(c));
    onMutate();
    onToast(`Itens classificados (${dir === 'asc' ? 'A–Z' : 'Z–A'}).`);
  }

  /* ---------- Tabelas ---------- */
  function insertTable(rows = 3, cols = 3) {
    const r = Math.max(1, Math.min(20, Number(rows) || 3));
    const c = Math.max(1, Math.min(12, Number(cols) || 3));
    let html = '<table class="is-striped"><thead><tr>';
    for (let j = 0; j < c; j++) html += `<th>Coluna ${j + 1}</th>`;
    html += '</tr></thead><tbody>';
    for (let i = 1; i < r; i++) {
      html += '<tr>';
      for (let j = 0; j < c; j++) html += '<td>&nbsp;</td>';
      html += '</tr>';
    }
    html += '</tbody></table><p><br></p>';
    insertHtml(html);
  }

  function tableAction(action, value = '') {
    const cell = getActiveCell();
    const tbl = getActiveTable();
    if (!cell || !tbl) { onToast('Posicione o cursor dentro de uma tabela.'); return; }
    const row = cell.parentElement;
    const colIdx = cell.cellIndex;

    if (action === 'add-row-above' || action === 'add-row-below') {
      const nr = document.createElement('tr');
      const count = row.cells.length;
      for (let i = 0; i < count; i++) {
        const td = document.createElement('td');
        td.innerHTML = '&nbsp;';
        nr.appendChild(td);
      }
      if (action === 'add-row-above') row.parentElement.insertBefore(nr, row);
      else row.parentElement.insertBefore(nr, row.nextSibling);
    } else if (action === 'del-row') {
      if (tbl.rows.length <= 1) tbl.remove();
      else row.remove();
    } else if (action === 'add-col-left' || action === 'add-col-right') {
      Array.from(tbl.rows).forEach((r) => {
        const tag = r.parentElement.tagName === 'THEAD' ? 'th' : 'td';
        const nc = document.createElement(tag);
        nc.innerHTML = '&nbsp;';
        const ref = r.cells[action === 'add-col-left' ? colIdx : colIdx + 1] || null;
        r.insertBefore(nc, ref);
      });
    } else if (action === 'del-col') {
      Array.from(tbl.rows).forEach((r) => {
        if (r.cells[colIdx]) r.cells[colIdx].remove();
      });
      if (!tbl.rows[0]?.cells.length) tbl.remove();
    } else if (action === 'merge-right') {
      const next = cell.nextElementSibling;
      if (next) {
        cell.colSpan = (cell.colSpan || 1) + (next.colSpan || 1);
        cell.innerHTML += ' ' + next.innerHTML;
        next.remove();
      }
    } else if (action === 'split-cell') {
      if ((cell.colSpan || 1) > 1) {
        cell.colSpan -= 1;
        const nc = document.createElement(cell.tagName.toLowerCase());
        nc.innerHTML = '&nbsp;';
        cell.parentElement.insertBefore(nc, cell.nextSibling);
      }
    } else if (action === 'cell-align') {
      const [v, h] = String(value || 'top-left').split('-');
      cell.style.verticalAlign = v === 'mid' ? 'middle' : v;
      cell.style.textAlign = h;
    } else if (action === 'cell-bg') {
      cell.style.backgroundColor = value || '';
    } else if (action === 'toggle-striped') {
      tbl.classList.toggle('is-striped');
    } else if (action === 'toggle-borders') {
      const noBorder = tbl.dataset.noborder === '1';
      tbl.dataset.noborder = noBorder ? '0' : '1';
      tbl.querySelectorAll('td, th').forEach((el) => { el.style.borderColor = noBorder ? '' : 'transparent'; });
    } else if (action === 'del-table') {
      tbl.remove();
    }
    onMutate();
  }

  /* ---------- Imagens ---------- */
  function selectImage(imgEl) {
    const ed = editor();
    if (ed) ed.querySelectorAll('img.is-selected').forEach((i) => i.classList.remove('is-selected'));
    selectedImgEl = imgEl || null;
    if (selectedImgEl) selectedImgEl.classList.add('is-selected');
  }

  function insertImageFromSrc(src, alt = 'Imagem') {
    if (!src) return;
    insertHtml(`<figure style="margin:10px 0;"><img src="${escapeHtml(src)}" loading="lazy" decoding="async" alt="${escapeHtml(alt)}" style="width:75%;max-width:100%;" /></figure><p><br></p>`);
  }

  function imageAction(action, value = '') {
    if (!selectedImgEl) return;
    if (action === 'width') selectedImgEl.style.width = `${Math.max(15, Math.min(100, Number(value) || 75))}%`;
    else if (action === 'wrap') {
      selectedImgEl.style.float = value === 'left' ? 'left' : value === 'right' ? 'right' : 'none';
      selectedImgEl.style.margin = value === 'left' ? '4px 14px 8px 0' : value === 'right' ? '4px 0 8px 14px' : '8px auto';
      selectedImgEl.style.display = value === 'block' ? 'block' : 'inline-block';
    } else if (action === 'border') {
      selectedImgEl.style.border = selectedImgEl.style.border ? '' : '2px solid var(--we-border)';
      selectedImgEl.style.boxShadow = selectedImgEl.style.boxShadow ? '' : '0 6px 18px rgba(0,0,0,0.16)';
    } else if (action === 'caption') {
      const text = window.prompt('Legenda da imagem:', 'Figura 1 — ');
      if (text !== null) {
        const fig = selectedImgEl.closest('figure');
        if (fig) {
          let cap = fig.querySelector('figcaption');
          if (!cap) { cap = document.createElement('figcaption'); cap.style.cssText = 'font-size:12px;color:var(--we-muted);margin-top:4px;font-style:italic;'; fig.appendChild(cap); }
          cap.textContent = text;
        }
      }
    } else if (action === 'delete') {
      const fig = selectedImgEl.closest('figure');
      if (fig) fig.remove(); else selectedImgEl.remove();
      selectedImgEl = null;
    }
    onMutate();
  }

  /* ---------- Sumário, Notas de Rodapé, Comentários, Track Changes ---------- */
  function insertAutoToc() {
    const ed = editor();
    if (!ed) return;
    const headings = Array.from(ed.querySelectorAll('h1, h2, h3'));
    if (!headings.length) { onToast('Adicione títulos (Título 1, 2 ou 3) antes de gerar o Sumário.'); return; }
    const items = headings.map((h, i) => {
      const id = h.id || `we-h-${Date.now().toString(36)}-${i}`;
      h.id = id;
      const lvl = Number(h.tagName.slice(1)) || 1;
      return `<li style="margin-left:${(lvl - 1) * 16}px;list-style:none;padding:2px 0;"><a href="#${id}" data-we-toc-jump="${id}" style="color:var(--we-accent);text-decoration:none;font-weight:${lvl === 1 ? '700' : '500'};">${escapeHtml(h.textContent.trim())}</a></li>`;
    }).join('');
    const tocHtml = `<nav class="we-textbox" data-auto-toc="1" contenteditable="false"><div style="font-weight:800;margin-bottom:6px;color:var(--we-accent);">Sumário</div><ul style="margin:0;padding:0;">${items}</ul></nav><p><br></p>`;
    const existing = ed.querySelector('[data-auto-toc="1"]');
    if (existing) existing.outerHTML = tocHtml;
    else insertHtml(tocHtml);
    onMutate();
    onToast('Sumário automático atualizado.');
  }

  function insertFootnote(doc, isEndnote = false) {
    const text = window.prompt(isEndnote ? 'Texto da Nota de Fim:' : 'Texto da Nota de Rodapé:');
    if (!text || !text.trim()) return;
    const arr = isEndnote ? (doc.endnotes = doc.endnotes || []) : (doc.footnotes = doc.footnotes || []);
    const num = arr.length + 1;
    const id = `${isEndnote ? 'en' : 'fn'}_${Date.now().toString(36)}_${num}`;
    arr.push({ id, num, text: text.trim() });
    insertHtml(`<sup class="we-fn-ref" id="ref_${id}" data-we-fn-jump="${id}" title="${escapeHtml(text.trim())}">[${isEndnote ? 'F' : ''}${num}]</sup>`);
    onMutate();
  }

  function insertComment(doc) {
    restoreSelection();
    const sel = window.getSelection();
    const quote = sel ? sel.toString().trim() : '';
    const text = window.prompt('Escreva o comentário:');
    if (!text || !text.trim()) return;
    const id = `cm_${Date.now().toString(36)}`;
    doc.comments = doc.comments || [];
    doc.comments.unshift({
      id,
      quote: quote.slice(0, 90),
      text: text.trim(),
      resolved: false,
      replies: [],
      createdAt: Date.now()
    });
    if (quote) {
      wrapSelectionSpan({}, 'span', 'we-comment-mark');
      const ed = editor();
      const marks = ed?.querySelectorAll('.we-comment-mark:not([data-comment-id])');
      marks?.forEach((m) => m.setAttribute('data-comment-id', id));
    }
    onMutate();
    return id;
  }

  function acceptRejectTrackChanges(mode = 'accept-all') {
    const ed = editor();
    if (!ed) return;
    if (mode === 'accept-all') {
      ed.querySelectorAll('ins.we-tc-ins').forEach((el) => el.replaceWith(...el.childNodes));
      ed.querySelectorAll('del.we-tc-del').forEach((el) => el.remove());
      onToast('Todas as alterações foram aceitas.');
    } else if (mode === 'reject-all') {
      ed.querySelectorAll('ins.we-tc-ins').forEach((el) => el.remove());
      ed.querySelectorAll('del.we-tc-del').forEach((el) => el.replaceWith(...el.childNodes));
      onToast('Todas as alterações foram rejeitadas.');
    }
    onMutate();
  }

  /* ---------- Colagem limpa ---------- */
  function sanitizePastedHtml(html, mode = 'merge') {
    if (mode === 'plain') {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      return `<p>${escapeHtml(tpl.content.textContent || '')}</p>`;
    }
    // Lote A14a: colagem passa pelo sanitizador por allowlist
    // (antes só script/style/iframe saíam; onerror e javascript:
    // colados entravam no documento).
    const tpl = document.createElement('template');
    tpl.innerHTML = sanitizeHtmlAllowlist(html);
    if (mode === 'merge') {
      tpl.content.querySelectorAll('*').forEach((el) => {
        el.removeAttribute('class');
        el.removeAttribute('id');
        el.style.removeProperty('font-family');
        el.style.removeProperty('background');
        el.style.removeProperty('background-color');
      });
    }
    return tpl.innerHTML;
  }

  /* ---------- Consulta de Estado do Cursor ---------- */
  function queryState() {
    const ed = editor();
    const sel = window.getSelection();
    const inEditor = Boolean(ed && sel && sel.rangeCount && ed.contains(sel.anchorNode));
    const node = inEditor ? (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode) : null;
    const cs = node ? window.getComputedStyle(node) : null;
    const blk = inEditor ? getClosestBlock(sel.anchorNode) : null;
    const cell = inEditor ? getActiveCell() : null;

    return {
      inEditor,
      hasSelection: Boolean(inEditor && sel && !sel.isCollapsed),
      bold: inEditor && document.queryCommandState('bold'),
      italic: inEditor && document.queryCommandState('italic'),
      underline: inEditor && document.queryCommandState('underline'),
      strike: inEditor && document.queryCommandState('strikeThrough'),
      sub: inEditor && document.queryCommandState('subscript'),
      sup: inEditor && document.queryCommandState('superscript'),
      ul: inEditor && document.queryCommandState('insertUnorderedList'),
      ol: inEditor && document.queryCommandState('insertOrderedList'),
      alignLeft: inEditor && document.queryCommandState('justifyLeft'),
      alignCenter: inEditor && document.queryCommandState('justifyCenter'),
      alignRight: inEditor && document.queryCommandState('justifyRight'),
      alignJustify: inEditor && document.queryCommandState('justifyFull'),
      fontSize: cs ? Math.round(parseFloat(cs.fontSize) || 15) : 15,
      fontFamily: cs ? cs.fontFamily : WORD_FONTS[0].id,
      blockTag: blk ? blk.tagName.toLowerCase() : 'p',
      inTable: Boolean(cell),
      hasImage: Boolean(selectedImgEl && ed && ed.contains(selectedImgEl)),
      painterActive: Boolean(painterStyle),
      trackChanges
    };
  }

  return {
    saveSelection,
    restoreSelection,
    getActiveBlock,
    getActiveCell,
    getActiveTable,
    getSelectedImage: () => selectedImgEl,
    selectImage,
    exec,
    insertHtml,
    wrapSelectionSpan,
    setFontFamily,
    setFontSizePx,
    stepFontSize,
    setUnderlineStyle,
    transformCase,
    clearFormatting,
    startFormatPainter,
    applyFormatPainterIfActive,
    cancelFormatPainter,
    applyStyle,
    setLineHeight,
    setParagraphSpacing,
    setParagraphShading,
    setParagraphBorder,
    setListType,
    sortSelectedParagraphs,
    insertTable,
    tableAction,
    insertImageFromSrc,
    imageAction,
    insertAutoToc,
    insertFootnote,
    insertComment,
    acceptRejectTrackChanges,
    sanitizePastedHtml,
    setTrackChanges: (on) => { trackChanges = Boolean(on); },
    isTrackChanges: () => trackChanges,
    queryState
  };
}
