/**
 * Componentes de UI da Barra de Título (QAT), Ribbon (8 abas fixas + 3 contextuais),
 * Backstage (Arquivo), Mini Barra Flutuante, Menu de Contexto e Popovers.
 */

import { escapeHtml } from '../exegesis-study-export.js';
import { WORD_FONTS, WORD_FONT_SIZES, WORD_STYLES, SPECIAL_SYMBOLS } from './word-engine.js';
import { PAPER_SIZES, MARGIN_PRESETS, DOC_THEMES, WORD_TEMPLATES } from './word-io.js';

export const RIBBON_TABS = Object.freeze([
  { id: 'home', label: 'Página Inicial' },
  { id: 'insert', label: 'Inserir' },
  { id: 'design', label: 'Design' },
  { id: 'layout', label: 'Layout' },
  { id: 'references', label: 'Referências' },
  { id: 'review', label: 'Revisão' },
  { id: 'view', label: 'Exibir' }
]);

export const COLOR_PALETTE = Object.freeze([
  '#0f172a', '#334155', '#64748b', '#94a3b8', '#ffffff', '#dc2626', '#ea580c', '#d97706',
  '#ca8a04', '#16a34a', '#0d9488', '#0284c7', '#2563eb', '#4f46e5', '#7c3aed', '#db2777',
  '#fef08a', '#bbf7d0', '#bae6fd', '#ddd6fe', '#fecdd3', '#fed7aa', '#e2e8f0', '#f1f5f9'
]);

const ICO = {
  newDoc: '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M12 18v-6M9 15h6"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
  focus: '<svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
  paste: '<svg viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>',
  table: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  toc: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  comment: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>',
  bible: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'
};

export function renderTitleBarHtml({ doc, saveStatus, ribbonMode, leftPaneOpen }) {
  const statusLabel = saveStatus === 'saving' ? 'Salvando...' : saveStatus === 'dirty' ? 'Alterações pendentes' : 'Salvo';
  const statusCls = saveStatus === 'saving' ? 'is-saving' : saveStatus === 'dirty' ? 'is-dirty' : '';
  const ribbonLbl = ribbonMode === 'full' ? 'Ribbon: Completa' : ribbonMode === 'compact' ? 'Ribbon: Compacta' : 'Ribbon: Oculta';

  return `
    <div class="we-titlebar">
      <div class="we-qat-left">
        <button type="button" class="we-icon-btn${leftPaneOpen ? ' is-active' : ''}" data-we-act="toggle-left" title="Meus Estudos e Navegação">${ICO.list}</button>
        <button type="button" class="we-icon-btn" data-we-act="new-doc" title="Novo Documento">${ICO.newDoc}</button>
        <button type="button" class="we-icon-btn" data-we-act="open-import" title="Abrir / Importar (.docx, .html, .md, .txt)">${ICO.open}</button>
        <button type="button" class="we-icon-btn" data-we-act="save-now" title="Salvar agora (Ctrl+S)">${ICO.save}</button>
        <button type="button" class="we-icon-btn" data-we-act="undo" title="Desfazer (Ctrl+Z)">${ICO.undo}</button>
        <button type="button" class="we-icon-btn" data-we-act="redo" title="Refazer (Ctrl+Y)">${ICO.redo}</button>
        <button type="button" class="we-icon-btn" data-we-act="print" title="Imprimir / Exportar PDF (Ctrl+P)">${ICO.print}</button>
      </div>
      <div class="we-qat-center">
        <input type="text" class="we-doc-name-input" id="we-doc-title" value="${escapeHtml(doc.title)}" aria-label="Nome do documento" title="Clique para renomear o documento" />
        <span class="we-save-pill ${statusCls}" id="we-save-pill">${statusLabel}</span>
      </div>
      <div class="we-qat-right">
        <button type="button" class="we-icon-btn" data-we-act="cycle-ribbon" title="Alternar modo da Faixa de Opções">${ribbonLbl}</button>
        <button type="button" class="we-icon-btn" data-we-act="toggle-focus" title="Modo Foco / Tela Cheia">${ICO.focus}</button>
      </div>
    </div>
  `;
}

