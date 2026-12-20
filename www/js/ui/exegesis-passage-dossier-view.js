/**
 * Exegese → Dossiê da Passagem (N11 do Lote 12, Fase 2,
 * 19/12/2026).
 *
 * Monta, 100% offline e sem IA, um dossiê do intervalo de
 * versículos a partir das fontes locais: texto na versão de
 * comparação escolhida, perícope, referências cruzadas,
 * palavras-chave do Texto Original, notas/marcações do
 * próprio usuário, Catena Patrística e Biblioteca (consulta
 * rápida). Seções escolhíveis, grupos nascendo fechados com
 * contagem, selos Fato/Modelo, erro por seção sem derrubar
 * as outras. "Criar Estudo a partir deste Dossiê" grava um
 * Estudo novo editável e abre no editor; "Copiar texto"
 * copia o dossiê em texto puro. Sem popup: referência abre
 * pela regra do painel (onNavigateVerse).
 */
import { formatReference, getChapterMaxVerse } from '../core/canon.js';
import {
  collectPassageDossier, buildDossierText, buildDossierHtml,
  DOSSIER_SECTIONS
} from '../formats/passage-dossier-service.js';
import {
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  getSelectedComparisonBiblePath, getComparisonBibleLabel
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import {
  loadRichStudiesMerged, saveRichStudies, createStudyDoc
} from './word-editor/word-io.js';

const SCOPE = 'dossie-passagem';

// Dossiê montado e escolhas sobrevivem a sair da tela (seguir uma
// referência e voltar remonta a vista): estado em nível de módulo,
// como a Harpa. Mudar intervalo/versão/passagem NÃO apaga o dossiê
// montado — ele continua visível com a referência dele até remontar.
const preserved = {
  book: 0, chapter: 0, startVerse: 0, endVerse: 0,
  dossier: null, openGroups: [], scrollTop: 0
};
const SECTIONS_KEY = 'gobible_dossie_secoes_v1';

function loadSections() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SECTIONS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) {
      return new Set(saved.filter((id) => DOSSIER_SECTIONS.some(([s]) => s === id)));
    }
  } catch (err) { /* padrão abaixo */ }
  return new Set(DOSSIER_SECTIONS.map(([id]) => id));
}

