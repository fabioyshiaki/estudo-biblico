/**
 * Componente padrão único de visualização de passagens bíblicas DENTRO da página.
 * Usado por Atlas, Biblioteca, Parábolas, Milagres, Profecias, Festas e Medidas.
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { getBookShortAbbr } from '../formats/analytics-service.js';

const BOOK_ALIASES = {
  gn: 1, gen: 1, genesis: 1,
  ex: 2, exo: 2, exod: 2, exodo: 2,
  lv: 3, lev: 3, levitico: 3, leviticus: 3,
  nm: 4, num: 4, numeros: 4, numbers: 4,
  dt: 5, deu: 5, deut: 5, deuteronomio: 5, deuteronomy: 5,
  js: 6, jos: 6, josh: 6, josue: 6, joshua: 6,
  jz: 7, jdg: 7, judg: 7, juizes: 7, judges: 7,
  rt: 8, rut: 8, ruth: 8, rute: 8,
  '1sm': 9, '1sa': 9, '1sam': 9, '1samuel': 9,
  '2sm': 10, '2sa': 10, '2sam': 10, '2samuel': 10,
  '1rs': 11, '1ki': 11, '1kgs': 11, '1kings': 11, '1reis': 11,
  '2rs': 12, '2ki': 12, '2kgs': 12, '2kings': 12, '2reis': 12,
  '1cr': 13, '1ch': 13, '1chr': 13, '1chronicles': 13, '1cronicas': 13,
  '2cr': 14, '2ch': 14, '2chr': 14, '2chronicles': 14, '2cronicas': 14,
  ed: 15, ezr: 15, ezra: 15, esdras: 15,
  ne: 16, neh: 16, neemias: 16, nehemiah: 16,
  et: 17, est: 17, esth: 17, ester: 17, esther: 17,
  job: 18,
  sl: 19, ps: 19, psa: 19, psalm: 19, psalms: 19, salmo: 19, salmos: 19,
  pv: 20, pr: 20, pro: 20, prov: 20, proverbios: 20, proverbs: 20,
  ec: 21, ecc: 21, eccl: 21, eclesiastes: 21, ecclesiastes: 21,
  ct: 22, sng: 22, song: 22, cantares: 22, canticos: 22,
  is: 23, isa: 23, isaias: 23, isaiah: 23,
  jr: 24, jer: 24, jeremias: 24, jeremiah: 24,
  lm: 25, lam: 25, lamentacoes: 25, lamentations: 25,
  ez: 26, eze: 26, ezek: 26, ezequiel: 26, ezekiel: 26,
  dn: 27, dan: 27, daniel: 27,
  os: 28, hos: 28, oseias: 28, hosea: 28,
  jl: 29, joe: 29, joel: 29,
  am: 30, amo: 30, amos: 30,
  ob: 31, oba: 31, obad: 31, obadias: 31, obadiah: 31,
  jn: 32, jon: 32, jonas: 32, jonah: 32,
  mq: 33, mi: 33, mic: 33, miqueias: 33, micah: 33,
  na: 34, nah: 34, naum: 34, nahum: 34,
  hc: 35, hab: 35, habacuque: 35, habakkuk: 35,
  sf: 36, zep: 36, zeph: 36, sofonias: 36, zephaniah: 36,
  ag: 37, hag: 37, ageu: 37, haggai: 37,
  zc: 38, zec: 38, zech: 38, zacarias: 38, zechariah: 38,
  ml: 39, mal: 39, malaquias: 39, malachi: 39,
  mt: 40, mat: 40, matt: 40, mateus: 40, matthew: 40,
  mc: 41, mk: 41, mrk: 41, marcos: 41, mark: 41,
  lc: 42, lk: 42, luk: 42, lucas: 42, luke: 42,
  jo: 43, jhn: 43, john: 43, joao: 43,
  at: 44, act: 44, acts: 44, atos: 44,
  rm: 45, rom: 45, romanos: 45, romans: 45,
  '1co': 46, '1cor': 46, '1corintios': 46, '1corinthians': 46,
  '2co': 47, '2cor': 47, '2corintios': 47, '2corinthians': 47,
  gl: 48, gal: 48, galatas: 48, galatians: 48,
  ef: 49, eph: 49, efesios: 49, ephesians: 49,
  fp: 50, php: 50, phil: 50, filipenses: 50, philippians: 50,
  cl: 51, col: 51, colossenses: 51, colossians: 51,
  '1ts': 52, '1th': 52, '1thess': 52, '1tessalonicenses': 52, '1thessalonians': 52,
  '2ts': 53, '2th': 53, '2thess': 53, '2tessalonicenses': 53, '2thessalonians': 53,
  '1tm': 54, '1ti': 54, '1tim': 54, '1timoteo': 54, '1timothy': 54,
  '2tm': 55, '2ti': 55, '2tim': 55, '2timoteo': 55, '2timothy': 55,
  tt: 56, tit: 56, titus: 56, tito: 56,
  fm: 57, phm: 57, phlm: 57, filemom: 57, filemon: 57, philemon: 57,
  hb: 58, heb: 58, hebreus: 58, hebrews: 58,
  tg: 59, jas: 59, jam: 59, tiago: 59, james: 59,
  '1pe': 60, '1pt': 60, '1pet': 60, '1pedro': 60, '1peter': 60,
  '2pe': 61, '2pt': 61, '2pet': 61, '2pedro': 61, '2peter': 61,
  '1jo': 62, '1jn': 62, '1john': 62, '1joao': 62,
  '2jo': 63, '2jn': 63, '2john': 63, '2joao': 63,
  '3jo': 64, '3jn': 64, '3john': 64, '3joao': 64,
  jd: 65, jud: 65, jude: 65, judas: 65,
  ap: 66, rev: 66, apoc: 66, apocalipse: 66, revelation: 66
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function extractCleanVerseText(vObj) {
  if (!vObj) return '';
  const raw = String(vObj.html || vObj.text || '').trim();
  if (!raw) return '';
  return raw
    .replace(/<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi, '')
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:p|div|li|h[1-6]|tr|td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveBookId(rawToken) {
  const raw = String(rawToken || '').trim();
  if (!raw) return 0;
  if (/^J[óÓ]$/.test(raw)) return 18;
  return BOOK_ALIASES[normKey(raw)] || 0;
}

/**
 * Interpreta uma ou várias referências separadas por ";"
 * Ex.: "Lv 23:5–14", "Lv 25:2–7; Dt 15:1", "Mt 13:1-9", "Gn 1"
 */
