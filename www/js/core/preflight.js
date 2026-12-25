/**
 * Pré-voo de abertura do Go Bible (pedido do Fabio, 18/12/2026).
 *
 * A imagem de abertura fica na tela, com barra e etapa, até a verificação
 * concluir — correção do Fabio em 18/12/2026: "queria somente que ele
 * fizesse a verificação, quando eu saísse para outra coisa no tablet, mas
 * a imagem de fundo ficasse até concluir". Nada de entrar no aplicativo
 * antes nem de pílula de progresso sobre a tela utilizável.
 *
 * Início rápido (Fabio, 22/12/2026 às 19:25): botãozinho pequeno sobre a
 * imagem, visível desde a primeira pintura. Sem tocar, nada muda. Tocando,
 * ele entra direto e a parte que não abre tela (organizar módulos baixados,
 * pré-cargas e diagnóstico) continua em segundo plano, com paralelismo
 * reduzido para não disputar a tela com o uso, e o relatório continua
 * aparecendo se houver erro/aviso. Os testes que abrem cada tela NÃO rodam
 * por cima do uso dele — eles literalmente navegam pelas áreas e tomariam
 * a tela —, então ficam para a próxima abertura sem tocar no botão; se o
 * toque vier no meio deles, a tela em andamento termina, a área/passagem
 * dele é restaurada e só então a imagem sai. Relatório com problema declara
 * que os testes de tela ficaram para a próxima abertura.
 *
 *  1. organiza os módulos baixados e pré-carrega os recursos (módulos
 *     .ebapp, pessoas, eventos, geografia, fotos aéreas, referências
 *     cruzadas, resumo/índice da Biblioteca, estado do Texto Original e
 *     registro de fontes/módulos), nos mesmos caches que as telas usam;
 *  2. navega de verdade em todas as áreas/aplicações/abas (leitores,
 *     Biblioteca, Exegese nas 5 aplicações, Estúdio Visual nas 20 abas,
 *     Mapas, Fotos, Linha do Tempo, Personagens, IA, Ferramentas,
 *     Pesquisa e Configurações nas 9 abas), atrás da imagem, testando
 *     cada uma com tempo limite por verificação;
 *  3. restaura a área/passagem em que o Fabio estava; só então a imagem
 *     sai e, havendo erros/avisos, mostra o resumo (nunca SQL/stack cru;
 *     detalhe técnico só no log). Tudo certo: silêncio.
 *
 * Segundo plano do Android: durante a verificação roda o serviço em
 * primeiro plano dedicado (PreflightBackgroundService, via plugin
 * AiBackground: startPreflightService/updatePreflightService/
 * stopPreflightService) com WakeLock parcial e notificação discreta.
 * Defeito relatado pelo Fabio em 20/12/2026 (parado em 111/150 ao sair
 * para outro aplicativo): retomar os timers uma única vez no
 * onPause/onStop não bastava — com a atividade parada, o Chromium
 * estrangula/congela setTimeout e requestAnimationFrame da página
 * oculta, os prazos contados só em tempo visível nunca venciam fora de
 * foco e a abertura de tela não tinha prazo nenhum, então a verificação
 * ficava onde estava. Correção: a MainActivity mantém um batimento
 * nativo de 1s enquanto a verificação roda fora de foco (onResume +
 * resumeTimers + chamada a window.__gbBackgroundTick), e os prazos e a
 * espera entre telas vencem por relógio de verdade, acordados pelo
 * batimento mesmo com os timers da página estrangulados; abertura de
 * tela também ganhou prazo. Assim organização, pré-cargas, consultas e
 * a montagem das telas de teste (DOM) continuam se o Fabio sair para
 * outro aplicativo no meio; ao voltar, a imagem continua de onde estava
 * até concluir. Limite honesto: pintura da tela oculta só volta ao
 * reabrir — por isso a imagem só sai e o relatório só aparece com o
 * aplicativo visível. Sem o serviço (Android recusou), os prazos voltam
 * a contar só tempo visível, para o tempo fora nunca virar "tempo
 * limite" falso, e o relatório avisa que em segundo plano ela pode
 * pausar. Sem permissão de notificação, o serviço roda igual e só a
 * notificação não aparece.
 *
 * Limites seguros: nada destrutivo, nenhuma nota/estudo criado ou apagado,
 * nenhum OCR/organização pesada, nenhum download; Biblioteca pré-carrega
 * resumo/facetas (índice), não abre cada PDF; mapas pré-carregam dados
 * locais, não baixam tiles. Módulo ausente é aviso com arquivo e pasta.
 * O teste roda em toda abertura; pré-cargas reaproveitam cache íntegro da
 * sessão (os carregadores já guardam o dado carregado).
 */

import { EBAPP_SPECS, ebappMissingMessage, loadEbAppJson } from '../formats/ebapp.js';
import { ensureTheographicPeopleLoaded } from '../formats/people-service.js';
import { ensureTheographicEventsLoaded } from '../formats/events-service.js';
import { ensureBiblePlacesLoaded } from '../formats/map-gazetteer.js';
import { ensureAllGeoLayersLoaded } from '../formats/geo-layers-service.js';
import { ensureAerialPhotosLoaded } from '../formats/aerial-photos-service.js';
import { ensureXrefManifestLoaded } from '../formats/xref-service.js';
import { ensureOccupationLoaded } from '../formats/ponto6-bancos.js';
import { getLibrarySummary, getLibraryFacets } from '../formats/library-service.js';
import { getMaculaStatus } from '../formats/macula-service.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { appLogger } from './logger.js';
import { sanitizeUserMessage } from './user-facing-error.js';

const STEP_TIMEOUT_MS = 12000;
// Biblioteca tem prazo próprio, maior que o genérico: a checagem é
// resumo + duas facetas em sequência sobre o acervo real do Fabio
// (24.321 livros), e só o resumo já tem orçamento de 30s no
// library-service. Na primeira abertura depois de uma atualização que
// mexe no banco do catálogo (ex.: v12, chaves de ordenação pt-BR em
// 20/12/2026), a mesma chamada ainda paga a migração: criação dos
// índices e preenchimento das chaves dos 24.321 registros, disputando
// CPU com as outras pré-cargas em paralelo. Com 12s isso virava
// "tempo limite" falso numa Biblioteca saudável (relato do Fabio em
// 20/12/2026, 17:41). 60s é o prazo certo para essa escala: a
// checagem continua obrigatória e erro de verdade continua relatado,
// só não confunde trabalho legítimo de primeira abertura com travamento.
const LIBRARY_STEP_TIMEOUT_MS = 60000;
const NAV_TIMEOUT_MS = 30000;
// Falha rápido (Fabio, 25/12/2026, log do celular): telas estourando
// o prazo em sequência enfileiravam dezenas de esperas de 30s atrás
// da imagem (Estúdio Visual inteiro, Mapas, Fotos). Depois da
// primeira espera vencida, a próxima tela tem prazo curto; duas
// vencidas seguidas encerram os testes de tela desta abertura com
// aviso agrupado — verificação que não responde não vira fila.
const NAV_TIMEOUT_AFTER_TIMEOUT_MS = 8000;
const NAV_TIMEOUT_BREAKER = 2;
// Espera entre telas da navegação de verificação: só para erros
// assíncronos imediatos caírem na tela certa (a abertura em si já é
// aguardada). 450ms x ~94 telas = ~42s de espera pura atrás da imagem
// a cada abertura; 180ms mantém a atribuição e corta ~25s
// (vistoria de desempenho, 20/12/2026).
const NAV_SETTLE_MS = 180;

// Cache da verificação (Fabio, 25/12/2026: o aplicativo fechou em
// segundo plano no celular e, ao voltar, refez a verificação inteira
// — "atrapalha muito toda vez ele tem que ficar abrindo e refazendo
// as coisas"). Verificação completa que terminou sem erro fica
// guardada com a impressão digital do que foi verificado (versão do
// aplicativo + lista de módulos registrados com tamanho/data) e vale
// por 24 horas. Abertura seguinte com a mesma impressão digital e
// dentro do prazo entra direto na tela restaurada, sem pré-cargas nem
// testes de tela — as telas carregam sob demanda, como já fazem.
// Mudou a versão, mudou qualquer módulo, venceu o prazo ou a última
// verificação teve erro: roda inteira de novo, atrás da imagem, como
// sempre. Organizar EstudoBiblico/Download continua em toda abertura
// (é função, não verificação: módulo novo baixado entra na hora) e a
// impressão digital é tirada depois de organizar. "Tentar de novo" do
// relatório sempre força a verificação completa.
const PREFLIGHT_CACHE_KEY = 'go_bible_preflight_cache_v1';
const PREFLIGHT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PREFLIGHT_FORCE_KEY = 'go_bible_preflight_force_once';
// Checkpoint por passo (Fabio, 25/12/2026: fechou de novo conversando
// e a verificação recomeçou do zero). Cada passo concluído fica
// guardado com versão + impressão digital dos módulos; se o processo
// morrer no meio, a próxima abertura retoma dos passos que faltam em
// vez de refazer os já verificados com a mesma versão/módulos. Vale
// 2 horas (retomada da mesma sessão de uso, não verificação velha);
// mudou versão/módulo ou venceu: descarta e roda inteira. Problemas
// já encontrados voltam junto — passo pulado não apaga erro achado.
const PREFLIGHT_CHECKPOINT_KEY = 'go_bible_preflight_checkpoint_v1';
const PREFLIGHT_CHECKPOINT_TTL_MS = 2 * 60 * 60 * 1000;

