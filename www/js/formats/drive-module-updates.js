/**
 * Módulos criados no Google Drive (pedido do Fabio, 21/12/2026).
 *
 * Os módulos que o Zé cria ficam na pasta "Módulos criados" do Drive
 * dele: Bíblia, Dicionários e Comentários com os módulos MySword
 * (versão no nome do arquivo, ex.:
 * Dicionario_Biblico_Wycliffe_v1.1.dct.mybible) e Go Bible com os
 * módulos próprios .ebapp do aplicativo (Fabio, 21/12/2026). Este
 * serviço procura nessas subpastas, compara a versão do nome com a do
 * módulo instalado e baixa a mais nova para EstudoBiblico/Download,
 * de onde o organizador registra como qualquer módulo movido para lá
 * (.ebapp vai para Modulos/Aplicacoes, MySword para a pasta dele).
 *
 * Limite técnico: a pasta foi criada fora do aplicativo, então o
 * escopo antigo do backup (drive.file, só arquivos criados pelo app)
 * não a enxerga. A conexão passou a pedir também drive.readonly
 * (somente leitura); quem já tinha conectado precisa reconectar uma
 * vez e autorizar a leitura. No aparelho, registrada a versão nova,
 * as antigas do mesmo módulo são apagadas e fica só a mais nova
 * (Fabio, 21/12/2026; limpeza nativa em ModuleVersionCleanup, só
 * módulo registrado dentro de EstudoBiblico/Modulos, identidade
 * conferida; se a nova falhar no download ou no registro, a antiga
 * fica).
 *
 * Envio (Fabio, 25/12/2026): módulo que ele adicionar em
 * EstudoBiblico/Download e o organizador registrar entra na fila de
 * envio; a verificação compara com a subpasta certa de Módulos
 * criados pelos mesmos critérios (§4.69/§4.70) e, ausente ou mais
 * novo que o de lá, sobe sozinho — colocou pelo celular, o tablet
 * baixa; colocou pelo tablet, o celular baixa. Só entra na fila o
 * que veio de EstudoBiblico/Download nesta passagem: o acervo já
 * instalado não é enviado em massa. Atualização conferida tira o
 * antigo do mesmo módulo de Módulos criados (lixeira do Drive);
 * nada fora dessa pasta é apagado. Enviar exige o escopo de escrita
 * do Drive: quem autorizou só leitura reconecta uma vez.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { isPhoneMode } from '../core/phone-mode.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { isRetiredEbAppFileName, clearEbAppCache } from './ebapp.js';
import {
  getGoogleDriveStatus,
  isGoogleDriveBackupAvailable
} from './google-drive-backup-service.js';
import {
  syncMjDriveBox,
  queueModulesForPriorityAudit
} from './mj-drive-box.js';

const LAST_CHECK_KEY = 'go_bible_drive_modules_last_check_v1';
const AUTO_DOWNLOAD_KEY = 'go_bible_drive_modules_auto_download_v1';
const LAST_RESULT_KEY = 'go_bible_drive_modules_last_result_v1';
const PENDING_KEY = 'go_bible_drive_modules_pending_v1';
// Arquivo do Drive já baixado pelo critério de data (Fabio,
// 25/12/2026): sem este registro, se o organizador preservar a data
// antiga do arquivo, a procura baixaria o mesmo arquivo em laço.
const DATE_DOWNLOADED_KEY = 'go_bible_drive_modules_date_downloaded_v1';
// Fila de envio (Fabio, 25/12/2026): módulos que o organizador
// registrou vindos de EstudoBiblico/Download e ainda não foram
// conferidos/enviados para Módulos criados. Sobrevive a fechar o
// aplicativo e a queda de rede; sai da fila quando o Drive já tem
// igual/mais novo ou quando o envio confere.
const UPLOAD_QUEUE_KEY = 'go_bible_drive_modules_upload_queue_v1';
// Lista dos módulos instalados neste aparelho no Drive (Fabio,
// 25/12/2026): arquivo estável na raiz de Módulos criados, um por
// aparelho (lista-modulos-tablet.json / lista-modulos-celular.json),
// para a MJ sempre saber os nomes dos módulos que ele tem e cruzar
// com candidatos. Primeira vez lista completa; depois só reenvia
// quando a impressão digital da lista mudar (módulo adicionado,
// removido ou atualizado) — sem mudança, não reenvia.
const INVENTORY_STATE_KEY = 'go_bible_drive_modules_inventory_v1';
const INVENTORY_KIND_LABELS = {
  bible: 'Bíblia',
  commentary: 'Comentário',
  dictionary: 'Dicionário',
  application: 'Aplicação'
};
// Destino do organizador -> subpasta de Módulos criados no Drive.
const UPLOAD_CATEGORY_BY_DESTINATION = {
  modulesBibles: 'Bíblia',
  modulesCommentaries: 'Comentários',
  modulesDictionaries: 'Dicionários',
  modulesApplications: 'Go Bible'
};
const UPLOAD_CATEGORY_BY_EXTENSION = {
  '.bbl.mybible': 'Bíblia',
  '.cmt.mybible': 'Comentários',
  '.dct.mybible': 'Dicionários',
  '.ebapp': 'Go Bible'
};

// Extensões de módulo aceitas na pasta (as mesmas que o organizador de
// EstudoBiblico/Download reconhece para Bíblia/Comentários/Dicionário).
const MODULE_EXTENSIONS = [
  '.bbl.mybible', '.cmt.mybible', '.dct.mybible', '.bok.mybible',
  '.mybible', '.ebapp'
];
// Base do Texto Original (25/12/2026): macula_bible.db mora na
// pasta Go Bible do Drive e baixa como módulo; o organizador de
// EstudoBiblico/Download já sabe guardá-la em Bancos/MACULA.
// Só este nome exato — .db genérico nunca entra.
const MACULA_FILE_NAME = 'macula_bible.db';

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.GoogleDriveBackup) return null;
  return cap.Plugins.GoogleDriveBackup;
}

export function isDriveModuleUpdateSupported() {
  const p = getPlugin();
  return Boolean(isGoogleDriveBackupAvailable()
    && p && typeof p.listDriveModuleFiles === 'function'
    && typeof p.downloadDriveModuleFile === 'function');
}

// Descritores de pacote/cobertura que não mudam a obra (mesma lista
// estreita da limpeza nativa ModuleVersionCleanup): saem do núcleo
// do nome na comparação, mas descritor contraditório explícito
// (com × sem, só AT × só NT, idioma diferente) separa edições.
const VARIANT_DESCRIPTORS = new Set([
  'completo', 'completa', 'completos', 'completas', 'integral',
  'at', 'nt', 'sem', 'com', 'nome', 'nomes',
  'hebraico', 'hebraica', 'hebraicos', 'hebraicas'
]);

// Versão em qualquer posição do nome ("_v14_" no meio vale tanto
// quanto "_v1.4" no fim; "versao_14" também), sempre com separador
// antes e depois para "Vida"/"Nivel2" não virarem versão. Com mais
// de um token, vale o último.
const VERSION_TOKEN_RE = /(?:^|[_\-\s.])(?:v|vers[aã]o|ver)[._\-\s]?(\d+(?:\.\d+)*)(?=$|[_\-\s.])/gi;

function identityTokens(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function coreOfTokens(tokens) {
  return tokens.filter((t) => !VARIANT_DESCRIPTORS.has(t)).join('');
}

/** Título/abreviação internos -> núcleo comparável com o nome. */
function internalCoreOf(value) {
  const withoutVersion = String(value || '')
    .replace(VERSION_TOKEN_RE, ' ')
    .replace(/(?<![\w])\d+(?:\.\d+)+(?![\w])/g, ' ');
  return coreOfTokens(identityTokens(withoutVersion));
}

