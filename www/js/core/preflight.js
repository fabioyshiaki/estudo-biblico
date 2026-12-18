/**
 * Pré-voo de abertura do Go Bible (pedido do Fabio, 18/12/2026).
 *
 * A splash sai assim que o essencial está montado; o pré-voo continua
 * dentro do aplicativo, com progresso discreto:
 *  1. pré-carrega os recursos (módulos .ebapp, pessoas, eventos, geografia,
 *     fotos aéreas, referências cruzadas, resumo/índice da Biblioteca,
 *     estado do Texto Original e registro de fontes/módulos), nos mesmos
 *     caches que as telas usam — abrir depois não fica em carregamento;
 *  2. navega de verdade em todas as áreas/aplicações/abas (leitores,
 *     Biblioteca, Exegese nas 5 aplicações, Estúdio Visual nas 18 abas,
 *     Mapas, Fotos, Linha do Tempo, Personagens, IA,
 *     Ferramentas, Pesquisa e Configurações nas 9 abas), testando cada
 *     uma com tempo limite por verificação;
 *  3. restaura a área/passagem em que o Fabio estava; havendo
 *     erros/avisos, mostra o resumo na tela do aplicativo (nunca
 *     SQL/stack cru; detalhe técnico só no log).
 *
 * Segundo plano do Android: fora de foco, a WebView e os timers podem ser
 * suspensos — JavaScript não continua só porque uma promessa ficou
 * pendente. Toda espera/prazo aqui é contado em tempo VISÍVEL
 * (visibilitychange + appStateChange do Capacitor): sair no meio congela
 * o relógio da verificação, voltar retoma do mesmo passo e o tempo fora
 * nunca vira "tempo limite" falso. As navegações de teste só rodam em
 * ociosidade: tocar/usar o aplicativo pausa, restaura onde ele estava e
 * retoma do passo seguinte, sem recomeçar nem duplicar. Foreground
 * Service não é usado: exigiria notificação permanente/WakeLock para uma
 * verificação de abertura e, mesmo mantendo o processo vivo, não faz a
 * WebView oculta executar navegação de interface de forma confiável — o
 * comportamento correto é não bloquear a abertura + retomar.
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
import { getLibrarySummary, getLibraryFacets } from '../formats/library-service.js';
import { getMaculaStatus } from '../formats/macula-service.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { appLogger } from './logger.js';

const STEP_TIMEOUT_MS = 12000;
const NAV_SETTLE_MS = 450;
const IDLE_BEFORE_NAV_MS = 6000;
const IDLE_RESUME_MS = 8000;
const IDLE_BEFORE_REPORT_MS = 3000;

const EBAPP_KEYS = {
  mandamentos613: ['dados'],
  'nave-topicos': ['dados'],
  profecias: ['dados'],
  pessoas: ['dados'],
  eventos: ['dados'],
  geografia: ['lugares', 'agua', 'fotos', 'rotas', 'ligados'],
  'fotos-aereas': ['dados'],
  'referencias-cruzadas': ['manifesto'],
  deuterocanonicos: ['dados'],
  epigrafes: ['dados'],
  'conteudo-visual': ['canon', 'converter', 'feasts', 'harmony', 'miracles', 'parables'],
  'introducoes-livros': ['dados']
};

/**
 * Relógio de visibilidade do pré-voo: visibilitychange cobre a WebView e
 * appStateChange (plugin App do Capacitor) cobre sair/voltar do Android.
 * Quem espera não perde o lugar: a promessa fica pendente em segundo plano
 * e resolve ao voltar, sem reiniciar a verificação.
 */
