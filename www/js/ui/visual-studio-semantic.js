/**
 * Estúdio Visual → Semântica & Tópicos.
 *
 * Aplicações sobre os pacotes de dados baixáveis (data-packages-*) unidas ao
 * que o app já tem, sem repetir:
 * - Tópicos de Nave: busca por tema, subtópicos e referências tocáveis;
 *   tópicos do versículo atual (índice reverso).
 * - Domínios Louw-Nida: perfil semântico do livro atual a partir do Texto
 *   Original já embutido (93 domínios), sem download novo.
 * - Virtudes & Vícios: tiny-virtues (virtudes/vícios de nove tradições; histórias fora por licença das citações).
 * - Desacordos teológicos: Hekhal Chakirot entre tradições abraâmicas.
 * - Passagens em camadas: Structured Scripture (8 passagens, 4 camadas),
 *   notação simbólica humanizada para pt-BR (original recolhível).
 * - Domínios Louw-Nida: só resumo — a lista completa é o DNA Semântico de
 *   Texto Original (sem duplicar aqui).
 *
 * Pacote não instalado mostra explicação e botão de baixar ali mesmo
 * (progresso/cancelar); depois o uso é offline. Crédito/licença sempre visíveis.
 */

import { getBookName, getBookAbbr } from '../core/canon.js';
import {
  getDataPackageRecords,
  getDataPackageStatus,
  installDataPackage,
  formatBytes
} from '../formats/data-packages-service.js';
import { getDataPackageById } from '../formats/data-packages-catalog.js';
import { getSemanticDomainProfile } from '../formats/macula-service.js';
import {
  humanizeStructuredScripture,
  parseScriptureRef,
  sanitizeDownloadError
} from '../formats/structured-scripture-humanizer.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function refChip(ref) {
  const label = `${getBookAbbr(ref.book)} ${ref.chapter}:${ref.verse}`;
  return `<button type="button" class="vs-sem-chip" data-bible-ref="${ref.book}.${ref.chapter}.${ref.verse}">${escapeHtml(label)}</button>`;
}

const SUB_TABS = [
  { id: 'nave', label: 'Tópicos de Nave', pkg: 'nave-topicos' },
  { id: 'dominios', label: 'Domínios Louw-Nida', pkg: null },
  { id: 'virtudes', label: 'Virtudes & Vícios', pkg: 'tiny-virtues-virtudes' },
  { id: 'desacordos', label: 'Desacordos teológicos', pkg: 'hekhal-desacordos' },
  { id: 'camadas', label: 'Passagens em camadas', pkg: 'structured-scripture' }
];

// Rótulos pt-BR das tradições e das virtudes/vícios mais comuns do
// tiny-virtues; nome sem tradução fica no original, ao lado do traduzido.
const TRADITION_LABELS_PT = {
  christian: 'Cristã', buddhist: 'Budista', taoist: 'Taoísta',
  confucian: 'Confucionista', islamic: 'Islâmica', jewish: 'Judaica',
  hindu: 'Hindu', stoic: 'Estoica', rationalist: 'Racionalista'
};

