/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * para o Estúdio Visual Bíblico.
 * - Caixa 1: seletor das ferramentas do Estúdio Visual (incl. Texto Original AT/NT).
 * - Caixa 2: painel dinâmico com os controles específicos da ferramenta escolhida
 *   na Caixa 1 (atualizável no lugar sem fechar o menu ao trocar subopções).
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { renderUiIcon } from './ui-icons.js';

export const VS_TOOLS = Object.freeze([
  { id: 'words', label: 'Palavras & Nuvem', hint: 'Frequência e nuvem' },
  { id: 'macula', label: 'Texto Original (AT/NT)', hint: 'Originais e sintaxe' },
  { id: 'translations', label: 'Traduções', hint: 'Versículo a versículo' },
  { id: 'atlas', label: 'Atlas', hint: 'Locais e distâncias' },
  { id: 'arcs', label: 'Referências', hint: 'Ranking e capítulos' },
  { id: 'compare', label: 'Comparar', hint: 'Vocabulário TF-IDF' },
  { id: 'xray', label: 'Literário', hint: 'Divisões e proporção' },
  { id: 'cooc', label: 'Conexões', hint: 'Rede semântica e Strong' },
  { id: 'numq', label: 'Números & Perguntas', hint: 'Numerais e retórica' },
  { id: 'harmony', label: 'Harmonia', hint: 'Sinótica dos Evangelhos' },
  { id: 'parables', label: 'Parábolas', hint: 'Mapa das parábolas' },
  { id: 'miracles', label: 'Milagres', hint: 'Catálogo AT e NT' },
  { id: 'prophecies', label: 'Profecias', hint: 'Catálogo e cumprimentos' },
  { id: 'feasts', label: 'Festas', hint: 'Calendário bíblico' },
  { id: 'converter', label: 'Medidas', hint: 'Pesos, moedas e horas' },
  { id: 'semantic', label: 'Tópicos de Nave', hint: 'Índice tópico: passagens por tema' },
  { id: 'sacrifices', label: 'Sacrifícios', hint: 'Tipos, ritos e calculadora' },
  { id: 'mandamentos', label: '613 Mandamentos', hint: 'Conceitos e texto da ARC' },
  { id: 'marmorto', label: 'Mar Morto', hint: 'Rolos, variantes e glosa ARC' },
  { id: 'consulta', label: 'Consulta e Alinhamentos', hint: 'JFA11 alinhada e ULT/UST de consulta' },
  { id: 'sankey', label: 'Sankey de Seções', hint: 'Perícopes em 20 traduções' },
  { id: 'epigrafia', label: 'Epigrafia Antiga', hint: 'Inscrições IIP e EDH' },
  { id: 'moedas-fotos', label: 'Moedas e Museus', hint: 'Moedas e objetos CC0' },
  { id: 'estradas', label: 'Estradas e Lugares Antigos', hint: 'Itiner-e e Pleiades' },
  { id: 'christian-pure', label: 'Christian Pure', hint: 'Conjuntos com rótulo de modelo' },
  { id: 'lexicos-ubs', label: 'Léxicos da Natureza (UBS)', hint: 'Fauna, flora e realia' },
  { id: 'grafo', label: 'Grafo de Conhecimento', hint: 'Ligações com evidência' },
  { id: 'concordancia-biblioteca', label: 'Concordância da Biblioteca', hint: 'Onde o versículo aparece' },
  { id: 'sentido-citacao', label: 'Sentido e Citação', hint: 'Sentido ou eco sem referência' },
  { id: 'busca-construcao', label: 'Busca por Construção', hint: 'Ação + objeto + voz + agente' },
  { id: 'estrutura-retorica', label: 'Estrutura Retórica', hint: 'Quiasmo, paralelismo e inclusio' },
  { id: 'mapa-argumento', label: 'Mapa de Argumento', hint: 'Progressão do livro e roteiro' },
  { id: 'rede-catena', label: 'Rede da Catena', hint: 'Patrística × versículo × século' },
  { id: 'rede-pessoas', label: 'Rede de Pessoas', hint: 'Pessoas, eventos e caminhos' },
  { id: 'genealogia-comentarios', label: 'Genealogia dos Comentários', hint: 'Reutilização e linhagens' },
  { id: 'agricultura-calendario', label: 'Agricultura e Calendário', hint: 'Roda do ano produtivo' },
  { id: 'demografia-estimada', label: 'Demografia Estimada', hint: 'Faixas por período' },
  { id: 'dinheiro-poder-compra', label: 'Dinheiro e Poder de Compra', hint: 'Compra da época, nunca em reais' },
  { id: 'casa-cotidiano', label: 'Casa e Cotidiano', hint: 'Plantas e objetos com foto real' },
  { id: 'templo-camadas', label: 'Templo em Camadas', hint: 'Mesma escala, Ezequiel separado' },
  { id: 'hapax-exclusivos', label: 'Hapax e Exclusivos', hint: 'Palavras que só aparecem aqui' },
  { id: 'ecos-lexicais', label: 'Ecos Lexicais', hint: 'Alusões por palavra rara' },
  { id: 'radar-divergencia', label: 'Radar de Divergência', hint: 'Onde as Bíblias mais diferem' },
  { id: 'comentarios-paralelos', label: 'Comentários Paralelos', hint: 'Lado a lado no versículo' },
  { id: 'todos-dicionarios', label: 'Todos os Dicionários', hint: 'Um termo em todos' },
  { id: 'mapa-estudos', label: 'Mapa dos Meus Estudos', hint: 'Onde você já estudou' },
  { id: 'planos-leitura', label: 'Planos de Leitura', hint: 'Planos flexíveis, sem cobrança' },
  { id: 'pessoas-lugares', label: 'Pessoas e Lugares', hint: 'Onde passaram ↔ quem passou' },
  { id: 'cronologia-paralela', label: 'Cronologia Paralela', hint: 'Reis × profetas × impérios' },
  { id: 'realia-capitulo', label: 'Realia do Capítulo', hint: 'Plantas, animais e objetos' },
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getVisualStudioToolMeta(tabId) {
  return VS_TOOLS.find((t) => t.id === tabId) || VS_TOOLS[0];
}

export function ensureVisualStudioTopbarStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('vs-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'vs-topbar-menu-styles';
  st.textContent = `
    #visual-studio-overlay .vs-header.hidden,
    #visual-studio-overlay .vs-hub-tabs.hidden {
      display: none !important;
    }
    .vs-top-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.36);
    }
    .vs-top-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(312px, calc(100vw - 20px));
      max-height: min(82dvh, 620px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 42px rgba(0, 0, 0, 0.36);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .vs-top-panel--controls {
      width: min(468px, calc(100vw - 16px));
    }
    .vs-top-panel-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 6px 0;
      -webkit-overflow-scrolling: touch;
    }
    .vs-top-panel--controls .vs-top-panel-scroll {
      padding: 10px 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-top-panel--controls .vs-card {
      margin: 0;
      border: 0;
      padding: 0;
      background: transparent;
      box-shadow: none;
    }
    .vs-top-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .vs-top-item {
      width: 100%;
      min-height: 41px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.8px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .vs-top-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .vs-top-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .vs-top-badge {
      font-size: 11.6px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      max-width: 145px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .vs-top-item.is-active .vs-top-badge {
      color: var(--accent, #274c77);
    }
    .vs-top-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .vs-top-foot-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
  `;
  document.head.appendChild(st);
}

export function closeVisualStudioDropdown(hostEl) {
  if (hostEl) hostEl.innerHTML = '';
}

function getBox1PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
  const leftPx = rect
    ? Math.max(8, Math.min(window.innerWidth - 320, Math.round(rect.left)))
    : 10;
  return `top:${topPx}px;left:${leftPx}px;`;
}

function getBox2PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
  const maxPanelW = Math.min(468, window.innerWidth - 16);
  if (rect && window.innerWidth > 540) {
    const leftPx = Math.max(8, Math.min(window.innerWidth - maxPanelW - 8, Math.round(rect.left)));
    return `top:${topPx}px;left:${leftPx}px;`;
  }
  return `top:${topPx}px;right:8px;`;
}

