/**
 * Serviço de Backup Incremental no Google Drive (Fase 5 + Exegese v3 — OAuth 2.0 + escopo drive.file).
 * Empacota e restaura de forma segura:
 * - Biblioteca SQLite v6 (.eblib) via plugin nativo GoogleDriveBackup
 * - Cadernos do Notebook v2 (IndexedDB estudo_biblico_ai_notebooks_v1)
 * - Traduções PT-BR salvas (IndexedDB estudo_biblico_ai_translations_v1)
 * - Todas as configurações do aplicativo (varredura completa do
 *   localStorage: tema, fontes, Mapas, caneta e conjuntos de cores,
 *   busca, Estúdio Visual, Harpa, voz, prioridades, etiquetas do
 *   Catálogo, memória do Estudo etc.), para o celular receber e
 *   aplicar; fora só segredo, cache/fallback duplicado, log, contador
 *   de uso/cota, fila/estado passageiro e caminho/posição próprios de
 *   um aparelho — declarado no pacote, nunca recorte silencioso.
 *   Configuração que mora junto do segredo (IA, Google Cloud, voz na
 *   nuvem) viaja sem o segredo e volta preservando o segredo já
 *   cadastrado no aparelho que recebe.
 * - Anotações isoladas da Exegese
 *   (IndexedDB `estudo_biblico_exegesis_annotations_v1`: marcações 4 camadas, notas multi-âncora,
 *   estilos rápidos e edições isoladas da réplica)
 * - Os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/ (módulos, bancos,
 *   backups e dados salvos), com manifesto, progresso e conferência
 * - Fora: biblioteca do cartão (ex.: gospel/), pasta mysword/, arquivos
 *   convertidos (Exportacoes/, PDFs_Separados/ e PDFs corrigidos gerados;
 *   pedido do Fabio em 20/12/2026), chaves de API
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
import {
  exportShelvesSnapshot,
  importShelvesSnapshot
} from './library-shelves-store.js';
import {
  exportMuralsSnapshot,
  importMuralsSnapshot
} from './study-mural-store.js';
import {
  exportDesksSnapshot,
  importDesksSnapshot
} from './study-desks-store.js';
import {
  exportMarkupSessionsSnapshot,
  importMarkupSessionsSnapshot
} from './legacy-markup-sessions-store.js';
import {
  exportLibraryBookmarksSync,
  importLibraryBookmarksSync
} from './library-study-service.js';

const NOTEBOOKS_DB = 'estudo_biblico_ai_notebooks_v1';
const NOTEBOOKS_STORE = 'notebooks';
const NOTEBOOKS_FALLBACK_KEY = 'estudo_biblico_ai_notebooks_fallback_v1';

const TRANSLATIONS_DB = 'estudo_biblico_ai_translations_v1';
const TRANSLATIONS_STORE = 'translations';
const TRANSLATIONS_FALLBACK_KEY = 'estudo_biblico_ai_tr_fallback_v1';

// Somente chaves seguras — chaves de API (estudo_biblico_gemini_ai_v1 e
// segredos do Google Cloud) ficam estritamente de fora, sempre.
// Preferências: restauradas só com "Preferências" marcado.
// Fabio, 21/12/2026 às 21:48: reorganizar o backup para enviar TODAS
// as configurações ao celular (A55). A lista fixa antiga (14 chaves)
// deixava de fora a maioria das configurações salvas no aparelho
// (Mapas, caneta, conjuntos de cores, busca, Estúdio Visual, Harpa,
// voz, prioridades etc.). Agora a coleta varre o localStorage inteiro
// e leva toda chave do aplicativo que é configuração/estado do
// usuário, exceto o que está declarado em SETTINGS_EXCLUDED_* abaixo:
// segredo, cache/fallback duplicado, log, contador de uso/cota, fila
// ou estado passageiro e caminho/posição próprios de um aparelho
// (módulos mysword são independentes em cada aparelho). Configuração
// nova entra sozinha, sem precisar lembrar de listar aqui.
const SAFE_PREF_KEYS = Object.freeze([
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
  'estudo_biblico_tts_prefs_v2',
  'estudo_biblico_vs_nave_state_v1',
  'estudo_biblico_pdf_reviewed_v1',
  'gobible_cmp_bible_v1',
  'gobible_pulpit_v1'
]);

// Dados autorais do Fabio (A8): entram no backup e voltam com a parte
// de Exegese/estudos. Na restauração são MESCLADOS (união), nunca
// sobrescrevem apagando o que só existe neste aparelho.
const AUTHORIAL_LOCALSTORAGE_KEYS = Object.freeze([
  // HTML rico das notas simples + edições de versículo + estudos estruturados
  'estudo_biblico_exegesis_simple_notes_v1',
  'estudo_biblico_reader_verse_edits_v1',
  'estudo_biblico_studies_v1',
  // Caneta sobre o texto (traços, marcações e preferências da caneta)
  'estudo_biblico_exegesis_pen_strokes_v1',
  'estudo_biblico_exegesis_pen_text_marks_v1',
  'estudo_biblico_exegesis_pen_prefs_v1',
  // Fundação semântica do usuário + mapa de argumentos
  'go_bible_fundacao_grafo_v1',
  'go_bible_fundacao_citacoes_v1',
  'gobible_arg_map_user_v1',
  // Conversas salvas do Assistente IA (sem chave: a chave mora em outra)
  'estudo_biblico_gemini_sessions_v1',
  // Pastas do Editor de Texto + espelho dos estudos ricos (a fonte
  // principal é o IndexedDB gobible_rich_studies_v1, abaixo)
  'estudo_biblico_exegesis_study_folders_v1',
  'estudo_biblico_exegesis_studies_rich_v1'
]);

// Prefixos de chave que pertencem ao aplicativo. Chave de outro
// aplicativo/origem nunca entra nem volta.
const SETTINGS_KEY_PREFIXES = Object.freeze([
  'estudo_biblico_', 'gobible_', 'go_bible_', 'gb_', 'biblia_'
]);

// Fora das configurações enviadas, declarado (nunca recorte silencioso):
// cache/fallback duplicado do que já vai por IndexedDB, log/histórico
// de versão, contador de uso/cota, fila/estado passageiro, autorização
// do Drive, caminho de pasta/módulo deste aparelho e posição de tela
// dividida/barra própria do tablet.
const SETTINGS_EXCLUDED_KEYS = new Set([
  'estudo_biblico_active_map_module_v1',
  'estudo_biblico_active_open_note_v1',
  'estudo_biblico_active_photo_module_v1',
  'estudo_biblico_ai_bg_inflight_v1',
  'estudo_biblico_ai_bg_last_v1',
  'estudo_biblico_battery_opt_prompted_v1',
  'estudo_biblico_cloud_tts_usage_v1',
  'estudo_biblico_drive_auth_expired_v1',
  'estudo_biblico_epub_pdf_queue_v1',
  'estudo_biblico_error_logs_v1',
  'estudo_biblico_exegesis_studies_rich_meta_v1',
  'estudo_biblico_gcloud_usage_v1',
  'estudo_biblico_gemini_pro_monthly_v1',
  'estudo_biblico_gemini_quota_v1',
  'estudo_biblico_harpa_audio_folder_v1',
  'estudo_biblico_library_ai_autopilot_v1',
  'estudo_biblico_mock_dt_jobs_v1',
  'estudo_biblico_organizador_lotes_v1',
  'estudo_biblico_pdf_output_dir_v1',
  'estudo_biblico_tools_fm_v1',
  'estudo_biblico_version_history_v1',
  'estudo_biblico_ws_exegesis_active_v1',
  'gb_device_sync_last_at_v1',
  'gb_device_sync_last_error_v1',
  'go_bible_drive_modules_last_check_v1',
  'go_bible_drive_modules_last_result_v1',
  'go_bible_update_ignored_version_v1',
  'go_bible_update_last_check_v1',
  'gobible_stylus_dock_pos_v2'
]);
const SETTINGS_EXCLUDED_PREFIXES = Object.freeze([
  'estudo_biblico_split_', 'gobible_split_'
]);
const SETTINGS_EXCLUDED_SUFFIX = /(_fallback|_fb|_cache)(_v\d+)?$/;

// Configuração que mora na mesma chave que o segredo: a preferência
// viaja, o segredo fica. Na volta, mescla sobre o que o aparelho que
// recebe já tem — chave cadastrada no celular nunca é apagada nem
// substituída pelo backup.
const MIXED_SECRET_CONFIG_KEYS = Object.freeze({
  estudo_biblico_gemini_ai_v1: Object.freeze([
    'apiKey', 'proApiKey', 'freeApiKey',
    'proPausedMonth', 'proPausedReason', 'proCooldownUntil', 'freeCooldownUntil'
  ]),
  estudo_biblico_gcloud_cfg_v1: Object.freeze([
    'serviceAccount', 'publicApiKey', 'resourceApiKeys', 'pausedMonth', 'pausedReason'
  ]),
  estudo_biblico_cloud_tts_cfg_v1: Object.freeze([
    'customApiKey', 'pausedMonth', 'pausedReason'
  ])
});
// Rede de segurança para configuração futura: campo com nome de
// segredo é retirado de qualquer configuração enviada/restaurada.
const SECRET_FIELD_NAMES = new Set([
  'apiKey', 'proApiKey', 'freeApiKey', 'customApiKey', 'publicApiKey',
  'resourceApiKeys', 'private_key', 'client_secret', 'accessToken',
  'refreshToken', 'serviceAccount'
]);

function stripSecretFields(value) {
  if (Array.isArray(value)) return value.map(stripSecretFields);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [field, fieldValue] of Object.entries(value)) {
    if (SECRET_FIELD_NAMES.has(field)) continue;
    out[field] = stripSecretFields(fieldValue);
  }
  return out;
}

// Valor de configuração pronto para viajar: sem campo de segredo e,
// nas chaves mistas, sem o estado passageiro de pausa/cota.
function sanitizeSettingsRaw(key, raw) {
  let parsed;
  try { parsed = JSON.parse(raw); } catch (err) { return raw; }
  if (!parsed || typeof parsed !== 'object') return raw;
  const clean = stripSecretFields(parsed);
  for (const field of MIXED_SECRET_CONFIG_KEYS[key] || []) delete clean[field];
  return JSON.stringify(clean);
}

function isSettingsKey(key) {
  if (!key || AUTHORIAL_LOCALSTORAGE_KEYS.includes(key)) return false;
  if (SETTINGS_EXCLUDED_KEYS.has(key)) return false;
  if (SETTINGS_EXCLUDED_PREFIXES.some((prefix) => key.startsWith(prefix))) return false;
  if (SETTINGS_EXCLUDED_SUFFIX.test(key)) return false;
  return SETTINGS_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

// Todas as configurações salvas neste aparelho (chave -> valor bruto
// já sem segredo). É isto que o backup envia e o celular recebe.
function collectAllSettingsEntries() {
  const entries = {};
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!isSettingsKey(key)) continue;
      const raw = window.localStorage.getItem(key);
      if (raw !== null && raw !== undefined) entries[key] = sanitizeSettingsRaw(key, raw);
    }
  } catch (err) { /* sem localStorage: volta vazio, sem inventar */ }
  // Chave conhecida ainda sem valor salvo não entra: o aparelho que
  // recebe mantém o padrão dele, que é o mesmo padrão daqui.
  return entries;
}

