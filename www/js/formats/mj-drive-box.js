/**
 * Caixa de entrada/saída aplicativo <-> MJ no Google Drive
 * (Fabio, 25/12/2026): tornar o Go Bible o mais inteligente
 * possível usando a MJ e as quatro IAs, sem mudar as IAs que já
 * existem dentro dele. O canal é a subpasta "caixa-mj" dentro de
 * "Módulos criados" no Drive dele:
 *
 * - o aplicativo envia (só quando muda): pedidos do Fabio feitos
 *   de dentro do aplicativo (pedidos-*.json), resumo agregado de
 *   uso (uso-*.json, com interruptor) e módulos novos aguardando
 *   auditoria prioritária (auditoria-*.json);
 * - a MJ deixa respostas (respostas-mj.json) e sugestões
 *   preparadas fora do aplicativo (sugestoes-mj.json), que o
 *   aplicativo lê e mostra como texto — nada vindo do Drive é
 *   executado, e nenhuma IA é gasta dentro do aplicativo por isto.
 *
 * A lista de módulos instalados continua onde já estava
 * (lista-modulos-*.json na raiz de Módulos criados, §4.73); esta
 * caixa integra com ela, não duplica.
 */

import { appLogger, redactSecrets } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
import { isPhoneMode } from '../core/phone-mode.js';

const STATE_KEY = 'go_bible_mj_box_state_v1';
const USAGE_KEY = 'go_bible_mj_box_usage_v1';
const USAGE_ENABLED_KEY = 'go_bible_mj_box_usage_enabled_v1';
const REQUESTS_KEY = 'go_bible_mj_box_requests_v1';
const INBOX_KEY = 'go_bible_mj_box_inbox_v1';
const AUDIT_KEY = 'go_bible_mj_box_audit_v1';
const MAX_REQUESTS = 50;
const MAX_INBOX_ITEMS = 30;

function loadJson(key, fallback) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (err) {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) { /* sem armazenamento: a próxima verificação tenta de novo */ }
}

export function mjBoxDeviceLabel() {
  return isPhoneMode() ? 'celular' : 'tablet';
}

