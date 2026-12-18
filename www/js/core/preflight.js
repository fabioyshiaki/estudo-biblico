/**
 * Pré-voo de abertura do Go Bible (pedido do Fabio, 18/12/2026).
 *
 * Antes de liberar o aplicativo, atrás da tela de abertura:
 *  1. pré-carrega os recursos (módulos .ebapp, pessoas, eventos, geografia,
 *     fotos aéreas, referências cruzadas, resumo/índice da Biblioteca,
 *     estado do Texto Original e registro de fontes/módulos), nos mesmos
 *     caches que as telas usam — abrir depois não fica em carregamento;
 *  2. navega de verdade em todas as áreas/aplicações/abas (leitores,
 *     Biblioteca, Exegese nas 5 aplicações, Estúdio Visual nas 18 abas,
 *     Mapas, Fotos, Linha do Tempo, Personagens, IA,
 *     Ferramentas, Pesquisa e Configurações nas 9 abas), testando cada
 *     uma com tempo limite por verificação;
 *  3. restaura a área/passagem em que o Fabio estava e só então sai da
 *     tela de abertura; havendo erros/avisos, mostra o resumo na tela do
 *     aplicativo (nunca SQL/stack cru; detalhe técnico só no log).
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

function wait(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    Promise.resolve(promise),
    wait(ms).then(() => {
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
 *          openTools(tab), openSettings(tab), closeSettings(), restore(),
 *          isSplitPane() }
 * No segundo lado da divisão não roda (o principal já testou/pré-carregou).
 */
export async function runStartupPreflight(hooks) {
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

  // Organizar downloads ANTES de testar, aguardando terminar: baixar da
  // conversa e abrir basta, e nenhuma verificação pode correr na frente
  // da organização e reportar falta de módulo que está no Downloads.
  if (nativeBridge.isNative && nativeBridge.isNative()) {
    try {
      const org = await withTimeout(
        nativeBridge.processDownloadInbox(), 60000, 'organizar módulos baixados');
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
          `Estão na pasta de Aplicações mas não entraram no registro (arquivo inválido ou danificado): ${org.applicationsRejected}.`);
      }
    } catch (err) {
      appLogger.warn('PREFLIGHT', 'organizar módulos baixados', err);
      addProblem('warning', 'Organizar módulos baixados', friendlyReason(err));
    }
  }

  const total = preloadSteps.length + navSteps.length;
  let done = 0;
  const tick = (label) => { done += 1; setSplashProgress(done, total, label); };
  setSplashProgress(0, total, 'Verificando e pré-carregando');

  // Pré-carga com paralelismo limitado (memória do Legion Y700).
  const queue = [...preloadSteps];
  const workers = Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const step = queue.shift();
      try {
        await withTimeout(step.run(), STEP_TIMEOUT_MS, step.name);
      } catch (err) {
        appLogger.warn('PREFLIGHT', step.name, err);
        addProblem('error', step.name, friendlyReason(err));
      }
      tick(step.name);
    }
  });
  await Promise.all(workers);

  // Navegação real em cada área, atrás da tela de abertura.
  for (const step of navSteps) {
    const before = captured.length;
    try {
      step.open();
      await wait(NAV_SETTLE_MS);
      const fresh = captured.slice(before);
      if (fresh.length) {
        appLogger.warn('PREFLIGHT', step.name, fresh.join(' | '));
        addProblem('error', step.name, friendlyReason(fresh[0]));
      }
    } catch (err) {
      appLogger.warn('PREFLIGHT', step.name, err);
      addProblem('error', step.name, friendlyReason(err));
    }
    tick(step.name);
  }

  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);

  try {
    if (hooks.closeSettings) hooks.closeSettings();
    await hooks.restore();
  } catch (err) {
    appLogger.warn('PREFLIGHT', 'restaurar área inicial', err);
    addProblem('error', 'Restaurar área inicial', friendlyReason(err));
  }

  // Diagnóstico quando algum módulo de Aplicações faltar: pastas
  // procuradas, o que foi encontrado nelas e quantos estão registrados —
  // a captura mostra a causa, sem adivinhação.
  if (problems.some((p) => /\.ebapp|Módulo/.test(p.name))
      && nativeBridge.isNative && nativeBridge.isNative()
      && typeof nativeBridge.diagnoseEbAppModules === 'function') {
    try {
      const diag = await withTimeout(
        nativeBridge.diagnoseEbAppModules(), STEP_TIMEOUT_MS, 'diagnóstico de módulos');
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

  hideSplash();
  if (problems.length) {
    // Tentar de novo recarrega o aplicativo: o pré-voo roda de novo atrás
    // da tela de abertura, do zero e sem estado parcial da tentativa anterior.
    showPreflightReport(problems, () => { window.location.reload(); });
  }
  return { problems, tested: total };
}