// Estudos ricos (A4): fonte principal no IndexedDB, store kv.
const RICH_STUDIES_DB = 'gobible_rich_studies_v1';
const RICH_STUDIES_STORE = 'kv';
const RICH_STUDIES_KEY = 'rich-studies-list';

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
      // Sem versão fixa: banco já migrado para versão maior não pode
      // falhar com VersionError e cair no fallback antigo.
      const req = window.indexedDB.open(dbName);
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
            // Lista vazia no banco é verdade (apagou tudo): nunca
            // ressuscitar cadernos/traduções do fallback antigo.
            resolve(rows);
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
      const req = window.indexedDB.open(dbName);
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

function openRichStudiesDb() {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.indexedDB) { resolve(null); return; }
    try {
      const req = window.indexedDB.open(RICH_STUDIES_DB);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(RICH_STUDIES_STORE)) {
          db.createObjectStore(RICH_STUDIES_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (err) { resolve(null); }
  });
}

async function readRichStudiesSnapshot() {
  const db = await openRichStudiesDb();
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains(RICH_STUDIES_STORE)) return null;
    const value = await new Promise((resolve) => {
      const tx = db.transaction(RICH_STUDIES_STORE, 'readonly');
      const getReq = tx.objectStore(RICH_STUDIES_STORE).get(RICH_STUDIES_KEY);
      getReq.onsuccess = () => resolve(getReq.result || null);
      getReq.onerror = () => resolve(null);
    });
    if (value && Array.isArray(value.studies)) {
      return { savedAt: Number(value.savedAt) || 0, studies: value.studies };
    }
    if (Array.isArray(value)) return { savedAt: 0, studies: value };
    return null;
  } catch (err) {
    return null;
  } finally {
    try { db.close(); } catch (err) { /* noop */ }
  }
}

