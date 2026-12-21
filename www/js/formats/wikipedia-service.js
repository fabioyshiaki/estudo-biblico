/**
 * Serviço da Wikipédia (PT-BR) integrado à área de Dicionários — v1.0.
 * - Pesquisa artigos via MediaWiki API pública (`pt.wikipedia.org/w/api.php`, CORS `origin=*`).
 * - Carrega o artigo completo em HTML limpo, adaptado aos temas do aplicativo, com suporte
 *   a imagens ampliáveis (`.dct-img`), links internos navegáveis dentro do próprio dicionário
 *   (`data-wiki-title`) e subtítulos compatíveis com o ajuste de tamanho de epígrafe/subtítulo.
 * - Mantém histórico recente e último conjunto de resultados para navegação `<` / `>`.
 */

export const WIKIPEDIA_DICT_PATH = 'virtual://wikipedia/pt';

export const WIKIPEDIA_DICT_MODULE = Object.freeze({
  id: -9001,
  path: WIKIPEDIA_DICT_PATH,
  fileName: 'wikipedia-pt',
  abbr: 'Wikipédia',
  title: 'Wikipédia (PT-BR • Enciclopédia Online)',
  description: 'Pesquisa e leitura de artigos na Wikipédia em Português',
  language: 'pt',
  resourceKind: 'dictionary',
  formatId: 'wikipedia_virtual',
  hasStrongs: false,
  isFavorite: false,
  isVirtualDictionary: true,
  isWikipedia: true
});

const WIKI_API_BASE = 'https://pt.wikipedia.org/w/api.php';
const WIKI_RECENT_KEY = 'estudo_biblico_wiki_recent_v1';
const MAX_RECENT = 40;
const ARTICLE_CACHE_LIMIT = 24;

const articleCache = new Map();
export function clearWikipediaCache() { articleCache.clear(); }
let lastSearchTitles = [];