function languageTokens(tokens) {
  const langs = new Set();
  for (const token of tokens) {
    if (token === 'pt' || token === 'ptbr' || token === 'portugues') langs.add('pt');
    else if (token === 'en' || token === 'eng' || token === 'ingles') langs.add('en');
    else if (token === 'es' || token === 'esp' || token === 'espanol') langs.add('es');
  }
  return langs;
}

/** Descritores explícitos contraditórios separam edições. */
function variantCompatible(tokensA, tokensB) {
  const a = new Set(tokensA || []);
  const b = new Set(tokensB || []);
  if ((a.has('sem') && b.has('com')) || (a.has('com') && b.has('sem'))) return false;
  const aAtOnly = a.has('at') && !a.has('nt');
  const bAtOnly = b.has('at') && !b.has('nt');
  const aNtOnly = a.has('nt') && !a.has('at');
  const bNtOnly = b.has('nt') && !b.has('at');
  if ((aAtOnly && bNtOnly) || (aNtOnly && bAtOnly)) return false;
  const complete = (s) => s.has('completo') || s.has('completa') || s.has('integral');
  if ((complete(a) && b.has('parcial')) || (complete(b) && a.has('parcial'))) return false;
  const langA = languageTokens(a);
  const langB = languageTokens(b);
  if (langA.size && langB.size && ![...langA].some((l) => langB.has(l))) return false;
  return true;
}

/**
 * Quebra o nome do arquivo em núcleo + versão.
 * "Dicionario_Biblico_Wycliffe_v1.1.dct.mybible"
 *   -> { base: 'dicionariobiblicowycliffe', version: [1,1], versionLabel: 'v1.1' }
 * "MMM_PT_COMPLETO_AT_NT_v14_sem_nomes_hebraicos.bbl.mybible"
 *   -> { base: 'mmmpt', version: [14], versionLabel: 'v14' } — o
 * mesmo núcleo de "MMM_PT.bbl.mybible" (sem versão): é atualização
 * dele, não módulo novo, e o arquivo antigo do Drive não baixa de
 * novo por cima da v14 instalada (Fabio, 25/12/2026).
 * Sem versão no nome -> version null (instalado antigo, anterior ao
 * padrão de versão no nome; qualquer versão no Drive conta como nova).
 */
export function parseModuleFileName(fileName) {
  const raw = String(fileName || '').trim();
  const lower = raw.toLowerCase();
  const ext = lower === MACULA_FILE_NAME
    ? '.db'
    : (MODULE_EXTENSIONS.find((e) => lower.endsWith(e)) || '');
  if (!ext) return null;
  const stem = raw.slice(0, raw.length - ext.length)
    .replace(/\s*\(\d+\)\s*$/, '');
  let version = null;
  let versionLabel = '';
  const cleaned = stem.replace(VERSION_TOKEN_RE, (whole, digits) => {
    version = digits.split('.').map((n) => Number(n) || 0);
    versionLabel = `v${digits}`;
    return ' ';
  });
  const tokens = identityTokens(cleaned);
  return {
    fileName: raw,
    base: coreOfTokens(tokens),
    tokens,
    extension: ext,
    version,
    versionLabel
  };
}

/**
 * Mesmo módulo entre arquivo do Drive e instalado (ou entre dois do
 * Drive): mesmo núcleo do nome sem descritores de variante, sem
 * descritor contraditório, na mesma extensão (genérica .mybible casa
 * com a específica). Instalado também casa pelo título/abreviação
 * internos quando o nome do arquivo do Drive é o núcleo deles —
 * arquivo renomeado continua sendo o módulo que já está no aparelho.
 */
function sameDriveModule(remote, other) {
  const extOk = remote.extension === other.extension
    || remote.extension === '.mybible' || other.extension === '.mybible';
  if (!extOk) return false;
  if (!variantCompatible(remote.tokens, other.tokens)) return false;
  if (other.titleTokens && !variantCompatible(remote.tokens, other.titleTokens)) {
    return false;
  }
  // Nome de arquivo idêntico é o mesmo módulo mesmo com núcleo
  // curto ("NT_v1.bbl.mybible"): sem isto, o igual subiria/baixaria
  // de novo em laço por não casar na identidade.
  if (remote.fileName && remote.fileName === other.fileName) return true;
  if (remote.base.length >= 3 && remote.base === other.base) return true;
  if (remote.base.length >= 4
      && (remote.base === other.titleCore || remote.base === other.abbrCore)) {
    return true;
  }
  return false;
}

/** Versão marcada dentro do módulo (título/abreviação internos). */
function internalVersionOf(value) {
  let version = null;
  String(value || '').replace(VERSION_TOKEN_RE, (whole, digits) => {
    version = digits.split('.').map((n) => Number(n) || 0);
    return ' ';
  });
  return version;
}

/** Data de envio/modificação do Drive em ms; 0 quando ausente/inválida. */
function driveDateMs(file) {
  const ms = Date.parse(String((file && file.modifiedTime) || ''));
  return Number.isFinite(ms) ? ms : 0;
}

/** -1 a mais velha, 0 igual, 1 a mais nova. Sem versão = mais velha que qualquer versão. */
export function compareModuleVersions(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Decide, para cada arquivo do Drive, se é novo, atualização ou já
 * está no aparelho na mesma versão (ou mais nova). Puro, testável.
 * installed: nomes de arquivo dos módulos registrados, ou objetos
 * { name/fileName, fileSize, title, abbr } (o tamanho entra na
 * comparação do .ebapp, abaixo; título/abreviação internos casam
 * arquivo renomeado com o módulo já instalado). remoteFiles:
 * [{ id, name, category, sizeBytes, md5, modifiedTime }] — category
 * é a subpasta (Bíblia, Dicionários, Comentários ou Go Bible).
 *
 * Módulo próprio .ebapp (subpasta Go Bible) costuma não ter versão no
 * nome (ex.: HarpaCrista.ebapp): sem versão dos dois lados, presença
 * com o mesmo tamanho conta como já instalado igual e não baixa de
 * novo; tamanho diferente é arquivo refeito no Drive e baixa (o
 * organizador sempre substitui o .ebapp de destino, então não entra
 * em laço). Com versão no nome, vale a versão, como no MySword.
 *
 * Ordem dos critérios (Fabio, 25/12/2026): 1) versão — no nome do
 * arquivo ou marcada dentro do módulo instalado (título/abreviação);
 * versão existente manda sobre data, sempre. 2) Sem versão
 * comparável dos dois lados, vale a data de envio/modificação no
 * Drive contra a data do arquivo instalado: arquivo do Drive mais
 * novo e com tamanho diferente é atualização e baixa; mesmo tamanho
 * conta como o mesmo arquivo reenviado e não baixa. O que já foi
 * baixado por data (dateDownloaded: { chave: modifiedTime }) não
 * baixa de novo — sem laço. Edição diferente nunca funde (§4.69).
 */
