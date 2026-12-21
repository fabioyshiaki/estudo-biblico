/**
 * Piloto Automático Contínuo do Organizador IA da Biblioteca.
 * - Trabalha continuamente em segundo plano (com Foreground Service Android) sem desperdiçar
 *   a cota diária da IA:
 *   • Até 12:00 (horário local): usa até 50% do limite diário do modelo/instância ativos.
 *   • Das 12:00 às 23:00: com base no uso registrado até 12:00, divide proporcionalmente
 *     o restante para gastar até 95% do limite diário até as 23:00.
 *   • Após 23:00 (ou ao atingir 95%): aguarda silenciosamente a virada do dia.
 * - Pausa cooperativa de 10 minutos:
 *   • Sempre que qualquer outro aplicativo/recurso do app solicitar a mesma instância de IA
 *     (`EVENTS.GEMINI_EXTERNAL_REQUEST`), pausa imediatamente por 10 minutos; cada nova
 *     requisição externa renova os 10 minutos.
 */

import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  getModelMeta,
  hasGeminiApiKey,
  getDailyUsageSnapshot,
  resolveExecutionInstanceOrder,
  getBackgroundPacingDelayMs,
  getPacificDateStamp
} from './gemini-config.js';
import {
  startBackgroundTask,
  stopBackgroundTask
} from './ai-background-controller.js';
import {
  analyzeSingleBookWithAi,
  buildBatchQueueForScope,
  getLibraryAiBatchState
} from './library-ai-engine.js';
import {
  getSplitInfoForBook,
  getSplitClusterById
} from '../formats/pdf/library-split-pdf-offline.js';
import {
  isLibraryReaderAvailable,
  updateLibraryBookMeta
} from '../formats/library-service.js';

const STORAGE_KEY = 'estudo_biblico_library_ai_autopilot_v1';
const YIELD_EXTERNAL_MS = 10 * 60 * 1000; // 10 minutos exatos


