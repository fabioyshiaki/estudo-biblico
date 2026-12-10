/**
 * Diálogos do Notebook da área IA (v2.2):
 * - Novo Caderno, Gerenciar/Exportar (.md/.json)/Importar (.json), Ponte Externa Gemini Notebook
 * - Visualizador de Fonte (com destaque de página citada quando aberto por [Fonte N, pág. X])
 * - Nova Nota Manual e Importadores (Texto/.txt/.md, Bíblia, Comentários, Dicionários)
 * - Importador da Biblioteca v2.2 com:
 *   • Seleção múltipla de livros (mantém seleção entre buscas diferentes)
 *   • Campo de orientação ("Explique o que você deseja antes de enviar") salvo como fonte ativa no caderno
 *   • Modo Trecho rápido (1 ou vários livros) e Modo Livro Inteiro (fila sequencial em 2º plano com checkpoint)
 */

import {
  createNotebook,
  updateNotebook,
  deleteNotebook,
  addSourceToNotebook,
  addNotebookNote,
  exportNotebookToMarkdown,
  exportNotebookToJson,
  importNotebookFromJson
} from '../ai/gemini-notebook-store.js';
import {
  EXTERNAL_GEMINI_NOTEBOOK_URL,
  getCurrentReaderReferenceLabel,
  buildBibleSourceFromRef,
  buildCommentarySourceFromRef,
  buildDictionarySourceFromTerm,
  searchLibraryBooksForNotebook,
  inspectLibraryBookStructure,
  buildLibraryBookSource,
  buildClipboardBundleForExternalNotebook
} from '../ai/gemini-notebook-engine.js';
import { processFullBookForNotebookAndLibrary } from '../ai/gemini-notebook-book-pipeline.js';
import {
  buildBookJobId,
  getBookJob,
  summarizeBookJob
} from '../ai/gemini-notebook-job-store.js';
import { isLibraryReaderAvailable } from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugifyName(raw, fallback = 'caderno') {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return s || fallback;
}

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}

function formatCheckpointProgress(cp) {
  if (!cp) return '';
  if (cp.extractionDone && cp.totalParts > 0) {
    return `${cp.completedCount} de ${cp.totalParts} parte(s) salvas (extração/OCR já concluída)`;
  }
  if (cp.extractionDone) {
    return `Extração/OCR concluída (${cp.unitsCount} unidade(s) salvas)`;
  }
  return 'Interrompida durante a preparação inicial';
}

