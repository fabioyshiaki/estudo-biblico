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
 * - Passagens em camadas: Structured Scripture (8 passagens, 4 camadas).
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

export function renderSemanticExplorer(container, { book = 40, chapter = 1, verse = 1 } = {}) {
  if (!container) return;
  let activeSub = 'nave';
  let abortController = null;
  const state = { query: '', selectedTopicId: '', tradition: '', selectedChakirah: '', selectedPassage: '' };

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
        progressEl.textContent = ` ${(err && err.message) || 'Falha no download. Confira a internet e tente de novo.'}`;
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
    body.innerHTML = '<p class="vs-sem-muted">Calculando o perfil semântico do livro no Texto Original…</p>';
    let profile = [];
    try {
      profile = await getSemanticDomainProfile({ books: [book], limit: 93 });
    } catch (err) {
      profile = [];
    }
    if (!profile.length) {
      body.innerHTML = `<div class="vs-sem-card"><p>Perfil de domínios indisponível para ${escapeHtml(getBookName(book))} neste aparelho
        (o banco do Texto Original pode não estar instalado). Os 93 domínios semânticos de Louw-Nida classificam o vocabulário
        do Novo Testamento por campo de significado — por exemplo, comunicação, emoções, movimento e tempo.</p></div>`;
      return;
    }
    const max = Math.max(...profile.map((p) => p.count), 1);
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Domínios semânticos de ${escapeHtml(getBookName(book))}</h3>
        <p class="vs-sem-muted">Os 93 domínios de Louw-Nida agrupam as palavras gregas por campo de significado.
        Abaixo, os domínios mais frequentes neste livro, contados token a token no Texto Original já embutido — sem download novo.</p>
        ${profile.map((p) => `
          <div style="display:grid;grid-template-columns:minmax(140px,1fr) 2fr auto;gap:8px;align-items:center;margin:5px 0;">
            <span>${escapeHtml(p.code)}. ${escapeHtml(p.labelPt || '')}</span>
            <span class="vs-sem-bar"><div style="width:${Math.round((p.count / max) * 100)}%"></div></span>
            <span>${Number(p.count).toLocaleString('pt-BR')}</span>
          </div>`).join('')}
        <p class="vs-sem-muted">Fonte: Texto Original do aplicativo (domínios Louw-Nida; Nestle 1904 do Center for Biblical Languages and Computing, MIT).</p>
      </div>`;
  }

  async function renderVirtudes() {
    const virtues = await ensurePackage('tiny-virtues-virtudes');
    if (!virtues) return;
    const traditions = [...new Set(virtues.map((v) => v.tradition).filter(Boolean))].sort();
    const filtered = state.tradition ? virtues.filter((v) => v.tradition === state.tradition) : virtues;
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Virtudes e vícios por tradição</h3>
        <p class="vs-sem-muted">Compare como cada tradição define coragem, humildade, generosidade e outras virtudes. Definições em inglês, como na fonte.</p>
        <p>${['', ...traditions].map((t) => `<button type="button" class="vs-sem-chip" data-sem-tradition="${escapeHtml(t)}">${escapeHtml(t || 'Todas')}</button>`).join(' ')}</p>
        ${filtered.map((v) => `
          <p style="margin:10px 0 2px;"><strong>${escapeHtml(v.virtue)}</strong>
          <span class="vs-sem-muted">• ${escapeHtml(v.tradition)} • ${escapeHtml(v.listName)}</span></p>
          <p style="margin:0;">${escapeHtml(v.definition)}</p>`).join('')}
        ${creditHtml('tiny-virtues-virtudes')}
      </div>`;
    body.querySelectorAll('[data-sem-tradition]').forEach((btn) => {
      btn.addEventListener('click', () => { state.tradition = btn.dataset.semTradition; renderVirtudes(); });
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

  async function renderCamadas() {
    const records = await ensurePackage('structured-scripture');
    if (!records) return;
    const selected = records.find((r) => r.id === state.selectedPassage) || records[0] || null;
    body.innerHTML = `
      <div class="vs-sem-card">
        <h3 style="margin-top:0;">Passagens em camadas</h3>
        <p class="vs-sem-muted">Oito passagens-chave anotadas em camadas: o que aconteceu, o significado teológico, o significado para a vida e perguntas para refletir. Formato estruturado em inglês.</p>
        <p>${records.map((r) => `<button type="button" class="vs-sem-chip" data-sem-passage="${escapeHtml(r.id)}">${escapeHtml(r.passage)}</button>`).join(' ')}</p>
        ${selected ? `
          <h4>${escapeHtml(selected.passage)}${selected.temporal ? ` <span class="vs-sem-muted">• ${escapeHtml(selected.temporal)}</span>` : ''}</h4>
          ${[['O que aconteceu', selected.text], ['Significado teológico', selected.theology],
             ['Significado para a vida', selected.humanMeaning], ['Perguntas para refletir', selected.questions]]
            .filter(([, v]) => v)
            .map(([label, v]) => `<p style="margin:12px 0 2px;"><strong>${label}</strong></p><div class="vs-sem-pre">${escapeHtml(v)}</div>`).join('')}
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
