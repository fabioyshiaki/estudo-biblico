/**
 * Harpa Cristã — serviço de dados (pedido do Fabio, 19/12/2026).
 * Só Letra e Cifras: as partituras foram removidas por ordem do
 * Fabio em 19/12/2026 às 21:26 ("remover as partituras dessa
 * aplicação, deixar letras e cifras, e limpar rastros") — não
 * reintroduzir partitura nem criar/tocar música sem ele pedir.
 * Fontes, todas no aparelho dele (nada embutido no aplicativo):
 * 1. Módulo `HarpaCrista.ebapp` (Aplicações): letra dos hinos 1–640,
 *    gerado dos arquivos que o Fabio enviou para uso dele. O
 *    conteúdo NÃO vai para o GitHub; no repositório ficam só este
 *    código e o manifesto sem letra.
 * 2. Cifras: arquivo `HARPACRISTA-cifrada.bok.mybible` na pasta
 *    `books` do MySword que o aplicativo já acessa como fonte. Lido
 *    somente leitura (tabela `journal`, como todo .bok); a imagem do
 *    hino cifrado vem referenciada no HTML (`<img src='1.jpg'/>`) e
 *    fica como blob na tabela `data` — quem resolve é o
 *    `resolveDictionaryImageUrl` (media-cache.js), com variantes do
 *    nome/número e blob binário, base64 ou hex. Ausente, a tela diz
 *    onde colocar — nunca inventa cifra.
 */

import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { formatMySwordDictionaryData } from './mysword-dictionary.js';

export const HARPA_EBAPP_ID = 'harpa-crista';
export const HARPA_CIFRADA_FILE = 'HARPACRISTA-cifrada.bok.mybible';
export const HARPA_CIFRADA_FOLDER = '/storage/emulated/0/mysword/books/';

let indiceCache = null;
let buscaCache = null;
// Cache da letra com teto LRU: o despejado é relido do módulo
// quando pedido de novo.
const letraCache = new Map();
const LETRA_CACHE_MAX = 60;

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet(cache, key, value, max) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > max) cache.delete(cache.keys().next().value);
}

/** Limpa os caches da Harpa (botão "Tentar de novo" da tela). */
export function clearHarpaServiceCaches() {
  indiceCache = null;
  buscaCache = null;
  letraCache.clear();
  cifradaDiagCache = null;
  cifradaDiagAt = 0;
}

export function harpaMissingMessage() {
  return ebappMissingMessage(HARPA_EBAPP_ID);
}

function pad3(n) {
  return String(Number(n) || 0).padStart(3, '0');
}

/** Índice dos hinos 1–640: número, título, primeira linha. */
export async function loadHarpaIndice() {
  if (indiceCache) return indiceCache;
  const data = await loadEbAppJson(HARPA_EBAPP_ID, 'indice');
  const hinos = Array.isArray(data && data.hinos) ? data.hinos : [];
  indiceCache = {
    hinos,
    cobertura: (data && data.cobertura) || null
  };
  return indiceCache;
}


/* ------------------------------------------------------------------ */
/* Coros: normalização dos blocos da letra                              */
/* ------------------------------------------------------------------ */

// No arquivo original do Fabio (HARPA_CRISTA_710.bok) o coro vem em
// CAIXA ALTA depois da 1.ª estrofe (ou sem número, quando a letra é
// corrida) e a assinatura do autor são iniciais no fim ("P.L.M.").
// A geração do módulo assumiu "1.ª estrofe = 4 linhas, resto até a
// 2.ª = coro", o que errou em três padrões (relato de Fabio,
// 19/12/2026 21:25, hinos 333/345/338; varredura nos 640):
//  - hino sem coro com assinatura sozinha no fim: a assinatura virou
//    "Coro" (23 hinos);
//  - coro sem estrofe 2 depois (falta ou fora de ordem no original,
//    ex.: 338 vem 1, coro, 4, 3): o coro engoliu as estrofes
//    numeradas seguintes (21 hinos);
//  - 1.ª estrofe com menos de 4 linhas e coro em caixa alta: o coro
//    foi engolido pela estrofe e o hino ficou sem coro (ex.: 49, 498).
// A normalização abaixo corrige os blocos na leitura — vale mesmo
// com o módulo antigo já no tablet — sem inventar nem reordenar
// linhas: só reparte onde o original marca (número, caixa alta,
// assinatura, marcador "Coro N").
const HARPA_ASSINATURA_RE = /^([A-ZÀ-Ú]\.\s*){2,}[.,]?$/;
const HARPA_ESTROFE_NUM_RE = /^\d+\s*[.)]/;
const HARPA_CORO_MARCADOR_RE = /^coro\s*\d*\s*[:.-]?$/i;

