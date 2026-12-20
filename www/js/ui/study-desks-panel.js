/**
 * Mesas de Estudo (Fase 3, lote F3-10, 19/12/2026): folha limpa
 * para salvar a sessão atual com nome, ver a prévia do que será
 * guardado e trocar de projeto em 1 toque (abrir, atualizar com o
 * estado atual, renomear, excluir com confirmação mostrando o
 * nome). Abre pelo menu ⋮ (seção Tela) e pelo Gerenciador de Abas.
 * Captura/restauração moram em app-tabs-bridge.js; as mesas, em
 * study-desks-store.js (backup consolidado incluído).
 */
import {
  listStudyDesks, createStudyDesk, updateStudyDeskSnapshot,
  renameStudyDesk, deleteStudyDesk, summarizeDeskSnapshot
} from '../formats/study-desks-store.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc
} from './evidence-ui.js';
import { registerMenuCloser, claimMenu } from './menu-coordinator.js';

let panelEl = null;

export function closeStudyDesksPanel() {
  if (panelEl) {
    panelEl.remove();
    panelEl = null;
  }
}
registerMenuCloser('study-desks', closeStudyDesksPanel, () => panelEl);

export async function openStudyDesksPanel({ onToast = () => {} } = {}) {
  ensureEvidenceUiStyles();
  closeStudyDesksPanel();
  claimMenu('study-desks');
  const bridge = await import('../core/app-tabs-bridge.js');
  let desks = listStudyDesks();
  let confirmDeleteId = '';
  let renamingId = '';
  let errorMessage = '';

  panelEl = document.createElement('div');
  panelEl.className = 'desks-overlay';
  panelEl.setAttribute('data-bref-skip', '1');
  document.body.appendChild(panelEl);
  panelEl.addEventListener('click', (ev) => {
    if (ev.target === panelEl) closeStudyDesksPanel();
  });
  const onKey = (ev) => {
    if (ev.key === 'Escape') {
      closeStudyDesksPanel();
      window.removeEventListener('keydown', onKey);
    }
  };
  window.addEventListener('keydown', onKey);

  function render() {
    if (!panelEl) return;
    const current = bridge.captureStudyDeskSnapshot();
    const preview = summarizeDeskSnapshot(current);
    panelEl.innerHTML = `
    <style>
      .desks-overlay{position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.42);
        display:flex;align-items:flex-end;justify-content:center;}
      .desks-sheet{background:var(--bg-surface,#fff);color:var(--text-main,#17202b);
        width:min(860px,100%);max-height:min(92dvh,var(--eb-panel-h,92dvh));
        overflow-y:auto;border-radius:18px 18px 0 0;padding:16px 18px 22px;
        box-shadow:0 -12px 40px rgba(0,0,0,.28);box-sizing:border-box;font-size:14px;}
      .desks-head{display:flex;align-items:center;justify-content:space-between;gap:10px;}
      .desks-head h3{margin:0;font-size:18px;}
      .desks-card{border:1px solid var(--border,#d3dde8);border-left:4px solid var(--accent,#1457d9);
        border-radius:10px;padding:12px;background:var(--bg-app,var(--bg-surface,#fff));margin-top:10px;}
      .desks-kind{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;
        color:var(--text-muted,#5b6672);}
      .desks-name{font-size:16px;font-weight:700;margin:2px 0 4px;}
      .desks-lines{margin:0;padding-left:18px;color:var(--text-muted,#5b6672);font-size:13px;line-height:1.5;}
      .desks-sheet :focus-visible{outline:2.5px solid var(--focus-ring,var(--accent,#1457d9));outline-offset:2px;}
    </style>
    <div class="desks-sheet" role="dialog" aria-modal="true" aria-label="Mesas de Estudo">
      <div class="desks-head">
        <h3>Mesas de Estudo</h3>
        <button type="button" class="ev-chip" id="desks-close">Fechar</button>
      </div>
      <p class="ev-muted" style="margin:6px 0 10px;">Salve o conjunto aberto agora e
        troque de projeto em 1 toque. Abrir uma mesa não fecha tarefas em segundo plano.</p>
      ${errorMessage ? `<p class="ev-muted" role="alert" style="margin:8px 0;">${esc(errorMessage)}</p>` : ''}
      <div class="ev-row" style="align-items:center;">
        <input class="ev-input" id="desks-new-name" type="text"
          placeholder="Nome da mesa (ex.: Sermão de domingo Rm 8)"
          aria-label="Nome da nova mesa" style="flex:1;min-width:200px;">
        <button type="button" class="ev-btn" id="desks-save-current">+ Salvar mesa atual</button>
      </div>
      <p class="desks-kind" style="margin:12px 0 4px;">O que será guardado agora</p>
      <ul class="desks-lines">${preview.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <p class="desks-kind" style="margin:16px 0 0;">Mesas salvas (${desks.length})</p>
      ${desks.length ? desks.map((desk) => `
        <article class="desks-card">
          <span class="desks-kind">Mesa salva · ${new Date(desk.updatedAt).toLocaleDateString('pt-BR')}</span>
          ${renamingId === desk.id ? `
            <div class="ev-row" style="margin-top:6px;align-items:center;">
              <input class="ev-input" data-desks-rename-input="${esc(desk.id)}" type="text"
                value="${esc(desk.name)}" aria-label="Novo nome da mesa" style="flex:1;min-width:180px;">
              <button type="button" class="ev-chip is-active" data-desks-rename-save="${esc(desk.id)}">Salvar nome</button>
              <button type="button" class="ev-chip" data-desks-rename-cancel>Cancelar</button>
            </div>` : `<p class="desks-name">${esc(desk.name)}</p>`}
          <ul class="desks-lines">${summarizeDeskSnapshot(desk.snapshot)
            .map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
          <div class="ev-row" style="margin-top:10px;">
            <button type="button" class="ev-btn" data-desks-open="${esc(desk.id)}">Abrir esta mesa</button>
            <button type="button" class="ev-chip" data-desks-update="${esc(desk.id)}">Atualizar com estado atual</button>
            <button type="button" class="ev-chip" data-desks-rename="${esc(desk.id)}">Renomear</button>
            ${confirmDeleteId === desk.id
              ? `<button type="button" class="ev-chip is-active" data-desks-delete-confirm="${esc(desk.id)}">Excluir "${esc(desk.name)}"?</button>`
              : `<button type="button" class="ev-chip" data-desks-delete="${esc(desk.id)}">Excluir</button>`}
          </div>
        </article>`).join('')
        : '<p class="ev-muted" style="margin-top:8px;">Nenhuma mesa salva ainda.</p>'}
      ${desks.length ? '<p class="ev-muted" style="text-align:center;margin-top:14px;">Fim da lista</p>' : ''}
    </div>`;
    bind();
  }

  function refresh() {
    desks = listStudyDesks();
    render();
  }

  function bind() {
    const q = (sel) => panelEl.querySelector(sel);
    const qa = (sel) => panelEl.querySelectorAll(sel);
    q('#desks-close')?.addEventListener('click', closeStudyDesksPanel);
    q('#desks-save-current')?.addEventListener('click', () => {
      const name = (q('#desks-new-name')?.value || '').trim();
      try {
        const desk = createStudyDesk(name, bridge.captureStudyDeskSnapshot());
        errorMessage = '';
        onToast(`Mesa "${desk.name}" salva.`);
        refresh();
      } catch (err) {
        errorMessage = err && err.message ? err.message : 'Não foi possível salvar a mesa.';
        render();
      }
    });
    qa('[data-desks-open]').forEach((btn) => btn.addEventListener('click', () => {
      const desk = desks.find((d) => d.id === btn.getAttribute('data-desks-open'));
      if (!desk) return;
      closeStudyDesksPanel();
      bridge.restoreStudyDeskSnapshot(desk.snapshot);
      onToast(`Mesa "${desk.name}" aberta.`);
    }));
    qa('[data-desks-update]').forEach((btn) => btn.addEventListener('click', () => {
      try {
        const desk = updateStudyDeskSnapshot(
          btn.getAttribute('data-desks-update'), bridge.captureStudyDeskSnapshot());
        errorMessage = '';
        onToast(`Mesa "${desk.name}" atualizada com o estado atual.`);
        refresh();
      } catch (err) {
        errorMessage = err && err.message ? err.message : 'Não foi possível atualizar a mesa.';
        render();
      }
    }));
    qa('[data-desks-rename]').forEach((btn) => btn.addEventListener('click', () => {
      renamingId = btn.getAttribute('data-desks-rename');
      confirmDeleteId = '';
      render();
      panelEl.querySelector('[data-desks-rename-input]')?.focus();
    }));
    qa('[data-desks-rename-cancel]').forEach((btn) => btn.addEventListener('click', () => {
      renamingId = '';
      render();
    }));
    qa('[data-desks-rename-save]').forEach((btn) => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-desks-rename-save');
      const input = panelEl.querySelector(`[data-desks-rename-input="${id}"]`);
      try {
        renameStudyDesk(id, input ? input.value : '');
        renamingId = '';
        errorMessage = '';
        refresh();
      } catch (err) {
        errorMessage = err && err.message ? err.message : 'Não foi possível renomear a mesa.';
        render();
      }
    }));
    qa('[data-desks-delete]').forEach((btn) => btn.addEventListener('click', () => {
      confirmDeleteId = btn.getAttribute('data-desks-delete');
      renamingId = '';
      render();
    }));
    qa('[data-desks-delete-confirm]').forEach((btn) => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-desks-delete-confirm');
      const desk = desks.find((d) => d.id === id);
      try {
        deleteStudyDesk(id);
        confirmDeleteId = '';
        errorMessage = '';
        onToast(desk ? `Mesa "${desk.name}" excluída.` : 'Mesa excluída.');
        refresh();
      } catch (err) {
        errorMessage = err && err.message ? err.message : 'Não foi possível excluir a mesa.';
        render();
      }
    }));
  }

  render();
}
