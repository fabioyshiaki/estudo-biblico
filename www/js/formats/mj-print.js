/**
 * Print para a MJ (Fabio, 25/12/2026): em todo o aplicativo NÃO
 * aparece nada — nenhum botão, nenhuma opção de mandar. Só o ato
 * de tirar um print com o Go Bible na tela (ou compartilhar uma
 * imagem para o Go Bible) abre esta caixinha, já com a foto do
 * print, espaço para digitar e opção de gravar áudio dizendo o
 * problema. Nada sai sem ele conferir a prévia e tocar Enviar.
 *
 * Envio: Módulos criados/caixa-mj/prints no Drive dele (imagem +
 * áudio quando houver + documento com texto, transcrição feita no
 * aparelho quando der, tela/passagem, tablet ou celular detectado
 * sozinho, versão e data/hora). Sem rede ou sem autorização de
 * escrita, fica na fila local e sobe sozinho depois.
 *
 * Vários prints (Fabio, 25/12/2026 às 16:41): "Adicionar outro
 * print" ou Minimizar faz a caixinha sumir por completo da vista
 * — minimizada também não deixa botão flutuante, em todo o
 * aplicativo não aparece nada — preservando prints anexados,
 * texto, áudio e contexto de cada print. Ele navega, tira novo
 * print e a mesma caixinha reabre já com todos os prints em
 * ordem; repetir quantas vezes necessário. O envio final manda
 * o conjunto inteiro numa remessa só.
 */

import { store } from '../core/store.js';
import { formatReference } from '../core/canon.js';
import { isPhoneMode } from '../core/phone-mode.js';
import { redactSecrets } from '../core/logger.js';

const QUEUE_KEY = 'go_bible_mj_print_queue_v1';
const DRAFT_KEY = 'go_bible_mj_print_draft_v1';
const MAX_QUEUE = 20;
const MAX_PRINTS = 20;

let installed = false;
let sheetOpen = false;
let flushing = false;

function plugins() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  return cap && cap.Plugins ? cap.Plugins : {};
}

function deviceLabel() {
  return isPhoneMode() ? 'celular' : 'tablet';
}

function loadQueue() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(QUEUE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function saveQueue(queue) {
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(0, MAX_QUEUE)));
  } catch (err) { /* sem armazenamento: tenta enviar na hora */ }
}

/**
 * Rascunho da remessa em montagem: sobrevive a minimizar, trocar
 * de tela e até fechar/reabrir o aplicativo. Minimizado, nada
 * dele aparece em tela nenhuma; só um novo print reabre.
 */
function loadDraft() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || 'null');
    if (parsed && Array.isArray(parsed.prints)) return parsed;
  } catch (err) { /* rascunho ilegível: começa outro */ }
  return null;
}

function saveDraft(draft) {
  try {
    if (draft) {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } else {
      window.localStorage.removeItem(DRAFT_KEY);
    }
  } catch (err) { /* sem armazenamento: vale a memória da sessão */ }
}

let draftMemory = null;

function getDraft() {
  if (!draftMemory) draftMemory = loadDraft();
  return draftMemory;
}

function setDraft(draft) {
  draftMemory = draft;
  saveDraft(draft);
}

async function appVersion() {
  try {
    const app = plugins().App;
    if (app && typeof app.getInfo === 'function') {
      const info = await app.getInfo();
      if (info && info.version) return String(info.version);
    }
  } catch (err) { /* versão fica declarada como não lida */ }
  return '';
}

function currentContext() {
  const state = store.getState() || {};
  let mode = '';
  try { mode = String(store.getActiveMode() || ''); } catch (err) { mode = ''; }
  const areaNames = {
    bible: 'Bíblia', commentary: 'Comentários', dictionary: 'Dicionário',
    library: 'Biblioteca', exegesis: 'Estudo', visual: 'Estúdio Visual',
    maps: 'Mapas e Atlas', people: 'Pessoas e Genealogia',
    timeline: 'Linha do Tempo', tools: 'Ferramentas',
    harpa: 'Harpa Cristã', settings: 'Configurações', ai: 'Assistente IA'
  };
  let passage = '';
  try {
    if (state.book && state.chapter) {
      passage = formatReference(state.book, state.chapter, state.verse || null);
    }
  } catch (err) { passage = ''; }
  const prefs = state.prefs || {};
  const moduleName = String(
    (prefs.areaConfig && prefs.areaConfig.bible
      && (prefs.areaConfig.bible.moduleTitle
        || prefs.areaConfig.bible.moduleAbbr)) || ''
  ).slice(0, 120);
  return {
    tela: areaNames[mode] || mode || 'tela atual',
    passagem: passage,
    moduloBiblia: moduleName
  };
}

