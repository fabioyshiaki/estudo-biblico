// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-deuterocanon-pt.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

/**
 * Gerador offline do banco complementar deuterocanônico em Português (`www/data/deuterocanon-pt.json`).
 * - Extrai os 7 livros deuterocanônicos (IDs 67–73: Tobias, Judite, Sabedoria, Eclesiástico,
 *   Baruque, 1–2 Macabeus) e os acréscimos de Daniel (Dn 3:24–90, Dn 13–14) e Ester (Et 10:4–16:24).
 * - Ordem de prioridade:
 *   1) Arquivos JSON católicos colocados localmente em `data-src/` ou `scripts/data-src/`;
 *   2) Repositórios abertos em português (ex.: tradução clássica / SQL aberto no GitHub);
 *   3) Preservação de `www/data/deuterocanon-pt.json` já existente, caso esteja preenchido.
 * - Nunca derruba o build se não houver rede: o app usa prioritariamente as Bíblias católicas
 *   `.bbl.mybible` instaladas no dispositivo (ex.: Pastoral, Aparecida, Ave Maria, Jerusalém).
 */

import fs from 'node:fs';
import path from 'node:path';

const OUT_FILE = path.resolve(process.cwd(), 'www/data/deuterocanon-pt.json');
const DEUTERO_BOOK_IDS = new Set([67, 68, 69, 70, 71, 72, 73]);
const ESTHER_PROTO_MAX = [0, 22, 23, 15, 17, 14, 14, 10, 17, 32, 3];

const LOCAL_CANDIDATES = [
  'data-src/pastoral.json',
  'data-src/aparecida.json',
  'data-src/bibliaAveMaria.json',
  'scripts/data-src/pastoral.json',
  'scripts/data-src/aparecida.json',
  'scripts/data-src/bibliaAveMaria.json'
];

const REMOTE_SOURCES = [
  {
    kind: 'json',
    label: 'Bíblia Católica PT-BR (Pe. Matos Soares)',
    abbr: 'Matos Soares',
    url: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_matos.json'
  },
  {
    kind: 'sql',
    label: 'Bíblia Católica PT-BR (Banco Aberto)',
    abbr: 'Católica PT',
    url: 'https://raw.githubusercontent.com/Githeus/biblia-catolica-sql/master/biblia.sql'
  },
  {
    kind: 'sql',
    label: 'Bíblia Católica PT-BR (Banco Aberto)',
    abbr: 'Católica PT',
    url: 'https://raw.githubusercontent.com/Githeus/biblia-catolica-sql/main/biblia.sql'
  }
];

function normalizeKey(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[ºª]/g, '')
    .replace(/^iii\s+/, '3')
    .replace(/^ii\s+/, '2')
    .replace(/^i\s+/, '1')
    .replace(/[^a-z0-9]/g, '');
}

const BOOK_KEY_MAP = new Map([
  ['et', 17], ['est', 17], ['ester', 17], ['esther', 17],
  ['dn', 27], ['dan', 27], ['daniel', 27],
  ['tb', 67], ['tob', 67], ['tobias', 67], ['tobit', 67],
  ['jt', 68], ['jdt', 68], ['judite', 68], ['judith', 68],
  ['sb', 69], ['sab', 69], ['sabedoria', 69], ['wisdom', 69],
  ['eclo', 70], ['ecli', 70], ['sir', 70], ['eclesiastico', 70], ['siracida', 70], ['siracides', 70], ['sirach', 70],
  ['br', 71], ['bar', 71], ['baruc', 71], ['baruque', 71], ['baruch', 71],
  ['1mc', 72], ['1mac', 72], ['1macabeus', 72], ['1maccabees', 72],
  ['2mc', 73], ['2mac', 73], ['2macabeus', 73], ['2maccabees', 73]
]);

function resolveTargetBookId(name, abbr) {
  const n = normalizeKey(name);
  const a = normalizeKey(abbr);
  if (BOOK_KEY_MAP.has(n)) return BOOK_KEY_MAP.get(n);
  if (BOOK_KEY_MAP.has(a)) return BOOK_KEY_MAP.get(a);
  return 0;
}