const VIRTUE_LABELS_PT = {
  justice: 'justiça', injustice: 'injustiça', wisdom: 'sabedoria',
  humility: 'humildade', pride: 'orgulho', temperance: 'temperança',
  intemperance: 'intemperança', anger: 'ira', wrath: 'ira', gluttony: 'gula',
  patience: 'paciência', truthfulness: 'veracidade', truth: 'verdade',
  equanimity: 'equanimidade', meekness: 'mansidão', envy: 'inveja',
  sloth: 'preguiça', benevolence: 'benevolência', righteousness: 'retidão',
  cleanliness: 'limpeza', purity: 'pureza', cowardice: 'covardia',
  courage: 'coragem', faith: 'fé', charity: 'caridade', fortitude: 'fortaleza',
  adultery: 'adultério', gentleness: 'mansidão', avarice: 'avareza',
  fornication: 'fornicação', joy: 'alegria', peace: 'paz', stealing: 'roubo',
  theft: 'furto', giving: 'generosidade', generosity: 'generosidade',
  virtue: 'virtude', renunciation: 'renúncia', energy: 'energia',
  determination: 'determinação', 'loving-kindness': 'bondade amorosa',
  liberality: 'liberalidade', chastity: 'castidade',
  'brotherly love': 'amor fraterno', diligence: 'diligência',
  covetousness: 'cobiça', lust: 'luxúria', propriety: 'propriedade',
  sincerity: 'sinceridade', steadiness: 'firmeza', forgiveness: 'perdão',
  'self-control': 'autocontrole', knowledge: 'conhecimento',
  'absence of anger': 'ausência de ira', rebellion: 'rebelião',
  watchfulness: 'vigilância', zeal: 'zelo', separation: 'separação',
  piety: 'piedade', 'fear of sin': 'temor do pecado', holiness: 'santidade',
  curiosity: 'curiosidade', relinquishment: 'desapego', lightness: 'leveza',
  evenness: 'equilíbrio', argument: 'argumento', empiricism: 'empirismo',
  simplicity: 'simplicidade', perfectionism: 'perfeccionismo',
  precision: 'precisão', scholarship: 'erudição', 'the void': 'o vazio',
  folly: 'tolice', economy: 'economia', compassion: 'compaixão',
  'taking life': 'tirar a vida', 'false speech': 'fala falsa',
  'abstaining from taking life': 'abster-se de tirar a vida',
  'abstaining from killing': 'abster-se de matar',
  'abstaining from false speech': 'abster-se de fala falsa',
  'abstaining from lies': 'abster-se de mentiras',
  'abstaining from slander': 'abster-se de calúnia',
  'abstaining from stealing': 'abster-se de roubar',
  'eschewing theft': 'evitar o furto',
  'taking what is not given': 'tomar o que não foi dado',
  'abstaining from taking what is not given': 'abster-se de tomar o que não foi dado',
  'sexual misconduct': 'conduta sexual indevida',
  'abstaining from sexual misconduct': 'abster-se de conduta sexual indevida',
  'taking intoxicants': 'usar intoxicantes',
  love: 'amor', hope: 'esperança', kindness: 'bondade', goodness: 'bondade',
  'self control': 'autocontrole', greed: 'ganância', hatred: 'ódio',
  delusion: 'ilusão', ignorance: 'ignorância', attachment: 'apego',
  aversion: 'aversão', honesty: 'honestidade', gratitude: 'gratidão',
  contentment: 'contentamento', discipline: 'disciplina',
  obedience: 'obediência', reverence: 'reverência', mercy: 'misericórdia',
  compassionateness: 'compaixão', nonviolence: 'não violência',
  'non-violence': 'não violência', harmlessness: 'inofensividade',
  modesty: 'modéstia', frugality: 'frugalidade', prudence: 'prudência',
  perseverance: 'perseverança', endurance: 'resistência',
  magnanimity: 'magnanimidade', beneficence: 'beneficência',
  fidelity: 'fidelidade', loyalty: 'lealdade', respect: 'respeito',
  tolerance: 'tolerância', acceptance: 'aceitação', awareness: 'atenção',
  mindfulness: 'atenção plena', concentration: 'concentração',
  meditation: 'meditação', insight: 'discernimento',
  discrimination: 'discernimento'
};

function virtueLabelPt(name) {
  const key = String(name || '').trim().toLowerCase();
  return VIRTUE_LABELS_PT[key] || '';
}