function baseNameFor(device, when) {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}`
    + `-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
  const suffix = Math.random().toString(36).slice(2, 8).padEnd(4, '0');
  return `print-${device}-${stamp}-${suffix}`;
}

function printFileName(item, print, index, total) {
  const ext = print.imageExtension || 'png';
  return total > 1
    ? `${item.baseName}-${index + 1}.${ext}`
    : `${item.baseName}.${ext}`;
}

function itemPrints(item) {
  if (Array.isArray(item.prints) && item.prints.length) return item.prints;
  // Remessa antiga da fila, de um print só.
  return [{
    imagePath: item.imagePath || '',
    imageExtension: item.imageExtension || 'png',
    origem: item.origem || 'print',
    contexto: item.contexto || {},
    aparelho: item.aparelho || '',
    versaoAplicativo: item.versaoAplicativo || '',
    criadoEm: item.criadoEm || ''
  }];
}

function buildDocument(item) {
  const prints = itemPrints(item);
  const lines = [
    `# ${prints.length > 1 ? 'Prints' : 'Print'} para a MJ — ${item.aparelho}`,
    '',
    `- Data e hora do envio: ${item.criadoEm}`,
    `- Aparelho: ${item.aparelho} (detectado sozinho pelo aplicativo)`,
    `- Versão do aplicativo: ${item.versaoAplicativo || 'não lida'}`,
    `- Prints nesta remessa: ${prints.length}`,
    item.audioPath ? `- Áudio: ${item.baseName}.${item.audioExtension || 'webm'}` : '',
    ''
  ];
  prints.forEach((print, index) => {
    const ctx = print.contexto || {};
    lines.push(
      `## Print ${index + 1} de ${prints.length}`,
      '',
      `- Imagem: ${printFileName(item, print, index, prints.length)}`,
      print.criadoEm ? `- Tirado em: ${print.criadoEm}` : '',
      `- Origem: ${print.origem === 'compartilhado'
        ? 'imagem compartilhada para o Go Bible'
        : 'print tirado com o Go Bible na tela'}`,
      `- Tela aberta: ${ctx.tela || 'tela atual'}`,
      ctx.passagem ? `- Passagem: ${ctx.passagem}` : '',
      ctx.moduloBiblia ? `- Módulo de Bíblia ativo: ${ctx.moduloBiblia}` : '',
      print.aparelho ? `- Aparelho: ${print.aparelho}` : '',
      print.versaoAplicativo
        ? `- Versão do aplicativo: ${print.versaoAplicativo}` : '',
      ''
    );
  });
  lines.push(
    '## O que o Fabio escreveu',
    '',
    item.texto || '(sem texto — ver os prints e/ou o áudio)',
    ''
  );
  if (item.transcricao) {
    lines.push('## Transcrição do áudio (feita no aparelho)', '',
      item.transcricao, '');
  } else if (item.audioPath) {
    lines.push('## Áudio', '',
      'Sem transcrição no aparelho desta vez; ouvir o arquivo de áudio ao lado.', '');
  }
  return lines.filter((line) => line !== '').join('\n') + '\n';
}

/**
 * Estado da fila para a tela de Fontes (Fabio, 27/12/2026: os
 * prints não chegavam e nada dizia por quê). Aguardando nunca é
 * silêncio: contagem, motivo da última tentativa em pt-BR e se
 * falta reconectar/autorizar o envio do Drive.
 */
export function mjPrintQueueStatus() {
  const queue = loadQueue();
  const prints = queue.reduce((sum, item) => sum + itemPrints(item).length, 0);
  const failed = queue.find((item) => item && item.ultimoErro) || null;
  return {
    pending: queue.length,
    prints,
    lastError: failed ? String(failed.ultimoErro) : '',
    needsReconnect: queue.some((item) => item && item.precisaReconectar),
    lastAttemptAt: failed && failed.ultimaTentativaEm
      ? String(failed.ultimaTentativaEm) : ''
  };
}

