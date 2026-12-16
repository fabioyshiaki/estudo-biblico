/**
 * Estúdio Visual → Tópicos de Nave.
 *
 * Índice Tópico de Nave (pacote baixável): busca por tema, subtópicos e
 * referências tocáveis; tópicos do versículo atual (índice reverso).
 * Pacote não instalado mostra explicação e botão de baixar ali mesmo
 * (progresso/cancelar); depois o uso é offline. Crédito/licença visíveis.
 * (Domínios Louw-Nida e Virtudes & Vícios removidos a pedido do Fabio em
 * 16/12/2026; o DNA Semântico em Texto Original continua sendo o recurso
 * de domínios.)
 */

import { getBookName, getBookAbbr } from '../core/canon.js';
import {
  getDataPackageRecords,
  getDataPackageStatus,
  installDataPackage,
  formatBytes,
  sanitizeDownloadError
} from '../formats/data-packages-service.js';
import { getDataPackageById } from '../formats/data-packages-catalog.js';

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

export function renderSemanticExplorer(container, { book = 40, chapter = 1, verse = 1 } = {}) {
  if (!container) return;
  let abortController = null;
  const state = { query: '', selectedTopicId: '' };

  container.innerHTML = `
    <style>
      .vs-sem-wrap{padding:12px;max-width:1100px;margin:0 auto;}
      .vs-sem-card{border:1px solid var(--border,rgba(127,127,127,.35));border-radius:12px;padding:14px;margin-bottom:10px;}
      .vs-sem-chip{display:inline-block;margin:2px;padding:3px 9px;border-radius:999px;border:1px solid var(--border,rgba(127,127,127,.4));background:transparent;color:inherit;cursor:pointer;font-size:.86em;}
      .vs-sem-search{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border,rgba(127,127,127,.4));background:transparent;color:inherit;margin-bottom:10px;box-sizing:border-box;}
      .vs-sem-muted{opacity:.75;font-size:.92em;}
    </style>
    <div class="vs-sem-wrap">
      <div data-sem-body><p class="vs-sem-muted">Carregando…</p></div>
    </div>`;

  const body = container.querySelector('[data-sem-body]');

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
        <button type="button" class="vs-sem-chip" data-sem-install>Baixar e instalar agora</button>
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
        renderNave();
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

  renderNave();
}
