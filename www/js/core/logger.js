const LOG_STORAGE_KEY = 'estudo_biblico_error_logs_v1';
const VERSION_HISTORY_KEY = 'estudo_biblico_version_history_v1';
const MAX_LOGS = 220;
const MAX_DETAIL_CHARS = 1600;
const MAX_VERSION_HISTORY = 15;
const CURRENT_SESSION_ID = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

let memoryLogs = loadFromStorage();
let globalsInstalled = false;
let contextProvider = null;
// Contexto leve do momento do erro (tela, passagem, módulo ativo),
// registrado por app.js: barato o bastante para rodar a cada erro,
// ao contrário do contexto completo do relatório (estatísticas de
// todos os serviços), que só é coletado ao gerar o relatório.
let lightContextProvider = null;
// Ouvintes de erro novo (envio automático ao Drive): chamados só
// quando entra impressão digital nova ou erro conhecido volta em
// versão nova do aplicativo — nunca a cada repetição.
const newErrorListeners = new Set();
// Lote A19: provedores de diagnóstico registrados por quem conhece os
// serviços (app.js). O logger não importa formats/* (nem estático nem
// dinâmico), quebrando os ciclos logger <-> serviços.
const diagnosticProviders = new Map();

/**
 * Registra um provedor de verificação de saúde.
 * Entrada: nome estável (id da verificação) e função (pode ser async)
 * devolvendo { id, label, ok, detail } ou lista dessas verificações.
 * Saída: nenhuma. Erro do provedor vira verificação reprovada com o
 * detalhe em pt-BR, nunca exceção para quem chamou.
 */
export function registerDiagnosticProvider(name, fn) {
  const key = String(name || '').trim();
  if (!key || typeof fn !== 'function') return;
  diagnosticProviders.set(key, fn);
}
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
    const deduped = [];
    const seen = new Map();
    for (const entry of parsed) {
      if (!entry || isKnownThirdPartyNoise(entry.message)) continue;
      if (entry.message === '[object Object]') {
        try {
          const parsedDetail = JSON.parse(String(entry.detail || ''));
          if (parsedDetail && parsedDetail.message) entry.message = String(parsedDetail.message);
        } catch (err) { /* detalhe não-JSON: fica como está */ }
      }
      entry.fingerprint = entry.fingerprint || errorFingerprint(
        entry.level, entry.scope, entry.message, entry.detail);
      entry.firstTs = Number(entry.firstTs) || Number(entry.ts) || 0;
      entry.lastTs = Number(entry.lastTs) || Number(entry.ts) || 0;
      const key = entry.fingerprint;
      const prev = seen.get(key);
      if (prev) {
        prev.count = (Number(prev.count) || 1) + (Number(entry.count) || 1);
        prev.firstTs = Math.min(prev.firstTs || entry.firstTs, entry.firstTs);
        prev.ts = Math.max(Number(prev.ts) || 0, Number(entry.ts) || 0);
        prev.lastTs = prev.ts;
      } else {
        entry.count = Number(entry.count) || 1;
        seen.set(key, entry);
        deduped.push(entry);
      }
    }
    return deduped.slice(-MAX_LOGS);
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