export function mjBoxFingerprint(value) {
  const text = JSON.stringify(value || null);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${text.length}-${h1.toString(16)}-${h2.toString(16)}`;
}

/** Explicação em pt-BR do que o erro significa e o que já é feito. */
export function explainError(scope, message) {
  const text = `${scope || ''} ${message || ''}`.toLowerCase();
  if (/drive|oauth|token|401|403/.test(text)) {
    return 'Falha de conexão/autorização com o Google Drive. O aplicativo tenta de novo sozinho; se persistir, reconectar em Configurações → Fontes → Módulos do Drive resolve.';
  }
  if (/dns|rede|network|internet|timeout|timed out/.test(text)) {
    return 'Falha de rede passageira. O aplicativo guarda o pendente e retoma sozinho quando a internet voltar; nenhum dado é perdido.';
  }
  if (/sqlite|database|banco|sql/.test(text)) {
    return 'Erro ao ler um banco de dados local (módulo ou índice). O módulo original não é alterado; a MJ confere se é módulo com defeito ou leitura a corrigir.';
  }
  if (/modulo|módulo|mysword|ebapp/.test(text)) {
    return 'Erro ligado a um módulo. O aplicativo degrada só esse recurso e continua; a MJ audita o módulo indicado.';
  }
  if (/memoria|memória|heap|out of memory/.test(text)) {
    return 'Pressão de memória. O aplicativo solta caches regeneráveis sozinho; se repetir, a MJ investiga o que está pesando neste aparelho.';
  }
  return 'Erro registrado com contexto para a MJ investigar e corrigir em atualização do aplicativo.';
}

/**
 * Relatório de erros explicado e agrupado: mesmo erro repetido
 * vira um item com contagem, sem segredo e sem pilha crua gigante.
 */
export function buildErrorReport(logs, deviceLabel, version, generatedAt) {
  const groups = new Map();
  for (const entry of Array.isArray(logs) ? logs : []) {
    if (!entry || (entry.level !== 'error' && entry.level !== 'warn')) continue;
    const scope = redactSecrets(String(entry.scope || '')).slice(0, 80);
    const message = redactSecrets(String(entry.message || '')).slice(0, 300);
    if (!message) continue;
    const key = `${entry.level}|${scope}|${message}`;
    const at = Number(entry.at || entry.time || entry.timestamp) || 0;
    const existing = groups.get(key);
    if (existing) {
      existing.vezes += 1;
      if (at > existing.ultimaVez) existing.ultimaVez = at;
      if (at && (!existing.primeiraVez || at < existing.primeiraVez)) {
        existing.primeiraVez = at;
      }
    } else {
      groups.set(key, {
        nivel: entry.level === 'error' ? 'erro' : 'aviso',
        onde: scope,
        oQue: message,
        explicacao: explainError(scope, message),
        vezes: 1,
        primeiraVez: at,
        ultimaVez: at
      });
    }
  }
  const items = Array.from(groups.values())
    .sort((a, b) => (b.vezes - a.vezes) || (b.ultimaVez - a.ultimaVez))
    .slice(0, 80)
    .map((item) => ({
      ...item,
      primeiraVez: item.primeiraVez
        ? new Date(item.primeiraVez).toISOString() : '',
      ultimaVez: item.ultimaVez
        ? new Date(item.ultimaVez).toISOString() : ''
    }));
  return {
    aparelho: deviceLabel,
    versaoAplicativo: String(version || ''),
    geradoEm: generatedAt,
    totalErros: items.filter((i) => i.nivel === 'erro')
      .reduce((sum, i) => sum + i.vezes, 0),
    totalAvisos: items.filter((i) => i.nivel === 'aviso')
      .reduce((sum, i) => sum + i.vezes, 0),
    itens: items
  };
}

/* ---------------- uso agregado (aprendizado local leve) -------- */

export function isUsageLearningEnabled() {
  try {
    return window.localStorage.getItem(USAGE_ENABLED_KEY) !== '0';
  } catch (err) {
    return true;
  }
}

export function setUsageLearningEnabled(enabled) {
  try {
    window.localStorage.setItem(USAGE_ENABLED_KEY, enabled ? '1' : '0');
  } catch (err) { /* sem armazenamento */ }
  if (!enabled) saveJson(USAGE_KEY, { areas: {}, modulos: {} });
}

/** Conta abertura de área/módulo: só contagem, nenhum conteúdo. */
export function recordUsage(kind, name) {
  if (!isUsageLearningEnabled()) return;
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) return;
  const usage = loadJson(USAGE_KEY, { areas: {}, modulos: {} });
  const bucket = kind === 'modulo' ? 'modulos' : 'areas';
  usage[bucket] = usage[bucket] && typeof usage[bucket] === 'object'
    ? usage[bucket] : {};
  usage[bucket][clean] = (Number(usage[bucket][clean]) || 0) + 1;
  saveJson(USAGE_KEY, usage);
}

export function buildUsageSummary(usage, deviceLabel, generatedAt) {
  const top = (obj) => Object.entries(obj && typeof obj === 'object' ? obj : {})
    .map(([nome, aberturas]) => ({ nome, aberturas: Number(aberturas) || 0 }))
    .filter((i) => i.aberturas > 0)
    .sort((a, b) => b.aberturas - a.aberturas)
    .slice(0, 40);
  return {
    aparelho: deviceLabel,
    geradoEm: generatedAt,
    observacao: 'Contagem agregada de aberturas, sem conteúdo, sem passagem, sem nota e sem dado pessoal. Interruptor em Configurações → Fontes → Caixa da MJ.',
    areasMaisUsadas: top(usage && usage.areas),
    modulosMaisUsados: top(usage && usage.modulos)
  };
}

let usageHooksInstalled = false;
export function installUsageLearningHooks() {
  if (usageHooksInstalled) return;
  usageHooksInstalled = true;
  eventBus.on(EVENTS.MODE_CHANGED, (mode) => recordUsage('area', mode));
  eventBus.on(EVENTS.MODULE_CHANGED, (payload) => {
    const name = payload && (payload.title || payload.name || payload.abbr);
    if (name) recordUsage('modulo', name);
  });
  eventBus.on(EVENTS.DICT_CHANGED, (payload) => {
    const name = payload && (payload.title || payload.name || payload.abbr);
    if (name) recordUsage('modulo', name);
  });
  eventBus.on(EVENTS.COMMENTARY_CHANGED, (payload) => {
    const name = payload && (payload.title || payload.name || payload.abbr);
    if (name) recordUsage('modulo', name);
  });
}

/* ---------------- pedidos do Fabio de dentro do app ------------ */

export function listMjRequests() {
  const list = loadJson(REQUESTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

/** Guarda o pedido localmente; sobe ao Drive na próxima caixa. */
export function addMjRequest(text, context) {
  const clean = redactSecrets(String(text || '')).trim().slice(0, 2000);
  if (!clean) return null;
  const request = {
    id: `pedido-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    aparelho: mjBoxDeviceLabel(),
    criadoEm: new Date().toISOString(),
    pedido: clean,
    contexto: redactSecrets(String(context || '')).slice(0, 300),
    estado: 'aguardando-envio'
  };
  const list = [request, ...listMjRequests()].slice(0, MAX_REQUESTS);
  saveJson(REQUESTS_KEY, list);
  return request;
}

