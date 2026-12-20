/**
 * Persistência, migração, histórico de versões, importação (.docx, .html, .md, .txt)
 * e exportação (PDF/Impressão, DOCX/DOC, HTML, Markdown, TXT) do Editor Word da Exegese.
 */

import { listStudies, deleteStudy } from '../../formats/verse-user-data.js';
import {
  escapeHtml,
  stripHtmlToPlain,
  triggerFileDownload
} from '../exegesis-study-export.js';
import { sanitizeHtmlAllowlist } from './word-engine.js';

export const RICH_STUDIES_KEY = 'estudo_biblico_exegesis_studies_rich_v1';
// Persistência principal dos estudos ricos (lote A4): IndexedDB
// `gobible_rich_studies_v1`, store `kv`, chave `rich-studies-list`
// -> { savedAt, studies: [...] } (o backup do lote A8 lê daqui).
// O localStorage vira espelho síncrono: completo quando cabe; se a
// cota estourar, espelho leve (sem imagens em base64 nem versões
// antigas) e aviso explícito — nunca fingir que salvou.
export const RICH_STUDIES_IDB_NAME = 'gobible_rich_studies_v1';
const RICH_STUDIES_IDB_STORE = 'kv';
const RICH_STUDIES_IDB_KEY = 'rich-studies-list';
const RICH_STUDIES_MIRROR_META_KEY = 'estudo_biblico_exegesis_studies_rich_meta_v1';
export const STUDY_FOLDERS_KEY = 'estudo_biblico_exegesis_study_folders_v1';
const MAX_VERSIONS_PER_DOC = 12;

export const PAPER_SIZES = Object.freeze({
  a4: { id: 'a4', label: 'A4 (21 × 29,7 cm)', widthMm: 210, heightMm: 297, pxW: 794, pxH: 1123 },
  letter: { id: 'letter', label: 'Carta (21,6 × 27,9 cm)', widthMm: 216, heightMm: 279, pxW: 816, pxH: 1056 },
  legal: { id: 'legal', label: 'Ofício (21,6 × 35,6 cm)', widthMm: 216, heightMm: 356, pxW: 816, pxH: 1344 },
  a5: { id: 'a5', label: 'A5 (14,8 × 21 cm)', widthMm: 148, heightMm: 210, pxW: 559, pxH: 794 }
});