/** Nome + identidade interna (título/abreviação/versão de dentro). */
function parseInstalledModule(item) {
  const name = typeof item === 'string'
    ? item
    : String((item && (item.fileName || item.name
      || String(item.path || '').split(/[\\/]/).pop())) || '');
  const parsed = parseModuleFileName(name);
  if (!parsed) return null;
  parsed.fileSize = typeof item === 'string'
    ? 0 : Number(item && (item.fileSize ?? item.sizeBytes)) || 0;
  parsed.titleCore = typeof item === 'string'
    ? '' : internalCoreOf(item && (item.originalTitle || item.title));
  parsed.abbrCore = typeof item === 'string'
    ? '' : internalCoreOf(item && (item.originalAbbr || item.abbr));
  parsed.titleTokens = typeof item === 'string'
    ? [] : identityTokens(item && (item.originalTitle || item.title));
  parsed.lastModified = typeof item === 'string'
    ? 0 : Number(item && item.lastModified) || 0;
  // Versão marcada dentro do módulo manda como a do nome: vale a
  // maior das duas (nome, título interno, abreviação interna).
  if (typeof item !== 'string') {
    const internal = [item && (item.originalTitle || item.title),
      item && (item.originalAbbr || item.abbr)]
      .map(internalVersionOf)
      .filter(Boolean)
      .sort(compareModuleVersions)
      .pop() || null;
    if (compareModuleVersions(internal, parsed.version) > 0) {
      parsed.version = internal;
      parsed.versionLabel = `v${internal.join('.')}`;
    }
  }
  return parsed;
}

