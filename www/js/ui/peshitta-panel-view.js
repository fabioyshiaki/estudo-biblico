/**
 * Visualizador Dedicado para a base `etcbc_peshitta.db` (Peshitta Siríaca — ETCBC).
 * Fonte única e isolada: ETCBC/peshitta (Vrije Universiteit Amsterdam — CC BY-NC 4.0).
 *
 * Recursos exibidos:
 * - Texto completo em Siríaco (RTL) + linha de transliteração legível / transcrição ETCBC.
 * - Cartão de tradução PT-BR sob demanda (salvo permanentemente em `longtext` no IndexedDB).
 * - Faixa interlinear RTL clicável com inspeção palavra por palavra, testemunha manuscrita (`witness`)
 *   e busca de ocorrências em toda a Peshitta (incluindo livros deuterocanónicos).
 */

import { formatReference } from '../core/canon.js';
import { eventBus, EVENTS } from '../core/events.js';
import { hasGeminiApiKey } from '../ai/gemini-config.js';
import {
  clearPeshittaCache,
  getEtcbcPeshittaVerseBundle,
  searchEtcbcPeshittaOccurrences,
  buildEtcbcPeshittaAiGroundingText
} from '../formats/peshitta-service.js';
import { translatePeshittaVerseOnDemand } from '../ai/macula-ai-translator.js';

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

