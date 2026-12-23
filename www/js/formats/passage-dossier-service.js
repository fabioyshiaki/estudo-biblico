/**
 * Dossiê Automático de Passagem (N11 do Lote 12, Fase 2,
 * 19/12/2026) — 100% offline, sem IA.
 *
 * Coleta em paralelo, só de fontes locais já instaladas, as
 * seções pedidas para um intervalo de versículos: texto na
 * versão de comparação escolhida, perícope, referências
 * cruzadas mais votadas, palavras-chave do Texto Original
 * (lemas mais raros), notas e marcações do próprio usuário,
 * citações da Catena Patrística e obras da Biblioteca que
 * citam a passagem (consulta rápida; a varredura completa é
 * a Concordância da Biblioteca). Cada seção falha sozinha:
 * módulo ausente/ilegível degrada só aquela seção, com aviso
 * em pt-BR — vazio nunca é apresentado como erro, nem erro
 * como vazio. Nada sai do aparelho.
 */
import { formatReference, getBookName } from '../core/canon.js';
import { readChapterPlainVerses } from '../ui/comparison-version-picker.js';
import { loadPericopesPt } from './pericopes-pt-service.js';
import { getChapterXrefsMap } from './xref-service.js';
import {
  getChapterTokens, getLemmaIndex, editionForBook, isContentToken
} from './original-lexicon-analytics.js';
import {
  getNotesForBibleChapter, listAllExegesisMarks
} from './exegesis-annotations-store.js';
import { getCatenaPage } from './catena-service.js';
import { referenceSearchForms } from './fundacao-service.js';
import { searchEnrichedLibraryBooks } from './library-study-service.js';
import { queryLibraryBooks } from './library-service.js';

