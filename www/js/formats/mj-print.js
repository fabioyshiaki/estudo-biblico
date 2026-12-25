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
 */

import { store } from '../core/store.js';
import { formatReference } from '../core/canon.js';
import { isPhoneMode } from '../core/phone-mode.js';
import { redactSecrets } from '../core/logger.js';

const QUEUE_KEY = 'go_bible_mj_print_queue_v1';
const MAX_QUEUE = 20;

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

function buildDocument(item) {
  const lines = [
    `# Print para a MJ — ${item.aparelho}`,
    '',
    `- Data e hora: ${item.criadoEm}`,
    `- Aparelho: ${item.aparelho} (detectado sozinho pelo aplicativo)`,
    `- Versão do aplicativo: ${item.versaoAplicativo || 'não lida'}`,
    `- Origem: ${item.origem === 'compartilhado'
      ? 'imagem compartilhada para o Go Bible' : 'print tirado com o Go Bible na tela'}`,
    `- Tela aberta: ${item.contexto.tela || 'tela atual'}`,
    item.contexto.passagem ? `- Passagem: ${item.contexto.passagem}` : '',
    item.contexto.moduloBiblia
      ? `- Módulo de Bíblia ativo: ${item.contexto.moduloBiblia}` : '',
    `- Imagem: ${item.baseName}.${item.imageExtension || 'png'}`,
    item.audioPath ? `- Áudio: ${item.baseName}.${item.audioExtension || 'webm'}` : '',
    '',
    '## O que o Fabio escreveu',
    '',
    item.texto || '(sem texto — ver o print e/ou o áudio)',
    ''
  ];
  if (item.transcricao) {
    lines.push('## Transcrição do áudio (feita no aparelho)', '',
      item.transcricao, '');
  } else if (item.audioPath) {
    lines.push('## Áudio', '',
      'Sem transcrição no aparelho desta vez; ouvir o arquivo de áudio ao lado.', '');
  }
  return lines.filter((line) => line !== '').join('\n') + '\n';
}

/** Sobe a fila de prints guardados; silêncio se nada pendente. */
export async function flushMjPrintQueue() {
  if (flushing) return { sent: 0, pending: loadQueue().length };
  const drive = plugins().GoogleDriveBackup;
  const queue = loadQueue();
  if (!queue.length) return { sent: 0, pending: 0 };
  if (!drive || typeof drive.uploadMjPrint !== 'function') {
    return { sent: 0, pending: queue.length };
  }
  flushing = true;
  let sent = 0;
  const remaining = [];
  try {
    for (const item of queue) {
      try {
        const res = await drive.uploadMjPrint({
          baseName: item.baseName,
          imagePath: item.imagePath,
          audioPath: item.audioPath || '',
          document: buildDocument(item)
        });
        if (res && res.ok === true) {
          sent += 1;
          const print = plugins().PrintMj;
          if (print && typeof print.discardFiles === 'function') {
            const paths = [item.imagePath, item.audioPath].filter(Boolean);
            try { await print.discardFiles({ paths }); } catch (err) { /* fila interna limpa depois */ }
          }
        } else {
          remaining.push(item);
        }
      } catch (err) {
        remaining.push(item);
      }
    }
  } finally {
    saveQueue(remaining);
    flushing = false;
  }
  return { sent, pending: remaining.length };
}

