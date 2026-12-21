/**
 * Componentes de Interface Reutilizáveis para os Recursos Google Cloud e Gratuitos:
 * - Ditado por Voz / Transcrição de Áudio (Cloud Speech-to-Text + fallback nativo Android)
 * - Scanner OCR de Foto / Página de Livro (Cloud Vision — 1.000/mês grátis)
 * - Busca de Vídeos e Documentários Bíblicos (YouTube Data API v3 — gratuito)
 * - Busca de Capas e Metadados de Livros (Google Books API — gratuito)
 */

import { eventBus, EVENTS } from '../core/events.js';
import {
  ocrImageWithCloudVision,
  searchGoogleBooksCatalog,
  searchYouTubeBibleVideos,
  transcribeAudioBlobWithCloudStt
} from '../ai/google-cloud-services.js';
import { hasGoogleCloudServiceAccount } from '../ai/google-cloud-auth.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createDialogShell({ id, title, subtitle = '', maxWidth = 560 }) {
  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const backdrop = document.createElement('div');
  backdrop.id = id;
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.style.cssText =
    'position:fixed;inset:0;z-index:1680;background:rgba(15,23,42,0.52);' +
    'display:flex;align-items:center;justify-content:center;padding:14px;' +
    'backdrop-filter:blur(2px);';

  const card = document.createElement('div');
  card.style.cssText =
    `width:100%;max-width:${maxWidth}px;max-height:min(86vh,720px);` +
    'display:flex;flex-direction:column;overflow:hidden;' +
    'background:var(--bg-surface, #ffffff);color:var(--text-main, #1e293b);' +
    'border:1px solid var(--border, #e2e8f0);border-radius:14px;' +
    'box-shadow:0 18px 48px rgba(15,23,42,0.28);';

  card.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid var(--border, #e2e8f0);background:var(--bg-app, #f8fafc);">
      <div style="min-width:0;">
        <div style="font-size:15px;font-weight:700;line-height:1.25;">${escapeHtml(title)}</div>
        ${subtitle ? `<div style="font-size:12px;color:var(--text-muted, #64748b);margin-top:2px;">${escapeHtml(subtitle)}</div>` : ''}
      </div>
      <button type="button" class="secondary-btn" data-gc-close="1" style="min-height:32px;padding:4px 10px;">Fechar</button>
    </div>
    <div class="gc-dialog-body" style="padding:14px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;min-height:0;"></div>
  `;

  backdrop.appendChild(card);
  document.body.appendChild(backdrop);

  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  let extraCleanup = null;
  function close() {
    document.removeEventListener('keydown', onKey);
    if (typeof extraCleanup === 'function') {
      try { extraCleanup(); } catch (err) { /* noop */ }
    }
    backdrop.remove();
  }

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  card.querySelector('[data-gc-close="1"]')?.addEventListener('click', close);

  return {
    backdrop,
    body: card.querySelector('.gc-dialog-body'),
    close,
    setCleanup(fn) { extraCleanup = fn; }
  };
}

// ============================================================================
// 1. DITADO POR VOZ E TRANSCRIÇÃO DE ÁUDIO (CLOUD STT + ANDROID NATIVO)
// ============================================================================

export function openVoiceDictationDialog({
  title = 'Ditado por Voz e Transcrição',
  insertLabel = 'Inserir texto',
  onInsertText = null
} = {}) {
  const hasCloudStt = hasGoogleCloudServiceAccount();
  const SpeechRec = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
    : null;

  const dlg = createDialogShell({
    id: 'gc-voice-dictation-modal',
    title,
    subtitle: hasCloudStt
      ? 'Google Cloud Speech-to-Text (60 min/mês grátis) + Contingência Android'
      : 'Reconhecimento nativo do aparelho (configure a Conta de Serviço em Configurações → Google Cloud para ativar o Cloud Speech-to-Text)',
    maxWidth: 520
  });

  let mediaRecorder = null;
  let mediaStream = null;
  let recordedChunks = [];
  let recordStartTs = 0;
  let recognition = null;
  let isRecording = false;
  let timerId = null;

  dlg.body.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
      <button type="button" class="primary-btn" id="gc-stt-record-btn">
        Iniciar ditado
      </button>
      <label class="secondary-btn" style="display:inline-flex;align-items:center;cursor:pointer;">
        <span>Transcrever áudio (MP3/WAV/M4A)</span>
        <input type="file" id="gc-stt-file-input" accept="audio/*" style="display:none;" />
      </label>
      <span id="gc-stt-timer" style="font-size:12.5px;font-weight:600;color:var(--text-muted);font-variant-numeric:tabular-nums;"></span>
    </div>

    <div id="gc-stt-status" style="font-size:12.5px;color:var(--text-muted);line-height:1.4;">
      Toque em <strong>Iniciar ditado</strong> para falar no microfone ou selecione um arquivo de áudio curto.
    </div>

    <textarea
      id="gc-stt-output"
      class="map-text-input"
      rows="6"
      placeholder="O texto transcrito aparecerá aqui e pode ser editado antes de inserir..."
      style="width:100%;resize:vertical;line-height:1.5;font-size:13.8px;"
    ></textarea>

    <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
      <button type="button" class="secondary-btn" id="gc-stt-copy">Copiar</button>
      ${typeof onInsertText === 'function' ? `<button type="button" class="primary-btn" id="gc-stt-insert">${escapeHtml(insertLabel)}</button>` : ''}
    </div>
  `;

  const recBtn = dlg.body.querySelector('#gc-stt-record-btn');
  const fileInp = dlg.body.querySelector('#gc-stt-file-input');
  const statusEl = dlg.body.querySelector('#gc-stt-status');
  const timerEl = dlg.body.querySelector('#gc-stt-timer');
  const outEl = dlg.body.querySelector('#gc-stt-output');

  function stopAllAudio() {
    isRecording = false;
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    if (timerEl) timerEl.textContent = '';
    if (recBtn) recBtn.textContent = 'Iniciar ditado';
    if (recognition) {
      try { recognition.stop(); } catch (err) { /* noop */ }
      recognition = null;
    }
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch (err) { /* noop */ }
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* noop */ } });
      mediaStream = null;
    }
  }

  dlg.setCleanup(stopAllAudio);

  function appendTranscript(txt) {
    const clean = String(txt || '').trim();
    if (!clean || !outEl) return;
    outEl.value = outEl.value.trim() ? `${outEl.value.trim()} ${clean}` : clean;
  }

  function startNativeSpeechFallback() {
    if (!SpeechRec) {
      statusEl.textContent = 'Reconhecimento de voz nativo indisponível neste navegador. Configure a Conta de Serviço em Configurações → Google Cloud para usar o Cloud Speech-to-Text.';
      return;
    }
    recognition = new SpeechRec();
    recognition.lang = 'pt-BR';
    recognition.continuous = true;
    recognition.interimResults = false;
    isRecording = true;
    recBtn.textContent = 'Parar ditado';
    statusEl.textContent = 'Ouvindo pelo microfone do aparelho (gratuito e ilimitado)...';

    recognition.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal && ev.results[i][0]) {
          appendTranscript(ev.results[i][0].transcript);
        }
      }
    };
    recognition.onerror = (ev) => {
      statusEl.textContent = `Erro no microfone: ${(ev && ev.error) || 'verifique a permissão de áudio'}.`;
      stopAllAudio();
    };
    recognition.onend = () => {
      if (isRecording) stopAllAudio();
    };
    recognition.start();
  }

  async function startCloudRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      startNativeSpeechFallback();
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus') ? 'audio/ogg;codecs=opus' : '');
      mediaRecorder = mime ? new MediaRecorder(mediaStream, { mimeType: mime }) : new MediaRecorder(mediaStream);
      recordedChunks = [];
      recordStartTs = Date.now();
      isRecording = true;
      recBtn.textContent = 'Parar e transcrever';
      statusEl.textContent = 'Gravando para Google Cloud Speech-to-Text (até 55s por trecho)...';

      timerId = setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartTs) / 1000);
        if (timerEl) timerEl.textContent = `${sec}s`;
        if (sec >= 55 && mediaRecorder && mediaRecorder.state === 'recording') {
          mediaRecorder.stop();
        }
      }, 500);

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
      };

      mediaRecorder.onstop = async () => {
        const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartTs) / 1000));
        const blob = new Blob(recordedChunks, { type: mediaRecorder?.mimeType || 'audio/webm' });
        stopAllAudio();
        if (!blob.size) return;

        statusEl.textContent = 'Transcrevendo áudio no Google Cloud Speech-to-Text...';
        const res = await transcribeAudioBlobWithCloudStt(blob, { durationSec: elapsedSec });
        if (res.ok) {
          appendTranscript(res.text);
          statusEl.textContent = 'Transcrição concluída (Google Cloud Speech-to-Text).';
        } else {
          statusEl.textContent = `${res.reason || 'Falha no Cloud STT.'} Você pode tentar novamente ou usar o reconhecimento nativo.`;
        }
      };

      mediaRecorder.start();
    } catch (err) {
      stopAllAudio();
      statusEl.textContent = `Não foi possível acessar o microfone: ${(err && err.message) || 'permissão negada'}.`;
    }
  }

  recBtn?.addEventListener('click', () => {
    if (isRecording) {
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
      } else {
        stopAllAudio();
        statusEl.textContent = 'Ditado finalizado.';
      }
      return;
    }

    if (hasCloudStt) {
      startCloudRecording();
    } else {
      startNativeSpeechFallback();
    }
  });

  fileInp?.addEventListener('change', async () => {
    const file = fileInp.files && fileInp.files[0];
    if (!file) return;
    statusEl.textContent = `Transcrevendo "${file.name}" via Google Cloud Speech-to-Text...`;
    const estSec = Math.max(15, Math.min(59, Math.round(file.size / 16000)));
    const res = await transcribeAudioBlobWithCloudStt(file, { durationSec: estSec });
    if (res.ok) {
      appendTranscript(res.text);
      statusEl.textContent = `Arquivo "${file.name}" transcrito com sucesso.`;
    } else {
      statusEl.textContent = res.reason || 'Não foi possível transcrever o arquivo.';
    }
    fileInp.value = '';
  });

  dlg.body.querySelector('#gc-stt-copy')?.addEventListener('click', async () => {
    const txt = (outEl && outEl.value.trim()) || '';
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      eventBus.emit(EVENTS.TOAST, 'Texto transcrito copiado.');
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, 'Selecione o texto para copiar.');
    }
  });

  dlg.body.querySelector('#gc-stt-insert')?.addEventListener('click', () => {
    const txt = (outEl && outEl.value.trim()) || '';
    if (!txt) {
      eventBus.emit(EVENTS.TOAST, 'Nenhum texto para inserir.');
      return;
    }
    onInsertText(txt);
    dlg.close();
  });
}