// União por id: o que só existe de um lado fica; em conflito vence o
// updatedAt maior (sem carimbo, fica o deste aparelho). Nunca apaga.
function mergeAuthorialLists(localList, backupList) {
  const byId = new Map();
  const noId = [];
  const put = (item, fromBackup) => {
    if (!item || typeof item !== 'object') return;
    const id = item.id !== undefined && item.id !== null ? String(item.id) : '';
    if (!id) { if (!fromBackup) noId.push(item); return; }
    const prev = byId.get(id);
    if (!prev) { byId.set(id, item); return; }
    if (fromBackup) {
      const prevTs = Number(prev.updatedAt) || Number(prev.createdAt) || 0;
      const nextTs = Number(item.updatedAt) || Number(item.createdAt) || 0;
      if (nextTs > prevTs) byId.set(id, item);
    }
  };
  (Array.isArray(localList) ? localList : []).forEach((item) => put(item, false));
  (Array.isArray(backupList) ? backupList : []).forEach((item) => put(item, true));
  return [...byId.values(), ...noId];
}

// Objetos autorais (caneta por alvo, grafos, sessões): união recursiva;
// listas por id/updatedAt; folha em conflito fica a do aparelho, salvo
// carimbo updatedAt/deletedAt maior no backup.
function mergeAuthorialValue(local, backup) {
  if (Array.isArray(local) && Array.isArray(backup)) {
    return mergeAuthorialLists(local, backup);
  }
  if (local && backup && typeof local === 'object' && typeof backup === 'object'
      && !Array.isArray(local) && !Array.isArray(backup)) {
    const localTs = Number(local.updatedAt || local.deletedAt) || 0;
    const backupTs = Number(backup.updatedAt || backup.deletedAt) || 0;
    if ((localTs || backupTs) && backupTs > localTs && ('updatedAt' in local || 'deletedAt' in local)) {
      return backup;
    }
    const out = { ...backup };
    for (const key of Object.keys(local)) {
      out[key] = Object.prototype.hasOwnProperty.call(backup, key)
        ? mergeAuthorialValue(local[key], backup[key])
        : local[key];
    }
    return out;
  }
  return local;
}

