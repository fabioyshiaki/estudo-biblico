/**
 * Modelos, Estilos, Sumário Automático e Motor de Impressão / Salvar PDF
 * para a aplicação "Estudo" da Exegese (v1.0).
 */

export const STUDY_TEMPLATES = Object.freeze([
  {
    id: 'blank',
    label: 'Em branco',
    html: '<p><br></p>'
  },
  {
    id: 'exegetical',
    label: 'Estudo Exegético Completo',
    html:
      '<h1>Título do Estudo Exegético</h1>' +
      '<p><strong>Texto-base:</strong> (Insira a passagem pelo botão Bíblia)</p>' +
      '<h2>1. Contexto Histórico e Literário</h2><p>Autor, destinatários, época e propósito do livro.</p>' +
      '<h2>2. Análise Estrutural e Sintática</h2><p>Divisões do texto, conectores lógicos e paralelismos.</p>' +
      '<h2>3. Estudo de Termos no Original (Hebraico / Grego)</h2>' +
      '<table><thead><tr><th>Termo</th><th>Strong / Lema</th><th>Sentido no Contexto</th></tr></thead>' +
      '<tbody><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table>' +
      '<h2>4. Síntese Teológica e Referências Cruzadas</h2><p>Conexões com o restante das Escrituras.</p>' +
      '<h2>5. Aplicação Prática</h2><p>Implicações para a fé e a vida cristã.</p>'
  },
  {
    id: 'sermon',
    label: 'Esboço de Sermão / Pregação',
    html:
      '<h1>Tema da Mensagem</h1>' +
      '<p><strong>Texto principal:</strong> &nbsp; | &nbsp; <strong>Objetivo:</strong> &nbsp;</p>' +
      '<h2>Introdução</h2><p>Gancho inicial, contexto da passagem e proposição central.</p>' +
      '<h2>1. Primeiro Ponto</h2><p>Explicação bíblica, ilustração e aplicação.</p>' +
      '<h2>2. Segundo Ponto</h2><p>Explicação bíblica, ilustração e aplicação.</p>' +
      '<h2>3. Terceiro Ponto</h2><p>Explicação bíblica, ilustração e aplicação.</p>' +
      '<h2>Conclusão e Apelo</h2><p>Síntese final e chamado prático.</p>'
  },
  {
    id: 'thematic',
    label: 'Estudo Temático / Doutrinário',
    html:
      '<h1>Doutrina / Tema</h1>' +
      '<h2>1. Definição Bíblica</h2><p>Resumo claro do conceito.</p>' +
      '<h2>2. No Antigo Testamento</h2><ul><li>Passagem e observação</li></ul>' +
      '<h2>3. No Novo Testamento</h2><ul><li>Passagem e observação</li></ul>' +
      '<h2>4. Síntese e Perguntas para Discussão</h2><ol><li>Pergunta 1</li></ol>'
  }
]);

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function stripHtmlToPlain(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|blockquote|h[1-6]|tr)>/gi, '\n');
  return String(tpl.content.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function ensureStudyEditorStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-study-editor-styles')) return;

  const st = document.createElement('style');
  st.id = 'exg-study-editor-styles';
  st.textContent = `
    .ese-shell {
      display: flex;
      height: 100%;
      width: 100%;
      min-height: 0;
      background: var(--bg-app);
      color: var(--text-main);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .ese-sidebar {
      width: 264px;
      min-width: 220px;
      max-width: 84vw;
      border-right: 1px solid var(--border);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      min-height: 0;
      flex-shrink: 0;
    }
    .ese-sidebar.is-hidden {
      display: none;
    }
    @media (max-width: 780px) {
      .ese-shell {
        position: relative;
      }
      .ese-sidebar {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        z-index: 25;
        width: min(300px, 85vw);
        box-shadow: 12px 0 36px rgba(0, 0, 0, 0.28);
      }
    }
    .ese-side-head {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
    }
    .ese-side-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .ese-input {
      min-height: 32px;
      padding: 3px 9px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.6px;
      box-sizing: border-box;
    }
    .ese-select {
      min-height: 30px;
      padding: 2px 6px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      box-sizing: border-box;
      flex-shrink: 0;
    }
    .ese-list {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ese-doc-card {
      width: 100%;
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-family: inherit;
    }
    .ese-doc-card.is-active {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .ese-doc-title {
      font-size: 13.2px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ese-doc-meta {
      font-size: 11px;
      color: var(--text-muted);
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
    .ese-main {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .ese-ribbon {
      display: flex;
      flex-direction: column;
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .ese-ribbon-row {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 5px 8px;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      border-bottom: 1px solid var(--border);
    }
    .ese-ribbon-row:last-child {
      border-bottom: 0;
    }
    .ese-btn {
      min-height: 30px;
      min-width: 30px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }
    .ese-btn.is-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text, #fff);
    }
    .ese-btn.is-active {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--accent);
    }
    .ese-sep {
      width: 1px;
      height: 20px;
      background: var(--border);
      margin: 0 2px;
      flex-shrink: 0;
    }
    .ese-color-wrap {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 0 6px;
      min-height: 30px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      font-size: 11.6px;
      font-weight: 700;
      flex-shrink: 0;
      cursor: pointer;
    }
    .ese-color-wrap input[type="color"] {
      width: 18px;
      height: 18px;
      border: 0;
      padding: 0;
      background: transparent;
      cursor: pointer;
    }
    .ese-findbar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-app);
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .ese-findbar.hidden {
      display: none;
    }
    .ese-workspace {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: 16px 14px 44px;
      background: var(--bg-app);
      -webkit-overflow-scrolling: touch;
    }
    .ese-page {
      margin: 0 auto;
      width: 100%;
      max-width: 820px;
      min-height: 760px;
      padding: 28px 30px 48px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      box-shadow: 0 6px 24px rgba(0, 0, 0, 0.08);
      box-sizing: border-box;
      transform-origin: top center;
    }
    .ese-page.is-a4 {
      max-width: 794px;
      min-height: 1122px;
      padding: 46px 52px 56px;
      background: #ffffff;
      color: #181a1f;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16);
    }
    @media (max-width: 640px) {
      .ese-page,
      .ese-page.is-a4 {
        padding: 18px 16px 36px;
      }
    }
    .ese-doc-header {
      border-bottom: 1.5px solid var(--border);
      padding-bottom: 10px;
      margin-bottom: 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ese-doc-title-inp {
      width: 100%;
      border: 0;
      background: transparent;
      color: inherit;
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: 25px;
      font-weight: 800;
      line-height: 1.25;
      padding: 0;
      outline: none;
    }
    .ese-doc-meta-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ese-doc-sub-inp {
      flex: 1 1 160px;
      border: 0;
      background: transparent;
      color: var(--text-muted);
      font-size: 12.6px;
      padding: 2px 0;
      outline: none;
    }
    .ese-page.is-a4 .ese-doc-sub-inp {
      color: #555c66;
    }
    .ese-canvas {
      min-height: 520px;
      outline: none;
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: 16px;
      line-height: 1.68;
      word-break: break-word;
    }
    .ese-canvas h1 { font-size: 1.72em; margin: 0.7em 0 0.35em; line-height: 1.25; }
    .ese-canvas h2 { font-size: 1.38em; margin: 0.8em 0 0.35em; line-height: 1.3; border-bottom: 1px solid rgba(128, 128, 128, 0.22); padding-bottom: 3px; }
    .ese-canvas h3 { font-size: 1.15em; margin: 0.7em 0 0.25em; line-height: 1.35; }
    .ese-canvas p { margin: 0 0 0.65em; }
    .ese-canvas blockquote {
      margin: 10px 0;
      padding: 9px 14px;
      border-left: 3.5px solid #274c77;
      background: rgba(39, 76, 119, 0.07);
      border-radius: 6px;
    }
    .ese-canvas pre {
      margin: 10px 0;
      padding: 10px 12px;
      border-radius: 8px;
      background: rgba(128, 128, 128, 0.12);
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.9em;
      overflow-x: auto;
    }
    .ese-canvas table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: 0.94em;
    }
    .ese-canvas th,
    .ese-canvas td {
      border: 1px solid rgba(120, 126, 136, 0.45);
      padding: 7px 9px;
      text-align: left;
      vertical-align: top;
      min-width: 56px;
    }
    .ese-canvas th {
      background: rgba(39, 76, 119, 0.11);
      font-weight: 700;
    }
    .ese-canvas img {
      max-width: 100%;
      height: auto;
      border-radius: 6px;
      margin: 8px 0;
      display: block;
    }
    .ese-callout {
      margin: 10px 0;
      padding: 10px 13px;
      border-radius: 8px;
      border-left: 4px solid #2563eb;
      background: rgba(37, 99, 235, 0.08);
    }
    .ese-callout--warn {
      border-left-color: #d97706;
      background: rgba(217, 119, 6, 0.1);
    }
    .ese-callout--orig {
      border-left-color: #7c3aed;
      background: rgba(124, 58, 237, 0.09);
    }
    .ese-page-break {
      border: 0;
      border-top: 2px dashed rgba(120, 126, 136, 0.55);
      margin: 20px 0;
      position: relative;
      page-break-after: always;
      break-after: page;
    }
    .ese-status {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      border-top: 1px solid var(--border);
      background: var(--bg-surface);
      font-size: 11.4px;
      color: var(--text-muted);
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    /* Isolamento exclusivo para Impressão e Salvar em PDF (@media print) */
    #exg-study-print-root {
      display: none;
    }
    @media print {
      @page {
        size: A4 portrait;
        margin: 16mm 15mm 18mm 15mm;
      }
      body.exg-printing-study > *:not(#exg-study-print-root) {
        display: none !important;
      }
      body.exg-printing-study {
        background: #ffffff !important;
        color: #111111 !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      body.exg-printing-study #exg-study-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        background: #ffffff !important;
        color: #111111 !important;
        font-family: Georgia, 'Noto Serif', serif !important;
        font-size: 11.5pt !important;
        line-height: 1.58 !important;
      }
      #exg-study-print-root .ese-print-hdr {
        border-bottom: 1.5pt solid #274c77;
        padding-bottom: 8pt;
        margin-bottom: 14pt;
      }
      #exg-study-print-root .ese-print-title {
        font-size: 20pt;
        font-weight: 800;
        margin: 0 0 4pt;
        color: #111111;
      }
      #exg-study-print-root .ese-print-meta {
        font-size: 9.5pt;
        color: #4b5563;
      }
      #exg-study-print-root h1 { font-size: 16pt; margin: 14pt 0 6pt; page-break-after: avoid; }
      #exg-study-print-root h2 { font-size: 13.5pt; margin: 12pt 0 5pt; border-bottom: 0.75pt solid #d1d5db; padding-bottom: 2pt; page-break-after: avoid; }
      #exg-study-print-root h3 { font-size: 11.8pt; margin: 10pt 0 4pt; page-break-after: avoid; }
      #exg-study-print-root blockquote {
        margin: 8pt 0;
        padding: 7pt 11pt;
        border-left: 3pt solid #274c77;
        background: #f5f7fa;
        page-break-inside: avoid;
      }
      #exg-study-print-root table {
        width: 100%;
        border-collapse: collapse;
        margin: 10pt 0;
        page-break-inside: auto;
      }
      #exg-study-print-root th,
      #exg-study-print-root td {
        border: 0.75pt solid #9ca3af;
        padding: 5pt 7pt;
        text-align: left;
      }
      #exg-study-print-root th {
        background: #eef2f7;
      }
      #exg-study-print-root img {
        max-width: 100%;
        height: auto;
        page-break-inside: avoid;
      }
      #exg-study-print-root .ese-page-break {
        border: 0 !important;
        margin: 0 !important;
        height: 0 !important;
        page-break-after: always !important;
        break-after: page !important;
      }
    }
  `;
  document.head.appendChild(st);
}

