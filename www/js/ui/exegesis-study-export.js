/**
 * Utilitários vivos do Editor de Texto (Estudo): escape de HTML, texto
 * puro a partir de HTML e download de arquivo gerado. O restante deste
 * arquivo (modelos, estilos injetados, sumário automático, documento
 * avulso, exportadores antigos e impressão) era código morto sem
 * importadores — removido no lote A22a (19/12/2026); a exportação e a
 * impressão atuais moram em word-editor/word-io.js.
 */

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

// FIM exegesis-study-export.js