function mergeAuthorialRaw(localRaw, backupRaw) {
  if (!localRaw) return backupRaw;
  let local;
  let backup;
  try { local = JSON.parse(localRaw); } catch (err) { return backupRaw; }
  try { backup = JSON.parse(backupRaw); } catch (err) { return localRaw; }
  if (Array.isArray(local) && Array.isArray(backup)) {
    return JSON.stringify(mergeAuthorialLists(local, backup));
  }
  if (local && backup && typeof local === 'object' && typeof backup === 'object') {
    return JSON.stringify(mergeAuthorialValue(local, backup));
  }
  return localRaw;
}

async function restoreRichStudiesSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.studies)) return 0;
  const current = await readRichStudiesSnapshot();
  const merged = mergeAuthorialLists(
    current && Array.isArray(current.studies) ? current.studies : [],
    snapshot.studies
  );
  const db = await openRichStudiesDb();
  if (!db) return 0;
  try {
    if (!db.objectStoreNames.contains(RICH_STUDIES_STORE)) return 0;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(RICH_STUDIES_STORE, 'readwrite');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('cancelado'));
      tx.objectStore(RICH_STUDIES_STORE).put(
        { savedAt: Date.now(), studies: merged },
        RICH_STUDIES_KEY
      );
    });
    // Espelho leve acompanha, se couber (sem apagar o que já estava).
    try {
      window.localStorage.setItem(
        'estudo_biblico_exegesis_studies_rich_v1',
        JSON.stringify(merged)
      );
    } catch (err) { /* cota: o IndexedDB já gravou a lista completa */ }
    return merged.length;
  } catch (err) {
    return 0;
  } finally {
    try { db.close(); } catch (err) { /* noop */ }
  }
}


async function collectSnapshotOrThrow(nome, fn) {
  try { return await fn(); } catch (err) {
    throw new Error(`Não foi possível coletar ${nome} neste aparelho; nada foi enviado e a cópia anterior no Google Drive ficou intacta.`);
  }
}

