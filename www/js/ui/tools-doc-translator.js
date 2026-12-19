/**
 * Interface e Orquestrador do Tradutor de PDF e EPUB por IA (Fase 17D — atualizado).
 * - Etapas Preparar, Traduzir e Remontar controladas exclusivamente pela 2ª caixa da barra superior.
 * - Seletor de arquivos com atalhos de pasta funcionais e destaque visual da pasta ativa.
 * - Tradução sequencial via `callGeminiGenerateContent` com suporte Dual-Instance (Pro + Free),
 *   memória contínua de contexto, glossário consistente, proteção de termos antigos/Strong
 *   e salvamento atômico bloco a bloco para pausa e retomada.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import { renderUiIcon } from './ui-icons.js';
import { startBackgroundTask } from '../ai/ai-background-controller.js';
import { callGeminiGenerateContent } from '../ai/gemini-client.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  hasGeminiApiKey,
  getDualInstanceStatusSnapshot,
  getBackgroundPacingDelayMs
} from '../ai/gemini-config.js';
import {
  SOURCE_LANGUAGES,
  getSourceLanguageLabel,
  protectAncientTerms,
  restoreAncientTerms
} from '../ai/gemini-screen-translator.js';

const ANDROID_DOWNLOAD_DIR = '/storage/emulated/0/Download';
const ANDROID_DOCUMENTS_DIR = '/storage/emulated/0/Documents';
const DEFAULT_INBOX_DIR = '/storage/emulated/0/EstudoBiblico/Download';
const DEFAULT_LIBRARY_DIR = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
const DEFAULT_EXPORTS_DIR = '/storage/emulated/0/EstudoBiblico/Exportacoes';
const CHUNKS_PER_PAGE = 25;
const MAX_GLOSSARY_ITEMS = 120;

const PICKER_SHORTCUTS = Object.freeze([
  { label: 'Download', path: ANDROID_DOWNLOAD_DIR },
  { label: 'Documentos', path: ANDROID_DOCUMENTS_DIR },
  { label: 'Inbox', path: DEFAULT_INBOX_DIR },
  { label: 'Biblioteca', path: DEFAULT_LIBRARY_DIR },
  { label: 'Exportações', path: DEFAULT_EXPORTS_DIR },
  { label: 'Interno', path: '/storage/emulated/0' }
]);

const TARGET_LANGUAGES = Object.freeze([
  { id: 'pt-BR', label: 'Português do Brasil (pt-BR)' },
  { id: 'en', label: 'Inglês (en)' },
  { id: 'es', label: 'Espanhol (es)' }
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizePathSimple(p) {
  const s = String(p || '').trim().replace(/\\+/g, '/');
  if (!s) return '';
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function formatDateBr(ts) {
  const n = Number(ts) || 0;
  if (n <= 0) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(n));
  } catch (err) {
    return new Date(n).toLocaleDateString();
  }
}

function parentDirOf(filePath) {
  const s = String(filePath || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return idx > 0 ? s.slice(0, idx) : ANDROID_DOWNLOAD_DIR;
}

function shortFileName(filePath) {
  const s = String(filePath || '').trim();
  if (!s) return '';
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function getExtLower(name) {
  const s = String(name || '').trim();
  const dot = s.lastIndexOf('.');
  if (dot <= 0 || dot >= s.length - 1) return '';
  return s.slice(dot + 1).toLowerCase();
}

function getTargetLanguageLabel(langId) {
  const found = TARGET_LANGUAGES.find((l) => l.id === langId);
  return found ? found.label : String(langId || 'Português do Brasil (pt-BR)');
}

function normalizeGlossaryArray(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const src = String(item.source || item.orig || '').trim();
    const tgt = String(item.target || item.trans || '').trim();
    if (!src || !tgt) continue;
    const key = src.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: src.slice(0, 90), target: tgt.slice(0, 90) });
    if (out.length >= MAX_GLOSSARY_ITEMS) break;
  }
  return out;
}

function glossaryToLines(list) {
  return normalizeGlossaryArray(list)
    .map((g) => `${g.source} = ${g.target}`)
    .join('\n');
}

function parseGlossaryLines(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const parsed = [];
  for (const rawLine of lines) {
    const ln = rawLine.trim();
    if (!ln) continue;
    const m = ln.match(/^([^=→\->:]{2,90})\s*(?:=|→|->|:)\s*(.{1,90})$/);
    if (!m) continue;
    const src = m[1].trim();
    const tgt = m[2].trim();
    if (src && tgt) parsed.push({ source: src, target: tgt });
  }
  return normalizeGlossaryArray(parsed);
}

function mergeGlossaryEntries(existingList, newPairs) {
  const base = normalizeGlossaryArray(existingList);
  const existingKeys = new Set(base.map((g) => g.source.toLowerCase()));
  for (const pair of normalizeGlossaryArray(newPairs)) {
    const key = pair.source.toLowerCase();
    if (!existingKeys.has(key) && base.length < MAX_GLOSSARY_ITEMS) {
      existingKeys.add(key);
      base.push(pair);
    }
  }
  return base;
}

function sleepAbortable(ms, signal) {
  const waitMs = Math.max(0, Number(ms) || 0);
  if (waitMs <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new DOMException('Cancelado', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, waitMs);
    function onAbort() {
      window.clearTimeout(timer);
      reject(new DOMException('Cancelado', 'AbortError'));
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function resolveModelAttemptOrder(preferredModelId) {
  const pref = String(preferredModelId || 'auto').trim();
  const cfg = getGeminiConfig();
  const validIds = FREE_TIER_MODELS.map((m) => m.id);

  if (pref !== 'auto' && validIds.includes(pref)) {
    if (!cfg.fallbackCascade) return [pref];
    const fallbacks = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
      .filter((id) => id !== pref && validIds.includes(id));
    return [pref, ...fallbacks];
  }

  const autoBase = cfg.routingMode && cfg.routingMode !== 'auto' && validIds.includes(cfg.routingMode)
    ? cfg.routingMode
    : 'gemini-3.8-flash';
  const rest = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
    .filter((id) => id !== autoBase && validIds.includes(id));
  return cfg.fallbackCascade ? [autoBase, ...rest] : [autoBase];
}

function buildBookTranslationSystemPrompt(job) {
  const srcDesc = job.sourceLang === 'auto'
    ? 'o idioma original detectado no texto'
    : getSourceLanguageLabel(job.sourceLang, job.customLang);
  const tgtDesc = getTargetLanguageLabel(job.targetLang || 'pt-BR');

  return [
    `Você é um tradutor editorial, bíblico e acadêmico sênior especializado em tradução integral de livros para ${tgtDesc}.`,
    `Traduza o trecho recebido (de ${srcDesc} para ${tgtDesc}) preservando fidelidade doutrinária, fluidez literária, tom do autor e coerência terminológica ao longo de toda a obra.`,
    '',
    'REGRAS OBRIGATÓRIAS:',
    `1. Traduza integralmente cada parágrafo para ${tgtDesc}, sem resumir, omitir frases ou adicionar comentários pessoais.`,
    '2. Preserve EXATAMENTE todos os marcadores protegidos [[T0]], [[T1]], [[T2]] etc., sem alterar números nem colchetes.',
    '3. NUNCA traduza palavras ou citações em hebraico, grego, aramaico, siríaco, códigos Strong (H1234/G5678) ou expressões técnicas em línguas originais (ex.: hesed, ruach, logos, agape, Sitz im Leben, sola scriptura).',
    '4. Respeite rigorosamente o GLOSSÁRIO do livro quando houver termos listados, mantendo a mesma tradução em todos os capítulos.',
    '5. Devolva a resposta EXCLUSIVAMENTE usando as tags XML abaixo (sem ``` e sem texto fora das tags):',
    '   - Se for pedido título do livro: <book_title>Título traduzido do livro</book_title>',
    '   - Se for pedido título do capítulo: <chapter_title>Título traduzido do capítulo</chapter_title>',
    '   - Para CADA parágrafo recebido, na mesma ordem e mesmo id: <p id="0">Parágrafo 0 traduzido</p>',
    '   - Ao final, atualize o resumo conciso de contexto (máximo 4 linhas, para orientar o próximo bloco): <context>Resumo acumulado curto</context>',
    '   - Opcionalmente, se surgirem até 5 termos-chave recorrentes novos (nomes próprios adaptados ou conceitos centrais), liste em: <glossary>Original = Tradução</glossary> (um por linha).'
  ].join('\n');
}

function buildChunkPromptPayload(job, chunk, prevTailText, translateBookTitle) {
  const paras = Array.isArray(chunk.paragraphs) ? chunk.paragraphs : [];
  const protectedParas = paras.map((p, idx) => {
    const prot = protectAncientTerms(String((p && p.text) || ''));
    return {
      idx,
      type: (p && p.type) || 'p',
      protectedText: prot.protectedText,
      tokens: prot.tokens
    };
  });

  const sections = [];

  if (job.contextSummary) {
    sections.push(`CONTEXTO ACUMULADO DO LIVRO ATÉ AQUI:\n${job.contextSummary}`);
  }
  const glossaryList = normalizeGlossaryArray(job.glossary);
  if (glossaryList.length > 0) {
    sections.push(
      'GLOSSÁRIO CONSISTENTE DO LIVRO (mantenha exatamente estas equivalências):\n' +
      glossaryList.slice(0, 60).map((g) => `- ${g.source} = ${g.target}`).join('\n')
    );
  }
  if (prevTailText) {
    sections.push(`FINAL DO BLOCO ANTERIOR (apenas referência de continuidade — NÃO retraduza):\n${prevTailText}`);
  }

  const headerLines = [];
  if (translateBookTitle && job.title) {
    headerLines.push(`<book_title_src>${job.title}</book_title_src>`);
  }
  if (chunk.isChapterStart && chunk.chapterTitle) {
    headerLines.push(`<chapter_title_src>${chunk.chapterTitle}</chapter_title_src>`);
  }
  if (headerLines.length) {
    sections.push('TÍTULOS PARA TRADUZIR:\n' + headerLines.join('\n'));
  }

  sections.push(
    `PARÁGRAFOS DO BLOCO #${(Number(chunk.index) || 0) + 1} (devolva TODOS os ${protectedParas.length} ids em <p id="N">...</p>):\n` +
    protectedParas.map((it) => `<p id="${it.idx}" type="${it.type}">${it.protectedText}</p>`).join('\n')
  );

  return {
    promptText: sections.join('\n\n---\n\n'),
    protectedParas
  };
}
function stripOuterFences(raw) {
  return String(raw || '')
    .trim()
    .replace(/^```(?:xml|html|text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseTranslatedChunkResponse(rawText, expectedCount) {
  const cleaned = stripOuterFences(rawText);

  const bookTitleMatch = cleaned.match(/<book_title>([\s\S]*?)<\/book_title>/i);
  const chapTitleMatch = cleaned.match(/<chapter_title>([\s\S]*?)<\/chapter_title>/i);
  const ctxMatch = cleaned.match(/<context>([\s\S]*?)<\/context>/i);
  const glossMatch = cleaned.match(/<glossary>([\s\S]*?)<\/glossary>/i);

  const paraMap = new Map();

  const reClosed = /<p\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = reClosed.exec(cleaned)) !== null) {
    const idx = Number(m[1]);
    if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount) {
      const val = String(m[2] || '').trim();
      if (val) paraMap.set(idx, val);
    }
  }

  if (paraMap.size < expectedCount) {
    const reOpen = /<p\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)(?=<p\b[^>]*\bid\s*=|<context>|<glossary>|<\/p>|$)/gi;
    while ((m = reOpen.exec(cleaned)) !== null) {
      const idx = Number(m[1]);
      if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount && !paraMap.has(idx)) {
        const val = String(m[2] || '').replace(/<\/p>\s*$/i, '').trim();
        if (val) paraMap.set(idx, val);
      }
    }
  }

  if (paraMap.size === 0) {
    const reSeg = /<seg\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/seg>/gi;
    while ((m = reSeg.exec(cleaned)) !== null) {
      const idx = Number(m[1]);
      if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount) {
        const val = String(m[2] || '').trim();
        if (val) paraMap.set(idx, val);
      }
    }
  }

  if (paraMap.size === 0 && expectedCount === 1) {
    const plain = cleaned
      .replace(/<(?:book_title|chapter_title|context|glossary)>[\s\S]*?<\/(?:book_title|chapter_title|context|glossary)>/gi, '')
      .replace(/^<\/?p[^>]*>/gi, '')
      .replace(/<\/p>$/gi, '')
      .trim();
    if (plain) paraMap.set(0, plain);
  }

  const paragraphs = [];
  for (let i = 0; i < expectedCount; i++) {
    paragraphs.push(paraMap.has(i) ? paraMap.get(i) : null);
  }

  return {
    bookTitle: bookTitleMatch ? String(bookTitleMatch[1] || '').trim() : '',
    chapterTitle: chapTitleMatch ? String(chapTitleMatch[1] || '').trim() : '',
    contextSummary: ctxMatch ? String(ctxMatch[1] || '').trim() : '',
    glossaryPairs: glossMatch ? parseGlossaryLines(glossMatch[1]) : [],
    paragraphs,
    hitCount: paragraphs.filter(Boolean).length
  };
}

export function ensureDocTranslatorStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-dt-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-dt-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tdt-root {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
      overflow: hidden;
    }
    .tdt-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .tdt-shell {
      width: min(920px, 100%);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 26px;
    }
    .tdt-card {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-surface, #fbf9f4);
      padding: 14px 15px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tdt-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tdt-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .tdt-muted {
      font-size: 12px;
      color: var(--text-muted, #5a616a);
      line-height: 1.45;
    }
    .tdt-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
      gap: 9px;
    }
    .tdt-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .tdt-field label {
      font-size: 11.8px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .tdt-input,
    .tdt-select,
    .tdt-textarea {
      width: 100%;
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background-color: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .tdt-input,
    .tdt-select {
      height: 36px;
    }
    .tdt-textarea {
      min-height: 92px;
      resize: vertical;
      line-height: 1.48;
      font-weight: 500;
    }
    .tdt-btn {
      min-height: 34px;
      padding: 5px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.2px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      white-space: nowrap;
    }
    .tdt-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tdt-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tdt-btn--danger {
      color: #b71c1c;
      border-color: rgba(183, 28, 28, 0.38);
    }
    .tdt-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    .tdt-btn--sm {
      min-height: 28px;
      padding: 3px 8px;
      font-size: 11.5px;
    }
    .tdt-file-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tdt-file-pill {
      flex: 1 1 220px;
      min-width: 0;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.5px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tdt-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tdt-chip {
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .tdt-chip--ok {
      background: rgba(46, 125, 50, 0.13);
      color: #1b5e20;
    }
    .tdt-chip--warn {
      background: rgba(217, 119, 6, 0.14);
      color: #92400e;
    }
    .tdt-chip--err {
      background: rgba(198, 40, 40, 0.13);
      color: #b71c1c;
    }
    .tdt-progress-track {
      width: 100%;
      height: 10px;
      border-radius: 999px;
      background: rgba(31, 35, 40, 0.12);
      overflow: hidden;
    }
    .tdt-progress-fill {
      height: 100%;
      background: var(--accent, #274c77);
      border-radius: 999px;
      transition: width 0.25s ease;
    }
    .tdt-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tdt-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.13));
      background: var(--bg-app, #f5f1e8);
    }
    .tdt-row.is-active {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .tdt-row-main {
      flex: 1 1 auto;
      min-width: 0;
      cursor: pointer;
    }
    .tdt-row-title {
      font-size: 12.8px;
      font-weight: 800;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tdt-row-sub {
      font-size: 11.5px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 2px;
    }
    .tdt-preview-box {
      border-radius: 10px;
      border: 1px solid var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
      padding: 11px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12.5px;
      line-height: 1.5;
    }
    .tdt-preview-cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 10px;
    }
    .tdt-preview-col {
      max-height: 220px;
      overflow-y: auto;
      padding: 8px 9px;
      border-radius: 8px;
      background: var(--bg-app, #f5f1e8);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }
    .tdt-success-box {
      border-radius: 11px;
      border: 1.5px solid #2e7d32;
      background: rgba(46, 125, 50, 0.09);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tdt-warn-box {
      border-radius: 10px;
      border: 1px solid rgba(217, 119, 6, 0.45);
      background: rgba(217, 119, 6, 0.09);
      color: #7c2d12;
      padding: 10px 12px;
      font-size: 12.4px;
      line-height: 1.45;
    }
    .tdt-picker-backdrop {
      position: fixed;
      inset: 0;
      z-index: 64;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }
    .tdt-picker-card {
      width: min(540px, 100%);
      max-height: 84vh;
      border-radius: 14px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.38);
    }
    .tdt-picker-head {
      padding: 12px 14px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tdt-picker-list {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .tdt-picker-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      text-align: left;
      cursor: pointer;
    }
  `;
}

export function createToolsDocTranslator({
  hostEl,
  initialFilePath = '',
  onToast = null,
  onTopbarStateChange = null,
  onSwitchTab = null
} = {}) {
  ensureDocTranslatorStyles();

  const notify = (msg) => {
    if (!msg) return;
    if (typeof onToast === 'function') onToast(msg);
    else eventBus.emit(EVENTS.TOAST, msg);
  };

  const emitTopbarChange = () => {
    if (typeof onTopbarStateChange === 'function') {
      onTopbarStateChange();
    }
  };

  let activeStep = 'setup'; // setup | translate | export
  let jobsList = [];
  let loadingJobs = false;
  let activeJob = null;

  let selectedPath = String(initialFilePath || '').trim();
  let sourceLang = 'auto';
  let customLang = '';
  let targetLang = 'pt-BR';
  let maxChunkChars = 3600;
  let pdfStartPage = 1;
  let pdfEndPage = 0;
  let creatingJob = false;

  let preferredModel = 'auto';
  let running = false;
  let abortController = null;
  let bgTask = null;
  let activeChunkIndex = -1;
  let liveStatusText = '';
  let lastUsedModel = '';
  let lastUsedInstance = '';
  let lastFailoverNote = '';
  let inspectedChunkIndex = -1;
  let chunkPage = 1;

  let showContextEditor = false;
  let contextDraftText = '';
  let glossaryDraftText = '';
  let savingContext = false;

  let exportFormat = 'epub';
  let exportDirPreset = 'exports';
  let exportPdfSize = '14x21';
  let exportPdfPaper = 'scanned';
  let exporting = false;
  let lastExportResult = null;

  let pickerOpen = false;
  let pickerPath = ANDROID_DOWNLOAD_DIR;
  let pickerParent = '';
  let pickerEntries = [];
  let pickerLoading = false;
  let pickerSeq = 0;

  let armedDeleteJobId = '';
  let armedDeleteTimer = null;
  let destroyed = false;

  function syncDraftsFromActiveJob() {
    if (!activeJob) {
      contextDraftText = '';
      glossaryDraftText = '';
      return;
    }
    contextDraftText = String(activeJob.contextSummary || '');
    glossaryDraftText = glossaryToLines(activeJob.glossary);
  }

  function recomputeActiveJobStats() {
    if (!activeJob) return;
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    activeJob.totalChunks = chunks.length;
    activeJob.completedChunks = chunks.filter((c) => c && c.status === 'done').length;
    activeJob.errorChunks = chunks.filter((c) => c && c.status === 'error').length;
    emitTopbarChange();
  }

  async function refreshJobsList() {
    loadingJobs = true;
    render();
    try {
      const res = await nativeBridge.dtListJobs();
      if (destroyed) return;
      jobsList = Array.isArray(res && res.jobs) ? res.jobs : [];
    } catch (err) {
      if (destroyed) return;
      jobsList = [];
    } finally {
      loadingJobs = false;
      if (!destroyed) render();
    }
  }

  async function loadJobById(jobId, goToTranslateStep = true) {
    if (!jobId || running) return;
    try {
      const res = await nativeBridge.dtLoadJob(jobId);
      if (destroyed) return;
      if (res && res.ok && res.job) {
        activeJob = res.job;
        recomputeActiveJobStats();
        syncDraftsFromActiveJob();
        inspectedChunkIndex = -1;
        chunkPage = 1;
        lastExportResult = null;
        if (goToTranslateStep) activeStep = 'translate';
        emitTopbarChange();
        notify(`Trabalho "${activeJob.translatedTitle || activeJob.title}" carregado (${activeJob.completedChunks}/${activeJob.totalChunks} blocos).`);
        render();
      }
    } catch (err) {
      notify((err && err.message) || 'Erro ao abrir trabalho salvo.');
    }
  }

  async function deleteJobById(jobId) {
    if (!jobId || running) return;
    if (armedDeleteJobId !== jobId) {
      armedDeleteJobId = jobId;
      if (armedDeleteTimer) window.clearTimeout(armedDeleteTimer);
      armedDeleteTimer = window.setTimeout(() => {
        armedDeleteJobId = '';
        armedDeleteTimer = null;
        if (!destroyed) render();
      }, 4500);
      render();
      notify('Toque novamente em "Confirmar?" para apagar este trabalho.');
      return;
    }

    armedDeleteJobId = '';
    try {
      await nativeBridge.dtDeleteJob(jobId);
      if (destroyed) return;
      if (activeJob && activeJob.id === jobId) {
        activeJob = null;
        syncDraftsFromActiveJob();
        emitTopbarChange();
      }
      notify('Trabalho de tradução excluído.');
      await refreshJobsList();
    } catch (err) {
      notify((err && err.message) || 'Erro ao excluir trabalho.');
    }
  }

  async function createNewJobFromSelectedFile() {
    if (!selectedPath || creatingJob || running) return;
    creatingJob = true;
    render();
    try {
      const res = await nativeBridge.dtCreateJob(selectedPath, {
        sourceLang,
        customLang: customLang.trim(),
        targetLang,
        maxChunkChars: Number(maxChunkChars) || 3600,
        startPage: Math.max(1, Number(pdfStartPage) || 1),
        endPage: Math.max(0, Number(pdfEndPage) || 0)
      });
      if (destroyed) return;
      if (res && res.ok && res.job) {
        activeJob = res.job;
        recomputeActiveJobStats();
        syncDraftsFromActiveJob();
        inspectedChunkIndex = -1;
        chunkPage = 1;
        lastExportResult = null;
        activeStep = 'translate';
        emitTopbarChange();
        notify(`Livro dividido em ${activeJob.totalChunks} bloco(s) e salvo para tradução retomável.`);
        refreshJobsList();
      }
    } catch (err) {
      notify((err && err.message) || 'Não foi possível preparar o documento para tradução.');
    } finally {
      creatingJob = false;
      if (!destroyed) render();
    }
  }

  function getPreviousTailText(chunks, currentIndex) {
    for (let i = currentIndex - 1; i >= 0; i--) {
      const prev = chunks[i];
      if (!prev || prev.status !== 'done') continue;
      const tr = Array.isArray(prev.translatedParagraphs) ? prev.translatedParagraphs : [];
      const nonEmpty = tr.filter((s) => typeof s === 'string' && s.trim().length > 0);
      if (nonEmpty.length) {
        return nonEmpty.slice(-2).join('\n').slice(-480);
      }
    }
    return '';
  }

  async function callAiForChunk(job, chunk, signal) {
    const chunks = Array.isArray(job.chunks) ? job.chunks : [];
    const prevTail = getPreviousTailText(chunks, chunk.index);
    const needBookTitle = !String(job.translatedTitle || '').trim() && chunk.index === 0;
    const sysPrompt = buildBookTranslationSystemPrompt(job);
    const { promptText, protectedParas } = buildChunkPromptPayload(job, chunk, prevTail, needBookTitle);
    const modelOrder = resolveModelAttemptOrder(preferredModel);

    let lastErr = null;
    let retriedLastModel = false;
    for (let mIdx = 0; mIdx < modelOrder.length; mIdx++) {
      const modelId = modelOrder[mIdx];
      const thinkingLevel = modelId === 'gemini-3.5-flash-lite' ? 'MINIMAL' : 'LOW';
      try {
        const res = await callGeminiGenerateContent({
          modelId,
          systemInstruction: sysPrompt,
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          thinkingLevel,
          maxOutputTokens: 16384,
          taskKind: 'background',
          signal
        });

        const parsed = parseTranslatedChunkResponse(res.text, protectedParas.length);
        const minExpected = Math.max(1, Math.ceil(protectedParas.length * 0.6));
        if (parsed.hitCount < minExpected && mIdx < modelOrder.length - 1) {
          appLogger.warn(
            'DOC_TR',
            `Bloco #${chunk.index + 1} devolveu formato incompleto (${parsed.hitCount}/${protectedParas.length}) em ${modelId}; tentando próximo modelo.`,
            String(res.text || '').slice(0, 320)
          );
          continue;
        }
        if (parsed.hitCount === 0) {
          throw new Error('A IA respondeu fora do formato esperado para este bloco.');
        }

        const restoredParas = protectedParas.map((it, idx) => {
          const rawTr = parsed.paragraphs[idx];
          if (rawTr && rawTr.trim()) {
            return restoreAncientTerms(rawTr.trim(), it.tokens);
          }
          const orig = Array.isArray(chunk.paragraphs) && chunk.paragraphs[idx]
            ? String(chunk.paragraphs[idx].text || '')
            : '';
          return orig;
        });

        return {
          modelId: res.modelId || modelId,
          instance: res.instance || 'free',
          usedFailover: Boolean(res.usedFailover),
          failoverReason: res.failoverReason || '',
          bookTitle: parsed.bookTitle,
          chapterTitle: parsed.chapterTitle,
          contextSummary: parsed.contextSummary,
          glossaryPairs: parsed.glossaryPairs,
          translatedParagraphs: restoredParas
        };
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
          throw err;
        }
        if (err && (err.status === 429 || err.status === 503)) {
          const waitSec = Math.max(5, Math.min(45, Number(err.retryAfterSec) || 12));
          if (mIdx < modelOrder.length - 1) {
            liveStatusText = `Modelo ${modelId} ocupado (${err.status}). Alternando para ${modelOrder[mIdx + 1]}...`;
            render();
            await sleepAbortable(2500, signal);
            continue;
          }
          liveStatusText = `Cota temporária atingida. Aguardando ${waitSec}s antes de retentar...`;
          render();
          await sleepAbortable(waitSec * 1000, signal);
          // Lote A14b: depois de esperar o backoff, tentar de verdade
          // 1 nova chamada no último modelo (antes dormia e desistia,
          // jogando fora o tempo esperado).
          if (!retriedLastModel) {
            retriedLastModel = true;
            mIdx -= 1;
            continue;
          }
        } else {
          throw err;
        }
      }
    }

    throw lastErr || new Error('Não foi possível traduzir este bloco com os modelos disponíveis.');
  }

  async function translateSingleChunkAt(chunkIdx) {
    if (!activeJob) return false;
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    const chunk = chunks[chunkIdx];
    if (!chunk) return false;

    activeChunkIndex = chunkIdx;
    liveStatusText = `Traduzindo bloco ${chunkIdx + 1} de ${chunks.length} (${chunk.chapterTitle || 'Capítulo'})...`;
    render();

    try {
      const result = await callAiForChunk(activeJob, chunk, abortController.signal);
      if (destroyed) return false;

      lastUsedModel = result.modelId;
      lastUsedInstance = result.instance;
      if (result.usedFailover && result.failoverReason) {
        lastFailoverNote = result.failoverReason;
      }

      chunk.status = 'done';
      chunk.error = '';
      chunk.modelId = result.modelId;
      chunk.translatedParagraphs = result.translatedParagraphs;
      if (result.chapterTitle) {
        chunk.translatedChapterTitle = result.chapterTitle;
      }
      chunk.updatedAt = Date.now();

      const savePayload = {
        status: 'done',
        translatedParagraphs: result.translatedParagraphs,
        translatedChapterTitle: chunk.translatedChapterTitle || '',
        error: '',
        modelId: result.modelId
      };

      if (result.bookTitle && !String(activeJob.translatedTitle || '').trim()) {
        activeJob.translatedTitle = result.bookTitle;
        savePayload.translatedTitle = result.bookTitle;
      }
      if (result.contextSummary) {
        activeJob.contextSummary = result.contextSummary.slice(0, 1200);
        savePayload.contextSummary = activeJob.contextSummary;
      }
      if (result.glossaryPairs && result.glossaryPairs.length) {
        activeJob.glossary = mergeGlossaryEntries(activeJob.glossary, result.glossaryPairs);
        savePayload.glossary = activeJob.glossary;
      }

      await nativeBridge.dtSaveChunk(activeJob.id, chunkIdx, savePayload);
      recomputeActiveJobStats();
      syncDraftsFromActiveJob();
      return true;
    } catch (err) {
      if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
        throw err;
      }
      const errMsg = (err && err.message) || 'Erro na chamada à IA.';
      chunk.status = 'error';
      chunk.error = errMsg;
      chunk.updatedAt = Date.now();
      await nativeBridge.dtSaveChunk(activeJob.id, chunkIdx, {
        status: 'error',
        error: errMsg
      }).catch(() => {});
      recomputeActiveJobStats();

      if (err && (err.code === 'NO_API_KEY' || err.code === 'PRO_BUDGET_REACHED' || err.code === 'NETWORK_ERROR' || err.status === 400 || err.status === 403)) {
        throw err;
      }
      return false;
    }
  }

  async function startTranslationLoop({ onlyIndex = -1 } = {}) {
    if (!activeJob || running) return;
    if (!hasGeminiApiKey()) {
      notify('Configure uma chave da API Gemini (Pro ou Free) em Configurações → IA antes de traduzir.');
      return;
    }

    // Registra no controlador global: notificação/serviço nativo e
    // fixação da aba Ferramentas ficam com ele. Se outra tarefa já
    // estiver rodando, não inicia por cima nem derruba a outra.
    bgTask = startBackgroundTask({
      title: 'Tradutor de Documentos',
      kind: 'doc_translator',
      instance: lastUsedInstance === 'pro' ? 'pro' : 'free',
      total: Array.isArray(activeJob.chunks) ? activeJob.chunks.length : 0,
      detail: 'Traduzindo bloco a bloco, com salvamento a cada bloco.',
      canPause: true,
      onPause: () => {
        liveStatusText = 'Tradução pausada pela notificação. O bloco atual termina e o próximo aguarda.';
        if (!destroyed) render();
      },
      onResume: () => {
        liveStatusText = 'Tradução retomada.';
        if (!destroyed) render();
      },
      onStop: () => {
        if (abortController) abortController.abort();
      }
    });
    if (bgTask.blocked) {
      liveStatusText = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}"). ` +
        'Pause ou pare essa tarefa antes de traduzir.';
      bgTask = null;
      notify(liveStatusText);
      render();
      return;
    }

    running = true;
    abortController = new AbortController();
    const loopSignal = abortController.signal;
    lastFailoverNote = '';
    emitTopbarChange();
    render();
    let bgOutcome = 'finish';
    let bgOutcomeMsg = 'Tradução encerrada. Todo progresso anterior foi salvo.';

    try {
      const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
      const queue = onlyIndex >= 0
        ? [onlyIndex]
        : chunks
            .map((c, idx) => ({ c, idx }))
            .filter(({ c }) => c && c.status !== 'done')
            .map(({ idx }) => idx);

      if (!queue.length) {
        notify('Todos os blocos deste livro já estão traduzidos!');
        return;
      }

      for (let q = 0; q < queue.length; q++) {
        if (destroyed || loopSignal.aborted) break;
        // Pausa pela notificação segura aqui, entre blocos.
        await bgTask.waitIfPaused(loopSignal);
        if (destroyed || loopSignal.aborted) break;
        const idx = queue[q];
        await translateSingleChunkAt(idx);
        bgTask.update({
          done: Number(activeJob.completedChunks) || 0,
          total: Number(activeJob.totalChunks) || queue.length,
          instance: lastUsedInstance === 'pro' ? 'pro' : 'free',
          modelId: lastUsedModel || '',
          currentItem: `Bloco ${idx + 1} de ${activeJob.totalChunks || queue.length}`,
          detail: liveStatusText
        });
        if (destroyed || loopSignal.aborted) break;

        if (q < queue.length - 1) {
          const delayMs = getBackgroundPacingDelayMs(lastUsedInstance || 'free');
          liveStatusText = `Bloco ${idx + 1} salvo! Pausa segura de ${(delayMs / 1000).toFixed(1).replace('.', ',')}s antes do próximo...`;
          render();
          await bgTask.sleepWithControls(delayMs, {
            cooldownReason: `Ritmo seguro: aguardando ${(delayMs / 1000).toFixed(1).replace('.', ',')}s para não estourar o limite da API.`,
            externalSignal: loopSignal
          });
        }
      }

      if (!destroyed && !loopSignal.aborted) {
        recomputeActiveJobStats();
        if (activeJob.completedChunks >= activeJob.totalChunks) {
          bgOutcomeMsg = 'Tradução concluída. Selecione "Remontar" na etapa de exportação.';
          liveStatusText = 'Tradução concluída! Selecione "Remontar" na 2ª caixa da barra superior.';
          notify('Livro traduzido por completo! Escolha "Remontar" na 2ª caixa da barra superior.');
        } else {
          liveStatusText = `Ciclo finalizado (${activeJob.completedChunks}/${activeJob.totalChunks} blocos concluídos).`;
        }
      }
    } catch (err) {
      if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
        bgOutcomeMsg = 'Tradução pausada com segurança. Todo progresso anterior foi salvo.';
        liveStatusText = 'Tradução pausada com segurança. Todo progresso anterior foi salvo.';
        notify('Tradução pausada. Você pode retomar quando quiser.');
      } else {
        const msg = (err && err.message) || 'Tradução interrompida por erro na IA.';
        bgOutcome = 'fail';
        bgOutcomeMsg = msg;
        liveStatusText = msg;
        notify(msg);
      }
    } finally {
      running = false;
      activeChunkIndex = -1;
      abortController = null;
      // Encerra só esta tarefa no controlador; a desfixação da aba
      // Ferramentas é dele, e só acontece se nenhuma outra tarefa
      // estiver usando a aba.
      if (bgTask && !bgTask.isStopped()) {
        if (bgOutcome === 'fail') bgTask.fail(bgOutcomeMsg);
        else bgTask.finish(bgOutcomeMsg);
      }
      bgTask = null;
      emitTopbarChange();
      if (!destroyed) {
        render();
        refreshJobsList();
      }
    }
  }

  function pauseTranslationLoop() {
    if (abortController) {
      abortController.abort();
    }
  }

  async function saveContextAndGlossaryEdits() {
    if (!activeJob || savingContext) return;
    savingContext = true;
    render();
    try {
      const nextGlossary = parseGlossaryLines(glossaryDraftText);
      const nextContext = String(contextDraftText || '').trim();
      activeJob.contextSummary = nextContext;
      activeJob.glossary = nextGlossary;
      await nativeBridge.dtSaveChunk(activeJob.id, -1, {
        contextSummary: nextContext,
        glossary: nextGlossary
      });
      glossaryDraftText = glossaryToLines(nextGlossary);
      notify(`Contexto e glossário salvos (${nextGlossary.length} termo(s)).`);
    } catch (err) {
      notify((err && err.message) || 'Erro ao salvar contexto/glossário.');
    } finally {
      savingContext = false;
      if (!destroyed) render();
    }
  }

  async function saveMetadataEdits() {
    if (!activeJob) return;
    try {
      await nativeBridge.dtSaveChunk(activeJob.id, -1, {
        translatedTitle: String(activeJob.translatedTitle || '').trim(),
        author: String(activeJob.author || '').trim(),
        publisher: String(activeJob.publisher || '').trim()
      });
    } catch (err) {
      // ignora silenciosamente no auto-save
    }
  }

  async function runExportBook() {
    if (!activeJob || exporting || running) return;
    exporting = true;
    lastExportResult = null;
    render();
    try {
      await saveMetadataEdits();
      const res = await nativeBridge.dtExportJob(
        activeJob.id,
        exportFormat,
        exportDirPreset,
        {
          pageSize: exportPdfSize,
          paperStyle: exportPdfPaper,
          mirroredMargins: true,
          justifyText: true,
          dropCap: true,
          runningHeader: true,
          pageNumbers: true,
          includeCover: true,
          includeTitlePage: true,
          includeToc: true
        }
      );
      if (destroyed) return;
      if (res && res.ok) {
        lastExportResult = res;
        activeJob.lastOutputPath = res.outputPath || '';
        activeJob.lastOutputFormat = res.format || exportFormat;
        notify(`Arquivo traduzido remontado com sucesso: ${res.fileName}`);
        refreshJobsList();
      }
    } catch (err) {
      notify((err && err.message) || 'Falha ao remontar o livro traduzido.');
    } finally {
      exporting = false;
      if (!destroyed) render();
    }
  }

  async function loadPickerFolder(targetPath) {
    const seq = ++pickerSeq;
    const reqPath = normalizePathSimple(targetPath) || '/storage/emulated/0';
    pickerPath = reqPath;
    pickerLoading = true;
    render();
    try {
      const res = await nativeBridge.fmListDirectory({
        path: reqPath,
        showHidden: false,
        sortBy: 'name',
        sortDir: 'asc'
      });
      if (destroyed || seq !== pickerSeq) return;
      pickerPath = normalizePathSimple((res && res.currentPath) || reqPath);
      pickerParent = (res && res.parentPath) || '';
      const raw = Array.isArray(res && res.entries) ? res.entries : [];
      pickerEntries = raw.filter((e) => e && (e.isDirectory || e.isPdf || e.isEpub));
    } catch (err) {
      if (destroyed || seq !== pickerSeq) return;
      if (reqPath !== '/storage/emulated/0') {
        await loadPickerFolder('/storage/emulated/0');
        return;
      }
      pickerEntries = [];
    } finally {
      if (!destroyed && seq === pickerSeq) {
        pickerLoading = false;
        render();
      }
    }
  }

  async function resetErrorChunks() {
    if (!activeJob || running) return;
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    let count = 0;
    for (const c of chunks) {
      if (c && c.status === 'error') {
        c.status = 'pending';
        c.error = '';
        count++;
      }
    }
    if (!count) {
      notify('Nenhum bloco com erro para reabrir.');
      return;
    }
    try {
      await nativeBridge.dtSaveChunk(activeJob.id, -1, { resetErrors: true });
      recomputeActiveJobStats();
      notify(`${count} bloco(s) com erro reaberto(s) para nova tentativa.`);
      render();
    } catch (err) {
      notify((err && err.message) || 'Erro ao reabrir blocos com falha.');
    }
  }
  function renderAiStatusBannerHtml() {
    if (!hasGeminiApiKey()) {
      return `
        <div class="tdt-warn-box">
          <strong>Chave da API Gemini não configurada.</strong><br/>
          Acesse <strong>Configurações → IA</strong> e informe sua chave Pro e/ou Free Tier para habilitar a tradução automática.
        </div>
      `;
    }

    const snap = getDualInstanceStatusSnapshot();
    const primaryLabel = snap.activePrimary === 'pro'
      ? 'Instância Pro'
      : (snap.activePrimary === 'free' ? 'Instância Free Tier' : 'Nenhuma ativa no momento');

    return `
      <div class="tdt-chip-row">
        <span class="tdt-chip ${snap.activePrimary ? 'tdt-chip--ok' : 'tdt-chip--err'}">
          IA ativa: ${escapeHtml(primaryLabel)}
        </span>
        ${snap.hasProKey ? `
          <span class="tdt-chip">
            Pro mês: US$ ${(Number(snap.proSpentUsd) || 0).toFixed(2)} / US$ ${(Number(snap.proBudgetUsd) || 9.5).toFixed(2)}
          </span>
        ` : ''}
        ${snap.isUsingFailoverToFree ? `
          <span class="tdt-chip tdt-chip--warn">Contingência Free ativa</span>
        ` : ''}
        ${lastUsedModel ? `
          <span class="tdt-chip">Último modelo: ${escapeHtml(lastUsedModel)} (${lastUsedInstance === 'pro' ? 'Pro' : 'Free'})</span>
        ` : ''}
      </div>
      ${lastFailoverNote ? `
        <div class="tdt-warn-box">${escapeHtml(lastFailoverNote)}</div>
      ` : ''}
    `;
  }

  function renderSetupStepHtml() {
    const isPdf = getExtLower(selectedPath) === 'pdf';

    return `
      <section class="tdt-card">
        <div class="tdt-card-head">
          <h2 class="tdt-title">
            ${renderUiIcon('geminiAi', { size: 17 })}
            <span>Tradutor de PDF e EPUB por IA</span>
          </h2>
          <span class="tdt-muted">Fatiamento semântico + contexto contínuo + glossário</span>
        </div>

        ${renderAiStatusBannerHtml()}

        <div class="tdt-file-row">
          <div class="tdt-file-pill" title="${escapeHtml(selectedPath)}">
            ${selectedPath ? escapeHtml(shortFileName(selectedPath)) : 'Nenhum arquivo PDF ou EPUB selecionado'}
          </div>
          <button type="button" class="tdt-btn tdt-btn--primary" id="tdt-btn-pick" ${creatingJob || running ? 'disabled' : ''}>
            ${renderUiIcon('folder', { size: 14 })}
            <span>Escolher PDF / EPUB</span>
          </button>
        </div>

        <div class="tdt-grid-2">
          <div class="tdt-field">
            <label for="tdt-sel-src-lang">Idioma de origem</label>
            <select id="tdt-sel-src-lang" class="tdt-select" ${creatingJob ? 'disabled' : ''}>
              ${SOURCE_LANGUAGES.map((l) => `
                <option value="${l.id}" ${sourceLang === l.id ? 'selected' : ''}>${escapeHtml(l.label)}</option>
              `).join('')}
            </select>
          </div>

          <div class="tdt-field">
            <label for="tdt-sel-tgt-lang">Idioma de destino</label>
            <select id="tdt-sel-tgt-lang" class="tdt-select" ${creatingJob ? 'disabled' : ''}>
              ${TARGET_LANGUAGES.map((l) => `
                <option value="${l.id}" ${targetLang === l.id ? 'selected' : ''}>${escapeHtml(l.label)}</option>
              `).join('')}
            </select>
          </div>

          ${sourceLang === 'other' ? `
            <div class="tdt-field">
              <label for="tdt-inp-custom-lang">Especifique o idioma de origem</label>
              <input type="text" id="tdt-inp-custom-lang" class="tdt-input" value="${escapeHtml(customLang)}" placeholder="Ex.: Grego moderno, Russo, Japonês" ${creatingJob ? 'disabled' : ''} />
            </div>
          ` : ''}

          <div class="tdt-field">
            <label for="tdt-sel-chunk-size">Tamanho dos blocos para a IA</label>
            <select id="tdt-sel-chunk-size" class="tdt-select" ${creatingJob ? 'disabled' : ''}>
              <option value="2200" ${Number(maxChunkChars) === 2200 ? 'selected' : ''}>Conservador (~2.200 caract. — ideal p/ Free Tier)</option>
              <option value="3600" ${Number(maxChunkChars) === 3600 ? 'selected' : ''}>Equilibrado (~3.600 caract. — recomendado)</option>
              <option value="5500" ${Number(maxChunkChars) === 5500 ? 'selected' : ''}>Extenso (~5.500 caract. — menos chamadas)</option>
            </select>
          </div>
        </div>

        ${isPdf ? `
          <div class="tdt-grid-2">
            <div class="tdt-field">
              <label for="tdt-pdf-start">PDF: página inicial</label>
              <input type="number" id="tdt-pdf-start" class="tdt-input" min="1" value="${pdfStartPage}" ${creatingJob ? 'disabled' : ''} />
            </div>
            <div class="tdt-field">
              <label for="tdt-pdf-end">PDF: página final (0 = livro inteiro)</label>
              <input type="number" id="tdt-pdf-end" class="tdt-input" min="0" value="${pdfEndPage}" ${creatingJob ? 'disabled' : ''} />
            </div>
          </div>
        ` : ''}

        <button
          type="button"
          class="tdt-btn tdt-btn--primary"
          style="min-height:42px;font-size:13.5px;width:100%;"
          id="tdt-btn-create-job"
          ${!selectedPath || creatingJob || running ? 'disabled' : ''}
        >
          ${creatingJob ? 'Extraindo capítulos e fatiando blocos...' : 'Preparar Livro e Criar Trabalho Retomável'}
        </button>
      </section>

      <section class="tdt-card">
        <div class="tdt-card-head">
          <h3 class="tdt-title">
            ${renderUiIcon('folder', { size: 16 })}
            <span>Traduções Salvas (Retomar)</span>
          </h3>
          <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-btn-reload-jobs" ${loadingJobs || running ? 'disabled' : ''}>
            ${renderUiIcon('refresh', { size: 13 })}
            <span>Atualizar</span>
          </button>
        </div>
        <div class="tdt-muted">
          Cada bloco concluído é salvo automaticamente em <strong>EstudoBiblico/Backups/DocTranslator</strong>. Você pode pausar, fechar o app e continuar depois do ponto exato.
        </div>

        ${loadingJobs ? '<div class="tdt-muted">Carregando trabalhos salvos...</div>' : ''}
        ${!loadingJobs && !jobsList.length ? '<div class="tdt-muted">Nenhuma tradução iniciada ainda. Escolha um PDF ou EPUB acima.</div>' : ''}

        ${!loadingJobs && jobsList.length ? `
          <div class="tdt-list">
            ${jobsList.map((j) => {
              const total = Math.max(1, Number(j.totalChunks) || 0);
              const done = Math.max(0, Number(j.completedChunks) || 0);
              const pct = Math.min(100, Math.round((done / total) * 100));
              const isCur = activeJob && activeJob.id === j.id;
              const isArmed = armedDeleteJobId === j.id;
              return `
                <div class="tdt-row${isCur ? ' is-active' : ''}">
                  <div class="tdt-row-main" data-tdt-load-job="${escapeHtml(j.id)}">
                    <div class="tdt-row-title">
                      ${escapeHtml(j.translatedTitle || j.title || j.sourceFileName || j.id)}
                      ${isCur ? ' <span class="tdt-chip">Aberto</span>' : ''}
                    </div>
                    <div class="tdt-row-sub">
                      ${escapeHtml(String(j.sourceFormat || '').toUpperCase())} • ${done}/${j.totalChunks || 0} blocos (${pct}%) • ${formatDateBr(j.updatedAt)}
                    </div>
                  </div>
                  <div style="display:flex;gap:5px;flex-shrink:0;">
                    <button type="button" class="tdt-btn tdt-btn--sm tdt-btn--primary" data-tdt-load-job="${escapeHtml(j.id)}" ${running ? 'disabled' : ''}>
                      ${isCur ? 'Continuar' : 'Abrir'}
                    </button>
                    <button
                      type="button"
                      class="tdt-btn tdt-btn--sm ${isArmed ? 'tdt-btn--danger-armed' : 'tdt-btn--danger'}"
                      data-tdt-del-job="${escapeHtml(j.id)}"
                      ${running ? 'disabled' : ''}
                    >${isArmed ? 'Confirmar?' : 'Apagar'}</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderInspectedChunkHtml() {
    if (!activeJob) return '';
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    if (inspectedChunkIndex < 0 || inspectedChunkIndex >= chunks.length) return '';
    const ch = chunks[inspectedChunkIndex];
    if (!ch) return '';

    const origParas = Array.isArray(ch.paragraphs) ? ch.paragraphs : [];
    const trParas = Array.isArray(ch.translatedParagraphs) ? ch.translatedParagraphs : [];

    return `
      <div class="tdt-preview-box" id="tdt-chunk-preview">
        <div class="tdt-card-head">
          <strong>Prévia do Bloco #${inspectedChunkIndex + 1} — ${escapeHtml(ch.translatedChapterTitle || ch.chapterTitle || 'Seção')}</strong>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="tdt-btn tdt-btn--sm tdt-btn--primary" data-tdt-retranslate="${inspectedChunkIndex}" ${running ? 'disabled' : ''}>
              Retraduzir só este bloco
            </button>
            <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-close-preview">Fechar prévia</button>
          </div>
        </div>
        ${ch.error ? `<div class="tdt-warn-box"><strong>Erro registrado:</strong> ${escapeHtml(ch.error)}</div>` : ''}
        <div class="tdt-preview-cols">
          <div class="tdt-preview-col">
            <div class="tdt-muted" style="font-weight:800;margin-bottom:5px;">Original (${origParas.length} parágrafos)</div>
            ${origParas.map((p) => `<p style="margin:0 0 6px;">${escapeHtml(p && p.text)}</p>`).join('')}
          </div>
          <div class="tdt-preview-col">
            <div class="tdt-muted" style="font-weight:800;margin-bottom:5px;">
              Tradução (${ch.status === 'done' ? (ch.modelId || 'IA') : 'Ainda não traduzido'})
            </div>
            ${ch.status === 'done' && trParas.length
              ? trParas.map((t) => `<p style="margin:0 0 6px;">${escapeHtml(t)}</p>`).join('')
              : '<div class="tdt-muted">Execute a tradução para visualizar o texto traduzido deste bloco.</div>'}
          </div>
        </div>
      </div>
    `;
  }

  function renderTranslateStepHtml() {
    if (!activeJob) {
      return `
        <section class="tdt-card">
          <h2 class="tdt-title">Nenhum livro carregado</h2>
          <div class="tdt-muted">Selecione <strong>Preparar</strong> na 2ª caixa da barra superior para escolher um PDF/EPUB ou abrir uma tradução salva.</div>
        </section>
      `;
    }

    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    const total = chunks.length;
    const done = Number(activeJob.completedChunks) || 0;
    const errCount = chunks.filter((c) => c && c.status === 'error').length;
    const pending = Math.max(0, total - done - errCount);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const glossCount = normalizeGlossaryArray(activeJob.glossary).length;

    const totalPages = Math.max(1, Math.ceil(total / CHUNKS_PER_PAGE));
    if (chunkPage > totalPages) chunkPage = totalPages;
    if (chunkPage < 1) chunkPage = 1;
    const startIdx = (chunkPage - 1) * CHUNKS_PER_PAGE;
    const slice = chunks.slice(startIdx, startIdx + CHUNKS_PER_PAGE);

    return `
      <section class="tdt-card">
        <div class="tdt-card-head">
          <h2 class="tdt-title">${escapeHtml(activeJob.translatedTitle || activeJob.title || activeJob.sourceFileName)}</h2>
          <span class="tdt-chip ${pct === 100 ? 'tdt-chip--ok' : ''}">${done}/${total} blocos (${pct}%)</span>
        </div>

        ${renderAiStatusBannerHtml()}

        <div class="tdt-progress-track">
          <div class="tdt-progress-fill" style="width:${pct}%;"></div>
        </div>

        <div class="tdt-chip-row">
          <span class="tdt-chip tdt-chip--ok">Concluídos: ${done}</span>
          <span class="tdt-chip">Pendentes: ${pending}</span>
          ${errCount > 0 ? `<span class="tdt-chip tdt-chip--err">Com erro: ${errCount}</span>` : ''}
          <span class="tdt-chip">Capítulos: ${activeJob.chapterCount || 0}</span>
          <span class="tdt-chip">Glossário: ${glossCount} termo(s)</span>
        </div>

        <div class="tdt-grid-2">
          <div class="tdt-field">
            <label for="tdt-sel-model">Modelo Gemini para os blocos</label>
            <select id="tdt-sel-model" class="tdt-select" ${running ? 'disabled' : ''}>
              <option value="auto" ${preferredModel === 'auto' ? 'selected' : ''}>Automático (3.8 Flash + cascata anti-429)</option>
              ${FREE_TIER_MODELS.map((m) => `
                <option value="${m.id}" ${preferredModel === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>
              `).join('')}
            </select>
          </div>
          <div class="tdt-field" style="justify-content:flex-end;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${!running ? `
                <button type="button" class="tdt-btn tdt-btn--primary" id="tdt-btn-start" ${done >= total && errCount === 0 ? 'disabled' : ''}>
                  ${done > 0 ? 'Retomar Tradução por IA' : 'Iniciar Tradução por IA'}
                </button>
              ` : `
                <button type="button" class="tdt-btn tdt-btn--danger-armed" id="tdt-btn-pause">
                  Pausar Tradução
                </button>
              `}
              ${!running && errCount > 0 ? `
                <button type="button" class="tdt-btn" id="tdt-btn-reset-errors">Reabrir erros (${errCount})</button>
              ` : ''}
              <button type="button" class="tdt-btn" id="tdt-btn-toggle-ctx" ${running ? 'disabled' : ''}>
                ${showContextEditor ? 'Ocultar Contexto/Glossário' : `Contexto & Glossário (${glossCount})`}
              </button>
            </div>
          </div>
        </div>

        ${liveStatusText ? `
          <div class="tdt-muted" style="font-weight:700;color:var(--accent);">
            ${escapeHtml(liveStatusText)}
          </div>
        ` : ''}
      </section>

      ${showContextEditor ? `
        <section class="tdt-card">
          <div class="tdt-card-head">
            <h3 class="tdt-title">Memória de Contexto & Glossário Consistente</h3>
            <button type="button" class="tdt-btn tdt-btn--primary tdt-btn--sm" id="tdt-btn-save-ctx" ${savingContext || running ? 'disabled' : ''}>
              ${savingContext ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
          <div class="tdt-muted">
            O resumo e o glossário abaixo são enviados a cada bloco para manter uniformidade de nomes próprios e termos teológicos do primeiro ao último capítulo.
          </div>
          <div class="tdt-field">
            <label for="tdt-ctx-summary">Resumo contínuo de contexto</label>
            <textarea id="tdt-ctx-summary" class="tdt-textarea" placeholder="Resumo curto do tema e linha argumentativa do livro..." ${running ? 'disabled' : ''}>${escapeHtml(contextDraftText)}</textarea>
          </div>
          <div class="tdt-field">
            <label for="tdt-ctx-glossary">Glossário do livro (um par por linha: Original = Tradução)</label>
            <textarea id="tdt-ctx-glossary" class="tdt-textarea" placeholder="Ex.:\nCovenant = Aliança\nAtonement = Expiação" ${running ? 'disabled' : ''}>${escapeHtml(glossaryDraftText)}</textarea>
          </div>
        </section>
      ` : ''}

      ${renderInspectedChunkHtml()}

      <section class="tdt-card">
        <div class="tdt-card-head">
          <h3 class="tdt-title">Blocos do Livro (${total})</h3>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-chunk-prev" ${chunkPage <= 1 ? 'disabled' : ''}>&larr;</button>
            <span class="tdt-muted">Pág. ${chunkPage}/${totalPages}</span>
            <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-chunk-next" ${chunkPage >= totalPages ? 'disabled' : ''}>&rarr;</button>
          </div>
        </div>

        <div class="tdt-list">
          ${slice.map((ch, localIdx) => {
            const realIdx = startIdx + localIdx;
            const isNow = running && realIdx === activeChunkIndex;
            const isInsp = realIdx === inspectedChunkIndex;
            const statusChip = isNow
              ? '<span class="tdt-chip">Traduzindo...</span>'
              : (ch.status === 'done'
                  ? '<span class="tdt-chip tdt-chip--ok">Concluído</span>'
                  : (ch.status === 'error'
                      ? '<span class="tdt-chip tdt-chip--err">Erro</span>'
                      : '<span class="tdt-chip">Pendente</span>'));
            const paraCount = Array.isArray(ch.paragraphs) ? ch.paragraphs.length : 0;

            return `
              <div class="tdt-row${isNow || isInsp ? ' is-active' : ''}">
                <div class="tdt-row-main" data-tdt-inspect="${realIdx}">
                  <div class="tdt-row-title">
                    Bloco #${realIdx + 1} • ${escapeHtml(ch.translatedChapterTitle || ch.chapterTitle || 'Seção')}
                  </div>
                  <div class="tdt-row-sub">
                    ${paraCount} parágrafos • ${ch.charCount || 0} caract.${ch.modelId ? ` • ${escapeHtml(ch.modelId)}` : ''}${ch.error ? ` • ${escapeHtml(ch.error)}` : ''}
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                  ${statusChip}
                  <button type="button" class="tdt-btn tdt-btn--sm" data-tdt-inspect="${realIdx}">Ver</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderExportStepHtml() {
    if (!activeJob) {
      return `
        <section class="tdt-card">
          <h2 class="tdt-title">Nenhum livro carregado</h2>
          <div class="tdt-muted">Selecione <strong>Preparar</strong> na 2ª caixa da barra superior para escolher um PDF/EPUB ou abrir uma tradução salva.</div>
        </section>
      `;
    }

    const total = Number(activeJob.totalChunks) || 0;
    const done = Number(activeJob.completedChunks) || 0;
    const isPartial = done < total;
    const needsPdfOpts = exportFormat === 'pdf' || exportFormat === 'both';

    return `
      <section class="tdt-card">
        <div class="tdt-card-head">
          <h2 class="tdt-title">
            ${renderUiIcon('exportDoc', { size: 17 })}
            <span>Remontar Livro Traduzido em Arquivo Único</span>
          </h2>
          <span class="tdt-chip ${isPartial ? 'tdt-chip--warn' : 'tdt-chip--ok'}">
            ${done}/${total} blocos traduzidos
          </span>
        </div>

        ${isPartial ? `
          <div class="tdt-warn-box">
            <strong>Tradução parcial (${done} de ${total} blocos concluídos).</strong><br/>
            Você pode gerar uma prévia agora mesmo (blocos pendentes manterão o texto original) ou selecionar <strong>Traduzir</strong> na 2ª caixa para concluir o livro inteiro.
          </div>
        ` : ''}

        <div class="tdt-grid-2">
          <div class="tdt-field">
            <label for="tdt-exp-title">Título final do livro traduzido</label>
            <input type="text" id="tdt-exp-title" class="tdt-input" value="${escapeHtml(activeJob.translatedTitle || activeJob.title || '')}" placeholder="Título em português" ${exporting ? 'disabled' : ''} />
          </div>
          <div class="tdt-field">
            <label for="tdt-exp-author">Autor (opcional)</label>
            <input type="text" id="tdt-exp-author" class="tdt-input" value="${escapeHtml(activeJob.author || '')}" placeholder="Autor" ${exporting ? 'disabled' : ''} />
          </div>
          <div class="tdt-field">
            <label for="tdt-exp-format">Formato do arquivo único final</label>
            <select id="tdt-exp-format" class="tdt-select" ${exporting ? 'disabled' : ''}>
              <option value="epub" ${exportFormat === 'epub' ? 'selected' : ''}>EPUB único (com capa e Sumário interativo)</option>
              <option value="pdf" ${exportFormat === 'pdf' ? 'selected' : ''}>PDF diagramado de Livro Físico (2 passagens)</option>
              <option value="both" ${exportFormat === 'both' ? 'selected' : ''}>Ambos (gerar EPUB + PDF de Livro Físico)</option>
            </select>
          </div>
          <div class="tdt-field">
            <label for="tdt-exp-dir">Pasta de destino</label>
            <select id="tdt-exp-dir" class="tdt-select" ${exporting ? 'disabled' : ''}>
              <option value="exports" ${exportDirPreset === 'exports' ? 'selected' : ''}>EstudoBiblico/Exportacoes</option>
              <option value="library" ${exportDirPreset === 'library' ? 'selected' : ''}>EstudoBiblico/Modulos/Biblioteca</option>
              <option value="same" ${exportDirPreset === 'same' ? 'selected' : ''}>Mesma pasta do arquivo original</option>
            </select>
          </div>
        </div>

        ${needsPdfOpts ? `
          <div class="tdt-grid-2">
            <div class="tdt-field">
              <label for="tdt-exp-pdf-size">Formato da página do PDF</label>
              <select id="tdt-exp-pdf-size" class="tdt-select" ${exporting ? 'disabled' : ''}>
                <option value="14x21" ${exportPdfSize === '14x21' ? 'selected' : ''}>14 × 21 cm (Livro Brasileiro Padrão)</option>
                <option value="16x23" ${exportPdfSize === '16x23' ? 'selected' : ''}>16 × 23 cm (Acadêmico / Teológico)</option>
                <option value="a5" ${exportPdfSize === 'a5' ? 'selected' : ''}>A5 (14,8 × 21 cm)</option>
                <option value="12x18" ${exportPdfSize === '12x18' ? 'selected' : ''}>12 × 18 cm (Edição de Bolso)</option>
              </select>
            </div>
            <div class="tdt-field">
              <label for="tdt-exp-pdf-paper">Acabamento do papel no PDF</label>
              <select id="tdt-exp-pdf-paper" class="tdt-select" ${exporting ? 'disabled' : ''}>
                <option value="scanned" ${exportPdfPaper === 'scanned' ? 'selected' : ''}>Livro Físico Digitalizado (Creme + textura + lombada)</option>
                <option value="cream" ${exportPdfPaper === 'cream' ? 'selected' : ''}>Papel Pólen / Creme Editorial</option>
                <option value="white" ${exportPdfPaper === 'white' ? 'selected' : ''}>Papel Branco Editorial</option>
              </select>
            </div>
          </div>
        ` : ''}

        <button
          type="button"
          class="tdt-btn tdt-btn--primary"
          style="min-height:44px;font-size:14px;width:100%;"
          id="tdt-btn-export"
          ${exporting || running ? 'disabled' : ''}
        >
          ${exporting ? 'Remontando capítulos e gerando arquivo único...' : 'Gerar Arquivo Traduzido Agora'}
        </button>

        ${lastExportResult && lastExportResult.ok ? `
          <div class="tdt-success-box">
            <strong style="color:#1b5e20;">Livro traduzido remontado com sucesso!</strong>
            <div class="tdt-muted" style="color:var(--text-main);">
              <strong>Arquivo principal:</strong> ${escapeHtml(lastExportResult.fileName)}<br/>
              <strong>Capítulos:</strong> ${lastExportResult.chapterCount} • <strong>Tamanho:</strong> ${formatBytes(lastExportResult.sizeBytes)} • <strong>Tempo:</strong> ${((lastExportResult.elapsedMs || 0) / 1000).toFixed(1).replace('.', ',')}s<br/>
              ${lastExportResult.epubPath ? `<strong>EPUB:</strong> ${escapeHtml(lastExportResult.epubPath)}<br/>` : ''}
              ${lastExportResult.pdfPath ? `<strong>PDF (${lastExportResult.pdfPages} pág.):</strong> ${escapeHtml(lastExportResult.pdfPath)}<br/>` : ''}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="tdt-btn tdt-btn--primary" id="tdt-btn-open-explorer">
                Ver no Explorador de Arquivos
              </button>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderPickerHtml() {
    if (!pickerOpen) return '';
    const curNorm = normalizePathSimple(pickerPath).toLowerCase();
    return `
      <div class="tdt-picker-backdrop" id="tdt-picker-backdrop">
        <div class="tdt-picker-card">
          <div class="tdt-picker-head">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong>Selecionar PDF ou EPUB para traduzir</strong>
              <button type="button" class="tdt-btn tdt-btn--sm" data-tdt-picker-close="1">Fechar</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${PICKER_SHORTCUTS.map((sc) => {
                const isAct = normalizePathSimple(sc.path).toLowerCase() === curNorm;
                return `<button type="button" class="tdt-btn tdt-btn--sm${isAct ? ' tdt-btn--primary' : ''}" data-tdt-pick-nav="${escapeHtml(sc.path)}" aria-pressed="${isAct ? 'true' : 'false'}">${escapeHtml(sc.label)}</button>`;
              }).join('')}
            </div>
            <div class="tdt-muted" style="word-break:break-all;">${escapeHtml(pickerPath)}</div>
          </div>
          <div class="tdt-picker-list">
            ${pickerParent ? `
              <button type="button" class="tdt-picker-item" data-tdt-pick-nav="${escapeHtml(pickerParent)}">
                <span>&uarr; Voltar pasta anterior</span>
                <span class="tdt-muted">DIR</span>
              </button>
            ` : ''}
            ${pickerLoading ? '<div class="tdt-muted" style="padding:14px;text-align:center;">Carregando pasta...</div>' : ''}
            ${!pickerLoading && !pickerEntries.length ? '<div class="tdt-muted" style="padding:14px;text-align:center;">Nenhuma pasta ou arquivo PDF/EPUB encontrado aqui.</div>' : ''}
            ${!pickerLoading ? pickerEntries.map((e) => `
              <button
                type="button"
                class="tdt-picker-item"
                ${e.isDirectory ? `data-tdt-pick-nav="${escapeHtml(e.path)}"` : `data-tdt-pick-file="${escapeHtml(e.path)}"`}
              >
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${e.isDirectory ? '' : (e.isEpub ? '' : '')}${escapeHtml(e.name)}
                </span>
                <span class="tdt-muted">${e.isDirectory ? 'Pasta' : formatBytes(e.sizeBytes)}</span>
              </button>
            `).join('') : ''}
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    if (!hostEl || destroyed) return;
    const prevScroll = hostEl.querySelector('#tdt-scroll')?.scrollTop || 0;

    let stepBody = '';
    if (activeStep === 'setup') stepBody = renderSetupStepHtml();
    else if (activeStep === 'translate') stepBody = renderTranslateStepHtml();
    else stepBody = renderExportStepHtml();

    hostEl.innerHTML = `
      <div class="tdt-root">
        <div class="tdt-scroll" id="tdt-scroll">
          <div class="tdt-shell">
            ${stepBody}
          </div>
        </div>
        ${renderPickerHtml()}
      </div>
    `;

    const newScroll = hostEl.querySelector('#tdt-scroll');
    if (newScroll && prevScroll > 0) newScroll.scrollTop = prevScroll;
  }

  function onHostClick(ev) {
    if (destroyed) return;

    // Fecha o seletor SOMENTE se clicar exatamente no fundo escuro ou no botão "Fechar"
    if (ev.target && ev.target.id === 'tdt-picker-backdrop') {
      pickerOpen = false;
      render();
      return;
    }
    if (ev.target.closest('[data-tdt-picker-close]')) {
      pickerOpen = false;
      render();
      return;
    }

    const pickNav = ev.target.closest('[data-tdt-pick-nav]');
    if (pickNav) {
      const target = pickNav.getAttribute('data-tdt-pick-nav') || '';
      if (target) loadPickerFolder(target);
      return;
    }

    const pickFile = ev.target.closest('[data-tdt-pick-file]');
    if (pickFile) {
      const fPath = pickFile.getAttribute('data-tdt-pick-file') || '';
      pickerOpen = false;
      if (fPath) {
        selectedPath = fPath;
        pdfStartPage = 1;
        pdfEndPage = 0;
      }
      render();
      return;
    }

    if (ev.target.closest('#tdt-btn-pick')) {
      pickerOpen = true;
      loadPickerFolder(selectedPath ? parentDirOf(selectedPath) : pickerPath);
      return;
    }

    if (ev.target.closest('#tdt-btn-create-job')) {
      createNewJobFromSelectedFile();
      return;
    }

    if (ev.target.closest('#tdt-btn-reload-jobs')) {
      refreshJobsList();
      return;
    }

    const delJobBtn = ev.target.closest('[data-tdt-del-job]');
    if (delJobBtn) {
      ev.stopPropagation();
      deleteJobById(delJobBtn.getAttribute('data-tdt-del-job') || '');
      return;
    }

    const loadJobEl = ev.target.closest('[data-tdt-load-job]');
    if (loadJobEl) {
      loadJobById(loadJobEl.getAttribute('data-tdt-load-job') || '', true);
      return;
    }

    if (ev.target.closest('#tdt-btn-start')) {
      startTranslationLoop();
      return;
    }

    if (ev.target.closest('#tdt-btn-pause')) {
      pauseTranslationLoop();
      return;
    }

    if (ev.target.closest('#tdt-btn-reset-errors')) {
      resetErrorChunks();
      return;
    }

    if (ev.target.closest('#tdt-btn-toggle-ctx')) {
      showContextEditor = !showContextEditor;
      if (showContextEditor) syncDraftsFromActiveJob();
      render();
      return;
    }

    if (ev.target.closest('#tdt-btn-save-ctx')) {
      saveContextAndGlossaryEdits();
      return;
    }

    const retranslateBtn = ev.target.closest('[data-tdt-retranslate]');
    if (retranslateBtn && !running) {
      const idx = Number(retranslateBtn.getAttribute('data-tdt-retranslate'));
      if (Number.isInteger(idx) && idx >= 0) {
        startTranslationLoop({ onlyIndex: idx });
      }
      return;
    }

    if (ev.target.closest('#tdt-close-preview')) {
      inspectedChunkIndex = -1;
      render();
      return;
    }

    const inspectEl = ev.target.closest('[data-tdt-inspect]');
    if (inspectEl) {
      const idx = Number(inspectEl.getAttribute('data-tdt-inspect'));
      if (Number.isInteger(idx) && idx >= 0) {
        inspectedChunkIndex = idx;
        render();
        window.requestAnimationFrame(() => {
          hostEl?.querySelector('#tdt-chunk-preview')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return;
    }

    if (ev.target.closest('#tdt-chunk-prev') && chunkPage > 1) {
      chunkPage--;
      render();
      return;
    }

    if (ev.target.closest('#tdt-chunk-next')) {
      chunkPage++;
      render();
      return;
    }

    if (ev.target.closest('#tdt-btn-export')) {
      runExportBook();
      return;
    }

    if (ev.target.closest('#tdt-btn-open-explorer')) {
      if (typeof onSwitchTab === 'function') onSwitchTab('explorer');
    }
  }

  function onHostInput(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t || !t.id) return;

    if (t.id === 'tdt-inp-custom-lang') { customLang = t.value || ''; return; }
    if (t.id === 'tdt-pdf-start') { pdfStartPage = Math.max(1, Number(t.value) || 1); return; }
    if (t.id === 'tdt-pdf-end') { pdfEndPage = Math.max(0, Number(t.value) || 0); return; }
    if (t.id === 'tdt-ctx-summary') { contextDraftText = t.value || ''; return; }
    if (t.id === 'tdt-ctx-glossary') { glossaryDraftText = t.value || ''; return; }

    if (activeJob) {
      if (t.id === 'tdt-exp-title') { activeJob.translatedTitle = t.value || ''; return; }
      if (t.id === 'tdt-exp-author') { activeJob.author = t.value || ''; return; }
    }
  }

  function onHostChange(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t || !t.id) return;

    if (t.id === 'tdt-sel-src-lang') {
      sourceLang = t.value || 'auto';
      render();
      return;
    }
    if (t.id === 'tdt-sel-tgt-lang') {
      targetLang = t.value || 'pt-BR';
      return;
    }
    if (t.id === 'tdt-sel-chunk-size') {
      maxChunkChars = Number(t.value) || 3600;
      return;
    }
    if (t.id === 'tdt-sel-model') {
      preferredModel = t.value || 'auto';
      return;
    }
    if (t.id === 'tdt-exp-format') {
      exportFormat = t.value || 'epub';
      render();
      return;
    }
    if (t.id === 'tdt-exp-dir') {
      exportDirPreset = t.value || 'exports';
      return;
    }
    if (t.id === 'tdt-exp-pdf-size') {
      exportPdfSize = t.value || '14x21';
      return;
    }
    if (t.id === 'tdt-exp-pdf-paper') {
      exportPdfPaper = t.value || 'scanned';
    }
  }

  if (hostEl) {
    hostEl.addEventListener('click', onHostClick);
    hostEl.addEventListener('input', onHostInput);
    hostEl.addEventListener('change', onHostChange);
  }

  render();
  refreshJobsList();

  return {
    getTopbarState() {
      return {
        activeStep,
        running,
        completedChunks: activeJob ? (Number(activeJob.completedChunks) || 0) : 0,
        totalChunks: activeJob ? (Number(activeJob.totalChunks) || 0) : 0
      };
    },
    setStep(nextStep) {
      const valid = ['setup', 'translate', 'export'];
      if (!valid.includes(nextStep)) return;
      if (running && nextStep !== 'translate') {
        notify('Pause a tradução antes de sair da etapa Traduzir.');
        return;
      }
      activeStep = nextStep;
      render();
      emitTopbarChange();
    },
    destroy() {
      destroyed = true;
      if (abortController) {
        try { abortController.abort(); } catch (err) { /* noop */ }
        abortController = null;
      }
      if (armedDeleteTimer) {
        window.clearTimeout(armedDeleteTimer);
        armedDeleteTimer = null;
      }
      if (hostEl) {
        hostEl.removeEventListener('click', onHostClick);
        hostEl.removeEventListener('input', onHostInput);
        hostEl.removeEventListener('change', onHostChange);
        hostEl.innerHTML = '';
      }
    }
  };
}

// FIM tools-doc-translator.js