export const DOSSIER_SECTIONS = Object.freeze([
  ['texto', 'Texto da passagem'],
  ['pericope', 'Perícope'],
  ['referencias', 'Referências cruzadas principais'],
  ['palavras', 'Palavras-chave do Texto Original'],
  ['notas', 'Suas notas e marcações'],
  ['catena', 'Citações da Catena Patrística'],
  ['biblioteca', 'Obras da Biblioteca que citam']
]);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function plain(html, max = 600) {
  const text = String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

async function sectionTexto({ book, chapter, startVerse, endVerse, biblePath }) {
  if (!biblePath) {
    return { items: [], note: 'Nenhuma Bíblia instalada para mostrar o texto da passagem.' };
  }
  const map = await readChapterPlainVerses(biblePath, book, chapter);
  const items = [];
  for (let v = startVerse; v <= endVerse; v += 1) {
    const text = map.get(v) || '';
    if (text) items.push({ verse: v, text });
  }
  return {
    items,
    note: items.length ? '' : 'A versão escolhida não trouxe texto para este intervalo.'
  };
}

async function sectionPericope({ book, chapter, startVerse }) {
  const data = await loadPericopesPt();
  const fontes = Array.isArray(data && data.fontes) ? data.fontes : [];
  const porLivro = (data && data.livros && data.livros[String(book)]) || {};
  const items = [];
  for (const fonte of fontes) {
    const rows = porLivro[fonte.id] || [];
    for (const row of rows) {
      const [cap, ver, fimCap, fimVer, titulo] = row;
      const comecaAntes = cap < chapter || (cap === chapter && ver <= startVerse);
      const terminaDepois = fimCap > chapter
        || (fimCap === chapter && fimVer >= startVerse);
      if (comecaAntes && terminaDepois && titulo) {
        items.push({
          titulo: String(titulo),
          fonte: String(fonte.rotulo || fonte.id || ''),
          inicio: formatReference(book, cap, ver),
          fim: formatReference(book, fimCap, fimVer)
        });
        break;
      }
    }
    if (items.length >= 3) break;
  }
  return {
    items,
    note: items.length ? '' : 'Nenhuma perícope registrada cobre o versículo inicial.'
  };
}

async function sectionReferencias({ book, chapter, startVerse, endVerse }) {
  const map = await getChapterXrefsMap(book, chapter);
  const byKey = new Map();
  for (let v = startVerse; v <= endVerse; v += 1) {
    for (const item of map.get(v) || []) {
      const prev = byKey.get(item.key);
      if (prev) {
        prev.votes = Math.max(prev.votes, item.votes || 0);
        if (!prev.fromVerses.includes(v)) prev.fromVerses.push(v);
      } else {
        byKey.set(item.key, { ...item, fromVerses: [v] });
      }
    }
  }
  const items = [...byKey.values()]
    .sort((a, b) => (b.votes - a.votes) || a.book - b.book
      || a.startChapter - b.startChapter || a.startVerse - b.startVerse)
    .slice(0, 12);
  return {
    items,
    note: items.length
      ? 'Ordenadas pelos votos da base de referências cruzadas (organização, não prova de ligação).'
      : 'Sem referências cruzadas registradas para este intervalo.'
  };
}

async function sectionPalavras({ book, chapter, startVerse, endVerse }) {
  if (book > 66) {
    return { items: [], note: 'O Texto Original cobre os 66 livros; este livro não está nele.' };
  }
  const [tokens, index] = await Promise.all([
    getChapterTokens(book, chapter),
    getLemmaIndex(editionForBook(book))
  ]);
  const byKey = new Map();
  for (const tok of tokens) {
    if (tok.verse < startVerse || tok.verse > endVerse) continue;
    if (!isContentToken(tok)) continue;
    const key = `${tok.lemma}|${String(tok.strong || '').toUpperCase()}`;
    const prev = byKey.get(key);
    if (prev) {
      prev.count += 1;
      if (!prev.verses.includes(tok.verse)) prev.verses.push(tok.verse);
    } else {
      const entry = index.get(key);
      byKey.set(key, {
        lemma: tok.lemma, translit: tok.translit, strong: tok.strong,
        gloss: tok.gloss, posPt: tok.posPt, isRtl: tok.isRtl,
        count: 1, verses: [tok.verse],
        total: entry ? entry.total : 0
      });
    }
  }
  const items = [...byKey.values()]
    .sort((a, b) => (a.total || 999999) - (b.total || 999999)
      || b.count - a.count)
    .slice(0, 12);
  return {
    items,
    note: items.length
      ? 'Lemas de conteúdo mais raros do intervalo, pela frequência total no Texto Original.'
      : 'Sem palavras de conteúdo lidas no Texto Original para este intervalo.'
  };
}

async function sectionNotas({ book, chapter, startVerse, endVerse }) {
  const [{ bookNotes, chapterNotes, byVerse }, marks] = await Promise.all([
    getNotesForBibleChapter(book, chapter),
    listAllExegesisMarks().catch(() => [])
  ]);
  const seen = new Set();
  const notes = [];
  const push = (note, where) => {
    if (!note || seen.has(note.id)) return;
    seen.add(note.id);
    notes.push({
      id: note.id, title: note.title || 'Nota', where,
      excerpt: plain(note.body, 320),
      updatedAt: Number(note.updatedAt) || 0
    });
  };
  bookNotes.forEach((n) => push(n, 'livro inteiro'));
  chapterNotes.forEach((n) => push(n, 'capítulo inteiro'));
  for (let v = startVerse; v <= endVerse; v += 1) {
    (byVerse.get(v) || []).forEach((n) => push(n, formatReference(book, chapter, v)));
  }
  const rangeMarks = (marks || [])
    .filter((m) => Number(m.book) === book && Number(m.chapter) === chapter
      && Number(m.verse) >= startVerse && Number(m.verse) <= endVerse)
    .map((m) => ({
      verse: Number(m.verse) || 0,
      quote: plain(m.quote, 200)
    }));
  return {
    items: notes,
    marks: rangeMarks,
    note: (notes.length || rangeMarks.length)
      ? '' : 'Você ainda não tem notas nem marcações neste intervalo.'
  };
}

async function sectionCatena({ book, chapter, startVerse }) {
  const page = await getCatenaPage(book, chapter, startVerse, 0);
  const items = (page.items || []).slice(0, 6).map((c) => ({
    id: c.id, autor: c.autor, obra: c.obra, ano: c.ano,
    excerpt: plain(c.textoPt, 420), licenca: c.licenca
  }));
  return {
    items,
    total: Number(page.total) || items.length,
    note: items.length
      ? 'Recepção patrística ligada ao versículo inicial, do comentário MySword Catena Patrística em português (tradução automática offline, sem revisão humana integral). Citação histórica não decide o sentido do texto.'
      : 'Sem citações da Catena ligadas ao versículo inicial.'
  };
}

async function sectionBiblioteca({ book, chapter, startVerse }) {
  const forms = referenceSearchForms(book, chapter, startVerse);
  const [enriched, meta] = await Promise.all([
    searchEnrichedLibraryBooks({ query: forms[0], limit: 20 }).catch(() => null),
    queryLibraryBooks({ query: forms[1] || forms[0], limit: 20 }).catch(() => null)
  ]);
  const seen = new Set();
  const items = [];
  for (const it of (enriched && enriched.items) || []) {
    const key = String(it.path || it.title || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({
      title: it.title || 'Livro', author: it.author || '',
      path: it.path || '', excerpt: plain(it.snippet || it.summary, 320),
      kind: 'citam'
    });
  }
  for (const bookRec of (meta && meta.items) || []) {
    const key = String(bookRec.path || bookRec.title || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({
      title: bookRec.title || bookRec.fileName || 'Livro',
      author: bookRec.author || '', path: bookRec.path || '',
      excerpt: '', kind: 'catalogo'
    });
  }
  return {
    items: items.slice(0, 12),
    note: 'Consulta rápida (livros enriquecidos e catálogo). A varredura completa dos PDFs é a Concordância da Biblioteca, no Estúdio Visual.'
  };
}

const SECTION_FNS = {
  texto: sectionTexto,
  pericope: sectionPericope,
  referencias: sectionReferencias,
  palavras: sectionPalavras,
  notas: sectionNotas,
  catena: sectionCatena,
  biblioteca: sectionBiblioteca
};

/**
 * Monta o dossiê. sections: ids pedidos (padrão: todas).
 * Devolve { book, chapter, startVerse, endVerse, refLabel,
 * bibleLabel, sections: [{ id, title, items, marks?, total?,
 * note, error }] } — erro por seção, nunca exceção da tela.
 */
export async function collectPassageDossier({
  book = 1, chapter = 1, startVerse = 1, endVerse = 1,
  biblePath = '', bibleLabel = '', sections = null
} = {}) {
  const b = Number(book) || 1;
  const c = Number(chapter) || 1;
  const start = Math.max(1, Number(startVerse) || 1);
  const end = Math.max(start, Math.min(start + 60, Number(endVerse) || start));
  const wanted = Array.isArray(sections) && sections.length
    ? DOSSIER_SECTIONS.filter(([id]) => sections.includes(id))
    : DOSSIER_SECTIONS;
  const ctx = {
    book: b, chapter: c, startVerse: start, endVerse: end, biblePath
  };
  const withTimeout = (promise) => Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Tempo esgotado nesta seção.')), 15000);
    })
  ]);
  const results = await Promise.all(wanted.map(async ([id, title]) => {
    try {
      const out = await withTimeout(SECTION_FNS[id](ctx));
      return { id, title, items: [], note: '', error: '', ...out };
    } catch (err) {
      return {
        id, title, items: [], note: '',
        error: 'Esta seção não pôde ser lida agora (módulo ausente ou ilegível). As outras seções seguem valendo.',
        errorDetail: String((err && err.message) || err || '')
      };
    }
  }));
  const refLabel = start === end
    ? formatReference(b, c, start)
    : `${getBookName(b) || formatReference(b, c, start)} ${c}:${start}–${end}`;
  return {
    book: b, chapter: c, startVerse: start, endVerse: end,
    refLabel, bibleLabel: String(bibleLabel || ''),
    sections: results
  };
}

