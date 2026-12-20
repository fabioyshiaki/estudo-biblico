/**
 * Interface visual do Estúdio de Marcação por Cores do Criador MySword (v3).
 * - Caixa fixa com a paleta de cores do tipo de módulo + descrição de cada cor.
 * - Marcação e desmarcação instantâneas por toque em blocos ou seleção de trechos.
 * - Navegação por páginas com salvamento automático em IndexedDB para trabalhar aos poucos.
 * - Compilação determinística baseada exclusivamente nos trechos marcados.
 */

import {
  getPaletteForKind,
  getTagMeta,
  getDefaultBodyTagForKind,
  autoMarkPagesOffline,
  countMarkedSegments,
  compileMarkedPagesToEntries
} from '../formats/mysword-markup-engine.js';
import { saveMarkupSession } from '../formats/mysword-markup-store.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTimeShort(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  } catch (err) {
    return '';
  }
}

export function ensureMySwordMarkupStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('tmsb-markup-styles')) return;
  const st = document.createElement('style');
  st.id = 'tmsb-markup-styles';
  st.textContent = `
    .tmsb-mk-root {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px 14px 28px;
      max-width: 980px;
      margin: 0 auto;
      box-sizing: border-box;
    }
    .tmsb-mk-card {
      background: var(--bg-panel, #f8fafc);
      border: 1px solid var(--border, #e2e8f0);
      border-radius: 12px;
      padding: 11px 13px;
    }
    .tmsb-mk-palette-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-top: 8px;
    }
    .tmsb-mk-swatch {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 10px;
      border-radius: 9px;
      border: 1.5px solid var(--border, #cbd5e1);
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #0f172a);
      font-size: 12.2px;
      font-weight: 600;
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease;
    }
    .tmsb-mk-swatch.is-active {
      border-width: 2px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.12);
      transform: translateY(-1px);
    }
    .tmsb-mk-dot {
      width: 11px;
      height: 11px;
      border-radius: 999px;
      flex-shrink: 0;
      border: 1px solid rgba(0, 0, 0, 0.15);
    }
    .tmsb-mk-cnt {
      font-size: 11px;
      font-weight: 700;
      opacity: 0.72;
      font-variant-numeric: tabular-nums;
    }
    .tmsb-mk-active-desc {
      margin-top: 8px;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--bg-surface, #ffffff);
      border-left: 3.5px solid var(--accent, #2563eb);
      font-size: 12.2px;
      color: var(--text-main, #1e293b);
      line-height: 1.42;
    }
    .tmsb-mk-legend-list {
      margin-top: 8px;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 6px;
    }
    .tmsb-mk-legend-item {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      padding: 6px 8px;
      border-radius: 8px;
      background: var(--bg-surface, #ffffff);
      border: 1px solid var(--border, #e2e8f0);
      font-size: 11.7px;
      line-height: 1.35;
      color: var(--text-muted, #475569);
    }
    .tmsb-mk-nav-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .tmsb-mk-page-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tmsb-mk-seg {
      position: relative;
      padding: 8px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, #e2e8f0);
      border-left: 4px solid transparent;
      background: var(--bg-surface, #ffffff);
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .tmsb-mk-seg.is-unmarked {
      opacity: 0.64;
      border-style: dashed;
    }
    .tmsb-mk-seg-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 4px;
    }
    .tmsb-mk-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 1.5px 7px;
      border-radius: 999px;
      font-size: 10.8px;
      font-weight: 700;
      color: #ffffff;
    }
    .tmsb-mk-badge--none {
      background: #94a3b8;
    }
    .tmsb-mk-seg-text {
      font-size: 13.5px;
      line-height: 1.52;
      color: var(--text-main, #0f172a);
      white-space: pre-wrap;
      word-break: break-word;
      user-select: text;
      -webkit-user-select: text;
    }
    .tmsb-mk-seg-tools {
      display: inline-flex;
      gap: 4px;
      align-items: center;
    }
    .tmsb-mk-mini-btn {
      padding: 2px 6px;
      font-size: 10.8px;
      border-radius: 6px;
      border: 1px solid var(--border, #cbd5e1);
      background: var(--bg-panel, #f8fafc);
      color: var(--text-muted, #475569);
      cursor: pointer;
    }
  `;
  document.head.appendChild(st);
}