export async function collectSafePreferencesAndExegesisPayload({ includePrefs = true, includeExegesis = true } = {}) {
  const entries = {};
  // Todas as configurações (21/12/2026): varredura completa, não só a
  // lista fixa antiga. Sincronização entre aparelhos chama com
  // includePrefs:false e continua levando só o autoral.
  const settingsEntries = includePrefs ? collectAllSettingsEntries() : {};
  Object.assign(entries, settingsEntries);
  if (includeExegesis) {
    for (const key of AUTHORIAL_LOCALSTORAGE_KEYS) {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw !== null && raw !== undefined) entries[key] = raw;
      } catch (err) { throw new Error('Não foi possível coletar os dados autorais neste aparelho; nada foi enviado e a cópia anterior no Google Drive ficou intacta.'); }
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
          edits: Array.isArray(snap.edits) ? snap.edits : [],
          tombstones: Array.isArray(snap.tombstones) ? snap.tombstones : []
        };
      }
    } catch (err) {
      throw new Error('Não foi possível coletar as anotações do Estudo neste aparelho; nada foi enviado e a cópia anterior no Google Drive ficou intacta.');
    }
  }

  // N28: pranchas da Lousa Caneta entram no backup consolidado.
  let stylusBoards = null;
  if (includeExegesis) {
    stylusBoards = await collectSnapshotOrThrow('a Lousa Caneta', () => exportStylusBoardsSnapshot());
  }

  // F3-7: estantes/coleções da Biblioteca (só a lista; nenhum
  // arquivo de livro entra nem é movido por causa delas).
  let libraryShelves = null;
  if (includeExegesis) {
    libraryShelves = await collectSnapshotOrThrow('as estantes da Biblioteca', () => exportShelvesSnapshot());
  }

  // F3-9: murais visuais de estudo (cartões, traços e setas).
  let studyMurals = null;
  if (includeExegesis) {
    studyMurals = await collectSnapshotOrThrow('os murais de estudo', () => exportMuralsSnapshot());
  }

  // F3-10: mesas de estudo salvas (fotografias de sessão).
  let studyDesks = null;
  if (includeExegesis) {
    studyDesks = await collectSnapshotOrThrow('as mesas de estudo', () => exportDesksSnapshot());
  }

  const richStudies = includeExegesis
    ? await collectSnapshotOrThrow('os estudos ricos', () => readRichStudiesSnapshot())
    : null;

  // Sessões salvas da ferramenta de criação removida (marcação por
  // cores) continuam dados autorais preservados no backup consolidado,
  // com o mesmo campo de antes; a ferramenta em si não existe mais.
  const myswordMarkupSessions = includeExegesis
    ? await collectSnapshotOrThrow('as sessões de marcação', () => exportMarkupSessionsSnapshot())
    : null;

  // S12: marcações da Biblioteca com identidade e lápide (só as
  // marcações; nenhum arquivo de livro viaja por aqui).
  const libraryBookmarks = includeExegesis
    ? await collectSnapshotOrThrow('as marcações da Biblioteca', () => exportLibraryBookmarksSync())
    : null;

  const settingsKeys = Object.keys(settingsEntries).sort();
  return {
    schema: 'estudo_biblico_prefs_backup_v3',
    excludesApiKeys: true,
    // Contagem e lista declaradas: dá para conferir o que viajou.
    settingsCount: settingsKeys.length,
    settingsKeys,
    settingsExcludes: 'chaves de API e segredos, cache/fallback duplicado, logs, contadores de uso/cota, filas e estado passageiro, caminhos de pasta/módulo e posição de tela dividida/barra deste aparelho',
    entries,
    exegesisAnnotations,
    stylusBoards,
    libraryShelves,
    studyMurals,
    studyDesks,
    richStudies,
    myswordMarkupSessions,
    libraryBookmarks
  };
}