function sectionLines(section) {
  const lines = [];
  for (const item of section.items || []) {
    if (section.id === 'texto') lines.push(`${item.verse}. ${item.text}`);
    else if (section.id === 'pericope') {
      lines.push(`${item.titulo} (${item.inicio} – ${item.fim}; fonte: ${item.fonte})`);
    } else if (section.id === 'referencias') {
      lines.push(`${item.fullLabel || item.label} — ${item.votes} ${Number(item.votes)===1?'voto':'votos'}, a partir de v. ${item.fromVerses.join(', ')}`);
    } else if (section.id === 'palavras') {
      lines.push(`${item.lemma}${item.translit ? ` (${item.translit})` : ''}${item.strong ? ` ${item.strong}` : ''} — ${item.gloss || item.posPt || ''} · ${item.total} ${Number(item.total)===1?'ocorrência':'ocorrências'} no Texto Original, v. ${item.verses.join(', ')}`);
    } else if (section.id === 'notas') {
      lines.push(`${item.title} (${item.where})${item.excerpt ? `: ${item.excerpt}` : ''}`);
    } else if (section.id === 'catena') {
      lines.push(`${item.autor}${item.ano ? ` (${item.ano})` : ''} — ${item.obra}: ${item.excerpt}`);
    } else if (section.id === 'biblioteca') {
      lines.push(`${item.title}${item.author ? ` — ${item.author}` : ''}${item.excerpt ? `: ${item.excerpt}` : ''}`);
    }
  }
  for (const mark of section.marks || []) {
    lines.push(`Marcação no v. ${mark.verse}${mark.quote ? `: “${mark.quote}”` : ''}`);
  }
  if (section.error) lines.push(section.error);
  else if (!lines.length && section.note) lines.push(section.note);
  return lines;
}

/** Texto puro do dossiê (Copiar texto). */
export function buildDossierText(dossier) {
  const parts = [
    `Dossiê da Passagem — ${dossier.refLabel}`,
    dossier.bibleLabel ? `Versão de comparação: ${dossier.bibleLabel}` : '',
    'Montado 100% no aparelho, sem IA, a partir das fontes locais instaladas.'
  ].filter(Boolean);
  for (const section of dossier.sections || []) {
    parts.push('', section.title.toUpperCase());
    sectionLines(section).forEach((line) => parts.push(`- ${line}`));
    if (section.note && section.items && section.items.length) {
      parts.push(`(${section.note})`);
    }
  }
  return parts.join('\n');
}

/** HTML limpo do dossiê para o editor de Estudo. */
export function buildDossierHtml(dossier) {
  const parts = [
    `<h1>Dossiê da Passagem — ${esc(dossier.refLabel)}</h1>`,
    `<p><em>Montado 100% no aparelho, sem IA, a partir das fontes locais instaladas.${dossier.bibleLabel ? ` Versão de comparação: ${esc(dossier.bibleLabel)}.` : ''} Confira cada fonte antes de citar.</em></p>`
  ];
  for (const section of dossier.sections || []) {
    parts.push(`<h2>${esc(section.title)}</h2>`);
    const lines = sectionLines(section);
    if (lines.length) {
      parts.push(`<ul>${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`);
    }
    if (section.note && section.items && section.items.length) {
      parts.push(`<p><em>${esc(section.note)}</em></p>`);
    }
  }
  parts.push('<p><br></p>');
  return parts.join('');
}
