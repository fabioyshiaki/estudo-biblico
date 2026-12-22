import { store } from '../core/store.js';
import { formatReference, getBookName } from '../core/canon.js';
import { getPeopleDatasetInfo } from '../formats/people-service.js';
import { getEventsDatasetInfo } from '../formats/events-service.js';
import { getXrefDatasetInfo } from '../formats/xref-service.js';
import { getBiblePlacesStats } from '../formats/map-gazetteer.js';
import { getAerialPhotosStats } from '../formats/aerial-photos-service.js';
import {
  getMaculaStatus,
  buildMaculaAiGroundingText
} from '../formats/macula-service.js';

const bridgeHandlers = {
  navigateToBible: null,
  openLibrary: null,
  openExegesis: null,
  openMaps: null,
  openPhotos: null,
  openPeople: null,
  openEvents: null,
  openVisualStudio: null,
  openXrefs: null,
  openDictionaryTerm: null,
  openCommentary: null,
  openMaculaPanel: null,
  openDownloadInbox: null,
  showToast: null
};

let cachedMaculaBridgeStatus = null;
let maculaStatusSyncPromise = null;

export function registerGeminiAppBridge(handlers = {}) {
  if (!handlers || typeof handlers !== 'object') return;
  for (const key of Object.keys(bridgeHandlers)) {
    if (typeof handlers[key] === 'function') {
      bridgeHandlers[key] = handlers[key];
    }
  }
}

export function getGeminiAppBridge() {
  return bridgeHandlers;
}

/**
 * Atualiza o cache síncrono do status do `macula_bible.db` usado por `buildAppContextSnapshot()`.
 */
export async function refreshMaculaBridgeStatus(forceRefresh = false) {
  if (maculaStatusSyncPromise && !forceRefresh) {
    return maculaStatusSyncPromise;
  }
  maculaStatusSyncPromise = getMaculaStatus({ forceRefresh })
    .then((st) => {
      cachedMaculaBridgeStatus = st || null;
      return cachedMaculaBridgeStatus;
    })
    .catch(() => cachedMaculaBridgeStatus)
    .finally(() => {
      maculaStatusSyncPromise = null;
    });
  return maculaStatusSyncPromise;
}

/**
 * Gera sob demanda o bloco de *grounding* acadêmico MACULA (AT/NT) para o versículo aberto no leitor.
 */
export async function buildMaculaGroundingForCurrentVerse({
  edition = '',
  includeTree = true,
  maxTokens = 45
} = {}) {
  const st = store.getState();
  const book = Number(st.book) || 1;
  const chapter = Number(st.chapter) || 1;
  const verse = Number(st.verse) || 1;
  return buildMaculaAiGroundingText(book, chapter, verse, {
    edition,
    includeTree,
    maxTokens
  });
}

/**
 * Gera um resumo curto e factual do estado atual do app para o System Prompt,
 * evitando que a IA pergunte ou adivinhe o que está instalado ou aberto na tela.
 */
export function buildAppContextSnapshot() {
  if (!cachedMaculaBridgeStatus && !maculaStatusSyncPromise) {
    refreshMaculaBridgeStatus(false).catch(() => {});
  }

  const st = store.getState();
  const bibles = store.getBibles();
  const cmts = store.getCommentaries();
  const dicts = store.getDictionaries();
  const activeBible = store.getActiveBible();
  const activeCmt = store.getActiveCommentary();
  const activeDict = store.getActiveDictionary();

  const book = Number(st.book) || 1;
  const chapter = Number(st.chapter) || 1;
  const verse = Number(st.verse) || 1;

  const bibleList = bibles
    .slice(0, 12)
    .map((b) => `${b.abbr || b.title || b.fileName}${b.hasStrongs ? ' [Strong]' : ''}`)
    .join(', ');

  const cmtList = cmts
    .slice(0, 12)
    .map((c) => c.abbr || c.title || c.fileName)
    .join(', ');

  const peopleInfo = getPeopleDatasetInfo();
  const eventsInfo = getEventsDatasetInfo();
  const xrefInfo = getXrefDatasetInfo();
  const placesInfo = getBiblePlacesStats();
  const aerialInfo = getAerialPhotosStats();

  const maculaSummary = cachedMaculaBridgeStatus && cachedMaculaBridgeStatus.available
    ? `Ativo (${cachedMaculaBridgeStatus.tokensCount || 0} tokens AT/NT, ${cachedMaculaBridgeStatus.conditionalsCount || 0} condicionais NT, ${cachedMaculaBridgeStatus.speakersCount || 0} citações de falantes, ${cachedMaculaBridgeStatus.treesCount || 0} árvores sintáticas Lowfat)`
    : 'Não instalado no momento (aguardando EstudoBiblico/Bancos/MACULA/macula_bible.db)';

  return [
    `- Passagem aberta agora no leitor: ${formatReference(book, chapter, verse)} (livro #${book} = ${getBookName(book)}, cap. ${chapter}, vers. ${verse})`,
    `- Modo ativo na tela: ${store.getActiveMode()}`,
    `- Bíblia ativa: ${activeBible ? (activeBible.abbr || activeBible.title || activeBible.fileName) : 'Nenhuma'} (Total instaladas: ${bibles.length}${bibleList ? ` -> ${bibleList}${bibles.length > 12 ? '...' : ''}` : ''})`,
    `- Comentário ativo: ${activeCmt ? (activeCmt.abbr || activeCmt.title || activeCmt.fileName) : 'Nenhum'} (Total instalados: ${cmts.length}${cmtList ? ` -> ${cmtList}${cmts.length > 12 ? '...' : ''}` : ''})`,
    `- Dicionário ativo: ${activeDict ? (activeDict.abbr || activeDict.title || activeDict.fileName) : 'Nenhum'} (Total instalados: ${dicts.length})`,
    `- Banco linguístico MACULA (Clear-Bible 66 livros): ${maculaSummary}`,
    `- Datasets em módulos de Aplicações (.ebapp) instalados: Pessoas Theographic (${peopleInfo.count || 0}), Eventos (${eventsInfo.count || 0}), Locais GPS (${placesInfo.totalPlaces || 0}), Fotos Aéreas Dalman 1925 (${aerialInfo.totalPlates || 0}), Referências Cruzadas OpenBible (${xrefInfo.totalLinks || 0})`,
    `- Catálogo de Profecias Payne (1.817 profecias, pt-BR padrão ARC): comentário MySword Profecias Payne instalado, consultável pela ferramenta consultar_profecias_payne.`
  ].join('\n');
}

// FIM gemini-app-bridge.js
