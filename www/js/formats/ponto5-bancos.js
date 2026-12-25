/**
 * Bancos do "ponto 5" (18/12/2026) como MÓDULOS EXTERNOS de dicionário
 * MySword (.dct.mybible) instalados no tablet — regra permanente do
 * Fabio: leveza no aplicativo, mínimo embutido; recurso de dados novo
 * vira módulo baixável que fica no aparelho, nada pesado no app/GitHub.
 *
 * - Aquifer_PT_ARC.dct.mybible: 6.130 verbetes (CC BY-SA 4.0), tabela
 *   Dictionary (Word/Data) para o Dicionário comum + AquiferVerbetes
 *   (JSON estruturado). Acesso pelo Dicionário, como os outros
 *   módulos — sem tela própria no Estúdio Visual (Fabio, 18/12/2026);
 *   sem o módulo, o Dicionário simplesmente não o lista.
 * - ACAI_PT_ARC.dct.mybible: 1.493 entidades + referentes/falas
 *   (CC BY-SA 4.0), Dictionary + AcaiEntidades/AcaiComplementos/
 *   AcaiReferentes/AcaiFalas.
 * - Mandamentos613_PT_ARC_v1.1.dct.mybible (abreviação M613PT): 613
 *   mandamentos (CC BY 4.0), dicionário MySword — aba no Estúdio
 *   Visual lê o dicionário instalado (transformação do módulo
 *   próprio Mandamentos613_PT_ARC.ebapp, Fabio 21–22/12/2026).
 *
 * Traduzidos offline pt-BR no padrão ARC; sem tradução em tempo de
 * execução. Sem o módulo instalado, erro honesto em pt-BR dizendo qual
 * arquivo falta e onde colocar — nunca tela vazia nem erro cru.
 * Códigos de referência: BBCCCVVV (livro 01–66 na ordem da ARC;
 * versículo 000 = título de Salmo; >66 deuterocanônicos, só leitura).
 */

import { CANON_BOOKS, getBookAbbr, getBookName } from '../core/canon.js';
import { nativeBridge } from '../bridge/native-bridge.js';

export const PONTO5_MODULE_FOLDER = '/storage/emulated/0/mysword/dictionaries/';

const MODULE_SPECS = {
  acai: { fileName: 'ACAI_PT_ARC.dct.mybible', abbr: 'ACAIPT', rotulo: 'o módulo ACAI (entidades, referentes e falas)' },
};

function lazyLoader(loadFn) {
  let cached = null;
  let promise = null;
  return function load() {
    if (cached) return Promise.resolve(cached);
    if (promise) return promise;
    promise = loadFn()
      .then((value) => { cached = value; return value; })
      .catch((err) => { promise = null; throw err; });
    return promise;
  };
}

