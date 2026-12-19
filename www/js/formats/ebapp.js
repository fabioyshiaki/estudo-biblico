/**
 * Módulos de APLICAÇÕES do Estudo Bíblico (.ebapp) — tipo próprio, que não
 * existe no MySword, para recursos que não são Bíblia, comentário,
 * dicionário nem livro (613 Mandamentos, Nave, Profecias, pessoas,
 * eventos, geografia, referências cruzadas, conteúdo das abas...).
 *
 * Regra permanente do Fabio (18/12/2026): leveza no aplicativo, mínimo
 * embutido; dado de recurso vira módulo externo que ele baixa e fica no
 * tablet. Arquivo SQLite com Details + EbAppMeta + EbDados(chave, parte,
 * dados JSON em pedaços). Pasta padrão:
 * /storage/emulated/0/EstudoBiblico/Modulos/Aplicacoes/
 * Registro nativo resourceKind 'application', formatId 'eb_app'; leitura
 * somente leitura via queryModule (só módulo registrado é legível).
 * Sem o módulo: erro honesto em pt-BR com arquivo e pasta — nunca tela
 * vazia nem erro cru.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

export const EBAPP_FOLDER = '/storage/emulated/0/EstudoBiblico/Modulos/Aplicacoes/';

export const EBAPP_SPECS = Object.freeze({
  mandamentos613: { fileName: 'Mandamentos613_PT_ARC.ebapp', abbr: 'M613PT', rotulo: 'o módulo dos 613 Mandamentos' },
  'nave-topicos': { fileName: 'NaveTopicos_PT_ARC.ebapp', abbr: 'NavePT', rotulo: 'o módulo do Índice Tópico de Nave' },
  profecias: { fileName: 'Profecias_PT_ARC.ebapp', abbr: 'ProfeciasPT', rotulo: 'o módulo das Profecias' },
  pessoas: { fileName: 'PessoasTheographic.ebapp', abbr: 'PessoasTheo', rotulo: 'o módulo de Pessoas e Genealogia (Theographic)' },
  eventos: { fileName: 'EventosTheographic.ebapp', abbr: 'EventosTheo', rotulo: 'o módulo de Eventos (Theographic)' },
  geografia: { fileName: 'GeografiaBiblica.ebapp', abbr: 'GeografiaBib', rotulo: 'o módulo de Geografia Bíblica (OpenBible)' },
  'fotos-aereas': { fileName: 'FotosAereasDalman.ebapp', abbr: 'Dalman1925', rotulo: 'o módulo de Fotos Aéreas Históricas (Dalman 1925)' },
  'referencias-cruzadas': { fileName: 'ReferenciasCruzadas.ebapp', abbr: 'RefsCruzadas', rotulo: 'o módulo de Referências Cruzadas (OpenBible)' },
  deuterocanonicos: { fileName: 'DeuterocanonicosPT.ebapp', abbr: 'DeuteroPT', rotulo: 'o módulo complementar deuterocanônico em português' },
  epigrafes: { fileName: 'EpigrafesPT.ebapp', abbr: 'EpigrafesPT', rotulo: 'o módulo de Epígrafes em português' },
  'conteudo-visual': { fileName: 'ConteudoVisual.ebapp', abbr: 'ConteudoVisual', rotulo: 'o módulo de Conteúdo do Estúdio Visual (Milagres, Parábolas, Harmonia, Festas, Medidas e estrutura literária)' },
  'introducoes-livros': { fileName: 'IntroducoesLivros.ebapp', abbr: 'IntrosLivros', rotulo: 'o módulo de Introduções dos Livros' },
  'ocupacao-arqueologica': { fileName: 'OcupacaoArqueologica.ebapp', abbr: 'OcupacaoArq', rotulo: 'o módulo de Ocupação Arqueológica (Sul do Levante)' },
  'catena-patristica': { fileName: 'CatenaPatristica.ebapp', abbr: 'CatenaPatristica', rotulo: 'o módulo da Catena Patrística' },
  'retorica-apocalipse': { fileName: 'RetoricaApocalipse.ebapp', abbr: 'RetoricaAp', rotulo: 'o módulo da Análise Retórica do Apocalipse' },
  'bibcrit-pt': { fileName: 'BibCrit_PT_ARC.ebapp', abbr: 'BibCritPT', rotulo: 'o módulo do BibCrit em português (padrão ARC)' },
  'mar-morto': { fileName: 'MarMorto.ebapp', abbr: 'MarMortoDSS', rotulo: 'o módulo dos Manuscritos do Mar Morto' },
  'fontes-originais-pt': { fileName: 'FontesOriginais_PT_ARC.ebapp', abbr: 'FontesOrigPT', rotulo: 'o módulo de traduções das fontes do Texto Original (padrão ARC)' },
  'renderizacoes-pt': { fileName: 'RenderizacoesPT.ebapp', abbr: 'RenderPT', rotulo: 'o módulo de renderizações em português por lexema' },
  'alinhamentos-jfa11': { fileName: 'AlinhamentosJFA11.ebapp', abbr: 'AlinhJFA11', rotulo: 'o módulo de alinhamentos SBLGNT → Almeida 1911 (JFA11)' },
  'consulta-ult-ust': { fileName: 'ConsultaULTUST.ebapp', abbr: 'ConsultaUW', rotulo: 'o módulo de consulta unfoldingWord (ULT/UST/ULB)' },
  'ubs-open-license': { fileName: 'UBSOpenLicense.ebapp', abbr: 'UBSOpen', rotulo: 'o módulo UBS Open License (HOTTP, dicionários semânticos e léxicos)' },
  'cntr-manuscritos': { fileName: 'CNTRManuscritos.ebapp', abbr: 'CNTRMss', rotulo: 'o módulo de manuscritos gregos antigos (CNTR)' },
  'estradas-lugares-antigos': { fileName: 'EstradasELugaresAntigos.ebapp', abbr: 'EstradasAntigas', rotulo: 'o módulo de estradas romanas e lugares antigos (Itiner-e/Pleiades)' },
  'epigrafia-antiga': { fileName: 'EpigrafiaAntiga.ebapp', abbr: 'EpigrafiaAntiga', rotulo: 'o módulo de epigrafia antiga (IIP/EDH)' },
  'versoes-orientais': { fileName: 'VersoesOrientais.ebapp', abbr: 'VersoesOrientais', rotulo: 'o módulo de versões orientais (Peshitta, copta, Samaritano, Alepo)' },
  'unfoldingword-notas': { fileName: 'UnfoldingWordNotas.ebapp', abbr: 'UWNotas', rotulo: 'o módulo de notas, perguntas e termos unfoldingWord' },
  'moedas-fotos-museus': { fileName: 'MoedasFotosMuseus.ebapp', abbr: 'MoedasFotos', rotulo: 'o módulo de moedas, fotos históricas e objetos de museus' },
  'lxx-morfologia': { fileName: 'LXXMorfologia.ebapp', abbr: 'LXXMorph', rotulo: 'o módulo de morfologia da Septuaginta de Rahlfs (lxx-morph)' },
  'christian-pure': { fileName: 'ChristianPure.ebapp', abbr: 'ChristianPure', rotulo: 'o módulo Christian Pure (céu de Jerusalém, Páscoa, eventos naturais, autoria, frases, cópias do NT e monte Sinai)' },
  'sankey-secoes': { fileName: 'SankeySecoes.ebapp', abbr: 'SankeySecoes', rotulo: 'o módulo do Sankey de Seções (perícopes)' },
  'pericopes-pt': { fileName: 'PericopesPT.ebapp', abbr: 'PericopesPT', rotulo: 'o módulo de períopes traduzidas (BSB + UST + Clássicas PT)' },
  'fundacao-semantica': { fileName: 'FundacaoSemantica.ebapp', abbr: 'FundacaoSem', rotulo: 'o módulo Fundação Semântica (índice LSA da ARC)' },
  'clima-agricola': { fileName: 'ClimaAgricola.ebapp', abbr: 'ClimaAgricola', rotulo: 'o módulo de Clima e Agricultura Bíblica' },
  'casa-cotidiano': { fileName: 'CasaCotidiano.ebapp', abbr: 'CasaCotidiano', rotulo: 'o módulo de Casa e Cotidiano Bíblico' },
  'templo-camadas': { fileName: 'TemploCamadas.ebapp', abbr: 'TemploCamadas', rotulo: 'o módulo do Templo em Camadas' },
  'elevacao-biblica': { fileName: 'ElevacaoBiblica.ebapp', abbr: 'ElevacaoBiblica', rotulo: 'o módulo de Elevação Bíblica (terreno SRTM)' },
  'metadados-manuscritos': { fileName: 'MetadadosManuscritos.ebapp', abbr: 'MetadadosManuscritos', rotulo: 'o módulo de Metadados de Manuscritos (história da leitura)' },
  'hidrologia-biblica': { fileName: 'HidrologiaBiblica.ebapp', abbr: 'HidrologiaBiblica', rotulo: 'o módulo de Hidrologia Bíblica (água e cerco)' },
  'harpa-crista': { fileName: 'HarpaCrista.ebapp', abbr: 'HarpaCrista', rotulo: 'o módulo da Harpa Cristã (letra e partituras dos hinos 1–640)' }
});

export function ebappMissingMessage(id) {
  const spec = EBAPP_SPECS[id] || { fileName: `${id}.ebapp`, rotulo: 'o módulo' };
  return `Falta ${spec.rotulo} no tablet. Baixe o arquivo ${spec.fileName} na conversa e `
    + 'mova o arquivo para a pasta EstudoBiblico/Download do tablet e abra o aplicativo: ele procura só nessa pasta, '
    + `organiza para ${EBAPP_FOLDER} e registra. Depois toque em "Tentar de novo".`;
}

const pathCache = new Map();
// LRU com teto de entradas e de bytes estimados: partituras e módulos
// grandes não podem acumular na WebView até derrubar o aplicativo.
// O despejado é relido do módulo quando pedido de novo.
const dataCache = new Map();
const DATA_CACHE_MAX_ENTRIES = 40;
const DATA_CACHE_MAX_BYTES = 25 * 1024 * 1024;
let dataCacheBytes = 0;

function dataCacheGet(cacheKey) {
  const entry = dataCache.get(cacheKey);
  if (!entry) return undefined;
  dataCache.delete(cacheKey);
  dataCache.set(cacheKey, entry);
  return entry.value;
}

function dataCacheSet(cacheKey, value, bytesEstimate) {
  const bytes = Math.max(0, Number(bytesEstimate) || 0);
  const previous = dataCache.get(cacheKey);
  if (previous) {
    dataCacheBytes -= previous.bytes;
    dataCache.delete(cacheKey);
  }
  dataCache.set(cacheKey, { value, bytes });
  dataCacheBytes += bytes;
  while (dataCache.size > 1
      && (dataCache.size > DATA_CACHE_MAX_ENTRIES
        || dataCacheBytes > DATA_CACHE_MAX_BYTES)) {
    const oldestKey = dataCache.keys().next().value;
    if (oldestKey === undefined || oldestKey === cacheKey) break;
    dataCacheBytes -= dataCache.get(oldestKey).bytes;
    dataCache.delete(oldestKey);
  }
}

function dataCacheClear(id = '') {
  if (!id) {
    dataCache.clear();
    dataCacheBytes = 0;
    return;
  }
  [...dataCache.keys()].forEach((k) => {
    if (k.startsWith(`${id}:`)) {
      dataCacheBytes -= dataCache.get(k).bytes;
      dataCache.delete(k);
    }
  });
}

function rowField(row, name) {
  if (!row || typeof row !== 'object') return '';
  if (row[name] !== undefined) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

const KNOWN_MODULE_FILE_NAMES = new Set([
  ...Object.values(EBAPP_SPECS).map((spec) => spec.fileName.toLowerCase()),
  'aquifer_pt_arc.dct.mybible',
  'acai_pt_arc.dct.mybible',
  'mandamentos613_pt_arc.dct.mybible'
]);

function normalizeModuleFileName(name) {
  // Download repetido gera variante em qualquer posição, e todas são o
  // mesmo módulo: "Nome (1).ebapp", "Nome(2).ebapp", "Nome (10).ebapp",
  // "Nome (1) (2).ebapp", "Nome.ebapp (1)", "Nome.ebapp(1)",
  // "Nome (1).dct.mybible" (extensão composta) e, só para módulo
  // conhecido, "Nome_1.ebapp" / "Nome-1.ebapp" / "Nome 1.ebapp".
  let result = String(name || '').trim().toLowerCase();
  let changed = true;
  while (changed) {
    changed = false;
    const afterExt = result.match(/^(.+\.[a-z0-9]+)\s*\(\d+\)$/);
    if (afterExt) {
      result = afterExt[1];
      changed = true;
      continue;
    }
    const compound = ['.bbl.mybible', '.cmt.mybible', '.dct.mybible', '.bok.mybible',
      '.map.mybible', '.dev.mybible'].find((ext) => result.endsWith(ext));
    const dot = result.lastIndexOf('.');
    const ext = compound || (dot > 0 ? result.slice(dot) : '');
    if (!ext) break;
    const stem = result.slice(0, result.length - ext.length);
    let stripped = stem.replace(/\s*\(\d+\)$/, '');
    if (stripped === stem) {
      const candidate = stem.replace(/[_\- ]\d+$/, '');
      if (candidate !== stem && KNOWN_MODULE_FILE_NAMES.has(candidate + ext)) {
        stripped = candidate;
      }
    }
    if (stripped !== stem) {
      result = stripped + ext;
      changed = true;
    }
  }
  return result;
}

let lastInboxScanAt = 0;
async function organizeDownloadsOnce() {
  const now = Date.now();
  if (now - lastInboxScanAt < 15000) return;
  lastInboxScanAt = now;
  try {
    if (typeof nativeBridge.processDownloadInbox === 'function') {
      await nativeBridge.processDownloadInbox();
    }
  } catch (err) { /* sem permissão de arquivos: segue para o aviso honesto */ }
}