function preflightBuildStamp() {
  const info = (typeof window !== 'undefined' && window.__APP_BUILD_INFO__) || {};
  // build-info.js traz version (1.0.<run>) e commitSha; sem os dois,
  // carimbo vazio igualaria antes/depois de uma atualização e o
  // cache sobreviveria à versão nova (auditoria B1, 25/12/2026).
  const version = String(info.version || info.versionCode || '').trim();
  const sha = String(info.commitSha || '').trim();
  if (!version && !sha) return '';
  return `${version}|${sha}`;
}

function fingerprintModules(modules) {
  const rows = (Array.isArray(modules) ? modules : [])
    .map((m) => `${String((m && m.path) || '')}|${Number(m && (m.fileSize ?? m.sizeBytes ?? m.size)) || 0}|${Number(m && m.lastModified) || 0}`)
    .sort();
  let hash = 0x811c9dc5;
  const text = rows.join('\n');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${rows.length}:${hash.toString(16)}`;
}

function readPreflightCache() {
  try {
    const raw = window.localStorage.getItem(PREFLIGHT_CACHE_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === 'object' ? data : null;
  } catch (err) { return null; }
}

function savePreflightCache(fingerprint) {
  if (!preflightBuildStamp()) return;
  try {
    window.localStorage.setItem(PREFLIGHT_CACHE_KEY, JSON.stringify({
      build: preflightBuildStamp(),
      fingerprint,
      savedAt: Date.now()
    }));
  } catch (err) { /* sem cache: próxima abertura verifica inteira */ }
}

function readPreflightCheckpoint(fingerprint) {
  if (!fingerprint || !preflightBuildStamp()) return null;
  try {
    if (window.sessionStorage.getItem(PREFLIGHT_FORCE_KEY)) return null;
  } catch (err) { /* segue pelo checkpoint */ }
  try {
    const raw = window.localStorage.getItem(PREFLIGHT_CHECKPOINT_KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (!data || data.build !== preflightBuildStamp()
        || data.fingerprint !== fingerprint) return null;
    const age = Date.now() - (Number(data.savedAt) || 0);
    if (!(age >= 0 && age < PREFLIGHT_CHECKPOINT_TTL_MS)) return null;
    return {
      doneNames: new Set(Array.isArray(data.doneNames) ? data.doneNames : []),
      problems: Array.isArray(data.problems) ? data.problems : []
    };
  } catch (err) { return null; }
}

function savePreflightCheckpoint(fingerprint, doneNames, problems) {
  if (!fingerprint || !preflightBuildStamp()) return;
  try {
    window.localStorage.setItem(PREFLIGHT_CHECKPOINT_KEY, JSON.stringify({
      build: preflightBuildStamp(),
      fingerprint,
      doneNames: [...doneNames],
      problems,
      savedAt: Date.now()
    }));
  } catch (err) { /* sem checkpoint: próxima abertura refaz */ }
}

function clearPreflightCheckpoint() {
  try { window.localStorage.removeItem(PREFLIGHT_CHECKPOINT_KEY); }
  catch (err) { /* idem */ }
}

function preflightCacheValid(fingerprint) {
  if (!fingerprint) return false;
  try {
    if (window.sessionStorage.getItem(PREFLIGHT_FORCE_KEY)) {
      window.sessionStorage.removeItem(PREFLIGHT_FORCE_KEY);
      return false;
    }
  } catch (err) { /* sessionStorage indisponível: segue pelo cache */ }
  const cache = readPreflightCache();
  if (!cache || !preflightBuildStamp()) return false;
  const age = Date.now() - (Number(cache.savedAt) || 0);
  return cache.build === preflightBuildStamp()
    && cache.fingerprint === fingerprint
    && age >= 0 && age < PREFLIGHT_CACHE_TTL_MS;
}

const EBAPP_KEYS = {
  'nave-topicos': ['dados'],
  pessoas: ['dados'],
  eventos: ['dados'],
  geografia: ['lugares', 'agua', 'fotos', 'rotas', 'ligados'],
  'fotos-aereas': ['dados'],
  'referencias-cruzadas': ['manifesto'],
  deuterocanonicos: ['dados'],
  epigrafes: ['dados'],
  'conteudo-visual': ['canon', 'converter', 'feasts', 'harmony', 'miracles', 'parables'],
  'introducoes-livros': ['dados'],
  'ocupacao-arqueologica': ['resumo', 'cruzamentos', 'sitios', 'fases'],
  'retorica-apocalipse': ['dados', 'manifesto'],
  'bibcrit-pt': ['dados', 'manifesto'],
  'mar-morto': ['manifesto', 'indice'],
  'fontes-originais-pt': ['manifesto'],
  'renderizacoes-pt': ['manifesto'],
  'alinhamentos-jfa11': ['manifesto'],
  'consulta-ult-ust': ['manifesto'],
  'ubs-open-license': ['manifesto'],
  'cntr-manuscritos': ['manifesto'],
  'estradas-lugares-antigos': ['resumo'],
  'versoes-orientais': ['versoes-orientais'],
  'unfoldingword-notas': ['manifesto'],
  'moedas-fotos-museus': ['dados'],
  'lxx-morfologia': ['manifesto'],
  'christian-pure': ['manifesto'],
  'sankey-secoes': ['manifesto'],
  'pericopes-pt': ['manifesto'],
  'fundacao-semantica': ['manifesto'],
  'clima-agricola': ['dados', 'manifesto'],
  'templo-camadas': ['dados', 'manifesto'],
  'elevacao-biblica': ['dados', 'manifesto'],
  'hidrologia-biblica': ['dados', 'manifesto'],
  'metadados-manuscritos': ['dados', 'manifesto'],
  'harpa-crista': ['manifesto']
};

/**
 * Relógio de visibilidade do pré-voo: visibilitychange cobre a WebView e
 * appStateChange (plugin App do Capacitor) cobre sair/voltar do Android.
 * Quem espera não perde o lugar: a promessa fica pendente em segundo plano
 * e resolve ao voltar, sem reiniciar a verificação.
 */
function createVisibilityClock(onVisibleAgain) {
  let disposed = false;
  let visible = typeof document === 'undefined'
    || document.visibilityState !== 'hidden';
  let hiddenSince = visible ? null : Date.now();
  let totalHiddenMs = 0;
  const waiters = new Set();
  const hiddenMsSoFar = () => totalHiddenMs
    + (hiddenSince === null ? 0 : Date.now() - hiddenSince);
  const setVisible = (next) => {
    if (disposed) return;
    const wasVisible = visible;
    visible = Boolean(next);
    if (!visible && wasVisible) hiddenSince = Date.now();
    if (visible && !wasVisible && hiddenSince !== null) {
      totalHiddenMs += Date.now() - hiddenSince;
      hiddenSince = null;
    }
    if (visible && !wasVisible) {
      if (typeof onVisibleAgain === 'function') onVisibleAgain();
      for (const resolve of [...waiters]) resolve();
      waiters.clear();
    }
  };
  const onVisibilityChange = () => setVisible(document.visibilityState !== 'hidden');
  const onPageHide = () => setVisible(false);
  const onPageShow = () => setVisible(document.visibilityState !== 'hidden');
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  let appStateHandle = null;
  try {
    const capApp = window.Capacitor && window.Capacitor.Plugins
      && window.Capacitor.Plugins.App;
    if (capApp && typeof capApp.addListener === 'function') {
      const maybeHandle = capApp.addListener('appStateChange', (state) => {
        if (disposed) return;
        setVisible(Boolean(state && state.isActive)
          && document.visibilityState !== 'hidden');
      });
      if (maybeHandle && typeof maybeHandle.then === 'function') {
        maybeHandle.then((handle) => {
          // dispose() pode ter rodado antes de o handle chegar.
          if (disposed) {
            try { if (handle && handle.remove) handle.remove(); } catch (err) { /* já removido */ }
            return;
          }
          appStateHandle = handle;
        }).catch(() => {});
      } else {
        appStateHandle = maybeHandle;
      }
    }
  } catch (err) { /* sem plugin App: visibilitychange basta */ }
  return {
    isVisible: () => visible,
    waitUntilVisible(token) {
      if (visible || (token && token.cancelled)) return Promise.resolve();
      return new Promise((resolve) => {
        waiters.add(resolve);
        if (token) token.wake = () => { waiters.delete(resolve); resolve(); };
      });
    },
    // Espera contada só com o aplicativo visível: esconder no meio pausa
    // com o restante guardado; voltar continua de onde parou.
    async waitActive(ms, token) {
      let remaining = Math.max(0, Number(ms) || 0);
      while (remaining > 0) {
        if (token && token.cancelled) return;
        await this.waitUntilVisible(token);
        if (token && token.cancelled) return;
        const startedAt = Date.now();
        const hiddenAtStart = hiddenMsSoFar();
        await new Promise((resolve) => {
          const id = window.setTimeout(resolve, remaining);
          if (token) { token.timerId = id; token.wake = resolve; }
        });
        if (token && token.cancelled) return;
        // Timer suspenso em segundo plano pode disparar assim que volta:
        // desconta todo o tempo oculto antes de decidir que o prazo venceu.
        const activeElapsed = (Date.now() - startedAt)
          - (hiddenMsSoFar() - hiddenAtStart);
        if (activeElapsed >= remaining) return;
        remaining -= Math.max(0, activeElapsed);
      }
    },
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      try {
        if (appStateHandle && typeof appStateHandle.remove === 'function') {
          appStateHandle.remove();
        }
      } catch (err) { /* listener já removido */ }
      for (const resolve of [...waiters]) resolve();
      waiters.clear();
    }
  };
}

function withActiveTimeout(clock, promise, ms, label) {
  // O timer do prazo é cancelado quando o passo termina antes dele:
  // sem isso cada passo deixava um timer vivo até o prazo inteiro.
  const token = { cancelled: false, timerId: 0, wake: null };
  const timeout = clock.waitActive(ms, token).then(() => {
    if (token.cancelled) return undefined;
    throw new Error(`tempo limite (${Math.round(ms / 1000)}s) em ${label}`);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    token.cancelled = true;
    if (token.timerId) window.clearTimeout(token.timerId);
    if (typeof token.wake === 'function') token.wake();
  });
}

/**
 * Prazos por relógio de verdade, acordados pelo batimento nativo.
 * Com a atividade parada, o Chromium estrangula/congela os timers da
 * página oculta: um setTimeout de 450ms pode não disparar enquanto o
 * Fabio está em outro aplicativo, e a verificação fica parada onde
 * estava (defeito de 20/12/2026, 111/150). A MainActivity chama
 * window.__gbBackgroundTick a cada segundo fora de foco; cada espera
 * abaixo resolve pelo timer normal OU pelo batimento ao vencer o
 * prazo, o que vier primeiro. Só é usado com o serviço em primeiro
 * plano rodando — sem ele, vale o prazo em tempo visível de antes.
 */
const deadlineWaiters = new Set();

function backgroundTick() {
  const now = Date.now();
  for (const waiter of [...deadlineWaiters]) {
    if (now >= waiter.deadline) waiter.finish();
  }
}

function waitRealMs(ms) {
  let waiter = null;
  const promise = new Promise((resolve) => {
    waiter = {
      deadline: Date.now() + Math.max(0, Number(ms) || 0),
      timerId: 0,
      finish() {
        if (!deadlineWaiters.has(waiter)) return;
        deadlineWaiters.delete(waiter);
        if (waiter.timerId) window.clearTimeout(waiter.timerId);
        resolve();
      },
      cancel() {
        if (!deadlineWaiters.has(waiter)) return;
        deadlineWaiters.delete(waiter);
        if (waiter.timerId) window.clearTimeout(waiter.timerId);
      }
    };
    waiter.timerId = window.setTimeout(waiter.finish, Math.max(0, Number(ms) || 0));
    deadlineWaiters.add(waiter);
  });
  promise.cancel = () => { if (waiter) waiter.cancel(); };
  return promise;
}

function withRealTimeout(promise, ms, label) {
  let settled = false;
  const wait = waitRealMs(ms);
  const timeout = wait.then(() => {
    if (settled) return undefined;
    throw new Error(`tempo limite (${Math.round(ms / 1000)}s) em ${label}`);
  });
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => { settled = true; wait.cancel(); });
}

function friendlyReason(err) {
  const raw = String((err && err.message) || err || '').trim();
  if (!raw) return 'falha sem detalhe';
  if (/no such table|sqlite|sql/i.test(raw)) return 'o arquivo do módulo não tem o formato esperado';
  if (/tempo limite/i.test(raw)) return raw;
  // Exceção técnica crua/inglês nunca vai para o relatório: saneador
  // único do aplicativo, com reserva em pt-BR. Detalhe fica no log.
  const clean = sanitizeUserMessage(raw, {
    fallback: 'esta verificação falhou. Tente de novo; se continuar, copie o relatório e envie na conversa.'
  });
  return clean.length > 240 ? `${clean.slice(0, 240)}…` : clean;
}

// Trava da tela branca (Fabio, 25/12/2026): durante a verificação a
// camada de abertura fica opaca e por cima, sem vazar tela de teste.
// Se algo a escondeu antes da hora (classe de saída sem início rápido,
// imagem trocada pela limpeza de memória, bitmap descartado), cada
// avanço de progresso e cada volta ao primeiro plano restauram a
// camada. Só sai de verdade pelo hideSplash() (fim ou início rápido),
// que marca data-gb-splash-hiding antes de animar.
function ensureSplashPainted() {
  try {
    const splash = document.getElementById('gb-splash');
    if (!splash || splash.dataset.gbSplashHiding) return;
    splash.classList.remove('gb-splash--out');
    splash.style.opacity = '1';
    splash.style.backgroundColor = '#162030';
    const img = splash.querySelector('img');
    if (img) {
      const released = img.dataset.gbReleasedSrc;
      const src = img.getAttribute('src') || '';
      if (released && (src.startsWith('data:image/gif') || !src)) {
        img.src = released;
        delete img.dataset.gbReleasedSrc;
      } else if (!src) {
        img.src = 'img/go-bible-splash.webp';
      }
    }
  } catch (err) { /* splash é só exibição */ }
}

function setSplashProgress(done, total, label) {
  ensureSplashPainted();
  try {
    const bar = document.getElementById('gb-splash-bar');
    const text = document.getElementById('gb-splash-status');
    if (bar) bar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
    if (text) text.textContent = label ? `${label} · ${done}/${total}` : `${done}/${total}`;
  } catch (err) { /* splash é só exibição */ }
}

export function hideSplash() {
  const splash = document.getElementById('gb-splash');
  if (!splash) return;
  splash.dataset.gbSplashHiding = '1';
  splash.style.opacity = '';
  splash.classList.add('gb-splash--out');
  window.setTimeout(() => { splash.remove(); }, 450);
}

/**
 * Serviço em primeiro plano dedicado da verificação: mantém processo,
 * WakeLock e timers da WebView vivos se o Fabio sair para outro
 * aplicativo no meio. Sem plugin/serviço (web, segundo lado, recusa do
 * Android), a verificação segue atrás da imagem do mesmo jeito — só pode
 * pausar fora de foco, e isso vira aviso honesto no relatório.
 */
function getPreflightServicePlugin() {
  try {
    const cap = window.Capacitor;
    const plugin = cap && cap.Plugins && cap.Plugins.AiBackground;
    if (plugin && typeof plugin.startPreflightService === 'function') return plugin;
  } catch (err) { /* fora do Android */ }
  return null;
}

async function startPreflightService(total) {
  const plugin = getPreflightServicePlugin();
  if (!plugin) return { ok: false, unsupported: true };
  try {
    const res = await plugin.startPreflightService({
      detail: 'Verificando e pré-carregando',
      done: 0,
      total
    });
    return res && typeof res === 'object' ? res : { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

function updatePreflightService(done, total, label) {
  const plugin = getPreflightServicePlugin();
  if (!plugin || typeof plugin.updatePreflightService !== 'function') return;
  try {
    Promise.resolve(plugin.updatePreflightService({
      detail: label || 'Verificando e pré-carregando',
      done,
      total
    })).catch(() => {});
  } catch (err) { /* notificação é só exibição */ }
}

async function stopPreflightService() {
  const plugin = getPreflightServicePlugin();
  if (!plugin || typeof plugin.stopPreflightService !== 'function') return;
  try {
    await plugin.stopPreflightService();
  } catch (err) { /* serviço morre com o processo; WakeLock tem teto */ }
}

function showPreflightReport(problems, onRetry, note = '') {
  if (!problems.length) return;
  const errors = problems.filter((p) => p.level === 'error');
  const warnings = problems.filter((p) => p.level !== 'error');
  const box = document.createElement('div');
  box.className = 'gb-preflight-report';
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-label', 'Resultado da verificação de abertura');
  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  // Proposta 1 da auditoria de frontend (Fabio aprovou em 19/12/2026):
  // módulo ausente não repete o parágrafo de instalação por item. A
  // instrução aparece uma vez, os nomes ficam agrupados e recolhíveis,
  // e os botões ficam fixos no rodapé do cartão.
  const isMissingModule = (p) => /baixa sozinho da pasta (Go Bible|Dicionários) do Drive/.test(String(p.reason || ''))
    && /^(Falta |Foi encontrado o arquivo |O arquivo |O módulo )/.test(String(p.reason || ''));
  const missing = problems.filter(isMissingModule);
  const others = problems.filter((p) => !isMissingModule(p));
  const missingNames = missing.map((p) => String(p.name || '').replace(/^Módulo /, ''));
  const missingHtml = missing.length ? `
      <p><strong>${missing.length} ${Number(missing.length)===1?'aviso':'avisos'}</strong>: faltam módulos neste aparelho.</p>
      <p>Eles baixam sozinhos do Drive quando houver internet; para forçar:
        Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.</p>
      <details class="gb-preflight-group">
        <summary>Módulos faltando <span>${missing.length} ▾</span></summary>
        <p>${missingNames.map(esc).join(' · ')}</p>
      </details>` : '';
  // Mesmo defeito varrido em 25/12/2026 (relatório do Drive gigante):
  // motivo repetido não repete o parágrafo por item — agrupa os
  // nomes pelo motivo, que aparece uma vez só.
  const othersByReason = new Map();
  for (const p of others) {
    const reason = String(p.reason || '');
    if (!othersByReason.has(reason)) othersByReason.set(reason, []);
    othersByReason.get(reason).push(String(p.name || ''));
  }
  const items = [...othersByReason.entries()].map(([reason, names]) => (
    names.length === 1
      ? `<li><strong>${esc(names[0])}</strong> — ${esc(reason)}</li>`
      : `<li><strong>${names.length} itens</strong> — ${esc(reason)}<br>${names.map(esc).join(' · ')}</li>`
  )).join('');
  box.innerHTML = `
    <div class="gb-preflight-card">
      <div class="gb-preflight-scroll">
        <h2>Verificação de abertura</h2>
        <p>${errors.length ? `${errors.length} ${Number(errors.length)===1?'erro':'erros'}` : 'Nenhum erro'}`
    + `${warnings.length ? ` e ${warnings.length} ${Number(warnings.length)===1?'aviso':'avisos'}` : ''} `
    + `ao testar as funções e pré-carregar os recursos:</p>
        ${missingHtml}
        ${items ? `<ul>${items}</ul>` : ''}
        ${note ? `<p>${esc(note)}</p>` : ''}
        <p data-gb-copy-status role="status" style="min-height:1.2em;margin:8px 0 0"></p>
      </div>
      <div class="gb-preflight-actions">
        <button type="button" data-gb-copy>Copiar</button>
        <button type="button" data-gb-retry>Tentar de novo</button>
        <button type="button" data-gb-close>Fechar</button>
      </div>
    </div>`;
  document.body.appendChild(box);
  // Copiar a mensagem completa (pedido do Fabio, 18/12/2026) para colar
  // na conversa: área de transferência nativa do aparelho primeiro (é o
  // caminho que funciona no WebView do Capacitor), depois
  // navigator.clipboard e, por último, execCommand.
  const reportText = [
    'Verificação de abertura — Go Bible',
    `${errors.length ? `${errors.length} ${Number(errors.length)===1?'erro':'erros'}` : 'Nenhum erro'}`
      + `${warnings.length ? ` e ${warnings.length} ${Number(warnings.length)===1?'aviso':'avisos'}` : ''} `
      + 'ao testar as funções e pré-carregar os recursos:',
    ...(missing.length ? [
      `${missing.length} ${Number(missing.length)===1?'módulo':'módulos'} faltando neste aparelho. `
        + 'Eles baixam sozinhos do Drive quando houver internet.',
      `Módulos faltando: ${missingNames.join(' · ')}`
    ] : []),
    ...[...othersByReason.entries()].map(([reason, names]) => (
      names.length === 1
        ? `- ${names[0]} — ${reason}`
        : `- ${names.length} itens — ${reason}: ${names.join(' · ')}`)),
    ...(note ? [note] : [])
  ].join('\n');
  const copyBtn = box.querySelector('[data-gb-copy]');
  const copyStatus = box.querySelector('[data-gb-copy-status]');
  copyBtn.addEventListener('click', async () => {
    let copied = false;
    try {
      if (nativeBridge && typeof nativeBridge.writeClipboard === 'function') {
        const res = await nativeBridge.writeClipboard(reportText);
        copied = Boolean(res && res.ok);
      }
    } catch (err) { /* tenta o próximo caminho */ }
    if (!copied) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(reportText);
          copied = true;
        }
      } catch (err) { /* tenta o próximo caminho */ }
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = reportText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch (err) { copied = false; }
    }
    copyBtn.textContent = copied ? 'Copiado ✓' : 'Copiar';
    copyStatus.textContent = copied
      ? 'Mensagem copiada. É só colar na conversa.'
      : 'Não foi possível copiar automaticamente. O relatório continua aqui para você ler ou fotografar.';
  });
  box.querySelector('[data-gb-close]').addEventListener('click', () => box.remove());
  box.querySelector('[data-gb-retry]').addEventListener('click', () => {
    box.remove();
    if (typeof onRetry === 'function') onRetry();
  });
}

/**
 * hooks: { openWorkspace(id), openExegesis(tab), openVisualStudio(tab),
 *          openTools(tab), openSettings(tab), closeSettings(),
 *          captureState(), restoreState(state), restore(), isSplitPane(),
 *          onQuickStartEnter({navStarted, preloadDone}),
 *          onQuickStartBackgroundReady() }
 * No segundo lado da divisão não roda (o principal já testou/pré-carregou).
 * Chamada repetida na mesma abertura devolve a mesma promessa: nunca
 * duplica verificações.
 */
let startupPreflightPromise = null;

export function runStartupPreflight(hooks) {
  if (startupPreflightPromise) return startupPreflightPromise;
  startupPreflightPromise = runStartupPreflightOnce(hooks);
  return startupPreflightPromise;
}

async function runStartupPreflightOnce(hooks) {
  const problems = [];
  const seen = new Set();
  const addProblem = (level, name, reason) => {
    const key = `${name}|${reason}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ level, name, reason });
  };

  if (hooks.isSplitPane && hooks.isSplitPane()) {
    hideSplash();
    return { problems, tested: 0, skipped: 'split-pane' };
  }

  const captured = [];
  const onError = (ev) => { captured.push(String(ev.message || 'erro de execução')); };
  const onRejection = (ev) => {
    const r = ev.reason;
    captured.push(String((r && r.message) || r || 'promessa rejeitada'));
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  // Relógio de visibilidade: o trabalho NÃO espera o aplicativo ficar
  // visível. Com o serviço rodando, os prazos vencem por relógio de
  // verdade pelo batimento nativo; sem ele, este relógio faz o prazo
  // contar só tempo visível, sem "tempo limite" falso ao voltar. A
  // saída da imagem continua esperando o aplicativo ficar visível.
  const clock = createVisibilityClock(() => ensureSplashPainted());

  // Início rápido (Fabio, 22/12/2026 às 19:25): a escolha pode ter sido
  // feita antes de este módulo carregar (botão na primeira pintura,
  // index.html) ou chegar pelo evento durante a verificação. Entrar
  // libera a tela e a memória de áreas na hora — menos no meio dos
  // testes que abrem telas: aí a tela em andamento termina, a área dele
  // é restaurada e só então a imagem sai, para ele nunca cair numa tela
  // de teste. A parte sem tela continua em segundo plano.
  let quickRequested = Boolean(window.__gbQuickStartRequested);
  let quickEntered = false;
  let quickScreenTestsSkipped = false;
  let preloadDone = false;
  let navStarted = false;
  let phase = 'starting';
  const enterQuickStart = () => {
    if (quickEntered) return;
    quickEntered = true;
    hideSplash();
    try {
      if (typeof hooks.onQuickStartEnter === 'function') {
        hooks.onQuickStartEnter({ navStarted, preloadDone });
      }
    } catch (err) {
      appLogger.warn('PREFLIGHT', 'início rápido', err);
    }
  };
  const onQuickStart = () => {
    quickRequested = true;
    // Resposta síncrona ao botão: quem esconde a imagem é daqui, no
    // momento certo (index.html só esconde se ninguém responder).
    window.__gbQuickStartHandled = true;
    if (phase === 'nav' || phase === 'restore') return;
    enterQuickStart();
  };
  window.addEventListener('gb-quick-start', onQuickStart);
  if (quickRequested) enterQuickStart();

  const cleanupListeners = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('gb-quick-start', onQuickStart);
    clock.dispose();
  };

  // Módulos que a pré-carga confirmou ausentes/danificados neste
  // aparelho: tela que depende deles não é aberta no teste (abrir
  // só repetia o aviso e, sem o módulo, a montagem podia esperar o
  // prazo inteiro). O aviso do módulo já entra na pré-carga; as
  // telas puladas viram um aviso agrupado só.
  const unavailableModules = new Set();
  const preloadSteps = [];
  for (const [id, keys] of Object.entries(EBAPP_KEYS)) {
    const spec = EBAPP_SPECS[id] || {};
    preloadSteps.push({
      name: `Módulo ${spec.fileName || id}`,
      run: async () => {
        for (const key of keys) {
          // Motivo real, nunca "faltando" para módulo registrado: o
          // carregador distingue ausente, formato errado e danificado
          // (UBSOpenLicense registrado gerava aviso falso em 18/12/2026
          // porque o manifesto em markdown não parseava como JSON).
          let failure = null;
          const data = await loadEbAppJson(id, key).catch((err) => { failure = err; return null; });
          if (!data) {
            unavailableModules.add(id);
            addProblem('warning', `Módulo ${spec.fileName || id}`,
              (failure && failure.message) || ebappMissingMessage(id));
            return;
          }
        }
      }
    });
  }
  preloadSteps.push(
    { name: 'Pessoas e Genealogia', run: async () => { if (!(await ensureTheographicPeopleLoaded())) addProblem('warning', 'Pessoas e Genealogia', ebappMissingMessage('pessoas')); } },
    { name: 'Eventos e Linha do Tempo', run: async () => { if (!(await ensureTheographicEventsLoaded())) addProblem('warning', 'Eventos e Linha do Tempo', ebappMissingMessage('eventos')); } },
    { name: 'Geografia Bíblica (lugares)', run: async () => { if (!(await ensureBiblePlacesLoaded())) addProblem('warning', 'Geografia Bíblica', ebappMissingMessage('geografia')); } },
    { name: 'Camadas geográficas e rotas', run: async () => { await ensureAllGeoLayersLoaded(); } },
    { name: 'Fotos Aéreas Históricas', run: async () => { if (!(await ensureAerialPhotosLoaded())) addProblem('warning', 'Fotos Aéreas', ebappMissingMessage('fotos-aereas')); } },
    { name: 'Referências Cruzadas', run: async () => { if (!(await ensureXrefManifestLoaded())) addProblem('warning', 'Referências Cruzadas', ebappMissingMessage('referencias-cruzadas')); } },
    { name: 'Ocupação Arqueológica', run: async () => { if (!(await ensureOccupationLoaded())) addProblem('warning', 'Ocupação Arqueológica', ebappMissingMessage('ocupacao-arqueologica')); } },
    {
      name: 'Biblioteca (índice e facetas)',
      timeoutMs: LIBRARY_STEP_TIMEOUT_MS,
      run: async () => {
        // Resumo e facetas são consultas independentes: em paralelo,
        // não em fila (vistoria de desempenho, 20/12/2026).
        await Promise.all([
          getLibrarySummary(),
          getLibraryFacets('titles').catch(() => []),
          getLibraryFacets('folders').catch(() => [])
        ]);
      }
    },
    { name: 'Texto Original (estado da base)', run: async () => { await getMaculaStatus(); } },
    {
      name: 'Modo Púlpito (conversão em blocos)',
      run: async () => {
        const mod = await import('../ui/pulpit-mode-view.js');
        mod.pulpitSelfTest();
      }
    },
    {
      name: 'Saúde da Biblioteca (duplicatas inteligentes)',
      run: async () => {
        const mod = await import('../formats/library-health-service.js');
        mod.libraryHealthSelfTest();
      }
    },
    {
      name: 'Lousa Caneta (exportação vetorial)',
      run: async () => {
        const mod = await import('../formats/stylus-canvas-store.js');
        mod.stylusCanvasSelfTest();
      }
    },
    {
      name: 'Mural Visual (cartões, traços e setas)',
      run: async () => {
        const mod = await import('../formats/study-mural-store.js');
        mod.studyMuralSelfTest();
      }
    },
    {
      name: 'Viagens Guiadas (42 rotas e paradas)',
      run: async () => {
        const mod = await import('../formats/guided-journeys-service.js');
        const result = mod.guidedJourneysSelfTest();
        if (!result.ok) {
          const failed = result.checks.filter((item) => !item.ok).map((item) => item.name).join('; ');
          throw new Error(`Catálogo de viagens inconsistente: ${failed}`);
        }
      }
    },
    {
      name: 'Harmonia do AT (catálogo de paralelos)',
      run: async () => {
        const mod = await import('../formats/ot-harmony-service.js');
        mod.otHarmonySelfTest();
      }
    },
    {
      name: 'Fontes e módulos registrados',
      run: async () => {
        if (nativeBridge.isNative()) await nativeBridge.listModules();
      }
    }
  );

  const navSteps = [];
  const nav = (name, open, requires = []) => navSteps.push({ name, open, requires });
  nav('Bíblia', () => hooks.openWorkspace('bible'));
  nav('Comentários', () => hooks.openWorkspace('commentary'));
  nav('Dicionário', () => hooks.openWorkspace('dictionary'));
  nav('Biblioteca', () => hooks.openWorkspace('library'));
  for (const [tab, label] of [
    ['macula', 'Estudo · Texto Original'],
    ['contexto-palavra', 'Estudo · Contexto da Palavra'],
    ['fontes-originais', 'Estudo · Fontes Originais'],
    ['renderizacoes', 'Estudo · Renderizações'],
    ['frase-discurso', 'Estudo · Frase e Discurso'],
    ['construcoes-gramaticais', 'Estudo · Construções Gramaticais'],
    ['conectivos', 'Estudo · Conectivos'],
    ['sintaxe-pontuacao', 'Estudo · Sintaxe e Pontuação'],
    ['variantes-impacto', 'Estudo · Variantes e Impacto'],
    ['historia-leitura', 'Estudo · História da Leitura'],
    ['leitor-manuscrito', 'Estudo · Leitor de Manuscrito'],
    ['biografia-palavra', 'Estudo · Biografia da Palavra'],
    ['perguntas-traducao', 'Estudo · Perguntas de Tradução'],
    ['variantes-versoes', 'Estudo · Variantes e Versões'],
    ['referencias', 'Estudo · Referências'],
    ['notes', 'Estudo · Notas'],
    ['study', 'Estudo · Editor de Texto'],
    ['lousa-caneta', 'Estudo · Lousa Caneta'],
    ['mural-visual', 'Estudo · Mural Visual'],
    ['raizes-jogos', 'Estudo · Raízes e Jogos'],
    ['tempos-aspecto', 'Estudo · Tempos e Aspecto'],
    ['at-lxx-nt', 'Estudo · AT × LXX × NT'],
    ['perfil-traducao', 'Estudo · Perfil da Tradução'],
    ['dossie-passagem', 'Estudo · Dossiê da Passagem']
  ]) nav(label, () => hooks.openExegesis(tab));
  const VISUAL_TAB_MODULES = {
    atlas: ['geografia'],
    harmony: ['conteudo-visual'], 'harmonia-at': ['conteudo-visual'],
    parables: ['conteudo-visual'], miracles: ['conteudo-visual'],
    feasts: ['conteudo-visual'], converter: ['conteudo-visual'],
    semantic: ['nave-topicos'], marmorto: ['mar-morto'],
    consulta: ['consulta-ult-ust', 'alinhamentos-jfa11'],
    sankey: ['sankey-secoes'], 'moedas-fotos': ['moedas-fotos-museus'],
    estradas: ['estradas-lugares-antigos'], 'christian-pure': ['christian-pure'],
    'sentido-citacao': ['fundacao-semantica'],
    'agricultura-calendario': ['clima-agricola'],
    'templo-camadas': ['templo-camadas']
  };
  for (const [tab, label] of [
    ['words', 'Estúdio Visual · Palavras e Nuvem'],
    ['macula', 'Estúdio Visual · Texto Original'],
    ['translations', 'Estúdio Visual · Traduções'],
    ['atlas', 'Estúdio Visual · Atlas'],
    ['arcs', 'Estúdio Visual · Arcos'],
    ['compare', 'Estúdio Visual · Comparar'],
    ['xray', 'Estúdio Visual · Raio-X'],
    ['cooc', 'Estúdio Visual · Coocorrência'],
    ['numq', 'Estúdio Visual · Números e Perguntas'],
    ['harmony', 'Estúdio Visual · Harmonia'],
    ['harmonia-at', 'Estúdio Visual · Harmonia do AT'],
    ['parables', 'Estúdio Visual · Parábolas'],
    ['miracles', 'Estúdio Visual · Milagres'],
    ['oracoes-canticos', 'Estúdio Visual · Orações e Cânticos'],
    ['aliancas-promessas', 'Estúdio Visual · Alianças e Promessas'],
    ['prophecies', 'Estúdio Visual · Profecias'],
    ['feasts', 'Estúdio Visual · Festas'],
    ['converter', 'Estúdio Visual · Conversor de Medidas'],
    ['semantic', 'Estúdio Visual · Índice Tópico de Nave'],
    ['sacrifices', 'Estúdio Visual · Sacrifícios'],
    ['mandamentos', 'Estúdio Visual · 613 Mandamentos'],
    ['marmorto', 'Estúdio Visual · Mar Morto'],
    ['consulta', 'Estúdio Visual · Consulta e Alinhamentos'],
    ['sankey', 'Estúdio Visual · Sankey de Seções'],
    ['moedas-fotos', 'Estúdio Visual · Moedas e Museus'],
    ['estradas', 'Estúdio Visual · Estradas e Lugares Antigos'],
    ['christian-pure', 'Estúdio Visual · Céu e Calendário Antigo'],
    ['grafo', 'Estúdio Visual · Grafo de Conhecimento'],
    ['concordancia-biblioteca', 'Estúdio Visual · Concordância da Biblioteca'],
    ['sentido-citacao', 'Estúdio Visual · Sentido e Citação'],
    ['busca-construcao', 'Estúdio Visual · Busca por Construção'],
    ['estrutura-retorica', 'Estúdio Visual · Estrutura Retórica'],
    ['mapa-argumento', 'Estúdio Visual · Mapa de Argumento'],
    ['rede-catena', 'Estúdio Visual · Rede da Catena'],
    ['rede-pessoas', 'Estúdio Visual · Rede de Pessoas'],
    ['agricultura-calendario', 'Estúdio Visual · Agricultura e Calendário'],
    ['dinheiro-poder-compra', 'Estúdio Visual · Dinheiro e Poder de Compra'],
    ['templo-camadas', 'Estúdio Visual · Templo em Camadas'],
    ['hapax-exclusivos', 'Estúdio Visual · Hapax e Exclusivos'],
    ['ecos-lexicais', 'Estúdio Visual · Ecos Lexicais'],
    ['linha-teologica', 'Estúdio Visual · Linha Teológica'],
    ['radar-divergencia', 'Estúdio Visual · Radar de Divergência'],
    ['comentarios-paralelos', 'Estúdio Visual · Comentários Paralelos'],
    ['todos-dicionarios', 'Estúdio Visual · Todos os Dicionários'],
    ['mapa-estudos', 'Estúdio Visual · Mapa dos Meus Estudos'],
    ['planos-leitura', 'Estúdio Visual · Planos de Leitura'],
    ['pessoas-lugares', 'Estúdio Visual · Pessoas e Lugares'],
    ['cronologia-paralela', 'Estúdio Visual · Cronologia Paralela'],
    ['realia-capitulo', 'Estúdio Visual · Realia do Capítulo'],
  ]) nav(label, () => hooks.openVisualStudio(tab), VISUAL_TAB_MODULES[tab] || []);
  nav('Mapas', () => hooks.openWorkspace('maps'), ['geografia']);
  nav('Fotos e Ilustrações', () => hooks.openWorkspace('photos'), ['fotos-aereas']);
  nav('Linha do Tempo', () => hooks.openWorkspace('timeline'), ['eventos']);
  nav('Personagens', () => hooks.openWorkspace('people'), ['pessoas']);
  nav('Assistente de IA', () => hooks.openWorkspace('gemini_ai'));
  for (const [tab, label] of [
    ['explorer', 'Ferramentas · Explorador'],
    ['epub_pdf', 'Ferramentas · EPUB para PDF'],
    ['translate', 'Ferramentas · Tradutor de Documentos']
  ]) nav(label, () => hooks.openTools(tab));
  nav('Pesquisa', () => hooks.openWorkspace('search'));
  nav('Harpa Cristã', () => hooks.openWorkspace('harpa'), ['harpa-crista']);
  for (const [tab, label] of [
    ['sources', 'Configurações · Fontes'],
    ['priorities', 'Configurações · Prioridades'],
    ['gemini', 'Configurações · Assistente IA'],
    ['gcloud', 'Configurações · Google Cloud'],
    ['data', 'Configurações · Dados e Offline'],
    ['modules', 'Configurações · Módulos'],
    ['system', 'Configurações · Sistema'],
    ['manual', 'Configurações · Manual']
  ]) nav(label, () => hooks.openSettings(tab));

  // Total cai para o que realmente vai rodar se o início rápido pular
  // os testes de tela: progresso/notificação não contam pulado como feito.
  let total = preloadSteps.length + navSteps.length;
  let done = 0;
  let modulesFingerprint = null;
  const checkpointDoneNames = new Set();
  let currentLabel = 'Verificando e pré-carregando';
  const tick = (label, { checkpoint = true } = {}) => {
    done += 1;
    currentLabel = label;
    // Checkpoint a cada passo: se o Android encerrar o processo no
    // meio, a próxima abertura retoma daqui (mesma versão/módulos).
    // Passo pulado pelo disjuntor de prazos não entra: não foi
    // verificado e a próxima abertura tenta de novo.
    if (checkpoint) {
      checkpointDoneNames.add(label);
      savePreflightCheckpoint(modulesFingerprint, checkpointDoneNames, problems);
    }
    if (quickRequested && !navStarted) total = preloadSteps.length;
    setSplashProgress(done, total, label);
    updatePreflightService(done, total, label);
  };

  // Batimento nativo (MainActivity, 1s fora de foco): vence os prazos
  // por relógio de verdade e mantém a notificação com o progresso atual
  // mesmo se um passo demorar. Instalado antes de iniciar o serviço e
  // retirado ao fim, restaurando o que houvesse antes.
  const previousBackgroundTick = window.__gbBackgroundTick;
  let lastTickNotifyAt = 0;
  window.__gbBackgroundTick = () => {
    backgroundTick();
    const now = Date.now();
    if (now - lastTickNotifyAt >= 5000) {
      lastTickNotifyAt = now;
      updatePreflightService(done, total, currentLabel);
    }
  };
  const removeBackgroundTick = () => {
    if (previousBackgroundTick) window.__gbBackgroundTick = previousBackgroundTick;
    else delete window.__gbBackgroundTick;
  };

  // Sem tocar no início rápido, a imagem de abertura FICA até concluir
  // (pedido do Fabio, 18/12/2026). O serviço dedicado mantém a
  // verificação rodando se ele sair para outro aplicativo no meio; sem
  // ele, ela segue atrás da imagem — ou em segundo plano, se ele já
  // entrou pelo início rápido — e pode pausar fora de foco: aviso
  // honesto no relatório, sem travar.
  setSplashProgress(0, total, 'Verificando e pré-carregando');
  let serviceStarted = false;
  try {
    const service = await startPreflightService(total);
    serviceStarted = Boolean(service && service.ok);
    if (serviceStarted && quickEntered) {
      updatePreflightService(done, total,
        'Início rápido · verificando em segundo plano');
    }
    if (!serviceStarted && nativeBridge.isNative && nativeBridge.isNative()) {
      addProblem('warning', 'Verificação em segundo plano',
        'O Android não deixou manter a verificação rodando fora do aplicativo. '
        + 'Ela continua, mas pode pausar se você sair '
        + 'para outro aplicativo e retomar ao voltar.');
    }
  } catch (err) {
    appLogger.warn('PREFLIGHT', 'serviço da verificação', err);
  }

  // Com o serviço rodando, prazo é relógio de verdade acordado pelo
  // batimento nativo: passo travado fora de foco vence o prazo e a
  // verificação anda, em vez de ficar parada onde o Fabio saiu. Sem o
  // serviço, prazo só em tempo visível, como antes (sem falso limite).
  const raceStep = (promise, ms, label) => (serviceStarted
    ? withRealTimeout(promise, ms, label)
    : withActiveTimeout(clock, promise, ms, label));
  const waitStep = (ms) => (serviceStarted
    ? waitRealMs(ms)
    : new Promise((resolve) => { window.setTimeout(resolve, ms); }));

  try {
    phase = 'organize';
    // Organizar EstudoBiblico/Download ANTES de testar os módulos, atrás da
    // imagem (só essa pasta; nunca o Downloads do Android — regra do Fabio).
    // Prazo pelo raceStep: relógio de verdade com o serviço rodando.
    if (nativeBridge.isNative && nativeBridge.isNative()) {
      try {
        const org = await raceStep(
          nativeBridge.processDownloadInbox(), 60000,
          'organizar módulos baixados');
        if (org && org.permissionRequired) {
          addProblem('warning', 'Permissão de arquivos',
            'O aplicativo está sem permissão de acesso a todos os arquivos, '
            + 'então não consegue procurar os módulos baixados nem ler as pastas de módulos. '
            + 'Conceda em Configurações do Android > Aplicativos > Go Bible > Permissões > Arquivos e mídia (acesso a todos os arquivos) e toque em "Tentar de novo".');
        }
        const orgErrors = org && Array.isArray(org.organizeErrors) ? org.organizeErrors : [];
        for (const message of orgErrors.slice(0, 5)) {
          addProblem('warning', 'Organizar módulos baixados', String(message));
        }
        if (org && org.applicationsRejected) {
          addProblem('warning', 'Módulos de Aplicações não registrados',
            `Estão na pasta de Aplicações mas não entraram no registro. Motivo por arquivo: ${org.applicationsRejected}.`);
        }
      } catch (err) {
        appLogger.warn('PREFLIGHT', 'organizar módulos baixados', err);
        addProblem('warning', 'Organizar módulos baixados', friendlyReason(err));
      }
    }

    // Impressão digital depois de organizar: módulo novo baixado já
    // entrou no registro e muda a impressão, forçando a verificação
    // completa nesta abertura. Sem conseguir listar, sem cache.
    try {
      const listed = await raceStep(
        nativeBridge.listModules(), STEP_TIMEOUT_MS,
        'Fontes e módulos registrados');
      modulesFingerprint = fingerprintModules(listed && listed.modules);
    } catch (err) {
      appLogger.warn('PREFLIGHT', 'impressão digital dos módulos', err);
      modulesFingerprint = null;
    }

    if (problems.length === 0 && preflightCacheValid(modulesFingerprint)) {
      // Mesma versão, mesmos módulos, verificação completa sem erro
      // há menos de 24h: entra direto na tela restaurada. Sem
      // pré-cargas (menos memória residente = menos chance de o
      // Android encerrar em segundo plano) e sem testes de tela.
      phase = 'cached';
      clearPreflightCheckpoint();
      appLogger.info('PREFLIGHT',
        'Verificação reaproveitada do cache (mesma versão e módulos, menos de 24h): entrada direta.');
      setSplashProgress(total, total, 'Verificação reaproveitada');
      if (serviceStarted) {
        serviceStarted = false;
        await stopPreflightService();
      }
      await clock.waitUntilVisible();
      hideSplash();
      return { problems, tested: 0, cached: true,
        quickStart: quickEntered, screenTestsSkipped: false };
    }

    // Retomada: verificação anterior interrompida (processo encerrado)
    // com mesma versão/módulos há menos de 2h — passos já concluídos
    // não repetem e os problemas já achados voltam para o relatório.
    const checkpoint = readPreflightCheckpoint(modulesFingerprint);
    if (checkpoint && checkpoint.doneNames.size) {
      for (const name of checkpoint.doneNames) checkpointDoneNames.add(name);
      for (const p of checkpoint.problems) {
        if (p && p.name) addProblem(p.level === 'error' ? 'error' : 'warning',
          String(p.name), String(p.reason || ''));
      }
      appLogger.info('PREFLIGHT',
        `Verificação retomada do checkpoint: ${checkpoint.doneNames.size} passos já concluídos não repetem.`);
    }

    phase = 'preload';
    // Pré-carga com paralelismo limitado (memória do Legion Y700). Os
    // passos rodam também fora de foco (serviço + batimento nativo) e
    // passo concluído nunca repete. Com o início rápido, o paralelismo
    // cai para um passo por vez depois dos já em andamento: a verificação
    // continua em segundo plano sem disputar a tela com o uso dele.
    // Celular (A55, Fabio 25/12/2026): um passo por vez desde o início.
    // O perfil de 3 trabalhadores era do tablet; no celular, três
    // pré-cargas simultâneas (módulos .ebapp parseados + índices) somam
    // o pico de memória justamente antes dos testes de tela, e o
    // processo é o primeiro candidato do Android a encerrar em
    // segundo plano — defeito particular nosso, não do aparelho.
    const isPhoneProfile = typeof document !== 'undefined'
      && document.documentElement.classList.contains('gb-phone');
    let nextPreload = 0;
    const workers = Array.from(
      { length: isPhoneProfile ? 1 : 3 }, async (_, workerIndex) => {
      while (nextPreload < preloadSteps.length) {
        if (quickRequested && workerIndex > 0) return;
        const step = preloadSteps[nextPreload];
        nextPreload += 1;
        if (checkpointDoneNames.has(step.name)) { tick(step.name); continue; }
        currentLabel = step.name;
        setSplashProgress(done, total, step.name);
        updatePreflightService(done, total, step.name);
        try {
          await raceStep(step.run(), step.timeoutMs || STEP_TIMEOUT_MS, step.name);
        } catch (err) {
          appLogger.warn('PREFLIGHT', step.name, err);
          addProblem('error', step.name, friendlyReason(err));
        }
        tick(step.name);
      }
    });
    await Promise.all(workers);
    preloadDone = true;
    if (quickEntered) {
      // Organização e pré-cargas terminaram: as tarefas de fundo do
      // aplicativo (inbox, sincronização, atualização) podem começar sem
      // disputar com a verificação, mesmo com ele já usando o aplicativo.
      try {
        if (typeof hooks.onQuickStartBackgroundReady === 'function') {
          hooks.onQuickStartBackgroundReady();
        }
      } catch (err) {
        appLogger.warn('PREFLIGHT', 'início rápido: tarefas de fundo', err);
      }
    }

    if (quickRequested) {
      // Ele já entrou: os testes que abrem cada tela não rodam por cima
      // do uso dele nesta abertura. Capturar estado aqui suspenderia a
      // memória de áreas de novo — não capturar.
      quickScreenTestsSkipped = navSteps.length > 0;
      total = done;
    } else {
    // Portão de memória (celular): as pré-cargas acabaram de encher os
    // caches pesados e os testes de tela vão montar o DOM de ~96
    // telas em sequência. Somar os dois é o pico que derruba o
    // processo no A55. Soltar o regenerável agora; cada tela de teste
    // recarrega só o que ela mesma usa, sob demanda.
    if (isPhoneProfile && typeof window.__gbClearHeavyCaches === 'function') {
      try { window.__gbClearHeavyCaches(); } catch (err) { /* idem */ }
    }
    phase = 'nav';
    navStarted = true;
    // Navegação real em cada área, atrás da imagem de abertura: o Fabio
    // não vê as telas de teste nem precisa esperar ociosidade. A montagem
    // (DOM) continua fora de foco com o batimento nativo; a pintura da
    // tela oculta só volta ao reabrir. Ao fim, restaura área/memória/passagem
    // de antes — ele entra onde estava, nunca numa tela de teste.
    let capturedState = null;
    try {
      capturedState = typeof hooks.captureState === 'function'
        ? hooks.captureState() : null;
    } catch (err) { capturedState = null; }

    let consecutiveNavTimeouts = 0;
    const skippedMissingModuleScreens = [];
    const skippedBreakerScreens = [];
    for (let navIndex = 0; navIndex < navSteps.length; navIndex += 1) {
      const step = navSteps[navIndex];
      if (checkpointDoneNames.has(step.name)) { tick(step.name); continue; }
      // Tela cujo módulo a pré-carga confirmou ausente: não abrir.
      // O aviso do módulo já está no relatório; abrir repetia o
      // aviso e podia esperar o prazo inteiro sem o dado.
      if ((step.requires || []).some((id) => unavailableModules.has(id))) {
        skippedMissingModuleScreens.push(step.name);
        tick(step.name);
        continue;
      }
      if (consecutiveNavTimeouts >= NAV_TIMEOUT_BREAKER) {
        skippedBreakerScreens.push(step.name);
        tick(step.name, { checkpoint: false });
        continue;
      }
      currentLabel = step.name;
      setSplashProgress(done, total, step.name);
      updatePreflightService(done, total, step.name);
      const before = captured.length;
      try {
        // Abertura com prazo: sem ele, uma tela esperando pintura/rAF da
        // página oculta travava a verificação inteira fora de foco
        // (111/150 em 20/12/2026). Vencido o prazo, registra e anda;
        // vencido de novo em seguida, o disjuntor encerra a fila.
        await raceStep(step.open(),
          consecutiveNavTimeouts ? NAV_TIMEOUT_AFTER_TIMEOUT_MS : NAV_TIMEOUT_MS,
          step.name);
        consecutiveNavTimeouts = 0;
        // Espera entre telas pelo batimento nativo fora de foco: o
        // setTimeout da página oculta é estrangulado pelo Chromium.
        await waitStep(NAV_SETTLE_MS);
        const fresh = captured.slice(before);
        if (fresh.length) {
          appLogger.warn('PREFLIGHT', step.name, fresh.join(' | '));
          addProblem('error', step.name, friendlyReason(fresh[0]));
        }
      } catch (err) {
        appLogger.warn('PREFLIGHT', step.name, err);
        addProblem('error', step.name, friendlyReason(err));
        if (/tempo limite/i.test(String((err && err.message) || err))) {
          consecutiveNavTimeouts += 1;
        } else {
          consecutiveNavTimeouts = 0;
        }
      }
      tick(step.name);
      if (quickRequested) {
        // Toque no meio dos testes de tela: esta tela terminou, as
        // restantes ficam para a próxima abertura sem início rápido.
        quickScreenTestsSkipped = navIndex < navSteps.length - 1;
        total = done;
        break;
      }
    }

    if (skippedMissingModuleScreens.length) {
      addProblem('warning', 'Telas não testadas sem módulo',
        `${skippedMissingModuleScreens.length} tela(s) dependem de módulo que falta neste aparelho `
        + 'e não foram abertas no teste; elas abrem com o aviso do módulo e o módulo baixa sozinho do Drive: '
        + skippedMissingModuleScreens.join('; '));
    }
    if (skippedBreakerScreens.length) {
      addProblem('warning', 'Testes de tela interrompidos',
        `Duas telas seguidas não responderam no prazo, então ${skippedBreakerScreens.length} tela(s) `
        + 'não foram testadas nesta abertura, em vez de esperar o prazo de cada uma. '
        + 'A próxima abertura tenta de novo.');
    }

    phase = 'restore';
    try {
      if (hooks.closeSettings) hooks.closeSettings();
      if (capturedState && typeof hooks.restoreState === 'function') {
        await hooks.restoreState(capturedState);
      } else if (typeof hooks.restore === 'function') {
        await hooks.restore();
      }
    } catch (err) {
      appLogger.warn('PREFLIGHT', 'restaurar área inicial', err);
      addProblem('error', 'Restaurar área inicial', friendlyReason(err));
    }
    // Área dele restaurada: agora sim o início rápido entra, sem cair
    // numa tela de teste. Sem toque, nada muda.
    if (quickRequested) enterQuickStart();
    }

    phase = 'diagnostic';
    // Diagnóstico quando algum módulo de Aplicações faltar: pastas
    // procuradas, o que foi encontrado nelas e quantos estão registrados —
    // a captura mostra a causa, sem adivinhação.
    if (problems.some((p) => /\.ebapp|Módulo/.test(p.name))
        && nativeBridge.isNative && nativeBridge.isNative()
        && typeof nativeBridge.diagnoseEbAppModules === 'function') {
      try {
        const diag = await raceStep(
          nativeBridge.diagnoseEbAppModules(), STEP_TIMEOUT_MS,
          'diagnóstico de módulos');
        if (diag) {
          const folders = Array.isArray(diag.folders) ? diag.folders : [];
          const parts = folders.map((f) => {
            const files = Array.isArray(f.moduleFiles) ? f.moduleFiles : [];
            const state = !f.exists ? 'não existe' : (!f.canRead ? 'sem permissão de leitura' : 'legível');
            return `${f.path} (${state}; ${files.length ? files.join(', ') : 'nenhum arquivo de módulo'})`;
          });
          addProblem('warning', 'Diagnóstico de módulos',
            `Permissão de todos os arquivos: ${diag.storageAccess ? 'concedida' : 'NÃO concedida'}. `
            + `Módulos de Aplicações registrados: ${Number(diag.applicationsRegistered) || 0}. `
            + (diag.applicationsRejected ? `Recusados no registro: ${diag.applicationsRejected}. ` : '')
            + `Pastas procuradas: ${parts.join(' | ')}`);
        }
      } catch (err) {
        appLogger.warn('PREFLIGHT', 'diagnóstico de módulos', err);
      }
    }

    // Concluiu: sem início rápido, a imagem só sai com o aplicativo
    // visível (se ele estiver em outro aplicativo, ao voltar vê a imagem
    // concluir e entrar). Com início rápido, ele já entrou e só o
    // relatório espera o aplicativo visível. Relatório só havendo
    // erro/aviso; tudo certo, silêncio. Tentar de novo recarrega e refaz
    // o pré-voo do zero, como antes.
    // Verificação completa (pré-cargas + testes de tela) sem erro:
    // guarda o cache para as próximas aberturas entrarem direto.
    // Pelo início rápido os testes de tela não rodaram, então não
    // grava — a próxima abertura sem tocar completa e aí sim grava.
    // Com erro também não grava: próxima abertura tenta de novo.
    if (!quickScreenTestsSkipped
        && !problems.some((p) => p.level === 'error')
        && modulesFingerprint) {
      savePreflightCache(modulesFingerprint);
    }
    // Concluiu sem pular testes de tela: checkpoint cumpriu o papel.
    // Pelo início rápido ele fica: próxima abertura sem tocar retoma
    // só os testes de tela que faltaram.
    if (!quickScreenTestsSkipped) clearPreflightCheckpoint();

    phase = 'waiting-visible';
    setSplashProgress(total, total, 'Verificação concluída');
    updatePreflightService(total, total, 'Verificação concluída');
    // Trabalho acabou: serviço/notificação/WakeLock encerram já, mesmo
    // fora de foco. Só a saída da imagem/relatório espera o Fabio voltar.
    if (serviceStarted) {
      serviceStarted = false;
      await stopPreflightService();
    }
    await clock.waitUntilVisible();
    hideSplash();
    if (problems.length) {
      showPreflightReport(problems, () => {
        // Tentar de novo é pedido explícito: ignora o cache uma vez.
        try { window.sessionStorage.setItem(PREFLIGHT_FORCE_KEY, '1'); } catch (err) { /* recarrega mesmo assim */ }
        window.location.reload();
      },
        quickScreenTestsSkipped
          ? 'Você entrou pelo início rápido: a organização e as pré-cargas '
            + 'terminaram em segundo plano, e os testes que abrem cada tela '
            + 'ficam para a próxima abertura sem tocar no botão.'
          : '');
    }
    return { problems, tested: total, quickStart: quickEntered,
      screenTestsSkipped: quickScreenTestsSkipped };
  } finally {
    // Serviço e WakeLock só durante a verificação: libera ao concluir,
    // falhar ou cancelar, sem tocar nas tarefas de IA/auditoria.
    if (serviceStarted) await stopPreflightService();
    // Terminou fora de foco: as pré-cargas encheram os caches pesados
    // e o processo vai ficar parado — soltar o regenerável agora
    // (o sair de foco não limpou porque a verificação estava usando).
    try {
      if (document.visibilityState === 'hidden'
          && typeof window.__gbClearHeavyCaches === 'function') {
        window.__gbClearHeavyCaches();
      }
    } catch (err) { /* limpeza nunca quebra a abertura */ }
    removeBackgroundTick();
    cleanupListeners();
  }
}