/**
 * Dropdown da Caixa 1: escolhe uma das ferramentas do Estúdio Visual.
 */
export function openVisualStudioToolsDropdown({
  hostEl,
  activeTab = 'words',
  onSelectTool = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureVisualStudioTopbarStyles();

  hostEl.innerHTML = `
    <div class="vs-top-backdrop" id="vs-top-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="vs-top-panel" style="${getBox1PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="vs-top-sec">Ferramentas do Estúdio Visual (${VS_TOOLS.length})</div>
      <div class="vs-top-panel-scroll" id="vs-top-tools-list">
        ${VS_TOOLS.map((t) => {
          const isAct = t.id === activeTab;
          return `
            <button type="button" class="vs-top-item${isAct ? ' is-active' : ''}" data-vs-pick-tool="${t.id}">
              <span>${escapeHtml(t.label)}</span>
              <span class="vs-top-badge">${escapeHtml(isAct ? 'Ativa ✓' : t.hint)}</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  hostEl.querySelector('#vs-top-bg')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-vs-pick-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-vs-pick-tool') || 'words';
      closeVisualStudioDropdown(hostEl);
      onClose();
      onSelectTool(next);
    });
  });

  window.requestAnimationFrame(() => {
    const act = hostEl.querySelector('.vs-top-item.is-active');
    if (act && typeof act.scrollIntoView === 'function') {
      act.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  });
}

