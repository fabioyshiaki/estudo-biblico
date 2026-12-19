const LOG_STORAGE_KEY = 'estudo_biblico_error_logs_v1';
const VERSION_HISTORY_KEY = 'estudo_biblico_version_history_v1';
const MAX_LOGS = 220;
const MAX_DETAIL_CHARS = 1600;
const MAX_VERSION_HISTORY = 15;
const CURRENT_SESSION_ID = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

let memoryLogs = loadFromStorage();
let globalsInstalled = false;
let contextProvider = null;
let lastDiagnosticResult = null;

function readRawBuildInfo() {
  const raw = typeof window !== 'undefined' && window.__APP_BUILD_INFO__ && typeof window.__APP_BUILD_INFO__ === 'object'
    ? window.__APP_BUILD_INFO__
    : null;

  const version = raw && raw.version ? String(raw.version).trim() : 'local';
  const versionCode = raw && Number.isFinite(Number(raw.versionCode)) ? Number(raw.versionCode) : 0;
  const buildDate = raw && raw.buildDate ? String(raw.buildDate).trim() : '';
  const builtAt = raw && Number.isFinite(Number(raw.builtAt)) ? Number(raw.builtAt) : 0;
  const commitSha = raw && raw.commitSha ? String(raw.commitSha).trim() : '';
  const changes = raw && Array.isArray(raw.changes)
    ? raw.changes
        .filter((c) => c && (c.message || typeof c === 'string'))
        .map((c) => (typeof c === 'string'
          ? { sha: '', message: c.trim(), date: '' }
          : {
              sha: String(c.sha || '').trim(),
              message: String(c.message || '').trim(),
              date: String(c.date || '').trim()
            }))
        .filter((c) => c.message)
    : [];
  const lastFiles = raw && Array.isArray(raw.lastFiles)
    ? raw.lastFiles.map((f) => String(f || '').trim()).filter(Boolean)
    : [];

  return {
    version,
    versionCode,
    buildDate,
    builtAt,
    commitSha,
    changes,
    lastFiles
  };
}

function getCurrentVersionTag() {
  const info = readRawBuildInfo();
  return info.version && info.version !== 'local' ? info.version : '';
}

function loadVersionHistoryRaw() {
  try {
    const raw = window.localStorage.getItem(VERSION_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function saveVersionHistoryRaw(list) {
  try {
    window.localStorage.setItem(VERSION_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_VERSION_HISTORY)));
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

function syncCurrentVersionInHistory() {
  if (typeof window === 'undefined') return [];
  const current = readRawBuildInfo();
  const history = loadVersionHistoryRaw();

  if (!current.version || current.version === 'local') {
    return history;
  }

  const existingIdx = history.findIndex((item) => item && item.version === current.version);
  if (existingIdx === 0) {
    const existing = history[0];
    if ((!existing.changes || !existing.changes.length) && current.changes.length) {
      history[0] = {
        ...existing,
        buildDate: current.buildDate || existing.buildDate,
        commitSha: current.commitSha || existing.commitSha,
        changes: current.changes,
        lastFiles: current.lastFiles
      };
      saveVersionHistoryRaw(history);
    }
    return history;
  }

  const prevRecord = existingIdx > 0 ? history[existingIdx] : null;
  const filtered = existingIdx >= 0 ? history.filter((_, idx) => idx !== existingIdx) : history;
  const nextEntry = {
    version: current.version,
    versionCode: current.versionCode,
    buildDate: current.buildDate,
    commitSha: current.commitSha,
    installedAt: (prevRecord && prevRecord.installedAt) || Date.now(),
    changes: current.changes,
    lastFiles: current.lastFiles
  };

  const updated = [nextEntry, ...filtered].slice(0, MAX_VERSION_HISTORY);
  saveVersionHistoryRaw(updated);
  return updated;
}

// Ruído conhecido de terceiros que não é defeito do aplicativo e não deve
// poluir o relatório do Fabio: a Maps JavaScript API avisa a cada abertura
// que `google.maps.Marker` está depreciado em favor de
// `AdvancedMarkerElement`. Migrar exige um `mapId` próprio criado no
// projeto Google Cloud dele (o `DEMO_MAP_ID` do Google é só para teste,
// não para produção) — sem esse mapId, o marcador clássico continua
// funcionando (ícone, rótulo, clique e janela de informação). Enquanto não
// houver mapId configurado, só este aviso exato é descartado do relatório;
// qualquer outro aviso/erro do Google Maps continua registrado.
function isKnownThirdPartyNoise(message) {
  return /^As of February 21st, 2024, google\.maps\.Marker is deprecated\./
    .test(String(message || '').trim());
}

function loadFromStorage() {
  try {
    const raw = window.localStorage.getItem(LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Limpa também os avisos já gravados por versões anteriores, para o
    // próximo relatório não repetir o ruído antigo.
    return parsed
      .filter((entry) => !(entry && isKnownThirdPartyNoise(entry.message)))
      .slice(-MAX_LOGS);
  } catch (err) {
    return [];
  }
}

let saveTimer = 0;

function saveToStorageNow() {
  try {
    window.localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(memoryLogs));
  } catch (err) {
    try {
      memoryLogs = memoryLogs.slice(-80);
      window.localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(memoryLogs));
    } catch (err2) {
      // Ignora se localStorage estiver bloqueado ou sem espaço
    }
  }
}

// A12: rajada de registros grava uma vez só (500ms), em vez de
// serializar a lista inteira a cada linha de log.
function saveToStorage() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    saveToStorageNow();
  }, 500);
}

