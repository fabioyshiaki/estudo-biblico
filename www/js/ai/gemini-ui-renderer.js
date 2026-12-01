import { escapeHtml } from '../ui/visual-studio-renderers.js';
import { parseFlexibleReference } from './gemini-tools-exegesis.js';

// Detecta referências bíblicas em português no texto gerado pela IA para torná-las clicáveis
const INLINE_BREF_REGEX = /\b((?:[123]\s*)?(?:G[êe]nesis|[ÊE]xodo|Lev[íi]tico|N[úu]meros|Deuteron[ôo]mio|Josu[ée]|Ju[íi]zes|Rute|Samuel|Reis|Cr[ôo]nicas|Esdras|Neemias|Ester|J[óo]|Salmos?|Prov[ée]rbios|Eclesiastes|Cantares|C[âa]nticos|Isa[íi]as|Jeremias|Lamenta[çc][õo]es|Ezequiel|Daniel|Os[ée]ias|Joel|Am[óo]s|Obadias|Jonas|Miqueias|Naum|Habacuque|Sofonias|Ageu|Zacarias|Malaquias|Mateus|Marcos|Lucas|Jo[ãa]o|Atos|Romanos|Cor[íi]ntios|G[áa]latas|Ef[ée]sios|Filipenses|Colossenses|Tessalonicenses|Tim[óo]teo|Tito|Filemom|Hebreus|Tiago|Pedro|Judas|Apocalipse|Gn|[ÊE]x|Lv|Nm|Dt|Js|Jz|Rt|Sm|Rs|Cr|Ed|Ne|Et|Sl|Pv|Ec|Ct|Is|Jr|Lm|Ez|Dn|Os|Jl|Am|Ob|Jn|Mq|Na|Hc|Sf|Ag|Zc|Ml|Mt|Mc|Lc|Jo|At|Rm|Co|Gl|Ef|Fp|Cl|Ts|Tm|Tt|Fm|Hb|Tg|Pe|Jd|Ap)\.?\s+\d{1,3}:\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)\b/g;

export function ensureGeminiUiStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('gemini-ai-renderer-styles')) return;

  const style = document.createElement('style');
  style.id = 'gemini-ai-renderer-styles';
  style.textContent = `
    .ai-md { font-size: 13.8px; line-height: 1.56; color: var(--text-main, #1f242b); word-break: break-word; }
    .ai-md p { margin: 0 0 8px; }
    .ai-md p:last-child { margin-bottom: 0; }
    .ai-md h2, .ai-md h3, .ai-md h4 { margin: 11px 0 6px; line-height: 1.28; color: var(--accent, #2561a0); }
    .ai-md h2 { font-size: 15.8px; border-bottom: 1px solid var(--border, rgba(0,0,0,0.1)); padding-bottom: 3px; }
    .ai-md h3 { font-size: 14.5px; }
    .ai-md h4 { font-size: 13.8px; }
    .ai-md ul, .ai-md ol { margin: 4px 0 9px; padding-left: 20px; }
    .ai-md li { margin: 3px 0; }
    .ai-md blockquote {
      margin: 6px 0 9px;
      padding: 7px 11px;
      border-left: 3.5px solid var(--accent, #2561a0);
      background: var(--bg-app, #f7f5f0);
      border-radius: 0 8px 8px 0;
      font-style: italic;
    }
    .ai-md code {
      padding: 1px 5px;
      border-radius: 5px;
      background: rgba(128, 128, 128, 0.14);
      font-size: 12.2px;
    }
    .ai-md a { color: var(--accent, #2561a0); text-decoration: underline; }
    .ai-ref-chip {
      display: inline-flex;
      align-items: center;
      padding: 0 5px;
      margin: 0 1px;
      border-radius: 5px;
      border: 1px solid rgba(37, 97, 160, 0.34);
      background: rgba(37, 97, 160, 0.09);
      color: var(--accent, #2561a0);
      font-size: 0.92em;
      font-weight: 800;
      cursor: pointer;
      vertical-align: baseline;
      line-height: 1.35;
    }
    .ai-widget {
      margin-top: 9px;
      padding: 11px;
      border-radius: 12px;
      border: 1.5px solid var(--border, rgba(0, 0, 0, 0.13));
      background: var(--bg-surface, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ai-widget-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ai-widget-title { font-size: 14px; font-weight: 900; color: var(--accent, #2561a0); }
    .ai-widget-badge {
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10.2px;
      font-weight: 800;
      text-transform: uppercase;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-muted, #626d7a);
      border: 1px solid var(--border, rgba(0,0,0,0.1));
    }
    .ai-tbl-wrap { width: 100%; overflow-x: auto; border-radius: 8px; border: 1px solid var(--border, rgba(0,0,0,0.1)); }
    .ai-tbl { width: 100%; border-collapse: collapse; font-size: 12.2px; min-width: 340px; }
    .ai-tbl th, .ai-tbl td { padding: 6px 8px; border: 1px solid var(--border, rgba(0,0,0,0.08)); text-align: left; vertical-align: top; }
    .ai-tbl th { background: var(--bg-app, #f7f5f0); font-weight: 800; }
    .ai-chiasm-list { display: flex; flex-direction: column; gap: 5px; }
    .ai-chiasm-row {
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(0,0,0,0.09));
      border-left-width: 4px;
      background: var(--bg-app, #f7f5f0);
      font-size: 12.6px;
      line-height: 1.4;
    }
    .ai-chiasm-center {
      padding: 8px 10px;
      border-radius: 9px;
      background: rgba(37, 97, 160, 0.12);
      border: 1px solid rgba(37, 97, 160, 0.35);
      font-size: 12.5px;
      font-weight: 700;
    }
    .ai-dossier-sec {
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0,0,0,0.09));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .ai-graph-stage {
      width: 100%;
      overflow-x: auto;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0,0,0,0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 6px;
    }
    [data-theme="dark"] .ai-graph-stage { background: #10151c; }
    .ai-med-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; }
    .ai-med-card {
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0,0,0,0.1));
      border-left: 4px solid #d97706;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 12.3px;
    }
  `;
  document.head.appendChild(style);
}

