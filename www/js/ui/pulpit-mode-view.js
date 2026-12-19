/**
 * Modo Púlpito (Item 62, Lote 7 — opção B aprovada pelo Fabio em
 * 19/12/2026: texto grande à esquerda, roteiro em cartões à direita
 * com AGORA/DEPOIS/FECHO, cronômetro no topo, "próxima fala" na base,
 * fundo escuro).
 *
 * Nasce de um Estudo ou Nota aberta: títulos viram cartões do roteiro,
 * parágrafos/citações/listas viram o texto grande do bloco. Referência
 * bíblica detectada no bloco busca o texto na versão de exibição
 * escolhível (comparison-version-picker.js, Lote 0) — nunca ARC fixa.
 *
 * Contratos: pt-BR; selos Fato (texto/tempo decorrido) e Modelo (fim
 * previsto); áudio/TTS desligado por padrão; cronômetro com marcos
 * editáveis (padrão 10/20/30 min), vibração curta nos marcos e dupla
 * no tempo final; WakeLock liberado ao sair; avanço/recuo por toque
 * nas laterais, caneta, deslize e teclado; fonte ajustável; sem popup
 * das 4 áreas; sem "Continuar leitura".
 */
import { findBibleReferencesInText } from '../core/bible-refs.js';
import { getBookName } from '../core/canon.js';
import {
  bindComparisonBibleSelect,
  getComparisonBibleLabel,
  getSelectedComparisonBiblePath,
  readVersePlainText,
  renderComparisonBibleSelectHtml
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles,
  escapeEvidenceHtml,
  renderCollapsibleGroup,
  renderEvidenceBadge
} from './evidence-ui.js';

const PREFS_KEY = 'gobible_pulpit_v1';
const PICKER_SCOPE = 'pulpito';
const MAX_VERSES_PER_BLOCK = 16;
const BLOCK_CHAR_CAP = 1050;
const PARAGRAPH_CHAR_CAP = 850;

function esc(value) {
  return escapeEvidenceHtml(String(value ?? ''));
}

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function loadPrefs() {
  const fallback = { fontPx: 30, milestones: [10, 20, 30], tts: false };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return { ...fallback };
    const milestones = normalizeMilestones(parsed.milestones);
    return {
      fontPx: Math.min(46, Math.max(20, Number(parsed.fontPx) || fallback.fontPx)),
      milestones: milestones.length ? milestones : fallback.milestones,
      tts: parsed.tts === true
    };
  } catch (err) {
    return { ...fallback };
  }
}

function savePrefs(prefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (err) { /* preferência vale só na sessão */ }
}