/** Chave de busca sem acento/caixa, para busca em português. */
export function ponto5SearchKey(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** "BBCCCVVV" -> { book, chapter, verse } (verse 0 = título de Salmo). */
export function parsePonto5Code(code) {
  const m = /^(\d{2})(\d{3})(\d{3})$/.exec(String(code || '').trim());
  if (!m) return null;
  return { book: Number(m[1]), chapter: Number(m[2]), verse: Number(m[3]) };
}

export function ponto5Code(book, chapter, verse) {
  return `${String(book).padStart(2, '0')}${String(chapter).padStart(3, '0')}${String(verse).padStart(3, '0')}`;
}

const DEUTERO_LABELS = {
  68: 'Tobias', 69: 'Judite', 70: 'Ester grego', 71: 'Sabedoria',
  72: 'Eclesiástico', 73: 'Baruque', 77: 'Bel e o Dragão',
  78: '1 Macabeus', 79: '2 Macabeus', 80: '3 Macabeus',
  82: '1 Esdras', 83: '2 Esdras'
};

/** Rótulo pt-BR de um código BBCCCVVV ("Gn 1:1", "Sl 51 (título)"). */
export function ponto5RefLabel(code) {
  const parsed = parsePonto5Code(code);
  if (!parsed) return String(code || '');
  const abbr = parsed.book >= 1 && parsed.book <= 66
    ? getBookAbbr(parsed.book)
    : (DEUTERO_LABELS[parsed.book] || `Livro ${parsed.book}`);
  if (!parsed.verse) return `${abbr} ${parsed.chapter} (título)`;
  return `${abbr} ${parsed.chapter}:${parsed.verse}`;
}

export function ponto5BookName(book) {
  if (book >= 1 && book <= 66) return getBookName(book);
  return DEUTERO_LABELS[book] || `Livro ${book}`;
}

/** Intervalo "BBCCCVVV-BBCCCVVV" -> { start, end } ou null. */
export function parsePonto5Range(text) {
  const m = /^(\d{8})(?:-(\d{8}))?$/.exec(String(text || '').trim());
  if (!m) return null;
  return { start: m[1], end: m[2] || '' };
}

// ---------------------------------------------------------------------
// Leitura dos módulos instalados no tablet
// ---------------------------------------------------------------------

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

async function findModulePath(spec) {
  if (!nativeBridge.isNative || !nativeBridge.isNative()) {
    throw new Error(`Para usar ${spec.rotulo}, instale o módulo ${spec.fileName} no tablet, na pasta ${PONTO5_MODULE_FOLDER} (a mesma dos seus outros dicionários MySword), e toque em "Tentar de novo".`);
  }
  let modules = [];
  try {
    const res = await nativeBridge.listModules();
    modules = res && Array.isArray(res.modules) ? res.modules : [];
  } catch (err) { modules = []; }
  const hit = modules.find((m) => {
    const path = String((m && m.path) || '');
    const file = String((m && m.fileName) || path.split('/').pop() || '');
    const abbr = String((m && (m.abbr || m.abbreviation)) || '');
    return file.toLowerCase() === spec.fileName.toLowerCase()
      || abbr.toLowerCase() === spec.abbr.toLowerCase();
  });
  if (!hit || !hit.path) {
    throw new Error(`Falta o módulo ${spec.fileName} neste aparelho. Ele baixa sozinho da pasta Dicionários do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.`);
  }
  return hit.path;
}

async function queryAllJson(path, table, orderBy = '') {
  const out = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const res = await nativeBridge.queryModule(
      path,
      `SELECT dados FROM ${table}${orderBy ? ` ORDER BY ${orderBy}` : ''} LIMIT ${PAGE} OFFSET ${offset}`,
      []
    );
    const rows = res && Array.isArray(res.rows) ? res.rows : [];
    rows.forEach((row) => {
      try { out.push(JSON.parse(String(rowField(row, 'dados') || 'null'))); } catch (err) { /* linha inválida ignorada */ }
    });
    if (rows.length < PAGE) break;
  }
  return out.filter(Boolean);
}

async function readMeta(path) {
  try {
    const res = await nativeBridge.queryModule(path, "SELECT valor FROM Ponto5Meta WHERE chave = 'meta' LIMIT 1", []);
    const rows = res && Array.isArray(res.rows) ? res.rows : [];
    return rows.length ? JSON.parse(String(rowField(rows[0], 'valor') || '{}')) : {};
  } catch (err) { return {}; }
}

// ---------------------------------------------------------------------
// ACAI
// ---------------------------------------------------------------------

const loadAcaiComplementos = lazyLoader(async () => {
  const path = await findModulePath(MODULE_SPECS.acai);
  const [meta, complementos] = await Promise.all([
    readMeta(path),
    queryAllJson(path, 'AcaiComplementos')
  ]);
  return { path, meta, complementos };
});

