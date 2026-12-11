/**
 * Interface do Criador de Módulos MySword (.bbl, .cmt, .dct, .bok) — Fase 17C.
 * - Projetos salvos continuamente em disco (EstudoBiblico/Backups/MySwordBuilder) com auto-save.
 * - Edição manual paginada, colagem em lote e importação nativa de PDF, EPUB, JSON, CSV/TSV, TXT e SQLite.
 * - Assistente de IA mantido como recurso complementar opcional (acionado sob demanda).
 * - Validação dupla (pré-compilação + auditoria SQLite pós-gravação) e registro automático na biblioteca do app.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookName } from '../core/canon.js';
import { renderUiIcon } from './ui-icons.js';

const DEFAULT_DOWNLOAD_DIR = '/storage/emulated/0/EstudoBiblico/Download';
const DEFAULT_LIBRARY_DIR = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
const DEFAULT_MODULES_DIR = '/storage/emulated/0/EstudoBiblico/Modulos';
const DEFAULT_EXPORTS_DIR = '/storage/emulated/0/EstudoBiblico/Exportacoes';
const DEFAULT_ROOT_DIR = '/storage/emulated/0/EstudoBiblico';
const PAGE_SIZE = 40;

const IMPORTABLE_EXTS = new Set([
  'pdf', 'epub', 'json', 'csv', 'tsv', 'txt', 'db', 'sqlite', 'sqlite3', 'mybible'
]);

const KIND_META = Object.freeze({
  bible: {
    id: 'bible',
    label: 'Bíblia (.bbl.mybible)',
    shortLabel: 'Bíblia',
    ext: '.bbl.mybible',
    icon: 'bible',
    destLabel: 'EstudoBiblico/Modulos/Biblias',
    entryPlural: 'versículos'
  },
  commentary: {
    id: 'commentary',
    label: 'Comentário (.cmt.mybible)',
    shortLabel: 'Comentário',
    ext: '.cmt.mybible',
    icon: 'commentary',
    destLabel: 'EstudoBiblico/Modulos/Comentarios',
    entryPlural: 'comentários'
  },
  dictionary: {
    id: 'dictionary',
    label: 'Dicionário (.dct.mybible)',
    shortLabel: 'Dicionário',
    ext: '.dct.mybible',
    icon: 'dictionary',
    destLabel: 'EstudoBiblico/Modulos/Dicionarios',
    entryPlural: 'verbetes'
  },
  book: {
    id: 'book',
    label: 'Livro / Tópicos (.bok.mybible)',
    shortLabel: 'Livro',
    ext: '.bok.mybible',
    icon: 'library',
    destLabel: 'EstudoBiblico/Modulos/Exegese',
    entryPlural: 'tópicos'
  }
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  return idx > 0 ? s.slice(0, idx) : DEFAULT_DOWNLOAD_DIR;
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

function normalizeKind(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(KIND_META, k) ? k : 'dictionary';
}

function createEmptyProject(kind = 'dictionary') {
  const safeKind = normalizeKind(kind);
  const now = Date.now();
  return {
    id: `msproj_${now}`,
    kind: safeKind,
    createdAt: now,
    updatedAt: now,
    lastCompiledPath: '',
    lastCompiledAt: 0,
    meta: {
      title: '',
      abbreviation: '',
      description: '',
      comments: '',
      author: '',
      publisher: '',
      language: 'PT',
      version: '1.0',
      rightToLeft: false
    },
    entries: []
  };
}

function createBlankEntry(kind, prevEntry = null, totalCount = 0) {
  const k = normalizeKind(kind);
  if (k === 'bible') {
    const book = prevEntry && Number(prevEntry.book) >= 1 ? Number(prevEntry.book) : 1;
    const chapter = prevEntry && Number(prevEntry.chapter) >= 1 ? Number(prevEntry.chapter) : 1;
    const verse = prevEntry && Number(prevEntry.verse) >= 1 ? Number(prevEntry.verse) + 1 : 1;
    return { book, chapter, verse, text: '' };
  }
  if (k === 'commentary') {
    const book = prevEntry && Number(prevEntry.book) >= 1 ? Number(prevEntry.book) : 1;
    const chapter = prevEntry && Number(prevEntry.chapter) >= 0 ? Number(prevEntry.chapter) : 1;
    const nextV = prevEntry && Number(prevEntry.toVerse) >= 1 ? Number(prevEntry.toVerse) + 1 : 1;
    return { book, chapter, fromVerse: nextV, toVerse: nextV, text: '' };
  }
  if (k === 'book') {
    return {
      title: `Tópico ${totalCount + 1}`,
      parentId: 0,
      relativeOrder: totalCount + 1,
      text: ''
    };
  }
  return { word: '', text: '' };
}

function getEntryPrimaryLabel(kind, entry, idx) {
  if (!entry) return `#${idx + 1}`;
  const k = normalizeKind(kind);
  if (k === 'bible') {
    const bName = getBookName(Number(entry.book) || 1);
    return `${bName} ${entry.chapter || 1}:${entry.verse || 1}`;
  }
  if (k === 'commentary') {
    const bName = getBookName(Number(entry.book) || 1);
    const ch = Number(entry.chapter) || 0;
    if (ch <= 0) return `${bName} (Introdução)`;
    const fv = Number(entry.fromVerse) || 0;
    const tv = Number(entry.toVerse) || fv;
    if (fv <= 0) return `${bName} ${ch} (Capítulo)`;
    return tv > fv ? `${bName} ${ch}:${fv}-${tv}` : `${bName} ${ch}:${fv}`;
  }
  if (k === 'book') {
    return String(entry.title || '').trim() || `Tópico #${idx + 1}`;
  }
  return String(entry.word || '').trim() || `Verbete #${idx + 1}`;
}

function getEntryPreviewSnippet(entry) {
  const clean = String((entry && entry.text) || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 92 ? `${clean.slice(0, 92)}…` : (clean || '(vazio)');
}

function getBookSelectOptionsHtml(selectedBookId) {
  const sel = Number(selectedBookId) || 1;
  const parts = [];
  for (let id = 1; id <= 73; id++) {
    const name = getBookName(id);
    if (!name) continue;
    parts.push(`<option value="${id}" ${id === sel ? 'selected' : ''}>${id}. ${escapeHtml(name)}</option>`);
  }
  return parts.join('');
}

function parseBatchPastedText(rawText, kind, fallbackBook = 1, fallbackChapter = 1) {
  const cleanRaw = String(rawText || '').trim();
  if (!cleanRaw) return [];
  const k = normalizeKind(kind);

  // 1. Suporte direto a colagem de JSON (útil para resposta estruturada da IA ou exportações)
  const jsonCandidate = cleanRaw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (jsonCandidate.startsWith('[') || jsonCandidate.startsWith('{')) {
    try {
      const parsed = JSON.parse(jsonCandidate);
      const list = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed.entries) ? parsed.entries : (Array.isArray(parsed.items) ? parsed.items : []));
      if (list.length) {
        const out = [];
        for (const it of list) {
          if (!it || typeof it !== 'object') continue;
          const txt = String(it.text || it.data || it.scripture || it.content || '').trim();
          if (!txt) continue;
          if (k === 'bible') {
            out.push({
              book: Math.max(1, Math.min(73, Number(it.book) || fallbackBook)),
              chapter: Math.max(1, Number(it.chapter) || fallbackChapter),
              verse: Math.max(1, Number(it.verse) || (out.length + 1)),
              text: txt
            });
          } else if (k === 'commentary') {
            const fv = Math.max(0, Number(it.fromVerse ?? it.verse ?? 1) || 0);
            const tv = Math.max(fv, Number(it.toVerse ?? fv) || fv);
            out.push({
              book: Math.max(1, Math.min(73, Number(it.book) || fallbackBook)),
              chapter: Math.max(0, Number(it.chapter ?? fallbackChapter) || 0),
              fromVerse: fv,
              toVerse: tv,
              text: txt
            });
          } else if (k === 'book') {
            out.push({
              title: String(it.title || it.word || `Tópico ${out.length + 1}`).trim(),
              parentId: Math.max(0, Number(it.parentId) || 0),
              relativeOrder: Number(it.relativeOrder) || (out.length + 1),
              text: txt
            });
          } else {
            const word = String(it.word || it.term || it.title || '').trim();
            if (word) out.push({ word, text: txt });
          }
        }
        if (out.length) return out;
      }
    } catch (err) {
      // Segue para parser de texto simples
    }
  }

  // 2. Parser de texto colado linha a linha / blocos
  const lines = cleanRaw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const entries = [];

  if (k === 'bible') {
    let nextVerse = 1;
    for (const rawLine of lines) {
      const ln = rawLine.trim();
      if (!ln) continue;
      // Padrão "1:1 texto" ou "1 texto"
      const mChapV = ln.match(/^(\d{1,3})\s*[:.]\s*(\d{1,3})\s+(.+)$/);
      if (mChapV) {
        const ch = Number(mChapV[1]) || fallbackChapter;
        const vs = Number(mChapV[2]) || nextVerse;
        entries.push({ book: fallbackBook, chapter: ch, verse: vs, text: mChapV[3].trim() });
        nextVerse = vs + 1;
        continue;
      }
      const mOnlyV = ln.match(/^(\d{1,3})[\s.)\-–]+(.+)$/);
      if (mOnlyV) {
        const vs = Number(mOnlyV[1]) || nextVerse;
        entries.push({ book: fallbackBook, chapter: fallbackChapter, verse: vs, text: mOnlyV[2].trim() });
        nextVerse = vs + 1;
        continue;
      }
      entries.push({ book: fallbackBook, chapter: fallbackChapter, verse: nextVerse++, text: ln });
    }
    return entries;
  }

  if (k === 'commentary') {
    let current = null;
    for (const rawLine of lines) {
      const ln = rawLine.trim();
      if (!ln) continue;
      const mRange = ln.match(/^(?:v\.?\s*)?(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*[:\-–—]\s*(.+)$/i);
      if (mRange) {
        if (current) entries.push(current);
        const fv = Number(mRange[1]) || 1;
        const tv = mRange[2] ? Math.max(fv, Number(mRange[2]) || fv) : fv;
        current = {
          book: fallbackBook,
          chapter: fallbackChapter,
          fromVerse: fv,
          toVerse: tv,
          text: mRange[3].trim()
        };
      } else if (current) {
        current.text += `<br/>${ln}`;
      } else {
        current = {
          book: fallbackBook,
          chapter: fallbackChapter,
          fromVerse: 1,
          toVerse: 1,
          text: ln
        };
      }
    }
    if (current) entries.push(current);
    return entries;
  }

  if (k === 'dictionary') {
    for (const rawLine of lines) {
      const ln = rawLine.trim();
      if (!ln) continue;
      const m = ln.match(/^([^:\t\-–—]{2,90})\s*(?:\t|:|—|–|\s-\s)\s*(.+)$/);
      if (m) {
        entries.push({ word: m[1].trim(), text: m[2].trim() });
      }
    }
    return entries;
  }

  // Livro (.bok): separa por linha em branco; 1ª linha = título do tópico, restante = conteúdo
  const blocks = cleanRaw.replace(/\r\n/g, '\n').split(/\n\s*\n/);
  blocks.forEach((blk, idx) => {
    const bLines = blk.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!bLines.length) return;
    const title = bLines[0].slice(0, 120);
    const body = bLines.length > 1 ? bLines.slice(1).map((l) => `<p>${escapeHtml(l)}</p>`).join('') : `<p>${escapeHtml(bLines[0])}</p>`;
    entries.push({
      title,
      parentId: 0,
      relativeOrder: idx + 1,
      text: body
    });
  });
  return entries;
}

function buildAiHelperPrompt(project, topicRequest) {
  const k = normalizeKind(project && project.kind);
  const meta = (project && project.meta) || {};
  const req = String(topicRequest || '').trim();
  const titleHint = meta.title ? ` para o módulo "${meta.title}"` : '';

  if (k === 'bible') {
    return (
      `Atue como editor bíblico para criação de módulo MySword (.bbl.mybible)${titleHint}.\n` +
      `Solicitação: ${req}\n\n` +
      `Retorne APENAS um array JSON válido no formato:\n` +
      `[{"book": 1, "chapter": 1, "verse": 1, "text": "Texto do versículo"}]\n` +
      `Regras: use numeração de livros 1-66 (e 67-73 para deuterocanônicos), preserve tags MySword válidas (<TS>...<Ts>, <FR>...<Fr>, <RF>...<Rf>) apenas se necessário, sem markdown extra fora do JSON.`
    );
  }
  if (k === 'commentary') {
    return (
      `Atue como teólogo e exegeta estruturando verbetes de comentário bíblico MySword (.cmt.mybible)${titleHint}.\n` +
      `Solicitação: ${req}\n\n` +
      `Retorne APENAS um array JSON válido no formato:\n` +
      `[{"book": 43, "chapter": 1, "fromVerse": 1, "toVerse": 3, "text": "<p>Comentário exegético claro em português.</p>"}]\n` +
      `Regras: use HTML simples bem fechado (<p>, <b>, <i>, <br/>) e responda em português do Brasil.`
    );
  }
  if (k === 'book') {
    return (
      `Atue como editor estruturando capítulos/tópicos para um livro MySword (.bok.mybible)${titleHint}.\n` +
      `Solicitação: ${req}\n\n` +
      `Retorne APENAS um array JSON válido no formato:\n` +
      `[{"title": "Título do Tópico", "parentId": 0, "relativeOrder": 1, "text": "<p>Conteúdo estruturado em HTML simples.</p>"}]\n` +
      `Regras: use HTML simples bem fechado e responda em português do Brasil.`
    );
  }
  return (
    `Atue como lexicógrafo bíblico estruturando verbetes de dicionário MySword (.dct.mybible)${titleHint}.\n` +
    `Solicitação: ${req}\n\n` +
    `Retorne APENAS um array JSON válido no formato:\n` +
    `[{"word": "Termo ou Código Strong", "text": "<p>Definição clara, referências bíblicas e uso no contexto.</p>"}]\n` +
    `Regras: use HTML simples bem fechado (<p>, <b>, <i>, <br/>) e responda em português do Brasil.`
  );
}

export function ensureMySwordBuilderStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('tools-msb-styles')) return;

  const st = document.createElement('style');
  st.id = 'tools-msb-styles';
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
    .tmsb-subbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .tmsb-steps {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .tmsb-step-btn {
      min-height: 32px;
      padding: 4px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .tmsb-step-btn.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tmsb-save-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .tmsb-save-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: #2e7d32;
      display: inline-block;
    }
    .tmsb-save-dot.is-dirty {
      background: #d97706;
    }
    .tmsb-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .tmsb-shell {
      width: min(920px, 100%);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 26px;
    }
    .tmsb-card {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-surface, #fbf9f4);
      padding: 14px 15px;
      display: flex;
      flex-direction: column;
      gap: 10px;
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
      gap: 6px;
    }
    .tmsb-muted {
      font-size: 12px;
      color: var(--text-muted, #5a616a);
      line-height: 1.45;
    }
    .tmsb-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 9px;
    }
    .tmsb-grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
      gap: 8px;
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
    .tmsb-input,
    .tmsb-select {
      height: 36px;
    }
    .tmsb-textarea {
      min-height: 118px;
      resize: vertical;
      line-height: 1.5;
      font-weight: 500;
    }
    .tmsb-btn {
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
    .tmsb-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tmsb-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tmsb-btn--danger {
      color: #b71c1c;
      border-color: rgba(183, 28, 28, 0.38);
    }
    .tmsb-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    .tmsb-btn--sm {
      min-height: 28px;
      padding: 3px 8px;
      font-size: 11.5px;
    }
    .tmsb-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tmsb-chip {
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .tmsb-chip--ok {
      background: rgba(46, 125, 50, 0.13);
      color: #1b5e20;
    }
    .tmsb-chip--warn {
      background: rgba(217, 119, 6, 0.14);
      color: #92400e;
    }
    .tmsb-chip--err {
      background: rgba(198, 40, 40, 0.13);
      color: #b71c1c;
    }
    .tmsb-proj-list,
    .tmsb-entries-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tmsb-proj-row,
    .tmsb-entry-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.13));
      background: var(--bg-app, #f5f1e8);
    }
    .tmsb-entry-row.is-editing {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .tmsb-entry-main {
      flex: 1 1 auto;
      min-width: 0;
      cursor: pointer;
    }
    .tmsb-entry-title {
      font-size: 12.8px;
      font-weight: 800;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tmsb-entry-sub {
      font-size: 11.5px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 2px;
    }
    .tmsb-editor-box {
      border-radius: 10px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .tmsb-tag-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .tmsb-issue-list {
      max-height: 200px;
      overflow-y: auto;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      padding: 8px 10px;
      font-size: 12px;
      line-height: 1.5;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tmsb-success-box {
      border-radius: 11px;
      border: 1.5px solid #2e7d32;
      background: rgba(46, 125, 50, 0.09);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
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
  document.head.appendChild(st);
}

export function createToolsMySwordBuilder({
  hostEl,
  initialFilePath = '',
  onToast = null,
  onSwitchTab = null
} = {}) {
  ensureMySwordBuilderStyles();

  const notify = (msg) => {
    if (!msg) return;
    if (typeof onToast === 'function') onToast(msg);
    else eventBus.emit(EVENTS.TOAST, msg);
  };

  let activeStep = 'project'; // project | content | compile
  let projectsList = [];
  let loadingProjects = false;
  let project = createEmptyProject('dictionary');
  let dirty = false;
  let saving = false;
  let lastSavedAt = 0;
  let autoSaveTimer = null;

  // Editor de entradas
  let entryFilter = '';
  let entryPage = 1;
  let editingIndex = -1; // -1 = nenhum aberto
  let showBatchPaste = false;
  let batchText = '';
  let batchBook = 1;
  let batchChapter = 1;

  // Recurso complementar opcional de IA
  let showAiHelper = false;
  let aiPromptTopic = '';

  // Importador de arquivos
  let pendingImportPath = String(initialFilePath || '').trim();
  let importMergeMode = 'append'; // append | replace
  let pdfStartPage = 1;
  let pdfEndPage = 150;
  let importing = false;
  let lastImportNotes = [];
  let pickerOpen = false;
  let pickerPath = DEFAULT_DOWNLOAD_DIR;
  let pickerParent = '';
  let pickerEntries = [];
  let pickerLoading = false;

  // Validação dupla & compilação
  let validating = false;
  let compiling = false;
  let validationResult = null;
  let compileResult = null;
  let outputPreset = 'default'; // default | exports
  let overwriteOutput = true;

  // Confirmação em 2 toques para apagar projeto
  let armedDeleteProjectId = '';
  let armedDeleteTimer = null;
  let destroyed = false;

  function markDirty({ triggerAutoSave = true } = {}) {
    dirty = true;
    validationResult = null;
    if (triggerAutoSave) {
      if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
      autoSaveTimer = window.setTimeout(() => {
        autoSaveTimer = null;
        if (!destroyed && dirty) {
          saveCurrentProject({ silent: true });
        }
      }, 1500);
    }
    updateSaveIndicatorDom();
  }

  function updateSaveIndicatorDom() {
    if (!hostEl) return;
    const dot = hostEl.querySelector('#tmsb-save-dot');
    const txt = hostEl.querySelector('#tmsb-save-label');
    if (dot) dot.classList.toggle('is-dirty', dirty);
    if (txt) {
      if (saving) txt.textContent = 'Salvando rascunho...';
      else if (dirty) txt.textContent = 'Alterações pendentes';
      else if (lastSavedAt > 0) txt.textContent = `Salvo ${formatDateBr(lastSavedAt)}`;
      else txt.textContent = 'Rascunho pronto';
    }
  }

  async function refreshProjectsList() {
    loadingProjects = true;
    render();
    try {
      const res = await nativeBridge.msbListProjects();
      if (destroyed) return;
      projectsList = Array.isArray(res && res.projects) ? res.projects : [];
    } catch (err) {
      if (destroyed) return;
      projectsList = [];
    } finally {
      loadingProjects = false;
      if (!destroyed) render();
    }
  }

  async function saveCurrentProject({ silent = false } = {}) {
    if (saving || destroyed) return false;
    if (autoSaveTimer) {
      window.clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    saving = true;
    updateSaveIndicatorDom();
    try {
      const res = await nativeBridge.msbSaveProject(project);
      if (destroyed) return false;
      if (res && res.ok) {
        project.id = res.id || project.id;
        project.updatedAt = res.updatedAt || Date.now();
        lastSavedAt = project.updatedAt;
        dirty = false;
        if (!silent) notify('Rascunho salvo com segurança no dispositivo.');
        // Atualiza a lista sem perder foco de edição
        nativeBridge.msbListProjects()
          .then((listRes) => {
            if (!destroyed && listRes && Array.isArray(listRes.projects)) {
              projectsList = listRes.projects;
              if (activeStep === 'project') render();
            }
          })
          .catch(() => {});
        return true;
      }
      return false;
    } catch (err) {
      if (!silent) notify((err && err.message) || 'Erro ao salvar rascunho.');
      return false;
    } finally {
      saving = false;
      updateSaveIndicatorDom();
    }
  }

  async function loadProjectById(projectId) {
    if (!projectId) return;
    try {
      const res = await nativeBridge.msbLoadProject(projectId);
      if (destroyed) return;
      if (res && res.ok && res.project) {
        const loaded = res.project;
        project = {
          ...createEmptyProject(loaded.kind || 'dictionary'),
          ...loaded,
          meta: {
            ...createEmptyProject(loaded.kind || 'dictionary').meta,
            ...(loaded.meta || {})
          },
          entries: Array.isArray(loaded.entries) ? loaded.entries : []
        };
        dirty = false;
        lastSavedAt = Number(project.updatedAt) || Date.now();
        editingIndex = -1;
        entryPage = 1;
        entryFilter = '';
        validationResult = null;
        compileResult = null;
        notify(`Projeto "${project.meta.title || project.id}" carregado (${project.entries.length} registros).`);
        render();
      }
    } catch (err) {
      notify((err && err.message) || 'Erro ao abrir projeto salvo.');
    }
  }

  async function deleteProjectById(projectId) {
    if (!projectId) return;
    if (armedDeleteProjectId !== projectId) {
      armedDeleteProjectId = projectId;
      if (armedDeleteTimer) window.clearTimeout(armedDeleteTimer);
      armedDeleteTimer = window.setTimeout(() => {
        armedDeleteProjectId = '';
        armedDeleteTimer = null;
        if (!destroyed) render();
      }, 4500);
      render();
      notify('Toque novamente em "Confirmar" para apagar este rascunho.');
      return;
    }

    armedDeleteProjectId = '';
    try {
      await nativeBridge.msbDeleteProject(projectId);
      if (destroyed) return;
      if (project.id === projectId) {
        project = createEmptyProject('dictionary');
        dirty = false;
        lastSavedAt = 0;
        editingIndex = -1;
      }
      notify('Rascunho excluído.');
      await refreshProjectsList();
    } catch (err) {
      notify((err && err.message) || 'Erro ao apagar rascunho.');
    }
  }

  async function runImportFile(filePath) {
    const clean = String(filePath || '').trim();
    if (!clean || importing) return;

    importing = true;
    lastImportNotes = [];
    render();
    try {
      const res = await nativeBridge.msbImportFromFile(clean, project.kind, {
        startPage: Math.max(1, Number(pdfStartPage) || 1),
        endPage: Math.max(0, Number(pdfEndPage) || 0)
      });
      if (destroyed) return;

      if (!res || !res.ok) {
        notify('Não foi possível importar este arquivo neste ambiente.');
        return;
      }

      const incoming = Array.isArray(res.entries) ? res.entries : [];
      lastImportNotes = Array.isArray(res.notes) ? res.notes : [];

      if (res.detectedKind && res.sourceFormat === 'sqlite' && project.entries.length === 0) {
        project.kind = normalizeKind(res.detectedKind);
      }

      if (res.meta && typeof res.meta === 'object') {
        if (!project.meta.title && res.meta.title) project.meta.title = res.meta.title;
        if (!project.meta.abbreviation && res.meta.abbreviation) project.meta.abbreviation = res.meta.abbreviation;
        if (!project.meta.author && res.meta.author) project.meta.author = res.meta.author;
        if (!project.meta.publisher && res.meta.publisher) project.meta.publisher = res.meta.publisher;
        if (!project.meta.description && res.meta.description) project.meta.description = res.meta.description;
      }

      if (incoming.length > 0) {
        if (importMergeMode === 'replace') {
          project.entries = incoming;
        } else {
          project.entries = [...project.entries, ...incoming];
        }
        editingIndex = -1;
        entryPage = 1;
        markDirty({ triggerAutoSave: true });
        notify(`${incoming.length} registro(s) importado(s) de ${shortFileName(clean)}.`);
      } else {
        notify('Nenhum registro foi extraído do arquivo selecionado.');
      }

      pendingImportPath = clean;
      activeStep = 'content';
    } catch (err) {
      notify((err && err.message) || 'Falha ao importar arquivo.');
    } finally {
      importing = false;
      if (!destroyed) render();
    }
  }

  async function loadPickerFolder(targetPath) {
    pickerLoading = true;
    render();
    try {
      const res = await nativeBridge.fmListDirectory({
        path: targetPath,
        showHidden: false,
        sortBy: 'name',
        sortDir: 'asc'
      });
      if (destroyed) return;
      pickerPath = (res && res.currentPath) || targetPath;
      pickerParent = (res && res.parentPath) || '';
      const raw = Array.isArray(res && res.entries) ? res.entries : [];
      pickerEntries = raw.filter((e) => {
        if (!e) return false;
        if (e.isDirectory) return true;
        return IMPORTABLE_EXTS.has(getExtLower(e.name));
      });
    } catch (err) {
      if (destroyed) return;
      if (targetPath !== '/storage/emulated/0') {
        await loadPickerFolder('/storage/emulated/0');
        return;
      }
      pickerEntries = [];
    } finally {
      pickerLoading = false;
      if (!destroyed) render();
    }
  }

  async function runValidation() {
    if (validating || compiling) return null;
    validating = true;
    render();
    try {
      if (dirty) await saveCurrentProject({ silent: true });
      const res = await nativeBridge.msbValidateProject(project);
      if (destroyed) return null;
      validationResult = res || null;
      if (res && res.valid) {
        notify(`Validação aprovada! ${res.validEntries} registro(s) pronto(s) para compilar.`);
      } else if (res) {
        notify(`Validação encontrou ${res.errorCount || 0} erro(s) para corrigir.`);
      }
      return res;
    } catch (err) {
      notify((err && err.message) || 'Erro na validação do módulo.');
      return null;
    } finally {
      validating = false;
      if (!destroyed) render();
    }
  }

  async function runCompilation() {
    if (compiling || validating) return;
    compiling = true;
    compileResult = null;
    render();
    try {
      if (dirty) await saveCurrentProject({ silent: true });
      const outDir = outputPreset === 'exports' ? DEFAULT_EXPORTS_DIR : '';
      const res = await nativeBridge.msbCompileProject(project, outDir, overwriteOutput);
      if (destroyed) return;

      if (res && res.validation) {
        validationResult = res.validation;
      }

      if (res && res.ok) {
        compileResult = res;
        project.lastCompiledPath = res.outputPath || '';
        project.lastCompiledAt = Date.now();
        dirty = false;
        lastSavedAt = Date.now();

        if (res.sourcesUpdated && Array.isArray(res.sources) && Array.isArray(res.modules)) {
          store.setSourcesAndModules(res.sources, res.modules);
        }
        notify(`Módulo ${res.fileName} compilado e auditado com sucesso!`);
      } else {
        const msg = (res && res.message) || 'A compilação não pôde ser concluída.';
        notify(msg);
      }
    } catch (err) {
      notify((err && err.message) || 'Erro ao compilar o módulo MySword.');
    } finally {
      compiling = false;
      if (!destroyed) render();
    }
  }

  function getFilteredEntryIndices() {
    const q = String(entryFilter || '').trim().toLowerCase();
    const out = [];
    for (let i = 0; i < project.entries.length; i++) {
      if (!q) {
        out.push(i);
        continue;
      }
      const entry = project.entries[i];
      const lbl = getEntryPrimaryLabel(project.kind, entry, i).toLowerCase();
      const txt = String((entry && entry.text) || '').toLowerCase();
      if (lbl.includes(q) || txt.includes(q)) {
        out.push(i);
      }
    }
    return out;
  }

function renderProjectStepHtml() {
    const kMeta = KIND_META[project.kind] || KIND_META.dictionary;
    const m = project.meta || {};

    return `
      <!-- 1. TIPO E METADADOS DO MÓDULO -->
      <section class="tmsb-card">
        <div class="tmsb-card-head">
          <h2 class="tmsb-title">
            ${renderUiIcon(kMeta.icon, { size: 17 })}
            <span>Configuração do Módulo MySword</span>
          </h2>
          <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-btn-new-proj">
            ${renderUiIcon('plus', { size: 13 })}
            <span>Novo projeto</span>
          </button>
        </div>

        <div class="tmsb-grid-2">
          <div class="tmsb-field">
            <label for="tmsb-kind-sel">Tipo de módulo</label>
            <select id="tmsb-kind-sel" class="tmsb-select">
              ${Object.values(KIND_META).map((km) => `
                <option value="${km.id}" ${project.kind === km.id ? 'selected' : ''}>${escapeHtml(km.label)}</option>
              `).join('')}
            </select>
          </div>

          <div class="tmsb-field">
            <label for="tmsb-meta-abbr">Abreviação * (ex.: NVI, COM_EST, DIC_TEOL)</label>
            <input type="text" id="tmsb-meta-abbr" class="tmsb-input" value="${escapeHtml(m.abbreviation || '')}" placeholder="Ex.: DIC_TEOL" maxlength="32" />
          </div>

          <div class="tmsb-field">
            <label for="tmsb-meta-title">Título do módulo *</label>
            <input type="text" id="tmsb-meta-title" class="tmsb-input" value="${escapeHtml(m.title || '')}" placeholder="Ex.: Dicionário Teológico Pessoal" maxlength="140" />
          </div>

          <div class="tmsb-field">
            <label for="tmsb-meta-desc">Descrição (Details.Description)</label>
            <input type="text" id="tmsb-meta-desc" class="tmsb-input" value="${escapeHtml(m.description || '')}" placeholder="Se vazio, usa o título" maxlength="220" />
          </div>

          <div class="tmsb-field">
            <label for="tmsb-meta-author">Autor (opcional)</label>
            <input type="text" id="tmsb-meta-author" class="tmsb-input" value="${escapeHtml(m.author || '')}" placeholder="Nome do autor ou compilador" />
          </div>

          <div class="tmsb-field">
            <label for="tmsb-meta-pub">Editora / Origem (opcional)</label>
            <input type="text" id="tmsb-meta-pub" class="tmsb-input" value="${escapeHtml(m.publisher || '')}" placeholder="Ex.: Estudos Pessoais" />
          </div>
        </div>

        <div class="tmsb-grid-3">
          <div class="tmsb-field">
            <label for="tmsb-meta-lang">Idioma</label>
            <input type="text" id="tmsb-meta-lang" class="tmsb-input" value="${escapeHtml(m.language || 'PT')}" placeholder="PT" maxlength="10" />
          </div>
          <div class="tmsb-field">
            <label for="tmsb-meta-ver">Versão</label>
            <input type="text" id="tmsb-meta-ver" class="tmsb-input" value="${escapeHtml(m.version || '1.0')}" placeholder="1.0" maxlength="20" />
          </div>
          <div class="tmsb-field" style="justify-content:flex-end;">
            <label style="display:flex;align-items:center;gap:7px;height:36px;cursor:pointer;">
              <input type="checkbox" id="tmsb-meta-rtl" ${m.rightToLeft ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--accent);" />
              <span>Texto da direita p/ esquerda (RTL)</span>
            </label>
          </div>
        </div>

        <div class="tmsb-field">
          <label for="tmsb-meta-comments">Notas / Créditos / Licença (Details.Comments)</label>
          <textarea id="tmsb-meta-comments" class="tmsb-textarea" style="min-height:68px;" placeholder="Observações opcionais sobre a fonte, revisão ou licença do módulo...">${escapeHtml(m.comments || '')}</textarea>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <button type="button" class="tmsb-btn" id="tmsb-btn-save-step1">Salvar rascunho</button>
          <button type="button" class="tmsb-btn tmsb-btn--primary" data-tmsb-go-step="content">
            Ir para Conteúdo (${project.entries.length}) &rarr;
          </button>
        </div>
      </section>

      <!-- 2. RASCUNHOS SALVOS EM DISCO -->
      <section class="tmsb-card">
        <div class="tmsb-card-head">
          <h3 class="tmsb-title">
            ${renderUiIcon('folder', { size: 16 })}
            <span>Rascunhos Salvos no Dispositivo</span>
          </h3>
          <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-btn-reload-projs" ${loadingProjects ? 'disabled' : ''}>
            ${renderUiIcon('refresh', { size: 13 })}
            <span>Atualizar</span>
          </button>
        </div>
        <div class="tmsb-muted">
          Todos os projetos são salvos continuamente em <strong>EstudoBiblico/Backups/MySwordBuilder</strong> para continuar depois sem perder progresso.
        </div>

        ${loadingProjects ? '<div class="tmsb-muted">Carregando rascunhos salvos...</div>' : ''}
        ${!loadingProjects && !projectsList.length ? '<div class="tmsb-muted">Nenhum rascunho salvo ainda. Preencha os dados acima e toque em "Salvar rascunho".</div>' : ''}

        ${!loadingProjects && projectsList.length ? `
          <div class="tmsb-proj-list">
            ${projectsList.map((p) => {
              const km = KIND_META[p.kind] || KIND_META.dictionary;
              const isCurrent = p.id === project.id;
              const isArmed = armedDeleteProjectId === p.id;
              return `
                <div class="tmsb-proj-row${isCurrent ? ' is-editing' : ''}">
                  <div class="tmsb-entry-main" data-tmsb-load-proj="${escapeHtml(p.id)}">
                    <div class="tmsb-entry-title">
                      ${escapeHtml(p.title || p.abbreviation || p.id)}
                      ${isCurrent ? ' <span class="tmsb-chip">Aberto</span>' : ''}
                    </div>
                    <div class="tmsb-entry-sub">
                      ${escapeHtml(km.shortLabel)} • ${p.entryCount || 0} registro(s) • Atualizado em ${formatDateBr(p.updatedAt)}
                    </div>
                  </div>
                  <div style="display:flex;gap:5px;flex-shrink:0;">
                    ${!isCurrent ? `<button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--primary" data-tmsb-load-proj="${escapeHtml(p.id)}">Abrir</button>` : ''}
                    <button
                      type="button"
                      class="tmsb-btn tmsb-btn--sm ${isArmed ? 'tmsb-btn--danger-armed' : 'tmsb-btn--danger'}"
                      data-tmsb-del-proj="${escapeHtml(p.id)}"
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

  function renderEntryEditorHtml() {
    if (editingIndex < 0 || editingIndex >= project.entries.length) return '';
    const entry = project.entries[editingIndex];
    const k = project.kind;

    const tags = k === 'bible'
      ? [
          { label: 'Epígrafe <TS>', open: '<TS>', close: '<Ts>' },
          { label: 'Jesus <FR>', open: '<FR>', close: '<Fr>' },
          { label: 'Nota <RF>', open: '<RF>', close: '<Rf>' },
          { label: 'Itálico <FI>', open: '<FI>', close: '<Fi>' }
        ]
      : [
          { label: 'Parágrafo <p>', open: '<p>', close: '</p>' },
          { label: 'Negrito <b>', open: '<b>', close: '</b>' },
          { label: 'Itálico <i>', open: '<i>', close: '</i>' },
          { label: 'Subtítulo <h3>', open: '<h3>', close: '</h3>' },
          { label: 'Quebra <br/>', open: '<br/>', close: '' }
        ];

    return `
      <div class="tmsb-editor-box" id="tmsb-entry-editor">
        <div class="tmsb-card-head">
          <strong>Editando registro #${editingIndex + 1} de ${project.entries.length}</strong>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-ed-prev" ${editingIndex <= 0 ? 'disabled' : ''}>&larr; Ant.</button>
            <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-ed-next" ${editingIndex >= project.entries.length - 1 ? 'disabled' : ''}>Próx. &rarr;</button>
            <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--primary" id="tmsb-ed-add-after">+ Novo próximo</button>
            <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-ed-close">Fechar editor</button>
          </div>
        </div>

        ${k === 'bible' ? `
          <div class="tmsb-grid-3">
            <div class="tmsb-field">
              <label for="tmsb-ed-book">Livro (1–73)</label>
              <select id="tmsb-ed-book" class="tmsb-select">${getBookSelectOptionsHtml(entry.book)}</select>
            </div>
            <div class="tmsb-field">
              <label for="tmsb-ed-chap">Capítulo</label>
              <input type="number" id="tmsb-ed-chap" class="tmsb-input" min="1" max="151" value="${Number(entry.chapter) || 1}" />
            </div>
            <div class="tmsb-field">
              <label for="tmsb-ed-verse">Versículo</label>
              <input type="number" id="tmsb-ed-verse" class="tmsb-input" min="1" max="176" value="${Number(entry.verse) || 1}" />
            </div>
          </div>
        ` : ''}

        ${k === 'commentary' ? `
          <div class="tmsb-grid-2">
            <div class="tmsb-field">
              <label for="tmsb-ed-book">Livro (1–73)</label>
              <select id="tmsb-ed-book" class="tmsb-select">${getBookSelectOptionsHtml(entry.book)}</select>
            </div>
            <div class="tmsb-grid-3">
              <div class="tmsb-field">
                <label for="tmsb-ed-chap">Cap. (0=intro)</label>
                <input type="number" id="tmsb-ed-chap" class="tmsb-input" min="0" max="151" value="${Number(entry.chapter) || 0}" />
              </div>
              <div class="tmsb-field">
                <label for="tmsb-ed-fv">Do vers.</label>
                <input type="number" id="tmsb-ed-fv" class="tmsb-input" min="0" max="176" value="${Number(entry.fromVerse) || 0}" />
              </div>
              <div class="tmsb-field">
                <label for="tmsb-ed-tv">Até vers.</label>
                <input type="number" id="tmsb-ed-tv" class="tmsb-input" min="0" max="176" value="${Number(entry.toVerse) || 0}" />
              </div>
            </div>
          </div>
        ` : ''}

        ${k === 'dictionary' ? `
          <div class="tmsb-field">
            <label for="tmsb-ed-word">Verbete / Termo / Código Strong (Word) *</label>
            <input type="text" id="tmsb-ed-word" class="tmsb-input" value="${escapeHtml(entry.word || '')}" placeholder="Ex.: Graça, Aliança ou G5485" />
          </div>
        ` : ''}

        ${k === 'book' ? `
          <div class="tmsb-grid-2">
            <div class="tmsb-field">
              <label for="tmsb-ed-title">Título do tópico / capítulo *</label>
              <input type="text" id="tmsb-ed-title" class="tmsb-input" value="${escapeHtml(entry.title || '')}" placeholder="Ex.: Capítulo 1 — Introdução" />
            </div>
            <div class="tmsb-grid-2">
              <div class="tmsb-field">
                <label for="tmsb-ed-parent">ID Pai (0=raiz)</label>
                <input type="number" id="tmsb-ed-parent" class="tmsb-input" min="0" value="${Number(entry.parentId) || 0}" />
              </div>
              <div class="tmsb-field">
                <label for="tmsb-ed-order">Ordem</label>
                <input type="number" id="tmsb-ed-order" class="tmsb-input" min="1" value="${Number(entry.relativeOrder) || (editingIndex + 1)}" />
              </div>
            </div>
          </div>
        ` : ''}

        <div class="tmsb-tag-bar">
          ${tags.map((tg) => `
            <button
              type="button"
              class="tmsb-btn tmsb-btn--sm"
              data-tmsb-tag-open="${escapeHtml(tg.open)}"
              data-tmsb-tag-close="${escapeHtml(tg.close)}"
            >${escapeHtml(tg.label)}</button>
          `).join('')}
        </div>

        <div class="tmsb-field">
          <label for="tmsb-ed-text">Conteúdo do registro *</label>
          <textarea id="tmsb-ed-text" class="tmsb-textarea" placeholder="Digite ou cole o texto aqui...">${escapeHtml(entry.text || '')}</textarea>
        </div>

        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <button type="button" class="tmsb-btn tmsb-btn--danger tmsb-btn--sm" data-tmsb-del-entry="${editingIndex}">Excluir este registro</button>
          <button type="button" class="tmsb-btn tmsb-btn--primary tmsb-btn--sm" id="tmsb-ed-save-now">Salvar agora</button>
        </div>
      </div>
    `;
  }

  function renderContentStepHtml() {
    const kMeta = KIND_META[project.kind] || KIND_META.dictionary;
    const isPdfPending = getExtLower(pendingImportPath) === 'pdf';
    const filteredIdx = getFilteredEntryIndices();
    const totalPages = Math.max(1, Math.ceil(filteredIdx.length / PAGE_SIZE));
    if (entryPage > totalPages) entryPage = totalPages;
    if (entryPage < 1) entryPage = 1;
    const startIdx = (entryPage - 1) * PAGE_SIZE;
    const pageIndices = filteredIdx.slice(startIdx, startIdx + PAGE_SIZE);

    return `
      <!-- 1. ENTRADA DE CONTEÚDO: MANUAL, IMPORTAÇÃO E IA COMPLEMENTAR -->
      <section class="tmsb-card">
        <div class="tmsb-card-head">
          <h2 class="tmsb-title">Conteúdo — ${escapeHtml(kMeta.label)}</h2>
          <span class="tmsb-chip">${project.entries.length} ${escapeHtml(kMeta.entryPlural)}</span>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-btn-add-entry">
            ${renderUiIcon('plus', { size: 14 })}
            <span>Novo registro</span>
          </button>
          <button type="button" class="tmsb-btn" id="tmsb-btn-toggle-batch">
            <span>${showBatchPaste ? 'Fechar colagem em lote' : 'Colar texto / JSON em lote'}</span>
          </button>
          <button type="button" class="tmsb-btn" id="tmsb-btn-pick-import" ${importing ? 'disabled' : ''}>
            ${renderUiIcon('folder', { size: 14 })}
            <span>Importar arquivo (PDF/EPUB/JSON/CSV/SQLite)</span>
          </button>
          <button type="button" class="tmsb-btn" id="tmsb-btn-toggle-ai">
            ${renderUiIcon('geminiAi', { size: 14 })}
            <span>${showAiHelper ? 'Ocultar IA complementar' : 'IA (Opcional)'}</span>
          </button>
        </div>

        <!-- PAINEL DE IMPORTAÇÃO DE ARQUIVO -->
        ${pendingImportPath ? `
          <div style="padding:10px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-app);display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:12.3px;font-weight:700;word-break:break-all;">
              Arquivo pronto para importar: <span style="color:var(--accent);">${escapeHtml(shortFileName(pendingImportPath))}</span>
            </div>
            <div class="tmsb-grid-3">
              <div class="tmsb-field">
                <label for="tmsb-imp-mode">Modo de importação</label>
                <select id="tmsb-imp-mode" class="tmsb-select">
                  <option value="append" ${importMergeMode === 'append' ? 'selected' : ''}>Acrescentar aos existentes</option>
                  <option value="replace" ${importMergeMode === 'replace' ? 'selected' : ''}>Substituir todos os registros</option>
                </select>
              </div>
              ${isPdfPending ? `
                <div class="tmsb-field">
                  <label for="tmsb-pdf-start">PDF: página inicial</label>
                  <input type="number" id="tmsb-pdf-start" class="tmsb-input" min="1" value="${pdfStartPage}" />
                </div>
                <div class="tmsb-field">
                  <label for="tmsb-pdf-end">PDF: página final (0=auto)</label>
                  <input type="number" id="tmsb-pdf-end" class="tmsb-input" min="0" value="${pdfEndPage}" />
                </div>
              ` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-btn-run-import" ${importing ? 'disabled' : ''}>
                ${importing ? 'Importando registros...' : 'Importar agora'}
              </button>
              <button type="button" class="tmsb-btn" id="tmsb-btn-clear-import" ${importing ? 'disabled' : ''}>Limpar seleção</button>
            </div>
          </div>
        ` : ''}

        ${lastImportNotes.length ? `
          <div class="tmsb-issue-list">
            ${lastImportNotes.map((n) => `<div>• ${escapeHtml(n)}</div>`).join('')}
          </div>
        ` : ''}

        <!-- COLAGEM EM LOTE (TEXTO OU JSON) -->
        ${showBatchPaste ? `
          <div style="padding:10px 11px;border-radius:9px;border:1px solid var(--accent);background:var(--bg-app);display:flex;flex-direction:column;gap:8px;">
            <div class="tmsb-muted">
              Cole texto estruturado ou um <strong>array JSON</strong>. Formatos aceitos:<br/>
              ${project.kind === 'bible'
                ? '• Um versículo por linha (ex.: <code>1 No princípio...</code> ou <code>1:1 No princípio...</code>) ou JSON.'
                : (project.kind === 'commentary'
                    ? '• Blocos com versículos (ex.: <code>1-3: Comentário sobre os versos...</code>) ou JSON.'
                    : (project.kind === 'book'
                        ? '• Tópicos separados por linha em branco (1ª linha = título) ou JSON.'
                        : '• Uma entrada por linha: <code>Verbete: Definição</code> (ou separado por TAB) ou JSON.'))}
            </div>
            ${(project.kind === 'bible' || project.kind === 'commentary') ? `
              <div class="tmsb-grid-2">
                <div class="tmsb-field">
                  <label for="tmsb-batch-book">Livro padrão</label>
                  <select id="tmsb-batch-book" class="tmsb-select">${getBookSelectOptionsHtml(batchBook)}</select>
                </div>
                <div class="tmsb-field">
                  <label for="tmsb-batch-chap">Capítulo padrão</label>
                  <input type="number" id="tmsb-batch-chap" class="tmsb-input" min="1" max="151" value="${batchChapter}" />
                </div>
              </div>
            ` : ''}
            <textarea id="tmsb-batch-text" class="tmsb-textarea" placeholder="Cole aqui o texto ou JSON...">${escapeHtml(batchText)}</textarea>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              <button type="button" class="tmsb-btn" id="tmsb-btn-batch-clear">Limpar</button>
              <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-btn-batch-apply">Adicionar ao módulo</button>
            </div>
          </div>
        ` : ''}

        <!-- ASSISTENTE DE IA COMPLEMENTAR (OPCIONAL) -->
        ${showAiHelper ? `
          <div style="padding:10px 11px;border-radius:9px;border:1px dashed var(--accent);background:var(--accent-soft);display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:12.5px;font-weight:800;">Assistente complementar de IA (opcional)</div>
            <div class="tmsb-muted" style="color:var(--text-main);">
              Use apenas quando quiser que a IA do aplicativo gere, revise ou estruture verbetes em JSON pronto. Depois, basta copiar a resposta da IA e colar em <strong>"Colar texto / JSON em lote"</strong>.
            </div>
            <input
              type="text"
              id="tmsb-ai-topic"
              class="tmsb-input"
              value="${escapeHtml(aiPromptTopic)}"
              placeholder="Ex.: Gerar 10 verbetes de dicionário sobre alianças bíblicas com referências"
            />
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-btn-ai-send">Enviar pedido à IA do App</button>
              <button type="button" class="tmsb-btn" id="tmsb-btn-ai-copy">Copiar prompt JSON</button>
            </div>
          </div>
        ` : ''}
      </section>

      <!-- 2. EDITOR INLINE DO REGISTRO SELECIONADO -->
      ${renderEntryEditorHtml()}

      <!-- 3. LISTA PAGINADA DE REGISTROS -->
      <section class="tmsb-card">
        <div class="tmsb-card-head">
          <input
            type="search"
            id="tmsb-entry-filter"
            class="tmsb-input"
            style="max-width:340px;"
            value="${escapeHtml(entryFilter)}"
            placeholder="Filtrar registros..."
          />
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-page-prev" ${entryPage <= 1 ? 'disabled' : ''}>&larr;</button>
            <span class="tmsb-muted">Pág. ${entryPage}/${totalPages} (${filteredIdx.length})</span>
            <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-page-next" ${entryPage >= totalPages ? 'disabled' : ''}>&rarr;</button>
          </div>
        </div>

        ${!pageIndices.length ? `
          <div class="tmsb-muted" style="padding:14px 4px;text-align:center;">
            ${project.entries.length ? 'Nenhum registro corresponde ao filtro.' : 'Nenhum registro ainda. Toque em "Novo registro", cole texto em lote ou importe um arquivo.'}
          </div>
        ` : `
          <div class="tmsb-entries-list">
            ${pageIndices.map((realIdx) => {
              const e = project.entries[realIdx];
              const isEd = realIdx === editingIndex;
              return `
                <div class="tmsb-entry-row${isEd ? ' is-editing' : ''}">
                  <div class="tmsb-entry-main" data-tmsb-edit-entry="${realIdx}">
                    <div class="tmsb-entry-title">#${realIdx + 1} • ${escapeHtml(getEntryPrimaryLabel(project.kind, e, realIdx))}</div>
                    <div class="tmsb-entry-sub">${escapeHtml(getEntryPreviewSnippet(e))}</div>
                  </div>
                  <div style="display:flex;gap:5px;flex-shrink:0;">
                    <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-edit-entry="${realIdx}">Editar</button>
                    <button type="button" class="tmsb-btn tmsb-btn--sm tmsb-btn--danger" data-tmsb-del-entry="${realIdx}">&times;</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}

        <div style="display:flex;justify-content:flex-end;margin-top:4px;">
          <button type="button" class="tmsb-btn tmsb-btn--primary" data-tmsb-go-step="compile">
            Ir para Validação & Compilação &rarr;
          </button>
        </div>
      </section>
    `;
  }

  function renderCompileStepHtml() {
    const kMeta = KIND_META[project.kind] || KIND_META.dictionary;
    const v = validationResult;
    const vErrors = Array.isArray(v && v.errors) ? v.errors : [];
    const vWarnings = Array.isArray(v && v.warnings) ? v.warnings : [];

    return `
      <section class="tmsb-card">
        <div class="tmsb-card-head">
          <h2 class="tmsb-title">Validação Dupla e Compilação SQLite</h2>
          <span class="tmsb-chip">${escapeHtml(kMeta.ext)}</span>
        </div>

        <div class="tmsb-chip-row">
          <span class="tmsb-chip">Título: ${escapeHtml(project.meta.title || '(sem título)')}</span>
          <span class="tmsb-chip">Abrev.: ${escapeHtml(project.meta.abbreviation || '(vazio)')}</span>
          <span class="tmsb-chip">${project.entries.length} registro(s)</span>
        </div>

        <div class="tmsb-grid-2">
          <div class="tmsb-field">
            <label for="tmsb-out-preset">Pasta de destino do módulo</label>
            <select id="tmsb-out-preset" class="tmsb-select" ${compiling ? 'disabled' : ''}>
              <option value="default" ${outputPreset === 'default' ? 'selected' : ''}>Automática (${escapeHtml(kMeta.destLabel)})</option>
              <option value="exports" ${outputPreset === 'exports' ? 'selected' : ''}>EstudoBiblico/Exportacoes</option>
            </select>
          </div>
          <div class="tmsb-field" style="justify-content:flex-end;">
            <label style="display:flex;align-items:center;gap:7px;height:36px;cursor:pointer;">
              <input type="checkbox" id="tmsb-overwrite-chk" ${overwriteOutput ? 'checked' : ''} ${compiling ? 'disabled' : ''} style="width:17px;height:17px;accent-color:var(--accent);" />
              <span>Substituir arquivo existente com mesmo nome</span>
            </label>
          </div>
        </div>

        <div class="tmsb-muted">
          <strong>Passada 1 (Pré-compilação):</strong> valida metadados, intervalos de livro/capítulo/versículo, registros vazios, duplicidades e tags HTML/MySword.<br/>
          <strong>Passada 2 (Pós-gravação):</strong> reabre o arquivo SQLite gerado, executa <code>PRAGMA integrity_check</code>, confere a tabela <code>Details</code> e valida a contagem exata de registros antes de liberar o módulo.
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="tmsb-btn" id="tmsb-btn-validate" ${validating || compiling ? 'disabled' : ''}>
            ${validating ? 'Validando...' : '1. Executar Validação Prévia'}
          </button>
          <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-btn-compile" ${compiling || validating ? 'disabled' : ''}>
            ${compiling ? 'Compilando e auditando SQLite...' : '2. Compilar Módulo MySword (.mybible)'}
          </button>
        </div>

        ${v ? `
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
            <div class="tmsb-chip-row">
              <span class="tmsb-chip ${v.valid ? 'tmsb-chip--ok' : 'tmsb-chip--err'}">
                ${v.valid ? 'Validação Prévia Aprovada' : `Bloqueado (${v.errorCount} erro(s))`}
              </span>
              <span class="tmsb-chip">Válidos: ${v.validEntries}/${v.totalEntries}</span>
              ${v.duplicateCount > 0 ? `<span class="tmsb-chip tmsb-chip--warn">Duplicados: ${v.duplicateCount}</span>` : ''}
              ${v.warningCount > 0 ? `<span class="tmsb-chip tmsb-chip--warn">Avisos: ${v.warningCount}</span>` : ''}
              ${v.suggestedFileName ? `<span class="tmsb-chip">Arquivo: ${escapeHtml(v.suggestedFileName)}</span>` : ''}
            </div>

            ${vErrors.length ? `
              <div class="tmsb-issue-list" style="border-color:rgba(198,40,40,0.45);color:#b71c1c;">
                <strong>Erros que impedem a compilação:</strong>
                ${vErrors.map((err) => `<div>• ${escapeHtml(err)}</div>`).join('')}
              </div>
            ` : ''}

            ${vWarnings.length ? `
              <div class="tmsb-issue-list" style="border-color:rgba(217,119,6,0.45);color:#92400e;">
                <strong>Avisos de revisão:</strong>
                ${vWarnings.map((w) => `<div>• ${escapeHtml(w)}</div>`).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${compileResult && compileResult.ok ? `
          <div class="tmsb-success-box">
            <strong style="color:#1b5e20;">Módulo MySword compilado e aprovado na auditoria SQLite!</strong>
            <div class="tmsb-muted" style="color:var(--text-main);">
              <strong>Arquivo:</strong> ${escapeHtml(compileResult.fileName)}<br/>
              <strong>Registros gravados e conferidos:</strong> ${compileResult.insertedCount} • <strong>Tamanho:</strong> ${formatBytes(compileResult.sizeBytes)} • <strong>Tempo:</strong> ${((compileResult.elapsedMs || 0) / 1000).toFixed(1).replace('.', ',')}s<br/>
              <strong>Integridade SQLite:</strong> ${escapeHtml((compileResult.audit && compileResult.audit.integrity) || 'ok')}<br/>
              <strong>Salvo em:</strong> ${escapeHtml(compileResult.outputPath)}<br/>
              ${compileResult.sourcesUpdated ? '<strong>Biblioteca do app:</strong> sincronizada automaticamente (já disponível para leitura).' : ''}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-btn-go-explorer">Ver no Explorador de Arquivos</button>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderPickerHtml() {
    if (!pickerOpen) return '';
    return `
      <div class="tmsb-picker-backdrop" data-tmsb-picker-close="1">
        <div class="tmsb-picker-card">
          <div class="tmsb-picker-head">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong>Escolher arquivo para importar</strong>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-picker-close="1">Fechar</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-pick-nav="${DEFAULT_DOWNLOAD_DIR}">Download</button>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-pick-nav="${DEFAULT_LIBRARY_DIR}">Biblioteca</button>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-pick-nav="${DEFAULT_MODULES_DIR}">Módulos</button>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-pick-nav="${DEFAULT_ROOT_DIR}">EstudoBiblico</button>
              <button type="button" class="tmsb-btn tmsb-btn--sm" data-tmsb-pick-nav="/storage/emulated/0">Interno</button>
            </div>
            <div class="tmsb-muted" style="word-break:break-all;">${escapeHtml(pickerPath)}</div>
          </div>
          <div class="tmsb-picker-list">
            ${pickerParent ? `
              <button type="button" class="tmsb-picker-item" data-tmsb-pick-nav="${escapeHtml(pickerParent)}">
                <span>&uarr; Voltar pasta anterior</span>
                <span class="tmsb-muted">DIR</span>
              </button>
            ` : ''}
            ${pickerLoading ? '<div class="tmsb-muted" style="padding:14px;text-align:center;">Carregando pasta...</div>' : ''}
            ${!pickerLoading && !pickerEntries.length ? '<div class="tmsb-muted" style="padding:14px;text-align:center;">Nenhum arquivo compatível (PDF, EPUB, JSON, CSV, TXT ou SQLite) nesta pasta.</div>' : ''}
            ${!pickerLoading ? pickerEntries.map((e) => `
              <button
                type="button"
                class="tmsb-picker-item"
                ${e.isDirectory ? `data-tmsb-pick-nav="${escapeHtml(e.path)}"` : `data-tmsb-pick-file="${escapeHtml(e.path)}"`}
              >
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${e.isDirectory ? '&#128193; ' : '&#128196; '}${escapeHtml(e.name)}
                </span>
                <span class="tmsb-muted">${e.isDirectory ? 'Pasta' : formatBytes(e.sizeBytes)}</span>
              </button>
            `).join('') : ''}
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    if (!hostEl || destroyed) return;
    const prevScroll = hostEl.querySelector('#tmsb-scroll')?.scrollTop || 0;

    let stepBody = '';
    if (activeStep === 'project') stepBody = renderProjectStepHtml();
    else if (activeStep === 'content') stepBody = renderContentStepHtml();
    else stepBody = renderCompileStepHtml();

    hostEl.innerHTML = `
      <div class="tmsb-root">
        <div class="tmsb-subbar">
          <div class="tmsb-steps">
            <button type="button" class="tmsb-step-btn${activeStep === 'project' ? ' is-active' : ''}" data-tmsb-go-step="project">
              1. Projeto
            </button>
            <button type="button" class="tmsb-step-btn${activeStep === 'content' ? ' is-active' : ''}" data-tmsb-go-step="content">
              2. Conteúdo (${project.entries.length})
            </button>
            <button type="button" class="tmsb-step-btn${activeStep === 'compile' ? ' is-active' : ''}" data-tmsb-go-step="compile">
              3. Validar & Compilar
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:7px;">
            <span class="tmsb-save-status">
              <span class="tmsb-save-dot${dirty ? ' is-dirty' : ''}" id="tmsb-save-dot"></span>
              <span id="tmsb-save-label">${saving ? 'Salvando...' : (dirty ? 'Alterações pendentes' : (lastSavedAt ? `Salvo ${formatDateBr(lastSavedAt)}` : 'Pronto'))}</span>
            </span>
            <button type="button" class="tmsb-btn tmsb-btn--sm" id="tmsb-btn-save-top" ${saving ? 'disabled' : ''}>Salvar</button>
          </div>
        </div>

        <div class="tmsb-scroll" id="tmsb-scroll">
          <div class="tmsb-shell">
            ${stepBody}
          </div>
        </div>
        ${renderPickerHtml()}
      </div>
    `;

    const newScroll = hostEl.querySelector('#tmsb-scroll');
    if (newScroll && prevScroll > 0) newScroll.scrollTop = prevScroll;
  }

  function insertTagInEditor(openTag, closeTag) {
    const ta = hostEl?.querySelector('#tmsb-ed-text');
    if (!ta || editingIndex < 0 || editingIndex >= project.entries.length) return;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const selected = ta.value.slice(start, end);
    const inserted = `${openTag}${selected}${closeTag}`;
    ta.value = ta.value.slice(0, start) + inserted + ta.value.slice(end);
    project.entries[editingIndex].text = ta.value;
    markDirty({ triggerAutoSave: true });
    ta.focus();
    const caret = start + openTag.length + selected.length;
    ta.setSelectionRange(caret, caret);
  }

  function onHostClick(ev) {
    if (destroyed) return;

    // 1. Modal seletor de arquivos
    const closePickerEl = ev.target.closest('[data-tmsb-picker-close]');
    if (closePickerEl) {
      if (closePickerEl.classList.contains('tmsb-picker-backdrop') && ev.target !== closePickerEl) {
        return;
      }
      pickerOpen = false;
      render();
      return;
    }

    const pickNav = ev.target.closest('[data-tmsb-pick-nav]');
    if (pickNav) {
      const target = pickNav.getAttribute('data-tmsb-pick-nav') || '';
      if (target) loadPickerFolder(target);
      return;
    }

    const pickFile = ev.target.closest('[data-tmsb-pick-file]');
    if (pickFile) {
      const fPath = pickFile.getAttribute('data-tmsb-pick-file') || '';
      pickerOpen = false;
      if (fPath) {
        pendingImportPath = fPath;
        activeStep = 'content';
      }
      render();
      return;
    }

    // 2. Navegação de etapas e salvamento
    const goStepBtn = ev.target.closest('[data-tmsb-go-step]');
    if (goStepBtn) {
      const nextStep = goStepBtn.getAttribute('data-tmsb-go-step') || 'project';
      if (dirty) saveCurrentProject({ silent: true });
      activeStep = nextStep;
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-save-top') || ev.target.closest('#tmsb-btn-save-step1') || ev.target.closest('#tmsb-ed-save-now')) {
      saveCurrentProject({ silent: false });
      return;
    }

    // 3. Ações da Etapa 1 (Projetos)
    if (ev.target.closest('#tmsb-btn-new-proj')) {
      if (dirty) saveCurrentProject({ silent: true });
      project = createEmptyProject(project.kind);
      dirty = false;
      lastSavedAt = 0;
      editingIndex = -1;
      validationResult = null;
      compileResult = null;
      notify('Novo rascunho iniciado.');
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-reload-projs')) {
      refreshProjectsList();
      return;
    }

    const delProjBtn = ev.target.closest('[data-tmsb-del-proj]');
    if (delProjBtn) {
      ev.stopPropagation();
      deleteProjectById(delProjBtn.getAttribute('data-tmsb-del-proj') || '');
      return;
    }

    const loadProjEl = ev.target.closest('[data-tmsb-load-proj]');
    if (loadProjEl) {
      loadProjectById(loadProjEl.getAttribute('data-tmsb-load-proj') || '');
      return;
    }

    // 4. Ações da Etapa 2 (Conteúdo, Importador, Colagem e IA Opcional)
    if (ev.target.closest('#tmsb-btn-add-entry')) {
      const prev = project.entries.length ? project.entries[project.entries.length - 1] : null;
      project.entries.push(createBlankEntry(project.kind, prev, project.entries.length));
      editingIndex = project.entries.length - 1;
      entryPage = Math.max(1, Math.ceil(project.entries.length / PAGE_SIZE));
      markDirty({ triggerAutoSave: true });
      render();
      window.requestAnimationFrame(() => hostEl?.querySelector('#tmsb-ed-text')?.focus());
      return;
    }

    if (ev.target.closest('#tmsb-btn-toggle-batch')) {
      showBatchPaste = !showBatchPaste;
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-batch-clear')) {
      batchText = '';
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-batch-apply')) {
      const parsed = parseBatchPastedText(batchText, project.kind, batchBook, batchChapter);
      if (!parsed.length) {
        notify('Nenhum registro válido reconhecido no texto colado.');
        return;
      }
      project.entries = [...project.entries, ...parsed];
      batchText = '';
      showBatchPaste = false;
      markDirty({ triggerAutoSave: true });
      notify(`${parsed.length} registro(s) adicionado(s) ao módulo.`);
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-pick-import')) {
      pickerOpen = true;
      loadPickerFolder(pendingImportPath ? parentDirOf(pendingImportPath) : pickerPath);
      return;
    }

    if (ev.target.closest('#tmsb-btn-run-import')) {
      if (pendingImportPath) runImportFile(pendingImportPath);
      return;
    }

    if (ev.target.closest('#tmsb-btn-clear-import')) {
      pendingImportPath = '';
      lastImportNotes = [];
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-toggle-ai')) {
      showAiHelper = !showAiHelper;
      render();
      return;
    }

    if (ev.target.closest('#tmsb-btn-ai-send')) {
      if (!aiPromptTopic.trim()) {
        notify('Descreva primeiro o que deseja pedir à IA.');
        return;
      }
      const prompt = buildAiHelperPrompt(project, aiPromptTopic);
      window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
      notify('Pedido estruturado enviado para a IA do aplicativo.');
      return;
    }

    if (ev.target.closest('#tmsb-btn-ai-copy')) {
      if (!aiPromptTopic.trim()) {
        notify('Descreva primeiro o que deseja pedir à IA.');
        return;
      }
      const prompt = buildAiHelperPrompt(project, aiPromptTopic);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(prompt)
          .then(() => notify('Prompt JSON copiado para a área de transferência.'))
          .catch(() => notify('Não foi possível copiar automaticamente.'));
      } else {
        notify('Área de transferência indisponível neste navegador.');
      }
      return;
    }

    // 5. Editor inline e lista paginada
    const tagBtn = ev.target.closest('[data-tmsb-tag-open]');
    if (tagBtn) {
      insertTagInEditor(
        tagBtn.getAttribute('data-tmsb-tag-open') || '',
        tagBtn.getAttribute('data-tmsb-tag-close') || ''
      );
      return;
    }

    if (ev.target.closest('#tmsb-ed-prev') && editingIndex > 0) {
      editingIndex--;
      render();
      return;
    }
    if (ev.target.closest('#tmsb-ed-next') && editingIndex < project.entries.length - 1) {
      editingIndex++;
      render();
      return;
    }
    if (ev.target.closest('#tmsb-ed-add-after')) {
      const cur = editingIndex >= 0 ? project.entries[editingIndex] : null;
      const blank = createBlankEntry(project.kind, cur, project.entries.length);
      const insertPos = editingIndex >= 0 ? editingIndex + 1 : project.entries.length;
      project.entries.splice(insertPos, 0, blank);
      editingIndex = insertPos;
      markDirty({ triggerAutoSave: true });
      render();
      window.requestAnimationFrame(() => hostEl?.querySelector('#tmsb-ed-text')?.focus());
      return;
    }
    if (ev.target.closest('#tmsb-ed-close')) {
      editingIndex = -1;
      render();
      return;
    }

    const delEntryBtn = ev.target.closest('[data-tmsb-del-entry]');
    if (delEntryBtn) {
      ev.stopPropagation();
      const idx = Number(delEntryBtn.getAttribute('data-tmsb-del-entry'));
      if (Number.isInteger(idx) && idx >= 0 && idx < project.entries.length) {
        project.entries.splice(idx, 1);
        if (editingIndex === idx) editingIndex = -1;
        else if (editingIndex > idx) editingIndex--;
        markDirty({ triggerAutoSave: true });
        render();
      }
      return;
    }

    const editEntryEl = ev.target.closest('[data-tmsb-edit-entry]');
    if (editEntryEl) {
      const idx = Number(editEntryEl.getAttribute('data-tmsb-edit-entry'));
      if (Number.isInteger(idx) && idx >= 0 && idx < project.entries.length) {
        editingIndex = idx;
        render();
        window.requestAnimationFrame(() => {
          hostEl?.querySelector('#tmsb-entry-editor')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return;
    }

    if (ev.target.closest('#tmsb-page-prev') && entryPage > 1) {
      entryPage--;
      render();
      return;
    }
    if (ev.target.closest('#tmsb-page-next')) {
      entryPage++;
      render();
      return;
    }

    // 6. Etapa 3 (Validação & Compilação)
    if (ev.target.closest('#tmsb-btn-validate')) {
      runValidation();
      return;
    }
    if (ev.target.closest('#tmsb-btn-compile')) {
      runCompilation();
      return;
    }
    if (ev.target.closest('#tmsb-btn-go-explorer')) {
      if (typeof onSwitchTab === 'function') onSwitchTab('explorer');
    }
  }

  function onHostInput(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t || !t.id) return;

    // Metadados (atualiza sem re-render para preservar o teclado/cursor)
    if (t.id === 'tmsb-meta-title') { project.meta.title = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-abbr') { project.meta.abbreviation = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-desc') { project.meta.description = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-author') { project.meta.author = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-pub') { project.meta.publisher = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-lang') { project.meta.language = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-ver') { project.meta.version = t.value; markDirty(); return; }
    if (t.id === 'tmsb-meta-comments') { project.meta.comments = t.value; markDirty(); return; }

    // Campos de colagem, IA e importação PDF
    if (t.id === 'tmsb-batch-text') { batchText = t.value; return; }
    if (t.id === 'tmsb-batch-chap') { batchChapter = Math.max(1, Number(t.value) || 1); return; }
    if (t.id === 'tmsb-ai-topic') { aiPromptTopic = t.value; return; }
    if (t.id === 'tmsb-pdf-start') { pdfStartPage = Math.max(1, Number(t.value) || 1); return; }
    if (t.id === 'tmsb-pdf-end') { pdfEndPage = Math.max(0, Number(t.value) || 0); return; }

    // Filtro da lista de registros
    if (t.id === 'tmsb-entry-filter') {
      entryFilter = t.value || '';
      entryPage = 1;
      const curPos = t.selectionStart;
      render();
      const reInp = hostEl?.querySelector('#tmsb-entry-filter');
      if (reInp) {
        reInp.focus();
        if (typeof curPos === 'number') reInp.setSelectionRange(curPos, curPos);
      }
      return;
    }

    // Editor do registro atual (sem re-render para manter digitação fluida)
    if (editingIndex >= 0 && editingIndex < project.entries.length) {
      const entry = project.entries[editingIndex];
      if (t.id === 'tmsb-ed-text') { entry.text = t.value; markDirty(); return; }
      if (t.id === 'tmsb-ed-word') { entry.word = t.value; markDirty(); return; }
      if (t.id === 'tmsb-ed-title') { entry.title = t.value; markDirty(); return; }
      if (t.id === 'tmsb-ed-chap') { entry.chapter = Math.max(0, Number(t.value) || 0); markDirty(); return; }
      if (t.id === 'tmsb-ed-verse') { entry.verse = Math.max(1, Number(t.value) || 1); markDirty(); return; }
      if (t.id === 'tmsb-ed-fv') { entry.fromVerse = Math.max(0, Number(t.value) || 0); markDirty(); return; }
      if (t.id === 'tmsb-ed-tv') { entry.toVerse = Math.max(0, Number(t.value) || 0); markDirty(); return; }
      if (t.id === 'tmsb-ed-parent') { entry.parentId = Math.max(0, Number(t.value) || 0); markDirty(); return; }
      if (t.id === 'tmsb-ed-order') { entry.relativeOrder = Math.max(1, Number(t.value) || 1); markDirty(); return; }
    }
  }

  function onHostChange(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t || !t.id) return;

    if (t.id === 'tmsb-kind-sel') {
      project.kind = normalizeKind(t.value);
      editingIndex = -1;
      markDirty();
      render();
      return;
    }
    if (t.id === 'tmsb-meta-rtl') {
      project.meta.rightToLeft = Boolean(t.checked);
      markDirty();
      return;
    }
    if (t.id === 'tmsb-imp-mode') {
      importMergeMode = t.value === 'replace' ? 'replace' : 'append';
      return;
    }
    if (t.id === 'tmsb-batch-book') {
      batchBook = Math.max(1, Math.min(73, Number(t.value) || 1));
      return;
    }
    if (t.id === 'tmsb-out-preset') {
      outputPreset = t.value === 'exports' ? 'exports' : 'default';
      return;
    }
    if (t.id === 'tmsb-overwrite-chk') {
      overwriteOutput = Boolean(t.checked);
      return;
    }
    if (t.id === 'tmsb-ed-book' && editingIndex >= 0 && editingIndex < project.entries.length) {
      project.entries[editingIndex].book = Math.max(1, Math.min(73, Number(t.value) || 1));
      markDirty();
    }
  }

  if (hostEl) {
    hostEl.addEventListener('click', onHostClick);
    hostEl.addEventListener('input', onHostInput);
    hostEl.addEventListener('change', onHostChange);
  }

  if (pendingImportPath) {
    activeStep = 'content';
  }
  render();
  refreshProjectsList();

  return {
    destroy() {
      if (dirty && !saving) {
        saveCurrentProject({ silent: true });
      }
      destroyed = true;
      if (autoSaveTimer) {
        window.clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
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

// FIM tools-mysword-builder.js
