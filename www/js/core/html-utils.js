// Utilitários puros de texto/HTML (camada domain, lote A19).
// Fonte única para telas novas e migradas: sem DOM, sem bridge, sem rede.
// Entrada: valores quaisquer (convertidos para texto). Saída: texto seguro
// ou normalizado. Nenhuma função lança erro por entrada vazia/inválida.

/** Escapa texto para inserção segura em HTML e em atributos. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Remove marcação HTML e devolve texto corrido com espaços normalizados. */
export function stripHtmlToText(value) {
  return String(value ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Decodifica entidades HTML de texto vindo de API (ex.: título do
 * YouTube com &quot; vira "). Sem DOM: nomeadas comuns + numéricas. */
export function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => { const n = parseInt(h, 16); return n <= 0x10FFFF ? String.fromCodePoint(n) : m; })
    .replace(/&#(\d+);/g, (m, d) => { const n = Number(d); return n <= 0x10FFFF ? String.fromCodePoint(n) : m; })
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

/** Dobra acentos/caixa para busca e comparação (ex.: "Gênesis" -> "genesis"). */
export function normalizeAsciiFold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Formata tamanho em bytes (mesma régua de formats/offline-cache.js). */
export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/** Verdadeiro para código Strong grego/hebraico (ex.: G1, H7225, G3056a). */
export function isStrongCode(value) {
  return /^[GH]\s*0*\d+[a-z]?$/i.test(String(value ?? '').trim());
}