export const MARGIN_PRESETS = Object.freeze({
  normal: { id: 'normal', label: 'Normal (2,5 cm)', top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
  narrow: { id: 'narrow', label: 'Estreita (1,27 cm)', top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 },
  moderate: { id: 'moderate', label: 'Moderada (2,5 × 1,9 cm)', top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 },
  wide: { id: 'wide', label: 'Larga (2,5 × 5,0 cm)', top: 2.54, bottom: 2.54, left: 5.0, right: 5.0 }
});

export const DOC_THEMES = Object.freeze([
  { id: 'default', label: 'Padrão do App', font: 'Georgia, "Noto Serif", serif', headingFont: 'system-ui, sans-serif', accent: '#2563eb' },
  { id: 'classic', label: 'Clássico Acadêmico', font: 'Georgia, "Times New Roman", serif', headingFont: 'Georgia, serif', accent: '#1e3a5f' },
  { id: 'modern', label: 'Moderno Editorial', font: 'system-ui, -apple-system, sans-serif', headingFont: 'system-ui, sans-serif', accent: '#0f766e' },
  { id: 'seminary', label: 'Seminário & Exegese', font: '"Noto Serif", Georgia, serif', headingFont: '"Noto Serif", Georgia, serif', accent: '#7c2d12' }
]);

// Sem modelos preenchidos (pedido do Fabio, 17/12/2026): estudo novo abre
// sempre em branco. O catálogo guarda só o documento em branco; os modelos
// estruturados (exegético, sermão, fichamento) foram apagados daqui para
// não voltarem em nenhum caminho de criação.
export const WORD_TEMPLATES = Object.freeze([
  {
    id: 'blank',
    label: 'Documento em Branco',
    desc: 'Folha limpa pronta para começar do zero.',
    html: '<p><br></p>'
  }
]);

export function genDocId() {
  return `stdoc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultDocPageConfig() {
  return {
    paper: 'a4',
    orientation: 'portrait',
    margins: { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
    columns: 1,
    headerText: '',
    footerText: '',
    showPageNumber: true,
    pageNumberPos: 'footer-right',
    pageNumberFormat: 'page_of',
    firstPageDifferent: false,
    watermark: '',
    pageColor: '',
    pageBorder: false,
    docTheme: 'default',
    paraSpacing: 'normal'
  };
}

export function normalizeStudyDoc(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const pageCfg = Object.assign(defaultDocPageConfig(), base.pageConfig || {});
  if (!pageCfg.margins || typeof pageCfg.margins !== 'object') {
    pageCfg.margins = { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
  }
  return {
    id: String(base.id || genDocId()),
    title: String(base.title || 'Novo Estudo Bíblico'),
    subtitle: String(base.subtitle || ''),
    author: String(base.author || ''),
    tags: Array.isArray(base.tags) ? base.tags : [],
    html: String(base.html || '<p><br></p>'),
    comments: Array.isArray(base.comments) ? base.comments : [],
    footnotes: Array.isArray(base.footnotes) ? base.footnotes : [],
    endnotes: Array.isArray(base.endnotes) ? base.endnotes : [],
    versions: Array.isArray(base.versions) ? base.versions : [],
    pageConfig: pageCfg,
    pinned: Boolean(base.pinned),
    folderId: base.folderId ? String(base.folderId) : '',
    sourceStructuredId: base.sourceStructuredId ? String(base.sourceStructuredId) : '',
    syncedStructuredItemIds: Array.isArray(base.syncedStructuredItemIds)
      ? base.syncedStructuredItemIds.map(String)
      : [],
    createdAt: Number(base.createdAt) || Date.now(),
    updatedAt: Number(base.updatedAt) || Date.now()
  };
}

export function createStudyDoc(title = 'Novo Estudo Bíblico') {
  // Sempre em branco: nenhum modelo preenchido, venha o pedido de onde vier.
  const tpl = WORD_TEMPLATES[0];
  return normalizeStudyDoc({
    id: genDocId(),
    title,
    html: tpl.html,
    createdAt: Date.now(),
    updatedAt: Date.now()
  });
}

function structuredItemKey(it) {
  if (it && it.id) return String(it.id);
  return `legado:${(it && (it.refLabel || it.ref)) || ''}|${(it && it.text) || ''}`;
}

function structuredItemHtml(it) {
  const parts = [];
  const ref = it.refLabel || it.ref || '';
  const bible = it.bibleLabel ? ` (${it.bibleLabel})` : '';
  if (ref || it.text) {
    parts.push(`<blockquote><p>${ref ? `<strong>${escapeHtml(ref)}${escapeHtml(bible)}:</strong> ` : ''}${escapeHtml(it.text || '')}</p></blockquote>`);
  }
  const note = it.comment || it.note || '';
  if (note) parts.push(`<p>${escapeHtml(note)}</p>`);
  return parts.join('');
}

/**
 * Converte estudo estruturado (verse-user-data.js:
 * `sections[].items[]` com `{ refLabel, bibleLabel, text, comment }`,
 * com fallback para `items[]` legado `{ heading, ref, text, note }`)
 * em HTML do Editor de Texto.
 * Entrada: estudo estruturado. Saída: HTML (nunca vazio).
 */
export function convertStructuredStudyToHtml(s) {
  const parts = [];
  if (s.description) parts.push(`<p><em>${escapeHtml(s.description)}</em></p>`);
  const sections = Array.isArray(s.sections) ? s.sections : [];
  if (sections.length) {
    for (const sec of sections) {
      const items = Array.isArray(sec && sec.items) ? sec.items : [];
      if (!items.length) continue;
      if (sec.title) parts.push(`<h2>${escapeHtml(sec.title)}</h2>`);
      for (const it of items) parts.push(structuredItemHtml(it || {}));
    }
  } else {
    const items = Array.isArray(s.items) ? s.items : [];
    for (const it of items) {
      if (it.heading) parts.push(`<h2>${escapeHtml(it.heading)}</h2>`);
      parts.push(structuredItemHtml(it || {}));
    }
  }
  const html = parts.filter(Boolean).join('');
  return html || '<p><br></p>';
}

function allStructuredItems(s) {
  const out = [];
  const sections = Array.isArray(s.sections) ? s.sections : [];
  if (sections.length) {
    for (const sec of sections) {
      for (const it of (Array.isArray(sec && sec.items) ? sec.items : [])) {
        out.push({ sectionTitle: (sec && sec.title) || '', item: it || {} });
      }
    }
  } else {
    for (const it of (Array.isArray(s.items) ? s.items : [])) {
      out.push({ sectionTitle: (it && it.heading) || '', item: it || {} });
    }
  }
  return out;
}

function readMirrorStudies() {
  try {
    const raw = window.localStorage.getItem(RICH_STUDIES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(normalizeStudyDoc) : [];
  } catch (_) {
    return [];
  }
}

function readMirrorMeta() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RICH_STUDIES_MIRROR_META_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : { savedAt: 0, full: true };
  } catch (_) {
    return { savedAt: 0, full: true };
  }
}

/**
 * Mescla os estudos estruturados na lista rica: cria o documento de
 * quem ainda não migrou e ANEXA os itens novos de quem já migrou
 * (versículo adicionado depois via Bíblia → ⋮ → "Adicionar a
 * estudo" não some mais em silêncio), rastreando os itens já
 * incorporados em `syncedStructuredItemIds`.
 * Entrada: lista rica normalizada. Saída: { list, changed }.
 */
function mergeStructuredIntoRich(saved) {
  let changed = false;
  try {
    const structured = listStudies();
    const bySource = new Map(
      saved.filter((d) => d.sourceStructuredId)
        .map((d) => [d.sourceStructuredId, d])
    );
    for (const s of structured) {
      if (!s || !s.id) continue;
      const entries = allStructuredItems(s);
      const existing = bySource.get(s.id);
      if (!existing) {
        const doc = normalizeStudyDoc({
          id: genDocId(),
          title: s.title || 'Estudo Importado',
          subtitle: s.description || '',
          html: convertStructuredStudyToHtml(s),
          sourceStructuredId: s.id,
          syncedStructuredItemIds: entries.map(({ item }) => structuredItemKey(item)),
          createdAt: Number(s.createdAt) || Date.now(),
          updatedAt: Number(s.updatedAt) || Date.now()
        });
        saved.push(doc);
        bySource.set(s.id, doc);
        changed = true;
        continue;
      }
      const synced = new Set(existing.syncedStructuredItemIds || []);
      const fresh = entries.filter(({ item }) => !synced.has(structuredItemKey(item)));
      if (!fresh.length) continue;
      // Item já presente no HTML (migração antiga que funcionou ou
      // colagem manual) não duplica; só marca como incorporado.
      const toAppend = fresh.filter(({ item }) => {
        const text = String(item.text || '').trim();
        return !text || !String(existing.html || '').includes(escapeHtml(text.slice(0, 80)));
      });
      if (toAppend.length) {
        const parts = ['<h2>Versículos adicionados</h2>'];
        let lastSection = '';
        for (const { sectionTitle, item } of toAppend) {
          if (sectionTitle && sectionTitle !== lastSection) {
            parts.push(`<h3>${escapeHtml(sectionTitle)}</h3>`);
            lastSection = sectionTitle;
          }
          parts.push(structuredItemHtml(item));
        }
        const baseHtml = String(existing.html || '').replace(/<p><br><\/p>\s*$/, '');
        existing.html = `${baseHtml}${parts.join('')}<p><br></p>`;
        existing.updatedAt = Math.max(Number(existing.updatedAt) || 0, Number(s.updatedAt) || Date.now());
      }
      existing.syncedStructuredItemIds = entries.map(({ item }) => structuredItemKey(item));
      changed = true;
    }
  } catch (_) { /* estruturados ilegíveis: lista rica continua */ }
  return { list: saved, changed };
}

function sortRichStudies(saved) {
  saved.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.updatedAt - a.updatedAt));
  return saved;
}

let mergingRichStudies = false;

export function loadAndMergeRichStudies() {
  const { list, changed } = mergeStructuredIntoRich(readMirrorStudies());
  if (!list.length) list.push(createStudyDoc('Novo Estudo Bíblico'));
  sortRichStudies(list);
  if (changed && !mergingRichStudies) {
    // Migração/anexação persiste na hora (IndexedDB + espelho), para
    // não depender de um salvamento futuro do editor.
    mergingRichStudies = true;
    try { saveRichStudies(list); } finally { mergingRichStudies = false; }
  }
  return list;
}

/* ---------- IndexedDB (principal) + espelho localStorage ---------- */

const saveErrorListeners = new Set();

/**
 * Registra ouvinte de falha ao salvar estudos ricos (cota/IndexedDB).
 * Entrada: função que recebe mensagem em pt-BR. Saída: função para
 * cancelar o registro.
 */
export function onRichStudiesSaveError(listener) {
  if (typeof listener !== 'function') return () => {};
  saveErrorListeners.add(listener);
  return () => saveErrorListeners.delete(listener);
}

function notifySaveError(message) {
  for (const fn of [...saveErrorListeners]) {
    try { fn(message); } catch (_) { /* ouvinte quebrado não trava o save */ }
  }
}

function openRichStudiesDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste aparelho.'));
      return;
    }
    const req = indexedDB.open(RICH_STUDIES_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(RICH_STUDIES_IDB_STORE)) {
        db.createObjectStore(RICH_STUDIES_IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Fecha se outra instância (tela dividida) pedir upgrade de versão.
      db.onversionchange = () => { try { db.close(); } catch (e) { /* noop */ } };
      resolve(db);
    };
    req.onblocked = () => { reject(new Error('Banco local bloqueado por outra instância do aplicativo.')); };
    req.onerror = () => reject(req.error || new Error('Não foi possível abrir o banco de estudos.'));
  });
}

let idbWriteQueue = Promise.resolve();

function writeRichStudiesToIdb(savedAt, list) {
  const snapshot = JSON.parse(JSON.stringify(list));
  idbWriteQueue = idbWriteQueue.then(async () => {
    const db = await openRichStudiesDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(RICH_STUDIES_IDB_STORE, 'readwrite');
        tx.objectStore(RICH_STUDIES_IDB_STORE)
          .put({ savedAt, studies: snapshot }, RICH_STUDIES_IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Falha ao gravar estudos.'));
        tx.onabort = () => reject(tx.error || new Error('Gravação de estudos interrompida.'));
      });
    } finally {
      db.close();
    }
  });
  return idbWriteQueue;
}

/**
 * Lê a lista principal do IndexedDB.
 * Saída: { savedAt, studies } normalizada, ou null se ainda não há
 * registro (primeira abertura/migração) ou o banco falhar — nesse
 * caso quem chamou usa o espelho, sem perder nada.
 */
export async function loadRichStudiesFromIdb() {
  try {
    const db = await openRichStudiesDb();
    try {
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction(RICH_STUDIES_IDB_STORE, 'readonly');
        const req = tx.objectStore(RICH_STUDIES_IDB_STORE).get(RICH_STUDIES_IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (!record || !Array.isArray(record.studies)) return null;
      return {
        savedAt: Number(record.savedAt) || 0,
        studies: record.studies.map(normalizeStudyDoc)
      };
    } finally {
      db.close();
    }
  } catch (_) {
    return null;
  }
}

/**
 * Carga completa e segura: IndexedDB (principal) × espelho, vence o
 * mais recente; depois mescla os estruturados. Quem vai GRAVAR a
 * lista (Lousa, Dossiê, Editor) deve usar esta, para nunca gravar
 * por cima da principal a partir de um espelho leve.
 * Saída: lista rica ordenada, nunca vazia.
 */
export async function loadRichStudiesMerged() {
  const mirror = readMirrorStudies();
  const meta = readMirrorMeta();
  const fromIdb = await loadRichStudiesFromIdb();
  let base = mirror;
  if (fromIdb && fromIdb.studies.length
    && (fromIdb.savedAt >= (Number(meta.savedAt) || 0) || !mirror.length)) {
    base = fromIdb.studies;
  }
  const { list, changed } = mergeStructuredIntoRich(base);
  if (!list.length) list.push(createStudyDoc('Novo Estudo Bíblico'));
  sortRichStudies(list);
  if (changed || !fromIdb) saveRichStudies(list);
  return list;
}

function lightMirrorList(list) {
  // Espelho leve: sem imagens em base64 e sem versões antigas (o
  // conteúdo completo fica no IndexedDB). Só entra quando o espelho
  // completo não cabe na cota do localStorage.
  return list.map((doc) => ({
    ...doc,
    html: String(doc.html || '').replace(/src="data:[^"]*"/g, 'src="" data-imagem-no-banco="1"'),
    versions: []
  }));
}

/**
 * Salva os estudos ricos: IndexedDB (principal, assíncrono e em fila)
 * + espelho síncrono no localStorage (completo; leve se a cota
 * estourar). Falha nunca é engolida: ouvinte registrado recebe aviso
 * em pt-BR e o retorno diz o estado do espelho.
 * Entrada: lista de documentos. Saída: { mirror: 'full'|'light'|'failed', idb: Promise }.
 */
export function saveRichStudies(list) {
  const safeList = Array.isArray(list) ? list : [];
  const savedAt = Date.now();
  const idb = writeRichStudiesToIdb(savedAt, safeList).catch((err) => {
    notifySaveError('Não foi possível salvar os estudos no banco do aplicativo. '
      + 'O texto continua na tela; exporte o estudo para não perder nada e tente salvar de novo.');
    throw err;
  });
  // Evita rejeição não tratada quando ninguém aguarda a promessa;
  // quem aguarda continua vendo o erro.
  idb.catch(() => {});
  let mirror = 'full';
  try {
    window.localStorage.setItem(RICH_STUDIES_KEY, JSON.stringify(safeList));
  } catch (_) {
    try {
      window.localStorage.setItem(RICH_STUDIES_KEY, JSON.stringify(lightMirrorList(safeList)));
      mirror = 'light';
    } catch (_) {
      mirror = 'failed';
    }
  }
  try {
    window.localStorage.setItem(RICH_STUDIES_MIRROR_META_KEY,
      JSON.stringify({ savedAt, full: mirror === 'full' }));
  } catch (_) { /* meta é só desempate de recência */ }
  if (mirror === 'failed') {
    notifySaveError('O armazenamento local está cheio e o espelho dos estudos não coube. '
      + 'Os estudos foram gravados no banco do aplicativo; libere espaço no aparelho.');
  }
  return { mirror, idb };
}

// Remove também a origem estruturada (se houver), senão a mesclagem de
// loadAndMergeRichStudies ressuscitaria o estudo excluído ao reabrir.
export function deleteStructuredStudySource(sourceStructuredId) {
  if (!sourceStructuredId) return false;
  try { return deleteStudy(sourceStructuredId); } catch (_) { return false; }
}

// Pastas dos estudos (Fabio, 19/12/2026): lista própria; estudo
// existente sem folderId fica "sem pasta", nada se perde. Excluir
// pasta não apaga estudo nenhum — quem chama zera o folderId deles.
export function loadStudyFolders() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STUDY_FOLDERS_KEY) || '[]');
    if (Array.isArray(parsed)) {
      return parsed
        .filter((f) => f && f.id && f.name)
        .map((f) => ({ id: String(f.id), name: String(f.name) }));
    }
  } catch (_) { /* sem pastas */ }
  return [];
}

export function saveStudyFolders(folders) {
  try {
    window.localStorage.setItem(STUDY_FOLDERS_KEY,
      JSON.stringify(Array.isArray(folders) ? folders : []));
  } catch (_) { /* noop */ }
}

export function createStudyFolder(name) {
  return { id: `pasta_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || '').trim() };
}

