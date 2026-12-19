/**
 * Explorador de Arquivos Dual-Pane (Fase 17A — atualizado).
 * - Duas janelas independentes lado a lado (Tela 1 e Tela 2).
 * - Exibição controlada pela 2ª caixa da barra superior: Capa grande (grade de
 *   4 colunas no retrato, mais colunas deitado — exemplo aprovado pelo Fabio
 *   em 19/12/2026), 2 ou 4 itens lado a lado ou Lista.
 * - Acesso direto às pastas do Android (Interno, Download, Documentos, Android, EstudoBiblico, Cartão SD)
 *   com verificação e solicitação de permissão de armazenamento quando necessário.
 * - Transferência direta entre painéis, área de transferência, prévia de capas PDF/EPUB e envio para ferramentas.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { renderUiIcon } from './ui-icons.js';
import { mountLibraryReader } from './library-reader-view.js';
import {
  getPersonalCategoriesForPaths,
  assignPersonalCategoryToPaths,
  notifyExplorerTransferForLibrary,
  syncLibraryCatalogChanges
} from '../formats/library-service.js';

const STORAGE_STATE_KEY = 'estudo_biblico_tools_fm_v1';
const DEFAULT_LEFT_PATH = '/storage/emulated/0/Download';
const DEFAULT_RIGHT_PATH = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
const FALLBACK_ROOT_PATH = '/storage/emulated/0';

const QUICK_BOOKMARKS = Object.freeze([
  { id: 'internal', label: 'Interno', path: '/storage/emulated/0' },
  { id: 'android_download', label: 'Download', path: '/storage/emulated/0/Download' },
  { id: 'android_documents', label: 'Documentos', path: '/storage/emulated/0/Documents' },
  { id: 'android_dir', label: 'Android', path: '/storage/emulated/0/Android' },
  { id: 'root', label: 'EstudoBiblico', path: '/storage/emulated/0/EstudoBiblico' },
  { id: 'inbox', label: 'Inbox', path: '/storage/emulated/0/EstudoBiblico/Download' },
  { id: 'library', label: 'Biblioteca', path: '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca' },
  { id: 'modules', label: 'Módulos', path: '/storage/emulated/0/EstudoBiblico/Modulos' },
  { id: 'exports', label: 'Exportações', path: '/storage/emulated/0/EstudoBiblico/Exportacoes' }
]);

// Miniaturas com teto LRU: navegar por pastas com milhares de livros
// não acumula prévia de todos na memória da WebView.
const previewCache = new Map();
const PREVIEW_CACHE_LIMIT = 120;
const previewInFlight = new Map();

function previewCacheGet(key) {
  if (!previewCache.has(key)) return undefined;
  const value = previewCache.get(key);
  previewCache.delete(key);
  previewCache.set(key, value);
  return value;
}

function previewCacheSet(key, value) {
  if (previewCache.has(key)) previewCache.delete(key);
  previewCache.set(key, value);
  while (previewCache.size > PREVIEW_CACHE_LIMIT) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey === undefined) break;
    previewCache.delete(oldestKey);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n <= 0) return 'tamanho não informado';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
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

function getExtBadgeLabel(entry) {
  if (!entry) return 'ARQ';
  if (entry.isDirectory) return 'DIR';
  let ext = String(entry.extension || '').replace(/^\./, '').toUpperCase();
  if (!ext) {
    const m = String(entry.name || '').match(/\.([A-Za-z0-9]{2,10})$/);
    ext = m ? m[1].toUpperCase() : '';
  }
  if (!ext) return 'ARQ';
  return ext.length > 5 ? ext.slice(0, 5) : ext;
}

function normalizePath(p) {
  const s = String(p || '').trim();
  if (!s) return FALLBACK_ROOT_PATH;
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function normalizeViewLayout(raw, legacyViewMode = '') {
  if (raw === 'cover' || raw === 'grid2' || raw === 'grid4' || raw === 'list') return raw;
  if (legacyViewMode === 'list') return 'list';
  return 'list'; // rodada 3/7: linha compacta é o padrão
}

function buildBreadcrumbs(fullPath) {
  const clean = normalizePath(fullPath);
  if (clean === '/storage/emulated/0') {
    return [{ label: 'Interno', path: '/storage/emulated/0' }];
  }
  if (clean.startsWith('/storage/emulated/0/')) {
    const rel = clean.slice('/storage/emulated/0/'.length).split('/').filter(Boolean);
    const out = [{ label: 'Interno', path: '/storage/emulated/0' }];
    let acc = '/storage/emulated/0';
    for (const seg of rel) {
      acc += `/${seg}`;
      out.push({ label: seg, path: acc });
    }
    return out;
  }
  const parts = clean.split('/').filter(Boolean);
  const out = [{ label: '/', path: '/' }];
  let acc = '';
  for (const seg of parts) {
    acc += `/${seg}`;
    out.push({ label: seg, path: acc });
  }
  return out;
}

function loadSavedExplorerState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function saveExplorerState(panes, viewLayout) {
  try {
    const payload = {
      viewLayout,
      viewLayoutV2: true,
      left: {
        path: panes.left.path,
        sortBy: panes.left.sortBy,
        sortDir: panes.left.sortDir,
        showHidden: panes.left.showHidden
      },
      right: {
        path: panes.right.path,
        sortBy: panes.right.sortBy,
        sortDir: panes.right.sortDir,
        showHidden: panes.right.showHidden
      }
    };
    window.localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

export function ensureFileExplorerStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-fm-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-fm-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    .tfm-root {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
    }
    .tfm-perm-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 12px;
      background: rgba(217, 119, 6, 0.14);
      border-bottom: 1px solid rgba(217, 119, 6, 0.36);
      color: var(--text-main, #1f2328);
      font-size: 12.2px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .tfm-panes-grid {
      flex: 1 1 auto;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 6px;
      padding: 6px;
      overflow: hidden;
    }
    @media (max-width: 580px) {
      .tfm-panes-grid.is-auto-stack {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
      }
    }
    /* Rodada 2, proposta 4: no retrato, um painel por vez com largura
       inteira e alternância nomeada; deitado continua lado a lado. */
    .tfm-pane-switch { display: none; }
    @media (orientation: portrait) {
      .tfm-pane-switch { display: flex; gap: 8px; padding: 8px 8px 0; }
      .tfm-pane-switch button { flex: 1; min-height: 44px; border-radius: 999px;
        border: 1px solid var(--border, rgba(31,35,40,.18)); background: transparent;
        color: var(--text-main, #1f2328); font: inherit; font-weight: 700; cursor: pointer;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 12px; }
      .tfm-pane-switch button.is-active { background: var(--accent, #274c77); color: #fff;
        border-color: var(--accent, #274c77); }
      .tfm-panes-grid { grid-template-columns: minmax(0, 1fr); }
      .tfm-pane:not(.is-active) { display: none; }
    }
    .tfm-pane {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      border-radius: 10px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      overflow: hidden;
      transition: border-color 0.14s ease, box-shadow 0.14s ease;
    }
    .tfm-pane.is-active {
      border-color: var(--accent, #274c77);
      box-shadow: 0 0 0 1px var(--accent-soft, rgba(39, 76, 119, 0.18));
    }
    .tfm-pane-head {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 7px 8px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      flex-shrink: 0;
    }
    .tfm-pane-top-row {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: nowrap;
      min-width: 0;
    }
    .tfm-pane-badge {
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 10.5px;
      font-weight: 800;
      letter-spacing: 0.03em;
      background: var(--bg-app, #ede8dc);
      color: var(--text-muted, #5a616a);
      flex-shrink: 0;
    }
    .tfm-pane.is-active .tfm-pane-badge {
      background: var(--accent, #274c77);
      color: #ffffff;
    }
    .tfm-icon-btn {
      min-width: 28px;
      height: 28px;
      padding: 0 6px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .tfm-icon-btn.is-on {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
    }
    .tfm-icon-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .tfm-breadcrumbs {
      display: flex;
      align-items: center;
      gap: 2px;
      overflow-x: auto;
      white-space: nowrap;
      flex: 1 1 auto;
      min-width: 0;
      scrollbar-width: none;
    }
    .tfm-breadcrumbs::-webkit-scrollbar {
      display: none;
    }
    .tfm-crumb-btn {
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      padding: 2px 4px;
      border-radius: 5px;
      cursor: pointer;
    }
    .tfm-crumb-btn:hover,
    .tfm-crumb-btn:active {
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .tfm-crumb-sep {
      font-size: 11px;
      color: var(--text-muted, #5a616a);
      user-select: none;
    }
    .tfm-sub-row {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: nowrap;
      min-width: 0;
    }
    .tfm-filter-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 28px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      outline: none;
      box-sizing: border-box;
    }
    .tfm-filter-input:focus {
      border-color: var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
    }
    .tfm-sort-select {
      height: 28px;
      padding: 0 6px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background-color: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .tfm-bookmarks-row {
      display: flex;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      scrollbar-width: none;
      padding-top: 1px;
    }
    .tfm-bookmarks-row::-webkit-scrollbar {
      display: none;
    }
    .tfm-bm-chip {
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-muted, #5a616a);
      font-family: inherit;
      font-size: 10.8px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tfm-bm-chip.is-current {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
    }
    .tfm-pane-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 6px;
      -webkit-overflow-scrolling: touch;
    }
    .tfm-status-msg {
      padding: 18px 12px;
      text-align: center;
      font-size: 12.5px;
      color: var(--text-muted, #5a616a);
      line-height: 1.48;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .tfm-warn-inline {
      margin-bottom: 6px;
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid rgba(217, 119, 6, 0.4);
      background: rgba(217, 119, 6, 0.1);
      color: var(--text-main, #1f2328);
      font-size: 11.5px;
      line-height: 1.4;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    /* MODO LISTA */
    .tfm-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .tfm-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: var(--bg-app, #f5f1e8);
      cursor: pointer;
      user-select: none;
    }
    .tfm-row.is-selected {
      background: var(--accent-soft, rgba(39, 76, 119, 0.15));
      border-color: var(--accent, #274c77);
    }
    .tfm-row-check {
      width: 20px;
      height: 20px;
      border-radius: 5px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.28));
      background: var(--bg-surface, #ffffff);
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 800;
      flex-shrink: 0;
      cursor: pointer;
      padding: 0;
    }
    .tfm-row.is-selected .tfm-row-check,
    .tfm-card.is-selected .tfm-row-check {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
    }
    .tfm-row-thumb {
      width: 34px;
      height: 44px;
      border-radius: 5px;
      background: var(--bg-surface, #ffffff);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
      font-size: 10px;
      font-weight: 800;
      color: var(--accent, #274c77);
    }
    .tfm-row-thumb--dir {
      height: 34px;
      color: #c27803;
      background: rgba(217, 119, 6, 0.12);
      border-color: rgba(217, 119, 6, 0.28);
    }
    .tfm-row-thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tfm-row-info {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tfm-row-name {
      font-size: 12.8px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tfm-row-meta {
      font-size: 11px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* MODO GRADE: 2 OU 4 ITENS LADO A LADO EM CADA PAINEL */
    .tfm-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .tfm-grid--2 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .tfm-grid--4 {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 5px;
    }
    .tfm-card {
      position: relative;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      overflow: hidden;
      cursor: pointer;
      user-select: none;
    }
    .tfm-card.is-selected {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      box-shadow: 0 0 0 1px var(--accent, #274c77);
    }
    .tfm-card-check-wrap {
      position: absolute;
      top: 5px;
      left: 5px;
      z-index: 2;
    }
    .tfm-card-cover {
      width: 100%;
      aspect-ratio: 3 / 4;
      background: var(--bg-surface, #ffffff);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      position: relative;
    }
    .tfm-card-cover--dir {
      aspect-ratio: 16 / 10;
      background: rgba(217, 119, 6, 0.1);
      color: #b45309;
    }
    .tfm-card-cover img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tfm-card-ext-pill {
      position: absolute;
      right: 5px;
      bottom: 5px;
      padding: 1px 5px;
      border-radius: 5px;
      background: rgba(15, 23, 42, 0.78);
      color: #ffffff;
      font-size: 9.8px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .tfm-card-body {
      padding: 6px 7px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .tfm-card-title {
      font-size: 11.8px;
      font-weight: 700;
      line-height: 1.28;
      color: var(--text-main, #1f2328);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
    .tfm-card-sub {
      font-size: 10.5px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* Ajustes compactos para 4 itens lado a lado em cada painel */
    .tfm-grid--4 .tfm-card {
      border-radius: 7px;
    }
    .tfm-grid--4 .tfm-card-check-wrap {
      top: 3px;
      left: 3px;
    }
    .tfm-grid--4 .tfm-row-check {
      width: 16px;
      height: 16px;
      font-size: 10px;
      border-radius: 4px;
    }
    .tfm-grid--4 .tfm-card-ext-pill {
      right: 3px;
      bottom: 3px;
      padding: 1px 3px;
      font-size: 8.5px;
    }
    .tfm-grid--4 .tfm-card-body {
      padding: 4px 4px 5px;
      gap: 1px;
    }
    .tfm-grid--4 .tfm-card-title {
      font-size: 10.2px;
      line-height: 1.2;
    }
    .tfm-grid--4 .tfm-card-sub {
      font-size: 9.2px;
    }
    /* CAPA GRANDE (exemplo tablet 1 aprovado pelo Fabio em 19/12/2026):
       grade de 4 colunas no retrato; deitado os dois painéis lado a lado
       somam mais colunas na tela, e painel largo abre 6. A largura do
       painel manda (container), então tela dividida também se ajusta. */
    .tfm-pane-body { container-type: inline-size; }
    .tfm-grid--cover {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    @container (max-width: 700px) {
      .tfm-grid--cover { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @container (max-width: 460px) {
      .tfm-grid--cover { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @container (min-width: 1050px) {
      .tfm-grid--cover { grid-template-columns: repeat(6, minmax(0, 1fr)); }
    }
    .tfm-card--cover {
      border-radius: 12px;
      padding: 8px;
      background: var(--bg-surface, #ffffff);
    }
    .tfm-card--cover .tfm-card-cover {
      aspect-ratio: 3 / 4.1;
      border-radius: 5px 9px 9px 5px;
      border-bottom: 0;
      box-shadow: inset 4px 0 0 rgba(0, 0, 0, 0.18), 0 2px 6px rgba(20, 30, 45, 0.22);
    }
    .tfm-card--cover .tfm-card-cover--dir { aspect-ratio: 3 / 4.1; }
    .tfm-card--cover .tfm-card-body { padding: 7px 0 0; }
    .tfm-card--cover .tfm-card-title { font-size: 13.5px; line-height: 1.28; }
    .tfm-card--cover .tfm-card-sub { font-size: 12.5px; white-space: normal; }
    /* Caixa de seleção sobre a capa com alvo de toque de 44px,
       no canto inferior direito como no exemplo aprovado. */
    .tfm-card--cover .tfm-card-check-wrap {
      top: auto;
      left: auto;
      right: 0;
      bottom: 0;
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tfm-card--cover .tfm-row-check {
      width: 44px;
      height: 44px;
      border: 0;
      background: transparent;
      position: relative;
    }
    .tfm-card--cover .tfm-row-check::before {
      content: '';
      position: absolute;
      inset: 11px;
      border-radius: 8px;
      border: 1.5px solid var(--border, rgba(31, 35, 40, 0.35));
      background: rgba(255, 255, 255, 0.95);
    }
    .tfm-card--cover.is-selected .tfm-row-check { background: transparent; }
    .tfm-card--cover.is-selected .tfm-row-check::before {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
    }
    .tfm-card--cover .tfm-row-check span { position: relative; z-index: 1; }
    /* Na capa grande o formato vai na linha de informações; a pílula
       sobre a capa sairia embaixo da caixa de seleção. */
    .tfm-card--cover .tfm-card-ext-pill { display: none; }
    /* VISUALIZADOR DE DOCUMENTO ABERTO NO PAINEL */
    .tfm-doc-viewer {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 10px 8px 14px;
    }
    .tfm-doc-viewer-bar {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .tfm-doc-cover-frame {
      width: min(210px, 78%);
      aspect-ratio: 3 / 4;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #ede8dc);
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tfm-doc-cover-frame img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .tfm-doc-meta-box {
      width: 100%;
      padding: 10px 11px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 4px;
      box-sizing: border-box;
    }
    .tfm-doc-meta-title {
      font-size: 14px;
      font-weight: 800;
      line-height: 1.3;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .tfm-doc-meta-line {
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
      word-break: break-word;
    }
    .tfm-doc-actions {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: center;
    }
    /* BARRA INFERIOR DE OPERAÇÕES */
    .tfm-action-hint { color:var(--text-muted); font-size:13px; align-self:center; }
    .tfm-action-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      padding: 7px 9px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .tfm-action-group {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .tfm-act-btn {
      min-height: 31px;
      padding: 4px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .tfm-act-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .tfm-act-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tfm-act-btn--danger {
      color: #c62828;
      border-color: rgba(198, 40, 40, 0.42);
    }
    .tfm-act-btn--danger-armed {
      background: #c62828;
      border-color: #c62828;
      color: #ffffff;
    }
    /* LEITOR INTERNO DE CONFERÊNCIA (PDF/EPUB dentro da tela do
       Explorador, pedido do Fabio em 19/12/2026): cobre só a área do
       Explorador; fechar volta à pasta, seleção e posição de antes. */
    .tfm-reader-overlay {
      position: absolute;
      inset: 0;
      z-index: 30;
      display: flex;
      flex-direction: column;
      background: var(--bg-app, #f5f1e8);
    }
    .tfm-reader-overlay > .lib-reader-shell { flex: 1 1 auto; min-height: 0; }
    /* Só conferência, sem registro na Biblioteca: sem favorito,
       marcações nem leitura em voz alta neste leitor. */
    .tfm-reader-overlay #lib-rd-fav,
    .tfm-reader-overlay #lib-rd-bookmarks,
    .tfm-reader-overlay #lib-rd-tts { display: none; }
    .tfm-reader-error {
      margin: auto;
      max-width: 560px;
      padding: 22px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
    }
    .tfm-reader-error h3 { margin: 0 0 8px; font-size: 17px; }
    .tfm-reader-error p { margin: 0 0 10px; font-size: 14px; line-height: 1.5; }
    .tfm-reader-error .tfm-reader-error-detail {
      font-size: 12px; color: var(--text-muted, #5a616a); word-break: break-all;
    }
    .tfm-reader-error-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
    /* DIÁLOGO INLINE */
    .tfm-dialog-backdrop {
      position: absolute;
      inset: 0;
      z-index: 20;
      background: rgba(12, 16, 22, 0.52);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }
    .tfm-dialog-card {
      width: min(440px, 100%);
      max-height: 90%;
      overflow-y: auto;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      padding: 14px 16px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.36);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tfm-dialog-title {
      margin: 0;
      font-size: 15px;
      font-weight: 800;
    }
    .tfm-dialog-input {
      width: 100%;
      height: 38px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.22));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.5px;
      box-sizing: border-box;
    }
    .tfm-props-grid {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.5px;
    }
    .tfm-props-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      border-bottom: 1px dashed var(--border, rgba(31, 35, 40, 0.14));
      padding-bottom: 4px;
    }
    .tfm-props-val {
      font-weight: 700;
      text-align: right;
      word-break: break-all;
    }
    .tfm-dialog-foot {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 4px;
    }
    .tfm-cat-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-height: 180px;
      overflow-y: auto;
      padding: 6px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
    }
    .tfm-cat-opt {
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      text-align: left;
    }
    .tfm-cat-opt.is-selected {
      background: var(--accent-soft, rgba(39, 76, 119, 0.14));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
      font-weight: 700;
    }
    .tfm-cat-pill {
      display: inline-block;
      margin-top: 3px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      border: 1px solid color-mix(in srgb, var(--accent, #274c77) 26%, transparent);
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;
}

function requestDocumentPreview(path, maxWidth = 260) {
  const key = `${path}::${maxWidth}`;
  const cachedPreview = previewCacheGet(key);
  if (cachedPreview !== undefined) {
    return Promise.resolve(cachedPreview);
  }
  if (previewInFlight.has(key)) {
    return previewInFlight.get(key);
  }
  const promise = nativeBridge.fmGetDocumentPreview(path, maxWidth)
    .then((res) => {
      if (res && res.ok) {
        previewCacheSet(key, res);
      }
      return res || null;
    })
    .catch(() => null)
    .finally(() => {
      previewInFlight.delete(key);
    });
  previewInFlight.set(key, promise);
  return promise;
}

export function createToolsFileExplorer({
  hostEl,
  onToast = null,
  onTopbarStateChange = null,
  onOpenToolWithFile = null
} = {}) {
  ensureFileExplorerStyles();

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

  const saved = loadSavedExplorerState();
  // Rodada 3, proposta 7: quem estava no cartão gigante passa para a
  // linha compacta uma vez; depois a escolha dele volta a mandar.
  let viewLayout = saved && saved.viewLayoutV2
    ? normalizeViewLayout(saved.viewLayout, saved.left && saved.left.viewMode)
    : 'list';

  function makePaneState(id, defaultPath) {
    const s = saved && saved[id] ? saved[id] : {};
    return {
      id,
      path: normalizePath(s.path || defaultPath),
      parentPath: '',
      entries: [],
      loading: false,
      error: '',
      warning: '',
      permissionMissing: false,
      restrictedByAndroid: false,
      filter: '',
      sortBy: s.sortBy || 'name',
      sortDir: s.sortDir === 'desc' ? 'desc' : 'asc',
      showHidden: Boolean(s.showHidden),
      selected: new Set(),
      loadSeq: 0
    };
  }

  const panes = {
    left: makePaneState('left', DEFAULT_LEFT_PATH),
    right: makePaneState('right', DEFAULT_RIGHT_PATH)
  };

  let activePaneId = 'left';
  let clipboard = null;
  let storageRoots = [];
  let hasStoragePermission = true;
  let inlineDialog = null;
  let busyMessage = '';
  const personalCatMap = new Map();
  let destroyed = false;

  function otherPaneId(paneId) {
    return paneId === 'left' ? 'right' : 'left';
  }

  // A7: o duplo toque silencioso de 4,5s saiu — apagar/mover agora
  // pede confirmação em modal listando os nomes (ver confirm-delete/
  // confirm-move). Mantido como no-op para os pontos de chamada.
  function clearDeleteArm() {}

  function describeSelectedItems(pane, paths) {
    return paths.map((p) => {
      const entry = pane.entries.find((e) => e.path === p);
      const name = (entry && entry.name) || String(p).split('/').filter(Boolean).pop() || p;
      const lower = String(name).toLowerCase();
      return {
        path: p,
        name,
        isDirectory: Boolean(entry && entry.isDirectory),
        isModule: lower.endsWith('.mybible') || lower.endsWith('.ebapp')
      };
    });
  }

  async function requestAndroidAccess() {
    try {
      await nativeBridge.requestStoragePermission();
      notify('Conceda o acesso a todos os arquivos nas configurações do Android e retorne ao app.');
    } catch (err) {
      notify((err && err.message) || 'Não foi possível abrir as permissões do Android.');
    }
  }

  async function ensurePermissionAndBoot() {
    if (nativeBridge.isNative()) {
      try {
        const perm = await nativeBridge.checkStoragePermission();
        if (destroyed) return;
        hasStoragePermission = Boolean(perm && perm.granted);
        if (!hasStoragePermission) {
          render();
          // Solicita automaticamente a permissão ao Android caso ainda não esteja concedida
          await nativeBridge.requestStoragePermission().catch(() => {});
          return;
        }
      } catch (err) {
        hasStoragePermission = true;
      }
    }

    loadStorageRoots();
    loadPane('left', panes.left.path, { fallbackToRoot: true });
    loadPane('right', panes.right.path, { fallbackToRoot: true });
  }

  async function loadStorageRoots() {
    try {
      const res = await nativeBridge.getStorageRoots();
      if (destroyed) return;
      const list = Array.isArray(res && res.roots) ? res.roots : [];
      storageRoots = list.filter((r) => r && r.path && r.isRemovable);
      render();
    } catch (err) {
      // ignora
    }
  }

  async function loadPane(paneId, targetPath = null, { fallbackToRoot = true } = {}) {
    const pane = panes[paneId];
    if (!pane || destroyed) return;

    const seq = ++pane.loadSeq;
    const reqPath = normalizePath(targetPath !== null ? targetPath : pane.path);
    pane.loading = true;
    pane.error = '';
    pane.warning = '';
    pane.permissionMissing = false;
    pane.restrictedByAndroid = false;
    pane.selected.clear();
    clearDeleteArm();
    render();

    try {
      const res = await nativeBridge.fmListDirectory({
        path: reqPath,
        showHidden: pane.showHidden,
        sortBy: pane.sortBy,
        sortDir: pane.sortDir
      });
      if (destroyed || seq !== pane.loadSeq) return;

      pane.path = normalizePath((res && res.currentPath) || reqPath);
      pane.parentPath = String((res && res.parentPath) || '');
      pane.entries = Array.isArray(res && res.entries) ? res.entries : [];
      pane.permissionMissing = Boolean(res && res.permissionMissing);
      pane.restrictedByAndroid = Boolean(res && res.restrictedByAndroid);
      pane.warning = String((res && res.warning) || '');
      pane.loading = false;
      saveExplorerState(panes, viewLayout);
      render();
      scheduleVisiblePreviews(paneId);
      const filePaths = pane.entries.filter((e) => !e.isDirectory).map((e) => e.path);
      if (filePaths.length > 0) {
        getPersonalCategoriesForPaths(filePaths).then((catRes) => {
          if (destroyed || !catRes || !catRes.categoriesByPath) return;
          let changed = false;
          for (const fp of filePaths) {
            const nextCat = String(catRes.categoriesByPath[fp] || '');
            if ((personalCatMap.get(fp) || '') !== nextCat) {
              if (nextCat) personalCatMap.set(fp, nextCat);
              else personalCatMap.delete(fp);
              changed = true;
            }
          }
          if (changed) renderPaneBodyOnly(paneId);
        }).catch(() => {});
      }
    } catch (err) {
      if (destroyed || seq !== pane.loadSeq) return;
      const msg = String((err && err.message) || 'Não foi possível abrir esta pasta.');
      const isPermErr = /permiss/i.test(msg);

      if (isPermErr) {
        hasStoragePermission = false;
        pane.permissionMissing = true;
        pane.loading = false;
        pane.entries = [];
        pane.error = msg;
        render();
        return;
      }

      if (fallbackToRoot && reqPath !== FALLBACK_ROOT_PATH) {
        await loadPane(paneId, FALLBACK_ROOT_PATH, { fallbackToRoot: false });
        return;
      }
      pane.loading = false;
      pane.entries = [];
      pane.error = msg;
      render();
    }
  }

  function reloadBothPanes() {
    loadPane('left', panes.left.path, { fallbackToRoot: false });
    loadPane('right', panes.right.path, { fallbackToRoot: false });
  }

  function getFilteredEntries(pane) {
    const q = String(pane.filter || '').trim().toLowerCase();
    if (!q) return pane.entries;
    return pane.entries.filter((e) => String(e.name || '').toLowerCase().includes(q));
  }

  function scheduleVisiblePreviews(paneId) {
    const pane = panes[paneId];
    if (!pane || destroyed || !nativeBridge.isFileManagerSupported()) return;
    const docEntries = getFilteredEntries(pane)
      .filter((e) => !e.isDirectory && (e.isPdf || e.isEpub))
      .slice(0, 48);

    let idx = 0;
    const runNext = () => {
      if (destroyed || idx >= docEntries.length) return;
      const entry = docEntries[idx++];
      const cacheKey = `${entry.path}::260`;
      if (previewCache.has(cacheKey)) {
        runNext();
        return;
      }
      requestDocumentPreview(entry.path, 260).then((prev) => {
        if (destroyed) return;
        if (prev && prev.ok) {
          updatePreviewDomForPath(entry.path, prev);
        }
        window.setTimeout(runNext, 20);
      });
    };
    runNext();
  }

  function updatePreviewDomForPath(filePath, prev) {
    if (!hostEl || !prev) return;
    const escapedAttr = filePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    hostEl.querySelectorAll(`[data-tfm-prev-path="${escapedAttr}"]`).forEach((box) => {
      if (prev.coverDataUrl) {
        const existingImg = box.querySelector('img');
        if (existingImg) {
          existingImg.src = prev.coverDataUrl;
        } else {
          const extPill = box.querySelector('.tfm-card-ext-pill');
          const pillHtml = extPill ? extPill.outerHTML : '';
          const checkWrap = box.querySelector('.tfm-card-check-wrap');
          const checkHtml = checkWrap ? checkWrap.outerHTML : '';
          box.innerHTML = `<img src="${prev.coverDataUrl}" alt="" loading="lazy" />${pillHtml}${checkHtml}`;
        }
      }
    });
    hostEl.querySelectorAll(`[data-tfm-meta-path="${escapedAttr}"]`).forEach((el) => {
      const parts = [];
      if (prev.author) parts.push(prev.author);
      if (prev.pageCount > 0) parts.push(`${prev.pageCount} pág.`);
      parts.push(formatBytes(prev.sizeBytes));
      el.textContent = parts.join(' • ');
    });
    hostEl.querySelectorAll(`[data-tfm-title-path="${escapedAttr}"]`).forEach((el) => {
      if (prev.title) el.textContent = prev.title;
    });
  }

  function renderEntriesHtml(paneId, pane) {
    if (pane.loading) {
      return '<div class="tfm-status-msg">Carregando pasta...</div>';
    }
    if (pane.error) {
      return `
        <div class="tfm-status-msg" style="color:#c62828;">
          <span>${escapeHtml(pane.error)}</span>
          ${pane.permissionMissing ? '<button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-req-perm="1">Conceder acesso aos arquivos</button>' : ''}
        </div>
      `;
    }

    const warningHtml = pane.warning
      ? `
        <div class="tfm-warn-inline">
          <span>${escapeHtml(pane.warning)}</span>
          ${pane.permissionMissing ? '<button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-req-perm="1">Conceder acesso</button>' : ''}
        </div>
      `
      : '';

    const items = getFilteredEntries(pane);
    if (!items.length) {
      return `${warningHtml}<div class="tfm-status-msg">${pane.filter ? 'Nenhum item corresponde ao filtro.' : 'Pasta vazia.'}</div>`;
    }

    if (viewLayout === 'cover' || viewLayout === 'grid2' || viewLayout === 'grid4') {
      const isCover = viewLayout === 'cover';
      const gridClass = isCover
        ? 'tfm-grid tfm-grid--cover'
        : (viewLayout === 'grid4' ? 'tfm-grid tfm-grid--4' : 'tfm-grid tfm-grid--2');
      const iconSize = viewLayout === 'grid4' ? 22 : 30;
      const extFontSize = viewLayout === 'grid4' ? '12px' : '15px';

      return `
        ${warningHtml}
        <div class="${gridClass}">
          ${items.map((e) => {
            const isSel = pane.selected.has(e.path);
            const isDoc = !e.isDirectory && (e.isPdf || e.isEpub);
            const prev = isDoc ? previewCacheGet(`${e.path}::260`) : null;
            const titleText = (prev && prev.title) || e.name;
            const subParts = [];
            if (e.isDirectory) {
              subParts.push(`${e.itemCount || 0} ${(e.itemCount || 0) === 1 ? 'item' : 'itens'}`);
            } else {
              if (viewLayout === 'grid2' && prev && prev.author) subParts.push(prev.author);
              if (isCover && isDoc) subParts.push(e.isEpub ? 'EPUB' : 'PDF');
              if (prev && prev.pageCount > 0) subParts.push(`${prev.pageCount} pág.`);
              subParts.push(formatBytes(e.sizeBytes));
            }
            const coverBody = e.isDirectory
              ? renderUiIcon('folder', { size: iconSize })
              : (prev && prev.coverDataUrl
                  ? `<img src="${prev.coverDataUrl}" alt="" loading="lazy" /><span class="tfm-card-ext-pill">${getExtBadgeLabel(e)}</span>`
                  : `<span style="font-size:${extFontSize};font-weight:800;color:var(--accent);">${getExtBadgeLabel(e)}</span><span class="tfm-card-ext-pill">${getExtBadgeLabel(e)}</span>`);

            return `
              <div class="tfm-card${isCover ? ' tfm-card--cover' : ''}${isSel ? ' is-selected' : ''}" data-tfm-item-pane="${paneId}" data-tfm-item-path="${escapeHtml(e.path)}">
                <div class="tfm-card-cover${e.isDirectory ? ' tfm-card-cover--dir' : ''}" ${isDoc ? `data-tfm-prev-path="${escapeHtml(e.path)}"` : ''}>
                  ${coverBody}
                  <div class="tfm-card-check-wrap">
                    <button type="button" class="tfm-row-check" data-tfm-check-pane="${paneId}" data-tfm-check-path="${escapeHtml(e.path)}" aria-label="Selecionar"><span>${isSel ? '&#10003;' : ''}</span></button>
                  </div>
                </div>
                <div class="tfm-card-body">
                  <div class="tfm-card-title" ${isDoc ? `data-tfm-title-path="${escapeHtml(e.path)}"` : ''}>${escapeHtml(titleText)}</div>
                  <div class="tfm-card-sub" ${isDoc ? `data-tfm-meta-path="${escapeHtml(e.path)}"` : ''}>${escapeHtml(subParts.join(' • '))}</div>
                  ${!e.isDirectory && personalCatMap.get(e.path) ? `<span class="tfm-cat-pill" title="Categoria Pessoal">${escapeHtml(personalCatMap.get(e.path))}</span>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    return `
      ${warningHtml}
      <div class="tfm-list">
        ${items.map((e) => {
          const isSel = pane.selected.has(e.path);
          const isDoc = !e.isDirectory && (e.isPdf || e.isEpub);
          const prev = isDoc ? previewCacheGet(`${e.path}::260`) : null;
          const titleText = (prev && prev.title) || e.name;
          const metaParts = e.isDirectory
            ? [`${e.itemCount || 0} ${(e.itemCount || 0) === 1 ? 'item' : 'itens'}`, formatDateBr(e.lastModified)]
            : [
                prev && prev.author ? prev.author : '',
                prev && prev.pageCount > 0 ? `${prev.pageCount} pág.` : '',
                formatBytes(e.sizeBytes),
                formatDateBr(e.lastModified)
              ].filter(Boolean);

          const thumbBody = e.isDirectory
            ? renderUiIcon('folder', { size: 18 })
            : (prev && prev.coverDataUrl
                ? `<img src="${prev.coverDataUrl}" alt="" loading="lazy" />`
                : getExtBadgeLabel(e));

          return `
            <div class="tfm-row${isSel ? ' is-selected' : ''}" data-tfm-item-pane="${paneId}" data-tfm-item-path="${escapeHtml(e.path)}">
              <button type="button" class="tfm-row-check" data-tfm-check-pane="${paneId}" data-tfm-check-path="${escapeHtml(e.path)}" aria-label="Selecionar">${isSel ? '&#10003;' : ''}</button>
              <div class="tfm-row-thumb${e.isDirectory ? ' tfm-row-thumb--dir' : ''}" ${isDoc ? `data-tfm-prev-path="${escapeHtml(e.path)}"` : ''}>
                ${thumbBody}
              </div>
              <div class="tfm-row-info">
                <div class="tfm-row-name" ${isDoc ? `data-tfm-title-path="${escapeHtml(e.path)}"` : ''}>${escapeHtml(titleText)}</div>
                <div class="tfm-row-meta" ${isDoc ? `data-tfm-meta-path="${escapeHtml(e.path)}"` : ''}>${escapeHtml(metaParts.join(' • '))}</div>
                ${!e.isDirectory && personalCatMap.get(e.path) ? `<span class="tfm-cat-pill" title="Categoria Pessoal">${escapeHtml(personalCatMap.get(e.path))}</span>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPaneHtml(paneId) {
    const pane = panes[paneId];
    const isActive = activePaneId === paneId;
    const crumbs = buildBreadcrumbs(pane.path);
    const allBookmarks = [
      ...QUICK_BOOKMARKS,
      ...storageRoots.map((r, i) => ({ id: `sd_${i}`, label: r.name || 'SD', path: r.path }))
    ];

    return `
      <section class="tfm-pane${isActive ? ' is-active' : ''}" data-tfm-pane="${paneId}">
        <div class="tfm-pane-head">
          <div class="tfm-pane-top-row">
            <span class="tfm-pane-badge">${paneId === 'left' ? 'Origem' : 'Destino'}</span>
            <button type="button" class="tfm-icon-btn" data-tfm-up="${paneId}" title="Subir pasta" ${!pane.parentPath ? 'disabled' : ''}>&uarr;</button>
            <div class="tfm-breadcrumbs">
              ${crumbs.map((c, idx) => `
                ${idx > 0 ? '<span class="tfm-crumb-sep">/</span>' : ''}
                <button type="button" class="tfm-crumb-btn" data-tfm-nav-pane="${paneId}" data-tfm-nav-path="${escapeHtml(c.path)}">${escapeHtml(c.label)}</button>
              `).join('')}
            </div>
            <button type="button" class="tfm-icon-btn" data-tfm-reload="${paneId}" title="Atualizar">
              ${renderUiIcon('refresh', { size: 13 })}
            </button>
          </div>

          <div class="tfm-sub-row">
            <input
              type="search"
              class="tfm-filter-input"
              data-tfm-filter="${paneId}"
              value="${escapeHtml(pane.filter)}"
              placeholder="Filtrar pasta..."
              autocomplete="off"
            />
            <select class="tfm-sort-select" data-tfm-sort="${paneId}" aria-label="Ordenar">
              <option value="name" ${pane.sortBy === 'name' ? 'selected' : ''}>Nome</option>
              <option value="date" ${pane.sortBy === 'date' ? 'selected' : ''}>Data</option>
              <option value="size" ${pane.sortBy === 'size' ? 'selected' : ''}>Tamanho</option>
              <option value="type" ${pane.sortBy === 'type' ? 'selected' : ''}>Tipo</option>
            </select>
            ${(() => {
              const isAsc = pane.sortDir === 'asc';
              let dirLabel = isAsc ? 'A-Z' : 'Z-A';
              let dirTitle = isAsc ? 'Ordem crescente (A-Z)' : 'Ordem decrescente (Z-A)';
              if (pane.sortBy === 'date') {
                dirLabel = isAsc ? 'Antigos' : 'Recentes';
                dirTitle = isAsc ? 'Mais antigos primeiro' : 'Mais recentes primeiro';
              } else if (pane.sortBy === 'size') {
                dirLabel = isAsc ? 'Menor' : 'Maior';
                dirTitle = isAsc ? 'Menor tamanho primeiro' : 'Maior tamanho primeiro';
              } else if (pane.sortBy === 'type') {
                dirLabel = isAsc ? 'Tipo ↑' : 'Tipo ↓';
                dirTitle = isAsc ? 'Tipo (A-Z)' : 'Tipo (Z-A)';
              }
              return `<button type="button" class="tfm-icon-btn" data-tfm-sortdir="${paneId}" title="${dirTitle}">${dirLabel}</button>`;
            })()}
            <button type="button" class="tfm-icon-btn${pane.showHidden ? ' is-on' : ''}" data-tfm-hidden="${paneId}" title="Mostrar arquivos ocultos">.*</button>
          </div>

          <div class="tfm-bookmarks-row">
            ${allBookmarks.map((bm) => `
              <button
                type="button"
                class="tfm-bm-chip${normalizePath(pane.path) === normalizePath(bm.path) ? ' is-current' : ''}"
                data-tfm-nav-pane="${paneId}"
                data-tfm-nav-path="${escapeHtml(bm.path)}"
              >${escapeHtml(bm.label)}</button>
            `).join('')}
          </div>
        </div>

        <div class="tfm-pane-body" data-tfm-body="${paneId}">
          ${renderEntriesHtml(paneId, pane)}
        </div>
      </section>
    `;
  }

  function getSelectedEpubPaths(pane) {
    if (!pane || !pane.selected || pane.selected.size === 0) return [];
    const byPath = new Map((pane.entries || []).map((e) => [e.path, e]));
    const out = [];
    for (const p of pane.selected) {
      const entry = byPath.get(p);
      if (entry && entry.isDirectory) continue;
      if ((entry && entry.isEpub) || /\.epub$/i.test(String(p || ''))) {
        out.push(p);
      }
    }
    return out;
  }

  function getSelectedFilePaths(pane) {
    if (!pane || !pane.selected || pane.selected.size === 0) return [];
    const byPath = new Map((pane.entries || []).map((e) => [e.path, e]));
    const out = [];
    for (const p of pane.selected) {
      const entry = byPath.get(p);
      if (entry && entry.isDirectory) continue;
      out.push(p);
    }
    return out;
  }

  function renderActionBarHtml() {
    const activePane = panes[activePaneId];
    const selCount = activePane.selected.size;
    const epubSel = getSelectedEpubPaths(activePane);
    const fileSel = getSelectedFilePaths(activePane);
    const disabled = Boolean(busyMessage);

    // Proposta 7 da auditoria de frontend (Fabio aprovou em 19/12/2026):
    // ações de seleção só aparecem quando algo está selecionado — sem
    // botão desativado ocupando a tela e sem "Apagar" vermelho à toa.
    // Nenhuma função some: selecionar todos, nova pasta e colar (quando
    // há algo copiado) continuam sempre visíveis.
    const selectionActions = selCount === 0 ? `
          <span class="tfm-action-hint">Nenhum arquivo selecionado — toque num arquivo para ver as ações.</span>
        ` : `
          ${fileSel.length > 0 ? `
            <button type="button" class="tfm-act-btn" data-tfm-act="set_category" ${disabled ? 'disabled' : ''} title="Definir Categoria Pessoal para a Biblioteca">
              Categoria${fileSel.length > 1 ? ` (${fileSel.length})` : ''}
            </button>
          ` : ''}
          ${epubSel.length > 0 ? `
            <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-act="send_epub_pdf" ${disabled ? 'disabled' : ''} title="Enviar EPUB(s) selecionados para a fila do conversor EPUB para PDF">
              EPUB &rarr; PDF${epubSel.length > 1 ? ` (${epubSel.length})` : ''}
            </button>
          ` : ''}
          <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-act="copy_other" ${disabled ? 'disabled' : ''}>
            Copiar para o outro lado
          </button>
          <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-act="move_other" ${disabled ? 'disabled' : ''}>
            Mover para o outro lado
          </button>
          <button type="button" class="tfm-act-btn" data-tfm-act="clip_copy" ${disabled ? 'disabled' : ''}>Copiar</button>
          <button type="button" class="tfm-act-btn" data-tfm-act="clip_cut" ${disabled ? 'disabled' : ''}>Cortar</button>
          ${selCount === 1 ? `
          <button type="button" class="tfm-act-btn" data-tfm-act="rename" ${disabled ? 'disabled' : ''}>Renomear</button>
          <button type="button" class="tfm-act-btn" data-tfm-act="props" ${disabled ? 'disabled' : ''}>Informações</button>
          ` : ''}
          <button type="button" class="tfm-act-btn tfm-act-btn--danger" data-tfm-act="delete" ${disabled ? 'disabled' : ''}>
            Apagar
          </button>
        `;

    return `
      <div class="tfm-action-bar">
        <div class="tfm-action-group">
          <button type="button" class="tfm-act-btn" data-tfm-act="select_all" ${disabled ? 'disabled' : ''}>
            ${selCount > 0 ? `Selecionados (${selCount})` : 'Selecionar todos'}
          </button>
          <button type="button" class="tfm-act-btn" data-tfm-act="mkdir" ${disabled ? 'disabled' : ''}>
            ${renderUiIcon('plus', { size: 13 })}
            <span>Nova pasta</span>
          </button>
          ${clipboard ? `
            <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-act="clip_paste" ${disabled ? 'disabled' : ''}>
              Colar (${clipboard.paths.length})
            </button>
          ` : ''}
          ${selectionActions}
        </div>
      </div>
    `;
  }

  function renderInlineDialogHtml() {
    if (!inlineDialog) return '';

    if (inlineDialog.kind === 'mkdir') {
      return `
        <div class="tfm-dialog-backdrop" data-tfm-dlg-close="1">
          <div class="tfm-dialog-card">
            <h3 class="tfm-dialog-title">Nova pasta em ${escapeHtml(activePaneId === 'left' ? 'Tela 1' : 'Tela 2')}</h3>
            <input type="text" id="tfm-dlg-input" class="tfm-dialog-input" value="${escapeHtml(inlineDialog.value || '')}" placeholder="Nome da pasta..." autocomplete="off" />
            <div class="tfm-dialog-foot">
              <button type="button" class="tfm-act-btn" data-tfm-dlg-close="1">Cancelar</button>
              <button type="button" class="tfm-act-btn tfm-act-btn--primary" id="tfm-dlg-confirm">Criar</button>
            </div>
          </div>
        </div>
      `;
    }

    if (inlineDialog.kind === 'rename') {
      return `
        <div class="tfm-dialog-backdrop" data-tfm-dlg-close="1">
          <div class="tfm-dialog-card">
            <h3 class="tfm-dialog-title">Renomear item</h3>
            <input type="text" id="tfm-dlg-input" class="tfm-dialog-input" value="${escapeHtml(inlineDialog.value || '')}" autocomplete="off" />
            <div class="tfm-dialog-foot">
              <button type="button" class="tfm-act-btn" data-tfm-dlg-close="1">Cancelar</button>
              <button type="button" class="tfm-act-btn tfm-act-btn--primary" id="tfm-dlg-confirm">Salvar</button>
            </div>
          </div>
        </div>
      `;
    }

    if (inlineDialog.kind === 'category') {
      const saved = Array.isArray(inlineDialog.savedCategories) ? inlineDialog.savedCategories : [];
      const curVal = String(inlineDialog.value || '');
      const count = Array.isArray(inlineDialog.paths) ? inlineDialog.paths.length : 0;
      return `
        <div class="tfm-dialog-backdrop" data-tfm-dlg-close="1">
          <div class="tfm-dialog-card">
            <h3 class="tfm-dialog-title">Categoria Pessoal (Biblioteca)</h3>
            <div style="font-size:12px;color:var(--text-muted);">
              ${count} arquivo(s) selecionado(s). Toque em uma opção salva para preencher e editar antes de salvar:
            </div>
            ${inlineDialog.loading ? `
              <div style="font-size:12px;color:var(--text-muted);">Carregando categorias pessoais salvas...</div>
            ` : (saved.length > 0 ? `
              <div class="tfm-cat-list">
                ${saved.map((gp) => `
                  <button type="button" class="tfm-cat-opt${curVal === gp ? ' is-selected' : ''}" data-tfm-pick-cat="${escapeHtml(gp)}">
                    ${escapeHtml(gp)}
                  </button>
                `).join('')}
              </div>
            ` : `
              <div style="font-size:12px;color:var(--text-muted);">Nenhuma categoria pessoal salva ainda. Digite abaixo para criar.</div>
            `)}
            <div style="display:flex;flex-direction:column;gap:5px;">
              <label for="tfm-dlg-input" style="font-size:12px;font-weight:700;">Editar texto da categoria pessoal (use / para subcategoria)</label>
              <div style="display:flex;gap:6px;align-items:center;">
                <input type="text" id="tfm-dlg-input" class="tfm-dialog-input" value="${escapeHtml(curVal)}" placeholder="Ex.: Teologia/Sistemática" autocomplete="off" />
                <button type="button" class="tfm-act-btn" id="tfm-dlg-clear-cat" title="Limpar campo">Limpar</button>
              </div>
            </div>
            <div class="tfm-dialog-foot">
              <button type="button" class="tfm-act-btn" data-tfm-dlg-close="1">Cancelar</button>
              <button type="button" class="tfm-act-btn tfm-act-btn--primary" id="tfm-dlg-confirm">Salvar</button>
            </div>
          </div>
        </div>
      `;
    }

    if (inlineDialog.kind === 'confirm-delete' || inlineDialog.kind === 'confirm-move') {
      const items = Array.isArray(inlineDialog.items) ? inlineDialog.items : [];
      const isDelete = inlineDialog.kind === 'confirm-delete';
      const hasFolder = items.some((i) => i.isDirectory);
      const hasModule = items.some((i) => i.isModule);
      const shown = items.slice(0, 12);
      return `
        <div class="tfm-dialog-backdrop" data-tfm-dlg-close="1">
          <div class="tfm-dialog-card">
            <h3 class="tfm-dialog-title">${isDelete
              ? `Apagar ${items.length} item(ns) definitivamente?`
              : `Mover ${items.length} item(ns) para "${escapeHtml(inlineDialog.destName || '')}"?`}</h3>
            <div style="display:flex;flex-direction:column;gap:4px;max-height:38vh;overflow:auto;font-size:13px;">
              ${shown.map((i) => `<div>${i.isDirectory ? 'Pasta: ' : ''}${escapeHtml(i.name)}</div>`).join('')}
              ${items.length > shown.length ? `<div>… e mais ${items.length - shown.length} item(ns).</div>` : ''}
            </div>
            ${(hasFolder || hasModule) ? `<div style="font-size:12.5px;font-weight:700;color:#b91c1c;">
              Atenção:${hasFolder ? ' há pasta(s) — todo o conteúdo vai junto.' : ''}${hasModule ? ' há módulo(s) do aplicativo (.mybible/.ebapp).' : ''}
            </div>` : ''}
            ${isDelete ? '<div style="font-size:12px;color:var(--text-muted);">Não há lixeira: apagou, acabou.</div>' : ''}
            <div class="tfm-dialog-foot">
              <button type="button" class="tfm-act-btn" data-tfm-dlg-close="1">Cancelar</button>
              <button type="button" class="tfm-act-btn ${isDelete ? 'tfm-act-btn--danger' : 'tfm-act-btn--primary'}" id="tfm-dlg-confirm">${isDelete ? 'Apagar definitivamente' : 'Mover'}</button>
            </div>
          </div>
        </div>
      `;
    }

    if (inlineDialog.kind === 'props') {
      const p = inlineDialog.data || {};
      return `
        <div class="tfm-dialog-backdrop" data-tfm-dlg-close="1">
          <div class="tfm-dialog-card">
            <h3 class="tfm-dialog-title">Informações</h3>
            <div class="tfm-props-grid">
              <div class="tfm-props-row"><span>Nome</span><span class="tfm-props-val">${escapeHtml(p.name || '')}</span></div>
              <div class="tfm-props-row"><span>Tipo</span><span class="tfm-props-val">${p.isDirectory ? 'Pasta' : escapeHtml(p.mimeType || 'Arquivo')}</span></div>
              <div class="tfm-props-row"><span>Tamanho</span><span class="tfm-props-val">${formatBytes(p.sizeBytes)}</span></div>
              ${p.isDirectory ? `<div class="tfm-props-row"><span>Conteúdo</span><span class="tfm-props-val">${p.totalFiles || 0} arq. • ${p.totalFolders || 0} pasta(s)</span></div>` : ''}
              ${p.pageCount > 0 ? `<div class="tfm-props-row"><span>Páginas (PDF)</span><span class="tfm-props-val">${p.pageCount}</span></div>` : ''}
              ${p.docTitle ? `<div class="tfm-props-row"><span>Título</span><span class="tfm-props-val">${escapeHtml(p.docTitle)}</span></div>` : ''}
              ${p.docAuthor ? `<div class="tfm-props-row"><span>Autor</span><span class="tfm-props-val">${escapeHtml(p.docAuthor)}</span></div>` : ''}
              <div class="tfm-props-row"><span>Modificado</span><span class="tfm-props-val">${formatDateBr(p.lastModified)}</span></div>
              <div class="tfm-props-row"><span>Caminho</span><span class="tfm-props-val">${escapeHtml(p.path || '')}</span></div>
            </div>
            <div class="tfm-dialog-foot">
              <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-dlg-close="1">Fechar</button>
            </div>
          </div>
        </div>
      `;
    }

    return '';
  }

  // Leitor interno de conferência: PDF/EPUB abre dentro da própria
  // tela do Explorador (overlay sobre a área dele), reaproveitando o
  // leitor da Biblioteca por caminho, sem registro no catálogo — sem
  // id não grava progresso nem marcação. Fechar volta à mesma pasta,
  // com seleção e rolagem preservadas (nada é redesenhado por baixo).
  let readerOverlay = null;
  let renderPendingWhileReading = false;

  function closeReaderOverlay() {
    if (!readerOverlay) return;
    const { handle, el, observer, scrolls } = readerOverlay;
    readerOverlay = null;
    if (observer) observer.disconnect();
    try { if (handle && handle.destroy) handle.destroy(); } catch (err) { /* noop */ }
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (renderPendingWhileReading) {
      renderPendingWhileReading = false;
      render();
    }
    for (const [pid, top] of Object.entries(scrolls || {})) {
      const body = hostEl && hostEl.querySelector(`[data-tfm-body="${pid}"]`);
      if (body && top > 0) body.scrollTop = top;
    }
  }

  function copyReaderErrorDetail(detail) {
    const done = () => notify('Detalhe do erro copiado.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(detail).then(done, () => notify(detail));
    } else {
      notify(detail);
    }
  }

  function showReaderError(el, entry, err) {
    const fmt = entry && entry.isEpub ? 'EPUB' : 'PDF';
    const msg = String((err && err.message) || `Não foi possível abrir este ${fmt}.`);
    const detail = `${fmt}: ${entry ? entry.name : ''}\n${entry ? entry.path : ''}\n${msg}`;
    el.innerHTML = `
      <div class="tfm-reader-error" role="alert">
        <h3>Não foi possível abrir este ${fmt}</h3>
        <p>O arquivo não pôde ser lido para conferência. Ele continua na pasta, sem alteração.</p>
        <p class="tfm-reader-error-detail">${escapeHtml(detail)}</p>
        <div class="tfm-reader-error-actions">
          <button type="button" class="tfm-act-btn" data-tfm-reader-copy-error="1">Copiar detalhe do erro</button>
          <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-reader-close="1">Voltar ao Explorador</button>
        </div>
      </div>
    `;
    el.querySelector('[data-tfm-reader-copy-error]')?.addEventListener('click', () => copyReaderErrorDetail(detail));
    el.querySelector('[data-tfm-reader-close]')?.addEventListener('click', () => closeReaderOverlay());
  }

  function openReaderInExplorer(paneId, entry) {
    if (!hostEl || !entry || readerOverlay) return;
    const root = hostEl.querySelector('.tfm-root') || hostEl;
    const scrolls = {};
    for (const pid of ['left', 'right']) {
      const body = hostEl.querySelector(`[data-tfm-body="${pid}"]`);
      scrolls[pid] = body ? body.scrollTop : 0;
    }
    const el = document.createElement('div');
    el.className = 'tfm-reader-overlay';
    el.setAttribute('data-tfm-reader', paneId);
    root.appendChild(el);
    activePaneId = paneId;

    const prev = previewCacheGet(`${entry.path}::260`) || null;
    const book = {
      path: entry.path,
      format: entry.isEpub ? 'epub' : 'pdf',
      title: (prev && prev.title) || entry.name,
      fileName: entry.name,
      totalPages: (prev && prev.pageCount) || 0,
      currentPage: 0,
      currentChapter: 0
    };

    let handle = null;
    try {
      handle = mountLibraryReader({
        containerEl: el,
        book,
        onClose: () => closeReaderOverlay(),
        onToast: notify
      });
    } catch (err) {
      readerOverlay = { handle: null, el, observer: null, scrolls };
      showReaderError(el, entry, err);
      return;
    }
    const backBtn = el.querySelector('#lib-rd-back');
    if (backBtn) {
      backBtn.title = 'Voltar ao Explorador';
      backBtn.setAttribute('aria-label', 'Voltar ao Explorador');
    }
    // Erro de leitura do leitor ganha botão de copiar o detalhe,
    // nunca tela vazia silenciosa.
    const observer = new MutationObserver(() => {
      const card = el.querySelector('.lib-empty-card');
      if (!card || card.querySelector('[data-tfm-reader-copy-error]')) return;
      const h3 = card.querySelector('h3');
      if (!h3) return;
      const detail = `${book.format.toUpperCase()}: ${entry.name}\n${entry.path}\n${card.textContent.trim()}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tfm-act-btn';
      btn.setAttribute('data-tfm-reader-copy-error', '1');
      btn.textContent = 'Copiar detalhe do erro';
      btn.addEventListener('click', () => copyReaderErrorDetail(detail));
      card.appendChild(btn);
    });
    observer.observe(el, { childList: true, subtree: true });
    readerOverlay = { handle, el, observer, scrolls };
  }

  async function runTransfer(mode, paths, destPath) {
    const list = (Array.isArray(paths) ? paths : []).filter(Boolean);
    const cleanDest = normalizePath(destPath);
    if (!list.length || !cleanDest) return;

    busyMessage = mode === 'move' ? 'Movendo itens...' : 'Copiando itens...';
    clearDeleteArm();
    render();

    try {
      const res = mode === 'move'
        ? await nativeBridge.fmMove(list, cleanDest, false)
        : await nativeBridge.fmCopy(list, cleanDest, false);
      if (destroyed) return;

      const transferred = Array.isArray(res && res.transferred) ? res.transferred : [];
      if (transferred.length > 0) {
        for (const tr of transferred) {
          const cat = personalCatMap.get(tr.fromPath);
          if (cat) {
            personalCatMap.set(tr.toPath, cat);
            if (mode === 'move') personalCatMap.delete(tr.fromPath);
          }
        }
        await notifyExplorerTransferForLibrary(transferred, mode === 'copy');
        syncLibraryCatalogChanges({ silent: true }).catch(() => {});
      }

      const count = mode === 'move'
        ? Number(res && res.movedCount) || 0
        : Number(res && res.copiedCount) || 0;
      const failed = Number(res && res.failedCount) || 0;
      const errs = Array.isArray(res && res.errors) ? res.errors : [];

      if (failed > 0 && errs.length) {
        notify(`${count} concluído(s), ${failed} erro(s): ${errs[0]}`);
      } else {
        notify(
          mode === 'move'
            ? count === 1 ? '1 item movido com sucesso.' : `${count} itens movidos com sucesso.`
            : count === 1 ? '1 item copiado com sucesso.' : `${count} itens copiados com sucesso.`
        );
      }

      if (mode === 'move' && clipboard && clipboard.mode === 'cut') {
        clipboard = null;
      }
      panes.left.selected.clear();
      panes.right.selected.clear();
    } catch (err) {
      notify((err && err.message) || `Erro ao ${mode === 'move' ? 'mover' : 'copiar'} itens.`);
    } finally {
      busyMessage = '';
      if (!destroyed) {
        reloadBothPanes();
      }
    }
  }

  function runDeleteSelected() {
    const activePane = panes[activePaneId];
    const paths = Array.from(activePane.selected);
    if (!paths.length) return;
    inlineDialog = {
      kind: 'confirm-delete',
      paths,
      items: describeSelectedItems(activePane, paths)
    };
    render();
  }

  function requestMoveWithConfirmation(paths, destPath) {
    const activePane = panes[activePaneId];
    const cleanDest = normalizePath(destPath);
    if (!paths.length || !cleanDest) return;
    inlineDialog = {
      kind: 'confirm-move',
      paths: [...paths],
      destPath: cleanDest,
      destName: cleanDest.split('/').filter(Boolean).pop() || cleanDest,
      items: describeSelectedItems(activePane, paths)
    };
    render();
  }

  async function executeDeleteConfirmed(paths) {
    const activePane = panes[activePaneId];
    busyMessage = 'Apagando itens...';
    render();
    try {
      const res = await nativeBridge.fmDelete(paths);
      if (destroyed) return;
      const deleted = Number(res && res.deletedCount) || 0;
      const failed = Number(res && res.failedCount) || 0;
      const errs = Array.isArray(res && res.errors) ? res.errors : [];
      notify(
        failed > 0
          ? `${deleted} apagado(s), ${failed} falha(s)${errs.length ? `: ${errs[0]}` : '.'}`
          : deleted === 1 ? '1 item apagado.' : `${deleted} itens apagados.`
      );
      activePane.selected.clear();
      syncLibraryCatalogChanges({ silent: true }).catch(() => {});
    } catch (err) {
      notify((err && err.message) || 'Erro ao apagar itens.');
    } finally {
      busyMessage = '';
      if (!destroyed) {
        reloadBothPanes();
      }
    }
  }

  async function openPropertiesDialog(targetPath) {
    if (!targetPath) return;
    busyMessage = 'Lendo propriedades...';
    render();
    try {
      const data = await nativeBridge.fmGetProperties(targetPath);
      if (destroyed) return;
      inlineDialog = { kind: 'props', data: data || {} };
    } catch (err) {
      notify((err && err.message) || 'Não foi possível ler informações do item.');
    } finally {
      busyMessage = '';
      if (!destroyed) render();
    }
  }

  async function openCategoryDialog(filePaths) {
    if (!filePaths.length) return;
    const initialShared = filePaths.map((p) => personalCatMap.get(p) || '');
    const first = initialShared[0] || '';
    const allSame = initialShared.every((c) => c === first);

    inlineDialog = {
      kind: 'category',
      paths: filePaths,
      value: allSame ? first : '',
      savedCategories: [],
      loading: true
    };
    render();

    try {
      const res = await getPersonalCategoriesForPaths(filePaths);
      if (destroyed || !inlineDialog || inlineDialog.kind !== 'category') return;
      inlineDialog.savedCategories = Array.isArray(res && res.groups) ? res.groups : [];
      if (!inlineDialog.value && res && res.categoriesByPath) {
        const vals = filePaths.map((p) => res.categoriesByPath[p] || '');
        if (vals[0] && vals.every((v) => v === vals[0])) {
          inlineDialog.value = vals[0];
        }
      }
      inlineDialog.loading = false;
      render();
      window.requestAnimationFrame(() => {
        const inp = hostEl?.querySelector('#tfm-dlg-input');
        if (inp) {
          inp.focus();
          const len = inp.value.length;
          try { inp.setSelectionRange(len, len); } catch (_) {}
        }
      });
    } catch (_) {
      if (destroyed || !inlineDialog || inlineDialog.kind !== 'category') return;
      inlineDialog.loading = false;
      render();
    }
  }

  async function submitInlineDialog() {
    if (!inlineDialog) return;
    const inp = hostEl ? hostEl.querySelector('#tfm-dlg-input') : null;
    const val = String((inp && inp.value) || '').trim();
    const dlg = inlineDialog;

    if (dlg.kind === 'mkdir') {
      if (!val) {
        notify('Digite o nome da nova pasta.');
        return;
      }
      inlineDialog = null;
      busyMessage = 'Criando pasta...';
      render();
      try {
        await nativeBridge.fmCreateFolder(panes[activePaneId].path, val);
        notify(`Pasta "${val}" criada.`);
      } catch (err) {
        notify((err && err.message) || 'Erro ao criar pasta.');
      } finally {
        busyMessage = '';
        if (!destroyed) reloadBothPanes();
      }
      return;
    }

    if (dlg.kind === 'rename') {
      if (!val || val === dlg.originalName) {
        inlineDialog = null;
        render();
        return;
      }
      inlineDialog = null;
      busyMessage = 'Renomeando...';
      render();
      try {
        const res = await nativeBridge.fmRename(dlg.targetPath, val);
        if (res && res.toPath) {
          const prevCat = personalCatMap.get(dlg.targetPath);
          if (prevCat) {
            personalCatMap.set(res.toPath, prevCat);
            personalCatMap.delete(dlg.targetPath);
          }
          await notifyExplorerTransferForLibrary([{ fromPath: dlg.targetPath, toPath: res.toPath }], false);
          syncLibraryCatalogChanges({ silent: true }).catch(() => {});
        }
        notify(`Renomeado para "${val}".`);
      } catch (err) {
        notify((err && err.message) || 'Erro ao renomear item.');
      } finally {
        busyMessage = '';
        if (!destroyed) reloadBothPanes();
      }
      return;
    }

    if (dlg.kind === 'confirm-delete') {
      inlineDialog = null;
      executeDeleteConfirmed(Array.isArray(dlg.paths) ? dlg.paths : []);
      return;
    }

    if (dlg.kind === 'confirm-move') {
      inlineDialog = null;
      runTransfer('move', Array.isArray(dlg.paths) ? dlg.paths : [], dlg.destPath);
      return;
    }

    if (dlg.kind === 'category') {
      const targetPaths = Array.isArray(dlg.paths) ? dlg.paths : [];
      inlineDialog = null;
      busyMessage = 'Salvando categoria pessoal...';
      render();
      try {
        const res = await assignPersonalCategoryToPaths(targetPaths, val);
        const savedCat = String((res && res.categoryPath !== undefined ? res.categoryPath : val) || '').trim();
        for (const p of targetPaths) {
          if (savedCat) personalCatMap.set(p, savedCat);
          else personalCatMap.delete(p);
        }
        notify(
          savedCat
            ? `Categoria pessoal "${savedCat}" salva em ${targetPaths.length} arquivo(s). Seleção mantida para mover.`
            : `Categoria pessoal removida de ${targetPaths.length} arquivo(s). Seleção mantida.`
        );
      } catch (err) {
        notify((err && err.message) || 'Erro ao salvar categoria pessoal.');
      } finally {
        busyMessage = '';
        // Mantém os arquivos selecionados prontos para serem movidos
        if (!destroyed) render();
      }
    }
  }

  function handleActionBarClick(action) {
    const activePane = panes[activePaneId];
    const otherPane = panes[otherPaneId(activePaneId)];
    const selectedPaths = Array.from(activePane.selected);

    if (action !== 'delete') {
      clearDeleteArm();
    }

    if (action === 'select_all') {
      const visible = getFilteredEntries(activePane);
      if (activePane.selected.size > 0 && activePane.selected.size >= visible.length) {
        activePane.selected.clear();
      } else {
        activePane.selected.clear();
        for (const item of visible) {
          activePane.selected.add(item.path);
        }
      }
      render();
      return;
    }

    if (action === 'mkdir') {
      inlineDialog = { kind: 'mkdir', value: '' };
      render();
      window.requestAnimationFrame(() => {
        hostEl?.querySelector('#tfm-dlg-input')?.focus();
      });
      return;
    }

    if (action === 'set_category') {
      const filePaths = getSelectedFilePaths(activePane);
      if (!filePaths.length) {
        notify('Selecione pelo menos um arquivo (não pasta) para definir a categoria.');
        return;
      }
      openCategoryDialog(filePaths);
      return;
    }

    if (action === 'send_epub_pdf') {
      const epubPaths = getSelectedEpubPaths(activePane);
      if (!epubPaths.length) return;
      if (typeof onOpenToolWithFile === 'function') {
        onOpenToolWithFile({ toolId: 'epub_pdf', path: epubPaths[0], paths: epubPaths });
      }
      return;
    }

    if (action === 'copy_other') {
      if (!selectedPaths.length) return;
      runTransfer('copy', selectedPaths, otherPane.path);
      return;
    }

    if (action === 'move_other') {
      if (!selectedPaths.length) return;
      requestMoveWithConfirmation(selectedPaths, otherPane.path);
      return;
    }

    if (action === 'clip_copy') {
      if (!selectedPaths.length) return;
      clipboard = { mode: 'copy', paths: selectedPaths, fromPane: activePaneId };
      notify(selectedPaths.length === 1 ? '1 item copiado para a área de transferência.' : `${selectedPaths.length} itens copiados para a área de transferência.`);
      render();
      return;
    }

    if (action === 'clip_cut') {
      if (!selectedPaths.length) return;
      clipboard = { mode: 'cut', paths: selectedPaths, fromPane: activePaneId };
      notify(selectedPaths.length === 1 ? '1 item recortado. Escolha a pasta e toque em Colar.' : `${selectedPaths.length} itens recortados. Escolha a pasta e toque em Colar.`);
      render();
      return;
    }

    if (action === 'clip_paste') {
      if (!clipboard || !clipboard.paths.length) return;
      if (clipboard.mode === 'cut') {
        requestMoveWithConfirmation(clipboard.paths, activePane.path);
      } else {
        runTransfer('copy', clipboard.paths, activePane.path);
      }
      return;
    }

    if (action === 'rename') {
      if (selectedPaths.length !== 1) return;
      const targetPath = selectedPaths[0];
      const entry = activePane.entries.find((e) => e.path === targetPath);
      const curName = (entry && entry.name) || targetPath.split('/').pop() || '';
      inlineDialog = {
        kind: 'rename',
        targetPath,
        originalName: curName,
        value: curName
      };
      render();
      window.requestAnimationFrame(() => {
        const inp = hostEl?.querySelector('#tfm-dlg-input');
        if (inp) {
          inp.focus();
          inp.select();
        }
      });
      return;
    }

    if (action === 'props') {
      if (selectedPaths.length !== 1) return;
      openPropertiesDialog(selectedPaths[0]);
      return;
    }

    if (action === 'delete') {
      runDeleteSelected();
    }
  }

  function renderPaneBodyOnly(paneId) {
    if (!hostEl) return;
    const body = hostEl.querySelector(`[data-tfm-body="${paneId}"]`);
    if (body) {
      body.innerHTML = renderEntriesHtml(paneId, panes[paneId]);
      scheduleVisiblePreviews(paneId);
    }
  }

  function render() {
    if (!hostEl || destroyed) return;
    if (readerOverlay) {
      // Leitor de conferência aberto: não redesenhar por baixo dele;
      // aplica ao fechar, preservando pasta, seleção e rolagem.
      renderPendingWhileReading = true;
      return;
    }

    const leftBody = hostEl.querySelector('[data-tfm-body="left"]');
    const rightBody = hostEl.querySelector('[data-tfm-body="right"]');
    const savedLeftScroll = leftBody ? leftBody.scrollTop : 0;
    const savedRightScroll = rightBody ? rightBody.scrollTop : 0;

    const permBannerHtml = !hasStoragePermission
      ? `
        <div class="tfm-perm-banner">
          <span>Permissão de acesso a todos os arquivos necessária para abrir Download, Documentos e pastas do Android.</span>
          <button type="button" class="tfm-act-btn tfm-act-btn--primary" data-tfm-req-perm="1">Conceder acesso</button>
        </div>
      `
      : '';

    hostEl.innerHTML = `
      <div class="tfm-root">
        ${permBannerHtml}
        ${busyMessage ? `<div style="padding:5px 10px;background:var(--accent);color:#fff;font-size:12px;font-weight:700;text-align:center;">${escapeHtml(busyMessage)}</div>` : ''}
        <div class="tfm-pane-switch" role="tablist" aria-label="Painel do explorador">
          <button type="button" data-tfm-switch-pane="left" class="${activePaneId === 'left' ? 'is-active' : ''}">Origem · ${escapeHtml(panes.left.path.split('/').filter(Boolean).pop() || 'raiz')}</button>
          <button type="button" data-tfm-switch-pane="right" class="${activePaneId === 'right' ? 'is-active' : ''}">Destino · ${escapeHtml(panes.right.path.split('/').filter(Boolean).pop() || 'raiz')}</button>
        </div>
        <div class="tfm-panes-grid">
          ${renderPaneHtml('left')}
          ${renderPaneHtml('right')}
        </div>
        ${renderActionBarHtml()}
        ${renderInlineDialogHtml()}
      </div>
    `;

    const newLeftBody = hostEl.querySelector('[data-tfm-body="left"]');
    const newRightBody = hostEl.querySelector('[data-tfm-body="right"]');
    if (newLeftBody && savedLeftScroll > 0) newLeftBody.scrollTop = savedLeftScroll;
    if (newRightBody && savedRightScroll > 0) newRightBody.scrollTop = savedRightScroll;
  }

  function onHostClick(ev) {
    if (destroyed) return;

    const switchBtn = ev.target.closest('[data-tfm-switch-pane]');
    if (switchBtn) {
      ev.stopPropagation();
      activePaneId = switchBtn.getAttribute('data-tfm-switch-pane') || 'left';
      render();
      return;
    }

    if (ev.target.closest('[data-tfm-req-perm]')) {
      ev.stopPropagation();
      requestAndroidAccess();
      return;
    }

    const pickCatBtn = ev.target.closest('[data-tfm-pick-cat]');
    if (pickCatBtn && inlineDialog && inlineDialog.kind === 'category') {
      ev.stopPropagation();
      const chosen = pickCatBtn.getAttribute('data-tfm-pick-cat') || '';
      inlineDialog.value = chosen;
      const inp = hostEl?.querySelector('#tfm-dlg-input');
      if (inp) {
        inp.value = chosen;
        inp.focus();
        const len = inp.value.length;
        try { inp.setSelectionRange(len, len); } catch (_) {}
      }
      hostEl?.querySelectorAll('[data-tfm-pick-cat]').forEach((btn) => {
        btn.classList.toggle('is-selected', (btn.getAttribute('data-tfm-pick-cat') || '') === chosen);
      });
      return;
    }

    if (ev.target.closest('#tfm-dlg-clear-cat') && inlineDialog && inlineDialog.kind === 'category') {
      ev.stopPropagation();
      inlineDialog.value = '';
      const inp = hostEl?.querySelector('#tfm-dlg-input');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      hostEl?.querySelectorAll('[data-tfm-pick-cat]').forEach((btn) => btn.classList.remove('is-selected'));
      return;
    }

    const confirmBtn = ev.target.closest('#tfm-dlg-confirm');
    if (confirmBtn) {
      ev.stopPropagation();
      submitInlineDialog();
      return;
    }
    const closeDlgEl = ev.target.closest('[data-tfm-dlg-close]');
    if (closeDlgEl) {
      if (closeDlgEl.classList.contains('tfm-dialog-backdrop') && ev.target !== closeDlgEl) {
        return;
      }
      ev.stopPropagation();
      inlineDialog = null;
      render();
      return;
    }

    const actBtn = ev.target.closest('[data-tfm-act]');
    if (actBtn) {
      ev.stopPropagation();
      handleActionBarClick(actBtn.getAttribute('data-tfm-act') || '');
      return;
    }

    const upBtn = ev.target.closest('[data-tfm-up]');
    if (upBtn) {
      ev.stopPropagation();
      const pid = upBtn.getAttribute('data-tfm-up');
      if (panes[pid] && panes[pid].parentPath) {
        activePaneId = pid;
        loadPane(pid, panes[pid].parentPath, { fallbackToRoot: false });
      }
      return;
    }

    const navBtn = ev.target.closest('[data-tfm-nav-pane]');
    if (navBtn) {
      ev.stopPropagation();
      const pid = navBtn.getAttribute('data-tfm-nav-pane');
      const target = navBtn.getAttribute('data-tfm-nav-path') || '';
      if (panes[pid] && target) {
        activePaneId = pid;
        loadPane(pid, target, { fallbackToRoot: false });
      }
      return;
    }

    const reloadBtn = ev.target.closest('[data-tfm-reload]');
    if (reloadBtn) {
      ev.stopPropagation();
      const pid = reloadBtn.getAttribute('data-tfm-reload');
      if (panes[pid]) {
        activePaneId = pid;
        loadPane(pid, panes[pid].path, { fallbackToRoot: false });
      }
      return;
    }

    const sortDirBtn = ev.target.closest('[data-tfm-sortdir]');
    if (sortDirBtn) {
      ev.stopPropagation();
      const pid = sortDirBtn.getAttribute('data-tfm-sortdir');
      if (panes[pid]) {
        activePaneId = pid;
        panes[pid].sortDir = panes[pid].sortDir === 'asc' ? 'desc' : 'asc';
        loadPane(pid, panes[pid].path, { fallbackToRoot: false });
      }
      return;
    }

    const hiddenBtn = ev.target.closest('[data-tfm-hidden]');
    if (hiddenBtn) {
      ev.stopPropagation();
      const pid = hiddenBtn.getAttribute('data-tfm-hidden');
      if (panes[pid]) {
        activePaneId = pid;
        panes[pid].showHidden = !panes[pid].showHidden;
        loadPane(pid, panes[pid].path, { fallbackToRoot: false });
      }
      return;
    }

    const checkBtn = ev.target.closest('[data-tfm-check-pane]');
    if (checkBtn) {
      ev.stopPropagation();
      const pid = checkBtn.getAttribute('data-tfm-check-pane');
      const itemPath = checkBtn.getAttribute('data-tfm-check-path') || '';
      const pane = panes[pid];
      if (pane && itemPath) {
        activePaneId = pid;
        clearDeleteArm();
        if (pane.selected.has(itemPath)) pane.selected.delete(itemPath);
        else pane.selected.add(itemPath);
        render();
      }
      return;
    }

    const itemEl = ev.target.closest('[data-tfm-item-pane]');
    if (itemEl) {
      ev.stopPropagation();
      const pid = itemEl.getAttribute('data-tfm-item-pane');
      const itemPath = itemEl.getAttribute('data-tfm-item-path') || '';
      const pane = panes[pid];
      if (!pane || !itemPath) return;

      activePaneId = pid;
      const entry = pane.entries.find((e) => e.path === itemPath);
      if (!entry) return;

      if (entry.isDirectory) {
        loadPane(pid, entry.path, { fallbackToRoot: false });
        return;
      }

      if (entry.isPdf || entry.isEpub) {
        openReaderInExplorer(pid, entry);
        return;
      }

      clearDeleteArm();
      if (pane.selected.has(itemPath)) pane.selected.delete(itemPath);
      else pane.selected.add(itemPath);
      render();
      return;
    }

    const paneSec = ev.target.closest('[data-tfm-pane]');
    if (paneSec) {
      const pid = paneSec.getAttribute('data-tfm-pane');
      if (pid && pid !== activePaneId && panes[pid]) {
        activePaneId = pid;
        clearDeleteArm();
        render();
      }
    }
  }

  function onHostInput(ev) {
    if (destroyed) return;
    const filterEl = ev.target.closest('[data-tfm-filter]');
    if (filterEl) {
      const pid = filterEl.getAttribute('data-tfm-filter');
      if (panes[pid]) {
        panes[pid].filter = filterEl.value || '';
        renderPaneBodyOnly(pid);
      }
    }
  }

  function onHostChange(ev) {
    if (destroyed) return;
    const sortEl = ev.target.closest('[data-tfm-sort]');
    if (sortEl) {
      const pid = sortEl.getAttribute('data-tfm-sort');
      if (panes[pid]) {
        activePaneId = pid;
        panes[pid].sortBy = sortEl.value || 'name';
        loadPane(pid, panes[pid].path, { fallbackToRoot: false });
      }
    }
  }

  function onHostKeyDown(ev) {
    if (destroyed) return;
    if (ev.key === 'Enter' && ev.target && ev.target.id === 'tfm-dlg-input') {
      ev.preventDefault();
      submitInlineDialog();
    } else if (ev.key === 'Escape' && inlineDialog) {
      ev.preventDefault();
      inlineDialog = null;
      render();
    }
  }

  const onVisibilityChange = async () => {
    if (destroyed || document.visibilityState !== 'visible') return;
    if (!hasStoragePermission && nativeBridge.isNative()) {
      try {
        const perm = await nativeBridge.checkStoragePermission();
        if (destroyed) return;
        if (perm && perm.granted) {
          hasStoragePermission = true;
          loadStorageRoots();
          reloadBothPanes();
        }
      } catch (err) {
        // ignora
      }
    }
  };

  if (hostEl) {
    hostEl.addEventListener('click', onHostClick);
    hostEl.addEventListener('input', onHostInput);
    hostEl.addEventListener('change', onHostChange);
    hostEl.addEventListener('keydown', onHostKeyDown);
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  render();
  ensurePermissionAndBoot();

  return {
    getTopbarState() {
      return { viewLayout };
    },
    setViewLayout(nextLayout) {
      const normalized = normalizeViewLayout(nextLayout);
      if (normalized === viewLayout) return;
      viewLayout = normalized;
      saveExplorerState(panes, viewLayout);
      render();
      scheduleVisiblePreviews('left');
      scheduleVisiblePreviews('right');
      emitTopbarChange();
    },
    reload: reloadBothPanes,
    navigatePane(paneId, path) {
      if (panes[paneId]) {
        loadPane(paneId, path, { fallbackToRoot: false });
      }
    },
    getActivePanePath() {
      return panes[activePaneId] ? panes[activePaneId].path : DEFAULT_LEFT_PATH;
    },
    destroy() {
      destroyed = true;
      previewCache.clear();
      previewInFlight.clear();
      closeReaderOverlay();
      clearDeleteArm();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (hostEl) {
        hostEl.removeEventListener('click', onHostClick);
        hostEl.removeEventListener('input', onHostInput);
        hostEl.removeEventListener('change', onHostChange);
        hostEl.removeEventListener('keydown', onHostKeyDown);
        hostEl.innerHTML = '';
      }
    }
  };
}

// FIM tools-file-explorer.js