function markPrintFailure(item, message, needsReconnect) {
  item.ultimoErro = redactSecrets(String(message || '')).trim().slice(0, 500)
    || 'O envio ao Drive não concluiu; o print continua guardado neste aparelho.';
  item.precisaReconectar = Boolean(needsReconnect);
  item.ultimaTentativaEm = new Date().toISOString();
  item.tentativas = (Number(item.tentativas) || 0) + 1;
  return item.ultimoErro;
}

/** Sobe a fila de prints guardados; silêncio se nada pendente. */
export async function flushMjPrintQueue() {
  if (flushing) {
    const status = mjPrintQueueStatus();
    return { sent: 0, pending: status.pending, lastError: status.lastError,
      needsReconnect: status.needsReconnect };
  }
  const drive = plugins().GoogleDriveBackup;
  const queue = loadQueue();
  if (!queue.length) return { sent: 0, pending: 0, lastError: '', needsReconnect: false };
  if (!drive || typeof drive.uploadMjPrint !== 'function') {
    const message = 'O envio de prints ao Drive só funciona no aplicativo '
      + 'Android atualizado; os prints continuam guardados neste aparelho.';
    queue.forEach((item) => markPrintFailure(item, message, false));
    saveQueue(queue);
    return { sent: 0, pending: queue.length, lastError: message, needsReconnect: false };
  }
  flushing = true;
  let sent = 0;
  let lastError = '';
  let needsReconnect = false;
  const remaining = [];
  try {
    for (const item of queue) {
      try {
        const prints = itemPrints(item);
        const res = await drive.uploadMjPrint({
          baseName: item.baseName,
          imagePath: prints[0] ? prints[0].imagePath : '',
          imagePaths: prints.map((print) => print.imagePath).filter(Boolean),
          audioPath: item.audioPath || '',
          document: buildDocument(item)
        });
        if (res && res.ok === true) {
          sent += 1;
          const print = plugins().PrintMj;
          if (print && typeof print.discardFiles === 'function') {
            const paths = [...prints.map((entry) => entry.imagePath),
              item.audioPath].filter(Boolean);
            try { await print.discardFiles({ paths }); } catch (err) { /* fila interna limpa depois */ }
          }
        } else {
          // Motivo real do nativo (ex.: falta autorizar o envio)
          // fica guardado na fila e aparece em Fontes — nunca
          // descartar em silêncio (Fabio, 27/12/2026).
          const message = res && res.message
            ? String(res.message)
            : res && res.folderMissing
              ? 'Não achei a pasta Módulos criados no seu Drive; '
                + 'o print continua guardado e sobe sozinho quando ela existir.'
              : 'O envio ao Drive não concluiu; o print continua '
                + 'guardado neste aparelho e sobe sozinho depois.';
          lastError = markPrintFailure(item, message,
            Boolean(res && res.needsReconnect));
          needsReconnect = needsReconnect || Boolean(res && res.needsReconnect);
          remaining.push(item);
        }
      } catch (err) {
        const raw = String((err && err.message) || err || '');
        lastError = markPrintFailure(item,
          raw || 'Falha ao enviar o print ao Drive; ele continua guardado '
            + 'neste aparelho e sobe sozinho depois.', false);
        remaining.push(item);
      }
    }
  } finally {
    saveQueue(remaining);
    flushing = false;
  }
  return { sent, pending: remaining.length, lastError, needsReconnect };
}

function toast(message, durationMs) {
  try {
    const el = document.createElement('div');
    el.textContent = message;
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);'
      + 'z-index:2147483000;background:var(--accent,#24496E);color:#fff;'
      + 'padding:12px 18px;border-radius:999px;font-size:15px;max-width:92vw;'
      + 'text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.3)';
    document.body.appendChild(el);
    window.setTimeout(() => el.remove(), durationMs || 4200);
  } catch (err) { /* aviso visual é só cortesia */ }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      resolve(text.includes(',') ? text.split(',')[1] : text);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Acrescenta um print ao rascunho da remessa, sem duplicar o
 * mesmo arquivo por detecção repetida. Cada print guarda o
 * contexto da tela em que foi tirado. Devolve true se entrou.
 */
