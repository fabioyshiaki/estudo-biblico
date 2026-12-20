/**
 * Estúdio Visual → Planos de Leitura (N19 do Lote 12, Fase 2,
 * 19/12/2026).
 *
 * Ferramenta que o Fabio abre quando quer: cartão da Leitura de Hoje
 * com caixas de marcar por capítulo, "Abrir na Bíblia" pela regra do
 * painel (onNavigateVerse, sem popup), "Ouvir leitura do dia" no
 * player TTS existente com o texto da versão escolhida
 * (comparison-version-picker, nunca versão fixa), progresso
 * X de Y dias • Z%, lista de todos os dias em rolagem infinita com
 * "Fim da lista", formulário recolhível nascendo fechado para criar
 * plano (Canônico / Cronológico / Por Livro / Sabedoria & Salmos),
 * "Recalcular a partir de hoje" sem culpa e sem vermelho, e excluir
 * plano com confirmação mostrando o título.
 *
 * Nenhum atalho de leitura é criado na Bíblia nem na tela inicial:
 * o plano vive só aqui (e no atalho do menu ⋮ da Bíblia, que abre
 * esta tela).
 */
import { CANON_BOOKS, formatReference, getBookName } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { startTtsReading } from '../core/tts-service.js';
import {
  PLAN_KINDS, loadReadingPlans, saveReadingPlans, buildReadingPlan,
  planProgress, currentPlanDay, recalculatePlanFromToday,
  toIsoDate, formatIsoDatePt
} from '../formats/reading-plans-service.js';
import { renderUiIcon } from './ui-icons.js';
import {
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  readChapterPlainVerses
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderCollapsibleGroup,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const PAGE_SIZE = 20;
const CMP_SCOPE = 'planos-leitura';
const STYLE_ID = 'vs-reading-plans-styles';

function ensurePlanStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .rp-check-row { display:flex; align-items:center; gap:10px; min-height:44px;
      padding:7px 2px; box-sizing:border-box; border-bottom:1px solid var(--border); }
    .rp-check-row:last-child { border-bottom:0; }
    .rp-check-row input[type="checkbox"] { width:22px; height:22px;
      accent-color:var(--accent); flex:0 0 auto; cursor:pointer; }
    .rp-check-row .rp-check-label { flex:1 1 auto; min-width:0;
      font-size:14px; font-weight:700; color:var(--text-main); }
    .rp-check-row.is-done .rp-check-label { color:var(--text-muted);
      text-decoration:line-through; }
    .rp-day-card.is-done { border-left-color:var(--border); }
    .rp-day-card.is-today { outline:2px solid var(--accent);
      outline-offset:1px; }
    .rp-books { display:grid; gap:6px; max-height:264px; overflow-y:auto;
      grid-template-columns:repeat(auto-fill,minmax(104px,1fr));
      padding:2px; box-sizing:border-box; }
    .rp-book-chip { text-align:left; white-space:normal; line-height:1.25; }
    .rp-progress-line { display:flex; align-items:center; gap:10px;
      flex-wrap:wrap; }
    .rp-progress-line .ev-bar-track { flex:1 1 160px; }
  `;
  document.head.appendChild(st);
}

const KIND_HINT = {
  canonico: 'Bíblia inteira, só AT ou só NT, na ordem dos livros.',
  cronologico: 'Capítulos na ordem dos eventos (módulo EventosTheographic).',
  'por-livro': 'Livros que você escolher, no seu ritmo de capítulos por dia.',
  sabedoria: 'Salmos e Provérbios entrelaçados, um pouco de cada por dia.'
};

export function renderReadingPlansTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensurePlanStyles();

  const loaded = loadReadingPlans();
  const state = {
    plans: loaded.plans,
    activeId: loaded.activeId,
    loadError: loaded.error,
    saveError: '',
    notice: '',
    busy: false,
    busyLabel: '',
    visibleDays: PAGE_SIZE,
    confirmDeleteId: '',
    formOpen: false,
    form: {
      kind: 'canonico',
      scope: 'nt',
      days: 90,
      wisdomDays: 30,
      chronoDays: 365,
      books: new Set(),
      chaptersPerDay: 2,
      startDate: toIsoDate(),
      title: ''
    }
  };
  let destroyed = false;

  function activePlan() {
    return state.plans.find((p) => p.id === state.activeId)
      || state.plans[0] || null;
  }

  function persist() {
    const ok = saveReadingPlans(state.plans, state.activeId);
    state.saveError = ok ? ''
      : 'Não foi possível salvar os planos neste aparelho agora. '
        + 'O que está na tela continua visível, mas pode não ficar guardado.';
    return ok;
  }

  function replacePlan(next) {
    state.plans = state.plans.map((p) => (p.id === next.id ? next : p));
    persist();
  }

  // -------------------------------------------------------------------
  // Controles (2.ª caixa quando acoplado; cartão quando não)
  // -------------------------------------------------------------------

  function controlsHtml() {
    const planOptions = state.plans.map((p) => (
      `<option value="${esc(p.id)}"${p.id === state.activeId ? ' selected' : ''}>${esc(p.title)}</option>`
    )).join('');
    return `<div class="ev-row" style="align-items:end;">
      ${state.plans.length > 1 ? `<label class="ev-field" style="flex:1 1 200px;">
        <span>Plano aberto</span>
        <select class="ev-select" data-rp-plan-select aria-label="Plano aberto">${planOptions}</select>
      </label>` : ''}
      <div style="flex:1 1 200px;min-width:0;">
        ${renderComparisonBibleSelectHtml(CMP_SCOPE, { label: 'Versão para ouvir' })}
      </div>
      <button type="button" class="ev-chip" data-rp-refresh="1"
        title="Reler os planos salvos">${renderUiIcon('refresh', { size: 14 })} Atualizar</button>
    </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelector('[data-rp-plan-select]')?.addEventListener('change', (ev) => {
      state.activeId = ev.target.value;
      state.visibleDays = PAGE_SIZE;
      state.confirmDeleteId = '';
      persist();
      render();
    });
    bindComparisonBibleSelect(root, CMP_SCOPE, () => render());
    root.querySelector('[data-rp-refresh]')?.addEventListener('click', () => {
      const fresh = loadReadingPlans();
      state.plans = fresh.plans;
      state.activeId = fresh.activeId;
      state.loadError = fresh.error;
      state.visibleDays = PAGE_SIZE;
      render();
    });
  }

  // -------------------------------------------------------------------
  // Cartões do plano ativo
  // -------------------------------------------------------------------

  function itemRowHtml(plan, day, item, idx) {
    const label = formatReference(item.book, item.chapter);
    return `<div class="rp-check-row${item.done ? ' is-done' : ''}">
      <input type="checkbox" data-rp-check="${day.n}:${idx}"
        ${item.done ? 'checked' : ''}
        aria-label="Marcar ${esc(label)} como lido">
      <span class="rp-check-label">${esc(getBookName(item.book))} ${item.chapter}</span>
      ${renderPassagePill(item.book, item.chapter, 1, label)}
    </div>`;
  }

  function todayCardHtml(plan) {
    const todayIso = toIsoDate();
    const { day, relation } = currentPlanDay(plan, todayIso);
    if (!day) return '';
    const progress = planProgress(plan);
    const headings = {
      hoje: 'Leitura de Hoje',
      inicio: 'Primeira leitura do plano',
      proximo: 'Próxima leitura',
      concluido: 'Plano concluído'
    };
    const sub = relation === 'concluido'
      ? (progress.totalDays === 1 ? 'Você leu o dia do plano. Parabéns!' : `Você leu todos os ${progress.totalDays} dias. Parabéns!`)
      : relation === 'inicio'
        ? `Começa em ${formatIsoDatePt(day.date)} — Dia ${day.n} de ${progress.totalDays}.`
        : `Dia ${day.n} de ${progress.totalDays} · ${formatIsoDatePt(day.date)}`;
    const firstOpen = day.items.find((it) => !it.done) || day.items[0];
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-cat">${esc(headings[relation])}</span>
      </div>
      <div class="ev-title">${esc(sub)}</div>
      <div>${day.items.map((item, idx) => itemRowHtml(plan, day, item, idx)).join('')}</div>
      <div class="ev-row">
        <button type="button" class="ev-btn small" data-rp-open-bible="1">
          Abrir na Bíblia${firstOpen ? ` (${esc(formatReference(firstOpen.book, firstOpen.chapter))})` : ''}
        </button>
        <button type="button" class="ev-btn ghost small" data-rp-listen="1"
          ${state.busy ? 'disabled' : ''}>
          ${renderUiIcon('mic', { size: 14 })} Ouvir leitura do dia
        </button>
        ${relation !== 'concluido' && day.items.some((it) => !it.done)
          ? '<button type="button" class="ev-btn ghost small" data-rp-day-done="1">Marcar dia como lido</button>'
          : ''}
      </div>
      <p class="ev-muted" style="margin:0;">Toque numa referência para abrir o capítulo
        na Bíblia. Marque cada capítulo ao terminar — sem pressa e sem cobrança.</p>
    </section>`;
  }

  function progressHtml(plan) {
    const p = planProgress(plan);
    const endDate = plan.days.length ? plan.days[plan.days.length - 1].date : '';
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">${esc(plan.title)}</span>
        
      </div>
      <div class="rp-progress-line">
        <div class="ev-bar-track" role="progressbar" aria-valuenow="${p.percent}"
          aria-valuemin="0" aria-valuemax="100" aria-label="Progresso do plano">
          <div class="ev-bar-fill" style="width:${p.percent}%;"></div>
        </div>
        <strong>${p.doneDays} de ${p.totalDays} ${p.totalDays === 1 ? 'dia' : 'dias'} • ${p.percent}%</strong>
      </div>
      <p class="ev-muted" style="margin:0;">
        ${p.doneChapters} de ${p.totalChapters} ${p.totalChapters === 1 ? 'capítulo lido' : 'capítulos lidos'} ·
        início em ${esc(formatIsoDatePt(plan.startDate))}
        ${endDate ? `· último dia em ${esc(formatIsoDatePt(endDate))}` : ''}.
      </p>
      ${plan.note ? `<p class="ev-note" style="margin:0;">${esc(plan.note)}</p>` : ''}
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-rp-recalc="1"
          ${p.finished ? 'disabled' : ''}>Recalcular a partir de hoje</button>
        <button type="button" class="ev-btn ghost small" data-rp-delete="1">Excluir plano</button>
      </div>
      <p class="ev-muted" style="margin:0;">Recalcular redistribui os capítulos que
        faltam pelos dias restantes começando hoje. Dia não lido não vira atraso:
        o plano se ajusta à sua vida.</p>
      ${state.confirmDeleteId === plan.id ? `
        <div class="ev-status is-error" role="alert">
          <div class="ev-status-title">Excluir o plano “${esc(plan.title)}”?</div>
          <div class="ev-status-msg">O plano e as marcações de leitura dele serão
            apagados deste aparelho. Isso não apaga notas nem marcações da Bíblia.</div>
          <div class="ev-row">
            <button type="button" class="ev-btn small" data-rp-delete-confirm="1">Excluir “${esc(plan.title)}”</button>
            <button type="button" class="ev-btn ghost small" data-rp-delete-cancel="1">Manter plano</button>
          </div>
        </div>` : ''}
    </section>`;
  }

  function dayCardHtml(plan, day) {
    const todayIso = toIsoDate();
    const done = day.items.every((it) => it.done);
    const refs = day.items
      .map((it) => renderPassagePill(it.book, it.chapter, 1,
        formatReference(it.book, it.chapter)))
      .join(' ');
    return `<article class="ev-card rp-day-card${done ? ' is-done' : ''}${day.date === todayIso ? ' is-today' : ''}">
      <div class="ev-card-head">
        <span class="ev-title">Dia ${day.n}${day.date === todayIso ? ' · hoje' : ''}</span>
        <span class="ev-muted">${esc(formatIsoDatePt(day.date))}</span>
      </div>
      <div class="ev-row" style="align-items:center;">${refs}</div>
      <label class="rp-check-row${done ? ' is-done' : ''}" style="border-bottom:0;cursor:pointer;">
        <input type="checkbox" data-rp-day-check="${day.n}" ${done ? 'checked' : ''}
          aria-label="Marcar o Dia ${day.n} como lido">
        <span class="rp-check-label">${done ? 'Dia lido' : 'Marcar dia como lido'}</span>
        <span class="ev-muted">${day.items.filter((it) => it.done).length}/${day.items.length} ${day.items.length === 1 ? 'capítulo' : 'capítulos'}</span>
      </label>
    </article>`;
  }

  function daysListHtml(plan) {
    const shown = plan.days.slice(0, state.visibleDays);
    return `<section>
      <div class="ev-cat" style="margin-bottom:6px;">Todos os dias do plano</div>
      <div class="ev-grid">${shown.map((day) => dayCardHtml(plan, day)).join('')}</div>
      ${state.visibleDays < plan.days.length
        ? buildAutoLoadSentinelHtml({ id: 'rp-sentinel' })
        : renderEndOfList(`Fim da lista — ${plan.days.length} ${plan.days.length === 1 ? 'dia' : 'dias'}.`)}
    </section>`;
  }

  // -------------------------------------------------------------------
  // Formulário de criação (recolhível, nasce fechado)
  // -------------------------------------------------------------------

  function chipsHtml(attr, options, current) {
    return `<div class="ev-row" role="group">${options.map(([value, label]) => (
      `<button type="button" class="ev-chip${String(current) === String(value) ? ' is-active' : ''}"
        data-rp-form-${attr}="${esc(value)}"
        aria-pressed="${String(current) === String(value)}">${esc(label)}</button>`
    )).join('')}</div>`;
  }

  function formFieldsHtml() {
    const f = state.form;
    let specific = '';
    if (f.kind === 'canonico') {
      specific = `
        <div class="ev-field"><span>Escopo</span>
          ${chipsHtml('scope', [['all', 'Bíblia inteira'], ['at', 'Só Antigo Testamento'], ['nt', 'Só Novo Testamento']], f.scope)}
        </div>
        <div class="ev-field"><span>Duração</span>
          ${chipsHtml('days', [[30, '30 dias'], [90, '90 dias'], [180, '180 dias'], [365, '365 dias']], f.days)}
        </div>`;
    } else if (f.kind === 'cronologico') {
      specific = `
        <div class="ev-field"><span>Duração</span>
          ${chipsHtml('chrono-days', [[30, '30 dias'], [90, '90 dias'], [180, '180 dias'], [365, '365 dias']], f.chronoDays)}
        </div>
        <p class="ev-muted" style="margin:0;">A ordem vem do ano do evento mais antigo
          de cada capítulo no módulo EventosTheographic. Capítulo sem evento entra
          entre os vizinhos canônicos. Sem o módulo instalado, o plano sai na ordem
          canônica e avisa isso no próprio plano.</p>`;
    } else if (f.kind === 'sabedoria') {
      specific = `
        <div class="ev-field"><span>Duração</span>
          ${chipsHtml('wisdom-days', [[30, '30 dias'], [60, '60 dias']], f.wisdomDays)}
        </div>`;
    } else {
      const bookChips = (testament) => CANON_BOOKS
        .filter((b) => b.id <= 66 && b.testament === testament)
        .map((b) => `<button type="button"
            class="ev-chip rp-book-chip${f.books.has(b.id) ? ' is-active' : ''}"
            data-rp-form-book="${b.id}" aria-pressed="${f.books.has(b.id)}"
            title="${esc(b.name)} — ${b.chapters} ${b.chapters === 1 ? 'capítulo' : 'capítulos'}">${esc(b.name)}</button>`)
        .join('');
      specific = `
        <div class="ev-field"><span>Livros do plano (${f.books.size} ${f.books.size === 1 ? 'escolhido' : 'escolhidos'})</span>
          <div class="ev-cat">Antigo Testamento</div>
          <div class="rp-books">${bookChips('AT')}</div>
          <div class="ev-cat">Novo Testamento</div>
          <div class="rp-books">${bookChips('NT')}</div>
        </div>
        <label class="ev-field"><span>Capítulos por dia</span>
          <input class="ev-input" type="number" min="1" max="50" step="1"
            data-rp-form-perday value="${f.chaptersPerDay}" inputmode="numeric">
        </label>`;
    }
    return `
      <div class="ev-field"><span>Tipo de plano</span>
        ${chipsHtml('kind', PLAN_KINDS.map((k) => [k.id, k.label]), f.kind)}
        <span class="ev-muted">${esc(KIND_HINT[f.kind] || '')}</span>
      </div>
      ${specific}
      <div class="ev-row" style="align-items:end;">
        <label class="ev-field" style="flex:1 1 160px;"><span>Data de início</span>
          <input class="ev-input" type="date" data-rp-form-start value="${esc(f.startDate)}">
        </label>
        <label class="ev-field" style="flex:2 1 220px;"><span>Título (opcional)</span>
          <input class="ev-input" type="text" data-rp-form-title
            value="${esc(f.title)}" placeholder="Ex.: NT em 90 dias">
        </label>
      </div>
      <div class="ev-row">
        <button type="button" class="ev-btn" data-rp-create="1"
          ${state.busy ? 'disabled' : ''}>
          ${renderUiIcon('plus', { size: 14 })} Criar plano
        </button>
        ${state.busy ? `<span class="ev-muted">${esc(state.busyLabel || 'Criando plano…')}</span>` : ''}
      </div>`;
  }

  function createFormHtml() {
    return renderCollapsibleGroup({
      id: 'rp-create-group',
      title: 'Criar novo plano',
      summary: 'Canônico · Cronológico · Por Livro · Sabedoria & Salmos',
      bodyHtml: formFieldsHtml(),
      open: state.formOpen
    });
  }

  // -------------------------------------------------------------------
  // Corpo e renderização
  // -------------------------------------------------------------------

  function bodyHtml() {
    if (state.loadError) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível ler os planos salvos',
        message: 'Os planos salvos neste aparelho não puderam ser lidos. '
          + 'Nada foi apagado: feche e reabra esta tela; se continuar, '
          + 'copie o detalhe abaixo.',
        copyableDetail: state.loadError
      });
    }
    const plan = activePlan();
    const parts = [];
    if (state.saveError) {
      parts.push(renderStatusBox({
        kind: 'error', title: 'Salvar planos', message: state.saveError
      }));
    }
    if (state.notice) {
      parts.push(`<p class="ev-note" role="status">${esc(state.notice)}</p>`);
    }
    if (!plan) {
      parts.push(renderStatusBox({
        kind: 'empty', title: 'Nenhum plano de leitura ainda',
        message: 'Crie o primeiro plano em “Criar novo plano” abaixo: '
          + 'Bíblia inteira, Antigo ou Novo Testamento em 30 a 365 dias; ordem cronológica '
          + 'pelos eventos; livros escolhidos no seu ritmo; ou Salmos e '
          + 'Provérbios entrelaçados. O plano fica salvo neste aparelho '
          + 'e entra no backup consolidado.'
      }));
    } else {
      parts.push(todayCardHtml(plan));
      parts.push(progressHtml(plan));
      parts.push(daysListHtml(plan));
    }
    parts.push(createFormHtml());
    parts.push(renderSourceLicenseFooter([
      { label: 'Planos e marcações', license: 'registros seus, salvos neste aparelho e no backup consolidado' },
      { label: 'Ordem cronológica', license: 'EventosTheographic (Theographic Bible Metadata, CC BY-SA 4.0), quando instalado' },
      { label: 'Texto ouvido', license: `versão escolhida por você${getComparisonBibleLabel(CMP_SCOPE) ? ` (${getComparisonBibleLabel(CMP_SCOPE)})` : ''}` }
    ]));
    return parts.join('');
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Planos flexíveis, sem cobrança: marque os capítulos do dia, ouça a leitura na versão escolhida e, quando a rotina apertar, recalcule a partir de hoje.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">O plano vive só nesta tela,
          salvo neste aparelho e no backup consolidado. Dia não lido não vira atraso:
          recalcular redistribui os capítulos que faltam a partir de hoje.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  // -------------------------------------------------------------------
  // Ações
  // -------------------------------------------------------------------

  function toggleItem(plan, dayN, idx, done) {
    const next = {
      ...plan,
      days: plan.days.map((d) => (d.n === dayN
        ? {
          ...d,
          items: d.items.map((it, i) => (i === idx ? { ...it, done } : it))
        }
        : d))
    };
    replacePlan(next);
    render();
  }

  function toggleDay(plan, dayN, done) {
    const next = {
      ...plan,
      days: plan.days.map((d) => (d.n === dayN
        ? { ...d, items: d.items.map((it) => ({ ...it, done })) }
        : d))
    };
    replacePlan(next);
    render();
  }

  async function listenToday(plan) {
    const { day } = currentPlanDay(plan, toIsoDate());
    if (!day || state.busy) return;
    const path = getSelectedComparisonBiblePath(CMP_SCOPE);
    if (!path) {
      state.notice = 'Nenhuma Bíblia instalada para ouvir. Instale uma Bíblia '
        + 'no aparelho e escolha a versão em “Versão para ouvir”.';
      render();
      return;
    }
    state.busy = true;
    state.busyLabel = 'Preparando a leitura do dia…';
    state.notice = '';
    render();
    try {
      const segments = [];
      const missing = [];
      for (const item of day.items) {
        const verses = await readChapterPlainVerses(path, item.book, item.chapter);
        const text = [...verses.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, t]) => t).join(' ');
        if (text) {
          segments.push({
            text: `${getBookName(item.book)}, capítulo ${item.chapter}. ${text}`,
            anchor: { book: item.book, chapter: item.chapter, verse: 1 }
          });
        } else {
          missing.push(formatReference(item.book, item.chapter));
        }
      }
      if (!segments.length) {
        state.notice = `A versão escolhida (${getComparisonBibleLabel(CMP_SCOPE) || 'sem nome'}) `
          + `não trouxe o texto de ${missing.join(', ')}. Escolha outra versão `
          + 'em “Versão para ouvir” e tente de novo.';
        return;
      }
      const started = await startTtsReading({
        title: `${plan.title} — Dia ${day.n}`,
        segments
      });
      state.notice = started
        ? (missing.length
          ? `Ouvindo a leitura do dia. Sem texto nesta versão: ${missing.join(', ')}.`
          : 'Ouvindo a leitura do dia no player.')
        : 'Não foi possível iniciar o player de voz agora.';
    } catch (err) {
      state.notice = 'Não foi possível preparar a leitura do dia agora. '
        + 'Confira a versão escolhida e tente de novo.';
    } finally {
      state.busy = false;
      state.busyLabel = '';
      render();
    }
  }

  async function createPlan() {
    if (state.busy) return;
    const f = state.form;
    state.busy = true;
    state.busyLabel = f.kind === 'cronologico'
      ? 'Ordenando os capítulos pelos eventos…'
      : 'Criando plano…';
    state.notice = '';
    render();
    try {
      const plan = await buildReadingPlan({
        kind: f.kind,
        scope: f.scope,
        days: f.days,
        chronoDays: f.chronoDays,
        wisdomDays: f.wisdomDays,
        books: [...f.books],
        chaptersPerDay: f.chaptersPerDay,
        startDate: f.startDate,
        title: f.title,
        ...(f.kind === 'cronologico' ? { days: f.chronoDays } : {}),
        ...(f.kind === 'sabedoria' ? { days: f.wisdomDays } : {})
      });
      state.plans = [plan, ...state.plans];
      state.activeId = plan.id;
      state.visibleDays = PAGE_SIZE;
      state.formOpen = false;
      state.form.title = '';
      persist();
      state.notice = `Plano “${plan.title}” criado: ${plan.totalDays} ${plan.totalDays === 1 ? 'dia' : 'dias'}, `
        + `começando em ${formatIsoDatePt(plan.startDate)}.`;
    } catch (err) {
      state.notice = String((err && err.message) || err
        || 'Não foi possível criar o plano agora.');
      state.formOpen = true;
    } finally {
      state.busy = false;
      state.busyLabel = '';
      render();
    }
  }

  function bindBody(root) {
    const plan = activePlan();

    const group = root.querySelector('#rp-create-group');
    if (group) {
      group.addEventListener('toggle', () => { state.formOpen = group.open; });
    }

    if (plan) {
      root.querySelectorAll('[data-rp-check]').forEach((box) => {
        box.addEventListener('change', () => {
          const [dayN, idx] = String(box.getAttribute('data-rp-check'))
            .split(':').map(Number);
          toggleItem(plan, dayN, idx, box.checked);
        });
      });
      root.querySelectorAll('[data-rp-day-check]').forEach((box) => {
        box.addEventListener('change', () => {
          toggleDay(plan, Number(box.getAttribute('data-rp-day-check')), box.checked);
        });
      });
      root.querySelector('[data-rp-open-bible]')?.addEventListener('click', () => {
        const { day } = currentPlanDay(plan, toIsoDate());
        const item = day && (day.items.find((it) => !it.done) || day.items[0]);
        if (item && typeof opts.onNavigateVerse === 'function') {
          opts.onNavigateVerse({ book: item.book, chapter: item.chapter, verse: 1 });
        }
      });
      root.querySelector('[data-rp-listen]')?.addEventListener('click', () => {
        listenToday(plan);
      });
      root.querySelector('[data-rp-day-done]')?.addEventListener('click', () => {
        const { day } = currentPlanDay(plan, toIsoDate());
        if (day) toggleDay(plan, day.n, true);
      });
      root.querySelector('[data-rp-recalc]')?.addEventListener('click', () => {
        const next = recalculatePlanFromToday(plan, toIsoDate());
        replacePlan(next);
        state.visibleDays = PAGE_SIZE;
        state.notice = 'Plano recalculado a partir de hoje: os capítulos que '
          + 'faltam foram redistribuídos pelos dias restantes.';
        render();
      });
      root.querySelector('[data-rp-delete]')?.addEventListener('click', () => {
        state.confirmDeleteId = plan.id;
        render();
      });
      root.querySelector('[data-rp-delete-cancel]')?.addEventListener('click', () => {
        state.confirmDeleteId = '';
        render();
      });
      root.querySelector('[data-rp-delete-confirm]')?.addEventListener('click', () => {
        const title = plan.title;
        state.plans = state.plans.filter((p) => p.id !== plan.id);
        state.activeId = state.plans[0] ? state.plans[0].id : '';
        state.confirmDeleteId = '';
        state.visibleDays = PAGE_SIZE;
        persist();
        state.notice = `Plano “${title}” excluído.`;
        render();
      });
      bindPassagePills(root, (ref) => {
        if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
      });
      const sentinel = root.querySelector('#rp-sentinel');
      if (sentinel) {
        bindAutoLoadSentinel(root, '#rp-sentinel', () => {
          state.visibleDays += PAGE_SIZE;
          render();
        });
      }
    }

    // Formulário de criação
    const f = state.form;
    const rerenderForm = () => { state.formOpen = true; render(); };
    root.querySelectorAll('[data-rp-form-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        f.kind = btn.getAttribute('data-rp-form-kind');
        rerenderForm();
      });
    });
    root.querySelectorAll('[data-rp-form-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        f.scope = btn.getAttribute('data-rp-form-scope');
        rerenderForm();
      });
    });
    root.querySelectorAll('[data-rp-form-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        f.days = Number(btn.getAttribute('data-rp-form-days')) || 90;
        rerenderForm();
      });
    });
    root.querySelectorAll('[data-rp-form-chrono-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        f.chronoDays = Number(btn.getAttribute('data-rp-form-chrono-days')) || 365;
        rerenderForm();
      });
    });
    root.querySelectorAll('[data-rp-form-wisdom-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        f.wisdomDays = Number(btn.getAttribute('data-rp-form-wisdom-days')) || 30;
        rerenderForm();
      });
    });
    root.querySelectorAll('[data-rp-form-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-rp-form-book'));
        if (f.books.has(id)) f.books.delete(id);
        else f.books.add(id);
        rerenderForm();
      });
    });
    root.querySelector('[data-rp-form-perday]')?.addEventListener('change', (ev) => {
      f.chaptersPerDay = Math.max(1, Math.min(50,
        Math.floor(Number(ev.target.value) || 1)));
    });
    root.querySelector('[data-rp-form-start]')?.addEventListener('change', (ev) => {
      f.startDate = ev.target.value || toIsoDate();
    });
    root.querySelector('[data-rp-form-title]')?.addEventListener('input', (ev) => {
      f.title = ev.target.value;
    });
    root.querySelector('[data-rp-create]')?.addEventListener('click', createPlan);
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Planos de Leitura',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => {
        const fresh = loadReadingPlans();
        state.plans = fresh.plans;
        state.activeId = fresh.activeId;
        state.loadError = fresh.error;
        render();
      }
    });
  }

  render();
  return () => { destroyed = true; };
}
