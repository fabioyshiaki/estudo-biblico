/**
 * Navegação e rótulos (lote A23b): subtítulo das abas, referência
 * compacta, nome preferido do módulo, termo atual do Dicionário,
 * histórico de saltos da Bíblia e realce do versículo alvo.
 * Entrada: histórico de saltos compartilhado e o retorno do salto
 * (app.js). Saída: as funções abaixo, com o mesmo comportamento.
 */
import { store } from './store.js';
import { getBookAbbr, formatReference } from './canon.js';
import { getWorkspaceState } from './workspace-state.js';
import { updateBibleBackButton } from './bible-refs.js';
import { getDictionaryViewState } from '../ui/dictionary-view.js';
import { WORKSPACE_META } from '../ui/ui-icons.js';
import { isWikipediaModule } from '../formats/wikipedia-service.js';
import { getFileNameFromPath } from '../formats/fs-internal-lookup.js';

const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v3';

export function createAppNavigation({ jumpHistory, onGoBack }) {
  function getExegesisActiveSubArea() {
    // Cópias de Bíblia/Comentário/Dicionário/Biblioteca removidas da Exegese
    // (17/12/2026): estado salvo antigo cai no Texto Original.
    // Todas as 22 aplicações do Estudo (lote A17a, 19/12/2026): antes
    // só 8 eram reconhecidas e as demais caíam no Texto Original no
    // subtítulo da aba. Espelha a lista de exegesis-modal.js.
    const valid = new Set([
      'macula', 'fontes-originais', 'renderizacoes',
      'frase-discurso', 'construcoes-gramaticais', 'conectivos',
      'sintaxe-pontuacao', 'variantes-impacto', 'historia-leitura',
      'leitor-manuscrito', 'biografia-palavra', 'perguntas-traducao',
      'variantes-versoes', 'referencias', 'notes', 'study',
      'lousa-caneta', 'raizes-jogos', 'tempos-aspecto', 'at-lxx-nt',
      'perfil-traducao', 'dossie-passagem'
    ]);
    try {
      const wsMem = getWorkspaceState('exegesis');
      if (wsMem && valid.has(wsMem.activeResource)) return wsMem.activeResource;
      const raw = window.localStorage.getItem(EXEGESIS_LOCAL_MEM_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && valid.has(parsed.activeResource)) return parsed.activeResource;
      }
    } catch (err) {
      // fallback abaixo
    }
    return 'macula';
  }

  function getWorkspaceTabSubtitle(ws) {
    const st = store.getState();
    if (ws === 'bible') {
      const mod = store.getActiveBible();
      const lbl = getPreferredModuleLabel(mod, 'Bíblia', 'bible');
      return `${lbl} • ${formatCompactRef(st.book || 1, st.chapter || 1, st.verse || 1)}`;
    }
    if (ws === 'commentary') {
      const mod = store.getActiveCommentary();
      const lbl = getPreferredModuleLabel(mod, 'Comentário', 'commentary');
      return `${lbl} • ${formatCompactRef(st.book || 1, st.chapter || 1, st.verse || 1)}`;
    }
    if (ws === 'dictionary') {
      const mod = store.getActiveDictionary();
      const lbl = getPreferredModuleLabel(mod, 'Dicionário', 'dictionary');
      const term = getActiveDictionaryTerm();
      return term ? `${lbl} • ${term}` : lbl;
    }
    if (ws === 'exegesis') {
      const sub = getExegesisActiveSubArea();
      const subNames = {
        macula: 'Texto Original',
        'fontes-originais': 'Fontes Originais',
        renderizacoes: 'Renderizações',
        'frase-discurso': 'Frase e Discurso',
        'construcoes-gramaticais': 'Construções Gramaticais',
        conectivos: 'Conectivos',
        'sintaxe-pontuacao': 'Sintaxe e Pontuação',
        'variantes-impacto': 'Variantes e Impacto',
        'historia-leitura': 'História da Leitura',
        'leitor-manuscrito': 'Leitor de Manuscrito',
        'biografia-palavra': 'Biografia da Palavra',
        'perguntas-traducao': 'Perguntas de Tradução',
        'variantes-versoes': 'Variantes e Versões',
        referencias: 'Referências',
        notes: 'Notas',
        study: 'Editor de Texto',
        'lousa-caneta': 'Lousa Caneta',
        'raizes-jogos': 'Raízes e Jogos',
        'tempos-aspecto': 'Tempos e Aspecto',
        'at-lxx-nt': 'AT × LXX × NT',
        'perfil-traducao': 'Perfil da Tradução',
        'dossie-passagem': 'Dossiê da Passagem'
      };
      return subNames[sub] || 'Estudo';
    }
    const meta = WORKSPACE_META[ws];
    return (meta && meta.label) || '';
  }


  function formatCompactRef(bookId, chapter, verse = 1) {
    const b = Number(bookId) || 1;
    const abbr = getBookAbbr(b);
    const c = Number(chapter) || 1;
    const v = Number(verse) || 1;
    return `${abbr} ${c}:${v}`;
  }

  function getPreferredModuleLabel(mod, fallback = '', area = '') {
    if (!mod) return fallback;
    if (isWikipediaModule(mod)) {
      return mod.abbr || mod.title || 'Wikipédia';
    }
    const originFile = mod.sourceFileName || mod.fileName || getFileNameFromPath(mod.path);
    if (mod.isInternalDictionary) {
      return mod.abbr || mod.title || originFile || fallback;
    }
    const targetArea = area || mod.resourceKind || store.getActiveMode() || 'bible';
    const sortBy = store.getAreaModuleDisplay(targetArea);
    return sortBy === 'title'
      ? (mod.title || mod.abbr || originFile || fallback)
      : (mod.abbr || mod.title || originFile || fallback);
  }

  function getActiveDictionaryTerm(meta = null) {
    const dState = getDictionaryViewState() || {};
    const fromMeta = meta && typeof meta.entryWord === 'string' ? meta.entryWord.trim() : '';
    const fromEntry = dState.currentEntry && typeof dState.currentEntry.word === 'string'
      ? dState.currentEntry.word.trim()
      : '';
    const fromFilter = typeof dState.filterTerm === 'string' ? dState.filterTerm.trim() : '';
    const fromQuery = typeof dState.query === 'string' ? dState.query.trim() : '';
    return fromMeta || fromEntry || fromFilter || fromQuery || '';
  }


  function syncJumpBackButton() {
    const top = jumpHistory.length ? jumpHistory[jumpHistory.length - 1] : null;
    updateBibleBackButton({
      visible: Boolean(top),
      label: top ? top.label : '',
      onBack: () => {
        onGoBack();
      },
      onDismiss: () => {
        jumpHistory.length = 0;
      }
    });
  }

  function pushCurrentBibleJumpOrigin(originVerse = 0) {
    const curState = store.getState();
    const curBible = store.getActiveBible();
    const scrollBox = document.getElementById('reader-scroll');
    const verseNum = Number(originVerse) || curState.verse || 0;

    jumpHistory.push({
      mode: 'bible',
      modulePath: curBible ? curBible.path : '',
      book: curState.book,
      chapter: curState.chapter,
      verse: verseNum,
      scrollTop: scrollBox ? scrollBox.scrollTop : 0,
      label: verseNum
        ? formatReference(curState.book, curState.chapter, verseNum)
        : formatReference(curState.book, curState.chapter)
    });

    if (jumpHistory.length > 25) {
      jumpHistory.shift();
    }
  }

  function highlightAndScrollToVerse(verseNum, smooth = true) {
    const container = document.getElementById('reader-content');
    if (!container) return false;
    const targetEl = container.querySelector(`.verse-item[data-verse="${Number(verseNum)}"]`);
    if (!targetEl) return false;

    container.querySelectorAll('.verse-item.is-selected, .verse-item.is-jump-target').forEach((el) => {
      el.classList.remove('is-selected', 'is-jump-target');
    });

    targetEl.classList.add('is-selected', 'is-jump-target');
    targetEl.scrollIntoView({
      behavior: smooth ? 'smooth' : 'auto',
      block: 'center'
    });
    return true;
  }


  return {
    getWorkspaceTabSubtitle,
    formatCompactRef,
    getPreferredModuleLabel,
    getActiveDictionaryTerm,
    syncJumpBackButton,
    pushCurrentBibleJumpOrigin,
    highlightAndScrollToVerse
  };
}
