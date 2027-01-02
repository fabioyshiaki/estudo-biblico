/**
 * Estúdio Visual → Planos de Leitura (N19 do Lote 12, Fase 2,
 * 19/12/2026).
 *
 * Ferramenta que o Fabio abre quando quer: linha do tempo dos dias
 * (exemplo 2 escolhido pelo Fabio em 02/01/2027) — dia aberto com
 * caixas de marcar por capítulo, demais dias resumidos numa linha,
 * "Abrir na Bíblia" pela regra do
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
  PLAN_KINDS, READING_PLAN_PRESETS, presetsForGroup,
  loadReadingPlans, saveReadingPlans, buildReadingPlan,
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
    .rp-timeline { position:relative; margin:6px 0 2px 12px;
      border-left:2px solid var(--border); padding-left:20px; }
    .rp-node { position:relative; padding:8px 0; }
    .rp-node::before { content:''; position:absolute; left:-29px; top:16px;
      width:12px; height:12px; border-radius:50%; background:var(--bg-app);
      border:3px solid var(--text-muted); box-sizing:border-box; }
    .rp-node.is-open::before { background:var(--accent);
      border-color:var(--accent); width:16px; height:16px; left:-31px; }
    .rp-node.is-done::before { background:#2e6b34; border-color:#2e6b34; }
    .rp-node-summary { display:flex; align-items:center; gap:10px; width:100%;
      min-height:44px; padding:6px 2px; background:none; border:0;
      text-align:left; font:inherit; color:var(--text-main); cursor:pointer;
      box-sizing:border-box; }
    .rp-node-summary .rp-node-day { font-weight:700; flex:0 0 auto; }
    .rp-node-summary .rp-node-refs { flex:1 1 auto; min-width:0;
      color:var(--text-muted); font-size:14px; }
    .rp-node.is-done .rp-node-refs { text-decoration:line-through; }
    .rp-tag { font-size:12px; font-weight:700; color:var(--accent);
      border:1.5px solid var(--accent); border-radius:999px; padding:2px 10px;
      flex:0 0 auto; }
    .rp-switch-row { display:flex; align-items:center; gap:12px;
      padding:12px 2px 4px; border-top:1px solid var(--border); margin-top:8px; }
    .rp-switch { width:54px; height:32px; border-radius:999px; flex:0 0 auto;
      border:2px solid var(--text-muted); background:var(--bg-app);
      position:relative; cursor:pointer; padding:0; }
    .rp-switch .rp-switch-knob { display:block; position:absolute; top:3px; left:4px; width:22px;
      height:22px; border-radius:50%; background:var(--text-muted);
      transition:left .2s; }
    .rp-switch.is-on { background:var(--accent); border-color:var(--accent); }
    .rp-switch.is-on .rp-switch-knob { left:24px; background:#fff; }
    .rp-more-wrap { position:relative; }
    .rp-more-menu { position:absolute; right:0; top:calc(100% + 6px); z-index:5;
      background:var(--bg-app); border:1px solid var(--border);
      border-radius:12px; box-shadow:0 8px 24px rgba(20,40,60,.18);
      min-width:250px; max-width:min(320px,86vw); padding:6px; }
    .rp-more-menu button { display:block; width:100%; text-align:left;
      background:none; border:0; padding:12px; font:inherit; font-size:15px;
      color:var(--text-main); cursor:pointer; border-radius:8px;
      min-height:46px; box-sizing:border-box; }
    .rp-more-menu button:disabled { color:var(--text-muted); cursor:default; }
    .rp-more-menu .is-danger { color:#9c2b2b; }
    .rp-extra { margin-top:6px; }
    .rp-extra summary { cursor:pointer; font-weight:600; color:var(--accent);
      padding:10px 2px; min-height:44px; box-sizing:border-box; }
    html.gb-phone .rp-timeline { margin-left:8px; padding-left:16px; }
    html.gb-phone .rp-node::before { left:-25px; }
    html.gb-phone .rp-node.is-open::before { left:-27px; }
    .rp-books { display:grid; gap:6px; max-height:264px; overflow-y:auto;
      grid-template-columns:repeat(auto-fill,minmax(104px,1fr));
      padding:2px; box-sizing:border-box; }
    .rp-book-chip { text-align:left; white-space:normal; line-height:1.25; }
    .rp-progress-line { display:flex; align-items:center; gap:10px;
      flex-wrap:wrap; }
    .rp-progress-line .ev-bar-track { flex:1 1 160px; }
    .rp-track-band { display:flex; align-items:center; gap:8px; margin:10px 0 2px;
      font-size:12px; font-weight:800; letter-spacing:.04em; text-transform:uppercase;
      color:var(--accent); }
    .rp-track-band::after { content:''; flex:1 1 auto; height:1px;
      background:var(--border); }
    .rp-plan-chip { text-align:left; white-space:normal; line-height:1.3; }
  `;
  document.head.appendChild(st);
}

const KIND_HINT = {
  canonico: 'Bíblia inteira, só AT ou só NT, na ordem dos livros.',
  diario: 'Vários percursos ao mesmo tempo, um pouco de cada por dia.',
  classicos: "Planos conhecidos — M'Cheyne, Horner, 5x5x5, 52 semanas — e temáticos.",
  cronologico: 'Capítulos na ordem dos eventos (módulo EventosTheographic).',
  'por-livro': 'Livros que você escolher, no seu ritmo de capítulos por dia.',
  sabedoria: 'Salmos e Provérbios entrelaçados, um pouco de cada por dia.',
  personalizado: 'Você monta os percursos e quantas vezes cada um se repete.',
  importado: 'Cole um plano em texto, uma linha por dia, e ele vira plano aqui.'
};

export function renderReadingPlansTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensurePlanStyles();

  const loaded = loadReadingPlans();
  const state = {
    plans: loaded.plans,
    activeId: loaded.activeId,
    markInBible: loaded.markInBible !== false,
    loadError: loaded.error,
    saveError: '',
    notice: '',
    busy: false,
    busyLabel: '',
    visibleDays: PAGE_SIZE,
    confirmDeleteId: '',
    formOpen: false,
    moreOpen: false,
    extraOpen: false,
    tapAction: 'abrir',
    browseDayN: 0,
    confirmClearId: '',
    extraBook: 40,
    extraChapter: 1,
    form: {
      kind: 'canonico',
      scope: 'nt',
      days: 90,
      wisdomDays: 30,
      chronoDays: 365,
      preset: 'diario-4',
      presetDays: 365,
      repeatAt: 1,
      repeatGospels: 1,
      repeatPsalms: 1,
      repeatProverbs: 1,
      repeatNt: 1,
      rhythmDays: 365,
      importText: '',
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
    const ok = saveReadingPlans(state.plans, state.activeId, state.markInBible);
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
    </div>
    <div class="ev-row" style="align-items:end;">
      <label class="ev-field" style="flex:1 1 180px;"><span>Ao tocar numa leitura</span>
        <select class="ev-select" data-rp-tap-action aria-label="Ação ao tocar numa leitura">
          <option value="abrir"${state.tapAction === 'abrir' ? ' selected' : ''}>Abrir na Bíblia</option>
          <option value="marcar"${state.tapAction === 'marcar' ? ' selected' : ''}>Marcar como lida</option>
          <option value="ouvir"${state.tapAction === 'ouvir' ? ' selected' : ''}>Ouvir o capítulo</option>
        </select>
      </label>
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
    root.querySelector('[data-rp-tap-action]')?.addEventListener('change', (ev) => {
      state.tapAction = ev.target.value;
      render();
    });
    root.querySelector('[data-rp-refresh]')?.addEventListener('click', () => {
      const fresh = loadReadingPlans();
      state.plans = fresh.plans;
      state.activeId = fresh.activeId;
      state.markInBible = fresh.markInBible !== false;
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
      ${renderPassagePill(item.book, item.chapter, 1, 'Abrir')}
    </div>`;
  }

  function activePlansHtml() {
    if (state.plans.length < 2) return '';
    const chips = state.plans.map((p) => {
      const prog = planProgress(p);
      return `<button type="button"
        class="ev-chip rp-plan-chip${p.id === state.activeId ? ' is-active' : ''}"
        data-rp-open-plan="${esc(p.id)}" aria-pressed="${p.id === state.activeId}">
        ${esc(p.title)} · ${prog.percent}%</button>`;
    }).join('');
    return `<section class="ev-card">
      <div class="ev-card-head"><span class="ev-cat">Planos ativos (${state.plans.length})</span></div>
      <div class="ev-row">${chips}</div>
      <p class="ev-muted" style="margin:0;">Vários planos podem ficar ativos ao mesmo
        tempo; toque num deles para abrir.</p>
    </section>`;
  }

  function behindDays(plan) {
    const todayIso = toIsoDate();
    return plan.days.filter((d) => d.date && d.date < todayIso
      && d.items.some((it) => !it.done)).length;
  }

  function itemsByTrackHtml(plan, day) {
    let lastTrack = null;
    return day.items.map((item, idx) => {
      const band = item.track && item.track !== lastTrack
        ? `<div class="rp-track-band">${esc(item.extra ? 'Leitura adicional' : item.track)}</div>`
        : (item.extra && lastTrack !== 'Leitura adicional'
          ? '<div class="rp-track-band">Leitura adicional</div>' : '');
      lastTrack = item.extra ? 'Leitura adicional' : (item.track || lastTrack);
      return band + itemRowHtml(plan, day, item, idx);
    }).join('');
  }

  function markSwitchHtml() {
    return `<div class="rp-switch-row">
      <button type="button" class="rp-switch${state.markInBible ? ' is-on' : ''}"
        data-rp-mark-bible="1" role="switch" aria-checked="${state.markInBible}"
        aria-label="Marcar na Bíblia"><span class="rp-switch-knob"></span></button>
      <div><strong>Marcar na Bíblia</strong>
        <div class="ev-muted">Os capítulos que faltam ler ficam marcados em
          qualquer versão; ao marcar como lido, a marcação desativa.</div></div>
    </div>`;
  }

  function extraHtml() {
    return `<details class="rp-extra" data-rp-extra${state.extraOpen ? ' open' : ''}>
      <summary>Leitura adicional neste dia</summary>
      <div class="ev-row" style="align-items:end;">
        <label class="ev-field" style="flex:2 1 180px;"><span>Livro</span>
          <select class="ev-select" data-rp-extra-book aria-label="Livro da leitura adicional">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => (
              `<option value="${b.id}"${b.id === state.extraBook ? ' selected' : ''}>${esc(b.name)}</option>`
            )).join('')}
          </select>
        </label>
        <label class="ev-field" style="flex:1 1 90px;"><span>Capítulo</span>
          <input class="ev-input" type="number" min="1" max="150" step="1"
            data-rp-extra-chapter value="${state.extraChapter}" inputmode="numeric">
        </label>
        <button type="button" class="ev-btn ghost small" data-rp-extra-add="1">Adicionar leitura</button>
      </div>
    </details>`;
  }

  function openNodeHtml(plan, day, relation) {
    const todayIso = toIsoDate();
    const done = day.items.every((it) => it.done);
    const firstOpen = day.items.find((it) => !it.done) || day.items[0];
    const headings = {
      hoje: 'Leitura de hoje',
      inicio: 'Primeira leitura do plano',
      proximo: 'Próxima leitura',
      navegando: 'Navegando pelos dias',
      concluido: 'Plano concluído'
    };
    return `<div class="rp-node is-open${done ? ' is-done' : ''}">
      <div class="ev-cat">Dia ${day.n}${day.date === todayIso ? ' · hoje' : ''}
        · ${esc(formatIsoDatePt(day.date))} · ${esc(headings[relation] || '')}</div>
      <div>${itemsByTrackHtml(plan, day)}</div>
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
      ${markSwitchHtml()}
      ${extraHtml()}
    </div>`;
  }

  function summaryNodeHtml(plan, day) {
    const todayIso = toIsoDate();
    const done = day.items.every((it) => it.done);
    const refs = day.items
      .map((it) => esc(formatReference(it.book, it.chapter))).join(' · ');
    const doneCount = day.items.filter((it) => it.done).length;
    return `<div class="rp-node${done ? ' is-done' : ''}">
      <button type="button" class="rp-node-summary" data-rp-browse-day="${day.n}"
        aria-label="Abrir o Dia ${day.n}">
        <span class="rp-node-day">Dia ${day.n}${day.date === todayIso ? ' · hoje' : ''}</span>
        <span class="rp-node-refs">${esc(formatIsoDatePt(day.date))} — ${refs}</span>
        ${done ? '<span class="rp-tag">lido</span>'
          : (doneCount ? `<span class="ev-muted">${doneCount}/${day.items.length}</span>` : '')}
      </button>
    </div>`;
  }

  function timelineHtml(plan) {
    const todayIso = toIsoDate();
    const current = currentPlanDay(plan, todayIso);
    const browsed = state.browseDayN
      ? plan.days.find((d) => d.n === state.browseDayN) : null;
    const openDay = browsed || current.day;
    if (!openDay) return '';
    const relation = browsed && browsed.n !== (current.day && current.day.n)
      ? 'navegando' : current.relation;
    const progress = planProgress(plan);
    const shownCount = Math.min(plan.days.length,
      Math.max(state.visibleDays, openDay.n + 5));
    const shown = plan.days.slice(0, shownCount);
    const nodes = shown.map((day) => (day.n === openDay.n
      ? openNodeHtml(plan, day, relation)
      : summaryNodeHtml(plan, day))).join('');
    return `<section class="ev-card">
      <div class="ev-card-head">
        <span class="ev-cat">${esc(plan.title)}</span>
      </div>
      <div class="ev-title">Dia ${openDay.n} de ${progress.totalDays}</div>
      <div class="ev-row" style="align-items:center;">
        <button type="button" class="ev-chip" data-rp-browse-prev="1"
          ${openDay.n <= 1 ? 'disabled' : ''}>‹ Dia anterior</button>
        <button type="button" class="ev-chip" data-rp-browse-next="1"
          ${openDay.n >= progress.totalDays ? 'disabled' : ''}>Próximo dia ›</button>
        ${browsed ? '<button type="button" class="ev-chip" data-rp-browse-today="1">Voltar ao dia atual</button>' : ''}
      </div>
      <div class="rp-timeline">${nodes}</div>
      ${shownCount < plan.days.length
        ? buildAutoLoadSentinelHtml({ id: 'rp-sentinel' })
        : renderEndOfList(`Fim da linha — ${plan.days.length} ${plan.days.length === 1 ? 'dia' : 'dias'}.`)}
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
      ${behindDays(plan) ? `<p class="ev-muted" style="margin:0;">${behindDays(plan)}
        ${behindDays(plan) === 1 ? 'dia ficou' : 'dias ficaram'} para trás no calendário —
        sem cobrança: ressincronize quando quiser.</p>` : ''}
      ${plan.note ? `<p class="ev-note" style="margin:0;">${esc(plan.note)}</p>` : ''}
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-rp-recalc="1"
          ${p.finished ? 'disabled' : ''}>Ressincronizar a partir de hoje</button>
        <span class="rp-more-wrap">
          <button type="button" class="ev-btn ghost small" data-rp-more="1"
            aria-haspopup="menu" aria-expanded="${state.moreOpen}">Mais opções</button>
          ${state.moreOpen ? `<span class="rp-more-menu" role="menu">
            <button type="button" data-rp-clear="1" ${p.doneChapters ? '' : 'disabled'}>Limpar leituras marcadas</button>
            <button type="button" class="is-danger" data-rp-delete="1">Excluir plano</button>
          </span>` : ''}
        </span>
      </div>
      ${state.confirmClearId === plan.id ? `
        <div class="ev-status is-error" role="alert">
          <div class="ev-status-title">Limpar as marcações de “${esc(plan.title)}”?</div>
          <div class="ev-status-msg">Todos os capítulos marcados como lidos neste plano
            voltam a ficar sem marca. O plano e as datas continuam.</div>
          <div class="ev-row">
            <button type="button" class="ev-btn small" data-rp-clear-confirm="1">Limpar marcações</button>
            <button type="button" class="ev-btn ghost small" data-rp-clear-cancel="1">Manter marcações</button>
          </div>
        </div>` : ''}
      <p class="ev-muted" style="margin:0;">Ressincronizar redistribui os capítulos que
        faltam pelos dias restantes começando hoje. Dia não lido não vira cobrança:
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
    } else if (f.kind === 'diario' || f.kind === 'classicos') {
      const presets = presetsForGroup(f.kind);
      const current = presets.find((preset) => preset.id === f.preset)
        || presets[0];
      const fixed = ['weekdays', 'days25', 'weekday-genres'].includes(current.mode);
      specific = `
        <label class="ev-field"><span>Plano</span>
          <select class="ev-select" data-rp-form-preset aria-label="Plano escolhido">
            ${presets.map((preset) => `<option value="${esc(preset.id)}"${preset.id === current.id ? ' selected' : ''}>${esc(preset.label)}</option>`).join('')}
          </select>
        </label>
        <p class="ev-muted" style="margin:0;">${esc(current.desc)}</p>
        <p class="ev-muted" style="margin:0;">Percursos: ${current.tracks
          .map((t) => `${esc(t.label)}${t.repeats > 1 ? ` (${t.repeats} vezes)` : ''}`)
          .join(' · ')}</p>
        ${fixed
          ? `<p class="ev-muted" style="margin:0;">Duração própria deste plano: ${current.days} dias de leitura.</p>`
          : `<label class="ev-field"><span>Dias do plano</span>
              <input class="ev-input" type="number" min="7" max="3650" step="1"
                data-rp-form-preset-days value="${f.presetDays}" inputmode="numeric">
            </label>`}`;
    } else if (f.kind === 'personalizado') {
      const repeatField = (attr, label, value) => `
        <label class="ev-field" style="flex:1 1 150px;"><span>${label}</span>
          <select class="ev-select" data-rp-form-${attr} aria-label="${label}">
            ${[0, 1, 2, 3].map((n) => `<option value="${n}"${n === value ? ' selected' : ''}>${n === 0 ? 'Não ler' : n === 1 ? '1 vez' : `${n} vezes`}</option>`).join('')}
          </select>
        </label>`;
      specific = `
        <div class="ev-row" style="align-items:end;">
          ${repeatField('repeat-at', 'Antigo Testamento', f.repeatAt)}
          ${repeatField('repeat-gospels', 'Evangelhos', f.repeatGospels)}
          ${repeatField('repeat-psalms', 'Salmos', f.repeatPsalms)}
          ${repeatField('repeat-proverbs', 'Provérbios', f.repeatProverbs)}
          ${repeatField('repeat-nt', 'Atos a Apocalipse', f.repeatNt)}
        </div>
        <label class="ev-field"><span>Dias do plano</span>
          <input class="ev-input" type="number" min="7" max="3650" step="1"
            data-rp-form-rhythm-days value="${f.rhythmDays}" inputmode="numeric">
        </label>
        <p class="ev-muted" style="margin:0;">Cada percurso anda em paralelo, um pouco
          por dia, repetindo quantas vezes você escolher.</p>`;
    } else if (f.kind === 'importado') {
      specific = `
        <label class="ev-field"><span>Texto do plano (uma linha por dia)</span>
          <textarea class="ev-input" rows="8" data-rp-form-import
            placeholder="Dia 1: Gênesis 1-3; Salmos 1&#10;Dia 2: Gênesis 4-7; Mateus 1">${esc(f.importText)}</textarea>
        </label>
        <div class="ev-row">
          <button type="button" class="ev-btn ghost small" data-rp-paste="1">
            Pegar o texto da área de transferência</button>
        </div>
        <p class="ev-muted" style="margin:0;">Aceita referências em português ou inglês
          (Gen 1-3, Gn 1, Salmos 1). Linhas sem referência são ignoradas e contadas no plano.</p>`;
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
      summary: 'Percursos diários · Clássicos · Cronológico · Meu ritmo · Importar',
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
          + 'percursos diários em paralelo, planos clássicos, ordem cronológica '
          + 'pelos eventos, livros no seu ritmo ou um plano importado por texto. '
          + 'Vários planos podem ficar ativos ao mesmo tempo. O plano fica salvo '
          + 'neste aparelho e entra no backup consolidado.'
      }));
    } else {
      parts.push(activePlansHtml());
      // Progresso primeiro (Fabio, 02/01/2027): no fim da linha do tempo
      // o cartão ficava escondido atrás de centenas de dias de rolagem.
      parts.push(progressHtml(plan));
      parts.push(timelineHtml(plan));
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
          ressincronizar redistribui os capítulos que faltam a partir de hoje.</p></details>
      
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
    const day = (state.browseDayN
      ? plan.days.find((d) => d.n === state.browseDayN) : null)
      || currentPlanDay(plan, toIsoDate()).day;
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

  async function listenChapter(plan, ref) {
    if (state.busy) return;
    const path = getSelectedComparisonBiblePath(CMP_SCOPE);
    if (!path) {
      state.notice = 'Nenhuma Bíblia instalada para ouvir. Escolha a versão '
        + 'em “Versão para ouvir”.';
      render();
      return;
    }
    state.busy = true;
    state.busyLabel = 'Preparando o capítulo…';
    render();
    try {
      const verses = await readChapterPlainVerses(path, ref.book, ref.chapter);
      const text = [...verses.entries()].sort((a, b) => a[0] - b[0])
        .map(([, t]) => t).join(' ');
      if (!text) {
        state.notice = 'A versão escolhida não trouxe o texto deste capítulo.';
        return;
      }
      await startTtsReading({
        title: `${plan.title} — ${formatReference(ref.book, ref.chapter)}`,
        segments: [{
          text: `${getBookName(ref.book)}, capítulo ${ref.chapter}. ${text}`,
          anchor: { book: ref.book, chapter: ref.chapter, verse: 1 }
        }]
      });
    } catch (err) {
      state.notice = 'Não foi possível preparar o capítulo agora.';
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
    state.browseDayN = 0;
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
        preset: f.preset,
        repeatAt: f.repeatAt,
        repeatGospels: f.repeatGospels,
        repeatPsalms: f.repeatPsalms,
        repeatProverbs: f.repeatProverbs,
        repeatNt: f.repeatNt,
        importText: f.importText,
        books: [...f.books],
        chaptersPerDay: f.chaptersPerDay,
        startDate: f.startDate,
        title: f.title,
        ...((f.kind === 'diario' || f.kind === 'classicos')
          ? { days: f.presetDays } : {}),
        ...(f.kind === 'personalizado' ? { days: f.rhythmDays } : {}),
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

    root.querySelectorAll('[data-rp-open-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeId = btn.getAttribute('data-rp-open-plan');
        state.visibleDays = PAGE_SIZE;
        state.browseDayN = 0;
        state.confirmDeleteId = '';
        state.confirmClearId = '';
        persist();
        render();
      });
    });

    if (plan) {
      const shownDay = () => (state.browseDayN
        ? plan.days.find((d) => d.n === state.browseDayN)
        : currentPlanDay(plan, toIsoDate()).day);
      root.querySelector('[data-rp-browse-prev]')?.addEventListener('click', () => {
        const day = shownDay();
        if (day && day.n > 1) { state.browseDayN = day.n - 1; render(); }
      });
      root.querySelector('[data-rp-browse-next]')?.addEventListener('click', () => {
        const day = shownDay();
        if (day && day.n < plan.days.length) {
          state.browseDayN = day.n + 1; render();
        }
      });
      root.querySelector('[data-rp-browse-today]')?.addEventListener('click', () => {
        state.browseDayN = 0;
        render();
      });
      root.querySelectorAll('[data-rp-browse-day]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.browseDayN = Number(btn.getAttribute('data-rp-browse-day')) || 0;
          render();
        });
      });
      root.querySelector('[data-rp-extra-book]')?.addEventListener('change', (ev) => {
        state.extraBook = Number(ev.target.value) || 40;
      });
      root.querySelector('[data-rp-extra-chapter]')?.addEventListener('change', (ev) => {
        state.extraChapter = Math.max(1, Math.floor(Number(ev.target.value) || 1));
      });
      root.querySelector('[data-rp-extra-add]')?.addEventListener('click', () => {
        const day = shownDay();
        if (!day) return;
        const book = CANON_BOOKS.find((b) => b.id === state.extraBook);
        const chapter = Math.min(book ? book.chapters : 1, state.extraChapter);
        const next = {
          ...plan,
          days: plan.days.map((d) => (d.n === day.n
            ? { ...d, items: [...d.items,
              { book: state.extraBook, chapter, done: false, extra: true }] }
            : d))
        };
        replacePlan(next);
        state.notice = `Leitura adicional ${formatReference(state.extraBook, chapter)} `
          + `acrescentada ao Dia ${day.n}.`;
        render();
      });
      root.querySelector('[data-rp-mark-bible]')?.addEventListener('click', () => {
        state.markInBible = !state.markInBible;
        persist();
        render();
      });
      root.querySelector('[data-rp-extra]')?.addEventListener('toggle', (ev) => {
        state.extraOpen = ev.target.open;
      });
      root.querySelector('[data-rp-more]')?.addEventListener('click', () => {
        state.moreOpen = !state.moreOpen;
        render();
      });
      root.querySelector('[data-rp-clear]')?.addEventListener('click', () => {
        state.moreOpen = false;
        state.confirmClearId = plan.id;
        render();
      });
      root.querySelector('[data-rp-clear-cancel]')?.addEventListener('click', () => {
        state.confirmClearId = '';
        render();
      });
      root.querySelector('[data-rp-clear-confirm]')?.addEventListener('click', () => {
        replacePlan({
          ...plan,
          days: plan.days.map((d) => ({
            ...d, items: d.items.map((it) => ({ ...it, done: false }))
          }))
        });
        state.confirmClearId = '';
        state.notice = `Marcações de “${plan.title}” limpas.`;
        render();
      });
      root.querySelectorAll('[data-rp-check]').forEach((box) => {
        box.addEventListener('change', () => {
          const [dayN, idx] = String(box.getAttribute('data-rp-check'))
            .split(':').map(Number);
          toggleItem(plan, dayN, idx, box.checked);
        });
      });
      root.querySelector('[data-rp-open-bible]')?.addEventListener('click', () => {
        const day = shownDay();
        const item = day && (day.items.find((it) => !it.done) || day.items[0]);
        if (item && typeof opts.onNavigateVerse === 'function') {
          opts.onNavigateVerse({ book: item.book, chapter: item.chapter, verse: 1 });
        }
      });
      root.querySelector('[data-rp-listen]')?.addEventListener('click', () => {
        listenToday(plan);
      });
      root.querySelector('[data-rp-day-done]')?.addEventListener('click', () => {
        const day = shownDay();
        if (day) toggleDay(plan, day.n, true);
      });
      root.querySelector('[data-rp-recalc]')?.addEventListener('click', () => {
        const next = recalculatePlanFromToday(plan, toIsoDate());
        replacePlan(next);
        state.visibleDays = PAGE_SIZE;
        state.browseDayN = 0;
        state.notice = 'Plano ressincronizado a partir de hoje: os capítulos que '
          + 'faltam foram redistribuídos pelos dias restantes.';
        render();
      });
      root.querySelector('[data-rp-delete]')?.addEventListener('click', () => {
        state.moreOpen = false;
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
        if (state.tapAction === 'marcar') {
          const day = shownDay();
          const idx = day ? day.items.findIndex(
            (it) => it.book === ref.book && it.chapter === ref.chapter) : -1;
          if (day && idx >= 0) {
            toggleItem(plan, day.n, idx, !day.items[idx].done);
            return;
          }
        }
        if (state.tapAction === 'ouvir') {
          listenChapter(plan, ref);
          return;
        }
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
        const presets = presetsForGroup(f.kind);
        if (presets.length && !presets.some((preset) => preset.id === f.preset)) {
          f.preset = presets[0].id;
          f.presetDays = presets[0].days;
        }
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
    root.querySelector('[data-rp-form-preset]')?.addEventListener('change', (ev) => {
      f.preset = ev.target.value;
      const preset = READING_PLAN_PRESETS.find((preset) => preset.id === f.preset);
      if (preset) f.presetDays = preset.days;
      rerenderForm();
    });
    root.querySelector('[data-rp-form-preset-days]')?.addEventListener('change', (ev) => {
      f.presetDays = Math.max(7, Math.min(3650,
        Math.floor(Number(ev.target.value) || 365)));
    });
    root.querySelector('[data-rp-form-rhythm-days]')?.addEventListener('change', (ev) => {
      f.rhythmDays = Math.max(7, Math.min(3650,
        Math.floor(Number(ev.target.value) || 365)));
    });
    [['repeat-at', 'repeatAt'], ['repeat-gospels', 'repeatGospels'],
      ['repeat-psalms', 'repeatPsalms'], ['repeat-proverbs', 'repeatProverbs'],
      ['repeat-nt', 'repeatNt']].forEach(([attr, key]) => {
      root.querySelector(`[data-rp-form-${attr}]`)?.addEventListener('change', (ev) => {
        f[key] = Number(ev.target.value) || 0;
      });
    });
    root.querySelector('[data-rp-form-import]')?.addEventListener('input', (ev) => {
      f.importText = ev.target.value;
    });
    root.querySelector('[data-rp-paste]')?.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          f.importText = text;
          state.notice = 'Texto colado da área de transferência. Confira e toque em Criar plano.';
        } else {
          state.notice = 'A área de transferência está vazia. Cole o texto no campo acima.';
        }
      } catch (err) {
        state.notice = 'Não foi possível ler a área de transferência aqui. '
          + 'Toque no campo de texto e cole manualmente.';
      }
      rerenderForm();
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
        state.markInBible = fresh.markInBible !== false;
        state.loadError = fresh.error;
        render();
      }
    });
  }

  render();
  return () => { destroyed = true; };
}