// ============================================================================
// 2. SCANNER OCR DE FOTO / PÁGINA DE LIVRO (CLOUD VISION — 1.000/MÊS GRÁTIS)
// ============================================================================

export function openVisionOcrScannerDialog({
  title = 'Digitalizar Texto de Foto ou Livro (OCR)',
  insertLabel = 'Inserir texto',
  onInsertText = null
} = {}) {
  const dlg = createDialogShell({
    id: 'gc-vision-ocr-modal',
    title,
    subtitle: 'Google Cloud Vision OCR (1.000 páginas/mês grátis • lê Português, Grego, Hebraico, Latim e manuscrito)',
    maxWidth: 540
  });

  dlg.body.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      <label class="primary-btn" style="display:inline-flex;align-items:center;cursor:pointer;">
        <span>Tirar foto (Câmera)</span>
        <input type="file" id="gc-ocr-camera" accept="image/*" capture="environment" style="display:none;" />
      </label>
      <label class="secondary-btn" style="display:inline-flex;align-items:center;cursor:pointer;">
        <span>Escolher imagem da galeria</span>
        <input type="file" id="gc-ocr-gallery" accept="image/*" style="display:none;" />
      </label>
    </div>

    <div id="gc-ocr-status" style="font-size:12.5px;color:var(--text-muted);line-height:1.4;">
      Escolha uma foto de página de livro, caderno ou texto em língua original para extrair o texto automaticamente.
    </div>

    <textarea
      id="gc-ocr-output"
      class="map-text-input"
      rows="8"
      placeholder="O texto extraído aparecerá aqui..."
      style="width:100%;resize:vertical;line-height:1.5;font-size:13.6px;"
    ></textarea>

    <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
      <button type="button" class="secondary-btn" id="gc-ocr-copy">Copiar</button>
      ${typeof onInsertText === 'function' ? `<button type="button" class="primary-btn" id="gc-ocr-insert">${escapeHtml(insertLabel)}</button>` : ''}
    </div>
  `;

  const statusEl = dlg.body.querySelector('#gc-ocr-status');
  const outEl = dlg.body.querySelector('#gc-ocr-output');

  async function processImageFile(file) {
    if (!file) return;
    statusEl.textContent = `Lendo texto de "${file.name}" via Google Cloud Vision...`;
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
        reader.readAsDataURL(file);
      });
      const res = await ocrImageWithCloudVision(dataUrl);
      if (res.ok) {
        outEl.value = outEl.value.trim() ? `${outEl.value.trim()}\n\n${res.text}` : res.text;
        statusEl.textContent = 'Texto extraído com sucesso via Google Cloud Vision.';
      } else {
        statusEl.textContent = res.reason || 'Não foi possível extrair texto da imagem.';
      }
    } catch (err) {
      statusEl.textContent = (err && err.message) || 'Erro ao processar imagem.';
    }
  }

  const camInp = dlg.body.querySelector('#gc-ocr-camera');
  const galInp = dlg.body.querySelector('#gc-ocr-gallery');
  camInp?.addEventListener('change', () => {
    if (camInp.files && camInp.files[0]) processImageFile(camInp.files[0]);
    camInp.value = '';
  });
  galInp?.addEventListener('change', () => {
    if (galInp.files && galInp.files[0]) processImageFile(galInp.files[0]);
    galInp.value = '';
  });

  dlg.body.querySelector('#gc-ocr-copy')?.addEventListener('click', async () => {
    const txt = (outEl && outEl.value.trim()) || '';
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      eventBus.emit(EVENTS.TOAST, 'Texto extraído copiado.');
    } catch (err) { /* noop */ }
  });

  dlg.body.querySelector('#gc-ocr-insert')?.addEventListener('click', () => {
    const txt = (outEl && outEl.value.trim()) || '';
    if (!txt) {
      eventBus.emit(EVENTS.TOAST, 'Nenhum texto extraído para inserir.');
      return;
    }
    onInsertText(txt);
    dlg.close();
  });
}

// ============================================================================
// 3. VÍDEOS, AULAS E DOCUMENTÁRIOS (YOUTUBE DATA API V3 — GRATUITO)
// ============================================================================

export function openYouTubeStudyVideosDialog({
  initialQuery = '',
  title = 'Vídeos e Documentários de Estudo (YouTube)',
  onInsertLink = null
} = {}) {
  const dlg = createDialogShell({
    id: 'gc-youtube-videos-modal',
    title,
    subtitle: 'YouTube Data API v3 (gratuita • até 10.000 unidades/dia)',
    maxWidth: 600
  });

  dlg.body.innerHTML = `
    <form id="gc-yt-form" style="display:flex;gap:8px;flex-wrap:wrap;">
      <input
        type="text"
        id="gc-yt-query"
        class="map-text-input"
        value="${escapeHtml(initialQuery)}"
        placeholder="Ex.: estudo bíblico Romanos 8 ou arqueologia Jerusalém"
        style="flex:1;min-width:200px;"
      />
      <button type="submit" class="primary-btn" id="gc-yt-search-btn">Buscar</button>
    </form>
    <div id="gc-yt-status" style="font-size:12.5px;color:var(--text-muted);"></div>
    <div id="gc-yt-list" style="display:flex;flex-direction:column;gap:10px;"></div>
  `;

  const form = dlg.body.querySelector('#gc-yt-form');
  const qInp = dlg.body.querySelector('#gc-yt-query');
  const statusEl = dlg.body.querySelector('#gc-yt-status');
  const listEl = dlg.body.querySelector('#gc-yt-list');

  async function runSearch(query) {
    const q = String(query || '').trim();
    if (!q) return;
    statusEl.textContent = `Buscando vídeos para "${q}"...`;
    listEl.innerHTML = '';

    const res = await searchYouTubeBibleVideos(q, { maxResults: 8 });
    if (!res.ok) {
      statusEl.innerHTML = `${escapeHtml(res.reason)} <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;margin-left:6px;">Abrir busca no YouTube ↗</a>`;
      return;
    }

    if (!res.items.length) {
      statusEl.textContent = 'Nenhum vídeo encontrado para este termo.';
      return;
    }

    statusEl.textContent = `${res.items.length} ${Number(res.items.length)===1?'vídeo':'vídeos'} encontrado(s).`;
    listEl.innerHTML = res.items.map((v, idx) => `
      <div style="display:flex;gap:10px;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--bg-app);align-items:flex-start;">
        ${v.thumbnail ? `<img src="${escapeHtml(v.thumbnail)}" alt="" loading="lazy" decoding="async" style="width:112px;height:64px;object-fit:cover;border-radius:6px;flex-shrink:0;" />` : ''}
        <div style="min-width:0;flex:1;">
          <div style="font-size:13.2px;font-weight:700;line-height:1.3;">${escapeHtml(v.title)}</div>
          <div style="font-size:11.8px;color:var(--text-muted);margin-top:2px;">${escapeHtml(v.channelTitle)}${v.publishedAt ? ` • ${escapeHtml(v.publishedAt)}` : ''}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
            <a href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer" class="secondary-btn" style="font-size:11.8px;padding:3px 9px;text-decoration:none;">Assistir ↗</a>
            <button type="button" class="secondary-btn" data-yt-copy="${idx}" style="font-size:11.8px;padding:3px 9px;">Copiar link</button>
            ${typeof onInsertLink === 'function' ? `<button type="button" class="primary-btn" data-yt-insert="${idx}" style="font-size:11.8px;padding:3px 9px;">Anexar</button>` : ''}
          </div>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-yt-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = res.items[Number(btn.getAttribute('data-yt-copy'))];
        if (!item) return;
        try {
          await navigator.clipboard.writeText(`${item.title} — ${item.url}`);
          eventBus.emit(EVENTS.TOAST, 'Link do vídeo copiado.');
        } catch (err) { /* noop */ }
      });
    });

    listEl.querySelectorAll('[data-yt-insert]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = res.items[Number(btn.getAttribute('data-yt-insert'))];
        if (!item || typeof onInsertLink !== 'function') return;
        onInsertLink(item);
        dlg.close();
      });
    });
  }

  form?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    runSearch(qInp?.value || '');
  });

  if (initialQuery) runSearch(initialQuery);
}

// ============================================================================
// 4. CAPAS E METADADOS OFICIAIS (GOOGLE BOOKS API — 100% GRATUITA)
// ============================================================================

export function openGoogleBooksMetadataDialog({
  initialTitle = '',
  initialAuthor = '',
  onSelectBook = null
} = {}) {
  const dlg = createDialogShell({
    id: 'gc-google-books-modal',
    title: 'Buscar Capa e Metadados (Google Books)',
    subtitle: 'Google Books API (100% gratuita • sem gastar requisições do Gemini)',
    maxWidth: 580
  });

  dlg.body.innerHTML = `
    <form id="gc-gb-form" style="display:flex;gap:8px;flex-wrap:wrap;">
      <input type="text" id="gc-gb-title" class="map-text-input" value="${escapeHtml(initialTitle)}" placeholder="Título do livro" style="flex:2;min-width:170px;" />
      <input type="text" id="gc-gb-author" class="map-text-input" value="${escapeHtml(initialAuthor)}" placeholder="Autor (opcional)" style="flex:1;min-width:120px;" />
      <button type="submit" class="primary-btn">Pesquisar</button>
    </form>
    <div id="gc-gb-status" style="font-size:12.5px;color:var(--text-muted);"></div>
    <div id="gc-gb-list" style="display:flex;flex-direction:column;gap:10px;"></div>
  `;

  const form = dlg.body.querySelector('#gc-gb-form');
  const titleInp = dlg.body.querySelector('#gc-gb-title');
  const authorInp = dlg.body.querySelector('#gc-gb-author');
  const statusEl = dlg.body.querySelector('#gc-gb-status');
  const listEl = dlg.body.querySelector('#gc-gb-list');

  async function runSearch() {
    const t = (titleInp && titleInp.value.trim()) || '';
    const a = (authorInp && authorInp.value.trim()) || '';
    if (!t && !a) return;
    statusEl.textContent = 'Consultando catálogo Google Books...';
    listEl.innerHTML = '';

    const res = await searchGoogleBooksCatalog({ title: t, author: a, maxResults: 8 });
    if (!res.ok) {
      statusEl.textContent = res.reason || 'Falha ao consultar Google Books.';
      return;
    }
    if (!res.items.length) {
      statusEl.textContent = 'Nenhum livro encontrado no Google Books.';
      return;
    }

    statusEl.textContent = `${res.items.length} ${Number(res.items.length)===1?'resultado':'resultados'} encontrado(s).`;
    listEl.innerHTML = res.items.map((b, idx) => `
      <div style="display:flex;gap:12px;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--bg-app);align-items:flex-start;">
        <div style="width:58px;height:84px;border-radius:6px;overflow:hidden;border:1px solid var(--border);background:var(--bg-surface);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--text-muted);">
          ${b.coverUrl ? `<img src="${escapeHtml(b.coverUrl)}" alt="" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;" />` : 'Sem capa'}
        </div>
        <div style="min-width:0;flex:1;">
          <div style="font-size:13.4px;font-weight:700;line-height:1.3;">${escapeHtml(b.title)}${b.subtitle ? `: ${escapeHtml(b.subtitle)}` : ''}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
            ${escapeHtml(b.authors.join(', ') || 'Autor não informado')}
            ${b.publisher ? ` • ${escapeHtml(b.publisher)}` : ''}
            ${b.publishedDate ? ` (${escapeHtml(b.publishedDate.slice(0, 4))})` : ''}
          </div>
          ${b.description ? `<div style="font-size:11.8px;color:var(--text-muted);margin-top:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(b.description)}</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;">
            ${typeof onSelectBook === 'function' ? `<button type="button" class="primary-btn" data-gb-pick="${idx}" style="font-size:11.8px;padding:3px 10px;">Usar capa / dados</button>` : ''}
            ${b.coverUrl ? `<a href="${escapeHtml(b.coverUrl)}" target="_blank" rel="noopener noreferrer" class="secondary-btn" style="font-size:11.8px;padding:3px 9px;text-decoration:none;">Ver capa ↗</a>` : ''}
          </div>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-gb-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = res.items[Number(btn.getAttribute('data-gb-pick'))];
        if (!item || typeof onSelectBook !== 'function') return;
        onSelectBook(item);
        dlg.close();
      });
    });
  }

  form?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    runSearch();
  });

  if (initialTitle || initialAuthor) runSearch();
}

// FIM google-cloud-tools-ui.js