export function pushDocumentSnapshot(doc, reason = 'Salvamento') {
  if (!doc) return;
  const list = Array.isArray(doc.versions) ? doc.versions : [];
  const last = list[0];
  if (last && last.html === doc.html && last.title === doc.title) return;
  list.unshift({
    id: `v_${Date.now().toString(36)}`,
    at: Date.now(),
    reason,
    title: doc.title,
    html: doc.html
  });
  doc.versions = list.slice(0, MAX_VERSIONS_PER_DOC);
}

/* ---------- Contagem detalhada de texto ---------- */
export function computeDocumentStats(html) {
  const plain = stripHtmlToPlain(html || '');
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const charsWithSpaces = plain.length;
  const charsNoSpaces = plain.replace(/\s+/g, '').length;
  const lines = plain ? plain.split(/\n/).filter((l) => l.trim().length > 0).length : 0;
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  const paragraphs = Math.max(1, tpl.content.querySelectorAll('p, h1, h2, h3, h4, li, blockquote').length);
  const pages = Math.max(1, Math.ceil(words / 360) + tpl.content.querySelectorAll('.we-page-break').length);
  return { pages, words, charsNoSpaces, charsWithSpaces, paragraphs, lines };
}

/* ---------- Conversor Markdown -> HTML simples ---------- */
export function markdownToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;
  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };
  const inlineFmt = (s) => escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeLists(); continue; }
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) { closeLists(); const lvl = h[1].length; out.push(`<h${lvl}>${inlineFmt(h[2])}</h${lvl}>`); continue; }
    if (line.startsWith('> ')) { closeLists(); out.push(`<blockquote><p>${inlineFmt(line.slice(2))}</p></blockquote>`); continue; }
    const ul = line.match(/^[-*•]\s+(.+)$/);
    if (ul) { if (inOl) { out.push('</ol>'); inOl = false; } if (!inUl) { out.push('<ul>'); inUl = true; } out.push(`<li>${inlineFmt(ul[1])}</li>`); continue; }
    const ol = line.match(/^\d+\.\s+(.+)$/);
    if (ol) { if (inUl) { out.push('</ul>'); inUl = false; } if (!inOl) { out.push('<ol>'); inOl = true; } out.push(`<li>${inlineFmt(ol[1])}</li>`); continue; }
    closeLists();
    out.push(`<p>${inlineFmt(line)}</p>`);
  }
  closeLists();
  return out.join('') || '<p><br></p>';
}

