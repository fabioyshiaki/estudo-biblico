/**
 * Serviço de Backup Incremental no Google Drive (Fase 5 + Exegese v3 — OAuth 2.0 + escopo drive.file).
 * Empacota e restaura de forma segura:
 * - Biblioteca SQLite v6 (.eblib) via plugin nativo GoogleDriveBackup
 * - Cadernos do Notebook v2 (IndexedDB estudo_biblico_ai_notebooks_v1)
 * - Traduções PT-BR salvas (IndexedDB estudo_biblico_ai_translations_v1)
 * - Preferências do aplicativo, etiquetas manuais do Catálogo (`estudo_biblico_module_caps_v2`),
 *   memória da Mesa Exegética (`estudo_biblico_exegesis_mem_v3`) e anotações isoladas da Exegese
 *   (IndexedDB `estudo_biblico_exegesis_annotations_v1`: marcações 4 camadas, notas multi-âncora,
 *   estilos rápidos e edições isoladas da réplica)
 * - Todos os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/ (módulos, bancos,
 *   backups, PDFs gerados e dados salvos), com manifesto, progresso e conferência
 * - Fora: biblioteca do cartão (ex.: gospel/), pasta mysword/, chaves de API
 *   (`estudo_biblico_gemini_ai_v1`), arquivos com nome de segredo, cache de OCR e logs
 */

import {
  invalidateLibraryCache,
  clearLibraryReaderCaches
} from './library-service.js';
import {
  exportExegesisAnnotationsSnapshot,
  importExegesisAnnotationsSnapshot
} from './exegesis-annotations-store.js';
import {
  exportStylusBoardsSnapshot,
  importStylusBoardsSnapshot
} from './stylus-canvas-store.js';

const NOTEBOOKS_DB = 'estudo_biblico_ai_notebooks_v1';
const NOTEBOOKS_STORE = 'notebooks';
const NOTEBOOKS_FALLBACK_KEY = 'estudo_biblico_ai_notebooks_fallback_v1';

const TRANSLATIONS_DB = 'estudo_biblico_ai_translations_v1';
const TRANSLATIONS_STORE = 'translations';
const TRANSLATIONS_FALLBACK_KEY = 'estudo_biblico_ai_tr_fallback_v1';

// Somente chaves de preferências seguras — chaves de API (estudo_biblico_gemini_ai_v1) ficam estritamente de fora
const SAFE_LOCALSTORAGE_KEYS = Object.freeze([
  'estudo_biblico_v1_state',
  'estudo_biblico_workspace_mem_v1',
  'estudo_biblico_library_prefs_v1',
  'estudo_biblico_recent_mods_v1',
  'estudo_biblico_ai_active_notebook_v1',
  'estudo_biblico_ai_tr_lang_v1',
  'estudo_biblico_module_caps_v2',
  'estudo_biblico_exegesis_mem_v3',
  // N19: planos de leitura e suas marcações (sem segredo nenhum).
  'gobible_reading_plans_v1',
  // Pastas do Editor de Texto + os estudos (folderId mora no estudo).
  'estudo_biblico_exegesis_study_folders_v1',
  'estudo_biblico_exegesis_studies_rich_v1'
]);

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.GoogleDriveBackup) return null;
  return cap.Plugins.GoogleDriveBackup;
}

export function isGoogleDriveBackupAvailable() {
  const p = getPlugin();
  return Boolean(p && typeof p.getDriveStatus === 'function');
}

function requirePlugin() {
  const p = getPlugin();
  if (!p) {
    throw new Error('O backup no Google Drive está disponível apenas no aplicativo Android instalado.');
  }
  return p;
}

// ============================================================================
// LEITURA E GRAVAÇÃO SEGURA DE INDEXEDDB E PREFERÊNCIAS
// ============================================================================

function readAllFromIndexedDb(dbName, storeName, fallbackKey) {
  return new Promise((resolve) => {
    const readFallback = () => {
      try {
        const raw = window.localStorage.getItem(fallbackKey);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? Object.values(parsed) : []);
      } catch (err) {
        return [];
      }
    };

    if (typeof window === 'undefined' || !window.indexedDB) {
      resolve(readFallback());
      return;
    }

    try {
      const req = window.indexedDB.open(dbName, 1);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            resolve(readFallback());
            return;
          }
          const tx = db.transaction(storeName, 'readonly');
          const getReq = tx.objectStore(storeName).getAll();
          getReq.onsuccess = () => {
            const rows = Array.isArray(getReq.result) ? getReq.result : [];
            db.close();
            resolve(rows.length ? rows : readFallback());
          };
          getReq.onerror = () => {
            db.close();
            resolve(readFallback());
          };
        } catch (err) {
          try { db.close(); } catch (e) { /* noop */ }
          resolve(readFallback());
        }
      };
      req.onerror = () => resolve(readFallback());
    } catch (err) {
      resolve(readFallback());
    }
  });
}