export function isWikipediaModule(modOrPath) {
  if (!modOrPath) return false;
  if (typeof modOrPath === 'string') {
    return modOrPath.trim() === WIKIPEDIA_DICT_PATH;
  }
  return Boolean(modOrPath.isWikipedia || modOrPath.path === WIKIPEDIA_DICT_PATH);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripSnippetHtml(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getWikipediaRecentTitles() {
  try {
    const raw = window.localStorage.getItem(WIKI_RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? { title: item, snippet: '' } : item))
      .filter((item) => item && typeof item.title === 'string' && item.title.trim());
  } catch (err) {
    return [];
  }
}

export function recordWikipediaRecent(title, snippet = '') {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return;
  const cleanSnippet = String(snippet || '').trim();
  try {
    const prev = getWikipediaRecentTitles();
    const filtered = prev.filter((it) => it.title.toLowerCase() !== cleanTitle.toLowerCase());
    const next = [{ title: cleanTitle, snippet: cleanSnippet }, ...filtered].slice(0, MAX_RECENT);
    window.localStorage.setItem(WIKI_RECENT_KEY, JSON.stringify(next));
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

export function getWikipediaNavigationList() {
  if (lastSearchTitles.length) return lastSearchTitles.slice();
  return getWikipediaRecentTitles().map((it) => it.title);
}

export function setWikipediaSearchList(titles) {
  const clean = (Array.isArray(titles) ? titles : [])
    .map((t) => String(t || '').trim())
    .filter(Boolean);
  if (clean.length) {
    lastSearchTitles = Array.from(new Set(clean));
  }
}

export function ensureWikipediaArticleStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('wiki-article-styles')) return;

  const st = document.createElement('style');
  st.id = 'wiki-article-styles';
  st.textContent = `
    .wiki-article-body {
      line-height: var(--reader-line-height, 1.72);
      word-break: break-word;
    }
    .wiki-article-body p {
      margin: 0 0 0.85em;
    }
    .wiki-article-body h2,
    .wiki-article-body h3,
    .wiki-article-body h4 {
      margin: 1.15em 0 0.45em;
      font-weight: 700;
      color: var(--text-main);
      line-height: 1.32;
    }
    .wiki-article-body h2 {
      padding-bottom: 4px;
      border-bottom: 1px solid var(--border);
    }
    .wiki-article-body ul,
    .wiki-article-body ol {
      margin: 0 0 0.85em;
      padding-left: 1.4em;
    }
    .wiki-article-body li {
      margin-bottom: 0.28em;
    }
    .wiki-article-body table.infobox,
    .wiki-article-body table.wikitable {
      width: 100% !important;
      max-width: 100% !important;
      float: none !important;
      margin: 10px 0 14px !important;
      border-collapse: collapse;
      font-size: 0.88em;
      border: 1px solid var(--border);
      background: var(--bg-app);
      display: block;
      overflow-x: auto;
    }
    .wiki-article-body table.infobox th,
    .wiki-article-body table.infobox td,
    .wiki-article-body table.wikitable th,
    .wiki-article-body table.wikitable td {
      padding: 6px 8px;
      border: 1px solid var(--border);
      text-align: left;
      vertical-align: top;
      color: var(--text-main);
      background: transparent !important;
    }
    .wiki-article-body figure,
    .wiki-article-body .thumb {
      margin: 10px 0 14px;
      padding: 8px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      text-align: center;
    }
    .wiki-article-body img.dct-img {
      max-width: 100%;
      height: auto;
      border-radius: 6px;
      cursor: zoom-in;
    }
    .wiki-article-body figcaption,
    .wiki-article-body .thumbcaption {
      margin-top: 6px;
      font-size: 0.82em;
      color: var(--text-muted);
      line-height: 1.38;
    }
    .wiki-article-body blockquote {
      margin: 0.8em 0;
      padding: 8px 12px;
      border-left: 3px solid var(--accent);
      background: var(--bg-app);
      border-radius: 0 8px 8px 0;
    }
    .wiki-internal-link {
      color: var(--accent);
      text-decoration: underline dotted;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    .wiki-source-footer {
      margin-top: 18px;
      padding-top: 12px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-family: var(--font-ui);
      font-size: 12px;
      color: var(--text-muted);
    }
    .wiki-source-link {
      color: var(--accent);
      font-weight: 600;
      text-decoration: none;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Pesquisa artigos na Wikipédia em Português.
 */
export async function searchWikipediaPt(query, { offset = 0, limit = 25, signal = null } = {}) {
  const clean = String(query || '').trim();
  if (!clean) {
    return { items: [], total: 0, hasMore: false };
  }

  const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(Number(limit) || 25)));

  const params = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: clean,
    srlimit: String(safeLimit),
    sroffset: String(safeOffset),
    srprop: 'snippet|wordcount',
    utf8: '1',
    format: 'json',
    origin: '*'
  });

  const resp = await fetch(`${WIKI_API_BASE}?${params.toString()}`, {
    method: 'GET',
    signal: signal || undefined
  });
  if (!resp.ok) {
    throw new Error(`Falha ao pesquisar na Wikipédia (HTTP ${resp.status}).`);
  }

  const data = await resp.json();
  const rawList = Array.isArray(data && data.query && data.query.search)
    ? data.query.search
    : [];
  const total = Number(data && data.query && data.query.searchinfo && data.query.searchinfo.totalhits) || rawList.length;
  const hasMore = Boolean(data && data.continue && Number.isFinite(Number(data.continue.sroffset)));

  const items = rawList
    .map((row) => ({
      title: String(row && row.title ? row.title : '').trim(),
      pageid: Number(row && row.pageid) || 0,
      snippet: stripSnippetHtml(row && row.snippet ? row.snippet : '')
    }))
    .filter((it) => Boolean(it.title));

  if (safeOffset === 0 && items.length) {
    setWikipediaSearchList(items.map((it) => it.title));
  } else if (items.length) {
    setWikipediaSearchList([...lastSearchTitles, ...items.map((it) => it.title)]);
  }

  return { items, total, hasMore };
}

function sanitizeWikipediaHtml(rawHtml, pageTitle) {
  if (typeof document === 'undefined') return String(rawHtml || '');

  const tpl = document.createElement('template');
  tpl.innerHTML = String(rawHtml || '');
  const root = tpl.content;

  // Remove elementos auxiliares, caixas de navegação, scripts e estilos embutidos
  const removeSelectors = [
    'script',
    'style',
    'link',
    'meta',
    '.mw-editsection',
    '.mw-empty-elt',
    '.navbox',
    '.vertical-navbox',
    '.sistersitebox',
    '.ambox',
    '.ombox',
    '.tmbox',
    '.cmbox',
    '.mbox-small',
    '.noprint',
    '.catlinks',
    '.mw-jump-link',
    '.toc',
    '#toc',
    '.hatnote .mw-selflink',
    'table.metadata',
    'sup.noprint'
  ];
  root.querySelectorAll(removeSelectors.join(', ')).forEach((el) => el.remove());

  // Remove estilos inline de cores/fundos que quebram o modo escuro/sépia do app
  root.querySelectorAll('[style]').forEach((el) => {
    const tag = el.tagName;
    if (tag === 'IMG') return;
    el.removeAttribute('style');
  });
  root.querySelectorAll('[bgcolor], [color]').forEach((el) => {
    el.removeAttribute('bgcolor');
    el.removeAttribute('color');
  });

  // Normaliza imagens para HTTPS e ativa zoom no lightbox do dicionário
  root.querySelectorAll('img').forEach((img) => {
    let src = img.getAttribute('src') || '';
    if (src.startsWith('//')) src = `https:${src}`;
    else if (src.startsWith('/')) src = `https://pt.wikipedia.org${src}`;
    if (!src) {
      img.remove();
      return;
    }
    const w = Number(img.getAttribute('width')) || 0;
    const h = Number(img.getAttribute('height')) || 0;
    if ((w > 0 && w <= 22) && (h > 0 && h <= 22)) {
      img.remove();
      return;
    }
    img.setAttribute('src', src);
    img.removeAttribute('srcset');
    img.setAttribute('loading', 'lazy');
    img.classList.add('dct-img');
  });

  // Converte links internos /wiki/... em links navegáveis no próprio dicionário
  const ignoredNs = /^(?:ficheiro|arquivo|file|image|imagem|categoria|category|especial|special|ajuda|help|predefinicao|predefinição|template|wikipedia|wikipédia|portal|anexo|modulo|módulo|mediawiki|discussao|discussão):/i;
  root.querySelectorAll('a').forEach((a) => {
    const href = String(a.getAttribute('href') || '').trim();
    if (!href) return;

    if (href.startsWith('#')) {
      // Notas e âncoras internas
      a.replaceWith(document.createTextNode(a.textContent || ''));
      return;
    }

    if (href.startsWith('/wiki/')) {
      let decoded = '';
      try {
        decoded = decodeURIComponent(href.slice('/wiki/'.length).split('#')[0]).replace(/_/g, ' ').trim();
      } catch (err) {
        decoded = href.slice('/wiki/'.length).split('#')[0].replace(/_/g, ' ').trim();
      }

      if (!decoded || ignoredNs.test(decoded)) {
        a.replaceWith(document.createTextNode(a.textContent || ''));
        return;
      }

      a.setAttribute('href', '#');
      a.setAttribute('data-wiki-title', decoded);
      a.classList.add('wiki-internal-link');
      a.removeAttribute('target');
      return;
    }

    if (href.startsWith('//')) {
      a.setAttribute('href', `https:${href}`);
    }
    if (/^https?:\/\//i.test(a.getAttribute('href') || '')) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else {
      a.replaceWith(document.createTextNode(a.textContent || ''));
    }
  });

  // Desembrulha títulos encapsulados em .mw-heading (MediaWiki recente)
  root.querySelectorAll('.mw-heading').forEach((wrap) => {
    const h = wrap.querySelector('h2, h3, h4, h5');
    if (h) {
      h.classList.add('wiki-subtitle');
      wrap.replaceWith(h);
    }
  });
  root.querySelectorAll('h2, h3, h4').forEach((h) => {
    h.classList.add('wiki-subtitle');
  });

  const container = document.createElement('div');
  container.appendChild(root);

  const pageUrl = `https://pt.wikipedia.org/wiki/${encodeURIComponent(String(pageTitle || '').replace(/ /g, '_'))}`;
  const footer =
    '<div class="wiki-source-footer">' +
      '<span>Fonte: Wikipédia em Português (CC BY-SA 4.0)</span>' +
      `<a class="wiki-source-link" href="${escapeHtml(pageUrl)}" target="_blank" rel="noopener noreferrer">Abrir artigo na Wikipédia &#8599;</a>` +
    '</div>';

  return `<div class="wiki-article-body">${container.innerHTML}</div>${footer}`;
}