/* ---------- Extração leve de .docx (ZIP -> word/document.xml) sem dependências ---------- */
async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Navegador sem suporte a descompressão nativa de .docx.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compressed);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Extrai um arquivo de dentro do ZIP (.docx) lendo o diretório
 * central: em .docx com data descriptor o cabeçalho local traz
 * compSize 0 e a leitura sequencial antiga quebrava. Sem diretório
 * central legível, cai para a varredura local antiga.
 * Entrada: ArrayBuffer do ZIP + caminho interno. Saída: texto UTF-8
 * ou '' se o arquivo não estiver no ZIP. Erro: compressão não
 * suportada lança Error em pt-BR.
 */
export async function extractZipEntryText(arrayBuffer, targetPath) {
  const bytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  const decodeName = (start, len) => new TextDecoder().decode(bytes.subarray(start, start + len));
  const readEntry = async (method, dataStart, compSize) => {
    const slice = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) return new TextDecoder('utf-8').decode(slice);
    if (method === 8) {
      const raw = await inflateRawBytes(slice);
      return new TextDecoder('utf-8').decode(raw);
    }
    throw new Error('Compressão .docx não suportada.');
  };
  const localDataStart = (offset) => {
    if (offset + 30 > bytes.length || dv.getUint32(offset, true) !== 0x04034b50) return -1;
    return offset + 30 + dv.getUint16(offset + 26, true) + dv.getUint16(offset + 28, true);
  };

  // Fim do diretório central (EOCD), procurando de trás para frente
  // (comentário do ZIP pode ter até 64 KB).
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 22 - 65536);
  for (let i = bytes.length - 22; i >= minPos; i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd >= 0) {
    const total = dv.getUint16(eocd + 10, true);
    let pos = dv.getUint32(eocd + 16, true);
    for (let n = 0; n < total && pos + 46 <= bytes.length; n += 1) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOffset = dv.getUint32(pos + 42, true);
      const name = decodeName(pos + 46, nameLen);
      if (name === targetPath) {
        const dataStart = localDataStart(localOffset);
        if (dataStart < 0) return '';
        return readEntry(method, dataStart, compSize);
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return '';
  }

  let pos = 0;
  while (pos + 30 <= bytes.length) {
    if (dv.getUint32(pos, true) !== 0x04034b50) break;
    const method = dv.getUint16(pos + 8, true);
    const compSize = dv.getUint32(pos + 18, true);
    const nameLen = dv.getUint16(pos + 26, true);
    const extraLen = dv.getUint16(pos + 28, true);
    const name = decodeName(pos + 30, nameLen);
    const dataStart = pos + 30 + nameLen + extraLen;
    if (name === targetPath) return readEntry(method, dataStart, compSize);
    if (!compSize) break;
    pos = dataStart + compSize;
  }
  return '';
}

