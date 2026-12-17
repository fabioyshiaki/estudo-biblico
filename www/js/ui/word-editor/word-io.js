/**
 * Persistência, migração, modelos, histórico de versões, importação (.docx, .html, .md, .txt)
 * e exportação (PDF/Impressão, DOCX/DOC, HTML, Markdown, TXT) do Editor Word da Exegese.
 */

import { listStudies, deleteStudy } from '../../formats/verse-user-data.js';
import {
  escapeHtml,
  stripHtmlToPlain,
  triggerFileDownload
} from '../exegesis-study-export.js';

export const RICH_STUDIES_KEY = 'estudo_biblico_exegesis_studies_rich_v1';
const MAX_VERSIONS_PER_DOC = 12;

export const PAPER_SIZES = Object.freeze({
  a4: { id: 'a4', label: 'A4 (21 × 29,7 cm)', widthMm: 210, heightMm: 297, pxW: 794, pxH: 1123 },
  letter: { id: 'letter', label: 'Carta (21,6 × 27,9 cm)', widthMm: 216, heightMm: 279, pxW: 816, pxH: 1056 },
  legal: { id: 'legal', label: 'Ofício (21,6 × 35,6 cm)', widthMm: 216, heightMm: 356, pxW: 816, pxH: 1344 },
  a5: { id: 'a5', label: 'A5 (14,8 × 21 cm)', widthMm: 148, heightMm: 210, pxW: 559, pxH: 794 }
});