// Redação de segredos (auditoria 21/12/2026): log é compartilhável
// (relatório copiável) — chave/token/senha nunca entra nele, venha
// de mensagem, detalhe ou contexto. O erro continua diagnosticável
// pelo resto do texto.
const SECRET_PATTERNS = [
  [/AIza[0-9A-Za-z_-]{20,}/g, '[chave oculta]'],
  [/ya29\.[0-9A-Za-z_-]+/g, '[token oculto]'],
  [/\beyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{5,}\b/g, '[token oculto]'],
  [/\bBearer\s+[0-9A-Za-z._~+/=-]{8,}/gi, 'Bearer [token oculto]'],
  [/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token|secret|password|senha|private[_-]?key|authorization)\b(\s*[:=]\s*|\s+)(["']?)[^\s"',}]{4,}\3/gi,
    '$1$2[oculto]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    '[chave privada oculta]']
];
const SECRET_KEY = /api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|secret|password|senha|private[_-]?key|authorization/i;

export function redactSecrets(text) {
  let out = String(text || '');
  for (const [re, replacement] of SECRET_PATTERNS) out = out.replace(re, replacement);
  return out;
}

function truncate(str, maxLen = MAX_DETAIL_CHARS) {
  const s = String(str || '');
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen)}… [truncado]`;
}

function serializeValue(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return truncate(redactSecrets(val));
  if (val instanceof Error) {
    // Stack já começa com "Error: mensagem": não repetir a linha.
    const stack = String(val.stack || '');
    const head = `${val.name || 'Error'}: ${val.message || ''}`;
    return truncate(redactSecrets(stack.startsWith(head) ? stack : `${head}${stack ? `\n${stack}` : ''}`));
  }
  try {
    const seen = new WeakSet();
    const json = JSON.stringify(
      val,
      (key, value) => {
        if (key && SECRET_KEY.test(key)) return '[oculto]';
        if (typeof value === 'string') return redactSecrets(value);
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
    return truncate(redactSecrets(json || ''));
  } catch (err) {
    return truncate(redactSecrets(String(val)));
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

// Log sem repetição (Fabio, 25/12/2026): o mesmo erro entra uma
// vez só, com contagem — dezenas de ERROR iguais do Drive e o
// mesmo módulo ausente com stack a cada tela enchiam o relatório.
// A chave ignora as linhas de stack (mudam por tela); o stack da
// primeira vez fica guardado.
function logDedupeKey(level, scope, message, detailText) {
  const detailCore = String(detailText || '')
    .split('\n')
    .filter((line) => !/^\s*at\s/.test(line))
    .join('\n')
    .slice(0, 400);
  return `${level}|${scope}|${message}|${detailCore}`;
}

// Impressão digital estável do erro (Fabio, 25/12/2026): o mesmo
// defeito em sessões, aparelhos e versões diferentes tem a mesma
// impressão, para agrupar, deduplicar entre sessões e o envio ao
// Drive só disparar em erro novo ou mudança. Números, caminhos,
// URLs e ids variáveis saem da mensagem antes de resumir; do stack
// entra só o primeiro quadro (arquivo:linha), que aponta o lugar.
export function normalizeErrorMessage(message) {
  return String(message || '')
    .replace(/https?:\/\/[^\s"']+/gi, '[url]')
    .replace(/\/[\w.\-\/]+/g, '[caminho]')
    .replace(/\b[0-9a-f]{16,}\b/gi, '[id]')
    .replace(/\d+(?:[.,]\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 300);
}

function firstStackFrame(detailText) {
  const line = String(detailText || '').split('\n')
    .find((l) => /^\s*at\s/.test(l));
  if (!line) return '';
  const m = line.match(/([\w.\-]+\.js)(?::(\d+))?/);
  return m ? `${m[1]}${m[2] ? `:${m[2]}` : ''}` : '';
}

export function errorFingerprint(level, scope, message, detailText) {
  const text = `${level}|${String(scope || '').toUpperCase()}|`
    + `${normalizeErrorMessage(message)}|${firstStackFrame(detailText)}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `e${h1.toString(16)}${h2.toString(16)}`;
}

function captureLightContext() {
  const ctx = {};
  try {
    if (typeof navigator !== 'undefined') ctx.rede = navigator.onLine ? 'online' : 'offline';
    if (typeof document !== 'undefined') {
      ctx.visibilidade = document.hidden ? 'segundo plano' : 'primeiro plano';
      ctx.modo = document.documentElement.classList.contains('gb-phone')
        ? 'celular' : 'tablet';
    }
    if (typeof window !== 'undefined') {
      ctx.tela = `${window.innerWidth}x${window.innerHeight}`;
    }
  } catch (err) { /* contexto é bônus, nunca quebra o registro */ }
  if (lightContextProvider) {
    try {
      const extra = lightContextProvider();
      if (extra && typeof extra === 'object') {
        for (const [k, v] of Object.entries(extra)) {
          if (v === undefined || v === null || v === '') continue;
          ctx[k] = SECRET_KEY.test(k) ? '[oculto]'
            : truncate(redactSecrets(String(v)), 200);
        }
      }
    } catch (err) { /* idem */ }
  }
  return ctx;
}

