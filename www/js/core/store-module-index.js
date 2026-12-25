/**
 * Índice de módulos (lote A23a): bloqueio/padrão de dicionário,
 * ordenação, agrupamento de módulos repetidos, personalização de
 * nome, assinatura da lista de fontes e cache memoizado das listas
 * por área. Funções puras sobre a lista de módulos; o cache recebe
 * as preferências por função para não conhecer o estado global.
 * Erro: entrada inválida vira lista vazia/padrão, como antes.
 */
import { WIKIPEDIA_DICT_PATH } from '../formats/wikipedia-service.js';

export function isBlockedDictionaryModule(mod) {
  if (!mod) return false;
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.originalAbbr || ''} ${mod.originalTitle || ''} ${mod.fileName || ''} ${mod.path || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return hay.includes('5catolicas') || hay.includes('5catolica');
}

function isAuleteDictionary(mod) {
  if (!mod) return false;
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.originalAbbr || ''} ${mod.originalTitle || ''} ${mod.fileName || ''} ${mod.path || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return hay.includes('aulete');
}

/**
 * Dicionário padrão de abertura (pedido do Fabio, 19/12/2026): o
 * Aulete quando instalado; sem ele, o primeiro dicionário local;
 * a Wikipédia virtual só entra se não houver nenhum local. Antes,
 * como a Wikipédia sempre existe na lista, uma carga parcial de
 * módulos gravava ela como ativa e o Dicionário abria nela.
 */
export function pickDefaultDictionary(dicts) {
  const list = Array.isArray(dicts) ? dicts : [];
  return list.find(isAuleteDictionary)
    || list.find((m) => m && m.path !== WIKIPEDIA_DICT_PATH)
    || list[0]
    || null;
}


export function compareModules(a, b, sortBy) {
  const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
  if (favDiff !== 0) return favDiff;

  const primaryA = sortBy === 'title' ? (a.title || a.abbr || '') : (a.abbr || a.title || '');
  const primaryB = sortBy === 'title' ? (b.title || b.abbr || '') : (b.abbr || b.title || '');
  const primaryDiff = String(primaryA).localeCompare(String(primaryB), 'pt-BR', {
    sensitivity: 'base',
    numeric: true
  });
  if (primaryDiff !== 0) return primaryDiff;

  const secondaryA = sortBy === 'title' ? (a.abbr || '') : (a.title || '');
  const secondaryB = sortBy === 'title' ? (b.abbr || '') : (b.title || '');
  return String(secondaryA).localeCompare(String(secondaryB), 'pt-BR', {
    sensitivity: 'base',
    numeric: true
  });
}

