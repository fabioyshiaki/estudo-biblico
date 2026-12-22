/**
 * Sincronização de fontes e módulos (lote A23b): dicionários
 * internos, permissão/armazenamento, bases de Pessoas e do Texto
 * Original vindas do nativo, avisos da caixa de entrada e
 * verificação de arquivos na abertura. Entrada: sinalizadores do
 * app.js por função (supressão de eco, foto da base, área atual) e
 * o chrome do Dicionário. Erro: mantém o estado local, como antes.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from './store.js';
import { appLogger } from './logger.js';
import { refreshMaculaBridgeStatus } from '../ai/gemini-app-bridge.js';
import { renderReader } from '../ui/reader-view.js';
import { syncDictionaryModules, setActiveDictionaryModule, getDictionaryViewState } from '../ui/dictionary-view.js';
import { clearMaculaCache } from '../formats/macula-service.js';
import { clearSacrificesCache } from '../formats/sacrifices-service.js';
import { clearDeuterocanonCache } from '../formats/deuterocanon-service.js';
import { clearEpigraphsCache } from '../formats/epigraphs-service.js';
import { isWikipediaModule } from '../formats/wikipedia-service.js';
import { syncLibraryCatalogChanges } from '../formats/library-service.js';
import { clearPeopleCache, setPeopleDbPath } from '../formats/people-service.js';
import { discoverInternalDictionaryModules } from '../formats/fs-internal-lookup.js';

export function createAppSourcesSync({ setSuppressSourcesUpdated, setMaculaDbSnapshot, getCurrentWorkspace, updateDictionaryChrome }) {
  let isSyncingInternalDicts = false;

  async function syncDictionariesFromStore(baseModules = null) {
    if (isSyncingInternalDicts) return;
    isSyncingInternalDicts = true;

    try {
      const internalDicts = await discoverInternalDictionaryModules(baseModules).catch(() => []);

      if (internalDicts.length && typeof store.setModulesOnly === 'function') {
        const currentDicts = store.getDictionaries().filter((m) => !isWikipediaModule(m));
        const currentDictPaths = new Set(currentDicts.map((m) => m.path));
        const missingInternal = internalDicts.filter((m) => m && m.path && !currentDictPaths.has(m.path));

        if (missingInternal.length) {
          const baseList = Array.isArray(baseModules)
            ? baseModules.filter((m) => m && !m.isInternalDictionary && !isWikipediaModule(m))
            : [
                ...store.getBibles(),
                ...store.getCommentaries(),
                ...currentDicts.filter((m) => m && !m.isInternalDictionary)
              ];

          const externalDictPaths = new Set(
            baseList
              .filter((m) => m && m.resourceKind === 'dictionary')
              .map((m) => m.path)
          );
          const toInject = internalDicts.filter((m) => m && m.path && !externalDictPaths.has(m.path));

          if (toInject.length) {
            setSuppressSourcesUpdated(true);
            try {
              store.setModulesOnly([...baseList, ...toInject]);
            } finally {
              setSuppressSourcesUpdated(false);
            }
          }
        }
      }

      const allDicts = store.getDictionaries();
      syncDictionaryModules(allDicts);
      const activeDict = store.getActiveDictionary();
      const dState = getDictionaryViewState();
      if (activeDict && dState.activeModulePath !== activeDict.path) {
        setActiveDictionaryModule(activeDict.path, { keepTerm: false, render: false });
      }
      updateDictionaryChrome({ activeModule: activeDict });
    } finally {
      isSyncingInternalDicts = false;
    }
  }


  async function syncPeopleDbFromNative(hasPermission) {
    if (!hasPermission || typeof nativeBridge.getPeopleDb !== 'function') return;
    try {
      const res = await nativeBridge.getPeopleDb();
      if (res && res.exists && res.path) {
        setPeopleDbPath(res.path);
      } else if (nativeBridge.isNative() && res && !res.exists) {
        setPeopleDbPath('');
      }
    } catch (err) {
      // Mantém estado local
    }
  }

  async function syncMaculaDbFromNative(hasPermission) {
    if (!hasPermission || typeof nativeBridge.getMaculaDb !== 'function') return;
    try {
      const res = await nativeBridge.getMaculaDb();
      if (res && typeof res === 'object') {
        setMaculaDbSnapshot(res);
      }
      await refreshMaculaBridgeStatus(true).catch(() => {});
    } catch (err) {
      // Mantém snapshot anterior
    }
  }

  function handleInboxSourcesUpdated(res) {
    clearSacrificesCache();
    clearDeuterocanonCache();
    clearEpigraphsCache();
    if (res && Array.isArray(res.sources) && Array.isArray(res.modules)) {
      setSuppressSourcesUpdated(true);
      try {
        store.setSourcesAndModules(res.sources, res.modules);
      } finally {
        setSuppressSourcesUpdated(false);
      }
      return;
    }
    syncPermissionAndData().catch(() => {});
  }

  async function handleInboxPeopleUpdated() {
    clearPeopleCache();
    await syncPeopleDbFromNative(true);
  }

  async function handleInboxMaculaUpdated() {
    clearMaculaCache();
    clearSacrificesCache();
    await syncMaculaDbFromNative(true);
    appLogger.info('ORIGINAL', 'Base do Texto Original atualizada pela organização de EstudoBiblico/Download.');
    if (getCurrentWorkspace() === 'bible' && store.getActiveMode() === 'bible') {
      renderReader({ resetScroll: false });
    }
  }

  async function syncPermissionAndData() {
    const perm = await nativeBridge.checkStoragePermission();
    const granted = Boolean(perm && perm.granted);
    store.setPermission(granted);

    const [srcRes, modRes] = await Promise.all([
      nativeBridge.listSources(),
      nativeBridge.listModules(),
      syncPeopleDbFromNative(granted),
      syncMaculaDbFromNative(granted)
    ]);

    const rawSources = (srcRes && srcRes.sources) || [];
    const rawModules = (modRes && modRes.modules) || [];

    setSuppressSourcesUpdated(true);
    try {
      store.setSourcesAndModules(rawSources, rawModules);
    } finally {
      setSuppressSourcesUpdated(false);
    }

    await syncDictionariesFromStore(rawModules);
  }

  let startupVerifyInFlight = null;
  let lastStartupVerifyAt = 0;

  function verifyAllFilesOnStartup({ force = false } = {}) {
    if (!store.getState().hasStoragePermission) return Promise.resolve();
    const now = Date.now();
    if (!force && lastStartupVerifyAt > 0 && (now - lastStartupVerifyAt) < 10 * 60 * 1000) {
      return startupVerifyInFlight || Promise.resolve();
    }
    if (startupVerifyInFlight) return startupVerifyInFlight;

    startupVerifyInFlight = (async () => {
      try {
        const [srcRes] = await Promise.all([
          typeof nativeBridge.syncChangedSources === 'function'
            ? nativeBridge.syncChangedSources().catch(() => null)
            : Promise.resolve(null),
          syncLibraryCatalogChanges({ silent: true }).catch(() => null)
        ]);
        if (srcRes && srcRes.changed && Array.isArray(srcRes.sources) && Array.isArray(srcRes.modules)) {
          store.setSourcesAndModules(srcRes.sources, srcRes.modules);
        }
        lastStartupVerifyAt = Date.now();
      } catch (err) {
        appLogger.warn('SYNC_FILES', 'Falha na verificação automática de alterações nos arquivos.', err);
      } finally {
        startupVerifyInFlight = null;
      }
    })();

    return startupVerifyInFlight;
  }


  // Cópia dos módulos das pastas externas terminou (Fabio,
  // 21/12/2026): relê fontes/módulos para a lista passar a usar os
  // recursos da pasta do aplicativo sem esperar a próxima abertura.
  // O ativo que era a cópia externa migra para a mostrada no store.
  if (typeof nativeBridge.onExternalModulesCopied === 'function') {
    nativeBridge.onExternalModulesCopied((res) => {
      if (res && Number(res.copiedCount) > 0) {
        syncPermissionAndData().catch(() => {});
      }
    });
  }

  return {
    syncDictionariesFromStore,
    handleInboxSourcesUpdated,
    handleInboxPeopleUpdated,
    handleInboxMaculaUpdated,
    syncPermissionAndData,
    syncPeopleDbFromNative,
    syncMaculaDbFromNative,
    verifyAllFilesOnStartup
  };
}