export function planDriveModuleUpdates(installed, remoteFiles, dateDownloaded = {}) {
  const installedParsed = [];
  for (const item of installed || []) {
    const parsed = parseInstalledModule(item);
    if (parsed) installedParsed.push(parsed);
  }

  // No Drive pode haver mais de uma versão do mesmo módulo (inclusive
  // com nome variante, ex.: MMM_PT e MMM_PT_COMPLETO_AT_NT_v14_...):
  // vale a maior versão de cada módulo, sem baixar as duas.
  const remoteGroups = [];
  for (const file of remoteFiles || []) {
    const parsed = parseModuleFileName(file && file.name);
    if (!parsed) continue;
    // .ebapp aposentado (aplicação removida/transformado em MySword)
    // que ainda estiver na pasta Go Bible do Drive não baixa de
    // novo: sem isso, a limpeza do aparelho e a procura entrariam
    // em laço de baixar/apagar. Nada é apagado do Drive.
    if (isRetiredEbAppFileName(parsed.fileName)) continue;
    const group = remoteGroups.find((g) => sameDriveModule(parsed, g.parsed));
    if (!group) {
      remoteGroups.push({ file, parsed });
    } else {
      const cmp = compareModuleVersions(parsed.version, group.parsed.version);
      // Versão manda; empatando (inclusive sem versão dos dois
      // lados), vale o envio mais novo no Drive (Fabio, 25/12/2026).
      if (cmp > 0 || (cmp === 0 && driveDateMs(file) > driveDateMs(group.file))) {
        group.file = file;
        group.parsed = parsed;
      }
    }
  }

  const updates = [];
  const upToDate = [];
  for (const { file, parsed } of remoteGroups) {
    const copies = installedParsed.filter((copy) => sameDriveModule(parsed, copy));
    // Instalado que manda na comparação: a maior versão; empatando,
    // qualquer cópia com o mesmo tamanho do arquivo do Drive prova
    // que ele já está no aparelho igual.
    let installedBest = null;
    for (const copy of copies) {
      if (!installedBest
          || compareModuleVersions(copy.version, installedBest.version) > 0) {
        installedBest = copy;
      }
    }
    const remoteSize = Number(file.sizeBytes) || 0;
    const sameSizeInstalled = installedBest && remoteSize > 0 && copies.some(
      (copy) => compareModuleVersions(copy.version, installedBest.version) === 0
        && copy.fileSize === remoteSize);
    const entry = {
      id: String(file.id || ''),
      name: parsed.fileName,
      category: String(file.category || ''),
      sizeBytes: remoteSize,
      md5: String(file.md5 || ''),
      modifiedTime: String(file.modifiedTime || ''),
      remoteVersionLabel: parsed.versionLabel,
      installedVersionLabel: installedBest ? installedBest.versionLabel : '',
      installedFileName: installedBest ? installedBest.fileName : '',
      kind: !installedBest ? 'novo' : 'atualizacao'
    };
    const versionCmp = installedBest
      ? compareModuleVersions(parsed.version, installedBest.version) : 1;
    // .ebapp sem versão nova no nome, mas com tamanho diferente do
    // instalado: foi refeito no Drive e baixa. MySword na mesma
    // versão não baixa por tamanho (o organizador preserva cópia
    // diferente mais recente e a busca entraria em laço).
    const ebappRefreshed = Boolean(installedBest) && versionCmp === 0
      && (parsed.extension === '.ebapp' || parsed.extension === '.db')
      && remoteSize > 0
      && installedBest.fileSize > 0 && !sameSizeInstalled;
    // Sem versão comparável (nenhuma dos dois lados — nem no nome,
    // nem marcada dentro do instalado): a data de envio no Drive
    // desempata (Fabio, 25/12/2026). Só baixa se o envio é mais novo
    // que o arquivo instalado E o tamanho difere (mesmo tamanho =
    // mesmo arquivo reenviado) E este envio ainda não foi baixado
    // por data. Versão de qualquer lado desliga o critério de data.
    const noVersionEitherSide = !parsed.version
      && Boolean(installedBest) && !installedBest.version;
    const installedDateMs = copies.reduce(
      (max, copy) => Math.max(max, copy.lastModified || 0), 0);
    const dateKey = `${parsed.base}|${parsed.extension}|${entry.id}`;
    const dateRefreshed = noVersionEitherSide
      && parsed.extension !== '.ebapp' && parsed.extension !== '.db'
      && driveDateMs(file) > 0 && installedDateMs > 0
      && driveDateMs(file) > installedDateMs
      && remoteSize > 0 && installedBest.fileSize > 0 && !sameSizeInstalled
      && String((dateDownloaded || {})[dateKey] || '') !== entry.modifiedTime;
    entry.criterion = !installedBest ? 'novo'
      : versionCmp > 0 ? 'versao'
        : dateRefreshed ? 'data' : 'tamanho';
    entry.dateKey = dateRefreshed ? dateKey : '';
    if (!installedBest || versionCmp > 0 || ebappRefreshed || dateRefreshed) {
      updates.push(entry);
    } else {
      upToDate.push(entry);
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
  updates.sort(byName);
  upToDate.sort(byName);
  return { updates, upToDate };
}

/**
 * Decide, para cada módulo da fila de envio (veio de
 * EstudoBiblico/Download e foi registrado), se sobe para Módulos
 * criados ou se o Drive já tem igual/mais novo. Puro, testável.
 * candidates: [{ name/fileName, path, category, sizeBytes,
 * lastModified, title, abbr }]. remoteFiles como no plano de
 * download. Mesma ordem de critérios (§4.70), espelhada:
 * 1) versão manda — local maior sobe e tira o antigo; Drive maior
 *    nunca é rebaixado pelo envio. Sem versão local sobre Drive
 *    versionado não sobe (versão existente manda sobre data).
 * 2) Versão igual ou nenhuma dos dois lados: mesmo tamanho é o
 *    mesmo arquivo (inclusive o que acabou de baixar do Drive e
 *    passou pelo organizador — nunca sobe de volta em laço);
 *    tamanho diferente e arquivo local mais novo que o envio no
 *    Drive é atualização e sobe; local mais velho não sobrescreve.
 * Edição diferente nunca funde (§4.69) e .ebapp aposentado não sobe.
 */
export function planDriveModuleUploads(candidates, remoteFiles) {
  const remoteParsed = [];
  for (const file of remoteFiles || []) {
    const parsed = parseModuleFileName(file && file.name);
    if (parsed) remoteParsed.push({ file, parsed });
  }

  // Mesmo módulo duas vezes na fila: vale a maior versão; empatando,
  // o arquivo local mais novo.
  const candidateGroups = [];
  for (const item of candidates || []) {
    const parsed = parseInstalledModule(item);
    if (!parsed) continue;
    const group = candidateGroups.find((g) => sameDriveModule(parsed, g.parsed)
      && variantCompatible(parsed.tokens, g.parsed.tokens));
    if (!group) {
      candidateGroups.push({ item, parsed });
    } else {
      const cmp = compareModuleVersions(parsed.version, group.parsed.version);
      if (cmp > 0 || (cmp === 0 && parsed.lastModified > group.parsed.lastModified)) {
        group.item = item;
        group.parsed = parsed;
      }
    }
  }

  const uploads = [];
  const skipped = [];
  for (const { item, parsed } of candidateGroups) {
    const category = String((item && item.category) || '')
      || UPLOAD_CATEGORY_BY_EXTENSION[parsed.extension] || '';
    const entry = {
      name: parsed.fileName,
      path: String((item && item.path) || ''),
      category,
      sizeBytes: parsed.fileSize,
      localVersionLabel: parsed.versionLabel
    };
    if (isRetiredEbAppFileName(parsed.fileName)) {
      skipped.push({ ...entry, reason: 'aposentado' });
      continue;
    }
    if (!category || !parsed.fileSize) {
      skipped.push({ ...entry, reason: 'sem-pasta-ou-tamanho' });
      continue;
    }
    const remotes = remoteParsed.filter(
      (r) => sameDriveModule(r.parsed, parsed));
    if (!remotes.length) {
      uploads.push({ ...entry, kind: 'novo', criterion: 'novo', replaceIds: [] });
      continue;
    }
    let remoteBest = remotes[0];
    for (const r of remotes) {
      const cmp = compareModuleVersions(r.parsed.version, remoteBest.parsed.version);
      if (cmp > 0 || (cmp === 0
          && driveDateMs(r.file) > driveDateMs(remoteBest.file))) {
        remoteBest = r;
      }
    }
    const versionCmp = compareModuleVersions(
      parsed.version, remoteBest.parsed.version);
    const remoteSize = Number(remoteBest.file.sizeBytes) || 0;
    const sameSizeRemote = remoteSize > 0 && remotes.some(
      (r) => compareModuleVersions(r.parsed.version, remoteBest.parsed.version) === 0
        && (Number(r.file.sizeBytes) || 0) === parsed.fileSize);
    const localNewer = parsed.lastModified > 0
      && driveDateMs(remoteBest.file) > 0
      && parsed.lastModified > driveDateMs(remoteBest.file);
    const replaceIds = remotes.map((r) => String(r.file.id || '')).filter(Boolean);
    if (versionCmp > 0) {
      uploads.push({
        ...entry, kind: 'atualizacao', criterion: 'versao', replaceIds
      });
    } else if (versionCmp < 0) {
      skipped.push({
        ...entry,
        reason: parsed.version ? 'drive-mais-novo' : 'sem-versao-sobre-versionado'
      });
    } else if (sameSizeRemote) {
      skipped.push({ ...entry, reason: 'ja-esta' });
    } else if (localNewer) {
      uploads.push({
        ...entry, kind: 'atualizacao', criterion: 'data', replaceIds
      });
    } else {
      skipped.push({ ...entry, reason: 'drive-mais-novo' });
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
  uploads.sort(byName);
  skipped.sort(byName);
  return { uploads, skipped };
}

export function isAutoDownloadEnabled() {
  try {
    return window.localStorage.getItem(AUTO_DOWNLOAD_KEY) !== '0';
  } catch (err) {
    return true;
  }
}

export function setAutoDownloadEnabled(enabled) {
  try {
    window.localStorage.setItem(AUTO_DOWNLOAD_KEY, enabled ? '1' : '0');
  } catch (err) { /* sem persistência: vale o padrão ligado */ }
}

export function lastDriveModuleCheck() {
  try {
    const raw = window.localStorage.getItem(LAST_RESULT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function saveLastResult(result) {
  try {
    window.localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    window.localStorage.setItem(LAST_RESULT_KEY, JSON.stringify(result));
  } catch (err) { /* resumo é conveniência, não bloqueia */ }
}

async function installedModules() {
  // Sem filtro de tipo: a lista traz Bíblia/Comentários/Dicionários
  // MySword e também os módulos próprios .ebapp (Aplicações), que é
  // o que a subpasta Go Bible compara.
  const res = await nativeBridge.listModules();
  const modules = res && Array.isArray(res.modules) ? res.modules : [];
  const installed = modules
    .map((m) => ({
      fileName: String((m && (m.fileName
        || String(m.path || '').split(/[\\/]/).pop())) || ''),
      path: String((m && m.path) || ''),
      fileSize: Number(m && m.fileSize) || 0,
      lastModified: Number(m && m.lastModified) || 0,
      // Identidade interna: arquivo do Drive renomeado casa com o
      // módulo instalado pelo título/abreviação, não só pelo nome.
      title: String((m && (m.originalTitle || m.title)) || ''),
      abbr: String((m && (m.originalAbbr || m.abbr)) || ''),
      resourceKind: String((m && m.resourceKind) || ''),
      language: String((m && m.language) || '')
    }))
    .filter((m) => m.fileName);
  // macula_bible.db não é módulo registrado: sem isto, baixaria de
  // novo (392 MB) a cada procura. Instalada e válida, entra na
  // comparação pelo tamanho, como .ebapp.
  try {
    if (typeof nativeBridge.getMaculaDb === 'function') {
      const macula = await nativeBridge.getMaculaDb();
      if (macula && macula.valid && macula.path) {
        installed.push({
          fileName: MACULA_FILE_NAME,
          fileSize: Number(macula.sizeBytes) || 0
        });
      }
    }
  } catch (err) { /* sem base: ela entra como nova e baixa */ }
  return installed;
}

/**
 * Monta a lista dos módulos instalados (puro, testável): nomes de
 * Bíblias/Comentários/Dicionários/Aplicações registrados neste
 * aparelho, ordenados pt-BR por tipo e nome do arquivo. A base do
 * Texto Original (macula_bible.db) não é módulo e fica fora.
 */
export function buildModuleInventory(installed, deviceLabel, generatedAt) {
  const seen = new Set();
  const modules = [];
  for (const m of installed || []) {
    const fileName = String((m && m.fileName) || '').trim();
    if (!fileName || fileName.toLowerCase() === MACULA_FILE_NAME) continue;
    const kind = INVENTORY_KIND_LABELS[m.resourceKind]
      || (fileName.toLowerCase().endsWith('.ebapp') ? 'Aplicação'
        : fileName.toLowerCase().endsWith('.bbl.mybible') ? 'Bíblia'
          : fileName.toLowerCase().endsWith('.cmt.mybible') ? 'Comentário'
            : fileName.toLowerCase().endsWith('.dct.mybible') ? 'Dicionário'
              : 'Outro');
    const key = `${kind}|${fileName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    modules.push({
      tipo: kind,
      nomeArquivo: fileName,
      titulo: String((m && m.title) || ''),
      abreviacao: String((m && m.abbr) || ''),
      idioma: String((m && m.language) || ''),
      tamanhoBytes: Number(m && m.fileSize) || 0
    });
  }
  const kindOrder = { 'Bíblia': 0, 'Comentário': 1, 'Dicionário': 2, 'Aplicação': 3, 'Outro': 4 };
  modules.sort((a, b) => (kindOrder[a.tipo] - kindOrder[b.tipo])
    || a.nomeArquivo.localeCompare(b.nomeArquivo, 'pt-BR'));
  const counts = {};
  for (const m of modules) counts[m.tipo] = (counts[m.tipo] || 0) + 1;
  return {
    aparelho: deviceLabel,
    geradoEm: generatedAt,
    total: modules.length,
    contagens: counts,
    modulos: modules
  };
}

/** Impressão digital estável da lista (sem a data de geração). */
export function moduleInventoryFingerprint(inventory) {
  const text = JSON.stringify((inventory && inventory.modulos) || []);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${text.length}-${h1.toString(16)}-${h2.toString(16)}`;
}

function loadInventoryState() {
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(INVENTORY_STATE_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function saveInventoryState(state) {
  try {
    window.localStorage.setItem(INVENTORY_STATE_KEY, JSON.stringify(state));
  } catch (err) { /* sem registro, a próxima verificação reenvia */ }
}

/** Estado da lista no Drive para a tela de Fontes declarar. */
export function moduleInventoryStatus() {
  const state = loadInventoryState();
  const deviceLabel = isPhoneMode() ? 'celular' : 'tablet';
  return {
    deviceLabel,
    fileName: `lista-modulos-${deviceLabel}.json`,
    path: `Módulos criados/lista-modulos-${deviceLabel}.json`,
    total: state ? Number(state.total) || 0 : 0,
    sentAt: state ? Number(state.sentAt) || 0 : 0,
    pending: Boolean(state && state.pending)
  };
}

/**
 * Envia a lista ao Drive só quando ela mudou desde o último envio
 * confirmado (Fabio, 25/12/2026). Falha de rede/autorização não
 * derruba a verificação: fica pendente e a próxima verificação
 * (abertura, 6 horas, botão manual ou módulo novo registrado)
 * tenta de novo sozinha. Devolve { sent, total, fileName }.
 */
async function syncModuleInventory(plugin, canWrite) {
  const deviceLabel = isPhoneMode() ? 'celular' : 'tablet';
  const fileName = `lista-modulos-${deviceLabel}.json`;
  const installed = await installedModules();
  const inventory = buildModuleInventory(
    installed, deviceLabel, new Date().toISOString());
  const fingerprint = moduleInventoryFingerprint(inventory);
  const previous = loadInventoryState();
  if (previous && previous.fingerprint === fingerprint
      && previous.fileName === fileName && !previous.pending) {
    return { sent: false, total: inventory.total, fileName };
  }
  if (!canWrite || typeof plugin.uploadModuleInventoryJson !== 'function') {
    saveInventoryState({
      fingerprint, fileName, total: inventory.total,
      sentAt: previous ? Number(previous.sentAt) || 0 : 0, pending: true
    });
    return { sent: false, pending: true, total: inventory.total, fileName };
  }
  try {
    const res = await plugin.uploadModuleInventoryJson({
      fileName,
      inventoryJson: JSON.stringify(inventory, null, 1)
    });
    if (res && res.ok === true) {
      saveInventoryState({
        fingerprint, fileName, total: inventory.total,
        sentAt: Date.now(), pending: false
      });
      return { sent: true, total: inventory.total, fileName };
    }
    saveInventoryState({
      fingerprint, fileName, total: inventory.total,
      sentAt: previous ? Number(previous.sentAt) || 0 : 0, pending: true
    });
    return { sent: false, pending: true, total: inventory.total, fileName };
  } catch (err) {
    saveInventoryState({
      fingerprint, fileName, total: inventory.total,
      sentAt: previous ? Number(previous.sentAt) || 0 : 0, pending: true
    });
    return { sent: false, pending: true, total: inventory.total, fileName };
  }
}

let checkInFlight = null;
let resumeTimer = null;
let resumeAttempt = 0;

// Perda de rede/DNS no meio do lote (Fabio, 25/12/2026): o lote
// baixou 2 módulos e tentou dezenas de arquivos um a um com o mesmo
// erro de DNS por extenso. Perda de rede PARA o lote na hora: o
// arquivo da vez e os seguintes viram pendentes guardados, e a
// retomada é sozinha quando a rede voltar (evento online, volta ao
// primeiro plano ou espera crescente), sem Fabio tocar em nada.
export function isDriveNetworkLoss(err) {
  if (err && err.code === 'DRIVE_NETWORK_LOST') return true;
  const msg = String((err && err.message) || err || '');
  return /sem internet|falha de DNS|nenhuma rede ativa|não conseguiu localizar o servidor|conexão com o Google foi cortada|não conseguiu abrir a conexão/i
    .test(msg);
}

function loadDateDownloaded() {
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(DATE_DOWNLOADED_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function recordDateDownloaded(entry) {
  if (!entry || !entry.dateKey) return;
  try {
    const all = loadDateDownloaded();
    all[entry.dateKey] = entry.modifiedTime;
    window.localStorage.setItem(DATE_DOWNLOADED_KEY, JSON.stringify(all));
  } catch (err) { /* sem registro, a data do arquivo baixado segura */ }
}

function savePending(names) {
  try {
    if (names && names.length) {
      window.localStorage.setItem(PENDING_KEY, JSON.stringify({
        at: Date.now(), names
      }));
    } else {
      window.localStorage.removeItem(PENDING_KEY);
    }
  } catch (err) { /* pendente é conveniência de retomada */ }
}

export function pendingDriveModules() {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && Array.isArray(parsed.names) ? parsed.names : [];
  } catch (err) {
    return [];
  }
}

export function pendingUploadModules() {
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(UPLOAD_QUEUE_KEY) || 'null');
    return Array.isArray(parsed)
      ? parsed.filter((e) => e && e.name && e.path) : [];
  } catch (err) {
    return [];
  }
}

function saveUploadQueue(queue) {
  try {
    if (queue && queue.length) {
      window.localStorage.setItem(UPLOAD_QUEUE_KEY, JSON.stringify(queue));
    } else {
      window.localStorage.removeItem(UPLOAD_QUEUE_KEY);
    }
  } catch (err) { /* fila é conveniência de retomada */ }
}

/**
 * Registra na fila de envio os módulos que o organizador acabou de
 * mover de EstudoBiblico/Download para a pasta deles (Fabio,
 * 25/12/2026). Só esses sobem: o acervo já instalado não entra.
 * Módulo baixado do Drive também passa por aqui, mas a comparação
 * reconhece o mesmo arquivo lá e não sobe de volta.
 */
export function recordModulesFromDownload(moved) {
  const items = (Array.isArray(moved) ? moved : [])
    .filter((m) => m && UPLOAD_CATEGORY_BY_DESTINATION[m.destinationKey]
      && m.name && m.toPath && parseModuleFileName(m.name)
      && !isRetiredEbAppFileName(m.name));
  if (!items.length) return 0;
  const queue = pendingUploadModules();
  let added = 0;
  for (const m of items) {
    const entry = {
      name: String(m.name),
      path: String(m.toPath),
      category: UPLOAD_CATEGORY_BY_DESTINATION[m.destinationKey],
      at: Date.now()
    };
    const existing = queue.findIndex((e) => e.path === entry.path);
    if (existing >= 0) queue[existing] = entry;
    else { queue.push(entry); added++; }
  }
  saveUploadQueue(queue);
  bindResumeListeners();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new window.Event('gb:drive-module-upload-wanted'));
  }
  return added;
}

function resumePending() {
  if ((!pendingDriveModules().length && !pendingUploadModules().length)
      || checkInFlight) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  checkDriveModuleUpdates({ download: true }).then((res) => {
    if ((res.downloaded || []).length || (res.uploaded || []).length) {
      eventBus.emit(EVENTS.TOAST, res.message);
    }
  }).catch(() => { /* retomada automática nunca vira erro na tela */ });
}

function scheduleResume() {
  if (resumeTimer || typeof window === 'undefined') return;
  const waits = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];
  const wait = waits[Math.min(resumeAttempt, waits.length - 1)];
  resumeAttempt += 1;
  resumeTimer = window.setTimeout(() => {
    resumeTimer = null;
    if (typeof document !== 'undefined' && document.hidden) {
      scheduleResume();
      return;
    }
    resumePending();
  }, wait);
}

let resumeListenersBound = false;
function bindResumeListeners() {
  if (resumeListenersBound || typeof window === 'undefined') return;
  resumeListenersBound = true;
  window.addEventListener('online', resumePending);
  document.addEventListener('visibilitychange', resumePending);
  // Módulo ausente detectado numa tela entra na fila de pendentes
  // (ebapp.js) e avisa aqui: baixa sozinho, sem esperar a próxima
  // procura de 6 horas nem Fabio mover arquivo.
  window.addEventListener('gb:drive-module-wanted', resumePending);
  // Módulo registrado vindo de EstudoBiblico/Download entra na fila
  // de envio e avisa aqui: sobe sozinho, sem esperar a próxima
  // procura de 6 horas (Fabio, 25/12/2026).
  window.addEventListener('gb:drive-module-upload-wanted', resumePending);
}

/**
 * Procura módulos novos/atualizados na pasta do Drive e, se
 * download=true, baixa os pendentes um a um para
 * EstudoBiblico/Download (o organizador registra em seguida).
 * Nunca lança: devolve { status, message, updates, downloaded, ... }
 * com mensagem em pt-BR pronta para a tela.
 */
export function checkDriveModuleUpdates({ download = true, onProgress = null } = {}) {
  bindResumeListeners();
  if (checkInFlight) return checkInFlight;
  checkInFlight = (async () => {
    const finish = (result) => {
      saveLastResult({
        at: Date.now(),
        status: result.status,
        message: result.message,
        pendingCount: (result.pending || result.updates || []).length,
        downloadedCount: (result.downloaded || []).length,
        uploadedCount: (result.uploaded || []).length,
        uploadPendingCount: (result.uploadPending || []).length,
        // Relatório estruturado e curto (25/12/2026): nomes agrupados
        // por motivo e diagnóstico uma vez só; a tela nunca repete o
        // mesmo parágrafo por módulo.
        report: result.report || null
      });
      return result;
    };
    try {
      if (!isDriveModuleUpdateSupported()) {
        return finish({
          status: 'unsupported', updates: [], downloaded: [],
          message: 'A busca de módulos no Google Drive funciona no aplicativo Android instalado e atualizado.'
        });
      }
      const status = await getGoogleDriveStatus();
      if (!status || !status.connected) {
        return finish({
          status: 'not-connected', updates: [], downloaded: [],
          message: 'Conecte o Google Drive tocando em "Conectar Google Drive e autorizar leitura e envio" em Configurações → Fontes → Módulos do Drive (ou em Dados & Offline → Backup) para o aplicativo procurar e enviar módulos na pasta Módulos criados.'
        });
      }
      if (!status.canReadDriveModules) {
        return finish({
          status: 'needs-reconnect', updates: [], downloaded: [],
          message: 'Falta autorizar a leitura do Drive: toque em "Reconectar e autorizar leitura e envio do Drive" em Configurações → Fontes → Módulos do Drive (o mesmo botão está em Dados & Offline → Backup) e autorize uma vez. É isso que permite enxergar a pasta Módulos criados e enviar módulos para ela; o backup continua como está.'
        });
      }

      const plugin = getPlugin();
      const listed = await plugin.listDriveModuleFiles();
      if (!listed || listed.ok !== true) {
        return finish({
          status: listed && listed.needsReconnect ? 'needs-reconnect' : 'folder-missing',
          updates: [], downloaded: [],
          message: String((listed && listed.message)
            || 'Não consegui ler a pasta Módulos criados no Google Drive.')
        });
      }

      let remoteFiles = Array.isArray(listed.files) ? listed.files : [];
      const installed = await installedModules();

      // Envio primeiro (Fabio, 25/12/2026): módulo da fila que veio
      // de EstudoBiblico/Download e está ausente/mais novo que o do
      // Drive sobe antes do plano de download — senão o plano, feito
      // sobre a listagem antiga, baixaria o antigo por cima do novo.
      const queue = pendingUploadModules();
      const candidates = [];
      const uploadWaiting = [];
      let queueChanged = false;
      for (const entry of queue) {
        const match = installed.find((m) => m.path === entry.path)
          || installed.find((m) => m.fileName === entry.name);
        if (!match) {
          // Ainda não registrado (ou já substituído e limpo): fica
          // na fila aguardando registro, sem travar o resto.
          uploadWaiting.push({ ...entry, reason: 'aguardando-registro' });
          continue;
        }
        candidates.push({
          ...entry,
          path: match.path || entry.path,
          sizeBytes: match.fileSize,
          lastModified: match.lastModified,
          title: match.title,
          abbr: match.abbr
        });
      }
      const uploadPlan = planDriveModuleUploads(candidates, remoteFiles);
      // Quem o plano pulou (Drive já tem igual/mais novo) sai da
      // fila: conferido, não sobe de volta em laço.
      const skippedNames = new Set(uploadPlan.skipped.map((s) => s.path));
      const remainingQueue = queue.filter((entry) => {
        const candidate = candidates.find((c) => c.name === entry.name);
        return !candidate || !skippedNames.has(candidate.path);
      });
      if (remainingQueue.length !== queue.length) queueChanged = true;

      const uploaded = [];
      const uploadFailed = [];
      const uploadPending = [...uploadWaiting];
      let uploadBlockedReason = '';
      const canUpload = Boolean(status.canWriteDriveModules)
        && typeof plugin.uploadDriveModuleFile === 'function';
      if (uploadPlan.uploads.length && !canUpload) {
        uploadBlockedReason = 'Falta autorizar o envio ao Drive: toque em "Reconectar e autorizar leitura e envio do Drive" em Configurações → Fontes → Módulos do Drive e autorize uma vez; o módulo sobe sozinho depois.';
        for (const entry of uploadPlan.uploads) {
          uploadPending.push({ ...entry, reason: 'falta-autorizar-envio' });
        }
      }

      const downloaded = [];
      const failed = [];
      const pending = [];
      let networkLost = false;
      let diagnostic = '';
      let progressHandles = [];
      if (typeof onProgress === 'function' && typeof plugin.addListener === 'function') {
        for (const eventName of ['driveModuleDownloadProgress', 'driveModuleUploadProgress']) {
          try {
            progressHandles.push(await plugin.addListener(eventName, onProgress));
          } catch (err) { /* progresso é conveniência */ }
        }
      }
      // Primeiro plano discreto durante o lote (mesmo tratamento do
      // OAuth): sair do aplicativo não derruba a rede do processo.
      if (typeof plugin.beginDriveModuleBatch === 'function') {
        try { await plugin.beginDriveModuleBatch(); } catch (err) { /* segue sem */ }
      }
      let updates = [];
      let upToDate = [];
      try {
        // Envio da fila, um a um, no mesmo lote em primeiro plano.
        if (canUpload) {
          for (let i = 0; i < uploadPlan.uploads.length; i++) {
            const entry = uploadPlan.uploads[i];
            if (typeof onProgress === 'function') {
              onProgress({
                fileName: entry.name, percent: 0, starting: true, uploading: true
              });
            }
            try {
              const res = await plugin.uploadDriveModuleFile({
                path: entry.path,
                fileName: entry.name,
                category: entry.category,
                replaceIds: entry.replaceIds
              });
              if (res && res.ok === true) {
                uploaded.push({ ...entry, id: String(res.id || '') });
                const idx = remainingQueue.findIndex((e) => e.name === entry.name);
                if (idx >= 0) { remainingQueue.splice(idx, 1); queueChanged = true; }
              } else {
                uploadBlockedReason = String((res && res.message) || uploadBlockedReason);
                uploadPending.push({ ...entry, reason: 'falta-autorizar-envio' });
                for (let j = i + 1; j < uploadPlan.uploads.length; j++) {
                  uploadPending.push({
                    ...uploadPlan.uploads[j], reason: 'falta-autorizar-envio'
                  });
                }
                break;
              }
            } catch (err) {
              const error = String((err && err.message) || err || 'falha no envio');
              if (isDriveNetworkLoss(err)) {
                networkLost = true;
                const diag = error.match(/Diagnóstico:[^.]*\./);
                diagnostic = diag ? diag[0] : '';
                for (let j = i; j < uploadPlan.uploads.length; j++) {
                  uploadPending.push({
                    ...uploadPlan.uploads[j], reason: 'rede-caiu'
                  });
                }
                break;
              }
              uploadFailed.push({ ...entry, error });
              if (/autoriza[cç][aã]o expirou/i.test(error)) {
                for (let j = i + 1; j < uploadPlan.uploads.length; j++) {
                  uploadPending.push({
                    ...uploadPlan.uploads[j], reason: 'falta-autorizar-envio'
                  });
                }
                break;
              }
            }
          }
        }
        if (queueChanged) saveUploadQueue(remainingQueue);

        // Subiu algo: relista para o plano de download enxergar o
        // Drive já atualizado (e não baixar o antigo por cima).
        if (uploaded.length && !networkLost) {
          try {
            const relisted = await plugin.listDriveModuleFiles();
            if (relisted && relisted.ok === true
                && Array.isArray(relisted.files)) {
              remoteFiles = relisted.files;
            }
          } catch (err) { /* segue com a listagem anterior */ }
        }
        ({ updates, upToDate } = planDriveModuleUpdates(
          installed, remoteFiles, loadDateDownloaded()));

        for (let i = 0; download && !networkLost && i < updates.length; i++) {
          const entry = updates[i];
          if (typeof onProgress === 'function') {
            onProgress({ fileName: entry.name, percent: 0, starting: true });
          }
          try {
            const res = await plugin.downloadDriveModuleFile({
              fileId: entry.id,
              fileName: entry.name,
              sizeBytes: entry.sizeBytes,
              md5: entry.md5
            });
            recordDateDownloaded(entry);
            downloaded.push({ ...entry, path: String((res && res.path) || '') });
          } catch (err) {
            const error = String((err && err.message) || err || 'falha no download');
            // Perda de rede/DNS para o lote na hora: este e os
            // seguintes são pendentes guardados para retomar
            // sozinho, não falhas repetidas arquivo a arquivo.
            if (isDriveNetworkLoss(err)) {
              networkLost = true;
              const diag = error.match(/Diagnóstico:[^.]*\./);
              diagnostic = diag ? diag[0] : '';
              for (let j = i; j < updates.length; j++) pending.push(updates[j]);
              break;
            }
            failed.push({ ...entry, error });
            // Auth expirada para o lote: repetir arquivo a arquivo só
            // repetiria o mesmo 401. O resto vira pendente nomeado.
            if (/autoriza[cç][aã]o expirou/i.test(error)) {
              for (let j = i + 1; j < updates.length; j++) pending.push(updates[j]);
              break;
            }
          }
        }
      } finally {
        if (typeof plugin.endDriveModuleBatch === 'function') {
          try { await plugin.endDriveModuleBatch(); } catch (err) { /* já parou */ }
        }
        for (const handle of progressHandles) {
          try {
            if (handle && typeof handle.remove === 'function') {
              await handle.remove();
            }
          } catch (err) { /* listener já removido */ }
        }
      }

      if (downloaded.length) clearEbAppCache();

      // Lista dos módulos instalados no Drive (Fabio, 25/12/2026):
      // conferida a cada verificação, mas só reenviada quando a
      // impressão digital muda. Rede caída não gasta tentativa:
      // fica pendente para a retomada/próxima verificação.
      let inventory = null;
      if (!networkLost) {
        try {
          inventory = await syncModuleInventory(plugin, canUpload);
        } catch (err) { /* lista nunca derruba a verificação */ }
      }

      // Caixa da MJ (Fabio, 25/12/2026): módulo que acabou de
      // entrar/sair entra na fila de auditoria prioritária, e a
      // caixa sincroniza junto (erros explicados, pedidos, uso
      // agregado, respostas/sugestões) só quando algo muda.
      // Falha da caixa nunca derruba a verificação de módulos.
      if (!networkLost) {
        try {
          queueModulesForPriorityAudit([
            ...downloaded.map((d) => d.name),
            ...uploaded.map((u) => u.name)
          ]);
          await syncMjDriveBox();
        } catch (err) { /* caixa nunca derruba a verificação */ }
      }

      if (networkLost) {
        savePending(pending.map((u) => u.name));
        bindResumeListeners();
        scheduleResume();
      } else {
        savePending([]);
        if (!uploadPending.length) resumeAttempt = 0;
      }

      // Relatório curto: resumo com contagens, nomes agrupados por
      // motivo e diagnóstico uma vez só (Fabio, 25/12/2026 — antes
      // cada módulo repetia o parágrafo inteiro do erro e a página
      // nem cabia). Detalhe completo fica atrás de "Ver detalhes"
      // na tela, a partir de report.
      const reasonOf = (f) => userErrorMessage(
        f.error, 'falha no download, tente de novo')
        .replace(/\s*Diagnóstico:[^.]*\./, '').trim();
      const failedByReason = new Map();
      for (const f of failed) {
        const reason = reasonOf(f);
        if (!failedByReason.has(reason)) failedByReason.set(reason, []);
        failedByReason.get(reason).push(f.name);
      }
      const uploadFailedByReason = new Map();
      for (const f of uploadFailed) {
        const reason = reasonOf(f);
        if (!uploadFailedByReason.has(reason)) uploadFailedByReason.set(reason, []);
        uploadFailedByReason.get(reason).push(f.name);
      }
      const report = {
        downloaded: downloaded.map((d) => d.name),
        uploaded: uploaded.map((u) => u.name),
        uploadPending: uploadPending.map((u) => u.name),
        uploadBlockedReason,
        failedGroups: [...failedByReason.entries()]
          .map(([reason, names]) => ({ reason, names })),
        uploadFailedGroups: [...uploadFailedByReason.entries()]
          .map(([reason, names]) => ({ reason, names })),
        pending: pending.map((u) => u.name),
        networkLost,
        diagnostic,
        inventory: inventory ? {
          sent: Boolean(inventory.sent),
          pending: Boolean(inventory.pending),
          total: inventory.total,
          fileName: inventory.fileName
        } : null
      };
      const parts = [];
      if (uploaded.length) {
        parts.push(`Enviados ${uploaded.length} módulo(s) para Módulos criados no Drive — o outro aparelho baixa sozinho e fica só a versão mais nova.`);
      }
      if (downloaded.length) {
        parts.push(`Baixados ${downloaded.length} módulo(s) para EstudoBiblico/Download, registrando agora (fica só a versão mais nova de cada um).`);
      }
      if (!download && updates.length) {
        parts.push(`${updates.length} módulo(s) novo(s) ou atualizado(s) na pasta do Drive, aguardando download.`);
      }
      if (networkLost) {
        const waiting = pending.length + uploadPending.length;
        parts.push(`A rede caiu no meio: ${waiting} módulo(s) ficaram pendentes e o aplicativo retoma sozinho quando a internet voltar.`);
      } else if (pending.length) {
        parts.push(`${pending.length} módulo(s) ficaram pendentes para a próxima verificação.`);
      }
      if (uploadPending.length && !networkLost) {
        parts.push(uploadBlockedReason
          || `${uploadPending.length} módulo(s) aguardando envio ao Drive.`);
      }
      if (failed.length) {
        parts.push(`${failed.length} módulo(s) não baixaram — motivo em Ver detalhes.`);
      }
      if (uploadFailed.length) {
        parts.push(`${uploadFailed.length} módulo(s) não subiram — motivo em Ver detalhes.`);
      }
      if (inventory && inventory.sent) {
        parts.push(`Lista de módulos instalados atualizada no Drive (Módulos criados/${inventory.fileName}, ${inventory.total} módulo(s)).`);
      }
      if (!parts.length) {
        parts.push(remoteFiles.length
          ? `Tudo atualizado: ${upToDate.length} módulo(s) da pasta já estão no aparelho na versão mais nova.`
          : 'A pasta Módulos criados está vazia no Google Drive (subpastas Bíblia, Dicionários, Comentários e Go Bible).');
      }
      const partial = failed.length || pending.length
        || uploadFailed.length || uploadPending.length;
      return finish({
        status: partial ? 'partial'
          : downloaded.length ? 'downloaded'
            : uploaded.length ? 'uploaded'
              : (!download && updates.length) ? 'updates-available' : 'up-to-date',
        updates, upToDate, downloaded, uploaded, uploadPending,
        failed, pending, networkLost, report,
        message: parts.join(' ')
      });
    } catch (err) {
      return finish({
        status: 'error', updates: [], downloaded: [],
        message: 'Não foi possível procurar módulos no Google Drive agora. Confira a internet e tente de novo.'
      });
    } finally {
      checkInFlight = null;
    }
  })();
  return checkInFlight;
}

const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
let autoCheckScheduled = false;

/**
 * Monitoramento como o da atualização do aplicativo: verifica depois
 * da abertura (fora do pré-voo, rede nunca bloqueia) e a cada 6 horas
 * com o aplicativo aberto. Silêncio total sem novidade, sem internet
 * ou sem autorização de leitura — o aviso de reconectar fica na tela
 * de Configurações, sem insistir a cada abertura. Baixa sozinho só se
 * "Baixar automaticamente" estiver ligado; desligado, só avisa.
 */
export function scheduleDriveModuleUpdateCheck({ onDownloaded = null } = {}) {
  if (autoCheckScheduled) return;
  autoCheckScheduled = true;
  const run = async () => {
    // Escondido em segundo plano não procura nem baixa (25/12/2026):
    // rede + download acordando o processo parado só aumenta a
    // pegada e a chance de o Android encerrá-lo. A próxima abertura
    // (4s) ou o botão manual em Fontes fazem a procura.
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const res = await checkDriveModuleUpdates({
        // Pendente de lote interrompido por rede retoma mesmo com o
        // automático desligado: foi download já começado.
        download: isAutoDownloadEnabled() || pendingDriveModules().length > 0
      });
      if ((res.downloaded || []).length || (res.uploaded || []).length) {
        eventBus.emit(EVENTS.TOAST, res.message);
        if ((res.downloaded || []).length && typeof onDownloaded === 'function') {
          onDownloaded(res);
        }
      } else if (res.status === 'updates-available') {
        eventBus.emit(EVENTS.TOAST,
          `${res.message} Baixe em Configurações → Fontes → Módulos do Drive.`);
      }
    } catch (err) { /* automático nunca vira erro na tela */ }
  };
  bindResumeListeners();
  window.setTimeout(run, 4000);
  window.setInterval(run, AUTO_CHECK_INTERVAL_MS);
}