function appendPrintToDraft(data) {
  const imagePath = String((data && data.imagePath) || '');
  let draft = getDraft();
  if (!draft) {
    draft = {
      prints: [], texto: '', audioPath: '', audioExtension: '',
      transcricao: '', criadoEm: new Date().toISOString()
    };
  }
  if (imagePath
    && draft.prints.some((print) => print.imagePath === imagePath)) {
    setDraft(draft);
    return false;
  }
  // Print detectado sem imagem legível ainda: um marcador só,
  // preenchido quando a permissão liberar a leitura.
  const pending = draft.prints.find((print) => !print.imagePath);
  if (!imagePath && pending) {
    setDraft(draft);
    return false;
  }
  if (imagePath && pending) {
    pending.imagePath = imagePath;
    pending.imageExtension = (imagePath.split('.').pop() || 'png').toLowerCase();
    setDraft(draft);
    return true;
  }
  if (draft.prints.length >= MAX_PRINTS) {
    setDraft(draft);
    return false;
  }
  draft.prints.push({
    imagePath,
    imageExtension: imagePath
      ? (imagePath.split('.').pop() || 'png').toLowerCase() : 'png',
    origem: String((data && data.source) || 'print'),
    contexto: currentContext(),
    aparelho: deviceLabel(),
    versaoAplicativo: '',
    criadoEm: new Date().toISOString()
  });
  setDraft(draft);
  const entry = draft.prints[draft.prints.length - 1];
  appVersion().then((version) => {
    if (version && !entry.versaoAplicativo) {
      entry.versaoAplicativo = version;
      if (getDraft() === draft) saveDraft(draft);
    }
  }).catch(() => {});
  return true;
}

/**
 * A caixinha: só existe depois do print. Prévias de todos os
 * prints em ordem, texto, áudio com transcrição quando der,
 * contexto declarado, Adicionar outro print/Minimizar (some por
 * completo, sem botão flutuante), Cancelar/Enviar.
 */
