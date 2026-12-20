/**
 * Aba embutida "Literário" do Estúdio Visual como plugin próprio (lote A24b).
 * Corpos idênticos aos que viviam dentro de visual-studio-modal.js;
 * o estado compartilhado do modal entra pelo objeto `host`
 * (getters/setters sobre as mesmas variáveis — nenhuma chave, valor
 * salvo ou comportamento muda).
 * Contrato: mount() monta no #vs-body; buildControlsHtml/bindControls
 * são os controles da 2ª caixa; run() (re)executa a análise;
 * cleanup() cancela a execução em andamento; registerTopControls/
 * syncTopControls delegam à ponte da barra superior do modal.
 * Entrada: host do modal. Saída: objeto da aba. Erro: tratado dentro
 * das próprias funções, em pt-BR, como antes da extração.
 */
import { ensureLiteraryDivisionsLoaded } from '../formats/canon-literary-divisions.js';
import { buildCanonXrayData } from '../formats/canon-xray-analytics.js';
import { parseInlinePassageRefs, renderInlinePassageBox } from './inline-passage-preview.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { buildXrayBookDetailHtml, buildXrayGenreBarHtml, buildXrayShelfHtml, buildXraySummaryCardsHtml } from './visual-studio-xray.js';

export function createXrayTab(host) {
  function buildXrayControlsHtml() {
    return `
      <section class="vs-card">
        <div style="font-size:12px;font-weight:700;color:var(--text-muted);">Tamanho da barra por</div>
        <div class="vs-card-head">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${host.xraySizeMetric === 'chars' ? ' is-active' : ''}" data-xray-metric="chars">Caracteres</button>
            <button type="button" class="vs-chip-btn${host.xraySizeMetric === 'verses' ? ' is-active' : ''}" data-xray-metric="verses">Versículos</button>
            <button type="button" class="vs-chip-btn${host.xraySizeMetric === 'places' ? ' is-active' : ''}" data-xray-metric="places">Locais</button>
          </div>
        </div>
        <div style="font-size:12px;font-weight:700;color:var(--text-muted);">Livros e ordem</div>
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${host.xrayTestament === 'all' ? ' is-active' : ''}" data-xray-testament="all">Todos</button>
            <button type="button" class="vs-chip-btn${host.xrayTestament === 'AT' ? ' is-active' : ''}" data-xray-testament="AT">AT (39)</button>
            <button type="button" class="vs-chip-btn${host.xrayTestament === 'NT' ? ' is-active' : ''}" data-xray-testament="NT">NT (27)</button>
          </div>
          <select class="vs-select" id="vs-xray-sel-sort" aria-label="Ordenar os livros">
            <option value="canon" ${host.xraySortBy === 'canon' ? 'selected' : ''}>Ordem Canônica</option>
            <option value="chars" ${host.xraySortBy === 'chars' ? 'selected' : ''}>Mais Caracteres</option>
            <option value="verses" ${host.xraySortBy === 'verses' ? 'selected' : ''}>Mais Versículos</option>
            <option value="chapters" ${host.xraySortBy === 'chapters' ? 'selected' : ''}>Mais Capítulos</option>
            <option value="places" ${host.xraySortBy === 'places' ? 'selected' : ''}>Mais Locais</option>
            <option value="genre" ${host.xraySortBy === 'genre' ? 'selected' : ''}>Por Gênero</option>
          </select>
        </div>
      </section>`;
  }

  function buildXrayResultsHtml() {
    if (host.xrayLoading) return '<section class="vs-progress-box"><div style="font-weight:700;">Montando a estante literária…</div></section>';
    if (host.xrayError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(host.xrayError)}</div></section>`;
    if (!host.currentXrayData) return '';
    const selObj = host.xraySelectedBook ? (host.currentXrayData.allBooks || []).find((b) => b.book === host.xraySelectedBook) || null : null;
    const metricHint = host.xraySizeMetric === 'chars' ? 'por caracteres' : (host.xraySizeMetric === 'places' ? 'por locais' : 'por versículos');
    return `
      ${buildXraySummaryCardsHtml(host.currentXrayData)}
      <section class="vs-card"><div class="vs-card-title">Distribuição por Gênero Literário</div>${buildXrayGenreBarHtml(host.currentXrayData, { activeGenre: host.xrayGenre, sizeMetric: host.xraySizeMetric })}</section>
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Estante Proporcional (${host.currentXrayData.books.length} ${host.currentXrayData.books.length === 1 ? 'livro' : 'livros'})</span>
          <span style="font-size:12.5px;color:var(--text-muted);">${metricHint}</span>
        </div>
        ${buildXrayShelfHtml(host.currentXrayData, { selectedBook: host.xraySelectedBook, sizeMetric: host.xraySizeMetric })}
      </section>
      <div id="vs-xray-detail-slot">${selObj ? buildXrayBookDetailHtml(selObj) : ''}</div>`;
  }

  function renderXrayResultsOnly() {
    if (host.destroyed || host.activeHubTab !== 'xray') return;
    const slot = host.bodyEl && host.bodyEl.querySelector('#vs-xray-results-slot');
    if (!slot) { host.renderBody(); return; }
    slot.innerHTML = buildXrayResultsHtml();
    bindXrayResultsEvents(slot);
    host.syncHeaderSubtitle();
    host.applyPendingScrollIfAny();
  }

  function bindXrayControlsEvents(scopeRoot = host.bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-xray-testament]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-xray-testament') || 'all';
      if (t === host.xrayTestament) return;
      host.xrayTestament = t;
      host.xrayActiveSectionKey = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
      runXrayAnalysis();
    }));
    scopeRoot.querySelector('#vs-xray-sel-sort')?.addEventListener('change', (ev) => {
      host.xraySortBy = ev.target.value || 'canon';
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runXrayAnalysis();
    });
    scopeRoot.querySelectorAll('[data-xray-metric]').forEach((btn) => btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-xray-metric') || 'chars';
      if (m === host.xraySizeMetric) return;
      host.xraySizeMetric = m;
      host.persistStudioState();
      host.refreshActiveControlsUi();
      renderXrayResultsOnly();
    }));
  }

  function bindXrayResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      const genreEl = ev.target.closest('[data-xray-genre]');
      if (genreEl) {
        const g = genreEl.getAttribute('data-xray-genre') || 'all';
        host.xrayGenre = host.xrayGenre === g ? 'all' : g;
        host.xrayActiveSectionKey = '';
        host.persistStudioState();
        runXrayAnalysis();
        return;
      }
      const bookBtn = ev.target.closest('[data-xray-book]');
      if (bookBtn) {
        const b = Number(bookBtn.getAttribute('data-xray-book')) || 0;
        host.xraySelectedBook = host.xraySelectedBook === b ? 0 : b;
        host.xrayActiveSectionKey = '';
        host.persistStudioState();
        renderXrayResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-xray-close-detail')) {
        host.xraySelectedBook = 0;
        host.xrayActiveSectionKey = '';
        host.persistStudioState();
        renderXrayResultsOnly();
        return;
      }
      const openBookBtn = ev.target.closest('[data-xray-open-book]');
      if (openBookBtn) {
        host.navigateFromPlugin({ book: Number(openBookBtn.getAttribute('data-xray-open-book')), chapter: 1, verse: 1 });
        return;
      }
      const jumpBtn = ev.target.closest('[data-xray-jump]');
      if (jumpBtn) {
        const inlineHost = container.querySelector('#vs-xray-inline-host');
        const key = jumpBtn.getAttribute('data-xray-key') || '';
        const refText = jumpBtn.getAttribute('data-xray-ref') || '';
        const title = jumpBtn.getAttribute('data-xray-title') || refText;
        const subtitle = jumpBtn.getAttribute('data-xray-sub') || '';
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-xray-jump') || '').split(':').map(Number);

        if (!inlineHost) {
          host.navigateFromPlugin({ book, chapter, verse });
          return;
        }

        if (host.xrayActiveSectionKey && host.xrayActiveSectionKey === key) {
          host.xrayActiveSectionKey = '';
          inlineHost.innerHTML = '';
          container.querySelectorAll('[data-xray-key]').forEach((b) => b.classList.remove('is-active'));
          return;
        }

        host.xrayActiveSectionKey = key;
        container.querySelectorAll('[data-xray-key]').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-xray-key') === host.xrayActiveSectionKey);
        });

        const parsed = parseInlinePassageRefs(refText);
        const refsPayload = parsed.length
          ? refText
          : (book > 0 ? [{ book, chapter: chapter || 1, verse: verse || 1, label: refText }] : []);

        renderInlinePassageBox(inlineHost, {
          title,
          subtitle,
          refs: refsPayload,
          preferredBiblePath: host.selectedBiblePath,
          onNavigateVerse: host.navigateFromPlugin,
          onClose: () => {
            host.xrayActiveSectionKey = '';
            container.querySelectorAll('[data-xray-key]').forEach((b) => b.classList.remove('is-active'));
          }
        });

        window.requestAnimationFrame(() => {
          inlineHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        return;
      }
      const openWordsBtn = ev.target.closest('[data-xray-open-words]');
      if (openWordsBtn) {
        host.jumpToWordsForBook(Number(openWordsBtn.getAttribute('data-xray-open-words')));
        return;
      }
      const openArcsBtn = ev.target.closest('[data-xray-open-arcs]');
      if (openArcsBtn) {
        host.jumpToArcsForBook(Number(openArcsBtn.getAttribute('data-xray-open-arcs')));
      }
    };
  }

  async function runXrayAnalysis() {
    if (host.destroyed) return;
    const seq = ++host.xrayRunSeq;
    host.xrayLoading = true; host.xrayError = ''; renderXrayResultsOnly();
    try {
      await ensureLiteraryDivisionsLoaded();
      const data = await buildCanonXrayData({ sortBy: host.xraySortBy, filterTestament: host.xrayTestament, filterGenre: host.xrayGenre });
      if (host.destroyed || seq !== host.xrayRunSeq) return;
      host.xrayLoading = false; host.currentXrayData = data; renderXrayResultsOnly();
    } catch (err) {
      if (host.destroyed || seq !== host.xrayRunSeq) return;
      host.xrayLoading = false; host.xrayError = err && err.message ? err.message : 'Erro ao montar estante literária.'; renderXrayResultsOnly();
    }
  }

  function mount() {
      host.bodyEl.innerHTML = `${host.docked ? '' : buildXrayControlsHtml()}<div id="vs-xray-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildXrayResultsHtml()}</div>`;
      if (!host.docked) bindXrayControlsEvents(host.bodyEl);
      bindXrayResultsEvents(host.bodyEl.querySelector('#vs-xray-results-slot'));
      return;
        
  }

  return {
    buildXrayControlsHtml,
    buildXrayResultsHtml,
    renderXrayResultsOnly,
    bindXrayControlsEvents,
    bindXrayResultsEvents,
    runXrayAnalysis,
    mount,
    cleanup: () => host.cancelActiveXrayRun(),
    registerTopControls: (provider) => host.createPluginTopControlsBridge('xray').registerTopControls(provider),
    syncTopControls: (opts) => host.createPluginTopControlsBridge('xray').syncTopControls(opts)
  };
}
