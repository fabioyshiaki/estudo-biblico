/**
 * Kit visual de evidência compartilhado (Lote 0 do plano das 24
 * ferramentas, 19/12/2026): selos Fato/Inferência/Modelo, grupos
 * recolhíveis nascendo fechados (acordeão), estados carregando/vazio/
 * erro copiável, rodapé de fonte/licença e pílula de referência.
 *
 * Padrão visual: Festas (cartão com borda esquerda colorida, categoria
 * em maiúsculas) + Fundação (selos e grupos). Cores de interface só
 * dos tokens de www/css/tokens.css; as três cores dos selos são as
 * semânticas fixadas no plano (verde/âmbar/roxo), iguais nos temas.
 * Sem popup: a pílula de referência só emite o clique para a tela
 * ligar no onNavigateVerse / regra do painel.
 */
import { formatReference } from '../core/canon.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';

export function escapeEvidenceHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STYLE_ID = 'ev-evidence-ui-styles';
let delegationInstalled = false;

export function ensureEvidenceUiStyles() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
    .ev-wrap { display:flex; flex-direction:column; gap:12px; color:var(--text-main); }
    .ev-muted { color:var(--text-muted); font-size:var(--fs-2); line-height:1.45; }
    .ev-note { color:var(--text-muted); font-size:var(--fs-2); line-height:1.5;
      border-left:3px solid var(--border); padding:2px 0 2px 10px; }
    .ev-row { display:flex; gap:8px; flex-wrap:wrap; align-items:end; }
    .ev-field { display:flex; flex-direction:column; gap:4px; font-size:var(--fs-2);
      font-weight:700; color:var(--text-muted); min-width:0; }
    .ev-input, .ev-area, .ev-select { border:1px solid var(--border); border-radius:var(--radius-card);
      background:var(--bg-app); color:var(--text-main); padding:10px 12px;
      font:inherit; font-size:var(--fs-4); width:100%; box-sizing:border-box; }
    .ev-area { min-height:72px; resize:vertical; }
    .ev-select:disabled, .ev-input:disabled { opacity:.6; }
    .ev-btn { border:1px solid var(--accent); background:var(--accent);
      color:var(--accent-text, #fff); border-radius:var(--radius-pill); padding:9px 16px;
      font:inherit; font-weight:800; cursor:pointer; }
    .ev-btn.ghost { background:transparent; color:var(--accent); }
    .ev-btn.small { padding:5px 11px; font-size:var(--fs-2); }
    .ev-btn:disabled { opacity:.55; cursor:default; }
    .ev-chip { border:1px solid var(--border); background:transparent;
      color:var(--text-main); border-radius:var(--radius-pill); padding:5px 12px;
      font:inherit; font-size:var(--fs-2); cursor:pointer; }
    .ev-chip.is-active { background:var(--accent); border-color:var(--accent);
      color:var(--accent-text, #fff); font-weight:800; }
    .ev-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(255px,1fr)); gap:9px; }
    .ev-card { border:1px solid var(--border); border-left:4px solid var(--accent);
      border-radius:var(--radius-card); background:var(--bg-app); padding:12px; display:flex;
      flex-direction:column; gap:6px; text-align:left; color:var(--text-main);
      box-sizing:border-box; min-width:0; }
    .ev-cat { font-size:var(--fs-1); font-weight:800; text-transform:uppercase;
      letter-spacing:.04em; color:var(--text-muted); }
    .ev-card-head { display:flex; justify-content:space-between; gap:8px;
      align-items:baseline; flex-wrap:wrap; }
    .ev-title { font-weight:800; font-size:var(--fs-4); line-height:1.35; }
    .ev-verse { font-size:var(--fs-3); line-height:1.55; }
    .ev-verse mark, .ev-original mark { background:var(--accent-soft);
      color:inherit; border-radius:var(--radius-mark); padding:0 2px; }
    .ev-original { font-size:var(--fs-5); line-height:1.6; }
    .ev-badge { display:inline-block; border:1px solid var(--border);
      border-radius:var(--radius-pill); padding:1px 8px; font-size:var(--fs-1); font-weight:800;
      white-space:nowrap; background:var(--bg-surface); }
    .ev-badge.fato { color:var(--ev-fato); border-color:var(--ev-fato); }
    .ev-badge.inferencia { color:var(--ev-inferencia); border-color:var(--ev-inferencia); }
    .ev-badge.modelo { color:var(--ev-modelo); border-color:var(--ev-modelo); }
    .ev-group { border:1px solid var(--border); border-radius:var(--radius-card);
      background:var(--bg-app); padding:0; box-sizing:border-box; }
    .ev-group > summary { cursor:pointer; padding:11px 12px; font-weight:800;
      font-size:var(--fs-3);
      list-style:none; display:flex; justify-content:space-between;
      align-items:baseline; gap:8px; color:var(--text-main); }
    .ev-group > summary::-webkit-details-marker { display:none; }
    .ev-group > summary .ev-group-summary { font-weight:600; text-transform:none;
      letter-spacing:0; color:var(--text-muted); font-size:var(--fs-2); text-align:right; }
    .ev-group-body { padding:0 12px 12px; display:flex; flex-direction:column; gap:8px; }
    .ev-status { border:1px solid var(--border); border-left:4px solid var(--accent);
      border-radius:var(--radius-card); background:var(--bg-app); padding:12px;
      display:flex; flex-direction:column; gap:6px; color:var(--text-main); }
    .ev-status.is-error { border-left-color:var(--danger); }
    .ev-status.is-empty { border-left-color:var(--border); }
    .ev-status-title { font-weight:800; font-size:var(--fs-4); }
    .ev-status-msg { color:var(--text-muted); font-size:var(--fs-3); line-height:1.5; }
    .ev-missing { display:flex; align-items:center; gap:10px; flex-wrap:wrap;
      font-size:var(--fs-3); font-weight:700; }
    .ev-missing details { font-weight:600; }
    .ev-missing summary { cursor:pointer; color:var(--accent); list-style:none; }
    .ev-missing summary::-webkit-details-marker { display:none; }
    .ev-missing .ev-missing-body { font-weight:400; color:var(--text-muted);
      font-size:var(--fs-3); line-height:1.5; margin-top:6px; max-width:640px; }
    .ev-detail { white-space:pre-wrap; word-break:break-word; font-size:var(--fs-2);
      line-height:1.45; color:var(--text-muted); background:var(--bg-surface);
      border:1px solid var(--border); border-radius:var(--radius-card); padding:8px 10px;
      margin:0; user-select:text; -webkit-user-select:text; }
    .ev-ref-pill { display:inline-flex; align-items:center; gap:4px;
      border:1px solid var(--accent); color:var(--accent); background:transparent;
      border-radius:var(--radius-pill); padding:3px 11px; font:inherit; font-size:var(--fs-2);
      font-weight:800; cursor:pointer; white-space:nowrap; }
    .ev-ref-pill.is-active { background:var(--accent); color:var(--accent-text, #fff); }
    .ev-about { font-size:var(--fs-2); color:var(--text-muted); }
    .ev-about summary { cursor:pointer; color:var(--accent); font-weight:700;
      list-style:none; display:inline-block; }
    .ev-about summary::-webkit-details-marker { display:none; }
    .ev-intro { margin:0; color:var(--text-muted); font-size:var(--fs-3); line-height:1.5; }
    .ev-source { color:var(--text-muted); font-size:var(--fs-1); line-height:1.5;
      border-top:1px solid var(--border); padding-top:8px; }
    .ev-end { text-align:center; padding:10px 12px; color:var(--text-muted);
      font-size:var(--fs-2); font-weight:600; }
    .ev-bar-track { height:5px; border-radius:var(--radius-pill); background:var(--bg-subtle);
      overflow:hidden; }
    .ev-bar-fill { height:100%; border-radius:var(--radius-pill); background:var(--accent); }
    .ev-kv { display:flex; justify-content:space-between; gap:10px;
      font-size:var(--fs-2); line-height:1.45; }
    .ev-kv > span:first-child { color:var(--text-muted); font-weight:700; }
    .ev-kv > span:last-child { text-align:right; font-variant-numeric:tabular-nums; }
  `;
    document.head.appendChild(style);
  }
  installDelegation();
}

// Acordeão + botão Copiar dos estados de erro, por delegação única:
// qualquer tela que monte os grupos/caixas ganha o comportamento sem
// precisar religar a cada renderização.
function installDelegation() {
  if (delegationInstalled || typeof document === 'undefined') return;
  delegationInstalled = true;

  document.addEventListener('toggle', (ev) => {
    const group = ev.target;
    if (!group || !group.classList || !group.classList.contains('ev-group')) return;
    if (!group.open) return;
    const container = group.closest('[data-accordion-group]');
    if (!container) return;
    container.querySelectorAll('details.ev-group[open]').forEach((other) => {
      if (other === group) return;
      // Grupo aninhado dentro do que abriu (ou pai dele) não recolhe.
      if (group.contains(other) || other.contains(group)) return;
      other.open = false;
    });
  }, true);

  document.addEventListener('click', async (ev) => {
    const btn = ev.target && ev.target.closest
      ? ev.target.closest('[data-ev-copy]')
      : null;
    if (!btn) return;
    let text = '';
    try { text = decodeURIComponent(btn.getAttribute('data-ev-copy') || ''); } catch (err) { text = ''; }
    if (!text) return;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (err) { /* tenta o caminho antigo abaixo */ }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch (err) { copied = false; }
    }
    const original = btn.getAttribute('data-ev-copy-label') || btn.textContent;
    btn.setAttribute('data-ev-copy-label', original);
    btn.textContent = copied ? 'Copiado' : 'Não foi possível copiar';
    window.setTimeout(() => { btn.textContent = original; }, 1800);
  });
}

/**
 * Selo de evidência: 'Fato' | 'Inferência' | 'Modelo'.
 * Qualquer outro valor cai em Inferência (nunca promove a Fato).
 */
export function renderEvidenceBadge(selo) {
  ensureEvidenceUiStyles();
  const clean = String(selo || '').trim();
  const kind = clean === 'Fato' ? 'fato'
    : clean === 'Modelo' ? 'modelo' : 'inferencia';
  const label = clean === 'Fato' || clean === 'Modelo' ? clean : 'Inferência';
  return `<span class="ev-badge ${kind}">${escapeEvidenceHtml(label)}</span>`;
}

/**
 * Grupo recolhível que nasce fechado (open só se pedido explicitamente).
 * Dentro de um container [data-accordion-group], abrir um recolhe os
 * irmãos (delegação em ensureEvidenceUiStyles).
 */
export function renderCollapsibleGroup({
  id = '', title = '', summary = '', bodyHtml = '', open = false
} = {}) {
  ensureEvidenceUiStyles();
  const idAttr = id ? ` id="${escapeEvidenceHtml(id)}"` : '';
  return `<details class="ev-group fd-group"${idAttr}${open ? ' open' : ''}>
    <summary><span>${escapeEvidenceHtml(title)}</span>${
      summary ? `<span class="ev-group-summary">${escapeEvidenceHtml(summary)}</span>` : ''
    }</summary>
    <div class="ev-group-body">${bodyHtml || ''}</div>
  </details>`;
}

/**
 * Estado distinto de carregando / vazio / erro, sempre em pt-BR.
 * Erro: mensagem saneada (nunca exceção crua) + detalhe copiável.
 */
export function renderStatusBox({
  kind = 'empty', title = '', message = '', copyableDetail = ''
} = {}) {
  ensureEvidenceUiStyles();
  const safeKind = ['loading', 'empty', 'error'].includes(kind) ? kind : 'empty';
  const defaultTitle = safeKind === 'loading' ? 'Carregando…'
    : safeKind === 'error' ? 'Não foi possível concluir' : 'Nada por aqui ainda';
  const safeMessage = safeKind === 'error'
    ? sanitizeUserMessage(message, {
      fallback: 'Algo falhou ao carregar esta tela. Tente de novo; se continuar, copie o detalhe abaixo.'
    })
    : String(message || '');
  const detail = String(copyableDetail || '').trim();
  const copyText = detail
    ? `${title || defaultTitle}\n${safeMessage}\n${detail}`.trim()
    : '';
  // Proposta 2 da auditoria de frontend (Fabio aprovou em 19/12/2026):
  // módulo ausente vira aviso de uma linha; arquivo, pasta e instrução
  // ficam atrás de "Como instalar", sem dominar a tela nem esconder o
  // conteúdo que existe. Vale para toda tela que usa esta caixa.
  const isMissingModule = safeKind === 'error'
    && /EstudoBiblico\/Download/.test(safeMessage)
    && /^(Falta |Foi encontrado o arquivo |O arquivo |O módulo )/.test(safeMessage);
  if (isMissingModule) {
    return `<section class="ev-status is-error" role="alert">
    <div class="ev-missing"><span>⚠ Parte das fontes não está no tablet.</span>
      <details><summary>Como instalar ▾</summary>
        <div class="ev-missing-body">${escapeEvidenceHtml(safeMessage)}</div>
      </details>
    </div>
    ${copyText ? `<div><button type="button" class="ev-btn ghost small" data-ev-copy="${escapeEvidenceHtml(encodeURIComponent(copyText))}">Copiar detalhe</button></div>` : ''}
  </section>`;
  }
  return `<section class="ev-status${safeKind === 'error' ? ' is-error' : ''}${safeKind === 'empty' ? ' is-empty' : ''}" role="${safeKind === 'error' ? 'alert' : 'status'}">
    <div class="ev-status-title">${escapeEvidenceHtml(title || defaultTitle)}</div>
    ${safeMessage ? `<div class="ev-status-msg">${escapeEvidenceHtml(safeMessage)}</div>` : ''}
    ${detail ? `<pre class="ev-detail">${escapeEvidenceHtml(detail)}</pre>` : ''}
    ${copyText ? `<div><button type="button" class="ev-btn ghost small" data-ev-copy="${escapeEvidenceHtml(encodeURIComponent(copyText))}">Copiar detalhe</button></div>` : ''}
  </section>`;
}

/**
 * Rodapé discreto de fonte/licença.
 * items: [{ label, license }] ou strings prontas.
 */
export function renderSourceLicenseFooter(items) {
  ensureEvidenceUiStyles();
  const list = (Array.isArray(items) ? items : [items]).filter(Boolean);
  if (!list.length) return '';
  const parts = list.map((item) => {
    if (typeof item === 'string') return escapeEvidenceHtml(item);
    const label = String(item.label || item.source || '').trim();
    const license = String(item.license || item.licenca || '').trim();
    return escapeEvidenceHtml([label, license].filter(Boolean).join(' — '));
  }).filter(Boolean);
  if (!parts.length) return '';
  return `<footer class="ev-source">Fonte e licença: ${parts.join(' · ')}</footer>`;
}

/**
 * Pílula de referência clicável. A tela liga o clique (data-ev-ref
 * "livro:capítulo:versículo") no onNavigateVerse dela — sem popup.
 */
export function renderPassagePill(book, chapter, verse, label = '') {
  ensureEvidenceUiStyles();
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  const text = String(label || '').trim()
    || (b && c ? formatReference(b, c, v || null) : 'Passagem');
  return `<button type="button" class="ev-ref-pill" data-ev-ref="${b}:${c}:${v}">${escapeEvidenceHtml(text)}</button>`;
}

/** Liga as pílulas de referência de um container ao onNavigateVerse. */
export function bindPassagePills(root, onNavigateVerse) {
  if (!root || typeof onNavigateVerse !== 'function') return;
  root.querySelectorAll('[data-ev-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [book, chapter, verse] = String(btn.getAttribute('data-ev-ref') || '')
        .split(':').map(Number);
      if (book > 0 && chapter > 0) {
        onNavigateVerse({ book, chapter, verse: verse || 1 });
      }
    });
  });
}

/** Marcador honesto de fim de lista (rolagem infinita esgotada). */
/**
 * Preservação de rolagem em redesenhos (defeito relatado pelo Fabio
 * em 19/12/2026 no Mapa de Argumento: rolando para baixo, a tela
 * voltava ao topo várias vezes). Causa: redesenho assíncrono (texto
 * do versículo chegando, sentinela carregando mais) substituía o
 * innerHTML e o novo .ev-wrap nascia com scrollTop 0. Toda tela que
 * redesenha com innerHTML captura antes e restaura depois.
 */
// Quem rola de verdade: no Estúdio Visual é o #vs-body (rolagem única,
// lote A24a) e o .ev-wrap não tem rolagem própria; na Exegese é o
// próprio .ev-wrap. Capturar/restaurar no elemento que rola preserva
// a posição nos dois casos.
function evScrollElement(container) {
  const wrap = container.querySelector('.ev-wrap');
  if (wrap && wrap.scrollHeight > wrap.clientHeight + 1) return wrap;
  return container;
}

export function captureEvScroll(container) {
  if (!container || typeof container.querySelector !== 'function') return 0;
  return evScrollElement(container).scrollTop || 0;
}

export function restoreEvScroll(container, scrollTop) {
  if (!container || !scrollTop || typeof container.querySelector !== 'function') return;
  evScrollElement(container).scrollTop = scrollTop;
}

export function renderEndOfList(label = 'Fim da lista') {
  ensureEvidenceUiStyles();
  return `<div class="ev-end">${escapeEvidenceHtml(label)}</div>`;
}