function formatInlineMarkdown(rawLine) {
  let html = escapeHtml(rawLine);

  // Links externos [texto](https://...)
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  // Código inline `...`
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Negrito **...**
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Itálico *...*
  html = html.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  // Referências bíblicas clicáveis (fora de tags HTML já criadas)
  const parts = html.split(/(<[^>]+>)/g);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith('<')) continue;
    parts[i] = parts[i].replace(INLINE_BREF_REGEX, (match) => {
      const parsed = parseFlexibleReference(match);
      if (!parsed) return match;
      return `<button type="button" class="ai-ref-chip" data-ai-jump="${parsed.book}:${parsed.chapter}:${parsed.verse}">${match}</button>`;
    });
  }
  return parts.join('');
}

export function renderGeminiMarkdown(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';

  const lines = text.split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;
  let tableRows = [];

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  const flushTable = () => {
    if (!tableRows.length) return;
    const rows = tableRows.filter((r) => !/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(r.trim()));
    if (rows.length >= 1) {
      const splitCells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = splitCells(rows[0]);
      const body = rows.slice(1).map(splitCells);
      out.push(`
        <div class="ai-tbl-wrap">
          <table class="ai-tbl">
            <thead><tr>${head.map((c) => `<th>${formatInlineMarkdown(c)}</th>`).join('')}</tr></thead>
            <tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${formatInlineMarkdown(c)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>
      `);
    }
    tableRows = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line.includes('|') && /^\|?.+\|.+\|?$/.test(line)) {
      closeLists();
      tableRows.push(line);
      continue;
    } else if (tableRows.length) {
      flushTable();
    }

    if (!line) {
      closeLists();
      continue;
    }

    if (/^---+$/.test(line)) {
      closeLists();
      out.push('<hr style="border:none;border-top:1px solid var(--border,rgba(0,0,0,0.12));margin:8px 0;" />');
      continue;
    }

    const hMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (hMatch) {
      closeLists();
      const lvl = Math.min(4, Math.max(2, hMatch[1].length));
      out.push(`<h${lvl}>${formatInlineMarkdown(hMatch[2])}</h${lvl}>`);
      continue;
    }

    if (line.startsWith('> ')) {
      closeLists();
      out.push(`<blockquote>${formatInlineMarkdown(line.slice(2))}</blockquote>`);
      continue;
    }

    const ulMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (ulMatch) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = /^\d+[.)]\s+(.+)$/.exec(line);
    if (olMatch) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol>'); inOl = true; }
      out.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    out.push(`<p>${formatInlineMarkdown(line)}</p>`);
  }

  flushTable();
  closeLists();

  return `<div class="ai-md">${out.join('')}</div>`;
}

// ==================== RENDERIZADORES DE UI GENERATIVA (6 TIPOS) ====================

const CHIASM_COLORS = ['#2563eb', '#0d9488', '#7c3aed', '#d97706', '#e11d48', '#059669'];