export function parseInlinePassageRefs(input) {
  const out = [];
  if (!input) return out;

  const list = Array.isArray(input) ? input : String(input).split(/\s*;\s*/);
  let lastBook = 0;

  for (const item of list) {
    if (!item) continue;

    if (typeof item === 'object') {
      const b = Number(item.book || item.b) || 0;
      const ch = Number(item.chapter || item.ch || item.startCh || item.c) || 1;
      const vStart = Number(item.verse || item.v || item.startV || item.fromVerse) || 0;
      const vEnd = Number(item.endVerse || item.endV || item.toVerse) || vStart;
      const endCh = Number(item.endChapter || item.endCh) || ch;
      if (b >= 1 && b <= 66) {
        const lbl = item.label || (vStart > 0
          ? (vEnd > vStart ? `${getBookShortAbbr(b)} ${ch}:${vStart}–${vEnd}` : `${getBookShortAbbr(b)} ${ch}:${vStart}`)
          : `${getBookShortAbbr(b)} ${ch}`);
        out.push({ book: b, chapter: ch, endChapter: endCh, startVerse: vStart, endVerse: vEnd, label: lbl });
        lastBook = b;
      }
      continue;
    }

    const str = String(item).trim();
    if (!str) continue;

    // Padrão com nome de livro: "1Rs 6:38", "Lv 23:5–14", "Mt 5:1–7:29", "Jo 9"
    const mFull = /^([123]?\s*[A-Za-zÀ-ÿ]+)\.?\s+(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?(?:\s*[-–—]\s*(?:(\d{1,3})\s*[:.]\s*)?(\d{1,3}))?/.exec(str);
    if (mFull) {
      const b = resolveBookId(mFull[1]);
      if (b >= 1 && b <= 66) {
        lastBook = b;
        const ch = Number(mFull[2]) || 1;
        const hasV = Boolean(mFull[3]);
        const startV = hasV ? (Number(mFull[3]) || 1) : 0;
        let endCh = ch;
        let endV = startV;

        if (mFull[4] && mFull[5]) {
          endCh = Math.max(ch, Number(mFull[4]) || ch);
          endV = Number(mFull[5]) || 1;
        } else if (mFull[5]) {
          if (hasV) {
            endV = Math.max(startV, Number(mFull[5]) || startV);
          } else {
            endCh = Math.max(ch, Number(mFull[5]) || ch);
          }
        }

        out.push({
          book: b,
          chapter: ch,
          endChapter: endCh,
          startVerse: startV,
          endVerse: endV,
          label: str
        });
        continue;
      }
    }

    // Continuação sem repetir livro: "27:13" ou "10–14"
    if (lastBook > 0) {
      const mShort = /^(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?(?:\s*[-–—]\s*(\d{1,3}))?/.exec(str);
      if (mShort) {
        const ch = Number(mShort[1]) || 1;
        const startV = mShort[2] ? Number(mShort[2]) : 0;
        const endV = mShort[3] ? Math.max(startV, Number(mShort[3])) : startV;
        out.push({
          book: lastBook,
          chapter: ch,
          endChapter: ch,
          startVerse: startV,
          endVerse: endV,
          label: `${getBookShortAbbr(lastBook)} ${str}`
        });
      }
    }
  }

  return out;
}

async function resolveBibleForBook(bookId, preferredPath = '') {
  const bibles = store.getBibles();
  if (!bibles.length) return null;

  const active = preferredPath
    ? (bibles.find((b) => b.path === preferredPath) || store.getActiveBible() || bibles[0])
    : (store.getActiveBible() || bibles[0]);

  const checkHasBook = async (mod) => {
    if (!mod) return false;
    let books = store.getCachedBooks(mod.path);
    if (!Array.isArray(books) || !books.length) {
      const adapter = getAdapterForModule(mod);
      if (!adapter) return false;
      books = await adapter.getAvailableBooks(mod.path).catch(() => []);
      if (Array.isArray(books) && books.length) store.setCachedBooks(mod.path, books);
    }
    return Array.isArray(books) && books.includes(bookId);
  };

  if (await checkHasBook(active)) return active;
  for (const mod of bibles.slice(0, 18)) {
    if (mod.path === active.path) continue;
    if (await checkHasBook(mod)) return mod;
  }
  return active;
}

async function loadVersesForRef(refSpec, { preferredBiblePath = '', maxVerses = 28 } = {}) {
  const bible = await resolveBibleForBook(refSpec.book, preferredBiblePath);
  if (!bible) return { bibleLabel: '', verses: [], truncated: 0 };

  const adapter = getAdapterForModule(bible);
  if (!adapter) return { bibleLabel: '', verses: [], truncated: 0 };

  const bibleLabel = bible.abbr || bible.title || bible.fileName || 'Bíblia';
  const startCh = Math.max(1, Number(refSpec.chapter) || 1);
  const endCh = Math.min(startCh + 1, Math.max(startCh, Number(refSpec.endChapter) || startCh));

  const versesOut = [];
  let truncated = 0;

  for (let ch = startCh; ch <= endCh; ch++) {
    const raw = await adapter
      .getChapterVerses(bible.path, refSpec.book, ch, { showStrongs: false, showMorph: false })
      .catch(() => []);

    for (const v of Array.isArray(raw) ? raw : []) {
      const vn = Number(v && v.verse) || 0;
      if (vn < 1) continue;

      if (refSpec.startVerse > 0) {
        if (ch === startCh && vn < refSpec.startVerse) continue;
        if (ch === endCh && refSpec.endVerse >= refSpec.startVerse && vn > refSpec.endVerse) continue;
      }

      const txt = extractCleanVerseText(v);
      if (!txt) continue;

      if (versesOut.length < maxVerses) {
        versesOut.push({ book: refSpec.book, chapter: ch, verse: vn, text: txt });
      } else {
        truncated++;
      }
    }
  }

  return { bibleLabel, verses: versesOut, truncated };
}

/**
 * Renderiza o cartão padrão de visualização de passagem DENTRO da página em `hostEl`.
 */
export async function renderInlinePassageBox(hostEl, {
  title = '',
  subtitle = '',
  refs = [],
  preferredBiblePath = '',
  onNavigateVerse = null,
  onClose = null
} = {}) {
  if (!hostEl) return;

  const parsedRefs = parseInlinePassageRefs(refs);
  if (!parsedRefs.length) {
    hostEl.innerHTML = '';
    return;
  }

  let activeIdx = 0;
  let seq = 0;

  async function paint() {
    const mySeq = ++seq;
    const curRef = parsedRefs[activeIdx] || parsedRefs[0];
    const fullHeaderRef = curRef.startVerse > 0
      ? (curRef.endVerse > curRef.startVerse
          ? `${formatReference(curRef.book, curRef.chapter, curRef.startVerse)}–${curRef.endVerse}`
          : formatReference(curRef.book, curRef.chapter, curRef.startVerse))
      : `${getBookName(curRef.book)} ${curRef.chapter}`;

    const tabsHtml = parsedRefs.length > 1
      ? `
        <div class="app-ip-tabs">
          ${parsedRefs.map((r, i) => `
            <button type="button" class="app-ip-tab${i === activeIdx ? ' is-active' : ''}" data-ip-tab="${i}">
              ${escapeHtml(r.label)}
            </button>
          `).join('')}
        </div>
      `
      : '';

    hostEl.innerHTML = `
      <section class="app-inline-passage-box">
        <div class="app-ip-head">
          <div class="app-ip-title-wrap">
            <strong class="app-ip-title">${escapeHtml(title || fullHeaderRef)}</strong>
            <span class="app-ip-sub">${escapeHtml(subtitle ? `${subtitle} • ${fullHeaderRef}` : fullHeaderRef)}</span>
          </div>
          <div class="app-ip-actions">
            ${typeof onNavigateVerse === 'function' ? `<button type="button" class="app-ip-btn" data-ip-open-reader="1">Abrir na Bíblia</button>` : ''}
            <button type="button" class="app-ip-btn app-ip-btn--close" data-ip-close="1" aria-label="Fechar passagem">&times;</button>
          </div>
        </div>
        ${tabsHtml}
        <div class="app-ip-body">
          <div class="app-ip-loading">Carregando texto bíblico...</div>
        </div>
      </section>
    `;

    bindBoxActions(curRef);

    const loaded = await loadVersesForRef(curRef, { preferredBiblePath });
    if (mySeq !== seq) return;

    const bodyEl = hostEl.querySelector('.app-ip-body');
    const subEl = hostEl.querySelector('.app-ip-sub');
    if (subEl && loaded.bibleLabel) {
      subEl.textContent = `${subtitle ? `${subtitle} • ` : ''}${fullHeaderRef} • ${loaded.bibleLabel}`;
    }

    if (!bodyEl) return;
    if (!loaded.verses.length) {
      bodyEl.innerHTML = '<div class="app-ip-empty">Texto indisponível na Bíblia ativa para esta referência.</div>';
      return;
    }

    bodyEl.innerHTML = `
      <div class="app-ip-verses">
        ${loaded.verses.map((v) => `
          <p class="app-ip-verse">
            <span class="app-ip-vnum">${v.verse}</span>${escapeHtml(v.text)}
          </p>
        `).join('')}
      </div>
      ${loaded.truncated > 0 ? `<div class="app-ip-more">+${loaded.truncated} ${Number(loaded.truncated)===1?'versículo':'versículos'} restante(s) — toque em "Abrir na Bíblia" para ler o capítulo completo.</div>` : ''}
    `;
  }

  function bindBoxActions(curRef) {
    hostEl.querySelectorAll('[data-ip-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextIdx = Number(btn.getAttribute('data-ip-tab')) || 0;
        if (nextIdx === activeIdx) return;
        activeIdx = nextIdx;
        paint();
      });
    });

    hostEl.querySelector('[data-ip-open-reader]')?.addEventListener('click', () => {
      if (typeof onNavigateVerse === 'function') {
        onNavigateVerse({
          book: curRef.book,
          chapter: curRef.chapter,
          verse: curRef.startVerse || 1
        });
      }
    });

    hostEl.querySelector('[data-ip-close]')?.addEventListener('click', () => {
      hostEl.innerHTML = '';
      if (typeof onClose === 'function') onClose();
    });
  }

  await paint();
}