export async function restoreSafePreferencesAndExegesisPayload(jsonStr, { restorePrefs = true, restoreExegesis = true } = {}) {
  if (!jsonStr || !String(jsonStr).trim()) {
    return { prefsCount: 0, authorialCount: 0, richStudiesCount: 0, exegesisRestored: null,
      items: [{ nome: restorePrefs ? 'Preferências' : 'Dados autorais', estado: 'ausente', esperado: 1, obtido: 0 }] };
  }
  const items = [];
  const addItem = (nome, estado, esperado = 1, obtido = estado === 'restaurado' ? 1 : 0) =>
    items.push({ nome, estado, esperado, obtido });
  try {
    const parsed = JSON.parse(jsonStr);
    const entries = parsed && parsed.entries && typeof parsed.entries === 'object'
      ? parsed.entries
      : null;

    let prefsCount = 0;
    let prefsExpected = 0;
    let authorialCount = 0;
    let authorialExpected = 0;
    if (entries) {
      // Preferências só voltam se marcadas (restorePrefs:false é
      // respeitado de verdade, não só zerado no relatório). Volta
      // TODA configuração do pacote (v3) e também a lista fixa dos
      // backups antigos (v2); chave fora do aplicativo, excluída
      // (caminho/estado deste aparelho) ou autoral não entra aqui.
      if (restorePrefs) {
        for (const key of Object.keys(entries)) {
          if (typeof entries[key] !== 'string') continue;
          if (!isSettingsKey(key) && !SAFE_PREF_KEYS.includes(key)) continue;
          prefsExpected++;
          try {
            const incoming = sanitizeSettingsRaw(key, entries[key]);
            if (MIXED_SECRET_CONFIG_KEYS[key]) {
              // Preferência de IA/Google Cloud/voz: aplica a do
              // backup preservando segredo e pausa já cadastrados
              // neste aparelho (nunca apaga chave do celular).
              let local = {};
              try { local = JSON.parse(window.localStorage.getItem(key) || '{}') || {}; } catch (err) { local = {}; }
              let next = {};
              try { next = JSON.parse(incoming) || {}; } catch (err) { next = {}; }
              const merged = { ...local, ...next };
              for (const field of MIXED_SECRET_CONFIG_KEYS[key]) {
                if (Object.prototype.hasOwnProperty.call(local, field)) merged[field] = local[field];
                else delete merged[field];
              }
              window.localStorage.setItem(key, JSON.stringify(merged));
            } else {
              window.localStorage.setItem(key, incoming);
            }
            if (window.localStorage.getItem(key) !== null) prefsCount++;
          } catch (err) { /* contado como falha no item Preferências */ }
        }
      }
      // Dados autorais voltam com a Exegese, mesclados (união).
      if (restoreExegesis) {
        for (const key of AUTHORIAL_LOCALSTORAGE_KEYS) {
          if (Object.prototype.hasOwnProperty.call(entries, key) && typeof entries[key] === 'string') {
            authorialExpected++;
            try {
              const localRaw = window.localStorage.getItem(key);
              window.localStorage.setItem(key, mergeAuthorialRaw(localRaw, entries[key]));
              if (window.localStorage.getItem(key) !== null) authorialCount++;
            } catch (err) { /* contado como falha no item Dados autorais */ }
          }
        }
      }
    }

    if (restorePrefs) addItem('Preferências', !entries || prefsExpected === 0 ? 'ausente' : (prefsCount === prefsExpected ? 'restaurado' : 'falhou'), prefsExpected, prefsCount);
    if (restoreExegesis) addItem('Dados autorais', !entries || authorialExpected === 0 ? 'ausente' : (authorialCount === authorialExpected ? 'restaurado' : 'falhou'), authorialExpected, authorialCount);
    const importItem = async (nome, value, fn) => {
      if (!restoreExegesis) return null;
      if (!value) { addItem(nome, 'ausente'); return null; }
      try { const out = await fn(value); addItem(nome, 'restaurado'); return out; }
      catch (err) { addItem(nome, 'falhou'); return null; }
    };
    let exegesisRestored = null;
    exegesisRestored = await importItem('Anotações do Estudo', parsed && parsed.exegesisAnnotations,
      (v) => importExegesisAnnotationsSnapshot(v, { merge: true }));
    await importItem('Lousa Caneta', parsed && parsed.stylusBoards, importStylusBoardsSnapshot);
    await importItem('Estantes da Biblioteca', parsed && parsed.libraryShelves, importShelvesSnapshot);
    await importItem('Murais de estudo', parsed && parsed.studyMurals, importMuralsSnapshot);
    await importItem('Mesas de estudo', parsed && parsed.studyDesks, async (v) => importDesksSnapshot(v));
    let richStudiesCount = 0;
    const richExpected = parsed && parsed.richStudies && Array.isArray(parsed.richStudies.studies)
      ? parsed.richStudies.studies.length : 0;
    if (restoreExegesis && parsed && parsed.richStudies) {
      richStudiesCount = await restoreRichStudiesSnapshot(parsed.richStudies).catch(() => 0);
      const reread = await readRichStudiesSnapshot().catch(() => null);
      const obtained = reread && Array.isArray(reread.studies) ? reread.studies.length : 0;
      addItem('Estudos ricos', obtained >= richExpected && (richExpected === 0 || richStudiesCount > 0) ? 'restaurado' : 'falhou', richExpected, obtained);
    } else if (restoreExegesis) addItem('Estudos ricos', 'ausente', 0, 0);
    await importItem('Sessões de marcação', parsed && parsed.myswordMarkupSessions, importMarkupSessionsSnapshot);
    const libraryBookmarksRestored = await importItem('Marcações da Biblioteca',
      parsed && parsed.libraryBookmarks, importLibraryBookmarksSync);
    return { prefsCount, authorialCount, richStudiesCount, exegesisRestored, libraryBookmarksRestored, items };
  } catch (err) {
    // B1: parse falhou = ilegível declarado, nunca sucesso silencioso.
    return { prefsCount: 0, authorialCount: 0, richStudiesCount: 0, exegesisRestored: null,
      items: [{ nome: restorePrefs ? 'Preferências' : 'Dados autorais', estado: 'ilegivel', esperado: 1, obtido: 0 }] };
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
      clientSecretSaved: false,
      canReadDriveModules: false,
      canWriteDriveModules: false,
      clientIdHint: '',
      lastBackupAt: 0,
      lastBackupSummary: '',
      lastRestoreAt: 0
    };
  }
  return p.getDriveStatus();
}