export function ensurePeshittaPanelStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('macula-peshitta-styles')) return;

  const st = document.createElement('style');
  st.id = 'macula-peshitta-styles';
  st.textContent = `
    .mac-pesh-fulltext {
      padding: 11px 13px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #ffffff);
      direction: rtl;
      text-align: right;
      font-size: 23px;
      line-height: 1.9;
      color: var(--text-main, #1f2328);
      user-select: text;
    }
    .mac-pesh-translit-line {
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px dashed var(--border, rgba(31, 35, 40, 0.15));
      direction: ltr;
      text-align: left;
      font-size: 12.6px;
      line-height: 1.5;
      color: var(--text-muted, #5a616a);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .mac-pesh-tr-box {
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid rgba(147, 51, 234, 0.3);
      background: rgba(147, 51, 234, 0.05);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.6px;
      line-height: 1.55;
      color: var(--text-main, #1f2328);
    }
    .mac-btn--pesh {
      background: #9333ea;
      border-color: #9333ea;
      color: #ffffff;
    }
    .mac-pesh-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: #9333ea;
      color: #ffffff;
      font-size: 10px;
      font-weight: 800;
      line-height: 1.45;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Cria o controlador isolado da guia Peshitta Siríaca (ETCBC) dentro do painel Texto Original.
 */
export function createPeshittaPanelController({
  book = 1,
  chapter = 1,
  verse = 1,
  onRender = () => {},
  onScopeChange = () => {},
  onLookupDictionary = null,
  onNavigateVerse = null,
  onClosePanel = () => {}
} = {}) {
  ensurePeshittaPanelStyles();

  const state = {
    dbInfo: null,
    viewBook: Number(book) || 1,
    viewChapter: Number(chapter) || 1,
    viewVerse: Number(verse) || 1,
    loading: false,
    error: '',
    bundle: null,
    selectedTokenIdx: 0,
    occState: { label: '', loading: false, items: null },
    trBusy: false,
    trStatus: '',
    trError: ''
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
    const prevIdx = state.selectedTokenIdx;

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
    if (!preserveSelection) {
      state.occState = { label: '', loading: false, items: null };
      state.trStatus = '';
      state.trError = '';
    }
    onRender();

    try {
      const res = await getEtcbcPeshittaVerseBundle(
        state.viewBook,
        state.viewChapter,
        state.viewVerse
      );
      if (seq !== loadSeq) return;
      state.bundle = res;
      const tokLen = (res && Array.isArray(res.tokens)) ? res.tokens.length : 0;
      state.selectedTokenIdx = preserveSelection && prevIdx < tokLen ? prevIdx : 0;
    } catch (err) {
      if (seq !== loadSeq) return;
      state.error = (err && err.message) || 'Falha ao consultar etcbc_peshitta.db.';
      state.bundle = null;
    } finally {
      if (seq === loadSeq) {
        state.loading = false;
        onRender();
      }
    }
  }

  async function reload({ preserveSelection = true } = {}) {
    clearPeshittaCache();
    await load({
      dbInfo: state.dbInfo,
      targetBook: state.viewBook,
      targetChapter: state.viewChapter,
      targetVerse: state.viewVerse,
      preserveSelection
    });
  }

  async function handleTranslateVerse({ forceRetranslate = false } = {}) {
    const bnd = state.bundle;
    if (!bnd || !bnd.hasVerse || state.trBusy) return;
    if (!hasGeminiApiKey()) {
      state.trError = 'Configure sua chave gratuita em Configurações → IA para traduzir a Peshitta Siríaca.';
      state.trStatus = '';
      onRender();
      return;
    }

    state.trBusy = true;
    state.trError = '';
    state.trStatus = `Traduzindo ${bnd.refPt} (Siríaco → PT-BR)...`;
    onRender();

    try {
      const res = await translatePeshittaVerseOnDemand({
        book: bnd.book,
        chapter: bnd.chapter,
        verse: bnd.verse,
        refPt: bnd.refPt,
        textSyriac: bnd.textSyriac,
        textEtcbc: bnd.textEtcbc,
        tokens: bnd.tokens,
        forceRetranslate
      });
      state.trStatus = res.fromCache
        ? 'Tradução já estava salva no cache off-line.'
        : `Versículo siríaco traduzido e salvo permanentemente (${res.modelId || 'Gemini'}).`;
      eventBus.emit(EVENTS.TOAST, `Peshitta ${bnd.refPt} salva em PT-BR no cache off-line.`);
      await reload({ preserveSelection: true });
    } catch (err) {
      state.trError = (err && err.message) || 'Falha ao traduzir o versículo da Peshitta.';
      state.trStatus = '';
    } finally {
      state.trBusy = false;
      onRender();
    }
  }

  async function loadOccurrences(filter, label) {
    state.occState = { label, loading: true, items: [] };
    onRender();
    try {
      const items = await searchEtcbcPeshittaOccurrences({ ...filter, limit: 100 });
      state.occState = { label, loading: false, items };
      onRender();
    } catch (err) {
      state.occState = { label, loading: false, items: [] };
      onRender();
    }
  }

  async function buildAiGrounding() {
    return buildEtcbcPeshittaAiGroundingText(state.viewBook, state.viewChapter, state.viewVerse);
  }

  function getHeaderSubtitle() {
    const bnd = state.bundle;
    if (bnd && bnd.available) {
      const witPart = bnd.witness ? ` • Ms. ${bnd.witness}` : '';
      const countPart = bnd.tokens && bnd.tokens.length ? ` • ${bnd.tokens.length} palavra(s)` : '';
      return `ETCBC • Peshitta Siríaca (AT)${witPart}${countPart}`;
    }
    return 'ETCBC • Peshitta Siríaca (AT Text-Fabric)';
  }

  function getActiveRefLabel() {
    if (state.viewBook >= 1 && state.viewBook <= 66) {
      return formatReference(state.viewBook, state.viewChapter, state.viewVerse);
    }
    if (state.bundle && state.bundle.bookNamePt) {
      return `${state.bundle.bookNamePt} ${state.viewChapter}:${state.viewVerse}`;
    }
    return `Livro ${state.viewBook} ${state.viewChapter}:${state.viewVerse}`;
  }

  function hasDataForAi() {
    return Boolean(
      state.bundle &&
      state.bundle.available &&
      Array.isArray(state.bundle.tokens) &&
      state.bundle.tokens.length > 0
    );
  }

  function renderBodyHtml() {
    if (state.loading) {
      return '<div class="mac-card" style="text-align:center;padding:24px;">Consultando Peshitta Siríaca (ETCBC) off-line...</div>';
    }
    if (state.error) {
      return `<div class="mac-card"><div class="mac-card-title" style="color:#b91c1c;">Erro ao consultar Peshitta</div><div style="color:var(--text-muted);">${escapeHtml(state.error)}</div></div>`;
    }
    const bnd = state.bundle;
    if (!bnd || !bnd.available) {
      return '<div class="mac-card">Base <code>etcbc_peshitta.db</code> não disponível no momento.</div>';
    }

    const col = (state.dbInfo && state.dbInfo.accentColor) || '#9333ea';
    const isDeviated =
      state.viewBook !== (Number(book) || 1) ||
      state.viewChapter !== (Number(chapter) || 1) ||
      state.viewVerse !== (Number(verse) || 1);

    const bannerHtml = `
      <div class="mac-ext-banner" style="--src-col:${escapeHtml(col)};">
        <div class="mac-ext-banner-head">
          <span class="mac-ext-banner-title">
            ${escapeHtml(bnd.displayName)} • ${escapeHtml(bnd.refPt)}
          </span>
          ${isDeviated ? `<button type="button" class="mac-btn mac-btn--sm" id="pesh-back-origin">Voltar para ${escapeHtml(formatReference(book, chapter, verse))}</button>` : ''}
        </div>
        <div class="mac-ext-banner-meta">
          <strong>Autoria isolada:</strong> ${escapeHtml(bnd.author)} • <strong>Licença:</strong> ${escapeHtml(bnd.license)}${bnd.witness ? ` • <strong>Testemunha:</strong> ${escapeHtml(bnd.witness)}` : ''}
        </div>
      </div>
    `;

    if (!bnd.bookCovered) {
      return `
        ${bannerHtml}
        <div class="mac-card">
          <div class="mac-card-title">Livro não presente na Peshitta Siríaca (AT)</div>
          <div style="color:var(--text-muted);">
            A base <strong>ETCBC/peshitta</strong> cobre os livros do Antigo Testamento e escritos deuterocanónicos da tradição siríaca.
          </div>
        </div>
      `;
    }

    if (!bnd.hasVerse || !bnd.tokens.length) {
      const nearby = Array.isArray(bnd.nearbyVerses) ? bnd.nearbyVerses : [];
      const closest = nearby.filter((vn) => Math.abs(vn - state.viewVerse) <= 5).slice(0, 12);
      const jumpList = closest.length ? closest : nearby.slice(0, 15);
      return `
        ${bannerHtml}
        <div class="mac-card">
          <div class="mac-card-title">Versículo ${state.viewChapter}:${state.viewVerse} não encontrado nesta numeração da Peshitta</div>
          <div style="color:var(--text-muted);">
            A numeração de versículos da Peshitta Siríaca pode divergir em alguns capítulos (especialmente Salmos e Profetas).
          </div>
          ${jumpList.length ? `
            <div class="mac-ext-vjump-row">
              ${jumpList.map((vn) => `<button type="button" class="mac-btn mac-btn--sm" data-pesh-v="${vn}">v. ${vn}</button>`).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }

    const tokens = bnd.tokens;
    const tok = tokens[state.selectedTokenIdx] || tokens[0];
    const showTranslationBox = bnd.translationDisplayMode !== 'orig';

    const trBoxHtml = `
      <div class="mac-pesh-tr-box">
        <div class="mac-card-head">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="font-size:11.2px;font-weight:800;text-transform:uppercase;color:#7e22ce;">
              Tradução &amp; Glossário Siríaco (PT-BR)
            </span>
            ${bnd.isTranslatedPt && showTranslationBox ? '<span class="mac-pesh-badge">PT-BR</span>' : ''}
          </div>
          <button type="button"
            class="mac-btn mac-btn--sm${bnd.isTranslatedPt ? '' : ' mac-btn--pesh'}"
            id="pesh-btn-translate"
            ${state.trBusy ? 'disabled' : ''}>
            ${state.trBusy
              ? 'Traduzindo...'
              : (bnd.isTranslatedPt ? 'Retraduzir' : 'Traduzir versículo (PT-BR)')}
          </button>
        </div>
        ${state.trStatus ? `<div style="font-size:12px;font-weight:700;color:#7e22ce;">${escapeHtml(state.trStatus)}</div>` : ''}
        ${state.trError ? `<div style="font-size:12px;font-weight:700;color:#b91c1c;">${escapeHtml(state.trError)}</div>` : ''}
        ${bnd.isTranslatedPt && showTranslationBox
          ? `<div>${formatMultilineHtml(bnd.translationPt)}</div>`
          : `<div style="font-size:12px;color:var(--text-muted);">
               ${bnd.isTranslatedPt
                 ? 'Modo Original ativo (altere para PT-BR ou Ambos em Traduzir PT-BR para exibir a tradução salva).'
                 : 'Toque em "Traduzir versículo (PT-BR)" para traduzir o siríaco e o glossário palavra por palavra e salvar off-line.'}
             </div>`}
      </div>
    `;

    const kvItems = [
      { k: 'Forma Siríaca', v: tok.surfaceSyr },
      { k: 'Transliteração Académica', v: tok.translit || '—' },
      { k: 'Transcrição ETCBC', v: tok.surfaceEtcbc || '—' },
      { k: 'Testemunha / Manuscrito', v: tok.witness || bnd.witness || '—' }
    ];
    if (tok.lemma) kvItems.push({ k: 'Lema', v: tok.lemma });
    if (tok.root) kvItems.push({ k: 'Raiz Semítica', v: tok.root });
    if (tok.pos) kvItems.push({ k: 'Classe Gramatical', v: tok.pos });
    if (tok.glossDisplay || tok.glossEn) {
      kvItems.push({ k: 'Glosa', v: tok.glossCombined || tok.glossDisplay || tok.glossEn });
    }

    const occHtml = state.occState.loading || Array.isArray(state.occState.items)
      ? `
        <section class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências na Peshitta: ${escapeHtml(state.occState.label)}</span>
            <button type="button" class="mac-btn mac-btn--sm" id="pesh-close-occ">&times;</button>
          </div>
          ${state.occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências em etcbc_peshitta.db...</div>'
            : (state.occState.items && state.occState.items.length
                ? `<div class="mac-occ-list">${state.occState.items.map((it) => `
                    <button type="button" class="mac-occ-item" data-pesh-jump="${it.book}:${it.chapter}:${it.verse}">
                      <span><strong>${escapeHtml(it.refPt)}</strong>${it.book >= 100 ? ' <em>(Peshitta)</em>' : ''} • ${escapeHtml(it.surfaceSyr)}</span>
                      <span style="color:var(--text-muted);font-size:11.4px;">${escapeHtml(it.translit || it.surfaceEtcbc || '')}</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma ocorrência encontrada na Peshitta.</div>')}
        </section>
      `
      : '';

    return `
      ${bannerHtml}

      <div class="mac-pesh-fulltext">
        <div>${escapeHtml(bnd.textSyriac)}</div>
        ${bnd.textTranslit ? `<div class="mac-pesh-translit-line">${escapeHtml(bnd.textTranslit)}</div>` : ''}
      </div>

      ${trBoxHtml}

      <div class="mac-orig-box is-rtl">
        ${tokens.map((t, idx) => {
          const isSel = idx === state.selectedTokenIdx;
          const subTxt = t.glossDisplay || t.translit || t.surfaceEtcbc;
          return `
            <button type="button"
              class="mac-tok-chip${isSel ? ' is-selected' : ''}"
              data-pesh-tok-idx="${idx}"
              title="${escapeHtml(`${t.surfaceSyr}${t.translit ? ` (${t.translit})` : ''}`)}">
              <span class="mac-tok-surf">${escapeHtml(t.surfaceSyr)}</span>
              ${subTxt ? `<span class="mac-tok-gloss">${escapeHtml(subTxt)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <section class="mac-card mac-card--accent" style="border-color:${escapeHtml(col)};">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:20px;">${escapeHtml(tok.surfaceSyr)}</span>
            ${tok.translit ? `<div style="font-size:12px;color:${escapeHtml(col)};font-weight:700;">${escapeHtml(tok.translit)} (${escapeHtml(tok.surfaceEtcbc)})</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Palavra ${state.selectedTokenIdx + 1}/${tokens.length}</span>
        </div>

        <div class="mac-kv-grid">
          ${kvItems.map((kv) => `
            <div class="mac-kv">
              <span class="mac-kv-k">${escapeHtml(kv.k)}</span>
              <span class="mac-kv-v">${escapeHtml(kv.v)}</span>
            </div>
          `).join('')}
        </div>

        <div class="mac-btn-row">
          ${tok.surfaceEtcbc ? `<button type="button" class="mac-btn mac-btn--pesh" id="pesh-btn-occ-etcbc">Ocorrências na Peshitta (${escapeHtml(tok.translit || tok.surfaceEtcbc)})</button>` : ''}
          ${tok.surfaceSyr && typeof onLookupDictionary === 'function' ? `<button type="button" class="mac-btn" data-pesh-dict="${escapeHtml(tok.surfaceSyr)}">Buscar no Dicionário</button>` : ''}
        </div>
      </section>

      ${occHtml}
    `;
  }

  function bindEvents(rootEl) {
    if (!rootEl) return;

    rootEl.querySelector('#pesh-back-origin')?.addEventListener('click', () => {
      load({
        targetBook: Number(book) || 1,
        targetChapter: Number(chapter) || 1,
        targetVerse: Number(verse) || 1,
        preserveSelection: false
      });
    });

    rootEl.querySelectorAll('[data-pesh-v]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextV = Number(btn.getAttribute('data-pesh-v')) || 1;
        load({
          targetBook: state.viewBook,
          targetChapter: state.viewChapter,
          targetVerse: nextV,
          preserveSelection: false
        });
      });
    });

    rootEl.querySelector('#pesh-btn-translate')?.addEventListener('click', () => {
      const bnd = state.bundle;
      handleTranslateVerse({ forceRetranslate: Boolean(bnd && bnd.isTranslatedPt) });
    });

    rootEl.querySelectorAll('[data-pesh-tok-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTokenIdx = Number(btn.getAttribute('data-pesh-tok-idx')) || 0;
        state.occState = { label: '', loading: false, items: null };
        onRender();
      });
    });

    const curTok = (state.bundle && Array.isArray(state.bundle.tokens))
      ? state.bundle.tokens[state.selectedTokenIdx]
      : null;

    rootEl.querySelector('#pesh-btn-occ-etcbc')?.addEventListener('click', () => {
      if (curTok && curTok.surfaceEtcbc) {
        loadOccurrences(
          { surfaceEtcbc: curTok.surfaceEtcbc },
          `${curTok.surfaceSyr} (${curTok.translit || curTok.surfaceEtcbc})`
        );
      }
    });

    rootEl.querySelector('#pesh-close-occ')?.addEventListener('click', () => {
      state.occState = { label: '', loading: false, items: null };
      onRender();
    });

    rootEl.querySelectorAll('[data-pesh-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-pesh-dict') || '';
        if (!term || typeof onLookupDictionary !== 'function') return;
        onClosePanel();
        onLookupDictionary(term, { moduleHint: '', originVerse: state.viewVerse });
      });
    });

    rootEl.querySelectorAll('[data-pesh-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [jb, jc, jv] = (btn.getAttribute('data-pesh-jump') || '').split(':').map(Number);
        if (!jb || !jc) return;
        if (jb >= 100 || typeof onNavigateVerse !== 'function') {
          load({ targetBook: jb, targetChapter: jc, targetVerse: jv || 1, preserveSelection: false });
          return;
        }
        onClosePanel();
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

// FIM peshitta-panel-view.js
