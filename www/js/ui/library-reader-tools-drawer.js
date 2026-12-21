/**
 * Painéis auxiliares do leitor da Biblioteca (v6.1):
 * - Busca interna em PDF (cache SQLite off-line + indexação local em 2º plano, sem IA)
 * - Busca interna em EPUB
 * - Ajustes de leitura de PDF (Paginado/Contínuo, Zoom, Filtro de cor, Camada selecionável,
 *   Ir para página e etapas 1-3: folha dupla girada, páginas duplas e OCR nativo)
 * - Ajustes de aparência do EPUB (Paginado/Contínuo, Fonte, Família, Espaçamento, Justificado)
 */

import { store } from '../core/store.js';
import {
  updateLibraryPrefs,
  searchInEpubBook
} from '../formats/library-service.js';
import {
  isPdfGeometryAvailable,
  searchPdfText,
  getPdfTextCacheStats,
  auditPdfOffline,
  splitDoublePagesToNewPdf,
  correctPdfLocally,
  getEffectivePdfOutputDir,
  indexPdfBookForSearchWithControls
} from '../formats/library-pdf-ocr-service.js';
import { renderUiIcon } from './ui-icons.js';
import { sanitizeUserMessage } from '../core/user-facing-error.js';
import {
  classifyPdfAudit,
  mergeOutputAuditIntoSummary
} from '../formats/pdf/library-pdf-layout-classification.js';

import { openLibraryManualFixEditor } from './library-manual-fix-editor.js';
import {
  invalidateCorrectedBooksCountCache
} from '../formats/pdf/library-pdf-ocr-audit-engine.js';

