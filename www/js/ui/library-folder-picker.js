/**
 * Seletor de pasta de destino (somente pastas) reutilizável da Biblioteca.
 * Segue o padrão dos seletores das Ferramentas (contrato 4.5 do AGENTS.md):
 * - Fecha pelo fundo escuro somente com clique exato no backdrop
 *   (`ev.target.id === 'lib-folder-picker-backdrop'`), sem atributo de
 *   fechamento no elemento pai do cartão.
 * - Atalhos de pasta refletem visualmente o estado ativo (`.is-active`)
 *   correspondente à pasta aberta, incluindo cartão SD quando presente.
 * Navega pelo armazenamento real via ponte nativa (`fmListDirectory`).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

const INTERNAL_ROOT = '/storage/emulated/0';

const BASE_SHORTCUTS = Object.freeze([
  { label: 'Download', path: `${INTERNAL_ROOT}/Download` },
  { label: 'Documentos', path: `${INTERNAL_ROOT}/Documents` },
  { label: 'Inbox', path: `${INTERNAL_ROOT}/EstudoBiblico/Download` },
  { label: 'Biblioteca', path: `${INTERNAL_ROOT}/EstudoBiblico/Modulos/Biblioteca` },
  { label: 'Módulos', path: `${INTERNAL_ROOT}/EstudoBiblico/Modulos` },
  { label: 'Exportações', path: `${INTERNAL_ROOT}/EstudoBiblico/Exportacoes` },
  { label: 'Interno', path: INTERNAL_ROOT }
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function normalizeFolderPath(p) {
  const s = String(p || '').trim().replace(/\\+/g, '/');
  if (!s) return '';
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function ensurePickerStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('lib-folder-picker-styles')) return;
  const style = document.createElement('style');
  style.id = 'lib-folder-picker-styles';
  style.textContent = `
    .lib-folder-picker-backdrop {
      position: fixed; inset: 0; z-index: 1580;
      background: rgba(12, 16, 22, 0.56);
      display: flex; align-items: center; justify-content: center;
      padding: 14px;
    }
    .lib-folder-picker-card {
      width: min(560px, 100%); max-height: 86vh;
      border-radius: 14px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.38);
    }
    .lib-folder-picker-head {
      padding: 12px 14px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex; flex-direction: column; gap: 8px;
    }
    .lib-folder-picker-list {
      flex: 1 1 auto; overflow-y: auto; padding: 8px;
      display: flex; flex-direction: column; gap: 5px;
    }
    .lib-folder-picker-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 10px; border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit; font-size: 12.6px; font-weight: 700;
      text-align: left; cursor: pointer;
    }
    .lib-folder-picker-foot {
      padding: 10px 14px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex; flex-direction: column; gap: 8px;
    }
    .lib-folder-picker-muted { font-size: 12px; color: var(--text-muted, #5b6470); }
  `;
  document.head.appendChild(style);
}

/**
 * Abre o seletor de pasta. Resolve com o caminho absoluto escolhido,
 * ou `null` se o usuário fechar sem escolher.
 */
