/**
 * Harpa Cristã — serviço de dados (pedido do Fabio, 19/12/2026).
 *
 * Fontes, todas no aparelho dele (nada embutido no aplicativo):
 * 1. Módulo `HarpaCrista.ebapp` (Aplicações): letra dos hinos 1–640 e
 *    imagens de partitura separadas por hino, gerado dos arquivos que
 *    o Fabio enviou para uso dele. O conteúdo NÃO vai para o GitHub;
 *    no repositório ficam só este código e o manifesto sem letra/imagem.
 * 2. Cifras: arquivo `HARPACRISTA-cifrada.bok.mybible` na pasta
 *    `books` do MySword que o aplicativo já acessa como fonte. Lido
 *    somente leitura (tabela `journal`, como todo .bok); a imagem do
 *    hino cifrado vem referenciada no HTML (`<img src='1.jpg'/>`) e
 *    fica como blob na tabela `data` — quem resolve é o
 *    `resolveDictionaryImageUrl` (media-cache.js), com variantes do
 *    nome/número e blob binário, base64 ou hex. Ausente, a tela diz
 *    onde colocar — nunca inventa cifra.
 * 3. Tocar a partitura: leitura por IA (Gemini, com a chave que o
 *    Fabio já configurou no aplicativo) devolve notas estruturadas,
 *    guardadas em cache no aparelho; a reprodução é síntese WebAudio
 *    local (offline depois da leitura). É experimental e declarado:
 *    a leitura pode errar nota/ritmo e deve ser conferida na imagem.
 *    Projeto detalhado para aperfeiçoar: docs/estado-atual.md.
 */

import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { formatMySwordDictionaryData } from './mysword-dictionary.js';
import {
  normalizeHarpaScoreV2,
  getStoredHarpaScore,
  saveStoredHarpaScore,
  validateHarpaScore,
  beatsPerMeasure
} from './harpa-score-schema.js';

export const HARPA_EBAPP_ID = 'harpa-crista';
export const HARPA_CIFRADA_FILE = 'HARPACRISTA-cifrada.bok.mybible';
export const HARPA_CIFRADA_FOLDER = '/storage/emulated/0/mysword/books/';
const NOTAS_CACHE_KEY = 'gobible_harpa_notas_v1';

let indiceCache = null;
let buscaCache = null;
// Caches com teto LRU (lote A16, 19/12/2026): partitura é imagem
// grande em data URL — sem teto, abrir muitos hinos acumulava tudo
// na WebView. O despejado é relido do módulo quando pedido de novo.
const letraCache = new Map();
const partituraCache = new Map();
const LETRA_CACHE_MAX = 60;
const PARTITURA_CACHE_MAX = 15;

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
  partituraCache.clear();
  cifradaDiagCache = null;
  cifradaDiagAt = 0;
}

export function harpaMissingMessage() {
  return ebappMissingMessage(HARPA_EBAPP_ID);
}

function pad3(n) {
  return String(Number(n) || 0).padStart(3, '0');
}

/** Índice dos hinos 1–640: número, título, primeira linha, partitura. */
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