export const loadAcaiEntidades = lazyLoader(async () => {
  const base = await loadAcaiComplementos();
  const entidades = await queryAllJson(base.path, 'AcaiEntidades');
  if (!entidades.length) {
    throw new Error('O módulo ACAI_PT_ARC.dct.mybible está instalado, mas veio sem entidades. A versão nova baixa sozinha da pasta Dicionários do Drive quando houver internet e substitui esta.');
  }
  const byId = new Map();
  entidades.forEach((e) => {
    byId.set(e.id, e);
    e._nomeKey = ponto5SearchKey(`${e.nome || ''} ${(e.tambem_chamado || []).join(' ')}`);
    e._buscaKey = ponto5SearchKey(`${e.nome || ''} ${e.subtipo || ''} ${e.descricao || ''}`);
  });
  entidades.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  base.complementos.forEach((c) => { if (!byId.has(c.id)) byId.set(c.id, c); });
  return { meta: base.meta, entidades, complementos: base.complementos, byId };
});

export const loadAcaiVersiculos = lazyLoader(async () => {
  const base = await loadAcaiComplementos();
  const [refRows, falas] = await Promise.all([
    (async () => {
      const out = [];
      const PAGE = 1000;
      for (let offset = 0; ; offset += PAGE) {
        const res = await nativeBridge.queryModule(
          base.path,
          `SELECT codigo, dados FROM AcaiReferentes LIMIT ${PAGE} OFFSET ${offset}`,
          []
        );
        const rows = res && Array.isArray(res.rows) ? res.rows : [];
        rows.forEach((row) => {
          try { out.push([String(rowField(row, 'codigo')), JSON.parse(String(rowField(row, 'dados') || 'null'))]); } catch (err) { /* ignora */ }
        });
        if (rows.length < PAGE) break;
      }
      return out;
    })(),
    queryAllJson(base.path, 'AcaiFalas')
  ]);
  const referentes = new Map(refRows.filter(([, v]) => v));
  if (!referentes.size && !falas.length) {
    throw new Error('O módulo ACAI_PT_ARC.dct.mybible está instalado, mas veio sem referentes e falas. A versão nova baixa sozinha da pasta Dicionários do Drive quando houver internet e substitui esta.');
  }
  const falasPorVersiculo = new Map();
  falas.forEach((fala) => {
    const de = parsePonto5Code(fala.de);
    const ate = parsePonto5Code(fala.ate) || de;
    if (!de) return;
    const push = (code) => {
      if (!falasPorVersiculo.has(code)) falasPorVersiculo.set(code, []);
      falasPorVersiculo.get(code).push(fala);
    };
    if (!ate || ate.book !== de.book || ate.chapter !== de.chapter || ate.verse < de.verse) {
      push(fala.de);
      return;
    }
    for (let v = de.verse; v <= ate.verse && v - de.verse < 200; v += 1) {
      push(ponto5Code(de.book, de.chapter, v));
    }
  });
  const nomes = new Map();
  base.complementos.forEach((c) => nomes.set(c.id, c));
  return {
    meta: base.meta,
    complementos: base.complementos,
    referentes,
    falas,
    falasPorVersiculo,
    nomes
  };
});

/** Referentes e falas de um versículo (código BBCCCVVV), ou null. */
export function acaiDadosDoVersiculo(banco, code) {
  if (!banco) return null;
  const refs = banco.referentes.get(code) || null;
  const falas = banco.falasPorVersiculo.get(code) || [];
  if (!refs && !falas.length) return null;
  return {
    pronominais: (refs && Array.isArray(refs.pronominais)) ? refs.pronominais : [],
    sujeitos: (refs && Array.isArray(refs.sujeitos)) ? refs.sujeitos : [],
    falas
  };
}

// ---------------------------------------------------------------------
// 613 Mandamentos — dicionário MySword M613PT
// ---------------------------------------------------------------------