function docxXmlToHtml(xmlStr) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlStr, 'application/xml');
  const paragraphs = Array.from(xml.getElementsByTagNameNS('*', 'p'));
  const htmlParts = [];
  for (const p of paragraphs) {
    const pStyle = p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttribute('w:val')
      || p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttribute('val') || '';
    const runs = Array.from(p.getElementsByTagNameNS('*', 'r'));
    let lineHtml = '';
    for (const r of runs) {
      const texts = Array.from(r.getElementsByTagNameNS('*', 't')).map((t) => t.textContent || '').join('');
      if (!texts) continue;
      let seg = escapeHtml(texts);
      if (r.getElementsByTagNameNS('*', 'b').length) seg = `<strong>${seg}</strong>`;
      if (r.getElementsByTagNameNS('*', 'i').length) seg = `<em>${seg}</em>`;
      if (r.getElementsByTagNameNS('*', 'u').length) seg = `<u>${seg}</u>`;
      lineHtml += seg;
    }
    if (!lineHtml.trim()) continue;
    if (/Heading1|T[ií]tulo1/i.test(pStyle)) htmlParts.push(`<h1>${lineHtml}</h1>`);
    else if (/Heading2|T[ií]tulo2/i.test(pStyle)) htmlParts.push(`<h2>${lineHtml}</h2>`);
    else if (/Heading3|T[ií]tulo3/i.test(pStyle)) htmlParts.push(`<h3>${lineHtml}</h3>`);
    else htmlParts.push(`<p>${lineHtml}</p>`);
  }
  return htmlParts.join('') || '<p><br></p>';
}