/* -------- respostas/sugestões da MJ (texto, nunca código) ------ */

export function sanitizeInboxItems(parsed) {
  const raw = parsed && Array.isArray(parsed.itens) ? parsed.itens
    : Array.isArray(parsed) ? parsed : [];
  return raw.slice(0, MAX_INBOX_ITEMS).map((item) => ({
    titulo: String((item && item.titulo) || '').slice(0, 160),
    texto: String((item && item.texto) || '').slice(0, 2000),
    data: String((item && item.data) || '').slice(0, 40),
    pedidoId: String((item && item.pedidoId) || '').slice(0, 80)
  })).filter((item) => item.titulo || item.texto);
}

export function cachedMjInbox() {
  const inbox = loadJson(INBOX_KEY, {});
  return {
    respostas: sanitizeInboxItems(inbox.respostas),
    sugestoes: sanitizeInboxItems(inbox.sugestoes),
    lidoEm: Number(inbox.lidoEm) || 0
  };
}

/* -------- módulos novos para auditoria prioritária ------------- */

/** Registra módulos que entraram desde a última lista (§4.73). */
export function queueModulesForPriorityAudit(moduleNames) {
  const names = (Array.isArray(moduleNames) ? moduleNames : [])
    .map((n) => String(n || '').trim()).filter(Boolean).slice(0, 200);
  if (!names.length) return;
  const current = loadJson(AUDIT_KEY, { modulos: [] });
  const merged = Array.from(new Set([
    ...(Array.isArray(current.modulos) ? current.modulos : []), ...names
  ])).slice(0, 200);
  saveJson(AUDIT_KEY, { modulos: merged });
}

/* ---------------- sincronização da caixa ----------------------- */

function drivePlugin() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (!cap || !cap.Plugins || !cap.Plugins.GoogleDriveBackup) return null;
  return cap.Plugins.GoogleDriveBackup;
}

async function uploadIfChanged(plugin, state, key, fileName, payload) {
  const fingerprint = mjBoxFingerprint(payload);
  if (state[key] && state[key].fingerprint === fingerprint
      && !state[key].pending) {
    return { sent: false, pending: false };
  }
  if (typeof plugin.uploadMjBoxJson !== 'function') {
    state[key] = { fingerprint, pending: true, sentAt: 0 };
    return { sent: false, pending: true };
  }
  try {
    const res = await plugin.uploadMjBoxJson({
      fileName,
      json: JSON.stringify(payload, null, 1)
    });
    if (res && res.ok === true) {
      state[key] = { fingerprint, pending: false, sentAt: Date.now() };
      return { sent: true, pending: false };
    }
    state[key] = {
      fingerprint, pending: true,
      sentAt: state[key] ? Number(state[key].sentAt) || 0 : 0
    };
    return { sent: false, pending: true };
  } catch (err) {
    state[key] = {
      fingerprint, pending: true,
      sentAt: state[key] ? Number(state[key].sentAt) || 0 : 0
    };
    return { sent: false, pending: true };
  }
}