// Transformação do módulo próprio Mandamentos613_PT_ARC.ebapp
// (ordem do Fabio: no momento da transformação, as aplicações que
// dependiam do .ebapp passam a depender do MySword criado). A aba
// Estúdio Visual → 613 Mandamentos e a Linha Teológica leem o
// dicionário instalado e reconstroem os campos do HTML rotulado de
// cada verbete ("N. conceito" + positivo/negativo — referência ·
// categoria, texto ARC, parashá/Mishneh Torah/Sefer haChinuch).
// Resíduo declarado: conceito/categoria/Mishneh Torah originais em
// inglês do .ebapp não existem no dicionário e não são inventados;
// a busca segue em português (conceito, referência, categoria,
// parashá, Mishneh Torah e texto ARC).
export const MANDAMENTOS613_ABBR = 'M613PT';
export const MANDAMENTOS613_FILE_HINT = 'Mandamentos613_PT_ARC_v1.1.dct.mybible';

export function mandamentos613MissingMessage() {
  return 'Falta o dicionário 613 Mandamentos neste aparelho. '
    + `Baixe ${MANDAMENTOS613_FILE_HINT} (ou versão mais nova) para a pasta `
    + 'EstudoBiblico/Download e abra o aplicativo para ele registrar; '
    + 'ou procure em Configurações → Fontes → Módulos do Drive → '
    + '"Procurar atualização de módulos". Depois toque em "Tentar de novo".';
}

const ABBR_TO_BOOK = new Map(
  CANON_BOOKS.filter((b) => b.id <= 66).map((b) => [b.abbr, b])
);

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
}

/**
 * Reconstrói os mandamentos das linhas do dicionário (Word/Data).
 * Puro, testável contra o módulo real: verbete "N. conceito" vira
 * mandamento; a Apresentação vira a atribuição/licença exibidas.
 */
export function parseMandamentos613Rows(rows) {
  const mandamentos = [];
  let atribuicao = '';
  for (const row of rows || []) {
    const word = String(rowField(row, 'word') || '').trim();
    const data = String(rowField(row, 'data') || '');
    if (/^apresenta/i.test(word)) {
      const paragraphs = data.split(/<\/p>/i)
        .map((part) => stripTags(part.replace(/^\s*<p>/i, '')))
        .filter(Boolean);
      atribuicao = paragraphs.find((t) => /dados originais/i.test(t)) || '';
      continue;
    }
    const heading = word.match(/^(\d+)\.\s+(.+)$/s);
    if (!heading) continue;
    const paragraphs = data.split(/<\/p>/i)
      .map((part) => part.replace(/^\s*<p>/i, '').trim())
      .filter(Boolean);
    if (paragraphs.length < 3) continue;
    const head = stripTags(paragraphs[0]);
    const headMatch = head.match(/^(positivo|negativo)\s+—\s+(\S+)\s+(\d+):(\d+)(?:\s+·\s+(.+))?$/i);
    if (!headMatch) continue;
    const polaridade = headMatch[1].toLowerCase();
    const livroAbrev = headMatch[2];
    const book = ABBR_TO_BOOK.get(livroAbrev);
    const detalhe = stripTags(paragraphs[2]);
    const parasha = (detalhe.match(/Parashá:\s*([^·]+)/) || [])[1]?.trim() || '';
    const mishneh = detalhe.match(
      /Mishneh Torah,\s*livro\s+(\d+)\s+\((.+?)\),\s*(.+?)(?:\s+·\s+(?:Sefer haChinuch|sem correspondente)|\.?$)/);
    const chinuch = detalhe.match(/Sefer haChinuch n\.º\s*(\d+)/);
    mandamentos.push({
      n: Number(heading[1]),
      conceito: heading[2].trim(),
      polaridade,
      polaridadeCodigo: polaridade === 'positivo' ? 'P' : 'N',
      ref: `${livroAbrev} ${headMatch[3]}:${headMatch[4]}`,
      livro: book ? book.name : livroAbrev,
      livroAbrev,
      capitulo: Number(headMatch[3]),
      versiculo: Number(headMatch[4]),
      textoARC: stripTags(paragraphs[1]),
      parasha,
      seferHaChinuch: chinuch ? Number(chinuch[1]) : null,
      mishnehTorah: {
        livroNumero: mishneh ? Number(mishneh[1]) : 0,
        livro: mishneh ? mishneh[2].trim() : '',
        categoria: mishneh ? mishneh[3].trim() : ''
      },
      categoriaTematica: (headMatch[5] || '').trim()
    });
  }
  mandamentos.sort((a, b) => a.n - b.n);
  return {
    meta: {
      titulo: 'Os 613 Mandamentos — traduzido para português (padrão ARC)',
      licenca: 'CC BY 4.0 (Creative Commons Attribution 4.0 International)',
      atribuicao,
      registros: mandamentos.length,
      positivos: mandamentos.filter((m) => m.polaridade === 'positivo').length,
      negativos: mandamentos.filter((m) => m.polaridade === 'negativo').length
    },
    mandamentos
  };
}

