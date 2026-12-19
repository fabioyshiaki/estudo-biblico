/**
 * Seção "Pacotes de dados (Semântica, Categorização e Tópicos)" em
 * Configurações → Dados & Offline.
 *
 * Lista o catálogo de pacotes de dados (embutidos ou baixáveis), com tamanho,
 * licença/crédito, baixar (progresso + cancelar), remover e estado instalado.
 * Nada baixa sem toque. Depois de instalado, o uso é offline no
 * Estúdio Visual → Tópicos de Nave.
 */

import { EBAPP_SPECS } from '../formats/ebapp.js';
import {
  listDataPackages,
  listInstalledDataPackages,
  installDataPackage,
  removeDataPackage,
  formatBytes
} from '../formats/data-packages-service.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createDataPackagesSection({ onToast } = {}) {
  let installed = null; // Map id -> status
  let busyId = '';
  let progress = null; // {phase, received, total}
  let abortController = null;
  let lastError = '';
  let rootEl = null;

  async function refresh() {
    try {
      installed = await listInstalledDataPackages();
    } catch (err) {
      installed = new Map();
    }
    render();
  }

  function statusLine(pkg) {
    const st = installed && installed.get(pkg.id);
    if (busyId === pkg.id) {
      if (progress && progress.phase === 'download') {
        const pct = progress.total > 0
          ? ` ${Math.min(100, Math.round((progress.received / progress.total) * 100))}%`
          : '';
        return `Baixando… ${formatBytes(progress.received)}${progress.total ? ` de ${formatBytes(progress.total)}` : ''}${pct}`;
      }
      if (progress && progress.phase === 'extract') return 'Extraindo e organizando os registros…';
      if (progress && progress.phase === 'save') return 'Salvando no aparelho para uso offline…';
      return 'Preparando…';
    }
    if (st && st.embedded) return `Embutido no aplicativo • ${Number(st.recordCount || 0).toLocaleString('pt-BR')} registros`;
    if (st && st.installed) {
      const when = st.savedAt ? ` • baixado em ${new Date(st.savedAt).toLocaleDateString('pt-BR')}` : '';
      return `Instalado • ${Number(st.recordCount || 0).toLocaleString('pt-BR')} registros • ${formatBytes(st.sizeBytes)}${when}`;
    }
    return `Não instalado • download de ${formatBytes(pkg.sizeBytes || 0)}`;
  }

  function packageCardHtml(pkg) {
    const st = installed && installed.get(pkg.id);
    const isInstalled = Boolean(st && st.installed);
    const isBusy = busyId === pkg.id;
    const pct = isBusy && progress && progress.total > 0
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : 0;
    return `
      <div class="settings-card" style="margin-bottom:10px;" data-data-package="${escapeHtml(pkg.id)}">
        <div class="row-title">${escapeHtml(pkg.title)}</div>
        <p class="row-sub" style="margin:4px 0 6px;">${escapeHtml(pkg.description || '')}</p>
        <p class="row-sub" style="margin:0 0 6px;">
          <strong>${escapeHtml(statusLine(pkg))}</strong>
          ${pkg.recordCount ? ` • ${Number(pkg.recordCount).toLocaleString('pt-BR')} registros na fonte` : ''}
        </p>
        <p class="row-sub" style="margin:0 0 8px;">
          Licença: ${escapeHtml(pkg.license || 'ver fonte')}
          ${pkg.credit ? ` • Crédito: ${escapeHtml(pkg.credit)}` : ''}
          ${pkg.sourceUrl ? ` • <a href="${escapeHtml(pkg.sourceUrl)}" target="_blank" rel="noopener noreferrer">Fonte oficial</a>` : ''}
        </p>
        ${isBusy ? `<div style="height:8px;border-radius:999px;background:rgba(127,127,127,.25);overflow:hidden;margin-bottom:8px;">
          <div style="height:100%;width:${pct}%;background:var(--accent,#2563eb);transition:width .2s;"></div>
        </div>` : ''}
        ${pkg.ebappId ? ebappNoteHtml(pkg, isInstalled) : `<div class="browser-actions" style="margin:0;">
          ${isBusy
            ? `<button type="button" class="danger-btn" data-dpkg-cancel="${escapeHtml(pkg.id)}">Cancelar download</button>`
            : isInstalled && !st.embedded
              ? `<button type="button" class="secondary-btn" data-dpkg-install="${escapeHtml(pkg.id)}">Baixar de novo (atualizar)</button>
                 <button type="button" class="danger-btn" data-dpkg-remove="${escapeHtml(pkg.id)}">Remover do aparelho</button>`
              : isInstalled
                ? ''
                : `<button type="button" class="secondary-btn" data-dpkg-install="${escapeHtml(pkg.id)}" ${busyId ? 'disabled' : ''}>Baixar e instalar</button>`}
        </div>`}
      </div>`;
  }

  // Pacote em módulo .ebapp não baixa pelo aplicativo (sem hospedagem
  // própria): o botão antigo não fazia nada. Aviso honesto com o caminho.
  function ebappNoteHtml(pkg, isInstalled) {
    const spec = EBAPP_SPECS[pkg.ebappId] || {};
    const fileName = spec.fileName || `${pkg.ebappId}.ebapp`;
    if (isInstalled) {
      return `<p class="row-sub" style="margin:0;">Módulo <strong>${escapeHtml(fileName)}</strong> instalado no tablet. Para atualizar, baixe o arquivo novo na conversa, mova para <strong>EstudoBiblico/Download</strong> e abra o aplicativo: ele substitui e registra sozinho.</p>`;
    }
    return `<p class="row-sub" style="margin:0 0 8px;">Este módulo não baixa pelo aplicativo. Baixe o arquivo <strong>${escapeHtml(fileName)}</strong> na conversa, mova para <strong>EstudoBiblico/Download</strong> e abra o aplicativo: ele procura só nessa pasta, organiza e registra sozinho.</p>
      <div class="browser-actions" style="margin:0;"><button type="button" class="secondary-btn" data-dpkg-verify="1">Já movi — verificar de novo</button></div>`;
  }

  function render() {
    if (!rootEl || !rootEl.isConnected) return;
    const packages = listDataPackages();
    rootEl.innerHTML = `
      <div class="settings-card" style="margin-bottom:10px;">
        <div class="row-title">Pacotes de dados — Semântica, Categorização e Tópicos</div>
        <p class="row-sub" style="margin:4px 0 0;">
          Bancos de dados usados offline no Estúdio Visual, aba
          <strong>Tópicos de Nave</strong>. O Índice Tópico de Nave traduzido já vem
          embutido no aplicativo, sem download. Cada pacote mostra tamanho, licença
          e crédito da fonte.
        </p>
        ${lastError ? `<p class="row-sub" style="margin:8px 0 0;color:var(--danger,#b42318);">${escapeHtml(lastError)}</p>` : ''}
      </div>
      ${packages.map(packageCardHtml).join('')}
    `;
    bind();
  }

  function bind() {
    rootEl.querySelectorAll('[data-dpkg-install]').forEach((btn) => {
      btn.addEventListener('click', () => startInstall(btn.dataset.dpkgInstall));
    });
    rootEl.querySelectorAll('[data-dpkg-remove]').forEach((btn) => {
      btn.addEventListener('click', () => startRemove(btn.dataset.dpkgRemove));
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
    lastError = '';
    progress = { phase: 'download', received: 0, total: 0 };
    abortController = typeof AbortController === 'function' ? new AbortController() : null;
    render();
    try {
      await installDataPackage(id, {
        signal: abortController ? abortController.signal : undefined,
        onProgress: (p) => { progress = p; render(); }
      });
      if (typeof onToast === 'function') onToast('Pacote instalado. Já pode usar offline em Tópicos de Nave.');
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

  async function startRemove(id) {
    if (busyId) return;
    if (!window.confirm('Remover este pacote do aparelho? Você pode baixar de novo depois.')) return;
    busyId = id;
    render();
    try {
      await removeDataPackage(id);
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
      refresh();
    },
    refresh
  };
}