let listModulesInFlight = null;
function listAllModules() {
  // Uma listagem por vez para todos os chamadores simultâneos; só a
  // lista de aplicações (a lista geral trazia centenas de módulos e
  // ainda disparava sincronizações de comentário/dicionário).
  if (listModulesInFlight) return listModulesInFlight;
  listModulesInFlight = (async () => {
    try {
      const res = await nativeBridge.listModules('application');
      return res && Array.isArray(res.modules) ? res.modules : [];
    } catch (err) {
      return [];
    } finally {
      listModulesInFlight = null;
    }
  })();
  return listModulesInFlight;
}

export async function findEbAppPath(id) {
  if (pathCache.has(id)) return pathCache.get(id);
  const spec = EBAPP_SPECS[id];
  if (!spec) throw new Error(`Módulo de aplicação desconhecido: ${id}.`);
  if (!nativeBridge.isNative || !nativeBridge.isNative()) {
    throw new Error(ebappMissingMessage(id));
  }
  let modules = await listAllModules();
  const pick = (list) => {
    let wrongFormat = null;
    let best = null;
    for (const m of list) {
      const path = String((m && m.path) || '');
      const file = String((m && m.fileName) || path.split('/').pop() || '');
      const abbr = String((m && (m.abbr || m.abbreviation)) || '');
      const kind = String((m && (m.resourceKind || m.resource_kind)) || '');
      const formatId = String((m && (m.formatId || m.format_id)) || '');
      const isEbApp = normalizeModuleFileName(file).endsWith('.ebapp') || kind === 'application' || formatId === 'eb_app';
      const sameName = normalizeModuleFileName(file) === normalizeModuleFileName(spec.fileName);
      const sameAbbr = abbr.toLowerCase() === spec.abbr.toLowerCase();
      if (isEbApp && (sameName || sameAbbr) && path) {
        // Várias cópias registradas (canônica + variantes): a mais recente vence.
        const modified = Number(m.lastModified || m.last_modified || 0);
        if (!best || modified > best.modified) best = { hit: m, modified };
        continue;
      }
      // Mesmo nome/abreviação mas outro formato (ex.: dicionário antigo
      // Mandamentos613_PT_ARC.dct.mybible): nunca ler como .ebapp.
      if (!isEbApp && (sameAbbr || normalizeModuleFileName(file).startsWith(normalizeModuleFileName(spec.fileName).replace(/\.ebapp$/, '')))) {
        wrongFormat = wrongFormat || file;
      }
    }
    return { hit: best ? best.hit : null, wrongFormat: best ? null : wrongFormat };
  };
  let { hit, wrongFormat } = pick(modules);
  if (!hit) {
    // Só EstudoBiblico/Download (regra do Fabio): nunca o Downloads do Android.
    await organizeDownloadsOnce();
    modules = await listAllModules();
    ({ hit, wrongFormat } = pick(modules));
  }
  if (!hit || !hit.path) {
    if (wrongFormat) {
      throw new Error(`Foi encontrado o arquivo ${wrongFormat}, mas ele não é o módulo de Aplicações certo. `
        + `Baixe o arquivo ${spec.fileName} na conversa, mova para EstudoBiblico/Download e abra o aplicativo: ele organiza e registra sozinho. `
        + 'Depois toque em "Tentar de novo".');
    }
    throw new Error(ebappMissingMessage(id));
  }
  pathCache.set(id, hit.path);
  return hit.path;
}