/** Imagens da partitura do hino (1 ou mais partes), em data URL. */
export async function loadHarpaPartitura(numero) {
  const n = Number(numero) || 0;
  const cachedPartitura = lruGet(partituraCache, n);
  if (cachedPartitura !== undefined) return cachedPartitura;
  const data = await loadEbAppJson(HARPA_EBAPP_ID, `partitura-${pad3(n)}`);
  lruSet(partituraCache, n, data, PARTITURA_CACHE_MAX);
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

/* ------------------------------------------------------------------ */
/* Música pré-computada (musica-NNN) + cascata de fontes — item H1    */
/* ------------------------------------------------------------------ */

/**
 * Música pré-computada fora do tablet (plano H1/H5): primeiro a chave
 * `musica-NNN` dentro do próprio HarpaCrista.ebapp (v2 futuro), depois
 * o módulo complementar opcional HarpaMusica.ebapp, se estiver
 * registrado no aparelho. Ausência é silenciosa (null) — nunca erro,
 * nunca aviso de módulo faltando: o módulo é opcional e NÃO entra no
 * pré-voo enquanto não existir.
 */
export async function loadPrecomputedHarpaMusica(numero) {
  const n = Number(numero) || 0;
  const key = `musica-${pad3(n)}`;
  try {
    const data = await loadEbAppJson(HARPA_EBAPP_ID, key);
    const score = normalizeHarpaScoreV2(
      { ...data, origem: (data && data.origem) || 'modulo_musica' }, n
    );
    if (score) return score;
  } catch (err) { /* chave ausente no módulo atual: segue */ }
  try {
    if (!nativeBridge.isNative || !nativeBridge.isNative()) return null;
    let modules = [];
    for (const kind of ['application', undefined]) {
      try {
        const res = await nativeBridge.listModules(kind);
        modules = modules.concat(res && Array.isArray(res.modules) ? res.modules : []);
      } catch (err) { /* segue */ }
    }
    const hit = modules.find((m) => {
      const file = String((m && (m.fileName || String(m.path || '').split('/').pop())) || '');
      return foldFileName(file) === 'harpamusicaebapp' && m.path;
    });
    if (!hit) return null;
    const res = await nativeBridge.queryModule(
      hit.path,
      'SELECT parte, dados FROM EbDados WHERE chave = ? ORDER BY parte ASC',
      [key]
    );
    const rows = res && Array.isArray(res.rows) ? res.rows : [];
    if (!rows.length) return null;
    const text = rows.map((row) => String(rowField(row, 'dados') || '')).join('');
    const data = JSON.parse(text);
    return normalizeHarpaScoreV2(
      { ...data, origem: (data && data.origem) || 'modulo_musica' }, n
    );
  } catch (err) {
    return null;
  }
}

/**
 * Cascata de fonte musical (plano, seção 2): edição conferida pelo
 * Fabio vence sempre; depois música pré-computada do módulo; depois
 * cache de leitura anterior no aparelho; senão null (a tela oferece
 * ler com IA ou tocar pelas cifras).
 */
export async function resolveHarpaScore(numero) {
  const stored = await getStoredHarpaScore(numero).catch(() => null);
  if (stored && stored.origem === 'usuario') return stored;
  const precomputed = await loadPrecomputedHarpaMusica(numero).catch(() => null);
  if (precomputed) return precomputed;
  return stored;
}

/* ------------------------------------------------------------------ */
/* Notas lidas da partitura (cache no aparelho) + síntese WebAudio    */
/* ------------------------------------------------------------------ */

function readNotasCache() {
  try {
    const raw = window.localStorage.getItem(NOTAS_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

export function getCachedHarpaNotas(numero) {
  const cache = readNotasCache();
  const entry = cache[String(Number(numero) || 0)];
  return entry && Array.isArray(entry.notas) && entry.notas.length ? entry : null;
}

export function saveCachedHarpaNotas(numero, entry) {
  try {
    const cache = readNotasCache();
    cache[String(Number(numero) || 0)] = entry;
    window.localStorage.setItem(NOTAS_CACHE_KEY, JSON.stringify(cache));
  } catch (err) { /* cota cheia: toca sem guardar */ }
}

export function clearCachedHarpaNotas(numero) {
  try {
    const cache = readNotasCache();
    delete cache[String(Number(numero) || 0)];
    window.localStorage.setItem(NOTAS_CACHE_KEY, JSON.stringify(cache));
  } catch (err) { /* sem cache para limpar */ }
}

/**
 * Valida e normaliza as notas devolvidas pela leitura por IA.
 * Nota: { midi, inicio (batidas), duracao (batidas), voz }.
 * Fora do piano/tempo plausível é descartado, nunca inventado.
 */
export function sanitizeHarpaNotas(raw) {
  const list = raw && Array.isArray(raw.notas) ? raw.notas : [];
  const notas = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const midi = Math.round(Number(item.midi));
    const inicio = Number(item.inicio);
    const duracao = Number(item.duracao);
    if (!Number.isFinite(midi) || midi < 21 || midi > 108) continue;
    if (!Number.isFinite(inicio) || inicio < 0 || inicio > 2000) continue;
    if (!Number.isFinite(duracao) || duracao <= 0 || duracao > 32) continue;
    notas.push({
      midi,
      inicio: Math.round(inicio * 48) / 48,
      duracao: Math.round(duracao * 48) / 48,
      voz: item.voz === 'baixo' ? 'baixo' : 'melodia'
    });
  }
  notas.sort((a, b) => a.inicio - b.inicio || b.midi - a.midi);
  const andamento = Math.round(Number(raw && raw.andamento)) || 72;
  return {
    notas: notas.slice(0, 4000),
    andamento: Math.max(30, Math.min(208, andamento)),
    compasso: String((raw && raw.compasso) || '').slice(0, 12),
    armadura: String((raw && raw.armadura) || '').slice(0, 40)
  };
}

/**
 * Lê a partitura (imagens do módulo) com a IA já configurada no
 * aplicativo e devolve notas estruturadas. Envia a imagem ao Gemini
 * com a chave do Fabio — só quando ele toca no botão, declarado na
 * tela. Resultado válido fica em cache: tocar de novo é offline.
 */
async function shrinkScoreImage(dataUrl) {
  // Imagem do módulo pode ser grande; enviar inteira deixa a leitura
  // lenta a ponto de parecer travada (relato do Fabio, 19/12/2026:
  // ficou em "Lendo a partitura..." e não leu). Reduz para no máximo
  // 1600px de largura em JPEG antes de enviar; se algo falhar, usa a
  // original.
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const maxW = 1600;
    if (!img.naturalWidth || img.naturalWidth <= maxW) {
      const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
      return m ? { mimeType: m[1], data: m[2] } : null;
    }
    const scale = maxW / img.naturalWidth;
    const canvas = document.createElement('canvas');
    canvas.width = maxW;
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', 0.85);
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(out);
    return m ? { mimeType: m[1], data: m[2] } : null;
  } catch (err) {
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(String(dataUrl || ''));
    return m ? { mimeType: m[1], data: m[2] } : null;
  }
}

export async function readHarpaScoreWithAi(numero, titulo, imagens, { onStage = null, signal = null } = {}) {
  const stage = (txt) => { if (typeof onStage === 'function') onStage(txt); };
  stage('Preparando a imagem da partitura…');
  const { callGeminiGenerateContent } = await import('../ai/gemini-client.js');
  const parts = [{
    text:
      `Transcreva a partitura do hino ${numero} (${titulo}) da Harpa Cristã ` +
      'nas imagens a seguir. É uma partitura de hinário a quatro vozes ' +
      '(clave de sol e clave de fá). Responda SOMENTE com JSON válido, ' +
      'sem markdown, neste formato: {"andamento":72,"compasso":"3/4",' +
      '"armadura":"Sol maior (1 sustenido)","notas":[{"midi":67,' +
      '"inicio":0,"duracao":1,"voz":"melodia"}]}. ' +
      'Regras: "midi" é o número MIDI da nota (dó central = 60); ' +
      '"inicio" e "duracao" em batidas da semínima, contadas do início ' +
      'da música (inclua a anacruse com início 0); inclua a melodia ' +
      '(voz "melodia", notas mais agudas da clave de sol) e o baixo ' +
      '(voz "baixo", notas mais graves da clave de fá); não inclua as ' +
      'vozes do meio; repita a nota quando ela se repetir; nota ligada ' +
      'vira uma nota só com a duração somada; se não conseguir ler um ' +
      'trecho, omita-o em vez de inventar. Andamento: use a indicação ' +
      'impressa (semínima = N); sem indicação, estime pelo caráter.'
  }];
  for (const img of imagens || []) {
    const shrunk = await shrinkScoreImage(String((img && img.dados) || ''));
    if (shrunk) parts.push({ inlineData: shrunk });
  }
  if (parts.length < 2) {
    throw new Error('Não há imagem de partitura deste hino para ler.');
  }
  const totalKb = Math.round(parts.slice(1).reduce((acc, p) => acc + p.inlineData.data.length, 0) * 3 / 4 / 1024);
  stage(`Enviando ${parts.length - 1} imagem(ns) (${totalKb} KB) para a leitura por IA…`);

  // Tempo limite de verdade: sem ele, uma chamada pendurada deixava o
  // botão em "Lendo a partitura…" para sempre.
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort('timeout'), 120000);
  const onOuterAbort = () => controller.abort('cancelado');
  if (signal) {
    if (signal.aborted) controller.abort('cancelado');
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  let res;
  try {
    res = await callGeminiGenerateContent({
      modelId: 'gemini-3.8-flash',
      contents: [{ role: 'user', parts }],
      thinkingLevel: 'MEDIUM',
      maxOutputTokens: 16384,
      taskKind: 'interactive',
      callerSource: 'harpa-crista-omr',
      signal: controller.signal
    });
  } catch (err) {
    if (controller.signal.aborted) {
      const reason = String(controller.signal.reason || '');
      throw new Error(reason === 'timeout'
        ? 'A leitura passou de 2 minutos e foi interrompida. Confira a internet e tente de novo — se repetir, copie o erro e me mande.'
        : 'Leitura cancelada.');
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
  stage('Organizando as notas lidas…');
  const text = String((res && res.text) || '');
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('A leitura por IA não devolveu notas utilizáveis. Tente de novo.');
  }
  let parsed = null;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch (err) {
    throw new Error('A leitura por IA veio ilegível. Tente de novo.');
  }
  const clean = sanitizeHarpaNotas(parsed);
  if (clean.notas.length < 8) {
    throw new Error(
      'A leitura por IA achou notas de menos para tocar com confiança. ' +
      'Confira a partitura na imagem e tente de novo.'
    );
  }
  const entry = {
    ...clean,
    fonte: 'leitura por IA (Gemini) da partitura do módulo',
    criadoEm: new Date().toISOString()
  };
  saveCachedHarpaNotas(numero, entry);
  return entry;
}

/**
 * Síntese local (WebAudio): melodia + baixo com timbre simples de
 * órgão/piano, andamento e transposição ajustáveis, metrônomo
 * opcional. Devolve { stop, duracaoSeg } — sem rede, sem arquivo.
 */
export function playHarpaNotas(entry, { andamento = 0, transposicao = 0, metronomo = false, onEnd = null } = {}) {
  const notas = entry && Array.isArray(entry.notas) ? entry.notas : [];
  if (!notas.length) throw new Error('Sem notas para tocar.');
  const bpm = Math.max(30, Math.min(208, Number(andamento) || Number(entry.andamento) || 72));
  const secPerBeat = 60 / bpm;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('Este aparelho não oferece síntese de áudio (WebAudio).');
  const ctx = new AudioCtx();
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.08;
  const totalBeats = notas.reduce((max, n) => Math.max(max, n.inicio + n.duracao), 0);
  const timers = [];
  let stopped = false;

  const scheduleNote = (nota) => {
    const midi = nota.midi + Math.max(-12, Math.min(12, Number(transposicao) || 0));
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const start = t0 + nota.inicio * secPerBeat;
    const dur = Math.max(0.09, nota.duracao * secPerBeat * 0.96);
    const gain = ctx.createGain();
    const peak = nota.voz === 'baixo' ? 0.16 : 0.2;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.02);
    gain.gain.setValueAtTime(peak, Math.max(start + 0.02, start + dur - 0.06));
    gain.gain.linearRampToValueAtTime(0, start + dur);
    gain.connect(master);
    for (const [type, level] of [['triangle', 1], ['sine', 0.55]]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = type === 'sine' ? freq * 2 : freq;
      const oscGain = ctx.createGain();
      oscGain.gain.value = level;
      osc.connect(oscGain);
      oscGain.connect(gain);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }
  };
  notas.forEach(scheduleNote);

  if (metronomo) {
    const beats = Math.ceil(totalBeats);
    for (let b = 0; b <= beats; b += 1) {
      const start = t0 + b * secPerBeat;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = b % 4 === 0 ? 1568 : 1046;
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.07);
      osc.connect(gain);
      gain.connect(master);
      osc.start(start);
      osc.stop(start + 0.09);
    }
  }

  const duracaoSeg = totalBeats * secPerBeat + 0.3;
  timers.push(window.setTimeout(() => {
    if (!stopped && typeof onEnd === 'function') onEnd();
    ctx.close().catch(() => {});
  }, duracaoSeg * 1000));

  return {
    duracaoSeg,
    stop() {
      stopped = true;
      timers.forEach((t) => window.clearTimeout(t));
      ctx.close().catch(() => {});
    }
  };
}

/* ------------------------------------------------------------------ */
/* H3 — Leitura por sistema (fatiador local + IA por faixa)           */
/* ------------------------------------------------------------------ */

const VOICE_FORMAT_EXAMPLE = '"s":[["G4",1],["A4",1]],"b":[["G2",2]]';

function systemPrompt({ numero, titulo, index, total, header, modo, diagnostico }) {
  const vozes = modo === 'completo'
    ? 's = soprano (melodia, hastes para cima na clave de sol), '
      + 'a = contralto (hastes para baixo na clave de sol), '
      + 't = tenor (hastes para cima na clave de fá), '
      + 'b = baixo (hastes para baixo na clave de fá). Inclua as quatro vozes.'
    : 's = soprano (melodia, hastes para cima na clave de sol) e '
      + 'b = baixo (hastes para baixo na clave de fá). Inclua só s e b.';
  const contexto = header
    ? `Contexto já definido pelo primeiro sistema — compasso ${header.compasso}, `
      + `tonalidade ${header.tonalidade}, armadura ${header.armadura}, `
      + `andamento ${header.andamento}. Mantenha esse contexto; `
      + `o compasso anterior terminou com melodia em ${header.ultimaNota || '—'}. `
    : 'Este é o primeiro sistema: leia também o cabeçalho (compasso, '
      + 'tonalidade, armadura e andamento impresso; sem andamento impresso, '
      + 'estime pelo caráter, entre 60 e 100). ';
  return (
    `Transcreva o sistema ${index + 1} de ${total} da partitura do hino `
    + `${numero} (${titulo}) da Harpa Cristã, na imagem a seguir (um sistema `
    + 'de hinário: clave de sol + clave de fá). Responda SOMENTE com JSON '
    + 'válido, sem markdown, neste formato: '
    + '{"andamento":78,"compasso":"4/4","tonalidade":"Sol maior",'
    + '"armadura":"1 sustenido","anacruseBatidas":0,"compassos":['
    + `{"secao":"estrofe",${VOICE_FORMAT_EXAMPLE}}]}. `
    + 'Regras: cada voz é lista de [nota, duração em semínimas]; nota como '
    + '"G4", "Bb3", "F#4" (dó central = C4) ou "R" para pausa; duração '
    + 'aceita 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4 (ponto soma metade); '
    + `${vozes} `
    + 'Um objeto por compasso, na ordem; a soma das durações de cada voz '
    + 'tem de fechar o compasso (exceto anacruse no início e o compasso '
    + 'final complementar); nota ligada entre compassos: reparta a duração '
    + 'entre os dois compassos; "secao" é "coro" só nos compassos do coro/'
    + 'refrão (quando houver marcação), senão "estrofe"; repetições: '
    + 'transcreva só o que está escrito, sem expandir; se não conseguir '
    + 'ler uma nota, use pausa "R" com a duração dela em vez de inventar. '
    + contexto
    + (diagnostico
      ? `Atenção: a leitura anterior deste sistema teve problema: ${diagnostico} `
        + 'Releia com cuidado redobrado, conferindo a soma de cada compasso.'
      : '')
  );
}

async function callSystemAi({ prompt, slice, thinkingLevel, signal }) {
  const { callGeminiGenerateContent } = await import('../ai/gemini-client.js');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort('timeout'), 45000);
  const onOuterAbort = () => controller.abort('cancelado');
  if (signal) {
    if (signal.aborted) controller.abort('cancelado');
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  try {
    const res = await callGeminiGenerateContent({
      modelId: 'gemini-3.8-flash',
      contents: [{
        role: 'user',
        parts: [
          { text: prompt },
          { inlineData: { mimeType: slice.mimeType, data: slice.base64 } }
        ]
      }],
      thinkingLevel,
      maxOutputTokens: 4096,
      taskKind: 'interactive',
      callerSource: 'harpa-crista-omr',
      signal: controller.signal
    });
    const text = String((res && res.text) || '');
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('resposta sem JSON');
    return JSON.parse(jsonMatch[0]);
  } catch (err) {
    if (controller.signal.aborted) {
      const reason = String(controller.signal.reason || '');
      const e = new Error(reason === 'timeout'
        ? 'tempo esgotado neste sistema (45s)'
        : 'Leitura cancelada.');
      e.cancelled = reason !== 'timeout';
      throw e;
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * H3: fatia a partitura em sistemas localmente e lê sistema a
 * sistema com a IA (faixa nítida, contexto fixo, progresso real,
 * cancelar imediato). Falha de um sistema não joga fora os demais.
 * Salva no IndexedDB (origem 'ia_sistema') e devolve o esquema v2.
 */
export async function readHarpaScoreBySystems(numero, titulo, imagens, {
  modo = 'rapido',
  letraBlocos = null,
  cifraAcordes = null,
  onStage = null,
  signal = null
} = {}) {
  const stage = (txt) => { if (typeof onStage === 'function') onStage(txt); };
  const startedAt = Date.now();
  const secs = () => Math.round((Date.now() - startedAt) / 1000);
  stage('Preparando os sistemas da partitura neste aparelho…');
  const { sliceScoreImagesIntoSystems } = await import('./harpa-score-slicer.js');
  const slices = await sliceScoreImagesIntoSystems(imagens);
  if (!slices.length) {
    throw new Error('Não há imagem de partitura deste hino para ler.');
  }
  if (signal && signal.aborted) throw new Error('Leitura cancelada.');
  const total = slices.length;
  stage(`Lendo sistema 1 de ${total} (${secs()}s)…`);

  const first = await callSystemAi({
    prompt: systemPrompt({ numero, titulo, index: 0, total, header: null, modo }),
    slice: slices[0],
    thinkingLevel: 'LOW',
    signal
  });
  const header = {
    andamento: Math.max(30, Math.min(208, Math.round(Number(first.andamento)) || 78)),
    compasso: String(first.compasso || '4/4').slice(0, 12),
    tonalidade: String(first.tonalidade || '').slice(0, 40),
    armadura: String(first.armadura || '').slice(0, 40),
    anacruseBatidas: Math.max(0, Number(first.anacruseBatidas) || 0),
    ultimaNota: ''
  };
  const lastNoteOf = (compassos) => {
    const list = Array.isArray(compassos) ? compassos : [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const s = list[i] && Array.isArray(list[i].s) ? list[i].s : [];
      for (let j = s.length - 1; j >= 0; j -= 1) {
        if (s[j] && s[j][0] && s[j][0] !== 'R') return String(s[j][0]);
      }
    }
    return '';
  };
  header.ultimaNota = lastNoteOf(first.compassos);

  const perSystem = new Array(total).fill(null);
  perSystem[0] = Array.isArray(first.compassos) ? first.compassos : [];
  const falhas = [];
  let done = 1;
  const queue = slices.map((_, i) => i).slice(1);
  const worker = async () => {
    while (queue.length) {
      if (signal && signal.aborted) throw new Error('Leitura cancelada.');
      const idx = queue.shift();
      stage(`Lendo sistema ${idx + 1} de ${total} (${secs()}s)…`);
      try {
        const res = await callSystemAi({
          prompt: systemPrompt({
            numero, titulo, index: idx, total, header, modo
          }),
          slice: slices[idx],
          thinkingLevel: 'LOW',
          signal
        });
        perSystem[idx] = Array.isArray(res.compassos) ? res.compassos : [];
      } catch (err) {
        if (err && err.cancelled) throw err;
        falhas.push({ sistema: idx + 1, motivo: String((err && err.message) || err) });
        perSystem[idx] = [];
      }
      done += 1;
      if (done < total) stage(`Lidos ${done} de ${total} sistemas (${secs()}s)…`);
    }
  };
  await Promise.all([worker(), worker()]);

  const assemble = (systemsData) => {
    const compassos = [];
    const sistemas = [];
    systemsData.forEach((list, idx) => {
      const inicio = compassos.length;
      (list || []).forEach((c) => compassos.push(c));
      sistemas.push({
        imgIndex: slices[idx].imgIndex,
        y0: slices[idx].y0,
        y1: slices[idx].y1,
        compassoInicio: inicio,
        compassoFim: Math.max(inicio, compassos.length - 1)
      });
    });
    return normalizeHarpaScoreV2({
      v: 2,
      numero,
      andamento: header.andamento,
      compasso: header.compasso,
      tonalidade: header.tonalidade,
      armadura: header.armadura,
      anacruseBatidas: header.anacruseBatidas,
      compassos,
      sistemas,
      origem: 'ia_sistema',
      fonte: `leitura por IA (Gemini) sistema a sistema, modo ${modo === 'completo' ? 'completo SATB' : 'rápido melodia+baixo'}`,
      criadoEm: new Date().toISOString()
    }, numero);
  };

  let score = assemble(perSystem);
  if (!score) {
    throw new Error(
      'A leitura por sistema achou notas de menos para tocar com confiança. '
      + (falhas.length ? `Falhas: ${falhas.map((f) => `sistema ${f.sistema} (${f.motivo})`).join('; ')}. ` : '')
      + 'Confira a partitura na imagem e tente de novo.'
    );
  }

  // Auto-reparo cirúrgico: até 2 sistemas com soma errada, relendo
  // só aquele sistema em MEDIUM com o diagnóstico; substitui
  // somente se o total de avisos diminuir.
  try {
    const { beats: per } = beatsPerMeasure(score.compasso);
    const badSystems = [];
    score.sistemas.forEach((sys, idx) => {
      for (let ci = sys.compassoInicio; ci <= sys.compassoFim; ci += 1) {
        const c = score.compassos[ci];
        if (!c) continue;
        const sumS = (c.s || []).reduce((acc, n) => acc + n[1], 0);
        const isPickup = ci === 0 && score.anacruseBatidas > 0;
        if (!isPickup && Math.abs(sumS - per) > 0.05) {
          badSystems.push({
            idx,
            diagnostico: `o compasso ${c.n} somou ${sumS.toFixed(2).replace('.', ',')} `
              + `batidas na melodia em vez de ${String(per).replace('.', ',')}.`
          });
          break;
        }
      }
    });
    let avisosAntes = validateHarpaScore(score, { letraBlocos, cifraAcordes }).avisos.length;
    for (const bad of badSystems.slice(0, 2)) {
      if (signal && signal.aborted) break;
      stage(`Conferindo de novo o sistema ${bad.idx + 1} (${secs()}s)…`);
      try {
        const res = await callSystemAi({
          prompt: systemPrompt({
            numero, titulo, index: bad.idx, total, header, modo,
            diagnostico: bad.diagnostico
          }),
          slice: slices[bad.idx],
          thinkingLevel: 'MEDIUM',
          signal
        });
        const trialData = perSystem.slice();
        trialData[bad.idx] = Array.isArray(res.compassos) ? res.compassos : [];
        const trial = assemble(trialData);
        if (trial) {
          const avisosDepois = validateHarpaScore(trial, { letraBlocos, cifraAcordes }).avisos.length;
          if (avisosDepois < avisosAntes) {
            perSystem[bad.idx] = trialData[bad.idx];
            score = trial;
            avisosAntes = avisosDepois;
          }
        }
      } catch (err) {
        if (err && err.cancelled) throw err;
        /* reparo falhou: mantém a leitura original */
      }
    }
  } catch (err) {
    if (err && err.cancelled) throw err;
    /* validação/reparo nunca derruba uma leitura utilizável */
  }

  score.validacao = validateHarpaScore(score, { letraBlocos, cifraAcordes });
  if (falhas.length) {
    score.fonte += `; sistemas sem leitura: ${falhas.map((f) => f.sistema).join(', ')}`;
  }
  stage('Guardando as notas neste aparelho…');
  await saveStoredHarpaScore(score).catch(() => {});
  return score;
}

// FIM harpa-service.js
