/**
 * Chrome do aplicativo (lote A23b): preferências visuais aplicadas ao
 * documento, aviso passageiro (toast) e sincronização das faixas
 * superiores de Bíblia/Comentário/Dicionário/área acoplada.
 * Entrada: área atual e ajudantes de navegação (app.js). Nenhuma
 * decisão visual muda — corpos idênticos aos de antes do fatiamento.
 */
import { store, READER_FONTS, LINE_SPACING_MAP, DEFAULT_VERSE_BADGE_FILTERS, DEFAULT_ORIGINAL_BADGE_FILTERS } from './store.js';
import { refreshWorkspaceTabSubtitle } from './app-tabs-bridge.js';
import { ensureWorkspaceTopbarDefault, clearWorkspaceTopbarOwner } from './workspace-topbar-bridge.js';
import { getDictionaryViewState } from '../ui/dictionary-view.js';
import { getCommentaryViewState } from '../ui/commentary-view.js';
import { renderUiIcon, WORKSPACE_META } from '../ui/ui-icons.js';
import { applyGlobalTypographyPrefs } from '../ui/shell-menus.js';
import { isWikipediaModule } from '../formats/wikipedia-service.js';
import { sanitizeUserMessage } from './user-facing-error.js';

const READER_MARGIN_MAP = Object.freeze({
  narrow: '10px',
  medium: '20px',
  wide: '42px'
});
const READER_WORKSPACES = new Set(['bible', 'commentary', 'dictionary']);

