/**
 * Exegese → Leitor de Manuscrito (Item 10, 19/12/2026).
 * Fólio com zoom ao lado da transcrição; 4 camadas em pílulas
 * (Imagem limpa / Transcrição diplomática / Texto expandido +
 * nomina sacra / Tradução na versão escolhida); modo treino que
 * esconde a transcrição linha a linha; visível = Fato, reconstruído
 * = Inferência. Fólios PD baixados automaticamente + cache offline
 * (mesmo serviço do Item 11). Transcrição CNTR consultada quando
 * instalada. Aceite: P52 Jo 18:31–33,37–38.
 */
import {
  loadManuscriptData, ensureFoliosDownloaded
} from '../formats/manuscript-service.js';
import { cntrDoVersiculo } from '../formats/fontes-novas-service.js';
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

const SCOPE_KEY = 'leitor-manuscrito';
const preserved = preservedViewState('manuscript-reader');
const LAYERS = [
  ['imagem', 'Imagem limpa'],
  ['diplomatica', 'Transcrição diplomática'],
  ['expandido', 'Texto expandido'],
  ['traducao', 'Tradução (versão escolhida)']
];

export function mountExegesisManuscriptReaderView({
  containerEl, book = 43, chapter = 18, verse = 31,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {} };
  ensureEvidenceUiStyles();
  const state = {
    book: Number(book) || 43, chapter: Number(chapter) || 18,
    verse: Number(verse) || 31,
    data: undefined, error: '',
    folioId: preserved.folioId || 'p52-recto', layer: 'diplomatica',
    zoom: 1, training: false, revealed: 0,
    folioUrls: new Map(), download: null,
    cntr: undefined, verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;
  // Sequência da consulta CNTR: resposta lenta do fólio anterior
  // nunca sobrescreve a do fólio/passagem atual (lote A17b).
  let cntrSeq = 0;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadManuscriptData();
      selectInitialFolio();
      render();
      // EE-3: a transcrição CNTR local não espera a rede baixar as
      // imagens dos fólios; os dois correm em paralelo.
      await Promise.allSettled([downloadFolios(), loadCntr()]);
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  // Fólio inicial combinando com a passagem atual: mesmo
  // versículo, senão mesmo capítulo, senão mesmo livro, senão o
  // último fólio usado (preserved) ou o P52.
  function selectInitialFolio() {
    const folios = (state.data && state.data.folios) || [];
    if (!folios.length) return;
    const covers = (f, level) => Array.isArray(f.passagem)
      && Number(f.passagem[0]) === state.book
      && (level < 2 || Number(f.passagem[1]) === state.chapter)
      && (level < 3 || Number(f.passagem[2]) === state.verse);
    const match = folios.find((f) => covers(f, 3))
      || folios.find((f) => covers(f, 2))
      || folios.find((f) => covers(f, 1));
    if (match) state.folioId = match.id;
    else if (!folios.some((f) => f.id === state.folioId)) state.folioId = 'p52-recto';
    preserved.folioId = state.folioId;
  }

  function updateDownloadProgress() {
    const boxes = containerEl.querySelectorAll('[data-mr-progress]');
    if (!boxes.length || !state.download) return false;
    const { done, total } = state.download;
    boxes.forEach((box) => {
      const text = box.querySelector('[data-mr-progress-text]');
      if (text) {
        text.textContent = box.hasAttribute('data-mr-progress-inline')
          ? `${done} de ${total}.`
          : `${done} de ${total} — depois ficam guardados no aparelho para uso offline.`;
      }
      const bar = box.querySelector('[data-mr-progress-bar]');
      if (bar) bar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
    });
    return true;
  }

  async function downloadFolios() {
    const folios = state.data.folios || [];
    state.download = { done: 0, total: folios.length };
    render();
    const { prontos } = await ensureFoliosDownloaded(folios, (done, total) => {
      state.download = { done, total };
      // Só o marcador de progresso muda; reconstruir a tela a cada
      // imagem fazia a transcrição piscar no tablet.
      if (!destroyed && !updateDownloadProgress()) render();
    });
    state.folioUrls = prontos;
    state.download = null;
    if (!destroyed) render();
  }

  async function loadCntr() {
    const folio = currentFolio();
    if (!folio) return;
    const mySeq = ++cntrSeq;
    const [b, c, v] = folio.passagem;
    try {
      const rows = await cntrDoVersiculo(b, c, v);
      if (destroyed || mySeq !== cntrSeq) return;
      state.cntr = rows;
    } catch (err) {
      if (destroyed || mySeq !== cntrSeq) return;
      state.cntr = null;
    }
    render();
  }

  function currentFolio() {
    return (state.data.folios || []).find((f) => f.id === state.folioId)
      || (state.data.folios || [])[0];
  }

  function verseTextFor(b, c, v) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${b}|${c}|${v}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    state.verseTexts.set(key, null);
    readVersePlainText(state.comparisonPath, b, c, v)
      .then((text) => { state.verseTexts.set(key, text || ''); })
      .catch(() => { state.verseTexts.set(key, ''); })
      .finally(() => { if (!destroyed) render(); });
    return null;
  }

  function imageHtml(folio) {
    const url = state.folioUrls.get(folio.id);
    if (url) {
      return `<div style="overflow:auto;border:1px solid var(--border);border-radius:10px;">
        <img src="${esc(url)}" alt="${esc(folio.titulo)}"
          style="display:block;width:${Math.round(state.zoom * 100)}%;max-width:none;height:auto;">
      </div>
      <p class="ev-muted" style="margin:6px 0 0;">${esc(folio.titulo)} · ${esc(folio.licenca)} ·
        ${esc(folio.credito)} · guardado no aparelho para uso offline.</p>`;
    }
    if (state.download) {
      return `<p class="ev-muted" data-mr-progress data-mr-progress-inline>Baixando fólios licenciados…
        <span data-mr-progress-text>${state.download.done} de ${state.download.total}.</span></p>`;
    }
    return `<div class="ev-status is-empty"><div class="ev-status-title">Fólio ainda não baixado</div>
      <div class="ev-status-msg">Sem internet e sem cache deste fólio no aparelho.
      Conecte-se e toque em tentar de novo; depois ele fica guardado para uso offline.</div>
      <div><button type="button" class="ev-btn ghost small" data-mr-download>Tentar de novo</button></div></div>`;
  }

  function transcriptionHtml(folio) {
    const transcricao = (state.data.transcricoes || {})[folio.id];
    if (state.layer === 'imagem') {
      return `<p class="ev-muted" style="margin:0;">Camada de imagem limpa:
        leia direto no fólio, com zoom. Troque de camada para conferir a transcrição.</p>`;
    }
    if (state.layer === 'traducao') {
      const [b, c, v] = folio.passagem;
      const text = verseTextFor(b, c, v);
      return `<div class="ev-verse">${renderPassagePill(b, c, v)}
        ${text === null ? '<span class="ev-muted">carregando…</span>'
          : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>
        <p class="ev-muted" style="margin:0;">Texto na versão de comparação escolhida
        por você — tradução moderna, não leitura do fólio.</p>`;
    }
    if (!transcricao) {
      return `<p class="ev-muted" style="margin:0;">Transcrição diplomática linha a linha
        ainda não curada para este fólio — use a imagem com zoom e a camada de tradução.
        ${state.cntr && state.cntr.length
          ? 'A transcrição CNTR instalada aparece abaixo.' : ''}</p>`;
    }
    const linhas = transcricao.linhas || [];
    const visiveis = state.training ? linhas.slice(0, state.revealed) : linhas;
    return `
      ${visiveis.map((linha, i) => `<p style="margin:0;font-size:17px;line-height:1.55;">
        <span class="ev-muted">${i + 1}.</span> ${esc(linha)}</p>`).join('')}
      ${state.training && state.revealed < linhas.length
        ? `<button type="button" class="ev-btn ghost small" data-mr-reveal>
            Revelar linha ${state.revealed + 1} de ${linhas.length}</button>`
        : ''}
      ${state.layer === 'expandido'
        ? `<p class="ev-muted" style="margin:0;">Texto expandido: abreviações e
            <em>nomina sacra</em> (ex.: ΙΗΣ, ΘΣ, ΚΣ com traço por cima) lidos por extenso.
            Onde o fólio está danificado, o completado é reconstrução editorial.</p>`
        : ''}
      <p class="ev-muted" style="margin:0;">${esc(transcricao.nota || '')}
        Letra visível no fólio é ${renderEvidenceBadge('Fato')};
        letra reconstruída é ${renderEvidenceBadge('Inferência')}.</p>`;
  }

  function cntrHtml() {
    if (state.cntr === undefined) return '';
    if (!state.cntr || !state.cntr.length) {
      return `<p class="ev-muted" style="margin:0;">Transcrição CNTR: nenhuma
        testemunha transcrita instalada para esta passagem.</p>`;
    }
    return `<div class="ev-grid">
      ${state.cntr.slice(0, 8).map((row) => `<div class="ev-card">
        <span class="ev-cat">${esc(row.classe_pt || row.tipo_pt || 'CNTR')}</span>
        <span class="ev-title">${esc(row.sigla || row.testemunha || '')} ${esc(row.nome_pt || '')}</span>
        <span class="ev-muted">${esc(String(row.limpo || '').slice(0, 220))}</span>
        ${row.danificados || row.ausentes || row.supridos
          ? `<span class="ev-muted">danificados: ${esc(row.danificados || '—')} ·
              ausentes: ${esc(row.ausentes || '—')} · supridos: ${esc(row.supridos || '—')}</span>`
          : ''}
      </div>`).join('')}
    </div>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando os fólios…', message: 'Lendo o módulo MetadadosManuscritos instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-mr-retry>Tentar de novo</button>';
    }
    const folio = currentFolio();
    return `
      ${state.download ? `<section class="ev-card" data-mr-progress>
        <div class="ev-title">Baixando fólios em domínio público…</div>
        <p class="ev-muted" style="margin:0;" data-mr-progress-text>${state.download.done} de ${state.download.total}
          — depois ficam guardados no aparelho para uso offline.</p>
        <div class="ev-bar-track"><div class="ev-bar-fill" data-mr-progress-bar
          style="width:${state.download.total ? Math.round((state.download.done / state.download.total) * 100) : 0}%;"></div></div>
      </section>` : ''}
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Fólio</span>
          <span>${renderEvidenceBadge('Fato')} ${renderEvidenceBadge('Inferência')}</span></div>
        <label class="ev-field"><span>Testemunha e fólio</span>
          <select class="ev-select" data-mr-folio>
            ${(state.data.folios || []).map((f) => `<option value="${esc(f.id)}"${f.id === folio.id ? ' selected' : ''}>${esc(f.titulo)}</option>`).join('')}
          </select></label>
        <div class="ev-row">
          ${LAYERS.map(([id, label]) => `<button type="button"
            class="ev-chip${state.layer === id ? ' is-active' : ''}"
            data-mr-layer="${id}">${esc(label)}</button>`).join('')}
        </div>
        <div class="ev-row">
          <button type="button" class="ev-btn ghost small" data-mr-zoom="in">Zoom +</button>
          <button type="button" class="ev-btn ghost small" data-mr-zoom="out">Zoom −</button>
          <button type="button" class="ev-btn ghost small" data-mr-zoom="reset">Ver tudo</button>
          <button type="button" class="ev-chip${state.training ? ' is-active' : ''}"
            data-mr-training>Modo treino</button>
        </div>
        ${imageHtml(folio)}
      </section>
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">${esc(LAYERS.find(([id]) => id === state.layer)[1])}</span></div>
        ${transcriptionHtml(folio)}
      </section>
      <div data-accordion-group="leitor" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Transcrição CNTR instalada',
          summary: 'quando houver',
          bodyHtml: cntrHtml() || '<p class="ev-muted" style="margin:0;">Consultando…</p>'
        })}
        ${renderCollapsibleGroup({
          title: 'Como ler o fólio',
          summary: 'sinais e abreviações',
          bodyHtml: `<p class="ev-muted" style="margin:0;">Sem espaços nem pontuação moderna;
            <em>nomina sacra</em> abreviados com traço por cima; letras danificadas ou
            supridas pelo editor são reconstrução, não leitura — por isso o selo
            Inferência. No modo treino, tente ler cada linha antes de revelar.</p>`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Fólios', license: 'domínio público via Wikimedia Commons, crédito por fólio' },
        { label: 'Transcrição', license: 'curada (P52) e CNTR instalada quando houver' },
        { label: 'Tradução', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(containerEl);
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              <p class="ev-intro">O fólio original ao lado da transcrição, camada a camada.</p>
        <p class="ev-muted" style="margin:0;">Passagem atual: ${renderPassagePill(state.book, state.chapter, state.verse)}</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: escolha a testemunha, alterne entre imagem limpa, transcrição diplomática, texto expandido e tradução, e use o modo treino para ler linha a linha antes de revelar.
          ${renderEvidenceBadge('Fato')} letra visível no fólio · ${renderEvidenceBadge('Inferência')} letra reconstruída.</p></details>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão da camada de tradução' })}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bind(containerEl);
  }

  function bind(root) {
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.verseTexts.clear();
      render();
    });
    bindPassagePills(root, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
    const folioSel = root.querySelector('[data-mr-folio]');
    if (folioSel) folioSel.addEventListener('change', () => {
      state.folioId = folioSel.value;
      preserved.folioId = state.folioId;
      state.revealed = 0;
      state.cntr = undefined;
      render();
      loadCntr();
    });
    root.querySelectorAll('[data-mr-layer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.layer = btn.getAttribute('data-mr-layer');
        render();
      });
    });
    root.querySelectorAll('[data-mr-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mr-zoom');
        if (mode === 'in') state.zoom = Math.min(4, state.zoom * 1.4);
        else if (mode === 'out') state.zoom = Math.max(0.6, state.zoom / 1.4);
        else state.zoom = 1;
        render();
      });
    });
    const training = root.querySelector('[data-mr-training]');
    if (training) training.addEventListener('click', () => {
      state.training = !state.training;
      state.revealed = 0;
      if (state.training && state.layer === 'imagem') state.layer = 'diplomatica';
      render();
    });
    const reveal = root.querySelector('[data-mr-reveal]');
    if (reveal) reveal.addEventListener('click', () => {
      state.revealed += 1;
      render();
    });
    root.querySelectorAll('[data-mr-download]').forEach((btn) => {
      btn.addEventListener('click', downloadFolios);
    });
    const retry = root.querySelector('[data-mr-retry]');
    if (retry) retry.addEventListener('click', load);
  }

  render();
  load();
  return {
    destroy() { preserved.folioId = state.folioId; destroyed = true; cntrSeq += 1; },
    // Entrada: passagem escolhida na 2.ª caixa do Estudo.
    // Saída: passagem atual atualizada; se algum fólio cobre a
    // passagem, ele é selecionado e a transcrição CNTR recarrega
    // com guarda de sequência. Erro de consulta vira estado
    // vazio declarado da seção CNTR, nunca tela quebrada.
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      const folios = (state.data && state.data.folios) || [];
      const match = folios.find((f) => Array.isArray(f.passagem)
        && Number(f.passagem[0]) === state.book
        && Number(f.passagem[1]) === state.chapter
        && Number(f.passagem[2]) === state.verse);
      if (match && match.id !== state.folioId) {
        state.folioId = match.id;
        state.revealed = 0;
        state.cntr = undefined;
        render();
        loadCntr();
        return;
      }
      render();
    }
  };
}