export function mountExegesisPassageDossierView({
  containerEl, book = 45, chapter = 8, verse = 1,
  onNavigateVerse = null, onOpenResource = null, onToast = () => {}
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  let destroyed = false;
  let runSeq = 0;
  const hasPreserved = Boolean(preserved.dossier);
  const state = {
    book: hasPreserved ? preserved.book : (Number(book) || 45),
    chapter: hasPreserved ? preserved.chapter : (Number(chapter) || 1),
    startVerse: hasPreserved ? preserved.startVerse : (Number(verse) || 1),
    endVerse: hasPreserved ? preserved.endVerse : Math.min((Number(verse) || 1) + 7,
      getChapterMaxVerse(Number(book) || 45, Number(chapter) || 1) || (Number(verse) || 1)),
    sections: loadSections(),
    busy: false, dossier: preserved.dossier, error: '', errorDetail: '',
    openGroups: new Set(preserved.openGroups)
  };

  function preserve() {
    preserved.book = state.book;
    preserved.chapter = state.chapter;
    preserved.startVerse = state.startVerse;
    preserved.endVerse = state.endVerse;
    preserved.dossier = state.dossier;
    preserved.openGroups = [...state.openGroups];
    preserved.scrollTop = captureEvScroll(containerEl);
  }

  function refLabel() {
    return state.startVerse === state.endVerse
      ? formatReference(state.book, state.chapter, state.startVerse)
      : `${formatReference(state.book, state.chapter, state.startVerse)}–${state.endVerse}`;
  }

  function controlsHtml() {
    const maxVerse = getChapterMaxVerse(state.book, state.chapter) || 176;
    return `
      <div class="ev-row">
        <label class="ev-field" style="width:110px;"><span>Versículo inicial</span>
          <input class="ev-input" data-doss-start="1" type="number" min="1" max="${maxVerse}"
            value="${state.startVerse}" aria-label="Versículo inicial"></label>
        <label class="ev-field" style="width:110px;"><span>Versículo final</span>
          <input class="ev-input" data-doss-end="1" type="number" min="1" max="${maxVerse}"
            value="${state.endVerse}" aria-label="Versículo final"></label>
        <div style="flex:1;min-width:220px;">
          ${renderComparisonBibleSelectHtml(SCOPE)}
        </div>
        <button type="button" class="ev-btn" data-doss-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Montando…' : 'Montar Dossiê'}</button>
      </div>
      <div class="ev-row" style="margin-top:8px;">
        <span class="ev-muted">Seções:</span>
        ${DOSSIER_SECTIONS.map(([id, label]) => `
          <button type="button" class="ev-chip${state.sections.has(id) ? ' is-active' : ''}"
            data-doss-section="${id}" aria-pressed="${state.sections.has(id)}">${esc(label)}</button>`).join('')}
      </div>
      <p class="ev-muted" style="margin-top:8px;">Dossiê de <strong>${esc(refLabel())}</strong>,
        montado só com fontes já instaladas no aparelho — sem IA e sem internet.
        Livro e capítulo mudam na 2.ª caixa da barra superior.</p>`;
  }

  function sectionBody(section) {
    if (section.error) {
      return `<p class="ev-muted" style="margin:0;">${esc(section.error)}</p>`;
    }
    const items = section.items || [];
    if (!items.length && !(section.marks || []).length) {
      return `<p class="ev-muted" style="margin:0;">${esc(section.note || 'Nada nesta seção para o intervalo.')}</p>`;
    }
    let cards = '';
    if (section.id === 'texto') {
      cards = items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-verse"><strong>${item.verse}.</strong> ${esc(item.text)}</div>
      </article>`).join('');
    } else if (section.id === 'pericope') {
      cards = items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-title">${esc(item.titulo)}</div>
        <div class="ev-muted">${esc(item.inicio)} – ${esc(item.fim)} · fonte: ${esc(item.fonte)}</div>
      </article>`).join('');
    } else if (section.id === 'referencias') {
      cards = `<div class="ev-grid">${items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-card-head">
          ${renderPassagePill(item.book, item.startChapter, item.startVerse, item.label)}
          <span class="ev-badge">${item.votes} ${item.votes === 1 ? 'voto' : 'votos'}</span>
        </div>
        <div class="ev-muted">a partir de v. ${item.fromVerses.join(', ')} · ${esc(item.testament)}</div>
      </article>`).join('')}</div>`;
    } else if (section.id === 'palavras') {
      cards = `<div class="ev-grid">${items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-card-head">
          <span class="ev-original"${item.isRtl ? ' dir="rtl"' : ''}>${esc(item.lemma)}</span>
          ${item.strong ? `<span class="ev-badge">${esc(item.strong)}</span>` : ''}
        </div>
        <div class="ev-muted">${esc([item.translit, item.gloss || item.posPt].filter(Boolean).join(' · '))}</div>
        <div class="ev-muted">${item.total} ${item.total === 1 ? 'ocorrência' : 'ocorrências'} no Texto Original · no intervalo: v. ${item.verses.join(', ')}</div>
      </article>`).join('')}</div>`;
    } else if (section.id === 'notas') {
      cards = items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-card-head"><span class="ev-title">${esc(item.title)}</span>
          <span class="ev-badge">${esc(item.where)}</span></div>
        ${item.excerpt ? `<div class="ev-verse">${esc(item.excerpt)}</div>` : ''}
      </article>`).join('')
        + (section.marks || []).map((mark) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
          <div class="ev-muted">Marcação no v. ${mark.verse}${mark.quote ? `: “${esc(mark.quote)}”` : ''}</div>
        </article>`).join('');
    } else if (section.id === 'catena') {
      cards = items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-card-head"><span class="ev-title">${esc(item.autor)}${item.ano ? ` (${item.ano})` : ''}</span></div>
        <div class="ev-muted">${esc(item.obra)}</div>
        <div class="ev-verse">${esc(item.excerpt)}</div>
        ${item.licenca ? `<div class="ev-muted">${esc(item.licenca)}</div>` : ''}
      </article>`).join('');
    } else if (section.id === 'biblioteca') {
      cards = items.map((item) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);min-width:0;">
        <div class="ev-title">${esc(item.title)}</div>
        ${item.author ? `<div class="ev-muted">${esc(item.author)}</div>` : ''}
        ${item.excerpt ? `<div class="ev-verse">${esc(item.excerpt)}</div>` : ''}
        ${item.path ? `<div class="ev-row"><button type="button" class="ev-btn ghost small"
          data-doss-book="${esc(item.path)}">Abrir livro</button></div>` : ''}
      </article>`).join('');
    }
    return `${cards}
      ${section.note ? `<p class="ev-note">${esc(section.note)}</p>` : ''}`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: `Montando o dossiê de ${refLabel()}`,
        message: 'Consultando as fontes locais em paralelo…'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível montar o dossiê',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    if (!state.dossier) {
      return renderStatusBox({
        kind: 'empty', title: 'Um dossiê, só com o que já está no aparelho',
        message: 'Escolha o intervalo e as seções e toque em Montar Dossiê: texto, perícope, referências, palavras-chave, suas notas, Catena e Biblioteca reunidos para virar Estudo editável. Nada é gerado por IA.'
      });
    }
    const d = state.dossier;
    const groups = d.sections.map((section) => {
      const count = (section.items || []).length + (section.marks || []).length;
      return renderCollapsibleGroup({
        id: `doss-group-${section.id}`,
        title: section.title,
        summary: section.error ? 'não lida' : `${count} ${count === 1 ? 'item' : 'itens'}`,
        bodyHtml: `<p class="ev-muted">
          ${section.id === 'referencias' || section.id === 'pericope'
            ? 'organização das fontes, não conclusão' : 'lido da fonte indicada'}</p>
          ${sectionBody(section)}`,
        open: state.openGroups.has(section.id)
      });
    }).join('');
    return `
      <div class="ev-row">
        <button type="button" class="ev-btn" data-doss-study="1">Criar Estudo a partir deste Dossiê</button>
        <button type="button" class="ev-btn ghost" data-doss-copy="1">Copiar texto</button>
      </div>
      <p class="ev-muted">Dossiê de <strong>${esc(d.refLabel)}</strong>${d.bibleLabel
        ? ` · versão de comparação: ${esc(d.bibleLabel)}` : ''}.
        ${d.refLabel !== refLabel()
          ? `Os controles estão em <strong>${esc(refLabel())}</strong> — toque em Montar Dossiê para remontar neste intervalo; o dossiê acima continua guardado até lá.`
          : 'Abra cada seção para conferir as fontes antes de citar.'}</p>
      <div data-accordion-group="dossie" style="display:flex;flex-direction:column;gap:10px;">
        ${groups}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'Texto', license: 'versão de comparação escolhida, instalada no aparelho' },
        { label: 'Referências cruzadas e Catena', license: 'módulos locais instalados' },
        { label: 'Notas e marcações', license: 'seus registros, só neste aparelho' }
      ])}`;
  }

  let firstRender = true;
  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bind(containerEl);
    preserve();
  }

  async function run() {
    if (state.busy) return;
    if (!state.sections.size) {
      onToast('Escolha pelo menos uma seção do dossiê.');
      return;
    }
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    render();
    try {
      const dossier = await collectPassageDossier({
        book: state.book, chapter: state.chapter,
        startVerse: state.startVerse, endVerse: state.endVerse,
        biblePath: getSelectedComparisonBiblePath(SCOPE),
        bibleLabel: getComparisonBibleLabel(SCOPE),
        sections: [...state.sections]
      });
      if (destroyed || seq !== runSeq) return;
      state.dossier = dossier;
      state.openGroups = new Set(['texto']);
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.dossier = null;
      state.error = 'Não foi possível montar o dossiê agora. Tente de novo; se continuar, copie o detalhe abaixo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  async function createStudyFromDossier() {
    if (!state.dossier) return;
    const studies = await loadRichStudiesMerged();
    const doc = createStudyDoc(`Dossiê — ${state.dossier.refLabel}`);
    doc.html = buildDossierHtml(state.dossier);
    doc.updatedAt = Date.now();
    studies.unshift(doc);
    saveRichStudies(studies);
    onToast(`Estudo "${doc.title}" criado a partir do dossiê.`);
    if (typeof onOpenResource === 'function') onOpenResource('study', doc.id);
  }

  async function copyDossier() {
    if (!state.dossier) return;
    const text = buildDossierText(state.dossier);
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (err) { copied = false; }
    onToast(copied ? 'Dossiê copiado em texto puro.'
      : 'Não foi possível copiar agora.');
  }

  function bind(root) {
    bindComparisonBibleSelect(root, SCOPE, () => {
      render();
    });
    const startInput = root.querySelector('[data-doss-start]');
    const endInput = root.querySelector('[data-doss-end]');
    startInput?.addEventListener('change', () => {
      state.startVerse = Math.max(1, Number(startInput.value) || 1);
      if (state.endVerse < state.startVerse) state.endVerse = state.startVerse;
      render();
    });
    endInput?.addEventListener('change', () => {
      state.endVerse = Math.max(state.startVerse, Number(endInput.value) || state.startVerse);
      render();
    });
    root.querySelectorAll('[data-doss-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-doss-section');
        if (state.sections.has(id)) state.sections.delete(id);
        else state.sections.add(id);
        try {
          window.localStorage.setItem(SECTIONS_KEY, JSON.stringify([...state.sections]));
        } catch (err) { /* vale na sessão */ }
        render();
      });
    });
    root.querySelector('[data-doss-run]')?.addEventListener('click', run);
    root.querySelector('[data-doss-study]')?.addEventListener('click', createStudyFromDossier);
    root.querySelector('[data-doss-copy]')?.addEventListener('click', copyDossier);
    root.querySelectorAll('details.ev-group[id^="doss-group-"]').forEach((details) => {
      details.addEventListener('toggle', () => {
        const id = details.id.replace('doss-group-', '');
        if (details.open) state.openGroups.add(id);
        else state.openGroups.delete(id);
        preserve();
      });
    });
    root.querySelectorAll('[data-doss-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('app:open-library-book', {
          detail: { bookPath: btn.getAttribute('data-doss-book'), pageNumber: 0 }
        }));
      });
    });
    if (typeof onNavigateVerse === 'function') bindPassagePills(root, onNavigateVerse);
  }

  render();
  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; },
    refresh() { render(); },
    navigateTo(book, chapter, verse) {
      const b = Number(book) || state.book;
      const c = Number(chapter) || state.chapter;
      const v = Number(verse) || 1;
      if (b === state.book && c === state.chapter &&
          v >= state.startVerse && v <= state.endVerse && state.dossier) {
        render();
        return;
      }
      state.book = b;
      state.chapter = c;
      state.startVerse = v;
      const maxVerse = getChapterMaxVerse(state.book, state.chapter) || state.startVerse;
      state.endVerse = Math.min(state.startVerse + 7, maxVerse);
      // O dossiê montado fica (com a referência dele) até remontar.
      render();
    },
    getTopbarInfo() { return {}; }
  };
}