function writeAllToIndexedDb(dbName, storeName, fallbackKey, items = []) {
  const list = Array.isArray(items) ? items.filter((x) => x && typeof x === 'object') : [];
  return new Promise((resolve) => {
    const saveFallback = () => {
      try {
        window.localStorage.setItem(fallbackKey, JSON.stringify(list));
      } catch (err) {
        // ignora cota no fallback
      }
    };

    if (typeof window === 'undefined' || !window.indexedDB) {
      saveFallback();
      resolve(list.length);
      return;
    }

    try {
      const req = window.indexedDB.open(dbName, 1);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(storeName)) {
          const sample = list[0];
          const keyPath = sample && sample.key && !sample.id ? 'key' : 'id';
          db.createObjectStore(storeName, { keyPath });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            saveFallback();
            resolve(list.length);
            return;
          }
          const tx = db.transaction(storeName, 'readwrite');
          const os = tx.objectStore(storeName);
          const kp = os.keyPath;
          let written = 0;
          for (const item of list) {
            if (typeof kp === 'string' && !item[kp]) continue;
            os.put(item);
            written++;
          }
          tx.oncomplete = () => {
            db.close();
            resolve(written);
          };
          tx.onerror = () => {
            db.close();
            saveFallback();
            resolve(list.length);
          };
        } catch (err) {
          try { db.close(); } catch (e) { /* noop */ }
          saveFallback();
          resolve(list.length);
        }
      };
      req.onerror = () => {
        saveFallback();
        resolve(list.length);
      };
    } catch (err) {
      saveFallback();
      resolve(list.length);
    }
  });
}

async function collectSafePreferencesAndExegesisPayload({ includeExegesis = true } = {}) {
  const entries = {};
  for (const key of SAFE_LOCALSTORAGE_KEYS) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null && raw !== undefined) {
        entries[key] = raw;
      }
    } catch (err) {
      // ignora
    }
  }

  let exegesisAnnotations = null;
  if (includeExegesis) {
    try {
      const snap = await exportExegesisAnnotationsSnapshot();
      if (snap && typeof snap === 'object') {
        exegesisAnnotations = {
          schema: snap.schema || 'estudo_biblico_exegesis_annotations_v1',
          marks: Array.isArray(snap.marks) ? snap.marks : [],
          notes: Array.isArray(snap.notes) ? snap.notes : [],
          presets: Array.isArray(snap.presets) ? snap.presets : [],
          edits: Array.isArray(snap.edits) ? snap.edits : []
        };
      }
    } catch (err) {
      exegesisAnnotations = null;
    }
  }

  // N28: pranchas da Lousa Caneta entram no backup consolidado.
  let stylusBoards = null;
  if (includeExegesis) {
    stylusBoards = await exportStylusBoardsSnapshot().catch(() => null);
  }

  return {
    schema: 'estudo_biblico_prefs_backup_v2',
    excludesApiKeys: true,
    entries,
    exegesisAnnotations,
    stylusBoards
  };
}

async function restoreSafePreferencesAndExegesisPayload(jsonStr, { restoreExegesis = true } = {}) {
  if (!jsonStr || !String(jsonStr).trim()) {
    return { prefsCount: 0, exegesisRestored: null };
  }
  try {
    const parsed = JSON.parse(jsonStr);
    const entries = parsed && parsed.entries && typeof parsed.entries === 'object'
      ? parsed.entries
      : null;

    let prefsCount = 0;
    if (entries) {
      for (const key of SAFE_LOCALSTORAGE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(entries, key) && typeof entries[key] === 'string') {
          try {
            window.localStorage.setItem(key, entries[key]);
            prefsCount++;
          } catch (err) {
            // ignora
          }
        }
      }
    }

    let exegesisRestored = null;
    if (restoreExegesis && parsed && parsed.exegesisAnnotations && typeof parsed.exegesisAnnotations === 'object') {
      try {
        exegesisRestored = await importExegesisAnnotationsSnapshot(parsed.exegesisAnnotations, { merge: true });
      } catch (err) {
        exegesisRestored = null;
      }
    }

    if (restoreExegesis && parsed && parsed.stylusBoards) {
      await importStylusBoardsSnapshot(parsed.stylusBoards).catch(() => null);
    }

    return { prefsCount, exegesisRestored };
  } catch (err) {
    return { prefsCount: 0, exegesisRestored: null };
  }
}

// ============================================================================
// OPERAÇÕES PÚBLICAS DO GOOGLE DRIVE
// ============================================================================

export async function getGoogleDriveStatus() {
  const p = getPlugin();
  if (!p || typeof p.getDriveStatus !== 'function') {
    return {
      supported: false,
      connected: false,
      hasRefreshToken: false,
      clientIdSaved: false,
      clientIdHint: '',
      lastBackupAt: 0,
      lastBackupSummary: '',
      lastRestoreAt: 0
    };
  }
  return p.getDriveStatus();
}

export async function getAppFoldersBackupPreview() {
  const p = requirePlugin();
  if (typeof p.getAppFoldersBackupPreview !== 'function') {
    throw new Error('Atualize o aplicativo para contar os arquivos das pastas antes do backup.');
  }
  return p.getAppFoldersBackupPreview();
}

