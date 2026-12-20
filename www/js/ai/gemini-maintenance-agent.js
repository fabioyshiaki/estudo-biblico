/**
 * Agente de Manutenção e Diagnóstico — ESTRITAMENTE SOMENTE LEITURA.
 *
 * Funções principais:
 * 1. Coletar contexto técnico completo da tela aberta quando o usuário relata um problema.
 * 2. Executar comandos estruturados (<<<MAINT_CMD>>>) ou instruções livres vindas de outra IA
 *    inspecionando arquivos do bundle www/, DOM, estilos CSS, estado, storage, logs, traduções
 *    e bases locais — sem alterar nenhum dado, preferência, arquivo ou navegação do usuário.
 * 3. Mascarar automaticamente a chave da API Gemini e quaisquer credenciais antes de entregar o texto.
 */

import { store } from '../core/store.js';
import { appLogger } from '../core/logger.js';
import {
  VALID_WORKSPACES,
  getActiveWorkspace,
  getWorkspaceState,
  getWorkspaceScroll
} from '../core/workspace-state.js';
import { formatAiBlueprintReport } from '../core/app-ai-blueprint.js';
import { buildAppContextSnapshot } from './gemini-app-bridge.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import { getGeminiConfig, hasGeminiApiKey, getDailyUsageSnapshot } from './gemini-config.js';
import { resolveGeminiRoute } from './gemini-router.js';
import { executeGeminiToolCall } from './gemini-tools-executor.js';
import {
  detectActiveScreenContext,
  getActiveTranslationSession,
  listSavedTranslations,
  extractTranslatableNodes,
  computeScreenContentKey
} from './gemini-screen-translator.js';

const READONLY_GEMINI_TOOLS = new Set([
  'buscar_passagem',
  'consultar_comentarios',
  'consultar_dicionario',
  'consultar_pessoas',
  'consultar_cronologia',
  'consultar_referencias_cruzadas',
  'executar_analise_estudio',
  'consultar_profecias_payne',
  'controlar_mapa',
  'abrir_foto_aerea',
  'pesquisar_web_aberta'
]);

const READONLY_MAP_ACTIONS = new Set([
  'localizar',
  'calcular_distancia',
  'locais_do_livro'
]);

const SENSITIVE_KEY_RE = /(api.?key|secret|token|password|passwd|auth|credential|private_?key|client_?secret|refresh)/i;
const SECRET_STORAGE_KEYS = new Set(['estudo_biblico_gcloud_cfg_v1', 'estudo_biblico_gemini_ai_v1']);
const GOOGLE_API_KEY_RE = /\bAIza[0-9A-Za-z\-_]{15,}\b/g;

// ============================================================================
// PROTEÇÃO DE DADOS SENSÍVEIS (MASCARAMENTO OBRIGATÓRIO)
// ============================================================================