function harpaLinhaCaixaAlta(linha) {
  const letras = String(linha || '').replace(/[^\p{L}]/gu, '');
  if (letras.length < 4 || HARPA_ASSINATURA_RE.test(linha)) return false;
  const altas = letras.replace(/[^\p{Lu}]/gu, '').length;
  return altas / letras.length > 0.85;
}

export function normalizeHarpaBlocos(blocos) {
  const entrada = Array.isArray(blocos) ? blocos : [];
  const temCoro = entrada.some((b) => b && b.tipo === 'coro'
    && !(b.linhas && b.linhas.length === 1 && HARPA_ASSINATURA_RE.test(b.linhas[0])));
  const saida = [];
  const empurrar = (tipo, linhas) => {
    const limpas = (linhas || []).filter((l) => String(l || '').trim());
    if (limpas.length) saida.push({ tipo, linhas: limpas });
  };
  entrada.forEach((bloco, idx) => {
    const linhas = Array.isArray(bloco && bloco.linhas) ? bloco.linhas : [];
    let tipo = (bloco && bloco.tipo) || 'estrofe';
    // Assinatura sozinha nunca é coro nem estrofe.
    if (linhas.length === 1 && HARPA_ASSINATURA_RE.test(linhas[0])) {
      empurrar('assinatura', linhas);
      return;
    }
    let atual = [];
    let atualTipo = tipo;
    const fechar = () => { empurrar(atualTipo, atual); atual = []; };
    linhas.forEach((linha, i) => {
      const texto = String(linha || '');
      if (HARPA_CORO_MARCADOR_RE.test(texto.trim())) {
        fechar();
        atualTipo = 'coro';
        return; // marcador "Coro 1" do original não é linha cantada
      }
      if (i > 0 && HARPA_ESTROFE_NUM_RE.test(texto.trim())) {
        // Estrofe numerada dentro de outro bloco (coro que engoliu):
        // ela volta a ser estrofe, na ordem do original.
        fechar();
        atualTipo = 'estrofe';
      } else if (idx === 0 && !temCoro && atualTipo === 'estrofe'
        && harpaLinhaCaixaAlta(texto)
        && linhas.slice(i).every((l) => harpaLinhaCaixaAlta(l)
          || HARPA_ASSINATURA_RE.test(String(l || '')))) {
        // Coro em caixa alta engolido pela 1.ª estrofe curta.
        fechar();
        atualTipo = 'coro';
      }
      if (HARPA_ASSINATURA_RE.test(texto.trim()) && i === linhas.length - 1 && atual.length) {
        fechar();
        empurrar('assinatura', [texto]);
        atualTipo = tipo;
        return;
      }
      atual.push(texto);
    });
    fechar();
  });
  return saida;
}

export async function loadHarpaLetra(numero) {
  const n = Number(numero) || 0;
  const cachedLetra = lruGet(letraCache, n);
  if (cachedLetra !== undefined) return cachedLetra;
  const data = await loadEbAppJson(HARPA_EBAPP_ID, `letra-${pad3(n)}`);
  if (data && Array.isArray(data.blocos)) {
    data.blocos = normalizeHarpaBlocos(data.blocos);
  }
  lruSet(letraCache, n, data, LETRA_CACHE_MAX);
  return data;
}


function foldText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Busca por número, título ou trecho da letra. O trecho usa a chave
 * `busca` do módulo (texto dobrado sem acento), carregada uma vez.
 */