async function withBackupProgress(p, onProgress, task) {
  let handle = null;
  if (typeof onProgress === 'function' && typeof p.addListener === 'function') {
    try { handle = await p.addListener('backupProgress', onProgress); } catch (err) { handle = null; }
  }
  try { return await task(); } finally {
    try { if (handle && typeof handle.remove === 'function') await handle.remove(); } catch (err) {}
  }
}

export async function connectGoogleDrive({ clientId = '', clientSecret = '' } = {}) {
  const p = requirePlugin();
  return p.startOAuthLogin({
    clientId: String(clientId || '').trim(),
    clientSecret: String(clientSecret || '').trim()
  });
}

export async function disconnectGoogleDrive() {
  const p = requirePlugin();
  return p.disconnectDrive();
}

export async function runGoogleDriveBackup({
  includeLibrary = true,
  includeNotebooks = true,
  includeTranslations = true,
  includePrefs = true,
  includeExegesis = true,
  includeAppFolders = true,
  forceFull = false,
  onProgress = null
} = {}) {
  const p = requirePlugin();

  let notebooksJson = '';
  let translationsJson = '';
  let prefsJson = '';

  if (includeNotebooks) {
    const nbs = await readAllFromIndexedDb(NOTEBOOKS_DB, NOTEBOOKS_STORE, NOTEBOOKS_FALLBACK_KEY);
    if (nbs.length > 0) {
      notebooksJson = JSON.stringify({
        schema: 'estudo_biblico_notebooks_backup_v1',
        count: nbs.length,
        items: nbs
      });
    }
  }

  if (includeTranslations) {
    const trs = await readAllFromIndexedDb(TRANSLATIONS_DB, TRANSLATIONS_STORE, TRANSLATIONS_FALLBACK_KEY);
    if (trs.length > 0) {
      translationsJson = JSON.stringify({
        schema: 'estudo_biblico_translations_backup_v1',
        count: trs.length,
        items: trs
      });
    }
  }

  if (includePrefs || includeExegesis) {
    const payload = await collectSafePreferencesAndExegesisPayload({
      includeExegesis: Boolean(includeExegesis)
    });
    if (!includePrefs) {
      payload.entries = {};
    }
    prefsJson = JSON.stringify(payload);
  }

  return withBackupProgress(p, onProgress, () => p.backupToDrive({
    notebooksJson,
    translationsJson,
    prefsJson,
    includeLibrary: Boolean(includeLibrary),
    includeAppFolders: Boolean(includeAppFolders),
    forceFull: Boolean(forceFull)
  }));
}

export async function runGoogleDriveRestore({
  restoreLibrary = true,
  restoreNotebooks = true,
  restoreTranslations = true,
  restorePrefs = true,
  restoreExegesis = true,
  restoreAppFolders = true,
  onProgress = null
} = {}) {
  const p = requirePlugin();
  const res = await withBackupProgress(p, onProgress, () => p.restoreFromDrive({
    restoreLibrary: Boolean(restoreLibrary),
    restoreNotebooks: Boolean(restoreNotebooks),
    restoreTranslations: Boolean(restoreTranslations),
    restorePrefs: Boolean(restorePrefs || restoreExegesis),
    restoreAppFolders: Boolean(restoreAppFolders)
  }));

  let notebooksCount = 0;
  let translationsCount = 0;
  let prefsCount = 0;
  let exegesisRestored = null;

  if (res && res.libraryRestored) {
    invalidateLibraryCache({ keepCovers: false });
    clearLibraryReaderCaches();
  }

  if (restoreNotebooks && res && res.notebooksJson) {
    try {
      const parsed = JSON.parse(res.notebooksJson);
      const list = Array.isArray(parsed && parsed.items) ? parsed.items : (Array.isArray(parsed) ? parsed : []);
      notebooksCount = await writeAllToIndexedDb(NOTEBOOKS_DB, NOTEBOOKS_STORE, NOTEBOOKS_FALLBACK_KEY, list);
    } catch (err) {
      // ignora JSON malformado
    }
  }

  if (restoreTranslations && res && res.translationsJson) {
    try {
      const parsed = JSON.parse(res.translationsJson);
      const list = Array.isArray(parsed && parsed.items) ? parsed.items : (Array.isArray(parsed) ? parsed : []);
      translationsCount = await writeAllToIndexedDb(TRANSLATIONS_DB, TRANSLATIONS_STORE, TRANSLATIONS_FALLBACK_KEY, list);
    } catch (err) {
      // ignora
    }
  }

  if ((restorePrefs || restoreExegesis) && res && res.prefsJson) {
    const outPrefs = await restoreSafePreferencesAndExegesisPayload(res.prefsJson, {
      restoreExegesis: Boolean(restoreExegesis)
    });
    prefsCount = restorePrefs ? outPrefs.prefsCount : 0;
    exegesisRestored = outPrefs.exegesisRestored;
  }

  return {
    ok: Boolean(res && res.ok !== false),
    restoredAt: Number(res && res.restoredAt) || Date.now(),
    libraryRestored: Boolean(res && res.libraryRestored),
    notebooksCount,
    translationsCount,
    prefsCount,
    exegesisRestored,
    appFiles: (res && res.appFiles) || null
  };
}

// FIM google-drive-backup-service.js
