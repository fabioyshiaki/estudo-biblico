import { store } from '../core/store.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { openModalShell, closeModal } from './nav-modal.js';
import { myswordDictionaryAdapter } from '../formats/mysword-dictionary.js';
import {
  getCachedDictionariesWithTerm,
  queryNativeDictionariesWithTerm,
  rankDictionariesForQuery
} from '../formats/dictionary-lookup.js';

const RE_COMPANION_FILE_OR_ABBR = /^(?:bhse|shebanq|etcbc|openhb)(?:[._\-\s]|$)/i;
const RE_NON_COMPANION_LEXICON = /\b(?:twot|bdb|gesenius|strongs?|analitic|exeg|priberam|easton|champlin|vine|wycliffe)\b/i;
const RE_HEBREW_DICT = /hebr|bdb|gesenius|twot|strong|bhse|shebanq|etcbc|openhb|lexic/i;
const RE_HEBREW_CHARS = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

let modalSeq = 0;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function stripHebrewMarks(str) {
  return String(str || '')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[\u05BE\u05C0\u05C3]/g, '')
    .trim();
}

function formatNumberPt(rawNum) {
  const n = Number(String(rawNum || '').replace(/[^\d]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return String(rawNum || '').trim();
  return n.toLocaleString('pt-BR');
}

function getModuleLabel(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
}

function ensureShebanqFreqModalStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('shb-freq-modal-styles')) return;

  const style = document.createElement('style');
  style.id = 'shb-freq-modal-styles';
  style.textContent = `
    .shbf-wrap {
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-family: var(--font-sans, system-ui, sans-serif);
    }
    .shbf-hero {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      background: var(--bg-surface, #f7f6f2);
    }
    .shbf-word-col {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .shbf-surface {
      font-size: 22px;
      font-weight: 700;
      line-height: 1.3;
    }
    .shbf-sub {
      font-size: 12.5px;
      color: var(--text-muted, #5f6975);
    }
    .shbf-pill {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      border: 1px solid rgba(37, 97, 160, 0.34);
      background: rgba(37, 97, 160, 0.1);
      color: #2561a0;
      white-space: nowrap;
    }
    [data-theme="dark"] .shbf-pill {
      border-color: rgba(140, 194, 255, 0.36);
      background: rgba(140, 194, 255, 0.14);
      color: #8cc2ff;
    }
    .shbf-card {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      background: var(--bg-main, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .shbf-card-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #66707d);
    }
    .shbf-stat-row {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 13px;
      line-height: 1.45;
    }
    .shbf-stat-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 58px;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 12.5px;
      font-weight: 700;
      background: var(--bg-surface, #f2f1ed);
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      color: var(--text-main, #1f242b);
      flex-shrink: 0;
    }
    .shbf-note {
      font-size: 12px;
      line-height: 1.45;
      color: var(--text-muted, #606a76);
      padding-top: 6px;
      border-top: 1px solid var(--border-color, rgba(0, 0, 0, 0.08));
    }
    .shbf-dest-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .shbf-dest-btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-surface, #f8f7f4);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .shbf-dest-btn:active {
      opacity: 0.8;
    }
    .shbf-dest-main {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .shbf-dest-title {
      font-size: 13px;
      font-weight: 600;
      color: #2561a0;
    }
    [data-theme="dark"] .shbf-dest-title {
      color: #8cc2ff;
    }
    .shbf-dest-sub {
      font-size: 11.5px;
      color: var(--text-muted, #636d79);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .shbf-dest-arrow {
      font-size: 16px;
      color: var(--text-muted, #76808c);
      flex-shrink: 0;
    }
    .shbf-none {
      font-size: 12.5px;
      line-height: 1.45;
      color: var(--text-muted, #66707d);
    }
  `;
  document.head.appendChild(style);
}

function isStrictShebanqCompanionDict(mod) {
  if (!mod) return false;
  const fileBase = String(mod.fileName || '').replace(/\.dct\.mybible$/i, '').trim();
  const abbr = String(mod.abbr || '').trim();
  const titleNorm = normalizeAscii(`${mod.abbr || ''} ${mod.title || ''} ${fileBase}`);
  if (RE_NON_COMPANION_LEXICON.test(titleNorm)) return false;
  return RE_COMPANION_FILE_OR_ABBR.test(fileBase) || RE_COMPANION_FILE_OR_ABBR.test(abbr);
}