export function normalizeMilestones(list) {
  const values = (Array.isArray(list) ? list : [])
    .map((n) => Math.round(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 240);
  return [...new Set(values)].sort((a, b) => a - b).slice(0, 3);
}

export function formatPulpitClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Referência com intervalo: "Hb 11:1–6" → versículos 1..6. */
function refFromText(text) {
  const clean = cleanText(text);
  if (!clean || !/\d/.test(clean)) return null;
  let hits = [];
  try {
    hits = findBibleReferencesInText(clean) || [];
  } catch (err) {
    hits = [];
  }
  if (!hits.length) return null;
  const hit = hits[0];
  let verseTo = hit.verse;
  const tail = clean.slice(hit.end, hit.end + 12);
  const rangeInLabel = /[-–—]\s*(\d{1,3})\s*$/.exec(String(hit.label || ''));
  const rangeAfter = /^\s*[-–—]\s*(\d{1,3})(?!\s*[:.]\s*\d)/.exec(tail);
  const candidate = rangeInLabel ? Number(rangeInLabel[1])
    : (rangeAfter ? Number(rangeAfter[1]) : hit.verse);
  if (candidate > hit.verse && candidate - hit.verse <= 60) verseTo = candidate;
  return {
    book: hit.book,
    chapter: hit.chapter,
    verseFrom: hit.verse,
    verseTo,
    label: refLabel(hit.book, hit.chapter, hit.verse, verseTo)
  };
}

function refLabel(book, chapter, verseFrom, verseTo) {
  const name = getBookName(book) || 'Passagem';
  return verseTo > verseFrom
    ? `${name} ${chapter}:${verseFrom}–${verseTo}`
    : `${name} ${chapter}:${verseFrom}`;
}

/** "(v. 1–2)" dentro do bloco, usando a passagem do documento. */
function relativeVerseRef(text, docRef) {
  if (!docRef) return null;
  const match = /\(\s*vv?\.\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*\)/i
    .exec(String(text || ''));
  if (!match) return null;
  const verseFrom = Number(match[1]);
  const verseTo = match[2] ? Number(match[2]) : verseFrom;
  if (!verseFrom || verseTo < verseFrom) return null;
  return {
    book: docRef.book,
    chapter: docRef.chapter,
    verseFrom,
    verseTo,
    label: refLabel(docRef.book, docRef.chapter, verseFrom, verseTo)
  };
}

function splitLongParagraph(text) {
  const clean = cleanText(text);
  if (clean.length <= PARAGRAPH_CHAR_CAP) return clean ? [clean] : [];
  const sentences = clean.match(/[^.!?…]+[.!?…]+["”»)]*\s*|[^.!?…]+$/g) || [clean];
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (current && current.length + piece.length + 1 > PARAGRAPH_CHAR_CAP) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Converte o Estudo/Nota aberta em blocos de apresentação.
 * Devolve { title, docRef, blocks } — blocks: [{ heading, kind,
 * paragraphs, ref, fala }]. Sem conteúdo aproveitável, blocks = [].
 */
export function buildPulpitBlocks({ title = '', html = '', plainText = '' } = {}) {
  const docTitle = cleanText(title) || 'Sem título';
  const items = []; // { type: 'heading'|'paragraph'|'quote', text }

  const pushText = (type, text) => {
    const clean = cleanText(text);
    if (clean) items.push({ type, text: clean });
  };

  let parsedFromHtml = false;
  if (html && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(String(html), 'text/html');
      const nodes = doc.body
        ? doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,blockquote,li,tr,img')
        : [];
      nodes.forEach((node) => {
        const tag = node.tagName.toLowerCase();
        // Só o elemento mais externo conta (p dentro de blockquote/li/tr
        // já entra pelo pai; li dentro de li idem).
        if (node.parentElement
          && node.parentElement.closest('blockquote,li,tr')
          && tag !== 'img') return;
        if (tag === 'img') {
          const alt = cleanText(node.getAttribute('alt') || '');
          if (alt) pushText('paragraph', `[Imagem: ${alt}]`);
          return;
        }
        if (/^h[1-6]$/.test(tag)) pushText('heading', node.textContent);
        else if (tag === 'blockquote') pushText('quote', node.textContent);
        else if (tag === 'li') pushText('paragraph', `• ${cleanText(node.textContent)}`);
        else if (tag === 'tr') {
          const cells = [...node.querySelectorAll('th,td')]
            .map((cell) => cleanText(cell.textContent)).filter(Boolean);
          if (cells.length) pushText('paragraph', cells.join(' · '));
        } else pushText('paragraph', node.textContent);
      });
      parsedFromHtml = items.length > 0;
    } catch (err) {
      parsedFromHtml = false;
    }
  }

  if (!parsedFromHtml) {
    const source = String(plainText || '').replace(/\r\n?/g, '\n');
    for (const rawLine of source.split(/\n{2,}/)) {
      const chunk = rawLine.trim();
      if (!chunk) continue;
      for (const line of chunk.split('\n')) {
        const clean = line.trim();
        if (!clean) continue;
        if (/^#{1,6}\s+/.test(clean)) pushText('heading', clean.replace(/^#{1,6}\s+/, ''));
        else if (/^>\s?/.test(clean)) pushText('quote', clean.replace(/^>\s?/, ''));
        else if (/^[-*•]\s+/.test(clean)) pushText('paragraph', `• ${clean.replace(/^[-*•]\s+/, '')}`);
        else pushText('paragraph', clean);
      }
    }
  }

  const blocks = [];
  let current = null;
  const startBlock = (heading, kind = 'texto') => {
    current = {
      heading: cleanText(heading) || docTitle,
      kind,
      paragraphs: [],
      chars: 0,
      ref: null,
      fala: ''
    };
    blocks.push(current);
    return current;
  };
  const addParagraph = (text, kind) => {
    for (const chunk of splitLongParagraph(text)) {
      if (!current) startBlock(docTitle);
      if (current.paragraphs.length && current.chars + chunk.length > BLOCK_CHAR_CAP) {
        const base = current.heading.replace(/\s*\(continuação\)$/i, '');
        startBlock(`${base} (continuação)`, current.kind);
      }
      if (kind === 'citacao' && !current.paragraphs.length) current.kind = 'citacao';
      current.paragraphs.push(chunk);
      current.chars += chunk.length;
    }
  };

  for (const item of items) {
    if (item.type === 'heading') {
      // Título do documento repetido como 1.º título, sem texto ainda:
      // o próximo título assume o bloco em vez de criar cartão vazio.
      if (current && !current.paragraphs.length
        && current.heading.toLowerCase() === docTitle.toLowerCase()
        && item.text.toLowerCase() !== docTitle.toLowerCase()) {
        current.heading = item.text;
      } else if (!current || current.paragraphs.length
        || current.heading.toLowerCase() !== item.text.toLowerCase()) {
        startBlock(item.text);
      }
    } else {
      addParagraph(item.text, item.type === 'quote' ? 'citacao' : 'texto');
    }
  }

  const useful = blocks.filter(
    (block) => block.paragraphs.length
      || block.heading.toLowerCase() !== docTitle.toLowerCase()
  );
  const finalBlocks = useful.length ? useful : blocks;

  const docRef = refFromText(docTitle)
    || finalBlocks.map((block) => refFromText(
      `${block.heading} ${block.paragraphs.join(' ')}`
    )).find(Boolean)
    || null;

  for (const block of finalBlocks) {
    block.ref = refFromText(block.heading)
      || relativeVerseRef(block.heading, docRef)
      || block.paragraphs.map((p) => refFromText(p)).find(Boolean)
      || relativeVerseRef(block.paragraphs.join(' '), docRef)
      || null;
    const first = block.paragraphs[0] || '';
    const sentence = (first.match(/^[^.!?…]+[.!?…]+["”»)]*/) || [first])[0] || '';
    block.fala = cleanText(sentence).slice(0, 180) || block.heading;
    delete block.chars;
  }

  return { title: docTitle, docRef, blocks: finalBlocks };
}

/** Autoteste do pré-voo: conversão e relógio sem tocar em dados do Fabio. */
export function pulpitSelfTest() {
  const sample = buildPulpitBlocks({
    title: 'A fé que enxerga o invisível — Hebreus 11:1-6',
    plainText: [
      '# 1. Definição da fé (v. 1–2)',
      'A fé não é otimismo: é fundamento.',
      '',
      '# 2. Fé e criação (v. 3)',
      'Pela fé entendemos que os mundos foram criados.',
      '',
      '# 4. Sem fé é impossível (v. 6)',
      'Sem fé é impossível agradar a Deus.'
    ].join('\n')
  });
  if (sample.blocks.length !== 3) throw new Error('blocos do púlpito');
  if (!sample.docRef || sample.docRef.book !== 58 || sample.docRef.verseTo !== 6) {
    throw new Error('referência do púlpito');
  }
  if (!sample.blocks[0].ref || sample.blocks[0].ref.verseTo !== 2) {
    throw new Error('intervalo de versículos do púlpito');
  }
  if (formatPulpitClock(462) !== '07:42') throw new Error('relógio do púlpito');
  if (normalizeMilestones([30, 10, 20, 20]).join(',') !== '10,20,30') {
    throw new Error('marcos do púlpito');
  }
  return true;
}

function ensurePulpitStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('pulpit-mode-styles')) return;
  const style = document.createElement('style');
  style.id = 'pulpit-mode-styles';
  style.textContent = `
    .pulpit-root{position:fixed;inset:0;z-index:10001;background:#070b12;color:#f4f7fb;
      font-family:var(--font-ui,system-ui,sans-serif);display:flex;flex-direction:column;
      padding:22px 30px 18px;box-sizing:border-box;--pulpit-font:30px}
    .pulpit-root *{box-sizing:border-box}
    .pulpit-head{display:flex;justify-content:space-between;align-items:flex-start;gap:20px}
    .pulpit-ref{color:#8fc1e9;font-size:19px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
    .pulpit-doc-title{color:#9fb2c8;font-size:15px;margin-top:3px;max-width:52vw;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pulpit-clock-box{text-align:right}
    .pulpit-clock{font-size:40px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
    .pulpit-clock small{font-size:19px;color:#9fb2c8;font-weight:600}
    .pulpit-clock.is-near-end{color:#f5c86e}
    .pulpit-clock.is-over{color:#f87171}
    .pulpit-clock.is-flash{animation:pulpit-flash .9s ease-in-out 2}
    @keyframes pulpit-flash{50%{opacity:.25}}
    .pulpit-clock-sub{color:#9fb2c8;font-size:12.5px;margin-top:5px;display:flex;gap:6px;
      align-items:center;justify-content:flex-end;flex-wrap:wrap}
    .pulpit-controls{display:flex;gap:6px;justify-content:flex-end;margin-top:8px}
    .pulpit-btn{background:#131c2a;color:#e8eff8;border:1px solid #2a3a52;border-radius:999px;
      min-width:40px;height:36px;padding:0 13px;font-size:14px;cursor:pointer}
    .pulpit-btn:active{background:#1d2c44}
    .pulpit-btn.is-active{background:#8fc1e9;color:#07111f;border-color:#8fc1e9;font-weight:700}
    .pulpit-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1.55fr) minmax(240px,1fr);
      gap:30px;margin-top:14px}
    .pulpit-stage{position:relative;min-height:0;display:flex}
    .pulpit-text{flex:1;min-height:0;overflow-y:auto;padding:4px 34px 12px 2px;scrollbar-width:thin}
    .pulpit-block-ref{color:#8fc1e9;font-size:16px;font-weight:700;letter-spacing:.05em;
      text-transform:uppercase;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .pulpit-heading{font-size:calc(var(--pulpit-font) * 1.18);line-height:1.22;font-weight:800;margin:8px 0 18px}
    .pulpit-verses p,.pulpit-paras p{font-size:var(--pulpit-font);line-height:1.42;font-weight:600;margin:0 0 20px}
    .pulpit-verses .pulpit-vnum{color:#e8c476;font-weight:800;margin-right:8px}
    .pulpit-paras.is-after-verses p{font-size:calc(var(--pulpit-font) * .74);font-weight:500;color:#dbe6f2}
    .pulpit-quote{border-left:4px solid #e8c476;padding-left:18px}
    .pulpit-muted{color:#9fb2c8;font-size:16px;line-height:1.5}
    .pulpit-side-zone{position:absolute;top:0;bottom:0;width:52px;border:0;background:transparent;
      color:rgba(159,178,200,.0);font-size:34px;cursor:pointer;z-index:2}
    .pulpit-side-zone:active{color:rgba(232,196,118,.85)}
    .pulpit-side-zone.is-prev{left:-8px}
    .pulpit-side-zone.is-next{right:-4px}
    .pulpit-roteiro{min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:13px;
      padding:2px 2px 12px;scrollbar-width:thin}
    .pulpit-card{text-align:left;background:#131c2a;color:#e8eff8;border:1px solid #22334d;
      border-radius:16px;padding:16px 18px;cursor:pointer;width:100%}
    .pulpit-card.is-now{border-color:#e8c476;background:#16222f}
    .pulpit-card.is-done{opacity:.45}
    .pulpit-card-tag{color:#8fc1e9;font-size:13px;font-weight:700;letter-spacing:.07em;text-transform:uppercase}
    .pulpit-card-title{font-size:20px;line-height:1.35;margin-top:5px}
    .pulpit-foot{border-top:1px solid #22334d;padding-top:12px;margin-top:10px;display:flex;
      gap:18px;align-items:flex-end;justify-content:space-between}
    .pulpit-next-label{color:#8fc1e9;font-size:13px;font-weight:700;letter-spacing:.07em;text-transform:uppercase}
    .pulpit-next-text{font-size:19px;line-height:1.4;margin-top:4px;max-width:62vw}
    .pulpit-foot-right{display:flex;gap:8px;align-items:center;flex-shrink:0}
    .pulpit-progress{color:#9fb2c8;font-size:13.5px;white-space:nowrap}
    .pulpit-settings{position:absolute;top:0;right:0;bottom:0;width:min(380px,92vw);z-index:5;
      background:#0c1420;border-left:1px solid #2a3a52;padding:20px;overflow-y:auto;
      box-shadow:-18px 0 44px rgba(0,0,0,.5)}
    .pulpit-settings h2{font-size:19px;margin:0 0 14px}
    .pulpit-settings .ev-group{background:#131c2a;border-color:#2a3a52;color:#e8eff8}
    .pulpit-settings .ev-group>summary{color:#e8eff8}
    .pulpit-settings .ev-group-summary{color:#9fb2c8}
    .pulpit-settings .ev-muted{color:#9fb2c8}
    .pulpit-settings .ev-field span{color:#c7d5e6}
    .pulpit-settings .ev-select,.pulpit-settings input[type=number]{background:#0c1420;color:#f4f7fb;
      border:1px solid #2a3a52;border-radius:9px;padding:8px;width:100%}
    .pulpit-milestones{display:grid;grid-template-columns:1fr 1fr 1fr;gap:9px}
    .pulpit-milestones label{font-size:13px;color:#c7d5e6;display:flex;flex-direction:column;gap:5px}
    .pulpit-switch-row{display:flex;justify-content:space-between;align-items:center;gap:12px;
      font-size:15px;line-height:1.45}
    @media (max-width:700px){
      .pulpit-root{padding:16px 16px 12px}
      .pulpit-main{grid-template-columns:minmax(0,1.35fr) minmax(180px,1fr);gap:16px}
      .pulpit-clock{font-size:30px}
      .pulpit-card-title{font-size:16.5px}
      .pulpit-next-text{font-size:16px;max-width:52vw}
    }
  `;
  document.head.appendChild(style);
}

/**
 * Abre o Modo Púlpito sobre a tela atual (Estudo ou Notas).
 * Devolve a função de fechar, ou null se não houver conteúdo.
 */
export function openPulpitMode({
  title = '',
  html = '',
  plainText = '',
  sourceLabel = '',
  onToast = () => {}
} = {}) {
  ensureEvidenceUiStyles();
  ensurePulpitStyles();
  const { title: docTitle, docRef, blocks } = buildPulpitBlocks({ title, html, plainText });
  const hasContent = blocks.some((block) => block.paragraphs.length || block.ref);
  if (!blocks.length || !hasContent) {
    onToast('Escreva títulos e parágrafos no Editor de Texto ou na Nota para apresentar no Modo púlpito.');
    return null;
  }

  // Áudio desligado por padrão no púlpito: nada continua falando.
  try { window.speechSynthesis?.cancel(); } catch (err) { /* sem TTS */ }

  const prefs = loadPrefs();
  let index = 0;
  let closed = false;
  let settingsOpen = false;
  let elapsedBaseMs = 0;
  let runningSince = Date.now();
  let startedAt = Date.now();
  let vibratedMilestones = new Set();
  let wakeLock = null;
  let wakeLockState = 'pedindo';
  const verseCache = new Map(); // path|livro|cap|de|até -> [{verse,text}] | 'erro'
  const previouslyFocused = document.activeElement;

  const root = document.createElement('div');
  root.className = 'pulpit-root';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Modo púlpito');
  root.setAttribute('data-bref-skip', '1');
  root.setAttribute('data-ai-no-translate', '1');
  root.style.setProperty('--pulpit-font', `${prefs.fontPx}px`);
  document.body.appendChild(root);

  const finalMinutes = () => Math.max(...prefs.milestones);
  const elapsedMs = () => elapsedBaseMs
    + (runningSince ? Date.now() - runningSince : 0);
  const isRunning = () => runningSince !== null;

  function cardTag(blockIndex) {
    if (blockIndex === index) return 'Agora';
    if (blockIndex < index) return 'Já foi';
    if (blockIndex === blocks.length - 1 && blocks.length > 1) return 'Fecho';
    return 'Depois';
  }

  function renderShell() {
    const headRef = docRef ? docRef.label : docTitle;
    root.innerHTML = `
      <header class="pulpit-head">
        <div>
          <div class="pulpit-ref">${esc(headRef)}</div>
          <div class="pulpit-doc-title">${esc(sourceLabel ? `${sourceLabel} · ${docTitle}` : docTitle)}</div>
        </div>
        <div class="pulpit-clock-box">
          <div class="pulpit-clock" id="pulpit-clock">00:00 <small>/ ${formatPulpitClock(finalMinutes() * 60)}</small></div>
          <div class="pulpit-clock-sub" id="pulpit-clock-sub"></div>
          <div class="pulpit-controls">
            <button type="button" class="pulpit-btn" data-pulpit-act="font-dec" aria-label="Diminuir a fonte">A−</button>
            <button type="button" class="pulpit-btn" data-pulpit-act="font-inc" aria-label="Aumentar a fonte">A+</button>
            <button type="button" class="pulpit-btn" data-pulpit-act="pause" id="pulpit-pause-btn">Pausar</button>
            <button type="button" class="pulpit-btn" data-pulpit-act="settings" aria-label="Ajustes do púlpito">Ajustes</button>
            <button type="button" class="pulpit-btn" data-pulpit-act="close" aria-label="Sair do Modo púlpito">Sair ✕</button>
          </div>
        </div>
      </header>
      <main class="pulpit-main">
        <section class="pulpit-stage">
          <button type="button" class="pulpit-side-zone is-prev" data-pulpit-act="prev" aria-label="Bloco anterior">‹</button>
          <div class="pulpit-text" id="pulpit-text"></div>
          <button type="button" class="pulpit-side-zone is-next" data-pulpit-act="next" aria-label="Próximo bloco">›</button>
        </section>
        <nav class="pulpit-roteiro" id="pulpit-roteiro" aria-label="Roteiro da apresentação"></nav>
      </main>
      <footer class="pulpit-foot">
        <div>
          <div class="pulpit-next-label" id="pulpit-next-label">Próxima fala</div>
          <div class="pulpit-next-text" id="pulpit-next-text"></div>
        </div>
        <div class="pulpit-foot-right">
          <span class="pulpit-progress" id="pulpit-progress"></span>
          <button type="button" class="pulpit-btn" data-pulpit-act="prev">‹ Anterior</button>
          <button type="button" class="pulpit-btn" data-pulpit-act="next">Próximo ›</button>
        </div>
      </footer>
      <div id="pulpit-settings-host"></div>
    `;
    root.querySelectorAll('[data-pulpit-act]').forEach((button) => {
      button.addEventListener('click', () => handleAction(button.getAttribute('data-pulpit-act')));
    });
    bindStageGestures();
  }

  function renderBlock() {
    const block = blocks[index];
    const textEl = root.querySelector('#pulpit-text');
    if (!textEl || !block) return;
    const versionLabel = getComparisonBibleLabel(PICKER_SCOPE);
    const refLine = block.ref
      ? `<div class="pulpit-block-ref"><span>${esc(block.ref.label)}</span>
           ${renderEvidenceBadge('Fato')}
           ${versionLabel ? `<span style="text-transform:none;letter-spacing:0;color:#9fb2c8">${esc(versionLabel)}</span>` : ''}
         </div>`
      : '';
    const parasClass = block.ref ? 'pulpit-paras is-after-verses' : 'pulpit-paras';
    const quoteClass = block.kind === 'citacao' && !block.ref ? ' pulpit-quote' : '';
    textEl.innerHTML = `
      ${refLine}
      <h1 class="pulpit-heading">${esc(block.heading)}</h1>
      ${block.ref ? '<div class="pulpit-verses" id="pulpit-verses"><p class="pulpit-muted">Buscando o texto na versão escolhida…</p></div>' : ''}
      <div class="${parasClass}${quoteClass}">
        ${block.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
      </div>
      ${prefs.tts ? '<button type="button" class="pulpit-btn" id="pulpit-speak-btn">Ouvir este bloco</button>' : ''}
    `;
    textEl.scrollTop = 0;
    textEl.querySelector('#pulpit-speak-btn')?.addEventListener('click', speakCurrentBlock);
    if (block.ref) loadVerses(block, index);
    const nextBlock = blocks[index + 1];
    if (nextBlock?.ref) loadVerses(nextBlock, index + 1, true);

    const roteiro = root.querySelector('#pulpit-roteiro');
    if (roteiro) {
      const savedScroll = roteiro.scrollTop;
      roteiro.innerHTML = blocks.map((item, i) => `
        <button type="button" class="pulpit-card${i === index ? ' is-now' : ''}${i < index ? ' is-done' : ''}"
          data-pulpit-card="${i}" aria-current="${i === index ? 'true' : 'false'}">
          <div class="pulpit-card-tag">${esc(cardTag(i))}</div>
          <div class="pulpit-card-title">${/^\d+[.)]/.test(item.heading) ? '' : `${i + 1}. `}${esc(item.heading)}</div>
        </button>
      `).join('');
      roteiro.scrollTop = savedScroll;
      roteiro.querySelectorAll('[data-pulpit-card]').forEach((card) => {
        card.addEventListener('click', () => goTo(Number(card.getAttribute('data-pulpit-card'))));
      });
      roteiro.querySelector('.pulpit-card.is-now')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    const nextLabel = root.querySelector('#pulpit-next-label');
    const nextText = root.querySelector('#pulpit-next-text');
    if (nextLabel && nextText) {
      if (nextBlock) {
        nextLabel.textContent = 'Próxima fala';
        nextText.textContent = `“${nextBlock.fala}”`;
      } else {
        nextLabel.textContent = 'Fecho';
        nextText.textContent = 'Último bloco do roteiro.';
      }
    }
    const progress = root.querySelector('#pulpit-progress');
    if (progress) progress.textContent = `Bloco ${index + 1} de ${blocks.length}`;
    updateClock(true);
  }

  async function loadVerses(block, blockIndex, prefetchOnly = false) {
    const ref = block.ref;
    if (!ref) return;
    const path = getSelectedComparisonBiblePath(PICKER_SCOPE);
    const key = `${path}|${ref.book}|${ref.chapter}|${ref.verseFrom}|${ref.verseTo}`;
    if (!verseCache.has(key)) {
      if (!path) {
        verseCache.set(key, 'sem-biblia');
      } else {
        const wanted = [];
        for (let v = ref.verseFrom; v <= Math.min(ref.verseTo, ref.verseFrom + MAX_VERSES_PER_BLOCK - 1); v += 1) {
          wanted.push(v);
        }
        const texts = await Promise.all(
          wanted.map((v) => readVersePlainText(path, ref.book, ref.chapter, v).catch(() => ''))
        );
        const verses = wanted
          .map((verse, i) => ({ verse, text: texts[i] }))
          .filter((item) => item.text);
        verseCache.set(key, verses.length ? verses : 'erro');
      }
    }
    if (closed || prefetchOnly || blockIndex !== index) return;
    const host = root.querySelector('#pulpit-verses');
    if (!host) return;
    const result = verseCache.get(key);
    if (result === 'sem-biblia') {
      host.innerHTML = '<p class="pulpit-muted">Nenhuma Bíblia instalada para mostrar o texto. '
        + 'Instale uma versão e escolha em Ajustes → Versão de exibição.</p>';
      return;
    }
    if (result === 'erro' || !Array.isArray(result)) {
      host.innerHTML = `<p class="pulpit-muted">Texto de ${esc(ref.label)} não encontrado na versão escolhida. `
        + 'Confira a referência ou troque a versão em Ajustes.</p>';
      return;
    }
    const truncated = ref.verseTo - ref.verseFrom + 1 > MAX_VERSES_PER_BLOCK;
    host.innerHTML = result.map((item) => (
      `<p><span class="pulpit-vnum">${item.verse}</span>${esc(item.text)}</p>`
    )).join('') + (truncated
      ? `<p class="pulpit-muted">Mostrando os primeiros ${MAX_VERSES_PER_BLOCK} versículos de ${esc(ref.label)}.</p>`
      : '');
  }

  function updateClock(force = false) {
    const clockEl = root.querySelector('#pulpit-clock');
    if (!clockEl) return;
    const elapsedSeconds = elapsedMs() / 1000;
    const finalSeconds = finalMinutes() * 60;
    clockEl.innerHTML = `${formatPulpitClock(elapsedSeconds)} <small>/ ${formatPulpitClock(finalSeconds)}</small>`;
    clockEl.classList.toggle('is-over', elapsedSeconds > finalSeconds);
    clockEl.classList.toggle(
      'is-near-end',
      elapsedSeconds <= finalSeconds && finalSeconds - elapsedSeconds <= 60
    );
    const sub = root.querySelector('#pulpit-clock-sub');
    if (sub && (force || !sub.dataset.ready)) {
      const endAt = new Date(startedAt + finalSeconds * 1000);
      const endLabel = endAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      sub.innerHTML = `${renderEvidenceBadge('Fato')}<span>tempo decorrido</span>`
        + `${renderEvidenceBadge('Modelo')}<span>fim previsto às ${esc(endLabel)}</span>`;
      sub.dataset.ready = '1';
    }
    const pauseBtn = root.querySelector('#pulpit-pause-btn');
    if (pauseBtn) pauseBtn.textContent = isRunning() ? 'Pausar' : 'Continuar';
  }

  function checkMilestones() {
    if (!isRunning()) return;
    const elapsedMinutes = elapsedMs() / 60000;
    for (const milestone of prefs.milestones) {
      if (elapsedMinutes >= milestone && !vibratedMilestones.has(milestone)) {
        vibratedMilestones.add(milestone);
        const isFinal = milestone === finalMinutes();
        try {
          if (navigator.vibrate) {
            navigator.vibrate(isFinal ? [160, 120, 160] : 140);
          }
        } catch (err) { /* aparelho sem vibração */ }
        const clockEl = root.querySelector('#pulpit-clock');
        if (clockEl) {
          clockEl.classList.remove('is-flash');
          void clockEl.offsetWidth;
          clockEl.classList.add('is-flash');
        }
        const nextText = root.querySelector('#pulpit-next-text');
        if (nextText) {
          const original = nextText.textContent;
          nextText.textContent = isFinal
            ? `Tempo final de ${milestone} min atingido.`
            : `Marco de ${milestone} min.`;
          window.setTimeout(() => {
            if (!closed && nextText.isConnected) nextText.textContent = original;
          }, 4000);
        }
      }
    }
  }

  function goTo(nextIndex) {
    const clamped = Math.min(blocks.length - 1, Math.max(0, nextIndex));
    if (clamped === index) return;
    index = clamped;
    try { window.speechSynthesis?.cancel(); } catch (err) { /* sem TTS */ }
    renderBlock();
  }

  function speakCurrentBlock() {
    if (!prefs.tts) return;
    const block = blocks[index];
    if (!block || !window.speechSynthesis) {
      onToast('Leitura em voz alta indisponível neste aparelho.');
      return;
    }
    const verseTexts = [...root.querySelectorAll('#pulpit-verses p')]
      .map((p) => cleanText(p.textContent)).join(' ');
    const text = cleanText(
      `${block.heading}. ${verseTexts} ${block.paragraphs.join(' ')}`
    );
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  }

  function renderSettings() {
    const host = root.querySelector('#pulpit-settings-host');
    if (!host) return;
    if (!settingsOpen) {
      host.innerHTML = '';
      return;
    }
    // Reconstruir os ajustes (ex.: WakeLock resolveu, versão trocou)
    // não fecha o grupo que o Fabio acabou de abrir.
    const openGroups = new Set(
      [...host.querySelectorAll('details.ev-group[open] > summary')]
        .map((summary) => summary.textContent.trim().split(/\s{2,}/)[0])
    );
    const milestoneInputs = [0, 1, 2].map((i) => `
      <label>${i === prefs.milestones.length - 1 ? 'Tempo final' : `Marco ${i + 1}`} (min)
        <input type="number" min="1" max="240" step="1"
          data-pulpit-milestone="${i}" value="${prefs.milestones[i] ?? ''}" />
      </label>
    `).join('');
    host.innerHTML = `
      <aside class="pulpit-settings" aria-label="Ajustes do Modo púlpito">
        <h2>Ajustes do púlpito</h2>
        <div data-accordion-group>
          ${renderCollapsibleGroup({
            title: 'Tempo e marcos',
            summary: prefs.milestones.join(' / ') + ' min',
            bodyHtml: `
              <div class="pulpit-milestones">${milestoneInputs}</div>
              <p class="pulpit-muted">Vibração curta em cada marco e dupla no tempo final
              (o maior deles). ${renderEvidenceBadge('Fato')} tempo decorrido;
              ${renderEvidenceBadge('Modelo')} fim previsto.</p>
              <button type="button" class="pulpit-btn" id="pulpit-reset-clock">Zerar cronômetro</button>`
          })}
          ${renderCollapsibleGroup({
            title: 'Versão de exibição',
            summary: getComparisonBibleLabel(PICKER_SCOPE) || 'nenhuma',
            bodyHtml: `
              ${renderComparisonBibleSelectHtml(PICKER_SCOPE, { label: 'Versão dos textos bíblicos' })}
              <p class="pulpit-muted">Qualquer Bíblia instalada; a escolha fica salva.</p>`
          })}
          ${renderCollapsibleGroup({
            title: 'Voz (leitura em voz alta)',
            summary: prefs.tts ? 'ligada' : 'desligada',
            bodyHtml: `
              <div class="pulpit-switch-row">
                <span>Permitir ouvir o bloco em voz alta.<br>
                <span class="pulpit-muted">Desligado por padrão no púlpito.</span></span>
                <button type="button" class="pulpit-btn${prefs.tts ? ' is-active' : ''}"
                  id="pulpit-tts-toggle" aria-pressed="${prefs.tts}">${prefs.tts ? 'Ligada' : 'Desligada'}</button>
              </div>`
          })}
          ${renderCollapsibleGroup({
            title: 'Tela e fonte',
            summary: `${prefs.fontPx}px`,
            bodyHtml: `
              <p class="pulpit-muted">Fonte do texto: ${prefs.fontPx}px (botões A−/A+ no topo).
              Tela sem apagar (WakeLock): ${esc(wakeLockState)}.</p>
              <p class="pulpit-muted">Avançar: toque na lateral direita do texto, caneta,
              deslize para a esquerda ou setas do teclado. Voltar: lateral esquerda.</p>`
          })}
        </div>
        <p style="margin-top:16px">
          <button type="button" class="pulpit-btn" id="pulpit-settings-close">Fechar ajustes</button>
        </p>
      </aside>
    `;
    host.querySelectorAll('details.ev-group').forEach((group) => {
      const title = group.querySelector(':scope > summary')?.textContent.trim().split(/\s{2,}/)[0];
      if (title && openGroups.has(title)) group.open = true;
    });
    host.querySelector('#pulpit-settings-close')
      ?.addEventListener('click', () => { settingsOpen = false; renderSettings(); });
    host.querySelector('#pulpit-reset-clock')?.addEventListener('click', () => {
      elapsedBaseMs = 0;
      runningSince = Date.now();
      startedAt = Date.now();
      vibratedMilestones = new Set();
      const sub = root.querySelector('#pulpit-clock-sub');
      if (sub) delete sub.dataset.ready;
      updateClock(true);
      onToast('Cronômetro zerado.');
    });
    host.querySelectorAll('[data-pulpit-milestone]').forEach((input) => {
      input.addEventListener('change', () => {
        const values = [...host.querySelectorAll('[data-pulpit-milestone]')]
          .map((el) => el.value);
        const normalized = normalizeMilestones(values);
        if (!normalized.length) {
          onToast('Informe ao menos um marco em minutos.');
          renderSettings();
          return;
        }
        prefs.milestones = normalized;
        savePrefs(prefs);
        vibratedMilestones = new Set(
          [...vibratedMilestones].filter((m) => normalized.includes(m))
        );
        const sub = root.querySelector('#pulpit-clock-sub');
        if (sub) delete sub.dataset.ready;
        updateClock(true);
        renderSettings();
      });
    });
    bindComparisonBibleSelect(host, PICKER_SCOPE, () => {
      verseCache.clear();
      renderBlock();
      renderSettings();
    });
    host.querySelector('#pulpit-tts-toggle')?.addEventListener('click', () => {
      prefs.tts = !prefs.tts;
      savePrefs(prefs);
      if (!prefs.tts) {
        try { window.speechSynthesis?.cancel(); } catch (err) { /* sem TTS */ }
      }
      renderBlock();
      renderSettings();
    });
  }

  function handleAction(act) {
    if (act === 'close') close();
    else if (act === 'next') goTo(index + 1);
    else if (act === 'prev') goTo(index - 1);
    else if (act === 'pause') {
      if (isRunning()) {
        elapsedBaseMs = elapsedMs();
        runningSince = null;
      } else {
        runningSince = Date.now();
        startedAt = Date.now() - elapsedBaseMs;
        const sub = root.querySelector('#pulpit-clock-sub');
        if (sub) delete sub.dataset.ready;
      }
      updateClock(true);
    } else if (act === 'font-inc' || act === 'font-dec') {
      prefs.fontPx = Math.min(46, Math.max(20, prefs.fontPx + (act === 'font-inc' ? 2 : -2)));
      root.style.setProperty('--pulpit-font', `${prefs.fontPx}px`);
      savePrefs(prefs);
      if (settingsOpen) renderSettings();
    } else if (act === 'settings') {
      settingsOpen = !settingsOpen;
      renderSettings();
    }
  }

  function bindStageGestures() {
    const stage = root.querySelector('.pulpit-stage');
    if (!stage) return;
    let touchStartX = null;
    let touchStartY = null;
    stage.addEventListener('touchstart', (ev) => {
      touchStartX = ev.changedTouches?.[0]?.clientX ?? null;
      touchStartY = ev.changedTouches?.[0]?.clientY ?? null;
    }, { passive: true });
    stage.addEventListener('touchend', (ev) => {
      const endX = ev.changedTouches?.[0]?.clientX ?? null;
      const endY = ev.changedTouches?.[0]?.clientY ?? null;
      if (touchStartX === null || endX === null) return;
      const dx = endX - touchStartX;
      const dy = (touchStartY === null || endY === null) ? 0 : endY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      // Gesto diagonal de rolagem não troca de bloco na pregação.
      if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.4) return;
      goTo(index + (dx < 0 ? 1 : -1));
    }, { passive: true });
    // Caneta: toque no texto avança; botão/borracha da caneta volta.
    stage.addEventListener('pointerup', (ev) => {
      if (ev.pointerType !== 'pen') return;
      if (ev.target.closest('button,select,input,summary,a,details')) return;
      goTo(index + (ev.button === 2 || ev.button === 5 ? -1 : 1));
    });
    stage.addEventListener('contextmenu', (ev) => {
      if (ev.pointerType === 'pen') ev.preventDefault();
    });
  }

  function onKeyDown(ev) {
    if (closed) return;
    const tag = String(ev.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (ev.key === 'Escape') {
      if (settingsOpen) { settingsOpen = false; renderSettings(); } else close();
    } else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(ev.key)) {
      ev.preventDefault();
      goTo(index + 1);
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(ev.key)) {
      ev.preventDefault();
      goTo(index - 1);
    } else if (ev.key === 'Home') goTo(0);
    else if (ev.key === 'End') goTo(blocks.length - 1);
  }

  async function requestWakeLock() {
    try {
      if (!navigator.wakeLock?.request) {
        wakeLockState = 'indisponível neste aparelho';
        return;
      }
      const lock = await navigator.wakeLock.request('screen');
      if (closed) { try { await lock.release(); } catch (err) { /* já liberado */ } return; }
      wakeLock = lock;
      wakeLockState = 'ativo';
      wakeLock.addEventListener?.('release', () => {
        wakeLock = null;
        if (!closed) wakeLockState = 'liberado pelo sistema';
      });
    } catch (err) {
      wakeLockState = 'não foi possível ativar';
    }
    if (settingsOpen) renderSettings();
  }

  function onVisibilityChange() {
    if (!closed && document.visibilityState === 'visible' && !wakeLock) {
      requestWakeLock();
    }
  }

  const timer = window.setInterval(() => {
    if (closed) return;
    updateClock();
    checkMilestones();
  }, 500);

  function close() {
    if (closed) return;
    closed = true;
    window.clearInterval(timer);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    try { window.speechSynthesis?.cancel(); } catch (err) { /* sem TTS */ }
    try { wakeLock?.release(); } catch (err) { /* já liberado */ }
    wakeLock = null;
    if (document.fullscreenElement === root) {
      document.exitFullscreen?.().catch(() => {});
    }
    root.remove();
    try { previouslyFocused?.focus?.(); } catch (err) { /* foco segue o app */ }
  }

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('visibilitychange', onVisibilityChange);
  renderShell();
  renderBlock();
  requestWakeLock();
  try {
    root.requestFullscreen?.().catch(() => {});
  } catch (err) { /* tela cheia é opcional; o fundo escuro já cobre o app */ }
  root.querySelector('[data-pulpit-act="close"]')?.focus?.();
  return close;
}