function openPrintSheet() {
  if (sheetOpen) return;
  const draft = getDraft();
  if (!draft) return;
  sheetOpen = true;
  const print = plugins().PrintMj;
  const device = deviceLabel();
  let recorder = null;
  let stream = null;
  let chunks = [];
  let recording = false;

  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Enviar prints para a MJ');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147482000;'
    + 'background:rgba(10,18,28,.55);display:flex;align-items:flex-end;'
    + 'justify-content:center';
  const sheet = document.createElement('div');
  // Coluna flexível: título/contexto no topo, prévia encolhível
  // no meio e campo+áudio+botões num rodapé que nunca sai da
  // vista. Sem rolagem da caixinha inteira: quem encolhe é a
  // prévia, não o campo de digitar.
  sheet.style.cssText = 'background:var(--surface,#fff);color:var(--text,#16222e);'
    + 'width:min(640px,100vw);max-height:92vh;overflow:hidden;'
    + 'display:flex;flex-direction:column;'
    + 'border-radius:20px 20px 0 0;padding:18px 18px 22px;'
    + 'box-sizing:border-box;font-family:inherit';
  overlay.appendChild(sheet);

  // Teclado não pode ficar por cima do campo de digitar (prints
  // do Fabio 27/12 e 02/01, tablet com SwiftKey). O aplicativo
  // usa adjustPan (teclado por cima, janela sem redimensionar),
  // então deslocar a caixinha pelo offsetTop da área visível a
  // empurrava para baixo do teclado. Correção: a caixinha fica
  // ancorada no topo da área visível, a altura dela é a altura
  // visível real (visualViewport) e a prévia encolhe — campo e
  // botões ficam sempre dentro da área acima do teclado.
  let keyboardOpen = false;
  function fitAboveKeyboard() {
    const vv = window.visualViewport;
    const visibleHeight = vv ? vv.height : window.innerHeight;
    const layoutHeight = window.innerHeight || visibleHeight;
    keyboardOpen = layoutHeight - visibleHeight > 120;
    overlay.style.top = '0px';
    overlay.style.height = `${visibleHeight}px`;
    overlay.style.bottom = 'auto';
    overlay.style.alignItems = keyboardOpen ? 'flex-start' : 'flex-end';
    sheet.style.maxHeight = `${Math.max(240, visibleHeight - 8)}px`;
    sheet.style.borderRadius = keyboardOpen ? '0 0 20px 20px' : '20px 20px 0 0';
    previewWrap.style.flex = keyboardOpen ? '0 1 auto' : '0 1 auto';
    previewWrap.style.minHeight = '0';
    previewWrap.style.overflow = 'hidden';
    previewWrap.querySelectorAll('img').forEach((img) => {
      img.style.maxHeight = keyboardOpen ? '15vh' : '34vh';
    });
    contextLine.style.display = keyboardOpen ? 'none' : '';
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitAboveKeyboard);
    window.visualViewport.addEventListener('scroll', fitAboveKeyboard);
  }
  window.addEventListener('resize', fitAboveKeyboard);

  const title = document.createElement('div');
  title.style.cssText = 'font-size:19px;font-weight:700;margin-bottom:6px;flex:none';
  sheet.appendChild(title);

  const contextLine = document.createElement('div');
  contextLine.style.cssText = 'font-size:14px;opacity:.78;margin-bottom:12px;line-height:1.45;flex:none';
  sheet.appendChild(contextLine);

  const previewWrap = document.createElement('div');
  previewWrap.style.cssText = 'margin-bottom:12px;flex:0 1 auto;min-height:0;overflow:hidden';
  sheet.appendChild(previewWrap);

  const status = document.createElement('div');
  status.style.cssText = 'font-size:14px;line-height:1.45;margin-bottom:10px;flex:none';
  sheet.appendChild(status);

  const textarea = document.createElement('textarea');
  textarea.placeholder = 'Escreva aqui o que quer dizer sobre estes prints (opcional se mandar áudio)';
  textarea.rows = 3;
  textarea.value = draft.texto || '';
  textarea.style.cssText = 'width:100%;box-sizing:border-box;font-size:16px;'
    + 'padding:12px;border-radius:12px;border:1px solid var(--border,#c8d2dc);'
    + 'background:var(--surface,#fff);color:inherit;resize:vertical;margin-bottom:12px;flex:none';
  textarea.addEventListener('focus', () => {
    // O teclado (SwiftKey e outros) abre animado e pode mudar
    // de altura depois: reajustar em alguns instantes garante
    // campo e botões acima dele quando a animação termina.
    [0, 150, 350, 650].forEach((delay) => {
      window.setTimeout(fitAboveKeyboard, delay);
    });
  });
  textarea.addEventListener('blur', () => {
    [0, 250].forEach((delay) => {
      window.setTimeout(fitAboveKeyboard, delay);
    });
  });
  textarea.addEventListener('input', () => {
    draft.texto = textarea.value;
    saveDraft(draft);
  });
  sheet.appendChild(textarea);

  const buttonStyle = 'min-height:48px;padding:12px 18px;border-radius:999px;'
    + 'font-size:16px;border:1px solid var(--border,#c8d2dc);'
    + 'background:var(--surface,#fff);color:inherit;cursor:pointer';

  const audioLine = document.createElement('div');
  audioLine.style.cssText = 'display:flex;gap:10px;align-items:center;flex:none;'
    + 'flex-wrap:wrap;margin-bottom:14px';
  const recordButton = document.createElement('button');
  recordButton.type = 'button';
  recordButton.textContent = draft.audioPath
    ? 'Gravar outro áudio dizendo o problema'
    : 'Gravar áudio dizendo o problema';
  recordButton.style.cssText = buttonStyle;
  const audioStatus = document.createElement('span');
  audioStatus.style.cssText = 'font-size:14px;opacity:.8';
  audioStatus.textContent = draft.audioPath
    ? (draft.transcricao
      ? `Áudio guardado. Transcrição: “${draft.transcricao.slice(0, 140)}”`
      : 'Áudio guardado (sem transcrição no aparelho desta vez).')
    : '';
  audioLine.appendChild(recordButton);
  audioLine.appendChild(audioStatus);
  sheet.appendChild(audioLine);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;flex:none;'
    + 'flex-wrap:wrap';
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.textContent = 'Adicionar outro print';
  const minimizeButton = document.createElement('button');
  minimizeButton.type = 'button';
  minimizeButton.textContent = 'Minimizar';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.textContent = 'Cancelar';
  const sendButton = document.createElement('button');
  sendButton.type = 'button';
  sendButton.textContent = 'Enviar para a MJ';
  actions.appendChild(addButton);
  actions.appendChild(minimizeButton);
  actions.appendChild(cancelButton);
  actions.appendChild(sendButton);
  sheet.appendChild(actions);

  addButton.style.cssText = buttonStyle;
  minimizeButton.style.cssText = buttonStyle;
  cancelButton.style.cssText = buttonStyle;
  sendButton.style.cssText = buttonStyle
    + ';background:var(--accent,#24496E);color:#fff;border-color:transparent;'
    + 'font-weight:700';

  function readyPrints() {
    return draft.prints.filter((entry) => entry.imagePath);
  }

  function showPreviews() {
    const total = draft.prints.length;
    const ready = readyPrints().length;
    title.textContent = total > 1
      ? `Enviar prints para a MJ (${total} prints)`
      : 'Enviar print para a MJ';
    const queueStatus = mjPrintQueueStatus();
    contextLine.textContent = (queueStatus.pending
      ? `Aguardando envio ao Drive: ${queueStatus.prints} print(s) `
        + `em ${queueStatus.pending} remessa(s).`
        + (queueStatus.lastError ? ` Motivo: ${queueStatus.lastError}` : '')
        + ' Estado e caminho em Configurações → Fontes → Caixa da MJ. '
      : '')
      + `Aparelho: ${device} · `
      + (total > 1
        ? `${total} prints anexados, na ordem em que foram tirados. `
        : '')
      + 'Nada sai sem você tocar Enviar. Para juntar outro print, '
      + 'toque em Adicionar outro print: esta caixinha some, você '
      + 'navega e tira o próximo print, e ela reabre com todos.';
    previewWrap.innerHTML = '';
    status.textContent = '';
    if (!ready) {
      status.textContent = 'Você tirou um print, mas o aplicativo ainda não '
        + 'consegue ler a imagem dele neste aparelho. Toque em Permitir '
        + 'para autorizar a leitura das imagens uma vez; o print aparece '
        + 'aqui e aí você envia.';
      const allow = document.createElement('button');
      allow.type = 'button';
      allow.textContent = 'Permitir ler o print';
      allow.style.cssText = buttonStyle
        + ';background:var(--accent,#24496E);color:#fff;border-color:transparent';
      allow.addEventListener('click', async () => {
        allow.disabled = true;
        try {
          const res = print && typeof print.requestImagePermission === 'function'
            ? await print.requestImagePermission() : null;
          if (res && res.granted) {
            status.textContent = 'Permissão concedida. Buscando o print…';
            window.setTimeout(() => {
              if (!readyPrints().length) {
                status.textContent = 'Não achei a imagem do print agora. '
                  + 'Tire o print de novo que a caixinha abre com ele.';
              }
            }, 2500);
          } else {
            status.textContent = 'Sem a permissão eu não consigo ler a '
              + 'imagem do print. Você pode compartilhar a imagem para o '
              + 'Go Bible, que abre esta mesma caixinha.';
            allow.disabled = false;
          }
        } catch (err) {
          allow.disabled = false;
        }
      });
      previewWrap.appendChild(allow);
    } else {
      const grid = document.createElement('div');
      grid.style.cssText = 'display:flex;gap:10px;overflow-x:auto;'
        + 'padding-bottom:6px';
      draft.prints.forEach((entry, index) => {
        if (!entry.imagePath) return;
        const cell = document.createElement('div');
        cell.style.cssText = 'flex:0 0 auto;width:min(220px,62vw);'
          + 'text-align:center';
        const img = document.createElement('img');
        img.alt = `Prévia do print ${index + 1} de ${total}`;
        const cap = window.Capacitor;
        img.src = cap && typeof cap.convertFileSrc === 'function'
          ? cap.convertFileSrc(entry.imagePath) : entry.imagePath;
        img.style.cssText = 'width:100%;max-height:34vh;border-radius:12px;'
          + 'border:1px solid var(--border,#c8d2dc);object-fit:contain';
        cell.appendChild(img);
        const caption = document.createElement('div');
        caption.style.cssText = 'font-size:13px;opacity:.78;margin-top:4px;'
          + 'line-height:1.4';
        const ctx = entry.contexto || {};
        caption.textContent = `Print ${index + 1} de ${total} · `
          + (ctx.tela || 'tela atual')
          + (ctx.passagem ? ` · ${ctx.passagem}` : '');
        cell.appendChild(caption);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remover este print';
        remove.setAttribute('aria-label', `Remover o print ${index + 1}`);
        remove.style.cssText = 'min-height:44px;padding:8px 14px;'
          + 'border-radius:999px;font-size:14px;margin-top:4px;'
          + 'border:1px solid var(--border,#c8d2dc);'
          + 'background:var(--surface,#fff);color:inherit;cursor:pointer';
        remove.addEventListener('click', async () => {
          const [gone] = draft.prints.splice(index, 1);
          saveDraft(draft);
          showPreviews();
          if (gone && gone.imagePath && print
            && typeof print.discardFiles === 'function') {
            try {
              await print.discardFiles({ paths: [gone.imagePath] });
            } catch (err) { /* cópia interna limpa depois */ }
          }
        });
        cell.appendChild(remove);
        grid.appendChild(cell);
      });
      previewWrap.appendChild(grid);
      if (ready < total) {
        status.textContent = 'Um print ainda está sem imagem legível; '
          + 'os demais já podem ser enviados juntos.';
      }
    }
    fitAboveKeyboard();
    sendButton.disabled = !ready;
    sendButton.style.opacity = ready ? '1' : '.5';
  }
  showPreviews();
  fitAboveKeyboard();

  // Print novo (ou lido depois da permissão) chega pelo mesmo
  // evento e entra na mesma remessa, sem duplicar arquivo.
  const latePrintHandler = (ev) => {
    const detail = ev && ev.detail;
    if (detail && appendPrintToDraft(detail)) showPreviews();
  };
  window.addEventListener('gobible:mj-print', latePrintHandler);

  function stopStream() {
    try {
      if (stream) stream.getTracks().forEach((track) => track.stop());
    } catch (err) { /* microfone já liberado */ }
    stream = null;
  }

  recordButton.addEventListener('click', async () => {
    if (recording) {
      recording = false;
      recordButton.textContent = 'Gravar áudio dizendo o problema';
      audioStatus.textContent = 'Guardando o áudio…';
      try { if (recorder) recorder.stop(); } catch (err) { /* já parou */ }
      return;
    }
    try {
      // Microfone só agora, ao tocar em gravar (permissão declarada).
      if (print && typeof print.requestAudioPermission === 'function') {
        const perm = await print.requestAudioPermission();
        if (perm && perm.granted === false) {
          audioStatus.textContent = 'Sem permissão de microfone; '
            + 'escreva no campo acima.';
          return;
        }
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = typeof MediaRecorder !== 'undefined'
        && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : (typeof MediaRecorder !== 'undefined'
          && MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus' : '');
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      const extension = mime.includes('ogg') ? 'ogg' : 'webm';
      chunks = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stopStream();
        let transcript = '';
        try {
          if (print && typeof print.stopTranscription === 'function') {
            const res = await print.stopTranscription();
            transcript = redactSecrets(String((res && res.transcript) || ''))
              .trim().slice(0, 4000);
          }
        } catch (err) { transcript = ''; }
        try {
          const blob = new Blob(chunks, { type: mime || 'audio/webm' });
          const base64 = await blobToBase64(blob);
          const saved = await print.saveVoiceNote({ base64, extension });
          const audioPath = String((saved && saved.audioPath) || '');
          if (audioPath) {
            const oldAudio = draft.audioPath;
            draft.audioPath = audioPath;
            draft.audioExtension = extension;
            draft.transcricao = transcript;
            saveDraft(draft);
            if (oldAudio && oldAudio !== audioPath && print
              && typeof print.discardFiles === 'function') {
              try {
                await print.discardFiles({ paths: [oldAudio] });
              } catch (err) { /* cópia interna limpa depois */ }
            }
          }
          audioStatus.textContent = audioPath
            ? (transcript
              ? `Áudio guardado. Transcrição: “${transcript.slice(0, 140)}”`
              : 'Áudio guardado (sem transcrição no aparelho desta vez).')
            : 'Não consegui guardar o áudio; escreva no campo acima.';
        } catch (err) {
          audioStatus.textContent = 'Não consegui guardar o áudio; '
            + 'escreva no campo acima.';
        }
      };
      // Transcrição no aparelho em paralelo, melhor esforço: se o
      // reconhecedor disputar o microfone e falhar, o áudio fica.
      try {
        if (print && typeof print.startTranscription === 'function') {
          print.startTranscription().catch(() => {});
        }
      } catch (err) { /* áudio sem transcrição */ }
      recorder.start();
      recording = true;
      recordButton.textContent = 'Parar a gravação';
      audioStatus.textContent = 'Gravando… toque em Parar quando terminar.';
    } catch (err) {
      stopStream();
      audioStatus.textContent = 'Não consegui abrir o microfone; '
        + 'escreva no campo acima.';
    }
  });

  function closeSheet() {
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', fitAboveKeyboard);
      window.visualViewport.removeEventListener('scroll', fitAboveKeyboard);
    }
    window.removeEventListener('resize', fitAboveKeyboard);
    window.removeEventListener('gobible:mj-print', latePrintHandler);
    stopStream();
    overlay.remove();
    sheetOpen = false;
  }

  // Minimizar/Adicionar outro print: a caixinha some por
  // completo da vista, sem botão flutuante nem aviso na tela,
  // para não sair no print seguinte. O rascunho fica guardado e
  // o próximo print reabre a mesma caixinha com tudo.
  function minimizeSheet() {
    if (recording) {
      audioStatus.textContent = 'Pare a gravação antes de minimizar, '
        + 'para o áudio não se perder.';
      return;
    }
    draft.texto = textarea.value;
    saveDraft(draft);
    closeSheet();
  }
  addButton.addEventListener('click', minimizeSheet);
  minimizeButton.addEventListener('click', minimizeSheet);

  cancelButton.addEventListener('click', async () => {
    const paths = [...draft.prints.map((entry) => entry.imagePath),
      draft.audioPath].filter(Boolean);
    setDraft(null);
    closeSheet();
    if (paths.length && print && typeof print.discardFiles === 'function') {
      try { await print.discardFiles({ paths }); } catch (err) { /* nada enviado */ }
    }
  });

  sendButton.addEventListener('click', async () => {
    const prints = readyPrints();
    if (!prints.length || recording) return;
    sendButton.disabled = true;
    sendButton.textContent = 'Enviando…';
    const now = new Date();
    const item = {
      baseName: baseNameFor(device, now),
      aparelho: device,
      criadoEm: now.toISOString(),
      versaoAplicativo: await appVersion(),
      prints: prints.map((entry) => ({ ...entry })),
      texto: redactSecrets(textarea.value || '').trim().slice(0, 4000),
      transcricao: draft.transcricao || '',
      audioPath: draft.audioPath || '',
      audioExtension: draft.audioExtension || ''
    };
    saveQueue([item, ...loadQueue()]);
    setDraft(null);
    closeSheet();
    const result = await flushMjPrintQueue();
    if (result.sent > 0) {
      toast(prints.length > 1
        ? `${prints.length} prints enviados para a MJ pelo Drive.`
        : 'Print enviado para a MJ pelo Drive.');
    } else {
      // Não enviado nunca é silêncio nem promessa vaga: motivo
      // real, onde ver o estado e o caminho que existe.
      toast((result.lastError
        || 'Print guardado neste aparelho, aguardando envio ao Drive.')
        + ' Estado em Configurações → Fontes → Caixa da MJ.', 9000);
    }
  });

  document.body.appendChild(overlay);
  if (!draft.texto) window.setTimeout(() => textarea.focus(), 350);
}

/** Liga a escuta do print. Nenhum botão é criado em tela nenhuma. */
export function initMjPrint() {
  if (installed) return;
  installed = true;
  const print = plugins().PrintMj;
  const onPrint = (data) => {
    if (sheetOpen) {
      // Caixinha aberta: o evento interno acrescenta à remessa.
      window.dispatchEvent(new CustomEvent('gobible:mj-print', { detail: data }));
      return;
    }
    // Minimizada ou nenhuma: o print entra no rascunho (sem
    // duplicar arquivo) e a mesma caixinha reabre com todos.
    appendPrintToDraft(data || {});
    openPrintSheet();
  };
  if (print && typeof print.addListener === 'function') {
    try {
      const handle = print.addListener('printDetected', onPrint);
      if (handle && typeof handle.catch === 'function') handle.catch(() => {});
    } catch (err) { /* sem plugin: compartilhar continua pelo pendente */ }
    if (typeof print.getPendingPrint === 'function') {
      print.getPendingPrint().then((res) => {
        if (res && res.pending) onPrint(res.pending);
      }).catch(() => {});
    }
  }
  window.addEventListener('online', () => { flushMjPrintQueue(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') flushMjPrintQueue();
  });
  flushMjPrintQueue();
}