function normalizeModuleIdentityText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Versão no nome não faz módulo diferente, esteja onde estiver:
    // "AquiferPT 1.1", "MMM_PT_COMPLETO_AT_NT_v14_sem_nomes_hebraicos"
    // e "MMM_PT" são o mesmo módulo em versões diferentes (Fabio,
    // 25/12/2026, módulo vindo do Telegram).
    .replace(/(?:^|[_\-\s.])(?:v|vers[aã]o|ver)[._\-\s]?\d+(?:\.\d+)*(?=$|[_\-\s.])/g, ' ')
    .replace(/\bv?\d+(?:\.\d+){1,3}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// Descritores de pacote/cobertura que não mudam a obra (mesma lista
// estreita da limpeza nativa): saem do núcleo comparado, mas
// descritor contraditório explícito separa edições ("com nomes
// hebraicos" x "sem nomes hebraicos", só AT x só NT aparecem uma
// vez cada no seletor); nome sem descritor casa com a variante.
const VARIANT_DESCRIPTORS = new Set([
  'completo', 'completa', 'completos', 'completas', 'integral',
  'at', 'nt', 'sem', 'com', 'nome', 'nomes',
  'hebraico', 'hebraica', 'hebraicos', 'hebraicas'
]);

function variantCoreText(value) {
  return normalizeModuleIdentityText(value)
    .split(' ')
    .filter((t) => t && !VARIANT_DESCRIPTORS.has(t))
    .join('');
}

function variantCompatible(valueA, valueB) {
  const a = new Set(normalizeModuleIdentityText(valueA).split(' '));
  const b = new Set(normalizeModuleIdentityText(valueB).split(' '));
  if ((a.has('sem') && b.has('com')) || (a.has('com') && b.has('sem'))) return false;
  const aAtOnly = a.has('at') && !a.has('nt');
  const bAtOnly = b.has('at') && !b.has('nt');
  const aNtOnly = a.has('nt') && !a.has('at');
  const bNtOnly = b.has('nt') && !b.has('at');
  if ((aAtOnly && bNtOnly) || (aNtOnly && bAtOnly)) return false;
  const complete = (t) => t.has('completo') || t.has('completa') || t.has('integral');
  if ((complete(a) && b.has('parcial')) || (complete(b) && a.has('parcial'))) return false;
  return true;
}

/**
 * Módulo repetido aparece uma vez só (pedido do Fabio, 19/12/2026:
 * AquiferPT duas vezes idêntico no seletor, contando 166 com a
 * repetição). O registro nativo já esconde cópia de conteúdo
 * idêntico (mesmo SHA-256); o que sobrava eram versões diferentes
 * do mesmo módulo (mesma abreviação e mesmo título originais, ex.:
 * Aquifer v1.0 e v1.1 no tablet) e qualquer repetição que o nativo
 * não alcançou. Aqui a lista de cada área (Bíblias, Comentários,
 * Dicionários — seletor e contagens saem dela) agrupa:
 *   1. mesmo conteúdo (contentHash igual), ou
 *   2. mesmo módulo (abreviação + título originais iguais, mesmo
 *      mudando formato/idioma entre versões), ou
 *   3. mesmo nome-base de arquivo (download repetido "(1)", versão
 *      nova com o mesmo nome),
 * e mostra um só: a versão mais nova do nome do arquivo; na mesma
 * versão, a cópia da pasta do aplicativo (EstudoBiblico/Modulos)
 * vence a da pasta externa (Fabio, 21/12/2026 às 22:39: duplicado
 * usa sempre o recurso da pasta do aplicativo; só na externa
 * ainda, usa lá até a cópia terminar); depois o arquivo mais
 * recente, favorito e nome sem sufixo de download repetido.
 * Favorito e nome personalizado da cópia escondida são herdados
 * pelo mostrado.
 * Nenhum arquivo é apagado nem o registro é mexido: os caminhos
 * escondidos ficam anotados em duplicatePaths do módulo mostrado,
 * e Configurações → Módulos continua listando os arquivos.
 */
export function dedupeRepeatedModules(modules) {
  const list = Array.isArray(modules) ? modules : [];

  // Núcleo do nome do arquivo sem extensões, sufixo de download
  // repetido ("(1)"), versão (onde ela estiver) nem descritores de
  // variante: "Aquifer_PT_ARC (1).dct.mybible" casa com
  // "Aquifer_PT_ARC.dct.mybible", e
  // "MMM_PT_COMPLETO_AT_NT_v14_sem_nomes_hebraicos.bbl.mybible" casa
  // com "MMM_PT.bbl.mybible" — a compatibilidade de descritores
  // mantém edição contraditória explícita separada (com x sem,
  // só AT x só NT), sem separar variante de nome sem descritor.
  const fileCoreInfo = (mod) => {
    const raw = String(mod.fileName || mod.path || '').split(/[\\/]/).pop() || '';
    const base = raw
      .replace(/(\.[a-z0-9]+)+$/i, '')
      .replace(/\s*\(\d+\)\s*$/i, '');
    const core = variantCoreText(base);
    return core.length >= 4 ? { core, base } : null;
  };

  // Chaves de identidade: basta UMA em comum para agrupar (união).
  // Antes era uma chave só, com formato+idioma+Strong: a v1.1 do
  // AquiferPT (título/idioma ajustados na tradução) não casava com
  // a v1.0 e o seletor mostrava os dois, contando 166 (Fabio,
  // 19/12/2026). Agora também agrupam: mesmo nome-base de arquivo,
  // e mesma abreviação+título mesmo mudando formato ou idioma.
  const identityKeys = (mod) => {
    if (!mod || !mod.path || mod.path === WIKIPEDIA_DICT_PATH) return [];
    const keys = [];
    const hash = String(mod.contentHash || '').trim();
    if (hash) keys.push(`hash|${mod.resourceKind || ''}|${hash}`);
    const abbr = normalizeModuleIdentityText(mod.originalAbbr || mod.abbr)
      .replace(/\s+/g, '');
    // Título interno é chave pelo núcleo: descritor de variante e
    // versão no título não fazem módulo diferente.
    const title = variantCoreText(mod.originalTitle || mod.title);
    if (abbr && title) {
      // Assinatura de variante do título+arquivo: edição "com" e
      // edição "sem" com mesmo título-núcleo não fundem por aqui
      // (a variante casa com o nome sem descritor pelo núcleo do
      // arquivo, par a par, abaixo).
      const sigTokens = new Set(normalizeModuleIdentityText(
        `${mod.originalTitle || mod.title || ''} ${mod.fileName || ''}`).split(' '));
      let sig = '';
      if (sigTokens.has('sem')) sig += '|sem';
      else if (sigTokens.has('com')) sig += '|com';
      if (sigTokens.has('at') && !sigTokens.has('nt')) sig += '|at';
      else if (sigTokens.has('nt') && !sigTokens.has('at')) sig += '|nt';
      if (sigTokens.has('parcial')) sig += '|parcial';
      keys.push(['modulo', mod.resourceKind || '', abbr, title + sig].join('|'));
    }
    return keys;
  };

  const preference = (mod) => {
    let score = 0;
    if (mod.isFavorite) score += 100;
    const fileName = String(mod.fileName || mod.path || '');
    if (!/\(\d+\)(\.[a-z0-9]+)+$/i.test(fileName)
        && !/[_ -]\d+(\.[a-z0-9]+)+$/i.test(fileName)) score += 1;
    return score;
  };

  // Versão do nome do arquivo em qualquer posição
  // ("..._v1.4.cmt.mybible" -> [1, 4], "..._v14_sem_..." -> [14]);
  // sem versão conta como a mais antiga, como na limpeza nativa.
  const fileVersion = (mod) => {
    const raw = String(mod.fileName || mod.path || '').split(/[\\/]/).pop() || '';
    // Extensão de módulo sai inteira antes: tirar ".5.cmt.mybible"
    // como extensão genérica comeria o ".5" da versão v1.5.
    const stem = raw
      .replace(/\.(?:bbl|cmt|dct|bok|map|dev)\.mybible$/i, '')
      .replace(/\.(?:mybible|ebapp)$/i, '')
      .replace(/\s*\(\d+\)\s*$/i, '');
    let version = null;
    const versionRe = /(?:^|[_\-\s.])(?:v|vers[aã]o|ver)[._\-\s]?(\d+(?:\.\d+)*)(?=$|[_\-\s.])/gi;
    let match;
    while ((match = versionRe.exec(stem)) !== null) {
      version = match[1].split('.').map((n) => Number(n) || 0);
    }
    return version;
  };

  const compareFileVersions = (a, b) => {
    if (!a && !b) return 0;
    if (!a) return -1;
    if (!b) return 1;
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  };

  // Pasta do aplicativo (interna) > pasta EstudoBiblico/Modulos de
  // outro volume (cartão) > pasta externa qualquer.
  const appFolderTier = (mod) => {
    const path = String(mod.path || '').replace(/\\/g, '/').toLowerCase();
    if (path.includes('/storage/emulated/0/estudobiblico/modulos/')) return 2;
    if (path.includes('/estudobiblico/modulos/')) return 1;
    return 0;
  };

  const isPreferred = (candidate, current) => {
    // Versão mais nova primeiro: a v1.1 baixada depois costuma vir
    // com sufixo "(1)" no nome e mesmo assim é a que fica. Versão
    // nova ainda só na pasta externa é a usada até a cópia dela
    // para a pasta do aplicativo terminar.
    const versionDiff = compareFileVersions(fileVersion(candidate), fileVersion(current));
    if (versionDiff !== 0) return versionDiff > 0;
    // Mesma versão: duplicado usa sempre a cópia da pasta do
    // aplicativo (Fabio, 21/12/2026 às 22:39).
    const tierDiff = appFolderTier(candidate) - appFolderTier(current);
    if (tierDiff !== 0) return tierDiff > 0;
    const modifiedDiff = (Number(candidate.lastModified) || 0)
      - (Number(current.lastModified) || 0);
    if (modifiedDiff !== 0) return modifiedDiff > 0;
    const scoreDiff = preference(candidate) - preference(current);
    if (scoreDiff !== 0) return scoreDiff > 0;
    return String(candidate.path || '').length < String(current.path || '').length;
  };

  // União por chave compartilhada (um módulo pode casar com outro
  // pelo arquivo e com um terceiro pelo título: é um grupo só).
  const parent = list.map((_, idx) => idx);
  const find = (idx) => {
    let root = idx;
    while (parent[root] !== root) root = parent[root];
    while (parent[idx] !== root) {
      const next = parent[idx];
      parent[idx] = root;
      idx = next;
    }
    return root;
  };
  const union = (x, y) => {
    const rootA = find(x);
    const rootB = find(y);
    if (rootA !== rootB) parent[rootB] = rootA;
  };
  const firstByKey = new Map();
  list.forEach((mod, idx) => {
    for (const key of identityKeys(mod)) {
      const first = firstByKey.get(key);
      if (first === undefined) {
        firstByKey.set(key, idx);
      } else {
        union(first, idx);
      }
    }
  });
  // Mesmo núcleo de nome de arquivo agrupa par a par, só sem
  // descritor contraditório: chave única fundiria "com" com "sem"
  // ou separaria a variante do nome sem descritor.
  const byFileCore = new Map();
  list.forEach((mod, idx) => {
    if (!mod || !mod.path || mod.path === WIKIPEDIA_DICT_PATH) return;
    const info = fileCoreInfo(mod);
    if (!info) return;
    const key = `${mod.resourceKind || ''}|${info.core}`;
    if (!byFileCore.has(key)) byFileCore.set(key, []);
    byFileCore.get(key).push({ idx, base: info.base });
  });
  for (const bucket of byFileCore.values()) {
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        if (variantCompatible(bucket[i].base, bucket[j].base)) {
          union(bucket[i].idx, bucket[j].idx);
        }
      }
    }
  }

  const groups = new Map();
  list.forEach((mod, idx) => {
    const root = find(idx);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(mod);
  });

  const ordered = [];
  const emittedRoots = new Set();
  list.forEach((mod, idx) => {
    const root = find(idx);
    if (emittedRoots.has(root)) return;
    emittedRoots.add(root);
    const group = groups.get(root) || [mod];
    if (group.length === 1) {
      ordered.push(mod);
      return;
    }
    let winner = group[0];
    for (const candidate of group.slice(1)) {
      if (isPreferred(candidate, winner)) winner = candidate;
    }
    const losers = group.filter((m) => m !== winner);
    const customSource = losers.find((m) => m.hasCustomLabel);
    ordered.push({
      ...winner,
      isFavorite: Boolean(winner.isFavorite || losers.some((m) => m.isFavorite)),
      ...(customSource && !winner.hasCustomLabel
        ? { abbr: customSource.abbr, title: customSource.title, hasCustomLabel: true }
        : {}),
      duplicatePaths: [...new Set([
        ...group.flatMap((m) => m.duplicatePaths || []),
        ...losers.map((m) => m.path)
      ])].filter((path) => path && path !== winner.path)
    });
  });

  return ordered;
}