// Mensagem do nativo/ponte só vai para a tela saneada (pt-BR intacta,
// exceção crua vira explicação em pt-BR; detalhe só no console).
function toastError(onToast, err, fallback) {
  onToast(sanitizeUserMessage(err, { fallback }));
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumberPt(n) {
  const num = Number(n) || 0;
  try {
    return num.toLocaleString('pt-BR');
  } catch (err) {
    return String(num);
  }
}

// ============================================================================
// 1. PAINEL DE BUSCA EM PDF (OFF-LINE + INDEXAÇÃO LOCAL 0 TOKENS)
// ============================================================================

export function renderPdfSearchDrawer({
  hostEl,
  book,
  pdfPageCount,
  searchState,
  onJumpToHit,
  onClearHighlights,
  onIndexCompleted,
  onRerenderDrawer,
  onClose,
  onToast
}) {
  if (!hostEl || !book) return;
  const geomOk = isPdfGeometryAvailable();
  const totalPages = Math.max(1, Number(pdfPageCount) || 1);
  const cachedPages = Number(searchState.cachedPages) || 0;
  const failedPages = Number(searchState.failedPages) || 0;
  const hits = Array.isArray(searchState.hits) ? searchState.hits : [];
  const pctIdx = Math.min(100, Math.round((cachedPages / totalPages) * 100));

  hostEl.innerHTML = `
    <aside class="lib-reader-drawer">
      <div class="lib-reader-drawer-head">
        <strong>Buscar neste PDF</strong>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar busca">
          ${renderUiIcon('close', { size: 15 })}
        </button>
      </div>
      <div class="lib-reader-drawer-body">
        ${!geomOk ? `
          <div class="lib-ai-alert">
            A busca e seleção de texto em PDF está disponível apenas no aplicativo Android compilado.
          </div>
        ` : `
          <form id="lib-pdf-search-form" style="display:flex;gap:6px;">
            <input
              type="search"
              class="lib-search-input"
              id="lib-pdf-search-inp"
              placeholder="Palavra ou trecho..."
              value="${escapeHtml(searchState.query || '')}"
              autocomplete="off"
              style="min-height:36px;"
            />
            <button type="submit" class="lib-btn lib-btn--primary" ${searchState.busy ? 'disabled' : ''}>
              ${searchState.busy ? '...' : 'Ir'}
            </button>
          </form>

          <div class="lib-backup-card" style="padding:9px 10px;gap:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12.2px;">
              <strong>Índice local off-line (sem IA)</strong>
              <span>${formatNumberPt(cachedPages)} / ${formatNumberPt(totalPages)} págs. (${pctIdx}%)</span>
            </div>
            <div class="lib-shelf-progress-bar" style="height:5px;">
              <div class="lib-shelf-progress-fill" style="width:${pctIdx}%;"></div>
            </div>
            ${searchState.indexing ? `
              <div style="font-size:12px;color:var(--accent);font-weight:600;">
                ${escapeHtml(searchState.indexStatus || 'Indexando páginas em 2º plano...')}
              </div>
            ` : `
              <div style="font-size:11.8px;color:var(--text-muted);line-height:1.4;">
                ${cachedPages >= totalPages
                  ? 'Todas as páginas já estão prontas para pesquisa e seleção.'
                  : 'Páginas abertas são indexadas automaticamente. Para pesquisar no livro inteiro, toque abaixo.'}
                ${failedPages > 0 ? `<br/><strong style="color:#b45309;">${failedPages} pág. sem leitura off-line</strong> (para correção local ou edição manual no Organizador).` : ''}
              </div>
            `}
            <div class="lib-toolbar-row" style="gap:6px;">
              <button
                type="button"
                class="lib-btn lib-btn--soft lib-btn--sm"
                id="lib-pdf-index-all"
                ${searchState.indexing ? 'disabled' : ''}
              >
                ${searchState.indexing
                  ? 'Indexando em 2º plano...'
                  : (cachedPages >= totalPages ? 'Reverificar índice off-line' : 'Indexar PDF inteiro (OCR off-line)')}
              </button>
              ${searchState.activeHighlightQuery ? `
                <button type="button" class="lib-btn lib-btn--sm" id="lib-pdf-clear-hl">Limpar destaque</button>
              ` : ''}
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:7px;">
            ${searchState.busy
              ? '<p style="font-size:13px;color:var(--text-muted);">Pesquisando páginas indexadas...</p>'
              : (hits.length
                ? `
                  <div style="font-size:12px;font-weight:700;color:var(--text-muted);">
                    ${hits.length} ${Number(hits.length)===1?'página':'páginas'} encontrada(s) para "${escapeHtml(searchState.query)}"
                  </div>
                  ${hits.map((h, idx) => `
                    <button type="button" class="lib-search-hit${searchState.activeHitIdx === idx ? ' is-active' : ''}" data-pdf-hit-idx="${idx}">
                      <span class="lib-search-hit-ch">
                        Página ${h.pageNumber} • ${h.matchCount || 1} ocorrência(s)
                        ${h.method === 'ocr' || h.method === 'ai' ? ' (OCR local)' : ''}
                      </span>
                      <span class="lib-search-hit-snip">${escapeHtml(h.snippet || '')}</span>
                    </button>
                  `).join('')}
                `
                : (searchState.query
                  ? `<p style="font-size:13px;color:var(--text-muted);">Nenhuma ocorrência nas ${formatNumberPt(cachedPages)} ${Number(formatNumberPt(cachedPages))===1?'página':'páginas'} indexadas.${cachedPages < totalPages ? ' Toque em "Indexar PDF inteiro" para varrer o livro completo.' : ''}</p>`
                  : '<p style="font-size:13px;color:var(--text-muted);">Digite pelo menos 2 letras para pesquisar no texto digital e no OCR local deste PDF.</p>'))}
          </div>
        `}
      </div>
    </aside>
  `;

  hostEl.querySelector('#lib-drw-close')?.addEventListener('click', onClose);

  // Atualiza contagem de páginas em cache silenciosamente na primeira abertura
  if (geomOk && !searchState.statsLoaded && !searchState.indexing) {
    searchState.statsLoaded = true;
    getPdfTextCacheStats(book.path)
      .then((st) => {
        if (!st || !st.ok) return;
        searchState.cachedPages = Number(st.totalCachedPages) || 0;
        searchState.failedPages = Number(st.failedPages) || 0;
        onRerenderDrawer();
      })
      .catch(() => {});
  }

  hostEl.querySelector('#lib-pdf-search-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const inp = hostEl.querySelector('#lib-pdf-search-inp');
    const q = inp ? inp.value.trim() : '';
    searchState.query = q;
    if (q.length < 2) {
      onToast('Digite pelo menos 2 letras para pesquisar.');
      return;
    }

    searchState.busy = true;
    searchState.activeHitIdx = -1;
    onRerenderDrawer();

    try {
      const res = await searchPdfText(book.path, q, { maxResults: 80 });
      searchState.hits = Array.isArray(res && res.hits) ? res.hits : [];
      searchState.cachedPages = Number(res && res.totalCachedPages) || searchState.cachedPages;
      searchState.failedPages = Number(res && res.failedPages) || 0;
      searchState.activeHighlightQuery = q;
    } catch (err) {
      searchState.hits = [];
      toastError(onToast, err,
        'Falha ao pesquisar neste PDF. Tente de novo; se repetir, indexe o PDF off-line nesta gaveta.');
    } finally {
      searchState.busy = false;
      onRerenderDrawer();
    }
  });

  hostEl.querySelector('#lib-pdf-clear-hl')?.addEventListener('click', () => {
    searchState.activeHighlightQuery = '';
    searchState.activeHitIdx = -1;
    if (typeof onClearHighlights === 'function') onClearHighlights();
    onRerenderDrawer();
  });

  hostEl.querySelector('#lib-pdf-index-all')?.addEventListener('click', async () => {
    if (searchState.indexing) return;
    searchState.indexing = true;
    searchState.indexStatus = 'Preparando leitura do texto digital (sem OCR pelo tablet)...';
    onRerenderDrawer();
    onToast('Indexação do texto digital iniciada (tudo local, sem IA). Páginas escaneadas sem texto ficam para a correção local no Organizador.');

    try {
      const res = await indexPdfBookForSearchWithControls(book.path, {
        bookTitle: book.title || book.fileName || 'PDF',
        totalPages,
        useOcrFallback: false,
        onStep: (st) => {
          searchState.cachedPages = Math.max(searchState.cachedPages, Number(st.donePages) || 0);
          searchState.failedPages = Number(st.failedPages) || 0;
          searchState.indexStatus = `Págs. ${st.startPage}–${st.endPage} de ${st.pageCount} (Dig: ${st.digitalPages} • OCR: ${st.ocrPages})`;
          onRerenderDrawer();
        }
      });
      searchState.cachedPages = Number(res && res.pageCount) || totalPages;
      searchState.failedPages = Number(res && res.failedPages) || 0;
      searchState.indexStatus = '';
      onToast(sanitizeUserMessage(res && res.summary, {
        fallback: 'PDF indexado off-line com sucesso.'
      }));
      if (typeof onIndexCompleted === 'function') onIndexCompleted(res);

      // Se já havia consulta digitada, refaz a busca automaticamente no índice completo
      if (searchState.query && searchState.query.length >= 2) {
        const sr = await searchPdfText(book.path, searchState.query, { maxResults: 80 }).catch(() => null);
        if (sr && Array.isArray(sr.hits)) {
          searchState.hits = sr.hits;
          searchState.activeHighlightQuery = searchState.query;
        }
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        onToast('Indexação off-line interrompida. As páginas já lidas ficaram salvas.');
      } else {
        toastError(onToast, err,
          'Falha na indexação off-line do PDF. Tente de novo; se repetir, verifique se o PDF abre no leitor.');
      }
    } finally {
      searchState.indexing = false;
      searchState.indexStatus = '';
      onRerenderDrawer();
    }
  });

  hostEl.querySelectorAll('[data-pdf-hit-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-pdf-hit-idx'));
      const hit = hits[idx];
      if (!hit) return;
      searchState.activeHitIdx = idx;
      searchState.activeHighlightQuery = searchState.query;
      if (typeof onJumpToHit === 'function') {
        onJumpToHit(hit, idx);
      }
    });
  });
}