export async function importDocumentFile(file) {
  const name = String(file?.name || 'Documento Importado');
  const baseTitle = name.replace(/\.[^.]+$/, '') || 'Documento Importado';
  const ext = (name.split('.').pop() || '').toLowerCase();

  if (ext === 'docx') {
    const ab = await file.arrayBuffer();
    const xmlStr = await extractZipEntryText(ab, 'word/document.xml');
    if (!xmlStr) throw new Error('Não foi possível ler word/document.xml neste arquivo .docx.');
    return { title: baseTitle, html: docxXmlToHtml(xmlStr) };
  }

  const text = await file.text();
  if (ext === 'html' || ext === 'htm') {
    const tpl = document.createElement('template');
    tpl.innerHTML = text;
    const body = tpl.content.querySelector('main, body');
    // Lote A14a: .html importado é arquivo de fora — sanitizar por
    // allowlist antes de virar documento (script/on*/javascript:
    // não entram; formatação legítima fica).
    const imported = sanitizeHtmlAllowlist(body ? body.innerHTML : text);
    return { title: baseTitle, html: imported || '<p><br></p>' };
  }
  if (ext === 'md' || ext === 'markdown') {
    return { title: baseTitle, html: markdownToHtml(text) };
  }
  const paragraphs = text.replace(/\r\n/g, '\n').split(/\n{2,}/)
    .map((b) => `<p>${escapeHtml(b).replace(/\n/g, '<br>')}</p>`).join('');
  return { title: baseTitle, html: paragraphs || '<p><br></p>' };
}

