/**
 * Seções do painel do Texto Original (lote A25a): interlinear, sintaxe,
 * participantes, discurso e seções de fontes, extraídas de
 * macula-verse-panel.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * A seção de Falantes ficou no painel (pausa vigente, sem mexer).
 * Entrada: host do painel. Saída: construtores de HTML das seções.
 */

import { formatReference } from '../core/canon.js';
import { SYNTAX_DEPTH_COLORS } from '../formats/macula-pt-labels.js';
import { computeGreekEditionDiffSegments } from '../formats/macula-service.js';
import { acaiDadosDoVersiculo, loadAcaiEntidades, loadAcaiVersiculos, ponto5Code, ponto5RefLabel } from '../formats/ponto5-bancos.js';
import { RENDER_PT_SOURCE_ID, getRenderizacoesDoStrong } from '../formats/renderizacoes-pt-service.js';
import { RETORICA_SOURCE_ID, formatRetoricaPercentual, loadRetoricaApocalipse, retoricaUnidadeDoVersiculo } from '../formats/retorica-apocalipse-service.js';
import { FONTES_NOVAS_SECTIONS, FONTES_NOVAS_SOURCES } from './fontes-novas-sections.js';
import { escapeHtml, extractFirstLnCode, isModuleSectionSource, isRawNumericIdentifier } from './macula-panel-config.js';
import { detectSyntaxTreeVerseSpan, pruneTreeToVerse, renderLowfatNodeHtml } from './macula-panel-tree.js';
import { acaiVersiculoHtml } from './visual-studio-ponto5.js';