// Client ID salvo inteiro, só a pedido explícito (Mostrar/Copiar em
// Configurações → Dados & Offline → Backup): o status traz apenas a
// máscara, e sem isto o Fabio não tinha como pegar o valor do tablet
// para colar no celular (22/12/2026). O Client Secret nunca é
// devolvido por este caminho.
export async function getSavedGoogleDriveClientId() {
  const p = requirePlugin();
  if (typeof p.getSavedClientId !== 'function') {
    throw new Error('Atualize o aplicativo para mostrar ou copiar o Client ID salvo.');
  }
  const res = await p.getSavedClientId();
  const clientId = String((res && res.clientId) || '').trim();
  if (!clientId) {
    throw new Error('Não há Client ID salvo neste aparelho.');
  }
  return clientId;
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
      includePrefs: Boolean(includePrefs),
      includeExegesis: Boolean(includeExegesis)
    });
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


function countIndexedDbStore(dbName, storeName) {
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(dbName);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) { db.close(); resolve(0); return; }
        const countReq = db.transaction(storeName, 'readonly').objectStore(storeName).count();
        countReq.onsuccess = () => { const n = countReq.result || 0; db.close(); resolve(n); };
        countReq.onerror = () => { db.close(); resolve(-1); };
      };
      req.onerror = () => resolve(-1);
    } catch (err) { resolve(-1); }
  });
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
  let authorialCount = 0;
  let richStudiesCount = 0;
  let exegesisRestored = null;

  if (res && res.libraryRestored) {
    invalidateLibraryCache({ keepCovers: false });
    clearLibraryReaderCaches();
  }

  const items = [];
  if (restoreLibrary) items.push({ nome: 'Biblioteca', estado: res && res.libraryRestored ? 'restaurado' : 'ausente', esperado: 1, obtido: res && res.libraryRestored ? 1 : 0 });
  const restoreListItem = async (nome, json, db, store, fallback) => {
    if (!json) { items.push({ nome, estado: 'ausente', esperado: 1, obtido: 0 }); return 0; }
    let list;
    try {
      const parsed = JSON.parse(json);
      list = Array.isArray(parsed && parsed.items) ? parsed.items : (Array.isArray(parsed) ? parsed : null);
    } catch (err) { list = null; }
    if (!list) { items.push({ nome, estado: 'ilegivel', esperado: 1, obtido: 0 }); return 0; }
    const written = await writeAllToIndexedDb(db, store, fallback, list);
    const reread = await countIndexedDbStore(db, store);
    const ok = written === list.length && reread >= written;
    items.push({ nome, estado: ok ? 'restaurado' : 'falhou', esperado: list.length, obtido: ok ? written : Math.max(0, reread) });
    return ok ? written : 0;
  };
  if (restoreNotebooks) notebooksCount = await restoreListItem('Cadernos', res && res.notebooksJson, NOTEBOOKS_DB, NOTEBOOKS_STORE, NOTEBOOKS_FALLBACK_KEY);
  if (restoreTranslations) translationsCount = await restoreListItem('Traduções', res && res.translationsJson, TRANSLATIONS_DB, TRANSLATIONS_STORE, TRANSLATIONS_FALLBACK_KEY);

  if ((restorePrefs || restoreExegesis) && res && res.prefsJson) {
    const outPrefs = await restoreSafePreferencesAndExegesisPayload(res.prefsJson, {
      restorePrefs: Boolean(restorePrefs),
      restoreExegesis: Boolean(restoreExegesis)
    });
    prefsCount = outPrefs.prefsCount;
    authorialCount = outPrefs.authorialCount || 0;
    richStudiesCount = outPrefs.richStudiesCount || 0;
    exegesisRestored = outPrefs.exegesisRestored;
    items.push(...(outPrefs.items || []));
  } else if (restorePrefs || restoreExegesis) {
    items.push({ nome: restorePrefs ? 'Preferências' : 'Dados autorais', estado: 'ausente', esperado: 1, obtido: 0 });
  }
  if (restoreAppFolders) {
    const af = res && res.appFiles;
    const expected = Number(af && af.fileCount) || 0;
    const obtained = Number(af && af.restoredCount) || 0;
    items.push({ nome: 'Pastas do aplicativo', estado: !af || !af.manifestFound ? 'ausente' : (obtained >= expected ? 'restaurado' : 'falhou'), esperado: expected, obtido: obtained });
  }

  return {
    ok: Boolean(res && res.ok !== false),
    restoredAt: Number(res && res.restoredAt) || Date.now(),
    libraryRestored: Boolean(res && res.libraryRestored),
    notebooksCount,
    translationsCount,
    prefsCount,
    authorialCount,
    richStudiesCount,
    exegesisRestored,
    appFiles: (res && res.appFiles) || null,
    items
  };
}