export async function searchHarpaHinos(query) {
  const { hinos } = await loadHarpaIndice();
  const q = foldText(query).trim();
  if (!q) return hinos;
  const num = /^\d{1,3}$/.test(q) ? Number(q) : 0;
  let textos = null;
  if (!num) {
    if (!buscaCache) {
      const data = await loadEbAppJson(HARPA_EBAPP_ID, 'busca').catch(() => null);
      buscaCache = (data && data.textos) || {};
    }
    textos = buscaCache;
  }
  const terms = q.split(/\s+/).filter(Boolean);
  return hinos.filter((h) => {
    if (num) return h.n === num || String(h.n).startsWith(q);
    const title = foldText(h.titulo);
    if (terms.every((t) => title.includes(t))) return true;
    const body = textos ? String(textos[String(h.n)] || '') : '';
    return body && terms.every((t) => body.includes(t));
  });
}

/* ------------------------------------------------------------------ */
/* Cifras: HARPACRISTA-cifrada.bok.mybible na pasta books do MySword  */
/* ------------------------------------------------------------------ */

function foldFileName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*\(\d+\)(?=(\.[a-z0-9]+)+$)/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * É o arquivo de cifras? Tolerante a caixa, acento, separador e
 * extensão: HARPACRISTA-cifrada.bok.mybible, harpa_crista_cifrada.mybible,
 * "Harpa Cristã Cifrada.bok" etc. Exige "harpa" e "cifra" no nome e
 * extensão de módulo MySword — nunca pega o arquivo de letra (710).
 */
export function isHarpaCifradaFileName(name) {
  const raw = String(name || '');
  if (!/\.(bok\.mybible|mybible|bok)$/i.test(raw.trim())) return false;
  const folded = foldFileName(raw.replace(/\.(bok\.mybible|mybible|bok)$/i, ''));
  return folded.includes('harpa') && folded.includes('cifra');
}

let cifradaDiagCache = null;
let cifradaDiagAt = 0;
// Resultado negativo também fica em cache por um tempo (lote A16):
// sem isto, cada abertura da aba Cifras repetia a varredura inteira
// das pastas. "Procurar de novo" passa force=true e ignora o cache.
const CIFRADA_NEGATIVE_TTL_MS = 60000;

/**
 * Acha o arquivo de cifras onde o aplicativo já acessa (Fabio relatou
 * em 19/12/2026: "o arquivo está lá" e a aba dizia não encontrado —
 * a busca antiga olhava só os módulos registrados com nome exato).
 * Agora procura, nesta ordem: módulos registrados de todos os tipos,
 * pastas das fontes registradas e pastas conhecidas do MySword/
 * aplicativo em cada armazenamento. Devolve { path, searched,
 * candidates } — diagnóstico honesto para a tela mostrar onde olhou
 * e que arquivos de Harpa viu, em vez de só "não encontrado".
 */