export function createMaculaPanelSections(host) {
  function buildTokensRibbonHtml(tokens, { colorParticipants = false } = {}) {
    const protSet = new Set();
    const apodSet = new Set();
    if (host.bundle && Array.isArray(host.bundle.conditionals)) {
      for (const cond of host.bundle.conditionals) {
        for (const id of cond.protasisTokenIds || []) protSet.add(id);
        for (const id of cond.apodosisTokenIds || []) apodSet.add(id);
      }
    }

    const activePartObj = host.highlightedParticipantRef && host.bundle && Array.isArray(host.bundle.participants)
      ? host.bundle.participants.find((p) => p.refId === host.highlightedParticipantRef) || null
      : null;

    return `
      <div class="mac-orig-box${host.bundle && host.bundle.isRtl ? ' is-rtl' : ''}">
        ${tokens.map((t, idx) => {
          const isSel = !colorParticipants && idx === host.selectedTokenIdx;
          const pKeys = Array.isArray(t.participantKeys) ? t.participantKeys : [];
          const hasPart = colorParticipants && Boolean(t.participantColor);
          const isPartHl = Boolean(host.highlightedParticipantRef && pKeys.includes(host.highlightedParticipantRef));
          const isPartDim = Boolean(colorParticipants && host.highlightedParticipantRef && !isPartHl);

          const effCol = isPartHl && activePartObj ? activePartObj.color : t.participantColor;
          const effSoft = isPartHl && activePartObj ? activePartObj.softColor : t.participantSoft;
          const effBorder = isPartHl && activePartObj ? activePartObj.borderColor : t.participantBorder;
          const effBadge = isPartHl && activePartObj ? activePartObj.badgeTag : t.participantBadge;

          const styleVars = (hasPart || isPartHl) && effCol
            ? ` style="--p-col:${escapeHtml(effCol)};--p-soft:${escapeHtml(effSoft)};--p-border:${escapeHtml(effBorder)};"`
            : '';

          const cls = [
            'mac-tok-chip',
            t.isImplicit ? 'is-implicit' : '',
            isSel ? 'is-selected' : '',
            hasPart ? 'has-part-color' : '',
            isPartHl ? 'is-part-hl' : '',
            isPartDim ? 'is-part-dim' : '',
            protSet.has(t.id) ? 'is-protasis' : '',
            apodSet.has(t.id) ? 'is-apodosis' : ''
          ].filter(Boolean).join(' ');

          const gPrimary = t.glossDisplay || t.glossEn;
          const gSecondary = t.glossSecondary || '';
          const gTooltip = t.glossCombined || gPrimary;
          const chipTitle = t.isImplicit
            ? `Morfema implícito/assimilado (${t.lemma || t.surface})`
            : (gTooltip ? `${t.surface} — ${gTooltip}` : t.surface);

          return `
            <button type="button" class="${cls}"${styleVars} data-mac-tok-idx="${idx}" title="${escapeHtml(chipTitle)}">
              ${(hasPart || isPartHl) && effBadge ? `<span class="mac-tok-pbadge">${escapeHtml(effBadge)}</span>` : ''}
              <span class="mac-tok-surf">${escapeHtml(t.surface)}</span>
              ${gPrimary ? `<span class="mac-tok-gloss">${escapeHtml(gPrimary)}</span>` : ''}
              ${gSecondary ? `<span class="mac-tok-gloss mac-tok-gloss--orig">${escapeHtml(gSecondary)}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function buildInterlinearTabHtml(mode = 'palavra', { part = 'all' } = {}) {
    // part: 'all' (faixa + ficha + extras), 'card' (só a ficha da
    // palavra, coluna esquerda da mesa) ou 'extras' (só dica e
    // sinônimos/ocorrências, coluna da seção).
    const tokens = (host.bundle && host.bundle.tokens) || [];
    if (!tokens.length) {
      return '<div class="mac-card">Nenhum token encontrado para este versículo na edição selecionada.</div>';
    }
    const tok = tokens[host.selectedTokenIdx] || tokens[0];
    // Exemplo 2 v3 refeito (escolha do Fabio em 19/12/2026): só
    // faixa e ficha completa, sem os cartões de baixo. Campo vazio
    // não aparece, glosa/Strong não se repetem e Louw-Nida (com o
    // subdomínio) e referente são linhas da própria ficha. Sentido
    // neste contexto, relações e uso moram na aplicação Contexto
    // da Palavra; as saídas ficam atrás de Mais opções.
    const morphParts = String(tok.morphPt || '').split('•').map((x) => x.trim()).filter(Boolean);
    const classePt = tok.posPt || morphParts[0] || '';
    const tempoVozModo = [tok.stemOrTensePt, tok.voicePt, tok.moodPt].filter(Boolean).join(' · ')
      || morphParts.slice(1, 4).join(' · ');
    const casoGeneroNumero = (tempoVozModo ? morphParts.slice(4) : morphParts.slice(1)).join(' · ') || tok.gramCasePt || '';
    const glossVal = tok.glossDisplay || tok.glossPt || tok.glossEn || '';
    const strongVal = tok.strong || tok.strongExt || '';
    const domainVal = tok.domainPt
      || (tok.domainCode && !isRawNumericIdentifier(tok.domainCode) ? tok.domainCode : '');
    const firstLnEarly = extractFirstLnCode(tok.lnCode);
    const louwVal = tok.testament === 'NT'
      ? [domainVal, firstLnEarly && domainVal && !domainVal.includes(firstLnEarly) ? `→ ${firstLnEarly}` : firstLnEarly].filter(Boolean).join(' ')
      : domainVal;
    const kvItems = [
      { k: 'Lema', v: tok.lemma },
      { k: 'Glosa', v: glossVal },
      { k: 'Strong', v: strongVal },
      { k: 'Classe', v: classePt },
      { k: tok.testament === 'NT' ? 'Tempo / voz / modo' : 'Forma / modo', v: tempoVozModo },
      { k: 'Caso / gênero / número', v: casoGeneroNumero },
      ...(tok.translit ? [{ k: 'Transliteração', v: tok.translit }] : []),
      ...(louwVal ? [{ k: tok.testament === 'NT' ? 'Louw-Nida' : 'Domínio SDBH', v: louwVal }] : []),
      ...(tok.ketivQere ? [{ k: 'Ketiv / Qere (AT)', v: tok.ketivQere }] : [])
    ].filter((kv) => String(kv.v || '').trim() && String(kv.v).trim() !== '—');

    const resolvedRefsHtml = Array.isArray(tok.resolvedRefs) && tok.resolvedRefs.length
      ? `
        <div class="mac-kv" style="grid-column: 1 / -1;">
          <span class="mac-kv-k">Referente / Sujeito</span>
          <div class="mac-btn-row" style="margin-top:2px;">
            ${tok.resolvedRefs.map((r) => (
              r.isUnspecified || !r.refKey
                ? `<span class="mac-part-pill mac-part-pill--inline mac-part-pill--muted">${escapeHtml(r.displayName || 'Implícito / Não especificado')}</span>`
                : `
                  <button type="button" class="mac-part-pill mac-part-pill--inline"
                    style="--p-col:${escapeHtml(r.color)};--p-soft:${escapeHtml(r.softColor)};--p-border:${escapeHtml(r.borderColor)};"
                    data-mac-open-part="${escapeHtml(r.refKey)}"
                    title="Abrir em Participantes & Ações e destacar este participante">
                    <span class="mac-part-tag">${escapeHtml(r.badgeTag)}</span>
                    <span>${escapeHtml(r.displayName)}</span>
                    ${r.originRefPt && !r.sameVerse ? `<span class="mac-part-sub">(${escapeHtml(r.originRefPt)})</span>` : ''}
                  </button>
                `
            )).join('')}
          </div>
        </div>
      `
      : '';

    const firstLn = extractFirstLnCode(tok.lnCode);

    const synHtml = host.synonymState.lemma === tok.lemma && (host.synonymState.loading || host.synonymState.data)
      ? `
        <div class="mac-card" style="background:var(--bg-app);">
          <div class="mac-card-title">Sinônimos Gregos de ${escapeHtml(tok.lemma)}</div>
          ${host.synonymState.loading
            ? '<div style="color:var(--text-muted);">Consultando tabela de sinônimos...</div>'
            : (host.synonymState.data && host.synonymState.data.members && host.synonymState.data.members.length
                ? `<div class="mac-btn-row">${host.synonymState.data.members.map((m) => `
                    <button type="button" class="mac-btn" data-mac-occ-lemma="${escapeHtml(m.lemma)}">
                      <strong>${escapeHtml(m.lemma)}</strong>
                      <span style="color:var(--text-muted);font-weight:600;">${(m.glossDisplay || m.glossEn) ? `"${escapeHtml(m.glossDisplay || m.glossEn)}" • ` : ''}${m.ntCount}× NT</span>
                    </button>
                  `).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhum grupo de sinônimos cadastrado para este lema.</div>')}
        </div>
      `
      : '';

    const occFilterHtml = `
      <div class="mac-btn-row" role="group" aria-label="Filtrar ocorrências">
        ${tok.senseId ? `<button type="button" class="mac-btn mac-btn--sm${host.occState.kind === 'sense' ? ' mac-btn--primary' : ''}" data-mac-occ-filter="sense">Mesmo sentido</button>` : ''}
        ${tok.lnCode ? `<button type="button" class="mac-btn mac-btn--sm${host.occState.kind === 'ln' ? ' mac-btn--primary' : ''}" data-mac-occ-filter="ln">Louw-Nida ${escapeHtml(firstLn)}</button>` : ''}
        ${tok.strong ? `<button type="button" class="mac-btn mac-btn--sm${host.occState.kind === 'strong' ? ' mac-btn--primary' : ''}" data-mac-occ-filter="strong">Strong ${escapeHtml(tok.strong)}</button>` : ''}
      </div>`;
    const occHtml = host.occState.loading || Array.isArray(host.occState.items)
      ? `
        <div class="mac-card">
          <div class="mac-card-head">
            <span class="mac-card-title">Ocorrências: ${escapeHtml(host.occState.label)}</span>
            <button type="button" class="mac-btn" id="mac-close-occ">&times;</button>
          </div>
          ${occFilterHtml}
          ${host.occState.loading
            ? '<div style="color:var(--text-muted);">Buscando ocorrências no Texto Original...</div>'
            : (host.occState.items && host.occState.items.length
                ? `<div class="mac-occ-list">${host.occState.items.map((it) => {
                    const gTxt = it.glossCombined || it.glossDisplay || it.glossEn;
                    return `
                      <button type="button" class="mac-occ-item" data-mac-jump="${it.book}:${it.chapter}:${it.verse}">
                        <span><strong>${escapeHtml(it.refPt)}</strong> • ${escapeHtml(it.surface)}${gTxt ? ` ("${escapeHtml(gTxt)}")` : ''}</span>
                        <span style="color:var(--text-muted);font-size:11.5px;">${escapeHtml(it.morphPt || '')}</span>
                      </button>
                    `;
                  }).join('')}</div>`
                : '<div style="color:var(--text-muted);">Nenhuma outra ocorrência encontrada.</div>')}
        </div>
      `
      : '';

    const ribbonHtml = buildTokensRibbonHtml(tokens, { colorParticipants: false });
    const hintHtml = host.bundle.conditionals.length
      ? '<div style="font-size:11.5px;color:var(--text-muted);">Sublinhado azul = Prótase ("se...") • Sublinhado verde = Apódose ("então..."). Toque em qualquer palavra acima.</div>'
      : (tokens.some((t) => t.isImplicit)
        ? '<div style="font-size:11.5px;color:var(--text-muted);">Morfemas entre parênteses são implícitos/assimilados no texto hebraico.</div>'
        : '');
    const cardHtml = `
      <section class="mac-card mac-card--accent mac-word-card">
        <div class="mac-card-head">
          <div>
            <span class="mac-card-title" style="font-size:18px;">${escapeHtml(tok.surface)}</span>
            ${tok.isImplicit ? '<div style="font-size:11.6px;color:var(--text-muted);font-weight:700;">Morfema implícito (assimilado na preposição/vogal do texto hebraico)</div>' : ''}
            ${tok.binyanSummary ? `<div style="font-size:12px;color:var(--accent);font-weight:700;">${escapeHtml(tok.stemOrTensePt)}: ${escapeHtml(tok.binyanSummary)}</div>` : ''}
          </div>
          <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${host.selectedTokenIdx + 1} de ${tokens.length}</span>
        </div>

        <div class="mac-kv-grid">
          ${kvItems.map((kv) => `
            <div class="mac-kv">
              <span class="mac-kv-k">${escapeHtml(kv.k)}</span>
              <span class="mac-kv-v">${escapeHtml(kv.v)}</span>
            </div>
          `).join('')}
          ${resolvedRefsHtml}
        </div>

        <details class="mac-more-options">
          <summary>Mais opções</summary>
          <div class="mac-btn-row">
          ${tok.strong && typeof host.onLookupDictionary === 'function' ? `<button type="button" class="mac-btn mac-btn--primary" data-mac-dict="${escapeHtml(tok.strong)}" data-mac-dict-hint="strong">Dicionário</button>` : ''}
          ${firstLn && typeof host.onLookupDictionary === 'function' ? `<button type="button" class="mac-btn" data-mac-dict="${escapeHtml(firstLn)}" data-mac-dict-hint="louw">Louw-Nida (${escapeHtml(firstLn)})</button>` : ''}
          ${typeof host.onOpenResource === 'function' ? '<button type="button" class="mac-btn" data-mac-open-resource="contexto-palavra">Contexto da Palavra</button>' : ''}
          ${tok.testament === 'NT' && tok.lemma ? '<button type="button" class="mac-btn" id="mac-btn-synonyms">Sinônimos</button>' : ''}
          ${(tok.senseId || tok.lnCode || tok.strong) ? '<button type="button" class="mac-btn" id="mac-btn-occ">Buscar ocorrências</button>' : ''}
          ${tok.lemma && typeof host.onOpenConstructions === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-constructions">Construções</button>' : ''}
          ${(tok.strong || tok.lemma) && typeof host.onOpenWordBiography === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-word-biography">Biografia da palavra</button>' : ''}
          ${typeof host.onOpenResource === 'function' ? '<button type="button" class="mac-btn" data-mac-open-resource="renderizacoes">Renderizações PT</button><button type="button" class="mac-btn" data-mac-open-resource="fontes-originais">Fontes Originais</button>' : ''}
          </div>
        </details>
      </section>
    `;
    const extrasHtml = `${hintHtml}${synHtml}${occHtml}`;
    if (part === 'card') return cardHtml;
    if (part === 'extras') return extrasHtml;
    return `${ribbonHtml}${hintHtml}${cardHtml}${synHtml}${occHtml}`;
  }

  // Ficha da palavra selecionada (coluna esquerda da mesa, abaixo
  // do índice lateral) e faixa do versículo fixa no topo
  // (exemplo 2 do Interlinear, escolha do Fabio em 19/12/2026).
  function buildWordCardHtml(mode = 'palavra') {
    return buildInterlinearTabHtml(mode, { part: 'card' });
  }

  function buildStickyVerseHtml() {
    const tokens = (host.bundle && host.bundle.tokens) || [];
    if (!tokens.length) return '';
    return `<div class="mac-verse-sticky">${buildTokensRibbonHtml(tokens, { colorParticipants: false })}</div>`;
  }

  function buildSyntaxTabHtml() {
    if (!host.bundle || !host.bundle.syntaxTree || !host.bundle.syntaxTree.root) {
      return `
        <div class="mac-card">
          <div class="mac-card-title">Árvore Sintática não disponível neste versículo</div>
          <div style="color:var(--text-muted);">
            Em períodos contínuos multi-versículo (como 1Tm 1:5–7 ou Ef 1:3–14), é necessário atualizar o banco <code>macula_bible.db</code> com a versão mais recente do compilador de árvores sintáticas.
          </div>
        </div>
      `;
    }

    const spanInfo = detectSyntaxTreeVerseSpan(host.bundle.syntaxTree.root, host.b, host.c, host.v);
    const prunedRoot = spanInfo.isMultiVerse && host.syntaxVerseOnly
      ? (pruneTreeToVerse(host.bundle.syntaxTree.root, host.b, host.c, host.v) || host.bundle.syntaxTree.root)
      : host.bundle.syntaxTree.root;

    const depthMax = Math.max(1, Math.min(SYNTAX_DEPTH_COLORS.length, Number(host.bundle.syntaxTree.clauseDepth) || 4));
    const legendHtml = `
      <div class="mac-tree-legend">
        <span>Camadas:</span>
        ${SYNTAX_DEPTH_COLORS.slice(0, Math.max(4, depthMax)).map((col, idx) => `
          <span class="mac-tree-legend-item" style="--d-col:${escapeHtml(col.color)};--d-bg:${escapeHtml(col.bg)};">N${idx + 1}</span>
        `).join('')}
      </div>
    `;

    const spanBannerHtml = spanInfo.isMultiVerse
      ? `
        <div class="mac-tree-span-banner">
          <div>
            <strong>Período sintático contínuo: ${escapeHtml(spanInfo.label)}</strong>
            <div style="font-size:11.4px;color:var(--text-muted);">
              ${host.syntaxVerseOnly
                ? `Mostrando apenas os ramos com palavras do v. ${host.v}.`
                : `Palavras deste versículo (v. ${host.v}) em destaque; trechos de versículos vizinhos suavizados.`}
            </div>
          </div>
          <div class="mac-btn-row">
            <button type="button" class="mac-btn mac-btn--sm${!host.syntaxVerseOnly ? ' mac-btn--primary' : ''}" data-mac-tree-scope="full">Período completo</button>
            <button type="button" class="mac-btn mac-btn--sm${host.syntaxVerseOnly ? ' mac-btn--primary' : ''}" data-mac-tree-scope="verse">Somente v. ${host.v}</button>
          </div>
        </div>
      `
      : '';

    const renderCtx = {
      book: host.b,
      chapter: host.c,
      verse: host.v,
      isMultiVerse: spanInfo.isMultiVerse && !host.syntaxVerseOnly
    };

    return `
      <div class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Diagrama de Orações e Sintagmas (${escapeHtml(host.bundle.edition)})</span>
          <span style="font-size:12px;color:var(--text-muted);font-weight:700;">
            ${host.bundle.syntaxTree.clauseCount} oração(ões) • profundidade ${host.bundle.syntaxTree.clauseDepth}
          </span>
        </div>
        ${spanBannerHtml}
        ${legendHtml}
        <div style="overflow-x:auto;">
          ${renderLowfatNodeHtml(prunedRoot, 0, renderCtx)}
        </div>
      </div>
    `;
  }

  function buildParticipantsTabHtml() {
    const tokens = (host.bundle && host.bundle.tokens) || [];
    const parts = (host.bundle && host.bundle.participants) || [];
    const frames = (host.bundle && host.bundle.frameRelations) || [];

    return `
      ${tokens.length ? buildTokensRibbonHtml(tokens, { colorParticipants: true }) : ''}

      <section class="mac-card">
        <div class="mac-card-head">
          <span class="mac-card-title">Rastreador de Participantes ("Quem é 'ele' no versículo?")</span>
          ${host.highlightedParticipantRef ? '<button type="button" class="mac-btn" id="mac-clear-part">Mostrar todos</button>' : ''}
        </div>
        ${parts.length
          ? `
            <div style="font-size:11.8px;color:var(--text-muted);">
              Cada cor (<strong>P1, P2, P3…</strong>) identifica um participante distinto no texto acima. Toque em um chip para destacar somente as palavras ligadas a ele.
            </div>
            <div class="mac-btn-row">${parts.map((p) => {
              const isAct = host.highlightedParticipantRef === p.refId;
              const originNote = p.originRefPt && !p.sameVerse ? ` • ${p.originRefPt}` : '';
              const occNote = p.tokenIds.length > 0 ? ` • ${p.tokenIds.length}×` : '';
              return `
                <button type="button" class="mac-part-pill${isAct ? ' is-active' : ''}"
                  style="--p-col:${escapeHtml(p.color)};--p-soft:${escapeHtml(p.softColor)};--p-border:${escapeHtml(p.borderColor)};"
                  data-mac-part-ref="${escapeHtml(p.refId)}">
                  <span class="mac-part-tag">${escapeHtml(p.badgeTag)}</span>
                  <span>${escapeHtml(p.displayName)}</span>
                  <span class="mac-part-sub">${escapeHtml(`${occNote}${originNote}`.replace(/^\s*•\s*/, ''))}</span>
                </button>
              `;
            }).join('')}</div>
          `
          : '<div style="color:var(--text-muted);">Nenhuma cadeia de correferência registrada neste versículo.</div>'}
      </section>

      <section class="mac-card">
        <div class="mac-card-title">Papéis Semânticos ("Quem faz o quê a quem")</div>
        ${frames.length
          ? frames.map((rel) => {
              const predGloss = rel.predicateGlossDisplay || rel.predicateGlossEn;
              return `
                <div style="padding:10px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);display:flex;flex-direction:column;gap:6px;">
                  <div><strong>${escapeHtml(rel.predicateSurface)}</strong>${predGloss ? ` — "${escapeHtml(predGloss)}"` : ''} <span style="font-size:11.8px;color:var(--text-muted);">(${escapeHtml(rel.predicateMorphPt || rel.predicateLemma)})</span></div>
                  <div style="display:flex;flex-direction:column;gap:5px;padding-left:6px;">
                    ${rel.arguments.map((a) => {
                      const targets = Array.isArray(a.targets) ? a.targets : [];
                      const targetsHtml = targets.length
                        ? targets.map((tg) => (
                            tg.isUnspecified || !tg.refKey
                              ? `<span class="mac-part-pill mac-part-pill--inline mac-part-pill--muted">${escapeHtml(tg.displayName || 'Implícito / Não especificado')}</span>`
                              : `
                                <button type="button" class="mac-part-pill mac-part-pill--inline${host.highlightedParticipantRef === tg.refKey ? ' is-active' : ''}"
                                  style="--p-col:${escapeHtml(tg.color)};--p-soft:${escapeHtml(tg.softColor)};--p-border:${escapeHtml(tg.borderColor)};"
                                  data-mac-part-ref="${escapeHtml(tg.refKey)}">
                                  ${tg.badgeTag ? `<span class="mac-part-tag">${escapeHtml(tg.badgeTag)}</span>` : ''}
                                  <span>${escapeHtml(tg.displayName)}</span>
                                  ${tg.originRefPt && !tg.sameVerse ? `<span class="mac-part-sub">(${escapeHtml(tg.originRefPt)})</span>` : ''}
                                </button>
                              `
                          )).join(' ')
                        : `<span class="mac-part-pill mac-part-pill--inline mac-part-pill--muted">${escapeHtml(a.targetSurface || a.targetRef || 'Implícito / Não especificado')}</span>`;
                      return `
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <strong style="font-size:12.4px;">&bull; ${escapeHtml(a.rolePt)}:</strong>
                          ${targetsHtml}
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')
          : '<div style="color:var(--text-muted);">Nenhum quadro semântico anotado neste versículo.</div>'}
      </section>
    `;
  }

  function buildClearBibleCriticismSectionHtml(diff) {
    if (!diff) {
      return `
        <section class="mac-card${host.activeFocusSection === 'criticism' ? ' is-focus-target' : ''}" data-mac-section="criticism">
          <div class="mac-card-title">Crítica Textual: SBLGNT &times; Nestle 1904</div>
          <div style="color:var(--text-muted);">SBLGNT e Nestle 1904 concordam substancialmente neste versículo.</div>
        </section>
      `;
    }

    const analysis = diff.diffAnalysis || computeGreekEditionDiffSegments(diff.sblgntText, diff.n1904Text);
    const diffVars = Array.isArray(analysis.variants) ? analysis.variants : [];

    const countSummary = diffVars.length
      ? `${diffVars.length} diferença${diffVars.length > 1 ? 's' : ''} destacada${diffVars.length > 1 ? 's' : ''}`
      : (diff.diffKindPt || 'Diferença registrada');

    const variantCardsHtml = diffVars.length
      ? diffVars.map((dv, idx) => {
          const canInspect = dv.sblgntWordIdx >= 0 || dv.n1904WordIdx >= 0;
          const inspectLabel = (dv.sblgntWordIdx >= 0 && dv.n1904WordIdx < 0 && host.activeEdition !== 'SBLGNT')
            ? 'Inspecionar (SBLGNT)'
            : ((dv.n1904WordIdx >= 0 && dv.sblgntWordIdx < 0 && host.activeEdition !== 'N1904')
                ? 'Inspecionar (N1904)'
                : 'Inspecionar');
          return `
            <div class="mac-diff-card" style="--diff-col:${escapeHtml(dv.badgeColor || '#c2410c')};">
              <div class="mac-card-head">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong style="font-size:12.4px;">Variante #${idx + 1}</strong>
                  <span class="mac-diff-badge" style="--diff-col:${escapeHtml(dv.badgeColor || '#c2410c')};">${escapeHtml(dv.badgePt)}</span>
                </div>
                ${canInspect ? `
                  <button type="button" class="mac-btn mac-btn--sm" data-mac-diff-inspect="${idx}">
                    ${escapeHtml(inspectLabel)}
                  </button>
                ` : ''}
              </div>
              <div style="font-size:12.2px;color:var(--text-main);">${escapeHtml(dv.summaryPt)}</div>
              <div class="mac-diff-pair">
                <div class="mac-diff-side">
                  <span class="mac-diff-side-lbl" style="color:var(--accent, #274c77);">SBLGNT</span>
                  <span class="mac-diff-side-txt${dv.sblgntText ? '' : ' is-absent'}">${escapeHtml(dv.sblgntText || '(ausente nesta edição)')}</span>
                </div>
                <div class="mac-diff-side">
                  <span class="mac-diff-side-lbl" style="color:#0d9488;">Nestle 1904</span>
                  <span class="mac-diff-side-txt${dv.n1904Text ? '' : ' is-absent'}">${escapeHtml(dv.n1904Text || '(ausente nesta edição)')}</span>
                </div>
              </div>
            </div>
          `;
        }).join('')
      : '';

    return `
      <section class="mac-card${host.activeFocusSection === 'criticism' ? ' is-focus-target' : ''}" data-mac-section="criticism">
        <div class="mac-card-head">
          <span class="mac-card-title">Crítica Textual: SBLGNT &times; Nestle 1904 (${escapeHtml(countSummary)})</span>
          <span style="font-size:11.6px;font-weight:700;color:#b45309;">${escapeHtml(diff.diffKindPt || diff.diffKind)}</span>
        </div>

        ${variantCardsHtml}
      </section>
    `;
  }

  function buildConditionalsSectionHtml() {
    if (!host.isNT) return '';
    const conds = (host.bundle && host.bundle.conditionals) || [];
    const nonConds = (host.bundle && host.bundle.nonConditionals) || [];
    return `

        <section class="mac-card${host.activeFocusSection === 'conditionals' ? ' is-focus-target' : ''}" data-mac-section="conditionals">
          <div class="mac-card-title">Orações Condicionais do NT Grego</div>
          ${conds.length
            ? conds.map((cd) => {
                const timeTxt = cd.timeOrientationPt || cd.timeOrientation;
                const forceTxt = cd.illocutionaryForcePt || cd.illocutionaryForce;
                const noteTxt = cd.notesPt || cd.notes;
                const noteSec = cd.notesSecondary || '';
                const notePrefix = cd.notesDisplayMode === 'orig' ? 'Nota (Original):' : 'Nota:';
                return `
                  <div style="padding:10px 12px;border-radius:9px;border:1px solid var(--border);border-left:4px solid ${escapeHtml(cd.classColor)};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                      <strong style="color:${escapeHtml(cd.classColor)};">${escapeHtml(cd.classLabelPt)}</strong>
                      <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(cd.refPt)}</span>
                    </div>
                    <div style="font-weight:700;">${escapeHtml(cd.translationHintPt)}</div>
                    <div style="color:var(--text-muted);">${escapeHtml(cd.explanationPt)}</div>
                    ${cd.protasisText ? `<div><strong style="color:#2563eb;">Prótase ("se..."):</strong> ${escapeHtml(cd.protasisText)}</div>` : ''}
                    ${cd.apodosisText ? `<div><strong style="color:#059669;">Apódose ("então..."):</strong> ${escapeHtml(cd.apodosisText)}</div>` : ''}
                    ${timeTxt || forceTxt ? `<div style="font-size:12px;color:var(--text-muted);">${[timeTxt ? `Tempo: ${timeTxt}` : '', forceTxt ? `Força ilocucionária: ${forceTxt}` : ''].filter(Boolean).join(' • ')}</div>` : ''}
                    ${noteTxt ? `<div style="font-size:12.2px;color:var(--text-muted);"><strong>${notePrefix}</strong> ${escapeHtml(noteTxt)}</div>` : ''}
                    ${noteSec ? `<div class="mac-orig-sub">Original: ${escapeHtml(noteSec)}</div>` : ''}
                  </div>
                `;
              }).join('')
            : '<div style="color:var(--text-muted);">Nenhuma oração condicional registrada neste versículo.</div>'}
          ${nonConds.length
            ? nonConds.map((nc) => {
                const catTxt = nc.categoryPt || nc.category;
                const noteTxt = nc.notesPt || nc.notes;
                const noteSec = nc.notesSecondary || '';
                return `
                  <div style="padding:9px 11px;border-radius:8px;border:1px solid rgba(217,119,6,0.35);background:rgba(217,119,6,0.08);">
                    <strong>Alerta Não-Condicional (${escapeHtml(catTxt)}):</strong> ${escapeHtml(nc.greekText || nc.refPt)}
                    ${noteTxt ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">${escapeHtml(noteTxt)}</div>` : ''}
                    ${noteSec ? `<div class="mac-orig-sub">Original: ${escapeHtml(noteSec)}</div>` : ''}
                  </div>
                `;
              }).join('')
            : ''}
        </section>
    `;
  }

  function buildDiscourseTabHtml() {
    return `${host.buildSpeakersSectionHtml()}${buildConditionalsSectionHtml()}${host.isNT ? buildClearBibleCriticismSectionHtml(host.bundle && host.bundle.editionDiff) : ''}`;
  }

  function buildSectionRowHtml(x, isOpen) {
    return `
          <button type="button" class="mac-section-row${isOpen ? ' is-open' : ''}" data-mac-subfunction="${escapeHtml(x.id)}" aria-expanded="${isOpen ? 'true' : 'false'}">
            <span>${escapeHtml(x.label)}</span>
            <span class="mac-section-chevron">${isOpen ? '▾' : '›'}</span>
          </button>`;
  }

  function buildOpenSectionHeaderHtml() {
    const subs = host.visibleSubFunctions();
    if (!subs.length || host.sectionClosed) return '';
    const sf = host.currentSubFunction();
    if (!sf) return '';
    return `
      <nav class="mac-section-list mac-section-list--open" aria-label="Seção aberta">
        ${buildSectionRowHtml(sf, true)}
      </nav>
    `;
  }

  function buildSectionListHtml() {
    const subs = host.visibleSubFunctions();
    if (!subs.length) return '';
    const sf = host.currentSubFunction();
    const closed = host.sectionClosed ? subs : subs.filter((x) => !sf || x.id !== sf.id);
    if (!closed.length) return '';
    return `
      <nav class="mac-section-list" aria-label="Seções desta aplicação">
        ${closed.map((x) => buildSectionRowHtml(x, false)).join('')}
      </nav>
    `;
  }


  // Mesa de trabalho do Texto Original — Palavra (exemplo 4 v2,
  // escolha do Fabio em 19/12/2026): índice lateral fixo com o
  // estado de cada seção; o conteúdo troca ao lado sem perder a
  // palavra selecionada (estado compartilhado intacto).
  const MAC_RAIL_LABELS = {
    interlinear: 'Interlinear',
    dicionario: 'Significado',
    'ubs-dicionario': 'UBS',
    raizes: 'Raízes BDB',
    buscar: 'Ocorrências',
    'pesquisa-bdb': 'Pesquisa'
  };

  function railStatusHtml(x) {
    const tok = host.bundle && Array.isArray(host.bundle.tokens)
      ? (host.bundle.tokens[host.selectedTokenIdx] || host.bundle.tokens[0])
      : null;
    const strong = tok ? String(tok.strong || tok.strongExt || '') : '';
    let status = '›';
    if (x.id === 'interlinear') status = formatReference(host.b, host.c, host.v);
    else if (x.id === 'dicionario') status = (tok && (tok.glossDisplay || tok.glossEn)) || '›';
    else if (x.id === 'ubs-dicionario') {
      status = (host.fontesNovas && host.fontesNovas.estadoResumo('ubs-dicionario'))
        || strong || '›';
    } else if (x.id === 'raizes') {
      const n = host.extCtrl && typeof host.extCtrl.getHebrewFamilyCount === 'function'
        ? host.extCtrl.getHebrewFamilyCount() : 0;
      status = n > 1 ? `${n} termos` : ((tok && tok.lemma) || 'BDB');
    } else if (x.id === 'buscar') {
      status = host.occState && Array.isArray(host.occState.items)
        ? `${host.occState.items.length} ocorrência${host.occState.items.length === 1 ? '' : 's'}`
        : (strong || (tok && tok.lemma) || '›');
    } else if (x.id === 'pesquisa-bdb') status = strong || 'buscar';
    const clean = String(status).trim();
    const short = clean.length > 22 ? `${clean.slice(0, 21)}…` : clean;
    return `<span class="mac-rail-status">${escapeHtml(short)}</span>`;
  }

  function buildRailHtml() {
    const subs = host.visibleSubFunctions();
    if (!subs.length) return '';
    const sf = host.currentSubFunction();
    return `
      <nav class="mac-rail" aria-label="Seções do Texto Original">
        ${subs.map((x) => {
          const isOpen = !host.sectionClosed && sf && x.id === sf.id;
          return `<button type="button" class="mac-rail-item${isOpen ? ' is-open' : ''}" data-mac-subfunction="${escapeHtml(x.id)}" aria-expanded="${isOpen ? 'true' : 'false'}" title="${escapeHtml(x.label)}"><span class="mac-rail-label">${escapeHtml(MAC_RAIL_LABELS[x.id] || x.label)}</span>${railStatusHtml(x)}</button>`;
        }).join('')}
      </nav>
    `;
  }

  function buildSourcePillsHtml(hasClearBible) {
    const sf = host.currentSubFunction();
    if (!sf || !sf.sources.length) return '';
    const entries = sf.sources
      .filter((e) => (e.sourceId === 'clear_bible' || isModuleSectionSource(e.sourceId))
        ? true : host.findExternalDbById(e.sourceId));
    if (!entries.length) return '';
    const pills = entries.map((e) => {
      const isAct = host.activeSourceId === e.sourceId;
      if (e.sourceId === 'clear_bible') {
        const label = host.isNT ? 'Clear-Bible (NT)' : 'Clear-Bible (AT)';
        const tag = hasClearBible ? (host.isNT ? 'SBL/N1904' : 'WLC') : 'Ausente';
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="clear_bible" title="Clear-Bible"><span>${escapeHtml(label)}</span><span class="mac-src-pill-tag">${escapeHtml(tag)}</span></button>`;
      }
      if (e.sourceId === RETORICA_SOURCE_ID) {
        const tip = 'Análise retórica computacional do Apocalipse — Agnieszka B. Ziemińska (2026), dados CC BY 4.0, módulo RetoricaApocalipse.ebapp';
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="${RETORICA_SOURCE_ID}" title="${escapeHtml(tip)}"><span>Ziemińska 2026</span><span class="mac-src-pill-tag">CC BY 4.0</span></button>`;
      }
      if (e.sourceId === RENDER_PT_SOURCE_ID) {
        const tip = 'Renderizações em português por lexema — bcv-commons/lexeme-alignments (CC0), 9 edições agrupadas, módulo RenderizacoesPT.ebapp; não é a ARC';
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="${RENDER_PT_SOURCE_ID}" title="${escapeHtml(tip)}"><span>Traduções em português</span><span class="mac-src-pill-tag">CC0</span></button>`;
      }
      const fonteNova = FONTES_NOVAS_SOURCES[e.sourceId];
      if (fonteNova) {
        return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:var(--accent, #274c77);" data-mac-fn-source="${escapeHtml(e.sourceId)}" title="${escapeHtml(fonteNova.tip)}"><span>${escapeHtml(fonteNova.label)}</span><span class="mac-src-pill-tag">${escapeHtml(fonteNova.tag)}</span></button>`;
      }
      const db = host.findExternalDbById(e.sourceId);
      const col = (db && db.accentColor) || '#0284c7';
      const tip = db ? `${db.displayName} — Autor: ${db.author}${db.license ? ` (${db.license})` : ''}` : e.sourceId;
      return `<button type="button" class="mac-src-pill${isAct ? ' is-active' : ''}" style="--src-col:${escapeHtml(col)};" data-mac-fn-source="${escapeHtml(e.sourceId)}" title="${escapeHtml(tip)}"><span>${escapeHtml(db ? db.shortLabel : e.sourceId)}</span><span class="mac-src-pill-tag">${escapeHtml(db ? db.authorShort : '')}</span></button>`;
    }).join('');
    return `
      <div class="mac-src-bar" role="tablist" aria-label="Fonte desta seção">
        ${pills}
      </div>
    `;
  }

  function buildInstalledSourcesHtml() {
    const rows = [];
    if (host.bundle && host.bundle.available) {
      rows.push('<div><strong>Clear-Bible</strong> <span style="color:var(--text-muted);">— interlinear, sintaxe, participantes, falantes, condicionais e crítica SBLGNT × Nestle 1904.</span></div>');
    }
    for (const db of host.externalDbs) {
      const note = db.projectId === 'biblical_sacrifices'
        ? ' — recurso temático, agora no Estúdio Visual → Sacrifícios.'
        : (db.projectId === 'nuberea_unified_grammar'
            ? ' — registrada; fora da navegação até ter análise do versículo.'
            : '');
      rows.push(`<div><strong>${escapeHtml(db.displayName || db.shortLabel || db.projectId)}</strong> <span style="color:var(--text-muted);">— Autoria: ${escapeHtml(db.author || db.authorFull || db.authorShort || '')}${db.license ? ` • Licença: ${escapeHtml(db.license)}` : ''}${escapeHtml(note)}</span></div>`);
    }
    return `
      <section class="mac-card">
        <div class="mac-card-head">
          <div class="mac-card-title">Fontes instaladas</div>
          <button type="button" class="mac-btn mac-btn--sm" id="mac-fontes-close">Fechar</button>
        </div>
        ${rows.length
          ? `<div style="display:flex;flex-direction:column;gap:4px;font-size:12.4px;">${rows.join('')}</div>`
          : '<div style="color:var(--text-muted);">Nenhuma fonte instalada encontrada para este livro.</div>'}
      </section>
    `;
  }

  function ensureAcaiLoaded() {
    if (host.acaiState.loading || host.acaiState.versiculos) return;
    host.acaiState.loading = true;
    host.acaiState.error = null;
    Promise.all([loadAcaiEntidades(), loadAcaiVersiculos()])
      .then(([entidades, versiculos]) => {
        host.acaiState = { loading: false, entidades, versiculos, error: null };
        if (!host.destroyed) host.render();
      })
      .catch((err) => {
        host.acaiState = { loading: false, entidades: null, versiculos: null, error: err };
        if (!host.destroyed) host.render();
      });
  }

  function buildAcaiSectionHtml() {
    ensureAcaiLoaded();
    const code = ponto5Code(host.b, host.c, host.v);
    let inner = '';
    if (host.acaiState.loading || (!host.acaiState.versiculos && !host.acaiState.error)) {
      inner = '<div style="color:var(--text-muted);">Carregando referentes e falas do ACAI (módulo no tablet, padrão ARC)…</div>';
    } else if (host.acaiState.error) {
      inner = `<div style="color:var(--text-muted);">${escapeHtml(host.acaiState.error.message || 'Não foi possível ler o módulo ACAI instalado no tablet.')}</div>
        <div><button type="button" class="mac-btn" id="mac-acai-retry">Tentar de novo</button></div>`;
    } else {
      const nomeDe = (id) => (host.acaiState.entidades && host.acaiState.entidades.byId.get(id)) || null;
      inner = `<div data-ai-no-translate="1">${acaiVersiculoHtml(
        acaiDadosDoVersiculo(host.acaiState.versiculos, code), { nomeDe })}</div>
        <div style="color:var(--text-muted);font-size:12px;margin-top:8px;">
          Fonte: ACAI © 2025 Mission Mutual; dados ACAI © 2024 BiblioNexus — CC BY-SA 4.0.
          Entidades completas (fauna, flora, objetos e costumes, deidades, termos-chave) no
          Dicionário, pelo módulo ACAI_PT_ARC.dct.mybible; pessoas, lugares e grupos só como complemento
          marcado, sem duplicar as bases atuais. Sem tradução em tempo de execução.
        </div>`;
    }
    return `
      <section class="mac-card" data-mac-section="acai">
        <div class="mac-card-title">Referentes e falas (ACAI) — ${escapeHtml(ponto5RefLabel(code))}</div>
        ${inner}
      </section>
    `;
  }

  function ensureRetoricaLoaded() {
    // Com erro, só o botão Tentar de novo recarrega (sem laço de
    // renderização tentando de novo a cada quadro).
    if (host.retoricaState.loading || host.retoricaState.dados || host.retoricaState.error) return;
    host.retoricaState.loading = true;
    host.retoricaState.error = null;
    loadRetoricaApocalipse()
      .then((dados) => {
        host.retoricaState = { loading: false, dados, error: null };
        if (!host.destroyed) host.render();
      })
      .catch((err) => {
        host.retoricaState = { loading: false, dados: null, error: err };
        if (!host.destroyed) host.render();
      });
  }

  function buildRetoricaSectionHtml() {
    ensureRetoricaLoaded();
    let inner = '';
    if (host.retoricaState.loading || (!host.retoricaState.dados && !host.retoricaState.error)) {
      inner = '<div style="color:var(--text-muted);">Carregando a análise retórica do Apocalipse (módulo no tablet, padrão ARC)…</div>';
    } else if (host.retoricaState.error) {
      inner = `<div style="color:var(--text-muted);">${escapeHtml(host.retoricaState.error.message || 'Não foi possível ler o módulo RetoricaApocalipse.ebapp instalado no tablet.')}</div>
        <div><button type="button" class="mac-btn" id="mac-retorica-retry">Tentar de novo</button></div>`;
    } else {
      const dados = host.retoricaState.dados;
      const unidade = retoricaUnidadeDoVersiculo(dados, host.c, host.v);
      if (!unidade) {
        inner = '<div style="color:var(--text-muted);">Nenhuma unidade narrativa da análise cobre este versículo.</div>';
      } else {
        const linhas = [...dados.vetores]
          .map((vetor) => ({ ...vetor, valor: Number(unidade.vetores[vetor.id]) || 0 }))
          .sort((x, y) => y.valor - x.valor)
          .map((vetor) => `
            <div style="display:grid;grid-template-columns:minmax(0,1fr) 52px;gap:8px;align-items:center;padding:3px 0;">
              <div style="min-width:0;">
                <div style="font-size:12.6px;">${escapeHtml(vetor.rotulo)}</div>
                <div style="height:7px;border-radius:999px;background:var(--bg-app, #f5f1e8);border:1px solid var(--border, rgba(31,35,40,0.14));overflow:hidden;margin-top:2px;">
                  <div style="height:100%;width:${Math.max(0, Math.min(100, vetor.valor)).toFixed(1)}%;background:var(--accent, #274c77);"></div>
                </div>
              </div>
              <div style="text-align:right;font-variant-numeric:tabular-nums;font-size:12.6px;">${formatRetoricaPercentual(vetor.valor)}</div>
            </div>`).join('');
        const estabilidade = unidade.validacaoEstavel
          ? 'Esta unidade passou no critério de estabilidade da fonte.'
          : 'Atenção: esta unidade não passou no critério de estabilidade da fonte (só 16 das 30 passaram) — leia os percentuais com cautela.';
        inner = `
          <div style="color:var(--text-muted);font-size:12.4px;margin-bottom:6px;">
            Unidade narrativa <strong>${escapeHtml(unidade.intervalo)}</strong> (estrutura de Osborne) — o mesmo vetor vale para todos os versículos do intervalo, não é medida por versículo. ${escapeHtml(estabilidade)}
          </div>
          <div data-ai-no-translate="1">${linhas}</div>
          <div style="color:var(--text-muted);font-size:12px;margin-top:10px;display:flex;flex-direction:column;gap:6px;">
            <div>${escapeHtml(dados.metodo || '')}</div>
            <div>${escapeHtml(dados.limitacoes || '')}</div>
            <div>${escapeHtml(dados.atribuicao || '')}</div>
          </div>`;
      }
    }
    return `
      <section class="mac-card" data-mac-section="retorica-apocalipse">
        <div class="mac-card-title">Análise retórica do Apocalipse — ${escapeHtml(formatReference(host.b, host.c, host.v))}</div>
        ${inner}
      </section>
    `;
  }

  function buildRenderizacoesPtSectionHtml() {
    const tok = host.bundle && host.bundle.tokens ? (host.bundle.tokens[host.selectedTokenIdx] || host.bundle.tokens[0]) : null;
    const strong = tok ? String(tok.strong || tok.strongExt || '') : '';
    const chave = strong.toUpperCase();
    if (chave && host.renderPtState.chave !== chave && !host.renderPtState.loading) {
      host.renderPtState = { ...host.renderPtState, chave, loading: true, rows: null, error: null };
      getRenderizacoesDoStrong(strong)
        .then((rows) => { host.renderPtState = { ...host.renderPtState, loading: false, rows }; if (!host.destroyed) host.render(); })
        .catch((err) => { host.renderPtState = { ...host.renderPtState, loading: false, error: err }; if (!host.destroyed) host.render(); });
    }
    const linha = (r, reversa) => {
      const total = Number(r.eflomal || 0) + Number(r.gloss || 0);
      const metodos = [Number(r.eflomal) ? `estatístico ${r.eflomal}` : '', Number(r.gloss) ? `dicionário ${r.gloss}` : '',
        Number(r.spanext) ? `extensão ${r.spanext}` : '', Number(r.gapfill) ? `cobertura ${r.gapfill}` : ''].filter(Boolean).join(' · ');
      return `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:4px 0;border-bottom:1px solid var(--border, rgba(31,35,40,0.10));">
        <div style="min-width:0;"><strong>${escapeHtml(reversa ? `${r.strong} · ${r.lexeme}` : r.surface)}</strong>
        <div style="font-size:11.8px;color:var(--text-muted);">${escapeHtml(metodos)} · ${Number(r.edicoes || 0)} de 9 edições · confiança ${Math.round(Number(r.hi_conf || 0) * 100)}%</div></div>
        <div style="font-variant-numeric:tabular-nums;">${total}</div></div>`;
    };
    let inner = '';
    if (host.renderPtState.error) {
      inner = `<div style="color:var(--text-muted);">${escapeHtml(host.renderPtState.error.message || 'Não foi possível ler o módulo RenderizacoesPT.ebapp instalado no tablet.')}</div>
        <div><button type="button" class="mac-btn" id="mac-renderpt-retry">Tentar de novo</button></div>`;
    } else if (!strong) {
      inner = '<div style="color:var(--text-muted);">Selecione uma palavra com código Strong para ver como traduções em português a renderizam — ou use a busca reversa abaixo.</div>';
    } else if (host.renderPtState.loading || !host.renderPtState.rows) {
      inner = '<div style="color:var(--text-muted);">Consultando o módulo de renderizações em português…</div>';
    } else if (!host.renderPtState.rows.length) {
      inner = `<div style="color:var(--text-muted);">Nenhuma renderização em português atestada para ${escapeHtml(strong)} nas 9 edições agrupadas.</div>`;
    } else {
      inner = `<div style="font-size:12.4px;color:var(--text-muted);margin-bottom:4px;">${escapeHtml(tok.lemma || '')} · ${escapeHtml(strong)} — formas em português, da mais atestada para a menos:</div>`
        + host.renderPtState.rows.map((r) => linha(r, false)).join('');
    }
    const buscaHtml = host.renderPtState.buscaLoading
      ? '<div style="color:var(--text-muted);margin-top:6px;">Buscando…</div>'
      : (host.renderPtState.buscaRows
        ? (host.renderPtState.buscaRows.length
          ? `<div style="font-size:12.4px;color:var(--text-muted);margin:8px 0 4px;">Lexemas renderizados como “${escapeHtml(host.renderPtState.busca)}”:</div>`
            + host.renderPtState.buscaRows.map((r) => linha(r, true)).join('')
          : `<div style="color:var(--text-muted);margin-top:6px;">Nenhum lexema atestado para “${escapeHtml(host.renderPtState.busca)}”.</div>`)
        : '');
    return `
      <section class="mac-card" data-mac-section="renderizacoes-pt">
        <div class="mac-card-title">Como traduções em português renderizam — ${escapeHtml(formatReference(host.b, host.c, host.v))}</div>
        <div style="color:var(--text-muted);font-size:12.4px;margin-bottom:8px;">
          9 edições em português agrupadas (bcv-commons/lexeme-alignments, CC0) — <strong>não é a ARC</strong>,
          que não está confirmada entre elas. Agregado por tipo, sem posição no versículo; contagens somadas
          entre edições (o mesmo versículo conta em cada uma), separadas por método.
        </div>
        ${inner}
        <div style="margin-top:12px;display:flex;gap:8px;">
          <input type="text" id="mac-renderpt-busca" placeholder="Busca reversa: palavra em português (ex.: amor)"
            value="${escapeHtml(host.renderPtState.busca)}" style="flex:1;min-width:0;padding:8px;border-radius:8px;border:1px solid var(--border, rgba(31,35,40,0.2));background:var(--bg-app);color:var(--text-main);">
          <button type="button" class="mac-btn" id="mac-renderpt-buscar">Buscar</button>
        </div>
        ${buscaHtml}
      </section>
    `;
  }


  // Contexto da Palavra: resumo do que a base já carrega no pacote
  // do versículo e a ficha enxuta não mostra, com atalho para a
  // aplicação dona de cada análise (sem duplicar tela nem dado).
  function buildContextoHtml(mode) {
    const tokens = (host.bundle && host.bundle.tokens) || [];
    const tok = tokens[host.selectedTokenIdx] || tokens[0] || null;
    if (!tok) return '<div class="mac-card">Nenhuma palavra selecionada neste versículo.</div>';
    const ribbon = buildTokensRibbonHtml(tokens, { colorParticipants: mode === 'contexto-relacoes' });
    const head = `<div class="mac-card-head"><span class="mac-card-title" style="font-size:18px;">${escapeHtml(tok.surface)}</span><span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(tok.lemma || '')}${tok.strong ? ` · ${escapeHtml(tok.strong)}` : ''}</span></div>`;
    const kv = (items) => {
      const rows = items.filter((x) => String(x.v || '').trim());
      return rows.length
        ? `<div class="mac-kv-grid">${rows.map((x) => `<div class="mac-kv"><span class="mac-kv-k">${escapeHtml(x.k)}</span><span class="mac-kv-v">${escapeHtml(x.v)}</span></div>`).join('')}</div>`
        : '<div style="color:var(--text-muted);">A base não traz este dado para a palavra selecionada.</div>';
    };
    const linkBtn = (resId, label) => (typeof host.onOpenResource === 'function'
      ? `<button type="button" class="mac-btn" data-mac-open-resource="${resId}">${label}</button>` : '');

    if (mode === 'contexto-sentido') {
      const frame = (tok.frameEntries || []).map((fe) => fe.rolePt).filter(Boolean).join(' · ');
      return `${ribbon}<section class="mac-card">${head}${kv([
        { k: 'Sentido neste contexto', v: tok.senseLabelPt },
        { k: tok.testament === 'NT' ? 'Domínio Louw-Nida' : 'Domínio SDBH', v: [tok.domainPt, tok.lnCode].filter(Boolean).join(' → ') },
        { k: 'Domínio central', v: tok.coreDomain },
        { k: 'Domínio contextual', v: tok.contextualDomain },
        { k: 'Quadro semântico', v: frame },
        { k: 'Tipo de adjunto', v: tok.adjunctPt },
        { k: 'Grupo de sinônimos', v: tok.synonymGroup },
        { k: 'Código do sentido', v: tok.senseId },
        { k: 'Forma normalizada', v: tok.normalized && tok.normalized !== tok.surface ? tok.normalized : '' }
      ])}<div class="mac-btn-row">${linkBtn('macula', 'Ver no Texto Original')}</div></section>`;
    }

    if (mode === 'contexto-relacoes') {
      const parts = (host.bundle.participants || []).map((x) => x.displayName).filter(Boolean);
      const frames = (host.bundle.frameRelations || [])
        .map((rel) => `${rel.predicateSurface}${rel.predicateGlossDisplay || rel.predicateGlossEn ? ` “${rel.predicateGlossDisplay || rel.predicateGlossEn}”` : ''}: ${(rel.arguments || []).map((a) => a.rolePt).filter(Boolean).join(', ')}`);
      const speakers = (host.bundle.speakers || [])
        .map((x) => x.speakerLabelPrimary || x.speakerLabelPt).filter(Boolean);
      const conds = (host.bundle.conditionals || []).length;
      const tree = host.bundle.syntaxTree;
      return `${ribbon}<section class="mac-card">${head}${kv([
        { k: 'Referente / sujeito', v: (tok.resolvedRefs || []).map((r) => r.displayName).filter(Boolean).join(' · ') },
        { k: 'Participantes do versículo', v: parts.join(' · ') },
        { k: 'Papéis semânticos', v: frames.join(' | ') },
        { k: 'Quem fala', v: speakers.join(' · ') },
        { k: 'Orações condicionais', v: conds ? `${conds} neste versículo` : '' },
        { k: 'Estrutura da frase', v: tree ? `${tree.clauseCount || 0} oração(ões), profundidade ${tree.clauseDepth || 0}` : '' },
        { k: 'Profundidade da citação', v: tok.quoteDepth ? String(tok.quoteDepth) : '' }
      ])}<div class="mac-btn-row">${linkBtn('frase-discurso', 'Abrir Frase e Discurso')}</div></section>`;
    }

    if (mode === 'contexto-uso') {
      return `${ribbon}<section class="mac-card">${head}${kv([
        { k: 'Sentido consultado', v: tok.senseLabelPt },
        { k: 'Grupo de sinônimos', v: tok.synonymGroup },
        { k: 'Código do sentido', v: tok.senseId }
      ])}<div class="mac-btn-row">
        ${tok.testament === 'NT' && tok.lemma ? '<button type="button" class="mac-btn" id="mac-btn-synonyms">Sinônimos</button>' : ''}
        ${(tok.senseId || tok.lnCode || tok.strong) ? '<button type="button" class="mac-btn mac-btn--primary" id="mac-btn-occ">Buscar ocorrências</button>' : ''}
      </div></section>${buildInterlinearTabHtml('ocorrencias', { part: 'extras' })}`;
    }

    const diff = host.bundle.editionDiff;
    return `${ribbon}<section class="mac-card">${head}${kv([
      { k: 'Edição do texto', v: host.isNT ? (diff ? `SBLGNT × Nestle 1904: ${diff.diffKindPt || 'diferença registrada'}` : 'SBLGNT e Nestle 1904 concordam neste versículo') : 'WLC (hebraico)' }
    ])}<div class="mac-btn-row">
      ${linkBtn('macula', 'Texto Original')}
      ${linkBtn('frase-discurso', 'Frase e Discurso')}
      ${linkBtn('variantes-versoes', 'Variantes e Versões')}
      ${linkBtn('fontes-originais', 'Fontes Originais')}
      ${linkBtn('renderizacoes', 'Renderizações PT')}
      ${tok.lemma && typeof host.onOpenConstructions === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-constructions">Construções</button>' : ''}
      ${(tok.strong || tok.lemma) && typeof host.onOpenWordBiography === 'function' ? '<button type="button" class="mac-btn" id="mac-btn-word-biography">Biografia da palavra</button>' : ''}
    </div></section>`;
  }

  function buildClearFunctionHtml({ omitRibbonAndCard = false } = {}) {
    const sf = host.currentSubFunction();
    const mode = sf && sf.sources[0] ? (sf.sources[0].clearMode || '') : '';
    if (mode.startsWith('contexto-')) return buildContextoHtml(mode);
    if (mode === 'significado') return buildInterlinearTabHtml('significado', omitRibbonAndCard ? { part: 'extras' } : {});
    if (mode === 'ocorrencias') return buildInterlinearTabHtml('ocorrencias', omitRibbonAndCard ? { part: 'extras' } : {});
    if (mode === 'arvore') return buildSyntaxTabHtml();
    if (mode === 'condicionais') return buildConditionalsSectionHtml();
    if (mode === 'participantes') return buildParticipantsTabHtml();
    if (mode === 'falantes') return host.buildSpeakersSectionHtml();
    if (mode === 'acai') return buildAcaiSectionHtml();
    if (mode === 'retorica-apocalipse') return buildRetoricaSectionHtml();
    if (mode === 'renderizacoes-pt') return buildRenderizacoesPtSectionHtml();
    if (FONTES_NOVAS_SECTIONS[mode]) {
      const tok = host.bundle && host.bundle.tokens
        ? (host.bundle.tokens[host.selectedTokenIdx] || host.bundle.tokens[0] || null)
        : null;
      return host.fontesNovas.build(mode, { book: host.b, chapter: host.c, verse: host.v, token: tok });
    }
    if (mode === 'critica') {
      return host.isNT
        ? buildClearBibleCriticismSectionHtml(host.bundle && host.bundle.editionDiff)
        : '<div class="mac-card"><div class="mac-card-title">Crítica Textual</div><div style="color:var(--text-muted);">No Antigo Testamento, a crítica textual fica nas outras fontes desta subfunção: STEPBible (Ketiv/Qere e tradições) e BibCrit (colação entre testemunhas). As recensões da Septuaginta ficam na seção própria desta aplicação.</div></div>';
    }
    return buildInterlinearTabHtml('palavra', omitRibbonAndCard ? { part: 'extras' } : {});
  }

  return { buildTokensRibbonHtml, buildInterlinearTabHtml, buildSyntaxTabHtml, buildParticipantsTabHtml, buildClearBibleCriticismSectionHtml, buildConditionalsSectionHtml, buildDiscourseTabHtml, buildSectionRowHtml, buildOpenSectionHeaderHtml, buildSectionListHtml, buildRailHtml, buildWordCardHtml, buildStickyVerseHtml, buildSourcePillsHtml, buildInstalledSourcesHtml, ensureAcaiLoaded, buildAcaiSectionHtml, ensureRetoricaLoaded, buildRetoricaSectionHtml, buildRenderizacoesPtSectionHtml, buildClearFunctionHtml };
}