export function mountMySwordMarkupEditor({
  containerEl,
  session,
  onSessionUpdated = () => {},
  onBuildFromMarkup = async () => {},
  onBackToSetup = () => {},
  onToast = () => {}
} = {}) {
  ensureMySwordMarkupStyles();
  if (!containerEl || !session) return null;

  const palette = getPaletteForKind(session.kind);
  let activeTag = getDefaultBodyTagForKind(session.kind);
  let showFullLegend = false;
  let filterMode = 'all'; // all | marked | unmarked
  let saveTimer = null;
  let lastSavedAt = Number(session.updatedAt) || Date.now();
  let saveStatusText = lastSavedAt ? `Salvo às ${formatTimeShort(lastSavedAt)}` : 'Pronto';
  let building = false;
  let destroyed = false;

  const totalPages = Math.max(1, Array.isArray(session.pages) ? session.pages.length : 1);
  if (!session.currentPage || session.currentPage < 1 || session.currentPage > totalPages) {
    session.currentPage = 1;
  }

  function scheduleAutoSave({ immediate = false } = {}) {
    const counts = countMarkedSegments(session.pages);
    session.markedCount = counts.total;
    session.updatedAt = Date.now();
    onSessionUpdated(session);

    const doSave = async () => {
      if (destroyed) return;
      try {
        await saveMarkupSession(session);
        lastSavedAt = Date.now();
        saveStatusText = `Salvo automaticamente às ${formatTimeShort(lastSavedAt)}`;
        const stEl = containerEl.querySelector('#tmsb-mk-save-status');
        if (stEl) stEl.textContent = saveStatusText;
      } catch (err) {
        saveStatusText = 'Erro ao salvar automaticamente';
      }
    };

    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (immediate) {
      doSave();
    } else {
      saveStatusText = 'Salvando...';
      const stEl = containerEl.querySelector('#tmsb-mk-save-status');
      if (stEl) stEl.textContent = saveStatusText;
      saveTimer = window.setTimeout(doSave, 400);
    }
  }

  function getCurrentPageObj() {
    const idx = Math.max(0, Math.min((session.pages.length || 1) - 1, (session.currentPage || 1) - 1));
    return session.pages[idx] || { pageNumber: 1, segments: [] };
  }

  function applySelectionSplit(segIdx) {
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed) return false;
    const selectedText = String(sel.toString() || '');
    if (!selectedText.trim()) return false;

    const pageObj = getCurrentPageObj();
    const seg = pageObj.segments[segIdx];
    if (!seg) return false;

    const fullText = String(seg.text || '');
    const matchIdx = fullText.indexOf(selectedText);
    if (matchIdx < 0) return false;

    const before = fullText.slice(0, matchIdx).trim();
    const middle = selectedText.trim();
    const after = fullText.slice(matchIdx + selectedText.length).trim();

    if (!before && !after) {
      seg.tag = activeTag;
      sel.removeAllRanges();
      scheduleAutoSave();
      render();
      return true;
    }

    const replacement = [];
    const baseId = `p${pageObj.pageNumber}_sp_${Date.now().toString(36)}`;
    if (before) replacement.push({ id: `${baseId}_a`, text: before, tag: seg.tag });
    replacement.push({ id: `${baseId}_b`, text: middle, tag: activeTag });
    if (after) replacement.push({ id: `${baseId}_c`, text: after, tag: seg.tag });

    pageObj.segments.splice(segIdx, 1, ...replacement);
    sel.removeAllRanges();
    scheduleAutoSave();
    render();
    onToast(`Trecho selecionado marcado como "${getTagMeta(session.kind, activeTag).label}".`);
    return true;
  }

  function render() {
    if (destroyed || !containerEl) return;

    const pageObj = getCurrentPageObj();
    const counts = countMarkedSegments(session.pages);
    const activeMeta = getTagMeta(session.kind, activeTag);
    const segs = Array.isArray(pageObj.segments) ? pageObj.segments : [];
    const filteredSegs = segs
      .map((seg, origIdx) => ({ seg, origIdx }))
      .filter(({ seg }) => {
        if (filterMode === 'marked') return seg.tag && seg.tag !== 'none';
        if (filterMode === 'unmarked') return !seg.tag || seg.tag === 'none';
        return true;
      });

    const pageMarkedCount = segs.filter((s) => s.tag && s.tag !== 'none').length;

    containerEl.innerHTML = `
      <div class="tmsb-mk-root">
        <!-- CABEÇALHO E AÇÃO FINAL DE COMPILAÇÃO -->
        <div class="tmsb-mk-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div style="min-width:0;">
              <div style="font-size:14.5px;font-weight:700;color:var(--text-main);">
                ${escapeHtml((session.meta && session.meta.title) || 'Projeto de Marcação')}
              </div>
              <div style="font-size:11.8px;color:var(--text-muted);margin-top:2px;">
                Regra: <strong>somente o texto marcado com cor entra no módulo</strong> • Total marcado no livro: <strong>${counts.total}</strong> trecho(s) • <span id="tmsb-mk-save-status">${escapeHtml(saveStatusText)}</span>
              </div>
            </div>
            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button type="button" class="tmsb-btn" id="tmsb-mk-back-btn">Voltar</button>
              <button type="button" class="tmsb-btn tmsb-btn--primary" id="tmsb-mk-build-btn" ${building || counts.total <= 0 ? 'disabled' : ''}>
                ${building ? 'Construindo módulo...' : 'Construir módulo pelas marcações'}
              </button>
            </div>
          </div>
        </div>

        <!-- CAIXA DA PALETA DE CORES E DESCRIÇÕES -->
        <div class="tmsb-mk-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:13px;color:var(--text-main);">Paleta de Marcações (escolha a cor e toque no texto abaixo)</strong>
            <button type="button" class="tmsb-mk-mini-btn" id="tmsb-mk-toggle-legend">
              ${showFullLegend ? 'Ocultar guia de cores' : 'Ver descrição de todas as cores'}
            </button>
          </div>

          <div class="tmsb-mk-palette-grid">
            ${palette.map((p) => {
              const isAct = p.id === activeTag;
              const cnt = counts.byTag[p.id] || 0;
              return `
                <button
                  type="button"
                  class="tmsb-mk-swatch${isAct ? ' is-active' : ''}"
                  data-mk-tag="${p.id}"
                  style="${isAct ? `border-color:${p.color};background:${p.bg};` : ''}"
                  title="${escapeHtml(p.desc)}"
                >
                  <span class="tmsb-mk-dot" style="background:${p.color};"></span>
                  <span>${escapeHtml(p.label)}</span>
                  <span class="tmsb-mk-cnt">(${cnt})</span>
                </button>
              `;
            }).join('')}
          </div>

          <div class="tmsb-mk-active-desc" style="border-left-color:${activeMeta.color};">
            <strong>${escapeHtml(activeMeta.label)}:</strong> ${escapeHtml(activeMeta.desc)}
            <span style="opacity:0.78;"> — Dica: toque num bloco para marcar/desmarcar, ou selecione um trecho dentro do texto e clique em <strong>Marcar seleção</strong>.</span>
          </div>

          ${showFullLegend ? `
            <div class="tmsb-mk-legend-list">
              ${palette.map((p) => `
                <div class="tmsb-mk-legend-item">
                  <span class="tmsb-mk-dot" style="background:${p.color};margin-top:3px;"></span>
                  <div><strong style="color:var(--text-main);">${escapeHtml(p.label)}:</strong> ${escapeHtml(p.desc)}</div>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <!-- NAVEGAÇÃO POR PÁGINA E AÇÕES EM MASSA -->
        <div class="tmsb-mk-card">
          <div class="tmsb-mk-nav-bar">
            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button type="button" class="tmsb-btn" id="tmsb-mk-prev-page" ${session.currentPage <= 1 ? 'disabled' : ''}>◀ Anterior</button>
              <span style="font-size:12.5px;font-weight:600;color:var(--text-main);">
                Pág.
                <input type="number" id="tmsb-mk-page-inp" min="1" max="${totalPages}" value="${session.currentPage}" style="width:58px;padding:3px 6px;border-radius:6px;border:1px solid var(--border);background:var(--bg-surface);color:var(--text-main);text-align:center;" />
                de ${totalPages}
              </span>
              <button type="button" class="tmsb-btn" id="tmsb-mk-next-page" ${session.currentPage >= totalPages ? 'disabled' : ''}>Próxima ▶</button>
              <span style="font-size:11.6px;color:var(--text-muted);">(${pageMarkedCount}/${segs.length} marcados nesta página)</span>
            </div>

            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button type="button" class="tmsb-mk-mini-btn" data-mk-filter="all" style="${filterMode === 'all' ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">Todos</button>
              <button type="button" class="tmsb-mk-mini-btn" data-mk-filter="marked" style="${filterMode === 'marked' ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">Só marcados</button>
              <button type="button" class="tmsb-mk-mini-btn" data-mk-filter="unmarked" style="${filterMode === 'unmarked' ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">Sem marca</button>
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
            <button type="button" class="tmsb-mk-mini-btn" id="tmsb-mk-clear-page">Desmarcar página inteira</button>
            <button type="button" class="tmsb-mk-mini-btn" id="tmsb-mk-mark-rest-body">Marcar sem-marca como "${escapeHtml(getTagMeta(session.kind, getDefaultBodyTagForKind(session.kind)).short)}"</button>
            <button type="button" class="tmsb-mk-mini-btn" id="tmsb-mk-auto-page">Pré-marcar esta página (off-line)</button>
            <button type="button" class="tmsb-mk-mini-btn" id="tmsb-mk-auto-all">Pré-marcar livro todo (off-line)</button>
          </div>
        </div>

        <!-- LISTA DE SEGMENTOS DA PÁGINA ATUAL -->
        <div class="tmsb-mk-page-list">
          ${filteredSegs.length ? filteredSegs.map(({ seg, origIdx }) => {
            const meta = getTagMeta(session.kind, seg.tag || 'none');
            const isNone = !seg.tag || seg.tag === 'none';
            return `
              <div
                class="tmsb-mk-seg${isNone ? ' is-unmarked' : ''}"
                data-mk-seg-idx="${origIdx}"
                style="${isNone ? '' : `border-left-color:${meta.color};background:${meta.bg};`}"
              >
                <div class="tmsb-mk-seg-head">
                  <span class="tmsb-mk-badge${isNone ? ' tmsb-mk-badge--none' : ''}" style="${isNone ? '' : `background:${meta.color};`}">
                    ${isNone ? 'Sem marca (não entra)' : escapeHtml(meta.label)}
                  </span>
                  <div class="tmsb-mk-seg-tools">
                    <button type="button" class="tmsb-mk-mini-btn" data-mk-split-idx="${origIdx}" title="Selecione um trecho do texto abaixo e clique aqui para marcar só a parte selecionada">
                      Marcar seleção
                    </button>
                    ${origIdx < segs.length - 1 ? `
                      <button type="button" class="tmsb-mk-mini-btn" data-mk-merge-idx="${origIdx}" title="Une este bloco com o bloco seguinte">
                        Unir ↓
                      </button>
                    ` : ''}
                  </div>
                </div>
                <div class="tmsb-mk-seg-text">${escapeHtml(seg.text)}</div>
              </div>
            `;
          }).join('') : `
            <div class="tmsb-mk-card" style="text-align:center;color:var(--text-muted);font-size:13px;padding:24px;">
              Nenhum trecho nesta página para o filtro selecionado.
            </div>
          `}
        </div>
      </div>
    `;

    // Listeners da Paleta
    containerEl.querySelectorAll('[data-mk-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTag = btn.getAttribute('data-mk-tag') || 'none';
        render();
      });
    });

    containerEl.querySelector('#tmsb-mk-toggle-legend')?.addEventListener('click', () => {
      showFullLegend = !showFullLegend;
      render();
    });

    // Navegação por páginas
    containerEl.querySelector('#tmsb-mk-prev-page')?.addEventListener('click', () => {
      if (session.currentPage > 1) {
        session.currentPage -= 1;
        scheduleAutoSave();
        render();
      }
    });
    containerEl.querySelector('#tmsb-mk-next-page')?.addEventListener('click', () => {
      if (session.currentPage < totalPages) {
        session.currentPage += 1;
        scheduleAutoSave();
        render();
      }
    });
    containerEl.querySelector('#tmsb-mk-page-inp')?.addEventListener('change', (ev) => {
      const nextP = Math.max(1, Math.min(totalPages, Math.round(Number(ev.target.value) || 1)));
      session.currentPage = nextP;
      scheduleAutoSave();
      render();
    });

    // Filtros
    containerEl.querySelectorAll('[data-mk-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterMode = btn.getAttribute('data-mk-filter') || 'all';
        render();
      });
    });

    // Ações em massa na página
    containerEl.querySelector('#tmsb-mk-clear-page')?.addEventListener('click', () => {
      const p = getCurrentPageObj();
      (p.segments || []).forEach((s) => { s.tag = 'none'; });
      scheduleAutoSave();
      render();
      onToast(`Página ${p.pageNumber} desmarcada.`);
    });

    containerEl.querySelector('#tmsb-mk-mark-rest-body')?.addEventListener('click', () => {
      const p = getCurrentPageObj();
      const bodyTag = getDefaultBodyTagForKind(session.kind);
      let changed = 0;
      (p.segments || []).forEach((s) => {
        if (!s.tag || s.tag === 'none') {
          s.tag = bodyTag;
          changed += 1;
        }
      });
      scheduleAutoSave();
      render();
      onToast(`${changed} ${Number(changed)===1?'bloco':'blocos'} marcados nesta página.`);
    });

    containerEl.querySelector('#tmsb-mk-auto-page')?.addEventListener('click', () => {
      const p = getCurrentPageObj();
      const rawText = (p.segments || []).map((s) => s.text).join('\n');
      const [marked] = autoMarkPagesOffline([{ pageNumber: p.pageNumber, text: rawText }], session.kind);
      if (marked && Array.isArray(marked.segments)) {
        p.segments = marked.segments;
        scheduleAutoSave();
        render();
        onToast(`Pré-marcação off-line aplicada na página ${p.pageNumber}.`);
      }
    });

    containerEl.querySelector('#tmsb-mk-auto-all')?.addEventListener('click', () => {
      const rawList = session.pages.map((p) => ({
        pageNumber: p.pageNumber,
        text: (p.segments || []).map((s) => s.text).join('\n')
      }));
      session.pages = autoMarkPagesOffline(rawList, session.kind);
      scheduleAutoSave({ immediate: true });
      render();
      onToast('Pré-marcação off-line reaplicada em todo o documento.');
    });

    // Clique em segmentos (pinta ou desmarca; respeita seleção de texto ativa)
    containerEl.querySelectorAll('[data-mk-seg-idx]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('button')) return;
        const sel = window.getSelection ? window.getSelection() : null;
        if (sel && !sel.isCollapsed && String(sel.toString() || '').trim().length > 0) {
          return; // Usuário está selecionando trecho para usar "Marcar seleção"
        }
        const idx = Number(el.getAttribute('data-mk-seg-idx'));
        const p = getCurrentPageObj();
        const seg = p.segments[idx];
        if (!seg) return;
        seg.tag = seg.tag === activeTag ? 'none' : activeTag;
        scheduleAutoSave();
        render();
      });
    });

    // Marcar apenas trecho selecionado
    containerEl.querySelectorAll('[data-mk-split-idx]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const idx = Number(btn.getAttribute('data-mk-split-idx'));
        if (!applySelectionSplit(idx)) {
          onToast('Selecione primeiro um trecho do texto dentro deste bloco.');
        }
      });
    });

    // Unir com o bloco seguinte
    containerEl.querySelectorAll('[data-mk-merge-idx]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const idx = Number(btn.getAttribute('data-mk-merge-idx'));
        const p = getCurrentPageObj();
        if (idx >= 0 && idx < p.segments.length - 1) {
          p.segments[idx].text = `${p.segments[idx].text} ${p.segments[idx + 1].text}`.replace(/\s+/g, ' ').trim();
          p.segments.splice(idx + 1, 1);
          scheduleAutoSave();
          render();
        }
      });
    });

    // Voltar e Construir Módulo
    containerEl.querySelector('#tmsb-mk-back-btn')?.addEventListener('click', () => {
      scheduleAutoSave({ immediate: true });
      onBackToSetup();
    });

    containerEl.querySelector('#tmsb-mk-build-btn')?.addEventListener('click', async () => {
      if (building) return;
      building = true;
      render();
      try {
        scheduleAutoSave({ immediate: true });
        const compiled = compileMarkedPagesToEntries(session.pages, session.kind);
        if (!compiled.entries.length) {
          onToast('Nenhum registro válido gerado pelas marcações. Confira se marcou Livro/Capítulo/Versículo ou Termo/Explicação.');
          building = false;
          render();
          return;
        }
        await onBuildFromMarkup(compiled, session);
      } catch (err) {
        onToast((err && err.message) || 'Erro ao construir módulo pelas marcações.');
      } finally {
        building = false;
        if (!destroyed) render();
      }
    });
  }

  render();

  return {
    destroy() {
      destroyed = true;
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      saveMarkupSession(session).catch(() => {});
    },
    refresh() {
      render();
    }
  };
}

// FIM tools-mysword-markup-view.js