export async function findHarpaCifrada(force = false) {
  if (!force && cifradaDiagCache
    && (cifradaDiagCache.path || Date.now() - cifradaDiagAt < CIFRADA_NEGATIVE_TTL_MS)) {
    return cifradaDiagCache;
  }
  const diag = { path: '', searched: [], candidates: [] };
  if (!nativeBridge.isNative || !nativeBridge.isNative()) return diag;

  const consider = (path) => {
    const clean = String(path || '').trim();
    if (!clean) return false;
    const file = clean.split('/').pop() || '';
    if (foldFileName(file).includes('harpa') && /\.(bok\.mybible|mybible|bok)$/i.test(file)) {
      if (!diag.candidates.includes(clean)) diag.candidates.push(clean);
    }
    if (isHarpaCifradaFileName(file)) {
      diag.path = clean;
      return true;
    }
    return false;
  };

  // 1) Módulos registrados, todos os tipos numa chamada só (lote
  //    A16: eram 6 chamadas, uma por tipo; listModules() sem tipo
  //    devolve o registro inteiro, inclusive o .bok como livro).
  try {
    const res = await nativeBridge.listModules();
    const modules = res && Array.isArray(res.modules) ? res.modules : [];
    for (const m of modules) {
      if (consider(m && (m.path || m.filePath))) { cifradaDiagCache = diag; cifradaDiagAt = Date.now(); return diag; }
    }
  } catch (err) { /* sem registro listável: segue para as pastas */ }
  diag.searched.push('módulos registrados no aplicativo');

  // 2) Pastas das fontes registradas + pastas conhecidas.
  const folders = new Set();
  try {
    const res = await nativeBridge.listSources();
    const sources = res && Array.isArray(res.sources) ? res.sources : [];
    for (const src of sources) {
      const sp = String((src && (src.path || src.folderPath)) || '').trim();
      if (!sp) continue;
      if (consider(sp)) { cifradaDiagCache = diag; cifradaDiagAt = Date.now(); return diag; }
      folders.add(/\.[a-z0-9]+$/i.test(sp) ? sp.replace(/\/[^/]+$/, '') : sp);
    }
  } catch (err) { /* sem fontes listáveis */ }

  const roots = ['/storage/emulated/0'];
  try {
    const res = await nativeBridge.getStorageRoots();
    const list = res && Array.isArray(res.roots) ? res.roots : [];
    for (const r of list) {
      const rp = String((r && (r.path || r)) || '').replace(/\/$/, '');
      if (rp && !roots.includes(rp)) roots.push(rp);
    }
  } catch (err) { /* só o armazenamento interno */ }
  for (const root of roots) {
    // Sem a pasta Download do Android (regra do Fabio): módulo novo
    // só entra por EstudoBiblico/Download; cifras continuam achadas
    // em mysword/books e nas fontes registradas.
    for (const sub of ['mysword/books', 'MySword/books', 'mysword', 'EstudoBiblico/Download', 'EstudoBiblico/Modulos']) {
      folders.add(`${root}/${sub}`);
    }
  }

  for (const folder of folders) {
    diag.searched.push(folder);
    try {
      const res = await nativeBridge.fmListDirectory({ path: folder });
      const entries = res && Array.isArray(res.entries) ? res.entries : [];
      for (const e of entries) {
        if (e && e.isDirectory) continue;
        if (consider(e && (e.path || (folder + '/' + (e.name || ''))))) {
          cifradaDiagCache = diag;
          cifradaDiagAt = Date.now();
          return diag;
        }
      }
    } catch (err) { /* pasta ausente/sem permissão: segue */ }
  }

  cifradaDiagCache = diag;
  cifradaDiagAt = Date.now();
  return diag;
}

export async function findHarpaCifradaPath() {
  const diag = await findHarpaCifrada();
  return diag.path || '';
}

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

/**
 * Cifra de um hino no arquivo do tablet. O .bok guarda cada hino na
 * tabela `journal` (id/título = número, content = HTML, podendo ser
 * imagem do hino cifrado). Devolve { html, modulePath } ou null se o
 * arquivo/hino não estiver lá.
 */
let cifradaRegisteredPath = '';

/**
 * Autoriza SOMENTE o arquivo de cifras achado (Fabio, 19/12/2026:
 * o arquivo estava no tablet, mas a consulta era bloqueada com
 * "módulo fora da lista de fontes autorizadas" — .bok.mybible não
 * era formato registrável). Registra esse único arquivo como fonte
 * Livro MySword pelo caminho legítimo (addSource), sem afrouxar a
 * proteção para nenhum outro arquivo.
 */
async function ensureCifradaAuthorized(path) {
  if (!path || cifradaRegisteredPath === path) return;
  await nativeBridge.addSource({
    path,
    mode: 'file',
    recursive: false,
    resourceKind: 'book',
    formatId: 'mysword_bok'
  });
  cifradaRegisteredPath = path;
}

let cifraNumerosCache = null;
let cifraJournalIndexCache = null;
let cifraDataSchemaCache = null;

function quoteIdent(name) {
  return '"' + String(name || '').replace(/"/g, '""') + '"';
}

/** Número no começo do título ("2. SAUDOSA..." -> 2; "002" -> 2). */
function hymnNumberFromTitle(title) {
  const m = String(title || '').match(/^\s*0*(\d{1,3})\s*(?:[.\-–—:)]|\s|$)/);
  return m ? Number(m[1]) : 0;
}

function hymnNameFromTitle(title) {
  return foldText(String(title || '').replace(/^\s*0*\d{1,3}\s*[.\-–—:)]?\s*/, '')).trim();
}

