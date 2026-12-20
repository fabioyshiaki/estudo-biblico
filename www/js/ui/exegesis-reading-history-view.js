/**
 * Exegese → História da Leitura (Item 11, 19/12/2026).
 * Linha do tempo das testemunhas, ficha física (material, escribas,
 * sinais), caso do fim de Marcos com a coluna em branco do Vaticano
 * como dado (Fato) e debate sem conclusão imposta (Inferência),
 * comparação de duas testemunhas e salvar em Estudo (nota).
 * Fólios PD baixados automaticamente com progresso contável e
 * cache offline; sem rede/cache, aviso honesto com tentar de novo.
 */
import {
  loadManuscriptData, ensureFoliosDownloaded, cachedFolioUrl
} from '../formats/manuscript-service.js';
import { createNoteWithVerse } from '../formats/verse-user-data.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const SCOPE_KEY = 'historia-leitura';

export function mountExegesisReadingHistoryView({
  containerEl, book = 41, chapter = 16, verse = 8,
  onNavigateVerse = null, onOpenResource = null
} = {}) {
  if (!containerEl) return { destroy() {} };
  ensureEvidenceUiStyles();
  const state = {
    book: Number(book) || 41, chapter: Number(chapter) || 16,
    verse: Number(verse) || 8,
    data: undefined, error: '',
    selected: 'B (03)', compare: 'א (01)',
    folioUrls: new Map(), folioFalhas: [],
    download: null, savedMsg: '',
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadManuscriptData();
      render();
      await downloadFolios();
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  function updateDownloadProgress() {
    const boxes = containerEl.querySelectorAll('[data-rh-progress]');
    if (!boxes.length || !state.download) return false;
    const { done, total } = state.download;
    boxes.forEach((box) => {
      const text = box.querySelector('[data-rh-progress-text]');
      if (text) {
        text.textContent = box.hasAttribute('data-rh-progress-inline')
          ? `${done} de ${total}.`
          : `${done} de ${total} — depois ficam guardados no aparelho para uso offline.`;
      }
      const bar = box.querySelector('[data-rh-progress-bar]');
      if (bar) bar.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
    });
    return true;
  }

  async function downloadFolios() {
    const folios = state.data.folios || [];
    state.download = { done: 0, total: folios.length };
    render();
    const { prontos, falhas } = await ensureFoliosDownloaded(folios, (done, total) => {
      state.download = { done, total };
      // EE-3: só o marcador de progresso muda durante o download;
      // a tela inteira só redesenha quando ele termina.
      if (!destroyed && !updateDownloadProgress()) render();
    });
    state.folioUrls = prontos;
    state.folioFalhas = falhas;
    state.download = null;
    if (!destroyed) render();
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

  function passagesHtml(passagens) {
    return (passagens || []).map(([b, c, v]) => {
      const text = verseTextFor(b, c, v);
      return `<div class="ev-verse">${renderPassagePill(b, c, v)}
        ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
    }).join('');
  }

  function witness(sigla) {
    return state.data.testemunhas.find((t) => t.sigla === sigla)
      || state.data.testemunhas[0];
  }

  function folioHtml(folio) {
    const url = state.folioUrls.get(folio.id);
    if (url) {
      return `<figure style="margin:8px 0;">
        <img src="${esc(url)}" alt="${esc(folio.titulo)}" decoding="async"
          style="width:100%;height:auto;border-radius:10px;border:1px solid var(--border);">
        <figcaption class="ev-muted">${esc(folio.titulo)} · ${esc(folio.licenca)} ·
          ${esc(folio.credito)} · guardado no aparelho para uso offline.</figcaption>
      </figure>`;
    }
    if (state.download) {
      return `<p class="ev-muted" data-rh-progress data-rh-progress-inline>Baixando fólios licenciados…
        <span data-rh-progress-text>${state.download.done} de ${state.download.total}.</span></p>`;
    }
    return `<div style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);"><div class="ev-status-title">Fólio ainda não baixado</div>
      <div class="ev-status-msg">Sem internet e sem cache deste fólio no aparelho.
      Conecte-se e toque em tentar de novo; depois ele fica guardado para uso offline.</div>
      <div><button type="button" class="ev-btn ghost small" data-rh-download>Tentar de novo</button></div></div>`;
  }

  function fichaHtml(t) {
    const folios = (state.data.folios || []).filter((f) => f.testemunha === t.sigla);
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">${esc(t.nome)}</span>
          <span></span></div>
        <div class="ev-kv"><span>Material</span><span>${esc(t.material)}</span></div>
        <div class="ev-kv"><span>Datação estimada</span><span>${esc(t.datacao)}</span></div>
        <div class="ev-kv"><span>Produção provável</span><span>${esc(t.localProducao)}</span></div>
        <div class="ev-kv"><span>Onde está hoje</span><span>${esc(t.localAtual)}</span></div>
        <div class="ev-kv"><span>Escribas e correções</span><span>${esc(t.escribas)}</span></div>
        <p class="ev-muted" style="margin:0;"><strong>Sinais físicos:</strong> ${esc(t.sinais)}</p>
        ${folios.map(folioHtml).join('')}
        ${passagesHtml(t.passagens)}
        <div class="ev-row">
          <button type="button" class="ev-btn ghost small" data-rh-reader>Ler o manuscrito</button>
          <button type="button" class="ev-btn ghost small" data-rh-save>Salvar em Estudo</button>
        </div>
        ${state.savedMsg ? `<p class="ev-muted" style="margin:0;">${esc(state.savedMsg)}</p>` : ''}
      </section>`;
  }

  function timelineHtml() {
    const testemunhas = [...state.data.testemunhas]
      .sort((a, b) => a.anoInicio - b.anoInicio);
    const min = -200; const max = 500;
    const pct = (ano) => Math.max(0, Math.min(100, ((ano - min) / (max - min)) * 100));
    return `
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Linha do tempo das testemunhas</span>
          <span></span></div>
        <p class="ev-muted" style="margin:0;">Barra = faixa de datação estimada.
          Toque numa testemunha para a ficha física.</p>
        ${testemunhas.map((t) => `
          <button type="button" data-rh-witness="${esc(t.sigla)}" aria-pressed="${t.sigla === state.selected}"
            style="display:block;width:100%;text-align:left;background:transparent;border:0;padding:10px 0;cursor:pointer;color:var(--text-main);font:inherit;">
            <span style="display:flex;justify-content:space-between;gap:10px;">
              <strong${t.sigla === state.selected ? ' style="color:var(--accent);"' : ''}>${esc(t.sigla)} · ${esc(t.nome)}</strong>
              <span class="ev-muted">${esc(t.datacao)}</span></span>
            <span style="position:relative;display:block;height:8px;background:var(--bg-subtle);border-radius:99px;margin-top:5px;">
              <span style="position:absolute;left:${pct(t.anoInicio)}%;width:${Math.max(2, pct(t.anoFim) - pct(t.anoInicio))}%;
                height:100%;border-radius:99px;background:${t.sigla === state.selected ? 'var(--accent)' : 'var(--text-muted)'};"></span>
            </span>
          </button>`).join('')}
        <p class="ev-muted" style="margin:0;">200 a.C. ——— nascimento de Cristo ——— 500 d.C.</p>
      </section>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando as testemunhas…', message: 'Lendo o módulo MetadadosManuscritos instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-rh-retry>Tentar de novo</button>';
    }
    const selected = witness(state.selected);
    const compare = witness(state.compare);
    const caso = state.data.casoMarcos;
    const folioMarcos = (state.data.folios || []).find((f) => f.id === 'vaticano-mc16');
    return `
      ${state.download ? `<section class="ev-card" data-rh-progress>
        <div class="ev-title">Baixando fólios em domínio público…</div>
        <p class="ev-muted" style="margin:0;" data-rh-progress-text>${state.download.done} de ${state.download.total}
          — depois ficam guardados no aparelho para uso offline.</p>
        <div class="ev-bar-track"><div class="ev-bar-fill" data-rh-progress-bar
          style="width:${state.download.total ? Math.round((state.download.done / state.download.total) * 100) : 0}%;"></div></div>
      </section>` : ''}
      ${timelineHtml()}
      ${fichaHtml(selected)}
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">${esc(caso.titulo)}</span>
          <span></span></div>
        <p class="ev-muted" style="margin:0;"><strong>Dado:</strong> ${esc(caso.fato)}</p>
        ${folioMarcos ? folioHtml(folioMarcos) : ''}
        <p class="ev-muted" style="margin:0;"><strong>Debate:</strong> ${esc(caso.debate)}</p>
        ${passagesHtml(caso.passagens)}
      </section>
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Comparar duas testemunhas</span></div>
        <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <label class="ev-field"><span>Primeira</span>
            <select class="ev-select" data-rh-select="selected">
              ${state.data.testemunhas.map((t) => `<option value="${esc(t.sigla)}"${t.sigla === state.selected ? ' selected' : ''}>${esc(t.sigla)} · ${esc(t.nome)}</option>`).join('')}
            </select></label>
          <label class="ev-field"><span>Segunda</span>
            <select class="ev-select" data-rh-select="compare">
              ${state.data.testemunhas.map((t) => `<option value="${esc(t.sigla)}"${t.sigla === state.compare ? ' selected' : ''}>${esc(t.sigla)} · ${esc(t.nome)}</option>`).join('')}
            </select></label>
        </div>
        <div class="ev-grid">
          ${[selected, compare].map((t) => `<div style="display:flex;flex-direction:column;gap:5px;padding:4px 0 4px 12px;border-left:3px solid var(--border);min-width:0;">
            <span class="ev-cat">${esc(t.material)} · ${esc(t.datacao)}</span>
            <span class="ev-title">${esc(t.nome)}</span>
            <span class="ev-muted">${esc(t.sinais)}</span>
            <span class="ev-muted">Produção: ${esc(t.localProducao)} · hoje: ${esc(t.localAtual)}</span>
          </div>`).join('')}
        </div>
      </section>
      <div data-accordion-group="historia" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Lugares das testemunhas',
          summary: 'produção × hoje',
          bodyHtml: state.data.testemunhas.map((t) => `<p class="ev-muted" style="margin:0;">
            <strong>${esc(t.sigla)}</strong>: produzido em ${esc(t.localProducao)};
            hoje em ${esc(t.localAtual)}.</p>`).join('')
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Metadados', license: 'documentados, datação estimada declarada' },
        { label: 'Fólios', license: 'domínio público via Wikimedia Commons, crédito por fólio' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(containerEl);
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              <p class="ev-intro">As testemunhas como objetos: suporte, escribas, correções e sinais de uso.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: percorra a linha do tempo, abra a ficha física de cada testemunha e compare duas lado a lado.</p></details>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      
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
    root.querySelectorAll('[data-rh-witness]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selected = btn.getAttribute('data-rh-witness');
        render();
      });
    });
    root.querySelectorAll('[data-rh-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        state[sel.getAttribute('data-rh-select')] = sel.value;
        render();
      });
    });
    root.querySelectorAll('[data-rh-download]').forEach((btn) => {
      btn.addEventListener('click', downloadFolios);
    });
    root.querySelectorAll('[data-rh-reader]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof onOpenResource === 'function') onOpenResource('leitor-manuscrito');
      });
    });
    root.querySelectorAll('[data-rh-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const t = witness(state.selected);
        try {
          await createNoteWithVerse({
            title: `História da leitura — ${t.nome}`,
            comment: `${t.material}, ${t.datacao}. Produção: ${t.localProducao}. `
              + `Hoje: ${t.localAtual}. Escribas: ${t.escribas}. Sinais: ${t.sinais}`,
            book: state.book, chapter: state.chapter, verse: state.verse,
            refLabel: 'História da Leitura'
          });
          state.savedMsg = 'Salvo em Notas/Estudo.';
        } catch (err) {
          state.savedMsg = 'Não foi possível salvar agora. Tente de novo.';
        }
        render();
      });
    });
    const retry = root.querySelector('[data-rh-retry]');
    if (retry) retry.addEventListener('click', load);
  }

  render();
  load();
  return {
    destroy() { destroyed = true; },
    // Entrada: passagem escolhida na 2.ª caixa do Estudo.
    // Saída: "Salvar em Estudo" grava a nota no versículo atual
    // (não mais no versículo de quando a tela foi montada) e a
    // tela redesenha preservando testemunha/comparação/rolagem.
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      state.savedMsg = '';
      render();
    }
  };
}