function moduleVersion(fileName) {
  const match = String(fileName || '').match(/_v(\d+)(?:\.(\d+))?/i);
  return match ? [Number(match[1]) || 0, Number(match[2]) || 0] : [0, 0];
}

async function findMandamentos613Path() {
  if (!nativeBridge.isNative || !nativeBridge.isNative()) {
    throw new Error(mandamentos613MissingMessage());
  }
  let modules = [];
  try {
    const res = await nativeBridge.listModules('dictionary');
    modules = res && Array.isArray(res.modules) ? res.modules : [];
  } catch (err) { modules = []; }
  if (!modules.length) {
    try {
      const res = await nativeBridge.listModules();
      modules = res && Array.isArray(res.modules) ? res.modules : [];
    } catch (err) { modules = []; }
  }
  const candidates = modules.filter((m) => {
    const path = String((m && m.path) || '');
    const file = String((m && m.fileName) || path.split('/').pop() || '');
    const abbr = String((m && (m.abbr || m.abbreviation)) || '');
    return (abbr.toLowerCase() === MANDAMENTOS613_ABBR.toLowerCase()
      || /^mandamentos613.*\.dct\.mybible$/i.test(file)) && m && m.path;
  });
  if (!candidates.length) {
    throw new Error(mandamentos613MissingMessage());
  }
  candidates.sort((a, b) => {
    const va = moduleVersion(a.fileName || a.path);
    const vb = moduleVersion(b.fileName || b.path);
    return (vb[0] - va[0]) || (vb[1] - va[1]);
  });
  return candidates[0].path;
}

export const loadMandamentos = lazyLoader(async () => {
  const path = await findMandamentos613Path();
  const rows = [];
  const PAGE = 400;
  for (let offset = 0; ; offset += PAGE) {
    const res = await nativeBridge.queryModule(
      path,
      `SELECT Word, Data FROM Dictionary ORDER BY rowid LIMIT ${PAGE} OFFSET ${offset}`,
      []
    );
    const pageRows = res && Array.isArray(res.rows) ? res.rows : [];
    rows.push(...pageRows);
    if (pageRows.length < PAGE) break;
  }
  const { meta, mandamentos } = parseMandamentos613Rows(rows);
  if (!mandamentos.length) {
    throw new Error(
      'O dicionário 613 Mandamentos está instalado, mas veio sem mandamentos legíveis. '
      + `Baixe ${MANDAMENTOS613_FILE_HINT} de novo para EstudoBiblico/Download `
      + 'e abra o aplicativo para registrar.');
  }
  mandamentos.forEach((m) => {
    m._buscaKey = ponto5SearchKey(
      `${m.n} ${m.conceito || ''} ${m.ref || ''} ${m.livro || ''} ${m.categoriaTematica || ''} `
      + `${(m.mishnehTorah && m.mishnehTorah.livro) || ''} ${(m.mishnehTorah && m.mishnehTorah.categoria) || ''} `
      + `${m.parasha || ''} ${m.textoARC || ''}`
    );
  });
  return { meta, mandamentos };
});