export const MARGIN_PRESETS = Object.freeze({
  normal: { id: 'normal', label: 'Normal (2,5 cm)', top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
  narrow: { id: 'narrow', label: 'Estreita (1,27 cm)', top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 },
  moderate: { id: 'moderate', label: 'Moderada (2,5 × 1,9 cm)', top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 },
  wide: { id: 'wide', label: 'Larga (2,5 × 5,0 cm)', top: 2.54, bottom: 2.54, left: 5.0, right: 5.0 }
});

export const DOC_THEMES = Object.freeze([
  { id: 'default', label: 'Padrão do App', font: 'Georgia, "Noto Serif", serif', headingFont: 'system-ui, sans-serif', accent: '#2563eb' },
  { id: 'classic', label: 'Clássico Acadêmico', font: 'Georgia, "Times New Roman", serif', headingFont: 'Georgia, serif', accent: '#1e3a5f' },
  { id: 'modern', label: 'Moderno Editorial', font: 'system-ui, -apple-system, sans-serif', headingFont: 'system-ui, sans-serif', accent: '#0f766e' },
  { id: 'seminary', label: 'Seminário & Exegese', font: '"Noto Serif", Georgia, serif', headingFont: '"Noto Serif", Georgia, serif', accent: '#7c2d12' }
]);

export const WORD_TEMPLATES = Object.freeze([
  {
    id: 'blank',
    label: 'Documento em Branco',
    desc: 'Folha limpa pronta para começar do zero.',
    html: '<p><br></p>'
  },
  {
    id: 'exegetical',
    label: 'Estudo Exegético Estruturado',
    desc: 'Contexto, análise sintática, termos no original e síntese.',
    html:
      '<h1>Título do Estudo Exegético</h1>' +
      '<p><strong>Texto-base:</strong> (Insira a passagem pelo botão Bíblia na aba Inserir)</p>' +
      '<h2>1. Contexto Histórico e Literário</h2><p>Autor, destinatários, data e propósito do livro.</p>' +
      '<h2>2. Análise Estrutural e Sintática</h2><p>Divisões do texto, conectores lógicos e paralelismos.</p>' +
      '<h2>3. Estudo de Termos no Original (Hebraico / Grego)</h2>' +
      '<table><thead><tr><th>Termo</th><th>Strong / Lema</th><th>Sentido no Contexto</th></tr></thead>' +
      '<tbody><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table>' +
      '<h2>4. Síntese Teológica e Referências Cruzadas</h2><p>Conexões com o restante das Escrituras.</p>' +
      '<h2>5. Aplicação Prática</h2><p>Implicações para a fé e a vida cristã.</p>'
  },
  {
    id: 'sermon',
    label: 'Esboço de Sermão / Aula',
    desc: 'Introdução, pontos principais, ilustrações e conclusão.',
    html:
      '<h1>Tema da Mensagem / Aula</h1>' +
      '<p><strong>Texto principal:</strong> &nbsp; | &nbsp; <strong>Objetivo:</strong> &nbsp;</p>' +
      '<h2>Introdução</h2><p>Contexto da passagem e proposição central.</p>' +
      '<h2>1. Primeiro Ponto</h2><p>Explicação bíblica, ilustração e aplicação.</p>' +
      '<h2>2. Segundo Ponto</h2><p>Explicação bíblica, ilustração e aplicação.</p>' +
      '<h2>3. Terceiro Ponto</h2><p>Explicação bíblica, ilustração e aplicação.</p>' +
      '<h2>Conclusão e Aplicação</h2><p>Síntese final e chamado prático.</p>'
  },
  {
    id: 'reading_notes',
    label: 'Fichamento de Leitura',
    desc: 'Resumo analítico, citações-chave e observações críticas.',
    html:
      '<h1>Fichamento de Obra / Comentário</h1>' +
      '<p><strong>Obra / Autor:</strong> &nbsp; | &nbsp; <strong>Capítulos / Páginas:</strong> &nbsp;</p>' +
      '<h2>Tese Central</h2><p>Resumo objetivo do argumento principal do autor.</p>' +
      '<h2>Citações Relevantes</h2><blockquote><p>“Insira aqui uma citação marcante com página ou referência.”</p></blockquote>' +
      '<h2>Avaliação Crítica e Aplicações</h2><ul><li>Ponto forte / contribuição</li><li>Observação exegética ou contraponto</li></ul>'
  }
]);

export function genDocId() {
  return `stdoc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultDocPageConfig() {
  return {
    paper: 'a4',
    orientation: 'portrait',
    margins: { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
    columns: 1,
    headerText: '',
    footerText: '',
    showPageNumber: true,
    pageNumberPos: 'footer-right',
    pageNumberFormat: 'page_of',
    firstPageDifferent: false,
    watermark: '',
    pageColor: '',
    pageBorder: false,
    docTheme: 'default',
    paraSpacing: 'normal'
  };
}

export function normalizeStudyDoc(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const pageCfg = Object.assign(defaultDocPageConfig(), base.pageConfig || {});
  if (!pageCfg.margins || typeof pageCfg.margins !== 'object') {
    pageCfg.margins = { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
  }
  return {
    id: String(base.id || genDocId()),
    title: String(base.title || 'Novo Estudo Bíblico'),
    subtitle: String(base.subtitle || ''),
    author: String(base.author || ''),
    tags: Array.isArray(base.tags) ? base.tags : [],
    html: String(base.html || '<p><br></p>'),
    comments: Array.isArray(base.comments) ? base.comments : [],
    footnotes: Array.isArray(base.footnotes) ? base.footnotes : [],
    endnotes: Array.isArray(base.endnotes) ? base.endnotes : [],
    versions: Array.isArray(base.versions) ? base.versions : [],
    pageConfig: pageCfg,
    pinned: Boolean(base.pinned),
    sourceStructuredId: base.sourceStructuredId ? String(base.sourceStructuredId) : '',
    createdAt: Number(base.createdAt) || Date.now(),
    updatedAt: Number(base.updatedAt) || Date.now()
  };
}

export function createStudyDoc(title = 'Novo Estudo Bíblico', templateId = 'blank') {
  const tpl = WORD_TEMPLATES.find((t) => t.id === templateId) || WORD_TEMPLATES[0];
  return normalizeStudyDoc({
    id: genDocId(),
    title,
    html: tpl.html,
    createdAt: Date.now(),
    updatedAt: Date.now()
  });
}

function convertStructuredStudyToHtml(s) {
  const parts = [];
  if (s.description) parts.push(`<p><em>${escapeHtml(s.description)}</em></p>`);
  const items = Array.isArray(s.items) ? s.items : [];
  for (const it of items) {
    if (it.heading) parts.push(`<h2>${escapeHtml(it.heading)}</h2>`);
    if (it.ref || it.text) {
      parts.push(`<blockquote><p>${it.ref ? `<strong>${escapeHtml(it.ref)}:</strong> ` : ''}${escapeHtml(it.text || '')}</p></blockquote>`);
    }
    if (it.note) parts.push(`<p>${escapeHtml(it.note)}</p>`);
  }
  return parts.length ? parts.join('') : '<p><br></p>';
}

export function loadAndMergeRichStudies() {
  let saved = [];
  try {
    const raw = window.localStorage.getItem(RICH_STUDIES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) saved = parsed.map(normalizeStudyDoc);
  } catch (_) {
    saved = [];
  }

  try {
    const structured = listStudies();
    const existingIds = new Set(saved.map((d) => d.sourceStructuredId).filter(Boolean));
    for (const s of structured) {
      if (!s || !s.id || existingIds.has(s.id)) continue;
      saved.push(normalizeStudyDoc({
        id: genDocId(),
        title: s.title || 'Estudo Importado',
        subtitle: s.description || '',
        html: convertStructuredStudyToHtml(s),
        sourceStructuredId: s.id,
        createdAt: Number(s.createdAt) || Date.now(),
        updatedAt: Number(s.updatedAt) || Date.now()
      }));
    }
  } catch (_) { /* noop */ }

  if (!saved.length) {
    saved.push(createStudyDoc('Novo Estudo Bíblico', 'exegetical'));
  }

  saved.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.updatedAt - a.updatedAt));
  return saved;
}

// Remove também a origem estruturada (se houver), senão a mesclagem de
// loadAndMergeRichStudies ressuscitaria o estudo excluído ao reabrir.
export function deleteStructuredStudySource(sourceStructuredId) {
  if (!sourceStructuredId) return false;
  try { return deleteStudy(sourceStructuredId); } catch (_) { return false; }
}

export function saveRichStudies(list) {
  try {
    window.localStorage.setItem(RICH_STUDIES_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (_) { /* noop */ }
}

export function pushDocumentSnapshot(doc, reason = 'Salvamento') {
  if (!doc) return;
  const list = Array.isArray(doc.versions) ? doc.versions : [];
  const last = list[0];
  if (last && last.html === doc.html && last.title === doc.title) return;
  list.unshift({
    id: `v_${Date.now().toString(36)}`,
    at: Date.now(),
    reason,
    title: doc.title,
    html: doc.html
  });
  doc.versions = list.slice(0, MAX_VERSIONS_PER_DOC);
}

/* ---------- Contagem detalhada de texto ---------- */
export function computeDocumentStats(html) {
  const plain = stripHtmlToPlain(html || '');
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const charsWithSpaces = plain.length;
  const charsNoSpaces = plain.replace(/\s+/g, '').length;
  const lines = plain ? plain.split(/\n/).filter((l) => l.trim().length > 0).length : 0;
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  const paragraphs = Math.max(1, tpl.content.querySelectorAll('p, h1, h2, h3, h4, li, blockquote').length);
  const pages = Math.max(1, Math.ceil(words / 360) + tpl.content.querySelectorAll('.we-page-break').length);
  return { pages, words, charsNoSpaces, charsWithSpaces, paragraphs, lines };
}

/* ---------- Conversor Markdown -> HTML simples ---------- */
export function markdownToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;
  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };
  const inlineFmt = (s) => escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeLists(); continue; }
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) { closeLists(); const lvl = h[1].length; out.push(`<h${lvl}>${inlineFmt(h[2])}</h${lvl}>`); continue; }
    if (line.startsWith('> ')) { closeLists(); out.push(`<blockquote><p>${inlineFmt(line.slice(2))}</p></blockquote>`); continue; }
    const ul = line.match(/^[-*•]\s+(.+)$/);
    if (ul) { if (inOl) { out.push('</ol>'); inOl = false; } if (!inUl) { out.push('<ul>'); inUl = true; } out.push(`<li>${inlineFmt(ul[1])}</li>`); continue; }
    const ol = line.match(/^\d+\.\s+(.+)$/);
    if (ol) { if (inUl) { out.push('</ul>'); inUl = false; } if (!inOl) { out.push('<ol>'); inOl = true; } out.push(`<li>${inlineFmt(ol[1])}</li>`); continue; }
    closeLists();
    out.push(`<p>${inlineFmt(line)}</p>`);
  }
  closeLists();
  return out.join('') || '<p><br></p>';
}

/* ---------- Extração leve de .docx (ZIP -> word/document.xml) sem dependências ---------- */
async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Navegador sem suporte a descompressão nativa de .docx.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compressed);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

async function extractZipEntryText(arrayBuffer, targetPath) {
  const bytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  let pos = 0;
  while (pos + 30 <= bytes.length) {
    if (dv.getUint32(pos, true) !== 0x04034b50) break;
    const method = dv.getUint16(pos + 8, true);
    const compSize = dv.getUint32(pos + 18, true);
    const nameLen = dv.getUint16(pos + 26, true);
    const extraLen = dv.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (name === targetPath) {
      const slice = bytes.subarray(dataStart, dataEnd);
      if (method === 0) return new TextDecoder('utf-8').decode(slice);
      if (method === 8) {
        const raw = await inflateRawBytes(slice);
        return new TextDecoder('utf-8').decode(raw);
      }
      throw new Error('Compressão .docx não suportada.');
    }
    pos = dataEnd;
  }
  return '';
}

function docxXmlToHtml(xmlStr) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlStr, 'application/xml');
  const paragraphs = Array.from(xml.getElementsByTagNameNS('*', 'p'));
  const htmlParts = [];
  for (const p of paragraphs) {
    const pStyle = p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttribute('w:val')
      || p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttribute('val') || '';
    const runs = Array.from(p.getElementsByTagNameNS('*', 'r'));
    let lineHtml = '';
    for (const r of runs) {
      const texts = Array.from(r.getElementsByTagNameNS('*', 't')).map((t) => t.textContent || '').join('');
      if (!texts) continue;
      let seg = escapeHtml(texts);
      if (r.getElementsByTagNameNS('*', 'b').length) seg = `<strong>${seg}</strong>`;
      if (r.getElementsByTagNameNS('*', 'i').length) seg = `<em>${seg}</em>`;
      if (r.getElementsByTagNameNS('*', 'u').length) seg = `<u>${seg}</u>`;
      lineHtml += seg;
    }
    if (!lineHtml.trim()) continue;
    if (/Heading1|T[ií]tulo1/i.test(pStyle)) htmlParts.push(`<h1>${lineHtml}</h1>`);
    else if (/Heading2|T[ií]tulo2/i.test(pStyle)) htmlParts.push(`<h2>${lineHtml}</h2>`);
    else if (/Heading3|T[ií]tulo3/i.test(pStyle)) htmlParts.push(`<h3>${lineHtml}</h3>`);
    else htmlParts.push(`<p>${lineHtml}</p>`);
  }
  return htmlParts.join('') || '<p><br></p>';
}

export async function importDocumentFile(file) {
  const name = String(file?.name || 'Documento Importado');
  const baseTitle = name.replace(/\.[^.]+$/, '') || 'Documento Importado';
  const ext = (name.split('.').pop() || '').toLowerCase();

  if (ext === 'docx') {
    const ab = await file.arrayBuffer();
    const xmlStr = await extractZipEntryText(ab, 'word/document.xml');
    if (!xmlStr) throw new Error('Não foi possível ler word/document.xml neste arquivo .docx.');
    return { title: baseTitle, html: docxXmlToHtml(xmlStr) };
  }

  const text = await file.text();
  if (ext === 'html' || ext === 'htm') {
    const tpl = document.createElement('template');
    tpl.innerHTML = text;
    const body = tpl.content.querySelector('main, body');
    return { title: baseTitle, html: (body ? body.innerHTML : text) || '<p><br></p>' };
  }
  if (ext === 'md' || ext === 'markdown') {
    return { title: baseTitle, html: markdownToHtml(text) };
  }
  const paragraphs = text.replace(/\r\n/g, '\n').split(/\n{2,}/)
    .map((b) => `<p>${escapeHtml(b).replace(/\n/g, '<br>')}</p>`).join('');
  return { title: baseTitle, html: paragraphs || '<p><br></p>' };
}

/* ---------- Exportação (PDF/Impressão, DOCX/DOC, HTML, Markdown, TXT) ---------- */
function buildPrintCss(doc) {
  const cfg = doc.pageConfig || defaultDocPageConfig();
  const paper = PAPER_SIZES[cfg.paper] || PAPER_SIZES.a4;
  const sizeCss = cfg.orientation === 'landscape' ? `${paper.heightMm}mm ${paper.widthMm}mm` : `${paper.widthMm}mm ${paper.heightMm}mm`;
  const m = cfg.margins || { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
  const theme = DOC_THEMES.find((t) => t.id === cfg.docTheme) || DOC_THEMES[0];
  return `
    @page { size: ${sizeCss}; margin: ${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm; }
    body { font-family: ${theme.font}; font-size: 12pt; line-height: 1.6; color: #111827; background: ${cfg.pageColor || '#ffffff'}; }
    h1, h2, h3, h4 { font-family: ${theme.headingFont}; color: ${theme.accent}; }
    blockquote { margin: 10px 0; padding: 8px 14px; border-left: 3.5px solid ${theme.accent}; background: #f8fafc; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; }
    th, td { border: 1px solid #94a3b8; padding: 6px 9px; text-align: left; }
    th { background: #eef2f7; }
    img { max-width: 100%; height: auto; }
    .we-page-break { page-break-after: always; break-after: page; border: 0; height: 0; }
    .doc-hf { font-size: 9.5pt; color: #64748b; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 14px; }
    .doc-ft { font-size: 9.5pt; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 4px; margin-top: 18px; }
  `;
}

export function buildExportHtml(doc) {
  const cfg = doc.pageConfig || defaultDocPageConfig();
  const title = escapeHtml(doc.title || 'Estudo Bíblico');
  const footnotesHtml = (doc.footnotes || []).length
    ? `<section class="doc-ft"><strong>Notas de Rodapé</strong><ol>${doc.footnotes.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ol></section>`
    : '';
  const endnotesHtml = (doc.endnotes || []).length
    ? `<section class="doc-ft"><strong>Notas de Fim</strong><ol>${doc.endnotes.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ol></section>`
    : '';
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8" /><title>${title}</title><style>${buildPrintCss(doc)}</style></head><body>` +
    (cfg.headerText ? `<header class="doc-hf">${escapeHtml(cfg.headerText)}</header>` : '') +
    `<main>${doc.html || '<p></p>'}</main>` +
    footnotesHtml + endnotesHtml +
    (cfg.footerText ? `<footer class="doc-ft">${escapeHtml(cfg.footerText)}</footer>` : '') +
    `</body></html>`;
}

function safeFileSlug(title) {
  return String(title || 'estudo_biblico').replace(/[^\wÀ-ÿ-]+/g, '_').slice(0, 52) || 'estudo_biblico';
}

export function exportDocToWord(doc) {
  const html = buildExportHtml(doc);
  return triggerFileDownload(`${safeFileSlug(doc.title)}.doc`, `\ufeff${html}`, 'application/msword;charset=utf-8');
}

export function exportDocToHtml(doc) {
  return triggerFileDownload(`${safeFileSlug(doc.title)}.html`, buildExportHtml(doc), 'text/html;charset=utf-8');
}

export function exportDocToMarkdown(doc) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(doc.html || '');
  const lines = [`# ${doc.title || 'Estudo Bíblico'}`, ''];
  const walk = (node) => {
    if (node.nodeType === 3) return node.textContent || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    const inner = Array.from(node.childNodes).map(walk).join('');
    if (tag === 'h1') return `# ${inner.trim()}\n\n`;
    if (tag === 'h2') return `## ${inner.trim()}\n\n`;
    if (tag === 'h3') return `### ${inner.trim()}\n\n`;
    if (tag === 'h4') return `#### ${inner.trim()}\n\n`;
    if (tag === 'strong' || tag === 'b') return `**${inner}**`;
    if (tag === 'em' || tag === 'i') return `*${inner}*`;
    if (tag === 'blockquote') return `> ${inner.trim()}\n\n`;
    if (tag === 'li') return `- ${inner.trim()}\n`;
    if (tag === 'ul' || tag === 'ol') return `${inner}\n`;
    if (tag === 'p' || tag === 'div') return `${inner.trim()}\n\n`;
    if (tag === 'br') return '\n';
    return inner;
  };
  lines.push(Array.from(tpl.content.childNodes).map(walk).join('').replace(/\n{3,}/g, '\n\n').trim());
  return triggerFileDownload(`${safeFileSlug(doc.title)}.md`, `${lines.join('\n')}\n`, 'text/markdown;charset=utf-8');
}

export function exportDocToTxt(doc) {
  const plain = `${doc.title || 'Estudo Bíblico'}\n${'='.repeat(32)}\n\n${stripHtmlToPlain(doc.html || '')}\n`;
  return triggerFileDownload(`${safeFileSlug(doc.title)}.txt`, plain, 'text/plain;charset=utf-8');
}

export function printOrExportPdf(doc, { onToast = () => {} } = {}) {
  let printRoot = document.getElementById('exg-study-print-root');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'exg-study-print-root';
    document.body.appendChild(printRoot);
  }
  const cfg = doc.pageConfig || defaultDocPageConfig();
  printRoot.innerHTML = `
    <style>${buildPrintCss(doc)}</style>
    ${cfg.headerText ? `<div class="doc-hf">${escapeHtml(cfg.headerText)}</div>` : ''}
    <div class="ese-print-content">${doc.html || ''}</div>
    ${(doc.footnotes || []).length ? `<div class="doc-ft"><strong>Notas de Rodapé</strong><ol>${doc.footnotes.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ol></div>` : ''}
    ${cfg.footerText ? `<div class="doc-ft">${escapeHtml(cfg.footerText)}</div>` : ''}
  `;
  const prevTitle = document.title;
  document.title = doc.title || 'Estudo Bíblico';
  document.body.classList.add('exg-printing-study');

  const cleanup = () => {
    document.body.classList.remove('exg-printing-study');
    document.title = prevTitle;
    if (printRoot) printRoot.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  try {
    if (typeof window.print === 'function') {
      window.setTimeout(() => {
        try { window.print(); } catch (_) { cleanup(); exportDocToHtml(doc); onToast('Impressão indisponível; salvo em HTML pronto para PDF.'); }
      }, 60);
      window.setTimeout(() => { if (document.body.classList.contains('exg-printing-study')) cleanup(); }, 15000);
    } else {
      cleanup();
      exportDocToHtml(doc);
      onToast('Documento salvo em HTML pronto para imprimir/PDF.');
    }
  } catch (_) {
    cleanup();
    exportDocToHtml(doc);
    onToast('Documento salvo em HTML pronto para imprimir/PDF.');
  }
}