// ============================================================================
// 2. PAINEL DE BUSCA EM EPUB
// ============================================================================

export function renderEpubSearchDrawer({
  hostEl,
  book,
  searchState,
  onJumpChapter,
  onRerenderDrawer,
  onClose,
  onToast
}) {
  if (!hostEl || !book) return;
  const hits = Array.isArray(searchState.hits) ? searchState.hits : [];

  hostEl.innerHTML = `
    <aside class="lib-reader-drawer">
      <div class="lib-reader-drawer-head">
        <strong>Buscar neste EPUB</strong>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar busca">
          ${renderUiIcon('close', { size: 15 })}
        </button>
      </div>
      <div class="lib-reader-drawer-body">
        <form id="lib-epub-search-form" style="display:flex;gap:6px;">
          <input
            type="search"
            class="lib-search-input"
            id="lib-epub-search-inp"
            placeholder="Palavra ou trecho..."
            value="${escapeHtml(searchState.query || '')}"
            autocomplete="off"
            style="min-height:36px;"
          />
          <button type="submit" class="lib-btn lib-btn--primary" ${searchState.busy ? 'disabled' : ''}>
            ${searchState.busy ? '...' : 'Ir'}
          </button>
        </form>
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${searchState.busy
            ? '<p style="font-size:13px;color:var(--text-muted);">Pesquisando capítulos...</p>'
            : (hits.length
              ? hits.map((h) => `
                  <button type="button" class="lib-search-hit" data-hit-ch="${h.chapterIndex}">
                    <span class="lib-search-hit-ch">${escapeHtml(h.chapterTitle || `Capítulo ${h.chapterIndex + 1}`)}</span>
                    <span class="lib-search-hit-snip">${escapeHtml(h.snippet || '')}</span>
                  </button>
                `).join('')
              : (searchState.query
                ? '<p style="font-size:13px;color:var(--text-muted);">Nenhuma ocorrência encontrada.</p>'
                : '<p style="font-size:13px;color:var(--text-muted);">Digite pelo menos 2 letras para procurar em todos os capítulos.</p>'))}
        </div>
      </div>
    </aside>
  `;

  hostEl.querySelector('#lib-drw-close')?.addEventListener('click', onClose);
  hostEl.querySelector('#lib-epub-search-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const inp = hostEl.querySelector('#lib-epub-search-inp');
    searchState.query = inp ? inp.value.trim() : '';
    if (searchState.query.length < 2) {
      onToast('Digite pelo menos 2 letras.');
      return;
    }
    searchState.busy = true;
    onRerenderDrawer();
    try {
      const res = await searchInEpubBook(book.path, searchState.query, { maxResults: 50 });
      searchState.hits = Array.isArray(res && res.hits) ? res.hits : [];
    } catch (err) {
      searchState.hits = [];
      toastError(onToast, err, 'Erro na busca interna deste livro. Tente de novo.');
    } finally {
      searchState.busy = false;
      onRerenderDrawer();
    }
  });

  hostEl.querySelectorAll('[data-hit-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-hit-ch'));
      onClose();
      if (typeof onJumpChapter === 'function') onJumpChapter(idx);
    });
  });
}

// ============================================================================
// 3. PAINEL DE AJUSTES DE LEITURA (PDF & EPUB + SEPARADOR DE PÁGINAS DUPLAS)
// ============================================================================