function readableMessage(message, detail) {
  const msg = String(message || '').trim();
  if (msg && msg !== '[object Object]') return msg;
  if (detail && typeof detail === 'object' && detail.message) {
    return String(detail.message);
  }
  if (detail && typeof detail === 'string' && detail.trim()) return detail.trim();
  return 'Erro sem mensagem legível';
}

function pushEntry(level, scope, message, detail = '') {
  const cleanMessage = readableMessage(message, detail);
  if (isKnownThirdPartyNoise(cleanMessage)) return null;
  const cleanLevel = level === 'error' || level === 'warn' ? level : 'info';
  const cleanScope = String(scope || 'APP').toUpperCase();
  const cleanMsg = truncate(redactSecrets(cleanMessage), 500);
  const detailText = serializeValue(detail);
  const fingerprint = errorFingerprint(cleanLevel, cleanScope, cleanMsg, detailText);
  const version = getCurrentVersionTag();
  const now = Date.now();

  // Dedupe entre sessões (antes era só na mesma sessão): o mesmo
  // defeito voltando amanhã soma na contagem e atualiza a última
  // vez, sem criar linha nova nem disparar envio de novo — salvo se
  // voltar em versão nova do aplicativo, que é mudança de verdade
  // (correção não pegou ou regressão) e avisa os ouvintes.
  const existing = memoryLogs.find((item) => item
    && (item.fingerprint === fingerprint
      || (!item.fingerprint
        && errorFingerprint(item.level, item.scope, item.message, item.detail) === fingerprint)));
  if (existing) {
    const versionChanged = Boolean(version && existing.version !== version);
    existing.fingerprint = fingerprint;
    existing.count = (Number(existing.count) || 1) + 1;
    existing.firstTs = Number(existing.firstTs) || Number(existing.ts) || now;
    existing.ts = now;
    existing.lastTs = now;
    if (existing.sessionId !== CURRENT_SESSION_ID) {
      existing.sessions = (Number(existing.sessions) || 1) + 1;
      existing.sessionId = CURRENT_SESSION_ID;
    }
    if (versionChanged) {
      existing.versionsSeen = Array.from(new Set([
        ...(Array.isArray(existing.versionsSeen) ? existing.versionsSeen : []),
        existing.version, version
      ].filter(Boolean))).slice(-8);
      existing.version = version;
      existing.context = captureLightContext();
    }
    saveToStorage();
    if (cleanLevel === 'error' && versionChanged) notifyNewError(existing);
    return existing;
  }

  const entry = {
    id: `${now}_${Math.random().toString(36).slice(2, 7)}`,
    ts: now,
    firstTs: now,
    lastTs: now,
    level: cleanLevel,
    scope: cleanScope,
    version,
    versionsSeen: version ? [version] : [],
    sessionId: CURRENT_SESSION_ID,
    sessions: 1,
    fingerprint,
    message: cleanMsg,
    detail: detailText,
    context: cleanLevel === 'info' ? undefined : captureLightContext(),
    count: 1
  };
  memoryLogs.push(entry);
  trimLogs();
  saveToStorage();
  if (cleanLevel === 'error') notifyNewError(entry);
  return entry;
}

// Teto sem inundar nem perder erro: aviso/info repetido não empurra
// erro para fora. Estourando o teto, sai primeiro o info mais
// antigo, depois o aviso mais antigo; erro só sai se só houver erro.
function trimLogs() {
  while (memoryLogs.length > MAX_LOGS) {
    let idx = memoryLogs.findIndex((i) => i && i.level === 'info');
    if (idx < 0) idx = memoryLogs.findIndex((i) => i && i.level === 'warn');
    if (idx < 0) idx = 0;
    memoryLogs.splice(idx, 1);
  }
}