export function pickLibraryFolder({
  title = 'Escolher pasta de destino',
  initialPath = '',
  confirmLabel = 'Usar esta pasta'
} = {}) {
  ensurePickerStyles();

  return new Promise((resolve) => {
    let currentPath = normalizeFolderPath(initialPath) || INTERNAL_ROOT;
    let parentPath = '';
    let entries = [];
    let canWrite = true;
    let warning = '';
    let loading = false;
    let loadSeq = 0;
    let shortcuts = BASE_SHORTCUTS.slice();
    let closed = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'lib-folder-picker-backdrop';
    backdrop.id = 'lib-folder-picker-backdrop';
    // Acima do Organizador da Biblioteca (.lib-ai-backdrop, z-index 1530);
    // inline para vencer folha de estilos antiga já presente na página.
    backdrop.style.zIndex = '1580';
    document.body.appendChild(backdrop);

    function close(result) {
      if (closed) return;
      closed = true;
      window.removeEventListener('keydown', onPickerKeyDown, true);
      backdrop.remove();
      resolve(result);
    }

    function onPickerKeyDown(ev) {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      close(null);
    }
    window.addEventListener('keydown', onPickerKeyDown, true);

    function render() {
      if (closed) return;
      const curNorm = normalizeFolderPath(currentPath).toLowerCase();
      backdrop.innerHTML = `
        <div class="lib-folder-picker-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
          <div class="lib-folder-picker-head">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong>${escapeHtml(title)}</strong>
              <button type="button" class="lib-btn lib-btn--sm" data-lib-folder-close="1">Fechar</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${shortcuts.map((sc) => {
                const isAct = normalizeFolderPath(sc.path).toLowerCase() === curNorm;
                return `<button type="button" class="lib-chip${isAct ? ' is-active' : ''}" data-lib-folder-nav="${escapeHtml(sc.path)}" aria-pressed="${isAct ? 'true' : 'false'}">${escapeHtml(sc.label)}</button>`;
              }).join('')}
            </div>
            <div class="lib-folder-picker-muted" style="word-break:break-all;">${escapeHtml(currentPath)}</div>
            ${warning ? `<div class="lib-folder-picker-muted">${escapeHtml(warning)}</div>` : ''}
          </div>
          <div class="lib-folder-picker-list">
            ${parentPath ? `
              <button type="button" class="lib-folder-picker-item" data-lib-folder-nav="${escapeHtml(parentPath)}">
                <span>&uarr; Voltar pasta anterior</span>
                <span class="lib-folder-picker-muted">Pasta</span>
              </button>
            ` : ''}
            ${loading ? '<div class="lib-folder-picker-muted" style="padding:14px;text-align:center;">Carregando pasta...</div>' : ''}
            ${!loading && !entries.length ? '<div class="lib-folder-picker-muted" style="padding:14px;text-align:center;">Nenhuma subpasta aqui. Você pode usar esta pasta ou criar uma nova abaixo.</div>' : ''}
            ${!loading ? entries.map((e) => `
              <button type="button" class="lib-folder-picker-item" data-lib-folder-nav="${escapeHtml(e.path)}">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(e.name)}</span>
                <span class="lib-folder-picker-muted">${e.canWrite === false ? 'Somente leitura' : 'Pasta'}</span>
              </button>
            `).join('') : ''}
          </div>
          <div class="lib-folder-picker-foot">
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <input type="text" class="lib-search-input" id="lib-folder-new-name" placeholder="Nome da nova pasta (opcional)" style="flex:1 1 180px;" autocomplete="off" />
              <button type="button" class="lib-btn lib-btn--sm" id="lib-folder-create" ${loading || !canWrite ? 'disabled' : ''}>Criar pasta aqui</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:space-between;align-items:center;">
              <span class="lib-folder-picker-muted">${canWrite ? 'Esta pasta aceita gravação.' : 'Esta pasta é somente leitura — escolha outra.'}</span>
              <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-folder-confirm" ${loading || !canWrite ? 'disabled' : ''}>${escapeHtml(confirmLabel)}</button>
            </div>
          </div>
        </div>
      `;

      backdrop.querySelector('#lib-folder-confirm')?.addEventListener('click', () => {
        close(normalizeFolderPath(currentPath));
      });

      backdrop.querySelector('#lib-folder-create')?.addEventListener('click', async () => {
        const input = backdrop.querySelector('#lib-folder-new-name');
        const name = String((input && input.value) || '').trim();
        if (!name) {
          warning = 'Digite o nome da nova pasta para criar.';
          render();
          return;
        }
        try {
          const res = await nativeBridge.fmCreateFolder(currentPath, name);
          const createdPath = normalizeFolderPath((res && (res.path || res.currentPath)) || `${currentPath}/${name}`);
          await loadFolder(createdPath);
        } catch (err) {
          warning = sanitizeUserMessage(err, {
            fallback: 'Não foi possível criar a pasta aqui. Escolha outra pasta ou verifique a permissão e tente de novo.'
          });
          render();
        }
      });
    }

    async function loadFolder(targetPath) {
      const seq = ++loadSeq;
      const reqPath = normalizeFolderPath(targetPath) || INTERNAL_ROOT;
      currentPath = reqPath;
      loading = true;
      warning = '';
      render();
      try {
        const res = await nativeBridge.fmListDirectory({
          path: reqPath,
          showHidden: false,
          sortBy: 'name',
          sortDir: 'asc'
        });
        if (closed || seq !== loadSeq) return;
        currentPath = normalizeFolderPath((res && res.currentPath) || reqPath);
        parentPath = (res && res.parentPath) || '';
        canWrite = !res || res.canWrite !== false;
        warning = sanitizeUserMessage(res && res.warning, {
          fallback: 'Não foi possível abrir esta pasta por completo. Escolha outra pasta e tente de novo.',
          emptyFallback: ''
        });
        const raw = Array.isArray(res && res.entries) ? res.entries : [];
        entries = raw.filter((e) => e && e.isDirectory);
      } catch (err) {
        if (closed || seq !== loadSeq) return;
        if (reqPath !== INTERNAL_ROOT) {
          await loadFolder(INTERNAL_ROOT);
          return;
        }
        entries = [];
        canWrite = false;
        warning = sanitizeUserMessage(err, {
          fallback: 'Não foi possível abrir esta pasta. Escolha outra pasta e tente de novo.'
        });
      } finally {
        if (!closed && seq === loadSeq) {
          loading = false;
          render();
        }
      }
    }

    backdrop.addEventListener('click', (ev) => {
      // Contrato 4.5: fecha pelo fundo somente com clique exato no backdrop.
      if (ev.target && ev.target.id === 'lib-folder-picker-backdrop') {
        close(null);
        return;
      }
      if (ev.target.closest('[data-lib-folder-close]')) {
        close(null);
        return;
      }
      const nav = ev.target.closest('[data-lib-folder-nav]');
      if (nav) {
        const target = nav.getAttribute('data-lib-folder-nav') || '';
        if (target) loadFolder(target);
      }
    });

    // Atalhos do cartão SD (quando houver), como no Explorador de Arquivos.
    nativeBridge.getStorageRoots()
      .then((res) => {
        if (closed) return;
        const roots = (Array.isArray(res && res.roots) ? res.roots : [])
          .filter((r) => r && r.path && r.isRemovable);
        if (roots.length) {
          shortcuts = [
            ...BASE_SHORTCUTS,
            ...roots.map((r, i) => ({
              label: r.name || `Cartão SD ${i + 1}`,
              path: normalizeFolderPath(r.path)
            }))
          ];
          render();
        }
      })
      .catch(() => {});

    render();
    loadFolder(currentPath);
  });
}

// FIM library-folder-picker.js
