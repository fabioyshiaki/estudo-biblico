/**
 * Réguas Interativas (Horizontal em cm com marcadores de recuo + Vertical),
 * Painel Esquerdo (Meus Estudos + Navegação: Títulos, Páginas, Resultados),
 * Painel Direito (Localizar e Substituir, Estilos, Comentários) e Barra de Status.
 */

import { escapeHtml } from '../exegesis-study-export.js';
import { WORD_STYLES } from './word-engine.js';

export function renderHorizontalRulerHtml({ sheetWidthPx, margins, indentFirstCm = 0, indentLeftCm = 0, indentRightCm = 0, tabStops = [] }) {
  const pxPerCm = 37.8;
  const totalCm = Math.max(10, Math.round(sheetWidthPx / pxPerCm));
  const leftMarginPx = Math.round((margins?.left ?? 2.5) * pxPerCm);
  const rightMarginPx = Math.round((margins?.right ?? 2.5) * pxPerCm);

  let ticks = '';
  for (let cm = 1; cm < totalCm; cm++) {
    const x = Math.round(cm * pxPerCm);
    ticks += `<span class="we-ruler-tick" style="left:${x}px;height:7px;"></span>`;
    ticks += `<span class="we-ruler-tick-num" style="left:${x}px;">${cm}</span>`;
    const half = Math.round((cm - 0.5) * pxPerCm);
    ticks += `<span class="we-ruler-tick" style="left:${half}px;height:4px;"></span>`;
  }

  const firstX = Math.max(0, Math.min(sheetWidthPx - 20, leftMarginPx + Math.round((indentLeftCm + indentFirstCm) * pxPerCm)));
  const hangX = Math.max(0, Math.min(sheetWidthPx - 20, leftMarginPx + Math.round(indentLeftCm * pxPerCm)));
  const rightX = Math.max(20, Math.min(sheetWidthPx, sheetWidthPx - rightMarginPx - Math.round(indentRightCm * pxPerCm)));

  return `
    <div class="we-ruler-h" id="we-ruler-h" style="width:${sheetWidthPx}px;" title="Clique na régua para adicionar parada de tabulação; arraste os triângulos para recuo">
      <div class="we-ruler-margin-l" style="width:${leftMarginPx}px;"></div>
      <div class="we-ruler-margin-r" style="width:${rightMarginPx}px;"></div>
      ${ticks}
      <div class="we-ruler-marker we-ruler-marker--first" data-ruler-drag="first" style="left:${firstX}px;" title="Recuo da Primeira Linha"></div>
      <div class="we-ruler-marker we-ruler-marker--hanging" data-ruler-drag="left" style="left:${hangX}px;" title="Recuo à Esquerda / Deslocado"></div>
      <div class="we-ruler-marker we-ruler-marker--right" data-ruler-drag="right" style="left:${rightX}px;" title="Recuo à Direita"></div>
      ${tabStops.map((cm, idx) => `<div class="we-ruler-tabstop" data-ruler-tab-del="${idx}" style="left:${Math.round(cm * pxPerCm)}px;" title="Parada de tabulação (${cm.toFixed(1)} cm) — clique para remover"></div>`).join('')}
    </div>
  `;
}

