import { store } from '../core/store.js';
import { formatReference, getBookName } from '../core/canon.js';
import { getPeopleDatasetInfo } from '../formats/people-service.js';
import { getEventsDatasetInfo } from '../formats/events-service.js';
import { getXrefDatasetInfo } from '../formats/xref-service.js';
import { getBiblePlacesStats } from '../formats/map-gazetteer.js';
import { getAerialPhotosStats } from '../formats/aerial-photos-service.js';

const bridgeHandlers = {
  navigateToBible: null,
  openMaps: null,
  openPhotos: null,
  openPeople: null,
  openEvents: null,
  openVisualStudio: null,
  openXrefs: null,
  openDictionaryTerm: null,
  openCommentary: null,
  showToast: null
};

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
 * Gera um resumo curto e factual do estado atual do app para o System Prompt,
 * evitando que a IA pergunte ou adivinhe o que está instalado ou aberto na tela.
 */
export function buildAppContextSnapshot() {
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

  return [
    `- Passagem aberta agora no leitor: ${formatReference(book, chapter, verse)} (livro #${book} = ${getBookName(book)}, cap. ${chapter}, vers. ${verse})`,
    `- Modo ativo na tela: ${store.getActiveMode()}`,
    `- Bíblia ativa: ${activeBible ? (activeBible.abbr || activeBible.title || activeBible.fileName) : 'Nenhuma'} (Total instaladas: ${bibles.length}${bibleList ? ` -> ${bibleList}${bibles.length > 12 ? '...' : ''}` : ''})`,
    `- Comentário ativo: ${activeCmt ? (activeCmt.abbr || activeCmt.title || activeCmt.fileName) : 'Nenhum'} (Total instalados: ${cmts.length}${cmtList ? ` -> ${cmtList}${cmts.length > 12 ? '...' : ''}` : ''})`,
    `- Dicionário ativo: ${activeDict ? (activeDict.abbr || activeDict.title || activeDict.fileName) : 'Nenhum'} (Total instalados: ${dicts.length})`,
    `- Datasets locais embutidos: Pessoas Theographic (${peopleInfo.count || 0}), Eventos (${eventsInfo.count || 0}), Locais GPS (${placesInfo.totalPlaces || 0}), Fotos Aéreas Dalman 1925 (${aerialInfo.totalPlates || 0}), Referências Cruzadas OpenBible (${xrefInfo.totalLinks || 0}), Catálogo de Profecias Payne (prophecies.json).`
  ].join('\n');
}
