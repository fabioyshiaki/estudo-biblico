/**
 * Genealogia dos Comentários (Item 27 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * Compara o texto do versículo nos comentários instalados (+ citações
 * da CatenaPatristica como obras antigas) e agrupa em linhagens por
 * semelhança textual real: n-gramas de 5 palavras (Jaccard/shingles),
 * referências bíblicas compartilhadas e códigos Strong compartilhados.
 * Cálculo local em tempo real, com progresso contável (obra X de Y) e
 * teto declarado de obras por análise — sem módulo pré-computado
 * (o opcional GenealogiaComentarios.ebapp não foi gerado; a tela
 * declara o cálculo local).
 *
 * Aviso permanente: semelhança textual indica possível reutilização
 * ou fonte comum — NÃO prova cópia direta. Selos: semelhanças e
 * citações compartilhadas = Fato; dependência direta = Inferência;
 * árvore/agrupamento = Modelo.
 */
import { store } from '../core/store.js';
import {
  myswordCommentaryAdapter, getCachedCommentariesForPassage,
  queryNativeCommentariesForPassage
} from './mysword-commentary.js';
import { getCatenaPage } from './catena-service.js';

export const GENEALOGY_MAX_WORKS = 40;
export const GENEALOGY_DEFAULT_THRESHOLD = 0.12;

export function normalizeGenealogyText(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function wordShingles(text, size = 5) {
  const words = normalizeGenealogyText(text).split(' ').filter(Boolean);
  const shingles = new Set();
  for (let i = 0; i + size <= words.length; i++) {
    shingles.add(words.slice(i, i + size).join(' '));
  }
  return shingles;
}

export function jaccardSimilarity(a, b) {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  small.forEach((item) => { if (large.has(item)) intersection += 1; });
  return intersection / (a.size + b.size - intersection);
}

export function sharedShingles(a, b, limit = 6) {
  const shared = [];
  a.forEach((item) => { if (b.has(item)) shared.push(item); });
  return shared.sort((x, y) => y.length - x.length).slice(0, limit);
}

/** Referências no formato capítulo:versículo e códigos Strong do texto. */
export function extractSharedMarkers(text) {
  const raw = String(text || '');
  const refs = new Set();
  const refPattern = /\b(\d{1,3})\s*:\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\b/g;
  let match;
  while ((match = refPattern.exec(raw)) !== null) {
    refs.add(`${match[1]}:${match[2]}`);
  }
  const strongs = new Set();
  const strongPattern = /\b([GH])(\d{1,5})\b/g;
  while ((match = strongPattern.exec(raw)) !== null) {
    strongs.add(`${match[1]}${match[2]}`);
  }
  return { refs, strongs };
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function withTimeout(promise, ms) {
  // Lote A13a: limpar o timer quando a promessa vence — sem isso
  // cada obra lida deixava um timer de 8s vivo à toa.
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => { if (timer !== null) clearTimeout(timer); });
}

/**
 * Ordena os comentários pondo primeiro os que realmente comentam o
 * versículo (presença conhecida em cache ou no índice nativo),
 * para o teto de obras não gastar a análise com quem não comenta.
 * Sem presença conhecida, mantém a ordem original. Nunca lança:
 * falha na consulta de presença só perde a priorização.
 */
async function prioritizeCommentariesForPassage(modules, book, chapter, verse) {
  let presentPaths = new Set();
  try {
    const cached = getCachedCommentariesForPassage(modules, book, chapter, verse);
    if (Array.isArray(cached) && cached.length) {
      presentPaths = new Set(cached.map((m) => m.module && m.module.path).filter(Boolean));
    }
  } catch (err) { presentPaths = new Set(); }
  if (!presentPaths.size) {
    try {
      const res = await withTimeout(
        queryNativeCommentariesForPassage(modules, book, chapter, verse), 3000);
      if (res && Array.isArray(res.matches) && res.matches.length) {
        presentPaths = new Set(
          res.matches.map((m) => m.module && m.module.path).filter(Boolean));
      }
    } catch (err) { presentPaths = new Set(); }
  }
  if (!presentPaths.size) return modules;
  const present = modules.filter((m) => presentPaths.has(m.path));
  const rest = modules.filter((m) => !presentPaths.has(m.path));
  return [...present, ...rest];
}

/**
 * Agrupa obras em linhagens (union-find) ligando pares com
 * similaridade >= limiar. Devolve linhagens ordenadas e os pares
 * (ligações) com a evidência de cada um.
 */
export function clusterLineages(works, threshold = GENEALOGY_DEFAULT_THRESHOLD) {
  const prepared = works.map((work) => ({
    ...work,
    shingles: wordShingles(work.text),
    markers: extractSharedMarkers(work.text)
  }));
  const parent = prepared.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { parent[find(a)] = find(b); };
  const links = [];
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const similarity = jaccardSimilarity(prepared[i].shingles, prepared[j].shingles);
      const sharedRefs = [...prepared[i].markers.refs]
        .filter((ref) => prepared[j].markers.refs.has(ref));
      const sharedStrongs = [...prepared[i].markers.strongs]
        .filter((code) => prepared[j].markers.strongs.has(code));
      if (similarity >= threshold || (similarity >= threshold / 2 && sharedRefs.length >= 3)) {
        union(i, j);
        links.push({
          aId: prepared[i].id, bId: prepared[j].id,
          similarity, sharedRefs, sharedStrongs,
          sharedPhrases: sharedShingles(prepared[i].shingles, prepared[j].shingles)
        });
      }
    }
  }
  const groups = new Map();
  prepared.forEach((work, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(work);
  });
  const lineages = [...groups.values()]
    .map((members, idx) => ({
      id: `linhagem-${idx + 1}`,
      members: members.map(({ shingles, markers, ...work }) => work),
      size: members.length
    }))
    .sort((a, b) => b.size - a.size
      || a.members[0].title.localeCompare(b.members[0].title, 'pt'));
  links.sort((a, b) => b.similarity - a.similarity);
  return { lineages, links };
}