export function renderLeftPaneHtml({
  open,
  tab = 'studies',
  studies = [],
  activeStudyId = '',
  searchDocs = '',
  folders = [],
  folderFilter = 'all',
  headings = [],
  pageCount = 1,
  searchMatches = []
}) {
  let body = '';
  if (tab === 'studies') {
    const q = searchDocs.trim().toLowerCase();
    const byFolder = folderFilter === 'all' ? studies
      : folderFilter === 'none' ? studies.filter((s) => !s.folderId)
      : studies.filter((s) => s.folderId === folderFilter);
    const list = q ? byFolder.filter((s) => (s.title || '').toLowerCase().includes(q)) : byFolder;
    const countIn = (id) => studies.filter((s) => (s.folderId || '') === id).length;
    const activeFolder = folders.find((f) => f.id === folderFilter) || null;
    body = `
      <div style="display:flex;gap:6px;">
        <input type="text" class="we-field" id="we-doc-search" value="${escapeHtml(searchDocs)}" placeholder="Buscar estudo..." />
        <button type="button" class="we-btn-primary" data-we-act="new-doc" title="Novo Estudo">+ Novo</button>
      </div>
      <div style="display:flex;gap:6px;align-items:center;">
        <select class="we-field" id="we-folder-filter" aria-label="Filtrar por pasta" style="flex:1;">
          <option value="all"${folderFilter === 'all' ? ' selected' : ''}>Todas as pastas (${studies.length})</option>
          <option value="none"${folderFilter === 'none' ? ' selected' : ''}>Sem pasta (${countIn('')})</option>
          ${folders.map((f) => `<option value="${escapeHtml(f.id)}"${folderFilter === f.id ? ' selected' : ''}>${escapeHtml(f.name)} (${countIn(f.id)})</option>`).join('')}
        </select>
        <button type="button" class="we-btn-ghost" data-we-act="new-folder" title="Nova pasta">+ Pasta</button>
      </div>
      ${activeFolder ? `
      <div style="display:flex;gap:6px;align-items:center;font-size:12px;">
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Pasta: <strong>${escapeHtml(activeFolder.name)}</strong></span>
        <button type="button" class="we-btn-ghost" data-we-rename-folder="${escapeHtml(activeFolder.id)}">Renomear</button>
        <button type="button" class="we-btn-ghost" data-we-del-folder="${escapeHtml(activeFolder.id)}" style="color:#dc2626;">Excluir pasta</button>
      </div>` : ''}
      ${list.map((s) => `
        <div class="we-card-item we-study-card${s.id === activeStudyId ? ' is-active' : ''}">
          <button type="button" class="we-study-open" data-we-open-doc="${escapeHtml(s.id)}" title="Abrir estudo">
            <strong style="font-size:12.8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${s.pinned ? '★ ' : ''}${escapeHtml(s.title)}</strong>
            <span style="font-size:12px;color:var(--we-muted);">${new Date(s.updatedAt || Date.now()).toLocaleDateString('pt-BR')}</span>
          </button>
          <button type="button" class="we-study-rename" data-we-rename-doc="${escapeHtml(s.id)}" title="Renomear estudo" aria-label="Renomear estudo ${escapeHtml(s.title)}">&#9998;</button>
          <button type="button" class="we-study-del" data-we-del-doc="${escapeHtml(s.id)}" title="Excluir estudo" aria-label="Excluir estudo ${escapeHtml(s.title)}">&times;</button>
          <select class="we-field" data-we-move-doc="${escapeHtml(s.id)}" aria-label="Mover ${escapeHtml(s.title)} para a pasta" title="Mover para a pasta" style="flex:1 1 100%;width:100%;font-size:12px;margin-top:4px;">
            <option value=""${!s.folderId ? ' selected' : ''}>Sem pasta</option>
            ${folders.map((f) => `<option value="${escapeHtml(f.id)}"${s.folderId === f.id ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}
          </select>
        </div>
      `).join('') || '<div style="font-size:12px;color:var(--we-muted);padding:8px;">Nenhum estudo encontrado.</div>'}
    `;
  } else if (tab === 'headings') {
    body = headings.length ? headings.map((h) => `
      <button type="button" class="we-btn-ghost" data-we-jump-h="${escapeHtml(h.id)}" style="text-align:left;padding-left:${8 + (h.level - 1) * 14}px;font-size:12.2px;">
        ${escapeHtml(h.text)}
      </button>
    `).join('') : '<div style="font-size:12px;color:var(--we-muted);padding:8px;">Adicione Título 1, 2 ou 3 para navegar pela estrutura do documento.</div>';
  } else if (tab === 'pages') {
    const arr = Array.from({ length: Math.max(1, pageCount) }, (_, i) => i + 1);
    body = arr.map((p) => `
      <button type="button" class="we-card-item" data-we-jump-page="${p}" style="cursor:pointer;text-align:left;">
        <strong style="font-size:12.5px;">Página ${p}</strong>
        <span style="font-size:12px;color:var(--we-muted);">Clique para ir à seção ${p}</span>
      </button>
    `).join('');
  } else {
    body = searchMatches.length ? searchMatches.map((m, i) => `
      <button type="button" class="we-card-item" data-we-jump-match="${i}" style="cursor:pointer;text-align:left;">
        <span style="font-size:12px;">${escapeHtml(m.snippet)}</span>
      </button>
    `).join('') : '<div style="font-size:12px;color:var(--we-muted);padding:8px;">Use Localizar (Ctrl+F) para listar ocorrências aqui.</div>';
  }

  return `
    <aside class="we-left-pane${open ? '' : ' is-hidden'}" id="we-left-pane">
      <div class="we-pane-head">
        <span>Navegação &amp; Estudos</span>
        <button type="button" class="we-icon-btn" data-we-act="close-left" title="Fechar painel">&times;</button>
      </div>
      <div class="we-pane-tabs">
        <button type="button" class="we-pane-tab${tab === 'studies' ? ' is-active' : ''}" data-we-left-tab="studies">Estudos</button>
        <button type="button" class="we-pane-tab${tab === 'headings' ? ' is-active' : ''}" data-we-left-tab="headings">Títulos</button>
        <button type="button" class="we-pane-tab${tab === 'pages' ? ' is-active' : ''}" data-we-left-tab="pages">Páginas</button>
        <button type="button" class="we-pane-tab${tab === 'results' ? ' is-active' : ''}" data-we-left-tab="results">Busca</button>
      </div>
      <div class="we-pane-body">${body}</div>
    </aside>
  `;
}

export function renderRightPaneHtml({ mode = '', doc, findQuery = '', replaceQuery = '', findCase = false, findWhole = false, findCount = 0 }) {
  if (!mode) return `<aside class="we-right-pane is-hidden" id="we-right-pane"></aside>`;

  let title = 'Painel';
  let body = '';

  if (mode === 'find') {
    title = 'Localizar e Substituir';
    body = `
      <label style="font-size:12px;font-weight:700;">Localizar
        <input type="text" class="we-field" id="we-find-input" value="${escapeHtml(findQuery)}" placeholder="Termo..." />
      </label>
      <label style="font-size:12px;font-weight:700;">Substituir por
        <input type="text" class="we-field" id="we-replace-input" value="${escapeHtml(replaceQuery)}" placeholder="Novo texto..." />
      </label>
      <div style="display:flex;gap:10px;font-size:12px;">
        <label><input type="checkbox" id="we-find-case" ${findCase ? 'checked' : ''} /> Maiúsculas</label>
        <label><input type="checkbox" id="we-find-whole" ${findWhole ? 'checked' : ''} /> Palavra inteira</label>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button type="button" class="we-btn-primary" data-we-act="do-find">Localizar</button>
        <button type="button" class="we-btn-ghost" data-we-act="do-replace-one">Substituir</button>
        <button type="button" class="we-btn-ghost" data-we-act="do-replace-all">Substituir Tudo</button>
      </div>
      <div style="font-size:12px;color:var(--we-muted);">${findQuery ? (findCount === 1 ? '1 ocorrência encontrada.' : `${findCount} ocorrências encontradas.`) : 'Digite um termo e toque em Localizar.'}</div>
    `;
  } else if (mode === 'styles') {
    title = 'Galeria de Estilos';
    body = WORD_STYLES.map((st) => `
      <button type="button" class="we-card-item" data-we-style="${st.id}" style="cursor:pointer;text-align:left;">
        <span style="${st.previewStyle}">${escapeHtml(st.label)}</span>
      </button>
    `).join('');
  } else if (mode === 'comments') {
    title = `Comentários (${(doc.comments || []).length})`;
    const list = doc.comments || [];
    body = `
      <button type="button" class="we-btn-primary" data-we-act="new-comment">+ Novo Comentário</button>
      ${list.length ? list.map((c) => `
        <div class="we-card-item" style="${c.resolved ? 'opacity:0.6;' : ''}">
          ${c.quote ? `<div style="font-size:12px;font-style:italic;color:var(--we-muted);">“${escapeHtml(c.quote)}”</div>` : ''}
          <div style="font-size:12.5px;">${escapeHtml(c.text)}</div>
          ${(c.replies || []).map((r) => `<div style="font-size:12px;padding-left:8px;border-left:2px solid var(--we-accent);color:var(--we-muted);">↳ ${escapeHtml(r)}</div>`).join('')}
          <div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap;">
            <button type="button" class="we-btn-ghost" data-we-cm-reply="${escapeHtml(c.id)}">Responder</button>
            <button type="button" class="we-btn-ghost" data-we-cm-resolve="${escapeHtml(c.id)}">${c.resolved ? 'Reabrir' : 'Resolver'}</button>
            <button type="button" class="we-btn-ghost" data-we-cm-del="${escapeHtml(c.id)}" style="color:#dc2626;">Excluir</button>
          </div>
        </div>
      `).join('') : '<div style="font-size:12px;color:var(--we-muted);">Selecione um trecho e adicione um comentário.</div>'}
    `;
  }

  return `
    <aside class="we-right-pane" id="we-right-pane">
      <div class="we-pane-head">
        <span>${escapeHtml(title)}</span>
        <button type="button" class="we-icon-btn" data-we-act="close-right" title="Fechar painel">&times;</button>
      </div>
      <div class="we-pane-body">${body}</div>
    </aside>
  `;
}

export function renderStatusBarHtml({ stats, currentPage = 1, viewMode = 'print', zoom = 100 }) {
  return `
    <footer class="we-statusbar">
      <div class="we-status-left">
        <button type="button" class="we-status-btn" data-we-act="goto-page" title="Ir para página">Página ${currentPage} de ${stats.pages}</button>
        <button type="button" class="we-status-btn" data-we-act="word-count" title="Ver contagem detalhada">${stats.words.toLocaleString('pt-BR')} palavras</button>
        <span>Português (Brasil)</span>
      </div>
      <div class="we-status-right">
        <button type="button" class="we-status-btn" data-we-act="insert-lousa" title="Inserir uma prancha da Lousa Caneta neste estudo">Inserir da Lousa</button>
        <button type="button" class="we-status-btn" data-we-act="pulpit-mode" title="Apresentar este estudo em blocos grandes com roteiro e cronômetro">Modo púlpito</button>
        <button type="button" class="we-status-btn${viewMode === 'reading' ? ' is-active' : ''}" data-we-view="reading" title="Modo de Leitura">Leitura</button>
        <button type="button" class="we-status-btn${viewMode === 'print' ? ' is-active' : ''}" data-we-view="print" title="Layout de Impressão">Impressão</button>
        <button type="button" class="we-status-btn${viewMode === 'web' ? ' is-active' : ''}" data-we-view="web" title="Layout da Web">Web</button>
        <button type="button" class="we-status-btn" data-we-zoom="dec" title="Diminuir zoom">−</button>
        <input type="range" class="we-zoom-slider" id="we-zoom-slider" min="50" max="200" step="5" value="${zoom}" aria-label="Zoom" />
        <button type="button" class="we-status-btn" data-we-zoom="inc" title="Aumentar zoom">+</button>
        <button type="button" class="we-status-btn" data-we-zoom="100" title="Redefinir zoom para 100%">${zoom}%</button>
        <button type="button" class="we-status-btn" data-we-zoom="fit" title="Ajustar folha à largura">Ajustar</button>
      </div>
    </footer>
  `;
}
