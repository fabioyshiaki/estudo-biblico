/**
 * Exegese → Laboratório de Conectivos (Item 18 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Cadeia de razões/conclusões/contrastes/finalidades do trecho
 * (perícope atual ou intervalo ajustável): conectivos destacados no
 * original, proposições em cartões ligados por setas com a relação
 * escrita, aviso onde a versão de comparação escolhida parece ter
 * omitido/fundido o conectivo (heurística declarada como Modelo) e
 * "testar leitura" com função alternativa em simulação temporária —
 * nunca altera dados salvos; "Restaurar análise original" desfaz.
 * Grupos recolhíveis fechados: comentários, Catena e LSJ/léxicos.
 * Sem popup; referência abre pela regra do painel.
 */
import { CANON_BOOKS, formatReference, getChapterMaxVerse } from '../core/canon.js';
import { store } from '../core/store.js';
import {
  analyzeConnectives, getPericopeRange, classifyTranslationPresence,
  CONNECTIVE_FUNCTIONS
} from '../formats/connectives-service.js';
import { getCatenaPage } from '../formats/catena-service.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import { ubsDicionarioPorStrong } from '../formats/fontes-novas-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills
  , captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'conectivos';

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const preserved = preservedViewState('connectives');

export function mountExegesisConnectivesView({
  containerEl,
  book = 45, chapter = 1, verse = 16,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const maxVerse = getChapterMaxVerse(book, chapter) || verse + 2;
  const state = {
    book: Number(book) || 45,
    chapterStart: Number(chapter) || 1,
    verseStart: Number(verse) || 1,
    chapterEnd: Number(chapter) || 1,
    verseEnd: Math.min(maxVerse, (Number(verse) || 1) + 2),
    pericopeTitle: '',
    busy: false, error: '', errorDetail: '', result: preserved.result || null,
    overrides: preserved.overrides || {}, selectedConnId: preserved.selectedConnId || '',
    verseTexts: new Map(), verseLoading: new Set(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    groups: {
      comentarios: { loading: false, items: null, error: '' },
      catena: { loading: false, items: null, error: '' },
      lexicos: { loading: false, items: null, error: '' }
    },
    openGroups: new Set()
  };
  let destroyed = false;
  let runSeq = 0;

  const functionOf = (conn) => state.overrides[conn.id] || conn.functionId;
  const simulating = () => Object.keys(state.overrides).length > 0;

  async function runAnalysis() {
    if (state.busy) return;
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.overrides = {};
    state.selectedConnId = '';
    render();
    try {
      const result = await analyzeConnectives({
        book: state.book,
        chapterStart: state.chapterStart,
        verseStart: state.verseStart,
        chapterEnd: state.chapterEnd,
        verseEnd: state.verseEnd
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível analisar os conectivos agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  async function usePericope() {
    const range = await getPericopeRange(state.book, state.chapterStart, state.verseStart)
      .catch(() => null);
    if (destroyed) return;
    if (!range) {
      state.error = 'Não achei a perícope deste versículo no módulo de perícopes (ele pode não estar no aparelho). Ajuste o intervalo manualmente.';
      render();
      return;
    }
    state.chapterStart = range.chapterStart;
    state.verseStart = range.verseStart;
    state.chapterEnd = range.chapterEnd;
    state.verseEnd = range.verseEnd;
    state.pericopeTitle = range.title || '';
    runAnalysis();
  }

  function verseTextFor(verse) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${verse.book}|${verse.chapter}|${verse.verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    if (!state.verseLoading.has(key)) {
      state.verseLoading.add(key);
      readVersePlainText(state.comparisonPath, verse.book, verse.chapter, verse.verse)
        .then((text) => { state.verseTexts.set(key, text || ''); })
        .catch(() => { state.verseTexts.set(key, ''); })
        .finally(() => {
          state.verseLoading.delete(key);
          if (!destroyed) render();
        });
    }
    return null;
  }

  function controlsHtml() {
    const numField = (name, label, value) => `
      <label class="ev-field"><span>${esc(label)}</span>
        <input class="ev-input" type="number" min="1" data-cn="${name}" value="${value}"></label>`;
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        <button type="button" class="ev-chip" data-cn-recipe="rm1">Romanos 1:16-18 — os três γάρ</button>
        <button type="button" class="ev-chip" data-cn-pericope="1">Usar a perícope atual</button>
        ${state.pericopeTitle ? `<span class="ev-muted">Perícope: ${esc(state.pericopeTitle)}</span>` : ''}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-cn="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        ${numField('chapterStart', 'Capítulo', state.chapterStart)}
        ${numField('verseStart', 'Do versículo', state.verseStart)}
        ${numField('verseEnd', 'Até o versículo', state.verseEnd)}
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-cn-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Analisando…' : 'Analisar conectivos'}</button>
        ${simulating() ? '<button type="button" class="ev-btn ghost" data-cn-restore="1">Restaurar análise original</button>' : ''}
      </div>`;
  }

  function highlightedOriginal(verse, connectives) {
    const connPositions = new Set(connectives
      .filter((c) => c.book === verse.book && c.chapter === verse.chapter
        && c.verse === verse.verse)
      .map((c) => c.posIdx));
    return verse.tokens
      .filter((t) => !t.isImplicit && t.surface)
      .map((t) => connPositions.has(Number(t.posIdx) || 0)
        ? `<mark>${esc(t.surface)}</mark>` : esc(t.surface))
      .join(' ');
  }

  function textBlockHtml(result) {
    const warnings = [];
    const versesHtml = result.verses.map((verse) => {
      const text = verseTextFor(verse);
      const verseConns = result.connectives.filter((c) => c.book === verse.book
        && c.chapter === verse.chapter && c.verse === verse.verse);
      verseConns.forEach((conn) => {
        if (text) {
          const check = classifyTranslationPresence(conn, text);
          if (check.status === 'possivelmente-omitido') {
            warnings.push(`${conn.lemma} (${conn.refPt}) não tem marcador visível na versão escolhida — pode ter sido omitido ou fundido na sintaxe.`);
          }
        }
      });
      return `<article class="ev-card">
        <div class="ev-card-head">${renderPassagePill(verse.book, verse.chapter, verse.verse)}
          <span>${renderEvidenceBadge('Fato')}</span></div>
        <div class="ev-original"${verse.isRtl ? ' dir="rtl" style="text-align:right;"' : ''}>${highlightedOriginal(verse, result.connectives)}</div>
        <div class="ev-verse">${text === null
          ? '<span class="ev-muted">Lendo o texto na versão escolhida…</span>'
          : text
            ? `“${esc(text)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
            : '<span class="ev-muted">Sem texto deste versículo na versão escolhida.</span>'}</div>
        ${verseConns.length ? `<div class="ev-muted">${verseConns.map((conn) => {
          const check = text ? classifyTranslationPresence(conn, text) : null;
          const status = !check || check.status === 'sem-texto' ? ''
            : check.status === 'traduzido'
              ? ` · traduzido (“${esc(check.marker)}”)`
              : ' · sem marcador visível nesta versão';
          return `<strong>${esc(conn.surface)}</strong> ${esc(conn.lemma)}${conn.translit ? ` (${esc(conn.translit)})` : ''} — ${esc(CONNECTIVE_FUNCTIONS[functionOf(conn)] || '')}${status}`;
        }).join('<br>')}</div>` : ''}
      </article>`;
    }).join('');
    return `
      <div class="ev-grid" style="grid-template-columns:1fr;">${versesHtml}</div>
      ${warnings.length ? `<p class="ev-note">${renderEvidenceBadge('Modelo')} ${warnings.map(esc).join(' ')}
        A detecção é por marcadores em português: ausência de marcador sugere omissão/fusão, não prova erro da versão.</p>` : ''}`;
  }

  function chainHtml(result) {
    if (!result.propositions.length) return '';
    const connById = new Map(result.connectives.map((c) => [c.id, c]));
    const parts = [];
    result.propositions.forEach((prop, index) => {
      const conn = prop.connectiveId ? connById.get(prop.connectiveId) : null;
      if (conn && index > 0) {
        const fn = functionOf(conn);
        const overridden = Boolean(state.overrides[conn.id]);
        parts.push(`
          <div style="display:flex;justify-content:center;">
            <button type="button" class="ev-chip${state.selectedConnId === conn.id ? ' is-active' : ''}"
              data-cn-arrow="${esc(conn.id)}" title="Testar outra leitura desta relação">
              ↓ ${esc((CONNECTIVE_FUNCTIONS[fn] || fn).toUpperCase())} (${esc(conn.lemma)})${overridden ? ' · simulação' : ''}
            </button>
          </div>`);
        if (state.selectedConnId === conn.id) {
          parts.push(`<section class="ev-card" style="border-left-color:var(--accent);">
            <div class="ev-cat">Testar leitura — ${esc(conn.surface)} (${esc(conn.lemma)}, ${esc(conn.refPt)})</div>
            <div class="ev-muted">Função provável na análise original: <strong>${esc(CONNECTIVE_FUNCTIONS[conn.functionId] || conn.functionId)}</strong>
              ${renderEvidenceBadge('Modelo')} · intenção argumentativa ${renderEvidenceBadge('Inferência')}.
              Escolher outra função redesenha o fluxo só nesta simulação temporária; nada é salvo.</div>
            <div class="ev-row">
              ${conn.alternatives.map((alt) => `<button type="button" class="ev-chip${fn === alt ? ' is-active' : ''}"
                data-cn-alt="${esc(conn.id)}:${esc(alt)}">${esc(CONNECTIVE_FUNCTIONS[alt] || alt)}</button>`).join('')}
            </div>
          </section>`);
        }
      }
      parts.push(`<article class="ev-card">
        <div class="ev-card-head">
          <span class="ev-cat">${conn ? `Proposição ${index + 1} · ${esc(conn.lemma)}` : `Proposição ${index + 1} · abertura do trecho`}</span>
          ${renderPassagePill(prop.book, prop.chapter, prop.verse)}
        </div>
        <div class="ev-original"${state.book <= 39 ? ' dir="rtl" style="text-align:right;"' : ''}>${esc(prop.text)}</div>
      </article>`);
    });
    return `
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Cadeia de proposições — ${esc(result.rangeLabel)}</span></div>
        <p class="ev-muted" style="margin:8px 0;">${renderEvidenceBadge('Fato')} presença e posição de cada conectivo ·
          ${renderEvidenceBadge('Modelo')} função provável de cada relação ·
          ${renderEvidenceBadge('Inferência')} intenção argumentativa do autor.
          Toque numa seta para testar outra leitura.</p>
        <div style="display:flex;flex-direction:column;gap:8px;">${parts.join('')}</div>
        ${simulating() ? `<div class="ev-row" style="margin-top:10px;">
          <span class="ev-muted">Simulação temporária ativa — a análise original não foi alterada.</span>
          <button type="button" class="ev-btn ghost small" data-cn-restore="1">Restaurar análise original</button>
        </div>` : ''}
      </section>`;
  }

  function groupBodyHtml(kind) {
    const group = state.groups[kind];
    const loadLabel = {
      comentarios: 'Carregar comentários instalados deste versículo',
      catena: 'Carregar citações da Catena deste versículo',
      lexicos: 'Carregar verbetes dos conectivos'
    }[kind];
    if (group.loading) return '<p class="ev-muted">Carregando…</p>';
    if (group.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar',
        message: group.error
      });
    }
    if (!group.items) {
      return `<div><button type="button" class="ev-btn ghost small" data-cn-load="${kind}">${esc(loadLabel)}</button></div>`;
    }
    if (!group.items.length) {
      return '<p class="ev-muted">Nada encontrado para este trecho nas fontes instaladas no aparelho.</p>';
    }
    return group.items.map((item) => `<article class="ev-card">
      <div class="ev-title">${esc(item.title)}</div>
      <div class="ev-muted">${esc(item.text)}</div>
      ${item.action ? `<div><button type="button" class="ev-btn ghost small" data-cn-dict="${esc(item.action)}">Abrir no Dicionário (${esc(item.action)})</button></div>` : ''}
    </article>`).join('');
  }

  function groupsHtml() {
    const ref = formatReference(state.book, state.chapterStart, state.verseStart);
    const defs = [
      ['comentarios', 'O que dizem os comentários', ref],
      ['catena', 'Catena patrística', ref],
      ['lexicos', 'LSJ e léxicos dos conectivos', 'por Strong']
    ];
    return `<div data-accordion-group="conectivos-grupos" style="display:flex;flex-direction:column;gap:9px;">
      ${defs.map(([kind, title, summary]) => renderCollapsibleGroup({
        title, summary, bodyHtml: groupBodyHtml(kind),
        open: state.openGroups.has(kind)
      }).replace('<details class="ev-group fd-group"',
        `<details class="ev-group fd-group" data-cn-details="${kind}"`)).join('')}
    </div>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Analisando conectivos…',
        message: 'Lendo o trecho na base do Texto Original e montando a cadeia de proposições.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Laboratório de Conectivos',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Escolha o trecho',
        message: 'Use a perícope atual, ajuste o intervalo ou toque na receita de Romanos 1:16-18 para ver os três γάρ em cadeia.'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: 'Esta tela lê a base do Texto Original já instalada no aparelho. Copie o arquivo macula_bible.db para EstudoBiblico/Download (ou para a pasta de bancos do Texto Original) e reabra o aplicativo.',
        copyableDetail: 'Arquivo esperado: macula_bible.db'
      });
    }
    if (!result.connectives.length) {
      return `${textBlockHtml(result)}${renderStatusBox({
        kind: 'empty', title: 'Nenhum conectivo detectado neste trecho',
        message: 'O trecho pode ser narrativa ligada só por καί/וְ no meio das frases, que esta análise não conta como conectivo discursivo. Amplie o intervalo ou escolha outra perícope.'
      })}${groupsHtml()}`;
    }
    return `
      ${textBlockHtml(result)}
      ${chainHtml(result)}
      ${groupsHtml()}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Perícopes', license: 'módulo PericopesPT no aparelho' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  async function loadGroup(kind) {
    const group = state.groups[kind];
    if (group.loading) return;
    group.loading = true;
    group.error = '';
    render();
    const withTimeout = (promise, ms = 8000) => Promise.race([
      Promise.resolve(promise),
      new Promise((resolve) => setTimeout(() => resolve(null), ms))
    ]);
    try {
      if (kind === 'catena') {
        const page = await withTimeout(getCatenaPage(
          state.book, state.chapterStart, state.verseStart, 0
        ).catch(() => null));
        group.items = page && Array.isArray(page.items)
          ? page.items.map((c) => ({
            title: `${c.autor}${c.ano ? ` (${c.ano})` : ''}${c.obra ? ` — ${c.obra}` : ''}`,
            text: stripHtml(c.textoEn).slice(0, 600)
          }))
          : [];
        if (!page) group.error = 'A Catena não respondeu (módulo CatenaPatristica pode não estar no aparelho).';
      } else if (kind === 'comentarios') {
        const mods = (store.getCommentaries ? store.getCommentaries() : []).slice(0, 6);
        if (!mods.length) {
          group.items = [];
          group.error = 'Nenhum comentário instalado no aparelho.';
        } else {
          const results = await Promise.all(mods.map(async (mod) => {
            const entries = await withTimeout(myswordCommentaryAdapter
              .getEntriesForPassage(mod.path, state.book, state.chapterStart, state.verseStart)
              .catch(() => []));
            const first = Array.isArray(entries) ? entries[0] : null;
            if (!first) return null;
            return {
              title: mod.abbr || mod.title || 'Comentário',
              text: stripHtml(first.html || first.raw || first.text || '').slice(0, 700)
            };
          }));
          group.items = results.filter((r) => r && r.text);
        }
      } else if (kind === 'lexicos') {
        const conns = state.result ? state.result.connectives : [];
        const strongs = [...new Set(conns.map((c) => c.strong).filter(Boolean))];
        const items = [];
        for (const strong of strongs.slice(0, 8)) {
          const rows = await withTimeout(ubsDicionarioPorStrong(strong).catch(() => []));
          const conn = conns.find((c) => c.strong === strong);
          if (Array.isArray(rows) && rows.length) {
            rows.slice(0, 2).forEach((row) => {
              let text = '';
              try {
                const data = JSON.parse(row.dados_json || '{}');
                text = stripHtml(JSON.stringify(data)).slice(0, 500);
              } catch (err) { text = stripHtml(row.dados_json).slice(0, 500); }
              items.push({
                title: `${conn ? conn.lemma : strong} (${strong}) — léxico UBS`,
                text: text || 'Verbete sem texto resumido.',
                action: strong
              });
            });
          } else {
            items.push({
              title: `${conn ? conn.lemma : strong} (${strong})`,
              text: 'Sem verbete resumido no léxico UBS instalado; o LSJ completo abre no Dicionário.',
              action: strong
            });
          }
        }
        group.items = items;
      }
    } catch (err) {
      group.items = [];
      group.error = 'Não foi possível carregar esta fonte agora. Tente de novo; as demais partes da tela continuam valendo.';
    } finally {
      group.loading = false;
      if (!destroyed) render();
    }
  }

  function captureOpenGroups() {
    containerEl.querySelectorAll('[data-cn-details]').forEach((details) => {
      const kind = details.getAttribute('data-cn-details');
      if (details.open) state.openGroups.add(kind);
      else state.openGroups.delete(kind);
    });
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(containerEl);
    captureOpenGroups();
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:14px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Laboratório de Conectivos</span></div>
        ${controlsHtml()}
        <p class="ev-muted" style="margin-top:8px;">${renderEvidenceBadge('Fato')} presença do conectivo ·
          ${renderEvidenceBadge('Modelo')} função provável e omissão na versão escolhida ·
          ${renderEvidenceBadge('Inferência')} intenção argumentativa.</p>
      </section>
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bindControls();
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
    containerEl.querySelectorAll('[data-cn-details]').forEach((details) => {
      details.addEventListener('toggle', () => {
        const kind = details.getAttribute('data-cn-details');
        if (details.open) state.openGroups.add(kind);
        else state.openGroups.delete(kind);
      });
    });
  }

  function bindControls() {
    containerEl.querySelectorAll('[data-cn]').forEach((field) => {
      const name = field.getAttribute('data-cn');
      const update = () => {
        const value = Number(field.value) || 1;
        state[name] = value;
        if (name === 'chapterStart') state.chapterEnd = value;
        if (name === 'verseStart' && state.verseEnd < value) state.verseEnd = value;
        state.pericopeTitle = '';
      };
      field.addEventListener('input', update);
      field.addEventListener('change', update);
    });
    containerEl.querySelector('[data-cn-run]')?.addEventListener('click', runAnalysis);
    containerEl.querySelector('[data-cn-pericope]')?.addEventListener('click', usePericope);
    containerEl.querySelector('[data-cn-recipe]')?.addEventListener('click', () => {
      Object.assign(state, {
        book: 45, chapterStart: 1, verseStart: 16, chapterEnd: 1, verseEnd: 18,
        pericopeTitle: ''
      });
      runAnalysis();
    });
    containerEl.querySelectorAll('[data-cn-restore]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.overrides = {};
        state.selectedConnId = '';
        render();
      });
    });
    containerEl.querySelectorAll('[data-cn-arrow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cn-arrow');
        state.selectedConnId = state.selectedConnId === id ? '' : id;
        render();
      });
    });
    containerEl.querySelectorAll('[data-cn-alt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [id, alt] = String(btn.getAttribute('data-cn-alt') || '').split(':');
        const conn = state.result
          ? state.result.connectives.find((c) => c.id === id) : null;
        if (!conn) return;
        if (alt === conn.functionId) delete state.overrides[id];
        else state.overrides[id] = alt;
        render();
      });
    });
    containerEl.querySelectorAll('[data-cn-load]').forEach((btn) => {
      btn.addEventListener('click', () => loadGroup(btn.getAttribute('data-cn-load')));
    });
    containerEl.querySelectorAll('[data-cn-dict]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('app:open-dictionary', {
          detail: { term: btn.getAttribute('data-cn-dict') || '' }
        }));
      });
    });
    bindComparisonBibleSelect(containerEl, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      state.verseTexts.clear();
      render();
    });
  }

  render();
  runAnalysis();

  return {
    destroy() { Object.assign(preserved, { result: state.result, overrides: state.overrides, selectedConnId: state.selectedConnId }); destroyed = true; runSeq += 1; },
    refresh() { render(); },
    getTopbarInfo() { return {}; },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapterStart = Number(nextChapter) || 1;
      state.chapterEnd = state.chapterStart;
      state.verseStart = Number(nextVerse) || 1;
      const max = getChapterMaxVerse(state.book, state.chapterStart)
        || state.verseStart + 2;
      state.verseEnd = Math.min(max, state.verseStart + 2);
      state.pericopeTitle = '';
      state.groups = {
        comentarios: { loading: false, items: null, error: '' },
        catena: { loading: false, items: null, error: '' },
        lexicos: { loading: false, items: null, error: '' }
      };
      runAnalysis();
    }
  };
}