function toast(message) {
  try {
    const el = document.createElement('div');
    el.textContent = message;
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);'
      + 'z-index:2147483000;background:var(--accent,#24496E);color:#fff;'
      + 'padding:12px 18px;border-radius:999px;font-size:15px;max-width:92vw;'
      + 'text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.3)';
    document.body.appendChild(el);
    window.setTimeout(() => el.remove(), 4200);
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
 * A caixinha: só existe depois do print. Prévia, texto, áudio com
 * transcrição quando der, contexto declarado, Cancelar/Enviar.
 */
function openPrintSheet(data) {
  if (sheetOpen) return;
  sheetOpen = true;
  const print = plugins().PrintMj;
  const device = deviceLabel();
  const context = currentContext();
  let imagePath = String((data && data.imagePath) || '');
  let audioPath = '';
  let audioExtension = '';
  let transcript = '';
  let recorder = null;
  let stream = null;
  let chunks = [];
  let recording = false;

  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Enviar print para a MJ');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147482000;'
    + 'background:rgba(10,18,28,.55);display:flex;align-items:flex-end;'
    + 'justify-content:center';
  const sheet = document.createElement('div');
  sheet.style.cssText = 'background:var(--surface,#fff);color:var(--text,#16222e);'
    + 'width:min(640px,100vw);max-height:92vh;overflow:auto;'
    + 'border-radius:20px 20px 0 0;padding:18px 18px 22px;'
    + 'box-sizing:border-box;font-family:inherit';
  overlay.appendChild(sheet);

  const title = document.createElement('div');
  title.textContent = 'Enviar print para a MJ';
  title.style.cssText = 'font-size:19px;font-weight:700;margin-bottom:6px';
  sheet.appendChild(title);

  const contextLine = document.createElement('div');
  contextLine.style.cssText = 'font-size:14px;opacity:.78;margin-bottom:12px;line-height:1.45';
  contextLine.textContent = `Aparelho: ${device} · Tela: ${context.tela}`
    + (context.passagem ? ` · Passagem: ${context.passagem}` : '')
    + '. Nada sai sem você tocar Enviar.';
  sheet.appendChild(contextLine);

  const previewWrap = document.createElement('div');
  previewWrap.style.cssText = 'margin-bottom:12px;text-align:center';
  sheet.appendChild(previewWrap);

  const status = document.createElement('div');
  status.style.cssText = 'font-size:14px;line-height:1.45;margin-bottom:10px';
  sheet.appendChild(status);

  const textarea = document.createElement('textarea');
  textarea.placeholder = 'Escreva aqui o que quer dizer sobre este print (opcional se mandar áudio)';
  textarea.rows = 3;
  textarea.style.cssText = 'width:100%;box-sizing:border-box;font-size:16px;'
    + 'padding:12px;border-radius:12px;border:1px solid var(--border,#c8d2dc);'
    + 'background:var(--surface,#fff);color:inherit;resize:vertical;margin-bottom:12px';
  sheet.appendChild(textarea);

  const audioLine = document.createElement('div');
  audioLine.style.cssText = 'display:flex;gap:10px;align-items:center;'
    + 'flex-wrap:wrap;margin-bottom:14px';
  const recordButton = document.createElement('button');
  recordButton.type = 'button';
  recordButton.textContent = 'Gravar áudio dizendo o problema';
  const audioStatus = document.createElement('span');
  audioStatus.style.cssText = 'font-size:14px;opacity:.8';
  audioLine.appendChild(recordButton);
  audioLine.appendChild(audioStatus);
  sheet.appendChild(audioLine);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.textContent = 'Cancelar';
  const sendButton = document.createElement('button');
  sendButton.type = 'button';
  sendButton.textContent = 'Enviar para a MJ';
  actions.appendChild(cancelButton);
  actions.appendChild(sendButton);
  sheet.appendChild(actions);

  const buttonStyle = 'min-height:48px;padding:12px 18px;border-radius:999px;'
    + 'font-size:16px;border:1px solid var(--border,#c8d2dc);'
    + 'background:var(--surface,#fff);color:inherit;cursor:pointer';
  recordButton.style.cssText = buttonStyle;
  cancelButton.style.cssText = buttonStyle;
  sendButton.style.cssText = buttonStyle
    + ';background:var(--accent,#24496E);color:#fff;border-color:transparent;'
    + 'font-weight:700';

  function showPreview() {
    previewWrap.innerHTML = '';
    if (!imagePath) {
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
              if (!imagePath) {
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
      sendButton.disabled = true;
      sendButton.style.opacity = '.5';
      return;
    }
    status.textContent = '';
    sendButton.disabled = false;
    sendButton.style.opacity = '1';
    const img = document.createElement('img');
    img.alt = 'Prévia do print que será enviado';
    const cap = window.Capacitor;
    img.src = cap && typeof cap.convertFileSrc === 'function'
      ? cap.convertFileSrc(imagePath) : imagePath;
    img.style.cssText = 'max-width:100%;max-height:38vh;border-radius:12px;'
      + 'border:1px solid var(--border,#c8d2dc);object-fit:contain';
    previewWrap.appendChild(img);
  }
  showPreview();

  // Print lido depois da permissão chega pelo mesmo evento.
  const latePrintHandler = (ev) => {
    const detail = ev && ev.detail;
    if (detail && detail.imagePath && !imagePath) {
      imagePath = String(detail.imagePath);
      showPreview();
    }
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
      audioExtension = mime.includes('ogg') ? 'ogg' : 'webm';
      chunks = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stopStream();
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
          const saved = await print.saveVoiceNote({
            base64, extension: audioExtension
          });
          audioPath = String((saved && saved.audioPath) || '');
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
    window.removeEventListener('gobible:mj-print', latePrintHandler);
    stopStream();
    overlay.remove();
    sheetOpen = false;
  }

  cancelButton.addEventListener('click', async () => {
    const paths = [imagePath, audioPath].filter(Boolean);
    closeSheet();
    if (paths.length && print && typeof print.discardFiles === 'function') {
      try { await print.discardFiles({ paths }); } catch (err) { /* nada enviado */ }
    }
  });

  sendButton.addEventListener('click', async () => {
    if (!imagePath || recording) return;
    sendButton.disabled = true;
    sendButton.textContent = 'Enviando…';
    const now = new Date();
    const item = {
      baseName: baseNameFor(device, now),
      aparelho: device,
      criadoEm: now.toISOString(),
      versaoAplicativo: await appVersion(),
      origem: String((data && data.source) || 'print'),
      contexto: context,
      texto: redactSecrets(textarea.value || '').trim().slice(0, 4000),
      transcricao: transcript,
      imagePath,
      imageExtension: (imagePath.split('.').pop() || 'png').toLowerCase(),
      audioPath,
      audioExtension
    };
    saveQueue([item, ...loadQueue()]);
    closeSheet();
    const result = await flushMjPrintQueue();
    toast(result.sent > 0
      ? 'Print enviado para a MJ pelo Drive.'
      : 'Print guardado: sobe sozinho para a MJ quando houver rede e autorização do Drive.');
  });

  document.body.appendChild(overlay);
  window.setTimeout(() => textarea.focus(), 350);
}

/** Liga a escuta do print. Nenhum botão é criado em tela nenhuma. */
export function initMjPrint() {
  if (installed) return;
  installed = true;
  const print = plugins().PrintMj;
  const onPrint = (data) => {
    window.dispatchEvent(new CustomEvent('gobible:mj-print', { detail: data }));
    if (!sheetOpen) openPrintSheet(data || {});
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