function truncate(str, maxLen = MAX_DETAIL_CHARS) {
  const s = String(str || '');
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen)}… [truncado]`;
}

function serializeValue(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return truncate(val);
  if (val instanceof Error) {
    return truncate(`${val.name || 'Error'}: ${val.message || ''}${val.stack ? `\n${val.stack}` : ''}`);
  }
  try {
    const seen = new WeakSet();
    const json = JSON.stringify(
      val,
      (key, value) => {
        if (value instanceof Error) {
          return { name: value.name, message: value.message, stack: value.stack };
        }
        if (typeof value === 'object' && value !== null) {
          if (seen.has(value)) return '[Circular]';
          seen.add(value);
        }
        return value;
      },
      2
    );
    return truncate(json);
  } catch (err) {
    return truncate(String(val));
  }
}

function formatTime(ts) {
  try {
    const d = new Date(ts);
    const pad = (n, len = 2) => String(n).padStart(len, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  } catch (err) {
    return String(ts);
  }
}

function formatEntryVersionLabel(version) {
  const clean = String(version || '').trim();
  if (!clean) return 'v. anterior';
  return clean.startsWith('v') ? clean : `v${clean}`;
}

function pushEntry(level, scope, message, detail = '') {
  if (isKnownThirdPartyNoise(message)) return null;
  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(),
    level: level === 'error' || level === 'warn' ? level : 'info',
    scope: String(scope || 'APP').toUpperCase(),
    version: getCurrentVersionTag(),
    sessionId: CURRENT_SESSION_ID,
    message: truncate(String(message || 'Sem mensagem'), 500),
    detail: serializeValue(detail)
  };

  memoryLogs.push(entry);
  if (memoryLogs.length > MAX_LOGS) {
    memoryLogs = memoryLogs.slice(-MAX_LOGS);
  }
  saveToStorage();
  return entry;
}

async function runLiveHealthChecks() {
  const checks = [];

  // 1. Boot e URL principal
  try {
    const pathname = typeof window !== 'undefined' ? (window.location.pathname || '/') : '/';
    const cleanPath = pathname === '/' || pathname === '/index.html';
    const loadedMain = typeof window !== 'undefined' ? Boolean(window.__APP_MAIN_LOADED__) : true;
    checks.push({
      id: 'boot',
      label: 'Inicialização e módulo principal',
      ok: loadedMain && cleanPath,
      detail: loadedMain && cleanPath ? 'OK' : `pathname=${pathname}`
    });
  } catch (err) {
    checks.push({ id: 'boot', label: 'Inicialização e módulo principal', ok: false, detail: err.message || String(err) });
  }

  // 2. Fotos Aéreas 1925 (verifica exports e catálogo)
  try {
    const aerialMod = await import('../formats/aerial-photos-service.js');
    const hasExports = typeof aerialMod.clearAerialOfflineCache === 'function' &&
      typeof aerialMod.ensureAerialPhotosLoaded === 'function' &&
      typeof aerialMod.getAerialPhotosStats === 'function';
    if (hasExports) {
      await aerialMod.ensureAerialPhotosLoaded();
    }
    const st = hasExports ? aerialMod.getAerialPhotosStats() : null;
    const ok = Boolean(hasExports && st && st.loaded && st.totalPlates > 0);
    checks.push({
      id: 'aerial',
      label: 'Fotos Aéreas 1925',
      ok,
      detail: ok ? `${st.totalPlates} pranchas carregadas` : 'Catálogo ou exportação indisponível'
    });
  } catch (err) {
    checks.push({ id: 'aerial', label: 'Fotos Aéreas 1925', ok: false, detail: err.message || String(err) });
  }

  // 3. Cache Offline (IndexedDB)
  try {
    const cacheMod = await import('../formats/offline-cache.js');
    const supported = typeof cacheMod.isOfflineCacheSupported === 'function' && cacheMod.isOfflineCacheSupported();
    const stats = supported ? await cacheMod.getOfflineCacheStats() : null;
    const ok = Boolean(supported && stats && stats.supported);
    checks.push({
      id: 'offline_cache',
      label: 'Armazenamento Offline (IndexedDB)',
      ok,
      detail: ok ? `${stats.count} item(ns) • ${stats.formattedTotal}` : 'Indisponível'
    });
  } catch (err) {
    checks.push({ id: 'offline_cache', label: 'Armazenamento Offline (IndexedDB)', ok: false, detail: err.message || String(err) });
  }

  // 4. Locais e Camadas GeoJSON
  try {
    const [gazMod, geoMod] = await Promise.all([
      import('../formats/map-gazetteer.js'),
      import('../formats/geo-layers-service.js')
    ]);
    await Promise.all([
      gazMod.ensureBiblePlacesLoaded(),
      geoMod.ensureAllGeoLayersLoaded()
    ]);
    const pSt = gazMod.getBiblePlacesStats();
    const gSt = geoMod.getGeoLayersStats();
    const ok = Boolean(pSt && pSt.totalPlaces > 0 && gSt && gSt.journeysCount > 0);
    checks.push({
      id: 'geo',
      label: 'Atlas (Locais e Camadas GeoJSON)',
      ok,
      detail: ok ? `${pSt.totalPlaces} locais • ${gSt.journeysCount} rotas • ${gSt.waterBodiesCount} água` : 'Base incompleta'
    });
  } catch (err) {
    checks.push({ id: 'geo', label: 'Atlas (Locais e Camadas GeoJSON)', ok: false, detail: err.message || String(err) });
  }

  // 5. Serviço de Mapas e Módulos Visuais
  try {
    const mapMod = await import('../formats/map-service.js');
    const hasFilter = typeof mapMod.isTocTitle === 'function' && typeof mapMod.loadMapMarkersForChapter === 'function';
    let visualCount = 0;
    if (typeof mapMod.isMapReaderAvailable === 'function' && mapMod.isMapReaderAvailable()) {
      const listed = await mapMod.listAllVisualModules({ forceRefresh: false });
      visualCount = Array.isArray(listed && listed.modules) ? listed.modules.length : 0;
    }
    checks.push({
      id: 'maps',
      label: 'Serviço de Mapas e Sobreposições',
      ok: hasFilter,
      detail: hasFilter ? `${visualCount} módulo(s) visual(is)` : 'Serviço incompleto'
    });
  } catch (err) {
    checks.push({ id: 'maps', label: 'Serviço de Mapas e Sobreposições', ok: false, detail: err.message || String(err) });
  }

  // 6. Bases de Estudo (Pessoas, Eventos e Referências Cruzadas)
  try {
    const [pplMod, evMod, xrMod] = await Promise.all([
      import('../formats/people-service.js'),
      import('../formats/events-service.js'),
      import('../formats/xref-service.js')
    ]);
    const pInfo = pplMod.getPeopleDatasetInfo();
    const eInfo = evMod.getEventsDatasetInfo();
    const xInfo = xrMod.getXrefDatasetInfo();
    const ok = Boolean(
      (pInfo && pInfo.count > 0) &&
      (eInfo && eInfo.loaded) &&
      (xInfo && xInfo.loaded)
    );
    checks.push({
      id: 'study_bases',
      label: 'Pessoas, Eventos e Referências',
      ok,
      detail: ok ? `${pInfo.count} pessoas • ${eInfo.count} eventos • ${xInfo.totalLinks} refs` : 'Carregando ou indisponível'
    });
  } catch (err) {
    checks.push({ id: 'study_bases', label: 'Pessoas, Eventos e Referências', ok: false, detail: err.message || String(err) });
  }

  return checks;
}

function shouldPruneResolvedEntry(entry, checkById, currentVersion) {
  if (!entry || typeof entry !== 'object') return true;

  const scope = String(entry.scope || '').toUpperCase();
  const msg = String(entry.message || '');
  const detail = String(entry.detail || '');
  const combined = `${msg}\n${detail}`.toLowerCase();

  const isOldVersion = Boolean(
    currentVersion &&
    currentVersion !== 'local' &&
    (!entry.version || entry.version !== currentVersion)
  );
  const isPrevSession = !entry.sessionId || entry.sessionId !== CURRENT_SESSION_ID;
  const isStale = isOldVersion || isPrevSession;

  const bootOk = Boolean(checkById.boot && checkById.boot.ok);
  const aerialOk = Boolean(checkById.aerial && checkById.aerial.ok);
  const cacheOk = Boolean(checkById.offline_cache && checkById.offline_cache.ok);
  const geoOk = Boolean(checkById.geo && checkById.geo.ok);
  const mapsOk = Boolean(checkById.maps && checkById.maps.ok);
  const studyOk = Boolean(checkById.study_bases && checkById.study_bases.ok);
  const allCoreOk = bootOk && aerialOk && cacheOk && geoOk && mapsOk;

  // Erros de inicialização já superados (o app está rodando com sucesso agora)
  if (scope === 'BOOT') {
    if (combined.includes('aerial-photos-service') || combined.includes('clearaerialofflinecache')) {
      return bootOk && aerialOk;
    }
    return bootOk;
  }

  // Erros ocorridos na sessão atual permanecem visíveis para diagnóstico imediato
  if (!isStale) {
    return false;
  }

  if (
    scope === 'MAP_OVERLAY' ||
    scope === 'MAP_LIST' ||
    scope === 'MAP_INDEX' ||
    scope === 'MAP_SEARCH' ||
    scope === 'MAP_CHAPTER' ||
    scope === 'MAP_INIT' ||
    scope === 'PHOTO_OPEN' ||
    scope === 'PHOTO_INIT'
  ) {
    return mapsOk;
  }

  if (scope.startsWith('AERIAL_')) {
    return aerialOk && cacheOk;
  }

  if (scope === 'OFFLINE_CACHE') {
    return cacheOk;
  }

  if (scope === 'GEO_LAYERS') {
    return geoOk;
  }

  if (scope.startsWith('PEOPLE_') || scope.startsWith('EVENTS_') || scope.startsWith('XREF_')) {
    return studyOk;
  }

  if (scope === 'CONSOLE') {
    if (combined.includes('entrada visual não encontrada no módulo')) {
      return mapsOk;
    }
    if (combined.includes('aerial-photos-service') || combined.includes('clearaerialofflinecache')) {
      return aerialOk;
    }
    return isOldVersion && allCoreOk;
  }

  if (scope === 'WINDOW' || scope === 'PROMISE' || scope === 'BOOTSTRAP') {
    return isOldVersion && allCoreOk;
  }

  return isOldVersion && allCoreOk;
}

if (typeof window !== 'undefined') {
  syncCurrentVersionInHistory();
}

export const appLogger = {
  setContextProvider(fn) {
    contextProvider = typeof fn === 'function' ? fn : null;
  },

  getBuildInfo() {
    return readRawBuildInfo();
  },

  getVersionHistory() {
    return syncCurrentVersionInHistory();
  },

  getLastDiagnosticResult() {
    return lastDiagnosticResult;
  },

  error(scope, message, detail = '') {
    return pushEntry('error', scope, message, detail);
  },

  warn(scope, message, detail = '') {
    return pushEntry('warn', scope, message, detail);
  },

  info(scope, message, detail = '') {
    return pushEntry('info', scope, message, detail);
  },

  getLogs({ level = 'all', version = 'all' } = {}) {
    // Direto da memória: reler e reparsear o localStorage a cada
    // consulta descartava registros ainda no debounce de gravação.
    let list = memoryLogs.slice().reverse();
    if (level === 'error' || level === 'warn' || level === 'info') {
      list = list.filter((item) => item.level === level);
    }
    if (version && version !== 'all') {
      if (version === '__legacy__') {
        list = list.filter((item) => !item.version);
      } else {
        list = list.filter((item) => item.version === version);
      }
    }
    return list;
  },

  getLoggedVersions() {
    const seen = new Set();
    const ordered = [];
    let hasLegacy = false;

    for (let i = memoryLogs.length - 1; i >= 0; i--) {
      const v = memoryLogs[i] && memoryLogs[i].version ? String(memoryLogs[i].version).trim() : '';
      if (!v) {
        hasLegacy = true;
      } else if (!seen.has(v)) {
        seen.add(v);
        ordered.push(v);
      }
    }

    if (hasLegacy) {
      ordered.push('__legacy__');
    }
    return ordered;
  },

  getStats() {
    let errors = 0;
    let warns = 0;
    for (const item of memoryLogs) {
      if (item.level === 'error') errors++;
      else if (item.level === 'warn') warns++;
    }
    return {
      total: memoryLogs.length,
      errors,
      warns
    };
  },

  clearLogs() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    memoryLogs = [];
    try {
      window.localStorage.removeItem(LOG_STORAGE_KEY);
    } catch (err) {
      // Ignora erro ao remover
    }
  },

  async verifyAndPruneResolvedLogs() {
    const info = readRawBuildInfo();
    const checks = await runLiveHealthChecks();
    const checkById = {};
    for (const c of checks) {
      checkById[c.id] = c;
    }

    const beforeCount = memoryLogs.length;
    const kept = [];

    for (const entry of memoryLogs) {
      if (!shouldPruneResolvedEntry(entry, checkById, info.version)) {
        kept.push(entry);
      }
    }

    const removedCount = Math.max(0, beforeCount - kept.length);
    if (removedCount > 0) {
      memoryLogs = kept;
      saveToStorageNow();
    }

    const stats = this.getStats();
    const passedChecks = checks.filter((c) => c.ok).length;

    lastDiagnosticResult = {
      checkedAt: Date.now(),
      version: info.version,
      checks,
      passedChecks,
      totalChecks: checks.length,
      removedCount,
      remainingCount: stats.total,
      remainingErrors: stats.errors,
      remainingWarns: stats.warns
    };

    return lastDiagnosticResult;
  },

  formatLogsForShare({ level = 'all', version = 'all', maxItems = 80 } = {}) {
    const entries = this.getLogs({ level, version }).slice(0, maxItems);
    const buildInfo = readRawBuildInfo();
    const lines = [];

    lines.push('=== RELATÓRIO DE LOGS — ESTUDO BÍBLICO ===');
    lines.push(`Gerado em: ${formatTime(Date.now())}`);
    const verLine = buildInfo.version && buildInfo.version !== 'local'
      ? `v${buildInfo.version}${buildInfo.buildDate ? ` (${buildInfo.buildDate})` : ''}${buildInfo.commitSha ? ` • #${buildInfo.commitSha}` : ''}`
      : 'Desenvolvimento / sem manifesto de build';
    lines.push(`Versão instalada: ${verLine}`);
    if (buildInfo.changes.length) {
      lines.push(`Última alteração: ${buildInfo.changes[0].message}`);
    }
    lines.push(`Plataforma: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'desconhecida'}`);

    if (contextProvider) {
      try {
        const ctx = contextProvider();
        if (ctx && typeof ctx === 'object') {
          for (const [k, v] of Object.entries(ctx)) {
            lines.push(`${k}: ${v}`);
          }
        }
      } catch (err) {
        lines.push(`Contexto: erro ao coletar (${err.message || err})`);
      }
    }

    if (lastDiagnosticResult) {
      lines.push(
        `Última verificação: ${lastDiagnosticResult.passedChecks}/${lastDiagnosticResult.totalChecks} módulos OK ` +
        `(${lastDiagnosticResult.removedCount} erro(s) resolvido(s) limpo(s))`
      );
    }

    lines.push(`Registros no relatório: ${entries.length} (filtro: ${level}, versão: ${version === '__legacy__' ? 'anterior' : version})`);
    lines.push('------------------------------------------');

    if (!entries.length) {
      lines.push('(Nenhum log registrado.)');
      return lines.join('\n');
    }

    for (const item of entries) {
      const verTag = formatEntryVersionLabel(item.version);
      lines.push(`[${formatTime(item.ts)}] [${verTag}] [${item.level.toUpperCase()}] [${item.scope}] ${item.message}`);
      if (item.detail) {
        lines.push(item.detail);
      }
      lines.push('');
    }

    return lines.join('\n').trim();
  },

  installGlobalHandlers() {
    if (typeof window !== 'undefined') {
      window.__APP_MAIN_LOADED__ = true;
    }
    if (globalsInstalled || typeof window === 'undefined') return;
    globalsInstalled = true;

    window.addEventListener('error', (ev) => {
      const msg = ev && ev.message ? ev.message : 'Erro global não tratado';
      const detail = {
        file: ev && ev.filename ? ev.filename : '',
        line: ev && ev.lineno ? ev.lineno : 0,
        col: ev && ev.colno ? ev.colno : 0,
        stack: ev && ev.error && ev.error.stack ? ev.error.stack : ''
      };
      pushEntry('error', 'WINDOW', msg, detail);
    });

    window.addEventListener('unhandledrejection', (ev) => {
      const reason = ev ? ev.reason : 'Promessa rejeitada sem motivo';
      const msg = reason && reason.message ? reason.message : String(reason);
      pushEntry('error', 'PROMISE', msg, reason);
    });

    const origError = console.error ? console.error.bind(console) : null;
    const origWarn = console.warn ? console.warn.bind(console) : null;

    if (origError) {
      console.error = (...args) => {
        try {
          const msg = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');
          const extra = args.find((a) => a instanceof Error || (typeof a === 'object' && a !== null));
          pushEntry('error', 'CONSOLE', msg, extra || '');
        } catch (err) {
          // Evita recursão
        }
        origError(...args);
      };
    }

    if (origWarn) {
      console.warn = (...args) => {
        try {
          const msg = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');
          const extra = args.find((a) => a instanceof Error || (typeof a === 'object' && a !== null));
          pushEntry('warn', 'CONSOLE', msg, extra || '');
        } catch (err) {
          // Evita recursão
        }
        origWarn(...args);
      };
    }
  }
};