function entryMatchesHebrewContext(entry, { lemma = '', consLex = '', surface = '' } = {}) {
  if (!entry) return false;
  const rawBody = String(entry.raw || entry.html || entry.definition || entry.data || '')
    .replace(/<[^>]*>/g, ' ');
  if (!rawBody.trim()) return false;

  const bodyStripped = stripHebrewMarks(rawBody);
  const targets = [
    stripHebrewMarks(consLex),
    stripHebrewMarks(lemma),
    stripHebrewMarks(surface)
  ].filter(Boolean);

  // Para raízes com 2+ consoantes, exige que o verbete realmente mencione essa raiz hebraica
  const multiCons = targets.filter((t) => t.length >= 2);
  if (multiCons.length) {
    return multiCons.some((t) => bodyStripped.includes(t));
  }

  // Para prefixos de 1 letra (ex.: ו, ב, ה), exige correspondência vocalizada exata
  const exactVocalized = [String(lemma || '').trim(), String(surface || '').trim()].filter(Boolean);
  if (exactVocalized.length) {
    return exactVocalized.some((t) => rawBody.includes(t));
  }

  return false;
}

async function resolveCompanionWordIdMatches(
  dicts,
  { wordId = '', sheCode = '', lemma = '', consLex = '', surface = '' }
) {
  const candidates = [];
  if (sheCode) candidates.push(sheCode);
  if (wordId && /^\d+$/.test(wordId)) {
    candidates.push(`SHE${wordId}`);
    candidates.push(wordId);
  }
  if (!candidates.length || !dicts.length) return [];

  const companionDicts = dicts.filter((m) => isStrictShebanqCompanionDict(m));
  if (!companionDicts.length) return [];

  const found = [];
  for (const mod of companionDicts.slice(0, 4)) {
    for (const cand of candidates) {
      try {
        const entry = await myswordDictionaryAdapter.getEntry(mod.path, cand, {
          accentSensitive: false
        });
        if (entry && entry.word && entryMatchesHebrewContext(entry, { lemma, consLex, surface })) {
          found.push({
            module: mod,
            word: entry.word,
            kind: 'companion',
            badge: `Análise morfológica (#${wordId || cand})`
          });
          break;
        }
      } catch (err) {
        // Ignora módulo indisponível
      }
    }
  }
  return found;
}

async function resolveLemmaDictionaryMatches(dicts, lemmaCandidates) {
  if (!dicts.length || !lemmaCandidates.length) return [];

  const seenPaths = new Set();
  const matches = [];

  const addMatches = (list) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || !item.module || !item.module.path) continue;
      if (seenPaths.has(item.module.path)) continue;
      seenPaths.add(item.module.path);
      matches.push({
        module: item.module,
        word: item.word || lemmaCandidates[0],
        kind: 'lemma',
        badge: `Verbete: ${item.word || lemmaCandidates[0]}`
      });
    }
  };

  let nativeChecked = false;
  for (const term of lemmaCandidates) {
    const cached = getCachedDictionariesWithTerm(dicts, term, { favoritesOnly: false });
    if (cached) {
      addMatches(cached);
      nativeChecked = true;
      continue;
    }

    const nativeRes = await queryNativeDictionariesWithTerm(dicts, term, { favoritesOnly: false });
    if (nativeRes && nativeRes.supported && nativeRes.ready) {
      addMatches(nativeRes.matches);
      nativeChecked = true;
    }
  }

  // Contingência leve quando o índice nativo ainda não terminou ou fora do Android
  if (!nativeChecked) {
    const hebrewPool = dicts.filter((m) => {
      const hay = `${m.abbr || ''} ${m.title || ''} ${m.fileName || ''} ${m.language || ''}`;
      return RE_HEBREW_DICT.test(hay);
    });
    const ranked = rankDictionariesForQuery(hebrewPool, lemmaCandidates[0], {
      moduleHint: 'hebr'
    }).slice(0, 12);

    for (const mod of ranked) {
      if (seenPaths.has(mod.path)) continue;
      for (const term of lemmaCandidates) {
        try {
          const hit = await myswordDictionaryAdapter.findQuickMatch(mod.path, term, {
            accentSensitive: false,
            matchMode: 'exact'
          });
          if (hit && hit.word) {
            addMatches([{ module: mod, word: hit.word }]);
            break;
          }
        } catch (err) {
          // Ignora falha pontual
        }
      }
    }
  }

  return matches.slice(0, 6);
}

async function checkActiveBibleHasTerm(searchTerm) {
  const clean = String(searchTerm || '').trim();
  if (clean.length < 2) return null;
  const activeBible = store.getActiveBible();
  if (!activeBible || !activeBible.path) return null;

  try {
    const res = await nativeBridge.queryModule(
      activeBible.path,
      'SELECT 1 AS ok FROM Bible WHERE Scripture LIKE ? LIMIT 1',
      [`%${clean}%`]
    );
    const hasRows = Boolean(res && Array.isArray(res.rows) && res.rows.length > 0);
    if (!hasRows) return null;
    return {
      bible: activeBible,
      query: clean
    };
  } catch (err) {
    return null;
  }
}

