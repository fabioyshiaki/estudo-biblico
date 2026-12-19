/**
 * Estúdio Visual → Genealogia dos Comentários (Item 27 do plano das
 * 24 ferramentas, 19/12/2026).
 *
 * Linhagens de dependência/reutilização entre os comentários
 * instalados no versículo (+ citações patrísticas): agrupa obras que
 * compartilham a mesma base textual para não contar 10 concordâncias
 * quando 9 derivam da primeira. Toque numa ligação mostra os trechos
 * semelhantes lado a lado com sobreposições destacadas; toque numa
 * obra mostra título, fonte, ano/idioma quando a base informa e o
 * trecho dela. Progresso contável da leitura das obras.
 *
 * Aviso permanente: semelhança textual indica possível reutilização
 * ou fonte comum — não prova cópia direta. Selos: semelhanças =
 * Fato; dependência direta = Inferência; linhagem = Modelo.
 * Sem popup; rolagem infinita com "Fim da lista"; versão de
 * comparação escolhível para o texto do versículo.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  buildCommentaryGenealogy, normalizeGenealogyText,
  GENEALOGY_MAX_WORKS, GENEALOGY_DEFAULT_THRESHOLD
} from '../formats/commentary-genealogy-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'genealogia-comentarios';
const PAGE_SIZE = 12;
const LINEAGE_COLORS = ['#1457d9', '#b87333', '#1e9e3a', '#7b2cbf', '#ee6c00', '#0097a7'];

export function renderCommentaryGenealogyTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    book: Number(opts.initialBook) || 59,
    chapter: Number(opts.initialChapter) || 2,
    verse: Number(opts.initialVerse) || 24,
    threshold: GENEALOGY_DEFAULT_THRESHOLD,
    includeCatena: true,
    sourceFilter: '',
    busy: false, progress: null, error: '', errorDetail: '',
    result: null, visible: PAGE_SIZE,
    selectedLink: null, selectedWorkId: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    verseText: null
  };
  // EE-7b: passagem/filtros/ligação selecionada/resultado
  // preservados ao sair e voltar na mesma abertura.
  const preserved = preservedViewState('vs-genealogia-comentarios');
  const incomingKey = `${Number(opts.initialBook) || 0}:${Number(opts.initialChapter) || 0}:${Number(opts.initialVerse) || 0}`;
  const canRestore = Boolean(preserved.snapshot && preserved.incomingKey === incomingKey);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false; state.progress = null;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  const restoredResult = canRestore && Boolean(state.result);
  function savePreserved() {
    preserved.incomingKey = incomingKey;
    preserved.snapshot = {
      book: state.book, chapter: state.chapter, verse: state.verse,
      threshold: state.threshold, includeCatena: state.includeCatena,
      sourceFilter: state.sourceFilter, result: state.result,
      visible: state.visible, selectedLink: state.selectedLink,
      selectedWorkId: state.selectedWorkId, verseText: state.verseText
    };
  }
  let destroyed = false;
  let runSeq = 0;

  async function loadVerseText() {
    state.verseText = null;
    if (!state.comparisonPath) return;
    const text = await readVersePlainText(
      state.comparisonPath, state.book, state.chapter, state.verse).catch(() => '');
    if (!destroyed) { state.verseText = text || ''; render(); }
  }

  async function run() {
    const seq = ++runSeq;
    state.busy = true; state.error = ''; state.errorDetail = '';
    state.progress = null; state.selectedLink = null; state.selectedWorkId = '';
    render();
    try {
      const result = await buildCommentaryGenealogy(state.book, state.chapter, state.verse, {
        threshold: state.threshold,
        includeCatena: state.includeCatena,
        onProgress: (progress) => {
          if (destroyed || seq !== runSeq) return;
          state.progress = progress;
          render();
        }
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      state.visible = PAGE_SIZE;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = String((err && err.message)
        || 'Não foi possível comparar os comentários agora.');
      state.errorDetail = state.error;
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false; state.progress = null; render();
      }
    }
    loadVerseText();
  }

  function workById(id) {
    return state.result ? state.result.works.find((w) => w.id === id) : null;
  }

  function highlightShared(text, sharedPhrases) {
    let html = esc(text.slice(0, 1400));
    (sharedPhrases || []).slice(0, 4).forEach((phrase) => {
      const words = phrase.split(' ');
      if (words.length < 3) return;
      const pattern = new RegExp(
        words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-zA-Z0-9À-ÿ]+'),
        'i');
      html = html.replace(pattern, (found) => `<mark>${found}</mark>`);
    });
    return html;
  }

  function linkDetailHtml(link) {
    const a = workById(link.aId);
    const b = workById(link.bId);
    if (!a || !b) return '';
    const pct = Math.round(link.similarity * 100);
    return `<section class="ev-card" style="border-left-color:#6d28d9;">
      <div class="ev-card-head">
        <span class="ev-title">Trechos semelhantes lado a lado</span>
        <span>${renderEvidenceBadge('Fato')} similaridade ${pct}%</span>
      </div>
      <p class="ev-muted" style="margin:0;">Frases de 5 palavras compartilhadas (destacadas):
        ${link.sharedPhrases.length ? esc(link.sharedPhrases.join(' · ')) : 'nenhuma acima do corte de exibição'}.
        ${link.sharedRefs.length ? `Referências em comum: ${esc(link.sharedRefs.join(', '))}.` : ''}
        ${link.sharedStrongs.length ? `Strong em comum: ${esc(link.sharedStrongs.join(', '))}.` : ''}
        Dependência direta é ${renderEvidenceBadge('Inferência')} — semelhança não prova cópia.</p>
      <div class="ev-grid">
        ${[a, b].map((work) => `
          <section class="ev-card">
            <span class="ev-cat">${work.source === 'patristica' ? 'Patrística' : 'Comentário instalado'}${work.year ? ` · ${work.year}` : ''}</span>
            <span class="ev-title">${esc(work.title)}</span>
            <p class="ev-verse" style="margin:0;">${highlightShared(work.text, link.sharedPhrases)}${work.text.length > 1400 ? '…' : ''}</p>
          </section>`).join('')}
      </div>
    </section>`;
  }

  function workDetailHtml(work) {
    const links = state.result.links.filter(
      (l) => l.aId === work.id || l.bId === work.id);
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">${esc(work.title)}</span>
        <span>${renderEvidenceBadge('Fato')}</span>
      </div>
      <p class="ev-muted" style="margin:0;">
        ${work.fullTitle ? `Título/obra: ${esc(work.fullTitle)}. ` : ''}
        Fonte: ${work.source === 'patristica' ? 'CatenaPatristica (citação antiga)' : 'comentário instalado no aparelho'}.
        ${work.year ? `Ano informado: ${work.year}. ` : 'Ano não informado na base. '}
        ${work.language ? `Idioma: ${esc(work.language)}. ` : ''}
        ${links.length} ligação(ões) de semelhança nesta análise.</p>
      <p class="ev-verse" style="margin:0;">${esc(work.text.slice(0, 1400))}${work.text.length > 1400 ? '…' : ''}</p>
    </section>`;
  }

  function bodyHtml() {
    if (state.busy) {
      const p = state.progress;
      return renderStatusBox({
        kind: 'loading', title: 'Comparando os comentários…',
        message: p
          ? `Lendo obra ${p.done} de ${p.total}${p.title ? ` (${p.title})` : ''} e calculando semelhanças.`
          : 'Lendo o versículo nos comentários instalados e calculando semelhanças.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Genealogia indisponível',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-cg-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    if (!result.works.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma obra com texto neste versículo',
        message: result.totalModules
          ? `Li ${result.totalModules} comentário(s) instalado(s); nenhum trouxe texto aproveitável `
            + `em ${formatReference(state.book, state.chapter, state.verse)}. Tente outro versículo.`
          : 'Nenhum comentário instalado no aparelho para comparar. Instale comentários e tente de novo.'
      });
    }
    const lineages = result.lineages
      .map((lineage) => ({
        ...lineage,
        members: state.sourceFilter
          ? lineage.members.filter((m) => m.source === state.sourceFilter)
          : lineage.members
      }))
      .filter((lineage) => lineage.members.length);
    const visibleLineages = lineages.slice(0, state.visible);
    const selectedWork = state.selectedWorkId ? workById(state.selectedWorkId) : null;
    const multi = result.lineages.filter((l) => l.size > 1).length;
    return `
      <p class="ev-note"><strong>Aviso:</strong> semelhança textual indica possível reutilização
        ou fonte comum — não prova cópia direta. Cálculo local sobre os comentários instalados
        (teto de ${GENEALOGY_MAX_WORKS} obras por análise${result.capped ? ', atingido aqui' : ''});
        nenhum módulo pré-computado é exigido.</p>
      ${state.verseText ? `<section class="ev-card"><div class="ev-verse">
        <strong>${esc(formatReference(state.book, state.chapter, state.verse))}</strong>
        ${esc(state.verseText)}</div></section>` : ''}
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${result.lineages.length} linhagem(ns) em ${result.works.length} obra(s)</span>
          <span>${renderEvidenceBadge('Modelo')}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${multi} linhagem(ns) com mais de uma obra;
          ${result.withoutText} comentário(s) sem texto neste versículo ficaram fora;
          ${result.catenaTotal ? `catena traz ${result.catenaTotal} citação(ões) no versículo (primeiras incluídas).` : 'sem citações da catena incluídas.'}
          Limiar de semelhança: ${Math.round(state.threshold * 100)}% (n-gramas de 5 palavras, Jaccard).
          Período/idioma/conclusão só filtram quando a base informa — por isso o filtro é por fonte.</p>
        <div class="ev-row" role="group" aria-label="Filtrar por fonte">
          ${[['', 'Todas as fontes'], ['comentario', 'Comentários'], ['patristica', 'Patrística']].map(([id, label]) => `
            <button type="button" class="ev-chip${state.sourceFilter === id ? ' is-active' : ''}"
              data-cg-source="${id}">${esc(label)}</button>`).join('')}
        </div>
      </section>
      ${visibleLineages.map((lineage, idx) => {
        const color = LINEAGE_COLORS[idx % LINEAGE_COLORS.length];
        const lineageLinks = result.links.filter((link) => {
          const ids = new Set(lineage.members.map((m) => m.id));
          return ids.has(link.aId) && ids.has(link.bId);
        });
        return `<section class="ev-card" style="border-left-color:${color};">
          <div class="ev-card-head">
            <span class="ev-cat" style="color:${color};">Linhagem ${idx + 1} · ${lineage.members.length} obra(s)</span>
            <span>${renderEvidenceBadge('Modelo')}</span>
          </div>
          <div class="ev-row">
            ${lineage.members.map((work) => `
              <button type="button" class="ev-chip${state.selectedWorkId === work.id ? ' is-active' : ''}"
                data-cg-work="${esc(work.id)}">${esc(work.title)}${work.year ? ` (${work.year})` : ''}</button>`).join('')}
          </div>
          ${lineageLinks.length ? `<div style="display:flex;flex-direction:column;gap:6px;">
            ${lineageLinks.map((link, linkIdx) => {
              const a = workById(link.aId); const b = workById(link.bId);
              return `<button type="button" class="ev-chip" data-cg-link="${esc(link.aId)}|${esc(link.bId)}"
                style="text-align:left;">
                ${esc(a ? a.title : '')} ↔ ${esc(b ? b.title : '')} · similaridade ${Math.round(link.similarity * 100)}%
                ${link.sharedRefs.length ? `· ${link.sharedRefs.length} referência(s) em comum` : ''}
                — ver trechos lado a lado</button>`;
            }).join('')}
          </div>` : '<p class="ev-muted" style="margin:0;">Obra sozinha nesta linhagem (sem semelhança acima do limiar).</p>'}
        </section>`;
      }).join('')}
      ${state.visible < lineages.length
        ? buildAutoLoadSentinelHtml({ id: 'cg-sentinel', text: 'Carregando mais linhagens…' })
        : renderEndOfList()}
      ${state.selectedLink ? linkDetailHtml(state.selectedLink) : ''}
      ${selectedWork ? workDetailHtml(selectedWork) : ''}
      <div data-accordion-group="genealogia-comentarios" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Como as linhagens são calculadas',
          summary: 'método transparente',
          bodyHtml: `<p class="ev-muted" style="margin:0;">Cada obra vira um conjunto de frases de 5 palavras
            (normalizadas, sem acento/caixa). Dois textos ligam quando a semelhança de Jaccard passa do limiar
            escolhido — ou metade dele com 3+ referências capítulo:versículo em comum. Linhagem é o grupo
            ligado por essas pontes (${renderEvidenceBadge('Modelo')}); as frases e referências compartilhadas
            são ${renderEvidenceBadge('Fato')}; quem copiou quem continua ${renderEvidenceBadge('Inferência')}.
            Traduções diferentes da mesma obra e citações bíblicas longas em comum inflam a semelhança — confira os trechos.</p>`
        })}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Comentários instalados no aparelho', license: 'texto lido somente leitura, nada é alterado' },
        { label: 'CatenaPatristica', license: 'traduções em domínio público, quando incluída' }
      ])}`;
  }

  function controlsHtml() {
    return `
      <div class="ev-row">
        <button type="button" class="ev-chip" data-cg-recipe="tg224">Tg 2:24 — fé e obras</button>
        <button type="button" class="ev-chip" data-cg-recipe="rm51">Rm 5:1</button>
        <button type="button" class="ev-chip" data-cg-recipe="jo11">Jo 1:1</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:10px;">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-cg="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" type="number" min="1" data-cg="chapter" value="${state.chapter}"></label>
        <label class="ev-field"><span>Versículo</span>
          <input class="ev-input" type="number" min="1" data-cg="verse" value="${state.verse}"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão do versículo' })}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-top:10px;">
        <label class="ev-field"><span>Limiar de semelhança: ${Math.round(state.threshold * 100)}%</span>
          <input class="ev-input" type="range" min="3" max="40" step="1" data-cg="threshold"
            value="${Math.round(state.threshold * 100)}" aria-label="Limiar de semelhança"></label>
        <label class="ev-field"><span>Catena patrística</span>
          <select class="ev-select" data-cg="catena" aria-label="Incluir catena">
            <option value="1"${state.includeCatena ? ' selected' : ''}>Incluir citações antigas</option>
            <option value="0"${!state.includeCatena ? ' selected' : ''}>Só comentários instalados</option>
          </select></label>
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-cg-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Comparando…' : 'Comparar comentários'}</button>
      </div>`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Quem reutiliza quem neste versículo — para não contar dez concordâncias quando nove derivam da primeira.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Quem reutiliza quem neste versículo — para não contar
          dez concordâncias quando nove derivam da primeira.
          ${renderEvidenceBadge('Fato')} semelhanças · ${renderEvidenceBadge('Inferência')} dependência direta ·
          ${renderEvidenceBadge('Modelo')} linhagens.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-cg-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-cg-recipe');
        if (recipe === 'rm51') { state.book = 45; state.chapter = 5; state.verse = 1; }
        else if (recipe === 'jo11') { state.book = 43; state.chapter = 1; state.verse = 1; }
        else { state.book = 59; state.chapter = 2; state.verse = 24; }
        run();
      });
    });
    root.querySelector('[data-cg="book"]')?.addEventListener('change', (ev) => {
      state.book = Math.max(1, Number(ev.target.value) || 59);
    });
    root.querySelector('[data-cg="chapter"]')?.addEventListener('change', (ev) => {
      state.chapter = Math.max(1, Number(ev.target.value) || 1);
    });
    root.querySelector('[data-cg="verse"]')?.addEventListener('change', (ev) => {
      state.verse = Math.max(1, Number(ev.target.value) || 1);
    });
    root.querySelector('[data-cg="threshold"]')?.addEventListener('change', (ev) => {
      state.threshold = Math.max(0.03, Math.min(0.4, Number(ev.target.value) / 100));
      run();
    });
    root.querySelector('[data-cg="catena"]')?.addEventListener('change', (ev) => {
      state.includeCatena = ev.target.value === '1';
    });
    root.querySelectorAll('[data-cg-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      loadVerseText();
      render();
    });
  }

  function bindBody(root) {
    root.querySelectorAll('[data-cg-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    root.querySelectorAll('[data-cg-source]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sourceFilter = btn.getAttribute('data-cg-source') || '';
        state.visible = PAGE_SIZE;
        render();
      });
    });
    root.querySelectorAll('[data-cg-work]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cg-work') || '';
        state.selectedWorkId = state.selectedWorkId === id ? '' : id;
        render();
      });
    });
    root.querySelectorAll('[data-cg-link]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [aId, bId] = String(btn.getAttribute('data-cg-link') || '').split('|');
        const link = state.result && state.result.links.find(
          (l) => l.aId === aId && l.bId === bId);
        state.selectedLink = state.selectedLink === link ? null : link;
        render();
      });
    });
    const sentinel = root.querySelector('#cg-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(container, '#cg-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      });
    }
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Genealogia dos Comentários',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => run()
    });
  }
  render();
  if (!restoredResult) run();
  return () => { savePreserved(); destroyed = true; runSeq += 1; };
}