function normalizeSearchText(value) {
  return String(value || '').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Cache das traduções de definições no aparelho (só o que o usuário pediu).
const VIRTUE_TRANSLATION_CACHE_KEY = 'vs-virtues-pt-cache-v1';
function readVirtueTranslationCache() {
  try {
    return JSON.parse(window.localStorage.getItem(VIRTUE_TRANSLATION_CACHE_KEY) || '{}');
  } catch (err) { return {}; }
}
function writeVirtueTranslationCache(cache) {
  try {
    window.localStorage.setItem(VIRTUE_TRANSLATION_CACHE_KEY, JSON.stringify(cache));
  } catch (err) { /* sem cache: a tradução continua na tela */ }
}

export function renderSemanticExplorer(container, { book = 40, chapter = 1, verse = 1 } = {}) {
  if (!container) return;
  let activeSub = 'nave';
  let abortController = null;
  const state = { query: '', selectedTopicId: '', tradition: 'christian', virtueQuery: '', selectedChakirah: '', selectedPassage: '' };

  container.innerHTML = `
    <style>
      .vs-sem-wrap{padding:12px;max-width:1100px;margin:0 auto;}
      .vs-sem-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;}
      .vs-sem-tab{padding:7px 12px;border-radius:999px;border:1px solid var(--border,rgba(127,127,127,.4));background:transparent;color:inherit;cursor:pointer;}
      .vs-sem-tab.is-active{background:var(--accent,#2563eb);color:#fff;border-color:transparent;}
      .vs-sem-card{border:1px solid var(--border,rgba(127,127,127,.35));border-radius:12px;padding:14px;margin-bottom:10px;}
      .vs-sem-chip{display:inline-block;margin:2px;padding:3px 9px;border-radius:999px;border:1px solid var(--border,rgba(127,127,127,.4));background:transparent;color:inherit;cursor:pointer;font-size:.86em;}
      .vs-sem-search{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border,rgba(127,127,127,.4));background:transparent;color:inherit;margin-bottom:10px;box-sizing:border-box;}
      .vs-sem-muted{opacity:.75;font-size:.92em;}
      .vs-sem-bar{height:10px;border-radius:999px;background:rgba(127,127,127,.25);overflow:hidden;}
      .vs-sem-bar>div{height:100%;background:var(--accent,#2563eb);}
      .vs-sem-pre{white-space:pre-wrap;word-break:break-word;font-family:inherit;}
      .vs-sem-layer{margin-top:16px;}
      .vs-sem-layer>h4{margin:0 0 6px;}
      .vs-sem-block-h{margin:14px 0 4px;font-size:1em;}
      .vs-sem-block-sub{margin:12px 0 2px;font-weight:600;}
      .vs-sem-block-p{margin:4px 0;}
      .vs-sem-note{margin:6px 0;opacity:.85;font-size:.94em;}
      .vs-sem-list{margin:4px 0 8px;padding-left:20px;}
      .vs-sem-list li{margin:3px 0;}
      .vs-sem-refs{margin:6px 0;}
      .vs-sem-original{margin-top:8px;}
      .vs-sem-original summary{cursor:pointer;opacity:.8;font-size:.92em;}
      .vs-sem-original pre{white-space:pre-wrap;word-break:break-word;font-size:.85em;opacity:.85;}
      .vs-sem-virtue{border:1px solid var(--border,rgba(127,127,127,.3));border-radius:10px;padding:8px 12px;margin:8px 0;}
      .vs-sem-virtue summary{cursor:pointer;}
      .vs-sem-open-btn{padding:9px 16px;border-radius:999px;border:1px solid transparent;background:var(--accent,#2563eb);color:#fff;cursor:pointer;font-size:1em;}
    </style>
    <div class="vs-sem-wrap">
      <div class="vs-sem-tabs" role="tablist">
        ${SUB_TABS.map((t) => `<button type="button" class="vs-sem-tab${t.id === activeSub ? ' is-active' : ''}" data-sem-sub="${t.id}">${escapeHtml(t.label)}</button>`).join('')}
      </div>
      <div data-sem-body><p class="vs-sem-muted">Carregando…</p></div>
    </div>`;

  const body = container.querySelector('[data-sem-body]');
  container.querySelectorAll('[data-sem-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSub = btn.dataset.semSub;
      container.querySelectorAll('[data-sem-sub]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderSub();
    });
  });

  function creditHtml(pkgId) {
    const pkg = getDataPackageById(pkgId);
    if (!pkg) return '';
    return `<p class="vs-sem-muted">Fonte: ${escapeHtml(pkg.credit || '')} • Licença: ${escapeHtml(pkg.license || '')}
      ${pkg.sourceUrl ? `• <a href="${escapeHtml(pkg.sourceUrl)}" target="_blank" rel="noopener noreferrer">fonte oficial</a>` : ''}</p>`;
  }

  async function ensurePackage(pkgId) {
    const status = await getDataPackageStatus(pkgId);
    if (status.installed) return getDataPackageRecords(pkgId);
    const pkg = getDataPackageById(pkgId);
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">${escapeHtml(pkg.title)}</h3>
        <p>${escapeHtml(pkg.description)}</p>
        <p class="vs-sem-muted">Download de ${formatBytes(pkg.sizeBytes || 0)} da fonte oficial, guardado no aparelho para uso offline. Sem custo e sem chave. Também dá para gerenciar em Configurações → Dados &amp; Offline.</p>
        ${creditHtml(pkgId)}
        <button type="button" class="vs-sem-tab is-active" data-sem-install>Baixar e instalar agora</button>
        <span data-sem-progress class="vs-sem-muted"></span>
      </div>`;
    const progressEl = body.querySelector('[data-sem-progress]');
    body.querySelector('[data-sem-install]').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      abortController = typeof AbortController === 'function' ? new AbortController() : null;
      try {
        await installDataPackage(pkgId, {
          signal: abortController ? abortController.signal : undefined,
          onProgress: (p) => {
            progressEl.textContent = p.phase === 'download'
              ? ` Baixando… ${p.total ? Math.min(100, Math.round((p.received / p.total) * 100)) + '%' : formatBytes(p.received)}`
              : ' Extraindo e salvando…';
          }
        });
        renderSub();
      } catch (err) {
        progressEl.textContent = ` ${sanitizeDownloadError(err)}`;
        ev.target.disabled = false;
      }
    });
    return null;
  }

  async function renderNave() {
    const records = await ensurePackage('nave-topicos');
    if (!records) return;
    const query = state.query.trim().toLowerCase();
    const filtered = query
      ? records.filter((r) => r.name.toLowerCase().includes(query)).slice(0, 80)
      : records.slice(0, 80);
    const selected = records.find((r) => r.id === state.selectedTopicId) || null;
    // Tópicos do versículo atual (índice reverso sobre as referências).
    const verseTopics = [];
    records.forEach((r) => {
      const hit = r.subtopics.some((s) => s.refs.some((ref) => ref.book === book && ref.chapter === chapter && ref.verse === verse));
      if (hit) verseTopics.push(r);
    });
    body.innerHTML = `
      <input class="vs-sem-search" data-sem-query placeholder="Buscar tópico (em inglês, como na obra: ex. FAITH, PRAYER, LOVE)…" value="${escapeHtml(state.query)}">
      <div class="vs-sem-card">
        <strong>Tópicos de ${escapeHtml(getBookName(book))} ${chapter}:${verse}</strong>
        <p class="vs-sem-muted">${verseTopics.length
          ? verseTopics.map((r) => `<button type="button" class="vs-sem-chip" data-sem-topic="${escapeHtml(r.id)}">${escapeHtml(r.name)}</button>`).join(' ')
          : 'Nenhum tópico de Nave aponta para este versículo.'}</p>
      </div>
      ${selected ? `
        <div class="vs-sem-card">
          <h3 style="margin-top:0;">${escapeHtml(selected.name)}</h3>
          ${selected.subtopics.map((s) => `
            <p style="margin:8px 0 2px;"><strong>${escapeHtml(s.label)}</strong>
            ${s.description && s.description !== s.label ? `<span class="vs-sem-muted">— ${escapeHtml(s.description)}</span>` : ''}</p>
            <p style="margin:0 0 6px;">${s.refs.map(refChip).join(' ') || escapeHtml(s.refsText)}</p>`).join('')}
          ${creditHtml('nave-topicos')}
        </div>` : ''}
      <div class="vs-sem-card">
        <strong>${query ? `${filtered.length} tópico(s) encontrados` : 'Tópicos (A–Z)'}</strong>
        <p>${filtered.map((r) => `<button type="button" class="vs-sem-chip" data-sem-topic="${escapeHtml(r.id)}">${escapeHtml(r.name)} (${r.refCount})</button>`).join(' ')}</p>
        ${creditHtml('nave-topicos')}
      </div>`;
    const input = body.querySelector('[data-sem-query]');
    input.addEventListener('input', () => { state.query = input.value; renderNave(); restoreFocus(input); });
    body.querySelectorAll('[data-sem-topic]').forEach((btn) => {
      btn.addEventListener('click', () => { state.selectedTopicId = btn.dataset.semTopic; renderNave(); });
    });
  }

  function restoreFocus(oldInput) {
    const input = body.querySelector('[data-sem-query]');
    if (input) {
      input.focus();
      const end = input.value.length;
      try { input.setSelectionRange(end, end); } catch (err) { /* ignora */ }
    }
    void oldInput;
  }

  async function renderDominios() {
    // Resumo apenas: a lista completa dos domínios já existe em
    // Texto Original → Domínios (DNA Semântico do livro). Não duplicar aqui.
    body.innerHTML = '<p class="vs-sem-muted">Calculando o resumo semântico do livro…</p>';
    let profile = [];
    try {
      profile = await getSemanticDomainProfile({ books: [book], limit: 3 });
    } catch (err) {
      profile = [];
    }
    const bookName = getBookName(book);
    const topHtml = profile.length
      ? `<p style="margin:8px 0 2px;"><strong>Domínios mais frequentes em ${escapeHtml(bookName)}:</strong></p>
         <ul class="vs-sem-list">${profile.map((item) => {
           // labelPt já traz o código ("92. …"): nunca prefixar de novo.
           const label = /^\d+\./.test(item.labelPt || '')
             ? item.labelPt
             : `${item.code}. ${item.labelPt || ''}`;
           return `<li>${escapeHtml(label)} — ${Number(item.count).toLocaleString('pt-BR')} ocorrências</li>`;
         }).join('')}</ul>`
      : `<p class="vs-sem-muted">Resumo indisponível para ${escapeHtml(bookName)} neste aparelho
         (o banco do Texto Original pode não estar instalado).</p>`;
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Domínios semânticos de Louw-Nida</h3>
        <p>Os 93 domínios de Louw-Nida classificam o vocabulário grego do Novo Testamento
        por campo de significado — por exemplo, comunicação, emoções, movimento e tempo.
        Contando token a token no Texto Original, eles mostram o “DNA semântico” de cada livro:
        quais campos de significado mais aparecem nele.</p>
        ${topHtml}
        <p class="vs-sem-muted">A lista completa, com todos os domínios e os versículos de cada um,
        fica em Texto Original → Domínios (DNA Semântico), para não duplicar aqui.</p>
        <button type="button" class="vs-sem-open-btn" data-sem-open-macula>
          Abrir DNA Semântico de ${escapeHtml(bookName)} em Texto Original
        </button>
        <span data-sem-macula-hint class="vs-sem-muted"></span>
        <p class="vs-sem-muted">Fonte: Texto Original do aplicativo (domínios Louw-Nida; Nestle 1904 do Center for Biblical Languages and Computing, MIT).</p>
      </div>`;
    body.querySelector('[data-sem-open-macula]').addEventListener('click', () => {
      // Mecanismo real do Estúdio Visual: a aba Texto Original abre já em
      // Domínios (DNA Semântico) e no livro selecionado.
      const doc = container.ownerDocument || document;
      const tabBtn = doc.querySelector('[data-vs-tab="macula"]');
      if (tabBtn) { tabBtn.click(); return; }
      body.querySelector('[data-sem-macula-hint]').textContent =
        ' Toque na aba “Texto Original (AT/NT)” do Estúdio Visual e depois em “Domínios”.';
    });
  }

  async function renderVirtudes() {
    const virtues = await ensurePackage('tiny-virtues-virtudes');
    if (!virtues) return;
    const traditions = [...new Set(virtues.map((v) => v.tradition).filter(Boolean))];
    // Cristã primeiro por padrão, sem esconder as outras (chip "Todas").
    traditions.sort((a, b) => (a === 'christian' ? -1 : b === 'christian' ? 1
      : (TRADITION_LABELS_PT[a] || a).localeCompare(TRADITION_LABELS_PT[b] || b, 'pt-BR')));
    if (state.tradition && !traditions.includes(state.tradition)) state.tradition = '';
    const query = normalizeSearchText(state.virtueQuery.trim());
    const matchesQuery = (v) => !query || normalizeSearchText([
      v.virtue, virtueLabelPt(v.virtue), v.tradition,
      TRADITION_LABELS_PT[v.tradition] || '', v.definition, v.listName
    ].join(' ')).includes(query);
    const filtered = virtues.filter((v) =>
      (!state.tradition || v.tradition === state.tradition) && matchesQuery(v));
    const MAX_CARDS = 120;
    const visible = filtered.slice(0, MAX_CARDS);
    const byTradition = new Map();
    visible.forEach((v) => {
      if (!byTradition.has(v.tradition)) byTradition.set(v.tradition, []);
      byTradition.get(v.tradition).push(v);
    });
    const cache = readVirtueTranslationCache();

    const cardHtml = (v) => {
      const labelPt = virtueLabelPt(v.virtue);
      const title = labelPt
        ? `${escapeHtml(labelPt)} <span class="vs-sem-muted">(${escapeHtml(v.virtue)})</span>`
        : escapeHtml(v.virtue);
      const kindLabel = v.kind === 'vice' ? 'vício' : 'virtude';
      const cached = cache[v.id];
      return `
        <details class="vs-sem-virtue">
          <summary><strong>${title}</strong>
            <span class="vs-sem-muted">• ${kindLabel}</span></summary>
          <p class="vs-sem-muted" style="margin:6px 0 2px;">Lista: ${escapeHtml(v.listName)}</p>
          <p style="margin:2px 0;" data-virtue-definition>${escapeHtml(cached || v.definition)}</p>
          <p class="vs-sem-muted" style="margin:2px 0;" data-virtue-translation-note>
            ${cached ? 'Tradução automática guardada no aparelho. ' : ''}Definição original em inglês, como na fonte.</p>
          <button type="button" class="vs-sem-chip" data-virtue-translate="${escapeHtml(v.id)}">
            ${cached ? 'Ver definição original' : 'Traduzir definição'}
          </button>
          <span class="vs-sem-muted" data-virtue-translate-status></span>
        </details>`;
    };

    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Virtudes e vícios por tradição</h3>
        <p class="vs-sem-muted">Compare como cada tradição define coragem, humildade, generosidade
        e outras virtudes. Nomes e tradições em português; definições em inglês, como na fonte —
        o botão “Traduzir definição” traduz só aquela, sob demanda, usando a franquia gratuita
        do Cloud Translation (500 mil caracteres/mês, sem custo dentro da franquia) e guarda a
        tradução no aparelho.</p>
        <input class="vs-sem-search" data-sem-query placeholder="Buscar virtude, tradição ou palavra da definição…"
          value="${escapeHtml(state.virtueQuery)}">
        <p>${[['', 'Todas'], ...traditions.map((t) => [t, TRADITION_LABELS_PT[t] || t])]
          .map(([value, label]) => `<button type="button" class="vs-sem-chip" data-sem-tradition="${escapeHtml(value)}"
            ${state.tradition === value ? 'style="border-color:var(--accent,#2563eb);font-weight:600;"' : ''}>${escapeHtml(label)}</button>`).join(' ')}</p>
        <p class="vs-sem-muted">${filtered.length} registro(s)${filtered.length > MAX_CARDS
          ? ` — mostrando os primeiros ${MAX_CARDS}; refine a busca ou escolha uma tradição` : ''}.</p>
        ${[...byTradition.entries()].map(([tradition, items]) => `
          <h4 class="vs-sem-block-h">${escapeHtml(TRADITION_LABELS_PT[tradition] || tradition)}
            <span class="vs-sem-muted">(${items.length})</span></h4>
          ${items.map(cardHtml).join('')}`).join('')}
        ${creditHtml('tiny-virtues-virtudes')}
      </div>`;

    const input = body.querySelector('[data-sem-query]');
    input.addEventListener('input', () => {
      state.virtueQuery = input.value;
      renderVirtudes();
      restoreFocus(input);
    });
    body.querySelectorAll('[data-sem-tradition]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tradition = btn.dataset.semTradition;
        renderVirtudes();
      });
    });
    body.querySelectorAll('[data-virtue-translate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const record = virtues.find((v) => v.id === btn.dataset.virtueTranslate);
        if (!record) return;
        const card = btn.closest('.vs-sem-virtue');
        const definitionEl = card.querySelector('[data-virtue-definition]');
        const noteEl = card.querySelector('[data-virtue-translation-note]');
        const statusEl = card.querySelector('[data-virtue-translate-status]');
        const showingTranslation = Boolean(cache[record.id])
          && definitionEl.textContent === cache[record.id];
        if (showingTranslation) {
          definitionEl.textContent = record.definition;
          btn.textContent = 'Ver tradução guardada';
          return;
        }
        if (cache[record.id]) {
          definitionEl.textContent = cache[record.id];
          btn.textContent = 'Ver definição original';
          return;
        }
        btn.disabled = true;
        statusEl.textContent = ' Traduzindo…';
        try {
          const { translateTextsWithCloudTranslation } =
            await import('../ai/google-cloud-services.js');
          const result = await translateTextsWithCloudTranslation([record.definition], {
            targetLang: 'pt', sourceLang: 'en'
          });
          if (!result || !result.ok || !result.translations[0]) {
            statusEl.textContent = ` ${(result && result.reason)
              || 'Não foi possível traduzir agora. Confira a internet e tente de novo.'}`;
            btn.disabled = false;
            return;
          }
          cache[record.id] = result.translations[0];
          writeVirtueTranslationCache(cache);
          definitionEl.textContent = cache[record.id];
          noteEl.textContent = 'Tradução automática (Cloud Translation, franquia gratuita) guardada no aparelho. Original em inglês no botão abaixo.';
          btn.textContent = 'Ver definição original';
          statusEl.textContent = '';
        } catch (err) {
          statusEl.textContent = ` ${sanitizeDownloadError(err)}`;
        }
        btn.disabled = false;
      });
    });
  }

  async function renderDesacordos() {
    const records = await ensurePackage('hekhal-desacordos');
    if (!records) return;
    const chakirot = records.filter((r) => r.kind === 'chakirah');
    const holders = records.filter((r) => r.kind === 'holder');
    const selected = chakirot.find((c) => c.id === state.selectedChakirah) || chakirot[0] || null;
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Linhas de desacordo teológico</h3>
        <p class="vs-sem-muted">Questões profundas que recorrem nas tradições abraâmicas, apresentadas como cada tradição as formula, sem adjudicar nenhuma. Material provisório assistido por IA, em inglês.</p>
        <p>${chakirot.map((c) => `<button type="button" class="vs-sem-chip" data-sem-chakirah="${escapeHtml(c.id)}">${escapeHtml(c.name || c.id)}</button>`).join(' ')}</p>
        ${selected ? `
          <h4>${escapeHtml(selected.name || '')}</h4>
          <p><em>${escapeHtml(selected.subtitle || '')}</em></p>
          <p>${escapeHtml(selected.definition || '')}</p>
          ${Array.isArray(selected.poles) && selected.poles.length
            ? `<p><strong>Polos:</strong> ${selected.poles.map((p) => escapeHtml(typeof p === 'string' ? p : (p.name || p.label || JSON.stringify(p)))).join(' × ')}</p>` : ''}
        ` : ''}
        <p class="vs-sem-muted">${holders.length} vozes/fontes mapeadas no grafo.</p>
        ${creditHtml('hekhal-desacordos')}
      </div>`;
    body.querySelectorAll('[data-sem-chakirah]').forEach((btn) => {
      btn.addEventListener('click', () => { state.selectedChakirah = btn.dataset.semChakirah; renderDesacordos(); });
    });
  }

  function segmentsHtml(segments) {
    return (segments || []).map((seg) => (seg.ref
      ? `<button type="button" class="vs-sem-chip" data-bible-ref="${escapeHtml(seg.ref.dataRef)}">${escapeHtml(seg.ref.label)}</button>`
      : escapeHtml(seg.text))).join('');
  }

  function blockHtml(block) {
    if (block.type === 'heading') {
      return `<h5 class="vs-sem-block-h">${segmentsHtml(block.segments)}</h5>`;
    }
    if (block.type === 'subheading') {
      return `<p class="vs-sem-block-sub">${segmentsHtml(block.segments)}</p>`;
    }
    if (block.type === 'list') {
      return `<p class="vs-sem-block-p"><strong>${escapeHtml(block.label || 'Exemplos')}:</strong></p>
        <ul class="vs-sem-list">${block.items.map((item) => `<li>${segmentsHtml(item)}</li>`).join('')}</ul>`;
    }
    if (block.type === 'refs') {
      const chips = block.refs.map((ref) =>
        `<button type="button" class="vs-sem-chip" data-bible-ref="${escapeHtml(ref.dataRef)}">${escapeHtml(ref.label)}</button>`).join(' ');
      const rest = block.segments && block.segments.length
        ? ` <span class="vs-sem-muted">${segmentsHtml(block.segments)}</span>` : '';
      return `<p class="vs-sem-refs"><strong>${escapeHtml(block.label)}:</strong> ${chips}${rest}</p>`;
    }
    if (block.type === 'note') {
      return `<p class="vs-sem-note"><strong>${escapeHtml(block.label)}:</strong> ${segmentsHtml(block.segments)}</p>`;
    }
    return `<p class="vs-sem-block-p">${segmentsHtml(block.segments)}</p>`;
  }

  async function renderCamadas() {
    const records = await ensurePackage('structured-scripture');
    if (!records) return;
    const selected = records.find((r) => r.id === state.selectedPassage) || records[0] || null;
    const humanized = selected ? humanizeStructuredScripture(selected) : null;
    const rawByLayer = selected ? {
      text: selected.text, theology: selected.theology,
      humanMeaning: selected.humanMeaning, questions: selected.questions
    } : {};
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Passagens em camadas</h3>
        <p class="vs-sem-muted">Oito passagens-chave anotadas em camadas: o que aconteceu, o significado
        teológico, o significado para a vida e perguntas para refletir. A fonte usa notação simbólica
        em inglês; aqui ela aparece traduzida para português claro, com a notação original recolhida
        no fim de cada camada. Use como molde de estudo, não como autoridade: as anotações não citam fontes.</p>
        <p>${records.map((r) => {
          const ref = parseScriptureRef(r.passage);
          const label = ref ? ref.label : r.passage;
          return `<button type="button" class="vs-sem-chip" data-sem-passage="${escapeHtml(r.id)}"
            ${selected && r.id === selected.id ? 'style="border-color:var(--accent,#2563eb);font-weight:600;"' : ''}>${escapeHtml(label)}</button>`;
        }).join(' ')}</p>
        ${humanized ? `
          <h4 style="margin-bottom:2px;">${escapeHtml(humanized.passageLabel)}
            ${humanized.passageRef
              ? `<button type="button" class="vs-sem-chip" data-bible-ref="${escapeHtml(humanized.passageRef.dataRef)}">Abrir na Bíblia</button>`
              : ''}</h4>
          ${humanized.temporalSegments.length
            ? `<p class="vs-sem-muted" style="margin-top:0;">${segmentsHtml(humanized.temporalSegments)}</p>` : ''}
          ${humanized.layers.map((layer) => `
            <div class="vs-sem-layer">
              <h4>${escapeHtml(layer.label)}</h4>
              ${layer.blocks.map(blockHtml).join('')}
              <details class="vs-sem-original">
                <summary>Ver notação original</summary>
                <pre>${escapeHtml(rawByLayer[layer.key] || '')}</pre>
              </details>
            </div>`).join('')}
        ` : ''}
        ${creditHtml('structured-scripture')}
      </div>`;
    body.querySelectorAll('[data-sem-passage]').forEach((btn) => {
      btn.addEventListener('click', () => { state.selectedPassage = btn.dataset.semPassage; renderCamadas(); });
    });
  }

  function renderSub() {
    if (activeSub === 'nave') renderNave();
    else if (activeSub === 'dominios') renderDominios();
    else if (activeSub === 'virtudes') renderVirtudes();
    else if (activeSub === 'desacordos') renderDesacordos();
    else renderCamadas();
  }

  renderSub();
}