export function openShebanqFreqModal({
  freqLabel = '',
  surface = '',
  translit = '',
  gloss = '',
  lemma = '',
  consLex = '',
  wordId = '',
  sheCode = '',
  originVerse = 0,
  onOpenDictionaryEntry = () => {},
  onSearchBible = () => {}
} = {}) {
  ensureShebanqFreqModalStyles();
  const seq = ++modalSeq;

  const cleanFreq = String(freqLabel || '').trim();
  const cleanSurface = String(surface || '').trim();
  const cleanTranslit = String(translit || '').trim();
  const cleanGloss = String(gloss || '').trim();
  const cleanLemma = String(lemma || '').trim();
  const cleanCons = String(consLex || '').trim();
  const cleanWordId = String(wordId || '').trim();
  const cleanSheCode = String(sheCode || '').trim();

  const parts = cleanFreq.split('/').map((s) => s.trim()).filter(Boolean);
  const occRaw = parts[0] || '';
  const lexRaw = parts[1] || '';
  const occNum = Number(occRaw);
  const lexNum = Number(lexRaw);
  const hasTwoNums = parts.length === 2 && Number.isFinite(occNum) && Number.isFinite(lexNum);
  const isHomographHigher = hasTwoNums && occNum > lexNum;

  const modal = openModalShell({
    title: cleanFreq ? `Frequência bíblica (${cleanFreq})` : 'Frequência bíblica (SHEBANQ)'
  });
  if (!modal || !modal.body) return;

  const surfaceDir = RE_HEBREW_CHARS.test(cleanSurface || cleanLemma) ? 'rtl' : 'ltr';
  const subBits = [cleanTranslit, cleanGloss].filter(Boolean);
  const displayLemma = cleanLemma || cleanCons;
  const lemmaInline = displayLemma
    ? ` <span dir="${RE_HEBREW_CHARS.test(displayLemma) ? 'rtl' : 'ltr'}" style="font-weight:700;">${escapeHtml(displayLemma)}</span>`
    : '';

  const statsHtml = hasTwoNums
    ? `
      <div class="shbf-stat-row">
        <span class="shbf-stat-num">${escapeHtml(formatNumberPt(occRaw))}</span>
        <span><strong>Frequência da forma:</strong> quantas vezes esta grafia/forma específica ocorre no Antigo Testamento Hebraico.</span>
      </div>
      <div class="shbf-stat-row">
        <span class="shbf-stat-num">${escapeHtml(formatNumberPt(lexRaw))}</span>
        <span><strong>Frequência do lema:</strong> quantas vezes o lema/raiz${lemmaInline} ocorre ao todo no Antigo Testamento Hebraico.</span>
      </div>
      ${isHomographHigher
        ? '<div class="shbf-note"><strong>Por que o 1º número é maior que o 2º?</strong> Porque a grafia consonantal sem vogais coincide com palavras homógrafas pertencentes a outros lemas no texto massorético.</div>'
        : ''}
    `
    : `
      <div class="shbf-stat-row">
        <span class="shbf-stat-num">${escapeHtml(cleanFreq || '—')}</span>
        <span>Contagem estatística de ocorrências desta palavra no Antigo Testamento Hebraico (base ETCBC / SHEBANQ).</span>
      </div>
    `;

  const wordIdNote = cleanWordId
    ? ` ID interno da palavra no manuscrito (ETCBC): <strong>#${escapeHtml(cleanWordId)}</strong>.`
    : '';

  modal.body.innerHTML = `
    <div class="shbf-wrap">
      ${(cleanSurface || subBits.length || cleanFreq) ? `
        <div class="shbf-hero">
          <div class="shbf-word-col">
            ${cleanSurface ? `<span class="shbf-surface" dir="${surfaceDir}">${escapeHtml(cleanSurface)}</span>` : ''}
            ${subBits.length ? `<span class="shbf-sub">${escapeHtml(subBits.join(' • '))}</span>` : ''}
          </div>
          ${cleanFreq ? `<span class="shbf-pill" dir="ltr">${escapeHtml(cleanFreq)}</span>` : ''}
        </div>
      ` : ''}

      <div class="shbf-card">
        <span class="shbf-card-title">O que significam estes números</span>
        ${statsHtml}
        <div class="shbf-note">
          Estes números vêm da base linguística <strong>ETCBC / SHEBANQ</strong> e representam apenas estatísticas de frequência no texto hebraico — <strong>não</strong> são números Strong nem códigos de dicionário.${wordIdNote}
        </div>
      </div>

      <div class="shbf-card">
        <span class="shbf-card-title">Destinos disponíveis nos módulos instalados</span>
        <div id="shbf-dest-box" class="shbf-none">Verificando se existe algum destino vinculado...</div>
      </div>
    </div>
  `;

  const destBox = modal.body.querySelector('#shbf-dest-box');
  if (!destBox) return;

  const lemmaCandidates = [];
  const pushCand = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (!lemmaCandidates.includes(clean)) lemmaCandidates.push(clean);
  };
  pushCand(cleanLemma);
  pushCand(cleanCons);
  if (cleanLemma && RE_HEBREW_CHARS.test(cleanLemma)) {
    pushCand(stripHebrewMarks(cleanLemma));
  }

  const bibleSearchTerm = cleanCons.length >= 2
    ? cleanCons
    : (cleanLemma && stripHebrewMarks(cleanLemma).length >= 2 ? stripHebrewMarks(cleanLemma) : '');

  const allDicts = store.getDictionaries();

  Promise.all([
    resolveCompanionWordIdMatches(allDicts, {
      wordId: cleanWordId,
      sheCode: cleanSheCode,
      lemma: cleanLemma,
      consLex: cleanCons,
      surface: cleanSurface
    }),
    resolveLemmaDictionaryMatches(allDicts, lemmaCandidates),
    checkActiveBibleHasTerm(bibleSearchTerm)
  ])
    .then(([companionHits, lemmaHits, bibleHit]) => {
      if (seq !== modalSeq || !document.body.contains(destBox)) return;

      const actions = [];
      const seenDictPaths = new Set();

      for (const hit of companionHits) {
        if (!hit || !hit.module || seenDictPaths.has(hit.module.path)) continue;
        seenDictPaths.add(hit.module.path);
        actions.push({
          type: 'dict',
          modulePath: hit.module.path,
          word: hit.word,
          title: `Abrir em ${getModuleLabel(hit.module)}`,
          sub: `${hit.badge} • Verbete: ${hit.word}`
        });
      }

      for (const hit of lemmaHits) {
        if (!hit || !hit.module || seenDictPaths.has(hit.module.path)) continue;
        seenDictPaths.add(hit.module.path);
        actions.push({
          type: 'dict',
          modulePath: hit.module.path,
          word: hit.word,
          title: `Abrir lema em ${getModuleLabel(hit.module)}`,
          sub: hit.badge
        });
      }

      if (bibleHit && bibleHit.query) {
        actions.push({
          type: 'bible_search',
          query: bibleHit.query,
          title: `Ver ocorrências de "${bibleHit.query}" na Bíblia`,
          sub: `Concordância em ${getModuleLabel(bibleHit.bible)} (${lexRaw ? `${formatNumberPt(lexRaw)} no AT` : cleanFreq})`
        });
      }

      if (!actions.length) {
        const prefixHint = (cleanCons && cleanCons.length === 1)
          ? ' Além disso, trata-se de um prefixo de 1 letra, sem busca individual relevante.'
          : '';
        destBox.className = 'shbf-none';
        destBox.innerHTML =
          `Nenhum dicionário instalado possui verbete vinculado a estes números ou a este lema.${prefixHint}`;
        return;
      }

      destBox.className = 'shbf-dest-list';
      destBox.innerHTML = actions.map((act, idx) => `
        <button type="button" class="shbf-dest-btn" data-shbf-act="${idx}">
          <span class="shbf-dest-main">
            <span class="shbf-dest-title">${escapeHtml(act.title)}</span>
            <span class="shbf-dest-sub">${escapeHtml(act.sub)}</span>
          </span>
          <span class="shbf-dest-arrow">&rsaquo;</span>
        </button>
      `).join('');

      destBox.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-shbf-act]');
        if (!btn) return;
        const idx = Number(btn.getAttribute('data-shbf-act'));
        const chosen = actions[idx];
        if (!chosen) return;

        closeModal();
        if (chosen.type === 'dict') {
          onOpenDictionaryEntry({
            modulePath: chosen.modulePath,
            word: chosen.word,
            originVerse
          });
        } else if (chosen.type === 'bible_search') {
          onSearchBible(chosen.query);
        }
      });
    })
    .catch(() => {
      if (seq !== modalSeq || !document.body.contains(destBox)) return;
      destBox.className = 'shbf-none';
      destBox.textContent = 'Estes números são apenas estatísticas de frequência e não possuem destino vinculado.';
    });
}