export function renderRibbonHtml({ activeTab, ribbonMode, state, doc, showPilcrow, showRuler, leftPaneOpen, rightPaneMode, viewMode }) {
  const cfg = doc.pageConfig || {};
  const ctxTabs = [];
  if (state.inTable) {
    ctxTabs.push({ id: 'table-design', label: 'Design da Tabela', ctx: true });
    ctxTabs.push({ id: 'table-layout', label: 'Layout da Tabela', ctx: true });
  }
  if (state.hasImage) {
    ctxTabs.push({ id: 'image-format', label: 'Formato de Imagem', ctx: true });
  }

  let bodyHtml = '';
  if (activeTab === 'home') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="paste-menu" title="Colar (Ctrl+V)">${ICO.paste}<span>Colar ▾</span></button>
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="cut" title="Recortar (Ctrl+X)">Recortar</button>
            <button type="button" class="we-rbtn" data-we-act="copy" title="Copiar (Ctrl+C)">Copiar</button>
            <button type="button" class="we-rbtn${state.painterActive ? ' is-active' : ''}" data-we-act="painter" title="Pincel de Formatação (clique duplo para fixar)">Pincel</button>
          </div>
        </div>
        <div class="we-rgroup-label">Área de Transf.</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <div class="we-rgroup-stack">
            <div class="we-rgroup-row">
              <select class="we-select" id="we-font-family" style="max-width:146px;" title="Família da Fonte">
                ${WORD_FONTS.map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.label)}</option>`).join('')}
              </select>
              <select class="we-select" id="we-font-size" style="width:58px;" title="Tamanho da Fonte">
                ${WORD_FONT_SIZES.map((sz) => `<option value="${sz}" ${state.fontSize === sz ? 'selected' : ''}>${sz}</option>`).join('')}
              </select>
              <button type="button" class="we-rbtn" data-we-act="font-inc" title="Aumentar fonte">A+</button>
              <button type="button" class="we-rbtn" data-we-act="font-dec" title="Diminuir fonte">A-</button>
              <button type="button" class="we-rbtn" data-we-act="case-menu" title="Alterar Maiúsculas/Minúsculas">Aa ▾</button>
              <button type="button" class="we-rbtn" data-we-act="clear-fmt" title="Limpar toda a formatação">Limpar</button>
            </div>
            <div class="we-rgroup-row">
              <button type="button" class="we-rbtn${state.bold ? ' is-active' : ''}" data-we-act="bold" title="Negrito (Ctrl+B)"><strong>N</strong></button>
              <button type="button" class="we-rbtn${state.italic ? ' is-active' : ''}" data-we-act="italic" title="Itálico (Ctrl+I)"><em>I</em></button>
              <button type="button" class="we-rbtn${state.underline ? ' is-active' : ''}" data-we-act="underline" title="Sublinhado (Ctrl+U)"><u>S</u></button>
              <button type="button" class="we-rbtn" data-we-act="underline-menu" title="Estilos de sublinhado">▾</button>
              <button type="button" class="we-rbtn${state.strike ? ' is-active' : ''}" data-we-act="strike" title="Tachado"><s>abc</s></button>
              <button type="button" class="we-rbtn${state.sub ? ' is-active' : ''}" data-we-act="sub" title="Subscrito">x<sub>2</sub></button>
              <button type="button" class="we-rbtn${state.sup ? ' is-active' : ''}" data-we-act="sup" title="Sobrescrito">x<sup>2</sup></button>
              <button type="button" class="we-rbtn" data-we-act="hilite-menu" title="Cor de Realce (Marca-texto)">Realce ▾</button>
              <button type="button" class="we-rbtn" data-we-act="color-menu" title="Cor da Fonte">Cor ▾</button>
            </div>
          </div>
        </div>
        <div class="we-rgroup-label">Fonte</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <div class="we-rgroup-stack">
            <div class="we-rgroup-row">
              <button type="button" class="we-rbtn${state.ul ? ' is-active' : ''}" data-we-act="ul" title="Marcadores">• Lista</button>
              <button type="button" class="we-rbtn${state.ol ? ' is-active' : ''}" data-we-act="ol" title="Numeração">1. Num.</button>
              <button type="button" class="we-rbtn" data-we-act="outdent" title="Diminuir recuo (Shift+Tab)">⇤</button>
              <button type="button" class="we-rbtn" data-we-act="indent" title="Aumentar recuo (Tab)">⇥</button>
              <button type="button" class="we-rbtn" data-we-act="sort-asc" title="Classificar A–Z">A–Z</button>
              <button type="button" class="we-rbtn${showPilcrow ? ' is-active' : ''}" data-we-act="toggle-pilcrow" title="Mostrar/ocultar marcas de parágrafo">¶</button>
            </div>
            <div class="we-rgroup-row">
              <button type="button" class="we-rbtn${state.alignLeft ? ' is-active' : ''}" data-we-act="align-left" title="Alinhar à esquerda (Ctrl+L)">Esq</button>
              <button type="button" class="we-rbtn${state.alignCenter ? ' is-active' : ''}" data-we-act="align-center" title="Centralizar (Ctrl+E)">Cen</button>
              <button type="button" class="we-rbtn${state.alignRight ? ' is-active' : ''}" data-we-act="align-right" title="Alinhar à direita (Ctrl+R)">Dir</button>
              <button type="button" class="we-rbtn${state.alignJustify ? ' is-active' : ''}" data-we-act="align-justify" title="Justificar (Ctrl+J)">Just</button>
              <select class="we-select" id="we-line-height" style="width:62px;" title="Espaçamento entre linhas">
                <option value="">Esp.</option>
                ${[1.0, 1.15, 1.5, 2.0, 2.5, 3.0].map((lh) => `<option value="${lh}">${lh}</option>`).join('')}
              </select>
              <button type="button" class="we-rbtn" data-we-act="para-shading" title="Sombreamento do parágrafo">Fundo</button>
              <button type="button" class="we-rbtn" data-we-act="para-border" title="Bordas do parágrafo">Borda</button>
            </div>
          </div>
        </div>
        <div class="we-rgroup-label">Parágrafo</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <div class="we-style-gallery">
            ${WORD_STYLES.slice(0, 8).map((st) => `
              <button type="button" class="we-style-tile${state.blockTag === st.tag && (st.id === 'normal' || st.tag !== 'p') ? ' is-active' : ''}" data-we-style="${st.id}" title="Aplicar estilo ${escapeHtml(st.label)}">
                <span class="we-style-preview" style="${st.previewStyle}">AaBb</span>
                <span class="we-style-name">${escapeHtml(st.label)}</span>
              </button>
            `).join('')}
          </div>
          <button type="button" class="we-rbtn" data-we-act="open-styles" title="Abrir painel completo de Estilos">Mais ▾</button>
        </div>
        <div class="we-rgroup-label">Estilos</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg${rightPaneMode === 'find' ? ' is-active' : ''}" data-we-act="open-find" title="Localizar e Substituir (Ctrl+F / Ctrl+H)">${ICO.search}<span>Localizar</span></button>
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="open-replace" title="Substituir (Ctrl+H)">Substituir</button>
            <button type="button" class="we-rbtn" data-we-act="select-all" title="Selecionar Tudo (Ctrl+A)">Selecionar</button>
          </div>
        </div>
        <div class="we-rgroup-label">Edição</div>
      </div>
    `;
  } else if (activeTab === 'insert') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="insert-bible" title="Inserir passagem da Bíblia, Comentário ou Dicionário">${ICO.bible}<span>Bíblia/Com.</span></button>
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="voice-dictation" title="Ditar texto por voz">Ditar Voz</button>
            <button type="button" class="we-rbtn" data-we-act="ocr-scan" title="Digitalizar texto de foto (OCR)">OCR Foto</button>
            <button type="button" class="we-rbtn" data-we-act="youtube-videos" title="Buscar vídeos de estudo no YouTube">Vídeos</button>
          </div>
        </div>
        <div class="we-rgroup-label">Exegese &amp; App</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="page-break" title="Inserir Quebra de Página">${ICO.newDoc}<span>Quebra Pág.</span></button>
          <button type="button" class="we-rbtn-lg" data-we-act="table-menu" title="Inserir Tabela">${ICO.table}<span>Tabela ▾</span></button>
          <button type="button" class="we-rbtn-lg" data-we-act="insert-image" title="Inserir Imagem (arquivo ou URL)">${ICO.image}<span>Imagem</span></button>
        </div>
        <div class="we-rgroup-label">Páginas, Tabelas &amp; Mídia</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="insert-link" title="Inserir Hiperlink (Ctrl+K)">${ICO.link}<span>Link</span></button>
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="insert-bookmark" title="Inserir Indicador (Bookmark)">Indicador</button>
            <button type="button" class="we-rbtn" data-we-act="insert-xref" title="Inserir Referência Cruzada para título">Ref. Cruzada</button>
          </div>
          <button type="button" class="we-rbtn-lg" data-we-act="new-comment" title="Inserir Comentário">${ICO.comment}<span>Comentário</span></button>
        </div>
        <div class="we-rgroup-label">Links &amp; Comentários</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="edit-header" title="Editar Cabeçalho da página">Cabeçalho</button>
            <button type="button" class="we-rbtn" data-we-act="edit-footer" title="Editar Rodapé da página">Rodapé</button>
            <button type="button" class="we-rbtn" data-we-act="toggle-pagenum" title="Alternar Número de Página">Nº Página</button>
          </div>
        </div>
        <div class="we-rgroup-label">Cabeçalho e Rodapé</div>
      </div>

      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <div class="we-rgroup-stack">
            <div class="we-rgroup-row">
              <button type="button" class="we-rbtn" data-we-act="insert-textbox" title="Inserir Caixa de Texto">Caixa Texto</button>
              <button type="button" class="we-rbtn" data-we-act="insert-hr" title="Linha Horizontal Divisória">Linha Horiz.</button>
            </div>
            <div class="we-rgroup-row">
              <button type="button" class="we-rbtn" data-we-act="toggle-dropcap" title="Capitular (Drop Cap) no parágrafo atual">Capitular</button>
              <button type="button" class="we-rbtn" data-we-act="insert-date" title="Inserir Data e Hora atuais">Data/Hora</button>
              <button type="button" class="we-rbtn" data-we-act="symbol-menu" title="Inserir Símbolos, Grego e Hebraico">Ω Símbolos</button>
            </div>
          </div>
        </div>
        <div class="we-rgroup-label">Texto &amp; Símbolos</div>
      </div>
    `;
  } else if (activeTab === 'design') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          ${DOC_THEMES.map((t) => `
            <button type="button" class="we-rbtn${cfg.docTheme === t.id ? ' is-active' : ''}" data-we-theme="${t.id}" title="Tema ${escapeHtml(t.label)}">${escapeHtml(t.label)}</button>
          `).join('')}
        </div>
        <div class="we-rgroup-label">Temas do Documento</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <select class="we-select" id="we-global-spacing" title="Espaçamento de parágrafo global">
            <option value="compact" ${cfg.paraSpacing === 'compact' ? 'selected' : ''}>Compacto</option>
            <option value="normal" ${cfg.paraSpacing === 'normal' ? 'selected' : ''}>Padrão</option>
            <option value="moderate" ${cfg.paraSpacing === 'moderate' ? 'selected' : ''}>Moderado</option>
            <option value="relaxed" ${cfg.paraSpacing === 'relaxed' ? 'selected' : ''}>Relaxado</option>
            <option value="double" ${cfg.paraSpacing === 'double' ? 'selected' : ''}>Duplo</option>
          </select>
        </div>
        <div class="we-rgroup-label">Espaçamento</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn${cfg.watermark ? ' is-active' : ''}" data-we-act="set-watermark" title="Definir ou remover Marca d'água">Marca d'água</button>
          <button type="button" class="we-rbtn" data-we-act="page-color-menu" title="Cor de fundo da página">Cor da Página</button>
          <button type="button" class="we-rbtn${cfg.pageBorder ? ' is-active' : ''}" data-we-act="toggle-page-border" title="Ativar/desativar borda de página">Borda da Página</button>
        </div>
        <div class="we-rgroup-label">Plano de Fundo</div>
      </div>
    `;
  } else if (activeTab === 'layout') {
    const m = cfg.margins || { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <select class="we-select" id="we-margin-preset" title="Margens da página">
            <option value="">Margens (${m.left}cm)</option>
            ${Object.values(MARGIN_PRESETS).map((p) => `<option value="${p.id}">${escapeHtml(p.label)}</option>`).join('')}
          </select>
          <button type="button" class="we-rbtn" data-we-act="custom-margins" title="Definir margens personalizadas em cm">Personalizar</button>
          <button type="button" class="we-rbtn${cfg.orientation === 'portrait' ? ' is-active' : ''}" data-we-act="orient-portrait" title="Orientação Retrato">Retrato</button>
          <button type="button" class="we-rbtn${cfg.orientation === 'landscape' ? ' is-active' : ''}" data-we-act="orient-landscape" title="Orientação Paisagem">Paisagem</button>
          <select class="we-select" id="we-paper-size" title="Tamanho do Papel">
            ${Object.values(PAPER_SIZES).map((p) => `<option value="${p.id}" ${cfg.paper === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
          <select class="we-select" id="we-columns" title="Colunas do texto">
            <option value="1" ${(cfg.columns || 1) === 1 ? 'selected' : ''}>1 Coluna</option>
            <option value="2" ${cfg.columns === 2 ? 'selected' : ''}>2 Colunas</option>
            <option value="3" ${cfg.columns === 3 ? 'selected' : ''}>3 Colunas</option>
          </select>
          <button type="button" class="we-rbtn" data-we-act="page-break" title="Quebra de Página">Quebra</button>
        </div>
        <div class="we-rgroup-label">Configurar Página</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <label style="font-size:11px;display:flex;align-items:center;gap:4px;">Recuo Esq (cm) <input type="number" step="0.2" min="0" max="8" class="we-num-input" id="we-para-indent-l" value="0" /></label>
          <label style="font-size:11px;display:flex;align-items:center;gap:4px;">Antes (px) <input type="number" step="2" min="0" max="48" class="we-num-input" id="we-para-sp-before" value="0" /></label>
          <label style="font-size:11px;display:flex;align-items:center;gap:4px;">Depois (px) <input type="number" step="2" min="0" max="48" class="we-num-input" id="we-para-sp-after" value="8" /></label>
        </div>
        <div class="we-rgroup-label">Parágrafo</div>
      </div>
    `;
  } else if (activeTab === 'references') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="insert-toc" title="Inserir ou atualizar Sumário automático clicável">${ICO.toc}<span>Sumário</span></button>
        </div>
        <div class="we-rgroup-label">Sumário</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="insert-footnote" title="Inserir Nota de Rodapé numerada">${ICO.newDoc}<span>Nota Rodapé</span></button>
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="insert-endnote" title="Inserir Nota de Fim">Inserir Nota de Fim</button>
            <button type="button" class="we-rbtn" data-we-act="next-footnote" title="Ir para próxima nota de rodapé">Próxima Nota</button>
          </div>
        </div>
        <div class="we-rgroup-label">Notas de Rodapé</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="insert-citation" title="Inserir bloco estruturado de Citação Bibliográfica">${ICO.bible}<span>Citação</span></button>
        </div>
        <div class="we-rgroup-label">Citações &amp; Bibliografia</div>
      </div>
    `;
  } else if (activeTab === 'review') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="word-count" title="Contagem detalhada de palavras, caracteres e parágrafos">${ICO.toc}<span>Contagem</span></button>
        </div>
        <div class="we-rgroup-label">Revisão de Texto</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg" data-we-act="new-comment" title="Inserir Comentário">${ICO.comment}<span>Comentário</span></button>
          <button type="button" class="we-rbtn${rightPaneMode === 'comments' ? ' is-active' : ''}" data-we-act="open-comments" title="Mostrar ou ocultar painel de Comentários">Painel (${(doc.comments || []).length})</button>
        </div>
        <div class="we-rgroup-label">Comentários</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn-lg${state.trackChanges ? ' is-active' : ''}" data-we-act="toggle-tc" title="Ativar/desativar Controle de Alterações">${ICO.save}<span>Alterações</span></button>
          <div class="we-rgroup-stack">
            <button type="button" class="we-rbtn" data-we-act="tc-accept-all" title="Aceitar todas as alterações registradas">Aceitar Todas</button>
            <button type="button" class="we-rbtn" data-we-act="tc-reject-all" title="Rejeitar todas as alterações registradas">Rejeitar Todas</button>
          </div>
        </div>
        <div class="we-rgroup-label">Controle de Alterações</div>
      </div>
    `;
  } else if (activeTab === 'view') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn${viewMode === 'reading' ? ' is-active' : ''}" data-we-view="reading">Modo de Leitura</button>
          <button type="button" class="we-rbtn${viewMode === 'print' ? ' is-active' : ''}" data-we-view="print">Layout de Impressão</button>
          <button type="button" class="we-rbtn${viewMode === 'web' ? ' is-active' : ''}" data-we-view="web">Layout da Web</button>
          <button type="button" class="we-rbtn" data-we-act="toggle-focus">Modo Foco</button>
        </div>
        <div class="we-rgroup-label">Modos de Exibição</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <label class="we-rbtn"><input type="checkbox" id="we-chk-ruler" ${showRuler ? 'checked' : ''} /> Régua</label>
          <label class="we-rbtn"><input type="checkbox" id="we-chk-nav" ${leftPaneOpen ? 'checked' : ''} /> Navegação</label>
          <label class="we-rbtn"><input type="checkbox" id="we-chk-pilcrow" ${showPilcrow ? 'checked' : ''} /> Marcas ¶</label>
        </div>
        <div class="we-rgroup-label">Mostrar</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn" data-we-zoom="100">100%</button>
          <button type="button" class="we-rbtn" data-we-zoom="fit">Largura da Página</button>
          <button type="button" class="we-rbtn" data-we-zoom="one">Uma Página</button>
        </div>
        <div class="we-rgroup-label">Zoom</div>
      </div>
    `;
  } else if (activeTab === 'table-design') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn" data-we-tbl="toggle-striped">Linhas Zebradas</button>
          <button type="button" class="we-rbtn" data-we-tbl="toggle-borders">Alternar Bordas</button>
          <button type="button" class="we-rbtn" data-we-act="cell-bg-menu">Cor da Célula ▾</button>
        </div>
        <div class="we-rgroup-label">Design da Tabela</div>
      </div>
    `;
  } else if (activeTab === 'table-layout') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn" data-we-tbl="add-row-above">+ Linha Acima</button>
          <button type="button" class="we-rbtn" data-we-tbl="add-row-below">+ Linha Abaixo</button>
          <button type="button" class="we-rbtn" data-we-tbl="del-row">Excluir Linha</button>
          <button type="button" class="we-rbtn" data-we-tbl="add-col-left">+ Col. Esq.</button>
          <button type="button" class="we-rbtn" data-we-tbl="add-col-right">+ Col. Dir.</button>
          <button type="button" class="we-rbtn" data-we-tbl="del-col">Excluir Col.</button>
        </div>
        <div class="we-rgroup-label">Linhas e Colunas</div>
      </div>
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn" data-we-tbl="merge-right">Mesclar →</button>
          <button type="button" class="we-rbtn" data-we-tbl="split-cell">Dividir</button>
          <button type="button" class="we-rbtn" data-we-tbl="cell-align:top-left">↖</button>
          <button type="button" class="we-rbtn" data-we-tbl="cell-align:mid-center">◎</button>
          <button type="button" class="we-rbtn" data-we-tbl="cell-align:bottom-right">↘</button>
          <button type="button" class="we-rbtn" data-we-tbl="del-table" style="color:#dc2626;">Excluir Tabela</button>
        </div>
        <div class="we-rgroup-label">Mesclar &amp; Alinhamento</div>
      </div>
    `;
  } else if (activeTab === 'image-format') {
    bodyHtml = `
      <div class="we-rgroup">
        <div class="we-rgroup-content">
          <button type="button" class="we-rbtn" data-we-img="width:35">35%</button>
          <button type="button" class="we-rbtn" data-we-img="width:55">55%</button>
          <button type="button" class="we-rbtn" data-we-img="width:75">75%</button>
          <button type="button" class="we-rbtn" data-we-img="width:100">100%</button>
          <button type="button" class="we-rbtn" data-we-img="wrap:block">Em Linha</button>
          <button type="button" class="we-rbtn" data-we-img="wrap:left">À Esquerda</button>
          <button type="button" class="we-rbtn" data-we-img="wrap:right">À Direita</button>
          <button type="button" class="we-rbtn" data-we-img="border">Borda/Sombra</button>
          <button type="button" class="we-rbtn" data-we-img="caption">Legenda</button>
          <button type="button" class="we-rbtn" data-we-img="delete" style="color:#dc2626;">Excluir</button>
        </div>
        <div class="we-rgroup-label">Formato de Imagem</div>
      </div>
    `;
  }

  return `
    <div class="we-ribbon-wrap ${ribbonMode === 'compact' ? 'is-compact' : ribbonMode === 'hidden' ? 'is-hidden' : ''}">
      <div class="we-ribbon-tabs" role="tablist">
        <button type="button" class="we-rtab we-rtab--file" data-we-act="open-backstage">Arquivo</button>
        ${RIBBON_TABS.map((t) => `
          <button type="button" class="we-rtab${activeTab === t.id ? ' is-active' : ''}" data-we-tab="${t.id}">${escapeHtml(t.label)}</button>
        `).join('')}
        ${ctxTabs.map((t) => `
          <button type="button" class="we-rtab we-rtab--ctx${activeTab === t.id ? ' is-active' : ''}" data-we-tab="${t.id}">${escapeHtml(t.label)}</button>
        `).join('')}
      </div>
      <div class="we-ribbon-body">${bodyHtml}</div>
    </div>
  `;
}

export function renderBackstageHtml({ doc, tab = 'new', stats }) {
  const createdStr = new Date(doc.createdAt || Date.now()).toLocaleString('pt-BR');
  const updatedStr = new Date(doc.updatedAt || Date.now()).toLocaleString('pt-BR');

  let content = '';
  if (tab === 'new') {
    content = `
      <h3 style="margin:0;">Novo Documento</h3>
      <p style="margin:0;font-size:13px;color:var(--we-muted);">Escolha um modelo estruturado ou comece em branco.</p>
      <div class="we-bs-grid">
        ${WORD_TEMPLATES.map((t) => `
          <button type="button" class="we-bs-card" data-bs-tpl="${t.id}">
            <strong style="font-size:13.5px;">${escapeHtml(t.label)}</strong>
            <span style="font-size:12px;color:var(--we-muted);">${escapeHtml(t.desc)}</span>
          </button>
        `).join('')}
      </div>
    `;
  } else if (tab === 'import') {
    content = `
      <h3 style="margin:0;">Abrir / Importar Documento</h3>
      <p style="margin:0;font-size:13px;color:var(--we-muted);">Importe arquivos <strong>.docx</strong>, <strong>.html</strong>, <strong>.md</strong> ou <strong>.txt</strong> diretamente para o editor.</p>
      <div>
        <button type="button" class="we-btn-primary" data-bs-act="pick-import">Selecionar Arquivo...</button>
      </div>
    `;
  } else if (tab === 'export') {
    content = `
      <h3 style="margin:0;">Exportar e Imprimir</h3>
      <div class="we-bs-grid">
        <button type="button" class="we-bs-card" data-bs-act="exp-pdf"><strong>PDF / Imprimir</strong><span style="font-size:12px;color:var(--we-muted);">Respeita margens, orientação e cabeçalho</span></button>
        <button type="button" class="we-bs-card" data-bs-act="exp-doc"><strong>Microsoft Word (.doc)</strong><span style="font-size:12px;color:var(--we-muted);">Compatível com Word, LibreOffice e Docs</span></button>
        <button type="button" class="we-bs-card" data-bs-act="exp-html"><strong>Página HTML (.html)</strong><span style="font-size:12px;color:var(--we-muted);">Documento autônomo estilizado</span></button>
        <button type="button" class="we-bs-card" data-bs-act="exp-md"><strong>Markdown (.md)</strong><span style="font-size:12px;color:var(--we-muted);">Texto estruturado portável</span></button>
        <button type="button" class="we-bs-card" data-bs-act="exp-txt"><strong>Texto Simples (.txt)</strong><span style="font-size:12px;color:var(--we-muted);">Apenas conteúdo sem formatação</span></button>
      </div>
    `;
  } else if (tab === 'versions') {
    const versions = doc.versions || [];
    content = `
      <h3 style="margin:0;">Histórico de Versões (${versions.length})</h3>
      <div style="display:flex;gap:8px;">
        <button type="button" class="we-btn-primary" data-bs-act="snapshot-now">Salvar ponto de restauração agora</button>
      </div>
      ${versions.length ? versions.map((v) => `
        <div class="we-card-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <strong>${escapeHtml(v.reason || 'Versão')}</strong>
              <div style="font-size:11.5px;color:var(--we-muted);">${new Date(v.at).toLocaleString('pt-BR')}</div>
            </div>
            <button type="button" class="we-btn-ghost" data-bs-restore="${escapeHtml(v.id)}">Restaurar</button>
          </div>
        </div>
      `).join('') : '<p style="font-size:13px;color:var(--we-muted);">Nenhuma versão anterior gravada ainda.</p>'}
    `;
  } else {
    content = `
      <h3 style="margin:0;">Informações do Documento</h3>
      <label style="font-size:12px;font-weight:700;">Título<input type="text" class="we-field" id="we-meta-title" value="${escapeHtml(doc.title)}" /></label>
      <label style="font-size:12px;font-weight:700;">Autor<input type="text" class="we-field" id="we-meta-author" value="${escapeHtml(doc.author || '')}" placeholder="Seu nome" /></label>
      <label style="font-size:12px;font-weight:700;">Etiquetas (separadas por vírgula)<input type="text" class="we-field" id="we-meta-tags" value="${escapeHtml((doc.tags || []).join(', '))}" placeholder="exegese, romanos, graça" /></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="we-btn-primary" data-bs-act="save-meta">Salvar Metadados</button>
        <button type="button" class="we-btn-ghost" data-bs-act="dup-doc">Duplicar Documento</button>
        <button type="button" class="we-btn-ghost" data-bs-act="del-doc" style="color:#dc2626;">Excluir Documento</button>
      </div>
      <div style="font-size:12px;color:var(--we-muted);margin-top:8px;line-height:1.6;">
        <div><strong>Criado em:</strong> ${createdStr}</div>
        <div><strong>Última modificação:</strong> ${updatedStr}</div>
        <div><strong>Estatísticas:</strong> ${stats.pages} página(s) • ${stats.words} palavras • ${stats.charsWithSpaces} caracteres</div>
      </div>
    `;
  }

  return `
    <div class="we-backstage-overlay" id="we-backstage-overlay">
      <div class="we-backstage">
        <nav class="we-bs-nav">
          <button type="button" class="we-bs-nav-btn" data-bs-act="close">&larr; Voltar ao Documento</button>
          <button type="button" class="we-bs-nav-btn${tab === 'new' ? ' is-active' : ''}" data-bs-tab="new">Novo</button>
          <button type="button" class="we-bs-nav-btn${tab === 'import' ? ' is-active' : ''}" data-bs-tab="import">Abrir / Importar</button>
          <button type="button" class="we-bs-nav-btn${tab === 'info' ? ' is-active' : ''}" data-bs-tab="info">Informações</button>
          <button type="button" class="we-bs-nav-btn${tab === 'versions' ? ' is-active' : ''}" data-bs-tab="versions">Histórico de Versões</button>
          <button type="button" class="we-bs-nav-btn${tab === 'export' ? ' is-active' : ''}" data-bs-tab="export">Exportar / Imprimir</button>
        </nav>
        <div class="we-bs-content">${content}</div>
      </div>
    </div>
  `;
}

export function renderMiniBarHtml() {
  return `
    <div class="we-mini-bar" id="we-mini-bar">
      <button type="button" class="we-rbtn" data-we-act="bold" title="Negrito"><strong>N</strong></button>
      <button type="button" class="we-rbtn" data-we-act="italic" title="Itálico"><em>I</em></button>
      <button type="button" class="we-rbtn" data-we-act="underline" title="Sublinhado"><u>S</u></button>
      <button type="button" class="we-rbtn" data-we-act="font-inc" title="Aumentar">A+</button>
      <button type="button" class="we-rbtn" data-we-act="font-dec" title="Diminuir">A-</button>
      <button type="button" class="we-rbtn" data-we-act="hilite-menu" title="Realce">Realce</button>
      <button type="button" class="we-rbtn" data-we-act="color-menu" title="Cor">Cor</button>
      <button type="button" class="we-rbtn" data-we-act="ul" title="Lista">•</button>
      <button type="button" class="we-rbtn" data-we-act="insert-link" title="Link">Link</button>
      <button type="button" class="we-rbtn" data-we-act="new-comment" title="Novo Comentário">Com.</button>
    </div>
  `;
}

export function renderColorPopoverHtml(mode = 'color') {
  return `
    <div style="font-size:11.5px;font-weight:700;margin-bottom:4px;">${mode === 'hilite' ? 'Cor de Realce' : mode === 'page' ? 'Cor da Página' : mode === 'cell' ? 'Cor da Célula' : 'Cor da Fonte'}</div>
    <div class="we-color-grid">
      ${COLOR_PALETTE.map((c) => `<button type="button" class="we-swatch" style="background:${c};" data-we-pick-color="${c}" data-color-mode="${mode}" title="${c}"></button>`).join('')}
    </div>
    <div style="display:flex;align-items:center;gap:6px;margin-top:6px;">
      <input type="color" id="we-custom-color" value="#2563eb" style="width:30px;height:26px;border:0;padding:0;" />
      <button type="button" class="we-btn-ghost" data-we-pick-color="custom" data-color-mode="${mode}">Aplicar</button>
      <button type="button" class="we-btn-ghost" data-we-pick-color="" data-color-mode="${mode}">Sem cor</button>
    </div>
  `;
}

export function renderTableGridPopoverHtml() {
  let cells = '';
  for (let r = 1; r <= 6; r++) {
    for (let c = 1; c <= 8; c++) {
      cells += `<button type="button" class="we-tbl-cell" data-tbl-r="${r}" data-tbl-c="${c}" title="${r} × ${c}"></button>`;
    }
  }
  return `
    <div style="font-size:11.5px;font-weight:700;" id="we-tbl-grid-lbl">Inserir Tabela (passe ou toque)</div>
    <div class="we-tbl-grid">${cells}</div>
    <button type="button" class="we-btn-ghost" style="width:100%;" data-we-act="insert-table-prompt">Inserir Tabela Personalizada...</button>
  `;
}

export function renderSymbolsPopoverHtml() {
  return `
    <div style="font-size:11.5px;font-weight:700;margin-bottom:6px;">Símbolos, Grego &amp; Hebraico</div>
    <div class="we-sym-grid">
      ${SPECIAL_SYMBOLS.map((s) => `<button type="button" class="we-sym-btn" data-we-sym="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}
    </div>
  `;
}