/* ---------- Exportação (PDF/Impressão, DOCX/DOC, HTML, Markdown, TXT) ---------- */
function buildPrintCss(doc) {
  const cfg = doc.pageConfig || defaultDocPageConfig();
  const paper = PAPER_SIZES[cfg.paper] || PAPER_SIZES.a4;
  const sizeCss = cfg.orientation === 'landscape' ? `${paper.heightMm}mm ${paper.widthMm}mm` : `${paper.widthMm}mm ${paper.heightMm}mm`;
  const m = cfg.margins || { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
  const theme = DOC_THEMES.find((t) => t.id === cfg.docTheme) || DOC_THEMES[0];
  return `
    @page { size: ${sizeCss}; margin: ${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm; }
    body { font-family: ${theme.font}; font-size: 12pt; line-height: 1.6; color: #111827; background: ${cfg.pageColor || '#ffffff'}; }
    h1, h2, h3, h4 { font-family: ${theme.headingFont}; color: ${theme.accent}; }
    blockquote { margin: 10px 0; padding: 8px 14px; border-left: 3.5px solid ${theme.accent}; background: #f8fafc; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; }
    th, td { border: 1px solid #94a3b8; padding: 6px 9px; text-align: left; }
    th { background: #eef2f7; }
    img { max-width: 100%; height: auto; }
    .we-page-break { page-break-after: always; break-after: page; border: 0; height: 0; }
    .doc-hf { font-size: 9.5pt; color: #64748b; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 14px; }
    .doc-ft { font-size: 9.5pt; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 4px; margin-top: 18px; }
  `;
}

export function buildExportHtml(doc) {
  const cfg = doc.pageConfig || defaultDocPageConfig();
  const title = escapeHtml(doc.title || 'Estudo Bíblico');
  const footnotesHtml = (doc.footnotes || []).length
    ? `<section class="doc-ft"><strong>Notas de Rodapé</strong><ol>${doc.footnotes.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ol></section>`
    : '';
  const endnotesHtml = (doc.endnotes || []).length
    ? `<section class="doc-ft"><strong>Notas de Fim</strong><ol>${doc.endnotes.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ol></section>`
    : '';
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8" /><title>${title}</title><style>${buildPrintCss(doc)}</style></head><body>` +
    (cfg.headerText ? `<header class="doc-hf">${escapeHtml(cfg.headerText)}</header>` : '') +
    `<main>${doc.html || '<p></p>'}</main>` +
    footnotesHtml + endnotesHtml +
    (cfg.footerText ? `<footer class="doc-ft">${escapeHtml(cfg.footerText)}</footer>` : '') +
    `</body></html>`;
}

function safeFileSlug(title) {
  return String(title || 'estudo_biblico').replace(/[^\wÀ-ÿ-]+/g, '_').slice(0, 52) || 'estudo_biblico';
}

export function exportDocToWord(doc) {
  const html = buildExportHtml(doc);
  return triggerFileDownload(`${safeFileSlug(doc.title)}.doc`, `\ufeff${html}`, 'application/msword;charset=utf-8');
}

export function exportDocToHtml(doc) {
  return triggerFileDownload(`${safeFileSlug(doc.title)}.html`, buildExportHtml(doc), 'text/html;charset=utf-8');
}

export function exportDocToMarkdown(doc) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(doc.html || '');
  const lines = [`# ${doc.title || 'Estudo Bíblico'}`, ''];
  const walk = (node) => {
    if (node.nodeType === 3) return node.textContent || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    const inner = Array.from(node.childNodes).map(walk).join('');
    if (tag === 'h1') return `# ${inner.trim()}\n\n`;
    if (tag === 'h2') return `## ${inner.trim()}\n\n`;
    if (tag === 'h3') return `### ${inner.trim()}\n\n`;
    if (tag === 'h4') return `#### ${inner.trim()}\n\n`;
    if (tag === 'strong' || tag === 'b') return `**${inner}**`;
    if (tag === 'em' || tag === 'i') return `*${inner}*`;
    if (tag === 'blockquote') return `> ${inner.trim()}\n\n`;
    if (tag === 'li') return `- ${inner.trim()}\n`;
    if (tag === 'ul' || tag === 'ol') return `${inner}\n`;
    if (tag === 'p' || tag === 'div') return `${inner.trim()}\n\n`;
    if (tag === 'br') return '\n';
    return inner;
  };
  lines.push(Array.from(tpl.content.childNodes).map(walk).join('').replace(/\n{3,}/g, '\n\n').trim());
  return triggerFileDownload(`${safeFileSlug(doc.title)}.md`, `${lines.join('\n')}\n`, 'text/markdown;charset=utf-8');
}