/**
 * Roda junto da verificação de módulos do Drive (abertura, 6
 * horas, botão manual): envia o que mudou e lê respostas/
 * sugestões da MJ. Falha aqui nunca derruba a verificação.
 */
export async function syncMjDriveBox() {
  const plugin = drivePlugin();
  if (!plugin) return { ok: false, supported: false };
  const deviceLabel = mjBoxDeviceLabel();
  const nowIso = new Date().toISOString();
  const state = loadJson(STATE_KEY, {});
  const result = { ok: true, sent: [], pending: [], inbox: cachedMjInbox() };
  try {
    let r;
    const requests = listMjRequests();
    if (requests.length) {
      r = await uploadIfChanged(plugin, state, 'pedidos',
        `pedidos-${deviceLabel}.json`,
        { aparelho: deviceLabel, pedidos: requests });
      if (r.sent) {
        result.sent.push('pedidos');
        saveJson(REQUESTS_KEY, requests.map((req) => ({
          ...req,
          estado: req.estado === 'aguardando-envio' ? 'enviado' : req.estado
        })));
      }
      if (r.pending) result.pending.push('pedidos');
    }

    if (isUsageLearningEnabled()) {
      const usage = buildUsageSummary(
        loadJson(USAGE_KEY, { areas: {}, modulos: {} }), deviceLabel, '');
      r = await uploadIfChanged(
        plugin, state, 'uso', `uso-${deviceLabel}.json`, usage);
      if (r.sent) result.sent.push('uso');
      if (r.pending) result.pending.push('uso');
    }

    const audit = loadJson(AUDIT_KEY, { modulos: [] });
    if (Array.isArray(audit.modulos) && audit.modulos.length) {
      r = await uploadIfChanged(plugin, state, 'auditoria',
        `auditoria-${deviceLabel}.json`, {
          aparelho: deviceLabel,
          observacao: 'Módulos novos neste aparelho aguardando auditoria prioritária da MJ.',
          modulos: audit.modulos
        });
      if (r.sent) result.sent.push('auditoria');
      if (r.pending) result.pending.push('auditoria');
    }

    if (typeof plugin.downloadMjBoxJson === 'function') {
      const inbox = { respostas: [], sugestoes: [], lidoEm: Date.now() };
      for (const [key, fileName] of [
        ['respostas', 'respostas-mj.json'],
        ['sugestoes', 'sugestoes-mj.json']
      ]) {
        try {
          const res = await plugin.downloadMjBoxJson({ fileName });
          if (res && res.ok === true && res.json) {
            inbox[key] = sanitizeInboxItems(JSON.parse(res.json));
          } else {
            inbox[key] = result.inbox[key];
          }
        } catch (err) {
          inbox[key] = result.inbox[key];
        }
      }
      saveJson(INBOX_KEY, inbox);
      result.inbox = cachedMjInbox();
    }
  } catch (err) {
    result.ok = false;
  } finally {
    saveJson(STATE_KEY, state);
  }
  return result;
}

export function mjBoxStatus() {
  const state = loadJson(STATE_KEY, {});
  const inbox = cachedMjInbox();
  return {
    deviceLabel: mjBoxDeviceLabel(),
    path: 'Módulos criados/caixa-mj',
    pending: Object.keys(state).filter((k) => state[k] && state[k].pending),
    respostas: inbox.respostas,
    sugestoes: inbox.sugestoes,
    pedidos: listMjRequests(),
    usageEnabled: isUsageLearningEnabled()
  };
}