export async function isEbAppInstalled(id) {
  try {
    await findEbAppPath(id);
    return true;
  } catch (err) {
    return false;
  }
}

/** Lê um JSON guardado em EbDados (chave, parte, dados) do módulo. */
export async function loadEbAppJson(id, key = 'dados') {
  const cacheKey = `${id}:${key}`;
  const cached = dataCacheGet(cacheKey);
  if (cached !== undefined) return cached;
  const path = await findEbAppPath(id);
  let res;
  try {
    res = await nativeBridge.queryModule(
      path,
      'SELECT parte, dados FROM EbDados WHERE chave = ? ORDER BY parte ASC',
      [key]
    );
  } catch (err) {
    // Nunca mostrar SQL/erro cru: arquivo errado ou danificado, em pt-BR.
    const spec = EBAPP_SPECS[id] || {};
    const found = String(path || '').split('/').pop() || spec.fileName || id;
    throw new Error(`O arquivo ${found} não é um módulo de Aplicações válido ou está danificado. `
      + `Baixe o arquivo ${spec.fileName || `${id}.ebapp`} na conversa, mova para EstudoBiblico/Download e abra o aplicativo: ele substitui, organiza e registra sozinho. `
      + 'Depois toque em "Tentar de novo".');
  }
  const rows = res && Array.isArray(res.rows) ? res.rows : [];
  if (!rows.length) {
    const spec = EBAPP_SPECS[id] || {};
    throw new Error(`O módulo ${spec.fileName || id} está instalado, mas veio sem os dados "${key}". Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações.`);
  }
  const text = rows.map((row) => String(rowField(row, 'dados') || '')).join('');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    // Manifesto pode vir em markdown (UBSOpenLicense, 18/12/2026): é
    // documento legível do módulo instalado, não módulo faltando nem
    // danificado. Devolve como texto; dado de recurso continua JSON.
    if (key === 'manifesto' && text.trim()) {
      parsed = { texto: text };
      dataCacheSet(cacheKey, parsed, text.length);
      return parsed;
    }
    const spec = EBAPP_SPECS[id] || {};
    throw new Error(`O módulo ${spec.fileName || id} está danificado (dados ilegíveis). Baixe o arquivo de novo na conversa e substitua o da pasta de Aplicações.`);
  }
  dataCacheSet(cacheKey, parsed, text.length);
  return parsed;
}

