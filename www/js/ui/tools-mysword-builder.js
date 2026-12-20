/**
 * Criador de Módulos MySword v2 (Totalmente Autônomo + Área de Teste Integrada).
 * - Recebe arquivo do seletor ou diretamente da Biblioteca (com metadados preenchidos).
 * - O usuário escolhe apenas o tipo (Bíblia, Comentário ou Dicionário) e inicia:
 *   OCR automático -> limpeza de cabeçalhos/rodapés/números -> descarte de pré/pós-texto ->
 *   preservação da Introdução -> estruturação por IA -> compilação SQLite em Staging.
 * - Entrega o módulo pronto na Área de Teste integrada (para os 3 tipos), e só instala no
 *   aplicativo ("Implementar no Aplicativo") após aprovação do usuário.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookName } from '../core/canon.js';
import {
  startMySwordJob,
  getMySwordJobSnapshot,
  subscribeMySwordJob,
  pauseMySwordJob,
  resumeMySwordJob,
  cancelMySwordJob,
  clearMySwordJob,
  suggestAbbreviationFromTitle
} from '../formats/mysword-builder-engine.js';
import { hasGeminiApiKey } from '../ai/gemini-config.js';
import {
  mountMySwordTester,
  ensureMySwordTesterStyles
} from './tools-mysword-tester.js';
import {
  extractDocumentPagesOffline,
  autoMarkPagesOffline,
  countMarkedSegments
} from '../formats/mysword-markup-engine.js';
import {
  buildMarkupSessionId,
  saveMarkupSession,
  loadMarkupSession,
  findMarkupSessionByFile,
  listMarkupSessions,
  deleteMarkupSession
} from '../formats/mysword-markup-store.js';
import {
  mountMySwordMarkupEditor,
  ensureMySwordMarkupStyles
} from './tools-mysword-markup-view.js';
import { renderUiIcon } from './ui-icons.js';

const ANDROID_DOWNLOAD_DIR = '/storage/emulated/0/Download';
const ANDROID_DOCUMENTS_DIR = '/storage/emulated/0/Documents';
const DEFAULT_INBOX_DIR = '/storage/emulated/0/EstudoBiblico/Download';
const DEFAULT_LIBRARY_DIR = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
const DEFAULT_MODULES_DIR = '/storage/emulated/0/EstudoBiblico/Modulos';
const PAGE_SIZE = 40;

const PICKER_SHORTCUTS = Object.freeze([
  { label: 'Download', path: ANDROID_DOWNLOAD_DIR },
  { label: 'Documentos', path: ANDROID_DOCUMENTS_DIR },
  { label: 'Inbox', path: DEFAULT_INBOX_DIR },
  { label: 'Biblioteca', path: DEFAULT_LIBRARY_DIR },
  { label: 'Módulos', path: DEFAULT_MODULES_DIR },
  { label: 'Interno', path: '/storage/emulated/0' }
]);

const SUPPORTED_EXTS = new Set(['pdf', 'epub', 'docx', 'html', 'htm', 'md', 'txt']);

const KIND_OPTIONS = Object.freeze([
  {
    id: 'bible',
    label: 'Bíblia',
    ext: '.bbl.mybible',
    icon: 'bible',
    desc: 'Extrai somente o texto dos versículos bíblicos e guarda a Introdução como nota.'
  },
  {
    id: 'commentary',
    label: 'Comentário',
    ext: '.cmt.mybible',
    icon: 'commentary',
    desc: 'Agrupa todo comentário por porção bíblica e inclui a Introdução como termo.'
  },
  {
    id: 'dictionary',
    label: 'Dicionário',
    ext: '.dct.mybible',
    icon: 'dictionary',
    desc: 'Extrai verbetes completos, inclui a Introdução e cria links entre verbetes remissivos.'
  }
]);

const PIPELINE_STAGES = Object.freeze([
  { id: 'reading', label: 'Leitura do arquivo e OCR automático' },
  { id: 'cleaning', label: 'Limpeza de cabeçalhos, números e rodapés' },
  { id: 'boundaries', label: 'Descarte de capa/sumário/pós-texto e captura da Introdução' },
  { id: 'extracting', label: 'Estruturação inteligente do conteúdo' },
  { id: 'compiling', label: 'Montagem do módulo SQLite e auditoria' }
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

function shortFileName(filePath) {
  const s = String(filePath || '').trim();
  if (!s) return '';
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function getExtLower(name) {
  const s = String(name || '').trim();
  const dot = s.lastIndexOf('.');
  return dot > 0 && dot < s.length - 1 ? s.slice(dot + 1).toLowerCase() : '';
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

function formatElapsedClock(startedAt, endAt = 0) {
  const start = Number(startedAt) || 0;
  if (start <= 0) return '00:00';
  const ref = Number(endAt) > 0 ? Number(endAt) : Date.now();
  const totalSec = Math.max(0, Math.floor((ref - start) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatLogTime(ts) {
  const n = Number(ts) || 0;
  if (n <= 0) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date(n));
  } catch (err) {
    return '';
  }
}

function normalizeKind(raw) {
  const k = String(raw || '').trim().toLowerCase();
  if (k === 'bible' || k === 'commentary' || k === 'dictionary') return k;
  return 'dictionary';
}

function getEntryPrimaryLabel(kind, entry, idx) {
  if (!entry) return `#${idx + 1}`;
  if (kind === 'bible') {
    return `${getBookName(Number(entry.book) || 1)} ${entry.chapter || 1}:${entry.verse || 1}`;
  }
  if (kind === 'commentary') {
    const bName = getBookName(Number(entry.book) || 1);
    const ch = Number(entry.chapter) || 0;
    if (ch <= 0) return `${bName} — Introdução`;
    const fv = Number(entry.fromVerse) || 0;
    const tv = Number(entry.toVerse) || fv;
    if (fv <= 0) return `${bName} ${ch} (Capítulo)`;
    return tv > fv ? `${bName} ${ch}:${fv}–${tv}` : `${bName} ${ch}:${fv}`;
  }
  return String(entry.word || '').trim() || `Verbete #${idx + 1}`;
}

function getEntrySnippet(entry) {
  const clean = String((entry && entry.text) || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 105 ? `${clean.slice(0, 105)}…` : (clean || '(vazio)');
}

function createDraftProject(kind = 'dictionary', initialMeta = null, initialFilePath = '') {
  const safeKind = normalizeKind(kind);
  const now = Date.now();
  const rawTitle = String((initialMeta && initialMeta.title) || '').trim()
    || (initialFilePath ? shortFileName(initialFilePath).replace(/\.[^.]+$/, '') : '');
  const abbr = rawTitle ? suggestAbbreviationFromTitle(rawTitle, safeKind) : '';

  return {
    id: `msproj_${now}`,
    kind: safeKind,
    sourceFilePath: String(initialFilePath || '').trim(),
    createdAt: now,
    updatedAt: now,
    stagingPath: '',
    stagingCompiledAt: 0,
    lastCompiledPath: '',
    lastCompiledAt: 0,
    introduction: '',
    pipelineReport: null,
    meta: {
      title: rawTitle,
      abbreviation: abbr,
      description: rawTitle,
      comments: '',
      author: String((initialMeta && initialMeta.author) || '').trim(),
      publisher: String((initialMeta && initialMeta.publisher) || '').trim(),
      language: 'PT',
      version: '1.0',
      rightToLeft: false
    },
    entries: []
  };
}

export function ensureMySwordBuilderStyles() {
  ensureMySwordTesterStyles();
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-msb-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-msb-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tmsb-root {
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
    .tmsb-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .tmsb-shell {
      width: min(940px, 100%);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 28px;
    }
    .tmsb-card {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-surface, #fbf9f4);
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .tmsb-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tmsb-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: var(--text-main);
    }
    .tmsb-muted {
      font-size: 12.2px;
      color: var(--text-muted, #5a616a);
      line-height: 1.48;
    }
    .tmsb-file-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-app, #f5f1e8);
    }
    .tmsb-file-info {
      min-width: 0;
      flex: 1 1 220px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tmsb-file-name {
      font-size: 13.5px;
      font-weight: 800;
      color: var(--text-main);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tmsb-file-path {
      font-size: 11.4px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tmsb-kind-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 9px;
    }
    .tmsb-kind-card {
      text-align: left;
      padding: 12px 13px;
      border-radius: 11px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main);
      font-family: inherit;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 5px;
      transition: border-color 0.14s ease, background-color 0.14s ease;
    }
    .tmsb-kind-card.is-active {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .tmsb-kind-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 13.5px;
      font-weight: 800;
    }
    .tmsb-kind-left {
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .tmsb-kind-ext {
      font-size: 11px;
      font-weight: 700;
      color: var(--text-muted);
    }
    .tmsb-kind-card.is-active .tmsb-kind-ext {
      color: var(--accent, #274c77);
    }
    .tmsb-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 9px;
    }
    .tmsb-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .tmsb-field label {
      font-size: 11.8px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .tmsb-input,
    .tmsb-select,
    .tmsb-textarea {
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background-color: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .tmsb-input,
    .tmsb-select {
      height: 36px;
    }
    .tmsb-textarea {
      min-height: 120px;
      resize: vertical;
      line-height: 1.5;
      font-weight: 500;
    }
    .tmsb-btn {
      min-height: 35px;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
    }
    .tmsb-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tmsb-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .tmsb-btn--lg {
      min-height: 42px;
      padding: 9px 18px;
      font-size: 13.5px;
    }
    .tmsb-btn--sm {
      min-height: 29px;
      padding: 3px 9px;
      font-size: 11.6px;
    }
    .tmsb-btn--danger {
      color: #b71c1c;
      border-color: rgba(183, 28, 28, 0.36);
    }
    .tmsb-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    .tmsb-progress-bar {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: var(--border, rgba(31, 35, 40, 0.14));
      overflow: hidden;
    }
    .tmsb-progress-fill {
      height: 100%;
      background: var(--accent, #274c77);
      border-radius: 999px;
      transition: width 0.22s ease;
    }
    .tmsb-stages {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tmsb-stage-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.3px;
      color: var(--text-muted);
    }
    .tmsb-stage-row.is-done {
      color: var(--text-main);
      font-weight: 600;
    }
    .tmsb-stage-row.is-active {
      color: var(--accent, #274c77);
      font-weight: 800;
    }
    .tmsb-stage-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--border, rgba(31, 35, 40, 0.25));
      flex-shrink: 0;
    }
    .tmsb-stage-row.is-done .tmsb-stage-dot {
      background: #2e7d32;
    }
    .tmsb-stage-row.is-active .tmsb-stage-dot {
      background: var(--accent, #274c77);
    }
    .tmsb-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tmsb-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.13));
      background: var(--bg-app, #f5f1e8);
    }
    .tmsb-row.is-editing {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.08));
    }
    .tmsb-row-main {
      flex: 1 1 auto;
      min-width: 0;
      cursor: pointer;
    }
    .tmsb-row-title {
      font-size: 12.8px;
      font-weight: 800;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tmsb-row-sub {
      font-size: 11.6px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 2px;
    }
    .tmsb-success-box {
      border-radius: 10px;
      border: 1px solid rgba(46, 125, 50, 0.45);
      background: rgba(46, 125, 50, 0.09);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tmsb-warn-box {
      border-radius: 10px;
      border: 1px solid rgba(217, 119, 6, 0.4);
      background: rgba(217, 119, 6, 0.08);
      padding: 10px 12px;
      font-size: 12px;
      line-height: 1.45;
      color: var(--text-main);
    }
    .tmsb-picker-backdrop {
      position: fixed;
      inset: 0;
      z-index: 62;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }
    .tmsb-picker-card {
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
    .tmsb-picker-head {
      padding: 12px 14px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tmsb-picker-list {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .tmsb-picker-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 11px;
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
    .tmsb-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tmsb-status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11.4px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main);
    }
    .tmsb-status-pill.is-paused {
      border-color: rgba(217, 119, 6, 0.45);
      background: rgba(217, 119, 6, 0.12);
      color: #b45309;
    }
    .tmsb-live-log {
      max-height: 155px;
      overflow-y: auto;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11.6px;
      line-height: 1.4;
      -webkit-overflow-scrolling: touch;
    }
    .tmsb-live-log-row {
      display: flex;
      align-items: baseline;
      gap: 7px;
      color: var(--text-main);
    }
    .tmsb-live-log-row.is-warn {
      color: #b45309;
    }
    .tmsb-live-log-row.is-error {
      color: #b71c1c;
    }
    .tmsb-live-log-row.is-success {
      color: #2e7d32;
    }
    .tmsb-live-log-ts {
      flex-shrink: 0;
      font-size: 10.8px;
      font-variant-numeric: tabular-nums;
      color: var(--text-muted);
    }
  `;
}

export function createToolsMySwordBuilder({
  hostEl,
  initialFilePath = '',
  initialMeta = null,
  onToast = null,
  onTopbarStateChange = null
} = {}) {
  ensureMySwordBuilderStyles();
  ensureMySwordMarkupStyles();

  const notify = (msg) => {
    if (!msg) return;
    if (typeof onToast === 'function') onToast(msg);
    else eventBus.emit(EVENTS.TOAST, msg);
  };

  const emitTopbarChange = () => {
    if (typeof onTopbarStateChange === 'function') onTopbarStateChange();
  };

  let activeStep = 'create'; // create | markup | test | records
  let project = createDraftProject('dictionary', initialMeta, initialFilePath);
  let fromLibrary = Boolean(initialFilePath && initialMeta && initialMeta.title);
  let projectsList = [];
  let markupSessionsList = [];
  let loadingProjects = false;
  let dirty = false;
  let saving = false;

  // Estado do Estúdio de Marcação por Cores (off-line + auto-save IndexedDB)
  let markupSession = null;
  let markupCtrl = null;
  let preparingMarkup = false;
  let markupPrepMsg = '';
  let markupPrepPct = 0;

  // Estado do motor autônomo (sincronizado com singleton persistente em segundo plano)
  let running = false;
  let jobStatus = 'idle'; // idle | running | paused | ready | error | cancelled
  let jobStartedAt = 0;
  let jobFinishedAt = 0;
  let jobTitle = '';
  let jobLogs = [];
  let progress = {
    stage: '',
    pct: 0,
    message: '',
    detail: ''
  };
  let lastRunError = '';
  let clockTimer = null;
  let unsubJob = null;

  // Estado de teste e instalação
  let compileResult = null;
  let installedPath = '';
  let installing = false;
  let testerCtrl = null;

  // Estado da visualização de Registros (edição opcional)
  let recordFilter = '';
  let recordPage = 1;
  let editingIdx = -1;

  // Seletor de arquivo
  let pickerOpen = false;
  let pickerPath = DEFAULT_LIBRARY_DIR;
  let pickerParent = '';
  let pickerEntries = [];
  let pickerLoading = false;
  let pickerSeq = 0;

  let armedDeleteId = '';
  let armedDeleteTimer = null;
  let destroyed = false;

  function stopClockTimer() {
    if (clockTimer !== null) {
      window.clearInterval(clockTimer);
      clockTimer = null;
    }
  }

  function ensureClockTimer() {
    if (clockTimer !== null) return;
    clockTimer = window.setInterval(() => {
      if (destroyed || !running) {
        stopClockTimer();
        return;
      }
      const el = hostEl && hostEl.querySelector('#tmsb-prog-elapsed');
      if (el) {
        el.textContent = formatElapsedClock(jobStartedAt);
      }
    }, 1000);
  }

  function applyJobSnapshot(snap, { isInitialMount = false } = {}) {
    if (!snap || destroyed) return;
    const prevRunning = running;
    const prevStatus = jobStatus;

    jobStatus = snap.status || 'idle';
    jobStartedAt = Number(snap.startedAt) || 0;
    jobFinishedAt = Number(snap.finishedAt) || 0;
    jobTitle = String(snap.title || '');
    jobLogs = Array.isArray(snap.logs) ? snap.logs : [];
    progress = {
      stage: (snap.progress && snap.progress.stage) || '',
      pct: Number(snap.progress && snap.progress.pct) || 0,
      message: (snap.progress && snap.progress.message) || '',
      detail: (snap.progress && snap.progress.detail) || ''
    };

    const isActive = jobStatus === 'running' || jobStatus === 'paused';
    running = isActive;

    if (isActive) {
      lastRunError = '';
      if (snap.filePath) project.sourceFilePath = snap.filePath;
      if (snap.kind) project.kind = normalizeKind(snap.kind);
      if (snap.title && !project.meta.title) project.meta.title = snap.title;
      ensureClockTimer();
      emitTopbarChange();
      if (!isInitialMount) {
        if (prevRunning && prevStatus === jobStatus && activeStep === 'create') {
          updateProgressDomOnly();
        } else {
          activeStep = 'create';
          render();
        }
      }
      return;
    }

    stopClockTimer();

    if (jobStatus === 'ready' && snap.project) {
      // Se o usuário acabou de enviar um livro novo pela Biblioteca enquanto havia resultado anterior,
      // só consome automaticamente quando não houver arquivo inicial diferente.
      const shouldConsume = !isInitialMount || !initialFilePath || initialFilePath === snap.filePath;
      if (shouldConsume) {
        project = snap.project;
        compileResult = snap.compileResult || null;
        installedPath = project.lastCompiledPath || '';
        dirty = false;
        lastRunError = '';
        activeStep = 'test';
        clearMySwordJob();
        refreshProjectsList();
        emitTopbarChange();
        if (!isInitialMount) {
          render();
          notify(`Módulo "${project.meta.title}" pronto! Teste abaixo antes de implementar.`);
        }
        return;
      }
    }

    if (jobStatus === 'error' || jobStatus === 'cancelled') {
      if (!isInitialMount || !initialFilePath || initialFilePath === snap.filePath) {
        lastRunError = snap.error || (jobStatus === 'cancelled' ? 'Criação cancelada pelo usuário.' : 'Falha ao criar o módulo.');
      }
      emitTopbarChange();
      if (!isInitialMount && prevStatus !== jobStatus) {
        notify(jobStatus === 'cancelled' ? 'Criação cancelada.' : lastRunError);
        render();
      }
      return;
    }

    if (!isInitialMount && prevRunning) {
      emitTopbarChange();
      render();
    }
  }

  function destroyTester() {
    if (testerCtrl) {
      try { testerCtrl.destroy(); } catch (err) { /* noop */ }
      testerCtrl = null;
    }
  }

  function getStageIndex(stageId) {
    if (stageId === 'intro' || stageId === 'boundaries') return 2;
    if (stageId === 'postprocess' || stageId === 'extracting') return 3;
    if (stageId === 'ready') return 5;
    return PIPELINE_STAGES.findIndex((s) => s.id === stageId);
  }

  function destroyMarkupEditor() {
    if (markupCtrl && typeof markupCtrl.destroy === 'function') {
      try { markupCtrl.destroy(); } catch (err) { /* noop */ }
      markupCtrl = null;
    }
  }

  async function refreshProjectsList() {
    loadingProjects = true;
    try {
      const [res, mkList] = await Promise.all([
        nativeBridge.msbListProjects().catch(() => null),
        listMarkupSessions().catch(() => [])
      ]);
      if (destroyed) return;
      projectsList = Array.isArray(res && res.projects) ? res.projects : [];
      markupSessionsList = Array.isArray(mkList) ? mkList : [];
    } catch (err) {
      projectsList = [];
      markupSessionsList = [];
    } finally {
      loadingProjects = false;
      if (!destroyed && activeStep === 'create' && !running) render();
    }
  }

  async function openMarkupStudioForCurrentFile() {
    if (running || preparingMarkup) return;
    const cleanPath = String(project.sourceFilePath || '').trim();
    if (!cleanPath) {
      notify('Escolha um arquivo antes de abrir a Marcação por Cores.');
      return;
    }

    const title = String(project.meta.title || '').trim()
      || shortFileName(cleanPath).replace(/\.[^.]+$/, '');
    project.meta.title = title;
    if (!String(project.meta.abbreviation || '').trim()) {
      project.meta.abbreviation = suggestAbbreviationFromTitle(title, project.kind);
    }

    // Se já existe sessão salva para este arquivo + tipo, retoma exatamente da página onde parou!
    const existing = await findMarkupSessionByFile(cleanPath, project.kind).catch(() => null);
    if (existing && Array.isArray(existing.pages) && existing.pages.length > 0) {
      markupSession = existing;
      markupSession.meta = { ...project.meta, ...(existing.meta || {}) };
      activeStep = 'markup';
      emitTopbarChange();
      render();
      notify(`Marcação retomada na página ${markupSession.currentPage || 1} de ${markupSession.pages.length}.`);
      return;
    }

    preparingMarkup = true;
    markupPrepPct = 4;
    markupPrepMsg = 'Lendo documento off-line...';
    render();

    try {
      const extracted = await extractDocumentPagesOffline(cleanPath, {
        onProgress: ({ pct, message }) => {
          if (destroyed) return;
          markupPrepPct = pct || markupPrepPct;
          markupPrepMsg = message || markupPrepMsg;
          const mEl = hostEl && hostEl.querySelector('#tmsb-mk-prep-msg');
          const pEl = hostEl && hostEl.querySelector('#tmsb-mk-prep-pct');
          const fEl = hostEl && hostEl.querySelector('#tmsb-mk-prep-fill');
          if (mEl) mEl.textContent = markupPrepMsg;
          if (pEl) pEl.textContent = `${markupPrepPct}%`;
          if (fEl) fEl.style.width = `${markupPrepPct}%`;
        }
      });
      if (destroyed) return;

      const markedPages = autoMarkPagesOffline(extracted.pages, project.kind, {
        onProgress: ({ pct, message }) => {
          if (destroyed) return;
          markupPrepPct = pct || markupPrepPct;
          markupPrepMsg = message || markupPrepMsg;
          const mEl = hostEl && hostEl.querySelector('#tmsb-mk-prep-msg');
          const pEl = hostEl && hostEl.querySelector('#tmsb-mk-prep-pct');
          const fEl = hostEl && hostEl.querySelector('#tmsb-mk-prep-fill');
          if (mEl) mEl.textContent = markupPrepMsg;
          if (pEl) pEl.textContent = `${markupPrepPct}%`;
          if (fEl) fEl.style.width = `${markupPrepPct}%`;
        }
      });

      const counts = countMarkedSegments(markedPages);
      markupSession = {
        id: buildMarkupSessionId(cleanPath, project.kind),
        projectId: project.id || '',
        filePath: cleanPath,
        kind: project.kind,
        meta: { ...project.meta },
        totalPages: markedPages.length,
        currentPage: 1,
        markedCount: counts.total,
        pages: markedPages,
        updatedAt: Date.now()
      };

      await saveMarkupSession(markupSession);
      refreshProjectsList();
      preparingMarkup = false;
      activeStep = 'markup';
      emitTopbarChange();
      render();
      notify(`Pré-marcação off-line concluída (${markedPages.length} págs. • ${counts.total} trechos marcados).`);
    } catch (err) {
      preparingMarkup = false;
      notify((err && err.message) || 'Não foi possível preparar o arquivo para marcação.');
      if (!destroyed) render();
    }
  }

  async function openSavedMarkupSession(sessionId) {
    if (running || preparingMarkup) return;
    try {
      const loaded = await loadMarkupSession(sessionId);
      if (!loaded || !Array.isArray(loaded.pages)) {
        notify('Sessão de marcação não encontrada.');
        return;
      }
      markupSession = loaded;
      project = {
        ...createDraftProject(loaded.kind || 'dictionary', loaded.meta || null, loaded.filePath || ''),
        id: loaded.projectId || project.id
      };
      activeStep = 'markup';
      emitTopbarChange();
      render();
      notify(`Continuando marcação na página ${loaded.currentPage || 1} de ${loaded.pages.length}.`);
    } catch (err) {
      notify((err && err.message) || 'Erro ao abrir sessão de marcação.');
    }
  }

  async function buildModuleFromMarkup(compiled, sessionObj) {
    if (!compiled || !Array.isArray(compiled.entries) || !compiled.entries.length) {
      notify('Nenhum registro encontrado nas marcações.');
      return;
    }

    project.kind = sessionObj.kind || project.kind;
    project.sourceFilePath = sessionObj.filePath || project.sourceFilePath;
    project.meta = {
      ...project.meta,
      ...(sessionObj.meta || {})
    };
    project.introduction = compiled.introHtml || '';
    project.entries = compiled.entries;

    notify(`Compilando ${compiled.entries.length.toLocaleString('pt-BR')} ${Number(compiled.entries.length)===1?'registro':'registros'} pelas marcações...`);
    const saveRes = await nativeBridge.msbSaveProject(project).catch(() => null);
    if (saveRes && saveRes.id) {
      project.id = saveRes.id;
      sessionObj.projectId = saveRes.id;
      await saveMarkupSession(sessionObj).catch(() => {});
    }

    const res = await nativeBridge.msbCompileProject(project, 'STAGING', true);
    if (!res || !res.ok) {
      throw new Error((res && res.message) || 'Falha ao compilar módulo MySword.');
    }

    project.stagingPath = res.outputPath || '';
    project.stagingCompiledAt = Date.now();
    compileResult = res;
    installedPath = '';
    dirty = false;
    await nativeBridge.msbSaveProject(project).catch(() => {});
    refreshProjectsList();

    const warnNote = compiled.warnings && compiled.warnings.length
      ? ` (${compiled.warnings.length} ${Number(compiled.warnings.length)===1?'aviso':'avisos'})`
      : '';
    notify(`Módulo pronto para teste: ${compiled.entries.length.toLocaleString('pt-BR')} ${Number(compiled.entries.length)===1?'registro':'registros'}${warnNote}.`);
    activeStep = 'test';
    emitTopbarChange();
    render();
  }

  async function saveCurrentProject({ silent = false } = {}) {
    if (saving || !project) return false;
    saving = true;
    emitTopbarChange();
    try {
      const res = await nativeBridge.msbSaveProject(project);
      if (res && res.id) project.id = res.id;
      dirty = false;
      if (!silent) notify('Projeto salvo.');
      refreshProjectsList();
      return true;
    } catch (err) {
      if (!silent) notify((err && err.message) || 'Erro ao salvar projeto.');
      return false;
    } finally {
      saving = false;
      emitTopbarChange();
    }
  }

  async function openSavedProject(projectId, targetStep = 'test') {
    if (running) return;
    try {
      const res = await nativeBridge.msbLoadProject(projectId);
      if (!res || !res.project) throw new Error('Projeto não encontrado.');
      project = {
        ...createDraftProject(res.project.kind || 'dictionary'),
        ...res.project,
        meta: {
          ...createDraftProject(res.project.kind || 'dictionary').meta,
          ...(res.project.meta || {})
        },
        entries: Array.isArray(res.project.entries) ? res.project.entries : []
      };
      compileResult = project.stagingPath
        ? {
            ok: true,
            outputPath: project.stagingPath,
            fileName: shortFileName(project.stagingPath),
            insertedCount: project.entries.length,
            sizeBytes: 0
          }
        : null;
      installedPath = project.lastCompiledPath || '';
      dirty = false;
      editingIdx = -1;
      recordPage = 1;
      activeStep = targetStep;
      emitTopbarChange();
      render();
    } catch (err) {
      notify((err && err.message) || 'Não foi possível abrir o projeto.');
    }
  }

  function startAutonomousBuild() {
    if (running) return;
    const cleanPath = String(project.sourceFilePath || '').trim();
    if (!cleanPath) {
      notify('Escolha um arquivo antes de iniciar.');
      return;
    }

    const title = String(project.meta.title || '').trim()
      || shortFileName(cleanPath).replace(/\.[^.]+$/, '');
    project.meta.title = title;
    if (!String(project.meta.abbreviation || '').trim()) {
      project.meta.abbreviation = suggestAbbreviationFromTitle(title, project.kind);
    }

    lastRunError = '';
    installedPath = '';
    compileResult = null;

    startMySwordJob({
      filePath: cleanPath,
      kind: project.kind,
      meta: { ...project.meta },
      projectId: project.id
    });
  }

  async function recompileForTest() {
    if (running || !project.entries.length) return;
    try {
      notify('Recompilando módulo para área de testes...');
      const res = await nativeBridge.msbCompileProject(project, 'STAGING', true);
      if (!res || !res.ok) {
        throw new Error((res && res.message) || 'Falha ao compilar módulo.');
      }
      project.stagingPath = res.outputPath || '';
      project.stagingCompiledAt = Date.now();
      compileResult = res;
      dirty = false;
      await nativeBridge.msbSaveProject(project).catch(() => {});
      activeStep = 'test';
      emitTopbarChange();
      render();
      notify('Módulo atualizado na área de testes.');
    } catch (err) {
      notify((err && err.message) || 'Erro ao compilar módulo.');
    }
  }

  async function installTestedModule() {
    if (installing) return;
    const stagingPath = String(project.stagingPath || (compileResult && compileResult.outputPath) || '').trim();
    if (!stagingPath) {
      notify('Compile o módulo para teste antes de implementar.');
      return;
    }

    installing = true;
    render();
    try {
      const res = await nativeBridge.msbInstallModule(stagingPath, project.kind, true);
      if (!res || !res.ok) {
        throw new Error((res && res.message) || 'Não foi possível implementar o módulo.');
      }
      installedPath = res.installedPath || '';
      project.lastCompiledPath = installedPath;
      project.lastCompiledAt = Date.now();
      await nativeBridge.msbSaveProject(project).catch(() => {});

      if (res.sourcesUpdated && Array.isArray(res.sources) && Array.isArray(res.modules)) {
        store.setSourcesAndModules(res.sources, res.modules);
      } else {
        const [srcRes, modRes] = await Promise.all([
          nativeBridge.listSources().catch(() => null),
          nativeBridge.listModules().catch(() => null)
        ]);
        if (srcRes && modRes) {
          store.setSourcesAndModules(srcRes.sources || [], modRes.modules || []);
        }
      }

      refreshProjectsList();
      notify(`Módulo "${project.meta.title}" implementado! Já está pronto para abrir no aplicativo.`);
    } catch (err) {
      notify((err && err.message) || 'Erro ao implementar módulo no aplicativo.');
    } finally {
      installing = false;
      render();
    }
  }

  // --------------------------------------------------------------------------
  // SELETOR DE ARQUIVOS
  // --------------------------------------------------------------------------

  async function loadPickerDir(dirPath) {
    const seq = ++pickerSeq;
    pickerLoading = true;
    pickerPath = normalizePathSimple(dirPath) || ANDROID_DOWNLOAD_DIR;
    render();
    try {
      const res = await nativeBridge.fmListDirectory({
        path: pickerPath,
        sortBy: 'name',
        sortDir: 'asc',
        showHidden: false
      });
      if (destroyed || seq !== pickerSeq) return;
      pickerPath = normalizePathSimple((res && (res.currentPath || res.path)) || pickerPath);
      pickerParent = String((res && res.parentPath) || '');
      const raw = Array.isArray(res && res.entries) ? res.entries : [];
      pickerEntries = raw.filter((e) => e.isDirectory || SUPPORTED_EXTS.has(getExtLower(e.name)));
    } catch (err) {
      if (destroyed || seq !== pickerSeq) return;
      pickerEntries = [];
      notify((err && err.message) || 'Não foi possível listar a pasta.');
    } finally {
      if (!destroyed && seq === pickerSeq) {
        pickerLoading = false;
        render();
      }
    }
  }

  function selectSourceFile(filePath, fileNameHint = '') {
    const clean = String(filePath || '').trim();
    if (!clean) return;
    const baseName = (fileNameHint || shortFileName(clean)).replace(/\.[^.]+$/, '');
    project.sourceFilePath = clean;
    fromLibrary = false;
    if (!project.meta.title || project.entries.length === 0) {
      project.meta.title = baseName;
      project.meta.description = baseName;
      project.meta.abbreviation = suggestAbbreviationFromTitle(baseName, project.kind);
    }
    pickerOpen = false;
    lastRunError = '';
    emitTopbarChange();
    render();
  }

  // --------------------------------------------------------------------------
  // RENDERIZAÇÃO
  // --------------------------------------------------------------------------

  function renderLiveLogRowsHtml(logs = jobLogs) {
    const list = Array.isArray(logs) ? logs.slice(-25) : [];
    if (!list.length) {
      return '<div class="tmsb-muted">Aguardando primeira etapa...</div>';
    }
    return list.map((item) => {
      const cls = item.level === 'warn'
        ? ' is-warn'
        : (item.level === 'error' ? ' is-error' : (item.level === 'success' ? ' is-success' : ''));
      return `
        <div class="tmsb-live-log-row${cls}">
          <span class="tmsb-live-log-ts">${escapeHtml(formatLogTime(item.ts))}</span>
          <span>${escapeHtml(item.text)}</span>
        </div>
      `;
    }).join('');
  }

  function updateProgressDomOnly() {
    const bar = hostEl.querySelector('#tmsb-prog-fill');
    const pctEl = hostEl.querySelector('#tmsb-prog-pct');
    const msgEl = hostEl.querySelector('#tmsb-prog-msg');
    const detEl = hostEl.querySelector('#tmsb-prog-det');
    const elapsedEl = hostEl.querySelector('#tmsb-prog-elapsed');
    const logBox = hostEl.querySelector('#tmsb-live-log');

    if (bar) bar.style.width = `${progress.pct}%`;
    if (pctEl) pctEl.textContent = `${progress.pct}%`;
    if (msgEl) msgEl.textContent = progress.message || 'Processando...';
    if (detEl) detEl.textContent = progress.detail || '';
    if (elapsedEl) elapsedEl.textContent = formatElapsedClock(jobStartedAt);
    if (logBox) {
      logBox.innerHTML = renderLiveLogRowsHtml(jobLogs);
      logBox.scrollTop = logBox.scrollHeight;
    }

    const curIdx = getStageIndex(progress.stage);
    hostEl.querySelectorAll('[data-tmsb-stage-idx]').forEach((row) => {
      const idx = Number(row.getAttribute('data-tmsb-stage-idx'));
      row.classList.toggle('is-done', curIdx > idx);
      row.classList.toggle('is-active', curIdx === idx);
    });
  }

  function renderCreateStepHtml() {
    const hasFile = Boolean(project.sourceFilePath);
    const aiReady = hasGeminiApiKey();
    const curStageIdx = getStageIndex(progress.stage);
    const isPaused = jobStatus === 'paused';

    return `
      ${running ? `
        <section class="tmsb-card">
          <div class="tmsb-card-head">
            <h3 class="tmsb-title">
              ${renderUiIcon('geminiAi', { size: 16 })}
              <span>${isPaused ? 'Criação pausada' : 'Criando módulo automaticamente...'}</span>
            </h3>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="tmsb-status-pill${isPaused ? ' is-paused' : ''}">
                <span>${isPaused ? 'Pausado' : 'Tempo'}</span>
                <span id="tmsb-prog-elapsed">${formatElapsedClock(jobStartedAt)}</span>
              </span>
              <strong id="tmsb-prog-pct" style="font-variant-numeric:tabular-nums;">${progress.pct}%</strong>
            </div>
          </div>
          ${jobTitle ? `<div class="tmsb-muted" style="font-weight:700;color:var(--text-main);">${escapeHtml(jobTitle)}</div>` : ''}
          <div class="tmsb-progress-bar">
            <div class="tmsb-progress-fill" id="tmsb-prog-fill" style="width:${progress.pct}%;"></div>
          </div>
          <div id="tmsb-prog-msg" style="font-size:13px;font-weight:700;">${escapeHtml(progress.message || 'Processando...')}</div>
          <div id="tmsb-prog-det" class="tmsb-muted">${escapeHtml(progress.detail || '')}</div>
          <div class="tmsb-stages">
            ${PIPELINE_STAGES.map((st, idx) => `
              <div class="tmsb-stage-row${curStageIdx > idx ? ' is-done' : (curStageIdx === idx ? ' is-active' : '')}" data-tmsb-stage-idx="${idx}">
                <span class="tmsb-stage-dot"></span>
                <span>${escapeHtml(st.label)}</span>
              </div>
            `).join('')}
          </div>
          <div class="tmsb-live-log" id="tmsb-live-log" aria-live="polite">
            ${renderLiveLogRowsHtml(jobLogs)}
          </div>
          <div class="tmsb-muted">
            O processamento continua em segundo plano mesmo se você abrir a Bíblia ou outra aba. Assim que terminar, o módulo abrirá pronto na Área de Teste.
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="tmsb-btn" id="tmsb-btn-toggle-pause">
              ${isPaused ? 'Retomar criação' : 'Pausar criação'}
            </button>
            <button type="button" class="tmsb-btn tmsb-btn--danger" id="tmsb-btn-cancel-run">Cancelar criação</button>
          </div>
        </section>
      ` : `
        <section class="tmsb-card">
          <div class="tmsb-card-head">
            <h3 class="tmsb-title">${renderUiIcon('folder', { size: 16 })}<span>1. Arquivo de Origem</span></h3>
            ${fromLibrary ? '<span class="tmsb-muted" style="font-weight:700;color:var(--accent);">Enviado da Biblioteca</span>' : ''}
          </div>
          <div class="tmsb-file-box">
            <div class="tmsb-file-info">
              <div class="tmsb-file-name">${hasFile ? escapeHtml(shortFileName(project.sourceFilePath)) : 'Nenhum arquivo selecionado'}</div>
              <div class="tmsb-file-path">${hasFile ? escapeHtml(project.sourceFilePath) : 'Aceita PDF (digital ou escaneado com OCR automático), EPUB, DOCX, HTML e TXT'}</div>
            </div>
            <button type="button" class="tmsb-btn" id="tmsb-btn-pick-file">
              ${renderUiIcon('folder', { size: 14 })}
              <span>${hasFile ? 'Trocar arquivo' : 'Escolher arquivo'}</span>
            </button>
          </div>
        </section>

        <section class="tmsb-card">
          <div class="tmsb-card-head">
            <h3 class="tmsb-title">${renderUiIcon('bible', { size: 16 })}<span>2. Tipo do Módulo MySword</span></h3>
          </div>
          <div class="tmsb-kind-grid">
            ${KIND_OPTIONS.map((opt) => {
              const isAct = project.kind === opt.id;
              return `
                <button type="button" class="tmsb-kind-card${isAct ? ' is-active' : ''}" data-tmsb-kind="${opt.id}">
                  <div class="tmsb-kind-head">
                    <span class="tmsb-kind-left">${renderUiIcon(opt.icon, { size: 16 })}<span>${escapeHtml(opt.label)}</span></span>
                    <span class="tmsb-kind-ext">${escapeHtml(opt.ext)}</span>
                  </div>
                  <div class="tmsb-muted">${escapeHtml(opt.desc)}</div>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <section class="tmsb-card">
          <div class="tmsb-card-head">
            <h3 class="tmsb-title">${renderUiIcon('settings', { size: 16 })}<span>3. Identificação do Módulo</span></h3>
          </div>
          <div class="tmsb-grid-2">
            <div class="tmsb-field">
              <label for="tmsb-meta-title">Nome / Título do módulo</label>
              <input id="tmsb-meta-title" class="tmsb-input" type="text" value="${escapeHtml(project.meta.title)}" placeholder="Ex.: Dicionário Bíblico Wycliffe" />
            </div>
            <div class="tmsb-field">
              <label for="tmsb-meta-abbr">Abreviação (menu)</label>
              <input id="tmsb-meta-abbr" class="tmsb-input" type="text" value="${escapeHtml(project.meta.abbreviation)}" placeholder="Ex.: DBW" maxlength="24" />
            </div>
            <div class="tmsb-field">
              <label for="tmsb-meta-author">Autor (opcional)</label>
              <input id="tmsb-meta-author" class="tmsb-input" type="text" value="${escapeHtml(project.meta.author)}" placeholder="Preenchido automaticamente se disponível" />
            </div>
            <div class="tmsb-field">
              <label for="tmsb-meta-lang">Idioma</label>
              <input id="tmsb-meta-lang" class="tmsb-input" type="text" value="${escapeHtml(project.meta.language || 'PT')}" placeholder="PT" maxlength="10" />
            </div>
          </div>

          ${!aiReady ? `
            <div class="tmsb-warn-box">
              <strong>Chave Gemini não configurada:</strong> o motor ainda funcionará com OCR off-line + análise estrutural local, mas configurar sua chave em <b>Configurações → IA</b> melhora muito a precisão na separação de capítulos, limpeza de rodapés e links entre verbetes.
            </div>
          ` : ''}

          ${lastRunError ? `
            <div class="tmsb-warn-box" style="border-color:rgba(183,28,28,0.45);background:rgba(183,28,28,0.08);display:flex;flex-direction:column;gap:6px;">
              <div><strong>Aviso:</strong> ${escapeHtml(lastRunError)}</div>
              ${jobLogs.length ? `<div class="tmsb-live-log" style="max-height:110px;">${renderLiveLogRowsHtml(jobLogs.slice(-8))}</div>` : ''}
            </div>
          ` : ''}

          ${preparingMarkup ? `
            <div class="tmsb-card" style="padding:10px 12px;margin-top:4px;border-color:var(--accent);">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.6px;font-weight:700;">
                <span id="tmsb-mk-prep-msg">${escapeHtml(markupPrepMsg || 'Preparando marcação off-line...')}</span>
                <strong id="tmsb-mk-prep-pct" style="font-variant-numeric:tabular-nums;">${markupPrepPct}%</strong>
              </div>
              <div class="tmsb-progress-bar" style="margin-top:6px;">
                <div class="tmsb-progress-fill" id="tmsb-mk-prep-fill" style="width:${markupPrepPct}%;"></div>
              </div>
            </div>
          ` : `
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="tmsb-btn tmsb-btn--primary tmsb-btn--lg" id="tmsb-btn-open-markup" ${hasFile ? '' : 'disabled'}>
                <span>Abrir Marcação por Cores (Off-line)</span>
              </button>
              <button type="button" class="tmsb-btn" id="tmsb-btn-start-auto" ${hasFile ? '' : 'disabled'}>
                ${renderUiIcon('geminiAi', { size: 15 })}
                <span>Criar Automaticamente (IA)</span>
              </button>
              ${(project.stagingPath || project.entries.length > 0) ? `
                <button type="button" class="tmsb-btn" id="tmsb-btn-go-test">
                  <span>Abrir Área de Teste</span>
                </button>
              ` : ''}
            </div>
          `}
          <div class="tmsb-muted">
            <strong>Recomendado (Off-line, 0 tokens):</strong> o sistema lê todas as páginas do arquivo localmente, faz a pré-marcação por cores (descartando capa, ficha, sumário, cabeçalhos e rodapés), salva automaticamente a cada ajuste para você fazer aos poucos e constrói o módulo usando <strong>somente o que estiver marcado</strong>.
          </div>
        </section>

        ${markupSessionsList.length ? `
          <section class="tmsb-card">
            <div class="tmsb-card-head">
              <h3 class="tmsb-title">${renderUiIcon('notebook', { size: 15 })}<span>Marcações em Andamento (Auto-Save)</span></h3>
              <span class="tmsb-muted">${markupSessionsList.length} sessão(ões)</span>
            </div>
            <div class="tmsb-list">
              ${markupSessionsList.map((s) => {
                const kindLbl = s.kind === 'bible' ? 'Bíblia' : (s.kind === 'commentary' ? 'Comentário' : 'Dicionário');
                return `
                  <div class="tmsb-row">
                    <div class="tmsb-row-main" data-tmsb-open-mk="${escapeHtml(s.id)}">
                      <div class="tmsb-row-title">${escapeHtml(s.title)}</div>
                      <div class="tmsb-row-sub">${kindLbl} • Pág. ${s.currentPage}/${s.totalPages} • ${s.markedCount.toLocaleString('pt-BR')} ${Number(s.markedCount)===1?'marcado':'marcados'} • ${formatDateBr(s.updatedAt)}</div>
                    </div>
                    <div style="display:flex;gap:6px;flex-shrink:0;">
                      <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--primary" data-tmsb-open-mk="${escapeHtml(s.id)}">Continuar</button>
                      <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--danger" data-tmsb-del-mk="${escapeHtml(s.id)}">Excluir</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}

        <section class="tmsb-card">
          <div class="tmsb-card-head">
            <h3 class="tmsb-title">${renderUiIcon('library', { size: 15 })}<span>Módulos Criados / Rascunhos Salvos</span></h3>
            <span class="tmsb-muted">${loadingProjects ? 'Carregando...' : `${projectsList.length} ${Number(projectsList.length)===1?'salvo':'salvos'}`}</span>
          </div>
          ${projectsList.length ? `
            <div class="tmsb-list">
              ${projectsList.map((p) => {
                const isArmed = armedDeleteId === p.id;
                const kindLbl = p.kind === 'bible' ? 'Bíblia' : (p.kind === 'commentary' ? 'Comentário' : 'Dicionário');
                return `
                  <div class="tmsb-row">
                    <div class="tmsb-row-main" data-tmsb-open-proj="${escapeHtml(p.id)}">
                      <div class="tmsb-row-title">${escapeHtml(p.title || p.abbreviation || p.id)}</div>
                      <div class="tmsb-row-sub">${kindLbl} • ${(Number(p.entryCount) || 0).toLocaleString('pt-BR')} reg. • ${formatDateBr(p.updatedAt)}</div>
                    </div>
                    <div style="display:flex;gap:6px;flex-shrink:0;">
                      <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--primary" data-tmsb-open-proj="${escapeHtml(p.id)}">Testar</button>
                      <button type="button" class="tmsb-btn tmsb-btn--sm ${isArmed ? 'tmsb-btn--danger-armed' : 'tmsb-btn--danger'}" data-tmsb-del-proj="${escapeHtml(p.id)}">
                        ${isArmed ? 'Confirmar' : 'Excluir'}
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<div class="tmsb-muted">Nenhum módulo salvo ainda. Escolha um arquivo acima ou envie qualquer livro diretamente pela Biblioteca.</div>'}
        </section>
      `}
    `;
  }

  function renderRecordsStepHtml() {
    const all = Array.isArray(project.entries) ? project.entries : [];
    const q = String(recordFilter || '').trim().toLowerCase();
    const indexed = all.map((entry, idx) => ({ entry, idx, label: getEntryPrimaryLabel(project.kind, entry, idx) }));
    const filtered = q
      ? indexed.filter((it) => it.label.toLowerCase().includes(q) || String(it.entry.text || '').toLowerCase().includes(q))
      : indexed;

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (recordPage > totalPages) recordPage = totalPages;
    const start = (recordPage - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);
    const editingItem = editingIdx >= 0 && editingIdx < all.length ? all[editingIdx] : null;

    return `
      <section class="tmsb-card">
        <div class="tmsb-card-head">
          <h3 class="tmsb-title">${renderUiIcon('notebook', { size: 15 })}<span>Registros Extraídos (${all.length.toLocaleString('pt-BR')})</span></h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--primary" id="tmsb-rec-recompile" ${all.length ? '' : 'disabled'}>
              Recompilar e Testar
            </button>
          </div>
        </div>
        ${project.kind === 'bible' ? `
          <div class="tmsb-field">
            <label for="tmsb-bible-intro-edit">Nota de Introdução da Bíblia</label>
            <textarea id="tmsb-bible-intro-edit" class="tmsb-textarea" style="min-height:76px;" placeholder="Texto da Introdução (opcional)">${escapeHtml(project.introduction || '')}</textarea>
          </div>
        ` : ''}
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="search" id="tmsb-rec-filter" class="tmsb-input" style="flex:1 1 200px;" placeholder="Filtrar registros..." value="${escapeHtml(recordFilter)}" />
          <span class="tmsb-muted">Página ${recordPage} de ${totalPages}</span>
          <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-rec-prev" ${recordPage > 1 ? '' : 'disabled'}>Anterior</button>
          <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-rec-next" ${recordPage < totalPages ? '' : 'disabled'}>Próxima</button>
        </div>
      </section>

      ${editingItem ? `
        <section class="tmsb-card" style="border-color:var(--accent);">
          <div class="tmsb-card-head">
            <h3 class="tmsb-title">Editando: ${escapeHtml(getEntryPrimaryLabel(project.kind, editingItem, editingIdx))}</h3>
            <div style="display:flex;gap:6px;">
              <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--danger" id="tmsb-edit-del">Remover</button>
              <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-edit-close">Fechar</button>
            </div>
          </div>
          ${project.kind === 'dictionary' ? `
            <div class="tmsb-field">
              <label for="tmsb-edit-word">Verbete</label>
              <input id="tmsb-edit-word" class="tmsb-input" type="text" value="${escapeHtml(editingItem.word || '')}" />
            </div>
          ` : ''}
          <div class="tmsb-field">
            <label for="tmsb-edit-text">Conteúdo</label>
            <textarea id="tmsb-edit-text" class="tmsb-textarea">${escapeHtml(editingItem.text || '')}</textarea>
          </div>
        </section>
      ` : ''}

      <section class="tmsb-card">
        <div class="tmsb-list">
          ${slice.length ? slice.map((it) => `
            <div class="tmsb-row${it.idx === editingIdx ? ' is-editing' : ''}">
              <div class="tmsb-row-main" data-tmsb-edit-idx="${it.idx}">
                <div class="tmsb-row-title">${escapeHtml(it.label)}</div>
                <div class="tmsb-row-sub">${escapeHtml(getEntrySnippet(it.entry))}</div>
              </div>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-edit-idx="${it.idx}">Editar</button>
            </div>
          `).join('') : '<div class="tmsb-muted">Nenhum registro encontrado.</div>'}
        </div>
      </section>
    `;
  }

  function renderPickerModalHtml() {
    if (!pickerOpen) return '';
    const curNorm = normalizePathSimple(pickerPath).toLowerCase();
    return `
      <div class="tmsb-picker-backdrop" id="tmsb-picker-backdrop">
        <div class="tmsb-picker-card" role="dialog" aria-modal="true" aria-label="Escolher arquivo">
          <div class="tmsb-picker-head">
            <div class="tmsb-card-head">
              <strong style="font-size:14px;">Escolher arquivo (PDF, EPUB, DOCX, HTML, TXT)</strong>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-picker-close="1">Fechar</button>
            </div>
            <div class="tmsb-chip-row">
              ${PICKER_SHORTCUTS.map((s) => {
                const isAct = normalizePathSimple(s.path).toLowerCase() === curNorm;
                return `<button type="button" class="tmsb-btn tmsb-btn--sm${isAct ? ' tmsb-btn--primary' : ''}" data-tmsb-pick-dir="${escapeHtml(s.path)}">${escapeHtml(s.label)}</button>`;
              }).join('')}
            </div>
            <div class="tmsb-muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(pickerPath)}</div>
          </div>
          <div class="tmsb-picker-list" id="tmsb-picker-list">
            ${pickerParent ? `
              <button type="button" class="tmsb-picker-item" data-tmsb-pick-dir="${escapeHtml(pickerParent)}">
                <span>.. (Pasta anterior)</span>
                <span class="tmsb-muted">Subir</span>
              </button>
            ` : ''}
            ${pickerLoading ? '<div class="tmsb-muted" style="padding:14px;">Carregando pasta...</div>' : (
              pickerEntries.length ? pickerEntries.map((e) => `
                <button
                  type="button"
                  class="tmsb-picker-item"
                  ${e.isDirectory ? `data-tmsb-pick-dir="${escapeHtml(e.path)}"` : `data-tmsb-pick-file="${escapeHtml(e.path)}" data-tmsb-pick-name="${escapeHtml(e.name)}"`}
                >
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(e.name)}</span>
                  <span class="tmsb-muted">${e.isDirectory ? 'Pasta' : formatBytes(e.sizeBytes)}</span>
                </button>
              `).join('') : '<div class="tmsb-muted" style="padding:14px;">Nenhum arquivo compatível nesta pasta.</div>'
            )}
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    if (destroyed || !hostEl) return;
    destroyTester();
    destroyMarkupEditor();

    let bodyHtml = '';
    if (activeStep === 'create') {
      bodyHtml = renderCreateStepHtml();
    } else if (activeStep === 'markup') {
      bodyHtml = '<div id="tmsb-markup-host"></div>';
    } else if (activeStep === 'test') {
      bodyHtml = '<div id="tmsb-tester-host"></div>';
    } else {
      bodyHtml = renderRecordsStepHtml();
    }

    hostEl.innerHTML = `
      <div class="tmsb-root">
        <div class="tmsb-scroll">
          <div class="tmsb-shell">${bodyHtml}</div>
        </div>
        ${renderPickerModalHtml()}
      </div>
    `;

    bindEvents();

    if (activeStep === 'markup') {
      const mkHost = hostEl.querySelector('#tmsb-markup-host');
      if (mkHost && markupSession) {
        markupCtrl = mountMySwordMarkupEditor({
          containerEl: mkHost,
          session: markupSession,
          onSessionUpdated: () => {
            // Mantém lista atualizada ao voltar
          },
          onBuildFromMarkup: buildModuleFromMarkup,
          onBackToSetup: () => {
            activeStep = 'create';
            emitTopbarChange();
            refreshProjectsList();
            render();
          },
          onToast: notify
        });
      }
      return;
    }

    if (activeStep === 'test') {
      const testerHost = hostEl.querySelector('#tmsb-tester-host');
      if (testerHost) {
        if (!project.entries.length && !project.stagingPath && !project.lastCompiledPath) {
          testerHost.innerHTML = `
            <div class="tmsb-card">
              <h3 class="tmsb-title">Área de Teste</h3>
              <div class="tmsb-muted">Nenhum módulo pronto para testar ainda. Crie um módulo ou abra um projeto salvo na aba <b>Criar</b>.</div>
              <div>
                <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-empty-go-create">Ir para Criar Módulo</button>
              </div>
            </div>
          `;
          testerHost.querySelector('#tmsb-empty-go-create')?.addEventListener('click', () => {
            activeStep = 'create';
            emitTopbarChange();
            render();
          });
        } else {
          testerCtrl = mountMySwordTester({
            containerEl: testerHost,
            project,
            modulePath: project.stagingPath || (compileResult && compileResult.outputPath) || project.lastCompiledPath || '',
            compileResult,
            installedPath,
            installing,
            onInstall: installTestedModule,
            onOpenRecords: () => {
              activeStep = 'records';
              emitTopbarChange();
              render();
            },
            onToast: notify
          });
        }
      }
    }
  }

  function bindEvents() {
    // Picker modal (fechamento seguro apenas no backdrop exato)
    const backdrop = hostEl.querySelector('#tmsb-picker-backdrop');
    backdrop?.addEventListener('click', (ev) => {
      if (ev.target && ev.target.id === 'tmsb-picker-backdrop') {
        pickerOpen = false;
        render();
      }
    });
    hostEl.querySelectorAll('[data-tmsb-picker-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pickerOpen = false;
        render();
      });
    });
    hostEl.querySelectorAll('[data-tmsb-pick-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = btn.getAttribute('data-tmsb-pick-dir') || '';
        if (dir) loadPickerDir(dir);
      });
    });
    hostEl.querySelectorAll('[data-tmsb-pick-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectSourceFile(
          btn.getAttribute('data-tmsb-pick-file') || '',
          btn.getAttribute('data-tmsb-pick-name') || ''
        );
      });
    });

    if (activeStep === 'create') {
      hostEl.querySelector('#tmsb-btn-pick-file')?.addEventListener('click', () => {
        pickerOpen = true;
        loadPickerDir(pickerPath);
      });
      hostEl.querySelectorAll('[data-tmsb-kind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextKind = normalizeKind(btn.getAttribute('data-tmsb-kind'));
          project.kind = nextKind;
          if (project.meta.title) {
            project.meta.abbreviation = suggestAbbreviationFromTitle(project.meta.title, nextKind);
          }
          render();
        });
      });
      hostEl.querySelector('#tmsb-meta-title')?.addEventListener('input', (ev) => {
        project.meta.title = ev.target.value || '';
        project.meta.description = project.meta.title;
        dirty = true;
      });
      hostEl.querySelector('#tmsb-meta-abbr')?.addEventListener('input', (ev) => {
        project.meta.abbreviation = ev.target.value || '';
        dirty = true;
      });
      hostEl.querySelector('#tmsb-meta-author')?.addEventListener('input', (ev) => {
        project.meta.author = ev.target.value || '';
        dirty = true;
      });
      hostEl.querySelector('#tmsb-meta-lang')?.addEventListener('input', (ev) => {
        project.meta.language = (ev.target.value || 'PT').toUpperCase();
        dirty = true;
      });
      hostEl.querySelector('#tmsb-btn-open-markup')?.addEventListener('click', openMarkupStudioForCurrentFile);
      hostEl.querySelector('#tmsb-btn-start-auto')?.addEventListener('click', startAutonomousBuild);
      hostEl.querySelector('#tmsb-btn-go-test')?.addEventListener('click', () => {
        activeStep = 'test';
        emitTopbarChange();
        render();
      });
      hostEl.querySelector('#tmsb-btn-toggle-pause')?.addEventListener('click', () => {
        if (jobStatus === 'paused') {
          resumeMySwordJob();
        } else if (jobStatus === 'running') {
          pauseMySwordJob();
        }
      });
      hostEl.querySelector('#tmsb-btn-cancel-run')?.addEventListener('click', () => {
        cancelMySwordJob();
      });

      hostEl.querySelectorAll('[data-tmsb-open-mk]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.getAttribute('data-tmsb-open-mk') || '';
          if (id) openSavedMarkupSession(id);
        });
      });
      hostEl.querySelectorAll('[data-tmsb-del-mk]').forEach((btn) => {
        btn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const id = btn.getAttribute('data-tmsb-del-mk') || '';
          if (!id) return;
          await deleteMarkupSession(id);
          notify('Sessão de marcação excluída.');
          refreshProjectsList();
        });
      });

      const logBox = hostEl.querySelector('#tmsb-live-log');
      if (logBox) {
        logBox.scrollTop = logBox.scrollHeight;
      }

      hostEl.querySelectorAll('[data-tmsb-open-proj]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.getAttribute('data-tmsb-open-proj') || '';
          if (id) openSavedProject(id, 'test');
        });
      });
      hostEl.querySelectorAll('[data-tmsb-del-proj]').forEach((btn) => {
        btn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const id = btn.getAttribute('data-tmsb-del-proj') || '';
          if (!id) return;
          if (armedDeleteId !== id) {
            armedDeleteId = id;
            if (armedDeleteTimer) window.clearTimeout(armedDeleteTimer);
            armedDeleteTimer = window.setTimeout(() => {
              armedDeleteId = '';
              if (!destroyed && activeStep === 'create') render();
            }, 4000);
            render();
            return;
          }
          armedDeleteId = '';
          try {
            await nativeBridge.msbDeleteProject(id);
            notify('Projeto excluído.');
            refreshProjectsList();
          } catch (err) {
            notify((err && err.message) || 'Erro ao excluir projeto.');
          }
        });
      });
      return;
    }

    if (activeStep === 'records') {
      hostEl.querySelector('#tmsb-rec-recompile')?.addEventListener('click', recompileForTest);
      hostEl.querySelector('#tmsb-bible-intro-edit')?.addEventListener('input', (ev) => {
        project.introduction = ev.target.value || '';
        dirty = true;
        emitTopbarChange();
      });
      const filt = hostEl.querySelector('#tmsb-rec-filter');
      filt?.addEventListener('input', (ev) => {
        recordFilter = ev.target.value || '';
        recordPage = 1;
        const pos = filt.selectionStart;
        render();
        const nextFilt = hostEl.querySelector('#tmsb-rec-filter');
        if (nextFilt) {
          nextFilt.focus();
          if (typeof pos === 'number') nextFilt.setSelectionRange(pos, pos);
        }
      });
      hostEl.querySelector('#tmsb-rec-prev')?.addEventListener('click', () => {
        if (recordPage > 1) {
          recordPage--;
          render();
        }
      });
      hostEl.querySelector('#tmsb-rec-next')?.addEventListener('click', () => {
        recordPage++;
        render();
      });
      hostEl.querySelectorAll('[data-tmsb-edit-idx]').forEach((el) => {
        el.addEventListener('click', () => {
          editingIdx = Number(el.getAttribute('data-tmsb-edit-idx'));
          render();
        });
      });
      hostEl.querySelector('#tmsb-edit-close')?.addEventListener('click', () => {
        editingIdx = -1;
        render();
      });
      hostEl.querySelector('#tmsb-edit-del')?.addEventListener('click', () => {
        if (editingIdx >= 0 && editingIdx < project.entries.length) {
          project.entries.splice(editingIdx, 1);
          editingIdx = -1;
          dirty = true;
          emitTopbarChange();
          render();
        }
      });
      hostEl.querySelector('#tmsb-edit-word')?.addEventListener('input', (ev) => {
        if (editingIdx >= 0 && project.entries[editingIdx]) {
          project.entries[editingIdx].word = ev.target.value || '';
          dirty = true;
          emitTopbarChange();
        }
      });
      hostEl.querySelector('#tmsb-edit-text')?.addEventListener('input', (ev) => {
        if (editingIdx >= 0 && project.entries[editingIdx]) {
          project.entries[editingIdx].text = ev.target.value || '';
          dirty = true;
          emitTopbarChange();
        }
      });
    }
  }

  // Reconecta automaticamente a qualquer tarefa já em andamento ou recém-concluída
  applyJobSnapshot(getMySwordJobSnapshot(), { isInitialMount: true });
  unsubJob = subscribeMySwordJob((snap) => applyJobSnapshot(snap, { isInitialMount: false }));

  render();
  refreshProjectsList();
  emitTopbarChange();

  return {
    getTopbarState() {
      return {
        activeStep,
        entryCount: Array.isArray(project.entries) ? project.entries.length : 0,
        hasCompiled: Boolean(project.stagingPath || (compileResult && compileResult.outputPath)),
        running,
        progressPct: progress.pct,
        dirty,
        saving,
        statusText: running
          ? (jobStatus === 'paused' ? `Pausado ${progress.pct}%` : `${progress.pct}%`)
          : (saving ? 'Salvando...' : (dirty ? 'Pendente' : 'Salvo'))
      };
    },
    setStep(step) {
      if (running && step !== 'create') {
        notify('Aguarde a criação automática terminar ou cancele antes de mudar de tela.');
        return;
      }
      const mapped = step === 'project' ? 'create' : (step === 'compile' ? 'test' : (step === 'content' ? 'records' : step));
      activeStep = ['create', 'markup', 'test', 'records'].includes(mapped) ? mapped : 'create';
      emitTopbarChange();
      render();
    },
    saveNow() {
      return saveCurrentProject({ silent: false });
    },
    destroy() {
      // NUNCA cancela a criação em segundo plano ao trocar de aba/tela: apenas desconecta os ouvintes da UI
      destroyed = true;
      if (typeof unsubJob === 'function') {
        try { unsubJob(); } catch (err) { /* noop */ }
        unsubJob = null;
      }
      stopClockTimer();
      if (armedDeleteTimer) window.clearTimeout(armedDeleteTimer);
      destroyTester();
      destroyMarkupEditor();
    }
  };
}

// FIM tools-mysword-builder.js