/** Caminho mostrado que representa um caminho escondido como repetido. */
export function representativeModulePath(modules, path) {
  if (!path) return '';
  const list = Array.isArray(modules) ? modules : [];
  if (list.some((m) => m && m.path === path)) return path;
  const kept = list.find((m) => m && Array.isArray(m.duplicatePaths)
    && m.duplicatePaths.includes(path));
  return kept ? kept.path : '';
}

/**
 * Identidade guardada do módulo escolhido (Fabio, 25/12/2026):
 * atualizar o módulo que já está dentro do aplicativo é no lugar do
 * antigo — um só no seletor, preservando a escolha. Quando a versão
 * nova substitui e a antiga sai do aparelho, o caminho salvo aponta
 * para arquivo que não existe mais; sem a identidade, a escolha
 * cairia no padrão. O retrato (abreviação + título-núcleo internos +
 * núcleo do nome do arquivo) reaponta para a versão nova do mesmo
 * módulo. Descritor contraditório continua separando edição.
 */
export function moduleIdentitySnapshot(mod) {
  if (!mod || !mod.path || mod.path === WIKIPEDIA_DICT_PATH) return null;
  const abbr = normalizeModuleIdentityText(mod.originalAbbr || mod.abbr)
    .replace(/\s+/g, '');
  const titleCore = variantCoreText(mod.originalTitle || mod.title);
  const raw = String(mod.fileName || mod.path || '').split(/[\\/]/).pop() || '';
  const fileCore = variantCoreText(
    raw.replace(/(\.[a-z0-9]+)+$/i, '').replace(/\s*\(\d+\)\s*$/i, ''));
  if (!abbr && !titleCore && fileCore.length < 4) return null;
  return {
    abbr,
    titleCore,
    fileCore,
    variantText: `${mod.originalTitle || mod.title || ''} ${raw}`
  };
}

