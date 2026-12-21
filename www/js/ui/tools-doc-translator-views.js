/**
 * Vistas do Tradutor de documentos (lote A25f): etapas de preparo,
 * tradução e exportação e o seletor de arquivo, extraídos de
 * tools-doc-translator.js com corpos idênticos. O estado compartilhado
 * entra pelo objeto `host`.
 * Entrada: host do tradutor. Saída: HTML das etapas.
 */

import { CHUNKS_PER_PAGE, TARGET_LANGUAGES, normalizeGlossaryArray } from '../ai/doc-translator-engine.js';
import { FREE_TIER_MODELS, getDualInstanceStatusSnapshot, hasGeminiApiKey } from '../ai/gemini-config.js';
import { SOURCE_LANGUAGES } from '../ai/gemini-screen-translator.js';
import { renderUiIcon } from './ui-icons.js';

export function createDocTranslatorViews(host) {
  function renderAiStatusBannerHtml() {
    if (!hasGeminiApiKey()) {
      return `
        <div class="tdt-warn-box">
          <strong>Chave da API Gemini não configurada.</strong><br/>
          Acesse <strong>Configurações → Assistente IA</strong> e informe sua chave Pro e/ou Free Tier para habilitar a tradução automática.
        </div>
      `;
    }

    const snap = getDualInstanceStatusSnapshot();
    const primaryLabel = snap.activePrimary === 'pro'
      ? 'Instância Pro'
      : (snap.activePrimary === 'free' ? 'Instância Free Tier' : 'Nenhuma ativa no momento');

    return `
      <div class="tdt-chip-row">
        <span class="tdt-chip ${snap.activePrimary ? 'tdt-chip--ok' : 'tdt-chip--err'}">
          IA ativa: ${host.escapeHtml(primaryLabel)}
        </span>
        ${snap.hasProKey ? `
          <span class="tdt-chip">
            Pro mês: US$ ${(Number(snap.proSpentUsd) || 0).toFixed(2)} / US$ ${(Number(snap.proBudgetUsd) || 9.5).toFixed(2)}
          </span>
        ` : ''}
        ${snap.isUsingFailoverToFree ? `
          <span class="tdt-chip tdt-chip--warn">Contingência Free ativa</span>
        ` : ''}
        ${host.lastUsedModel ? `
          <span class="tdt-chip">Último modelo: ${host.escapeHtml(host.lastUsedModel)} (${host.lastUsedInstance === 'pro' ? 'Pro' : 'Free'})</span>
        ` : ''}
      </div>
      ${host.lastFailoverNote ? `
        <div class="tdt-warn-box">${host.escapeHtml(host.lastFailoverNote)}</div>
      ` : ''}
    `;
  }

  function renderSetupStepHtml() {
    const isPdf = host.getExtLower(host.selectedPath) === 'pdf';

    return `
      <section class="tdt-card">
        <div class="tdt-card-head">
          <h2 class="tdt-title">
            ${renderUiIcon('geminiAi', { size: 17 })}
            <span>Tradutor de PDF e EPUB por IA</span>
          </h2>
          <span class="tdt-muted">Fatiamento semântico + contexto contínuo + glossário</span>
        </div>

        ${renderAiStatusBannerHtml()}

        <div class="tdt-file-row">
          <div class="tdt-file-pill" title="${host.escapeHtml(host.selectedPath)}">
            ${host.selectedPath ? host.escapeHtml(host.shortFileName(host.selectedPath)) : 'Nenhum arquivo PDF ou EPUB selecionado'}
          </div>
          <button type="button" class="tdt-btn tdt-btn--primary" id="tdt-btn-pick" ${host.creatingJob || host.running ? 'disabled' : ''}>
            ${renderUiIcon('folder', { size: 14 })}
            <span>Escolher PDF / EPUB</span>
          </button>
        </div>

        <div class="tdt-grid-2">
          <div class="tdt-field">
            <label for="tdt-sel-src-lang">Idioma de origem</label>
            <select id="tdt-sel-src-lang" class="tdt-select" ${host.creatingJob ? 'disabled' : ''}>
              ${SOURCE_LANGUAGES.map((l) => `
                <option value="${l.id}" ${host.sourceLang === l.id ? 'selected' : ''}>${host.escapeHtml(l.label)}</option>
              `).join('')}
            </select>
          </div>

          <div class="tdt-field">
            <label for="tdt-sel-tgt-lang">Idioma de destino</label>
            <select id="tdt-sel-tgt-lang" class="tdt-select" ${host.creatingJob ? 'disabled' : ''}>
              ${TARGET_LANGUAGES.map((l) => `
                <option value="${l.id}" ${host.targetLang === l.id ? 'selected' : ''}>${host.escapeHtml(l.label)}</option>
              `).join('')}
            </select>
          </div>

          ${host.sourceLang === 'other' ? `
            <div class="tdt-field">
              <label for="tdt-inp-custom-lang">Especifique o idioma de origem</label>
              <input type="text" id="tdt-inp-custom-lang" class="tdt-input" value="${host.escapeHtml(host.customLang)}" placeholder="Ex.: Grego moderno, Russo, Japonês" ${host.creatingJob ? 'disabled' : ''} />
            </div>
          ` : ''}

          <div class="tdt-field">
            <label for="tdt-sel-chunk-size">Tamanho dos blocos para a IA</label>
            <select id="tdt-sel-chunk-size" class="tdt-select" ${host.creatingJob ? 'disabled' : ''}>
              <option value="2200" ${Number(host.maxChunkChars) === 2200 ? 'selected' : ''}>Conservador (~2.200 caract. — ideal p/ Free Tier)</option>
              <option value="3600" ${Number(host.maxChunkChars) === 3600 ? 'selected' : ''}>Equilibrado (~3.600 caract. — recomendado)</option>
              <option value="5500" ${Number(host.maxChunkChars) === 5500 ? 'selected' : ''}>Extenso (~5.500 caract. — menos chamadas)</option>
            </select>
          </div>
        </div>

        ${isPdf ? `
          <div class="tdt-grid-2">
            <div class="tdt-field">
              <label for="tdt-pdf-start">PDF: página inicial</label>
              <input type="number" id="tdt-pdf-start" class="tdt-input" min="1" value="${host.pdfStartPage}" ${host.creatingJob ? 'disabled' : ''} />
            </div>
            <div class="tdt-field">
              <label for="tdt-pdf-end">PDF: página final (0 = livro inteiro)</label>
              <input type="number" id="tdt-pdf-end" class="tdt-input" min="0" value="${host.pdfEndPage}" ${host.creatingJob ? 'disabled' : ''} />
            </div>
          </div>
        ` : ''}

        <button
          type="button"
          class="tdt-btn tdt-btn--primary"
          style="min-height:42px;font-size:13.5px;width:100%;"
          id="tdt-btn-create-job"
          ${!host.selectedPath || host.creatingJob || host.running ? 'disabled' : ''}
        >
          ${host.creatingJob ? 'Extraindo capítulos e fatiando blocos...' : 'Preparar Livro e Criar Trabalho Retomável'}
        </button>
      </section>

      <section class="tdt-card">
        <div class="tdt-card-head">
          <h3 class="tdt-title">
            ${renderUiIcon('folder', { size: 16 })}
            <span>Traduções Salvas (Retomar)</span>
          </h3>
          <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-btn-reload-jobs" ${host.loadingJobs || host.running ? 'disabled' : ''}>
            ${renderUiIcon('refresh', { size: 13 })}
            <span>Atualizar</span>
          </button>
        </div>
        <div class="tdt-muted">
          Cada bloco concluído é salvo automaticamente em <strong>EstudoBiblico/Backups/DocTranslator</strong>. Você pode pausar, fechar o app e continuar depois do ponto exato.
        </div>

        ${host.loadingJobs ? '<div class="tdt-muted">Carregando trabalhos salvos...</div>' : ''}
        ${!host.loadingJobs && !host.jobsList.length ? '<div class="tdt-muted">Nenhuma tradução iniciada ainda. Escolha um PDF ou EPUB acima.</div>' : ''}

        ${!host.loadingJobs && host.jobsList.length ? `
          <div class="tdt-list">
            ${host.jobsList.map((j) => {
              const total = Math.max(1, Number(j.totalChunks) || 0);
              const done = Math.max(0, Number(j.completedChunks) || 0);
              const pct = Math.min(100, Math.round((done / total) * 100));
              const isCur = host.activeJob && host.activeJob.id === j.id;
              const isArmed = host.armedDeleteJobId === j.id;
              return `
                <div class="tdt-row${isCur ? ' is-active' : ''}">
                  <div class="tdt-row-main" data-tdt-load-job="${host.escapeHtml(j.id)}">
                    <div class="tdt-row-title">
                      ${host.escapeHtml(j.translatedTitle || j.title || j.sourceFileName || j.id)}
                      ${isCur ? ' <span class="tdt-chip">Aberto</span>' : ''}
                    </div>
                    <div class="tdt-row-sub">
                      ${host.escapeHtml(String(j.sourceFormat || '').toUpperCase())} • ${done}/${j.totalChunks || 0} blocos (${pct}%) • ${host.formatDateBr(j.updatedAt)}
                    </div>
                  </div>
                  <div style="display:flex;gap:5px;flex-shrink:0;">
                    <button type="button" class="tdt-btn tdt-btn--sm tdt-btn--primary" data-tdt-load-job="${host.escapeHtml(j.id)}" ${host.running ? 'disabled' : ''}>
                      ${isCur ? 'Continuar' : 'Abrir'}
                    </button>
                    <button
                      type="button"
                      class="tdt-btn tdt-btn--sm ${isArmed ? 'tdt-btn--danger-armed' : 'tdt-btn--danger'}"
                      data-tdt-del-job="${host.escapeHtml(j.id)}"
                      ${host.running ? 'disabled' : ''}
                    >${isArmed ? 'Confirmar?' : 'Apagar'}</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderInspectedChunkHtml() {
    if (!host.activeJob) return '';
    const chunks = Array.isArray(host.activeJob.chunks) ? host.activeJob.chunks : [];
    if (host.inspectedChunkIndex < 0 || host.inspectedChunkIndex >= chunks.length) return '';
    const ch = chunks[host.inspectedChunkIndex];
    if (!ch) return '';

    const origParas = Array.isArray(ch.paragraphs) ? ch.paragraphs : [];
    const trParas = Array.isArray(ch.translatedParagraphs) ? ch.translatedParagraphs : [];

    return `
      <div class="tdt-preview-box" id="tdt-chunk-preview">
        <div class="tdt-card-head">
          <strong>Prévia do Bloco #${host.inspectedChunkIndex + 1} — ${host.escapeHtml(ch.translatedChapterTitle || ch.chapterTitle || 'Seção')}</strong>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="tdt-btn tdt-btn--sm tdt-btn--primary" data-tdt-retranslate="${host.inspectedChunkIndex}" ${host.running ? 'disabled' : ''}>
              Retraduzir só este bloco
            </button>
            <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-close-preview">Fechar prévia</button>
          </div>
        </div>
        ${ch.error ? `<div class="tdt-warn-box"><strong>Erro registrado:</strong> ${host.escapeHtml(ch.error)}</div>` : ''}
        <div class="tdt-preview-cols">
          <div class="tdt-preview-col">
            <div class="tdt-muted" style="font-weight:800;margin-bottom:5px;">Original (${origParas.length} parágrafos)</div>
            ${origParas.map((p) => `<p style="margin:0 0 6px;">${host.escapeHtml(p && p.text)}</p>`).join('')}
          </div>
          <div class="tdt-preview-col">
            <div class="tdt-muted" style="font-weight:800;margin-bottom:5px;">
              Tradução (${ch.status === 'done' ? (ch.modelId || 'IA') : 'Ainda não traduzido'})
            </div>
            ${ch.status === 'done' && trParas.length
              ? trParas.map((t) => `<p style="margin:0 0 6px;">${host.escapeHtml(t)}</p>`).join('')
              : '<div class="tdt-muted">Execute a tradução para visualizar o texto traduzido deste bloco.</div>'}
          </div>
        </div>
      </div>
    `;
  }

  function renderTranslateStepHtml() {
    if (!host.activeJob) {
      return `
        <section class="tdt-card">
          <h2 class="tdt-title">Nenhum livro carregado</h2>
          <div class="tdt-muted">Selecione <strong>Preparar</strong> na 2ª caixa da barra superior para escolher um PDF/EPUB ou abrir uma tradução salva.</div>
        </section>
      `;
    }

    const chunks = Array.isArray(host.activeJob.chunks) ? host.activeJob.chunks : [];
    const total = chunks.length;
    const done = Number(host.activeJob.completedChunks) || 0;
    const errCount = chunks.filter((c) => c && c.status === 'error').length;
    const pending = Math.max(0, total - done - errCount);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const glossCount = normalizeGlossaryArray(host.activeJob.glossary).length;

    const totalPages = Math.max(1, Math.ceil(total / CHUNKS_PER_PAGE));
    if (host.chunkPage > totalPages) host.chunkPage = totalPages;
    if (host.chunkPage < 1) host.chunkPage = 1;
    const startIdx = (host.chunkPage - 1) * CHUNKS_PER_PAGE;
    const slice = chunks.slice(startIdx, startIdx + CHUNKS_PER_PAGE);

    return `
      <section class="tdt-card">
        <div class="tdt-card-head">
          <h2 class="tdt-title">${host.escapeHtml(host.activeJob.translatedTitle || host.activeJob.title || host.activeJob.sourceFileName)}</h2>
          <span class="tdt-chip ${pct === 100 ? 'tdt-chip--ok' : ''}">${done}/${total} blocos (${pct}%)</span>
        </div>

        ${renderAiStatusBannerHtml()}

        <div class="tdt-progress-track">
          <div class="tdt-progress-fill" style="width:${pct}%;"></div>
        </div>

        <div class="tdt-chip-row">
          <span class="tdt-chip tdt-chip--ok">Concluídos: ${done}</span>
          <span class="tdt-chip">Pendentes: ${pending}</span>
          ${errCount > 0 ? `<span class="tdt-chip tdt-chip--err">Com erro: ${errCount}</span>` : ''}
          <span class="tdt-chip">Capítulos: ${host.activeJob.chapterCount || 0}</span>
          <span class="tdt-chip">Glossário: ${glossCount} ${Number(glossCount)===1?'termo':'termos'}</span>
        </div>

        <div class="tdt-grid-2">
          <div class="tdt-field">
            <label for="tdt-sel-model">Modelo Gemini para os blocos</label>
            <select id="tdt-sel-model" class="tdt-select" ${host.running ? 'disabled' : ''}>
              <option value="auto" ${host.preferredModel === 'auto' ? 'selected' : ''}>Automático (3.8 Flash + cascata anti-429)</option>
              ${FREE_TIER_MODELS.map((m) => `
                <option value="${m.id}" ${host.preferredModel === m.id ? 'selected' : ''}>${host.escapeHtml(m.label)}</option>
              `).join('')}
            </select>
          </div>
          <div class="tdt-field" style="justify-content:flex-end;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${!host.running ? `
                <button type="button" class="tdt-btn tdt-btn--primary" id="tdt-btn-start" ${done >= total && errCount === 0 ? 'disabled' : ''}>
                  ${done > 0 ? 'Retomar Tradução por IA' : 'Iniciar Tradução por IA'}
                </button>
              ` : `
                <button type="button" class="tdt-btn tdt-btn--danger-armed" id="tdt-btn-pause">
                  Pausar Tradução
                </button>
              `}
              ${!host.running && errCount > 0 ? `
                <button type="button" class="tdt-btn" id="tdt-btn-reset-errors">Reabrir erros (${errCount})</button>
              ` : ''}
              <button type="button" class="tdt-btn" id="tdt-btn-toggle-ctx" ${host.running ? 'disabled' : ''}>
                ${host.showContextEditor ? 'Ocultar Contexto/Glossário' : `Contexto & Glossário (${glossCount})`}
              </button>
            </div>
          </div>
        </div>

        ${host.liveStatusText ? `
          <div class="tdt-muted" style="font-weight:700;color:var(--accent);">
            ${host.escapeHtml(host.liveStatusText)}
          </div>
        ` : ''}
      </section>

      ${host.showContextEditor ? `
        <section class="tdt-card">
          <div class="tdt-card-head">
            <h3 class="tdt-title">Memória de Contexto & Glossário Consistente</h3>
            <button type="button" class="tdt-btn tdt-btn--primary tdt-btn--sm" id="tdt-btn-save-ctx" ${host.savingContext || host.running ? 'disabled' : ''}>
              ${host.savingContext ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
          <div class="tdt-muted">
            O resumo e o glossário abaixo são enviados a cada bloco para manter uniformidade de nomes próprios e termos teológicos do primeiro ao último capítulo.
          </div>
          <div class="tdt-field">
            <label for="tdt-ctx-summary">Resumo contínuo de contexto</label>
            <textarea id="tdt-ctx-summary" class="tdt-textarea" placeholder="Resumo curto do tema e linha argumentativa do livro..." ${host.running ? 'disabled' : ''}>${host.escapeHtml(host.contextDraftText)}</textarea>
          </div>
          <div class="tdt-field">
            <label for="tdt-ctx-glossary">Glossário do livro (um par por linha: Original = Tradução)</label>
            <textarea id="tdt-ctx-glossary" class="tdt-textarea" placeholder="Ex.:\nCovenant = Aliança\nAtonement = Expiação" ${host.running ? 'disabled' : ''}>${host.escapeHtml(host.glossaryDraftText)}</textarea>
          </div>
        </section>
      ` : ''}

      ${renderInspectedChunkHtml()}

      <section class="tdt-card">
        <div class="tdt-card-head">
          <h3 class="tdt-title">Blocos do Livro (${total})</h3>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-chunk-prev" ${host.chunkPage <= 1 ? 'disabled' : ''}>&larr;</button>
            <span class="tdt-muted">Pág. ${host.chunkPage}/${totalPages}</span>
            <button type="button" class="tdt-btn tdt-btn--sm" id="tdt-chunk-next" ${host.chunkPage >= totalPages ? 'disabled' : ''}>&rarr;</button>
          </div>
        </div>

        <div class="tdt-list">
          ${slice.map((ch, localIdx) => {
            const realIdx = startIdx + localIdx;
            const isNow = host.running && realIdx === host.activeChunkIndex;
            const isInsp = realIdx === host.inspectedChunkIndex;
            const statusChip = isNow
              ? '<span class="tdt-chip">Traduzindo...</span>'
              : (ch.status === 'done'
                  ? '<span class="tdt-chip tdt-chip--ok">Concluído</span>'
                  : (ch.status === 'error'
                      ? '<span class="tdt-chip tdt-chip--err">Erro</span>'
                      : '<span class="tdt-chip">Pendente</span>'));
            const paraCount = Array.isArray(ch.paragraphs) ? ch.paragraphs.length : 0;

            return `
              <div class="tdt-row${isNow || isInsp ? ' is-active' : ''}">
                <div class="tdt-row-main" data-tdt-inspect="${realIdx}">
                  <div class="tdt-row-title">
                    Bloco #${realIdx + 1} • ${host.escapeHtml(ch.translatedChapterTitle || ch.chapterTitle || 'Seção')}
                  </div>
                  <div class="tdt-row-sub">
                    ${paraCount} parágrafos • ${ch.charCount || 0} caract.${ch.modelId ? ` • ${host.escapeHtml(ch.modelId)}` : ''}${ch.error ? ` • ${host.escapeHtml(ch.error)}` : ''}
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                  ${statusChip}
                  <button type="button" class="tdt-btn tdt-btn--sm" data-tdt-inspect="${realIdx}">Ver</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderExportStepHtml() {
    if (!host.activeJob) {
      return `
        <section class="tdt-card">
          <h2 class="tdt-title">Nenhum livro carregado</h2>
          <div class="tdt-muted">Selecione <strong>Preparar</strong> na 2ª caixa da barra superior para escolher um PDF/EPUB ou abrir uma tradução salva.</div>
        </section>
      `;
    }

    const total = Number(host.activeJob.totalChunks) || 0;
    const done = Number(host.activeJob.completedChunks) || 0;
    const isPartial = done < total;
    const needsPdfOpts = host.exportFormat === 'pdf' || host.exportFormat === 'both';

    return `
      <section class="tdt-card">
        <div class="tdt-card-head">
          <h2 class="tdt-title">
            ${renderUiIcon('exportDoc', { size: 17 })}
            <span>Remontar Livro Traduzido em Arquivo Único</span>
          </h2>
          <span class="tdt-chip ${isPartial ? 'tdt-chip--warn' : 'tdt-chip--ok'}">
            ${done}/${total} blocos traduzidos
          </span>
        </div>

        ${isPartial ? `
          <div class="tdt-warn-box">
            <strong>Tradução parcial (${done} de ${total} blocos concluídos).</strong><br/>
            Você pode gerar uma prévia agora mesmo (blocos pendentes manterão o texto original) ou selecionar <strong>Traduzir</strong> na 2ª caixa para concluir o livro inteiro.
          </div>
        ` : ''}

        <div class="tdt-grid-2">
          <div class="tdt-field">
            <label for="tdt-exp-title">Título final do livro traduzido</label>
            <input type="text" id="tdt-exp-title" class="tdt-input" value="${host.escapeHtml(host.activeJob.translatedTitle || host.activeJob.title || '')}" placeholder="Título em português" ${host.exporting ? 'disabled' : ''} />
          </div>
          <div class="tdt-field">
            <label for="tdt-exp-author">Autor (opcional)</label>
            <input type="text" id="tdt-exp-author" class="tdt-input" value="${host.escapeHtml(host.activeJob.author || '')}" placeholder="Autor" ${host.exporting ? 'disabled' : ''} />
          </div>
          <div class="tdt-field">
            <label for="tdt-exp-format">Formato do arquivo único final</label>
            <select id="tdt-exp-format" class="tdt-select" ${host.exporting ? 'disabled' : ''}>
              <option value="epub" ${host.exportFormat === 'epub' ? 'selected' : ''}>EPUB único (com capa e Sumário interativo)</option>
              <option value="pdf" ${host.exportFormat === 'pdf' ? 'selected' : ''}>PDF diagramado de Livro Físico (2 passagens)</option>
              <option value="both" ${host.exportFormat === 'both' ? 'selected' : ''}>Ambos (gerar EPUB + PDF de Livro Físico)</option>
            </select>
          </div>
          <div class="tdt-field">
            <label for="tdt-exp-dir">Pasta de destino</label>
            <select id="tdt-exp-dir" class="tdt-select" ${host.exporting ? 'disabled' : ''}>
              <option value="exports" ${host.exportDirPreset === 'exports' ? 'selected' : ''}>EstudoBiblico/Exportacoes</option>
              <option value="library" ${host.exportDirPreset === 'library' ? 'selected' : ''}>EstudoBiblico/Modulos/Biblioteca</option>
              <option value="same" ${host.exportDirPreset === 'same' ? 'selected' : ''}>Mesma pasta do arquivo original</option>
            </select>
          </div>
        </div>

        ${needsPdfOpts ? `
          <div class="tdt-grid-2">
            <div class="tdt-field">
              <label for="tdt-exp-pdf-size">Formato da página do PDF</label>
              <select id="tdt-exp-pdf-size" class="tdt-select" ${host.exporting ? 'disabled' : ''}>
                <option value="14x21" ${host.exportPdfSize === '14x21' ? 'selected' : ''}>14 × 21 cm (Livro Brasileiro Padrão)</option>
                <option value="16x23" ${host.exportPdfSize === '16x23' ? 'selected' : ''}>16 × 23 cm (Acadêmico / Teológico)</option>
                <option value="a5" ${host.exportPdfSize === 'a5' ? 'selected' : ''}>A5 (14,8 × 21 cm)</option>
                <option value="12x18" ${host.exportPdfSize === '12x18' ? 'selected' : ''}>12 × 18 cm (Edição de Bolso)</option>
              </select>
            </div>
            <div class="tdt-field">
              <label for="tdt-exp-pdf-paper">Acabamento do papel no PDF</label>
              <select id="tdt-exp-pdf-paper" class="tdt-select" ${host.exporting ? 'disabled' : ''}>
                <option value="scanned" ${host.exportPdfPaper === 'scanned' ? 'selected' : ''}>Livro Físico Digitalizado (Creme + textura + lombada)</option>
                <option value="cream" ${host.exportPdfPaper === 'cream' ? 'selected' : ''}>Papel Pólen / Creme Editorial</option>
                <option value="white" ${host.exportPdfPaper === 'white' ? 'selected' : ''}>Papel Branco Editorial</option>
              </select>
            </div>
          </div>
        ` : ''}

        <button
          type="button"
          class="tdt-btn tdt-btn--primary"
          style="min-height:44px;font-size:14px;width:100%;"
          id="tdt-btn-export"
          ${host.exporting || host.running ? 'disabled' : ''}
        >
          ${host.exporting ? 'Remontando capítulos e gerando arquivo único...' : 'Gerar Arquivo Traduzido Agora'}
        </button>

        ${host.lastExportResult && host.lastExportResult.ok ? `
          <div class="tdt-success-box">
            <strong style="color:#1b5e20;">Livro traduzido remontado com sucesso!</strong>
            <div class="tdt-muted" style="color:var(--text-main);">
              <strong>Arquivo principal:</strong> ${host.escapeHtml(host.lastExportResult.fileName)}<br/>
              <strong>Capítulos:</strong> ${host.lastExportResult.chapterCount} • <strong>Tamanho:</strong> ${host.formatBytes(host.lastExportResult.sizeBytes)} • <strong>Tempo:</strong> ${((host.lastExportResult.elapsedMs || 0) / 1000).toFixed(1).replace('.', ',')}s<br/>
              ${host.lastExportResult.epubPath ? `<strong>EPUB:</strong> ${host.escapeHtml(host.lastExportResult.epubPath)}<br/>` : ''}
              ${host.lastExportResult.pdfPath ? `<strong>PDF (${host.lastExportResult.pdfPages} pág.):</strong> ${host.escapeHtml(host.lastExportResult.pdfPath)}<br/>` : ''}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="tdt-btn tdt-btn--primary" id="tdt-btn-open-explorer">
                Ver no Explorador de Arquivos
              </button>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderPickerHtml() {
    if (!host.pickerOpen) return '';
    const curNorm = host.normalizePathSimple(host.pickerPath).toLowerCase();
    return `
      <div class="tdt-picker-backdrop" id="tdt-picker-backdrop">
        <div class="tdt-picker-card">
          <div class="tdt-picker-head">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong>Selecionar PDF ou EPUB para traduzir</strong>
              <button type="button" class="tdt-btn tdt-btn--sm" data-tdt-picker-close="1">Fechar</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${host.PICKER_SHORTCUTS.map((sc) => {
                const isAct = host.normalizePathSimple(sc.path).toLowerCase() === curNorm;
                return `<button type="button" class="tdt-btn tdt-btn--sm${isAct ? ' tdt-btn--primary' : ''}" data-tdt-pick-nav="${host.escapeHtml(sc.path)}" aria-pressed="${isAct ? 'true' : 'false'}">${host.escapeHtml(sc.label)}</button>`;
              }).join('')}
            </div>
            <div class="tdt-muted" style="word-break:break-all;">${host.escapeHtml(host.pickerPath)}</div>
          </div>
          <div class="tdt-picker-list">
            ${host.pickerParent ? `
              <button type="button" class="tdt-picker-item" data-tdt-pick-nav="${host.escapeHtml(host.pickerParent)}">
                <span>&uarr; Voltar pasta anterior</span>
                <span class="tdt-muted">DIR</span>
              </button>
            ` : ''}
            ${host.pickerLoading ? '<div class="tdt-muted" style="padding:14px;text-align:center;">Carregando pasta...</div>' : ''}
            ${!host.pickerLoading && !host.pickerEntries.length ? '<div class="tdt-muted" style="padding:14px;text-align:center;">Nenhuma pasta ou arquivo PDF/EPUB encontrado aqui.</div>' : ''}
            ${!host.pickerLoading ? host.pickerEntries.map((e) => `
              <button
                type="button"
                class="tdt-picker-item"
                ${e.isDirectory ? `data-tdt-pick-nav="${host.escapeHtml(e.path)}"` : `data-tdt-pick-file="${host.escapeHtml(e.path)}"`}
              >
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${e.isDirectory ? '' : (e.isEpub ? '' : '')}${host.escapeHtml(e.name)}
                </span>
                <span class="tdt-muted">${e.isDirectory ? 'Pasta' : host.formatBytes(e.sizeBytes)}</span>
              </button>
            `).join('') : ''}
          </div>
        </div>
      </div>
    `;
  }

  return { renderAiStatusBannerHtml, renderSetupStepHtml, renderInspectedChunkHtml, renderTranslateStepHtml, renderExportStepHtml, renderPickerHtml };
}
