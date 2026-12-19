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
    // Versão no nome não faz módulo diferente: "AquiferPT 1.1" e
    // "AquiferPT" são o mesmo módulo em versões diferentes.
    .replace(/\bv?\d+(?:\.\d+){1,3}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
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
 *   2. mesmo módulo (formato + abreviação + título originais +
 *      idioma + Strong iguais),
 * e mostra um só: o arquivo mais recente (a versão mais nova, pois
 * o registro não expõe a versão do módulo); empatando a data,
 * favorito e nome sem sufixo de download repetido. Favorito e nome
 * personalizado da cópia escondida são herdados pelo mostrado.
 * Nenhum arquivo é apagado nem o registro é mexido: os caminhos
 * escondidos ficam anotados em duplicatePaths do módulo mostrado,
 * e Configurações → Módulos continua listando os arquivos.
 */
export function dedupeRepeatedModules(modules) {
  const list = Array.isArray(modules) ? modules : [];
  const keptByKey = new Map();
  const orderedIndexByKey = new Map();
  const ordered = [];

  const identityKey = (mod) => {
    if (!mod || !mod.path || mod.path === WIKIPEDIA_DICT_PATH) return '';
    const hash = String(mod.contentHash || '').trim();
    if (hash) return `hash|${mod.resourceKind || ''}|${mod.formatId || ''}|${hash}`;
    const abbr = normalizeModuleIdentityText(mod.originalAbbr || mod.abbr);
    const title = normalizeModuleIdentityText(mod.originalTitle || mod.title);
    if (!abbr || !title) return '';
    return [
      'modulo',
      mod.resourceKind || '',
      mod.formatId || '',
      abbr,
      title,
      String(mod.language || '').toLowerCase(),
      mod.hasStrongs ? 'strong' : ''
    ].join('|');
  };

  const preference = (mod) => {
    let score = 0;
    if (mod.isFavorite) score += 100;
    const fileName = String(mod.fileName || mod.path || '');
    if (!/\(\d+\)(\.[a-z0-9]+)+$/i.test(fileName)
        && !/[_ -]\d+(\.[a-z0-9]+)+$/i.test(fileName)) score += 1;
    return score;
  };

  const isPreferred = (candidate, current) => {
    // Versão mais nova primeiro: a v1.1 baixada depois costuma vir
    // com sufixo "(1)" no nome e mesmo assim é a que fica.
    const modifiedDiff = (Number(candidate.lastModified) || 0)
      - (Number(current.lastModified) || 0);
    if (modifiedDiff !== 0) return modifiedDiff > 0;
    const scoreDiff = preference(candidate) - preference(current);
    if (scoreDiff !== 0) return scoreDiff > 0;
    return String(candidate.path || '').length < String(current.path || '').length;
  };

  for (const mod of list) {
    const key = identityKey(mod);
    if (!key) {
      ordered.push(mod);
      continue;
    }
    const kept = keptByKey.get(key);
    if (!kept) {
      const entry = { ...mod, duplicatePaths: [...(mod.duplicatePaths || [])] };
      keptByKey.set(key, entry);
      orderedIndexByKey.set(key, ordered.length);
      ordered.push(entry);
      continue;
    }
    const winner = isPreferred(mod, kept) ? mod : kept;
    const loser = winner === mod ? kept : mod;
    const duplicatePaths = [
      ...(kept.duplicatePaths || []),
      ...(mod.duplicatePaths || []),
      loser.path
    ].filter((path, idx, arr) => path && path !== winner.path && arr.indexOf(path) === idx);
    const entry = {
      ...winner,
      isFavorite: Boolean(winner.isFavorite || loser.isFavorite),
      ...(loser.hasCustomLabel && !winner.hasCustomLabel
        ? { abbr: loser.abbr, title: loser.title, hasCustomLabel: true }
        : {}),
      duplicatePaths
    };
    keptByKey.set(key, entry);
    ordered[orderedIndexByKey.get(key)] = entry;
  }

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