/** Módulo da lista que é o mesmo do retrato guardado, ou null. */
export function findModuleByIdentity(modules, snapshot) {
  if (!snapshot) return null;
  const list = Array.isArray(modules) ? modules : [];
  return list.find((mod) => {
    const snap = moduleIdentitySnapshot(mod);
    if (!snap) return false;
    if (!variantCompatible(snapshot.variantText, snap.variantText)) return false;
    if (snapshot.abbr && snapshot.titleCore
        && snap.abbr === snapshot.abbr && snap.titleCore === snapshot.titleCore) {
      return true;
    }
    return snapshot.fileCore.length >= 4 && snap.fileCore === snapshot.fileCore
      && (!snapshot.abbr || !snap.abbr || snap.abbr === snapshot.abbr);
  }) || null;
}

export function applyModuleOverride(mod, moduleOverrides) {
  if (!mod || !mod.path) return mod;
  const ov = (moduleOverrides || {})[mod.path];
  if (!ov || typeof ov !== 'object') {
    return {
      ...mod,
      originalAbbr: mod.abbr || '',
      originalTitle: mod.title || '',
      hasCustomLabel: false
    };
  }
  const customAbbr = typeof ov.abbr === 'string' ? ov.abbr.trim() : '';
  const customTitle = typeof ov.title === 'string' ? ov.title.trim() : '';
  return {
    ...mod,
    originalAbbr: mod.abbr || '',
    originalTitle: mod.title || '',
    abbr: customAbbr || mod.abbr || '',
    title: customTitle || mod.title || '',
    hasCustomLabel: Boolean(customAbbr || customTitle)
  };
}