function renderTabelaWidget(dados) {
  const cols = Array.isArray(dados && dados.colunas) ? dados.colunas : [];
  const rows = Array.isArray(dados && dados.linhas) ? dados.linhas : [];
  if (!cols.length && !rows.length) return '<div style="font-size:12px;color:var(--text-muted);">Tabela vazia.</div>';
  return `
    <div class="ai-tbl-wrap">
      <table class="ai-tbl">
        ${cols.length ? `<thead><tr>${cols.map((c) => `<th>${formatInlineMarkdown(String(c))}</th>`).join('')}</tr></thead>` : ''}
        <tbody>
          ${rows.map((r) => `<tr>${(Array.isArray(r) ? r : [r]).map((cell) => `<td>${formatInlineMarkdown(String(cell ?? ''))}</td>`).join('')}</tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderQuiasmoWidget(dados) {
  const linhas = Array.isArray(dados && dados.linhas) ? dados.linhas : [];
  const centro = dados && dados.centro ? String(dados.centro) : '';
  return `
    ${centro ? `<div class="ai-chiasm-center">&#127919; Centro Teológico: ${formatInlineMarkdown(centro)}</div>` : ''}
    <div class="ai-chiasm-list">
      ${linhas.map((l) => {
        const lvl = Math.max(0, Math.min(6, Number(l.nivel) || 0));
        const color = CHIASM_COLORS[lvl % CHIASM_COLORS.length];
        const parsedRef = l.ref ? parseFlexibleReference(l.ref) : null;
        return `
          <div class="ai-chiasm-row" style="margin-left:${lvl * 16}px;border-left-color:${color};">
            <strong style="color:${color};">${escapeHtml(l.codigo || '•')}</strong>
            ${l.ref ? (parsedRef
              ? `<button type="button" class="ai-ref-chip" data-ai-jump="${parsedRef.book}:${parsedRef.chapter}:${parsedRef.verse}">${escapeHtml(l.ref)}</button>`
              : `<span style="font-weight:700;color:var(--text-muted);">(${escapeHtml(l.ref)})</span>`) : ''}
            <span>${formatInlineMarkdown(l.texto || '')}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderGrafoWidget(dados) {
  const nos = Array.isArray(dados && dados.nos) ? dados.nos.slice(0, 22) : [];
  const arestas = Array.isArray(dados && dados.arestas) ? dados.arestas.slice(0, 40) : [];
  if (!nos.length) return '<div style="font-size:12px;color:var(--text-muted);">Sem nós para desenhar o grafo.</div>';

  const groupColors = {
    central: '#2563eb',
    aliado: '#059669',
    opositor: '#e11d48',
    neutro: '#64748b'
  };

  const W = 540;
  const H = 360;
  const CX = W / 2;
  const CY = H / 2;
  const centralNode = nos.find((n) => n.grupo === 'central') || nos[0];
  const others = nos.filter((n) => n.id !== centralNode.id);

  const posMap = new Map();
  posMap.set(centralNode.id, { x: CX, y: CY, node: centralNode, r: 30 });
  others.forEach((n, i) => {
    const angle = (i / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2;
    const radiusX = others.length > 10 ? 205 : 175;
    const radiusY = others.length > 10 ? 138 : 122;
    posMap.set(n.id, {
      x: CX + Math.cos(angle) * radiusX,
      y: CY + Math.sin(angle) * radiusY,
      node: n,
      r: 22
    });
  });

  const edgesHtml = arestas.map((e) => {
    const p1 = posMap.get(e.de);
    const p2 = posMap.get(e.para);
    if (!p1 || !p2) return '';
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    return `
      <line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="var(--text-muted,#64748b)" stroke-opacity="0.45" stroke-width="1.6"></line>
      ${e.rotulo ? `<text x="${mx.toFixed(1)}" y="${(my - 3).toFixed(1)}" text-anchor="middle" font-size="8.8" fill="var(--text-muted,#64748b)">${escapeHtml(String(e.rotulo).slice(0, 18))}</text>` : ''}
    `;
  }).join('');

  const nodesHtml = Array.from(posMap.values()).map(({ x, y, node, r }) => {
    const fill = groupColors[node.grupo] || '#0d9488';
    return `
      <g>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}" stroke="var(--bg-surface,#fff)" stroke-width="2"></circle>
        <text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="middle" font-size="${r > 24 ? '10.5' : '9.2'}" font-weight="800" fill="#ffffff">${escapeHtml(String(node.rotulo || node.id).slice(0, 13))}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="ai-graph-stage">
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:540px;display:block;margin:0 auto;user-select:none;" role="img" aria-label="Grafo relacional">
        ${edgesHtml}
        ${nodesHtml}
      </svg>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--text-muted);">
      <span><strong style="color:#2563eb;">●</strong> Central</span>
      <span><strong style="color:#059669;">●</strong> Aliado</span>
      <span><strong style="color:#e11d48;">●</strong> Opositor</span>
      <span><strong style="color:#64748b;">●</strong> Neutro</span>
    </div>
  `;
}

function renderMapaCalorWidget(dados) {
  const cols = Array.isArray(dados && dados.colunas) ? dados.colunas : [];
  const linhas = Array.isArray(dados && dados.linhas) ? dados.linhas : [];
  let maxVal = 1;
  for (const l of linhas) {
    for (const v of (Array.isArray(l.valores) ? l.valores : [])) {
      const n = Number(v) || 0;
      if (n > maxVal) maxVal = n;
    }
  }
  return `
    <div class="ai-tbl-wrap">
      <table class="ai-tbl" style="text-align:center;">
        <thead>
          <tr>
            <th>Item</th>
            ${cols.map((c) => `<th style="text-align:center;">${escapeHtml(String(c))}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${linhas.map((l) => `
            <tr>
              <th style="text-align:left;">${escapeHtml(String(l.rotulo || ''))}</th>
              ${(Array.isArray(l.valores) ? l.valores : []).map((v) => {
                const n = Number(v) || 0;
                if (n <= 0) return '<td style="text-align:center;opacity:0.3;">0</td>';
                const ratio = n / maxVal;
                const alpha = (0.15 + ratio * 0.78).toFixed(2);
                return `<td style="text-align:center;background:rgba(37,97,160,${alpha});color:${ratio > 0.55 ? '#fff' : 'inherit'};font-weight:800;">${n}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderDossieWidget(dados) {
  const secoes = Array.isArray(dados && dados.secoes) ? dados.secoes : [];
  return `
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${secoes.map((sec) => {
        const refs = Array.isArray(sec.refs) ? sec.refs : [];
        return `
          <div class="ai-dossier-sec">
            <strong style="font-size:13.4px;color:var(--accent);">${escapeHtml(sec.titulo || 'Seção')}</strong>
            ${renderGeminiMarkdown(sec.conteudo || '')}
            ${refs.length ? `
              <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:3px;">
                ${refs.map((r) => {
                  const p = parseFlexibleReference(r);
                  return p
                    ? `<button type="button" class="ai-ref-chip" data-ai-jump="${p.book}:${p.chapter}:${p.verse}">&#128214; ${escapeHtml(r)}</button>`
                    : `<span class="ai-widget-badge">${escapeHtml(r)}</span>`;
                }).join('')}
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderMedidasWidget(dados) {
  const itens = Array.isArray(dados && dados.itens) ? dados.itens : [];
  return `
    <div class="ai-med-grid">
      ${itens.map((it) => `
        <div class="ai-med-card">
          <strong style="font-size:13.4px;color:#b45309;">${escapeHtml(it.original || '')}</strong>
          <div><strong>Equivalente moderno:</strong> ${formatInlineMarkdown(it.moderno || '')}</div>
          ${it.contexto ? `<div style="color:var(--text-muted);">${formatInlineMarkdown(it.contexto)}</div>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

export function renderVisualWidgetHtml(widget) {
  if (!widget || !widget.dados) return '';
  const tipo = String(widget.tipo || 'tabela');
  const badgeLabels = {
    tabela: 'Tabela',
    quiasmo: 'Quiasmo / Estrutura',
    grafo: 'Grafo Relacional',
    mapa_calor: 'Mapa de Calor',
    dossie: 'Dossiê',
    medidas: 'Medidas & Economia'
  };

  let inner = '';
  if (tipo === 'quiasmo') inner = renderQuiasmoWidget(widget.dados);
  else if (tipo === 'grafo') inner = renderGrafoWidget(widget.dados);
  else if (tipo === 'mapa_calor') inner = renderMapaCalorWidget(widget.dados);
  else if (tipo === 'dossie') inner = renderDossieWidget(widget.dados);
  else if (tipo === 'medidas') inner = renderMedidasWidget(widget.dados);
  else inner = renderTabelaWidget(widget.dados);

  return `
    <section class="ai-widget">
      <div class="ai-widget-head">
        <span class="ai-widget-title">${escapeHtml(widget.titulo || 'Visualização')}</span>
        <span class="ai-widget-badge">${escapeHtml(badgeLabels[tipo] || tipo)}</span>
      </div>
      ${inner}
    </section>
  `;
}