function notifyNewError(entry) {
  for (const fn of newErrorListeners) {
    try { fn(entry); } catch (err) { /* ouvinte nunca quebra o registro */ }
  }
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

  // 2+. Verificações dos serviços, registradas por app.js via
  // registerDiagnosticProvider (lote A19). Sem provedor registrado, só a
  // verificação de inicialização roda — e nada é podado com base em
  // serviço não verificado (checkById fica sem a chave).
  for (const [name, provider] of diagnosticProviders) {
    try {
      const result = await provider();
      const list = Array.isArray(result) ? result : [result];
      for (const check of list) {
        if (check && typeof check === 'object' && check.id) checks.push(check);
      }
    } catch (err) {
      checks.push({
        id: name,
        label: name,
        ok: false,
        detail: err && err.message ? err.message : String(err)
      });
    }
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
  registerDiagnosticProvider,

  setContextProvider(fn) {
    contextProvider = typeof fn === 'function' ? fn : null;
  },

  setLightContextProvider(fn) {
    lightContextProvider = typeof fn === 'function' ? fn : null;
  },

  // Avisa quando entra erro com impressão digital nova, ou erro
  // conhecido volta em versão nova do aplicativo. Repetição do
  // mesmo erro na mesma versão não avisa (não inundar).
  onNewError(fn) {
    if (typeof fn === 'function') newErrorListeners.add(fn);
    return () => newErrorListeners.delete(fn);
  },

  // Erros e avisos agrupados por impressão digital, mais recentes
  // primeiro, para o documento de erros enviado ao Drive.
  getGroupedProblems() {
    return memoryLogs
      .filter((i) => i && (i.level === 'error' || i.level === 'warn'))
      .slice()
      .sort((a, b) => (Number(b.lastTs || b.ts) || 0) - (Number(a.lastTs || a.ts) || 0));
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
            lines.push(`${k}: ${SECRET_KEY.test(k) ? '[oculto]' : redactSecrets(String(v))}`);
          }
        }
      } catch (err) {
        lines.push(`Contexto: erro ao coletar (${err.message || err})`);
      }
    }

    if (lastDiagnosticResult) {
      lines.push(
        `Última verificação: ${lastDiagnosticResult.passedChecks}/${lastDiagnosticResult.totalChecks} módulos OK ` +
        `(${lastDiagnosticResult.removedCount} ${Number(lastDiagnosticResult.removedCount)===1?'erro':'erros'} resolvido(s) limpo(s))`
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
      const repeated = Number(item.count) > 1 ? ` (repetiu ${item.count}×)` : '';
      lines.push(`[${formatTime(item.ts)}] [${verTag}] [${item.level.toUpperCase()}] [${item.scope}] ${item.message}${repeated}`);
      if (item.firstTs && item.lastTs && item.lastTs > item.firstTs) {
        lines.push(`Primeira vez: ${formatTime(item.firstTs)} · última: ${formatTime(item.lastTs)}`
          + `${Number(item.sessions) > 1 ? ` · em ${item.sessions} aberturas` : ''}`);
      }
      if (item.context && Object.keys(item.context).length) {
        lines.push(`Contexto: ${Object.entries(item.context)
          .map(([k, v]) => `${k}=${v}`).join(' · ')}`);
      }
      if (item.detail) {
        lines.push(item.detail);
      }
      lines.push('');
    }

    return lines.join('\n').trim();
  },

  installGlobalHandlers() {
    // NÃO marcar __APP_MAIN_LOADED__ aqui: isto roda no início do
    // app.js, antes do bootstrap. Quem marca é o fim do bootstrap;
    // marcar cedo escondia o erro de inicialização da tela de boot
    // e fazia a verificação de saúde dizer OK sem ter carregado.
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

    // Recurso que não carrega (imagem, script, folha de estilo) não
    // passa pelo evento de erro comum: só na fase de captura, com o
    // alvo. Sem a parte depois do ? (pode levar chave).
    window.addEventListener('error', (ev) => {
      const t = ev && ev.target;
      if (!t || t === window || !t.tagName) return;
      const src = String(t.src || t.href || '').split('?')[0];
      if (!src) return;
      pushEntry('error', 'RECURSO',
        `${String(t.tagName).toLowerCase()} não carregou: ${src.split('/').pop()}`,
        { recurso: redactSecrets(src) });
    }, true);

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
          const msg = args.map((a) => (a instanceof Error ? a.message
            : (a && typeof a === 'object' && a.message ? String(a.message) : String(a)))).join(' ');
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
          const msg = args.map((a) => (a instanceof Error ? a.message
            : (a && typeof a === 'object' && a.message ? String(a.message) : String(a)))).join(' ');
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