function cleanText(raw) {
  return String(raw || '')
    .replace(/\u00AD/g, '')
    .replace(/\u200B/g, '')
    .replace(/\uFEFF/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/([.?!'"”’)\]])\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function shouldKeepVerse(bookId, chapter, verse, chapterMaxVerse) {
  if (DEUTERO_BOOK_IDS.has(bookId)) return true;
  if (bookId === 27) {
    if (chapter >= 13) return true;
    if (chapter === 3 && chapterMaxVerse > 33 && verse >= 24 && verse <= 90) return true;
    return false;
  }
  if (bookId === 17) {
    if (chapter >= 11) return true;
    const protoMax = ESTHER_PROTO_MAX[chapter] || 0;
    if (protoMax > 0 && verse > protoMax) return true;
    return false;
  }
  return false;
}

function putVerse(booksObj, bookId, chapter, verse, text) {
  const clean = cleanText(text);
  if (!clean || bookId <= 0 || chapter <= 0 || verse <= 0) return;
  const bKey = String(bookId);
  const cKey = String(chapter);
  const vKey = String(verse);
  if (!booksObj[bKey]) booksObj[bKey] = {};
  if (!booksObj[bKey][cKey]) booksObj[bKey][cKey] = {};
  booksObj[bKey][cKey][vKey] = clean;
}

function countVerses(booksObj) {
  let total = 0;
  for (const chMap of Object.values(booksObj || {})) {
    for (const vMap of Object.values(chMap || {})) {
      total += Object.keys(vMap || {}).length;
    }
  }
  return total;
}

function extractFromJsonPayload(parsed) {
  const books = {};

  // Formato A: Array estilo thiagobodruk/bible [{ abbrev, name, chapters: [[v1, v2...]] }]
  if (Array.isArray(parsed)) {
    for (const bObj of parsed) {
      if (!bObj || typeof bObj !== 'object') continue;
      const bookId = resolveTargetBookId(bObj.name || bObj.nome, bObj.abbrev || bObj.abreviacao);
      if (!bookId) continue;
      const chs = Array.isArray(bObj.chapters) ? bObj.chapters : [];
      for (let cIdx = 0; cIdx < chs.length; cIdx++) {
        const versesArr = Array.isArray(chs[cIdx]) ? chs[cIdx] : [];
        const chapter = cIdx + 1;
        const maxV = versesArr.length;
        for (let vIdx = 0; vIdx < versesArr.length; vIdx++) {
          const verse = vIdx + 1;
          if (!shouldKeepVerse(bookId, chapter, verse, maxV)) continue;
          putVerse(books, bookId, chapter, verse, versesArr[vIdx]);
        }
      }
    }
    return books;
  }

  if (!parsed || typeof parsed !== 'object') return books;

  // Formato B: bibliaAveMaria.json { antigoTestamento: [...], novoTestamento: [...] }
  if (Array.isArray(parsed.antigoTestamento)) {
    for (const bObj of parsed.antigoTestamento) {
      if (!bObj || typeof bObj !== 'object') continue;
      const bookId = resolveTargetBookId(bObj.nome, bObj.abreviacao);
      if (!bookId) continue;
      const chs = Array.isArray(bObj.capitulos) ? bObj.capitulos : [];
      for (const chObj of chs) {
        const chapter = Number(chObj && chObj.capitulo) || 0;
        const vArr = Array.isArray(chObj && chObj.versiculos) ? chObj.versiculos : [];
        const maxV = vArr.reduce((acc, it) => Math.max(acc, Number(it && it.versiculo) || 0), 0);
        for (const vObj of vArr) {
          const verse = Number(vObj && vObj.versiculo) || 0;
          if (!shouldKeepVerse(bookId, chapter, verse, maxV)) continue;
          putVerse(books, bookId, chapter, verse, vObj && vObj.texto);
        }
      }
    }
    return books;
  }

  // Formato C: pastoral.json / aparecida.json { "Gn": { nome, abreviacao, capitulos: [...] } }
  for (const [key, bObj] of Object.entries(parsed)) {
    if (!bObj || typeof bObj !== 'object' || !Array.isArray(bObj.capitulos)) continue;
    const bookId = resolveTargetBookId(bObj.nome, bObj.abreviacao || key);
    if (!bookId) continue;
    for (const chObj of bObj.capitulos) {
      const chapter = Number(chObj && chObj.capitulo) || 0;
      const vArr = Array.isArray(chObj && chObj.versiculos) ? chObj.versiculos : [];
      const maxV = vArr.reduce((acc, it) => Math.max(acc, Number(it && it.versiculo) || 0), 0);
      for (const vObj of vArr) {
        const verse = Number(vObj && vObj.versiculo) || 0;
        if (!shouldKeepVerse(bookId, chapter, verse, maxV)) continue;
        putVerse(books, bookId, chapter, verse, vObj && vObj.texto);
      }
    }
  }

  return books;
}

function unescapeSqlString(s) {
  return String(s || '')
    .replace(/''/g, "'")
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ');
}

/**
 * Extrai versículos de dumps SQL abertos que contêm mapeamento de livros católicos (1..73).
 */
function extractFromCatholicSql(sqlText) {
  const books = {};
  const bookIdBySqlId = new Map();

  // Tenta detectar tabela de livros: INSERT INTO ... (id, ..., 'Nome')
  const bookRowRe = /\(\s*(\d+)\s*,\s*(?:\d+\s*,\s*)?'([^']{2,40})'/g;
  let bm;
  while ((bm = bookRowRe.exec(sqlText)) !== null) {
    const sqlBookId = Number(bm[1]);
    const mapped = resolveTargetBookId(bm[2], '');
    if (sqlBookId > 0 && mapped > 0 && !bookIdBySqlId.has(sqlBookId)) {
      bookIdBySqlId.set(sqlBookId, mapped);
    }
  }

  if (bookIdBySqlId.size < 5) {
    return books;
  }

  // Coleta versículos brutos por (bookId, chapter) para calcular maxVerse em Dn 3 e Et 10
  const grouped = new Map();
  const verseRowRe = /\(\s*(?:\d+\s*,\s*)?(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:''|\\'|[^'])+)'\s*\)/g;
  let vm;
  while ((vm = verseRowRe.exec(sqlText)) !== null) {
    const sqlBookId = Number(vm[1]);
    const mappedBookId = bookIdBySqlId.get(sqlBookId) || 0;
    if (!mappedBookId) continue;
    const chapter = Number(vm[2]) || 0;
    const verse = Number(vm[3]) || 0;
    const text = unescapeSqlString(vm[4]);
    if (chapter <= 0 || verse <= 0 || !text) continue;

    const gKey = `${mappedBookId}:${chapter}`;
    if (!grouped.has(gKey)) grouped.set(gKey, []);
    grouped.get(gKey).push({ bookId: mappedBookId, chapter, verse, text });
  }

  for (const list of grouped.values()) {
    const maxV = list.reduce((acc, it) => Math.max(acc, it.verse), 0);
    for (const it of list) {
      if (shouldKeepVerse(it.bookId, it.chapter, it.verse, maxV)) {
        putVerse(books, it.bookId, it.chapter, it.verse, it.text);
      }
    }
  }

  return books;
}

async function fetchTextWithTimeout(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'estudo-biblico-build/1.0' }
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function readExistingOutput() {
  try {
    if (!fs.existsSync(OUT_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
    if (parsed && parsed.books && countVerses(parsed.books) > 200) {
      return parsed;
    }
  } catch (err) { /* ignora */ }
  return null;
}

async function main() {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

  // 1. Tenta fontes locais opcionais colocadas no repositório
  for (const rel of LOCAL_CANDIDATES) {
    const abs = path.resolve(process.cwd(), rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
      const books = extractFromJsonPayload(parsed);
      const total = countVerses(books);
      if (total > 200) {
        const baseName = path.basename(rel, '.json');
        const out = {
          version: 1,
          generatedAt: new Date().toISOString(),
          sourceLabel: `Bíblia Católica PT-BR (${baseName})`,
          sourceAbbr: baseName.slice(0, 14),
          versesCount: total,
          books
        };
        fs.writeFileSync(OUT_FILE, JSON.stringify(out), 'utf8');
        console.log(`[deuterocanon] Gerado a partir de ${rel}: ${Object.keys(books).length} livros, ${total} versículos.`);
        return;
      }
    } catch (err) {
      console.warn(`[deuterocanon] Falha ao ler ${rel}: ${err.message}`);
    }
  }

  // 2. Se já existir um banco pronto no repositório com versículos válidos, preserva
  const existing = readExistingOutput();
  if (existing) {
    console.log(`[deuterocanon] Mantendo base existente (${countVerses(existing.books)} versículos).`);
    return;
  }

  // 3. Tenta fontes abertas remotas no GitHub
  for (const src of REMOTE_SOURCES) {
    console.log(`[deuterocanon] Tentando fonte aberta: ${src.url}`);
    const raw = await fetchTextWithTimeout(src.url, 25000);
    if (!raw || raw.length < 5000) continue;

    try {
      const books = src.kind === 'json'
        ? extractFromJsonPayload(JSON.parse(raw))
        : extractFromCatholicSql(raw);
      const total = countVerses(books);
      if (total > 200) {
        const out = {
          version: 1,
          generatedAt: new Date().toISOString(),
          sourceLabel: src.label,
          sourceAbbr: src.abbr,
          versesCount: total,
          books
        };
        fs.writeFileSync(OUT_FILE, JSON.stringify(out), 'utf8');
        console.log(`[deuterocanon] Gerado de ${src.label}: ${Object.keys(books).length} livros, ${total} versículos.`);
        return;
      }
    } catch (err) {
      console.warn(`[deuterocanon] Erro ao processar ${src.url}: ${err.message}`);
    }
  }

  // 4. Fallback seguro: grava arquivo vazio válido (o app usará os módulos .bbl.mybible católicos instalados)
  const fallback = {
    version: 1,
    generatedAt: new Date().toISOString(),
    sourceLabel: 'Módulos Católicos Instalados',
    sourceAbbr: 'Católica',
    versesCount: 0,
    books: {}
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(fallback, null, 2), 'utf8');
  console.log('[deuterocanon] Nenhuma fonte externa aberta respondeu; gerado fallback seguro (o app usará suas Bíblias católicas instaladas).');
}

main().catch((err) => {
  console.error('[deuterocanon] Erro inesperado:', err);
  process.exit(0);
});

// FIM build-deuterocanon-pt.mjs