export function renderReaderDisplayDrawer({
  hostEl,
  isPdf,
  book,
  prefs,
  pdfPageCount,
  pdfPageIndex,
  spreadState,
  onPrefsChanged,
  onApplyPdfZoom,
  onApplyPdfVisualMode,
  onChangeScrollMode,
  onTogglePdfTextLayer,
  onToggleBibleRefMarks,
  onJumpPdfPage,
  onApplyEpubVisuals,
  onTogglePin,
  onOpenNewSplitBook,
  onRerenderDrawer,
  onClose,
  onToast
}) {
  if (!hostEl) return;

  if (isPdf) {
    const modes = [
      { id: 'auto', label: 'Auto (tema)' },
      { id: 'original', label: 'Original' },
      { id: 'sepia', label: 'Sépia' },
      { id: 'night', label: 'Noturno' }
    ];
    const geomOk = isPdfGeometryAvailable();
    const audit = spreadState.audit;
    const auditCls = audit ? classifyPdfAudit(book, audit) : null;
    const splitRes = spreadState.lastSplitResult;

    hostEl.innerHTML = `
      <aside class="lib-reader-drawer">
        <div class="lib-reader-drawer-head">
          <strong>Ajustes do PDF</strong>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar ajustes">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <div class="lib-reader-drawer-body">
          <div class="lib-field">
            <span class="lib-field-label">Modo de navegação</span>
            <div class="lib-toolbar-row">
              <button type="button" class="lib-chip${prefs.pdfScrollMode !== 'continuous' ? ' is-active' : ''}" data-pdf-smode="paged">
                Paginado (arrastar)
              </button>
              <button type="button" class="lib-chip${prefs.pdfScrollMode === 'continuous' ? ' is-active' : ''}" data-pdf-smode="continuous">
                Contínuo (rolar)
              </button>
            </div>
            <span style="font-size:11.6px;color:var(--text-muted);line-height:1.35;">
              Use 2 dedos em pinça na tela para dar ou tirar zoom a qualquer momento.
            </span>
          </div>

          <div class="lib-field">
            <span class="lib-field-label">Zoom (${Math.round(prefs.pdfZoom * 100)}%)</span>
            <div class="lib-toolbar-row">
              <button type="button" class="lib-btn" id="lib-pdf-z-out" aria-label="Diminuir zoom">-</button>
              <button type="button" class="lib-btn" id="lib-pdf-z-fit" aria-label="Zoom em 100%">100%</button>
              <button type="button" class="lib-btn" id="lib-pdf-z-in" aria-label="Aumentar zoom">+</button>
            </div>
          </div>

          <div class="lib-field">
            <span class="lib-field-label">Filtro de cor da página</span>
            <div class="lib-toolbar-row">
              ${modes.map((m) => `
                <button type="button" class="lib-chip${prefs.pdfVisualMode === m.id ? ' is-active' : ''}" data-pdf-vmode="${m.id}">
                  ${m.label}
                </button>
              `).join('')}
            </div>
          </div>

          <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
            <input type="checkbox" id="lib-pdf-textlayer-chk" ${prefs.pdfTextLayerEnabled !== false ? 'checked' : ''} />
            <span>Texto selecionável e pesquisável (PDF/OCR off-line)</span>
          </label>

          <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
            <input type="checkbox" id="lib-bref-marks-chk" ${prefs.bibleRefMarksVisible === true ? 'checked' : ''} />
            <span>Mostrar marcação das passagens clicáveis</span>
          </label>
          <span style="font-size:11.6px;color:var(--text-muted);line-height:1.35;">
            Desligado, a passagem continua clicável, sem o risco verde por cima do texto.
          </span>

          <div class="lib-field">
            <span class="lib-field-label">Ir para página (1 a ${Math.max(1, pdfPageCount)})</span>
            <form id="lib-pdf-jump-form" style="display:flex;gap:6px;">
              <input type="number" min="1" max="${Math.max(1, pdfPageCount)}" value="${pdfPageIndex + 1}" class="lib-search-input" id="lib-pdf-jump-inp" style="min-height:36px;" />
              <button type="submit" class="lib-btn lib-btn--primary">Ir</button>
            </form>
          </div>

          ${geomOk ? `
            <div class="lib-backup-card" style="padding:10px;gap:7px;">
              <div style="font-size:12.6px;font-weight:700;">Etapas 1-3: folha girada, duplas e OCR</div>
              <div style="font-size:12px;color:var(--text-muted);line-height:1.4;">
                ${spreadState.checking
                  ? 'Verificando na ordem: 1) folha dupla girada, 2) páginas duplas, 3) OCR nativo...'
                  : (audit
                    ? (auditCls.rotatedSpreadPagesCount > 0
                      ? `<strong>Etapa 1:</strong> ${auditCls.rotatedSpreadPagesCount} ${Number(auditCls.rotatedSpreadPagesCount)===1?'folha':'folhas'} dupla(s) girada(s) na vertical. Primeiro girar para a orientação de leitura; depois separar esquerda/direita.`
                      : auditCls.normalSpreadPagesCount > 0
                        ? `<strong>Etapa 2:</strong> ${auditCls.normalSpreadPagesCount} ${Number(auditCls.normalSpreadPagesCount)===1?'folha':'folhas'} dupla(s) deitada(s) confirmada(s) em ${audit.pageCount} folhas.`
                        : auditCls.uncertainSpreadPagesCount > 0
                          ? `${auditCls.uncertainSpreadPagesCount} ${Number(auditCls.uncertainSpreadPagesCount)===1?'folha':'folhas'} possivelmente dupla(s) sem confirmação segura (dúvida). Não será cortada automaticamente${auditCls.manualEligible ? '; use a edição manual abaixo para marcar a folha e a calha você mesmo' : '; a correção local no Organizador tenta primeiro e, persistindo a dúvida, libera a edição manual'}.`
                          : auditCls.singleVerticalPagesCount > 0
                            ? `${auditCls.singleVerticalPagesCount} ${Number(auditCls.singleVerticalPagesCount)===1?'página':'páginas'} simples com texto na vertical. Não entra na etapa 1 e não é virada/cortada automaticamente.`
                            : auditCls.pendingLayoutCheck
                              ? 'Este livro foi analisado com a lógica antiga. Reverifique as etapas 1-3 para confirmar folha girada, duplas e OCR nativo, nesta ordem.'
                              : 'Nenhuma folha dupla detectada. A etapa 3 confere o OCR/texto nativo por último.')
                    : 'A verificação das etapas 1 a 3 é automática e local, sem IA. A formatação original é preservada.')}
                ${auditCls && auditCls.needsLocalText ? `<br/><strong>Etapa 3:</strong> ${auditCls.missingTextLayer
                  ? 'a última saída ficou sem camada de texto'
                  : 'falta texto/OCR neste livro'} — separar duplas sozinho gera correção <strong>parcial</strong> sem OCR; a correção completa 1→2→3 fica no Organizador (OCR &amp; PDFs Off-line).` : ''}
                ${auditCls && auditCls.partialCorrection ? '<br/><strong>Correção parcial anterior:</strong> ainda não está pronto e o original continua visível.' : ''}
              </div>
              ${auditCls && auditCls.hasSpreadPages ? `
                <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-muted);">
                  <input type="checkbox" id="lib-pdf-rtl" ${spreadState.rightToLeft ? 'checked' : ''} />
                  Livro hebraico (direita → esquerda)
                </label>
              ` : ''}
              <div class="lib-toolbar-row" style="gap:6px;">
                ${auditCls && auditCls.separatorQueue ? `
                  <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-pdf-split-btn" ${spreadState.splitting ? 'disabled' : ''}>
                    ${spreadState.splitting ? 'Corrigindo localmente...' : (auditCls.needsLocalText ? 'Corrigir localmente (1-3)' : (auditCls.hasSpreadPages ? 'Separar duplas confirmadas' : 'Revalidar folha duvidosa'))}
                  </button>
                ` : ''}
                ${auditCls && auditCls.manualEligible ? `
                  <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-pdf-manual-btn" ${spreadState.splitting ? 'disabled' : ''}
                    title="Recurso manual, para depois da tentativa automática: marcar folha, calha ou regiões de texto com o dedo/caneta e corrigir localmente, sem IA">
                    Editar manualmente
                  </button>
                ` : ''}
                <button type="button" class="lib-btn lib-btn--sm" id="lib-pdf-recheck-btn" ${spreadState.checking ? 'disabled' : ''}>
                  Reverificar etapas 1-3
                </button>
              </div>
              ${spreadState.splitting && spreadState.splitProgress ? `
                <div id="lib-pdf-split-progress" style="font-size:12px;color:var(--text-muted);line-height:1.4;overflow-wrap:anywhere;">${escapeHtml(spreadState.splitProgress)}</div>
              ` : ''}

              ${splitRes && (splitRes.created || splitRes.keptPreviousBetter) ? `
                <div style="padding:8px;border-radius:7px;border:1px solid var(--accent);background:var(--accent-soft);font-size:12px;line-height:1.4;display:flex;flex-direction:column;gap:6px;">
                  <div style="overflow-wrap:anywhere;">
                    <strong>${splitRes.keptPreviousBetter
                      ? 'Versão anterior melhor mantida (a nova, pior, foi descartada):'
                      : (splitRes.partial ? 'Novo PDF salvo — correção parcial, ainda não está pronto:' : 'Novo PDF salvo (correção completa):')}</strong> ${escapeHtml(splitRes.fileName || '')}<br/>
                    ${escapeHtml(sanitizeUserMessage(splitRes.noteMessage || splitRes.message, { fallback: splitRes.partial ? 'Correção parcial — ainda não está pronto. O original continua visível.' : 'Correção completa: o livro passou nas etapas 1 a 3.', emptyFallback: '' }))}
                  </div>
                  ${!splitRes.keptPreviousBetter && splitRes.registeredBook && typeof onOpenNewSplitBook === 'function' ? `
                    <div>
                      <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-pdf-open-split">
                        Abrir novo PDF agora
                      </button>
                    </div>
                  ` : ''}
                </div>
              ` : ''}
            </div>
          ` : ''}

          <div class="lib-field">
            <span class="lib-field-label">Ações rápidas</span>
            <div class="lib-toolbar-row">
              <button type="button" class="lib-btn${book.isPinned ? ' lib-btn--soft' : ''}" id="lib-rd-pin-btn">
                ${book.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}
              </button>
            </div>
          </div>
        </div>
      </aside>
    `;

    hostEl.querySelector('#lib-drw-close')?.addEventListener('click', onClose);

    // Audita páginas duplas automaticamente na primeira abertura dos Ajustes
    if (geomOk && !spreadState.audit && !spreadState.checking) {
      spreadState.checking = true;
      onRerenderDrawer();
      auditPdfOffline(book.path, { forceRefresh: false })
        .then((res) => { spreadState.audit = res || null; })
        .catch(() => { spreadState.audit = null; })
        .finally(() => {
          spreadState.checking = false;
          onRerenderDrawer();
        });
    }

    hostEl.querySelectorAll('[data-pdf-smode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-pdf-smode') === 'continuous' ? 'continuous' : 'paged';
        if (mode === prefs.pdfScrollMode) return;
        const nextPrefs = updateLibraryPrefs({ pdfScrollMode: mode });
        onPrefsChanged(nextPrefs);
        onChangeScrollMode(mode);
        onRerenderDrawer();
      });
    });

    hostEl.querySelector('#lib-pdf-z-out')?.addEventListener('click', () => {
      onApplyPdfZoom(Number((prefs.pdfZoom - 0.15).toFixed(2)));
    });
    hostEl.querySelector('#lib-pdf-z-fit')?.addEventListener('click', () => onApplyPdfZoom(1.0));
    hostEl.querySelector('#lib-pdf-z-in')?.addEventListener('click', () => {
      onApplyPdfZoom(Number((prefs.pdfZoom + 0.15).toFixed(2)));
    });

    hostEl.querySelectorAll('[data-pdf-vmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vmode = btn.getAttribute('data-pdf-vmode') || 'auto';
        const nextPrefs = updateLibraryPrefs({ pdfVisualMode: vmode });
        onPrefsChanged(nextPrefs);
        onApplyPdfVisualMode(vmode);
        onRerenderDrawer();
      });
    });

    hostEl.querySelector('#lib-pdf-textlayer-chk')?.addEventListener('change', (ev) => {
      const enabled = Boolean(ev.target.checked);
      const nextPrefs = updateLibraryPrefs({ pdfTextLayerEnabled: enabled });
      onPrefsChanged(nextPrefs);
      onTogglePdfTextLayer(enabled);
    });

    hostEl.querySelector('#lib-bref-marks-chk')?.addEventListener('change', (ev) => {
      const visible = Boolean(ev.target.checked);
      const nextPrefs = updateLibraryPrefs({ bibleRefMarksVisible: visible });
      onPrefsChanged(nextPrefs);
      if (typeof onToggleBibleRefMarks === 'function') onToggleBibleRefMarks(visible);
    });

    hostEl.querySelector('#lib-pdf-jump-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = hostEl.querySelector('#lib-pdf-jump-inp');
      const num = Number(inp ? inp.value : 1);
      if (Number.isFinite(num) && num >= 1) {
        onClose();
        onJumpPdfPage(num - 1);
      }
    });

    hostEl.querySelector('#lib-pdf-rtl')?.addEventListener('change', (ev) => {
      spreadState.rightToLeft = Boolean(ev.target.checked);
    });

    hostEl.querySelector('#lib-pdf-recheck-btn')?.addEventListener('click', async () => {
      if (spreadState.checking) return;
      spreadState.checking = true;
      onRerenderDrawer();
      try {
        spreadState.audit = await auditPdfOffline(book.path, { forceRefresh: true });
      } catch (err) {
        toastError(onToast, err,
          'Falha ao reverificar as etapas 1 a 3. Tente de novo; o livro não foi alterado.');
      } finally {
        spreadState.checking = false;
        onRerenderDrawer();
      }
    });

    hostEl.querySelector('#lib-pdf-split-btn')?.addEventListener('click', async () => {
      if (spreadState.splitting) return;
      spreadState.splitting = true;
      spreadState.splitProgress = '';
      onRerenderDrawer();
      const onProgress = (data) => {
        const stage = sanitizeUserMessage(
          data && (data.stage || data.message || data.detail),
          { fallback: 'processando uma folha deste livro', emptyFallback: '' });
        const attempt = Math.trunc(Number(data && (data.attempt ??
          data.attemptNumber ?? data.currentAttempt ??
          data.attemptsUsed)) || 0);
        const maxAttempts = Math.trunc(Number(data && (data.maxAttempts ??
          data.attemptsTotal ?? data.totalAttempts)) || 0);
        const text = /tentativa\s+\d+/i.test(stage) || attempt <= 0
          ? stage
          : `Tentativa ${attempt}${maxAttempts > 0 ? ` de ${maxAttempts}` : ''}: ${stage}`;
        const shortText = text.length > 220
          ? `${text.slice(0, 217).trimEnd()}…` : text;
        if (shortText && shortText !== spreadState.splitProgress) {
          const firstProgress = !spreadState.splitProgress;
          spreadState.splitProgress = shortText;
          // Atualiza só o texto: redesenhar a gaveta a cada página
          // perde rolagem/foco e pode travar com relato longo.
          const progressEl = hostEl.querySelector('#lib-pdf-split-progress');
          if (progressEl && !firstProgress) {
            progressEl.textContent = shortText;
          } else {
            onRerenderDrawer();
          }
        }
      };
      try {
        const clsBefore = classifyPdfAudit(book, spreadState.audit || null);
        // Sem texto, separar sozinho gerava PDF sem camada de texto:
        // aqui também faz 1→2→3 completa (OCR local incluído).
        const needsText = Boolean(clsBefore.needsLocalText || clsBefore.missingTextLayer);
        const res = needsText
          ? await correctPdfLocally(book, {
            rightToLeft: Boolean(spreadState.rightToLeft),
            outputDir: getEffectivePdfOutputDir(),
            categoryPath: book.categoryPath || '',
            needsOcr: true,
            ocrStatus: clsBefore.ocrStatus,
            expectedSpreadSheets: clsBefore.spreadPagesCount,
            expectedRotatedSheets: clsBefore.rotatedSpreadPagesCount,
            onProgress
          })
          : await splitDoublePagesToNewPdf(book.path, {
          rightToLeft: Boolean(spreadState.rightToLeft),
          outputDir: getEffectivePdfOutputDir(),
          categoryPath: book.categoryPath || '',
          // Etapa 3 obrigatória sem texto: separador sozinho é parcial.
          needsOcr: Boolean(clsBefore.needsLocalText || clsBefore.missingTextLayer),
          ocrStatus: clsBefore.ocrStatus,
          expectedSpreadSheets: clsBefore.spreadPagesCount,
          expectedRotatedSheets: clsBefore.rotatedSpreadPagesCount,
          onProgress
        });
        // Reauditoria do PDF gerado: pendência na saída rebaixa a
        // parcial. Se o nativo já mediu a saída real (paisagem/texto/
        // sem texto) ou manteve a anterior melhor, reverificar seria
        // outra medição da mesma saída, sem somar contagem.
        const alreadyMeasured = res && res.correctionSummary &&
          res.correctionSummary.remainingLandscapePages !== null &&
          res.correctionSummary.remainingLandscapePages !== undefined &&
          res.correctionSummary.textLayerPages !== null &&
          res.correctionSummary.textLayerPages !== undefined &&
          res.correctionSummary.pagesWithoutText !== null &&
          res.correctionSummary.pagesWithoutText !== undefined;
        if (res && res.created && !res.keptPreviousBetter &&
            !alreadyMeasured && res.correctionSummary) {
          const outputPath = String(res.outputPath ||
            (res.registeredBook && res.registeredBook.path) || '');
          if (outputPath) {
            try {
              const outputAudit = await auditPdfOffline(outputPath, { forceRefresh: true });
              const merged = mergeOutputAuditIntoSummary(
                res.correctionSummary, outputAudit, {});
              if (merged !== res.correctionSummary) {
                res.correctionSummary = merged;
                res.complete = merged.complete;
                res.partial = merged.partial;
                res.ok = merged.complete;
                res.remainingSpreadSheets = merged.remainingSpreadSheets;
                res.uncertainSpreadPages = merged.uncertainSpreadPages;
                res.textLayerPages = merged.textLayerPages;
                res.manualEligible = merged.manualEligible;
                res.attemptsUsed = merged.attemptsUsed;
                res.attemptsReport = merged.attemptsReport;
                res.replacedPreviousCount = merged.replacedPreviousCount;
                res.previousDeletionFailures =
                  merged.previousDeletionFailures;
                res.message = merged.report;
                res.shortMessage = merged.shortReport;
                res.noteMessage = merged.noteReport;
                res.logHeadline = merged.logHeadline;
                res.remainingLandscapePages =
                  merged.remainingLandscapePages;
                res.pagesWithoutText = merged.pagesWithoutText;
              }
            } catch (auditErr) {
              // Reverificação sem resposta não inventa sucesso: vale o
              // veredito com contagens já calculado pelo serviço.
            }
          }
        }
        spreadState.lastSplitResult = res || null;
        if (res && res.created && !res.keptPreviousBetter) {
          invalidateCorrectedBooksCountCache();
        }
        if (res && res.keptPreviousBetter) {
          // Nada foi substituído: auditoria/filas ficam como estavam,
          // só a nota registra a anterior melhor mantida.
          spreadState.audit = {
            ...(spreadState.audit || {}),
            note: sanitizeUserMessage(res.noteMessage || res.shortMessage, {
              fallback: 'Versão anterior melhor mantida; a nova, pior, foi descartada.',
              emptyFallback: ''
            })
          };
        } else if (res && res.created) {
          const remaining = Number(res.remainingSpreadSheets) || 0;
          const remainingRotated = Math.min(
            remaining, Number(res.remainingRotatedSheets) || 0);
          spreadState.audit = {
            ...(spreadState.audit || {}),
            // Parcial não zera pendência: restantes/dúvida/etapa 3 ficam.
            hasSpreadPages: remaining > 0,
            spreadPagesCount: remaining,
            normalSpreadPagesCount: Math.max(0, remaining - remainingRotated),
            rotatedSpreadPagesCount: remainingRotated,
            needsRotation: remainingRotated > 0,
            uncertainSpreadPagesCount: Number(res.uncertainSpreadPages) || 0,
            singleVerticalPagesCount: Number(res.singleVerticalPages) || 0,
            complete: Boolean(res.complete),
            partial: Boolean(res.partial),
            remainingSpreadSheets: remaining,
            remainingRotatedSheets: remainingRotated,
            remainingLandscapePages: res.remainingLandscapePages ?? null,
            pagesWithoutText: res.pagesWithoutText ?? null,
            textLayerPages: res.textLayerPages ?? null,
            manualEligible: Boolean(res.manualEligible),
            algorithmAttempted: true,
            localLastResult: res.complete ? 'completed' : 'partial',
            attemptsUsed: Number(res.attemptsUsed) || 0,
            replacedPreviousCount: Number(res.replacedPreviousCount) || 0,
            previousDeletionFailures: Array.isArray(
              res.previousDeletionFailures)
              ? res.previousDeletionFailures : [],
            note: sanitizeUserMessage(res.noteMessage || res.message, {
              fallback: 'Correção parcial — ainda não está pronto. O original continua visível.',
              emptyFallback: ''
            })
          };
        }
        // Toast curto; o relato completo (tentativas, contagens e
        // exclusão do anterior) fica na caixa acima, sem repetir.
        onToast(sanitizeUserMessage(res && (res.shortMessage || res.message), {
          fallback: res && res.partial
            ? 'Correção parcial — ainda não está pronto. O original continua visível.'
            : 'O separador não criou um novo PDF neste livro. Tente de novo; se repetir, use Editar manualmente.'
        }));
      } catch (err) {
        // Estado preservado: auditoria, resultado anterior e livro
        // ficam como estavam; só o aviso em pt-BR com próximo passo.
        toastError(onToast, err,
          'Falha ao separar páginas duplas com segurança. Nenhuma folha foi cortada e o arquivo anterior foi mantido; tente de novo ou use Editar manualmente.');
      } finally {
        spreadState.splitting = false;
        spreadState.splitProgress = '';
        onRerenderDrawer();
      }
    });

    hostEl.querySelector('#lib-pdf-manual-btn')?.addEventListener('click', async () => {
      if (spreadState.splitting) return;
      // Editor manual abre ACIMA do leitor/gaveta; ao fechar, a gaveta
      // continua como estava (mesma tela, sem perder o lugar).
      const clsNow = classifyPdfAudit(book, spreadState.audit || null);
      const initialMode = clsNow.stage1RotatedSpread
        ? 'rotated'
        : (clsNow.remainingSpreadSheets > 0 ||
            clsNow.uncertainSpreadPagesCount > 0 || clsNow.stage2DoublePages)
          ? 'spread'
          : (clsNow.needsLocalText ? 'ocr' : 'spread');
      try {
        const result = await openLibraryManualFixEditor({
          book,
          initialMode,
          initialPageIndex: pdfPageIndex,
          pageCount: pdfPageCount,
          rightToLeft: Boolean(spreadState.rightToLeft),
          onToast
        });
        if (result && result.applied) {
          invalidateCorrectedBooksCountCache();
          spreadState.audit = null; // reverifica ao reabrir os Ajustes
          onRerenderDrawer();
        }
      } catch (err) {
        toastError(onToast, err,
          'Não foi possível abrir o editor manual. Tente de novo; o livro não foi alterado.');
      }
    });

    hostEl.querySelector('#lib-pdf-open-split')?.addEventListener('click', () => {
      const reg = spreadState.lastSplitResult && spreadState.lastSplitResult.registeredBook;
      if (reg && typeof onOpenNewSplitBook === 'function') {
        onClose();
        onOpenNewSplitBook({
          id: Number(reg.id) || 0,
          path: reg.path,
          title: reg.title,
          fileName: reg.fileName,
          format: 'pdf',
          categoryPath: reg.categoryPath || book.categoryPath || '',
          currentPage: 0,
          totalPages: Number(spreadState.lastSplitResult.outputPages) || 0,
          isFavorite: false,
          isPinned: false
        });
      }
    });

    hostEl.querySelector('#lib-rd-pin-btn')?.addEventListener('click', onTogglePin);
    return;
  }

  // AJUSTES DO EPUB
  const lhs = [
    { val: 1.5, label: 'Compacto' },
    { val: 1.72, label: 'Confortável' },
    { val: 1.98, label: 'Amplo' }
  ];

  hostEl.innerHTML = `
    <aside class="lib-reader-drawer">
      <div class="lib-reader-drawer-head">
        <strong>Aparência do EPUB</strong>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar ajustes">
          ${renderUiIcon('close', { size: 15 })}
        </button>
      </div>
      <div class="lib-reader-drawer-body">
        <div class="lib-field">
          <span class="lib-field-label">Modo de leitura</span>
          <div class="lib-toolbar-row">
            <button type="button" class="lib-chip${prefs.epubScrollMode !== 'continuous' ? ' is-active' : ''}" data-ep-smode="paged">
              Capítulo (arrastar)
            </button>
            <button type="button" class="lib-chip${prefs.epubScrollMode === 'continuous' ? ' is-active' : ''}" data-ep-smode="continuous">
              Contínuo (rolar)
            </button>
          </div>
          <span style="font-size:11.6px;color:var(--text-muted);line-height:1.35;">
            Use 2 dedos em pinça na tela para aumentar ou diminuir o tamanho da letra.
          </span>
        </div>

        <div class="lib-field">
          <span class="lib-field-label">Tamanho da fonte (${prefs.epubFontSize}px)</span>
          <div class="lib-toolbar-row">
            <button type="button" class="lib-btn" id="lib-ep-f-dec">A-</button>
            <button type="button" class="lib-btn" id="lib-ep-f-inc">A+</button>
          </div>
        </div>

        <div class="lib-field">
          <span class="lib-field-label">Família tipográfica</span>
          <div class="lib-toolbar-row">
            <button type="button" class="lib-chip${prefs.epubFontFamily === 'serif' ? ' is-active' : ''}" data-ep-font="serif">Serifa</button>
            <button type="button" class="lib-chip${prefs.epubFontFamily === 'sans' ? ' is-active' : ''}" data-ep-font="sans">Sem serifa</button>
          </div>
        </div>

        <div class="lib-field">
          <span class="lib-field-label">Espaçamento entre linhas</span>
          <div class="lib-toolbar-row">
            ${lhs.map((item) => `
              <button type="button" class="lib-chip${Math.abs(prefs.epubLineHeight - item.val) < 0.09 ? ' is-active' : ''}" data-ep-lh="${item.val}">
                ${item.label}
              </button>
            `).join('')}
          </div>
        </div>

        <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;cursor:pointer;">
          <input type="checkbox" id="lib-ep-justify" ${prefs.epubJustify ? 'checked' : ''} />
          <span>Texto justificado</span>
        </label>

        <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;cursor:pointer;">
          <input type="checkbox" id="lib-bref-marks-chk" ${prefs.bibleRefMarksVisible === true ? 'checked' : ''} />
          <span>Mostrar marcação das passagens clicáveis</span>
        </label>
        <span style="font-size:11.6px;color:var(--text-muted);line-height:1.35;">
          Desligado, a passagem continua clicável, sem marcação por cima do texto.
        </span>

        <div class="lib-field" style="margin-top:4px;">
          <span class="lib-field-label">Ações rápidas</span>
          <div class="lib-toolbar-row">
            <button type="button" class="lib-btn${book.isPinned ? ' lib-btn--soft' : ''}" id="lib-rd-pin-btn">
              ${book.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}
            </button>
          </div>
        </div>
      </div>
    </aside>
  `;

  hostEl.querySelector('#lib-drw-close')?.addEventListener('click', onClose);

  hostEl.querySelectorAll('[data-ep-smode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-ep-smode') === 'continuous' ? 'continuous' : 'paged';
      if (mode === prefs.epubScrollMode) return;
      const nextPrefs = updateLibraryPrefs({ epubScrollMode: mode });
      onPrefsChanged(nextPrefs);
      onChangeScrollMode(mode);
      onRerenderDrawer();
    });
  });

  hostEl.querySelector('#lib-ep-f-dec')?.addEventListener('click', () => {
    const nextPrefs = updateLibraryPrefs({ epubFontSize: prefs.epubFontSize - 1 });
    store.updatePrefs({ fontSize: nextPrefs.epubFontSize });
    onPrefsChanged(nextPrefs);
    onApplyEpubVisuals();
    onRerenderDrawer();
  });
  hostEl.querySelector('#lib-ep-f-inc')?.addEventListener('click', () => {
    const nextPrefs = updateLibraryPrefs({ epubFontSize: prefs.epubFontSize + 1 });
    store.updatePrefs({ fontSize: nextPrefs.epubFontSize });
    onPrefsChanged(nextPrefs);
    onApplyEpubVisuals();
    onRerenderDrawer();
  });
  hostEl.querySelectorAll('[data-ep-font]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPrefs = updateLibraryPrefs({ epubFontFamily: btn.getAttribute('data-ep-font') || 'serif' });
      onPrefsChanged(nextPrefs);
      onApplyEpubVisuals();
      onRerenderDrawer();
    });
  });
  hostEl.querySelectorAll('[data-ep-lh]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPrefs = updateLibraryPrefs({ epubLineHeight: Number(btn.getAttribute('data-ep-lh')) || 1.72 });
      onPrefsChanged(nextPrefs);
      onApplyEpubVisuals();
      onRerenderDrawer();
    });
  });
  hostEl.querySelector('#lib-ep-justify')?.addEventListener('change', (ev) => {
    const nextPrefs = updateLibraryPrefs({ epubJustify: Boolean(ev.target.checked) });
    onPrefsChanged(nextPrefs);
    onApplyEpubVisuals();
  });
  hostEl.querySelector('#lib-bref-marks-chk')?.addEventListener('change', (ev) => {
    const visible = Boolean(ev.target.checked);
    const nextPrefs = updateLibraryPrefs({ bibleRefMarksVisible: visible });
    onPrefsChanged(nextPrefs);
    if (typeof onToggleBibleRefMarks === 'function') onToggleBibleRefMarks(visible);
  });
  hostEl.querySelector('#lib-rd-pin-btn')?.addEventListener('click', onTogglePin);
}

// FIM library-reader-tools-drawer.js