export function sourcesSignature(sources, modules) {
  const src = Array.isArray(sources) ? sources : [];
  const mods = Array.isArray(modules) ? modules : [];
  if (!src.length && !mods.length) return '';
  const srcPart = src.map((s) => String((s && (s.path || s.id)) || '')).join('|');
  const modPart = mods
    .map((m) => `${(m && m.path) || ''}:${(m && m.isFavorite) ? 1 : 0}`)
    .join('|');
  return `${srcPart}#${modPart}`;
}

/**
 * Cache das listas por área (A12, movido no A23a): filtrar, aplicar
 * personalizações, agrupar repetidos e ordenar centenas de módulos
 * a cada chamada custava caro nos seletores/contagens. A chave junta
 * a versão da lista, a das personalizações e as preferências que
 * afetam ordem/favorito. Entrada: getPrefs() lê as prefs atuais.
 */
export function createAreaModulesCache(getPrefs) {
  let modulesListVersion = 0;
  let moduleOverridesVersion = 0;
  const areaModulesCache = new Map();

  function areaModulesCacheKey(area, sortBy) {
    const prefs = getPrefs() || {};
    return [
      area, modulesListVersion, moduleOverridesVersion, sortBy,
      JSON.stringify(prefs.moduleDisplay || {}),
      prefs.bibleSortBy || '',
      prefs.wikipediaFavorite ? 1 : 0
    ].join('|');
  }

  return {
    bumpModules() { modulesListVersion++; },
    bumpOverrides() { moduleOverridesVersion++; },
    memoized(area, sortBy, build) {
      const key = areaModulesCacheKey(area, sortBy);
      const hit = areaModulesCache.get(key);
      if (hit) return hit.slice();
      const built = build();
      for (const oldKey of [...areaModulesCache.keys()]) {
        if (oldKey.startsWith(`${area}|`)) areaModulesCache.delete(oldKey);
      }
      areaModulesCache.set(key, built);
      return built.slice();
    }
  };
}