function formatClockTime(ts) {
  try {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch (err) {
    return '';
  }
}

function formatDurationShort(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min < 60) return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hr}h ${remMin}m` : `${hr}h`;
}

function readPersisted() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function writePersisted(data) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    // Ignora indisponibilidade de storage
  }
}

const persisted = readPersisted();
// Contadores de cota seguem o dia da cota do Google (America/Los_Angeles,
// vira ~05:00 BRT), não a meia-noite local — senão 00:00–05:00 BRT o
// piloto bloqueava/libera com o dia errado. As janelas 12h/23h de ritmo
// continuam no horário local do Fabio.
const todayInit = getPacificDateStamp();

const state = {
  enabled: Boolean(persisted.enabled),
  running: false,
  pausedByUser: false,
  modelId: String(persisted.modelId || 'gemini-3.5-flash-lite'),
  maxPages: Math.max(1, Math.min(7, Number(persisted.maxPages) || 7)),
  personalFilter: String(persisted.personalFilter || ''),
  activeInstance: 'free',
  phase: 'idle', // 'idle' | 'morning_active' | 'morning_cap' | 'afternoon_active' | 'afternoon_pacing' | 'daily_cap' | 'night_sleep' | 'yielding_external' | 'no_pending' | 'paused_user'
  statusMsg: '',
  currentTitle: '',
  inFlightBookId: Math.max(0, Number(persisted.inFlightBookId) || 0),
  nextRunAt: 0,
  yieldUntil: Math.max(0, Number(persisted.yieldUntil) || 0),
  noonDate: String(persisted.noonDate || ''),
  usedAtNoon: Math.max(0, Number(persisted.usedAtNoon) || 0),
  statsDate: persisted.statsDate === todayInit ? todayInit : todayInit,
  okToday: persisted.statsDate === todayInit ? Math.max(0, Number(persisted.okToday) || 0) : 0,
  propagatedToday: persisted.statsDate === todayInit ? Math.max(0, Number(persisted.propagatedToday) || 0) : 0,
  errorsToday: persisted.statsDate === todayInit ? Math.max(0, Number(persisted.errorsToday) || 0) : 0,
  recentLogs: []
};

const listeners = new Set();
let activeBgTask = null;
let wakeResolver = null;
let initialized = false;

function persistConfigAndCounters() {
  writePersisted({
    enabled: state.enabled,
    modelId: state.modelId,
    maxPages: state.maxPages,
    personalFilter: state.personalFilter,
    inFlightBookId: state.inFlightBookId,
    yieldUntil: state.yieldUntil,
    noonDate: state.noonDate,
    usedAtNoon: state.usedAtNoon,
    statsDate: state.statsDate,
    okToday: state.okToday,
    propagatedToday: state.propagatedToday,
    errorsToday: state.errorsToday
  });
}

function resetDailyCountersIfNeeded() {
  const today = getPacificDateStamp();
  if (state.statsDate !== today) {
    state.statsDate = today;
    state.okToday = 0;
    state.propagatedToday = 0;
    state.errorsToday = 0;
    if (state.noonDate !== today) {
      state.noonDate = '';
      state.usedAtNoon = 0;
    }
    persistConfigAndCounters();
  }
}

function resolveActiveInstance() {
  const res = resolveExecutionInstanceOrder({ taskKind: 'background' });
  return res.order[0] || 'free';
}

function getDailyQuotaMetrics(modelId = state.modelId) {
  const inst = resolveActiveInstance();
  const meta = getModelMeta(modelId);
  const dailyLimit = inst === 'pro'
    ? Math.max(20, Number(meta && meta.estProDailyLimit) || 4000)
    : Math.max(10, Number(meta && meta.estDailyLimit) || 500);

  const snap = getDailyUsageSnapshot();
  const instBucket = (snap && snap.byInstance && snap.byInstance[inst]) || {};
  const modelBucket = (instBucket.byModel && instBucket.byModel[modelId]) || null;
  const usedToday = Math.max(0, Number(modelBucket && modelBucket.requests) || 0);

  const morningCap = Math.max(1, Math.floor(dailyLimit * 0.50));
  const dayCap95 = Math.max(morningCap, Math.floor(dailyLimit * 0.95));

  return {
    instance: inst,
    modelId,
    dailyLimit,
    usedToday,
    morningCap,
    dayCap95,
    usedPct: dailyLimit > 0 ? Math.min(100, Math.round((usedToday / dailyLimit) * 100)) : 0
  };
}

/**
 * Calcula a janela de orçamento diário:
 * - 00:00 → 11:59: até 50% do limite diário
 * - 12:00 → 22:59: divide proporcionalmente o saldo restante (com base no uso até 12:00)
 *   para alcançar até 95% do limite até 23:00
 * - 23:00 → 23:59: encerra janela diária e aguarda virada do dia
 */
export function computeAutopilotBudgetPlan(modelId = state.modelId) {
  resetDailyCountersIfNeeded();
  const now = new Date();
  const today = getPacificDateStamp();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const second = now.getSeconds();
  const q = getDailyQuotaMetrics(modelId);
  const baseRpmMs = getBackgroundPacingDelayMs(q.instance);

  // Calcula milissegundos até a próxima 00:00 local (+15s de folga)
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 15, 0);
  const msUntilTomorrow = Math.max(60 * 1000, tomorrow.getTime() - now.getTime());

  // 1. Janela da manhã (00:00 → 11:59): teto de 50%
  if (hour < 12) {
    // Atualiza continuamente a referência do uso da manhã até bater 12:00
    state.noonDate = today;
    state.usedAtNoon = q.usedToday;
    persistConfigAndCounters();

    if (q.usedToday >= q.morningCap) {
      const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 5, 0);
      const waitMs = Math.max(15 * 1000, noon.getTime() - now.getTime());
      return {
        ...q,
        canRun: false,
        phase: 'morning_cap',
        waitMs,
        allowedByNow: q.morningCap,
        targetPctNow: 50,
        pacingMs: baseRpmMs,
        message: `Meta da manhã atingida (50% • ${q.usedToday}/${q.dailyLimit} req). Retomará às 12:00.`
      };
    }

    return {
      ...q,
      canRun: true,
      phase: 'morning_active',
      waitMs: 0,
      allowedByNow: q.morningCap,
      targetPctNow: 50,
      pacingMs: baseRpmMs,
      message: `Manhã ativa (${q.usedToday}/${q.morningCap} req até 12:00 • meta 50%).`
    };
  }

  // 2. Janela noturna (23:00 → 23:59): pausa até virar o dia
  if (hour >= 23) {
    return {
      ...q,
      canRun: false,
      phase: 'night_sleep',
      waitMs: msUntilTomorrow,
      allowedByNow: q.dayCap95,
      targetPctNow: 95,
      pacingMs: baseRpmMs,
      message: `Janela diária encerrada às 23:00 (${q.usedToday}/${q.dailyLimit} req). Retomará amanhã.`
    };
  }

  // 3. Janela da tarde/noite (12:00 → 22:59): divide restante até 95% às 23:00
  if (state.noonDate !== today) {
    state.noonDate = today;
    state.usedAtNoon = q.usedToday;
    persistConfigAndCounters();
  }

  const baseAtNoon = Math.min(q.usedToday, Math.max(0, state.usedAtNoon));

  if (q.usedToday >= q.dayCap95) {
    return {
      ...q,
      canRun: false,
      phase: 'daily_cap',
      waitMs: msUntilTomorrow,
      allowedByNow: q.dayCap95,
      targetPctNow: 95,
      pacingMs: baseRpmMs,
      message: `Meta diária de 95% concluída (${q.usedToday}/${q.dailyLimit} req). Retomará amanhã.`
    };
  }

  const totalAfternoonMin = 11 * 60; // 12:00 → 23:00 = 660 minutos
  const elapsedMin = ((hour - 12) * 60) + minute + (second / 60);
  const remainingMin = Math.max(1, totalAfternoonMin - elapsedMin);

  const afternoonBudget = Math.max(0, q.dayCap95 - baseAtNoon);
  const fracElapsed = Math.min(1, (elapsedMin + 1) / totalAfternoonMin);
  const allowedByNow = Math.min(
    q.dayCap95,
    baseAtNoon + Math.max(1, Math.ceil(afternoonBudget * fracElapsed))
  );

  const remainingReq = Math.max(1, q.dayCap95 - q.usedToday);
  const idealSpacingMs = Math.floor((remainingMin * 60 * 1000) / remainingReq);
  const smoothPacingMs = Math.max(baseRpmMs, Math.min(idealSpacingMs, 4 * 60 * 1000));

  if (q.usedToday >= allowedByNow) {
    // Calcula quando a rampa linear libera a próxima requisição
    const nextSlotIdx = (q.usedToday - baseAtNoon) + 1;
    const targetElapsedMin = afternoonBudget > 0
      ? (nextSlotIdx / afternoonBudget) * totalAfternoonMin
      : totalAfternoonMin;
    const waitMin = Math.max(0.25, targetElapsedMin - elapsedMin);
    const waitMs = Math.max(15 * 1000, Math.min(10 * 60 * 1000, Math.ceil(waitMin * 60 * 1000)));

    return {
      ...q,
      canRun: false,
      phase: 'afternoon_pacing',
      waitMs,
      allowedByNow,
      targetPctNow: Math.round((allowedByNow / Math.max(1, q.dailyLimit)) * 100),
      pacingMs: smoothPacingMs,
      message: `Distribuindo cota até 23:00 (${q.usedToday}/${q.dayCap95} req • base 12h: ${baseAtNoon}). Próximo em ${formatDurationShort(waitMs)}.`
    };
  }

  return {
    ...q,
    canRun: true,
    phase: 'afternoon_active',
    waitMs: 0,
    allowedByNow,
    targetPctNow: Math.round((allowedByNow / Math.max(1, q.dailyLimit)) * 100),
    pacingMs: smoothPacingMs,
    message: `Tarde ativa (${q.usedToday}/${q.dayCap95} req • meta 95% até 23:00 • ritmo ~${formatDurationShort(smoothPacingMs)}/livro).`
  };
}

function getSnapshot() {
  const plan = computeAutopilotBudgetPlan(state.modelId);
  const now = Date.now();
  const yieldRemainingMs = state.yieldUntil > now ? (state.yieldUntil - now) : 0;

  return {
    enabled: state.enabled,
    running: state.running,
    pausedByUser: state.pausedByUser,
    modelId: state.modelId,
    maxPages: state.maxPages,
    personalFilter: state.personalFilter,
    activeInstance: plan.instance,
    phase: yieldRemainingMs > 0 && state.enabled ? 'yielding_external' : state.phase,
    statusMsg: state.statusMsg,
    currentTitle: state.currentTitle,
    nextRunAt: state.nextRunAt,
    yieldUntil: state.yieldUntil,
    yieldRemainingMs,
    usedAtNoon: state.usedAtNoon,
    okToday: state.okToday,
    propagatedToday: state.propagatedToday,
    errorsToday: state.errorsToday,
    quota: {
      dailyLimit: plan.dailyLimit,
      usedToday: plan.usedToday,
      morningCap: plan.morningCap,
      dayCap95: plan.dayCap95,
      usedPct: plan.usedPct,
      allowedByNow: plan.allowedByNow
    },
    recentLogs: [...state.recentLogs]
  };
}

function notify() {
  const snap = getSnapshot();
  for (const fn of Array.from(listeners)) {
    try {
      fn(snap);
    } catch (err) {
      // Ignora erro de listener
    }
  }
}

function pushLog({ ok = true, title = '', detail = '' }) {
  const prefix = ok ? '✓' : '✕';
  state.recentLogs.unshift({
    ok,
    err: !ok,
    text: `${prefix} ${title}${detail ? `: ${detail}` : ''}`
  });
  if (state.recentLogs.length > 10) {
    state.recentLogs.length = 10;
  }
}

function wakeLoop() {
  if (typeof wakeResolver === 'function') {
    const fn = wakeResolver;
    wakeResolver = null;
    fn();
  }
}

function interruptibleSleep(ms, bgTask = null) {
  const safeMs = Math.max(500, Number(ms) || 1000);
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = () => {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      // Remove o listener ao terminar normalmente (não acumula no sinal).
      if (bgTask && bgTask.signal) bgTask.signal.removeEventListener('abort', done);
      if (wakeResolver === done) wakeResolver = null;
      resolve();
    };
    wakeResolver = done;
    timer = window.setTimeout(done, safeMs);
    if (bgTask && bgTask.signal) {
      bgTask.signal.addEventListener('abort', done, { once: true });
    }
  });
}

function handleExternalGeminiRequest(payload = {}) {
  if (!state.enabled) return;

  const activeInst = resolveActiveInstance();
  const extInst = String(payload.instance || '');
  const extList = Array.isArray(payload.instances) ? payload.instances : [];
  const sameInstance = !extInst || extInst === activeInst || extList.includes(activeInst);
  if (!sameInstance) return;

  const nextUntil = Date.now() + YIELD_EXTERNAL_MS;
  state.yieldUntil = nextUntil;
  state.nextRunAt = nextUntil;
  state.phase = 'yielding_external';
  state.statusMsg = `Pausado por 10 min (outra aplicação usou a mesma IA). Retomará às ${formatClockTime(nextUntil)}.`;
  persistConfigAndCounters();

  if (activeBgTask) {
    activeBgTask.update({
      detail: state.statusMsg,
      currentItem: ''
    });
  }
  notify();
  wakeLoop();
}

async function runAutopilotLoop() {
  if (state.running || !state.enabled) return;
  if (!hasGeminiApiKey() || !isLibraryReaderAvailable()) {
    state.statusMsg = 'Aguardando chave de API e Biblioteca disponíveis...';
    notify();
    return;
  }

  state.running = true;
  state.pausedByUser = false;
  const initInst = resolveActiveInstance();
  state.activeInstance = initInst;

  const bgTask = startBackgroundTask({
    title: 'Organizador IA Contínuo',
    kind: 'library_organizer',
    instance: initInst,
    modelId: state.modelId,
    total: 0,
    detail: 'Piloto automático ativo (50% até 12h • 95% até 23h).',
    canPause: true,
    onPause: () => {
      state.pausedByUser = true;
      state.phase = 'paused_user';
      state.statusMsg = 'Piloto automático pausado manualmente.';
      notify();
    },
    onResume: () => {
      state.pausedByUser = false;
      state.statusMsg = 'Retomando piloto automático...';
      notify();
      wakeLoop();
    },
    onStop: () => {
      state.enabled = false;
      state.running = false;
      state.pausedByUser = false;
      state.phase = 'idle';
      state.currentTitle = '';
      state.nextRunAt = 0;
      state.statusMsg = 'Piloto automático desativado.';
      activeBgTask = null;
      persistConfigAndCounters();
      notify();
      wakeLoop();
    }
  });

  activeBgTask = bgTask;
  const sessionSiblingsMap = new Map();
  const alreadyPropagatedPartIds = new Set();
  // Poison-pill: livro que falha 2× nesta sessão sai da fila até o
  // piloto reiniciar — sem isso 1 PDF ilegível travava o lote inteiro
  // repetindo o mesmo livro e queimando cota.
  const sessionFailedBookIds = new Map(); // id -> tentativas
  const noteBookFailure = (id) => {
    const key = Number(id) || 0;
    if (key) sessionFailedBookIds.set(key, (sessionFailedBookIds.get(key) || 0) + 1);
  };
  notify();

  // Se o app foi fechado/desligado no meio de um livro anterior, devolve-o para pendente para refazer
  if (state.inFlightBookId > 0) {
    const prevId = state.inFlightBookId;
    state.inFlightBookId = 0;
    persistConfigAndCounters();
    try {
      await updateLibraryBookMeta(prevId, {
        metaSource: '',
        metaAiNote: 'Interrompido ao fechar o aplicativo — será refeito.'
      });
    } catch (err) {
      // Ignora caso o livro tenha sido removido
    }
  }

  try {
    while (state.enabled && !bgTask.isStopped()) {
      await bgTask.waitIfPaused();
      if (!state.enabled || bgTask.isStopped()) break;

      // Se um lote manual do Organizador IA estiver rodando, aguarda ele concluir
      if (getLibraryAiBatchState().running) {
        state.statusMsg = 'Aguardando término do lote manual em andamento...';
        state.nextRunAt = Date.now() + 10000;
        notify();
        await interruptibleSleep(10000, bgTask);
        continue;
      }

      // 1. Pausa cooperativa de 10 minutos quando outra aplicação usar a mesma IA
      const now = Date.now();
      if (state.yieldUntil > now) {
        const remMs = state.yieldUntil - now;
        state.phase = 'yielding_external';
        state.currentTitle = '';
        state.nextRunAt = state.yieldUntil;
        state.statusMsg = `Pausado por outra aplicação na mesma IA — retoma em ${formatDurationShort(remMs)} (às ${formatClockTime(state.yieldUntil)}).`;
        bgTask.update({ detail: state.statusMsg, currentItem: '' });
        notify();
        await interruptibleSleep(Math.min(remMs, 15000), bgTask);
        continue;
      }

      // 2. Verifica orçamento horário (50% até 12h; rampa até 95% às 23h)
      const plan = computeAutopilotBudgetPlan(state.modelId);
      state.activeInstance = plan.instance;
      if (!plan.canRun) {
        state.phase = plan.phase;
        state.currentTitle = '';
        state.nextRunAt = Date.now() + plan.waitMs;
        state.statusMsg = plan.message;
        bgTask.update({ detail: state.statusMsg, currentItem: '' });
        notify();
        await interruptibleSleep(Math.min(plan.waitMs, 30000), bgTask);
        continue;
      }

      // 3. Busca próximo pequeno lote de livros pendentes (com pré-análise automática de PDFs divididos)
      state.phase = plan.phase;
      let nextQueue = [];
      try {
        nextQueue = await buildBatchQueueForScope({
          scope: 'pending',
          batchSize: 5,
          personalFilter: state.personalFilter,
          searchQuery: ''
        });
      } catch (qErr) {
        appLogger.warn('library-ai-autopilot', 'Falha ao consultar fila pendente', qErr);
        await interruptibleSleep(30000, bgTask);
        continue;
      }

      nextQueue = nextQueue.filter(
        (b) => b && (sessionFailedBookIds.get(Number(b.id)) || 0) < 2
      );

      if (!nextQueue.length) {
        state.phase = 'no_pending';
        state.currentTitle = '';
        state.nextRunAt = Date.now() + 15 * 60 * 1000;
        state.statusMsg = 'Todos os livros pendentes foram organizados! Verificando novamente em 15 min.';
        bgTask.update({ detail: state.statusMsg, currentItem: '' });
        notify();
        await interruptibleSleep(15 * 60 * 1000, bgTask);
        continue;
      }

      // Pega o primeiro livro que ainda não foi propagado off-line nesta sessão
      const book = nextQueue.find((b) => b && !alreadyPropagatedPartIds.has(Number(b.id))) || nextQueue[0];
      if (!book) {
        await interruptibleSleep(10000, bgTask);
        continue;
      }

      // Checa novamente se outra aplicação requisitou a IA bem na hora de começar
      if (state.yieldUntil > Date.now()) continue;

      // Mapa de irmãos de PDFs divididos com teto (sessões longas).
      if (sessionSiblingsMap.size > 300) {
        for (const key of sessionSiblingsMap.keys()) {
          sessionSiblingsMap.delete(key);
          if (sessionSiblingsMap.size <= 200) break;
        }
      }

      state.currentTitle = book.title || book.fileName || 'Livro';
      state.inFlightBookId = Number(book.id) || 0;
      persistConfigAndCounters();

      state.statusMsg = `${plan.message} Analisando: ${state.currentTitle}`;
      bgTask.update({
        currentItem: state.currentTitle,
        detail: state.statusMsg,
        instance: plan.instance,
        modelId: state.modelId
      });
      notify();

      let result = null;
      try {
        result = await analyzeSingleBookWithAi(book, {
          modelId: state.modelId,
          maxPages: state.maxPages,
          signal: bgTask.signal,
          waitIfPaused: () => bgTask.waitIfPaused(),
          sessionSiblingsMap,
          propagateToSplitParts: true,
          overwriteHumanParts: false,
          allowOfflineSplitInherit: true,
          ensureFolderPreAnalysis: false,
          onWaveStatus: (waveMsg) => {
            state.statusMsg = `${state.currentTitle} • ${waveMsg}`;
            bgTask.update({ detail: state.statusMsg });
            notify();
          }
        });

        state.inFlightBookId = 0;

        if (result) {
          // Verifica se os dados essenciais foram preenchidos; se falhou parcialmente, devolve para pendente
          const upd = result.updated || {};
          const hasCoreData = Boolean(
            String(upd.title || '').trim() &&
            (String(upd.bookGenre || '').trim() || String(upd.subject || '').trim() || String(upd.author || '').trim())
          );

          if (!hasCoreData) {
            noteBookFailure(book.id);
            await updateLibraryBookMeta(book.id, {
              metaSource: '',
              metaAiNote: 'Dados incompletos — devolvido para refazer.'
            }).catch(() => {});
            pushLog({
              ok: false,
              title: book.title || book.fileName || 'Livro',
              detail: 'Dados incompletos — mantido pendente para refazer'
            });
            persistConfigAndCounters();
            notify();
          } else {
            sessionFailedBookIds.delete(Number(book.id) || 0);
            resetDailyCountersIfNeeded();
            state.okToday += 1;
            state.propagatedToday += Number(result.propagatedParts) || 0;
            persistConfigAndCounters();

            const sInfo = getSplitInfoForBook(book.id);
            if (sInfo && sInfo.role === 'master' && sInfo.clusterId) {
              const cl = getSplitClusterById(sInfo.clusterId);
              if (cl && Array.isArray(cl.parts)) {
                for (const pt of cl.parts) {
                  if (pt && pt.bookId) alreadyPropagatedPartIds.add(Number(pt.bookId));
                }
              }
            }

            const instTag = result.inheritedOffline
              ? 'Off-line'
              : (result.instance === 'pro' ? 'Pro' : 'Free');
            const resumo = [
              instTag,
              result.pagesRead > 0 ? `pág. ${result.pagesRead}` : '',
              result.propagatedParts > 0 ? `+${result.propagatedParts} partes` : '',
              upd.author || ''
            ].filter(Boolean).join(' • ');

            pushLog({
              ok: true,
              title: upd.title || book.title,
              detail: resumo
            });

            bgTask.update({
              done: state.okToday,
              addTokens: result.tokensUsed || 0,
              detail: `Hoje: ${state.okToday} ${Number(state.okToday)===1?'livro':'livros'}${state.propagatedToday > 0 ? ` (+${state.propagatedToday} partes)` : ''}`
            });
            notify();
          }
        }
      } catch (err) {
        state.inFlightBookId = 0;
        if (err && err.code === 'ABORTED') {
          persistConfigAndCounters();
          break;
        }
        resetDailyCountersIfNeeded();
        state.errorsToday += 1;
        persistConfigAndCounters();
        const msg = (err && err.message) || 'Falha ao analisar livro.';
        pushLog({
          ok: false,
          title: book.title || book.fileName || 'Livro',
          detail: msg
        });

        if (err && err.status === 429) {
          const waitSec = Math.max(35, Math.min(120, Number(err.retryAfterSec) || 60));
          state.statusMsg = `Limite temporário (429) — aguardando ${waitSec}s...`;
          state.nextRunAt = Date.now() + waitSec * 1000;
          notify();
          await interruptibleSleep(waitSec * 1000, bgTask);
          continue;
        }

        const isFatal = Boolean(
          err && (err.code === 'NO_API_KEY' || err.code === 'PRO_BUDGET_REACHED' || err.status === 400 || err.status === 403)
        );
        // Falha do livro (não de conta/cota): conta para o teto de
        // 2 tentativas da sessão. 429 e erro fatal não punem o livro.
        if (!isFatal) noteBookFailure(book.id);
        if (isFatal) {
          state.statusMsg = `Pausado por erro de conta/chave: ${msg}. Tentando novamente em 15 min.`;
          state.nextRunAt = Date.now() + 15 * 60 * 1000;
          notify();
          await interruptibleSleep(15 * 60 * 1000, bgTask);
          continue;
        }
      }

      // Espaçamento suave entre livros (0ms extra se o livro foi herdado off-line sem gastar IA)
      if (!state.enabled || bgTask.isStopped()) break;
      if (state.yieldUntil > Date.now()) continue;

      if (!(result && result.inheritedOffline)) {
        const nextPlan = computeAutopilotBudgetPlan(state.modelId);
        const delayMs = nextPlan.canRun ? nextPlan.pacingMs : Math.min(nextPlan.waitMs, 30000);
        state.nextRunAt = Date.now() + delayMs;
        state.statusMsg = nextPlan.canRun
          ? `${nextPlan.message} Próximo livro em ${formatDurationShort(delayMs)}.`
          : nextPlan.message;
        bgTask.update({ detail: state.statusMsg, currentItem: '' });
        notify();
        await interruptibleSleep(delayMs, bgTask);
      }
    }
  } finally {
    state.running = false;
    state.currentTitle = '';
    if (activeBgTask === bgTask) {
      activeBgTask = null;
      if (!bgTask.isStopped()) {
        bgTask.finish(state.statusMsg || 'Piloto automático encerrado.');
      }
    }
    notify();
  }
}

export function getLibraryAiAutopilotState() {
  return getSnapshot();
}

export function subscribeLibraryAiAutopilot(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  try {
    fn(getSnapshot());
  } catch (err) {
    // Ignora erro inicial
  }
  return () => listeners.delete(fn);
}

export function updateLibraryAiAutopilotOptions({
  modelId,
  maxPages,
  personalFilter
} = {}) {
  if (typeof modelId === 'string' && modelId.trim()) state.modelId = modelId.trim();
  if (maxPages !== undefined) state.maxPages = Math.max(1, Math.min(7, Number(maxPages) || 7));
  if (personalFilter !== undefined) state.personalFilter = String(personalFilter || '');
  persistConfigAndCounters();
  notify();
}

export function enableLibraryAiAutopilot({
  modelId,
  maxPages,
  personalFilter
} = {}) {
  updateLibraryAiAutopilotOptions({ modelId, maxPages, personalFilter });
  if (!hasGeminiApiKey()) {
    eventBus.emit(EVENTS.TOAST, 'Configure sua chave em Configurações → Assistente IA antes de ativar o Piloto Automático.');
    return false;
  }
  state.enabled = true;
  state.pausedByUser = false;
  state.statusMsg = 'Iniciando Piloto Automático Contínuo...';
  persistConfigAndCounters();
  notify();
  if (!state.running) {
    runAutopilotLoop();
  } else {
    wakeLoop();
  }
  return true;
}

export function disableLibraryAiAutopilot() {
  state.enabled = false;
  state.pausedByUser = false;
  state.phase = 'idle';
  state.nextRunAt = 0;
  state.currentTitle = '';
  state.inFlightBookId = 0;
  state.statusMsg = 'Piloto automático desativado.';
  persistConfigAndCounters();
  if (activeBgTask) {
    stopBackgroundTask();
    activeBgTask = null;
  }
  wakeLoop();
  notify();
}

export function initLibraryAiAutopilot() {
  if (initialized) return;
  initialized = true;

  eventBus.on(EVENTS.GEMINI_EXTERNAL_REQUEST, handleExternalGeminiRequest);

  const tryAutoResume = (attempt = 0) => {
    if (!state.enabled || state.running) return;
    if (hasGeminiApiKey() && isLibraryReaderAvailable()) {
      runAutopilotLoop();
      return;
    }
    if (attempt < 18) {
      window.setTimeout(() => tryAutoResume(attempt + 1), 5000);
    }
  };

  if (state.enabled) {
    window.setTimeout(() => tryAutoResume(0), 4000);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.enabled && !state.running) {
        tryAutoResume(0);
      }
    });
  }
}

// FIM library-ai-autopilot.js
