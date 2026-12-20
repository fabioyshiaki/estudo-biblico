/**
 * Visualizador do BibCrit em português (módulo BibCrit_PT_ARC.ebapp),
 * ponto 11, item 1: tradução offline pt-BR no padrão ARC, sem tradução
 * em tempo de execução. Fonte: Jossifresben/BibCrit (análises Apache-2.0;
 * corpora com licenças mistas no manifesto do módulo).
 *
 * Recursos exibidos:
 * - Cartões de colação crítica e comparação entre testemunhas manuscritas/textuais.
 * - Texto já em português no módulo; original inglês só para auditoria.
 * - Navegação direta para referências bíblicas associadas.
 * - Mensagem limpa quando não há colação registrada para o versículo/capítulo atual.
 */

import { formatReference } from '../core/canon.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  clearBibCritCache,
  getBibCritVerseBundle,
  buildBibCritAiGroundingText
} from '../formats/bibcrit-service.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMultilineHtml(str) {
  return escapeHtml(str).replace(/\n/g, '<br>');
}

export function ensureBibCritPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-bibcrit-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-bibcrit-styles';
  st.textContent = `
    .mac-bc-card {
      padding: 11px 12px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid #c2410c;
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .mac-bc-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: #c2410c;
      color: #ffffff;
      font-size: 10px;
      font-weight: 800;
      line-height: 1.45;
      white-space: nowrap;
    }
    .mac-bc-badge--pt {
      background: #059669;
    }
    .mac-bc-wit-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 6px;
    }
    .mac-bc-wit-box {
      padding: 7px 9px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mac-bc-wit-code {
      font-size: 10.6px;
      font-weight: 800;
      color: #c2410c;
    }
    .mac-bc-wit-txt {
      font-size: 12.6px;
      font-weight: 600;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .mac-btn--bc {
      background: #c2410c;
      border-color: #c2410c;
      color: #ffffff;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia BibCrit dentro do painel Texto Original.
 */
export function createBibCritPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensureBibCritPanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    loading: false,
    error: '',
    bundle: null,
  };

  let loadSeq = 0;

  async function load({
    dbInfo = null,
    targetBook = null,
    targetChapter = null,
    targetVerse = null,
    preserveSelection = false
  } = {}) {
    const seq = ++loadSeq;

    if (dbInfo) state.dbInfo = dbInfo;
    if (targetBook !== null) state.viewBook = Number(targetBook) || state.viewBook;
    if (targetChapter !== null) state.viewChapter = Number(targetChapter) || state.viewChapter;
    if (targetVerse !== null) state.viewVerse = Number(targetVerse) || state.viewVerse;

    onScopeChange({
      viewBook: state.viewBook,
      viewChapter: state.viewChapter,
      viewVerse: state.viewVerse
    });

    state.loading = true;
    state.error = '';
    onRender();

    try {
      const res = await getBibCritVerseBundle(
        state.viewBook,
        state.viewChapter,
        state.viewVerse
      );
      if (seq !== loadSeq) return;
      state.bundle = res;
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar o módulo BibCrit em português.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearBibCritCache();
    await load({
      dbInfo: state.dbInfo,
      targetBook: state.viewBook,
      targetChapter: state.viewChapter,
      targetVerse: state.viewVerse,
      preserveSelection
    });
  }

  async function buildAiGrounding() {
    return buildBibCritAiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    const cnt = bnd && bnd.matchScope !== 'none' && Array.isArray(bnd.collations)
      ? bnd.collations.length
      : 0;
    return `Jossifresben • BibCrit (Colação Crítica)${cnt ? ` • ${cnt} ${Number(cnt)===1?'registro':'registros'}` : ''}`;
  }

  function getActiveRefLabel() {
    return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function hasDataForAi() {
    return Boolean(
      state.bundle &&
      state.bundle.available &&
      state.bundle.matchScope !== 'none' &&
      Array.isArray(state.bundle.collations) &&
      state.bundle.collations.length > 0
    );
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando o módulo BibCrit em português...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar BibCrit</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return `<div class="mac-card"><div class="mac-card-title">Módulo não instalado</div><div style="color:var(--text-muted);">${escapeHtml(bnd && bnd.missingMessage ? bnd.missingMessage : 'Falta o módulo BibCrit_PT_ARC.ebapp no tablet.')}</div></div>`;
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#c2410c';
    // Sem caixa de cabeçalho: nome da fonte já está na pílula escolhida;
    // autoria/licença ficam em Fontes instaladas (menu de três pontos).
    const bannerHtml = '';

    if (bnd.matchScope === 'none' || !Array.isArray(bnd.collations) || !bnd.collations.length) {
      return `
        ${bannerHtml}
        <section class="mac-card">
          <div class="mac-card-title">Nenhuma colação crítica registrada para ${escapeHtml(bnd.refPt)}</div>
          <div style="color:var(--text-muted);">
            O módulo <strong>BibCrit em português</strong> não possui registros de colação para ${escapeHtml(bnd.bookNamePt)} ${state.viewChapter}. Quando houver dados disponíveis, a etiqueta <strong>BibCrit</strong> aparecerá automaticamente ao lado do versículo.
          </div>
        </section>
      `;
    }

    const scopeNote = bnd.matchScope === 'chapter'
      ? `Sem registro exato no versículo ${state.viewVerse}; exibindo colações do capítulo ${state.viewChapter}:`
      : `Colações críticas registradas para ${escapeHtml(bnd.refPt)}:`;

    const itemsHtml = bnd.collations.map((item) => {
      const showingPt = true;
      const witHtml = Array.isArray(item.witnesses) && item.witnesses.length
        ? `
          <div class="mac-bc-wit-grid">
            ${item.witnesses.map((w) => `
              <div class="mac-bc-wit-box">
                <span class="mac-bc-wit-code">${escapeHtml(w.code)} • ${escapeHtml(w.labelPt)}</span>
                <span class="mac-bc-wit-txt">${escapeHtml(w.readingText)}</span>
                ${w.notaPt ? `<span style="font-size:11.2px;color:var(--text-muted);">${escapeHtml(w.notaPt)}</span>` : ''}
              </div>
            `).join('')}
          </div>
        `
        : '';

      return `
        <article class="mac-bc-card">
          <div class="mac-card-head">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="mac-bc-badge">${escapeHtml(item.categoryPt)}</span>
              <strong style="font-size:13.8px;">${escapeHtml(item.title)}</strong>
              ${showingPt ? '<span class="mac-bc-badge mac-bc-badge--pt">PT-BR</span>' : ''}
            </div>
            <span style="font-size:11.4px;font-weight:700;color:var(--text-muted);">${escapeHtml(item.refPt)}</span>
          </div>

          ${item.summaryDisplay ? `<div style="font-size:12.6px;line-height:1.5;">${formatMultilineHtml(item.summaryDisplay)}</div>` : ''}
          ${item.summarySecondary ? `<div class="mac-orig-sub">Original: ${escapeHtml(item.summarySecondary)}</div>` : ''}

          ${witHtml}

          <div class="mac-btn-row">
            ${item.book >= 1 && item.book <= 66 && typeof onNavigateVerse === 'function' ? `
              <button type="button" class="mac-btn mac-btn--sm" data-bc-jump="${item.book}:${item.chapter}:${item.verse}">
                Ir para ${escapeHtml(item.refPt)}
              </button>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');

    return `
      ${bannerHtml}


      <section class="mac-card">
        <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(scopeNote)}</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${itemsHtml}
        </div>
      </section>
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('[data-bc-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-bc-jump') || '').split(':').map(Number);
        if (!jb || !jc || typeof onNavigateVerse !== 'function') return;
        onNavigateVerse({ book: jb, chapter: jc, verse: jv || 1 });
      });
    });
  }

  return {
    state,
    load,
    reload,
    renderBodyHtml,
    bindEvents,
    buildAiGrounding,
    getHeaderSubtitle,
    getActiveRefLabel,
    hasDataForAi
  };
}

// FIM bibcrit-panel-view.js