export function createAppChrome({ getCurrentWorkspace, closeTransientUi, formatCompactRef, getPreferredModuleLabel }) {
  let toastTimer = null;

  function applyVisualPrefs(prefs) {
    const root = document.documentElement;
    const themeId = prefs.theme || 'paper';
    root.setAttribute('data-theme', themeId);
    // Polaridade do tema (lote A15a, 19/12/2026): data-theme-mode diz
    // se o tema é escuro, sépia ou claro, para as folhas de estilo não
    // precisarem enumerar dark/midnight/oled (nem sepia/parchment) em
    // cada regra. Espelha isDark de READER_THEMES (store.js); tema
    // desconhecido cai em claro, como já acontecia com os tokens.
    root.setAttribute('data-theme-mode',
      (themeId === 'dark' || themeId === 'midnight' || themeId === 'oled') ? 'dark'
        : (themeId === 'sepia' || themeId === 'parchment') ? 'sepia'
          : 'light');

    const fontEntry = READER_FONTS.find((f) => f.id === prefs.fontFamily) || READER_FONTS[0];
    const lineHeightVal = (prefs.lineSpacing && LINE_SPACING_MAP[prefs.lineSpacing])
      ? LINE_SPACING_MAP[prefs.lineSpacing]
      : (Number(prefs.lineHeight) || 1.72);
    const marginX = READER_MARGIN_MAP[prefs.readerMargin] || READER_MARGIN_MAP.medium;
    const verseGap = Number.isFinite(Number(prefs.verseGap)) ? Math.max(0, Math.min(28, Number(prefs.verseGap))) : 6;
    const titleFontSize = Number.isFinite(Number(prefs.titleFontSize)) ? Number(prefs.titleFontSize) : 26;
    const epigraphFontSize = Number.isFinite(Number(prefs.epigraphFontSize)) ? Number(prefs.epigraphFontSize) : 18;

    root.style.setProperty('--reader-font-size', `${Number(prefs.fontSize) || 19}px`);
    root.style.setProperty('--reader-title-size', `${titleFontSize}px`);
    root.style.setProperty('--reader-epigraph-size', `${epigraphFontSize}px`);
    const tagFontSize = Number.isFinite(Number(prefs.tagFontSize)) ? Math.max(8, Math.min(16, Number(prefs.tagFontSize))) : 11;
    root.style.setProperty('--etiqueta-fonte', `${tagFontSize}px`);
    root.style.setProperty('--reader-line-height', String(lineHeightVal));
    root.style.setProperty('--reader-font-family', fontEntry.css);
    root.style.setProperty('--reader-align', prefs.justifyText ? 'justify' : 'left');
    root.style.setProperty('--reader-title-align', prefs.titleAlign === 'center' ? 'center' : 'left');
    root.style.setProperty('--reader-margin-x', marginX);
    root.style.setProperty('--reader-verse-gap', `${verseGap}px`);

    applyGlobalTypographyPrefs(prefs);

    root.classList.toggle('hide-book-intro', prefs.showBookIntro === false);
    root.classList.toggle('hide-verse-badges', prefs.showVerseBadges === false);
    root.classList.toggle('hide-original-badges', prefs.showOriginalBadges === false);
    root.classList.toggle('hide-user-notes', prefs.showUserNotes === false);
    root.classList.toggle('hide-jesus-words', prefs.showJesusWords === false);

    root.classList.toggle('hide-lex-ln', prefs.showLexLn === false);
    root.classList.toggle('hide-lex-bdb', prefs.showLexBdb === false);
    root.classList.toggle('hide-lex-twot', prefs.showLexTwot === false);
    root.classList.toggle('hide-lex-gk', prefs.showLexGk === false);
    root.classList.toggle('hide-lex-freq', prefs.showLexFreq === false);

    const badgeFilters = prefs.verseBadgeFilters || {};
    for (const key of Object.keys(DEFAULT_VERSE_BADGE_FILTERS)) {
      root.classList.toggle(`hide-badge-${key}`, badgeFilters[key] === false);
    }

    const origFilters = prefs.originalBadgeFilters || {};
    for (const key of Object.keys(DEFAULT_ORIGINAL_BADGE_FILTERS)) {
      root.classList.toggle(`hide-orig-function-${key}`, origFilters[key] === false);
    }
  }

  function showToast(message) {
    const box = document.getElementById('toast-box');
    if (!box || !message) return;
    // Toast é a saída de centenas de chamadores: sanear aqui, na
    // porta única, garante que exceção/inglês/código interno nunca
    // chegue à tela, venha de onde vier. Duração proporcional ao
    // tamanho, para dar tempo de ler aviso longo.
    const text = sanitizeUserMessage(message, {
      fallback: 'Algo não saiu como esperado. Tente de novo; se continuar, feche e reabra o aplicativo.',
      emptyFallback: ''
    });
    if (!text) return;
    box.textContent = text;
    box.classList.add('visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    const duration = Math.min(9000, Math.max(3200, 1600 + text.length * 45));
    toastTimer = window.setTimeout(() => {
      box.classList.remove('visible');
    }, duration);
  }


  function updateCommentaryChrome(meta = {}) {
    const st = store.getState();
    const active = meta.activeModule !== undefined ? meta.activeModule : store.getActiveCommentary();
    const book = meta.book || st.book || 1;
    const chapter = meta.chapter || st.chapter || 1;
    const verse = meta.verse || st.verse || 1;
    const refShort = meta.refShort || formatCompactRef(book, chapter, verse);

    const cmtLabel = document.getElementById('label-active-cmt');
    const refLabel = document.getElementById('label-active-cmt-ref');
    const topPrevSec = document.getElementById('btn-top-prev-cmt-sec');
    const topNextSec = document.getElementById('btn-top-next-cmt-sec');

    if (cmtLabel) {
      cmtLabel.textContent = getPreferredModuleLabel(active, 'Sem Comentário', 'commentary');
    }
    if (refLabel) {
      refLabel.textContent = refShort;
    }
    if (topPrevSec) topPrevSec.disabled = !active;
    if (topNextSec) topNextSec.disabled = !active;
    refreshWorkspaceTabSubtitle('commentary');
  }

  function updateDictionaryChrome(meta = {}) {
    const active = meta.activeModule || store.getActiveDictionary();
    const isWiki = isWikipediaModule(active);
    const dictLabel = document.getElementById('label-active-dict');
    const entryLabel = document.getElementById('label-active-entry');
    const topPrevEntry = document.getElementById('btn-top-prev-entry');
    const topNextEntry = document.getElementById('btn-top-next-entry');

    if (dictLabel) {
      dictLabel.textContent = getPreferredModuleLabel(active, 'Sem Dicionário', 'dictionary');
    }
    if (entryLabel) {
      // Caixa superior = palavra aberta; "Termos" só sem verbete aberto.
      // Chamadas só com {activeModule} não apagam o verbete atual.
      const openWord = String(meta.entryWord || '').trim()
        || String((meta.currentEntry && meta.currentEntry.word) || '').trim()
        || String(((getDictionaryViewState() || {}).currentEntry || {}).word || '').trim();
      entryLabel.textContent = openWord || (isWiki ? 'Pesquisar' : (active ? 'Termos' : '—'));
    }
    if (topPrevEntry) topPrevEntry.disabled = !active;
    if (topNextEntry) topNextEntry.disabled = !active;
    refreshWorkspaceTabSubtitle('dictionary');
  }

  // Conteúdo do leitor pertence a outra área (ex.: verbete do
  // Dicionário ainda pintado quando a busca já mandou para a Bíblia):
  // troca por um estado de abertura da área de destino, para a barra
  // superior nunca ficar sobre o conteúdo de outra área enquanto a
  // navegação assíncrona carrega (relato do Fabio, 20/12/2026 20:49:
  // "fiz a busca, e mandou para Bíblia, mas mostrou o conteúdo do
  // dicionário"). Na mesma área não mexe: sem piscar à toa.
  function paintReaderAreaLoading(mode) {
    const container = document.getElementById('reader-content');
    if (!container || !READER_WORKSPACES.has(mode)) return;
    const foreign = {
      bible: '.dict-entry-card, .cmt-entry-card',
      commentary: '.verse-item, .dict-entry-card',
      dictionary: '.verse-item, .cmt-entry-card'
    }[mode];
    if (!container.querySelector(foreign)) return;
    const label = mode === 'bible'
      ? 'Abrindo a passagem…'
      : (mode === 'commentary' ? 'Abrindo o comentário…' : 'Abrindo o verbete…');
    container.innerHTML = `<div class="empty-state"><p>${label}</p></div>`;
    const scrollBox = document.getElementById('reader-scroll');
    if (scrollBox) scrollBox.scrollTop = 0;
  }

  function syncModeChrome() {
    let ws = getCurrentWorkspace() || store.getActiveMode() || 'bible';
    // Coerência barra × conteúdo (20/12/2026): se a área marcada é de
    // leitura mas o modo do leitor (que pintou o conteúdo) é outro,
    // a barra acompanha o modo — nunca referência/versão da Bíblia
    // sobre verbete do Dicionário, nem o inverso. Área acoplada
    // (Busca, Biblioteca etc.) não é afetada.
    const mode = store.getActiveMode();
    if (READER_WORKSPACES.has(ws) && READER_WORKSPACES.has(mode) && ws !== mode) {
      ws = mode;
    }
    const isBible = ws === 'bible';
    const isCmt = ws === 'commentary';
    const isDict = ws === 'dictionary';
    const isDockedWs = !READER_WORKSPACES.has(ws);

    closeTransientUi();

    document.getElementById('strip-bible')?.classList.toggle('hidden', !isBible);
    document.getElementById('strip-commentary')?.classList.toggle('hidden', !isCmt);
    document.getElementById('strip-dict')?.classList.toggle('hidden', !isDict);
    document.getElementById('strip-workspace')?.classList.toggle('hidden', !isDockedWs);

    const meta = WORKSPACE_META[ws] || WORKSPACE_META.bible;
    const badge = document.getElementById('main-mode-badge');
    if (badge) {
      badge.className = 'ms-res-badge';
      badge.innerHTML = renderUiIcon(meta.icon, { size: 17 });
    }

    if (isDockedWs) {
      ensureWorkspaceTopbarDefault(ws, meta.label);
    } else if (isDict) {
      clearWorkspaceTopbarOwner();
      updateDictionaryChrome(getDictionaryViewState());
    } else if (isCmt) {
      clearWorkspaceTopbarOwner();
      updateCommentaryChrome(getCommentaryViewState());
    } else {
      clearWorkspaceTopbarOwner();
    }
  }


  return { applyVisualPrefs, showToast, updateCommentaryChrome, updateDictionaryChrome, syncModeChrome, paintReaderAreaLoading };
}