function createVisibilityClock(onVisibleAgain) {
  let visible = typeof document === 'undefined'
    || document.visibilityState !== 'hidden';
  let hiddenSince = visible ? null : Date.now();
  let totalHiddenMs = 0;
  const waiters = new Set();
  const hiddenMsSoFar = () => totalHiddenMs
    + (hiddenSince === null ? 0 : Date.now() - hiddenSince);
  const setVisible = (next) => {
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
        setVisible(Boolean(state && state.isActive)
          && document.visibilityState !== 'hidden');
      });
      if (maybeHandle && typeof maybeHandle.then === 'function') {
        maybeHandle.then((handle) => { appStateHandle = handle; }).catch(() => {});
      } else {
        appStateHandle = maybeHandle;
      }
    }
  } catch (err) { /* sem plugin App: visibilitychange basta */ }
  return {
    isVisible: () => visible,
    waitUntilVisible() {
      if (visible) return Promise.resolve();
      return new Promise((resolve) => { waiters.add(resolve); });
    },
    // Espera contada só com o aplicativo visível: esconder no meio pausa
    // com o restante guardado; voltar continua de onde parou.
    async waitActive(ms) {
      let remaining = Math.max(0, Number(ms) || 0);
      while (remaining > 0) {
        await this.waitUntilVisible();
        const startedAt = Date.now();
        const hiddenAtStart = hiddenMsSoFar();
        await new Promise((resolve) => { window.setTimeout(resolve, remaining); });
        // Timer suspenso em segundo plano pode disparar assim que volta:
        // desconta todo o tempo oculto antes de decidir que o prazo venceu.
        const activeElapsed = (Date.now() - startedAt)
          - (hiddenMsSoFar() - hiddenAtStart);
        if (activeElapsed >= remaining) return;
        remaining -= Math.max(0, activeElapsed);
      }
    },
    dispose() {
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
  return Promise.race([
    Promise.resolve(promise),
    clock.waitActive(ms).then(() => {
      throw new Error(`tempo limite (${Math.round(ms / 1000)}s) em ${label}`);
    })
  ]);
}

function friendlyReason(err) {
  const raw = String((err && err.message) || err || '').trim();
  if (!raw) return 'falha sem detalhe';
  if (/no such table|sqlite|sql/i.test(raw)) return 'o arquivo do módulo não tem o formato esperado';
  if (/tempo limite/i.test(raw)) return raw;
  return raw.length > 180 ? `${raw.slice(0, 180)}…` : raw;
}

function setSplashProgress(done, total, label) {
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
  splash.classList.add('gb-splash--out');
  window.setTimeout(() => { splash.remove(); }, 450);
}

/**
 * Progresso discreto já dentro do aplicativo: pílula pequena embaixo, sem
 * capturar toque — o Fabio usa o aplicativo por cima e tocar pausa as
 * navegações de teste (ver runStartupPreflight).
 */
function showBackgroundProgress() {
  let el = document.getElementById('gb-preflight-progress');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'gb-preflight-progress';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', 'Verificação de abertura em segundo plano');
  el.style.cssText = [
    'position:fixed', 'left:50%', 'transform:translateX(-50%)',
    'bottom:max(14px,env(safe-area-inset-bottom))', 'z-index:99980',
    'width:min(430px,calc(100vw - 28px))', 'pointer-events:none',
    'background:rgba(22,32,48,.88)', 'color:#e8eef7',
    'border:1px solid rgba(232,196,118,.45)', 'border-radius:999px',
    'padding:8px 14px 10px', 'box-shadow:0 8px 24px rgba(0,0,0,.28)',
    'font:12.5px/1.35 system-ui,sans-serif'
  ].join(';');
  el.innerHTML = '<div data-gb-progress-text></div>'
    + '<div style="height:3px;border-radius:2px;margin-top:6px;'
    + 'background:rgba(232,196,118,.25);overflow:hidden">'
    + '<div data-gb-progress-bar style="height:100%;width:0;'
    + 'background:#e8c476;border-radius:2px;transition:width .3s ease"></div></div>';
  document.body.appendChild(el);
  return el;
}

function setBackgroundProgress(done, total, label) {
  const el = showBackgroundProgress();
  const text = el.querySelector('[data-gb-progress-text]');
  const bar = el.querySelector('[data-gb-progress-bar]');
  if (text) {
    text.textContent = label
      ? `Verificando em segundo plano · ${done}/${total} — ${label}`
      : `Verificando em segundo plano · ${done}/${total}`;
  }
  if (bar) bar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
}

function hideBackgroundProgress() {
  const el = document.getElementById('gb-preflight-progress');
  if (el) el.remove();
}

function showPreflightReport(problems, onRetry) {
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
  const items = problems.map((p) => (
    `<li><strong>${esc(p.name)}</strong> — ${esc(p.reason)}</li>`
  )).join('');
  box.innerHTML = `
    <div class="gb-preflight-card">
      <h2>Verificação de abertura</h2>
      <p>${errors.length ? `${errors.length} erro(s)` : 'Nenhum erro'}`
    + `${warnings.length ? ` e ${warnings.length} aviso(s)` : ''} `
    + `ao testar as funções e pré-carregar os recursos:</p>
      <ul>${items}</ul>
      <p data-gb-copy-status role="status" style="min-height:1.2em;margin:8px 0 0"></p>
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
    `${errors.length ? `${errors.length} erro(s)` : 'Nenhum erro'}`
      + `${warnings.length ? ` e ${warnings.length} aviso(s)` : ''} `
      + 'ao testar as funções e pré-carregar os recursos:',
    ...problems.map((p) => `- ${p.name} — ${p.reason}`)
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
 *          onBackgroundReady() }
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

  // Interação do Fabio pausa só as navegações de teste (pré-carga não toma
  // a tela). Voltar do segundo plano também conta como "acabou de chegar":
  // nada de tomar a tela no instante em que ele reabre o aplicativo.
  let lastInteractionAt = Date.now();
  let navRunning = false;
  let navInterrupted = false;
  const clock = createVisibilityClock(() => {
    lastInteractionAt = Date.now();
    if (navRunning) navInterrupted = true;
  });
  const onUserInteraction = (ev) => {
    const target = ev && ev.target;
    if (target && target.closest
      && target.closest('.gb-preflight-report, #gb-preflight-progress')) return;
    lastInteractionAt = Date.now();
    if (navRunning) navInterrupted = true;
  };
  const interactionEvents = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
  for (const type of interactionEvents) {
    window.addEventListener(type, onUserInteraction, { capture: true, passive: true });
  }
  const waitForIdle = async (idleMs) => {
    for (;;) {
      await clock.waitUntilVisible();
      const idleFor = Date.now() - lastInteractionAt;
      if (idleFor >= idleMs) return;
      await clock.waitActive(Math.min(500, idleMs - idleFor));
    }
  };
  const cleanupListeners = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    for (const type of interactionEvents) {
      window.removeEventListener(type, onUserInteraction, { capture: true });
    }
    clock.dispose();
  };

  const preloadSteps = [];
  for (const [id, keys] of Object.entries(EBAPP_KEYS)) {
    const spec = EBAPP_SPECS[id] || {};
    preloadSteps.push({
      name: `Módulo ${spec.fileName || id}`,
      run: async () => {
        for (const key of keys) {
          const data = await loadEbAppJson(id, key).catch(() => null);
          if (!data) {
            addProblem('warning', `Módulo ${spec.fileName || id}`, ebappMissingMessage(id));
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
    {
      name: 'Biblioteca (índice e facetas)',
      run: async () => {
        await getLibrarySummary();
        await getLibraryFacets('titles').catch(() => []);
        await getLibraryFacets('folders').catch(() => []);
      }
    },
    { name: 'Texto Original (estado da base)', run: async () => { await getMaculaStatus(); } },
    {
      name: 'Fontes e módulos registrados',
      run: async () => {
        if (nativeBridge.isNative()) await nativeBridge.listModules();
      }
    }
  );

  const navSteps = [];
  const nav = (name, open) => navSteps.push({ name, open });
  nav('Bíblia', () => hooks.openWorkspace('bible'));
  nav('Comentários', () => hooks.openWorkspace('commentary'));
  nav('Dicionário', () => hooks.openWorkspace('dictionary'));
  nav('Biblioteca', () => hooks.openWorkspace('library'));
  for (const [tab, label] of [
    ['macula', 'Exegese · Texto Original'],
    ['frase-discurso', 'Exegese · Frase e Discurso'],
    ['variantes-versoes', 'Exegese · Variantes e Versões'],
    ['notes', 'Exegese · Notas'],
    ['study', 'Exegese · Estudo']
  ]) nav(label, () => hooks.openExegesis(tab));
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
    ['parables', 'Estúdio Visual · Parábolas'],
    ['miracles', 'Estúdio Visual · Milagres'],
    ['prophecies', 'Estúdio Visual · Profecias'],
    ['feasts', 'Estúdio Visual · Festas'],
    ['converter', 'Estúdio Visual · Conversor de Medidas'],
    ['semantic', 'Estúdio Visual · Índice Tópico de Nave'],
    ['sacrifices', 'Estúdio Visual · Sacrifícios'],
    ['mandamentos', 'Estúdio Visual · 613 Mandamentos']
  ]) nav(label, () => hooks.openVisualStudio(tab));
  nav('Mapas', () => hooks.openWorkspace('maps'));
  nav('Fotos e Ilustrações', () => hooks.openWorkspace('photos'));
  nav('Linha do Tempo', () => hooks.openWorkspace('timeline'));
  nav('Personagens', () => hooks.openWorkspace('people'));
  nav('Assistente de IA', () => hooks.openWorkspace('gemini_ai'));
  for (const [tab, label] of [
    ['explorer', 'Ferramentas · Explorador'],
    ['epub_pdf', 'Ferramentas · EPUB para PDF'],
    ['mysword', 'Ferramentas · Criador MySword'],
    ['translate', 'Ferramentas · Tradutor de Documentos']
  ]) nav(label, () => hooks.openTools(tab));
  nav('Pesquisa', () => hooks.openWorkspace('search'));
  for (const [tab, label] of [
    ['reading', 'Configurações · Leitura'],
    ['sources', 'Configurações · Fontes'],
    ['priorities', 'Configurações · Prioridades'],
    ['gemini', 'Configurações · Assistente IA'],
    ['gcloud', 'Configurações · Google Cloud'],
    ['data', 'Configurações · Dados e Offline'],
    ['modules', 'Configurações · Módulos'],
    ['system', 'Configurações · Sistema'],
    ['manual', 'Configurações · Manual']
  ]) nav(label, () => hooks.openSettings(tab));

  const total = preloadSteps.length + navSteps.length;
  let done = 0;
  const tick = (label) => {
    done += 1;
    setSplashProgress(done, total, label);
    setBackgroundProgress(done, total, label);
  };

  // Essencial pronto (bootstrap já montou o aplicativo e restaurou a área
  // inicial): a splash sai AGORA e o restante continua dentro do
  // aplicativo. Sair para outro aplicativo nesta fase não prende ninguém
  // numa tela de carregamento ao voltar.
  setSplashProgress(0, total, 'Verificando e pré-carregando');
  setBackgroundProgress(0, total, 'organizando módulos baixados');
  hideSplash();

  try {
    // Organizar downloads ANTES de testar os módulos, mas já em segundo
    // plano: baixar da conversa e abrir basta, e nenhuma verificação pode
    // correr na frente da organização e reportar falta de módulo que está
    // no Downloads. Prazo em tempo visível: sair no meio não gera timeout.
    if (nativeBridge.isNative && nativeBridge.isNative()) {
      try {
        await clock.waitUntilVisible();
        const org = await withActiveTimeout(
          clock, nativeBridge.processDownloadInbox(), 60000,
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

    // Pré-carga com paralelismo limitado (memória do Legion Y700). Cada
    // passo só começa com o aplicativo visível e o prazo conta tempo
    // visível; passo já concluído nunca repete ao sair e voltar.
    let nextPreload = 0;
    const workers = Array.from({ length: 3 }, async () => {
      while (nextPreload < preloadSteps.length) {
        const step = preloadSteps[nextPreload];
        nextPreload += 1;
        await clock.waitUntilVisible();
        setBackgroundProgress(done, total, step.name);
        try {
          await withActiveTimeout(clock, step.run(), STEP_TIMEOUT_MS, step.name);
        } catch (err) {
          appLogger.warn('PREFLIGHT', step.name, err);
          addProblem('error', step.name, friendlyReason(err));
        }
        tick(step.name);
      }
    });
    await Promise.all(workers);

    // Pré-cargas prontas: tarefas de fundo e consulta de atualização podem
    // começar sem competir com a organização/pré-carga nem travar o uso.
    if (typeof hooks.onBackgroundReady === 'function') {
      try { hooks.onBackgroundReady(); } catch (err) { /* fundo é opcional */ }
    }

    // Navegação real em cada área, em trechos de ociosidade. Antes de cada
    // trecho, captura onde o Fabio está; se ele tocar/usar o aplicativo,
    // pausa depois do passo atual, restaura esse lugar e retoma do passo
    // seguinte quando ficar ocioso. Índice só anda para a frente: sair
    // para outro aplicativo ou usar este nunca recomeça nem duplica.
    let navIndex = 0;
    lastInteractionAt = Date.now();
    while (navIndex < navSteps.length) {
      setBackgroundProgress(done, total,
        navIndex === 0
          ? 'aguardando ociosidade para testar as telas'
          : 'pausada enquanto você usa o aplicativo');
      await waitForIdle(navIndex === 0 ? IDLE_BEFORE_NAV_MS : IDLE_RESUME_MS);

      let capturedState = null;
      try {
        capturedState = typeof hooks.captureState === 'function'
          ? hooks.captureState() : null;
      } catch (err) { capturedState = null; }

      navInterrupted = false;
      navRunning = true;
      while (navIndex < navSteps.length && !navInterrupted) {
        const step = navSteps[navIndex];
        await clock.waitUntilVisible();
        if (navInterrupted) break;
        setBackgroundProgress(done, total, step.name);
        const before = captured.length;
        try {
          step.open();
          await clock.waitActive(NAV_SETTLE_MS);
          const fresh = captured.slice(before);
          if (fresh.length) {
            appLogger.warn('PREFLIGHT', step.name, fresh.join(' | '));
            addProblem('error', step.name, friendlyReason(fresh[0]));
          }
        } catch (err) {
          appLogger.warn('PREFLIGHT', step.name, err);
          addProblem('error', step.name, friendlyReason(err));
        }
        navIndex += 1;
        tick(step.name);
      }
      navRunning = false;

      // Restaura área/memória/passagem de antes do trecho — no fim e
      // também ao pausar, para o Fabio nunca ficar numa tela de teste.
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
      // A restauração em si não conta como uso do Fabio.
      lastInteractionAt = Date.now();
    }

    // Diagnóstico quando algum módulo de Aplicações faltar: pastas
    // procuradas, o que foi encontrado nelas e quantos estão registrados —
    // a captura mostra a causa, sem adivinhação.
    if (problems.some((p) => /\.ebapp|Módulo/.test(p.name))
        && nativeBridge.isNative && nativeBridge.isNative()
        && typeof nativeBridge.diagnoseEbAppModules === 'function') {
      try {
        await clock.waitUntilVisible();
        const diag = await withActiveTimeout(
          clock, nativeBridge.diagnoseEbAppModules(), STEP_TIMEOUT_MS,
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

    hideBackgroundProgress();
    if (problems.length) {
      // Relatório só com o aplicativo visível e um respiro de ociosidade,
      // para não cair no meio de um toque/digitação. Tentar de novo
      // recarrega o aplicativo e refaz o pré-voo do zero, como antes.
      lastInteractionAt = Date.now();
      await waitForIdle(IDLE_BEFORE_REPORT_MS);
      showPreflightReport(problems, () => { window.location.reload(); });
    }
    return { problems, tested: total };
  } finally {
    navRunning = false;
    hideBackgroundProgress();
    cleanupListeners();
  }
}