/**
 * Carrega um artigo completo da Wikipédia PT-BR para exibição na página de verbetes.
 */
export async function fetchWikipediaArticlePt(rawTitle, { signal = null } = {}) {
  const requested = String(rawTitle || '').trim();
  if (!requested) return null;

  const cacheKey = requested.toLowerCase();
  if (articleCache.has(cacheKey)) {
    const cached = articleCache.get(cacheKey);
    recordWikipediaRecent(cached.word, cached.snippet || '');
    return cached;
  }

  ensureWikipediaArticleStyles();

  const params = new URLSearchParams({
    action: 'parse',
    page: requested,
    prop: 'text|displaytitle',
    redirects: '1',
    disableeditsection: '1',
    disabletoc: '1',
    utf8: '1',
    format: 'json',
    origin: '*'
  });

  const resp = await fetch(`${WIKI_API_BASE}?${params.toString()}`, {
    method: 'GET',
    signal: signal || undefined
  });
  if (!resp.ok) {
    throw new Error(`Falha ao carregar artigo da Wikipédia (HTTP ${resp.status}).`);
  }

  const data = await resp.json();
  if (!data || data.error || !data.parse) {
    // Se não houve correspondência exata pelo título, tenta resolver via pesquisa
    const searchRes = await searchWikipediaPt(requested, { limit: 5, signal });
    const firstHit = searchRes.items && searchRes.items[0];
    if (firstHit && firstHit.title.toLowerCase() !== requested.toLowerCase()) {
      return fetchWikipediaArticlePt(firstHit.title, { signal });
    }
    return null;
  }

  const finalTitle = String(data.parse.title || requested).trim();
  const rawHtml = String((data.parse.text && data.parse.text['*']) || '');
  if (!rawHtml) return null;

  const cleanHtml = sanitizeWikipediaHtml(rawHtml, finalTitle);
  const plainSnippet = stripSnippetHtml(rawHtml).slice(0, 150);

  const entry = {
    word: finalTitle,
    html: cleanHtml,
    raw: rawHtml,
    snippet: plainSnippet,
    modulePath: WIKIPEDIA_DICT_PATH,
    sourceFileName: 'Wikipédia (PT-BR)',
    isWikipedia: true,
    isRtl: false,
    footnotes: []
  };

  if (articleCache.size >= ARTICLE_CACHE_LIMIT) {
    const oldest = articleCache.keys().next().value;
    if (oldest !== undefined) articleCache.delete(oldest);
  }
  articleCache.set(cacheKey, entry);
  articleCache.set(finalTitle.toLowerCase(), entry);
  recordWikipediaRecent(finalTitle, plainSnippet);

  return entry;
}

// FIM wikipedia-service.js