/**
 * Lê o versículo nos comentários instalados (teto declarado, progresso
 * contável via onProgress) + citações patrísticas, e monta as
 * linhagens. Obra sem texto no versículo fica fora e é contada.
 */
export async function buildCommentaryGenealogy(book, chapter, verse, {
  threshold = GENEALOGY_DEFAULT_THRESHOLD,
  includeCatena = true,
  onProgress = null,
  signal = null,
  isCancelled = null
} = {}) {
  // Lote A13a: cancelamento cooperativo (signal ou isCancelled)
  // conferido entre obras — trocar de versículo/aba não deixa a
  // varredura dos comentários rodando até o fim à toa. Cancelado
  // devolve o parcial com cancelled: true declarado, nunca um
  // resultado vazio disfarçado de completo.
  const cancelled = () => Boolean(
    (signal && signal.aborted)
    || (typeof isCancelled === 'function' && isCancelled()));
  const allCommentaries = store.getCommentaries ? store.getCommentaries() : [];
  const prioritized = await prioritizeCommentariesForPassage(
    allCommentaries, book, chapter, verse);
  const modules = prioritized.slice(0, GENEALOGY_MAX_WORKS);
  const works = [];
  let withoutText = 0;
  let done = 0;
  for (const mod of modules) {
    if (cancelled()) break;
    done += 1;
    if (typeof onProgress === 'function') {
      onProgress({ done, total: modules.length, title: mod.abbr || mod.title || '' });
    }
    try {
      const entries = await withTimeout(
        myswordCommentaryAdapter.getEntriesForPassage(mod.path, book, chapter, verse),
        8000);
      const first = Array.isArray(entries) ? entries[0] : null;
      const text = first ? stripHtml(first.html || first.raw || first.text || '') : '';
      if (text.length < 80) { withoutText += 1; continue; }
      works.push({
        id: `cmt:${mod.path}`,
        title: mod.abbr || mod.title || mod.fileName || 'Comentário',
        fullTitle: mod.title || '',
        source: 'comentario',
        year: Number(mod.year) || null,
        language: String(mod.language || ''),
        text
      });
    } catch (err) {
      withoutText += 1;
    }
  }

  let catenaTotal = 0;
  if (includeCatena && !cancelled()) {
    try {
      const page = await getCatenaPage(book, chapter, verse, 0);
      catenaTotal = page.total;
      page.items.forEach((item) => {
        if (item.textoEn && item.textoEn.length >= 80) {
          works.push({
            id: `catena:${item.id}`,
            title: item.autor,
            fullTitle: item.obra || '',
            source: 'patristica',
            year: item.ano,
            language: 'inglês (tradução da fonte)',
            text: item.textoEn
          });
        }
      });
    } catch (err) {
      catenaTotal = 0; // sem catena, segue só com comentários
    }
  }

  const { lineages, links } = clusterLineages(works, threshold);
  return {
    book, chapter, verse, works, lineages, links,
    totalModules: modules.length,
    capped: allCommentaries.length > GENEALOGY_MAX_WORKS,
    cancelled: cancelled(),
    withoutText, catenaTotal, threshold
  };
}
