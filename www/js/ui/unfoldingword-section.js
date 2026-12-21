/**
 * unfoldingWord em Comentários (fontes novas, 18/12/2026): fonte especial
 * como a Catena Patrística — selecionável no seletor de comentários e só
 * aparece quando selecionada, nunca anexada abaixo de outro comentário
 * (Fabio, 20/12/2026 22:17). Rolagem infinita por sentinela (sem botão
 * "Mostrar mais"), sem popup.
 * Notas (tn) e perguntas de compreensão (tq) do versículo, pt-BR primeiro
 * (ordem do serviço), idioma e fonte declarados por item: pt-BR de 2017
 * (fonte ULB v9) × inglês v93. Licença CC BY-SA 4.0 visível. O título de
 * cada nota é a frase citada pela própria fonte unfoldingWord — nunca é
 * citação da ARC nem tradução padrão do aplicativo.
 */
import { formatReference } from '../core/canon.js';
import { uwNotasDoVersiculo } from '../formats/fontes-novas-service.js';
import { ebappMissingMessage } from '../formats/ebapp.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';

const UW_PAGE_SIZE = 20;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Corpo da nota como texto seguro: escapa tudo, converte o "\n" literal
 * gravado no módulo em quebra de parágrafo, o negrito Markdown da fonte
 * em <strong> e a referência de apoio rc:// em linha legível. Nenhum HTML
 * da fonte é executado.
 */
function corpoHtml(corpo) {
  let html = escapeHtml(corpo);
  html = html.replace(
    /\[SupportReference:\s*rc:\/\/\*\/([^\]]+)\]/g,
    '<span style="color:var(--text-muted);font-size:0.92em;">(referência de apoio unfoldingWord: $1)</span>'
  );
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\\n\\n/g, '</p><p style="margin:6px 0 0;">').replace(/\\n/g, '<br>');
  return `<p style="margin:4px 0 0;white-space:pre-wrap;">${html}</p>`;
}

function idiomaRotulo(item) {
  const idioma = String(item.idioma || '').trim();
  if (idioma === 'pt-BR') return 'português (pt-BR, 2017)';
  if (idioma === 'en') return 'inglês (v93)';
  return idioma || 'idioma não informado na fonte';
}

function recursoRotulo(item) {
  if (item.recurso === 'tn') return 'Nota de tradução';
  if (item.recurso === 'tq') return 'Pergunta de compreensão';
  return String(item.recurso || 'Item');
}

function itemHtml(item) {
  return '<article class="uw-card" style="border-top:1px solid var(--border);padding:10px 0;">'
    + `<div style="font-weight:700;">${escapeHtml(item.titulo || recursoRotulo(item))}</div>`
    + '<div style="color:var(--text-muted);font-size:0.92em;">'
    + `${escapeHtml(recursoRotulo(item))} · ${escapeHtml(idiomaRotulo(item))}`
    + ` · fonte: ${escapeHtml(item.fonte || 'unfoldingWord/Door43')} · CC BY-SA 4.0`
    + '</div>'
    + corpoHtml(item.corpo)
    + '</article>';
}

export function mountUnfoldingWordSection(rootEl, book, chapter, verse) {
  if (!rootEl) return;
  const host = document.createElement('section');
  host.className = 'cmt-entry-card uw-section';
  host.innerHTML = '<div class="cmt-entry-head"><h2 class="cmt-entry-ref">Notas e perguntas unfoldingWord</h2></div>'
    + '<div class="cmt-entry-body"><p style="color:var(--text-muted);">Carregando notas e perguntas deste versículo…</p></div>';
  rootEl.appendChild(host);

  const refPt = formatReference(book, chapter, verse);
  let offset = 0;
  let total = 0;
  let loading = false;
  const shown = [];

  function render() {
    host.innerHTML = '<div class="cmt-entry-head"><h2 class="cmt-entry-ref">Notas e perguntas unfoldingWord — '
      + escapeHtml(refPt) + '</h2>'
      + `<span class="cmt-scope-badge cmt-scope-badge--verse">${total} ${total === 1 ? 'item' : 'itens'}</span></div>`
      + '<div class="cmt-entry-body">'
      + '<p style="color:var(--text-muted);">Notas de tradução e perguntas de compreensão da unfoldingWord '
      + '(CC BY-SA 4.0, unfoldingWord/Door43), português de 2017 primeiro e inglês v93 depois, com idioma e fonte '
      + 'declarados em cada item. O título de cada nota é a frase citada pela própria fonte (ULB) — '
      + 'não é citação da ARC nem a tradução padrão do aplicativo.</p>'
      + (total ? shown.map(itemHtml).join('') : '<p>Sem notas ou perguntas unfoldingWord para este versículo.</p>')
      + (offset < total
        ? buildAutoLoadSentinelHtml({
          attrs: 'data-uw-more="1"',
          text: `Carregando mais itens (${offset} de ${total})…`
        })
        : '')
      + '</div>';
    // Rolagem infinita (Fabio, 18/12/2026): sem botão; o sentinela carrega
    // a próxima página ao rolar até perto do fim da lista.
    bindAutoLoadSentinel(host, '[data-uw-more]', loadPage);
  }

  async function loadPage() {
    if (loading || !host.isConnected) return;
    loading = true;
    try {
      const page = await uwNotasDoVersiculo(book, chapter, verse, UW_PAGE_SIZE, offset);
      if (!host.isConnected) return;
      total = Number(page.total) || 0;
      const items = Array.isArray(page.items) ? page.items : [];
      shown.push(...items);
      offset += items.length;
      // Página vazia com total maior não pode travar o sentinela em laço:
      // encerra a paginação declarando o que foi mostrado.
      if (!items.length && offset < total) offset = total;
      render();
    } catch (err) {
      if (!host.isConnected) return;
      const detalhe = err && err.message ? err.message : '';
      const faltaModulo = /falta o módulo|UnfoldingWordNotas\.ebapp/i.test(detalhe);
      host.innerHTML = '<div class="cmt-entry-head"><h2 class="cmt-entry-ref">Notas e perguntas unfoldingWord</h2></div>'
        + '<div class="cmt-entry-body"><p>'
        + escapeHtml(faltaModulo
          ? ebappMissingMessage('unfoldingword-notas')
          : 'Não foi possível consultar as notas unfoldingWord agora. Tente de novo ao reabrir esta tela.')
        + '</p></div>';
    } finally {
      loading = false;
    }
  }

  loadPage();
}
