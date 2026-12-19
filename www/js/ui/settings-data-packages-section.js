/**
 * Grupos "Pacotes instalados" e "Pacotes disponíveis" em
 * Configurações → Dados & Offline (opção A aprovada pelo Fabio em
 * 18/12/2026: agrupado recolhível, um grupo aberto por vez).
 *
 * Linha compacta por pacote (✓, título, tamanho, ⋮); descrição,
 * SHA-256, licença/crédito e estado só ao tocar no pacote. Ações
 * raras/perigosas (baixar de novo, remover) ficam no menu ⋮.
 * Pacote em módulo .ebapp não baixa pelo aplicativo: aviso honesto
 * com o nome do arquivo, sem botão que não faz nada (§4.20).
 */

import { EBAPP_SPECS } from '../formats/ebapp.js';
import {
  listDataPackages,
  listInstalledDataPackages,
  installDataPackage,
  removeDataPackage
} from '../formats/data-packages-service.js';
import { claimMenu, registerMenuCloser, markMenuPanelNested } from './menu-coordinator.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytesPt(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = n;
  let unit = 'B';
  for (const u of units) {
    if (value < 1024) break;
    value /= 1024;
    unit = u;
  }
  const text = value >= 100
    ? Math.round(value).toLocaleString('pt-BR')
    : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${text} ${unit}`;
}

export function createDataPackagesSection({ onToast, getOpenGroup, onToggleGroup } = {}) {
  let installed = null; // Map id -> status
  let busyId = '';
  let progress = null; // {phase, received, total}
  let abortController = null;
  let lastError = '';
  let rootEl = null;
  let detailId = '';
  let menuPanel = null;

  function closeMenu() {
    if (menuPanel) { menuPanel.remove(); menuPanel = null; }
  }
  registerMenuCloser('settings-data-packages', closeMenu, () => menuPanel);

  // Menu ⋮ do pacote: um por vez (coordenador), toque fora fecha,
  // aninhado na folha de Configurações (não fecha a folha).
  function openMenu(anchor, items) {
    const wasOpen = Boolean(menuPanel);
    closeMenu();
    if (wasOpen && anchor.dataset.dpkgMenuOpen === '1') {
      anchor.dataset.dpkgMenuOpen = '';
      return;
    }
    claimMenu('settings-data-packages', anchor);
    const panel = document.createElement('div');
    panel.className = 'data-menu-panel';
    panel.setAttribute('role', 'menu');
    panel.style.cssText = 'position:fixed;z-index:10000;min-width:220px;max-width:min(320px,90vw);'
      + 'background:var(--bg-app);border:1px solid var(--border);border-radius:12px;'
      + 'box-shadow:0 12px 32px rgba(0,0,0,.22);padding:6px;';
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      btn.style.cssText = 'display:block;width:100%;text-align:left;background:none;border:none;'
        + 'padding:11px 12px;border-radius:8px;font-size:14.5px;cursor:pointer;'
        + `color:${item.danger ? '#dc2626' : 'var(--text-main)'};`;
      btn.addEventListener('click', () => {
        closeMenu();
        anchor.dataset.dpkgMenuOpen = '';
        if (item.action) item.action();
      });
      panel.appendChild(btn);
    });
    document.body.appendChild(panel);
    markMenuPanelNested(panel, anchor);
    const rect = anchor.getBoundingClientRect();
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(rect.right - pw, window.innerWidth - pw - 8))}px`;
    panel.style.top = `${rect.bottom + ph + 8 > window.innerHeight
      ? Math.max(8, rect.top - ph - 6) : rect.bottom + 6}px`;
    menuPanel = panel;
    anchor.dataset.dpkgMenuOpen = '1';
  }

  async function refresh() {
    try {
      installed = await listInstalledDataPackages();
    } catch (err) {
      installed = new Map();
    }
    render();
  }

  function isInstalled(pkg) {
    const st = installed && installed.get(pkg.id);
    return Boolean(st && (st.installed || st.embedded));
  }

  function statusLine(pkg) {
    const st = installed && installed.get(pkg.id);
    if (busyId === pkg.id) {
      if (progress && progress.phase === 'download') {
        const pct = progress.total > 0
          ? ` ${Math.min(100, Math.round((progress.received / progress.total) * 100))}%`
          : '';
        return `Baixando… ${formatBytesPt(progress.received)}${progress.total ? ` de ${formatBytesPt(progress.total)}` : ''}${pct}`;
      }
      if (progress && progress.phase === 'extract') return 'Extraindo e organizando os registros…';
      if (progress && progress.phase === 'save') return 'Salvando no aparelho para uso offline…';
      return 'Preparando…';
    }
    if (st && st.embedded) return `Embutido no aplicativo • ${Number(st.recordCount || 0).toLocaleString('pt-BR')} registros`;
    if (st && st.installed) {
      const when = st.savedAt ? ` • baixado em ${new Date(st.savedAt).toLocaleDateString('pt-BR')}` : '';
      return `Instalado • ${Number(st.recordCount || 0).toLocaleString('pt-BR')} registros • ${formatBytesPt(st.sizeBytes)}${when}`;
    }
    return `Não instalado • download de ${formatBytesPt(pkg.sizeBytes || 0)}`;
  }

  // Pacote em módulo .ebapp não baixa pelo aplicativo (sem hospedagem
  // própria): o botão antigo não fazia nada. Aviso honesto com o caminho.
  function ebappNoteHtml(pkg, installedNow) {
    const spec = EBAPP_SPECS[pkg.ebappId] || {};
    const fileName = spec.fileName || `${pkg.ebappId}.ebapp`;
    if (installedNow) {
      return `<p class="row-sub" style="margin:0;">Módulo <strong>${escapeHtml(fileName)}</strong> instalado no tablet. Para atualizar, baixe o arquivo novo na conversa, mova para <strong>EstudoBiblico/Download</strong> e abra o aplicativo: ele substitui e registra sozinho.</p>`;
    }
    return `<p class="row-sub" style="margin:0 0 8px;">Este módulo não baixa pelo aplicativo. Baixe o arquivo <strong>${escapeHtml(fileName)}</strong> na conversa, mova para <strong>EstudoBiblico/Download</strong> e abra o aplicativo: ele procura só nessa pasta, organiza e registra sozinho.</p>
      <div class="browser-actions" style="margin:0;"><button type="button" class="secondary-btn" data-dpkg-verify="1">Já movi — verificar de novo</button></div>`;
  }

  function detailHtml(pkg) {
    const st = installed && installed.get(pkg.id);
    const installedNow = isInstalled(pkg);
    const isBusy = busyId === pkg.id;
    const pct = isBusy && progress && progress.total > 0
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : 0;
    // SHA sai da descrição (onde alguns pacotes o embutem) e ganha
    // linha própria rotulada, sem duplicar o hash na tela.
    const description = String(pkg.description || '')
      .replace(/\s*SHA-256(?: do arquivo)?:\s*[0-9a-f]{64}\.?/i, '')
      .trim();
    return `
      <div data-dpkg-detail="${escapeHtml(pkg.id)}" style="padding:2px 2px 12px 30px;">
        <p class="row-sub" style="margin:0 0 6px;">${escapeHtml(description)}</p>
        <p class="row-sub" style="margin:0 0 6px;">
          <strong>${escapeHtml(statusLine(pkg))}</strong>
          ${pkg.recordCount ? ` • ${Number(pkg.recordCount).toLocaleString('pt-BR')} registros na fonte` : ''}
        </p>
        ${pkg.sha256 ? `<p class="row-sub" style="margin:0 0 6px;word-break:break-all;">SHA-256: ${escapeHtml(pkg.sha256)}</p>` : ''}
        <p class="row-sub" style="margin:0 0 8px;">
          Licença: ${escapeHtml(pkg.license || 'ver fonte')}
          ${pkg.credit ? ` • Crédito: ${escapeHtml(pkg.credit)}` : ''}
          ${pkg.sourceUrl ? ` • <a href="${escapeHtml(pkg.sourceUrl)}" target="_blank" rel="noopener noreferrer">Fonte oficial</a>` : ''}
        </p>
        ${isBusy ? `<div style="height:8px;border-radius:999px;background:rgba(127,127,127,.25);overflow:hidden;margin-bottom:8px;">
          <div style="height:100%;width:${pct}%;background:var(--accent,#2563eb);transition:width .2s;"></div>
        </div>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="danger-btn" data-dpkg-cancel="${escapeHtml(pkg.id)}">Cancelar download</button>
        </div>` : ''}
        ${pkg.ebappId ? ebappNoteHtml(pkg, installedNow) : (!isBusy && !installedNow ? `
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="secondary-btn" data-dpkg-install="${escapeHtml(pkg.id)}" ${busyId ? 'disabled' : ''}>Baixar e instalar</button>
        </div>` : '')}
        ${st && st.embedded ? '<p class="row-sub" style="margin:0;">Já vem no aplicativo, sem download.</p>' : ''}
      </div>`;
  }

  function rowHtml(pkg) {
    const st = installed && installed.get(pkg.id);
    const installedNow = isInstalled(pkg);
    const size = installedNow && st && st.sizeBytes ? st.sizeBytes : pkg.sizeBytes;
    const open = detailId === pkg.id || busyId === pkg.id;
    return `
      <div data-data-package="${escapeHtml(pkg.id)}" style="border-top:1px solid var(--border);">
        <div style="display:flex;align-items:center;gap:8px;padding:11px 2px;">
          <span aria-hidden="true" style="width:22px;text-align:center;font-weight:800;color:${installedNow ? '#15803d' : 'var(--text-muted)'};">${installedNow ? '✓' : '○'}</span>
          <button type="button" data-dpkg-toggle="${escapeHtml(pkg.id)}" aria-expanded="${open}"
            style="flex:1;min-width:0;background:none;border:none;cursor:pointer;text-align:left;padding:0;">
            <span class="row-title" style="display:block;">${escapeHtml(pkg.title)}</span>
            ${busyId === pkg.id ? `<span class="row-sub" style="display:block;">${escapeHtml(statusLine(pkg))}</span>` : ''}
          </button>
          <span class="row-sub" style="white-space:nowrap;">${escapeHtml(formatBytesPt(size || 0))}</span>
          <button type="button" data-dpkg-menu="${escapeHtml(pkg.id)}" aria-label="Opções de ${escapeHtml(pkg.title)}"
            style="border:none;background:none;box-shadow:none;padding:6px 10px;font-size:18px;line-height:1;color:var(--text-muted);">&#8942;</button>
        </div>
        ${open ? detailHtml(pkg) : ''}
      </div>`;
  }

  function groupHtml(id, title, summary, bodyHtml) {
    const open = typeof getOpenGroup === 'function' && getOpenGroup() === id;
    return `
      <div style="border:1px solid var(--border);border-radius:14px;margin-bottom:10px;overflow:hidden;
        ${open ? 'background:var(--bg-soft);border-left:4px solid var(--accent);' : 'background:var(--bg-app);'}">
        <button type="button" data-dpkg-group="${id}" aria-expanded="${open}"
          style="display:flex;align-items:center;gap:10px;width:100%;background:none;border:none;cursor:pointer;
          padding:16px 16px;text-align:left;">
          <span style="flex:1;font-weight:800;letter-spacing:.02em;font-size:14.5px;
            color:${open ? 'var(--accent)' : 'var(--text-main)'};">${title}</span>
          <span class="row-sub" style="font-size:13.5px;">${escapeHtml(summary)}</span>
          <span style="color:var(--text-muted);font-size:15px;">${open ? '&#8743;' : '&#8744;'}</span>
        </button>
        ${open ? `<div style="padding:0 16px 8px;">${bodyHtml}</div>` : ''}
      </div>`;
  }

  function render() {
    if (!rootEl || !rootEl.isConnected) return;
    const packages = listDataPackages();
    const installedPkgs = packages.filter(isInstalled);
    const availablePkgs = packages.filter((p) => !isInstalled(p));
    const loading = installed === null;
    const installedSummary = loading
      ? 'verificando…'
      : `${installedPkgs.length.toLocaleString('pt-BR')} pacote(s)`;
    const availableSummary = loading
      ? 'verificando…'
      : availablePkgs.length === 1
        ? `1 · ${String(availablePkgs[0].title || '').split('(')[0].trim()} ${formatBytesPt(availablePkgs[0].sizeBytes || 0)}`
        : `${availablePkgs.length.toLocaleString('pt-BR')} pacote(s)`;
    const emptyHtml = (text) => `<p class="row-sub" style="padding:4px 0 10px;">${text}</p>`;
    rootEl.innerHTML = `
      ${lastError ? `<p class="row-sub" style="margin:0 0 10px;color:var(--danger,#b42318);">${escapeHtml(lastError)}</p>` : ''}
      ${groupHtml('pacotes-instalados', 'PACOTES INSTALADOS', installedSummary,
        loading ? emptyHtml('Verificando pacotes instalados…')
          : installedPkgs.length ? installedPkgs.map(rowHtml).join('')
            : emptyHtml('Nenhum pacote instalado.'))}
      ${groupHtml('pacotes-disponiveis', 'PACOTES DISPONÍVEIS', availableSummary,
        loading ? emptyHtml('Verificando pacotes disponíveis…')
          : availablePkgs.length ? availablePkgs.map(rowHtml).join('')
            : emptyHtml('Nenhum pacote disponível: todos instalados.'))}
    `;
    bind();
  }

  function menuItemsFor(pkg) {
    const st = installed && installed.get(pkg.id);
    const installedNow = isInstalled(pkg);
    const items = [{
      label: detailId === pkg.id ? 'Ocultar detalhes' : 'Ver detalhes',
      action: () => {
        detailId = detailId === pkg.id ? '' : pkg.id;
        render();
      }
    }];
    if (busyId === pkg.id) {
      items.push({
        label: 'Cancelar download', danger: true,
        action: () => { if (abortController) abortController.abort(); }
      });
    } else if (pkg.ebappId) {
      if (!installedNow) {
        items.push({ label: 'Já movi — verificar de novo', action: () => refresh() });
      }
    } else if (installedNow && !(st && st.embedded)) {
      items.push(
        { label: 'Baixar de novo (atualizar)', disabled: Boolean(busyId), action: () => startInstall(pkg.id) },
        { label: 'Remover do aparelho', danger: true, disabled: Boolean(busyId), action: () => startRemove(pkg) }
      );
    } else if (!installedNow) {
      items.push({ label: 'Baixar e instalar', disabled: Boolean(busyId), action: () => startInstall(pkg.id) });
    }
    return items;
  }

  function bind() {
    rootEl.querySelectorAll('[data-dpkg-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof onToggleGroup === 'function') onToggleGroup(btn.getAttribute('data-dpkg-group'));
      });
    });
    rootEl.querySelectorAll('[data-dpkg-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-dpkg-toggle');
        detailId = detailId === id ? '' : id;
        render();
      });
    });
    rootEl.querySelectorAll('[data-dpkg-menu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pkg = listDataPackages().find((p) => p.id === btn.getAttribute('data-dpkg-menu'));
        if (pkg) openMenu(btn, menuItemsFor(pkg));
      });
    });
    rootEl.querySelectorAll('[data-dpkg-install]').forEach((btn) => {
      btn.addEventListener('click', () => startInstall(btn.dataset.dpkgInstall));
    });
    rootEl.querySelectorAll('[data-dpkg-verify]').forEach((btn) => {
      btn.addEventListener('click', () => refresh());
    });
    rootEl.querySelectorAll('[data-dpkg-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (abortController) abortController.abort();
      });
    });
  }

  async function startInstall(id) {
    if (busyId) return;
    busyId = id;
    detailId = id;
    lastError = '';
    progress = { phase: 'download', received: 0, total: 0 };
    abortController = typeof AbortController === 'function' ? new AbortController() : null;
    render();
    try {
      await installDataPackage(id, {
        signal: abortController ? abortController.signal : undefined,
        onProgress: (p) => { progress = p; render(); }
      });
      if (typeof onToast === 'function') onToast('Pacote instalado. Já pode usar offline.');
    } catch (err) {
      const aborted = err && (err.name === 'AbortError' || /abort/i.test(String(err.message || '')));
      lastError = aborted
        ? 'Download cancelado. Nada foi instalado.'
        : ((err && err.message) || 'Falha ao baixar o pacote. Confira a internet e tente de novo.');
    } finally {
      busyId = '';
      progress = null;
      abortController = null;
      await refresh();
    }
  }

  async function startRemove(pkg) {
    if (busyId) return;
    if (!window.confirm(`Remover “${pkg.title}” do aparelho? Você pode baixar de novo depois.`)) return;
    busyId = pkg.id;
    render();
    try {
      await removeDataPackage(pkg.id);
      if (typeof onToast === 'function') onToast('Pacote removido do aparelho.');
    } catch (err) {
      lastError = (err && err.message) || 'Falha ao remover o pacote.';
    } finally {
      busyId = '';
      await refresh();
    }
  }

  return {
    mount(el) {
      rootEl = el;
      render();
      if (installed === null) refresh();
    },
    refresh
  };
}