/**
 * Índice da tabela `journal` (id + título de cada linha, uma consulta
 * só). No arquivo real do Fabio (19/12/2026) o título é
 * "1. CHUVAS DE GRAÇA" e há 641 linhas para 640 hinos — o id pode
 * estar deslocado (journalFTS mostra docid 2 para o hino 1), então
 * quem manda é o número/nome no título, nunca o id sozinho.
 */
async function loadCifraJournalIndex(path) {
  if (cifraJournalIndexCache && cifraJournalIndexCache.path === path) {
    return cifraJournalIndexCache.rows;
  }
  const res = await nativeBridge.queryModule(path, 'SELECT id, title FROM journal', []);
  const rows = (res && Array.isArray(res.rows) ? res.rows : []).map((row) => {
    const title = String(rowField(row, 'title') || '');
    return {
      id: rowField(row, 'id'),
      title,
      numero: hymnNumberFromTitle(title),
      nome: hymnNameFromTitle(title)
    };
  });
  cifraJournalIndexCache = { path, rows };
  return rows;
}

/** Colunas reais da tabela `data` (varia conforme o conversor). */
async function loadCifraDataSchema(path) {
  if (cifraDataSchemaCache && cifraDataSchemaCache.path === path) {
    return cifraDataSchemaCache.cols;
  }
  let cols = [];
  try {
    const res = await nativeBridge.queryModule(path, 'PRAGMA table_info("data")', []);
    cols = (res && Array.isArray(res.rows) ? res.rows : [])
      .map((row) => String(rowField(row, 'name') || ''))
      .filter(Boolean);
  } catch (err) { cols = []; }
  cifraDataSchemaCache = { path, cols };
  return cols;
}