/**
 * Dropdown da Caixa 2: exibe os controles dinâmicos da ferramenta ativa.
 */
export function openVisualStudioControlsDropdown({
  hostEl,
  toolLabel = 'Controles',
  controlsHtml = '',
  showRefresh = true,
  onBindControls = () => {},
  onRefresh = () => {},
  onOpenHelp = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureVisualStudioTopbarStyles();

  hostEl.innerHTML = `
    <div class="vs-top-backdrop" id="vs-top-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="vs-top-panel vs-top-panel--controls" style="${getBox2PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="vs-top-sec">Controles — ${escapeHtml(toolLabel)}</div>
      <div class="vs-top-panel-scroll" id="vs-top-controls-slot">${controlsHtml}</div>
      <div class="vs-top-foot">
        <div class="vs-top-foot-group">
          ${showRefresh ? `
            <button type="button" class="vs-chip-btn" id="vs-top-act-refresh" style="display:inline-flex;align-items:center;gap:5px;">
              ${renderUiIcon('refresh', { size: 14 })}
              <span>Atualizar</span>
            </button>
          ` : ''}
          <button type="button" class="vs-chip-btn" id="vs-top-act-help">Ajuda (?)</button>
        </div>
        <button type="button" class="vs-chip-btn is-active" id="vs-top-act-done">Fechar</button>
      </div>
    </div>
  `;

  hostEl.querySelector('#vs-top-bg')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
  });

  hostEl.querySelector('#vs-top-act-done')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
  });

  hostEl.querySelector('#vs-top-act-refresh')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
    onRefresh();
  });

  hostEl.querySelector('#vs-top-act-help')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
    onOpenHelp();
  });

  const slotEl = hostEl.querySelector('#vs-top-controls-slot');
  if (slotEl && typeof onBindControls === 'function') {
    onBindControls(slotEl);
  }
}

/**
 * Atualiza o conteúdo interno da Caixa 2 enquanto o dropdown continua aberto
 * (ex.: ao trocar Capítulo/Livro/Conjunto ou alternar submodo sem fechar o menu).
 */
export function updateVisualStudioControlsSlot(hostEl, controlsHtml, onBindControls = null) {
  if (!hostEl) return false;
  const slotEl = hostEl.querySelector('#vs-top-controls-slot');
  if (!slotEl) return false;
  const prevScroll = slotEl.scrollTop;
  slotEl.innerHTML = controlsHtml;
  slotEl.scrollTop = prevScroll;
  if (typeof onBindControls === 'function') {
    onBindControls(slotEl);
  }
  return true;
}

// FIM visual-studio-topbar.js