// Sincronização entre aparelhos: arquivo dedicado no Drive, separado
// do backup completo (nunca sobrescreve preferencias_app.json).
export async function downloadDeviceSyncJson() {
  const p = requirePlugin();
  if (typeof p.downloadSyncJson !== 'function') {
    throw new Error('Atualize o aplicativo para sincronizar notas, Editor e marcações (inclusive da Biblioteca) entre aparelhos.');
  }
  return p.downloadSyncJson();
}

export async function uploadDeviceSyncJson(syncJson) {
  const p = requirePlugin();
  if (typeof p.uploadSyncJson !== 'function') {
    throw new Error('Atualize o aplicativo para sincronizar notas, Editor e marcações (inclusive da Biblioteca) entre aparelhos.');
  }
  return p.uploadSyncJson({ syncJson: String(syncJson || '') });
}

// ============================================================================
// CONFIGURAÇÕES ENTRE APARELHOS (Fabio, 21/12/2026 às 21:48)
// Enviar/receber TODAS as configurações sem baixar Biblioteca nem os
// arquivos das pastas: arquivo leve dedicado
// EstudoBiblicoDigital/Sincronizacao/configuracoes.json. No tablet,
// "Enviar configurações agora"; no celular, "Receber configurações
// neste aparelho" aplica tudo (sem chaves de API, que nunca viajam, e
// sem apagar as chaves já cadastradas no aparelho que recebe).
// ============================================================================

function deviceLabelForSettings() {
  try {
    return document.documentElement.dataset.gbDevice === 'celular' ? 'celular' : 'tablet';
  } catch (err) {
    return 'aparelho';
  }
}

export async function sendSettingsToDrive() {
  const p = requirePlugin();
  if (typeof p.uploadSettingsJson !== 'function') {
    throw new Error('Atualize o aplicativo para enviar as configurações ao outro aparelho.');
  }
  const payload = await collectSafePreferencesAndExegesisPayload({
    includePrefs: true,
    includeExegesis: false
  });
  const envelope = {
    schema: 'go_bible_settings_transfer_v1',
    sentAt: Date.now(),
    fromDevice: deviceLabelForSettings(),
    payload
  };
  const res = await p.uploadSettingsJson({ settingsJson: JSON.stringify(envelope) });
  return {
    ok: true,
    settingsCount: payload.settingsCount || 0,
    sentAt: Number(res && res.syncedAt) || envelope.sentAt,
    bytes: Number(res && res.bytes) || 0
  };
}

export async function receiveSettingsFromDrive() {
  const p = requirePlugin();
  if (typeof p.downloadSettingsJson !== 'function') {
    throw new Error('Atualize o aplicativo para receber as configurações do outro aparelho.');
  }
  const res = await p.downloadSettingsJson();
  if (!res || !res.exists || !res.settingsJson) {
    throw new Error('Ainda não há configurações enviadas no Google Drive. No tablet, toque em "Enviar configurações agora" e depois receba aqui.');
  }
  let parsed = null;
  try { parsed = JSON.parse(res.settingsJson); } catch (err) { parsed = null; }
  const payload = parsed && parsed.payload && typeof parsed.payload === 'object'
    ? parsed.payload
    : parsed;
  if (!payload || typeof payload !== 'object') {
    throw new Error('O arquivo de configurações no Google Drive está ilegível. Envie de novo pelo outro aparelho.');
  }
  const out = await restoreSafePreferencesAndExegesisPayload(JSON.stringify(payload), {
    restorePrefs: true,
    restoreExegesis: false
  });
  return {
    ok: true,
    settingsCount: out.prefsCount || 0,
    sentAt: Number(parsed && parsed.sentAt) || 0,
    fromDevice: String((parsed && parsed.fromDevice) || '')
  };
}

// FIM google-drive-backup-service.js