function cifraContentKind(raw) {
  const text = String(raw || '');
  if (!text.trim()) return 'vazio';
  if (/^\[BLOB\b/i.test(text.trim())) return 'imagem';
  if (/<img\b/i.test(text)) return 'imagem-html';
  if (/\[[A-G][#b]?(?:m|maj|min|dim|aug|sus|add)?\d*(?:\/[A-G][#b]?)?\]/.test(text)) return 'cifra-texto';
  if (/<(?:p|br|div|span|b|strong|i|em)\b/i.test(text)) return 'html';
  if (text.trim().length > 1000 && !/\s/.test(text.trim().slice(0, 200))) return 'imagem';
  return 'texto';
}

/** Números de imagem citados no HTML (src='2.jpg' -> 2). */
function imgNumbersInHtml(raw) {
  const nums = [];
  const re = /<img\b[^>]*\bsrc\s*=\s*['"]?[^'">]*?0*(\d{1,3})\.(?:jpe?g|png|gif|webp)\b/gi;
  let m;
  while ((m = re.exec(String(raw || ''))) !== null) nums.push(Number(m[1]));
  return nums;
}

/** Números de hino presentes no arquivo de cifras (para o selo da lista). */
export async function loadHarpaCifraNumeros() {
  if (cifraNumerosCache) return cifraNumerosCache;
  const path = await findHarpaCifradaPath();
  if (!path) return null;
  await ensureCifradaAuthorized(path);
  const numeros = new Set();
  const journal = await loadCifraJournalIndex(path).catch(() => []);
  for (const row of journal) if (row.numero) numeros.add(row.numero);
  // Imagens guardadas pelo nome na tabela data (ex.: id "2.jpg").
  try {
    const cols = await loadCifraDataSchema(path);
    const idCol = cols.find((c) => /^(id|name|filename|file|path|src)$/i.test(c));
    if (idCol) {
      const res = await nativeBridge.queryModule(
        path, `SELECT ${quoteIdent(idCol)} AS v FROM "data"`, []
      );
      for (const row of (res && Array.isArray(res.rows) ? res.rows : [])) {
        const m = String(rowField(row, 'v') || '').match(/(?:^|\/)0*(\d{1,3})\.(?:jpe?g|png|gif|webp)$/i);
        if (m) numeros.add(Number(m[1]));
      }
    }
  } catch (err) { /* selo fica só pelo journal */ }
  cifraNumerosCache = numeros;
  return numeros;
}

/**
 * Cifra de um hino, busca robusta (Fabio, 19/12/2026, hino 2:
 * "Sem cifra deste hino no arquivo" com o arquivo presente).
 * A busca antiga só tentava id/título exatos ("002"/"2"), mas no
 * arquivo real o título é "2. SAUDOSA LEMBRANÇA", o id pode estar
 * deslocado e a página/imagem da cifra mora na tabela `data`
 * (HTML terminando em <img src='2.jpg'/>). Agora, nesta ordem:
 * 1) journal pelo número no título, depois pelo nome do hino, depois
 *    id igual/deslocado somente se o título confirmar o hino;
 * 2) data pela imagem citada no conteúdo ('2.jpg'/'002.jpg'), pelo
 *    id/nome do arquivo e por título/relativeorder confirmados;
 * 3) se nada servir, devolve diagnóstico (o que foi procurado e os
 *    títulos vizinhos achados) para a tela mostrar — nunca inventa
 *    cifra e nunca mostra a letra pura como se fosse cifra.
 */
export async function loadHarpaCifra(numero, titulo = '') {
  const n = Number(numero) || 0;
  const path = await findHarpaCifradaPath();
  if (!path) return null;
  const diag = { searched: [], neighbors: [], journal: null };
  let registerError = '';
  try {
    await ensureCifradaAuthorized(path);
  } catch (err) {
    registerError = err && err.message ? err.message : String(err || '');
  }
  const nomeAlvo = foldText(titulo).trim();
  const finish = (raw, origem) => {
    const formatted = formatMySwordDictionaryData(raw);
    return { html: formatted.html, modulePath: path, origem, diag };
  };

  // 1) journal: número no título manda; nome confirma; id só com título.
  let journal = [];
  let journalHtmlFallback = '';
  try {
    journal = await loadCifraJournalIndex(path);
  } catch (err) {
    if (!registerError && err && err.message) registerError = err.message;
  }
  diag.searched.push(`tabela journal (${journal.length} linhas) pelo título "${n}." e pelo nome do hino`);
  for (const vizinho of [n - 1, n + 1]) {
    const hit = journal.find((r) => r.numero === vizinho);
    if (hit) diag.neighbors.push({ n: vizinho, title: hit.title });
  }
  let journalRow = journal.find((r) => r.numero === n) || null;
  if (!journalRow && nomeAlvo) {
    journalRow = journal.find((r) => r.nome && (r.nome === nomeAlvo || r.nome.includes(nomeAlvo))) || null;
  }
  if (!journalRow) {
    journalRow = journal.find((r) =>
      [n, n + 1, n - 1].includes(Number(r.id)) && r.numero === n) || null;
  }
  if (journalRow) {
    diag.journal = { id: journalRow.id, title: journalRow.title };
    try {
      const res = await nativeBridge.queryModule(
        path, 'SELECT id, title, content FROM journal WHERE id = ? LIMIT 1', [journalRow.id]
      );
      const rows = res && Array.isArray(res.rows) ? res.rows : [];
      const raw = rows.length ? String(rowField(rows[0], 'content') || '') : '';
      const kind = cifraContentKind(raw);
      if (kind === 'imagem-html' || kind === 'cifra-texto') {
        return finish(raw, 'journal');
      }
      if (kind === 'html') journalHtmlFallback = raw;
      if (kind === 'imagem') return finish(`<p><img src='${n}.jpg'/></p>`, 'journal-imagem');
      if (kind === 'texto') {
        diag.searched.push('o journal traz só a letra deste hino, sem cifra nem imagem — procurei a cifra na tabela data');
      }
    } catch (err) {
      if (!registerError && err && err.message) registerError = err.message;
    }
  }

  // 2) data: página/imagem da cifra.
  const cols = await loadCifraDataSchema(path).catch(() => []);
  const col = (names) => cols.find((c) => names.includes(c.toLowerCase())) || '';
  const contentCol = col(['content', 'conteudo', 'data', 'html', 'texto']);
  const idCol = col(['id', 'name', 'filename', 'file', 'file_name', 'path', 'src', 'nome', 'arquivo']);
  const titleCol = col(['title', 'titulo']);
  const orderCol = col(['relativeorder', 'relative_order', 'ordem', 'position', 'posicao']);
  diag.searched.push(
    `tabela data (colunas: ${cols.join(', ') || 'não lidas'}) pela imagem "${n}.jpg"/"${pad3(n)}.jpg" no conteúdo, pelo nome do arquivo e pela ordem/título`
  );
  const acceptDataRaw = (raw, matchedBy) => {
    const kind = cifraContentKind(raw);
    if (kind === 'vazio') return null;
    const imgNums = imgNumbersInHtml(raw);
    // Página que cita imagem de outro hino não é a cifra deste.
    if (imgNums.length && !imgNums.includes(n)) return null;
    if (kind === 'imagem') return finish(`<p><img src='${n}.jpg'/></p>`, matchedBy);
    if (kind === 'imagem-html' || kind === 'cifra-texto' || kind === 'html') {
      return finish(raw, matchedBy);
    }
    return null;
  };
  if (contentCol) {
    const qContent = quoteIdent(contentCol);
    const selectCols = [idCol, titleCol, orderCol, contentCol].filter(Boolean)
      .map(quoteIdent).join(', ');
    const tryDataQuery = async (where, params, matchedBy, requireImg = false) => {
      try {
        const res = await nativeBridge.queryModule(
          path, `SELECT ${selectCols} FROM "data" WHERE ${where} LIMIT 5`, params
        );
        for (const row of (res && Array.isArray(res.rows) ? res.rows : [])) {
          const rawRow = String(rowField(row, contentCol) || '');
          if (requireImg && !imgNumbersInHtml(rawRow).includes(n)) continue;
          const hit = acceptDataRaw(rawRow, matchedBy);
          if (hit) return hit;
        }
      } catch (err) {
        if (!registerError && err && err.message) registerError = err.message;
      }
      return null;
    };

    // 2a) imagem citada no conteúdo da página (src='2.jpg' etc.).
    const likePatterns = [];
    for (const base of [`${n}.jpg`, `${pad3(n)}.jpg`, `${n}.jpeg`, `${pad3(n)}.jpeg`, `${n}.png`, `${pad3(n)}.png`]) {
      likePatterns.push(`%'${base}'%`, `%"${base}"%`, `%/${base}'%`, `%/${base}"%`, `%= ${base}%`, `%=${base}%`);
    }
    let hit = await tryDataQuery(
      likePatterns.map(() => `${qContent} LIKE ?`).join(' OR '),
      likePatterns,
      'data-imagem-no-conteudo'
    );
    if (hit) return hit;

    // 2b) linha da imagem pelo nome/id do arquivo.
    if (idCol) {
      const names = [`${n}.jpg`, `${pad3(n)}.jpg`, `${n}.jpeg`, `${pad3(n)}.jpeg`,
        `${n}.png`, `${pad3(n)}.png`, String(n), pad3(n)];
      hit = await tryDataQuery(
        `${quoteIdent(idCol)} IN (${names.map(() => '?').join(', ')}) COLLATE NOCASE`,
        names,
        'data-nome-do-arquivo'
      );
      if (hit) return hit;
    }

    // 2c) título da página começando com o número ou com o nome.
    if (titleCol) {
      const patterns = [`${n}.%`, `${n} %`, `${pad3(n)}%`];
      if (titulo) patterns.push(`%${titulo}%`);
      hit = await tryDataQuery(
        patterns.map(() => `${quoteIdent(titleCol)} LIKE ?`).join(' OR '),
        patterns,
        'data-titulo'
      );
      if (hit) return hit;
    }

    // 2d) ordem da página, só aceitando se a página confirmar o hino
    // (imagem citada é a deste hino — acceptDataRaw já barra outra).
    if (orderCol) {
      hit = await tryDataQuery(
        `${quoteIdent(orderCol)} IN (?, ?, ?)`,
        [n, n + 1, n - 1],
        'data-ordem',
        true
      );
      if (hit) return hit;
    }
  }

  if (journalHtmlFallback) return finish(journalHtmlFallback, 'journal-html');
  return { html: '', modulePath: path, error: registerError, diag };
}


// FIM harpa-service.js