export function exportDocToTxt(doc) {
  const plain = `${doc.title || 'Estudo Bíblico'}\n${'='.repeat(32)}\n\n${stripHtmlToPlain(doc.html || '')}\n`;
  return triggerFileDownload(`${safeFileSlug(doc.title)}.txt`, plain, 'text/plain;charset=utf-8');
}

export function printOrExportPdf(doc, { onToast = () => {} } = {}) {
  let printRoot = document.getElementById('exg-study-print-root');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'exg-study-print-root';
    document.body.appendChild(printRoot);
  }
  const cfg = doc.pageConfig || defaultDocPageConfig();
  printRoot.innerHTML = `
    <style>${buildPrintCss(doc)}</style>
    ${cfg.headerText ? `<div class="doc-hf">${escapeHtml(cfg.headerText)}</div>` : ''}
    <div class="ese-print-content">${sanitizeHtmlAllowlist(doc.html || '')}</div>
    ${(doc.footnotes || []).length ? `<div class="doc-ft"><strong>Notas de Rodapé</strong><ol>${doc.footnotes.map((f) => `<li>${escapeHtml(f.text)}</li>`).join('')}</ol></div>` : ''}
    ${cfg.footerText ? `<div class="doc-ft">${escapeHtml(cfg.footerText)}</div>` : ''}
  `;
  const prevTitle = document.title;
  document.title = doc.title || 'Estudo Bíblico';
  document.body.classList.add('exg-printing-study');

  const cleanup = () => {
    document.body.classList.remove('exg-printing-study');
    document.title = prevTitle;
    if (printRoot) printRoot.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  try {
    if (typeof window.print === 'function') {
      window.setTimeout(() => {
        try { window.print(); } catch (_) { cleanup(); exportDocToHtml(doc); onToast('Impressão indisponível; salvo em HTML pronto para PDF.'); }
      }, 60);
      window.setTimeout(() => { if (document.body.classList.contains('exg-printing-study')) cleanup(); }, 15000);
    } else {
      cleanup();
      exportDocToHtml(doc);
      onToast('Documento salvo em HTML pronto para imprimir/PDF.');
    }
  } catch (_) {
    cleanup();
    exportDocToHtml(doc);
    onToast('Documento salvo em HTML pronto para imprimir/PDF.');
  }
}