export function buildAutoTocHtml(editorEl) {
  if (!editorEl) return '';
  const headings = Array.from(editorEl.querySelectorAll('h1, h2, h3'));
  if (!headings.length) return '';

  const rows = headings.map((h) => {
    const level = Number(h.tagName.slice(1)) || 2;
    const indent = (level - 1) * 14;
    const txt = String(h.textContent || '').trim();
    if (!txt) return '';
    return `<li style="margin-left:${indent}px;list-style:none;padding:2px 0;">&bull; ${escapeHtml(txt)}</li>`;
  }).filter(Boolean);

  if (!rows.length) return '';
  return (
    '<div class="ese-callout" data-auto-toc="1">' +
      '<strong>Sumário do Estudo</strong>' +
      `<ul style="margin:6px 0 0;padding:0;">${rows.join('')}</ul>` +
    '</div><p><br></p>'
  );
}

export function buildStandaloneStudyDocumentHtml(study) {
  const title = escapeHtml((study && study.title) || 'Estudo Bíblico');
  const author = escapeHtml((study && study.author) || '');
  const subtitle = escapeHtml((study && study.subtitle) || '');
  const dateStr = new Date((study && study.updatedAt) || Date.now()).toLocaleDateString('pt-BR');
  const metaParts = [subtitle, author ? `Autor: ${author}` : '', `Data: ${dateStr}`].filter(Boolean).join(' • ');
  const bodyHtml = (study && study.html) || '<p></p>';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: Georgia, 'Noto Serif', serif; font-size: 12pt; line-height: 1.62; color: #16181d; max-width: 780px; margin: 24px auto; padding: 0 18px; }
  .doc-head { border-bottom: 2px solid #274c77; padding-bottom: 10px; margin-bottom: 18px; }
  .doc-head h1 { margin: 0 0 4px; font-size: 22pt; }
  .doc-meta { font-size: 10pt; color: #4b5563; }
  h2 { border-bottom: 1px solid #d1d5db; padding-bottom: 3px; }
  blockquote { margin: 10px 0; padding: 8px 14px; border-left: 3.5px solid #274c77; background: #f5f7fa; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  th, td { border: 1px solid #9ca3af; padding: 6px 9px; text-align: left; }
  th { background: #eef2f7; }
  img { max-width: 100%; height: auto; }
  .ese-page-break { page-break-after: always; break-after: page; border: 0; }
</style>
</head>
<body>
  <header class="doc-head">
    <h1>${title}</h1>
    ${metaParts ? `<div class="doc-meta">${metaParts}</div>` : ''}
  </header>
  <main>${bodyHtml}</main>
</body>
</html>`;
}

export function triggerFileDownload(fileName, content, mimeType) {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1800);
    return true;
  } catch (err) {
    return false;
  }
}

export function exportStudyToWordDoc(study) {
  const safe = ((study && study.title) || 'estudo_biblico').replace(/[^\wÀ-ÿ-]+/g, '_').slice(0, 52);
  const html = buildStandaloneStudyDocumentHtml(study);
  return triggerFileDownload(`${safe}.doc`, `\ufeff${html}`, 'application/msword;charset=utf-8');
}

export function exportStudyToHtml(study) {
  const safe = ((study && study.title) || 'estudo_biblico').replace(/[^\wÀ-ÿ-]+/g, '_').slice(0, 52);
  const html = buildStandaloneStudyDocumentHtml(study);
  return triggerFileDownload(`${safe}.html`, html, 'text/html;charset=utf-8');
}

export function exportStudyToMarkdown(study) {
  const safe = ((study && study.title) || 'estudo_biblico').replace(/[^\wÀ-ÿ-]+/g, '_').slice(0, 52);
  const title = (study && study.title) || 'Estudo Bíblico';
  const plain = stripHtmlToPlain((study && study.html) || '');
  const md = `# ${title}\n\n${plain}\n`;
  return triggerFileDownload(`${safe}.md`, md, 'text/markdown;charset=utf-8');
}

/**
 * Aciona impressão nativa / Salvar como PDF usando a folha de impressão isolada (`#exg-study-print-root`).
 * No Android WebView (Capacitor) e em navegadores desktop, abre o seletor nativo de
 * "Salvar como PDF" e impressoras conectadas.
 */
export function printOrSaveStudyAsPdf(study, { onToast = () => {} } = {}) {
  ensureStudyEditorStyles();

  let printRoot = document.getElementById('exg-study-print-root');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'exg-study-print-root';
    document.body.appendChild(printRoot);
  }

  const title = escapeHtml((study && study.title) || 'Estudo Bíblico');
  const subtitle = escapeHtml((study && study.subtitle) || '');
  const author = escapeHtml((study && study.author) || '');
  const dateStr = new Date((study && study.updatedAt) || Date.now()).toLocaleDateString('pt-BR');
  const metaParts = [subtitle, author ? `Autor: ${author}` : '', dateStr].filter(Boolean).join(' • ');

  printRoot.innerHTML = `
    <header class="ese-print-hdr">
      <h1 class="ese-print-title">${title}</h1>
      ${metaParts ? `<div class="ese-print-meta">${metaParts}</div>` : ''}
    </header>
    <div class="ese-print-content">${(study && study.html) || ''}</div>
  `;

  const prevTitle = document.title;
  document.title = (study && study.title) ? String(study.title) : 'Estudo Bíblico';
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
        try {
          window.print();
        } catch (err) {
          cleanup();
          exportStudyToHtml(study);
          onToast('Impressão indisponível neste dispositivo; documento salvo em HTML pronto para PDF.');
        }
      }, 60);
      // Limpeza de segurança caso o WebView não dispare `afterprint`
      window.setTimeout(() => {
        if (document.body.classList.contains('exg-printing-study')) {
          cleanup();
        }
      }, 15000);
    } else {
      cleanup();
      exportStudyToHtml(study);
      onToast('Documento exportado em HTML pronto para imprimir/PDF.');
    }
  } catch (err) {
    cleanup();
    exportStudyToHtml(study);
    onToast('Documento exportado em HTML pronto para imprimir/PDF.');
  }
}

// FIM exegesis-study-export.js