export function createNotebookDialogs({
  dialogHostEl,
  getActiveNotebook,
  isDestroyed,
  onSetSubTab,
  onRefreshActiveNotebook,
  onReloadAllNotebooks,
  onCopyText,
  onNotify
}) {
  function closeDialog() {
    if (dialogHostEl) dialogHostEl.innerHTML = '';
  }

  function openNewNotebookDialog() {
    if (!dialogHostEl) return;
    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:460px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Novo Caderno de Estudo</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <form class="nb-dialog-body" id="nb-new-form">
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-new-title">Título do caderno</label>
              <input type="text" class="nb-input" id="nb-new-title" placeholder="Ex.: Estudo de Romanos 8" required />
            </div>
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-new-desc">Descrição opcional</label>
              <input type="text" class="nb-input" id="nb-new-desc" placeholder="Tema, objetivo ou sermão..." />
            </div>
            <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:4px;">
              <button type="button" class="nb-btn" id="nb-new-cancel">Cancelar</button>
              <button type="submit" class="nb-btn nb-btn--primary">Criar Caderno</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const titleInp = dialogHostEl.querySelector('#nb-new-title');
    titleInp?.focus();
    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-new-cancel')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-new-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (titleInp?.value || '').trim();
      const description = (dialogHostEl.querySelector('#nb-new-desc')?.value || '').trim();
      if (!title) return;
      const created = await createNotebook({ title, description });
      closeDialog();
      onSetSubTab('sources');
      onNotify(`Caderno "${created.title}" criado.`);
      await onRefreshActiveNotebook(created);
    });
  }

  function openManageNotebookDialog() {
    const nb = getActiveNotebook();
    if (!dialogHostEl || !nb) return;

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:500px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Gerenciar Caderno</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <div class="nb-dialog-body">
            <form id="nb-edit-form" style="display:flex;flex-direction:column;gap:9px;">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-ed-title">Nome do caderno</label>
                <input type="text" class="nb-input" id="nb-ed-title" value="${escapeHtml(nb.title)}" required />
              </div>
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-ed-desc">Descrição</label>
                <input type="text" class="nb-input" id="nb-ed-desc" value="${escapeHtml(nb.description || '')}" />
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="submit" class="nb-btn nb-btn--primary nb-btn--sm">Salvar alterações</button>
              </div>
            </form>

            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
              <span class="nb-field-lbl">Exportar e Backup do Caderno</span>
              <div class="nb-add-bar">
                <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-exp-md">Exportar Markdown (.md)</button>
                <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-exp-json">Backup Completo (.json)</button>
                <button type="button" class="nb-btn nb-btn--sm" id="nb-imp-json-btn">Importar .json</button>
                <input type="file" id="nb-imp-json-file" accept=".json,application/json" style="display:none;" />
              </div>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span class="nb-muted">Exclui apenas este caderno local (seus módulos e livros nunca são apagados).</span>
              <button type="button" class="nb-btn nb-btn--danger nb-btn--sm" id="nb-del-book">Excluir caderno</button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);

    dialogHostEl.querySelector('#nb-edit-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (dialogHostEl.querySelector('#nb-ed-title')?.value || '').trim();
      const description = (dialogHostEl.querySelector('#nb-ed-desc')?.value || '').trim();
      if (!title) return;
      const updated = await updateNotebook(nb.id, { title, description });
      closeDialog();
      onNotify('Caderno atualizado.');
      await onRefreshActiveNotebook(updated);
    });

    dialogHostEl.querySelector('#nb-exp-md')?.addEventListener('click', async () => {
      const md = exportNotebookToMarkdown(nb);
      const copied = await onCopyText(md);
      downloadTextFile(`${slugifyName(nb.title)}.md`, md, 'text/markdown;charset=utf-8');
      onNotify(copied ? 'Caderno exportado em .md e copiado.' : 'Caderno exportado em .md.');
    });

    dialogHostEl.querySelector('#nb-exp-json')?.addEventListener('click', () => {
      const json = exportNotebookToJson(nb);
      downloadTextFile(`${slugifyName(nb.title)}-backup.json`, json, 'application/json;charset=utf-8');
      onNotify('Backup .json do caderno baixado.');
    });

    const fileInp = dialogHostEl.querySelector('#nb-imp-json-file');
    dialogHostEl.querySelector('#nb-imp-json-btn')?.addEventListener('click', () => fileInp?.click());
    fileInp?.addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const imported = await importNotebookFromJson(text);
        closeDialog();
        onNotify(`Caderno "${imported.title}" importado.`);
        await onRefreshActiveNotebook(imported);
      } catch (err) {
        onNotify((err && err.message) || 'Erro ao importar JSON.');
      }
    });

    dialogHostEl.querySelector('#nb-del-book')?.addEventListener('click', async () => {
      if (!window.confirm(`Excluir o caderno "${nb.title}" com suas fontes e notas salvas?`)) return;
      await deleteNotebook(nb.id);
      closeDialog();
      onNotify('Caderno excluído.');
      await onReloadAllNotebooks();
    });
  }

  function openExternalNotebookDialog() {
    const nb = getActiveNotebook();
    if (!dialogHostEl || !nb) return;
    const bundle = buildClipboardBundleForExternalNotebook(nb);

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:480px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Abrir Gemini Notebook Oficial</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <div class="nb-dialog-body">
            <div class="nb-muted">
              O Google bloqueia incorporação direta dentro do WebView. Você pode copiar o pacote consolidado das fontes marcadas deste caderno e abrir o serviço oficial no navegador do tablet.
            </div>
            <div class="nb-add-bar">
              <button type="button" class="nb-btn nb-btn--primary" id="nb-ext-copy-open">Copiar fontes e abrir ↗</button>
              <button type="button" class="nb-btn nb-btn--soft" id="nb-ext-open-only">Apenas abrir site ↗</button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-ext-copy-open')?.addEventListener('click', async () => {
      if (bundle) await onCopyText(bundle);
      window.open(EXTERNAL_GEMINI_NOTEBOOK_URL, '_blank', 'noopener,noreferrer');
      onNotify('Fontes copiadas! Cole no Gemini Notebook externo.');
      closeDialog();
    });
    dialogHostEl.querySelector('#nb-ext-open-only')?.addEventListener('click', () => {
      window.open(EXTERNAL_GEMINI_NOTEBOOK_URL, '_blank', 'noopener,noreferrer');
      closeDialog();
    });
  }

  function openViewSourceDialog(srcId, { highlightPage = 0 } = {}) {
    const nb = getActiveNotebook();
    if (!dialogHostEl || !nb) return;
    const src = (nb.sources || []).find((s) => s.id === srcId);
    if (!src) return;

    const fullText = String(src.content || '');
    let displaySlice = fullText;
    let pageHint = '';

    if (highlightPage > 0) {
      const markerRe = new RegExp(`(?:\\[P[áa]gina\\s+${highlightPage}\\]|---\\s*P[áa]gina\\s+${highlightPage}\\s*---|p[áa]g\\.\\s*${highlightPage}\\b)`, 'i');
      const m = markerRe.exec(fullText);
      if (m && m.index >= 0) {
        const start = Math.max(0, m.index - 120);
        displaySlice = (start > 0 ? '...\n' : '') + fullText.slice(start, start + 14000);
        pageHint = `Focado próximo à página ${highlightPage}`;
      } else {
        pageHint = `Citação indicando página ${highlightPage}`;
      }
    }

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:640px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">${escapeHtml(src.title)}</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <div class="nb-dialog-body">
            ${src.subtitle || pageHint ? `
              <div class="nb-muted">
                ${escapeHtml([src.subtitle, pageHint].filter(Boolean).join(' • '))}
              </div>
            ` : ''}
            <pre style="margin:0;padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);color:var(--text-main);font-family:var(--font-ui);font-size:13px;line-height:1.52;white-space:pre-wrap;word-break:break-word;max-height:54dvh;overflow:auto;">${escapeHtml(displaySlice)}</pre>
            <div style="display:flex;justify-content:flex-end;gap:6px;">
              <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-src-copy">Copiar texto</button>
              <button type="button" class="nb-btn nb-btn--sm" id="nb-src-ok">Fechar</button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-src-ok')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-src-copy')?.addEventListener('click', async () => {
      const ok = await onCopyText(src.content);
      onNotify(ok ? 'Conteúdo da fonte copiado.' : 'Não foi possível copiar.');
    });
  }

  function openManualNoteDialog() {
    const nb = getActiveNotebook();
    if (!dialogHostEl || !nb) return;

    dialogHostEl.innerHTML = `
      <div class="nb-dialog-backdrop" id="nb-dlg-bg">
        <div class="nb-dialog-sheet" style="max-width:520px;">
          <div class="nb-dialog-head">
            <h3 class="nb-dialog-title">Nova Nota no Caderno</h3>
            <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
          </div>
          <form class="nb-dialog-body" id="nb-note-form">
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-nt-title">Título da nota</label>
              <input type="text" class="nb-input" id="nb-nt-title" placeholder="Ex.: Conclusões da exegese" required />
            </div>
            <div class="nb-field">
              <label class="nb-field-lbl" for="nb-nt-body">Conteúdo (aceita Markdown)</label>
              <textarea class="nb-textarea" id="nb-nt-body" rows="8" style="max-height:280px;width:100%;" placeholder="Escreva sua anotação..." required></textarea>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:6px;">
              <button type="button" class="nb-btn" id="nb-nt-cancel">Cancelar</button>
              <button type="submit" class="nb-btn nb-btn--primary">Salvar Nota</button>
            </div>
          </form>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#nb-nt-title')?.focus();
    dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
    dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-nt-cancel')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#nb-note-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (dialogHostEl.querySelector('#nb-nt-title')?.value || '').trim();
      const content = (dialogHostEl.querySelector('#nb-nt-body')?.value || '').trim();
      if (!content) return;
      const updated = await addNotebookNote(nb.id, { title: title || 'Anotação', kind: 'manual', content });
      closeDialog();
      onNotify('Nota salva no caderno.');
      await onRefreshActiveNotebook(updated);
    });
  }

  function openAddSourceDialog(kind) {
    const nb = getActiveNotebook();
    if (!dialogHostEl || !nb) return;
    const curRef = getCurrentReaderReferenceLabel();

    if (kind === 'text') {
      dialogHostEl.innerHTML = `
        <div class="nb-dialog-backdrop" id="nb-dlg-bg">
          <div class="nb-dialog-sheet">
            <div class="nb-dialog-head">
              <h3 class="nb-dialog-title">Adicionar Texto ou Arquivo (.txt / .md)</h3>
              <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
            </div>
            <form class="nb-dialog-body" id="nb-add-text-form">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-at-title">Título da fonte</label>
                <input type="text" class="nb-input" id="nb-at-title" placeholder="Ex.: Anotações da aula / Artigo" required />
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span class="nb-field-lbl">Conteúdo da fonte</span>
                <button type="button" class="nb-btn nb-btn--soft nb-btn--sm" id="nb-at-load-file">Carregar .txt / .md</button>
                <input type="file" id="nb-at-file-inp" accept=".txt,.md,text/plain,text/markdown" style="display:none;" />
              </div>
              <textarea class="nb-textarea" id="nb-at-body" rows="9" style="max-height:300px;width:100%;" placeholder="Cole aqui o texto, artigo, transcrição ou esboço..." required></textarea>
              <div style="display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" class="nb-btn" id="nb-at-cancel">Cancelar</button>
                <button type="submit" class="nb-btn nb-btn--primary">Adicionar Fonte</button>
              </div>
            </form>
          </div>
        </div>
      `;

      const titleInp = dialogHostEl.querySelector('#nb-at-title');
      const bodyInp = dialogHostEl.querySelector('#nb-at-body');
      const fileInp = dialogHostEl.querySelector('#nb-at-file-inp');
      titleInp?.focus();

      dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
      dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelector('#nb-at-cancel')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelector('#nb-at-load-file')?.addEventListener('click', () => fileInp?.click());
      fileInp?.addEventListener('change', async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const txt = await f.text();
        if (bodyInp) bodyInp.value = txt;
        if (titleInp && !titleInp.value.trim()) {
          titleInp.value = f.name.replace(/\.(txt|md)$/i, '');
        }
      });

      dialogHostEl.querySelector('#nb-add-text-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const updated = await addSourceToNotebook(nb.id, {
            type: 'text',
            title: (titleInp?.value || '').trim() || 'Nota colada',
            subtitle: 'Texto colado',
            content: (bodyInp?.value || '').trim()
          });
          closeDialog();
          onNotify('Fonte adicionada ao caderno.');
          await onRefreshActiveNotebook(updated);
        } catch (err) {
          onNotify((err && err.message) || 'Erro ao adicionar texto.');
        }
      });
      return;
    }

    if (kind === 'bible' || kind === 'commentary' || kind === 'dictionary') {
      const titles = {
        bible: 'Importar Passagem da Bíblia',
        commentary: 'Importar Comentários Locais',
        dictionary: 'Importar Verbetes de Dicionário'
      };
      const defaultInput = kind === 'dictionary' ? '' : curRef.chapRef;

      dialogHostEl.innerHTML = `
        <div class="nb-dialog-backdrop" id="nb-dlg-bg">
          <div class="nb-dialog-sheet" style="max-width:500px;">
            <div class="nb-dialog-head">
              <h3 class="nb-dialog-title">${titles[kind]}</h3>
              <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
            </div>
            <form class="nb-dialog-body" id="nb-imp-mod-form">
              <div class="nb-field">
                <label class="nb-field-lbl" for="nb-im-query">
                  ${kind === 'dictionary' ? 'Termo ou código Strong' : 'Referência bíblica'}
                </label>
                <input
                  type="text"
                  class="nb-input"
                  id="nb-im-query"
                  value="${escapeHtml(defaultInput)}"
                  placeholder="${kind === 'dictionary' ? 'Ex.: G5485, H2617, graça, aliança' : 'Ex.: Rm 8, Jo 1:1-14, Mt 2:5'}"
                  required
                />
              </div>

              ${kind !== 'dictionary' ? `
                <div class="nb-add-bar">
                  <button type="button" class="nb-btn nb-btn--sm" data-nb-fill-ref="${escapeHtml(curRef.chapRef)}">Capítulo atual (${escapeHtml(curRef.chapRef)})</button>
                  <button type="button" class="nb-btn nb-btn--sm" data-nb-fill-ref="${escapeHtml(curRef.verseRef)}">Versículo atual (${escapeHtml(curRef.verseRef)})</button>
                </div>
              ` : ''}

              ${kind === 'bible' ? `
                <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                  <input type="checkbox" id="nb-im-strong" />
                  <span>Incluir códigos Strong (quando disponível)</span>
                </label>
                <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                  <input type="checkbox" id="nb-im-allver" />
                  <span>Trazer comparação das principais traduções instaladas</span>
                </label>
              ` : ''}

              ${kind === 'commentary' ? `
                <div class="nb-field">
                  <label class="nb-field-lbl" for="nb-im-limit">Quantidade de comentários (1 a 6)</label>
                  <input type="number" min="1" max="6" class="nb-input" id="nb-im-limit" value="4" style="width:110px;" />
                </div>
                <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                  <input type="checkbox" id="nb-im-intro" />
                  <span>Incluir introdução do livro (quando existir)</span>
                </label>
              ` : ''}

              ${kind === 'dictionary' ? `
                <div class="nb-field">
                  <label class="nb-field-lbl" for="nb-im-limit">Quantidade de dicionários (1 a 6)</label>
                  <input type="number" min="1" max="6" class="nb-input" id="nb-im-limit" value="4" style="width:110px;" />
                </div>
              ` : ''}

              <div class="nb-muted" id="nb-im-status"></div>

              <div style="display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" class="nb-btn" id="nb-im-cancel">Cancelar</button>
                <button type="submit" class="nb-btn nb-btn--primary" id="nb-im-submit">Importar Fonte</button>
              </div>
            </form>
          </div>
        </div>
      `;

      const queryInp = dialogHostEl.querySelector('#nb-im-query');
      const statusEl = dialogHostEl.querySelector('#nb-im-status');
      const submitBtn = dialogHostEl.querySelector('#nb-im-submit');
      queryInp?.focus();

      dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => { if (ev.target.id === 'nb-dlg-bg') closeDialog(); });
      dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelector('#nb-im-cancel')?.addEventListener('click', closeDialog);
      dialogHostEl.querySelectorAll('[data-nb-fill-ref]').forEach((b) => {
        b.addEventListener('click', () => {
          if (queryInp) queryInp.value = b.getAttribute('data-nb-fill-ref') || '';
        });
      });

      dialogHostEl.querySelector('#nb-imp-mod-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const q = (queryInp?.value || '').trim();
        if (!q) return;
        if (submitBtn) submitBtn.disabled = true;
        if (statusEl) statusEl.textContent = 'Lendo acervo local em modo somente leitura...';

        try {
          let srcObj = null;
          if (kind === 'bible') {
            srcObj = await buildBibleSourceFromRef(q, {
              includeStrong: Boolean(dialogHostEl.querySelector('#nb-im-strong')?.checked),
              allMainVersions: Boolean(dialogHostEl.querySelector('#nb-im-allver')?.checked)
            });
          } else if (kind === 'commentary') {
            srcObj = await buildCommentarySourceFromRef(q, {
              limit: Number(dialogHostEl.querySelector('#nb-im-limit')?.value) || 4,
              includeBookIntro: Boolean(dialogHostEl.querySelector('#nb-im-intro')?.checked)
            });
          } else {
            srcObj = await buildDictionarySourceFromTerm(q, {
              limit: Number(dialogHostEl.querySelector('#nb-im-limit')?.value) || 4
            });
          }

          const updated = await addSourceToNotebook(nb.id, srcObj);
          closeDialog();
          onNotify(`Importado: ${srcObj.title}`);
          await onRefreshActiveNotebook(updated);
        } catch (err) {
          if (submitBtn) submitBtn.disabled = false;
          if (statusEl) statusEl.textContent = (err && err.message) || 'Falha ao importar fonte.';
        }
      });
      return;
    }

    if (kind === 'library') {
      openLibraryImportDialog(nb);
    }
  }

  function openLibraryImportDialog(nb) {
    if (!dialogHostEl || !nb) return;
    let searchQ = '';
    let books = [];
    const selectedBooksMap = new Map(); // book.path -> book
    let step = 'pick'; // 'pick' | 'configure'
    let singleBookStruct = null;
    let existingCheckpoint = null;
    let importMode = 'range'; // 'range' | 'full'
    let startUnit = 1;
    let endUnit = 5;
    let userInstruction = '';
    let saveToLibrary = true;
    let saveHighlights = true;
    let busy = false;
    let statusMsg = '';
    let importAbort = null;
    let debounceTimer = null;
    let searchSeq = 0;

    function clearSearchDebounce() {
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    }

    function getSelectedBooksArray() {
      return Array.from(selectedBooksMap.values());
    }

    function renderSelectedChipsHtml() {
      const sel = getSelectedBooksArray();
      if (!sel.length) return '';
      return `
        <div style="display:flex;flex-wrap:wrap;gap:6px;padding:7px 9px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
          ${sel.map((b) => `
            <span style="display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent);font-size:12px;font-weight:700;max-width:100%;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:210px;">${escapeHtml(b.title || b.fileName)}</span>
              <button type="button" data-nb-unpick-path="${escapeHtml(b.path)}" style="border:0;background:transparent;color:inherit;font-size:14px;line-height:1;cursor:pointer;padding:0 2px;" aria-label="Remover">&times;</button>
            </span>
          `).join('')}
        </div>
      `;
    }

    function renderBookResultsHtml() {
      return books.map((b, i) => {
        const isChecked = selectedBooksMap.has(b.path);
        return `
          <label class="nb-btn" style="justify-content:space-between;text-align:left;padding:8px 10px;cursor:pointer;${isChecked ? 'border-color:var(--accent);background:var(--accent-soft);' : ''}">
            <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;flex:1;">
              <input type="checkbox" data-nb-check-book="${i}" ${isChecked ? 'checked' : ''} style="flex-shrink:0;" />
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <strong>${escapeHtml(b.title || b.fileName)}</strong>
                ${b.author ? `<span class="nb-muted"> — ${escapeHtml(b.author)}</span>` : ''}
              </span>
            </span>
            <span class="nb-type-tag nb-type-tag--library">${escapeHtml((b.format || '').toUpperCase())}</span>
          </label>
        `;
      }).join('');
    }

    function updatePickHeaderAndList() {
      if (!dialogHostEl || step !== 'pick') return;
      const chipsHost = dialogHostEl.querySelector('#nb-lib-selected-chips');
      const listEl = dialogHostEl.querySelector('#nb-lib-results');
      const stEl = dialogHostEl.querySelector('#nb-lib-status');
      const nextBtn = dialogHostEl.querySelector('#nb-lib-next-step');

      if (chipsHost) {
        chipsHost.innerHTML = renderSelectedChipsHtml();
        chipsHost.querySelectorAll('[data-nb-unpick-path]').forEach((btn) => {
          btn.addEventListener('click', () => {
            selectedBooksMap.delete(btn.getAttribute('data-nb-unpick-path') || '');
            updatePickHeaderAndList();
          });
        });
      }
      if (listEl) {
        listEl.innerHTML = renderBookResultsHtml();
        listEl.querySelectorAll('[data-nb-check-book]').forEach((chk) => {
          chk.addEventListener('change', () => {
            const b = books[Number(chk.getAttribute('data-nb-check-book'))];
            if (!b) return;
            if (chk.checked) selectedBooksMap.set(b.path, b);
            else selectedBooksMap.delete(b.path);
            updatePickHeaderAndList();
          });
        });
      }
      if (stEl) stEl.textContent = statusMsg;
      if (nextBtn) {
        const cnt = selectedBooksMap.size;
        nextBtn.disabled = cnt === 0;
        nextBtn.textContent = cnt > 1
          ? `Avançar com ${cnt} livros`
          : (cnt === 1 ? 'Avançar com 1 livro' : 'Selecione ao menos 1 livro');
      }
    }

    async function runSearch() {
      clearSearchDebounce();
      const mySeq = ++searchSeq;

      if (!isLibraryReaderAvailable()) {
        books = [];
        statusMsg = 'A Biblioteca nativa está disponível apenas no aplicativo Android instalado.';
        updatePickHeaderAndList();
        return;
      }

      statusMsg = 'Buscando na Biblioteca...';
      updatePickHeaderAndList();

      try {
        const res = await searchLibraryBooksForNotebook(searchQ, 30);
        if (isDestroyed() || step !== 'pick' || mySeq !== searchSeq || !dialogHostEl || !dialogHostEl.children.length) {
          return;
        }
        books = Array.isArray(res) ? res : [];
        statusMsg = books.length ? '' : 'Nenhum livro encontrado com esse filtro.';
      } catch (err) {
        if (isDestroyed() || step !== 'pick' || mySeq !== searchSeq || !dialogHostEl || !dialogHostEl.children.length) {
          return;
        }
        statusMsg = (err && err.message) || 'Erro ao buscar na Biblioteca.';
      } finally {
        if (!isDestroyed() && step === 'pick' && mySeq === searchSeq && dialogHostEl && dialogHostEl.children.length) {
          updatePickHeaderAndList();
        }
      }
    }

    async function proceedToConfigureStep() {
      const sel = getSelectedBooksArray();
      if (!sel.length) return;
      clearSearchDebounce();
      searchSeq++;
      step = 'configure';
      singleBookStruct = null;
      existingCheckpoint = null;

      if (sel.length === 1) {
        busy = true;
        statusMsg = `Analisando "${sel[0].title || sel[0].fileName}"...`;
        renderDlg();
        try {
          singleBookStruct = await inspectLibraryBookStructure(sel[0]);
          const total = Math.max(1, Number(singleBookStruct.totalUnits) || 1);
          startUnit = 1;
          endUnit = Math.min(total, singleBookStruct.format === 'epub' ? 5 : (singleBookStruct.supportsOfflineOcr ? 10 : 3));
          try {
            const jobId = buildBookJobId(nb.id, sel[0].path, 1, 0);
            const savedJob = await getBookJob(jobId);
            if (savedJob && savedJob.status !== 'completed') {
              existingCheckpoint = summarizeBookJob(savedJob);
            }
          } catch (cpErr) {
            existingCheckpoint = null;
          }
          statusMsg = '';
        } catch (err) {
          step = 'pick';
          statusMsg = (err && err.message) || 'Não foi possível abrir este livro.';
        } finally {
          busy = false;
          if (!isDestroyed() && dialogHostEl.children.length) renderDlg();
        }
      } else {
        startUnit = 1;
        endUnit = 5;
        statusMsg = '';
        renderDlg();
      }
    }

    async function saveUserInstructionIfProvided(targetNbId, selectedList) {
      const cleanInstr = String(userInstruction || '').trim();
      if (!cleanInstr) return;
      const booksLabel = selectedList.map((b) => b.title || b.fileName).join('; ');
      await addSourceToNotebook(targetNbId, {
        type: 'text',
        title: `Orientação do Estudo (${selectedList.length} ${selectedList.length === 1 ? 'livro' : 'livros'})`,
        subtitle: booksLabel.slice(0, 120),
        content: `OBJETIVO / INSTRUÇÃO DO USUÁRIO ANTES DO ENVIO:\n${cleanInstr}\n\nLIVROS ENVIADOS:\n- ${selectedList.map((b) => b.title || b.fileName).join('\n- ')}`
      });
    }

    async function runImport({ forceRestart = false } = {}) {
      const sel = getSelectedBooksArray();
      if (!sel.length || busy) return;
      const targetNbId = nb.id;

      if (importMode === 'full') {
        clearSearchDebounce();
        searchSeq++;
        closeDialog();

        try {
          await saveUserInstructionIfProvided(targetNbId, sel);
        } catch (err) { /* segue */ }

        onNotify(
          sel.length > 1
            ? `Fila de leitura integral iniciada para ${sel.length} livros em 2º plano.`
            : `Leitura integral iniciada em 2º plano para "${sel[0].title || sel[0].fileName}".`
        );

        (async () => {
          for (let i = 0; i < sel.length; i++) {
            const targetBook = sel[i];
            try {
              const res = await processFullBookForNotebookAndLibrary(targetBook, {
                startPage: 1,
                endPage: 0,
                saveToLibrary,
                saveHighlights,
                notebookId: targetNbId,
                forceRestart
              });
              if (res && res.source && !res.savedToNotebook) {
                await addSourceToNotebook(targetNbId, res.source);
              }
              if (!isDestroyed()) await onRefreshActiveNotebook();
            } catch (err) {
              if (err && err.code === 'ABORTED') {
                onNotify('Leitura integral interrompida. O progresso salvo pode ser retomado na aba Fontes.');
                break;
              }
              onNotify((err && err.message) || `Falha em "${targetBook.title || targetBook.fileName}".`);
            }
          }
        })();
        return;
      }

      // Modo Trecho rápido (1 ou vários livros em lote)
      busy = true;
      importAbort = new AbortController();
      statusMsg = `Preparando importação de ${sel.length} livro(s)...`;
      renderDlg();

      let lastUpdated = null;
      let okCount = 0;

      try {
        await saveUserInstructionIfProvided(targetNbId, sel);

        for (let i = 0; i < sel.length; i++) {
          if (importAbort.signal.aborted) break;
          const b = sel[i];
          const prefix = sel.length > 1 ? `[${i + 1}/${sel.length}] ` : '';
          const setSt = (msg) => {
            statusMsg = `${prefix}${msg}`;
            const stEl = dialogHostEl && dialogHostEl.querySelector('#nb-lib-status');
            if (stEl) stEl.textContent = statusMsg;
          };
          setSt(`Extraindo "${b.title || b.fileName}"...`);

          const srcObj = await buildLibraryBookSource({
            book: b,
            startUnit,
            endUnit,
            signal: importAbort.signal,
            onProgress: (msg) => setSt(msg)
          });
          lastUpdated = await addSourceToNotebook(targetNbId, srcObj);
          okCount++;
        }

        importAbort = null;
        closeDialog();
        onNotify(
          okCount > 1
            ? `${okCount} livros importados para o caderno.`
            : `Livro importado para o caderno.`
        );
        await onRefreshActiveNotebook(lastUpdated);
      } catch (err) {
        busy = false;
        importAbort = null;
        statusMsg = (err && err.code === 'ABORTED')
          ? `Importação cancelada (${okCount} concluído(s)).`
          : ((err && err.message) || 'Falha ao importar livro(s).');
        if (!isDestroyed() && dialogHostEl.children.length) renderDlg();
      }
    }

    function renderDlg() {
      if (!dialogHostEl) return;
      const sel = getSelectedBooksArray();
      const isMulti = sel.length > 1;
      const isPdf = singleBookStruct && singleBookStruct.format === 'pdf';
      const maxSpan = isMulti ? 15 : (isPdf ? (singleBookStruct.supportsOfflineOcr ? 25 : 6) : 16);

      dialogHostEl.innerHTML = `
        <div class="nb-dialog-backdrop" id="nb-dlg-bg">
          <div class="nb-dialog-sheet">
            <div class="nb-dialog-head">
              <h3 class="nb-dialog-title">Importar da Biblioteca (1 ou vários livros)</h3>
              <button type="button" class="nb-btn nb-btn--icon nb-btn--sm" id="nb-dlg-close" aria-label="Fechar">${renderUiIcon('close', { size: 15 })}</button>
            </div>
            <div class="nb-dialog-body">
              ${step === 'pick' ? `
                <div id="nb-lib-selected-chips">${renderSelectedChipsHtml()}</div>
                <input
                  type="search"
                  class="nb-input"
                  id="nb-lib-q"
                  value="${escapeHtml(searchQ)}"
                  placeholder="Buscar livro por título, autor, assunto..."
                  autocomplete="off"
                />
                <div id="nb-lib-results" style="display:flex;flex-direction:column;gap:6px;max-height:42dvh;overflow:auto;">
                  ${renderBookResultsHtml()}
                </div>
                <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:2px;">
                  <button type="button" class="nb-btn nb-btn--primary" id="nb-lib-next-step" ${sel.length === 0 ? 'disabled' : ''}>
                    ${sel.length > 1 ? `Avançar com ${sel.length} livros` : (sel.length === 1 ? 'Avançar com 1 livro' : 'Selecione ao menos 1 livro')}
                  </button>
                </div>
              ` : `
                <div class="nb-card" style="padding:10px 12px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <strong>${isMulti ? `${sel.length} livros selecionados` : escapeHtml(sel[0].title || sel[0].fileName)}</strong>
                    <button type="button" class="nb-btn nb-btn--sm" id="nb-lib-change" ${busy ? 'disabled' : ''}>Alterar seleção</button>
                  </div>
                  ${isMulti ? `
                    <div class="nb-muted" style="line-height:1.45;margin-top:4px;">
                      ${sel.map((b) => `• ${escapeHtml(b.title || b.fileName)}`).join('<br/>')}
                    </div>
                  ` : (singleBookStruct ? `
                    <div class="nb-muted">
                      ${singleBookStruct.format.toUpperCase()} • ${singleBookStruct.totalUnits} ${singleBookStruct.unitLabel}
                      ${isPdf && singleBookStruct.likelyScanned ? ' • PDF escaneado (OCR off-line)' : ''}
                    </div>
                  ` : '')}
                </div>

                <div class="nb-field">
                  <label class="nb-field-lbl" for="nb-lib-instr">O que você deseja fazer com ${isMulti ? 'estes livros' : 'este livro'}? (opcional)</label>
                  <textarea
                    class="nb-textarea"
                    id="nb-lib-instr"
                    rows="3"
                    style="width:100%;max-height:110px;"
                    placeholder="Ex.: Compare os argumentos principais, extraia citações sobre o tema X ou organize um esboço de aula..."
                    ${busy ? 'disabled' : ''}
                  >${escapeHtml(userInstruction)}</textarea>
                </div>

                <div class="nb-add-bar">
                  <button type="button" class="nb-btn nb-btn--sm${importMode === 'range' ? ' nb-btn--primary' : ''}" data-nb-lib-mode="range" ${busy ? 'disabled' : ''}>
                    Trecho rápido (até ${maxSpan} ${isMulti ? 'págs./caps.' : (isPdf ? 'págs.' : 'caps.')})
                  </button>
                  <button type="button" class="nb-btn nb-btn--sm${importMode === 'full' ? ' nb-btn--primary' : ''}" data-nb-lib-mode="full" ${busy ? 'disabled' : ''}>
                    Livro Inteiro (2º Plano + Checkpoint)
                  </button>
                </div>

                ${importMode === 'range' ? `
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                    <div class="nb-field">
                      <label class="nb-field-lbl" for="nb-lib-start">De (página / capítulo)</label>
                      <input type="number" min="1" class="nb-input" id="nb-lib-start" value="${startUnit}" ${busy ? 'disabled' : ''} />
                    </div>
                    <div class="nb-field">
                      <label class="nb-field-lbl" for="nb-lib-end">Até</label>
                      <input type="number" min="1" class="nb-input" id="nb-lib-end" value="${endUnit}" ${busy ? 'disabled' : ''} />
                    </div>
                  </div>
                ` : `
                  ${!isMulti && existingCheckpoint ? `
                    <div class="nb-card" style="padding:10px 12px;border-color:rgba(217,119,6,0.55);background:rgba(245,158,11,0.1);">
                      <div style="font-size:13px;font-weight:700;margin-bottom:4px;">Progresso salvo encontrado neste caderno</div>
                      <div class="nb-muted" style="line-height:1.45;">
                        ${escapeHtml(formatCheckpointProgress(existingCheckpoint))}
                      </div>
                    </div>
                  ` : ''}
                  <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                    <input type="checkbox" id="nb-lib-save-v6" ${saveToLibrary ? 'checked' : ''} />
                    <span>Gravar Sumário completo + Metadados enriquecidos na Biblioteca</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                    <input type="checkbox" id="nb-lib-save-hl" ${saveHighlights ? 'checked' : ''} />
                    <span>Salvar destaques principais da IA na aba Marcações do leitor</span>
                  </label>
                `}

                <div style="display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;">
                  ${busy ? '<button type="button" class="nb-btn nb-btn--danger" id="nb-lib-abort">Cancelar</button>' : ''}
                  ${!isMulti && importMode === 'full' && existingCheckpoint ? `
                    <button type="button" class="nb-btn" id="nb-lib-restart" ${busy ? 'disabled' : ''}>Reiniciar do zero</button>
                  ` : ''}
                  <button type="button" class="nb-btn nb-btn--primary" id="nb-lib-import" ${busy ? 'disabled' : ''}>
                    ${importMode === 'full'
                      ? (isMulti ? `Enviar ${sel.length} Livros (2º Plano)` : (existingCheckpoint ? 'Retomar de onde parou' : 'Iniciar Leitura Integral'))
                      : (isMulti ? `Enviar ${sel.length} Livros` : 'Enviar Trecho')}
                  </button>
                </div>
              `}

              <div class="nb-muted" id="nb-lib-status" style="color:var(--accent);font-weight:600;">${escapeHtml(statusMsg)}</div>
            </div>
          </div>
        </div>
      `;

      dialogHostEl.querySelector('#nb-dlg-bg')?.addEventListener('click', (ev) => {
        if (ev.target.id === 'nb-dlg-bg' && !busy) { clearSearchDebounce(); searchSeq++; closeDialog(); }
      });
      dialogHostEl.querySelector('#nb-dlg-close')?.addEventListener('click', () => {
        clearSearchDebounce(); searchSeq++; if (importAbort) importAbort.abort(); closeDialog();
      });

      if (step === 'pick') {
        const qInp = dialogHostEl.querySelector('#nb-lib-q');
        qInp?.addEventListener('input', () => {
          searchQ = qInp.value || '';
          clearSearchDebounce();
          debounceTimer = window.setTimeout(runSearch, 280);
        });
        qInp?.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); runSearch(); }
        });
        dialogHostEl.querySelector('#nb-lib-next-step')?.addEventListener('click', proceedToConfigureStep);
        updatePickHeaderAndList();
      } else {
        const instrEl = dialogHostEl.querySelector('#nb-lib-instr');
        instrEl?.addEventListener('input', () => { userInstruction = instrEl.value || ''; });

        dialogHostEl.querySelectorAll('[data-nb-lib-mode]').forEach((btn) => {
          btn.addEventListener('click', () => {
            importMode = btn.getAttribute('data-nb-lib-mode') || 'range';
            renderDlg();
          });
        });
        dialogHostEl.querySelector('#nb-lib-start')?.addEventListener('change', (ev) => {
          startUnit = Math.max(1, Number(ev.target.value) || 1);
          if (endUnit < startUnit) endUnit = startUnit;
        });
        dialogHostEl.querySelector('#nb-lib-end')?.addEventListener('change', (ev) => {
          endUnit = Math.max(startUnit, Number(ev.target.value) || startUnit);
        });
        dialogHostEl.querySelector('#nb-lib-save-v6')?.addEventListener('change', (ev) => { saveToLibrary = Boolean(ev.target.checked); });
        dialogHostEl.querySelector('#nb-lib-save-hl')?.addEventListener('change', (ev) => { saveHighlights = Boolean(ev.target.checked); });
        dialogHostEl.querySelector('#nb-lib-change')?.addEventListener('click', () => {
          step = 'pick';
          statusMsg = '';
          renderDlg();
          if (!books.length) runSearch();
        });
        dialogHostEl.querySelector('#nb-lib-abort')?.addEventListener('click', () => { if (importAbort) importAbort.abort(); });
        dialogHostEl.querySelector('#nb-lib-restart')?.addEventListener('click', () => {
          if (!window.confirm('Descartar o checkpoint anterior e recomeçar do zero?')) return;
          runImport({ forceRestart: true });
        });
        dialogHostEl.querySelector('#nb-lib-import')?.addEventListener('click', () => runImport({ forceRestart: false }));
      }
    }

    renderDlg();
    runSearch();
  }

  return {
    closeDialog,
    openNewNotebookDialog,
    openManageNotebookDialog,
    openExternalNotebookDialog,
    openViewSourceDialog,
    openManualNoteDialog,
    openAddSourceDialog
  };
}

// FIM gemini-notebook-dialogs.js