export function clearEbAppCache(id = '') {
  if (!id) {
    pathCache.clear();
    dataCacheClear();
    return;
  }
  pathCache.delete(id);
  dataCacheClear(id);
}

/**
 * Portão de carregamento para abas: mostra "carregando", carrega o dado do
 * módulo e chama render(); sem módulo, aviso honesto com Tentar de novo.
 * Devolve função de limpeza (contrato das abas do Estúdio Visual).
 */
export function mountEbAppGate(containerEl, id, loadFn, renderFn) {
  let cancelled = false;
  let cleanup = null;
  const spec = EBAPP_SPECS[id] || { rotulo: 'o módulo' };
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function showLoading() {
    containerEl.innerHTML = `<section class="vs-card"><div class="vs-card-title">Carregando ${esc(spec.rotulo)}…</div></section>`;
  }
  function showError(err) {
    // Proposta 2 da auditoria de frontend (19/12/2026): uma linha +
    // "Como instalar" expansível; Tentar de novo continua visível.
    // Rodada 2, proposta 1 (Fabio aprovou em 19/12/2026): tela inteira
    // vazia sem módulo vira convite centrado — uma frase, uma ação e o
    // detalhe técnico atrás de "Como instalar". (Aviso parcial continua
    // de uma linha, proposta 2 da rodada 1.)
    containerEl.innerHTML = `
      <section class="ebapp-empty-screen" role="alert" style="min-height:55vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:12px;padding:32px 24px;box-sizing:border-box;">
        <div style="font-size:28px;" aria-hidden="true">◷</div>
        <div style="font-size:var(--fs-5,20px);font-weight:800;">Falta ${esc(spec.rotulo)}</div>
        <p style="margin:0;max-width:480px;color:var(--text-muted);line-height:1.55;">Com ele, esta tela mostra o conteúdo completo. Sem ele, nada mais aqui funciona.</p>
        <details style="font-weight:600;">
          <summary style="cursor:pointer;color:var(--accent);list-style:none;">Como instalar ▾</summary>
          <p style="margin:8px 0;font-weight:400;max-width:520px;color:var(--text-muted);line-height:1.55;">${esc(sanitizeUserMessage(err, { fallback: ebappMissingMessage(id) }))}</p>
        </details>
        <button type="button" class="vs-chip-btn" data-ebapp-retry="1" style="min-height:44px;padding:10px 22px;">Depois de instalar, tentar de novo</button>
      </section>`;
    containerEl.querySelector('[data-ebapp-retry]')?.addEventListener('click', () => {
      clearEbAppCache(id);
      start();
    });
  }
  async function start() {
    showLoading();
    try {
      await loadFn();
      if (cancelled) return;
      cleanup = renderFn() || null;
    } catch (err) {
      if (!cancelled) showError(err);
    }
  }
  start();
  return () => {
    cancelled = true;
    if (typeof cleanup === 'function') cleanup();
  };
}

export const ebAppAdapter = Object.freeze({
  formatId: 'eb_app',
  resourceKind: 'application',
  label: 'Aplicação Estudo Bíblico (.ebapp)',
  extensions: ['.ebapp']
});