export function redactSensitiveText(raw) {
  let text = String(raw || '');
  text = text.replace(GOOGLE_API_KEY_RE, '[CHAVE_API_OCULTADA]');
  text = text.replace(/("apiKey"\s*:\s*")([^"]+)(")/gi, '$1[OCULTADA]$3');
  text = text.replace(/(key=)([^&\s"']+)/gi, '$1[OCULTADA]');
  text = text.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[CHAVE_PRIVADA_OCULTADA]');
  text = text.replace(/("(?:private_key|client_secret|refresh_token)"\s*:\s*")([^"]+)(")/gi, '$1[OCULTADA]$3');
  return text;
}

function sanitizeForReport(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[profundidade máxima]';
  if (typeof value === 'string') return redactSensitiveText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 60).map((item) => sanitizeForReport(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    const entries = Object.entries(value).slice(0, 80);
    for (const [k, v] of entries) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = v ? '[OCULTADO]' : '';
      } else {
        out[k] = sanitizeForReport(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function formatClock(ts = Date.now()) {
  try {
    return new Date(ts).toLocaleString('pt-BR');
  } catch (err) {
    return String(ts);
  }
}

function truncateText(str, maxLen = 12000) {
  const s = redactSensitiveText(str);
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen)}\n... [truncado em ${maxLen} caracteres; total ${s.length}]`;
}

// ============================================================================
// COLETORES SOMENTE LEITURA (DOM, CSS, ARQUIVOS, ESTADO, STORAGE, LOGS)
// ============================================================================

function readElementMetrics(el) {
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  const cs = window.getComputedStyle(el);
  return {
    tag: el.tagName ? el.tagName.toLowerCase() : '',
    id: el.id || '',
    classes: typeof el.className === 'string' ? el.className.trim().slice(0, 140) : '',
    rect: {
      top: Math.round(rect.top),
      left: Math.round(rect.left),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      bottom: Math.round(rect.bottom),
      right: Math.round(rect.right)
    },
    scroll: {
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      scrollTop: Math.round(el.scrollTop || 0),
      scrollLeft: Math.round(el.scrollLeft || 0),
      hasHorizontalOverflow: el.scrollWidth > el.clientWidth + 2,
      hasVerticalOverflow: el.scrollHeight > el.clientHeight + 2
    },
    styles: {
      display: cs.display,
      position: cs.position,
      zIndex: cs.zIndex,
      visibility: cs.visibility,
      opacity: cs.opacity,
      overflowX: cs.overflowX,
      overflowY: cs.overflowY,
      height: cs.height,
      maxHeight: cs.maxHeight,
      paddingTop: cs.paddingTop,
      paddingBottom: cs.paddingBottom,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      fontSize: cs.fontSize
    }
  };
}

export function inspectActiveScreenLayout(workspaceHint = '') {
  const ctx = detectActiveScreenContext(workspaceHint);
  const rootHtml = document.documentElement;
  const topbar = document.getElementById('topbar');
  const modalRoot = document.getElementById('modal-root');

  const dockedOverlays = Array.from(document.querySelectorAll('.ws-docked-overlay'))
    .filter((el) => el.id !== 'ai-quick-overlay')
    .map((el) => ({
      id: el.id || '',
      classes: String(el.className || '').trim(),
      visible: window.getComputedStyle(el).display !== 'none',
      rect: readElementMetrics(el)?.rect || null
    }));

  const clippedOrOverflowing = [];
  if (ctx && ctx.rootEl && ctx.rootEl.isConnected) {
    const vw = window.innerWidth || 0;
    const candidates = ctx.rootEl.querySelectorAll('header, section, article, div, button, nav');
    for (let i = 0; i < candidates.length && clippedOrOverflowing.length < 10; i++) {
      const el = candidates[i];
      if (el.closest('#ai-quick-overlay, .ai-tr-floatbar')) continue;
      const cs = window.getComputedStyle(el);
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const overflowsRight = r.right > vw + 4 && cs.overflowX === 'visible';
      const clippedZeroH = el.scrollHeight > 24 && r.height < 4;
      if (overflowsRight || clippedZeroH) {
        clippedOrOverflowing.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || '',
          classes: String(el.className || '').trim().slice(0, 90),
          reason: clippedZeroH ? 'altura_colapsada' : 'excede_largura_viewport',
          rect: { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), right: Math.round(r.right) }
        });
      }
    }
  }

  let translatableCount = 0;
  let contentKey = '';
  if (ctx && ctx.rootEl && ctx.rootEl.isConnected) {
    try {
      const nodes = extractTranslatableNodes(ctx.rootEl);
      translatableCount = nodes.length;
      if (nodes.length) contentKey = computeScreenContentKey(ctx, nodes);
    } catch (err) { /* noop */ }
  }

  return {
    viewport: {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
      theme: rootHtml ? rootHtml.getAttribute('data-theme') : '',
      cssAppTopbarH: rootHtml ? window.getComputedStyle(rootHtml).getPropertyValue('--app-topbar-h').trim() : ''
    },
    topbar: readElementMetrics(topbar),
    modalRoot: modalRoot ? {
      classes: String(modalRoot.className || '').trim(),
      ariaHidden: modalRoot.getAttribute('aria-hidden'),
      childCount: modalRoot.childElementCount
    } : null,
    dockedOverlays,
    detectedScreen: ctx ? {
      screenId: ctx.screenId,
      subId: ctx.subId,
      screenLabel: ctx.screenLabel,
      subLabel: ctx.subLabel,
      title: ctx.title,
      isModal: ctx.isModal,
      modulePath: ctx.modulePath || '',
      book: ctx.book || 0,
      chapter: ctx.chapter || 0,
      verse: ctx.verse || 0,
      entryWord: ctx.entryWord || '',
      translatableNodesCount: translatableCount,
      contentKey
    } : null,
    rootElementMetrics: ctx && ctx.rootEl ? readElementMetrics(ctx.rootEl) : null,
    potentialLayoutIssues: clippedOrOverflowing
  };
}

export function inspectDomSelector(selector, { limit = 10, includeHtml = false } = {}) {
  const cleanSel = String(selector || '').trim();
  if (!cleanSel) return { erro: 'Seletor CSS vazio.' };
  const safeLimit = Math.max(1, Math.min(25, Number(limit) || 10));

  let matched;
  try {
    matched = document.querySelectorAll(cleanSel);
  } catch (err) {
    return { erro: `Seletor CSS inválido: ${cleanSel}` };
  }

  const items = [];
  for (let i = 0; i < matched.length && items.length < safeLimit; i++) {
    const el = matched[i];
    if (el.closest && el.closest('#ai-quick-overlay')) continue;
    const metrics = readElementMetrics(el);
    const textPreview = redactSensitiveText((el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 260);
    items.push({
      index: i,
      ...metrics,
      textPreview,
      ...(includeHtml ? { outerHtmlPreview: redactSensitiveText(el.outerHTML || '').slice(0, 900) } : {})
    });
  }

  return {
    selector: cleanSel,
    totalMatches: matched.length,
    returned: items.length,
    elements: items
  };
}

export function inspectCssRules(pattern = '', { limit = 25 } = {}) {
  const cleanPat = String(pattern || '').trim().toLowerCase();
  if (!cleanPat) return { erro: 'Informe um trecho de seletor ou propriedade CSS para buscar.' };
  const safeLimit = Math.max(1, Math.min(60, Number(limit) || 25));

  const hits = [];
  const sheets = Array.from(document.styleSheets || []);

  const walkRules = (ruleList, sheetLabel) => {
    if (!ruleList || hits.length >= safeLimit) return;
    for (let i = 0; i < ruleList.length && hits.length < safeLimit; i++) {
      const rule = ruleList[i];
      if (!rule) continue;
      if (rule.cssRules && rule.cssRules.length) {
        walkRules(rule.cssRules, `${sheetLabel} (${rule.conditionText || '@rule'})`);
        continue;
      }
      const sel = String(rule.selectorText || '');
      const txt = String(rule.cssText || '');
      if (sel.toLowerCase().includes(cleanPat) || txt.toLowerCase().includes(cleanPat)) {
        hits.push({
          sheet: sheetLabel,
          selector: sel.slice(0, 220),
          cssText: txt.slice(0, 500)
        });
      }
    }
  };

  for (const sheet of sheets) {
    if (hits.length >= safeLimit) break;
    const rawHref = sheet.href || (sheet.ownerNode && sheet.ownerNode.id ? `#${sheet.ownerNode.id}` : 'inline-style');
    const shortHref = rawHref.replace(window.location.origin, '');
    try {
      const rules = sheet.cssRules || sheet.rules;
      walkRules(rules, shortHref);
    } catch (err) {
      // Ignora folhas cross-origin bloqueadas por CORS (ex.: CDN Leaflet)
    }
  }

  return {
    pattern: cleanPat,
    matchesCount: hits.length,
    rules: hits
  };
}

export async function readAppBundleFile(filePath, { startLine = 1, endLine = 160, search = '', maxChars = 8500 } = {}) {
  let clean = String(filePath || '').trim().replace(/^\/+/, '');
  if (!clean) return { erro: 'Informe o caminho do arquivo dentro de www/ (ex.: js/core/app.js ou css/editorial-theme.css).' };

  // Aceita tanto "www/js/..." quanto "js/..."
  clean = clean.replace(/^www\//i, '');
  if (clean.includes('..') || /^https?:/i.test(clean)) {
    return { erro: `Caminho não permitido fora do bundle local: ${filePath}` };
  }
  if (!/\.(js|css|html|json|txt)$/i.test(clean)) {
    return { erro: `Extensão não suportada para leitura textual: ${clean}` };
  }

  const targetUrl = new URL(`/${clean}`, window.location.origin).href;
  let res;
  try {
    res = await fetch(targetUrl, { cache: 'no-store' });
  } catch (err) {
    return { erro: `Falha ao ler ${clean}: ${(err && err.message) || 'erro de rede'}` };
  }

  if (!res.ok) {
    return { erro: `Arquivo não encontrado em /${clean} (HTTP ${res.status}).` };
  }

  const fullText = await res.text();
  const lines = fullText.split(/\r?\n/);
  const totalLines = lines.length;

  const cleanSearch = String(search || '').trim().toLowerCase();
  if (cleanSearch) {
    const matchedLines = [];
    for (let i = 0; i < lines.length && matchedLines.length < 40; i++) {
      if (lines[i].toLowerCase().includes(cleanSearch)) {
        const from = Math.max(0, i - 1);
        const to = Math.min(lines.length - 1, i + 1);
        const snippet = [];
        for (let k = from; k <= to; k++) {
          snippet.push(`${k + 1}: ${redactSensitiveText(lines[k])}`);
        }
        matchedLines.push(snippet.join('\n'));
      }
    }
    return {
      path: `www/${clean}`,
      totalLines,
      search: cleanSearch,
      matchesCount: matchedLines.length,
      excerpts: truncateText(matchedLines.join('\n---\n'), maxChars)
    };
  }

  const sLine = Math.max(1, Math.min(totalLines, Number(startLine) || 1));
  const eLine = Math.max(sLine, Math.min(totalLines, Number(endLine) || (sLine + 140)));
  const numbered = [];
  for (let i = sLine - 1; i < eLine; i++) {
    numbered.push(`${i + 1}: ${redactSensitiveText(lines[i])}`);
  }

  return {
    path: `www/${clean}`,
    totalLines,
    range: `${sLine}-${eLine}`,
    content: truncateText(numbered.join('\n'), maxChars)
  };
}

export function inspectAppStateSnapshot() {
  const st = store.getState();
  const prefs = store.getPrefs();
  const buildInfo = appLogger.getBuildInfo();
  const activeWs = getActiveWorkspace();
  const activeBible = store.getActiveBible();
  const activeCmt = store.getActiveCommentary();
  const activeDict = store.getActiveDictionary();
  const trSess = getActiveTranslationSession();
  const aiCfg = getGeminiConfig();

  const workspaceMem = {};
  for (const ws of VALID_WORKSPACES) {
    workspaceMem[ws] = sanitizeForReport(getWorkspaceState(ws));
  }

  return {
    buildInfo,
    activeWorkspace: activeWs,
    readerMode: store.getActiveMode(),
    location: { book: st.book, chapter: st.chapter, verse: st.verse },
    hasStoragePermission: st.hasStoragePermission,
    counts: {
      sources: (st.sources || []).length,
      bibles: store.getBibles().length,
      commentaries: store.getCommentaries().length,
      dictionaries: store.getDictionaries().length
    },
    activeModules: {
      bible: activeBible ? { abbr: activeBible.abbr, title: activeBible.title, fileName: activeBible.fileName, language: activeBible.language, hasStrongs: Boolean(activeBible.hasStrongs) } : null,
      commentary: activeCmt ? { abbr: activeCmt.abbr, title: activeCmt.title, fileName: activeCmt.fileName } : null,
      dictionary: activeDict ? { abbr: activeDict.abbr, title: activeDict.title, fileName: activeDict.fileName, isInternal: Boolean(activeDict.isInternalDictionary) } : null
    },
    prefs: sanitizeForReport(prefs),
    scrolls: {
      bible: getWorkspaceScroll('bible'),
      commentary: getWorkspaceScroll('commentary'),
      dictionary: getWorkspaceScroll('dictionary')
    },
    workspaceMemory: workspaceMem,
    aiConfig: {
      hasApiKey: hasGeminiApiKey(),
      routingMode: aiCfg.routingMode,
      fallbackCascade: aiCfg.fallbackCascade,
      studyMode: aiCfg.studyMode,
      freeTierOnly: aiCfg.freeTierOnly,
      dailyUsage: getDailyUsageSnapshot()
    },
    activeTranslationSession: trSess ? {
      key: trSess.key,
      title: trSess.title,
      screenId: trSess.screenId,
      mode: trSess.mode,
      isSaved: trSess.isSaved,
      sourceLang: trSess.sourceLang,
      modelId: trSess.modelId,
      entriesCount: Array.isArray(trSess.entries) ? trSess.entries.length : 0
    } : null,
    appContextSummary: buildAppContextSnapshot()
  };
}

export function inspectLogsReadOnly({ level = 'all', version = 'all', maxItems = 25 } = {}) {
  const safeMax = Math.max(1, Math.min(80, Number(maxItems) || 25));
  const stats = appLogger.getStats();
  const entries = appLogger.getLogs({ level, version }).slice(0, safeMax).map((it) => ({
    time: formatClock(it.ts),
    version: it.version || 'v. anterior',
    level: it.level,
    scope: it.scope,
    message: redactSensitiveText(it.message),
    detail: it.detail ? redactSensitiveText(it.detail).slice(0, 600) : ''
  }));
  return {
    stats,
    lastDiagnostic: appLogger.getLastDiagnosticResult(),
    returned: entries.length,
    entries
  };
}

export function inspectLocalStorageReadOnly({ key = '' } = {}) {
  try {
    if (key) {
      if (SECRET_STORAGE_KEYS.has(key)) return { key, exists: true, value: '[OCULTADO: chave de segredo não é inspecionada]' };
      const raw = window.localStorage.getItem(key);
      if (raw === null) return { key, exists: false };
      try {
        return { key, exists: true, sizeBytes: raw.length, value: sanitizeForReport(JSON.parse(raw)) };
      } catch (err) {
        return { key, exists: true, sizeBytes: raw.length, value: truncateText(redactSensitiveText(raw), 3000) };
      }
    }

    const keys = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      const v = window.localStorage.getItem(k) || '';
      keys.push({ key: k, sizeBytes: v.length });
    }
    keys.sort((a, b) => b.sizeBytes - a.sizeBytes);
    return { totalKeys: keys.length, keys };
  } catch (err) {
    return { erro: 'localStorage indisponível.' };
  }
}

export async function inspectTranslationsReadOnly({ includeSegments = false, maxItems = 25 } = {}) {
  const list = await listSavedTranslations();
  const safeMax = Math.max(1, Math.min(60, Number(maxItems) || 25));
  return {
    totalSaved: list.length,
    items: list.slice(0, safeMax).map((item) => ({
      key: item.key,
      title: item.title,
      screenId: item.screenId,
      modulePath: item.modulePath || '',
      book: item.book || 0,
      chapter: item.chapter || 0,
      verse: item.verse || 0,
      entryWord: item.entryWord || '',
      sourceLang: item.sourceLang,
      modelId: item.modelId || '',
      savedAt: formatClock(item.savedAt),
      segmentsCount: Array.isArray(item.segments) ? item.segments.length : 0,
      ...(includeSegments ? { sampleSegments: (item.segments || []).slice(0, 6) } : {})
    }))
  };
}

/**
 * Verificação de integridade 100% SOMENTE LEITURA (não limpa nem altera logs).
 */
export async function runReadOnlyHealthChecks() {
  const checks = [];

  try {
    const loadedMain = Boolean(window.__APP_MAIN_LOADED__);
    checks.push({ id: 'boot', ok: loadedMain, detail: `pathname=${window.location.pathname || '/'} loaded=${loadedMain}` });
  } catch (err) {
    checks.push({ id: 'boot', ok: false, detail: String(err) });
  }

  const probeImport = async (id, path, fnCheck) => {
    try {
      const mod = await import(path);
      const info = typeof fnCheck === 'function' ? await fnCheck(mod) : 'OK';
      checks.push({ id, ok: true, detail: info });
    } catch (err) {
      checks.push({ id, ok: false, detail: (err && err.message) || String(err) });
    }
  };

  await Promise.all([
    probeImport('aerial_photos', '../formats/aerial-photos-service.js', (m) => {
      const st = m.getAerialPhotosStats();
      return `loaded=${st.loaded} plates=${st.totalPlates}`;
    }),
    probeImport('offline_cache', '../formats/offline-cache.js', async (m) => {
      const st = await m.getOfflineCacheStats();
      return `supported=${st.supported} count=${st.count} size=${st.formattedTotal}`;
    }),
    probeImport('geo_and_places', '../formats/map-gazetteer.js', (m) => {
      const st = m.getBiblePlacesStats();
      return `loaded=${st.loaded} places=${st.totalPlaces}`;
    }),
    probeImport('people_service', '../formats/people-service.js', (m) => {
      const st = m.getPeopleDatasetInfo();
      return `source=${st.source} count=${st.count} groups=${st.groupCount || 0}`;
    }),
    probeImport('events_service', '../formats/events-service.js', (m) => {
      const st = m.getEventsDatasetInfo();
      return `loaded=${st.loaded} count=${st.count}`;
    }),
    probeImport('xref_service', '../formats/xref-service.js', (m) => {
      const st = m.getXrefDatasetInfo();
      return `loaded=${st.loaded} links=${st.totalLinks}`;
    }),
    probeImport('translations_db', './gemini-screen-translator.js', async (m) => {
      const all = await m.listSavedTranslations();
      return `savedTranslations=${all.length}`;
    })
  ]);

  return {
    checkedAt: formatClock(),
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    checks
  };
}

async function runReadOnlyGeminiDataTool(name, args = {}) {
  const toolName = String(name || '').trim();
  if (!READONLY_GEMINI_TOOLS.has(toolName)) {
    return { erro: `Ferramenta "${toolName}" bloqueada no modo de Manutenção (somente leitura).` };
  }
  const safeArgs = args && typeof args === 'object' ? { ...args } : {};
  if (toolName === 'controlar_mapa' && !READONLY_MAP_ACTIONS.has(String(safeArgs.acao || 'localizar'))) {
    return { erro: `Ação "${safeArgs.acao}" de controlar_mapa bloqueada (altera a tela). Use localizar, calcular_distancia ou locais_do_livro.` };
  }
  if (toolName === 'abrir_foto_aerea') {
    safeArgs.abrir_na_tela = false;
    safeArgs.enviar_para_analise = false;
  }

  const res = await executeGeminiToolCall({ name: toolName, args: safeArgs }, {});
  return sanitizeForReport(res && res.summaryPayload ? res.summaryPayload : res);
}

// ============================================================================
// EXECUTOR DETERMINÍSTICO DE AÇÕES SOMENTE LEITURA
// ============================================================================

async function executeSingleMaintenanceAction(action, workspaceHint = '') {
  if (!action || typeof action !== 'object') {
    return { erro: 'Ação inválida.' };
  }
  const type = String(action.type || '').trim().toLowerCase();

  switch (type) {
    case 'read_file':
      return readAppBundleFile(action.path, {
        startLine: action.startLine,
        endLine: action.endLine,
        search: action.search,
        maxChars: action.maxChars || 8000
      });
    case 'inspect_dom':
      return inspectDomSelector(action.selector, {
        limit: action.limit || 10,
        includeHtml: Boolean(action.includeHtml)
      });
    case 'inspect_css':
      return inspectCssRules(action.pattern, { limit: action.limit || 25 });
    case 'inspect_screen':
      return inspectActiveScreenLayout(workspaceHint);
    case 'inspect_state':
      return inspectAppStateSnapshot();
    case 'inspect_logs':
      return inspectLogsReadOnly({
        level: action.level || 'all',
        version: action.version || 'all',
        maxItems: action.maxItems || 25
      });
    case 'inspect_storage':
      return inspectLocalStorageReadOnly({ key: action.key || '' });
    case 'inspect_translations':
      return inspectTranslationsReadOnly({
        includeSegments: Boolean(action.includeSegments),
        maxItems: action.maxItems || 25
      });
    case 'get_blueprint':
      return {
        section: action.section || 'all',
        blueprint: formatAiBlueprintReport({ section: action.section || 'all' })
      };
    case 'health_check':
      return runReadOnlyHealthChecks();
    case 'query_tool':
      return runReadOnlyGeminiDataTool(action.name, action.args || {});
    default:
      return { erro: `Tipo de ação desconhecido ou não permitido: "${type}".` };
  }
}

// ============================================================================
// PARTE 1 — RELATAR PROBLEMA DO USUÁRIO -> PACOTE COMPLETO PARA OUTRA IA
// ============================================================================

async function runGeminiCascadeSimple({ systemInstruction, contents, functionDeclarations = [], signal, thinkingLevel = 'LOW' }) {
  const cfg = getGeminiConfig();
  const excluded = [];
  let lastErr = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const route = resolveGeminiRoute({
      userText: 'diagnostico tecnico manutencao',
      forceTier: functionDeclarations.length ? 'balanced' : 'fast',
      excludedModels: excluded
    });
    if (!route || !route.modelId) break;

    try {
      return await callGeminiGenerateContent({
        modelId: route.modelId,
        systemInstruction,
        contents,
        functionDeclarations,
        thinkingLevel,
        maxOutputTokens: 4096,
        signal
      });
    } catch (err) {
      lastErr = err;
      if (err && err.code === 'ABORTED') throw err;
      if (err && err.status === 429 && cfg.fallbackCascade) {
        excluded.push(route.modelId);
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('Falha ao consultar o Gemini.');
}

export async function buildUserProblemReport({
  problemDescription = '',
  workspaceHint = '',
  includeBlueprint = false,
  includeAiTriage = true,
  signal = null,
  onProgress = null
} = {}) {
  const desc = String(problemDescription || '').trim();
  if (typeof onProgress === 'function') onProgress('Coletando layout da tela, estado do app e logs...');

  const screenLayout = inspectActiveScreenLayout(workspaceHint);
  const appState = inspectAppStateSnapshot();
  const logsSnap = inspectLogsReadOnly({ level: 'all', maxItems: 18 });
  const trSnap = await inspectTranslationsReadOnly({ maxItems: 10 });
  const buildInfo = appState.buildInfo || {};

  let aiTriageText = '';
  let aiModelUsed = '';

  if (includeAiTriage && hasGeminiApiKey() && desc) {
    if (typeof onProgress === 'function') onProgress('Analisando sintomas com a IA local (somente leitura)...');
    try {
      const triagePrompt = [
        `Relato do usuário na tela "${(screenLayout.detectedScreen && screenLayout.detectedScreen.title) || 'Desconhecida'}":`,
        `"${desc}"`,
        '',
        'Dados coletados automaticamente:',
        JSON.stringify({
          viewport: screenLayout.viewport,
          detectedScreen: screenLayout.detectedScreen,
          rootElementMetrics: screenLayout.rootElementMetrics,
          potentialLayoutIssues: screenLayout.potentialLayoutIssues,
          dockedOverlays: screenLayout.dockedOverlays,
          activeModules: appState.activeModules,
          recentErrors: logsSnap.entries.filter((e) => e.level === 'error').slice(0, 6)
        }, null, 2)
      ].join('\n');

      const res = await runGeminiCascadeSimple({
        systemInstruction: [
          'Você é um engenheiro de diagnóstico em modo SOMENTE LEITURA do aplicativo Estudo Bíblico Digital.',
          'Receba o relato do usuário e os dados reais coletados da tela e gere uma triagem curta em Português do Brasil com:',
          '1. O que os dados reais mostram (sem inventar).',
          '2. Hipóteses técnicas mais prováveis e quais arquivos de www/ são os principais suspeitos.',
          '3. Se faltar algum dado, liste quais comandos de inspeção seriam úteis na próxima etapa.',
          'Seja direto, técnico e objetivo (máximo 14 linhas).'
        ].join('\n'),
        contents: [{ role: 'user', parts: [{ text: triagePrompt }] }],
        thinkingLevel: 'LOW',
        signal
      });
      aiTriageText = redactSensitiveText((res && res.text) || '');
      aiModelUsed = (res && res.modelId) || '';
    } catch (err) {
      if (err && err.code === 'ABORTED') throw err;
      aiTriageText = `(Triagem automática da IA não executada: ${(err && err.message) || 'indisponível'})`;
    }
  }

  const lines = [
    '============================================================',
    'RELATÓRIO DE MANUTENÇÃO — ESTUDO BÍBLICO DIGITAL (SOMENTE LEITURA)',
    '============================================================',
    `Data/Hora: ${formatClock()}`,
    `Versão: v${buildInfo.version || 'local'}${buildInfo.buildDate ? ` (${buildInfo.buildDate})` : ''}${buildInfo.commitSha ? ` • #${buildInfo.commitSha}` : ''}`,
    `Plataforma: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'desconhecida'}`,
    '',
    '--- 1. RELATO DO USUÁRIO ---',
    desc || '(Sem descrição adicional — diagnóstico geral da tela aberta)',
    ''
  ];

  if (aiTriageText) {
    lines.push(`--- 2. TRIAGEM PRELIMINAR DA IA LOCAL${aiModelUsed ? ` (${aiModelUsed})` : ''} ---`);
    lines.push(aiTriageText);
    lines.push('');
  }

  lines.push('--- 3. TELA ATIVA, VIEWPORT E LAYOUT ---');
  lines.push(JSON.stringify(screenLayout, null, 2));
  lines.push('');

  lines.push('--- 4. ESTADO DO APLICATIVO E MÓDULOS ---');
  lines.push(JSON.stringify(appState, null, 2));
  lines.push('');

  lines.push(`--- 5. TRADUÇÕES SALVAS (${trSnap.totalSaved}) ---`);
  lines.push(JSON.stringify(trSnap, null, 2));
  lines.push('');

  lines.push(`--- 6. LOGS RECENTES (total: ${logsSnap.stats.total} | erros: ${logsSnap.stats.errors} | avisos: ${logsSnap.stats.warns}) ---`);
  lines.push(JSON.stringify(logsSnap.entries, null, 2));

  if (includeBlueprint) {
    lines.push('');
    lines.push(formatAiBlueprintReport({ section: 'all' }));
  }

  return {
    reportText: redactSensitiveText(lines.join('\n')),
    modelId: aiModelUsed,
    mode: 'user_problem'
  };
}

// ============================================================================
// PARTE 2 — RECEBER INSTRUÇÕES DE OUTRA IA -> EXECUTAR SOMENTE LEITURA
// ============================================================================

const MAINT_AI_TOOL_DECLARATIONS = Object.freeze([
  {
    name: 'maint_read_file',
    description: 'Lê linhas ou busca termos dentro de um arquivo do próprio bundle www/ (somente leitura).',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Caminho relativo dentro de www/ (ex.: "js/core/app.js", "css/editorial-theme.css", "index.html").' },
        startLine: { type: 'INTEGER', description: 'Linha inicial (padrão 1).' },
        endLine: { type: 'INTEGER', description: 'Linha final (padrão 140).' },
        search: { type: 'STRING', description: 'Opcional: filtra e retorna linhas que contêm este trecho.' }
      },
      required: ['path']
    }
  },
  {
    name: 'maint_inspect_dom',
    description: 'Inspeciona elementos reais do DOM atual via seletor CSS (retorna dimensões, scroll, overflow, estilos computados e texto). Somente leitura.',
    parameters: {
      type: 'OBJECT',
      properties: {
        selector: { type: 'STRING', description: 'Seletor CSS a inspecionar (ex.: ".pt-header", "#topbar", ".cmt-entry-card").' },
        limit: { type: 'INTEGER', description: 'Máximo de elementos (padrão 8).' },
        includeHtml: { type: 'BOOLEAN', description: 'Se true, inclui trecho do outerHTML.' }
      },
      required: ['selector']
    }
  },
  {
    name: 'maint_inspect_css',
    description: 'Procura regras CSS ativas em document.styleSheets que contenham o termo/seletor informado. Somente leitura.',
    parameters: {
      type: 'OBJECT',
      properties: {
        pattern: { type: 'STRING', description: 'Trecho de seletor ou propriedade CSS (ex.: "pt-header", "ws-docked-overlay").' },
        limit: { type: 'INTEGER', description: 'Máximo de regras (padrão 20).' }
      },
      required: ['pattern']
    }
  },
  {
    name: 'maint_inspect_runtime',
    description: 'Coleta estado em tempo real: tela/layout, store/workspaces, logs, localStorage, traduções salvas, health check ou blueprint técnico oculto. Somente leitura.',
    parameters: {
      type: 'OBJECT',
      properties: {
        target: {
          type: 'STRING',
          enum: ['screen', 'state', 'logs', 'storage', 'translations', 'blueprint', 'health_check'],
          description: 'Qual informação interna coletar.'
        },
        filter: { type: 'STRING', description: 'Opcional: nome da chave de storage, nível de log (all|error|warn) ou seção do blueprint.' }
      },
      required: ['target']
    }
  },
  {
    name: 'maint_query_app_data',
    description: 'Executa uma ferramenta de consulta SOMENTE LEITURA dos bancos locais do aplicativo (Bíblias, comentários, dicionários, pessoas, cronologia, xrefs, estúdio visual, profecias ou coordenadas).',
    parameters: {
      type: 'OBJECT',
      properties: {
        tool_name: {
          type: 'STRING',
          enum: [
            'buscar_passagem',
            'consultar_comentarios',
            'consultar_dicionario',
            'consultar_pessoas',
            'consultar_cronologia',
            'consultar_referencias_cruzadas',
            'executar_analise_estudio',
            'consultar_profecias_payne',
            'controlar_mapa',
            'abrir_foto_aerea'
          ],
          description: 'Nome da ferramenta de leitura.'
        },
        args_json: {
          type: 'STRING',
          description: 'String JSON válida com os argumentos da ferramenta.'
        }
      },
      required: ['tool_name', 'args_json']
    }
  }
]);

function extractStructuredMaintCommand(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  const blockMatch = raw.match(/<<<MAINT_CMD>>>\s*([\s\S]*?)\s*<<<\/MAINT_CMD>>>/i);
  const candidate = blockMatch ? blockMatch[1].trim() : (raw.startsWith('{') ? raw : '');
  if (!candidate) return null;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && Array.isArray(parsed.actions) && parsed.actions.length > 0) {
      return parsed;
    }
  } catch (err) {
    return null;
  }
  return null;
}

async function runOfflineHeuristicInspection(instructionText, workspaceHint = '') {
  const raw = String(instructionText || '');
  const low = raw.toLowerCase();
  const collected = [];

  // 1. Detecta caminhos de arquivo mencionados (ex.: js/core/app.js, css/editorial-theme.css, index.html)
  const fileMatches = raw.match(/(?:www\/)?(?:js\/[a-z0-9_/-]+\.js|css\/[a-z0-9_/-]+\.css|index\.html)/gi) || [];
  const uniqueFiles = Array.from(new Set(fileMatches)).slice(0, 4);
  for (const fp of uniqueFiles) {
    collected.push({
      action: `read_file(${fp})`,
      result: await readAppBundleFile(fp, { startLine: 1, endLine: 160 })
    });
  }

  if (/\b(blueprint|arquitetura|mapa\s+de\s+arquivos)\b/i.test(low)) {
    collected.push({
      action: 'get_blueprint',
      result: formatAiBlueprintReport({ section: 'all' })
    });
  }
  if (/\b(log|erro|falha|console)\b/i.test(low)) {
    collected.push({
      action: 'inspect_logs',
      result: inspectLogsReadOnly({ level: 'all', maxItems: 30 })
    });
  }
  if (/\b(storage|localstorage|chave|memoria|mem[óo]ria)\b/i.test(low)) {
    collected.push({
      action: 'inspect_storage',
      result: inspectLocalStorageReadOnly({})
    });
  }
  if (/\b(tradu[çc][ãa]o|traducoes|tradu[çc][õo]es|indexeddb)\b/i.test(low)) {
    collected.push({
      action: 'inspect_translations',
      result: await inspectTranslationsReadOnly({ includeSegments: false })
    });
  }
  if (/\b(health|integridade|sa[úu]de|verificar\s+m[óo]dulos)\b/i.test(low)) {
    collected.push({
      action: 'health_check',
      result: await runReadOnlyHealthChecks()
    });
  }

  // Sempre inclui tela atual e estado básico
  collected.push({
    action: 'inspect_screen',
    result: inspectActiveScreenLayout(workspaceHint)
  });
  collected.push({
    action: 'inspect_state',
    result: inspectAppStateSnapshot()
  });

  return collected;
}

export async function executeExternalAiInstruction({
  instructionText = '',
  workspaceHint = '',
  signal = null,
  onProgress = null
} = {}) {
  const cleanInstr = String(instructionText || '').trim();
  if (!cleanInstr) {
    throw new Error('Cole a instrução ou comando enviado pela outra IA antes de executar.');
  }

  const buildInfo = appLogger.getBuildInfo();

  // MODO A: Comando estruturado determinístico <<<MAINT_CMD>>> (execução direta, 0 gasto de API)
  const structured = extractStructuredMaintCommand(cleanInstr);
  if (structured) {
    const results = [];
    const total = structured.actions.length;

    for (let i = 0; i < total; i++) {
      if (signal && signal.aborted) {
        const abErr = new Error('Execução cancelada.');
        abErr.code = 'ABORTED';
        throw abErr;
      }
      const act = structured.actions[i];
      if (typeof onProgress === 'function') {
        onProgress(`Executando inspeção ${i + 1} de ${total} (${act.type || 'ação'})...`);
      }
      const out = await executeSingleMaintenanceAction(act, workspaceHint);
      results.push({
        step: i + 1,
        action: act,
        result: sanitizeForReport(out)
      });
    }

    const lines = [
      '============================================================',
      'RESPOSTA DE MANUTENÇÃO — COMANDO ESTRUTURADO (SOMENTE LEITURA)',
      '============================================================',
      `Data/Hora: ${formatClock()}`,
      `Versão: v${buildInfo.version || 'local'}${buildInfo.commitSha ? ` • #${buildInfo.commitSha}` : ''}`,
      structured.note ? `Nota do comando: ${redactSensitiveText(structured.note)}` : '',
      `Ações executadas: ${results.length}`,
      '',
      JSON.stringify(results, null, 2)
    ].filter(Boolean);

    return {
      reportText: redactSensitiveText(lines.join('\n')),
      modelId: 'Executor local determinístico',
      mode: 'structured_cmd'
    };
  }

  // MODO B: Instrução em texto livre vinda de outra IA
  if (!hasGeminiApiKey()) {
    if (typeof onProgress === 'function') onProgress('Sem chave da API: executando coleta local heurística...');
    const offlineResults = await runOfflineHeuristicInspection(cleanInstr, workspaceHint);
    const lines = [
      '============================================================',
      'RESPOSTA DE MANUTENÇÃO — COLETA OFFLINE (SOMENTE LEITURA)',
      '============================================================',
      `Data/Hora: ${formatClock()}`,
      `Versão: v${buildInfo.version || 'local'}`,
      'Nota: chave da API Gemini não configurada; coletados os dados locais detectados na instrução.',
      '',
      '--- INSTRUÇÃO RECEBIDA ---',
      redactSensitiveText(cleanInstr),
      '',
      '--- DADOS COLETADOS ---',
      JSON.stringify(offlineResults, null, 2)
    ];
    return {
      reportText: redactSensitiveText(lines.join('\n')),
      modelId: 'Coletor local offline',
      mode: 'offline_heuristic'
    };
  }

  // Loop controlado pela IA local com ferramentas 100% SOMENTE LEITURA (até 4 passos)
  if (typeof onProgress === 'function') onProgress('Interpretando instrução da outra IA (somente leitura)...');

  const initialScreen = inspectActiveScreenLayout(workspaceHint);
  const sysPrompt = [
    'Você é o Agente Interno de Manutenção (SOMENTE LEITURA) do aplicativo Estudo Bíblico Digital.',
    'Outra IA (ou engenheiro externo) enviou uma instrução pedindo informações técnicas reais deste aplicativo.',
    'REGRAS ESTRITAS:',
    '1. Use as ferramentas maint_* disponíveis para coletar EXATAMENTE o que foi pedido (ler arquivos de www/, inspecionar DOM, CSS, estado, logs, storage, traduções, blueprint ou consultar dados dos bancos locais).',
    '2. NUNCA invente conteúdo de arquivo, valores CSS ou erros. Relate apenas o que as ferramentas retornaram.',
    '3. NUNCA inclua chaves de API ou segredos na resposta.',
    '4. Ao terminar a coleta, entregue um relatório técnico limpo, estruturado e direto em Português do Brasil pronto para ser copiado e enviado de volta para a outra IA.',
    '',
    `Tela aberta agora: ${JSON.stringify(initialScreen.detectedScreen)}`
  ].join('\n');

  const contents = [
    { role: 'user', parts: [{ text: `Instrução da outra IA para investigar (somente leitura):\n\n${cleanInstr}` }] }
  ];

  const executedTrace = [];
  let finalAnswer = '';
  let usedModel = '';

  for (let step = 1; step <= 4; step++) {
    if (signal && signal.aborted) {
      const abErr = new Error('Consulta cancelada.');
      abErr.code = 'ABORTED';
      throw abErr;
    }

    const res = await runGeminiCascadeSimple({
      systemInstruction: sysPrompt,
      contents,
      functionDeclarations: MAINT_AI_TOOL_DECLARATIONS,
      thinkingLevel: 'LOW',
      signal
    });

    if (res && res.modelId) usedModel = res.modelId;
    if (res && res.rawContent) contents.push(res.rawContent);

    const calls = (res && Array.isArray(res.functionCalls)) ? res.functionCalls : [];
    if (!calls.length) {
      finalAnswer = (res && res.text) || '';
      break;
    }

    const responseParts = [];
    for (const fc of calls) {
      if (typeof onProgress === 'function') {
        onProgress(`Passo ${step}/4: executando ${fc.name} (somente leitura)...`);
      }

      let toolOutput;
      try {
        const a = fc.args || {};
        if (fc.name === 'maint_read_file') {
          toolOutput = await readAppBundleFile(a.path, {
            startLine: a.startLine,
            endLine: a.endLine,
            search: a.search,
            maxChars: 7000
          });
        } else if (fc.name === 'maint_inspect_dom') {
          toolOutput = inspectDomSelector(a.selector, { limit: a.limit || 8, includeHtml: Boolean(a.includeHtml) });
        } else if (fc.name === 'maint_inspect_css') {
          toolOutput = inspectCssRules(a.pattern, { limit: a.limit || 20 });
        } else if (fc.name === 'maint_inspect_runtime') {
          const t = String(a.target || 'screen');
          if (t === 'screen') toolOutput = inspectActiveScreenLayout(workspaceHint);
          else if (t === 'state') toolOutput = inspectAppStateSnapshot();
          else if (t === 'logs') toolOutput = inspectLogsReadOnly({ level: a.filter || 'all', maxItems: 25 });
          else if (t === 'storage') toolOutput = inspectLocalStorageReadOnly({ key: a.filter || '' });
          else if (t === 'translations') toolOutput = await inspectTranslationsReadOnly({ maxItems: 25 });
          else if (t === 'blueprint') toolOutput = { blueprint: formatAiBlueprintReport({ section: a.filter || 'all' }) };
          else if (t === 'health_check') toolOutput = await runReadOnlyHealthChecks();
          else toolOutput = { erro: `Alvo desconhecido: ${t}` };
        } else if (fc.name === 'maint_query_app_data') {
          let parsedArgs = {};
          try { parsedArgs = JSON.parse(String(a.args_json || '{}')); } catch (err) { parsedArgs = {}; }
          toolOutput = await runReadOnlyGeminiDataTool(a.tool_name, parsedArgs);
        } else {
          toolOutput = { erro: `Ferramenta desconhecida: ${fc.name}` };
        }
      } catch (err) {
        toolOutput = { erro: (err && err.message) || 'Erro na inspeção.' };
      }

      const safeOut = sanitizeForReport(toolOutput);
      const compactStr = JSON.stringify(safeOut);
      const boundedOut = compactStr.length > 9000
        ? { aviso: 'Saída truncada em 9000 chars', trecho: compactStr.slice(0, 8800) }
        : safeOut;

      executedTrace.push({
        step,
        tool: fc.name,
        args: sanitizeForReport(fc.args || {}),
        output: boundedOut
      });

      const fnResp = { name: fc.name, response: boundedOut };
      if (fc.id) fnResp.id = fc.id;
      responseParts.push({ functionResponse: fnResp });
    }

    contents.push({ role: 'user', parts: responseParts });

    if (step === 4 && !finalAnswer) {
      const synthRes = await runGeminiCascadeSimple({
        systemInstruction: sysPrompt,
        contents: [
          ...contents,
          { role: 'user', parts: [{ text: 'Consolide agora todos os dados coletados em um relatório técnico claro para enviar à outra IA.' }] }
        ],
        thinkingLevel: 'LOW',
        signal
      });
      if (synthRes && synthRes.modelId) usedModel = synthRes.modelId;
      finalAnswer = (synthRes && synthRes.text) || '';
    }
  }

  const lines = [
    '============================================================',
    'RESPOSTA DE MANUTENÇÃO — INSTRUÇÃO DE OUTRA IA (SOMENTE LEITURA)',
    '============================================================',
    `Data/Hora: ${formatClock()}`,
    `Versão: v${buildInfo.version || 'local'}${buildInfo.commitSha ? ` • #${buildInfo.commitSha}` : ''}`,
    `Motor: ${usedModel || 'Gemini'} | Inspeções executadas: ${executedTrace.length}`,
    '',
    '--- INSTRUÇÃO RECEBIDA ---',
    redactSensitiveText(cleanInstr),
    '',
    '--- RESULTADO CONSOLIDADO ---',
    redactSensitiveText(finalAnswer || '(Sem resumo textual; veja os dados brutos coletados abaixo.)'),
    ''
  ];

  if (executedTrace.length) {
    lines.push('--- EVIDÊNCIAS COLETADAS (SOMENTE LEITURA) ---');
    lines.push(JSON.stringify(executedTrace, null, 2));
  }

  return {
    reportText: redactSensitiveText(lines.join('\n')),
    modelId: usedModel,
    mode: 'ai_instruction'
  };
}

// FIM gemini-maintenance-agent.js
